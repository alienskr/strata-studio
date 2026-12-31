import fs from 'node:fs';
import path from 'node:path';
import type {
  LoraNodeInfo,
  LoraRow,
  LoraSlot,
  PromptNodeInfo,
  SecondPassInfo,
  SeedNodeInfo,
  WorkflowAnalysis,
} from './state.js';

export interface WorkspaceWorkflowFile {
  path: string;
  relPath: string;
  category: string;
  name: string;
  format: 'api' | 'ui' | 'unknown';
}

const SAMPLER_TYPES = new Set([
  'KSampler',
  'KSamplerAdvanced',
  'SamplerCustom',
  'SamplerCustomAdvanced',
]);

const CHAIN_LORA_TYPES = new Set(['LoraLoaderModelOnly', 'LoraLoader']);

function isLink(val: unknown): val is [string, number] {
  return Array.isArray(val) && val.length === 2 && (typeof val[0] === 'string' || typeof val[0] === 'number') && typeof val[1] === 'number';
}

export function roundWeight(w: number): number {
  const clamped = Math.max(-2, Math.min(2, Number.isFinite(w) ? w : 0));
  return Math.round(clamped * 20) / 20;
}

export function stripExt(p: string): string {
  return p.replace(/\\/g, '/').replace(/\.[^/.]+$/, '');
}

export function displayLoraName(id: string): string {
  const clean = id.replace(/\\/g, '/');
  const base = clean.includes('/') ? clean.slice(clean.lastIndexOf('/') + 1) : clean;
  return base.replace(/\.[^/.]+$/, '');
}

export function isApiWorkflow(data: any): boolean {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  if (Array.isArray(data.nodes) && Array.isArray(data.links)) return false;
  const vals = Object.values(data);
  if (vals.length === 0) return false;
  return vals.some((v: any) => v && typeof v === 'object' && typeof v.class_type === 'string' && v.inputs && typeof v.inputs === 'object');
}

export function scanWorkspaceWorkflows(workspaceDir: string): WorkspaceWorkflowFile[] {
  const results: WorkspaceWorkflowFile[] = [];
  const workflowRoot = path.join(workspaceDir, '工作流');
  for (const category of ['krea2', 'moss']) {
    const dir = path.join(workflowRoot, category);
    if (!fs.existsSync(dir)) continue;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.json')) continue;
      const fullPath = path.join(dir, entry.name);
      let format: 'api' | 'ui' | 'unknown' = 'unknown';
      try {
        const raw = JSON.parse(fs.readFileSync(fullPath, 'utf-8'));
        if (Array.isArray(raw?.nodes) && Array.isArray(raw?.links)) {
          format = 'ui';
        } else if (isApiWorkflow(raw)) {
          format = 'api';
        }
      } catch {
        format = 'unknown';
      }
      results.push({
        path: fullPath.replace(/\\/g, '/'),
        relPath: `${category} / ${entry.name}`,
        category,
        name: entry.name,
        format,
      });
    }
  }
  return results.sort((a, b) => {
    if (a.format !== b.format) return a.format === 'api' ? -1 : 1;
    return a.relPath.localeCompare(b.relPath, 'zh-CN');
  });
}

function findConsumers(api: Record<string, any>, sourceId: string, inputNames: string[]): Array<{ nodeId: string; inputKey: string }> {
  const out: Array<{ nodeId: string; inputKey: string }> = [];
  for (const [nid, node] of Object.entries(api)) {
    const inputs = node?.inputs;
    if (!inputs || typeof inputs !== 'object') continue;
    for (const key of inputNames) {
      const val = inputs[key];
      if (isLink(val) && String(val[0]) === String(sourceId)) {
        out.push({ nodeId: nid, inputKey: key });
      }
    }
  }
  return out;
}

function findPrimarySamplers(api: Record<string, any>): string[] {
  const ids: string[] = [];
  for (const [nid, node] of Object.entries(api)) {
    const ct = String(node?.class_type || '');
    if (SAMPLER_TYPES.has(ct) || ct.toLowerCase().includes('sampler')) {
      if (node?.inputs?.model || node?.inputs?.guider || node?.inputs?.positive) {
        ids.push(nid);
      }
    }
  }
  return ids;
}

function walkUpstreamNodes(api: Record<string, any>, startIds: string[]): string[] {
  const visited = new Set<string>();
  const order: string[] = [];
  const queue = [...startIds];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (visited.has(cur)) continue;
    visited.add(cur);
    order.push(cur);
    const node = api[cur];
    if (!node?.inputs || typeof node.inputs !== 'object') continue;
    for (const val of Object.values(node.inputs)) {
      if (isLink(val)) {
        const upId = String(val[0]);
        if (api[upId] && !visited.has(upId)) {
          queue.push(upId);
        }
      }
    }
  }
  return order;
}

function walkModelUpstream(api: Record<string, any>, startIds: string[]): string[] {
  const visited = new Set<string>();
  const order: string[] = [];
  const queue = [...startIds];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (visited.has(cur)) continue;
    visited.add(cur);
    order.push(cur);
    const inputs = api[cur]?.inputs;
    if (!inputs || typeof inputs !== 'object') continue;
    for (const key of ['model', 'guider', 'basic_guider', 'pipe', 'model_pipe']) {
      const val = inputs[key];
      if (isLink(val)) {
        const upId = String(val[0]);
        if (api[upId] && !visited.has(upId)) {
          queue.push(upId);
        }
      }
    }
  }
  return order;
}

function parseLoraManagerRows(node: any): LoraRow[] {
  const rawList = node?.inputs?.loras?.__value__;
  if (Array.isArray(rawList)) {
    return rawList
      .filter((item) => item && typeof item.name === 'string' && item.name.trim())
      .map((item) => ({
        id: String(item.name).replace(/\\/g, '/'),
        w: roundWeight(Number(item.strength ?? 0)),
        on: Boolean(item.active),
      }));
  }
  const text = String(node?.inputs?.text || '');
  const rows: LoraRow[] = [];
  const re = /<lora:([^:>]+):(-?\d+(?:\.\d+)?)(?::[^>]+)?>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    rows.push({ id: m[1].replace(/\\/g, '/'), w: roundWeight(Number(m[2])), on: true });
  }
  return rows;
}

