/**
 * Derived harness profile for one local Ollama model. Pure classification over
 * model name, Ollama `/api/show` metadata, and host memory so the harness can
 * adapt context budget, tool policy, thinking, image budget, and action limits
 * without one hand-written config per model.
 * @module @mice-ai/mice-llm-ollama/model-profile
 */

import type { OllamaShow } from './client.ts'

/** Coarse parameter-size class. */
export type ModelSizeTier = 'tiny' | 'small' | 'medium' | 'large'

/** Coarse model purpose class. */
export type ModelCategory = 'coder' | 'agentic' | 'general' | 'reasoning' | 'multimodal' | 'tool-caller-extractor'

/** How the harness expects tool/structured output to be produced. */
export type ToolCallMode = 'native-template' | 'grammar-constrained' | 'prompted-json'

/** Complete model class/size/capability descriptor for harness adaptation. */
export interface ModelProfile {
  model: string
  sizeTier: ModelSizeTier
  parameterBillions: number | undefined
  category: ModelCategory
  capabilities: readonly string[]
  contextBudget: number
  toolCallMode: ToolCallMode
  maxToolCallsPerStep: number
  think: boolean
  imageMaxDimension: number
  imageMaxBytes: number
  /** Tools a tiny/extractor profile removes from the model-visible registry. */
  deniedTools: readonly string[]
  /** Human-readable profile summary for terminal transparency. */
  summary: string
}

/** Minimal host facts the profile derivation reads. */
export interface ModelProfileHardware {
  /** Total physical memory in gibibytes. */
  ramGB: number
  platform?: string
  arch?: string
}

const TINY_DENY = [
  'bash', 'pwsh', 'glob', 'grep', 'todo_write', 'web_search', 'web_fetch', 'read_image',
] as const

function parseBillions(model: string, show: OllamaShow | undefined): number | undefined {
  const details = show?.details as Record<string, unknown> | undefined
  const fromDetails = typeof details?.parameter_size === 'string'
    ? Number.parseFloat(details.parameter_size)
    : Number.NaN
  if (Number.isFinite(fromDetails) && fromDetails > 0) return fromDetails
  const match = /(?:^|[^a-z0-9])(\d+(?:\.\d+)?)b(?:$|[^a-z0-9])/iu.exec(model)
  if (match?.[1] !== undefined) {
    const value = Number.parseFloat(match[1])
    if (Number.isFinite(value) && value > 0) return value
  }
  return undefined
}

function sizeTierOf(billions: number | undefined): ModelSizeTier {
  if (billions === undefined) return 'small'
  if (billions < 4) return 'tiny'
  if (billions < 10) return 'small'
  if (billions < 26) return 'medium'
  return 'large'
}

function categoryOf(model: string, tier: ModelSizeTier, capabilities: readonly string[]): ModelCategory {
  const name = model.toLowerCase()
  if (/mimo|ornith|devstral|qwen3-coder|qwen2\.5-coder|qwen3\.5-coder|codestral/.test(name)) return 'agentic'
  if (/gemma4|gemma3|qwen3-vl|qwen2\.5-vl|llava|moondream|minicpm-v|translategemma|molmo|compat-ocr/.test(name)) return 'multimodal'
  if (/qwen4|qwq|compat-r1|magistral|phi4-reasoning|openthinker/.test(name)) return 'reasoning'
  if (/qwen3\.5|qwen3-coder|coder/.test(name)) return 'coder'
  if (/lfm3|nemotron-3-nano|smollm|tinyllama/.test(name) || tier === 'tiny') return 'tool-caller-extractor'
  if (capabilities.includes('vision') && !capabilities.includes('tools')) return 'multimodal'
  if (capabilities.includes('tools')) return 'agentic'
  return 'general'
}

