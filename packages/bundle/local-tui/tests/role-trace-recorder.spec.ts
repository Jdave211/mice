import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { brandString } from '@mice-ai/mice-brand'
import type { SessionId } from '@mice-ai/mice-session'
import type { SubagentRunEndInfo, SubagentRunId } from '@mice-ai/mice-subagent'
import { RoleProcedureStore } from '../src/role-procedures.ts'
import { RoleTraceRecorder } from '../src/role-trace-recorder.ts'

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
})

async function makeStore(): Promise<RoleProcedureStore> {
  const root = await mkdtemp(join(tmpdir(), 'mice-role-trace-'))
  cleanups.push(async () => { await rm(root, { recursive: true, force: true }) })
  return new RoleProcedureStore(join(root, 'roles.db'))
}

const childId = brandString<SessionId>('child-trace-1')

function endInfo(overrides: Partial<SubagentRunEndInfo> = {}): SubagentRunEndInfo {
  return {
    runId: brandString<SubagentRunId>('run-1'),
    provider: 'spawn',
    parentSessionId: brandString<SessionId>('parent-1'),
    id: childId,
    local: true,
    stopReason: 'completed',
    lastAssistantMessage: [{ type: 'text', text: 'Found the issue in parser.ts.' }],
    ...overrides,
  }
}

function agentMessage(text: string): object {
  return {
    type: 'user/message',
    data: {
      content: [{ type: 'text', text: `Agent lead sent a message: ${text}` }],
      source: { kind: 'agent-message', form: 'relay', senderSessionId: brandString<SessionId>('parent-1') },
    },
  }
}

function toolCall(name: string): object {
  return { type: 'tool/call', data: { turn: 1, step: 1, name, callId: name, arguments: '{}' } }
}

describe('RoleTraceRecorder', () => {
  it('distills a completed multi-tool child trace into an inactive candidate', async () => {
    const store = await makeStore()
    const recorder = new RoleTraceRecorder(store)
    recorder.observe('unknown-session', agentMessage('ignored') as never)
    recorder.start(String(childId))
    recorder.observe(String(childId), agentMessage('Task (do this now):\nTrace the parser crash in src/parser.ts\n\nRole: investigate\nInvestigate carefully.') as never)
    recorder.observe(String(childId), toolCall('grep') as never)
    recorder.observe(String(childId), { type: 'assistant/message', data: { turn: 1, step: 1, message: { content: [] }, stream: [] } } as never)
    recorder.observe(String(childId), toolCall('read') as never)
    await recorder.end(endInfo())
    const procedures = await store.list('investigate')
    const candidate = procedures.find(procedure => procedure.sourceSession === String(childId))
    expect(candidate).toBeDefined()
    expect(candidate?.status).toBe('candidate')
    expect(candidate?.whenToUse).toContain('Trace the parser crash')
    expect(candidate?.steps).toContain('1. grep -> 2. read')
    expect((await store.search('investigate', 'Trace the parser crash in src/parser.ts', 3))
      .some(procedure => procedure.id === candidate?.id)).toBe(false)
  })

  it('ignores incomplete runs, single-tool traces, and untracked sessions', async () => {
    const store = await makeStore()
    const recorder = new RoleTraceRecorder(store)
    recorder.start(String(childId))
    recorder.observe(String(childId), agentMessage('Task (do this now):\nCheck one file\n\nRole: review') as never)
    recorder.observe(String(childId), toolCall('read') as never)
    await recorder.end(endInfo())
    expect(await store.list('review')).toHaveLength(2)
    await recorder.end(endInfo())
    expect(await store.list('review')).toHaveLength(2)
    recorder.start('child-error')
    recorder.observe('child-error', agentMessage('Task (do this now):\nCheck code\n\nRole: review') as never)
    recorder.observe('child-error', toolCall('read') as never)
    recorder.observe('child-error', toolCall('grep') as never)
    await recorder.end(endInfo({ id: brandString<SessionId>('child-error'), stopReason: 'error' }))
    expect(await store.list('review')).toHaveLength(2)
  })

  it('reports distillation failures without throwing and evicts old tracked children', async () => {
    const failures: unknown[] = []
    const fakeStore = {
      async distillTrace() { throw new Error('store write failed') },
    } as never
    const recorder = new RoleTraceRecorder(fakeStore, (error) => { failures.push(error) })
    recorder.start('child-fail')
    recorder.observe('child-fail', agentMessage('Task (do this now):\nAnalyze code\n\nRole: implement') as never)
    recorder.observe('child-fail', toolCall('read') as never)
    recorder.observe('child-fail', toolCall('grep') as never)
    await recorder.end(endInfo({ id: brandString<SessionId>('child-fail') }))
    expect(failures).toHaveLength(1)
    for (let index = 0; index < 70; index += 1) recorder.start(`child-old-${String(index)}`)
    await recorder.end(endInfo({ id: brandString<SessionId>('child-old-0') }))
    expect(failures).toHaveLength(1)
  })
})
