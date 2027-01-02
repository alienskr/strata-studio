import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';
import gsap from 'gsap';
import { renderCompositionSvg } from './composition-svg.js';
import { ImageViewport } from './image-viewport.js';

interface LoraRow {
  id: string;
  w: number;
  on: boolean;
}
interface WorkflowLoraSlotSummary {
  slotId: string;
  strategy: 'hana-strata' | 'lora-manager' | 'rgthree-power' | 'lora-chain';
  title: string;
  label: string;
  nodeId: string | null;
  rowCount: number;
  enabledCount: number;
}
interface Preset {
  n: string;
  rows: LoraRow[];
}
interface PresetLibrary {
  fav: string[];
  recent: string[];
  presets: Preset[];
}
interface ComfyImageRef {
  filename: string;
  subfolder: string;
  type: string;
}
interface PipelineNodeState {
  nodeId: string;
  order: number;
  title: string;
  classType: string;
  stage: 'loader' | 'lora' | 'prompt' | 'sampler' | 'decode' | 'upscale' | 'output' | 'other';
  status: 'pending' | 'cached' | 'running' | 'done' | 'error';
  step?: number;
  maxSteps?: number;
  images: ComfyImageRef[];
  hasLivePreview: boolean;
  error?: string | null;
}
interface FlowOption {
  value: string;
  label: string;
  meta: string;
  kind: 'queue' | 'run' | 'history' | 'idle';
  status: string;
}
interface GlobalLiveStatus {
  active: boolean;
  status: 'idle' | 'queued' | 'running';
  sourceKind?: 'run' | 'queue';
  liveKey: string | null;
  promptId?: string | null;
  title: string;
  completedCount: number;
  totalCount: number;
  percent: number;
  activeNodeId: string | null;
  activeNodeTitle: string | null;
  activeStep: number | null;
  activeMaxSteps: number | null;
  queuedCount: number;
  wsConnected: boolean;
  elapsedMs?: number | null;
  foreignClient?: boolean;
  hasStaleActiveRuns?: boolean;
}
interface RunPipelineSnapshot {
  runId: string | null;
  promptId: string | null;
  sourceKind?: 'run' | 'queue' | 'history' | 'idle';
  title: string;
  status: 'idle' | 'queued' | 'running' | 'completed' | 'error' | 'interrupted';
  wsConnected: boolean;
  completedCount: number;
  totalCount: number;
  activeNodeId: string | null;
  activeStep?: number;
  activeMaxSteps?: number;
  livePreviewDataUri: string | null;
  nodes: PipelineNodeState[];
  updatedAt: string;
}
interface PrevisImageRef {
  label: string;
  pass: string;
  path: string;
}
interface PrevisBboxItem {
  label: string;
  name?: string;
  bbox: [number, number, number, number];
  caption?: string;
}
interface PrevisStage {
  id: 'spec' | 'frustum' | 'draft' | 'gate' | 'submit';
  order: number;
  title: string;
  status: 'pending' | 'running' | 'done' | 'warn' | 'error';
  summary: string;
  details?: string[];
  warnings?: string[];
  images?: PrevisImageRef[];
  updatedAt?: string;
}
interface PrevisSessionSummary {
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
interface PrevisSessionDetail extends PrevisSessionSummary {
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
interface PromptCraftSkillStatus {
  id: 'prompt-craft';
  installed: boolean;
  scope: 'global-gemini' | 'workspace' | 'global-agents' | 'global-claude' | null;
  installedPath: string | null;
  version: string | null;
  hasGit: boolean;
  repoUrl: string;
  defaultTargets: {
    globalGemini: string;
    workspace: string;
    globalAgents: string;
  };
}
const PROMPT_CRAFT_REPO_URL = 'https://github.com/Luxvanyu/prompt-craft';
const STRATA_REPO_URL = 'https://github.com/alienskr/strata-studio';
const APP_VERSION = String((window as any).__STRATA_VERSION__ || '0.7.0');

interface PluginUpdateCheckResult {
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

interface PrevisQueryResult {
  matchedToRun: boolean;
  hasLivePrevis: boolean;
  totalSessions: number;
  sessions: PrevisSessionSummary[];
  activeSession: PrevisSessionDetail | null;
  promptCraftSkill?: PromptCraftSkillStatus;
}
interface RunRecord {
  id: string;
  index: number;
  createdAt: string;
  promptId: string;
  status: 'queued' | 'running' | 'completed' | 'error' | 'interrupted';
  isBaseline?: boolean;
  workflowTitle: string;
  presetName: string;
  rows: LoraRow[];
  loraMode?: 'merged' | 'slot';
  activeLoraSlotId?: string | null;
  slotRows?: Record<string, LoraRow[]>;
  diffSummary: string[];
  seed: number;
  promptSnippet: string;
  fullPrompt: string;
  negativePrompt?: string;
  durationMs?: number;
  hasImage: boolean;
  localOutputPath?: string | null;
  comfyImage?: ComfyImageRef | null;
  error?: string | null;
  sweepGroup?: string | null;
  sweepValue?: number | null;
  skippedSecondPass?: boolean;
  outputNodeCount?: number;
}

interface CompositionPlaybook {
  id: string;
  title: string;
  tags: string[];
  ratios: string[];
  shotType: string;
  cameraHint: string;
  placement: string;
  pitfall: string;
  promptGuide: string;
  isCustom?: boolean;
  createdAt?: string;
  updatedAt?: string;
}
interface CuratedComposition {
  id: string;
  code: string;
  group: string;
  groupLabel: string;
  name: string;
  en: string;
  summary: string;
  svgKey: string;
  atlasRelPath: string;
  playbooks: CompositionPlaybook[];
}
interface CompositionExemplar {
  id: string;
  compositionId: string;
  playbookId: string;
  title: string;
  imagePath: string;
  note?: string;
  createdAt: string;
  sourceRunId?: string;
  seed?: number;
  rows?: LoraRow[];
}
interface AtlasItem {
  relPath: string;
  categoryId: string;
  name: string;
  code: string;
}
interface AtlasCategory {
  id: string;
  label: string;
  count: number;
}

interface DropdownOption {
  value: string;
  label: string;
  meta?: string;
  deletable?: boolean;
}
interface SourceHistoryItem {
  promptId: string;
  status: string;
  title: string;
  imageCount: number;
  hasGraph: boolean;
  loraCount: number;
  seed: number;
  loraNodeLabel?: string;
  presetName?: string;
  hasSecondPass?: boolean;
  secondPassSummary?: string;
  rows?: LoraRow[];
  promptSnippet?: string;
}
interface AttachedEntry {
  kind: 'wf' | 'preset' | 'source' | 'run' | 'playbook' | 'preview';
  key: string;
  label: string;
  description: string;
  text: string;
}
interface GalleryItem {
  id: string;
  source: 'local' | 'history';
  title: string;
  filename: string;
  date: string;
  timeText: string;
  mtimeMs: number;
  localPath: string | null;
  promptId: string | null;
  runId?: string | null;
  comfyImage: ComfyImageRef | null;
  imageCount: number;
  hasGraph: boolean;
  loraCount: number;
  seed: number;
  hasSecondPass: boolean;
  skippedSecondPass?: boolean;
  presetName: string;
}

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const roundW = (v: number) => Math.round(Math.max(-2, Math.min(2, Number.isFinite(v) ? v : 0)) * 20) / 20;
const weightPct = (w: number) => `${Math.max(0, Math.min(100, ((w + 2) / 4) * 100)).toFixed(2)}%`;
const norm = (s: string) => s.replace(/\\/g, '/');
const displayName = (id: string) => {
  const clean = norm(id);
  const file = clean.includes('/') ? clean.slice(clean.lastIndexOf('/') + 1) : clean;
  return file.replace(/\.[^/.]+$/, '');
};
const folderOf = (id: string) => {
  const clean = norm(id);
  return clean.includes('/') ? clean.slice(0, clean.lastIndexOf('/')) : '根目录';
};
const pad2 = (n: number) => String(n).padStart(2, '0');
const esc = (s: string) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

// === Custom Animated Endfield Dropdown ===
const openDropdowns = new Set<EfDropdown>();

class EfDropdown {
  public readonly host: HTMLElement;
  private trigger: HTMLButtonElement;
  private labelEl: HTMLSpanElement;
  private menuEl: HTMLUListElement;
  private options: DropdownOption[] = [];
  private value = '';
  private activeIdx = -1;
  private isOpen = false;
  private closeTimer: number | null = null;
  private confirmDelValue: string | null = null;
  private confirmDelTimer: number | null = null;
  private onChange?: (val: string) => void;
  private onDelete?: (val: string) => Promise<void> | void;

  constructor(
    host: HTMLElement,
    onChange?: (val: string) => void,
    onDelete?: (val: string) => Promise<void> | void,
  ) {
    this.host = host;
    this.onChange = onChange;
    this.onDelete = onDelete;
    this.host.innerHTML = `
      <button class="ef-dd-trigger" type="button" aria-haspopup="listbox" aria-expanded="false">
        <span class="ef-dd-label">—</span>
        <span class="ef-dd-caret" aria-hidden="true">▾</span>
      </button>
      <ul class="ef-dd-menu hidden" role="listbox"></ul>
    `;
    this.trigger = this.host.querySelector('.ef-dd-trigger')!;
    this.labelEl = this.host.querySelector('.ef-dd-label')!;
    this.menuEl = this.host.querySelector('.ef-dd-menu')!;

    this.trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.isOpen) this.close();
      else this.open();
    });

    this.trigger.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (!this.isOpen) this.open();
        else if (e.key === 'ArrowDown') this.moveActive(1);
        else if (this.activeIdx >= 0) this.selectIndex(this.activeIdx);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (!this.isOpen) this.open();
        else this.moveActive(-1);
      } else if (e.key === 'Escape' && this.isOpen) {
        e.preventDefault();
        e.stopPropagation();
        this.close();
      }
    });

    this.menuEl.addEventListener('click', async (e) => {
      const delBtn = (e.target as HTMLElement).closest('button[data-dd-del]') as HTMLButtonElement | null;
      if (delBtn) {
        e.stopPropagation();
        e.preventDefault();
        const val = delBtn.dataset.ddDel ?? '';
        if (this.confirmDelValue !== val) {
          this.resetDeleteConfirm();
          this.confirmDelValue = val;
          delBtn.classList.add('is-confirming');
          delBtn.textContent = '确认删除';
          delBtn.title = '再次点击确认删除';
          this.confirmDelTimer = window.setTimeout(() => this.resetDeleteConfirm(), 3500);
          return;
        }
        if (this.confirmDelTimer) {
          clearTimeout(this.confirmDelTimer);
          this.confirmDelTimer = null;
        }
        this.confirmDelValue = null;
        delBtn.disabled = true;
        delBtn.textContent = '删除中…';
        try {
          await this.onDelete?.(val);
        } catch {
          delBtn.disabled = false;
          delBtn.classList.remove('is-confirming');
          delBtn.textContent = '删除';
          delBtn.title = '删除此预设';
        }
        return;
      }
      const opt = (e.target as HTMLElement).closest('.ef-dd-option') as HTMLElement | null;
      if (!opt) return;
      e.stopPropagation();
      this.selectIndex(Number(opt.dataset.idx));
    });

    this.menuEl.addEventListener('mousemove', (e) => {
      const opt = (e.target as HTMLElement).closest('.ef-dd-option') as HTMLElement | null;
      if (!opt) return;
      const idx = Number(opt.dataset.idx);
      if (idx !== this.activeIdx) this.setActiveIndex(idx);
    });
  }

  public getValue(): string {
    return this.value;
  }

  private resetDeleteConfirm() {
    if (this.confirmDelTimer) {
      clearTimeout(this.confirmDelTimer);
      this.confirmDelTimer = null;
    }
    this.confirmDelValue = null;
    this.menuEl.querySelectorAll('button[data-dd-del].is-confirming').forEach((btn) => {
      btn.classList.remove('is-confirming');
      (btn as HTMLButtonElement).disabled = false;
      btn.textContent = '删除';
      (btn as HTMLButtonElement).title = '删除此预设';
    });
  }

  public setOptions(options: DropdownOption[], nextValue?: string) {
    this.resetDeleteConfirm();
    this.options = options;
    if (nextValue !== undefined) this.value = nextValue;
    else if (!options.some((o) => o.value === this.value)) {
      this.value = options[0]?.value ?? '';
    }
    this.renderLabel();
    if (this.isOpen) this.renderMenu(false);
  }

  public setValue(val: string) {
    this.value = val;
    this.renderLabel();
    if (this.isOpen) this.renderMenu(false);
  }

  public setDisabled(disabled: boolean) {
    this.trigger.disabled = disabled;
    if (disabled && this.isOpen) this.close(true);
  }

  private renderLabel() {
    const cur = this.options.find((o) => o.value === this.value);
    this.labelEl.textContent = cur ? cur.label : (this.options[0]?.label || '—');
    this.trigger.title = this.labelEl.textContent;
  }

  private renderMenu(stagger: boolean) {
    if (this.options.length === 0) {
      this.menuEl.innerHTML = `<li class="ef-dd-empty">暂无可选项</li>`;
      return;
    }
    this.menuEl.innerHTML = this.options
      .map((o, i) => {
        const sel = o.value === this.value;
        const act = i === this.activeIdx;
        const meta = o.meta ? `<span class="ef-dd-option-meta">${esc(o.meta)}</span>` : '';
        const isConfirming = Boolean(o.deletable && this.confirmDelValue === o.value);
        const delBtn = o.deletable
          ? `<button class="ef-btn danger ef-dd-del${isConfirming ? ' is-confirming' : ''}" type="button" data-dd-del="${esc(o.value)}" title="${isConfirming ? '再次点击确认删除' : '删除此预设'}">${isConfirming ? '确认删除' : '删除'}</button>`
          : '';
        return `<li class="ef-dd-option${sel ? ' is-selected' : ''}${act ? ' is-active' : ''}" role="option" aria-selected="${sel}" data-idx="${i}">
          <span class="ef-dd-option-text" title="${esc(o.label)}">${esc(o.label)}</span>
          ${meta}
          ${delBtn}
        </li>`;
      })
      .join('');
    if (stagger && !reducedMotion()) {
      const items = Array.from(this.menuEl.querySelectorAll('.ef-dd-option')).slice(0, 8);
      gsap.fromTo(
        items,
        { opacity: 0.35, x: -4 },
        { opacity: 1, x: 0, duration: 0.16, stagger: 0.02, ease: 'power2.out', clearProps: 'transform,opacity' },
      );
    }
  }

  private setActiveIndex(idx: number) {
    this.activeIdx = idx;
    this.menuEl.querySelectorAll('.ef-dd-option').forEach((el, i) => {
      el.classList.toggle('is-active', i === idx);
    });
  }

  private moveActive(delta: number) {
    if (this.options.length === 0) return;
    let next = this.activeIdx + delta;
    if (next < 0) next = this.options.length - 1;
    if (next >= this.options.length) next = 0;
    this.setActiveIndex(next);
    const el = this.menuEl.querySelector(`.ef-dd-option[data-idx="${next}"]`) as HTMLElement | null;
    el?.scrollIntoView({ block: 'nearest' });
  }

  private selectIndex(idx: number) {
    const opt = this.options[idx];
    if (!opt) return;
    const changed = opt.value !== this.value;
    this.value = opt.value;
    this.renderLabel();
    this.close();
    if (changed && this.onChange) this.onChange(opt.value);
  }

  public open() {
    if (this.trigger.disabled) return;
    // Close any other open dropdowns
    openDropdowns.forEach((dd) => {
      if (dd !== this) dd.close();
    });
    if (this.closeTimer) {
      clearTimeout(this.closeTimer);
      this.closeTimer = null;
    }
    this.isOpen = true;
    openDropdowns.add(this);
    this.host.classList.add('is-open');
    this.trigger.setAttribute('aria-expanded', 'true');
    this.activeIdx = Math.max(0, this.options.findIndex((o) => o.value === this.value));
    this.menuEl.classList.remove('hidden', 'is-closing');
    this.renderMenu(true);
    if (!reducedMotion()) {
      void this.menuEl.offsetWidth;
      this.menuEl.classList.add('is-opening');
    }
  }

  public close(immediate = false) {
    this.resetDeleteConfirm();
    if (!this.isOpen && this.menuEl.classList.contains('hidden')) return;
    this.isOpen = false;
    openDropdowns.delete(this);
    this.host.classList.remove('is-open');
    this.trigger.setAttribute('aria-expanded', 'false');
    this.menuEl.classList.remove('is-opening');
    if (this.closeTimer) {
      clearTimeout(this.closeTimer);
      this.closeTimer = null;
    }
    if (immediate || reducedMotion()) {
      this.menuEl.classList.remove('is-closing');
      this.menuEl.classList.add('hidden');
      return;
    }
    this.menuEl.classList.add('is-closing');
    this.closeTimer = window.setTimeout(() => {
      this.closeTimer = null;
      if (!this.isOpen) {
        this.menuEl.classList.remove('is-closing');
        this.menuEl.classList.add('hidden');
      }
    }, 150);
  }
}

document.addEventListener('click', (e) => {
  const target = e.target as Node;
  openDropdowns.forEach((dd) => {
    if (!dd.host.contains(target)) dd.close();
  });
});

// === State ===
const state = {
  comfyUrl: 'http://127.0.0.1:8188',
  workspaceDir: '',
  outputDir: '',
  webStatus: {
    running: false,
    url: null as string | null,
    host: '127.0.0.1',
    port: 8788,
    configuredPort: 8788,
    autoStart: true,
  },
  online: false,
  deviceName: '',
  activeWorkflow: {
    source: 'none',
    title: '未载入工作流',
    path: '' as string | null,
    promptId: '' as string | null,
    hasApi: false,
    loraStrategy: 'none',
    loraNodeLabel: '未载入工作流',
    loraSlots: [] as WorkflowLoraSlotSummary[],
    canMergeSlots: false,
    hasNegativePromptNode: false,
    hasSecondPass: false,
    secondPassSummary: '',
  },
  draft: {
    presetName: '未命名配置',
    rows: [] as LoraRow[],
    loraMode: 'slot' as 'merged' | 'slot',
    activeLoraSlotId: null as string | null,
    slotRows: {} as Record<string, LoraRow[]>,
    prompt: '',
    negativePrompt: '',
    seed: 1234567890,
    lockSeed: true,
    skipSecondPass: true,
    sweepTargetId: '',
    sweepWeights: '0.3, 0.5, 0.7, 0.9',
  },
  presets: { fav: [], recent: [], presets: [] } as PresetLibrary,
  selectedPresetIdx: -1,
  loras: [] as string[],
  workflows: [] as Array<{ path: string; relPath: string; category: string; name: string; format: string }>,
  sourceHistory: [] as SourceHistoryItem[],
  runs: [] as RunRecord[],
  dirty: false,
  libFolder: 'ALL',
  libSearch: '',
  libFavOnly: false,
  themeOverride: '' as '' | 'light' | 'dark',
  splitLora: null as number | null,
  splitComp: null as number | null,
  splitRuns: null as number | null,
  splitFlow: null as number | null,
  runsCols: 4,
  galleryCols: 4,
  compareCollapsed: false,
  galleryCollapsed: false,
  galleryDate: 'ALL',
  gallerySearch: '',
  galleryPage: 1,
  galleryTotalAll: 0,
  galleryTotalFiltered: 0,
  galleryTotalPages: 1,
  galleryDates: [] as Array<{ date: string; count: number }>,
  galleryItems: [] as GalleryItem[],
  galleryLoading: false,
  mode: 'lora' as 'lora' | 'flow' | 'comp',
  flowRunId: '',
  flowSelectedKey: '',
  flowLiveKey: '',
  flowOptions: [] as FlowOption[],
  hasLiveQueue: false,
  liveStatus: {
    active: false,
    status: 'idle',
    liveKey: null,
    title: '',
    completedCount: 0,
    totalCount: 0,
    percent: 0,
    activeNodeId: null,
    activeNodeTitle: null,
    activeStep: null,
    activeMaxSteps: null,
    queuedCount: 0,
    wsConnected: false,
  } as GlobalLiveStatus,
  flowFilter: 'key' as 'key' | 'images' | 'all',
  flowPipeline: null as RunPipelineSnapshot | null,
  previsData: null as PrevisQueryResult | null,
  previsUserOverride: null as 'open' | 'closed' | null,
  previsSelectedId: '',
  promptCraftSkill: null as PromptCraftSkillStatus | null,
  skillInstallScope: 'global-gemini' as 'global-gemini' | 'workspace',
  skillInstalling: false,
  version: APP_VERSION,
  diskVersion: APP_VERSION,
  pluginUpdate: null as PluginUpdateCheckResult | null,
  pluginCheckingUpdate: false,
  pluginUpdating: false,
  compSubTab: 'curated' as 'curated' | 'atlas',
  compLoaded: false,
  compositions: [] as CuratedComposition[],
  atlasCategories: [] as AtlasCategory[],
  atlasItems: [] as AtlasItem[],
  atlasRoot: '',
  exemplars: [] as CompositionExemplar[],
  starredAtlas: [] as string[],
  selectedCompId: 'rule-of-thirds',
  selectedPlaybookId: 'thirds-gaze',
  compSearch: '',
  compTag: 'ALL',
  compRatio: 'ALL',
  atlasCat: 'ALL',
  atlasSearch: '',
  atlasStarOnly: false,
  atlasPage: 1,
};

interface ComfyMetadataReport {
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
  rows: LoraRow[];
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

const CARD_THUMB_W = 480;
const imageCache = new Map<string, string | null>();
const coverCache = new Map<string, string | null>();
const atlasImageCache = new Map<string, string | null>();
const comfyImgCache = new Map<string, string | null>();
const cardThumbCache = new Map<string, string>();
const metaReportCache = new Map<string, ComfyMetadataReport>();
const MAX_CARD_THUMBS = 240;

function setCardThumbCached(key: string, uri: string) {
  if (cardThumbCache.has(key)) cardThumbCache.delete(key);
  cardThumbCache.set(key, uri);
  if (cardThumbCache.size > MAX_CARD_THUMBS) {
    const oldest = cardThumbCache.keys().next().value;
    if (oldest !== undefined) cardThumbCache.delete(oldest);
  }
}

let activeSplitDrags = 0;
const pendingThumbPaints: Array<() => void> = [];
const deferredGalleryCards = new Set<HTMLElement>();
let deferredGlobalPoll = false;
const runThumbPending = new Set<string>();
let runThumbFetchInFlight = 0;
const runThumbFetchQueue: Array<() => Promise<void>> = [];

const isSplitDragging = () => activeSplitDrags > 0;

function scheduleThumbPaint(fn: () => void) {
  if (isSplitDragging()) {
    pendingThumbPaints.push(fn);
    return;
  }
  fn();
}

function beginSplitDrag() {
  activeSplitDrags++;
}

function endSplitDrag() {
  if (activeSplitDrags > 0) activeSplitDrags--;
  if (activeSplitDrags > 0) return;

  if (pendingThumbPaints.length > 0) {
    const paints = pendingThumbPaints.splice(0);
    for (const fn of paints) fn();
  }
  if (deferredGalleryCards.size > 0) {
    const cards = Array.from(deferredGalleryCards);
    deferredGalleryCards.clear();
    for (const card of cards) {
      if (!card.isConnected) continue;
      const thumb = card.querySelector('.run-thumb[data-gal-thumb]') as HTMLElement | null;
      if (thumb) loadGalleryThumb(thumb);
    }
  }
  drainRunThumbQueue();
  drainGalleryFetchQueue();
  if (deferredGlobalPoll) {
    deferredGlobalPoll = false;
    void pollGlobalLiveStatus();
  }
}
const knownRunIds = new Set<string>();
let syncTimer: number | null = null;
let pollTimer: number | null = null;
let flowPollTimer: number | null = null;
let globalStatusTimer: number | null = null;
let lastGlobalBarSig = '';
let cmpSyncZoom = true;
let cmpCount: 2 | 3 | 4 = 2;
let vpCmpA!: ImageViewport;
let vpCmpB!: ImageViewport;
let vpCmpC!: ImageViewport;
let vpCmpD!: ImageViewport;
let vpPreview!: ImageViewport;
let toastHoldTimer: number | null = null;
let toastHideTimer: number | null = null;
let removingRow = false;
let nameDialogMode: 'saveas' | 'new' = 'saveas';
let libReplaceIdx: number | null = null;
let exemplarSourceRunId: string | null = null;
let exemplarSourceGalId: string | null = null;
let exemplarUploadDataUri: string | null = null;
let exemplarUploadFileName: string | null = null;
let activeMetaReport: ComfyMetadataReport | null = null;
let activeMetaPreviewUrl: string | null = null;
let hoverMenuTimer: number | null = null;
let hoverMenuCtx: { kind: 'capture' | 'copy'; src: 'run' | 'gal'; id: string; trigger: HTMLElement } | null = null;
let runsConfirmTimer: number | null = null;
let runsConfirmId = '';
let globalDragDepth = 0;
let previewAtlasRelPath: string | null = null;
let previewAttachKey = '';
let previewAttachText = '';
let previewAttachLabel = '';
interface ImageActionSource {
  imagePath?: string;
  comfyImageRef?: ComfyImageRef;
  directDataUri?: string;
  filename: string;
}
let previewSource: ImageActionSource | null = null;

let ddPreset!: EfDropdown;
let ddSweep!: EfDropdown;
let ddCmpA!: EfDropdown;
let ddCmpB!: EfDropdown;
let ddCmpC!: EfDropdown;
let ddCmpD!: EfDropdown;
let ddExComp!: EfDropdown;
let ddExPlay!: EfDropdown;
let ddPbComp!: EfDropdown;
let ddFlowRun!: EfDropdown;
let ddPrevisSession!: EfDropdown;
let ddGalleryDate!: EfDropdown;
let submittingSingleRun = false;
let galleryConfirmTimer: number | null = null;
let galleryConfirmId = '';
let runsBatchMode = false;
const selectedRunIds = new Set<string>();
let lastSelectedRunId = '';
let runsBatchConfirmTimer: number | null = null;
let galleryBatchMode = false;
const selectedGalleryIds = new Set<string>();
let lastSelectedGalleryId = '';
let galleryBatchConfirmTimer: number | null = null;
let prevWfHasSecondPass = false;
let gallerySearchTimer: number | null = null;
let galleryObserver: IntersectionObserver | null = null;
let galleryFetchInFlight = 0;
const galleryFetchQueue: Array<() => Promise<void>> = [];
let editingPlaybookId: string | null = null;
const pbSelectedRatios = new Set<string>(['2:3']);
const pbSelectedTags = new Set<string>();

// === Motion Helpers ===
function flashDone(el: HTMLElement | null) {
  if (!el || reducedMotion()) return;
  el.classList.remove('is-done');
  void el.offsetWidth;
  el.classList.add('is-done');
  window.setTimeout(() => el.classList.remove('is-done'), 620);
}

async function withButtonBusyLock<T>(
  btn: HTMLButtonElement | null | undefined,
  task: () => Promise<T>,
): Promise<T> {
  if (!btn) return task();
  const rect = btn.getBoundingClientRect();
  const prevWidth = btn.style.width;
  const prevMinWidth = btn.style.minWidth;
  const prevMaxWidth = btn.style.maxWidth;
  const prevFlex = btn.style.flex;
  if (rect.width > 0) {
    const px = `${rect.width.toFixed(2)}px`;
    btn.style.width = px;
    btn.style.minWidth = px;
    btn.style.maxWidth = px;
    if (btn.classList.contains('grow')) {
      btn.style.flex = `0 0 ${px}`;
    }
  }
  btn.disabled = true;
  btn.classList.add('is-busy');
  btn.setAttribute('aria-busy', 'true');
  try {
    return await task();
  } finally {
    btn.disabled = false;
    btn.classList.remove('is-busy');
    btn.removeAttribute('aria-busy');
    btn.style.width = prevWidth;
    btn.style.minWidth = prevMinWidth;
    btn.style.maxWidth = prevMaxWidth;
    btn.style.flex = prevFlex;
  }
}

function showToast(msg: string) {
  const el = $('toast') as HTMLElement & { showPopover?: () => void; hidePopover?: () => void };
  if (toastHoldTimer) clearTimeout(toastHoldTimer);
  if (toastHideTimer) clearTimeout(toastHideTimer);
  el.textContent = msg;
  el.classList.remove('is-leaving', 'is-entering');
  if (typeof el.showPopover === 'function') {
    try { el.hidePopover?.(); } catch {}
    try { el.showPopover(); } catch {}
  }
  if (reducedMotion()) {
    el.classList.add('show');
    toastHoldTimer = window.setTimeout(() => {
      el.classList.remove('show');
      if (typeof el.hidePopover === 'function') {
        try { el.hidePopover?.(); } catch {}
      }
    }, 2200);
    return;
  }
  void el.offsetWidth;
  el.classList.add('show', 'is-entering');
  toastHoldTimer = window.setTimeout(() => {
    el.classList.remove('is-entering');
    el.classList.add('is-leaving');
    toastHideTimer = window.setTimeout(() => {
      el.classList.remove('show', 'is-leaving');
      if (typeof el.hidePopover === 'function') {
        try { el.hidePopover?.(); } catch {}
      }
    }, 180);
  }, 2000);
}

function setAccordionOpen(btnId: string, bodyId: string, open: boolean, labelElId?: string) {
  const btn = $(btnId);
  const body = $(bodyId);
  btn.setAttribute('aria-expanded', String(open));
  body.setAttribute('aria-hidden', String(!open));
  body.classList.toggle('is-open', open);
  if (labelElId) {
    $(labelElId).textContent = open ? '收起' : '展开';
  }
}

function captureRowPositions(): Map<string, number> {
  const map = new Map<string, number>();
  document.querySelectorAll('#stack-list .stack-row').forEach((el) => {
    const key = (el as HTMLElement).dataset.id;
    if (key) map.set(key, el.getBoundingClientRect().top);
  });
  return map;
}

function playRowFlip(before: Map<string, number>) {
  if (reducedMotion()) return;
  document.querySelectorAll('#stack-list .stack-row').forEach((el) => {
    const htmlEl = el as HTMLElement;
    const key = htmlEl.dataset.id;
    if (!key) return;
    const prevTop = before.get(key);
    if (prevTop === undefined) return;
    const delta = prevTop - htmlEl.getBoundingClientRect().top;
    if (Math.abs(delta) > 1) {
      gsap.fromTo(
        htmlEl,
        { y: delta },
        { y: 0, duration: 0.22, ease: 'power3.out', clearProps: 'transform' },
      );
    }
  });
}

function staggerEnter(container: HTMLElement, selector: string, maxItems = 8) {
  if (reducedMotion()) return;
  const items = Array.from(container.querySelectorAll(selector)).slice(0, maxItems) as HTMLElement[];
  items.forEach((el, i) => {
    el.style.setProperty('--i', String(i));
    el.classList.add('ef-in-come');
  });
}

// === Dual-Mode Transport (MCP App iframe / Standalone Web) ===
const IS_WEB_MODE = Boolean((window as any).__STRATA_WEB__) || window.parent === window;
const IS_LOCAL_HOST =
  !IS_WEB_MODE || ['localhost', '127.0.0.1', '::1', '[::1]'].includes(window.location.hostname);

const app = new App({ name: 'STRATA Studio', version: APP_VERSION }, {});

function runImageUrl(runId: string): string {
  return `/api/image/run/${encodeURIComponent(runId)}`;
}
function runThumbUrl(runId: string, w = CARD_THUMB_W): string {
  return `/api/image/run/${encodeURIComponent(runId)}?w=${w}`;
}
function comfyImageUrl(ref: ComfyImageRef): string {
  const qs = new URLSearchParams({
    filename: ref.filename,
    subfolder: ref.subfolder || '',
    type: ref.type || 'output',
  });
  return `/api/image/comfy?${qs.toString()}`;
}
function comfyThumbUrl(ref: ComfyImageRef, w = CARD_THUMB_W): string {
  const qs = new URLSearchParams({
    filename: ref.filename,
    subfolder: ref.subfolder || '',
    type: ref.type || 'output',
    w: String(w),
  });
  return `/api/image/comfy?${qs.toString()}`;
}
function atlasImageUrl(p: string): string {
  return `/api/image/atlas?path=${encodeURIComponent(p)}`;
}
function atlasThumbUrl(p: string, w = CARD_THUMB_W): string {
  return `/api/image/atlas?path=${encodeURIComponent(p)}&w=${w}`;
}
function loraImageUrl(id: string): string {
  return `/api/image/lora?id=${encodeURIComponent(id)}`;
}

async function callTool<T = any>(name: string, args: Record<string, any> = {}): Promise<T> {
  if (IS_WEB_MODE) {
    const resp = await fetch(`/api/tool/${encodeURIComponent(name)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(args ?? {}),
    });
    const payload = await resp.json().catch(() => null) as any;
    if (!resp.ok || payload?.isError) {
      const errText = (payload?.content || [])
        .filter((c: any) => c.type === 'text')
        .map((c: any) => c.text)
        .join(' ');
      throw new Error(errText || `调用 ${name} 失败 (HTTP ${resp.status})`);
    }
    return (payload?.structuredContent ?? {}) as T;
  }
  const res = await app.callServerTool({ name, arguments: args });
  if (res?.isError) {
    const errText = (res.content || [])
      .filter((c: any) => c.type === 'text')
      .map((c: any) => c.text)
      .join(' ');
    throw new Error(errText || `调用 ${name} 失败`);
  }
  return (res?.structuredContent ?? {}) as T;
}

function applyTheme(theme?: string) {
  const t = state.themeOverride || (theme === 'dark' ? 'dark' : 'light');
  document.documentElement.dataset.theme = t;
  try {
    applyDocumentTheme(t);
  } catch {
    // Ignore outside host
  }
}

let canAttachToChat = false;
let attachedWorkflow = false;
let attachedPreset = false;
const attachedSourceWorkflows = new Map<string, { label: string; description: string; text: string }>();
const attachedRunIds = new Set<string>();
const attachedPlaybooks = new Map<string, { label: string; description: string; text: string }>();
const attachedPreviews = new Map<string, { label: string; description: string; text: string }>();

async function copyTextToClipboard(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
}

async function readClipboardText(): Promise<string> {
  if (navigator.clipboard?.readText) {
    try {
      const txt = await navigator.clipboard.readText();
      if (typeof txt === 'string' && txt.length > 0) return txt;
    } catch {
      // Blocked in sandboxed MCP App iframe; fall back to native OS clipboard
    }
  }
  if (!IS_WEB_MODE || IS_LOCAL_HOST) {
    const res = await callTool<{ text: string }>('app_read_clipboard');
    return typeof res.text === 'string' ? res.text : '';
  }
  throw new Error('当前浏览器环境不允许读取剪贴板，请直接按 Ctrl+V 粘贴');
}

function buildWorkflowAttachBlock() {
  const wf = state.activeWorkflow;
  const sourceLine =
    wf.source === 'file'
      ? `文件：${wf.path || wf.title}`
      : wf.source === 'history'
        ? `来源：ComfyUI 历史 ${wf.promptId || ''}`.trim()
        : '来源：未载入';
  const passLine = wf.hasSecondPass
    ? `采样结构：${wf.secondPassSummary || '双采工作流'}`
    : '采样结构：单采工作流';
  const text = [
    `STRATA 工作流 · ${wf.title}`,
    sourceLine,
    `LoRA 节点：${wf.loraNodeLabel}`,
    passLine,
  ].join('\n');
  return {
    type: 'text' as const,
    text,
    _meta: {
      'com.google.antigravity/ui': {
        label: `工作流: ${wf.title.slice(0, 22)}`,
        description: `${wf.loraNodeLabel} · ${wf.hasSecondPass ? '双采' : '单采'}`,
      },
    },
  };
}

function buildPresetAttachBlock() {
  const enabled = state.draft.rows.filter((r) => r.on && r.w !== 0);
  const disabledCount = state.draft.rows.length - enabled.length;
  const loraLines = enabled.map((r) => `- ${r.id}: ${r.w.toFixed(2)}`).join('\n');
  const dirtyNote = state.dirty ? '（含未保存变更）' : '';
  const slots = state.activeWorkflow.loraSlots || [];
  let slotNote = '';
  if (slots.length >= 2) {
    if (state.draft.loraMode === 'merged') {
      slotNote = `槽位模式：全部合并（${slots.length} 个 LoRA 节点统一写入主节点）`;
    } else {
      const active = slots.find((s) => s.slotId === state.draft.activeLoraSlotId) || slots[slots.length - 1];
      const others = slots.filter((s) => s.slotId !== active.slotId).map((s) => s.label).join('、');
      slotNote = `当前槽位：${active.label}${others ? `（另保留：${others}）` : ''}`;
    }
  }
  const text = [
    `STRATA 预设 · ${state.draft.presetName}${dirtyNote}`,
    slotNote,
    `种子：${state.draft.seed}（${state.draft.lockSeed ? '已锁定' : '随机'}）`,
    `启用 LoRA（${enabled.length} / ${state.draft.rows.length}${disabledCount > 0 ? `，另有 ${disabledCount} 个已关闭` : ''}）：`,
    loraLines || '- （无）',
  ].filter(Boolean).join('\n');
  return {
    type: 'text' as const,
    text,
    _meta: {
      'com.google.antigravity/ui': {
        label: `预设: ${state.draft.presetName.slice(0, 22)}`,
        description: `${enabled.length}/${state.draft.rows.length} ON · Seed ${state.draft.seed}`,
      },
    },
  };
}

function buildRunAttachBlock(r: RunRecord) {
  const loras = r.rows
    .filter((row) => row.on && row.w !== 0)
    .map((row) => `- ${displayName(row.id)}: ${row.w.toFixed(2)}`)
    .join('\n');
  const dur = r.durationMs ? `${(r.durationMs / 1000).toFixed(1)}s` : r.status;
  const passTag = r.skippedSecondPass ? '（一采极速）' : '';
  const shortLabel =
    typeof r.sweepValue === 'number'
      ? `#${pad2(r.index)} W ${r.sweepValue.toFixed(2)}`
      : `#${pad2(r.index)} ${r.presetName.slice(0, 12)}`;
  const text = [
    `STRATA 对比图 #${pad2(r.index)} · ${r.presetName}${passTag}`,
    r.localOutputPath ? `图片文件：${r.localOutputPath}` : '图片文件：（仅在 ComfyUI 中）',
    `工作流：${r.workflowTitle} │ Seed：${r.seed} │ 耗时：${dur}`,
    `启用 LoRA：\n${loras || '- （无）'}`,
  ].join('\n');
  return {
    type: 'text' as const,
    text,
    _meta: {
      'com.google.antigravity/ui': {
        label: shortLabel,
        description: `${r.presetName} · Seed ${r.seed}${r.localOutputPath ? ' · ' + r.localOutputPath : ''}`,
      },
    },
  };
}

function renderPreviewAttachButton() {
  const prevBtn = document.getElementById('btn-prev-attach') as HTMLButtonElement | null;
  if (!prevBtn) return;
  const attached = Boolean(previewAttachKey && attachedPreviews.has(previewAttachKey) && canAttachToChat);
  prevBtn.classList.remove('hidden');
  prevBtn.classList.toggle('is-attached', attached);
  prevBtn.textContent = (!IS_WEB_MODE && canAttachToChat)
    ? (attached ? '已附带此图' : '附带此图到对话')
    : '复制图片元数据';
  prevBtn.title = (!IS_WEB_MODE && canAttachToChat)
    ? (attached ? '点击从聊天框移除此预览图信息' : '将此预览图信息附带到聊天输入框')
    : '复制当前预览图的元数据信息到剪贴板';
}

function buildWorkspaceWorkflowAttachItem(w: {
  path: string;
  relPath: string;
  category: string;
  name: string;
  format: string;
}) {
  const fmtText = w.format === 'api' ? 'API 格式' : 'UI 格式';
  return {
    label: `工作流: ${w.name.slice(0, 22)}`,
    description: `${w.relPath} (${w.format.toUpperCase()})`,
    text: [
      `STRATA 工作区工作流 · ${w.name}`,
      `分类：${w.category} │ 格式：${fmtText}`,
      `文件：${w.path}`,
    ].join('\n'),
  };
}

function buildHistoryWorkflowAttachItem(h: SourceHistoryItem) {
  const rows = Array.isArray(h.rows) ? h.rows : [];
  const enabled = rows.filter((r) => r.on && r.w !== 0);
  const loraLines = enabled.map((r) => `- ${r.id}: ${r.w.toFixed(2)}`).join('\n');
  const passText = h.hasGraph
    ? (h.hasSecondPass ? (h.secondPassSummary || '双采工作流') : '单采工作流')
    : '无 API 工作流图';
  const lines = [
    `STRATA 历史跑图工作流 · ${h.title}`,
    `promptId：${h.promptId} │ 状态：${h.status} │ 出图：${h.imageCount} 张`,
    `Seed：${h.seed >= 0 ? h.seed : '—'} │ 采样结构：${passText}`,
  ];
  if (h.loraNodeLabel) lines.push(`LoRA 节点：${h.loraNodeLabel}`);
  if (h.presetName) lines.push(`预设名：${h.presetName}`);
  if (h.hasGraph) {
    lines.push(`启用 LoRA（${enabled.length} / ${rows.length}）：`);
    lines.push(loraLines || '- （无）');
  }
  if (h.promptSnippet) {
    lines.push(`提示词摘要：${h.promptSnippet}`);
  }
  return {
    label: `历史工作流: ${h.title.slice(0, 20)}`,
    description: `Seed ${h.seed >= 0 ? h.seed : '—'} · LoRA ${enabled.length}/${rows.length} · ${h.hasSecondPass ? '双采' : '单采'}`,
    text: lines.join('\n'),
  };
}

function renderSourceAttachButtons() {
  document.querySelectorAll('#source-files button[data-attach-wf]').forEach((el) => {
    const btn = el as HTMLButtonElement;
    const key = `wf:${norm(btn.dataset.attachWf || '')}`;
    const isAtt = attachedSourceWorkflows.has(key) && canAttachToChat;
    btn.classList.toggle('is-attached', isAtt);
    btn.textContent = IS_WEB_MODE ? '复制' : (isAtt ? '已附带' : '附带');
    btn.title = IS_WEB_MODE
      ? '复制该工作流信息到剪贴板'
      : (canAttachToChat
        ? (isAtt ? '点击从聊天框移除该工作流' : '将该工作流附带到聊天输入框')
        : '当前为全局视图，点击复制工作流信息（从对话右侧面板打开可直接附带）');
  });
  document.querySelectorAll('#source-history button[data-attach-hist]').forEach((el) => {
    const btn = el as HTMLButtonElement;
    const key = `hist:${btn.dataset.attachHist || ''}`;
    const isAtt = attachedSourceWorkflows.has(key) && canAttachToChat;
    btn.classList.toggle('is-attached', isAtt);
    btn.textContent = IS_WEB_MODE ? '复制' : (isAtt ? '已附带' : '附带');
    btn.title = IS_WEB_MODE
      ? '复制该历史跑图工作流信息到剪贴板'
      : (canAttachToChat
        ? (isAtt ? '点击从聊天框移除该历史工作流' : '将该历史跑图工作流附带到聊天输入框')
        : '当前为全局视图，点击复制历史工作流信息（从对话右侧面板打开可直接附带）');
  });
  document.querySelectorAll('#gallery-strip button[data-gact="attach"]').forEach((el) => {
    const btn = el as HTMLButtonElement;
    const key = `gal:${btn.dataset.gid || ''}`;
    const isAtt = attachedSourceWorkflows.has(key) && canAttachToChat;
    btn.classList.toggle('is-attached', isAtt);
    btn.textContent = (!IS_WEB_MODE && canAttachToChat)
      ? (isAtt ? '已附带' : '附带')
      : '复制图片元数据';
    btn.title = (!IS_WEB_MODE && canAttachToChat)
      ? (isAtt ? '点击从聊天框移除该跑图记录元数据' : '将该跑图记录元数据附带到聊天输入框')
      : '复制该跑图记录的元数据信息到剪贴板';
  });
}

function collectAttachedEntries(): AttachedEntry[] {
  const activeSet = new Set(state.runs.map((r) => r.id));
  for (const rid of Array.from(attachedRunIds)) {
    if (!activeSet.has(rid)) attachedRunIds.delete(rid);
  }
  if (!state.activeWorkflow.hasApi) attachedWorkflow = false;

  const entries: AttachedEntry[] = [];
  if (attachedWorkflow && state.activeWorkflow.hasApi) {
    const blk = buildWorkflowAttachBlock();
    const meta = blk._meta['com.google.antigravity/ui'];
    entries.push({ kind: 'wf', key: 'active-wf', label: meta.label, description: meta.description, text: blk.text });
  }
  if (attachedPreset) {
    const blk = buildPresetAttachBlock();
    const meta = blk._meta['com.google.antigravity/ui'];
    entries.push({ kind: 'preset', key: 'active-preset', label: meta.label, description: meta.description, text: blk.text });
  }
  for (const [key, item] of attachedSourceWorkflows.entries()) {
    entries.push({ kind: 'source', key, label: item.label, description: item.description, text: item.text });
  }
  for (const r of state.runs) {
    if (attachedRunIds.has(r.id)) {
      const blk = buildRunAttachBlock(r);
      const meta = blk._meta['com.google.antigravity/ui'];
      entries.push({ kind: 'run', key: r.id, label: meta.label, description: meta.description, text: blk.text });
    }
  }
  for (const [key, item] of attachedPlaybooks.entries()) {
    entries.push({ kind: 'playbook', key, label: item.label, description: item.description, text: item.text });
  }
  for (const [key, item] of attachedPreviews.entries()) {
    entries.push({ kind: 'preview', key, label: item.label, description: item.description, text: item.text });
  }
  return entries;
}

function renderAttachedBar() {
  const bar = document.getElementById('attached-bar');
  if (!bar) return;
  if (!canAttachToChat) {
    bar.classList.add('hidden');
    return;
  }
  const entries = collectAttachedEntries();
  bar.classList.toggle('hidden', entries.length === 0);
  if (entries.length === 0) {
    $('att-count').textContent = '0';
    $('att-chips').innerHTML = '';
    return;
  }
  $('att-count').textContent = String(entries.length);
  $('att-chips').innerHTML = entries
    .map(
      (e) =>
        `<span class="att-chip" title="${esc(e.description)}"><span class="att-chip-label">${esc(e.label)}</span><button class="att-chip-rm" type="button" data-att-kind="${esc(e.kind)}" data-att-key="${esc(e.key)}" aria-label="移除 ${esc(e.label)}" title="从聊天框与插件同步移除">×</button></span>`,
    )
    .join('');
}

function refreshAllAttachUi() {
  renderAttachButtons();
  renderSourceAttachButtons();
  renderAttachedBar();
  if (state.runs.length > 0) renderRuns();
}

function clearLocalAttachedState() {
  attachedWorkflow = false;
  attachedPreset = false;
  attachedSourceWorkflows.clear();
  attachedRunIds.clear();
  attachedPlaybooks.clear();
  attachedPreviews.clear();
  refreshAllAttachUi();
}

async function removeAttachedEntry(kind: AttachedEntry['kind'], key: string) {
  const prevWf = attachedWorkflow;
  const prevPreset = attachedPreset;
  const prevSource = attachedSourceWorkflows.get(key);
  const prevPlaybook = attachedPlaybooks.get(key);
  const prevPreview = attachedPreviews.get(key);
  const hadRun = attachedRunIds.has(key);

  if (kind === 'wf') attachedWorkflow = false;
  else if (kind === 'preset') attachedPreset = false;
  else if (kind === 'source') attachedSourceWorkflows.delete(key);
  else if (kind === 'run') attachedRunIds.delete(key);
  else if (kind === 'playbook') attachedPlaybooks.delete(key);
  else if (kind === 'preview') attachedPreviews.delete(key);

  try {
    await syncAllAttachedContext();
    refreshAllAttachUi();
    showToast('已移除附带项');
  } catch (err: any) {
    if (kind === 'wf') attachedWorkflow = prevWf;
    else if (kind === 'preset') attachedPreset = prevPreset;
    else if (kind === 'source' && prevSource) attachedSourceWorkflows.set(key, prevSource);
    else if (kind === 'run' && hadRun) attachedRunIds.add(key);
    else if (kind === 'playbook' && prevPlaybook) attachedPlaybooks.set(key, prevPlaybook);
    else if (kind === 'preview' && prevPreview) attachedPreviews.set(key, prevPreview);
    refreshAllAttachUi();
    showToast(err?.message || '移除失败');
  }
}

async function clearAllAttachedContext() {
  const prevWf = attachedWorkflow;
  const prevPreset = attachedPreset;
  const prevSources = new Map(attachedSourceWorkflows);
  const prevRuns = new Set(attachedRunIds);
  const prevPlaybooks = new Map(attachedPlaybooks);
  const prevPreviews = new Map(attachedPreviews);

  attachedWorkflow = false;
  attachedPreset = false;
  attachedSourceWorkflows.clear();
  attachedRunIds.clear();
  attachedPlaybooks.clear();
  attachedPreviews.clear();

  try {
    await syncAllAttachedContext();
    refreshAllAttachUi();
    showToast('已清空全部附带项');
  } catch (err: any) {
    attachedWorkflow = prevWf;
    attachedPreset = prevPreset;
    prevSources.forEach((v, k) => attachedSourceWorkflows.set(k, v));
    prevRuns.forEach((v) => attachedRunIds.add(v));
    prevPlaybooks.forEach((v, k) => attachedPlaybooks.set(k, v));
    prevPreviews.forEach((v, k) => attachedPreviews.set(k, v));
    refreshAllAttachUi();
    showToast(err?.message || '清空失败');
  }
}

function renderAttachButtons() {
  const wfBtn = document.getElementById('btn-attach-wf') as HTMLButtonElement | null;
  if (wfBtn) {
    const hasWf = Boolean(state.activeWorkflow.hasApi);
    wfBtn.disabled = !hasWf;
    wfBtn.classList.toggle('is-attached', hasWf && attachedWorkflow && canAttachToChat);
    wfBtn.textContent = IS_WEB_MODE
      ? '复制'
      : (hasWf && attachedWorkflow && canAttachToChat ? '已附带' : '附带');
    wfBtn.title = !hasWf
      ? '请先载入工作流'
      : IS_WEB_MODE
        ? '复制当前工作流信息到剪贴板'
        : canAttachToChat
          ? (attachedWorkflow ? '点击从聊天框移除当前工作流' : '将当前工作流附带到聊天输入框')
          : '当前为全局视图，点击复制工作流信息（从对话右侧面板打开可直接附带）';
  }
  const presetBtn = document.getElementById('btn-attach-preset') as HTMLButtonElement | null;
  if (presetBtn) {
    presetBtn.classList.toggle('is-attached', attachedPreset && canAttachToChat);
    presetBtn.textContent = IS_WEB_MODE
      ? '复制预设'
      : (attachedPreset && canAttachToChat ? '已附带' : '附带预设');
    presetBtn.title = IS_WEB_MODE
      ? '复制当前预设与 LoRA 栈到剪贴板'
      : canAttachToChat
        ? (attachedPreset ? '点击从聊天框移除当前预设与 LoRA 栈' : '将当前预设与 LoRA 栈附带到聊天输入框')
        : '当前为全局视图，点击复制预设信息（从对话右侧面板打开可直接附带）';
  }
  const compBtn = document.getElementById('btn-comp-attach') as HTMLButtonElement | null;
  if (compBtn) {
    const sel = getSelectedPlaybook();
    const key = sel ? `${sel.comp.id}::${sel.pb.id}` : '';
    const isCompAttached = Boolean(key && attachedPlaybooks.has(key) && canAttachToChat);
    compBtn.disabled = !sel;
    compBtn.classList.remove('hidden');
    compBtn.classList.toggle('is-attached', isCompAttached);
    compBtn.textContent = IS_WEB_MODE
      ? '复制构图'
      : (isCompAttached ? '已附带构图' : '附带到对话');
    compBtn.title = IS_WEB_MODE
      ? '复制所选构图玩法信息到剪贴板'
      : canAttachToChat
        ? (isCompAttached ? '点击从聊天框移除此构图玩法' : '将所选构图玩法与参考图附带到下一条对话')
        : '当前为全局视图，点击复制构图玩法信息（从对话右侧面板打开可直接附带）';
  }
  renderPreviewAttachButton();
  renderSourceAttachButtons();
  renderAttachedBar();
}

function updateCapabilities() {
  const eyebrow = document.getElementById('settings-eyebrow');
  const ver = state.version || APP_VERSION;
  if (IS_WEB_MODE) {
    canAttachToChat = false;
    $('btn-attach-ctx').classList.add('hidden');
    $('btn-ask-review').classList.add('hidden');
    $('btn-comp-ask').classList.add('hidden');
    if (eyebrow) eyebrow.textContent = `// SETTINGS · v${ver} · WEB`;
  } else {
    const caps = app.getHostCapabilities() || {};
    canAttachToChat = Boolean(caps.updateModelContext);
    $('btn-attach-ctx').classList.toggle('hidden', !canAttachToChat);
    $('btn-ask-review').classList.toggle('hidden', !caps.message);
    $('btn-comp-ask').classList.toggle('hidden', !caps.message);
    if (eyebrow) eyebrow.textContent = `// SETTINGS · v${ver} · MCP`;
  }
  renderWebControls();
  renderUpdateUi();
  refreshAllAttachUi();
}

function renderWebControls() {
  const ws = state.webStatus;
  const topBtn = document.getElementById('btn-web-open') as HTMLButtonElement | null;
  if (topBtn) {
    topBtn.classList.toggle('hidden', IS_WEB_MODE);
    topBtn.classList.toggle('is-running', Boolean(ws.running));
    topBtn.title = ws.running && ws.url
      ? `Web 端运行中：${ws.url}（点击打开浏览器）`
      : '启动并在浏览器打开 STRATA Web 端';
  }
  const stEl = document.getElementById('set-web-status');
  if (stEl) {
    stEl.textContent = ws.running && ws.url
      ? `运行中 · ${ws.url}`
      : `已停止（端口 ${ws.configuredPort}）`;
  }
  const autoBtn = document.getElementById('btn-set-web-auto');
  if (autoBtn) {
    autoBtn.classList.toggle('active', Boolean(ws.autoStart));
    autoBtn.setAttribute('aria-pressed', String(Boolean(ws.autoStart)));
    const autoLabel = document.getElementById('set-web-auto-label');
    if (autoLabel) autoLabel.textContent = ws.autoStart ? '随插件自动启动 · 开' : '随插件自动启动 · 关';
  }
  const toggleBtn = document.getElementById('btn-web-toggle');
  if (toggleBtn) {
    toggleBtn.classList.toggle('hidden', IS_WEB_MODE);
    toggleBtn.classList.toggle('danger', Boolean(ws.running));
    toggleBtn.textContent = ws.running ? '停止服务' : '启动服务';
  }
  const launchBtn = document.getElementById('btn-web-launch');
  if (launchBtn) {
    launchBtn.classList.toggle('hidden', IS_WEB_MODE);
  }
  const copyBtn = document.getElementById('btn-web-copy') as HTMLButtonElement | null;
  if (copyBtn) {
    copyBtn.disabled = !ws.url && !ws.configuredPort;
  }
}

async function syncAllAttachedContext() {
  const entries = collectAttachedEntries();
  const content = entries.map((e) => ({
    type: 'text' as const,
    text: e.text,
    _meta: {
      'com.google.antigravity/ui': {
        label: e.label,
        description: e.description,
      },
    },
  }));
  await app.updateModelContext({ content });
  renderAttachedBar();
}

function renderUpdateUi() {
  const ver = state.version || APP_VERSION;
  const upd = state.pluginUpdate;
  const hasUpdate = Boolean(upd?.hasUpdate);
  const pendingRestart = Boolean(upd?.pendingRestart);
  const eyebrow = document.getElementById('settings-eyebrow');
  if (eyebrow) {
    eyebrow.textContent = `// SETTINGS · v${ver} · ${IS_WEB_MODE ? 'WEB' : 'MCP'}`;
  }

  const brandVer = document.getElementById('brand-version');
  if (brandVer) {
    brandVer.textContent = `v${ver}`;
    brandVer.classList.toggle('has-update', hasUpdate || pendingRestart);
    brandVer.title = pendingRestart
      ? `已更新到 v${upd?.diskVersion || ver}，点击重启或刷新生效`
      : hasUpdate
        ? `发现新版本 ${upd?.latestVersion ? `v${upd.latestVersion}` : (upd?.remoteCommit || '')}（点击查看并更新）`
        : `当前版本 v${ver}（点击检查更新）`;
  }

  const dot = document.getElementById('update-dot');
  if (dot) dot.classList.toggle('hidden', !hasUpdate && !pendingRestart);

  const topUpdBtn = document.getElementById('btn-update');
  if (topUpdBtn) {
    topUpdBtn.title = pendingRestart
      ? '新版已构建完成，点击重启 / 刷新生效'
      : hasUpdate
        ? `发现 STRATA Studio 新版本 ${upd?.latestVersion ? `v${upd.latestVersion}` : ''}，点击更新`
        : `当前版本 v${ver}，点击检查更新`;
  }

  const setSummary = document.getElementById('set-version-summary');
  if (setSummary) {
    const commitPart = upd?.localCommit ? ` · ${upd.localCommit}` : '';
    const methodPart = upd?.installMethod ? ` · ${upd.installMethod.toUpperCase()}` : '';
    setSummary.textContent = `当前版本 v${ver}${commitPart}${methodPart}`;
  }
  const setBadge = document.getElementById('set-update-badge');
  if (setBadge) {
    if (pendingRestart) {
      setBadge.textContent = '待重启生效';
      setBadge.classList.remove('is-installed');
    } else if (hasUpdate) {
      setBadge.textContent = upd?.latestVersion ? `可更新 v${upd.latestVersion}` : '发现新提交';
      setBadge.classList.remove('is-installed');
    } else if (upd && !state.pluginCheckingUpdate) {
      setBadge.textContent = upd.localAhead ? '本地超前' : '已是最新';
      setBadge.classList.add('is-installed');
    } else if (state.pluginCheckingUpdate) {
      setBadge.textContent = '检查中';
      setBadge.classList.remove('is-installed');
    } else {
      setBadge.textContent = '未检查';
      setBadge.classList.remove('is-installed');
    }
  }

  const localVerEl = document.getElementById('upd-local-ver');
  const localMetaEl = document.getElementById('upd-local-meta');
  const remoteVerEl = document.getElementById('upd-remote-ver');
  const remoteMetaEl = document.getElementById('upd-remote-meta');
  const statusBox = document.getElementById('upd-status-box');
  const statusBadge = document.getElementById('upd-status-badge');
  const statusText = document.getElementById('upd-status-text');
  const commitMsgEl = document.getElementById('upd-commit-msg');
  const checkBtn = document.getElementById('btn-upd-check') as HTMLButtonElement | null;
  const runBtn = document.getElementById('btn-upd-run') as HTMLButtonElement | null;
  const restartBtn = document.getElementById('btn-upd-restart') as HTMLButtonElement | null;

  if (localVerEl) localVerEl.textContent = `v${ver}`;
  if (localMetaEl) {
    if (upd) {
      const parts = [upd.installMethod.toUpperCase()];
      if (upd.branch) parts.push(upd.branch);
      if (upd.localCommit) parts.push(upd.localCommit);
      if (upd.hasLocalChanges) parts.push('有未提交修改');
      localMetaEl.textContent = parts.join(' · ');
    } else {
      localMetaEl.textContent = `运行中 · ${IS_WEB_MODE ? 'WEB' : 'MCP'}`;
    }
  }

  if (remoteVerEl) {
    if (state.pluginCheckingUpdate && !upd?.latestVersion && !upd?.remoteCommit) {
      remoteVerEl.textContent = '检查中…';
    } else if (upd?.latestVersion) {
      remoteVerEl.textContent = `v${upd.latestVersion}`;
    } else if (upd?.remoteCommit) {
      remoteVerEl.textContent = upd.remoteCommit;
    } else {
      remoteVerEl.textContent = '未检查';
    }
  }
  if (remoteMetaEl) {
    const parts: string[] = [];
    if (upd?.remoteCommit) parts.push(upd.remoteCommit);
    if (upd?.remoteDate) {
      const d = new Date(upd.remoteDate);
      if (!Number.isNaN(d.getTime())) {
        parts.push(`${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`);
      }
    }
    remoteMetaEl.textContent = parts.length > 0 ? parts.join(' · ') : 'GitHub main 分支';
  }

  if (statusBox && statusBadge && statusText) {
    statusBox.classList.remove('is-available', 'is-done', 'is-warn');
    if (state.pluginUpdating) {
      statusBadge.textContent = '更新中';
      statusBadge.classList.remove('is-installed');
      statusText.textContent = '正在拉取最新代码并重新构建 dist/，请勿关闭面板…';
    } else if (pendingRestart) {
      statusBox.classList.add('is-done');
      statusBadge.textContent = '待重启生效';
      statusBadge.classList.add('is-installed');
      statusText.textContent = `磁盘已就绪（v${upd?.diskVersion || state.diskVersion}），重启后端或开关一次插件即可切换新版。`;
    } else if (upd?.hasLocalChanges && upd.installMethod === 'git') {
      statusBox.classList.add('is-warn');
      statusBadge.textContent = '存在本地修改';
      statusBadge.classList.remove('is-installed');
      statusText.textContent = '检测到插件目录有未提交的本地修改，自动更新已锁定以防覆盖改动。';
    } else if (hasUpdate) {
      statusBox.classList.add('is-available');
      statusBadge.textContent = '有可用更新';
      statusBadge.classList.remove('is-installed');
      statusText.textContent = upd?.latestVersion
        ? `发现新版 v${upd.latestVersion}（当前 v${ver}），点击「立即更新」自动拉取并重建。`
        : '检测到 GitHub main 分支有新提交，点击「立即更新」拉取并重建。';
    } else if (upd?.localAhead) {
      statusBox.classList.add('is-done');
      statusBadge.textContent = '本地超前';
      statusBadge.classList.add('is-installed');
      statusText.textContent = '当前本地版本领先于 GitHub main 分支，无需更新。';
    } else if (upd && (upd.latestVersion || upd.remoteCommit)) {
      statusBox.classList.add('is-done');
      statusBadge.textContent = '已是最新';
      statusBadge.classList.add('is-installed');
      statusText.textContent = '当前已与 GitHub main 分支保持同步。';
    } else if (state.pluginCheckingUpdate) {
      statusBadge.textContent = '检查中';
      statusBadge.classList.remove('is-installed');
      statusText.textContent = '正在连接 GitHub 获取最新版本与提交记录…';
    } else {
      statusBadge.textContent = '待检查';
      statusBadge.classList.remove('is-installed');
      statusText.textContent = '点击「检查更新」对比 GitHub 最新版本与提交。';
    }
  }

  if (commitMsgEl) {
    const msg = upd?.remoteMessage?.trim() || '';
    commitMsgEl.classList.toggle('hidden', !msg);
    commitMsgEl.textContent = msg ? `最新提交：${msg}` : '';
  }

  if (checkBtn) {
    checkBtn.disabled = state.pluginCheckingUpdate || state.pluginUpdating;
    checkBtn.textContent = state.pluginCheckingUpdate ? '检查中…' : '检查更新';
  }
  if (runBtn) {
    const lockLocal = Boolean(upd?.installMethod === 'git' && upd.hasLocalChanges);
    runBtn.classList.toggle('hidden', pendingRestart);
    runBtn.disabled = state.pluginUpdating || state.pluginCheckingUpdate || lockLocal;
    runBtn.textContent = state.pluginUpdating
      ? '更新中…'
      : (hasUpdate ? '立即更新' : '重新拉取并构建');
  }
  if (restartBtn) {
    restartBtn.classList.toggle('hidden', !pendingRestart);
  }
}

async function checkForPluginUpdate(force = true, silent = false): Promise<PluginUpdateCheckResult | null> {
  if (state.pluginCheckingUpdate) return state.pluginUpdate;
  state.pluginCheckingUpdate = true;
  renderUpdateUi();
  try {
    const res = await callTool<PluginUpdateCheckResult>('app_check_plugin_update', { force });
    if (res?.ok) {
      state.pluginUpdate = res;
      if (res.currentVersion) state.version = res.currentVersion;
      if (res.diskVersion) state.diskVersion = res.diskVersion;
      if (!silent) {
        if (res.pendingRestart) {
          showToast(`磁盘已更新至 v${res.diskVersion}，请点击「重启 / 刷新生效」`);
        } else if (res.hasUpdate) {
          showToast(
            res.latestVersion
              ? `发现 STRATA Studio 新版本 v${res.latestVersion}`
              : '发现 STRATA Studio 新提交，可立即更新',
          );
        } else {
          showToast(res.localAhead ? '当前本地版本领先于远端' : '当前已是最新版本');
        }
      }
      return res;
    }
    return null;
  } catch (err: any) {
    if (!silent) {
      const msg = String(err?.message || '');
      if (/unknown tool|http 404/i.test(msg)) {
        showToast('当前后端版本较旧，尚未加载更新检查接口，请在插件页开关一次 STRATA Studio');
      } else {
        showToast(msg || '检查更新失败');
      }
    }
    return null;
  } finally {
    state.pluginCheckingUpdate = false;
    renderUpdateUi();
  }
}

function triggerServerRestartFlow(btn: HTMLButtonElement) {
  return (async () => {
    btn.disabled = true;
    try {
      const res = await callTool<{ ok: boolean; restarting: boolean; mode: string; snapshot?: any }>(
        'app_restart_server',
        {},
      );
      if (res.restarting) {
        if (IS_WEB_MODE) {
          showToast('正在重启 STRATA 服务…');
          const startAt = Date.now();
          const pollReady = async () => {
            try {
              const r = await fetch('/api/health', { cache: 'no-store' });
              if (r.ok) {
                window.location.reload();
                return;
              }
            } catch {
              // Still restarting
            }
            if (Date.now() - startAt < 12000) {
              window.setTimeout(() => void pollReady(), 350);
            } else {
              btn.disabled = false;
              showToast('重启耗时较长，请手动刷新页面');
            }
          };
          window.setTimeout(() => void pollReady(), 400);
          return;
        }
        showToast('已触发重启 STRATA 服务，请稍候关闭并重开面板');
      } else {
        if (res.snapshot) applySnapshot(res.snapshot);
        void loadGallery(false);
        void pollGlobalLiveStatus();
        if (IS_WEB_MODE) {
          showToast('已刷新连接，正在重载界面…');
          window.setTimeout(() => window.location.reload(), 250);
          return;
        }
        flashDone(btn);
        showToast('已刷新后端连接与缓存；若更新了后端代码，请在插件页开关一次 STRATA Studio');
      }
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (/unknown tool|http 404/i.test(msg)) {
        showToast('当前后端版本较旧，尚未加载重启接口，请在插件页开关一次 STRATA Studio');
      } else {
        showToast(msg || '重启失败');
      }
    } finally {
      btn.disabled = false;
    }
  })();
}

async function performPluginUpdate() {
  if (state.pluginUpdating) return;
  state.pluginUpdating = true;
  renderUpdateUi();
  try {
    const res = await callTool<{
      ok: boolean;
      action: string;
      method: 'git' | 'zip';
      previousVersion: string;
      newVersion: string;
      newCommit: string | null;
      newBuildId: string | null;
      ranNpmInstall: boolean;
      needsRestart: boolean;
    }>('app_update_plugin', {});
    state.diskVersion = res.newVersion || state.diskVersion;
    if (state.pluginUpdate) {
      state.pluginUpdate = {
        ...state.pluginUpdate,
        diskVersion: res.newVersion || state.pluginUpdate.diskVersion,
        diskBuildId: res.newBuildId || state.pluginUpdate.diskBuildId,
        localCommit: res.newCommit || state.pluginUpdate.localCommit,
        hasUpdate: false,
        pendingRestart: true,
      };
    } else {
      state.pluginUpdate = {
        ok: true,
        repoUrl: STRATA_REPO_URL,
        currentVersion: state.version,
        diskVersion: res.newVersion || state.diskVersion,
        runningBuildId: String((window as any).__STRATA_BUILD__ || '') || null,
        diskBuildId: res.newBuildId || null,
        installMethod: res.method,
        branch: null,
        localCommit: res.newCommit || null,
        localFullCommit: null,
        hasLocalChanges: false,
        latestVersion: res.newVersion || null,
        remoteCommit: res.newCommit || null,
        remoteFullCommit: null,
        remoteMessage: null,
        remoteDate: null,
        hasUpdate: false,
        localAhead: false,
        pendingRestart: true,
        cached: false,
        checkedAt: new Date().toISOString(),
      };
    }
    state.pluginUpdating = false;
    renderUpdateUi();
    if (IS_WEB_MODE) {
      showToast('更新完成，正在自动重启并刷新页面…');
      await triggerServerRestartFlow($<HTMLButtonElement>('btn-upd-restart'));
      return;
    }
    showToast(`更新构建完成（v${res.newVersion}）！点击「重启 / 刷新生效」或在插件页开关一次 STRATA Studio 即可切换新版`);
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (/unknown tool|http 404/i.test(msg)) {
      showToast('当前后端版本较旧，尚未加载自动更新接口，请在插件页开关一次 STRATA Studio');
    } else {
      showToast(msg || '插件更新失败');
    }
  } finally {
    state.pluginUpdating = false;
    renderUpdateUi();
  }
}

function applySnapshot(data: any) {
  if (!data) return;
  if (typeof data.version === 'string' && data.version.trim()) {
    state.version = data.version.trim().replace(/^v/i, '');
  }
  if (typeof data.diskVersion === 'string' && data.diskVersion.trim()) {
    state.diskVersion = data.diskVersion.trim().replace(/^v/i, '');
  }
  if (typeof data.comfyUrl === 'string') state.comfyUrl = data.comfyUrl;
  if (typeof data.workspaceDir === 'string') state.workspaceDir = data.workspaceDir;
  if (typeof data.outputDir === 'string') state.outputDir = data.outputDir;
  if (data.theme === 'light' || data.theme === 'dark') {
    state.themeOverride = data.theme;
    applyTheme(data.theme);
  }
  if (data.splitLora !== undefined) {
    state.splitLora = typeof data.splitLora === 'number' ? data.splitLora : null;
  }
  if (data.splitComp !== undefined) {
    state.splitComp = typeof data.splitComp === 'number' ? data.splitComp : null;
  }
  if (data.splitRuns !== undefined) {
    state.splitRuns = typeof data.splitRuns === 'number' ? data.splitRuns : null;
  }
  if (data.splitFlow !== undefined) {
    state.splitFlow = typeof data.splitFlow === 'number' ? data.splitFlow : null;
  }
  if (data.runsCols !== undefined) {
    state.runsCols = clampGridCols(data.runsCols, 4);
  }
  if (data.galleryCols !== undefined) {
    state.galleryCols = clampGridCols(data.galleryCols, 4);
  }
  if (typeof data.compareCollapsed === 'boolean') {
    state.compareCollapsed = data.compareCollapsed;
  }
  if (typeof data.galleryCollapsed === 'boolean') {
    state.galleryCollapsed = data.galleryCollapsed;
  }
  applySplitWidths();
  applyGridDensity();
  applyPaneCollapse();
  if (data.health) {
    state.online = Boolean(data.health.online);
    state.deviceName = data.health.deviceName || '';
  }
  if (data.activeWorkflow) {
    state.activeWorkflow = {
      ...data.activeWorkflow,
      loraSlots: Array.isArray(data.activeWorkflow.loraSlots) ? data.activeWorkflow.loraSlots : [],
      canMergeSlots: Boolean(data.activeWorkflow.canMergeSlots),
    };
  }
  if (data.webStatus) {
    state.webStatus = { ...state.webStatus, ...data.webStatus };
    renderWebControls();
  }
  if (data.promptCraftSkill) {
    state.promptCraftSkill = data.promptCraftSkill;
    renderSkillSettings();
  }
  renderUpdateUi();
  if (data.draft) {
    state.draft = {
      ...state.draft,
      ...data.draft,
      loraMode: data.draft.loraMode === 'merged' ? 'merged' : 'slot',
      activeLoraSlotId: data.draft.activeLoraSlotId ?? null,
      slotRows: data.draft.slotRows && typeof data.draft.slotRows === 'object'
        ? structuredClone(data.draft.slotRows)
        : {},
    };
  }
  if (Array.isArray(data.loras)) state.loras = data.loras;
  if (Array.isArray(data.workflows)) state.workflows = data.workflows;
  if (data.presetLibrary) {
    state.presets = data.presetLibrary;
  }
  if (data.presetLibrary || data.draft) {
    state.selectedPresetIdx = state.presets.presets.findIndex((p) => p.n === state.draft.presetName);
  }
  if (Array.isArray(data.runs)) {
    state.runs = data.runs;
    data.runs.forEach((r: RunRecord) => knownRunIds.add(r.id));
  }
  renderAll();
  ensurePolling();
  if (data.navigation) {
    applyNavigation(data.navigation);
  }
}

function applyNavigation(nav?: { mode?: 'lora' | 'flow' | 'comp'; preferLive?: boolean; promptId?: string | null } | null) {
  if (!nav?.mode) return;
  if (nav.promptId) {
    const hit = state.runs.find((r) => r.promptId === nav.promptId);
    state.flowSelectedKey = hit ? `run:${hit.id}` : `prompt:${nav.promptId}`;
    if (hit) state.flowRunId = hit.id;
  }
  if (nav.mode === 'flow') {
    void switchMode('flow', Boolean(nav.preferLive && !nav.promptId));
  } else {
    void switchMode(nav.mode);
  }
}

function areLoraRowsEqual(a: LoraRow[], b: LoraRow[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const ra = a[i];
    const rb = b[i];
    if (norm(ra.id) !== norm(rb.id)) return false;
    if (Boolean(ra.on) !== Boolean(rb.on)) return false;
    if (Math.abs(roundW(ra.w) - roundW(rb.w)) >= 0.001) return false;
  }
  return true;
}

function recomputePresetDirty(): boolean {
  if (state.selectedPresetIdx < 0 || !state.presets.presets[state.selectedPresetIdx]) {
    state.dirty = false;
  } else {
    state.dirty = !areLoraRowsEqual(state.draft.rows, state.presets.presets[state.selectedPresetIdx].rows);
  }
  $('dirty-badge').classList.toggle('hidden', !state.dirty);
  return state.dirty;
}

function syncActiveSlotRows() {
  const slots = state.activeWorkflow.loraSlots || [];
  if (slots.length < 2 || state.draft.loraMode !== 'slot') return;
  const activeId = state.draft.activeLoraSlotId || slots[slots.length - 1].slotId;
  state.draft.activeLoraSlotId = activeId;
  if (!state.draft.slotRows || typeof state.draft.slotRows !== 'object') {
    state.draft.slotRows = {};
  }
  state.draft.slotRows[activeId] = structuredClone(state.draft.rows);
}

function renderLoraSlotBar() {
  const bar = document.getElementById('lora-slot-bar');
  const chipsEl = document.getElementById('lora-slot-chips');
  const hintEl = document.getElementById('lora-slot-hint');
  if (!bar || !chipsEl || !hintEl) return;

  const slots = state.activeWorkflow.loraSlots || [];
  if (slots.length < 2) {
    bar.classList.add('hidden');
    chipsEl.innerHTML = '';
    hintEl.textContent = '';
    return;
  }

  bar.classList.remove('hidden');
  const slotRowsMap = state.draft.slotRows || {};
  const isMerged = state.draft.loraMode === 'merged' && Boolean(state.activeWorkflow.canMergeSlots);
  if (!isMerged && (!state.draft.activeLoraSlotId || !slots.some((s) => s.slotId === state.draft.activeLoraSlotId))) {
    state.draft.activeLoraSlotId = slots[slots.length - 1].slotId;
  }

  const getRowsForSlot = (s: WorkflowLoraSlotSummary): LoraRow[] => {
    if (!isMerged && state.draft.activeLoraSlotId === s.slotId) return state.draft.rows;
    if (Array.isArray(slotRowsMap[s.slotId])) return slotRowsMap[s.slotId];
    return [];
  };

  let totalEnabled = 0;
  let totalCount = 0;
  const slotChipHtml = slots.map((s) => {
    const rList = getRowsForSlot(s);
    const en = rList.filter((r) => r.on && r.w !== 0).length;
    totalEnabled += en;
    totalCount += rList.length;
    const isActive = !isMerged && state.draft.activeLoraSlotId === s.slotId;
    return `<button class="ef-chip slot-chip${isActive ? ' active' : ''}" type="button" role="tab" aria-selected="${isActive}" data-slot-id="${esc(s.slotId)}" title="仅编辑 ${esc(s.label)}，保留其余节点不变">${esc(s.label)} <span class="slot-chip-count">${en}/${rList.length}</span></button>`;
  });

  if (state.activeWorkflow.canMergeSlots) {
    const mergedEn = isMerged ? state.draft.rows.filter((r) => r.on && r.w !== 0).length : totalEnabled;
    const mergedLen = isMerged ? state.draft.rows.length : totalCount;
    slotChipHtml.unshift(
      `<button class="ef-chip slot-chip${isMerged ? ' active' : ''}" type="button" role="tab" aria-selected="${isMerged}" data-slot-mode="merged" title="合并全部槽位统一管理；跑图时自动清空其余槽位避免重复叠加">全部合并 <span class="slot-chip-count">${mergedEn}/${mergedLen}</span></button>`,
    );
  }

  chipsEl.innerHTML = slotChipHtml.join('');

  if (isMerged) {
    hintEl.textContent = `已合并全部 ${slots.length} 个槽位；跑图时写入主节点并清空其余槽位，避免重复叠加`;
  } else {
    const active = slots.find((s) => s.slotId === state.draft.activeLoraSlotId) || slots[slots.length - 1];
    const others = slots.filter((s) => s.slotId !== active.slotId).map((s) => s.label).join('、');
    hintEl.textContent = state.activeWorkflow.canMergeSlots
      ? `当前编辑 ${active.label}；其余（${others}）保留并一并写回`
      : `分支节点 · 独立编辑 ${active.label}（其余：${others}）`;
  }
}

function scheduleSyncDraft() {
  syncActiveSlotRows();
  recomputePresetDirty();
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = window.setTimeout(async () => {
    try {
      await callTool('app_sync_draft', state.draft);
    } catch {
      // Non-fatal
    }
  }, 260);
}

function renderStatus() {
  const pill = $('status-pill');
  pill.classList.toggle('online', state.online);
  pill.classList.toggle('offline', !state.online);
  $('status-label').textContent = state.online
    ? `在线 · ${state.loras.length} LoRA`
    : '离线';
  pill.title = state.online
    ? `ComfyUI 在线 (${state.comfyUrl})${state.deviceName ? ' · ' + state.deviceName : ''}`
    : `ComfyUI 未连接 (${state.comfyUrl})`;

  $('wf-title').textContent = state.activeWorkflow.title || '未载入工作流';
  $('wf-sub').textContent = state.activeWorkflow.hasApi
    ? `${state.activeWorkflow.loraNodeLabel} │ ${state.activeWorkflow.source === 'history' ? '来自跑图历史' : '来自工作区文件'}`
    : '点击「工作流」捕获最近跑图或选择本地 API 工作流';

  const skipBtn = $('btn-skip-second');
  const hasSp = Boolean(state.activeWorkflow.hasSecondPass);
  skipBtn.classList.toggle('hidden', !hasSp);
  if (hasSp) {
    const on = Boolean(state.draft.skipSecondPass);
    skipBtn.classList.toggle('active', on);
    skipBtn.setAttribute('aria-pressed', String(on));
    skipBtn.textContent = on ? '跳过二采 · 极速' : '完整二采';
    skipBtn.title = on
      ? `${state.activeWorkflow.secondPassSummary || '跳过二采放大，仅跑一采底图做极速对比'}`
      : '将执行完整一采 + 二采放大流程（点击切换回极速一采）';
  }
  renderAttachButtons();
  renderLoraSlotBar();
  const wfHasSp = Boolean(state.activeWorkflow.hasSecondPass);
  if (wfHasSp !== prevWfHasSecondPass) {
    prevWfHasSecondPass = wfHasSp;
    if (state.galleryItems.length > 0) renderGallery();
  }
}

function renderPresets() {
  const options: DropdownOption[] = [
    { value: '-1', label: `当前：${state.draft.presetName || '未命名'}`, deletable: false },
    ...state.presets.presets.map((p, idx) => ({
      value: String(idx),
      label: p.n,
      meta: `${p.rows.filter((r) => r.on).length} ON`,
      deletable: true,
    })),
  ];
  ddPreset.setOptions(options, String(state.selectedPresetIdx));
  $('btn-preset-save').toggleAttribute('disabled', state.selectedPresetIdx < 0);
  $('btn-preset-del').toggleAttribute('disabled', state.selectedPresetIdx < 0);
  recomputePresetDirty();
  renderAttachButtons();
}

async function deletePresetByIndex(idx: number) {
  if (idx < 0 || idx >= state.presets.presets.length) return;
  const prevSelected = state.selectedPresetIdx;
  const removed = state.presets.presets.splice(idx, 1)[0];
  if (prevSelected === idx) {
    state.selectedPresetIdx = -1;
  } else if (prevSelected > idx) {
    state.selectedPresetIdx = prevSelected - 1;
  }
  try {
    await callTool('app_save_presets', state.presets);
    renderPresets();
    showToast(`已删除预设「${removed.n}」`);
  } catch (err: any) {
    state.presets.presets.splice(idx, 0, removed);
    state.selectedPresetIdx = prevSelected;
    renderPresets();
    showToast(err?.message || '删除失败');
    throw err;
  }
}

function sameLoraId(a: string, b: string): boolean {
  const na = norm(a).trim().toLowerCase();
  const nb = norm(b).trim().toLowerCase();
  if (!na || !nb) return false;
  if (na === nb) return true;
  const sa = na.replace(/\.[^/.]+$/, '');
  const sb = nb.replace(/\.[^/.]+$/, '');
  if (sa === sb) return true;
  return displayName(a).toLowerCase() === displayName(b).toLowerCase();
}

function isLoraMissingLocally(id: string): boolean {
  if (!state.online || state.loras.length === 0) return false;
  return !state.loras.some((raw) => sameLoraId(raw, id));
}

function renderStack(animateNew = false) {
  const container = $('stack-list');
  const rows = state.draft.rows;
  const enabledCount = rows.filter((r) => r.on && r.w !== 0).length;
  $('stack-counter').textContent = `${pad2(enabledCount)} / ${pad2(rows.length)}`;

  if (rows.length === 0) {
    container.innerHTML = `<div class="stack-empty">当前栈为空。点击「+ 模型库」添加 LoRA，或点击「工作流」捕获已有跑图配置。</div>`;
  } else {
    container.innerHTML = rows
      .map((r, idx) => {
        const isSweep = state.draft.sweepTargetId === r.id;
        const missing = isLoraMissingLocally(r.id);
        const missingBadge = missing
          ? `<span class="row-missing-badge" title="本地 ComfyUI 未找到该 LoRA 文件，启用时无法出图">本地缺失</span>`
          : '';
        return `
        <div class="stack-row ${r.on ? 'enabled' : 'disabled'}${missing ? ' is-missing' : ''}" data-idx="${idx}" data-id="${esc(norm(r.id))}" role="listitem">
          <div class="row-top">
            <span class="row-idx">${pad2(idx + 1)}</span>
            <button class="row-toggle ${r.on ? 'on' : ''}" data-act="toggle" data-idx="${idx}" type="button" title="启用 / 禁用">${r.on ? 'ON' : 'OFF'}</button>
            <div class="row-name-wrap">
              <div class="row-name-line">
                <div class="row-name" title="${esc(r.id)}">${esc(displayName(r.id))}</div>
                ${missingBadge}
              </div>
              <div class="row-dir">${esc(folderOf(r.id))}</div>
            </div>
            <button class="mini-btn" data-act="replace" data-idx="${idx}" type="button" title="从模型库原地替换此 LoRA（保留权重与开关状态）">换</button>
            <button class="mini-btn ${isSweep ? 'sweep-active' : ''}" data-act="sweep" data-idx="${idx}" type="button" title="设为权重扫描目标">扫</button>
            <button class="mini-btn" data-act="up" data-idx="${idx}" type="button" title="上移" ${idx === 0 ? 'disabled' : ''}>↑</button>
            <button class="mini-btn" data-act="down" data-idx="${idx}" type="button" title="下移" ${idx === rows.length - 1 ? 'disabled' : ''}>↓</button>
            <button class="mini-btn del" data-act="remove" data-idx="${idx}" type="button" title="移除">×</button>
          </div>
          <div class="row-weight">
            <button class="mini-btn" data-act="dec" data-idx="${idx}" type="button" title="-0.05">−</button>
            <input class="weight-range" type="range" min="-2" max="2" step="0.05" value="${r.w}" style="--pct:${weightPct(r.w)}" data-act="range" data-idx="${idx}" aria-label="${esc(displayName(r.id))} 权重滑块" />
            <input class="weight-num" type="number" min="-2" max="2" step="0.05" value="${r.w.toFixed(2)}" data-act="num" data-idx="${idx}" aria-label="${esc(displayName(r.id))} 权重数值" />
            <button class="mini-btn" data-act="inc" data-idx="${idx}" type="button" title="+0.05">+</button>
          </div>
        </div>`;
      })
      .join('');
    if (animateNew && !reducedMotion()) {
      const items = container.querySelectorAll('.stack-row');
      gsap.fromTo(items, { opacity: 0.55, x: -6 }, { opacity: 1, x: 0, duration: 0.18, stagger: 0.025, ease: 'power2.out', clearProps: 'transform,opacity' });
    }
  }

  // Update sweep dropdown
  if (rows.length === 0) {
    ddSweep.setOptions([{ value: '', label: '（无可选 LoRA）' }], '');
    ddSweep.setDisabled(true);
  } else {
    ddSweep.setDisabled(false);
    if (!rows.some((r) => r.id === state.draft.sweepTargetId)) {
      state.draft.sweepTargetId = rows.find((r) => r.on)?.id || rows[0].id;
    }
    ddSweep.setOptions(
      rows.map((r) => ({ value: r.id, label: displayName(r.id), meta: r.on ? r.w.toFixed(2) : 'OFF' })),
      state.draft.sweepTargetId,
    );
  }
  $<HTMLInputElement>('sweep-weights').value = state.draft.sweepWeights;
  renderLoraSlotBar();
}

function renderSeedAndPrompt() {
  $<HTMLInputElement>('seed-input').value = String(state.draft.seed ?? 0);
  const lockBtn = $('btn-lock-seed');
  lockBtn.classList.toggle('active', state.draft.lockSeed);
  lockBtn.setAttribute('aria-pressed', String(state.draft.lockSeed));
  $('lock-seed-label').textContent = state.draft.lockSeed ? '已锁定' : '每次随机';

  const p = state.draft.prompt || '';
  const neg = state.draft.negativePrompt || '';
  $<HTMLTextAreaElement>('prompt-input').value = p;
  $<HTMLTextAreaElement>('neg-prompt-input').value = neg;
  const negHint = document.getElementById('neg-prompt-hint');
  if (negHint) {
    negHint.classList.toggle('hidden', !state.activeWorkflow.hasApi || Boolean(state.activeWorkflow.hasNegativePromptNode));
  }
  const posBrief = p ? p.replace(/\s+/g, ' ').slice(0, 62) : '无正向提示词';
  $('prompt-preview').textContent = neg ? `${posBrief} │ 负向已填` : posBrief;
}

let lastFlowNodesSig = '';

function runCardSignature(r: RunRecord): string {
  return [
    r.id,
    r.index,
    r.status,
    r.hasImage ? 1 : 0,
    r.durationMs ?? '',
    r.presetName,
    r.seed,
    r.skippedSecondPass ? 1 : 0,
    r.isBaseline ? 1 : 0,
    r.sweepValue ?? '',
    (r.diffSummary || []).join('|'),
    r.error || '',
    cardThumbCache.get(`run:${r.id}`) ? 1 : 0,
    state.activeWorkflow.hasSecondPass ? 1 : 0,
    canAttachToChat ? 1 : 0,
    attachedRunIds.has(r.id) ? 1 : 0,
    runsBatchMode ? 1 : 0,
    selectedRunIds.has(r.id) ? 1 : 0,
    runsConfirmId === r.id ? 1 : 0,
  ].join('\x1f');
}

function buildRunCardHtml(r: RunRecord, isNew: boolean, sig: string): string {
  const statusText =
    r.status === 'queued'
      ? '排队中'
      : r.status === 'running'
      ? '渲染中'
      : r.status === 'error'
      ? '出错'
      : r.status === 'interrupted'
      ? '已中断'
      : '';
  const durText = r.durationMs ? `${(r.durationMs / 1000).toFixed(1)}s` : statusText;
  const cached = cardThumbCache.get(`run:${r.id}`) || imageCache.get(r.id);
  const isActiveRun = r.status === 'running' || r.status === 'queued';
  const thumbInner = cached
    ? `<img src="${cached}" alt="Run #${r.index}" decoding="async" />`
    : isActiveRun
      ? `<div class="run-thumb-pending"><span class="run-thumb-label">${statusText}</span><button class="ef-btn danger run-thumb-abort" data-ract="abort" data-id="${esc(r.id)}" type="button" title="${r.status === 'queued' ? '从队列取消该排队任务' : '中止该渲染任务'}"><span class="stop-sq" aria-hidden="true"></span>中止</button></div>`
      : `<span class="run-thumb-label">${r.hasImage ? '载入中…' : (statusText || '无图')}</span>`;
  const sweepBadge = r.isBaseline
    ? `<span class="run-badge sweep baseline">基准</span>`
    : (typeof r.sweepValue === 'number' ? `<span class="run-badge sweep">W ${r.sweepValue.toFixed(2)}</span>` : '');
  const fastBadge = r.skippedSecondPass ? `<span class="run-badge fast">一采</span>` : '';
  const fullPassBtn = r.skippedSecondPass && r.hasImage && state.activeWorkflow.hasSecondPass
    ? `<button class="ef-btn go" data-ract="fullpass" data-id="${esc(r.id)}" type="button" title="用相同种子与 LoRA 跑完整二采放大">二采精出</button>`
    : '';
  const diffs = (r.diffSummary || []).slice(0, 3).map((d) => `<span class="diff-tag" title="${esc(d)}">${esc(d)}</span>`).join('');
  const errNote = r.error
    ? `<div class="run-error-note" title="${esc(r.error)}">${esc(r.error)}</div>`
    : '';
  const isAttached = attachedRunIds.has(r.id) && canAttachToChat;
  const attachBtn = r.hasImage && !IS_WEB_MODE && canAttachToChat
    ? `<button class="ef-btn${isAttached ? ' is-attached' : ''}" data-ract="attach" data-id="${esc(r.id)}" type="button" title="${isAttached ? '点击从聊天框移除此对比图' : '将该对比图与 LoRA 参数附带到聊天输入框'}">${isAttached ? '已附带' : '附带'}</button>`
    : '';
  const collectBtn = r.hasImage
    ? `<button class="ef-btn" data-ract="collect" data-id="${esc(r.id)}" type="button" title="收入构图模范库">收模范</button>`
    : '';
  const isConfirmingDel = runsConfirmId === r.id;
  const isSelected = runsBatchMode && selectedRunIds.has(r.id);
  const checkHtml = runsBatchMode
    ? `<span class="batch-check" aria-hidden="true">${isSelected ? '✓' : ''}</span>`
    : '';
  return `
  <article class="run-card${r.status === 'running' || r.status === 'queued' ? ' running' : ''}${isNew ? ' is-new' : ''}${isSelected ? ' is-selected' : ''}" data-run="${esc(r.id)}" data-sig="${esc(sig)}">
    <div class="run-thumb" data-ract="inspect" data-id="${esc(r.id)}">
      ${thumbInner}
      <span class="run-badge">#${pad2(r.index)}</span>
      ${sweepBadge}
      ${fastBadge}
      ${checkHtml}
    </div>
    <div class="run-info">
      <div class="run-title" title="${esc(r.presetName)}">${esc(r.presetName)}</div>
      <div class="fields">${r.seed} │ ${durText}</div>
      <div class="run-diffs">${diffs}</div>
      ${errNote}
      <div class="run-actions">
        <button class="ef-btn go grow" data-ract="capture" data-id="${esc(r.id)}" data-hover-menu="capture" data-hsrc="run" data-hid="${esc(r.id)}" type="button" title="点击捕获全部；悬停可选择仅捕获 LoRA / 提示词 / 种子">捕获<span class="btn-caret" aria-hidden="true">▾</span></button>
        ${fullPassBtn}
        <button class="ef-btn" data-ract="flow" data-id="${esc(r.id)}" type="button" title="查看流程与各节点出图">流程</button>
        <button class="ef-btn" data-ract="inspect" data-id="${esc(r.id)}" type="button" title="在多图对比弹窗中检视">对比</button>
        ${r.hasImage ? `<button class="ef-btn" data-ract="saveas" data-id="${esc(r.id)}" type="button" title="将原图另存到本地">另存为</button>` : ''}
        ${r.hasImage ? `<button class="ef-btn" data-ract="copyimg" data-id="${esc(r.id)}" type="button" title="复制原图到剪贴板">复制图片</button>` : ''}
        <button class="ef-btn" data-ract="copymeta" data-id="${esc(r.id)}" data-hover-menu="copy" data-hsrc="run" data-hid="${esc(r.id)}" type="button" title="点击复制图片元数据；悬停可选择复制提示词 / LoRA / 工作流 JSON / 文件">复制元数据<span class="btn-caret" aria-hidden="true">▾</span></button>
        ${attachBtn}
        ${collectBtn}
        <button class="ef-btn danger${isConfirmingDel ? ' is-confirming' : ''}" data-ract="delete" data-id="${esc(r.id)}" data-confirm-delete="${isConfirmingDel ? '1' : '0'}" type="button" title="删除此对比记录（不删除本地原图）">${isConfirmingDel ? '确认删除' : '删除'}</button>
      </div>
    </div>
  </article>`;
}

function createRunCardElement(r: RunRecord, isNew: boolean, sig: string): HTMLElement {
  const tpl = document.createElement('template');
  tpl.innerHTML = buildRunCardHtml(r, isNew, sig).trim();
  return tpl.content.firstElementChild as HTMLElement;
}

function isAnyTaskActive(): boolean {
  return (
    state.runs.some((r) => r.status === 'running' || r.status === 'queued') ||
    state.hasLiveQueue ||
    state.liveStatus.active
  );
}

function syncActiveActionButtons() {
  const anyActive = isAnyTaskActive();
  $('flow-live-dot')?.classList.toggle('hidden', !anyActive);
  const liveBtn = document.getElementById('btn-flow-live');
  if (liveBtn) {
    const hasLive = Boolean(state.flowLiveKey || anyActive);
    liveBtn.classList.toggle('has-live', hasLive);
    liveBtn.classList.toggle('go', hasLive);
  }
  const nextLabel = anyActive ? '加入队列' : '按配置跑图';
  const nextTitle = anyActive
    ? '当前已有任务运行中，点击将新跑图任务加入排队'
    : '按当前工作流、LoRA 与提示词配置提交跑图';
  const rerunBtn = $('btn-rerun');
  rerunBtn.classList.remove('busy');
  rerunBtn.classList.toggle('is-queue-mode', anyActive);
  rerunBtn.textContent = nextLabel;
  rerunBtn.title = nextTitle;
  $('btn-interrupt').classList.toggle('hidden', !anyActive);

  const flowRerunBtn = document.getElementById('btn-flow-rerun');
  if (flowRerunBtn) {
    flowRerunBtn.classList.remove('busy');
    flowRerunBtn.classList.toggle('is-queue-mode', anyActive);
    flowRerunBtn.textContent = nextLabel;
    flowRerunBtn.title = nextTitle;
  }
  $('btn-flow-interrupt')?.classList.toggle('hidden', !anyActive);
}

async function abortTask(opts: {
  runId?: string;
  promptId?: string;
  triggerBtn?: HTMLButtonElement | null;
}) {
  const btn = opts.triggerBtn || null;
  if (btn) btn.disabled = true;
  try {
    const res = await callTool<{
      interrupted: boolean;
      scope: 'single' | 'all';
      action: 'interrupt' | 'cancel_queue' | 'noop' | 'not_in_queue';
      runId?: string | null;
      promptId?: string | null;
      interruptedRunIds?: string[];
    }>('app_interrupt_run', {
      runId: opts.runId || undefined,
      promptId: opts.promptId || undefined,
    });

    const idSet = new Set(res.interruptedRunIds || []);
    if (res.scope === 'all') {
      state.runs.forEach((r) => {
        if (r.status === 'running' || r.status === 'queued') r.status = 'interrupted';
      });
    } else if (idSet.size > 0 || opts.runId || opts.promptId) {
      state.runs.forEach((r) => {
        const hit =
          idSet.has(r.id) ||
          (opts.runId && r.id === opts.runId) ||
          (opts.promptId && r.promptId === opts.promptId);
        if (hit && (r.status === 'running' || r.status === 'queued')) {
          r.status = 'interrupted';
        }
      });
    }

    const p = state.flowPipeline;
    const pipeMatch =
      p &&
      (p.status === 'running' || p.status === 'queued') &&
      (res.scope === 'all' ||
        (opts.runId && p.runId === opts.runId) ||
        (opts.promptId && p.promptId === opts.promptId) ||
        (res.promptId && p.promptId === res.promptId));
    if (p && pipeMatch) {
      p.status = 'interrupted';
      p.activeNodeId = null;
      p.livePreviewDataUri = null;
      lastFlowNodesSig = '';
    }

    renderRuns();
    if (state.mode === 'flow') {
      renderFlowView();
      void loadFlowPipeline(true);
    }
    void pollGlobalLiveStatus();
    window.setTimeout(() => {
      void pollGlobalLiveStatus();
      if (state.mode === 'flow') void loadFlowPipeline(false);
    }, 450);

    if (res.action === 'cancel_queue') {
      showToast('已从队列取消该任务');
    } else if (res.action === 'not_in_queue') {
      showToast('该任务已不在运行队列中');
    } else if (!res.interrupted) {
      showToast('已发送中止指令（ComfyUI 可能已离线或任务已结束）');
    } else {
      showToast('已发送中止运行指令');
    }
  } catch (err: any) {
    showToast(err?.message || '中止失败');
  } finally {
    if (btn) btn.disabled = false;
  }
}

function resetRunsBatchConfirm() {
  if (runsBatchConfirmTimer) {
    clearTimeout(runsBatchConfirmTimer);
    runsBatchConfirmTimer = null;
  }
  const btn = document.getElementById('btn-runs-batch-del') as HTMLButtonElement | null;
  if (btn) {
    btn.classList.remove('is-confirming');
    btn.dataset.confirmBatch = '0';
    btn.textContent = `删除已选 (${selectedRunIds.size})`;
  }
}

function syncRunsBatchBar() {
  const validIds = new Set(state.runs.map((r) => r.id));
  for (const id of Array.from(selectedRunIds)) {
    if (!validIds.has(id)) selectedRunIds.delete(id);
  }
  const bar = document.getElementById('runs-batch-bar');
  const toggleBtn = document.getElementById('btn-runs-batch');
  const strip = document.getElementById('runs-strip');
  if (bar) bar.classList.toggle('hidden', !runsBatchMode);
  if (toggleBtn) {
    toggleBtn.classList.toggle('is-attached', runsBatchMode);
    toggleBtn.textContent = runsBatchMode ? '退出批量' : '批量删除';
  }
  if (strip) strip.classList.toggle('is-batch-mode', runsBatchMode);
  const countEl = document.getElementById('runs-batch-count');
  if (countEl) countEl.textContent = String(selectedRunIds.size);
  const delBtn = document.getElementById('btn-runs-batch-del') as HTMLButtonElement | null;
  if (delBtn) {
    delBtn.disabled = selectedRunIds.size === 0;
    if (delBtn.dataset.confirmBatch === '1') {
      if (selectedRunIds.size === 0) resetRunsBatchConfirm();
      else delBtn.textContent = `确认删除 (${selectedRunIds.size})`;
    } else {
      delBtn.textContent = `删除已选 (${selectedRunIds.size})`;
    }
  }
}

function setRunsBatchMode(active: boolean) {
  runsBatchMode = active;
  if (!active) {
    selectedRunIds.clear();
    lastSelectedRunId = '';
  }
  resetRunsBatchConfirm();
  syncRunsBatchBar();
  renderRuns();
}

function resetGalleryBatchConfirm() {
  if (galleryBatchConfirmTimer) {
    clearTimeout(galleryBatchConfirmTimer);
    galleryBatchConfirmTimer = null;
  }
  const btn = document.getElementById('btn-gallery-batch-del') as HTMLButtonElement | null;
  if (btn) {
    btn.classList.remove('is-confirming');
    btn.dataset.confirmBatch = '0';
    btn.textContent = `删除已选 (${selectedGalleryIds.size})`;
  }
}

function syncGalleryBatchBar() {
  const validIds = new Set(state.galleryItems.map((it) => it.id));
  for (const id of Array.from(selectedGalleryIds)) {
    if (!validIds.has(id)) selectedGalleryIds.delete(id);
  }
  const bar = document.getElementById('gallery-batch-bar');
  const toggleBtn = document.getElementById('btn-gallery-batch');
  const strip = document.getElementById('gallery-strip');
  if (bar) bar.classList.toggle('hidden', !galleryBatchMode);
  if (toggleBtn) {
    toggleBtn.classList.toggle('is-attached', galleryBatchMode);
    toggleBtn.textContent = galleryBatchMode ? '退出批量' : '批量删除';
  }
  if (strip) strip.classList.toggle('is-batch-mode', galleryBatchMode);
  const countEl = document.getElementById('gallery-batch-count');
  if (countEl) countEl.textContent = String(selectedGalleryIds.size);
  const delBtn = document.getElementById('btn-gallery-batch-del') as HTMLButtonElement | null;
  if (delBtn) {
    delBtn.disabled = selectedGalleryIds.size === 0;
    if (delBtn.dataset.confirmBatch === '1') {
      if (selectedGalleryIds.size === 0) resetGalleryBatchConfirm();
      else delBtn.textContent = `确认删除 (${selectedGalleryIds.size})`;
    } else {
      delBtn.textContent = `删除已选 (${selectedGalleryIds.size})`;
    }
  }
}

function setGalleryBatchMode(active: boolean) {
  galleryBatchMode = active;
  if (!active) {
    selectedGalleryIds.clear();
    lastSelectedGalleryId = '';
  }
  resetGalleryBatchConfirm();
  syncGalleryBatchBar();
  updateGallerySelectionDom();
}

function updateGallerySelectionDom() {
  const strip = document.getElementById('gallery-strip');
  if (!strip) return;
  strip.classList.toggle('is-batch-mode', galleryBatchMode);
  strip.querySelectorAll('.run-card[data-gal]').forEach((el) => {
    const card = el as HTMLElement;
    const id = card.dataset.gal || '';
    const isSel = galleryBatchMode && selectedGalleryIds.has(id);
    card.classList.toggle('is-selected', isSel);
    const thumb = card.querySelector('.run-thumb');
    if (!thumb) return;
    let chk = thumb.querySelector('.batch-check') as HTMLElement | null;
    if (galleryBatchMode) {
      if (!chk) {
        chk = document.createElement('span');
        chk.className = 'batch-check';
        chk.setAttribute('aria-hidden', 'true');
        thumb.appendChild(chk);
      }
      chk.textContent = isSel ? '✓' : '';
    } else {
      chk?.remove();
    }
  });
}

function renderRuns() {
  const strip = $('runs-strip');
  const runs = state.runs;
  $('runs-counter').textContent = `${runs.length} 条`;
  const completedCount = runs.filter((r) => r.hasImage).length;
  $('btn-open-compare').toggleAttribute('disabled', completedCount < 1);

  syncActiveActionButtons();
  syncRunsBatchBar();

  if (runs.length === 0) {
    if (!strip.querySelector('.runs-empty')) {
      strip.innerHTML = `<div class="runs-empty">尚无跑图对比记录。载入工作流并点击底部「重跑当前配置」后，成图与 LoRA 差异会并排显示在这里。</div>`;
    }
    return;
  }

  strip.querySelector('.runs-empty')?.remove();
  const existingMap = new Map<string, HTMLElement>();
  strip.querySelectorAll(':scope > .run-card[data-run]').forEach((el) => {
    const htmlEl = el as HTMLElement;
    const rid = htmlEl.dataset.run;
    if (rid) existingMap.set(rid, htmlEl);
  });
  const keepIds = new Set(runs.map((r) => r.id));
  for (const [rid, el] of existingMap) {
    if (!keepIds.has(rid)) {
      el.remove();
      existingMap.delete(rid);
    }
  }

  runs.forEach((r, i) => {
    const isNew = !knownRunIds.has(r.id);
    if (isNew) knownRunIds.add(r.id);
    const sig = runCardSignature(r);
    let el = existingMap.get(r.id);
    if (!el) {
      el = createRunCardElement(r, isNew, sig);
      strip.insertBefore(el, strip.children[i] || null);
    } else if (el.dataset.sig !== sig) {
      const fresh = createRunCardElement(r, false, sig);
      el.replaceWith(fresh);
      el = fresh;
      existingMap.set(r.id, fresh);
    }
    if (strip.children[i] !== el) {
      strip.insertBefore(el, strip.children[i] || null);
    }
  });

  for (const r of runs) {
    if (r.hasImage && !cardThumbCache.has(`run:${r.id}`) && !runThumbPending.has(r.id)) {
      loadRunThumb(r.id);
    }
  }
}

function drainRunThumbQueue() {
  if (isSplitDragging()) return;
  while (runThumbFetchInFlight < 4 && runThumbFetchQueue.length > 0) {
    if (isSplitDragging()) return;
    const task = runThumbFetchQueue.shift()!;
    runThumbFetchInFlight++;
    task().finally(() => {
      runThumbFetchInFlight--;
      drainRunThumbQueue();
    });
  }
}

function paintRunCardThumb(runId: string, src: string) {
  const cardEl = document.querySelector(`.run-card[data-run="${CSS.escape(runId)}"]`) as HTMLElement | null;
  const thumb = cardEl?.querySelector('.run-thumb') as HTMLElement | null;
  if (thumb) {
    thumb.querySelector('.run-thumb-label')?.remove();
    let img = thumb.querySelector('img') as HTMLImageElement | null;
    if (img) {
      if (img.getAttribute('src') !== src) img.src = src;
      img.decoding = 'async';
    } else {
      img = document.createElement('img');
      img.decoding = 'async';
      img.src = src;
      img.alt = '成图';
      thumb.prepend(img);
    }
  }
  const runObj = state.runs.find((r) => r.id === runId);
  if (cardEl && runObj) cardEl.dataset.sig = runCardSignature(runObj);
}

function loadRunThumb(runId: string) {
  const thumbKey = `run:${runId}`;
  const cached = cardThumbCache.get(thumbKey);
  if (cached) {
    scheduleThumbPaint(() => paintRunCardThumb(runId, cached));
    return;
  }
  if (IS_WEB_MODE) {
    const url = runThumbUrl(runId);
    setCardThumbCached(thumbKey, url);
    scheduleThumbPaint(() => paintRunCardThumb(runId, url));
    return;
  }
  if (runThumbPending.has(runId)) return;
  runThumbPending.add(runId);
  runThumbFetchQueue.push(async () => {
    try {
      const res = await callTool<{ dataUri: string | null }>('app_get_image', {
        kind: 'run',
        id: runId,
        maxWidth: CARD_THUMB_W,
      });
      if (res.dataUri) {
        setCardThumbCached(thumbKey, res.dataUri);
        const uri = res.dataUri;
        scheduleThumbPaint(() => paintRunCardThumb(runId, uri));
      }
    } catch {
      // Retry on next render
    } finally {
      runThumbPending.delete(runId);
    }
  });
  drainRunThumbQueue();
}

async function loadRunFullImage(runId: string) {
  if (IS_WEB_MODE) {
    imageCache.set(runId, runImageUrl(runId));
    return;
  }
  if (imageCache.get(runId)) return;
  imageCache.set(runId, null);
  try {
    const res = await callTool<{ dataUri: string | null }>('app_get_image', { kind: 'run', id: runId });
    if (res.dataUri) {
      imageCache.set(runId, res.dataUri);
    } else {
      imageCache.delete(runId);
    }
  } catch {
    imageCache.delete(runId);
  }
}

function renderAll(animateStack = false) {
  renderStatus();
  renderPresets();
  renderStack(animateStack);
  renderSeedAndPrompt();
  renderRuns();
}

function ensurePolling() {
  const activeIds = state.runs.filter((r) => r.status === 'queued' || r.status === 'running').map((r) => r.id);
  if (activeIds.length === 0) {
    if (pollTimer) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
    return;
  }
  if (pollTimer) return;
  pollTimer = window.setTimeout(async () => {
    pollTimer = null;
    try {
      const ids = state.runs.filter((r) => r.status === 'queued' || r.status === 'running').map((r) => r.id);
      if (ids.length === 0) return;
      const res = await callTool<{ runs: RunRecord[] }>('app_poll_run', { runIds: ids });
      let anyJustCompleted = false;
      let anyChanged = false;
      for (const upd of res.runs || []) {
        const idx = state.runs.findIndex((r) => r.id === upd.id);
        if (idx >= 0) {
          const prev = state.runs[idx];
          if (prev.status !== 'completed' && upd.status === 'completed') {
            anyJustCompleted = true;
          }
          if (
            prev.status !== upd.status ||
            prev.hasImage !== upd.hasImage ||
            prev.durationMs !== upd.durationMs ||
            prev.error !== upd.error ||
            (prev.outputNodeCount || 0) !== (upd.outputNodeCount || 0)
          ) {
            anyChanged = true;
          }
          state.runs[idx] = upd;
        }
      }
      if (anyChanged) {
        renderRuns();
      }
      if (anyJustCompleted) {
        flashDone($('btn-rerun'));
        showToast('跑图完成，已加入对比记录');
        void loadGallery(false);
      }
    } catch {
      // Retry next cycle
    }
    ensurePolling();
  }, 1400);
}

// === Dialog helpers with shutter enter/exit ===
function openDialog(id: string) {
  openDropdowns.forEach((dd) => dd.close(true));
  const d = $<HTMLDialogElement>(id);
  d.classList.remove('is-closing');
  if (!d.open) d.showModal();
}

function closeDialog(id: string) {
  if (id === 'dlg-lib') libReplaceIdx = null;
  if (id === 'dlg-meta' && activeMetaPreviewUrl) {
    URL.revokeObjectURL(activeMetaPreviewUrl);
    activeMetaPreviewUrl = null;
  }
  const d = $<HTMLDialogElement>(id);
  if (!d.open || d.classList.contains('is-closing')) return;
  openDropdowns.forEach((dd) => dd.close(true));
  if (reducedMotion()) {
    d.close();
    return;
  }
  d.classList.add('is-closing');
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    d.classList.remove('is-closing');
    if (d.open) d.close();
  };
  d.addEventListener('animationend', finish, { once: true });
  window.setTimeout(finish, 220);
}

function renderLibrary(animate = false) {
  const replacingRow =
    libReplaceIdx !== null && state.draft.rows[libReplaceIdx] ? state.draft.rows[libReplaceIdx] : null;
  const libEyebrow = document.getElementById('lib-dlg-eyebrow');
  const libTitle = document.getElementById('lib-dlg-title');
  if (libEyebrow && libTitle) {
    if (replacingRow && libReplaceIdx !== null) {
      libEyebrow.textContent = `// REPLACE LORA · #${pad2(libReplaceIdx + 1)}`;
      libTitle.textContent = `替换 #${pad2(libReplaceIdx + 1)}：${displayName(replacingRow.id)}`;
    } else {
      libEyebrow.textContent = '// MODEL LIBRARY';
      libTitle.textContent = '本地 LoRA 模型库';
    }
  }
  const counts = new Map<string, number>();
  for (const l of state.loras) {
    const f = folderOf(l);
    counts.set(f, (counts.get(f) || 0) + 1);
  }
  const folders = ['ALL', ...Array.from(counts.keys()).sort((a, b) => a.localeCompare(b, 'zh-CN'))];
  $('lib-folders').innerHTML = folders
    .map((f) => {
      const cnt = f === 'ALL' ? state.loras.length : counts.get(f) || 0;
      const label = f === 'ALL' ? '全部' : f;
      return `<button class="ef-chip ${state.libFolder === f ? 'active' : ''}" data-folder="${esc(f)}" type="button">${esc(label)} ${cnt}</button>`;
    })
    .join('');

  $('lib-fav-only').classList.toggle('active', state.libFavOnly);
  const q = state.libSearch.trim().toLowerCase();
  const filtered = state.loras.filter((l) => {
    if (state.libFavOnly && !state.presets.fav.some((f) => sameLoraId(f, l))) return false;
    if (state.libFolder !== 'ALL' && folderOf(l) !== state.libFolder) return false;
    if (q && !l.toLowerCase().includes(q)) return false;
    return true;
  });

  const listEl = $('lib-list');
  if (filtered.length === 0) {
    listEl.innerHTML = `<div class="stack-empty">${state.online ? '没有匹配的 LoRA 模型。' : 'ComfyUI 当前离线，连接后将自动读取本地 models/loras 列表。'}</div>`;
    return;
  }

  const isInStack = (id: string) => state.draft.rows.some((r) => sameLoraId(r.id, id));
  const multiSlots =
    (state.activeWorkflow.loraSlots || []).length >= 2 && state.draft.loraMode === 'slot'
      ? (state.activeWorkflow.loraSlots || []).filter((s) => s.slotId !== state.draft.activeLoraSlotId)
      : [];
  const otherSlotLabel = (id: string): string => {
    if (multiSlots.length === 0) return '';
    const hit = multiSlots.find((s) => (state.draft.slotRows?.[s.slotId] || []).some((r) => sameLoraId(r.id, id)));
    return hit ? (hit.nodeId ? `已在 #${hit.nodeId}` : `已在 ${hit.title}`) : '';
  };

  listEl.innerHTML = filtered
    .slice(0, 120)
    .map((l) => {
      const isFav = state.presets.fav.some((f) => sameLoraId(f, l));
      const added = isInStack(l);
      const otherNote = !added ? otherSlotLabel(l) : '';
      const otherHtml = otherNote ? `<span class="lib-other-slot" title="此 LoRA 已存在于另一槽位">${esc(otherNote)}</span>` : '';
      const cov = coverCache.get(l);
      const covHtml = cov ? `<img src="${cov}" alt="" />` : `<span>LORA</span>`;
      let actionBtn: string;
      if (replacingRow) {
        if (sameLoraId(replacingRow.id, l)) {
          actionBtn = `<button class="ef-btn lib-in-stack" type="button" disabled title="当前正在替换的 LoRA">当前项</button>`;
        } else if (state.draft.rows.some((r, rIdx) => rIdx !== libReplaceIdx && sameLoraId(r.id, l))) {
          actionBtn = `<button class="ef-btn lib-in-stack" type="button" disabled title="该 LoRA 已存在于当前栈的其他位置">已在栈</button>`;
        } else {
          actionBtn = `<button class="ef-btn go lib-add-btn" data-lib-replace="${esc(l)}" type="button">替换为它</button>`;
        }
      } else {
        actionBtn = added
          ? `<button class="ef-btn lib-in-stack" data-lib-add="${esc(l)}" data-in-stack="1" type="button" title="点击从当前 LoRA 栈中移除"><span class="lib-lbl-idle">已在栈</span><span class="lib-lbl-hover">移出栈</span></button>`
          : `<button class="ef-btn go lib-add-btn" data-lib-add="${esc(l)}" data-in-stack="0" type="button">+ 加入</button>`;
      }
      return `
      <div class="lib-item">
        <div class="lib-cover" data-cover="${esc(l)}">${covHtml}</div>
        <div class="lib-meta">
          <div class="lib-name" title="${esc(l)}">${esc(displayName(l))}</div>
          <div class="lib-sub-row"><span class="lib-sub">${esc(folderOf(l))}</span>${otherHtml}</div>
        </div>
        <button class="ef-chip ${isFav ? 'active' : ''}" data-lib-fav="${esc(l)}" type="button" title="收藏">★</button>
        ${actionBtn}
      </div>`;
    })
    .join('');

  if (animate) staggerEnter(listEl, '.lib-item', 8);

  filtered.slice(0, 20).forEach((l) => {
    if (!coverCache.has(l) && state.online) {
      if (IS_WEB_MODE) {
        const url = loraImageUrl(l);
        coverCache.set(l, url);
        const box = listEl.querySelector(`.lib-cover[data-cover="${CSS.escape(l)}"]`);
        if (box) box.innerHTML = `<img loading="lazy" src="${url}" alt="" />`;
        return;
      }
      coverCache.set(l, null);
      callTool<{ dataUri: string | null }>('app_get_image', { kind: 'lora', id: l })
        .then((res) => {
          if (res.dataUri) {
            coverCache.set(l, res.dataUri);
            const box = listEl.querySelector(`.lib-cover[data-cover="${CSS.escape(l)}"]`);
            if (box) box.innerHTML = `<img src="${res.dataUri}" alt="" />`;
          }
        })
        .catch(() => coverCache.delete(l));
    }
  });
}

async function openSourceDialog() {
  openDialog('dlg-source');
  const filesEl = $('source-files');
  if (state.workflows.length === 0) {
    filesEl.innerHTML = `<div class="stack-empty">未扫描到工作流文件。</div>`;
  } else {
    filesEl.innerHTML = state.workflows
      .map((w) => {
        const key = `wf:${norm(w.path)}`;
        const isAtt = attachedSourceWorkflows.has(key) && canAttachToChat;
        const attLabel = IS_WEB_MODE ? '复制' : (isAtt ? '已附带' : '附带');
        return `
      <div class="src-item">
        <div class="src-meta">
          <div class="src-name">${esc(w.relPath)}</div>
          <div class="src-sub">${w.format === 'api' ? 'API 格式 · 可直接载入' : 'UI 格式 · 请导出 API 或从历史捕获'}</div>
        </div>
        <div class="src-actions">
          <button class="ef-btn${isAtt ? ' is-attached' : ''}" data-attach-wf="${esc(w.path)}" type="button">${attLabel}</button>
          <button class="ef-btn ${w.format === 'api' ? 'go' : ''}" data-load-wf="${esc(w.path)}" type="button" ${w.format !== 'api' ? 'disabled' : ''}>载入</button>
        </div>
      </div>`;
      })
      .join('');
    renderSourceAttachButtons();
    staggerEnter(filesEl, '.src-item', 8);
  }

  const histEl = $('source-history');
  if (!state.online) {
    histEl.innerHTML = `<div class="stack-empty">ComfyUI 当前离线。请先启动 ComfyUI，或切换到「工作区工作流」页签。</div>`;
    return;
  }
  histEl.innerHTML = `<div class="stack-empty">正在读取 ComfyUI 历史…</div>`;
  try {
    const res = await callTool<{ items: SourceHistoryItem[] }>('app_list_history');
    state.sourceHistory = res.items || [];
    if (state.sourceHistory.length === 0) {
      histEl.innerHTML = `<div class="stack-empty">ComfyUI 尚无执行历史记录。</div>`;
      return;
    }
    histEl.innerHTML = state.sourceHistory
      .map((h) => {
        const key = `hist:${h.promptId}`;
        const isAtt = attachedSourceWorkflows.has(key) && canAttachToChat;
        const attLabel = IS_WEB_MODE ? '复制' : (isAtt ? '已附带' : '附带');
        const passTag = h.hasGraph ? ` │ ${h.hasSecondPass ? '双采' : '单采'}` : '';
        return `
      <div class="src-item">
        <div class="src-meta">
          <div class="src-name">${esc(h.title)}</div>
          <div class="src-sub">${esc(h.status)}${passTag} │ LoRA ${h.loraCount} │ Seed ${h.seed >= 0 ? h.seed : '—'} │ 图 ${h.imageCount}</div>
        </div>
        <div class="src-actions">
          <button class="ef-btn${isAtt ? ' is-attached' : ''}" data-attach-hist="${esc(h.promptId)}" type="button">${attLabel}</button>
          <button class="ef-btn go" data-load-hist="${esc(h.promptId)}" type="button" ${!h.hasGraph ? 'disabled' : ''}>捕获</button>
        </div>
      </div>`;
      })
      .join('');
    renderSourceAttachButtons();
    staggerEnter(histEl, '.src-item', 8);
  } catch (err: any) {
    histEl.innerHTML = `<div class="stack-empty">读取失败：${esc(err?.message || err)}</div>`;
  }
}

const CMP_LABELS = ['A', 'B', 'C', 'D'] as const;

function applyCompareLayout() {
  const dlg = document.getElementById('dlg-compare');
  if (dlg) dlg.setAttribute('data-cmp-cols', String(cmpCount));
  document.querySelectorAll('#cmp-count-group button[data-cmp-count]').forEach((btn) => {
    const active = Number((btn as HTMLElement).dataset.cmpCount) === cmpCount;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
  document.querySelectorAll('.cmp-slot-c').forEach((el) => el.classList.toggle('hidden', cmpCount < 3));
  document.querySelectorAll('.cmp-slot-d').forEach((el) => el.classList.toggle('hidden', cmpCount < 4));
}

async function openCompareDialog(focusRunId?: string) {
  const runs = state.runs;
  if (runs.length === 0) return;
  const opts: DropdownOption[] = runs.map((r) => ({
    value: r.id,
    label: `#${pad2(r.index)} · ${r.presetName}`,
    meta: `Seed ${r.seed}`,
  }));
  const dds = [ddCmpA, ddCmpB, ddCmpC, ddCmpD];
  const picked: string[] = [];
  const firstId = focusRunId || runs[0].id;
  picked.push(firstId);
  for (let i = 1; i < 4; i++) {
    const next = runs.find((r) => !picked.includes(r.id))?.id || firstId;
    picked.push(next);
  }
  // Keep A as reference (previous/other) and B as focused run in 2-up mode
  const slotIds = [picked[1], picked[0], picked[2], picked[3]];
  dds.forEach((dd, i) => dd.setOptions(opts, slotIds[i]));
  applyCompareLayout();
  openDialog('dlg-compare');
  await renderComparePair();
}

async function renderComparePair() {
  const dds = [ddCmpA, ddCmpB, ddCmpC, ddCmpD];
  const vps = [vpCmpA, vpCmpB, vpCmpC, vpCmpD];
  const metaIds = ['cmp-meta-a', 'cmp-meta-b', 'cmp-meta-c', 'cmp-meta-d'];
  const activeCount = cmpCount;
  const selectedRuns = dds.slice(0, activeCount).map((dd) => state.runs.find((r) => r.id === dd.getValue()) || null);

  const paintBox = async (vp: ImageViewport, metaId: string, r: RunRecord | null) => {
    const meta = $(metaId);
    if (!r) {
      meta.textContent = '未选择';
      vp.setPlaceholder('无成图');
      return;
    }
    meta.textContent = `#${pad2(r.index)} │ Seed ${r.seed} │ ${r.durationMs ? (r.durationMs / 1000).toFixed(1) + 's' : r.status}`;
    if (!r.hasImage) {
      vp.setPlaceholder('无成图');
      return;
    }
    if (!imageCache.get(r.id)) {
      vp.setPlaceholder('载入中…');
      await loadRunFullImage(r.id);
    }
    const uri = imageCache.get(r.id);
    if (uri) vp.setImage(uri, `#${r.index}`);
    else vp.setPlaceholder('无法加载图片');
  };

  $('cmp-zoom-label').textContent = '100%';
  await Promise.all(selectedRuns.map((r, i) => paintBox(vps[i], metaIds[i], r)));
  requestAnimationFrame(() => {
    for (let i = 0; i < activeCount; i++) vps[i].recomputeLayout();
  });

  const maps = selectedRuns.map((r) => new Map((r?.rows || []).map((row) => [norm(row.id), row])));
  const allKeys = Array.from(new Set(maps.flatMap((m) => Array.from(m.keys()))));
  const headCols = selectedRuns
    .map((r, i) => `<th>${CMP_LABELS[i]}${r ? ` (#${pad2(r.index)})` : ''}</th>`)
    .join('');
  const trs = allKeys
    .map((k) => {
      const vals = maps.map((m) => {
        const entry = m.get(k);
        return entry ? (entry.on ? entry.w.toFixed(2) : 'OFF') : '—';
      });
      const changed = new Set(vals).size > 1;
      return `<tr class="${changed ? 'changed' : ''}"><td>${esc(displayName(k))}</td>${vals.map((v) => `<td>${v}</td>`).join('')}</tr>`;
    })
    .join('');
  $('cmp-diff-table').innerHTML = `<table class="ef-table"><thead><tr><th>LoRA</th>${headCols}</tr></thead><tbody>${trs || `<tr><td colspan="${activeCount + 1}">无 LoRA</td></tr>`}</tbody></table>`;
}

function restoreRun(runId: string) {
  const r = state.runs.find((x) => x.id === runId);
  if (!r) return;
  const isTempRun = Boolean(r.sweepGroup || r.isBaseline);
  if (isTempRun && state.selectedPresetIdx >= 0 && state.presets.presets[state.selectedPresetIdx]) {
    // Keep the active preset name when loading a temporary sweep or baseline run so Save never overwrites it
    state.draft.presetName = state.presets.presets[state.selectedPresetIdx].n;
  } else {
    state.draft.presetName = r.presetName;
    state.selectedPresetIdx = state.presets.presets.findIndex((p) => p.n === r.presetName);
  }
  state.draft.rows = structuredClone(r.rows);
  if (r.slotRows && typeof r.slotRows === 'object') {
    const slots = state.activeWorkflow.loraSlots || [];
    const match = slots.length >= 2 && slots.every((s) => Array.isArray(r.slotRows![s.slotId]));
    if (match) {
      state.draft.slotRows = structuredClone(r.slotRows);
      state.draft.loraMode = r.loraMode === 'merged' && state.activeWorkflow.canMergeSlots ? 'merged' : 'slot';
      if (state.draft.loraMode === 'slot') {
        const pickId =
          r.activeLoraSlotId && slots.some((s) => s.slotId === r.activeLoraSlotId)
            ? r.activeLoraSlotId
            : (state.draft.activeLoraSlotId && slots.some((s) => s.slotId === state.draft.activeLoraSlotId)
                ? state.draft.activeLoraSlotId
                : slots[slots.length - 1].slotId);
        state.draft.activeLoraSlotId = pickId;
        state.draft.rows = structuredClone(state.draft.slotRows[pickId]);
      }
    }
  }
  state.draft.seed = r.seed;
  state.draft.lockSeed = true;
  if (r.fullPrompt) state.draft.prompt = r.fullPrompt;
  if (typeof r.negativePrompt === 'string') state.draft.negativePrompt = r.negativePrompt;
  recomputePresetDirty();
  renderAll(true);
  scheduleSyncDraft();
  showToast(`已恢复 #${pad2(r.index)} 的配置与种子`);
}

function buildContextSummary(): string {
  const slots = state.activeWorkflow.loraSlots || [];
  let slotLine = '';
  if (slots.length >= 2) {
    if (state.draft.loraMode === 'merged') {
      slotLine = `\n槽位模式：全部合并（${slots.length} 个 LoRA 节点）`;
    } else {
      const active = slots.find((s) => s.slotId === state.draft.activeLoraSlotId) || slots[slots.length - 1];
      const others = slots.filter((s) => s.slotId !== active.slotId).map((s) => s.label).join('、');
      slotLine = `\n当前槽位：${active.label}${others ? `（保留：${others}）` : ''}`;
    }
  }
  const active = state.draft.rows
    .filter((r) => r.on && r.w !== 0)
    .map((r) => `- ${displayName(r.id)}: ${r.w.toFixed(2)}`)
    .join('\n');
  const latest = state.runs[0];
  const latestInfo = latest
    ? `\n最新跑图：#${pad2(latest.index)} (${latest.status}) | Seed ${latest.seed}${latest.localOutputPath ? ` | 文件：${latest.localOutputPath}` : ''}`
    : '';
  return `STRATA Studio 当前调试配置\n工作流：${state.activeWorkflow.title} (${state.activeWorkflow.loraNodeLabel})${slotLine}\n预设：${state.draft.presetName}\n种子：${state.draft.seed} (${state.draft.lockSeed ? '已锁定' : '随机'})\n启用 LoRA：\n${active || '- （无）'}${latestInfo}`;
}

function applyOneSplit(
  container: HTMLElement | null,
  cssVar: string,
  ratio: number | null,
  minLeft: number,
  minRight: number,
) {
  if (!container) return;
  if (ratio === null || !Number.isFinite(ratio)) {
    container.style.removeProperty(cssVar);
    return;
  }
  const total = container.clientWidth;
  if (total < 960) return;
  const px = Math.round(Math.max(minLeft, Math.min(total - minRight - 6, total * ratio)));
  container.style.setProperty(cssVar, `${px}px`);
}

function localDateStr(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatDateChipLabel(dateStr: string): string {
  if (dateStr === localDateStr(0)) return '今天';
  if (dateStr === localDateStr(-1)) return '昨天';
  return dateStr.length >= 10 ? dateStr.slice(5) : dateStr;
}

function drainGalleryFetchQueue() {
  if (isSplitDragging()) return;
  while (galleryFetchInFlight < 4 && galleryFetchQueue.length > 0) {
    if (isSplitDragging()) return;
    const task = galleryFetchQueue.shift()!;
    galleryFetchInFlight++;
    task().finally(() => {
      galleryFetchInFlight--;
      drainGalleryFetchQueue();
    });
  }
}

const galleryThumbPending = new Set<string>();

function loadGalleryThumb(thumbEl: HTMLElement) {
  const gid = thumbEl.dataset.galThumb || '';
  const it = state.galleryItems.find((x) => x.id === gid);
  if (!it) return;
  const paintLiveImg = (src: string) => {
    const liveBox = document.querySelector(`#gallery-strip .run-thumb[data-gal-thumb="${CSS.escape(it.id)}"]`) as HTMLElement | null;
    if (!liveBox) return;
    liveBox.querySelector('.run-thumb-label')?.remove();
    let img = liveBox.querySelector('img') as HTMLImageElement | null;
    if (!img) {
      img = document.createElement('img');
      img.decoding = 'async';
      img.alt = it.title;
      liveBox.prepend(img);
    }
    if (img.getAttribute('src') !== src) img.src = src;
    img.decoding = 'async';
  };
  if (it.localPath) {
    const fullPath = it.localPath;
    const thumbKey = `path:${fullPath}`;
    if (IS_WEB_MODE) {
      const url = atlasThumbUrl(fullPath);
      setCardThumbCached(thumbKey, url);
      scheduleThumbPaint(() => paintLiveImg(url));
      return;
    }
    const cachedThumb = cardThumbCache.get(thumbKey);
    if (cachedThumb) {
      scheduleThumbPaint(() => paintLiveImg(cachedThumb));
      return;
    }
    if (galleryThumbPending.has(thumbKey)) return;
    galleryThumbPending.add(thumbKey);
    galleryFetchQueue.push(async () => {
      try {
        const res = await callTool<{ dataUri: string }>('app_get_atlas_image', {
          path: fullPath,
          maxWidth: CARD_THUMB_W,
        });
        if (res.dataUri) {
          setCardThumbCached(thumbKey, res.dataUri);
          const uri = res.dataUri;
          scheduleThumbPaint(() => paintLiveImg(uri));
        }
      } catch {
        // Retry on next render
      } finally {
        galleryThumbPending.delete(thumbKey);
      }
    });
    drainGalleryFetchQueue();
  } else if (it.comfyImage) {
    const ref = it.comfyImage;
    const key = comfyImgKey(ref);
    const thumbKey = `comfy:${key}`;
    if (IS_WEB_MODE) {
      const url = comfyThumbUrl(ref);
      setCardThumbCached(thumbKey, url);
      scheduleThumbPaint(() => paintLiveImg(url));
      return;
    }
    const cachedThumb = cardThumbCache.get(thumbKey);
    if (cachedThumb) {
      scheduleThumbPaint(() => paintLiveImg(cachedThumb));
      return;
    }
    if (galleryThumbPending.has(thumbKey)) return;
    galleryThumbPending.add(thumbKey);
    galleryFetchQueue.push(async () => {
      try {
        const res = await callTool<{ dataUri: string }>('app_get_comfy_image', {
          filename: ref.filename,
          subfolder: ref.subfolder || '',
          type: (ref.type as 'output' | 'temp' | 'input') || 'output',
          maxWidth: CARD_THUMB_W,
        });
        if (res.dataUri) {
          setCardThumbCached(thumbKey, res.dataUri);
          const uri = res.dataUri;
          scheduleThumbPaint(() => paintLiveImg(uri));
        }
      } catch {
        // Retry on next render
      } finally {
        galleryThumbPending.delete(thumbKey);
      }
    });
    drainGalleryFetchQueue();
  }
}

function buildGalleryAttachItem(it: GalleryItem) {
  const passText = it.hasGraph ? (it.hasSecondPass ? '双采' : '单采') : '无工作流元数据';
  const lines = [
    `STRATA 跑图记录 · ${it.title}`,
    `日期：${it.date} ${it.timeText} │ 来源：${it.source === 'local' ? '本地输出' : 'ComfyUI 历史'}`,
  ];
  if (it.localPath) lines.push(`图片文件：${it.localPath}`);
  if (it.promptId) lines.push(`promptId：${it.promptId}`);
  if (it.hasGraph) {
    lines.push(`Seed：${it.seed >= 0 ? it.seed : '—'} │ LoRA：${it.loraCount} │ 结构：${passText}`);
  }
  return {
    label: `跑图: ${it.title.slice(0, 20)}`,
    description: `${it.date} ${it.timeText}${it.hasGraph ? ` · ${passText} · LoRA ${it.loraCount}` : ''}`,
    text: lines.join('\n'),
  };
}

async function loadGallery(resetPage = false) {
  if (resetPage) state.galleryPage = 1;
  state.galleryLoading = true;
  try {
    const res = await callTool<{
      totalAll: number;
      totalFiltered: number;
      page: number;
      pageSize: number;
      totalPages: number;
      dates: Array<{ date: string; count: number }>;
      items: GalleryItem[];
    }>('app_list_gallery', {
      date: state.galleryDate === 'ALL' ? undefined : state.galleryDate,
      search: state.gallerySearch.trim() || undefined,
      page: state.galleryPage,
      pageSize: 18,
    });
    state.galleryTotalAll = res.totalAll || 0;
    state.galleryTotalFiltered = res.totalFiltered || 0;
    state.galleryPage = res.page || 1;
    state.galleryTotalPages = res.totalPages || 1;
    state.galleryDates = Array.isArray(res.dates) ? res.dates : [];
    state.galleryItems = Array.isArray(res.items) ? res.items : [];
    if (state.galleryDate !== 'ALL' && !state.galleryDates.some((d) => d.date === state.galleryDate)) {
      state.galleryDate = 'ALL';
    }
  } catch (err: any) {
    if (resetPage) showToast(err?.message || '读取跑图记录失败');
  } finally {
    state.galleryLoading = false;
    renderGallery();
  }
}

function renderGallery() {
  const counter = document.getElementById('gallery-counter');
  if (counter) {
    const filtered = state.galleryDate !== 'ALL' || Boolean(state.gallerySearch.trim());
    counter.textContent = filtered
      ? `${state.galleryTotalFiltered} / ${state.galleryTotalAll} 张`
      : `${state.galleryTotalAll} 张`;
  }

  const chipsEl = document.getElementById('gallery-date-chips');
  if (chipsEl) {
    const topDates = state.galleryDates.slice(0, 5);
    chipsEl.innerHTML = [
      `<button class="ef-chip${state.galleryDate === 'ALL' ? ' active' : ''}" data-gdate="ALL" type="button">全部 ${state.galleryTotalAll}</button>`,
      ...topDates.map(
        (d) =>
          `<button class="ef-chip${state.galleryDate === d.date ? ' active' : ''}" data-gdate="${esc(d.date)}" type="button" title="${esc(d.date)}">${esc(formatDateChipLabel(d.date))} ${d.count}</button>`,
      ),
    ].join('');
  }

  if (ddGalleryDate) {
    const opts: DropdownOption[] = [
      { value: 'ALL', label: `全部日期（${state.galleryTotalAll}）` },
      ...state.galleryDates.map((d) => ({
        value: d.date,
        label: `${d.date}${d.date === localDateStr(0) ? ' · 今天' : d.date === localDateStr(-1) ? ' · 昨天' : ''}`,
        meta: `${d.count} 张`,
      })),
    ];
    ddGalleryDate.setOptions(opts, state.galleryDate);
  }

  const pager = document.getElementById('gallery-pager');
  if (pager) {
    pager.classList.toggle('hidden', state.galleryTotalPages <= 1);
    const info = document.getElementById('gallery-page-info');
    if (info) info.textContent = `${state.galleryPage} / ${state.galleryTotalPages}（共 ${state.galleryTotalFiltered} 张）`;
    document.getElementById('gallery-prev')?.toggleAttribute('disabled', state.galleryPage <= 1);
    document.getElementById('gallery-next')?.toggleAttribute('disabled', state.galleryPage >= state.galleryTotalPages);
  }

  const strip = document.getElementById('gallery-strip');
  if (!strip) return;

  if (galleryObserver) {
    galleryObserver.disconnect();
    galleryObserver = null;
  }
  deferredGalleryCards.clear();

  if (state.galleryItems.length === 0) {
    strip.innerHTML = `<div class="runs-empty">${state.galleryLoading ? '正在扫描跑图记录…' : '暂无符合条件的跑图记录。'}</div>`;
    syncGalleryBatchBar();
    return;
  }

  syncGalleryBatchBar();
  strip.innerHTML = state.galleryItems
    .map((it) => {
      const dateBadge = state.galleryDate === 'ALL' ? `${it.date.slice(5)} ${it.timeText}` : it.timeText;
      const rightBadge = it.imageCount > 1
        ? `<span class="run-badge sweep">图 ${it.imageCount}</span>`
        : (it.source === 'history' ? `<span class="run-badge sweep">历史</span>` : '');
      const passBadge = it.skippedSecondPass
        ? `<span class="run-badge fast">一采</span>`
        : (it.hasGraph ? `<span class="run-badge gal-badge-pass">${it.hasSecondPass ? '双采' : '单采'}</span>` : '');
      const thumbKey = it.localPath
        ? `path:${it.localPath}`
        : (it.comfyImage ? `comfy:${comfyImgKey(it.comfyImage)}` : '');
      const cached = thumbKey ? cardThumbCache.get(thumbKey) : null;
      const thumbInner = cached
        ? `<img decoding="async" src="${cached}" alt="${esc(it.title)}" />`
        : `<span class="run-thumb-label">载入中…</span>`;
      const metaLine = it.hasGraph
        ? `Seed ${it.seed >= 0 ? it.seed : '—'} │ LoRA ${it.loraCount}`
        : `${it.date} │ 无工作流元数据`;
      const canCapture = Boolean(it.hasGraph || it.promptId);
      const fullPassBtn = it.skippedSecondPass && state.activeWorkflow.hasSecondPass
        ? `<button class="ef-btn go" data-gact="fullpass" data-gid="${esc(it.id)}" type="button" title="用相同种子与 LoRA 跑完整二采放大">二采精出</button>`
        : '';
      const attKey = `gal:${it.id}`;
      const isAtt = attachedSourceWorkflows.has(attKey) && canAttachToChat;
      const attachBtn = !IS_WEB_MODE && canAttachToChat
        ? `<button class="ef-btn${isAtt ? ' is-attached' : ''}" data-gact="attach" data-gid="${esc(it.id)}" type="button">${isAtt ? '已附带' : '附带'}</button>`
        : '';
      const hasFlowTarget = Boolean(it.runId || it.promptId);
      const isSel = galleryBatchMode && selectedGalleryIds.has(it.id);
      const checkHtml = galleryBatchMode
        ? `<span class="batch-check" aria-hidden="true">${isSel ? '✓' : ''}</span>`
        : '';
      return `
      <article class="run-card${isSel ? ' is-selected' : ''}" data-gal="${esc(it.id)}">
        <div class="run-thumb" data-gal-thumb="${esc(it.id)}" data-gact="preview" data-gid="${esc(it.id)}" title="点击放大检视">
          ${thumbInner}
          <span class="run-badge">${esc(dateBadge)}</span>
          ${rightBadge}
          ${passBadge}
          ${checkHtml}
        </div>
        <div class="run-info">
          <div class="run-title" title="${esc(it.filename)}">${esc(it.title)}</div>
          <div class="fields">${esc(metaLine)}</div>
          <div class="run-actions">
            <button class="ef-btn go grow" data-gact="capture" data-gid="${esc(it.id)}" ${canCapture ? `data-hover-menu="capture" data-hsrc="gal" data-hid="${esc(it.id)}"` : 'disabled'} type="button" title="${canCapture ? '点击捕获全部；悬停可选择仅捕获 LoRA / 提示词 / 种子' : '此图片不包含可捕获的工作流信息'}">捕获<span class="btn-caret" aria-hidden="true">▾</span></button>
            ${fullPassBtn}
            <button class="ef-btn" data-gact="flow" data-gid="${esc(it.id)}" type="button" ${hasFlowTarget ? '' : 'disabled'} title="${hasFlowTarget ? '查看流程与各节点出图' : '无关联 ComfyUI 运行记录'}">流程</button>
            <button class="ef-btn" data-gact="saveas" data-gid="${esc(it.id)}" type="button" title="将原图另存到本地">另存为</button>
            <button class="ef-btn" data-gact="copyimg" data-gid="${esc(it.id)}" type="button" title="复制原图到剪贴板">复制图片</button>
            <button class="ef-btn" data-gact="copymeta" data-gid="${esc(it.id)}" data-hover-menu="copy" data-hsrc="gal" data-hid="${esc(it.id)}" type="button" title="点击复制图片元数据；悬停可选择复制提示词 / LoRA / 工作流 JSON / 文件">复制元数据<span class="btn-caret" aria-hidden="true">▾</span></button>
            ${attachBtn}
            <button class="ef-btn" data-gact="collect" data-gid="${esc(it.id)}" type="button" title="收入构图模范库">收模范</button>
            <button class="ef-btn danger" data-gact="delete" data-gid="${esc(it.id)}" type="button" title="删除此跑图记录（本地文件移入回收站）">删除</button>
          </div>
        </div>
      </article>`;
    })
    .join('');

  renderSourceAttachButtons();

  const cards = Array.from(strip.querySelectorAll('.run-card[data-gal]')) as HTMLElement[];
  if (typeof IntersectionObserver !== 'undefined') {
    galleryObserver = new IntersectionObserver(
      (entries) => {
        for (const ent of entries) {
          if (!ent.isIntersecting) continue;
          const card = ent.target as HTMLElement;
          galleryObserver?.unobserve(card);
          if (isSplitDragging()) {
            deferredGalleryCards.add(card);
            continue;
          }
          const thumb = card.querySelector('.run-thumb[data-gal-thumb]') as HTMLElement | null;
          if (thumb) loadGalleryThumb(thumb);
        }
      },
      {
        root: window.innerWidth >= 960
          ? (strip.closest('.runs-pane-body') || strip.closest('.runs-gallery-pane'))
          : strip.closest('.studio-main'),
        rootMargin: '160px',
      },
    );
    cards.forEach((c) => galleryObserver!.observe(c));
  } else {
    cards.slice(0, 8).forEach((c) => {
      if (isSplitDragging()) {
        deferredGalleryCards.add(c);
        return;
      }
      const thumb = c.querySelector('.run-thumb[data-gal-thumb]') as HTMLElement | null;
      if (thumb) loadGalleryThumb(thumb);
    });
  }
}

function clampGridCols(v: unknown, fallback = 4): number {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n < 3 || n > 6) return fallback;
  return n;
}

function applyGridDensity() {
  const runsStrip = document.getElementById('runs-strip');
  if (runsStrip) runsStrip.style.setProperty('--grid-cols', String(state.runsCols));
  document.querySelectorAll('#runs-density .density-btn').forEach((el) => {
    const active = Number((el as HTMLElement).dataset.cols) === state.runsCols;
    el.classList.toggle('active', active);
    el.setAttribute('aria-pressed', String(active));
  });

  const galleryStrip = document.getElementById('gallery-strip');
  if (galleryStrip) galleryStrip.style.setProperty('--grid-cols', String(state.galleryCols));
  document.querySelectorAll('#gallery-density .density-btn').forEach((el) => {
    const active = Number((el as HTMLElement).dataset.cols) === state.galleryCols;
    el.classList.toggle('active', active);
    el.setAttribute('aria-pressed', String(active));
  });
}

function applyPaneCollapse() {
  const paneRuns = document.querySelector('.pane-runs') as HTMLElement | null;
  if (!paneRuns) return;
  const cmpCollapsed = Boolean(state.compareCollapsed);
  const galCollapsed = Boolean(state.galleryCollapsed);
  paneRuns.classList.toggle('is-compare-collapsed', cmpCollapsed);
  paneRuns.classList.toggle('is-gallery-collapsed', galCollapsed);

  const cmpBtn = document.getElementById('btn-collapse-compare') as HTMLButtonElement | null;
  if (cmpBtn) {
    cmpBtn.classList.toggle('is-collapsed', cmpCollapsed);
    cmpBtn.setAttribute('aria-expanded', String(!cmpCollapsed));
    cmpBtn.title = cmpCollapsed ? '展开对比记录' : '折叠对比记录到底部';
    const lbl = cmpBtn.querySelector('.pane-collapse-label');
    if (lbl) lbl.textContent = cmpCollapsed ? '展开' : '折叠';
  }
  const cmpHead = paneRuns.querySelector('.runs-compare-pane > .runs-pane-header') as HTMLElement | null;
  if (cmpHead) cmpHead.title = cmpCollapsed ? '点击展开对比记录' : '';

  const galBtn = document.getElementById('btn-collapse-gallery') as HTMLButtonElement | null;
  if (galBtn) {
    galBtn.classList.toggle('is-collapsed', galCollapsed);
    galBtn.setAttribute('aria-expanded', String(!galCollapsed));
    galBtn.title = galCollapsed ? '展开跑图记录' : '折叠跑图记录到底部';
    const lbl = galBtn.querySelector('.pane-collapse-label');
    if (lbl) lbl.textContent = galCollapsed ? '展开' : '折叠';
  }
  const galHead = paneRuns.querySelector('.runs-gallery-pane > .runs-pane-header') as HTMLElement | null;
  if (galHead) galHead.title = galCollapsed ? '点击展开跑图记录' : '';

  if (!cmpCollapsed && !galCollapsed) {
    applySplitWidths();
  }
}

function togglePaneCollapse(target: 'compare' | 'gallery') {
  if (target === 'compare') {
    state.compareCollapsed = !state.compareCollapsed;
    if (state.compareCollapsed && runsBatchMode) setRunsBatchMode(false);
  } else {
    state.galleryCollapsed = !state.galleryCollapsed;
    if (state.galleryCollapsed && galleryBatchMode) setGalleryBatchMode(false);
  }
  applyPaneCollapse();
  callTool('app_save_settings', {
    compareCollapsed: state.compareCollapsed,
    galleryCollapsed: state.galleryCollapsed,
  }).catch(() => {});
}

function applySplitWidths() {
  applyOneSplit(document.querySelector('main.studio-main') as HTMLElement | null, '--split-lora-w', state.splitLora, 320, 320);
  applyOneSplit(document.getElementById('comp-curated-view'), '--split-comp-w', state.splitComp, 280, 340);
  const flowSplit = document.getElementById('flow-split');
  if (flowSplit && flowSplit.classList.contains('has-previs')) {
    applyOneSplit(flowSplit, '--split-flow-w', state.splitFlow, 280, 320);
  }
  const runsPane = document.querySelector('.pane-runs') as HTMLElement | null;
  if (runsPane) {
    if (state.splitRuns === null || !Number.isFinite(state.splitRuns)) {
      runsPane.style.removeProperty('--split-runs-h');
    } else if (window.innerWidth >= 960) {
      const totalH = runsPane.clientHeight;
      if (totalH >= 320) {
        const px = Math.round(Math.max(120, Math.min(totalH - 160 - 6, totalH * state.splitRuns)));
        runsPane.style.setProperty('--split-runs-h', `${px}px`);
      }
    } else {
      const px = Math.round(Math.max(140, Math.min(720, Math.round(800 * state.splitRuns))));
      runsPane.style.setProperty('--split-runs-h', `${px}px`);
    }
  }
}

function wireVerticalSplitter(opts: {
  handleId: string;
  container: HTMLElement | null;
  cssVar: string;
  stateKey: 'splitRuns';
}) {
  const handle = document.getElementById(opts.handleId);
  const container = opts.container;
  if (!handle || !container) return;

  let dragging = false;
  let pointerId = -1;
  let lastRatio: number | null = null;
  let dragTotal = 0;
  let dragIsWide = true;
  let dragStartClient = 0;
  let dragStartSize = 0;
  let lastAppliedPx = -1;
  let pendingDelta = 0;
  let rafId: number | null = null;

  const applyPxWithTotal = (rawTopPx: number, total: number, isWide: boolean): number | null => {
    if (isWide) {
      if (total < 320) return null;
      const clamped = Math.round(Math.max(120, Math.min(total - 160 - 6, rawTopPx)));
      if (clamped !== lastAppliedPx) {
        container.style.setProperty(opts.cssVar, `${clamped}px`);
        lastAppliedPx = clamped;
      }
      const ratio = Math.round(Math.max(0.18, Math.min(0.82, clamped / total)) * 1000) / 1000;
      state[opts.stateKey] = ratio;
      return ratio;
    }
    const clamped = Math.round(Math.max(140, Math.min(720, rawTopPx)));
    if (clamped !== lastAppliedPx) {
      container.style.setProperty(opts.cssVar, `${clamped}px`);
      lastAppliedPx = clamped;
    }
    const ratio = Math.round(Math.max(0.18, Math.min(0.82, clamped / 800)) * 1000) / 1000;
    state[opts.stateKey] = ratio;
    return ratio;
  };

  const setPx = (rawTopPx: number): number | null => {
    lastAppliedPx = -1;
    const isWide = window.innerWidth >= 960;
    return applyPxWithTotal(rawTopPx, container.clientHeight, isWide);
  };

  const flushFrame = () => {
    rafId = null;
    if (!dragging) return;
    lastRatio = applyPxWithTotal(dragStartSize + pendingDelta, dragTotal, dragIsWide);
  };

  const finishDrag = () => {
    if (!dragging) return;
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
      lastRatio = applyPxWithTotal(dragStartSize + pendingDelta, dragTotal, dragIsWide);
    }
    dragging = false;
    handle.classList.remove('is-dragging');
    document.body.classList.remove('is-resizing-v');
    try {
      if (pointerId >= 0 && handle.hasPointerCapture(pointerId)) {
        handle.releasePointerCapture(pointerId);
      }
    } catch {
      // Ignore
    }
    pointerId = -1;
    lastAppliedPx = -1;
    endSplitDrag();
    if (lastRatio !== null) {
      const ratioToSave = lastRatio;
      lastRatio = null;
      callTool('app_save_settings', { [opts.stateKey]: ratioToSave }).catch(() => {});
    }
  };

  handle.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    dragging = true;
    pointerId = e.pointerId;
    beginSplitDrag();
    dragIsWide = window.innerWidth >= 960;
    dragTotal = container.clientHeight;
    const containerRect = container.getBoundingClientRect();
    const handleRect = handle.getBoundingClientRect();
    dragStartSize = handleRect.top - containerRect.top;
    dragStartClient = e.clientY;
    lastAppliedPx = Math.round(dragStartSize);
    pendingDelta = 0;
    handle.classList.add('is-dragging');
    document.body.classList.add('is-resizing-v');
    handle.setPointerCapture(e.pointerId);
  });

  handle.addEventListener('pointermove', (e) => {
    if (!dragging || e.pointerId !== pointerId) return;
    pendingDelta = e.clientY - dragStartClient;
    if (rafId === null) {
      rafId = requestAnimationFrame(flushFrame);
    }
  });

  handle.addEventListener('pointerup', finishDrag);
  handle.addEventListener('pointercancel', finishDrag);

  handle.addEventListener('dblclick', () => {
    state[opts.stateKey] = null;
    applySplitWidths();
    callTool('app_save_settings', { [opts.stateKey]: null }).catch(() => {});
    showToast('已重置上下分屏比例');
  });

  handle.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const curTop = handle.getBoundingClientRect().top - container.getBoundingClientRect().top;
      const next = setPx(curTop + (e.key === 'ArrowDown' ? 28 : -28));
      if (next !== null) {
        callTool('app_save_settings', { [opts.stateKey]: next }).catch(() => {});
      }
    } else if (e.key === 'Home' || e.key === 'Enter') {
      e.preventDefault();
      state[opts.stateKey] = null;
      applySplitWidths();
      callTool('app_save_settings', { [opts.stateKey]: null }).catch(() => {});
      showToast('已重置上下分屏比例');
    }
  });
}

function wireSplitter(opts: {
  handleId: string;
  container: HTMLElement | null;
  cssVar: string;
  stateKey: 'splitLora' | 'splitComp' | 'splitFlow';
  minLeft: number;
  minRight: number;
}) {
  const handle = document.getElementById(opts.handleId);
  const container = opts.container;
  if (!handle || !container) return;

  let dragging = false;
  let pointerId = -1;
  let lastRatio: number | null = null;
  let dragTotal = 0;
  let dragStartClient = 0;
  let dragStartSize = 0;
  let lastAppliedPx = -1;
  let pendingDelta = 0;
  let rafId: number | null = null;

  const applyPxWithTotal = (rawLeftPx: number, total: number): number | null => {
    if (total < 960) return null;
    const clamped = Math.round(Math.max(opts.minLeft, Math.min(total - opts.minRight - 6, rawLeftPx)));
    if (clamped !== lastAppliedPx) {
      container.style.setProperty(opts.cssVar, `${clamped}px`);
      lastAppliedPx = clamped;
    }
    const ratio = Math.round(Math.max(0.18, Math.min(0.78, clamped / total)) * 1000) / 1000;
    state[opts.stateKey] = ratio;
    return ratio;
  };

  const setPx = (rawLeftPx: number): number | null => {
    lastAppliedPx = -1;
    return applyPxWithTotal(rawLeftPx, container.clientWidth);
  };

  const flushFrame = () => {
    rafId = null;
    if (!dragging) return;
    lastRatio = applyPxWithTotal(dragStartSize + pendingDelta, dragTotal);
  };

  const finishDrag = () => {
    if (!dragging) return;
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
      lastRatio = applyPxWithTotal(dragStartSize + pendingDelta, dragTotal);
    }
    dragging = false;
    handle.classList.remove('is-dragging');
    document.body.classList.remove('is-resizing');
    try {
      if (pointerId >= 0 && handle.hasPointerCapture(pointerId)) {
        handle.releasePointerCapture(pointerId);
      }
    } catch {
      // Ignore
    }
    pointerId = -1;
    lastAppliedPx = -1;
    endSplitDrag();
    if (lastRatio !== null) {
      const ratioToSave = lastRatio;
      lastRatio = null;
      callTool('app_save_settings', { [opts.stateKey]: ratioToSave }).catch(() => {});
    }
  };

  handle.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const total = container.clientWidth;
    if (total < 960) return;
    e.preventDefault();
    dragging = true;
    pointerId = e.pointerId;
    beginSplitDrag();
    dragTotal = total;
    const containerRect = container.getBoundingClientRect();
    const handleRect = handle.getBoundingClientRect();
    dragStartSize = handleRect.left - containerRect.left;
    dragStartClient = e.clientX;
    lastAppliedPx = Math.round(dragStartSize);
    pendingDelta = 0;
    handle.classList.add('is-dragging');
    document.body.classList.add('is-resizing');
    handle.setPointerCapture(e.pointerId);
  });

  handle.addEventListener('pointermove', (e) => {
    if (!dragging || e.pointerId !== pointerId) return;
    pendingDelta = e.clientX - dragStartClient;
    if (rafId === null) {
      rafId = requestAnimationFrame(flushFrame);
    }
  });

  handle.addEventListener('pointerup', finishDrag);
  handle.addEventListener('pointercancel', finishDrag);

  handle.addEventListener('dblclick', () => {
    state[opts.stateKey] = null;
    applySplitWidths();
    callTool('app_save_settings', { [opts.stateKey]: null }).catch(() => {});
    showToast('已重置分屏比例');
  });

  handle.addEventListener('keydown', (e) => {
    const total = container.clientWidth;
    if (total < 960) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const curLeft = handle.getBoundingClientRect().left - container.getBoundingClientRect().left;
      const next = setPx(curLeft + (e.key === 'ArrowRight' ? 24 : -24));
      if (next !== null) {
        callTool('app_save_settings', { [opts.stateKey]: next }).catch(() => {});
      }
    } else if (e.key === 'Home' || e.key === 'Enter') {
      e.preventDefault();
      state[opts.stateKey] = null;
      applySplitWidths();
      callTool('app_save_settings', { [opts.stateKey]: null }).catch(() => {});
      showToast('已重置分屏比例');
    }
  });
}

function triggerBrowserDownload(url: string, filename: string) {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename || 'image.png';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function sourceDownloadUrl(src: ImageActionSource): string | null {
  if (src.imagePath) return `${atlasImageUrl(src.imagePath)}&download=1`;
  if (src.comfyImageRef) return `${comfyImageUrl(src.comfyImageRef)}&download=1`;
  if (src.directDataUri) return src.directDataUri;
  return null;
}

async function convertBlobToPng(blob: Blob): Promise<Blob> {
  if (blob.type === 'image/png') return blob;
  const objUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('图片解码失败'));
      el.src = objUrl;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || 1;
    canvas.height = img.naturalHeight || 1;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法创建画布');
    ctx.drawImage(img, 0, 0);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((out) => {
        if (out) resolve(out);
        else reject(new Error('PNG 转换失败'));
      }, 'image/png');
    });
  } finally {
    URL.revokeObjectURL(objUrl);
  }
}

async function copyImageSourceViaBrowser(src: ImageActionSource): Promise<void> {
  if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
    throw new Error('当前环境不支持浏览器图片剪贴板写入');
  }
  let blob: Blob;
  if (src.directDataUri) {
    const resp = await fetch(src.directDataUri);
    blob = await resp.blob();
  } else if (IS_WEB_MODE) {
    const url = src.imagePath
      ? atlasImageUrl(src.imagePath)
      : (src.comfyImageRef ? comfyImageUrl(src.comfyImageRef) : '');
    if (!url) throw new Error('无可用图片来源');
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`读取图片失败 (HTTP ${resp.status})`);
    blob = await resp.blob();
  } else {
    let dataUri = '';
    if (src.imagePath) {
      const res = await callTool<{ dataUri: string }>('app_get_atlas_image', { path: src.imagePath });
      dataUri = res.dataUri || '';
    } else if (src.comfyImageRef) {
      const res = await callTool<{ dataUri: string }>('app_get_comfy_image', {
        filename: src.comfyImageRef.filename,
        subfolder: src.comfyImageRef.subfolder || '',
        type: (src.comfyImageRef.type as 'output' | 'temp' | 'input') || 'output',
      });
      dataUri = res.dataUri || '';
    }
    if (!dataUri) throw new Error('无可用图片来源');
    const resp = await fetch(dataUri);
    blob = await resp.blob();
  }
  const pngBlob = await convertBlobToPng(blob);
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
}

async function handleSaveImageAsAction(src: ImageActionSource | null, btn: HTMLButtonElement): Promise<void> {
  if (!src || (!src.imagePath && !src.comfyImageRef && !src.directDataUri)) {
    showToast('当前无可用图片来源');
    return;
  }
  const hasServerSource = Boolean(src.imagePath || src.comfyImageRef);
  if (!hasServerSource || (IS_WEB_MODE && !IS_LOCAL_HOST)) {
    const dlUrl = sourceDownloadUrl(src);
    if (!dlUrl) {
      showToast('无可用下载链接');
      return;
    }
    triggerBrowserDownload(dlUrl, src.filename);
    flashDone(btn);
    showToast(`已开始下载原图：${src.filename}`);
    return;
  }
  let saved = false;
  let savedPath: string | null = null;
  try {
    const res = await withButtonBusyLock(btn, () =>
      callTool<{ saved: boolean; cancelled: boolean; path: string | null }>('app_save_image_as', {
        imagePath: src.imagePath || undefined,
        comfyImage: !src.imagePath ? (src.comfyImageRef || undefined) : undefined,
        defaultFileName: src.filename,
      }),
    );
    saved = res.saved;
    savedPath = res.path;
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (/unknown tool|http 404/i.test(msg)) {
      showToast('后端尚未加载「另存为」服务，请在 Plugins 重启 strata-studio 后重试');
    } else {
      showToast(msg || '另存为失败');
    }
    return;
  }
  if (saved) {
    flashDone(btn);
    showToast(`已另存为：${savedPath || src.filename}`);
  }
}

async function handleCopyImageAction(src: ImageActionSource | null, btn: HTMLButtonElement): Promise<void> {
  if (!src || (!src.imagePath && !src.comfyImageRef && !src.directDataUri)) {
    showToast('当前无可用图片来源');
    return;
  }
  try {
    await withButtonBusyLock(btn, async () => {
      const hasServerSource = Boolean(src.imagePath || src.comfyImageRef);
      if (!hasServerSource || (IS_WEB_MODE && !IS_LOCAL_HOST)) {
        await copyImageSourceViaBrowser(src);
      } else {
        try {
          await callTool('app_copy_image', {
            imagePath: src.imagePath || undefined,
            comfyImage: !src.imagePath ? (src.comfyImageRef || undefined) : undefined,
          });
        } catch {
          await copyImageSourceViaBrowser(src);
        }
      }
    });
    flashDone(btn);
    showToast('已复制图片到剪贴板');
  } catch (err: any) {
    showToast(err?.message || '复制图片失败');
  }
}

// === Event Wiring ===
function wireEvents() {
  wireSplitter({
    handleId: 'split-lora',
    container: document.querySelector('main.studio-main') as HTMLElement | null,
    cssVar: '--split-lora-w',
    stateKey: 'splitLora',
    minLeft: 320,
    minRight: 320,
  });
  wireSplitter({
    handleId: 'split-comp',
    container: document.getElementById('comp-curated-view'),
    cssVar: '--split-comp-w',
    stateKey: 'splitComp',
    minLeft: 280,
    minRight: 340,
  });
  wireSplitter({
    handleId: 'split-flow',
    container: document.getElementById('flow-split'),
    cssVar: '--split-flow-w',
    stateKey: 'splitFlow',
    minLeft: 280,
    minRight: 320,
  });
  wireVerticalSplitter({
    handleId: 'split-runs-v',
    container: document.querySelector('.pane-runs') as HTMLElement | null,
    cssVar: '--split-runs-h',
    stateKey: 'splitRuns',
  });
  let resizeRaf: number | null = null;
  window.addEventListener('resize', () => {
    if (resizeRaf !== null) return;
    resizeRaf = requestAnimationFrame(() => {
      resizeRaf = null;
      applySplitWidths();
    });
  });
  applyGridDensity();
  applyPaneCollapse();
  $('btn-collapse-compare').addEventListener('click', (e) => {
    e.stopPropagation();
    togglePaneCollapse('compare');
  });
  $('btn-collapse-gallery').addEventListener('click', (e) => {
    e.stopPropagation();
    togglePaneCollapse('gallery');
  });
  const cmpHead = document.querySelector('.runs-compare-pane > .runs-pane-header');
  if (cmpHead) {
    cmpHead.addEventListener('click', (e) => {
      if (state.compareCollapsed && !(e.target as HTMLElement).closest('button')) {
        togglePaneCollapse('compare');
      }
    });
  }
  const galHead = document.querySelector('.runs-gallery-pane > .runs-pane-header');
  if (galHead) {
    galHead.addEventListener('click', (e) => {
      if (state.galleryCollapsed && !(e.target as HTMLElement).closest('button')) {
        togglePaneCollapse('gallery');
      }
    });
  }
  $('runs-density').addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button[data-cols]') as HTMLButtonElement | null;
    if (!btn) return;
    const cols = clampGridCols(btn.dataset.cols, state.runsCols);
    if (cols === state.runsCols) return;
    state.runsCols = cols;
    applyGridDensity();
    callTool('app_save_settings', { runsCols: cols }).catch(() => {});
  });
  $('gallery-density').addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button[data-cols]') as HTMLButtonElement | null;
    if (!btn) return;
    const cols = clampGridCols(btn.dataset.cols, state.galleryCols);
    if (cols === state.galleryCols) return;
    state.galleryCols = cols;
    applyGridDensity();
    callTool('app_save_settings', { galleryCols: cols }).catch(() => {});
  });
  vpCmpA = new ImageViewport($('cmp-img-a'), {
    onChange: (norm, pct) => {
      $('cmp-zoom-label').textContent = `${pct}%`;
      if (cmpSyncZoom) [vpCmpB, vpCmpC, vpCmpD].slice(0, cmpCount - 1).forEach((v) => v.hasImage() && v.applyNormalizedState(norm));
    },
  });
  vpCmpB = new ImageViewport($('cmp-img-b'), {
    onChange: (norm, pct) => {
      $('cmp-zoom-label').textContent = `${pct}%`;
      if (cmpSyncZoom) [vpCmpA, vpCmpC, vpCmpD].forEach((v, idx) => (idx === 0 || idx + 1 < cmpCount) && v.hasImage() && v.applyNormalizedState(norm));
    },
  });
  vpCmpC = new ImageViewport($('cmp-img-c'), {
    onChange: (norm, pct) => {
      $('cmp-zoom-label').textContent = `${pct}%`;
      if (cmpSyncZoom) {
        [vpCmpA, vpCmpB, vpCmpD].forEach((v, idx) => (idx < 2 || cmpCount >= 4) && v.hasImage() && v.applyNormalizedState(norm));
      }
    },
  });
  vpCmpD = new ImageViewport($('cmp-img-d'), {
    onChange: (norm, pct) => {
      $('cmp-zoom-label').textContent = `${pct}%`;
      if (cmpSyncZoom) [vpCmpA, vpCmpB, vpCmpC].forEach((v) => v.hasImage() && v.applyNormalizedState(norm));
    },
  });
  vpPreview = new ImageViewport($('prev-img-box'), {
    onChange: (_norm, pct) => {
      $('prev-zoom-label').textContent = `${pct}%`;
    },
  });

  $('cmp-count-group').addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button[data-cmp-count]') as HTMLButtonElement | null;
    if (!btn) return;
    const next = Number(btn.dataset.cmpCount);
    if (next !== 2 && next !== 3 && next !== 4) return;
    if (next === cmpCount) return;
    cmpCount = next;
    applyCompareLayout();
    void renderComparePair();
  });

  $('btn-cmp-sync').addEventListener('click', () => {
    cmpSyncZoom = !cmpSyncZoom;
    const btn = $('btn-cmp-sync');
    btn.classList.toggle('active', cmpSyncZoom);
    btn.setAttribute('aria-pressed', String(cmpSyncZoom));
    $('cmp-sync-label').textContent = cmpSyncZoom ? '联动缩放 · 开' : '联动缩放 · 关';
    if (cmpSyncZoom) {
      const activeVps = [vpCmpA, vpCmpB, vpCmpC, vpCmpD].slice(0, cmpCount);
      const leader = activeVps.find((v) => v.hasImage());
      if (leader) {
        const norm = leader.getNormalizedState();
        activeVps.forEach((v) => {
          if (v !== leader && v.hasImage()) v.applyNormalizedState(norm);
        });
      }
    }
    showToast(cmpSyncZoom ? '已开启联动缩放' : '已关闭同步缩放（各图独立操作）');
  });
  $('btn-cmp-zoom-in').addEventListener('click', () => {
    const activeVps = [vpCmpA, vpCmpB, vpCmpC, vpCmpD].slice(0, cmpCount);
    const leader = activeVps.find((v) => v.hasImage());
    if (!leader) return;
    leader.zoomBy(1.25);
    if (!cmpSyncZoom) {
      activeVps.forEach((v) => {
        if (v !== leader && v.hasImage()) v.zoomBy(1.25, undefined, undefined, false);
      });
    }
  });
  $('btn-cmp-zoom-out').addEventListener('click', () => {
    const activeVps = [vpCmpA, vpCmpB, vpCmpC, vpCmpD].slice(0, cmpCount);
    const leader = activeVps.find((v) => v.hasImage());
    if (!leader) return;
    leader.zoomBy(0.8);
    if (!cmpSyncZoom) {
      activeVps.forEach((v) => {
        if (v !== leader && v.hasImage()) v.zoomBy(0.8, undefined, undefined, false);
      });
    }
  });
  $('btn-cmp-1to1').addEventListener('click', () => {
    const activeVps = [vpCmpA, vpCmpB, vpCmpC, vpCmpD].slice(0, cmpCount);
    activeVps.forEach((v) => v.setActualSize(false));
    const leader = activeVps.find((v) => v.hasImage());
    $('cmp-zoom-label').textContent = `${leader ? leader.getZoomPercent() : 100}%`;
  });
  $('btn-cmp-fit').addEventListener('click', () => {
    const activeVps = [vpCmpA, vpCmpB, vpCmpC, vpCmpD].slice(0, cmpCount);
    activeVps.forEach((v) => v.resetFit(false));
    $('cmp-zoom-label').textContent = '100%';
  });

  // Custom animated dropdowns
  ddPreset = new EfDropdown(
    $('dd-preset'),
    (val) => {
      const idx = Number(val);
      if (idx < 0 || !state.presets.presets[idx]) return;
      const p = state.presets.presets[idx];
      state.selectedPresetIdx = idx;
      state.draft.presetName = p.n;
      state.draft.rows = structuredClone(p.rows);
      syncActiveSlotRows();
      state.dirty = false;
      renderAll(true);
      scheduleSyncDraft();
    },
    (val) => deletePresetByIndex(Number(val)),
  );

  $('lora-slot-chips').addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button.slot-chip') as HTMLButtonElement | null;
    if (!btn) return;
    const slots = state.activeWorkflow.loraSlots || [];
    if (slots.length < 2) return;

    if (btn.dataset.slotMode === 'merged') {
      if (state.draft.loraMode === 'merged') return;
      syncActiveSlotRows();
      const mergedRows: LoraRow[] = [];
      for (const s of slots) {
        const list = state.draft.slotRows?.[s.slotId] || [];
        mergedRows.push(...structuredClone(list));
      }
      state.draft.loraMode = 'merged';
      state.draft.rows = mergedRows;
      state.draft.presetName = `合并 · ${slots.length} 槽位`;
      state.selectedPresetIdx = -1;
      state.dirty = false;
      renderAll(true);
      scheduleSyncDraft();
      showToast('已切换为全部合并模式（跑图时自动清空其余槽位防重复）');
      return;
    }

    const nextSlotId = btn.dataset.slotId || '';
    const nextSlot = slots.find((s) => s.slotId === nextSlotId);
    if (!nextSlot) return;
    if (state.draft.loraMode === 'slot' && state.draft.activeLoraSlotId === nextSlotId) return;

    if (state.draft.loraMode === 'slot') {
      syncActiveSlotRows();
    }
    state.draft.loraMode = 'slot';
    state.draft.activeLoraSlotId = nextSlotId;
    state.draft.rows = structuredClone(state.draft.slotRows?.[nextSlotId] || []);
    state.draft.presetName = nextSlot.label;
    state.selectedPresetIdx = state.presets.presets.findIndex((p) => p.n === nextSlot.label);
    state.dirty = false;
    renderAll(true);
    scheduleSyncDraft();
    showToast(`已切换至槽位：${nextSlot.label}`);
  });

  ddSweep = new EfDropdown($('dd-sweep'), (val) => {
    state.draft.sweepTargetId = val;
    renderStack(false);
    scheduleSyncDraft();
  });

  ddCmpA = new EfDropdown($('dd-cmp-a'), () => void renderComparePair());
  ddCmpB = new EfDropdown($('dd-cmp-b'), () => void renderComparePair());
  ddCmpC = new EfDropdown($('dd-cmp-c'), () => void renderComparePair());
  ddCmpD = new EfDropdown($('dd-cmp-d'), () => void renderComparePair());
  ddGalleryDate = new EfDropdown($('dd-gallery-date'), (val) => {
    state.galleryDate = val || 'ALL';
    void loadGallery(true);
  });

  $('gallery-date-chips').addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button[data-gdate]') as HTMLButtonElement | null;
    if (!btn) return;
    state.galleryDate = btn.dataset.gdate || 'ALL';
    void loadGallery(true);
  });
  $('gallery-search').addEventListener('input', (e) => {
    state.gallerySearch = (e.target as HTMLInputElement).value;
    if (gallerySearchTimer) clearTimeout(gallerySearchTimer);
    gallerySearchTimer = window.setTimeout(() => {
      gallerySearchTimer = null;
      void loadGallery(true);
    }, 220);
  });
  $('btn-runs-refresh').addEventListener('click', async () => {
    const btn = $<HTMLButtonElement>('btn-runs-refresh');
    btn.disabled = true;
    try {
      const snap = await callTool<any>('app_bootstrap');
      imageCache.clear();
      for (const k of Array.from(cardThumbCache.keys())) {
        if (k.startsWith('run:')) cardThumbCache.delete(k);
      }
      metaReportCache.clear();
      applySnapshot(snap);
      void pollGlobalLiveStatus();
      flashDone(btn);
      showToast('对比记录已刷新');
    } catch (err: any) {
      showToast(err?.message || '刷新对比记录失败');
    } finally {
      btn.disabled = false;
    }
  });
  $('btn-gallery-refresh').addEventListener('click', () => {
    void loadGallery(false);
    flashDone($('btn-gallery-refresh'));
  });
  $('gallery-prev').addEventListener('click', () => {
    if (state.galleryPage > 1) {
      state.galleryPage--;
      void loadGallery(false);
    }
  });
  $('gallery-next').addEventListener('click', () => {
    if (state.galleryPage < state.galleryTotalPages) {
      state.galleryPage++;
      void loadGallery(false);
    }
  });
  $('btn-runs-batch').addEventListener('click', () => setRunsBatchMode(!runsBatchMode));
  $('btn-runs-batch-exit').addEventListener('click', () => setRunsBatchMode(false));
  $('btn-runs-select-all').addEventListener('click', () => {
    state.runs.forEach((r) => selectedRunIds.add(r.id));
    resetRunsBatchConfirm();
    renderRuns();
  });
  $('btn-runs-select-inv').addEventListener('click', () => {
    state.runs.forEach((r) => {
      if (selectedRunIds.has(r.id)) selectedRunIds.delete(r.id);
      else selectedRunIds.add(r.id);
    });
    resetRunsBatchConfirm();
    renderRuns();
  });
  $('btn-runs-select-clear').addEventListener('click', () => {
    selectedRunIds.clear();
    lastSelectedRunId = '';
    resetRunsBatchConfirm();
    renderRuns();
  });
  $('btn-runs-batch-del').addEventListener('click', async () => {
    if (selectedRunIds.size === 0) return;
    const btn = $<HTMLButtonElement>('btn-runs-batch-del');
    if (btn.dataset.confirmBatch !== '1') {
      if (runsBatchConfirmTimer) clearTimeout(runsBatchConfirmTimer);
      btn.dataset.confirmBatch = '1';
      btn.classList.add('is-confirming');
      btn.textContent = `确认删除 (${selectedRunIds.size})`;
      runsBatchConfirmTimer = window.setTimeout(() => resetRunsBatchConfirm(), 3500);
      return;
    }
    const ids = Array.from(selectedRunIds);
    resetRunsBatchConfirm();
    btn.disabled = true;
    btn.textContent = '删除中…';
    try {
      const res = await callTool<{ deletedCount: number }>('app_delete_runs_batch', { runIds: ids });
      const idSet = new Set(ids);
      state.runs = state.runs.filter((r) => !idSet.has(r.id));
      let attChanged = false;
      for (const rid of ids) {
        imageCache.delete(rid);
        cardThumbCache.delete(`run:${rid}`);
        if (attachedRunIds.delete(rid)) attChanged = true;
      }
      if (attChanged) syncAllAttachedContext().catch(() => {});
      setRunsBatchMode(false);
      showToast(`已批量删除 ${res.deletedCount} 条对比记录`);
    } catch (err: any) {
      btn.disabled = false;
      syncRunsBatchBar();
      showToast(err?.message || '批量删除失败');
    }
  });

  $('btn-gallery-batch').addEventListener('click', () => setGalleryBatchMode(!galleryBatchMode));
  $('btn-gallery-batch-exit').addEventListener('click', () => setGalleryBatchMode(false));
  $('btn-gallery-select-all').addEventListener('click', () => {
    state.galleryItems.forEach((it) => selectedGalleryIds.add(it.id));
    resetGalleryBatchConfirm();
    updateGallerySelectionDom();
    syncGalleryBatchBar();
  });
  $('btn-gallery-select-inv').addEventListener('click', () => {
    state.galleryItems.forEach((it) => {
      if (selectedGalleryIds.has(it.id)) selectedGalleryIds.delete(it.id);
      else selectedGalleryIds.add(it.id);
    });
    resetGalleryBatchConfirm();
    updateGallerySelectionDom();
    syncGalleryBatchBar();
  });
  $('btn-gallery-select-clear').addEventListener('click', () => {
    selectedGalleryIds.clear();
    lastSelectedGalleryId = '';
    resetGalleryBatchConfirm();
    updateGallerySelectionDom();
    syncGalleryBatchBar();
  });
  $('btn-gallery-batch-del').addEventListener('click', async () => {
    const picked = state.galleryItems.filter((it) => selectedGalleryIds.has(it.id));
    if (picked.length === 0) return;
    const btn = $<HTMLButtonElement>('btn-gallery-batch-del');
    if (btn.dataset.confirmBatch !== '1') {
      if (galleryBatchConfirmTimer) clearTimeout(galleryBatchConfirmTimer);
      btn.dataset.confirmBatch = '1';
      btn.classList.add('is-confirming');
      btn.textContent = `确认删除 (${picked.length})`;
      galleryBatchConfirmTimer = window.setTimeout(() => resetGalleryBatchConfirm(), 3500);
      return;
    }
    resetGalleryBatchConfirm();
    btn.disabled = true;
    btn.textContent = '删除中…';
    try {
      const res = await callTool<{ deletedCount: number; deletedFileCount: number; recycledCount: number }>(
        'app_delete_gallery_batch',
        {
          items: picked.map((it) => ({
            id: it.id,
            localPath: it.localPath || undefined,
            promptId: it.promptId || undefined,
          })),
        },
      );
      let attChanged = false;
      for (const it of picked) {
        if (it.localPath) {
          atlasImageCache.delete(it.localPath);
          cardThumbCache.delete(`path:${it.localPath}`);
        }
        if (it.comfyImage) {
          const ck = comfyImgKey(it.comfyImage);
          comfyImgCache.delete(ck);
          cardThumbCache.delete(`comfy:${ck}`);
        }
        if (attachedSourceWorkflows.delete(`gal:${it.id}`)) attChanged = true;
      }
      if (attChanged) {
        syncAllAttachedContext().catch(() => {});
        refreshAllAttachUi();
      }
      const delSet = new Set(picked.map((x) => x.id));
      state.galleryItems = state.galleryItems.filter((x) => !delSet.has(x.id));
      setGalleryBatchMode(false);
      renderGallery();
      void loadGallery(false);
      showToast(
        res.recycledCount > 0
          ? `已批量移至回收站 ${res.recycledCount} 张`
          : `已批量删除 ${res.deletedCount} 条跑图记录`,
      );
    } catch (err: any) {
      btn.disabled = false;
      syncGalleryBatchBar();
      showToast(err?.message || '批量删除失败');
    }
  });

  const hideCardHoverMenu = () => {
    if (hoverMenuTimer) {
      clearTimeout(hoverMenuTimer);
      hoverMenuTimer = null;
    }
    const menu = document.getElementById('card-hover-menu');
    if (menu) {
      menu.classList.add('hidden');
      menu.setAttribute('aria-hidden', 'true');
    }
    hoverMenuCtx = null;
  };

  const scheduleHideCardHoverMenu = () => {
    if (hoverMenuTimer) clearTimeout(hoverMenuTimer);
    hoverMenuTimer = window.setTimeout(() => hideCardHoverMenu(), 140);
  };

  const fetchMetaReportForCard = async (src: 'run' | 'gal', id: string): Promise<ComfyMetadataReport> => {
    const cacheKey = `${src}:${id}`;
    const hit = metaReportCache.get(cacheKey);
    if (hit) return hit;

    let res: { ok: boolean; report: ComfyMetadataReport };
    if (src === 'run') {
      const r = state.runs.find((x) => x.id === id);
      if (!r) throw new Error('找不到对比记录');
      res = await callTool('app_inspect_image_metadata', { runId: r.id });
    } else {
      const it = state.galleryItems.find((x) => x.id === id);
      if (!it) throw new Error('找不到跑图记录');
      if (it.runId) {
        res = await callTool('app_inspect_image_metadata', { runId: it.runId, filename: it.filename });
      } else if (it.localPath) {
        res = await callTool('app_inspect_image_metadata', { imagePath: it.localPath, filename: it.filename });
      } else if (it.promptId) {
        res = await callTool('app_inspect_image_metadata', { promptId: it.promptId, filename: it.filename });
      } else if (it.comfyImage) {
        res = await callTool('app_inspect_image_metadata', { comfyImage: it.comfyImage, filename: it.filename });
      } else {
        throw new Error('该记录无可用图片来源');
      }
    }
    if (!res?.report) throw new Error('未能解析到元数据');
    if (metaReportCache.size > 80) {
      const oldest = metaReportCache.keys().next().value;
      if (oldest) metaReportCache.delete(oldest);
    }
    metaReportCache.set(cacheKey, res.report);
    return res.report;
  };

  const applyPartialCaptureFromReport = (report: ComfyMetadataReport, mode: 'lora' | 'prompt' | 'seed' | 'all') => {
    if (mode === 'all') {
      if (report.promptGraph) {
        return callTool('app_load_workflow', {
          workflowJson: report.promptGraph,
          workflowTitle: report.filename || report.presetName || '图片工作流',
        }).then((snap) => {
          applySnapshot(snap);
          showToast(`已捕获全部工作流：${state.activeWorkflow.title}`);
        });
      }
      if (report.rows.length > 0) {
        state.draft.rows = structuredClone(report.rows);
        syncActiveSlotRows();
      }
      if (report.positivePrompt) state.draft.prompt = report.positivePrompt;
      if (report.negativePrompt) state.draft.negativePrompt = report.negativePrompt;
      if (report.seed >= 0) {
        state.draft.seed = report.seed;
        state.draft.lockSeed = true;
      }
      renderAll(true);
      scheduleSyncDraft();
      showToast('已捕获图片中的 LoRA、提示词与种子');
      return Promise.resolve();
    }
    if (mode === 'lora') {
      if (report.rows.length === 0) {
        showToast('该图片不含可捕获的 LoRA 数据');
        return Promise.resolve();
      }
      state.draft.rows = structuredClone(report.rows);
      syncActiveSlotRows();
      renderAll(true);
      scheduleSyncDraft();
      showToast(`已仅捕获 LoRA（${report.rows.length} 个）`);
      return Promise.resolve();
    }
    if (mode === 'prompt') {
      if (!report.positivePrompt && !report.negativePrompt) {
        showToast('该图片不含可捕获的提示词');
        return Promise.resolve();
      }
      if (report.positivePrompt) state.draft.prompt = report.positivePrompt;
      state.draft.negativePrompt = report.negativePrompt || '';
      renderSeedAndPrompt();
      scheduleSyncDraft();
      showToast('已仅捕获提示词');
      return Promise.resolve();
    }
    if (report.seed < 0) {
      showToast('该图片不含有效种子');
      return Promise.resolve();
    }
    state.draft.seed = report.seed;
    state.draft.lockSeed = true;
    renderSeedAndPrompt();
    scheduleSyncDraft();
    showToast(`已仅捕获种子：${report.seed}`);
    return Promise.resolve();
  };

  const executeCopyFromReport = async (
    report: ComfyMetadataReport,
    mode: 'meta' | 'prompt' | 'lora' | 'json' | 'file' | 'neg',
    triggerBtn?: HTMLElement | null,
  ): Promise<boolean> => {
    if (mode === 'meta') {
      await copyTextToClipboard(report.summaryText);
      flashDone(triggerBtn || null);
      showToast('已复制图片元数据');
      return true;
    }
    if (mode === 'prompt') {
      if (!report.positivePrompt) {
        showToast('无正向提示词可复制');
        return false;
      }
      await copyTextToClipboard(report.positivePrompt);
      flashDone(triggerBtn || null);
      showToast('已复制正向提示词');
      return true;
    }
    if (mode === 'neg') {
      if (!report.negativePrompt) {
        showToast('无反向提示词可复制');
        return false;
      }
      await copyTextToClipboard(report.negativePrompt);
      flashDone(triggerBtn || null);
      showToast('已复制反向提示词');
      return true;
    }
    if (mode === 'lora') {
      if (!report.loraString) {
        showToast('无启用的 LoRA 可复制');
        return false;
      }
      await copyTextToClipboard(report.loraString);
      flashDone(triggerBtn || null);
      showToast('已复制 LoRA 串');
      return true;
    }
    if (mode === 'json') {
      if (!report.workflowJson) {
        showToast('该图片不含工作流 JSON');
        return false;
      }
      await copyTextToClipboard(report.workflowJson);
      flashDone(triggerBtn || null);
      showToast('已复制工作流 JSON');
      return true;
    }
    if (!report.workflowJson) {
      showToast('该图片不含可导出的工作流文件');
      return false;
    }
    const triggerJsonDownload = () => {
      const blob = new Blob([report.workflowJson!], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      triggerBrowserDownload(url, report.workflowFilename);
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      showToast(`已下载工作流文件：${report.workflowFilename}`);
    };
    if (IS_WEB_MODE && !IS_LOCAL_HOST) {
      triggerJsonDownload();
      flashDone(triggerBtn || null);
      return true;
    }
    try {
      const res = await callTool<{ copied: boolean; filename: string }>('app_copy_workflow_file', {
        workflowJson: report.workflowJson,
        filename: report.workflowFilename,
      });
      flashDone(triggerBtn || null);
      showToast(`已复制工作流文件到剪贴板：${res.filename || report.workflowFilename}`);
      return true;
    } catch {
      triggerJsonDownload();
      return false;
    }
  };

  const executeCardCapture = async (
    src: 'run' | 'gal',
    id: string,
    mode: 'all' | 'lora' | 'prompt' | 'seed',
    triggerBtn?: HTMLButtonElement | null,
  ) => {
    try {
      if (src === 'run') {
        const r = state.runs.find((x) => x.id === id);
        if (!r) return;
        if (mode === 'all') {
          restoreRun(id);
          flashDone(triggerBtn || null);
          return;
        }
        if (mode === 'lora') {
          state.draft.rows = structuredClone(r.rows);
          if (r.slotRows && typeof r.slotRows === 'object') {
            const slots = state.activeWorkflow.loraSlots || [];
            if (slots.length >= 2 && slots.every((s) => Array.isArray(r.slotRows![s.slotId]))) {
              state.draft.slotRows = structuredClone(r.slotRows);
              state.draft.loraMode = r.loraMode === 'merged' && state.activeWorkflow.canMergeSlots ? 'merged' : 'slot';
              if (state.draft.loraMode === 'slot') {
                const pickId =
                  r.activeLoraSlotId && slots.some((s) => s.slotId === r.activeLoraSlotId)
                    ? r.activeLoraSlotId
                    : slots[slots.length - 1].slotId;
                state.draft.activeLoraSlotId = pickId;
                state.draft.rows = structuredClone(state.draft.slotRows[pickId]);
              }
            }
          }
          syncActiveSlotRows();
          renderAll(true);
          scheduleSyncDraft();
          flashDone(triggerBtn || null);
          showToast(`已仅捕获 LoRA（${r.rows.length} 个）`);
          return;
        }
        if (mode === 'prompt') {
          if (r.fullPrompt) state.draft.prompt = r.fullPrompt;
          if (typeof r.negativePrompt === 'string') state.draft.negativePrompt = r.negativePrompt;
          renderSeedAndPrompt();
          scheduleSyncDraft();
          flashDone(triggerBtn || null);
          showToast('已仅捕获提示词');
          return;
        }
        state.draft.seed = r.seed;
        state.draft.lockSeed = true;
        renderSeedAndPrompt();
        scheduleSyncDraft();
        flashDone(triggerBtn || null);
        showToast(`已仅捕获种子：${r.seed}`);
        return;
      }

      const item = state.galleryItems.find((x) => x.id === id);
      if (!item) return;
      if (mode === 'all') {
        await withButtonBusyLock(triggerBtn, async () => {
          let snap: any;
          if (item.localPath && item.hasGraph) {
            snap = await callTool('app_load_workflow', { imagePath: item.localPath });
          } else if (item.promptId) {
            snap = await callTool('app_load_workflow', { historyPromptId: item.promptId });
          } else {
            throw new Error('该图片不含可捕获的工作流元数据');
          }
          applySnapshot(snap);
        });
        flashDone(triggerBtn || null);
        showToast(`已捕获跑图：${state.activeWorkflow.title}`);
        return;
      }
      await withButtonBusyLock(triggerBtn, async () => {
        const report = await fetchMetaReportForCard('gal', id);
        await applyPartialCaptureFromReport(report, mode);
      });
      flashDone(triggerBtn || null);
    } catch (err: any) {
      showToast(err?.message || '捕获失败');
    }
  };

  const executeCardCopy = async (
    src: 'run' | 'gal',
    id: string,
    mode: 'meta' | 'prompt' | 'lora' | 'json' | 'file',
    triggerBtn?: HTMLButtonElement | null,
  ) => {
    try {
      const copied = await withButtonBusyLock(triggerBtn, async () => {
        const report = await fetchMetaReportForCard(src, id);
        return executeCopyFromReport(report, mode, null);
      });
      if (copied) flashDone(triggerBtn || null);
    } catch (err: any) {
      showToast(err?.message || '复制失败');
    }
  };

  const showCardHoverMenu = (trigger: HTMLElement) => {
    const kind = trigger.dataset.hoverMenu as 'capture' | 'copy' | undefined;
    const src = trigger.dataset.hsrc as 'run' | 'gal' | undefined;
    const id = trigger.dataset.hid || '';
    if (!kind || !src || !id || (trigger as HTMLButtonElement).disabled) return;
    if (hoverMenuTimer) {
      clearTimeout(hoverMenuTimer);
      hoverMenuTimer = null;
    }
    const menu = document.getElementById('card-hover-menu');
    if (!menu) return;
    hoverMenuCtx = { kind, src, id, trigger };
    const items = kind === 'capture'
      ? [
          { mode: 'all', label: '捕获全部' },
          { mode: 'lora', label: '仅捕获 LoRA' },
          { mode: 'prompt', label: '仅捕获提示词' },
          { mode: 'seed', label: '仅捕获种子' },
        ]
      : [
          { mode: 'meta', label: '复制图片元数据' },
          { mode: 'prompt', label: '复制提示词（正向）' },
          { mode: 'lora', label: '复制 LoRA 串' },
          { mode: 'json', label: '复制工作流 JSON' },
          { mode: 'file', label: '复制工作流文件' },
        ];
    menu.innerHTML = items
      .map((it) => `<button class="chm-item" type="button" role="menuitem" data-chm-mode="${it.mode}">${esc(it.label)}</button>`)
      .join('');
    menu.classList.remove('hidden');
    menu.setAttribute('aria-hidden', 'false');

    const rect = trigger.getBoundingClientRect();
    const mw = menu.offsetWidth || 160;
    const mh = menu.offsetHeight || 120;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = rect.left;
    if (left + mw > vw - 8) left = Math.max(8, vw - mw - 8);
    let top = rect.bottom + 4;
    if (top + mh > vh - 8 && rect.top - mh - 4 >= 8) {
      top = rect.top - mh - 4;
    }
    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
  };

  document.addEventListener('mouseover', (e) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    const trigger = target.closest('[data-hover-menu]') as HTMLElement | null;
    if (trigger) {
      showCardHoverMenu(trigger);
      return;
    }
    if (target.closest('#card-hover-menu')) {
      if (hoverMenuTimer) {
        clearTimeout(hoverMenuTimer);
        hoverMenuTimer = null;
      }
      return;
    }
    if (hoverMenuCtx) scheduleHideCardHoverMenu();
  });
  $('card-hover-menu').addEventListener('mouseenter', () => {
    if (hoverMenuTimer) {
      clearTimeout(hoverMenuTimer);
      hoverMenuTimer = null;
    }
  });
  $('card-hover-menu').addEventListener('mouseleave', () => scheduleHideCardHoverMenu());
  $('card-hover-menu').addEventListener('click', (e) => {
    const item = (e.target as HTMLElement).closest('button[data-chm-mode]') as HTMLButtonElement | null;
    if (!item || !hoverMenuCtx) return;
    const ctx = hoverMenuCtx;
    const mode = item.dataset.chmMode || '';
    hideCardHoverMenu();
    if (ctx.kind === 'capture') {
      void executeCardCapture(ctx.src, ctx.id, mode as 'all' | 'lora' | 'prompt' | 'seed', ctx.trigger as HTMLButtonElement);
    } else {
      void executeCardCopy(ctx.src, ctx.id, mode as 'meta' | 'prompt' | 'lora' | 'json' | 'file', ctx.trigger as HTMLButtonElement);
    }
  });
  window.addEventListener('scroll', () => hideCardHoverMenu(), true);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hideCardHoverMenu();
  });

  // Global drag-and-drop image metadata inspector
  const stripPngIdatForMeta = async (file: File): Promise<string | null> => {
    if (!file.name.toLowerCase().endsWith('.png') && file.type !== 'image/png') return null;
    if (file.size <= 4 * 1024 * 1024) return null;
    try {
      const ab = await file.arrayBuffer();
      const bytes = new Uint8Array(ab);
      const view = new DataView(ab);
      const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
      for (let i = 0; i < 8; i++) if (bytes[i] !== sig[i]) return null;
      const parts: Uint8Array[] = [bytes.slice(0, 8)];
      let offset = 8;
      while (offset + 8 <= bytes.length) {
        const len = view.getUint32(offset, false);
        const type = String.fromCharCode(bytes[offset + 4], bytes[offset + 5], bytes[offset + 6], bytes[offset + 7]);
        const end = offset + 12 + len;
        if (end > bytes.length) break;
        if (type === 'IHDR' || type === 'tEXt' || type === 'iTXt' || type === 'zTXt' || type === 'IEND') {
          parts.push(bytes.slice(offset, end));
        }
        if (type === 'IEND') break;
        offset = end;
      }
      const total = parts.reduce((acc, p) => acc + p.length, 0);
      const merged = new Uint8Array(total);
      let pos = 0;
      for (const p of parts) {
        merged.set(p, pos);
        pos += p.length;
      }
      let bin = '';
      for (let i = 0; i < merged.length; i += 0x8000) {
        bin += String.fromCharCode(...merged.subarray(i, i + 0x8000));
      }
      return `data:image/png;base64,${btoa(bin)}`;
    } catch {
      return null;
    }
  };

  const renderMetaInspectorDialog = (report: ComfyMetadataReport, previewUrl: string | null) => {
    activeMetaReport = report;
    $('meta-eyebrow').textContent = `// METADATA INSPECTOR · ${report.format}`;
    $('meta-title').textContent = report.filename || '图片工作流元数据';

    const prevBox = $('meta-preview-box');
    prevBox.innerHTML = previewUrl ? `<img src="${previewUrl}" alt="${esc(report.filename)}" />` : `<span class="fields">无预览图</span>`;

    const pill = $('meta-status-pill');
    if (report.hasApiWorkflow) {
      pill.textContent = `API 工作流 · ${report.nodeCount} 节点`;
      pill.classList.remove('is-empty');
    } else if (report.hasUiWorkflow) {
      pill.textContent = `UI 工作流 · ${report.nodeCount} 节点`;
      pill.classList.remove('is-empty');
    } else {
      pill.textContent = '未检测到 ComfyUI 工作流';
      pill.classList.add('is-empty');
    }

    const fileLines = [
      report.width && report.height ? `尺寸：${report.width} × ${report.height}` : (report.latentWidth && report.latentHeight ? `潜空间：${report.latentWidth} × ${report.latentHeight}` : ''),
      report.loraNodeLabel ? `LoRA 源：${report.loraNodeLabel}` : '',
      report.hasSecondPass ? `二采：是（${report.secondPassSummary || '双采工作流'}）` : '',
    ].filter(Boolean);
    $('meta-file-info').textContent = fileLines.join('\n') || report.format;

    const specs: Array<[string, string]> = [];
    if (report.seed >= 0) specs.push(['Seed', String(report.seed)]);
    if (report.sampler) {
      const s = report.sampler;
      if (s.samplerName) specs.push(['采样器', s.samplerName]);
      if (s.scheduler) specs.push(['调度器', s.scheduler]);
      if (s.steps !== undefined) specs.push(['步数', String(s.steps)]);
      if (s.cfg !== undefined) specs.push(['CFG', String(s.cfg)]);
      if (s.denoise !== undefined) specs.push(['Denoise', String(s.denoise)]);
    }
    report.models.forEach((m) => specs.push([m.role, displayName(m.name)]));
    $('meta-specs').innerHTML = specs.length > 0
      ? specs.map(([k, v]) => `<span class="meta-spec-tag" title="${esc(v)}"><strong>${esc(k)}</strong> ${esc(v)}</span>`).join('')
      : `<span class="fields">无基础采样参数</span>`;

    const loraEl = $('meta-lora-list');
    loraEl.innerHTML = report.rows.length > 0
      ? report.rows.map((r) => `<span class="meta-lora-chip${r.on ? '' : ' is-off'}" title="${esc(r.id)}"><span>${esc(displayName(r.id))}</span><span class="meta-lora-w">${r.w.toFixed(2)}</span></span>`).join('')
      : `<span class="fields">未检测到 LoRA</span>`;

    $('meta-pos-prompt').textContent = report.positivePrompt || '（无正向提示词）';
    $('meta-neg-section').classList.toggle('hidden', !report.negativePrompt);
    $('meta-neg-prompt').textContent = report.negativePrompt || '';

    const jsonPre = $('meta-json-pre');
    if (report.workflowJson) {
      jsonPre.textContent = report.workflowJson.length > 80000
        ? `${report.workflowJson.slice(0, 80000)}\n...（已截断预览，复制/导出包含完整内容）`
        : report.workflowJson;
    } else {
      jsonPre.textContent = '（无工作流 JSON）';
    }

    $('btn-meta-copy-lora').toggleAttribute('disabled', !report.loraString);
    $('btn-meta-copy-pos').toggleAttribute('disabled', !report.positivePrompt);
    $('btn-meta-copy-neg').toggleAttribute('disabled', !report.negativePrompt);
    $('btn-meta-copy-json').toggleAttribute('disabled', !report.workflowJson);
    $('btn-meta-copy-file').toggleAttribute('disabled', !report.workflowJson);
    $('btn-meta-cap-lora').toggleAttribute('disabled', report.rows.length === 0);
    $('btn-meta-cap-prompt').toggleAttribute('disabled', !report.positivePrompt && !report.negativePrompt);
    $('btn-meta-cap-seed').toggleAttribute('disabled', report.seed < 0);
    $('btn-meta-cap-all').toggleAttribute('disabled', !report.hasApiWorkflow && report.rows.length === 0 && !report.positivePrompt && report.seed < 0);
  };

  const inspectDroppedImageFile = async (file: File) => {
    if (activeMetaPreviewUrl) URL.revokeObjectURL(activeMetaPreviewUrl);
    activeMetaPreviewUrl = URL.createObjectURL(file);
    $('meta-title').textContent = file.name;
    $('meta-preview-box').innerHTML = `<img src="${activeMetaPreviewUrl}" alt="${esc(file.name)}" />`;
    $('meta-status-pill').textContent = '解析中…';
    $('meta-status-pill').classList.remove('is-empty');
    $('meta-file-info').textContent = `${formatFileSize(file.size)}`;
    $('meta-specs').innerHTML = '';
    $('meta-lora-list').innerHTML = '';
    $('meta-pos-prompt').textContent = '';
    $('meta-neg-section').classList.add('hidden');
    $('meta-json-pre').textContent = '';
    openDialog('dlg-meta');

    try {
      let dataUri = await stripPngIdatForMeta(file);
      if (!dataUri) {
        dataUri = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = () => reject(new Error('读取图片失败'));
          reader.onload = () => resolve(String(reader.result || ''));
          reader.readAsDataURL(file);
        });
      }
      const res = await callTool<{ ok: boolean; report: ComfyMetadataReport }>('app_inspect_image_metadata', {
        imageDataUri: dataUri,
        filename: file.name,
      });
      renderMetaInspectorDialog(res.report, activeMetaPreviewUrl);
    } catch (err: any) {
      $('meta-status-pill').textContent = '解析失败';
      $('meta-status-pill').classList.add('is-empty');
      $('meta-pos-prompt').textContent = err?.message || '无法解析图片元数据';
      showToast(err?.message || '解析图片元数据失败');
    }
  };

  const isFileDrag = (e: DragEvent) =>
    Boolean(e.dataTransfer?.types && Array.from(e.dataTransfer.types).includes('Files'));
  const shouldIgnoreGlobalDrop = () => Boolean(($('dlg-exemplar') as HTMLDialogElement).open);

  window.addEventListener('dragenter', (e) => {
    if (!isFileDrag(e) || shouldIgnoreGlobalDrop()) return;
    e.preventDefault();
    globalDragDepth++;
    $('global-drop-overlay').classList.remove('hidden');
  });
  window.addEventListener('dragover', (e) => {
    if (!isFileDrag(e) || shouldIgnoreGlobalDrop()) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  });
  window.addEventListener('dragleave', (e) => {
    if (!isFileDrag(e)) return;
    globalDragDepth = Math.max(0, globalDragDepth - 1);
    if (globalDragDepth === 0) {
      $('global-drop-overlay').classList.add('hidden');
    }
  });
  window.addEventListener('drop', (e) => {
    if (!isFileDrag(e) || shouldIgnoreGlobalDrop()) return;
    e.preventDefault();
    globalDragDepth = 0;
    $('global-drop-overlay').classList.add('hidden');
    const file = Array.from(e.dataTransfer?.files || []).find(
      (f) => f.type.startsWith('image/') || /\.(png|webp|jpe?g)$/i.test(f.name),
    );
    if (!file) {
      showToast('请拖入 PNG / WebP / JPEG 图片文件');
      return;
    }
    void inspectDroppedImageFile(file);
  });

  $('btn-meta-copy-pos').addEventListener('click', () => activeMetaReport && void executeCopyFromReport(activeMetaReport, 'prompt', $('btn-meta-copy-pos')));
  $('btn-meta-copy-neg').addEventListener('click', () => activeMetaReport && void executeCopyFromReport(activeMetaReport, 'neg', $('btn-meta-copy-neg')));
  $('btn-meta-copy-lora').addEventListener('click', () => activeMetaReport && void executeCopyFromReport(activeMetaReport, 'lora', $('btn-meta-copy-lora')));
  $('btn-meta-copy-meta').addEventListener('click', () => activeMetaReport && void executeCopyFromReport(activeMetaReport, 'meta', $('btn-meta-copy-meta')));
  $('btn-meta-copy-json').addEventListener('click', () => activeMetaReport && void executeCopyFromReport(activeMetaReport, 'json', $('btn-meta-copy-json')));
  $('btn-meta-copy-file').addEventListener('click', () => activeMetaReport && void executeCopyFromReport(activeMetaReport, 'file', $('btn-meta-copy-file')));
  $('btn-meta-cap-lora').addEventListener('click', () => activeMetaReport && void applyPartialCaptureFromReport(activeMetaReport, 'lora'));
  $('btn-meta-cap-prompt').addEventListener('click', () => activeMetaReport && void applyPartialCaptureFromReport(activeMetaReport, 'prompt'));
  $('btn-meta-cap-seed').addEventListener('click', () => activeMetaReport && void applyPartialCaptureFromReport(activeMetaReport, 'seed'));
  $('btn-meta-cap-all').addEventListener('click', async () => {
    if (!activeMetaReport) return;
    await applyPartialCaptureFromReport(activeMetaReport, 'all');
    closeDialog('dlg-meta');
  });

  $('gallery-strip').addEventListener('click', async (e) => {
    if (galleryBatchMode) {
      const card = (e.target as HTMLElement).closest('.run-card[data-gal]') as HTMLElement | null;
      if (!card) return;
      e.preventDefault();
      e.stopPropagation();
      const gid = card.dataset.gal || '';
      if (!gid) return;
      if ((e as MouseEvent).shiftKey && lastSelectedGalleryId) {
        const idxA = state.galleryItems.findIndex((x) => x.id === lastSelectedGalleryId);
        const idxB = state.galleryItems.findIndex((x) => x.id === gid);
        if (idxA >= 0 && idxB >= 0) {
          const [lo, hi] = idxA < idxB ? [idxA, idxB] : [idxB, idxA];
          const shouldSelect = !selectedGalleryIds.has(gid);
          for (let i = lo; i <= hi; i++) {
            if (shouldSelect) selectedGalleryIds.add(state.galleryItems[i].id);
            else selectedGalleryIds.delete(state.galleryItems[i].id);
          }
        }
      } else if (selectedGalleryIds.has(gid)) {
        selectedGalleryIds.delete(gid);
      } else {
        selectedGalleryIds.add(gid);
      }
      lastSelectedGalleryId = gid;
      resetGalleryBatchConfirm();
      updateGallerySelectionDom();
      syncGalleryBatchBar();
      return;
    }
    const el = (e.target as HTMLElement).closest('[data-gact]') as HTMLElement | null;
    if (!el) return;
    const act = el.dataset.gact;
    const gid = el.dataset.gid || '';
    const item = state.galleryItems.find((x) => x.id === gid);
    if (!item) return;

    if (act === 'preview') {
      const metaParts = [
        `${item.date} ${item.timeText}`,
        item.hasGraph ? `${item.hasSecondPass ? '双采' : '单采'} · LoRA ${item.loraCount} · Seed ${item.seed >= 0 ? item.seed : '—'}` : '无工作流元数据',
        item.localPath || item.filename,
      ];
      await openPreviewLightbox({
        eyebrow: '// GALLERY IMAGE',
        title: item.title,
        imagePath: item.localPath || undefined,
        comfyImageRef: !item.localPath ? (item.comfyImage || undefined) : undefined,
        meta: metaParts.join(' │ '),
        atlasRelPath: null,
      });
      return;
    }

    if (act === 'saveas') {
      await handleSaveImageAsAction(
        {
          imagePath: item.localPath || undefined,
          comfyImageRef: !item.localPath ? (item.comfyImage || undefined) : undefined,
          filename: item.filename,
        },
        el as HTMLButtonElement,
      );
      return;
    }

    if (act === 'copyimg') {
      await handleCopyImageAction(
        {
          imagePath: item.localPath || undefined,
          comfyImageRef: !item.localPath ? (item.comfyImage || undefined) : undefined,
          filename: item.filename,
        },
        el as HTMLButtonElement,
      );
      return;
    }

    if (act === 'capture') {
      await executeCardCapture('gal', item.id, 'all', el as HTMLButtonElement);
      return;
    }

    if (act === 'flow') {
      if (item.runId) {
        state.flowRunId = item.runId;
        state.flowSelectedKey = `run:${item.runId}`;
      } else if (item.promptId) {
        state.flowSelectedKey = `prompt:${item.promptId}`;
      } else {
        return;
      }
      await switchMode('flow');
      return;
    }

    if (act === 'copymeta') {
      await executeCardCopy('gal', item.id, 'meta', el as HTMLButtonElement);
      return;
    }

    if (act === 'collect') {
      await openCollectExemplarDialog(item.runId || null, item.runId ? null : item);
      return;
    }

    if (act === 'fullpass') {
      const btn = el as HTMLButtonElement;
      const origText = btn.textContent || '二采精出';
      btn.disabled = true;
      btn.textContent = '提交中…';
      try {
        const res = await callTool<{ runs: RunRecord[] }>('app_submit_run', {
          mode: 'single',
          fullPassFromRunId: item.runId || undefined,
          fullPassFromGallery: !item.runId
            ? {
                imagePath: item.localPath || undefined,
                promptId: item.promptId || undefined,
                title: item.title,
              }
            : undefined,
        });
        state.runs.unshift(...res.runs);
        if (res.runs[0]) {
          state.flowRunId = res.runs[0].id;
          state.flowSelectedKey = `run:${res.runs[0].id}`;
        }
        renderRuns();
        ensurePolling();
        void pollGlobalLiveStatus();
        showToast('已提交同种子完整二采精出任务');
        await switchMode('flow');
      } catch (err: any) {
        showToast(err?.message || '提交二采精出失败');
      } finally {
        btn.disabled = false;
        btn.textContent = origText;
      }
      return;
    }

    if (act === 'attach') {
      const attItem = buildGalleryAttachItem(item);
      if (!canAttachToChat) {
        await copyTextToClipboard(attItem.text);
        flashDone(el);
        showToast(IS_WEB_MODE ? '已复制图片元数据到剪贴板' : '当前为全局视图（无绑定对话），已复制图片元数据；从对话右侧边栏打开可直接附带');
        return;
      }
      const key = `gal:${item.id}`;
      const adding = !attachedSourceWorkflows.has(key);
      const prevVal = attachedSourceWorkflows.get(key);
      if (adding) attachedSourceWorkflows.set(key, attItem);
      else attachedSourceWorkflows.delete(key);
      try {
        await syncAllAttachedContext();
        refreshAllAttachUi();
        if (adding) {
          flashDone(el);
          showToast(`已附带跑图记录「${item.title}」`);
        } else {
          showToast(`已移除跑图记录「${item.title}」`);
        }
      } catch (err: any) {
        if (adding) attachedSourceWorkflows.delete(key);
        else if (prevVal) attachedSourceWorkflows.set(key, prevVal);
        refreshAllAttachUi();
        showToast(err?.message || '附带失败');
      }
      return;
    }

    if (act === 'delete') {
      const btn = el as HTMLButtonElement;
      if (galleryConfirmId !== item.id || btn.dataset.confirmDelete !== '1') {
        document.querySelectorAll('#gallery-strip button[data-gact="delete"].is-confirming').forEach((prev) => {
          prev.classList.remove('is-confirming');
          (prev as HTMLButtonElement).dataset.confirmDelete = '0';
          prev.textContent = '删除';
        });
        if (galleryConfirmTimer) clearTimeout(galleryConfirmTimer);
        galleryConfirmId = item.id;
        btn.dataset.confirmDelete = '1';
        btn.classList.add('is-confirming');
        btn.textContent = '确认删除';
        galleryConfirmTimer = window.setTimeout(() => {
          galleryConfirmTimer = null;
          if (galleryConfirmId === item.id) {
            galleryConfirmId = '';
            btn.dataset.confirmDelete = '0';
            btn.classList.remove('is-confirming');
            btn.textContent = '删除';
          }
        }, 3500);
        return;
      }

      if (galleryConfirmTimer) {
        clearTimeout(galleryConfirmTimer);
        galleryConfirmTimer = null;
      }
      galleryConfirmId = '';
      btn.disabled = true;
      btn.textContent = '删除中…';
      try {
        const res = await callTool<{ deleted: boolean; deletedFile: boolean; recycled: boolean }>(
          'app_delete_gallery_item',
          {
            id: item.id,
            localPath: item.localPath || undefined,
            promptId: item.promptId || undefined,
          },
        );
        if (item.localPath) {
          atlasImageCache.delete(item.localPath);
          cardThumbCache.delete(`path:${item.localPath}`);
        }
        if (item.comfyImage) {
          const ck = comfyImgKey(item.comfyImage);
          comfyImgCache.delete(ck);
          cardThumbCache.delete(`comfy:${ck}`);
        }
        const attKey = `gal:${item.id}`;
        if (attachedSourceWorkflows.delete(attKey)) {
          syncAllAttachedContext().catch(() => {});
          refreshAllAttachUi();
        }
        state.galleryItems = state.galleryItems.filter((x) => x.id !== item.id);
        renderGallery();
        void loadGallery(false);
        showToast(
          res.deletedFile
            ? (res.recycled ? `已移至回收站：${item.filename}` : `已删除文件：${item.filename}`)
            : `已删除跑图记录：${item.title}`,
        );
      } catch (err: any) {
        btn.disabled = false;
        btn.dataset.confirmDelete = '0';
        btn.classList.remove('is-confirming');
        btn.textContent = '删除';
        showToast(err?.message || '删除跑图记录失败');
      }
    }
  });

  // Dialog close buttons, Escape cancel intercept, and backdrop click
  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => closeDialog((btn as HTMLElement).dataset.close!));
  });
  document.querySelectorAll('dialog.ef-dialog').forEach((dlg) => {
    const d = dlg as HTMLDialogElement;
    d.addEventListener('cancel', (e) => {
      e.preventDefault();
      closeDialog(d.id);
    });
    d.addEventListener('click', (e) => {
      if (e.target === d) closeDialog(d.id);
    });
  });

  // Theme switch with circular View Transition reveal
  $('btn-theme').addEventListener('click', async (e) => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    const flip = () => {
      state.themeOverride = next;
      applyTheme(next);
    };
    const btn = e.currentTarget as HTMLElement;
    const svt = (document as any).startViewTransition;
    if (!reducedMotion() && typeof svt === 'function') {
      const box = btn.getBoundingClientRect();
      const x = (e as MouseEvent).clientX || box.left + box.width / 2;
      const y = (e as MouseEvent).clientY || box.top + box.height / 2;
      const r = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
      const t = svt.call(document, flip);
      t.ready.then(() => {
        document.documentElement.animate(
          { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
          {
            duration: Math.max(260, Math.min(420, r / 3)),
            easing: 'cubic-bezier(0.7, 0, 0.2, 1)',
            pseudoElement: '::view-transition-new(root)',
          },
        );
      }).catch(() => {});
    } else {
      flip();
    }
    try {
      await callTool('app_save_settings', { theme: next });
    } catch {
      // Ignore
    }
  });

  $('btn-source').addEventListener('click', openSourceDialog);
  $('btn-source-inline').addEventListener('click', openSourceDialog);

  async function refreshFrontendAll(btn: HTMLButtonElement) {
    if (IS_WEB_MODE) {
      showToast('正在重载前端页面…');
      window.location.reload();
      return;
    }
    btn.disabled = true;
    try {
      imageCache.clear();
      coverCache.clear();
      atlasImageCache.clear();
      comfyImgCache.clear();
      cardThumbCache.clear();
      runThumbPending.clear();
      galleryThumbPending.clear();
      state.compLoaded = false;
      lastFlowNodesSig = '';
      lastGlobalBarSig = '';

      const snap = await callTool<any>('app_bootstrap');
      applySnapshot(snap);
      renderGlobalRunBar();
      applySplitWidths();
      applyGridDensity();
      applyPaneCollapse();
      void loadGallery(false);
      void pollGlobalLiveStatus();
      if (state.mode === 'flow') {
        await loadFlowPipeline(true);
      } else if (state.mode === 'comp') {
        await ensureCompositionData();
        if (state.compSubTab === 'atlas') renderAtlasView();
        else renderCompCurated(false);
      }

      const localBuild = String((window as any).__STRATA_BUILD__ || '');
      const diskBuild = String(snap?.diskBuildId || '');
      if (localBuild && diskBuild && localBuild !== diskBuild) {
        showToast('前端数据已刷新；检测到新版界面代码，关掉重开此面板标签即可切换新版 UI');
      } else {
        flashDone(btn);
        showToast('前端界面与缓存已全面刷新');
      }
    } catch (err: any) {
      showToast(err?.message || '刷新前端失败');
    } finally {
      btn.disabled = false;
    }
  }

  $('btn-refresh').addEventListener('click', (e) => {
    void refreshFrontendAll(e.currentTarget as HTMLButtonElement);
  });

  $('btn-restart').addEventListener('click', () => {
    void triggerServerRestartFlow($<HTMLButtonElement>('btn-restart'));
  });

  const openUpdateDialog = () => {
    const settingsDlg = document.getElementById('dlg-settings') as HTMLDialogElement | null;
    if (settingsDlg?.open) closeDialog('dlg-settings');
    renderUpdateUi();
    openDialog('dlg-update');
    void checkForPluginUpdate(true, false);
  };
  $('btn-update').addEventListener('click', openUpdateDialog);
  $('brand-version').addEventListener('click', openUpdateDialog);
  $('btn-set-open-update').addEventListener('click', openUpdateDialog);
  $('btn-upd-check').addEventListener('click', () => {
    void checkForPluginUpdate(true, false);
  });
  $('btn-upd-run').addEventListener('click', () => {
    void performPluginUpdate();
  });
  $('btn-upd-restart').addEventListener('click', () => {
    void triggerServerRestartFlow($<HTMLButtonElement>('btn-upd-restart'));
  });
  $('btn-upd-copy-repo').addEventListener('click', async () => {
    const url = state.pluginUpdate?.repoUrl || STRATA_REPO_URL;
    await copyTextToClipboard(url);
    flashDone($('btn-upd-copy-repo'));
    showToast('已复制 STRATA Studio 仓库地址');
  });

  $('btn-attach-wf').addEventListener('click', async () => {
    if (!state.activeWorkflow.hasApi) {
      showToast('请先载入工作流');
      return;
    }
    if (!canAttachToChat) {
      await copyTextToClipboard(buildWorkflowAttachBlock().text);
      flashDone($('btn-attach-wf'));
      showToast(IS_WEB_MODE ? '已复制工作流信息到剪贴板' : '当前为全局视图（无绑定对话），已复制工作流信息；从对话右侧边栏打开可直接附带');
      return;
    }
    attachedWorkflow = !attachedWorkflow;
    try {
      await syncAllAttachedContext();
      renderAttachButtons();
      if (attachedWorkflow) {
        flashDone($('btn-attach-wf'));
        showToast(`已将工作流「${state.activeWorkflow.title}」附带到聊天框`);
      } else {
        showToast('已从聊天框移除当前工作流');
      }
    } catch (err: any) {
      attachedWorkflow = !attachedWorkflow;
      renderAttachButtons();
      showToast(err?.message || '附带工作流失败');
    }
  });

  $('btn-attach-preset').addEventListener('click', async () => {
    if (!canAttachToChat) {
      await copyTextToClipboard(buildPresetAttachBlock().text);
      flashDone($('btn-attach-preset'));
      showToast(IS_WEB_MODE ? '已复制预设与 LoRA 栈到剪贴板' : '当前为全局视图（无绑定对话），已复制预设与 LoRA 栈；从对话右侧边栏打开可直接附带');
      return;
    }
    attachedPreset = !attachedPreset;
    try {
      await syncAllAttachedContext();
      renderAttachButtons();
      if (attachedPreset) {
        flashDone($('btn-attach-preset'));
        showToast(`已将预设「${state.draft.presetName}」附带到聊天框`);
      } else {
        showToast('已从聊天框移除当前预设');
      }
    } catch (err: any) {
      attachedPreset = !attachedPreset;
      renderAttachButtons();
      showToast(err?.message || '附带预设失败');
    }
  });

  let dirBrowserTargetInputId = '';
  let dirBrowserCurrentPath = '';
  let dirBrowserParentPath: string | null = null;

  const loadWebDirListing = async (targetPath?: string) => {
    const listEl = $('dir-list');
    listEl.innerHTML = `<div class="stack-empty">正在读取目录…</div>`;
    try {
      const res = await callTool<{ current: string; parent: string | null; dirs: Array<{ name: string; path: string }> }>(
        'app_list_directories',
        { path: targetPath || undefined },
      );
      dirBrowserCurrentPath = res.current || '';
      dirBrowserParentPath = res.parent ?? null;
      $('dir-current-path').textContent = dirBrowserCurrentPath || '磁盘列表';
      $('btn-dir-up').toggleAttribute('disabled', dirBrowserParentPath === null);
      $('btn-dir-confirm').toggleAttribute('disabled', !dirBrowserCurrentPath);
      if (!res.dirs || res.dirs.length === 0) {
        listEl.innerHTML = `<div class="stack-empty">此目录下没有子文件夹</div>`;
        return;
      }
      listEl.innerHTML = res.dirs
        .map(
          (d) =>
            `<button class="dir-item" data-dir-path="${esc(d.path)}" type="button"><span class="dir-glyph" aria-hidden="true"></span><span>${esc(d.name)}</span></button>`,
        )
        .join('');
    } catch (err: any) {
      listEl.innerHTML = `<div class="stack-empty">读取失败：${esc(err?.message || err)}</div>`;
    }
  };

  const openWebDirectoryBrowser = async (inputId: string, title: string) => {
    dirBrowserTargetInputId = inputId;
    $('dir-dlg-title').textContent = title;
    const init = ($<HTMLInputElement>(inputId).value || '').trim();
    openDialog('dlg-dir-browser');
    await loadWebDirListing(init || undefined);
  };

  $('btn-dir-up').addEventListener('click', () => {
    if (dirBrowserParentPath !== null) void loadWebDirListing(dirBrowserParentPath);
  });
  $('dir-list').addEventListener('click', (e) => {
    const item = (e.target as HTMLElement).closest('button[data-dir-path]') as HTMLButtonElement | null;
    if (!item) return;
    void loadWebDirListing(item.dataset.dirPath || '');
  });
  $('btn-dir-confirm').addEventListener('click', () => {
    if (!dirBrowserTargetInputId || !dirBrowserCurrentPath) return;
    $<HTMLInputElement>(dirBrowserTargetInputId).value = dirBrowserCurrentPath;
    closeDialog('dlg-dir-browser');
    showToast(`已选择目录：${dirBrowserCurrentPath}`);
  });

  const pickDirectoryIntoInput = async (btnId: string, inputId: string, title: string) => {
    if (IS_WEB_MODE && !IS_LOCAL_HOST) {
      await openWebDirectoryBrowser(inputId, title);
      return;
    }
    const btn = $<HTMLButtonElement>(btnId);
    const input = $<HTMLInputElement>(inputId);
    const origText = btn.textContent || '选择目录';
    btn.disabled = true;
    btn.textContent = '选择中…';
    try {
      const res = await callTool<{ path: string | null; cancelled: boolean }>('app_pick_directory', {
        title,
        initialPath: input.value.trim() || undefined,
      });
      if (!res.cancelled && res.path) {
        input.value = res.path;
        flashDone(btn);
        showToast(`已选择目录：${res.path}`);
      }
    } catch {
      await openWebDirectoryBrowser(inputId, title);
    } finally {
      btn.disabled = false;
      btn.textContent = origText;
    }
  };
  $('btn-pick-ws').addEventListener('click', () => void pickDirectoryIntoInput('btn-pick-ws', 'set-ws', '选择工作区目录'));
  $('btn-pick-out').addEventListener('click', () => void pickDirectoryIntoInput('btn-pick-out', 'set-out', '选择输出图片目录'));

  const parseSettingsWebPort = (): number | undefined => {
    const raw = Number($<HTMLInputElement>('set-web-port').value);
    if (Number.isInteger(raw) && raw >= 1024 && raw <= 65535) return raw;
    return undefined;
  };

  const launchWebInBrowser = async (triggerBtn?: HTMLElement | null) => {
    try {
      const res = await callTool<{ webStatus: typeof state.webStatus }>('app_web_control', { action: 'start' });
      if (res.webStatus) {
        state.webStatus = { ...state.webStatus, ...res.webStatus };
        renderWebControls();
      }
      const url = state.webStatus.url || `http://127.0.0.1:${state.webStatus.port || 8788}`;
      let opened = false;
      if (!IS_WEB_MODE && app.getHostCapabilities()?.openLinks) {
        try {
          await app.openLink({ url });
          opened = true;
        } catch {
          opened = false;
        }
      }
      if (!opened) {
        await callTool('app_web_control', { action: 'open' });
      }
      if (triggerBtn) flashDone(triggerBtn);
      showToast(`已在浏览器打开 ${url}`);
    } catch (err: any) {
      showToast(err?.message || '启动 Web 端失败');
    }
  };

  $('btn-web-open').addEventListener('click', () => void launchWebInBrowser($('btn-web-open')));
  $('btn-web-launch').addEventListener('click', () => void launchWebInBrowser($('btn-web-launch')));

  $('btn-web-toggle').addEventListener('click', async () => {
    const btn = $<HTMLButtonElement>('btn-web-toggle');
    const stopping = Boolean(state.webStatus.running);
    const port = parseSettingsWebPort();
    btn.disabled = true;
    try {
      const res = await callTool<{ webStatus: typeof state.webStatus }>('app_web_control', {
        action: stopping ? 'stop' : 'start',
        port: stopping ? undefined : port,
      });
      if (res.webStatus) {
        state.webStatus = { ...state.webStatus, ...res.webStatus };
        renderWebControls();
      }
      flashDone(btn);
      showToast(stopping ? 'Web 服务已停止' : `Web 服务已启动：${state.webStatus.url || ''}`);
    } catch (err: any) {
      showToast(err?.message || '操作失败');
    } finally {
      btn.disabled = false;
    }
  });

  $('btn-web-copy').addEventListener('click', async () => {
    const url = state.webStatus.url || `http://127.0.0.1:${state.webStatus.configuredPort || 8788}`;
    await copyTextToClipboard(url);
    flashDone($('btn-web-copy'));
    showToast(`已复制地址：${url}`);
  });

  $('btn-set-web-auto').addEventListener('click', async () => {
    const next = !state.webStatus.autoStart;
    state.webStatus.autoStart = next;
    renderWebControls();
    try {
      const res = await callTool<{ webStatus: typeof state.webStatus }>('app_web_control', {
        action: 'status',
        autoStart: next,
      });
      if (res.webStatus) state.webStatus = { ...state.webStatus, ...res.webStatus };
      renderWebControls();
      showToast(next ? '已开启随插件自动启动 Web 服务' : '已关闭自动启动，可随时点顶栏「Web端」启动');
    } catch (err: any) {
      state.webStatus.autoStart = !next;
      renderWebControls();
      showToast(err?.message || '保存开关失败');
    }
  });

  $('btn-settings').addEventListener('click', () => {
    $<HTMLInputElement>('set-url').value = state.comfyUrl;
    $<HTMLInputElement>('set-ws').value = state.workspaceDir;
    $<HTMLInputElement>('set-out').value = state.outputDir;
    $<HTMLInputElement>('set-web-port').value = String(state.webStatus.configuredPort || 8788);
    renderWebControls();
    renderSkillSettings();
    void refreshSkillStatus();
    openDialog('dlg-settings');
  });

  $('skill-scope-group').addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('[data-skill-scope]') as HTMLButtonElement | null;
    if (!btn) return;
    const scope = btn.dataset.skillScope;
    if (scope !== 'global-gemini' && scope !== 'workspace') return;
    state.skillInstallScope = scope;
    renderSkillSettings();
    renderPrevisView();
  });

  $('btn-skill-copy-url').addEventListener('click', async () => {
    const url = state.promptCraftSkill?.repoUrl || PROMPT_CRAFT_REPO_URL;
    await copyTextToClipboard(url);
    flashDone($('btn-skill-copy-url'));
    showToast('已复制 prompt-craft 仓库地址');
  });

  $('btn-skill-install').addEventListener('click', () => {
    void runInstallPromptCraft(state.skillInstallScope, $('btn-skill-install') as HTMLButtonElement);
  });

  $('btn-save-settings').addEventListener('click', async () => {
    try {
      const snap = await callTool('app_save_settings', {
        comfyUrl: $<HTMLInputElement>('set-url').value,
        workspaceDir: $<HTMLInputElement>('set-ws').value,
        outputDir: $<HTMLInputElement>('set-out').value,
        webPort: parseSettingsWebPort(),
        webAutoStart: state.webStatus.autoStart,
      });
      applySnapshot(snap);
      void loadGallery(true);
      flashDone($('btn-save-settings'));
      closeDialog('dlg-settings');
      showToast(state.online ? '设置已保存，ComfyUI 连接正常' : '设置已保存，但 ComfyUI 当前离线');
    } catch (err: any) {
      showToast(err?.message || '保存失败');
    }
  });

  // Preset controls
  $('btn-preset-save').addEventListener('click', async () => {
    if (state.selectedPresetIdx < 0) return;
    const existing = state.presets.presets[state.selectedPresetIdx];
    if (!existing) return;
    const keepName = existing.n;
    state.draft.presetName = keepName;
    state.presets.presets[state.selectedPresetIdx] = {
      n: keepName,
      rows: structuredClone(state.draft.rows),
    };
    try {
      const res = await callTool<{ syncedComfy: boolean }>('app_save_presets', state.presets);
      callTool('app_sync_draft', state.draft).catch(() => {});
      state.dirty = false;
      renderPresets();
      flashDone($('btn-preset-save'));
      showToast(res.syncedComfy ? `已覆盖保存「${keepName}」并同步到 ComfyUI` : `已覆盖保存「${keepName}」至本地缓存`);
    } catch (err: any) {
      showToast(err?.message || '保存预设失败');
    }
  });

  $('btn-preset-saveas').addEventListener('click', () => {
    nameDialogMode = 'saveas';
    $('name-dlg-title').textContent = '另存为预设';
    $<HTMLInputElement>('name-dlg-input').value = `${state.draft.presetName} 副本`;
    openDialog('dlg-name');
  });

  $('btn-preset-new').addEventListener('click', () => {
    nameDialogMode = 'new';
    $('name-dlg-title').textContent = '新建空白预设';
    $<HTMLInputElement>('name-dlg-input').value = '';
    openDialog('dlg-name');
  });

  $('name-dlg-ok').addEventListener('click', async () => {
    const name = $<HTMLInputElement>('name-dlg-input').value.trim();
    if (!name) return;
    if (nameDialogMode === 'new') {
      state.draft.rows = [];
    }
    state.draft.presetName = name;
    state.presets.presets.push({ n: name, rows: structuredClone(state.draft.rows) });
    state.selectedPresetIdx = state.presets.presets.length - 1;
    try {
      const res = await callTool<{ syncedComfy: boolean }>('app_save_presets', state.presets);
      state.dirty = false;
      closeDialog('dlg-name');
      renderAll(true);
      scheduleSyncDraft();
      showToast(res.syncedComfy ? '已新建并同步到 ComfyUI' : '已新建并保存到本地');
    } catch (err: any) {
      showToast(err?.message || '保存失败');
    }
  });

  $('btn-preset-del').addEventListener('click', async () => {
    try {
      await deletePresetByIndex(state.selectedPresetIdx);
    } catch {
      // Toast already shown by deletePresetByIndex
    }
  });

  // Stack delegation with GSAP FLIP reorder & wipe-out remove
  $('stack-list').addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button[data-act]') as HTMLButtonElement | null;
    if (!btn || removingRow) return;
    const act = btn.dataset.act;
    const idx = Number(btn.dataset.idx);
    const row = state.draft.rows[idx];
    if (!row) return;

    if (act === 'remove') {
      const rowEl = btn.closest('.stack-row') as HTMLElement | null;
      if (rowEl && !reducedMotion()) {
        removingRow = true;
        gsap.to(rowEl, {
          clipPath: 'inset(0 0 0 100%)',
          opacity: 0,
          duration: 0.16,
          ease: 'power2.in',
          onComplete: () => {
            const before = captureRowPositions();
            state.draft.rows.splice(idx, 1);
            renderStack(false);
            playRowFlip(before);
            scheduleSyncDraft();
            removingRow = false;
          },
        });
      } else {
        state.draft.rows.splice(idx, 1);
        renderStack(false);
        scheduleSyncDraft();
      }
      return;
    }

    if ((act === 'up' && idx > 0) || (act === 'down' && idx < state.draft.rows.length - 1)) {
      const before = captureRowPositions();
      const target = act === 'up' ? idx - 1 : idx + 1;
      [state.draft.rows[target], state.draft.rows[idx]] = [state.draft.rows[idx], state.draft.rows[target]];
      renderStack(false);
      playRowFlip(before);
      scheduleSyncDraft();
      return;
    }

    if (act === 'replace') {
      libReplaceIdx = idx;
      renderLibrary(true);
      openDialog('dlg-lib');
      return;
    }

    if (act === 'toggle') {
      row.on = !row.on;
    } else if (act === 'dec') {
      row.w = roundW(row.w - 0.05);
    } else if (act === 'inc') {
      row.w = roundW(row.w + 0.05);
    } else if (act === 'sweep') {
      state.draft.sweepTargetId = row.id;
      setAccordionOpen('btn-toggle-sweep', 'sweep-body', true, 'sweep-toggle-label');
      showToast(`已选为扫描目标：${displayName(row.id)}`);
    }
    renderStack(false);
    scheduleSyncDraft();
  });

  $('stack-list').addEventListener('input', (e) => {
    const el = e.target as HTMLInputElement;
    if (el.dataset.act !== 'range' && el.dataset.act !== 'num') return;
    const idx = Number(el.dataset.idx);
    const row = state.draft.rows[idx];
    if (!row) return;
    const val = roundW(Number(el.value));
    row.w = val;
    const wrap = el.closest('.row-weight');
    if (wrap) {
      const range = wrap.querySelector('.weight-range') as HTMLInputElement;
      const num = wrap.querySelector('.weight-num') as HTMLInputElement;
      if (el !== range) range.value = String(val);
      if (el !== num) num.value = val.toFixed(2);
      range.style.setProperty('--pct', weightPct(val));
    }
    scheduleSyncDraft();
  });

  // Seed & Prompt accordion
  $('seed-input').addEventListener('change', (e) => {
    state.draft.seed = Math.max(0, Math.floor(Number((e.target as HTMLInputElement).value) || 0));
    scheduleSyncDraft();
  });
  $('btn-lock-seed').addEventListener('click', () => {
    state.draft.lockSeed = !state.draft.lockSeed;
    renderSeedAndPrompt();
    scheduleSyncDraft();
  });
  $('btn-rand-seed').addEventListener('click', () => {
    state.draft.seed = Math.floor(100000000000 + Math.random() * 899999999999);
    renderSeedAndPrompt();
    scheduleSyncDraft();
  });

  $('btn-toggle-prompt').addEventListener('click', () => {
    const nextOpen = !$('prompt-body').classList.contains('is-open');
    setAccordionOpen('btn-toggle-prompt', 'prompt-body', nextOpen, 'prompt-caret-label');
  });
  $('prompt-input').addEventListener('input', (e) => {
    state.draft.prompt = (e.target as HTMLTextAreaElement).value;
    const neg = state.draft.negativePrompt || '';
    const posBrief = state.draft.prompt.replace(/\s+/g, ' ').slice(0, 62) || '无正向提示词';
    $('prompt-preview').textContent = neg ? `${posBrief} │ 负向已填` : posBrief;
    scheduleSyncDraft();
  });
  $('neg-prompt-input').addEventListener('input', (e) => {
    state.draft.negativePrompt = (e.target as HTMLTextAreaElement).value;
    const p = state.draft.prompt || '';
    const posBrief = p.replace(/\s+/g, ' ').slice(0, 62) || '无正向提示词';
    $('prompt-preview').textContent = state.draft.negativePrompt ? `${posBrief} │ 负向已填` : posBrief;
    scheduleSyncDraft();
  });
  const pasteIntoPrompt = async (target: 'pos' | 'neg', btnId: string) => {
    const btn = $(btnId) as HTMLButtonElement;
    btn.disabled = true;
    try {
      const text = await readClipboardText();
      if (!text) {
        showToast('剪贴板为空');
        return;
      }
      if (target === 'pos') {
        state.draft.prompt = text;
        $<HTMLTextAreaElement>('prompt-input').value = text;
      } else {
        state.draft.negativePrompt = text;
        $<HTMLTextAreaElement>('neg-prompt-input').value = text;
      }
      renderSeedAndPrompt();
      scheduleSyncDraft();
      flashDone(btn);
      showToast(target === 'pos' ? '已粘贴正向提示词' : '已粘贴反向提示词');
    } catch (err: any) {
      showToast(err?.message || '读取剪贴板失败');
    } finally {
      btn.disabled = false;
    }
  };
  $('btn-pos-copy').addEventListener('click', async () => {
    const text = state.draft.prompt || '';
    if (!text.trim()) {
      showToast('正向提示词为空');
      return;
    }
    await copyTextToClipboard(text);
    flashDone($('btn-pos-copy'));
    showToast('已复制正向提示词');
  });
  $('btn-neg-copy').addEventListener('click', async () => {
    const text = state.draft.negativePrompt || '';
    if (!text.trim()) {
      showToast('反向提示词为空');
      return;
    }
    await copyTextToClipboard(text);
    flashDone($('btn-neg-copy'));
    showToast('已复制反向提示词');
  });
  $('btn-prompt-copy-all').addEventListener('click', async () => {
    const pos = (state.draft.prompt || '').trim();
    const neg = (state.draft.negativePrompt || '').trim();
    if (!pos && !neg) {
      showToast('正/反向提示词均为空');
      return;
    }
    const combined = `[正向提示词]\n${pos || '（无）'}\n\n[反向提示词]\n${neg || '（无）'}`;
    await copyTextToClipboard(combined);
    flashDone($('btn-prompt-copy-all'));
    showToast('已复制正/反向提示词');
  });
  $('btn-pos-paste').addEventListener('click', () => void pasteIntoPrompt('pos', 'btn-pos-paste'));
  $('btn-neg-paste').addEventListener('click', () => void pasteIntoPrompt('neg', 'btn-neg-paste'));
  $('btn-pos-clear').addEventListener('click', () => {
    if (!state.draft.prompt && !$<HTMLTextAreaElement>('prompt-input').value) return;
    state.draft.prompt = '';
    $<HTMLTextAreaElement>('prompt-input').value = '';
    renderSeedAndPrompt();
    scheduleSyncDraft();
    flashDone($('btn-pos-clear'));
    showToast('已清空正向提示词');
  });
  $('btn-neg-clear').addEventListener('click', () => {
    if (!state.draft.negativePrompt && !$<HTMLTextAreaElement>('neg-prompt-input').value) return;
    state.draft.negativePrompt = '';
    $<HTMLTextAreaElement>('neg-prompt-input').value = '';
    renderSeedAndPrompt();
    scheduleSyncDraft();
    flashDone($('btn-neg-clear'));
    showToast('已清空反向提示词');
  });

  // Weight sweep accordion
  $('btn-toggle-sweep').addEventListener('click', () => {
    const nextOpen = !$('sweep-body').classList.contains('is-open');
    setAccordionOpen('btn-toggle-sweep', 'sweep-body', nextOpen, 'sweep-toggle-label');
  });
  $('sweep-weights').addEventListener('input', (e) => {
    state.draft.sweepWeights = (e.target as HTMLInputElement).value;
    scheduleSyncDraft();
  });
  document.querySelectorAll('.sweep-quick').forEach((btn) => {
    btn.addEventListener('click', () => {
      const vals = (btn as HTMLElement).dataset.vals || '';
      state.draft.sweepWeights = vals;
      $<HTMLInputElement>('sweep-weights').value = vals;
      scheduleSyncDraft();
    });
  });

  $('btn-run-sweep').addEventListener('click', async () => {
    const rawVals = $<HTMLInputElement>('sweep-weights').value
      .split(/[,，\s]+/)
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n) && n >= -2 && n <= 2)
      .slice(0, 8);
    if (rawVals.length === 0) {
      showToast('请输入有效的权重数值列表');
      return;
    }
    try {
      await callTool('app_sync_draft', state.draft);
      const res = await callTool<{ runs: RunRecord[]; seed: number }>('app_submit_run', {
        mode: 'sweep',
        sweepTargetId: state.draft.sweepTargetId,
        sweepWeights: rawVals,
      });
      state.draft.seed = res.seed;
      state.draft.lockSeed = true;
      state.runs.unshift(...res.runs.slice().reverse());
      if (res.runs[0]) {
        state.flowRunId = res.runs[0].id;
        state.flowSelectedKey = `run:${res.runs[0].id}`;
      }
      renderAll();
      ensurePolling();
      void pollGlobalLiveStatus();
      if (state.mode === 'flow') void loadFlowPipeline(true);
      flashDone($('btn-run-sweep'));
      showToast(`已提交 ${res.runs.length} 张权重扫描任务（锁定 Seed ${res.seed}）`);
    } catch (err: any) {
      showToast(err?.message || '提交扫描失败');
    }
  });

  // Skip second-pass toggle
  $('btn-skip-second').addEventListener('click', () => {
    state.draft.skipSecondPass = !state.draft.skipSecondPass;
    renderStatus();
    scheduleSyncDraft();
    showToast(state.draft.skipSecondPass ? '已开启跳过二采（极速对比）' : '已关闭跳过二采（将跑完整二采）');
  });

  // Model library
  $('btn-open-lib').addEventListener('click', () => {
    libReplaceIdx = null;
    renderLibrary(true);
    openDialog('dlg-lib');
  });
  $('lib-search').addEventListener('input', (e) => {
    state.libSearch = (e.target as HTMLInputElement).value;
    renderLibrary(false);
  });
  $('lib-fav-only').addEventListener('click', () => {
    state.libFavOnly = !state.libFavOnly;
    renderLibrary(true);
  });
  $('lib-folders').addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button[data-folder]') as HTMLButtonElement | null;
    if (!btn) return;
    state.libFolder = btn.dataset.folder || 'ALL';
    renderLibrary(true);
  });
  $('lib-list').addEventListener(
    'error',
    (e) => {
      const target = e.target as HTMLElement | null;
      if (!target || target.tagName !== 'IMG') return;
      const box = target.closest('.lib-cover') as HTMLElement | null;
      if (!box) return;
      const loraId = box.dataset.cover || '';
      if (loraId) coverCache.set(loraId, null);
      box.innerHTML = '<span>LORA</span>';
    },
    true,
  );
  $('lib-list').addEventListener('click', async (e) => {
    const coverEl = (e.target as HTMLElement).closest('.lib-cover') as HTMLElement | null;
    if (coverEl) {
      const img = coverEl.querySelector('img') as HTMLImageElement | null;
      const loraId = coverEl.dataset.cover || '';
      if (img && img.src && loraId) {
        await openPreviewLightbox({
          eyebrow: '// LORA PREVIEW',
          title: displayName(loraId),
          directDataUri: img.src,
          meta: loraId,
          atlasRelPath: null,
        });
        return;
      }
    }
    const favBtn = (e.target as HTMLElement).closest('button[data-lib-fav]') as HTMLButtonElement | null;
    if (favBtn) {
      const id = norm(favBtn.dataset.libFav!);
      const idx = state.presets.fav.findIndex((f) => sameLoraId(f, id));
      if (idx >= 0) state.presets.fav = state.presets.fav.filter((f) => !sameLoraId(f, id));
      else state.presets.fav.push(id);
      renderLibrary(false);
      callTool('app_save_presets', state.presets).catch(() => {});
      return;
    }
    const repBtn = (e.target as HTMLElement).closest('button[data-lib-replace]') as HTMLButtonElement | null;
    if (repBtn) {
      if (libReplaceIdx === null || !state.draft.rows[libReplaceIdx]) return;
      const newId = norm(repBtn.dataset.libReplace!);
      if (state.draft.rows.some((r, rIdx) => rIdx !== libReplaceIdx && sameLoraId(r.id, newId))) {
        showToast('该 LoRA 已存在于当前栈中');
        return;
      }
      const targetRow = state.draft.rows[libReplaceIdx];
      const oldId = targetRow.id;
      targetRow.id = newId;
      if (state.draft.sweepTargetId && sameLoraId(state.draft.sweepTargetId, oldId)) {
        state.draft.sweepTargetId = newId;
      }
      libReplaceIdx = null;
      closeDialog('dlg-lib');
      renderStack(false);
      scheduleSyncDraft();
      showToast(`已替换为：${displayName(newId)}（保留权重 ${targetRow.w.toFixed(2)}）`);
      return;
    }
    const addBtn = (e.target as HTMLElement).closest('button[data-lib-add]') as HTMLButtonElement | null;
    if (addBtn) {
      const id = norm(addBtn.dataset.libAdd!);
      const exists = state.draft.rows.some((r) => sameLoraId(r.id, id));
      if (exists) {
        state.draft.rows = state.draft.rows.filter((r) => !sameLoraId(r.id, id));
        renderStack(false);
        scheduleSyncDraft();
        renderLibrary(false);
        showToast(`已移出栈：${displayName(id)}`);
      } else {
        state.draft.rows.push({ id, w: 0.7, on: true });
        renderStack(true);
        scheduleSyncDraft();
        renderLibrary(false);
        showToast(`已加入：${displayName(id)}`);
      }
    }
  });

  // Source dialog tabs & actions
  $('tab-history').addEventListener('click', () => {
    $('tab-history').classList.add('active');
    $('tab-files').classList.remove('active');
    $('source-history').classList.remove('hidden');
    $('source-files').classList.add('hidden');
    staggerEnter($('source-history'), '.src-item', 8);
  });
  $('tab-files').addEventListener('click', () => {
    $('tab-files').classList.add('active');
    $('tab-history').classList.remove('active');
    $('source-files').classList.remove('hidden');
    $('source-history').classList.add('hidden');
    staggerEnter($('source-files'), '.src-item', 8);
  });
  $('source-files').addEventListener('click', async (e) => {
    const attBtn = (e.target as HTMLElement).closest('button[data-attach-wf]') as HTMLButtonElement | null;
    if (attBtn) {
      const wfPath = attBtn.dataset.attachWf || '';
      const w = state.workflows.find((x) => norm(x.path) === norm(wfPath));
      if (!w) return;
      const item = buildWorkspaceWorkflowAttachItem(w);
      if (!canAttachToChat) {
        await copyTextToClipboard(item.text);
        flashDone(attBtn);
        showToast(IS_WEB_MODE ? '已复制工作流信息到剪贴板' : '当前为全局视图（无绑定对话），已复制工作流信息；从对话右侧边栏打开可直接附带');
        return;
      }
      const key = `wf:${norm(w.path)}`;
      const adding = !attachedSourceWorkflows.has(key);
      const prevVal = attachedSourceWorkflows.get(key);
      if (adding) attachedSourceWorkflows.set(key, item);
      else attachedSourceWorkflows.delete(key);
      try {
        await syncAllAttachedContext();
        refreshAllAttachUi();
        if (adding) {
          flashDone(attBtn);
          showToast(`已将工作流「${w.name}」附带到聊天框`);
        } else {
          showToast(`已从聊天框移除工作流「${w.name}」`);
        }
      } catch (err: any) {
        if (adding) attachedSourceWorkflows.delete(key);
        else if (prevVal) attachedSourceWorkflows.set(key, prevVal);
        refreshAllAttachUi();
        showToast(err?.message || '附带工作流失败');
      }
      return;
    }
    const btn = (e.target as HTMLElement).closest('button[data-load-wf]') as HTMLButtonElement | null;
    if (!btn) return;
    try {
      const snap = await callTool('app_load_workflow', { workflowPath: btn.dataset.loadWf });
      applySnapshot(snap);
      closeDialog('dlg-source');
      showToast(`已载入工作流：${state.activeWorkflow.title}`);
    } catch (err: any) {
      showToast(err?.message || '载入失败');
    }
  });
  $('source-history').addEventListener('click', async (e) => {
    const attBtn = (e.target as HTMLElement).closest('button[data-attach-hist]') as HTMLButtonElement | null;
    if (attBtn) {
      const pid = attBtn.dataset.attachHist || '';
      const h = state.sourceHistory.find((x) => x.promptId === pid);
      if (!h) return;
      const item = buildHistoryWorkflowAttachItem(h);
      if (!canAttachToChat) {
        await copyTextToClipboard(item.text);
        flashDone(attBtn);
        showToast(IS_WEB_MODE ? '已复制历史工作流信息到剪贴板' : '当前为全局视图（无绑定对话），已复制历史工作流信息；从对话右侧边栏打开可直接附带');
        return;
      }
      const key = `hist:${h.promptId}`;
      const adding = !attachedSourceWorkflows.has(key);
      const prevVal = attachedSourceWorkflows.get(key);
      if (adding) attachedSourceWorkflows.set(key, item);
      else attachedSourceWorkflows.delete(key);
      try {
        await syncAllAttachedContext();
        refreshAllAttachUi();
        if (adding) {
          flashDone(attBtn);
          showToast(`已将历史工作流「${h.title}」附带到聊天框`);
        } else {
          showToast(`已从聊天框移除历史工作流「${h.title}」`);
        }
      } catch (err: any) {
        if (adding) attachedSourceWorkflows.delete(key);
        else if (prevVal) attachedSourceWorkflows.set(key, prevVal);
        refreshAllAttachUi();
        showToast(err?.message || '附带历史工作流失败');
      }
      return;
    }
    const btn = (e.target as HTMLElement).closest('button[data-load-hist]') as HTMLButtonElement | null;
    if (!btn) return;
    try {
      const snap = await callTool('app_load_workflow', { historyPromptId: btn.dataset.loadHist });
      applySnapshot(snap);
      closeDialog('dlg-source');
      showToast(`已捕获历史跑图：${state.activeWorkflow.title}`);
    } catch (err: any) {
      showToast(err?.message || '捕获失败');
    }
  });
  $('att-chips').addEventListener('click', (e) => {
    const rm = (e.target as HTMLElement).closest('button.att-chip-rm[data-att-kind][data-att-key]') as HTMLButtonElement | null;
    if (!rm) return;
    const kind = rm.dataset.attKind as AttachedEntry['kind'];
    const key = rm.dataset.attKey || '';
    void removeAttachedEntry(kind, key);
  });
  $('btn-att-clear').addEventListener('click', () => {
    void clearAllAttachedContext();
  });

  // Runs strip
  $('runs-strip').addEventListener('click', async (e) => {
    if (runsBatchMode) {
      const card = (e.target as HTMLElement).closest('.run-card[data-run]') as HTMLElement | null;
      if (!card) return;
      e.preventDefault();
      e.stopPropagation();
      const rid = card.dataset.run || '';
      if (!rid) return;
      if ((e as MouseEvent).shiftKey && lastSelectedRunId) {
        const idxA = state.runs.findIndex((x) => x.id === lastSelectedRunId);
        const idxB = state.runs.findIndex((x) => x.id === rid);
        if (idxA >= 0 && idxB >= 0) {
          const [lo, hi] = idxA < idxB ? [idxA, idxB] : [idxB, idxA];
          const shouldSelect = !selectedRunIds.has(rid);
          for (let i = lo; i <= hi; i++) {
            if (shouldSelect) selectedRunIds.add(state.runs[i].id);
            else selectedRunIds.delete(state.runs[i].id);
          }
        }
      } else if (selectedRunIds.has(rid)) {
        selectedRunIds.delete(rid);
      } else {
        selectedRunIds.add(rid);
      }
      lastSelectedRunId = rid;
      resetRunsBatchConfirm();
      renderRuns();
      return;
    }
    const el = (e.target as HTMLElement).closest('[data-ract]') as HTMLElement | null;
    if (!el) return;
    const act = el.dataset.ract;
    const id = el.dataset.id!;
    if (act === 'abort') {
      e.stopPropagation();
      await abortTask({ runId: id, triggerBtn: el as HTMLButtonElement });
      return;
    }
    if (act === 'capture' || act === 'restore') {
      await executeCardCapture('run', id, 'all', el as HTMLButtonElement);
    } else if (act === 'saveas') {
      const r = state.runs.find((x) => x.id === id);
      if (!r || !r.hasImage) return;
      await handleSaveImageAsAction(
        {
          imagePath: r.localOutputPath || undefined,
          comfyImageRef: !r.localOutputPath ? (r.comfyImage || undefined) : undefined,
          filename: r.localOutputPath ? norm(r.localOutputPath).split('/').pop() || `${r.presetName}.png` : (r.comfyImage?.filename || `${r.presetName}.png`),
        },
        el as HTMLButtonElement,
      );
    } else if (act === 'copyimg') {
      const r = state.runs.find((x) => x.id === id);
      if (!r || !r.hasImage) return;
      await handleCopyImageAction(
        {
          imagePath: r.localOutputPath || undefined,
          comfyImageRef: !r.localOutputPath ? (r.comfyImage || undefined) : undefined,
          filename: r.localOutputPath ? norm(r.localOutputPath).split('/').pop() || `${r.presetName}.png` : (r.comfyImage?.filename || `${r.presetName}.png`),
        },
        el as HTMLButtonElement,
      );
    } else if (act === 'copymeta') {
      await executeCardCopy('run', id, 'meta', el as HTMLButtonElement);
    } else if (act === 'fullpass') {
      try {
        const res = await callTool<{ runs: RunRecord[] }>('app_submit_run', {
          mode: 'single',
          fullPassFromRunId: id,
        });
        state.runs.unshift(...res.runs);
        if (res.runs[0]) {
          state.flowRunId = res.runs[0].id;
          state.flowSelectedKey = `run:${res.runs[0].id}`;
        }
        renderRuns();
        ensurePolling();
        void pollGlobalLiveStatus();
        showToast('已提交同种子完整二采精出任务');
        await switchMode('flow');
      } catch (err: any) {
        showToast(err?.message || '提交二采精出失败');
      }
    } else if (act === 'flow') {
      state.flowRunId = id;
      state.flowSelectedKey = `run:${id}`;
      await switchMode('flow');
    } else if (act === 'inspect') await openCompareDialog(id);
    else if (act === 'attach') {
      const r = state.runs.find((x) => x.id === id);
      if (!r) return;
      if (!canAttachToChat) {
        await copyTextToClipboard(buildRunAttachBlock(r).text);
        const btn = document.querySelector(`.run-card[data-run="${CSS.escape(id)}"] button[data-ract="attach"]`) as HTMLElement | null;
        flashDone(btn);
        showToast(IS_WEB_MODE ? '已复制对比图与 LoRA 参数到剪贴板' : '当前为全局视图（无绑定对话），已复制对比图信息；从对话右侧边栏打开可直接附带');
        return;
      }
      const adding = !attachedRunIds.has(id);
      if (adding) attachedRunIds.add(id);
      else attachedRunIds.delete(id);
      try {
        await syncAllAttachedContext();
        renderRuns();
        if (adding) {
          const freshBtn = document.querySelector(`.run-card[data-run="${CSS.escape(id)}"] button[data-ract="attach"]`) as HTMLElement | null;
          flashDone(freshBtn);
          showToast(`已将 #${pad2(r.index)} 附带到聊天框（共 ${attachedRunIds.size} 张）`);
        } else {
          showToast(`已从聊天框移除 #${pad2(r.index)}`);
        }
      } catch (err: any) {
        if (adding) attachedRunIds.delete(id);
        else attachedRunIds.add(id);
        showToast(err?.message || '附带失败');
      }
    } else if (act === 'collect') await openCollectExemplarDialog(id);
    else if (act === 'delete') {
      const btn = el as HTMLButtonElement;
      if (runsConfirmId !== id || btn.dataset.confirmDelete !== '1') {
        document.querySelectorAll('#runs-strip button[data-ract="delete"].is-confirming').forEach((prev) => {
          prev.classList.remove('is-confirming');
          (prev as HTMLButtonElement).dataset.confirmDelete = '0';
          prev.textContent = '删除';
        });
        if (runsConfirmTimer) clearTimeout(runsConfirmTimer);
        runsConfirmId = id;
        btn.dataset.confirmDelete = '1';
        btn.classList.add('is-confirming');
        btn.textContent = '确认删除';
        runsConfirmTimer = window.setTimeout(() => {
          runsConfirmTimer = null;
          if (runsConfirmId === id) {
            runsConfirmId = '';
            btn.dataset.confirmDelete = '0';
            btn.classList.remove('is-confirming');
            btn.textContent = '删除';
          }
        }, 3500);
        return;
      }
      if (runsConfirmTimer) {
        clearTimeout(runsConfirmTimer);
        runsConfirmTimer = null;
      }
      runsConfirmId = '';
      btn.disabled = true;
      btn.textContent = '删除中…';
      const removed = state.runs.find((r) => r.id === id);
      try {
        await callTool('app_delete_run', { runId: id });
        state.runs = state.runs.filter((r) => r.id !== id);
        imageCache.delete(id);
        cardThumbCache.delete(`run:${id}`);
        metaReportCache.delete(`run:${id}`);
        if (attachedRunIds.delete(id)) {
          syncAllAttachedContext().catch(() => {});
        }
        renderRuns();
        showToast(removed ? `已删除对比记录 #${pad2(removed.index)}` : '已删除对比记录');
      } catch (err: any) {
        btn.disabled = false;
        btn.dataset.confirmDelete = '0';
        btn.classList.remove('is-confirming');
        btn.textContent = '删除';
        showToast(err?.message || '删除失败');
      }
    }
  });

  // Compare dialog
  $('btn-open-compare').addEventListener('click', () => openCompareDialog());
  $('cmp-restore-a').addEventListener('click', () => {
    restoreRun(ddCmpA.getValue());
    closeDialog('dlg-compare');
  });
  $('cmp-restore-b').addEventListener('click', () => {
    restoreRun(ddCmpB.getValue());
    closeDialog('dlg-compare');
  });
  $('cmp-restore-c').addEventListener('click', () => {
    restoreRun(ddCmpC.getValue());
    closeDialog('dlg-compare');
  });
  $('cmp-restore-d').addEventListener('click', () => {
    restoreRun(ddCmpD.getValue());
    closeDialog('dlg-compare');
  });

  // Action bar
  $('btn-rerun').addEventListener('click', async () => {
    if (submittingSingleRun) return;
    const wasActive = isAnyTaskActive();
    submittingSingleRun = true;
    try {
      await callTool('app_sync_draft', state.draft);
      const res = await callTool<{ runs: RunRecord[] }>('app_submit_run', { mode: 'single' });
      state.runs.unshift(...res.runs);
      const created = res.runs[0];
      if (created && !wasActive) {
        state.flowRunId = created.id;
        state.flowSelectedKey = `run:${created.id}`;
      }
      renderRuns();
      syncActiveActionButtons();
      ensurePolling();
      void pollGlobalLiveStatus();
      if (state.mode === 'flow') void loadFlowPipeline(false);
      flashDone($('btn-rerun'));
      if (state.mode === 'flow') flashDone($('btn-flow-rerun'));
      if (created) {
        showToast(
          wasActive
            ? `已加入跑图队列（#${pad2(created.index)} 排队中）`
            : `已提交跑图任务（#${pad2(created.index)}）`,
        );
      } else {
        showToast(wasActive ? '已加入跑图队列' : '已提交跑图任务');
      }
    } catch (err: any) {
      showToast(err?.message || '提交失败');
    } finally {
      submittingSingleRun = false;
    }
  });

  $('btn-interrupt').addEventListener('click', (e) => {
    void abortTask({ triggerBtn: e.currentTarget as HTMLButtonElement });
  });

  $('btn-attach-ctx').addEventListener('click', async () => {
    const prevWf = attachedWorkflow;
    const prevPreset = attachedPreset;
    attachedWorkflow = Boolean(state.activeWorkflow.hasApi);
    attachedPreset = true;
    try {
      await syncAllAttachedContext();
      renderAttachButtons();
      flashDone($('btn-attach-ctx'));
      showToast('已将当前工作流与预设附带到下一条对话');
    } catch (err: any) {
      attachedWorkflow = prevWf;
      attachedPreset = prevPreset;
      renderAttachButtons();
      showToast(err?.message || '附带失败');
    }
  });

  $('btn-ask-review').addEventListener('click', async () => {
    try {
      await app.sendMessage({
        role: 'user',
        content: [
          {
            type: 'text',
            text: `请结合以下 STRATA Studio 配置与最新成图帮我评估当前 LoRA 权重是否合适，并给出下一步微调建议：\n\n${buildContextSummary()}`,
          },
        ],
      });
      clearLocalAttachedState();
      flashDone($('btn-ask-review'));
      showToast('已发送到对话');
    } catch (err: any) {
      showToast(err?.message || '发送失败');
    }
  });

  // === Mode 02: Composition Atlas & Playbooks ===
  ddExComp = new EfDropdown($('dd-ex-comp'), (compId) => {
    syncExemplarPlaybookDropdown(compId);
  });
  ddExPlay = new EfDropdown($('dd-ex-play'));
  ddPbComp = new EfDropdown($('dd-pb-comp'));
  ddFlowRun = new EfDropdown($('dd-flow-run'), (val) => {
    state.flowSelectedKey = val;
    if (val.startsWith('run:')) state.flowRunId = val.slice(4);
    void loadFlowPipeline(true);
  });
  ddPrevisSession = new EfDropdown($('dd-previs-session'), (sid) => {
    state.previsSelectedId = sid;
    void loadPrevisSession(sid);
  });
  $('btn-toggle-previs').addEventListener('click', () => {
    const curOpen = $('flow-split').classList.contains('has-previs');
    if (curOpen) {
      state.previsUserOverride = 'closed';
      renderPrevisView();
    } else {
      state.previsUserOverride = 'open';
      if (state.previsData?.activeSession) {
        renderPrevisView();
      } else {
        void loadPrevisSession(state.previsSelectedId || undefined);
      }
    }
    requestAnimationFrame(applySplitWidths);
  });
  $('btn-previs-hide').addEventListener('click', () => {
    state.previsUserOverride = 'closed';
    renderPrevisView();
    requestAnimationFrame(applySplitWidths);
  });
  $('flow-previs-body').addEventListener('click', async (e) => {
    const target = e.target as HTMLElement;
    const skillScopeBtn = target.closest('[data-skill-scope]') as HTMLButtonElement | null;
    if (skillScopeBtn) {
      const scope = skillScopeBtn.dataset.skillScope;
      if (scope === 'global-gemini' || scope === 'workspace') {
        state.skillInstallScope = scope;
        renderSkillSettings();
        lastPrevisSig = '';
        renderPrevisView();
      }
      return;
    }
    const skillActBtn = target.closest('[data-skill-act]') as HTMLButtonElement | null;
    if (skillActBtn) {
      const act = skillActBtn.dataset.skillAct;
      if (act === 'install') {
        void runInstallPromptCraft(state.skillInstallScope, skillActBtn);
      } else if (act === 'copy-url') {
        await copyTextToClipboard(state.promptCraftSkill?.repoUrl || PROMPT_CRAFT_REPO_URL);
        flashDone(skillActBtn);
        showToast('已复制 prompt-craft 仓库地址');
      } else if (act === 'open-settings') {
        ($('btn-settings') as HTMLButtonElement).click();
      }
      return;
    }
    const imgCard = target.closest('[data-previs-img]') as HTMLElement | null;
    if (imgCard) {
      const imgPath = imgCard.dataset.previsImg || '';
      const label = imgCard.dataset.previsLabel || '3D 预演图';
      if (!imgPath) return;
      await openPreviewLightbox({
        eyebrow: '// 3D PRE-VIS PASS',
        title: label,
        imagePath: imgPath,
        meta: imgPath,
        atlasRelPath: null,
      });
      return;
    }
    const copyBtn = target.closest('[data-previs-copy-prompt]') as HTMLButtonElement | null;
    if (copyBtn) {
      const txt = state.previsData?.activeSession?.finalPrompt || '';
      if (!txt) return;
      await copyTextToClipboard(txt);
      flashDone(copyBtn);
      showToast('已复制预演提示词');
      return;
    }
    const applyBtn = target.closest('[data-previs-apply-prompt]') as HTMLButtonElement | null;
    if (applyBtn) {
      const txt = state.previsData?.activeSession?.finalPrompt || '';
      if (!txt) return;
      state.draft.prompt = txt;
      renderSeedAndPrompt();
      scheduleSyncDraft();
      flashDone(applyBtn);
      showToast('已填入正向提示词框');
      return;
    }
    const jumpBtn = target.closest('[data-previs-jump-run]') as HTMLElement | null;
    if (jumpBtn) {
      const pid = jumpBtn.dataset.previsJumpRun || '';
      if (!pid) return;
      const hitRun = state.runs.find((r) => r.promptId === pid);
      state.flowSelectedKey = hitRun ? `run:${hitRun.id}` : `prompt:${pid}`;
      if (hitRun) state.flowRunId = hitRun.id;
      void loadFlowPipeline(true);
    }
  });

  // Flow view controls
  $('mode-flow').addEventListener('click', () => void switchMode('flow'));
  $('btn-global-run-detail').addEventListener('click', async () => {
    const key = state.liveStatus.liveKey || state.flowLiveKey;
    if (key) {
      state.flowSelectedKey = key;
      if (key.startsWith('run:')) state.flowRunId = key.slice(4);
    }
    await switchMode('flow', true);
    const runningNode = document.querySelector('#flow-nodes .flow-node.st-running');
    runningNode?.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
  });
  $('btn-global-run-abort').addEventListener('click', (e) => {
    const liveKey = state.liveStatus.liveKey || '';
    const runId = liveKey.startsWith('run:') ? liveKey.slice(4) : undefined;
    const promptId =
      state.liveStatus.promptId ||
      (liveKey.startsWith('prompt:') ? liveKey.slice(7) : undefined);
    void abortTask({ runId, promptId, triggerBtn: e.currentTarget as HTMLButtonElement });
  });
  $('btn-flow-live').addEventListener('click', () => void loadFlowPipeline(true, true));
  $('btn-flow-abort').addEventListener('click', (e) => {
    const p = state.flowPipeline;
    void abortTask({
      runId: p?.runId || undefined,
      promptId: p?.promptId || undefined,
      triggerBtn: e.currentTarget as HTMLButtonElement,
    });
  });
  $('btn-flow-refresh').addEventListener('click', () => void loadFlowPipeline(true));
  $('btn-flow-sync').addEventListener('click', () => void loadFlowPipeline(true));
  $('btn-flow-rerun').addEventListener('click', () => $('btn-rerun').click());
  $('btn-flow-interrupt').addEventListener('click', (e) => {
    void abortTask({ triggerBtn: e.currentTarget as HTMLButtonElement });
  });
  $('flow-filter-chips').addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button[data-ffilter]') as HTMLButtonElement | null;
    if (!btn) return;
    state.flowFilter = (btn.dataset.ffilter as 'key' | 'images' | 'all') || 'key';
    renderFlowView();
  });
  $('flow-nodes').addEventListener('click', async (e) => {
    const imgCard = (e.target as HTMLElement).closest('.flow-img-card') as HTMLElement | null;
    if (!imgCard) return;
    const isLive = imgCard.dataset.live === '1';
    const nodeTitle = imgCard.dataset.title || '节点输出';
    if (isLive) {
      const uri = state.flowPipeline?.livePreviewDataUri || null;
      if (!uri) return;
      await openPreviewLightbox({
        eyebrow: '// LIVE PREVIEW',
        title: nodeTitle,
        meta: '采样过程中的实时潜空间预览图（点击切换 1:1 放大）',
        directDataUri: uri,
        atlasRelPath: null,
      });
      return;
    }
    const filename = imgCard.dataset.file || '';
    const subfolder = imgCard.dataset.sub || '';
    const type = (imgCard.dataset.type as 'output' | 'temp' | 'input') || 'output';
    if (!filename) return;
    await openPreviewLightbox({
      eyebrow: '// NODE OUTPUT',
      title: nodeTitle,
      meta: `${type}: ${subfolder ? subfolder + '/' : ''}${filename}`,
      comfyImageRef: { filename, subfolder, type },
      atlasRelPath: null,
    });
  });

  // Playbook editor chip pickers & save
  $('pb-ratio-picks').addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button[data-pbratio]') as HTMLButtonElement | null;
    if (!btn) return;
    const val = btn.dataset.pbratio!;
    if (pbSelectedRatios.has(val)) {
      if (pbSelectedRatios.size > 1) pbSelectedRatios.delete(val);
    } else {
      pbSelectedRatios.add(val);
    }
    renderPlaybookEditorChips();
  });
  $('pb-tag-picks').addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button[data-pbtag]') as HTMLButtonElement | null;
    if (!btn) return;
    const val = btn.dataset.pbtag!;
    if (pbSelectedTags.has(val)) pbSelectedTags.delete(val);
    else pbSelectedTags.add(val);
    renderPlaybookEditorChips();
  });
  $('btn-pb-save').addEventListener('click', async () => {
    const compositionId = ddPbComp.getValue();
    const title = $<HTMLInputElement>('pb-input-title').value.trim();
    const shotType = $<HTMLInputElement>('pb-input-shot').value.trim();
    const cameraHint = $<HTMLInputElement>('pb-input-camera').value.trim();
    const placement = $<HTMLTextAreaElement>('pb-input-placement').value.trim();
    const pitfall = $<HTMLInputElement>('pb-input-pitfall').value.trim();
    const promptGuide = $<HTMLTextAreaElement>('pb-input-guide').value.trim();
    if (!compositionId || !title || !promptGuide) {
      showToast('请填写所属构图、玩法名称与构图指令');
      return;
    }
    try {
      const res = await callTool<{
        playbook: CompositionPlaybook & { compositionId: string };
        compositions: CuratedComposition[];
      }>('app_save_custom_playbook', {
        id: editingPlaybookId || undefined,
        compositionId,
        title,
        tags: Array.from(pbSelectedTags),
        ratios: Array.from(pbSelectedRatios),
        shotType,
        cameraHint,
        placement,
        pitfall,
        promptGuide,
      });
      state.compositions = res.compositions || state.compositions;
      state.selectedCompId = compositionId;
      state.selectedPlaybookId = res.playbook.id;
      flashDone($('btn-pb-save'));
      closeDialog('dlg-playbook');
      renderCompGridOnly();
      renderCompDetail();
      showToast(editingPlaybookId ? '已更新自定义玩法' : '已添加自定义玩法');
    } catch (err: any) {
      showToast(err?.message || '保存玩法失败');
    }
  });

  $('mode-lora').addEventListener('click', () => switchMode('lora'));
  $('mode-comp').addEventListener('click', () => switchMode('comp'));
  $('ctab-curated').addEventListener('click', () => switchCompSubTab('curated'));
  $('ctab-atlas').addEventListener('click', () => switchCompSubTab('atlas'));

  $('comp-search').addEventListener('input', (e) => {
    state.compSearch = (e.target as HTMLInputElement).value;
    renderCompCurated(false);
  });
  $('comp-tag-chips').addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button[data-ctag]') as HTMLButtonElement | null;
    if (!btn) return;
    state.compTag = btn.dataset.ctag || 'ALL';
    renderCompCurated(true);
  });
  $('comp-ratio-chips').addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button[data-cratio]') as HTMLButtonElement | null;
    if (!btn) return;
    state.compRatio = btn.dataset.cratio || 'ALL';
    renderCompCurated(true);
  });
  $('comp-grid').addEventListener('click', (e) => {
    const card = (e.target as HTMLElement).closest('.comp-card') as HTMLElement | null;
    if (!card) return;
    const id = card.dataset.cid!;
    state.selectedCompId = id;
    const comp = state.compositions.find((c) => c.id === id);
    if (comp?.playbooks[0]) state.selectedPlaybookId = comp.playbooks[0].id;
    renderCompCurated(false);
  });

  $('comp-detail').addEventListener('click', async (e) => {
    const target = e.target as HTMLElement;
    const pb = target.closest('.playbook-item') as HTMLElement | null;
    if (pb) {
      state.selectedPlaybookId = pb.dataset.pid!;
      renderCompDetail();
      return;
    }
    const refThumb = target.closest('[data-prev-atlas]') as HTMLElement | null;
    if (refThumb) {
      const rel = refThumb.dataset.prevAtlas!;
      const item = state.atlasItems.find((x) => x.relPath === rel);
      await openPreviewLightbox({
        eyebrow: '// ATLAS REFERENCE',
        title: item ? `${item.code ? item.code + ' · ' : ''}${item.name}` : rel,
        imagePath: rel,
        meta: `${state.atlasRoot}/${rel}`,
        atlasRelPath: rel,
      });
      return;
    }
    const addExBtn = target.closest('#btn-open-add-ex') as HTMLElement | null;
    if (addExBtn) {
      await openCollectExemplarDialog(null);
      return;
    }
    const newPbBtn = target.closest('#btn-open-new-pb') as HTMLElement | null;
    if (newPbBtn) {
      await openPlaybookDialog({ mode: 'new', compositionId: state.selectedCompId });
      return;
    }
    const editPbBtn = target.closest('[data-pb-edit]') as HTMLElement | null;
    if (editPbBtn) {
      const sel = getSelectedPlaybook();
      if (sel && sel.pb.id === editPbBtn.dataset.pbEdit) {
        await openPlaybookDialog({ mode: 'edit', compositionId: sel.comp.id, source: sel.pb });
      }
      return;
    }
    const clonePbBtn = target.closest('[data-pb-clone]') as HTMLElement | null;
    if (clonePbBtn) {
      const sel = getSelectedPlaybook();
      if (sel && sel.pb.id === clonePbBtn.dataset.pbClone) {
        await openPlaybookDialog({ mode: 'clone', compositionId: sel.comp.id, source: sel.pb });
      }
      return;
    }
    const delPbBtn = target.closest('[data-pb-del]') as HTMLElement | null;
    if (delPbBtn) {
      const pbId = delPbBtn.dataset.pbDel!;
      try {
        const res = await callTool<{ compositions: CuratedComposition[] }>('app_delete_custom_playbook', { id: pbId });
        state.compositions = res.compositions || state.compositions;
        if (attachedPlaybooks.delete(`${state.selectedCompId}::${pbId}`) && canAttachToChat) {
          syncAllAttachedContext().catch(() => {});
        }
        const curComp = state.compositions.find((c) => c.id === state.selectedCompId);
        state.selectedPlaybookId = curComp?.playbooks[0]?.id || '';
        renderCompGridOnly();
        renderCompDetail();
        showToast('已删除自定义玩法');
      } catch (err: any) {
        showToast(err?.message || '删除玩法失败');
      }
      return;
    }
    const exDel = target.closest('[data-ex-del]') as HTMLElement | null;
    if (exDel) {
      const exId = exDel.dataset.exDel!;
      try {
        const res = await callTool<{ userStore: { exemplars: CompositionExemplar[]; starredAtlas: string[] } }>('app_delete_exemplar', { id: exId });
        state.exemplars = res.userStore.exemplars;
        renderCompDetail();
        renderCompGridOnly();
        showToast('已移除模范样图');
      } catch (err: any) {
        showToast(err?.message || '移除失败');
      }
      return;
    }
    const exThumb = target.closest('[data-ex-prev]') as HTMLElement | null;
    if (exThumb) {
      const ex = state.exemplars.find((x) => x.id === exThumb.dataset.exPrev);
      if (ex) {
        const loraText = ex.rows?.filter((r) => r.on && r.w !== 0).map((r) => `${displayName(r.id)}:${r.w.toFixed(2)}`).join(' · ');
        const meta = [
          ex.note ? `备注：${ex.note}` : '',
          ex.seed !== undefined ? `Seed ${ex.seed}` : '',
          loraText ? `LoRA：${loraText}` : '',
          `文件：${ex.imagePath}`,
        ].filter(Boolean).join('\n');
        await openPreviewLightbox({
          eyebrow: '// EXEMPLAR',
          title: ex.title,
          imagePath: ex.imagePath,
          meta,
          atlasRelPath: null,
        });
      }
    }
  });

  // Exemplar upload picker, drag-and-drop & paste
  $('btn-ex-pick').addEventListener('click', (e) => {
    e.stopPropagation();
    $<HTMLInputElement>('ex-file-input').click();
  });
  $('ex-dropzone').addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('button')) return;
    $<HTMLInputElement>('ex-file-input').click();
  });
  $('btn-ex-clear').addEventListener('click', (e) => {
    e.stopPropagation();
    resetExemplarUpload();
  });
  $('ex-file-input').addEventListener('change', (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (file) void handleExemplarFile(file);
  });
  $('ex-dropzone').addEventListener('dragover', (e) => {
    e.preventDefault();
    $('ex-dropzone').classList.add('is-dragover');
  });
  $('ex-dropzone').addEventListener('dragleave', () => {
    $('ex-dropzone').classList.remove('is-dragover');
  });
  $('ex-dropzone').addEventListener('drop', (e) => {
    e.preventDefault();
    $('ex-dropzone').classList.remove('is-dragover');
    const files = Array.from(e.dataTransfer?.files || []);
    const imgFile = files.find((f) => f.type.startsWith('image/'));
    if (imgFile) void handleExemplarFile(imgFile);
    else showToast('请拖入 PNG / JPG / WEBP 图片文件');
  });
  $('dlg-exemplar').addEventListener('paste', (e) => {
    if (exemplarSourceRunId) return;
    const items = Array.from((e as ClipboardEvent).clipboardData?.items || []);
    const imgItem = items.find((it) => it.type.startsWith('image/'));
    const file = imgItem?.getAsFile();
    if (file) {
      e.preventDefault();
      void handleExemplarFile(file);
    }
  });
  $('ex-input-path').addEventListener('input', () => {
    if ($<HTMLInputElement>('ex-input-path').value.trim() && exemplarUploadDataUri) {
      resetExemplarUpload();
    }
  });

  // Exemplar dialog save
  $('btn-ex-save').addEventListener('click', async () => {
    const compositionId = ddExComp.getValue();
    const playbookId = ddExPlay.getValue();
    const title = $<HTMLInputElement>('ex-input-title').value.trim();
    const note = $<HTMLInputElement>('ex-input-note').value.trim();
    const imagePath = $<HTMLInputElement>('ex-input-path').value.trim();
    if (!compositionId || !playbookId || !title) {
      showToast('请填写标题并选择构图与玩法');
      return;
    }
    if (!exemplarSourceRunId && !exemplarSourceGalId && !exemplarUploadDataUri && !imagePath) {
      showToast('请先选择要上传的图片，或填写图片路径');
      return;
    }
    const uploadedUri = exemplarUploadDataUri;
    const galItem = exemplarSourceGalId ? state.galleryItems.find((x) => x.id === exemplarSourceGalId) : null;
    const hasPresetSrc = Boolean(exemplarSourceRunId || galItem);
    try {
      const res = await callTool<{
        exemplar: CompositionExemplar;
        userStore: { exemplars: CompositionExemplar[]; starredAtlas: string[] };
      }>('app_add_exemplar', {
        compositionId,
        playbookId,
        title,
        note: note || undefined,
        runId: exemplarSourceRunId || undefined,
        imageDataUri: hasPresetSrc ? undefined : (uploadedUri || undefined),
        fileName: hasPresetSrc ? undefined : (exemplarUploadFileName || undefined),
        imagePath: (exemplarSourceRunId || uploadedUri) ? undefined : (galItem?.localPath || imagePath || undefined),
        comfyImage: (!exemplarSourceRunId && !uploadedUri && galItem && !galItem.localPath && galItem.comfyImage) ? galItem.comfyImage : undefined,
      });
      if (uploadedUri && res.exemplar?.imagePath) {
        atlasImageCache.set(res.exemplar.imagePath, uploadedUri);
      }
      state.exemplars = res.userStore.exemplars;
      resetExemplarUpload();
      closeDialog('dlg-exemplar');
      if (state.compLoaded) {
        renderCompGridOnly();
        renderCompDetail();
      }
      showToast('已收入构图模范库');
    } catch (err: any) {
      showToast(err?.message || '收录失败');
    }
  });

  // Full local atlas controls
  $('atlas-search').addEventListener('input', (e) => {
    state.atlasSearch = (e.target as HTMLInputElement).value;
    state.atlasPage = 1;
    renderAtlasView();
  });
  $('atlas-star-only').addEventListener('click', () => {
    state.atlasStarOnly = !state.atlasStarOnly;
    state.atlasPage = 1;
    renderAtlasView();
  });
  $('atlas-cat-chips').addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button[data-acat]') as HTMLButtonElement | null;
    if (!btn) return;
    state.atlasCat = btn.dataset.acat || 'ALL';
    state.atlasPage = 1;
    renderAtlasView();
  });
  $('atlas-prev').addEventListener('click', () => {
    if (state.atlasPage > 1) {
      state.atlasPage--;
      renderAtlasView();
    }
  });
  $('atlas-next').addEventListener('click', () => {
    state.atlasPage++;
    renderAtlasView();
  });
  $('atlas-grid').addEventListener('click', async (e) => {
    const card = (e.target as HTMLElement).closest('.atlas-card') as HTMLElement | null;
    if (!card) return;
    const rel = card.dataset.rel!;
    const item = state.atlasItems.find((x) => x.relPath === rel);
    await openPreviewLightbox({
      eyebrow: '// ATLAS DIAGRAM',
      title: item ? `${item.code ? item.code + ' · ' : ''}${item.name}` : rel,
      imagePath: rel,
      meta: `${state.atlasRoot}/${rel}`,
      atlasRelPath: rel,
    });
  });

  // Preview lightbox zoom & actions
  $('btn-prev-zoom-in').addEventListener('click', () => vpPreview.zoomBy(1.25));
  $('btn-prev-zoom-out').addEventListener('click', () => vpPreview.zoomBy(0.8));
  $('btn-prev-zoom').addEventListener('click', () => vpPreview.setActualSize(true));
  $('btn-prev-fit').addEventListener('click', () => vpPreview.resetFit(true));
  $('btn-prev-saveas').addEventListener('click', (e) => {
    void handleSaveImageAsAction(previewSource, e.currentTarget as HTMLButtonElement);
  });
  $('btn-prev-copyimg').addEventListener('click', (e) => {
    void handleCopyImageAction(previewSource, e.currentTarget as HTMLButtonElement);
  });

  $('btn-prev-star').addEventListener('click', async () => {
    if (!previewAtlasRelPath) return;
    try {
      const res = await callTool<{ userStore: { exemplars: CompositionExemplar[]; starredAtlas: string[] }; starred: boolean }>('app_toggle_atlas_star', {
        relPath: previewAtlasRelPath,
      });
      state.starredAtlas = res.userStore.starredAtlas;
      $('btn-prev-star').classList.toggle('active', res.starred);
      $('btn-prev-star').textContent = res.starred ? '★ 已收藏' : '★ 收藏';
      if (state.compSubTab === 'atlas') renderAtlasView();
      showToast(res.starred ? '已收藏该图鉴' : '已取消收藏');
    } catch (err: any) {
      showToast(err?.message || '操作失败');
    }
  });
  $('btn-prev-attach').addEventListener('click', async () => {
    if (!previewAttachText || !previewAttachKey) return;
    if (!canAttachToChat) {
      await copyTextToClipboard(previewAttachText);
      flashDone($('btn-prev-attach'));
      showToast(IS_WEB_MODE ? '已复制预览图信息到剪贴板' : '当前为全局视图（无绑定对话），已复制预览图信息；从对话右侧边栏打开可直接附带');
      return;
    }
    const prevVal = attachedPreviews.get(previewAttachKey);
    const adding = !prevVal;
    if (adding) {
      attachedPreviews.set(previewAttachKey, {
        label: previewAttachLabel || '构图参考',
        description: previewAttachText.split('\n')[0] || '预览参考图',
        text: previewAttachText,
      });
    } else {
      attachedPreviews.delete(previewAttachKey);
    }
    try {
      await syncAllAttachedContext();
      renderPreviewAttachButton();
      if (adding) {
        flashDone($('btn-prev-attach'));
        showToast('已将此预览图附带到下一条对话（保留其他已附带项）');
      } else {
        showToast('已从聊天框移除此预览图');
      }
    } catch (err: any) {
      if (adding) attachedPreviews.delete(previewAttachKey);
      else if (prevVal) attachedPreviews.set(previewAttachKey, prevVal);
      renderPreviewAttachButton();
      showToast(err?.message || '附带失败');
    }
  });

  // Composition bottom action bar
  $('btn-comp-copy').addEventListener('click', async () => {
    const sel = getSelectedPlaybook();
    if (!sel) return;
    const text = buildPlaybookText(sel.comp, sel.pb);
    try {
      await navigator.clipboard.writeText(text);
      flashDone($('btn-comp-copy'));
      showToast('构图指令已复制到剪贴板');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      flashDone($('btn-comp-copy'));
      showToast('构图指令已复制');
    }
  });
  $('btn-comp-attach').addEventListener('click', async () => {
    const sel = getSelectedPlaybook();
    if (!sel) return;
    const text = buildPlaybookText(sel.comp, sel.pb);
    if (!canAttachToChat) {
      await copyTextToClipboard(text);
      flashDone($('btn-comp-attach'));
      showToast(IS_WEB_MODE ? '已复制构图玩法到剪贴板' : '当前为全局视图（无绑定对话），已复制构图玩法；从对话右侧边栏打开可直接附带');
      return;
    }
    const key = `${sel.comp.id}::${sel.pb.id}`;
    const prevVal = attachedPlaybooks.get(key);
    const adding = !prevVal;
    if (adding) {
      attachedPlaybooks.set(key, {
        label: `构图: ${sel.comp.name} · ${sel.pb.title}`,
        description: `推荐画幅 ${sel.pb.ratios.join(' / ')} · ${sel.pb.shotType}`,
        text,
      });
    } else {
      attachedPlaybooks.delete(key);
    }
    try {
      await syncAllAttachedContext();
      renderAttachButtons();
      if (adding) {
        const total = collectAttachedEntries().length;
        flashDone($('btn-comp-attach'));
        showToast(`已附带构图玩法（当前共 ${total} 项）`);
      } else {
        showToast(`已从聊天框移除构图玩法「${sel.pb.title}」`);
      }
    } catch (err: any) {
      if (adding) attachedPlaybooks.delete(key);
      else if (prevVal) attachedPlaybooks.set(key, prevVal);
      renderAttachButtons();
      showToast(err?.message || '附带失败');
    }
  });
  $('btn-comp-ask').addEventListener('click', async () => {
    const sel = getSelectedPlaybook();
    if (!sel) return;
    try {
      await app.sendMessage({
        role: 'user',
        content: [
          {
            type: 'text',
            text: `请按以下构图玩法帮我设计并跑图（结合 frustum-previz 3D 预演）：\n\n${buildPlaybookText(sel.comp, sel.pb)}`,
          },
        ],
      });
      clearLocalAttachedState();
      flashDone($('btn-comp-ask'));
      showToast('已发送到对话');
    } catch (err: any) {
      showToast(err?.message || '发送失败');
    }
  });
}

// === Composition Atlas & Exemplars Logic ===
const COMP_TAGS = ['ALL', '杂志封面', '电影叙事', '强视觉冲击', '安静留白', '双人张力', '人像特写'];
const COMP_RATIOS = ['ALL', '2:3', '3:4', '16:9', '21:9', '1:1'];
const ATLAS_PAGE_SIZE = 18;

async function ensureCompositionData() {
  if (state.compLoaded) return;
  try {
    const res = await callTool<{
      compositions: CuratedComposition[];
      atlas: { categories: AtlasCategory[]; items: AtlasItem[]; total: number };
      userStore: { exemplars: CompositionExemplar[]; starredAtlas: string[] };
      atlasRoot: string;
    }>('app_get_composition_data');
    state.compositions = res.compositions || [];
    state.atlasCategories = res.atlas?.categories || [];
    state.atlasItems = res.atlas?.items || [];
    state.atlasRoot = res.atlasRoot || '';
    state.exemplars = res.userStore?.exemplars || [];
    state.starredAtlas = res.userStore?.starredAtlas || [];
    state.compLoaded = true;
    $('atlas-total-badge').textContent = String(res.atlas?.total || state.atlasItems.length);
  } catch (err: any) {
    showToast(err?.message || '读取构图宝典失败');
  }
}

async function switchMode(mode: 'lora' | 'flow' | 'comp', preferLive = false) {
  state.mode = mode;
  $('mode-lora').classList.toggle('active', mode === 'lora');
  $('mode-flow').classList.toggle('active', mode === 'flow');
  $('mode-comp').classList.toggle('active', mode === 'comp');
  document.querySelector('main.studio-main')?.classList.toggle('hidden', mode !== 'lora');
  $('flow-main').classList.toggle('hidden', mode !== 'flow');
  $('comp-main').classList.toggle('hidden', mode !== 'comp');
  $('bar-lora').classList.toggle('hidden', mode !== 'lora');
  $('bar-flow').classList.toggle('hidden', mode !== 'flow');
  $('bar-comp').classList.toggle('hidden', mode !== 'comp');
  if (mode === 'comp') {
    if (flowPollTimer) {
      clearTimeout(flowPollTimer);
      flowPollTimer = null;
    }
    await ensureCompositionData();
    if (state.compSubTab === 'curated') renderCompCurated(true);
    else renderAtlasView();
    requestAnimationFrame(applySplitWidths);
  } else if (mode === 'flow') {
    await loadFlowPipeline(true, preferLive);
  } else {
    if (flowPollTimer) {
      clearTimeout(flowPollTimer);
      flowPollTimer = null;
    }
    requestAnimationFrame(applySplitWidths);
  }
}

const STAGE_LABELS: Record<PipelineNodeState['stage'], string> = {
  loader: '加载',
  lora: 'LoRA',
  prompt: '提示词',
  sampler: '采样',
  decode: 'VAE',
  upscale: '放大',
  output: '出图',
  other: '节点',
};

const NODE_STATE_LABELS: Record<PipelineNodeState['status'], string> = {
  pending: '待执行',
  cached: '已缓存',
  running: '执行中',
  done: '已完成',
  error: '出错',
};

const RUN_STATUS_LABELS: Record<RunPipelineSnapshot['status'], string> = {
  idle: '待命',
  queued: '排队中',
  running: '运行中',
  completed: '已完成',
  error: '出错',
  interrupted: '已中断',
};

function comfyImgKey(ref: ComfyImageRef): string {
  return `${ref.type || 'output'}/${ref.subfolder || ''}/${ref.filename}`;
}

function ensureFlowPolling() {
  if (flowPollTimer) {
    clearTimeout(flowPollTimer);
    flowPollTimer = null;
  }
  if (state.mode !== 'flow') return;
  const st = state.flowPipeline?.status;
  const isBusy = st === 'running' || st === 'queued' || state.hasLiveQueue;
  const delay = isBusy ? 750 : 2500;
  flowPollTimer = window.setTimeout(() => {
    flowPollTimer = null;
    if (state.mode === 'flow') {
      void loadFlowPipeline(false);
    }
  }, delay);
}

async function loadFlowPipeline(forceRender = false, preferLive = false) {
  try {
    const res = await callTool<{
      pipeline: RunPipelineSnapshot;
      run: RunRecord | null;
      selectedKey?: string;
      liveKey?: string | null;
      flowOptions?: FlowOption[];
      hasLiveQueue?: boolean;
      previs?: PrevisQueryResult;
    }>('app_get_run_pipeline', {
      selectedKey: preferLive ? undefined : (state.flowSelectedKey || undefined),
      preferLive: preferLive || undefined,
    });
    if (res.previs) {
      if (state.previsSelectedId && res.previs.activeSession?.id !== state.previsSelectedId && state.previsUserOverride === 'open') {
        state.previsData = {
          ...res.previs,
          activeSession: state.previsData?.activeSession || res.previs.activeSession,
        };
      } else {
        state.previsData = res.previs;
        if (res.previs.activeSession) state.previsSelectedId = res.previs.activeSession.id;
      }
    }
    if (Array.isArray(res.flowOptions)) {
      state.flowOptions = res.flowOptions;
    }
    state.hasLiveQueue = Boolean(res.hasLiveQueue);
    state.flowLiveKey = res.liveKey || '';
    const anyActive = state.runs.some((r) => r.status === 'running' || r.status === 'queued') || state.hasLiveQueue;
    $('flow-live-dot')?.classList.toggle('hidden', !anyActive);
    const liveBtn = $('btn-flow-live');
    const hasLive = Boolean(state.flowLiveKey || anyActive);
    liveBtn.classList.toggle('has-live', hasLive);
    liveBtn.classList.toggle('go', hasLive);

    if (preferLive && res.liveKey) {
      state.flowSelectedKey = res.liveKey;
    } else if (res.hasLiveQueue && (!state.flowSelectedKey || state.flowSelectedKey === 'idle')) {
      state.flowSelectedKey = res.selectedKey || '';
    } else if (!state.flowSelectedKey && res.selectedKey) {
      state.flowSelectedKey = res.selectedKey;
    }

    if (res.pipeline) {
      state.flowPipeline = res.pipeline;
      if (
        (res.pipeline.status === 'running' || res.pipeline.status === 'queued') &&
        res.liveKey &&
        res.selectedKey === res.liveKey
      ) {
        const p = res.pipeline;
        const activeNode = p.activeNodeId ? p.nodes.find((n) => n.nodeId === p.activeNodeId) || null : null;
        const stepFrac = p.activeStep && p.activeMaxSteps ? Math.min(0.99, p.activeStep / p.activeMaxSteps) : 0;
        const pct = p.totalCount > 0 ? Math.min(100, Math.round(((p.completedCount + stepFrac) / p.totalCount) * 100)) : 0;
        state.liveStatus = {
          ...state.liveStatus,
          active: true,
          status: p.status === 'queued' ? 'queued' : 'running',
          sourceKind: p.sourceKind === 'run' ? 'run' : 'queue',
          liveKey: res.liveKey,
          promptId: p.promptId,
          title: p.title,
          completedCount: p.completedCount,
          totalCount: p.totalCount,
          percent: pct,
          activeNodeId: p.activeNodeId,
          activeNodeTitle: activeNode?.title || null,
          activeStep: p.activeStep ?? null,
          activeMaxSteps: p.activeMaxSteps ?? null,
          wsConnected: p.wsConnected,
        };
        renderGlobalRunBar();
      }
      if (res.run) {
        state.flowRunId = res.run.id;
        const idx = state.runs.findIndex((r) => r.id === res.run!.id);
        if (idx >= 0) {
          const prevStatus = state.runs[idx].status;
          state.runs[idx] = res.run;
          if (prevStatus !== res.run.status) {
            renderRuns();
            if (prevStatus !== 'completed' && res.run.status === 'completed') {
              flashDone($('btn-flow-rerun'));
              showToast('流程已完成，全部节点出图已更新');
              void loadGallery(false);
            }
          }
        }
      }
      if (state.mode === 'flow' || forceRender) {
        renderFlowView();
        renderPrevisView();
      }
      if (preferLive) {
        if (res.liveKey) {
          flashDone(liveBtn);
          const runningNode = document.querySelector('#flow-nodes .flow-node.st-running');
          runningNode?.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
          showToast('已切换到当前运行中的工作流');
        } else {
          showToast('当前没有正在运行的工作流');
        }
      }
    }
  } catch (err: any) {
    if (forceRender) showToast(err?.message || '读取流程进度失败');
  }
  ensureFlowPolling();
}

function loadLazyComfyImages(container: HTMLElement) {
  container.querySelectorAll('[data-comfy-file]').forEach((el) => {
    const box = el as HTMLElement;
    const filename = box.dataset.comfyFile || '';
    const subfolder = box.dataset.comfySub || '';
    const type = (box.dataset.comfyType as 'output' | 'temp' | 'input') || 'output';
    if (!filename) return;
    const key = comfyImgKey({ filename, subfolder, type });
    if (IS_WEB_MODE) {
      const url = comfyImageUrl({ filename, subfolder, type });
      comfyImgCache.set(key, url);
      box.innerHTML = `<img loading="lazy" src="${url}" alt="${esc(filename)}" />`;
      return;
    }
    if (comfyImgCache.has(key)) {
      const hit = comfyImgCache.get(key);
      if (hit) box.innerHTML = `<img src="${hit}" alt="${esc(filename)}" />`;
      return;
    }
    comfyImgCache.set(key, null);
    callTool<{ dataUri: string }>('app_get_comfy_image', { filename, subfolder, type })
      .then((res) => {
        if (res.dataUri) {
          comfyImgCache.set(key, res.dataUri);
          container.querySelectorAll(`[data-comfy-key="${CSS.escape(key)}"]`).forEach((node) => {
            node.innerHTML = `<img src="${res.dataUri}" alt="${esc(filename)}" />`;
          });
        }
      })
      .catch(() => comfyImgCache.delete(key));
  });
}

function renderPrevisBboxSvg(session: PrevisSessionDetail): string {
  const items = session.bboxes || [];
  if (items.length === 0) return '';
  const w = session.canvasWidth && session.canvasWidth > 0 ? session.canvasWidth : 1024;
  const h = session.canvasHeight && session.canvasHeight > 0 ? session.canvasHeight : 1024;
  const rects = items
    .slice(0, 14)
    .map((it) => {
      const [x1, y1, x2, y2] = it.bbox;
      const rx = Math.max(0, Math.min(w, x1));
      const ry = Math.max(0, Math.min(h, y1));
      const rw = Math.max(8, Math.min(w - rx, x2 - x1));
      const rh = Math.max(8, Math.min(h - ry, y2 - y1));
      const isChar = it.label === 'character';
      const stroke = isChar ? '#FFFA00' : 'var(--ef-ink-2)';
      const fill = isChar ? 'rgba(255,250,0,0.14)' : 'rgba(128,128,128,0.08)';
      const text = (it.name || it.label || '').slice(0, 16);
      const fontSize = Math.max(18, Math.round(Math.min(w, h) * 0.032));
      return `<g>
        <rect x="${rx}" y="${ry}" width="${rw}" height="${rh}" fill="${fill}" stroke="${stroke}" stroke-width="${isChar ? Math.max(3, Math.round(w * 0.004)) : Math.max(2, Math.round(w * 0.002))}" stroke-dasharray="${isChar ? '' : '10 6'}" />
        ${text ? `<text x="${rx + 8}" y="${ry + fontSize + 4}" fill="${isChar ? 'var(--ef-ink)' : 'var(--ef-ink-2)'}" font-size="${fontSize}" font-family="Saira,sans-serif" font-weight="700">${esc(text)}</text>` : ''}
      </g>`;
    })
    .join('');
  return `<div class="previs-bbox-wrap">
    <svg class="previs-bbox-svg" viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="空间布局线框示意图">
      <rect x="0" y="0" width="${w}" height="${h}" fill="var(--ef-panel)" stroke="var(--ef-rule)" stroke-width="2" />
      <line x1="${w / 3}" y1="0" x2="${w / 3}" y2="${h}" stroke="var(--ef-rule)" stroke-width="1" stroke-dasharray="8 8" />
      <line x1="${(w * 2) / 3}" y1="0" x2="${(w * 2) / 3}" y2="${h}" stroke="var(--ef-rule)" stroke-width="1" stroke-dasharray="8 8" />
      <line x1="0" y1="${h / 3}" x2="${w}" y2="${h / 3}" stroke="var(--ef-rule)" stroke-width="1" stroke-dasharray="8 8" />
      <line x1="0" y1="${(h * 2) / 3}" x2="${w}" y2="${(h * 2) / 3}" stroke="var(--ef-rule)" stroke-width="1" stroke-dasharray="8 8" />
      ${rects}
    </svg>
  </div>`;
}

const PREVIS_STATE_LABELS: Record<PrevisStage['status'], string> = {
  pending: '待命',
  running: '进行中',
  done: '完成',
  warn: '提示',
  error: '报错',
};

let lastPrevisSig = '';

function skillScopeLabel(scope: PromptCraftSkillStatus['scope']): string {
  if (scope === 'workspace') return '当前工作区';
  if (scope === 'global-gemini') return '全局目录';
  if (scope === 'global-agents') return '全局 ~/.agents';
  if (scope === 'global-claude') return '全局 ~/.claude';
  return '未安装';
}

function renderSkillSettings() {
  const badge = document.getElementById('set-skill-badge');
  const statusEl = document.getElementById('set-skill-status');
  const pathEl = document.getElementById('set-skill-path');
  const installBtn = document.getElementById('btn-skill-install') as HTMLButtonElement | null;
  const sk = state.promptCraftSkill;

  document.querySelectorAll('#skill-scope-group [data-skill-scope]').forEach((el) => {
    const btn = el as HTMLButtonElement;
    const active = btn.dataset.skillScope === state.skillInstallScope;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });

  if (badge) {
    if (sk?.installed) {
      badge.classList.add('is-installed');
      badge.textContent = sk.version ? `已安装 · ${sk.version}` : '已安装';
    } else {
      badge.classList.remove('is-installed');
      badge.textContent = '未安装';
    }
  }
  if (statusEl) {
    if (sk?.installed) {
      statusEl.textContent = `已就绪（${skillScopeLabel(sk.scope)}）│ github.com/Luxvanyu/prompt-craft`;
    } else {
      statusEl.textContent = '未检测到 prompt-craft │ MIT 开源 · 一键下载即用';
    }
  }
  if (pathEl) {
    if (sk?.installed && sk.installedPath) {
      pathEl.textContent = sk.installedPath;
      pathEl.title = sk.installedPath;
      pathEl.classList.remove('hidden');
    } else {
      pathEl.textContent = '';
      pathEl.classList.add('hidden');
    }
  }
  if (installBtn) {
    installBtn.disabled = state.skillInstalling;
    installBtn.classList.toggle('busy', state.skillInstalling);
    if (state.skillInstalling) {
      installBtn.textContent = '正在下载安装…';
    } else if (sk?.installed && sk.scope === state.skillInstallScope) {
      installBtn.textContent = '检查更新';
    } else if (sk?.installed) {
      installBtn.textContent = '安装到此目录';
    } else {
      installBtn.textContent = '一键下载安装';
    }
  }
}

async function refreshSkillStatus() {
  try {
    const res = await callTool<{ promptCraftSkill: PromptCraftSkillStatus }>('app_get_skill_status', {});
    if (res?.promptCraftSkill) {
      state.promptCraftSkill = res.promptCraftSkill;
      renderSkillSettings();
      if (state.previsUserOverride === 'open' && !(state.previsData?.totalSessions || 0)) {
        lastPrevisSig = '';
        renderPrevisView();
      }
    }
  } catch {
    // non-fatal when backend hasn't restarted yet
  }
}

async function runInstallPromptCraft(scope: 'global-gemini' | 'workspace', triggerBtn?: HTMLButtonElement | null) {
  if (state.skillInstalling) return;
  state.skillInstalling = true;
  renderSkillSettings();
  lastPrevisSig = '';
  renderPrevisView();
  try {
    const res = await callTool<{
      ok: boolean;
      action: 'installed' | 'updated' | 'dry_run';
      method: 'git' | 'zip' | 'dry_run';
      targetDir: string;
      version: string | null;
      status: PromptCraftSkillStatus;
    }>('app_install_skill', { skillId: 'prompt-craft', scope });
    if (res?.status) {
      state.promptCraftSkill = res.status;
    }
    state.skillInstalling = false;
    renderSkillSettings();
    lastPrevisSig = '';
    renderPrevisView();
    if (triggerBtn) flashDone(triggerBtn);
    const ver = res?.version ? ` ${res.version}` : '';
    const verb = res?.action === 'updated' ? '已更新' : '已安装';
    showToast(`${verb} prompt-craft${ver}（${res?.method === 'git' ? 'Git' : 'ZIP'}），新开对话即可调用 /prompt-craft`);
  } catch (err: any) {
    state.skillInstalling = false;
    renderSkillSettings();
    lastPrevisSig = '';
    renderPrevisView();
    const rawMsg = String(err?.message || '');
    const friendlyMsg = /Unknown tool|not found/i.test(rawMsg)
      ? '后台服务还是旧版，请在 Plugins 页重新启用 STRATA Studio（或重启 Antigravity）后再点安装'
      : (rawMsg || '安装 prompt-craft 失败，可复制仓库地址手动安装');
    showToast(friendlyMsg);
  }
}

async function loadPrevisSession(sessionId?: string) {
  try {
    const res = await callTool<PrevisQueryResult>('app_get_previs_pipeline', {
      sessionId: sessionId || undefined,
      includeLatest: !sessionId,
    });
    state.previsData = res;
    if (res.promptCraftSkill) {
      state.promptCraftSkill = res.promptCraftSkill;
      renderSkillSettings();
    }
    if (res.activeSession) state.previsSelectedId = res.activeSession.id;
    renderPrevisView();
    requestAnimationFrame(applySplitWidths);
  } catch (err: any) {
    showToast(err?.message || '读取预演流程失败');
  }
}

function renderPrevisView() {
  const split = document.getElementById('flow-split');
  const pane = document.getElementById('flow-previs-pane');
  const handle = document.getElementById('split-flow');
  const toggleBtn = document.getElementById('btn-toggle-previs');
  const body = document.getElementById('flow-previs-body');
  const ddEl = document.getElementById('dd-previs-session');
  if (!split || !pane || !handle || !toggleBtn || !body) return;

  const data = state.previsData;
  const total = data?.totalSessions || 0;
  toggleBtn.classList.remove('hidden');

  const autoShow = Boolean(data && (data.matchedToRun || data.hasLivePrevis));
  const hasSession = Boolean(data?.activeSession);
  const shouldShow =
    state.previsUserOverride === 'open'
      ? true
      : state.previsUserOverride === 'closed'
        ? false
        : autoShow && hasSession;

  toggleBtn.classList.toggle('active', shouldShow);
  toggleBtn.setAttribute('aria-pressed', String(shouldShow));
  toggleBtn.textContent = total > 0 ? `预演监视 (${total})` : '预演监视';

  split.classList.toggle('has-previs', shouldShow);
  pane.classList.toggle('hidden', !shouldShow);
  handle.classList.toggle('hidden', !shouldShow);
  if (!shouldShow) {
    return;
  }

  requestAnimationFrame(applySplitWidths);
  if (ddEl) ddEl.classList.toggle('hidden', total === 0);

  if (data && ddPrevisSession && total > 0) {
    const opts: DropdownOption[] = data.sessions.map((s) => ({
      value: s.id,
      label: s.title,
      meta: `${s.doneCount}/${s.stageCount} 步`,
    }));
    const curVal = data.activeSession?.id || opts[0]?.value || '';
    ddPrevisSession.setOptions(opts, curVal);
  }

  const session = data?.activeSession;
  if (!session) {
    const sk = state.promptCraftSkill;
    const sig = `empty|${sk?.installed ? 1 : 0}|${sk?.scope || ''}|${sk?.version || ''}|${state.skillInstallScope}|${state.skillInstalling ? 1 : 0}`;
    if (sig === lastPrevisSig && body.children.length > 0) return;
    lastPrevisSig = sig;
    if (!sk?.installed) {
      const btnText = state.skillInstalling ? '正在下载安装…' : '一键下载安装 prompt-craft';
      body.innerHTML = `<div class="previs-install-card">
        <div class="previs-install-head">
          <div>
            <div class="eyebrow">// COMPANION SKILL</div>
            <h3 class="previs-install-title">启用构图预演 · 安装 prompt-craft</h3>
          </div>
          <span class="skill-status-pill">未安装</span>
        </div>
        <p class="previs-install-desc">构图预演监视（3D 视锥 / 深度线稿 / 2D Spatial 框图 / 门禁校验）配合开源技能 <strong>prompt-craft</strong>（MIT）自动生成。可一键从 GitHub 下载安装（优先 Git，无 Git 自动切换 ZIP 压缩包）。</p>
        <div class="filter-chip-row" role="group" aria-label="技能安装位置">
          <button class="ef-chip${state.skillInstallScope === 'global-gemini' ? ' active' : ''}" data-skill-scope="global-gemini" type="button">全局目录（推荐）</button>
          <button class="ef-chip${state.skillInstallScope === 'workspace' ? ' active' : ''}" data-skill-scope="workspace" type="button">当前工作区</button>
        </div>
        <div class="previs-install-actions">
          <button class="ef-btn go${state.skillInstalling ? ' busy' : ''}" data-skill-act="install" type="button"${state.skillInstalling ? ' disabled' : ''}>${btnText}</button>
          <button class="ef-btn" data-skill-act="copy-url" type="button">复制仓库地址</button>
        </div>
      </div>`;
    } else {
      body.innerHTML = `<div class="previs-install-card is-ready">
        <div class="previs-install-head">
          <div>
            <div class="eyebrow">// COMPANION SKILL</div>
            <h3 class="previs-install-title">prompt-craft 已就绪</h3>
          </div>
          <span class="skill-status-pill is-installed">${esc(sk.version || '已安装')}</span>
        </div>
        <p class="previs-install-desc">当前暂无预演记录。在对话中调用 <strong>/prompt-craft</strong> 进行 3D 视锥或 2D 构图预演后，各阶段预览图与提示词将自动同步到这里。</p>
        <div class="previs-install-meta">
          <span class="pb-tag">${esc(skillScopeLabel(sk.scope))}</span>
        </div>
        <div class="previs-install-actions">
          <button class="ef-btn" data-skill-act="open-settings" type="button">在设置中管理 / 更新</button>
        </div>
      </div>`;
    }
    return;
  }

  const sig = [
    session.id,
    session.status,
    session.updatedAtMs,
    session.stageCount,
    session.doneCount,
    session.finalPrompt?.length || 0,
    session.bboxes?.length || 0,
    ...session.stages.map((st) => `${st.id}:${st.status}:${st.images?.length || 0}:${st.warnings?.length || 0}`),
  ].join('|');
  if (sig === lastPrevisSig && body.children.length > 0) return;
  lastPrevisSig = sig;

  const metaChips: string[] = [];
  if (session.canvasWidth && session.canvasHeight) {
    metaChips.push(`<span class="pb-ratio">${session.canvasWidth}×${session.canvasHeight}</span>`);
  }
  if (session.promptTrack) metaChips.push(`<span class="pb-tag">${esc(session.promptTrack)}</span>`);
  if (session.workflowName) metaChips.push(`<span class="pb-tag">${esc(session.workflowName)}</span>`);
  const srcLabel = session.source === 'live' ? '实时上报' : session.source === 'merged' ? '实时 + 工作区' : '工作区记录';
  metaChips.push(`<span class="pb-tag">${srcLabel}</span>`);

  const paletteHtml = session.palette?.length
    ? `<div class="previs-palette">${session.palette.map((c) => `<span class="diff-tag">${esc(c)}</span>`).join('')}</div>`
    : '';
  const jumpHtml = session.promptId
    ? `<button class="ef-btn prompt-mini-btn" data-previs-jump-run="${esc(session.promptId)}" type="button" title="在右侧节点流程中定位该次跑图">定位右侧跑图</button>`
    : '';
  const summaryHtml = `<div class="previs-summary-box">
    <div class="previs-meta-grid">${metaChips.join('')}${jumpHtml}</div>
    ${session.compositionSummary ? `<div class="previs-summary-text">${esc(session.compositionSummary)}</div>` : ''}
    ${paletteHtml}
  </div>`;

  const bboxHtml = renderPrevisBboxSvg(session);

  const stagesHtml = session.stages
    .map((st) => {
      const detailsHtml = st.details?.length
        ? `<div class="previs-detail-lines">${st.details.map((d) => `<div>${esc(d)}</div>`).join('')}</div>`
        : '';
      const warnsHtml = st.warnings?.length
        ? st.warnings.map((w) => `<div class="previs-warn-box">${esc(w)}</div>`).join('')
        : '';
      const imgsHtml = st.images?.length
        ? `<div class="previs-thumbs">${st.images
            .map((im) => {
              const cached = atlasImageCache.get(im.path);
              const inner = cached ? `<img src="${cached}" alt="${esc(im.label)}" />` : `<span>${esc(im.label)}</span>`;
              return `<button class="previs-thumb-card" data-previs-img="${esc(im.path)}" data-previs-label="${esc(im.label)}" type="button">
                <div class="previs-thumb-box" data-lazy-path="${esc(im.path)}">${inner}</div>
                <div class="previs-thumb-cap">${esc(im.label)}</div>
              </button>`;
            })
            .join('')}</div>`
        : '';
      return `<article class="previs-card st-${st.status}">
        <div class="previs-card-head">
          <span class="flow-node-ord">${pad2(st.order)}</span>
          <span class="previs-card-title">${esc(st.title)}</span>
          <span class="previs-card-state">${esc(PREVIS_STATE_LABELS[st.status] || st.status)}</span>
        </div>
        <div class="previs-card-summary">${esc(st.summary)}</div>
        ${detailsHtml}
        ${warnsHtml}
        ${imgsHtml}
        ${st.id === 'draft' ? bboxHtml : ''}
      </article>`;
    })
    .join('');

  const fallbackBbox = !session.stages.some((st) => st.id === 'draft') && bboxHtml ? bboxHtml : '';

  const promptHtml = session.finalPrompt
    ? `<div class="previs-prompt-box">
        <div class="previs-prompt-head">
          <span class="eyebrow">// FINAL PROMPT</span>
          <span class="fields">${session.finalPrompt.length} 字符</span>
          <div class="prompt-field-actions">
            <button class="ef-btn prompt-mini-btn" data-previs-copy-prompt="1" type="button">复制提示词</button>
            <button class="ef-btn go prompt-mini-btn" data-previs-apply-prompt="1" type="button">填入正向框</button>
          </div>
        </div>
        <pre class="previs-prompt-text">${esc(session.finalPrompt)}</pre>
      </div>`
    : '';

  body.innerHTML = `${summaryHtml}${stagesHtml}${fallbackBbox}${promptHtml}`;
  loadLazyAtlasImages(body);
}

function renderFlowView() {
  const runOpts: DropdownOption[] =
    state.flowOptions.length > 0
      ? state.flowOptions.map((o) => ({
          value: o.value,
          label: o.label,
          meta: o.meta,
        }))
      : state.runs.length > 0
        ? state.runs.map((r) => ({
            value: `run:${r.id}`,
            label: `#${pad2(r.index)} · ${r.presetName}`,
            meta: RUN_STATUS_LABELS[r.status] || r.status,
          }))
        : [{ value: 'idle', label: `待命工作流 · ${state.activeWorkflow.title || '未载入'}` }];
  const targetVal =
    state.flowSelectedKey && runOpts.some((o) => o.value === state.flowSelectedKey)
      ? state.flowSelectedKey
      : runOpts[0].value;
  state.flowSelectedKey = targetVal;
  ddFlowRun.setOptions(runOpts, targetVal);

  document.querySelectorAll('#flow-filter-chips .ef-chip').forEach((btn) => {
    btn.classList.toggle('active', (btn as HTMLElement).dataset.ffilter === state.flowFilter);
  });

  const p = state.flowPipeline;
  const flowBusy = Boolean(p && (p.status === 'running' || p.status === 'queued'));
  const flowAbortBtn = document.getElementById('btn-flow-abort');
  if (flowAbortBtn) {
    flowAbortBtn.classList.toggle('hidden', !flowBusy);
    flowAbortBtn.title = p?.status === 'queued' ? '取消当前排队中的流程任务' : '中止当前流程运行';
  }
  const listEl = $('flow-nodes');
  if (!p || p.nodes.length === 0) {
    $('flow-status-badge').textContent = '待命';
    $('flow-status-badge').className = 'flow-status-badge st-idle';
    $('flow-node-count').textContent = '0 / 0 节点';
    $('flow-step-text').textContent = '';
    $('flow-bar-fill').style.width = '0%';
    $('flow-ws-tag').textContent = 'WS 待命';
    $('flow-ws-tag').classList.remove('online');
    lastFlowNodesSig = '';
    listEl.innerHTML = `<div class="runs-empty">尚无可用工作流节点。请先在右上角「工作流」载入 API 工作流，或捕获一条跑图历史。</div>`;
    return;
  }

  const badge = $('flow-status-badge');
  badge.textContent = RUN_STATUS_LABELS[p.status] || p.status;
  badge.className = `flow-status-badge st-${p.status}`;

  const wsTag = $('flow-ws-tag');
  wsTag.textContent = p.wsConnected ? 'WS 实时在线' : 'HTTP 轮询';
  wsTag.classList.toggle('online', p.wsConnected);

  $('flow-node-count').textContent = `${p.completedCount} / ${p.totalCount} 节点`;
  const activeNode = p.activeNodeId ? p.nodes.find((n) => n.nodeId === p.activeNodeId) : null;
  if (activeNode) {
    const stepStr = p.activeStep && p.activeMaxSteps ? ` · ${p.activeStep} / ${p.activeMaxSteps}` : '';
    $('flow-step-text').textContent = `${activeNode.title} #${activeNode.nodeId}${stepStr}`;
  } else if (p.sourceKind === 'queue' && (p.status === 'running' || p.status === 'queued')) {
    $('flow-step-text').textContent = '外部队列执行中（完成后自动展示出图；从本面板重跑可看实时步数）';
  } else {
    $('flow-step-text').textContent = p.status === 'completed' ? '全部节点已完成' : '';
  }

  let pct = 0;
  if (p.totalCount > 0) {
    const stepFrac = p.activeStep && p.activeMaxSteps ? Math.min(0.99, p.activeStep / p.activeMaxSteps) : 0;
    pct = p.status === 'completed' ? 100 : Math.min(100, Math.round(((p.completedCount + stepFrac) / p.totalCount) * 100));
  }
  $('flow-bar-fill').style.width = `${pct}%`;

  const keyStages = new Set<PipelineNodeState['stage']>(['lora', 'prompt', 'sampler', 'decode', 'upscale', 'output']);
  const visibleNodes = p.nodes.filter((n) => {
    if (state.flowFilter === 'all') return true;
    if (state.flowFilter === 'images') return n.images.length > 0 || n.hasLivePreview;
    return keyStages.has(n.stage) || n.status === 'running' || n.status === 'error' || n.images.length > 0 || n.hasLivePreview;
  });

  if (visibleNodes.length === 0) {
    lastFlowNodesSig = '';
    listEl.innerHTML = `<div class="runs-empty">${state.flowFilter === 'images' ? '当前记录暂无有图节点（可切换「关键与出图」或「全部节点」查看进度）。' : '暂无可显示节点。'}</div>`;
    return;
  }

  const nextFlowSig = [
    state.flowFilter,
    p.runId || '',
    p.promptId || '',
    p.status,
    p.activeNodeId || '',
    p.activeStep || 0,
    p.livePreviewDataUri ? p.livePreviewDataUri.length : 0,
    ...visibleNodes.map((n) => `${n.nodeId}:${n.status}:${n.step || 0}:${n.images.length}:${n.hasLivePreview ? 1 : 0}:${n.error || ''}`),
  ].join('|');
  if (nextFlowSig === lastFlowNodesSig && listEl.children.length > 0) {
    return;
  }
  lastFlowNodesSig = nextFlowSig;

  listEl.innerHTML = visibleNodes
    .map((n) => {
      const stateLabel =
        n.status === 'running' && n.step && n.maxSteps
          ? `执行中 ${n.step}/${n.maxSteps}`
          : NODE_STATE_LABELS[n.status];
      const stepBar =
        n.status === 'running' && n.step && n.maxSteps
          ? `<div class="flow-bar-track"><div class="flow-bar-fill" style="width:${Math.min(100, Math.round((n.step / n.maxSteps) * 100))}%"></div></div>`
          : '';
      const errHtml = n.error ? `<div class="flow-node-err">${esc(n.error)}</div>` : '';

      const imgCards: string[] = [];
      if (n.hasLivePreview && p.livePreviewDataUri) {
        imgCards.push(`
          <button class="flow-img-card" data-live="1" data-title="${esc(n.title)} #${esc(n.nodeId)}（实时预览）" type="button">
            <div class="flow-img-box"><img src="${p.livePreviewDataUri}" alt="实时预览" /><span class="flow-live-badge">LIVE</span></div>
            <div class="flow-img-cap"><span class="flow-img-name">采样实时预览</span><span>点击放大</span></div>
          </button>`);
      }
      for (const img of n.images) {
        const key = comfyImgKey(img);
        const cached = comfyImgCache.get(key);
        const inner = cached ? `<img src="${cached}" alt="${esc(img.filename)}" />` : `<span>载入中…</span>`;
        imgCards.push(`
          <button class="flow-img-card" data-file="${esc(img.filename)}" data-sub="${esc(img.subfolder)}" data-type="${esc(img.type)}" data-title="${esc(n.title)} #${esc(n.nodeId)} · ${esc(img.filename)}" type="button">
            <div class="flow-img-box" data-comfy-key="${esc(key)}" data-comfy-file="${esc(img.filename)}" data-comfy-sub="${esc(img.subfolder)}" data-comfy-type="${esc(img.type)}">${inner}</div>
            <div class="flow-img-cap"><span class="flow-img-name" title="${esc(img.filename)}">${esc(img.filename)}</span><span>放大</span></div>
          </button>`);
      }
      const imgsHtml = imgCards.length > 0 ? `<div class="flow-node-imgs">${imgCards.join('')}</div>` : '';

      return `
      <article class="flow-node st-${n.status}" data-node="${esc(n.nodeId)}" role="listitem">
        <div class="flow-node-head">
          <span class="flow-node-ord">${pad2(n.order)}</span>
          <span class="flow-node-id">#${esc(n.nodeId)}</span>
          <span class="flow-node-title">${esc(n.title)}</span>
          <span class="flow-node-stage">${esc(STAGE_LABELS[n.stage])}</span>
          <span class="flow-node-state">${esc(stateLabel)}</span>
        </div>
        <div class="flow-node-sub">${esc(n.classType)}</div>
        ${stepBar}
        ${errHtml}
        ${imgsHtml}
      </article>`;
    })
    .join('');

  loadLazyComfyImages(listEl);
}

function switchCompSubTab(tab: 'curated' | 'atlas') {
  state.compSubTab = tab;
  $('ctab-curated').classList.toggle('active', tab === 'curated');
  $('ctab-atlas').classList.toggle('active', tab === 'atlas');
  $('comp-curated-view').classList.toggle('hidden', tab !== 'curated');
  $('comp-atlas-view').classList.toggle('hidden', tab !== 'atlas');
  if (tab === 'curated') renderCompCurated(true);
  else renderAtlasView();
}

function getFilteredCompositions(): CuratedComposition[] {
  const q = state.compSearch.trim().toLowerCase();
  return state.compositions.filter((c) => {
    const matchingPbs = c.playbooks.filter((p) => {
      if (state.compTag !== 'ALL' && !p.tags.includes(state.compTag)) return false;
      if (state.compRatio !== 'ALL' && !p.ratios.includes(state.compRatio)) return false;
      if (q) {
        const hay = `${c.name} ${c.en} ${c.summary} ${p.title} ${p.placement} ${p.pitfall} ${p.promptGuide}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return matchingPbs.length > 0;
  });
}

function getSelectedPlaybook(): { comp: CuratedComposition; pb: CompositionPlaybook } | null {
  const comp = state.compositions.find((c) => c.id === state.selectedCompId) || state.compositions[0];
  if (!comp) return null;
  const pb = comp.playbooks.find((p) => p.id === state.selectedPlaybookId) || comp.playbooks[0];
  return pb ? { comp, pb } : null;
}

function buildPlaybookText(comp: CuratedComposition, pb: CompositionPlaybook): string {
  const exPaths = state.exemplars
    .filter((e) => e.compositionId === comp.id && e.playbookId === pb.id)
    .slice(0, 4)
    .map((e) => `- ${e.title}: ${e.imagePath}`)
    .join('\n');
  const ratioLine = pb.ratios.length ? `推荐画幅：${pb.ratios.join(' / ')}` : '';
  const shotLine = pb.shotType ? `景别：${pb.shotType}` : '';
  const metaLine = [ratioLine, shotLine].filter(Boolean).join(' │ ');
  return [
    `构图方案：${comp.name}（${comp.en}） · ${pb.title}${pb.isCustom ? '（自定义）' : ''}`,
    metaLine,
    pb.cameraHint ? `机位建议：${pb.cameraHint}` : '',
    pb.placement ? `重心落点：${pb.placement}` : '',
    pb.pitfall ? `避坑提醒：${pb.pitfall}` : '',
    `构图指令：${pb.promptGuide}`,
    `参考图鉴：${state.atlasRoot}/${comp.atlasRelPath}`,
    exPaths ? `已存模范样图：\n${exPaths}` : '',
  ].filter(Boolean).join('\n');
}

function renderCompGridOnly() {
  const filtered = getFilteredCompositions();
  const grid = $('comp-grid');
  if (filtered.length === 0) {
    grid.innerHTML = `<div class="stack-empty">没有符合条件的构图方案。</div>`;
    return;
  }
  if (!filtered.some((c) => c.id === state.selectedCompId)) {
    state.selectedCompId = filtered[0].id;
    state.selectedPlaybookId = filtered[0].playbooks[0]?.id || '';
  }
  grid.innerHTML = filtered
    .map((c) => {
      const exCnt = state.exemplars.filter((e) => e.compositionId === c.id).length;
      const badge = exCnt > 0 ? `${c.playbooks.length}法 · ★${exCnt}` : `${c.playbooks.length} 玩法`;
      return `
      <button class="comp-card${c.id === state.selectedCompId ? ' active' : ''}" data-cid="${esc(c.id)}" type="button" role="listitem">
        <div class="comp-svg-box">${renderCompositionSvg(c.svgKey)}</div>
        <div class="comp-card-head">
          <span class="comp-code">${esc(c.code)}</span>
          <span class="comp-count">${esc(badge)}</span>
        </div>
        <div class="comp-name">${esc(c.name)}</div>
        <div class="comp-en">${esc(c.en)}</div>
      </button>`;
    })
    .join('');
}

function renderCompCurated(animate = false) {
  $('comp-tag-chips').innerHTML = COMP_TAGS.map(
    (t) => `<button class="ef-chip${state.compTag === t ? ' active' : ''}" data-ctag="${esc(t)}" type="button">${t === 'ALL' ? '全部用途' : esc(t)}</button>`,
  ).join('');
  $('comp-ratio-chips').innerHTML = COMP_RATIOS.map(
    (r) => `<button class="ef-chip${state.compRatio === r ? ' active' : ''}" data-cratio="${esc(r)}" type="button">${r === 'ALL' ? '全部画幅' : esc(r)}</button>`,
  ).join('');

  renderCompGridOnly();
  if (animate) staggerEnter($('comp-grid'), '.comp-card', 8);
  renderCompDetail();
}

function renderCompDetail() {
  const sel = getSelectedPlaybook();
  const detail = $('comp-detail');
  if (!sel) {
    detail.innerHTML = `<div class="stack-empty">请选择左侧一个构图法查看其模范玩法列表。</div>`;
    $('comp-selected-summary').textContent = '未选玩法';
    renderAttachButtons();
    return;
  }
  const { comp, pb } = sel;
  $('comp-selected-summary').textContent = `已选：${comp.name} · ${pb.title}`;
  renderAttachButtons();

  const refCached = atlasImageCache.get(comp.atlasRelPath);
  const refHtml = refCached ? `<img src="${refCached}" alt="${esc(comp.name)}" />` : `<span>图鉴</span>`;

  const playbooksHtml = comp.playbooks
    .map((p, i) => {
      const exCnt = state.exemplars.filter((e) => e.compositionId === comp.id && e.playbookId === p.id).length;
      const tags = p.tags.map((t) => `<span class="pb-tag">${esc(t)}</span>`).join('');
      const ratios = p.ratios.map((r) => `<span class="pb-ratio">${esc(r)}</span>`).join('');
      const customBadge = p.isCustom ? `<span class="pb-custom-badge">自定义</span>` : '';
      return `
      <button class="playbook-item${p.id === pb.id ? ' active' : ''}" data-pid="${esc(p.id)}" type="button">
        <div class="pb-top">
          <span class="pb-idx">${pad2(i + 1)}</span>
          <span class="pb-title">${esc(p.title)}</span>
          ${customBadge}
          ${exCnt > 0 ? `<span class="comp-count">模范 ${exCnt}</span>` : ''}
        </div>
        <div class="pb-meta-line">${ratios}${tags}</div>
      </button>`;
    })
    .join('');

  const exList = state.exemplars.filter((e) => e.compositionId === comp.id && e.playbookId === pb.id);
  const exHtml = exList.length === 0
    ? `<div class="runs-empty">该玩法尚未收录你的模范样图。可在「01 LORA」对比记录点「收模范」，或点上方「+ 添加样图」。</div>`
    : exList.map((ex) => {
        const uri = atlasImageCache.get(ex.imagePath);
        const inner = uri ? `<img src="${uri}" alt="${esc(ex.title)}" />` : `<span>载入中</span>`;
        return `
        <div class="ex-card">
          <div class="ex-thumb" data-ex-prev="${esc(ex.id)}" data-lazy-path="${esc(ex.imagePath)}">${inner}</div>
          <div class="ex-foot">
            <span class="ex-title" title="${esc(ex.title)}">${esc(ex.title)}</span>
            <button class="mini-btn del" data-ex-del="${esc(ex.id)}" type="button" title="移除模范">×</button>
          </div>
        </div>`;
      }).join('');

  const pbActionsHtml = pb.isCustom
    ? `<button class="ef-btn" data-pb-edit="${esc(pb.id)}" type="button">编辑</button>
       <button class="ef-btn danger" data-pb-del="${esc(pb.id)}" type="button">删除</button>`
    : `<button class="ef-btn" data-pb-clone="${esc(pb.id)}" type="button">基于此新建</button>`;
  const pbMetaSummary = [pb.ratios.join(' / '), pb.shotType].filter(Boolean).join(' │ ');
  const placementHtml = pb.placement
    ? (pb.placement.includes('\n')
        ? `<div class="pb-kv"><strong>重心落点 / 分层元素：</strong><p class="pb-kv-pre">${esc(pb.placement)}</p></div>`
        : `<p class="pb-kv"><strong>重心落点：</strong>${esc(pb.placement)}</p>`)
    : '';

  detail.innerHTML = `
    <div class="comp-detail-head">
      <div class="comp-ref-thumb" data-prev-atlas="${esc(comp.atlasRelPath)}" data-lazy-path="${esc(comp.atlasRelPath)}" title="点击放大查看图鉴原图">${refHtml}</div>
      <div class="comp-detail-meta">
        <div class="eyebrow">${esc(comp.code)} │ ${esc(comp.groupLabel)} │ ${esc(comp.en)}</div>
        <h3 class="comp-detail-title">${esc(comp.name)}</h3>
        <p class="comp-detail-sum">${esc(comp.summary)}</p>
      </div>
    </div>

    <div class="section-head">
      <div>
        <div class="eyebrow">// PLAYBOOKS</div>
        <h3 class="sec-subtitle">模范玩法列表（${comp.playbooks.length} 种）</h3>
      </div>
      <button id="btn-open-new-pb" class="ef-btn go" type="button">+ 新建玩法</button>
    </div>
    <div class="playbook-list">${playbooksHtml}</div>

    <div class="pb-detail-box">
      <div class="section-head tight">
        <div>
          <div class="eyebrow">// SELECTED PLAYBOOK${pb.isCustom ? ' · CUSTOM' : ''}</div>
          <h3 class="sec-subtitle">${esc(pb.title)}</h3>
        </div>
        <div class="pb-detail-actions">
          ${pbMetaSummary ? `<span class="fields">${esc(pbMetaSummary)}</span>` : ''}
          ${pbActionsHtml}
        </div>
      </div>
      ${pb.cameraHint ? `<p class="pb-kv"><strong>机位建议：</strong>${esc(pb.cameraHint)}</p>` : ''}
      ${placementHtml}
      ${pb.pitfall ? `<div class="ef-notice">${esc(pb.pitfall)}</div>` : ''}
      <div class="pb-guide-box">${esc(pb.promptGuide)}</div>
    </div>

    <div class="section-head">
      <div>
        <div class="eyebrow">// EXEMPLARS</div>
        <h3 class="sec-subtitle">模范样图集（${exList.length} 张）</h3>
      </div>
      <button id="btn-open-add-ex" class="ef-btn" type="button">+ 添加样图</button>
    </div>
    <div class="exemplar-strip">${exHtml}</div>
  `;

  loadLazyAtlasImages(detail);
}

function loadLazyAtlasImages(container: HTMLElement) {
  container.querySelectorAll('[data-lazy-path]').forEach((el) => {
    const p = (el as HTMLElement).dataset.lazyPath!;
    if (IS_WEB_MODE) {
      const url = atlasImageUrl(p);
      atlasImageCache.set(p, url);
      const star = el.querySelector('.atlas-star-mark')?.outerHTML || '';
      el.innerHTML = `<img loading="lazy" src="${url}" alt="" />${star}`;
      return;
    }
    if (atlasImageCache.has(p)) return;
    atlasImageCache.set(p, null);
    callTool<{ dataUri: string }>('app_get_atlas_image', { path: p })
      .then((res) => {
        if (res.dataUri) {
          atlasImageCache.set(p, res.dataUri);
          container.querySelectorAll(`[data-lazy-path="${CSS.escape(p)}"]`).forEach((box) => {
            const star = box.querySelector('.atlas-star-mark')?.outerHTML || '';
            box.innerHTML = `<img src="${res.dataUri}" alt="" />${star}`;
          });
        }
      })
      .catch(() => atlasImageCache.delete(p));
  });
}

function renderAtlasView() {
  const starSet = new Set(state.starredAtlas);
  $('atlas-star-only').classList.toggle('active', state.atlasStarOnly);
  $('atlas-cat-chips').innerHTML = [
    `<button class="ef-chip${state.atlasCat === 'ALL' ? ' active' : ''}" data-acat="ALL" type="button">全部 ${state.atlasItems.length}</button>`,
    ...state.atlasCategories.map(
      (c) => `<button class="ef-chip${state.atlasCat === c.id ? ' active' : ''}" data-acat="${esc(c.id)}" type="button">${esc(c.label)} ${c.count}</button>`,
    ),
  ].join('');

  const q = state.atlasSearch.trim().toLowerCase();
  const filtered = state.atlasItems.filter((it) => {
    if (state.atlasStarOnly && !starSet.has(it.relPath)) return false;
    if (state.atlasCat !== 'ALL' && it.categoryId !== state.atlasCat) return false;
    if (q && !`${it.code} ${it.name} ${it.relPath}`.toLowerCase().includes(q)) return false;
    return true;
  });

  const totalPages = Math.max(1, Math.ceil(filtered.length / ATLAS_PAGE_SIZE));
  if (state.atlasPage > totalPages) state.atlasPage = totalPages;
  const start = (state.atlasPage - 1) * ATLAS_PAGE_SIZE;
  const pageItems = filtered.slice(start, start + ATLAS_PAGE_SIZE);

  $('atlas-page-info').textContent = `${state.atlasPage} / ${totalPages}（共 ${filtered.length} 张）`;
  $('atlas-prev').toggleAttribute('disabled', state.atlasPage <= 1);
  $('atlas-next').toggleAttribute('disabled', state.atlasPage >= totalPages);

  const grid = $('atlas-grid');
  if (pageItems.length === 0) {
    grid.innerHTML = `<div class="runs-empty">没有匹配的本地图鉴。</div>`;
    return;
  }
  grid.innerHTML = pageItems
    .map((it) => {
      const cached = atlasImageCache.get(it.relPath);
      const star = starSet.has(it.relPath) ? `<span class="atlas-star-mark">★</span>` : '';
      const inner = cached ? `<img src="${cached}" alt="${esc(it.name)}" />${star}` : `<span>${esc(it.code || 'IMG')}</span>${star}`;
      return `
      <button class="atlas-card" data-rel="${esc(it.relPath)}" type="button">
        <div class="atlas-thumb" data-lazy-path="${esc(it.relPath)}">${inner}</div>
        <div class="atlas-meta">
          <span class="atlas-code">${esc(it.code)}</span>
          <span class="atlas-name" title="${esc(it.name)}">${esc(it.name)}</span>
        </div>
      </button>`;
    })
    .join('');
  staggerEnter(grid, '.atlas-card', 8);
  loadLazyAtlasImages(grid);
}

function renderPlaybookEditorChips() {
  $('pb-ratio-picks').innerHTML = COMP_RATIOS.slice(1).map(
    (r) => `<button class="ef-chip${pbSelectedRatios.has(r) ? ' active' : ''}" data-pbratio="${esc(r)}" type="button">${esc(r)}</button>`,
  ).join('');
  $('pb-tag-picks').innerHTML = COMP_TAGS.slice(1).map(
    (t) => `<button class="ef-chip${pbSelectedTags.has(t) ? ' active' : ''}" data-pbtag="${esc(t)}" type="button">${esc(t)}</button>`,
  ).join('');
}

async function openPlaybookDialog(opts: {
  mode: 'new' | 'edit' | 'clone';
  compositionId: string;
  source?: CompositionPlaybook;
}) {
  await ensureCompositionData();
  const src = opts.source;
  editingPlaybookId = opts.mode === 'edit' && src ? src.id : null;
  $('pb-dlg-title').textContent =
    opts.mode === 'edit' ? '编辑自定义玩法' : opts.mode === 'clone' ? '基于现有玩法新建' : '新建构图玩法';

  const compOpts = state.compositions.map((c) => ({ value: c.id, label: `${c.code} · ${c.name}` }));
  const defComp = opts.compositionId || state.compositions[0]?.id || '';
  ddPbComp.setOptions(compOpts, defComp);

  $<HTMLInputElement>('pb-input-title').value =
    opts.mode === 'clone' && src ? `${src.title} 改` : (src?.title || '');
  $<HTMLInputElement>('pb-input-shot').value = src?.shotType || '';
  $<HTMLInputElement>('pb-input-camera').value = src?.cameraHint || '';
  $<HTMLTextAreaElement>('pb-input-placement').value = src?.placement || '';
  $<HTMLInputElement>('pb-input-pitfall').value = src?.pitfall || '';
  $<HTMLTextAreaElement>('pb-input-guide').value = src?.promptGuide || '';

  pbSelectedRatios.clear();
  if (src?.ratios?.length) src.ratios.forEach((r) => pbSelectedRatios.add(r));
  else pbSelectedRatios.add('2:3');

  pbSelectedTags.clear();
  if (src?.tags?.length) src.tags.forEach((t) => pbSelectedTags.add(t));

  renderPlaybookEditorChips();
  openDialog('dlg-playbook');
}

function syncExemplarPlaybookDropdown(compId: string, defaultPlayId?: string) {
  const comp = state.compositions.find((c) => c.id === compId) || state.compositions[0];
  if (!comp) {
    ddExPlay.setOptions([], '');
    return;
  }
  const pick = defaultPlayId && comp.playbooks.some((p) => p.id === defaultPlayId)
    ? defaultPlayId
    : comp.playbooks[0]?.id || '';
  ddExPlay.setOptions(comp.playbooks.map((p) => ({ value: p.id, label: p.title })), pick);
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function resetExemplarUpload() {
  exemplarUploadDataUri = null;
  exemplarUploadFileName = null;
  $<HTMLInputElement>('ex-file-input').value = '';
  const prev = $('ex-preview');
  prev.innerHTML = '';
  prev.classList.add('hidden');
  $('ex-drop-empty').classList.remove('hidden');
  $('btn-ex-clear').classList.add('hidden');
  $('btn-ex-pick').textContent = '选择图片';
}

function readFileAsExemplarDataUri(file: File): Promise<string> {
  const mime = file.type.toLowerCase();
  if (mime !== 'image/png' && mime !== 'image/jpeg' && mime !== 'image/jpg' && mime !== 'image/webp') {
    return Promise.reject(new Error('仅支持 PNG / JPG / WEBP 图片格式'));
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.onload = () => {
      const rawUri = String(reader.result || '');
      if (file.size <= 3.5 * 1024 * 1024) {
        resolve(rawUri);
        return;
      }
      const img = new Image();
      img.onerror = () => resolve(rawUri);
      img.onload = () => {
        const maxSide = 2048;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(rawUri);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        let out = canvas.toDataURL('image/webp', 0.92);
        if (!out.startsWith('data:image/webp')) {
          out = canvas.toDataURL('image/jpeg', 0.92);
        }
        resolve(out);
      };
      img.src = rawUri;
    };
    reader.readAsDataURL(file);
  });
}

async function handleExemplarFile(file: File) {
  try {
    const uri = await readFileAsExemplarDataUri(file);
    exemplarUploadDataUri = uri;
    exemplarUploadFileName = file.name || 'exemplar.png';
    $<HTMLInputElement>('ex-input-path').value = '';
    const prev = $('ex-preview');
    prev.innerHTML = `<img src="${uri}" alt="" /><div class="ex-preview-meta"><span class="ex-preview-name" title="${esc(exemplarUploadFileName)}">${esc(exemplarUploadFileName)}</span><span>${formatFileSize(file.size)} · 已就绪</span></div>`;
    prev.classList.remove('hidden');
    $('ex-drop-empty').classList.add('hidden');
    $('btn-ex-clear').classList.remove('hidden');
    $('btn-ex-pick').textContent = '更换图片';
    const titleInput = $<HTMLInputElement>('ex-input-title');
    if (!titleInput.value.trim()) {
      titleInput.value = exemplarUploadFileName.replace(/\.[^/.]+$/, '');
    }
  } catch (err: any) {
    showToast(err?.message || '无法读取所选图片');
  }
}

async function openCollectExemplarDialog(runId: string | null, galItem: GalleryItem | null = null) {
  await ensureCompositionData();
  exemplarSourceRunId = runId;
  exemplarSourceGalId = galItem ? galItem.id : null;
  resetExemplarUpload();
  const run = runId ? state.runs.find((r) => r.id === runId) : null;
  $('ex-dlg-title').textContent = run
    ? `收录跑图 #${pad2(run.index)} 为模范`
    : (galItem ? `收录「${galItem.title}」为模范` : '添加本地模范样图');
  $('ex-path-wrap').classList.toggle('hidden', Boolean(run || galItem));
  $<HTMLInputElement>('ex-input-title').value = run ? run.presetName : (galItem ? galItem.title : '');
  $<HTMLInputElement>('ex-input-path').value = '';
  $<HTMLInputElement>('ex-input-note').value = '';

  const compOpts = state.compositions.map((c) => ({ value: c.id, label: `${c.code} · ${c.name}` }));
  const defComp = state.selectedCompId || state.compositions[0]?.id || '';
  ddExComp.setOptions(compOpts, defComp);
  syncExemplarPlaybookDropdown(defComp, state.selectedPlaybookId);
  openDialog('dlg-exemplar');
}

async function openPreviewLightbox(opts: {
  eyebrow: string;
  title: string;
  imagePath?: string;
  directDataUri?: string;
  comfyImageRef?: ComfyImageRef;
  meta: string;
  atlasRelPath: string | null;
}) {
  $('prev-eyebrow').textContent = opts.eyebrow;
  $('prev-title').textContent = opts.title;
  $('prev-meta').textContent = opts.meta;
  $('prev-zoom-label').textContent = '100%';
  vpPreview.setPlaceholder('载入中…');
  previewAtlasRelPath = opts.atlasRelPath;
  const fallbackName = (() => {
    if (opts.imagePath) {
      const clean = norm(opts.imagePath);
      return clean.includes('/') ? clean.slice(clean.lastIndexOf('/') + 1) : clean;
    }
    if (opts.comfyImageRef?.filename) return opts.comfyImageRef.filename;
    const safeTitle = (opts.title || 'preview').replace(/[\\/:*?"<>|]+/g, '_').trim() || 'preview';
    return /\.(png|jpe?g|webp)$/i.test(safeTitle) ? safeTitle : `${safeTitle}.png`;
  })();
  previewSource = {
    imagePath: opts.imagePath,
    comfyImageRef: opts.comfyImageRef,
    directDataUri: opts.directDataUri,
    filename: fallbackName,
  };
  const hasActionSource = Boolean(opts.imagePath || opts.comfyImageRef || opts.directDataUri);
  $('btn-prev-saveas').toggleAttribute('disabled', !hasActionSource);
  $('btn-prev-copyimg').toggleAttribute('disabled', !hasActionSource);

  const caps = app.getHostCapabilities() || {};
  $('btn-prev-star').classList.toggle('hidden', !opts.atlasRelPath);
  if (opts.atlasRelPath) {
    const isStar = state.starredAtlas.includes(opts.atlasRelPath);
    $('btn-prev-star').classList.toggle('active', isStar);
    $('btn-prev-star').textContent = isStar ? '★ 已收藏' : '★ 收藏';
  }
  previewAttachKey = opts.atlasRelPath || opts.imagePath || (opts.comfyImageRef ? comfyImgKey(opts.comfyImageRef) : opts.title);
  previewAttachLabel = `预览: ${opts.title}`;
  previewAttachText = `${opts.title}\n${opts.meta}`;
  renderPreviewAttachButton();

  openDialog('dlg-preview');
  try {
    let uri: string | null = opts.directDataUri || null;
    if (!uri && opts.comfyImageRef) {
      const key = comfyImgKey(opts.comfyImageRef);
      if (IS_WEB_MODE) {
        uri = comfyImageUrl(opts.comfyImageRef);
        comfyImgCache.set(key, uri);
      } else {
        uri = comfyImgCache.get(key) || null;
        if (!uri) {
          const res = await callTool<{ dataUri: string }>('app_get_comfy_image', {
            filename: opts.comfyImageRef.filename,
            subfolder: opts.comfyImageRef.subfolder || '',
            type: (opts.comfyImageRef.type as 'output' | 'temp' | 'input') || 'output',
          });
          uri = res.dataUri || null;
          if (uri) comfyImgCache.set(key, uri);
        }
      }
    } else if (!uri && opts.imagePath) {
      if (IS_WEB_MODE) {
        uri = atlasImageUrl(opts.imagePath);
        atlasImageCache.set(opts.imagePath, uri);
      } else {
        uri = atlasImageCache.get(opts.imagePath) || null;
        if (!uri) {
          const res = await callTool<{ dataUri: string }>('app_get_atlas_image', { path: opts.imagePath });
          uri = res.dataUri || null;
          if (uri) atlasImageCache.set(opts.imagePath, uri);
        }
      }
    }
    if (uri) {
      vpPreview.setImage(uri, opts.title);
      requestAnimationFrame(() => vpPreview.recomputeLayout());
    } else {
      vpPreview.setPlaceholder('无法加载图片');
    }
  } catch {
    vpPreview.setPlaceholder('无法加载图片');
  }
}

function renderGlobalRunBar() {
  const st = state.liveStatus;
  const elapsedSec = !st.activeNodeTitle && st.status === 'running' && typeof st.elapsedMs === 'number' && st.elapsedMs > 0
    ? Math.floor(st.elapsedMs / 1000)
    : null;
  const sig = [
    st.active ? 1 : 0,
    st.status,
    st.sourceKind || '',
    st.title,
    st.completedCount,
    st.totalCount,
    st.percent,
    st.activeNodeId || '',
    st.activeNodeTitle || '',
    st.activeStep ?? '',
    st.activeMaxSteps ?? '',
    st.queuedCount,
    st.foreignClient ? 1 : 0,
    elapsedSec ?? '',
  ].join('|');
  const anyActive = st.active || state.runs.some((r) => r.status === 'running' || r.status === 'queued');
  $('flow-live-dot')?.classList.toggle('hidden', !anyActive);
  if (sig === lastGlobalBarSig) return;
  lastGlobalBarSig = sig;

  const bar = $('global-run-bar');
  bar.classList.toggle('is-active', st.active);
  bar.classList.toggle('is-idle', !st.active);
  $('grb-empty-text').classList.toggle('hidden', st.active);
  $('grb-active-info').classList.toggle('hidden', !st.active);
  $('grb-actions').classList.toggle('hidden', !st.active);
  $('grb-track').classList.toggle('hidden', !st.active);
  if (!st.active) return;

  $('btn-global-run-abort').title =
    st.status === 'queued' ? '取消当前排队中的工作流' : '中止当前运行中的工作流';

  const badge = $('grb-badge');
  badge.textContent = st.status === 'queued' ? '排队中' : '运行中';
  badge.className = `flow-status-badge st-${st.status}`;

  const titleEl = $('grb-title');
  titleEl.textContent = st.title || '运行中工作流';
  titleEl.title = titleEl.textContent;

  const parts: string[] = [];
  if (st.activeNodeTitle && st.activeStep && st.activeMaxSteps) {
    parts.push(`${st.activeNodeTitle} · ${st.activeStep}/${st.activeMaxSteps}`);
  } else if (st.activeNodeTitle) {
    parts.push(st.activeNodeTitle);
  } else if (st.foreignClient && st.status === 'running') {
    parts.push(elapsedSec !== null ? `外部客户端执行中 · ${elapsedSec}s` : '外部客户端执行中');
  } else if (st.sourceKind === 'queue' && st.status === 'running') {
    parts.push(elapsedSec !== null ? `执行中 · ${elapsedSec}s` : '等待节点事件');
  } else if (st.status === 'queued') {
    parts.push('排队等待');
  } else {
    parts.push('准备执行');
  }
  if (st.totalCount > 0 && st.percent > 0) {
    parts.push(`${st.completedCount}/${st.totalCount} 节点 · ${st.percent}%`);
  } else if (st.totalCount > 0) {
    parts.push(`${st.completedCount}/${st.totalCount} 节点`);
  }
  if (st.queuedCount > 0) {
    parts.push(`+${st.queuedCount} 排队`);
  }
  const metaEl = $('grb-meta');
  metaEl.textContent = parts.join(' │ ');
  metaEl.title = metaEl.textContent;

  const track = $('grb-track');
  const fill = $('grb-fill');
  track.setAttribute('aria-valuenow', String(st.percent || 0));
  if (st.percent > 0) {
    fill.classList.remove('is-indeterminate');
    fill.style.width = `${Math.min(100, st.percent)}%`;
  } else {
    fill.classList.add('is-indeterminate');
    fill.style.width = '100%';
  }
}

function scheduleGlobalLivePoll() {
  if (globalStatusTimer) {
    clearTimeout(globalStatusTimer);
    globalStatusTimer = null;
  }
  const busy = state.liveStatus.active || state.runs.some((r) => r.status === 'running' || r.status === 'queued');
  const delay = busy ? 1000 : (state.online ? 3000 : 6000);
  globalStatusTimer = window.setTimeout(() => {
    globalStatusTimer = null;
    void pollGlobalLiveStatus();
  }, delay);
}

async function pollGlobalLiveStatus() {
  if (isSplitDragging()) {
    deferredGlobalPoll = true;
    return;
  }
  const wasActive = state.liveStatus.active;
  try {
    const res = await callTool<GlobalLiveStatus>('app_get_live_status');
    if (res && typeof res.active === 'boolean') {
      state.liveStatus = res;
      state.hasLiveQueue = Boolean(res.active);
      if (res.liveKey) state.flowLiveKey = res.liveKey;
      renderGlobalRunBar();
      syncActiveActionButtons();
      if (res.hasStaleActiveRuns || (wasActive && !res.active && state.runs.some((r) => r.status === 'running' || r.status === 'queued'))) {
        ensurePolling();
      }
      if (wasActive && !res.active) {
        void loadGallery(false);
      }
    }
  } catch {
    // Keep last state and retry gently
  }
  scheduleGlobalLivePoll();
}

// === MCP App Initialization ===
async function bootstrap() {
  try {
    const snap = await callTool('app_bootstrap');
    applySnapshot(snap);
    renderGlobalRunBar();
    void loadGallery(true);
    void pollGlobalLiveStatus();
    window.setTimeout(() => void checkForPluginUpdate(false, true), 1800);
  } catch (err: any) {
    showToast(err?.message || '初始化失败');
    scheduleGlobalLivePoll();
  }
}

app.ontoolinput = () => {};
app.ontoolresult = (result) => {
  const sc = result?.structuredContent as any;
  if (sc && (sc.activeWorkflow || sc.navigation)) {
    applySnapshot(sc);
  }
};
app.onhostcontextchanged = (ctx) => {
  if (ctx.theme) applyTheme(ctx.theme);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  updateCapabilities();
};

wireEvents();

(async () => {
  if (IS_WEB_MODE) {
    document.documentElement.dataset.surface = 'web';
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    applyTheme(prefersDark ? 'dark' : 'light');
    updateCapabilities();
    await bootstrap();
    return;
  }
  try {
    await app.connect();
    const ctx = app.getHostContext();
    if (ctx?.theme) applyTheme(ctx.theme);
    if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
    updateCapabilities();
    await bootstrap();
  } catch (err) {
    console.error('STRATA Studio connect error:', err);
    showToast('未连接到宿主上下文');
  }
})();
