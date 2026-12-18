---
description: "面向 dsh 的本地 Ollama 模型管理应用与 profile 组合包：无需离开设备即可列出、下载、选择与删除本地模型。"
kind: "package-bundle"
---

# `@deepseek-ai/dsh-local-models`

[English](README.md) | 中文

## 概述

使用 `mice models`（也可用 `mice local-models`） 可在不离开设备的情况下管理本地 Ollama 服务器上的模型。该独立 profile 可列出已安装模型及其能力、从 Ollama 下载缺失模型、显示单模型上下文与工具支持、打印任务与尺寸指引、运行带基线对比、回归阈值与 trace-linked span 的本地评测、切换 `local`、`local-tui` 与 `local-web` profile 使用的模型，以及删除模型。选择结果保存在 `$DSH_HOME/local-model.json`；模型 profile 在启动时读取该文件，而 `MICE_MODEL` 仍可为单次运行覆盖它。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

在本地启动 Ollama，然后使用以下命令：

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

`MICE_OLLAMA_URL`（后备：`MICE_LOCAL_BASE_URL`，其次 `http://127.0.0.1:11434`）把应用指向本地 Ollama 进程。`use` 在模型未安装时通过流式 Ollama `pull` 进度下载模型，然后原子写入选择文件。`local`、`local-tui` 与 `local-web` profile 读取同一个选择文件；`MICE_MODEL` 对单次运行优先。

<a id="understand-the-implementation"></a>
## 理解实现

bundle（组合包）补丁插入一个 `@deepseek-ai/dsh-local-models` 应用配置项，在启动时解析其端点与 `selectionFile`（`dshHomePath('local-model.json')`）。插件注入 `cmdlineArgs`，并使用带 commander 的 `parseCmdline` 提供帮助与参数错误。每个动作都通过 `@deepseek-ai/dsh-llm-ollama` 的 `OllamaClient` 调用本地 Ollama API：`listTags`、流式 `pull` 与 `deleteModel`。选择通过 `readLocalModelSelection` 与 `writeLocalModelSelection` 读写，后者先写临时文件再重命名到目标位置。`eval` 会强制 `think: false` 并使用小输出上限完成快速本地探测，把 trace-linked 记录写入 `evals.jsonl`、逐测试 span 写入 `traces/<traceId>.jsonl`，与同模型/套件的最新基线对比，并执行通过率/延迟/token 阈值门禁。

<a id="model-experience"></a>
## 模型体验

无，因为该应用只管理本地模型文件与选择；`local`、`local-tui` 与 `local-web` profile 在启动时应用所选模型。

#### KV Cache 影响

无；该命令只更改下一次运行的默认模型选择，不更改活动模型请求。

## 已知限制与延期工作
<a id="known-limitations-and-deferred-work"></a>

- **需要运行中的本地 Ollama 服务器。** 应用不会启动 Ollama；请先运行 `ollama serve`。
- **选择状态属于当前 Harness home。** 使用不同 `$MICE_HOME` 的运行会读取不同的选择文件。
- **删除所选模型会清空选择。** profile 随后回退到 `MICE_MODEL` 或 `qwen3.5:9b`。
- **评测基线来自本地历史。** 门禁对比使用 `evals.jsonl` 中同模型同套件的先前记录；如需重置基线，删除或归档该文件。

<a id="dev-note"></a>
### 开发备注

无。
