import fs from 'node:fs';
import path from 'node:path';
import { resolveSafeImagePath } from './composition.js';
import { ensureDir } from './state.js';

export type PrevisStageId = 'spec' | 'frustum' | 'draft' | 'gate' | 'submit';
export type PrevisStageStatus = 'pending' | 'running' | 'done' | 'warn' | 'error';

export interface PrevisImageRef {
  label: string;
  pass: string;
  path: string;
}

export interface PrevisBboxItem {
  label: string;
  name?: string;
  bbox: [number, number, number, number];
  caption?: string;
}

export interface PrevisStage {
  id: PrevisStageId;
  order: number;
  title: string;
  status: PrevisStageStatus;
  summary: string;
  details?: string[];
  warnings?: string[];
  images?: PrevisImageRef[];
  updatedAt?: string;
}

export interface PrevisSessionSummary {
  id: string;
  title: string;
  source: 'live' | 'workspace' | 'merged';
  promptId: string | null;
  status: 'running' | 'done' | 'warn' | 'error';
  stageCount: number;
  doneCount: number;
  hasImages: boolean;
  updatedAtMs: number;
}

export interface PrevisSessionDetail extends PrevisSessionSummary {
  canvasWidth?: number;
  canvasHeight?: number;
  compositionSummary?: string;
  promptTrack?: string;
  workflowName?: string;
  palette?: string[];
  metaTags?: string[];
  finalPrompt?: string;
  bboxes?: PrevisBboxItem[];
  stages: PrevisStage[];
}

export interface PrevisQueryResult {
  matchedToRun: boolean;
  hasLivePrevis: boolean;
  totalSessions: number;
  sessions: PrevisSessionSummary[];
  activeSession: PrevisSessionDetail | null;
}

const STAGE_ORDER: Record<PrevisStageId, number> = {
  spec: 1,
  frustum: 2,
  draft: 3,
  gate: 4,
  submit: 5,
};

const STAGE_TITLES: Record<PrevisStageId, string> = {
  spec: '场景规格 Spec',
  frustum: '3D 视锥预演 Frustum',
  draft: '空间草图 Draft',
  gate: '门禁校验 Gate',
  submit: '提交跑图 Submit',
};

const MAX_LIVE_SESSIONS = 20;
const MAX_READ_BYTES = 512 * 1024;
const MAX_TMP_FILES = 240;
const LIVE_FRESH_WINDOW_MS = 10 * 60 * 1000;

function computeSessionStatus(stages: PrevisStage[]): 'running' | 'done' | 'warn' | 'error' {
  if (stages.some((s) => s.status === 'error')) return 'error';
  if (stages.some((s) => s.status === 'running')) return 'running';
  if (stages.some((s) => s.status === 'warn')) return 'warn';
  return 'done';
}

function toSummary(s: PrevisSessionDetail): PrevisSessionSummary {
  const doneCount = s.stages.filter((st) => st.status === 'done' || st.status === 'warn').length;
  const hasImages = s.stages.some((st) => Array.isArray(st.images) && st.images.length > 0);
  return {
    id: s.id,
    title: s.title,
    source: s.source,
    promptId: s.promptId || null,
    status: s.status,
    stageCount: s.stages.length,
    doneCount,
    hasImages,
    updatedAtMs: s.updatedAtMs,
  };
}

function safeReadJson(filePath: string): any | null {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size === 0 || stat.size > MAX_READ_BYTES) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  } catch {
    return null;
  }
}

function safeReadText(filePath: string): string | null {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size === 0 || stat.size > MAX_READ_BYTES) return null;
    return fs.readFileSync(filePath, 'utf-8');
  } catch {
    return null;
  }
}

function toValidBbox(raw: unknown): [number, number, number, number] | null {
  if (!Array.isArray(raw) || raw.length !== 4) return null;
  const nums = raw.map((v) => Number(v));
  if (nums.some((n) => !Number.isFinite(n))) return null;
  return [nums[0], nums[1], nums[2], nums[3]];
}

