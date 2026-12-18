---
description: "Interactive terminal coding-agent bundle for local Ollama models: a streaming REPL with tool trace, approvals, slash commands, and persisted Sessions over dsh-local."
kind: "package-bundle"
---

# `@deepseek-ai/dsh-local-tui`

English | [中文](README.zh.md)

![Mice pixel mouse logo](assets/mice-logo.png)

## Summary

Use `mice` (or `dsh --profile local-tui`) for an interactive coding session against a local Ollama model. Layered over `dsh-base`, `dsh-headless`, and `dsh-local`, it replaces the one-shot runner with a streaming REPL: multiple turns in one persisted Session, live text and reasoning, tool trace, approvals, `Ctrl-C` cancellation, `--resume`, and commands for models, profile, permissions, trace, and sessions. It inherits the local persona, lean serial toolset, context budgets, and Ollama route, narrows tools with `--task` or `/task`, and adds hybrid local memory, context RAM, procedural skills, trace spans, opt-in Playwright browser tools, and trace export.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Start an interactive session in the current directory; type a request and continue with follow-up turns. Type `/help` for commands, `/exit` or `Ctrl-D` to leave, and `Ctrl-C` to cancel a running turn.

```sh
mice                                  # interactive local terminal agent
mice "fix the failing test"           # start with an initial request
mice --resume session-…               # continue a saved Session in this directory
mice --model qwen3.5:4b               # override the model for this run
mice --permission-mode read-only      # stay read-only for this run
mice --task search "find release notes"  # deterministic narrow tool mode
mice models use qwen3.5:4b            # persist the model selection
mice run "answer once and exit"       # one-shot headless mode with --trace
mice models list                      # local model manager
mice local-web                        # browser surface with the local preset
```

`mice run` and `mice -p "task"` keep one-shot headless execution with the compact `--trace` output; the bare command, plain prompt text, and terminal flags (`--resume`, `--model`, `--permission-mode`, `--no-trace`, `--no-color`, `--add-dir`) select `local-tui`. Explicit profile names and launcher flags pass through unchanged for `local`, `local-web`, `local-models`, `web`, `headless`, `sdk`, and `plugin` usage. `MICE_OLLAMA_URL`, `MICE_LOCAL_BASE_URL`, `MICE_MODEL`, `MICE_CONTEXT_WINDOW`, `MICE_SEARXNG_URL`, `MICE_EMBED_MODEL`, `MICE_SUMMARY_MODEL`, `MICE_CONSOLIDATE_EVERY`, and `MICE_MEMORY_STALE_DAYS` (legacy `DSH_*` aliases remain accepted) keep the meanings documented by `dsh-local`; the persisted selection is `$MICE_HOME/local-model.json`.

Interactive slash commands:

| Command | Effect |
|---|---|
| `/help` | Show the command list. |
| `/model [tag]` | Show the provider/model or switch the model for this Session. |
| `/models` | List installed models advertised by the local provider. |
| `/plugin [list\|add\|remove\|enable\|disable]` | List, install, remove, or toggle profile bundles through the profile plugin manager. Use `/plugin rows [filter]` and `/plugin toggle <row>` to toggle individual plugin rows such as `tool-skill`, or `/plugin mcp <mcpServers-json \| command \| url>` to paste an MCP server configuration and register it as a `@deepseek-ai/dsh-mcp-client` plugin row. |
| `/remember <fact>` | Save a durable user preference or fact in local SQLite memory. |
| `/learn <title>: <steps>` | Save a reusable project procedure in local memory. |
| `/memory [query\|recent\|status\|consolidate\|forget <id>\|clear]` | Search, inspect status, force consolidation, or manage facts, preferences, procedures, and earlier-session episode summaries. |
| `/skills [query]` | List or search reusable procedural skills. |
| `/context` | Show the structured working-memory slots injected before turns. |
| `/search [status\|json]` | Show search provider status/health or print the SearXNG profile patch. |
| `/browser [status\|on [headless\|headed]\|off]` | Start or stop the opt-in Playwright Chromium session and its `browser_navigate`, `browser_snapshot`, `browser_click`, `browser_type`, and `browser_screenshot` tools. |
| `/export [path]` | Export the persisted Session trace as JSONL. |
| `/profile` | Show model context, output cap, input modalities, and derived tier/category/tool-mode summary. |
| `/tools` | List tools visible to the model in the current task mode. |
| `/task [mode]` | Show or switch the deterministic tool mode (`coding`, `extract`, `search`, `docs`, `vision`). |
| `/permission [preset]` | Show the current preset or switch permissions. |
| `/new` | Dispose the current Agent and start a fresh persisted Session. |
| `/clear` | Clear the terminal screen and redraw the banner. |
| `/trace [on\|off\|spans]` | Toggle tool-call and tool-result lines or show recent structured trace spans. |
| `/think [on\|off]` | Toggle the model's `reasoningEffort` between streaming `thinking:` output (`on`) and disabled (`off`) when the model supports it. |
| `/exit`, `/quit` | Flush and leave Mice. |

<a id="understand-the-implementation"></a>
## Understand the implementation

