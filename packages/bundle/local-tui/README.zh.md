---
description: "面向本地 Ollama 模型的交互式终端编程 agent 组合包：提供流式 REPL、工具调用轨迹、审批提示、斜杠命令、持久化 Session 与小模型调优。"
kind: "package-bundle"
---

# `@mice-ai/mice-local-tui`

[English](README.md) | 中文

![Mice 像素老鼠标志](assets/mice-logo.png)

## 概述

使用 `mice` 在终端中与本地 Ollama 模型进行交互式编程会话。该组合包叠在 Mice 的 base、headless 与 local profile 组合包之上，用流式 REPL 替换一次性启动与运行器：在同一个持久化 Session 中进行多轮对话、实时显示助手文本与推理、工具调用轨迹、审批提示、`Ctrl-C` 取消、`--resume` 恢复，以及用于模型、profile、权限、轨迹与新会话的斜杠命令。它沿用本地 persona、精简串行工具集、上下文预算与本地 Ollama 路由，通过 `--task` 或 `/task` 确定性地收窄可见工具，并增加混合持久本地记忆、结构化上下文 RAM、流程技能、结构化 trace span、默认启用的 Playwright 浏览器工具、trace 导出与小模型 harness 调优（带 token 预算的 `repo_map` 与第一步定向、编辑时语法/lint 反馈、结构化失败检查反馈，内置调试/TDD/验证 playbook，以及共享小模型编码工具包：带项目语言/检查检测与第一步定向的 token 预算 `repo_map`、编辑时语法/lint 反馈（含 Go/Rust formatter）、结构化失败检查反馈（含失败背景 `job_output`）、常驻编码 playbook 与内置 `swe-coding` skill）。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

在当前目录启动交互式会话；输入请求后可继续追问。Mice 会在缺少 Ollama 时自动安装并启动本地服务器。当 TTY 首次运行且没有已安装的本地模型时，Mice 会推荐一个适配内存的模型并询问是否通过 Ollama 下载（带进度）；接受后会拉取并保存选择，拒绝则退出并提示下载命令。输入 `/help` 查看命令，`/exit` 或 `Ctrl-D` 退出，`Ctrl-C` 取消正在运行的回合。

```sh
mice                                  # interactive local terminal agent
mice "fix the failing test"           # start with an initial request
mice --resume session-…               # continue a saved Session in this directory
mice --model qwen3.5:4b               # override the model for this run
mice --permission-mode read-only      # stay read-only for this run
mice --task search "find release notes"  # deterministic narrow tool mode
mice models use qwen3.5:4b            # persist the model selection
mice run "answer once and exit"       # one-shot headless mode with --trace
mice models list                      # local model manager
mice local-web                        # browser surface with the local preset
```

`mice run` 与 `mice -p "task"` 保留一次性 headless 执行及紧凑的 `--trace` 输出；不带参数的 `mice`、直接给出的提示词与终端参数（`--resume`、`--model`、`--permission-mode`、`--no-trace`、`--no-color`、`--add-dir`）会选择 `local-tui`。显式 profile 名称与启动器参数保持不变，可继续使用 `local`、`local-web`、`local-models`、`web`、`headless`、`sdk` 与 `plugin`。`MICE_OLLAMA_URL`、`MICE_LOCAL_BASE_URL`、`MICE_MODEL`、`MICE_CONTEXT_WINDOW`、`MICE_SEARXNG_URL`、`MICE_EMBED_MODEL`、`MICE_SUMMARY_MODEL`、`MICE_CONSOLIDATE_EVERY` 与 `MICE_MEMORY_STALE_DAYS`控制本地 profile；持久化选择文件为 `$MICE_HOME/local-model.json`。早期环境变量名称的兼容别名仍可用，且 Mice 名称优先。

交互式斜杠命令：