export interface ReportPrevisStageInput {
  sessionId: string;
  title?: string;
  stage: PrevisStageId;
  status: PrevisStageStatus;
  summary: string;
  details?: string[];
  warnings?: string[];
  images?: PrevisImageRef[];
  promptText?: string;
  promptId?: string;
  canvasWidth?: number;
  canvasHeight?: number;
  compositionSummary?: string;
  promptTrack?: string;
  workflowName?: string;
  palette?: string[];
  metaTags?: string[];
  bboxes?: PrevisBboxItem[];
}

export class PrevisStore {
  public readonly filePath: string;
  private sessions: PrevisSessionDetail[] = [];

  constructor(dataDir: string) {
    ensureDir(dataDir);
    this.filePath = path.join(dataDir, 'previs-sessions.json');
    this.sessions = this.load();
  }

  private load(): PrevisSessionDetail[] {
    if (!fs.existsSync(this.filePath)) return [];
    try {
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf-8'));
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((s) => s && typeof s.id === 'string' && Array.isArray(s.stages));
    } catch {
      return [];
    }
  }

  private save(): void {
    try {
      const trimmed = [...this.sessions]
        .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
        .slice(0, MAX_LIVE_SESSIONS);
      this.sessions = trimmed;
      fs.writeFileSync(this.filePath, JSON.stringify(trimmed, null, 2), 'utf-8');
    } catch {
      // Non-fatal persistence failure
    }
  }

  public getSessions(): PrevisSessionDetail[] {
    return this.sessions.map((s) => structuredClone(s));
  }

  public reportStage(input: ReportPrevisStageInput): PrevisSessionDetail {
    const sid = input.sessionId.trim();
    if (!sid) throw new Error('sessionId 不能为空');
    const now = new Date();
    const nowMs = now.getTime();
    const nowIso = now.toISOString();

    let session = this.sessions.find((s) => s.id === sid);
    if (!session) {
      session = {
        id: sid,
        title: input.title?.trim() || sid,
        source: 'live',
        promptId: input.promptId?.trim() || null,
        status: 'running',
        stageCount: 0,
        doneCount: 0,
        hasImages: false,
        updatedAtMs: nowMs,
        stages: [],
      };
      this.sessions.unshift(session);
    }

    if (input.title?.trim()) session.title = input.title.trim();
    if (input.promptId?.trim()) session.promptId = input.promptId.trim();
    if (typeof input.canvasWidth === 'number' && input.canvasWidth > 0) session.canvasWidth = Math.round(input.canvasWidth);
    if (typeof input.canvasHeight === 'number' && input.canvasHeight > 0) session.canvasHeight = Math.round(input.canvasHeight);
    if (input.compositionSummary?.trim()) session.compositionSummary = input.compositionSummary.trim();
    if (input.promptTrack?.trim()) session.promptTrack = input.promptTrack.trim();
    if (input.workflowName?.trim()) session.workflowName = input.workflowName.trim();
    if (Array.isArray(input.palette) && input.palette.length > 0) session.palette = input.palette.slice(0, 10);
    if (Array.isArray(input.metaTags) && input.metaTags.length > 0) session.metaTags = input.metaTags.slice(0, 10);
    if (typeof input.promptText === 'string' && input.promptText.trim()) session.finalPrompt = input.promptText;
    if (Array.isArray(input.bboxes) && input.bboxes.length > 0) {
      session.bboxes = input.bboxes.slice(0, 32);
    }

    const stageObj: PrevisStage = {
      id: input.stage,
      order: STAGE_ORDER[input.stage],
      title: STAGE_TITLES[input.stage],
      status: input.status,
      summary: input.summary.trim(),
      details: input.details?.filter(Boolean).slice(0, 16),
      warnings: input.warnings?.filter(Boolean).slice(0, 16),
      images: input.images?.filter((i) => i && i.path).slice(0, 8),
      updatedAt: nowIso,
    };
    const existingIdx = session.stages.findIndex((st) => st.id === input.stage);
    if (existingIdx >= 0) session.stages[existingIdx] = stageObj;
    else session.stages.push(stageObj);
    session.stages.sort((a, b) => a.order - b.order);

    session.updatedAtMs = nowMs;
    session.status = computeSessionStatus(session.stages);
    session.stageCount = session.stages.length;
    session.doneCount = session.stages.filter((st) => st.status === 'done' || st.status === 'warn').length;
    session.hasImages = session.stages.some((st) => Array.isArray(st.images) && st.images.length > 0);
    this.save();
    return structuredClone(session);
  }
}

