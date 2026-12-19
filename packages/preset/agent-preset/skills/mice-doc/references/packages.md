# Loadable Harness plugin packages

This file is GENERATED from workspace manifests (`scripts/gen-plugin-packages.ts`) and verified fresh by `pnpm run verify-plugin-packages` (part of `doc-sync`); do not edit it by hand.

Every package below exports a Cordis plugin that a bundle patch can name in a Loader row. `Config` marks packages whose row accepts a `config` mapping; read the mounted schema from `Config.listConfigs` through `cordis_inspect` (filter by `name`, then query the `entry` id) when available, otherwise from the package README. Packages under `experimental` are pre-stable.

## account

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-compat-account` | yes | Sign in to Mice and manage account credentials and notifications |
| `@mice-ai/mice-compat-auth` | no | Mice request authentication (ctx.compatAuth): choose between the API key and the account sign-in for one Mice API request and release its headers |

## acp

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-acp` | yes | Automation-only Agent Client Protocol server for driving Mice agents over JSON-RPC stdio |

## api

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-api-gateway` | yes | Typert Remote Host dispatcher and Client API endpoint |
| `@mice-ai/mice-api-job-controller` | yes | Job Remote observation stream and the reference-counted client job-output service |
| `@mice-ai/mice-api-remote-access` | no | Method-level Remote access control for non-owner Peers and the per-Peer access snapshot |
| `@mice-ai/mice-api-remotes` | no | Remote BFF assembly for application-selected Host capabilities |
| `@mice-ai/mice-api-session-controller` | yes | Session Remote commands, cold reads, and live control transport |
| `@mice-ai/mice-api-settings-controller` | yes | Remote owner for the configuration surfaces over the settings-domain seams |
| `@mice-ai/mice-api-terminal-controller` | yes | Session-owned interactive terminals with shell discovery, screen recovery and typed Remote control |
| `@mice-ai/mice-api-workspace-controller` | yes | Workspace Remote commands and reconnect-safe state transport |
| `@mice-ai/mice-api-workspace-files` | yes | Workspace file service and Client resource provider: bounded reads, directory listing, and live metadata over the workspaceFiles Remote namespace, plus verified native desktop opening over desktopFiles |

## attachment

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-attachment-local` | yes | Private content-addressed MICE_HOME attachment storage |

## boot

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-config-editor` | no | Persist plugin configuration through profile patches and Loader reconciliation |
| `@mice-ai/mice-hmr` | yes | Coordinated module and profile configuration hot reload |
| `@mice-ai/mice-plugin-manager` | yes | Current-profile plugin and bundle management shared by mice CLI, Web and agent tools |
| `@mice-ai/mice-plugin-market` | yes | Configured plugin market indexes for the Web Discover page and the plugin_market agent tool |
| `@mice-ai/mice-remote-config` | yes | Periodic remote configuration retrieval with persistent validated snapshots |

## browser-use

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-browser-use` | no | Exclusive named browser-use provider registration |

