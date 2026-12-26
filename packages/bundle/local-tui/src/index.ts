/**
 * @mice-ai/mice-local-tui — interactive terminal coding-agent runner over
 * mice-local. It mounts one live core Agent for the process, streams assistant
 * text and tool trace into the terminal, prompts for approvals, handles slash
 * commands, and persists or resumes Sessions through the ordinary registry.
 * @module @mice-ai/mice-local-tui
 */

import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { Context } from '@mice-ai/cordis'
import z from '@mice-ai/schemastery'
import { brandString } from '@mice-ai/mice-brand'
import type { Agent, AgentHandle, ModelSelection } from '@mice-ai/mice-agent'
import { installModelSelection } from '@mice-ai/mice-agent'
import type {} from '@mice-ai/mice-agent-default-model'
import type {} from '@mice-ai/mice-agent-preset-registry'
import type {} from '@mice-ai/mice-cmdline'
import type {} from '@mice-ai/cordis-plugin-loader'
import type {} from '@mice-ai/mice-fs'
import type {} from '@mice-ai/mice-permission-presets'
import type {} from '@mice-ai/mice-session-query'
import type {} from '@mice-ai/mice-session-title'
import type {} from '@mice-ai/mice-tools'
import type {} from '@mice-ai/mice-subagent'
import { SessionQueryError } from '@mice-ai/mice-session-query'
import {
  OllamaClient,
  installHuggingFaceModel,
  probeHuggingFaceHardware,
  writeLocalModelSelection,
} from '@mice-ai/mice-llm-ollama'
import type { SessionId, SessionOrigin } from '@mice-ai/mice-session'
import { TuiApp, type ModelCatalog, type PermissionControl, type PluginControl } from './app.ts'
import { createConnectorControl } from './connector-control.ts'
import { AUTOMATION_GUIDANCE_SECTION, automationGuidance, CONNECTOR_GUIDANCE_SECTION, connectorUsageGuidance, HARNESS_SELF_SECTION, harnessSelfGuidance, OFFICE_GUIDANCE_SECTION, officeUsageGuidance } from './model-guidance.ts'
import { MICE_GITHUB_OAUTH_CLIENT_ID } from './connectors.ts'
import { createAddMcpServerTool, addMcpFromText, type McpPluginEditor } from './mcp-plugin.ts'
import { miceHomePath } from '@mice-ai/mice-home-paths'
import { createServeHttpTool } from './serve-http.ts'
import { createOpenDeviceTool } from './open-device.ts'
import { createDocumentTool, createReadDocumentTool } from './documents.ts'
import { createModelWakeFromEnv } from './model-wake.ts'
import { createSubagentsTool } from './subagents.ts'
import { RoleProcedureStore } from './role-procedures.ts'
import { RoleTraceRecorder } from './role-trace-recorder.ts'
import { ProjectIndex, createProjectIndexTool } from './project-index.ts'
import { installSessionTitleProvider } from './session-title.ts'
import { LocalScheduleSessionController } from './schedule-host.ts'
import { LocalMemoryStore, createMemoryTools } from './memory.ts'
import { createEmbeddingFromEnv } from './embedding.ts'
import { createDistillerFromEnv } from './distiller.ts'
import { LocalTraceRecorder, type TraceRecorder } from './trace.ts'
import { createBrowserSession, createBrowserTools, type BrowserControl } from './browser-plugin.ts'
import { createInstallHuggingFaceModelTool } from './huggingface-tool.ts'
import { DEFAULT_TASK_MODE, TASK_MODES, isTaskMode } from './modes.ts'
import { createReadlineInput, type TuiInput, type TuiOutput } from './line-input.ts'
import { createPalette, errorMessage } from './render.ts'
import type {} from '@mice-ai/mice-config-editor'
import type {} from '@mice-ai/mice-credentials'
import type {} from '@mice-ai/mice-mcp-manager'
import type {} from '@mice-ai/mice-host-webserver'
import type {} from '@mice-ai/mice-system-prompt'
import { internals } from './runner-internals.ts'