function parsePowerLoraRows(node: any): LoraRow[] {
  const inputs = node?.inputs || {};
  const entries = Object.keys(inputs)
    .filter((k) => /^lora_\d+$/.test(k))
    .sort((a, b) => Number(a.split('_')[1]) - Number(b.split('_')[1]));
  const rows: LoraRow[] = [];
  for (const key of entries) {
    const v = inputs[key];
    if (v && typeof v === 'object' && typeof v.lora === 'string' && v.lora.trim() && v.lora !== 'None') {
      rows.push({
        id: v.lora.replace(/\\/g, '/'),
        w: roundWeight(Number(v.strength ?? 1)),
        on: Boolean(v.on),
      });
    }
  }
  return rows;
}

function detectSeedNode(api: Record<string, any>, samplerIds: string[]): { info: SeedNodeInfo | null; seed: number } {
  // Check for Seed (rgthree) or RandomNoise upstream of samplers
  const upstreamIds = walkUpstreamNodes(api, samplerIds);
  for (const nid of upstreamIds) {
    const ct = api[nid]?.class_type;
    if (ct === 'Seed (rgthree)') {
      const val = Number(api[nid]?.inputs?.seed ?? -1);
      return { info: { nodeId: nid, inputKey: 'seed' }, seed: Number.isFinite(val) ? Math.floor(val) : -1 };
    }
    if (ct === 'RandomNoise') {
      const val = Number(api[nid]?.inputs?.noise_seed ?? -1);
      return { info: { nodeId: nid, inputKey: 'noise_seed' }, seed: Number.isFinite(val) ? Math.floor(val) : -1 };
    }
  }

  for (const sid of samplerIds) {
    const inp = api[sid]?.inputs || {};
    if (typeof inp.noise_seed === 'number') {
      return { info: { nodeId: sid, inputKey: 'noise_seed', linkedSamplerIds: [sid] }, seed: Math.floor(inp.noise_seed) };
    }
    if (typeof inp.seed === 'number') {
      return { info: { nodeId: sid, inputKey: 'seed', linkedSamplerIds: [sid] }, seed: Math.floor(inp.seed) };
    }
    if (isLink(inp.noise_seed)) {
      const target = String(inp.noise_seed[0]);
      if (api[target]?.inputs && typeof api[target].inputs.seed === 'number') {
        return { info: { nodeId: target, inputKey: 'seed' }, seed: Math.floor(api[target].inputs.seed) };
      }
      if (api[target]?.inputs && typeof api[target].inputs.noise_seed === 'number') {
        return { info: { nodeId: target, inputKey: 'noise_seed' }, seed: Math.floor(api[target].inputs.noise_seed) };
      }
    }
  }
  return { info: null, seed: -1 };
}

function detectPromptNode(api: Record<string, any>, samplerIds: string[]): { info: PromptNodeInfo | null; prompt: string } {
  const positiveStarts: string[] = [];
  for (const sid of samplerIds) {
    const pos = api[sid]?.inputs?.positive;
    if (isLink(pos)) positiveStarts.push(String(pos[0]));
  }
  const upstream = walkUpstreamNodes(api, positiveStarts.length > 0 ? positiveStarts : samplerIds);
  for (const nid of upstream) {
    const ct = String(api[nid]?.class_type || '');
    const inp = api[nid]?.inputs || {};
    if (ct === 'WeiLinPromptUIWithoutLora' && typeof inp.positive === 'string') {
      return { info: { nodeId: nid, inputKey: 'positive', classType: ct }, prompt: inp.positive };
    }
    if (ct === 'Prompt (LoraManager)' && typeof inp.text === 'string') {
      return { info: { nodeId: nid, inputKey: 'text', classType: ct }, prompt: inp.text };
    }
    if (ct === 'CLIPTextEncode' && typeof inp.text === 'string') {
      return { info: { nodeId: nid, inputKey: 'text', classType: ct }, prompt: inp.text };
    }
    if ((ct === 'PrimitiveStringMultiline' || ct === 'PrimitiveString') && typeof inp.value === 'string') {
      return { info: { nodeId: nid, inputKey: 'value', classType: ct }, prompt: inp.value };
    }
    if (ct === 'CR Prompt Text' && typeof inp.prompt === 'string') {
      return { info: { nodeId: nid, inputKey: 'prompt', classType: ct }, prompt: inp.prompt };
    }
  }
  return { info: null, prompt: '' };
}

function detectNegativePromptNode(
  api: Record<string, any>,
  samplerIds: string[],
  positiveNodeId?: string | null,
): { info: PromptNodeInfo | null; negativePrompt: string } {
  const negativeStarts: string[] = [];
  for (const sid of samplerIds) {
    const neg = api[sid]?.inputs?.negative;
    if (isLink(neg)) negativeStarts.push(String(neg[0]));
  }
  if (negativeStarts.length === 0) {
    return { info: null, negativePrompt: '' };
  }

  // BFS strictly without traversing through ConditioningZeroOut
  const visited = new Set<string>();
  const queue = [...negativeStarts];
  while (queue.length > 0) {
    const nid = queue.shift()!;
    if (visited.has(nid)) continue;
    visited.add(nid);
    const node = api[nid];
    if (!node) continue;
    const ct = String(node.class_type || '');
    if (ct === 'ConditioningZeroOut') continue;
    const inp = node.inputs || {};

    if (positiveNodeId && nid === positiveNodeId) {
      if (ct === 'WeiLinPromptUIWithoutLora' && typeof inp.negative === 'string') {
        return { info: { nodeId: nid, inputKey: 'negative', classType: ct }, negativePrompt: inp.negative };
      }
      continue;
    }

    if (ct === 'WeiLinPromptUIWithoutLora' && typeof inp.negative === 'string') {
      return { info: { nodeId: nid, inputKey: 'negative', classType: ct }, negativePrompt: inp.negative };
    }
    if (ct === 'CLIPTextEncode' && typeof inp.text === 'string') {
      return { info: { nodeId: nid, inputKey: 'text', classType: ct }, negativePrompt: inp.text };
    }
    if (ct === 'Prompt (LoraManager)' && typeof inp.text === 'string') {
      return { info: { nodeId: nid, inputKey: 'text', classType: ct }, negativePrompt: inp.text };
    }
    if ((ct === 'PrimitiveStringMultiline' || ct === 'PrimitiveString') && typeof inp.value === 'string') {
      return { info: { nodeId: nid, inputKey: 'value', classType: ct }, negativePrompt: inp.value };
    }
    if (ct === 'CR Prompt Text' && typeof inp.prompt === 'string') {
      return { info: { nodeId: nid, inputKey: 'prompt', classType: ct }, negativePrompt: inp.prompt };
    }

    for (const val of Object.values(inp)) {
      if (isLink(val)) {
        const upId = String(val[0]);
        if (api[upId] && !visited.has(upId)) {
          queue.push(upId);
        }
      }
    }
  }
  return { info: null, negativePrompt: '' };
}

