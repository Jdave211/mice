---
description: "Small-model local profile for mice: a lean serial toolset, tight context budgets, read-before-edit, and a keyless local OpenAI-compatible model route over mice-base and mice-headless."
kind: "package-bundle"
---

# `@mice-ai/mice-local`

English | [中文](README.zh.md)

## Summary

Use `mice run "<task>"` (or `mice --profile local "<task>"`) for a small local Ollama model. Layered over `mice-base` and `mice-headless`, it replaces large-model defaults with a compact persona, serial tool calls, read-before-edit, bounded output, aggressive compaction, and frequent todo/loop reminders. It mounts the shared Mice coding kit (`repo_map` with project checks, edit/test feedback, coding playbook, bundled `swe-coding` skill), native Ollama with dynamic model discovery, disables cloud routes and telemetry, reads the selected model from `$MICE_HOME/local-model.json`, adds keyless Playwright search, and runs one task per invocation.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Download a local model and make it the default, then run one task. Everything model-related stays on this device through the native Ollama API; no model API key or cloud route is mounted. When Ollama is missing, Mice installs it automatically (`MICE_OLLAMA_AUTOINSTALL=0` disables this). When local Ollama is not running, Mice starts `ollama serve` automatically with `OLLAMA_GO_TEMPLATE=0` for reliable native tool calls (`MICE_OLLAMA_AUTOSTART=0` disables auto-start), and uses an already-installed model when no selection exists. Web search defaults to the keyless Playwright browser provider trying Google first in headless Chromium, then falling back to Brave, Yahoo, Startpage, and Bing; `MICE_SEARCH_ENGINE=brave|startpage|yahoo|bing` selects another primary engine. Brave is a search website rendered by Chromium, not a required browser app, and its rich snippets carry live scores, dates, and fixture lists; or set `MICE_SEARXNG_URL` to a SearXNG instance with `json` enabled under `search.formats` to use that instead.

```sh
mice local-models use qwen3.5:9b
mice --profile local "make the failing test in tests/test_parser.py pass"
```

Environment variables configure the local route and search:

| Variable | Default | Meaning |
|---|---|---|
| `MICE_OLLAMA_URL` | `$MICE_LOCAL_BASE_URL` or `http://127.0.0.1:11434` | Local Ollama root without `/api` (legacy `MICE_OLLAMA_URL`) |
| `MICE_OLLAMA_AUTOSTART` | enabled | Set `0` to require a manually started Ollama server |
| `MICE_OLLAMA_AUTOINSTALL` | enabled | Set `0` to disable automatic Ollama installation when missing |
| `MICE_OLLAMA_INSTALL_TIMEOUT_MS` | `600000` | Automatic install timeout |
| `MICE_OLLAMA_BIN` | auto-detected | Explicit `ollama` executable path for auto-start |
| `MICE_OLLAMA_START_TIMEOUT_MS` | `30000` | Auto-start readiness timeout |
| `MICE_MODEL` | `$MICE_HOME/local-model.json` or installed model | Model override for one run; `mice models use <model>` sets the persisted default |
| `MICE_CONTEXT_WINDOW` | `32768` | Fallback context window when Ollama's `/api/show` reports none (legacy `MICE_LOCAL_CONTEXT_WINDOW`) |
| `MICE_SEARCH_ENGINE` | `google` | Primary engine rendered by the Playwright search provider: `google`, `brave`, `yahoo`, `startpage`, or `bing` |
| `MICE_SEARXNG_URL` | unset | When set, selects the `searxng` provider and its root; unset uses the keyless Playwright provider (legacy `MICE_SEARXNG_URL`) |
| `MICE_BING_URL` | `https://www.bing.com/search` | Optional Bing HTML endpoint override when the `bing` provider is selected (legacy `MICE_BING_URL`) |
| `MICE_EMBED_MODEL` | unset | Optional installed Ollama embedding model for hybrid FTS5 + vector memory; no auto-download |
| `MICE_SUMMARY_MODEL` | selected model | Optional installed Ollama summarizer/distiller model for background memory consolidation and compaction summaries |
| `MICE_CONSOLIDATE_EVERY` | `4` | Pending unconsolidated episode threshold before automatic memory distillation |
| `MICE_MEMORY_STALE_DAYS` | `90` | Age in days before automatically distilled memories are pruned |
| `MICE_MAX_TOOL_CALLS_PER_TURN` | `64` | Per-turn tool-call budget in the local profile; `0` = unlimited |
| `MICE_REPO_MAP_TOKENS` | `1200` | Default `repo_map` output budget in approximate tokens (120–16000) |
| `MICE_INITIAL_REPO_MAP_TOKENS` | `380` | Step-one proactive repository map budget for coding prompts (minimum 120) |
| `MICE_EDIT_LINT` | enabled | Set to `0` to disable local `oxlint`/`eslint` discovery in `edit feedback` |
| `MICE_TEST_FEEDBACK` | enabled | Set to `0` to disable structured feedback after failed verification commands and finished failed `job_output` reads |

The profile inherits the headless task options, including `--json`, `--session-id`, and `--trace` (compact tool-call and result lines on stderr). For an interactive REPL over the same local route and tools, use `mice` or `mice --profile local-tui`. Override any row with the profile or home `cordis.patch.yml` or a `--patch` overlay.

<a id="understand-the-implementation"></a>
## Understand the implementation

