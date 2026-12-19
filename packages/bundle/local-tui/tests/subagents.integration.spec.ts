/**
 * Real-stack subagent integration tests: real AgentLoop, SubagentRuntime,
 * in-process spawn provider, JSONL persistence, tool pipeline, and the Mice
 * `subagents` tool with only the LLM stream scripted.
 */

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@mice-ai/cordis'
import { brandString } from '@mice-ai/mice-brand'
import type { Agent } from '@mice-ai/mice-agent'
import {
  LlmAdapter,
  createUserMessage,
  type GenerateOptions,
  type LlmResolvedModelInfo,
  type StreamChunk,
  type ToolCallId,
} from '@mice-ai/mice-llm'
import type { SessionEvent, SessionId } from '@mice-ai/mice-session'
import {
  mountAgentLoopTestDependencies,
  mountAgentLoopTestHarness,
} from '@mice-ai/mice-agent-loop-testkit'
import SubagentRuntime from '@mice-ai/mice-subagent'
import * as SubagentSpawn from '@mice-ai/mice-subagent-spawn-in-process'
import * as JsonlSessionPersistence from '@mice-ai/mice-session-persistence-jsonl'
import { defineTool } from '@mice-ai/mice-tools'
import { createSubagentsTool } from '../src/subagents.ts'

const contexts: Context[] = []
const directories: string[] = []

afterEach(async () => {
  for (const ctx of contexts.splice(0)) await ctx.fiber.dispose()
  for (const directory of directories.splice(0)) await rm(directory, { recursive: true, force: true })
})

function textChunks(text: string): StreamChunk[] {
  return [
    { type: 'block-start', index: 0, blockType: 'text' },
    { type: 'text-delta', index: 0, text },
    { type: 'block-end', index: 0, block: { type: 'text', text } },
    { type: 'finish', reason: { kind: 'stop' } },
  ]
}

function toolCallChunks(id: string, name: string, args: unknown): StreamChunk[] {
  const callId = brandString<ToolCallId>(id)
  const json = JSON.stringify(args)
  return [
    { type: 'block-start', index: 0, blockType: 'tool-call' },
    { type: 'tool-call-delta', index: 0, id: callId, name, argumentsDelta: json },
    { type: 'block-end', index: 0, block: { type: 'tool-call', id: callId, name, arguments: json } },
    { type: 'finish', reason: { kind: 'tool-calls' } },
  ]
}

const CHILD_ROLE = /Role: (general|investigate|research|implement|review)\\n/u

interface ScriptHooks {
  readonly parent: (raw: string) => StreamChunk[] | Promise<StreamChunk[]>
  readonly child: (role: string, raw: string) => StreamChunk[] | Promise<StreamChunk[]>
}

/** LLM adapter that routes by the real request text and records child overlap. */
class RoutingAdapter extends LlmAdapter {
  readonly requests: GenerateOptions[] = []
  readonly childRoles: string[] = []
  readonly parentRequests: string[] = []
  activeChildren = 0
  maxActiveChildren = 0

  constructor(private readonly hooks: ScriptHooks) {
    super()
  }

  override resolveModel(provider: string, model: string): Promise<LlmResolvedModelInfo> {
    return Promise.resolve({ provider, id: model, name: model })
  }

  override async *stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    this.requests.push(options)
    const raw = JSON.stringify(options.messages)
    const role = CHILD_ROLE.exec(raw)?.[1]
    let chunks: StreamChunk[]
    if (role !== undefined) {
      this.childRoles.push(role)
      this.activeChildren += 1
      this.maxActiveChildren = Math.max(this.maxActiveChildren, this.activeChildren)
      try {
        chunks = await this.hooks.child(role, raw)
      } finally {
        this.activeChildren -= 1
      }
    } else {
      this.parentRequests.push(raw)
      chunks = await this.hooks.parent(raw)
    }
    for (const chunk of chunks) {
      if (options.signal?.aborted === true) throw new Error('aborted')
      yield chunk
    }
  }
}

