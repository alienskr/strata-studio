import type { ComfyImageRef, GraphNodeSummary, NodeStage, RunRecord } from './state.js';

export type PipelineNodeStatus = 'pending' | 'cached' | 'running' | 'done' | 'error';

export interface PipelineNodeState extends GraphNodeSummary {
  status: PipelineNodeStatus;
  step?: number;
  maxSteps?: number;
  images: ComfyImageRef[];
  hasLivePreview: boolean;
  error?: string | null;
}

export interface RunPipelineSnapshot {
  runId: string | null;
  promptId: string | null;
  sourceKind: 'run' | 'queue' | 'history' | 'idle';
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

export interface LivePromptTrack {
  promptId: string;
  cachedNodes: Set<string>;
  doneNodes: Set<string>;
  activeNodeId: string | null;
  nodeSteps: Map<string, { value: number; max: number }>;
  nodeOutputs: Record<string, ComfyImageRef[]>;
  livePreviewDataUri: string | null;
  finished: boolean;
  interrupted: boolean;
  errorNodeId: string | null;
  errorMessage: string | null;
  startedAt?: number;
  finishedAt?: number;
  updatedAt: number;
}

export function classifyNodeStage(classType: string): NodeStage {
  const ct = String(classType || '');
  if (/(save|preview).*image|imagesave|saveanimated/i.test(ct)) return 'output';
  if (/sampler/i.test(ct)) return 'sampler';
  if (/upscale|imagescale/i.test(ct)) return 'upscale';
  if (/vae(decode|encode)/i.test(ct)) return 'decode';
  if (/lora/i.test(ct)) return 'lora';
  if (/prompt|cliptextencode/i.test(ct)) return 'prompt';
  if (/loader|checkpoint|unet|merge|clip|vae/i.test(ct)) return 'loader';
  return 'other';
}

function compareNodeIds(a: string, b: string): number {
  const na = Number(a);
  const nb = Number(b);
  const aNum = Number.isFinite(na) && /^\d+$/.test(a);
  const bNum = Number.isFinite(nb) && /^\d+$/.test(b);
  if (aNum && bNum) return na - nb;
  if (aNum) return -1;
  if (bNum) return 1;
  return a.localeCompare(b);
}

export function extractOrderedNodes(apiGraph: Record<string, any> | null | undefined): GraphNodeSummary[] {
  if (!apiGraph || typeof apiGraph !== 'object') return [];
  const validIds: string[] = [];
  for (const [id, node] of Object.entries(apiGraph)) {
    if (node && typeof node === 'object' && typeof node.class_type === 'string') {
      validIds.push(id);
    }
  }
  const idSet = new Set(validIds);
  const inDegree = new Map<string, number>();
  const adjacency = new Map<string, string[]>();

  for (const id of validIds) {
    inDegree.set(id, 0);
    adjacency.set(id, []);
  }

  for (const id of validIds) {
    const inputs = apiGraph[id]?.inputs;
    if (!inputs || typeof inputs !== 'object') continue;
    const seenDeps = new Set<string>();
    for (const val of Object.values(inputs)) {
      if (Array.isArray(val) && val.length >= 2 && typeof val[0] === 'string' && idSet.has(val[0])) {
        const srcId = val[0];
        if (srcId === id || seenDeps.has(srcId)) continue;
        seenDeps.add(srcId);
        adjacency.get(srcId)!.push(id);
        inDegree.set(id, (inDegree.get(id) || 0) + 1);
      }
    }
  }

  const queue: string[] = validIds.filter((id) => (inDegree.get(id) || 0) === 0).sort(compareNodeIds);
  const orderedIds: string[] = [];
  const visited = new Set<string>();

  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (visited.has(cur)) continue;
    visited.add(cur);
    orderedIds.push(cur);
    const nexts = adjacency.get(cur) || [];
    for (const nxt of nexts) {
      const deg = (inDegree.get(nxt) || 0) - 1;
      inDegree.set(nxt, deg);
      if (deg === 0) {
        queue.push(nxt);
        queue.sort(compareNodeIds);
      }
    }
  }

