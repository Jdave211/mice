---
description: "Mice LLM 服务的原生本地 Ollama 适配器：动态发现已安装模型、本地聊天/工具/图像流式调用、无需凭据，以及选择文件辅助函数。"
kind: "package-reference"
---

# @mice-ai/mice-llm-ollama

[English](README.md) | 中文

## 概述

使用 `mice-llm-ollama` 可通过原生 HTTP API 把模型请求路由到本地运行的 Ollama 进程。它注册一个 provider 路由（默认 `local`），在缺少可执行文件时自动安装 Ollama，在需要时自动启动回环 Ollama 服务器，从 `/api/tags` 动态发现已安装模型，从 `/api/show` 解析每个模型的上下文长度与视觉能力，并通过 `/api/chat` 流式处理文本、推理、工具调用与图像。不发送 API key，也不涉及云路由。它还导出 `local-models` 命令使用的本地客户端与选择文件辅助函数。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

在已提供 `ctx.llm`（读取图像时可选提供 `ctx.attachments`）的组合中挂载该插件。Mice 不要求预先安装 Ollama：当可执行文件缺失且启用了自动安装时，macOS 上优先通过 Homebrew 安装，否则在 macOS/Linux 上运行官方安装脚本，在 Windows 上使用 winget 或官方安装程序。对于未响应的回环 HTTP 端点，客户端会在后台启动 `ollama serve` 并自动等待其就绪；无需打开 Ollama 应用或单独运行服务器。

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

| 字段 | 默认值 | 含义 |
|---|---|---|
| `provider` | `local` | provider 路由键；必须非空且在适配器中唯一 |
| `baseURL` | `$MICE_OLLAMA_URL`，其次 `$MICE_LOCAL_BASE_URL`，最后 `http://127.0.0.1:11434` | 本地 Ollama 根地址（不含 `/api`）；容忍末尾 `/v1` |
| `contextWindow` | `32768` | `/api/show` 未报告 `*.context_length` 时的后备窗口 |
| `maxTokens` | `4096` | 每次请求的输出上限与模型元数据默认值 |
| `think` | 省略 | 作为 `think` 传给 `/api/chat`；省略时沿用 Ollama 自身默认值 |
| `maxToolCallsPerStep` | `1` | 单次助手响应中最多执行的工具调用数 |
| `autoStart` | `true` | 请求无法连接时自动启动本地回环 Ollama 服务器；`MICE_OLLAMA_AUTOSTART=0` 禁用 |
| `autoInstall` | `true` | 缺少可执行文件时自动安装 Ollama；`MICE_OLLAMA_AUTOINSTALL=0` 禁用 |
| `keepAlive` | `15m` | 随 `/api/chat` 发送的 Ollama `keep_alive`，让本地模型在回合之间保持加载 |
| `retryPolicy` | 省略 | 提供方拥有的模型请求重试策略（省略时使用普通模式与五次重试）；本地 profile 配置一次纠正性重试 |

派生模型画像按主机内存与模型规模限制有效上下文窗口：16 GB 主机对不超过 10B 的模型使用 32,768 token（更大模型为 16,384），12 GB 主机对不超过 5B 的模型使用 32,768（更大模型为 16,384），8 GB 主机对不超过 10B 的模型使用 16,384（更大模型为 8,192），更大主机最高扩展到 65,536，微型模型上限为 16,384；配置的 `contextWindow` 是后备值，受 `/api/show` 元数据与该内存预算共同约束。自动启动会在 `PATH` 与常见安装位置查找 `ollama`，也可用 `MICE_OLLAMA_BIN` 指定。可执行文件仍缺失时，自动安装会在 macOS 上优先使用 Homebrew，在 macOS/Linux 上使用官方安装脚本，在 Windows 上使用 winget 或官方安装程序；`MICE_OLLAMA_INSTALL_TIMEOUT_MS` 限制安装等待时间（默认 `600000`）。`MICE_OLLAMA_START_TIMEOUT_MS` 限制启动等待时间（默认 `30000`）。

