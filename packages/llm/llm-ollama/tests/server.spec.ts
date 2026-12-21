import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  ensureOllamaServer,
  installOllama,
  isLoopbackOllamaBaseURL,
  isOllamaAutoInstallEnabled,
  isOllamaAutoStartEnabled,
  ollamaInstallCommand,
  ollamaServeEnvironment,
  resolveOllamaBinary,
} from '../src/server.ts'

const tempDirs: string[] = []
afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })))
})

describe('Ollama local server bootstrap', () => {
  it('recognizes loopback HTTP endpoints and auto-start flags', () => {
    expect(isLoopbackOllamaBaseURL('http://127.0.0.1:11434')).toBe(true)
    expect(isLoopbackOllamaBaseURL('http://localhost:11434')).toBe(true)
    expect(isLoopbackOllamaBaseURL('http://[::1]:11434')).toBe(true)
    expect(isLoopbackOllamaBaseURL('https://127.0.0.1:11434')).toBe(false)
    expect(isLoopbackOllamaBaseURL('http://192.0.2.1:11434')).toBe(false)
    expect(isOllamaAutoStartEnabled({})).toBe(true)
    expect(isOllamaAutoStartEnabled({ MICE_OLLAMA_AUTOSTART: '0' })).toBe(false)
    expect(isOllamaAutoStartEnabled({ MICE_OLLAMA_AUTOSTART: 'off' })).toBe(false)
    expect(isOllamaAutoInstallEnabled({})).toBe(true)
    expect(isOllamaAutoInstallEnabled({ MICE_OLLAMA_AUTOINSTALL: '0' })).toBe(false)
    expect(isOllamaAutoInstallEnabled({ MICE_OLLAMA_AUTOINSTALL: 'off' })).toBe(false)
  })

  it('selects platform installer commands', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mice-ollama-installers-'))
    tempDirs.push(dir)
    const brew = join(dir, 'brew')
    const winget = join(dir, 'winget')
    await writeFile(brew, '#!/bin/sh\nexit 0\n')
    await writeFile(winget, '#!/bin/sh\nexit 0\n')
    if (process.platform !== 'win32') {
      await chmod(brew, 0o755)
      await chmod(winget, 0o755)
    }
    expect(ollamaInstallCommand({ platform: 'darwin', env: { PATH: dir } })).toEqual({
      method: 'homebrew', command: brew, args: ['install', 'ollama'], label: 'Homebrew',
    })
    expect(ollamaInstallCommand({ platform: 'linux', env: { PATH: dir } })).toEqual({
      method: 'official-install-script', command: 'sh', args: ['-c', 'curl -fsSL https://ollama.com/install.sh | sh'], label: 'official installer',
    })
    expect(ollamaInstallCommand({ platform: 'win32', env: { PATH: dir } })).toEqual({
      method: 'winget',
      command: winget,
      args: ['install', '--id', 'Ollama.Ollama', '-e', '--accept-source-agreements', '--accept-package-agreements'],
      label: 'winget',
    })
    expect(ollamaInstallCommand({ platform: 'win32', env: { PATH: join(dir, 'empty') } }).method).toBe('official-installer-exe')
  })

  it('installs Ollama through the selected installer and returns its binary', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mice-ollama-install-'))
    tempDirs.push(dir)
    const binary = join(dir, process.platform === 'win32' ? 'ollama.exe' : 'ollama')
    const seen: string[] = []
    const result = await installOllama({
      env: { PATH: dir, HOME: dir },
      platform: 'linux',
      resolveBinary: env => env.PATH?.split(':').includes(dir) === true && existsSync(binary) ? binary : undefined,
      runCommand: async (command) => {
        seen.push(`${command.method}:${command.command}:${command.args.join(' ')}`)
        await writeFile(binary, '#!/bin/sh\nexit 0\n')
        if (process.platform !== 'win32') await chmod(binary, 0o755)
      },
    })
    expect(seen).toEqual(['official-install-script:sh:-c curl -fsSL https://ollama.com/install.sh | sh'])
    expect(result).toEqual({ binary, method: 'official-install-script' })
    await expect(installOllama({
      env: { PATH: dir }, platform: 'linux', resolveBinary: () => undefined, runCommand: async () => {},
    })).rejects.toThrow(/no ollama executable was found/)
  })

  it('installs Ollama automatically when missing and then starts the server', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mice-ollama-autostart-install-'))
    tempDirs.push(dir)
    const marker = join(dir, 'marker.txt')
    const binary = join(dir, 'ollama')
    await writeFile(binary, `#!/bin/sh\nprintf '%s\\n' "$OLLAMA_HOST" "$@" > "${marker}"\n`)
    if (process.platform !== 'win32') await chmod(binary, 0o755)
    const progress: string[] = []
    let installs = 0
    const fetchImpl: typeof fetch = async () => {
      if (!existsSync(marker)) throw new TypeError('fetch failed')
      return new Response(JSON.stringify({ models: [] }), { status: 200 })
    }
    const status = await ensureOllamaServer({
      baseURL: 'http://127.0.0.1:11434',
      env: { PATH: dir },
      fetchImpl,
      resolveBinary: () => undefined,
      onProgress: (line) => { progress.push(line) },
      installer: async () => {
        installs += 1
        return { binary, method: 'homebrew' }
      },
      timeoutMs: 2_000,
      pollIntervalMs: 10,
    })
    expect(installs).toBe(1)
    expect(status).toMatchObject({ started: true, installed: true, installMethod: 'homebrew', binary })
    expect(progress.join('\n')).toContain('installing it automatically')
    expect(progress.join('\n')).toContain('Ollama installed (homebrew)')
  })

  it('reports disabled or failed automatic Ollama installation', async () => {
    const fetchImpl: typeof fetch = async () => { throw new TypeError('fetch failed') }
    await expect(ensureOllamaServer({
      baseURL: 'http://127.0.0.1:11434', fetchImpl, resolveBinary: () => undefined, autoInstall: false,
    })).rejects.toThrow(/automatic installation is disabled/)
    await expect(ensureOllamaServer({
      baseURL: 'http://127.0.0.1:11434',
      fetchImpl,
      resolveBinary: () => undefined,
      onProgress: () => {},
      installer: async () => { throw new Error('installer exploded') },
    })).rejects.toThrow(/automatic installation failed: installer exploded/)
  })

  it('builds serve environment with matching host and tool template default', () => {
    expect(ollamaServeEnvironment('http://127.0.0.1:11434', { PATH: '/bin' })).toMatchObject({
      PATH: '/bin', OLLAMA_HOST: '127.0.0.1:11434', OLLAMA_GO_TEMPLATE: '0',
    })
    expect(ollamaServeEnvironment('http://localhost:12000', { OLLAMA_GO_TEMPLATE: '1' })).toMatchObject({
      OLLAMA_HOST: 'localhost:12000', OLLAMA_GO_TEMPLATE: '1',
    })
  })

  it('resolves explicit binaries, PATH candidates, and standard locations', async () => {
    expect(resolveOllamaBinary({ MICE_OLLAMA_BIN: '/custom/ollama' })).toBe('/custom/ollama')
    const dir = await mkdtemp(join(tmpdir(), 'mice-ollama-bin-'))
    tempDirs.push(dir)
    const binary = join(dir, process.platform === 'win32' ? 'ollama.exe' : 'ollama')
    await writeFile(binary, '#!/bin/sh\nexit 0\n')
    if (process.platform !== 'win32') await chmod(binary, 0o755)
    expect(resolveOllamaBinary({ PATH: dir, HOME: dir })).toBe(binary)
  })

  it('returns without spawning when the server is already reachable', async () => {
    let probes = 0
    const fetchImpl: typeof fetch = async () => {
      probes += 1
      return new Response(JSON.stringify({ models: [] }), { status: 200 })
    }
    const status = await ensureOllamaServer({
      baseURL: 'http://127.0.0.1:11434',
      fetchImpl,
      binary: '/definitely/not/used',
    })
    expect(status).toMatchObject({ baseURL: 'http://127.0.0.1:11434', alreadyRunning: true, started: false })
    expect(probes).toBe(1)
  })

  it.skipIf(process.platform === 'win32')('spawns ollama serve detached and waits for readiness', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mice-ollama-start-'))
    tempDirs.push(dir)
    const marker = join(dir, 'marker.txt')
    const binary = join(dir, 'ollama-fake')
    await writeFile(binary, `#!/bin/sh\nprintf '%s\\n' "$OLLAMA_HOST" "$OLLAMA_GO_TEMPLATE" "$@" > "${marker}"\n`)
    await chmod(binary, 0o755)
    let probes = 0
    const fetchImpl: typeof fetch = async () => {
      probes += 1
      if (!existsSync(marker)) throw new TypeError('fetch failed')
      return new Response(JSON.stringify({ models: [] }), { status: 200 })
    }
    const status = await ensureOllamaServer({
      baseURL: 'http://127.0.0.1:11434',
      env: { ...process.env, PATH: `${dir}:${process.env.PATH ?? ''}` },
      fetchImpl,
      binary,
      timeoutMs: 2_000,
      pollIntervalMs: 10,
    })
    expect(status).toMatchObject({ started: true, alreadyRunning: false, binary })
    expect(status.pid).toBeTypeOf('number')
    expect(probes).toBeGreaterThanOrEqual(2)
    expect((await readFile(marker, 'utf8')).trim().split('\n')).toEqual(['127.0.0.1:11434', '0', 'serve'])
  })

  it('reports startup timeout when the process never makes the API ready', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mice-ollama-timeout-'))
    tempDirs.push(dir)
    const binary = join(dir, 'ollama-exit')
    await writeFile(binary, '#!/bin/sh\nexit 0\n')
    if (process.platform !== 'win32') await chmod(binary, 0o755)
    const fetchImpl: typeof fetch = async () => { throw new TypeError('fetch failed') }
    await expect(ensureOllamaServer({
      baseURL: 'http://127.0.0.1:11434',
      fetchImpl,
      binary,
      timeoutMs: 40,
      pollIntervalMs: 5,
    })).rejects.toThrow(/did not become ready/)
  })

  it('rejects invalid explicit executables clearly', async () => {
    const fetchImpl: typeof fetch = async () => { throw new TypeError('fetch failed') }
    await expect(ensureOllamaServer({
      baseURL: 'http://127.0.0.1:11434',
      fetchImpl,
      binary: '/definitely/not/ollama',
    })).rejects.toThrow(/could not start Ollama/)
  })

  it('refuses to auto-start non-loopback endpoints', async () => {
    const fetchImpl: typeof fetch = async () => { throw new TypeError('fetch failed') }
    await expect(ensureOllamaServer({ baseURL: 'http://192.0.2.1:11434', fetchImpl })).rejects.toThrow(/only auto-starts a local/)
  })
})
