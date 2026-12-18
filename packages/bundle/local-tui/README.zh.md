---
description: "面向本地 Ollama 模型的交互式终端编程 agent 组合包：在 dsh-local 之上提供流式 REPL、工具调用轨迹、审批提示、斜杠命令与持久化 Session。"
kind: "package-bundle"
---

# `@deepseek-ai/dsh-local-tui`

[English](README.md) | 中文

![Mice 像素老鼠标志](assets/mice-logo.png)

## 概述

使用 `mice`（或 `dsh --profile local-tui`）在终端中与本地 Ollama 模型进行交互式编程会话。该组合包叠在 `dsh-base`、`dsh-headless` 与 `dsh-local` 之上，用流式 REPL 替换一次性启动与运行器：在同一个持久化 Session 中进行多轮对话、实时显示助手文本与推理、工具调用轨迹、审批提示、`Ctrl-C` 取消、`--resume` 恢复，以及用于模型、profile、权限、轨迹与新会话的斜杠命令。它沿用本地 persona、精简串行工具集、上下文预算与本地 Ollama 路由，通过 `--task` 或 `/task` 确定性地收窄可见工具，并增加混合持久本地记忆、结构化上下文 RAM、流程技能、结构化 trace span、可选的 Playwright MCP 浏览器工具与 trace 导出。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

在当前目录启动交互式会话；输入请求后可继续追问。输入 `/help` 查看命令，`/exit` 或 `Ctrl-D` 退出，`Ctrl-C` 取消正在运行的回合。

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

`mice run` 与 `mice -p "task"` 保留一次性 headless 执行及紧凑的 `--trace` 输出；不带参数的 `mice`、直接给出的提示词与终端参数（`--resume`、`--model`、`--permission-mode`、`--no-trace`、`--no-color`、`--add-dir`）会选择 `local-tui`。显式 profile 名称与启动器参数保持不变，可继续使用 `local`、`local-web`、`local-models`、`web`、`headless`、`sdk` 与 `plugin`。`MICE_OLLAMA_URL`、`MICE_LOCAL_BASE_URL`、`MICE_MODEL`、`MICE_CONTEXT_WINDOW`、`MICE_SEARXNG_URL`、`MICE_EMBED_MODEL`、`MICE_SUMMARY_MODEL`、`MICE_CONSOLIDATE_EVERY` 与 `MICE_MEMORY_STALE_DAYS`（旧版 `DSH_*` 别名仍可用） 保持 `dsh-local` 中的含义；持久化选择文件为 `$MICE_HOME/local-model.json`。

交互式斜杠命令：

| 命令 | 作用 |
|---|---|
| `/help` | 显示命令列表。 |
| `/model [tag]` | 显示 provider/model，或为当前 Session 切换模型。 |
| `/models` | 列出本地 provider 公布的已安装模型。 |
| `/plugin [list\|add\|remove\|enable\|disable]` | 通过 profile 插件管理器列出、安装、移除或切换 profile bundle。使用 `/plugin rows [filter]` 与 `/plugin toggle <row>` 切换单个插件行（例如 `tool-skill`），或使用 `/plugin mcp <mcpServers-json \| command \| url>` 粘贴 MCP 服务器配置并注册为 `@deepseek-ai/dsh-mcp-client` 插件行。 |
| `/remember <fact>` | 将持久的用户偏好或事实保存到本地 SQLite 记忆。 |
| `/learn <title>: <steps>` | 将可复用的项目流程保存到本地记忆。 |
| `/memory [query\|recent\|status\|consolidate\|forget <id>\|clear]` | 搜索、查看状态、强制整合或管理事实、偏好、流程与先前会话摘要。 |
| `/skills [query]` | 列出或搜索可复用流程技能。 |
| `/context` | 显示回合前注入的结构化工作记忆槽。 |
| `/search [status\|json]` | 显示搜索提供方状态/健康检查，或打印 SearXNG profile 补丁。 |
| `/browser [status\|on [headless\|headed]\|off]` | 启动或停止可选的 Playwright Chromium 会话及其 `browser_navigate`、`browser_snapshot`、`browser_click`、`browser_type` 与 `browser_screenshot` 工具。 |
| `/export [path]` | 将当前 Session trace 导出为 JSONL。 |
| `/profile` | 显示模型上下文、输出上限、输入模态以及派生的大小层级/类别/工具模式摘要。 |
| `/tools` | 列出当前任务模式下模型可见的工具。 |
| `/task [mode]` | 查看或切换确定性工具模式（`coding`、`extract`、`search`、`docs`、`vision`）。 |
| `/permission [preset]` | 显示当前 preset，或切换权限。 |
| `/new` | 释放当前 Agent，并开始新的持久化 Session。 |
| `/clear` | 清屏并重绘横幅。 |
| `/trace [on\|off\|spans]` | 切换工具调用与结果行显示，或显示最近的结构化 trace span。 |
| `/think [on\|off]` | 在模型支持时，将模型的 `reasoningEffort` 在流式 `thinking:` 输出（`on`）与关闭（`off`）之间切换。 |
| `/exit`、`/quit` | 刷新并退出 Mice。 |

<a id="understand-the-implementation"></a>
## 理解实现

