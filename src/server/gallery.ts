import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import type { ComfyClient } from './comfy.js';
import type { ComfyImageRef, RunRecord } from './state.js';
import { analyzeWorkflow, isApiWorkflow } from './workflow.js';

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ALLOWED_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp']);
const MAX_CACHE_ENTRIES = 1500;
const MAX_TEXT_CHUNK_BYTES = 4 * 1024 * 1024;

interface CachedMeta {
  mtimeMs: number;
  size: number;
  hasGraph: boolean;
  loraCount: number;
  seed: number;
  hasSecondPass: boolean;
  skippedSecondPass: boolean;
  presetName: string;
}

const metaCache = new Map<string, CachedMeta>();

export interface GalleryItem {
  id: string;
  source: 'local' | 'history';
  title: string;
  filename: string;
  date: string;
  timeText: string;
  mtimeMs: number;
  localPath: string | null;
  promptId: string | null;
  runId: string | null;
  comfyImage: ComfyImageRef | null;
  imageCount: number;
  hasGraph: boolean;
  loraCount: number;
  seed: number;
  hasSecondPass: boolean;
  skippedSecondPass: boolean;
  presetName: string;
}

export interface GalleryListResult {
  totalAll: number;
  totalFiltered: number;
  page: number;
  pageSize: number;
  totalPages: number;
  dates: Array<{ date: string; count: number }>;
  items: GalleryItem[];
}

export function parseComfyJson(raw: string): any {
  try {
    return JSON.parse(raw);
  } catch {
    const sanitized = raw.replace(
      /"(?:\\.|[^"\\])*"|-?\b(?:Infinity|NaN)\b/g,
      (m) => (m[0] === '"' ? m : 'null'),
    );
    return JSON.parse(sanitized);
  }
}

function parseItxtPromptPayload(chunkData: Buffer): string | null {
  const kwEnd = chunkData.indexOf(0);
  if (kwEnd <= 0) return null;
  const keyword = chunkData.subarray(0, kwEnd).toString('latin1');
  if (keyword !== 'prompt') return null;
  if (kwEnd + 3 > chunkData.length) return null;
  const compressionFlag = chunkData[kwEnd + 1];
  const langEnd = chunkData.indexOf(0, kwEnd + 3);
  if (langEnd < 0) return null;
  const transEnd = chunkData.indexOf(0, langEnd + 1);
  if (transEnd < 0) return null;
  const textSlice = chunkData.subarray(transEnd + 1);
  if (compressionFlag === 1) {
    try {
      return zlib.inflateSync(textSlice).toString('utf-8');
    } catch {
      return null;
    }
  }
  return textSlice.toString('utf-8');
}

export function extractPngPromptGraph(filePath: string): Record<string, any> | null {
  if (!filePath.toLowerCase().endsWith('.png')) return null;
  let fd: number | null = null;
  try {
    fd = fs.openSync(filePath, 'r');
    const stat = fs.fstatSync(fd);
    if (stat.size < 33) return null;

    const sig = Buffer.allocUnsafe(8);
    if (fs.readSync(fd, sig, 0, 8, 0) !== 8 || !sig.equals(PNG_SIG)) {
      return null;
    }

    const header = Buffer.allocUnsafe(8);
    let offset = 8;
    while (offset + 8 <= stat.size) {
      if (fs.readSync(fd, header, 0, 8, offset) !== 8) break;
      const len = header.readUInt32BE(0);
      const type = header.toString('ascii', 4, 8);
      if (type === 'IEND') break;

      if ((type === 'tEXt' || type === 'iTXt') && len > 0 && len <= MAX_TEXT_CHUNK_BYTES && offset + 8 + len <= stat.size) {
        const data = Buffer.allocUnsafe(len);
        if (fs.readSync(fd, data, 0, len, offset + 8) === len) {
          let rawText: string | null = null;
          if (type === 'tEXt') {
            const nul = data.indexOf(0);
            if (nul > 0 && data.subarray(0, nul).toString('latin1') === 'prompt') {
              rawText = data.subarray(nul + 1).toString('utf-8');
            }
          } else {
            rawText = parseItxtPromptPayload(data);
          }
          if (rawText) {
            try {
              const parsed = parseComfyJson(rawText);
              if (parsed && isApiWorkflow(parsed)) {
                return parsed as Record<string, any>;
              }
            } catch {
              // Ignore malformed prompt metadata
            }
          }
        }
      }
      offset += 12 + len;
    }
    return null;
  } catch {
    return null;
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // Ignore close errors
      }
    }
  }
}

function detectSkippedSecondPassGraph(
  graph: Record<string, any>,
  filename: string,
  hasSecondPass: boolean,
): boolean {
  if (hasSecondPass) return false;
  if (graph['strata_firstpass_preview'] || graph['strata_firstpass_decode']) return true;
  const nodes = Object.values(graph);
  if (nodes.some((n: any) => n?._meta?.strata_skipped_second_pass === true)) return true;
  if (/^strata_\d+_/i.test(filename)) {
    const hasSaveNode = nodes.some((n: any) => /save.*image|imagesave|saveanimated/i.test(String(n?.class_type || '')));
    if (!hasSaveNode) return true;
  }
  return false;
}

