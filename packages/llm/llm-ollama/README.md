---
description: "Native local Ollama adapter for the Mice LLM service: dynamic installed-model discovery, local chat/tool/image streaming, no credential, and selection-file helpers."
kind: "package-reference"
---

# @mice-ai/mice-llm-ollama

English | [中文](README.zh.md)

## Summary

Use `mice-llm-ollama` to route model requests to a locally running Ollama process over its native HTTP API. It registers one provider route (default `local`), installs Ollama automatically when its executable is missing, starts a loopback Ollama server automatically when needed, discovers installed models dynamically from `/api/tags`, resolves per-model context length and vision capability from `/api/show`, and streams text, reasoning, tool calls, and images through `/api/chat`. No API key is sent and no cloud route is involved. It also exports the local client and selection-file helpers used by the `local-models` command.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Mount the plugin in a composition that already provides `ctx.llm` (and optionally `ctx.attachments` for image reads). Mice does not require Ollama to be preinstalled: when the executable is missing and automatic installation is enabled, it installs Ollama with Homebrew on macOS when available, otherwise the official install script on macOS/Linux or winget/the official installer on Windows. For a loopback HTTP endpoint that is not answering, the client starts `ollama serve` in the background and waits for it automatically; opening the Ollama app or running a separate server is not required.

```yaml
- name: '@mice-ai/mice-llm'
- name: '@mice-ai/mice-llm-ollama'
  config:
    provider: local
    baseURL: http://127.0.0.1:11434
    contextWindow: 32768
    maxTokens: 4096
    think: false
    autoStart: true
    keepAlive: 15m
```

| Field | Default | Meaning |
|---|---|---|
| `provider` | `local` | Provider route key; must be non-blank and unique among adapters |
| `baseURL` | `$MICE_OLLAMA_URL`, then `$MICE_LOCAL_BASE_URL`, then `http://127.0.0.1:11434` | Local Ollama root without `/api`; a trailing `/v1` is tolerated |
| `contextWindow` | `32768` | Fallback window when `/api/show` reports no `*.context_length` |
| `maxTokens` | `4096` | Per-request output cap and model metadata default |
| `think` | omitted | Passed to `/api/chat` as `think`; omission keeps Ollama's own default |
| `maxToolCallsPerStep` | `1` | Maximum tool calls executed from one assistant response |
| `autoStart` | `true` | Start a local loopback Ollama server when a request cannot connect; `MICE_OLLAMA_AUTOSTART=0` disables |
| `autoInstall` | `true` | Install Ollama automatically when the executable is missing; `MICE_OLLAMA_AUTOINSTALL=0` disables |
| `keepAlive` | `15m` | Ollama `keep_alive` sent with `/api/chat`, keeping the local model warm between turns |
| `retryPolicy` | omitted | Provider-owned model-request retry policy (normal mode with five retries when omitted); local profiles configure one corrective retry |

The derived model profile caps the effective context window by host RAM and model size: 16 GB hosts use 32,768 tokens for models up to 10B (16,384 for larger models), 12 GB hosts use 32,768 for models up to 5B (16,384 for larger models), 8 GB hosts use 16,384 for models up to 10B (8,192 for larger models), larger hosts scale up to 65,536, and tiny models cap at 16,384; the configured `contextWindow` is a fallback clamped by `/api/show` metadata and this RAM budget. Auto-start discovers `ollama` on `PATH` and standard install locations, or use `MICE_OLLAMA_BIN`. When the executable is still missing, automatic installation uses Homebrew on macOS when available, the official install script on macOS/Linux, or winget/the official installer on Windows; `MICE_OLLAMA_INSTALL_TIMEOUT_MS` bounds installation (default `600000`). `MICE_OLLAMA_START_TIMEOUT_MS` bounds startup waiting (default `30000`).

Ollama server rejections for malformed or truncated model-generated tool-call arguments (`llama-server returned invalid tool call arguments...`) map to `INVALID_TOOL_ARGUMENTS`, so the shared retry policy can retry with corrective guidance instead of treating them as generic server failures. `OllamaClient` and the selection/server helpers are exported from the package root and `@mice-ai/mice-llm-ollama/client`: `listTags`, `show`, `pull`, `deleteModel`, `request`, `ensureServer`, `pickInstalledModel`, `readLocalModelSelection`, `writeLocalModelSelection`, `ensureOllamaServer`, `installOllama`, `ollamaInstallCommand`, `isLoopbackOllamaBaseURL`, `isOllamaAutoInstallEnabled`, `resolveOllamaBinary`, and `ollamaServeEnvironment`.

