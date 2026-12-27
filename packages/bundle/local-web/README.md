---
description: "Small-model Web preset bundle for mice: declares the local agent preset with a lean serial toolset and selects it by default over mice-web-app and mice-local."
kind: "package-bundle"
---

# `@mice-ai/mice-local-web`

English | [中文](README.zh.md)

## Summary

Use the `local-web` profile to run the browser harness against a small local model. Layered over `mice-web-app` and `mice-local`, this bundle inserts a `local` agent preset with the compact persona, lean serial workspace tools, small-window compaction, todo reminders, and bounded `web_search`/`web_fetch`, then selects it as the default preset. The host model route uses the native Ollama adapter and selection file from `@mice-ai/mice-local`; `mice local-models use <model>` switches the model.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Start the browser surface with the local profile template:

```sh
mice --profile local-web
```

The `local-web` profile template stacks `mice-base`, `mice-web-app`, `mice-local`, and `mice-local-web`. The `local` preset appears in the preset selector and is the default for new sessions. The inherited local layer installs Ollama automatically when missing (`MICE_OLLAMA_AUTOINSTALL=0` disables it) and starts a loopback server automatically (`MICE_OLLAMA_AUTOSTART=0` disables startup). Configure the local Ollama endpoint with `MICE_OLLAMA_URL`, the persisted model with `mice local-models use <model>`, one-run model overrides with `MICE_LOCAL_MODEL`, the fallback context window with `MICE_LOCAL_CONTEXT_WINDOW`, and search with `MICE_SEARXNG_URL`.

<a id="understand-the-implementation"></a>
## Understand the implementation

The patch overrides `agent-preset-registry` with `default: local` and inserts one `@mice-ai/mice-agent-preset` row whose `plugins` declare the compact persona, platform-gated `bash`/`pwsh` without background promotion, `tool-fs` with read-before-write supplied by the host policy row and `applyPatch: false`, bounded `tool-fs-search`, a `compaction` group with late 85% pressure compaction (512-token headroom, 1,024-token retained tail, 512-token summaries) and 8,000-character tool-result pruning, `tool-todo` with reminders, and `tool-web` with both operations. The host rows from `mice-base` and `mice-local` supply the tools' shared services, the `local` model route, the SearXNG provider, and the default model selection.

<a id="model-experience"></a>
## Model Experience

### Local preset composition

#### What the model sees

The model sees the compact local persona and the schemas and guidance of `bash` or `pwsh`, `read`, `read_image`, `write`, `edit`, `glob`, `grep`, `todo_write`, `web_search`, and `web_fetch`. Each tool package owns its schema and guidance; the preset declares no additional prompt section.

#### Token effect

The preset replaces the standard coding tool roster with the lean serial toolset and uses 85% pressure compaction, a 1,024-token retained tail, bounded reads and searches, and an 8,000-character tool-result pruner that keeps 5,000 leading and 1,500 trailing characters. The persona directs new text files through `write`, forbids bash `mkdir`/`rm` for a `.txt` file, and splits long documents into a shorter initial file extended by `edit`-appended sections. `web_search` returns at most five sources per call and two queries per schema; the tool result pruner and spill policy bound observations.

#### KV Cache effect

A live Agent keeps its selected preset revision and stable tool schemas. Compaction, pruning, and spill replace earlier history and invalidate prefix reuse from the replaced position; changing the default preset affects only new sessions.

## Known Limitations and Deferred Work
<a id="known-limitations-and-deferred-work"></a>

- **Single-call discipline is prompt-only.** The preset's persona asks for at most one tool call per response and allows direct answers without tools, but nothing rejects a response containing several tool calls.
- **Browser application build required.** The `local-web` profile composes the full Web client; it boots only when the Web assets are built and its client bundle is available.
- **Host-plane service rows stay mounted.** The local profile disables model-facing tools and prompt producers, not every background service that the browser application's shared host plane may require.

<a id="dev-note"></a>
### Dev Note

None.
