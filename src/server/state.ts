import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

export interface LoraRow {
  id: string;
  w: number;
  on: boolean;
}

export interface Preset {
  n: string;
  rows: LoraRow[];
}

export interface PresetLibrary {
  fav: string[];
  recent: string[];
  presets: Preset[];
}

export type LoraStrategy =
  | 'hana-strata'
  | 'lora-manager'
  | 'rgthree-power'
  | 'lora-chain'
  | 'injectable-model'
  | 'none';

export interface LoraNodeInfo {
  strategy: LoraStrategy;
  nodeId?: string;
  chainNodeIds?: string[];
  bypassChainNodeIds?: string[];
  upstreamModelRef?: [string, number];
  upstreamClipRef?: [string, number] | null;
  downstreamModelConsumers?: Array<{ nodeId: string; inputKey: string }>;
  downstreamClipConsumers?: Array<{ nodeId: string; inputKey: string }>;
  useBackslash?: boolean;
  label?: string;
}

export interface LoraSlot {
  slotId: string;
  strategy: Exclude<LoraStrategy, 'none' | 'injectable-model'>;
  title: string;
  label: string;
  nodeId?: string;
  chainNodeIds?: string[];
  bypassChainNodeIds?: string[];
  upstreamModelRef?: [string, number];
  upstreamClipRef?: [string, number] | null;
  downstreamModelConsumers?: Array<{ nodeId: string; inputKey: string }>;
  downstreamClipConsumers?: Array<{ nodeId: string; inputKey: string }>;
  useBackslash?: boolean;
  rows: LoraRow[];
  presetName?: string;
}

export interface SeedNodeInfo {
  nodeId: string;
  inputKey: 'seed' | 'noise_seed';
  linkedSamplerIds?: string[];
}

export interface PromptNodeInfo {
  nodeId: string;
  inputKey: 'positive' | 'negative' | 'text' | 'value' | 'prompt';
  classType: string;
}

export interface SecondPassInfo {
  hasSecondPass: boolean;
  primarySamplerIds: string[];
  secondPassSamplerIds: string[];
  summary: string;
}

export interface WorkflowAnalysis {
  loraNodeInfo: LoraNodeInfo;
  loraSlots?: LoraSlot[];
  canMergeSlots?: boolean;
  seedNodeInfo: SeedNodeInfo | null;
  promptNodeInfo: PromptNodeInfo | null;
  negativePromptNodeInfo?: PromptNodeInfo | null;
  samplerIds: string[];
  secondPassInfo?: SecondPassInfo;
  rows: LoraRow[];
  presetName: string;
  seed: number;
  prompt: string;
  negativePrompt?: string;
}

export interface ActiveWorkflow {
  source: 'file' | 'history' | 'none';
  title: string;
  path?: string;
  promptId?: string;
  rawApi: Record<string, any> | null;
  analysis: WorkflowAnalysis | null;
  loadedAt: string;
}

export interface DraftState {
  presetName: string;
  rows: LoraRow[];
  loraMode?: 'merged' | 'slot';
  activeLoraSlotId?: string | null;
  slotRows?: Record<string, LoraRow[]>;
  prompt: string;
  negativePrompt?: string;
  seed: number;
  lockSeed: boolean;
  skipSecondPass?: boolean;
  sweepTargetId: string;
  sweepWeights: string;
}

export interface ComfyImageRef {
  filename: string;
  subfolder: string;
  type: string;
}

export type NodeStage =
  | 'loader'
  | 'lora'
  | 'prompt'
  | 'sampler'
  | 'decode'
  | 'upscale'
  | 'output'
  | 'other';

export interface GraphNodeSummary {
  nodeId: string;
  order: number;
  title: string;
  classType: string;
  stage: NodeStage;
}

