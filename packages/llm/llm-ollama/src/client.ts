/**
 * Minimal client for the local Ollama HTTP API (`/api/tags`, `/api/show`,
 * `/api/pull`, `/api/chat`). It talks only to the configured localhost/LAN
 * endpoint and sends no credential.
 * @module @mice-ai/mice-llm-ollama/client
 */

import { attributionHeaders } from '@mice-ai/mice-llm'
import { ensureOllamaServer, isLoopbackOllamaBaseURL, isOllamaAutoStartEnabled } from './server.ts'

/** One installed model reported by `GET /api/tags`. */
export interface OllamaModelTag {
  /** Model name used by requests, for example `qwen3.5:9b`. */
  name: string
  /** Underlying model id; usually equals {@link name}. */
  model?: string
  /** Size in bytes when the server reports it. */
  size?: number
  /** Last modification timestamp when reported. */
  modified_at?: string
  /** Format, family, parameter size, and quantization metadata when reported. */
  details?: {
    parameter_size?: string
    quantization_level?: string
    family?: string
  }
}

/** Response of `POST /api/show` for one installed model. */
export interface OllamaShow {
  /** Supported capabilities such as `completion`, `tools`, `vision`, or `thinking`. */
  capabilities?: string[]
  /** Model metadata including the architecture-prefixed `*.context_length` entry. */
  model_info?: Record<string, unknown>
  /** Parameter details when reported. */
  details?: Record<string, unknown>
}

/** One progress record streamed by `POST /api/pull`. */
export interface OllamaPullProgress {
  status?: string
  digest?: string
  total?: number
  completed?: number
  error?: string
}

/** Failure response from the Ollama HTTP API. */
export class OllamaRequestError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message)
    this.name = 'OllamaRequestError'
  }
}

/**
 * Normalize a configured Ollama root, accepting a trailing `/v1` from OpenAI-style configuration.
 * @param raw - configured base URL.
 * @returns normalized root URL without a trailing slash.
 */
export function normalizeOllamaBaseURL(raw: string): string {
  let url: URL
  try {
    url = new URL(raw)
  } catch (error) {
    throw new Error(`ollama: invalid base URL "${raw}"`, { cause: error })
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('ollama: base URL must use http or https')
  }
  const trimmed = url.href.replace(/\/+$/u, '').replace(/\/v1$/u, '')
  return trimmed
}

/** Read an NDJSON response body line by line. */
async function* ndjson(body: ReadableStream<Uint8Array> | null): AsyncGenerator<unknown> {
  if (body === null) return
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let newline = buffer.indexOf('\n')
      while (newline >= 0) {
        const line = buffer.slice(0, newline).trim()
        buffer = buffer.slice(newline + 1)
        if (line.length > 0) yield JSON.parse(line)
        newline = buffer.indexOf('\n')
      }
    }
    buffer += decoder.decode()
    const tail = buffer.trim()
    if (tail.length > 0) yield JSON.parse(tail)
  } finally {
    await reader.cancel().catch(() => {
      // Cleanup after a completed or abandoned read; the caller owns the failure.
    })
  }
}

function errorText(body: unknown, status: number): string {
  if (typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string') {
    return body.error
  }
  return `Ollama request failed with HTTP ${status}`
}

/** Options controlling local server auto-start and test injection. */
export interface OllamaClientOptions {
  /** Automatically start a loopback Ollama server when a request cannot connect; defaults `MICE_OLLAMA_AUTOSTART` or true. */
  readonly autoStart?: boolean
  /** Automatically install Ollama when the executable is missing; defaults `MICE_OLLAMA_AUTOINSTALL` or true. */
  readonly autoInstall?: boolean
  /** Override the server starter; defaults {@link ensureOllamaServer}. */
  readonly startServer?: (baseURL: string, fetchImpl: typeof fetch) => Promise<unknown>
}

/** Local Ollama HTTP client. */
export class OllamaClient {
  /** Normalized base URL without a trailing slash. */
  readonly baseURL: string
  private readonly autoStart: boolean
  private readonly autoInstall: boolean | undefined
  private readonly startServer: (baseURL: string, fetchImpl: typeof fetch) => Promise<unknown>
  private serverStart: Promise<void> | undefined

  constructor(
    baseURL: string,
    private readonly fetchImpl: typeof fetch = fetch,
    options: OllamaClientOptions = {},
  ) {
    this.baseURL = normalizeOllamaBaseURL(baseURL)
    this.autoStart = options.autoStart ?? isOllamaAutoStartEnabled()
    this.autoInstall = options.autoInstall
    this.startServer = options.startServer ?? ((url, fetchImpl) => ensureOllamaServer({
      baseURL: url,
      fetchImpl,
      ...(this.autoInstall === undefined ? {} : { autoInstall: this.autoInstall }),
    }))
  }

  private headers(accept: string): Record<string, string> {
    return { ...attributionHeaders(), accept, 'content-type': 'application/json' }
  }

  /**
   * Start the local loopback Ollama server once per client when needed.
   * @returns fulfillment when the server is ready or auto-start is disabled.
   */
  async ensureServer(): Promise<void> {
    if (!this.autoStart || !isLoopbackOllamaBaseURL(this.baseURL)) return
    if (this.serverStart === undefined) {
      this.serverStart = Promise.resolve(this.startServer(this.baseURL, this.fetchImpl)).then(() => undefined).catch((error: unknown) => {
        this.serverStart = undefined
        throw error
      })
    }
    await this.serverStart
  }