## bundle

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-acp-app` | no | The mice ACP profile bundle: automation-only JSON-RPC stdio and process lifecycle over mice-base |
| `@mice-ai/mice-headless` | yes | The mice one-shot bundle: a direct core Agent/Session runner over mice-base with no Host, HTTP, or browser layer |
| `@mice-ai/mice-local-models` | yes | Mice local Ollama model manager: list, download, switch, profile, guide, recommend, evaluate, and delete installed models |
| `@mice-ai/mice-local-tui` | yes | Mice interactive terminal coding agent for local models: streaming REPL, working status, tool trace, approvals, memory, browser, plugins, and persisted sessions |
| `@mice-ai/mice-sdk-app` | yes | The mice SDK profile bundle: stdio JSON-RPC serving and process lifecycle over mice-base |
| `@mice-ai/mice-web-app` | yes | The mice browser-surface bundle: the web patch layer over mice-base plus the runtime glue plugin (frontend dist serving, bash runtime variables, URL line) |

## client

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-client-config` | no | Types of browser-synced plugin configuration |
| `@mice-ai/mice-client-connection` | yes | Authenticated RPC transport and generation lifecycle |
| `@mice-ai/mice-client-file-upload` | no | Agent-scoped browser file upload, streaming intake, and staged receipt service |
| `@mice-ai/mice-client-hmr` | yes | Web client graph and rebuilt-bundle delivery over an authenticated Remote stream |
| `@mice-ai/mice-client-locale` | no | Locale plugin: Host-backed preference, extensible language catalog, browser fallback, and typed built-in dictionaries |
| `@mice-ai/mice-client-modules` | no | Client module system, dual-face: node half composes the __MICE_BOOT__ entry graph (incremental mice.client scan, bundle route, index tap, webPlugins service); browser half is the lazy-CJS module table the vendored cordis Loader consumes as its internal seam |
| `@mice-ai/mice-client-product-analytics` | yes | Desktop product event collection and authenticated Host reporting |
| `@mice-ai/mice-client-remote-connection` | yes | QR login, private login links, and owner-approved browser pairing |
| `@mice-ai/mice-client-resources` | no | Unified client resource model: protocol-registered providers turn URL addresses into live values, consumed through the useResource global standard hook |
| `@mice-ai/mice-client-script-realm` | no | Direct-reference script environments and Cordis-owned provider registration |
| `@mice-ai/mice-client-script-realm-iframe` | no | Optional iframe ScriptRealm provider |
| `@mice-ai/mice-client-shortcuts` | yes | Application keyboard command registry and physical-key routing |
| `@mice-ai/mice-client-ui-account-notifications` | yes | Display account notifications and refresh localized content |
| `@mice-ai/mice-client-ui-action-cards` | no | Action cards below completed answers: the shared card frame, kind bodies and the layer that hides the answer blocks offering them |
| `@mice-ai/mice-client-ui-agent-preset` | no | Agent-preset surfaces: the default for later sessions, this session's seat, and the composition editor |
| `@mice-ai/mice-client-ui-agent-team` | no | Web shared task board for a subagent tree |
| `@mice-ai/mice-client-ui-approval` | no | Approval composer takeover over the scoped Remote Event waterfall |
| `@mice-ai/mice-client-ui-attachment` | no | Dynamic attachment presentation plugin for conversation input, message-image, and trajectory image slots |
| `@mice-ai/mice-client-ui-brand-official` | no | Official Mice brand artwork and click-triggered home background |
| `@mice-ai/mice-client-ui-chat` | no | Chat Conversation target, node definitions, renderers, and details surface |
| `@mice-ai/mice-client-ui-commands` | no | Client command surface: global directory cache, '/' source, three command UI kinds, popupSelect registry |
| `@mice-ai/mice-client-ui-connector-account` | no | Connector account surfaces: the Host registry CLI app plugins and MCP connectors register their accounts with, and the Plugins page section, title tag, activation prompt, and notices it serves over one Remote |
| `@mice-ai/mice-client-ui-context-menu` | yes | Typed, plugin-extensible context menus with captured targets and shared Web presentation |
| `@mice-ai/mice-client-ui-conversation` | no | Target-neutral Conversation assembly, shell, composer, queue, and view navigation |
| `@mice-ai/mice-client-ui-creation-recommendations` | no | Body of the personalized page card: location choice, creation progress, Undo and Restore |
| `@mice-ai/mice-client-ui-deliverables` | no | Changed-files card with per-file comparison tabs, delivery cards, and clickable final-response file references for Web |
| `@mice-ai/mice-client-ui-directory-picker-browse` | no | In-app directory browsing surface: provider of the `directory.browser.web` Component Factory, rendering the host's listing and creation primitives |
| `@mice-ai/mice-client-ui-directory-picker-native` | no | Native directory-picker surface: provider of the `directory.browser.native` Component Factory, a renderless driver of the local Desktop or Host OS chooser |
| `@mice-ai/mice-client-ui-dockkit` | no | Docking layout kit: split-tree engine with invertible operations, and the React components that render and drive it (zero cordis) |
| `@mice-ai/mice-client-ui-entry-customization` | no | Customize plugin entries in the left sidebar, conversation views, and right sidebar, and quickly create new plugins. |
| `@mice-ai/mice-client-ui-file-actions` | no | Original-file saving and image clipboard actions for Web and Desktop |
| `@mice-ai/mice-client-ui-file-drag` | no | Application-owned file drag transfers and localized failure feedback |
| `@mice-ai/mice-client-ui-goal` | no | Session goal surface: GoalBar docked above the composer, read from the goal session projection |
| `@mice-ai/mice-client-ui-input-trigger` | no | Input trigger pipeline: '/' and '@' detection, candidate menu, pick routing to registered sources |
| `@mice-ai/mice-client-ui-jobs` | no | Session panel background-job list with on-demand streaming record panels |
| `@mice-ai/mice-client-ui-layout` | no | Shell plugin: three-column AppFrame with drag handles, ctx.layout viewing-state service (navigation + panels) |
| `@mice-ai/mice-client-ui-message-feedback` | no | The Web feedback surface: per-message Like/Dislike in the assistant-message action strip and the feedback dialog behind both ratings and /feedback, backed by the messageFeedback and sessionFeedback Host Remotes |
| `@mice-ai/mice-client-ui-model-selection` | no | Model selection over the shared model catalog, Session projection, and session.selectModel |
| `@mice-ai/mice-client-ui-open-in-app` | no | Session application submenus and native opening controls for directories and previewed files |
| `@mice-ai/mice-client-ui-permission-presets` | no | Permission surfaces: a new-session default in General settings and a current-session /permission popup over the permissions projection |
| `@mice-ai/mice-client-ui-plan` | no | Plan mode controls, persistent transcript plan cards, and sidebar Markdown previews |
| `@mice-ai/mice-client-ui-plugin-manager` | yes | Plugin management for the mice web client: the sidebar Plugins panel installs, enables, disables, retries, and composes installed plugin packages |
| `@mice-ai/mice-client-ui-plugin-market` | no | Discover tab of the mice web Plugins page: browse configured plugin market indexes and install their bundles |
| `@mice-ai/mice-client-ui-plugin-recommendations` | no | Official plugin card body with catalog text and enabling |
| `@mice-ai/mice-client-ui-primitives` | no | Pure React atoms for the mice web UI: controls, icons, markdown, and JSON inspectors (zero cordis) |
| `@mice-ai/mice-client-ui-react` | no | React, React DOM, and TanStack Virtual, provided to the browser module table by one replaceable row |
| `@mice-ai/mice-client-ui-reference` | no | Unified Web @file and @session reference source |
| `@mice-ai/mice-client-ui-renderer` | no | Browser UI renderer: React slot bindings, ctx.uiRenderer, and the assembled application root |
| `@mice-ai/mice-client-ui-responsive` | no | Window media-query answers and mobile-device detection for every Web Client Slot component |
| `@mice-ai/mice-client-ui-schedule` | no | Host task management page and Session reminder catalog |
| `@mice-ai/mice-client-ui-secret-mask` | no | Web display masking for recognized credentials in sent user text |
| `@mice-ai/mice-client-ui-session` | no | Session Controller adapter for React and session-scoped slots |
| `@mice-ai/mice-client-ui-session-panel` | no | Floating Session panel opened from the Session header, composed of sections that plugins register |
| `@mice-ai/mice-client-ui-session-status` | no | Client Session status table over Host reading records: running state, the effective pending interaction, and read or unread reminders shared by clients of one Host |
| `@mice-ai/mice-client-ui-settings` | no | Settings domain base plugin: shared configuration forms and the canonical settings slot-type contract |
| `@mice-ai/mice-client-ui-settings-account` | yes | Manage Mice login and open Platform billing pages |
| `@mice-ai/mice-client-ui-settings-agent-loop` | no | Settings page of the agent loop on the mice web client's Plugins page: the parallel tool-call cap of the agent-loop namespace |
| `@mice-ai/mice-client-ui-settings-general` | no | Settings ownerless-copy and product onboarding plugin: the General section, shell trigger/header chrome content, settings dictionaries, and the versioned welcome notice |
| `@mice-ai/mice-client-ui-settings-models` | yes | Models settings and shared product-onboarding dialogs over existing settings and credential joins |
| `@mice-ai/mice-client-ui-settings-session-log` | no | General settings control for Session-log upload with Mice API requests |
| `@mice-ai/mice-client-ui-settings-shell` | no | Settings page of the shell executor on the mice web client's Plugins page: the command timeout and the per-stream output cap of the shell namespace |
| `@mice-ai/mice-client-ui-settings-subagent` | no | Settings page of Subagent delegation on the mice web client's Plugins page: recursion depth, parallel capacity, the default Subagent model, and the models agents may choose for subagents |
| `@mice-ai/mice-client-ui-settings-web-search` | no | Settings page for web search and fetch on the mice web client's Plugins page: the Search and Fetch provider menus, the Mice Search API result count, Mice Search and Fetch API billing, and legacy Messages search settings |
| `@mice-ai/mice-client-ui-shortcuts` | no | Keyboard shortcut reference, recording, and local preference editing |
| `@mice-ai/mice-client-ui-sidebar` | no | Sidebar plugin: session multi-level tree, search, grouping, state dots |
| `@mice-ai/mice-client-ui-sidebar-browser` | no | Sandboxed Web browser tabs for the right Sidebar |
| `@mice-ai/mice-client-ui-sidebar-documentpreview` | yes | Extensible Sidebar previews for Office documents, spreadsheets, Markdown, code, images, PDF, HTML, and plain text |
| `@mice-ai/mice-client-ui-sidebar-files` | no | The workspace files page and one workspace directory tree per pane beside docked and floating file previews, listed lazily over the workspaceFiles Remote namespace |
| `@mice-ai/mice-client-ui-sidebar-right` | no | Right Sidebar: the docking surface's session-bound state, its panel and header expand control, and the navigation service over it |
| `@mice-ai/mice-client-ui-sidebar-terminal` | no | Interactive shell tabs for the right Sidebar |
| `@mice-ai/mice-client-ui-skill` | no | Web skill references and the dedicated skill tool row |
| `@mice-ai/mice-client-ui-slots` | no | Slot registry pure core: typed ordinary Slots and reusable Component Factories, derived props, Store seats, and renderer installation |
| `@mice-ai/mice-client-ui-subagent` | no | Subagent conversation catalog, continuation routing UI, and '@' reference source |
| `@mice-ai/mice-client-ui-theme` | yes | Theme plugin: Host bootstrap for the pre-plugin palette; ThemeRuntime for light/dark/system state and icon replacements; --dsw-* token styles and Appearance settings row |
| `@mice-ai/mice-client-ui-tool` | no | Client Tool call-tree renderer and keyed per-tool presentation slot |
| `@mice-ai/mice-client-ui-trajectory` | yes | Trajectory event ledger and timing overview with live tool-result inspection |
| `@mice-ai/mice-client-ui-user-questions` | no | Web ask_user_question composer takeover and plan-review presentation UI |
| `@mice-ai/mice-client-ui-workflow-run` | no | Durable workflow-run Conversation Node and nested member disclosure for mice web |
| `@mice-ai/mice-client-ui-workspace` | no | Workspace picker plugin: one WorkspacePicker registered into the sidebar and empty-state workspace slots |