export function detectSecondPass(api: Record<string, any>, samplerIds?: string[]): SecondPassInfo {
  const sIds = samplerIds && samplerIds.length > 0 ? samplerIds : findPrimarySamplers(api);
  if (sIds.length < 2) {
    return { hasSecondPass: false, primarySamplerIds: [...sIds], secondPassSamplerIds: [], summary: '' };
  }
  const sSet = new Set(sIds);
  const primarySamplerIds: string[] = [];
  const secondPassSamplerIds: string[] = [];

  for (const sid of sIds) {
    const upstream = new Set(walkUpstreamNodes(api, [sid]));
    upstream.delete(sid);
    let dependsOnAnotherSampler = false;
    for (const up of upstream) {
      if (sSet.has(up)) {
        dependsOnAnotherSampler = true;
        break;
      }
    }
    if (dependsOnAnotherSampler) secondPassSamplerIds.push(sid);
    else primarySamplerIds.push(sid);
  }

  if (secondPassSamplerIds.length === 0) {
    return { hasSecondPass: false, primarySamplerIds: [...sIds], secondPassSamplerIds: [], summary: '' };
  }
  const labels = secondPassSamplerIds.map((id) => {
    const t = api[id]?._meta?.title || api[id]?.class_type || '采样器';
    return `#${id} (${t})`;
  });
  return {
    hasSecondPass: true,
    primarySamplerIds,
    secondPassSamplerIds,
    summary: `跳过二采 ${labels.join('、')} 及放大/保存分支`,
  };
}

export function pruneSecondPass(
  api: Record<string, any>,
  secondPassInfo: SecondPassInfo,
): { pruned: boolean; removedCount: number } {
  if (!secondPassInfo.hasSecondPass || secondPassInfo.secondPassSamplerIds.length === 0) {
    return { pruned: false, removedCount: 0 };
  }
  const beforeCount = Object.keys(api).length;

  // Capture a fallback VAE link before deleting any nodes
  let vaeRef: [string, number] | null = null;
  for (const [nid, node] of Object.entries(api)) {
    const ct = String(node?.class_type || '');
    if (/^vaedecode(tiled)?$/i.test(ct) && isLink(node?.inputs?.vae)) {
      vaeRef = [String(node.inputs.vae[0]), node.inputs.vae[1]];
      break;
    }
    if (/^vaeloader$/i.test(ct)) {
      vaeRef = [nid, 0];
    }
  }

  // Build downstream consumer adjacency
  const consumers = new Map<string, string[]>();
  for (const [nid, node] of Object.entries(api)) {
    const inputs = node?.inputs;
    if (!inputs || typeof inputs !== 'object') continue;
    for (const val of Object.values(inputs)) {
      if (isLink(val)) {
        const srcId = String(val[0]);
        const list = consumers.get(srcId) || [];
        list.push(nid);
        consumers.set(srcId, list);
      }
    }
  }

  // Forward prune: remove second-pass samplers and everything downstream
  const dropSet = new Set<string>();
  const q = [...secondPassInfo.secondPassSamplerIds];
  while (q.length > 0) {
    const cur = q.shift()!;
    if (dropSet.has(cur) || !api[cur]) continue;
    dropSet.add(cur);
    for (const nxt of consumers.get(cur) || []) {
      if (!dropSet.has(nxt)) q.push(nxt);
    }
  }
  for (const id of dropSet) delete api[id];

  // Ensure a first-pass image output exists
  const primarySet = new Set(secondPassInfo.primarySamplerIds);
  const isImageOutput = (ct: string) => /(save|preview).*image|imagesave|saveanimated/i.test(ct);
  const hasPrimaryOutput = Object.entries(api).some(([nid, node]) => {
    if (!isImageOutput(String(node?.class_type || ''))) return false;
    const up = walkUpstreamNodes(api, [nid]);
    return up.some((u) => primarySet.has(u));
  });

  if (!hasPrimaryOutput && secondPassInfo.primarySamplerIds.length > 0) {
    const decHit = Object.entries(api).find(([nid, node]) => {
      if (!/^vaedecode(tiled)?$/i.test(String(node?.class_type || ''))) return false;
      const up = walkUpstreamNodes(api, [nid]);
      return up.some((u) => primarySet.has(u));
    });
    if (decHit) {
      api['strata_firstpass_preview'] = {
        class_type: 'PreviewImage',
        inputs: { images: [decHit[0], 0] },
        _meta: { title: 'STRATA 一采预览' },
      };
    } else if (vaeRef && api[vaeRef[0]]) {
      api['strata_firstpass_decode'] = {
        class_type: 'VAEDecode',
        inputs: { samples: [secondPassInfo.primarySamplerIds[0], 0], vae: vaeRef },
        _meta: { title: 'STRATA 一采解码' },
      };
      api['strata_firstpass_preview'] = {
        class_type: 'PreviewImage',
        inputs: { images: ['strata_firstpass_decode', 0] },
        _meta: { title: 'STRATA 一采预览' },
      };
    }
  }

  // Backward orphan prune: drop nodes no longer reachable from any surviving output
  const survivingOutputs = Object.entries(api)
    .filter(([, node]) => /(save|preview).*image|imagesave|saveanimated|previewany/i.test(String(node?.class_type || '')))
    .map(([nid]) => nid);
  if (survivingOutputs.length > 0) {
    const keepSet = new Set(walkUpstreamNodes(api, survivingOutputs));
    for (const nid of Object.keys(api)) {
      if (!keepSet.has(nid)) delete api[nid];
    }
  }

  for (const pid of secondPassInfo.primarySamplerIds) {
    if (api[pid] && typeof api[pid] === 'object') {
      api[pid]._meta = { ...(api[pid]._meta || {}), strata_skipped_second_pass: true };
    }
  }

  return { pruned: true, removedCount: Math.max(0, beforeCount - Object.keys(api).length) };
}