export function inspectPngWorkflowMeta(
  filePath: string,
  mtimeMs: number,
  size: number,
): Omit<CachedMeta, 'mtimeMs' | 'size'> {
  if (!filePath.toLowerCase().endsWith('.png')) {
    return { hasGraph: false, loraCount: 0, seed: -1, hasSecondPass: false, skippedSecondPass: false, presetName: '' };
  }
  const key = path.resolve(filePath).toLowerCase();
  const cached = metaCache.get(key);
  if (cached && cached.mtimeMs === mtimeMs && cached.size === size) {
    return {
      hasGraph: cached.hasGraph,
      loraCount: cached.loraCount,
      seed: cached.seed,
      hasSecondPass: cached.hasSecondPass,
      skippedSecondPass: cached.skippedSecondPass,
      presetName: cached.presetName,
    };
  }

  const graph = extractPngPromptGraph(filePath);
  let entry: CachedMeta;
  if (!graph) {
    entry = { mtimeMs, size, hasGraph: false, loraCount: 0, seed: -1, hasSecondPass: false, skippedSecondPass: false, presetName: '' };
  } else {
    const analysis = analyzeWorkflow(graph);
    const hasSecondPass = Boolean(analysis.secondPassInfo?.hasSecondPass);
    const skippedSecondPass = detectSkippedSecondPassGraph(graph, path.basename(filePath), hasSecondPass);
    entry = {
      mtimeMs,
      size,
      hasGraph: true,
      loraCount: analysis.rows.length,
      seed: analysis.seed,
      hasSecondPass,
      skippedSecondPass,
      presetName: analysis.presetName || '',
    };
  }

  if (metaCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = metaCache.keys().next().value;
    if (oldest) metaCache.delete(oldest);
  }
  metaCache.set(key, entry);
  return {
    hasGraph: entry.hasGraph,
    loraCount: entry.loraCount,
    seed: entry.seed,
    hasSecondPass: entry.hasSecondPass,
    skippedSecondPass: entry.skippedSecondPass,
    presetName: entry.presetName,
  };
}

