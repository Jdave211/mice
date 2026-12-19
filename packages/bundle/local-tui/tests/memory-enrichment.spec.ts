import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { LocalMemoryStore } from '../src/memory.ts'
import type { EmbeddingProvider } from '../src/embedding.ts'
import type { MemoryDistiller } from '../src/distiller.ts'

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
})

async function makeStore(options: ConstructorParameters<typeof LocalMemoryStore>[1] = {}): Promise<LocalMemoryStore> {
  const root = await mkdtemp(join(tmpdir(), 'mice-memory-enriched-'))
  cleanups.push(async () => { await rm(root, { recursive: true, force: true }) })
  return new LocalMemoryStore(join(root, 'memory.db'), options)
}

function fakeSession(id: string, cwd: string, user: string, assistant: string) {
  return {
    id,
    header: { cwd },
    snapshotEvents: () => [
      { type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'text', text: user }] } },
      { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: assistant }] } } },
    ],
  } as never
}

function keywordEmbeddingProvider(): EmbeddingProvider {
  const embedOne = (text: string): Float32Array => {
    const lower = text.toLowerCase()
    const vector = [0, 0, 0, 0]
    if (/deploy|release|ship/u.test(lower)) vector[0] = 1
    if (/pnpm|package/u.test(lower)) vector[1] = 1
    if (/debug|server|port/u.test(lower)) vector[2] = 1
    if (/theme|dark|color/u.test(lower)) vector[3] = 1
    return Float32Array.from(vector)
  }
  return {
    model: 'fake-embed',
    available: true,
    lastError: undefined,
    async embed(texts: readonly string[]) {
      return texts.map(embedOne)
    },
  }
}