function shortenSlotTitle(rawTitle: string, classType: string): string {
  const cleaned = String(rawTitle || '').trim();
  if (cleaned) {
    if (cleaned === 'Lora Loader (LoraManager)') return 'LoraManager';
    if (cleaned === 'Power Lora Loader (rgthree)') return 'PowerLora';
    return cleaned.slice(0, 20);
  }
  if (classType === 'HanaLoRAManager') return 'HanaLoRAManager';
  if (classType === 'Lora Loader (LoraManager)') return 'LoraManager';
  if (classType === 'Power Lora Loader (rgthree)') return 'PowerLora';
  return classType;
}

function slotAnchorId(slot: LoraSlot): string | null {
  return slot.nodeId || slot.chainNodeIds?.[0] || null;
}

export function analyzeWorkflow(api: Record<string, any>): WorkflowAnalysis {
  const samplerIds = findPrimarySamplers(api);
  const secondPassInfo = detectSecondPass(api, samplerIds);
  const modelPathIds = walkModelUpstream(api, samplerIds);

  // Discover ALL LoRA manager nodes and contiguous LoraLoader chains on active model path
  // Traverse reversed (upstream -> downstream) so earlier nodes appear first
  const upstreamFirstIds = [...modelPathIds].reverse();
  const visitedChainNodes = new Set<string>();
  const loraSlots: LoraSlot[] = [];

  for (const nid of upstreamFirstIds) {
    const node = api[nid];
    if (!node) continue;
    const ct = String(node.class_type || '');
    const customTitle = String(node._meta?.title || '').trim();

    if (ct === 'HanaLoRAManager') {
      let rows: LoraRow[] = [];
      let presetName: string | undefined;
      try {
        const stack = JSON.parse(String(node?.inputs?.stack || '{}'));
        if (typeof stack.n === 'string' && stack.n.trim()) presetName = stack.n.trim();
        if (Array.isArray(stack.rows)) {
          rows = stack.rows
            .filter((r: any) => r && typeof r.id === 'string' && r.id.trim())
            .map((r: any) => ({
              id: String(r.id).replace(/\\/g, '/'),
              w: roundWeight(Number(r.w ?? 0)),
              on: Boolean(r.on),
            }));
        }
      } catch {
        rows = [];
      }
      const shortTitle = shortenSlotTitle(customTitle, ct);
      loraSlots.push({
        slotId: `node:${nid}`,
        strategy: 'hana-strata',
        title: shortTitle,
        label: `#${nid} ${shortTitle}`,
        nodeId: nid,
        rows,
        presetName: presetName || `#${nid} ${shortTitle}`,
      });
      continue;
    }

    if (ct === 'Lora Loader (LoraManager)') {
      const shortTitle = shortenSlotTitle(customTitle, ct);
      loraSlots.push({
        slotId: `node:${nid}`,
        strategy: 'lora-manager',
        title: shortTitle,
        label: `#${nid} ${shortTitle}`,
        nodeId: nid,
        rows: parseLoraManagerRows(node),
        presetName: customTitle ? `#${nid} ${shortTitle}` : `LoraManager #${nid}`,
      });
      continue;
    }

    if (ct === 'Power Lora Loader (rgthree)') {
      const shortTitle = shortenSlotTitle(customTitle, ct);
      loraSlots.push({
        slotId: `node:${nid}`,
        strategy: 'rgthree-power',
        title: shortTitle,
        label: `#${nid} ${shortTitle}`,
        nodeId: nid,
        rows: parsePowerLoraRows(node),
        presetName: customTitle ? `#${nid} ${shortTitle}` : `PowerLora #${nid}`,
      });
      continue;
    }

    if (CHAIN_LORA_TYPES.has(ct) && !visitedChainNodes.has(nid)) {
      // Walk up to the true head of this contiguous chain
      let head = nid;
      const upSeen = new Set<string>([head]);
      while (true) {
        const mRef = api[head]?.inputs?.model;
        if (!isLink(mRef)) break;
        const upId = String(mRef[0]);
        if (upSeen.has(upId) || !CHAIN_LORA_TYPES.has(String(api[upId]?.class_type || ''))) break;
        upSeen.add(upId);
        head = upId;
      }
      // Walk downstream from head to collect full contiguous chain in execution order
      const chainIds: string[] = [head];
      visitedChainNodes.add(head);
      let tail = head;
      while (true) {
        const nexts = findConsumers(api, tail, ['model']).filter(
          (c) =>
            !visitedChainNodes.has(c.nodeId) &&
            CHAIN_LORA_TYPES.has(String(api[c.nodeId]?.class_type || '')) &&
            modelPathIds.includes(c.nodeId),
        );
        if (nexts.length !== 1) break;
        tail = nexts[0].nodeId;
        visitedChainNodes.add(tail);
        chainIds.push(tail);
      }
      const headModel = api[head]?.inputs?.model;
      const headClip = api[head]?.inputs?.clip;
      const sampleName = String(api[head]?.inputs?.lora_name || '');
      const useBackslash = sampleName.includes('\\');
      const downstreamModelConsumers = findConsumers(api, tail, ['model']);
      const downstreamClipConsumers = findConsumers(api, tail, ['clip']);
      const rows = chainIds.map((cid) => ({
        id: String(api[cid]?.inputs?.lora_name || '').replace(/\\/g, '/'),
        w: roundWeight(Number(api[cid]?.inputs?.strength_model ?? 0)),
        on: true,
      }));
      // Round-trip fold: if this chain was generated by STRATA's native manager bypass,
      // merge it back into its parent manager slot so re-capturing never creates a phantom slot.
      const bypassParentId = String(api[head]?. _meta?.strata_native_bypass_for || '');
      const allBypassForSame =
        Boolean(bypassParentId) &&
        chainIds.every((cid) => String(api[cid]?._meta?.strata_native_bypass_for || '') === bypassParentId);
      const parentSlot = allBypassForSame
        ? loraSlots.find((s) => s.nodeId === bypassParentId)
        : undefined;
      if (parentSlot) {
        if (parentSlot.rows.length === 0) parentSlot.rows = rows;
        parentSlot.bypassChainNodeIds = [...(parentSlot.bypassChainNodeIds || []), ...chainIds];
        continue;
      }
      const title = `LoRA Chain (${chainIds.length})`;
      loraSlots.push({
        slotId: `chain:${head}`,
        strategy: 'lora-chain',
        title,
        label: `LoRA Chain (${chainIds.length} 节点)`,
        chainNodeIds: chainIds,
        upstreamModelRef: isLink(headModel) ? [String(headModel[0]), headModel[1]] : undefined,
        upstreamClipRef: isLink(headClip) ? [String(headClip[0]), headClip[1]] : null,
        downstreamModelConsumers,
        downstreamClipConsumers,
        useBackslash,
        rows,
        presetName: '工作流 LoRA 链',
      });
    }
  }

  let canMergeSlots = false;
  if (loraSlots.length >= 2) {
    canMergeSlots = true;
    for (let i = 0; i < loraSlots.length - 1; i++) {
      const aId = slotAnchorId(loraSlots[i]);
      const bTailId = loraSlots[i + 1].nodeId || loraSlots[i + 1].chainNodeIds?.[loraSlots[i + 1].chainNodeIds!.length - 1] || null;
      if (!aId || !bTailId) {
        canMergeSlots = false;
        break;
      }
      const upSet = new Set(walkModelUpstream(api, [bTailId]));
      if (!upSet.has(aId)) {
        canMergeSlots = false;
        break;
      }
    }
  }

  let loraNodeInfo: LoraNodeInfo = { strategy: 'none', label: '无 LoRA 节点' };
  let rows: LoraRow[] = [];
  let presetName = '当前工作流';

  if (loraSlots.length === 1) {
    const s = loraSlots[0];
    if (s.strategy === 'hana-strata' && s.nodeId) {
      loraNodeInfo = {
        strategy: 'hana-strata',
        nodeId: s.nodeId,
        bypassChainNodeIds: s.bypassChainNodeIds,
        label: `HanaLoRAManager [#${s.nodeId}]`,
      };
    } else if (s.strategy === 'lora-manager' && s.nodeId) {
      loraNodeInfo = {
        strategy: 'lora-manager',
        nodeId: s.nodeId,
        bypassChainNodeIds: s.bypassChainNodeIds,
        label: `LoraManager [#${s.nodeId}]`,
      };
    } else if (s.strategy === 'rgthree-power' && s.nodeId) {
      loraNodeInfo = {
        strategy: 'rgthree-power',
        nodeId: s.nodeId,
        bypassChainNodeIds: s.bypassChainNodeIds,
        label: `Power Lora Loader [#${s.nodeId}]`,
      };
    } else if (s.strategy === 'lora-chain') {
      loraNodeInfo = {
        strategy: 'lora-chain',
        chainNodeIds: s.chainNodeIds,
        upstreamModelRef: s.upstreamModelRef,
        upstreamClipRef: s.upstreamClipRef,
        downstreamModelConsumers: s.downstreamModelConsumers,
        downstreamClipConsumers: s.downstreamClipConsumers,
        useBackslash: s.useBackslash,
        label: s.label,
      };
    }
    rows = s.rows;
    presetName = s.presetName || '当前工作流';
  } else if (loraSlots.length >= 2) {
    const last = loraSlots[loraSlots.length - 1];
    const chainLabel = loraSlots.map((s) => (s.nodeId ? `#${s.nodeId}` : s.title)).join(' → ');
    loraNodeInfo = {
      strategy: last.strategy,
      nodeId: last.nodeId,
      chainNodeIds: last.chainNodeIds,
      upstreamModelRef: last.upstreamModelRef,
      upstreamClipRef: last.upstreamClipRef,
      downstreamModelConsumers: last.downstreamModelConsumers,
      downstreamClipConsumers: last.downstreamClipConsumers,
      useBackslash: last.useBackslash,
      label: `${loraSlots.length} 个 LoRA 节点（${chainLabel}）`,
    };
    rows = loraSlots.flatMap((s) => s.rows);
    presetName = last.presetName || '当前工作流';
  } else {
    // Injectable fallback: locate primary samplers sharing the same direct `model` link
    let pickedRef: [string, number] | null = null;
    const consumers: Array<{ nodeId: string; inputKey: string }> = [];
    for (const sid of samplerIds) {
      const mRef = api[sid]?.inputs?.model;
      if (!isLink(mRef)) continue;
      const candRef: [string, number] = [String(mRef[0]), mRef[1]];
      if (!pickedRef) {
        pickedRef = candRef;
        consumers.push({ nodeId: sid, inputKey: 'model' });
      } else if (candRef[0] === pickedRef[0] && candRef[1] === pickedRef[1]) {
        consumers.push({ nodeId: sid, inputKey: 'model' });
      }
    }
    if (pickedRef && consumers.length > 0) {
      const targetLabel = consumers.length > 1
        ? `#${consumers[0].nodeId} 等 ${consumers.length} 处`
        : `#${consumers[0].nodeId}`;
      loraNodeInfo = {
        strategy: 'injectable-model',
        upstreamModelRef: pickedRef,
        downstreamModelConsumers: consumers,
        useBackslash: inferGraphUseBackslash(api),
        label: `可注入模型链 → ${targetLabel}`,
      };
    }
  }

  const seedResult = detectSeedNode(api, samplerIds);
  const promptResult = detectPromptNode(api, samplerIds);
  const negativeResult = detectNegativePromptNode(api, samplerIds, promptResult.info?.nodeId || null);

  return {
    loraNodeInfo,
    loraSlots: loraSlots.length > 0 ? loraSlots : undefined,
    canMergeSlots,
    seedNodeInfo: seedResult.info,
    promptNodeInfo: promptResult.info,
    negativePromptNodeInfo: negativeResult.info,
    samplerIds,
    secondPassInfo,
    rows,
    presetName,
    seed: seedResult.seed,
    prompt: promptResult.prompt,
    negativePrompt: negativeResult.negativePrompt,
  };
}

