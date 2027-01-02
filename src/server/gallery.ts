import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import type { ComfyClient } from './comfy.js';
import type { ComfyImageRef, RunRecord } from './state.js';
import { analyzeWorkflow, displayLoraName, isApiWorkflow } from './workflow.js';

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

export interface RawImageMetadata {
  format: 'png' | 'webp' | 'jpeg' | 'unknown';
  width: number | null;
  height: number | null;
  promptGraph: Record<string, any> | null;
  uiWorkflow: Record<string, any> | null;
  rawParameters: string | null;
}

export interface ComfyMetadataReport {
  filename: string;
  format: string;
  width: number | null;
  height: number | null;
  latentWidth: number | null;
  latentHeight: number | null;
  hasApiWorkflow: boolean;
  hasUiWorkflow: boolean;
  hasMetadata: boolean;
  nodeCount: number;
  loraNodeLabel: string;
  loraSlotCount: number;
  presetName: string;
  rows: Array<{ id: string; w: number; on: boolean }>;
  loraString: string;
  positivePrompt: string;
  negativePrompt: string;
  seed: number;
  hasSecondPass: boolean;
  secondPassSummary: string;
  models: Array<{ role: string; name: string }>;
  sampler: {
    steps?: number;
    cfg?: number;
    samplerName?: string;
    scheduler?: string;
    denoise?: number;
  } | null;
  workflowJson: string | null;
  workflowFilename: string;
  summaryText: string;
  rawParameters: string | null;
  promptGraph: Record<string, any> | null;
}

function parseItxtChunk(chunkData: Buffer): { keyword: string; text: string } | null {
  const kwEnd = chunkData.indexOf(0);
  if (kwEnd <= 0) return null;
  const keyword = chunkData.subarray(0, kwEnd).toString('latin1');
  if (kwEnd + 3 > chunkData.length) return null;
  const compressionFlag = chunkData[kwEnd + 1];
  const langEnd = chunkData.indexOf(0, kwEnd + 3);
  if (langEnd < 0) return null;
  const transEnd = chunkData.indexOf(0, langEnd + 1);
  if (transEnd < 0) return null;
  const textSlice = chunkData.subarray(transEnd + 1);
  if (compressionFlag === 1) {
    try {
      return { keyword, text: zlib.inflateSync(textSlice).toString('utf-8') };
    } catch {
      return null;
    }
  }
  return { keyword, text: textSlice.toString('utf-8') };
}

function parseZtxtChunk(chunkData: Buffer): { keyword: string; text: string } | null {
  const kwEnd = chunkData.indexOf(0);
  if (kwEnd <= 0 || kwEnd + 2 > chunkData.length) return null;
  const keyword = chunkData.subarray(0, kwEnd).toString('latin1');
  const compMethod = chunkData[kwEnd + 1];
  if (compMethod !== 0) return null;
  try {
    return { keyword, text: zlib.inflateSync(chunkData.subarray(kwEnd + 2)).toString('utf-8') };
  } catch {
    return null;
  }
}

function extractBalancedJsonObject(str: string, startIdx: number): string | null {
  if (startIdx < 0 || str[startIdx] !== '{') return null;
  let depth = 0;
  let inStr = false;
  let escape = false;
  for (let i = startIdx; i < str.length; i++) {
    const ch = str[i];
    if (escape) {
      escape = false;
      continue;
    }
    if (ch === '\\' && inStr) {
      escape = true;
      continue;
    }
    if (ch === '"') {
      inStr = !inStr;
      continue;
    }
    if (inStr) continue;
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        return str.slice(startIdx, i + 1);
      }
    }
  }
  return null;
}