组合包补丁禁用 `headless-startup` 与 `headless-runner` 配置行，并插入 `@deepseek-ai/dsh-local-tui/startup` 与 `@deepseek-ai/dsh-local-tui`。它覆盖 `sandbox-policy` 注入 `tuiStartup`，保留 `workspace-write` 默认值与 `--add-dir` 目录。启动插件通过 `dsh-cmdline` 使用 commander 解析选项并发布 `tuiStartup`；运行器从配置表达式读取这些值，通过普通 Agent 注册表创建或恢复一个核心 Agent，使用 `agent.followup()` 与 `agent.whenIdle()` 驱动回合，并在每轮结束后刷新 Session。启动横幅在模型、模式与工作区信息旁打印像素老鼠标志。当回合等待模型或工具时，实时旋转指示器显示当前阶段、步骤、工具参数与已用秒数；本地模型未加载时先显示 `Waking <model>…`，在 Ollama `/api/ps` 报告模型已加载后打印 `✓ <model> awake in <duration>` 并在回合 span 记录 `wakeMs`，随后进入 `Thinking…`；流式推理显示在独立的 `thinking:` 区块中，助手 Markdown 会逐行转换为终端 ANSI 样式（粗体、斜体、行内代码、标题、列表、表格与围栏代码），不显示原始标记。该插件还注册 `serve_http`，用于启动、列出与停止面向工作区目录的持久独立回环静态服务器；这些服务器在 Mice 退出后继续提供页面，因此重启后刷新 URL 仍可访问。它还注册 `add_mcp_server`，用于把粘贴的 MCP 服务器配置规范化并通过 profile 配置编辑器插入为 `@deepseek-ai/dsh-mcp-client` 行，从而以 `mcp__<serverName>__<tool>` 暴露工具；普通聊天输入中的 MCP JSON 配置会在模型调用前被检测并注册。它注册基于 SQLite FTS5 存储与可选 Ollama 嵌入（`$MICE_HOME/mice-memory.db`；`MICE_EMBED_MODEL`，FTS 回退，不自动下载）的 `memory_search`、`memory_save` 与 `memory_forget`，在切换会话或退出时记录回合摘要，通过可配置摘要模型（`MICE_SUMMARY_MODEL`，启发式回退）把待处理回合整合为去重后的事实/流程并记录来源与清理过期条目，并在回合前注入有界召回记忆与结构化 `<working_memory>` 区块（task、plan、active、verified、memory、recent 槽）。每个回合还会在 `$MICE_HOME/traces` 记录 turn/model/tool/memory/context/compaction 的本地 trace span，并检查基于搜索结果的回答是否引用了结果 URL。`convert_document` 工具使用本地系统工具提取 PDF 文本，并在无网络、无包安装的情况下把 PDF/Markdown/TXT/HTML/RTF/DOCX 转换为 Markdown、纯文本、HTML 或 DOCX。`/browser` 控制器按需启动一个 Playwright Chromium 浏览器（无头或有头），并暴露五个基于 ref 的浏览器工具；浏览器在 Mice 进程内跨回合保持，退出时关闭。交互式应用渲染 `agent/assistant-stream` 帧与 `session/event` 记录（工具调用、工具结果、错误与后备消息），通过 `/tools` 列出作用域内工具注册表，通过 `/task` 应用确定性的工具禁用集合，通过行输入回答 `approval/request`，并在退出时释放 Agent、刷新 Session。`models` 与 `run` 形式是对既有 `local-models` 与 `local` profile 的参数归一化；安装后的 `mice` 入口复用 `dsh` 运行器，但不绕过 profile。

<a id="model-experience"></a>
## 模型体验

### 本地终端请求上下文

#### 模型看到什么

模型看到的精简 persona、工具 schema 与有界观察与 `local` profile 相同。交互式终端渲染——流式横幅、工具调用轨迹、斜杠命令输出与审批提示——不会进入模型请求；跨越模型边界的只有用户输入的提示词、模型的工具调用与结果，以及普通 Session 事件。

#### Token 影响

交互回合共享同一个持久化 Session，因此共享同一份持续增长的模型历史，并受本地压缩与工具结果裁剪设置约束。使用 `/new` 或选择 `--resume` 仅改变历史前缀；persona 与工具 schema 不变。

#### KV Cache 影响

除非 `/model`、`/permission` 或新 Session 改变它们，persona、工具 schema 与模型选择在 Session 期间保持不变。流式输出与终端渲染是进程本地的，不会改变请求前缀；压缩、裁剪与工具结果截断会替换较早历史，并从被替换位置起终止前缀复用。

## 已知限制与延期工作
<a id="known-limitations-and-deferred-work"></a>

- **仅支持本地 Ollama。** 该 profile 继承 `dsh-local` 的原生 Ollama 适配器、模型发现与选择文件；不组合其他 provider。
- **终端界面按行交互（多行 JSON 与代码围栏粘贴会先缓冲）。** 输入区图片附件与全屏布局仍延期。
- **审批提示为是/否。** 审批授权只对请求的调用生效一次；常驻策略变更通过 `/permission`。
- **恢复 Session 需要精确 id 且位于同一目录。** `--resume` 仍会检查保存的工作目录与兼容 headless 的预设前提；会话选择器与跨目录恢复延期。

- **语义记忆需要已安装的嵌入模型。** 未设置 `MICE_EMBED_MODEL` 时，记忆仍为词法 FTS5 加时间衰减；嵌入模型不会自动下载。未设置 `MICE_SUMMARY_MODEL` 时，整合使用所选模型或启发式回退，清理过期条目只在整合后执行。
- **浏览器工具为可选且需要 Playwright Chromium。** `/browser on` 启动 Playwright Chromium（或 `MICE_BROWSER_EXECUTABLE`）；缺失时用 `npx playwright-core install chromium` 安装。浏览器页面与 Cookie 仅在进程内存在，Mice 退出即关闭；输入框中的图片附件仍延期。

<a id="dev-note"></a>
### 开发备注

无。
