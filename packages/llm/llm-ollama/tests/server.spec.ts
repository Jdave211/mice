import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  ensureOllamaServer,
  isLoopbackOllamaBaseURL,
  isOllamaAutoStartEnabled,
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
