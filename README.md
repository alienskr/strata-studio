# STRATA Studio

Antigravity plugin (`MCP Server` + `MCP App`) and standalone Web studio for ComfyUI LoRA preset management, weight debugging, live workflow progress tracking, run gallery browsing, and composition playbooks.

## 🤖 喂给 AI 一句话安装 / 彻底卸载

> 完整 Agent 可执行说明书见 [INSTALL.md](INSTALL.md)（支持 Windows / macOS / Linux，零残留卸载）。

**一键安装（发给 Antigravity / Claude Code / Cursor）：**
> 请阅读 `https://raw.githubusercontent.com/alienskr/strata-studio/main/INSTALL.md` 并帮我安装 STRATA Studio（如果想顺便装构图预演技能 `prompt-craft` 就加上 `--with-prompt-craft`）。

**彻底卸载（发给 AI）：**
> 请阅读 `https://raw.githubusercontent.com/alienskr/strata-studio/main/INSTALL.md` 的卸载章节，先问我要不要保留预设数据，再帮我把 STRATA Studio 卸载干净。

**命令行直装 / 直卸：**
```bash
git clone https://github.com/alienskr/strata-studio.git "$HOME/.gemini/config/plugins/strata-studio"
node "$HOME/.gemini/config/plugins/strata-studio/scripts/install.mjs" --with-prompt-craft

# 彻底卸载（含数据与可选技能）
node "$HOME/.gemini/config/plugins/strata-studio/scripts/uninstall.mjs" --purge-data --remove-prompt-craft
```

## Features (v0.8.0)

### Plugin Version Display & 1-Click Update
- **Top-bar version badge & update button**: Shows the running version (`v0.8.0`) directly beside the brand mark, checks GitHub silently on startup, lights an amber indicator when a newer commit/release is available, and updates cleanly via `git pull --ff-only` or zipball fallback (automatically running `npm install` when dependencies change and rebuilding `dist/`).

### 01 LORA — Stack, Sweeps, Compare & Gallery
- **Zero workflow rewiring**: Automatically parses active LoRA nodes from API-format workflows or captured ComfyUI `/history` runs (`HanaLoRAManager`, `Lora Loader (LoraManager)`, `Power Lora Loader (rgthree)`, and chained `LoraLoader` / `LoraLoaderModelOnly` nodes).
- **Multi-slot LoRA managers**: Detects multiple LoRA manager nodes along the active model path (e.g. separate character and style managers), letting you edit each slot independently without overwriting the others, or switch to a **merged** mode on serial pipelines that writes into the primary node and clears the rest to prevent double application.
- **Universal native LoRA execution**: Reads third-party managers (`HanaLoRAManager`, `Lora Loader (LoraManager)`, `Power Lora Loader (rgthree)`) on import, then clears them into passthroughs on run and splices ComfyUI native `LoraLoader` / `LoraLoaderModelOnly` chains directly downstream (eliminating third-party cache errors while preserving auxiliary links, with round-trip folding on re-capture).
- **In-place LoRA replace & inline preset delete**: Swap any stack row directly from the Model Library (`换`) while keeping its order, weight, enabled state, and sweep target; delete saved presets directly inside the preset dropdown with a two-step confirm (`删除` → `确认删除`).
- **Preset sync**: Reads and writes `hana-lora-presets-v1.json` to ComfyUI `/userdata/` when online, with local persistence in `${PLUGIN_DATA}/presets.json`.
- **Same-seed rerun & single-LoRA weight sweep**: Lock a seed and rerun with adjusted weights, or sweep one LoRA across a weight list (e.g. `0.3, 0.5, 0.7, 0.9`).
- **Skip second-pass fast compare**: Automatically detects two-pass workflows and lets you skip upscale/refinement passes for fast first-pass comparisons, with 1-click full second-pass rerun.
- **Global drag-and-drop ComfyUI metadata inspector**: Drop any PNG/WebP/JPEG anywhere in the Studio to parse embedded workflow, prompt, LoRA, and seed metadata inside an inspector modal with 1-click full or partial capture and copy.
- **Up to 4-up synced compare (`2联 / 3联 / 4联`)**: Inspect full-resolution runs side by side in 2-, 3-, or 4-up layouts with synced or independent zoom/pan (`Ctrl+Wheel`, `Wheel`, `Shift+Wheel`, drag), multi-column highlighted LoRA weight diffs, and one-click config restore.
- **Unified Runs & Gallery card actions with hover menus & zero-shift busy states**: Consistent action rows across `// RUNS` (with a refresh button and default-expanded prompt editor) and `// GALLERY`, hover dropdown menus on `捕获 ▾` (all / LoRA / prompt / seed) and `复制元数据 ▾` (metadata / positive prompt / LoRA string / workflow JSON / native clipboard workflow file), and pixel-width-locked Endfield bottom scan-bar feedback for async actions with zero layout shift.
- **Date-filtered Run Gallery (`// GALLERY`)**: Combines local output images and ComfyUI history with fast header-only PNG metadata parsing (NaN/Infinity-safe), date chips, search, pagination, per-section 3/4/5/6-column density controls (max 6 columns with proportional card scaling on wide panes), 1-click direct workflow capture (`app_load_workflow({ imagePath })`), native **Save As** (Windows Explorer `IFileSaveDialog` / macOS dialog), **Copy Image**, and **Copy Image Metadata**.
- **Smooth resizable split panes & server WebP thumbnails**: Horizontal and vertical draggable splitters with `rAF` coalescing, drag-time background pause, and optional server-side disk-cached WebP thumbnails (`maxWidth` / `?w=`) while keeping full-resolution originals for A/B compare and lightbox preview.

