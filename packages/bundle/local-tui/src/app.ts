/**
 * Interactive terminal application state machine: composes one live Agent,
 * renders streaming assistant text and tool trace, routes slash commands and
 * approval prompts through {@link LineInput}, and preserves the Session across
 * turns and process restarts through the ordinary Agent registry.
 * @module @mice-ai/mice-local-tui/app
 */

import { mkdir, writeFile } from 'node:fs/promises'
import { totalmem } from 'node:os'
import { dirname } from 'node:path'
import type { Context } from '@mice-ai/cordis'
import { miceHomePath } from '@mice-ai/mice-home-paths'
import type {} from '@mice-ai/mice-tools'
import type { Agent, AgentHandle, AssistantStreamFrame } from '@mice-ai/mice-agent'
import type { SubagentRunEndInfo, SubagentRunInfo } from '@mice-ai/mice-subagent'
import type {} from '@mice-ai/mice-system-prompt'
import { createUserMessage, ReasoningEffortId } from '@mice-ai/mice-llm'
import type { LlmModelInfo, LlmResolvedModelInfo } from '@mice-ai/mice-llm'
import {
  diagnoseHuggingFaceSource,
  formatHuggingFaceBytes,
  formatHuggingFacePlan,
  installHuggingFacePlan,
  isLinkLikeSource,
  parseHuggingFaceSource,
  planHuggingFaceModel,
  precheckHuggingFaceModel,
  probeHuggingFaceHardware,
  resolveHuggingFaceModel,
  type HuggingFaceGgufFile,
  type HuggingFaceHardware,
  type HuggingFaceInstallResult,
  type HuggingFaceModelResolution,
} from '@mice-ai/mice-llm-ollama'
import { extractTextContent } from '@mice-ai/mice-llm/message'
import type { Session, SessionEvent } from '@mice-ai/mice-session'
import type {} from '@mice-ai/mice-session-title'
import type { ApprovalOutcome } from '@mice-ai/mice-user-approval'
import type { ApprovalRequestEvent } from '@mice-ai/mice-user-approval/types'
import type { LineInput, TuiOutput } from './line-input.ts'
import { extractMcpPaste } from './mcp-plugin.ts'
import type { MemoryStoreControl } from './memory.ts'
import type { BrowserControl } from './browser-plugin.ts'
import { parseOpenCommandArgument, runOpenOnDevice, type OpenDeviceRequest } from './open-device.ts'
import { ContextRam } from './context-ram.ts'
import { formatTraceSpans, type TraceRecorder, type TraceSpan, type TraceSpanKind } from './trace.ts'
import type { ModelWakeProbe } from './model-wake.ts'
import { DOWNLOADABLE_MODEL_OPTIONS, downloadableModelFit, recommendDownloadableModel, renderDownloadableModels, renderModelGuide, renderModelRecommendations } from './model-options.ts'
import { moveSelection, renderSelector, selectorKeyAction, type SelectorItem } from './selector.ts'
import { CONNECTOR_CATALOG, renderConnectorCatalog, type ConnectorConnectCallbacks, type ConnectorControl } from './connectors.ts'
import {
  DEFAULT_TASK_MODE,
  TASK_MODES,
  TASK_MODE_DESCRIPTIONS,
  isTaskMode,
  taskModeDeniedTools,
  type TaskMode,
} from './modes.ts'
import {
  compactText,
  createMarkdownStream,
  errorMessage,
  formatDuration,
  formatMarkdownText,
  parseSlashCommand,
  previewToolArguments,
  renderBanner,
  renderHelp,
  renderModelLine,
  stripMarkdown,
  type MarkdownStream,
  type Palette,
} from './render.ts'

declare module '@mice-ai/mice-llm' {
  interface MessageSourceMap {
    /** Per-turn working-memory context injected alongside the clean human prompt. */
    'mice-context-ram': { kind: 'mice-context-ram'; form: 'notice'; summary: string }
  }
}

/** One progress update emitted while downloading a local model. */
export interface ModelPullProgress {
  /** Provider status text such as `pulling manifest`. */
  status?: string
  /** Total bytes expected, when known. */
  total?: number
  /** Bytes downloaded so far, when known. */
  completed?: number
}

/** Model catalog operations the interactive commands need from `ctx.llm`. */
export interface ModelCatalog {
  /** List models advertised by one provider route. */
  listModels(provider: string): Promise<readonly LlmModelInfo[]>
  /** Resolve exact metadata for one provider/model pair. */
  resolveModelInfo(provider: string, model: string, signal?: AbortSignal): Promise<LlmResolvedModelInfo>
  /** Download one model when the provider supports local model pulls. */
  pullModel?(model: string, onProgress: (progress: ModelPullProgress) => void, signal?: AbortSignal): Promise<void>
  /** Delete one installed local model when the provider supports model deletion. */
  deleteModel?(model: string, signal?: AbortSignal): Promise<void>
}

/** Minimal view of the scoped tool registry used for listing and mode restrictions. */
export interface ToolControl {
  /** Tools currently visible to the agent. */
  getAll(): readonly { name: string; description?: string }[]
  /** Apply a scoped deny or allow restriction and return its disposer. */
  restrict(filter: { deny?: readonly string[]; allow?: readonly string[] }): () => void
}

/** One bundle row exposed by the current profile's plugin manager. */
export interface PluginBundleRow {
  /** Bundle package name. */
  readonly name: string
  /** Installed version when readable. */
  readonly version?: string | undefined
  /** Whether the profile selects this bundle. */
  readonly enabled: boolean
  /** Whether the profile declares this dependency. */
  readonly installed: boolean
  /** Whether the installation ships it as an optional bundle. */
  readonly optional: boolean
  /** Whether Mice maintains this shipped optional or official catalog bundle. */
  readonly official?: boolean | undefined
  /** Where readable bundle files live, or `missing` for on-demand official catalog entries. */
  readonly availability?: 'installation' | 'profile' | 'missing' | undefined
  /** Exact install spec and version offered for an on-demand official bundle. */
  readonly installTarget?: { readonly spec: string; readonly version: string } | undefined
  /** Whether default GUI lists include this bundle; unsupported platforms set false. */
  readonly listedByDefault?: boolean | undefined
  /** Visibility error preventing installation or loading. */
  readonly error?: { readonly code: string; readonly diagnostic?: string | undefined } | undefined
  /** One-line package description when present. */
  readonly description?: string | undefined
}

/** One live loader entry exposed by the profile plugin inventory. */
export interface PluginRow {
  /** Exact loader entry id accepted by toggle. */
  readonly entryId: string
  /** Module specifier imported by the entry. */
  readonly moduleName: string
  /** Effective enablement. */
  readonly enabled: boolean
  /** Why the entry cannot be managed, when read-only. */
  readonly readOnlyReason?: string | undefined
}

/** Result of one profile bundle mutation. */
export interface PluginChange {
  /** Whether profile state changed. */
  readonly changed: boolean
  /** How the running profile applied the change. */
  readonly application: string
  /** Failure details when the bundle operation failed. */
  readonly error?: { readonly code: string; readonly diagnostic?: string | undefined } | undefined
  /** Installed or targeted bundle name. */
  readonly bundle?: string | undefined
  /** Target name when no installed bundle name is reported. */
  readonly target: string
  /** Installed manifest version when reported. */
  readonly version?: string | undefined
  /** Package script keys awaiting explicit approval. */
  readonly pendingBuilds?: readonly string[] | undefined
}

/** Plugin and bundle operations the `/plugin` command needs from `ctx.pluginManager`. */
export interface PluginControl {
  /** Installed and shipped bundles available to the profile. */
  listBundles(): Promise<readonly PluginBundleRow[]>
  /** Install and activate one bundle spec (package name, local path, or git URL). */
  installBundle(spec: string): Promise<PluginChange>
  /** Remove one profile-installed bundle. */
  removeBundle(name: string): Promise<PluginChange>
  /** Select or deselect an installed bundle. */
  setBundleEnabled(name: string, enabled: boolean): Promise<PluginChange>
  /** Live and disabled loader entries in the current profile. */
  listPlugins(): Promise<readonly PluginRow[]>
  /** Enable or disable one loader entry by exact entry id. */
  setPluginEnabled(id: string, enabled: boolean): Promise<PluginChange>
}

/** MCP plugin paste operations exposed to the `/plugin mcp` command. */
export interface McpControl {
  /** Parse pasted MCP configuration text and insert the matching profile rows. */
  addFromPasted(input: string): Promise<string>
}

/** Permission operations the `/permission` command needs from `ctx.permissionPresets`. */
export interface PermissionControl {
  /** Every switchable preset name. */
  readonly names: readonly string[]
  /** Current effective preset for one Session. */
  current(session: Session): string
  /** Validate that a preset exists; throws on an unknown name. */
  resolve(name: string): unknown
  /** Switch one live Session to the named preset. */
  set(session: Session, name: string): void
}

/** Dependencies and initial invocation facts for one {@link TuiApp}. */
export interface TuiAppOptions {
  /** Root Cordis context carrying live Agent and Session events. */
  readonly ctx: Context
  /** Line-oriented input adapter. */
  readonly input: LineInput
  /** Output stream for all transcript and prompt rendering. */
  readonly output: TuiOutput
  /** ANSI styling helper. */
  readonly palette: Palette
  /** Session flush service (`ctx.sessions`). */
  readonly sessions: { flush(session: Session): Promise<boolean> }
  /** Optional LLM catalog (`ctx.llm`). */
  readonly llm?: ModelCatalog | undefined
  /** Optional permission preset service (`ctx.permissionPresets`). */
  readonly permissionPresets?: PermissionControl | undefined
  /** Optional plugin manager service (`ctx.pluginManager`). */
  readonly plugins?: PluginControl | undefined
  /** Optional MCP plugin registration adapter (`ctx.configEditor`). */
  readonly mcp?: McpControl | undefined
  /** Optional durable local memory store. */
  readonly memory?: MemoryStoreControl | undefined
  /** Optional Playwright browser profile controller. */
  readonly browser?: BrowserControl | undefined
  /** Optional native file/folder/website opener for `/open`; defaults to the host desktop opener. */
  readonly openDevice?: ((request: OpenDeviceRequest, cwd: string, signal: AbortSignal) => Promise<string>) | undefined
  /** Factory opening a fresh Session or resuming a saved one. */
  readonly openAgent: (resumeSessionId?: string) => Promise<AgentHandle>
  /** Optional first prompt submitted immediately after the banner. */
  readonly initialPrompt?: string | undefined
  /** Saved Session id to resume for the first Agent. */
  readonly resumeSessionId?: string | undefined
  /** Whether tool calls and results are traced; defaults to true. */
  readonly trace?: boolean | undefined
  /** Process exit callback from the launcher. */
  readonly exit: (code: number) => void
  /** Initial deterministic task mode; defaults to coding. */
  readonly initialMode?: TaskMode | undefined
  /** Optional tool-control override; defaults to the Agent's scoped registry. */
  readonly tools?: ToolControl | undefined
  /** Persist one local model tag as the default selection; optional. */
  readonly persistModelSelection?: ((model: string) => Promise<void>) | undefined
  /** Update the model selection used for new Agents after an onboarding download; optional. */
  readonly setDefaultModel?: ((model: string) => void) | undefined
  /** Optional connector catalog lifecycle for `/connect`; omitted when the profile has no MCP manager. */
  readonly connectors?: ConnectorControl | undefined
  /** Optional structured span recorder for local tracing. */
  readonly traceRecorder?: TraceRecorder | undefined
  /** Optional local Ollama wake probe used to separate model load time from thinking. */
  readonly modelWake?: ModelWakeProbe | undefined
  /** Poll interval for wake probing in milliseconds; defaults to 350. */
  readonly wakePollMs?: number | undefined
  /** Optional session-title service used to display generated titles in the banner. */
  readonly sessionTitle?: { get(session: Session): { readonly title: string } | undefined } | undefined
}

type Phase = 'starting' | 'idle' | 'running' | 'downloading' | 'deleting' | 'connecting' | 'asking' | 'selecting' | 'exiting'

const TERMINAL_OBSERVATION_CHARS = 800

function formatTransferBytes(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`
  if (bytes >= 1e6) return `${Math.round(bytes / 1e6)} MB`
  return `${Math.max(0, Math.round(bytes / 1e3))} KB`
}

/**
 * Shorten a single-line label from the middle so both its leading command and
 * trailing value or progress remain visible within the character budget.
 * @param text - single-line label text.
 * @param limit - maximum output characters, including the ellipsis.
 * @returns the original text when it fits, otherwise a middle-shortened form.
 */
function compactMiddleText(text: string, limit: number): string {
  if (limit <= 0) return ''
  if (text.length <= limit) return text
  if (limit === 1) return '…'
  const available = limit - 1
  const head = Math.ceil(available / 2)
  const tail = available - head
  return `${text.slice(0, head)}…${text.slice(text.length - tail)}`
}

interface ToolActivity {
  readonly displayName: string
  readonly workingLabel: string
}

function parseMcpToolName(name: string): { server: string; tool: string } | undefined {
  if (!name.startsWith('mcp__')) return undefined
  const rest = name.slice('mcp__'.length)
  const separator = rest.indexOf('__')
  if (separator <= 0 || separator + 2 >= rest.length) return undefined
  return { server: rest.slice(0, separator), tool: rest.slice(separator + 2) }
}

function connectorDisplayName(server: string): string {
  return CONNECTOR_CATALOG.find(connector => connector.id === server)?.name ?? server
}

function toolActivity(name: string, rawArguments = ''): ToolActivity {
  const parsed = parseMcpToolName(name)
  if (parsed !== undefined) {
    const connector = connectorDisplayName(parsed.server)
    if (parsed.tool === 'load_tools') {
      return {
        displayName: `${connector} MCP · load tools`,
        workingLabel: `Loading ${connector} MCP tools…`,
      }
    }
    return {
      displayName: `${connector} MCP · ${parsed.tool}`,
      workingLabel: `Contacting ${connector} MCP server (${parsed.tool})…`,
    }
  }
  const detail = compactText(previewToolArguments(rawArguments), 80)
  return {
    displayName: name,
    workingLabel: detail === '' ? `Running ${name}…` : `Running ${name} (${detail})…`,
  }
}

function pasteBalanced(text: string): boolean {
  let depth = 0
  let inString = false
  let escaped = false
  for (const char of text) {
    if (inString) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') inString = false
      continue
    }
    if (char === '"') {
      inString = true
      continue
    }
    if (char === '{') depth += 1
    else if (char === '[') depth += 1
    else if (char === '}' || char === ']') depth -= 1
  }
  return depth <= 0 && !inString
}

function pasteBlockComplete(text: string): boolean {
  const trimmed = text.trim()
  if (trimmed.startsWith('```')) return trimmed.slice(3).includes('```')
  return pasteBalanced(text)
}

function startsPasteBlock(line: string): boolean {
  const trimmed = line.trim()
  if (trimmed.startsWith('```')) return true
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) return true
  return false
}