async function setup(hooks: ScriptHooks, options: { maxDepth?: number; maxActiveSubagents?: number } = {}) {
  const ctx = new Context()
  contexts.push(ctx)
  const directory = await mkdtemp(join(tmpdir(), 'mice-subagents-integration-'))
  directories.push(directory)
  await mountAgentLoopTestDependencies(ctx, { workingDirectory: true })
  await ctx.plugin(JsonlSessionPersistence, { root: join(directory, 'sessions') })
  await mountAgentLoopTestHarness(ctx)
  await ctx.plugin(SubagentRuntime, { maxDepth: options.maxDepth ?? 1, maxActiveSubagents: options.maxActiveSubagents ?? 4 })
  await ctx.plugin(SubagentSpawn, { providerName: 'spawn' })
  await ctx.plugin({
    name: 'mice-subagents-under-test',
    inject: ['tools', 'subagents'],
    apply(pluginCtx: Context) {
      pluginCtx.tools.register(createSubagentsTool(pluginCtx.subagents))
    },
  })
  const adapter = new RoutingAdapter(hooks)
  ctx.llm.registerAdapter(['mock'], adapter)
  const parentHandle = await ctx.agents.create({
    sessionId: brandString<SessionId>('parent-int'),
    meta: { cwd: directory },
    agentOptions: { provider: 'mock', model: 'mock' },
  })
  await parentHandle.agent.whenIdle()
  return { ctx, parent: parentHandle.agent, adapter, directory }
}

function settlementEvents(agent: Agent): SessionEvent[] {
  return agent.session.snapshotEvents().filter((event) => {
    if (event.type !== 'user/message') return false
    const source = event.data.source as { readonly kind?: string }
    return source.kind === 'subagent-settled'
  })
}

