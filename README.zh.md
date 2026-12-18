# Mice

[English](README.md) | 中文

![Mice 像素老鼠标志](packages/bundle/local-tui/assets/mice-logo.png)

Mice 是面向 Ollama 本地部署与量化模型的本地优先终端编程智能体。它提供完整的智能体循环——工具、审批、记忆、浏览器自动化、MCP 服务器、插件、后台任务与持久化会话——并针对 2B–12B 本地模型采用精简上下文预算与串行工具 schema。

<a id="run"></a>

<a id="run-from-source"></a>

## 快速开始

安装 Ollama 与模型，然后从已构建的代码检出运行 Mice：

```sh
ollama pull qwen3.5:4b
pnpm install
pnpm run build
pnpm mice
```

`mice` 会打开交互式终端智能体。使用 `mice run "fix the failing test"` 执行单次任务后退出，或使用 `mice "summarize this repo"` 以初始提示词启动。

## 内置能力

- **交互式终端智能体** —— 带已用时间与当前步骤的实时工作旋转指示器、冷启动模型先显示 `Waking <model>…` 并在 `Thinking…` 前显示 `awake in` 唤醒时长、启用时独立流式显示的 `thinking:` 思考输出、实时工具参数与状态、转换为终端样式的 Markdown（不显示原始 `**`/`#`/反引号标记）、审批、`Ctrl-C` 取消、`/help`、`/model`、`/models`、`/profile`、`/tools`、`/task`、`/permission`、`/think`、`/context`、`/skills`、`/search`、`/new`、`/clear`、`/trace [spans]`、`/export` 与 `/exit`。
- **本地模型优化** —— 原生 Ollama 适配器、已安装模型发现、硬件感知 `ModelProfile`、紧凑上下文预算、压缩/裁剪、串行工具调用、工具调用预算守卫、无原生工具模板模型的 prompted-JSON/语法约束回退、keep-alive 调优，以及模型 `guide`/`recommend`/`profile`/`eval` 命令。
- **编程与文档工具** —— `read`、`write`、`edit`、`glob`、`grep`、`bash`、`todo_write`、`read_image`，以及用于本地 PDF/Markdown/HTML/DOCX 转换的 `convert_document`；串行执行并支持先读后写与有界输出。
- **网页与浏览器** —— 默认使用无需密钥的无头 Playwright 浏览器搜索（渲染 Startpage 网页结果与片段，Yahoo 可用于实时比分卡；可用 `MICE_SEARCH_ENGINE` 选择 `yahoo`、`google`、`brave` 或 `bing`，并自动回退；设置 `MICE_SEARXNG_URL` 时改用 SearXNG）、`web_fetch` Markdown 转换，以及可选的直接 Playwright Chromium 工具（`/browser on [headless|headed]`、`browser_navigate`、`browser_snapshot`、`browser_click`、`browser_type`、`browser_screenshot`）。
- **混合本地记忆与技能** —— SQLite FTS5 加可选的 Ollama 嵌入（`MICE_EMBED_MODEL`；不自动下载，自动回退 FTS）、`/remember`、`/learn` 可复用技能、`/skills`、`/context` 结构化工作记忆槽、`/memory status|consolidate`、自动有界召回、会话摘要、使用可配置摘要模型的背景事实/流程蒸馏（`MICE_SUMMARY_MODEL`，启发式回退）、来源追踪与过期条目清理。
- **后台任务与服务** —— 托管后台 bash 任务、`serve_http` 用于持久独立的本机静态服务器，以及进程内任务输出/停止工具。
- **MCP 与插件** —— 在普通聊天中粘贴 MCP 服务器 JSON 即可自动注册 `dsh-mcp-client` 插件；`/plugin` 可列出、安装、移除与切换 bundle 及单个插件行。
- **持久化会话** —— 每轮内容保存在 `$MICE_HOME/sessions`，可使用 `mice --resume <session-id>` 恢复，并可导出为 JSONL trace。
- **评测与 trace** —— `mice models eval --suite core|agent|all` 覆盖 core 与 agent 套件以及 12 类 100 个严格用例（聊天、对话、自主工具选择、类型化工具参数、脚本化工具循环、严格 JSON、记忆/MCP、指令遵循、推理、编码、文档/网页）；记录与 trace 关联保存在 `$MICE_HOME/evals.jsonl`，包含逐测试 span、基线通过率/延迟/token 对比，以及 `--min-pass-rate`、`--max-avg-ms`、`--max-latency-regression`、`--max-token-regression` 门禁。终端回合在 `$MICE_HOME/traces` 下记录模型/工具/记忆/上下文/压缩 span，可通过 `/trace spans` 查看。

