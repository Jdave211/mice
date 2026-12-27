---
description: "面向 mice 的小模型本地 profile：基于 mice-base 与 mice-headless，提供精简的串行工具集、紧张上下文预算、先读后写，以及无需密钥的本地 OpenAI 兼容模型路由。"
kind: "package-bundle"
---

# `@mice-ai/mice-local`

[English](README.md) | 中文

## 概述

当模型是由本地 Ollama 进程提供的小模型时，使用 `mice run "<任务>"`（也可用 `mice --profile local "<任务>"`）。它叠在 `mice-base` 与 `mice-headless` 之上，用面向小模型的脚手架替换大模型默认值：精简 persona（角色提示）、串行工具调用、不包含委派的短工具列表、先读后写、有界输出、针对小窗口的激进上下文压缩，以及更频繁的待办与循环提醒。它挂载共享的 Mice 编码工具包——带项目语言与检查命令检测的 token 预算 `repo_map`、第一步定向、编辑时语法/lint 反馈、结构化失败检查反馈、小模型编码 playbook 与内置 `swe-coding` skill——使一次性 `mice run`、无头基准与 `local-web` 获得与交互式终端相同的 SWE 脚手架。它挂载带动态已安装模型发现的原生 Ollama 适配器，禁用所有云端模型路由与遥测，从 `$MICE_HOME/local-model.json`（由 `mice models` 管理）读取所选模型，默认接入无需密钥的无头 Playwright 浏览器搜索（设置 `MICE_SEARXNG_URL` 时改用 SearXNG），每次调用运行一个任务。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

下载一个本地模型并将其设为默认，然后运行一个任务。所有模型相关操作都通过原生 Ollama API 留在本设备上；不挂载模型 API key 或云路由。当 Ollama 缺失时 Mice 会自动安装（`MICE_OLLAMA_AUTOINSTALL=0` 禁用）。当本地 Ollama 未运行时，Mice 会自动以 `OLLAMA_GO_TEMPLATE=0` 启动 `ollama serve` 以获得可靠的原生工具调用（`MICE_OLLAMA_AUTOSTART=0` 禁用自动启动），并在没有选择文件时使用已安装的模型。网页搜索默认使用无需密钥的 Playwright 浏览器提供方，在无头 Chromium 中先尝试 Google，再依次回退到 Brave、Yahoo、Startpage 与 Bing；可用 `MICE_SEARCH_ENGINE=brave|startpage|yahoo|bing` 选择其他主要引擎。Brave 只是由 Chromium 渲染的搜索网站，不是必须安装的浏览器应用，其丰富片段包含实时比分、日期与赛程列表。也可以设置 `MICE_SEARXNG_URL` 指向在 `search.formats` 中启用 `json` 的 SearXNG 实例改用该实例。

```sh
mice local-models use qwen3.5:9b
mice --profile local "make the failing test in tests/test_parser.py pass"
```

环境变量配置本地路由与搜索：