describe('Mice subagents integration', () => {
  it('runs two real child agents concurrently, delivers both notices, and wakes the parent', async () => {
    let arrived = 0
    let releaseBarrier!: () => void
    const barrier = new Promise<void>((resolve) => { releaseBarrier = resolve })
    const children = new Map<SessionId, Agent>()
    let parentStep = 0
    let collected = 0
    const { ctx, parent, adapter } = await setup({
      child: async (role) => {
        arrived += 1
        expect(role).toMatch(/^(research|implement)$/u)
        if (arrived === 2) releaseBarrier()
        await barrier
        return textChunks(role === 'research'
          ? 'Research findings: prefer one tool call per step.'
          : 'Implemented the small change and verified the check.')
      },
      parent: (raw) => {
        parentStep += 1
        if (raw.includes('Background subagent')) {
          collected += 1
          return textChunks(`Collected child result ${String(collected)}.`)
        }
        if (raw.includes('Started 2 subagents in parallel')) {
          return textChunks('Both workers are running in the background.')
        }
        return toolCallChunks('call-parent-subagents', 'subagents', {
          tasks: [
            { role: 'research', task: 'Research local model tool calling.', name: 'researcher' },
            { role: 'implement', task: 'Implement a tiny verified change.', name: 'builder' },
          ],
        })
      },
    })
    ctx.on('subagent/start', (info) => {
      const child = ctx.agents.get(info.id)
      if (child !== undefined) children.set(info.id, child)
    })

    parent.followup(createUserMessage({
      content: [{ type: 'text', text: 'Run research and implementation in parallel.' }],
      source: { kind: 'user' },
    }))
    await parent.whenIdle()
    await vi.waitFor(() => { expect(settlementEvents(parent)).toHaveLength(2) }, { timeout: 5000 })
    await parent.whenIdle()

    expect(adapter.maxActiveChildren).toBeGreaterThanOrEqual(2)
    expect(adapter.childRoles.sort()).toEqual(['implement', 'research'])
    expect(children.size).toBe(2)
    expect(adapter.parentRequests.some(raw => raw.includes('Started 2 subagents in parallel'))).toBe(true)

    for (const [id, child] of children) {
      expect(child.session.header.origin).toBe('subagent')
      expect(child.session.header.parentSession).toBe(parent.id)
      expect(child.session.header.delegationDepth).toBe(1)
      expect(child.options.subagentDepth).toBe(1)
      expect(JSON.stringify(child.session.snapshotEvents())).toContain('Role: ')
      await vi.waitFor(() => { expect(ctx.agents.get(id)).toBeUndefined() }, { timeout: 5000 })
    }
    const parentEvents = parent.session.snapshotEvents()
    const toolResult = parentEvents.find(event => event.type === 'tool/result')
    expect(toolResult?.type === 'tool/result' ? JSON.stringify(toolResult.data.message.content) : '').toContain('Started 2 subagents in parallel:')
    expect(JSON.stringify(parentEvents)).toContain('Both workers are running in the background.')
    expect(JSON.stringify(parentEvents)).toContain('Collected child result')
    expect(parentStep).toBeGreaterThanOrEqual(3)
  })

  it('lets the parent end its turn while children run, then wakes it with both notices', async () => {
    let releaseChildren!: () => void
    const gate = new Promise<void>((resolve) => { releaseChildren = resolve })
    let childRequests = 0
    const started: SessionId[] = []
    const { ctx, parent } = await setup({
      child: async (role) => {
        childRequests += 1
        await gate
        return textChunks(`${role} finished its background assignment.`)
      },
      parent: (raw) => {
        if (raw.includes('Background subagent')) return textChunks('Collected both background results.')
        if (raw.includes('Started 2 subagents in parallel')) return textChunks('Waiting for the workers to finish.')
        return toolCallChunks('call-parent-background', 'subagents', {
          tasks: [
            { role: 'investigate', task: 'Trace the slow background issue.', name: 'tracer' },
            { role: 'review', task: 'Review the background path.', name: 'reviewer' },
          ],
        })
      },
    })
    ctx.on('subagent/start', (info) => { started.push(info.id) })

    parent.followup(createUserMessage({
      content: [{ type: 'text', text: 'Start slow background workers and wait for their reports.' }],
      source: { kind: 'user' },
    }))
    await parent.whenIdle()
    await vi.waitFor(() => { expect(childRequests).toBe(2) }, { timeout: 5000 })

    expect(started).toHaveLength(2)
    expect(settlementEvents(parent)).toEqual([])
    expect(parent.session.snapshotEvents().filter(event => event.type === 'turn/start')).toHaveLength(1)
    expect(JSON.stringify(parent.session.snapshotEvents())).toContain('Waiting for the workers to finish.')

    releaseChildren()
    await vi.waitFor(() => {
      expect(settlementEvents(parent)).toHaveLength(2)
      const events = parent.session.snapshotEvents()
      expect(events.filter(event => event.type === 'turn/start').length).toBeGreaterThan(1)
      expect(JSON.stringify(events)).toContain('Collected both background results.')
    }, { timeout: 5000 })
    await parent.whenIdle()

    const text = JSON.stringify(parent.session.snapshotEvents())
    expect(text).toContain('investigate finished its background assignment.')
    expect(text).toContain('review finished its background assignment.')
    for (const id of started) expect(ctx.agents.get(id)).toBeUndefined()
  })

  it('runs a multi-step child tool call in its own session and returns the summary to the parent', async () => {
    let childCalls = 0
    const children = new Map<SessionId, Agent>()
    const { ctx, parent, directory } = await setup({
      child: () => {
        childCalls += 1
        if (childCalls === 1) {
          return toolCallChunks('call-child-write', 'write_probe', { content: 'hello from child' })
        }
        return textChunks('Wrote hello from child to probe.txt.')
      },
      parent: (raw) => {
        if (raw.includes('Background subagent')) return textChunks('Received the writer summary.')
        if (raw.includes('Started 1 subagent in parallel')) return textChunks('Writer started.')
        return toolCallChunks('call-parent-writer', 'subagents', {
          tasks: [{ role: 'implement', task: 'Write hello from child to probe.txt and confirm.', name: 'writer' }],
        })
      },
    })
    ctx.on('subagent/start', (info) => {
      const child = ctx.agents.get(info.id)
      if (child !== undefined) children.set(info.id, child)
    })
    ctx.tools.register(defineTool({
      name: 'write_probe',
      description: 'Write probe text into the workspace probe file.',
      parameters: { content: { type: 'string', required: true } },
      output: { schema: { type: 'string' as const }, render: (_args, value) => [{ type: 'text' as const, text: value }] },
      async execute(args) {
        await writeFile(join(directory, 'probe.txt'), args.content, 'utf8')
        return `wrote ${String(args.content.length)} chars`
      },
    }))

    parent.followup(createUserMessage({
      content: [{ type: 'text', text: 'Delegate writing the probe file.' }],
      source: { kind: 'user' },
    }))
    await parent.whenIdle()
    await vi.waitFor(() => {
      expect(settlementEvents(parent)).toHaveLength(1)
      expect(JSON.stringify(parent.session.snapshotEvents())).toContain('Received the writer summary.')
    }, { timeout: 5000 })
    await parent.whenIdle()

    expect(childCalls).toBe(2)
    expect(await readFile(join(directory, 'probe.txt'), 'utf8')).toBe('hello from child')
    const parentText = JSON.stringify(parent.session.snapshotEvents())
    expect(parentText).toContain('Wrote hello from child to probe.txt.')
    expect(children.size).toBe(1)
    const childEvents = JSON.stringify([...children.values()].flatMap(child => child.session.snapshotEvents()))
    expect(childEvents).toContain('write_probe')
    expect(childEvents).toContain('wrote 16 chars')
  })

  it('applies role tool restrictions before the child can call a denied tool', async () => {
    let webCalls = 0
    let childCalls = 0
    const { ctx, parent } = await setup({
      child: () => {
        childCalls += 1
        if (childCalls === 1) return toolCallChunks('call-denied-web', 'web_search', { queries: ['blocked'] })
        return textChunks('Web tool was restricted; completed without it.')
      },
      parent: (raw) => {
        if (raw.includes('Background subagent')) return textChunks('Received restricted child result.')
        if (raw.includes('Started 1 subagent in parallel')) return textChunks('Child started.')
        return toolCallChunks('call-parent-restricted', 'subagents', {
          tasks: [{ role: 'implement', task: 'Search the web for this task.', name: 'restricted' }],
        })
      },
    })
    ctx.tools.register(defineTool({
      name: 'web_search',
      description: 'Test web search that should be hidden from implement children.',
      parameters: { queries: { type: 'array', items: { type: 'string' }, required: true } },
      output: { schema: { type: 'string' as const }, render: (_args, value) => [{ type: 'text' as const, text: value }] },
      async execute() {
        webCalls += 1
        return 'web search should not run'
      },
    }))
    parent.followup(createUserMessage({
      content: [{ type: 'text', text: 'Delegate a restricted implementation task.' }],
      source: { kind: 'user' },
    }))
    await parent.whenIdle()
    await vi.waitFor(() => {
      expect(settlementEvents(parent)).toHaveLength(1)
      expect(JSON.stringify(parent.session.snapshotEvents())).toContain('Received restricted child result.')
    }, { timeout: 5000 })
    await parent.whenIdle()
    expect(webCalls).toBe(0)
    expect(childCalls).toBe(2)
  })

  it('blocks nested delegation from a child and still returns the child result', async () => {
    const started: SessionId[] = []
    const notices: Array<{ readonly stopReason?: string }> = []
    let childCall = 0
    const { ctx, parent } = await setup({
      child: () => {
        childCall += 1
        if (childCall === 1) {
          return toolCallChunks('call-nested', 'subagents', {
            tasks: [{ role: 'research', task: 'Grandchild task' }],
          })
        }
        return textChunks('Nested delegation was rejected; completed directly.')
      },
      parent: (raw) => {
        if (raw.includes('Background subagent')) return textChunks('Parent received the nested result.')
        if (raw.includes('Started 1 subagent in parallel')) return textChunks('Worker started.')
        return toolCallChunks('call-parent-one', 'subagents', {
          tasks: [{ role: 'investigate', task: 'Try to delegate a grandchild task.', name: 'worker' }],
        })
      },
    })
    ctx.on('subagent/start', (info) => { started.push(info.id) })
    ctx.on('subagent/end', (info) => { notices.push({ stopReason: info.stopReason }) })

    parent.followup(createUserMessage({
      content: [{ type: 'text', text: 'Test nested delegation.' }],
      source: { kind: 'user' },
    }))
    await parent.whenIdle()
    await vi.waitFor(() => { expect(settlementEvents(parent)).toHaveLength(1) }, { timeout: 5000 })
    await parent.whenIdle()

    expect(started).toHaveLength(1)
    expect(notices).toEqual([{ stopReason: 'completed' }])
    expect(childCall).toBe(2)
    const child = ctx.agents.get(started[0]!)
    expect(child).toBeUndefined()
    const parentText = JSON.stringify(parent.session.snapshotEvents())
    expect(parentText).toContain('Nested delegation was rejected; completed directly.')
  })

  it('delivers failure notices for a failed child without hanging the parent', async () => {
    const ended: string[] = []
    const { ctx, parent } = await setup({
      child: (role) => {
        if (role === 'research') throw new Error('research worker failed')
        return textChunks('Implementation survived.')
      },
      parent: (raw) => {
        if (raw.includes('Background subagent')) return textChunks('Collected failure and success notices.')
        if (raw.includes('Started 2 subagents in parallel')) return textChunks('Workers started; one may fail.')
        return toolCallChunks('call-parent-failure', 'subagents', {
          tasks: [
            { role: 'research', task: 'Fail on purpose.' },
            { role: 'implement', task: 'Succeed on purpose.' },
          ],
        })
      },
    })
    ctx.on('subagent/end', (info) => { ended.push(`${String(info.id)}:${info.stopReason}`) })

    parent.followup(createUserMessage({
      content: [{ type: 'text', text: 'Test child failure handling.' }],
      source: { kind: 'user' },
    }))
    await parent.whenIdle()
    await vi.waitFor(() => { expect(settlementEvents(parent)).toHaveLength(2) }, { timeout: 5000 })
    await parent.whenIdle()

    expect(ended).toHaveLength(2)
    expect(ended.some(entry => entry.endsWith(':error'))).toBe(true)
    expect(ended.some(entry => entry.endsWith(':completed'))).toBe(true)
    expect(JSON.stringify(parent.session.snapshotEvents())).toContain('Collected failure and success notices.')
  })

  it('rejects a batch larger than the runtime concurrency limit through the real tool pipeline', async () => {
    const started: string[] = []
    const { ctx, parent, adapter } = await setup({
      child: () => textChunks('should not run'),
      parent: (raw) => {
        if (raw.includes('at most 2 tasks')) {
          return textChunks('Batch was rejected by the runtime concurrency limit.')
        }
        return toolCallChunks('call-too-many', 'subagents', {
          tasks: [
            { role: 'general', task: 'one' },
            { role: 'general', task: 'two' },
            { role: 'general', task: 'three' },
          ],
        })
      },
    }, { maxActiveSubagents: 2 })
    ctx.on('subagent/start', (info) => { started.push(String(info.id)) })

    parent.followup(createUserMessage({
      content: [{ type: 'text', text: 'Try to start too many workers.' }],
      source: { kind: 'user' },
    }))
    await parent.whenIdle()

    expect(started).toEqual([])
    expect(adapter.childRoles).toEqual([])
    const events = JSON.stringify(parent.session.snapshotEvents())
    expect(events).toContain('tasks may contain at most 2 tasks')
    expect(events).toContain('Batch was rejected by the runtime concurrency limit.')
  })
})