export { TuiApp } from './app.ts'
export type { McpControl, ModelCatalog, ModelPullProgress, PermissionControl, PluginBundleRow, PluginChange, PluginControl, PluginRow, TuiAppOptions, ToolControl } from './app.ts'
export type { ConnectorAuth, ConnectorCategory, ConnectorConnectCallbacks, ConnectorControl, ConnectorOutcome, ConnectorSpec, ConnectorState, ConnectorStatus, OAuthConnectorAuth, StdioConnectorAuth, TokenConnectorAuth } from './connectors.ts'
export type { ConnectorControlServices, ConnectorCredentialsStore, ConnectorEditor, ConnectorEditorRow, ConnectorManager, ConnectorManagerAuthorization, ConnectorManagerStatus, ConnectorManagerView } from './connector-control.ts'
export { DEFAULT_TASK_MODE, TASK_MODES, TASK_MODE_DESCRIPTIONS, isTaskMode, taskModeDeniedTools } from './modes.ts'
export type { TaskMode } from './modes.ts'
export { createReadlineInput } from './line-input.ts'
export type { LineInput, TuiInput, TuiKey, TuiOutput } from './line-input.ts'
export { createPalette, compactText, formatDuration, parseSlashCommand, previewToolArguments, renderBanner, renderHelp, renderModelLine } from './render.ts'
export type { BannerInfo, Palette, SlashCommand } from './render.ts'
export { SERVE_HTTP_DEFAULT_PORT, SERVE_HTTP_HOST, createServeHttpTool, runServeHttp } from './serve-http.ts'
export { createOpenDeviceTool, parseOpenCommandArgument, runOpenOnDevice } from './open-device.ts'
export type { OpenDeviceOptions, OpenDeviceRequest } from './open-device.ts'
export { MCP_CLIENT_PLUGIN, addMcpFromText, createAddMcpServerTool, extractMcpPaste, normalizeMcpServer, parseMcpInput, registerMcpServers } from './mcp-plugin.ts'
export type { McpPluginEditor, McpServerConfig } from './mcp-plugin.ts'
export { LocalMemoryStore, createMemoryTools } from './memory.ts'
export { RoleProcedureStore, BUILTIN_ROLE_PROCEDURES, renderRoleProcedures } from './role-procedures.ts'
export type { RoleProcedure, RoleProcedureEvaluation, RoleProcedureInput, RoleProcedureStatus, RoleProcedureStoreOptions, RoleTraceInput } from './role-procedures.ts'
export { RoleTraceRecorder } from './role-trace-recorder.ts'
export { ProjectIndex, createProjectIndexTool } from './project-index.ts'
export type { ProjectIndexOptions, ProjectSearchHit } from './project-index.ts'
export { RepoMap, createRepoMapTool } from './repo-map.ts'
export type { RepoMapFile, RepoMapOptions, RepoMapResult, RepoMapSymbol } from './repo-map.ts'
export { checkEditedFile, checkEditedFileSyntax, formatEditFeedback, installEditFeedback } from './edit-feedback.ts'
export type { EditDiagnostic, EditFeedbackOptions } from './edit-feedback.ts'
export { installTestFeedback, isVerificationCommand, summarizeCheckFailure } from './test-feedback.ts'
export { collectWorkspaceFiles, looksLikeWorkspaceText } from './workspace-files.ts'
export type { CollectWorkspaceFilesOptions, WorkspaceFile } from './workspace-files.ts'
export type { MemoryConsolidationResult, MemoryEntry, LocalMemoryOptions, MemoryKind, MemorySaveInput, MemoryScope, MemorySearchOptions, MemorySource, MemoryStatus, MemoryStoreControl } from './memory.ts'
export {
  BROWSER_PLAYWRIGHT_PACKAGE,
  createBrowserSession,
  createBrowserTools,
  installPlaywrightChromium,
} from './browser-plugin.ts'
export type {
  BrowserControl,
  BrowserInstallProcess,
  BrowserInstallSpawn,
  BrowserSession,
  BrowserSessionOptions,
  InstallPlaywrightChromiumOptions,
} from './browser-plugin.ts'
export { createInstallHuggingFaceModelTool } from './huggingface-tool.ts'
export type { HuggingFaceInstallToolOptions } from './huggingface-tool.ts'
export type { ServeHttpAction, ServeHttpRecord, ServeHttpStoreOptions, ServeHttpToolOptions } from './serve-http.ts'
export { convertDocument, createDocumentTool, createReadDocumentTool, describeTextCoverage, markdownToHtml } from './documents.ts'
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
    throw new Error('mice --resume requires the agentPresets service; the Mice base bundle provides it')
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

function configRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {}
  return Object.fromEntries(Object.entries(value))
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
  memory: LocalMemoryStore,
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
  try {
    await memory.seedHarnessKnowledge()
  } catch (error: unknown) {
    ctx.logger.warn('local-tui: harness memory seed failed: %s', errorMessage(error))
  }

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
  let baseSelection: ModelSelection = config.model === undefined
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
      throw new Error('mice --resume requires the sessionQuery service; the Mice base bundle provides it')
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
  const ollamaBaseURL = process.env.MICE_OLLAMA_URL
    ?? process.env.MICE_LOCAL_BASE_URL
    ?? 'http://127.0.0.1:11434'
  const ollamaClient = new OllamaClient(ollamaBaseURL)
  const persistHuggingFaceSelection = async (model: string): Promise<void> => {
    await writeLocalModelSelection(miceHomePath('local-model.json'), model)
    baseSelection = { ...baseSelection, model }
  }
  ctx.inject(['tools'], (child) => {
    child.tools.register(createInstallHuggingFaceModelTool({
      install: (source, installOptions) => installHuggingFaceModel({
        pull: async (model, onProgress, signal) => {
          for await (const record of ollamaClient.pull(model, signal)) onProgress(record)
        },
        listTags: signal => ollamaClient.listTags(signal),
      }, source, {
        signal: installOptions.signal,
        hardware: probeHuggingFaceHardware(),
        onPlan: installOptions.onPlan,
        ...(installOptions.quant === undefined ? {} : { quant: installOptions.quant }),
        force: installOptions.force === true,
      }),
      persistSelection: persistHuggingFaceSelection,
    }))
  })
  const llmCatalog: ModelCatalog | undefined = llm === undefined
    ? undefined
    : {
      listModels: provider => llm.listModels(provider),
      resolveModelInfo: (provider, model, signal) => llm.resolveModelInfo(provider, model, signal),
      pullModel: async (model, onProgress, signal) => {
        for await (const progress of ollamaClient.pull(model, signal)) onProgress(progress)
      },
      deleteModel: async (model, signal) => {
        await ollamaClient.deleteModel(model, signal)
      },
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
  const configEditor = ctx.get('configEditor')
  const credentialStore = ctx.get('credentials')
  const mcpManager = ctx.get('mcpManager')
  const webServer = ctx.get('webServer')
  const connectorControl = createConnectorControl({
    editor: configEditor === undefined ? undefined : {
      rows: () => configEditor.configuration().map(row => ({
        id: row.entry.options.id,
        name: row.entry.options.name,
        config: configRecord(row.entry.options.config),
        inserted: row.inserted,
      })),
      insert: row => configEditor.insert(row),
      update: async (id, config) => {
        const row = configEditor.configuration().find(candidate => candidate.entry.options.id === id)
        if (row === undefined) throw new Error(`profile row "${id}" was not found`)
        await configEditor.editRow(row.entry, () => config)
      },
      remove: async (id) => {
        const row = configEditor.configuration().find(candidate => candidate.entry.options.id === id)
        if (row === undefined) throw new Error(`profile row "${id}" was not found`)
        await configEditor.remove(row.entry)
      },
    },
    credentials: credentialStore === undefined ? undefined : {
      describe: async (ref) => {
        const info = await credentialStore.describe(ref)
        return info.source === undefined ? { configured: info.configured } : { configured: info.configured, source: info.source }
      },
      resolve: async (ref) => {
        const value = await credentialStore.resolve(ref)
        return value === undefined ? undefined : { value: value.value }
      },
      set: (ref, value) => credentialStore.set(ref, value),
      unset: ref => credentialStore.unset(ref),
    },
    sharedGitHubClientId: MICE_GITHUB_OAUTH_CLIENT_ID,
    manager: mcpManager === undefined ? undefined : {
      list: () => mcpManager.list().map(view => ({
        name: view.name,
        status: view.status,
        ...(view.authorization === undefined ? {} : { authorization: view.authorization }),
      })),
      startAuthorization: name => mcpManager.startAuthorization(name),
      cancelAuthorization: (name, id) => mcpManager.cancelAuthorization(name, id),
      signOut: name => mcpManager.signOut(name),
    },
    ...(webServer === undefined ? {} : { webServer: { getOrigin: () => webServer.getOrigin() } }),
  })
  const app = new TuiApp({
    ctx,
    input,
    output: io.stdout,
    palette,
    sessions,
    llm: llmCatalog,
    ...(ctx.get('sessionTitle') === undefined ? {} : { sessionTitle: ctx.get('sessionTitle') }),
    persistModelSelection: async (model) => {
      await writeLocalModelSelection(miceHomePath('local-model.json'), model)
    },
    setDefaultModel: (model) => {
      baseSelection = { ...baseSelection, model }
    },
    connectors: connectorControl,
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
    selectedModel = persistedLocalModel(miceHomePath('local-model.json'))
  } catch (_noSelectedModel) {
    // No persisted model selection yet; env overrides still configure enrichment models.
  }
  const embedding = createEmbeddingFromEnv(process.env)
  const distiller = createDistillerFromEnv(process.env, selectedModel)
  const memory = new LocalMemoryStore(process.env.MICE_MEMORY_DB ?? miceHomePath('mice-memory.db'), {
    ...(embedding === undefined ? {} : { embedding }),
    ...(distiller === undefined ? {} : { distiller }),
  })
  const roleProcedures = new RoleProcedureStore(process.env.MICE_ROLE_PROCEDURES_DB ?? miceHomePath('mice-role-procedures.db'))
  const roleTraceRecorder = new RoleTraceRecorder(roleProcedures, (error) => {
    ctx.logger.warn('local-tui: role trace distillation failed: %s', errorMessage(error))
  })
  ctx.on('subagent/start', (info) => { roleTraceRecorder.start(String(info.id)) })
  ctx.on('session/event', (session, event) => { roleTraceRecorder.observe(String(session.id), event) })
  ctx.on('subagent/end', (info) => { void roleTraceRecorder.end(info) })
  const projectIndex = new ProjectIndex(process.env.MICE_PROJECT_INDEX_DIR ?? miceHomePath('project-index'), {
    ...(embedding === undefined ? {} : { embedding }),
  })
  const traceRecorder = new LocalTraceRecorder({ directory: miceHomePath('traces') })
  ctx.plugin(LocalScheduleSessionController)
  installSessionTitleProvider(ctx)
  const modelWake = createModelWakeFromEnv(process.env)
  const browser = createBrowserSession()
  ctx.inject(['systemPrompt'], (inner) => {
    inner.systemPrompt.section({
      name: HARNESS_SELF_SECTION,
      order: inner.systemPrompt.getSectionOrder('MCP_SERVERS') - 200,
      text: harnessSelfGuidance(),
      retirement: 'Mice harness self-knowledge no longer applies.',
    })
    inner.systemPrompt.section({
      name: AUTOMATION_GUIDANCE_SECTION,
      order: inner.systemPrompt.getSectionOrder('TOOL_SCHEDULE') + 5,
      text: automationGuidance(),
      retirement: 'Mice automation guidance no longer applies.',
    })
    inner.systemPrompt.section({
      name: CONNECTOR_GUIDANCE_SECTION,
      order: inner.systemPrompt.getSectionOrder('MCP_SERVERS') - 100,
      text: () => {
        const manager = inner.get('mcpManager')
        const connected = manager?.list().filter(view => view.status.state === 'connected').map(view => view.name) ?? []
        return connectorUsageGuidance(connected)
      },
      retirement: 'Connector and MCP tool guidance no longer applies.',
    })
    inner.systemPrompt.section({
      name: OFFICE_GUIDANCE_SECTION,
      order: inner.systemPrompt.getSectionOrder('TOOL_JOBS') + 10,
      text: officeUsageGuidance(),
      retirement: 'Local Office and PDF tool guidance no longer applies.',
    })
  })
  ctx.inject(['tools'], (child) => {
    child.tools.register(createServeHttpTool())
    child.tools.register(createOpenDeviceTool())
    child.tools.register(createReadDocumentTool())
    child.tools.register(createDocumentTool())
    child.tools.register(createProjectIndexTool(projectIndex))
    child.tools.register(createAddMcpServerTool(() => ctx.get('configEditor')))
    for (const tool of createMemoryTools(memory)) child.tools.register(tool)
    for (const tool of createBrowserTools(browser)) child.tools.register(tool)
  })
  ctx.inject(['tools', 'subagents'], (child) => {
    child.tools.register(createSubagentsTool(child.subagents, {
      procedures: roleProcedures,
      knownToolNames: parent => child.tools.getAll(parent).map(tool => tool.name),
    }))
  })
  const io: RunnerIo = { stdin: internals.stdin, stdout: internals.stdout, stderr: internals.stderr }
  void run(ctx, config, exit, io, memory, browser, traceRecorder, modelWake).catch((error: unknown) => {
    io.stderr.write(`mice: ${errorMessage(error)}\n`)
    exit(1)
  }).finally(() => {
    void browser.close()
  })
}
