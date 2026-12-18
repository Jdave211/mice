/**
 * Register the headless Playwright browser search provider in `ctx.web`.
 * @module @deepseek-ai/dsh-web-search-playwright
 */

import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type {} from '@deepseek-ai/dsh-web'
import { PlaywrightSearchProvider, SEARCH_ENGINES, type SearchEngine } from './provider.ts'

export {
  PLAYWRIGHT_SEARCH_PROVIDER_ID,
  PLAYWRIGHT_SEARCH_USER_AGENT,
  SEARCH_ENGINES,
  PlaywrightSearchProvider,
  buildSearchUrl,
  parseRenderedSearchPage,
} from './provider.ts'
export type { PlaywrightSearchOptions, RenderedSearchPage, SearchEngine } from './provider.ts'

/** Cordis plugin name. */
export const name = 'web-search-playwright'

/** The web capability seam this provider registers into. */
export const inject = ['web']

/** Plugin config for the browser search provider. */
export interface Config {
  /** Search engine to render: startpage, yahoo, google, brave, or bing; defaults to startpage. */
  engine?: SearchEngine
  /** Per-search timeout in milliseconds; defaults to 20000. */
  timeoutMs?: number
  /** Settle wait after DOM content loaded; defaults to 1000 milliseconds. */
  settleMs?: number
  /** Optional Chromium/Chrome executable path. */
  executablePath?: string
}

/** Validate plugin configuration schema. */
export const Config: z<Config> = z.object({
  engine: z.union(SEARCH_ENGINES).default('startpage'),
  timeoutMs: z.number().default(20_000),
  settleMs: z.number().default(1_000),
  executablePath: z.string(),
})

/**
 * Mount the provider and close its shared browser when the plugin unloads.
 * @param ctx - plugin context carrying `ctx.web`.
 * @param config - validated provider options.
 */
export function apply(ctx: Context, config: Config): void {
  const configured = process.env.MICE_SEARCH_ENGINE ?? process.env.DSH_SEARCH_ENGINE
  let engine: SearchEngine = config.engine ?? 'startpage'
  if (configured !== undefined && configured.trim() !== '') {
    const candidate = configured.trim().toLowerCase()
    if ((SEARCH_ENGINES as readonly string[]).includes(candidate)) engine = candidate as SearchEngine
    else throw new Error(`web-search-playwright: MICE_SEARCH_ENGINE must be one of ${SEARCH_ENGINES.join(', ')}`)
  }
  const executablePath = config.executablePath ?? process.env.MICE_BROWSER_EXECUTABLE ?? process.env.DSH_BROWSER_EXECUTABLE
  const provider = new PlaywrightSearchProvider({
    engine,
    timeoutMs: config.timeoutMs ?? 20_000,
    settleMs: config.settleMs ?? 1_000,
    ...(executablePath === undefined || executablePath === '' ? {} : { executablePath }),
  })
  ctx.effect(() => {
    const disposeRegistration = ctx.web.registerSearchProvider({
      id: provider.id,
      title: provider.title,
      description: provider.description,
      available: () => provider.available(),
      search: (request, signal) => provider.search(request, signal),
    })
    return () => {
      disposeRegistration()
      void provider.close()
    }
  })
}
