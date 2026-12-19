import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context, LoggerLevel } from '@mice-ai/cordis'
import MiceLlmApiExtensionRegistry from '../src/index.ts'

declare module '@mice-ai/mice-compat-llm-api-extensions/types' {
  interface MiceLlmApiExtensionMap {
    test_alpha: { readonly value: string }
    test_beta: readonly number[]
  }

  interface MiceLlmApiHeaderMap {
    'x-mice-test-alpha': string
    'x-mice-test-beta': 'beta'
    'x-mice-test-gamma': string
  }
}

const contexts: Context[] = []
const endpoint = { hostname: 'api.mice.ai', signal: new AbortController().signal }

afterEach(async () => {
  await Promise.all(contexts.splice(0).map(ctx => ctx.fiber.dispose()))
})

async function harness(): Promise<Context> {
  const ctx = new Context()
  contexts.push(ctx)
  await ctx.plugin(MiceLlmApiExtensionRegistry)
  return ctx
}

describe('MiceLlmApiExtensionRegistry', () => {
  it('prepares detached fields and accepts every provider exactly once', async () => {
    const ctx = await harness()
    const first = vi.fn()
    const second = vi.fn()
    const mutable = { value: 'original' }
    ctx.compatLlmApiExtensions.register('test_alpha', {
      prepare: () => ({
        value: mutable,
        accept: first,
      }),
    })
    ctx.compatLlmApiExtensions.register('test_beta', {
      prepare: async request => ({
        value: [request.body.messages === undefined ? 0 : 1],
        accept: async () => { second() },
      }),
    })

    const prepared = await ctx.compatLlmApiExtensions.prepare({ body: { messages: [] }, ...endpoint, sessionId: 's' })
    mutable.value = 'changed'
    expect(prepared.fields).toEqual({ test_alpha: { value: 'original' }, test_beta: [1] })
    expect(Object.isFrozen(prepared.fields)).toBe(true)
    expect(Object.isFrozen(prepared.fields.test_alpha)).toBe(true)

    await Promise.all([prepared.accept(), prepared.accept()])
    expect(first).toHaveBeenCalledTimes(1)
    expect(second).toHaveBeenCalledTimes(1)
  })

  it('preserves the prepared result as an acceptance method receiver', async () => {
    const ctx = await harness()
    const result = {
      value: { value: 'receiver' },
      accepted: 0,
      accept(): void {
        this.accepted += 1
      },
    }
    ctx.compatLlmApiExtensions.register('test_alpha', { prepare: () => result })

    const prepared = await ctx.compatLlmApiExtensions.prepare({ body: {}, ...endpoint })
    await prepared.accept()
    expect(result.accepted).toBe(1)
  })

  it('rejects duplicate fields and releases ownership with the registering fiber', async () => {
    const ctx = await harness()
    const owner = ctx.extend()
    const dispose = owner.compatLlmApiExtensions.register('test_alpha', {
      prepare: () => ({ value: { value: 'one' } }),
    })
    expect(() => ctx.compatLlmApiExtensions.register('test_alpha', {
      prepare: () => ({ value: { value: 'two' } }),
    })).toThrow(/already registered/)

    await dispose()
    ctx.compatLlmApiExtensions.register('test_alpha', {
      prepare: () => ({ value: { value: 'replacement' } }),
    })
    await expect(ctx.compatLlmApiExtensions.prepare({ body: {}, ...endpoint }))
      .resolves.toMatchObject({ fields: { test_alpha: { value: 'replacement' } } })
  })

  it('settles every acceptance callback before reporting one or several failures', async () => {
    const ctx = await harness()
    const later = vi.fn()
    ctx.compatLlmApiExtensions.register('test_alpha', {
      prepare: () => ({
        value: { value: 'x' },
        accept: () => { throw new Error('alpha failed') },
      }),
    })
    ctx.compatLlmApiExtensions.register('test_beta', {
      prepare: () => ({
        value: [2],
        accept: () => { later(); throw new Error('beta failed') },
      }),
    })
    const prepared = await ctx.compatLlmApiExtensions.prepare({ body: {}, ...endpoint })
    await expect(prepared.accept()).rejects.toMatchObject({
      errors: [expect.objectContaining({ message: 'alpha failed' }), expect.objectContaining({ message: 'beta failed' })],
    })
    expect(later).toHaveBeenCalledOnce()
  })

  it('reports a single acceptance failure verbatim and omits an undefined contribution', async () => {
    const ctx = await harness()
    const failure = new Error('single failure')
    ctx.compatLlmApiExtensions.register('test_alpha', {
      prepare: () => ({ value: { value: 'x' }, accept: () => { throw failure } }),
    })
    ctx.compatLlmApiExtensions.register('test_beta', { prepare: () => undefined })
    const prepared = await ctx.compatLlmApiExtensions.prepare({ body: {}, ...endpoint })
    expect(prepared.fields).toEqual({ test_alpha: { value: 'x' } })
    await expect(prepared.accept()).rejects.toBe(failure)
  })

  it('rejects invalid field names and omits a failing field, warning once', async () => {
    const ctx = await harness()
    const warnings: unknown[][] = []
    ctx.logger.exporter({ levels: { default: LoggerLevel.WARN }, export: (message) => { if (message.type === 'warn') warnings.push(message.args) } })
    expect(() => ctx.compatLlmApiExtensions.register('' as 'test_alpha', {
      prepare: () => ({ value: { value: 'x' } }),
    })).toThrow(/non-blank trimmed/)
    const failure = new Error('prepare failed')
    const accept = vi.fn()
    ctx.compatLlmApiExtensions.register('test_alpha', { prepare: () => { throw failure } })
    ctx.compatLlmApiExtensions.register('test_beta', { prepare: () => ({ value: [1], accept }) })
    for (let request = 0; request < 2; request++) {
      const prepared = await ctx.compatLlmApiExtensions.prepare({ body: {}, ...endpoint })
      expect(prepared.fields).toEqual({ test_beta: [1] })
      await prepared.accept()
    }
    expect(accept).toHaveBeenCalledTimes(2)
    expect(warnings).toEqual([[
      'compat-llm-api-extensions: omitting field "test_alpha" from this request because its preparation failed: %o',
      failure,
    ]])
  })

  it('stops waiting for a provider that ignores request cancellation', async () => {
    const ctx = await harness()
    const controller = new AbortController()
    const started = Promise.withResolvers<undefined>()
    ctx.compatLlmApiExtensions.register('test_alpha', {
      prepare: () => {
        started.resolve(undefined)
        return new Promise(() => {})
      },
    })

    const pending = ctx.compatLlmApiExtensions.prepare({
      body: {},
      ...endpoint, signal: controller.signal,
    })
    await started.promise
    controller.abort(new Error('cancelled during extension preparation'))
    await expect(pending).rejects.toBe(controller.signal.reason)
  }, 500)

  it('does not log a provider failure caused by request cancellation', async () => {
    const ctx = await harness()
    const warnings: unknown[][] = []
    ctx.logger.exporter({ levels: { default: LoggerLevel.WARN }, export: (message) => { if (message.type === 'warn') warnings.push(message.args) } })
    const controller = new AbortController()
    ctx.compatLlmApiExtensions.register('test_alpha', {
      prepare: (request) => {
        controller.abort(new Error('cancelled'))
        request.signal.throwIfAborted()
        return undefined
      },
    })
    await expect(ctx.compatLlmApiExtensions.prepare({ body: {}, ...endpoint, signal: controller.signal }))
      .rejects.toBe(controller.signal.reason)
    expect(warnings).toEqual([])
  })
})