Hugging Face GGUF helpers are exported from the package root: `parseHuggingFaceSource` accepts model page URLs, `/tree/<revision>[/<folder>]` repository or folder links, direct `/blob/` and `/resolve/` `.gguf` links, `hf.co/owner/repo[:quant]`, and bare `owner/repo[:quant]`; `diagnoseHuggingFaceSource` classifies rejected inputs (non-Hugging Face links, dataset/space/profile/listing links, malformed tree/file paths) with actionable messages; `resolveHuggingFaceModel` reads Hugging Face model metadata and the repository tree (rejecting diffusers/ComfyUI or text-to-image/image/video/audio-generation repositories with `HF_UNSUPPORTED_MODEL` before download, filtering `/tree/` folder links, grouping split GGUF shards, ignoring `mmproj` projectors for selection while reporting projector-only repos, non-GGUF/projector/outside-folder direct links, HTTP 429 rate limits, gated repos with `HF_TOKEN`/`HUGGING_FACE_HUB_TOKEN`, and alternate hosts with `HF_ENDPOINT`); `planHuggingFaceModel` selects a quantization (explicit tag/filename or fitting default preferring `Q4_K_M`), reports each available quant tag once, and runs `precheckHuggingFaceModel` for RAM fit, free disk, and a rough active-weight speed estimate; `installHuggingFaceModel`/`installHuggingFacePlan` pull the deterministic `hf.co/<repo>:<quant>` tag through Ollama, verify `/api/tags`, reject incomplete/duplicated/mismatched split GGUF shards, map disk-full pulls to `HF_DISK_FULL` after removing that pull’s unreferenced unfinished blobs, map Ollama 401/403 pulls to `HF_PULL_ACCESS_DENIED` with gated-repo credential guidance, and map Ollama's `http: no Location header in response` pull failure to `HF_PULL_NO_LOCATION` with an update/retry explanation. `cleanupOrphanedOllamaBlobs` removes unreferenced Ollama blob and partial files, optionally scoped to one pull’s digests or an age threshold. `probeHuggingFaceHardware` and `formatHuggingFacePlan` provide host facts and terminal-ready lines.

<a id="understand-the-implementation"></a>
## Understand the implementation

`OllamaAdapter` extends the Harness `LlmAdapter`. `OllamaClient.request` tries the endpoint, and on a connection failure to a loopback HTTP URL calls `ensureOllamaServer`, which probes `/api/tags`, installs Ollama when the executable is missing and automatic installation is enabled, spawns detached `ollama serve` with a matching `OLLAMA_HOST` and `OLLAMA_GO_TEMPLATE=0` when needed, polls until ready, and retries the request once. The plugin's `agent/created` hook also selects the first installed generation model when a local provider selection is blank. `listModels` calls `GET /api/tags` on each query, so installed models appear without configuration changes. `resolveModel` calls `POST /api/show` (cached per model for the adapter lifetime) to obtain the model's `*.context_length` and `capabilities` (vision toggles image input); a missing model maps to `UNKNOWN_MODEL`. Each adapter serializes `/api/chat` calls through a FIFO queue so parallel agents never overlap on the local Ollama server; a queued request can be cancelled while waiting and an active stream releases the queue when it ends or aborts. `stream` sends one `/api/chat` request with streamed NDJSON: it converts Harness system, developer, user, assistant, and tool messages into Ollama chat messages, turns tool definitions into function tools, presets `options.num_ctx` to the resolved context window, and maps streamed `content`, `thinking`, and `tool_calls` into Harness text, reasoning, and tool-call blocks. A terminal `done` record supplies usage counts and the finish reason. HTTP errors, unreachable endpoints, malformed NDJSON, and empty responses become structured `LlmError` failures. Image blocks are resolved through the mounted attachment service and sent as base64; offloaded images become placeholder text.

<a id="model-experience"></a>
## Model Experience

### Ollama request and response projection

#### What the model sees

The model receives the assembled system prompt, history messages, and tool definitions in Ollama chat format. Tool calls arrive as Ollama `tool_calls` with parsed argument objects; tool results return as `tool` messages carrying the originating tool name. Image handles appear as text beside base64 image data in their user or tool message. Reasoning arrives as Ollama `thinking` deltas and is recorded as reasoning content. The adapter coalesces leading system and developer text into one leading system message and represents later prompt updates as user-role `<system-reminder>` messages, because local chat templates such as Qwen3.5 reject system messages after the beginning; image handles and offloaded-image placeholders stay inside their user or tool message content rather than creating mid-history system messages.

#### Token effect

Every request replays the full Harness history in Ollama message format; `options.num_ctx` is set to the resolved context window, and `options.num_predict` caps output when the caller sets `maxTokens`. Usage comes from Ollama's `prompt_eval_count` and `eval_count`.

#### KV Cache effect

Requests are stateless HTTP calls; no adapter-side cache state is kept. Ollama may reuse its own prompt cache when the request prefix is unchanged; compaction, pruning, and spill replace earlier history and end provider-side reuse from that point.

## Known Limitations and Deferred Work

- **Native Ollama API only.** The adapter speaks `/api/chat`, `/api/tags`, and `/api/show`; it does not talk to OpenAI-compatible servers such as LM Studio, llama.cpp, or vLLM.
- **No streaming tool-argument deltas.** Ollama returns complete tool calls in a single chunk; the adapter emits one `tool-call-delta` per call.
- **Context length defaults when metadata is absent.** Models whose `/api/show` lacks a `context_length` field use the configured fallback, which may differ from the model's trained window.
- **Hugging Face pulls require Ollama support and a compatible GGUF.** `installHuggingFaceModel` delegates downloading to Ollama's `hf.co/...` pull, so older Ollama builds or unsupported architectures fail at pull time. Precheck speed and RAM figures are rough heuristics; gated/private repositories need a token and license acceptance on Hugging Face.
- **Automatic install and start cover local HTTP loopback endpoints.** If automatic installation or server startup fails, the endpoint is remote, or the URL uses HTTPS, Mice reports the failure and expects a server you manage (set `MICE_OLLAMA_BIN`, install Ollama manually, or set `MICE_OLLAMA_AUTOINSTALL=0` / `MICE_OLLAMA_AUTOSTART=0` to disable automation).

<a id="dev-note"></a>
### Dev Note

None.
