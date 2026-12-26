import { mkdirSync, mkdtempSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanupOrphanedOllamaBlobs } from '../src/ollama-blobs.ts'

const digest = (char: string): string => `sha256:${char.repeat(64)}`
const blobName = (char: string): string => `sha256-${char.repeat(64)}`

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('Ollama orphaned blob cleanup', () => {
  it('removes only unreferenced blobs matching the digest filter and reports freed bytes', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mice-ollama-blobs-'))
    try {
      const models = join(dir, 'models')
      const manifests = join(models, 'manifests', 'registry.ollama.ai', 'library', 'demo')
      const blobs = join(models, 'blobs')
      mkdirSync(manifests, { recursive: true })
      mkdirSync(blobs, { recursive: true })
      writeFileSync(join(manifests, 'Q4_K_M'), JSON.stringify({
        config: { digest: digest('a') },
        layers: [{ digest: digest('a'), size: 10 }],
      }))
      writeFileSync(join(blobs, blobName('a')), Buffer.alloc(10))
      writeFileSync(join(blobs, blobName('b')), Buffer.alloc(1000))
      writeFileSync(join(blobs, `${blobName('b')}-partial`), Buffer.alloc(500))
      writeFileSync(join(blobs, `${blobName('b')}-partial-0`), 'state')
      writeFileSync(join(blobs, blobName('c')), Buffer.alloc(7))
      writeFileSync(join(blobs, 'notes.txt'), 'keep')
      const result = await cleanupOrphanedOllamaBlobs({
        modelsDir: models,
        digests: new Set([digest('a'), digest('b'), 'not-a-digest']),
      })
      expect(result.removedFiles).toBe(3)
      expect(result.freedBytes).toBe(1505)
      expect(result.removedPaths).toHaveLength(3)
      expect(() => statSync(join(blobs, blobName('a')))).not.toThrow()
      expect(() => statSync(join(blobs, blobName('b')))).toThrow()
      expect(() => statSync(join(blobs, `${blobName('b')}-partial`))).toThrow()
      expect(() => statSync(join(blobs, `${blobName('b')}-partial-0`))).toThrow()
      expect(() => statSync(join(blobs, blobName('c')))).not.toThrow()
      expect(() => statSync(join(blobs, 'notes.txt'))).not.toThrow()

      const emptyFilter = await cleanupOrphanedOllamaBlobs({ modelsDir: models, digests: new Set(['invalid']) })
      expect(emptyFilter).toEqual({ removedFiles: 0, freedBytes: 0, removedPaths: [] })

      const tooNew = await cleanupOrphanedOllamaBlobs({ modelsDir: models, minAgeMs: 60_000 })
      expect(tooNew.removedFiles).toBe(0)
      const old = new Date(0)
      utimesSync(join(blobs, blobName('c')), old, old)
      const all = await cleanupOrphanedOllamaBlobs({ modelsDir: models, minAgeMs: 60_000 })
      expect(all.removedFiles).toBe(1)
      expect(all.removedPaths).toEqual([join(blobs, blobName('c'))])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('uses OLLAMA_MODELS and exits without deleting when manifests or blobs are absent', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mice-ollama-blobs-missing-'))
    try {
      const missingManifests = join(dir, 'missing-manifests')
      const blobs = join(missingManifests, 'blobs')
      mkdirSync(blobs, { recursive: true })
      writeFileSync(join(blobs, blobName('d')), Buffer.alloc(3))
      vi.stubEnv('OLLAMA_MODELS', missingManifests)
      expect(await cleanupOrphanedOllamaBlobs()).toEqual({ removedFiles: 0, freedBytes: 0, removedPaths: [] })
      expect(() => statSync(join(blobs, blobName('d')))).not.toThrow()

      const missingBlobs = join(dir, 'missing-blobs')
      mkdirSync(join(missingBlobs, 'manifests'), { recursive: true })
      expect(await cleanupOrphanedOllamaBlobs({ modelsDir: missingBlobs })).toEqual({
        removedFiles: 0,
        freedBytes: 0,
        removedPaths: [],
      })

      const corrupt = join(dir, 'corrupt')
      mkdirSync(join(corrupt, 'manifests', 'registry'), { recursive: true })
      writeFileSync(join(corrupt, 'manifests', 'registry', 'bad'), '{not json')
      mkdirSync(join(corrupt, 'blobs'), { recursive: true })
      await expect(cleanupOrphanedOllamaBlobs({ modelsDir: corrupt })).rejects.toThrow()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
