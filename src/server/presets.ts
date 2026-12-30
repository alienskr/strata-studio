import type { PresetLibrary, StateStore } from './state.js';
import type { ComfyClient } from './comfy.js';

const USERDATA_FILE = 'hana-lora-presets-v1.json';

function isValidLibrary(data: any): data is PresetLibrary {
  return Boolean(
    data &&
      Array.isArray(data.presets) &&
      Array.isArray(data.fav) &&
      Array.isArray(data.recent) &&
      data.presets.every(
        (p: any) =>
          p &&
          typeof p.n === 'string' &&
          Array.isArray(p.rows) &&
          p.rows.every((r: any) => r && typeof r.id === 'string' && typeof r.w === 'number' && typeof r.on === 'boolean'),
      ),
  );
}

function starterPresets(): PresetLibrary {
  return {
    fav: [],
    recent: [],
    presets: [
      {
        n: '默认空白预设',
        rows: [],
      },
    ],
  };
}

export async function loadPresets(
  store: StateStore,
  comfy: ComfyClient,
  comfyUrl: string,
): Promise<{ library: PresetLibrary; source: 'comfyui' | 'local' | 'starter' }> {
  try {
    const res = await comfy.getUserData(comfyUrl, USERDATA_FILE);
    if (res.status >= 200 && res.status < 300 && isValidLibrary(res.json)) {
      store.writeLocalPresets(res.json);
      return { library: res.json, source: 'comfyui' };
    }
  } catch {
    // Fallback to local cache
  }
  const local = store.readLocalPresets();
  if (local && isValidLibrary(local)) {
    return { library: local, source: 'local' };
  }
  const starter = starterPresets();
  store.writeLocalPresets(starter);
  return { library: starter, source: 'starter' };
}

export async function savePresets(
  store: StateStore,
  comfy: ComfyClient,
  comfyUrl: string,
  library: PresetLibrary,
): Promise<{ savedLocal: boolean; syncedComfy: boolean }> {
  if (!isValidLibrary(library)) {
    throw new Error('预设库格式无效');
  }
  store.writeLocalPresets(library);
  const syncedComfy = await comfy.postUserData(comfyUrl, USERDATA_FILE, library);
  return { savedLocal: true, syncedComfy };
}
