---
description: "Native local Ollama adapter for the DeepSeek Harness LLM service: dynamic installed-model discovery, local chat/tool/image streaming, no credential, and selection-file helpers."
kind: "package-reference"
---

# @deepseek-ai/dsh-llm-ollama

English | [中文](README.zh.md)

## Summary

Use `dsh-llm-ollama` to route model requests to a locally running Ollama process over its native HTTP API. It registers one provider route (default `local`), discovers installed models dynamically from `/api/tags`, resolves per-model context length and vision capability from `/api/show`, and streams text, reasoning, tool calls, and images through `/api/chat`. No API key is sent and no cloud route is involved. It also exports the local client and selection-file helpers used by the `local-models` command.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Mount the plugin in a composition that already provides `ctx.llm` (and optionally `ctx.attachments` for image reads) on a machine with Ollama running locally.

```yaml
- name: '@deepseek-ai/dsh-llm'
- name: '@deepseek-ai/dsh-llm-ollama'
  config:
    provider: local
    baseURL: http://127.0.0.1:11434
    contextWindow: 32768
    maxTokens: 4096
    think: false
    keepAlive: 15m
```

| Field | Default | Meaning |
|---|---|---|
| `provider` | `local` | Provider route key; must be non-blank and unique among adapters |
| `baseURL` | `$DSH_OLLAMA_URL`, then `$DSH_LOCAL_BASE_URL`, then `http://127.0.0.1:11434` | Local Ollama root without `/api`; a trailing `/v1` is tolerated |
| `contextWindow` | `32768` | Fallback window when `/api/show` reports no `*.context_length` |
| `maxTokens` | `4096` | Per-request output cap and model metadata default |
| `think` | omitted | Passed to `/api/chat` as `think`; omission keeps Ollama's own default |
| `maxToolCallsPerStep` | `1` | Maximum tool calls executed from one assistant response |
| `keepAlive` | `15m` | Ollama `keep_alive` sent with `/api/chat`, keeping the local model warm between turns |

`OllamaClient` and the selection helpers are exported from the package root and `@deepseek-ai/dsh-llm-ollama/client`: `listTags`, `show`, `pull`, `deleteModel`, `readLocalModelSelection`, and `writeLocalModelSelection`.

<a id="understand-the-implementation"></a>
## Understand the implementation

`OllamaAdapter` extends the Harness `LlmAdapter`. `listModels` calls `GET /api/tags` on each query, so installed models appear without configuration changes. `resolveModel` calls `POST /api/show` (cached per model for the adapter lifetime) to obtain the model's `*.context_length` and `capabilities` (vision toggles image input); a missing model maps to `UNKNOWN_MODEL`. `stream` sends one `/api/chat` request with streamed NDJSON: it converts Harness system, developer, user, assistant, and tool messages into Ollama chat messages, turns tool definitions into function tools, presets `options.num_ctx` to the resolved context window, and maps streamed `content`, `thinking`, and `tool_calls` into Harness text, reasoning, and tool-call blocks. A terminal `done` record supplies usage counts and the finish reason. HTTP errors, unreachable endpoints, malformed NDJSON, and empty responses become structured `LlmError` failures. Image blocks are resolved through the mounted attachment service and sent as base64; offloaded images become placeholder text.

<a id="model-experience"></a>
## Model Experience

### Ollama request and response projection

#### What the model sees

The model receives the assembled system prompt, history messages, and tool definitions in Ollama chat format. Tool calls arrive as Ollama `tool_calls` with parsed argument objects; tool results return as `tool` messages carrying the originating tool name. Image handles appear as text beside base64 image data. Reasoning arrives as Ollama `thinking` deltas and is recorded as reasoning content.

#### Token effect

Every request replays the full Harness history in Ollama message format; `options.num_ctx` is set to the resolved context window, and `options.num_predict` caps output when the caller sets `maxTokens`. Usage comes from Ollama's `prompt_eval_count` and `eval_count`.

#### KV Cache effect

Requests are stateless HTTP calls; no adapter-side cache state is kept. Ollama may reuse its own prompt cache when the request prefix is unchanged; compaction, pruning, and spill replace earlier history and end provider-side reuse from that point.

## Known Limitations and Deferred Work

- **Native Ollama API only.** The adapter speaks `/api/chat`, `/api/tags`, and `/api/show`; it does not talk to OpenAI-compatible servers such as LM Studio, llama.cpp, or vLLM.
- **No streaming tool-argument deltas.** Ollama returns complete tool calls in a single chunk; the adapter emits one `tool-call-delta` per call.
- **Context length defaults when metadata is absent.** Models whose `/api/show` lacks a `context_length` field use the configured fallback, which may differ from the model's trained window.

<a id="dev-note"></a>
### Dev Note

None.
