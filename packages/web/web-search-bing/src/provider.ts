/**
 * Keyless Bing HTML search provider over `ctx.web`. It fetches the standard
 * search page, unwraps Bing redirect links, extracts citeable sources, and
 * uses no API key or account.
 * @module @deepseek-ai/dsh-web-search-bing/provider
 */

import { errorMessage } from '@deepseek-ai/dsh-error'
import { WebError } from '@deepseek-ai/dsh-web'
import type { WebSearchProvider, WebSearchRequest, WebSearchResult, WebSearchSource } from '@deepseek-ai/dsh-web'
import type { LocalizedText } from '@deepseek-ai/dsh-package-manifest'

/** Stable id this provider registers under. */
export const BING_PROVIDER_ID = 'bing'

/** Default Bing HTML search endpoint. */
export const BING_DEFAULT_ENDPOINT = 'https://www.bing.com/search'

/** Default per-search timeout in milliseconds. */
export const BING_DEFAULT_TIMEOUT_MS = 15_000

/** Browser-like User-Agent required by the public HTML endpoint. */
export const BING_USER_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'

/** Resolved provider options. */
export interface BingSearchProviderOptions {
  /** HTML endpoint URL; defaults to `https://www.bing.com/search`. */
  readonly endpoint: string
  /** Positive per-search timeout in milliseconds. */
  readonly timeoutMs: number
  /** Optional Bing market parameter, such as `en-US`. */
  readonly market?: string
}

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
}

function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/giu, (whole, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = Number.parseInt(entity.slice(2), 16)
      return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole
    }
    if (entity.startsWith('#')) {
      const code = Number.parseInt(entity.slice(1), 10)
      return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? whole
  })
}

function stripHtml(value: string): string {
  return decodeEntities(value.replace(/<[^>]*>/g, '')).replace(/\s+/gu, ' ').trim()
}

