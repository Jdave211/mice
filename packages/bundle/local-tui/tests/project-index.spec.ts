import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { EmbeddingProvider } from '../src/embedding.ts'
import { createProjectIndexTool, ProjectIndex } from '../src/project-index.ts'

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
})

async function tempDir(prefix: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), prefix))
  cleanups.push(async () => { await rm(root, { recursive: true, force: true }) })
  return root
}

describe('ProjectIndex', () => {
  it('indexes workspace text incrementally, ignores binary/ignored paths, and returns cited chunks', async () => {
    const cwd = await tempDir('mice-project-')
    const indexRoot = await tempDir('mice-project-index-')
    await mkdir(join(cwd, 'src'), { recursive: true })
    await mkdir(join(cwd, 'docs'), { recursive: true })
    await mkdir(join(cwd, 'node_modules', 'pkg'), { recursive: true })
    await writeFile(join(cwd, 'src', 'app.ts'), 'export function addNote(text: string) {\n  return notes.push(text)\n}\n// unique-alpha-token\n')
    await writeFile(join(cwd, 'notes.md'), '# Guide\n\nLearn about portfolio rebalancing and unique-beta-token.\n')
    await writeFile(join(cwd, 'node_modules', 'pkg', 'index.js'), 'unique-gamma-token should be ignored\n')
    await writeFile(join(cwd, 'ignored.bin'), '\u0000unique-delta-token\u0000')
    await writeFile(join(cwd, 'empty.md'), '')
    const index = new ProjectIndex(indexRoot)
    const hits = await index.search('unique-alpha-token', cwd)
    expect(hits.length).toBeGreaterThanOrEqual(1)
    expect(hits[0]).toMatchObject({ path: 'src/app.ts', startLine: 1, endLine: 4 })
    expect(hits[0]?.snippet).toContain('addNote')
    expect((await index.search('unique-gamma-token', cwd))).toEqual([])
    expect((await index.search('unique-delta-token', cwd))).toEqual([])
    expect((await index.search('   ', cwd))).toEqual([])
    expect((await index.search('unique-beta-token', cwd, { limit: 1 }))[0]?.path).toBe('notes.md')

    await writeFile(join(cwd, 'src', 'app.ts'), 'export function replaceToken() {\n  return "unique-omega-token"\n}\n')
    expect(await index.search('unique-alpha-token', cwd)).toEqual([])
    expect((await index.search('unique-omega-token', cwd))[0]?.path).toBe('src/app.ts')

    const tool = createProjectIndexTool(index)
    expect(tool.name).toBe('project_search')
    expect(tool.presentCall?.({ query: 'omega' })?.title).toContain('project_search omega')
    const exec = { agent: { session: { header: { cwd } } } } as never
    const text = String(await tool.execute?.({ query: 'unique-omega-token', limit: 2 }, exec))
    expect(text).toContain('src/app.ts:1-3')
    expect(text).toContain('cite path:line-range')
    expect(String(await tool.execute?.({ query: 'no-such-token-zzz' }, exec))).toContain('No matching indexed workspace chunks')
  })

  it('uses optional local embeddings when available and degrades to FTS5 on failures', async () => {
    const cwd = await tempDir('mice-project-embed-')
    const indexRoot = await tempDir('mice-project-index-')
    await writeFile(join(cwd, 'notes.md'), '# Notes\n\nConceptual orbit vector match for chickens.\n')
    let embedCalls = 0
    const provider: EmbeddingProvider = {
      model: 'fake-embed',
      available: true,
      lastError: undefined,
      async embed(texts) {
        embedCalls += 1
        return texts.map(text => Float32Array.from(text.includes('orbit') || text.includes('semantic query') ? [1, 0, 0] : [0, 1, 0]))
      },
    }
    const index = new ProjectIndex(indexRoot, { embedding: provider })
    const semantic = await index.search('semantic query without lexical overlap', cwd)
    expect(embedCalls).toBeGreaterThanOrEqual(2)
    expect(semantic[0]?.path).toBe('notes.md')
    expect(semantic[0]?.score).toBeGreaterThan(0)
    const mixed = await index.search('orbit', cwd)
    expect(mixed[0]?.path).toBe('notes.md')

    const failing: EmbeddingProvider = {
      model: 'broken-embed',
      available: true,
      lastError: undefined,
      async embed() { throw new Error('embed unavailable') },
    }
    const fallback = new ProjectIndex(indexRoot, { embedding: failing })
    expect((await fallback.search('chickens', cwd))[0]?.path).toBe('notes.md')
    const unavailable: EmbeddingProvider = {
      model: 'missing-embed',
      available: false,
      lastError: 'not installed',
      async embed() { throw new Error('should not run') },
    }
    expect((await new ProjectIndex(indexRoot, { embedding: unavailable }).search('chickens', cwd))[0]?.path).toBe('notes.md')
  })
})
