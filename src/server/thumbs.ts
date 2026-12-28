import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ensureDir } from './state.js';

export interface ThumbResult {
  buffer: Buffer;
  mimeType: 'image/webp';
  fromCache: boolean;
}

function defaultUvPython(): string {
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  return path.join(appData, 'uv', 'python', 'cpython-3.12-windows-x86_64-none', 'python.exe');
}

const MAX_CACHE_FILES = 1500;
const PRUNE_BATCH = 200;
const PRUNE_CHECK_INTERVAL = 100;
const IDLE_KILL_MS = 60_000;
const JOB_TIMEOUT_MS = 8_000;

const WORKER_SCRIPT = `
import base64, io, json, os, sys
from PIL import Image, ImageOps

def process(req):
    max_w = int(req.get("maxW", 400))
    quality = int(req.get("q", 82))
    dst = req["dst"]
    if "src" in req and req["src"]:
        im = Image.open(req["src"])
    elif "b64" in req and req["b64"]:
        raw = base64.b64decode(req["b64"])
        im = Image.open(io.BytesIO(raw))
    else:
        raise ValueError("missing src or b64")
    try:
        im = ImageOps.exif_transpose(im)
        has_alpha = im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info)
        target_mode = "RGBA" if has_alpha else "RGB"
        if im.mode != target_mode:
            im = im.convert(target_mode)
        if im.width > max_w:
            new_h = max(1, round(im.height * max_w / im.width))
            im = im.resize((max_w, new_h), Image.Resampling.LANCZOS)
        tmp = f"{dst}.{os.getpid()}.tmp"
        im.save(tmp, format="WEBP", quality=quality, method=4)
        os.replace(tmp, dst)
    finally:
        im.close()

for line in sys.stdin:
    line = line.strip()
    if not line:
        continue
    req_id = None
    try:
        req = json.loads(line)
        req_id = req.get("id")
        process(req)
        sys.stdout.write(json.dumps({"id": req_id, "ok": True}) + "\\n")
        sys.stdout.flush()
    except Exception as exc:
        sys.stdout.write(json.dumps({"id": req_id, "ok": False, "err": str(exc)}) + "\\n")
        sys.stdout.flush()
`;

interface PendingJob {
  id: number;
  payload: Record<string, unknown>;
  resolve: (ok: boolean) => void;
}

export class ThumbCache {
  public readonly cacheDir: string;
  private pyPath: string | null = null;
  private pyResolved = false;
  private worker: ChildProcessWithoutNullStreams | null = null;
  private workerBuf = '';
  private queue: PendingJob[] = [];
  private activeJob: PendingJob | null = null;
  private jobTimer: NodeJS.Timeout | null = null;
  private idleTimer: NodeJS.Timeout | null = null;
  private nextJobId = 1;
  private inflight = new Map<string, Promise<ThumbResult | null>>();
  private writesSincePrune = 0;

  constructor(dataDir: string) {
    this.cacheDir = path.join(dataDir, 'thumbs');
  }

  public static clampWidth(w: unknown): number | null {
    if (w === null || w === undefined || w === '') return null;
    const n = Number(w);
    if (!Number.isFinite(n)) return null;
    return Math.max(120, Math.min(1200, Math.round(n)));
  }

  private resolvePython(): string | null {
    if (this.pyResolved) return this.pyPath;
    this.pyResolved = true;
    const candidates: string[] = [];
    if (process.env.STRATA_PYTHON) candidates.push(process.env.STRATA_PYTHON);
    if (process.platform === 'win32') {
      candidates.push(defaultUvPython());
      candidates.push('python');
    } else {
      candidates.push('python3');
      candidates.push('python');
    }
    for (const c of candidates) {
      if (path.isAbsolute(c)) {
        if (fs.existsSync(c)) {
          this.pyPath = c;
          return c;
        }
      } else {
        this.pyPath = c;
        return c;
      }
    }
    this.pyPath = null;
    return null;
  }

