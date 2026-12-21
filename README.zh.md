# Mice

[English](README.md) | 中文

![Mice 像素老鼠标志](packages/bundle/local-tui/assets/mice-logo.png)

Mice 是面向 Ollama 本地部署与量化模型的本地优先终端编程智能体。它提供完整的智能体循环——工具、审批、记忆、浏览器自动化、MCP 服务器、插件、后台任务与持久化会话——并针对 2B–12B 本地模型采用精简上下文预算与串行工具 schema。

## 安装

Mice 需要 Node.js `^24.22.3 || >=26.13.1` 以及本地安装的 Ollama。

从 npm 全局安装 CLI（当前发布版本是 `0.2.3-alpha.5` 预发布版，同时也带有 `alpha` 标签；在仅存在预发布版本时请使用 `@latest` 或 `@alpha`）：

```sh
npm install -g @mice-ai/mice@latest
mice --version
mice
```

如需从代码检出运行，请参阅[快速开始](#run-from-source)。

<a id="run"></a>

<a id="run-from-source"></a>

## 快速开始

安装一次 Ollama，然后从已构建的代码检出运行 Mice。Mice 会自动启动本地 Ollama 服务器并使用已安装的本地模型；如需通过 Mice 下载并选择模型，运行 `mice models use`：

```sh
pnpm install
pnpm run build
pnpm mice models use qwen3.5:4b   # optional when a local model is already installed
pnpm mice
```

`mice` 会打开交互式终端智能体。使用 `mice run "fix the failing test"` 执行单次任务后退出，或使用 `mice "summarize this repo"` 以初始提示词启动。

## 内置能力

- **交互式终端智能体** —— 通过 `/connect` 一键连接精选远程工具（GitHub、Linear、Sentry、Vercel、Supabase、Figma、Notion、Dropbox、Slack、Gmail、Google Calendar、Google Drive），并内置本地 `office` 技能与 Word/Excel/PowerPoint/PDF 工具；`mice ›` 品牌提示符与 `▸ mice` 输出标头、带已用时间与当前步骤的 `✻ mice · …` 实时工作旋转指示器、冷启动模型先显示 `Waking <model>…` 并在 `Thinking…` 前显示 `awake in` 唤醒时长、启用时独立显示 `▸ mice · thinking` 思考输出、`⚙`/`✓ mice · <tool>` 工具调用与结果、带进度与 `Ctrl-C` 取消的会话内 `/models use <tag>` 下载、转换为终端样式的 Markdown（不显示原始 `**`/`#`/反引号标记）、审批、`Ctrl-C` 取消、`/help`、`/model`、`/models`、`/profile`、`/tools`、`/task`、`/permission`、`/think`、`/context`、`/skills`、`/search`、`/new`、`/clear`、`/trace [spans]`、`/export` 与 `/exit`。
- **直接运行 `mice`** —— 自动启动本地已安装的 Ollama 服务器、发现已安装模型，并仅通过显式 `mice models use`/`pull` 命令下载模型；无需打开 Ollama 应用或配置端点。
- **本地模型优化** —— 原生 Ollama 适配器、已安装模型发现、硬件感知 `ModelProfile`、紧凑上下文预算、压缩/裁剪、串行工具调用、工具调用预算守卫、无原生工具模板模型的 prompted-JSON/语法约束回退、keep-alive 调优，以及模型 `guide`/`recommend`/`profile`/`eval` 命令，包括带安装命令的按适配分组推荐卡片与 `/model available` 分组下载卡片。
- **编程与文档工具** —— `read`、`write`、`edit`、`glob`、`grep`、`bash`、`todo_write`、`read_image`，以及用于本地 PDF/Markdown/HTML/DOCX 转换的 `convert_document`；串行执行并支持先读后写与有界输出。
- **小模型 harness 调优** —— 带 token 预算的 `repo_map`（TypeScript/JavaScript 编译器 AST 加轻量 Python、Go、Rust、C 系、Shell 与 Markdown 符号提取及相对导入关系）会在编码回合第一步注入紧凑的按任务排序地图，并从根目录 manifest（`package.json`、`go.mod`、`Cargo.toml`、Python/pytest manifest、`Makefile`）检测项目语言与检查命令；成功的 `write`/`edit` 会立即获得语法检查（含 Go `gofmt -e` 与 Rust `rustfmt`）与本地 lint 诊断（`edit feedback`）；失败的测试/构建/lint 命令及已结束且失败的背景 `job_output` 读取会返回结构化失败摘要供下一步修复；同一编码工具包同时运行于一次性 `local`（`mice run`）与交互式 `local-tui`；子代理 playbook 新增先复现调试、TDD、repo-map 导航、验证收尾与证据先于结论流程；内置 harness 指导会种入小模型编码 playbook，并在 skill 工具可用时通过内置 `swe-coding` skill 展开 SWE 功能/缺陷/测试流程。
- **网页与浏览器** —— 默认使用无需密钥的无头 Playwright 浏览器搜索（渲染 Startpage 网页结果与片段，Yahoo 可用于实时比分卡；可用 `MICE_SEARCH_ENGINE` 选择 `yahoo`、`google`、`brave` 或 `bing`，并自动回退；设置 `MICE_SEARXNG_URL` 时改用 SearXNG）、`web_fetch` Markdown 转换，以及可选的直接 Playwright Chromium 工具（`/browser on [headless|headed]`、`browser_navigate`、`browser_snapshot`、`browser_click`、`browser_type`、`browser_screenshot`）。
- **混合本地记忆与技能** —— SQLite FTS5 加可选的 Ollama 嵌入（`MICE_EMBED_MODEL`；不自动下载，自动回退 FTS）、`/remember`、`/learn` 可复用技能、`/skills`、`/context` 结构化工作记忆槽、`/memory status|consolidate`、自动有界召回、会话摘要、使用可配置摘要模型的背景事实/流程蒸馏（`MICE_SUMMARY_MODEL`，启发式回退）、来源追踪与过期条目清理。
- **后台任务与服务** —— 托管后台 bash 任务、`serve_http` 用于持久独立的本机静态服务器，以及进程内任务输出/停止工具。
- **子 agent 与自动化** —— `subagents` 并行启动按角色分工的子 agent（`investigate`、`research`、`implement`、`review`、`general`）并自动回传完成通知；`schedule_create`/`schedule_list`/`schedule_view`/`schedule_edit` 可结合本地时间上下文在聊天中设置持久的周期或未来任务（例如每周低温条件邮件提醒）。
- **MCP 与插件** —— 在普通聊天中粘贴 MCP 服务器 JSON 即可自动注册 Mice MCP 客户端插件；`/plugin` 可列出、安装、移除与切换 bundle 及单个插件行。
- **持久化会话** —— 每轮内容保存在 `$MICE_HOME/sessions`，可使用 `mice --resume <session-id>` 恢复，并可导出为 JSONL trace。
- **评测与 trace** —— `mice models eval --suite core|agent|all` 覆盖 core 与 agent 套件以及 12 类 100 个严格用例（聊天、对话、自主工具选择、类型化工具参数、脚本化工具循环、严格 JSON、记忆/MCP、指令遵循、推理、编码、文档/网页）；记录与 trace 关联保存在 `$MICE_HOME/evals.jsonl`，包含逐测试 span、基线通过率/延迟/token 对比，以及 `--min-pass-rate`、`--max-avg-ms`、`--max-latency-regression`、`--max-token-regression` 门禁。终端回合在 `$MICE_HOME/traces` 下记录模型/工具/记忆/上下文/压缩 span，可通过 `/trace spans` 查看。外部基准测试可在本地调优与冒烟测试后，使用官方 harness（SWE-bench 的 Docker harness、Terminal-Bench 的 Harbor）驱动构建后的 `mice` 入口；没有 Docker 或数据集时，先使用本地 eval 套件与编码冒烟测试。

## 环境变量

| 变量 | 含义 |
|---|---|
| `MICE_HOME` | Mice 数据目录；默认 `~/.mice` |
| `MICE_MODEL` | 单次运行的本地模型覆盖（也支持 `MICE_LOCAL_MODEL`） |
| `MICE_OLLAMA_URL` / `MICE_LOCAL_BASE_URL` | Ollama 端点，默认 `http://127.0.0.1:11434` |
| `MICE_CONTEXT_WINDOW` | Ollama 元数据不可用时的回退上下文窗口 |
| `MICE_OLLAMA_KEEP_ALIVE` | Ollama 模型 keep-alive 时长，默认 `15m`；`0` 表示每次回复后卸载 |
| `MICE_OLLAMA_BIN` | 自动启动找不到时，可选指定 `ollama` 可执行文件路径 |
| `MICE_OLLAMA_AUTOSTART` | 自动启动本地回环 Ollama 服务器；`0` 表示禁用 |
| `MICE_OLLAMA_START_TIMEOUT_MS` | 自动启动服务器的最大等待时间，默认 `30000` |
| `MICE_SEARCH_ENGINE` | 主要渲染搜索引擎：`startpage`（默认）、`yahoo`、`google`、`brave` 或 `bing` |
| `MICE_SEARXNG_URL` / `MICE_BING_URL` | 网页搜索提供方与旧版 Bing HTML 覆盖 |
| `MICE_MEMORY_DB` | 覆盖 SQLite 记忆数据库路径 |
| `MICE_EMBED_MODEL` | 可选的已安装 Ollama 嵌入模型，用于混合向量记忆 |
| `MICE_SUMMARY_MODEL` | 可选的已安装 Ollama 模型，用于事实蒸馏与压缩摘要 |
| `MICE_CONSOLIDATE_EVERY` | 自动记忆整合前的待处理会话摘要阈值（默认 `4`） |
| `MICE_MEMORY_STALE_DAYS` | 自动蒸馏记忆清理前的保留天数（默认 `90`） |
| `MICE_BROWSER_EXECUTABLE` | Playwright 浏览器模式使用的 Chromium/Chrome 可执行文件 |
| `MICE_PERMISSION_MODE` | 权限 preset 覆盖 |
| `MICE_MAX_TOOL_CALLS_PER_TURN` | 本地 profile 每回合工具调用上限（默认 `64`；`0` 表示不限制） |
| `MICE_REPO_MAP_TOKENS` | `repo_map` 默认 token 预算（默认 `1200`） |
| `MICE_INITIAL_REPO_MAP_TOKENS` | 第一步主动注入的仓库地图预算（默认 `380`） |
| `MICE_EDIT_LINT` | 设为 `0` 可关闭编辑反馈中的本地 linter 发现 |
| `MICE_TEST_FEEDBACK` | 设为 `0` 可关闭检查失败及失败背景 `job_output` 读取后的结构化失败反馈 |

`mice` 会把 `MICE_*` 变量映射到其启动器配置；旧版环境变量别名仍为兼容而保留，且 `MICE_*` 优先。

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
| `/connect [id\|id off]` | 列出并连接精选远程工具（GitHub、Slack、Notion、Google Workspace 等），支持本地保存令牌或浏览器 OAuth；`/connect <id> off` 断开连接。 |
| `/model [tag\|use <tag>\|available [filter]]` | 显示当前模型与切换提示，切换到已安装模型，用 `/models use` 下载并切换，或列出可下载模型。 |
| `/models [use\|pull\|delete <tag>\|recommend [task]\|guide]` | 列出已安装本地模型、下载并选择、删除，或查看按硬件适配分组的推荐与模型指南。 |
| `/task [mode]` | 切换确定性工具模式（`coding`、`extract`、`search`、`docs`、`vision`）。 |
| `/think [on\|off]` | 在模型支持时为本会话显示或隐藏流式模型思考输出。 |
| `/export [path]` | 将当前会话 trace 导出为 JSONL。 |

## 仓库结构

Mice 由 `packages/` 下的插件包组合而成；交互式终端产品位于 `packages/bundle/local-tui`、`packages/bundle/local`、`packages/bundle/local-models` 与 `packages/bundle/local-web`。`apps/cli` 包提供 `mice` 入口。对外产品面使用 Mice 品牌，内部包标识符继续沿用现有 workspace 作用域。

## 文档

产品文档位于 [mice-docs](mice-docs/)，采用开源 DevDocs 文档浏览器结构（manifest、条目索引、内容 DB、侧栏即时搜索、键盘导航），并提供 Mantis 风格深色 API 布局与零依赖预览（`site.json` + `.mdx`）。使用 `pnpm docs:mice` 构建，或使用 `pnpm docs:mice:dev` 在 `http://127.0.0.1:4173` 本地预览。

## 安全

在赋予智能体文件系统或 shell 访问能力之前，请阅读 [SAFETY.zh.md](SAFETY.zh.md)。
