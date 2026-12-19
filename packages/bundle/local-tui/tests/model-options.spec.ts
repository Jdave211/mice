import { describe, expect, it } from 'vitest'
import { DOWNLOADABLE_MODEL_OPTIONS } from '../src/model-options.ts'

describe('downloadable model options', () => {
  it('lists unique Ollama tags with usable metadata and download guidance', () => {
    const tags = DOWNLOADABLE_MODEL_OPTIONS.map(option => option.tag)
    expect(new Set(tags).size).toBe(tags.length)
    expect(tags.length).toBeGreaterThanOrEqual(8)
    expect(tags).toContain('qwen3.5:4b')
    for (const option of DOWNLOADABLE_MODEL_OPTIONS) {
      expect(option.tag).toMatch(/^[a-z0-9.-]+:[a-z0-9._-]+$/u)
      expect(option.sizeGB).toBeGreaterThan(0)
      expect(Number.isInteger(option.contextWindow)).toBe(true)
      expect(option.capabilities.length).toBeGreaterThan(0)
      expect(option.note.length).toBeGreaterThan(0)
    }
  })
})