  /**
   * Perform one Ollama HTTP request, starting a local server and retrying once
   * when a loopback connection fails and auto-start is enabled.
   * @param path - API path beginning with `/api/`.
   * @param init - fetch options including headers, body, and optional signal.
   * @returns the HTTP response from Ollama.
   */
  async request(path: string, init: RequestInit = {}): Promise<Response> {
    const url = `${this.baseURL}${path}`
    try {
      return await this.fetchImpl(url, init)
    } catch (error) {
      const failure = `could not reach Ollama at ${this.baseURL}: ${error instanceof Error ? error.message : String(error)}`
      if (!this.autoStart || !isLoopbackOllamaBaseURL(this.baseURL) || init.signal?.aborted === true) {
        throw new OllamaRequestError(failure)
      }
      try {
        await this.ensureServer()
      } catch (startError) {
        throw new OllamaRequestError(`${failure}; ${startError instanceof Error ? startError.message : String(startError)}`)
      }
      try {
        return await this.fetchImpl(url, init)
      } catch (retryError) {
        throw new OllamaRequestError(`could not reach Ollama at ${this.baseURL}: ${retryError instanceof Error ? retryError.message : String(retryError)}`)
      }
    }
  }

  /**
   * List installed models.
   * @param signal - optional cancellation signal.
   * @returns installed model tags.
   */
  async listTags(signal?: AbortSignal): Promise<OllamaModelTag[]> {
    const response = await this.request('/api/tags', { headers: this.headers('application/json'), signal: signal ?? null })
    if (!response.ok) {
      const body = await response.json().catch(() => undefined)
      throw new OllamaRequestError(errorText(body, response.status), response.status)
    }
    const payload = await response.json() as { models?: unknown }
    const raw = Array.isArray(payload.models) ? payload.models : []
    const models: OllamaModelTag[] = []
    for (const entry of raw) {
      if (typeof entry !== 'object' || entry === null) continue
      const record = entry as Record<string, unknown>
      let name = ''
      if (typeof record.name === 'string') name = record.name
      else if (typeof record.model === 'string') name = record.model
      if (name.length === 0) continue
      let details: Record<string, unknown> | undefined
      if (typeof record.details === 'object' && record.details !== null) {
        details = record.details as Record<string, unknown>
      }
      const tag: OllamaModelTag = { name }
      if (typeof record.model === 'string') tag.model = record.model
      if (typeof record.size === 'number') tag.size = record.size
      if (typeof record.modified_at === 'string') tag.modified_at = record.modified_at
      if (details !== undefined) {
        const parsed: NonNullable<OllamaModelTag['details']> = {}
        if (typeof details.parameter_size === 'string') parsed.parameter_size = details.parameter_size
        if (typeof details.quantization_level === 'string') parsed.quantization_level = details.quantization_level
        if (typeof details.family === 'string') parsed.family = details.family
        tag.details = parsed
      }
      models.push(tag)
    }
    return models
  }

  /**
   * Return metadata and capabilities for one installed model.
   * @param model - Ollama model tag.
   * @param signal - optional cancellation signal.
   * @returns model metadata from `/api/show`.
   */
  async show(model: string, signal?: AbortSignal): Promise<OllamaShow> {
    const response = await this.request('/api/show', {
      method: 'POST',
      headers: this.headers('application/json'),
      body: JSON.stringify({ model }),
      signal: signal ?? null,
    })
    if (!response.ok) {
      const body = await response.json().catch(() => undefined)
      throw new OllamaRequestError(errorText(body, response.status), response.status)
    }
    const payload = await response.json() as Record<string, unknown>
    return {
      ...(Array.isArray(payload.capabilities)
        ? { capabilities: payload.capabilities.filter((entry): entry is string => typeof entry === 'string') }
        : {}),
      ...(typeof payload.model_info === 'object' && payload.model_info !== null
        ? { model_info: payload.model_info as Record<string, unknown> }
        : {}),
      ...(typeof payload.details === 'object' && payload.details !== null
        ? { details: payload.details as Record<string, unknown> }
        : {}),
    }
  }

  /**
   * Download one model from the configured Ollama registry and yield progress records.
   * @param model - Ollama model tag.
   * @param signal - optional cancellation signal.
   * @returns async generator of progress records.
   */
  async *pull(model: string, signal?: AbortSignal): AsyncGenerator<OllamaPullProgress> {
    const response = await this.request('/api/pull', {
      method: 'POST',
      headers: this.headers('application/x-ndjson'),
      body: JSON.stringify({ model, stream: true }),
      signal: signal ?? null,
    })
    if (!response.ok) {
      const body = await response.json().catch(() => undefined)
      throw new OllamaRequestError(errorText(body, response.status), response.status)
    }
    for await (const raw of ndjson(response.body)) {
      if (typeof raw !== 'object' || raw === null) continue
      const record = raw as Record<string, unknown>
      if (typeof record.error === 'string') throw new OllamaRequestError(record.error)
      yield {
        ...(typeof record.status === 'string' ? { status: record.status } : {}),
        ...(typeof record.digest === 'string' ? { digest: record.digest } : {}),
        ...(typeof record.total === 'number' ? { total: record.total } : {}),
        ...(typeof record.completed === 'number' ? { completed: record.completed } : {}),
      }
    }
  }

  /**
   * Delete one installed model.
   * @param model - Ollama model tag.
   * @param signal - optional cancellation signal.
   */
  async deleteModel(model: string, signal?: AbortSignal): Promise<void> {
    const response = await this.request('/api/delete', {
      method: 'DELETE',
      headers: this.headers('application/json'),
      body: JSON.stringify({ model }),
      signal: signal ?? null,
    })
    if (!response.ok) {
      const body = await response.json().catch(() => undefined)
      throw new OllamaRequestError(errorText(body, response.status), response.status)
    }
  }
}
