import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import WebRuntime from '@deepseek-ai/dsh-web'
import * as plugin from '@deepseek-ai/dsh-web-search-bing'
import {
  BING_DEFAULT_ENDPOINT,
  BING_PROVIDER_ID,
  BingSearchProvider,
  parseBingEndpoint,
  parseBingHtml,
} from '@deepseek-ai/dsh-web-search-bing'

const redirect = `https://www.bing.com/ck/a?!&&p=x&u=a1${Buffer.from('https://nodejs.org/en/download').toString('base64url')}&ntb=1`

describe('Bing HTML search provider', () => {
  it('parses result blocks, redirect URLs, entities, and snippets', () => {
    const html = `
      <ol id="b_results">
        <li class="b_algo" data-id><h2><a href="${redirect.replaceAll('&', '&amp;')}">Download <strong>Node.js</strong>&#174;</a></h2><div class="b_caption"><p class="b_lineclamp2">Free &amp; open-source runtime</p></div></li>
        <li class="b_algo"><h2><a href="https://example.com/direct">Direct &quot;Result&quot;</a></h2></li>
        <li class="b_algo"><h2><a href="https://nodejs.org/en/download">Duplicate</a></h2></li>
        <li class="b_algo"><h2><a href="https://www.bing.com/ck/a?u=bad">Bad</a></h2></li>
      </ol>
    `
    expect(parseBingHtml(html)).toEqual({
      sources: [
        { url: 'https://nodejs.org/en/download', title: 'Download Node.js®', snippet: 'Free & open-source runtime' },
        { url: 'https://example.com/direct', title: 'Direct "Result"' },
      ],
      truncated: false,
    })
    expect(parseBingHtml('<html>no results</html>')).toEqual({ sources: [], truncated: false })
  })

  it('queries the configured endpoint and returns mapped sources', async () => {
    let seen: URL | undefined
    const fetchImpl: typeof fetch = async (input, init) => {
      seen = new URL(String(input))
      expect(init?.method).toBe('GET')
      return new Response('<li class="b_algo"><h2><a href="https://example.com/x"> Example </a></h2><p>Snippet</p></li>', { status: 200 })
    }
    const provider = new BingSearchProvider({ endpoint: 'https://search.example/find', timeoutMs: 2000, market: 'en-US' }, fetchImpl)
    expect(provider.id).toBe(BING_PROVIDER_ID)
    expect(provider.available()).toBe(true)
    const result = await provider.search({ query: '  ottawa weather  ' })
    expect(seen?.origin).toBe('https://search.example')
    expect(seen?.pathname).toBe('/find')
    expect(seen?.searchParams.get('q')).toBe('ottawa weather')
    expect(seen?.searchParams.get('setmkt')).toBe('en-US')
    expect(result.sources).toEqual([{ url: 'https://example.com/x', title: 'Example', snippet: 'Snippet' }])
  })

  it('reports validation, HTTP, transport, timeout, and abort failures as WebError', async () => {
    expect(() => parseBingEndpoint('not url')).toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_MISCONFIGURED' }))
    expect(() => parseBingEndpoint('ftp://x')).toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_MISCONFIGURED' }))
    expect(() => new BingSearchProvider({ endpoint: BING_DEFAULT_ENDPOINT, timeoutMs: 0 })).toThrow(/timeoutMs/)
    expect(() => new BingSearchProvider({ endpoint: BING_DEFAULT_ENDPOINT, timeoutMs: 1.2 })).toThrow(/timeoutMs/)

    const provider = new BingSearchProvider({ endpoint: BING_DEFAULT_ENDPOINT, timeoutMs: 2000 }, async () => {
      throw new Error('network down')
    })
    await expect(provider.search({ query: 'x' })).rejects.toMatchObject({ code: 'WEB_PROVIDER_ERROR', message: expect.stringContaining('network down') })
    await expect(provider.search({ query: '  ' })).rejects.toMatchObject({ code: 'WEB_PROVIDER_ERROR' })

    const aborted = new AbortController()
    aborted.abort()
    await expect(provider.search({ query: 'x' }, aborted.signal)).rejects.toMatchObject({ code: 'WEB_ABORTED' })

    const httpError = new BingSearchProvider({ endpoint: BING_DEFAULT_ENDPOINT, timeoutMs: 2000 }, async () => new Response('down', { status: 503 }))
    await expect(httpError.search({ query: 'x' })).rejects.toMatchObject({ code: 'WEB_PROVIDER_ERROR', message: expect.stringContaining('HTTP 503') })

    const brokenBody = new ReadableStream<Uint8Array>({ start(controller) { controller.error(new Error('read failed')) } })
    const textError = new BingSearchProvider({ endpoint: BING_DEFAULT_ENDPOINT, timeoutMs: 2000 }, async () => new Response(brokenBody))
    await expect(textError.search({ query: 'x' })).rejects.toMatchObject({ code: 'WEB_PROVIDER_ERROR', message: expect.stringContaining('read failed') })
  })

  it('registers through ctx.web and rejects invalid config', async () => {
    const ctx = new Context()
    await ctx.plugin(WebRuntime, {})
    await ctx.plugin(plugin, {})
    const listed = ctx.web.listProviders()
    expect(listed.search.map(entry => entry.id)).toEqual(['bing'])
    expect(listed.search[0]?.title).toBe('Bing')
    expect(() => new BingSearchProvider({ endpoint: 'ftp://bad', timeoutMs: 2000 })).toThrow()
    await ctx.fiber.dispose()
    const bad = new Context()
    await bad.plugin(WebRuntime, {})
    await expect(bad.plugin(plugin, { endpoint: 'ftp://bad' })).rejects.toThrow()
    await expect(bad.plugin(plugin, { timeoutMs: -1 })).rejects.toThrow()
    await bad.fiber.dispose()
  })
})
