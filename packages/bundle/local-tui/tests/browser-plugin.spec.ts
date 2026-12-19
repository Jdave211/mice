import { describe, expect, it, vi } from 'vitest'
import { createBrowserSession, createBrowserTools } from '../src/browser-plugin.ts'

describe('Playwright browser session and tools', () => {
  it('reports off status and rejects actions with clear codes when not started', async () => {
    const session = createBrowserSession()
    expect(await session.status()).toContain('Playwright browser is off')
    expect(await session.disable()).toBe('Playwright browser was not running.')
    await expect(session.snapshot()).rejects.toMatchObject({ code: 'BROWSER_OFF' })
    await expect(session.navigate('https://example.com')).rejects.toMatchObject({ code: 'BROWSER_OFF' })
    await expect(session.click('e1')).rejects.toMatchObject({ code: 'BROWSER_OFF' })
    await expect(session.type('e1', 'hello', false)).rejects.toMatchObject({ code: 'BROWSER_OFF' })
    await expect(session.screenshot()).rejects.toMatchObject({ code: 'BROWSER_OFF' })
    await expect(session.click('bad')).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await expect(session.type('e1', 'x', false)).rejects.toMatchObject({ code: 'BROWSER_OFF' })
    await expect(session.type('e2', 'x', true)).rejects.toMatchObject({ code: 'BROWSER_OFF' })
    await expect(session.click('e99')).rejects.toMatchObject({ code: 'BROWSER_OFF' })
    await expect(session.navigate('not a url')).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await expect(session.navigate('ftp://example.com')).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await expect(session.navigate('')).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await expect(session.navigate('https://example.com')).rejects.toMatchObject({ code: 'BROWSER_OFF' })
  })

  it('validates browser input before starting and reports missing executable', async () => {
    const session = createBrowserSession()
    await expect(session.navigate('not-a-url')).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await expect(session.navigate('http://')).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await expect(session.navigate('javascript:alert(1)')).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    vi.stubEnv('MICE_BROWSER_EXECUTABLE', '/definitely/missing/chrome')
    try {
      await expect(session.enable(false)).rejects.toMatchObject({ code: 'BROWSER_NOT_INSTALLED' })
    } finally {
      vi.unstubAllEnvs()
    }
    expect(await session.status()).toContain('off')
  })

  it('registers the browser tool set with ref-based usage guidance', () => {
    const session = createBrowserSession()
    const tools = createBrowserTools(session)
    expect(tools.map(tool => tool.name)).toEqual(['browser_navigate', 'browser_snapshot', 'browser_click', 'browser_type', 'browser_screenshot'])
    expect(tools[0]?.description).toContain('Playwright browser')
    expect(tools[0]?.guidance?.text).toContain('browser_click')
    expect(tools[0]?.presentCall?.({ url: 'https://example.com' })?.title).toContain('browser_navigate')
    expect(tools[2]?.presentCall?.({ ref: 'e1' })?.title).toContain('browser_click')
    expect(tools[3]?.presentCall?.({ ref: 'e2', text: 'hi' })?.title).toContain('browser_type')
    expect(tools[1]?.presentCall?.({})?.title).toContain('browser_snapshot')
    expect(tools[4]?.presentCall?.({})?.title).toContain('browser_screenshot')
  })
})
