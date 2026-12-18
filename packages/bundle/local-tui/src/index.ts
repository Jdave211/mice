/**
 * @deepseek-ai/dsh-local-tui — interactive terminal coding-agent runner over
 * dsh-local. It mounts one live core Agent for the process, streams assistant
 * text and tool trace into the terminal, prompts for approvals, handles slash
 * commands, and persists or resumes Sessions through the ordinary registry.
 * @module @deepseek-ai/dsh-local-tui
 */

import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { Agent, AgentHandle, ModelSelection } from '@deepseek-ai/dsh-agent'
import { installModelSelection } from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-agent-default-model'
import type {} from '@deepseek-ai/dsh-agent-preset-registry'
import type {} from '@deepseek-ai/dsh-cmdline'
import type {} from '@deepseek-ai/cordis-plugin-loader'
import type {} from '@deepseek-ai/dsh-fs'
import type {} from '@deepseek-ai/dsh-permission-presets'
import type {} from '@deepseek-ai/dsh-session-query'
import { SessionQueryError } from '@deepseek-ai/dsh-session-query'
import type { SessionId, SessionOrigin } from '@deepseek-ai/dsh-session'
import { TuiApp, type ModelCatalog, type PermissionControl, type PluginControl } from './app.ts'
import { createAddMcpServerTool, addMcpFromText, type McpPluginEditor } from './mcp-plugin.ts'
import { dshHomePath } from '@deepseek-ai/dsh-home-paths'
import { createServeHttpTool } from './serve-http.ts'
import { createDocumentTool } from './documents.ts'
import { createModelWakeFromEnv } from './model-wake.ts'
import { LocalMemoryStore, createMemoryTools, type MemoryStoreControl } from './memory.ts'
import { createEmbeddingFromEnv } from './embedding.ts'
import { createDistillerFromEnv } from './distiller.ts'
import { LocalTraceRecorder, type TraceRecorder } from './trace.ts'
import { createBrowserSession, createBrowserTools, type BrowserControl } from './browser-plugin.ts'
import { DEFAULT_TASK_MODE, TASK_MODES, isTaskMode } from './modes.ts'
import { createReadlineInput, type TuiInput, type TuiOutput } from './line-input.ts'
import { createPalette, errorMessage } from './render.ts'
import { internals } from './runner-internals.ts'

export { TuiApp } from './app.ts'
export type { McpControl, ModelCatalog, PermissionControl, PluginBundleRow, PluginChange, PluginControl, PluginRow, TuiAppOptions, ToolControl } from './app.ts'
export { DEFAULT_TASK_MODE, TASK_MODES, TASK_MODE_DESCRIPTIONS, isTaskMode, taskModeDeniedTools } from './modes.ts'
export type { TaskMode } from './modes.ts'
export { createReadlineInput } from './line-input.ts'
export type { LineInput, TuiInput, TuiOutput } from './line-input.ts'
export { createPalette, compactText, formatDuration, parseSlashCommand, previewToolArguments, renderBanner, renderHelp, renderModelLine } from './render.ts'
export type { BannerInfo, Palette, SlashCommand } from './render.ts'
export { SERVE_HTTP_DEFAULT_PORT, SERVE_HTTP_HOST, createServeHttpTool, runServeHttp } from './serve-http.ts'
export { MCP_CLIENT_PLUGIN, addMcpFromText, createAddMcpServerTool, extractMcpPaste, normalizeMcpServer, parseMcpInput, registerMcpServers } from './mcp-plugin.ts'
export type { McpPluginEditor, McpServerConfig } from './mcp-plugin.ts'
export { LocalMemoryStore, createMemoryTools } from './memory.ts'
export type { MemoryConsolidationResult, MemoryEntry, LocalMemoryOptions, MemoryKind, MemorySaveInput, MemoryScope, MemorySearchOptions, MemorySource, MemoryStatus, MemoryStoreControl } from './memory.ts'
export { BROWSER_PLAYWRIGHT_PACKAGE, createBrowserSession, createBrowserTools } from './browser-plugin.ts'
export type { BrowserControl, BrowserSession } from './browser-plugin.ts'
export type { ServeHttpAction, ServeHttpRecord, ServeHttpStoreOptions, ServeHttpToolOptions } from './serve-http.ts'
export { convertDocument, createDocumentTool, markdownToHtml } from './documents.ts'
export type { ConvertDocumentInput, ConvertDocumentResult, DocumentFormat } from './documents.ts'
export { createModelWakeFromEnv, createOllamaModelWake, ollamaModelMatches } from './model-wake.ts'
export type { ModelWakeProbe, ModelWakeState, OllamaModelWakeOptions } from './model-wake.ts'
export { cosineSimilarity, createEmbeddingFromEnv, decodeVector, encodeVector, OllamaEmbeddingProvider } from './embedding.ts'
export type { EmbeddingProvider, OllamaEmbeddingOptions } from './embedding.ts'
export { createDistillerFromEnv, heuristicDistill, OllamaMemoryDistiller } from './distiller.ts'
export type { DistillEpisode, DistillExisting, DistilledKind, DistilledMemory, MemoryDistiller, OllamaDistillerOptions } from './distiller.ts'
export { ContextRam, DEFAULT_CONTEXT_RAM_BUDGETS } from './context-ram.ts'
export type { ContextRamBudgets, ContextRamSnapshot } from './context-ram.ts'
export { LocalTraceRecorder, formatTraceSpans } from './trace.ts'
export type { LocalTraceRecorderOptions, TraceRecorder, TraceSpan, TraceSpanKind } from './trace.ts'