Ollama 服务针对模型生成的格式错误或截断工具调用参数返回的拒绝（`llama-server returned invalid tool call arguments...`）会映射为 `INVALID_TOOL_ARGUMENTS`，让共享重试策略附带纠正指引重试，而不是当作普通服务端错误。包根与 `@mice-ai/mice-llm-ollama/client` 导出 `OllamaClient` 与选择/服务器辅助函数：`listTags`、`show`、`pull`、`deleteModel`、`request`、`ensureServer`、`pickInstalledModel`、`readLocalModelSelection`、`writeLocalModelSelection`、`ensureOllamaServer`、`installOllama`、`ollamaInstallCommand`、`isLoopbackOllamaBaseURL`、`isOllamaAutoInstallEnabled`、`resolveOllamaBinary` 与 `ollamaServeEnvironment`。

包根还导出 Hugging Face GGUF 辅助函数：`parseHuggingFaceSource` 接受模型页面 URL、`/tree/<revision>[/<folder>]` 仓库或目录链接、直接 `/blob/` 与 `/resolve/` `.gguf` 链接、`hf.co/owner/repo[:quant]` 以及裸 `owner/repo[:quant]`；`diagnoseHuggingFaceSource` 用可操作的消息分类被拒绝的输入（非 Hugging Face 链接、dataset/space/profile/listing 链接、格式错误的 tree/file 路径）；`resolveHuggingFaceModel` 读取 Hugging Face 模型元数据与仓库树（在下载前以 `HF_UNSUPPORTED_MODEL` 拒绝 diffusers/ComfyUI 或 text-to-image/图像、视频、音频生成仓库，过滤 `/tree/` 目录链接、分组拆分 GGUF 分片、选择时忽略 `mmproj` 投影器但报告仅含投影器的仓库、非 GGUF/投影器/目录外直接链接、HTTP 429 速率限制、使用 `HF_TOKEN`/`HUGGING_FACE_HUB_TOKEN` 的门控仓库以及通过 `HF_ENDPOINT` 指定的备用主机）；`planHuggingFaceModel` 选择量化（显式 tag/文件名或适配的默认值，优先 `Q4_K_M`）、每个可用量化 tag 只报告一次，并运行 `precheckHuggingFaceModel` 检查 RAM 适配、可用磁盘与粗略的活动权重速度估算；`installHuggingFaceModel`/`installHuggingFacePlan` 通过 Ollama 拉取确定性的 `hf.co/<repo>:<quant>` tag，验证 `/api/tags`，拒绝不完整/重复/不匹配的拆分 GGUF 分片，在移除该次拉取未引用的未完成 blob 后将磁盘满拉取映射为 `HF_DISK_FULL`，把 Ollama 401/403 拉取映射为 `HF_PULL_ACCESS_DENIED` 且附上门控仓库凭据指引，并把 Ollama 的 `http: no Location header in response` 拉取失败映射为 `HF_PULL_NO_LOCATION`，附上升级或重试说明。`cleanupOrphanedOllamaBlobs` 移除未引用的 Ollama blob 与 partial 文件，可选按单次拉取的 digest 或时间阈值限定范围。`probeHuggingFaceHardware` 与 `formatHuggingFacePlan` 提供主机事实与可直接用于终端的文本行。

<a id="understand-the-implementation"></a>
## 理解实现

