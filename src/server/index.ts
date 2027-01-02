import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { ComfyClient } from './comfy.js';
import { listDirectoriesSafe, pickDirectoryNative } from './folder-picker.js';
import {
  buildComfyMetadataReport,
  extractComfyMetadataFromBuffer,
  extractComfyMetadataFromFile,
  extractPngPromptGraph,
  listGallery,
  type RawImageMetadata,
} from './gallery.js';
import {
  copyImageToClipboardNative,
  copyWorkflowFileToClipboardNative,
  readClipboardTextNative,
  saveImageAsNative,
  trashOrDeleteFileNative,
  trashOrDeleteFilesBatchNative,
} from './image-actions.js';
import { PrevisStore, queryPrevisPipeline } from './previs.js';
import { checkPluginUpdate, readInstalledVersion, runPluginUpdate } from './plugin-updater.js';
import { getPromptCraftStatus, installPromptCraftSkill } from './skill-installer.js';
import { ThumbCache } from './thumbs.js';
import { startWebServer, type AppToolEntry, type StartedWebServer } from './web-server.js';
import { ensureDir, resolveDataDir, StateStore, type CustomCompositionPlaybook, type LoraRow, type RunRecord } from './state.js';
import { loadPresets, savePresets } from './presets.js';
import {
  analyzeWorkflow,
  computeLoraDiff,
  detectSecondPass,
  displayLoraName,
  findMissingLoras,
  injectWorkflow,
  isApiWorkflow,
  resolveEffectiveMultiSlotRows,
  roundWeight,
  scanWorkspaceWorkflows,
} from './workflow.js';
import {
  CURATED_COMPOSITIONS,
  mergeCompositionsWithCustom,
  readSafeImageDataUri,
  resolveSafeImagePath,
  scanLocalAtlas,
} from './composition.js';
import {
  buildPipelineSnapshot,
  ComfyLiveTracker,
  extractHistoryDurationMs,
  extractHistoryErrorMessage,
  extractHistoryNodeOutputs,
  extractNodeImages,
  extractOrderedNodes,
  mergeNodeOutputs,
  type LivePromptTrack,
} from './tracker.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PLUGIN_ROOT = path.resolve(__dirname, '..');
const RUNNING_VERSION = readInstalledVersion(PLUGIN_ROOT);
const STARTUP_BUILD_ID = getDiskBuildId();

function parseArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && idx + 1 < process.argv.length) return process.argv[idx + 1];
  const prefix = `${flag}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : undefined;
}

const dataDir = resolveDataDir(parseArg('--data-dir'));
const workspaceDir = parseArg('--workspace-dir') || process.cwd();
const APP_URI = 'ui://strata-studio/app.html';

const store = new StateStore(dataDir, workspaceDir);
const thumbCache = new ThumbCache(dataDir);
const previsStore = new PrevisStore(dataDir);
const comfy = new ComfyClient();
const noComfyWs = process.argv.includes('--no-comfy-ws') || process.env.STRATA_NO_COMFY_WS === '1';
const COMFY_CLIENT_ID = parseArg('--client-id') || process.env.STRATA_CLIENT_ID || 'strata-studio';
const tracker = new ComfyLiveTracker(COMFY_CLIENT_ID);
if (!noComfyWs) {
  tracker.ensureConnected(store.state.comfyUrl);
}
let cachedLoras: string[] = [];

interface PendingNavigation {
  mode: 'lora' | 'flow' | 'comp';
  preferLive?: boolean;
  promptId?: string | null;
  at: number;
}
let pendingNav: PendingNavigation | null = null;

const RowSchema = z.object({
  id: z.string().min(1),
  w: z.number().min(-2).max(2),
  on: z.boolean(),
});

const APP_ONLY_META = {
  ui: { visibility: ['app'] as Array<'model' | 'app'> },
};

const OPEN_STUDIO_META = {
  ui: { resourceUri: APP_URI },
  'com.google.antigravity/ui': {
    entrypoints: [
      { type: 'aux_pane', title: 'STRATA Studio', hideFloatingComposer: true },
      { type: 'global', title: 'STRATA Studio' },
    ],
  },
};

function okJson(summaryText: string, data: Record<string, any>) {
  return {
    content: [{ type: 'text' as const, text: summaryText }],
    structuredContent: data,
  };
}

function errResult(msg: string) {
  return {
    isError: true,
    content: [{ type: 'text' as const, text: msg }],
  };
}

function compactRun(r: RunRecord) {
  return {
    id: r.id,
    index: r.index,
    createdAt: r.createdAt,
    promptId: r.promptId,
    status: r.status,
    isBaseline: Boolean(r.isBaseline),
    workflowTitle: r.workflowTitle,
    presetName: r.presetName,
    rows: r.rows,
    loraMode: r.loraMode,
    activeLoraSlotId: r.activeLoraSlotId ?? null,
    slotRows: r.slotRows,
    diffSummary: r.diffSummary,
    seed: r.seed,
    promptSnippet: r.promptSnippet,
    fullPrompt: r.fullPrompt,
    negativePrompt: r.negativePrompt || '',
    durationMs: r.durationMs,
    hasImage: Boolean(r.localOutputPath || r.comfyImage),
    localOutputPath: r.localOutputPath || null,
    comfyImage: r.comfyImage || null,
    error: r.error || null,
    sweepGroup: r.sweepGroup || null,
    sweepValue: typeof r.sweepValue === 'number' ? r.sweepValue : null,
    skippedSecondPass: Boolean(r.skippedSecondPass),
    outputNodeCount: Object.keys(r.nodeOutputs || {}).length,
  };
}

function getDiskBuildId(): string | null {
  try {
    const html = readAppHtml();
    const m = html.match(/STRATA_BUILD:([a-f0-9]{8})/);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

function compactSnapshot(includeWorkflows = true) {
  const wf = store.state.activeWorkflow;
  const spInfo =
    wf.analysis?.secondPassInfo ||
    (wf.rawApi && wf.analysis ? detectSecondPass(wf.rawApi, wf.analysis.samplerIds) : null);
  return {
    version: RUNNING_VERSION,
    diskVersion: readInstalledVersion(PLUGIN_ROOT),
    diskBuildId: getDiskBuildId(),
    comfyUrl: store.state.comfyUrl,
    workspaceDir: store.state.workspaceDir,
    outputDir: store.state.outputDir,
    theme: store.state.theme || null,
    splitLora: store.state.splitLora ?? null,
    splitComp: store.state.splitComp ?? null,
    splitRuns: store.state.splitRuns ?? null,
    splitFlow: store.state.splitFlow ?? null,
    runsCols: store.state.runsCols ?? null,
    galleryCols: store.state.galleryCols ?? null,
    compareCollapsed: Boolean(store.state.compareCollapsed),
    galleryCollapsed: Boolean(store.state.galleryCollapsed),
    activeWorkflow: {
      source: wf.source,
      title: wf.title,
      path: wf.path || null,
      promptId: wf.promptId || null,
      loadedAt: wf.loadedAt || '',
      hasApi: Boolean(wf.rawApi),
      loraStrategy: wf.analysis?.loraNodeInfo.strategy || 'none',
      loraNodeLabel: wf.analysis?.loraNodeInfo.label || '未载入工作流',
      loraSlots: (wf.analysis?.loraSlots || []).map((s) => ({
        slotId: s.slotId,
        strategy: s.strategy,
        title: s.title,
        label: s.label,
        nodeId: s.nodeId || null,
        rowCount: s.rows.length,
        enabledCount: s.rows.filter((r) => r.on && r.w !== 0).length,
      })),
      canMergeSlots: Boolean(wf.analysis?.canMergeSlots),
      hasSeedNode: Boolean(wf.analysis?.seedNodeInfo),
      hasPromptNode: Boolean(wf.analysis?.promptNodeInfo),
      hasNegativePromptNode: Boolean(wf.analysis?.negativePromptNodeInfo),
      hasSecondPass: Boolean(spInfo?.hasSecondPass),
      secondPassSummary: spInfo?.summary || '',
    },
    draft: store.state.draft,
    runs: store.state.runs.slice().reverse().map(compactRun),
    workflows: includeWorkflows ? scanWorkspaceWorkflows(store.state.workspaceDir) : undefined,
    promptCraftSkill: getPromptCraftStatus(store.state.workspaceDir),
  };
}

async function refreshLorasBestEffort(): Promise<string[]> {
  try {
    const list = await comfy.listLoras(store.state.comfyUrl);
    cachedLoras = list;
    return list;
  } catch {
    return cachedLoras;
  }
}

function applyLoadedWorkflow(
  source: 'file' | 'history',
  title: string,
  rawApi: Record<string, any>,
  extra: { path?: string; promptId?: string } = {},
) {
  const analysis = analyzeWorkflow(rawApi);
  store.state.activeWorkflow = {
    source,
    title,
    path: extra.path,
    promptId: extra.promptId,
    rawApi,
    analysis,
    loadedAt: new Date().toISOString(),
  };
  const slots = analysis.loraSlots || [];
  if (slots.length >= 2) {
    const slotRows: Record<string, LoraRow[]> = {};
    for (const s of slots) {
      slotRows[s.slotId] = structuredClone(s.rows);
    }
    const activeSlot =
      [...slots].reverse().find((s) => s.rows.length > 0) || slots[slots.length - 1];
    const activeRows = structuredClone(slotRows[activeSlot.slotId]);
    store.state.draft = {
      ...store.state.draft,
      presetName: activeSlot.presetName || activeSlot.label,
      rows: activeRows,
      loraMode: 'slot',
      activeLoraSlotId: activeSlot.slotId,
      slotRows,
      prompt: analysis.prompt,
      negativePrompt: analysis.negativePrompt ?? '',
      seed: analysis.seed >= 0 ? analysis.seed : store.state.draft.seed,
      skipSecondPass: store.state.draft.skipSecondPass ?? true,
      sweepTargetId: activeRows.find((r) => r.on)?.id || activeRows[0]?.id || '',
    };
  } else {
    store.state.draft = {
      ...store.state.draft,
      presetName: analysis.presetName || title,
      rows: analysis.rows,
      loraMode: 'slot',
      activeLoraSlotId: slots[0]?.slotId || null,
      slotRows: undefined,
      prompt: analysis.prompt,
      negativePrompt: analysis.negativePrompt ?? '',
      seed: analysis.seed >= 0 ? analysis.seed : store.state.draft.seed,
      skipSecondPass: store.state.draft.skipSecondPass ?? true,
      sweepTargetId: analysis.rows.find((r) => r.on)?.id || analysis.rows[0]?.id || '',
    };
  }
  store.save();
  return analysis;
}

function sanitizeFileSlug(s: string): string {
  return s.replace(/[^\w\u4e00-\u9fa5\-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 36) || 'run';
}

function guessMime(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  return 'image/png';
}

async function submitSingleRun(opts: {
  rows?: LoraRow[];
  loraMode?: 'merged' | 'slot';
  activeLoraSlotId?: string | null;
  slotRows?: Record<string, LoraRow[]>;
  presetName?: string;
  seed?: number;
  lockSeed?: boolean;
  prompt?: string;
  negativePrompt?: string;
  sweepGroup?: string;
  sweepValue?: number;
  skipSecondPass?: boolean;
}): Promise<RunRecord> {
  const wf = store.state.activeWorkflow;
  if (!wf.rawApi || !wf.analysis) {
    throw new Error('请先载入一个工作流（从 ComfyUI 历史或工作区文件）');
  }
  const health = await comfy.checkHealth(store.state.comfyUrl);
  if (!health.online) {
    throw new Error(`ComfyUI 未连接（${store.state.comfyUrl}）：${health.error || '离线'}`);
  }
  const availableLoras = await refreshLorasBestEffort();
  const rows = (opts.rows || store.state.draft.rows).map((r) => ({
    id: r.id.replace(/\\/g, '/'),
    w: roundWeight(r.w),
    on: Boolean(r.on),
  }));
  const multiSlots = (wf.analysis.loraSlots || []).length >= 2;
  const loraMode: 'merged' | 'slot' = multiSlots
    ? (opts.loraMode ?? store.state.draft.loraMode ?? 'slot')
    : 'slot';
  const activeLoraSlotId = multiSlots
    ? (opts.activeLoraSlotId !== undefined ? opts.activeLoraSlotId : (store.state.draft.activeLoraSlotId ?? wf.analysis.loraSlots![wf.analysis.loraSlots!.length - 1].slotId))
    : (wf.analysis.loraSlots?.[0]?.slotId ?? null);
  const rawSlotRows = multiSlots
    ? (opts.slotRows ?? store.state.draft.slotRows)
    : undefined;
  const normalizedSlotRows: Record<string, LoraRow[]> | undefined = multiSlots && rawSlotRows
    ? Object.fromEntries(
        Object.entries(rawSlotRows).map(([k, list]) => [
          k,
          (list || []).map((r) => ({ id: r.id.replace(/\\/g, '/'), w: roundWeight(r.w), on: Boolean(r.on) })),
        ]),
      )
    : undefined;
  if (multiSlots && loraMode === 'slot' && normalizedSlotRows && activeLoraSlotId) {
    normalizedSlotRows[activeLoraSlotId] = structuredClone(rows);
  }
  const effectiveRows = resolveEffectiveMultiSlotRows(wf.analysis, {
    rows,
    loraMode,
    activeLoraSlotId,
    slotRows: normalizedSlotRows,
  });

  if (availableLoras.length > 0 && wf.analysis.loraNodeInfo.strategy !== 'none') {
    const missing = findMissingLoras(effectiveRows, availableLoras);
    if (missing.length > 0) {
      throw new Error(`当前启用的 LoRA 在本地 ComfyUI 中不存在（请关闭或移除后再跑图）：${missing.join('、')}`);
    }
  }
  const presetName = opts.presetName ?? store.state.draft.presetName;
  const lockSeed = opts.lockSeed ?? store.state.draft.lockSeed;
  const prompt = opts.prompt ?? store.state.draft.prompt;
  const negativePrompt = opts.negativePrompt ?? store.state.draft.negativePrompt ?? '';
  const reqSeed = typeof opts.seed === 'number' ? opts.seed : store.state.draft.seed;

  const skipSecondPass =
    opts.skipSecondPass !== undefined ? opts.skipSecondPass : Boolean(store.state.draft.skipSecondPass);

  const { modifiedApi, usedSeed, skippedSecondPass } = injectWorkflow(wf.rawApi, wf.analysis, {
    presetName,
    rows,
    loraMode,
    activeLoraSlotId,
    slotRows: normalizedSlotRows,
    seed: reqSeed,
    lockSeed,
    prompt: wf.analysis.promptNodeInfo ? prompt : undefined,
    negativePrompt: wf.analysis.negativePromptNodeInfo ? negativePrompt : undefined,
    availableLoras,
    loraUseBackslash: comfy.getLoraUseBackslash() ?? undefined,
    skipSecondPass,
  });

  const prevRun = store.state.runs.length > 0 ? store.state.runs[store.state.runs.length - 1] : null;
  const baseDiff = prevRun ? computeLoraDiff(prevRun.rows, effectiveRows) : effectiveRows.filter((r) => r.on && r.w !== 0).map((r) => `${displayLoraName(r.id)} ${r.w.toFixed(2)}`).slice(0, 4);
  const diffSummary = skippedSecondPass
    ? ['一采极速', ...baseDiff].slice(0, 6)
    : opts.skipSecondPass === false
      ? ['完整二采', ...baseDiff].slice(0, 6)
      : baseDiff;

  if (!noComfyWs) await tracker.waitConnected(store.state.comfyUrl, 800);
  const submitted = await comfy.submitPrompt(store.state.comfyUrl, modifiedApi, COMFY_CLIENT_ID);
  tracker.registerPrompt(submitted.promptId);
  const idx = store.state.nextRunIndex++;
  const run: RunRecord = {
    id: `run_${Date.now()}_${idx}`,
    index: idx,
    createdAt: new Date().toISOString(),
    promptId: submitted.promptId,
    status: 'queued',
    workflowTitle: wf.title,
    presetName,
    rows: effectiveRows,
    loraMode: multiSlots ? loraMode : undefined,
    activeLoraSlotId: multiSlots ? activeLoraSlotId : undefined,
    slotRows: multiSlots ? normalizedSlotRows : undefined,
    diffSummary,
    seed: usedSeed,
    promptSnippet: (prompt || '').replace(/\s+/g, ' ').slice(0, 80),
    fullPrompt: prompt || '',
    negativePrompt,
    comfyImage: null,
    localOutputPath: null,
    sweepGroup: opts.sweepGroup,
    sweepValue: opts.sweepValue,
    skippedSecondPass,
    graphNodes: extractOrderedNodes(modifiedApi),
    nodeOutputs: {},
  };
  store.state.runs.push(run);
  if (!lockSeed && !opts.sweepGroup) {
    store.state.draft.seed = usedSeed;
  }
  store.save();
  return run;
}

function computeRunDurationMs(run: RunRecord, hist: any, liveTrack?: LivePromptTrack): number {
  const fromHist = extractHistoryDurationMs(hist);
  if (fromHist !== null) return fromHist;
  if (liveTrack?.startedAt) {
    return Math.max(0, (liveTrack.finishedAt ?? Date.now()) - liveTrack.startedAt);
  }
  if (run.startedAt) {
    const startMs = Date.parse(run.startedAt);
    if (Number.isFinite(startMs)) return Math.max(0, Date.now() - startMs);
  }
  return Math.max(0, Date.now() - Date.parse(run.createdAt));
}

async function pollSingleRun(runId: string): Promise<RunRecord> {
  const run = store.state.runs.find((r) => r.id === runId);
  if (!run) throw new Error(`找不到运行记录: ${runId}`);
  if (run.status === 'completed' || run.status === 'error' || run.status === 'interrupted') {
    return run;
  }
  const liveTrack = tracker.getTrack(run.promptId);
  if (liveTrack?.startedAt && !run.startedAt) {
    run.startedAt = new Date(liveTrack.startedAt).toISOString();
  }
  if (liveTrack && Object.keys(liveTrack.nodeOutputs).length > 0) {
    run.nodeOutputs = mergeNodeOutputs(run.nodeOutputs, liveTrack.nodeOutputs);
  }
  const hist = await comfy.getHistoryItem(store.state.comfyUrl, run.promptId);
  if (!hist) {
    const q = await comfy.getQueueStatus(store.state.comfyUrl);
    if (q.running.includes(run.promptId)) {
      run.status = 'running';
      if (!run.startedAt) run.startedAt = new Date(liveTrack?.startedAt || Date.now()).toISOString();
    } else if (q.pending.includes(run.promptId)) {
      run.status = 'queued';
    }
    store.save();
    return run;
  }

  if ((!run.graphNodes || run.graphNodes.length === 0) && Array.isArray(hist?.prompt) && hist.prompt[2]) {
    run.graphNodes = extractOrderedNodes(hist.prompt[2]);
  }
  const histOutputs = extractHistoryNodeOutputs(hist);
  if (Object.keys(histOutputs).length > 0) {
    run.nodeOutputs = mergeNodeOutputs(run.nodeOutputs, histOutputs);
  }

  const messages = Array.isArray(hist?.status?.messages) ? hist.status.messages : [];
  const histInterrupted = messages.some((m: any) => Array.isArray(m) && m[0] === 'execution_interrupted');
  if (histInterrupted || liveTrack?.interrupted) {
    run.status = 'interrupted';
    run.durationMs = computeRunDurationMs(run, hist, liveTrack);
    store.save();
    return run;
  }

  const statusStr = String(hist?.status?.status_str || '');
  const histErr = extractHistoryErrorMessage(hist);
  if (statusStr === 'error' || histErr) {
    run.status = 'error';
    run.error = histErr || liveTrack?.errorMessage || 'ComfyUI 执行出错，请查看后端日志';
    run.durationMs = computeRunDurationMs(run, hist, liveTrack);
    store.save();
    return run;
  }

  const outputs = hist?.outputs && typeof hist.outputs === 'object' ? hist.outputs : {};
  let pickedImg: { filename: string; subfolder: string; type: string } | null = null;
  for (const out of Object.values(outputs) as any[]) {
    const imgs = extractNodeImages(out);
    if (imgs.length > 0) {
      // Prefer "output" type over "temp" previews
      const realOut = imgs.find((i) => i.type === 'output') || imgs[0];
      if (realOut?.filename) {
        pickedImg = realOut;
        if (realOut.type === 'output') break;
      }
    }
  }

  if (pickedImg) {
    run.comfyImage = pickedImg;
    run.status = 'completed';
    run.error = undefined;
    run.durationMs = computeRunDurationMs(run, hist, liveTrack);
    try {
      const fetched = await comfy.fetchImageBuffer(store.state.comfyUrl, pickedImg);
      if (fetched) {
        ensureDir(store.state.outputDir);
        const ext = path.extname(pickedImg.filename) || '.png';
        const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
        const slug = sanitizeFileSlug(run.presetName || run.workflowTitle);
        const localName = `strata_${String(run.index).padStart(3, '0')}_${slug}_${stamp}${ext}`;
        const localPath = path.join(store.state.outputDir, localName);
        fs.writeFileSync(localPath, fetched.buffer);
        run.localOutputPath = localPath.replace(/\\/g, '/');
      }
    } catch {
      // Keep comfyImage reference even if disk save fails
    }
    store.save();
  } else if (hist?.status?.completed) {
    run.status = 'completed';
    run.error = 'ComfyUI 已完成但未返回图片输出（可能命中全缓存、保存节点被跳过或使用了非标准输出节点，请点「流程」核查）';
    run.durationMs = computeRunDurationMs(run, hist, liveTrack);
    store.save();
  }
  return run;
}

const server = new McpServer({
  name: 'strata-studio',
  version: RUNNING_VERSION,
});

function readAppHtml(): string {
  const htmlPath = process.env.STRATA_APP_HTML || path.join(PLUGIN_ROOT, 'dist', 'app.html');
  if (!fs.existsSync(htmlPath)) {
    throw new Error(`UI bundle not found at ${htmlPath}. Run npm run build first.`);
  }
  return fs.readFileSync(htmlPath, 'utf-8');
}

// UI Resource (read dynamically from disk so rebuilds show up immediately)
server.resource(
  'strata-studio-app',
  APP_URI,
  { mimeType: 'text/html;profile=mcp-app' },
  async () => {
    const html = readAppHtml();
    return {
      contents: [
        {
          uri: APP_URI,
          mimeType: 'text/html;profile=mcp-app',
          text: html,
          _meta: { ui: { prefersBorder: false } },
        },
      ],
    };
  },
);

// === Model + App visible tools ===

server.tool(
  'open_lora_studio',
  'Open or update the STRATA Studio interactive ComfyUI LoRA debugging pane. All parameters are optional; calling with {} opens the current state.',
  {
    workflowPath: z.string().optional().describe('Optional path to an API-format workflow JSON file to load'),
    presetName: z.string().optional().describe('Optional preset label for the active draft stack'),
    rows: z.array(RowSchema).optional().describe('Optional LoRA stack rows to push into the UI draft'),
    prompt: z.string().optional().describe('Optional positive prompt text to load into the draft'),
    seed: z.number().int().optional().describe('Optional seed to load into the draft'),
    lockSeed: z.boolean().optional().describe('Whether to lock the seed for repeatable comparisons'),
    mode: z.enum(['lora', 'flow', 'comp']).optional().describe('Optional target tab to focus in STRATA Studio (lora / flow / comp)'),
    preferLive: z.boolean().optional().describe('When opening flow mode, auto-select the currently running workflow'),
    promptId: z.string().optional().describe('Optional ComfyUI prompt_id to focus directly in flow mode'),
  },
  async (args) => {
    let loadedNote = '';
    if (args.workflowPath) {
      try {
        const resolved = path.resolve(args.workflowPath);
        const raw = JSON.parse(fs.readFileSync(resolved, 'utf-8'));
        if (isApiWorkflow(raw)) {
          applyLoadedWorkflow('file', path.basename(resolved), raw, { path: resolved.replace(/\\/g, '/') });
          loadedNote = `Loaded workflow ${path.basename(resolved)}. `;
        } else {
          loadedNote = `Skipped ${path.basename(resolved)} (UI format; export API JSON or capture from ComfyUI history). `;
        }
      } catch (err: any) {
        loadedNote = `Could not load workflowPath: ${err?.message || err}. `;
      }
    }
    if (args.presetName !== undefined) store.state.draft.presetName = args.presetName;
    if (args.rows !== undefined) {
      store.state.draft.rows = args.rows.map((r) => ({ id: r.id.replace(/\\/g, '/'), w: roundWeight(r.w), on: r.on }));
      if (!store.state.draft.sweepTargetId && store.state.draft.rows.length > 0) {
        store.state.draft.sweepTargetId = store.state.draft.rows[0].id;
      }
    }
    if (args.prompt !== undefined) store.state.draft.prompt = args.prompt;
    if (args.seed !== undefined) store.state.draft.seed = args.seed;
    if (args.lockSeed !== undefined) store.state.draft.lockSeed = args.lockSeed;
    store.save();

    const navigation =
      args.mode || args.preferLive || args.promptId
        ? {
            mode: args.mode || 'flow',
            preferLive: Boolean(args.preferLive),
            promptId: args.promptId || null,
          }
        : null;
    if (navigation) {
      pendingNav = { ...navigation, at: Date.now() };
      if (navigation.mode === 'flow') {
        if (!noComfyWs) tracker.ensureConnected(store.state.comfyUrl);
        if (navigation.promptId) {
          tracker.registerPrompt(navigation.promptId);
        }
      }
    }

    const health = await comfy.checkHealth(store.state.comfyUrl);
    const snap = compactSnapshot(false);
    const enabled = store.state.draft.rows.filter((r) => r.on && r.w !== 0).length;
    const navNote = navigation ? ` Focus mode: ${navigation.mode}${navigation.preferLive ? ' (live)' : ''}.` : '';
    const text = `${loadedNote}STRATA Studio ready.${navNote} ComfyUI: ${health.online ? 'online' : 'offline'}. Active workflow: ${snap.activeWorkflow.title} (${snap.activeWorkflow.loraNodeLabel}). LoRAs enabled: ${enabled}/${store.state.draft.rows.length}. Runs stored: ${snap.runs.length}.`;
    return okJson(text, { ...snap, health, updatedFromTool: Boolean(Object.keys(args).length), navigation });
  },
);

server.tool(
  'get_studio_snapshot',
  'Read the current STRATA Studio state: ComfyUI connectivity, loaded workflow, draft LoRA stack, preset names, and recent comparison runs.',
  {},
  async () => {
    const health = await comfy.checkHealth(store.state.comfyUrl);
    const presetRes = await loadPresets(store, comfy, store.state.comfyUrl);
    const snap = compactSnapshot(false);
    const text = `ComfyUI: ${health.online ? 'online' : 'offline'} | Workflow: ${snap.activeWorkflow.title} | Seed: ${snap.draft.seed} (lock=${snap.draft.lockSeed}) | Active LoRAs: ${snap.draft.rows.filter((r) => r.on).length}/${snap.draft.rows.length} | Presets: ${presetRes.library.presets.length} | Runs: ${snap.runs.length}`;
    return okJson(text, {
      ...snap,
      health,
      presetNames: presetRes.library.presets.map((p) => p.n),
      presetSource: presetRes.source,
    });
  },
);

server.tool(
  'list_local_loras',
  'List or search local ComfyUI LoRA model filenames.',
  {
    query: z.string().optional().describe('Case-insensitive substring filter'),
    folder: z.string().optional().describe('Folder prefix filter'),
    limit: z.number().int().min(1).max(200).optional().describe('Maximum results to return (default 60)'),
  },
  async ({ query, folder, limit }) => {
    try {
      const all = await refreshLorasBestEffort();
      if (all.length === 0) {
        return okJson('No LoRAs returned (ComfyUI may be offline or models/loras is empty).', { total: 0, items: [] });
      }
      const q = (query || '').trim().toLowerCase();
      const f = (folder || '').trim().replace(/\\/g, '/').toLowerCase();
      const filtered = all.filter((item) => {
        const lower = item.toLowerCase();
        if (f && f !== 'all' && !lower.startsWith(`${f}/`) && !(f === '根目录' && !item.includes('/'))) return false;
        if (q && !lower.includes(q)) return false;
        return true;
      });
      const items = filtered.slice(0, limit ?? 60);
      return okJson(`Found ${filtered.length} LoRA(s) (showing ${items.length}).`, { total: filtered.length, items });
    } catch (err: any) {
      return errResult(`Failed to list LoRAs: ${err?.message || err}`);
    }
  },
);

server.tool(
  'run_lora_debug',
  'Submit a ComfyUI LoRA debug rerun using the currently loaded workflow and optional overrides, optionally waiting for completion.',
  {
    rows: z.array(RowSchema).optional().describe('Override LoRA stack rows for this run'),
    presetName: z.string().optional().describe('Override preset name label'),
    seed: z.number().int().optional().describe('Override seed'),
    lockSeed: z.boolean().optional().describe('Lock seed flag'),
    prompt: z.string().optional().describe('Override positive prompt'),
    waitSeconds: z.number().int().min(0).max(180).optional().describe('Seconds to wait for completion (default 0 = async)'),
  },
  async (args) => {
    try {
      const run = await submitSingleRun({
        rows: args.rows,
        presetName: args.presetName,
        seed: args.seed,
        lockSeed: args.lockSeed,
        prompt: args.prompt,
      });
      const waitMs = (args.waitSeconds ?? 0) * 1000;
      const deadline = Date.now() + waitMs;
      let latest = run;
      while (Date.now() < deadline && (latest.status === 'queued' || latest.status === 'running')) {
        await new Promise((r) => setTimeout(r, 1500));
        latest = await pollSingleRun(run.id);
      }
      const msg = `Run #${latest.index} (${latest.status}) | promptId=${latest.promptId} | seed=${latest.seed}${latest.localOutputPath ? ` | output=${latest.localOutputPath}` : ''}`;
      return okJson(msg, { run: compactRun(latest) });
    } catch (err: any) {
      return errResult(err?.message || String(err));
    }
  },
);