interface PendingLine {
  handle(line: string): void
  abort(): void
}

interface ModelInfoCache {
  readonly value: LlmResolvedModelInfo
}

interface ActiveSpan {
  end(status?: 'ok' | 'error' | 'cancelled', extraAttrs?: Readonly<Record<string, string | number | boolean>>): void
}

/**
 * Drive one interactive terminal session over the core Agent API.
 * Use {@link run} once; it resolves after shutdown completes.
 */
export class TuiApp {
  private readonly ctx: Context
  private readonly input: LineInput
  private readonly output: TuiOutput
  private readonly palette: Palette
  private readonly options: TuiAppOptions
  private handle: AgentHandle | undefined
  private agent: Agent | undefined
  private phase: Phase = 'starting'
  private traceEnabled: boolean
  private mode: TaskMode
  private step = 1
  private markdown: MarkdownStream
  private readonly contextRam = new ContextRam()
  private readonly traceRecorder: TraceRecorder | undefined
  private readonly modelWake: ModelWakeProbe | undefined
  private readonly wakePollMs: number
  private wakeTimer: ReturnType<typeof setInterval> | undefined
  private wakeStartedAt: number | undefined
  private wakeModel: string | undefined
  private wakeResolved = false
  private wakeProbeInFlight = false
  private turnWakeMs: number | undefined
  private readonly recentSpans: TraceSpan[] = []
  private spanCounter = 0
  private sessionTitleValue: string | undefined
  private announcedTitle: string | undefined
  private activeTurnStatus: 'ok' | 'error' = 'ok'
  private stepSpan: ActiveSpan | undefined
  private compactionSpan: ActiveSpan | undefined
  private readonly toolSpans = new Map<string, ActiveSpan>()
  private turnAnswerText = ''
  private readonly turnSourceUrls = new Set<string>()
  private modeRestriction: (() => void) | undefined
  private atLineStart = true
  private streamPhase: 'none' | 'reasoning' | 'text' = 'none'
  private streamedText = false
  private turnErrorReported = false
  private pendingLine: PendingLine | undefined
  private backgroundTurnActive = false
  private readonly activeSubagents = new Map<string, {
    readonly id: string
    readonly startedAt: number
    name?: string
    label?: string
  }>()
  private readonly cataloguedSubagents = new Map<string, { readonly name: string; readonly label: string }>()
  private subagentTimer: ReturnType<typeof setInterval> | undefined
  private subagentFrame = 0
  private subagentClock = 0
  private modelPullController: AbortController | undefined
  private connectorController: AbortController | undefined
  private selectorCancel: (() => void) | undefined
  private lastTerminalObservation: string | undefined
  private pasteBuffer: string[] | undefined
  private readonly toolNames = new Map<string, string>()
  private readonly toolLabels = new Map<string, string>()
  private readonly streamToolNames = new Map<string, string>()
  private readonly modelInfoCache = new Map<string, ModelInfoCache>()
  private work: {
    startedAt: number
    frame: number
    timer: ReturnType<typeof setInterval> | undefined
    baseLabel: string
    label: string
    drawn: boolean
  } | undefined
  private rootListeners: Array<() => void> = []
  private agentListeners: Array<() => void> = []
  private exitResolve: (() => void) | undefined
  private readonly exited = new Promise<void>((resolve) => { this.exitResolve = resolve })

  constructor(options: TuiAppOptions) {
    this.options = options
    this.ctx = options.ctx
    this.input = options.input
    this.output = options.output
    this.palette = options.palette
    this.traceEnabled = options.trace !== false
    this.mode = options.initialMode ?? DEFAULT_TASK_MODE
    this.markdown = createMarkdownStream(this.palette)
    this.traceRecorder = options.traceRecorder
    this.modelWake = options.modelWake
    this.wakePollMs = options.wakePollMs ?? 350
    this.ctx.inject(['systemPrompt'], (inner) => {
      inner.systemPrompt.context({
        name: 'mice:subagent-findings',
        order: inner.systemPrompt.getContextOrder('PLUGIN_CLIS') + 10,
        interpolate: false,
        text: assemble => this.subagentRuntimeContext(assemble.session),
      })
      inner.systemPrompt.context({
        name: 'mice:working-memory',
        order: inner.systemPrompt.getContextOrder('PLUGIN_CLIS') + 5,
        interpolate: false,
        text: assemble => this.workingMemoryContext(assemble.session),
      })
    })
  }

  /**
   * Attach the initial Agent, print the banner, optionally run the first
   * prompt, and wait until the user exits or input closes.
   * @returns fulfillment after shutdown has flushed and disposed the Agent.
   */
  async run(): Promise<void> {
    this.rootListeners = [
      this.input.onLine((line) => { this.handleLine(line) }),
      this.input.onInterrupt(() => { this.handleInterrupt() }),
      this.input.onClose(() => { if (this.phase !== 'exiting') void this.shutdown(0) }),
      this.ctx.on('approval/request', (request, next) => this.handleApproval(request, next)),
      this.ctx.on('subagent/start', (info) => { this.handleSubagentStart(info) }),
      this.ctx.on('subagent/end', (info) => { this.handleSubagentEnd(info) }),
    ]
    try {
      if (!await this.offerInitialModelDownload()) {
        await this.shutdown(0)
        return
      }
      const handle = await this.options.openAgent(this.options.resumeSessionId)
      this.attachHandle(handle)
      this.phase = 'idle'
      await this.showBanner(this.options.resumeSessionId !== undefined)
      const prompt = this.options.initialPrompt
      if (prompt !== undefined && prompt.trim() !== '') {
        await this.runTurn(prompt)
      } else {
        this.prompt()
      }
      await this.exited
    } finally {
      this.disposeRootListeners()
    }
  }

  private async offerInitialModelDownload(): Promise<boolean> {
    const llm = this.options.llm
    if (llm === undefined || llm.pullModel === undefined) return true
    if (this.options.resumeSessionId !== undefined || this.output.isTTY !== true) return true
    let installed
    try {
      installed = await llm.listModels('local')
    } catch (_modelListUnavailable) {
      // Let the normal Agent/model-start error path report an unavailable local server.
      return true
    }
    if (installed.length > 0) return true
    const ramGB = Math.round(totalmem() / (1024 ** 3))
    const option = recommendDownloadableModel(DOWNLOADABLE_MODEL_OPTIONS, ramGB)
    if (option === undefined) return true
    const fit = downloadableModelFit(option, ramGB)
    const fitLabel = fit === 'comfortable'
      ? this.palette.green(`fits comfortably in ${ramGB} GB RAM`)
      : this.palette.yellow(`tight fit in ${ramGB} GB RAM`)
    this.write(`  ${this.palette.yellow('no local Ollama models installed')} ${this.palette.dim('· Mice can download one through Ollama for you')}\n`)
    this.write(`  ${this.palette.cyan('Recommended')} ${this.palette.bold(option.tag)} ${this.palette.dim(`· ${option.sizeGB.toFixed(1)} GB · ${option.note} ·`)} ${fitLabel}\n`)
    const answer = await this.askUserLine(`Download ${option.tag} through Mice now? [Y/n] `)
    if (answer === undefined) return false
    const normalized = answer.trim().toLowerCase()
    if (normalized !== '' && normalized !== 'y' && normalized !== 'yes') {
      this.write(`  No model downloaded. Later run ${this.palette.cyan(`mice models use ${option.tag}`)} or ${this.palette.cyan(`/models use ${option.tag}`)}; browse ${this.palette.cyan('mice models guide')}.\n`)
      return false
    }
    const controller = new AbortController()
    this.modelPullController = controller
    this.phase = 'downloading'
    this.startWork(`Downloading ${option.tag}…`)
    try {
      await llm.pullModel(option.tag, (progress) => {
        if (this.work !== undefined) this.work.label = this.downloadLabel(option.tag, progress)
      }, controller.signal)
    } catch (error: unknown) {
      if (controller.signal.aborted) {
        this.write(`  ${this.palette.yellow('!')} ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim('· download cancelled')}\n`)
        return false
      }
      throw error
    } finally {
      this.clearWork()
      this.modelPullController = undefined
      this.phase = 'starting'
    }
    if (this.options.persistModelSelection !== undefined) await this.options.persistModelSelection(option.tag)
    this.options.setDefaultModel?.(option.tag)
    this.write(`  ${this.palette.green('✓')} ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim('·')} downloaded ${option.tag} through Mice\n`)
    return true
  }

  private requireAgent(): Agent {
    if (this.agent === undefined) throw new Error('no active Agent')
    return this.agent
  }

  private attachHandle(handle: AgentHandle): void {
    this.handle = handle
    this.agent = handle.agent
    const agent = handle.agent
    this.toolNames.clear()
    this.toolLabels.clear()
    this.streamToolNames.clear()
    this.contextRam.reset()
    if (agent.session.snapshotEvents().length > 0) this.contextRam.updateFromSession(agent.session)
    this.sessionTitleValue = this.options.sessionTitle?.get(agent.session)?.title
    this.announcedTitle = this.sessionTitleValue
    this.activeSubagents.clear()
    this.cataloguedSubagents.clear()
    this.stopSubagentTimer()
    this.agentListeners = [
      this.ctx.on('agent/assistant-stream', ({ agent: subject, frame }) => {
        if (subject === agent) this.handleStreamFrame(frame)
      }),
      this.ctx.on('session/event', (session, event) => {
        if (session === agent.session) this.handleSessionEvent(event)
      }),
      this.ctx.on('agent/error', ({ agent: subject, error }) => {
        if (subject === agent) this.reportError(error)
      }),
    ]
    this.modeRestriction = undefined
    this.applyTaskMode()
  }

  private toolControl(): ToolControl | undefined {
    if (this.options.tools !== undefined) return this.options.tools
    const agent = this.agent
    if (agent === undefined || agent.ctx.get('tools') === undefined) return undefined
    const tools = agent.ctx.tools
    return {
      getAll: () => tools.getAll(agent),
      restrict: filter => tools.restrict(filter),
    }
  }

  private applyTaskMode(): void {
    this.modeRestriction?.()
    this.modeRestriction = undefined
    if (this.mode === 'coding') return
    const control = this.toolControl()
    if (control === undefined) throw new Error(`task mode "${this.mode}" requires the tools service`)
    const visible = control.getAll().map(tool => tool.name)
    const deny = taskModeDeniedTools(this.mode, visible)
    if (deny.length > 0) this.modeRestriction = control.restrict({ deny })
  }

  private disposeAgentListeners(): void {
    for (const stop of this.agentListeners.splice(0)) stop()
  }

  private disposeRootListeners(): void {
    for (const stop of this.rootListeners.splice(0)) stop()
  }

  private write(text: string): void {
    if (text === '') return
    this.output.write(text)
    this.atLineStart = text.endsWith('\n')
  }

  private ensureNewline(): void {
    if (!this.atLineStart) this.write('\n')
  }

  private prompt(): void {
    if (this.phase !== 'idle') return
    this.input.setPrompt(this.promptText())
    this.input.prompt()
    if (this.activeSubagents.size > 0) this.startSubagentTimer()
    else this.stopSubagentTimer()
  }

  private promptText(): string {
    const base = `${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim('›')} `
    if (this.activeSubagents.size === 0) return base
    const glyphs = ['✻', '✽', '✶', '✳', '✢']
    const glyph = String(glyphs[this.subagentFrame % glyphs.length])
    const elapsed = Math.max(0, Math.floor((Date.now() - this.subagentClock) / 1000))
    const detail = compactText(this.subagentDisplayNames(), 36)
    const count = this.activeSubagents.size
    return `${this.palette.cyan(glyph)} ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim(`· ${count} subagent${count === 1 ? '' : 's'} working`)} ${this.palette.dim(`(${detail}) · ${elapsed}s`)} ${this.palette.dim('›')} `
  }

  private subagentDisplayNames(): string {
    return [...this.activeSubagents.values()]
      .map(item => item.name ?? item.id)
      .join(', ')
  }

  private workingMemoryContext(session: Session | undefined): string {
    if (session === undefined || this.agent === undefined || session !== this.agent.session) return ''
    const parts: string[] = []
    if (this.lastTerminalObservation !== undefined) {
      const observation = this.lastTerminalObservation.trim()
      const bounded = observation.length > TERMINAL_OBSERVATION_CHARS
        ? `${observation.slice(0, TERMINAL_OBSERVATION_CHARS - 1)}…`
        : observation
      parts.push(`<mice-terminal-observation>\n${bounded}\n</mice-terminal-observation>`)
    }
    const rendered = this.contextRam.render().trim()
    if (rendered !== '') parts.push(rendered)
    return parts.join('\n')
  }

  private subagentRuntimeContext(session: Session | undefined): string {
    if (session === undefined || this.agent === undefined || session !== this.agent.session) return ''
    const parts: string[] = []
    if (this.activeSubagents.size > 0) {
      parts.push(`Active background subagents (results arrive automatically; do not poll job_list or job_output): ${compactText(this.subagentDisplayNames(), 80)}`)
    }
    const findings = this.contextRam.snapshot().subagents
    if (findings.length > 0) {
      parts.push(`Recent completed subagent findings (do not poll jobs for them):\n${findings.join('\n')}`)
    }
    return parts.length === 0 ? '' : `<mice-subagents>\n${parts.join('\n')}\n</mice-subagents>`
  }

  private startSubagentTimer(): void {
    if (this.subagentTimer !== undefined) return
    const timer = setInterval(() => {
      if (this.phase !== 'idle') return
      this.subagentFrame = (this.subagentFrame + 1) % 5
      this.input.setPrompt(this.promptText())
      this.input.prompt(true)
    }, 250)
    timer.unref?.()
    this.subagentTimer = timer
  }

  private stopSubagentTimer(): void {
    if (this.subagentTimer === undefined) return
    clearInterval(this.subagentTimer)
    this.subagentTimer = undefined
  }

  private refreshSubagentPrompt(): void {
    if (this.work !== undefined) {
      this.work.label = this.withSubagentActivity(this.work.baseLabel)
      if (this.phase === 'running' && this.output.isTTY === true) this.drawWork()
    }
    if (this.phase !== 'idle') return
    this.input.setPrompt(this.promptText())
    this.input.prompt(true)
    if (this.activeSubagents.size > 0) this.startSubagentTimer()
    else this.stopSubagentTimer()
  }

  private withSubagentActivity(label: string): string {
    if (this.activeSubagents.size === 0) return label
    const count = this.activeSubagents.size
    return `${label} · ${count} subagent${count === 1 ? '' : 's'} working (${compactText(this.subagentDisplayNames(), 36)})`
  }

