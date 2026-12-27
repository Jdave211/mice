import { describe, expect, it } from 'vitest'
import { deriveModelProfile } from '@mice-ai/mice-llm-ollama'

describe('deriveModelProfile', () => {
  it('classifies 9B coding models as small coder/agentic with one tool call and no thinking', () => {
    const show = { capabilities: ['completion', 'tools', 'vision', 'thinking'], model_info: { 'qwen3.context_length': 262144 }, details: { parameter_size: '9B' } }
    const profile = deriveModelProfile('mimo-v2.6:9b', show, { ramGB: 16 })
    expect(profile).toMatchObject({
      sizeTier: 'small', category: 'agentic', contextBudget: 32768, toolCallMode: 'native-template',
      maxToolCallsPerStep: 1, think: false, deniedTools: [],
    })
    expect(profile.imageMaxDimension).toBe(1024)
  })


  it('allows a 32k context budget for models up to 10B on a 16 GB host', () => {
    const show = { capabilities: ['completion', 'tools', 'vision', 'thinking'], model_info: { 'qwen3_5.context_length': 262144 }, details: { parameter_size: '4.5B' } }
    const profile = deriveModelProfile('qwen3.5:4b', show, { ramGB: 16 })
    expect(profile.contextBudget).toBe(32768)
    expect(deriveModelProfile('mid:11b', { capabilities: ['tools'], details: { parameter_size: '11B' } }, { ramGB: 16 }).contextBudget).toBe(16384)
  })

  it('restricts tiny text-only tool-caller/extractor models', () => {
    const profile = deriveModelProfile('lfm3:1.7b', { capabilities: ['tools', 'thinking'] }, { ramGB: 8 })
    expect(profile).toMatchObject({
      sizeTier: 'tiny', category: 'tool-caller-extractor', contextBudget: 16384,
      toolCallMode: 'native-template', deniedTools: expect.arrayContaining(['bash', 'web_search', 'todo_write']),
    })
  })

  it('enables thinking for reasoning models and scales context with RAM', () => {
    const show = { capabilities: ['tools', 'thinking'], model_info: { context_length: 1048576 } }
    const profile = deriveModelProfile('qwen4:35b-a3b', show, { ramGB: 64 })
    expect(profile).toMatchObject({ sizeTier: 'large', category: 'reasoning', contextBudget: 65536, think: true })
    expect(profile.imageMaxBytes).toBe(1536 * 1024)
  })

  it('clamps context to model metadata and denies image reads without vision', () => {
    const show = { capabilities: ['completion', 'tools'], model_info: { 'llama.context_length': 4096 } }
    const profile = deriveModelProfile('qwen3.5:4b', show, { ramGB: 16 }, { contextWindow: 32768 })
    expect(profile.contextBudget).toBe(4096)
    expect(profile.deniedTools).toEqual(['read_image'])
    expect(profile.toolCallMode).toBe('native-template')
  })

  it('chooses grammar-constrained mode for tiny models without native tools', () => {
    const profile = deriveModelProfile('unknown:1b', { capabilities: [] }, { ramGB: 8 })
    expect(profile.toolCallMode).toBe('grammar-constrained')
    expect(profile.contextBudget).toBe(16384)
  })

  it('keeps 8 GB hosts usable for recommended small models without inflating larger ones', () => {
    const show = { capabilities: ['completion', 'tools'], details: { parameter_size: '4B' }, model_info: { context_length: 262144 } }
    expect(deriveModelProfile('qwen3.5:4b', show, { ramGB: 8 }).contextBudget).toBe(16384)
    expect(deriveModelProfile('qwen3.5:9b', { capabilities: ['tools'], details: { parameter_size: '9B' } }, { ramGB: 8 }).contextBudget).toBe(16384)
    expect(deriveModelProfile('qwen4:14b', { capabilities: ['tools'], details: { parameter_size: '14B' } }, { ramGB: 8 }).contextBudget).toBe(8192)
    expect(deriveModelProfile('qwen3.5:4b', { capabilities: ['tools'], details: { parameter_size: '4B' } }, { ramGB: 12 }).contextBudget).toBe(32768)
  })
})
