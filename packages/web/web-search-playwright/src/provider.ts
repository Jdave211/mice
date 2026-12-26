/**
 * Headless Playwright browser-backed web search provider. Renders a real
 * search results page (Startpage by default, Yahoo/Google/Bing/Brave configurable) so result
 * widgets, digests, and snippets from JavaScript-heavy pages are visible to
 * the model instead of a raw static HTML scrape.
 * @module @mice-ai/mice-web-search-playwright/provider
 */

import { createRequire } from 'node:module'
import type { Browser, Page } from 'playwright-core'
import { errorMessage } from '@mice-ai/mice-error'
import {
  playwrightChromiumInstallHint,
  resolveBrowserExecutable,
} from '@mice-ai/mice-native-command'
import { WebError } from '@mice-ai/mice-web'
import type { WebSearchProvider, WebSearchRequest, WebSearchResult, WebSearchSource } from '@mice-ai/mice-web'
import type { LocalizedText } from '@mice-ai/mice-package-manifest'

/** Stable provider id registered in `ctx.web`. */
export const PLAYWRIGHT_SEARCH_PROVIDER_ID = 'playwright'

const playwrightVersion = (createRequire(import.meta.url)('playwright-core/package.json') as { version: string }).version

/** Default browser user agent for rendered search pages. */
export const PLAYWRIGHT_SEARCH_USER_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0.0.0 Safari/537.36'

/** Supported search engines. Google is supported but may present a bot check to headless browsers. */
export const SEARCH_ENGINES = ['startpage', 'yahoo', 'google', 'brave', 'bing'] as const

/** Engine selected by the browser search provider. */
export type SearchEngine = (typeof SEARCH_ENGINES)[number]

/** Resolved browser search options. */
export interface PlaywrightSearchOptions {
  /** Primary search engine; defaults to `google`. */
  readonly engine: SearchEngine
  /** Per-search timeout in milliseconds. */
  readonly timeoutMs: number
  /** Extra render settle wait after DOM content loaded, in milliseconds. */
  readonly settleMs: number
  /** Optional explicit Chromium/Chrome executable path. */
  readonly executablePath?: string | undefined
}

/** Raw page facts extracted from one rendered search results page. */
export interface RenderedSearchPage {
  /** Final page URL. */
  readonly url: string
  /** Page title. */
  readonly title: string
  /** Visible page lines joined by newlines. */
  readonly text: string
  /** External links found on the page. */
  readonly links: readonly { readonly url: string; readonly title: string; readonly snippet?: string }[]
}

/**
 * Build the engine search URL for one query.
 * @param engine - selected search engine.
 * @param query - user search query.
 * @returns URL to navigate in headless Chromium.
 */
export function buildSearchUrl(engine: SearchEngine, query: string): string {
  const encoded = encodeURIComponent(query.trim())
  if (engine === 'google') return `https://www.google.com/search?q=${encoded}&num=10&hl=en`
  if (engine === 'bing') return `https://www.bing.com/search?q=${encoded}&setlang=en`
  if (engine === 'brave') return `https://search.brave.com/search?q=${encoded}&source=web`
  if (engine === 'yahoo') return `https://search.yahoo.com/search?p=${encoded}`
  return `https://www.startpage.com/sp/search?query=${encoded}&language=english`
}

/**
 * Normalize one search query before rendering: remove control characters,
 * collapse whitespace, trim surrounding quotes, and bound length.
 * @param query - raw search query.
 * @returns normalized query text (possibly empty when input was blank).
 */