type FileSlot =
  | 'spec'
  | 'layout'
  | 'draft'
  | 'prompt'
  | 'run_meta'
  | 'submit'
  | 'result';

interface StemBucket {
  stem: string;
  updatedAtMs: number;
  files: Partial<Record<FileSlot, string>>;
}

function classifyTmpFile(fileName: string): { stem: string; slot: FileSlot } | null {
  const lower = fileName.toLowerCase();
  if (!lower.endsWith('.json') && !lower.endsWith('.txt')) return null;

  // Handle inverted version suffixes: <prefix>_spatial_draft_v8.json / <prefix>_spatial_prompt_v8.txt
  let m = fileName.match(/^(.+)_spatial_draft_(v\d+)\.json$/i);
  if (m) return { stem: `${m[1]}_${m[2]}`, slot: 'draft' };
  m = fileName.match(/^(.+)_draft_(v\d+)\.json$/i);
  if (m) return { stem: `${m[1]}_${m[2]}`, slot: 'draft' };
  m = fileName.match(/^(.+)_spatial_prompt_(v\d+)\.txt$/i);
  if (m) return { stem: `${m[1]}_${m[2]}`, slot: 'prompt' };
  m = fileName.match(/^(.+)_prompt_(v\d+)\.txt$/i);
  if (m) return { stem: `${m[1]}_${m[2]}`, slot: 'prompt' };

  const suffixes: Array<[string, FileSlot]> = [
    ['_spatial_draft.json', 'draft'],
    ['_spatial_prompt.txt', 'prompt'],
    ['_run_meta.json', 'run_meta'],
    ['_spec.json', 'spec'],
    ['_layout.json', 'layout'],
    ['_draft.json', 'draft'],
    ['_prompt.txt', 'prompt'],
    ['_submit.json', 'submit'],
    ['_result.json', 'result'],
  ];
  for (const [suf, slot] of suffixes) {
    if (lower.endsWith(suf) && fileName.length > suf.length) {
      return { stem: fileName.slice(0, -suf.length), slot };
    }
  }
  return null;
}

