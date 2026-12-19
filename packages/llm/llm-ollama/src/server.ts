/**
 * Local Ollama server bootstrap. When a loopback Ollama HTTP endpoint is not
 * reachable, Mice can start the locally installed `ollama serve` process in
 * the background and wait for its API before retrying the model request.
 * @module @mice-ai/mice-llm-ollama/server
 */

import { spawn } from 'node:child_process'
import { accessSync, constants } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'

const DEFAULT_START_TIMEOUT_MS = 30_000
const DEFAULT_POLL_INTERVAL_MS = 100
const DEFAULT_PROBE_TIMEOUT_MS = 1_000

/** Options for {@link ensureOllamaServer}. */
export interface EnsureOllamaServerOptions {
  /** Normalized or raw Ollama root URL without `/api`, for example `http://127.0.0.1:11434`. */
  readonly baseURL: string
  /** Environment used for binary discovery and the spawned server; defaults `process.env`. */
  readonly env?: NodeJS.ProcessEnv
  /** Fetch implementation used for health probes; defaults global `fetch`. */
  readonly fetchImpl?: typeof fetch
  /** Explicit executable override; defaults `MICE_OLLAMA_BIN` / `MICE_OLLAMA_BIN`, PATH, and standard locations. */
  readonly binary?: string
  /** Maximum wait for the server API to become ready; defaults `MICE_OLLAMA_START_TIMEOUT_MS` or 30000. */
  readonly timeoutMs?: number
  /** Delay between readiness probes; defaults 100. */
  readonly pollIntervalMs?: number
}

/** Outcome of ensuring a local Ollama server is reachable. */
export interface OllamaServerStatus {
  /** Normalized Ollama root URL that was checked. */
  readonly baseURL: string
  /** True when the endpoint was already answering before Mice acted. */
  readonly alreadyRunning: boolean
  /** True when Mice launched a local `ollama serve` process. */
  readonly started: boolean
  /** Resolved executable path when a process was launched. */
  readonly binary?: string | undefined
  /** Launched process id when available. */
  readonly pid?: number | undefined
}

/**
 * Whether a URL targets an http loopback endpoint Mice may auto-start.
 * @param baseURL - Ollama root URL.
 * @returns true for local HTTP loopback endpoints.
 */
export function isLoopbackOllamaBaseURL(baseURL: string): boolean {
  let url: URL
  try {
    url = new URL(baseURL)
  } catch (_invalidBaseURL) {
    return false
  }
  if (url.protocol !== 'http:') return false
  const host = url.hostname.toLowerCase()
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]'
}

/**
 * Read whether automatic local server startup is enabled from the environment.
 * @param env - process environment; defaults `process.env`.
 * @returns false only when `MICE_OLLAMA_AUTOSTART` / `MICE_OLLAMA_AUTOSTART` is `0`, `false`, or `off`.
 */
export function isOllamaAutoStartEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = (env.MICE_OLLAMA_AUTOSTART ?? '').trim().toLowerCase()
  return raw !== '0' && raw !== 'false' && raw !== 'off' && raw !== 'no'
}

function executable(path: string): boolean {
  try {
    accessSync(path, process.platform === 'win32' ? constants.F_OK : constants.X_OK)
    return true
  } catch (_notExecutable) {
    return false
  }
}

/**
 * Find the `ollama` executable used to start a local server.
 * @param env - process environment; defaults `process.env`.
 * @returns resolved executable path, or undefined when none is found.
 */
export function resolveOllamaBinary(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const explicit = (env.MICE_OLLAMA_BIN ?? '').trim()
  if (explicit !== '') return explicit
  const home = env.HOME ?? homedir()
  const names = process.platform === 'win32' ? ['ollama.exe', 'ollama'] : ['ollama']
  const candidates: string[] = []
  const pathEntries = (env.PATH ?? '').split(delimiter).filter(entry => entry !== '')
  for (const entry of pathEntries) {
    for (const name of names) candidates.push(join(entry, name))
  }
  if (process.platform === 'darwin') {
    candidates.push('/opt/homebrew/bin/ollama', '/usr/local/bin/ollama', join(home, '.local/bin/ollama'))
    candidates.push('/Applications/Ollama.app/Contents/Resources/ollama')
    candidates.push(join(home, 'Applications/Ollama.app/Contents/Resources/ollama'))
  } else if (process.platform === 'win32') {
    if (env.LOCALAPPDATA !== undefined) candidates.push(join(env.LOCALAPPDATA, 'Programs', 'Ollama', 'ollama.exe'))
    if (env.ProgramFiles !== undefined) candidates.push(join(env.ProgramFiles, 'Ollama', 'ollama.exe'))
  } else {
    candidates.push('/usr/local/bin/ollama', '/usr/bin/ollama', '/snap/bin/ollama', join(home, '.local/bin/ollama'))
  }
  for (const candidate of candidates) {
    if (executable(candidate)) return candidate
  }
  return undefined
}