| 命令 | 作用 |
|---|---|
| `/help` | 显示命令列表。 |
| `/model [tag\|use <tag>\|pull <tag>\|available [filter]]` | 显示 provider/model 与提示；为当前 Session 切换到已安装模型；用 `use <tag>` 下载并切换（仅当前会话）；用 `pull <tag>` 仅下载；或以分组卡片列出精选可下载模型（含内存适配标记、已安装徽标）及会话内与 shell 下载命令。 |
| `/models [use\|pull\|delete <tag>\|recommend [task]\|guide]` | 列出本地 provider 公布的已安装模型；`/models use <tag>` 在缺失时下载、切换当前 Session 并保存默认选择；`/models pull <tag>` 仅下载不切换；`/models delete <tag>` 删除已安装模型（若为当前模型则切换到另一已安装模型）；`/models recommend [task]` 与 `/models guide` 显示按硬件适配分组的模型卡片。也接受 `/mice models use\|pull <tag>` 别名。 |
| `/connect [id\|id off]` | 列出精选 MCP 连接器（GitHub、Linear、Sentry、Vercel、Supabase、Firecrawl、Stripe、Figma、Notion、Dropbox、Slack、Gmail、Google Calendar、Google Drive、Apple Music）及实时状态；`/connect <id>` 连接一个服务器（GitHub 使用 `GITHUB_TOKEN`、内置的 Mice OAuth 设备流客户端 ID（可通过 `MICE_GITHUB_OAUTH_CLIENT_ID` 覆盖）或已有的 `gh` CLI 登录，无需配置 OAuth 应用；其他 OAuth 连接器执行浏览器授权）并插入或更新一条受管服务器行；`/connect <id> off` 退出 OAuth、移除该行并删除本地保存的令牌。Gmail 与 Google Calendar 在 `/mcp/v1` 上请求可写权限（发送/回复/标签以及事件创建/更新/删除/邀请）；Google 表单征询审批通过终端 `! mice · needs approval` 提示路由（`ALLOW_ONCE`/`DENY_ONCE`），Google Drive 保持只读。 |
| `/plugin [list\|add\|remove\|enable\|disable]` | 通过 profile 插件管理器列出、安装、移除或切换 profile bundle。使用 `/plugin rows [filter]` 与 `/plugin toggle <row>` 切换单个插件行（例如 `tool-skill`），或使用 `/plugin mcp <mcpServers-json \| command \| url>` 粘贴 MCP 服务器配置并注册为 Mice MCP 客户端插件行。 |
| `/remember <fact>` | 将持久的用户偏好或事实保存到本地 SQLite 记忆。 |
| `/learn <title>: <steps>` | 将可复用的项目流程保存到本地记忆。 |
| `/memory [query\|recent\|status\|consolidate\|forget <id>\|clear]` | 搜索、查看状态、强制整合或管理事实、偏好、流程与先前会话摘要。 |
| `/skills [query]` | 列出或搜索可复用流程技能。 |
| `/context` | 显示回合前注入的结构化工作记忆槽。 |
| `/search [status\|json]` | 显示搜索提供方状态/健康检查，或打印 SearXNG profile 补丁。 |
| `/browser [status\|on [headless\|headed]\|off\|install]` | 检查、切换、禁用或安装匹配的 Chromium，供 Playwright 浏览器及其 `browser_navigate`、`browser_snapshot`、`browser_click`、`browser_type`、`browser_press_key`、`browser_scroll`、`browser_back`、`browser_wait` 与 `browser_screenshot` 工具使用。 |
| `/export [path]` | 将当前 Session trace 导出为 JSONL。 |
| `/open <path\|url>` | 在本机默认应用中打开本地文件或文件夹、在系统文件管理器中打开，或在默认浏览器中打开 http(s) URL。 |
| `/profile` | 显示模型上下文、输出上限、输入模态以及派生的大小层级/类别/工具模式摘要。 |
| `/tools` | 列出当前任务模式下模型可见的工具。 |
| `/task [mode]` | 查看或切换确定性工具模式（`coding`、`extract`、`search`、`docs`、`vision`）。 |
| `/permission [preset]` | 显示当前 preset，或切换权限。 |
| `/new` | 释放当前 Agent，并开始新的持久化 Session。 |
| `/clear` | 清屏并重绘横幅。 |
| `/trace [on\|off\|spans]` | 切换工具调用与结果行显示，或显示最近的结构化 trace span。 |
| `/think [on\|off]` | 在模型支持时，将模型的 `reasoningEffort` 在 `▸ mice · thinking` 输出（`on`）与关闭（`off`）之间切换。 |
| `/exit`、`/quit` | 刷新并退出 Mice。 |

