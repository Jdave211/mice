import { describe, expect, it } from 'vitest'
import {
  MiceSearchProvider,
  MICE_DEFAULT_API_VERSION,
  MICE_DEFAULT_BASE_URL,
  MICE_DEFAULT_MAX_TOKENS,
  MICE_DEFAULT_MAX_USES,
  MICE_DEFAULT_MODEL,
} from '@mice-ai/mice-web-search-compat'

/** Construct the provider over a fixed options value; production passes a live thunk. */
import type { MiceSearchProviderOptions } from '@mice-ai/mice-web-search-compat'

const searchProvider = (options: MiceSearchProviderOptions): MiceSearchProvider =>
  new MiceSearchProvider(() => options)

/**
 * Disabled real-API probe for the Mice search provider. The live endpoint
 * can complete without structured source blocks, so this is not a reliable
 * merge signal. Its body remains because mocks cannot confirm the wire shape.
 */
const apiKey = process.env.MICE_API_KEY
const maybe = apiKey !== undefined && apiKey.length > 0 ? describe : describe.skip

maybe('MiceSearchProvider real API', () => {
  it.skip('returns citeable sources for a live query via native web_search', async () => {
    const provider = searchProvider({
      apiKey: apiKey!,
      baseURL: process.env.MICE_SEARCH_BASE_URL ?? MICE_DEFAULT_BASE_URL,
      model: process.env.MICE_SEARCH_MODEL ?? MICE_DEFAULT_MODEL,
      apiVersion: MICE_DEFAULT_API_VERSION,
      maxTokens: MICE_DEFAULT_MAX_TOKENS,
      maxUses: MICE_DEFAULT_MAX_USES,
    })
    const result = await provider.search({ query: 'What is Mice?', maxResults: 5 })
    expect(result.sources.length).toBeGreaterThan(0)
    for (const source of result.sources) expect(source.url).toMatch(/^https?:\/\//)
  }, 60_000)
})
