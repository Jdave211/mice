# Mice

![Mice pixel mouse logo](packages/bundle/local-tui/assets/mice-logo.png)

Mice is a local-first coding harness for local models. It runs a complete terminal coding agent loop with workspace file and shell tools, code search, parallel role-based subagents, durable memory, MCP servers, plugins, background jobs, and persisted sessions, with small context budgets and lean serial tool schemas designed for 2B–12B local models.

## Install

Install Mice with the native installer. It downloads an official Node.js 24.22.3 runtime and the matching Mice runtime into your home directory and creates a `mice` launcher without npm or root permissions. If Ollama is missing, Mice installs it automatically (disable with `MICE_OLLAMA_AUTOINSTALL=0`) and starts the local server.

macOS, Linux, and WSL:

```sh
curl -fsSL https://theharnesscompany.ca/install.sh | bash
```

Windows PowerShell:

```powershell
irm https://theharnesscompany.ca/install.ps1 | iex
```

Open a new terminal and run `mice --version` and `mice`. In the current macOS/Linux terminal, run `export PATH="$HOME/.local/bin:$PATH"` first if `mice` is not found.

The installer does not use npm's global prefix, so root-owned `/usr/local` permissions and `EACCES` do not apply. It downloads official Node.js 24.22.3 and the matching Mice runtime into `~/.local/share/mice` (`%USERPROFILE%\.local\share\mice` on Windows), verifies the Node.js archive SHA-256 and runtime package SHA-512 integrity checksum, writes the `mice` launcher to `~/.local/bin/mice` (`mice.cmd` on Windows), and adds `~/.local/bin` to `.zshrc`/`.bash_profile` or the Windows user PATH when missing. To install under different user-owned directories, export `MICE_INSTALL_DIR` and `MICE_BIN_DIR` before running the installer; set `MICE_VERSION` for a specific release or dist-tag (default `latest`). Supported: macOS arm64/x64, Linux arm64/x64 (glibc), Windows x64.

The npm package remains available as a secondary option. Install the current `0.2.3-alpha.31` prerelease (also tagged `alpha`; use `@latest` or `@alpha` while only prerelease versions exist):

```sh
npm install -g @mice-ai/mice@latest
```

If `npm config get prefix` points at a root-owned directory such as `/usr/local`, npm fails with `EACCES` before Mice installs. Do not use `sudo npm install -g`; use a user-owned prefix instead and add its `bin` directory to `PATH`:

```sh
npm install -g @mice-ai/mice@latest --prefix "$HOME/.local"
export PATH="$HOME/.local/bin:$PATH"
mice --version
```