<a id="understand-the-implementation"></a>
## 理解实现

组合包补丁禁用 `headless-startup` 与 `headless-runner` 配置行，重新启用 `credentials`、`authorization` 与 `tool-skill`，并插入 local-tui 启动插件、回环 host webserver（端口为 `MICE_CONNECT_PORT`，默认 `43123`）、MCP manager 行、office-kit、tool-document、skill-office 与 local-tui 运行器。它覆盖 `sandbox-policy` 注入 `tuiStartup`，默认以无限制的 `danger-full-access` 启动会话并关闭审批，并同步覆盖 `approval`；`/permission` 或 `--permission-mode` 可切换到 `workspace-write`（配合 `--add-dir` 目录与审批）或 `read-only`。启动插件通过命令行插件使用 commander 解析选项并发布 `tuiStartup`；运行器从配置表达式读取这些值，通过普通 Agent 注册表创建或恢复一个核心 Agent，使用 `agent.followup()` 与 `agent.whenIdle()` 驱动回合，并在每轮结束后刷新 Session。启动横幅在模型、模式与工作区信息旁打印像素老鼠标志。当交互式 TTY 首次运行且没有本地模型时，运行器会推荐一个适配内存的精选模型并询问是否通过 Ollama 下载（显示实时进度标签）；接受后会保存选择并更新新 Agent 的默认模型，拒绝或取消则干净退出并提示 `mice models use` / `models use` 命令。会话内模型下载通过 `/models use <tag>` 或 `/models pull <tag>` 调用 `OllamaClient.pull`，显示进度旋转指示器并支持 `Ctrl-C` 取消；`/models use` 通过 `writeLocalModelSelection` 写入 `$MICE_HOME/local-model.json`。`/connect` 通过 `createConnectorControl` 把令牌与应用客户端密钥保存到本地凭据服务，通过配置编辑器插入 MCP manager server 行，通过 MCP 管理器与回环 Web 服务器执行 OAuth 浏览器授权，并报告实时连接状态与工具数量。启动横幅会适应终端宽度（窄终端会把像素老鼠标志堆叠在信息上方），显示精简后的工作目录而不是完整路径，并在 Session id 旁显示生成的 Session 标题。新 Session 会直接从第一条用户提示生成简洁标题而无需额外模型调用，并在接受后即时公布。回合进行中，回合停止守卫会检测只在文字中宣布即将执行动作却没有调用任何工具的情况（例如 "I'll start the subagents now"），并注入一次纠正性续步以真正执行该动作；当模型没有调用任何工具就回答关于当前项目或文件夹的问题时，它也会引导模型先检查工作区。当父回合结束时后台 subagent 仍在运行，提示符保持可用并显示带动画的工作状态（包含 subagent 数量、名称与已用时间），父回合处理完成通知时运行中的旋转指示器也会附带同样的活动信息；每个完成的子代理会直接打印名称、停止原因与发现，最新结果也会写入 `subagents` 工作记忆槽，同时一个小型 `mice:subagent-findings` 运行时上下文区块会列出活动子代理与近期完成结果，使其在压缩和后台回合后仍可恢复。每个 subagent 角色配置包含简短角色提示、明确的输出契约和限制工具白名单，并在首次请求前作为子作用域过滤器应用到子代理（白名单之外的动态挂载 MCP/插件工具也会被拒绝）；`mice-role-procedures.db` 存储结构化的边界感知 playbook（名称、描述、何时使用、何时不使用、前置条件、步骤、失败修复、验证、示例、版本、成功/失败计数），只为该子代理懒加载匹配度最高的 1-3 个已提升 playbook，记录结果，未通过 `evaluate()` 且超过基线的候选不会注入，反复失败的候选会退役，过期条目会被清理。成功的多工具子代理轨迹会自动蒸馏为未激活的候选 playbook（仍需通过评估后才能提升）；回合停止与前一步守卫要求代码编辑后运行检查/测试、当前事实或外部 URL 需通过 web 工具验证、权限或策略阻止工具时必须明确说明、视觉/设计以及 PDF/Office/UI 任务必须渲染并检查实际输出（或在视觉/渲染器不可用时明确说明），确定性地把每个请求分类为类别、难度与委托需求，然后针对复杂代码库理解、审计、研究与并行多部分工作，主动引导调用 `subagents` 并给出具体子代理数量与角色/职责分配，即使用户没有提到 subagents；视觉守卫同样作用于委派的子代理，成功的 `document_render`/`read_image` 结果会注入有界的视觉反馈检查点（每回合最多四次），要求模型判断结果是否足够好可以结束还是需要再迭代，investigate/review 角色可加载 `office` 与 `document_render` 进行只读视觉检查；信息咨询类提示会收到只读提醒，`tools/pre-execute` 会拒绝写/改/转换工具以及修改文件的 shell 命令，除非提示明确要求安装，否则自动 pip/npm/brew 包安装会被阻止，`read_document` 可原地提取 PDF/DOCX/TXT/Markdown/HTML/RTF，以及 OOXML DOCX 的页眉/页脚/批注/链接/媒体、XLSX 单元格/公式、PPTX 幻灯片/演讲者备注和本地 EML/MBOX 邮件的头部/正文/附件，而不写入文件。来自 local 层的共享 `local-coding` 插件行（此处覆盖为 `subagents: true`）挂载编码工具包：`repo_map`（TypeScript/JavaScript 编译器 AST 符号加轻量语言与 Markdown 标题提取、相对导入关系、可配置 token 预算，以及来自根目录 manifest 与 Python 测试导入的观察语言与推断检查项目画像（未配置 pytest 时优先使用标准库 `unittest`））、在编码提示第一步主动注入有界任务地图、在成功写入/编辑后附加语法/本地 linter 诊断（含 Go `gofmt -e` 与 Rust `rustfmt`）、在失败测试/构建/lint 命令及已结束失败背景 `job_output` 读取后返回有界结构化失败摘要、常驻小模型编码 playbook，以及与 `office` 一同注册到 skill 目录的内置 `swe-coding` skill；内置角色 playbook 增加先复现调试、TDD、repo-map 导航、验证收尾与证据先于结论流程。运行器注册基于每工作区 SQLite FTS5 索引的 `project_search`（增量索引文本/文档、仅在已安装时使用本地嵌入、返回带 `path:line-range` 引用的排序片段），强化能力卡让模型知道何时检索/搜索/验证/委托/询问，在记忆中种入相应 harness 知识；`convert_document` 的 PDF 转 DOCX 现在依次尝试 `pdf2docx`、LibreOffice Writer PDF 导入、再回退到带样式的 PDFKit HTML，报告引擎、包含字体的结构摘要、文本覆盖率与布局限制，office 技能要求渲染并检查输出页面以保留表格、样式、图片、公式与设计而不是压平成纯文本。工作记忆会作为有界的 `mice:working-memory` 运行时上下文快照呈现在每次模型请求中，并在压缩后重新发送，因此活动任务与工作状态在上下文替换后仍可保留，同时标题、历史渲染与回合摘要只使用用户实际输入的内容。本地 profile 为 16k-32k 窗口保留对话空间：技能目录描述上限为 50 字符、按需 MCP 工具摘要上限为 60 字符、输出保留 4096 token、完整保留最多 8,000 字符的文件读取（裁剪时保留前 5,000 与后 1,500 字符）、将提供方重试限制为一次纠正性重试、在第四次相同连续工具调用时以 `TOOL_REPEAT_LIMIT` 阻止，并在达到 85% 压力时才压缩，保留 1024 token 近期尾部且摘要不循环重试。提示词要求新文本文件通过 `write` 创建，禁止用 bash `mkdir`/`rm` 操作 `.txt` 文件，并把长文档拆成较短的初始文件再通过 `edit` 追加章节。提示符为 `mice ›`；智能体工作行显示 `✻ mice · Thinking…`，工具调用与结果显示 `⚙ mice · <tool>` 与 `✓ mice · <tool>`，审批提示显示 `! mice · needs approval`，流式回答从 `▸ mice` 标头开始。当回合等待模型或工具时，实时旋转指示器显示当前阶段、步骤、工具参数与已用秒数，并从中间缩短过长标签，使每次重绘保持在终端的一行内；流式助手文本结束后若回合仍在运行，会继续显示 `✻ mice · Thinking…`，MCP 工具调用会显示对应连接器（`⚙ mice · Gmail MCP · <tool>`，旋转指示器显示 `Loading Gmail MCP tools…` 或 `Contacting Gmail MCP server (<tool>)…`）；本地模型未加载时先显示 `✻ mice · Waking <model>…`，在 Ollama `/api/ps` 报告模型已加载后打印 `✓ <model> awake in <duration>` 并在回合 span 记录 `wakeMs`，随后进入 `✻ mice · Thinking…`；流式推理显示在 `▸ mice · thinking` 区块中，助手 Markdown 会逐行转换为终端 ANSI 样式（粗体、斜体、行内代码、标题、列表、表格与围栏代码），不显示原始标记。该插件还安装本地 Schedule 会话控制器，使 Host 自动化任务可以投递到 `this_session`、复用的 `new_once` 会话或全新的 `new` 会话，并注册面向模型的 `subagents` 工具，通过基础 subagent 服务并行启动按角色分工的子 agent（`investigate`、`research`、`implement`、`review`、`general`）。该插件还注册 `serve_http`，用于启动、列出与停止面向工作区目录的持久独立回环静态服务器；这些服务器在 Mice 退出后继续提供页面，因此重启后刷新 URL 仍可访问。它还注册 `open`，用于在本机默认应用或文件管理器中打开本地文件与文件夹、在 Finder/Explorer 中显示它们，并在默认浏览器中打开 http(s) URL；它与无头 Playwright 浏览器工具相互独立。它还注册 `add_mcp_server`，用于把粘贴的 MCP 服务器配置规范化并通过 profile 配置编辑器插入为 Mice MCP 客户端行，从而以 `mcp__<serverName>__<tool>` 暴露工具；普通聊天输入中的 MCP JSON 配置会在模型调用前被检测并注册。它注册基于 SQLite FTS5 存储与可选 Ollama 嵌入（`$MICE_HOME/mice-memory.db`；`MICE_EMBED_MODEL`，FTS 回退，不自动下载）的 `memory_search`、`memory_save` 与 `memory_forget`，在切换会话或退出时记录回合摘要，通过可配置摘要模型（`MICE_SUMMARY_MODEL`，启发式回退）把待处理回合整合为去重后的事实/流程并记录来源与清理过期条目，并在回合前注入有界召回记忆与结构化 `<working_memory>` 区块（task、plan、active、verified、memory、recent 槽）。每个回合还会在 `$MICE_HOME/traces` 记录 turn/model/tool/memory/context/compaction 的本地 trace span，并检查基于搜索结果的回答是否引用了结果 URL。`convert_document` 工具使用本地系统工具提取文本，并在无网络、无包安装的情况下把 PDF/Markdown/TXT/HTML/RTF/DOCX 转换为 Markdown、纯文本、HTML 或 DOCX；PDF 转 DOCX 会报告引擎、包含字体的输出结构、文本覆盖率与是否仅使用带样式文本回退，DOCX 复制转换会报告字节一致的验证。`/browser` 控制器启用或禁用一个 Playwright Chromium 浏览器（默认无头，可通过 `/browser on headed` 切换为有头），并暴露五个基于 ref 的浏览器工具；浏览器默认启用，在首次调用浏览器工具时以无头模式启动，在 Mice 进程内跨回合保持，退出时关闭。交互式应用渲染 `agent/assistant-stream` 帧与 `session/event` 记录（工具调用、工具结果、错误与后备消息），通过 `/tools` 列出作用域内工具注册表，通过 `/task` 应用确定性的工具禁用集合，通过行输入回答 `approval/request`，并在退出时释放 Agent、刷新 Session。`models` 与 `run` 形式是对既有 `local-models` 与 `local` profile 的参数归一化；安装后的 `mice` 入口使用共享的 Mice profile 运行器，但不绕过 profile。

