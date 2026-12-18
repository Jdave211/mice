import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Context } from '@deepseek-ai/cordis'
import WebRuntime, { WebError } from '@deepseek-ai/dsh-web'
import * as plugin from '@deepseek-ai/dsh-web-search-searxng'
import {
  SEARXNG_DEFAULT_BASE_URL,
  SEARXNG_DEFAULT_TIMEOUT_MS,
  SEARXNG_PROVIDER_ID,
  SearxngSearchProvider,
  mapSearxngResponse,
  parseSearxngBaseURL,
} from '@deepseek-ai/dsh-web-search-searxng'

let server: Server
let base: string
let handler: (url: URL, res: import('node:http').ServerResponse) => void

beforeEach(async () => {
  handler = (_url, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ results: [] }))
  }
  server = createServer((req, res) => {
    handler(new URL(req.url ?? '/', base), res)
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterEach(async () => {
  await new Promise<void>(resolve => server.close(() => { resolve() }))
})

async function rejectedWebError(operation: Promise<unknown>): Promise<WebError> {
  try {
    await operation
  } catch (error: unknown) {
    if (error instanceof WebError) return error
    throw error
  }
  throw new Error('expected search to reject')
}

describe('SearXNG search provider', () => {
  it('validates base URLs and timeout configuration', () => {
    expect(parseSearxngBaseURL('http://127.0.0.1:8080').hostname).toBe('127.0.0.1')
    expect(() => parseSearxngBaseURL('not a url')).toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_MISCONFIGURED' }))
    expect(() => parseSearxngBaseURL('ftp://example.com')).toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_MISCONFIGURED' }))
    expect(() => new SearxngSearchProvider({ baseURL: 'http://127.0.0.1:8080', timeoutMs: 0 })).toThrow(/timeoutMs/)
    expect(() => new SearxngSearchProvider({ baseURL: 'http://127.0.0.1:8080', timeoutMs: 1.5 })).toThrow(/timeoutMs/)
  })

  it('maps results, dedupes URLs, and keeps answers and valid dates', () => {
    const mapped = mapSearxngResponse({
      results: [
        { url: 'https://a.example/1', title: ' A ', content: ' first ', publishedDate: '2026-01-02T03:04:05Z' },
        { url: 'https://a.example/1', title: 'duplicate' },
        { url: '   ' },
        'ignored',
        { url: 'https://b.example/2', title: '', content: '', publishedDate: 'not-a-date' },
      ],
      answers: ['answer one', '', 'answer two'],
    })
    expect(mapped).toEqual({
      content: 'answer one\nanswer two',
      sources: [
        { url: 'https://a.example/1', title: 'A', snippet: 'first', publishedAt: '2026-01-02T03:04:05Z' },
        { url: 'https://b.example/2' },
      ],
      truncated: false,
    })
    expect(mapSearxngResponse({ results: [] })).toEqual({ sources: [], truncated: false })
    expect(() => mapSearxngResponse(null)).toThrow(/non-object/)
    expect(() => mapSearxngResponse([])).toThrow(/non-object/)
    expect(() => mapSearxngResponse({ results: 'nope' })).toThrow(/array/)
    expect(mapSearxngResponse({ results: [null, 3] })).toEqual({ sources: [], truncated: false })
  })

  it('queries the JSON endpoint with query filters and maps its response', async () => {
    let seen: URL | undefined
    handler = (url, res) => {
      seen = url
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({
        results: [{ url: 'https://example.com/x', title: 'Example', content: 'Snippet' }],
        answers: [],
      }))
    }
    const provider = new SearxngSearchProvider({
      baseURL: `${base}/prefix/`, timeoutMs: 2000, language: 'en', safesearch: 1,
    })
    expect(provider.id).toBe(SEARXNG_PROVIDER_ID)
    expect(provider.available()).toBe(true)
    const result = await provider.search({ query: '  ottawa weather  ' })
    expect(seen?.pathname).toBe('/prefix/search')
    expect(seen?.searchParams.get('q')).toBe('ottawa weather')
    expect(seen?.searchParams.get('format')).toBe('json')
    expect(seen?.searchParams.get('language')).toBe('en')
    expect(seen?.searchParams.get('safesearch')).toBe('1')
    expect(result.sources).toEqual([{ url: 'https://example.com/x', title: 'Example', snippet: 'Snippet' }])
  })

  it('reports HTTP, transport, JSON, timeout, and abort failures as WebError', async () => {
    handler = (_url, res) => { res.writeHead(503); res.end('down') }
    const provider = new SearxngSearchProvider({ baseURL: base, timeoutMs: 2000 })
    expect((await rejectedWebError(provider.search({ query: 'x' }))).code).toBe('WEB_PROVIDER_ERROR')

    handler = (_url, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end('not json') }
    expect((await rejectedWebError(provider.search({ query: 'x' }))).message).toMatch(/invalid JSON/)

    await expect(provider.search({ query: '   ' })).rejects.toMatchObject({ code: 'WEB_PROVIDER_ERROR' })

    const aborted = new AbortController()
    aborted.abort()
    expect((await rejectedWebError(provider.search({ query: 'x' }, aborted.signal))).code).toBe('WEB_ABORTED')

    const slow = new SearxngSearchProvider({ baseURL: base, timeoutMs: 30 })
    handler = (_url, res) => { setTimeout(() => { res.writeHead(200); res.end('{}') }, 200) }
    expect((await rejectedWebError(slow.search({ query: 'x' }))).message).toMatch(/timed out/)

    const unreachable = new SearxngSearchProvider({ baseURL: 'http://127.0.0.1:1', timeoutMs: 500 })
    expect((await rejectedWebError(unreachable.search({ query: 'x' }))).code).toBe('WEB_PROVIDER_ERROR')

    const cancel = new AbortController()
    handler = (_url, res) => {
      cancel.abort()
      setTimeout(() => { res.writeHead(200); res.end('{}') }, 100)
    }
    expect((await rejectedWebError(provider.search({ query: 'x' }, cancel.signal))).code).toBe('WEB_ABORTED')
  })

  it('registers through ctx.web with defaults and env fallback', async () => {
    const ctx = new Context()
    await ctx.plugin(WebRuntime, {})
    await ctx.plugin(plugin, {})
    const listed = ctx.web.listProviders()
    expect(listed.search.map(entry => entry.id)).toEqual(['searxng'])
    expect(listed.search[0]?.title).toBe('SearXNG')

    const previous = process.env.DSH_SEARXNG_URL
    process.env.DSH_SEARXNG_URL = base
    let ctx2: Context | undefined
    try {
      ctx2 = new Context()
      await ctx2.plugin(WebRuntime, {})
      await ctx2.plugin(plugin, { timeoutMs: 2000, language: 'en', safesearch: 0 })
      const result = await ctx2.web.search({ query: 'hello' })
      expect(result.sources).toEqual([])
    } finally {
      if (previous === undefined) delete process.env.DSH_SEARXNG_URL
      else process.env.DSH_SEARXNG_URL = previous
      await ctx.fiber.dispose()
      await ctx2?.fiber.dispose()
    }
  })

  it('rejects invalid config at load', async () => {
    const ctx = new Context()
    await ctx.plugin(WebRuntime, {})
    await expect(ctx.plugin(plugin, { baseURL: 'ftp://bad' })).rejects.toThrow()
    await expect(ctx.plugin(plugin, { baseURL: base, timeoutMs: -1 })).rejects.toThrow()
    expect(SEARXNG_DEFAULT_BASE_URL).toBe('http://127.0.0.1:8080')
    expect(SEARXNG_DEFAULT_TIMEOUT_MS).toBe(15000)
    await ctx.fiber.dispose()
  })
})