server.tool(
  'list_compositions',
  'Browse curated mainstream composition methods, their concrete playable sub-variants (playbooks), and user-saved exemplar images.',
  {
    group: z.enum(['space', 'geometry', 'depth', 'editorial', 'eastern']).optional().describe('Filter by composition group'),
    tag: z.string().optional().describe('Filter playbooks by intent tag (e.g. 杂志封面, 电影叙事, 强视觉冲击, 安静留白, 双人张力, 人像特写)'),
    query: z.string().optional().describe('Search composition/playbook name, pitfall, or prompt guide'),
    compositionId: z.string().optional().describe('Return detailed playbooks for one composition ID (e.g. rule-of-thirds)'),
  },
  async ({ group, tag, query, compositionId }) => {
    const userStore = store.readCompositionStore();
    const q = (query || '').trim().toLowerCase();
    const t = (tag || '').trim();
    const filtered = mergeCompositionsWithCustom(userStore.customPlaybooks)
      .filter((c) => (!group || c.group === group) && (!compositionId || c.id === compositionId))
      .map((c) => {
        const playbooks = c.playbooks
          .filter((p) => {
            if (t && !p.tags.includes(t)) return false;
            if (q) {
              const hay = `${c.name} ${c.en} ${c.summary} ${p.title} ${p.placement} ${p.pitfall} ${p.promptGuide}`.toLowerCase();
              if (!hay.includes(q)) return false;
            }
            return true;
          })
          .map((p) => ({
            ...p,
            exemplars: userStore.exemplars.filter((e) => e.compositionId === c.id && e.playbookId === p.id),
          }));
        return { ...c, playbooks };
      })
      .filter((c) => c.playbooks.length > 0);
    const totalPlaybooks = filtered.reduce((acc, c) => acc + c.playbooks.length, 0);
    const text = `Matched ${filtered.length} composition(s), ${totalPlaybooks} playbook(s).`;
    return okJson(text, { compositions: filtered });
  },
);

// === App-only tools (called exclusively by the MCP App UI and Web UI) ===

const appToolRegistry = new Map<string, AppToolEntry>();

function registerAppTool<T extends z.ZodRawShape>(
  name: string,
  description: string,
  schema: T,
  handler: (args: z.infer<z.ZodObject<T>>) => Promise<any>,
) {
  appToolRegistry.set(name, { schema, handler });
  (server as any).registerTool(
    name,
    {
      description,
      inputSchema: schema,
      _meta: APP_ONLY_META,
    },
    handler,
  );
}

// Attach open_lora_studio _meta cleanly by patching its registered entry or re-registering via registerTool
// SDK 1.20+ supports server.registerTool with _meta directly; let's verify and ensure OPEN_STUDIO_META is attached.
(server as any)._registeredTools['open_lora_studio']._meta = OPEN_STUDIO_META;

registerAppTool(
  'app_bootstrap',
  'Initialize STRATA Studio UI state with ComfyUI health, presets, LoRAs, workflow list, and run history.',
  {},
  async () => {
    const health = await comfy.checkHealth(store.state.comfyUrl);
    if (health.online && !noComfyWs) {
      tracker.ensureConnected(store.state.comfyUrl);
    }
    const loras = health.online ? await refreshLorasBestEffort() : cachedLoras;
    const presetRes = await loadPresets(store, comfy, store.state.comfyUrl);
    const snap = compactSnapshot(true);
    const nav =
      pendingNav && Date.now() - pendingNav.at < 15_000
        ? { mode: pendingNav.mode, preferLive: pendingNav.preferLive, promptId: pendingNav.promptId }
        : null;
    pendingNav = null;
    return okJson('ok', {
      ...snap,
      health,
      loras,
      presetLibrary: presetRes.library,
      presetSource: presetRes.source,
      navigation: nav,
      webStatus: getWebStatus(),
    });
  },
);

registerAppTool(
  'app_save_settings',
  'Persist ComfyUI URL, workspace dir, output dir, theme, split pane ratios, or Web server preferences.',
  {
    comfyUrl: z.string().optional(),
    workspaceDir: z.string().optional(),
    outputDir: z.string().optional(),
    theme: z.enum(['light', 'dark']).optional(),
    webPort: z.number().int().min(1024).max(65535).optional(),
    webAutoStart: z.boolean().optional(),
    splitLora: z.number().min(0.18).max(0.78).nullable().optional(),
    splitComp: z.number().min(0.18).max(0.78).nullable().optional(),
    splitRuns: z.number().min(0.18).max(0.82).nullable().optional(),
    splitFlow: z.number().min(0.22).max(0.72).nullable().optional(),
    runsCols: z.number().int().min(3).max(6).nullable().optional(),
    galleryCols: z.number().int().min(3).max(6).nullable().optional(),
    compareCollapsed: z.boolean().optional(),
    galleryCollapsed: z.boolean().optional(),
  },
  async (args) => {
    const prevPort = store.state.webPort ?? 8788;
    const isLayoutOnly =
      args.comfyUrl === undefined &&
      args.workspaceDir === undefined &&
      args.outputDir === undefined &&
      args.webPort === undefined &&
      args.webAutoStart === undefined;
    if (args.comfyUrl !== undefined) store.state.comfyUrl = args.comfyUrl.trim().replace(/\/+$/, '') || 'http://127.0.0.1:8188';
    if (args.workspaceDir !== undefined && args.workspaceDir.trim()) store.state.workspaceDir = args.workspaceDir.trim();
    if (args.outputDir !== undefined && args.outputDir.trim()) store.state.outputDir = args.outputDir.trim();
    if (args.theme !== undefined) store.state.theme = args.theme;
    if (args.webPort !== undefined) store.state.webPort = args.webPort;
    if (args.webAutoStart !== undefined) store.state.webAutoStart = args.webAutoStart;
    if (args.splitLora !== undefined) store.state.splitLora = args.splitLora;
    if (args.splitComp !== undefined) store.state.splitComp = args.splitComp;
    if (args.splitRuns !== undefined) store.state.splitRuns = args.splitRuns;
    if (args.splitFlow !== undefined) store.state.splitFlow = args.splitFlow;
    if (args.runsCols !== undefined) store.state.runsCols = args.runsCols;
    if (args.galleryCols !== undefined) store.state.galleryCols = args.galleryCols;
    if (args.compareCollapsed !== undefined) store.state.compareCollapsed = args.compareCollapsed;
    if (args.galleryCollapsed !== undefined) store.state.galleryCollapsed = args.galleryCollapsed;
    store.save();
    if (isLayoutOnly) {
      return okJson('ok', {
        saved: true,
        splitLora: store.state.splitLora ?? null,
        splitComp: store.state.splitComp ?? null,
        splitRuns: store.state.splitRuns ?? null,
        splitFlow: store.state.splitFlow ?? null,
        runsCols: store.state.runsCols ?? null,
        galleryCols: store.state.galleryCols ?? null,
        compareCollapsed: Boolean(store.state.compareCollapsed),
        galleryCollapsed: Boolean(store.state.galleryCollapsed),
        theme: store.state.theme || null,
      });
    }
    if (args.webPort !== undefined && args.webPort !== prevPort && activeWebServer && !webOnly) {
      try {
        await startEmbeddedWebServer(args.webPort, false);
      } catch (err: any) {
        process.stderr.write(`[strata-studio] web restart failed: ${err?.message || err}\n`);
      }
    }
    const health = await comfy.checkHealth(store.state.comfyUrl);
    if (health.online && !noComfyWs) {
      tracker.ensureConnected(store.state.comfyUrl);
    }
    const loras = health.online ? await refreshLorasBestEffort() : cachedLoras;
    return okJson('ok', {
      ...compactSnapshot(true),
      health,
      loras,
      webStatus: getWebStatus(),
    });
  },
);

registerAppTool(
  'app_list_history',
  'Fetch recent ComfyUI execution history items for capture.',
  {},
  async () => {
    try {
      const items = await comfy.getRecentHistory(store.state.comfyUrl, 12);
      const compact = items.map((h) => {
        const hasGraph = Boolean(h.prompt && isApiWorkflow(h.prompt));
        const analysis = hasGraph && h.prompt ? analyzeWorkflow(h.prompt) : null;
        return {
          promptId: h.promptId,
          status: h.status,
          title: h.title,
          imageCount: h.images.length,
          hasGraph,
          loraCount: analysis ? analysis.rows.length : 0,
          seed: analysis ? analysis.seed : -1,
          loraNodeLabel: analysis?.loraNodeInfo.label || '',
          presetName: analysis?.presetName || '',
          hasSecondPass: Boolean(analysis?.secondPassInfo?.hasSecondPass),
          secondPassSummary: analysis?.secondPassInfo?.summary || '',
          rows: analysis ? analysis.rows : [],
          promptSnippet: analysis?.prompt ? analysis.prompt.replace(/\s+/g, ' ').slice(0, 140) : '',
        };
      });
      return okJson('ok', { items: compact });
    } catch (err: any) {
      return errResult(err?.message || String(err));
    }
  },
);

registerAppTool(
  'app_load_workflow',
  'Load a workflow from workspace API JSON file, raw API JSON object, a local PNG image with embedded ComfyUI metadata, or ComfyUI history promptId.',
  {
    workflowPath: z.string().optional(),
    workflowJson: z.record(z.string(), z.any()).optional(),
    workflowTitle: z.string().optional(),
    historyPromptId: z.string().optional(),
    imagePath: z.string().optional(),
  },
  async ({ workflowPath, workflowJson, workflowTitle, historyPromptId, imagePath }) => {
    try {
      if (workflowJson) {
        if (!isApiWorkflow(workflowJson)) {
          return errResult('该工作流不是有效的 ComfyUI API 格式图');
        }
        applyLoadedWorkflow('history', (workflowTitle || '拖入图片工作流').trim(), workflowJson);
      } else if (historyPromptId) {
        const hist = await comfy.getHistoryItem(store.state.comfyUrl, historyPromptId);
        const graph = Array.isArray(hist?.prompt) ? hist.prompt[2] : null;
        if (!graph || !isApiWorkflow(graph)) {
          return errResult('该历史记录不包含可用的 API 工作流图');
        }
        const allImgs = Object.values(hist?.outputs || {}).flatMap((o: any) => o?.images || []) as any[];
        const primaryImg = allImgs.find((i: any) => i?.type === 'output') || allImgs[0] || null;
        const title = primaryImg?.filename || `历史 ${historyPromptId.slice(0, 8)}`;
        const analysis = applyLoadedWorkflow('history', title, graph, { promptId: historyPromptId });

        // Capture original output image into Runs comparison strip as Baseline A (avoid duplicates)
        if (primaryImg?.filename && !store.state.runs.some((r) => r.promptId === historyPromptId)) {
          const idx = store.state.nextRunIndex++;
          const imgRef = {
            filename: String(primaryImg.filename),
            subfolder: String(primaryImg.subfolder || ''),
            type: String(primaryImg.type || 'output'),
          };
          let localOutputPath: string | null = null;
          try {
            const fetched = await comfy.fetchImageBuffer(store.state.comfyUrl, imgRef);
            if (fetched) {
              ensureDir(store.state.outputDir);
              const ext = path.extname(imgRef.filename) || '.png';
              const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
              const localName = `strata_base_${String(idx).padStart(3, '0')}_${sanitizeFileSlug(title)}_${stamp}${ext}`;
              const localPath = path.join(store.state.outputDir, localName);
              fs.writeFileSync(localPath, fetched.buffer);
              localOutputPath = localPath.replace(/\\/g, '/');
            }
          } catch {
            // Keep comfyImage reference even if disk save fails
          }
          const baselineRun: RunRecord = {
            id: `run_base_${Date.now()}_${idx}`,
            index: idx,
            createdAt: new Date().toISOString(),
            promptId: historyPromptId,
            status: 'completed',
            isBaseline: true,
            workflowTitle: title,
            presetName: `基准 · ${title.replace(/\.[^/.]+$/, '')}`,
            rows: analysis.rows,
            diffSummary: ['历史捕获基准'],
            seed: analysis.seed >= 0 ? analysis.seed : store.state.draft.seed,
            promptSnippet: (analysis.prompt || '').replace(/\s+/g, ' ').slice(0, 80),
            fullPrompt: analysis.prompt || '',
            comfyImage: imgRef,
            localOutputPath,
            durationMs: extractHistoryDurationMs(hist) ?? undefined,
            graphNodes: extractOrderedNodes(graph),
            nodeOutputs: extractHistoryNodeOutputs(hist),
          };
          store.state.runs.push(baselineRun);
          store.save();
        }
      } else if (imagePath) {
        const safe = resolveSafeImagePath(store.state.workspaceDir, store.state.outputDir, imagePath);
        if (!safe) {
          return errResult('图片路径无效或不在工作区 / 输出目录内');
        }
        const graph = extractPngPromptGraph(safe);
        if (!graph) {
          return errResult('该图片不含可捕获的 ComfyUI API 工作流元数据');
        }
        const title = path.basename(safe);
        const normSafe = safe.replace(/\\/g, '/');
        const analysis = applyLoadedWorkflow('history', title, graph, { path: normSafe });
        const exists = store.state.runs.some(
          (r) => r.localOutputPath && r.localOutputPath.replace(/\\/g, '/').toLowerCase() === normSafe.toLowerCase(),
        );
        if (!exists) {
          const idx = store.state.nextRunIndex++;
          const baselineRun: RunRecord = {
            id: `run_base_${Date.now()}_${idx}`,
            index: idx,
            createdAt: new Date().toISOString(),
            promptId: `local_img_${idx}`,
            status: 'completed',
            isBaseline: true,
            workflowTitle: title,
            presetName: `基准 · ${title.replace(/\.[^/.]+$/, '')}`,
            rows: analysis.rows,
            diffSummary: ['跑图记录捕获基准'],
            seed: analysis.seed >= 0 ? analysis.seed : store.state.draft.seed,
            promptSnippet: (analysis.prompt || '').replace(/\s+/g, ' ').slice(0, 80),
            fullPrompt: analysis.prompt || '',
            comfyImage: null,
            localOutputPath: normSafe,
            graphNodes: extractOrderedNodes(graph),
            nodeOutputs: {},
          };
          store.state.runs.push(baselineRun);
          store.save();
        }
      } else if (workflowPath) {
        const resolved = path.resolve(workflowPath);
        if (!fs.existsSync(resolved)) return errResult(`文件不存在: ${workflowPath}`);
        const raw = JSON.parse(fs.readFileSync(resolved, 'utf-8'));
        if (!isApiWorkflow(raw)) {
          return errResult('该文件是 ComfyUI 前端 UI 格式工作流，请先在 ComfyUI 中导出 API 格式（Save API Format），或跑一次图后从「捕获最近跑图」载入。');
        }
        applyLoadedWorkflow('file', path.basename(resolved), raw, { path: resolved.replace(/\\/g, '/') });
      } else {
        return errResult('请提供 workflowPath、workflowJson、historyPromptId 或 imagePath');
      }
      return okJson('ok', compactSnapshot(false));
    } catch (err: any) {
      return errResult(err?.message || String(err));
    }
  },
);

