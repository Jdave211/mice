import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { describe, expect, it, vi } from 'vitest'
import {
  createBrowserSession,
  createBrowserTools,
  type BrowserInstallProcess,
  type BrowserInstallSpawn,
} from '../src/browser-plugin.ts'

describe('Playwright browser session and tools', () => {
  it('is on by default, auto-starts headless Chromium, and rejects actions when disabled', async () => {
    const session = createBrowserSession()
    expect(await session.status()).toContain('Playwright browser is on (headless Chromium); it starts on the first browser tool call.')
    expect(await session.disable()).toBe('Playwright browser was not running.')
    expect(await session.status()).toContain('Playwright browser is off')
    await expect(session.snapshot()).rejects.toMatchObject({ code: 'BROWSER_OFF' })
    await expect(session.navigate('https://example.com')).rejects.toMatchObject({ code: 'BROWSER_OFF' })
    await expect(session.click('e1')).rejects.toMatchObject({ code: 'BROWSER_OFF' })
    await expect(session.type('e1', 'hello', false)).rejects.toMatchObject({ code: 'BROWSER_OFF' })
    await expect(session.pressKey('Escape')).rejects.toMatchObject({ code: 'BROWSER_OFF' })
    await expect(session.scroll('down')).rejects.toMatchObject({ code: 'BROWSER_OFF' })
    await expect(session.scroll('bottom', 10)).rejects.toMatchObject({ code: 'BROWSER_OFF' })
    await expect(session.back()).rejects.toMatchObject({ code: 'BROWSER_OFF' })
    await expect(session.waitFor()).rejects.toMatchObject({ code: 'BROWSER_OFF' })
    await expect(session.waitFor('canvas', 100)).rejects.toMatchObject({ code: 'BROWSER_OFF' })
    await expect(session.screenshot()).rejects.toMatchObject({ code: 'BROWSER_OFF' })
    await expect(session.screenshot(true)).rejects.toMatchObject({ code: 'BROWSER_OFF' })
    await expect(session.screenshot(false, '/tmp/out.png')).rejects.toMatchObject({ code: 'BROWSER_OFF' })
    await expect(session.click('bad')).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await expect(session.type('e1', 'x', false)).rejects.toMatchObject({ code: 'BROWSER_OFF' })
    await expect(session.type('e2', 'x', true)).rejects.toMatchObject({ code: 'BROWSER_OFF' })
    await expect(session.click('e99')).rejects.toMatchObject({ code: 'BROWSER_OFF' })
    await expect(session.pressKey('')).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await expect(session.pressKey('bad key')).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await expect(session.scroll('sideways' as never)).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await expect(session.scroll('down', 0)).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await expect(session.scroll('down', 20_001)).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await expect(session.scroll('up', 1.5)).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await expect(session.waitFor('')).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await expect(session.waitFor('x'.repeat(301))).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await expect(session.waitFor(undefined, 0)).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await expect(session.waitFor(undefined, 30_001)).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await expect(session.waitFor('canvas', 1.5)).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await expect(session.navigate('not a url')).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await expect(session.navigate('ftp://example.com')).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await expect(session.navigate('')).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await expect(session.navigate('https://example.com')).rejects.toMatchObject({ code: 'BROWSER_OFF' })
  })

  it('attempts headless startup by default on the first browser action and reports missing executable', async () => {
    const session = createBrowserSession()
    await expect(session.navigate('not-a-url')).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await expect(session.navigate('http://')).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await expect(session.navigate('javascript:alert(1)')).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    vi.stubEnv('MICE_BROWSER_EXECUTABLE', '/definitely/missing/chrome')
    try {
      await expect(session.navigate('https://example.com')).rejects.toMatchObject({ code: 'BROWSER_NOT_INSTALLED' })
      await expect(session.enable(false)).rejects.toMatchObject({ code: 'BROWSER_NOT_INSTALLED' })
    } finally {
      vi.unstubAllEnvs()
    }
    expect(await session.status()).toContain('off')
  })

  it('resolves system browsers, reports missing browsers, and installs matching Chromium', async () => {
    const missing = createBrowserSession({
      importPlaywright: async () => ({
        chromium: {
          executablePath: () => '/missing/bundled',
          launch: async () => { throw new Error('should not launch') },
        },
      }) as never,
      resolveBrowser: () => ({ kind: 'missing' }),
    })
    await expect(missing.navigate('https://example.com')).rejects.toMatchObject({
      code: 'BROWSER_NOT_INSTALLED',
      message: expect.stringContaining('/browser install'),
    })

    const launches: Array<{ headless: boolean; executablePath: string }> = []
    const browser = {
      isConnected: () => true,
      newContext: async () => ({ newPage: async () => ({}), close: async () => {} }),
      close: async () => {},
    }
    const system = createBrowserSession({
      importPlaywright: async () => ({
        chromium: {
          executablePath: () => '/missing/bundled',
          launch: async (options: { headless: boolean; executablePath: string }) => {
            launches.push(options)
            return browser
          },
        },
      }) as never,
      resolveBrowser: () => ({ kind: 'found', path: '/system/chrome', source: 'system' }),
    })
    expect(await system.enable(false)).toContain('headless')
    expect(launches).toEqual([{ headless: true, executablePath: '/system/chrome' }])
    await system.close()

    const broken = createBrowserSession({
      importPlaywright: async () => ({
        chromium: {
          executablePath: () => '/missing/bundled',
          launch: async () => { throw new Error('boom') },
        },
      }) as never,
      resolveBrowser: () => ({ kind: 'found', path: '/system/chrome', source: 'system' }),
    })
    await expect(broken.enable(false)).rejects.toMatchObject({ code: 'BROWSER_LAUNCH_FAILED' })

    const ok = installSpawn({ output: 'Downloading Chromium\n' })
    const installer = createBrowserSession({ installSpawn: ok.spawn })
    expect(await installer.install()).toContain('Playwright Chromium')
    expect(ok.calls[0]?.command).toBe(process.execPath)
    expect(ok.calls[0]?.args[0]).toMatch(/playwright-core[\\/]cli\.js$/u)
    expect(ok.calls[0]?.args.slice(1)).toEqual(['install', 'chromium'])

    const failed = installSpawn({ code: 1, output: 'disk full' })
    await expect(createBrowserSession({ installSpawn: failed.spawn }).install()).rejects.toMatchObject({
      code: 'BROWSER_INSTALL_FAILED',
      message: expect.stringContaining('(exit 1): disk full'),
    })
    const signaled = installSpawn({ code: null, signal: 'SIGTERM' })
    await expect(createBrowserSession({ installSpawn: signaled.spawn }).install()).rejects.toMatchObject({
      code: 'BROWSER_INSTALL_FAILED',
      message: expect.stringContaining('signal SIGTERM'),
    })
    const silentFailure = installSpawn({ code: 2 })
    await expect(createBrowserSession({ installSpawn: silentFailure.spawn }).install()).rejects.toMatchObject({
      message: expect.stringMatching(/failed \(exit 2\)$/u),
    })
    const spawnError = installSpawn({ error: new Error('spawn nope') })
    await expect(createBrowserSession({ installSpawn: spawnError.spawn }).install()).rejects.toMatchObject({
      code: 'BROWSER_INSTALL_FAILED',
      message: expect.stringContaining('could not start'),
    })
  })

  it('registers the browser tool set with ref-based usage guidance', () => {
    const session = createBrowserSession()
    const tools = createBrowserTools(session)
    expect(tools.map(tool => tool.name)).toEqual([
      'browser_navigate', 'browser_snapshot', 'browser_click', 'browser_type',
      'browser_press_key', 'browser_scroll', 'browser_back', 'browser_wait', 'browser_screenshot',
    ])
    const byName = new Map(tools.map(tool => [tool.name, tool]))
    const navigate = byName.get('browser_navigate')
    expect(navigate?.description).toContain('Playwright browser')
    expect(navigate?.guidance?.text).toContain('browser_click')
    expect(navigate?.guidance?.text).toContain('browser_press_key')
    expect(navigate?.guidance?.text).toContain('browser_scroll')
    expect(navigate?.guidance?.text).toContain('browser_back')
    expect(navigate?.guidance?.text).toContain('browser_wait')
    expect(navigate?.guidance?.text).toContain('fullPage')
    expect(navigate?.guidance?.text).toContain('serve_http')
    expect(navigate?.guidance?.text).toContain('dashboards')
    expect(navigate?.presentCall?.({ url: 'https://example.com' })?.title).toContain('browser_navigate')
    expect(byName.get('browser_snapshot')?.presentCall?.({})?.title).toContain('browser_snapshot')
    expect(byName.get('browser_click')?.presentCall?.({ ref: 'e1' })?.title).toContain('browser_click')
    expect(byName.get('browser_type')?.presentCall?.({ ref: 'e2', text: 'hi' })?.title).toContain('browser_type')
    expect(byName.get('browser_press_key')?.presentCall?.({ key: 'Escape' })?.title).toContain('browser_press_key Escape')
    expect(byName.get('browser_scroll')?.presentCall?.({ direction: 'down' })?.title).toContain('browser_scroll down')
    expect(byName.get('browser_back')?.presentCall?.({})?.title).toContain('browser_back')
    expect(byName.get('browser_wait')?.presentCall?.({ selector: 'canvas' })?.title).toContain('browser_wait canvas')
    expect(byName.get('browser_wait')?.presentCall?.({ milliseconds: 750 })?.title).toContain('750ms')
    expect(byName.get('browser_screenshot')?.presentCall?.({ fullPage: true })?.title).toContain('browser_screenshot')
    expect(byName.get('browser_screenshot')?.presentCall?.({ path: 'out/chart.png' })?.title).toContain('browser_screenshot out/chart.png')
  })
})