<a id="model-experience"></a>
## 模型体验

### 本地终端请求上下文

#### 模型看到什么

模型看到的精简 persona、工具 schema 与有界观察与 `local` profile 相同，并额外收到始终存在的 harness 自我认知提示段与能力卡，说明 Mice 是为小型本地模型构建的本地优先 harness、解释有界上下文/工具限制以及何时使用 `project_search` 或 web 工具检索、验证编辑、委托并行任务或向用户/更大本地模型说明缺失工具与上下文、要求回答项目问题前先探索子文件夹并读取实际文件而不是根据目录名猜测、说明模型可以读取文件并创建或编辑文件（默认无限制，可用 `/permission` 调整），以及工具与斜杠命令的分工规则。启动时运行器还会把用户作用域的 `Mice harness:` profile 与 procedure 条目种入持久记忆（身份、包括 `/models delete <tag>` 在内的模型命令、工作区探索与文件写/改能力、操作规则、连接器与能力），让召回记忆与 `memory_search` 携带同样的自我认知；`/memory clear` 会删除它们，下一次启动会重新种入。交互式终端渲染——流式横幅、工具调用轨迹、斜杠命令输出与审批提示——不会进入模型请求；跨越模型边界的只有用户输入的提示词、模型的工具调用与结果，以及普通 Session 事件。

