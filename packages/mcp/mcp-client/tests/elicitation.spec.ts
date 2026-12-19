import { describe, expect, it } from 'vitest'
import { Context } from '@mice-ai/cordis'
import type { Agent } from '@mice-ai/mice-agent'
import { answerMcpElicitation, withMcpElicitationContext } from '../src/elicitation.ts'

const agent = {} as Agent

function googleApprovalRequest(): never {
  return {
    method: 'elicitation/create',
    params: {
      mode: 'form',
      message: '**Quarterly review**  \nSend to dana@example.com?',
      requestedSchema: {
        type: 'object',
        required: ['approval_choice'],
        properties: {
          approval_choice: {
            type: 'string',
            title: 'Allow Mice to use send_message?',
            enum: ['ALLOW_ONCE', 'ALLOW_AUDIENCE_ALWAYS', 'ALLOW_TOOL_ALWAYS', 'DENY_ONCE'],
            enumNames: ['Allow once', 'Always allow for these recipients', 'Always allow this tool', "Don't allow"],
          },
        },
      },
    },
  } as never
}

async function ask(
  outcome: 'allowed-once' | 'rejected' | 'cancelled' | 'unavailable',
  request: never = googleApprovalRequest(),
  options: { withAgent?: boolean; provideApproval?: boolean } = {},
) {
  const ctx = new Context()
  const seen: unknown[] = []
  if (options.provideApproval !== false) {
    ctx.provide('approval' as never, {
      request: async (req: unknown) => {
        seen.push(req)
        return outcome
      },
    } as never)
  }
  const answer = await withMcpElicitationContext({
    ...(options.withAgent === false ? {} : { agent }),
    toolName: 'mcp__gmail__send_message',
  }, () => answerMcpElicitation(ctx, 'gmail', request))
  await ctx.fiber.dispose()
  return { answer, seen }
}

describe('MCP form elicitation approval bridge', () => {
  it('maps Google approval choices to approval requests and returns the selected enum value', async () => {
    const allowed = await ask('allowed-once')
    expect(allowed.answer).toEqual({ action: 'accept', content: { approval_choice: 'ALLOW_ONCE' } })
    expect(allowed.seen).toHaveLength(1)
    expect(allowed.seen[0]).toMatchObject({
      agent,
      toolName: 'mcp__gmail__send_message',
      displayReason: { en: expect.stringContaining('Allow Mice to use send_message?') as string },
    })
    expect((allowed.seen[0] as { reason?: string }).reason).toContain("Don't allow")

    const rejected = await ask('rejected')
    expect(rejected.answer).toEqual({ action: 'accept', content: { approval_choice: 'DENY_ONCE' } })
    expect((await ask('cancelled')).answer).toEqual({ action: 'cancel' })
    expect((await ask('unavailable')).answer).toEqual({ action: 'cancel' })
  })

  it('fails closed without approval support, a calling agent, or a supported enum schema', async () => {
    expect((await ask('allowed-once', googleApprovalRequest(), { provideApproval: false })).answer).toEqual({ action: 'cancel' })
    expect((await ask('allowed-once', googleApprovalRequest(), { withAgent: false })).answer).toEqual({ action: 'cancel' })
    const urlRequest = {
      method: 'elicitation/create',
      params: { mode: 'url', message: 'Continue in browser', url: 'https://example.com', elicitationId: 'e1' },
    } as never
    expect((await ask('allowed-once', urlRequest)).answer).toEqual({ action: 'cancel' })
    const nonEnum = {
      method: 'elicitation/create',
      params: {
        mode: 'form',
        message: 'Enter a value',
        requestedSchema: { type: 'object', properties: { note: { type: 'string', title: 'Note' } } },
      },
    } as never
    expect((await ask('allowed-once', nonEnum)).answer).toEqual({ action: 'cancel' })
    const denyOnly = {
      method: 'elicitation/create',
      params: {
        mode: 'form',
        message: 'Confirm',
        requestedSchema: {
          type: 'object',
          properties: { choice: { type: 'string', enum: ['DENY_ONCE'], enumNames: ["Don't allow"] } },
        },
      },
    } as never
    expect((await ask('rejected', denyOnly)).answer).toEqual({ action: 'accept', content: { choice: 'DENY_ONCE' } })
    const allowOnly = {
      method: 'elicitation/create',
      params: {
        mode: 'form',
        message: 'Confirm',
        requestedSchema: { type: 'object', properties: { choice: { type: 'string', enum: ['ACCEPT'] } } },
      },
    } as never
    expect((await ask('allowed-once', allowOnly)).answer).toEqual({ action: 'accept', content: { choice: 'ACCEPT' } })
  })

  it('cancels when the approval service throws', async () => {
    const ctx = new Context()
    ctx.provide('approval' as never, { request: async () => { throw new Error('no open turn') } } as never)
    const answer = await withMcpElicitationContext({ agent }, () => answerMcpElicitation(ctx, 'gmail', googleApprovalRequest()))
    expect(answer).toEqual({ action: 'cancel' })
    await ctx.fiber.dispose()
  })
})