function persistedLocalModel(path: string): string | undefined {
  const data = JSON.parse(readFileSync(path, 'utf8')) as { model?: unknown }
  if (typeof data.model !== 'string' || data.model.trim() === '') return undefined
  return data.model.trim()
}

/** Stable Cordis plugin name. */
export const name = 'local-tui'

/** Core services required before the interactive terminal can mount. */
export const inject = ['agentDefaultModel', 'agents', 'sessions', 'llm']

/** Plugin config resolved from the TUI startup service. */
export interface Config {
  /** Optional first prompt submitted after startup. */
  initialPrompt?: string
  /** Exact saved Session id to resume; absent starts a fresh Session. */
  resumeSessionId?: string
  /** Local model tag override for this invocation. */
  model?: string
  /** Permission preset applied to the Session. */
  permissionMode?: string
  /** Whether tool calls and results are traced; defaults to true. */
  trace?: boolean
  /** Whether ANSI styling is allowed; defaults to true. */
  color?: boolean
  /** Deterministic task mode for the terminal tool surface. */
  taskMode?: string
}

/** Validated config schema for the interactive runner. */
export const Config: z<Config> = z.object({
  initialPrompt: z.string(),
  resumeSessionId: z.string(),
  model: z.string(),
  permissionMode: z.string(),
  trace: z.boolean(),
  color: z.boolean(),
  taskMode: z.string(),
})

interface AdoptableHeader {
  cwd?: string | undefined
  origin?: SessionOrigin | undefined
}

function requirePresets(ctx: Context): Context['agentPresets'] {
  const presets = ctx.get('agentPresets')
  if (presets === undefined) {
    throw new Error('mice --resume requires the agentPresets service; dsh-base provides it')
  }
  return presets
}

function assertAdoptable(header: AdoptableHeader, preset: string | null, sessionId: SessionId, cwd: string): void {
  if (preset !== null) {
    throw new Error(`session "${sessionId}" runs under agent preset "${preset}", which the interactive local runner does not compose`)
  }
  if (header.origin === 'subagent') {
    throw new Error(`session "${sessionId}" is a subagent session and cannot be resumed directly`)
  }
  if (header.cwd === undefined) {
    throw new Error(`session "${sessionId}" recorded no working directory, so it cannot be resumed`)
  }
  if (header.cwd !== cwd) {
    throw new Error(`session "${sessionId}" was recorded in "${header.cwd}", not "${cwd}"`)
  }
}

interface RunnerIo {
  readonly stdin: TuiInput
  readonly stdout: TuiOutput
  readonly stderr: NodeJS.WritableStream
}

/**
 * Open the interactive terminal app and keep it running until exit.
 * @param ctx - plugin context carrying the Agent, Session, fs, LLM, and optional permission services.
 * @param config - invocation options from the TUI startup service.
 * @param exit - launcher exit callback.
 * @param io - process streams.
 */