#### Token 影响

交互回合共享同一个持久化 Session，因此共享同一份持续增长的模型历史，并受本地压缩与工具结果裁剪设置约束。使用 `/new` 或选择 `--resume` 仅改变历史前缀；persona 与工具 schema 不变。

#### KV Cache 影响

除非 `/model`、`/permission` 或新 Session 改变它们，persona、工具 schema 与模型选择在 Session 期间保持不变。流式输出与终端渲染是进程本地的，不会改变请求前缀；压缩、裁剪与工具结果截断会替换较早历史，并从被替换位置起终止前缀复用。

## 已知限制与延期工作
<a id="known-limitations-and-deferred-work"></a>

- **仅支持本地 Ollama。** 该 profile 继承 Mice 本地 profile 组合包的原生 Ollama 适配器、自动安装 Ollama、模型发现与选择文件；不组合其他 provider。
- **Hugging Face 安装依赖 Ollama 的 `hf.co/...` 拉取与主机预检。** `mice models hf` / `/models hf` / `install_hf_model` 通过 Hugging Face API 解析 GGUF 文件，选择适配的量化（优先 `Q4_K_M`），并打印下载大小、RAM 适配、磁盘空间与粗略的活动权重速度估算；磁盘需求会自动包含随附下载的文件（例如 `mmproj` 投影器）。RAM/磁盘不足时必须显式传入 `--force`/`force: true`，即使强制安装，若总下载量超过可用空间也会拒绝。终端中同一时间只运行一个模型操作；下载期间输入不会启动第二次下载。速度估算为启发式（实际速度取决于 GPU/后端/上下文），门控/私有仓库需要 `HF_TOKEN`/`HUGGING_FACE_HUB_TOKEN` 并接受许可，且 Ollama 必须支持 `hf.co/...` 拉取与对应 GGUF 架构。diffusers/ComfyUI 以及 text-to-image/图像、视频、音频生成仓库会在下载前以 `HF_UNSUPPORTED_MODEL` 拒绝，Ollama 的 `http: no Location header in response` 拉取失败会映射为 `HF_PULL_NO_LOCATION` 并附上 Ollama 升级或重试说明。
- **自动安装 Ollama 需要网络访问与受支持的安装程序。** Mice 在 macOS 上优先使用 Homebrew，在 macOS/Linux 上使用官方安装脚本，在 Windows 上使用 winget 或官方安装程序；可用 `MICE_OLLAMA_AUTOINSTALL=0` 关闭，或用 `MICE_OLLAMA_BIN` 指向已有可执行文件。
- **语义记忆需要已安装的嵌入模型。** 未设置 `MICE_EMBED_MODEL` 时，记忆仍为词法 FTS5 加时间衰减；嵌入模型不会自动下载。未设置 `MICE_SUMMARY_MODEL` 时，整合使用所选模型或启发式回退，清理过期条目只在整合后执行。
- **终端界面按行交互（多行 JSON 与代码围栏粘贴会先缓冲）。** 输入区图片附件与全屏布局仍延期。
- **本地推理不是保密边界。** Session、记忆、trace、profile 与连接器凭据以明文文件存储在 `$MICE_HOME`（默认 `~/.mice`）下；凭据文件与部分状态目录仅限所有者权限，但静态数据未加密，其他文件遵循你的 umask。启用的 shell、文件、web、浏览器（默认启用）、MCP 与 `/connect` 工具可以读取本地数据并发送到外部服务，不受信任的网页或工具输出可能提示注入模型。远程 `MICE_OLLAMA_URL` 端点或云模型提供商会收到提示与上下文。避免输入你不愿保存在明文本地文件中的密钥或敏感数据。
- **浏览器工具需要 Chromium，但默认启用。** 首次使用浏览器工具时会启动 Playwright 无头 Chromium（优先 `MICE_BROWSER_EXECUTABLE`），否则回退到已安装的系统 Chrome、Chromium、Edge 或 Brave；都不存在时用 `/browser install` 下载匹配的 Playwright Chromium。`/browser off` 禁用工具，`/browser on [headless|headed]` 重新启用或切换模式。浏览器页面与 Cookie 仅在进程内存在，Mice 退出即关闭；输入框中的图片附件仍延期。点击被覆盖层拦截时会提示使用 `browser_press_key`（例如 Escape）或刷新 `browser_snapshot`；`browser_wait` 等待选择器或时长，`browser_screenshot` 支持可选 `fullPage` 捕获与输出 `path`。本地仪表盘、图表、生成图像与 HTML 演示可在工作区中写入文件，用 `serve_http` 提供服务，通过 `browser_navigate` 打开返回的 `127.0.0.1` URL，等待、截图并用 `read_image` 检查。
- **原生 `open` 使用宿主桌面。** `/open` 与 `open` 工具把文件/文件夹交给 Finder、Explorer、Linux 文件管理器或默认应用，并在默认浏览器中打开 http(s) URL。它们需要本地桌面会话；没有桌面打开器的无头或 SSH 宿主会返回错误，`/browser` 仍控制独立的进程内 Playwright 浏览器。
- **审批提示为是/否。** 审批授权只对请求的调用生效一次；常驻策略变更通过 `/permission`。
- **连接器需要网络访问与提供商授权。** `/connect` 在本地保存凭据，并通过 `127.0.0.1` 上的 OAuth 浏览器回调完成授权（`MICE_CONNECT_PORT`，默认 `43123`）；Slack 与 Google Workspace 需要一次性配置 OAuth 应用客户端。Gmail 与 Google Calendar 使用 `/mcp/v1` 可写权限，并把 MCP 表单征询审批路由到终端审批提示（Allow once / Don't allow）；Google Drive 保持只读。提供商设置见“连接器与工具”指南。
- **仓库地图与反馈为启发式。** `repo_map` 对 JS/TS 使用 TypeScript 编译器 AST，对其他语言与 Markdown 使用轻量模式提取，而非完整 tree-sitter 语法；会在 token 预算内报告符号/导入关系与推断的项目检查，不是类型检查器。编辑反馈运行语法检查（安装后支持 `gofmt`/`rustfmt`），且仅在存在本地 `oxlint`/`eslint` 二进制时运行 lint；测试失败反馈解析失败验证命令与已结束失败 `job_output` 读取中的有界失败行，而不是替代完整日志。
- **本地 Office 工具依赖已安装的引擎。** `office` 技能会在 LibreOffice Kit/Poppler 可用时启用文档工具；`convert_document` 仍作为内置 PDF/DOCX 后备。
- **自动化需要 Mice 保持运行。** 定时任务会跨重启持久化，但只在 Mice 进程打开时投递到期任务；停机后只运行最近一次错过的触发。被委派的子 agent 不能管理定时任务，且其审批提示被禁用，因此只能在父级工作区权限范围内工作。
- **恢复 Session 需要精确 id 且位于同一目录。** `--resume` 仍会检查保存的工作目录与兼容 headless 的预设前提；会话选择器与跨目录恢复延期。

<a id="dev-note"></a>
### 开发备注

无。