export function normalizeSearchQuery(query: string): string {
  return query
    .replace(/[\u0000-\u001F\u007F\u200B-\u200D\uFEFF]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
    .replace(/^["']|["']$/gu, '')
    .trim()
    .slice(0, 256)
}

function cleanLines(text: string): string[] {
  return text.split(/\r?\n/u).map(line => line.replace(/\s+/gu, ' ').trim()).filter(line => line !== '')
}

/**
 * Parse one rendered search page into model-visible content and citeable sources.
 * Bot checks / captcha pages return `blocked: true` so the provider can fall
 * back to another engine.
 * @param page - raw rendered page facts.
 * @param maxSources - maximum sources to return.
 * @returns normalized result or a blocked marker.
 */
const NOISE_HOSTS = [
  'brave.com',
  'hackerone.com',
  'status.brave.app',
  'yahoo.com',
  'yahoo.net',
  'bing.com',
  'google.com',
  'googleadservices.com',
  'startpage.com',
]

function isNoiseHost(hostname: string): boolean {
  return NOISE_HOSTS.some(host => hostname === host || hostname.endsWith(`.${host}`))
}

const NAV_TITLE_PATTERN = [
  'browser extension',
  'startpage search',
  'mobile browser',
  'go ad-free',
  'log ?in',
  'sign ?in',
  'settings',
  'search',
  'products?',
  'resources',
  'about us',
  'privacy(?: policy| dashboard)?',
  'terms(?: of service)?',
  'press',
  'support',
  'feedback',
  'imprint',
  'blog',
  'all',
  'images',
  'videos',
  'news',
  'local',
  'anytime',
  'shopping',
  'maps',
  'related searches',
  'web results',
  'more videos',
  'more games',
  'view all',
  'next',
  'previous',
  'visit in anonymous view',
].join('|')

const LINE_NOISE_PATTERN = [
  'skip to (?:main )?content',
  'accessibility feedback',
  'rewards',
  'sign ?in',
  'log ?in',
  'go ad-free',
  'search',
  'settings',
  'products?',
  'resources',
  'about us',
  'privacy(?: policy.*)?',
  'terms of service',
  'press',
  'support',
  'imprint',
  'blog',
  'feedback',
  'all',
  'images',
  'videos',
  'news',
  'local',
  'anytime',
  'shopping',
  'maps',
  'more',
  'related searches',
  'web results',
  'visit in anonymous view',
  'more videos',
  'more games',
  'view all',
  'next',
  'previous',
  'startpage search',
  'mobile browser',
  'browser extension',
  'private search',
  'all regions',
  'safe search:.*',
  'any time',
  'did you mean:?',
  'turn off all sponsored results.*',
  'ask',
  'goggles',
  'digest',
].join('|')

/**
 * Parse one rendered search-results page into deduplicated sources and readable text.
 * @param page - rendered title, URL, visible text, and links.
 * @param maxSources - maximum source entries to retain; defaults 5.
 * @returns whether the page was challenged and the normalized search result.
 */
export function parseRenderedSearchPage(page: RenderedSearchPage, maxSources = 5): { blocked: boolean; result: WebSearchResult } {
  const lines = cleanLines(page.text)
  const head = lines.slice(0, 120).join('\n')
  const blocked = /unusual traffic|captcha|verify you are|confirm you are (?:a )?human|not a robot|robot check|just a moment|checking your browser|security check|press (?:and|&) hold|human verification|enable javascript to continue/i.test(`${page.title}\n${head}`)
    || /\/sorry\/|\/captcha\b|\/challenge\b/iu.test(page.url)
  if (blocked) return { blocked: true, result: { sources: [], truncated: false } }
  const navTitle = new RegExp(`^(?:${NAV_TITLE_PATTERN})$`, 'iu')
  const lineNoise = new RegExp(`^(?:${LINE_NOISE_PATTERN})$`, 'iu')
  const isNoiseContentLine = (line: string): boolean => {
    if (lineNoise.test(line)) return true
    if (/^https?:\/\//iu.test(line) || /^www\./iu.test(line)) return true
    if (/^[›»·•|/]+$/u.test(line)) return true
    return /^[a-z][a-z_-]{0,17}$/u.test(line)
  }
  const diverse: WebSearchSource[] = []
  const duplicates: WebSearchSource[] = []
  const seen = new Set<string>()
  const seenHosts = new Set<string>()
  for (const link of page.links) {
    let host = ''
    try {
      const parsed = new URL(link.url)
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue
      host = parsed.hostname
    } catch (_invalidLink) {
      continue
    }
    if (isNoiseHost(host) || seen.has(link.url)) continue
    seen.add(link.url)
    const title = cleanLines(link.title)[0]?.slice(0, 180)
    if (title === undefined || title === '' || navTitle.test(title)) continue
    const snippetLines = link.snippet === undefined ? [] : cleanLines(link.snippet)
    const normalizedTitle = title.toLowerCase()
    const normalizedSnippet = cleanLines(snippetLines.join(' ')).join(' ').slice(0, 420)
    const snippet = normalizedSnippet === '' || normalizedSnippet.toLowerCase() === normalizedTitle ? undefined : normalizedSnippet
    const source: WebSearchSource = {
      url: link.url,
      title,
      ...(snippet === undefined ? {} : { summary: snippet }),
    }
    if (seenHosts.has(host)) {
      if (duplicates.length < maxSources) duplicates.push(source)
    } else {
      seenHosts.add(host)
      if (diverse.length < maxSources) diverse.push(source)
    }
    if (diverse.length >= maxSources) break
  }
  const sources: WebSearchSource[] = [...diverse, ...duplicates].slice(0, maxSources)
  const titleSet = new Set(sources.map(source => (source.title ?? '').trim()))
  let stopIndex = lines.length
  for (let index = 0; index < lines.length; index += 1) {
    if (titleSet.has(lines[index] ?? '')) {
      stopIndex = index
      break
    }
  }
  const contextLines: string[] = []
  let contextChars = 0
  for (const line of lines.slice(0, stopIndex)) {
    if (isNoiseContentLine(line)) continue
    if (contextChars + line.length + 1 > 700) break
    contextLines.push(line)
    contextChars += line.length + 1
  }
  const digestLines = sources.map((source) => {
    const summary = source.summary === undefined || source.summary === '' ? '' : `: ${source.summary}`
    return `${source.title ?? source.url}${summary}`
  })
  const contentParts: string[] = []
  if (contextLines.length > 0) contentParts.push(contextLines.join('\n'))
  if (digestLines.length > 0) contentParts.push(`Search result excerpts:\n${digestLines.join('\n')}`)
  let content = contentParts.join('\n\n')
  if (content.length > 2200) content = `${content.slice(0, 2199)}…`
  if (sources.length === 0) {
    sources.push({ url: page.url, title: page.title || 'Search results', summary: content.slice(0, 300) })
  }
  return {
    blocked: false,
    result: {
      ...(content === '' ? {} : { content }),
      sources,
      truncated: false,
    },
  }
}

/** Canonical quality and reliability order for engine fallback. */
const ENGINE_ORDER: readonly SearchEngine[] = ['google', 'brave', 'yahoo', 'startpage', 'bing']

function engineFallbacks(primary: SearchEngine): SearchEngine[] {
  return [primary, ...ENGINE_ORDER.filter(engine => engine !== primary)]
}

/** Playwright-backed browser search provider. */
export class PlaywrightSearchProvider implements WebSearchProvider {
  readonly id = PLAYWRIGHT_SEARCH_PROVIDER_ID
  readonly title = 'Playwright Web Search'
  readonly description: LocalizedText = {
    en: 'Headless Playwright browser search with rendered results and widgets; no API key required.',
    zh: '无需 API key 的无头 Playwright 浏览器搜索，返回渲染后的结果与小组件。',
  }
  private browser: Browser | undefined
  /** Engines that already challenged this process with a bot check; skip them until all are blocked. */
  private readonly blockedEngines = new Set<SearchEngine>()

  constructor(
    private readonly options: PlaywrightSearchOptions,
    private readonly importPlaywright: () => Promise<typeof import('playwright-core')> = () => import('playwright-core'),
    private readonly resolveBrowser: typeof resolveBrowserExecutable = resolveBrowserExecutable,
  ) {
    if (!Number.isInteger(options.timeoutMs) || options.timeoutMs <= 0) {
      throw new WebError('Playwright search timeoutMs must be a positive integer', 'WEB_PROVIDER_MISCONFIGURED')
    }
    if (!Number.isInteger(options.settleMs) || options.settleMs < 0) {
      throw new WebError('Playwright search settleMs must be a non-negative integer', 'WEB_PROVIDER_MISCONFIGURED')
    }
  }

  /** Configuration-only availability; browser startup happens on the first search. */
  available(): boolean {
    return true
  }

  private async launchBrowser(): Promise<Browser> {
    const { chromium } = await this.importPlaywright()
    const configured = this.options.executablePath?.trim()
    const bundled = configured === undefined || configured === '' ? chromium.executablePath() : undefined
    const resolved = this.resolveBrowser({
      override: this.options.executablePath,
      bundled,
    })
    if (resolved.kind === 'override-missing') {
      throw new WebError(`Playwright search executable "${resolved.path}" does not exist`, 'WEB_PROVIDER_ERROR')
    }
    if (resolved.kind === 'missing') {
      throw new WebError(playwrightChromiumInstallHint(playwrightVersion), 'WEB_PROVIDER_ERROR')
    }
    return await chromium.launch({ headless: true, executablePath: resolved.path })
  }

  /**
   * Render the configured engine and return its visible context, digest/widgets,
   * and citeable sources. Falls back through Google/Brave/Yahoo/Startpage/Bing when an
   * engine presents a bot check. Concurrent searches are serialized so multi-query tool calls do
   * not race the shared browser launch or trigger engine bot challenges.
   * @param request - validated search request.
   * @param signal - optional cancellation signal.
   * @returns normalized search result.
   */
  async search(request: WebSearchRequest, signal?: AbortSignal): Promise<WebSearchResult> {
    const current = this.queue.then(
      () => this.runSearch(request, signal),
      () => this.runSearch(request, signal),
    )
    this.queue = current.then(() => undefined, () => undefined)
    return await current
  }

  private queue: Promise<void> = Promise.resolve()

  private async runSearch(request: WebSearchRequest, signal?: AbortSignal): Promise<WebSearchResult> {
    const query = normalizeSearchQuery(request.query)
    if (query === '') throw new WebError('Playwright search query must not be blank', 'WEB_PROVIDER_ERROR')
    if (signal?.aborted) throw new WebError('Playwright search aborted', 'WEB_ABORTED')
    if (this.browser === undefined || !this.browser.isConnected()) this.browser = await this.launchBrowser()
    const maxSources = request.maxResults ?? 5
    let lastError: unknown
    let emptyResult: WebSearchResult | undefined
    const order = engineFallbacks(this.options.engine)
    let candidates = order.filter(engine => !this.blockedEngines.has(engine))
    if (candidates.length === 0) {
      this.blockedEngines.clear()
      candidates = [...order]
    }
    for (const engine of candidates) {
      let page: Page | undefined
      try {
        const context = await this.browser.newContext({
          locale: 'en-US',
          userAgent: PLAYWRIGHT_SEARCH_USER_AGENT,
          viewport: { width: 1280, height: 900 },
        })
        try {
          page = await context.newPage()
          const onAbort = (): void => { void page?.close().catch(() => undefined) }
          signal?.addEventListener('abort', onAbort, { once: true })
          try {
            await page.goto(buildSearchUrl(engine, query), { waitUntil: 'domcontentloaded', timeout: this.options.timeoutMs })
            if (this.options.settleMs > 0) await page.waitForTimeout(this.options.settleMs)
          } finally {
            signal?.removeEventListener('abort', onAbort)
          }
          const raw = await page.evaluate((engineName) => {
            const visible = document.body === null ? '' : document.body.innerText
            const anchors: Array<{ url: string; title: string; snippet?: string }> = []
            const seen = new Set<string>()
            let cardSelector = ''
            if (engineName === 'startpage') cardSelector = 'div.result'
            else if (engineName === 'yahoo') cardSelector = 'div.dd.algo'
            else if (engineName === 'bing') cardSelector = 'li.b_algo'
            const cards = cardSelector === '' ? [] : Array.from(document.querySelectorAll(cardSelector))
            for (const card of cards) {
              if (card.closest('header, footer, nav') !== null) continue
              let title = ''
              let snippet = ''
              let href = ''
              if (engineName === 'startpage') {
                const titleEl = card.querySelector('h2.wgl-title, h2, a.result-title, .headline a, .headline')
                title = (titleEl === null ? '' : (titleEl as HTMLElement).innerText || titleEl.textContent || '').replace(/\s+/gu, ' ').trim()
                const descEl = card.querySelector('p.description, .description, .extract-text, [class*="description"]')
                snippet = ((descEl instanceof HTMLElement ? descEl.innerText : descEl?.textContent) ?? '').replace(/\s+/gu, ' ').trim()
                for (const candidate of Array.from(card.querySelectorAll('a[href]'))) {
                  const rawHref = candidate.getAttribute('href') ?? ''
                  let parsed: URL | undefined
                  try { parsed = new URL(rawHref, location.href) } catch (_badHref) { parsed = undefined }
                  if (parsed === undefined) continue
                  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue
                  if (/(?:^|\.)startpage\.com$/iu.test(parsed.hostname)) continue
                  href = parsed.href
                  break
                }
              } else if (engineName === 'yahoo') {
                const titleEl = card.querySelector('h3') ?? card.querySelector('.compTitle a')
                title = (titleEl === null ? '' : (titleEl as HTMLElement).innerText).replace(/\s+/gu, ' ').trim()
                const descEl = card.querySelector('.compText, .compText p, p')
                snippet = ((descEl instanceof HTMLElement ? descEl.innerText : descEl?.textContent) ?? '').replace(/\s+/gu, ' ').trim()
                const link = card.querySelector('a[href]')
                if (link !== null) {
                  try { href = new URL(link.getAttribute('href') ?? '', location.href).href } catch (_badHref) { /* skip malformed href */ }
                }
              } else {
                const titleEl = card.querySelector('h2 a, h2')
                title = ((titleEl instanceof HTMLElement ? titleEl.innerText : titleEl?.textContent) ?? '').replace(/\s+/gu, ' ').trim()
                const link = card.querySelector('h2 a[href], a[href]')
                if (link !== null) {
                  try { href = new URL(link.getAttribute('href') ?? '', location.href).href } catch (_badHref) { /* skip malformed href */ }
                }
                const descEl = card.querySelector('.b_caption p, p')
                snippet = ((descEl instanceof HTMLElement ? descEl.innerText : descEl?.textContent) ?? '').replace(/\s+/gu, ' ').trim()
              }
              if (href === '' || title.length < 3 || seen.has(href) || !/^https?:/iu.test(href)) continue
              let keep = false
              try {
                const host = new URL(href).hostname
                keep = !isNoiseHost(host) && !host.endsWith('.google.com')
              } catch (_badUrl) { keep = false }
              if (!keep) continue
              seen.add(href)
              anchors.push({ url: href, title: title.slice(0, 220), ...(snippet === '' ? {} : { snippet: snippet.slice(0, 450) }) })
              if (anchors.length >= 100) break
            }
            if (anchors.length === 0) {
              for (const element of Array.from(document.querySelectorAll('a[href]'))) {
                const rawHref = element.getAttribute('href') ?? ''
                let href = ''
                try { href = new URL(rawHref, location.href).href } catch (_badHref) { continue }
                if (!/^https?:/iu.test(href) || seen.has(href)) continue
                if (element.closest('header, footer, nav') !== null) continue
                const anchor = element as HTMLElement
                const anchorText = (anchor.innerText || anchor.getAttribute('aria-label') || '').replace(/\s+/gu, ' ').trim()
                if (anchorText.length < 8) continue
                const container = element.closest('div, article, li')
                let headingEl = element.querySelector('h1, h2, h3')
                if (headingEl === null && container !== null) headingEl = container.querySelector('h1, h2, h3')
                let headingText = ''
                if (headingEl !== null) {
                  const headingNode = headingEl as HTMLElement
                  headingText = headingNode.innerText || headingEl.textContent || ''
                }
                let title = headingText.replace(/\s+/gu, ' ').trim()
                if (title === '') {
                  const parts = (anchor.innerText || '').split(/\r?\n/u)
                  let longest = ''
                  for (const part of parts) {
                    const line = part.replace(/\s+/gu, ' ').trim()
                    if (line.length >= 12 && !/^https?:\/\//iu.test(line) && line.length > longest.length) longest = line
                  }
                  title = longest === '' ? anchorText : longest
                }
                if (title.length < 8) continue
                let snippet = ''
                let ancestor = element.parentElement
                const titleKey = title.toLowerCase()
                for (let depth = 0; depth < 4 && ancestor !== null; depth += 1) {
                  const ancestorLines = (ancestor.innerText || '').split(/\r?\n/u)
                  const extra: string[] = []
                  for (const rawLine of ancestorLines) {
                    const line = rawLine.replace(/\s+/gu, ' ').trim()
                    if (line.length < 24) continue
                    if (line.toLowerCase() === titleKey) continue
                    if (line === anchorText) continue
                    if (/^https?:\/\//iu.test(line) || /^www\./iu.test(line)) continue
                    if (/^[›»·•|/]+$/u.test(line)) continue
                    if (/^(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\s|$)/iu.test(line) && !/\.\s/u.test(line) && line.length < 40) continue
                    extra.push(line)
                    if (extra.length >= 2) break
                  }
                  if (extra.length > 0) {
                    snippet = extra.join(' ').slice(0, 450)
                    break
                  }
                  ancestor = ancestor.parentElement
                }
                seen.add(href)
                anchors.push({ url: href, title: title.slice(0, 220), ...(snippet === '' ? {} : { snippet }) })
                if (anchors.length >= 100) break
              }
            }
            return { url: location.href, title: document.title, text: visible, links: anchors }
          }, engine)
          const parsed = parseRenderedSearchPage(raw, maxSources)
          if (!parsed.blocked) {
            if (raw.links.length === 0 && parsed.result.sources.length === 1 && parsed.result.sources[0]?.url === raw.url) {
              emptyResult ??= parsed.result
              lastError = new WebError(`search engine ${engine} returned no usable results`, 'WEB_PROVIDER_ERROR')
            } else if (engine === this.options.engine) {
              return parsed.result
            } else {
              const note = `(Search engine ${this.options.engine} was unavailable; rendered results came from ${engine}.)\n`
              const content = parsed.result.content === undefined || parsed.result.content === '' ? note.trimEnd() : `${note}${parsed.result.content}`
              return { ...parsed.result, content: content.length > 2200 ? `${content.slice(0, 2199)}…` : content }
            }
          } else {
            this.blockedEngines.add(engine)
            lastError = new WebError(`search engine ${engine} presented a bot check`, 'WEB_PROVIDER_ERROR')
          }
        } finally {
          await context.close().catch(() => undefined)
        }
      } catch (error: unknown) {
        if (signal?.aborted) throw new WebError('Playwright search aborted', 'WEB_ABORTED', { cause: error })
        lastError = error
      }
    }
    if (emptyResult !== undefined) return emptyResult
    if (lastError instanceof WebError) throw lastError
    throw new WebError(`Playwright search failed: ${errorMessage(lastError)}`, 'WEB_PROVIDER_ERROR', { cause: lastError })
  }

  /** Close the reusable browser process. */
  async close(): Promise<void> {
    const active = this.browser
    this.browser = undefined
    if (active !== undefined) await active.close().catch(() => undefined)
  }
}
