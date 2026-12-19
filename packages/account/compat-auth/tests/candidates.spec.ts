/** Which kinds a request can authenticate with, in which order, and where each one is sent. */
import { afterEach, describe, expect, it } from 'vitest'
import { MiceAuthError } from '@mice-ai/mice-compat-auth'
import { disposeMounted, mount, request, summary } from './harness.ts'

const OFFICIAL = 'https://api.mice.ai/v1/tools/search'
const ROUTE = 'https://route.compat.test/anthropic'
const ACCOUNT = 'https://account.compat.test/anthropic'

afterEach(disposeMounted)

describe('billing order', () => {
  it.each([
    ['api-key', undefined, ['api-key']],
    ['api-key', 'compat-account', ['api-key']],
    ['account', 'compat-official', ['account']],
    ['auto', 'compat-official', ['api-key']],
    ['auto', 'compat-account', ['account', 'api-key']],
    ['auto', 'moonshotai', ['api-key', 'account']],
    ['auto', undefined, ['api-key', 'account']],
    [undefined, undefined, ['api-key', 'account']],
  ] as const)('tries %j billing on route %j as %j while both Mice model routes are connected', async (billing, route, kinds) => {
    const ctx = await mount()
    ctx.effect(() => ctx.compatAuth.connect('api-key', 'compat-official', () => ({ baseURL: ROUTE })))
    ctx.effect(() => ctx.compatAuth.connect('account', 'compat-account', () => ({ baseURL: ACCOUNT })))
    const entries = ctx.compatAuth.candidates(request({ ...billing === undefined ? {} : { billing }, route }))
    expect(entries.map(entry => entry.kind)).toEqual(kinds)
  })

  it('tries the sign-in first in a conversation on the connected account route, then the API key', async () => {
    const ctx = await mount()
    ctx.effect(() => ctx.compatAuth.connect('account', 'compat-account', () => ({ baseURL: ACCOUNT })))
    expect(summary(ctx.compatAuth.candidates(request({ route: 'compat-account' })))).toEqual([
      'account https://account.compat.test/v1/tools/search', `api-key ${OFFICIAL}`,
    ])
  })

  it.each(['compat-account', 'compat-official'])('orders a conversation on route %j as on any other route while no plugin connected that route', async (route) => {
    const ctx = await mount()
    expect(summary(ctx.compatAuth.candidates(request({ route })))).toEqual([`api-key ${OFFICIAL}`, `account ${OFFICIAL}`])
  })

  it('never offers a kind the destination does not accept', async () => {
    const ctx = await mount()
    expect(summary(ctx.compatAuth.candidates(request({ accepts: ['api-key'], destination: { path: '/v1/tools/asr' } }))))
      .toEqual(['api-key https://api.mice.ai/v1/tools/asr'])
    expect(ctx.compatAuth.candidates(request({ accepts: ['api-key'], billing: 'account' }))).toEqual([])
  })

  it('names the kind a route bills by the id its plugin connected, for as long as that plugin stays mounted', async () => {
    const ctx = await mount()
    const kinds = () => ['gateway', 'compat-account', 'compat-official', undefined].map(route => ctx.compatAuth.routeKind(route))
    expect(kinds()).toEqual([undefined, undefined, undefined, undefined])
    ctx.effect(() => ctx.compatAuth.connect('api-key', 'gateway', () => ({ baseURL: ROUTE })))
    const account = await ctx.plugin({ name: 'account-route', inject: ['compatAuth'], apply: (scope: typeof ctx) => {
      scope.effect(() => scope.compatAuth.connect('account', 'compat-account', () => ({ baseURL: ACCOUNT })))
    } })
    expect(kinds()).toEqual(['api-key', 'account', undefined, undefined])
    await account.dispose()
    expect(kinds()).toEqual(['api-key', undefined, undefined, undefined])
  })
})

describe('connections', () => {
  it('sends each kind to the origin of the deployment its model route plugin connected', async () => {
    const ctx = await mount()
    ctx.effect(() => ctx.compatAuth.connect('api-key', 'compat-official', () => ({ baseURL: ROUTE })))
    ctx.effect(() => ctx.compatAuth.connect('account', 'compat-account', () => ({ baseURL: ACCOUNT })))
    expect(summary(ctx.compatAuth.candidates(request()))).toEqual([
      'api-key https://route.compat.test/v1/tools/search', 'account https://account.compat.test/v1/tools/search',
    ])
  })

  it('reads the connected settings for each request', async () => {
    const ctx = await mount()
    let baseURL = ROUTE
    ctx.effect(() => ctx.compatAuth.connect('api-key', 'compat-official', () => ({ baseURL })))
    baseURL = 'https://next.compat.test/anthropic'
    expect(summary(ctx.compatAuth.candidates(request({ billing: 'api-key' })))).toEqual(['api-key https://next.compat.test/v1/tools/search'])
  })

  it('removes a connection with the plugin that made it', async () => {
    const ctx = await mount()
    const plugin = await ctx.plugin({ name: 'route', inject: ['compatAuth'], apply: (scope: typeof ctx) => {
      scope.effect(() => scope.compatAuth.connect('api-key', 'compat-official', () => ({ baseURL: ROUTE })))
    } })
    expect(summary(ctx.compatAuth.candidates(request({ billing: 'api-key' })))).toEqual(['api-key https://route.compat.test/v1/tools/search'])
    await plugin.dispose()
    expect(summary(ctx.compatAuth.candidates(request({ billing: 'api-key' })))).toEqual([`api-key ${OFFICIAL}`])
  })

  it('refuses a second connection of one kind', async () => {
    const ctx = await mount()
    ctx.effect(() => ctx.compatAuth.connect('account', 'compat-account', () => ({ baseURL: ACCOUNT })))
    expect(() => ctx.compatAuth.connect('account', 'another-account-route', () => ({ baseURL: ROUTE })))
      .toThrow(expect.objectContaining({ constructor: MiceAuthError, code: 'DUPLICATE_CONNECTION' }))
  })

  it('prefers the connection a request carries over the connected one', async () => {
    const ctx = await mount()
    ctx.effect(() => ctx.compatAuth.connect('api-key', 'compat-official', () => ({ baseURL: ROUTE })))
    const own = { 'api-key': { baseURL: 'https://own.compat.test/api/v1/tools' } }
    expect(summary(ctx.compatAuth.candidates(request({ billing: 'api-key', connections: own })))).toEqual(['api-key https://own.compat.test/v1/tools/search'])
  })

  it('marks a kind unresolved when its connected settings do not resolve or name no URL', async () => {
    const ctx = await mount()
    const failure = new Error('settings do not resolve')
    ctx.effect(() => ctx.compatAuth.connect('api-key', 'compat-official', () => { throw failure }))
    ctx.effect(() => ctx.compatAuth.connect('account', 'compat-account', () => ({ baseURL: 'not a url' })))
    const [key, account] = ctx.compatAuth.candidates(request())
    expect(key).toEqual({ kind: 'api-key', unresolved: 'connection', error: failure })
    expect(account).toMatchObject({ kind: 'account', unresolved: 'connection' })
  })
})