  if (orderedIds.length < validIds.length) {
    const rest = validIds.filter((id) => !visited.has(id)).sort(compareNodeIds);
    orderedIds.push(...rest);
  }

  return orderedIds.map((nodeId, idx) => {
    const node = apiGraph[nodeId];
    const classType = String(node.class_type);
    const rawTitle = node?._meta?.title;
    const title = typeof rawTitle === 'string' && rawTitle.trim() ? rawTitle.trim() : classType;
    return {
      nodeId,
      order: idx + 1,
      title,
      classType,
      stage: classifyNodeStage(classType),
    };
  });
}

function dedupeImages(list: ComfyImageRef[]): ComfyImageRef[] {
  const seen = new Set<string>();
  const out: ComfyImageRef[] = [];
  for (const img of list) {
    if (!img?.filename) continue;
    const ref: ComfyImageRef = {
      filename: String(img.filename),
      subfolder: String(img.subfolder || ''),
      type: String(img.type || 'output'),
    };
    const key = `${ref.type}/${ref.subfolder}/${ref.filename}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(ref);
  }
  return out;
}

const IMAGE_EXT_RE = /\.(png|jpe?g|webp)$/i;

export function extractNodeImages(nodeOut: any): ComfyImageRef[] {
  if (!nodeOut || typeof nodeOut !== 'object') return [];
  const raw: ComfyImageRef[] = [];
  if (Array.isArray(nodeOut.images)) raw.push(...nodeOut.images);
  if (Array.isArray(nodeOut.ui?.images)) raw.push(...nodeOut.ui.images);
  if (Array.isArray(nodeOut.gifs)) {
    for (const g of nodeOut.gifs) {
      if (g?.filename && IMAGE_EXT_RE.test(String(g.filename))) {
        raw.push(g);
      }
    }
  }
  return dedupeImages(raw);
}

export function extractHistoryNodeOutputs(hist: any): Record<string, ComfyImageRef[]> {
  const result: Record<string, ComfyImageRef[]> = {};
  const outputs = hist?.outputs;
  if (!outputs || typeof outputs !== 'object') return result;
  for (const [nodeId, nodeOut] of Object.entries(outputs) as Array<[string, any]>) {
    const cleaned = extractNodeImages(nodeOut);
    if (cleaned.length > 0) result[nodeId] = cleaned;
  }
  return result;
}

export function extractHistoryErrorMessage(hist: any): string | null {
  const messages = hist?.status?.messages;
  if (!Array.isArray(messages)) return null;
  for (const entry of messages) {
    if (!Array.isArray(entry) || entry.length < 2) continue;
    if (entry[0] !== 'execution_error') continue;
    const payload = entry[1] || {};
    const nid = payload.node_id !== undefined && payload.node_id !== null ? `#${payload.node_id}` : '';
    const ntype = payload.node_type ? String(payload.node_type) : '';
    const exc = String(payload.exception_message || payload.message || '节点执行错误').trim();
    const prefix = [nid, ntype].filter(Boolean).join(' ');
    return prefix ? `[${prefix}] ${exc}` : exc;
  }
  return null;
}

export function extractHistoryDurationMs(hist: any): number | null {
  const messages = hist?.status?.messages;
  if (!Array.isArray(messages)) return null;
  let startTs: number | null = null;
  let endTs: number | null = null;
  for (const entry of messages) {
    if (!Array.isArray(entry) || entry.length < 2) continue;
    const ev = String(entry[0] || '');
    const payload = entry[1];
    const ts = typeof payload?.timestamp === 'number' && Number.isFinite(payload.timestamp) ? payload.timestamp : null;
    if (ts === null) continue;
    if (ev === 'execution_start') {
      startTs = ts;
    } else if (ev === 'execution_success' || ev === 'execution_error' || ev === 'execution_interrupted') {
      endTs = ts;
    }
  }
  if (startTs !== null && endTs !== null && endTs >= startTs) {
    return Math.round(endTs - startTs);
  }
  return null;
}