export function scanWorkspacePrevis(workspaceDir: string, outputDir: string): PrevisSessionDetail[] {
  const tmpDir = path.join(workspaceDir, '.tmp');
  if (!fs.existsSync(tmpDir)) return [];

  let entries: fs.Dirent[] = [];
  try {
    entries = fs.readdirSync(tmpDir, { withFileTypes: true });
  } catch {
    return [];
  }

  const fileInfos: Array<{ name: string; fullPath: string; mtimeMs: number }> = [];
  for (const ent of entries) {
    if (!ent.isFile()) continue;
    const fullPath = path.join(tmpDir, ent.name);
    try {
      const stat = fs.statSync(fullPath);
      if (stat.isFile()) fileInfos.push({ name: ent.name, fullPath, mtimeMs: stat.mtimeMs });
    } catch {
      // Ignore unreadable file
    }
  }
  fileInfos.sort((a, b) => b.mtimeMs - a.mtimeMs);

  const buckets = new Map<string, StemBucket>();
  for (const fi of fileInfos.slice(0, MAX_TMP_FILES)) {
    const hit = classifyTmpFile(fi.name);
    if (!hit) continue;
    let bucket = buckets.get(hit.stem);
    if (!bucket) {
      bucket = { stem: hit.stem, updatedAtMs: fi.mtimeMs, files: {} };
      buckets.set(hit.stem, bucket);
    }
    if (!bucket.files[hit.slot]) bucket.files[hit.slot] = fi.fullPath;
    if (fi.mtimeMs > bucket.updatedAtMs) bucket.updatedAtMs = fi.mtimeMs;
  }

  const sessions: PrevisSessionDetail[] = [];
  for (const bucket of buckets.values()) {
    const f = bucket.files;
    if (!f.spec && !f.layout && !f.draft && !f.prompt) continue;

    const stages: PrevisStage[] = [];
    const detail: PrevisSessionDetail = {
      id: `ws:${bucket.stem}`,
      title: bucket.stem,
      source: 'workspace',
      promptId: null,
      status: 'done',
      stageCount: 0,
      doneCount: 0,
      hasImages: false,
      updatedAtMs: bucket.updatedAtMs,
      stages,
    };

    // 01 Spec
    if (f.spec) {
      const spec = safeReadJson(f.spec);
      if (spec && typeof spec === 'object') {
        const w = Number(spec.width);
        const h = Number(spec.height);
        if (Number.isFinite(w) && w > 0 && Number.isFinite(h) && h > 0) {
          detail.canvasWidth = Math.round(w);
          detail.canvasHeight = Math.round(h);
        }
        const objs = Array.isArray(spec.objects) ? spec.objects : [];
        const objNames = objs
          .map((o: any) => String(o?.name || o?.type || '').trim())
          .filter(Boolean)
          .slice(0, 8);
        const parts: string[] = [];
        if (detail.canvasWidth && detail.canvasHeight) parts.push(`${detail.canvasWidth}×${detail.canvasHeight}`);
        if (spec.projA) parts.push(String(spec.projA));
        if (typeof spec.fov === 'number') parts.push(`FOV ${spec.fov}°`);
        if (objs.length > 0) parts.push(`${objs.length} 物体`);
        const details: string[] = [];
        if (typeof spec.pitch === 'number' || typeof spec.yaw === 'number' || typeof spec.roll === 'number') {
          details.push(`视角：pitch ${spec.pitch ?? 0}° / yaw ${spec.yaw ?? 0}° / roll ${spec.roll ?? 0}°`);
        }
        if (objNames.length > 0) details.push(`元素：${objNames.join('、')}`);
        stages.push({
          id: 'spec',
          order: 1,
          title: STAGE_TITLES.spec,
          status: 'done',
          summary: parts.join(' │ ') || '已生成场景规格',
          details,
        });
      }
    }

    // 02 Frustum Layout
    let skeletonBboxes: PrevisBboxItem[] = [];
    if (f.layout) {
      const layout = safeReadJson(f.layout);
      if (layout && typeof layout === 'object') {
        const cw = Number(layout.canvas?.width ?? layout.width);
        const ch = Number(layout.canvas?.height ?? layout.height);
        if (!detail.canvasWidth && Number.isFinite(cw) && cw > 0) detail.canvasWidth = Math.round(cw);
        if (!detail.canvasHeight && Number.isFinite(ch) && ch > 0) detail.canvasHeight = Math.round(ch);
        if (typeof layout.composition_summary === 'string' && layout.composition_summary.trim()) {
          detail.compositionSummary = layout.composition_summary.trim();
        }
        const warnings = Array.isArray(layout.topology_warnings)
          ? layout.topology_warnings.map((w: any) => String(w)).filter(Boolean)
          : [];
        const imgs: PrevisImageRef[] = [];
        const seenImgPaths = new Set<string>();
        const pushImg = (pass: string, label: string, rawPath: unknown) => {
          if (typeof rawPath !== 'string' || !rawPath.trim()) return;
          const safe = resolveSafeImagePath(workspaceDir, outputDir, rawPath);
          if (!safe) return;
          const norm = safe.replace(/\\/g, '/');
          if (seenImgPaths.has(norm.toLowerCase())) return;
          seenImgPaths.add(norm.toLowerCase());
          imgs.push({ pass, label, path: norm });
        };
        if (layout.rendered_passes && typeof layout.rendered_passes === 'object') {
          for (const [pass, rawPath] of Object.entries(layout.rendered_passes)) {
            const labelMap: Record<string, string> = {
              standard: '标准预演',
              depth: '深度图',
              lineart: '线稿图',
              normal: '法线图',
            };
            pushImg(pass, labelMap[pass] || pass, rawPath);
          }
        }
        pushImg('standard', '标准预演', layout.rendered_png);

        const details: string[] = [];
        if (layout.camera && typeof layout.camera === 'object') {
          const camParts: string[] = [];
          if (layout.camera.projection) camParts.push(String(layout.camera.projection));
          if (typeof layout.camera.equiv_focal_mm === 'number') camParts.push(`${layout.camera.equiv_focal_mm}mm`);
          if (typeof layout.camera.height_m === 'number') camParts.push(`高 ${layout.camera.height_m}m`);
          if (typeof layout.camera.horizon_y_ratio === 'number') camParts.push(`地平线 ${layout.camera.horizon_y_ratio}`);
          if (camParts.length > 0) details.push(`机位：${camParts.join(' · ')}`);
        }
        if (layout.light && typeof layout.light === 'object') {
          const lp: string[] = [];
          if (layout.light.clock) lp.push(`${layout.light.clock} 方位`);
          if (typeof layout.light.elevation_deg === 'number') lp.push(`仰角 ${layout.light.elevation_deg}°`);
          if (layout.light.light_role) lp.push(String(layout.light.light_role));
          if (lp.length > 0) details.push(`主光：${lp.join(' · ')}`);
        }
        const skItems = layout.moss_draft_skeleton?.items;
        if (Array.isArray(skItems)) {
          skeletonBboxes = skItems
            .map((it: any) => {
              const bbox = toValidBbox(it?.bbox);
              if (!bbox) return null;
              return {
                label: String(it?.label || 'object'),
                name: it?.name ? String(it.name) : undefined,
                bbox,
                caption: it?.caption ? String(it.caption) : undefined,
              } as PrevisBboxItem;
            })
            .filter(Boolean) as PrevisBboxItem[];
        }
        stages.push({
          id: 'frustum',
          order: 2,
          title: STAGE_TITLES.frustum,
          status: warnings.length > 0 ? 'warn' : 'done',
          summary:
            warnings.length > 0
              ? `存在 ${warnings.length} 项拓扑提示`
              : `${imgs.length > 0 ? `${imgs.length} 张预演图` : '已完成构图解算'}${skeletonBboxes.length > 0 ? ` │ ${skeletonBboxes.length} 个体块` : ''}`,
          details,
          warnings,
          images: imgs,
        });
      }
    }

    // 03 Spatial Draft
    if (f.draft) {
      const draft = safeReadJson(f.draft);
      if (draft && typeof draft === 'object') {
        const dw = Number(draft.width);
        const dh = Number(draft.height);
        if (!detail.canvasWidth && Number.isFinite(dw) && dw > 0) detail.canvasWidth = Math.round(dw);
        if (!detail.canvasHeight && Number.isFinite(dh) && dh > 0) detail.canvasHeight = Math.round(dh);
        if (Array.isArray(draft.summary?.palette)) {
          detail.palette = draft.summary.palette.map((c: any) => String(c)).filter(Boolean).slice(0, 8);
        }
        if (Array.isArray(draft.summary?.meta)) {
          detail.metaTags = draft.summary.meta.map((t: any) => String(t)).filter(Boolean).slice(0, 8);
        }
        const items = Array.isArray(draft.items) ? draft.items : [];
        const draftBboxes: PrevisBboxItem[] = items
          .map((it: any) => {
            const bbox = toValidBbox(it?.bbox);
            if (!bbox) return null;
            return {
              label: String(it?.label || 'object'),
              name: it?.name ? String(it.name) : undefined,
              bbox,
              caption: it?.caption ? String(it.caption) : undefined,
            } as PrevisBboxItem;
          })
          .filter(Boolean) as PrevisBboxItem[];
        if (draftBboxes.length > 0) detail.bboxes = draftBboxes;
        else if (skeletonBboxes.length > 0) detail.bboxes = skeletonBboxes;
        const details: string[] = [];
        if (draft.summary?.canvas) details.push(`画布类型：${draft.summary.canvas}`);
        if (typeof draft.summary?.caption === 'string' && draft.summary.caption.trim()) {
          details.push(`摘要：${draft.summary.caption.trim().slice(0, 140)}${draft.summary.caption.length > 140 ? '…' : ''}`);
        }
        stages.push({
          id: 'draft',
          order: 3,
          title: STAGE_TITLES.draft,
          status: 'done',
          summary: `${detail.bboxes?.length || 0} 个空间分区框${draft.summary?.canvas ? ` │ ${draft.summary.canvas}` : ''}`,
          details,
        });
      }
    } else if (skeletonBboxes.length > 0) {
      detail.bboxes = skeletonBboxes;
    }

    // 04 Gate / Final Prompt + Run Meta
    const promptTxt = f.prompt ? safeReadText(f.prompt) : null;
    const runMeta = f.run_meta ? safeReadJson(f.run_meta) : null;
    if (promptTxt || runMeta) {
      if (promptTxt) detail.finalPrompt = promptTxt.trim();
      const details: string[] = [];
      if (runMeta && typeof runMeta === 'object') {
        if (runMeta.prompt_track) detail.promptTrack = String(runMeta.prompt_track);
        if (runMeta.workflow) detail.workflowName = path.basename(String(runMeta.workflow));
        if (detail.workflowName) details.push(`工作流：${detail.workflowName}`);
        if (runMeta.seed_pass1 !== undefined) details.push(`一采种子：${runMeta.seed_pass1}`);
        if (runMeta.seed_pass2_refine !== undefined) details.push(`二采种子：${runMeta.seed_pass2_refine}`);
        if (Array.isArray(runMeta.lora_stack)) {
          const onCount = runMeta.lora_stack.filter((l: any) => l?.on).length;
          details.push(`LoRA 栈：${onCount} / ${runMeta.lora_stack.length} 启用`);
        }
      }
      stages.push({
        id: 'gate',
        order: 4,
        title: STAGE_TITLES.gate,
        status: 'done',
        summary: [
          detail.promptTrack || '提示词已编译',
          detail.finalPrompt ? `${detail.finalPrompt.length} 字符` : '',
        ].filter(Boolean).join(' │ '),
        details,
      });
    }

    // 05 Submit / Result
    const submitJson = f.submit ? safeReadJson(f.submit) : null;
    const resultJson = f.result ? safeReadJson(f.result) : null;
    if (submitJson || resultJson) {
      const pid = submitJson?.prompt_id || resultJson?.prompt_id || null;
      if (typeof pid === 'string' && pid.trim()) detail.promptId = pid.trim();
      const stStr = String(resultJson?.status?.status_str || '').toLowerCase();
      const status: PrevisStageStatus =
        stStr === 'error' ? 'error' : stStr === 'success' ? 'done' : (pid ? 'running' : 'done');
      const details: string[] = [];
      if (detail.promptId) details.push(`Prompt ID：${detail.promptId}`);
      if (Array.isArray(resultJson?.images) && resultJson.images.length > 0) {
        const names = resultJson.images.map((i: any) => String(i?.filename || '')).filter(Boolean).slice(0, 4);
        if (names.length > 0) details.push(`成图：${names.join('、')}`);
      }
      stages.push({
        id: 'submit',
        order: 5,
        title: STAGE_TITLES.submit,
        status,
        summary:
          stStr === 'success'
            ? '已完成跑图'
            : stStr === 'error'
              ? '跑图报错'
              : detail.promptId
                ? `已提交 (${detail.promptId.slice(0, 8)})`
                : '已提交跑图',
        details,
      });
    }

    detail.status = computeSessionStatus(stages);
    detail.stageCount = stages.length;
    detail.doneCount = stages.filter((st) => st.status === 'done' || st.status === 'warn').length;
    detail.hasImages = stages.some((st) => Array.isArray(st.images) && st.images.length > 0);
    sessions.push(detail);
  }

  return sessions.sort((a, b) => b.updatedAtMs - a.updatedAtMs).slice(0, 20);
}

