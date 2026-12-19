/** Explicitly enabled billed Flash smoke through the actual native official provider. */
import type { ModuleLoaderV2 } from '@mice-ai/cordis-plugin-loader'
import { boot } from '@mice-ai/mice-app-boot'
import LlmRuntime from '@mice-ai/mice-llm'
import { type SessionId } from '@mice-ai/mice-session'
import SessionStore from '@mice-ai/mice-session-store'
import * as JsonlPersistence from '@mice-ai/mice-session-persistence-jsonl'
import * as Official from '@mice-ai/mice-llm-compat-api-key'
import MiceAuth from '@mice-ai/mice-compat-auth'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import Translator from '../src/index.ts'
import { brandString } from '@mice-ai/mice-brand'
import { createLiveSession, MemorySessionDataService } from '@mice-ai/mice-agent-loop-testkit'

const enabled = process.env.MICE_TRANSLATION_MICE_LIVE === '1' && (process.env.MICE_API_KEY?.length ?? 0) > 0

it.skipIf(!enabled)('translates a small independent billed query with exact Flash and thinking off', async () => {
  const root = await mkdtemp(join(tmpdir(), 'mice-paid-translation-live-'))
  const previousHome = process.env.MICE_HOME
  process.env.MICE_HOME = root
  let close: (() => Promise<void>) | undefined
  try {
    const configPath = join(root, 'cordis.yml')
    await writeFile(configPath, JSON.stringify([
      { id: 'llm', name: '@mice-ai/mice-llm' },
      { id: 'sessions', name: '@mice-ai/mice-session-store' },
      { id: 'storage', name: '@mice-ai/mice-session-persistence-jsonl', config: { root: join(root, 'sessions'), compression: 'none' } },
      { id: 'compat-auth', name: '@mice-ai/mice-compat-auth' },
      { id: 'official-live-owner', name: '@mice-ai/mice-llm-compat-api-key' },
      { id: 'translator', name: '@mice-ai/mice-experimental-translator', config: { compatMaxOutputTokens: 128 } },
    ]))
    const modules = new Map<string, unknown>([
      ['@mice-ai/mice-llm', LlmRuntime], ['@mice-ai/mice-session-store', SessionStore],
      ['@mice-ai/mice-session-persistence-jsonl', JsonlPersistence],
      ['@mice-ai/mice-compat-auth', MiceAuth],
      ['@mice-ai/mice-llm-compat-api-key', Official], ['@mice-ai/mice-experimental-translator', Translator],
    ])
    const ctx = await boot('paid-translation-live', configPath, [], (host) => {
      const source: ModuleLoaderV2 = {
        version: 'v2', loadCache: new Map(),
        async import(specifier) {
          if (!modules.has(specifier)) throw new Error(`Unexpected live fixture import: ${specifier}`)
          return modules.get(specifier)
        },
        register(): never { throw new Error('Unexpected module hook registration') },
        getOrCreateModuleJob(): never { throw new Error('Unexpected module job creation') },
        resolveSync(): never { throw new Error('Unexpected synchronous module resolution') },
        load(): never { throw new Error('Unexpected module load') },
      }
      host.loader.internal = source
    })
    close = async () => { await ctx.fiber.dispose() }
    await ctx.plugin(MemorySessionDataService)
    const session = await createLiveSession(ctx, { id: brandString<SessionId>('paid-live-translation'), meta: { cwd: root } })
    await using _writer = await ctx.sessionPersistence.create(session.header)
    expect(await ctx.translator.availableProviders()).toContain('compat-official')
    const result = await ctx.translator.translate(ctx.translator.resolve({ provider: 'compat-official', text: 'Hello world.',
      targetLanguage: 'zh', sourceLanguage: 'en', sessionId: session.id }))
    expect(result).toContain('世界')
    expect(session.deriveMessages()).toEqual([])
    await using reader = await ctx.sessionPersistence.open(session.id, 'read')
    const events = (await reader.read()).events
    expect(events).toHaveLength(2)
    expect(events[0]).toMatchObject({ type: 'plugin:translator/request', ignorable: true,
      data: { provider: 'compat-official', metadata: { modelRequest: { config: {
        provider: 'compat-official', model: 'compat-flash', reasoningEffort: 'off', maxTokens: 128,
      } } } },
    })
    expect(events[1]).toMatchObject({ type: 'plugin:translator/result', ignorable: true, data: { requestSeq: 0, text: result } })
  } finally {
    await close?.()
    if (previousHome === undefined) Reflect.deleteProperty(process.env, 'MICE_HOME')
    else process.env.MICE_HOME = previousHome
    await rm(root, { recursive: true, force: true })
  }
})