function ramContextBudget(ramGB: number, tier: ModelSizeTier, parameterBillions: number | undefined): number {
  let base = 131072
  if (ramGB <= 8) base = parameterBillions !== undefined && parameterBillions <= 10 ? 16384 : 8192
  else if (ramGB <= 12) base = parameterBillions !== undefined && parameterBillions <= 5 ? 32768 : 16384
  else if (ramGB <= 16) base = parameterBillions !== undefined && parameterBillions <= 10 ? 32768 : 16384
  else if (ramGB <= 24) base = 32768
  else if (ramGB <= 32) base = 49152
  else if (ramGB <= 64) base = 65536
  return tier === 'tiny' ? Math.min(base, 16384) : base
}

function contextWindowFromShow(show: OllamaShow | undefined): number | undefined {
  const info = show?.model_info
  if (info === undefined) return undefined
  for (const [key, value] of Object.entries(info)) {
    if (key === 'context_length' || key.endsWith('.context_length')) {
      const parsed = typeof value === 'number' ? value : Number(value)
      if (Number.isInteger(parsed) && parsed > 0) return parsed
    }
  }
  return undefined
}

function imageBudgetFor(tier: ModelSizeTier): { dimension: number; bytes: number } {
  switch (tier) {
    case 'tiny': return { dimension: 768, bytes: 512 * 1024 }
    case 'small': return { dimension: 1024, bytes: 768 * 1024 }
    case 'medium': return { dimension: 1280, bytes: 1024 * 1024 }
    case 'large': return { dimension: 1536, bytes: 1536 * 1024 }
  }
}

/**
 * Derive one harness profile from local model metadata and host memory.
 * @param model - Ollama model tag.
 * @param show - optional `/api/show` metadata; missing metadata yields safe defaults.
 * @param hardware - host memory facts.
 * @param options - optional explicit overrides (configured context floor/ceiling and required tool calls).
 * @returns the derived profile consumed by the adapter and CLI inspection.
 */
export function deriveModelProfile(
  model: string,
  show: OllamaShow | undefined,
  hardware: ModelProfileHardware,
  options: { contextWindow?: number; maxToolCallsPerStep?: number; think?: boolean } = {},
): ModelProfile {
  const capabilities = show?.capabilities === undefined ? [] : [...show.capabilities]
  const parameterBillions = parseBillions(model, show)
  const sizeTier = sizeTierOf(parameterBillions)
  const category = categoryOf(model, sizeTier, capabilities)
  const reportedContext = contextWindowFromShow(show)
  const fallbackContext = options.contextWindow ?? 32768
  const rawContext = reportedContext ?? fallbackContext
  const contextBudget = Math.max(2048, Math.min(rawContext, ramContextBudget(hardware.ramGB, sizeTier, parameterBillions)))
  const hasTools = capabilities.includes('tools')
  const hasVision = capabilities.includes('vision')
  let toolCallMode: ToolCallMode = 'prompted-json'
  if (hasTools) toolCallMode = 'native-template'
  else if (category === 'tool-caller-extractor' || sizeTier === 'tiny') toolCallMode = 'grammar-constrained'
  const think = options.think ?? (capabilities.includes('thinking') && (category === 'reasoning' || sizeTier === 'large'))
  const maxToolCallsPerStep = options.maxToolCallsPerStep ?? 1
  const image = imageBudgetFor(sizeTier)
  let deniedTools: string[] = []
  if (sizeTier === 'tiny' || category === 'tool-caller-extractor') deniedTools = [...TINY_DENY]
  else if (!hasVision) deniedTools = ['read_image']
  const summary = `${sizeTier} ${category} · ctx ${contextBudget} · ${toolCallMode} · tools ${hasTools ? 'yes' : 'no'} · vision ${hasVision ? 'yes' : 'no'} · thinking ${think ? 'on' : 'off'}`
  return {
    model,
    sizeTier,
    parameterBillions,
    category,
    capabilities,
    contextBudget,
    toolCallMode,
    maxToolCallsPerStep,
    think,
    imageMaxDimension: image.dimension,
    imageMaxBytes: image.bytes,
    deniedTools,
    summary,
  }
}
