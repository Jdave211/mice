---
description: "Small-model Web preset bundle for dsh: declares the local agent preset with a lean serial toolset and selects it by default over dsh-web-app and dsh-local."
kind: "package-bundle"
---

# `@deepseek-ai/dsh-local-web`

English | [中文](README.zh.md)

## Summary

Use the `local-web` profile to run the browser harness against a small local model. Layered over `dsh-web-app` and `dsh-local`, this bundle inserts a `local` agent preset with the compact persona, lean serial workspace tools, small-window compaction, todo reminders, and bounded `web_search`/`web_fetch`, then selects it as the default preset. The host model route uses the native Ollama adapter and selection file from `@deepseek-ai/dsh-local`; `dsh local-models use <model>` switches the model.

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
dsh --profile local-web
```

The `local-web` profile template stacks `dsh-base`, `dsh-web-app`, `dsh-local`, and `dsh-local-web`. The `local` preset appears in the preset selector and is the default for new sessions. Configure the local Ollama endpoint with `DSH_OLLAMA_URL`, the persisted model with `dsh local-models use <model>`, one-run model overrides with `DSH_LOCAL_MODEL`, the fallback context window with `DSH_LOCAL_CONTEXT_WINDOW`, and search with `DSH_SEARXNG_URL`.

<a id="understand-the-implementation"></a>
## Understand the implementation

The patch overrides `agent-preset-registry` with `default: local` and inserts one `@deepseek-ai/dsh-agent-preset` row whose `plugins` declare the compact persona, platform-gated `bash`/`pwsh` without background promotion, `tool-fs` with read-before-write supplied by the host policy row and `applyPatch: false`, bounded `tool-fs-search`, a `compaction` group with early compaction and tool-result pruning, `tool-todo` with reminders, and `tool-web` with both operations. The host rows from `dsh-base` and `dsh-local` supply the tools' shared services, the `local` model route, the SearXNG provider, and the default model selection.

<a id="model-experience"></a>
## Model Experience

### Local preset composition

#### What the model sees

The model sees the compact local persona and the schemas and guidance of `bash` or `pwsh`, `read`, `read_image`, `write`, `edit`, `glob`, `grep`, `todo_write`, `web_search`, and `web_fetch`. Each tool package owns its schema and guidance; the preset declares no additional prompt section.

#### Token effect

The preset replaces the standard coding tool roster with the lean serial toolset and uses earlier compaction, a smaller retained tail, bounded reads and searches, and a 2,200-character tool-result pruner. `web_search` returns at most five sources per call and two queries per schema; the tool result pruner and spill policy bound observations.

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