## compaction

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-command-compact` | no | Human-facing slash command for explicit session compaction |
| `@mice-ai/mice-compaction-basic` | yes | Token-meter-driven compaction policy and LLM summarization backend for the Mice |
| `@mice-ai/mice-compaction-image-offload` | no | Durable image offload for image-capable routes: replace over-budget request images with placeholders and retry |
| `@mice-ai/mice-compaction-tool-result-pruner` | yes | Replay-safe model-free head/middle/tail pruning for tool-result surface nodes |

## computer-use

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-computer-use` | no | Exclusive named computer-use provider registration |

## connector

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-cli-account` | yes | Host Service of CLI app plugins: each plugin registers its third-party CLI and account, and the Service gives the model the CLI's absolute path, runs one account operation at a time, and shows the account on the Plugins page |
| `@mice-ai/mice-dingtalk` | yes | DingTalk plugin: the official dws CLI with its skills, and sign-in from the Plugins page |
| `@mice-ai/mice-feishu` | yes | Feishu plugin: the official lark-cli with its embedded skills, and account connection from the Plugins page |
| `@mice-ai/mice-linear` | yes | Linear plugin: Linear's hosted MCP server, authorized through the shared MCP manager |
| `@mice-ai/mice-notion` | yes | Notion plugin: Notion's hosted MCP server, authorized through the shared MCP manager |
| `@mice-ai/mice-tencent-docs` | yes | Tencent Docs plugin: Tencent Docs' hosted MCP server, authorized through the shared MCP manager |
| `@mice-ai/mice-tencent-meeting` | yes | Tencent Meeting plugin: the official tmeet with its skill, and account connection from the Plugins page |
| `@mice-ai/mice-upstream-skills` | yes | Host Service of CLI app plugins: each plugin registers its entry skill and a pinned directory of the vendor's GitHub repository, and the Service downloads that directory into the MICE cache and lists the entry skill over it |
| `@mice-ai/mice-wecom` | yes | WeCom plugin: the official wecom-cli with its skills, and authorization from the Plugins page |

## context

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-agent-instructions` | yes | Workspace context loader for AGENTS.md/CLAUDE.md instruction files |
| `@mice-ai/mice-file-reference-local` | yes | Local-filesystem ctx.fileReferences provider with bounded fuzzy indexes |
| `@mice-ai/mice-harness-dev-context` | no | Model context naming the Mice checkout and Web GUI URL without letting either change the system prompt |
| `@mice-ai/mice-session-reference` | yes | Cross-session snapshot references and durable untrusted model context (ctx.sessionReferenceResolver) |
| `@mice-ai/mice-time-context` | yes | Durable per-step context with the current time and elapsed time |
| `@mice-ai/mice-tmux-context` | yes | Opt-in durable per-step context with this agent's tmux pane and window location |

