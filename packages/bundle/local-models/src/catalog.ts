/**
 * Versioned local Ollama model catalog used for hardware-aware recommendations.
 * Sizes and context windows reflect the Ollama library listings at the time
 * of this release; current installed state always comes from the local Ollama
 * API. This catalog never triggers a download.
 * @module @deepseek-ai/dsh-local-models/catalog
 */

/** One curated Ollama model choice. */
export interface LocalModelSpec {
  /** Ollama tag to pull. */
  tag: string
  /** Human-readable family name. */
  family: string
  /** Upper bound of the Ollama download size in gigabytes. */
  sizeGB: number
  /** Ollama listing context window. */
  contextWindow: number
  /** Capabilities reported by the Ollama model page. */
  capabilities: readonly ('tools' | 'thinking' | 'vision' | 'audio')[]
  /** Fit floor: below this total system RAM the model is not suggested. */
  minRamGB: number
  /** RAM at or above which the model is comfortable rather than tight. */
  comfortableRamGB: number
  /** Tasks the model is suited for. */
  tasks: readonly string[]
  /** Concise selection guidance. */
  note: string
}

/** Curated local model choices ordered by general recommendation priority. */
export const LOCAL_MODEL_CATALOG: readonly LocalModelSpec[] = [
  {
    tag: 'mimo-v2.6:9b', family: 'MiMo-V2.6 Distill Qwen 9B', sizeGB: 8.7, contextWindow: 262144,
    capabilities: ['vision', 'tools', 'thinking'], minRamGB: 12, comfortableRamGB: 16,
    tasks: ['coding', 'agents', 'vision'],
    note: 'Best default coding/agent 9B; Qwen3.5-9B fine-tune with stronger agent benchmarks',
  },
  {
    tag: 'ornith-1.5:9b', family: 'Ornith 1.5 9B', sizeGB: 6.6, contextWindow: 262144,
    capabilities: ['vision', 'tools', 'thinking'], minRamGB: 12, comfortableRamGB: 16,
    tasks: ['coding', 'agents', 'vision'],
    note: 'Agentic coding alternative; A/B against MiMo',
  },
  {
    tag: 'qwen3.5:9b', family: 'Qwen3.5 9B', sizeGB: 7.6, contextWindow: 262144,
    capabilities: ['vision', 'tools', 'thinking'], minRamGB: 12, comfortableRamGB: 16,
    tasks: ['general', 'coding', 'agents', 'vision'],
    note: 'General baseline/all-rounder',
  },
  {
    tag: 'gemma4:12b', family: 'Gemma 4 12B', sizeGB: 8.0, contextWindow: 262144,
    capabilities: ['vision', 'tools', 'thinking'], minRamGB: 12, comfortableRamGB: 16,
    tasks: ['vision', 'documents', 'general'],
    note: 'Multimodal, screenshots, document and image work',
  },
  {
    tag: 'qwen3.5:4b', family: 'Qwen3.5 4B', sizeGB: 4.0, contextWindow: 262144,
    capabilities: ['vision', 'tools', 'thinking'], minRamGB: 8, comfortableRamGB: 16,
    tasks: ['coding', 'fast', 'vision'],
    note: 'Fast/light coding and small edits',
  },
  {
    tag: 'qwen3.5:2b', family: 'Qwen3.5 2B', sizeGB: 3.1, contextWindow: 262144,
    capabilities: ['vision', 'tools', 'thinking'], minRamGB: 8, comfortableRamGB: 16,
    tasks: ['fast', 'tiny', 'general', 'vision'],
    note: 'Lightweight multimodal fallback for 8 GB class machines',
  },
  {
    tag: 'nemotron-3-nano:4b', family: 'Nemotron 3 Nano 4B', sizeGB: 2.9, contextWindow: 262144,
    capabilities: ['tools', 'thinking'], minRamGB: 8, comfortableRamGB: 16,
    tasks: ['tiny', 'agents', 'tools'],
    note: 'Tiny text-only agentic model',
  },
  {
    tag: 'lfm3:1.7b', family: 'LFM3 1.7B', sizeGB: 1.7, contextWindow: 262144,
    capabilities: ['tools', 'thinking'], minRamGB: 8, comfortableRamGB: 16,
    tasks: ['tiny', 'tools', 'structured'],
    note: 'Ultra-light tool calling; not for agentic coding or long reasoning',
  },
  {
    tag: 'gemma4:26b', family: 'Gemma 4 26B A4B', sizeGB: 19, contextWindow: 262144,
    capabilities: ['vision', 'tools', 'thinking'], minRamGB: 24, comfortableRamGB: 32,
    tasks: ['vision', 'documents', 'quality'],
    note: 'Higher quality multimodal MoE on 32 GB+ machines',
  },
  {
    tag: 'qwen3.5:27b', family: 'Qwen3.5 27B', sizeGB: 20, contextWindow: 262144,
    capabilities: ['vision', 'tools', 'thinking'], minRamGB: 24, comfortableRamGB: 32,
    tasks: ['coding', 'agents', 'quality'],
    note: 'Higher quality 27B when RAM allows',
  },
  {
    tag: 'qwen4:35b-a3b', family: 'Qwen4 35B A3B', sizeGB: 37, contextWindow: 1048576,
    capabilities: ['vision', 'tools', 'thinking'], minRamGB: 48, comfortableRamGB: 64,
    tasks: ['coding', 'agents', 'quality', 'long-context'],
    note: 'Large MoE with 3B active parameters on 64 GB+ machines',
  },
]

/** Memory-fit verdict for one catalog model on one machine. */
export type ModelFit = 'comfortable' | 'tight' | 'too-large'

/** Hardware facts used for local model recommendations. */
export interface LocalHardware {
  /** Total physical memory in gibibytes, rounded. */
  ramGB: number
  /** Available space on the volume holding the Harness home, in gigabytes. */
  freeDiskGB: number | undefined
  /** Runtime platform name. */
  platform: string
  /** Runtime CPU architecture. */
  arch: string
}

/**
 * Compute the fit of one model for total system memory.
 * @param spec - model RAM requirements.
 * @param ramGB - total system memory in gibibytes.
 * @returns whether the model is too large, tight, or comfortable.
 */
export function modelFit(spec: Pick<LocalModelSpec, 'minRamGB' | 'comfortableRamGB'>, ramGB: number): ModelFit {
  if (ramGB < spec.minRamGB) return 'too-large'
  return ramGB >= spec.comfortableRamGB ? 'comfortable' : 'tight'
}

/**
 * Free disk space required to download one model with working headroom.
 * @param sizeGB - model download size in gigabytes.
 * @returns required free gigabytes.
 */
export function requiredFreeGB(sizeGB: number): number {
  return Math.round((sizeGB * 1.1 + 1) * 10) / 10
}

/**
 * Whether available disk space can hold one model download safely.
 * @param sizeGB - model download size in gigabytes.
 * @param freeDiskGB - available free space in gigabytes.
 * @returns whether enough space is available, or `true` when disk size is unknown.
 */
export function hasDiskSpace(sizeGB: number, freeDiskGB: number | undefined): boolean {
  return freeDiskGB === undefined || freeDiskGB >= requiredFreeGB(sizeGB)
}
