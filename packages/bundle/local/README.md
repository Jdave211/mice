---
description: "Small-model local profile for dsh: a lean serial toolset, tight context budgets, read-before-edit, and a keyless local OpenAI-compatible model route over dsh-base and dsh-headless."
kind: "package-bundle"
---

# `@deepseek-ai/dsh-local`

English | [中文](README.zh.md)

## Summary

Use `mice run "<task>"` (or `dsh --profile local "<task>"`) for a small local model served locally by Ollama. Layered over `dsh-base` and `dsh-headless`, it replaces large-model defaults with a compact persona, serial tool calls, a short tool list without delegation or skills, read-before-edit, bounded output, aggressive compaction, and frequent todo/loop reminders. It mounts native Ollama with dynamic model discovery, disables cloud routes and telemetry, reads the selected model from `$MICE_HOME/local-model.json` (`mice models`), wires keyless headless Playwright search by default (SearXNG via `MICE_SEARXNG_URL`), and runs one task per invocation.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Download a local model and make it the default, then run one task. Everything model-related stays on this device through the native Ollama API; no model API key or cloud route is mounted. For reliable tool calls, serve Ollama through its Jinja template path: start `ollama serve` with `OLLAMA_GO_TEMPLATE=0`. Web search defaults to the keyless Playwright browser provider rendering Startpage results in headless Chromium (Yahoo can be selected for its live score widgets); `MICE_SEARCH_ENGINE=yahoo|google|brave|bing` selects another primary engine with automatic fallback when an engine challenges the browser, or set `MICE_SEARXNG_URL` to a SearXNG instance with `json` enabled under `search.formats` to use that instead.

```sh
dsh local-models use qwen3.5:9b
dsh --profile local "make the failing test in tests/test_parser.py pass"
```

Environment variables configure the local route and search:

| Variable | Default | Meaning |
|---|---|---|
| `MICE_OLLAMA_URL` | `$MICE_LOCAL_BASE_URL` or `http://127.0.0.1:11434` | Local Ollama root without `/api` (legacy `DSH_OLLAMA_URL`) |
| `MICE_MODEL` | `$MICE_HOME/local-model.json` or `qwen3.5:9b` | Model override for one run; `mice models use <model>` sets the persisted default |
| `MICE_CONTEXT_WINDOW` | `32768` | Fallback context window when Ollama's `/api/show` reports none (legacy `DSH_LOCAL_CONTEXT_WINDOW`) |
| `MICE_SEARCH_ENGINE` | `startpage` | Primary engine rendered by the Playwright search provider: `startpage`, `yahoo`, `google`, `brave`, or `bing` |
| `MICE_SEARXNG_URL` | unset | When set, selects the `searxng` provider and its root; unset uses the keyless Playwright provider (legacy `DSH_SEARXNG_URL`) |
| `MICE_BING_URL` | `https://www.bing.com/search` | Optional Bing HTML endpoint override when the `bing` provider is selected (legacy `DSH_BING_URL`) |
| `MICE_EMBED_MODEL` | unset | Optional installed Ollama embedding model for hybrid FTS5 + vector memory; no auto-download |
| `MICE_SUMMARY_MODEL` | selected model | Optional installed Ollama summarizer/distiller model for background memory consolidation and compaction summaries |
| `MICE_CONSOLIDATE_EVERY` | `4` | Pending unconsolidated episode threshold before automatic memory distillation |
| `MICE_MEMORY_STALE_DAYS` | `90` | Age in days before automatically distilled memories are pruned |
| `MICE_MAX_TOOL_CALLS_PER_TURN` | `32` | Per-turn tool-call budget in the local profile; `0` = unlimited |

The profile inherits the headless task options, including `--json`, `--session-id`, and `--trace` (compact tool-call and result lines on stderr). For an interactive REPL over the same local route and tools, use `mice` or `dsh --profile local-tui`. Override any row with the profile or home `cordis.patch.yml` or a `--patch` overlay.

<a id="understand-the-implementation"></a>
## Understand the implementation