  private handleSubagentStart(info: SubagentRunInfo): void {
    if (this.agent === undefined || info.parentSessionId !== this.agent.session.id) return
    const id = String(info.id)
    const known = this.cataloguedSubagents.get(id)
    const active = {
      id,
      startedAt: Date.now(),
      ...(known === undefined ? {} : { name: known.name, label: known.label }),
    }
    this.activeSubagents.set(String(info.runId), active)
    this.subagentFrame = 0
    this.subagentClock = Math.min(...[...this.activeSubagents.values()].map(item => item.startedAt))
    this.refreshSubagentPrompt()
  }

  private handleSubagentEnd(info: SubagentRunEndInfo): void {
    if (this.agent === undefined || info.parentSessionId !== this.agent.session.id) return
    const key = String(info.runId)
    const active = this.activeSubagents.get(key)
    const id = String(info.id)
    const known = this.cataloguedSubagents.get(id)
    const name = active?.name ?? known?.name ?? id
    const label = active?.label ?? known?.label
    this.activeSubagents.delete(key)
    if (this.activeSubagents.size === 0) this.stopSubagentTimer()
    else this.subagentClock = Math.min(...[...this.activeSubagents.values()].map(item => item.startedAt))
    this.clearWork()
    if (this.phase !== 'exiting') {
      this.ensureNewline()
      const mark = info.stopReason === 'completed' ? this.palette.green('✓') : this.palette.yellow('!')
      this.write(`  ${mark} ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim('· subagent')} ${this.palette.cyan(name)} ${this.palette.dim(`finished (${info.stopReason})${label === undefined ? '' : ` · ${label}`}`)}\n`)
      const output = info.lastAssistantMessage === undefined
        ? ''
        : extractTextContent(info.lastAssistantMessage).trim()
      if (output !== '') {
        const shown = output.length > 6000 ? `${output.slice(0, 5990)}…` : output
        this.write(`${this.palette.cyan('▸')} ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim(`· ${name}`)}\n`)
        const formatted = formatMarkdownText(shown, this.palette)
        this.write(formatted.endsWith('\n') ? formatted : `${formatted}\n`)
      }
      if (this.phase === 'running' && this.work === undefined) this.startWork(this.thinkingLabel())
      else if (this.phase === 'idle') this.refreshSubagentPrompt()
    }
  }

  private async showBanner(resumed: boolean): Promise<void> {
    const agent = this.requireAgent()
    const selection = agent.model.current()
    const provider = selection?.provider ?? 'local'
    const model = selection?.model ?? 'unknown'
    const info = await this.getModelInfo(provider, model)
    const toolCount = this.toolControl()?.getAll().length
    const title = this.sessionTitleValue ?? this.options.sessionTitle?.get(agent.session)?.title
    if (title !== undefined) {
      this.sessionTitleValue = title
      this.announcedTitle = title
    }
    this.write(renderBanner({
      model,
      provider,
      contextWindow: info?.context?.contextWindow,
      cwd: this.agentCwd(agent),
      sessionId: agent.session.id,
      ...(title === undefined ? {} : { title }),
      resumed,
      taskMode: this.mode,
      toolCount,
    }, this.palette, {
      ...(this.output.columns === undefined ? {} : { columns: this.output.columns }),
      ...(process.env.HOME === undefined ? {} : { homeDirectory: process.env.HOME }),
    }))
    if (resumed) this.renderHistory(agent.session)
  }

  private agentCwd(agent: Agent): string {
    return agent.session.header.cwd ?? process.cwd()
  }

  private renderHistory(session: Session): void {
    const lines: string[] = []
    for (const event of session.snapshotEvents()) {
      if (event.type === 'user/message' && event.data.source.kind === 'user') {
        const text = compactText(stripMarkdown(extractTextContent(event.data.content)), 120)
        if (text !== '') lines.push(`${this.palette.cyan('you')}  ${text}`)
      } else if (event.type === 'assistant/message') {
        const text = compactText(stripMarkdown(extractTextContent(event.data.message.content)), 160)
        if (text !== '') lines.push(`${this.palette.green('mice')} ${text}`)
      }
    }
    if (lines.length === 0) return
    this.write(`${this.palette.dim('Recent conversation')}\n${lines.slice(-6).map(line => `  ${line}`).join('\n')}\n\n`)
  }

  private async getModelInfo(provider: string, model: string): Promise<LlmResolvedModelInfo | undefined> {
    const key = `${provider}/${model}`
    const cached = this.modelInfoCache.get(key)
    if (cached !== undefined) return cached.value
    if (this.options.llm === undefined) return undefined
    try {
      const value = await this.options.llm.resolveModelInfo(provider, model)
      this.modelInfoCache.set(key, { value })
      return value
    } catch (resolveError: unknown) {
      void resolveError
      return undefined
    }
  }

  private handleLine(line: string): void {
    if (this.phase === 'exiting') return
    if (this.pendingLine !== undefined) {
      const pending = this.pendingLine
      this.pendingLine = undefined
      this.atLineStart = true
      if (this.phase === 'asking') this.phase = 'running'
      pending.handle(line)
      return
    }
    if (this.phase !== 'idle') {
      if (line.trim() !== '') {
        this.ensureNewline()
        let status = 'agent is running — Ctrl-C cancels'
        if (this.phase === 'downloading') status = 'downloading model — Ctrl-C cancels'
        else if (this.phase === 'deleting') status = 'deleting model — Ctrl-C cancels'
        else if (this.phase === 'connecting') status = 'connecting tool — Ctrl-C cancels'
        else if (this.phase === 'selecting') status = 'selecting an option — use ↑/↓ and Enter'
        this.write(`  ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim(`· ${status}`)}\n`)
      }
      return
    }
    if (this.pasteBuffer !== undefined) {
      const next = [...this.pasteBuffer, line]
      const joined = next.join('\n')
      if (!pasteBlockComplete(joined)) {
        this.pasteBuffer = next
        this.input.setPrompt(`${this.palette.cyan('…')} `)
        this.input.prompt()
        return
      }
      this.pasteBuffer = undefined
      this.atLineStart = true
      const full = joined.trim()
      if (full.startsWith('/')) void this.handleSlash(full)
      else void this.runTurn(full)
      return
    }
    const trimmed = line.trim()
    if (trimmed === '') {
      this.prompt()
      return
    }
    this.atLineStart = true
    if (startsPasteBlock(line) && !pasteBlockComplete(line)) {
      this.pasteBuffer = [line]
      this.input.setPrompt(`${this.palette.cyan('…')} `)
      this.input.prompt()
      return
    }
    if (trimmed.startsWith('/')) {
      void this.handleSlash(trimmed)
    } else {
      void this.runTurn(trimmed)
    }
  }

  private handleInterrupt(): void {
    if (this.phase === 'exiting') return
    this.input.clearInput()
    if (this.pasteBuffer !== undefined) {
      this.pasteBuffer = undefined
      this.ensureNewline()
      this.write(`${this.palette.dim('^C')}\n`)
      this.prompt()
      return
    }
    if (this.phase === 'selecting') {
      this.selectorCancel?.()
      return
    }
    if (this.phase === 'downloading') {
      this.clearWork()
      this.ensureNewline()
      this.write(`${this.palette.dim('^C cancelling download')}\n`)
      this.modelPullController?.abort()
      return
    }
    if (this.phase === 'deleting') {
      this.clearWork()
      this.ensureNewline()
      this.write(`${this.palette.dim('^C cancelling deletion')}\n`)
      this.modelPullController?.abort()
      return
    }
    if (this.phase === 'connecting') {
      this.clearWork()
      this.ensureNewline()
      this.write(`${this.palette.dim('^C cancelling connector')}\n`)
      this.connectorController?.abort()
      return
    }
    if (this.phase === 'running' || this.phase === 'asking') {
      this.clearWork()
      this.ensureNewline()
      this.write(`${this.palette.dim('^C cancelling')}\n`)
      this.agent?.cancel({ kind: 'user' })
      this.pendingLine?.abort()
      return
    }
    this.ensureNewline()
    this.write(`${this.palette.dim('^C')}\n`)
    this.prompt()
  }

  private async runTurn(input: string): Promise<void> {
    const agent = this.agent
    const text = input.trim()
    if (agent === undefined || text === '' || this.phase !== 'idle') return
    this.phase = 'running'
    this.turnErrorReported = false
    this.streamPhase = 'none'
    this.streamedText = false
    this.step = 1
    this.markdown = createMarkdownStream(this.palette)
    this.toolNames.clear()
    this.toolLabels.clear()
    this.streamToolNames.clear()
    this.turnAnswerText = ''
    this.turnSourceUrls.clear()
    this.turnWakeMs = undefined
    this.stopWakePolling()
    this.wakeStartedAt = undefined
    this.wakeModel = undefined
    this.wakeResolved = false
    this.activeTurnStatus = 'ok'
    const turnStartedAt = Date.now()
    const turnSpan = this.beginSpan('turn', 'turn', { taskChars: text.length })
    let memoryPrefix = ''
    if (this.options.memory !== undefined && text.trim() !== '') {
      const recallSpan = this.beginSpan('memory', 'recall', { promptChars: text.length })
      try {
        memoryPrefix = await this.options.memory.recallForPrompt(text, this.agentCwd(agent))
        recallSpan.end('ok', { chars: memoryPrefix.length, recalled: memoryPrefix === '' ? 0 : 1 })
      } catch (_memoryRecallFailed) {
        // A damaged memory database must not block the user's turn; continue without recall.
        recallSpan.end('error')
      }
      if (memoryPrefix !== '') this.write(`  ${this.palette.dim('↺ recalled saved memory')}\n`)
    }
    this.startWork(this.thinkingLabel())
    const wakeSelection = agent.model.current()
    const wakeModelName = wakeSelection?.model
    if (this.modelWake !== undefined && wakeModelName !== undefined) {
      let awake: boolean | undefined
      try {
        awake = await this.modelWake.isAwake(wakeModelName)
      } catch (_wakeProbeFailed) {
        awake = undefined
      }
      if (awake === false) this.beginWake(wakeModelName, turnStartedAt)
      else if (awake === true) this.turnWakeMs = 0
    }
    let promptText = text
    const pastedMcp = extractMcpPaste(text)
    if (pastedMcp !== undefined && this.options.mcp !== undefined) {
      this.startWork('Registering MCP server plugin…')
      const remaining = text.replace(pastedMcp, '[pasted MCP configuration]').trim()
      try {
        const summary = await this.options.mcp.addFromPasted(pastedMcp)
        this.clearWork()
        this.write(`${this.palette.green('✓')} ${summary}\n`)
        promptText = `Mice already registered the pasted MCP configuration automatically as profile plugin row(s): ${summary} Do not call add_mcp_server for it again. Reply briefly confirming the plugin was added and that its tools appear as mcp__<serverName>__<tool> in the next turn.${remaining === '' ? '' : ` User request: ${remaining}`}`
      } catch (error: unknown) {
        this.clearWork()
        this.write(`  ${this.palette.red('✗')} ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim('· error')} ${errorMessage(error)}\n`)
        promptText = `The pasted MCP configuration could not be registered automatically: ${errorMessage(error)}. Explain the problem briefly.${remaining === '' ? '' : ` User request: ${remaining}`}`
      }
      this.startWork(this.thinkingLabel())
    }
    const contextSpan = this.beginSpan('context', 'context-ram')
    this.contextRam.updateFromSession(agent.session)
    this.contextRam.setTask(pastedMcp === undefined ? text : text.replace(pastedMcp, '[pasted MCP configuration]'))
    this.contextRam.setMemory(memoryPrefix)
    contextSpan.end('ok', { chars: this.contextRam.render().length })
    try {
      agent.followup(createUserMessage({
        content: [{ type: 'text', text: promptText }],
        source: { kind: 'user' },
      }))
      await agent.whenIdle()
      await this.options.sessions.flush(agent.session)
    } catch (error: unknown) {
      this.activeTurnStatus = 'error'
      this.reportError(error)
    } finally {
      this.flushText()
      this.clearWork()
      this.endOpenSpans(this.activeTurnStatus)
      if (this.streamPhase !== 'none') {
        this.ensureNewline()
        this.streamPhase = 'none'
      }
      let cited: boolean | undefined
      if (this.turnSourceUrls.size > 0) {
        cited = this.turnAnswerCitesSources()
        if (cited === false) this.write(`  ${this.palette.dim('note: answer did not cite a search source URL')}\n`)
      }
      turnSpan.end(this.activeTurnStatus, {
        steps: this.step,
        ...(this.turnWakeMs === undefined ? {} : { wakeMs: this.turnWakeMs }),
        ...(this.turnSourceUrls.size === 0 ? {} : { sources: this.turnSourceUrls.size, cited: cited === true }),
      })
      this.stopWakePolling()
      this.wakeStartedAt = undefined
      this.wakeModel = undefined
      this.wakeResolved = false
      this.pendingLine = undefined
      this.announcePendingTitle()
      this.lastTerminalObservation = undefined
      if (!this.isExiting()) {
        this.phase = 'idle'
        this.prompt()
      }
    }
  }

  private announcePendingTitle(): void {
    const title = this.sessionTitleValue
    if (title === undefined || title === this.announcedTitle) return
    this.announcedTitle = title
    this.ensureNewline()
    this.write(`  ${this.palette.dim('session')} ${this.palette.bold(title)}\n`)
  }

  private beginBackgroundTurn(): void {
    const agent = this.agent
    if (agent === undefined || this.phase !== 'idle') return
    this.phase = 'running'
    this.backgroundTurnActive = true
    this.turnErrorReported = false
    this.streamPhase = 'none'
    this.streamedText = false
    this.step = 1
    this.markdown = createMarkdownStream(this.palette)
    this.toolNames.clear()
    this.toolLabels.clear()
    this.streamToolNames.clear()
    this.turnAnswerText = ''
    this.turnSourceUrls.clear()
    this.turnWakeMs = undefined
    this.activeTurnStatus = 'ok'
    this.ensureNewline()
    this.startWork(this.thinkingLabel())
    void this.trackBackgroundTurn(agent)
  }

  private async trackBackgroundTurn(agent: Agent): Promise<void> {
    try {
      await agent.whenIdle()
      await this.options.sessions.flush(agent.session)
    } catch (error: unknown) {
      this.activeTurnStatus = 'error'
      this.reportError(error)
    }
    if (!this.backgroundTurnActive || this.phase === 'exiting') return
    this.backgroundTurnActive = false
    this.flushText()
    this.clearWork()
    this.endOpenSpans(this.activeTurnStatus)
    if (this.streamPhase !== 'none') {
      this.ensureNewline()
      this.streamPhase = 'none'
    }
    this.pendingLine = undefined
    this.announcePendingTitle()
    if (!this.isExiting()) {
      this.phase = 'idle'
      this.prompt()
    }
  }

