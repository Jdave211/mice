/**
 * Register a self-hosted SearXNG JSON search provider in `ctx.web`. No API key
 * or credential reference is involved; a local or remote SearXNG instance
 * answers the configured `/search?format=json` endpoint.
 * @module @deepseek-ai/dsh-web-search-searxng
 */

import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type {} from '@deepseek-ai/dsh-web'
import {
  SEARXNG_DEFAULT_BASE_URL,
  SEARXNG_DEFAULT_TIMEOUT_MS,
  SearxngSearchProvider,
  parseSearxngBaseURL,
} from './provider.ts'

export {
  SEARXNG_DEFAULT_BASE_URL,
  SEARXNG_DEFAULT_TIMEOUT_MS,
  SEARXNG_PROVIDER_ID,
  SEARXNG_USER_AGENT,
  SearxngSearchProvider,
  mapSearxngResponse,
  parseSearxngBaseURL,
} from './provider.ts'
export type { SearxngSearchProviderOptions } from './provider.ts'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'web-search-searxng'

/** The web seam this provider registers into. */
export const inject = ['web']

/** Plugin config; every field is optional. */
export interface Config {
  /** SearXNG root including any path prefix; `/search` is appended. Defaults to `$DSH_SEARXNG_URL` or `http://127.0.0.1:8080`. */
  baseURL?: string
  /** Per-search timeout in milliseconds. Defaults to 15000. */
  timeoutMs?: number
  /** Optional SearXNG language filter such as `en`. */
  language?: string
  /** Optional SearXNG safe-search level: 0 off, 1 moderate, 2 strict. */
  safesearch?: 0 | 1 | 2
}

export const Config: z<Config> = z.object({
  baseURL: z.string(),
  timeoutMs: z.number().default(SEARXNG_DEFAULT_TIMEOUT_MS),
  language: z.string(),
  safesearch: z.union([0, 1, 2]),
})

/** Register the SearXNG search provider with `ctx.web`. */
export function apply(ctx: Context, config: Config): void {
  const baseURL = config.baseURL ?? process.env.DSH_SEARXNG_URL ?? SEARXNG_DEFAULT_BASE_URL
  parseSearxngBaseURL(baseURL)
  const timeoutMs = config.timeoutMs ?? SEARXNG_DEFAULT_TIMEOUT_MS
  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0) {
    throw new Error('web-search-searxng: timeoutMs must be a positive integer')
  }
  const provider = new SearxngSearchProvider({
    baseURL,
    timeoutMs,
    ...(config.language === undefined || config.language === '' ? {} : { language: config.language }),
    ...(config.safesearch === undefined ? {} : { safesearch: config.safesearch }),
  })
  ctx.web.registerSearchProvider({
    id: provider.id,
    title: provider.title,
    description: provider.description,
    available: () => provider.available(),
    search: (request, signal) => provider.search(request, signal),
  })
}
