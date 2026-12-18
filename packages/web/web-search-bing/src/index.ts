/**
 * Register the keyless Bing HTML search provider in `ctx.web`. It is the
 * default small-model local search path when no SearXNG instance is configured.
 * @module @deepseek-ai/dsh-web-search-bing
 */

import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type {} from '@deepseek-ai/dsh-web'
import {
  BING_DEFAULT_ENDPOINT,
  BING_DEFAULT_TIMEOUT_MS,
  BingSearchProvider,
  parseBingEndpoint,
} from './provider.ts'

export {
  BING_DEFAULT_ENDPOINT,
  BING_DEFAULT_TIMEOUT_MS,
  BING_PROVIDER_ID,
  BING_USER_AGENT,
  BingSearchProvider,
  parseBingEndpoint,
  parseBingHtml,
} from './provider.ts'
export type { BingSearchProviderOptions } from './provider.ts'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'web-search-bing'

/** The web seam this provider registers into. */
export const inject = ['web']

/** Plugin config; every field is optional. */
export interface Config {
  /** HTML endpoint URL; defaults to Bing's standard search endpoint. */
  endpoint?: string
  /** Per-search timeout in milliseconds; defaults to 15000. */
  timeoutMs?: number
  /** Optional Bing market parameter such as `en-US`. */
  market?: string
}

export const Config: z<Config> = z.object({
  endpoint: z.string(),
  timeoutMs: z.number().default(BING_DEFAULT_TIMEOUT_MS),
  market: z.string(),
})

/** Register the Bing HTML search provider with `ctx.web`. */
export function apply(ctx: Context, config: Config): void {
  const endpoint = config.endpoint ?? process.env.DSH_BING_URL ?? BING_DEFAULT_ENDPOINT
  parseBingEndpoint(endpoint)
  const timeoutMs = config.timeoutMs ?? BING_DEFAULT_TIMEOUT_MS
  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0) {
    throw new Error('web-search-bing: timeoutMs must be a positive integer')
  }
  const provider = new BingSearchProvider({
    endpoint,
    timeoutMs,
    ...(config.market === undefined || config.market === '' ? {} : { market: config.market }),
  })
  ctx.web.registerSearchProvider({
    id: provider.id,
    title: provider.title,
    description: provider.description,
    available: () => provider.available(),
    search: (request, signal) => provider.search(request, signal),
  })
}