`OllamaAdapter` 继承 Harness 的 `LlmAdapter`。`OllamaClient.request` 先请求端点；当回环 HTTP URL 连接失败时，调用 `ensureOllamaServer` 探测 `/api/tags`，在可执行文件缺失且启用自动安装时安装 Ollama，必要时以匹配的 `OLLAMA_HOST` 和 `OLLAMA_GO_TEMPLATE=0` 分离启动 `ollama serve`，轮询直到就绪，然后重试请求一次。插件的 `agent/created` 钩子也会在本地 provider 选择为空时选中首个已安装的生成模型。`listModels` 每次查询时调用 `GET /api/tags`，因此已安装模型无需修改配置即可出现。`resolveModel` 调用 `POST /api/show`（在适配器生命周期内按模型缓存）获取模型的 `*.context_length` 与 `capabilities`（视觉能力决定是否支持图像输入）；缺失模型映射为 `UNKNOWN_MODEL`。每个适配器通过 FIFO 队列串行化 `/api/chat` 调用，使并行 agent 不会同时占用本地 Ollama 服务器；排队中的请求等待时可被取消，活动流结束或被中止时会释放队列。`stream` 发送一次 `/api/chat` 请求并流式读取 NDJSON：把 Harness 的 system、developer、user、assistant 与 tool 消息转换为 Ollama 聊天消息（合并开头位于最前的 system 与 developer 文本为一条 system 消息，并把后续提示更新表示为 user 角色的 `<system-reminder>` 消息，因为 Qwen3.5 等本地聊天模板拒绝位于开头的 system 消息之后的 system 消息；图像句柄与已卸载图像占位符保留在对应的 user 或 tool 消息内容中，而不是创建历史中部的 system 消息），把工具定义转换为 function 工具，将 `options.num_ctx` 设为解析出的上下文窗口，并把流式 `content`、`thinking` 与 `tool_calls` 映射为 Harness 文本、推理与工具调用块。终止记录 `done` 提供用量计数与结束原因。HTTP 错误、端点不可达、非法 NDJSON 与空响应都会变成结构化的 `LlmError` 失败。图像块通过挂载的附件服务解析并以 base64 发送；已卸载图像变成占位文本。

<a id="model-experience"></a>
## 模型体验

### Ollama 请求与响应投影

#### 模型看到什么

模型以 Ollama 聊天格式接收组装好的系统提示、历史消息与工具定义。工具调用以带已解析参数对象的 Ollama `tool_calls` 到达；工具结果作为携带原始工具名的 `tool` 消息返回。图像句柄以文本形式出现在其 user 或 tool 消息的 base64 图像数据旁。推理以 Ollama `thinking` 增量到达，并记录为推理内容。适配器把开头位于最前的 system 与 developer 文本合并为一条 system 消息，并把后续提示更新表示为 user 角色的 `<system-reminder>` 消息，因为 Qwen3.5 等本地聊天模板拒绝位于开头的 system 消息之后的 system 消息；图像句柄与已卸载图像占位符保留在对应的 user 或 tool 消息内容中，而不是创建历史中部的 system 消息。

#### Token 影响

每次请求以 Ollama 消息格式重放完整 Harness 历史；`options.num_ctx` 设为解析出的上下文窗口，当调用方设置 `maxTokens` 时 `options.num_predict` 限制输出。用量来自 Ollama 的 `prompt_eval_count` 与 `eval_count`。

#### KV Cache 影响

请求是无状态 HTTP 调用；适配器不保留缓存状态。请求前缀不变时 Ollama 可能复用自身 prompt 缓存；压缩、裁剪与 spill 会替换较早历史，并从该位置起终止提供方侧复用。

## 已知限制与延期工作
<a id="known-limitations-and-deferred-work"></a>

- **仅限原生 Ollama API。** 适配器使用 `/api/chat`、`/api/tags` 与 `/api/show`；不支持 LM Studio、llama.cpp 或 vLLM 等 OpenAI 兼容服务器。
- **没有流式工具参数增量。** Ollama 在单个块中返回完整工具调用；适配器为每次调用发出一个 `tool-call-delta`。
- **缺少元数据时使用默认上下文长度。** `/api/show` 缺少 `context_length` 的模型使用配置的后备值，可能与模型训练窗口不同。
- **Hugging Face 拉取需要 Ollama 支持与兼容的 GGUF。** `installHuggingFaceModel` 把下载交给 Ollama 的 `hf.co/...` 拉取，因此较旧的 Ollama 构建或不支持的架构会在拉取时失败。预检速度与 RAM 数字是粗略启发式估算；门控/私有仓库需要在 Hugging Face 上提供 token 并接受许可。
- **自动安装与启动仅覆盖本地 HTTP 回环端点。** 如果自动安装或服务器启动失败、端点位于远程或 URL 使用 HTTPS，Mice 会报告失败并期望你自行管理服务器（设置 `MICE_OLLAMA_BIN`、手动安装 Ollama，或设置 `MICE_OLLAMA_AUTOINSTALL=0` / `MICE_OLLAMA_AUTOSTART=0` 关闭自动化）。

<a id="dev-note"></a>
### 开发备注

无。