The patch overrides existing base and headless rows by id and inserts the Playwright browser, Bing, and SearXNG provider rows; `web.searchProvider` selects `searxng` when `MICE_SEARXNG_URL` is set and `playwright` otherwise. It disables `session-title-llm`, `plan-mode`, goals, agent team, subagent tools, workflows, skill tools, feedback commands, and cloud search provider rows, while enabling `web_search` and `web_fetch` through the selected search provider and `http` with a five-source and 12,000-character cap. It enables `fs-observation-policy` so writes and edits require a prior read, limits `read` to 400 lines and 16,384 bytes, drops `apply_patch`, caps glob and grep output, keeps managed background jobs enabled with automatic promotion of timed-out commands, and sets `agent-loop.maxParallelToolCalls` to `1`. Compaction uses a 0.75 threshold ratio, 2,048-token headroom, 4,096 retained tokens, and 1,024-token summaries; the tool-result pruner keeps 1,000 leading and 300 trailing characters of results over 2,200 characters. `tool-todo` requires one active item and injects a reminder every 8 steps, and `repeat-tool-reminder` reminds at 2, 3, and 5 identical calls while capping model tool calls per turn at 32 by default (override with `MICE_MAX_TOOL_CALLS_PER_TURN`, `0` = unlimited). When `MICE_SUMMARY_MODEL` is set, `compaction-basic` routes automatic history summaries through the `local` provider and that model; otherwise compaction inherits the conversation target.

It disables cloud model route rows and telemetry, and inserts the native `llm-ollama` adapter as the `local` route with dynamic installed-model discovery from Ollama and a one-tool-call-per-response cap. The `agent-default-model` row selects the persisted model from `$MICE_HOME/local-model.json`, then `MICE_MODEL` (legacy `DSH_LOCAL_MODEL`), then `qwen3.5:9b`.

<a id="model-experience"></a>
## Model Experience

### Local profile request context

#### What the model sees

The model sees a compact persona that lets it answer directly or call tools only when needed (at most one tool call per response), read-before-edit, a current todo list, a changed approach after failure, and verification before finishing. Its tools are `read`, `read_image`, `convert_document`, `write`, `edit`, `glob`, `grep`, `bash`, `todo_write`, `web_search`, and `web_fetch` (the last two when their providers are ready); the schemas and guidance of each owning tool package are unchanged. Tool observations are bounded by the configured read, search, pruner, and spill limits.

#### Token effect

The persona replaces the headless coding persona and drops the harness identity opener. Disabled tools, skills, subagents, and goals remove their schemas and prompt sections; compaction starts earlier and retains a smaller recent tail than the base defaults.

#### KV Cache effect

The persona is fixed at session start; tool schemas stay fixed for the run except for `web_fetch` readiness and conditional tool registration. Compaction, tool-result pruning, and spill replace earlier history and end prefix reuse from the replaced position.

## Known Limitations and Deferred Work
<a id="known-limitations-and-deferred-work"></a>

- **The `local` profile is one-shot.** It composes `dsh-headless` and omits interactive follow-up turns; use `mice` / `dsh --profile local-tui` for the interactive terminal agent or the `local-web` profile for the browser surface. A missing or unreachable Ollama server fails the run.
- **Native Ollama API only.** The `local` route uses `/api/chat`; other OpenAI-compatible local servers require a different adapter.
- **Single-call discipline is prompt-only.** The harness serializes tool execution with `maxParallelToolCalls: 1`, but it does not reject a model response containing several tool calls in one step.
- **Headless web search can be challenged by public engines.** The keyless Playwright provider defaults to Startpage and falls back to Yahoo/Bing/Brave when a page shows a bot check; Google frequently returns a captcha to headless browsers from shared IPs and may only work via `MICE_SEARCH_ENGINE=google` fallback. Page structure can change without notice; configure a self-hosted SearXNG instance with `json` enabled via `MICE_SEARXNG_URL` for a controlled endpoint.

<a id="dev-note"></a>
### Dev Note

None.
