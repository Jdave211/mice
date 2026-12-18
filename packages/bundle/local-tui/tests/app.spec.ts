import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import type { Agent, AgentHandle, AssistantStreamFrame, ModelSelection } from '@deepseek-ai/dsh-agent'
import { brandNumber, brandString } from '@deepseek-ai/dsh-brand'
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
} from '@deepseek-ai/dsh-llm'
import type { Session, SessionEvent, SessionId, SessionSeq } from '@deepseek-ai/dsh-session'
import { createInboxStub, createUnpublishedSession, MemorySessionDataService } from '@deepseek-ai/dsh-agent-loop-testkit'
import { TuiApp, type LineInput, type MemoryStoreControl, type ModelCatalog, type ModelWakeProbe, type PermissionControl, type PluginControl, type TaskMode, type ToolControl, type TraceRecorder, type TraceSpan } from '../src/index.ts'
import { createPalette } from '../src/render.ts'

/** Scripted line input with direct event triggers for deterministic tests. */
class FakeLineInput implements LineInput {
  private readonly lineHandlers = new Set<(line: string) => void>()
  private readonly interruptHandlers = new Set<() => void>()
  private readonly closeHandlers = new Set<() => void>()
  promptText = ''
  prompts = 0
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
}

interface Harness {
  ctx: Context
  output: PassThrough
  text(): string
  input: FakeLineInput
  agent: Agent
  messages: UserMessage[]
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
  selections: ModelSelection[]
  setHandler(handler: (message: UserMessage, agent: Agent) => void | Promise<void>): void
}