To run from a checkout instead, see [Quick start](#run-from-source).

<a id="run"></a>

<a id="run-from-source"></a>

## Quick start

Run Mice from a built checkout. Mice installs Ollama automatically when missing, starts the local Ollama server, and uses an already-installed local model. When no model is installed, interactive `mice` offers to download a recommended model through Mice; you can also download and select one explicitly with `mice models use`:

```sh
pnpm install
pnpm run build
pnpm mice models use qwen3.5:4b   # optional; first interactive mice can also offer a download
pnpm mice
```

`mice` opens the interactive terminal agent. Run one task and exit with `mice run "fix the failing test"`, or start with a prompt using `mice "summarize this repo"`.

## What is built in

- **Interactive terminal agent** — one-command `/connect` setup for curated remote tools (GitHub, Linear, Sentry, Vercel, Supabase, Figma, Notion, Dropbox, Slack, Gmail, Google Calendar, Google Drive) plus the local `office` skill and Word/Excel/PowerPoint/PDF tools; branded `mice ›` prompt and `▸ mice` output headers, live `✻ mice · …` working spinner with elapsed time and current step, separate cold-model `Waking <model>…` phase and `awake in` duration before `Thinking…`, separate `▸ mice · thinking` output when enabled, `⚙`/`✓ mice · <tool>` calls and results, in-session `/models use <tag>` downloads with progress and `Ctrl-C` cancellation, Markdown rendered into terminal styling without raw `**`/`#`/backtick markers, approvals, `Ctrl-C` cancellation, `/help`, `/model`, `/models`, `/open`, `/profile`, `/tools`, `/task`, `/permission`, `/think`, `/context`, `/skills`, `/search`, `/new`, `/clear`, `/trace [spans]`, `/export`, and `/exit`.
- **Just run `mice`** — installs Ollama automatically when missing, starts the local server automatically, discovers already-installed models, and offers/downloads models through Mice only after you accept the prompt or run `mice models use`/`pull`; no need to open the Ollama app or configure an endpoint.
- **Hugging Face GGUF models** — `mice models hf <huggingface-url-or-repo>` resolves public GGUF repos, `/tree/<revision>[/<folder>]` links, direct `/blob/` or `/resolve/` `.gguf` links (including abliterated and custom quantized models), `hf.co/owner/repo[:quant]`, and bare `owner/repo[:quant]`; non-model links (datasets, Spaces, profiles, papers, collections, settings, model listings), unsupported paths, repos with no GGUF files, projector-only repos, and direct non-GGUF or projector links fail with actionable errors, and HTTP 429 rate limits suggest retrying or setting `HF_TOKEN`. Incomplete, duplicated, or mismatched split GGUF shards are rejected before downloading; disk-full Ollama pulls clean up that pull’s unreferenced unfinished blobs before reporting the error, and `mice models cleanup` removes older orphaned Ollama blob/partial files. It picks a fitting quantization (preferring `Q4_K_M`; or choose `:Q4_K_M` / `--quant Q8_0`), prints download size, RAM fit, free disk (including automatically downloaded companion files such as `mmproj` projectors), and a rough active-weight speed estimate before downloading, installs through Ollama's `hf.co/...` pull support, and switches the default. `mice models use hf.co/<owner>/<repo>:<quant>` and `mice models pull` accept the same sources. Inside the terminal, `/models` opens an arrow-key picker for installed models (showing Ollama quantization metadata), and `/models hf <source>` shows an arrow-key scrollable quantization picker with size/fit/speed when multiple quants exist (or use `--quant <tag>` to skip it), sharing that picker/precheck result only with the next model turn (capped at 800 characters and cleared when that turn ends) so follow-ups like “use the smallest one” work without keeping model metadata in working memory. The model can also call `install_hf_model` when you paste a Hugging Face link and say “install and switch to this model”. RAM/disk failures require `--force`, which still refuses when the total download exceeds free disk; gated/private repos use `HF_TOKEN`.
- **Local model optimization** — native Ollama adapter, installed-model discovery, hardware-aware `ModelProfile`, compact context budgets, compaction/pruning, serial tool calls, tool-call budget guard, prompted-JSON/grammar-constrained fallback for models without native tool templates, keep-alive tuning, and model `guide`/`recommend`/`profile`/`eval` commands, including fit-grouped recommendation cards with install commands and `/model available` grouped download cards.
- **Coding and document tools** — `read`, `write`, `edit`, `glob`, `grep`, `bash`, `todo_write`, `read_image`, and `convert_document` for local PDF/Markdown/HTML/DOCX conversion; serialized execution with read-before-edit and bounded output.
- **Small-model harness tuning** — a token-budgeted `repo_map` (TypeScript/JavaScript compiler AST plus lightweight Python, Go, Rust, C-family, shell, and Markdown symbol extraction with relative import links) injects a compact task-focused map with detected project languages and check commands from root manifests (`package.json`, `go.mod`, `Cargo.toml`, Python/pytest manifests, `Makefile`) on the first step of coding turns; successful writes/edits get immediate syntax (including Go `gofmt -e` and Rust `rustfmt`) and local-linter diagnostics (`edit feedback`); failed test/build/lint commands and finished failed background `job_output` reads return a structured failure summary for the next fix step; the same coding kit runs in one-shot `local` (`mice run`) and interactive `local-tui`; subagent playbooks add reproduce-first debugging, TDD, repo-map navigation, verification, and evidence-before-claims workflows; built-in harness guidance seeds a small-model coding playbook and the bundled `swe-coding` skill expands the SWE feature/bug/test workflow when the skill tool is available.
- **Web and browser** — keyless headless Playwright browser search by default (tries Google first, then falls back to Brave, Yahoo, Startpage, and Bing; `MICE_SEARCH_ENGINE` selects `brave`, `startpage`, `yahoo`, or `bing` as primary; Brave is a search website rendered by headless Chromium rather than a required browser app, and its rich snippets carry live scores, dates, and fixture lists; SearXNG when `MICE_SEARXNG_URL` is configured), `web_fetch` markdown conversion, and Playwright Chromium browser tools on by default (`browser_navigate`, `browser_snapshot`, `browser_click`, `browser_type`, `browser_press_key` including Escape to dismiss modal overlays, `browser_scroll`, `browser_back`, `browser_wait` for async rendered content, and `browser_screenshot` with optional full-page capture and workspace output path; headless Chromium starts on the first browser tool call, falls back to an installed system Chrome/Chromium/Edge/Brave, `/browser install` downloads the matching Chromium when none exists, `/browser off` disables, and `/browser on [headless|headed]` switches mode). Local dashboards, charts, generated images, and HTML demos can be built in the workspace, served with `serve_http`, opened at the returned `127.0.0.1` URL through `browser_navigate`, and visually verified with `browser_screenshot` plus `read_image`. Plugin management in the terminal now lists available official on-demand bundles and installs an offered bundle’s exact version with `/plugin add <name>`. The `open` tool and `/open <path|url>` open local files and folders in their native desktop app or file manager and open http(s) websites in the default browser on your device.
- **Hybrid local memory and skills** — SQLite FTS5 plus optional Ollama embeddings (`MICE_EMBED_MODEL`; no auto-download, FTS fallback), `/remember`, `/learn` reusable skills, `/skills`, `/context` structured working-memory slots, `/memory status|consolidate`, automatic bounded recall, session episode summaries, background fact/procedure distillation with a configurable summarizer (`MICE_SUMMARY_MODEL`, heuristic fallback), source tracking and stale-entry pruning.
- **Background work and serving** — managed background bash jobs, `serve_http` for persistent detached localhost static servers, and process-local job output/kill tools.
- **Subagents and automations** — `subagents` starts parallel role-based child agents (`investigate`, `research`, `implement`, `review`, `general`) with automatic completion notices; `schedule_create`/`schedule_list`/`schedule_view`/`schedule_edit` set up durable recurring or future tasks through chat with local time context (for example a conditional weekly cold-weather email check).
- **MCP and plugins** — paste MCP server JSON in regular chat to auto-register the Mice MCP client plugin; `/plugin` lists, installs, removes, and toggles bundles and individual plugin rows.
- **Persisted sessions** — every turn is saved under `$MICE_HOME/sessions`, resumable with `mice --resume <session-id>`, and exportable as JSONL traces.
- **Evals and traces** — `mice models eval --suite core|agent|all` covers core and agent suites plus 100 strict use cases across 12 categories (chat, conversation, autonomous tool choice, typed tool args, scripted tool loops, strict JSON, memory/MCP, instructions, reasoning, coding, docs/web); records are trace-linked in `$MICE_HOME/evals.jsonl` with per-test spans, baseline latency/token/pass-rate comparison, and `--min-pass-rate`, `--max-avg-ms`, `--max-latency-regression`, `--max-token-regression` gates. Terminal turns record structured model/tool/memory/context/compaction spans under `$MICE_HOME/traces` visible with `/trace spans`. For external benchmarks, run the official harnesses (SWE-bench via its Docker harness, Terminal-Bench via Harbor) against the built `mice` entry after local tuning and smoke checks; without Docker or datasets, use the local eval suites and coding smoke tests first.

## Environment

| Variable | Meaning |
|---|---|
| `MICE_HOME` | Mice data home; defaults to `~/.mice` |
| `MICE_MODEL` | Local model override for one run (also `MICE_LOCAL_MODEL`) |
| `MICE_OLLAMA_URL` / `MICE_LOCAL_BASE_URL` | Ollama endpoint, default `http://127.0.0.1:11434` |
| `MICE_CONTEXT_WINDOW` | Fallback context window when Ollama metadata is unavailable |
| `MICE_OLLAMA_KEEP_ALIVE` | Ollama model keep-alive duration, default `15m`; `0` unloads after each reply |
| `MICE_OLLAMA_BIN` | Optional path to the `ollama` executable when auto-start cannot find it |
| `MICE_OLLAMA_AUTOINSTALL` | Install Ollama automatically when missing; `0` disables automatic installation |
| `MICE_OLLAMA_INSTALL_TIMEOUT_MS` | Maximum wait for an automatic Ollama install, default `600000` |
| `MICE_OLLAMA_AUTOSTART` | Auto-start a local loopback Ollama server; `0` disables |
| `MICE_OLLAMA_START_TIMEOUT_MS` | Maximum wait for an auto-started server, default `30000` |
| `MICE_SEARCH_ENGINE` | Primary rendered search engine: `google` (default), `brave`, `yahoo`, `startpage`, or `bing` |
| `MICE_SEARXNG_URL` / `MICE_BING_URL` | Web search provider and legacy Bing HTML overrides |
| `MICE_MEMORY_DB` | Override the SQLite memory database path |
| `MICE_EMBED_MODEL` | Optional installed Ollama embedding model for hybrid vector memory |
| `MICE_SUMMARY_MODEL` | Optional installed Ollama model for fact distillation and compaction summaries |
| `MICE_CONSOLIDATE_EVERY` | Pending episode threshold before automatic memory consolidation (default `4`) |
| `MICE_MEMORY_STALE_DAYS` | Age in days before automatically distilled memory is pruned (default `90`) |
| `MICE_BROWSER_EXECUTABLE` | Chromium/Chrome executable for Playwright browser mode |
| `HF_TOKEN` / `HUGGING_FACE_HUB_TOKEN` | Optional token for gated/private Hugging Face repositories (`mice models hf`); `HF_TOKEN` wins |
| `HF_ENDPOINT` | Hugging Face base URL for model metadata lookup (default `https://huggingface.co`) |
| `MICE_PERMISSION_MODE` | Permission preset override |
| `MICE_MAX_TOOL_CALLS_PER_TURN` | Tool-call cap per turn in the local profile (default `64`; `0` = unlimited) |
| `MICE_REPO_MAP_TOKENS` | Default `repo_map` token budget (default `1200`) |
| `MICE_INITIAL_REPO_MAP_TOKENS` | Step-one proactive repository map budget (default `380`; `0` not supported, set tiny value to reduce) |
| `MICE_EDIT_LINT` | Set to `0` to disable local linter discovery in edit feedback |
| `MICE_TEST_FEEDBACK` | Set to `0` to disable structured failure feedback after failed checks and failed background `job_output` reads |

`mice` maps `MICE_*` variables to its launcher configuration; legacy environment aliases remain accepted for compatibility, with `MICE_*` taking precedence.

## Terminal commands

| Command | Effect |
|---|---|
| `/plugin [list\|add\|remove\|enable\|disable\|rows\|toggle\|mcp]` | Manage profile bundles, individual plugin rows, and pasted MCP servers. |
| `/browser [status\|on [headless\|headed]\|off\|install]` | Check, start or switch mode for, disable the Playwright browser session, or install its matching Chromium (on by default; starts on the first browser tool call). |
| `/remember <fact>` / `/learn <title>: <steps>` | Save a durable preference or reusable procedure. |
| `/memory [query\|recent\|status\|consolidate\|forget <id>\|clear]` | Search, inspect, consolidate, or manage local memory. |
| `/skills [query]` | List or search saved reusable procedural skills. |
| `/context` | Show structured working-memory slots for the session. |
| `/search [status\|json]` | Show search provider status or print the SearXNG profile patch. |
| `/connect [id\|id off]` | List and connect curated remote tools (GitHub, Slack, Notion, Google Workspace, and more) with stored tokens or browser OAuth; `/connect <id> off` disconnects. |
| `/model [tag\|use <tag>\|available [filter]]` | Show current model limits, switch installed models, download and switch with `/models use`, or list downloadable models. |
| `/models [use\|pull\|hf <source>\|delete <tag>\|recommend [task]\|guide]` | Pick/list installed local models with an arrow-key selector in a terminal (Enter switches and saves default; rows include quantization metadata), precheck/install/switch Hugging Face GGUF models with `hf <source>` (arrow-key scrollable quant picker with size/fit/speed when multiple variants exist; `--quant <tag>` skips it, `--no-select`, `--force`), download/select/delete, or show hardware-fit recommendations. |
| `/task [mode]` | Switch deterministic tool modes (`coding`, `extract`, `search`, `docs`, `vision`). |
| `/think [on\|off]` | Show or hide streamed model thinking output for this session when the model supports it. |
| `/export [path]` | Export the current session trace as JSONL. |

## Repository layout

| Path | Contents |
|---|---|
| `apps/` | Product entry points: CLI (`apps/cli`), Web UI, Desktop, desktop host and publisher, plugin-market generator |
| `packages/` | Cordis plugin packages grouped by capability; the local TUI product lives in `packages/bundle/local-tui`, `local`, `local-models`, and `local-web` |
| `mice-docs/` | Product documentation website (`site.json`, `.mdx` pages, fonts, and zero-dependency preview builder) |
| `docs/` | Engineering reference, subsystem docs, and contributor guides |
| `website/` | VitePress projection for the long-form reference documentation set |
| `python/` | Python SDK and runtime packages |
| `native/` | Native helpers and platform packages |
| `scripts/` | Repository gates, generators, and release tooling |
| `snapshots/` | Recorded session, SDK, and Web snapshots |
| `vendor/` | Vendored Cordis packages |
| `patches/` | Dependency patches |
| `benchmarks/` | Performance gates and benchmark fixtures |

The interactive terminal product lives in `packages/bundle/local-tui`; `apps/cli` provides the `mice` entry point.

## Documentation

Product documentation lives in [mice-docs](mice-docs/) and is deployed to Netlify at [theharnesscompany.ca](https://theharnesscompany.ca) (also `mice.theharnesscompany.ca`). It is built with a zero-dependency static generator (`site.json` + `.mdx` + `preview.mjs`). Build it with `pnpm docs:mice`, or serve it locally at `http://127.0.0.1:4173` with `pnpm docs:mice:dev`.

## Safety

Review [SAFETY.md](SAFETY.md) before running agents with filesystem or shell access.

Local model inference keeps prompts on your configured Ollama endpoint, but Mice stores sessions, memory, traces, and connector credentials as plaintext files under `$MICE_HOME` (default `~/.mice`), and enabled shell, browser, web, MCP, and connector tools can send local data to external services. Treat Mice as a tool with access to your files and network, not as a confidentiality boundary for secrets or sensitive data. See [Local data and network access](https://theharnesscompany.ca/getting-started/local-setup#local-data-and-network-access).