function inferGraphUseBackslash(api: Record<string, any>): boolean {
  const keys = ['lora_name', 'unet_name', 'ckpt_name', 'vae_name', 'clip_name'];
  let sawForward = false;
  for (const node of Object.values(api)) {
    const inp = node?.inputs;
    if (!inp || typeof inp !== 'object') continue;
    for (const k of keys) {
      const v = inp[k];
      if (typeof v !== 'string') continue;
      if (v.includes('\\')) return true;
      if (v.includes('/')) sawForward = true;
    }
  }
  if (sawForward) return false;
  return process.platform === 'win32';
}

export function matchAvailableLora(id: string, availableLoras?: string[]): string | null {
  if (!availableLoras || availableLoras.length === 0) return null;
  const norm = id.replace(/\\/g, '/');
  const normLow = norm.toLowerCase();
  const stemLow = stripExt(norm).toLowerCase();
  const baseLow = displayLoraName(norm).toLowerCase();

  let exactHit: string | null = null;
  let stemHit: string | null = null;
  let baseHit: string | null = null;

  for (const raw of availableLoras) {
    const cand = raw.replace(/\\/g, '/');
    const candLow = cand.toLowerCase();
    if (candLow === normLow) {
      exactHit = cand;
      break;
    }
    if (!stemHit && stripExt(cand).toLowerCase() === stemLow) stemHit = cand;
    if (!baseHit && displayLoraName(cand).toLowerCase() === baseLow) baseHit = cand;
  }
  return exactHit || stemHit || baseHit || null;
}

