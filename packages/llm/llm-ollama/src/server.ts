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
const DEFAULT_INSTALL_TIMEOUT_MS = 600_000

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
  /** Automatically install Ollama when the executable is missing; defaults `MICE_OLLAMA_AUTOINSTALL` or true. */
  readonly autoInstall?: boolean
  /** Override the automatic installer; defaults {@link installOllama}. */
  readonly installer?: (options: InstallOllamaOptions) => Promise<OllamaInstallResult>
  /** Optional progress callback for automatic installation output. */
  readonly onProgress?: (line: string) => void
  /** Override executable discovery for tests or custom deployments. */
  readonly resolveBinary?: (env: NodeJS.ProcessEnv) => string | undefined
}

/** One platform installer command Mice can run when Ollama is missing. */
export interface OllamaInstallCommand {
  /** Installer strategy identifier. */
  readonly method: OllamaInstallMethod
  /** Executable to run. */
  readonly command: string
  /** Arguments passed to the installer executable. */
  readonly args: readonly string[]
  /** Short display label for progress messages. */
  readonly label: string
}

/** Supported automatic Ollama installation strategies. */
export type OllamaInstallMethod = 'homebrew' | 'official-install-script' | 'winget' | 'official-installer-exe'

/** Options for installing Ollama automatically on the local machine. */
export interface InstallOllamaOptions {
  /** Environment used for executable discovery and installer execution; defaults `process.env`. */
  readonly env?: NodeJS.ProcessEnv
  /** Target platform; defaults `process.platform`. */
  readonly platform?: NodeJS.Platform
  /** Maximum installer runtime; defaults `MICE_OLLAMA_INSTALL_TIMEOUT_MS` or 600000. */
  readonly timeoutMs?: number
  /** Optional progress callback receiving installer output lines. */
  readonly onProgress?: (line: string) => void
  /** Override command execution for tests; defaults spawning the installer command. */
  readonly runCommand?: (command: OllamaInstallCommand, env: NodeJS.ProcessEnv) => Promise<void>
  /** Override executable discovery after installation for tests or custom deployments. */
  readonly resolveBinary?: (env: NodeJS.ProcessEnv) => string | undefined
}

/** Result of a successful automatic Ollama installation. */
export interface OllamaInstallResult {
  /** Resolved path to the installed `ollama` executable. */
  readonly binary: string
  /** Installer strategy that ran. */
  readonly method: OllamaInstallMethod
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
  /** True when this call installed Ollama before starting it. */
  readonly installed: boolean
  /** Installer strategy used when {@link installed} is true. */
  readonly installMethod?: OllamaInstallMethod | undefined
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

/**
 * Read whether automatic Ollama installation is enabled from the environment.
 * @param env - process environment; defaults `process.env`.
 * @returns false only when `MICE_OLLAMA_AUTOINSTALL` is `0`, `false`, `off`, or `no`.
 */
export function isOllamaAutoInstallEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = (env.MICE_OLLAMA_AUTOINSTALL ?? '').trim().toLowerCase()
  return raw !== '0' && raw !== 'false' && raw !== 'off' && raw !== 'no'
}

function findExecutable(name: string, env: NodeJS.ProcessEnv, extraDirectories: readonly string[]): string | undefined {
  const pathEntries = (env.PATH ?? '').split(delimiter).filter(entry => entry !== '')
  for (const directory of [...pathEntries, ...extraDirectories]) {
    const candidate = join(directory, name)
    if (executable(candidate)) return candidate
  }
  return undefined
}

function configuredInstallTimeout(env: NodeJS.ProcessEnv): number | undefined {
  const raw = env.MICE_OLLAMA_INSTALL_TIMEOUT_MS
  if (raw === undefined || raw.trim() === '') return undefined
  const value = Number(raw)
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : undefined
}

/**
 * Build the platform installer command used when Ollama is missing.
 * @param options - environment and platform override for testing.
 * @returns the installer strategy and argv.
 */
export function ollamaInstallCommand(
  options: { readonly env?: NodeJS.ProcessEnv; readonly platform?: NodeJS.Platform } = {},
): OllamaInstallCommand {
  const env = options.env ?? process.env
  const platform = options.platform ?? process.platform
  if (platform === 'darwin') {
    const brew = findExecutable('brew', env, ['/opt/homebrew/bin', '/usr/local/bin'])
    if (brew !== undefined) {
      return { method: 'homebrew', command: brew, args: ['install', 'ollama'], label: 'Homebrew' }
    }
  }
  if (platform === 'win32') {
    const winget = findExecutable('winget.exe', env, []) ?? findExecutable('winget', env, [])
    if (winget !== undefined) {
      return {
        method: 'winget',
        command: winget,
        args: ['install', '--id', 'Ollama.Ollama', '-e', '--accept-source-agreements', '--accept-package-agreements'],
        label: 'winget',
      }
    }
    return {
      method: 'official-installer-exe',
      command: 'powershell.exe',
      args: [
        '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command',
        "$ProgressPreference='SilentlyContinue'; $p=Join-Path $env:TEMP 'OllamaSetup.exe'; Invoke-WebRequest -Uri 'https://ollama.com/download/OllamaSetup.exe' -OutFile $p; Start-Process -FilePath $p -ArgumentList '/VERYSILENT' -Wait",
      ],
      label: 'official installer',
    }
  }
  return {
    method: 'official-install-script',
    command: 'sh',
    args: ['-c', 'curl -fsSL https://ollama.com/install.sh | sh'],
    label: 'official installer',
  }
}