async function run(
  ctx: Context,
  config: Config,
  exit: (code: number) => void,
  io: RunnerIo,
  memory: MemoryStoreControl,
  browser: BrowserControl | undefined,
  traceRecorder: TraceRecorder | undefined,
  modelWake: ReturnType<typeof createModelWakeFromEnv>,
): Promise<void> {
  await ctx.get('loader')?.await()
  const agents = ctx.get('agents')
  const defaultModel = ctx.get('agentDefaultModel')
  const sessions = ctx.get('sessions')
  const llm = ctx.get('llm')
  if (agents === undefined || defaultModel === undefined || sessions === undefined) return

  if (config.resumeSessionId !== undefined && config.resumeSessionId.trim() === '') {
    throw new Error('local-tui: resumeSessionId must not be blank')
  }
  if (config.model !== undefined && config.model.trim() === '') {
    throw new Error('local-tui: model must not be blank')
  }
  const taskMode = config.taskMode ?? DEFAULT_TASK_MODE
  if (!isTaskMode(taskMode)) throw new Error(`local-tui: taskMode must be one of ${TASK_MODES.join(', ')}`)
  const permissionMode = config.permissionMode
  const permissions = ctx.get('permissionPresets')
  if (permissionMode !== undefined) {
    if (permissions === undefined) throw new Error('mice --permission-mode requires the permissionPresets service')
    permissions.resolve(permissionMode)
  }

  const fs = ctx.get('fs')
  const cwd = fs === undefined ? process.cwd() : fs.processPath(await fs.resolve('.'))
  const selection = defaultModel.currentSelection()
  const baseSelection: ModelSelection = config.model === undefined
    ? { ...selection }
    : { ...selection, model: config.model }
  const applyPermission = (agent: Agent): void => {
    if (permissionMode !== undefined && permissions !== undefined) permissions.set(agent.session, permissionMode)
  }
  const setupFor = (resumed: boolean): ((agentCtx: Context, agent: Agent) => void) => (agentCtx, agent) => {
    if (resumed || config.model !== undefined) {
      const previous = agent.model.current()
      const configured: ModelSelection = { ...baseSelection }
      if (configured.reasoningEffort === undefined && previous !== undefined
        && previous.provider === configured.provider && previous.model === configured.model
        && previous.reasoningEffort !== undefined) {
        configured.reasoningEffort = previous.reasoningEffort
      }
      agent.model.select(configured)
    }
    installModelSelection(agentCtx)
  }

  const createAgent = async (): Promise<AgentHandle> => {
    const sessionId = brandString<SessionId>(`session-${randomUUID()}`)
    const handle = await agents.create({
      sessionId,
      meta: { cwd },
      agentOptions: baseSelection,
      setup: setupFor(false),
    })
    await handle.agent.whenIdle()
    applyPermission(handle.agent)
    return handle
  }

  const resumeAgent = async (resumeSessionId: string): Promise<AgentHandle> => {
    const sessionId = brandString<SessionId>(resumeSessionId)
    if (ctx.get('sessionPersistence') === undefined) {
      throw new Error('mice --resume requires the sessionPersistence service; the Session would not survive this process')
    }
    const query = ctx.get('sessionQuery')
    if (query === undefined) {
      throw new Error('mice --resume requires the sessionQuery service; dsh-base provides it')
    }
    const presets = requirePresets(ctx)
    if (agents.get(sessionId) !== undefined) {
      throw new Error(`session "${sessionId}" is already live in this process`)
    }
    try {
      using observation = await query.observeSession(sessionId)
      const observedPreset = observation.projections?.values.agentPreset
      if (observedPreset === undefined) {
        throw new Error(`session "${sessionId}" was observed without its agent preset projection, so it cannot be resumed`)
      }
      assertAdoptable(observation.header, observedPreset, sessionId, cwd)
      const handle = await agents.resume({
        resumeSessionId: sessionId,
        agentOptions: baseSelection,
        setup: setupFor(true),
      })
      await handle.agent.whenIdle()
      assertAdoptable(handle.agent.session.header, presets.presetForSession(handle.agent.session), sessionId, cwd)
      applyPermission(handle.agent)
      return handle
    } catch (error: unknown) {
      if (error instanceof SessionQueryError && error.code === 'SESSION_QUERY_SESSION_NOT_FOUND') {
        throw new Error(`session "${sessionId}" does not exist; omit --resume to start a new session`)
      }
      throw error
    }
  }

  const color = config.color !== false && io.stdout.isTTY === true && process.env.NO_COLOR === undefined
  const palette = createPalette(color)
  const input = createReadlineInput(io.stdin, io.stdout)
  const llmCatalog: ModelCatalog | undefined = llm === undefined
    ? undefined
    : {
      listModels: provider => llm.listModels(provider),
      resolveModelInfo: (provider, model, signal) => llm.resolveModelInfo(provider, model, signal),
    }
  const permissionControl: PermissionControl | undefined = permissions === undefined
    ? undefined
    : {
      get names() { return permissions.names },
      current: session => permissions.current(session),
      resolve: name => permissions.resolve(name),
      set: (session, name) => { permissions.set(session, name) },
    }
  const rawPlugins = ctx.get('pluginManager') as (PluginControl & {
    listPlugins(): Promise<readonly { entryId: string; moduleName: string; enabled: boolean; readOnlyReason?: string | undefined }[]>
  }) | undefined
  const rawEditor = ctx.get('configEditor') as McpPluginEditor | undefined
  const mcp = rawEditor === undefined ? undefined : { addFromPasted: (input: string) => addMcpFromText(rawEditor, input) }
  const plugins: PluginControl | undefined = rawPlugins === undefined
    ? undefined
    : {
      listBundles: () => rawPlugins.listBundles(),
      installBundle: spec => rawPlugins.installBundle(spec),
      removeBundle: name => rawPlugins.removeBundle(name),
      setBundleEnabled: (name, enabled) => rawPlugins.setBundleEnabled(name, enabled),
      listPlugins: () => rawPlugins.listPlugins(),
      setPluginEnabled: (id, enabled) => rawPlugins.setPluginEnabled(id, enabled),
    }
  const app = new TuiApp({
    ctx,
    input,
    output: io.stdout,
    palette,
    sessions,
    llm: llmCatalog,
    permissionPresets: permissionControl,
    plugins,
    mcp,
    memory,
    browser,
    openAgent: resumeSessionId => resumeSessionId === undefined ? createAgent() : resumeAgent(resumeSessionId),
    initialPrompt: config.initialPrompt,
    resumeSessionId: config.resumeSessionId,
    trace: config.trace,
    initialMode: taskMode,
    exit,
    traceRecorder,
    modelWake,
  })
  await app.run()
}