function unwrapResultUrl(href: string): string {
  const decoded = decodeEntities(href).trim()
  if (decoded === '') return ''
  try {
    const url = new URL(decoded, 'https://www.bing.com')
    if (url.hostname.endsWith('bing.com') && url.pathname === '/ck/a') {
      const encoded = url.searchParams.get('u')
      if (encoded !== null && encoded.startsWith('a1')) {
        const target = Buffer.from(encoded.slice(2), 'base64url').toString('utf8')
        if (/^https?:\/\//iu.test(target)) return target
      }
      return ''
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return ''
    return url.href
  } catch (error: unknown) {
    void error
    return ''
  }
}

/**
 * Validate and normalize a configured endpoint.
 * @param raw - configured endpoint URL.
 * @returns parsed http(s) URL.
 */
export function parseBingEndpoint(raw: string): URL {
  let url: URL
  try {
    url = new URL(raw)
  } catch (error) {
    throw new WebError(`Bing endpoint "${raw}" is not a valid URL`, 'WEB_PROVIDER_MISCONFIGURED', { cause: error })
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new WebError('Bing endpoint must use http or https', 'WEB_PROVIDER_MISCONFIGURED')
  }
  return url
}

/**
 * Parse Bing HTML result blocks into normalized citeable sources.
 * @param html - raw HTML response body.
 * @returns sources in result order; malformed or redirect-only entries are skipped.
 */
export function parseBingHtml(html: string): WebSearchResult {
  const sources: WebSearchSource[] = []
  const seen = new Set<string>()
  const marker = /<li\b[^>]*\bclass=["'][^"']*\bb_algo\b[^"']*["'][^>]*>/giu
  const starts: Array<{ index: number; end: number }> = []
  let match: RegExpExecArray | null
  while ((match = marker.exec(html)) !== null) starts.push({ index: match.index, end: match.index + match[0].length })
  for (let index = 0; index < starts.length; index += 1) {
    const start = starts[index] as { index: number; end: number }
    const next = starts[index + 1]?.index ?? html.length
    const block = html.slice(start.end, next)
    const heading = /<h2\b[^>]*>\s*<a\b([^>]*)>([\s\S]*?)<\/a>/iu.exec(block)
    if (heading === null) continue
    const href = /\bhref=["']([^"']*)["']/iu.exec(heading[1] ?? '')?.[1] ?? ''
    const url = unwrapResultUrl(href)
    const title = stripHtml(heading[2] ?? '')
    if (url === '' || seen.has(url)) continue
    seen.add(url)
    const source: { url: string; title?: string; snippet?: string } = { url }
    if (title !== '') source.title = title
    const paragraph = /<p\b[^>]*>([\s\S]*?)<\/p>/iu.exec(block)
    if (paragraph !== null) {
      const snippet = stripHtml(paragraph[1] ?? '')
      if (snippet !== '') source.snippet = snippet
    }
    sources.push(source)
  }
  return { sources, truncated: false }
}

/** Bing HTML-backed `WebSearchProvider`. */
export class BingSearchProvider implements WebSearchProvider {
  readonly id = BING_PROVIDER_ID
  readonly title = 'Bing'
  readonly description: LocalizedText = {
    en: 'Keyless Bing HTML search; no API key or account required.',
    zh: '无需密钥的 Bing HTML 搜索，不需要 API key 或账号。',
  }

  constructor(
    private readonly options: BingSearchProviderOptions,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    parseBingEndpoint(options.endpoint)
    if (!Number.isInteger(options.timeoutMs) || options.timeoutMs <= 0) {
      throw new WebError('Bing timeoutMs must be a positive integer', 'WEB_PROVIDER_MISCONFIGURED')
    }
  }

  /** Configuration-only availability; no network call. */
  available(): boolean {
    return true
  }

  /** Search one query through the HTML endpoint and parse its result blocks. */
  async search(request: WebSearchRequest, signal?: AbortSignal): Promise<WebSearchResult> {
    const query = request.query.trim()
    if (query === '') throw new WebError('Bing search query must not be blank', 'WEB_PROVIDER_ERROR')
    if (signal?.aborted) throw new WebError('Bing search aborted', 'WEB_ABORTED')
    const url = parseBingEndpoint(this.options.endpoint)
    url.searchParams.set('q', query)
    if (this.options.market !== undefined && this.options.market !== '') url.searchParams.set('setmkt', this.options.market)
    const timeout = AbortSignal.timeout(this.options.timeoutMs)
    const combined = signal === undefined ? timeout : AbortSignal.any([signal, timeout])
    let response: Response
    try {
      response = await this.fetchImpl(url.href, {
        method: 'GET',
        headers: {
          accept: 'text/html,application/xhtml+xml',
          'accept-language': 'en-US,en;q=0.9',
          'user-agent': BING_USER_AGENT,
        },
        signal: combined,
      })
    } catch (error: unknown) {
      if (signal?.aborted) throw new WebError('Bing search aborted', 'WEB_ABORTED', { cause: error })
      if (timeout.aborted) throw new WebError(`Bing search timed out after ${this.options.timeoutMs}ms`, 'WEB_PROVIDER_ERROR', { cause: error })
      throw new WebError(`Bing search failed: ${errorMessage(error)}`, 'WEB_PROVIDER_ERROR', { cause: error })
    }
    if (!response.ok) throw new WebError(`Bing search failed with HTTP ${response.status}`, 'WEB_PROVIDER_ERROR')
    let html: string
    try {
      html = await response.text()
    } catch (error: unknown) {
      if (signal?.aborted) throw new WebError('Bing search aborted', 'WEB_ABORTED', { cause: error })
      if (timeout.aborted) throw new WebError(`Bing search timed out after ${this.options.timeoutMs}ms`, 'WEB_PROVIDER_ERROR', { cause: error })
      throw new WebError(`Bing search failed: ${errorMessage(error)}`, 'WEB_PROVIDER_ERROR', { cause: error })
    }
    return parseBingHtml(html)
  }
}
