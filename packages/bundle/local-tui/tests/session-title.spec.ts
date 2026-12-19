import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@mice-ai/cordis'
import { brandString } from '@mice-ai/mice-brand'
import type { SessionSeq } from '@mice-ai/mice-session'
import type { SessionTitleProvider, SessionTitleProviderId } from '@mice-ai/mice-session-title'
import { MICE_SESSION_TITLE_PROVIDER, deriveSessionTitle, installSessionTitleProvider } from '../src/session-title.ts'

const contexts: Context[] = []
afterEach(async () => {
  for (const ctx of contexts.splice(0)) await ctx.fiber.dispose()
})

describe('Mice session titles', () => {
  it('derives concise titles from natural prompts', () => {
    expect(deriveSessionTitle('please can you tell me what this project is about?')).toBe('Project overview')
    expect(deriveSessionTitle('What is this repo about?')).toBe('Repo overview')
    expect(deriveSessionTitle('Build a stylish rock-paper-scissors web game with animations')).toBe('Build a stylish rock-paper-scissors web game…')
    expect(deriveSessionTitle('Can you fix the failing unit tests please?')).toBe('Fix the failing unit tests please')
    expect(deriveSessionTitle('Hello!')).toBe('Hello')
    expect(deriveSessionTitle('   ?  ')).toBe('New session')
    expect(deriveSessionTitle('')).toBe('New session')
    expect(deriveSessionTitle('Line one\nline two')).toBe('Line one')
    expect(deriveSessionTitle('x'.repeat(200))).toHaveLength(64)
  })

  it('registers one deterministic first-prompt provider', async () => {
    const ctx = new Context()
    contexts.push(ctx)
    let provider: SessionTitleProvider | undefined
    ctx.provide('sessionTitle', {
      register(candidate: SessionTitleProvider) {
        provider = candidate
        return () => {}
      },
    } as never)
    installSessionTitleProvider(ctx)
    await new Promise(resolve => setImmediate(resolve))
    expect(provider?.id).toBe(brandString<SessionTitleProviderId>(MICE_SESSION_TITLE_PROVIDER))
    expect(provider?.automatic).toBe('first-prompt')
    expect(await provider?.generate({ messages: [] } as never)).toEqual({ title: 'New session', messageSeqs: [] })
    const seq = 7 as SessionSeq
    expect(await provider?.generate({ messages: [{ seq, text: 'Create a study planner' }] } as never)).toEqual({
      title: 'Create a study planner',
      messageSeqs: [seq],
    })
  })
})
