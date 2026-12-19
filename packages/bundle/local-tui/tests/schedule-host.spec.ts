import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@mice-ai/cordis'
import { brandString } from '@mice-ai/mice-brand'
import type { Agent, AgentHandle, ModelSelection } from '@mice-ai/mice-agent'
import type { SessionId } from '@mice-ai/mice-session'
import { LocalScheduleSessionController } from '../src/schedule-host.ts'

const contexts: Context[] = []
afterEach(async () => {
  for (const ctx of contexts.splice(0)) await ctx.fiber.dispose()
})

function fakeAgent(id: SessionId, previous?: ModelSelection) {
  const select = vi.fn()
  const current = vi.fn(() => previous)
  const agent = {
    id,
    session: { id, header: { cwd: '/work' } },
    model: { current, select },
  } as never as Agent
  return { agent, select, current }
}

function fakeHandle(agent: Agent): AgentHandle & { dispose: ReturnType<typeof vi.fn<() => Promise<void>>> } {
  const dispose = vi.fn<() => Promise<void>>(async () => {})
  return { agent, dispose }
}

type SetupCallback = (agentCtx: Context, agent: Agent) => void
interface FakeCreateRequest {
  sessionId?: SessionId
  meta?: { cwd?: string }
  setup?: SetupCallback
}
interface FakeResumeRequest {
  resumeSessionId: SessionId
  setup?: SetupCallback
}

function setup(options: { selection?: ModelSelection; live?: Agent } = {}) {
  const ctx = new Context()
  contexts.push(ctx)
  const selection: ModelSelection = options.selection ?? { provider: 'local', model: 'qwen3.5:4b' }
  const createdHandles: AgentHandle[] = []
  let resumedPrevious: ModelSelection | undefined
  let resumeError: unknown
  let resumed: {
    agent: Agent
    handle: AgentHandle
    select: ReturnType<typeof vi.fn>
    current: ReturnType<typeof vi.fn>
  } | undefined
  const create = vi.fn(async (request: FakeCreateRequest) => {
    const id = request.sessionId ?? brandString<SessionId>('session-default')
    const fake = fakeAgent(id)
    const setupCtx = { on: vi.fn(() => () => undefined) } as never as Context
    request.setup?.(setupCtx, fake.agent)
    const handle = fakeHandle(fake.agent)
    createdHandles.push(handle)
    return handle
  })
  const resume = vi.fn(async (request: FakeResumeRequest) => {
    if (resumeError !== undefined) throw resumeError
    const fake = fakeAgent(request.resumeSessionId, resumedPrevious)
    const setupCtx = { on: vi.fn(() => () => undefined) } as never as Context
    request.setup?.(setupCtx, fake.agent)
    const handle = fakeHandle(fake.agent)
    resumed = { ...fake, handle }
    return handle
  })
  const liveAgents = new Map<SessionId, Agent>()
  if (options.live !== undefined) liveAgents.set(options.live.session.id, options.live)
  ctx.provide('sessions', {} as never)
  ctx.provide('agents', {
    get: (id: SessionId) => liveAgents.get(id),
    create,
    resume,
  } as never)
  ctx.provide('agentDefaultModel', { currentSelection: () => selection } as never)
  const controller = new LocalScheduleSessionController(ctx)
  return {
    ctx,
    controller,
    create,
    resume,
    createdHandles,
    created: () => createdHandles,
    get resumed() { return resumed },
    setResumedPrevious(value: ModelSelection | undefined) { resumedPrevious = value },
    setResumeError(value: unknown) { resumeError = value },
  }
}

