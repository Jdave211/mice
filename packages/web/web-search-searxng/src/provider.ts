/**
 * SearXNG JSON-API search provider. Uses the instance's `/search?format=json`
 * endpoint, requires no credential, and maps its result list into the shared
 * citeable source fields.
 * @module @deepseek-ai/dsh-web-search-searxng/provider
 */

import { errorMessage } from '@deepseek-ai/dsh-error'
import { WebError } from '@deepseek-ai/dsh-web'
import type {
  WebSearchProvider,
  WebSearchRequest,
  WebSearchResult,
  WebSearchSource,
} from '@deepseek-ai/dsh-web'
import type { LocalizedText } from '@deepseek-ai/dsh-package-manifest'

/** Stable id this provider registers under. */
export const SEARXNG_PROVIDER_ID = 'searxng'

/** Default SearXNG base URL; override with config `baseURL`. */
export const SEARXNG_DEFAULT_BASE_URL = 'http://127.0.0.1:8080'

/** Default per-search timeout in milliseconds. */
export const SEARXNG_DEFAULT_TIMEOUT_MS = 15_000

/** User-Agent identifying the harness to a SearXNG instance. */
export const SEARXNG_USER_AGENT = 'deepseek-harness/0.0.1 (+https://github.com/deepseek-ai)'

/** Resolved provider options after the plugin's config validation. */
export interface SearxngSearchProviderOptions {
  /** SearXNG root including any path prefix; `/search` is appended. */
  readonly baseURL: string
  /** Positive per-search timeout in milliseconds. */
  readonly timeoutMs: number
  /** Optional SearXNG language filter, such as `en` or `en-US`. */
  readonly language?: string
  /** Optional SearXNG safe-search level (0 off, 1 moderate, 2 strict). */
  readonly safesearch?: 0 | 1 | 2
}

interface SearxngResult {
  url?: unknown
  title?: unknown
  content?: unknown
  publishedDate?: unknown
}

interface SearxngResponse {
  results?: unknown
  answers?: unknown
}

/** Validate a configured SearXNG root and return its parsed URL. */
/**
 * Validate and normalize a configured SearXNG base URL.
 * @param raw - configured base URL.
 * @returns parsed http(s) URL.
 */
export function parseSearxngBaseURL(raw: string): URL {
  let url: URL
  try {
    url = new URL(raw)
  } catch (error) {
    throw new WebError(`SearXNG baseURL "${raw}" is not a valid URL`, 'WEB_PROVIDER_MISCONFIGURED', { cause: error })
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new WebError('SearXNG baseURL must use http or https', 'WEB_PROVIDER_MISCONFIGURED')
  }
  return url
}

/** Build the JSON search endpoint URL while preserving a configured path prefix. */
function searchURL(options: SearxngSearchProviderOptions, query: string): string {
  const base = options.baseURL.replace(/\/+$/u, '')
  const url = new URL(`${base}/search`)
  url.searchParams.set('q', query)
  url.searchParams.set('format', 'json')
  if (options.language !== undefined && options.language.length > 0) url.searchParams.set('language', options.language)
  if (options.safesearch !== undefined) url.searchParams.set('safesearch', String(options.safesearch))
  return url.href
}

/** Whether a value is a usable published timestamp; SearXNG emits ISO-8601 strings. */
function publishedAt(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.trim() === '') return undefined
  return Number.isNaN(Date.parse(value)) ? undefined : value
}

/**
 * Map the SearXNG JSON body into one normalized search result.
 * @param body - parsed JSON response body.
 * @returns normalized citeable sources.
 */