## core

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-agent` | no | Agent interface, registry, initiator scope, and event vocabulary for the Mice |
| `@mice-ai/mice-agent-default-model` | yes | Default model selection shared by Agent entry points |
| `@mice-ai/mice-agent-loop` | yes | The concrete agent loop plugin for the Mice |
| `@mice-ai/mice-agent-tool-presentation` | yes | Deprecated tool presentation selector; use mice-tool-registry-native or mice-tool-registry-ptc directly |
| `@mice-ai/mice-session-store` | no | Event-sourced session store for the Mice: the plugin that provides ctx.sessions |
| `@mice-ai/mice-system-prompt` | yes | System prompt assembly registry for the Mice |
| `@mice-ai/mice-tool-registry-native` | no | Native tool registry plugin |
| `@mice-ai/mice-tool-registry-ptc` | yes | PTC program execution, tool bindings, and generated SDK prompts |
| `@mice-ai/mice-tools` | no | Tool registry and execution pipeline for the Mice |

## credentials

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-authorization` | no | Authorization seam (ctx.authorization): plugin-owned flows that obtain a credential through a conversation with the human |
| `@mice-ai/mice-credentials-local` | yes | File-backed credentials provider ($MICE_HOME/.env under the live process environment) for the Mice |

## deliverables

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-deliverable-file-references` | no | Shared model guidance for file links and deliverables across Mice hosts |
| `@mice-ai/mice-tool-present` | yes | Explicit workspace file delivery declarations for the Mice |
| `@mice-ai/mice-workspace-changes` | yes | Per-turn workspace file changes recorded from git working-tree snapshots and whole-file captures, with per-file comparisons, for the Mice |

## document

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-office-kit` | yes | Shared Office rendering, conversion, and recalculation with bounded queues and caching |
| `@mice-ai/mice-tool-document` | yes | Model-facing Office tools for rendering, converting, and recalculating documents |