function runInstallCommand(
  command: OllamaInstallCommand,
  env: NodeJS.ProcessEnv,
  timeoutMs: number,
  onProgress: ((line: string) => void) | undefined,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command.command, [...command.args], {
      detached: false,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...env, OLLAMA_NO_START: env.OLLAMA_NO_START ?? '1' },
      windowsHide: true,
    })
    let output = ''
    let settled = false
    function finish(error?: Error): void {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (error === undefined) resolve()
      else reject(error)
    }
    const append = (chunk: Buffer | string): void => {
      const text = Buffer.isBuffer(chunk) ? chunk.toString('utf8') : chunk
      output = `${output}${text}`.slice(-4000)
      if (onProgress === undefined) return
      for (const raw of text.split(/\r?\n/u)) {
        const line = raw.trim()
        if (line !== '') onProgress(line)
      }
    }
    child.stdout.on('data', (chunk: Buffer | string) => { append(chunk) })
    child.stderr.on('data', (chunk: Buffer | string) => { append(chunk) })
    child.once('error', (error) => { finish(new Error(`could not run Ollama installer (${command.label}): ${error.message}`)) })
    child.once('close', (code) => {
      if (code === 0) {
        finish()
        return
      }
      const detail = output.trim().slice(-1200)
      finish(new Error(`Ollama installer (${command.label}) exited with code ${String(code ?? 'unknown')}${detail === '' ? '' : `: ${detail}`}`))
    })
    const timer = setTimeout(() => {
      try {
        child.kill('SIGTERM')
      } catch (_installerKillFailed) {
        // The installer may already have exited; report the timeout regardless.
      }
      finish(new Error(`Ollama installer (${command.label}) timed out after ${timeoutMs}ms`))
    }, timeoutMs)
    timer.unref()
  })
}

/**
 * Install Ollama using Homebrew, winget, or the official install script and
 * return the discovered executable.
 * @param options - environment, platform, progress, and command-runner overrides.
 * @returns the installed executable path and install strategy.
 * @throws when the installer fails or does not produce a discoverable executable.
 */
export async function installOllama(options: InstallOllamaOptions = {}): Promise<OllamaInstallResult> {
  const env = options.env ?? process.env
  const platform = options.platform ?? process.platform
  const command = ollamaInstallCommand({ env, platform })
  const timeoutMs = options.timeoutMs ?? configuredInstallTimeout(env) ?? DEFAULT_INSTALL_TIMEOUT_MS
  const runCommand = options.runCommand
    ?? ((install: OllamaInstallCommand, runEnv: NodeJS.ProcessEnv) => runInstallCommand(install, runEnv, timeoutMs, options.onProgress))
  await runCommand(command, env)
  const binary = (options.resolveBinary ?? resolveOllamaBinary)(env)
  if (binary === undefined) {
    throw new Error(`Ollama installer (${command.label}) completed but no ollama executable was found; set MICE_OLLAMA_BIN to its path`)
  }
  return { binary, method: command.method }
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
    return { baseURL, alreadyRunning: true, started: false, installed: false }
  }
  if (!isLoopbackOllamaBaseURL(baseURL)) {
    throw new Error(`Ollama at ${baseURL} is unreachable; Mice only auto-starts a local http://localhost or http://127.0.0.1 endpoint`)
  }
  const resolveBinary = options.resolveBinary ?? resolveOllamaBinary
  let binary: string | undefined = (options.binary ?? '').trim() || resolveBinary(env)
  let installed = false
  let installMethod: OllamaInstallMethod | undefined
  if (binary === undefined || binary === '') {
    const autoInstall = options.autoInstall ?? isOllamaAutoInstallEnabled(env)
    if (!autoInstall) {
      throw new Error('Ollama is not installed and automatic installation is disabled; install Ollama from https://ollama.com/download, set MICE_OLLAMA_BIN, or unset MICE_OLLAMA_AUTOINSTALL')
    }
    const report = options.onProgress ?? ((line: string) => { process.stderr.write(`mice: ${line}\n`) })
    report('Ollama is not installed; installing it automatically...')
    const installer = options.installer ?? installOllama
    try {
      const result = await installer({ env, onProgress: report })
      binary = result.binary
      installed = true
      installMethod = result.method
    } catch (error) {
      throw new Error(`Ollama is not installed and automatic installation failed: ${error instanceof Error ? error.message : String(error)}`)
    }
    report(`Ollama installed (${installMethod}); starting local server...`)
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
        installed,
        ...(installMethod === undefined ? {} : { installMethod }),
        binary,
        ...(child.pid === undefined ? {} : { pid: child.pid }),
      }
    }
    await delay(Math.max(0, Math.min(pollIntervalMs, deadline - Date.now())))
  }
  const port = new URL(baseURL).port || '80'
  throw new Error(`Ollama did not become ready at ${baseURL} within ${timeoutMs}ms after starting "${binary} serve"; check that port ${port} is free or start it manually`)
}
