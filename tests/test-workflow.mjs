import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import zlib from 'node:zlib';
import esbuild from 'esbuild';

// Minimal CRC32 + PNG generator (zero external dependencies)
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[i] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}
function makeSyntheticPng({ width = 800, height = 600, promptJson = null } = {}) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const stride = 1 + width * 3;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const rowOff = y * stride;
    raw[rowOff] = 0; // filter: None
    const yWave = Math.sin(y * 0.04) * 60;
    for (let x = 0; x < width; x++) {
      const off = rowOff + 1 + x * 3;
      const band = Math.sin(x * 0.03 + y * 0.02) * 50;
      const grain = ((x * 73856093 ^ y * 19349663) & 0x1f);
      raw[off] = Math.max(0, Math.min(255, Math.round(110 + (x / width) * 100 + band + grain)));
      raw[off + 1] = Math.max(0, Math.min(255, Math.round(90 + (y / height) * 110 + yWave + grain)));
      raw[off + 2] = Math.max(0, Math.min(255, Math.round(130 + band * 0.6 - yWave * 0.4 + grain)));
    }
  }
  const chunks = [sig, pngChunk('IHDR', ihdr)];
  if (promptJson !== null) {
    const payload = Buffer.concat([Buffer.from('prompt\0', 'latin1'), Buffer.from(promptJson, 'utf-8')]);
    chunks.push(pngChunk('tEXt', payload));
  }
  chunks.push(pngChunk('IDAT', zlib.deflateSync(raw, { level: 1 })));
  chunks.push(pngChunk('IEND', Buffer.alloc(0)));
  return Buffer.concat(chunks);
}

// Synthetic API workflows covering all supported LoRA strategies & two-pass detection
function makeKrea2Fixture() {
  return {
    '1': { class_type: 'UNETLoader', inputs: { unet_name: 'krea2.safetensors' } },
    '2': { class_type: 'CLIPLoader', inputs: { clip_name: 'clip.safetensors' } },
    '3': { class_type: 'VAELoader', inputs: { vae_name: 'vae.safetensors' } },
    // Disconnected stale LoraManager node (must be ignored in favor of active #130)
    '87': {
      class_type: 'Lora Loader (LoraManager)',
      inputs: {
        model: ['1', 0],
        clip: ['2', 0],
        text: '<lora:stale:0.50>',
        loras: { __value__: [{ name: 'stale.safetensors', strength: 0.5, active: true }] },
      },
    },
    '130': {
      class_type: 'Lora Loader (LoraManager)',
      inputs: {
        model: ['1', 0],
        clip: ['2', 0],
        text: '<lora:base_style:0.80> <lora:detailer:0.45>',
        loras: {
          __value__: [
            { name: 'base_style.safetensors', strength: 0.8, active: true },
            { name: 'detailer.safetensors', strength: 0.45, active: true },
          ],
        },
      },
    },
    '86': { class_type: 'WeiLinPromptUIWithoutLora', inputs: { clip: ['130', 1], positive: 'initial krea2 prompt' } },
    '91': { class_type: 'Seed (rgthree)', inputs: { seed: 123456 } },
    '79': {
      class_type: 'KSampler',
      inputs: { model: ['130', 0], positive: ['86', 0], negative: ['86', 0], seed: ['91', 0] },
    },
    '97': { class_type: 'VAEDecode', inputs: { samples: ['79', 0], vae: ['3', 0] } },
    '81': { class_type: 'PreviewImage', inputs: { images: ['97', 0] } },
    '95': { class_type: 'LatentUpscaleBy', inputs: { samples: ['79', 0], scale_by: 1.5 } },
    '83': {
      class_type: 'KSampler',
      inputs: { model: ['130', 0], positive: ['86', 0], negative: ['86', 0], latent_image: ['95', 0], seed: ['91', 0] },
    },
    '96': { class_type: 'VAEDecode', inputs: { samples: ['83', 0], vae: ['3', 0] } },
    '88': { class_type: 'SaveImage', inputs: { images: ['96', 0], filename_prefix: 'krea2' } },
  };
}

function makeKMossFixture() {
  return {
    '1': { class_type: 'UNETLoader', inputs: { unet_name: 'moss.safetensors' } },
    '3': { class_type: 'CLIPLoader', inputs: { clip_name: 'qwen.safetensors' } },
    '4': { class_type: 'VAELoader', inputs: { vae_name: 'flux2-vae.safetensors' } },
    '99': {
      class_type: 'HanaLoRAManager',
      inputs: {
        model: ['1', 0],
        clip: ['3', 0],
        stack: JSON.stringify({
          n: 'DefaultMoss',
          rows: [{ id: 'Moss/style.safetensors', w: 0.7, on: true }],
        }),
      },
    },
    '5': { class_type: 'CLIPTextEncode', inputs: { clip: ['99', 1], text: 'initial moss prompt' } },
    '8': { class_type: 'KSampler', inputs: { model: ['99', 0], positive: ['5', 0], negative: ['5', 0], seed: 101 } },
    '9': { class_type: 'VAEDecode', inputs: { samples: ['8', 0], vae: ['4', 0] } },
    '120': { class_type: 'PreviewImage', inputs: { images: ['9', 0] } },
    '96': { class_type: 'ImageScaleBy', inputs: { image: ['9', 0], scale_by: 1.5 } },
    '126': { class_type: 'VAEEncode', inputs: { pixels: ['96', 0], vae: ['4', 0] } },
    '123': { class_type: 'EmptyLatentImage', inputs: { width: 1024, height: 1024 } },
    '124': { class_type: 'KSampler', inputs: { model: ['99', 0], positive: ['5', 0], negative: ['5', 0], latent_image: ['126', 0], seed: 101 } },
    '125': { class_type: 'VAEDecode', inputs: { samples: ['124', 0], vae: ['4', 0] } },
    '134': { class_type: 'SaveImage', inputs: { images: ['125', 0], filename_prefix: 'moss_refine' } },
    '10': { class_type: 'PreviewImage', inputs: { images: ['125', 0] } },
  };
}

