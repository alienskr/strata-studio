import fs from 'node:fs';
import path from 'node:path';
import type {
  LoraNodeInfo,
  LoraRow,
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

export function analyzeWorkflow(api: Record<string, any>): WorkflowAnalysis {
  const samplerIds = findPrimarySamplers(api);
  const secondPassInfo = detectSecondPass(api, samplerIds);
  const modelPathIds = walkModelUpstream(api, samplerIds);

  let loraNodeInfo: LoraNodeInfo = { strategy: 'none', label: '无 LoRA 节点' };
  let rows: LoraRow[] = [];
  let presetName = '当前工作流';

  // 1. Check HanaLoRAManager on active model path
  const hanaId = modelPathIds.find((id) => api[id]?.class_type === 'HanaLoRAManager');
  // 2. Check Lora Loader (LoraManager) on active model path
  const lmId = modelPathIds.find((id) => api[id]?.class_type === 'Lora Loader (LoraManager)');
  // 3. Check Power Lora Loader (rgthree) on active model path
  const rgId = modelPathIds.find((id) => api[id]?.class_type === 'Power Lora Loader (rgthree)');
  // 4. Check contiguous LoraLoaderModelOnly / LoraLoader chain on active model path
  const chainIdsUpstreamFirst: string[] = [];
  if (!hanaId && !lmId && !rgId) {
    const chainTail = modelPathIds.find((id) => CHAIN_LORA_TYPES.has(String(api[id]?.class_type || '')));
    if (chainTail) {
      const rev: string[] = [];
      let cur: string | null = chainTail;
      const seen = new Set<string>();
      while (cur && !seen.has(cur) && CHAIN_LORA_TYPES.has(String(api[cur]?.class_type || ''))) {
        seen.add(cur);
        rev.push(cur);
        const mRef = api[cur]?.inputs?.model;
        cur = isLink(mRef) ? String(mRef[0]) : null;
      }
      chainIdsUpstreamFirst.push(...rev.reverse());
    }
  }

  if (hanaId) {
    loraNodeInfo = { strategy: 'hana-strata', nodeId: hanaId, label: `HanaLoRAManager [#${hanaId}]` };
    try {
      const stack = JSON.parse(String(api[hanaId]?.inputs?.stack || '{}'));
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
  } else if (lmId) {
    loraNodeInfo = { strategy: 'lora-manager', nodeId: lmId, label: `LoraManager [#${lmId}]` };
    rows = parseLoraManagerRows(api[lmId]);
    presetName = `LoraManager #${lmId}`;
  } else if (rgId) {
    loraNodeInfo = { strategy: 'rgthree-power', nodeId: rgId, label: `Power Lora Loader [#${rgId}]` };
    rows = parsePowerLoraRows(api[rgId]);
    presetName = `PowerLora #${rgId}`;
  } else if (chainIdsUpstreamFirst.length > 0) {
    const headId = chainIdsUpstreamFirst[0];
    const tailId = chainIdsUpstreamFirst[chainIdsUpstreamFirst.length - 1];
    const headModel = api[headId]?.inputs?.model;
    const headClip = api[headId]?.inputs?.clip;
    const sampleName = String(api[headId]?.inputs?.lora_name || '');
    const useBackslash = sampleName.includes('\\');
    const downstreamModelConsumers = findConsumers(api, tailId, ['model']);
    const downstreamClipConsumers = findConsumers(api, tailId, ['clip']);
    loraNodeInfo = {
      strategy: 'lora-chain',
      chainNodeIds: chainIdsUpstreamFirst,
      upstreamModelRef: isLink(headModel) ? [String(headModel[0]), headModel[1]] : undefined,
      upstreamClipRef: isLink(headClip) ? [String(headClip[0]), headClip[1]] : null,
      downstreamModelConsumers,
      downstreamClipConsumers,
      useBackslash,
      label: `LoRA Chain (${chainIdsUpstreamFirst.length} 节点)`,
    };
    rows = chainIdsUpstreamFirst.map((nid) => ({
      id: String(api[nid]?.inputs?.lora_name || '').replace(/\\/g, '/'),
      w: roundWeight(Number(api[nid]?.inputs?.strength_model ?? 0)),
      on: true,
    }));
    presetName = '工作流 LoRA 链';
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

export function injectWorkflow(
  rawApi: Record<string, any>,
  analysis: WorkflowAnalysis,
  edits: {
    presetName?: string;
    rows: LoraRow[];
    seed?: number;
    lockSeed?: boolean;
    prompt?: string;
    negativePrompt?: string;
    availableLoras?: string[];
    skipSecondPass?: boolean;
  },
): { modifiedApi: Record<string, any>; usedSeed: number; skippedSecondPass: boolean } {
  const api = structuredClone(rawApi);
  const info = analysis.loraNodeInfo;
  const cleanRows = edits.rows
    .filter((r) => r && typeof r.id === 'string' && r.id.trim())
    .map((r) => ({ id: r.id.replace(/\\/g, '/'), w: roundWeight(r.w), on: Boolean(r.on) }));

  // 1. Inject LoRAs
  if (info.strategy === 'hana-strata' && info.nodeId && api[info.nodeId]) {
    const resolvedRows = cleanRows.map((r) => ({
      id: resolveLoraPath(r.id, edits.availableLoras, false),
      w: r.w,
      on: r.on,
    }));
    api[info.nodeId].inputs.stack = JSON.stringify({
      n: edits.presetName || analysis.presetName || 'STRATA Preset',
      rows: resolvedRows,
    });
  } else if (info.strategy === 'lora-manager' && info.nodeId && api[info.nodeId]) {
    const nodeInputs = api[info.nodeId].inputs;
    const lmEntries = cleanRows.map((r) => {
      const matched = resolveLoraPath(r.id, edits.availableLoras, false);
      const nameNoExt = stripExt(matched);
      const wStr = r.w.toFixed(2);
      return {
        name: nameNoExt,
        strength: wStr,
        active: r.on && r.w !== 0,
        expanded: false,
        clipStrength: wStr,
        selected: false,
        locked: false,
      };
    });
    nodeInputs.loras = { __value__: lmEntries };
    nodeInputs.text = lmEntries
      .filter((e) => e.active)
      .map((e) => `<lora:${e.name}:${e.strength}>`)
      .join(' ');
  } else if (info.strategy === 'rgthree-power' && info.nodeId && api[info.nodeId]) {
    const nodeInputs = api[info.nodeId].inputs;
    for (const k of Object.keys(nodeInputs)) {
      if (/^lora_\d+$/.test(k)) delete nodeInputs[k];
    }
    cleanRows.forEach((r, idx) => {
      nodeInputs[`lora_${idx + 1}`] = {
        on: r.on && r.w !== 0,
        lora: resolveLoraPath(r.id, edits.availableLoras, info.useBackslash),
        strength: r.w,
      };
    });
  } else if (
    (info.strategy === 'lora-chain' || info.strategy === 'injectable-model') &&
    info.upstreamModelRef &&
    info.downstreamModelConsumers &&
    info.downstreamModelConsumers.length > 0
  ) {
    // Remove old chain nodes
    for (const oldId of info.chainNodeIds || []) {
      delete api[oldId];
    }
    const activeRows = cleanRows.filter((r) => r.on && r.w !== 0);
    let curModelRef: [string, number] = [info.upstreamModelRef[0], info.upstreamModelRef[1]];
    let curClipRef: [string, number] | null = info.upstreamClipRef ? [info.upstreamClipRef[0], info.upstreamClipRef[1]] : null;
    const useClip = Boolean(curClipRef && info.downstreamClipConsumers && info.downstreamClipConsumers.length > 0);

    activeRows.forEach((r, idx) => {
      let nid = `strata_lora_${idx + 1}`;
      let suffix = 1;
      while (api[nid]) {
        nid = `strata_lora_${idx + 1}_${suffix++}`;
      }
      const loraFile = resolveLoraPath(r.id, edits.availableLoras, info.useBackslash);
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
          _meta: { title: `STRATA LoRA ${idx + 1}` },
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
          _meta: { title: `STRATA LoRA ${idx + 1}` },
        };
        curModelRef = [nid, 0];
      }
    });

    for (const c of info.downstreamModelConsumers) {
      if (api[c.nodeId]?.inputs) {
        api[c.nodeId].inputs[c.inputKey] = curModelRef;
      }
    }
    if (useClip && curClipRef && info.downstreamClipConsumers) {
      for (const c of info.downstreamClipConsumers) {
        if (api[c.nodeId]?.inputs) {
          api[c.nodeId].inputs[c.inputKey] = curClipRef;
        }
      }
    }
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