function makeAgent(
  ctx: Context,
  session: Session,
  onFollowup: () => (message: UserMessage, agent: Agent) => void | Promise<void>,
): AgentState {
  const messages: UserMessage[] = []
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
    inject: () => {},
    whenIdle: async () => { await idle },
  }
  return {
    agent,
    messages,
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
  browser?: { enable(headed: boolean): Promise<string>; disable(): Promise<string>; status(): Promise<string> }
  initialMode?: TaskMode
  tty?: boolean
  traceRecorder?: TraceRecorder
  modelWake?: ModelWakeProbe
  wakePollMs?: number
} = {}): Promise<Harness> {
  const ctx = new Context()
  contexts.push(ctx)
  await ctx.plugin(MemorySessionDataService)
  const output = new PassThrough()
  if (options.tty === true) Object.defineProperty(output, 'isTTY', { value: true })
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
    openAgent,
    initialPrompt: options.initialPrompt,
    initialMode: options.initialMode,
    tools: options.tools,
    resumeSessionId: options.resume === true ? 'session-resumed' : undefined,
    trace: options.trace,
    traceRecorder: options.traceRecorder,
    modelWake: options.modelWake,
    wakePollMs: options.wakePollMs,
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
  it('prints a banner, streams a turn with tool trace, flushes, and exits cleanly', async () => {
    const h = await harness({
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
    expect(h.messages[0]?.content[0]?.type === 'text' ? h.messages[0].content[0].text : '').toContain('do the thing')
    expect(h.messages[0]?.content[0]?.type === 'text' ? h.messages[0].content[0].text : '').toContain('<working_memory>')
    await vi.waitFor(() => { expect(h.text()).toContain('Hello world') })
    await vi.waitFor(() => { expect(h.text()).toContain('⚙ read a.txt') })
    await vi.waitFor(() => { expect(h.text()).toContain('✓ read file contents') })
    await vi.waitFor(() => { expect(h.input.prompts).toBe(2) })
    expect(h.flushed()).toBe(h.agent.session)
    h.input.type('/exit')
    await vi.waitFor(() => { expect(h.exits).toEqual([0]) })
    await h.run
    expect(h.disposedCount()).toBe(1)
    expect(h.input.closed).toBe(true)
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
    await vi.waitFor(() => { expect(h.text()).toContain('⚙ bash false') })
    await vi.waitFor(() => { expect(h.text()).toContain('✗ bash') })
    await vi.waitFor(() => { expect(h.text()).toContain('provider failed') })
    h.input.type('/trace off')
    await vi.waitFor(() => { expect(h.text()).toContain('trace off') })
    h.append(event('tool/call', { turn: 1, step: 1, callId: brandString<ToolCallId>('c2'), name: 'read', arguments: '{"path":"x"}' }))
    expect(h.text()).not.toContain('⚙ read')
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
    expect(h.text()).toContain('thinking:')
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
    expect(h.text()).not.toContain('⚙ read')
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

  it('lists and manages profile bundles through /plugin', async () => {
    const bundles = [
      { name: '@deepseek-ai/dsh-local', version: '0.2.0', enabled: true, installed: true, optional: false, description: 'Local profile' },
      { name: '@deepseek-ai/dsh-extra', version: '1.0.0', enabled: false, installed: false, optional: true },
    ]
    const installBundle = vi.fn(async (spec: string) => ({
      changed: true, application: 'restart-required', bundle: spec, target: spec, version: '1.2.3',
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
        { entryId: 'tool-skill', moduleName: '@deepseek-ai/dsh-tool-skill', enabled: true },
        { entryId: 'tool-subagent', moduleName: '@deepseek-ai/dsh-tool-subagent', enabled: false },
        { entryId: 'raw-row', moduleName: '@deepseek-ai/dsh-raw', enabled: true, readOnlyReason: 'unaddressable' },
      ],
      setPluginEnabled,
    }
    const h = await harness({ plugins })
    const plain = (): string => h.text().replace(/\x1b\[[0-9;?]*[A-Za-z]/gu, '')
    h.input.type('/plugin')
    await vi.waitFor(() => { expect(plain()).toContain('Plugins (1)') })
    expect(plain()).toContain('[x] @deepseek-ai/dsh-local 0.2.0  Local profile')
    h.input.type('/plugin rows subagent')
    await vi.waitFor(() => { expect(plain()).toContain('Plugin rows (1)') })
    expect(plain()).toContain('[ ] tool-subagent  @deepseek-ai/dsh-tool-subagent')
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
    h.input.type('/plugin remove @deepseek-ai/dsh-core')
    await vi.waitFor(() => { expect(plain()).toContain('✗ plugin not-removable: built in') })
    expect(plain()).toContain('pending build scripts: esbuild')
    h.input.type('/plugin enable @deepseek-ai/dsh-extra')
    await vi.waitFor(() => { expect(plain()).toContain('✓ plugin @deepseek-ai/dsh-extra@1.0.0 (applied)') })
    expect(setBundleEnabled).toHaveBeenCalledWith('@deepseek-ai/dsh-extra', true)
    h.input.type('/plugin disable @deepseek-ai/dsh-extra')
    await vi.waitFor(() => { expect(setBundleEnabled).toHaveBeenLastCalledWith('@deepseek-ai/dsh-extra', false) })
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
    const h = await harness({ memory })
    const plain = (): string => h.text().replace(/\x1b\[[0-9;?]*[A-Za-z]/gu, '')
    h.input.type('which package manager do I prefer?')
    await vi.waitFor(() => { expect(plain()).toContain('↺ recalled saved memory') })
    await vi.waitFor(() => { expect(h.messages).toHaveLength(1) })
    const content = h.messages[0]?.content[0]
    expect(content?.type === 'text' ? content.text : '').toContain('Prefers pnpm')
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
    await vi.waitFor(() => { expect(plain()).toContain('@deepseek-ai/dsh-web-search-searxng') })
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

  it('controls opt-in browser tools through /browser', async () => {
    const enable = vi.fn(async (headed: boolean) => `Playwright browser started (${headed ? 'headed' : 'headless'} Chromium).`)
    const disable = vi.fn(async () => 'Playwright browser stopped.')
    const status = vi.fn(async () => 'Playwright browser is off.')
    const h = await harness({ browser: { enable, disable, status } })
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
    h.input.type('/browser weird')
    await vi.waitFor(() => { expect(plain()).toContain('usage: /browser [status|on [headless|headed]|off]') })
    await vi.waitFor(() => { expect(h.input.prompts).toBeGreaterThanOrEqual(5) })
    h.input.type('/exit')
    await h.run
    const missing = await harness()
    missing.input.type('/browser')
    await vi.waitFor(() => { expect(missing.text()).toContain('browser control is unavailable') })
    missing.input.type('/exit')
    await missing.run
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
})
