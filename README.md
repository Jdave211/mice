# Mice

English | [中文](README.zh.md)

![Mice pixel mouse logo](packages/bundle/local-tui/assets/mice-logo.png)

Mice is a local-first terminal coding agent built for Ollama-served and quantized local models. It runs a complete agent loop — tools, approvals, memory, browser automation, MCP servers, plugins, background jobs, and persisted sessions — with small context budgets and lean serial tool schemas designed for 2B–12B local models.

<a id="run"></a>

<a id="run-from-source"></a>

## Quick start

Install Ollama and a model, then run Mice from a built checkout:

```sh
ollama pull qwen3.5:4b
pnpm install
pnpm run build
pnpm mice
```

`mice` opens the interactive terminal agent. Run one task and exit with `mice run "fix the failing test"`, or start with a prompt using `mice "summarize this repo"`.

## What is built in

- **Interactive terminal agent** — live working spinner with elapsed time and current step, separate cold-model `Waking <model>…` phase and `awake in` duration before `Thinking…`, separate streamed `thinking:` output when enabled, live tool arguments and status, Markdown rendered into terminal styling without raw `**`/`#`/backtick markers, approvals, `Ctrl-C` cancellation, `/help`, `/model`, `/models`, `/profile`, `/tools`, `/task`, `/permission`, `/think`, `/context`, `/skills`, `/search`, `/new`, `/clear`, `/trace [spans]`, `/export`, and `/exit`.
- **Local model optimization** — native Ollama adapter, installed-model discovery, hardware-aware `ModelProfile`, compact context budgets, compaction/pruning, serial tool calls, tool-call budget guard, prompted-JSON/grammar-constrained fallback for models without native tool templates, keep-alive tuning, and model `guide`/`recommend`/`profile`/`eval` commands.
- **Coding and document tools** — `read`, `write`, `edit`, `glob`, `grep`, `bash`, `todo_write`, `read_image`, and `convert_document` for local PDF/Markdown/HTML/DOCX conversion; serialized execution with read-before-edit and bounded output.
- **Web and browser** — keyless headless Playwright browser search by default (renders Startpage web results and snippets, with Yahoo available for live score widgets; `MICE_SEARCH_ENGINE` selects `yahoo`, `google`, `brave`, or `bing`, with automatic fallback; SearXNG when `MICE_SEARXNG_URL` is configured), `web_fetch` markdown conversion, and opt-in direct Playwright Chromium tools (`/browser on [headless|headed]`, `browser_navigate`, `browser_snapshot`, `browser_click`, `browser_type`, `browser_screenshot`).
- **Hybrid local memory and skills** — SQLite FTS5 plus optional Ollama embeddings (`MICE_EMBED_MODEL`; no auto-download, FTS fallback), `/remember`, `/learn` reusable skills, `/skills`, `/context` structured working-memory slots, `/memory status|consolidate`, automatic bounded recall, session episode summaries, background fact/procedure distillation with a configurable summarizer (`MICE_SUMMARY_MODEL`, heuristic fallback), provenance and stale-entry pruning.
- **Background work and serving** — managed background bash jobs, `serve_http` for persistent detached localhost static servers, and process-local job output/kill tools.
- **MCP and plugins** — paste MCP server JSON in regular chat to auto-register a `dsh-mcp-client` plugin; `/plugin` lists, installs, removes, and toggles bundles and individual plugin rows.
- **Persisted sessions** — every turn is saved under `$MICE_HOME/sessions`, resumable with `mice --resume <session-id>`, and exportable as JSONL traces.
- **Evals and traces** — `mice models eval --suite core|agent|all` covers core and agent suites plus 100 strict use cases across 12 categories (chat, conversation, autonomous tool choice, typed tool args, scripted tool loops, strict JSON, memory/MCP, instructions, reasoning, coding, docs/web); records are trace-linked in `$MICE_HOME/evals.jsonl` with per-test spans, baseline latency/token/pass-rate comparison, and `--min-pass-rate`, `--max-avg-ms`, `--max-latency-regression`, `--max-token-regression` gates. Terminal turns record structured model/tool/memory/context/compaction spans under `$MICE_HOME/traces` visible with `/trace spans`.