registerAppTool(
  'app_save_presets',
  'Save LoRA presets library locally and sync to ComfyUI userdata when online.',
  {
    fav: z.array(z.string()),
    recent: z.array(z.string()),
    presets: z.array(z.object({ n: z.string(), rows: z.array(RowSchema) })),
  },
  async (library) => {
    try {
      const res = await savePresets(store, comfy, store.state.comfyUrl, library);
      return okJson('ok', res);
    } catch (err: any) {
      return errResult(err?.message || String(err));
    }
  },
);

registerAppTool(
  'app_sync_draft',
  'Persist current draft LoRA stack, slot rows, prompt, seed, skipSecondPass, and sweep parameters eagerly.',
  {
    presetName: z.string(),
    rows: z.array(RowSchema),
    loraMode: z.enum(['merged', 'slot']).optional(),
    activeLoraSlotId: z.string().nullable().optional(),
    slotRows: z.record(z.string(), z.array(RowSchema)).optional(),
    prompt: z.string(),
    negativePrompt: z.string().optional(),
    seed: z.number().int(),
    lockSeed: z.boolean(),
    skipSecondPass: z.boolean().optional(),
    sweepTargetId: z.string(),
    sweepWeights: z.string(),
  },
  async (draft) => {
    const cleanSlotRows = draft.slotRows
      ? Object.fromEntries(
          Object.entries(draft.slotRows).map(([k, list]) => [
            k,
            list.map((r) => ({ id: r.id.replace(/\\/g, '/'), w: roundWeight(r.w), on: r.on })),
          ]),
        )
      : store.state.draft.slotRows;
    store.state.draft = {
      ...store.state.draft,
      ...draft,
      rows: draft.rows.map((r) => ({ id: r.id.replace(/\\/g, '/'), w: roundWeight(r.w), on: r.on })),
      loraMode: draft.loraMode ?? store.state.draft.loraMode,
      activeLoraSlotId: draft.activeLoraSlotId !== undefined ? draft.activeLoraSlotId : store.state.draft.activeLoraSlotId,
      slotRows: cleanSlotRows,
    };
    store.save();
    return okJson('ok', { saved: true });
  },
);

registerAppTool(
  'app_submit_run',
  'Submit either a single rerun, a 1-click full second-pass rerun from a prior fast run, or a single-LoRA weight sweep batch to ComfyUI.',
  {
    mode: z.enum(['single', 'sweep']),
    sweepTargetId: z.string().optional(),
    sweepWeights: z.array(z.number().min(-2).max(2)).optional(),
    skipSecondPass: z.boolean().optional(),
    fullPassFromRunId: z.string().optional(),
    fullPassFromGallery: z
      .object({
        imagePath: z.string().optional(),
        promptId: z.string().optional(),
        title: z.string().optional(),
      })
      .optional(),
  },
  async ({ mode, sweepTargetId, sweepWeights, skipSecondPass, fullPassFromRunId, fullPassFromGallery }) => {
    try {
      if (fullPassFromRunId) {
        const src = store.state.runs.find((r) => r.id === fullPassFromRunId);
        if (!src) return errResult(`找不到源跑图记录: ${fullPassFromRunId}`);
        const srcActiveRows =
          src.loraMode === 'slot' && src.activeLoraSlotId && src.slotRows?.[src.activeLoraSlotId]
            ? src.slotRows[src.activeLoraSlotId]
            : src.rows;
        const run = await submitSingleRun({
          rows: srcActiveRows,
          loraMode: src.loraMode,
          activeLoraSlotId: src.activeLoraSlotId,
          slotRows: src.slotRows,
          presetName: `${src.presetName.replace(/（完整二采）$/, '')}（完整二采）`,
          seed: src.seed,
          lockSeed: true,
          prompt: src.fullPrompt || undefined,
          negativePrompt: src.negativePrompt,
          skipSecondPass: false,
        });
        return okJson('ok', { runs: [compactRun(run)] });
      }
      if (fullPassFromGallery) {
        const wf = store.state.activeWorkflow;
        if (!wf.rawApi || !wf.analysis?.secondPassInfo?.hasSecondPass) {
          return errResult('当前载入的工作流不含二采阶段，请先载入对应的双采工作流后再点「二采精出」');
        }
        let srcGraph: Record<string, any> | null = null;
        if (fullPassFromGallery.imagePath) {
          const safe = resolveSafeImagePath(store.state.workspaceDir, store.state.outputDir, fullPassFromGallery.imagePath);
          if (safe) srcGraph = extractPngPromptGraph(safe);
        }
        if (!srcGraph && fullPassFromGallery.promptId) {
          const hist = await comfy.getHistoryItem(store.state.comfyUrl, fullPassFromGallery.promptId).catch(() => null);
          const g = Array.isArray(hist?.prompt) ? hist.prompt[2] : null;
          if (g && isApiWorkflow(g)) srcGraph = g;
        }
        if (!srcGraph) {
          return errResult('该跑图记录不含可恢复的源工作流参数');
        }
        const srcAnalysis = analyzeWorkflow(srcGraph);
        const baseName = (fullPassFromGallery.title || srcAnalysis.presetName || '跑图').replace(/（完整二采）$/, '');
        const srcSlots = srcAnalysis.loraSlots || [];
        const curSlots = wf.analysis?.loraSlots || [];
        const slotsMatch =
          srcSlots.length >= 2 &&
          srcSlots.length === curSlots.length &&
          srcSlots.every((s, idx) => s.slotId === curSlots[idx].slotId);
        let fpSlotRows: Record<string, LoraRow[]> | undefined;
        let fpLoraMode: 'merged' | 'slot' | undefined;
        let fpActiveSlotId: string | null | undefined;
        let fpRows = srcAnalysis.rows;
        if (slotsMatch) {
          fpSlotRows = Object.fromEntries(srcSlots.map((s) => [s.slotId, s.rows]));
          fpLoraMode = 'slot';
          const pick = [...srcSlots].reverse().find((s) => s.rows.length > 0) || srcSlots[srcSlots.length - 1];
          fpActiveSlotId = pick.slotId;
          fpRows = pick.rows;
        } else if (curSlots.length >= 2 && wf.analysis?.canMergeSlots) {
          fpLoraMode = 'merged';
          fpActiveSlotId = null;
        }
        const run = await submitSingleRun({
          rows: fpRows,
          loraMode: fpLoraMode,
          activeLoraSlotId: fpActiveSlotId,
          slotRows: fpSlotRows,
          presetName: `${baseName}（完整二采）`,
          seed: srcAnalysis.seed >= 0 ? srcAnalysis.seed : store.state.draft.seed,
          lockSeed: true,
          prompt: srcAnalysis.prompt || undefined,
          negativePrompt: srcAnalysis.negativePrompt,
          skipSecondPass: false,
        });
        return okJson('ok', { runs: [compactRun(run)] });
      }
      if (mode === 'single') {
        const run = await submitSingleRun({ skipSecondPass });
        return okJson('ok', { runs: [compactRun(run)] });
      }
      const targetId = sweepTargetId || store.state.draft.sweepTargetId;
      const weights = (sweepWeights || []).map(roundWeight).slice(0, 8);
      if (!targetId || weights.length === 0) {
        return errResult('请先选择扫描目标 LoRA 并填写至少一个权重值');
      }
      const lockedSeed = store.state.draft.seed >= 0 ? store.state.draft.seed : Math.floor(100000000000 + Math.random() * 899999999999);
      const groupId = `sw_${Date.now()}`;
      const submitted: RunRecord[] = [];
      for (const w of weights) {
        const nextRows = store.state.draft.rows.map((r) =>
          r.id === targetId ? { ...r, w, on: w !== 0 } : r,
        );
        if (!nextRows.some((r) => r.id === targetId)) {
          nextRows.push({ id: targetId, w, on: w !== 0 });
        }
        const run = await submitSingleRun({
          rows: nextRows,
          loraMode: store.state.draft.loraMode,
          activeLoraSlotId: store.state.draft.activeLoraSlotId,
          slotRows: store.state.draft.slotRows,
          presetName: `${displayLoraName(targetId)} @ ${w.toFixed(2)}`,
          seed: lockedSeed,
          lockSeed: true,
          sweepGroup: groupId,
          sweepValue: w,
          skipSecondPass,
        });
        submitted.push(run);
      }
      return okJson('ok', { runs: submitted.map(compactRun), seed: lockedSeed });
    } catch (err: any) {
      return errResult(err?.message || String(err));
    }
  },
);

registerAppTool(
  'app_poll_run',
  'Poll one or more run IDs against ComfyUI history and download completed outputs.',
  {
    runIds: z.array(z.string()).max(16),
  },
  async ({ runIds }) => {
    const updated = [];
    for (const id of runIds) {
      try {
        const r = await pollSingleRun(id);
        updated.push(compactRun(r));
      } catch {
        // Ignore deleted run ID
      }
    }
    return okJson('ok', { runs: updated });
  },
);

registerAppTool(
  'app_interrupt_run',
  'Interrupt the currently executing ComfyUI task, or cancel/interrupt a specific run or prompt ID.',
  {
    runId: z.string().optional(),
    promptId: z.string().optional(),
  },
  async ({ runId, promptId }) => {
    const isTargeted = Boolean(runId || promptId);
    const q = await comfy.getQueueStatus(store.state.comfyUrl);

    if (isTargeted) {
      const targetRun =
        (runId ? store.state.runs.find((r) => r.id === runId) : null) ||
        (promptId ? store.state.runs.find((r) => r.promptId === promptId) : null) ||
        null;
      const targetPromptId = targetRun?.promptId || promptId || '';
      let interrupted = false;
      let action: 'interrupt' | 'cancel_queue' | 'noop' | 'not_in_queue' = 'noop';

      if (targetPromptId && q.running.includes(targetPromptId)) {
        interrupted = await comfy.interrupt(store.state.comfyUrl);
        action = 'interrupt';
      } else if (targetPromptId && q.pending.includes(targetPromptId)) {
        interrupted = await comfy.deleteQueueItems(store.state.comfyUrl, [targetPromptId]);
        action = 'cancel_queue';
      } else if (q.running.length === 0 && q.pending.length === 0) {
        interrupted = true;
        action = 'noop';
      } else {
        interrupted = false;
        action = 'not_in_queue';
      }

      tracker.markInterrupted(targetPromptId);
      const interruptedRunIds: string[] = [];
      if (targetRun && (targetRun.status === 'running' || targetRun.status === 'queued')) {
        targetRun.status = 'interrupted';
        if (targetRun.startedAt) {
          targetRun.durationMs = computeRunDurationMs(targetRun, null, tracker.getTrack(targetRun.promptId));
        }
        interruptedRunIds.push(targetRun.id);
        store.save();
      }
      return okJson('ok', {
        interrupted,
        scope: 'single',
        action,
        runId: targetRun?.id || null,
        promptId: targetPromptId || null,
        interruptedRunIds,
      });
    }

    const pendingIds = store.state.runs
      .filter((r) => (r.status === 'queued' || r.status === 'running') && q.pending.includes(r.promptId))
      .map((r) => r.promptId);
    if (pendingIds.length > 0) {
      await comfy.deleteQueueItems(store.state.comfyUrl, pendingIds);
    }
    const ok = await comfy.interrupt(store.state.comfyUrl);
    const interruptedRunIds: string[] = [];
    for (const r of store.state.runs) {
      if (r.status === 'running' || r.status === 'queued') {
        r.status = 'interrupted';
        if (r.startedAt) {
          r.durationMs = computeRunDurationMs(r, null, tracker.getTrack(r.promptId));
        }
        interruptedRunIds.push(r.id);
        tracker.markInterrupted(r.promptId);
      }
    }
    for (const pid of q.running) {
      tracker.markInterrupted(pid);
    }
    store.save();
    return okJson('ok', {
      interrupted: ok,
      scope: 'all',
      action: 'interrupt',
      runId: null,
      promptId: q.running[0] || null,
      interruptedRunIds,
    });
  },
);