export function mergeNodeOutputs(
  ...sources: Array<Record<string, ComfyImageRef[]> | undefined>
): Record<string, ComfyImageRef[]> {
  const merged: Record<string, ComfyImageRef[]> = {};
  for (const src of sources) {
    if (!src || typeof src !== 'object') continue;
    for (const [nodeId, imgs] of Object.entries(src)) {
      if (!Array.isArray(imgs) || imgs.length === 0) continue;
      merged[nodeId] = dedupeImages([...(merged[nodeId] || []), ...imgs]);
    }
  }
  return merged;
}

function makeWsUrl(baseUrl: string, clientId: string): string {
  const clean = (baseUrl || 'http://127.0.0.1:8188').trim().replace(/\/+$/, '');
  const u = new URL(clean);
  u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
  u.pathname = `${u.pathname.replace(/\/+$/, '')}/ws`;
  u.search = `clientId=${encodeURIComponent(clientId)}`;
  return u.toString();
}

export class ComfyLiveTracker {
  private readonly clientId: string;
  private tracks = new Map<string, LivePromptTrack>();
  private ws: WebSocket | null = null;
  private wsUrl = '';
  private connected = false;
  private connecting = false;
  private activePromptId: string | null = null;
  private autoReconnect = true;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private targetBaseUrl = '';

  constructor(clientId = 'strata-studio') {
    this.clientId = clientId;
  }

  public ingestEvent(msg: any): void {
    this.handleJsonEvent(msg);
  }

  public markInterrupted(promptId?: string | null): void {
    if (!promptId) return;
    const track = this.tracks.get(promptId);
    if (!track) return;
    track.interrupted = true;
    track.activeNodeId = null;
    track.finished = true;
    track.finishedAt = Date.now();
    track.livePreviewDataUri = null;
    track.updatedAt = Date.now();
    if (this.activePromptId === promptId) {
      this.activePromptId = null;
    }
  }

  public isConnected(): boolean {
    return Boolean(this.connected && this.ws && this.ws.readyState === WebSocket.OPEN);
  }

  public registerPrompt(promptId: string): LivePromptTrack {
    const existing = this.tracks.get(promptId);
    if (existing) return existing;
    const track: LivePromptTrack = {
      promptId,
      cachedNodes: new Set(),
      doneNodes: new Set(),
      activeNodeId: null,
      nodeSteps: new Map(),
      nodeOutputs: {},
      livePreviewDataUri: null,
      finished: false,
      interrupted: false,
      errorNodeId: null,
      errorMessage: null,
      updatedAt: Date.now(),
    };
    this.tracks.set(promptId, track);
    // Keep memory bounded to last 32 tracked prompts
    if (this.tracks.size > 32) {
      const oldest = this.tracks.keys().next().value;
      if (oldest) this.tracks.delete(oldest);
    }
    return track;
  }

  public getTrack(promptId?: string | null): LivePromptTrack | undefined {
    if (!promptId) return undefined;
    return this.tracks.get(promptId);
  }

