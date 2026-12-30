import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const STRATA_REPO_URL = 'https://github.com/alienskr/strata-studio';
export const STRATA_RAW_PKG_URL =
  'https://raw.githubusercontent.com/alienskr/strata-studio/main/package.json';
export const STRATA_COMMITS_API_URL =
  'https://api.github.com/repos/alienskr/strata-studio/commits/main';
export const STRATA_ZIP_URL =
  'https://github.com/alienskr/strata-studio/archive/refs/heads/main.zip';

const INSTALL_META_FILE = '.strata-install-meta.json';
const CACHE_TTL_MS = 10 * 60 * 1000;

export interface PluginInstallMeta {
  version?: string | null;
  commit?: string | null;
  updatedAt?: string | null;
}

export interface PluginUpdateCheckResult {
  ok: true;
  repoUrl: string;
  currentVersion: string;
  diskVersion: string;
  runningBuildId: string | null;
  diskBuildId: string | null;
  installMethod: 'git' | 'zip';
  branch: string | null;
  localCommit: string | null;
  localFullCommit: string | null;
  hasLocalChanges: boolean;
  latestVersion: string | null;
  remoteCommit: string | null;
  remoteFullCommit: string | null;
  remoteMessage: string | null;
  remoteDate: string | null;
  hasUpdate: boolean;
  localAhead: boolean;
  pendingRestart: boolean;
  cached: boolean;
  checkedAt: string;
}

export interface PluginUpdateRunResult {
  ok: true;
  action: 'updated' | 'dry_run';
  method: 'git' | 'zip';
  pluginRoot: string;
  previousVersion: string;
  newVersion: string;
  newCommit: string | null;
  newBuildId: string | null;
  ranNpmInstall: boolean;
  needsRestart: boolean;
}

interface CacheEntry {
  at: number;
  result: PluginUpdateCheckResult;
}

const checkCache = new Map<string, CacheEntry>();
let updateInProgress = false;

function parseSemver(raw: string): { core: number[]; pre: string[] } {
  const cleaned = String(raw || '').trim().replace(/^v/i, '');
  const [corePart = '', prePart = ''] = cleaned.split('-');
  const core = corePart.split('.').map((seg) => {
    const n = Number.parseInt(seg, 10);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  });
  while (core.length < 3) core.push(0);
  const pre = prePart ? prePart.split('.').filter(Boolean) : [];
  return { core, pre };
}

export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  const len = Math.max(pa.core.length, pb.core.length);
  for (let i = 0; i < len; i++) {
    const va = pa.core[i] ?? 0;
    const vb = pb.core[i] ?? 0;
    if (va !== vb) return va > vb ? 1 : -1;
  }
  if (pa.pre.length === 0 && pb.pre.length === 0) return 0;
  if (pa.pre.length === 0) return 1;
  if (pb.pre.length === 0) return -1;
  const preLen = Math.max(pa.pre.length, pb.pre.length);
  for (let i = 0; i < preLen; i++) {
    const sa = pa.pre[i];
    const sb = pb.pre[i];
    if (sa === undefined) return -1;
    if (sb === undefined) return 1;
    if (sa === sb) continue;
    const na = /^\d+$/.test(sa);
    const nb = /^\d+$/.test(sb);
    if (na && nb) return Number(sa) > Number(sb) ? 1 : -1;
    if (na) return -1;
    if (nb) return 1;
    return sa > sb ? 1 : -1;
  }
  return 0;
}

export function readInstalledVersion(pluginRoot: string): string {
  for (const name of ['package.json', 'plugin.json']) {
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(pluginRoot, name), 'utf-8'));
      if (typeof raw?.version === 'string' && raw.version.trim()) {
        return raw.version.trim().replace(/^v/i, '');
      }
    } catch {
      // try fallback file
    }
  }
  return '0.0.0';
}