  private ensureWorker(): ChildProcessWithoutNullStreams | null {
    if (this.worker && !this.worker.killed && this.worker.exitCode === null) {
      return this.worker;
    }
    const py = this.resolvePython();
    if (!py) return null;
    try {
      const child = spawn(py, ['-u', '-c', WORKER_SCRIPT], {
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
      this.worker = child;
      this.workerBuf = '';

      child.stdout.on('data', (chunk: Buffer) => {
        this.workerBuf += chunk.toString('utf-8');
        let idx: number;
        while ((idx = this.workerBuf.indexOf('\n')) >= 0) {
          const line = this.workerBuf.slice(0, idx).trim();
          this.workerBuf = this.workerBuf.slice(idx + 1);
          if (!line) continue;
          let msg: any = null;
          try {
            msg = JSON.parse(line);
          } catch {
            continue;
          }
          if (this.activeJob && msg && msg.id === this.activeJob.id) {
            this.finishActiveJob(Boolean(msg.ok));
          }
        }
      });

      child.stderr.on('data', () => {
        // Drain stderr so the worker never blocks on a full pipe; never touch parent stdout.
      });

      child.stdin.on('error', () => {
        // Handled by exit/close.
      });

      const onGone = () => {
        if (this.worker === child) {
          this.worker = null;
          this.workerBuf = '';
        }
        if (this.activeJob) {
          this.finishActiveJob(false);
        }
        while (this.queue.length > 0) {
          const j = this.queue.shift()!;
          j.resolve(false);
        }
        this.clearIdleTimer();
      };

      child.once('error', onGone);
      child.once('exit', onGone);
      return child;
    } catch {
      this.worker = null;
      return null;
    }
  }

  private clearJobTimer(): void {
    if (this.jobTimer) {
      clearTimeout(this.jobTimer);
      this.jobTimer = null;
    }
  }

  private clearIdleTimer(): void {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }

  private scheduleIdleKill(): void {
    this.clearIdleTimer();
    if (!this.worker || this.activeJob || this.queue.length > 0) return;
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      if (!this.activeJob && this.queue.length === 0) {
        this.killWorker();
      }
    }, IDLE_KILL_MS);
    this.idleTimer.unref();
  }

  private finishActiveJob(ok: boolean): void {
    this.clearJobTimer();
    const job = this.activeJob;
    this.activeJob = null;
    if (job) job.resolve(ok);
    this.pumpQueue();
  }

  private pumpQueue(): void {
    if (this.activeJob) return;
    const next = this.queue.shift();
    if (!next) {
      this.scheduleIdleKill();
      return;
    }
    this.clearIdleTimer();
    const worker = this.ensureWorker();
    if (!worker) {
      next.resolve(false);
      this.pumpQueue();
      return;
    }
    this.activeJob = next;
    this.jobTimer = setTimeout(() => {
      if (this.activeJob && this.activeJob.id === next.id) {
        this.killWorker();
        this.finishActiveJob(false);
      }
    }, JOB_TIMEOUT_MS);
    this.jobTimer.unref();
    try {
      worker.stdin.write(JSON.stringify({ id: next.id, ...next.payload }) + '\n');
    } catch {
      this.killWorker();
      this.finishActiveJob(false);
    }
  }

  private enqueue(payload: Record<string, unknown>): Promise<boolean> {
    return new Promise((resolve) => {
      this.queue.push({ id: this.nextJobId++, payload, resolve });
      this.pumpQueue();
    });
  }

  private killWorker(): void {
    this.clearJobTimer();
    this.clearIdleTimer();
    const w = this.worker;
    this.worker = null;
    this.workerBuf = '';
    if (w) {
      try {
        w.stdin.end();
      } catch {
        // Ignore
      }
      try {
        w.kill();
      } catch {
        // Ignore
      }
    }
  }

