import type { ComfyImageRef } from './state.js';

export interface ComfyHealth {
  online: boolean;
  url: string;
  deviceName?: string;
  vramTotalGb?: number;
  vramFreeGb?: number;
  error?: string;
}

export interface LoraPreviewMeta {
  name: string;
  pathIndex: number;
  modified?: number;
}

export interface QueueEntry {
  number: number;
  promptId: string;
  state: 'running' | 'pending';
  prompt: Record<string, any> | null;
  clientId?: string;
  createTime?: number;
}

export interface HistorySummary {
  promptId: string;
  status: string;
  createdAt?: number;
  timestampMs?: number;
  prompt: Record<string, any> | null;
  images: ComfyImageRef[];
  title: string;
}

function normalizeUrl(url: string): string {
  return (url || 'http://127.0.0.1:8188').trim().replace(/\/+$/, '');
}

async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 4000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export class ComfyClient {
  private previewCache = new Map<string, { at: number; map: Map<string, LoraPreviewMeta> }>();
  private loraUsesBackslash: boolean | null = null;

  public getLoraUseBackslash(): boolean | null {
    return this.loraUsesBackslash;
  }

  public async checkHealth(baseUrl: string): Promise<ComfyHealth> {
    const url = normalizeUrl(baseUrl);
    try {
      const res = await fetchWithTimeout(`${url}/system_stats`, {}, 2500);
      if (!res.ok) {
        return { online: false, url, error: `HTTP ${res.status}` };
      }
      const data = await res.json() as any;
      const dev = Array.isArray(data?.devices) ? data.devices[0] : undefined;
      return {
        online: true,
        url,
        deviceName: dev?.name || undefined,
        vramTotalGb: typeof dev?.vram_total === 'number' ? Number((dev.vram_total / 1073741824).toFixed(1)) : undefined,
        vramFreeGb: typeof dev?.vram_free === 'number' ? Number((dev.vram_free / 1073741824).toFixed(1)) : undefined,
      };
    } catch (err: any) {
      return {
        online: false,
        url,
        error: err?.name === 'AbortError' ? '连接超时' : (err?.message || '无法连接 ComfyUI'),
      };
    }
  }

  public async listLoras(baseUrl: string): Promise<string[]> {
    const url = normalizeUrl(baseUrl);
    const res = await fetchWithTimeout(`${url}/models/loras`, {}, 5000);
    if (!res.ok) throw new Error(`读取 LoRA 列表失败: HTTP ${res.status}`);
    const list = await res.json();
    if (!Array.isArray(list)) return [];
    let sawBack = false;
    let sawFwd = false;
    for (const raw of list) {
      const s = String(raw);
      if (s.includes('\\')) {
        sawBack = true;
        break;
      }
      if (s.includes('/')) sawFwd = true;
    }
    if (sawBack) this.loraUsesBackslash = true;
    else if (sawFwd) this.loraUsesBackslash = false;
    return list.map((p) => String(p).replace(/\\/g, '/')).sort((a, b) => a.localeCompare(b, 'zh-CN'));
  }

  public async getPreviewMap(baseUrl: string): Promise<Map<string, LoraPreviewMeta>> {
    const url = normalizeUrl(baseUrl);
    const cached = this.previewCache.get(url);
    if (cached && Date.now() - cached.at < 30_000) return cached.map;
    const map = new Map<string, LoraPreviewMeta>();
    try {
      const res = await fetchWithTimeout(`${url}/experiment/models/loras`, {}, 4000);
      if (res.ok) {
        const items = await res.json();
        if (Array.isArray(items)) {
          for (const item of items) {
            const name = String(item?.name || '').replace(/\\/g, '/');
            if (name && !map.has(name)) {
              map.set(name, {
                name,
                pathIndex: Number(item?.pathIndex ?? 0),
                modified: typeof item?.modified === 'number' ? item.modified : 0,
              });
            }
          }
        }
      }
    } catch {
      // Optional endpoint on newer ComfyUI builds
    }
    this.previewCache.set(url, { at: Date.now(), map });
    return map;
  }

  public async getLoraPreviewDataUri(baseUrl: string, loraPath: string): Promise<string | null> {
    const url = normalizeUrl(baseUrl);
    const norm = loraPath.replace(/\\/g, '/');
    const map = await this.getPreviewMap(url);
    const meta = map.get(norm);
    if (!meta) return null;
    const encodedPath = norm.split('/').map(encodeURIComponent).join('/');
    const previewUrl = `${url}/experiment/models/preview/loras/${meta.pathIndex}/${encodedPath}?v=${encodeURIComponent(meta.modified ?? 0)}`;
    try {
      const res = await fetchWithTimeout(previewUrl, {}, 6000);
      if (!res.ok) return null;
      const mime = res.headers.get('content-type') || 'image/jpeg';
      if (!mime.startsWith('image/')) return null;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length === 0) return null;
      return `data:${mime};base64,${buf.toString('base64')}`;
    } catch {
      return null;
    }
  }

  public async getUserData(baseUrl: string, filename: string): Promise<{ status: number; json: any | null }> {
    const url = normalizeUrl(baseUrl);
    const res = await fetchWithTimeout(`${url}/userdata/${encodeURIComponent(filename)}`, {}, 4000);
    if (res.status === 404) return { status: 404, json: null };
    if (!res.ok) return { status: res.status, json: null };
    const json = await res.json();
    return { status: res.status, json };
  }

  public async postUserData(baseUrl: string, filename: string, data: unknown): Promise<boolean> {
    const url = normalizeUrl(baseUrl);
    try {
      const res = await fetchWithTimeout(
        `${url}/userdata/${encodeURIComponent(filename)}?overwrite=true`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data, null, 2),
        },
        5000,
      );
      return res.ok;
    } catch {
      return false;
    }
  }

  public async getRecentHistory(baseUrl: string, maxItems = 12): Promise<HistorySummary[]> {
    const url = normalizeUrl(baseUrl);
    const res = await fetchWithTimeout(`${url}/history?max_items=${maxItems}`, {}, 6000);
    if (!res.ok) throw new Error(`读取 ComfyUI 历史失败: HTTP ${res.status}`);
    const data = await res.json() as Record<string, any>;
    const entries: HistorySummary[] = [];
    for (const [promptId, item] of Object.entries(data || {})) {
      const promptTuple = Array.isArray(item?.prompt) ? item.prompt : null;
      const number = typeof promptTuple?.[0] === 'number' ? promptTuple[0] : 0;
      const promptGraph = promptTuple?.[2] && typeof promptTuple[2] === 'object' ? promptTuple[2] : null;
      const outputs = item?.outputs && typeof item.outputs === 'object' ? item.outputs : {};
      const images: ComfyImageRef[] = [];
      for (const out of Object.values(outputs) as any[]) {
        if (Array.isArray(out?.images)) {
          for (const img of out.images) {
            if (img?.filename) {
              images.push({
                filename: String(img.filename),
                subfolder: String(img.subfolder || ''),
                type: String(img.type || 'output'),
              });
            }
          }
        }
      }
      const status = item?.status?.status_str || (images.length > 0 ? 'success' : 'unknown');
      const messages = Array.isArray(item?.status?.messages) ? item.status.messages : [];
      let timestampMs: number | undefined;
      for (const m of messages) {
        if (!Array.isArray(m) || m.length < 2) continue;
        const ts = typeof m[1]?.timestamp === 'number' && Number.isFinite(m[1].timestamp) ? m[1].timestamp : undefined;
        if (ts === undefined) continue;
        if (m[0] === 'execution_success' || m[0] === 'execution_error' || m[0] === 'execution_interrupted') {
          timestampMs = ts;
        } else if (m[0] === 'execution_start' && timestampMs === undefined) {
          timestampMs = ts;
        } else if (timestampMs === undefined) {
          timestampMs = ts;
        }
      }
      const firstImgName = images[0]?.filename || `任务 #${number || promptId.slice(0, 6)}`;
      entries.push({
        promptId,
        status,
        createdAt: number,
        timestampMs,
        prompt: promptGraph,
        images,
        title: firstImgName,
      });
    }
    entries.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    return entries.slice(0, maxItems);
  }

  public async getHistoryItem(baseUrl: string, promptId: string): Promise<any | null> {
    const url = normalizeUrl(baseUrl);
    const res = await fetchWithTimeout(`${url}/history/${encodeURIComponent(promptId)}`, {}, 6000);
    if (!res.ok) return null;
    const data = await res.json() as Record<string, any>;
    return data?.[promptId] || null;
  }

  public async getQueueDetails(baseUrl: string): Promise<QueueEntry[]> {
    const url = normalizeUrl(baseUrl);
    try {
      const res = await fetchWithTimeout(`${url}/queue`, {}, 3000);
      if (!res.ok) return [];
      const data = await res.json() as any;
      const out: QueueEntry[] = [];
      const mapRow = (row: any, state: 'running' | 'pending') => {
        if (!Array.isArray(row) || row.length < 2) return;
        const number = typeof row[0] === 'number' ? row[0] : 0;
        const promptId = String(row[1] || '');
        if (!promptId) return;
        const prompt = row[2] && typeof row[2] === 'object' ? row[2] : null;
        const extra = row[3] && typeof row[3] === 'object' ? row[3] : null;
        const clientId = typeof extra?.client_id === 'string' ? extra.client_id : undefined;
        const createTime = typeof extra?.create_time === 'number' && Number.isFinite(extra.create_time) ? extra.create_time : undefined;
        out.push({ number, promptId, state, prompt, clientId, createTime });
      };
      if (Array.isArray(data?.queue_running)) {
        for (const r of data.queue_running) mapRow(r, 'running');
      }
      if (Array.isArray(data?.queue_pending)) {
        for (const r of data.queue_pending) mapRow(r, 'pending');
      }
      return out;
    } catch {
      return [];
    }
  }

  public async getQueueStatus(baseUrl: string): Promise<{ running: string[]; pending: string[] }> {
    const url = normalizeUrl(baseUrl);
    try {
      const res = await fetchWithTimeout(`${url}/queue`, {}, 3000);
      if (!res.ok) return { running: [], pending: [] };
      const data = await res.json() as any;
      const running = Array.isArray(data?.queue_running) ? data.queue_running.map((x: any) => String(x?.[1] || '')) : [];
      const pending = Array.isArray(data?.queue_pending) ? data.queue_pending.map((x: any) => String(x?.[1] || '')) : [];
      return { running, pending };
    } catch {
      return { running: [], pending: [] };
    }
  }

  public async submitPrompt(
    baseUrl: string,
    apiPrompt: Record<string, any>,
    clientId = 'strata-studio',
  ): Promise<{ promptId: string; number?: number; nodeErrors?: any }> {
    const url = normalizeUrl(baseUrl);
    const res = await fetchWithTimeout(
      `${url}/prompt`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: apiPrompt, client_id: clientId }),
      },
      12_000,
    );
    const data = await res.json().catch(() => ({})) as any;
    if (!res.ok || data?.error) {
      const detail = data?.error?.message || data?.error || `HTTP ${res.status}`;
      const nodeErr = data?.node_errors ? ` | ${JSON.stringify(data.node_errors).slice(0, 260)}` : '';
      throw new Error(`提交 ComfyUI 任务失败: ${detail}${nodeErr}`);
    }
    if (!data?.prompt_id) {
      throw new Error('ComfyUI 未返回 prompt_id');
    }
    return {
      promptId: String(data.prompt_id),
      number: typeof data.number === 'number' ? data.number : undefined,
      nodeErrors: data.node_errors,
    };
  }

  public async interrupt(baseUrl: string): Promise<boolean> {
    const url = normalizeUrl(baseUrl);
    try {
      const res = await fetchWithTimeout(`${url}/interrupt`, { method: 'POST' }, 4000);
      return res.ok;
    } catch {
      return false;
    }
  }

  public async deleteQueueItems(baseUrl: string, promptIds: string[]): Promise<boolean> {
    const ids = promptIds.filter(Boolean);
    if (ids.length === 0) return true;
    const url = normalizeUrl(baseUrl);
    try {
      const res = await fetchWithTimeout(
        `${url}/queue`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ delete: ids }),
        },
        4000,
      );
      return res.ok;
    } catch {
      return false;
    }
  }

  public async deleteHistoryItems(baseUrl: string, promptIds: string[]): Promise<boolean> {
    const cleanIds = Array.from(new Set(promptIds.map((id) => id.trim()).filter(Boolean)));
    if (cleanIds.length === 0) return false;
    const url = normalizeUrl(baseUrl);
    try {
      const res = await fetchWithTimeout(
        `${url}/history`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ delete: cleanIds }),
        },
        6000,
      );
      return res.ok;
    } catch {
      return false;
    }
  }

  public async deleteHistoryItem(baseUrl: string, promptId: string): Promise<boolean> {
    return this.deleteHistoryItems(baseUrl, [promptId]);
  }

  public async fetchImageBuffer(baseUrl: string, img: ComfyImageRef): Promise<{ buffer: Buffer; mimeType: string } | null> {
    const url = normalizeUrl(baseUrl);
    const qs = new URLSearchParams({
      filename: img.filename,
      subfolder: img.subfolder || '',
      type: img.type || 'output',
    });
    try {
      const res = await fetchWithTimeout(`${url}/view?${qs.toString()}`, {}, 15_000);
      if (!res.ok) return null;
      const mimeType = res.headers.get('content-type') || 'image/png';
      const buffer = Buffer.from(await res.arrayBuffer());
      return buffer.length > 0 ? { buffer, mimeType } : null;
    } catch {
      return null;
    }
  }
}