/**
 * Build the environment for a spawned `ollama serve` aimed at a specific loopback URL.
 * @param baseURL - target Ollama root URL.
 * @param env - parent environment; defaults `process.env`.
 * @returns environment with matching `OLLAMA_HOST` and default Jinja template mode.
 */
export function ollamaServeEnvironment(baseURL: string, env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const url = new URL(baseURL)
  const port = url.port === '' ? '80' : url.port
  const host = url.hostname
  return {
    ...env,
    OLLAMA_HOST: `${host}:${port}`,
    OLLAMA_GO_TEMPLATE: env.OLLAMA_GO_TEMPLATE ?? '0',
  }
}

function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function configuredTimeout(env: NodeJS.ProcessEnv): number | undefined {
  const raw = env.MICE_OLLAMA_START_TIMEOUT_MS
  if (raw === undefined || raw.trim() === '') return undefined
  const value = Number(raw)
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : undefined
}

async function probeOllama(baseURL: string, fetchImpl: typeof fetch): Promise<boolean> {
  try {
    const response = await fetchImpl(`${baseURL}/api/tags`, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(DEFAULT_PROBE_TIMEOUT_MS),
    })
    return response.ok
  } catch (_ollamaProbeFailed) {
    return false
  }
}

/**
 * Ensure a local Ollama server is answering at `baseURL`, starting `ollama serve`
 * when the endpoint is loopback HTTP, unreachable, and an executable is found.
 * @param options - endpoint, environment, and optional startup settings.
 * @returns whether a server was already running or was started by this call.
 * @throws when the server is unreachable and cannot be started or does not become ready.
 */
export async function ensureOllamaServer(options: EnsureOllamaServerOptions): Promise<OllamaServerStatus> {
  const baseURL = options.baseURL.replace(/\/+$/u, '')
  const env = options.env ?? process.env
  const fetchImpl = options.fetchImpl ?? fetch
  if (await probeOllama(baseURL, fetchImpl)) {
    return { baseURL, alreadyRunning: true, started: false }
  }
  if (!isLoopbackOllamaBaseURL(baseURL)) {
    throw new Error(`Ollama at ${baseURL} is unreachable; Mice only auto-starts a local http://localhost or http://127.0.0.1 endpoint`)
  }
  const binary = (options.binary ?? '').trim() || resolveOllamaBinary(env)
  if (binary === undefined || binary === '') {
    throw new Error('Ollama is not installed or was not found; install Ollama from https://ollama.com/download or set MICE_OLLAMA_BIN to the ollama executable')
  }
  const timeoutMs = options.timeoutMs ?? configuredTimeout(env) ?? DEFAULT_START_TIMEOUT_MS
  const pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS
  const child = spawn(binary, ['serve'], {
    detached: true,
    stdio: 'ignore',
    env: ollamaServeEnvironment(baseURL, env),
    windowsHide: true,
  })
  await new Promise<void>((resolveSpawn, rejectSpawn) => {
    let settled = false
    child.once('error', (error) => {
      if (settled) return
      settled = true
      rejectSpawn(new Error(`could not start Ollama (${binary} serve): ${error.message}`))
    })
    child.once('spawn', () => {
      if (settled) return
      settled = true
      child.unref()
      resolveSpawn()
    })
  })
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await probeOllama(baseURL, fetchImpl)) {
      return {
        baseURL,
        alreadyRunning: false,
        started: true,
        binary,
        ...(child.pid === undefined ? {} : { pid: child.pid }),
      }
    }
    await delay(Math.max(0, Math.min(pollIntervalMs, deadline - Date.now())))
  }
  const port = new URL(baseURL).port || '80'
  throw new Error(`Ollama did not become ready at ${baseURL} within ${timeoutMs}ms after starting "${binary} serve"; check that port ${port} is free or start it manually`)
}