registerAppTool(
  'app_get_image',
  'Fetch a run output image or LoRA preview thumbnail as a data URI.',
  {
    kind: z.enum(['run', 'lora']),
    id: z.string(),
    maxWidth: z.number().int().min(120).max(1200).optional(),
  },
  async ({ kind, id, maxWidth }) => {
    if (kind === 'lora') {
      const uri = await comfy.getLoraPreviewDataUri(store.state.comfyUrl, id);
      return okJson('ok', { dataUri: uri });
    }
    const run = store.state.runs.find((r) => r.id === id);
    if (!run) return okJson('ok', { dataUri: null });
    if (run.localOutputPath && fs.existsSync(run.localOutputPath)) {
      if (maxWidth) {
        const thumb = await thumbCache.getFileThumb(run.localOutputPath, maxWidth);
        if (thumb) {
          return okJson('ok', {
            dataUri: `data:${thumb.mimeType};base64,${thumb.buffer.toString('base64')}`,
            isThumb: true,
          });
        }
      }
      const buf = fs.readFileSync(run.localOutputPath);
      const mime = guessMime(run.localOutputPath);
      return okJson('ok', { dataUri: `data:${mime};base64,${buf.toString('base64')}` });
    }
    if (run.comfyImage) {
      const fetched = await comfy.fetchImageBuffer(store.state.comfyUrl, run.comfyImage);
      if (fetched) {
        if (maxWidth) {
          const thumb = await thumbCache.getBufferThumb(fetched.buffer, maxWidth);
          if (thumb) {
            return okJson('ok', {
              dataUri: `data:${thumb.mimeType};base64,${thumb.buffer.toString('base64')}`,
              isThumb: true,
            });
          }
        }
        return okJson('ok', { dataUri: `data:${fetched.mimeType};base64,${fetched.buffer.toString('base64')}` });
      }
    }
    return okJson('ok', { dataUri: null });
  },
);

registerAppTool(
  'app_delete_run',
  'Delete a run record from STRATA Studio comparison history (does not delete PNG files on disk).',
  {
    runId: z.string(),
  },
  async ({ runId }) => {
    store.state.runs = store.state.runs.filter((r) => r.id !== runId);
    store.save();
    return okJson('ok', { deleted: true });
  },
);

registerAppTool(
  'app_delete_runs_batch',
  'Batch delete multiple run records from STRATA Studio comparison history (does not delete PNG files on disk).',
  {
    runIds: z.array(z.string().min(1)).min(1).max(200),
  },
  async ({ runIds }) => {
    const idSet = new Set(runIds);
    const before = store.state.runs.length;
    store.state.runs = store.state.runs.filter((r) => !idSet.has(r.id));
    const deletedCount = before - store.state.runs.length;
    store.save();
    return okJson('ok', { deletedCount, remainingCount: store.state.runs.length });
  },
);

registerAppTool(
  'app_get_composition_data',
  'Return curated composition playbooks, local atlas index, and user-saved exemplars.',
  {},
  async () => {
    const atlas = scanLocalAtlas(store.state.workspaceDir);
    const userStore = store.readCompositionStore();
    return okJson('ok', {
      compositions: mergeCompositionsWithCustom(userStore.customPlaybooks),
      atlas,
      userStore,
      atlasRoot: path.join(store.state.workspaceDir, '构图图鉴').replace(/\\/g, '/'),
    });
  },
);

registerAppTool(
  'app_get_atlas_image',
  'Read a local composition atlas or exemplar image inside workspace/outputDir as a data URI.',
  {
    path: z.string().min(1),
    maxWidth: z.number().int().min(120).max(1200).optional(),
  },
  async ({ path: targetPath, maxWidth }) => {
    if (maxWidth) {
      const safe = resolveSafeImagePath(store.state.workspaceDir, store.state.outputDir, targetPath);
      if (!safe) {
        return errResult('图片不存在、超出允许目录或超过大小限制');
      }
      const thumb = await thumbCache.getFileThumb(safe, maxWidth);
      if (thumb) {
        return okJson('ok', {
          dataUri: `data:${thumb.mimeType};base64,${thumb.buffer.toString('base64')}`,
          isThumb: true,
        });
      }
    }
    const dataUri = readSafeImageDataUri(store.state.workspaceDir, store.state.outputDir, targetPath);
    if (!dataUri) {
      return errResult('图片不存在、超出允许目录或超过大小限制');
    }
    return okJson('ok', { dataUri });
  },
);

const ImageSourceArgsSchema = {
  imagePath: z.string().optional(),
  comfyImage: z
    .object({
      filename: z.string().min(1),
      subfolder: z.string().default(''),
      type: z.enum(['output', 'temp', 'input']).default('output'),
    })
    .optional(),
};

async function resolveImageSource(args: {
  imagePath?: string;
  comfyImage?: { filename: string; subfolder: string; type: 'output' | 'temp' | 'input' };
}): Promise<{ sourcePath?: string; sourceBuffer?: Buffer; defaultFileName: string }> {
  if (args.imagePath) {
    const safe = resolveSafeImagePath(store.state.workspaceDir, store.state.outputDir, args.imagePath);
    if (!safe || !fs.existsSync(safe)) {
      throw new Error('图片不存在或不在允许的工作区 / 输出目录内');
    }
    return { sourcePath: safe, defaultFileName: path.basename(safe) };
  }
  if (args.comfyImage) {
    const cleanFile = args.comfyImage.filename.trim();
    const cleanSub = args.comfyImage.subfolder.trim();
    if (
      !cleanFile ||
      cleanFile.includes('..') ||
      cleanFile.includes('\\') ||
      cleanFile.includes('/') ||
      cleanSub.includes('..') ||
      cleanSub.includes('\\') ||
      cleanSub.startsWith('/')
    ) {
      throw new Error('无效的图片文件名');
    }
    const fetched = await comfy.fetchImageBuffer(store.state.comfyUrl, {
      filename: cleanFile,
      subfolder: cleanSub,
      type: args.comfyImage.type,
    });
    if (!fetched) {
      throw new Error('无法从 ComfyUI 读取该图片');
    }
    return { sourceBuffer: fetched.buffer, defaultFileName: cleanFile };
  }
  throw new Error('请提供 imagePath 或 comfyImage');
}

registerAppTool(
  'app_save_image_as',
  'Open a native Save As dialog to save a full-resolution gallery image locally.',
  {
    ...ImageSourceArgsSchema,
    defaultFileName: z.string().optional(),
  },
  async (args) => {
    try {
      const src = await resolveImageSource(args);
      const res = await saveImageAsNative({
        title: '另存为图片',
        initialDir: store.state.outputDir,
        defaultFileName: args.defaultFileName?.trim() || src.defaultFileName,
        sourcePath: src.sourcePath,
        sourceBuffer: src.sourceBuffer,
      });
      return okJson('ok', res);
    } catch (err: any) {
      return errResult(err?.message || String(err));
    }
  },
);

registerAppTool(
  'app_copy_image',
  'Copy a full-resolution gallery image to the system clipboard.',
  ImageSourceArgsSchema,
  async (args) => {
    try {
      const src = await resolveImageSource(args);
      const res = await copyImageToClipboardNative({
        sourcePath: src.sourcePath,
        sourceBuffer: src.sourceBuffer,
        filename: src.defaultFileName,
      });
      return okJson('ok', res);
    } catch (err: any) {
      return errResult(err?.message || String(err));
    }
  },
);

async function resolveImageMetadataReport(args: {
  imageDataUri?: string;
  imagePath?: string;
  promptId?: string;
  runId?: string;
  comfyImage?: { filename: string; subfolder: string; type: 'output' | 'temp' | 'input' };
  filename?: string;
}) {
  let rawMeta: RawImageMetadata = {
    format: 'unknown',
    width: null,
    height: null,
    promptGraph: null,
    uiWorkflow: null,
    rawParameters: null,
  };
  let fallbackRun: RunRecord | null = null;
  let resolvedFilename = (args.filename || '').trim();

  if (args.imageDataUri) {
    const m = args.imageDataUri.match(/^data:image\/([^;]+);base64,(.+)$/is);
    if (!m) throw new Error('仅支持有效的图片 Data URI（PNG / WebP / JPEG）');
    const buf = Buffer.from(m[2].replace(/\s+/g, ''), 'base64');
    if (buf.length === 0 || buf.length > 35 * 1024 * 1024) {
      throw new Error('图片为空或超过 35MB 大小限制');
    }
    rawMeta = extractComfyMetadataFromBuffer(buf, resolvedFilename);
    if (!resolvedFilename) resolvedFilename = 'dropped_image.png';
  } else if (args.runId) {
    const run = store.state.runs.find((r) => r.id === args.runId);
    if (!run) throw new Error(`找不到对比记录: ${args.runId}`);
    fallbackRun = run;
    resolvedFilename = resolvedFilename || (run.localOutputPath ? path.basename(run.localOutputPath) : run.workflowTitle || `run_${run.index}.png`);
    if (run.localOutputPath && fs.existsSync(run.localOutputPath)) {
      rawMeta = extractComfyMetadataFromFile(run.localOutputPath);
    }
    if (!rawMeta.promptGraph && run.promptId && !run.promptId.startsWith('local_img_')) {
      const hist = await comfy.getHistoryItem(store.state.comfyUrl, run.promptId).catch(() => null);
      const g = Array.isArray(hist?.prompt) ? hist.prompt[2] : null;
      if (g && isApiWorkflow(g)) rawMeta.promptGraph = g;
    }
  } else if (args.imagePath) {
    const safe = resolveSafeImagePath(store.state.workspaceDir, store.state.outputDir, args.imagePath);
    if (!safe || !fs.existsSync(safe)) {
      throw new Error('图片不存在或不在允许的工作区 / 输出目录内');
    }
    resolvedFilename = resolvedFilename || path.basename(safe);
    rawMeta = extractComfyMetadataFromFile(safe);
  } else if (args.promptId) {
    const hist = await comfy.getHistoryItem(store.state.comfyUrl, args.promptId).catch(() => null);
    const g = Array.isArray(hist?.prompt) ? hist.prompt[2] : null;
    if (g && isApiWorkflow(g)) rawMeta.promptGraph = g;
    resolvedFilename = resolvedFilename || `history_${args.promptId.slice(0, 8)}.png`;
  } else if (args.comfyImage) {
    const src = await resolveImageSource({ comfyImage: args.comfyImage });
    if (src.sourceBuffer) {
      resolvedFilename = resolvedFilename || src.defaultFileName;
      rawMeta = extractComfyMetadataFromBuffer(src.sourceBuffer, resolvedFilename);
    }
  } else {
    throw new Error('请提供 imageDataUri、imagePath、runId、promptId 或 comfyImage');
  }

  return buildComfyMetadataReport({
    promptGraph: rawMeta.promptGraph,
    uiWorkflow: rawMeta.uiWorkflow,
    rawParameters: rawMeta.rawParameters,
    width: rawMeta.width,
    height: rawMeta.height,
    format: rawMeta.format,
    filename: resolvedFilename || 'image.png',
    fallbackRun,
  });
}

registerAppTool(
  'app_inspect_image_metadata',
  'Extract and analyze ComfyUI workflow, LoRAs, prompts, seed, models, and sampler metadata from a dropped image, local file, run record, or ComfyUI history item.',
  {
    imageDataUri: z.string().optional(),
    ...ImageSourceArgsSchema,
    promptId: z.string().optional(),
    runId: z.string().optional(),
    filename: z.string().optional(),
  },
  async (args) => {
    try {
      const report = await resolveImageMetadataReport(args);
      return okJson('ok', { ok: true, report });
    } catch (err: any) {
      return errResult(err?.message || String(err));
    }
  },
);

registerAppTool(
  'app_copy_workflow_file',
  'Write a ComfyUI workflow JSON to a temporary .json file and copy the file object onto the OS clipboard.',
  {
    workflowJson: z.string().optional(),
    ...ImageSourceArgsSchema,
    promptId: z.string().optional(),
    runId: z.string().optional(),
    filename: z.string().optional(),
  },
  async (args) => {
    try {
      let content = (args.workflowJson || '').trim();
      let filename = (args.filename || '').trim();
      if (!content) {
        const report = await resolveImageMetadataReport(args);
        if (!report.workflowJson) {
          return errResult('该图片或记录不包含可导出的工作流 JSON');
        }
        content = report.workflowJson;
        if (!filename) filename = report.workflowFilename;
      }
      const res = await copyWorkflowFileToClipboardNative({
        filename: filename || 'strata_workflow.json',
        content,
      });
      return okJson('ok', { ok: true, ...res, filename: filename || 'strata_workflow.json' });
    } catch (err: any) {
      return errResult(err?.message || String(err));
    }
  },
);