export function mapSearxngResponse(body: unknown): WebSearchResult {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new WebError('SearXNG returned a non-object JSON response', 'WEB_PROVIDER_ERROR')
  }
  const response = body as SearxngResponse
  if (response.results !== undefined && !Array.isArray(response.results)) {
    throw new WebError('SearXNG response results must be an array', 'WEB_PROVIDER_ERROR')
  }
  const results = (response.results ?? []) as SearxngResult[]
  const seen = new Set<string>()
  const sources: WebSearchSource[] = []
  for (const result of results) {
    if (typeof result !== 'object' || result === null) continue
    const url = typeof result.url === 'string' ? result.url.trim() : ''
    if (url === '' || seen.has(url)) continue
    seen.add(url)
    const title = typeof result.title === 'string' && result.title.trim() !== '' ? result.title.trim() : undefined
    const snippet = typeof result.content === 'string' && result.content.trim() !== '' ? result.content.trim() : undefined
    const timestamp = publishedAt(result.publishedDate)
    sources.push({
      url,
      ...(title === undefined ? {} : { title }),
      ...(snippet === undefined ? {} : { snippet }),
      ...(timestamp === undefined ? {} : { publishedAt: timestamp }),
    })
  }
  const answers = Array.isArray(response.answers)
    ? response.answers.filter((entry): entry is string => typeof entry === 'string' && entry.trim() !== '')
    : []
  const content = answers.length > 0 ? answers.join('\n') : undefined
  return {
    ...(content === undefined ? {} : { content }),
    sources,
    truncated: false,
  }
}

/** SearXNG-backed `WebSearchProvider`. */
export class SearxngSearchProvider implements WebSearchProvider {
  readonly id = SEARXNG_PROVIDER_ID
  readonly title = 'SearXNG'
  readonly description: LocalizedText = {
    en: 'Self-hosted SearXNG JSON search API. Requires no API key.',
    zh: '自托管的 SearXNG JSON 搜索 API，无需 API key。',
  }

  constructor(
    private readonly options: SearxngSearchProviderOptions,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    parseSearxngBaseURL(options.baseURL)
    if (!Number.isInteger(options.timeoutMs) || options.timeoutMs <= 0) {
      throw new WebError('SearXNG timeoutMs must be a positive integer', 'WEB_PROVIDER_MISCONFIGURED')
    }
  }

  /** A validated HTTP(S) base URL is the only local configuration requirement. */
  available(): boolean {
    return true
  }

  /** Search one query and normalize the JSON result list. */
  async search(request: WebSearchRequest, signal?: AbortSignal): Promise<WebSearchResult> {
    const query = request.query.trim()
    if (query === '') throw new WebError('SearXNG search query must not be blank', 'WEB_PROVIDER_ERROR')
    if (signal?.aborted) throw new WebError('SearXNG search aborted', 'WEB_ABORTED')
    const timeout = AbortSignal.timeout(this.options.timeoutMs)
    const combined = signal === undefined ? timeout : AbortSignal.any([signal, timeout])
    let response: Response
    try {
      response = await this.fetchImpl(searchURL(this.options, query), {
        method: 'GET',
        headers: { accept: 'application/json', 'user-agent': SEARXNG_USER_AGENT },
        signal: combined,
      })
    } catch (error) {
      if (signal?.aborted) throw new WebError('SearXNG search aborted', 'WEB_ABORTED', { cause: error })
      if (timeout.aborted) {
        throw new WebError(`SearXNG search timed out after ${this.options.timeoutMs}ms`, 'WEB_PROVIDER_ERROR', { cause: error })
      }
      throw new WebError(`SearXNG search failed: ${errorMessage(error)}`, 'WEB_PROVIDER_ERROR', { cause: error })
    }
    if (!response.ok) {
      throw new WebError(`SearXNG search failed with HTTP ${response.status}`, 'WEB_PROVIDER_ERROR')
    }
    let body: unknown
    try {
      body = await response.json()
    } catch (error) {
      if (signal?.aborted) throw new WebError('SearXNG search aborted', 'WEB_ABORTED', { cause: error })
      if (timeout.aborted) {
        throw new WebError(`SearXNG search timed out after ${this.options.timeoutMs}ms`, 'WEB_PROVIDER_ERROR', { cause: error })
      }
      throw new WebError('SearXNG returned invalid JSON', 'WEB_PROVIDER_ERROR', { cause: error })
    }
    return mapSearxngResponse(body)
  }
}
