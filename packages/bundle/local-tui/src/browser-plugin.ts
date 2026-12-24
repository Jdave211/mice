/**
 * Playwright Chromium browser session and model-facing tools for Mice.
 * The browser is on by default and starts headless Chromium on the first browser
 * tool call; `/browser on [headless|headed]` switches mode and `/browser off`
 * disables it. Tools navigate, snapshot interactive elements with refs, click,
 * type, and screenshot. The browser persists across turns until `/browser off`
 * or Mice exits.
 * @module @mice-ai/mice-local-tui/browser-plugin
 */

import { existsSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import type { Browser, BrowserContext, Page } from 'playwright-core'
import { HarnessError } from '@mice-ai/mice-error'
import { miceHomePath } from '@mice-ai/mice-home-paths'
import { ToolArgsError, defineTool, type ToolDefinition } from '@mice-ai/mice-tools'

/** Playwright browser package used at runtime. */
export const BROWSER_PLAYWRIGHT_PACKAGE = 'playwright-core'

/** Standard missing-browser guidance. */
const BROWSER_INSTALL_HINT = 'Playwright Chromium is not installed; run `npx playwright-core install chromium` or set MICE_BROWSER_EXECUTABLE to a Chromium/Chrome executable.'

/** Browser runtime control exposed to the interactive TUI. */
export interface BrowserControl {
  /** Launch Chromium in headed or headless mode and bind the browser session. */
  enable(headed: boolean): Promise<string>
  /** Close the browser and clear the session. */
  disable(): Promise<string>
  /** Report whether the browser is running and in which mode. */
  status(): Promise<string>
}

/** Browser tool surface backed by the shared interactive browser session. */
export interface BrowserSession extends BrowserControl {
  /** Open a URL and return the formatted page snapshot. */
  navigate(url: string): Promise<string>
  /** Return the formatted snapshot of the current page. */
  snapshot(): Promise<string>
  /** Click an interactive element by snapshot ref and return the updated page. */
  click(ref: string): Promise<string>
  /** Fill an interactive field by ref, optionally submitting, and return the page. */
  type(ref: string, text: string, submit: boolean): Promise<string>
  /** Capture a screenshot into the Harness home and return its path. */
  screenshot(): Promise<string>
  /** Close browser resources. */
  close(): Promise<void>
}

interface SnapshotResult {
  title: string
  url: string
  refs: string[]
  text: string
}

const SNAPSHOT_SCRIPT_SOURCE = String.raw`() => {
  const clean = value => String(value == null ? '' : value).replace(/\s+/gu, ' ').trim();
  document.querySelectorAll('[data-mice-ref]').forEach(element => element.removeAttribute('data-mice-ref'));
  const selector = 'a[href],button,input,textarea,select,[role="button"],[role="link"],[contenteditable="true"]';
  const refs = [];
  let count = 0;
  for (const element of Array.from(document.querySelectorAll(selector))) {
    if (count >= 60) break;
    const rect = element.getBoundingClientRect();
    const style = window.getComputedStyle(element);
    if (rect.width <= 0 || rect.height <= 0 || style.visibility === 'hidden' || style.display === 'none') continue;
    const tag = element.tagName.toLowerCase();
    const ref = 'e' + (++count);
    element.setAttribute('data-mice-ref', ref);
    const label = clean(element.getAttribute('aria-label') || element.getAttribute('placeholder') || element.getAttribute('name') || element.innerText).slice(0, 100);
    let detail = '';
    if (tag === 'a') {
      const href = element.getAttribute('href');
      if (href) detail = ' -> ' + clean(href).slice(0, 120);
    } else if (tag === 'input') {
      const type = element.getAttribute('type') || 'text';
      const value = element.getAttribute('value');
      detail = ' (' + type + ')' + (value ? ' value="' + clean(value).slice(0, 80) + '"' : '');
    } else if (tag === 'select') {
      detail = ' (select)';
    }
    refs.push('[' + ref + '] ' + tag + (label ? ' "' + label + '"' : '') + detail);
  }
  const body = document.body;
  return {
    title: document.title,
    url: location.href,
    refs,
    text: clean(body ? body.innerText : '').slice(0, 6000),
  };
}`
const SNAPSHOT_SCRIPT = new Function(`return (${SNAPSHOT_SCRIPT_SOURCE})`)() as () => SnapshotResult

function formatSnapshot(snapshot: SnapshotResult): string {
  const parts = [`Title: ${snapshot.title}`, `URL: ${snapshot.url}`]
  if (snapshot.refs.length > 0) parts.push(`Interactive elements:\n${snapshot.refs.join('\n')}`)
  if (snapshot.text !== '') parts.push(`Page text:\n${snapshot.text}`)
  const joined = parts.join('\n\n')
  return joined.length <= 9000 ? joined : `${joined.slice(0, 8990)}…`
}

function normalizedRef(ref: string): string {
  const trimmed = ref.trim()
  if (!/^e\d+$/u.test(trimmed)) throw new ToolArgsError(['ref: expected an element ref like "e1" from browser_snapshot/browser_navigate'])
  return trimmed
}

function validateNavigateUrl(raw: string): string {
  const trimmed = raw.trim()
  if (trimmed === '') throw new ToolArgsError(['url: expected an http or https URL'])
  let url: URL
  try {
    url = new URL(trimmed)
  } catch (_invalidUrl: unknown) {
    throw new ToolArgsError([`url: "${raw}" is not a valid URL`])
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new ToolArgsError(['url: expected an http or https URL'])
  return url.href
}

/**
 * Create the Playwright-backed browser session for one Mice process.
 * @returns browser session controller and tool backend.
 */
export function createBrowserSession(): BrowserSession {
  let browser: Browser | undefined
  let context: BrowserContext | undefined
  let page: Page | undefined
  let headedMode = false
  let enabled = true

  const snapshotPage = async (target: Page): Promise<SnapshotResult> => await target.evaluate(SNAPSHOT_SCRIPT)

  const closeAll = async (): Promise<void> => {
    const activeContext = context
    const activeBrowser = browser
    context = undefined
    browser = undefined
    page = undefined
    if (activeContext !== undefined) await activeContext.close().catch(() => undefined)
    if (activeBrowser !== undefined) await activeBrowser.close().catch(() => undefined)
  }

  const launch = async (headed: boolean): Promise<void> => {
    await closeAll()
    const { chromium } = await import('playwright-core')
    const configured = process.env.MICE_BROWSER_EXECUTABLE?.trim()
    let executablePath = configured === undefined || configured === '' ? undefined : configured
    if (executablePath !== undefined && !existsSync(executablePath)) {
      throw new HarnessError(`MICE_BROWSER_EXECUTABLE "${executablePath}" does not exist`, 'BROWSER_NOT_INSTALLED')
    }
    if (executablePath === undefined) {
      const bundled = chromium.executablePath()
      if (!existsSync(bundled)) throw new HarnessError(BROWSER_INSTALL_HINT, 'BROWSER_NOT_INSTALLED')
      executablePath = bundled
    }
    try {
      browser = await chromium.launch({ headless: !headed, executablePath })
      context = await browser.newContext({ viewport: { width: 1280, height: 720 } })
      page = await context.newPage()
    } catch (error: unknown) {
      await closeAll()
      throw new HarnessError(
        `could not launch Playwright Chromium: ${error instanceof Error ? error.message : String(error)}`,
        'BROWSER_LAUNCH_FAILED',
        { cause: error },
      )
    }
    headedMode = headed
  }

  const ensurePage = async (): Promise<Page> => {
    if (!enabled) {
      throw new HarnessError('Browser is off. Turn it on with /browser on [headless|headed] first.', 'BROWSER_OFF')
    }
    if (browser === undefined || context === undefined || !browser.isConnected()) {
      await launch(headedMode)
    }
    if (context === undefined) {
      throw new HarnessError('Browser is off. Turn it on with /browser on [headless|headed] first.', 'BROWSER_OFF')
    }
    if (page === undefined || page.isClosed()) page = await context.newPage()
    return page
  }

  return {
    async enable(headed: boolean): Promise<string> {
      enabled = true
      try {
        await launch(headed)
      } catch (error: unknown) {
        enabled = false
        throw error
      }
      return `Playwright browser started (${headed ? 'headed' : 'headless'} Chromium). Use browser_navigate, browser_snapshot, browser_click, browser_type, and browser_screenshot; /browser off closes it.`
    },
    async disable(): Promise<string> {
      const wasRunning = browser !== undefined
      enabled = false
      await closeAll()
      return wasRunning ? 'Playwright browser stopped.' : 'Playwright browser was not running.'
    },
    async status(): Promise<string> {
      if (!enabled) return 'Playwright browser is off. Use /browser on [headless|headed].'
      if (browser === undefined || !browser.isConnected()) {
        return `Playwright browser is on (${headedMode ? 'headed' : 'headless'} Chromium); it starts on the first browser tool call.`
      }
      const url = page === undefined || page.isClosed() ? 'about:blank' : page.url()
      return `Playwright browser is running (${headedMode ? 'headed' : 'headless'} Chromium) at ${url}.`
    },
    async navigate(url: string): Promise<string> {
      const target = validateNavigateUrl(url)
      const active = await ensurePage()
      try {
        await active.goto(target, { waitUntil: 'domcontentloaded', timeout: 30_000 })
      } catch (error: unknown) {
        throw new HarnessError(
          `browser navigation failed: ${error instanceof Error ? error.message : String(error)}`,
          'BROWSER_NAVIGATION_FAILED',
          { cause: error },
        )
      }
      return formatSnapshot(await snapshotPage(active))
    },
    async snapshot(): Promise<string> {
      const active = await ensurePage()
      return formatSnapshot(await snapshotPage(active))
    },
    async click(ref: string): Promise<string> {
      const id = normalizedRef(ref)
      const active = await ensurePage()
      const locator = active.locator(`[data-mice-ref="${id}"]`).first()
      if (await locator.count() === 0) throw new HarnessError(`browser ref "${id}" is not on the current page; take a fresh browser_snapshot`, 'BROWSER_REF_NOT_FOUND')
      try {
        await locator.click({ timeout: 10_000 })
        await active.waitForTimeout(250)
        await active.waitForLoadState('domcontentloaded', { timeout: 5_000 }).catch(() => undefined)
      } catch (error: unknown) {
        throw new HarnessError(`browser click failed: ${error instanceof Error ? error.message : String(error)}`, 'BROWSER_ACTION_FAILED', { cause: error })
      }
      return formatSnapshot(await snapshotPage(active))
    },
    async type(ref: string, text: string, submit: boolean): Promise<string> {
      const id = normalizedRef(ref)
      const active = await ensurePage()
      const locator = active.locator(`[data-mice-ref="${id}"]`).first()
      if (await locator.count() === 0) throw new HarnessError(`browser ref "${id}" is not on the current page; take a fresh browser_snapshot`, 'BROWSER_REF_NOT_FOUND')
      try {
        await locator.fill(text, { timeout: 10_000 })
        if (submit) await locator.press('Enter', { timeout: 10_000 })
        await active.waitForTimeout(250)
      } catch (error: unknown) {
        throw new HarnessError(`browser typing failed: ${error instanceof Error ? error.message : String(error)}`, 'BROWSER_ACTION_FAILED', { cause: error })
      }
      return formatSnapshot(await snapshotPage(active))
    },
    async screenshot(): Promise<string> {
      const active = await ensurePage()
      const directory = miceHomePath('browser-screenshots')
      await mkdir(directory, { recursive: true })
      const path = `${directory}/shot-${Date.now()}.png`
      await active.screenshot({ path, fullPage: false })
      return `Saved browser screenshot to ${path}. Use read_image on this path if you need to inspect it visually.`
    },
    async close(): Promise<void> {
      await closeAll()
    },
  }
}

const BROWSER_TEXT_OUTPUT = {
  schema: { type: 'string' as const },
  render: (_args: unknown, value: string) => [{ type: 'text' as const, text: value }],
}

/**
 * Register model-facing Playwright browser tools backed by one session.
 * @param browserSession - shared browser session controller.
 * @returns tool definitions registered in the local tool registry.
 */
export function createBrowserTools(browserSession: BrowserSession): ToolDefinition[] {
  return [
    defineTool({
      name: 'browser_navigate',
      description: 'Open an http(s) URL in the Playwright browser (starts headless Chromium on first use) and return the page title, URL, interactive element refs, and visible text.',
      parameters: {
        url: { type: 'string', required: true, description: 'HTTP or HTTPS URL to open.' },
      },
      output: BROWSER_TEXT_OUTPUT,
      guidance: {
        section: 'tool:browser',
        order: 'TOOL_WEB_FETCH',
        text: 'Use browser_navigate for JavaScript-rendered, interactive, or login-protected pages; browser tools are on by default and headless Chromium starts on first use (/browser off disables). After navigation use the returned [eN] refs with browser_click and browser_type; call browser_snapshot after manual page changes. Prefer web_search/web_fetch for simple static pages.',
        retirement: 'Browser tools are no longer available; use web_fetch or ask the user to restart the browser session.',
      },
      async execute(args) {
        return browserSession.navigate(args.url)
      },
      presentCall: args => ({ card: 'generic', title: `browser_navigate ${args.url}`, kind: 'search', rawInput: args.url }),
    }),
    defineTool({
      name: 'browser_snapshot',
      description: 'Return the current Playwright page title, URL, interactive element refs, and visible text without navigating.',
      parameters: {},
      output: BROWSER_TEXT_OUTPUT,
      async execute() {
        return browserSession.snapshot()
      },
      presentCall: () => ({ card: 'generic', title: 'browser_snapshot', kind: 'read' }),
    }),
    defineTool({
      name: 'browser_click',
      description: 'Click one interactive element on the current Playwright page by its [eN] ref from the latest browser snapshot, then return the updated page.',
      parameters: {
        ref: { type: 'string', required: true, description: 'Element ref like e3 from the latest browser snapshot.' },
      },
      output: BROWSER_TEXT_OUTPUT,
      async execute(args) {
        return browserSession.click(args.ref)
      },
      presentCall: args => ({ card: 'generic', title: `browser_click ${args.ref}` }),
    }),
    defineTool({
      name: 'browser_type',
      description: 'Fill one input, textarea, or editable field on the current Playwright page by its [eN] ref, optionally press Enter, then return the updated page.',
      parameters: {
        ref: { type: 'string', required: true, description: 'Element ref like e2 from the latest browser snapshot.' },
        text: { type: 'string', required: true, description: 'Text to fill into the field.' },
        submit: { type: 'boolean', description: 'Press Enter after filling; defaults to false.' },
      },
      output: BROWSER_TEXT_OUTPUT,
      async execute(args) {
        return browserSession.type(args.ref, args.text, args.submit === true)
      },
      presentCall: args => ({ card: 'generic', title: `browser_type ${args.ref}`, rawInput: args.text }),
    }),
    defineTool({
      name: 'browser_screenshot',
      description: 'Capture the current Playwright page viewport to a PNG under the Harness home and return its path for read_image inspection.',
      parameters: {},
      output: BROWSER_TEXT_OUTPUT,
      async execute() {
        return browserSession.screenshot()
      },
      presentCall: () => ({ card: 'generic', title: 'browser_screenshot', kind: 'read' }),
    }),
  ]
}