| 变量 | 默认值 | 含义 |
|---|---|---|
| `MICE_OLLAMA_URL` | `$MICE_LOCAL_BASE_URL` 或 `http://127.0.0.1:11434` | 本地 Ollama 根地址（不含 `/api`） |
| `MICE_OLLAMA_AUTOSTART` | 启用 | 设为 `0` 则要求手动启动 Ollama 服务器 |
| `MICE_OLLAMA_AUTOINSTALL` | 启用 | 设为 `0` 关闭缺少 Ollama 时的自动安装 |
| `MICE_OLLAMA_INSTALL_TIMEOUT_MS` | `600000` | 自动安装超时 |
| `MICE_OLLAMA_BIN` | 自动检测 | 自动启动使用的显式 `ollama` 可执行文件路径 |
| `MICE_OLLAMA_START_TIMEOUT_MS` | `30000` | 自动启动就绪超时 |
| `MICE_MODEL` | `$MICE_HOME/local-model.json` 或已安装模型 | 单次运行的模型覆盖；`mice models use <model>` 设置持久默认值 |
| `MICE_CONTEXT_WINDOW` | `32768` | Ollama `/api/show` 未报告上下文长度时的后备值 |
| `MICE_SEARCH_ENGINE` | `google` | Playwright 搜索提供方渲染的主要搜索引擎：`google`、`brave`、`yahoo`、`startpage` 或 `bing` |
| `MICE_SEARXNG_URL` | 未设置 | 设置后选择 `searxng` 提供方并使用该根地址；未设置时使用无需密钥的 Playwright 提供方（旧版 `MICE_SEARXNG_URL`） |
| `MICE_BING_URL` | `https://www.bing.com/search` | 选择 `bing` 提供方时可选的 Bing HTML 端点覆盖（旧版 `MICE_BING_URL`） |
| `MICE_EMBED_MODEL` | 未设置 | 可选的已安装 Ollama 嵌入模型，用于 FTS5 + 向量混合记忆；不自动下载 |
| `MICE_SUMMARY_MODEL` | 所选模型 | 可选的已安装 Ollama 摘要/蒸馏模型，用于后台记忆整合与压缩摘要 |
| `MICE_CONSOLIDATE_EVERY` | `4` | 自动记忆蒸馏前待处理未整合会话摘要数量阈值 |
| `MICE_MEMORY_STALE_DAYS` | `90` | 自动蒸馏记忆清理前的保留天数 |
| `MICE_MAX_TOOL_CALLS_PER_TURN` | `64` | 本地 profile 每回合工具调用预算；`0` 表示不限制 |
| `MICE_REPO_MAP_TOKENS` | `1200` | `repo_map` 默认输出预算（近似 token，120–16000） |
| `MICE_INITIAL_REPO_MAP_TOKENS` | `380` | 编码提示第一步主动注入的仓库地图预算（最小 120） |
| `MICE_EDIT_LINT` | 启用 | 设为 `0` 可关闭 `edit feedback` 中的本地 `oxlint`/`eslint` 发现 |
| `MICE_TEST_FEEDBACK` | 启用 | 设为 `0` 可关闭失败验证命令及已结束失败 `job_output` 读取后的结构化反馈 |

该 profile 继承 headless 的任务选项，包括 `--json`、`--session-id` 与 `--trace`（在 stderr 输出紧凑的工具调用与结果行）。如需在同一本地路由与工具集之上的交互式 REPL，请使用 `mice` 或 `mice --profile local-tui`。可用 profile 或 home 的 `cordis.patch.yml` 或 `--patch` 覆盖文件重写任意配置项。

<a id="understand-the-implementation"></a>
## 理解实现

补丁按 id 覆盖已有的 base 与 headless 配置项，并插入 Playwright 浏览器、Bing、SearXNG 提供方配置项与共享 `local-coding` 插件（`@mice-ai/mice-local-tui/coding`，关闭 subagent 引导）；`web.searchProvider` 在设置 `MICE_SEARXNG_URL` 时选择 `searxng`，否则选择 `playwright`。共享编码工具包注册 `repo_map`（含来自根目录 manifest 的项目画像）、第一步主动定向、编辑时语法/lint 反馈、结构化失败检查反馈（含已结束失败 `job_output` 读取）、常驻小模型编码 playbook 以及内置 `swe-coding` skill；skill 工具保持启用并限制目录描述长度，以便按需加载内置与项目 skill。它禁用 `session-title-llm`、`plan-mode`、goal、agent team、subagent 工具、workflow、反馈命令与云端搜索提供方，同时通过所选搜索提供方与 `http` 启用 `web_search` 与 `web_fetch`，来源上限为五个，输出上限为 12,000 字符；HTTP 抓取器最多保留 1,000,000 个原始 HTML 字符，`web_fetch` 在裁剪输出前最多转换 1,000,000 个源字符，避免脚本较多的页面在可读内容之前被截断。它启用 `fs-observation-policy`，使写入与编辑前必须已读取文件；`read` 限制为 400 行和 16,384 字节；移除 `apply_patch`；限制 glob 与 grep 输出；保留托管后台任务，并自动把超时的前台命令提升为后台任务；设置 `tool-bash.requireDescription: false` 使小模型只需提供 `command`；并把 `agent-loop.maxParallelToolCalls` 设为 `1`。压缩使用 0.85 阈值比例、512 token 余量、保留 1,024 token 以及 512 token 摘要；工具结果裁剪对超过 8,000 字符的结果保留前 5,000 与后 1,500 字符，本地 Ollama 路由允许一次模型请求重试。`tool-todo` 要求只有一个进行中项，并每 8 步注入提醒；`repeat-tool-reminder` 在连续 2、3、5 次相同调用时提醒，并在第四次相同连续调用时以 `TOOL_REPEAT_LIMIT` 阻止，同时默认把每回合模型工具调用限制为 64 次（可用 `MICE_MAX_TOOL_CALLS_PER_TURN` 覆盖，`0` 表示不限制）。设置 `MICE_SUMMARY_MODEL` 时，`compaction-basic` 会通过 `local` provider 与该模型执行自动历史摘要；否则压缩沿用会话目标模型。