The patch overrides existing base and headless rows by id and inserts the Playwright browser, Bing, SearXNG provider rows, and the shared `local-coding` plugin (`@mice-ai/mice-local-tui/coding`) with subagent steering off; `web.searchProvider` selects `searxng` when `MICE_SEARXNG_URL` is set and `playwright` otherwise. The shared coding kit registers `repo_map` (including a project profile from root manifests), proactive step-one orientation, edit-time syntax/lint feedback, structured failed-check feedback (including finished failed background `job_output` reads), the always-present small-model coding playbook, and the bundled `swe-coding` skill; the skill tool stays enabled with short catalog descriptions so bundled and project skills can load on demand. It disables `session-title-llm`, `plan-mode`, goals, agent team, subagent tools, workflows, feedback commands, and cloud search provider rows, while enabling `web_search` and `web_fetch` through the selected search provider and `http` with a five-source list and a 12,000-character output cap; the HTTP fetcher keeps up to 1,000,000 raw HTML characters and `web_fetch` converts up to 1,000,000 source characters before trimming output, so script-heavy pages are not cut before their readable content. It enables `fs-observation-policy` so writes and edits require a prior read, limits `read` to 400 lines and 16,384 bytes, drops `apply_patch`, caps glob and grep output, keeps managed background jobs enabled with automatic promotion of timed-out commands, sets `tool-bash.requireDescription: false` so small models need only `command`, and sets `agent-loop.maxParallelToolCalls` to `1`. Compaction uses a 0.85 threshold ratio, 512-token headroom, 1,024 retained tokens, and 512-token summaries; the tool-result pruner keeps 5,000 leading and 1,500 trailing characters of results over 8,000 characters, and the local Ollama route allows one model-request retry. `tool-todo` requires one active item and injects a reminder every 8 steps, and `repeat-tool-reminder` reminds at 2, 3, and 5 identical calls, blocks a fourth identical consecutive call with `TOOL_REPEAT_LIMIT`, and caps model tool calls per turn at 64 by default (override with `MICE_MAX_TOOL_CALLS_PER_TURN`, `0` = unlimited). When `MICE_SUMMARY_MODEL` is set, `compaction-basic` routes automatic history summaries through the `local` provider and that model; otherwise compaction inherits the conversation target.

It disables cloud model route rows and telemetry, and inserts the native `llm-ollama` adapter as the `local` route with dynamic installed-model discovery from Ollama, automatic Ollama installation when missing, automatic loopback server startup, and a one-tool-call-per-response cap. The `agent-default-model` row selects `MICE_MODEL` (legacy `MICE_LOCAL_MODEL`), then the persisted model from `$MICE_HOME/local-model.json`, then the first installed local generation model, then `qwen3.5:9b`.

<a id="model-experience"></a>
## Model Experience

### Local profile request context

#### What the model sees

The model sees a compact persona that lets it answer simple conversation directly or call tools when needed (at most one tool call per response). For questions about the current project, repository, folder, code, or files it must first explore nested folders and read actual files with `glob`, `grep`, and `read` instead of guessing from the directory name, and it can create or change workspace files with `write` and `edit` using workspace-relative paths. It also sees read-before-edit, a current todo list, a changed approach after failure, verification before finishing, the shared small-model coding playbook, proactive step-one `repo_map` orientation with a project profile of languages and check commands, and `edit feedback`/`test failure feedback` notices. Its tools are `read`, `read_image`, `convert_document`, `write`, `edit`, `glob`, `grep`, `bash`, `todo_write`, `repo_map`, `skill`, `web_search`, and `web_fetch` (the last two when their providers are ready); the skill catalog lists `swe-coding` plus any project/user skills, and the schemas and guidance of each owning tool package are unchanged. The prompt directs new text files through `write`, forbids bash `mkdir`/`rm` for a `.txt` file, and splits long documents into a shorter initial file extended by `edit`-appended sections. Tool observations are bounded by the configured read, search, pruner, and spill limits.

#### Token effect

The persona replaces the headless coding persona and drops the harness identity opener. Disabled tools, subagents, and goals remove their schemas and prompt sections; the shared coding kit adds the `repo_map` tool schema, the always-present small-model coding playbook, and brief edit/test feedback notices, while the enabled skill tool adds its schema and a short catalog listing `swe-coding` plus discoverable project/user skills; compaction starts earlier and retains a smaller recent tail than the base defaults.

#### KV Cache effect

The persona is fixed at session start; tool schemas stay fixed for the run except for `web_fetch` readiness and conditional tool registration. Compaction, tool-result pruning, and spill replace earlier history and end prefix reuse from the replaced position.

## Known Limitations and Deferred Work
<a id="known-limitations-and-deferred-work"></a>

- **The `local` profile is one-shot.** It composes `mice-headless` and omits interactive follow-up turns; use `mice` / `mice --profile local-tui` for the interactive terminal agent or the `local-web` profile for the browser surface. A failed automatic install/start or an unreachable Ollama server fails the run.
- **Native Ollama API only.** The `local` route uses `/api/chat`; other OpenAI-compatible local servers require a different adapter.
- **Single-call discipline is prompt-only.** The harness serializes tool execution with `maxParallelToolCalls: 1`, but it does not reject a model response containing several tool calls in one step.
- **Headless web search can be challenged by public engines.** The keyless Playwright provider tries Google first and falls back to Brave/Yahoo/Startpage/Bing when a page shows a bot check (a challenged engine is skipped for later searches in the same process); Google frequently returns a captcha to headless browsers from shared IPs and may only work via `MICE_SEARCH_ENGINE=google` fallback. Page structure can change without notice; configure a self-hosted SearXNG instance with `json` enabled via `MICE_SEARXNG_URL` for a controlled endpoint.

<a id="dev-note"></a>
### Dev Note

None.
