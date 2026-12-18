---
description: "Local Ollama model management app and profile bundle for dsh: list, pull, select, and delete locally served models without leaving the device."
kind: "package-bundle"
---

# `@deepseek-ai/dsh-local-models`

English | [中文](README.zh.md)

## Summary

Use `mice models` (also `mice local-models`) to manage models on the local Ollama server without leaving the device. The standalone profile lists installed models with capabilities, downloads missing ones from Ollama, shows per-model context and tool support, gives hardware-aware recommendations for the current RAM/disk, runs local conformance evals with baseline comparison, regression thresholds, and trace-linked spans, switches the model used by the `local`, `local-tui`, and `local-web` profiles, and deletes models. Selection is stored in `$MICE_HOME/local-model.json`; the model profiles read that file at startup, while `MICE_MODEL` (legacy `MICE_MODEL`) still overrides it for one invocation.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Start Ollama locally, then use the commands:

```sh
mice models list              # installed models; * marks the selected one
mice models use qwen3.5:9b    # download if missing, then select as default
mice models pull llama3.2:3b  # download only
mice models current           # print the selected model
mice models info qwen3.5:9b   # size, context, capabilities, and tool support
mice models profile qwen3.5:9b   # derived tier/category/context/tool policy
mice models eval --model qwen3.5:9b --suite all  # core + agent + 100 usecase evals
mice models eval --model qwen3.5:9b --suite usecases  # 100 strict chat/conversation/tools/agent-loop/JSON/memory/instructions/reasoning/code/web cases
mice models eval --model qwen3.5:9b --suite usecases --min-pass-rate 0.95  # allow known model limitations explicitly
mice models eval --suite agent --min-pass-rate 1 --max-latency-regression 50  # gate against the prior baseline
mice models guide             # hardware-aware model table for this machine
mice models recommend --task coding   # models that fit this RAM/disk for a task
mice models delete llama3.2:3b
```

`MICE_OLLAMA_URL` (fallback: `MICE_LOCAL_BASE_URL`, legacy `DSH_OLLAMA_URL`/`DSH_LOCAL_BASE_URL`, then `http://127.0.0.1:11434`) points the app at the local Ollama process. `use` downloads a model with streamed Ollama `pull` progress when it is not installed, then atomically writes the selection file. The `local`, `local-tui`, and `local-web` profiles read the same selection file; `MICE_MODEL` takes precedence for a single run.

<a id="understand-the-implementation"></a>
## Understand the implementation

The bundle patch inserts one `@deepseek-ai/dsh-local-models` app row with its endpoint and `selectionFile` (`dshHomePath('local-model.json')`) resolved at boot. The plugin injects `cmdlineArgs` and uses `parseCmdline` with commander for help and argument errors. Every action calls the local Ollama API through `@deepseek-ai/dsh-llm-ollama`'s `OllamaClient`: `listTags`, streaming `pull`, and `deleteModel`. Selection goes through `readLocalModelSelection` and `writeLocalModelSelection`, which writes a temporary file and renames it into place. `eval` forces `think: false` and small output caps for fast local probes, writes trace-linked records to `evals.jsonl`, per-test spans to `traces/<traceId>.jsonl`, compares against the latest prior baseline for the same model/suite, and enforces pass-rate/latency/token thresholds.

<a id="model-experience"></a>
## Model Experience

None, as the app only manages local model files and selection; the `local`, `local-tui`, and `local-web` profiles apply the selected model when they start.

#### KV Cache effect

None; the command changes the next run's default model selection, not an active model request.

## Known Limitations and Deferred Work
<a id="known-limitations-and-deferred-work"></a>

- **Requires a running local Ollama server.** The app never spawns Ollama; start `ollama serve` first.
- **Selection is local to the Harness home.** Runs with a different `$MICE_HOME` read a different selection file.
- **Deleting the selected model clears selection.** The profiles then fall back to `MICE_MODEL` or `qwen3.5:9b`.
- **Eval baselines are local history.** Gate comparisons use previous `evals.jsonl` records for the same model and suite; delete or archive that file to reset the baseline.

<a id="dev-note"></a>
### Dev Note

None.
