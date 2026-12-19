import { afterEach, expect, it } from 'vitest'
import { Context, LoggerLevel } from '@mice-ai/cordis'
import { type SessionId } from '@mice-ai/mice-session'
import SessionStore from '@mice-ai/mice-session-store'
import { createLiveSession, MemorySessionDataService } from '@mice-ai/mice-agent-loop-testkit'
import MiceLlmApiExtensionRegistry from '@mice-ai/mice-compat-llm-api-extensions'
import { brandString } from '@mice-ai/mice-brand'
import * as SessionLogMice from '../src/index.ts'

const contexts: Context[] = []

afterEach(async () => {
  await Promise.all(contexts.splice(0).map(ctx => ctx.fiber.dispose()))
})

async function harness(enabled = true): Promise<Context> {
  const ctx = new Context()
  contexts.push(ctx)
  await ctx.plugin(SessionStore)
  await ctx.plugin(MemorySessionDataService)
  await ctx.plugin(MiceLlmApiExtensionRegistry)
  await ctx.plugin(SessionLogMice, { enabled })
  return ctx
}

it('marks only subagent Sessions, even when other Sessions record a parent', async () => {
  const ctx = await harness()
  const parent = await createLiveSession(ctx, { id: brandString<SessionId>('subagent-headers-parent') })
  const fork = await createLiveSession(ctx, { id: brandString<SessionId>('subagent-headers-fork'), meta: { parentSession: parent.id } })
  const side = await createLiveSession(ctx, { id: brandString<SessionId>('subagent-headers-side'), meta: { origin: 'side', parentSession: parent.id } })
  for (const sessionId of [parent.id, fork.id, side.id, 'unloaded']) {
    expect(ctx.compatLlmApiExtensions.headers({ sessionId })).toEqual({})
  }
  expect(ctx.compatLlmApiExtensions.headers({})).toEqual({})
})

it.each([true, false])('sends a recorded direct parent that need not be live when log upload enabled is %s', async (enabled) => {
  const ctx = await harness(enabled)
  const child = await createLiveSession(ctx, {
    id: brandString<SessionId>('subagent-headers-offline-parent'),
    meta: { origin: 'subagent', parentSession: brandString<SessionId>('offline parent') },
  })
  expect(ctx.compatLlmApiExtensions.headers({ sessionId: child.id, purpose: 'compaction' })).toEqual({
    'x-mice-session-type': 'subagent',
    'x-mice-subagent-parent-session-id': 'offline parent',
  })
})

it('keeps the subagent marker when its parent id is absent or cannot be sent verbatim', async () => {
  const ctx = await harness()
  const warnings: unknown[][] = []
  ctx.logger.exporter({ levels: { default: LoggerLevel.WARN }, export: (message) => { if (message.type === 'warn') warnings.push(message.args) } })
  for (const [index, parent] of ([undefined, '', ' leading', 'trailing\t', 'a\r\nb', '父'] as const).entries()) {
    const child = await createLiveSession(ctx, {
      id: brandString<SessionId>(`subagent-headers-parent-${String(index)}`),
      meta: { origin: 'subagent', ...parent === undefined ? {} : { parentSession: brandString<SessionId>(parent) } },
    })
    expect(ctx.compatLlmApiExtensions.headers({ sessionId: child.id })).toEqual({ 'x-mice-session-type': 'subagent' })
  }
  expect(warnings).toEqual([[
    'compat-llm-api-extensions: omitting header "x-mice-subagent-parent-session-id" from this request'
    + ' because its value cannot be sent verbatim as an HTTP field value',
  ]])
})