describe('MiceLlmApiExtensionRegistry headers', () => {
  it('computes registered headers per request and releases ownership with the registering fiber', async () => {
    const ctx = await harness()
    const owner = ctx.extend()
    const dispose = owner.compatLlmApiExtensions.registerHeader('x-mice-test-alpha', { value: request => request.sessionId })
    ctx.compatLlmApiExtensions.registerHeader('x-mice-test-beta', {
      value: request => request.purpose === 'compaction' ? 'beta' : undefined,
    })
    expect(() => ctx.compatLlmApiExtensions.registerHeader('x-mice-test-alpha', { value: () => 'two' }))
      .toThrow(/already registered/)

    const headers = ctx.compatLlmApiExtensions.headers({ sessionId: 'session 1', purpose: 'compaction' })
    expect(headers).toEqual({ 'x-mice-test-alpha': 'session 1', 'x-mice-test-beta': 'beta' })
    expect(Object.isFrozen(headers)).toBe(true)
    expect(ctx.compatLlmApiExtensions.headers({})).toEqual({})

    await dispose()
    ctx.compatLlmApiExtensions.registerHeader('x-mice-test-alpha', { value: () => 'replacement' })
    expect(ctx.compatLlmApiExtensions.headers({ sessionId: 'session 1' })).toEqual({ 'x-mice-test-alpha': 'replacement' })
  })

  it.each([
    'x-compat-session-type', 'x-compat-auth-token', 'x-mice-', 'X-Mice-Harness-Test',
    'x-mice-test-', 'x-mice-test--alpha', 'x-mice-test_alpha',
  ])('rejects the malformed header name %j', async (name) => {
    const ctx = await harness()
    expect(() => ctx.compatLlmApiExtensions.registerHeader(name as 'x-mice-test-alpha', { value: () => 'x' }))
      .toThrow(/must be a lowercase x-mice- name/)
  })

  it.each([
    'x-mice-user-id', 'x-mice-session-id', 'x-mice-compact',
  ])('reserves the built-in header %s at registration', async (name) => {
    const ctx = await harness()
    expect(() => ctx.compatLlmApiExtensions.registerHeader(name as 'x-mice-test-alpha', { value: () => 'x' }))
      .toThrow(/reserved by the adapter/)
  })

  it('omits a failing header or a value HTTP cannot carry verbatim, warning once per header', async () => {
    const ctx = await harness()
    const warnings: unknown[][] = []
    ctx.logger.exporter({ levels: { default: LoggerLevel.WARN }, export: (message) => { if (message.type === 'warn') warnings.push(message.args) } })
    const failure = new Error('header failed')
    ctx.compatLlmApiExtensions.registerHeader('x-mice-test-alpha', { value: () => { throw failure } })
    ctx.compatLlmApiExtensions.registerHeader('x-mice-test-beta', { value: () => 'beta' })
    ctx.compatLlmApiExtensions.registerHeader('x-mice-test-gamma', { value: request => request.sessionId })
    for (const sessionId of ['', ' leading', 'trailing\t', 'a\r\nb', 'nul\u0000', '父', 'é']) {
      expect(ctx.compatLlmApiExtensions.headers({ sessionId })).toEqual({ 'x-mice-test-beta': 'beta' })
    }
    expect(ctx.compatLlmApiExtensions.headers({ sessionId: 'inner space\tand tab' }))
      .toEqual({ 'x-mice-test-beta': 'beta', 'x-mice-test-gamma': 'inner space\tand tab' })
    expect(warnings).toEqual([
      ['compat-llm-api-extensions: omitting header "x-mice-test-alpha" from this request because its provider failed: %o', failure],
      ['compat-llm-api-extensions: omitting header "x-mice-test-gamma" from this request because its value cannot be sent verbatim as an HTTP field value'],
    ])
  })
})
