---
description: "ctx.web 的自托管 SearXNG 搜索提供方：为小型本地模型接入无需密钥的本地 JSON 搜索端点。"
kind: "package-reference"
---

# @deepseek-ai/dsh-web-search-searxng

[English](README.md) | 中文

## 概述

使用 `dsh-web-search-searxng` 时，harness 通过自托管 SearXNG 实例的 JSON API 搜索网页，不需要模型 API key。适合搜索必须留在用户自有硬件上的本地模型 profile。它在 `ctx.web` 中注册 `searxng` 搜索提供方；一次 HTTP、超时或 JSON 响应失败会变成结构化的 `WebError`，有效响应则产出按 URL 去重的可引用来源以及 SearXNG 的任何 answers。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

运行启用 JSON 格式的 SearXNG 实例，然后把该提供方与 `dsh-web`、`dsh-tool-web` 一起挂载（或直接使用随附的 `local`、`local-tui` 与 `local-web` profile）。通过 `baseURL` 或 `DSH_SEARXNG_URL` 配置端点。

```sh
# Enable `json` in SearXNG's search.formats setting, then:
export DSH_SEARXNG_URL=http://127.0.0.1:8080
dsh --profile local "search for recent releases of Node.js"
```

```yaml
- name: '@deepseek-ai/dsh-web'
  config:
    fetchProvider: http
    searchProvider: searxng
- name: '@deepseek-ai/dsh-web-fetch-http'
- name: '@deepseek-ai/dsh-web-search-searxng'
  config:
    baseURL: http://127.0.0.1:8080
    timeoutMs: 15000
    language: en
    safesearch: 0
- name: '@deepseek-ai/dsh-tool-web'
```

| 字段 | 默认值 | 含义 |
|---|---|---|
| `baseURL` | `$DSH_SEARXNG_URL` 或 `http://127.0.0.1:8080` | SearXNG 根地址，可包含路径前缀；会追加 `/search`。必须是 http 或 https |
| `timeoutMs` | `15000` | 每次搜索的正整数超时毫秒数 |
| `language` | 省略 | 可选的 SearXNG 语言过滤，例如 `en` 或 `en-US` |
| `safesearch` | 省略 | 可选的 SearXNG 安全搜索级别：`0` 关闭、`1` 适中、`2` 严格 |

生成的配置目录记录所有接受的字段。无效的 base URL 或非正超时会在加载时拒绝插件。

<a id="understand-the-implementation"></a>
## 理解实现

`apply` 解析配置的 base URL 与超时，构造一个 `SearxngSearchProvider`，并通过 `ctx.web.registerSearchProvider()` 以 `searxng` id 注册，同时提供中英文选择器描述。提供方的 `available()` 只检查已校验的本地配置，不发起网络调用；省略 `ready()`，因此对任何模型路由始终为 true。

每次搜索构造 `${baseURL}/search`，带 `q`、`format=json` 以及可选的 `language` 与 `safesearch` 参数，发送带明确 `User-Agent` 的普通 GET，并把调用方 signal 与每次搜索的超时合并。结果把每项的 `url`、裁剪后的 `title`、裁剪后的 `content`（作为 `snippet`）以及可解析的 `publishedDate`（作为 `publishedAt`）映射出来，跳过重复 URL 与不可用项。非空 `answers` 字符串拼接为 `content`。服务强制 `maxResults` 并设置 `truncated`，所以提供方始终返回 `truncated: false`。

<a id="model-experience"></a>
## 模型体验

### SearXNG 搜索结果

#### 模型看到什么

该提供方不添加提示词或 schema。[`dsh-tool-web`](../tool-web/README.zh.md) 把返回的来源渲染为 `web_search` 结果；提供方失败会变成 `WebError`，以结构化错误工具结果呈现。提供方描述只出现在提供方选择界面，不进入模型请求。

#### Token 影响

零提示词 token。一次搜索只在 `dsh-tool-web` 配置的来源与摘要上限内增加格式化搜索结果。

#### KV Cache 影响

与模型请求前缀无关；搜索结果在前一次请求之后追加到对话历史，不会使更早的复用失效。

## 已知限制与延期工作
<a id="known-limitations-and-deferred-work"></a>

- **SearXNG 必须启用 JSON 输出。** 默认禁用了 `search.formats` 中 `json` 的 SearXNG 安装会返回非 JSON 响应，搜索以 `WEB_PROVIDER_ERROR` 失败。
- **没有可用性探针。** `available()` 只检查配置，因此不可达实例会在调用时而不是工具隐藏时暴露。
- **每次请求单个查询。** 提供方对每次 `search()` 调用执行一个查询；多查询批处理与去重属于 `dsh-tool-web`。

<a id="dev-note"></a>
### 开发备注

无。
