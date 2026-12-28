---
name: flow
description: >-
  Quickly open STRATA Studio directly on the 02 流程 (Workflow Progress & Node Output Preview)
  tab and jump to the currently running ComfyUI workflow. Triggered via /flow or when the user
  asks to inspect live generation progress.
---

# /flow — 快速查看当前运行中工作流

当用户触发 `/flow` 或要求快速查看正在跑的 ComfyUI 工作流进度与节点出图时：

1. 直接调用 MCP 工具 `strata-studio_studio` 的 `open_lora_studio`（使用 `call_mcp_tool`），参数固定为：
   ```json
   { "mode": "flow", "preferLive": true }
   ```
2. 调用完成后直接简短回复用户右侧面板已切到 `02 流程` 并定位当前运行中的任务，不要额外执行多余命令或扫描文件。