export function readDiskBuildId(pluginRoot: string): string | null {
  try {
    const htmlPath = process.env.STRATA_APP_HTML || path.join(pluginRoot, 'dist', 'app.html');
    if (!fs.existsSync(htmlPath)) return null;
    const html = fs.readFileSync(htmlPath, 'utf-8');
    const m = html.match(/STRATA_BUILD:([a-f0-9]{8})/);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

function readInstallMeta(pluginRoot: string): PluginInstallMeta | null {
  try {
    const metaPath = path.join(pluginRoot, INSTALL_META_FILE);
    if (!fs.existsSync(metaPath)) return null;
    const parsed = JSON.parse(fs.readFileSync(metaPath, 'utf-8'));
    if (parsed && typeof parsed === 'object') return parsed as PluginInstallMeta;
  } catch {
    // ignore invalid meta
  }
  return null;
}

function writeInstallMeta(pluginRoot: string, meta: PluginInstallMeta): void {
  try {
    fs.writeFileSync(
      path.join(pluginRoot, INSTALL_META_FILE),
      JSON.stringify(meta, null, 2),
      'utf-8',
    );
  } catch {
    // best effort
  }
}

function execFileAsync(
  bin: string,
  args: string[],
  opts: { timeoutMs?: number; cwd?: string; shell?: boolean } = {},
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(
      bin,
      args,
      {
        timeout: opts.timeoutMs ?? 30_000,
        cwd: opts.cwd,
        windowsHide: true,
        maxBuffer: 8 * 1024 * 1024,
        shell: Boolean(opts.shell),
      },
      (err, stdout, stderr) => {
        if (err) {
          const detail = String(stderr || stdout || err.message || '').trim();
          reject(new Error(detail || `${bin} exited with error`));
          return;
        }
        resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
      },
    );
  });
}

async function inspectLocalInstall(pluginRoot: string): Promise<{
  installMethod: 'git' | 'zip';
  branch: string | null;
  localCommit: string | null;
  localFullCommit: string | null;
  hasLocalChanges: boolean;
}> {
  const hasGit = fs.existsSync(path.join(pluginRoot, '.git'));
  if (!hasGit) {
    const meta = readInstallMeta(pluginRoot);
    const full = typeof meta?.commit === 'string' && meta.commit.trim() ? meta.commit.trim() : null;
    return {
      installMethod: 'zip',
      branch: null,
      localCommit: full ? full.slice(0, 7) : null,
      localFullCommit: full,
      hasLocalChanges: false,
    };
  }

  let branch: string | null = null;
  let localFullCommit: string | null = null;
  let hasLocalChanges = false;
  try {
    const b = await execFileAsync('git', ['-C', pluginRoot, 'rev-parse', '--abbrev-ref', 'HEAD'], {
      timeoutMs: 10_000,
    });
    branch = b.stdout.trim() || null;
  } catch {
    // ignore
  }
  try {
    const c = await execFileAsync('git', ['-C', pluginRoot, 'rev-parse', 'HEAD'], {
      timeoutMs: 10_000,
    });
    localFullCommit = c.stdout.trim() || null;
  } catch {
    // ignore
  }
  try {
    const st = await execFileAsync('git', ['-C', pluginRoot, 'status', '--porcelain'], {
      timeoutMs: 10_000,
    });
    hasLocalChanges = Boolean(st.stdout.trim());
  } catch {
    // ignore
  }

  return {
    installMethod: 'git',
    branch,
    localCommit: localFullCommit ? localFullCommit.slice(0, 7) : null,
    localFullCommit,
    hasLocalChanges,
  };
}

async function extractZipArchive(zipPath: string, extractDir: string): Promise<void> {
  if (process.platform === 'win32') {
    try {
      await execFileAsync('tar', ['-xf', zipPath, '-C', extractDir], { timeoutMs: 60_000 });
      return;
    } catch {
      const escZip = zipPath.replace(/'/g, "''");
      const escDir = extractDir.replace(/'/g, "''");
      await execFileAsync(
        'powershell',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          `Expand-Archive -LiteralPath '${escZip}' -DestinationPath '${escDir}' -Force`,
        ],
        { timeoutMs: 60_000 },
      );
      return;
    }
  }
  try {
    await execFileAsync('unzip', ['-q', zipPath, '-d', extractDir], { timeoutMs: 60_000 });
  } catch {
    await execFileAsync('python3', ['-m', 'zipfile', '-e', zipPath, extractDir], { timeoutMs: 60_000 });
  }
}

function findExtractedPluginRoot(extractDir: string): string | null {
  const isPluginRoot = (dir: string) =>
    fs.existsSync(path.join(dir, 'package.json')) &&
    fs.existsSync(path.join(dir, 'src', 'server', 'index.ts'));
  if (isPluginRoot(extractDir)) return extractDir;
  for (const ent of fs.readdirSync(extractDir, { withFileTypes: true })) {
    if (!ent.isDirectory()) continue;
    const cand = path.join(extractDir, ent.name);
    if (isPluginRoot(cand)) return cand;
  }
  return null;
}

function readDepsSignature(pluginRoot: string): string {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(pluginRoot, 'package.json'), 'utf-8'));
    return JSON.stringify({
      dependencies: pkg?.dependencies || {},
      devDependencies: pkg?.devDependencies || {},
    });
  } catch {
    return '';
  }
}