## 环境变量

| 变量 | 含义 |
|---|---|
| `MICE_HOME` | Mice 数据目录；默认 `~/.mice` |
| `MICE_MODEL` | 单次运行的本地模型覆盖（也支持 `MICE_LOCAL_MODEL` / 旧版 `DSH_LOCAL_MODEL`） |
| `MICE_OLLAMA_URL` / `MICE_LOCAL_BASE_URL` | Ollama 端点，默认 `http://127.0.0.1:11434` |
| `MICE_CONTEXT_WINDOW` | Ollama 元数据不可用时的回退上下文窗口 |
| `MICE_OLLAMA_KEEP_ALIVE` | Ollama 模型 keep-alive 时长，默认 `15m`；`0` 表示每次回复后卸载 |
| `MICE_SEARCH_ENGINE` | 主要渲染搜索引擎：`startpage`（默认）、`yahoo`、`google`、`brave` 或 `bing` |
| `MICE_SEARXNG_URL` / `MICE_BING_URL` | 网页搜索提供方与旧版 Bing HTML 覆盖 |
| `MICE_MEMORY_DB` | 覆盖 SQLite 记忆数据库路径 |
| `MICE_EMBED_MODEL` | 可选的已安装 Ollama 嵌入模型，用于混合向量记忆 |
| `MICE_SUMMARY_MODEL` | 可选的已安装 Ollama 模型，用于事实蒸馏与压缩摘要 |
| `MICE_CONSOLIDATE_EVERY` | 自动记忆整合前的待处理会话摘要阈值（默认 `4`） |
| `MICE_MEMORY_STALE_DAYS` | 自动蒸馏记忆清理前的保留天数（默认 `90`） |
| `MICE_BROWSER_EXECUTABLE` | Playwright 浏览器模式使用的 Chromium/Chrome 可执行文件 |
| `MICE_PERMISSION_MODE` | 权限 preset 覆盖 |
| `MICE_MAX_TOOL_CALLS_PER_TURN` | 本地 profile 每回合工具调用上限（默认 `32`；`0` 表示不限制） |

`mice` 会把 `MICE_*` 变量映射到下层启动器配置；为兼容内部调用，旧版 `DSH_*` 名称仍被接受。

## 终端命令

| 命令 | 作用 |
|---|---|
| `/plugin [list\|add\|remove\|enable\|disable\|rows\|toggle\|mcp]` | 管理 profile bundle、单个插件行与粘贴的 MCP 服务器。 |
| `/browser [status\|on [headless\|headed]\|off]` | 启动或停止可选的 Playwright 浏览器会话。 |
| `/remember <fact>` / `/learn <title>: <steps>` | 保存持久偏好或可复用流程。 |
| `/memory [query\|recent\|status\|consolidate\|forget <id>\|clear]` | 搜索、检查、整合或管理本地记忆。 |
| `/skills [query]` | 列出或搜索已保存的可复用流程技能。 |
| `/context` | 显示当前会话的结构化工作记忆槽。 |
| `/search [status\|json]` | 显示搜索提供方状态，或打印 SearXNG profile 补丁。 |
| `/models` | 列出已安装的本地模型。 |
| `/task [mode]` | 切换确定性工具模式（`coding`、`extract`、`search`、`docs`、`vision`）。 |
| `/think [on\|off]` | 在模型支持时为本会话显示或隐藏流式模型思考输出。 |
| `/export [path]` | 将当前会话 trace 导出为 JSONL。 |

## 仓库结构

Mice 由 `packages/` 下的插件包组合而成；交互式终端产品位于 `packages/bundle/local-tui`、`packages/bundle/local`、`packages/bundle/local-models` 与 `packages/bundle/local-web`。`apps/cli` 包提供 `mice` 入口。对外产品面使用 Mice 品牌，内部包标识符继续沿用现有 workspace 作用域。

## 文档

产品文档位于 [mice-docs](mice-docs/)，采用开源 DevDocs 文档浏览器结构（manifest、条目索引、内容 DB、侧栏即时搜索、键盘导航），并提供 Mantis 风格深色 API 布局与零依赖预览（`site.json` + `.mdx`）。使用 `pnpm docs:mice` 构建，或使用 `pnpm docs:mice:dev` 在 `http://127.0.0.1:4173` 本地预览。

## 安全

在赋予智能体文件系统或 shell 访问能力之前，请阅读 [SAFETY.zh.md](SAFETY.zh.md)。