function makeChainMossFixture() {
  return {
    '1': { class_type: 'UNETLoader', inputs: { unet_name: 'moss.safetensors' } },
    '2': { class_type: 'CLIPLoader', inputs: { clip_name: 'qwen.safetensors' } },
    '3': { class_type: 'VAELoader', inputs: { vae_name: 'vae.safetensors' } },
    '400': { class_type: 'LoraLoaderModelOnly', inputs: { model: ['1', 0], lora_name: 'Moss\\one.safetensors', strength_model: 0.6 } },
    '401': { class_type: 'LoraLoaderModelOnly', inputs: { model: ['400', 0], lora_name: 'Moss\\two.safetensors', strength_model: 0.4 } },
    'fastlora': { class_type: 'LoraLoaderModelOnly', inputs: { model: ['401', 0], lora_name: 'Moss\\fast.safetensors', strength_model: 0.3 } },
    '32': { class_type: 'RandomNoise', inputs: { noise_seed: 555 } },
    '5': { class_type: 'CLIPTextEncode', inputs: { clip: ['2', 0], text: 'chain prompt' } },
    '8': { class_type: 'SamplerCustomAdvanced', inputs: { model: ['fastlora', 0], positive: ['5', 0], noise: ['32', 0] } },
    '9': { class_type: 'VAEDecode', inputs: { samples: ['8', 0], vae: ['3', 0] } },
    '10': { class_type: 'SaveImage', inputs: { images: ['9', 0], filename_prefix: 'chain' } },
  };
}