function mergeSession(live: PrevisSessionDetail, ws: PrevisSessionDetail): PrevisSessionDetail {
  const stageMap = new Map<PrevisStageId, PrevisStage>();
  for (const st of ws.stages) stageMap.set(st.id, st);
  for (const st of live.stages) stageMap.set(st.id, st);
  const stages = Array.from(stageMap.values()).sort((a, b) => a.order - b.order);
  return {
    ...ws,
    ...live,
    source: 'merged',
    title: live.title || ws.title,
    promptId: live.promptId || ws.promptId || null,
    canvasWidth: live.canvasWidth || ws.canvasWidth,
    canvasHeight: live.canvasHeight || ws.canvasHeight,
    compositionSummary: live.compositionSummary || ws.compositionSummary,
    promptTrack: live.promptTrack || ws.promptTrack,
    workflowName: live.workflowName || ws.workflowName,
    palette: live.palette?.length ? live.palette : ws.palette,
    metaTags: live.metaTags?.length ? live.metaTags : ws.metaTags,
    finalPrompt: live.finalPrompt || ws.finalPrompt,
    bboxes: live.bboxes?.length ? live.bboxes : ws.bboxes,
    updatedAtMs: Math.max(live.updatedAtMs, ws.updatedAtMs),
    stages,
    status: computeSessionStatus(stages),
    stageCount: stages.length,
    doneCount: stages.filter((st) => st.status === 'done' || st.status === 'warn').length,
    hasImages: stages.some((st) => Array.isArray(st.images) && st.images.length > 0),
  };
}