  public ensureConnected(baseUrl: string): void {
    if (typeof WebSocket === 'undefined') return;
    let targetUrl: string;
    try {
      targetUrl = makeWsUrl(baseUrl, this.clientId);
    } catch {
      return;
    }
    this.targetBaseUrl = baseUrl;
    this.autoReconnect = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    const rs = this.ws?.readyState;
    if (this.wsUrl === targetUrl && this.ws && (rs === WebSocket.OPEN || rs === WebSocket.CONNECTING)) return;
    this.closeSocketOnly();
    this.wsUrl = targetUrl;
    this.connecting = true;
    try {
      const socket = new WebSocket(targetUrl);
      socket.binaryType = 'arraybuffer';
      this.ws = socket;

      socket.addEventListener('open', () => {
        if (this.ws !== socket) return;
        this.connected = true;
        this.connecting = false;
      });

      socket.addEventListener('message', (evt) => {
        if (this.ws !== socket) return;
        this.handleMessage(evt.data);
      });

      socket.addEventListener('close', () => {
        if (this.ws !== socket) return;
        this.connected = false;
        this.connecting = false;
        this.ws = null;
        this.scheduleReconnect();
      });

      socket.addEventListener('error', () => {
        if (this.ws !== socket) return;
        this.connected = false;
        this.connecting = false;
      });
    } catch {
      this.connected = false;
      this.connecting = false;
      this.ws = null;
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (!this.autoReconnect || !this.targetBaseUrl || this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.autoReconnect && this.targetBaseUrl) {
        this.ensureConnected(this.targetBaseUrl);
      }
    }, 4000);
    if (typeof (this.reconnectTimer as any).unref === 'function') {
      (this.reconnectTimer as any).unref();
    }
  }

  private closeSocketOnly(): void {
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // Ignore close errors
      }
      this.ws = null;
    }
    this.connected = false;
    this.connecting = false;
  }

  public async waitConnected(baseUrl: string, timeoutMs = 800): Promise<boolean> {
    this.ensureConnected(baseUrl);
    if (this.connected) return true;
    const socket = this.ws;
    if (!socket) return false;
    return await new Promise<boolean>((resolve) => {
      let settled = false;
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        socket.removeEventListener('open', onOpen);
        socket.removeEventListener('close', onFail);
        socket.removeEventListener('error', onFail);
        resolve(ok);
      };
      const onOpen = () => done(true);
      const onFail = () => done(false);
      const timer = setTimeout(() => done(this.connected), timeoutMs);
      socket.addEventListener('open', onOpen);
      socket.addEventListener('close', onFail);
      socket.addEventListener('error', onFail);
    });
  }

  public close(): void {
    this.autoReconnect = false;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.closeSocketOnly();
  }

  private handleMessage(data: unknown): void {
    if (typeof data === 'string') {
      try {
        const msg = JSON.parse(data);
        this.handleJsonEvent(msg);
      } catch {
        // Ignore malformed messages
      }
      return;
    }
    if (data instanceof ArrayBuffer) {
      this.handleBinaryPreview(data);
      return;
    }
    if (typeof Blob !== 'undefined' && data instanceof Blob) {
      data.arrayBuffer().then((buf) => this.handleBinaryPreview(buf)).catch(() => {});
    }
  }

  private handleBinaryPreview(buffer: ArrayBuffer): void {
    if (!this.activePromptId || buffer.byteLength <= 8) return;
    const track = this.tracks.get(this.activePromptId);
    if (!track || track.finished) return;
    try {
      const view = new DataView(buffer);
      const eventType = view.getUint32(0, false);
      const format = view.getUint32(4, false);
      if (eventType !== 1) return;
      const mime = format === 2 ? 'image/png' : format === 1 ? 'image/jpeg' : '';
      if (!mime) return;
      const payload = Buffer.from(buffer, 8);
      if (payload.length === 0 || payload.length > 4 * 1024 * 1024) return;
      track.livePreviewDataUri = `data:${mime};base64,${payload.toString('base64')}`;
      track.updatedAt = Date.now();
    } catch {
      // Ignore invalid binary preview frame
    }
  }

  private handleJsonEvent(msg: any): void {
    const type = String(msg?.type || '');
    const d = msg?.data || {};
    const promptId = typeof d.prompt_id === 'string' ? d.prompt_id : this.activePromptId;
    if (!promptId) return;

    const track = this.registerPrompt(promptId);
    track.updatedAt = Date.now();

    if (type === 'execution_start') {
      this.activePromptId = promptId;
      track.finished = false;
      track.interrupted = false;
      if (!track.startedAt) {
        track.startedAt = typeof d.timestamp === 'number' && Number.isFinite(d.timestamp) ? d.timestamp : Date.now();
      }
    } else if (type === 'execution_cached') {
      if (typeof d.prompt_id === 'string') this.activePromptId = promptId;
      if (Array.isArray(d.nodes)) {
        for (const nid of d.nodes) track.cachedNodes.add(String(nid));
      }
    } else if (type === 'executing') {
      this.activePromptId = promptId;
      const nextNode = d.node !== null && d.node !== undefined ? String(d.node) : null;
      if (track.activeNodeId && track.activeNodeId !== nextNode) {
        track.doneNodes.add(track.activeNodeId);
        track.livePreviewDataUri = null;
      }
      if (nextNode === null) {
        track.activeNodeId = null;
        track.finished = true;
        track.finishedAt = typeof d.timestamp === 'number' && Number.isFinite(d.timestamp) ? d.timestamp : Date.now();
        track.livePreviewDataUri = null;
      } else {
        if (!track.startedAt) track.startedAt = Date.now();
        track.activeNodeId = nextNode;
      }
    } else if (type === 'progress') {
      if (typeof d.prompt_id === 'string') this.activePromptId = promptId;
      const nid = d.node !== undefined && d.node !== null ? String(d.node) : track.activeNodeId;
      if (nid) {
        if (!track.activeNodeId) track.activeNodeId = nid;
        if (!track.startedAt) track.startedAt = Date.now();
        if (typeof d.value === 'number' && typeof d.max === 'number' && d.max > 0) {
          track.nodeSteps.set(nid, { value: d.value, max: d.max });
        }
      }
    } else if (type === 'progress_state' && d.nodes && typeof d.nodes === 'object') {
      if (typeof d.prompt_id === 'string') this.activePromptId = promptId;
      if (!track.startedAt) track.startedAt = Date.now();
      let runningNode: string | null = null;
      for (const [nid, info] of Object.entries(d.nodes) as Array<[string, any]>) {
        if (typeof info?.value === 'number' && typeof info?.max === 'number' && info.max > 0) {
          track.nodeSteps.set(nid, { value: info.value, max: info.max });
        }
        if (info?.state === 'finished') {
          track.doneNodes.add(nid);
          if (track.activeNodeId === nid) track.activeNodeId = null;
        } else if (info?.state === 'running') {
          runningNode = nid;
        }
      }
      if (runningNode) track.activeNodeId = runningNode;
    } else if (type === 'executed') {
      if (typeof d.prompt_id === 'string') this.activePromptId = promptId;
      const nid = d.node !== undefined && d.node !== null ? String(d.node) : null;
      if (nid) {
        track.doneNodes.add(nid);
        const imgs = d.output?.images;
        if (Array.isArray(imgs) && imgs.length > 0) {
          track.nodeOutputs = mergeNodeOutputs(track.nodeOutputs, { [nid]: dedupeImages(imgs) });
        }
      }
    } else if (type === 'execution_success') {
      track.finished = true;
      track.activeNodeId = null;
      track.livePreviewDataUri = null;
      track.finishedAt = typeof d.timestamp === 'number' && Number.isFinite(d.timestamp) ? d.timestamp : Date.now();
    } else if (type === 'execution_error') {
      const nid = d.node_id !== undefined && d.node_id !== null ? String(d.node_id) : track.activeNodeId;
      track.errorNodeId = nid;
      track.errorMessage = String(d.exception_message || '节点执行错误');
      track.activeNodeId = null;
      track.finished = true;
      track.finishedAt = typeof d.timestamp === 'number' && Number.isFinite(d.timestamp) ? d.timestamp : Date.now();
      track.livePreviewDataUri = null;
    } else if (type === 'execution_interrupted') {
      track.interrupted = true;
      track.activeNodeId = null;
      track.finished = true;
      track.finishedAt = typeof d.timestamp === 'number' && Number.isFinite(d.timestamp) ? d.timestamp : Date.now();
      track.livePreviewDataUri = null;
    }
  }
}

