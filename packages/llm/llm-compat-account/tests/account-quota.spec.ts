/** Account-route quota classification stays separate from API-key and third-party quota. */
import { Context } from '@mice-ai/cordis'
import { BlockAssembler, LlmRuntime } from '@mice-ai/mice-llm'
import { accountStub } from '../../../account/compat-account/tests/account-stub.ts'
import * as ApiKey from '@mice-ai/mice-llm-compat-api-key'
import { afterEach, expect, it, vi } from 'vitest'
import * as Account from '../src/index.ts'
import MiceAuth from '@mice-ai/mice-compat-auth'

const contexts: Context[] = []
afterEach(async () => {
  for (const ctx of contexts.splice(0)) await ctx.fiber.dispose()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

/** Fail the model listing request fast, so either route serves its bundled catalog and each call gets a fresh Messages response. */
function messagesOnly(response: () => Response) {
  return (input: string | URL | Request): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : input)
    return Promise.resolve(url.pathname === '/models' ? new Response(null, { status: 404 }) : response())
  }
}

/** Drive one streamed request through the runtime and return its terminal failure. */
async function finishOf(ctx: Context, provider: string) {
  const assembler = new BlockAssembler()
  for await (const chunk of ctx.llm.stream({ provider, model: 'compat-flash', messages: [] })) assembler.push(chunk)
  return assembler.finish
}

/** Mount the shared runtime plus the one credential plugin that owns `provider`. */
async function routeFor(token: string | undefined, provider: 'compat-account' | 'compat-official'): Promise<Context> {
  const ctx = new Context()
  contexts.push(ctx)
  await ctx.plugin(LlmRuntime)
  ctx.provide('compatAccount', accountStub({ token: () => token }))
  await ctx.plugin(MiceAuth)
  await ctx.plugin(provider === 'compat-account' ? Account : ApiKey)
  return ctx
}

it.each([
  { provider: 'compat-account', apiKey: '', code: 'ACCOUNT_QUOTA' },
  { provider: 'compat-account', apiKey: 'fixture-api-key', code: 'ACCOUNT_QUOTA' },
  { provider: 'compat-official', apiKey: 'fixture-api-key', code: 'QUOTA' },
] as const)('reports a 402 balance rejection on $provider with apiKey "$apiKey" as $code', async ({ provider, apiKey, code }) => {
  vi.stubEnv('MICE_API_KEY', apiKey)
  const ctx = await routeFor('account-token', provider)
  vi.spyOn(globalThis, 'fetch').mockImplementation(messagesOnly(() => new Response(JSON.stringify({
    error: { code: 'insufficient_balance', message: 'Insufficient balance' },
  }), { status: 402 })))
  await expect(finishOf(ctx, provider)).resolves.toMatchObject({ kind: 'error', failure: { code } })
})

it('reports an in-band account balance stream error as ACCOUNT_QUOTA', async () => {
  vi.stubEnv('MICE_API_KEY', 'fixture-api-key')
  const ctx = await routeFor('account-token', 'compat-account')
  vi.spyOn(globalThis, 'fetch').mockImplementation(messagesOnly(() => new Response(
    'event: error\ndata: {"type":"error","error":{"type":"invalid_request_error","code":"insufficient_balance","message":"Insufficient balance"}}\n\n',
    { status: 200 },
  )))
  await expect(finishOf(ctx, 'compat-account')).resolves.toMatchObject({
    kind: 'error', failure: { code: 'ACCOUNT_QUOTA' },
  })
})

it('still expires the stored credential on an account-route 401', async () => {
  const ctx = new Context()
  contexts.push(ctx)
  await ctx.plugin(LlmRuntime)
  const rejectToken = vi.fn(async (_token: string): Promise<void> => {})
  ctx.provide('compatAccount', accountStub({ token: () => 'account-token', reject: rejectToken }))
  await ctx.plugin(MiceAuth)
  await ctx.plugin(Account)
  vi.spyOn(globalThis, 'fetch').mockImplementation(messagesOnly(() => new Response('Unauthorized', { status: 401 })))
  await expect(finishOf(ctx, 'compat-account')).resolves.toMatchObject({
    kind: 'error', failure: { code: 'ACCOUNT_TOKEN_INVALID' },
  })
  expect(rejectToken.mock.calls).toEqual([['account-token']])
})
