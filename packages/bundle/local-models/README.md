---
description: "Local Ollama model management app and profile bundle for mice: list, pull, select, and delete locally served models without leaving the device."
kind: "package-bundle"
---

# `@mice-ai/mice-local-models`

English | [中文](README.zh.md)

## Summary

Use `mice models` (also `mice local-models`) to manage local Ollama models without leaving the device. The standalone profile lists installed models, downloads missing ones, shows context and tool support, renders fit-grouped recommendation cards for current RAM/disk, runs local conformance evals with baseline comparison and trace-linked spans, switches the model for the `local`, `local-tui`, and `local-web` profiles, and deletes models. Selection lives in `$MICE_HOME/local-model.json`; those profiles read it at startup, while `MICE_MODEL` (legacy `MICE_MODEL`) still overrides it for one invocation.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Mice installs Ollama automatically when missing and starts the local server automatically when a loopback `mice` request finds it stopped. Use the commands without opening Ollama first:

```sh
mice models list              # installed models; * marks the selected one
mice models use qwen3.5:9b    # download if missing, then select as default
mice models pull llama3.2:3b  # download only
mice models cleanup  # remove orphaned Ollama blobs left by failed pulls
mice models hf hf.co/bartowski/Llama-3.2-1B-Instruct-GGUF  # precheck, download from Hugging Face, switch
mice models hf https://huggingface.co/bartowski/Llama-3.2-1B-Instruct-GGUF:Q8_0  # choose a quant
mice models current           # print the selected or auto-discovered installed model
mice models info qwen3.5:9b   # size, context, capabilities, and tool support
mice models profile qwen3.5:9b   # derived tier/category/context/tool policy
mice models eval --model qwen3.5:9b --suite all  # core + agent + 100 usecase evals
mice models eval --model qwen3.5:9b --suite usecases  # 100 strict chat/conversation/tools/agent-loop/JSON/memory/instructions/reasoning/code/web cases
mice models eval --model qwen3.5:9b --suite usecases --min-pass-rate 0.95  # allow known model limitations explicitly
mice models eval --suite agent --min-pass-rate 1 --max-latency-regression 50  # gate against the prior baseline
mice models guide             # fit-grouped model cards for this machine
mice models recommend --task coding   # fit-grouped cards with install commands for a task
mice models delete llama3.2:3b
```

`MICE_OLLAMA_URL` (fallback: `MICE_LOCAL_BASE_URL`, then `http://127.0.0.1:11434`) points the app at the local Ollama process. When that loopback endpoint is unreachable, `OllamaClient` installs Ollama if the executable is missing (`MICE_OLLAMA_AUTOINSTALL=0` disables installation; `MICE_OLLAMA_INSTALL_TIMEOUT_MS` bounds it) and launches `ollama serve` in the background (`MICE_OLLAMA_BIN` overrides the binary; `MICE_OLLAMA_AUTOSTART=0` disables startup; `MICE_OLLAMA_START_TIMEOUT_MS` bounds the wait). `pull` downloads a model through the local API with streamed progress; `use` downloads when missing and atomically writes the selection file. `hf <source>` and Hugging Face URLs passed to `use`/`pull` resolve the repo's GGUF files through the Hugging Face API (`HF_TOKEN`/`HUGGING_FACE_HUB_TOKEN` for gated repos; `HF_ENDPOINT` override), precheck download size, RAM fit, free disk, and a rough active-weight speed estimate, refuse RAM/disk failures unless `--force`, pull the selected `hf.co/<repo>:<quant>` tag through Ollama, and verify it appears in `/api/tags` before selecting. When no selection exists, commands and profiles use the first installed generation model automatically. The `local`, `local-tui`, and `local-web` profiles read the same selection file; `MICE_MODEL` takes precedence for a single run.

<a id="understand-the-implementation"></a>
## Understand the implementation

The bundle patch inserts one `@mice-ai/mice-local-models` app row with its endpoint and `selectionFile` (`miceHomePath('local-model.json')`) resolved at boot. The plugin injects `cmdlineArgs` and uses `parseCmdline` with commander for help and argument errors. Every action calls the local Ollama API through `@mice-ai/mice-llm-ollama`'s `OllamaClient`: `listTags`, streaming `pull`, and `deleteModel`. Hugging Face resolution, quant selection, RAM/disk/speed prechecks, and pull verification live in `@mice-ai/mice-llm-ollama/huggingface`; the CLI prints the plan, streams progress, and delegates the actual model fetch to Ollama's native `hf.co/...` pull support. Selection goes through `readLocalModelSelection` and `writeLocalModelSelection`, which writes a temporary file and renames it into place. `eval` forces `think: false` and small output caps for fast local probes, writes trace-linked records to `evals.jsonl`, per-test spans to `traces/<traceId>.jsonl`, compares against the latest prior baseline for the same model/suite, and enforces pass-rate/latency/token thresholds.

<a id="model-experience"></a>
## Model Experience

None, as the app only manages local model files and selection; the `local`, `local-tui`, and `local-web` profiles apply the selected model when they start.

#### KV Cache effect

None; the command changes the next run's default model selection, not an active model request.

## Known Limitations and Deferred Work
<a id="known-limitations-and-deferred-work"></a>

- **Automatic install and start cover loopback endpoints.** Mice installs Ollama when missing and starts `ollama serve` for loopback endpoints; remote URLs and failed installs require a server you manage (`MICE_OLLAMA_BIN` can point to the executable).
- **Selection is local to the Harness home.** Runs with a different `$MICE_HOME` read a different selection file.
- **Deleting the selected model clears selection.** The profiles then auto-select an installed generation model; with no installed models, the local-profile default fallback is `qwen3.5:9b`.
- **Eval baselines are local history.** Gate comparisons use previous `evals.jsonl` records for the same model and suite; delete or archive that file to reset the baseline.

<a id="dev-note"></a>
### Dev Note

None.