export function buildPipelineSnapshot(opts: {
  run: RunRecord | null;
  fallbackGraph: Record<string, any> | null;
  fallbackTitle: string;
  track?: LivePromptTrack;
  wsConnected: boolean;
  extraOutputs?: Record<string, ComfyImageRef[]>;
  sourceKind?: 'run' | 'queue' | 'history' | 'idle';
  externalPromptId?: string | null;
  externalStatus?: RunPipelineSnapshot['status'];
  externalTitle?: string;
  externalGraph?: Record<string, any> | null;
}): RunPipelineSnapshot {
  const {
    run,
    fallbackGraph,
    fallbackTitle,
    track,
    wsConnected,
    extraOutputs,
    sourceKind,
    externalPromptId,
    externalStatus,
    externalTitle,
    externalGraph,
  } = opts;
  const graphNodes =
    run?.graphNodes && run.graphNodes.length > 0
      ? run.graphNodes
      : extractOrderedNodes(externalGraph || fallbackGraph);
  const mergedOutputs = mergeNodeOutputs(run?.nodeOutputs, track?.nodeOutputs, extraOutputs);

  const resolvedKind: RunPipelineSnapshot['sourceKind'] =
    sourceKind || (run ? 'run' : (externalPromptId ? 'history' : 'idle'));
  const runStatus: RunPipelineSnapshot['status'] = run
    ? run.status
    : (externalStatus || 'idle');
  const activeNodeId =
    runStatus === 'running' || runStatus === 'queued'
      ? track?.activeNodeId || null
      : null;

  let completedCount = 0;
  let activeStep: number | undefined;
  let activeMaxSteps: number | undefined;

  const nodes: PipelineNodeState[] = graphNodes.map((g) => {
    const imgs = mergedOutputs[g.nodeId] || [];
    const stepObj = track?.nodeSteps.get(g.nodeId);
    let status: PipelineNodeStatus = 'pending';
    let error: string | null = null;

    if (runStatus === 'error' && track?.errorNodeId === g.nodeId) {
      status = 'error';
      error = track.errorMessage || run?.error || '执行错误';
    } else if (runStatus === 'completed') {
      status = track?.cachedNodes.has(g.nodeId) ? 'cached' : 'done';
    } else if (activeNodeId === g.nodeId) {
      status = 'running';
    } else if (track?.doneNodes.has(g.nodeId) || imgs.length > 0) {
      status = 'done';
    } else if (track?.cachedNodes.has(g.nodeId)) {
      status = 'cached';
    }

    if (status === 'done' || status === 'cached') {
      completedCount++;
    }
    const isActive = status === 'running';
    const hasLivePreview = Boolean(isActive && track?.livePreviewDataUri);
    if (isActive && stepObj) {
      activeStep = stepObj.value;
      activeMaxSteps = stepObj.max;
    }

    return {
      ...g,
      status,
      step: isActive && stepObj ? stepObj.value : undefined,
      maxSteps: isActive && stepObj ? stepObj.max : undefined,
      images: imgs,
      hasLivePreview,
      error,
    };
  });

  return {
    runId: run?.id || null,
    promptId: run?.promptId || externalPromptId || null,
    sourceKind: resolvedKind,
    title: run
      ? `#${String(run.index).padStart(2, '0')} · ${run.presetName}`
      : (externalTitle || fallbackTitle),
    status: runStatus,
    wsConnected,
    completedCount,
    totalCount: nodes.length,
    activeNodeId,
    activeStep,
    activeMaxSteps,
    livePreviewDataUri: activeNodeId ? track?.livePreviewDataUri || null : null,
    nodes,
    updatedAt: new Date().toISOString(),
  };
}