export interface CompositionExemplar {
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

export interface CustomCompositionPlaybook {
  id: string;
  compositionId: string;
  title: string;
  tags: string[];
  ratios: string[];
  shotType: string;
  cameraHint: string;
  placement: string;
  pitfall: string;
  promptGuide: string;
  isCustom: true;
  createdAt: string;
  updatedAt: string;
}

export interface CompositionUserStore {
  exemplars: CompositionExemplar[];
  starredAtlas: string[];
  customPlaybooks: CustomCompositionPlaybook[];
}

export interface RunRecord {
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
  startedAt?: string;
  durationMs?: number;
  comfyImage?: ComfyImageRef | null;
  localOutputPath?: string | null;
  error?: string;
  sweepGroup?: string;
  sweepValue?: number;
  skippedSecondPass?: boolean;
  graphNodes?: GraphNodeSummary[];
  nodeOutputs?: Record<string, ComfyImageRef[]>;
}

export interface StudioState {
  comfyUrl: string;
  workspaceDir: string;
  outputDir: string;
  activeWorkflow: ActiveWorkflow;
  draft: DraftState;
  runs: RunRecord[];
  nextRunIndex: number;
  theme?: 'light' | 'dark';
  webPort?: number;
  webAutoStart?: boolean;
  splitLora?: number | null;
  splitComp?: number | null;
  splitRuns?: number | null;
  splitFlow?: number | null;
  runsCols?: number | null;
  galleryCols?: number | null;
  compareCollapsed?: boolean;
  galleryCollapsed?: boolean;
  hiddenGalleryPromptIds?: string[];
}

export function resolveDataDir(cliDataDir?: string): string {
  if (cliDataDir && cliDataDir.trim()) {
    return path.resolve(cliDataDir);
  }
  return path.join(os.homedir(), '.gemini', 'antigravity', 'plugin_data', 'strata-studio');
}

export function ensureDir(dirPath: string): void {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

export function defaultState(workspaceDir: string, dataDir: string): StudioState {
  const wsOutputs = path.join(workspaceDir, 'comfyui-outputs');
  const outputDir = fs.existsSync(wsOutputs) ? wsOutputs : path.join(dataDir, 'outputs');
  return {
    comfyUrl: 'http://127.0.0.1:8188',
    workspaceDir,
    outputDir,
    activeWorkflow: {
      source: 'none',
      title: '未载入工作流',
      rawApi: null,
      analysis: null,
      loadedAt: '',
    },
    draft: {
      presetName: '未命名配置',
      rows: [],
      prompt: '',
      negativePrompt: '',
      seed: 1234567890,
      lockSeed: true,
      skipSecondPass: true,
      sweepTargetId: '',
      sweepWeights: '0.3, 0.5, 0.7, 0.9',
    },
    runs: [],
    nextRunIndex: 1,
    webPort: 8788,
    webAutoStart: true,
  };
}

export class StateStore {
  public readonly dataDir: string;
  public readonly statePath: string;
  public readonly presetsPath: string;
  public readonly exemplarsPath: string;
  public state: StudioState;

  constructor(dataDir: string, workspaceDir: string) {
    this.dataDir = dataDir;
    ensureDir(this.dataDir);
    this.statePath = path.join(this.dataDir, 'studio-state.json');
    this.presetsPath = path.join(this.dataDir, 'presets.json');
    this.exemplarsPath = path.join(this.dataDir, 'composition-exemplars.json');
    this.state = this.load(workspaceDir);
  }

  private load(workspaceDir: string): StudioState {
    const base = defaultState(workspaceDir, this.dataDir);
    if (!fs.existsSync(this.statePath)) {
      return base;
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(this.statePath, 'utf-8'));
      return {
        ...base,
        ...parsed,
        activeWorkflow: { ...base.activeWorkflow, ...(parsed.activeWorkflow || {}) },
        draft: { ...base.draft, ...(parsed.draft || {}) },
        runs: Array.isArray(parsed.runs) ? parsed.runs.slice(-40) : [],
        nextRunIndex: typeof parsed.nextRunIndex === 'number' ? parsed.nextRunIndex : 1,
      };
    } catch {
      return base;
    }
  }

  public save(): void {
    ensureDir(this.dataDir);
    if (this.state.runs.length > 40) {
      this.state.runs = this.state.runs.slice(-40);
    }
    const tmp = `${this.statePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf-8');
    fs.renameSync(tmp, this.statePath);
  }

  public readLocalPresets(): PresetLibrary | null {
    if (!fs.existsSync(this.presetsPath)) return null;
    try {
      const parsed = JSON.parse(fs.readFileSync(this.presetsPath, 'utf-8'));
      if (parsed && Array.isArray(parsed.presets) && Array.isArray(parsed.fav) && Array.isArray(parsed.recent)) {
        return parsed as PresetLibrary;
      }
      return null;
    } catch {
      return null;
    }
  }

  public writeLocalPresets(lib: PresetLibrary): void {
    ensureDir(this.dataDir);
    const tmp = `${this.presetsPath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(lib, null, 2), 'utf-8');
    fs.renameSync(tmp, this.presetsPath);
  }

  public readCompositionStore(): CompositionUserStore {
    if (!fs.existsSync(this.exemplarsPath)) {
      return { exemplars: [], starredAtlas: [], customPlaybooks: [] };
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(this.exemplarsPath, 'utf-8'));
      return {
        exemplars: Array.isArray(parsed?.exemplars) ? parsed.exemplars : [],
        starredAtlas: Array.isArray(parsed?.starredAtlas) ? parsed.starredAtlas : [],
        customPlaybooks: Array.isArray(parsed?.customPlaybooks) ? parsed.customPlaybooks : [],
      };
    } catch {
      return { exemplars: [], starredAtlas: [], customPlaybooks: [] };
    }
  }

  public writeCompositionStore(data: CompositionUserStore): void {
    ensureDir(this.dataDir);
    const tmp = `${this.exemplarsPath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tmp, this.exemplarsPath);
  }
}