export function formatLocalDate(ms: number): string {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatLocalTime(ms: number): string {
  const d = new Date(ms);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

interface Candidate {
  id: string;
  source: 'local' | 'history';
  title: string;
  filename: string;
  date: string;
  timeText: string;
  mtimeMs: number;
  size: number;
  localPath: string | null;
  promptId: string | null;
  runId: string | null;
  comfyImage: ComfyImageRef | null;
  imageCount: number;
  promptGraph: Record<string, any> | null;
  presetNameHint: string;
  skippedSecondPassHint: boolean;
}

export async function listGallery(opts: {
  outputDir: string;
  comfyUrl: string;
  runs: RunRecord[];
  comfy: ComfyClient;
  hiddenPromptIds?: Set<string>;
  date?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}): Promise<GalleryListResult> {
  const runByBase = new Map<string, RunRecord>();
  const runByPromptId = new Map<string, RunRecord>();
  const seenPromptIds = new Set<string>();

  for (const r of opts.runs) {
    if (r.localOutputPath) {
      runByBase.set(path.basename(r.localOutputPath).toLowerCase(), r);
    }
    if (r.promptId) {
      runByPromptId.set(r.promptId, r);
    }
  }

  const candidates: Candidate[] = [];

  // 1. Scan top-level image files in outputDir
  if (opts.outputDir && fs.existsSync(opts.outputDir)) {
    let dirEntries: fs.Dirent[] = [];
    try {
      dirEntries = fs.readdirSync(opts.outputDir, { withFileTypes: true });
    } catch {
      dirEntries = [];
    }
    for (const ent of dirEntries) {
      if (!ent.isFile()) continue;
      const ext = path.extname(ent.name).toLowerCase();
      if (!ALLOWED_EXTS.has(ext)) continue;
      const fullPath = path.join(opts.outputDir, ent.name);
      let stat: fs.Stats;
      try {
        stat = fs.statSync(fullPath);
      } catch {
        continue;
      }
      if (stat.size === 0) continue;
      const normPath = fullPath.replace(/\\/g, '/');
      const matchedRun = runByBase.get(ent.name.toLowerCase()) || null;
      if (matchedRun?.promptId) seenPromptIds.add(matchedRun.promptId);
      const mtimeMs = stat.mtimeMs;
      candidates.push({
        id: `local:${ent.name}`,
        source: 'local',
        title: matchedRun?.presetName || ent.name.replace(/\.[^/.]+$/, ''),
        filename: ent.name,
        date: formatLocalDate(mtimeMs),
        timeText: formatLocalTime(mtimeMs),
        mtimeMs,
        size: stat.size,
        localPath: normPath,
        promptId: matchedRun?.promptId || null,
        runId: matchedRun?.id || null,
        comfyImage: matchedRun?.comfyImage || null,
        imageCount: 1,
        promptGraph: null,
        presetNameHint: matchedRun?.presetName || '',
        skippedSecondPassHint: Boolean(matchedRun?.skippedSecondPass),
      });
    }
  }

  // 2. Best-effort merge ComfyUI recent history not already covered by local files
  try {
    const history = await opts.comfy.getRecentHistory(opts.comfyUrl, 60);
    history.forEach((h, idx) => {
      if (!h.images || h.images.length === 0) return;
      if (seenPromptIds.has(h.promptId)) return;
      if (opts.hiddenPromptIds?.has(h.promptId)) return;
      const primary = h.images.find((i) => i.type === 'output') || h.images[0];
      const mtimeMs = typeof h.timestampMs === 'number' && Number.isFinite(h.timestampMs)
        ? h.timestampMs
        : Date.now() - idx * 1000;
      const matchedRun = runByPromptId.get(h.promptId) || null;
      candidates.push({
        id: `hist:${h.promptId}`,
        source: 'history',
        title: matchedRun?.presetName || h.title,
        filename: primary.filename,
        date: formatLocalDate(mtimeMs),
        timeText: formatLocalTime(mtimeMs),
        mtimeMs,
        size: 0,
        localPath: null,
        promptId: h.promptId,
        runId: matchedRun?.id || null,
        comfyImage: primary,
        imageCount: h.images.length,
        promptGraph: h.prompt,
        presetNameHint: matchedRun?.presetName || '',
        skippedSecondPassHint: Boolean(matchedRun?.skippedSecondPass),
      });
    });
  } catch {
    // Offline ComfyUI is fine; local files still render
  }

  candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);

  // 3. Aggregate dates across all candidates
  const dateCounts = new Map<string, number>();
  for (const c of candidates) {
    dateCounts.set(c.date, (dateCounts.get(c.date) || 0) + 1);
  }
  const dates = Array.from(dateCounts.entries())
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([date, count]) => ({ date, count }));

  // 4. Filter by date and search text
  const filterDate = opts.date && opts.date !== 'ALL' ? opts.date.trim() : '';
  const q = (opts.search || '').trim().toLowerCase();
  const filtered = candidates.filter((c) => {
    if (filterDate && c.date !== filterDate) return false;
    if (q) {
      const hay = `${c.filename} ${c.title} ${c.presetNameHint}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  // 5. Paginate before inspecting PNG metadata
  const pageSize = Math.min(60, Math.max(6, opts.pageSize ?? 18));
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const page = Math.min(totalPages, Math.max(1, opts.page ?? 1));
  const slice = filtered.slice((page - 1) * pageSize, page * pageSize);

  // 6. Enrich metadata only for the visible page slice
  const items: GalleryItem[] = slice.map((c) => {
    let hasGraph = false;
    let loraCount = 0;
    let seed = -1;
    let hasSecondPass = false;
    let metaSkippedSecondPass = false;
    let presetName = c.presetNameHint;

    if (c.source === 'local' && c.localPath) {
      const meta = inspectPngWorkflowMeta(c.localPath, c.mtimeMs, c.size);
      hasGraph = meta.hasGraph;
      loraCount = meta.loraCount;
      seed = meta.seed;
      hasSecondPass = meta.hasSecondPass;
      metaSkippedSecondPass = meta.skippedSecondPass;
      if (!presetName) presetName = meta.presetName;
    } else if (c.source === 'history' && c.promptGraph && isApiWorkflow(c.promptGraph)) {
      const analysis = analyzeWorkflow(c.promptGraph);
      hasGraph = true;
      loraCount = analysis.rows.length;
      seed = analysis.seed;
      hasSecondPass = Boolean(analysis.secondPassInfo?.hasSecondPass);
      metaSkippedSecondPass = detectSkippedSecondPassGraph(c.promptGraph, c.filename, hasSecondPass);
      if (!presetName) presetName = analysis.presetName || '';
    }

    return {
      id: c.id,
      source: c.source,
      title: c.title,
      filename: c.filename,
      date: c.date,
      timeText: c.timeText,
      mtimeMs: c.mtimeMs,
      localPath: c.localPath,
      promptId: c.promptId,
      runId: c.runId,
      comfyImage: c.comfyImage,
      imageCount: c.imageCount,
      hasGraph,
      loraCount,
      seed,
      hasSecondPass,
      skippedSecondPass: Boolean(c.skippedSecondPassHint || metaSkippedSecondPass),
      presetName,
    };
  });

  return {
    totalAll: candidates.length,
    totalFiltered: filtered.length,
    page,
    pageSize,
    totalPages,
    dates,
    items,
  };
}
