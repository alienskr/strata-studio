# STRATA Studio — Agent 一键安装与彻底卸载指南

> 这份文档专为 **AI Agent（Antigravity / Claude Code / Cursor 等）** 与人类用户编写。把本文件地址直接发给你的 Agent，即可自动完成安装、更新或零残留卸载。
>
> - 插件仓库：<https://github.com/alienskr/strata-studio>
> - 可选预演配套技能 `prompt-craft`（MIT）：<https://github.com/Luxvanyu/prompt-craft>

---

## 一、落盘路径总览（全部透明、绝不乱写系统目录）

| 内容 | 默认路径 | 说明 |
| --- | --- | --- |
| **插件本体** | `~/.gemini/config/plugins/strata-studio` | 代码、`node_modules`、`dist/server.mjs`、`dist/app.html` |
| **运行数据** | `~/.gemini/antigravity/plugin_data/strata-studio` | LoRA 预设、对比记录、缩略图缓存、自定义构图玩法 |
| **可选配套技能** | `~/.gemini/config/skills/prompt-craft` | 仅在用户选择安装 `prompt-craft` 时创建 |

> Windows 上 `~` 对应 `%USERPROFILE%`。STRATA Studio **不会** 修改 `~/.gemini/config/config.json`。

---

## 二、给 AI Agent 的一键安装流程

### 前置检查
1. 确认已安装 **Node.js 20+（推荐 22+）**：`node -v`
2. （可选）Python 3.12 + Pillow：用于服务端磁盘缓存 WebP 缩略图（不装也会自动回退原图）。

### 执行步骤
1. 拉取仓库并运行安装脚本（Windows PowerShell 与 macOS / Linux 通用；若无 `git`，也可直接下载 `scripts/install.mjs` 单独运行，脚本内置 GitHub ZIP 降级下载）：

```bash
git clone https://github.com/alienskr/strata-studio.git "$HOME/.gemini/config/plugins/strata-studio"
cd "$HOME/.gemini/config/plugins/strata-studio"
node scripts/install.mjs
```

> 若用户同时希望安装构图预演配套技能 `prompt-craft`，加上 `--with-prompt-craft`：
> ```bash
> node scripts/install.mjs --with-prompt-craft
> ```

2. 检查脚本输出末尾出现 `INSTALL_OK`，并确认以下两个构建产物存在：
   - `dist/server.mjs`
   - `dist/app.html`

3. 引导用户启用：
   - **Antigravity 插件模式**：给用户提供 `[STRATA Studio](customization://strata-studio)` 链接，让用户在 Plugins 页面开启（如果原本已经开启且刚完成更新，请切换关闭再重新开启，或重启 Antigravity 以加载最新后端工具）。
   - **独立 Web 模式**：在插件目录运行 `npm run web`（默认监听 `http://127.0.0.1:8788`）。
   - 首次打开后，在右上角 **⚙ 设置** 中填写 **ComfyUI URL**、**工作区目录** 和 **输出图片目录**。

---

## 三、给 AI Agent 的彻底卸载流程

### 执行前先询问用户 2 件事
1. **是否同时删除已保存的数据**（LoRA 预设、对比历史、自定义构图玩法、缩略图缓存）？
   - 保留：不加 `--purge-data`
   - 彻底清空：加 `--purge-data`
2. **是否同时删除可选技能 `prompt-craft`**？
   - 删除：加 `--remove-prompt-craft`

### 执行卸载（请在插件目录外部运行，脚本会自动切换工作目录避免 Windows 目录占用锁）

```bash
# 仅卸载插件本体（保留预设和历史数据）
node "$HOME/.gemini/config/plugins/strata-studio/scripts/uninstall.mjs"

# 彻底零残留卸载（删除插件本体 + 所有数据 + 可选技能 prompt-craft）
node "$HOME/.gemini/config/plugins/strata-studio/scripts/uninstall.mjs" --purge-data --remove-prompt-craft
```

> 如果 `scripts/uninstall.mjs` 已被提前删掉，请先确认以下目录已移除：
> - `~/.gemini/config/plugins/strata-studio`
> - `~/.gemini/antigravity/plugin_data/strata-studio`（仅当用户同意 `--purge-data`）
> - `~/.gemini/config/skills/prompt-craft`（仅当用户同意 `--remove-prompt-craft`）

### 卸载脚本保证的安全行为
- 先安全停止命令行同时匹配 `strata-studio` 与 `server.mjs` 的 Node 进程（不会误杀其他 Node 程序）；
- 内置路径安全校验，拒绝删除根目录、用户主目录或名字不匹配的目录；
- 删除完成后自动复核磁盘，确认零残留才输出 `UNINSTALL_OK`；
- 提示用户：若侧边栏仍显示缓存图标，重启 Antigravity 即可刷新。

---

## 四、常用参数速查

```bash
# 仅预览安装/卸载计划，不修改磁盘
node scripts/install.mjs --dry-run --with-prompt-craft
node scripts/uninstall.mjs --dry-run --purge-data --remove-prompt-craft

# 指定自定义安装或数据目录
node scripts/install.mjs --target-dir "/path/to/strata-studio"
node scripts/uninstall.mjs --target-dir "/path/to/strata-studio" --data-dir "/path/to/data" --purge-data
```
