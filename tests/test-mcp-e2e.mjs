import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn } from 'node:child_process';

// Minimal CRC32 + PNG generator so tests run anywhere without local user fixtures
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
  ihdr[8] = 8;
  ihdr[9] = 2;
  const stride = 1 + width * 3;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const rowOff = y * stride;
    raw[rowOff] = 0;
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

const PKG_VERSION = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf-8')).version;

const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), 'strata-e2e-data-'));
const tmpWs = fs.mkdtempSync(path.join(os.tmpdir(), 'strata-e2e-ws-'));

// Seed synthetic workspace fixtures
const krea2Wf = {
  '1': { class_type: 'UNETLoader', inputs: { unet_name: 'krea2.safetensors' } },
  '2': { class_type: 'CLIPLoader', inputs: { clip_name: 'clip.safetensors' } },
  '3': { class_type: 'VAELoader', inputs: { vae_name: 'vae.safetensors' } },
  '130': {
    class_type: 'Lora Loader (LoraManager)',
    inputs: {
      model: ['1', 0],
      clip: ['2', 0],
      text: '<lora:sample_a:0.80> <lora:sample_b:0.50>',
      loras: {
        __value__: [
          { name: 'sample_a.safetensors', strength: 0.8, active: true },
          { name: 'sample_b.safetensors', strength: 0.5, active: true },
        ],
      },
    },
  },
  '86': { class_type: 'WeiLinPromptUIWithoutLora', inputs: { clip: ['130', 1], positive: 'sample prompt' } },
  '91': { class_type: 'Seed (rgthree)', inputs: { seed: 424242 } },
  '79': { class_type: 'KSampler', inputs: { model: ['130', 0], positive: ['86', 0], negative: ['86', 0], seed: ['91', 0] } },
  '97': { class_type: 'VAEDecode', inputs: { samples: ['79', 0], vae: ['3', 0] } },
  '81': { class_type: 'PreviewImage', inputs: { images: ['97', 0] } },
  '95': { class_type: 'LatentUpscaleBy', inputs: { samples: ['79', 0], scale_by: 1.5 } },
  '83': { class_type: 'KSampler', inputs: { model: ['130', 0], positive: ['86', 0], negative: ['86', 0], latent_image: ['95', 0], seed: ['91', 0] } },
  '96': { class_type: 'VAEDecode', inputs: { samples: ['83', 0], vae: ['3', 0] } },
  '88': { class_type: 'SaveImage', inputs: { images: ['96', 0], filename_prefix: 'sample' } },
};
const mossWf = {
  '1': { class_type: 'UNETLoader', inputs: { unet_name: 'moss.safetensors' } },
  '2': { class_type: 'CLIPLoader', inputs: { clip_name: 'clip.safetensors' } },
  '3': { class_type: 'VAELoader', inputs: { vae_name: 'vae.safetensors' } },
  '99': {
    class_type: 'HanaLoRAManager',
    inputs: {
      model: ['1', 0],
      clip: ['2', 0],
      stack: JSON.stringify({ n: 'SampleMoss', rows: [{ id: 'Moss/demo.safetensors', w: 0.7, on: true }] }),
    },
  },
  '5': { class_type: 'CLIPTextEncode', inputs: { clip: ['99', 1], text: 'moss demo prompt' } },
  '8': { class_type: 'KSampler', inputs: { model: ['99', 0], positive: ['5', 0], negative: ['5', 0], seed: 101 } },
  '9': { class_type: 'VAEDecode', inputs: { samples: ['8', 0], vae: ['3', 0] } },
  '10': { class_type: 'SaveImage', inputs: { images: ['9', 0], filename_prefix: 'moss' } },
};
const chainWf = {
  '1': { class_type: 'UNETLoader', inputs: { unet_name: 'moss.safetensors' } },
  '2': { class_type: 'CLIPLoader', inputs: { clip_name: 'clip.safetensors' } },
  '3': { class_type: 'VAELoader', inputs: { vae_name: 'vae.safetensors' } },
  '400': { class_type: 'LoraLoaderModelOnly', inputs: { model: ['1', 0], lora_name: 'demo.safetensors', strength_model: 0.6 } },
  '5': { class_type: 'CLIPTextEncode', inputs: { clip: ['2', 0], text: 'chain prompt' } },
  '8': { class_type: 'KSampler', inputs: { model: ['400', 0], positive: ['5', 0], negative: ['5', 0], seed: 202 } },
  '9': { class_type: 'VAEDecode', inputs: { samples: ['8', 0], vae: ['3', 0] } },
  '10': { class_type: 'SaveImage', inputs: { images: ['9', 0], filename_prefix: 'chain' } },
};

const sampleKrea2Path = path.join(tmpWs, '工作流', 'krea2', 'sample_krea2.json');
fs.mkdirSync(path.dirname(sampleKrea2Path), { recursive: true });
fs.writeFileSync(sampleKrea2Path, JSON.stringify(krea2Wf), 'utf-8');

const dualLoraWf = {
  '1': { class_type: 'UNETLoader', inputs: { unet_name: 'krea2.safetensors' } },
  '2': { class_type: 'CLIPLoader', inputs: { clip_name: 'clip.safetensors' } },
  '3': { class_type: 'VAELoader', inputs: { vae_name: 'vae.safetensors' } },
  '12': {
    class_type: 'Lora Loader (LoraManager)',
    _meta: { title: '角色 LoRA' },
    inputs: {
      model: ['1', 0],
      clip: ['2', 0],
      text: '<lora:char_demo:0.90>',
      loras: { __value__: [{ name: 'char_demo.safetensors', strength: 0.9, active: true }] },
    },
  },
  '35': {
    class_type: 'Lora Loader (LoraManager)',
    _meta: { title: '画风 LoRA' },
    inputs: {
      model: ['12', 0],
      clip: ['12', 1],
      text: '<lora:style_demo:0.55>',
      loras: { __value__: [{ name: 'style_demo.safetensors', strength: 0.55, active: true }] },
    },
  },
  '5': { class_type: 'CLIPTextEncode', inputs: { clip: ['35', 1], text: 'dual lora prompt' } },
  '8': { class_type: 'KSampler', inputs: { model: ['35', 0], positive: ['5', 0], negative: ['5', 0], seed: 303 } },
  '9': { class_type: 'VAEDecode', inputs: { samples: ['8', 0], vae: ['3', 0] } },
  '10': { class_type: 'SaveImage', inputs: { images: ['9', 0], filename_prefix: 'dual' } },
};
const sampleDualLoraPath = path.join(tmpWs, '工作流', 'krea2', 'sample_dual_lora.json');
fs.writeFileSync(sampleDualLoraPath, JSON.stringify(dualLoraWf), 'utf-8');

fs.mkdirSync(path.join(tmpWs, '工作流', 'moss'), { recursive: true });
fs.writeFileSync(path.join(tmpWs, '工作流', 'moss', 'sample_moss.json'), JSON.stringify(mossWf), 'utf-8');
fs.writeFileSync(path.join(tmpWs, '工作流', 'moss', 'sample_chain.json'), JSON.stringify(chainWf), 'utf-8');

