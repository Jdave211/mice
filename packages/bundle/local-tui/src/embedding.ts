/**
 * Optional local embedding provider for Mice memory. Calls the local Ollama
 * `/api/embed` endpoint with the configured embedding model and never downloads
 * a model; a missing or failed embedding model leaves memory on FTS5 fallback.
 * @module @deepseek-ai/dsh-local-tui/embedding
 */

/** Embedding provider used by the hybrid local memory store. */
export interface EmbeddingProvider {
  /** Configured local model tag. */
  readonly model: string
  /** Whether the provider is still usable after any observed model error. */
  readonly available: boolean
  /** Human-readable last failure when embedding is disabled. */
  readonly lastError: string | undefined
  /** Embed one or more strings into equal-length vectors. */
  embed(texts: readonly string[]): Promise<readonly Float32Array[]>
}

/** Options for {@link OllamaEmbeddingProvider}. */
export interface OllamaEmbeddingOptions {
  /** Ollama root without `/api`, for example `http://127.0.0.1:11434`. */
  readonly baseURL: string
  /** Installed Ollama embedding model tag, for example `nomic-embed-text`. */
  readonly model: string
  /** Per-request timeout in milliseconds; defaults to 20000. */
  readonly timeoutMs?: number
}

function normalizeBaseURL(url: string): string {
  return url.replace(/\/+$/u, '').replace(/\/api$/u, '')
}

function vectorFrom(value: unknown): Float32Array {
  if (!Array.isArray(value) || value.length === 0) throw new Error('embedding response contained no vector')
  const numbers = value.map((entry) => {
    if (typeof entry !== 'number' || !Number.isFinite(entry)) throw new Error('embedding vector contains a non-numeric value')
    return entry
  })
  return Float32Array.from(numbers)
}

async function responseError(response: Response): Promise<Error> {
  const payload = await response.json().catch(() => undefined) as { error?: unknown } | undefined
  const message = typeof payload?.error === 'string' ? payload.error : `Ollama embedding request failed with HTTP ${response.status}`
  return new Error(message)
}

/** Local Ollama embedding client with `/api/embeddings` compatibility fallback. */
export class OllamaEmbeddingProvider implements EmbeddingProvider {
  readonly model: string
  private readonly baseURL: string
  private readonly timeoutMs: number
  private disabledReason: string | undefined

  constructor(options: OllamaEmbeddingOptions) {
    const model = options.model.trim()
    if (model === '') throw new Error('MICE_EMBED_MODEL must not be blank')
    this.baseURL = normalizeBaseURL(options.baseURL)
    this.model = model
    this.timeoutMs = options.timeoutMs ?? 20_000
  }

  get available(): boolean {
    return this.disabledReason === undefined
  }

  get lastError(): string | undefined {
    return this.disabledReason
  }

  private async request(path: string, body: Record<string, unknown>): Promise<Response> {
    const response = await fetch(`${this.baseURL}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ model: this.model, ...body }),
      signal: AbortSignal.timeout(this.timeoutMs),
    })
    return response
  }

  async embed(texts: readonly string[]): Promise<readonly Float32Array[]> {
    if (texts.length === 0) return []
    if (!this.available) throw new Error(`embedding model "${this.model}" is unavailable: ${this.disabledReason}`)
    let primaryError: Error | undefined
    try {
      const response = await this.request('/api/embed', { input: [...texts] })
      if (response.ok) {
        const payload = await response.json() as { embeddings?: unknown }
        if (!Array.isArray(payload.embeddings) || payload.embeddings.length !== texts.length) {
          throw new Error('Ollama /api/embed returned an unexpected embedding count')
        }
        return payload.embeddings.map(vectorFrom)
      }
      const error = await responseError(response)
      if (/model.*(?:not found|does not exist)|pull model/i.test(error.message)) {
        this.disabledReason = error.message
        throw error
      }
      if (response.status !== 404 && response.status !== 405) throw error
      primaryError = error
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error)
      if (/model.*(?:not found|does not exist)|pull model/i.test(message)) {
        this.disabledReason = message
        throw error instanceof Error ? error : new Error(message)
      }
      if (!/HTTP (?:404|405)|404|405/u.test(message)) throw error instanceof Error ? error : new Error(message)
      primaryError = error instanceof Error ? error : new Error(message)
    }
    void primaryError
    try {
      const vectors: Float32Array[] = []
      for (const text of texts) {
        const response = await this.request('/api/embeddings', { prompt: text })
        if (!response.ok) {
          const error = await responseError(response)
          if (/model.*(?:not found|does not exist)|pull model/i.test(error.message) || response.status === 404) {
            this.disabledReason = error.message
          }
          throw error
        }
        const payload = await response.json() as { embedding?: unknown }
        vectors.push(vectorFrom(payload.embedding))
      }
      return vectors
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error)
      const modelMissing = /model.*(?:not found|does not exist)|pull model/i.test(message)
      const endpointMissing = /HTTP 404/u.test(message) || /ECONNREFUSED|fetch failed/iu.test(message)
      if (modelMissing || endpointMissing) {
        this.disabledReason = message
      }
      throw error instanceof Error ? error : new Error(message)
    }
  }
}

/**
 * Compute cosine similarity between two vectors; zero vectors score 0.
 * @param left - first vector.
 * @param right - second vector.
 * @returns similarity in [-1, 1].
 */
export function cosineSimilarity(left: Float32Array, right: Float32Array): number {
  const length = Math.min(left.length, right.length)
  if (length === 0) return 0
  let dot = 0
  let leftNorm = 0
  let rightNorm = 0
  for (let index = 0; index < length; index += 1) {
    const a = left[index] ?? 0
    const b = right[index] ?? 0
    dot += a * b
    leftNorm += a * a
    rightNorm += b * b
  }
  if (leftNorm === 0 || rightNorm === 0) return 0
  return dot / Math.sqrt(leftNorm * rightNorm)
}

/**
 * Encode a float vector as a binary SQLite blob.
 * @param vector - float vector to encode.
 * @returns copied little-endian float bytes.
 */
export function encodeVector(vector: Float32Array): Uint8Array {
  const copy = new Float32Array(vector)
  return Uint8Array.from(new Uint8Array(copy.buffer, copy.byteOffset, copy.byteLength))
}

/**
 * Decode a SQLite blob into a float vector.
 * @param blob - stored float bytes.
 * @returns decoded float vector.
 */
export function decodeVector(blob: Uint8Array): Float32Array {
  const copy = new Uint8Array(blob.byteLength)
  copy.set(blob)
  const length = Math.floor(copy.byteLength / 4)
  return new Float32Array(copy.buffer, 0, length)
}

/**
 * Read an optional embedding provider configuration from the environment.
 * @param env - environment variables to read.
 * @returns configured provider, or undefined when no embedding model is set.
 */
export function createEmbeddingFromEnv(env: NodeJS.ProcessEnv = process.env): OllamaEmbeddingProvider | undefined {
  const model = (env.MICE_EMBED_MODEL ?? env.DSH_EMBED_MODEL ?? '').trim()
  if (model === '') return undefined
  const baseURL = env.MICE_OLLAMA_URL
    ?? env.DSH_OLLAMA_URL
    ?? env.MICE_LOCAL_BASE_URL
    ?? env.DSH_LOCAL_BASE_URL
    ?? 'http://127.0.0.1:11434'
  return new OllamaEmbeddingProvider({ baseURL, model })
}
