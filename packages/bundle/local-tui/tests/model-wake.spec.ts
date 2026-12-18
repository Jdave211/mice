import { afterEach, describe, expect, it, vi } from 'vitest'
import { createModelWakeFromEnv, ollamaModelMatches } from '../src/model-wake.ts'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('Ollama model wake probe', () => {
  it('matches implicit latest tags and exact model names', () => {
    expect(ollamaModelMatches('qwen3.5:4b', 'qwen3.5:4b')).toBe(true)
    expect(ollamaModelMatches('qwen3.5', 'qwen3.5:latest')).toBe(true)
    expect(ollamaModelMatches('qwen3.5:latest', 'qwen3.5')).toBe(true)
    expect(ollamaModelMatches('qwen3.5:4b', 'qwen3.5:9b')).toBe(false)
    expect(ollamaModelMatches('', 'qwen3.5:4b')).toBe(false)
  })

  it('reports awake, cold, and unknown states from /api/ps', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ models: [{ name: 'qwen3.5:4b', model: 'qwen3.5:4b' }] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ models: [{ name: 'other:1b' }] }), { status: 200 }))
      .mockResolvedValueOnce(new Response('nope', { status: 500 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ models: 'bad' }), { status: 200 }))
      .mockRejectedValueOnce(new Error('offline'))
    vi.stubGlobal('fetch', fetchMock)
    const probe = createModelWakeFromEnv({ MICE_OLLAMA_URL: 'http://127.0.0.1:11434/' })
    expect(await probe.isAwake('qwen3.5:4b')).toBe(true)
    expect(await probe.isAwake('qwen3.5:4b')).toBe(false)
    expect(await probe.isAwake('qwen3.5:4b')).toBeUndefined()
    expect(await probe.isAwake('qwen3.5:4b')).toBeUndefined()
    expect(await probe.isAwake('qwen3.5:4b')).toBeUndefined()
    expect(fetchMock.mock.calls[0]?.[0]).toBe('http://127.0.0.1:11434/api/ps')
  })
})