// Bundle src/server/workflow.ts into a temp ESM string and dynamically import
const out = await esbuild.build({
  entryPoints: [path.resolve('src/server/workflow.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const tmpMod = path.resolve('tests/.workflow-bundle.mjs');
fs.writeFileSync(tmpMod, out.outputFiles[0].text, 'utf-8');
const wf = await import(`file:///${tmpMod.replace(/\\/g, '/')}`);

try {
  // 1. Krea2 (LoraManager, active node 130, seed 91, prompt 86)
  {
    const raw = makeKrea2Fixture();
    assert.equal(wf.isApiWorkflow(raw), true, 'Krea2 should be API format');
    const analysis = wf.analyzeWorkflow(raw);
    assert.equal(analysis.loraNodeInfo.strategy, 'lora-manager');
    assert.equal(analysis.loraNodeInfo.nodeId, '130', 'Must pick active node 130, not disconnected 87');
    assert.equal(analysis.seedNodeInfo?.nodeId, '91');
    assert.equal(analysis.promptNodeInfo?.nodeId, '86');
    assert.ok(analysis.rows.length > 0, 'Should parse existing LoraManager rows');

    const editedRows = [
      { id: 'style_a.safetensors', w: 0.95, on: true },
      { id: 'style_b.safetensors', w: 0.75, on: true },
      { id: 'style_c.safetensors', w: 0.45, on: false },
    ];
    const { modifiedApi, usedSeed } = wf.injectWorkflow(raw, analysis, {
      rows: editedRows,
      seed: 987654321,
      lockSeed: true,
      prompt: 'TEST PROMPT KREA2',
      loraUseBackslash: false,
    });
    assert.equal(usedSeed, 987654321);
    assert.equal(modifiedApi['91'].inputs.seed, 987654321);
    assert.equal(modifiedApi['86'].inputs.positive, 'TEST PROMPT KREA2');
    // Universal native bypass: #130 cleared to passthrough, active LoRAs spliced as native LoraLoader nodes
    assert.equal(modifiedApi['130'].inputs.loras.__value__.length, 0);
    assert.equal(modifiedApi['130'].inputs.text, '');
    assert.equal(modifiedApi['strata_lora_1'].class_type, 'LoraLoader');
    assert.equal(modifiedApi['strata_lora_1'].inputs.lora_name, 'style_a.safetensors');
    assert.equal(modifiedApi['strata_lora_1'].inputs.strength_model, 0.95);
    assert.equal(modifiedApi['strata_lora_2'].class_type, 'LoraLoader');
    assert.equal(modifiedApi['strata_lora_2'].inputs.lora_name, 'style_b.safetensors');
    assert.equal(modifiedApi['strata_lora_2'].inputs.strength_model, 0.75);
    assert.deepEqual(modifiedApi['79'].inputs.model, ['strata_lora_2', 0]);
    assert.deepEqual(modifiedApi['83'].inputs.model, ['strata_lora_2', 0]);
    assert.deepEqual(modifiedApi['86'].inputs.clip, ['strata_lora_2', 1]);
    assert.notEqual(raw['86'].inputs.positive, 'TEST PROMPT KREA2');

    // Round-trip re-capture & re-inject must fold bypass chain back into #130 without stacking
    const rtAn = wf.analyzeWorkflow(modifiedApi);
    assert.equal(rtAn.loraSlots?.length, 1, 'Round-trip must fold native bypass chain into #130');
    assert.equal(rtAn.loraNodeInfo.nodeId, '130');
    assert.equal(rtAn.rows.length, 2);
    assert.deepEqual(rtAn.loraNodeInfo.bypassChainNodeIds, ['strata_lora_1', 'strata_lora_2']);
    const rtInj = wf.injectWorkflow(modifiedApi, rtAn, {
      rows: [{ id: 'style_x.safetensors', w: 0.6, on: true }],
      seed: 123,
      lockSeed: true,
      loraUseBackslash: false,
    });
    assert.equal(rtInj.modifiedApi['strata_lora_1'].inputs.lora_name, 'style_x.safetensors');
    assert.equal(rtInj.modifiedApi['strata_lora_2'], undefined, 'Old bypass node must be removed on re-inject');
    assert.deepEqual(rtInj.modifiedApi['79'].inputs.model, ['strata_lora_1', 0]);
    assert.deepEqual(rtInj.modifiedApi['86'].inputs.clip, ['strata_lora_1', 1]);
    console.log('PASS: Krea2 (LoraManager #130 -> native LoraLoader bypass + round-trip)');
  }

  // 2. K_moss (HanaLoRAManager #99, prompt #5)
  {
    const raw = makeKMossFixture();
    const analysis = wf.analyzeWorkflow(raw);
    assert.equal(analysis.loraNodeInfo.strategy, 'hana-strata');
    assert.equal(analysis.loraNodeInfo.nodeId, '99');
    assert.equal(analysis.promptNodeInfo?.nodeId, '5');

    const { modifiedApi, usedSeed } = wf.injectWorkflow(raw, analysis, {
      presetName: 'TestMoss',
      rows: [{ id: 'Moss/test.safetensors', w: 0.65, on: true }],
      seed: 424242,
      lockSeed: true,
      prompt: 'TEST PROMPT MOSS',
      loraUseBackslash: false,
    });
    const stack = JSON.parse(modifiedApi['99'].inputs.stack);
    assert.equal(stack.rows.length, 0, 'HanaLoRAManager should be cleared to passthrough');
    assert.equal(modifiedApi['strata_lora_1'].class_type, 'LoraLoader');
    assert.equal(modifiedApi['strata_lora_1'].inputs.lora_name, 'Moss/test.safetensors');
    assert.equal(modifiedApi['strata_lora_1'].inputs.strength_model, 0.65);
    assert.deepEqual(modifiedApi['5'].inputs.clip, ['strata_lora_1', 1]);
    assert.equal(modifiedApi['5'].inputs.text, 'TEST PROMPT MOSS');
    assert.equal(usedSeed, 424242);
    console.log('PASS: K_moss (HanaLoRAManager #99 -> native LoraLoader bypass)');
  }

  // 3. Chain LoRA workflow (400 -> 401 -> fastlora, seed #32)
  {
    const raw = makeChainMossFixture();
    const analysis = wf.analyzeWorkflow(raw);
    assert.equal(analysis.loraNodeInfo.strategy, 'lora-chain');
    assert.deepEqual(analysis.loraNodeInfo.chainNodeIds, ['400', '401', 'fastlora']);
    assert.equal(analysis.seedNodeInfo?.nodeId, '32');

    const twoRes = wf.injectWorkflow(raw, analysis, {
      rows: [
        { id: 'Moss/a.safetensors', w: 0.5, on: true },
        { id: 'Moss/b.safetensors', w: 0.8, on: true },
        { id: 'Moss/off.safetensors', w: 0.4, on: false },
      ],
      seed: 777777,
      lockSeed: true,
    });
    assert.equal(twoRes.modifiedApi['400'], undefined, 'Old chain node 400 removed');
    assert.equal(twoRes.modifiedApi['strata_lora_1'].inputs.lora_name, 'Moss\\a.safetensors');
    assert.equal(twoRes.modifiedApi['strata_lora_2'].inputs.lora_name, 'Moss\\b.safetensors');
    assert.equal(twoRes.modifiedApi['32'].inputs.noise_seed, 777777);
    for (const c of analysis.loraNodeInfo.downstreamModelConsumers) {
      assert.deepEqual(twoRes.modifiedApi[c.nodeId].inputs[c.inputKey], ['strata_lora_2', 0]);
    }

    const zeroRes = wf.injectWorkflow(raw, analysis, { rows: [], seed: 111, lockSeed: true });
    for (const c of analysis.loraNodeInfo.downstreamModelConsumers) {
      const link = zeroRes.modifiedApi[c.nodeId].inputs[c.inputKey];
      assert.deepEqual(link, analysis.loraNodeInfo.upstreamModelRef);
      assert.ok(zeroRes.modifiedApi[link[0]], 'Upstream node must exist');
    }
    console.log('PASS: LoRA chain (2-node & 0-node bypass)');
  }

  // 4. Diff summary check
  {
    const diff = wf.computeLoraDiff(
      [{ id: 'a.safetensors', w: 0.5, on: true }, { id: 'b.safetensors', w: 0.4, on: true }],
      [{ id: 'a.safetensors', w: 0.7, on: true }, { id: 'c.safetensors', w: 0.3, on: true }],
    );
    assert.ok(diff.some((d) => d.includes('0.50→0.70')));
    assert.ok(diff.some((d) => d.startsWith('+ c')));
    assert.ok(diff.some((d) => d.startsWith('- b')));
    console.log('PASS: computeLoraDiff');
  }

  // 5. Tracker topological order & stage classification
  {
    const tOut = await esbuild.build({
      entryPoints: [path.resolve('src/server/tracker.ts')],
      bundle: true,
      platform: 'node',
      format: 'esm',
      write: false,
    });
    const tMod = path.resolve('tests/.tracker-bundle.mjs');
    fs.writeFileSync(tMod, tOut.outputFiles[0].text, 'utf-8');
    const tracker = await import(`file:///${tMod.replace(/\\/g, '/')}`);
    try {
      const raw = makeKMossFixture();
      const nodes = tracker.extractOrderedNodes(raw);
      const idxOf = (id) => nodes.findIndex((n) => n.nodeId === id);
      const findNode = (id) => nodes.find((n) => n.nodeId === id);

      assert.ok(nodes.length >= 10, 'Expected >=10 ordered nodes');
      assert.ok(idxOf('99') >= 0 && idxOf('8') > idxOf('99'), 'LoRA #99 must precede KSampler #8');
      assert.ok(idxOf('120') > idxOf('8'), 'PreviewImage #120 must follow KSampler #8');
      assert.ok(idxOf('134') > idxOf('124'), 'SaveImage #134 must follow refine KSampler #124');
      assert.equal(findNode('99').stage, 'lora');
      assert.equal(findNode('8').stage, 'sampler');
      assert.equal(findNode('120').stage, 'output');
      assert.equal(findNode('134').stage, 'output');

      const durMs = tracker.extractHistoryDurationMs({
        status: {
          messages: [
            ['execution_start', { timestamp: 1798299946095 }],
            ['execution_cached', { timestamp: 1798299946098 }],
            ['execution_success', { timestamp: 1798300010762 }],
          ],
        },
      });
      assert.equal(durMs, 64667, 'Must compute exact execution_success - execution_start ms');
      assert.equal(tracker.extractHistoryDurationMs({}), null);

      const live = new tracker.ComfyLiveTracker('strata-test');
      live.ingestEvent({ type: 'execution_cached', data: { prompt_id: 'p-live', nodes: ['99'] } });
      live.ingestEvent({ type: 'executing', data: { prompt_id: 'p-live', node: '8' } });
      live.ingestEvent({ type: 'progress', data: { prompt_id: 'p-live', node: '8', value: 7, max: 20 } });
      const snapMid = tracker.buildPipelineSnapshot({
        run: null,
        fallbackGraph: raw,
        fallbackTitle: 'Live Test',
        track: live.getTrack('p-live'),
        wsConnected: true,
        sourceKind: 'queue',
        externalPromptId: 'p-live',
        externalStatus: 'running',
      });
      assert.equal(snapMid.activeNodeId, '8');
      assert.equal(snapMid.activeStep, 7);
      assert.equal(snapMid.activeMaxSteps, 20);
      assert.ok(snapMid.completedCount >= 1);

      live.ingestEvent({ type: 'executed', data: { prompt_id: 'p-live', node: '120', output: { images: [{ filename: 'a.png', subfolder: '', type: 'temp' }] } } });
      live.ingestEvent({ type: 'execution_success', data: { prompt_id: 'p-live', timestamp: Date.now() } });
      const snapDone = tracker.buildPipelineSnapshot({
        run: null,
        fallbackGraph: raw,
        fallbackTitle: 'Live Test',
        track: live.getTrack('p-live'),
        wsConnected: true,
        sourceKind: 'queue',
        externalPromptId: 'p-live',
        externalStatus: 'running',
      });
      assert.equal(snapDone.activeNodeId, null);
      assert.ok(snapDone.nodes.find((n) => n.nodeId === '120')?.images.length === 1);

      live.ingestEvent({
        type: 'progress_state',
        data: {
          prompt_id: 'p-mid',
          nodes: {
            '99': { state: 'finished', value: 1, max: 1 },
            '8': { state: 'running', value: 12, max: 25 },
          },
        },
      });
      const tMid = live.getTrack('p-mid');
      assert.equal(tMid.activeNodeId, '8');
      assert.ok(tMid.doneNodes.has('99'));
      assert.deepEqual(tMid.nodeSteps.get('8'), { value: 12, max: 25 });

      live.markInterrupted('p-mid');
      assert.equal(tMid.interrupted, true);
      assert.equal(tMid.finished, true);
      assert.equal(tMid.activeNodeId, null);
      console.log(`PASS: tracker topological sort (${nodes.length} nodes), duration & live event ingestion`);
    } finally {
      fs.unlinkSync(tMod);
    }
  }

  // 6. Second-pass detection & graph pruning
  {
    const k2Raw = makeKrea2Fixture();
    const k2Analysis = wf.analyzeWorkflow(k2Raw);
    assert.equal(k2Analysis.secondPassInfo?.hasSecondPass, true);
    assert.ok(k2Analysis.secondPassInfo.primarySamplerIds.includes('79'));
    assert.ok(k2Analysis.secondPassInfo.secondPassSamplerIds.includes('83'));
    const k2Pruned = wf.injectWorkflow(k2Raw, k2Analysis, {
      rows: k2Analysis.rows,
      seed: 1001,
      lockSeed: true,
      skipSecondPass: true,
    });
    assert.equal(k2Pruned.skippedSecondPass, true);
    assert.ok(k2Pruned.modifiedApi['79'] && k2Pruned.modifiedApi['97'] && k2Pruned.modifiedApi['81']);
    for (const dropped of ['83', '95', '96', '88']) {
      assert.equal(k2Pruned.modifiedApi[dropped], undefined, `Krea2 #${dropped} should be pruned`);
    }

    const kmRaw = makeKMossFixture();
    const kmAnalysis = wf.analyzeWorkflow(kmRaw);
    assert.equal(kmAnalysis.secondPassInfo?.hasSecondPass, true);
    assert.ok(kmAnalysis.secondPassInfo.primarySamplerIds.includes('8'));
    assert.ok(kmAnalysis.secondPassInfo.secondPassSamplerIds.includes('124'));
    const kmPruned = wf.injectWorkflow(kmRaw, kmAnalysis, {
      rows: kmAnalysis.rows,
      seed: 2002,
      lockSeed: true,
      skipSecondPass: true,
    });
    assert.equal(kmPruned.skippedSecondPass, true);
    for (const kept of ['99', '8', '9', '120']) {
      assert.ok(kmPruned.modifiedApi[kept], `K_moss #${kept} should remain`);
    }
    for (const dropped of ['124', '125', '123', '126', '96', '134', '10']) {
      assert.equal(kmPruned.modifiedApi[dropped], undefined, `K_moss #${dropped} should be pruned`);
    }

    const chRaw = makeChainMossFixture();
    const chAnalysis = wf.analyzeWorkflow(chRaw);
    assert.equal(chAnalysis.secondPassInfo?.hasSecondPass, false);
    const chRun = wf.injectWorkflow(chRaw, chAnalysis, {
      rows: chAnalysis.rows,
      seed: 3003,
      lockSeed: true,
      skipSecondPass: true,
    });
    assert.equal(chRun.skippedSecondPass, false);

    const synth = {
      '1': { class_type: 'VAELoader', inputs: { vae_name: 'v.safetensors' } },
      '2': { class_type: 'KSampler', inputs: { model: ['1', 0], seed: 1 } },
      '3': { class_type: 'VAEDecode', inputs: { samples: ['2', 0], vae: ['1', 0] } },
      '4': { class_type: 'KSampler', inputs: { model: ['1', 0], latent_image: ['2', 0], seed: 1 } },
      '5': { class_type: 'VAEDecode', inputs: { samples: ['4', 0], vae: ['1', 0] } },
      '6': { class_type: 'SaveImage', inputs: { images: ['5', 0] } },
    };
    const synAnalysis = wf.analyzeWorkflow(synth);
    assert.equal(synAnalysis.secondPassInfo?.hasSecondPass, true);
    const synPruned = wf.injectWorkflow(synth, synAnalysis, { rows: [], seed: 42, lockSeed: true, skipSecondPass: true });
    assert.equal(synPruned.skippedSecondPass, true);
    assert.ok(synPruned.modifiedApi['strata_firstpass_preview'], 'Must auto-inject PreviewImage for first-pass output');
    assert.deepEqual(synPruned.modifiedApi['strata_firstpass_preview'].inputs.images, ['3', 0]);
    assert.equal(synPruned.modifiedApi['4'], undefined);
    assert.equal(synPruned.modifiedApi['6'], undefined);
    console.log('PASS: second-pass detection & pruning (Krea2, K_moss, single-pass chain, synthetic fallback)');
  }

  // 7. PNG prompt graph extraction (NaN-safe)
  const tmpFixDir = fs.mkdtempSync(path.join(os.tmpdir(), 'strata-wf-fix-'));
  try {
    const samplePngPath = path.join(tmpFixDir, 'sample_with_prompt.png');
    const embeddedJson = JSON.stringify(makeKMossFixture()).replace('"seed":101', '"seed":101,"is_changed":[NaN]');
    fs.writeFileSync(samplePngPath, makeSyntheticPng({ width: 800, height: 600, promptJson: embeddedJson }));

    const gOut = await esbuild.build({
      entryPoints: [path.resolve('src/server/gallery.ts')],
      bundle: true,
      platform: 'node',
      format: 'esm',
      write: false,
    });
    const gMod = path.resolve('tests/.gallery-bundle.mjs');
    fs.writeFileSync(gMod, gOut.outputFiles[0].text, 'utf-8');
    const gallery = await import(`file:///${gMod.replace(/\\/g, '/')}`);
    try {
      const extracted = gallery.extractPngPromptGraph(samplePngPath);
      assert.ok(extracted && typeof extracted === 'object', 'Should extract ComfyUI prompt graph from synthetic PNG');
      const gAnalysis = wf.analyzeWorkflow(extracted);
      assert.ok(gAnalysis.rows.length > 0, 'Extracted workflow should contain LoRA rows');

      const sanitized = gallery.parseComfyJson('{"a":[NaN, Infinity, -Infinity],"b":"NaN stays string"}');
      assert.deepEqual(sanitized, { a: [null, null, null], b: 'NaN stays string' });
      console.log('PASS: gallery PNG prompt extraction & NaN sanitizer (synthetic fixture)');
    } finally {
      fs.unlinkSync(gMod);
    }

    // 8. Server-side ThumbCache (WebP generation + disk cache hit)
    const thOut = await esbuild.build({
      entryPoints: [path.resolve('src/server/thumbs.ts')],
      bundle: true,
      platform: 'node',
      format: 'esm',
      write: false,
    });
    const thMod = path.resolve('tests/.thumbs-bundle.mjs');
    fs.writeFileSync(thMod, thOut.outputFiles[0].text, 'utf-8');
    const thumbs = await import(`file:///${thMod.replace(/\\/g, '/')}`);

    const origBytes = fs.statSync(samplePngPath).size;
    const cache = new thumbs.ThumbCache(path.join(tmpFixDir, 'thumb-cache'));
    try {
      const first = await cache.getFileThumb(samplePngPath, 400);
      assert.ok(first, 'ThumbCache should generate a WebP thumbnail');
      assert.equal(first.fromCache, false, 'First call must be a cache miss');
      assert.equal(first.mimeType, 'image/webp');
      assert.ok(first.buffer.length > 0 && first.buffer.length < 150 * 1024, `Unexpected thumb size: ${first.buffer.length}`);
      assert.ok(first.buffer.length * 5 < origBytes, `Thumb (${first.buffer.length}) should be <1/5 of orig (${origBytes})`);

      const second = await cache.getFileThumb(samplePngPath, 400);
      assert.ok(second, 'Second call should succeed');
      assert.equal(second.fromCache, true, 'Second call must hit disk cache');
      assert.equal(second.buffer.length, first.buffer.length);
      console.log(`PASS: ThumbCache (${(origBytes / 1024).toFixed(0)} KiB -> ${(first.buffer.length / 1024).toFixed(1)} KiB WebP, cache hit verified)`);
    } finally {
      cache.close();
      fs.unlinkSync(thMod);
    }
  } finally {
    fs.rmSync(tmpFixDir, { recursive: true, force: true });
  }

  // 9. Negative prompt detection & ConditioningZeroOut safety
  {
    const mossNeg = makeKMossFixture();
    mossNeg['6'] = { class_type: 'CLIPTextEncode', inputs: { clip: ['99', 1], text: 'bad quality' } };
    mossNeg['8'].inputs.negative = ['6', 0];
    mossNeg['124'].inputs.negative = ['6', 0];
    const mossAn = wf.analyzeWorkflow(mossNeg);
    assert.equal(mossAn.promptNodeInfo?.nodeId, '5');
    assert.equal(mossAn.negativePromptNodeInfo?.nodeId, '6');
    assert.equal(mossAn.negativePrompt, 'bad quality');
    const mossInj = wf.injectWorkflow(mossNeg, mossAn, {
      rows: mossAn.rows,
      seed: 101,
      lockSeed: true,
      prompt: 'pos kept',
      negativePrompt: 'watermark, blur',
    });
    assert.equal(mossInj.modifiedApi['5'].inputs.text, 'pos kept');
    assert.equal(mossInj.modifiedApi['6'].inputs.text, 'watermark, blur');

    const kreaNeg = makeKrea2Fixture();
    kreaNeg['93'] = { class_type: 'ConditioningZeroOut', inputs: { conditioning: ['86', 0] } };
    kreaNeg['79'].inputs.negative = ['93', 0];
    kreaNeg['83'].inputs.negative = ['93', 0];
    const kreaAn = wf.analyzeWorkflow(kreaNeg);
    assert.equal(kreaAn.promptNodeInfo?.nodeId, '86');
    assert.equal(kreaAn.negativePromptNodeInfo, null, 'ConditioningZeroOut must not resolve to positive prompt node');
    const kreaInj = wf.injectWorkflow(kreaNeg, kreaAn, {
      rows: kreaAn.rows,
      seed: 123,
      lockSeed: true,
      prompt: 'krea pos safe',
      negativePrompt: 'must not overwrite pos',
    });
    assert.equal(kreaInj.modifiedApi['86'].inputs.positive, 'krea pos safe');
    console.log('PASS: negative prompt detection & ConditioningZeroOut safety');
  }

  // 10. pruneSecondPass marks surviving primary samplers with strata_skipped_second_pass
  {
    const mossRaw = makeKMossFixture();
    const mossAn = wf.analyzeWorkflow(mossRaw);
    const fast = wf.injectWorkflow(mossRaw, mossAn, {
      rows: mossAn.rows,
      seed: 222,
      lockSeed: true,
      skipSecondPass: true,
    });
    assert.equal(fast.skippedSecondPass, true);
    assert.equal(fast.modifiedApi['8']?._meta?.strata_skipped_second_pass, true, 'Primary sampler must carry strata_skipped_second_pass marker');
    console.log('PASS: pruneSecondPass metadata marker');
  }

  // 11. findMissingLoras + injectable-model slash inference & multi-sampler wiring
  {
    const avail = ['style/Demo_A.safetensors', 'char/Hero_B.safetensors'];
    const missing = wf.findMissingLoras(
      [
        { id: 'STYLE/demo_a.safetensors', w: 0.8, on: true },
        { id: 'Hero_B', w: 0.5, on: true },
        { id: 'missing_on.safetensors', w: 0.7, on: true },
        { id: 'missing_off.safetensors', w: 0.7, on: false },
        { id: 'missing_zero.safetensors', w: 0, on: true },
      ],
      avail,
    );
    assert.deepEqual(missing, ['missing_on'], 'Only enabled non-zero missing LoRAs should be flagged');

    const subGraph = {
      '1': { class_type: 'UNETLoader', inputs: { unet_name: 'models/base.safetensors' } },
      '2': { class_type: 'CLIPLoader', inputs: { clip_name: 'clip/t5.safetensors' } },
      '3': { class_type: 'VAELoader', inputs: { vae_name: 'vae/main.safetensors' } },
      '5': { class_type: 'CLIPTextEncode', inputs: { clip: ['2', 0], text: 'hi' } },
      '691:1240': { class_type: 'KSampler', inputs: { model: ['1', 0], positive: ['5', 0], negative: ['5', 0], seed: 1 } },
      '691:1241': { class_type: 'KSampler', inputs: { model: ['1', 0], positive: ['5', 0], negative: ['5', 0], seed: 2 } },
      '9': { class_type: 'VAEDecode', inputs: { samples: ['691:1240', 0], vae: ['3', 0] } },
      '10': { class_type: 'SaveImage', inputs: { images: ['9', 0], filename_prefix: 'out' } },
    };
    const subAn = wf.analyzeWorkflow(subGraph);
    assert.equal(subAn.loraNodeInfo.strategy, 'injectable-model');
    assert.equal(subAn.loraNodeInfo.useBackslash, false, 'Forward-slash graph loaders must keep forward slashes');
    assert.equal(subAn.loraNodeInfo.downstreamModelConsumers.length, 2, 'Shared upstream model link should wire all matching samplers');
    const subInj = wf.injectWorkflow(subGraph, subAn, {
      rows: [{ id: 'style/Demo_A.safetensors', w: 0.6, on: true }],
      availableLoras: avail,
      seed: 42,
      lockSeed: true,
    });
    assert.equal(subInj.modifiedApi['strata_lora_1'].inputs.lora_name, 'style/Demo_A.safetensors');
    assert.deepEqual(subInj.modifiedApi['691:1240'].inputs.model, ['strata_lora_1', 0]);
    assert.deepEqual(subInj.modifiedApi['691:1241'].inputs.model, ['strata_lora_1', 0]);
    console.log('PASS: findMissingLoras & injectable-model slash/multi-sampler fix');
  }

  // 12. tracker error & broader image output extraction
  {
    const tMod = path.resolve('.tmp-test-tracker-diag.mjs');
    await esbuild.build({
      entryPoints: [path.resolve('src/server/tracker.ts')],
      bundle: true,
      platform: 'node',
      format: 'esm',
      outfile: tMod,
      logLevel: 'silent',
    });
    try {
      const tracker = await import(pathToFileURL(tMod).href + '?t=' + Date.now());
      const errMsg = tracker.extractHistoryErrorMessage({
        status: {
          status_str: 'error',
          messages: [
            ['execution_start', { timestamp: 100 }],
            ['execution_error', { node_id: '691:1240', node_type: 'LoraLoaderModelOnly', exception_message: 'File not found: foo.safetensors' }],
          ],
        },
      });
      assert.equal(errMsg, '[#691:1240 LoraLoaderModelOnly] File not found: foo.safetensors');
      const outs = tracker.extractHistoryNodeOutputs({
        outputs: {
          '10': { ui: { images: [{ filename: 'nested.png', subfolder: '', type: 'output' }] } },
          '11': { gifs: [{ filename: 'anim.webp', subfolder: 'sub', type: 'output' }, { filename: 'vid.mp4', subfolder: '', type: 'output' }] },
        },
      });
      assert.equal(outs['10']?.length, 1);
      assert.equal(outs['10'][0].filename, 'nested.png');
      assert.equal(outs['11']?.length, 1);
      assert.equal(outs['11'][0].filename, 'anim.webp');
      console.log('PASS: tracker execution_error & ui.images/gifs extraction');
    } finally {
      if (fs.existsSync(tMod)) fs.unlinkSync(tMod);
    }
  }

  // 13. plugin-updater semver comparison
  {
    const uMod = path.resolve('.tmp-test-updater.mjs');
    await esbuild.build({
      entryPoints: [path.resolve('src/server/plugin-updater.ts')],
      bundle: true,
      platform: 'node',
      format: 'esm',
      outfile: uMod,
      logLevel: 'silent',
    });
    try {
      const updater = await import(pathToFileURL(uMod).href + '?t=' + Date.now());
      assert.equal(updater.compareSemver('0.7.0', '0.6.9'), 1);
      assert.equal(updater.compareSemver('0.10.0', '0.9.9'), 1);
      assert.equal(updater.compareSemver('v0.7.0', '0.7.0'), 0);
      assert.equal(updater.compareSemver('0.7.0', '0.7.0-beta.1'), 1);
      assert.equal(updater.compareSemver('0.6.9', '0.7.0'), -1);
      console.log('PASS: plugin-updater compareSemver');
    } finally {
      if (fs.existsSync(uMod)) fs.unlinkSync(uMod);
    }
  }

  // 14. Multi-slot LoRA manager analysis & injection (serial + mixed + branched)
  {
    const dualSerial = {
      '1': { class_type: 'UNETLoader', inputs: { unet_name: 'krea2.safetensors' } },
      '2': { class_type: 'CLIPLoader', inputs: { clip_name: 'clip.safetensors' } },
      '3': { class_type: 'VAELoader', inputs: { vae_name: 'vae.safetensors' } },
      '12': {
        class_type: 'Lora Loader (LoraManager)',
        _meta: { title: '角色 LoRA' },
        inputs: {
          model: ['1', 0],
          clip: ['2', 0],
          text: '<lora:char_a:0.90>',
          loras: { __value__: [{ name: 'char_a.safetensors', strength: 0.9, active: true }] },
        },
      },
      '35': {
        class_type: 'Lora Loader (LoraManager)',
        _meta: { title: '画风 LoRA' },
        inputs: {
          model: ['12', 0],
          clip: ['12', 1],
          text: '<lora:style_b:0.60>',
          loras: { __value__: [{ name: 'style_b.safetensors', strength: 0.6, active: true }] },
        },
      },
      '5': { class_type: 'CLIPTextEncode', inputs: { clip: ['35', 1], text: 'dual lora prompt' } },
      '8': { class_type: 'KSampler', inputs: { model: ['35', 0], positive: ['5', 0], negative: ['5', 0], seed: 7 } },
      '9': { class_type: 'VAEDecode', inputs: { samples: ['8', 0], vae: ['3', 0] } },
      '10': { class_type: 'SaveImage', inputs: { images: ['9', 0], filename_prefix: 'dual' } },
    };
    const dsAn = wf.analyzeWorkflow(dualSerial);
    assert.equal(dsAn.loraSlots?.length, 2, 'Should discover both serial LoRA managers');
    assert.equal(dsAn.loraSlots[0].slotId, 'node:12');
    assert.equal(dsAn.loraSlots[1].slotId, 'node:35');
    assert.equal(dsAn.loraSlots[0].title, '角色 LoRA');
    assert.equal(dsAn.loraSlots[1].title, '画风 LoRA');
    assert.equal(dsAn.canMergeSlots, true);
    assert.equal(dsAn.rows.length, 2);

    // Slot mode: edit #35 only, keep #12 intact (both cleared to passthrough, native LoraLoader chains spliced)
    const slotInj = wf.injectWorkflow(dualSerial, dsAn, {
      loraMode: 'slot',
      activeLoraSlotId: 'node:35',
      rows: [{ id: 'style_c.safetensors', w: 0.5, on: true }],
      slotRows: {
        'node:12': [{ id: 'char_a.safetensors', w: 0.85, on: true }],
        'node:35': [{ id: 'style_b.safetensors', w: 0.6, on: true }],
      },
      seed: 100,
      lockSeed: true,
      loraUseBackslash: false,
    });
    assert.equal(slotInj.modifiedApi['12'].inputs.text, '');
    assert.equal(slotInj.modifiedApi['35'].inputs.text, '');
    const slot12Chain = Object.values(slotInj.modifiedApi).filter((n) => n?._meta?.strata_native_bypass_for === '12');
    const slot35Chain = Object.values(slotInj.modifiedApi).filter((n) => n?._meta?.strata_native_bypass_for === '35');
    assert.equal(slot12Chain.length, 1);
    assert.equal(slot12Chain[0].inputs.lora_name, 'char_a.safetensors');
    assert.equal(slot12Chain[0].inputs.strength_model, 0.85);
    assert.equal(slot35Chain.length, 1);
    assert.equal(slot35Chain[0].inputs.lora_name, 'style_c.safetensors');
    assert.equal(slot35Chain[0].inputs.strength_model, 0.5);
    // Round-trip on slot-mode output must still see exactly 2 slots (node:12, node:35)
    const dsRt = wf.analyzeWorkflow(slotInj.modifiedApi);
    assert.equal(dsRt.loraSlots?.length, 2, 'Round-trip dual slot output must preserve 2 slots');
    assert.equal(dsRt.loraSlots[0].slotId, 'node:12');
    assert.equal(dsRt.loraSlots[1].slotId, 'node:35');

    // Merged mode: write combined native chain after #35, clear #12 with no chain
    const mergedInj = wf.injectWorkflow(dualSerial, dsAn, {
      loraMode: 'merged',
      rows: [
        { id: 'char_a.safetensors', w: 0.9, on: true },
        { id: 'style_c.safetensors', w: 0.5, on: true },
      ],
      seed: 100,
      lockSeed: true,
      loraUseBackslash: false,
    });
    assert.equal(mergedInj.modifiedApi['12'].inputs.text, '');
    assert.equal(mergedInj.modifiedApi['12'].inputs.loras.__value__.length, 0);
    assert.equal(mergedInj.modifiedApi['35'].inputs.text, '');
    assert.equal(mergedInj.modifiedApi['35'].inputs.loras.__value__.length, 0);
    const merged12Chain = Object.values(mergedInj.modifiedApi).filter((n) => n?._meta?.strata_native_bypass_for === '12');
    const merged35Chain = Object.values(mergedInj.modifiedApi).filter((n) => n?._meta?.strata_native_bypass_for === '35');
    assert.equal(merged12Chain.length, 0, 'Upstream slot must have no native chain in merged mode');
    assert.equal(merged35Chain.length, 2, 'Primary slot must hold the 2 merged native loaders');
    assert.equal(merged35Chain[0].inputs.lora_name, 'char_a.safetensors');
    assert.equal(merged35Chain[1].inputs.lora_name, 'style_c.safetensors');

    // Mixed serial: Power Lora Loader -> HanaLoRAManager
    const mixedSerial = {
      '1': { class_type: 'UNETLoader', inputs: { unet_name: 'moss.safetensors' } },
      '2': { class_type: 'CLIPLoader', inputs: { clip_name: 'clip.safetensors' } },
      '3': { class_type: 'VAELoader', inputs: { vae_name: 'vae.safetensors' } },
      '12': {
        class_type: 'Power Lora Loader (rgthree)',
        _meta: { title: '角色' },
        inputs: {
          model: ['1', 0],
          clip: ['2', 0],
          lora_1: { on: true, lora: 'char_mix.safetensors', strength: 0.8 },
        },
      },
      '35': {
        class_type: 'HanaLoRAManager',
        _meta: { title: '画风' },
        inputs: {
          model: ['12', 0],
          clip: ['12', 1],
          stack: JSON.stringify({ n: 'StyleStack', rows: [{ id: 'style_mix.safetensors', w: 0.5, on: true }] }),
        },
      },
      '5': { class_type: 'CLIPTextEncode', inputs: { clip: ['35', 1], text: 'mix' } },
      '8': { class_type: 'KSampler', inputs: { model: ['35', 0], positive: ['5', 0], negative: ['5', 0], seed: 1 } },
      '9': { class_type: 'VAEDecode', inputs: { samples: ['8', 0], vae: ['3', 0] } },
      '10': { class_type: 'SaveImage', inputs: { images: ['9', 0], filename_prefix: 'mix' } },
    };
    const mxAn = wf.analyzeWorkflow(mixedSerial);
    assert.equal(mxAn.loraSlots?.length, 2);
    assert.equal(mxAn.canMergeSlots, true);
    const mxMerged = wf.injectWorkflow(mixedSerial, mxAn, {
      loraMode: 'merged',
      rows: mxAn.rows,
      seed: 2,
      lockSeed: true,
      loraUseBackslash: false,
    });
    assert.equal(mxMerged.modifiedApi['12'].inputs.lora_1, undefined, 'Upstream Power Lora Loader should be cleared in merged mode');
    const mxStack = JSON.parse(mxMerged.modifiedApi['35'].inputs.stack);
    assert.equal(mxStack.rows.length, 0, 'Primary HanaLoRAManager should be cleared to passthrough');
    const mxChain = Object.values(mxMerged.modifiedApi).filter((n) => n?._meta?.strata_native_bypass_for === '35');
    assert.equal(mxChain.length, 2, 'Primary HanaLoRAManager should have 2 native loaders spliced downstream');

    // Branched (non-serial) dual managers
    const branched = {
      '1': { class_type: 'UNETLoader', inputs: { unet_name: 'krea2.safetensors' } },
      '2': { class_type: 'CLIPLoader', inputs: { clip_name: 'clip.safetensors' } },
      '3': { class_type: 'VAELoader', inputs: { vae_name: 'vae.safetensors' } },
      '12': {
        class_type: 'Power Lora Loader (rgthree)',
        inputs: { model: ['1', 0], clip: ['2', 0], lora_1: { on: true, lora: 'a.safetensors', strength: 0.7 } },
      },
      '35': {
        class_type: 'Power Lora Loader (rgthree)',
        inputs: { model: ['1', 0], clip: ['2', 0], lora_1: { on: true, lora: 'b.safetensors', strength: 0.4 } },
      },
      '5': { class_type: 'CLIPTextEncode', inputs: { clip: ['2', 0], text: 'branch' } },
      '8': { class_type: 'KSampler', inputs: { model: ['12', 0], positive: ['5', 0], negative: ['5', 0], seed: 1 } },
      '9': { class_type: 'KSampler', inputs: { model: ['35', 0], positive: ['5', 0], negative: ['5', 0], seed: 1 } },
      '10': { class_type: 'VAEDecode', inputs: { samples: ['8', 0], vae: ['3', 0] } },
      '11': { class_type: 'SaveImage', inputs: { images: ['10', 0], filename_prefix: 'br' } },
    };
    const brAn = wf.analyzeWorkflow(branched);
    assert.equal(brAn.loraSlots?.length, 2);
    assert.equal(brAn.canMergeSlots, false, 'Non-serial branched managers must disable merged takeover');

    // resolveEffectiveMultiSlotRows
    const eff = wf.resolveEffectiveMultiSlotRows(dsAn, {
      loraMode: 'slot',
      activeLoraSlotId: 'node:35',
      rows: [{ id: 'style_new.safetensors', w: 0.4, on: true }],
      slotRows: { 'node:12': [{ id: 'char_a.safetensors', w: 0.9, on: true }] },
    });
    assert.equal(eff.length, 2);
    assert.equal(eff[0].id, 'char_a.safetensors');
    assert.equal(eff[1].id, 'style_new.safetensors');
    console.log('PASS: multi-slot LoRA managers (serial, mixed, branched, slot & merged injection)');
  }

  // 15. Image metadata parser (PNG tEXt/iTXt/zTXt + WebP EXIF)
  {
    const gMod = path.resolve('.tmp-test-gallery-meta.mjs');
    await esbuild.build({
      entryPoints: [path.resolve('src/server/gallery.ts')],
      bundle: true,
      platform: 'node',
      format: 'esm',
      outfile: gMod,
      logLevel: 'silent',
    });
    try {
      const gal = await import(pathToFileURL(gMod).href + '?t=' + Date.now());
      const wfJson = makeKrea2Fixture();
      wfJson['1'] = { class_type: 'UNETLoader', inputs: { unet_name: 'krea2.safetensors' } };
      const wfStr = JSON.stringify(wfJson);
      const uiStr = JSON.stringify({ nodes: [{ id: 1 }], links: [] });

      // 15a. PNG with tEXt prompt + workflow
      const pngText = Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        pngChunk('IHDR', (() => { const b = Buffer.alloc(13); b.writeUInt32BE(640, 0); b.writeUInt32BE(960, 4); b[8] = 8; b[9] = 2; return b; })()),
        pngChunk('tEXt', Buffer.concat([Buffer.from('prompt\0', 'latin1'), Buffer.from(wfStr, 'utf-8')])),
        pngChunk('tEXt', Buffer.concat([Buffer.from('workflow\0', 'latin1'), Buffer.from(uiStr, 'utf-8')])),
        pngChunk('IEND', Buffer.alloc(0)),
      ]);
      const m1 = gal.extractComfyMetadataFromBuffer(pngText, 'test_text.png');
      assert.equal(m1.format, 'png');
      assert.equal(m1.width, 640);
      assert.equal(m1.height, 960);
      assert.ok(m1.promptGraph);
      assert.ok(m1.uiWorkflow);
      const r1 = gal.buildComfyMetadataReport({ ...m1, filename: 'test_text.png' });
      assert.equal(r1.hasApiWorkflow, true);
      assert.equal(r1.positivePrompt, 'initial krea2 prompt');
      assert.ok(r1.loraString.includes('<lora:base_style:0.80>'));
      assert.ok(r1.models.some((m) => m.name === 'krea2.safetensors'));

      // 15b. PNG with compressed iTXt prompt
      const compPrompt = zlib.deflateSync(Buffer.from(wfStr, 'utf-8'));
      const itxtPayload = Buffer.concat([
        Buffer.from('prompt\0', 'latin1'),
        Buffer.from([1, 0]),
        Buffer.from('\0\0', 'latin1'),
        compPrompt,
      ]);
      const pngItxt = Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        pngChunk('IHDR', (() => { const b = Buffer.alloc(13); b.writeUInt32BE(512, 0); b.writeUInt32BE(512, 4); b[8] = 8; b[9] = 2; return b; })()),
        pngChunk('iTXt', itxtPayload),
        pngChunk('IEND', Buffer.alloc(0)),
      ]);
      const m2 = gal.extractComfyMetadataFromBuffer(pngItxt, 'test_itxt.png');
      assert.ok(m2.promptGraph, 'Compressed iTXt prompt chunk must be inflated and parsed');

      // 15c. PNG with zTXt prompt
      const ztxtPayload = Buffer.concat([
        Buffer.from('prompt\0', 'latin1'),
        Buffer.from([0]),
        compPrompt,
      ]);
      const pngZtxt = Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        pngChunk('IHDR', (() => { const b = Buffer.alloc(13); b.writeUInt32BE(512, 0); b.writeUInt32BE(512, 4); b[8] = 8; b[9] = 2; return b; })()),
        pngChunk('zTXt', ztxtPayload),
        pngChunk('IEND', Buffer.alloc(0)),
      ]);
      const m3 = gal.extractComfyMetadataFromBuffer(pngZtxt, 'test_ztxt.png');
      assert.ok(m3.promptGraph, 'zTXt prompt chunk must be inflated and parsed');

      // 15d. WebP with EXIF Prompt JSON
      const exifPayload = Buffer.from(`Exif\0\0Prompt:${wfStr}`, 'utf-8');
      const padByte = exifPayload.length % 2 === 1 ? Buffer.from([0]) : Buffer.alloc(0);
      const exifLen = Buffer.alloc(4);
      exifLen.writeUInt32LE(exifPayload.length, 0);
      const riffBody = Buffer.concat([Buffer.from('WEBP', 'ascii'), Buffer.from('EXIF', 'ascii'), exifLen, exifPayload, padByte]);
      const riffLen = Buffer.alloc(4);
      riffLen.writeUInt32LE(riffBody.length, 0);
      const webpBuf = Buffer.concat([Buffer.from('RIFF', 'ascii'), riffLen, riffBody]);
      const m4 = gal.extractComfyMetadataFromBuffer(webpBuf, 'test.webp');
      assert.equal(m4.format, 'webp');
      assert.ok(m4.promptGraph, 'WebP EXIF Prompt JSON must be parsed');

      console.log('PASS: image metadata parser (PNG tEXt/iTXt/zTXt + WebP EXIF)');
    } finally {
      if (fs.existsSync(gMod)) fs.unlinkSync(gMod);
    }
  }

  console.log('ALL WORKFLOW TESTS PASSED');
} finally {
  if (fs.existsSync(tmpMod)) fs.unlinkSync(tmpMod);
}
