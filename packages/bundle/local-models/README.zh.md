---
description: "面向 mice 的本地 Ollama 模型管理应用与 profile 组合包：无需离开设备即可列出、下载、选择与删除本地模型。"
kind: "package-bundle"
---

# `@mice-ai/mice-local-models`

[English](README.md) | 中文

## 概述

使用 `mice models`（也可用 `mice local-models`）可在不离开设备的情况下管理本地 Ollama 模型。该独立 profile 可列出已安装模型、下载缺失模型、显示上下文与工具支持、按当前内存/磁盘生成按适配分组的推荐卡片、运行带基线对比与 trace-linked span 的本地评测、切换 `local`、`local-tui` 与 `local-web` profile 使用的模型，以及删除模型。选择结果保存在 `$MICE_HOME/local-model.json`；这些 profile 在启动时读取该文件，而 `MICE_MODEL`（旧版 `MICE_MODEL`）仍可为单次运行覆盖它。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

当 Ollama 缺失时 Mice 会自动安装，当 `mice` 发现本地回环 Ollama 服务器未运行时也会自动启动服务器。无需先打开 Ollama，可直接使用以下命令：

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

`MICE_OLLAMA_URL`（后备：`MICE_LOCAL_BASE_URL`，其次 `http://127.0.0.1:11434`）把应用指向本地 Ollama 进程。当该回环端点不可达时，`OllamaClient` 会在缺少可执行文件时安装 Ollama（`MICE_OLLAMA_AUTOINSTALL=0` 禁用安装；`MICE_OLLAMA_INSTALL_TIMEOUT_MS` 限制安装时间），并在后台启动 `ollama serve`（`MICE_OLLAMA_BIN` 指定可执行文件；`MICE_OLLAMA_AUTOSTART=0` 禁用启动；`MICE_OLLAMA_START_TIMEOUT_MS` 限制等待时间）。`pull` 通过本地 API 以流式进度下载模型；`use` 在缺失时下载并原子写入选择文件。`hf <source>` 与传给 `use`/`pull` 的 Hugging Face URL 会通过 Hugging Face API 解析仓库的 GGUF 文件（门控仓库使用 `HF_TOKEN`/`HUGGING_FACE_HUB_TOKEN`；支持 `HF_ENDPOINT` 覆盖），预检下载大小、RAM 适配、可用磁盘与粗略的活动权重速度估算，除非传入 `--force` 否则拒绝 RAM/磁盘不足，通过 Ollama 拉取选定的 `hf.co/<repo>:<quant>` tag，并验证其出现在 `/api/tags` 中后再选择。没有选择文件时，命令与 profile 会自动使用首个已安装的生成模型。`local`、`local-tui` 与 `local-web` profile 读取同一个选择文件；`MICE_MODEL` 对单次运行优先。

<a id="understand-the-implementation"></a>
## 理解实现

bundle（组合包）补丁插入一个 `@mice-ai/mice-local-models` 应用配置项，在启动时解析其端点与 `selectionFile`（`miceHomePath('local-model.json')`）。插件注入 `cmdlineArgs`，并使用带 commander 的 `parseCmdline` 提供帮助与参数错误。每个动作都通过 `@mice-ai/mice-llm-ollama` 的 `OllamaClient` 调用本地 Ollama API：`listTags`、流式 `pull` 与 `deleteModel`。Hugging Face 解析、量化选择、RAM/磁盘/速度预检与拉取验证位于 `@mice-ai/mice-llm-ollama/huggingface`；CLI 打印计划、流式显示进度，并把实际模型获取交给 Ollama 原生的 `hf.co/...` 拉取支持。选择通过 `readLocalModelSelection` 与 `writeLocalModelSelection` 读写，后者先写临时文件再重命名到目标位置。`eval` 会强制 `think: false` 并使用小输出上限完成快速本地探测，把 trace-linked 记录写入 `evals.jsonl`、逐测试 span 写入 `traces/<traceId>.jsonl`，与同模型/套件的最新基线对比，并执行通过率/延迟/token 阈值门禁。

<a id="model-experience"></a>
## 模型体验

无，因为该应用只管理本地模型文件与选择；`local`、`local-tui` 与 `local-web` profile 在启动时应用所选模型。

#### KV Cache 影响

无；该命令只更改下一次运行的默认模型选择，不更改活动模型请求。

## 已知限制与延期工作
<a id="known-limitations-and-deferred-work"></a>

- **自动安装与启动适用于回环端点。** Mice 会在缺少 Ollama 时安装它，并为回环端点启动 `ollama serve`；远程 URL 或安装失败时需要手动管理服务器（可用 `MICE_OLLAMA_BIN` 指定路径）。
- **选择状态属于当前 Harness home。** 使用不同 `$MICE_HOME` 的运行会读取不同的选择文件。
- **删除所选模型会清空选择。** profile 随后自动选择已安装的生成模型；没有已安装模型时，本地 profile 的默认回退是 `qwen3.5:9b`。
- **评测基线来自本地历史。** 门禁对比使用 `evals.jsonl` 中同模型同套件的先前记录；如需重置基线，删除或归档该文件。

<a id="dev-note"></a>
### 开发备注

无。
