/**
 * Local Ollama wake-up probe for the Mice terminal. Queries `/api/ps` to tell
 * whether the selected model is already loaded in memory so the UI can show a
 * separate "Waking …" phase instead of counting model load time as thinking.
 * @module @deepseek-ai/dsh-local-tui/model-wake
 */

/** Probe result: loaded, cold, or unknown when Ollama cannot be queried. */
export type ModelWakeState = 'awake' | 'cold' | 'unknown'

/** Probe that checks whether a model is loaded in the local Ollama server. */
export interface ModelWakeProbe {
  /** Check whether `model` is currently loaded. */
  isAwake(model: string): Promise<boolean | undefined>
}

/** Options for {@link createOllamaModelWake}. */
export interface OllamaModelWakeOptions {
  /** Ollama root without `/api`, for example `http://127.0.0.1:11434`. */
  readonly baseURL: string
  /** Per-probe timeout in milliseconds; defaults to 1500. */
  readonly timeoutMs?: number
}

function normalizeBaseURL(url: string): string {
  return url.replace(/\/+$/u, '').replace(/\/api$/u, '')
}

/**
 * Compare a selected Ollama model tag with one `/api/ps` entry name, allowing
 * implicit `:latest` tags and exact tagged matches.
 * @param selected - selected model tag.
 * @param loaded - loaded model name from `/api/ps`.
 * @returns whether the loaded entry serves the selected model.
 */
export function ollamaModelMatches(selected: string, loaded: string): boolean {
  const left = selected.trim()
  const right = loaded.trim()
  if (left === right) return true
  if (left === '' || right === '') return false
  const leftHasTag = left.includes(':')
  const rightHasTag = right.includes(':')
  if (!leftHasTag && rightHasTag) return right === `${left}:latest`
  if (leftHasTag && !rightHasTag) return left === `${right}:latest`
  return false
}

/**
 * Create an Ollama `/api/ps` wake probe.
 * @param options - Ollama base URL and optional probe timeout.
 * @returns probe resolving true when loaded, false when cold, or undefined when unknown.
 */
export function createOllamaModelWake(options: OllamaModelWakeOptions): ModelWakeProbe {
  const baseURL = normalizeBaseURL(options.baseURL)
  const timeoutMs = options.timeoutMs ?? 1500
  return {
    async isAwake(model: string): Promise<boolean | undefined> {
      try {
        const response = await fetch(`${baseURL}/api/ps`, {
          headers: { accept: 'application/json' },
          signal: AbortSignal.timeout(timeoutMs),
        })
        if (!response.ok) return undefined
        const payload = await response.json() as { models?: unknown }
        if (!Array.isArray(payload.models)) return undefined
        return payload.models.some((entry) => {
          if (typeof entry !== 'object' || entry === null) return false
          const record = entry as { name?: unknown; model?: unknown }
          const candidates = [record.name, record.model].filter((value): value is string => typeof value === 'string')
          return candidates.some(candidate => ollamaModelMatches(model, candidate))
        })
      } catch (_ollamaPSUnavailable) {
        return undefined
      }
    },
  }
}

/**
 * Build a wake probe from Mice environment variables.
 * @param env - process environment containing Ollama endpoint variables.
 * @returns an Ollama wake probe.
 */
export function createModelWakeFromEnv(env: NodeJS.ProcessEnv = process.env): ModelWakeProbe {
  const baseURL = env.MICE_OLLAMA_URL
    ?? env.DSH_OLLAMA_URL
    ?? env.MICE_LOCAL_BASE_URL
    ?? env.DSH_LOCAL_BASE_URL
    ?? 'http://127.0.0.1:11434'
  return createOllamaModelWake({ baseURL })
}