const outDir = path.join(tmpWs, 'comfyui-outputs');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(
  path.join(outDir, 'sample_20261228_001.png'),
  makeSyntheticPng({ width: 800, height: 600, promptJson: JSON.stringify(krea2Wf) }),
);

const atlasCatDir = path.join(tmpWs, '构图图鉴', '01-composition-logic');
fs.mkdirSync(atlasCatDir, { recursive: true });
fs.writeFileSync(path.join(atlasCatDir, '001-三分法构图.png'), makeSyntheticPng({ width: 800, height: 600 }));
fs.writeFileSync(path.join(atlasCatDir, '003-黄金螺旋构图.png'), makeSyntheticPng({ width: 800, height: 600 }));

// Seed synthetic .tmp pre-vis artifacts + preview PNG
const previsImgDir = path.join(outDir, '3d_previews');
fs.mkdirSync(previsImgDir, { recursive: true });
const previsPngPath = path.join(previsImgDir, 'sample_v1_preview.png');
fs.writeFileSync(previsPngPath, makeSyntheticPng({ width: 640, height: 360 }));

const tmpPrevisDir = path.join(tmpWs, '.tmp');
fs.mkdirSync(tmpPrevisDir, { recursive: true });
fs.writeFileSync(
  path.join(tmpPrevisDir, 'sample_v1_spec.json'),
  JSON.stringify({ width: 1280, height: 720, projA: 'rect_2pt', fov: 45, pitch: 2, objects: [{ name: 'hana', type: 'human' }] }),
);
fs.writeFileSync(
  path.join(tmpPrevisDir, 'sample_v1_layout.json'),
  JSON.stringify({
    canvas: { width: 1280, height: 720 },
    composition_summary: 'Synthetic 3D composition summary',
    camera: { projection: 'rect_2pt', equiv_focal_mm: 43, height_m: 1.2 },
    topology_warnings: [],
    rendered_png: previsPngPath,
    rendered_passes: { standard: previsPngPath },
  }),
);
fs.writeFileSync(
  path.join(tmpPrevisDir, 'sample_v1_spatial_draft.json'),
  JSON.stringify({
    width: 1280,
    height: 720,
    summary: { canvas: 'single', palette: ['cobalt', 'ivory'], meta: ['wide shot'], caption: 'Synthetic draft caption' },
    items: [{ label: 'character', name: 'hana', bbox: [320, 240, 520, 640], caption: 'main subject' }],
  }),
);
fs.writeFileSync(path.join(tmpPrevisDir, 'sample_v1_spatial_prompt.txt'), 'Synthetic final spatial prompt text');
fs.writeFileSync(path.join(tmpPrevisDir, 'sample_v1_submit.json'), JSON.stringify({ prompt_id: 'previs-e2e-pid-001' }));

const serverPath = path.resolve('dist/server.mjs');
const child = spawn(
  'node',
  [serverPath, '--data-dir', tmpData, '--workspace-dir', tmpWs, '--web-port', '0', '--no-comfy-ws', '--client-id', 'strata-test-e2e'],
  { stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, STRATA_DELETE_PERMANENT: '1', STRATA_TEST_HOME: tmpData } },
);

let stderr = '';
let webUrl = '';
child.stderr.on('data', (d) => {
  const txt = d.toString();
  stderr += txt;
  const m = txt.match(/STRATA_WEB_READY=(http:\/\/\S+)/);
  if (m) webUrl = m[1];
});

let buf = '';
const pending = new Map();
child.stdout.on('data', (chunk) => {
  buf += chunk.toString('utf-8');
  let idx;
  while ((idx = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (!line) continue;
    const msg = JSON.parse(line);
    if (msg.id !== undefined && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(JSON.stringify(msg.error)));
      else resolve(msg.result);
    }
  }
});

