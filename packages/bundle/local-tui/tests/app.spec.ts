import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@mice-ai/cordis'
import type { Agent, AgentHandle, AssistantStreamFrame, ModelSelection } from '@mice-ai/mice-agent'
import { brandNumber, brandString } from '@mice-ai/mice-brand'
import type { SessionTitleProviderId } from '@mice-ai/mice-session-title'
import type { SubagentRunEndInfo, SubagentRunId, SubagentRunInfo } from '@mice-ai/mice-subagent'
import type { PromptContext } from '@mice-ai/mice-system-prompt'
import {
  createAssistantMessage,
  createToolResultMessage,
  createUserMessage,
  ReasoningEffortId,
  type LlmAttemptId,
  type LlmModelInfo,
  type ToolCallId,
  type LlmResolvedModelInfo,
  type TokenUsage,
  type UserMessage,
} from '@mice-ai/mice-llm'
import type { Session, SessionEvent, SessionId, SessionSeq } from '@mice-ai/mice-session'
import { createInboxStub, createUnpublishedSession, MemorySessionDataService } from '@mice-ai/mice-agent-loop-testkit'
import { TuiApp, type ConnectorConnectCallbacks, type ConnectorControl, type LineInput, type MemoryStoreControl, type ModelCatalog, type ModelWakeProbe, type PermissionControl, type PluginControl, type TaskMode, type ToolControl, type TraceRecorder, type TraceSpan, type TuiKey } from '../src/index.ts'
import { createPalette } from '../src/render.ts'
import type { OpenDeviceRequest } from '../src/open-device.ts'

/** Scripted line input with direct event triggers for deterministic tests. */
class FakeLineInput implements LineInput {
  private readonly lineHandlers = new Set<(line: string) => void>()
  private readonly interruptHandlers = new Set<() => void>()
  private readonly closeHandlers = new Set<() => void>()
  private readonly keyHandlers = new Set<(key: TuiKey) => void>()
  readonly supportsKeyCapture = true
  promptText = ''
  prompts = 0
  clearInputs = 0
  closed = false

  onLine(handler: (line: string) => void): () => void {
    this.lineHandlers.add(handler)
    return () => { this.lineHandlers.delete(handler) }
  }

  onInterrupt(handler: () => void): () => void {
    this.interruptHandlers.add(handler)
    return () => { this.interruptHandlers.delete(handler) }
  }

  onClose(handler: () => void): () => void {
    this.closeHandlers.add(handler)
    return () => { this.closeHandlers.delete(handler) }
  }

  setPrompt(prompt: string): void {
    this.promptText = prompt
  }

  prompt(): void {
    this.prompts += 1
  }

  clearInput(): void {
    this.clearInputs += 1
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    for (const handler of [...this.closeHandlers]) handler()
  }

  type(line: string): void {
    for (const handler of [...this.lineHandlers]) handler(line)
  }

  interrupt(): void {
    for (const handler of [...this.interruptHandlers]) handler()
  }

  captureKeys(handler: (key: TuiKey) => void): () => void {
    this.keyHandlers.add(handler)
    return () => { this.keyHandlers.delete(handler) }
  }

  press(name: string, options: { readonly ctrl?: boolean; readonly sequence?: string } = {}): void {
    const key: TuiKey = {
      sequence: options.sequence ?? name,
      name,
      ...(options.ctrl === undefined ? {} : { ctrl: options.ctrl }),
    }
    for (const handler of [...this.keyHandlers]) handler(key)
  }

  keyHandlerCount(): number {
    return this.keyHandlers.size
  }
}

interface Harness {
  ctx: Context
  output: PassThrough
  text(): string
  input: FakeLineInput
  agent: Agent
  messages: UserMessage[]
  injected: UserMessage[]
  selections: ModelSelection[]
  disposedCount(): number
  exits: number[]
  flushed(): Session | undefined
  setFollowup(handler: (message: UserMessage, agent: Agent) => void | Promise<void>): void
  emit(frame: AssistantStreamFrame): void
  append(event: SessionEvent): void
  run: Promise<void>
}

const contexts: Context[] = []
afterEach(async () => {
  for (const ctx of contexts.splice(0)) await ctx.fiber.dispose()
})

async function makeSession(ctx: Context, id: string, history?: readonly SessionEvent[]): Promise<Session> {
  return await createUnpublishedSession(ctx, {
    id: brandString<SessionId>(id),
    meta: { cwd: '/work' },
    ...(history === undefined ? {} : { seed: history }),
  })
}

interface AgentState {
  agent: Agent
  messages: UserMessage[]
  injected: UserMessage[]
  selections: ModelSelection[]
  setHandler(handler: (message: UserMessage, agent: Agent) => void | Promise<void>): void
}

function makeAgent(
  ctx: Context,
  session: Session,
  onFollowup: () => (message: UserMessage, agent: Agent) => void | Promise<void>,
): AgentState {
  const messages: UserMessage[] = []
  const injected: UserMessage[] = []
  const selections: ModelSelection[] = [{ provider: 'local', model: 'qwen3.5:4b' }]
  let handler = onFollowup()
  let idle = Promise.resolve()
  let running = false
  const agent: Agent = {
    id: session.id,
    options: { provider: 'local', model: 'qwen3.5:4b' },
    session,
    model: {
      current: () => selections[selections.length - 1],
      select: (selection) => { selections.push({ ...selection }) },
    },
    inbox: createInboxStub(),
    get status() { return running ? 'running' : 'idle' },
    ctx,
    cancel: vi.fn(() => {}),
    runMaintenance: () => Promise.reject(new Error('not used')),
    send: () => {},
    followup: (message) => {
      messages.push(message)
      running = true
      idle = Promise.resolve().then(async () => {
        await handler(message, agent)
      }).finally(() => { running = false })
    },
    steer: () => {},
    inject: (message) => { injected.push(message) },
    whenIdle: async () => { await idle },
  }
  return {
    agent,
    messages,
    injected,
    selections,
    setHandler: (next) => { handler = next },
  }
}

async function harness(options: {
  color?: boolean
  trace?: boolean
  initialPrompt?: string
  resume?: boolean
  history?: readonly SessionEvent[]
  llm?: ModelCatalog
  permissions?: PermissionControl
  followup?: (message: UserMessage, agent: Agent) => void | Promise<void>
  tools?: ToolControl
  plugins?: PluginControl
  mcp?: { addFromPasted(input: string): Promise<string> }
  memory?: MemoryStoreControl
  browser?: { enable(headed: boolean): Promise<string>; disable(): Promise<string>; status(): Promise<string>; install(): Promise<string> }
  openDevice?: (request: OpenDeviceRequest, cwd: string, signal: AbortSignal) => Promise<string>
  initialMode?: TaskMode
  tty?: boolean
  traceRecorder?: TraceRecorder
  modelWake?: ModelWakeProbe
  wakePollMs?: number
  persistModelSelection?: (model: string) => Promise<void>
  setDefaultModel?: (model: string) => void
  connectors?: ConnectorControl
  sessionTitle?: { get(session: Session): { readonly title: string } | undefined }
  columns?: number
  systemPrompt?: (context: PromptContext) => void
} = {}): Promise<Harness> {
  const ctx = new Context()
  contexts.push(ctx)
  await ctx.plugin(MemorySessionDataService)
  const output = new PassThrough()
  if (options.tty === true) Object.defineProperty(output, 'isTTY', { value: true })
  if (options.columns !== undefined) Object.defineProperty(output, 'columns', { value: options.columns })
  output.setEncoding('utf8')
  let text = ''
  output.on('data', (chunk: string) => { text += chunk })
  const input = new FakeLineInput()
  let disposed = 0
  const exits: number[] = []
  let lastFlushed: Session | undefined
  let followupHandler = options.followup ?? (() => {})
  const session = await makeSession(ctx, options.resume === true ? 'session-resumed' : 'session-test-1', options.history)
  const state = makeAgent(ctx, session, () => (message, agent) => followupHandler(message, agent))
  const openAgent = async (resumeSessionId?: string): Promise<AgentHandle> => {
    if (resumeSessionId !== undefined && resumeSessionId !== 'session-resumed') {
      throw new Error('unexpected resume id')
    }
    return {
      agent: state.agent,
      dispose: async () => { disposed += 1 },
    }
  }
  if (options.systemPrompt !== undefined) {
    ctx.provide('systemPrompt', {
      getContextOrder: () => 1000,
      context: (definition: PromptContext) => {
        options.systemPrompt?.(definition)
        return () => {}
      },
    } as never)
  }
  const app = new TuiApp({
    ctx,
    input,
    output,
    palette: createPalette(options.color === true),
    sessions: {
      flush: async (target) => { lastFlushed = target; return true },
    },
    llm: options.llm,
    permissionPresets: options.permissions,
    plugins: options.plugins,
    mcp: options.mcp,
    memory: options.memory,
    browser: options.browser,
    openDevice: options.openDevice,
    openAgent,
    initialPrompt: options.initialPrompt,
    initialMode: options.initialMode,
    tools: options.tools,
    resumeSessionId: options.resume === true ? 'session-resumed' : undefined,
    trace: options.trace,
    traceRecorder: options.traceRecorder,
    modelWake: options.modelWake,
    wakePollMs: options.wakePollMs,
    persistModelSelection: options.persistModelSelection,
    setDefaultModel: options.setDefaultModel,
    connectors: options.connectors,
    sessionTitle: options.sessionTitle,
    exit: (code) => { exits.push(code) },
  })
  const emit = (frame: AssistantStreamFrame): void => {
    ctx.emit('agent/assistant-stream', { agent: state.agent, frame })
  }
  const run = app.run()
  // Let async openAgent and the banner render settle before assertions run.
  await new Promise<void>(resolve => setImmediate(resolve))
  await new Promise<void>(resolve => setImmediate(resolve))
  return {
    ctx,
    output,
    text: () => text,
    input,
    agent: state.agent,
    messages: state.messages,
    injected: state.injected,
    selections: state.selections,
    disposedCount: () => disposed,
    exits,
    flushed: () => lastFlushed,
    setFollowup: (handler) => { followupHandler = handler; state.setHandler(handler) },
    emit,
    append: (event) => { ctx.emit('session/event', session, event) },
    run,
  }
}

function frame(agent: Agent, type: 'start' | 'end'): AssistantStreamFrame
function frame(agent: Agent, type: 'chunk', chunk: Extract<AssistantStreamFrame, { type: 'chunk' }>['chunk']): AssistantStreamFrame
function frame(
  agent: Agent,
  type: 'start' | 'chunk' | 'end',
  chunk?: Extract<AssistantStreamFrame, { type: 'chunk' }>['chunk'],
): AssistantStreamFrame {
  const attemptId = brandString<LlmAttemptId>(`${agent.id}:attempt`)
  if (type === 'chunk') {
    return {
      type: 'chunk',
      attemptId,
      revision: 1,
      index: 0,
      time: 1,
      chunk: chunk ?? { type: 'text-delta', index: 0, text: '' },
    }
  }
  if (type === 'start') return { type: 'start', attemptId, revision: 1, turn: 1, step: 1 }
  return { type: 'end', attemptId, revision: 1, index: 0, outcome: { kind: 'abandoned' } }
}

function contextText(definition: PromptContext, session: Session): string {
  const value = typeof definition.text === 'function' ? definition.text({ session } as never) : definition.text
  return value ?? ''
}

function event<K extends SessionEvent['type']>(type: K, data: Extract<SessionEvent, { type: K }>['data'], extra: Record<string, unknown> = {}): SessionEvent {
  return { type, data, seq: brandNumber<SessionSeq>(1), time: 1, ...extra } as SessionEvent
}

function textEvent(text: string): SessionEvent {
  return {
    type: 'assistant/message',
    seq: brandNumber<SessionSeq>(2),
    time: 2,
    surfaceOp: 'append',
    data: {
      turn: 1,
      step: 1,
      stream: [],
      message: createAssistantMessage({
        content: [{ type: 'text', text }],
        source: { provider: 'local', model: 'qwen3.5:4b' },
      }),
    },
  }
}