registerAppTool(
  'app_add_exemplar',
  'Save a local image, uploaded image data URI, or a completed STRATA run as an exemplar under a composition playbook.',
  {
    compositionId: z.string().min(1),
    playbookId: z.string().min(1),
    title: z.string().min(1),
    imagePath: z.string().optional(),
    imageDataUri: z.string().optional(),
    comfyImage: z
      .object({
        filename: z.string().min(1),
        subfolder: z.string().default(''),
        type: z.enum(['output', 'temp', 'input']).default('output'),
      })
      .optional(),
    fileName: z.string().optional(),
    runId: z.string().optional(),
    note: z.string().optional(),
  },
  async ({ compositionId, playbookId, title, imagePath, imageDataUri, comfyImage, fileName, runId, note }) => {
    let resolvedPath = '';
    let seed: number | undefined;
    let rows: LoraRow[] | undefined;

    if (runId) {
      const run = store.state.runs.find((r) => r.id === runId);
      if (!run) return errResult(`找不到跑图记录: ${runId}`);
      seed = run.seed;
      rows = run.rows;
      if (run.localOutputPath && fs.existsSync(run.localOutputPath)) {
        resolvedPath = run.localOutputPath.replace(/\\/g, '/');
      } else if (run.comfyImage) {
        const fetched = await comfy.fetchImageBuffer(store.state.comfyUrl, run.comfyImage);
        if (!fetched) return errResult('无法从 ComfyUI 下载该成图以收录模范');
        ensureDir(store.state.outputDir);
        const ext = path.extname(run.comfyImage.filename) || '.png';
        const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
        const localPath = path.join(store.state.outputDir, `strata_ex_${String(run.index).padStart(3, '0')}_${stamp}${ext}`);
        fs.writeFileSync(localPath, fetched.buffer);
        run.localOutputPath = localPath.replace(/\\/g, '/');
        resolvedPath = run.localOutputPath;
        store.save();
      } else {
        return errResult('该跑图记录尚无可用图片');
      }
    } else if (imageDataUri) {
      const m = imageDataUri.match(/^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=\s]+)$/i);
      if (!m) return errResult('仅支持 PNG / JPG / WEBP 图片格式');
      const buf = Buffer.from(m[2].replace(/\s+/g, ''), 'base64');
      if (buf.length === 0 || buf.length > 12 * 1024 * 1024) {
        return errResult('图片为空或超过 12MB 大小限制');
      }
      const subtype = m[1].toLowerCase();
      const ext = subtype === 'jpeg' || subtype === 'jpg' ? 'jpg' : subtype;
      const baseSlug = (fileName ? fileName.replace(/\.[^/.]+$/, '') : '') || title;
      const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
      const rand3 = String(Math.floor(Math.random() * 1000)).padStart(3, '0');
      const exDir = path.join(store.state.outputDir, 'exemplars');
      ensureDir(exDir);
      const localPath = path.join(exDir, `ex_${sanitizeFileSlug(baseSlug)}_${stamp}_${rand3}.${ext}`);
      fs.writeFileSync(localPath, buf);
      resolvedPath = localPath.replace(/\\/g, '/');
    } else if (imagePath) {
      const safe = resolveSafeImagePath(store.state.workspaceDir, store.state.outputDir, imagePath);
      if (!safe) return errResult('图片路径无效或不在工作区 / 输出目录内');
      resolvedPath = safe.replace(/\\/g, '/');
    } else if (comfyImage) {
      const src = await resolveImageSource({ comfyImage });
      if (!src.sourceBuffer) return errResult('无法从 ComfyUI 读取该图片以收录模范');
      const ext = path.extname(src.defaultFileName) || '.png';
      const baseSlug = title || src.defaultFileName.replace(/\.[^/.]+$/, '');
      const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
      const rand3 = String(Math.floor(Math.random() * 1000)).padStart(3, '0');
      const exDir = path.join(store.state.outputDir, 'exemplars');
      ensureDir(exDir);
      const localPath = path.join(exDir, `ex_${sanitizeFileSlug(baseSlug)}_${stamp}_${rand3}${ext}`);
      fs.writeFileSync(localPath, src.sourceBuffer);
      resolvedPath = localPath.replace(/\\/g, '/');
    } else {
      return errResult('请上传本地图片、提供 runId 或填写图片路径');
    }

    const userStore = store.readCompositionStore();
    const exemplar = {
      id: `ex_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      compositionId,
      playbookId,
      title: title.trim(),
      imagePath: resolvedPath,
      note: (note || '').trim() || undefined,
      createdAt: new Date().toISOString(),
      sourceRunId: runId,
      seed,
      rows,
    };
    userStore.exemplars.unshift(exemplar);
    store.writeCompositionStore(userStore);
    return okJson('ok', { exemplar, userStore });
  },
);

registerAppTool(
  'app_delete_exemplar',
  'Remove an exemplar entry from a composition playbook (does not delete the source image file).',
  {
    id: z.string().min(1),
  },
  async ({ id }) => {
    const userStore = store.readCompositionStore();
    userStore.exemplars = userStore.exemplars.filter((e) => e.id !== id);
    store.writeCompositionStore(userStore);
    return okJson('ok', { userStore });
  },
);

registerAppTool(
  'app_toggle_atlas_star',
  'Star or unstar a local atlas diagram.',
  {
    relPath: z.string().min(1),
  },
  async ({ relPath }) => {
    const normRel = relPath.replace(/\\/g, '/');
    const userStore = store.readCompositionStore();
    const idx = userStore.starredAtlas.indexOf(normRel);
    if (idx >= 0) userStore.starredAtlas.splice(idx, 1);
    else userStore.starredAtlas.unshift(normRel);
    store.writeCompositionStore(userStore);
    return okJson('ok', { userStore, starred: idx < 0 });
  },
);

registerAppTool(
  'app_save_custom_playbook',
  'Create or update a user-defined custom composition playbook under a curated composition.',
  {
    id: z.string().optional(),
    compositionId: z.string().min(1),
    title: z.string().min(1),
    tags: z.array(z.string()).default([]),
    ratios: z.array(z.string()).default(['2:3']),
    shotType: z.string().default(''),
    cameraHint: z.string().default(''),
    placement: z.string().default(''),
    pitfall: z.string().default(''),
    promptGuide: z.string().min(1),
  },
  async (args) => {
    if (!CURATED_COMPOSITIONS.some((c) => c.id === args.compositionId)) {
      return errResult(`未知构图 ID: ${args.compositionId}`);
    }
    const cleanTitle = args.title.trim();
    const cleanGuide = args.promptGuide.trim();
    if (!cleanTitle || !cleanGuide) {
      return errResult('玩法名称与构图指令不能为空');
    }
    const cleanRatios = args.ratios.map((s) => s.trim()).filter(Boolean);
    const cleanTags = args.tags.map((s) => s.trim()).filter(Boolean);
    const now = new Date().toISOString();

    const userStore = store.readCompositionStore();
    let playbook: CustomCompositionPlaybook;
    const existingIdx = args.id
      ? userStore.customPlaybooks.findIndex((p) => p.id === args.id)
      : -1;

    if (existingIdx >= 0) {
      const prev = userStore.customPlaybooks[existingIdx];
      playbook = {
        ...prev,
        compositionId: args.compositionId,
        title: cleanTitle,
        tags: cleanTags,
        ratios: cleanRatios.length > 0 ? cleanRatios : ['2:3'],
        shotType: args.shotType.trim(),
        cameraHint: args.cameraHint.trim(),
        placement: args.placement.trim(),
        pitfall: args.pitfall.trim(),
        promptGuide: cleanGuide,
        isCustom: true,
        updatedAt: now,
      };
      userStore.customPlaybooks[existingIdx] = playbook;
    } else {
      playbook = {
        id: `cpb_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        compositionId: args.compositionId,
        title: cleanTitle,
        tags: cleanTags,
        ratios: cleanRatios.length > 0 ? cleanRatios : ['2:3'],
        shotType: args.shotType.trim(),
        cameraHint: args.cameraHint.trim(),
        placement: args.placement.trim(),
        pitfall: args.pitfall.trim(),
        promptGuide: cleanGuide,
        isCustom: true,
        createdAt: now,
        updatedAt: now,
      };
      userStore.customPlaybooks.push(playbook);
    }

    store.writeCompositionStore(userStore);
    return okJson('ok', {
      playbook,
      compositions: mergeCompositionsWithCustom(userStore.customPlaybooks),
      userStore,
    });
  },
);

registerAppTool(
  'app_delete_custom_playbook',
  'Delete a user-defined custom composition playbook by ID.',
  {
    id: z.string().min(1),
  },
  async ({ id }) => {
    const userStore = store.readCompositionStore();
    const before = userStore.customPlaybooks.length;
    userStore.customPlaybooks = userStore.customPlaybooks.filter((p) => p.id !== id);
    if (userStore.customPlaybooks.length === before) {
      return errResult('找不到指定的自定义玩法');
    }
    store.writeCompositionStore(userStore);
    return okJson('ok', {
      deleted: true,
      compositions: mergeCompositionsWithCustom(userStore.customPlaybooks),
      userStore,
    });
  },
);

registerAppTool(
  'app_get_run_pipeline',
  'Return ordered workflow node execution progress, live ComfyUI queue/history selector options, and per-node output images.',
  {
    runId: z.string().optional(),
    promptId: z.string().optional(),
    selectedKey: z.string().optional(),
    preferLive: z.boolean().optional(),
  },
  async ({ runId, promptId, selectedKey, preferLive }) => {
    let reqRunId = runId || '';
    let reqPromptId = promptId || '';
    let forceIdle = false;
    if (selectedKey && !preferLive) {
      if (selectedKey === 'idle') forceIdle = true;
      else if (selectedKey.startsWith('run:')) reqRunId = selectedKey.slice(4);
      else if (selectedKey.startsWith('prompt:')) reqPromptId = selectedKey.slice(7);
    }

    const [queueDetails, historyList] = await Promise.all([
      comfy.getQueueDetails(store.state.comfyUrl).catch(() => []),
      comfy.getRecentHistory(store.state.comfyUrl, 15).catch(() => []),
    ]);
    if (!noComfyWs && (queueDetails.length > 0 || historyList.length > 0)) {
      tracker.ensureConnected(store.state.comfyUrl);
    }

    const activeRunFirst = [...store.state.runs]
      .reverse()
      .find((r) => r.status === 'running' || r.status === 'queued') || null;
    let liveKey: string | null = null;
    if (queueDetails.length > 0) {
      const q0 = queueDetails[0];
      const hitRun = store.state.runs.find((r) => r.promptId === q0.promptId) || null;
      liveKey = hitRun ? `run:${hitRun.id}` : `prompt:${q0.promptId}`;
    } else if (activeRunFirst) {
      liveKey = `run:${activeRunFirst.id}`;
    }

    if (preferLive && liveKey) {
      forceIdle = false;
      reqRunId = liveKey.startsWith('run:') ? liveKey.slice(4) : '';
      reqPromptId = liveKey.startsWith('prompt:') ? liveKey.slice(7) : '';
    }

    const runPromptIds = new Set(store.state.runs.map((r) => r.promptId));
    const queuePromptIds = new Set(queueDetails.map((q) => q.promptId));
    const flowOptions: Array<{
      value: string;
      label: string;
      meta: string;
      kind: 'queue' | 'run' | 'history' | 'idle';
      status: string;
    }> = [];

    for (const q of queueDetails) {
      if (runPromptIds.has(q.promptId)) continue;
      flowOptions.push({
        value: `prompt:${q.promptId}`,
        label: `${q.state === 'running' ? '▸ 运行中' : '▫ 排队中'} · ComfyUI #${q.number}`,
        meta: q.state === 'running' ? '外部运行中' : '外部排队',
        kind: 'queue',
        status: q.state === 'running' ? 'running' : 'queued',
      });
    }

    for (const r of [...store.state.runs].reverse()) {
      flowOptions.push({
        value: `run:${r.id}`,
        label: `#${String(r.index).padStart(2, '0')} · ${r.presetName}`,
        meta: r.status,
        kind: 'run',
        status: r.status,
      });
    }

    for (const h of historyList) {
      if (queuePromptIds.has(h.promptId) || runPromptIds.has(h.promptId)) continue;
      flowOptions.push({
        value: `prompt:${h.promptId}`,
        label: `历史 · ${h.title}`,
        meta: `${h.images.length} 图`,
        kind: 'history',
        status: h.status === 'error' ? 'error' : 'completed',
      });
    }

    if (store.state.activeWorkflow.rawApi) {
      flowOptions.push({
        value: 'idle',
        label: `待命工作流 · ${store.state.activeWorkflow.title || '未命名'}`,
        meta: '拓扑预览',
        kind: 'idle',
        status: 'idle',
      });
    }

    let resolvedKey = 'idle';
    let run: RunRecord | null = null;
    let extPromptId: string | null = null;

    if (forceIdle) {
      resolvedKey = 'idle';
    } else if (reqRunId) {
      const hit = store.state.runs.find((r) => r.id === reqRunId) || null;
      if (hit) {
        run = hit;
        resolvedKey = `run:${hit.id}`;
      }
    } else if (reqPromptId) {
      const hitRun = store.state.runs.find((r) => r.promptId === reqPromptId) || null;
      if (hitRun) {
        run = hitRun;
        resolvedKey = `run:${hitRun.id}`;
      } else {
        extPromptId = reqPromptId;
        resolvedKey = `prompt:${reqPromptId}`;
      }
    }

    if (!forceIdle && !run && !extPromptId) {
      const activeRun = [...store.state.runs]
        .reverse()
        .find((r) => r.status === 'running' || r.status === 'queued');
      if (queueDetails.length > 0) {
        const q0 = queueDetails[0];
        const hitRun = store.state.runs.find((r) => r.promptId === q0.promptId) || null;
        if (hitRun) {
          run = hitRun;
          resolvedKey = `run:${hitRun.id}`;
        } else {
          extPromptId = q0.promptId;
          resolvedKey = `prompt:${q0.promptId}`;
        }
      } else if (activeRun) {
        run = activeRun;
        resolvedKey = `run:${activeRun.id}`;
      } else if (store.state.runs.length > 0) {
        run = store.state.runs[store.state.runs.length - 1];
        resolvedKey = `run:${run.id}`;
      } else if (historyList.length > 0) {
        extPromptId = historyList[0].promptId;
        resolvedKey = `prompt:${historyList[0].promptId}`;
      } else {
        resolvedKey = 'idle';
      }
    }

    let extraOutputs: Record<string, any[]> | undefined;
    let sourceKind: 'run' | 'queue' | 'history' | 'idle' = 'idle';
    let externalStatus: 'idle' | 'queued' | 'running' | 'completed' | 'error' = 'idle';
    let externalTitle: string | undefined;
    let externalGraph: Record<string, any> | null = null;

    if (run) {
      sourceKind = 'run';
      if (run.status === 'queued' || run.status === 'running') {
        if (!noComfyWs) tracker.ensureConnected(store.state.comfyUrl);
        try {
          run = await pollSingleRun(run.id);
        } catch {
          // Keep live WS state if poll fails temporarily
        }
      } else if (
        run.status === 'completed' &&
        (!run.nodeOutputs || Object.keys(run.nodeOutputs).length === 0 || !run.graphNodes || run.graphNodes.length === 0)
      ) {
        try {
          const hist = await comfy.getHistoryItem(store.state.comfyUrl, run.promptId);
          if (hist) {
            const histOutputs = extractHistoryNodeOutputs(hist);
            if (Object.keys(histOutputs).length > 0) {
              run.nodeOutputs = mergeNodeOutputs(run.nodeOutputs, histOutputs);
              extraOutputs = histOutputs;
            }
            if ((!run.graphNodes || run.graphNodes.length === 0) && Array.isArray(hist?.prompt) && hist.prompt[2]) {
              run.graphNodes = extractOrderedNodes(hist.prompt[2]);
            }
            store.save();
          }
        } catch {
          // Offline or pruned history; gracefully keep existing run data
        }
      }
    } else if (extPromptId) {
      const qHit = queueDetails.find((q) => q.promptId === extPromptId);
      if (qHit) {
        sourceKind = 'queue';
        externalStatus = qHit.state === 'running' ? 'running' : 'queued';
        externalTitle = `ComfyUI 任务 #${qHit.number}`;
        externalGraph = qHit.prompt;
      } else {
        sourceKind = 'history';
        try {
          const hist = await comfy.getHistoryItem(store.state.comfyUrl, extPromptId);
          if (hist) {
            externalStatus = hist?.status?.status_str === 'error' ? 'error' : 'completed';
            externalGraph = Array.isArray(hist?.prompt) ? hist.prompt[2] : null;
            extraOutputs = extractHistoryNodeOutputs(hist);
            const firstImg = Object.values(extraOutputs).flat()[0] as any;
            externalTitle = firstImg?.filename ? `历史 · ${firstImg.filename}` : `历史 · ${extPromptId.slice(0, 8)}`;
          } else {
            const hSum = historyList.find((h) => h.promptId === extPromptId);
            externalStatus = hSum?.status === 'error' ? 'error' : 'completed';
            externalGraph = hSum?.prompt || null;
            externalTitle = hSum ? `历史 · ${hSum.title}` : `历史 · ${extPromptId.slice(0, 8)}`;
          }
        } catch {
          externalStatus = 'completed';
          externalTitle = `历史 · ${extPromptId.slice(0, 8)}`;
        }
      }
    }

    const activePromptId = run?.promptId || extPromptId;
    const pipeline = buildPipelineSnapshot({
      run,
      fallbackGraph: store.state.activeWorkflow.rawApi,
      fallbackTitle: store.state.activeWorkflow.title || '未载入工作流',
      track: activePromptId ? tracker.getTrack(activePromptId) : undefined,
      wsConnected: tracker.isConnected(),
      extraOutputs,
      sourceKind,
      externalPromptId: extPromptId,
      externalStatus,
      externalTitle,
      externalGraph,
    });
    const previs = queryPrevisPipeline({
      workspaceDir: store.state.workspaceDir,
      outputDir: store.state.outputDir,
      previsStore,
      promptId: activePromptId || undefined,
    });
    return okJson('ok', {
      pipeline,
      run: run ? compactRun(run) : null,
      selectedKey: resolvedKey,
      liveKey,
      flowOptions,
      hasLiveQueue: queueDetails.length > 0,
      previs,
    });
  },
);