class FakeInstallProcess implements BrowserInstallProcess {
  readonly stdout = new PassThrough()
  readonly stderr = new PassThrough()
  private readonly emitter = new EventEmitter()

  once(event: 'error', listener: (error: Error) => void): unknown
  once(event: 'close', listener: (code: number | null, signal: NodeJS.Signals | null) => void): unknown
  once(
    event: 'error' | 'close',
    listener: ((error: Error) => void) | ((code: number | null, signal: NodeJS.Signals | null) => void),
  ): unknown {
    return this.emitter.once(event, listener)
  }

  emitError(error: Error): void {
    this.emitter.emit('error', error)
  }

  emitClose(code: number | null, signal: NodeJS.Signals | null): void {
    this.emitter.emit('close', code, signal)
  }
}

function installSpawn(outcome: {
  code?: number | null
  signal?: NodeJS.Signals | null
  output?: string
  error?: Error
}): {
  spawn: BrowserInstallSpawn
  calls: Array<{ command: string; args: readonly string[]; options: unknown }>
} {
  const calls: Array<{ command: string; args: readonly string[]; options: unknown }> = []
  const spawn: BrowserInstallSpawn = (command, args, options) => {
    calls.push({ command, args, options })
    const child = new FakeInstallProcess()
    queueMicrotask(() => {
      if (outcome.output !== undefined) child.stderr.emit('data', Buffer.from(outcome.output))
      if (outcome.error !== undefined) child.emitError(outcome.error)
      else child.emitClose(outcome.code === undefined ? 0 : outcome.code, outcome.signal ?? null)
    })
    return child
  }
  return { spawn, calls }
}
