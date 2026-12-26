---
description: "ctx.web 的无头 Playwright 浏览器搜索提供方：无需 API key 即可渲染搜索结果小组件、摘要与片段。"
kind: "package-reference"
---

# @mice-ai/mice-web-search-playwright

[English](README.md) | 中文

## 概述

`mice-web-search-playwright` 在无头 Playwright Chromium 中渲染真实搜索引擎页面，并把清洗后的结果标题、片段、可见上下文、小组件与可引用链接返回给 `ctx.web`。它是 Mice 默认的网页搜索路径：先尝试 Google，遇到机器人校验时依次回退到 Brave、Yahoo、Startpage 与 Bing。Brave 是由 Chromium 渲染的搜索网站，不是必须安装的浏览器应用，其丰富结果包含实时比分、日期与赛程。被校验拦截的引擎在当前进程后续搜索中跳过。无需 API key 或账号。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

本地 Mice profile 会自动挂载该提供方。要在其他组合中使用，请把它放在 `mice-web` 与 `mice-tool-web` 旁边：

```yaml
- name: '@mice-ai/mice-web'
  config:
    fetchProvider: http
    searchProvider: playwright
- name: '@mice-ai/mice-web-fetch-http'
- name: '@mice-ai/mice-web-search-playwright'
  config:
    engine: google
    timeoutMs: 20000
    settleMs: 1000
- name: '@mice-ai/mice-tool-web'
```

| 字段 | 默认值 | 含义 |
|---|---|---|
| `engine` | `google` | 首先渲染的搜索引擎：`google`、`brave`、`yahoo`、`startpage` 或 `bing` |
| `timeoutMs` | `20000` | 每次搜索的正整数导航超时毫秒数 |
| `settleMs` | `1000` | DOM 内容加载后的非负渲染等待毫秒数 |
| `executablePath` | Playwright Chromium 或 `MICE_BROWSER_EXECUTABLE` | 显式 Chromium/Chrome 可执行文件 |

`MICE_SEARCH_ENGINE` 可覆盖 `engine`；设置 `MICE_SEARXNG_URL` 会让本地 profile 切换到 SearXNG。浏览器查找优先使用 `MICE_BROWSER_EXECUTABLE`，其次使用 Playwright 匹配的 Chromium，再使用已安装的 Chrome/Chromium/Edge/Brave；都不存在时，在 Mice 终端运行 `/browser install`，或用 `MICE_BROWSER_EXECUTABLE` 指向可用浏览器。

<a id="understand-the-implementation"></a>
## 理解实现

`apply` 构造 `PlaywrightSearchProvider`，以 `playwright` id 通过 `ctx.web.registerSearchProvider()` 注册，并在插件卸载时关闭共享浏览器。提供方按需启动一个无头 Chromium 浏览器，每次搜索创建隔离上下文，打开所选搜索引擎 URL，等待 `settleMs`，并提取页面标题、URL、可见文本行和外部链接。`page.evaluate` 会为 Startpage、Yahoo 与 Bing 提取结构化结果卡片及干净的标题与片段，其他引擎回退到通用可见链接扫描。`parseRenderedSearchPage` 检测机器人校验（`captcha`、`unusual traffic`、`/sorry/` URL），按优先级依次回退到其余引擎，把开头可见上下文与干净的结果摘要放入搜索内容，并把主机名多样的外部链接映射为 `sources`。提供方会串行执行搜索，避免多查询 `web_search` 竞争浏览器启动；查询在构造 URL 前统一规范化；空结果或校验页面会回退到下一个引擎，而不是把搜索页本身作为来源返回。发生回退时，渲染内容开头会包含说明主引擎与实际渲染引擎的可见提示。

<a id="model-experience"></a>
## 模型体验

### 渲染后的搜索上下文

#### 模型看到什么

该提供方不添加提示词或 schema。[`mice-tool-web`](../tool-web/README.zh.md) 会把 `content` 作为搜索上下文渲染在来源列表之前；每个来源携带渲染后页面的标题与附近片段。上下文上限为 2,200 字符，每个来源摘要上限为 420 字符。

#### Token 影响

在 `web_search` 运行前不消耗提示词 token。一次搜索最多增加 2,200 字符的渲染上下文与受 `mice-tool-web` 上限约束的五个来源。

#### KV Cache 影响

独立于模型请求前缀；搜索输出在先前请求之后追加到会话历史，不会使更早的前缀复用失效。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制与延期工作

- **无头搜索引擎可能触发机器人校验。** Google 经常把共享 IP 的无头浏览器重定向到异常流量校验页，提供方会回退到 Brave 与其余引擎，并在当前进程中记住被校验的引擎；Brave 也可能限流重复的无头查询，Startpage 也可能偶尔校验自动流量，搜索结果页结构也可能随时变化。
- **没有已登录的浏览器配置。** 搜索使用全新的隔离上下文，不包含用户 Cookie 或登录状态。
- **浏览器启动增加延迟。** 首次搜索会启动 Chromium；插件挂载期间后续搜索复用同一进程。

<a id="dev-note"></a>
### 开发备注

无。