async function fetchRemoteCommitInfo(): Promise<{
  remoteFullCommit: string | null;
  remoteMessage: string | null;
  remoteDate: string | null;
}> {
  const res = await fetch(STRATA_COMMITS_API_URL, {
    headers: {
      'User-Agent': 'STRATA-Studio',
      Accept: 'application/vnd.github+json',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) {
    throw new Error(`GitHub commits API HTTP ${res.status}`);
  }
  const data = (await res.json()) as any;
  const sha = typeof data?.sha === 'string' && data.sha.trim() ? data.sha.trim() : null;
  const rawMsg = typeof data?.commit?.message === 'string' ? data.commit.message : '';
  const firstLine = rawMsg.split(/\r?\n/)[0]?.trim() || null;
  const date =
    typeof data?.commit?.committer?.date === 'string'
      ? data.commit.committer.date
      : (typeof data?.commit?.author?.date === 'string' ? data.commit.author.date : null);
  return {
    remoteFullCommit: sha,
    remoteMessage: firstLine,
    remoteDate: date,
  };
}

export async function checkPluginUpdate(opts: {
  pluginRoot: string;
  runningVersion: string;
  runningBuildId?: string | null;
  force?: boolean;
  skipNetwork?: boolean;
}): Promise<PluginUpdateCheckResult> {
  const diskVersion = readInstalledVersion(opts.pluginRoot);
  const diskBuildId = readDiskBuildId(opts.pluginRoot);
  const runningBuildId = opts.runningBuildId ?? null;
  const pendingRestart =
    diskVersion !== opts.runningVersion ||
    Boolean(runningBuildId && diskBuildId && runningBuildId !== diskBuildId);

  const local = await inspectLocalInstall(opts.pluginRoot);

  if (opts.skipNetwork) {
    return {
      ok: true,
      repoUrl: STRATA_REPO_URL,
      currentVersion: opts.runningVersion,
      diskVersion,
      runningBuildId,
      diskBuildId,
      installMethod: local.installMethod,
      branch: local.branch,
      localCommit: local.localCommit,
      localFullCommit: local.localFullCommit,
      hasLocalChanges: local.hasLocalChanges,
      latestVersion: null,
      remoteCommit: null,
      remoteFullCommit: null,
      remoteMessage: null,
      remoteDate: null,
      hasUpdate: false,
      localAhead: false,
      pendingRestart,
      cached: false,
      checkedAt: new Date().toISOString(),
    };
  }

  const cacheHit = checkCache.get(opts.pluginRoot);
  if (!opts.force && cacheHit && Date.now() - cacheHit.at < CACHE_TTL_MS) {
    return {
      ...cacheHit.result,
      currentVersion: opts.runningVersion,
      diskVersion,
      runningBuildId,
      diskBuildId,
      installMethod: local.installMethod,
      branch: local.branch,
      localCommit: local.localCommit,
      localFullCommit: local.localFullCommit,
      hasLocalChanges: local.hasLocalChanges,
      pendingRestart,
      cached: true,
    };
  }

  let latestVersion: string | null = null;
  let remoteFullCommit: string | null = null;
  let remoteMessage: string | null = null;
  let remoteDate: string | null = null;

  const pkgPromise = fetch(STRATA_RAW_PKG_URL, {
    headers: { 'User-Agent': 'STRATA-Studio' },
    redirect: 'follow',
    signal: AbortSignal.timeout(12_000),
  }).then(async (res) => {
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const pkg = (await res.json()) as any;
    const ver = typeof pkg?.version === 'string' && pkg.version.trim()
      ? pkg.version.trim().replace(/^v/i, '')
      : null;
    return ver;
  });

  const commitPromise = fetchRemoteCommitInfo();

  const [pkgRes, commitRes] = await Promise.allSettled([pkgPromise, commitPromise]);
  if (pkgRes.status === 'fulfilled') {
    latestVersion = pkgRes.value;
  }
  if (commitRes.status === 'fulfilled') {
    remoteFullCommit = commitRes.value.remoteFullCommit;
    remoteMessage = commitRes.value.remoteMessage;
    remoteDate = commitRes.value.remoteDate;
  } else if (local.installMethod === 'git') {
    try {
      const ls = await execFileAsync(
        'git',
        ['-C', opts.pluginRoot, 'ls-remote', 'origin', 'refs/heads/main'],
        { timeoutMs: 12_000 },
      );
      const first = ls.stdout.trim().split(/\s+/)[0];
      if (first && /^[a-f0-9]{40}$/i.test(first)) {
        remoteFullCommit = first;
      }
    } catch {
      // ignore fallback failure
    }
  }

  if (!latestVersion && !remoteFullCommit) {
    throw new Error(
      `检查更新失败，请检查网络连接或代理。仓库地址：${STRATA_REPO_URL}`,
    );
  }

  let hasUpdate = false;
  let localAhead = false;

  if (latestVersion) {
    const cmp = compareSemver(latestVersion, opts.runningVersion);
    if (cmp > 0) {
      hasUpdate = true;
    } else if (cmp < 0) {
      localAhead = true;
    }
  }

  if (!hasUpdate && !localAhead && remoteFullCommit && local.localFullCommit && remoteFullCommit !== local.localFullCommit) {
    if (local.installMethod === 'git') {
      let ancestorOfHead = false;
      try {
        await execFileAsync(
          'git',
          ['-C', opts.pluginRoot, 'cat-file', '-e', `${remoteFullCommit}^{commit}`],
          { timeoutMs: 8_000 },
        );
        await execFileAsync(
          'git',
          ['-C', opts.pluginRoot, 'merge-base', '--is-ancestor', remoteFullCommit, 'HEAD'],
          { timeoutMs: 8_000 },
        );
        ancestorOfHead = true;
      } catch {
        ancestorOfHead = false;
      }
      if (ancestorOfHead) {
        localAhead = true;
      } else {
        hasUpdate = true;
      }
    } else {
      hasUpdate = true;
    }
  }

  const result: PluginUpdateCheckResult = {
    ok: true,
    repoUrl: STRATA_REPO_URL,
    currentVersion: opts.runningVersion,
    diskVersion,
    runningBuildId,
    diskBuildId,
    installMethod: local.installMethod,
    branch: local.branch,
    localCommit: local.localCommit,
    localFullCommit: local.localFullCommit,
    hasLocalChanges: local.hasLocalChanges,
    latestVersion,
    remoteCommit: remoteFullCommit ? remoteFullCommit.slice(0, 7) : null,
    remoteFullCommit,
    remoteMessage,
    remoteDate,
    hasUpdate,
    localAhead,
    pendingRestart,
    cached: false,
    checkedAt: new Date().toISOString(),
  };

  checkCache.set(opts.pluginRoot, { at: Date.now(), result });
  return result;
}

export async function runPluginUpdate(opts: {
  pluginRoot: string;
  runningVersion: string;
  dryRun?: boolean;
}): Promise<PluginUpdateRunResult> {
  if (updateInProgress) {
    throw new Error('正在执行插件更新，请稍候完成后再试');
  }

  const local = await inspectLocalInstall(opts.pluginRoot);
  const diskVersion = readInstalledVersion(opts.pluginRoot);
  const diskBuildId = readDiskBuildId(opts.pluginRoot);

  if (opts.dryRun) {
    return {
      ok: true,
      action: 'dry_run',
      method: local.installMethod,
      pluginRoot: opts.pluginRoot,
      previousVersion: opts.runningVersion,
      newVersion: diskVersion,
      newCommit: local.localCommit,
      newBuildId: diskBuildId,
      ranNpmInstall: false,
      needsRestart: false,
    };
  }

  updateInProgress = true;
  try {
    const prevDeps = readDepsSignature(opts.pluginRoot);

    if (local.installMethod === 'git') {
      if (local.hasLocalChanges) {
        throw new Error(
          '检测到插件目录存在未提交的本地修改，为避免覆盖代码已取消自动更新；请先提交或暂存本地改动后重试',
        );
      }
      if (local.branch && local.branch !== 'main') {
        throw new Error(`当前处于分支 ${local.branch}，一键更新仅支持 main 分支`);
      }
      try {
        await execFileAsync('git', ['-C', opts.pluginRoot, 'pull', '--ff-only'], {
          timeoutMs: 60_000,
        });
      } catch (err: any) {
        throw new Error(
          `通过 git 更新 STRATA Studio 失败：${err?.message || err}。仓库地址：${STRATA_REPO_URL}`,
        );
      }
    } else {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'strata-self-update-'));
      try {
        const zipPath = path.join(tmpDir, 'strata-studio.zip');
        const extractDir = path.join(tmpDir, 'extracted');
        fs.mkdirSync(extractDir, { recursive: true });

        let res: Response;
        try {
          res = await fetch(STRATA_ZIP_URL, {
            headers: { 'User-Agent': 'STRATA-Studio' },
            redirect: 'follow',
            signal: AbortSignal.timeout(60_000),
          });
        } catch (err: any) {
          throw new Error(
            `下载 STRATA Studio 更新包失败（请检查网络连接或代理）：${err?.message || err}。仓库地址：${STRATA_REPO_URL}`,
          );
        }
        if (!res.ok) {
          throw new Error(
            `下载 STRATA Studio 更新包失败（HTTP ${res.status}）。仓库地址：${STRATA_REPO_URL}`,
          );
        }
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.byteLength <= 4096) {
          throw new Error('下载到的更新包体积异常，已中止更新');
        }
        fs.writeFileSync(zipPath, buf);

        await extractZipArchive(zipPath, extractDir);
        const extractedRoot = findExtractedPluginRoot(extractDir);
        if (!extractedRoot) {
          throw new Error('解压后的更新包缺少 package.json 或 src/server/index.ts，已中止更新');
        }

        fs.cpSync(extractedRoot, opts.pluginRoot, { recursive: true, force: true });
      } finally {
        try {
          fs.rmSync(tmpDir, { recursive: true, force: true });
        } catch {
          // ignore temp cleanup failure
        }
      }

      let latestSha: string | null = null;
      try {
        const info = await fetchRemoteCommitInfo();
        latestSha = info.remoteFullCommit;
      } catch {
        // best effort
      }
      writeInstallMeta(opts.pluginRoot, {
        version: readInstalledVersion(opts.pluginRoot),
        commit: latestSha,
        updatedAt: new Date().toISOString(),
      });
    }

    const nextDeps = readDepsSignature(opts.pluginRoot);
    const missingNodeModules = !fs.existsSync(path.join(opts.pluginRoot, 'node_modules'));
    let ranNpmInstall = false;
    if (nextDeps !== prevDeps || missingNodeModules) {
      const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';
      await execFileAsync(npmBin, ['install'], {
        cwd: opts.pluginRoot,
        timeoutMs: 180_000,
        shell: process.platform === 'win32',
      });
      ranNpmInstall = true;
    }

    const buildScript = path.join(opts.pluginRoot, 'scripts', 'build.mjs');
    if (!fs.existsSync(buildScript)) {
      throw new Error('更新后缺少 scripts/build.mjs，请检查插件目录完整性');
    }
    await execFileAsync(process.execPath, [buildScript], {
      cwd: opts.pluginRoot,
      timeoutMs: 120_000,
    });

    const serverMjs = path.join(opts.pluginRoot, 'dist', 'server.mjs');
    const appHtml = path.join(opts.pluginRoot, 'dist', 'app.html');
    if (!fs.existsSync(serverMjs) || !fs.existsSync(appHtml)) {
      throw new Error('构建完成但缺少 dist/server.mjs 或 dist/app.html');
    }

    checkCache.delete(opts.pluginRoot);
    const updatedLocal = await inspectLocalInstall(opts.pluginRoot);
    const newVersion = readInstalledVersion(opts.pluginRoot);
    const newBuildId = readDiskBuildId(opts.pluginRoot);

    return {
      ok: true,
      action: 'updated',
      method: local.installMethod,
      pluginRoot: opts.pluginRoot,
      previousVersion: opts.runningVersion,
      newVersion,
      newCommit: updatedLocal.localCommit,
      newBuildId,
      ranNpmInstall,
      needsRestart: true,
    };
  } finally {
    updateInProgress = false;
  }
}