它禁用云端模型路由配置项与遥测，并插入原生 `llm-ollama` 适配器作为 `local` 路由，从 Ollama 动态发现已安装模型、在缺少 Ollama 时自动安装、自动启动回环服务器，并将每次响应限制为一个工具调用。`agent-default-model` 配置项依次选择 `MICE_MODEL`（旧版 `MICE_LOCAL_MODEL`）、`$MICE_HOME/local-model.json` 中持久化的模型、首个已安装的本地生成模型，最后回退到 `qwen3.5:9b`。

<a id="model-experience"></a>
## 模型体验

### 本地 profile 请求上下文

#### 模型看到什么

模型看到精简 persona，可对简单对话直接回答或仅在必要时调用工具（每次响应最多一个工具调用）。对于有关当前项目、仓库、文件夹、代码或文件的问题，它必须先深入子文件夹并用 `glob`、`grep` 与 `read` 读取实际文件，而不是根据目录名猜测；它可以使用工作区相对路径通过 `write` 与 `edit` 创建或修改工作区文件。它还遵守先读后写、维护最新待办列表、失败后改变方法、结束前验证，并看到共享小模型编码 playbook、第一步主动 `repo_map` 定向（含项目语言与检查命令画像）以及 `edit feedback`/`test failure feedback` 提示。可用工具是 `read`、`read_image`、`convert_document`、`write`、`edit`、`glob`、`grep`、`bash`、`todo_write`、`repo_map`、`skill`、`web_search` 与 `web_fetch`（后两者在提供方就绪时）；skill 目录列出 `swe-coding` 以及任意项目/用户 skill，各工具包自己的 schema 与引导文本保持不变。提示词要求新文本文件通过 `write` 创建，禁止用 bash `mkdir`/`rm` 操作 `.txt` 文件，并把长文档拆成较短的初始文件再通过 `edit` 追加章节。工具输出受配置的读取、搜索、裁剪与 spill 限制约束。

#### Token 影响

persona 替换 headless 的编程 persona，并移除 harness 身份开头语。被禁用的工具、subagent 与 goal 移除各自 schema 与提示段；共享编码工具包加入 `repo_map` 工具 schema、常驻小模型编码 playbook 与短暂反馈上下文，启用的 skill 工具则加入其 schema 与列出 `swe-coding` 及可发现项目/用户 skill 的精简目录；压缩比 base 默认更早开始，并保留更短的近期尾部。

#### KV Cache 影响

persona 在会话开始时固定；除 `web_fetch` 就绪状态与条件工具注册外，工具 schema 在本次运行中固定。压缩、工具结果裁剪与 spill 会替换较早历史，并从被替换位置起终止前缀复用。

## 已知限制与延期工作
<a id="known-limitations-and-deferred-work"></a>

- **`local` profile 仅支持一次性运行。** 它组合 `mice-headless`，不包含交互式追问；交互式终端 agent 请使用 `mice` / `mice --profile local-tui`，浏览器界面请使用 `local-web` profile。自动安装/启动失败或 Ollama 服务不可达时运行失败。
- **仅限原生 Ollama API。** `local` 路由使用 `/api/chat`；其他 OpenAI 兼容本地服务器需要不同的适配器。
- **单次调用约束仅靠提示词。** harness 通过 `maxParallelToolCalls: 1` 串行化工具执行，但不会拒绝模型在单步响应中输出的多个工具调用。
- **无头网页搜索可能被公共搜索引擎校验拦截。** 无需密钥的 Playwright 提供方先尝试 Google，并在页面出现机器人校验时回退到 Brave/Yahoo/Startpage/Bing（当前进程中会被校验拦截的引擎在后续搜索中跳过）；Google 经常向共享 IP 的无头浏览器返回验证码，可能只能通过 `MICE_SEARCH_ENGINE=google` 触发回退。页面结构也可能随时变化；如需受控端点，请通过 `MICE_SEARXNG_URL` 配置启用 `json` 的自托管 SearXNG 实例。

<a id="dev-note"></a>
### 开发备注

无。
