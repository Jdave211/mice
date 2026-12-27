---
description: "面向 mice 的小模型 Web preset 组合包：在 mice-web-app 与 mice-local 之上声明精简串行工具集的 local agent preset，并将其设为默认。"
kind: "package-bundle"
---

# `@mice-ai/mice-local-web`

[English](README.md) | 中文

## 概述

使用 `local-web` profile 可在浏览器 harness 中运行小模型。该组合包叠在 `mice-web-app` 与 `mice-local` 之上，插入一个 `local` agent preset，包含精简 persona（角色提示）、精简串行工作区工具、小窗口压缩、待办提醒以及有界的 `web_search`/`web_fetch`，并将其选为默认 preset。宿主模型路由使用来自 `@mice-ai/mice-local` 的原生 Ollama 适配器与选择文件；`mice local-models use <model>` 可切换模型。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

使用本地 profile 模板启动浏览器界面：

```sh
mice --profile local-web
```

`local-web` profile 模板依次叠放 `mice-base`、`mice-web-app`、`mice-local` 与 `mice-local-web`。`local` preset 会出现在 preset 选择器中，并作为新会话默认值。继承的 local 层会在缺少 Ollama 时自动安装（`MICE_OLLAMA_AUTOINSTALL=0` 禁用），并自动启动回环服务器（`MICE_OLLAMA_AUTOSTART=0` 禁用启动）。用 `MICE_OLLAMA_URL` 配置本地 Ollama 端点，用 `mice local-models use <model>` 配置持久模型，用 `MICE_LOCAL_MODEL` 覆盖单次运行模型，用 `MICE_LOCAL_CONTEXT_WINDOW` 设置后备上下文窗口，并用 `MICE_SEARXNG_URL` 配置搜索。

<a id="understand-the-implementation"></a>
## 理解实现

补丁把 `agent-preset-registry` 的 `default` 设为 `local`，并插入一个 `@mice-ai/mice-agent-preset` 配置项，其 `plugins` 声明精简 persona、按平台启用的 `bash`/`pwsh`（禁用后台提升）、由宿主策略提供先读后写且 `applyPatch: false` 的 `tool-fs`、有界的 `tool-fs-search`、包含在 85% 压力时才压缩（512 token 余量、1,024 token 保留尾部、512 token 摘要）与 8,000 字符工具结果裁剪的 `compaction` 组、带提醒的 `tool-todo`，以及同时启用搜索与抓取的 `tool-web`。来自 `mice-base` 与 `mice-local` 的宿主配置项提供这些工具所需的共享服务、`local` 模型路由、SearXNG 提供方与默认模型选择。

<a id="model-experience"></a>
## 模型体验

### 本地 preset 组合

#### 模型看到什么

模型看到精简的本地 persona，以及 `bash` 或 `pwsh`、`read`、`read_image`、`write`、`edit`、`glob`、`grep`、`todo_write`、`web_search` 与 `web_fetch` 的 schema 与引导文本。各工具包自己拥有其 schema 与引导；该 preset 不声明额外提示段。

#### Token 影响

该 preset 用精简串行工具集替换标准编程工具清单，并采用 85% 压力压缩、1,024 token 保留尾部、有界读取与搜索，以及保留前 5,000 与后 1,500 字符的 8,000 字符工具结果裁剪器。persona 要求新文本文件通过 `write` 创建，禁止用 bash `mkdir`/`rm` 操作 `.txt` 文件，并把长文档拆成较短的初始文件再通过 `edit` 追加章节。`web_search` 每次调用最多返回五个来源，schema 最多两个查询；工具结果裁剪器与 spill 策略约束观察结果。

#### KV Cache 影响

在线 Agent 会保留其选定的 preset 版本与固定工具 schema。压缩、裁剪与 spill 会替换较早历史，并从被替换位置起使前缀复用失效；更改默认 preset 只影响新会话。

## 已知限制与延期工作
<a id="known-limitations-and-deferred-work"></a>

- **单次调用约束仅靠提示词。** 该 preset 的 persona 要求每次响应最多调用一个工具，并允许不调用工具直接回答，但不会拒绝包含多个工具调用的响应。
- **需要浏览器应用构建产物。** `local-web` profile 组合完整 Web 客户端；只有构建出 Web 资源与客户端 bundle 后才能启动。
- **宿主层服务配置项保持挂载。** 本地 profile 禁用面向模型的工具与提示生成器，而不是禁用浏览器应用共享宿主层可能需要的全部后台服务。

<a id="dev-note"></a>
### 开发备注

无。