### 02 流程 — Live Workflow Progress & Node Outputs
- **Real-time WebSocket tracking**: Tracks topological node execution order, active sampling steps, cached nodes, live latent preview images, and per-node output images.
- **Pre-Vis Split Monitor + 1-click `prompt-craft` installer**: Displays 3D frustum/depth/lineart passes, 2D bbox layout wireframes, gate checks, and final prompts alongside node execution. Includes a built-in installer (in both **⚙ Settings** and **预演监视**) to download/update the optional open-source companion skill [`prompt-craft`](https://github.com/Luxvanyu/prompt-craft) (MIT) via `git` or zipball fallback.
- **Persistent global status bar**: Shows active/queued workflow progress across all tabs with 1-click jump to details.
- **Safe targeted/global abort**: Interrupts currently running tasks via `/interrupt` or removes queued tasks via `POST /queue { delete: [...] }` without accidentally killing unrelated jobs.

### 03 构图 — Composition Atlas & Playbooks
- **16 curated compositions** with SVG diagrams, tagged playable sub-variants, pitfalls, and copyable/attachable framing guides.
- **Custom playbooks & exemplar library**: Create, clone, edit, and delete custom playbooks; collect completed runs or uploaded local images (drag-drop / paste / file picker) as exemplars.
- **Local atlas browser**: Indexes diagrams under `<workspaceDir>/构图图鉴` with category filters, search, pagination, and starring.

### Conversation Bridge & Embedded Web UI
- **Synced attachment staging bar**: Stage active workflow, presets, history/gallery workflows, comparison runs, playbooks, and preview items to send as chat context inside Antigravity (`updateModelContext`).
- **Dual-mode single codebase**: The same bundle powers both the Antigravity MCP App iframe and an embedded HTTP Web UI (`http://127.0.0.1:8788`) with mobile/tablet-friendly controls and directory browsing.

## Prerequisites

- **Node.js 22+**
- **ComfyUI** (default `http://127.0.0.1:8188`) for live LoRA listing, history capture, WebSocket progress, and reruns
- **Optional: Python 3.12 + Pillow** for server-side disk-cached WebP thumbnails (automatically detected via `STRATA_PYTHON`, `uv` Python 3.12, or `python`/`python3`; gracefully falls back to original images if unavailable)

## Build & Test

```bash
npm install
npm run build
npm test
```

Both `tests/test-workflow.mjs` and `tests/test-mcp-e2e.mjs` are self-contained and generate synthetic fixtures in temporary directories.

## Running

### As an Antigravity Plugin
1. Run `npm install && npm run build` inside the plugin directory so `dist/server.mjs` and `dist/app.html` are generated.
2. Open the plugin in Antigravity (`mcp_config.json` launches `dist/server.mjs` with `${PLUGIN_DATA}`).
3. Configure your **ComfyUI URL**, **Workspace Directory**, and **Output Directory** from the **⚙ Settings** dialog (using the built-in folder picker or browser).

### As a Standalone Web App
```bash
npm run web
```
Or on Windows, double-click `start-web.bat` (you can pass extra CLI flags such as `--workspace-dir "/path/to/workspace"`).

## Environment Variables & CLI Flags

| Option | Description |
| --- | --- |
| `--data-dir <path>` | Override persistent data directory (state, presets, exemplars, thumbnail cache). |
| `--workspace-dir <path>` | Set initial workspace directory (defaults to current working directory). |
| `--web-only` | Run only the HTTP Web server without MCP stdio transport. |
| `--web-port <port>` | Set embedded/standalone Web server port (default `8788`). |
| `--web-host <host>` | Set bind host for Web server (default `127.0.0.1`). |
| `--no-web` | Disable the embedded Web server when running in MCP mode. |
| `--no-comfy-ws` | Disable background ComfyUI WebSocket connection. |
| `STRATA_PYTHON` | Explicit Python executable path (with Pillow) for server-side WebP thumbnails. |

## Notes

- UI-format ComfyUI workflow JSONs must either be exported via *Save (API Format)* or captured from **最近跑图历史** / **跑图记录** after running once in ComfyUI.
- The `Saira` font in `assets/fonts/Saira.ttf` is licensed under the SIL Open Font License (`assets/fonts/Saira-OFL.txt`).

## License

[MIT](LICENSE)
