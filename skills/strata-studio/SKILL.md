---
name: strata-studio
description: >-
  Open and drive the STRATA Studio MCP App pane to manage ComfyUI LoRA presets,
  inspect local LoRAs, lock seeds, run single-LoRA weight sweeps, and compare
  outputs side by side inside Antigravity. Use when the user asks to open
  STRATA Studio, tune LoRA weights, test multiple LoRA weights on the same seed,
  or manage ComfyUI LoRA presets.
---

# STRATA Studio

This plugin pairs a local ComfyUI MCP server with an interactive side-pane / sidebar UI (`STRATA Studio`).

## Available Tools

- `open_lora_studio` — Opens or updates the interactive `STRATA Studio` pane (`aux_pane` or `global`). All parameters are optional; calling with `{}` opens the current persisted state. Pass `workflowPath`, `presetName`, `rows`, `prompt`, `seed`, or `lockSeed` to push a suggested setup directly into the UI, or pass `mode: "flow"`, `preferLive: true`, and/or `promptId` to jump directly to the live `02 流程` workflow progress and node output preview tab.
- `/flow` (companion skill) — Shortcut that immediately opens `STRATA Studio` on `02 流程` focused on the currently running ComfyUI workflow.
- `get_studio_snapshot` — Reads current ComfyUI connectivity, loaded workflow, draft LoRA stack, preset names, and recent comparison runs.
- `list_local_loras` — Searches local ComfyUI `models/loras` filenames by `query` and/or `folder`.
- `list_compositions` — Browse curated mainstream compositions, their concrete playable sub-variants (playbooks), recommended aspect ratios, pitfalls, and user-saved exemplar image paths.
- `run_lora_debug` — Submits a ComfyUI rerun using the loaded workflow and optional LoRA/seed/prompt overrides, recording the result in the studio comparison strip.

## Collaboration Workflow

1. When the user wants to visually tune LoRAs, compare runs, or browse composition playbooks, call `open_lora_studio`.
2. When the user attaches context from `STRATA Studio` or asks you to evaluate the latest run, call `get_studio_snapshot` if you need full details of the active stack or recent run IDs, and inspect the referenced local PNG output file if available.
3. When the user attaches a composition playbook or asks for a scene using one, call `list_compositions` if you need full details (camera hint, placement, pitfall, exemplar paths), then apply it cleanly during `frustum-previz` 3D previz and prompt drafting.
4. To suggest a new LoRA combination or weight adjustment, call `open_lora_studio` with the updated `rows` / `presetName` / `seed` so the user can review and trigger rerun or a weight sweep in the pane.
5. Keep preset names compatible with `hana-lora-presets-v1.json` (ordered `{ id, w, on }[]` rows, weights in `[-2, 2]` step `0.05`).