describe('local schedule session controller', () => {
  it('creates fresh Sessions with the default model and disposes tracked handles on teardown', async () => {
    const world = setup()
    const id = brandString<SessionId>('session-reserved')
    const result = await world.controller.create({ sessionId: id, cwd: '/work' })
    expect(result).toEqual({ sessionId: id })
    expect(world.create).toHaveBeenCalledTimes(1)
    expect(world.create.mock.calls[0]?.[0]).toMatchObject({
      sessionId: id,
      meta: { cwd: '/work' },
      agentOptions: { provider: 'local', model: 'qwen3.5:4b' },
    })
    expect(world.created()).toHaveLength(1)
    expect(world.created()[0]?.dispose).not.toHaveBeenCalled()
    await world.ctx.fiber.dispose()
    expect(world.created()[0]?.dispose).toHaveBeenCalledTimes(1)
  })

  it('generates a fresh id when omitted, resolves live agents, and reuses a live target', async () => {
    const liveId = brandString<SessionId>('session-live')
    const live = fakeAgent(liveId).agent
    const world = setup({ live })
    const generated = await world.controller.create({})
    expect(String(generated.sessionId)).toMatch(/^session-/u)
    expect(world.create).toHaveBeenCalledTimes(1)
    await world.controller.create({ sessionId: liveId })
    expect(world.create).toHaveBeenCalledTimes(1)
    await expect(world.controller.resolveAgent(liveId)).resolves.toEqual({ agent: live })
    expect(world.resume).not.toHaveBeenCalled()
  })

  it('resumes stored targets with model selection setup and preserves effective effort', async () => {
    const world = setup()
    const id = brandString<SessionId>('session-stored')
    world.setResumedPrevious({ provider: 'local', model: 'qwen3.5:4b', reasoningEffort: 'on' as never })
    const resolved = await world.controller.resolveAgent(id)
    expect('agent' in resolved).toBe(true)
    expect(world.resume).toHaveBeenCalledWith(expect.objectContaining({
      resumeSessionId: id,
      agentOptions: { provider: 'local', model: 'qwen3.5:4b' },
    }))
    expect(world.resumed?.select).toHaveBeenCalledWith({
      provider: 'local',
      model: 'qwen3.5:4b',
      reasoningEffort: 'on',
    })
  })

  it('returns restoration errors instead of throwing', async () => {
    const world = setup()
    const id = brandString<SessionId>('session-missing')
    world.setResumeError(new Error('not found'))
    const result = await world.controller.resolveAgent(id)
    expect(result).toMatchObject({ error: expect.any(Error) })
    world.setResumeError('plain failure')
    const plain = await world.controller.resolveAgent(id)
    expect(plain).toMatchObject({ error: expect.any(Error) })
  })

  it('ignores unrelated disposal notices and uses the filesystem cwd fallback', async () => {
    const world = setup()
    const id = brandString<SessionId>('session-fs')
    world.ctx.provide('fs', {
      resolve: async (path: string) => path,
      processPath: () => '/canonical-work',
    } as never)
    await world.controller.create({ sessionId: id })
    expect(world.create.mock.calls[0]?.[0]).toMatchObject({ meta: { cwd: '/canonical-work' } })
    const handle = world.created()[0]!
    const unrelated = fakeAgent(brandString<SessionId>('other-session')).agent
    world.ctx.emit('agent/disposed', { agent: unrelated })
    world.ctx.emit('agent/disposed', { agent: handle.agent })
    await world.ctx.fiber.dispose()
    expect(handle.dispose).not.toHaveBeenCalled()
  })

  it('reports missing default model selection on automation Session creation', async () => {
    const ctx = new Context()
    contexts.push(ctx)
    ctx.provide('sessions', {} as never)
    ctx.provide('agents', { get: () => undefined, create: async () => { throw new Error('not used') }, resume: async () => { throw new Error('not used') } } as never)
    ctx.provide('agentDefaultModel', { currentSelection: () => undefined } as never)
    const controller = new LocalScheduleSessionController(ctx)
    await expect(controller.create({ cwd: '/work' })).rejects.toThrow('local automation requires the agentDefaultModel service')
  })

  it('resumes when the stored model has no previous effort', async () => {
    const world = setup()
    const id = brandString<SessionId>('session-no-effort')
    world.setResumedPrevious(undefined)
    await world.controller.resolveAgent(id)
    expect(world.resumed?.select).toHaveBeenCalledWith({ provider: 'local', model: 'qwen3.5:4b' })
  })

  it('mounts as the sessionController service through the plugin loader', async () => {
    const ctx = new Context()
    contexts.push(ctx)
    ctx.provide('sessions', {} as never)
    ctx.provide('agents', { get: () => undefined, create: async () => { throw new Error('not used') }, resume: async () => { throw new Error('not used') } } as never)
    ctx.provide('agentDefaultModel', { currentSelection: () => ({ provider: 'local', model: 'qwen3.5:4b' }) } as never)
    await ctx.plugin(LocalScheduleSessionController)
    expect(ctx.get('sessionController')).toBeInstanceOf(LocalScheduleSessionController)
  })
})
