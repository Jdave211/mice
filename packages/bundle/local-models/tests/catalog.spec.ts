import { describe, expect, it } from 'vitest'
import { LOCAL_MODEL_CATALOG, hasDiskSpace, modelFit, requiredFreeGB } from '../src/catalog.ts'

describe('local model catalog', () => {
  it('classifies model fit from RAM floors', () => {
    const spec = { minRamGB: 12, comfortableRamGB: 16 }
    expect(modelFit(spec, 8)).toBe('too-large')
    expect(modelFit(spec, 12)).toBe('tight')
    expect(modelFit(spec, 16)).toBe('comfortable')
  })

  it('requires model-size headroom on disk', () => {
    expect(requiredFreeGB(8)).toBe(9.8)
    expect(hasDiskSpace(8, undefined)).toBe(true)
    expect(hasDiskSpace(8, 10)).toBe(true)
    expect(hasDiskSpace(8, 9)).toBe(false)
  })

  it('offers 9B coding defaults that fit 16 GB class machines', () => {
    expect(LOCAL_MODEL_CATALOG.find(spec => spec.tag === 'mimo-v2.6:9b')).toMatchObject({
      capabilities: ['vision', 'tools', 'thinking'],
      tasks: expect.arrayContaining(['coding', 'agents']),
    })
    expect(LOCAL_MODEL_CATALOG.some(spec => spec.tag === 'qwen3.5:2b' && modelFit(spec, 8) !== 'too-large')).toBe(true)
  })
})