The bundle patch disables the `headless-startup` and `headless-runner` rows and inserts `@deepseek-ai/dsh-local-tui/startup` plus `@deepseek-ai/dsh-local-tui`. It overrides `sandbox-policy` to inject `tuiStartup`, retaining the `workspace-write` default and `--add-dir` roots. The startup plugin parses options with commander through `dsh-cmdline` and publishes `tuiStartup`; the runner reads those values from its config expressions, creates or resumes one core Agent with the ordinary Agent registry, and drives turns with `agent.followup()` and `agent.whenIdle()` while flushing the Session after each turn. The startup banner prints the pixel-art mouse mark beside the model, mode, and workspace facts. While a turn waits for the model or a tool, a live spinner shows the current phase, step, tool arguments, and elapsed seconds; on a cold local model it first shows `Waking <model>…`, prints `✓ <model> awake in <duration>` when Ollama `/api/ps` reports the model loaded, and records `wakeMs` on the turn span before `Thinking…` begins; streamed reasoning is shown under a separate `thinking:` block and assistant Markdown is formatted line-by-line into terminal ANSI styling (bold, italic, inline code, headings, lists, tables, and fenced code) without raw markers. The plugin also registers `serve_http`, which starts, lists, and stops persistent detached loopback static servers for workspace directories; those servers keep serving after Mice exits so refreshing the URL still works after a restart. It registers `add_mcp_server` so a pasted MCP server configuration can be normalized and inserted through the profile config editor as a `@deepseek-ai/dsh-mcp-client` row, exposing tools as `mcp__<serverName>__<tool>`; regular chat input containing an MCP JSON config is detected and registered before the model call. It registers `memory_search`, `memory_save`, and `memory_forget` over a SQLite FTS5 store with optional Ollama embeddings (`$MICE_HOME/mice-memory.db`; `MICE_EMBED_MODEL`, FTS fallback, no auto-download), records episode summaries on Session switch or exit, consolidates pending episodes through a configurable summarizer (`MICE_SUMMARY_MODEL`, heuristic fallback) into deduplicated facts/procedures with provenance and stale pruning, and injects bounded recalled memory plus a structured `<working_memory>` block (task, plan, active, verified, memory, recent slots) before turns. Each turn also records local trace spans for turn/model/tool/memory/context/compaction work in `$MICE_HOME/traces` and checks whether answers based on searched sources cite a result URL. The `convert_document` tool extracts PDF text with local system tooling and converts PDF/Markdown/TXT/HTML/RTF/DOCX into Markdown, text, HTML, or DOCX without network access or package installs. The `/browser` controller launches one Playwright Chromium browser (headless or headed) on demand and exposes five ref-based browser tools; the browser stays alive across turns in the Mice process and closes on exit. The interactive app renders `agent/assistant-stream` frames and `session/event` records (tool calls, tool results, errors, fallbacks), lists the scoped tool registry with `/tools`, applies deterministic tool denials for task modes with `/task`, answers `approval/request` through a line prompt, and disposes the Agent and flushes on exit. The `models` and `run` forms are argument normalization for the existing `local-models` and `local` profiles; the installed `mice` entry shares the `dsh` runner without bypassing profiles.

<a id="model-experience"></a>
## Model Experience

### Local terminal request context

#### What the model sees

The model sees the same compact persona, tool schemas, and bounded observations as the `local` profile. Interactive terminal rendering—stream banners, spinners, tool trace, slash-command output, and approval prompts—never enters model requests; only the user's typed prompt, the model's tool calls and results, and ordinary Session events cross the model boundary.

#### Token effect

Interactive turns share one persisted Session and therefore one growing model history, subject to the local compaction and tool-result pruning settings. Starting a new Session with `/new` or `--resume` selection changes only the history prefix; the persona and tool schemas are unchanged.

#### KV Cache effect

The persona, tool schemas, and model selection stay fixed for the Session unless `/model`, `/permission`, or a new Session changes them. Streaming and terminal rendering are process-local and do not alter the request prefix; compaction, pruning, and tool-result truncation replace earlier history and end prefix reuse at the replaced position.

## Known Limitations and Deferred Work
<a id="known-limitations-and-deferred-work"></a>

- **Local Ollama only.** The profile inherits the native Ollama adapter, model discovery, and selection file from `dsh-local`; other providers are not composed.
- **Semantic memory needs an installed embedding model.** Without `MICE_EMBED_MODEL`, memory stays lexical FTS5 plus recency; embeddings are never downloaded automatically. Without `MICE_SUMMARY_MODEL`, consolidation uses the selected model or heuristic fallback and stale pruning runs only after consolidation.
- **Terminal UI is line-oriented except buffered JSON/code-fence paste.** Image attachments in the composer and full-screen layout remain deferred.
- **Browser tools are opt-in and need Playwright Chromium.** `/browser on` launches Playwright's Chromium (or `MICE_BROWSER_EXECUTABLE`); install it with `npx playwright-core install chromium` if missing. Browser pages and cookies are process-local and close when Mice exits; image attachments in the composer remain deferred.
- **Approval prompts are yes/no.** Approval grants apply to the requested call once; standing policy changes go through `/permission`.
- **Sessions resume by exact id in the same directory.** `--resume` still enforces the saved working directory and the headless-compatible preset precondition; a session selector and cross-directory resume are deferred.

<a id="dev-note"></a>
### Dev Note

None.
