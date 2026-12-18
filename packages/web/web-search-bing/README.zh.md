---
description: "ctx.web 的无需密钥 Bing HTML 搜索提供方：为本地小模型 profile 提供零配置的默认搜索端点。"
kind: "package-reference"
---

# @deepseek-ai/dsh-web-search-bing

[English](README.md) | 中文

## 概述

使用 `dsh-web-search-bing` 时，harness 通过 Bing 的公开 HTML 结果页搜索网页，不需要 API key 或账号。它在 `ctx.web` 中注册 `bing` 搜索提供方；当未配置 SearXNG URL 时，它是随附 `local`、`local-tui` 与 `local-web` profile 的默认搜索路径。一次 HTTP、传输或超时失败会变成结构化的 `WebError`；有效页面会产出可引用的来源链接与摘要。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

本地 profile 会自动挂载该提供方。要在其他组合中使用，请把它放在 `dsh-web` 与 `dsh-tool-web` 旁边，并将 `bing` 选为搜索提供方。

```yaml
- name: '@deepseek-ai/dsh-web'
  config:
    fetchProvider: http
    searchProvider: bing
- name: '@deepseek-ai/dsh-web-fetch-http'
- name: '@deepseek-ai/dsh-web-search-bing'
  config:
    timeoutMs: 15000
- name: '@deepseek-ai/dsh-tool-web'
```

| 字段 | 默认值 | 含义 |
|---|---|---|
| `endpoint` | `$DSH_BING_URL` 或 `https://www.bing.com/search` | HTML 搜索端点 URL；必须使用 http 或 https |
| `timeoutMs` | `15000` | 每次搜索的正整数超时毫秒数 |
| `market` | 省略 | 可选的 Bing 市场参数，例如 `en-US` |

在本地 profile 上设置 `DSH_SEARXNG_URL` 会从该提供方切换到自托管 SearXNG 提供方。无效端点或非正超时会在加载时拒绝插件。

<a id="understand-the-implementation"></a>
## 理解实现

`apply` 解析端点与超时，构造一个 `BingSearchProvider`，并通过 `ctx.web.registerSearchProvider()` 以 `bing` id 注册。提供方的 `available()` 只检查已校验的配置，不发起网络调用。每次搜索发送带浏览器式 `User-Agent` 与 `Accept-Language` 的 GET，把调用方 signal 与每次搜索超时合并，并解析带 `b_algo` 类的 `<li>` 块。结果标题提供标题与链接；Bing 重定向链接解开 base64url 的 `u=a1...` 目标，直接 HTTP(S) 链接直接通过，重复 URL 被跳过，首段提供摘要。web seam 强制 `maxResults` 并设置 `truncated`，因此提供方始终返回 `truncated: false`。

<a id="model-experience"></a>
## 模型体验

### Bing 搜索结果

#### 模型看到什么

该提供方不添加提示词或 schema。[`dsh-tool-web`](../tool-web/README.zh.md) 把返回的来源渲染为 `web_search` 结果；提供方失败会变成 `WebError`，以结构化错误工具结果呈现。提供方描述只出现在提供方选择界面，不进入模型请求。

#### Token 影响

零提示词 token。一次搜索只在 `dsh-tool-web` 配置的来源与摘要上限内增加格式化搜索结果。

#### KV Cache 影响

独立于模型请求前缀；搜索结果在先前请求之后追加到会话历史，不会使更早的前缀复用失效。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制与延期工作

- **依赖 HTML 结果页。** Bing 可能不打招呼地改变页面结构或返回机器人/质询页面；此时提供方会返回空来源或结构化错误。需要稳定时可将 `endpoint` 指向兼容镜像或切换到 SearXNG。
- **没有可用性探测。** `available()` 只检查配置，网络失败在调用时暴露，而不是隐藏工具。
- **每次请求单个查询。** 提供方对每次 `search()` 调用执行一个查询；多查询批处理与去重由 `dsh-tool-web` 负责。

<a id="dev-note"></a>
### 开发备注

无。