  private turnAnswerCitesSources(): boolean {
    const answer = this.turnAnswerText
    if (answer.trim() === '') return false
    for (const url of this.turnSourceUrls) {
      const trimmed = url.replace(/[),.;]+$/u, '')
      if (answer.includes(trimmed)) return true
    }
    return /\[[^\]]+\]\(https?:\/\/[^)]+\)/u.test(answer)
  }

  private collectSourceUrls(text: string): void {
    const matches = text.matchAll(/https?:\/\/[^\s)\]>]+/gu)
    for (const match of matches) {
      const url = match[0].replace(/[),.;]+$/u, '')
      if (url !== '') this.turnSourceUrls.add(url)
    }
  }

  private isExiting(): boolean {
    return this.phase === 'exiting'
  }

  private beginSpan(kind: TraceSpanKind, name: string, attrs?: Readonly<Record<string, string | number | boolean>>): ActiveSpan {
    const startedAt = Date.now()
    const traceId = this.agent === undefined ? 'session' : String(this.agent.session.id)
    const spanId = `span-${++this.spanCounter}`
    let finished = false
    return {
      end: (status = 'ok', extraAttrs = {}) => {
        if (finished) return
        finished = true
        const endedAt = Date.now()
        const combined = { ...attrs, ...extraAttrs }
        const span: TraceSpan = {
          traceId,
          spanId,
          kind,
          name,
          startedAt,
          endedAt,
          durationMs: Math.max(0, endedAt - startedAt),
          status,
          ...(Object.keys(combined).length === 0 ? {} : { attrs: combined }),
        }
        this.recentSpans.push(span)
        if (this.recentSpans.length > 200) this.recentSpans.splice(0, this.recentSpans.length - 200)
        const pending = this.traceRecorder?.record(span)
        if (pending !== undefined) void pending.catch(() => undefined)
      },
    }
  }

  private endOpenSpans(status: 'ok' | 'error' | 'cancelled'): void {
    this.stepSpan?.end(status)
    this.stepSpan = undefined
    this.compactionSpan?.end(status)
    this.compactionSpan = undefined
    for (const span of this.toolSpans.values()) span.end(status)
    this.toolSpans.clear()
  }

  private beginWake(model: string, startedAt: number): void {
    this.stopWakePolling()
    this.wakeModel = model
    this.wakeStartedAt = startedAt
    this.wakeResolved = false
    this.startWork(`Waking ${model}…`, startedAt)
    const timer = setInterval(() => { void this.pollWake() }, this.wakePollMs)
    timer.unref?.()
    this.wakeTimer = timer
  }

  private async pollWake(): Promise<void> {
    if (this.modelWake === undefined || this.wakeModel === undefined || this.wakeResolved || this.wakeProbeInFlight) return
    this.wakeProbeInFlight = true
    let awake: boolean | undefined
    try {
      awake = await this.modelWake.isAwake(this.wakeModel)
    } catch (_wakeProbeFailed) {
      // Keep the wake phase visible until the response starts or the turn ends.
    } finally {
      this.wakeProbeInFlight = false
    }
    if (awake === true) this.finishWake(true)
  }

  private finishWake(resumeWork: boolean): void {
    if (this.wakeResolved || this.wakeModel === undefined || this.wakeStartedAt === undefined) return
    this.wakeResolved = true
    this.stopWakePolling()
    const elapsed = Math.max(0, Date.now() - this.wakeStartedAt)
    this.turnWakeMs = elapsed
    const model = this.wakeModel
    this.clearWork()
    this.ensureNewline()
    this.write(`  ${this.palette.green('✓')} ${model} awake in ${formatDuration(elapsed)}\n`)
    if (resumeWork && this.phase === 'running') this.startWork(this.thinkingLabel())
  }

  private stopWakePolling(): void {
    if (this.wakeTimer !== undefined) {
      clearInterval(this.wakeTimer)
      this.wakeTimer = undefined
    }
  }

  /**
   * Draw one transient activity line while no streamed output is on screen.
   * @param label - current phase label such as Thinking or Running bash.
   * @param startedAt - optional epoch start used by elapsed-time rendering.
   */
  private startWork(label: string, startedAt: number = Date.now()): void {
    this.clearWork()
    const tty = this.output.isTTY === true
    this.work = {
      startedAt,
      frame: 0,
      timer: undefined,
      baseLabel: label,
      label: this.withSubagentActivity(label),
      drawn: false,
    }
    if (tty) {
      const timer = setInterval(() => { this.drawWork() }, 120)
      timer.unref?.()
      this.work.timer = timer
      this.drawWork()
      return
    }
    this.output.write(`  ${this.palette.cyan('✻')} ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim('·')} ${this.work.label}\n`)
    this.atLineStart = true
    this.work.drawn = true
  }

  private drawWork(): void {
    const work = this.work
    if (work === undefined) return
    if (this.output.isTTY !== true) return
    const frames = ['✻', '✽', '✶', '✳', '✢']
    const glyph = frames[work.frame] ?? '✻'
    work.frame = (work.frame + 1) % frames.length
    const elapsed = Math.max(0, Math.floor((Date.now() - work.startedAt) / 1000))
    const timing = ` · ${elapsed}s`
    const columns = this.output.columns
    // Keep the redraw within one terminal row: a wrapped line would make
    // carriage-return redraws leave older frames stranded on screen.
    const label = columns === undefined
      ? work.label
      : compactMiddleText(work.label, Math.max(1, columns - 11 - timing.length - 1))
    const line = `  ${this.palette.cyan(glyph)} ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim('·')} ${this.palette.dim(label)}${this.palette.dim(timing)}`
    this.output.write(`\r\x1b[2K${line}`)
    this.atLineStart = false
    work.drawn = true
  }

  private clearWork(): void {
    const work = this.work
    if (work === undefined) return
    this.work = undefined
    if (work.timer !== undefined) clearInterval(work.timer)
    if (this.output.isTTY === true && work.drawn) {
      this.output.write('\r\x1b[2K')
      this.atLineStart = true
    }
  }

  private thinkingLabel(): string {
    return this.step > 1 ? `Thinking… (step ${this.step})` : 'Thinking…'
  }

  private flushText(): void {
    const formatted = this.markdown.flush()
    if (formatted !== '') this.write(formatted)
  }

  private reportError(error: unknown): void {
    this.turnErrorReported = true
    this.activeTurnStatus = 'error'
    this.flushText()
    this.clearWork()
    this.ensureNewline()
    this.write(`${this.palette.red('✗')} ${errorMessage(error)}\n`)
  }

  private handleStreamFrame(frame: AssistantStreamFrame): void {
    switch (frame.type) {
      case 'start':
        this.streamPhase = 'none'
        this.streamedText = false
        this.streamToolNames.clear()
        this.markdown = createMarkdownStream(this.palette)
        return
      case 'end':
        this.flushText()
        if (this.streamPhase !== 'none') {
          this.ensureNewline()
          this.streamPhase = 'none'
        }
        if (this.phase === 'running' && this.work === undefined) this.startWork(this.thinkingLabel())
        return
      case 'chunk':
        this.handleChunk(frame.chunk)
        return
    }
  }

  private handleChunk(chunk: Extract<AssistantStreamFrame, { type: 'chunk' }>['chunk']): void {
    if (!this.wakeResolved && this.wakeStartedAt !== undefined) this.finishWake(false)
    switch (chunk.type) {
      case 'text-delta': {
        if (chunk.text === '') return
        this.clearWork()
        if (this.streamPhase !== 'text') {
          if (this.streamPhase === 'reasoning') {
            this.ensureNewline()
            this.write('\n')
          }
          this.streamPhase = 'text'
          this.streamedText = true
          this.ensureNewline()
          this.write(`${this.palette.cyan('▸')} ${this.palette.bold(this.palette.cyan('mice'))}\n`)
        }
        this.turnAnswerText += chunk.text
        const formatted = this.markdown.push(chunk.text)
        if (formatted !== '') this.write(formatted)
        return
      }
      case 'reasoning-delta': {
        if (chunk.text === '') return
        this.clearWork()
        if (this.streamPhase !== 'reasoning') {
          if (this.streamPhase === 'text') {
            this.flushText()
            this.ensureNewline()
          }
          this.streamPhase = 'reasoning'
          this.ensureNewline()
          this.write(`${this.palette.cyan('▸')} ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim('· thinking')}\n`)
        }
        this.write(this.palette.dim(chunk.text))
        this.atLineStart = chunk.text.endsWith('\n')
        return
      }
      case 'tool-call-delta': {
        if (chunk.name === undefined || chunk.name === '') return
        const key = String(chunk.id)
        if (this.streamToolNames.get(key) === chunk.name) return
        if (!this.wakeResolved && this.wakeStartedAt !== undefined) this.finishWake(false)
        this.flushText()
        if (this.streamPhase !== 'none') {
          this.ensureNewline()
          this.streamPhase = 'none'
        }
        this.streamToolNames.set(key, chunk.name)
        this.startWork(toolActivity(chunk.name).workingLabel)
        return
      }
      default:
        return
    }
  }

  private handleSessionEvent(event: SessionEvent): void {
    const eventType = String(event.type)
    if (eventType === 'compaction/start') {
      this.compactionSpan?.end('cancelled')
      this.compactionSpan = this.beginSpan('compaction', 'compaction')
      return
    }
    if (eventType === 'compaction/end') {
      this.compactionSpan?.end('ok')
      this.compactionSpan = undefined
      return
    }
    switch (event.type) {
      case 'user/message': {
        if (event.data.source.kind === 'subagent-settled') {
          const content = event.data.content
            .filter(block => block.type === 'text')
            .map(block => block.type === 'text' ? block.text : '')
            .join(' ')
          this.contextRam.noteSubagentSettled(content)
        }
        return
      }
      case 'subagent/catalog': {
        if (!('name' in event.data)) return
        const id = String(event.data.childId)
        const entry = {
          name: event.data.name ?? id,
          label: typeof event.data.label === 'string' && event.data.label !== '' ? event.data.label : id,
        }
        this.cataloguedSubagents.set(id, entry)
        for (const active of this.activeSubagents.values()) {
          if (active.id === id) {
            active.name = entry.name
            active.label = entry.label
          }
        }
        this.refreshSubagentPrompt()
        return
      }
      case 'session/title':
        if (event.data.source.kind !== 'fallback') this.sessionTitleValue = event.data.title
        return
      case 'turn/start':
        if (this.phase === 'idle') this.beginBackgroundTurn()
        else if (this.backgroundTurnActive) this.startWork(this.thinkingLabel())
        return
      case 'step/start':
        this.stepSpan?.end('cancelled')
        this.step = event.data.step
        this.streamedText = false
        this.stepSpan = this.beginSpan('model', 'model-step', { turn: event.data.turn, step: event.data.step })
        return
      case 'step/end':
        this.stepSpan?.end('ok')
        this.stepSpan = undefined
        return
      case 'assistant/message': {
        if (this.streamedText) return
        const text = extractTextContent(event.data.message.content).trim()
        if (text === '') return
        this.turnAnswerText += text
        this.clearWork()
        this.ensureNewline()
        this.write(`${this.palette.cyan('▸')} ${this.palette.bold(this.palette.cyan('mice'))}\n`)
        const formatted = formatMarkdownText(text, this.palette)
        this.write(formatted.endsWith('\n') ? formatted : `${formatted}\n`)
        if (this.phase === 'running' && this.work === undefined) this.startWork(this.thinkingLabel())
        return
      }
      case 'tool/call': {
        this.flushText()
        const callKey = String(event.data.callId)
        const activity = toolActivity(event.data.name, event.data.arguments)
        this.toolNames.set(event.data.callId, event.data.name)
        this.toolLabels.set(callKey, activity.displayName)
        this.contextRam.noteToolCall(event.data.name, event.data.arguments)
        this.toolSpans.get(callKey)?.end('cancelled')
        this.toolSpans.set(callKey, this.beginSpan('tool', event.data.name, { turn: event.data.turn, step: event.data.step }))
        this.clearWork()
        const running = activity.workingLabel
        if (!this.traceEnabled) {
          this.startWork(running)
          return
        }
        this.ensureNewline()
        this.write(`  ${this.palette.cyan('⚙')} ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim('·')} ${this.palette.cyan(activity.displayName)} ${this.palette.dim(previewToolArguments(event.data.arguments))}\n`)
        this.startWork(running)
        return
      }
      case 'tool/result': {
        if (event.surfaceOp !== 'append') return
        this.flushText()
        const callId = String(event.data.message.toolCallId)
        const name = this.toolNames.get(event.data.message.toolCallId) ?? 'tool'
        const displayName = this.toolLabels.get(callId) ?? name
        this.toolLabels.delete(callId)
        const isError = event.data.message.isError === true
        const rawText = extractTextContent(event.data.message.content)
        if (name === 'web_search' || name === 'web_fetch') this.collectSourceUrls(rawText)
        const preview = compactText(stripMarkdown(rawText), 180)
        this.contextRam.noteToolResult(name, isError, preview)
        this.toolSpans.get(callId)?.end(isError ? 'error' : 'ok', { resultChars: rawText.length })
        this.toolSpans.delete(callId)
        this.clearWork()
        if (this.traceEnabled) {
          this.ensureNewline()
          const mark = isError ? this.palette.red('✗') : this.palette.green('✓')
          const label = isError ? this.palette.red(displayName) : this.palette.green(displayName)
          this.write(`  ${mark} ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim('·')} ${label}${preview === '' ? '' : ` ${this.palette.dim(preview)}`}\n`)
        }
        this.startWork(this.thinkingLabel())
        return
      }
      case 'turn/end': {
        this.flushText()
        this.clearWork()
        if (event.data.reason.kind === 'error' && !this.turnErrorReported) {
          this.turnErrorReported = true
          this.activeTurnStatus = 'error'
          this.ensureNewline()
          this.write(`  ${this.palette.red('✗')} ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim('· error')} ${event.data.reason.error.message}\n`)
        }
        return
      }
      default:
        return
    }
  }

  private async handleApproval(
    request: ApprovalRequestEvent,
    next: () => Promise<ApprovalOutcome>,
  ): Promise<ApprovalOutcome> {
    if (this.agent === undefined || request.agent !== this.agent) return next()
    if (this.phase === 'exiting') return 'cancelled'
    this.flushText()
    this.clearWork()
    this.ensureNewline()
    const detail = request.displayReason?.en ?? request.reason
    const suffix = detail === undefined ? '' : ` ${this.palette.dim(detail)}`
    const answer = await this.askUserLine(
      `  ${this.palette.yellow('!')} ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim('needs approval')} — Allow ${this.palette.bold(request.toolName)}?${suffix} ${this.palette.dim('[y/N]')} `,
      request.signal,
    )
    if (answer === undefined) return 'cancelled'
    const normalized = answer.trim().toLowerCase()
    if (normalized === 'y' || normalized === 'yes') {
      this.startWork(`Running ${request.toolName}…`)
      return 'allowed-once'
    }
    return 'rejected'
  }

  private askUserLine(question: string, signal?: AbortSignal): Promise<string | undefined> {
    if (signal?.aborted) return Promise.resolve(undefined)
    this.phase = 'asking'
    this.write(question)
    return new Promise((resolve) => {
      let settled = false
      const done = (value: string | undefined): void => {
        if (settled) return
        settled = true
        signal?.removeEventListener('abort', onAbort)
        if (this.pendingLine === pending) this.pendingLine = undefined
        resolve(value)
      }
      const onAbort = (): void => {
        this.ensureNewline()
        done(undefined)
      }
      const pending: PendingLine = {
        handle: (line) => {
          this.atLineStart = true
          done(line)
        },
        abort: () => { done(undefined) },
      }
      signal?.addEventListener('abort', onAbort, { once: true })
      this.pendingLine = pending
    })
  }

  private async handleSlash(line: string): Promise<void> {
    const command = parseSlashCommand(line)
    if (command === undefined) return
    try {
      switch (command.name) {
        case 'help':
          this.write(renderHelp(this.palette))
          break
        case 'exit':
        case 'quit':
        case 'q':
          await this.shutdown(0)
          return
        case 'new':
          await this.startFreshSession()
          break
        case 'clear':
          if (this.palette.clearScreen !== '') this.write(this.palette.clearScreen)
          await this.showBanner(false)
          break
        case 'model':
          await this.commandModel(command.argument)
          break
        case 'models':
          await this.commandModels(command.argument)
          break
        case 'connect':
        case 'connectors':
          await this.commandConnect(command.argument)
          break
        case 'mice':
          await this.commandMice(command.argument)
          break
        case 'plugin':
          await this.commandPlugin(command.argument)
          break
        case 'remember':
          await this.commandRemember(command.argument)
          break
        case 'learn':
          await this.commandLearn(command.argument)
          break
        case 'memory':
          await this.commandMemory(command.argument)
          break
        case 'browser':
          await this.commandBrowser(command.argument)
          break
        case 'open':
          await this.commandOpen(command.argument)
          break
        case 'profile':
          await this.commandProfile()
          break
        case 'tools':
          this.commandTools()
          break
        case 'task':
          this.commandTask(command.argument)
          break
        case 'permission':
          this.commandPermission(command.argument)
          break
        case 'trace':
          this.commandTrace(command.argument)
          break
        case 'context':
          this.write(this.contextRam.format())
          break
        case 'skills':
          await this.commandSkills(command.argument)
          break
        case 'search':
          await this.commandSearch(command.argument)
          break
        case 'think':
          await this.commandThink(command.argument)
          break
        case 'export':
          await this.commandExport(command.argument)
          break
        default:
          this.write(`${this.palette.yellow('unknown command')} /${command.name} — try /help\n`)
          break
      }
    } catch (error: unknown) {
      this.reportError(error)
    } finally {
      this.prompt()
    }
  }

  private async commandConnect(argument: string): Promise<void> {
    const control = this.options.connectors
    if (control === undefined) {
      this.write(`${this.palette.yellow('connectors are unavailable')} ${this.palette.dim('in this profile')}\n`)
      return
    }
    const trimmed = argument.trim()
    const space = trimmed.search(/\s/u)
    const action = (space === -1 ? trimmed : trimmed.slice(0, space)).toLowerCase()
    const rest = space === -1 ? '' : trimmed.slice(space + 1).trim()
    const listCommand = action === '' || action === 'list' || action === 'refresh' || action === 'status'
    if (listCommand) {
      this.write(renderConnectorCatalog(await control.list(), this.palette))
      return
    }
    const disconnectAction = action === 'off' || action === 'disconnect' || action === 'remove'
    const connectAction = action === 'on' || action === 'connect' || action === 'add'
    if (disconnectAction) {
      if (rest === '') {
        this.write(`${this.palette.yellow('usage:')} /connect <id> off\n`)
        return
      }
      await this.disconnectOne(control, rest)
      return
    }
    if (connectAction) {
      if (rest === '') {
        this.write(`${this.palette.yellow('usage:')} /connect <id>\n`)
        return
      }
      await this.connectOne(control, rest)
      return
    }
    if (rest === '') {
      await this.connectOne(control, action)
      return
    }
    const verb = rest.toLowerCase()
    if (verb === 'off' || verb === 'disconnect' || verb === 'remove') {
      await this.disconnectOne(control, action)
      return
    }
    if (verb === 'on' || verb === 'connect' || verb === 'add') {
      await this.connectOne(control, action)
      return
    }
    this.write(`${this.palette.red('✗')} ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim('· connect')} unexpected argument "${rest}" — try /connect ${action} off\n`)
  }

  private async disconnectOne(control: ConnectorControl, id: string): Promise<void> {
    const outcome = await control.disconnect(id)
    const mark = outcome.cancelled === true ? this.palette.yellow('!') : this.palette.green('✓')
    this.write(`  ${mark} ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim('·')} ${outcome.message}\n`)
  }

  private async connectOne(control: ConnectorControl, id: string): Promise<void> {
    const controller = new AbortController()
    this.connectorController = controller
    this.phase = 'connecting'
    const callbacks: ConnectorConnectCallbacks = {
      ask: async (question) => {
        const answer = await this.askUserLine(question)
        if (answer === undefined) return undefined
        this.phase = 'connecting'
        return answer.trim()
      },
      notice: (text) => {
        this.clearWork()
        this.ensureNewline()
        this.write(text.endsWith('\n') ? text : `${text}\n`)
      },
      progress: (label) => {
        if (this.work === undefined) this.startWork(label)
        else this.work.label = label
      },
    }
    try {
      const outcome = await control.connect(id, callbacks, controller.signal)
      this.clearWork()
      const mark = outcome.cancelled === true ? this.palette.yellow('!') : this.palette.green('✓')
      this.write(`  ${mark} ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim('·')} ${outcome.message}\n`)
    } catch (error: unknown) {
      this.clearWork()
      if (controller.signal.aborted) {
        this.write(`  ${this.palette.yellow('!')} ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim('· connection cancelled')}\n`)
        return
      }
      throw error
    } finally {
      this.clearWork()
      this.connectorController = undefined
      if (!this.isExiting()) this.phase = 'idle'
    }
  }

  private async commandModel(argument: string): Promise<void> {
    const raw = argument.trim()
    if (raw === '') {
      const agent = this.requireAgent()
      const current = agent.model.current()
      this.write(`${this.palette.cyan('▸')} ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim('· model')} ${current === undefined ? 'unset' : `${current.provider}/${current.model}`}\n`)
      this.write(`  ${this.palette.dim('list')} /models · ${this.palette.dim('switch')} /model <tag> · ${this.palette.dim('download')} /models use <tag> · ${this.palette.dim('catalog')} /model available [filter]\n`)
      return
    }
    const space = raw.search(/\s/u)
    const verb = (space === -1 ? raw : raw.slice(0, space)).toLowerCase()
    if (verb === 'available' || verb === 'catalog' || verb === 'downloadable') {
      await this.commandDownloadableModels(space === -1 ? '' : raw.slice(space + 1).trim())
      return
    }
    if (verb === 'use' || verb === 'pull' || verb === 'download') {
      const rest = space === -1 ? '' : raw.slice(space + 1).trim()
      if (rest === '') {
        this.write(`${this.palette.yellow('usage:')} /model ${verb} <tag>\n`)
        return
      }
      await this.commandInstallModel(rest, verb === 'pull' ? 'pull' : 'use', false)
      return
    }
    const agent = this.requireAgent()
    const current = agent.model.current()
    const provider = current?.provider ?? 'local'
    const tag = raw
    const llm = this.options.llm
    if (llm !== undefined) {
      const models = await llm.listModels(provider)
      if (!models.some(model => model.id === tag)) {
        const available = models.map(model => model.id).join(', ')
        this.write(`${this.palette.red('✗')} ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim('· model')} "${tag}" is not installed (available: ${available === '' ? 'none' : available}). Download and switch with: /models use ${tag}  ${this.palette.dim(`(or from a shell: mice models use ${tag})`)}\n`)
        return
      }
    }
    agent.model.select({ provider, model: tag })
    this.write(`${this.palette.green('✓')} ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim('· model')} set to ${tag} for this session\n`)
  }

  private async commandDownloadableModels(query: string): Promise<void> {
    const installed = new Set<string>()
    const selection = this.agent?.model.current()
    const llm = this.options.llm
    if (llm !== undefined) {
      try {
        for (const model of await llm.listModels(selection?.provider ?? 'local')) installed.add(model.id)
      } catch (_modelListFailed) {
        // Installed badges are optional; the curated catalog still renders when local listing fails.
      }
    }
    const hardware = { ramGB: Math.round(totalmem() / (1024 ** 3)) }
    this.write(renderDownloadableModels(DOWNLOADABLE_MODEL_OPTIONS, query, hardware, installed, this.palette))
  }

  private async installedModelIds(provider: string): Promise<Set<string>> {
    const installed = new Set<string>()
    const llm = this.options.llm
    if (llm !== undefined) {
      try {
        for (const model of await llm.listModels(provider)) installed.add(model.id)
      } catch (_modelListFailed) {
        // Installed badges are optional; catalog and guide rendering still work when local listing fails.
      }
    }
    return installed
  }

  private async commandModels(argument: string = ''): Promise<void> {
    const trimmedArgument = argument.trim()
    const space = trimmedArgument.search(/\s/u)
    const action = (space === -1 ? trimmedArgument : trimmedArgument.slice(0, space)).toLowerCase()
    const rest = space === -1 ? '' : trimmedArgument.slice(space + 1).trim()
    if (action === 'hf' || action === 'huggingface') {
      if (rest === '') {
        this.write(`${this.palette.yellow('usage:')} /models hf <huggingface-url-or-repo> [--quant <tag>] [--no-select] [--force]\n`)
        return
      }
      const parsedArgs = this.parseHuggingFaceCommandArgs(rest)
      if (parsedArgs.source === undefined || parsedArgs.error !== undefined) {
        const reason = parsedArgs.error === undefined ? 'missing Hugging Face source' : parsedArgs.error
        this.write(`${this.palette.red('✗')} ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim('· models')} ${reason} — usage: /models hf <huggingface-url-or-repo> [--quant <tag>] [--no-select] [--force]\n`)
        return
      }
      await this.commandInstallHuggingFaceModel(
        parsedArgs.source,
        parsedArgs.noSelect ? 'pull' : 'use',
        !parsedArgs.noSelect,
        { ...(parsedArgs.quant === undefined ? {} : { quant: parsedArgs.quant }), force: parsedArgs.force },
      )
      return
    }
    if (action === 'use' || action === 'pull') {
      if (rest === '') {
        this.write(`${this.palette.yellow('usage:')} /models ${action} <tag>\n`)
        return
      }
      await this.commandInstallModel(rest, action, action === 'use')
      return
    }
    if (action === 'delete' || action === 'rm' || action === 'remove') {
      if (rest === '') {
        this.write(`${this.palette.yellow('usage:')} /models delete <tag>\n`)
        return
      }
      await this.commandDeleteModel(rest)
      return
    }
    const llm = this.options.llm
    if (llm === undefined) {
      this.write(`${this.palette.dim('model catalog is unavailable')}\n`)
      return
    }
    const agent = this.requireAgent()
    const selection = agent.model.current()
    const provider = selection?.provider ?? 'local'
    if (action === 'recommend' || action === 'recommendations') {
      const task = rest.replace(/^--task\s+/u, '').trim()
      const hardware = { ramGB: Math.round(totalmem() / (1024 ** 3)) }
      const installed = await this.installedModelIds(provider)
      this.write(renderModelRecommendations(DOWNLOADABLE_MODEL_OPTIONS, task, hardware, installed, this.palette))
      return
    }
    if (action === 'guide') {
      const hardware = { ramGB: Math.round(totalmem() / (1024 ** 3)) }
      const installed = await this.installedModelIds(provider)
      this.write(renderModelGuide(DOWNLOADABLE_MODEL_OPTIONS, hardware, installed, this.palette))
      return
    }
    if (action !== '' && action !== 'list') {
      this.write(`${this.palette.red('✗')} ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim('· models')} unknown action "${action}" — use /models, /models use <tag>, /models pull <tag>, /models delete <tag>, /models recommend [task], or /models guide\n`)
      return
    }
    const current = selection?.model
    const models = await llm.listModels(provider)
    if (models.length === 0) {
      this.write(`${this.palette.yellow('no models installed')} ${this.palette.dim(`for provider ${provider}`)} — browse /model available or download with: /models use <tag>\n`)
      return
    }
    const captureKeys = this.input.captureKeys?.bind(this.input)
    if (this.output.isTTY === true && captureKeys !== undefined) {
      const currentIndex = models.findIndex(model => model.id === current)
      const picked = await this.selectFromList(captureKeys, {
        title: `installed local models · ${provider}`,
        items: models.map(model => ({
          label: model.id,
          ...(model.description === undefined || model.description === '' ? {} : { detail: model.description }),
          ...(model.id === current ? { current: true } : {}),
        })),
        initialIndex: currentIndex === -1 ? 0 : currentIndex,
      })
      const chosen = picked === undefined ? undefined : models[picked]
      if (chosen === undefined) {
        this.write(`  ${this.palette.dim('No model selected.')}\n`)
        return
      }
      const persisted = this.options.persistModelSelection !== undefined
      if (this.options.persistModelSelection !== undefined) await this.options.persistModelSelection(chosen.id)
      agent.model.select({ provider, model: chosen.id })
      this.write(`  ${this.palette.green('✓')} ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim('·')} using ${chosen.id} in this session${persisted ? ' · saved as default' : ''}\n`)
      return
    }
    this.write(`${this.palette.cyan('▸')} ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim('· installed local models')} ${this.palette.dim('· /models use <tag> · /models delete <tag> · /models recommend [task]')}\n${models.map(model => renderModelLine(model.id, model.description, model.id === current, this.palette)).join('')}`)
  }

  private async commandDeleteModel(tag: string): Promise<void> {
    const trimmed = tag.trim()
    if (trimmed === '') {
      this.write(`${this.palette.yellow('usage:')} /models delete <tag>\n`)
      return
    }
    const agent = this.requireAgent()
    const selection = agent.model.current()
    const provider = selection?.provider ?? 'local'
    const llm = this.options.llm
    if (llm === undefined) throw new Error('model catalog is unavailable')
    if (llm.deleteModel === undefined) throw new Error('model deletion is unavailable in this profile')
    const models = await llm.listModels(provider)
    if (!models.some(model => model.id === trimmed)) {
      this.write(`${this.palette.red('✗')} ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim('· models')} model "${trimmed}" is not installed\n`)
      return
    }
    const controller = new AbortController()
    this.modelPullController = controller
    this.phase = 'deleting'
    this.startWork(`Deleting ${trimmed}…`)
    try {
      await llm.deleteModel(trimmed, controller.signal)
    } catch (error: unknown) {
      if (controller.signal.aborted) {
        this.write(`  ${this.palette.yellow('!')} ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim('· deletion cancelled')}\n`)
        return
      }
      throw error
    } finally {
      this.clearWork()
      this.modelPullController = undefined
      if (this.phase === 'deleting') this.phase = 'idle'
    }
    let suffix = ''
    if (selection?.model === trimmed) {
      const remaining = await llm.listModels(provider)
      const replacement = remaining.find(model => !/(?:embed|minilm|bge-|mxbai|paraphrase)/iu.test(model.id)) ?? remaining[0]
      if (this.options.persistModelSelection !== undefined) {
        await this.options.persistModelSelection(replacement?.id ?? '')
      }
      if (replacement !== undefined) {
        agent.model.select({ provider, model: replacement.id })
        suffix = ` · switched to ${replacement.id}`
      } else {
        suffix = ' · no models installed; use /models use <tag> to add one'
      }
    }
    this.write(`  ${this.palette.green('✓')} ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim('·')} deleted ${trimmed}${suffix}\n`)
  }

  private async commandMice(argument: string): Promise<void> {
    const trimmed = argument.trim()
    const parts = trimmed.split(/\s+/u)
    if (parts[0]?.toLowerCase() === 'models') {
      await this.commandModels(trimmed.slice((parts[0] ?? '').length).trim())
      return
    }
    this.write(`${this.palette.yellow('inside Mice use slash commands')} ${this.palette.dim('— try /models use <tag>, /model available, or /help')}\n`)
  }

  private async commandInstallModel(tag: string, mode: 'use' | 'pull', persist: boolean): Promise<void> {
    const trimmed = tag.trim()
    if (trimmed === '') {
      this.write(`${this.palette.yellow('usage:')} /models ${mode} <tag>\n`)
      return
    }
    if (parseHuggingFaceSource(trimmed) !== undefined) {
      await this.commandInstallHuggingFaceModel(trimmed, mode, persist)
      return
    }
    if (isLinkLikeSource(trimmed)) {
      const failure = diagnoseHuggingFaceSource(trimmed)
      this.write(`${this.palette.red('✗')} ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim('· models')} ${failure?.message ?? `not a Hugging Face model source: "${trimmed}"`}\n`)
      return
    }
    const agent = this.requireAgent()
    const selection = agent.model.current()
    const provider = selection?.provider ?? 'local'
    const llm = this.options.llm
    if (llm === undefined) throw new Error('model catalog is unavailable')
    const controller = new AbortController()
    this.modelPullController = controller
    this.phase = 'downloading'
    let installed = false
    let downloaded = false
    try {
      const models = await llm.listModels(provider)
      installed = models.some(model => model.id === trimmed)
      if (!installed) {
        if (llm.pullModel === undefined) throw new Error('model downloads are unavailable in this profile')
        this.startWork(`Downloading ${trimmed}…`)
        await llm.pullModel(trimmed, (progress) => {
          if (this.work !== undefined) this.work.label = this.downloadLabel(trimmed, progress)
        }, controller.signal)
        downloaded = true
      }
    } catch (error: unknown) {
      if (controller.signal.aborted) {
        this.write(`  ${this.palette.yellow('!')} ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim('· download cancelled')}\n`)
        return
      }
      throw error
    } finally {
      this.clearWork()
      this.modelPullController = undefined
      if (this.phase === 'downloading') this.phase = 'idle'
    }
    if (downloaded) {
      this.write(`  ${this.palette.green('✓')} ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim('·')} downloaded ${trimmed}\n`)
    }
    if (mode === 'pull') {
      const lead = installed ? 'already installed' : 'installed'
      this.write(`  ${this.palette.green('✓')} ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim('·')} ${trimmed} is ${lead}; switch with /models use ${trimmed}\n`)
      return
    }
    const persisted = persist && this.options.persistModelSelection !== undefined
    if (persist && this.options.persistModelSelection !== undefined) await this.options.persistModelSelection(trimmed)
    agent.model.select({ provider, model: trimmed })
    this.write(`  ${this.palette.green('✓')} ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim('·')} using ${trimmed} in this session${persisted ? ' · saved as default' : ''}\n`)
  }

  private parseHuggingFaceCommandArgs(argument: string): {
    source?: string
    quant?: string
    force: boolean
    noSelect: boolean
    error?: string
  } {
    const tokens = argument.trim().split(/\s+/u).filter(token => token !== '')
    let source: string | undefined
    let quant: string | undefined
    let force = false
    let noSelect = false
    for (let index = 0; index < tokens.length; index += 1) {
      const token = tokens[index] ?? ''
      if (token === '--force') {
        force = true
        continue
      }
      if (token === '--no-select' || token === '--pull') {
        noSelect = true
        continue
      }
      if (token === '--quant') {
        const value = tokens[index + 1]
        if (value === undefined || value.startsWith('--')) return { force, noSelect, error: '--quant requires a tag' }
        quant = value
        index += 1
        continue
      }
      if (token.startsWith('--quant=')) {
        const value = token.slice('--quant='.length)
        if (value === '') return { force, noSelect, error: '--quant requires a tag' }
        quant = value
        continue
      }
      if (token.startsWith('--')) return { force, noSelect, error: `unknown option "${token}"` }
      if (source !== undefined) return { force, noSelect, error: `unexpected argument "${token}"` }
      source = token
    }
    return {
      ...(source === undefined ? {} : { source }),
      ...(quant === undefined ? {} : { quant }),
      force,
      noSelect,
    }
  }

  private async selectFromList(
    captureKeys: NonNullable<LineInput['captureKeys']>,
    options: {
      readonly title: string
      readonly items: readonly SelectorItem[]
      readonly initialIndex?: number
      readonly windowSize?: number
    },
  ): Promise<number | undefined> {
    const count = options.items.length
    let selectedIndex = Math.max(0, Math.min(count - 1, options.initialIndex ?? 0))
    const windowSize = options.windowSize ?? 10
    let renderedLines = 0
    const render = (): void => {
      const lines = renderSelector({
        title: options.title,
        items: options.items,
        selectedIndex,
        windowSize,
        palette: this.palette,
        ...(this.output.columns === undefined ? {} : { columns: this.output.columns }),
      })
      if (renderedLines === 0) {
        this.output.write(`${lines.join('\n')}\n`)
      } else {
        this.output.write(`\x1b[${renderedLines}A\r`)
        for (const line of lines) this.output.write(`\x1b[2K${line}\n`)
      }
      renderedLines = lines.length
      this.atLineStart = true
    }
    const clear = (): void => {
      if (renderedLines === 0) return
      this.output.write(`\x1b[${renderedLines}A\r\x1b[J`)
      renderedLines = 0
      this.atLineStart = true
    }
    this.phase = 'selecting'
    let release: (() => void) | undefined
    try {
      return await new Promise<number | undefined>((resolve) => {
        const finish = (value: number | undefined): void => {
          this.selectorCancel = undefined
          release?.()
          clear()
          if (this.phase === 'selecting') this.phase = 'idle'
          resolve(value)
        }
        this.selectorCancel = () => { finish(undefined) }
        release = captureKeys((key) => {
          const action = selectorKeyAction(key)
          if (action === 'up' || action === 'down') {
            selectedIndex = moveSelection(selectedIndex, action === 'up' ? -1 : 1, count)
            render()
          } else if (action === 'select') {
            finish(selectedIndex)
          } else if (action === 'cancel') {
            finish(undefined)
          }
        })
        render()
      })
    } finally {
      release?.()
      clear()
      this.selectorCancel = undefined
      if (this.phase === 'selecting') this.phase = 'idle'
    }
  }

  private huggingFaceQuantDetail(
    choice: HuggingFaceGgufFile,
    repoId: string,
    hardware: HuggingFaceHardware,
    companionSizeBytes: number,
  ): string {
    const precheck = precheckHuggingFaceModel(choice, repoId, hardware, companionSizeBytes)
    const ram = precheck.ramFit === 'comfortable'
      ? 'RAM fits comfortably'
      : precheck.ramFit === 'tight'
        ? `RAM tight (needs ~${precheck.minRamGB} GB)`
        : `RAM too large (needs ~${precheck.minRamGB} GB)`
    const disk = precheck.freeDiskGB === undefined
      ? 'disk unknown'
      : precheck.diskFit
        ? 'disk ok'
        : `disk short (${precheck.freeDiskGB} GB free; needs ~${precheck.diskRequiredGB} GB)`
    return `${formatHuggingFaceBytes(choice.sizeBytes)} · ${ram} · ${disk} · ${precheck.speed.level}`
  }

  private async pickHuggingFaceQuant(
    resolution: HuggingFaceModelResolution,
    choices: readonly HuggingFaceGgufFile[],
    hardware: HuggingFaceHardware,
  ): Promise<HuggingFaceGgufFile | undefined> {
    const companionSizeBytes = resolution.companions.reduce((total, companion) => total + companion.sizeBytes, 0)
    const captureKeys = this.input.captureKeys?.bind(this.input)
    if (this.output.isTTY === true && captureKeys !== undefined) {
      const picked = await this.selectFromList(captureKeys, {
        title: `choose a quantization · ${resolution.ref.repoId}`,
        items: choices.map(choice => ({
          label: choice.tag,
          detail: this.huggingFaceQuantDetail(choice, resolution.ref.repoId, hardware, companionSizeBytes),
        })),
      })
      return picked === undefined ? undefined : choices[picked]
    }
    this.write(`  ${this.palette.cyan('▸')} ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim('·')} ${this.palette.bold('choose a quantization')} ${this.palette.dim(`· ${resolution.ref.repoId}`)}\n`)
    const width = Math.max(...choices.map(choice => choice.tag.length))
    for (const [index, choice] of choices.entries()) {
      this.write(`    ${this.palette.cyan(`${index + 1}.`)} ${this.palette.cyan(choice.tag.padEnd(width))}  ${this.palette.dim(this.huggingFaceQuantDetail(choice, resolution.ref.repoId, hardware, companionSizeBytes))}\n`)
    }
    for (;;) {
      const answer = await this.askUserLine(`  ${this.palette.dim(`Select 1-${choices.length} or a tag (Enter cancels):`)} `)
      this.phase = 'idle'
      if (answer === undefined || answer.trim() === '') return undefined
      const normalized = answer.trim().toLowerCase()
      const number = /^\d+$/u.test(normalized) ? Number.parseInt(normalized, 10) : Number.NaN
      if (Number.isInteger(number) && number >= 1 && number <= choices.length) return choices[number - 1]
      const matched = choices.find(choice => choice.tag.toLowerCase() === normalized
        || choice.quant?.toLowerCase() === normalized
        || choice.path.toLowerCase() === normalized
        || choice.path.split('/').at(-1)?.toLowerCase() === normalized)
      if (matched !== undefined) return matched
      this.write(`  ${this.palette.red('✗')} invalid choice "${answer.trim()}" — enter a number 1-${choices.length} or one of: ${choices.map(choice => choice.tag).join(', ')}\n`)
    }
  }

  private huggingFaceObservation(
    source: string,
    choices: readonly HuggingFaceGgufFile[],
    selectedTag?: string,
    planLines?: readonly string[],
  ): string {
    const listing = choices.map((choice, index) => `${index + 1}. ${choice.tag} (${formatHuggingFaceBytes(choice.sizeBytes)})`).join('; ')
    return [
      `Previous terminal /models hf command for ${source}:`,
      `Available quants: ${listing || '(resolved from a specific file link)'}.`,
      ...(selectedTag === undefined ? ['No quantization was selected yet.'] : [`Selected quantization: ${selectedTag}.`]),
      ...(planLines === undefined ? [] : planLines.filter(line => !line.startsWith('available quants:'))),
      'If the user follows up with something like "use the smallest one" or names a quant tag, call install_hf_model with this source and the chosen quant.',
    ].join('\n')
  }

  private async commandInstallHuggingFaceModel(
    source: string,
    mode: 'use' | 'pull',
    persist: boolean,
    options: { readonly quant?: string; readonly force?: boolean } = {},
  ): Promise<void> {
    const trimmed = source.trim()
    const parsed = parseHuggingFaceSource(trimmed, { allowBareRepo: true })
    if (parsed === undefined) {
      const failure = diagnoseHuggingFaceSource(trimmed, { allowBareRepo: true })
      this.write(`${this.palette.red('✗')} ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim('· models')} ${failure?.message ?? `not a Hugging Face model source: "${trimmed}"`}\n`)
      return
    }
    const agent = this.requireAgent()
    const selection = agent.model.current()
    const provider = selection?.provider ?? 'local'
    const llm = this.options.llm
    if (llm === undefined) throw new Error('model catalog is unavailable')
    const pullModel = llm.pullModel
    if (pullModel === undefined) throw new Error('model downloads are unavailable in this profile')
    const hardware = probeHuggingFaceHardware()
    const controller = new AbortController()
    this.modelPullController = controller
    this.phase = 'downloading'
    let result: HuggingFaceInstallResult
    try {
      let requestedQuant = options.quant ?? parsed.quant
      let choices: readonly HuggingFaceGgufFile[] = []
      if (requestedQuant === undefined) {
        const resolution = await resolveHuggingFaceModel(trimmed, { signal: controller.signal })
        const ranked = [...resolution.files].sort((left, right) => left.sizeBytes - right.sizeBytes || left.tag.localeCompare(right.tag))
        choices = ranked.filter((file, index) => ranked.findIndex(other => other.tag === file.tag) === index)
        if (choices.length > 1) {
          const picked = await this.pickHuggingFaceQuant(resolution, choices, hardware)
          if (picked === undefined) {
            this.lastTerminalObservation = this.huggingFaceObservation(trimmed, choices)
            this.write(`  ${this.palette.dim('No model selected.')}\n`)
            return
          }
          requestedQuant = picked.tag
        }
        this.phase = 'downloading'
      }
      const plan = await planHuggingFaceModel(trimmed, {
        hardware,
        signal: controller.signal,
        ...(requestedQuant === undefined ? {} : { quant: requestedQuant }),
        force: options.force === true,
      })
      const planLines = formatHuggingFacePlan(plan)
      this.lastTerminalObservation = this.huggingFaceObservation(
        trimmed,
        choices.length > 0 ? choices : [plan.file],
        plan.file.tag,
        planLines,
      )
      this.write(`${planLines.map(line => `  ${this.palette.dim(line)}`).join('\n')}\n`)
      this.startWork(`Downloading ${plan.reference}…`)
      result = await installHuggingFacePlan({
        pull: async (model, onProgress, signal) => {
          await pullModel(model, progress => onProgress(progress), signal)
        },
        listTags: async () => (await llm.listModels(provider)).map(model => ({ name: model.id, model: model.id })),
      }, plan, {
        signal: controller.signal,
        force: options.force === true,
        onProgress: (progress) => {
          if (this.work !== undefined) this.work.label = this.downloadLabel(plan.reference, progress)
        },
      })
    } catch (error: unknown) {
      if (controller.signal.aborted) {
        this.write(`  ${this.palette.yellow('!')} ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim('· download cancelled')}\n`)
        return
      }
      throw error
    } finally {
      this.clearWork()
      this.modelPullController = undefined
      if (this.phase === 'downloading') this.phase = 'idle'
    }
    if (mode === 'pull') {
      const lead = result.alreadyInstalled ? 'already installed' : 'installed'
      this.write(`  ${this.palette.green('✓')} ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim('·')} ${result.installedName} is ${lead}; switch with /models use ${result.installedName}\n`)
      return
    }
    const persisted = persist && this.options.persistModelSelection !== undefined
    if (persist && this.options.persistModelSelection !== undefined) await this.options.persistModelSelection(result.installedName)
    agent.model.select({ provider, model: result.installedName })
    this.write(`  ${this.palette.green('✓')} ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim('·')} using ${result.installedName} in this session${persisted ? ' · saved as default' : ''}\n`)
  }

  private downloadLabel(tag: string, progress: ModelPullProgress): string {
    const status = progress.status?.trim() ?? ''
    let detail = ''
    if (progress.total !== undefined && progress.total > 0 && progress.completed !== undefined) {
      const percent = Math.min(100, Math.max(0, Math.floor((progress.completed / progress.total) * 100)))
      detail = ` · ${percent}% (${formatTransferBytes(progress.completed)} / ${formatTransferBytes(progress.total)})`
    } else if (status !== '') {
      detail = ` · ${status}`
    } else {
      return `Downloading ${tag}…`
    }
    const columns = this.output.columns
    if (columns === undefined) return `Downloading ${tag}${detail}`
    const base = 'Downloading '
    const labelLimit = Math.max(16, columns - 11 - 8 - 1)
    if (base.length + detail.length + 8 > labelLimit) {
      const percent = progress.total !== undefined && progress.total > 0 && progress.completed !== undefined
        ? ` · ${Math.min(100, Math.max(0, Math.floor((progress.completed / progress.total) * 100)))}%`
        : ''
      detail = percent !== '' ? percent : compactText(detail, Math.max(6, Math.floor(labelLimit / 3)))
    }
    const tagLimit = Math.max(4, labelLimit - base.length - detail.length)
    return `${base}${compactMiddleText(tag, tagLimit)}${detail}`
  }

  private async commandProfile(): Promise<void> {
    const agent = this.requireAgent()
    const selection = agent.model.current()
    if (selection === undefined) {
      this.write(`${this.palette.dim('no model selected')}\n`)
      return
    }
    const info = await this.getModelInfo(selection.provider, selection.model)
    const inputs = info?.inputModalities === undefined ? 'unknown' : info.inputModalities.join(', ')
    const thinking = info?.reasoning === undefined
      ? 'unsupported'
      : selection.reasoningEffort ?? info.reasoning.defaultEffort ?? info.reasoning.efforts[0]?.id ?? 'default'
    const lines = [
      `${this.palette.dim('model      ')} ${selection.provider}/${selection.model}`,
      `${this.palette.dim('context    ')} ${info?.context?.contextWindow ?? 'unknown'} tokens`,
      `${this.palette.dim('max output ')} ${info?.defaultMaxTokens ?? 'unknown'} tokens`,
      `${this.palette.dim('inputs     ')} ${inputs}`,
      `${this.palette.dim('thinking   ')} ${thinking}`,
      ...(info?.description === undefined ? [] : [`${this.palette.dim('description')} ${info.description}`]),
    ]
    this.write(`${lines.join('\n')}\n`)
  }

  private async recordEpisode(agent: Agent): Promise<void> {
    if (this.options.memory === undefined) return
    const span = this.beginSpan('consolidation', 'memory-consolidate')
    try {
      const entry = await this.options.memory.recordSession(agent.session)
      span.end('ok', { recorded: entry !== undefined })
    } catch (_episodeWriteFailed) {
      // Memory maintenance is best-effort and must not fail shutdown or /new.
      span.end('error')
    }
  }

  private async commandRemember(argument: string): Promise<void> {
    const text = argument.trim()
    if (text === '') {
      this.write(`${this.palette.yellow('usage:')} /remember <durable fact or preference>\n`)
      return
    }
    if (this.options.memory === undefined) {
      this.write(`${this.palette.red('error')} memory store is unavailable\n`)
      return
    }
    const saved = await this.options.memory.save({ kind: 'profile', scope: 'user', text })
    this.write(`${this.palette.green('✓')} remembered #${saved.id}: ${compactText(saved.text, 160)}\n`)
  }

  private async commandLearn(argument: string): Promise<void> {
    const text = argument.trim()
    if (text === '') {
      this.write(`${this.palette.yellow('usage:')} /learn <title>: <reusable steps>\n`)
      return
    }
    if (this.options.memory === undefined) {
      this.write(`${this.palette.red('error')} memory store is unavailable\n`)
      return
    }
    const separator = text.indexOf(':')
    const title = separator > 0 ? text.slice(0, separator).trim() : undefined
    const body = separator > 0 ? text.slice(separator + 1).trim() : text
    const cwd = this.agent === undefined ? undefined : this.agentCwd(this.agent)
    if (body === '') {
      this.write(`${this.palette.yellow('usage:')} /learn <title>: <reusable steps>\n`)
      return
    }
    const saved = await this.options.memory.save({
      kind: 'procedure',
      scope: 'project',
      text: body,
      ...(title === undefined || title === '' ? {} : { title }),
      ...(cwd === undefined ? {} : { cwd }),
    })
    this.write(`${this.palette.green('✓')} learned procedure #${saved.id}${title === undefined ? '' : `: ${title}`}\n`)
  }

  private async commandMemory(argument: string): Promise<void> {
    const memory = this.options.memory
    if (memory === undefined) {
      this.write(`${this.palette.red('error')} memory store is unavailable\n`)
      return
    }
    const trimmed = argument.trim()
    const space = trimmed.search(/\s/u)
    const action = (space === -1 ? trimmed : trimmed.slice(0, space)).toLowerCase()
    const rest = space === -1 ? '' : trimmed.slice(space + 1).trim()
    const cwd = this.agent === undefined ? undefined : this.agentCwd(this.agent)
    if (action === 'status') {
      const status = await memory.status()
      const counts = Object.entries(status.counts).map(([kind, count]) => `${kind}=${count}`).join(' ')
      let embeddingState = 'disabled (FTS5 only)'
      if (status.embeddingModel !== undefined) {
        embeddingState = status.embeddingModel
        if (status.embeddingAvailable) embeddingState += ' · available'
        else {
          embeddingState += ' · unavailable'
          if (status.embeddingError !== undefined) embeddingState += ` (${compactText(status.embeddingError, 120)})`
        }
      }
      let lastRun = 'never'
      if (status.lastConsolidationAt !== undefined) lastRun = new Date(status.lastConsolidationAt).toISOString()
      const lines = [
        `${this.palette.dim('entries     ')} ${status.total} (${counts})`,
        `${this.palette.dim('pending     ')} ${status.pendingConsolidation} episode(s); auto-consolidate at ${status.consolidationEvery}`,
        `${this.palette.dim('embedding   ')} ${embeddingState}`,
        `${this.palette.dim('summarizer  ')} ${status.summaryModel ?? 'heuristic fallback (set MICE_SUMMARY_MODEL)'}`,
        `${this.palette.dim('last run    ')} ${lastRun}`,
      ]
      this.write(`${lines.join('\n')}\n`)
      return
    }
    if (action === 'consolidate') {
      const result = await memory.consolidate(true)
      let summary = `not consolidated (${result.reason ?? 'no pending episodes'})`
      if (result.ran) {
        summary = `consolidated ${result.episodes} episode(s): +${result.added} added, ${result.updated} updated, ${result.pruned} pruned`
        if (!result.usedSummaryModel) summary += ' (heuristic fallback)'
      }
      this.write(`${this.palette.green('✓')} ${summary}\n`)
      return
    }
    if (action === 'clear') {
      const count = await memory.clear()
      this.write(`${this.palette.green('✓')} cleared ${count} memory item${count === 1 ? '' : 's'}\n`)
      return
    }
    if (action === 'forget') {
      if (rest === '') {
        this.write(`${this.palette.yellow('usage:')} /memory forget <id>\n`)
        return
      }
      const id = Number(rest)
      if (!Number.isInteger(id) || id <= 0) {
        this.write(`${this.palette.red('error')} memory id must be a positive integer\n`)
        return
      }
      const removed = await memory.forget(id)
      this.write(removed ? `${this.palette.green('✓')} forgot memory #${id}\n` : `${this.palette.yellow('not found')} memory #${id}\n`)
      return
    }
    if (trimmed === '' || action === 'recent' || action === 'list') {
      const entries = await memory.recent({ ...(cwd === undefined ? {} : { cwd }), limit: 12 })
      this.write(`${this.palette.bold('Memory')} ${this.palette.dim('· /remember <fact> · /memory <query> · status · consolidate · forget <id> · clear')}\n${memory.formatEntries(entries)}\n`)
      return
    }
    const query = action === 'search' ? rest : trimmed
    const entries = await memory.search(query, { ...(cwd === undefined ? {} : { cwd }), limit: 10 })
    this.write(`${this.palette.bold(`Memory search: ${query}`)}\n${memory.formatEntries(entries)}\n`)
  }

  private async commandSkills(argument: string): Promise<void> {
    const memory = this.options.memory
    if (memory === undefined) {
      this.write(`${this.palette.red('error')} memory store is unavailable\n`)
      return
    }
    const cwd = this.agent === undefined ? undefined : this.agentCwd(this.agent)
    const query = argument.trim()
    const scope = cwd === undefined ? { kind: 'procedure' as const } : { kind: 'procedure' as const, cwd }
    let entries
    if (query === '') entries = await memory.recent({ ...scope, limit: 12 })
    else entries = await memory.search(query, { ...scope, limit: 10 })
    const label = query === '' ? 'Skills (procedures)' : `Skill search: ${query}`
    this.write(`${this.palette.bold(label)} ${this.palette.dim('· /learn <trigger>: <steps>')}\n${memory.formatEntries(entries)}\n`)
  }

  private async commandSearch(argument: string): Promise<void> {
    const action = argument.trim().toLowerCase()
    const searxng = process.env.MICE_SEARXNG_URL
    const engine = process.env.MICE_SEARCH_ENGINE ?? 'google'
    if (action === 'json' || action === 'patch') {
      this.write(`${this.palette.dim('The local profile already composes the SearXNG provider; start SearXNG with json enabled and set MICE_SEARXNG_URL:')}\nMICE_SEARXNG_URL=http://127.0.0.1:8080 mice\n`)
      return
    }
    if (searxng !== undefined && searxng.trim() !== '') {
      const started = Date.now()
      let healthy = false
      let detail = 'unreachable'
      try {
        const response = await fetch(`${searxng.replace(/\/+$/u, '')}/search?q=mice&format=json`, { signal: AbortSignal.timeout(2500) })
        healthy = response.ok
        detail = `HTTP ${response.status}`
      } catch (error: unknown) {
        detail = error instanceof Error ? error.message : String(error)
      }
      this.write(`${this.palette.dim('provider')} searxng (${searxng}) · ${healthy ? this.palette.green('healthy') : this.palette.yellow('unavailable')} ${detail} ${Date.now() - started}ms\n`)
      return
    }
    const fallback = ['google', 'brave', 'yahoo', 'startpage', 'bing'].filter(candidate => candidate !== engine.toLowerCase()).map(candidate => candidate.slice(0, 1).toUpperCase() + candidate.slice(1)).join(' → ')
    this.write([
      `${this.palette.dim('provider   ')} playwright headless Chromium · primary engine ${engine}`,
      `${this.palette.dim('fallbacks  ')} ${fallback}; Google is captcha-blocked on many shared IPs`,
      `${this.palette.dim('searxng    ')} not configured; set MICE_SEARXNG_URL to a SearXNG instance with json enabled for a controlled endpoint`,
      `${this.palette.dim('setup help ')} /search json prints the profile patch row; /search status checks health`,
    ].join('\n') + '\n')
  }

  private async commandExport(argument: string): Promise<void> {
    const agent = this.requireAgent()
    const sessionId = String(agent.session.id)
    const configured = argument.trim()
    const path = configured === '' ? miceHomePath('traces', `${sessionId}.jsonl`) : configured
    const events = agent.session.snapshotEvents()
    const lines = [
      JSON.stringify({ kind: 'trace-header', sessionId, cwd: this.agentCwd(agent), exportedAt: new Date().toISOString(), eventCount: events.length }),
      ...events.map(event => JSON.stringify({ kind: 'session-event', seq: event.seq, type: event.type, time: event.time, data: event.data })),
    ]
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, `${lines.join('\n')}\n`, 'utf8')
    this.write(`${this.palette.green('✓')} exported ${events.length} events to ${path}\n`)
  }

  private async commandOpen(argument: string): Promise<void> {
    let request: OpenDeviceRequest
    try {
      request = parseOpenCommandArgument(argument)
    } catch (error: unknown) {
      this.write(`${this.palette.red('error')} ${errorMessage(error)}\n`)
      return
    }
    const cwd = this.agent === undefined ? process.cwd() : this.agentCwd(this.agent)
    try {
      const summary = await (this.options.openDevice ?? runOpenOnDevice)(request, cwd, new AbortController().signal)
      this.write(`${this.palette.green('✓')} ${summary}\n`)
    } catch (error: unknown) {
      this.write(`${this.palette.red('error')} ${errorMessage(error)}\n`)
    }
  }

  private async commandBrowser(argument: string): Promise<void> {
    const control = this.options.browser
    if (control === undefined) {
      this.write(`${this.palette.red('error')} browser control is unavailable in this profile\n`)
      return
    }
    const trimmed = argument.trim().toLowerCase()
    const space = trimmed.search(/\s/u)
    const action = space === -1 ? trimmed : trimmed.slice(0, space)
    const rest = space === -1 ? '' : trimmed.slice(space + 1).trim()
    if (action === '' || action === 'status') {
      this.write(`${await control.status()}\n`)
      return
    }
    if (action === 'off' || action === 'disable' || action === 'stop') {
      this.write(`${this.palette.green('✓')} ${await control.disable()}\n`)
      return
    }
    if (action === 'install') {
      this.write(`${this.palette.dim('Installing the matching Playwright Chromium build (~150 MB); this can take a few minutes…')}\n`)
      this.write(`${this.palette.green('✓')} ${await control.install()}\n`)
      return
    }
    if (action === 'on' || action === 'enable' || action === 'start' || action === 'headed' || action === 'headless') {
      const headed = action === 'headed' || rest === 'headed' || rest === '--headed'
      this.write(`${this.palette.dim(`Enabling Playwright browser (${headed ? 'headed' : 'headless'})…`)}\n`)
      const summary = await control.enable(headed)
      this.write(`${this.palette.green('✓')} ${summary}\n`)
      return
    }
    this.write(`${this.palette.yellow('usage:')} /browser [status|on [headless|headed]|off|install]\n`)
  }

  private async commandPlugin(argument: string): Promise<void> {
    const trimmed = argument.trim()
    const space = trimmed.search(/\s/u)
    const action = (space === -1 ? trimmed : trimmed.slice(0, space)).toLowerCase()
    const rest = space === -1 ? '' : trimmed.slice(space + 1).trim()
    if (action === 'mcp') {
      if (rest === '') {
        this.write(`${this.palette.yellow('usage:')} /plugin mcp <mcpServers-json | single-server-json | command | url>\n`)
        return
      }
      if (this.options.mcp === undefined) {
        this.write(`${this.palette.red('error')} MCP plugin registration requires the profile config editor\n`)
        return
      }
      this.write(`${this.palette.dim('Registering MCP server plugin…')}\n`)
      const summary = await this.options.mcp.addFromPasted(rest)
      this.write(`${this.palette.green('✓')} ${summary}\n`)
      return
    }
    const control = this.options.plugins
    if (control === undefined) {
      this.write(`${this.palette.red('error')} plugin manager is unavailable in this profile\n`)
      return
    }
    if (action === '' || action === 'list') {
      const bundles = await control.listBundles()
      const shown = bundles.filter(bundle => bundle.installed || bundle.enabled || bundle.availability === 'installation')
      const available = bundles.filter(bundle => !bundle.installed && !bundle.enabled
        && bundle.availability === 'missing' && bundle.installTarget !== undefined
        && bundle.listedByDefault !== false && bundle.error === undefined)
      this.write(`${this.palette.bold(`Plugins (${shown.length})`)} ${this.palette.dim('· add|remove · enable|disable <bundle> · rows · toggle <row> · mcp <config>')}\n`)
      for (const bundle of shown) {
        const mark = bundle.enabled ? this.palette.green('[x]') : this.palette.dim('[ ]')
        const version = bundle.version === undefined ? '' : ` ${this.palette.dim(bundle.version)}`
        const description = bundle.description === undefined ? '' : `  ${this.palette.dim(compactText(bundle.description, 80))}`
        this.write(`  ${mark} ${bundle.name}${version}${description}\n`)
      }
      if (available.length > 0) {
        this.write(`\n${this.palette.bold(`Available official bundles (${available.length})`)} ${this.palette.dim('· install with /plugin add <name>')}\n`)
        for (const bundle of available) {
          const target = bundle.installTarget
          const version = target === undefined ? '' : ` ${this.palette.dim(target.version)}`
          const description = bundle.description === undefined ? '' : `  ${this.palette.dim(compactText(bundle.description, 80))}`
          this.write(`  ${this.palette.cyan(bundle.name)}${version}${description}\n`)
        }
      }
      return
    }
    if (action === 'rows' || action === 'plugins') {
      const rows = await control.listPlugins()
      const needle = rest.toLowerCase()
      const shown = needle === ''
        ? rows
        : rows.filter(row => row.entryId.toLowerCase().includes(needle) || row.moduleName.toLowerCase().includes(needle))
      this.write(`${this.palette.bold(`Plugin rows (${shown.length})`)} ${this.palette.dim('· /plugin toggle <entryId|module>')}\n`)
      for (const row of shown) {
        const mark = row.enabled ? this.palette.green('[x]') : this.palette.dim('[ ]')
        const lock = row.readOnlyReason === undefined ? '' : ` ${this.palette.dim(`(${row.readOnlyReason})`)}`
        this.write(`  ${mark} ${row.entryId}  ${this.palette.dim(row.moduleName)}${lock}\n`)
      }
      return
    }
    if (action === 'toggle' || action === 'on' || action === 'off') {
      if (rest === '') {
        this.write(`${this.palette.yellow('usage:')} /plugin toggle <entryId-or-module>\n`)
        return
      }
      const rows = await control.listPlugins()
      const needle = rest.toLowerCase()
      const matches = rows.filter(row => row.entryId.toLowerCase() === needle || row.moduleName.toLowerCase() === needle
        || row.entryId.toLowerCase().includes(needle) || row.moduleName.toLowerCase().includes(needle))
      if (matches.length === 0) {
        this.write(`${this.palette.red('error')} no plugin row matches "${rest}" — try /plugin rows\n`)
        return
      }
      if (matches.length > 1) {
        this.write(`${this.palette.yellow('ambiguous plugin row')} "${rest}" matches ${matches.length}: ${matches.slice(0, 8).map(row => row.entryId).join(', ')}\n`)
        return
      }
      const row = matches[0] as PluginRow
      let enabled = !row.enabled
      if (action === 'on') enabled = true
      else if (action === 'off') enabled = false
      this.write(`${this.palette.dim(`${enabled ? 'Enabling' : 'Disabling'} ${row.entryId}…`)}\n`)
      this.writeResult('plugin', await control.setPluginEnabled(row.entryId, enabled))
      return
    }
    if (action === 'add' || action === 'install') {
      if (rest === '') {
        this.write(`${this.palette.yellow('usage:')} /plugin add <package-or-path>\n`)
        return
      }
      const offered = (await control.listBundles()).find(bundle => bundle.name === rest
        && bundle.availability === 'missing' && bundle.installTarget !== undefined)
      const spec = offered?.installTarget?.spec ?? rest
      this.write(`${this.palette.dim(`Installing ${spec}…`)}\n`)
      const result = await control.installBundle(spec)
      this.writeResult('plugin', result)
      return
    }
    if (action === 'remove' || action === 'uninstall') {
      if (rest === '') {
        this.write(`${this.palette.yellow('usage:')} /plugin remove <bundle-name>\n`)
        return
      }
      this.write(`${this.palette.dim(`Removing ${rest}…`)}\n`)
      this.writeResult('plugin', await control.removeBundle(rest))
      return
    }
    if (action === 'enable' || action === 'disable') {
      if (rest === '') {
        this.write(`${this.palette.yellow('usage:')} /plugin ${action} <bundle-name>\n`)
        return
      }
      this.write(`${this.palette.dim(`${action === 'enable' ? 'Enabling' : 'Disabling'} ${rest}…`)}\n`)
      this.writeResult('plugin', await control.setBundleEnabled(rest, action === 'enable'))
      return
    }
    this.write(`${this.palette.red('error')} unknown plugin action "${action}" — try /plugin, /plugin add <spec>, /plugin remove <name>, /plugin enable|disable <name>\n`)
  }

  private writeResult(prefix: string, result: PluginChange): void {
    if (result.error !== undefined) {
      const detail = result.error.diagnostic === undefined ? '' : `: ${compactText(result.error.diagnostic, 240)}`
      this.write(`${this.palette.red('✗')} ${prefix} ${result.error.code}${detail}\n`)
      if (result.pendingBuilds !== undefined && result.pendingBuilds.length > 0) {
        this.write(`${this.palette.dim('pending build scripts:')} ${result.pendingBuilds.join(', ')}\n`)
      }
      return
    }
    const name = result.bundle ?? result.target
    const version = result.version === undefined ? '' : `@${result.version}`
    const changed = result.changed ? result.application : 'unchanged'
    this.write(`${this.palette.green('✓')} ${prefix} ${name}${version} (${changed})\n`)
    if (result.application === 'restart-required') {
      this.write(`${this.palette.dim('restart Mice to load this change')}\n`)
    }
  }

  private commandTools(): void {
    const control = this.toolControl()
    if (control === undefined) {
      this.write(`${this.palette.dim('tool registry is unavailable')}\n`)
      return
    }
    const tools = control.getAll()
    this.write(`${this.palette.cyan('▸')} ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim('·')} ${this.palette.bold(`Tools (${tools.length})`)} ${this.palette.dim(`· mode ${this.mode}`)}\n`)
    if (tools.length === 0) {
      this.write(`${this.palette.dim('no tools are available in this mode')}\n`)
      return
    }
    for (const tool of tools) {
      const description = tool.description === undefined ? '' : `  ${this.palette.dim(compactText(tool.description, 100))}`
      this.write(`  ${this.palette.cyan(tool.name.padEnd(14))}${description}\n`)
    }
  }

  private commandTask(argument: string): void {
    if (argument === '') {
      this.write(`${this.palette.cyan('▸')} ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim('· task mode')} ${this.mode}\n${TASK_MODES.map(mode => `  ${this.palette.cyan(mode.padEnd(8))} ${this.palette.dim(TASK_MODE_DESCRIPTIONS[mode])}`).join('\n')}\n`)
      return
    }
    const mode = argument.trim().toLowerCase()
    if (!isTaskMode(mode)) {
      this.write(`${this.palette.red('error')} unknown task mode "${argument}" (use: ${TASK_MODES.join(', ')})\n`)
      return
    }
    this.mode = mode
    this.applyTaskMode()
    this.write(`${this.palette.green('✓')} ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim('· task mode')} set to ${mode}\n`)
  }

  private commandPermission(argument: string): void {
    const control = this.options.permissionPresets
    if (control === undefined) {
      this.write(`${this.palette.dim('permission presets are unavailable')}\n`)
      return
    }
    const agent = this.requireAgent()
    if (argument === '') {
      this.write(`${this.palette.cyan('▸')} ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim('· permission')} ${control.current(agent.session)}\n${this.palette.dim('  available ')} ${control.names.join(', ')}\n`)
      return
    }
    const name = argument.trim()
    control.resolve(name)
    control.set(agent.session, name)
    this.write(`${this.palette.green('✓')} ${this.palette.bold(this.palette.cyan('mice'))} ${this.palette.dim('· permission')} set to ${name}\n`)
  }

  private async commandThink(argument: string): Promise<void> {
    const agent = this.requireAgent()
    const selection = agent.model.current()
    if (selection === undefined) {
      this.write(`${this.palette.dim('no model selected')}\n`)
      return
    }
    const info = await this.getModelInfo(selection.provider, selection.model)
    const reasoning = info?.reasoning
    if (reasoning === undefined || reasoning.efforts.length === 0) {
      this.write(`${this.palette.dim('thinking')} unsupported by ${selection.model}\n`)
      return
    }
    const current = selection.reasoningEffort ?? reasoning.defaultEffort ?? reasoning.efforts[0]?.id
    const value = argument.trim().toLowerCase()
    let next: ReturnType<typeof ReasoningEffortId> | undefined
    if (value === '') {
      next = reasoning.efforts.find(effort => effort.id !== current)?.id ?? current
    } else if (value === 'on' || value === 'off') {
      next = reasoning.efforts.find(effort => effort.id === value)?.id
    }
    if (next === undefined) {
      this.write(`${this.palette.dim(`usage: /think [${reasoning.efforts.map(effort => effort.id).join('|')}]`)}\n`)
      return
    }
    agent.model.select({ ...selection, reasoningEffort: next })
    this.write(`${this.palette.green('✓')} thinking ${next} for this session\n`)
  }

  private commandTrace(argument: string): void {
    const value = argument.trim().toLowerCase()
    if (value === 'spans' || value === 'view') {
      const spans = [...this.recentSpans]
      this.write(`${this.palette.bold('Trace spans')} ${this.palette.dim(`(${spans.length} recorded)`)} ${formatTraceSpans(spans, 20)}\n`)
      return
    }
    if (value === '') {
      this.traceEnabled = !this.traceEnabled
    } else if (value === 'on') {
      this.traceEnabled = true
    } else if (value === 'off') {
      this.traceEnabled = false
    } else {
      this.write(`${this.palette.dim('usage: /trace [on|off] (or /trace spans)')}\n`)
      return
    }
    this.write(`${this.palette.dim('trace')} ${this.traceEnabled ? 'on' : 'off'}\n`)
  }

  private async startFreshSession(): Promise<void> {
    this.clearWork()
    this.contextRam.reset()
    const previousAgent = this.agent
    const previousHandle = this.handle
    const previousListeners = this.agentListeners
    const nextHandle = await this.options.openAgent(undefined)
    for (const stop of previousListeners) stop()
    this.agentListeners = []
    this.modeRestriction?.()
    this.modeRestriction = undefined
    if (previousAgent !== undefined) {
      try {
        await this.options.sessions.flush(previousAgent.session)
        await this.recordEpisode(previousAgent)
      } catch (flushError: unknown) {
        void flushError
      }
    }
    this.attachHandle(nextHandle)
    if (previousHandle !== undefined) await previousHandle.dispose()
    this.toolNames.clear()
    this.streamPhase = 'none'
    this.phase = 'idle'
    await this.showBanner(false)
  }

  private async shutdown(code: number): Promise<void> {
    if (this.phase === 'exiting') return
    this.phase = 'exiting'
    this.stopSubagentTimer()
    this.stopWakePolling()
    this.clearWork()
    this.pasteBuffer = undefined
    this.pendingLine?.abort()
    this.pendingLine = undefined
    this.disposeRootListeners()
    this.input.close()
    const agent = this.agent
    const handle = this.handle
    try {
      if (agent !== undefined) {
        if (agent.status === 'running') agent.cancel({ kind: 'user' })
        await agent.whenIdle()
        await this.options.sessions.flush(agent.session)
        await this.recordEpisode(agent)
        const pendingTraceFlush = this.traceRecorder?.flush?.()
        if (pendingTraceFlush !== undefined) await pendingTraceFlush
      }
    } catch (error: unknown) {
      this.reportError(error)
    }
    this.modeRestriction?.()
    this.modeRestriction = undefined
    this.disposeAgentListeners()
    this.agent = undefined
    this.handle = undefined
    if (handle !== undefined) {
      try {
        await handle.dispose()
      } catch (disposeError: unknown) {
        void disposeError
      }
    }
    this.options.exit(code)
    this.exitResolve?.()
  }
}