describe('hybrid enrichment memory', () => {
  it('uses vector similarity for semantic recall with FTS fallback', async () => {
    let failed = false
    const failing: EmbeddingProvider = {
      model: 'broken',
      get available() { return !failed },
      get lastError() { return failed ? 'down' : undefined },
      async embed() {
        failed = true
        throw new Error('embedding down')
      },
    }
    const store = await makeStore({ embedding: keywordEmbeddingProvider() })
    const saved = await store.save({ kind: 'fact', scope: 'project', title: 'Release', text: 'Run pnpm build before shipping', cwd: '/work' })
    const semantic = await store.search('how do we deploy the release', { cwd: '/work' })
    expect(semantic.some(entry => entry.id === saved.id)).toBe(true)
    expect(semantic[0]?.score).toBeGreaterThan(0)
    const status = await store.status()
    expect(status.embeddingModel).toBe('fake-embed')
    expect(status.embeddingAvailable).toBe(true)
    expect(status.total).toBe(1)
    const fallback = await makeStore({ embedding: failing })
    const lexical = await fallback.save({ kind: 'fact', scope: 'project', text: 'The debug server port is 8123', cwd: '/work' })
    expect((await fallback.search('debug port', { cwd: '/work' })).some(entry => entry.id === lexical.id)).toBe(true)
    expect((await fallback.status()).embeddingAvailable).toBe(false)
    expect((await fallback.search('debug port', { cwd: '/work' })).length).toBeGreaterThan(0)
  })

  it('consolidates episodes through a summary model, dedupes/merges, tracks source attribution, and prunes stale entries', async () => {
    let now = 1_000_000
    const calls: Array<{ episodes: number; existing: number }> = []
    const distiller: MemoryDistiller = {
      model: 'tiny-summarizer',
      async distill(episodes, existing) {
        calls.push({ episodes: episodes.length, existing: existing.length })
        if (calls.length === 1) {
          return [
            { kind: 'profile', scope: 'user', title: 'Package manager', text: 'User prefers pnpm for installs' },
            { kind: 'fact', scope: 'project', title: 'Dev port', text: 'Debug server runs on port 8123', cwd: '/work' },
            { kind: 'procedure', scope: 'project', title: 'Release flow', text: 'For release: run pnpm test then pnpm build', cwd: '/work' },
          ]
        }
        if (calls.length === 2) {
          return [
            { kind: 'profile', scope: 'user', title: 'Package manager', text: 'User prefers pnpm for installs and scripts' },
            { kind: 'fact', scope: 'project', title: 'Theme', text: 'User prefers dark themes', cwd: '/work' },
          ]
        }
        return [{ kind: 'fact', scope: 'project', title: 'Later fact', text: 'New release uses Node 24', cwd: '/work' }]
      },
    }
    const store = await makeStore({ distiller, consolidationEvery: 2, staleDays: 1, now: () => now })
    await store.save({ kind: 'profile', scope: 'user', title: 'Package manager', text: 'User prefers pnpm for installs', source: 'user' })
    await store.recordSession(fakeSession('s1', '/work', 'I prefer pnpm and use port 8123', 'Noted pnpm and port 8123'))
    let status = await store.status()
    expect(status.pendingConsolidation).toBe(1)
    let entries = await store.recent({ limit: 10 })
    expect(entries.some(entry => entry.kind === 'procedure' && entry.title === 'Release flow')).toBe(false)
    await store.recordSession(fakeSession('s2', '/work', 'For release we run tests then build', 'Remembered workflow'))
    expect(calls[0]?.episodes).toBe(2)
    entries = await store.recent({ limit: 10 })
    const profile = entries.find(entry => entry.kind === 'profile' && entry.title === 'Package manager')
    expect(profile?.source).toBe('user')
    expect(entries.some(entry => entry.kind === 'procedure' && entry.title === 'Release flow')).toBe(true)
    expect(entries.some(entry => entry.kind === 'fact' && entry.text.includes('8123'))).toBe(true)
    const firstConsolidation = entries.find(entry => entry.kind === 'procedure' && entry.title === 'Release flow')
    expect(firstConsolidation).toBeDefined()
    status = await store.status()
    expect(status.summaryModel).toBe('tiny-summarizer')
    expect(status.lastConsolidationAt).toBe(now)
    expect(status.pendingConsolidation).toBe(0)
    expect(status.counts.procedure).toBe(1)
    const recall = await store.recallForPrompt('how do we release?', '/work')
    expect(recall).toContain('Release flow')
    expect(recall).toContain('reusable skills')
    await store.recordSession(fakeSession('s3', '/work', 'Prefer pnpm scripts and dark themes', 'Noted'))
    await store.recordSession(fakeSession('s4', '/work', 'I prefer dark themes', 'Noted'))
    expect(calls[1]?.episodes).toBe(2)
    entries = await store.recent({ limit: 20 })
    expect(entries.find(entry => entry.kind === 'profile' && entry.title === 'Package manager')?.text).toContain('and scripts')
    const lastConsolidation = status.lastConsolidationAt ?? 0
    expect(lastConsolidation).toBeLessThanOrEqual(now)
    now += 2 * 86_400_000
    await store.recordSession(fakeSession('s5', '/work', 'Another session mention', 'ok'))
    await store.recordSession(fakeSession('s6', '/work', 'New release uses Node 24', 'ok'))
    entries = await store.recent({ limit: 30 })
    expect(entries.some(entry => entry.kind === 'fact' && entry.title === 'Dev port')).toBe(false)
    expect(entries.some(entry => entry.text.includes('Node 24'))).toBe(true)
    expect((await store.status()).pendingConsolidation).toBe(0)
  })

  it('falls back to heuristic distillation when the model is absent and supports manual consolidation', async () => {
    const store = await makeStore({ consolidationEvery: 2 })
    await store.recordSession(fakeSession('h1', '/work', 'I prefer concise answers', 'ok'))
    await store.recordSession(fakeSession('h2', '/work', 'The debug server runs on port 8123', 'ok'))
    const entries = await store.recent({ limit: 20 })
    expect(entries.some(entry => entry.kind !== 'episode')).toBe(true)
    const manual = await store.consolidate(true)
    expect(manual.ran).toBe(false)
    expect(manual.reason).toBe('no-pending-episodes')
    expect((await store.status()).lastConsolidationAt).toBeDefined()
    expect((await store.status()).summaryModel).toBeUndefined()
  })

  it('filters distilled entries by project directory and keeps explicit user facts intact', async () => {
    const distiller: MemoryDistiller = {
      model: 'tiny',
      async distill() {
        return [
          { kind: 'fact', scope: 'project', title: 'Port', text: 'The dev server uses port 9000', cwd: '/work' },
          { kind: 'fact', scope: 'project', title: 'Port', text: 'The dev server uses port 9001', cwd: '/work' },
        ]
      },
    }
    const store = await makeStore({ distiller, consolidationEvery: 1 })
    const user = await store.save({ kind: 'fact', scope: 'project', title: 'Port', text: 'The dev server uses port 9000', cwd: '/work', source: 'user' })
    await store.recordSession(fakeSession('p1', '/work', 'Use port 9000 please', 'Noted'))
    const entries = await store.recent({ limit: 10 })
    const updated = entries.find(entry => entry.id === user.id)
    expect(updated?.text).toBe('The dev server uses port 9001')
    expect(updated?.source).toBe('user')
    expect(entries.some(entry => entry.kind !== 'episode' && entry.text.includes('9000') && entry.id !== user.id)).toBe(false)
    const searchOther = await store.search('port', { cwd: '/other' })
    expect(searchOther.some(entry => entry.cwd === '/work')).toBe(false)
  })
})