let nextId = 1;
function rpc(method, params = {}) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timeout waiting for ${method}`)), 12000);
    pending.set(id, {
      resolve: (v) => { clearTimeout(timer); resolve(v); },
      reject: (e) => { clearTimeout(timer); reject(e); },
    });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
}

try {
  // 1. Initialize
  const initRes = await rpc('initialize', {
    protocolVersion: '2024-11-05',
    capabilities: {},
    clientInfo: { name: 'e2e-test', version: '1.0.0' },
  });
  assert.equal(initRes.serverInfo.name, 'strata-studio');
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
  console.log('PASS: initialize');

  // 2. Tools list & metadata check
  const toolsRes = await rpc('tools/list');
  const openTool = toolsRes.tools.find((t) => t.name === 'open_lora_studio');
  assert.ok(openTool, 'open_lora_studio must exist');
  assert.equal(openTool._meta?.ui?.resourceUri, 'ui://strata-studio/app.html');
  const eps = openTool._meta?.['com.google.antigravity/ui']?.entrypoints || [];
  assert.ok(eps.some((e) => e.type === 'aux_pane' && e.hideFloatingComposer === true));
  assert.ok(eps.some((e) => e.type === 'global'));

  const appTools = toolsRes.tools.filter((t) => t.name.startsWith('app_'));
  assert.ok(appTools.length >= 8);
  for (const t of appTools) {
    assert.deepEqual(t._meta?.ui?.visibility, ['app'], `${t.name} must be app-only`);
  }
  for (const required of ['app_pick_directory', 'app_get_live_status', 'app_list_directories', 'app_web_control', 'app_list_gallery', 'app_save_image_as', 'app_copy_image', 'app_restart_server', 'app_get_previs_pipeline', 'app_read_clipboard', 'app_delete_gallery_item', 'app_delete_runs_batch', 'app_delete_gallery_batch', 'app_get_skill_status', 'app_install_skill', 'app_check_plugin_update', 'app_update_plugin', 'app_inspect_image_metadata', 'app_copy_workflow_file']) {
    assert.ok(appTools.some((t) => t.name === required), `${required} must be registered`);
  }
  const reportPrevisTool = toolsRes.tools.find((t) => t.name === 'report_previs_stage');
  assert.ok(reportPrevisTool, 'report_previs_stage must be registered');
  assert.notDeepEqual(reportPrevisTool._meta?.ui?.visibility, ['app'], 'report_previs_stage must be model-visible');
  console.log(`PASS: tools/list (${toolsRes.tools.length} tools, ${appTools.length} app-only)`);

  // 3. Resources list & read
  const resList = await rpc('resources/list');
  assert.ok(resList.resources.some((r) => r.uri === 'ui://strata-studio/app.html'));
  const readRes = await rpc('resources/read', { uri: 'ui://strata-studio/app.html' });
  const item = readRes.contents[0];
  assert.equal(item.mimeType, 'text/html;profile=mcp-app');
  assert.ok(item.text.includes('data:font/ttf;base64,'), 'Saira font should be embedded');
  assert.ok(item.text.includes('STRATA Studio'), 'App HTML should contain STRATA Studio');
  for (const marker of ['btn-attach-wf', 'btn-attach-preset', 'btn-pick-ws', 'btn-pick-out', 'data-ract="attach"', 'global-run-bar', 'btn-global-run-detail', '当前无运行中工作流', 'dlg-dir-browser', 'btn-web-open', 'btn-refresh', 'btn-restart', 'STRATA_BUILD:', 'split-lora', 'split-comp', 'ef-splitter', 'btn-cmp-sync', 'btn-cmp-fit', 'btn-prev-fit', 'btn-prev-saveas', 'btn-prev-copyimg', 'ef-vp-stage', 'ef-ico-on', 'ef-ico-off', 'cmp-sync-label', 'popover="manual"', 'grb-actions', 'btn-global-run-abort', 'btn-flow-abort', 'run-thumb-abort', 'data-ract="abort"', 'attached-bar', 'btn-att-clear', 'data-attach-wf', 'data-attach-hist', 'split-runs-v', 'ef-splitter-h', 'runs-pane-header', 'runs-pane-body', 'btn-collapse-compare', 'btn-collapse-gallery', 'pane-collapse-btn', 'is-compare-collapsed', 'is-gallery-collapsed', 'btn-runs-batch', 'btn-gallery-batch', 'runs-batch-bar', 'gallery-batch-bar', 'btn-runs-batch-del', 'btn-gallery-batch-del', 'data-gact="fullpass"', 'flow-previs-pane', 'split-flow', 'neg-prompt-input', 'btn-pos-copy', 'btn-neg-copy', 'btn-prompt-copy-all', 'btn-pos-paste', 'btn-pos-clear', 'btn-neg-paste', 'btn-neg-clear', 'data-gact="delete"', '--ef-contour', 'data:image/svg+xml;base64,', 'btn-toggle-previs', 'skill-settings-box', 'btn-skill-install', 'btn-skill-copy-url', 'set-skill-status', 'previs-install-card', 'gallery-strip', 'gallery-date-chips', 'dd-gallery-date', 'data-gact="capture"', 'data-gact="saveas"', 'data-gact="copyimg"', 'runs-density', 'gallery-density', 'density-btn', 'maxWidth', `SETTINGS · v${PKG_VERSION}`, 'brand-version', 'btn-update', 'update-dot', 'dlg-update', 'btn-upd-check', 'btn-upd-run', 'update-settings-box', `v${PKG_VERSION}`, 'lora-slot-bar', 'lora-slot-chips', 'lora-slot-hint', 'lib-in-stack', 'lib-lbl-hover', 'ef-dd-del', 'data-act="replace"', 'data-lib-replace', 'btn-runs-refresh', 'global-drop-overlay', 'dlg-meta', 'card-hover-menu', 'cmp-count-group', 'dd-cmp-c', 'dd-cmp-d', 'aria-expanded="true"', 'data-hover-menu="capture"', 'data-hover-menu="copy"']) {
    assert.ok(item.text.includes(marker), `App HTML should contain ${marker}`);
  }
  assert.ok(!item.text.includes('--ef-topo-bg'), 'App HTML should not contain legacy --ef-topo-bg');
  assert.ok(
    item.text.includes('复制图片元数据') || item.text.includes('\\u590D\\u5236\\u56FE\\u7247\\u5143\\u6570\\u636E'),
    'App HTML should contain 复制图片元数据 label (raw or esbuild-escaped)',
  );
  assert.ok(
    item.text.includes('按配置跑图') || item.text.includes('\\u6309\\u914D\\u7F6E\\u8DD1\\u56FE'),
    'App HTML should contain 按配置跑图 label',
  );
  assert.ok(
    item.text.includes('加入队列') || item.text.includes('\\u52A0\\u5165\\u961F\\u5217'),
    'App HTML should contain 加入队列 label',
  );
  assert.ok(!item.text.includes('getCardThumbUri'), 'Client-side canvas getCardThumbUri should be removed');
  assert.ok(item.text.includes('is-dragging') && item.text.includes('pointer-events: none'), 'Drag pause styles should be present');
  console.log(`PASS: resources/read (${(item.text.length / 1024).toFixed(1)} KiB)`);

  // 4. Call open_lora_studio with {} and with { mode: 'flow', preferLive: true }
  const openRes = await rpc('tools/call', { name: 'open_lora_studio', arguments: {} });
  assert.ok(!openRes.isError);
  assert.ok(openRes.content[0].text.includes('STRATA Studio ready'));
  const openFlowRes = await rpc('tools/call', {
    name: 'open_lora_studio',
    arguments: { mode: 'flow', preferLive: true },
  });
  assert.ok(!openFlowRes.isError);
  assert.equal(openFlowRes.structuredContent.navigation?.mode, 'flow');
  assert.equal(openFlowRes.structuredContent.navigation?.preferLive, true);
  console.log('PASS: open_lora_studio({} & mode=flow preferLive)');

  // 5. Call app_bootstrap
  const bootRes = await rpc('tools/call', { name: 'app_bootstrap', arguments: {} });
  assert.ok(!bootRes.isError);
  assert.ok(bootRes.structuredContent.presetLibrary.presets.length >= 1);
  assert.ok(bootRes.structuredContent.workflows.length >= 3);
  assert.equal(bootRes.structuredContent.version, PKG_VERSION, 'app_bootstrap version must match package.json');
  assert.match(bootRes.structuredContent.diskBuildId || '', /^[a-f0-9]{8}$/, 'diskBuildId must be an 8-char hex string');
  console.log(`PASS: app_bootstrap (${bootRes.structuredContent.workflows.length} workspace workflows)`);

  // 6. Call app_load_workflow on synthetic Krea2 workflow
  const loadRes = await rpc('tools/call', {
    name: 'app_load_workflow',
    arguments: { workflowPath: sampleKrea2Path },
  });
  assert.ok(!loadRes.isError);
  assert.equal(loadRes.structuredContent.activeWorkflow.loraStrategy, 'lora-manager');
  assert.ok(loadRes.structuredContent.draft.rows.length > 0);
  console.log(`PASS: app_load_workflow (loaded ${loadRes.structuredContent.draft.rows.length} LoRAs)`);

  // 6b. Multi-slot dual LoRA manager load & merged sync persistence
  const dualLoad = await rpc('tools/call', {
    name: 'app_load_workflow',
    arguments: { workflowPath: sampleDualLoraPath },
  });
  assert.ok(!dualLoad.isError);
  assert.equal(dualLoad.structuredContent.activeWorkflow.loraSlots?.length, 2);
  assert.equal(dualLoad.structuredContent.activeWorkflow.canMergeSlots, true);
  assert.equal(dualLoad.structuredContent.draft.loraMode, 'slot');
  assert.ok(dualLoad.structuredContent.draft.slotRows?.['node:12']?.length === 1);
  assert.ok(dualLoad.structuredContent.draft.slotRows?.['node:35']?.length === 1);
  await rpc('tools/call', {
    name: 'app_sync_draft',
    arguments: {
      presetName: 'Merged Dual Test',
      rows: [
        { id: 'char_demo.safetensors', w: 0.9, on: true },
        { id: 'style_demo.safetensors', w: 0.55, on: true },
      ],
      loraMode: 'merged',
      activeLoraSlotId: 'node:35',
      slotRows: dualLoad.structuredContent.draft.slotRows,
      prompt: 'dual lora prompt',
      seed: 303,
      lockSeed: true,
      sweepTargetId: 'style_demo.safetensors',
      sweepWeights: '0.3, 0.5',
    },
  });
  const bootDual = await rpc('tools/call', { name: 'app_bootstrap', arguments: {} });
  assert.equal(bootDual.structuredContent.draft.loraMode, 'merged');
  assert.equal(bootDual.structuredContent.activeWorkflow.loraSlots?.length, 2);
  // Restore single-slot Krea2 for subsequent tests
  await rpc('tools/call', { name: 'app_load_workflow', arguments: { workflowPath: sampleKrea2Path } });
  console.log('PASS: dual LoRA manager slots (load, slotRows, merged sync persistence)');

  // 7. list_compositions (curated + playbooks)
  const compListRes = await rpc('tools/call', {
    name: 'list_compositions',
    arguments: { compositionId: 'rule-of-thirds' },
  });
  assert.ok(!compListRes.isError);
  const thirds = compListRes.structuredContent.compositions[0];
  assert.equal(thirds.id, 'rule-of-thirds');
  assert.equal(thirds.playbooks.length, 5);
  console.log('PASS: list_compositions (rule-of-thirds has 5 playbooks)');

  // 8. app_get_composition_data (synthetic local atlas scan)
  const compDataRes = await rpc('tools/call', { name: 'app_get_composition_data', arguments: {} });
  assert.ok(!compDataRes.isError);
  const { compositions, atlas } = compDataRes.structuredContent;
  assert.equal(compositions.length, 16);
  assert.ok(atlas.total >= 2, `Expected >=2 synthetic atlas images, got ${atlas.total}`);
  assert.ok(atlas.categories.length >= 1);
  console.log(`PASS: app_get_composition_data (16 curated, ${atlas.total} atlas images)`);

  // 9. app_get_atlas_image (valid load + WebP thumb + path traversal rejection)
  const imgOk = await rpc('tools/call', {
    name: 'app_get_atlas_image',
    arguments: { path: '01-composition-logic/001-三分法构图.png' },
  });
  assert.ok(!imgOk.isError);
  assert.ok(imgOk.structuredContent.dataUri.startsWith('data:image/png;base64,'));

  const imgThumb = await rpc('tools/call', {
    name: 'app_get_atlas_image',
    arguments: { path: '01-composition-logic/001-三分法构图.png', maxWidth: 400 },
  });
  assert.ok(!imgThumb.isError);
  assert.equal(imgThumb.structuredContent.isThumb, true);
  assert.ok(imgThumb.structuredContent.dataUri.startsWith('data:image/webp;base64,'));
  assert.ok(imgThumb.structuredContent.dataUri.length < imgOk.structuredContent.dataUri.length);

  const imgBad = await rpc('tools/call', {
    name: 'app_get_atlas_image',
    arguments: { path: '../../Windows/win.ini' },
  });
  assert.equal(imgBad.isError, true, 'Path traversal must be rejected');
  console.log('PASS: app_get_atlas_image (valid PNG, WebP thumb, traversal blocked)');

  // 10. app_add_exemplar / app_delete_exemplar / app_toggle_atlas_star
  const addEx = await rpc('tools/call', {
    name: 'app_add_exemplar',
    arguments: {
      compositionId: 'rule-of-thirds',
      playbookId: 'thirds-gaze',
      title: '测试样图',
      imagePath: '01-composition-logic/001-三分法构图.png',
      note: 'E2E test',
    },
  });
  assert.ok(!addEx.isError);
  const exId = addEx.structuredContent.exemplar.id;
  assert.equal(addEx.structuredContent.userStore.exemplars.length, 1);

  const starRes = await rpc('tools/call', {
    name: 'app_toggle_atlas_star',
    arguments: { relPath: '01-composition-logic/001-三分法构图.png' },
  });
  assert.equal(starRes.structuredContent.starred, true);

  const delEx = await rpc('tools/call', { name: 'app_delete_exemplar', arguments: { id: exId } });
  assert.ok(!delEx.isError);
  assert.equal(delEx.structuredContent.userStore.exemplars.length, 0);

  // 10b. Upload exemplar via base64 imageDataUri + invalid MIME rejection
  const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const badUpload = await rpc('tools/call', {
    name: 'app_add_exemplar',
    arguments: {
      compositionId: 'rule-of-thirds',
      playbookId: 'thirds-gaze',
      title: '无效上传',
      imageDataUri: 'data:text/plain;base64,aGVsbG8=',
      fileName: 'bad.txt',
    },
  });
  assert.equal(badUpload.isError, true, 'Non-image data URI must be rejected');

  const okUpload = await rpc('tools/call', {
    name: 'app_add_exemplar',
    arguments: {
      compositionId: 'rule-of-thirds',
      playbookId: 'thirds-gaze',
      title: '上传测试样图',
      imageDataUri: tinyPng,
      fileName: 'uploaded_test.png',
    },
  });
  assert.ok(!okUpload.isError);
  const uploadedEx = okUpload.structuredContent.exemplar;
  assert.ok(fs.existsSync(uploadedEx.imagePath), 'Uploaded exemplar file must exist on disk');
  const readUp = await rpc('tools/call', {
    name: 'app_get_atlas_image',
    arguments: { path: uploadedEx.imagePath },
  });
  assert.ok(!readUp.isError);
  assert.ok(readUp.structuredContent.dataUri.startsWith('data:image/png;base64,'));
  await rpc('tools/call', { name: 'app_delete_exemplar', arguments: { id: uploadedEx.id } });
  fs.unlinkSync(uploadedEx.imagePath);
  console.log('PASS: exemplar add/upload/delete + atlas star');

  // 11. app_save_custom_playbook create / list / update / exemplar binding / delete
  const gsBefore = (await rpc('tools/call', {
    name: 'list_compositions',
    arguments: { compositionId: 'golden-spiral' },
  })).structuredContent.compositions[0];
  const baseCount = gsBefore.playbooks.length;

  const createPb = await rpc('tools/call', {
    name: 'app_save_custom_playbook',
    arguments: {
      compositionId: 'golden-spiral',
      title: '测试自定义螺旋',
      tags: ['电影叙事', '杂志封面'],
      ratios: ['2:3'],
      shotType: '中景',
      cameraHint: '微俯拍斜侧机位',
      placement: '外圈引导，中心双眼',
      pitfall: '不要闭环',
      promptGuide: '测试黄金螺旋构图指令。',
    },
  });
  assert.ok(!createPb.isError);
  const cpbId = createPb.structuredContent.playbook.id;
  assert.equal(createPb.structuredContent.playbook.isCustom, true);

  const gsAfterCreate = (await rpc('tools/call', {
    name: 'list_compositions',
    arguments: { compositionId: 'golden-spiral' },
  })).structuredContent.compositions[0];
  assert.equal(gsAfterCreate.playbooks.length, baseCount + 1);
  assert.ok(gsAfterCreate.playbooks.some((p) => p.id === cpbId && p.isCustom === true));

  const updatePb = await rpc('tools/call', {
    name: 'app_save_custom_playbook',
    arguments: {
      id: cpbId,
      compositionId: 'golden-spiral',
      title: '测试自定义螺旋（更新）',
      tags: ['电影叙事'],
      ratios: ['2:3', '16:9'],
      shotType: '中景',
      cameraHint: '斜侧微俯',
      placement: '多层嵌套',
      pitfall: '避免杂乱',
      promptGuide: '更新后的螺旋指令。',
    },
  });
  assert.ok(!updatePb.isError);
  assert.equal(updatePb.structuredContent.playbook.title, '测试自定义螺旋（更新）');

  const exOnCustom = await rpc('tools/call', {
    name: 'app_add_exemplar',
    arguments: {
      compositionId: 'golden-spiral',
      playbookId: cpbId,
      title: '自定义玩法测试样图',
      imagePath: '01-composition-logic/003-黄金螺旋构图.png',
    },
  });
  assert.ok(!exOnCustom.isError);
  await rpc('tools/call', { name: 'app_delete_exemplar', arguments: { id: exOnCustom.structuredContent.exemplar.id } });

  const delPb = await rpc('tools/call', { name: 'app_delete_custom_playbook', arguments: { id: cpbId } });
  assert.ok(!delPb.isError);
  const gsAfterDel = delPb.structuredContent.compositions.find((c) => c.id === 'golden-spiral');
  assert.equal(gsAfterDel.playbooks.length, baseCount);
  console.log('PASS: custom playbook create/list/update/exemplar/delete');

  // 12. app_get_run_pipeline & app_get_comfy_image traversal rejection
  const pipeAutoRes = await rpc('tools/call', { name: 'app_get_run_pipeline', arguments: {} });
  assert.ok(!pipeAutoRes.isError);
  assert.ok(Array.isArray(pipeAutoRes.structuredContent.flowOptions));
  assert.ok(pipeAutoRes.structuredContent.flowOptions.length >= 1);

  const pipeRes = await rpc('tools/call', { name: 'app_get_run_pipeline', arguments: { selectedKey: 'idle' } });
  assert.ok(!pipeRes.isError);
  const pipe = pipeRes.structuredContent.pipeline;
  assert.equal(pipe.status, 'idle');
  assert.equal(pipe.sourceKind, 'idle');
  assert.ok(pipe.totalCount > 5);
  assert.ok(pipe.nodes.some((n) => n.stage === 'sampler'));
  assert.ok(pipe.nodes.some((n) => n.stage === 'output'));

  const badComfyImg = await rpc('tools/call', {
    name: 'app_get_comfy_image',
    arguments: { filename: '../secret.png', subfolder: '', type: 'output' },
  });
  assert.equal(badComfyImg.isError, true, 'Path traversal in app_get_comfy_image must be rejected');
  console.log(`PASS: app_get_run_pipeline (auto=${pipeAutoRes.structuredContent.flowOptions.length} opts, idle=${pipe.totalCount} nodes) + app_get_comfy_image traversal blocked`);

  // 13. app_get_live_status
  const liveStatusRes = await rpc('tools/call', { name: 'app_get_live_status', arguments: {} });
  assert.ok(!liveStatusRes.isError);
  assert.equal(typeof liveStatusRes.structuredContent.active, 'boolean');
  assert.equal(typeof liveStatusRes.structuredContent.queuedCount, 'number');
  assert.ok(['idle', 'queued', 'running'].includes(liveStatusRes.structuredContent.status));
  console.log(`PASS: app_get_live_status (active=${liveStatusRes.structuredContent.active}, status=${liveStatusRes.structuredContent.status})`);

  // 13b. Safe targeted app_interrupt_run
  const safeAbortRes = await rpc('tools/call', {
    name: 'app_interrupt_run',
    arguments: { promptId: 'non-existent-e2e-prompt' },
  });
  assert.ok(!safeAbortRes.isError);
  assert.equal(safeAbortRes.structuredContent.scope, 'single');
  assert.ok(['noop', 'not_in_queue'].includes(safeAbortRes.structuredContent.action));
  console.log(`PASS: app_interrupt_run targeted safety (action=${safeAbortRes.structuredContent.action})`);

  // 14. app_list_directories + embedded Web server HTTP routes
  const dirRes = await rpc('tools/call', {
    name: 'app_list_directories',
    arguments: { path: tmpWs },
  });
  assert.ok(!dirRes.isError);
  assert.ok(Array.isArray(dirRes.structuredContent.dirs) && dirRes.structuredContent.dirs.length >= 2);

  for (let i = 0; i < 20 && !webUrl; i++) {
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.ok(webUrl.startsWith('http://127.0.0.1:'), `Expected embedded web URL, got "${webUrl}"`);

  const healthHttp = await fetch(`${webUrl}/api/health`);
  assert.equal(healthHttp.status, 200);
  const healthJson = await healthHttp.json();
  assert.equal(healthJson.ok, true);
  assert.equal(healthJson.mode, 'web');
  assert.equal(healthJson.version, PKG_VERSION);

  const rootHttp = await fetch(`${webUrl}/`);
  assert.equal(rootHttp.status, 200);
  const rootHtml = await rootHttp.text();
  assert.ok(rootHtml.includes('window.__STRATA_WEB__ = true'));
  assert.ok(rootHtml.includes('manifest.webmanifest'));

  const manifestHttp = await fetch(`${webUrl}/manifest.webmanifest`);
  assert.equal(manifestHttp.status, 200);
  const manifestJson = await manifestHttp.json();
  assert.equal(manifestJson.name, 'STRATA Studio');

  const bootHttp = await fetch(`${webUrl}/api/tool/app_bootstrap`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  assert.equal(bootHttp.status, 200);
  const bootJson = await bootHttp.json();
  assert.equal(bootJson.isError, false);
  assert.ok(Array.isArray(bootJson.structuredContent.workflows));

  const dirHttp = await fetch(`${webUrl}/api/tool/app_list_directories`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: tmpWs }),
  });
  assert.equal(dirHttp.status, 200);
  const dirJson = await dirHttp.json();
  assert.equal(dirJson.isError, false);
  assert.ok(dirJson.structuredContent.dirs.length >= 2);

  const badToolHttp = await fetch(`${webUrl}/api/tool/unknown_tool`, { method: 'POST', body: '{}' });
  assert.equal(badToolHttp.status, 404);

  const atlasOkHttp = await fetch(`${webUrl}/api/image/atlas?path=${encodeURIComponent('01-composition-logic/001-三分法构图.png')}`);
  assert.equal(atlasOkHttp.status, 200);
  assert.equal(atlasOkHttp.headers.get('content-type'), 'image/png');
  const atlasBuf = await atlasOkHttp.arrayBuffer();
  assert.ok(atlasBuf.byteLength > 1000);

  const atlasThumbHttp = await fetch(`${webUrl}/api/image/atlas?path=${encodeURIComponent('01-composition-logic/001-三分法构图.png')}&w=400`);
  assert.equal(atlasThumbHttp.status, 200);
  assert.equal(atlasThumbHttp.headers.get('content-type'), 'image/webp');
  const atlasThumbBuf = await atlasThumbHttp.arrayBuffer();
  assert.ok(atlasThumbBuf.byteLength > 0 && atlasThumbBuf.byteLength < atlasBuf.byteLength);

  const atlasDownloadHttp = await fetch(`${webUrl}/api/image/atlas?path=${encodeURIComponent('01-composition-logic/001-三分法构图.png')}&download=1`);
  assert.equal(atlasDownloadHttp.status, 200);
  assert.ok((atlasDownloadHttp.headers.get('content-disposition') || '').includes('attachment'), 'download=1 must set Content-Disposition: attachment');
  assert.equal(atlasDownloadHttp.headers.get('content-type'), 'image/png');

  const badSaveAs = await rpc('tools/call', {
    name: 'app_save_image_as',
    arguments: { imagePath: '../../Windows/win.ini' },
  });
  assert.equal(badSaveAs.isError, true, 'Traversal in app_save_image_as must be rejected');

  const badCopyImg = await rpc('tools/call', {
    name: 'app_copy_image',
    arguments: { imagePath: '../../Windows/win.ini' },
  });
  assert.equal(badCopyImg.isError, true, 'Traversal in app_copy_image must be rejected');

  const restartDryRun = await rpc('tools/call', {
    name: 'app_restart_server',
    arguments: { dryRun: true },
  });
  assert.ok(!restartDryRun.isError, 'app_restart_server dryRun should succeed');
  assert.equal(restartDryRun.structuredContent.ok, true);
  assert.equal(restartDryRun.structuredContent.dryRun, true);

  const atlasBadHttp = await fetch(`${webUrl}/api/image/atlas?path=${encodeURIComponent('../../Windows/win.ini')}`);
  assert.equal(atlasBadHttp.status, 404);
  console.log(`PASS: embedded Web server (${webUrl}: health, html, manifest, RPC, images, traversal guard)`);

  // 14b. app_web_control stop -> start lifecycle
  const stopRes = await rpc('tools/call', { name: 'app_web_control', arguments: { action: 'stop' } });
  assert.ok(!stopRes.isError);
  assert.equal(stopRes.structuredContent.webStatus.running, false);
  const startRes = await rpc('tools/call', { name: 'app_web_control', arguments: { action: 'start' } });
  assert.ok(!startRes.isError);
  assert.equal(startRes.structuredContent.webStatus.running, true);
  const restartedUrl = startRes.structuredContent.webStatus.url;
  const healthAfter = await fetch(`${restartedUrl}/api/health`);
  assert.equal(healthAfter.status, 200);
  console.log(`PASS: app_web_control lifecycle (stop -> start ${restartedUrl})`);

  // 14c. splitLora / splitComp / splitRuns / runsCols / galleryCols persistence
  const splitSave = await rpc('tools/call', {
    name: 'app_save_settings',
    arguments: { splitLora: 0.36, splitComp: 0.42, splitRuns: 0.52, runsCols: 6, galleryCols: 5 },
  });
  assert.ok(!splitSave.isError);
  assert.equal(splitSave.structuredContent.saved, true);
  assert.equal(splitSave.structuredContent.splitLora, 0.36);
  assert.equal(splitSave.structuredContent.splitComp, 0.42);
  assert.equal(splitSave.structuredContent.splitRuns, 0.52);
  assert.equal(splitSave.structuredContent.runsCols, 6);
  assert.equal(splitSave.structuredContent.galleryCols, 5);
  const bootSplit = await rpc('tools/call', { name: 'app_bootstrap', arguments: {} });
  assert.equal(bootSplit.structuredContent.splitLora, 0.36);
  assert.equal(bootSplit.structuredContent.splitComp, 0.42);
  assert.equal(bootSplit.structuredContent.splitRuns, 0.52);
  assert.equal(bootSplit.structuredContent.runsCols, 6);
  assert.equal(bootSplit.structuredContent.galleryCols, 5);
  await rpc('tools/call', { name: 'app_save_settings', arguments: { splitLora: null, splitComp: null, splitRuns: null, runsCols: null, galleryCols: null } });
  console.log('PASS: splitLora / splitComp / splitRuns / runsCols / galleryCols persistence');

  // 14c-2. compareCollapsed / galleryCollapsed persistence
  const collapseSave = await rpc('tools/call', {
    name: 'app_save_settings',
    arguments: { compareCollapsed: true, galleryCollapsed: false },
  });
  assert.ok(!collapseSave.isError);
  assert.equal(collapseSave.structuredContent.saved, true);
  assert.equal(collapseSave.structuredContent.compareCollapsed, true);
  assert.equal(collapseSave.structuredContent.galleryCollapsed, false);
  const bootCollapse = await rpc('tools/call', { name: 'app_bootstrap', arguments: {} });
  assert.equal(bootCollapse.structuredContent.compareCollapsed, true);
  assert.equal(bootCollapse.structuredContent.galleryCollapsed, false);
  await rpc('tools/call', { name: 'app_save_settings', arguments: { compareCollapsed: false, galleryCollapsed: false } });
  console.log('PASS: compareCollapsed / galleryCollapsed persistence');

  // 14c-3. splitFlow + negativePrompt sync + report_previs_stage & app_get_previs_pipeline
  const splitFlowSave = await rpc('tools/call', {
    name: 'app_save_settings',
    arguments: { splitFlow: 0.38 },
  });
  assert.equal(splitFlowSave.structuredContent.splitFlow, 0.38);
  const syncNeg = await rpc('tools/call', {
    name: 'app_sync_draft',
    arguments: {
      presetName: 'NegTest',
      rows: [],
      prompt: 'pos hello',
      negativePrompt: 'neg watermark',
      seed: 123,
      lockSeed: true,
      sweepTargetId: '',
      sweepWeights: '0.3, 0.5',
    },
  });
  assert.ok(!syncNeg.isError);
  const bootNeg = await rpc('tools/call', { name: 'app_bootstrap', arguments: {} });
  assert.equal(bootNeg.structuredContent.splitFlow, 0.38);
  assert.equal(bootNeg.structuredContent.draft.negativePrompt, 'neg watermark');
  await rpc('tools/call', { name: 'app_save_settings', arguments: { splitFlow: null } });

  const repRes = await rpc('tools/call', {
    name: 'report_previs_stage',
    arguments: {
      sessionId: 'live_e2e_01',
      title: 'E2E 实时预演',
      stage: 'frustum',
      status: 'running',
      summary: 'Rendering 3D frustum pass',
      canvasWidth: 1280,
      canvasHeight: 720,
      images: [{ label: '标准预演', pass: 'standard', path: previsPngPath }],
      promptText: 'live prompt preview',
    },
  });
  assert.ok(!repRes.isError);
  assert.equal(repRes.structuredContent.ok, true);

  const pvRes = await rpc('tools/call', {
    name: 'app_get_previs_pipeline',
    arguments: { includeLatest: true },
  });
  assert.ok(!pvRes.isError);
  assert.equal(pvRes.structuredContent.hasLivePrevis, true);
  assert.ok(pvRes.structuredContent.totalSessions >= 2, 'Expected both live and workspace previs sessions');
  const wsSessionRes = await rpc('tools/call', {
    name: 'app_get_previs_pipeline',
    arguments: { sessionId: 'ws:sample_v1' },
  });
  assert.equal(wsSessionRes.structuredContent.activeSession?.id, 'ws:sample_v1');
  assert.ok(wsSessionRes.structuredContent.activeSession?.stages.length >= 4);
  assert.equal(wsSessionRes.structuredContent.activeSession?.finalPrompt, 'Synthetic final spatial prompt text');
  console.log(`PASS: splitFlow + negativePrompt + previs pipeline (total=${pvRes.structuredContent.totalSessions})`);

  // 14c-4. app_delete_gallery_item safety & real outputDir deletion
  const badDelOutside = await rpc('tools/call', {
    name: 'app_delete_gallery_item',
    arguments: { id: 'bad:1', localPath: path.join(atlasCatDir, '001-三分法构图.png') },
  });
  assert.equal(badDelOutside.isError, true, 'Deleting file outside outputDir must be rejected');

  const delTarget = path.join(outDir, 'to_delete_e2e.png');
  fs.writeFileSync(delTarget, makeSyntheticPng({ width: 120, height: 120 }));
  const okDel = await rpc('tools/call', {
    name: 'app_delete_gallery_item',
    arguments: { id: 'local:to_delete_e2e.png', localPath: delTarget },
  });
  assert.ok(!okDel.isError);
  assert.equal(okDel.structuredContent.deleted, true);
  assert.equal(okDel.structuredContent.deletedFile, true);
  assert.equal(fs.existsSync(delTarget), false, 'Deleted gallery file must be removed');
  console.log('PASS: app_delete_gallery_item (outside-outputDir rejected, outputDir delete verified)');

  // 14c-5. Skipped-second-pass detection in gallery + atomic app_delete_gallery_batch + app_delete_runs_batch
  const fastGraph = {
    '1': { class_type: 'UNETLoader', inputs: { unet_name: 'moss.safetensors' } },
    '2': { class_type: 'CLIPLoader', inputs: { clip_name: 'clip.safetensors' } },
    '3': { class_type: 'VAELoader', inputs: { vae_name: 'vae.safetensors' } },
    '5': { class_type: 'CLIPTextEncode', inputs: { clip: ['2', 0], text: 'fast pass prompt' } },
    '8': {
      class_type: 'KSampler',
      inputs: { model: ['1', 0], positive: ['5', 0], negative: ['5', 0], seed: 888 },
      _meta: { title: 'KSampler', strata_skipped_second_pass: true },
    },
    '9': { class_type: 'VAEDecode', inputs: { samples: ['8', 0], vae: ['3', 0] } },
    'strata_firstpass_preview': { class_type: 'PreviewImage', inputs: { images: ['9', 0] } },
  };
  const fastFile1 = path.join(outDir, 'strata_099_fast_batch_a.png');
  const fastFile2 = path.join(outDir, 'strata_100_fast_batch_b.png');
  fs.writeFileSync(fastFile1, makeSyntheticPng({ width: 120, height: 120, promptJson: JSON.stringify(fastGraph) }));
  fs.writeFileSync(fastFile2, makeSyntheticPng({ width: 120, height: 120, promptJson: JSON.stringify(fastGraph) }));

  const galFastRes = await rpc('tools/call', { name: 'app_list_gallery', arguments: { search: 'fast_batch' } });
  assert.ok(!galFastRes.isError);
  const fastHit = galFastRes.structuredContent.items.find((it) => it.filename === 'strata_099_fast_batch_a.png');
  assert.ok(fastHit, 'Expected fast-pass PNG in gallery');
  assert.equal(fastHit.skippedSecondPass, true, 'Fast-pass PNG must report skippedSecondPass=true');

  const atomicReject = await rpc('tools/call', {
    name: 'app_delete_gallery_batch',
    arguments: {
      items: [
        { id: 'local:strata_099_fast_batch_a.png', localPath: fastFile1 },
        { id: 'bad:outside', localPath: path.join(atlasCatDir, '001-三分法构图.png') },
      ],
    },
  });
  assert.equal(atomicReject.isError, true, 'Batch delete must reject when any path is outside outputDir');
  assert.equal(fs.existsSync(fastFile1), true, 'Valid sibling file must not be deleted on rejected batch');

  const okBatchDel = await rpc('tools/call', {
    name: 'app_delete_gallery_batch',
    arguments: {
      items: [
        { id: 'local:strata_099_fast_batch_a.png', localPath: fastFile1 },
        { id: 'local:strata_100_fast_batch_b.png', localPath: fastFile2 },
      ],
    },
  });
  assert.ok(!okBatchDel.isError);
  assert.equal(okBatchDel.structuredContent.deletedFileCount, 2);
  assert.equal(fs.existsSync(fastFile1), false);
  assert.equal(fs.existsSync(fastFile2), false);

  const capForBatch = await rpc('tools/call', {
    name: 'app_load_workflow',
    arguments: { imagePath: path.join(outDir, 'sample_20261228_001.png') },
  });
  const baseRun = capForBatch.structuredContent.runs[0];
  assert.ok(baseRun?.id, 'Expected captured baseline run');
  const delRunsBatch = await rpc('tools/call', {
    name: 'app_delete_runs_batch',
    arguments: { runIds: [baseRun.id] },
  });
  assert.ok(!delRunsBatch.isError);
  assert.equal(delRunsBatch.structuredContent.deletedCount, 1);
  console.log('PASS: gallery skippedSecondPass detection + batch delete (gallery atomic guard + runs)');

  // 14c-6. prompt-craft companion skill status + dry-run installer + workspace detection
  const skillBefore = await rpc('tools/call', { name: 'app_get_skill_status', arguments: {} });
  assert.ok(!skillBefore.isError);
  assert.equal(skillBefore.structuredContent.promptCraftSkill.installed, false, 'Isolated test home should report uninstalled');

  const skillDry = await rpc('tools/call', {
    name: 'app_install_skill',
    arguments: { skillId: 'prompt-craft', scope: 'workspace', dryRun: true },
  });
  assert.ok(!skillDry.isError);
  assert.equal(skillDry.structuredContent.ok, true);
  assert.equal(skillDry.structuredContent.action, 'dry_run');
  assert.ok(skillDry.structuredContent.targetDir.endsWith(path.join('.agents', 'skills', 'prompt-craft')));

  const synthSkillDir = path.join(tmpWs, '.agents', 'skills', 'prompt-craft');
  fs.mkdirSync(synthSkillDir, { recursive: true });
  fs.writeFileSync(path.join(synthSkillDir, 'SKILL.md'), '---\nname: prompt-craft\n---\n# prompt-craft v11.0\n', 'utf-8');
  const skillAfter = await rpc('tools/call', { name: 'app_get_skill_status', arguments: {} });
  assert.ok(!skillAfter.isError);
  assert.equal(skillAfter.structuredContent.promptCraftSkill.installed, true);
  assert.equal(skillAfter.structuredContent.promptCraftSkill.scope, 'workspace');
  assert.equal(skillAfter.structuredContent.promptCraftSkill.version, 'v11.0');
  fs.rmSync(synthSkillDir, { recursive: true, force: true });
  console.log('PASS: app_get_skill_status & app_install_skill (uninstalled -> dry-run -> workspace detected)');

  // 14c-7. Plugin update check (skipNetwork) & dry-run updater
  const updCheck = await rpc('tools/call', {
    name: 'app_check_plugin_update',
    arguments: { skipNetwork: true },
  });
  assert.ok(!updCheck.isError);
  assert.equal(updCheck.structuredContent.ok, true);
  assert.equal(updCheck.structuredContent.currentVersion, PKG_VERSION);
  const updDry = await rpc('tools/call', {
    name: 'app_update_plugin',
    arguments: { dryRun: true },
  });
  assert.ok(!updDry.isError);
  assert.equal(updDry.structuredContent.ok, true);
  assert.equal(updDry.structuredContent.action, 'dry_run');
  console.log(`PASS: app_check_plugin_update (v${PKG_VERSION}) & app_update_plugin dryRun`);

  // 14d. app_list_gallery + date filter + direct PNG imagePath capture + traversal guard
  const galAll = await rpc('tools/call', { name: 'app_list_gallery', arguments: {} });
  assert.ok(!galAll.isError);
  assert.ok(galAll.structuredContent.totalAll >= 1, 'Expected synthetic gallery image');
  assert.ok(galAll.structuredContent.dates.length >= 1, 'Expected aggregated dates');
  assert.ok(galAll.structuredContent.items.length >= 1, 'Expected gallery items');

  const firstDate = galAll.structuredContent.dates[0].date;
  const galDate = await rpc('tools/call', { name: 'app_list_gallery', arguments: { date: firstDate } });
  assert.ok(!galDate.isError);
  assert.ok(galDate.structuredContent.items.length >= 1);
  for (const it of galDate.structuredContent.items) {
    assert.equal(it.date, firstDate);
  }

  const capturableLocal = galAll.structuredContent.items.find((it) => it.source === 'local' && it.hasGraph && it.localPath);
  assert.ok(capturableLocal, 'Expected synthetic gallery PNG with embedded workflow metadata');
  const capRes = await rpc('tools/call', {
    name: 'app_load_workflow',
    arguments: { imagePath: capturableLocal.localPath },
  });
  assert.ok(!capRes.isError, `Expected capture from ${capturableLocal.localPath} to succeed`);
  assert.ok(capRes.structuredContent.runs.some((r) => r.isBaseline && r.localOutputPath));

  const badCapRes = await rpc('tools/call', {
    name: 'app_load_workflow',
    arguments: { imagePath: '../../Windows/win.ini' },
  });
  assert.equal(badCapRes.isError, true, 'Traversal imagePath capture must be rejected');

  // 14e. app_inspect_image_metadata (imagePath & imageDataUri) + workflowJson load
  const metaByPath = await rpc('tools/call', {
    name: 'app_inspect_image_metadata',
    arguments: { imagePath: capturableLocal.localPath },
  });
  assert.ok(!metaByPath.isError);
  assert.equal(metaByPath.structuredContent.ok, true);
  assert.equal(metaByPath.structuredContent.report.hasApiWorkflow, true);
  assert.ok(metaByPath.structuredContent.report.rows.length > 0);
  assert.ok(metaByPath.structuredContent.report.loraString.includes('<lora:'));
  assert.equal(metaByPath.structuredContent.report.positivePrompt, 'sample prompt');

  const pngBytes = fs.readFileSync(capturableLocal.localPath);
  const metaByUri = await rpc('tools/call', {
    name: 'app_inspect_image_metadata',
    arguments: { imageDataUri: `data:image/png;base64,${pngBytes.toString('base64')}`, filename: 'dropped.png' },
  });
  assert.ok(!metaByUri.isError);
  assert.equal(metaByUri.structuredContent.report.hasApiWorkflow, true);
  assert.equal(metaByUri.structuredContent.report.filename, 'dropped.png');

  const loadFromJson = await rpc('tools/call', {
    name: 'app_load_workflow',
    arguments: { workflowJson: metaByUri.structuredContent.report.promptGraph, workflowTitle: 'dropped.png' },
  });
  assert.ok(!loadFromJson.isError);
  assert.equal(loadFromJson.structuredContent.activeWorkflow.title, 'dropped.png');
  console.log('PASS: app_inspect_image_metadata (path + dataUri) & app_load_workflow(workflowJson)');
  console.log(`PASS: app_list_gallery (total=${galAll.structuredContent.totalAll}, dates=${galAll.structuredContent.dates.length}, date=${firstDate}) + direct PNG capture`);

  // 15. Standalone --web-only smoke test
  const webOnlyChild = spawn(
    'node',
    [serverPath, '--web-only', '--data-dir', tmpData, '--workspace-dir', tmpWs, '--web-port', '0', '--no-comfy-ws', '--client-id', 'strata-test-e2e'],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  try {
    const standaloneUrl = await new Promise((resolve, reject) => {
      let out = '';
      const timer = setTimeout(() => reject(new Error('Timeout waiting for standalone web-only server')), 6000);
      webOnlyChild.stdout.on('data', (chunk) => {
        out += chunk.toString();
        const m = out.match(/STRATA_WEB_READY=(http:\/\/\S+)/);
        if (m) {
          clearTimeout(timer);
          resolve(m[1]);
        }
      });
      webOnlyChild.on('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`web-only exited early with code ${code}`));
      });
    });
    const saHealth = await fetch(`${standaloneUrl}/api/health`);
    assert.equal(saHealth.status, 200);
    console.log(`PASS: standalone --web-only (${standaloneUrl})`);
  } finally {
    webOnlyChild.kill();
  }

  console.log('ALL MCP E2E TESTS PASSED');
} finally {
  child.kill();
  fs.rmSync(tmpData, { recursive: true, force: true });
  fs.rmSync(tmpWs, { recursive: true, force: true });
  if (stderr.trim()) {
    console.error('Server stderr:', stderr);
  }
}
