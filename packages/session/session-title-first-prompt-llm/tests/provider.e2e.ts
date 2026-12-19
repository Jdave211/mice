import AgentRegistry from '@mice-ai/mice-agent'
import { createUserMessage } from '@mice-ai/mice-llm'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@mice-ai/cordis'
import LlmRuntime from '@mice-ai/mice-llm'
import * as LlmMice from '@mice-ai/mice-llm-compat-api-key'
import MiceAuth from '@mice-ai/mice-compat-auth'
import { type SessionId } from '@mice-ai/mice-session'
import SessionStore from '@mice-ai/mice-session-store'
import SessionTitleService from '@mice-ai/mice-session-title'
import PersistedSessionDataService from '@mice-ai/mice-session-data-persisted'
import SessionProjectionRegistry from '@mice-ai/mice-session-projection'
import { createLiveSession } from '@mice-ai/mice-agent-loop-testkit'
import * as FirstMessageTitleProvider from '@mice-ai/mice-session-title-first-prompt-llm'
import { brandString } from '@mice-ai/mice-brand'

const contexts: Context[] = []

afterEach(async () => {
  await Promise.all(contexts.splice(0).map(ctx => ctx.fiber.dispose()))
})

describe.skipIf(!process.env.MICE_API_KEY)('first-prompt title provider with real Mice API', () => {
  it('replaces the fallback with a short model title', async () => {
    const ctx = new Context()
    contexts.push(ctx)
    await ctx.plugin(LlmRuntime)
    await ctx.plugin(MiceAuth)
    await ctx.plugin(LlmMice, { thinking: 'disabled' })
    await ctx.plugin(SessionStore)
    await ctx.plugin(PersistedSessionDataService)
    await ctx.plugin(SessionProjectionRegistry)
    await ctx.plugin(AgentRegistry)
    await ctx.plugin(SessionTitleService, {
      fallbackMaxWords: 5,
      fallbackMaxBytes: 40,
      maxTitleBytes: 80,
    })
    await ctx.plugin(FirstMessageTitleProvider, {
      targetWords: 5,
      targetCjkCharacters: 10,
      maxInputBytes: 4_096,
      maxOutputTokens: 64,
      timeoutMs: 60_000,
      provider: 'compat-official',
      model: 'compat-v4-flash',
    })
    const session = await createLiveSession(ctx, { id: brandString<SessionId>('real-title-provider') })
    session.append('turn/start', {
      turn: 1,
    })
    const message = session.append('user/message', createUserMessage({
      content: [{ type: 'text', text: 'Explain why append-only logs make session titles durable.' }],
      source: { kind: 'user' },
    }), { surfaceOp: 'append' })

    const title = await ctx.sessionTitle.refresh(session)

    expect(title).toMatchObject({
      messageSeqs: [message.seq],
      source: {
        kind: 'provider',
        provider: 'session-title-first-prompt-llm',
        model: { provider: 'compat-official', model: 'compat-v4-flash' },
      },
    })
    expect(title?.title.length).toBeGreaterThan(0)
    expect(Buffer.byteLength(title?.title ?? '', 'utf8')).toBeLessThanOrEqual(80)
  })
})
