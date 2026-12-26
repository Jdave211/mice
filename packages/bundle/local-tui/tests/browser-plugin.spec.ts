import { describe, expect, it, vi } from 'vitest'
import { createBrowserSession, createBrowserTools } from '../src/browser-plugin.ts'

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
    await expect(session.screenshot()).rejects.toMatchObject({ code: 'BROWSER_OFF' })
    await expect(session.screenshot(true)).rejects.toMatchObject({ code: 'BROWSER_OFF' })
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

  it('registers the browser tool set with ref-based usage guidance', () => {
    const session = createBrowserSession()
    const tools = createBrowserTools(session)
    expect(tools.map(tool => tool.name)).toEqual([
      'browser_navigate', 'browser_snapshot', 'browser_click', 'browser_type',
      'browser_press_key', 'browser_scroll', 'browser_back', 'browser_screenshot',
    ])
    const byName = new Map(tools.map(tool => [tool.name, tool]))
    const navigate = byName.get('browser_navigate')
    expect(navigate?.description).toContain('Playwright browser')
    expect(navigate?.guidance?.text).toContain('browser_click')
    expect(navigate?.guidance?.text).toContain('browser_press_key')
    expect(navigate?.guidance?.text).toContain('browser_scroll')
    expect(navigate?.guidance?.text).toContain('browser_back')
    expect(navigate?.guidance?.text).toContain('fullPage')
    expect(navigate?.presentCall?.({ url: 'https://example.com' })?.title).toContain('browser_navigate')
    expect(byName.get('browser_snapshot')?.presentCall?.({})?.title).toContain('browser_snapshot')
    expect(byName.get('browser_click')?.presentCall?.({ ref: 'e1' })?.title).toContain('browser_click')
    expect(byName.get('browser_type')?.presentCall?.({ ref: 'e2', text: 'hi' })?.title).toContain('browser_type')
    expect(byName.get('browser_press_key')?.presentCall?.({ key: 'Escape' })?.title).toContain('browser_press_key Escape')
    expect(byName.get('browser_scroll')?.presentCall?.({ direction: 'down' })?.title).toContain('browser_scroll down')
    expect(byName.get('browser_back')?.presentCall?.({})?.title).toContain('browser_back')
    expect(byName.get('browser_screenshot')?.presentCall?.({ fullPage: true })?.title).toContain('browser_screenshot')
  })
})
