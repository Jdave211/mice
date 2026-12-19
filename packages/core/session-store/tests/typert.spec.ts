import { fixtureLive } from './fixtures.ts'
import { MemorySessionDataService } from '@mice-ai/mice-agent-loop-testkit'
import { describe, expect, it, onTestFinished } from 'vitest'
import { Context } from '@mice-ai/cordis'
import type { SessionId } from '@mice-ai/mice-session'
import SessionStore from '@mice-ai/mice-session-store'
import TypertRegistry from '@mice-ai/mice-typert-registry'
import { brandString } from '@mice-ai/mice-brand'

describe('Session Typert provider', () => {
  it('contributes live Session lookup in either service load order', async () => {
    const ctx = new Context()
    onTestFinished(async () => { await ctx.fiber.dispose() })
    const sessionFiber = ctx.plugin(SessionStore)
    await sessionFiber
    await ctx.plugin(MemorySessionDataService)
    await ctx.plugin(TypertRegistry)
    const session = (await fixtureLive(ctx, brandString<SessionId>('remote-session')))

    const lookup = ctx.typert.lookups.get('session')
    expect(lookup).toMatchObject({
      parameter: 'session',
      wire: 'sessionId',
      resource: 'session',
      hostTypeSymbol: '@mice-ai/mice-session#Session',
      wireTypeSymbol: '@mice-ai/mice-session/types#SessionId',
    })
    expect(lookup?.resolve(session.id)).toBe(session)

    await sessionFiber.dispose()
    expect(ctx.typert.lookups.get('session')).toBeUndefined()
  })
})
