import { describe, expect, it } from 'vitest'
import {
  buildSearchUrl,
  normalizeSearchQuery,
  parseRenderedSearchPage,
  type PlaywrightSearchProvider,
} from '../src/provider.ts'
import * as plugin from '../src/index.ts'

describe('Playwright browser search helpers', () => {
  it('builds configured engine URLs', () => {
    expect(buildSearchUrl('startpage', 'liverpool score')).toBe('https://www.startpage.com/sp/search?query=liverpool%20score&language=english')
    expect(buildSearchUrl('yahoo', 'liverpool score')).toBe('https://search.yahoo.com/search?p=liverpool%20score')
    expect(buildSearchUrl('brave', 'liverpool score')).toBe('https://search.brave.com/search?q=liverpool%20score&source=web')
    expect(buildSearchUrl('google', 'liverpool score')).toContain('google.com/search?q=liverpool%20score')
    expect(buildSearchUrl('bing', 'liverpool score')).toContain('bing.com/search?q=liverpool%20score')
    expect(normalizeSearchQuery('  "Liverpool   score?"  ')).toBe('Liverpool score?')
    expect(normalizeSearchQuery('  ')).toBe('')
    expect(normalizeSearchQuery('x'.repeat(300)).length).toBe(256)
  })

  it('extracts rendered content, deduplicates links, and drops engine noise', () => {
    const result = parseRenderedSearchPage({
      url: 'https://search.brave.com/search?q=test',
      title: 'test - Brave Search',
      text: 'Liverpool\nYesterday\n4\n-\n2\nLiverpool\nBournemouth\nDigest\nESPN match report',
      links: [
        { url: 'https://www.brave.com/help', title: 'Brave help', snippet: 'ignore' },
        { url: 'https://search.yahoo.com/search?p=test', title: 'Yahoo internal', snippet: 'ignore' },
        { url: 'https://www.startpage.com/sp/search?query=test', title: 'Startpage internal', snippet: 'ignore' },
        { url: 'https://example.org/ext', title: 'Browser Extension', snippet: 'ignore' },
        { url: 'https://example.com/report', title: 'Match report', snippet: 'Liverpool beat Bournemouth 4-2' },
        { url: 'https://example.com/report', title: 'Duplicate', snippet: 'duplicate' },
        { url: 'https://video.example.com/highlight', title: 'Highlights', snippet: 'old clip' },
        { url: 'https://video.example.com/second', title: 'Second clip', snippet: 'older clip' },
        { url: 'https://news.example.com/story', title: 'News story', snippet: 'match report' },
        { url: 'javascript:void(0)', title: 'Script link' },
      ],
    }, 4)
    expect(result.blocked).toBe(false)
    expect(result.result.content).toContain('Liverpool\nYesterday\n4\n-\n2')
    expect(result.result.sources.map(source => source.url)).toEqual([
      'https://example.com/report',
      'https://video.example.com/highlight',
      'https://news.example.com/story',
      'https://video.example.com/second',
    ])
    expect(result.result.sources[0]).toMatchObject({ url: 'https://example.com/report', title: 'Match report', summary: 'Liverpool beat Bournemouth 4-2' })
  })

  it('drops Brave navigation noise from rendered result context', () => {
    const result = parseRenderedSearchPage({
      url: 'https://search.brave.com/search?q=liverpool',
      title: 'liverpool - Brave Search',
      text: 'Ask\nGoggles\nLiverpool\nHull City\nLiverpool\nDigest\n12/19/26 2-1',
      links: [{ url: 'https://example.com/fixture', title: 'Liverpool fixtures', snippet: 'Hull City next' }],
    }, 5)
    expect(result.result.content).toContain('Liverpool\nHull City')
    expect(result.result.content).not.toContain('Goggles')
    expect(result.result.content).not.toContain('Ask\n')
  })

  it('flags bot checks and falls back to the search page URL when no links exist', () => {
    const blocked = parseRenderedSearchPage({ url: 'https://www.google.com/sorry/index?continue=x', title: 'Sorry', text: 'unusual traffic', links: [] })
    expect(blocked.blocked).toBe(true)
    const challenge = parseRenderedSearchPage({ url: 'https://www.startpage.com/sp/search?query=x', title: 'Just a moment...', text: 'Checking your browser before accessing', links: [] })
    expect(challenge.blocked).toBe(true)
    const noLinks = parseRenderedSearchPage({ url: 'https://search.brave.com/search?q=test', title: 'Test', text: 'Digest answer 4-2', links: [] })
    expect(noLinks.result.content).toContain('Digest answer 4-2')
    expect(noLinks.result.sources[0]?.url).toBe('https://search.brave.com/search?q=test')
    expect(noLinks.result.sources[0]?.title).toBe('Test')
  })

  it('serializes concurrent searches over the shared browser', async () => {
    let active = 0
    let maxActive = 0
    let contexts = 0
    const page = {
      goto: async () => {
        active += 1
        maxActive = Math.max(maxActive, active)
        await new Promise(resolve => setTimeout(resolve, 5))
        active -= 1
      },
      waitForTimeout: async () => {},
      evaluate: async () => ({ url: 'https://example.test/search', title: 'Results', text: 'Result snippet', links: [{ url: 'https://example.com/a', title: 'Example result', snippet: 'Useful snippet' }] }),
      close: async () => {},
    }
    const browser = {
      isConnected: () => true,
      newContext: async () => { contexts += 1; return { newPage: async () => page, close: async () => {} } },
      close: async () => {},
    }
    const provider = new plugin.PlaywrightSearchProvider(
      { engine: 'startpage', timeoutMs: 1000, settleMs: 0, executablePath: process.execPath },
      async () => ({ chromium: { launch: async () => browser } }) as never,
    )
    const [first, second] = await Promise.all([
      provider.search({ query: 'first', maxResults: 2 }),
      provider.search({ query: 'second', maxResults: 2 }),
    ])
    expect(maxActive).toBe(1)
    expect(contexts).toBe(2)
    expect(first.sources[0]?.url).toBe('https://example.com/a')
    expect(second.sources[0]?.url).toBe('https://example.com/a')
  })

  it('reports fallback when the primary engine is challenged', async () => {
    let calls = 0
    const page = {
      goto: async () => {},
      waitForTimeout: async () => {},
      evaluate: async () => {
        calls += 1
        if (calls === 1) return { url: 'https://www.startpage.com/sp/search?query=x', title: 'Just a moment...', text: 'Checking your browser', links: [] }
        return { url: 'https://search.yahoo.com/search?p=x', title: 'Yahoo Results', text: 'Useful result', links: [{ url: 'https://example.com/a', title: 'Example result', snippet: 'Useful snippet' }] }
      },
      close: async () => {},
    }
    const browser = {
      isConnected: () => true,
      newContext: async () => ({ newPage: async () => page, close: async () => {} }),
      close: async () => {},
    }
    const provider = new plugin.PlaywrightSearchProvider(
      { engine: 'startpage', timeoutMs: 1000, settleMs: 0, executablePath: process.execPath },
      async () => ({ chromium: { launch: async () => browser } }) as never,
    )
    const result = await provider.search({ query: ' test ', maxResults: 2 })
    expect(result.content).toContain('Search engine startpage was unavailable; rendered results came from google')
    expect(result.sources[0]?.url).toBe('https://example.com/a')
  })

  it('falls back to system browsers and reports missing Chromium guidance', async () => {
    const launches: string[] = []
    const page = {
      goto: async () => {},
      waitForTimeout: async () => {},
      evaluate: async () => ({
        url: 'https://search.yahoo.com/search?p=x',
        title: 'Yahoo Results',
        text: 'Useful result',
        links: [{ url: 'https://example.com/a', title: 'Example result', snippet: 'Useful snippet' }],
      }),
      close: async () => {},
    }
    const browser = {
      isConnected: () => true,
      newContext: async () => ({ newPage: async () => page, close: async () => {} }),
      close: async () => {},
    }
    const provider = new plugin.PlaywrightSearchProvider(
      { engine: 'yahoo', timeoutMs: 1000, settleMs: 0 },
      async () => ({
        chromium: {
          executablePath: () => '/missing/bundled',
          launch: async (options: { executablePath: string }) => {
            launches.push(options.executablePath)
            return browser
          },
        },
      }) as never,
      () => ({ kind: 'found', path: '/system/chrome', source: 'system' }),
    )
    const result = await provider.search({ query: 'x', maxResults: 2 })
    expect(launches).toEqual(['/system/chrome'])
    expect(result.sources[0]?.url).toBe('https://example.com/a')

    const missing = new plugin.PlaywrightSearchProvider(
      { engine: 'yahoo', timeoutMs: 1000, settleMs: 0 },
      async () => ({
        chromium: {
          executablePath: () => '/missing/bundled',
          launch: async () => { throw new Error('should not launch') },
        },
      }) as never,
      () => ({ kind: 'missing' }),
    )
    await expect(missing.search({ query: 'x' })).rejects.toMatchObject({
      code: 'WEB_PROVIDER_ERROR',
      message: expect.stringContaining('/browser install'),
    })
  })

  it('skips a headless-blocked primary engine on later searches', async () => {
    const visited: string[] = []
    let currentUrl = ''
    const page = {
      goto: async (url: string) => { currentUrl = url; visited.push(url) },
      waitForTimeout: async () => {},
      evaluate: async () => currentUrl.includes('google.com')
        ? { url: 'https://www.google.com/sorry/index?continue=x', title: 'Sorry', text: 'Our systems have detected unusual traffic', links: [] }
        : { url: 'https://search.brave.com/search?q=x', title: 'Brave', text: 'Useful result', links: [{ url: 'https://example.com/a', title: 'Example result', snippet: 'Useful snippet' }] },
      close: async () => {},
    }
    const browser = {
      isConnected: () => true,
      newContext: async () => ({ newPage: async () => page, close: async () => {} }),
      close: async () => {},
    }
    const provider: PlaywrightSearchProvider = new plugin.PlaywrightSearchProvider(
      { engine: 'google', timeoutMs: 1000, settleMs: 0, executablePath: process.execPath },
      async () => ({ chromium: { launch: async () => browser } }) as never,
    )
    const first = await provider.search({ query: 'first', maxResults: 2 })
    expect(first.content).toContain('Search engine google was unavailable; rendered results came from brave')
    expect(visited[0]).toContain('google.com/search')
    expect(visited[1]).toContain('search.brave.com')

    const before = visited.length
    const second = await provider.search({ query: 'second', maxResults: 2 })
    expect(visited.slice(before)).toHaveLength(1)
    expect(visited[before]).toContain('search.brave.com')
    expect(second.sources[0]?.url).toBe('https://example.com/a')
  })

  it('validates config and provider options', async () => {
    expect(plugin.name).toBe('web-search-playwright')
    expect(plugin.inject).toEqual(['web'])
    expect(plugin.SEARCH_ENGINES).toEqual(['startpage', 'yahoo', 'google', 'brave', 'bing'])
    expect(plugin.Config({}).engine).toBe('google')
    expect(plugin.PLAYWRIGHT_SEARCH_PROVIDER_ID).toBe('playwright')
    expect(() => new plugin.PlaywrightSearchProvider({ engine: 'brave', timeoutMs: 0, settleMs: 0 })).toThrow(/timeoutMs/)
    expect(() => new plugin.PlaywrightSearchProvider({ engine: 'yahoo', timeoutMs: 1000, settleMs: -1 })).toThrow(/settleMs/)
    const emptyQuery = new plugin.PlaywrightSearchProvider({ engine: 'yahoo', timeoutMs: 1000, settleMs: 0 }, async () => { throw new Error('unused') })
    await expect(emptyQuery.search({ query: ' ' })).rejects.toMatchObject({ code: 'WEB_PROVIDER_ERROR' })
    const aborted = new AbortController()
    aborted.abort()
    const provider: PlaywrightSearchProvider = new plugin.PlaywrightSearchProvider({ engine: 'yahoo', timeoutMs: 1000, settleMs: 0 }, async () => { throw new Error('unused') })
    await expect(provider.search({ query: 'x' }, aborted.signal)).rejects.toMatchObject({ code: 'WEB_ABORTED' })
    await provider.close()
    const missing = new plugin.PlaywrightSearchProvider({ engine: 'yahoo', timeoutMs: 1000, settleMs: 0, executablePath: '/missing/chrome' }, async () => ({ chromium: { launch: async () => { throw new Error('should not launch') } } }) as never)
    await expect(missing.search({ query: 'x' })).rejects.toMatchObject({ code: 'WEB_PROVIDER_ERROR', message: expect.stringContaining('does not exist') })
  })
})
