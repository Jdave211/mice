import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createOpenDeviceTool, parseOpenCommandArgument, runOpenOnDevice } from '../src/open-device.ts'

const cleanup: Array<() => Promise<void>> = []

afterEach(async () => {
  for (const task of cleanup.splice(0)) await task()
})

const signal = () => new AbortController().signal

describe('native open on device', () => {
  it('opens files, folders, reveals paths, and opens websites', async () => {
    const root = await mkdtemp(join(tmpdir(), 'mice-open-device-'))
    cleanup.push(async () => { await rm(root, { recursive: true, force: true }) })
    const file = join(root, 'report.txt')
    const folder = join(root, 'assets')
    await writeFile(file, 'report')
    await mkdir(folder)
    const openPath = vi.fn(async () => {})
    const revealPath = vi.fn(async () => {})
    const openUrl = vi.fn(async () => {})
    const deps = { openPath, revealPath, openUrl, canOpen: () => true }

    expect(await runOpenOnDevice({ path: 'report.txt' }, root, signal(), deps))
      .toBe(`Opened file ${file} in its default application.`)
    expect(openPath).toHaveBeenLastCalledWith(file, expect.any(AbortSignal))
    expect(await runOpenOnDevice({ path: 'assets' }, root, signal(), deps))
      .toBe(`Opened folder ${folder} in the system file manager.`)
    expect(await runOpenOnDevice({ path: 'report.txt', reveal: true }, root, signal(), deps))
      .toBe(`Revealed ${file} in the system file manager.`)
    expect(revealPath).toHaveBeenCalledWith(file, expect.any(AbortSignal))
    expect(await runOpenOnDevice({ url: ' https://example.com/match?id=1 ' }, root, signal(), deps))
      .toBe('Opened https://example.com/match?id=1 in the default browser.')
    expect(openUrl).toHaveBeenCalledWith('https://example.com/match?id=1', expect.any(AbortSignal))
    expect(await runOpenOnDevice({ path: '~' }, root, signal(), {
      ...deps,
      statPath: async () => ({ isDirectory: () => true }),
    })).toBe(`Opened folder ${homedir()} in the system file manager.`)
    expect(await runOpenOnDevice({ path: './report.txt' }, root, signal(), {
      ...deps,
      statPath: async (path) => {
        expect(path).toBe(file)
        return { isDirectory: () => false }
      },
    })).toContain(`Opened file ${file}`)
    const relative = await runOpenOnDevice({ path: '~/Desktop/notes.md' }, root, signal(), {
      ...deps,
      statPath: async (path) => {
        expect(path).toBe(join(homedir(), 'Desktop', 'notes.md'))
        return { isDirectory: () => false }
      },
    })
    expect(relative).toContain('Opened file')
  })

  it('rejects ambiguous, blank, missing, or unsupported targets', async () => {
    const root = await mkdtemp(join(tmpdir(), 'mice-open-device-bad-'))
    cleanup.push(async () => { await rm(root, { recursive: true, force: true }) })
    const deps = { canOpen: () => true, openPath: async () => {}, openUrl: async () => {} }
    await expect(runOpenOnDevice({}, root, signal(), deps)).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await expect(runOpenOnDevice({ path: 'a', url: 'https://example.com' }, root, signal(), deps)).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await expect(runOpenOnDevice({ url: 'https://example.com', reveal: true }, root, signal(), deps)).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await expect(runOpenOnDevice({ url: 'not a url' }, root, signal(), deps)).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await expect(runOpenOnDevice({ url: 'file:///tmp/x' }, root, signal(), deps)).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await expect(runOpenOnDevice({ path: 'missing.txt' }, root, signal(), deps)).rejects.toMatchObject({ code: 'INVALID_ARGS', message: expect.stringContaining('path does not exist') })
  })

  it('reports unavailable desktops and native failures with structured errors', async () => {
    const root = await mkdtemp(join(tmpdir(), 'mice-open-device-fail-'))
    cleanup.push(async () => { await rm(root, { recursive: true, force: true }) })
    await expect(runOpenOnDevice({ path: '.' }, root, signal(), { canOpen: () => false }))
      .rejects.toMatchObject({ code: 'OPEN_UNAVAILABLE' })
    const base = { canOpen: () => true, statPath: async () => ({ isDirectory: () => false }) }
    await expect(runOpenOnDevice({ path: 'x' }, root, signal(), {
      ...base,
      statPath: async () => { throw Object.assign(new Error('denied'), { code: 'EACCES' }) },
    })).rejects.toMatchObject({ code: 'OPEN_FAILED', message: expect.stringContaining('could not inspect') })
    await expect(runOpenOnDevice({ path: 'x' }, root, signal(), {
      ...base,
      openPath: async () => { throw new Error('open failed') },
    })).rejects.toMatchObject({ code: 'OPEN_FAILED', message: expect.stringContaining('could not open') })
    await expect(runOpenOnDevice({ path: 'x', reveal: true }, root, signal(), {
      ...base,
      revealPath: async () => { throw new Error('reveal failed') },
    })).rejects.toMatchObject({ code: 'OPEN_FAILED', message: expect.stringContaining('could not reveal') })
    await expect(runOpenOnDevice({ url: 'https://example.com' }, root, signal(), {
      ...base,
      openUrl: async () => { throw new Error('no browser') },
    })).rejects.toMatchObject({ code: 'OPEN_FAILED', message: expect.stringContaining('could not open https://example.com') })
  })

  it('parses slash command arguments and exposes a model-facing open tool', async () => {
    expect(parseOpenCommandArgument('https://example.com/a')).toEqual({ url: 'https://example.com/a' })
    expect(parseOpenCommandArgument('localhost:3000/chart')).toEqual({ url: 'http://localhost:3000/chart' })
    expect(parseOpenCommandArgument('127.0.0.1:8080')).toEqual({ url: 'http://127.0.0.1:8080' })
    expect(parseOpenCommandArgument('www.example.com')).toEqual({ url: 'https://www.example.com' })
    expect(parseOpenCommandArgument('"~/My File.pdf"')).toEqual({ path: '~/My File.pdf' })
    expect(parseOpenCommandArgument("'folder name'")).toEqual({ path: 'folder name' })
    expect(() => parseOpenCommandArgument('   ')).toThrow('usage: /open <path-or-url>')

    const openPath = vi.fn(async () => {})
    const tool = createOpenDeviceTool({ canOpen: () => true, openPath, statPath: async () => ({ isDirectory: () => false }) })
    expect(tool.name).toBe('open')
    expect(tool.description).toContain('file, folder, or website')
    expect(tool.description).toContain('headlessly')
    expect(tool.parameters).toMatchObject({ properties: { path: expect.any(Object), url: expect.any(Object), reveal: expect.any(Object) } })
    const exec = { agent: { session: { header: { cwd: '/workspace' } } }, signal: signal() } as never
    expect(await tool.execute!({ path: 'notes.md' }, exec)).toBe('Opened file /workspace/notes.md in its default application.')
    expect(openPath).toHaveBeenCalledWith('/workspace/notes.md', expect.any(AbortSignal))
    expect(tool.presentCall?.({ path: 'notes.md' })).toMatchObject({ card: 'generic', title: 'open notes.md', kind: 'execute', locations: [{ path: 'notes.md' }] })
    expect(tool.presentCall?.({ url: 'https://example.com' })).toMatchObject({ title: 'open https://example.com', kind: 'execute' })
  })
})