export function queryPrevisPipeline(opts: {
  workspaceDir: string;
  outputDir: string;
  previsStore: PrevisStore;
  promptId?: string;
  sessionId?: string;
  includeLatest?: boolean;
}): PrevisQueryResult {
  const liveSessions = opts.previsStore.getSessions();
  const wsSessions = scanWorkspacePrevis(opts.workspaceDir, opts.outputDir);
  const usedWsIds = new Set<string>();
  const merged: PrevisSessionDetail[] = [];

  for (const live of liveSessions) {
    const match = wsSessions.find(
      (ws) =>
        !usedWsIds.has(ws.id) &&
        (ws.id === live.id || (live.promptId && ws.promptId && ws.promptId === live.promptId)),
    );
    if (match) {
      usedWsIds.add(match.id);
      merged.push(mergeSession(live, match));
    } else {
      merged.push(live);
    }
  }
  for (const ws of wsSessions) {
    if (!usedWsIds.has(ws.id)) merged.push(ws);
  }

  merged.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  const limited = merged.slice(0, 20);
  const now = Date.now();
  const hasLivePrevis = liveSessions.some(
    (s) => s.status === 'running' || now - s.updatedAtMs < LIVE_FRESH_WINDOW_MS,
  );
  const targetPid = opts.promptId?.trim() || '';
  const matchedByPid = targetPid ? limited.find((s) => s.promptId === targetPid) || null : null;
  const matchedToRun = Boolean(matchedByPid);

  let activeSession: PrevisSessionDetail | null = null;
  if (opts.sessionId?.trim()) {
    activeSession = limited.find((s) => s.id === opts.sessionId!.trim()) || null;
  }
  if (!activeSession && matchedByPid) {
    activeSession = matchedByPid;
  }
  if (!activeSession && hasLivePrevis) {
    activeSession =
      limited.find((s) => s.source !== 'workspace' && (s.status === 'running' || now - s.updatedAtMs < LIVE_FRESH_WINDOW_MS)) ||
      null;
  }
  if (!activeSession && opts.includeLatest && limited.length > 0) {
    activeSession = limited[0];
  }

  return {
    matchedToRun,
    hasLivePrevis,
    totalSessions: limited.length,
    sessions: limited.map(toSummary),
    activeSession,
  };
}