registerAppTool(
  'app_get_comfy_image',
  'Fetch a specific ComfyUI node output or preview image as a data URI.',
  {
    filename: z.string().min(1),
    subfolder: z.string().default(''),
    type: z.enum(['output', 'temp', 'input']).default('output'),
    maxWidth: z.number().int().min(120).max(1200).optional(),
  },
  async ({ filename, subfolder, type, maxWidth }) => {
    const cleanFile = filename.trim();
    const cleanSub = subfolder.trim();
    if (
      !cleanFile ||
      cleanFile.includes('..') ||
      cleanFile.includes('\\') ||
      cleanFile.includes('/') ||
      cleanSub.includes('..') ||
      cleanSub.includes('\\') ||
      cleanSub.startsWith('/')
    ) {
      return errResult('无效的图片文件名');
    }
    const fetched = await comfy.fetchImageBuffer(store.state.comfyUrl, {
      filename: cleanFile,
      subfolder: cleanSub,
      type,
    });
    if (!fetched) {
      return errResult('无法从 ComfyUI 读取该节点输出图');
    }
    if (maxWidth) {
      const thumb = await thumbCache.getBufferThumb(fetched.buffer, maxWidth);
      if (thumb) {
        return okJson('ok', {
          dataUri: `data:${thumb.mimeType};base64,${thumb.buffer.toString('base64')}`,
          isThumb: true,
        });
      }
    }
    return okJson('ok', {
      dataUri: `data:${fetched.mimeType};base64,${fetched.buffer.toString('base64')}`,
    });
  },
);

registerAppTool(
  'app_get_live_status',
  'Return a compact snapshot of the currently executing or queued ComfyUI workflow for the persistent global status bar.',
  {},
  async () => {
    const queueDetails = await comfy.getQueueDetails(store.state.comfyUrl).catch(() => []);
    const activeRuns = [...store.state.runs]
      .reverse()
      .filter((r) => r.status === 'running' || r.status === 'queued');

    const q0 = queueDetails[0] || null;
    let matchedRun: RunRecord | null = null;
    let recentPendingRun: RunRecord | null = null;

    if (q0) {
      matchedRun = store.state.runs.find((r) => r.promptId === q0.promptId) || null;
    } else if (activeRuns.length > 0) {
      const newest = activeRuns[0];
      const ageMs = Date.now() - Date.parse(newest.createdAt);
      if (Number.isFinite(ageMs) && ageMs >= 0 && ageMs < 5000) {
        recentPendingRun = newest;
        matchedRun = newest;
      }
    }

    if (!q0 && !recentPendingRun) {
      return okJson('ok', {
        active: false,
        status: 'idle',
        liveKey: null,
        promptId: null,
        title: '',
        completedCount: 0,
        totalCount: 0,
        percent: 0,
        activeNodeId: null,
        activeNodeTitle: null,
        activeStep: null,
        activeMaxSteps: null,
        queuedCount: 0,
        wsConnected: tracker.isConnected(),
        hasStaleActiveRuns: activeRuns.length > 0,
      });
    }

    if (!noComfyWs) tracker.ensureConnected(store.state.comfyUrl);
    const promptId = q0 ? q0.promptId : recentPendingRun!.promptId;
    const liveKey = matchedRun ? `run:${matchedRun.id}` : `prompt:${promptId}`;
    const status: 'running' | 'queued' = q0
      ? (q0.state === 'running' ? 'running' : 'queued')
      : (recentPendingRun!.status === 'running' ? 'running' : 'queued');
    const sourceKind: 'run' | 'queue' = matchedRun ? 'run' : 'queue';
    const externalTitle = q0 ? `ComfyUI 任务 #${q0.number}` : undefined;

    const snap = buildPipelineSnapshot({
      run: matchedRun,
      fallbackGraph: null,
      fallbackTitle: externalTitle || '运行中任务',
      track: tracker.getTrack(promptId),
      wsConnected: tracker.isConnected(),
      sourceKind,
      externalPromptId: matchedRun ? null : promptId,
      externalStatus: status,
      externalTitle,
      externalGraph: q0?.prompt || null,
    });

    const activeNode = snap.activeNodeId
      ? snap.nodes.find((n) => n.nodeId === snap.activeNodeId) || null
      : null;
    let percent = 0;
    if (snap.totalCount > 0) {
      const stepFrac =
        snap.activeStep && snap.activeMaxSteps
          ? Math.min(0.99, snap.activeStep / snap.activeMaxSteps)
          : 0;
      percent = Math.min(100, Math.round(((snap.completedCount + stepFrac) / snap.totalCount) * 100));
    }
    const queuedCount = queueDetails.filter((q) => q.state === 'pending').length;
    const elapsedMs = q0?.createTime
      ? Math.max(0, Date.now() - q0.createTime)
      : (matchedRun?.startedAt ? Math.max(0, Date.now() - Date.parse(matchedRun.startedAt)) : null);
    const foreignClient = Boolean(q0?.clientId && q0.clientId !== COMFY_CLIENT_ID);

    return okJson('ok', {
      active: true,
      status,
      sourceKind,
      liveKey,
      promptId,
      title: snap.title,
      completedCount: snap.completedCount,
      totalCount: snap.totalCount,
      percent,
      activeNodeId: snap.activeNodeId,
      activeNodeTitle: activeNode?.title || null,
      activeStep: snap.activeStep ?? null,
      activeMaxSteps: snap.activeMaxSteps ?? null,
      queuedCount,
      wsConnected: snap.wsConnected,
      elapsedMs,
      foreignClient,
      hasStaleActiveRuns: false,
    });
  },
);

registerAppTool(
  'app_pick_directory',
  'Open a native OS directory picker dialog so the user can select a folder path.',
  {
    title: z.string().optional(),
    initialPath: z.string().optional(),
  },
  async ({ title, initialPath }) => {
    try {
      const res = await pickDirectoryNative({ title, initialPath });
      return okJson('ok', res);
    } catch (err: any) {
      return errResult(err?.message || String(err));
    }
  },
);

registerAppTool(
  'app_list_gallery',
  'List all generated images across outputDir and ComfyUI history with date aggregation, filtering, and pagination.',
  {
    date: z.string().optional(),
    search: z.string().optional(),
    page: z.number().int().min(1).optional(),
    pageSize: z.number().int().min(6).max(60).optional(),
  },
  async ({ date, search, page, pageSize }) => {
    const res = await listGallery({
      outputDir: store.state.outputDir,
      comfyUrl: store.state.comfyUrl,
      runs: store.state.runs,
      comfy,
      hiddenPromptIds: new Set(store.state.hiddenGalleryPromptIds || []),
      date,
      search,
      page,
      pageSize,
    });
    return okJson('ok', res);
  },
);

server.registerTool(
  'report_previs_stage',
  {
    title: 'Report Pre-Visualization Stage',
    description:
      'Report a live prompt/3D composition pre-visualization milestone (spec, frustum, draft, gate, submit) so STRATA Studio can stream progress side-by-side with the ComfyUI workflow.',
    inputSchema: {
      sessionId: z.string().min(1),
      title: z.string().optional(),
      stage: z.enum(['spec', 'frustum', 'draft', 'gate', 'submit']),
      status: z.enum(['pending', 'running', 'done', 'warn', 'error']),
      summary: z.string().min(1),
      details: z.array(z.string()).optional(),
      warnings: z.array(z.string()).optional(),
      images: z
        .array(
          z.object({
            label: z.string(),
            pass: z.string(),
            path: z.string(),
          }),
        )
        .optional(),
      promptText: z.string().optional(),
      promptId: z.string().optional(),
      canvasWidth: z.number().int().positive().optional(),
      canvasHeight: z.number().int().positive().optional(),
      compositionSummary: z.string().optional(),
      promptTrack: z.string().optional(),
      workflowName: z.string().optional(),
      palette: z.array(z.string()).optional(),
      metaTags: z.array(z.string()).optional(),
      bboxes: z
        .array(
          z.object({
            label: z.string(),
            name: z.string().optional(),
            bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]),
            caption: z.string().optional(),
          }),
        )
        .optional(),
    },
  },
  async (args) => {
    try {
      const safeImages = args.images
        ?.map((img) => {
          const safe = resolveSafeImagePath(store.state.workspaceDir, store.state.outputDir, img.path);
          return safe ? { ...img, path: safe.replace(/\\/g, '/') } : null;
        })
        .filter((x): x is { label: string; pass: string; path: string } => Boolean(x));
      const session = previsStore.reportStage({
        ...args,
        images: safeImages,
      });
      return okJson(`Reported previs stage ${args.stage} (${args.status}) for ${session.id}`, {
        ok: true,
        session,
      });
    } catch (err: any) {
      return errResult(err?.message || String(err));
    }
  },
);

registerAppTool(
  'app_get_previs_pipeline',
  'Fetch merged live-reported and workspace (.tmp) prompt/3D composition pre-visualization sessions.',
  {
    promptId: z.string().optional(),
    sessionId: z.string().optional(),
    includeLatest: z.boolean().optional(),
  },
  async ({ promptId, sessionId, includeLatest }) => {
    const res = queryPrevisPipeline({
      workspaceDir: store.state.workspaceDir,
      outputDir: store.state.outputDir,
      previsStore,
      promptId,
      sessionId,
      includeLatest,
    });
    return okJson('ok', {
      ...res,
      promptCraftSkill: getPromptCraftStatus(store.state.workspaceDir),
    });
  },
);

registerAppTool(
  'app_get_skill_status',
  'Check whether the optional companion skill prompt-craft is installed (workspace or global skill directories).',
  {},
  async () => {
    return okJson('ok', {
      promptCraftSkill: getPromptCraftStatus(store.state.workspaceDir),
    });
  },
);

registerAppTool(
  'app_install_skill',
  'Download and install (or update) the open-source companion skill prompt-craft from GitHub (git clone/pull with zipball fallback).',
  {
    skillId: z.literal('prompt-craft').optional(),
    scope: z.enum(['global-gemini', 'workspace', 'global-agents']).optional(),
    dryRun: z.boolean().optional(),
  },
  async ({ scope, dryRun }) => {
    try {
      const res = await installPromptCraftSkill({
        workspaceDir: store.state.workspaceDir,
        scope: scope || 'global-gemini',
        dryRun: Boolean(dryRun),
      });
      const verb =
        res.action === 'dry_run'
          ? 'dry-run'
          : res.action === 'updated'
            ? '已更新'
            : '已安装';
      return okJson(`${verb} prompt-craft (${res.method}) -> ${res.targetDir}`, res);
    } catch (err: any) {
      return errResult(err?.message || String(err));
    }
  },
);