describe('TuiApp', () => {
  it('offers a first-run model download through Mice when none is installed', async () => {
    let installed = false
    const pulls: string[] = []
    const persisted: string[] = []
    const setDefault = vi.fn()
    const h = await harness({
      tty: true,
      llm: {
        listModels: async () => installed ? [{ provider: 'local', id: 'qwen3.5:4b', name: 'qwen3.5:4b' }] : [],
        resolveModelInfo: async () => ({ provider: 'local', id: 'qwen3.5:4b', name: 'qwen3.5:4b', context: { contextWindow: 16384 } }),
        pullModel: async (model, onProgress) => {
          pulls.push(model)
          onProgress({ status: 'pulling manifest', total: 100, completed: 0 })
          onProgress({ status: 'downloading', total: 100, completed: 50 })
          onProgress({ status: 'success', total: 100, completed: 100 })
          installed = true
        },
      },
      persistModelSelection: async (model) => { persisted.push(model) },
      setDefaultModel: setDefault,
    })
    await vi.waitFor(() => { expect(h.text()).toContain('no local Ollama models installed') })
    expect(h.text()).toContain('Recommended')
    expect(h.text()).toContain('qwen3.5:4b')
    expect(pulls).toEqual([])
    h.input.type('y')
    await vi.waitFor(() => { expect(h.text()).toContain('downloaded qwen3.5:4b through Mice') })
    expect(pulls).toEqual(['qwen3.5:4b'])
    expect(persisted).toEqual(['qwen3.5:4b'])
    expect(setDefault).toHaveBeenCalledWith('qwen3.5:4b')
    await vi.waitFor(() => { expect(h.text()).toContain('Mice · local terminal agent') })
    h.input.type('/exit')
    await h.run
    expect(h.exits).toEqual([0])
  })

  it('skips the first-run download when declined or when a model is already installed', async () => {
    const pullModel = vi.fn()
    const declined = await harness({
      tty: true,
      llm: {
        listModels: async () => [],
        resolveModelInfo: async () => ({ provider: 'local', id: 'qwen3.5:4b', name: 'qwen3.5:4b' }),
        pullModel,
      },
    })
    await vi.waitFor(() => { expect(declined.text()).toContain('no local Ollama models installed') })
    declined.input.type('n')
    await vi.waitFor(() => { expect(declined.text()).toContain('No model downloaded') })
    await declined.run
    expect(declined.exits).toEqual([0])
    expect(pullModel).not.toHaveBeenCalled()

    const ready = await harness({
      tty: true,
      llm: {
        listModels: async () => [{ provider: 'local', id: 'qwen3.5:4b', name: 'qwen3.5:4b' }],
        resolveModelInfo: async () => ({ provider: 'local', id: 'qwen3.5:4b', name: 'qwen3.5:4b' }),
        pullModel,
      },
    })
    await vi.waitFor(() => { expect(ready.text()).toContain('Mice · local terminal agent') })
    expect(ready.text()).not.toContain('no local Ollama models installed')
    ready.input.type('/exit')
    await ready.run
  })

  it('prints a banner, streams a turn with tool trace, flushes, and exits cleanly', async () => {
    const registered = new Map<string, PromptContext>()
    const h = await harness({
      systemPrompt: (definition) => { registered.set(definition.name, definition) },
      llm: {
        listModels: async () => [],
        resolveModelInfo: async () => ({ provider: 'local', id: 'qwen3.5:4b', name: 'qwen3.5:4b', context: { contextWindow: 16384 } }),
      },
      followup: async (_message, agent) => {
        const emit = (value: AssistantStreamFrame): void => { agent.ctx.emit('agent/assistant-stream', { agent, frame: value }) }
        emit(frame(agent, 'start'))
        emit(frame(agent, 'chunk', { type: 'text-delta', index: 0, text: 'Hello' }))
        emit(frame(agent, 'chunk', { type: 'text-delta', index: 0, text: ' world' }))
        emit(frame(agent, 'end'))
        agent.ctx.emit('session/event', agent.session, event('tool/call', {
          turn: 1, step: 1, callId: brandString<ToolCallId>('call-1'), name: 'read', arguments: '{"file_path":"a.txt"}',
        }))
        agent.ctx.emit('session/event', agent.session, event('tool/result', {
          turn: 1,
          step: 1,
          message: createToolResultMessage({
            callId: brandString<ToolCallId>('call-1'),
            content: [{ type: 'text', text: 'file contents' }],
            isError: false,
          }),
        }, { surfaceOp: 'append' }))
      },
    })
    await vi.waitFor(() => { expect(h.input.prompts).toBe(1) })
    const output = h.text()
    expect(output).toContain('Mice · local terminal agent')
    expect(output).toContain('qwen3.5:4b · local · ctx 16384')
    expect(output).toContain('/work')
    expect(output).toContain('session-test-1')
    h.input.type('do the thing')
    await vi.waitFor(() => { expect(h.messages).toHaveLength(1) })
    expect(h.messages[0]?.content[0]?.type).toBe('text')
    expect(h.messages[0]?.content[0]?.type === 'text' ? h.messages[0].content[0].text : '').toBe('do the thing')
    expect(h.injected).toHaveLength(0)
    const workingMemory = registered.get('mice:working-memory')
    expect(workingMemory).toBeDefined()
    const renderedContext = contextText(workingMemory!, h.agent.session)
    expect(renderedContext).toContain('<working_memory>')
    expect(renderedContext).toContain('task: do the thing')
    await vi.waitFor(() => { expect(h.text()).toContain('Hello world') })
    await vi.waitFor(() => { expect(h.text()).toContain('⚙ mice · read a.txt') })
    await vi.waitFor(() => { expect(h.text()).toContain('✓ mice · read file contents') })
    await vi.waitFor(() => { expect(h.input.prompts).toBe(2) })
    expect(h.flushed()).toBe(h.agent.session)
    h.input.type('/exit')
    await vi.waitFor(() => { expect(h.exits).toEqual([0]) })
    await h.run
    expect(h.disposedCount()).toBe(1)
    expect(h.input.closed).toBe(true)
  })

  it('shows active subagents in the prompt and prints their findings', async () => {
    const h = await harness()
    await vi.waitFor(() => { expect(h.input.prompts).toBe(1) })
    const childId = brandString<SessionId>('child-review-1')
    const info: SubagentRunInfo = {
      runId: brandString<SubagentRunId>('run-review-1'),
      provider: 'spawn',
      parentSessionId: h.agent.session.id,
      id: childId,
      local: true,
    }
    h.ctx.emit('subagent/start', { ...info, parentSessionId: brandString<SessionId>('other') })
    expect(h.input.promptText).not.toContain('subagent working')
    h.ctx.emit('subagent/start', info)
    await vi.waitFor(() => { expect(h.input.promptText).toContain('1 subagent working') })
    expect(h.input.promptText).toContain('child-review-1')
    await new Promise(resolve => setTimeout(resolve, 300))
    expect(h.input.promptText).toContain('1 subagent working')
    h.append(event('subagent/catalog', {
      version: 3,
      childId,
      childCreatedAt: 1,
      mode: 'continuable',
      label: 'Investigate: review parser',
      name: 'review-1',
    }))
    expect(h.input.promptText).toContain('review-1')
    h.ctx.emit('subagent/end', {
      ...info,
      stopReason: 'completed',
      lastAssistantMessage: [{ type: 'text', text: 'Missing parser tests and error handling.' }],
    } satisfies SubagentRunEndInfo)
    expect(h.text()).toContain('✓ mice · subagent review-1 finished (completed)')
    expect(h.text()).toContain('Missing parser tests and error handling.')
    expect(h.input.promptText).not.toContain('subagent working')

    const second: SubagentRunInfo = {
      ...info,
      runId: brandString<SubagentRunId>('run-review-2'),
      id: brandString<SessionId>('child-review-2'),
    }
    h.ctx.emit('subagent/start', second)
    h.ctx.emit('subagent/end', { ...second, stopReason: 'error' } satisfies SubagentRunEndInfo)
    expect(h.text()).toContain('! mice · subagent child-review-2 finished (error)')
    expect(h.input.promptText).not.toContain('subagent working')
    h.input.type('/exit')
    await h.run
  })

  it('keeps subagent activity visible in the running spinner while the parent works', async () => {
    let release: (() => void) | undefined
    const h = await harness({
      tty: true,
      followup: async () => {
        await new Promise<void>((resolve) => { release = resolve })
      },
    })
    await vi.waitFor(() => { expect(h.input.prompts).toBe(1) })
    const childId = brandString<SessionId>('child-running-1')
    const firstRun = {
      runId: brandString<SubagentRunId>('run-running-1'),
      provider: 'spawn',
      parentSessionId: h.agent.session.id,
      id: childId,
      local: true,
    } satisfies SubagentRunInfo
    h.ctx.emit('subagent/start', firstRun)
    await vi.waitFor(() => { expect(h.input.promptText).toContain('1 subagent working') })
    await new Promise(resolve => setTimeout(resolve, 300))
    h.input.type('keep working')
    await vi.waitFor(() => { expect(h.messages).toHaveLength(1) })
    await vi.waitFor(() => {
      expect(h.text()).toContain('Thinking… · 1 subagent working (child-running-1)')
    })
    await new Promise(resolve => setTimeout(resolve, 300))
    const secondRun = {
      ...firstRun,
      runId: brandString<SubagentRunId>('run-running-2'),
      id: brandString<SessionId>('child-running-2'),
    } satisfies SubagentRunInfo
    h.ctx.emit('subagent/start', secondRun)
    await vi.waitFor(() => {
      expect(h.text()).toContain('Thinking… · 2 subagents working (child-running-1, child-running-2)')
    })
    h.ctx.emit('subagent/end', {
      ...firstRun,
      stopReason: 'completed',
    } satisfies SubagentRunEndInfo)
    await vi.waitFor(() => { expect(h.text()).toContain('subagent child-running-1 finished (completed)') })
    h.ctx.emit('subagent/end', {
      ...secondRun,
      stopReason: 'completed',
    } satisfies SubagentRunEndInfo)
    await vi.waitFor(() => { expect(h.text()).toContain('subagent child-running-2 finished (completed)') })
    const promptsBefore = h.input.prompts
    release?.()
    await vi.waitFor(() => { expect(h.input.prompts).toBeGreaterThan(promptsBefore) })
    h.input.type('/exit')
    await h.run
  })

  it('keeps the working prompt after a parent turn while two subagents run', async () => {
    let release: (() => void) | undefined
    const h = await harness({
      followup: async () => {
        await new Promise<void>((resolve) => { release = resolve })
      },
    })
    await vi.waitFor(() => { expect(h.input.prompts).toBe(1) })
    const firstId = brandString<SessionId>('child-turn-1')
    const secondId = brandString<SessionId>('child-turn-2')
    const runs = [
      { runId: brandString<SubagentRunId>('run-turn-1'), id: firstId },
      { runId: brandString<SubagentRunId>('run-turn-2'), id: secondId },
    ]
    for (const run of runs) {
      h.ctx.emit('subagent/start', {
        ...run,
        provider: 'spawn',
        parentSessionId: h.agent.session.id,
        local: true,
      } satisfies SubagentRunInfo)
    }
    h.input.type('work while children run')
    await vi.waitFor(() => { expect(h.messages).toHaveLength(1) })
    h.append(event('subagent/catalog', {
      version: 3,
      childId: firstId,
      childCreatedAt: 1,
      mode: 'continuable',
      label: 'Review parser',
      name: 'review-alpha',
    }))
    h.append(event('subagent/catalog', {
      version: 3,
      childId: secondId,
      childCreatedAt: 1,
      mode: 'continuable',
      label: 'Review lexer',
      name: 'review-beta',
    }))
    release?.()
    await vi.waitFor(() => { expect(h.input.promptText).toContain('review-alpha') })
    expect(h.input.promptText).toContain('2 subagents working')
    expect(h.input.promptText).toContain('review-beta')
    for (const run of runs) {
      h.ctx.emit('subagent/end', {
        ...run,
        provider: 'spawn',
        parentSessionId: h.agent.session.id,
        local: true,
        stopReason: 'completed',
      } satisfies SubagentRunEndInfo)
    }
    await vi.waitFor(() => { expect(h.input.promptText).not.toContain('subagent working') })
    h.input.type('/exit')
    await h.run
  })

  it('keeps active and completed subagent results in the runtime context', async () => {
    const registered = new Map<string, PromptContext>()
    const h = await harness({
      systemPrompt: (definition) => { registered.set(definition.name, definition) },
    })
    await vi.waitFor(() => { expect(registered.has('mice:subagent-findings')).toBe(true) })
    const definition = registered.get('mice:subagent-findings')!
    expect(definition.name).toBe('mice:subagent-findings')
    expect(definition.order).toBe(1010)
    expect(definition.interpolate).toBe(false)
    const render = typeof definition.text === 'function' ? definition.text : () => definition.text
    expect(render({})).toBe('')
    expect(render({ session: h.agent.session })).toBe('')
    const childId = brandString<SessionId>('child-context-1')
    h.ctx.emit('subagent/start', {
      runId: brandString<SubagentRunId>('run-context-1'),
      provider: 'spawn',
      parentSessionId: h.agent.session.id,
      id: childId,
      local: true,
    } satisfies SubagentRunInfo)
    expect(render({ session: h.agent.session })).toContain('Active background subagents')
    expect(render({ session: h.agent.session })).toContain('child-context-1')
    h.append(event('subagent/catalog', {
      version: 3,
      childId,
      childCreatedAt: 1,
      mode: 'continuable',
      label: 'Investigate: parser gap',
      name: 'context-review',
    }))
    expect(render({ session: h.agent.session })).toContain('context-review')
    const other = await makeSession(h.ctx, 'other-session')
    expect(render({ session: other })).toBe('')
    h.append(event('user/message', {
      content: [{ type: 'text', text: 'plain user message' }],
      source: { kind: 'user' },
    } as never))
    h.append(event('user/message', {
      content: [
        { type: 'text', text: 'Background subagent context-review finished and will do no further work unless you send it more.' },
        { type: 'text', text: 'Its closing message:' },
        { type: 'text', text: 'Found a parser gap in src/parser.ts.' },
      ],
      source: { kind: 'subagent-settled' },
    } as never))
    expect(render({ session: h.agent.session })).toContain('Found a parser gap in src/parser.ts.')
    h.ctx.emit('subagent/end', {
      runId: brandString<SubagentRunId>('run-context-1'),
      provider: 'spawn',
      parentSessionId: h.agent.session.id,
      id: childId,
      local: true,
      stopReason: 'completed',
      lastAssistantMessage: [{ type: 'text', text: 'Found a parser gap in src/parser.ts.' }],
    } satisfies SubagentRunEndInfo)
    const after = render({ session: h.agent.session })
    expect(after).not.toContain('Active background subagents')
    expect(after).toContain('Found a parser gap in src/parser.ts.')
    h.input.type('/exit')
    await h.run
  })

  it('renders a generated session title in the banner and announces later title updates without widths wrapping', async () => {
    const resumed = await harness({
      resume: true,
      columns: 76,
      sessionTitle: { get: () => ({ title: 'CFA Study Planner' }) },
      followup: async (_message, agent) => {
        agent.ctx.emit('agent/assistant-stream', { agent, frame: frame(agent, 'start') })
        agent.ctx.emit('agent/assistant-stream', { agent, frame: frame(agent, 'chunk', { type: 'text-delta', index: 0, text: 'Ready.' }) })
        agent.ctx.emit('agent/assistant-stream', { agent, frame: frame(agent, 'end') })
      },
    })
    await vi.waitFor(() => { expect(resumed.input.prompts).toBe(1) })
    expect(resumed.text()).toContain('session CFA Study Planner')
    expect(resumed.text()).toContain('(resumed)')
    for (const line of resumed.text().split('\n')) expect(line.length).toBeLessThanOrEqual(76)
    resumed.input.type('continue')
    await vi.waitFor(() => { expect(resumed.text()).toContain('Ready.') })
    expect(resumed.text().match(/session CFA Study Planner/gu)).toHaveLength(1)
    resumed.input.type('/exit')
    await resumed.run

    const fresh = await harness({
      sessionTitle: { get: () => undefined },
      followup: async (_message, agent) => {
        agent.ctx.emit('session/event', agent.session, event('session/title', {
          title: 'Fallback words', messageSeqs: [], source: { kind: 'fallback' },
        }))
        agent.ctx.emit('session/event', agent.session, event('session/title', {
          title: 'Rock Paper Scissors Review', messageSeqs: [], source: { kind: 'provider', provider: brandString<SessionTitleProviderId>('test-title') },
        }))
        agent.ctx.emit('agent/assistant-stream', { agent, frame: frame(agent, 'start') })
        agent.ctx.emit('agent/assistant-stream', { agent, frame: frame(agent, 'chunk', { type: 'text-delta', index: 0, text: 'Done.' }) })
        agent.ctx.emit('agent/assistant-stream', { agent, frame: frame(agent, 'end') })
      },
    })
    await vi.waitFor(() => { expect(fresh.input.prompts).toBe(1) })
    expect(fresh.text()).toContain('session new session')
    fresh.input.type('review the game')
    await vi.waitFor(() => { expect(fresh.text()).toContain('Rock Paper Scissors Review') })
    expect(fresh.text()).not.toContain('session Fallback words')
    fresh.input.type('/exit')
    await fresh.run
  })

  it('handles empty input, running hints, fallback messages, errors, and Ctrl-C', async () => {
    let release: (() => void) | undefined
    const h = await harness({
      followup: async () => {
        await new Promise<void>((resolve) => { release = resolve })
      },
    })
    h.input.type('   ')
    expect(h.input.prompts).toBe(2)
    h.input.type('slow task')
    await vi.waitFor(() => { expect(h.messages).toHaveLength(1) })
    expect(h.text()).toContain('Thinking…')
    h.input.type('ignored while running')
    await vi.waitFor(() => { expect(h.text()).toContain('agent is running — Ctrl-C cancels') })
    h.input.interrupt()
    expect(h.input.clearInputs).toBe(1)
    expect(h.agent.cancel).toHaveBeenCalledWith({ kind: 'user' })
    expect(h.text()).toContain('^C cancelling')
    release?.()
    await vi.waitFor(() => { expect(h.input.prompts).toBe(2) })
    h.append(event('step/start', { turn: 1, step: 1 }))
    h.append(textEvent('fallback text'))
    expect(h.text()).toContain('fallback text')
    h.ctx.emit('agent/error', { agent: h.agent, turn: 1, step: 1, error: new Error('network down') })
    expect(h.text()).toContain('✗ network down')
    h.append(event('turn/end', { turn: 1, reason: { kind: 'completed' } }))
    const prompts = h.input.prompts
    h.input.interrupt()
    await vi.waitFor(() => { expect(h.input.prompts).toBe(prompts + 1) })
    h.input.type('/exit')
    await h.run
  })

  it('renders reasoning, failed tools, turn errors, and trace toggling', async () => {
    const h = await harness({
      followup: async (_message, agent) => {
        const emit = (value: AssistantStreamFrame): void => { agent.ctx.emit('agent/assistant-stream', { agent, frame: value }) }
        const append = (value: SessionEvent): void => { agent.ctx.emit('session/event', agent.session, value) }
        emit(frame(agent, 'start'))
        emit(frame(agent, 'chunk', { type: 'reasoning-delta', index: 0, text: 'thinking about it' }))
        emit(frame(agent, 'chunk', { type: 'text-delta', index: 0, text: 'answer' }))
        emit(frame(agent, 'chunk', { type: 'tool-call-delta', index: 0, id: brandString<ToolCallId>('c'), argumentsDelta: '{}' }))
        emit(frame(agent, 'end'))
        append(event('tool/call', { turn: 1, step: 1, callId: brandString<ToolCallId>('c1'), name: 'bash', arguments: '{"command":"false"}' }))
        append(event('tool/result', {
          turn: 1,
          step: 1,
          message: createToolResultMessage({
            callId: brandString<ToolCallId>('c1'),
            content: [],
            isError: true,
          }),
        }, { surfaceOp: 'append' }))
        append(event('turn/end', { turn: 1, reason: { kind: 'error', error: { message: 'provider failed', code: 'PROVIDER' } } }))
      },
    })
    h.input.type('go')
    await vi.waitFor(() => { expect(h.text()).toContain('thinking about it') })
    await vi.waitFor(() => { expect(h.text()).toContain('answer') })
    await vi.waitFor(() => { expect(h.text()).toContain('⚙ mice · bash false') })
    await vi.waitFor(() => { expect(h.text()).toContain('✗ mice · bash') })
    await vi.waitFor(() => { expect(h.text()).toContain('provider failed') })
    h.input.type('/trace off')
    await vi.waitFor(() => { expect(h.text()).toContain('trace off') })
    h.append(event('tool/call', { turn: 1, step: 1, callId: brandString<ToolCallId>('c2'), name: 'read', arguments: '{"path":"x"}' }))
    expect(h.text()).not.toContain('⚙ mice · read')
    h.input.type('/trace')
    await vi.waitFor(() => { expect(h.text()).toContain('trace on') })
    h.input.type('/trace maybe')
    await vi.waitFor(() => { expect(h.text()).toContain('usage: /trace [on|off]') })
    h.input.type('/exit')
    await h.run
  })

  it('streams thinking separately, renders markdown without markers, and toggles /think', async () => {
    const models: LlmModelInfo[] = [{ provider: 'local', id: 'qwen3.5:4b', name: 'qwen3.5:4b' }]
    const llm: ModelCatalog = {
      listModels: async () => models,
      resolveModelInfo: async (provider, model): Promise<LlmResolvedModelInfo> => ({
        provider,
        id: model,
        name: model,
        context: { contextWindow: 16384 },
        defaultMaxTokens: 4096,
        inputModalities: ['text'],
        reasoning: {
          efforts: [
            { id: ReasoningEffortId('off'), name: 'off' },
            { id: ReasoningEffortId('on'), name: 'on' },
          ],
          defaultEffort: ReasoningEffortId('off'),
        },
      }),
    }
    const h = await harness({
      llm,
      trace: false,
      followup: async (_message, agent) => {
        const emit = (value: AssistantStreamFrame): void => { agent.ctx.emit('agent/assistant-stream', { agent, frame: value }) }
        emit(frame(agent, 'start'))
        emit(frame(agent, 'chunk', { type: 'reasoning-delta', index: 0, text: 'checking the repo' }))
        emit(frame(agent, 'chunk', { type: 'text-delta', index: 0, text: 'Use **bold** and `code`' }))
        emit(frame(agent, 'end'))
      },
    })
    h.input.type('inspect')
    await vi.waitFor(() => { expect(h.text()).toContain('Use bold and code') })
    expect(h.text()).toContain('· thinking')
    expect(h.text()).toContain('checking the repo')
    expect(h.text()).not.toContain('**bold**')
    h.input.type('/profile')
    await vi.waitFor(() => { expect(h.text()).toMatch(/thinking\s+off/u) })
    h.input.type('/think')
    await vi.waitFor(() => { expect(h.text()).toContain('thinking on for this session') })
    expect(h.selections.at(-1)).toEqual({ provider: 'local', model: 'qwen3.5:4b', reasoningEffort: 'on' })
    h.input.type('/think off')
    await vi.waitFor(() => { expect(h.text()).toContain('thinking off for this session') })
    h.input.type('/think maybe')
    await vi.waitFor(() => { expect(h.text()).toContain('usage: /think [off|on]') })
    h.input.type('/exit')
    await h.run
  })

  it('runs slash commands for help, models, model, profile, permission, clear, and unknown commands', async () => {
    const models: LlmModelInfo[] = [
      { provider: 'local', id: 'qwen3.5:4b', name: 'qwen3.5:4b', description: '4.5B · nvfp4' },
      { provider: 'local', id: 'mimo:9b', name: 'mimo:9b' },
    ]
    const set = vi.fn()
    const permissions: PermissionControl = {
      names: ['read-only', 'workspace-write'],
      current: () => 'workspace-write',
      resolve: (name) => {
        if (name !== 'read-only' && name !== 'workspace-write') throw new Error(`unknown preset "${name}"`)
        return {}
      },
      set,
    }
    const llm: ModelCatalog = {
      listModels: async () => models,
      resolveModelInfo: async (provider, model): Promise<LlmResolvedModelInfo> => ({
        provider,
        id: model,
        name: model,
        context: { contextWindow: 16384 },
        defaultMaxTokens: 4096,
        inputModalities: ['text', 'image'],
        description: 'local model',
      }),
    }
    const h = await harness({ llm, permissions, color: true })
    const plain = (): string => h.text().replace(/\x1b\[[0-9;?]*[A-Za-z]/gu, '')
    h.input.type('/help')
    await vi.waitFor(() => { expect(plain()).toContain('Commands') })
    h.input.type('/models')
    await vi.waitFor(() => { expect(plain()).toContain('* qwen3.5:4b') })
    expect(plain()).toContain('mimo:9b')
    h.input.type('/model')
    await vi.waitFor(() => { expect(plain()).toContain('local/qwen3.5:4b') })
    h.input.type('/model missing')
    await vi.waitFor(() => { expect(plain()).toContain('model "missing" is not installed') })
    h.input.type('/model mimo:9b')
    await vi.waitFor(() => { expect(plain()).toContain('model set to mimo:9b') })
    expect(h.selections[h.selections.length - 1]).toEqual({ provider: 'local', model: 'mimo:9b' })
    h.input.type('/profile')
    await vi.waitFor(() => { expect(plain()).toMatch(/max output\s+4096 tokens/u) })
    expect(plain()).toContain('text, image')
    h.input.type('/permission')
    await vi.waitFor(() => { expect(plain()).toContain('permission workspace-write') })
    h.input.type('/permission read-only')
    await vi.waitFor(() => { expect(plain()).toContain('permission set to read-only') })
    expect(set).toHaveBeenCalledWith(h.agent.session, 'read-only')
    h.input.type('/permission nope')
    await vi.waitFor(() => { expect(plain()).toContain('unknown preset "nope"') })
    h.input.type('/clear')
    await vi.waitFor(() => { expect(h.text()).toContain('\x1b[2J') })
    h.input.type('/bogus')
    await vi.waitFor(() => { expect(plain()).toContain('unknown command /bogus') })
    h.input.type('/exit')
    await h.run
  })

  it('lists downloadable models and download commands from /model available', async () => {
    const llm: ModelCatalog = {
      listModels: async () => [{ provider: 'local', id: 'qwen3.5:4b', name: 'qwen3.5:4b' }],
      resolveModelInfo: async (provider, model): Promise<LlmResolvedModelInfo> => ({
        provider,
        id: model,
        name: model,
        context: { contextWindow: 16384 },
        defaultMaxTokens: 4096,
        inputModalities: ['text', 'image'],
      }),
    }
    const h = await harness({ llm })
    const plain = (): string => h.text().replace(/\x1b\[[0-9;?]*[A-Za-z]/gu, '')
    h.input.type('/model')
    await vi.waitFor(() => { expect(plain()).toContain('/model available [filter]') })
    const initial = plain().length
    h.input.type('/model available')
    await vi.waitFor(() => { expect(plain().slice(initial)).toContain('downloadable local models') })
    const listed = plain().slice(initial)
    expect(listed).toContain('qwen3.5:4b')
    expect(listed).toContain('gemma4:12b')
    expect(listed).toContain('qwen4:35b-a3b')
    expect(listed).toContain('/models use <tag>')
    expect(listed).toContain('mice models use <tag>')
    expect(listed).toContain('/models pull <tag>')
    expect(listed).toContain('mice models pull <tag>')
    expect(listed).toContain('/models use qwen3.5:4b')
    const beforeFilter = plain().length
    h.input.type('/model available gemma')
    await vi.waitFor(() => { expect(plain().slice(beforeFilter)).toContain('gemma4:26b') })
    const filtered = plain().slice(beforeFilter)
    expect(filtered).toContain('gemma4:12b')
    expect(filtered).not.toContain('  qwen3.5:4b')
    const beforeMissing = plain().length
    h.input.type('/model available nonexistent-model')
    await vi.waitFor(() => { expect(plain().slice(beforeMissing)).toContain('no downloadable models match') })
    h.input.type('/model missing')
    await vi.waitFor(() => { expect(plain()).toContain('Download and switch with: /models use missing') })
    expect(plain()).toContain('mice models use missing')
    h.input.type('/exit')
    await h.run
  })

  it('reports missing catalog and permission services, empty catalogs, and unset models', async () => {
    const h = await harness()
    h.input.type('/models')
    await vi.waitFor(() => { expect(h.text()).toContain('model catalog is unavailable') })
    h.input.type('/model tag')
    await vi.waitFor(() => { expect(h.text()).toContain('model set to tag') })
    h.input.type('/profile')
    await vi.waitFor(() => { expect(h.text()).toMatch(/context\s+unknown tokens/u) })
    h.input.type('/think')
    await vi.waitFor(() => { expect(h.text()).toContain('thinking unsupported by tag') })
    h.input.type('/permission')
    await vi.waitFor(() => { expect(h.text()).toContain('permission presets are unavailable') })
    h.input.type('/model')
    await vi.waitFor(() => { expect(h.text()).toContain('local/tag') })
    h.input.type('/exit')
    await h.run
    const empty = await harness({ llm: {
      listModels: async () => [],
      resolveModelInfo: async () => ({ provider: 'local', id: 'none', name: 'none' }),
    } })
    empty.input.type('/models')
    await vi.waitFor(() => { expect(empty.text()).toContain('no models installed for provider local') })
    expect(empty.text()).toContain('/model available')
    empty.input.type('/exit')
    await empty.run
    const unavailable = await harness({
      llm: {
        listModels: async () => [],
        resolveModelInfo: async () => { throw new Error('down') },
      },
    })
    unavailable.input.type('/profile')
    await vi.waitFor(() => { expect(unavailable.text()).toMatch(/context\s+unknown tokens/u) })
    unavailable.input.type('/exit')
    await unavailable.run
  })

  it('renders resumed history and starts a fresh session with /new', async () => {
    const setupCtx = new Context()
    contexts.push(setupCtx)
    await setupCtx.plugin(MemorySessionDataService)
    const seed = await makeSession(setupCtx, 'session-seed')
    seed.append('turn/start', { turn: 1 })
    seed.append('user/message', createUserMessage({
      content: [{ type: 'text', text: 'old question' }],
      source: { kind: 'user' },
    }), { surfaceOp: 'append' })
    seed.append('assistant/message', {
      turn: 1,
      step: 1,
      stream: [],
      message: createAssistantMessage({
        content: [{ type: 'text', text: 'old answer' }],
        source: { provider: 'local', model: 'qwen3.5:4b' },
      }),
    }, { surfaceOp: 'append' })
    seed.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
    const h = await harness({
      resume: true,
      history: seed.snapshotEvents(),
    })
    expect(h.text()).toContain('(resumed)')
    expect(h.text()).toContain('old question')
    expect(h.text()).toContain('old answer')
    h.input.type('/new')
    await vi.waitFor(() => { expect(h.disposedCount()).toBe(1) })
    h.input.type('/exit')
    await h.run
  })

  it('runs an initial prompt with trace disabled and renders reasoning', async () => {
    const h = await harness({
      initialPrompt: 'hello there',
      trace: false,
      followup: async (_message, agent) => {
        const emit = (value: AssistantStreamFrame): void => { agent.ctx.emit('agent/assistant-stream', { agent, frame: value }) }
        agent.ctx.emit('session/event', agent.session, event('tool/call', { turn: 1, step: 1, callId: brandString<ToolCallId>('c'), name: 'read', arguments: '{"path":"a"}' }))
        emit(frame(agent, 'start'))
        emit(frame(agent, 'chunk', { type: 'reasoning-delta', index: 0, text: 'hmm\n' }))
        emit(frame(agent, 'chunk', { type: 'reasoning-delta', index: 0, text: '' }))
        emit(frame(agent, 'chunk', { type: 'text-delta', index: 0, text: 'done' }))
        emit(frame(agent, 'end'))
      },
    })
    await vi.waitFor(() => { expect(h.messages).toHaveLength(1) })
    await vi.waitFor(() => { expect(h.text()).toContain('done') })
    expect(h.text()).not.toContain('⚙ mice · read')
    h.input.type('/exit')
    await h.run
  })

  it('ignores non-text stream chunks and treats input close as exit', async () => {
    const h = await harness({
      followup: async (_message, agent) => {
        const emit = (value: AssistantStreamFrame): void => { agent.ctx.emit('agent/assistant-stream', { agent, frame: value }) }
        emit(frame(agent, 'start'))
        emit(frame(agent, 'chunk', { type: 'text-delta', index: 0, text: '' }))
        emit(frame(agent, 'chunk', { type: 'usage', usage: { inputTokens: 1, outputTokens: 2 } satisfies TokenUsage }))
        emit(frame(agent, 'chunk', { type: 'block-start', index: 0, blockType: 'text' }))
        emit(frame(agent, 'end'))
      },
    })
    h.input.type('go')
    await vi.waitFor(() => { expect(h.input.prompts).toBe(2) })
    h.input.close()
    await vi.waitFor(() => { expect(h.exits).toEqual([0]) })
    await h.run
  })


  it('lists tools and switches deterministic task modes with scoped restrictions', async () => {
    let denied: readonly string[] | undefined
    let disposedRestrictions = 0
    const restrict = vi.fn((filter: { deny?: readonly string[]; allow?: readonly string[] }) => {
      denied = filter.deny
      return () => { disposedRestrictions += 1; denied = undefined }
    })
    const tools: ToolControl = {
      getAll: () => [
        { name: 'read', description: 'Read a file' },
        { name: 'write', description: 'Write a file' },
        { name: 'bash', description: 'Run a shell command' },
        { name: 'web_search', description: 'Search the web' },
        { name: 'web_fetch', description: 'Fetch a URL' },
      ],
      restrict,
    }
    const h = await harness({ tools, initialMode: 'coding' })
    expect(h.text()).toMatch(/mode\s+coding · 5 tools/u)
    h.input.type('/tools')
    await vi.waitFor(() => { expect(h.text()).toContain('Tools (5)') })
    expect(h.text()).toContain('web_search')
    expect(h.text()).toContain('Search the web')
    h.input.type('/task search')
    await vi.waitFor(() => { expect(h.text()).toContain('task mode set to search') })
    expect(restrict).toHaveBeenCalledWith({ deny: ['read', 'write', 'bash'] })
    expect(denied).toEqual(['read', 'write', 'bash'])
    h.input.type('/task')
    await vi.waitFor(() => { expect(h.text()).toContain('structured extraction') })
    h.input.type('/task nope')
    await vi.waitFor(() => { expect(h.text()).toContain('unknown task mode "nope"') })
    h.input.type('/task coding')
    await vi.waitFor(() => { expect(h.text()).toContain('task mode set to coding') })
    expect(disposedRestrictions).toBeGreaterThanOrEqual(1)
    expect(denied).toBeUndefined()
    h.input.type('/exit')
    await h.run
    expect(disposedRestrictions).toBeGreaterThanOrEqual(1)
  })

  it('reports a missing tool registry for /tools', async () => {
    const h = await harness()
    h.input.type('/tools')
    await vi.waitFor(() => { expect(h.text()).toContain('tool registry is unavailable') })
    h.input.type('/exit')
    await h.run
  })

  it('shows a live thinking status and spinner while a turn waits for the model', async () => {
    let release: (() => void) | undefined
    const h = await harness({
      tty: true,
      color: true,
      followup: async () => {
        await new Promise<void>((resolve) => { release = resolve })
      },
    })
    h.input.type('wait for me')
    await vi.waitFor(() => { expect(h.text()).toContain('Thinking…') })
    expect(h.text()).toContain('\r\x1b[2K')
    expect(h.text()).toContain('  \x1b[36m✻')
    release?.()
    await vi.waitFor(() => { expect(h.input.prompts).toBe(2) })
    h.input.type('/exit')
    await h.run
  })

  it('shows still-running and connector-aware activity after streamed text and while calling MCP tools', async () => {
    let release: (() => void) | undefined
    const h = await harness({
      tty: true,
      followup: async (_message, agent) => {
        const emit = (value: AssistantStreamFrame): void => { agent.ctx.emit('agent/assistant-stream', { agent, frame: value }) }
        const append = (value: SessionEvent): void => { agent.ctx.emit('session/event', agent.session, value) }
        emit(frame(agent, 'start'))
        emit(frame(agent, 'chunk', { type: 'text-delta', index: 0, text: "I'll use the Gmail MCP server." }))
        emit(frame(agent, 'end'))
        await new Promise<void>((resolve) => { release = resolve })
        append(event('tool/call', {
          turn: 1, step: 1, callId: brandString<ToolCallId>('gmail-load'), name: 'mcp__gmail__load_tools',
          arguments: '{"tools":["search_emails"]}',
        }))
        append(event('tool/result', {
          turn: 1,
          step: 1,
          message: createToolResultMessage({
            callId: brandString<ToolCallId>('gmail-load'),
            content: [{ type: 'text', text: 'Loaded: mcp__gmail__search_emails.' }],
            isError: false,
          }),
        }, { surfaceOp: 'append' }))
        append(event('tool/call', {
          turn: 1, step: 1, callId: brandString<ToolCallId>('gmail-search'), name: 'mcp__gmail__search_emails',
          arguments: '{"query":"from:someone@example.com"}',
        }))
        append(event('tool/result', {
          turn: 1,
          step: 1,
          message: createToolResultMessage({
            callId: brandString<ToolCallId>('gmail-search'),
            content: [{ type: 'text', text: 'Latest email found.' }],
            isError: false,
          }),
        }, { surfaceOp: 'append' }))
      },
    })
    h.input.type('what was my latest email received')
    await vi.waitFor(() => { expect(h.text()).toContain("I'll use the Gmail MCP server.") })
    await vi.waitFor(() => { expect(h.text()).toContain('Thinking…') })
    expect(h.text()).toContain('  ✻')
    release?.()
    await vi.waitFor(() => { expect(h.text()).toContain('⚙ mice · Gmail MCP · load tools') })
    expect(h.text()).toContain('Loading Gmail MCP tools…')
    await vi.waitFor(() => { expect(h.text()).toContain('✓ mice · Gmail MCP · load tools') })
    await vi.waitFor(() => { expect(h.text()).toContain('⚙ mice · Gmail MCP · search_emails') })
    expect(h.text()).toContain('Contacting Gmail MCP server (search_emails)…')
    await vi.waitFor(() => { expect(h.text()).toContain('✓ mice · Gmail MCP · search_emails') })
    await vi.waitFor(() => { expect(h.input.prompts).toBe(2) })
    h.input.type('/exit')
    await h.run
  })

  it('starts connector activity as soon as a streamed tool-call name arrives', async () => {
    let release: (() => void) | undefined
    const h = await harness({
      tty: true,
      followup: async (_message, agent) => {
        const emit = (value: AssistantStreamFrame): void => { agent.ctx.emit('agent/assistant-stream', { agent, frame: value }) }
        emit(frame(agent, 'start'))
        emit(frame(agent, 'chunk', { type: 'text-delta', index: 0, text: 'Checking your calendar.' }))
        emit(frame(agent, 'chunk', {
          type: 'tool-call-delta', index: 1, id: brandString<ToolCallId>('calendar-call'),
          name: 'mcp__google-calendar__list_events', argumentsDelta: '{"calendarId":"primary"}',
        }))
        emit(frame(agent, 'chunk', {
          type: 'tool-call-delta', index: 1, id: brandString<ToolCallId>('calendar-call'),
          name: 'mcp__google-calendar__list_events', argumentsDelta: '{}',
        }))
        emit(frame(agent, 'chunk', {
          type: 'tool-call-delta', index: 2, id: brandString<ToolCallId>('custom-call'),
          name: 'mcp__notes__search', argumentsDelta: '{}',
        }))
        emit(frame(agent, 'end'))
        await new Promise<void>((resolve) => { release = resolve })
      },
    })
    h.input.type('check my calendar')
    await vi.waitFor(() => { expect(h.text()).toContain('Contacting Google Calendar MCP server (list_events)…') })
    expect(h.text()).toContain('Checking your calendar.')
    expect(h.text()).toContain('Contacting notes MCP server (search)…')
    expect(h.text()).not.toContain('mcp__notes__search')
    release?.()
    await vi.waitFor(() => { expect(h.input.prompts).toBe(2) })
    h.input.type('/exit')
    await h.run
  })

  it('tracks background turns started while idle and restores the prompt', async () => {
    const h = await harness()
    const prompts = h.input.prompts
    h.append(event('turn/start', { turn: 2 }))
    expect(h.text()).toContain('Thinking…')
    await vi.waitFor(() => { expect(h.input.prompts).toBe(prompts + 1) })
    expect(h.flushed()).toBe(h.agent.session)
    h.input.type('/exit')
    await vi.waitFor(() => { expect(h.exits).toEqual([0]) })
    await h.run
  })

  it('lists and manages profile bundles through /plugin', async () => {
    const bundles = [
      { name: '@mice-ai/mice-local', version: '0.2.0', enabled: true, installed: true, optional: false, description: 'Local profile' },
      { name: '@mice-ai/mice-extra', version: '1.0.0', enabled: false, installed: false, optional: true },
      { name: '@mice-ai/mice-shipped', version: '0.2.0', enabled: false, installed: false, optional: true, availability: 'installation' as const, description: 'Shipped optional' },
      { name: '@mice-ai/mice-on-demand', enabled: false, installed: false, optional: false, official: true, availability: 'missing' as const, installTarget: { spec: '@mice-ai/mice-on-demand@0.2.3', version: '0.2.3' }, description: 'Official catalog bundle' },
    ]
    const installBundle = vi.fn(async (spec: string) => ({
      changed: true,
      application: 'restart-required',
      bundle: spec === '@mice-ai/mice-on-demand@0.2.3' ? '@mice-ai/mice-on-demand' : spec,
      target: spec,
      version: '1.2.3',
    }))
    const removeBundle = vi.fn(async (name: string) => ({
      changed: false, application: 'overridden', target: name, error: { code: 'not-removable', diagnostic: 'built in' },
      pendingBuilds: ['esbuild'],
    }))
    const setBundleEnabled = vi.fn(async (name: string, enabled: boolean) => ({
      changed: true, application: 'applied', bundle: name, target: name, version: '1.0.0', enabled,
    }))
    const setPluginEnabled = vi.fn(async (id: string, enabled: boolean) => ({
      changed: true, application: 'applied', target: id, enabled,
    }))
    const plugins: PluginControl = {
      listBundles: async () => bundles,
      installBundle,
      removeBundle,
      setBundleEnabled,
      listPlugins: async () => [
        { entryId: 'tool-skill', moduleName: '@mice-ai/mice-tool-skill', enabled: true },
        { entryId: 'tool-subagent', moduleName: '@mice-ai/mice-tool-subagent', enabled: false },
        { entryId: 'raw-row', moduleName: '@mice-ai/mice-raw', enabled: true, readOnlyReason: 'unaddressable' },
      ],
      setPluginEnabled,
    }
    const h = await harness({ plugins })
    const plain = (): string => h.text().replace(/\x1b\[[0-9;?]*[A-Za-z]/gu, '')
    h.input.type('/plugin')
    await vi.waitFor(() => { expect(plain()).toContain('Plugins (2)') })
    expect(plain()).toContain('[x] @mice-ai/mice-local 0.2.0  Local profile')
    expect(plain()).toContain('[ ] @mice-ai/mice-shipped 0.2.0  Shipped optional')
    expect(plain()).toContain('Available official bundles (1)')
    expect(plain()).toContain('@mice-ai/mice-on-demand 0.2.3  Official catalog bundle')
    h.input.type('/plugin rows subagent')
    await vi.waitFor(() => { expect(plain()).toContain('Plugin rows (1)') })
    expect(plain()).toContain('[ ] tool-subagent  @mice-ai/mice-tool-subagent')
    h.input.type('/plugin rows raw')
    await vi.waitFor(() => { expect(plain()).toContain('(unaddressable)') })
    h.input.type('/plugin toggle subagent')
    await vi.waitFor(() => { expect(plain()).toContain('✓ plugin tool-subagent (applied)') })
    expect(setPluginEnabled).toHaveBeenCalledWith('tool-subagent', true)
    h.input.type('/plugin toggle tool')
    await vi.waitFor(() => { expect(plain()).toContain('ambiguous plugin row "tool" matches 2') })
    h.input.type('/plugin toggle nothing')
    await vi.waitFor(() => { expect(plain()).toContain('no plugin row matches "nothing"') })
    h.input.type('/plugin toggle')
    await vi.waitFor(() => { expect(plain()).toContain('usage: /plugin toggle <entryId-or-module>') })
    h.input.type('/plugin add @scope/extra')
    await vi.waitFor(() => { expect(plain()).toContain('✓ plugin @scope/extra@1.2.3 (restart-required)') })
    expect(plain()).toContain('restart Mice to load this change')
    expect(installBundle).toHaveBeenCalledWith('@scope/extra')
    h.input.type('/plugin add @mice-ai/mice-on-demand')
    await vi.waitFor(() => { expect(plain()).toContain('✓ plugin @mice-ai/mice-on-demand@1.2.3 (restart-required)') })
    expect(plain()).toContain('Installing @mice-ai/mice-on-demand@0.2.3…')
    expect(installBundle).toHaveBeenCalledWith('@mice-ai/mice-on-demand@0.2.3')
    h.input.type('/plugin remove @mice-ai/mice-core')
    await vi.waitFor(() => { expect(plain()).toContain('✗ plugin not-removable: built in') })
    expect(plain()).toContain('pending build scripts: esbuild')
    h.input.type('/plugin enable @mice-ai/mice-extra')
    await vi.waitFor(() => { expect(plain()).toContain('✓ plugin @mice-ai/mice-extra@1.0.0 (applied)') })
    expect(setBundleEnabled).toHaveBeenCalledWith('@mice-ai/mice-extra', true)
    h.input.type('/plugin disable @mice-ai/mice-extra')
    await vi.waitFor(() => { expect(setBundleEnabled).toHaveBeenLastCalledWith('@mice-ai/mice-extra', false) })
    h.input.type('/plugin add')
    await vi.waitFor(() => { expect(plain()).toContain('usage: /plugin add <package-or-path>') })
    h.input.type('/plugin remove')
    await vi.waitFor(() => { expect(plain()).toContain('usage: /plugin remove <bundle-name>') })
    h.input.type('/plugin enable')
    await vi.waitFor(() => { expect(plain()).toContain('usage: /plugin enable <bundle-name>') })
    h.input.type('/plugin bogus')
    await vi.waitFor(() => { expect(plain()).toContain('unknown plugin action "bogus"') })
    h.input.type('/exit')
    await h.run
  })

  it('registers pasted MCP configuration through /plugin mcp', async () => {
    const addFromPasted = vi.fn(async (input: string) => `Added MCP server for ${input}`)
    const h = await harness({ mcp: { addFromPasted } })
    const plain = (): string => h.text().replace(/\x1b\[[0-9;?]*[A-Za-z]/gu, '')
    h.input.type('/plugin mcp {"mcpServers":{"github":{"command":"npx"}}}')
    await vi.waitFor(() => { expect(plain()).toContain('✓ Added MCP server for {"mcpServers"') })
    expect(plain()).toContain('Registering MCP server plugin…')
    expect(addFromPasted).toHaveBeenCalledWith('{"mcpServers":{"github":{"command":"npx"}}}')
    h.input.type('/plugin mcp')
    await vi.waitFor(() => { expect(plain()).toContain('usage: /plugin mcp <mcpServers-json') })
    h.input.type('/exit')
    await h.run
    const missing = await harness()
    missing.input.type('/plugin mcp https://example.com/mcp')
    await vi.waitFor(() => { expect(missing.text()).toContain('MCP plugin registration requires the profile config editor') })
    missing.input.type('/exit')
    await missing.run
  })

  it('auto-registers pasted MCP JSON in regular chat before asking the model', async () => {
    const addFromPasted = vi.fn(async (_text: string) => 'Added MCP server "github" as profile plugin mcp-github.')
    const h = await harness({ mcp: { addFromPasted } })
    const plain = (): string => h.text().replace(/\x1b\[[0-9;?]*[A-Za-z]/gu, '')
    h.input.type('Please connect {"mcpServers":{"github":{"command":"npx"}}} for me')
    await vi.waitFor(() => { expect(plain()).toContain('✓ Added MCP server "github"') })
    await vi.waitFor(() => { expect(h.messages).toHaveLength(1) })
    expect(addFromPasted).toHaveBeenCalledWith('{"mcpServers":{"github":{"command":"npx"}}}')
    const message = h.messages[0]?.content[0]
    expect(message).toMatchObject({ type: 'text' })
    const text = message?.type === 'text' ? message.text : ''
    expect(text).toContain('Do not call add_mcp_server')
    expect(text).toContain('User request: Please connect [pasted MCP configuration] for me')
    expect(text).not.toContain('mcpServers')
    h.input.type('/exit')
    await h.run
  })

  it('collects multi-line pasted JSON before running a chat turn', async () => {
    const addFromPasted = vi.fn(async (_text: string) => 'Added MCP server "github" as profile plugin mcp-github.')
    const h = await harness({ mcp: { addFromPasted } })
    h.input.type('{')
    expect(h.messages).toHaveLength(0)
    expect(h.input.promptText).toContain('…')
    h.input.type('  "mcpServers": {')
    h.input.type('    "github": {"command": "npx", "args": ["-y", "@modelcontextprotocol/server-github"]}')
    h.input.type('  }')
    expect(h.messages).toHaveLength(0)
    h.input.type('}')
    await vi.waitFor(() => { expect(addFromPasted).toHaveBeenCalledTimes(1) })
    expect(addFromPasted.mock.calls[0]?.[0]).toContain('"mcpServers"')
    await vi.waitFor(() => { expect(h.messages).toHaveLength(1) })
    await vi.waitFor(() => { expect(h.input.prompts).toBe(6) })
    h.input.type('/exit')
    await h.run
  })

  it('recalls, saves, searches, forgets, clears memory, and records a session episode', async () => {
    const saved = { id: 7, kind: 'profile' as const, scope: 'user' as const, title: undefined, text: 'Prefers pnpm', cwd: undefined, sourceSession: undefined, source: 'user' as const, createdAt: 1, updatedAt: 1 }
    const memory: MemoryStoreControl = {
      save: vi.fn(async () => saved),
      search: vi.fn(async () => [saved]),
      recent: vi.fn(async () => [saved]),
      forget: vi.fn(async () => true),
      clear: vi.fn(async () => 3),
      recordSession: vi.fn(async () => undefined),
      recallForPrompt: vi.fn(async () => '<memory_context>\n- [profile] Prefers pnpm\n</memory_context>\n\n'),
      formatEntries: entries => entries.map(entry => `#${entry.id} ${entry.text}`).join('\n'),
      status: vi.fn(async () => ({
        total: 1,
        counts: { fact: 0, profile: 1, procedure: 0, episode: 0 },
        pendingConsolidation: 0,
        consolidationEvery: 4,
        embeddingAvailable: false,
      })),
      consolidate: vi.fn(async () => ({ ran: false, episodes: 0, added: 0, updated: 0, pruned: 0, usedSummaryModel: false, reason: 'no-pending-episodes' })),
    }
    const registered = new Map<string, PromptContext>()
    const h = await harness({ memory, systemPrompt: (definition) => { registered.set(definition.name, definition) } })
    const plain = (): string => h.text().replace(/\x1b\[[0-9;?]*[A-Za-z]/gu, '')
    h.input.type('which package manager do I prefer?')
    await vi.waitFor(() => { expect(plain()).toContain('↺ recalled saved memory') })
    await vi.waitFor(() => { expect(h.messages).toHaveLength(1) })
    expect(h.messages[0]?.content[0]?.type === 'text' ? h.messages[0].content[0].text : '').toBe('which package manager do I prefer?')
    expect(h.injected).toHaveLength(0)
    const workingMemory = registered.get('mice:working-memory')
    expect(workingMemory).toBeDefined()
    expect(contextText(workingMemory!, h.agent.session)).toContain('Prefers pnpm')
    h.input.type('/remember Prefers pnpm')
    await vi.waitFor(() => { expect(plain()).toContain('✓ remembered #7: Prefers pnpm') })
    expect(memory.save).toHaveBeenCalledWith({ kind: 'profile', scope: 'user', text: 'Prefers pnpm' })
    h.input.type('/remember')
    await vi.waitFor(() => { expect(plain()).toContain('usage: /remember <durable fact or preference>') })
    h.input.type('/memory')
    await vi.waitFor(() => { expect(plain()).toContain('#7 Prefers pnpm') })
    h.input.type('/memory pnpm')
    await vi.waitFor(() => { expect(memory.search).toHaveBeenCalledWith('pnpm', expect.objectContaining({ limit: 10 })) })
    h.input.type('/memory forget 7')
    await vi.waitFor(() => { expect(plain()).toContain('✓ forgot memory #7') })
    h.input.type('/memory forget bad')
    await vi.waitFor(() => { expect(plain()).toContain('memory id must be a positive integer') })
    h.input.type('/memory forget')
    await vi.waitFor(() => { expect(plain()).toContain('usage: /memory forget <id>') })
    h.input.type('/learn Deploy: run tests then build')
    await vi.waitFor(() => { expect(plain()).toContain('✓ learned procedure #7: Deploy') })
    expect(memory.save).toHaveBeenCalledWith(expect.objectContaining({ kind: 'procedure', scope: 'project', title: 'Deploy', text: 'run tests then build' }))
    h.input.type('/learn')
    await vi.waitFor(() => { expect(plain()).toContain('usage: /learn <title>: <reusable steps>') })
    h.input.type('/memory clear')
    await vi.waitFor(() => { expect(plain()).toContain('✓ cleared 3 memory items') })
    await vi.waitFor(() => { expect(h.input.prompts).toBeGreaterThan(10) })
    h.input.type('/exit')
    await h.run
    expect(memory.recordSession).toHaveBeenCalledWith(h.agent.session)
  })

  it('exposes context RAM, skills, memory status, search help, and trace spans with citation checks', async () => {
    const saved = { id: 9, kind: 'procedure' as const, scope: 'project' as const, title: 'Release', text: 'Run tests then build', cwd: '/work', sourceSession: undefined, source: 'user' as const, createdAt: 1, updatedAt: 1 }
    const memory: MemoryStoreControl = {
      save: vi.fn(async () => saved),
      search: vi.fn(async () => [saved]),
      recent: vi.fn(async () => [saved]),
      forget: vi.fn(async () => true),
      clear: vi.fn(async () => 1),
      recordSession: vi.fn(async () => undefined),
      recallForPrompt: vi.fn(async () => ''),
      formatEntries: entries => entries.map(entry => `#${entry.id} ${entry.title ?? ''} ${entry.text}`).join('\n'),
      status: vi.fn(async () => ({
        total: 3,
        counts: { fact: 1, profile: 0, procedure: 1, episode: 1 },
        pendingConsolidation: 1,
        consolidationEvery: 4,
        embeddingModel: 'nomic-embed-text',
        embeddingAvailable: true,
        summaryModel: 'qwen3.5:1b',
        lastConsolidationAt: 1234,
      })),
      consolidate: vi.fn(async () => ({ ran: true, episodes: 1, added: 1, updated: 0, pruned: 0, usedSummaryModel: true })),
    }
    const spans: TraceSpan[] = []
    const recorder: TraceRecorder = { record: (span) => { spans.push(span) } }
    const h = await harness({ memory, traceRecorder: recorder })
    const plain = (): string => h.text().replace(/\x1b\[[0-9;?]*[A-Za-z]/gu, '')
    h.input.type('/skills')
    await vi.waitFor(() => { expect(plain()).toContain('#9 Release Run tests then build') })
    h.input.type('/context')
    await vi.waitFor(() => { expect(plain()).toContain('task: (none)') })
    h.input.type('/memory status')
    await vi.waitFor(() => { expect(plain()).toContain('nomic-embed-text') })
    expect(plain()).toContain('qwen3.5:1b')
    h.input.type('/memory consolidate')
    await vi.waitFor(() => { expect(plain()).toContain('consolidated 1 episode(s): +1 added') })
    h.input.type('/search json')
    await vi.waitFor(() => { expect(plain()).toContain('MICE_SEARXNG_URL=http://127.0.0.1:8080 mice') })
    h.input.type('/search status')
    await vi.waitFor(() => { expect(plain()).toContain('playwright headless Chromium') })
    h.input.type('/trace spans')
    await vi.waitFor(() => { expect(plain()).toContain('No trace spans recorded yet.') })
    h.setFollowup(async (_message, agent) => {
      const emit = (value: AssistantStreamFrame): void => { agent.ctx.emit('agent/assistant-stream', { agent, frame: value }) }
      const append = (value: SessionEvent): void => { agent.ctx.emit('session/event', agent.session, value) }
      append(event('step/start', { turn: 1, step: 1 }))
      append(event('tool/call', { turn: 1, step: 1, callId: brandString<ToolCallId>('web-1'), name: 'web_search', arguments: '{"queries":["x"]}' }))
      append(event('tool/result', {
        turn: 1,
        step: 1,
        message: createToolResultMessage({
          callId: brandString<ToolCallId>('web-1'),
          content: [{ type: 'text', text: 'External web content follows.\nSources:\n- [X](https://example.com/page)' }],
          isError: false,
        }),
      }, { surfaceOp: 'append' }))
      append(event('step/end', { turn: 1, step: 1 }))
      emit(frame(agent, 'start'))
      emit(frame(agent, 'chunk', { type: 'text-delta', index: 0, text: 'Answer without a link' }))
      emit(frame(agent, 'end'))
      append(event('turn/end', { turn: 1, reason: { kind: 'completed' } }))
    })
    h.input.type('look up the score')
    await vi.waitFor(() => { expect(plain()).toContain('note: answer did not cite a search source URL') })
    await vi.waitFor(() => { expect(h.input.prompts).toBeGreaterThanOrEqual(9) })
    expect(spans.map(span => span.kind)).toEqual(expect.arrayContaining(['turn', 'context', 'memory', 'model', 'tool']))
    const turnSpan = spans.find(span => span.kind === 'turn')
    expect(turnSpan?.attrs).toMatchObject({ sources: 1, cited: false })
    h.setFollowup(async (_message, agent) => {
      const emit = (value: AssistantStreamFrame): void => { agent.ctx.emit('agent/assistant-stream', { agent, frame: value }) }
      const append = (value: SessionEvent): void => { agent.ctx.emit('session/event', agent.session, value) }
      append(event('step/start', { turn: 2, step: 1 }))
      append(event('tool/call', { turn: 2, step: 1, callId: brandString<ToolCallId>('fetch-1'), name: 'web_fetch', arguments: '{"url":"https://www.liverpoolfc.com/fixtures"}' }))
      append(event('tool/result', {
        turn: 2,
        step: 1,
        message: createToolResultMessage({
          callId: brandString<ToolCallId>('fetch-1'),
          content: [{ type: 'text', text: 'Fetched https://www.liverpoolfc.com/fixtures (HTTP 200)\n\nHull City next' }],
          isError: false,
        }),
      }, { surfaceOp: 'append' }))
      append(event('step/end', { turn: 2, step: 1 }))
      emit(frame(agent, 'start'))
      emit(frame(agent, 'chunk', { type: 'text-delta', index: 0, text: 'Next is Hull City: https://www.liverpoolfc.com/fixtures' }))
      emit(frame(agent, 'end'))
      append(event('turn/end', { turn: 2, reason: { kind: 'completed' } }))
    })
    h.input.type('who is next?')
    await vi.waitFor(() => { expect(h.input.prompts).toBeGreaterThanOrEqual(10) })
    const fetchedTurn = spans.filter(span => span.kind === 'turn').at(-1)
    expect(fetchedTurn?.attrs).toMatchObject({ sources: 1, cited: true })
    h.input.type('/trace spans')
    await vi.waitFor(() => { expect(plain()).toContain('Trace spans') })
    expect(plain()).toContain('web_search')
    h.input.type('/exit')
    await h.run
  })

  it('shows a separate wake-up phase and duration before thinking', async () => {
    let probes = 0
    const modelWake: ModelWakeProbe = {
      isAwake: async () => {
        probes += 1
        return probes > 1
      },
    }
    const spans: TraceSpan[] = []
    const h = await harness({
      modelWake,
      wakePollMs: 10,
      traceRecorder: { record: (span) => { spans.push(span) } },
      followup: async (_message, agent) => {
        await new Promise(resolve => setTimeout(resolve, 80))
        const emit = (value: AssistantStreamFrame): void => { agent.ctx.emit('agent/assistant-stream', { agent, frame: value }) }
        emit(frame(agent, 'start'))
        emit(frame(agent, 'chunk', { type: 'text-delta', index: 0, text: 'Awake now' }))
        emit(frame(agent, 'end'))
      },
    })
    const plain = (): string => h.text().replace(/\x1b\[[0-9;?]*[A-Za-z]/gu, '')
    h.input.type('hello')
    await vi.waitFor(() => { expect(plain()).toContain('Waking qwen3.5:4b…') })
    await vi.waitFor(() => { expect(plain()).toContain('✓ qwen3.5:4b awake in') })
    await vi.waitFor(() => { expect(plain()).toContain('Awake now') })
    await vi.waitFor(() => { expect(h.input.prompts).toBeGreaterThanOrEqual(2) })
    const turn = spans.find(span => span.kind === 'turn')
    expect(turn?.attrs?.wakeMs).toEqual(expect.any(Number))
    expect(Number(turn?.attrs?.wakeMs)).toBeGreaterThan(0)
    h.input.type('/exit')
    await h.run
  })

  it('resolves the wake phase when response chunks arrive first', async () => {
    const modelWake: ModelWakeProbe = { isAwake: async () => false }
    const h = await harness({
      modelWake,
      wakePollMs: 1000,
      followup: async (_message, agent) => {
        const emit = (value: AssistantStreamFrame): void => { agent.ctx.emit('agent/assistant-stream', { agent, frame: value }) }
        emit(frame(agent, 'start'))
        emit(frame(agent, 'chunk', { type: 'text-delta', index: 0, text: 'Fast reply' }))
        emit(frame(agent, 'end'))
      },
    })
    const plain = (): string => h.text().replace(/\x1b\[[0-9;?]*[A-Za-z]/gu, '')
    h.input.type('hello')
    await vi.waitFor(() => { expect(plain()).toContain('Fast reply') })
    expect(plain()).toContain('qwen3.5:4b awake in')
    await vi.waitFor(() => { expect(h.input.prompts).toBeGreaterThanOrEqual(2) })
    h.input.type('/exit')
    await h.run
  })

  it('controls browser tools through /browser', async () => {
    const enable = vi.fn(async (headed: boolean) => `Playwright browser started (${headed ? 'headed' : 'headless'} Chromium).`)
    const disable = vi.fn(async () => 'Playwright browser stopped.')
    const status = vi.fn(async () => 'Playwright browser is off.')
    const install = vi.fn(async () => 'Playwright Chromium 1.2.3 installed. The browser and Playwright web search can start now.')
    const h = await harness({ browser: { enable, disable, status, install } })
    const plain = (): string => h.text().replace(/\x1b\[[0-9;?]*[A-Za-z]/gu, '')
    h.input.type('/browser')
    await vi.waitFor(() => { expect(plain()).toContain('Playwright browser is off.') })
    expect(status).toHaveBeenCalledWith()
    h.input.type('/browser on headed')
    await vi.waitFor(() => { expect(enable).toHaveBeenCalledWith(true) })
    await vi.waitFor(() => { expect(plain()).toContain('✓ Playwright browser started (headed Chromium).') })
    h.input.type('/browser headless')
    await vi.waitFor(() => { expect(enable).toHaveBeenLastCalledWith(false) })
    h.input.type('/browser off')
    await vi.waitFor(() => { expect(plain()).toContain('✓ Playwright browser stopped.') })
    expect(disable).toHaveBeenCalled()
    h.input.type('/browser install')
    await vi.waitFor(() => { expect(plain()).toContain('Installing the matching Playwright Chromium build') })
    await vi.waitFor(() => { expect(plain()).toContain('✓ Playwright Chromium 1.2.3 installed.') })
    expect(install).toHaveBeenCalledWith()
    h.input.type('/browser weird')
    await vi.waitFor(() => { expect(plain()).toContain('usage: /browser [status|on [headless|headed]|off|install]') })
    await vi.waitFor(() => { expect(h.input.prompts).toBeGreaterThanOrEqual(6) })
    h.input.type('/exit')
    await h.run
    const missing = await harness()
    missing.input.type('/browser')
    await vi.waitFor(() => { expect(missing.text()).toContain('browser control is unavailable') })
    missing.input.type('/exit')
    await missing.run
  })

  it('opens files, folders, and websites through /open', async () => {
    const calls: Array<{ request: OpenDeviceRequest; cwd: string }> = []
    const h = await harness({
      openDevice: async (request, cwd) => {
        calls.push({ request, cwd })
        return request.url === undefined ? `Opened ${request.path}` : `Opened ${request.url}`
      },
    })
    const plain = (): string => h.text().replace(/\x1b\[[0-9;?]*[A-Za-z]/gu, '')
    h.input.type('/open https://example.com/news')
    await vi.waitFor(() => { expect(plain()).toContain('✓ Opened https://example.com/news') })
    h.input.type('/open localhost:3000/dashboard')
    await vi.waitFor(() => { expect(plain()).toContain('✓ Opened http://localhost:3000/dashboard') })
    h.input.type('/open "docs/report.pdf"')
    await vi.waitFor(() => { expect(plain()).toContain('✓ Opened docs/report.pdf') })
    h.input.type('/open')
    await vi.waitFor(() => { expect(plain()).toContain('usage: /open <path-or-url>') })
    expect(calls.map(call => call.request)).toEqual([
      { url: 'https://example.com/news' },
      { url: 'http://localhost:3000/dashboard' },
      { path: 'docs/report.pdf' },
    ])
    expect(calls.every(call => call.cwd.length > 0)).toBe(true)
    h.input.type('/exit')
    await h.run
  })

  it('exports the session trace as JSONL through /export', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mice-export-'))
    try {
      const target = join(dir, 'nested', 'trace.jsonl')
      const h = await harness()
      h.input.type('hello trace')
      await vi.waitFor(() => { expect(h.messages).toHaveLength(1) })
      await vi.waitFor(() => { expect(h.input.prompts).toBe(2) })
      h.input.type(`/export ${target}`)
      await vi.waitFor(() => { expect(h.text()).toContain('exported') })
      const lines = (await readFile(target, 'utf8')).trim().split('\n').map(line => JSON.parse(line) as { kind: string; sessionId?: string; eventCount?: number; type?: string })
      expect(lines[0]).toMatchObject({ kind: 'trace-header', sessionId: 'session-test-1' })
      expect(lines.slice(1).every(line => line.kind === 'session-event')).toBe(true)
      await vi.waitFor(() => { expect(h.input.prompts).toBe(3) })
      h.input.type('/exit')
      await h.run
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('reports unavailable memory for /remember and /memory', async () => {
    const h = await harness()
    h.input.type('/remember a fact')
    await vi.waitFor(() => { expect(h.text()).toContain('memory store is unavailable') })
    h.input.type('/memory')
    await vi.waitFor(() => { expect(h.text()).toContain('memory store is unavailable') })
    h.input.type('/exit')
    await h.run
  })

  it('reports a missing plugin manager for /plugin', async () => {
    const h = await harness()
    h.input.type('/plugin')
    await vi.waitFor(() => { expect(h.text()).toContain('plugin manager is unavailable') })
    h.input.type('/exit')
    await h.run
  })

  it('answers approval requests for its agent, prompts for no, and delegates other agents', async () => {
    let release: (() => void) | undefined
    const h = await harness({
      followup: async () => { await new Promise<void>((resolve) => { release = resolve }) },
    })
    const fallback = () => Promise.resolve('unavailable' as const)
    const otherAgent: Agent = { ...h.agent, id: brandString<SessionId>('other') }
    await expect(h.ctx.waterfall('approval/request', {
      agent: otherAgent,
      toolName: 'bash',
    }, fallback)).resolves.toBe('unavailable')
    h.input.type('go')
    await vi.waitFor(() => { expect(h.messages).toHaveLength(1) })
    const yes = h.ctx.waterfall('approval/request', {
      agent: h.agent,
      toolName: 'bash',
      reason: 'needs write',
    }, fallback)
    await vi.waitFor(() => { expect(h.text()).toContain('Allow bash?') })
    expect(h.text()).toContain('needs write')
    h.input.type('y')
    await expect(yes).resolves.toBe('allowed-once')
    const no = h.ctx.waterfall('approval/request', {
      agent: h.agent,
      toolName: 'edit',
      displayReason: { en: 'edit this file' },
    }, fallback)
    await vi.waitFor(() => { expect(h.text()).toContain('edit this file') })
    h.input.type('n')
    await expect(no).resolves.toBe('rejected')
    const controller = new AbortController()
    const aborted = h.ctx.waterfall('approval/request', {
      agent: h.agent,
      toolName: 'write',
      signal: controller.signal,
    }, fallback)
    controller.abort()
    await expect(aborted).resolves.toBe('cancelled')
    release?.()
    await vi.waitFor(() => { expect(h.input.prompts).toBe(2) })
    h.input.type('/exit')
    await h.run
  })
  it('downloads and switches models from slash commands and /mice alias', async () => {
    const installed = new Set(['qwen3.5:4b'])
    const pulls: string[] = []
    const persisted: string[] = []
    const llm: ModelCatalog = {
      listModels: async () => [...installed].map(id => ({ provider: 'local', id, name: id })),
      resolveModelInfo: async (provider, model): Promise<LlmResolvedModelInfo> => ({
        provider,
        id: model,
        name: model,
        context: { contextWindow: 16384 },
      }),
      pullModel: async (model, onProgress, signal) => {
        pulls.push(model)
        onProgress({ status: 'pulling manifest' })
        onProgress({ status: 'pulling layer', completed: 512_000_000, total: 1_024_000_000 })
        if (signal?.aborted === true) throw new DOMException('aborted', 'AbortError')
        installed.add(model)
      },
    }
    const h = await harness({
      llm,
      persistModelSelection: async (model) => { persisted.push(model) },
    })
    const plain = (): string => h.text().replace(/\x1b\[[0-9;?]*[A-Za-z]/gu, '')
    h.input.type('/models use nemotron-3-nano:4b')
    await vi.waitFor(() => { expect(plain()).toContain('using nemotron-3-nano:4b in this session') })
    expect(pulls).toEqual(['nemotron-3-nano:4b'])
    expect(persisted).toEqual(['nemotron-3-nano:4b'])
    expect(h.selections.at(-1)).toEqual({ provider: 'local', model: 'nemotron-3-nano:4b' })
    expect(plain()).toContain('downloaded nemotron-3-nano:4b')
    const pullCount = pulls.length
    h.input.type('/models pull lfm3:1.7b')
    await vi.waitFor(() => { expect(plain()).toContain('lfm3:1.7b is installed') })
    expect(pulls).toEqual(['nemotron-3-nano:4b', 'lfm3:1.7b'])
    expect(h.selections.at(-1)).toEqual({ provider: 'local', model: 'nemotron-3-nano:4b' })
    h.input.type('/mice models use lfm3:1.7b')
    await vi.waitFor(() => { expect(plain()).toContain('using lfm3:1.7b in this session') })
    expect(pulls).toHaveLength(pullCount + 1)
    expect(persisted).toEqual(['nemotron-3-nano:4b', 'lfm3:1.7b'])
    const beforePullExisting = pulls.length
    h.input.type('/models pull lfm3:1.7b')
    await vi.waitFor(() => { expect(plain()).toContain('lfm3:1.7b is already installed') })
    expect(pulls).toHaveLength(beforePullExisting)
    h.input.type('/model use lfm3:1.7b')
    await vi.waitFor(() => { expect(plain()).toContain('using lfm3:1.7b in this session') })
    expect(persisted).toEqual(['nemotron-3-nano:4b', 'lfm3:1.7b'])
    h.input.type('/model missing')
    await vi.waitFor(() => { expect(plain()).toContain('Download and switch with: /models use missing') })
    h.input.type('/mice bogus')
    await vi.waitFor(() => { expect(plain()).toContain('inside Mice use slash commands') })
    h.input.type('/models bogus')
    await vi.waitFor(() => { expect(plain()).toContain('unknown action "bogus"') })
    h.input.type('/models use')
    await vi.waitFor(() => { expect(plain()).toContain('usage: /models use <tag>') })
    h.input.type('/exit')
    await h.run
  })

  it('installs from Hugging Face by slash command and switches with precheck output', async () => {
    const installed = new Set(['qwen3.5:4b'])
    const pulls: string[] = []
    const persisted: string[] = []
    const llm: ModelCatalog = {
      listModels: async () => [...installed].map(id => ({ provider: 'local', id, name: id })),
      resolveModelInfo: async (provider, model): Promise<LlmResolvedModelInfo> => ({
        provider,
        id: model,
        name: model,
        context: { contextWindow: 16384 },
      }),
      pullModel: async (model, onProgress, signal) => {
        pulls.push(model)
        onProgress({ status: 'pulling manifest' })
        if (signal?.aborted === true) throw new DOMException('aborted', 'AbortError')
        installed.add(model)
      },
    }
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify([
      { type: 'file', path: 'model-Q4_K_M.gguf', size: 2_000_000_000 },
    ]), { status: 200, headers: { 'content-type': 'application/json' } }))
    try {
      const h = await harness({
        llm,
        persistModelSelection: async (model) => { persisted.push(model) },
      })
      const plain = (): string => h.text().replace(/\x1b\[[0-9;?]*[A-Za-z]/gu, '')
      h.input.type('/models hf')
      await vi.waitFor(() => { expect(plain()).toContain('usage: /models hf <huggingface-url-or-repo>') })
      h.input.type('/models hf hf.co/owner/repo --quant')
      await vi.waitFor(() => { expect(plain()).toContain('--quant requires a tag') })
      h.input.type('/models hf hf.co/owner/repo --bogus')
      await vi.waitFor(() => { expect(plain()).toContain('unknown option "--bogus"') })
      h.input.type('/models hf not-a-source')
      await vi.waitFor(() => { expect(plain()).toContain('not a Hugging Face model source') })
      h.input.type('/models hf https://huggingface.co/datasets/owner/repo')
      await vi.waitFor(() => { expect(plain()).toContain('dataset links are not supported') })
      h.input.type('/models hf https://huggingface.co/owner/repo/commit/abc')
      await vi.waitFor(() => { expect(plain()).toContain('unsupported Hugging Face link') })
      h.input.type('/models use https://huggingface.co/spaces/owner/repo')
      await vi.waitFor(() => { expect(plain()).toContain('Space links are not supported') })
      h.input.type('/models use https://example.com/model')
      await vi.waitFor(() => { expect(plain()).toContain('not a Hugging Face model source') })
      h.input.type('/models hf hf.co/owner/repo')
      await vi.waitFor(() => { expect(plain()).toContain('using hf.co/owner/repo:Q4_K_M in this session') })
      expect(pulls).toEqual(['hf.co/owner/repo:Q4_K_M'])
      expect(persisted).toEqual(['hf.co/owner/repo:Q4_K_M'])
      expect(h.selections.at(-1)).toEqual({ provider: 'local', model: 'hf.co/owner/repo:Q4_K_M' })
      expect(plain()).toContain('precheck:')
      expect(plain()).toContain('estimated speed:')
      h.input.type('/models pull hf.co/owner/repo:Q4_K_M')
      await vi.waitFor(() => { expect(plain()).toContain('hf.co/owner/repo:Q4_K_M is already installed; switch with /models use hf.co/owner/repo:Q4_K_M') })
      h.input.type('/models use https://huggingface.co/owner/repo:Q4_K_M')
      await vi.waitFor(() => { expect(persisted).toHaveLength(2) })
      expect(pulls).toEqual(['hf.co/owner/repo:Q4_K_M'])
      expect(persisted).toEqual(['hf.co/owner/repo:Q4_K_M', 'hf.co/owner/repo:Q4_K_M'])
      const beforeNoSelect = plain().length
      h.input.type('/models hf hf.co/owner/repo --quant=Q4_K_M --no-select --force')
      await vi.waitFor(() => { expect(plain().slice(beforeNoSelect)).toContain('hf.co/owner/repo:Q4_K_M is already installed') })
      h.input.type('/models hf hf.co/owner/repo --quant Q4_K_M --force')
      await vi.waitFor(() => { expect(persisted).toHaveLength(3) })
      expect(pulls).toEqual(['hf.co/owner/repo:Q4_K_M'])
      h.input.type('/exit')
      await h.run
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('shows a Hugging Face quantization picker and shares choices with the next model turn', async () => {
    const installed = new Set(['qwen3.5:4b'])
    const pulls: string[] = []
    const registered = new Map<string, PromptContext>()
    const llm: ModelCatalog = {
      listModels: async () => [...installed].map(id => ({ provider: 'local', id, name: id })),
      resolveModelInfo: async (provider, model): Promise<LlmResolvedModelInfo> => ({
        provider,
        id: model,
        name: model,
        context: { contextWindow: 16384 },
      }),
      pullModel: async (model) => { pulls.push(model); installed.add(model) },
    }
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify([
      { type: 'file', path: 'model-Q4_K_M.gguf', size: 1_000_000_000 },
      { type: 'file', path: 'model-Q8_0.gguf', size: 2_000_000_000 },
      { type: 'file', path: 'mmproj-model.gguf', size: 500_000_000 },
    ]), { status: 200, headers: { 'content-type': 'application/json' } }))
    try {
      const h = await harness({
        llm,
        systemPrompt: (definition) => { registered.set(definition.name, definition) },
        persistModelSelection: async () => {},
      })
      const plain = (): string => h.text().replace(/\x1b\[[0-9;?]*[A-Za-z]/gu, '')
      h.input.type('/models hf hf.co/owner/repo')
      await vi.waitFor(() => { expect(plain()).toContain('choose a quantization') })
      expect(plain()).toContain('Select 1-2 or a tag')
      h.input.type('not-a-tag')
      await vi.waitFor(() => { expect(plain()).toContain('invalid choice') })
      h.input.type('2')
      await vi.waitFor(() => { expect(plain()).toContain('using hf.co/owner/repo:Q8_0 in this session') })
      expect(pulls).toEqual(['hf.co/owner/repo:Q8_0'])
      expect(h.selections.at(-1)).toEqual({ provider: 'local', model: 'hf.co/owner/repo:Q8_0' })
      const workingMemory = registered.get('mice:working-memory')
      expect(workingMemory).toBeDefined()
      const context = contextText(workingMemory!, h.agent.session)
      expect(context).toContain('<mice-terminal-observation>')
      expect(context).toContain('Q4_K_M (1.0 GB)')
      expect(context).toContain('Selected quantization: Q8_0')
      expect(context).not.toContain('(choose with :tag or --quant)')
      h.input.type('follow up on this model')
      await vi.waitFor(() => {
        const afterTurn = contextText(workingMemory!, h.agent.session)
        expect(afterTurn).not.toContain('<mice-terminal-observation>')
      })
      h.input.type('/exit')
      await h.run
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('selects an installed model with arrows and Enter, and cancels with Ctrl-C', async () => {
    const models = [
      { provider: 'local', id: 'qwen3.5:4b', name: 'qwen3.5:4b', description: '4.5B · Q4_K_M' },
      { provider: 'local', id: 'mimo:9b', name: 'mimo:9b', description: '9B · Q4_K_M' },
      { provider: 'local', id: 'gemma4:12b', name: 'gemma4:12b', description: '12B · Q4_K_M' },
      { provider: 'local', id: 'qwen3.5:9b', name: 'qwen3.5:9b', description: '9B · Q8_0' },
      { provider: 'local', id: 'lfm3:1.7b', name: 'lfm3:1.7b', description: '1.7B · Q4_K_M' },
    ]
    const persisted: string[] = []
    const llm: ModelCatalog = {
      listModels: async () => models,
      resolveModelInfo: async (provider, model): Promise<LlmResolvedModelInfo> => ({
        provider,
        id: model,
        name: model,
        context: { contextWindow: 16384 },
      }),
    }
    const h = await harness({
      tty: true,
      llm,
      persistModelSelection: async (model) => { persisted.push(model) },
    })
    const plain = (): string => h.text().replace(/\x1b\[[0-9;?]*[A-Za-z]/gu, '')
    h.input.type('/models')
    await vi.waitFor(() => { expect(plain()).toContain('installed local models') })
    expect(plain()).toContain('❯ qwen3.5:4b')
    expect(plain()).toContain('current')
    expect(plain()).toContain('1/5')
    h.input.press('down')
    await vi.waitFor(() => { expect(plain()).toContain('2/5') })
    h.input.press('down')
    await vi.waitFor(() => { expect(plain()).toContain('3/5') })
    h.input.press('up')
    await vi.waitFor(() => { expect(plain()).toContain('2/5') })
    h.input.press('x')
    expect(plain()).toContain('2/5')
    h.input.press('return')
    await vi.waitFor(() => { expect(plain()).toContain('using mimo:9b in this session · saved as default') })
    expect(persisted).toEqual(['mimo:9b'])
    expect(h.selections.at(-1)).toEqual({ provider: 'local', model: 'mimo:9b' })
    expect(h.input.keyHandlerCount()).toBe(0)
    const beforeCancel = plain().length
    h.input.type('/models')
    await vi.waitFor(() => { expect(plain().slice(beforeCancel)).toContain('installed local models') })
    h.input.interrupt()
    await vi.waitFor(() => { expect(plain().slice(beforeCancel)).toContain('No model selected.') })
    expect(persisted).toEqual(['mimo:9b'])
    expect(h.selections.at(-1)).toEqual({ provider: 'local', model: 'mimo:9b' })
    h.input.type('/exit')
    await h.run
  })

  it('selects a Hugging Face quantization with arrows and cancels with Escape', async () => {
    const installed = new Set(['qwen3.5:4b'])
    const pulls: string[] = []
    const persisted: string[] = []
    const llm: ModelCatalog = {
      listModels: async () => [...installed].map(id => ({ provider: 'local', id, name: id })),
      resolveModelInfo: async (provider, model): Promise<LlmResolvedModelInfo> => ({
        provider,
        id: model,
        name: model,
        context: { contextWindow: 16384 },
      }),
      pullModel: async (model) => {
        pulls.push(model)
        installed.add(model)
      },
    }
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify([
      { type: 'file', path: 'model-Q4_K_M.gguf', size: 1_000_000_000 },
      { type: 'file', path: 'model-Q6_K.gguf', size: 2_000_000_000 },
      { type: 'file', path: 'model-Q8_0.gguf', size: 3_000_000_000 },
      { type: 'file', path: 'mmproj-model.gguf', size: 500_000_000 },
    ]), { status: 200, headers: { 'content-type': 'application/json' } }))
    try {
      const h = await harness({
        tty: true,
        columns: 120,
        llm,
        persistModelSelection: async (model) => { persisted.push(model) },
      })
      const plain = (): string => h.text().replace(/\x1b\[[0-9;?]*[A-Za-z]/gu, '')
      h.input.type('/models hf hf.co/owner/repo')
      await vi.waitFor(() => { expect(plain()).toContain('choose a quantization') })
      expect(plain()).toContain('1/3')
      expect(plain()).toContain('Q4_K_M')
      expect(plain()).toContain('RAM fits comfortably')
      h.input.press('down')
      await vi.waitFor(() => { expect(plain()).toContain('2/3') })
      h.input.press('down')
      await vi.waitFor(() => { expect(plain()).toContain('3/3') })
      h.input.press('up')
      await vi.waitFor(() => { expect(plain()).toContain('2/3') })
      h.input.press('return')
      await vi.waitFor(() => { expect(plain()).toContain('using hf.co/owner/repo:Q6_K in this session') })
      expect(pulls).toEqual(['hf.co/owner/repo:Q6_K'])
      expect(persisted).toEqual(['hf.co/owner/repo:Q6_K'])
      const beforeCancel = plain().length
      h.input.type('/models hf hf.co/owner/repo')
      await vi.waitFor(() => { expect(plain().slice(beforeCancel)).toContain('choose a quantization') })
      h.input.press('escape')
      await vi.waitFor(() => { expect(plain().slice(beforeCancel)).toContain('No model selected.') })
      expect(pulls).toEqual(['hf.co/owner/repo:Q6_K'])
      expect(persisted).toEqual(['hf.co/owner/repo:Q6_K'])
      h.input.type('/exit')
      await h.run
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('cancels the Hugging Face quantization picker without downloading or switching', async () => {
    const installed = new Set(['qwen3.5:4b'])
    const pulls: string[] = []
    const registered = new Map<string, PromptContext>()
    const llm: ModelCatalog = {
      listModels: async () => [...installed].map(id => ({ provider: 'local', id, name: id })),
      resolveModelInfo: async (provider, model): Promise<LlmResolvedModelInfo> => ({
        provider,
        id: model,
        name: model,
        context: { contextWindow: 16384 },
      }),
      pullModel: async (model) => { pulls.push(model); installed.add(model) },
    }
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify([
      { type: 'file', path: 'model-Q4_K_M.gguf', size: 1_000_000_000 },
      { type: 'file', path: 'model-Q8_0.gguf', size: 2_000_000_000 },
    ]), { status: 200, headers: { 'content-type': 'application/json' } }))
    try {
      const h = await harness({
        llm,
        systemPrompt: (definition) => { registered.set(definition.name, definition) },
      })
      const plain = (): string => h.text().replace(/\x1b\[[0-9;?]*[A-Za-z]/gu, '')
      h.input.type('/models hf hf.co/owner/repo')
      await vi.waitFor(() => { expect(plain()).toContain('choose a quantization') })
      h.input.type('')
      await vi.waitFor(() => { expect(plain()).toContain('No model selected.') })
      expect(pulls).toEqual([])
      expect(h.selections.at(-1)).toEqual({ provider: 'local', model: 'qwen3.5:4b' })
      const workingMemory = registered.get('mice:working-memory')
      expect(workingMemory).toBeDefined()
      const context = contextText(workingMemory!, h.agent.session)
      expect(context).toContain('No quantization was selected yet.')
      h.input.type('/exit')
      await h.run
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('cancels a Hugging Face resolution with Ctrl-C before any download starts', async () => {
    let markStarted: (() => void) | undefined
    const started = new Promise<void>((resolve) => { markStarted = resolve })
    const pullModel = vi.fn(async () => {})
    const llm: ModelCatalog = {
      listModels: async () => [{ provider: 'local', id: 'qwen3.5:4b', name: 'qwen3.5:4b' }],
      resolveModelInfo: async (provider, model): Promise<LlmResolvedModelInfo> => ({
        provider,
        id: model,
        name: model,
        context: { contextWindow: 16384 },
      }),
      pullModel,
    }
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((_input, init) => {
      markStarted?.()
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('aborted', 'AbortError'))
        }, { once: true })
      })
    })
    try {
      const h = await harness({ llm })
      const plain = (): string => h.text().replace(/\x1b\[[0-9;?]*[A-Za-z]/gu, '')
      h.input.type('/models hf hf.co/owner/repo --quant Q4_K_M')
      await started
      h.input.interrupt()
      await vi.waitFor(() => { expect(plain()).toContain('download cancelled') })
      expect(pullModel).not.toHaveBeenCalled()
      h.input.type('/exit')
      await h.run
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('bounds the terminal observation injected into working memory', async () => {
    const installed = new Set(['qwen3.5:4b'])
    const registered = new Map<string, PromptContext>()
    const longFiles = Array.from({ length: 30 }, (_, index) => ({
      type: 'file',
      path: `hauhau-very-long-repository-model-name-${String(index).padStart(2, '0')}-variant-${'x'.repeat(40)}.gguf`,
      size: (index + 1) * 1_000_000_000,
    }))
    const llm: ModelCatalog = {
      listModels: async () => [...installed].map(id => ({ provider: 'local', id, name: id })),
      resolveModelInfo: async (provider, model): Promise<LlmResolvedModelInfo> => ({
        provider,
        id: model,
        name: model,
        context: { contextWindow: 16384 },
      }),
      pullModel: async (model) => {
        installed.add(model)
      },
    }
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify(longFiles), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }))
    try {
      const h = await harness({
        llm,
        systemPrompt: (definition) => { registered.set(definition.name, definition) },
      })
      const plain = (): string => h.text().replace(/\x1b\[[0-9;?]*[A-Za-z]/gu, '')
      const chosen = longFiles[0]?.path ?? ''
      h.input.type(`/models hf hf.co/owner/longrepo --quant ${chosen}`)
      await vi.waitFor(() => { expect(plain()).toContain('using hf.co/owner/longrepo:') })
      const workingMemory = registered.get('mice:working-memory')
      expect(workingMemory).toBeDefined()
      const context = contextText(workingMemory!, h.agent.session)
      expect(context).toContain('<mice-terminal-observation>')
      expect(context).toContain('…')
      expect(context.length).toBeLessThan(900)
      h.input.type('/exit')
      await h.run
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('blocks duplicate slash commands while a Hugging Face resolution is in flight', async () => {
    const installed = new Set(['qwen3.5:4b'])
    const pulls: string[] = []
    const llm: ModelCatalog = {
      listModels: async () => [...installed].map(id => ({ provider: 'local', id, name: id })),
      resolveModelInfo: async (provider, model): Promise<LlmResolvedModelInfo> => ({
        provider,
        id: model,
        name: model,
        context: { contextWindow: 16384 },
      }),
      pullModel: async (model) => {
        pulls.push(model)
        installed.add(model)
      },
    }
    let releaseFetch: (() => void) | undefined
    let markStarted: (() => void) | undefined
    const started = new Promise<void>((resolve) => { markStarted = resolve })
    const gate = new Promise<void>((resolve) => { releaseFetch = resolve })
    let calls = 0
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      calls += 1
      if (calls === 1) {
        markStarted?.()
        await gate
      }
      return new Response(JSON.stringify([
        { type: 'file', path: 'model-Q4_K_M.gguf', size: 1_000_000_000 },
      ]), { status: 200, headers: { 'content-type': 'application/json' } })
    })
    try {
      const h = await harness({ llm, persistModelSelection: async () => {} })
      const plain = (): string => h.text().replace(/\x1b\[[0-9;?]*[A-Za-z]/gu, '')
      h.input.type('/models hf hf.co/owner/repo --quant Q4_K_M')
      await started
      h.input.type('/models hf hf.co/owner/repo --quant Q4_K_M')
      await vi.waitFor(() => { expect(plain()).toContain('downloading model — Ctrl-C cancels') })
      releaseFetch?.()
      await vi.waitFor(() => { expect(plain()).toContain('using hf.co/owner/repo:Q4_K_M in this session') })
      expect(pulls).toEqual(['hf.co/owner/repo:Q4_K_M'])
      h.input.type('/exit')
      await h.run
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('blocks duplicate model installs while checking the installed catalog', async () => {
    let releaseList: (() => void) | undefined
    const gate = new Promise<void>((resolve) => { releaseList = resolve })
    const installed = new Set(['qwen3.5:4b'])
    const pulls: string[] = []
    const listModels = vi.fn(async () => {
      if (listModels.mock.calls.length === 1) await gate
      return [...installed].map(id => ({ provider: 'local', id, name: id }))
    })
    const llm: ModelCatalog = {
      listModels,
      resolveModelInfo: async (provider, model): Promise<LlmResolvedModelInfo> => ({
        provider,
        id: model,
        name: model,
        context: { contextWindow: 16384 },
      }),
      pullModel: async (model) => {
        pulls.push(model)
        installed.add(model)
      },
    }
    const h = await harness({ llm })
    const plain = (): string => h.text().replace(/\x1b\[[0-9;?]*[A-Za-z]/gu, '')
    h.input.type('/models use foo:1b')
    await vi.waitFor(() => { expect(listModels).toHaveBeenCalledTimes(1) })
    h.input.type('/models use foo:1b')
    await vi.waitFor(() => { expect(plain()).toContain('downloading model — Ctrl-C cancels') })
    releaseList?.()
    await vi.waitFor(() => { expect(plain()).toContain('using foo:1b in this session') })
    expect(pulls).toEqual(['foo:1b'])
    h.input.type('/exit')
    await h.run
  })

  it('cancels a Hugging Face download with Ctrl-C and reports unavailable model support', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify([
      { type: 'file', path: 'model-Q4_K_M.gguf', size: 2_000_000_000 },
    ]), { status: 200, headers: { 'content-type': 'application/json' } }))
    try {
      let aborted = false
      const llm: ModelCatalog = {
        listModels: async () => [{ provider: 'local', id: 'qwen3.5:4b', name: 'qwen3.5:4b' }],
        resolveModelInfo: async (provider, model): Promise<LlmResolvedModelInfo> => ({
          provider,
          id: model,
          name: model,
          context: { contextWindow: 16384 },
        }),
        pullModel: async (_model, onProgress, signal) => {
          onProgress({ status: 'pulling layer' })
          await new Promise<void>((_resolve, reject) => {
            signal?.addEventListener('abort', () => {
              aborted = true
              onProgress({ status: 'late progress' })
              reject(new DOMException('aborted', 'AbortError'))
            }, { once: true })
          })
        },
      }
      const h = await harness({ llm })
      const plain = (): string => h.text().replace(/\x1b\[[0-9;?]*[A-Za-z]/gu, '')
      h.input.type('/models hf hf.co/owner/repo')
      await vi.waitFor(() => { expect(plain()).toContain('Downloading hf.co/owner/repo:Q4_K_M') })
      h.input.interrupt()
      await vi.waitFor(() => { expect(plain()).toContain('download cancelled') })
      expect(aborted).toBe(true)
      expect(h.selections).toEqual([{ provider: 'local', model: 'qwen3.5:4b' }])
      h.input.type('/exit')
      await h.run

      const noCatalog = await harness({})
      const noCatalogText = (): string => noCatalog.text().replace(/\x1b\[[0-9;?]*[A-Za-z]/gu, '')
      noCatalog.input.type('/models hf hf.co/owner/repo')
      await vi.waitFor(() => { expect(noCatalogText()).toContain('model catalog is unavailable') })
      noCatalog.input.type('/exit')
      await noCatalog.run

      const noPull = await harness({
        llm: {
          listModels: async () => [],
          resolveModelInfo: async (provider, model): Promise<LlmResolvedModelInfo> => ({
            provider, id: model, name: model, context: { contextWindow: 16384 },
          }),
        },
      })
      const noPullText = (): string => noPull.text().replace(/\x1b\[[0-9;?]*[A-Za-z]/gu, '')
      noPull.input.type('/models hf hf.co/owner/repo')
      await vi.waitFor(() => { expect(noPullText()).toContain('model downloads are unavailable in this profile') })
      noPull.input.type('/exit')
      await noPull.run
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('keeps long download progress within the terminal width instead of wrapping the spinner', async () => {
    let releasePull: (() => void) | undefined
    const longTag = 'chatrlabs-qwen-image-2.1-uncensored-omni-quantized:Q4_K_M'
    const llm: ModelCatalog = {
      listModels: async () => [{ provider: 'local', id: 'qwen3.5:4b', name: 'qwen3.5:4b' }],
      resolveModelInfo: async (provider, model): Promise<LlmResolvedModelInfo> => ({
        provider,
        id: model,
        name: model,
        context: { contextWindow: 16384 },
      }),
      pullModel: async (_model, onProgress) => {
        onProgress({ status: 'pulling layer', completed: 5_000_000_000, total: 20_000_000_000 })
        await new Promise<void>((resolve) => { releasePull = resolve })
      },
    }
    const h = await harness({ llm, tty: true, columns: 44 })
    const plain = (): string => h.text().replace(/\x1b\[[0-9;?]*[A-Za-z]/gu, '')
    h.input.type(`/models use ${longTag}`)
    await vi.waitFor(() => { expect(releasePull).toBeDefined() })
    await vi.waitFor(() => {
      const frames = plain().split(/[\r\n]+/u).map(line => line.trimEnd()).filter(line => line.includes('Downloading'))
      expect(frames.length).toBeGreaterThan(1)
      expect(frames.every(line => line.length <= 44)).toBe(true)
      expect(frames.at(-1)).toContain('25%')
    })
    releasePull?.()
    await vi.waitFor(() => { expect(plain()).toContain(`using ${longTag} in this session`) })
    h.input.type('/exit')
    await h.run
  })

  it('shows progress and cancels an in-flight model download with Ctrl-C', async () => {
    let aborted = false
    const llm: ModelCatalog = {
      listModels: async () => [{ provider: 'local', id: 'qwen3.5:4b', name: 'qwen3.5:4b' }],
      resolveModelInfo: async (provider, model): Promise<LlmResolvedModelInfo> => ({
        provider,
        id: model,
        name: model,
        context: { contextWindow: 16384 },
      }),
      pullModel: async (_model, onProgress, signal) => {
        onProgress({ status: 'pulling layer', completed: 256_000_000, total: 1_024_000_000 })
        await new Promise<void>((_resolve, reject) => {
          signal?.addEventListener('abort', () => {
            aborted = true
            reject(new DOMException('aborted', 'AbortError'))
          }, { once: true })
        })
      },
    }
    const h = await harness({ llm })
    const plain = (): string => h.text().replace(/\x1b\[[0-9;?]*[A-Za-z]/gu, '')
    h.input.type('/models use nemotron-3-nano:4b')
    await vi.waitFor(() => { expect(plain()).toContain('Downloading nemotron-3-nano:4b') })
    h.input.type('typed while downloading')
    await vi.waitFor(() => { expect(plain()).toContain('downloading model — Ctrl-C cancels') })
    h.input.interrupt()
    await vi.waitFor(() => { expect(plain()).toContain('download cancelled') })
    expect(aborted).toBe(true)
    expect(h.selections).toEqual([{ provider: 'local', model: 'qwen3.5:4b' }])
    h.input.type('/exit')
    await h.run
  })

  it('lists and connects tools through /connect with prompts and disconnect commands', async () => {
    const connect = vi.fn(async (id: string, callbacks: ConnectorConnectCallbacks) => {
      callbacks.notice(`  Connecting ${id}`)
      callbacks.progress(`Waiting for ${id}…`)
      if (id === 'github') {
        const answer = await callbacks.ask('  GitHub token › ')
        return { message: `GitHub connected with ${answer}` }
      }
      return { message: `${id} connected` }
    })
    const disconnect = vi.fn(async (id: string) => ({ message: `${id} disconnected.` }))
    const connectors: ConnectorControl = {
      list: async () => [
        { id: 'github', state: 'available', detail: 'token needed (GITHUB_TOKEN)' },
        { id: 'linear', state: 'connected', toolCount: 7 },
        { id: 'slack', state: 'needs-setup', detail: 'Slack app setup needed' },
      ],
      connect,
      disconnect,
    }
    const h = await harness({ connectors })
    const plain = (): string => h.text().replace(/\x1b\[[0-9;?]*[A-Za-z]/gu, '')
    h.input.type('/connect')
    await vi.waitFor(() => { expect(plain()).toContain('mice · connectors') })
    expect(plain()).toContain('GitHub')
    expect(plain()).toContain('token needed (GITHUB_TOKEN)')
    expect(plain()).toContain('connected · 7 tools')
    expect(plain()).toContain('/connect github')
    h.input.type('/connect github')
    await vi.waitFor(() => { expect(plain()).toContain('GitHub token ›') })
    expect(plain()).toContain('Connecting github')
    h.input.type('ghp_secret')
    await vi.waitFor(() => { expect(plain()).toContain('GitHub connected with ghp_secret') })
    expect(connect).toHaveBeenCalledWith('github', expect.any(Object), expect.any(AbortSignal))
    h.input.type('/connect linear off')
    await vi.waitFor(() => { expect(plain()).toContain('linear disconnected.') })
    expect(disconnect).toHaveBeenCalledWith('linear')
    h.input.type('/connect off linear')
    await vi.waitFor(() => { expect(disconnect).toHaveBeenCalledTimes(2) })
    h.input.type('/connect')
    await vi.waitFor(() => { expect(h.input.prompts).toBeGreaterThanOrEqual(5) })
    h.input.type('/exit')
    await h.run
  })

  it('reports unavailable connectors and cancels a connector wait with Ctrl-C', async () => {
    const empty = await harness()
    empty.input.type('/connect')
    await vi.waitFor(() => { expect(empty.text()).toContain('connectors are unavailable') })
    empty.input.type('/exit')
    await empty.run

    let capturedSignal: AbortSignal | undefined
    const connectors: ConnectorControl = {
      list: async () => [],
      connect: async (_id, callbacks, signal) => {
        capturedSignal = signal
        callbacks.progress('Waiting for browser sign-in…')
        await new Promise<void>((_resolve, reject) => {
          signal?.addEventListener('abort', () => { reject(new Error('aborted')) }, { once: true })
        })
        return { message: 'unreachable' }
      },
      disconnect: async () => ({ message: 'disconnected' }),
    }
    const h = await harness({ connectors })
    const plain = (): string => h.text().replace(/\x1b\[[0-9;?]*[A-Za-z]/gu, '')
    h.input.type('/connect linear')
    await vi.waitFor(() => { expect(plain()).toContain('Waiting for browser sign-in') })
    h.input.type('input while connecting')
    await vi.waitFor(() => { expect(plain()).toContain('connecting tool — Ctrl-C cancels') })
    h.input.interrupt()
    await vi.waitFor(() => { expect(plain()).toContain('connection cancelled') })
    expect(capturedSignal?.aborted).toBe(true)
    await vi.waitFor(() => { expect(h.input.prompts).toBe(2) })
    h.input.type('/exit')
    await h.run
  })

  it('renders model recommendations and guide and deletes installed models', async () => {
    const installed = new Set(['qwen3.5:4b', 'mimo-v2.6:9b'])
    const deleted: string[] = []
    const persisted: string[] = []
    const llm: ModelCatalog = {
      listModels: async () => [...installed].map(id => ({ provider: 'local', id, name: id })),
      resolveModelInfo: async (provider, model): Promise<LlmResolvedModelInfo> => ({
        provider,
        id: model,
        name: model,
        context: { contextWindow: 16384 },
      }),
      deleteModel: async (model, signal) => {
        if (signal?.aborted === true) throw new DOMException('aborted', 'AbortError')
        deleted.push(model)
        installed.delete(model)
      },
    }
    const h = await harness({
      llm,
      persistModelSelection: async (model) => { persisted.push(model) },
    })
    const plain = (): string => h.text().replace(/\x1b\[[0-9;?]*[A-Za-z]/gu, '')
    h.input.type('/models recommend coding')
    await vi.waitFor(() => { expect(plain()).toContain('model recommendations') })
    expect(plain()).toContain('filter coding')
    expect(plain()).toContain('mimo-v2.6:9b')
    expect(plain()).toContain('/models use mimo-v2.6:9b')
    const beforeGuide = plain().length
    h.input.type('/models guide')
    await vi.waitFor(() => { expect(plain().slice(beforeGuide)).toContain('local model guide') })
    expect(plain().slice(beforeGuide)).toContain('qwen3.5:4b')
    h.input.type('/models recommend nonexistent')
    await vi.waitFor(() => { expect(plain()).toContain('no curated model fits') })
    const beforeDelete = plain().length
    h.input.type('/models delete qwen3.5:4b')
    await vi.waitFor(() => { expect(plain().slice(beforeDelete)).toContain('deleted qwen3.5:4b · switched to mimo-v2.6:9b') })
    expect(deleted).toEqual(['qwen3.5:4b'])
    expect(persisted).toEqual(['mimo-v2.6:9b'])
    expect(h.selections.at(-1)).toEqual({ provider: 'local', model: 'mimo-v2.6:9b' })
    const beforeSecondDelete = plain().length
    h.input.type('/models rm mimo-v2.6:9b')
    await vi.waitFor(() => { expect(plain().slice(beforeSecondDelete)).toContain('deleted mimo-v2.6:9b · no models installed') })
    expect(deleted).toEqual(['qwen3.5:4b', 'mimo-v2.6:9b'])
    expect(persisted).toEqual(['mimo-v2.6:9b', ''])
    h.input.type('/models delete qwen3.5:4b')
    await vi.waitFor(() => { expect(plain()).toContain('model "qwen3.5:4b" is not installed') })
    h.input.type('/models delete')
    await vi.waitFor(() => { expect(plain()).toContain('usage: /models delete <tag>') })
    h.input.type('/exit')
    await h.run
  })

})