## experimental

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-client-ui-connectors` | no | Plugins page tab that lists, installs, and opens the official connectors and manages custom MCP servers |
| `@mice-ai/mice-client-ui-environment` | no | New Session option that chooses the execution environment and directory the Session's tool calls run in |
| `@mice-ai/mice-client-ui-im-connector` | no | IM bots page in the sidebar: add Feishu/Lark or QQ bots by QR code or credentials in a dialog, edit access and dispatch, check readiness |
| `@mice-ai/mice-client-ui-office-frame-forwarding` | yes | Experimental Desktop Office native read-only preview |
| `@mice-ai/mice-client-ui-read-aloud` | no | Read assistant replies aloud from the message action row |
| `@mice-ai/mice-client-ui-sidechat` | no | Branch the conversation at its current point into a side conversation that opens in the right Sidebar |
| `@mice-ai/mice-compat-chat-import` | yes | Import Mice chat exports as stored Sessions in a chosen Workspace |
| `@mice-ai/mice-cua` | yes | Shared Computer Use application objects, authorization, and logged tool execution |
| `@mice-ai/mice-cua-macos` | yes | macOS native provider for shared Computer Use application and window objects |
| `@mice-ai/mice-cua-mcp` | yes | Computer Use as an MCP stdio server: a mice profile bundle that exposes cua_run_code to external agent harnesses |
| `@mice-ai/mice-cua-windows` | yes | Windows C# computer use through shared application and window objects |
| `@mice-ai/mice-environment` | yes | Runs tool-owned functions in provider-managed execution processes, with calls back to host handlers |
| `@mice-ai/mice-environment-local` | yes | Local execution environment provider using a managed Node process |
| `@mice-ai/mice-environment-ssh` | yes | OpenSSH transport for the execution environment, with strict host-key checking |
| `@mice-ai/mice-environment-ssh-config` | yes | Execution environments contributed from OpenSSH configuration aliases |
| `@mice-ai/mice-experimental-api-speech-to-text` | yes | Authenticated experimental speech transcription for browser clients |
| `@mice-ai/mice-experimental-auto-review` | no | Per-tool LLM authorization review for the Mice Auto permission preset |
| `@mice-ai/mice-experimental-browser-use-chrome-devtools-mcp` | yes | Experimental per-Session Chromium browser tools through chrome-devtools-mcp |
| `@mice-ai/mice-experimental-browser-use-playwright-mcp` | yes | Experimental per-Session Chromium browser tools through @playwright/mcp |
| `@mice-ai/mice-experimental-browser-use-stagehand-native` | yes | Experimental Stagehand browser tools with separately configured native models |
| `@mice-ai/mice-experimental-claude-code-mods` | yes | Experimental bridge: load Claude Code mods (hooks modules) and run their hook chains on Mice extension points |
| `@mice-ai/mice-experimental-client-ui-claude-code-mods` | no | Web band above the prompt for Claude Code mods: draws each session's mod tree and sends button presses back to the bridge |
| `@mice-ai/mice-experimental-client-ui-cot-translation` | yes | Optional machine translation of expanded reasoning, preserving original Session text |
| `@mice-ai/mice-experimental-client-ui-forge` | yes | Session panel entries for a Session's change requests, with a worktree option for new Sessions and its Host Remote |
| `@mice-ai/mice-experimental-client-ui-stats` | no | Per-turn and per-step context, timing, cache, and tool-cost table contributed as an experimental conversation View |
| `@mice-ai/mice-experimental-client-ui-voice-input` | no | Record speech and insert editable text into the conversation draft |
| `@mice-ai/mice-experimental-computer-use-cua-driver-mcp` | yes | Experimental computer use through an installed Cua Driver MCP executable |
| `@mice-ai/mice-experimental-computer-use-cua-driver-native` | no | Experimental computer-use provider embedding the Cua Driver native npm SDK |
| `@mice-ai/mice-experimental-forge` | yes | Provider-neutral change request registry with shared status polling |
| `@mice-ai/mice-experimental-forge-github` | yes | GitHub provider for the experimental forge registry, read through the GitHub CLI on the host |
| `@mice-ai/mice-experimental-forge-session` | yes | Binds change requests to the Session that created, pushed, or tracked them |
| `@mice-ai/mice-experimental-inspector` | yes | Experimental cross-realm CDP hub for Host debugging and Client Runtime inspection |
| `@mice-ai/mice-experimental-session-inspector` | no | Experimental virtualized Session log and live Chat group/node inspectors |
| `@mice-ai/mice-experimental-speech-to-text` | yes | Experimental speech recognition with independently selectable providers |
| `@mice-ai/mice-experimental-speech-to-text-sensevoice` | yes | Local SenseVoice ONNX transcription with a managed sherpa-onnx process |
| `@mice-ai/mice-experimental-subagent-oar` | yes | Experimental one-shot subagents through OAR runtimes |
| `@mice-ai/mice-experimental-tool-subagent-oar` | yes | Delegate standalone tasks to configured external subagent providers |
| `@mice-ai/mice-experimental-tool-worktree` | no | Model tool that creates and enters a new Git worktree |
| `@mice-ai/mice-experimental-translator` | yes | Machine translation with reusable Session results |
| `@mice-ai/mice-experimental-worktree` | yes | Creates a named Git worktree and changes the calling Session working directory |
| `@mice-ai/mice-forge-gitlab` | yes | GitLab provider for the experimental forge registry, read and written through the GitLab CLI on the host |
| `@mice-ai/mice-frame-forwarding` | yes | Experimental native frame forwarding: transferable channels whose producer processes present frames through Desktop shared textures |
| `@mice-ai/mice-hooks-claude-code` | yes | Bridge plugin: run a Claude Code hooks.json / settings hook config on the Mice interception seams |
| `@mice-ai/mice-hooks-codex` | yes | Bridge plugin: run a Codex hooks.json hook config on the Mice interception seams |
| `@mice-ai/mice-im` | yes | Platform-neutral IM host: intake, message store, im/message waterfall, hosted sessions, send funnel and output renderers |
| `@mice-ai/mice-im-connector` | no | IM bots created at run time: platform registration, bot records and secrets, adapter lifecycle and admission rules |
| `@mice-ai/mice-im-connector-lark` | no | Feishu / Lark bots for the IM connector: the lark platform, QR-code app registration and readiness checks |
| `@mice-ai/mice-im-connector-qq` | no | QQ official bots for the IM connector: the qq platform, QR-code bot binding and credential checks |
| `@mice-ai/mice-im-session-commands` | yes | Slash-command handling at the head of the mice-im message waterfall |
| `@mice-ai/mice-im-telegram-store` | no | Durable session storage of the Telegram IM adapter: authorization keys as credential records, update cursors and caches in a storage domain |
| `@mice-ai/mice-llm-mock` | yes | Keyless mock model route that answers every call with fixed text |
| `@mice-ai/mice-read-aloud` | yes | Experimental paced read-aloud of assistant replies for browser clients |
| `@mice-ai/mice-sandbox-policy-git` | no | Grants a Session that works in a linked Git worktree write access to its repository's Git directory |
| `@mice-ai/mice-session-auto-resume` | yes | Resume the Sessions a Host restart interrupted, asking first when the previous Host process stopped soon after starting |
| `@mice-ai/mice-session-title-all-prompts-llm` | yes | All-user-messages LLM provider plugin for Mice session titles |
| `@mice-ai/mice-skill-badge` | no | Bundled mice badge skill provider for Mice |
| `@mice-ai/mice-speech-to-text-compat` | yes | Mice speech recognition through the /v1/tools/asr API, authenticated by the Mice account or API key |
| `@mice-ai/mice-terminal-panel` | yes | Persistent Agent terminals shown in the Web sidebar, plus read-only access to the user's terminals |
| `@mice-ai/mice-text-to-speech` | yes | Experimental speech synthesis with independently registered providers |
| `@mice-ai/mice-text-to-speech-compat` | yes | Mice speech synthesis through the /v1/tools/tts API, authenticated by the Mice account or API key |
| `@mice-ai/mice-timeline` | yes | Replace Todo in long-running sessions with task trees, a live progress bar, and timed reports |
| `@mice-ai/mice-tool-environment` | yes | Lets the model switch the host that tool calls run on among registered execution environments |
| `@mice-ai/mice-tool-ralph` | yes | Model-facing fresh-agent Ralph loop over the workflow and subagent seams |
| `@mice-ai/mice-tool-session-query` | yes | Workspace-authorized model-facing session history search, trace, and event read tools |
| `@mice-ai/mice-tool-terminal` | yes | Six model-facing persistent PTY tools with owner isolation and generic background-job integration |
| `@mice-ai/mice-webhook` | no | Fire-and-forget webhook rule runtime that creates Workspace-backed Mice Sessions |
| `@mice-ai/mice-webhook-github` | yes | Signed GitHub HTTP webhook adapter for the Mice webhook runtime |

## extensions

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-client-ui-cordis` | no | Cordis dynamic-plugin definition card: the keyed cordis_define tool row with its run/stop switch |
| `@mice-ai/mice-cordis-client-runner` | no | Browser half of dynamic dual-half plugin packages: event subscription, closure evaluation, guard facade, and loader entries |
| `@mice-ai/mice-cordis-host-runner` | yes | Dynamic package definition registry, host-half sandbox lifecycle, and invoke handler table for model-mounted dual-half packages |
| `@mice-ai/mice-creation-recommendations` | no | Create persistent removable interface plugins from explicit conversation needs |
| `@mice-ai/mice-plugin-recommendations` | no | Official plugin suggestions with explicit user activation and persistent conversation decisions |
| `@mice-ai/mice-tool-cordis` | no | Read-only runtime API inspection for Harness plugin development |