registerAppTool(
  'app_check_plugin_update',
  'Check the installed STRATA Studio plugin version and compare against the latest GitHub main branch version/commit.',
  {
    force: z.boolean().optional(),
    skipNetwork: z.boolean().optional(),
  },
  async ({ force, skipNetwork }) => {
    try {
      const res = await checkPluginUpdate({
        pluginRoot: PLUGIN_ROOT,
        runningVersion: RUNNING_VERSION,
        runningBuildId: STARTUP_BUILD_ID,
        force: Boolean(force),
        skipNetwork: Boolean(skipNetwork),
      });
      return okJson('ok', res);
    } catch (err: any) {
      return errResult(err?.message || String(err));
    }
  },
);

registerAppTool(
  'app_update_plugin',
  'Update STRATA Studio from GitHub main branch (git pull --ff-only or zipball fallback), reinstall dependencies if changed, and rebuild dist/.',
  {
    dryRun: z.boolean().optional(),
  },
  async ({ dryRun }) => {
    try {
      const res = await runPluginUpdate({
        pluginRoot: PLUGIN_ROOT,
        runningVersion: RUNNING_VERSION,
        dryRun: Boolean(dryRun),
      });
      const msg =
        res.action === 'dry_run'
          ? `dry-run (${res.method}) -> ${res.newVersion}`
          : `已更新 STRATA Studio (${res.method}): v${res.previousVersion} -> v${res.newVersion}`;
      return okJson(msg, res);
    } catch (err: any) {
      return errResult(err?.message || String(err));
    }
  },
);

registerAppTool(
  'app_read_clipboard',
  'Read plain text from the OS clipboard (used as fallback when MCP App iframe blocks navigator.clipboard.readText).',
  {},
  async () => {
    try {
      const text = await readClipboardTextNative();
      return okJson('ok', { text });
    } catch (err: any) {
      return errResult(err?.message || String(err));
    }
  },
);

registerAppTool(
  'app_delete_gallery_item',
  'Delete a gallery image (sending local files inside outputDir to the OS Recycle Bin) and hide/remove its ComfyUI history record.',
  {
    id: z.string().min(1),
    localPath: z.string().optional(),
    promptId: z.string().optional(),
  },
  async ({ localPath, promptId }) => {
    try {
      let deletedFile = false;
      let recycled = false;
      if (localPath && localPath.trim()) {
        const outRoot = path.resolve(store.state.outputDir);
        const target = path.resolve(localPath.trim());
        const normRoot = process.platform === 'win32' ? outRoot.toLowerCase() : outRoot;
        const normTarget = process.platform === 'win32' ? target.toLowerCase() : target;
        const insideOut = normTarget.startsWith(normRoot + path.sep);
        const ext = path.extname(target).toLowerCase();
        const allowedExt = ext === '.png' || ext === '.jpg' || ext === '.jpeg' || ext === '.webp';
        if (!insideOut || !allowedExt) {
          return errResult('仅允许删除输出目录 (outputDir) 内的图片文件');
        }
        if (fs.existsSync(target) && fs.statSync(target).isFile()) {
          const delRes = await trashOrDeleteFileNative(target);
          deletedFile = delRes.deleted;
          recycled = delRes.recycled;
          for (const r of store.state.runs) {
            if (r.localOutputPath && path.resolve(r.localOutputPath).toLowerCase() === target.toLowerCase()) {
              r.localOutputPath = null;
            }
          }
          store.save();
        }
      }
      if (promptId && promptId.trim()) {
        const pid = promptId.trim();
        await comfy.deleteHistoryItem(store.state.comfyUrl, pid).catch(() => false);
        const cur = store.state.hiddenGalleryPromptIds || [];
        if (!cur.includes(pid)) {
          store.state.hiddenGalleryPromptIds = [pid, ...cur].slice(0, 500);
          store.save();
        }
      }
      return okJson('ok', { deleted: true, deletedFile, recycled });
    } catch (err: any) {
      return errResult(err?.message || String(err));
    }
  },
);

registerAppTool(
  'app_delete_gallery_batch',
  'Batch delete gallery images (atomically validating all local files reside in outputDir and sending them to the Recycle Bin in one pass).',
  {
    items: z
      .array(
        z.object({
          id: z.string().min(1),
          localPath: z.string().optional(),
          promptId: z.string().optional(),
        }),
      )
      .min(1)
      .max(100),
  },
  async ({ items }) => {
    try {
      const outRoot = path.resolve(store.state.outputDir);
      const normRoot = process.platform === 'win32' ? outRoot.toLowerCase() : outRoot;
      const validPaths: string[] = [];
      const promptIds: string[] = [];

      // Validate ALL local paths before deleting anything
      for (const it of items) {
        if (it.localPath && it.localPath.trim()) {
          const target = path.resolve(it.localPath.trim());
          const normTarget = process.platform === 'win32' ? target.toLowerCase() : target;
          const insideOut = normTarget.startsWith(normRoot + path.sep);
          const ext = path.extname(target).toLowerCase();
          const allowedExt = ext === '.png' || ext === '.jpg' || ext === '.jpeg' || ext === '.webp';
          if (!insideOut || !allowedExt) {
            return errResult('仅允许删除输出目录 (outputDir) 内的图片文件');
          }
          if (fs.existsSync(target) && fs.statSync(target).isFile()) {
            validPaths.push(target);
          }
        }
        if (it.promptId && it.promptId.trim()) {
          promptIds.push(it.promptId.trim());
        }
      }

      const { deletedPaths, recycledCount } = await trashOrDeleteFilesBatchNative(validPaths);
      if (deletedPaths.length > 0) {
        const delSet = new Set(deletedPaths.map((p) => (process.platform === 'win32' ? p.toLowerCase() : p)));
        for (const r of store.state.runs) {
          if (r.localOutputPath) {
            const rp = path.resolve(r.localOutputPath);
            const key = process.platform === 'win32' ? rp.toLowerCase() : rp;
            if (delSet.has(key)) r.localOutputPath = null;
          }
        }
      }

      if (promptIds.length > 0) {
        const uniqPids = Array.from(new Set(promptIds));
        await comfy.deleteHistoryItems(store.state.comfyUrl, uniqPids).catch(() => false);
        const cur = store.state.hiddenGalleryPromptIds || [];
        const merged = Array.from(new Set([...uniqPids, ...cur])).slice(0, 500);
        store.state.hiddenGalleryPromptIds = merged;
      }

      store.save();
      return okJson('ok', {
        deletedCount: items.length,
        deletedFileCount: deletedPaths.length,
        recycledCount,
      });
    } catch (err: any) {
      return errResult(err?.message || String(err));
    }
  },
);

registerAppTool(
  'app_list_directories',
  'List subdirectories inside a given server directory path (or drive letters when omitted on Windows) for the remote Web directory browser.',
  {
    path: z.string().optional(),
  },
  async ({ path: targetPath }) => {
    try {
      const listing = listDirectoriesSafe(targetPath);
      return okJson('ok', listing);
    } catch (err: any) {
      return errResult(err?.message || String(err));
    }
  },
);

const webOnly = process.argv.includes('--web-only');
const noWeb = process.argv.includes('--no-web') || process.env.STRATA_NO_WEB === '1';
const webHost = parseArg('--web-host') || process.env.STRATA_WEB_HOST || '127.0.0.1';
const rawWebPort = parseArg('--web-port') ?? process.env.STRATA_WEB_PORT;
const hasExplicitWebPort = rawWebPort !== undefined;
const parsedWebPort = rawWebPort !== undefined ? Number(rawWebPort) : 8788;
const cliWebPort = Number.isFinite(parsedWebPort) && parsedWebPort >= 0 ? parsedWebPort : 8788;

let activeWebServer: StartedWebServer | null = null;

function effectiveWebPort(): number {
  return hasExplicitWebPort ? cliWebPort : (store.state.webPort ?? 8788);
}

function getWebStatus() {
  return {
    running: Boolean(activeWebServer),
    url: activeWebServer?.url || null,
    host: webHost,
    port: activeWebServer?.port ?? effectiveWebPort(),
    configuredPort: store.state.webPort ?? 8788,
    autoStart: store.state.webAutoStart ?? true,
  };
}

async function stopEmbeddedWebServer(): Promise<void> {
  const cur = activeWebServer;
  activeWebServer = null;
  if (!cur) return;
  try {
    (cur.server as any).closeAllConnections?.();
  } catch {
    // Ignore on older Node runtimes
  }
  await new Promise<void>((resolve) => {
    cur.server.close(() => resolve());
    setTimeout(() => resolve(), 1000).unref();
  });
}

async function startEmbeddedWebServer(
  overridePort?: number,
  quietOnBusy = true,
): Promise<StartedWebServer | null> {
  const targetPort = overridePort !== undefined ? overridePort : effectiveWebPort();
  if (activeWebServer && (overridePort === undefined || activeWebServer.port === targetPort)) {
    return activeWebServer;
  }
  if (activeWebServer) {
    await stopEmbeddedWebServer();
  }
  const started = await startWebServer({
    host: webHost,
    port: targetPort,
    pluginRoot: PLUGIN_ROOT,
    version: RUNNING_VERSION,
    appTools: appToolRegistry,
    store,
    comfy,
    thumbCache,
    readAppHtml,
    logToStdout: webOnly,
  });
  if (!started) {
    if (!quietOnBusy) {
      throw new Error(`端口 ${targetPort} 已被占用，请在设置中更换端口`);
    }
    return null;
  }
  activeWebServer = started;
  return started;
}

function openUrlExternal(rawUrl: string): void {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('仅支持打开 http/https 地址');
  }
  const safeUrl = parsed.toString();
  if (process.platform === 'win32') {
    const child = execFile('cmd.exe', ['/c', 'start', '', safeUrl], { windowsHide: true });
    child.unref();
  } else if (process.platform === 'darwin') {
    const child = execFile('open', [safeUrl]);
    child.unref();
  } else {
    const child = execFile('xdg-open', [safeUrl]);
    child.unref();
  }
}

registerAppTool(
  'app_web_control',
  'Inspect, start, stop, or open the embedded STRATA Studio Web server.',
  {
    action: z.enum(['status', 'start', 'stop', 'open']),
    port: z.number().int().min(1024).max(65535).optional(),
    autoStart: z.boolean().optional(),
  },
  async ({ action, port, autoStart }) => {
    try {
      let dirty = false;
      if (port !== undefined && store.state.webPort !== port) {
        store.state.webPort = port;
        dirty = true;
      }
      if (autoStart !== undefined && store.state.webAutoStart !== autoStart) {
        store.state.webAutoStart = autoStart;
        dirty = true;
      }
      if (dirty) store.save();

      if (action === 'start') {
        await startEmbeddedWebServer(port, false);
      } else if (action === 'stop') {
        await stopEmbeddedWebServer();
      } else if (action === 'open') {
        const started = await startEmbeddedWebServer(port, false);
        if (started?.url) openUrlExternal(started.url);
      }
      return okJson('ok', { webStatus: getWebStatus() });
    } catch (err: any) {
      return errResult(err?.message || String(err));
    }
  },
);

registerAppTool(
  'app_restart_server',
  'Restart the STRATA Studio backend service or refresh live connections when host RPC is unavailable.',
  {
    dryRun: z.boolean().optional(),
  },
  async ({ dryRun }) => {
    const lsAddr = process.env.ANTIGRAVITY_LS_ADDRESS || '';
    const lsToken = process.env.ANTIGRAVITY_CSRF_TOKEN || '';
    const hasLsRpc = Boolean(!webOnly && lsAddr && lsToken);
    const mode = webOnly ? 'web-only' : (hasLsRpc ? 'mcp-ls' : 'soft-refresh');

    if (dryRun) {
      return okJson('ok', {
        ok: true,
        dryRun: true,
        mode,
        canHardRestart: webOnly || hasLsRpc,
      });
    }

    if (webOnly) {
      setTimeout(() => {
        tracker.close();
        thumbCache.close();
        const respawn = () => {
          const child = spawn(process.execPath, process.argv.slice(1), {
            detached: true,
            stdio: 'ignore',
            windowsHide: true,
            cwd: process.cwd(),
            env: process.env,
          });
          child.unref();
          process.exit(0);
        };
        const cur = activeWebServer;
        activeWebServer = null;
        if (cur?.server) {
          try {
            (cur.server as any).closeAllConnections?.();
          } catch {
            // Ignore on older Node runtimes
          }
          cur.server.close(() => respawn());
          setTimeout(() => respawn(), 800).unref();
        } else {
          respawn();
        }
      }, 150);
      return okJson('ok', { ok: true, restarting: true, mode: 'web-only' });
    }

    if (hasLsRpc) {
      setTimeout(() => {
        fetch(`http://${lsAddr}/exa.language_server_pb.LanguageServerService/RefreshMcpServers`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-codeium-csrf-token': lsToken,
          },
          body: JSON.stringify({ serverName: 'strata-studio_studio' }),
        }).catch(() => {});
      }, 150);
      return okJson('ok', { ok: true, restarting: true, mode: 'mcp-ls' });
    }

    // Soft-refresh fallback when MCP subprocess does not inherit host LS CSRF token
    tracker.close();
    if (!noComfyWs) {
      tracker.ensureConnected(store.state.comfyUrl);
    }
    const health = await comfy.checkHealth(store.state.comfyUrl);
    const loras = health.online ? await refreshLorasBestEffort() : cachedLoras;
    return okJson('ok', {
      ok: true,
      restarting: false,
      mode: 'soft-refresh',
      snapshot: {
        ...compactSnapshot(true),
        health,
        loras,
        webStatus: getWebStatus(),
      },
    });
  },
);

if (webOnly) {
  const started = await startEmbeddedWebServer(cliWebPort, false);
  const shutdown = () => {
    tracker.close();
    thumbCache.close();
    if (started?.server) {
      (started.server as any).closeAllConnections?.();
      started.server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 1500).unref();
    } else {
      process.exit(0);
    }
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
} else {
  const cleanupMcp = () => {
    tracker.close();
    thumbCache.close();
  };
  process.stdin.once('end', cleanupMcp);
  process.once('SIGINT', cleanupMcp);
  process.once('SIGTERM', cleanupMcp);
  process.once('exit', () => thumbCache.close());
  if (!noWeb && (hasExplicitWebPort || (store.state.webAutoStart ?? true))) {
    void startEmbeddedWebServer(undefined, true).catch((err: any) => {
      process.stderr.write(`[strata-studio] web server failed: ${err?.message || err}\n`);
    });
  }
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