  private readCacheHit(cachePath: string): ThumbResult | null {
    try {
      const st = fs.statSync(cachePath);
      if (st.size > 0) {
        return { buffer: fs.readFileSync(cachePath), mimeType: 'image/webp', fromCache: true };
      }
    } catch {
      // Cache miss
    }
    return null;
  }

  private maybePrune(): void {
    this.writesSincePrune++;
    if (this.writesSincePrune < PRUNE_CHECK_INTERVAL) return;
    this.writesSincePrune = 0;
    try {
      const names = fs.readdirSync(this.cacheDir).filter((n) => n.endsWith('.webp'));
      if (names.length <= MAX_CACHE_FILES) return;
      const entries = names
        .map((n) => {
          const full = path.join(this.cacheDir, n);
          try {
            return { full, mtimeMs: fs.statSync(full).mtimeMs };
          } catch {
            return null;
          }
        })
        .filter((x): x is { full: string; mtimeMs: number } => Boolean(x))
        .sort((a, b) => a.mtimeMs - b.mtimeMs);
      for (let i = 0; i < Math.min(PRUNE_BATCH, entries.length); i++) {
        try {
          fs.unlinkSync(entries[i].full);
        } catch {
          // Ignore
        }
      }
    } catch {
      // Ignore
    }
  }

  private async runCached(
    cachePath: string,
    payload: Record<string, unknown>,
  ): Promise<ThumbResult | null> {
    const hit = this.readCacheHit(cachePath);
    if (hit) return hit;

    const existing = this.inflight.get(cachePath);
    if (existing) return existing;

    const task = (async (): Promise<ThumbResult | null> => {
      try {
        ensureDir(this.cacheDir);
        const ok = await this.enqueue({ ...payload, dst: cachePath });
        if (!ok) return null;
        const st = fs.statSync(cachePath);
        if (st.size <= 0) return null;
        const buffer = fs.readFileSync(cachePath);
        this.maybePrune();
        return { buffer, mimeType: 'image/webp', fromCache: false };
      } catch {
        return null;
      } finally {
        this.inflight.delete(cachePath);
      }
    })();

    this.inflight.set(cachePath, task);
    return task;
  }

  public async getFileThumb(
    filePath: string,
    maxWidth: number,
    quality = 82,
  ): Promise<ThumbResult | null> {
    const clampedW = ThumbCache.clampWidth(maxWidth);
    if (!clampedW) return null;
    let stat: fs.Stats;
    try {
      stat = fs.statSync(filePath);
    } catch {
      return null;
    }
    if (!stat.isFile() || stat.size <= 0) return null;
    const normPath = path.resolve(filePath).replace(/\\/g, '/').toLowerCase();
    const key = `v1|file|${normPath}|${Math.floor(stat.mtimeMs)}|${stat.size}|w${clampedW}`;
    const hash = crypto.createHash('sha256').update(key).digest('hex').slice(0, 24);
    const cachePath = path.join(this.cacheDir, `${hash}.webp`);
    return this.runCached(cachePath, { src: path.resolve(filePath), maxW: clampedW, q: quality });
  }

  public async getBufferThumb(
    buf: Buffer,
    maxWidth: number,
    quality = 82,
  ): Promise<ThumbResult | null> {
    const clampedW = ThumbCache.clampWidth(maxWidth);
    if (!clampedW || !buf || buf.length === 0) return null;
    const bufHash = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 24);
    const key = `v1|buf|${bufHash}|w${clampedW}`;
    const hash = crypto.createHash('sha256').update(key).digest('hex').slice(0, 24);
    const cachePath = path.join(this.cacheDir, `${hash}.webp`);
    return this.runCached(cachePath, { b64: buf.toString('base64'), maxW: clampedW, q: quality });
  }

  public close(): void {
    if (this.activeJob) {
      const job = this.activeJob;
      this.activeJob = null;
      job.resolve(false);
    }
    while (this.queue.length > 0) {
      const j = this.queue.shift()!;
      j.resolve(false);
    }
    this.killWorker();
  }
}