## feedback

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-command-feedback` | no | Log-only session feedback: the record event, the sessionFeedback Host Remote, and the human-facing slash command |
| `@mice-ai/mice-message-feedback` | yes | Canonical Session-log ratings and notes for finalized assistant messages |

## fs

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-fs-local` | yes | Local-filesystem implementation of the Mice filesystem seam (ctx.fs) |
| `@mice-ai/mice-fs-observation-policy` | no | File-context policy plugin for the Mice — observed-state, read-before-edit, and version-guarded write/edit added over the ctx.fs provider seam through the fs/* event gate (no service API) |
| `@mice-ai/mice-fs-sandbox` | yes | Sandbox-enforcing implementation of the Mice filesystem seam: fences write/edit by the per-call sandbox mode (read-only denies mutation, workspace-write contains it to the workspace + temp roots) while reads pass through |
| `@mice-ai/mice-tool-fs` | yes | Model-facing filesystem tools (read, write, edit) over the Mice filesystem seam (ctx.fs) |
| `@mice-ai/mice-tool-fs-search` | yes | Model-facing filesystem discovery tools (glob, grep) backed by the packaged ripgrep binary (@vscode/ripgrep) |
| `@mice-ai/mice-tool-str-replace-editor` | yes | Model-facing view, create, literal replace, and line insert tool over the Harness filesystem service |

## goal

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-command-goal` | no | Human-facing slash command for persisted same-session goals |
| `@mice-ai/mice-goal` | yes | Event-sourced same-session goal state and lifecycle service for the Mice |
| `@mice-ai/mice-goal-round-driver` | no | Race-fenced same-session goal-round driver |
| `@mice-ai/mice-tool-goal` | yes | Model-facing same-session goal tools with execution-time authority checks |

## guard

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-repeat-tool-reminder` | yes | Repeat-tool-call guard plugin: advisory reminders when an agent loops on identical tool calls |
| `@mice-ai/mice-tool-call-timeout-policy` | no | Tool-call timeout policy: a tools/execute wrapper that arms a per-tool deadline on exec.signal and returns TOOL_TIMEOUT when it wins |

## host

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-host-authentication-desktop` | yes | Desktop private-channel authentication provider |
| `@mice-ai/mice-host-authentication-token` | yes | Default token authentication provider and HTTP cookie exchange |
| `@mice-ai/mice-host-directory-picker-auto` | no | Adaptive directory picker: resolves the host situation at boot, mounts the native or browse backend, and advertises that choice to its browser half, which fills ui-workspace's directory flows with the matching surface Factory |
| `@mice-ai/mice-host-directory-picker-browse` | yes | In-app browsing backend of the directory-picker seam (listing/creation primitives over the host filesystem) |
| `@mice-ai/mice-host-directory-picker-native` | no | Native-OS-chooser backend of the directory-picker seam for the Mice web GUI host |
| `@mice-ai/mice-host-frontend-static` | yes | SPA dist server for the Web shell: owns the webserver fallback seat, serving explicit index entries and static assets with traversal rejection and 404 misses |
| `@mice-ai/mice-host-open-in-app` | yes | Host half of open-in-app: resolved application catalog, icons, and the launch endpoint as three webServer routes |
| `@mice-ai/mice-host-plugin-inventory` | no | Read-only Remote projection of current Cordis Loader plugin state |
| `@mice-ai/mice-host-product-telemetry-otel` | yes | Explicit product usage events exported through OpenTelemetry HTTP logs |
| `@mice-ai/mice-host-webserver` | yes | Web route-registration plugin: HTTP and upgrade routes, per-Peer index transform taps, and static dist fallback |

## interaction

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-action-cards` | yes | Optional action cards below answers: card state, user actions and status notices |
| `@mice-ai/mice-commands` | no | Plugin-owned human command registry for Mice UIs |
| `@mice-ai/mice-permission-presets` | yes | User-facing permission presets (ctx.permissionPresets) for the Mice: one product-level Permissions select bundling the sandbox-mode and approval-policy knobs, written through to their own session events |
| `@mice-ai/mice-tool-ask-user` | yes | Model-facing ask_user_question tool over the ctx.userQuestions seam |
| `@mice-ai/mice-user-approval` | yes | User-approval seam (ctx.approval) for the Mice: one-shot permission decisions dispatched to composed answerers over the approval/request waterfall, fail-closed by default |
| `@mice-ai/mice-user-questions` | no | Abstract user-questions seam (ctx.userQuestions) for asking the human during agent runs |

## jobs

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-jobs-local` | yes | Process-local implementation of the Mice background job registry seam |
| `@mice-ai/mice-tool-jobs` | yes | Model-facing background job control tools (job_output, job_list, job_kill) over the ctx.jobs registry |

## llm

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-compat-llm-api-extensions` | no | Additive request-field registry for the official Mice LLM API adapter |
| `@mice-ai/mice-llm` | no | Provider-neutral LLM service interface for the Mice |
| `@mice-ai/mice-llm-compat-account` | yes | Mice account provider authentication and discovery |
| `@mice-ai/mice-llm-compat-api-key` | yes | Mice api-key provider authentication and discovery |
| `@mice-ai/mice-llm-ollama` | yes | Native local Ollama provider adapter for Mice with dynamic installed-model discovery and model-management helpers |
| `@mice-ai/mice-llm-pi-ai` | yes | pi-ai-backed Mice adapter for the Mice LLM seam (design-verification twin of mice-llm-compat) |
| `@mice-ai/mice-llm-retry` | yes | Provider-routed LLM request retry policy for the Mice |
| `@mice-ai/mice-plugin-package-inventory-compat` | yes | Active Loader-backed plugin package inventory for official Mice LLM API requests |
| `@mice-ai/mice-token-meter` | yes | Replay-aware token measurement service (ctx.tokenMeter) for the Mice |

## lsp

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-lsp` | no | Abstract LSP capability seam (ctx.lsp) for the Mice — language-server provider registry keyed by branded id and extension mapping, order-independent per-query selection, normalized definition/references/implementation/hover requests and results, and the LspError taxonomy |
| `@mice-ai/mice-lsp-stdio` | yes | Generic stdio language-server provider for the Mice LSP capability seam (ctx.lsp) — spawns configured servers, translates JSON-RPC, and serves transient-open goToDefinition/findReferences/goToImplementation/hover queries in the host filesystem namespace |
| `@mice-ai/mice-tool-lsp` | yes | Model-facing lsp tool over the Mice LSP capability seam (ctx.lsp) — one read-only tool with goToDefinition/findReferences/goToImplementation/hover operations, one-based UTF-16 cursor coordinates, bounded location rendering, and hover normalization |

## mcp

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-mcp-account` | no | MCP connector accounts on the Plugins page: each connector's OAuth server in the connector account registry, authorized through the MCP manager |
| `@mice-ai/mice-mcp-client` | yes | MCP client bridge: connects to MCP servers and registers their tools on ctx.tools |
| `@mice-ai/mice-mcp-manager` | yes | MCP server manager: a settings-driven fleet of mcp-client instances with runtime status, restart, and probe |
| `@mice-ai/mice-mcp-resources` | no | Scoped MCP resource discovery and reading through shared model tools |

## plan

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-plan-mode` | yes | Logged per-agent plan mode with deployment guidance, a direct slash command, and a user-reviewed exit |

## preset

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-agent-preset` | yes | Declare an Agent capability composition in Cordis YAML |
| `@mice-ai/mice-agent-preset-registry` | yes | Declarative Agent preset registry and profile-backed editing |
| `@mice-ai/mice-persona` | yes | Composition-authored deployment persona section for the Mice |

## ptc-runtime

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-ptc-runtime-node` | yes | Node PTC execution with async function, REPL, scoped REPL and VM Script evaluators and optional retained state |

## sandbox

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-sandbox-local` | yes | Local process-sandbox backends for the Mice sandbox seam: bwrap, the npm-distributed landlock-run launcher, macOS Seatbelt, or the Windows ACL restricted-token runner — functionally probed, fail-closed |
| `@mice-ai/mice-sandbox-policy` | yes | Per-call sandbox policy resolver and current model context: deployment fallbacks plus each session's mode and workspace root, shared by every enforcing capability family |

## schedule

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-schedule` | yes | Host-wide durable reminders with shared management and delivery to existing or new Sessions |
| `@mice-ai/mice-tool-schedule` | no | Model-facing scheduled task tools (schedule_create, schedule_list, schedule_view, schedule_edit) over the Host ctx.schedule service |

## sdk

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-sdk-jsonrpc-server` | yes | Stdio JSON-RPC server plugin for out-of-process Mice SDK clients |

## session

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-message-quotes` | no | Selected-text quotation and Markdown blockquote presentation |
| `@mice-ai/mice-session-checkpoint-policy` | no | Semantic session durability checkpoints before model requests and tool side effects |
| `@mice-ai/mice-session-data-persisted` | no | Persisted SessionData service (ctx.sessionData): in-memory Session logs stored through the mounted session persistence backend |
| `@mice-ai/mice-session-log-compat` | yes | Incremental lossless session-log request extension for the official Mice LLM API |
| `@mice-ai/mice-session-persistence-jsonl` | yes | JSONL durable session persistence backend for the Mice |
| `@mice-ai/mice-session-persistence-sqlite` | yes | SQLite Session event storage backend for the Mice |
| `@mice-ai/mice-session-projection` | no | Session-projection seam: the merge-extensible projection type table, the provider contract, and the ctx.sessionProjections registry serving whole current values of log-derived per-session state |
| `@mice-ai/mice-session-projection-cache` | yes | Persisted projection cache (ctx.sessionProjectionCache): durable per-session checkpoint records on the session_projcache storage domain (per-record layout), throttled write-behind, and the cached listing read |
| `@mice-ai/mice-session-stats` | no | Whole-log conversation counts and wall times projection (sessionStats) for the Mice |
| `@mice-ai/mice-session-telemetry-otel` | yes | Feedback-authorized Session logs over byte-bounded OpenTelemetry HTTP requests |
| `@mice-ai/mice-session-title` | yes | Log-backed session title service and provider registry for the Mice |
| `@mice-ai/mice-session-title-first-prompt-llm` | yes | First-message LLM provider plugin for Mice session titles |
| `@mice-ai/mice-session-turn-outline` | no | Whole-log turn outline projection (turnOutline) for the Mice |
| `@mice-ai/mice-tool-session-control` | no | Send model-authored messages to ordinary Web Sessions with acceptance receipts |
| `@mice-ai/mice-working-directory` | yes | Session working directories with durable changes and model context |

## session-query

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-session-log-export` | yes | Web Session-log ZIP export and Session Markdown copy |
| `@mice-ai/mice-session-query-sqlite` | yes | Concrete ctx.sessionQuery backend with SQLite FTS5 search |
| `@mice-ai/mice-tool-session-list` | no | Read-only paginated Workspace and Session metadata tools |

## settings

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-settings` | no | Abstract user-settings seam (ctx.settings) for the Mice |

## shared-texture

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-shared-texture` | no | Host and Client shared-texture Cordis services (ctx.sharedTexture) and renderer bridge types |

## shell

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-bash-local` | yes | Local-subprocess implementation of the Mice bash executor seam |
| `@mice-ai/mice-bash-sandbox` | yes | Sandbox-consuming implementation of the Mice bash executor seam (confines every command via ctx.sandbox, reports denial/enforcement result facts) |
| `@mice-ai/mice-pwsh-local` | yes | Local PowerShell implementation of the Mice bash executor seam |
| `@mice-ai/mice-pwsh-sandbox` | yes | Sandbox-consuming implementation of the Mice PowerShell executor seam (confines every command via ctx.sandbox, reports denial/enforcement result facts) |
| `@mice-ai/mice-shell-env` | yes | Tool-independent managed MICE_* shell environment registry |
| `@mice-ai/mice-tool-bash` | yes | Model-facing bash tool with optional generic background-job and sandbox-escalation support |
| `@mice-ai/mice-tool-bash-persistent` | yes | Model-facing owner-scoped persistent Bash tool backed by the Harness PTY service |
| `@mice-ai/mice-tool-pwsh` | yes | Model-facing pwsh tool over the bash executor seam |
| `@mice-ai/mice-tool-pwsh-persistent` | yes | Model-facing owner-scoped persistent PowerShell tool backed by the Harness PTY service |

## skill

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-skill` | yes | Agent skill provider registry for the Mice |
| `@mice-ai/mice-skill-filesystem` | yes | Local filesystem skill provider for the Mice |
| `@mice-ai/mice-skill-office` | yes | Bundled Word, PowerPoint, and Excel workflows and Office operation guidance |
| `@mice-ai/mice-tool-skill` | yes | Model-facing skill loading tool for the Mice |
| `@mice-ai/mice-tool-workspace-dependencies` | yes | The load_workspace_dependencies tool: absolute paths into a bundled Python, Node.js, and pnpm payload |

## spill

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-spill-local` | yes | Local-filesystem implementation of the Mice spill storage seam (private session-scoped files) |
| `@mice-ai/mice-spill-policy` | yes | Token-budgeted tool-result retention with recoverable text and image paths |

## ssh

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-fs-ssh` | no | Filesystem provider over the shared POSIX SSH helper |
| `@mice-ai/mice-sandbox-ssh` | no | Remote POSIX sandbox argv provider over the shared SSH helper |
| `@mice-ai/mice-ssh` | yes | Shared OpenSSH connection and versioned POSIX remote helper |
| `@mice-ai/mice-subprocess-ssh` | no | Subprocess and terminal provider over the shared POSIX SSH helper |

## storage

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-storage` | no | Storage hub (ctx.storage): named backend registry plus mounted data-form facilities for the Mice |
| `@mice-ai/mice-storage-domain` | yes | Domain data form (ctx.storage.domain): schema-validated, event-emitting KV domains over storage backends for the Mice |
| `@mice-ai/mice-storage-json` | yes | JSON file KV storage backend for the Mice storage hub |
| `@mice-ai/mice-storage-sqlite` | yes | SQLite storage backend (kv facet) for the Mice storage hub |

## subagent

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-subagent` | yes | Abstract subagent seam (ctx.subagents): named-provider registry for delegating to child agents |
| `@mice-ai/mice-subagent-acp` | yes | Out-of-process ACP subagent backend: drives a child agent in a spawned subprocess over the Agent Client Protocol |
| `@mice-ai/mice-subagent-claude-code` | yes | One-shot Claude Code subagent provider over the official Agent SDK |
| `@mice-ai/mice-subagent-codex` | yes | One-shot Codex subagent provider over the official app-server protocol |
| `@mice-ai/mice-subagent-fork-in-process` | yes | In-process fork subagent backend: runs a child agent seeded with a prefix of the parent's log |
| `@mice-ai/mice-subagent-mice-sdk` | yes | Out-of-process SDK subagent backend: drives a child Mice runtime subprocess over stdio JSON-RPC through the TypeScript SDK client |
| `@mice-ai/mice-subagent-spawn-in-process` | yes | In-process spawn subagent backend: runs a fresh child agent on ctx.agents |
| `@mice-ai/mice-tool-subagent` | yes | Model-facing subagent delegation tool over the ctx.subagents seam |
| `@mice-ai/mice-tool-subagent-control` | yes | Shared messaging, interruption, and child discovery tools for subagents |

## subprocess

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-subprocess-local` | no | Local-subprocess implementation of the Mice subprocess seam |

## team

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-agent-team` | yes | Shared task DAG and change waits for subagent trees |
| `@mice-ai/mice-tool-agent-team` | yes | Scoped model-facing Agent Teams tools over ctx.agentTeams |

## telemetry

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-otel` | no | Cordis service for independent ordinary-event and byte-bounded Session-log OTLP channels |

## terminal

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-terminal` | no | Persistent PTY session seam for the Mice — owner-scoped ids, backend registry, interactive sends, reads, signals, and awaited cleanup |
| `@mice-ai/mice-terminal-bash` | yes | Persistent shell PTY backend over the Mice subprocess terminal primitive |

## test-support

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-llm-replay` | yes | Replay LLM plugin: short-circuits llm/stream with model chunks reconstructed from a recorded session JSONL (keyless snapshot tests) |

## todo

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-tool-todo` | yes | Model-facing todo_write tool over the Mice event-sourced session log |

## typert

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-typert-loader` | yes | Loader integration for generated Typert package contributions |

## web

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-tool-web` | yes | Model-facing web tools (web_search, web_fetch) over the Mice web capability seam (ctx.web) |
| `@mice-ai/mice-web` | yes | Abstract web access capability seam (ctx.web) for the Mice — search/fetch provider registry, registration-order-independent selection, request/result vocabulary, and the WebError taxonomy |
| `@mice-ai/mice-web-compat-api` | yes | Mice Search and Fetch API providers for the Mice web capability seam (ctx.web) |
| `@mice-ai/mice-web-fetch-http` | yes | Anonymous HTTP(S) fetch provider for the Mice web capability seam (ctx.web) |
| `@mice-ai/mice-web-search-bing` | yes | Keyless Bing HTML search provider for the Mice web capability (ctx.web) |
| `@mice-ai/mice-web-search-compat` | yes | Mice-backed search provider (native web_search via the Anthropic-compatible API) for the Mice web capability seam (ctx.web) |
| `@mice-ai/mice-web-search-playwright` | yes | Headless Playwright browser search provider for the Mice web capability (ctx.web) |
| `@mice-ai/mice-web-search-searxng` | yes | Self-hosted SearXNG search provider for the Mice web capability (ctx.web) |

## workflow

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-tool-workflow` | yes | Model-facing workflow tool: run a JavaScript orchestration script over ctx.workflowEngine |
| `@mice-ai/mice-workflow-ptc` | yes | Workflow orchestration in the shared sandboxed Node PTC runtime |

## workspace

| Package | Config | Description |
|---|---|---|
| `@mice-ai/mice-workspace` | yes | Workspace entity registry (ctx.workspaceRegistry): durable workspace records with validated session attachment over the domain data form for the Mice |