/**
 * Mount the interactive terminal runner.
 * @param ctx - plugin context carrying the launcher's exit callback.
 * @param config - validated TUI invocation options.
 */
export function apply(ctx: Context, config: Config): void {
  const exit = ctx.get('appExit')
  if (exit === undefined) {
    throw new Error('local-tui: the launcher must provide ctx.appExit before the tree mounts')
  }
  let selectedModel: string | undefined
  try {
    selectedModel = persistedLocalModel(dshHomePath('local-model.json'))
  } catch (_noSelectedModel) {
    // No persisted model selection yet; env overrides still configure enrichment models.
  }
  const embedding = createEmbeddingFromEnv(process.env)
  const distiller = createDistillerFromEnv(process.env, selectedModel)
  const memory = new LocalMemoryStore(process.env.DSH_MICE_MEMORY_DB ?? dshHomePath('mice-memory.db'), {
    ...(embedding === undefined ? {} : { embedding }),
    ...(distiller === undefined ? {} : { distiller }),
  })
  const traceRecorder = new LocalTraceRecorder({ directory: dshHomePath('traces') })
  const modelWake = createModelWakeFromEnv(process.env)
  const browser = createBrowserSession()
  ctx.inject(['tools'], (child) => {
    child.tools.register(createServeHttpTool())
    child.tools.register(createDocumentTool())
    child.tools.register(createAddMcpServerTool(() => ctx.get('configEditor') as McpPluginEditor | undefined))
    for (const tool of createMemoryTools(memory)) child.tools.register(tool)
    for (const tool of createBrowserTools(browser)) child.tools.register(tool)
  })
  const io: RunnerIo = { stdin: internals.stdin, stdout: internals.stdout, stderr: internals.stderr }
  void run(ctx, config, exit, io, memory, browser, traceRecorder, modelWake).catch((error: unknown) => {
    io.stderr.write(`mice: ${errorMessage(error)}\n`)
    exit(1)
  }).finally(() => {
    void browser.close()
  })
}