## Environment

| Variable | Meaning |
|---|---|
| `MICE_HOME` | Mice data home; defaults to `~/.mice` |
| `MICE_MODEL` | Local model override for one run (also `MICE_LOCAL_MODEL` / legacy `DSH_LOCAL_MODEL`) |
| `MICE_OLLAMA_URL` / `MICE_LOCAL_BASE_URL` | Ollama endpoint, default `http://127.0.0.1:11434` |
| `MICE_CONTEXT_WINDOW` | Fallback context window when Ollama metadata is unavailable |
| `MICE_OLLAMA_KEEP_ALIVE` | Ollama model keep-alive duration, default `15m`; `0` unloads after each reply |
| `MICE_SEARCH_ENGINE` | Primary rendered search engine: `startpage` (default), `yahoo`, `google`, `brave`, or `bing` |
| `MICE_SEARXNG_URL` / `MICE_BING_URL` | Web search provider and legacy Bing HTML overrides |
| `MICE_MEMORY_DB` | Override the SQLite memory database path |
| `MICE_EMBED_MODEL` | Optional installed Ollama embedding model for hybrid vector memory |
| `MICE_SUMMARY_MODEL` | Optional installed Ollama model for fact distillation and compaction summaries |
| `MICE_CONSOLIDATE_EVERY` | Pending episode threshold before automatic memory consolidation (default `4`) |
| `MICE_MEMORY_STALE_DAYS` | Age in days before automatically distilled memory is pruned (default `90`) |
| `MICE_BROWSER_EXECUTABLE` | Chromium/Chrome executable for Playwright browser mode |
| `MICE_PERMISSION_MODE` | Permission preset override |
| `MICE_MAX_TOOL_CALLS_PER_TURN` | Tool-call cap per turn in the local profile (default `32`; `0` = unlimited) |

`mice` maps `MICE_*` variables to the underlying launcher configuration; legacy `DSH_*` names remain accepted for internal compatibility.

## Terminal commands

| Command | Effect |
|---|---|
| `/plugin [list\|add\|remove\|enable\|disable\|rows\|toggle\|mcp]` | Manage profile bundles, individual plugin rows, and pasted MCP servers. |
| `/browser [status\|on [headless\|headed]\|off]` | Start or stop the opt-in Playwright browser session. |
| `/remember <fact>` / `/learn <title>: <steps>` | Save a durable preference or reusable procedure. |
| `/memory [query\|recent\|status\|consolidate\|forget <id>\|clear]` | Search, inspect, consolidate, or manage local memory. |
| `/skills [query]` | List or search saved reusable procedural skills. |
| `/context` | Show structured working-memory slots for the session. |
| `/search [status\|json]` | Show search provider status or print the SearXNG profile patch. |
| `/models` | List installed local models. |
| `/task [mode]` | Switch deterministic tool modes (`coding`, `extract`, `search`, `docs`, `vision`). |
| `/think [on\|off]` | Show or hide streamed model thinking output for this session when the model supports it. |
| `/export [path]` | Export the current session trace as JSONL. |

## Repository map

Mice is assembled from the plugin packages under `packages/`; the interactive terminal product lives in `packages/bundle/local-tui`, `packages/bundle/local`, `packages/bundle/local-models`, and `packages/bundle/local-web`. The `apps/cli` package provides the `mice` entry point. Internal package identifiers use the existing workspace scope while the external product surface is Mice.

## Documentation

Product documentation lives in [mice-docs](mice-docs/) and follows the open-source DevDocs docs-browser structure (manifest, entry index, content DB, instant sidebar search, keyboard navigation) with a Mantis-style dark API layout and zero-dependency preview (`site.json` + `.mdx`). Build it with `pnpm docs:mice`, or serve it locally at `http://127.0.0.1:4173` with `pnpm docs:mice:dev`.

## Safety

Review [SAFETY.md](SAFETY.md) before running agents with filesystem or shell access.