function scanTextForComfyJson(
  text: string,
  meta: RawImageMetadata,
): void {
  const promptMatch = text.match(/(?:^|[\x00-\x1f\s])Prompt\s*:\s*\{/i);
  if (promptMatch && !meta.promptGraph) {
    const braceIdx = text.indexOf('{', promptMatch.index ?? 0);
    const jsonStr = extractBalancedJsonObject(text, braceIdx);
    if (jsonStr) {
      try {
        const parsed = parseComfyJson(jsonStr);
        if (parsed && isApiWorkflow(parsed)) meta.promptGraph = parsed;
      } catch {
        // ignore malformed json
      }
    }
  }
  const wfMatch = text.match(/(?:^|[\x00-\x1f\s])Workflow\s*:\s*\{/i);
  if (wfMatch && !meta.uiWorkflow) {
    const braceIdx = text.indexOf('{', wfMatch.index ?? 0);
    const jsonStr = extractBalancedJsonObject(text, braceIdx);
    if (jsonStr) {
      try {
        const parsed = parseComfyJson(jsonStr);
        if (parsed && typeof parsed === 'object') meta.uiWorkflow = parsed;
      } catch {
        // ignore malformed json
      }
    }
  }
}

export function extractComfyMetadataFromBuffer(buf: Buffer, filename = ''): RawImageMetadata {
  const meta: RawImageMetadata = {
    format: 'unknown',
    width: null,
    height: null,
    promptGraph: null,
    uiWorkflow: null,
    rawParameters: null,
  };
  if (!buf || buf.length < 12) return meta;

  // 1. PNG
  if (buf.subarray(0, 8).equals(PNG_SIG)) {
    meta.format = 'png';
    let offset = 8;
    while (offset + 8 <= buf.length) {
      const len = buf.readUInt32BE(offset);
      const type = buf.toString('ascii', offset + 4, offset + 8);
      if (type === 'IEND') break;
      if (offset + 8 + len > buf.length) break;
      const data = buf.subarray(offset + 8, offset + 8 + len);

      if (type === 'IHDR' && data.length >= 8) {
        meta.width = data.readUInt32BE(0);
        meta.height = data.readUInt32BE(4);
      } else if ((type === 'tEXt' || type === 'iTXt' || type === 'zTXt') && len > 0 && len <= MAX_TEXT_CHUNK_BYTES) {
        let entry: { keyword: string; text: string } | null = null;
        if (type === 'tEXt') {
          const nul = data.indexOf(0);
          if (nul > 0) {
            entry = {
              keyword: data.subarray(0, nul).toString('latin1'),
              text: data.subarray(nul + 1).toString('utf-8'),
            };
          }
        } else if (type === 'iTXt') {
          entry = parseItxtChunk(data);
        } else {
          entry = parseZtxtChunk(data);
        }
        if (entry) {
          const kw = entry.keyword.toLowerCase();
          if (kw === 'prompt' && !meta.promptGraph) {
            try {
              const parsed = parseComfyJson(entry.text);
              if (parsed && isApiWorkflow(parsed)) meta.promptGraph = parsed;
            } catch {
              // ignore malformed prompt chunk
            }
          } else if (kw === 'workflow' && !meta.uiWorkflow) {
            try {
              const parsed = parseComfyJson(entry.text);
              if (parsed && typeof parsed === 'object') meta.uiWorkflow = parsed;
            } catch {
              // ignore malformed workflow chunk
            }
          } else if (kw === 'parameters' && !meta.rawParameters) {
            meta.rawParameters = entry.text;
          }
        }
      }
      offset += 12 + len;
    }
    return meta;
  }

  // 2. WebP (RIFF....WEBP)
  if (
    buf.length >= 16 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    meta.format = 'webp';
    let offset = 12;
    while (offset + 8 <= buf.length) {
      const fourcc = buf.toString('ascii', offset, offset + 4);
      const size = buf.readUInt32LE(offset + 4);
      const dataStart = offset + 8;
      const dataEnd = Math.min(buf.length, dataStart + size);
      const data = buf.subarray(dataStart, dataEnd);
      if (fourcc === 'VP8X' && data.length >= 10) {
        meta.width = 1 + (data[4] | (data[5] << 8) | (data[6] << 16));
        meta.height = 1 + (data[7] | (data[8] << 8) | (data[9] << 16));
      } else if (fourcc === 'EXIF' || fourcc === 'XMP ') {
        const text = data.toString('utf-8');
        scanTextForComfyJson(text, meta);
      }
      offset = dataStart + size + (size % 2);
    }
    return meta;
  }

  // 3. JPEG marker sniff (best effort for dimensions / fallback label)
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    meta.format = 'jpeg';
    let offset = 2;
    while (offset + 4 < buf.length) {
      if (buf[offset] !== 0xff) {
        offset++;
        continue;
      }
      const marker = buf[offset + 1];
      if (marker === 0xd9 || marker === 0xda) break;
      const segLen = buf.readUInt16BE(offset + 2);
      if (segLen < 2 || offset + 2 + segLen > buf.length) break;
      if ((marker === 0xc0 || marker === 0xc2) && segLen >= 7) {
        meta.height = buf.readUInt16BE(offset + 5);
        meta.width = buf.readUInt16BE(offset + 7);
      } else if (marker === 0xe1 && segLen > 8) {
        const text = buf.subarray(offset + 4, offset + 2 + segLen).toString('utf-8');
        scanTextForComfyJson(text, meta);
      }
      offset += 2 + segLen;
    }
    return meta;
  }

  if (filename.toLowerCase().endsWith('.png')) meta.format = 'png';
  else if (filename.toLowerCase().endsWith('.webp')) meta.format = 'webp';
  else if (/\.(jpe?g)$/i.test(filename)) meta.format = 'jpeg';
  return meta;
}

export function extractComfyMetadataFromFile(filePath: string): RawImageMetadata {
  const stat = fs.statSync(filePath);
  if (stat.size > 64 * 1024 * 1024) {
    throw new Error('图片超过 64MB，无法解析元数据');
  }
  const buf = fs.readFileSync(filePath);
  return extractComfyMetadataFromBuffer(buf, path.basename(filePath));
}

function sanitizeWorkflowFilename(rawName: string): string {
  const base = (rawName || 'strata_workflow')
    .replace(/\.[^/.]+$/, '')
    .replace(/[\\/:*?"<>|]+/g, '_')
    .trim()
    .slice(0, 64) || 'strata_workflow';
  return `${base}_workflow.json`;
}

function extractModelsFromGraph(graph: Record<string, any>): Array<{ role: string; name: string }> {
  const models: Array<{ role: string; name: string }> = [];
  const seen = new Set<string>();
  const add = (role: string, raw: unknown) => {
    if (typeof raw !== 'string') return;
    const clean = raw.trim().replace(/\\/g, '/');
    if (!clean) return;
    const key = `${role}:${clean.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    models.push({ role, name: clean });
  };
  for (const node of Object.values(graph)) {
    const ct = String(node?.class_type || '');
    const inp = node?.inputs;
    if (!inp || typeof inp !== 'object') continue;
    if (/ckpt|checkpoint/i.test(ct) || typeof inp.ckpt_name === 'string') add('Checkpoint', inp.ckpt_name);
    if (/unet|diffusionmodel/i.test(ct) || typeof inp.unet_name === 'string') add('UNET', inp.unet_name);
    if (/cliploader/i.test(ct)) {
      add('CLIP', inp.clip_name);
      add('CLIP', inp.clip_name1);
      add('CLIP', inp.clip_name2);
    }
    if (/vaeloader/i.test(ct) || typeof inp.vae_name === 'string') add('VAE', inp.vae_name);
  }
  return models.slice(0, 8);
}

function extractSamplerFromGraph(
  graph: Record<string, any>,
  samplerIds: string[],
): ComfyMetadataReport['sampler'] {
  const sid = samplerIds[0];
  const node = sid ? graph[sid] : null;
  if (!node?.inputs || typeof node.inputs !== 'object') return null;
  const inp = node.inputs;
  const s: NonNullable<ComfyMetadataReport['sampler']> = {};
  if (typeof inp.steps === 'number' && Number.isFinite(inp.steps)) s.steps = inp.steps;
  if (typeof inp.cfg === 'number' && Number.isFinite(inp.cfg)) s.cfg = inp.cfg;
  if (typeof inp.sampler_name === 'string' && inp.sampler_name.trim()) s.samplerName = inp.sampler_name.trim();
  if (typeof inp.scheduler === 'string' && inp.scheduler.trim()) s.scheduler = inp.scheduler.trim();
  if (typeof inp.denoise === 'number' && Number.isFinite(inp.denoise)) s.denoise = inp.denoise;
  return Object.keys(s).length > 0 ? s : null;
}

function extractLatentSizeFromGraph(graph: Record<string, any>): { w: number | null; h: number | null } {
  for (const node of Object.values(graph)) {
    const ct = String(node?.class_type || '');
    if (!/empty.*latent/i.test(ct)) continue;
    const w = typeof node?.inputs?.width === 'number' ? node.inputs.width : null;
    const h = typeof node?.inputs?.height === 'number' ? node.inputs.height : null;
    if (w && h) return { w, h };
  }
  return { w: null, h: null };
}

export function buildComfyMetadataReport(opts: {
  promptGraph?: Record<string, any> | null;
  uiWorkflow?: Record<string, any> | null;
  rawParameters?: string | null;
  width?: number | null;
  height?: number | null;
  format?: string | null;
  filename?: string;
  fallbackRun?: RunRecord | null;
}): ComfyMetadataReport {
  const promptGraph = opts.promptGraph && isApiWorkflow(opts.promptGraph) ? opts.promptGraph : null;
  const uiWorkflow = opts.uiWorkflow && typeof opts.uiWorkflow === 'object' ? opts.uiWorkflow : null;
  const fallbackRun = opts.fallbackRun || null;
  const filename = opts.filename || fallbackRun?.workflowTitle || 'image.png';

  const analysis = promptGraph ? analyzeWorkflow(promptGraph) : null;
  const rows = analysis
    ? analysis.rows.map((r) => ({ id: r.id, w: r.w, on: r.on }))
    : (fallbackRun?.rows || []).map((r) => ({ id: r.id, w: r.w, on: r.on }));
  const loraString = rows
    .filter((r) => r.on && r.w !== 0)
    .map((r) => `<lora:${displayLoraName(r.id)}:${r.w.toFixed(2)}>`)
    .join(' ');
  const positivePrompt = analysis?.prompt || fallbackRun?.fullPrompt || '';
  const negativePrompt = analysis?.negativePrompt || fallbackRun?.negativePrompt || '';
  const seed = analysis && analysis.seed >= 0
    ? analysis.seed
    : (fallbackRun && typeof fallbackRun.seed === 'number' && fallbackRun.seed >= 0 ? fallbackRun.seed : -1);
  const presetName = fallbackRun?.presetName || analysis?.presetName || filename.replace(/\.[^/.]+$/, '');
  const models = promptGraph ? extractModelsFromGraph(promptGraph) : [];
  const sampler = promptGraph && analysis ? extractSamplerFromGraph(promptGraph, analysis.samplerIds) : null;
  const latent = promptGraph ? extractLatentSizeFromGraph(promptGraph) : { w: null, h: null };
  const nodeCount = promptGraph
    ? Object.keys(promptGraph).length
    : (Array.isArray(uiWorkflow?.nodes) ? uiWorkflow.nodes.length : 0);

  const workflowJson = promptGraph
    ? JSON.stringify(promptGraph, null, 2)
    : (uiWorkflow ? JSON.stringify(uiWorkflow, null, 2) : null);

  const summaryLines: string[] = [
    `文件：${filename}`,
    `预设 / 标题：${presetName}`,
  ];
  if (opts.width && opts.height) {
    summaryLines.push(`图片尺寸：${opts.width} × ${opts.height}`);
  } else if (latent.w && latent.h) {
    summaryLines.push(`潜空间尺寸：${latent.w} × ${latent.h}`);
  }
  if (seed >= 0) summaryLines.push(`Seed：${seed}`);
  if (sampler) {
    const sp: string[] = [];
    if (sampler.samplerName) sp.push(sampler.samplerName);
    if (sampler.scheduler) sp.push(sampler.scheduler);
    if (sampler.steps !== undefined) sp.push(`steps ${sampler.steps}`);
    if (sampler.cfg !== undefined) sp.push(`cfg ${sampler.cfg}`);
    if (sampler.denoise !== undefined) sp.push(`denoise ${sampler.denoise}`);
    if (sp.length > 0) summaryLines.push(`采样器：${sp.join(' / ')}`);
  }
  if (models.length > 0) {
    summaryLines.push(`模型：\n${models.map((m) => `- ${m.role}: ${m.name}`).join('\n')}`);
  }
  if (rows.length > 0) {
    const active = rows.filter((r) => r.on && r.w !== 0);
    summaryLines.push(
      `LoRA（${active.length}/${rows.length}）：\n${rows.map((r) => `- ${r.on ? '' : '[OFF] '}${displayLoraName(r.id)}: ${r.w.toFixed(2)}`).join('\n')}`,
    );
  }
  if (positivePrompt) summaryLines.push(`正向提示词：\n${positivePrompt}`);
  if (negativePrompt) summaryLines.push(`反向提示词：\n${negativePrompt}`);

  return {
    filename,
    format: String(opts.format || 'unknown').toUpperCase(),
    width: opts.width ?? null,
    height: opts.height ?? null,
    latentWidth: latent.w,
    latentHeight: latent.h,
    hasApiWorkflow: Boolean(promptGraph),
    hasUiWorkflow: Boolean(uiWorkflow),
    hasMetadata: Boolean(promptGraph || uiWorkflow || opts.rawParameters || fallbackRun),
    nodeCount,
    loraNodeLabel: analysis?.loraNodeInfo.label || (fallbackRun ? '运行记录快照' : '无 LoRA 节点'),
    loraSlotCount: analysis?.loraSlots?.length || 0,
    presetName,
    rows,
    loraString,
    positivePrompt,
    negativePrompt,
    seed,
    hasSecondPass: Boolean(analysis?.secondPassInfo?.hasSecondPass),
    secondPassSummary: analysis?.secondPassInfo?.summary || '',
    models,
    sampler,
    workflowJson,
    workflowFilename: sanitizeWorkflowFilename(presetName || filename),
    summaryText: summaryLines.join('\n'),
    rawParameters: opts.rawParameters || null,
    promptGraph,
  };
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

      if ((type === 'tEXt' || type === 'iTXt' || type === 'zTXt') && len > 0 && len <= MAX_TEXT_CHUNK_BYTES && offset + 8 + len <= stat.size) {
        const data = Buffer.allocUnsafe(len);
        if (fs.readSync(fd, data, 0, len, offset + 8) === len) {
          let rawText: string | null = null;
          if (type === 'tEXt') {
            const nul = data.indexOf(0);
            if (nul > 0 && data.subarray(0, nul).toString('latin1') === 'prompt') {
              rawText = data.subarray(nul + 1).toString('utf-8');
            }
          } else if (type === 'iTXt') {
            const entry = parseItxtChunk(data);
            if (entry && entry.keyword === 'prompt') rawText = entry.text;
          } else {
            const entry = parseZtxtChunk(data);
            if (entry && entry.keyword === 'prompt') rawText = entry.text;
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