export function findMissingLoras(rows: LoraRow[], availableLoras?: string[]): string[] {
  if (!availableLoras || availableLoras.length === 0) return [];
  const missing: string[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    if (!r || !r.on || r.w === 0 || !r.id || !r.id.trim()) continue;
    if (!matchAvailableLora(r.id, availableLoras)) {
      const label = displayLoraName(r.id) || r.id;
      if (!seen.has(label)) {
        seen.add(label);
        missing.push(label);
      }
    }
  }
  return missing;
}

function resolveLoraPath(id: string, availableLoras?: string[], useBackslash?: boolean): string {
  const norm = id.replace(/\\/g, '/');
  const matched = matchAvailableLora(norm, availableLoras);
  if (matched) return useBackslash ? matched.replace(/\//g, '\\') : matched;
  return useBackslash ? norm.replace(/\//g, '\\') : norm;
}

export function generateSeed(): number {
  // 15-digit positive integer safe in IEEE 754 JS numbers
  return Math.floor(100000000000 + Math.random() * 899999999999);
}

function sanitizeLoraRows(rows?: LoraRow[]): LoraRow[] {
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((r) => r && typeof r.id === 'string' && r.id.trim())
    .map((r) => ({ id: r.id.replace(/\\/g, '/'), w: roundWeight(r.w), on: Boolean(r.on) }));
}

export function resolveEffectiveMultiSlotRows(
  analysis: WorkflowAnalysis | null | undefined,
  opts: {
    rows?: LoraRow[];
    loraMode?: 'merged' | 'slot';
    activeLoraSlotId?: string | null;
    slotRows?: Record<string, LoraRow[]>;
  },
): LoraRow[] {
  const slots = analysis?.loraSlots || [];
  if (slots.length < 2 || opts.loraMode === 'merged') {
    return sanitizeLoraRows(opts.rows);
  }
  const activeId = opts.activeLoraSlotId || null;
  const out: LoraRow[] = [];
  for (const s of slots) {
    if (activeId && activeId === s.slotId && Array.isArray(opts.rows)) {
      out.push(...sanitizeLoraRows(opts.rows));
    } else if (opts.slotRows && Array.isArray(opts.slotRows[s.slotId])) {
      out.push(...sanitizeLoraRows(opts.slotRows[s.slotId]));
    } else {
      out.push(...sanitizeLoraRows(s.rows));
    }
  }
  return out;
}

function findOutputConsumers(
  api: Record<string, any>,
  sourceId: string,
): {
  modelConsumers: Array<{ nodeId: string; inputKey: string }>;
  clipConsumers: Array<{ nodeId: string; inputKey: string }>;
} {
  const modelConsumers: Array<{ nodeId: string; inputKey: string }> = [];
  const clipConsumers: Array<{ nodeId: string; inputKey: string }> = [];
  for (const [nid, node] of Object.entries(api)) {
    const inputs = node?.inputs;
    if (!inputs || typeof inputs !== 'object') continue;
    for (const [key, val] of Object.entries(inputs)) {
      if (!isLink(val) || String(val[0]) !== String(sourceId)) continue;
      if (val[1] === 0) modelConsumers.push({ nodeId: nid, inputKey: key });
      else if (val[1] === 1) clipConsumers.push({ nodeId: nid, inputKey: key });
    }
  }
  return { modelConsumers, clipConsumers };
}

function clearManagerNode(
  api: Record<string, any>,
  strategy: 'hana-strata' | 'lora-manager' | 'rgthree-power',
  nodeId: string,
): void {
  const nodeInputs = api[nodeId]?.inputs;
  if (!nodeInputs || typeof nodeInputs !== 'object') return;
  if (strategy === 'hana-strata') {
    nodeInputs.stack = JSON.stringify({ n: 'STRATA (Native)', rows: [] });
  } else if (strategy === 'lora-manager') {
    nodeInputs.loras = { __value__: [] };
    nodeInputs.text = '';
  } else if (strategy === 'rgthree-power') {
    for (const k of Object.keys(nodeInputs)) {
      if (/^lora_\d+$/.test(k)) delete nodeInputs[k];
    }
  }
}

function spliceNativeLoraChain(
  api: Record<string, any>,
  opts: {
    startModelRef: [string, number];
    startClipRef: [string, number] | null;
    modelConsumers: Array<{ nodeId: string; inputKey: string }>;
    clipConsumers: Array<{ nodeId: string; inputKey: string }>;
    activeRows: LoraRow[];
    availableLoras?: string[];
    useBackslash: boolean;
    bypassForNodeId?: string;
  },
): void {
  let curModelRef: [string, number] = [opts.startModelRef[0], opts.startModelRef[1]];
  let curClipRef: [string, number] | null = opts.startClipRef
    ? [opts.startClipRef[0], opts.startClipRef[1]]
    : null;
  const useClip = Boolean(curClipRef && opts.clipConsumers.length > 0);

  opts.activeRows.forEach((r, idx) => {
    let nid = `strata_lora_${idx + 1}`;
    let suffix = 1;
    while (api[nid]) {
      nid = `strata_lora_${idx + 1}_${suffix++}`;
    }
    const loraFile = resolveLoraPath(r.id, opts.availableLoras, opts.useBackslash);
    const meta: Record<string, any> = { title: `STRATA LoRA ${idx + 1}` };
    if (opts.bypassForNodeId) meta.strata_native_bypass_for = opts.bypassForNodeId;
    if (useClip && curClipRef) {
      api[nid] = {
        class_type: 'LoraLoader',
        inputs: {
          lora_name: loraFile,
          strength_model: r.w,
          strength_clip: r.w,
          model: curModelRef,
          clip: curClipRef,
        },
        _meta: meta,
      };
      curModelRef = [nid, 0];
      curClipRef = [nid, 1];
    } else {
      api[nid] = {
        class_type: 'LoraLoaderModelOnly',
        inputs: {
          lora_name: loraFile,
          strength_model: r.w,
          model: curModelRef,
        },
        _meta: meta,
      };
      curModelRef = [nid, 0];
    }
  });

  for (const c of opts.modelConsumers) {
    if (api[c.nodeId]?.inputs) {
      api[c.nodeId].inputs[c.inputKey] = curModelRef;
    }
  }
  if (useClip && curClipRef) {
    for (const c of opts.clipConsumers) {
      if (api[c.nodeId]?.inputs) {
        api[c.nodeId].inputs[c.inputKey] = curClipRef;
      }
    }
  }
}

function injectSingleLoraTarget(
  api: Record<string, any>,
  target: LoraNodeInfo,
  cleanRows: LoraRow[],
  _presetName: string,
  availableLoras?: string[],
  loraUseBackslash?: boolean,
): void {
  const effectiveUseBackslash =
    loraUseBackslash !== undefined
      ? loraUseBackslash
      : (target.useBackslash !== undefined ? target.useBackslash : inferGraphUseBackslash(api));
  const activeRows = cleanRows.filter((r) => r.on && r.w !== 0);

  if (
    (target.strategy === 'hana-strata' ||
      target.strategy === 'lora-manager' ||
      target.strategy === 'rgthree-power') &&
    target.nodeId &&
    api[target.nodeId]
  ) {
    // Round-trip safety: strip any prior STRATA bypass chain belonging to this manager
    if (target.bypassChainNodeIds && target.bypassChainNodeIds.length > 0) {
      const oldSet = new Set(target.bypassChainNodeIds);
      const tailId = target.bypassChainNodeIds[target.bypassChainNodeIds.length - 1];
      const tailOut = findOutputConsumers(api, tailId);
      for (const c of tailOut.modelConsumers) {
        if (!oldSet.has(c.nodeId) && api[c.nodeId]?.inputs) {
          api[c.nodeId].inputs[c.inputKey] = [target.nodeId, 0];
        }
      }
      for (const c of tailOut.clipConsumers) {
        if (!oldSet.has(c.nodeId) && api[c.nodeId]?.inputs) {
          api[c.nodeId].inputs[c.inputKey] = [target.nodeId, 1];
        }
      }
      for (const oldId of target.bypassChainNodeIds) {
        delete api[oldId];
      }
    }

    // Clear the third-party manager into a harmless passthrough (keeps aux outputs intact)
    clearManagerNode(api, target.strategy, target.nodeId);
    const { modelConsumers, clipConsumers } = findOutputConsumers(api, target.nodeId);
    const hasClipInput = isLink(api[target.nodeId]?.inputs?.clip);
    if (activeRows.length > 0 && modelConsumers.length > 0) {
      spliceNativeLoraChain(api, {
        startModelRef: [target.nodeId, 0],
        startClipRef: hasClipInput ? [target.nodeId, 1] : null,
        modelConsumers,
        clipConsumers,
        activeRows,
        availableLoras,
        useBackslash: effectiveUseBackslash,
        bypassForNodeId: target.nodeId,
      });
    }
  } else if (
    (target.strategy === 'lora-chain' || target.strategy === 'injectable-model') &&
    target.upstreamModelRef &&
    target.downstreamModelConsumers &&
    target.downstreamModelConsumers.length > 0
  ) {
    // Re-read upstream ref from first chain node if still present (handles upstream chain bypass)
    let curModelRef: [string, number] = [target.upstreamModelRef[0], target.upstreamModelRef[1]];
    let curClipRef: [string, number] | null = target.upstreamClipRef ? [target.upstreamClipRef[0], target.upstreamClipRef[1]] : null;
    if (target.chainNodeIds && target.chainNodeIds.length > 0 && api[target.chainNodeIds[0]]?.inputs) {
      const hm = api[target.chainNodeIds[0]].inputs.model;
      const hc = api[target.chainNodeIds[0]].inputs.clip;
      if (isLink(hm)) curModelRef = [String(hm[0]), hm[1]];
      if (isLink(hc)) curClipRef = [String(hc[0]), hc[1]];
    }
    for (const oldId of target.chainNodeIds || []) {
      delete api[oldId];
    }
    spliceNativeLoraChain(api, {
      startModelRef: curModelRef,
      startClipRef: curClipRef,
      modelConsumers: target.downstreamModelConsumers,
      clipConsumers: target.downstreamClipConsumers || [],
      activeRows,
      availableLoras,
      useBackslash: effectiveUseBackslash,
    });
  }
}

export function injectWorkflow(
  rawApi: Record<string, any>,
  analysis: WorkflowAnalysis,
  edits: {
    presetName?: string;
    rows: LoraRow[];
    loraMode?: 'merged' | 'slot';
    activeLoraSlotId?: string | null;
    slotRows?: Record<string, LoraRow[]>;
    seed?: number;
    lockSeed?: boolean;
    prompt?: string;
    negativePrompt?: string;
    availableLoras?: string[];
    loraUseBackslash?: boolean;
    skipSecondPass?: boolean;
  },
): { modifiedApi: Record<string, any>; usedSeed: number; skippedSecondPass: boolean } {
  const api = structuredClone(rawApi);
  const info = analysis.loraNodeInfo;
  const slots = analysis.loraSlots || [];
  const cleanRows = sanitizeLoraRows(edits.rows);

  // 1. Inject LoRAs (multi-slot aware, universal native loader execution)
  if (slots.length >= 2) {
    const useMerged = edits.loraMode === 'merged' && analysis.canMergeSlots !== false;
    if (useMerged) {
      const nonChainSlots = slots.filter((s) => s.strategy !== 'lora-chain');
      const primary = nonChainSlots.length > 0 ? nonChainSlots[nonChainSlots.length - 1] : slots[slots.length - 1];
      for (const s of slots) {
        if (s.slotId === primary.slotId) continue;
        injectSingleLoraTarget(api, s, [], s.presetName || s.title, edits.availableLoras, edits.loraUseBackslash);
      }
      injectSingleLoraTarget(
        api,
        primary,
        cleanRows,
        edits.presetName || primary.presetName || analysis.presetName || 'STRATA Preset',
        edits.availableLoras,
        edits.loraUseBackslash,
      );
    } else {
      for (const s of slots) {
        const isActive = Boolean(edits.activeLoraSlotId && edits.activeLoraSlotId === s.slotId);
        const rawSlotRows = isActive
          ? cleanRows
          : (edits.slotRows && Array.isArray(edits.slotRows[s.slotId]) ? sanitizeLoraRows(edits.slotRows[s.slotId]) : sanitizeLoraRows(s.rows));
        const slotPreset = isActive ? (edits.presetName || s.presetName || s.title) : (s.presetName || s.title);
        injectSingleLoraTarget(api, s, rawSlotRows, slotPreset, edits.availableLoras, edits.loraUseBackslash);
      }
    }
  } else {
    injectSingleLoraTarget(
      api,
      info,
      cleanRows,
      edits.presetName || analysis.presetName || 'STRATA Preset',
      edits.availableLoras,
      edits.loraUseBackslash,
    );
  }

  // 2. Inject seed
  const requestedSeed = typeof edits.seed === 'number' && Number.isFinite(edits.seed) ? Math.floor(edits.seed) : -1;
  const shouldLock = edits.lockSeed !== false && requestedSeed >= 0;
  const usedSeed = shouldLock ? requestedSeed : generateSeed();

  if (analysis.seedNodeInfo && api[analysis.seedNodeInfo.nodeId]?.inputs) {
    api[analysis.seedNodeInfo.nodeId].inputs[analysis.seedNodeInfo.inputKey] = usedSeed;
  } else {
    for (const sid of analysis.samplerIds) {
      const inp = api[sid]?.inputs;
      if (!inp) continue;
      if ('seed' in inp && !isLink(inp.seed)) inp.seed = usedSeed;
      if ('noise_seed' in inp && !isLink(inp.noise_seed)) inp.noise_seed = usedSeed;
    }
  }

  // 3. Inject prompt (only when provided)
  if (typeof edits.prompt === 'string' && analysis.promptNodeInfo && api[analysis.promptNodeInfo.nodeId]?.inputs) {
    api[analysis.promptNodeInfo.nodeId].inputs[analysis.promptNodeInfo.inputKey] = edits.prompt;
  }

  // 3b. Inject negative prompt (only when node exists and value provided)
  if (
    typeof edits.negativePrompt === 'string' &&
    analysis.negativePromptNodeInfo &&
    api[analysis.negativePromptNodeInfo.nodeId]?.inputs
  ) {
    api[analysis.negativePromptNodeInfo.nodeId].inputs[analysis.negativePromptNodeInfo.inputKey] = edits.negativePrompt;
  }

  // 4. Optional second-pass pruning for fast LoRA comparison
  let skippedSecondPass = false;
  if (edits.skipSecondPass) {
    const spInfo = analysis.secondPassInfo || detectSecondPass(api, analysis.samplerIds);
    if (spInfo.hasSecondPass) {
      skippedSecondPass = pruneSecondPass(api, spInfo).pruned;
    }
  }

  return { modifiedApi: api, usedSeed, skippedSecondPass };
}

export function computeLoraDiff(prevRows: LoraRow[], nextRows: LoraRow[]): string[] {
  const prevMap = new Map<string, LoraRow>();
  for (const r of prevRows) {
    if (r.on && r.w !== 0) prevMap.set(stripExt(r.id), r);
  }
  const nextMap = new Map<string, LoraRow>();
  for (const r of nextRows) {
    if (r.on && r.w !== 0) nextMap.set(stripExt(r.id), r);
  }

  const diffs: string[] = [];
  for (const [key, nr] of nextMap) {
    const pr = prevMap.get(key);
    const short = displayLoraName(nr.id);
    if (!pr) {
      diffs.push(`+ ${short} ${nr.w.toFixed(2)}`);
    } else if (Math.abs(pr.w - nr.w) >= 0.001) {
      diffs.push(`${short} ${pr.w.toFixed(2)}→${nr.w.toFixed(2)}`);
    }
  }
  for (const [key, pr] of prevMap) {
    if (!nextMap.has(key)) {
      diffs.push(`- ${displayLoraName(pr.id)}`);
    }
  }
  return diffs.slice(0, 6);
}
