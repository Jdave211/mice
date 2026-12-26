/**
 * Playwright Chromium browser session and model-facing tools for Mice.
 * The browser is on by default and starts headless Chromium on the first browser
 * tool call; `/browser on [headless|headed]` switches mode and `/browser off`
 * disables it. Tools navigate, snapshot interactive elements with refs, click,
 * type, and screenshot. The browser persists across turns until `/browser off`
 * or Mice exits.
 * @module @mice-ai/mice-local-tui/browser-plugin
 */

import { spawn as spawnChild } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdir } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import type { Browser, BrowserContext, Page } from 'playwright-core'
import { HarnessError } from '@mice-ai/mice-error'
import { miceHomePath } from '@mice-ai/mice-home-paths'
import {
  playwrightChromiumInstallHint,
  resolveBrowserExecutable,
} from '@mice-ai/mice-native-command'
import { ToolArgsError, defineTool, type ToolDefinition } from '@mice-ai/mice-tools'

/** Playwright browser package used at runtime. */
export const BROWSER_PLAYWRIGHT_PACKAGE = 'playwright-core'

const playwrightRequire = createRequire(import.meta.url)
const playwrightVersion = (playwrightRequire('playwright-core/package.json') as { version: string }).version
const playwrightCliPath = join(dirname(playwrightRequire.resolve('playwright-core/package.json')), 'cli.js')

/** Subprocess handle used by the Playwright Chromium installer. */
export interface BrowserInstallProcess {
  readonly stdout: NodeJS.ReadableStream
  readonly stderr: NodeJS.ReadableStream
  /** Register a spawn-error listener. */
  once(event: 'error', listener: (error: Error) => void): unknown
  /** Register an exit listener. */
  once(event: 'close', listener: (code: number | null, signal: NodeJS.Signals | null) => void): unknown
}

/** Spawn boundary for installing Playwright Chromium. */
export type BrowserInstallSpawn = (
  command: string,
  args: readonly string[],
  options: { readonly env: NodeJS.ProcessEnv; readonly stdio: ['ignore', 'pipe', 'pipe'] },
) => BrowserInstallProcess

/** Options for installing the matching Playwright Chromium build. */
export interface InstallPlaywrightChromiumOptions {
  /** Spawn boundary; defaults to `child_process.spawn`. */
  readonly spawn?: BrowserInstallSpawn
}

/** Dependency injection points for one Mice browser session. */
export interface BrowserSessionOptions {
  /** Playwright module loader; defaults to importing `playwright-core`. */
  readonly importPlaywright?: () => Promise<typeof import('playwright-core')>
  /** Executable lookup; defaults to override, bundled Chromium, then system browser. */
  readonly resolveBrowser?: typeof resolveBrowserExecutable
  /** Spawn boundary for `/browser install`; defaults to `child_process.spawn`. */
  readonly installSpawn?: BrowserInstallSpawn
}

const defaultInstallSpawn: BrowserInstallSpawn = (command, args, options) =>
  spawnChild(command, [...args], { env: options.env, stdio: options.stdio })

/**
 * Download the Playwright Chromium revision required by this Mice runtime.
 * @param options - optional spawn override for hosts and tests.
 * @returns completion text naming the installed `playwright-core` version.
 */
export async function installPlaywrightChromium(options: InstallPlaywrightChromiumOptions = {}): Promise<string> {
  const spawnProcess = options.spawn ?? defaultInstallSpawn
  return await new Promise((resolveInstall, rejectInstall) => {
    const child = spawnProcess(process.execPath, [playwrightCliPath, 'install', 'chromium'], {
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let output = ''
    const append = (chunk: Buffer | string): void => {
      output = (output + chunk.toString()).slice(-4000)
    }
    child.stdout.on('data', append)
    child.stderr.on('data', append)
    child.once('error', (error) => {
      rejectInstall(new HarnessError(
        `could not start the Playwright Chromium installer: ${error.message}`,
        'BROWSER_INSTALL_FAILED',
        { cause: error },
      ))
    })
    child.once('close', (code, signal) => {
      if (code === 0) {
        resolveInstall(`Playwright Chromium ${playwrightVersion} installed. The browser and Playwright web search can start now.`)
        return
      }
      const reason = signal === null ? `exit ${String(code)}` : `signal ${signal}`
      const tail = output.trim().slice(-1200)
      rejectInstall(new HarnessError(
        `Playwright Chromium install failed (${reason})${tail === '' ? '' : `: ${tail}`}`,
        'BROWSER_INSTALL_FAILED',
      ))
    })
  })
}

/** Browser runtime control exposed to the interactive TUI. */
export interface BrowserControl {
  /** Launch Chromium in headed or headless mode and bind the browser session. */
  enable(headed: boolean): Promise<string>
  /** Close the browser and clear the session. */
  disable(): Promise<string>
  /** Report whether the browser is running and in which mode. */
  status(): Promise<string>
  /** Install the matching Playwright Chromium build into the user browser cache. */
  install(): Promise<string>
}

/** Supported page scroll directions for `browser_scroll`. */
export type BrowserScrollDirection = 'up' | 'down' | 'top' | 'bottom'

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
  /** Press one keyboard key or chord on the page and return the updated snapshot. */
  pressKey(key: string): Promise<string>
  /** Scroll the page and return the updated snapshot. */
  scroll(direction: BrowserScrollDirection, amount?: number): Promise<string>
  /** Go back one page in browser history and return the updated snapshot. */
  back(): Promise<string>
  /** Wait for a visible CSS selector or a duration, then return the updated snapshot. */
  waitFor(selector?: string, milliseconds?: number): Promise<string>
  /** Capture a screenshot into the Harness home or an explicit path and return its path. */
  screenshot(fullPage?: boolean, outputPath?: string): Promise<string>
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

const SCROLL_DIRECTIONS: readonly BrowserScrollDirection[] = ['up', 'down', 'top', 'bottom']

function validateKey(raw: string): string {
  const trimmed = raw.trim()
  if (trimmed === '' || trimmed.length > 64 || !/^[A-Za-z0-9+_-]+$/u.test(trimmed)) {
    throw new ToolArgsError(['key: expected a key name like Escape, Enter, Tab, ArrowDown, PageDown, or Control+A'])
  }
  return trimmed
}

function validateScrollDirection(raw: string): BrowserScrollDirection {
  if (!(SCROLL_DIRECTIONS as readonly string[]).includes(raw)) {
    throw new ToolArgsError([`direction: expected one of ${SCROLL_DIRECTIONS.join(', ')}`])
  }
  return raw as BrowserScrollDirection
}

function validateScrollAmount(raw: number | undefined): number {
  if (raw === undefined) return 600
  if (!Number.isInteger(raw) || raw < 1 || raw > 20_000) {
    throw new ToolArgsError(['amount: expected an integer between 1 and 20000 pixels'])
  }
  return raw
}

function validateSelector(raw: string): string {
  const trimmed = raw.trim()
  if (trimmed === '' || trimmed.length > 300) {
    throw new ToolArgsError(['selector: expected a non-empty CSS selector up to 300 characters'])
  }
  return trimmed
}

function validateWaitMs(raw: number | undefined, fallback: number): number {
  const value = raw ?? fallback
  if (!Number.isInteger(value) || value < 1 || value > 30_000) {
    throw new ToolArgsError(['milliseconds: expected an integer between 1 and 30000'])
  }
  return value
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
 * @param options - Playwright loader, executable lookup, and installer overrides.
 * @returns browser session controller and tool backend.
 */
export function createBrowserSession(options: BrowserSessionOptions = {}): BrowserSession {
  const importPlaywright = options.importPlaywright ?? (() => import('playwright-core'))
  const resolveBrowser = options.resolveBrowser ?? resolveBrowserExecutable
  const installSpawn = options.installSpawn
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
    const { chromium } = await importPlaywright()
    const configured = process.env.MICE_BROWSER_EXECUTABLE?.trim()
    const bundled = configured === undefined || configured === '' ? chromium.executablePath() : undefined
    const resolved = resolveBrowser({
      override: process.env.MICE_BROWSER_EXECUTABLE,
      bundled,
    })
    if (resolved.kind === 'override-missing') {
      throw new HarnessError(`MICE_BROWSER_EXECUTABLE "${resolved.path}" does not exist`, 'BROWSER_NOT_INSTALLED')
    }
    if (resolved.kind === 'missing') {
      throw new HarnessError(playwrightChromiumInstallHint(playwrightVersion), 'BROWSER_NOT_INSTALLED')
    }
    const executablePath = resolved.path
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
    async install(): Promise<string> {
      return await installPlaywrightChromium(installSpawn === undefined ? {} : { spawn: installSpawn })
    },
    async enable(headed: boolean): Promise<string> {
      enabled = true
      try {
        await launch(headed)
      } catch (error: unknown) {
        enabled = false
        throw error
      }
      return `Playwright browser started (${headed ? 'headed' : 'headless'} Chromium). Use browser_navigate, browser_snapshot, browser_click, browser_type, browser_press_key, browser_scroll, browser_back, browser_wait, and browser_screenshot; /browser off closes it.`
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
        const message = error instanceof Error ? error.message : String(error)
        const overlayHint = /intercepts pointer events|not visible|detached|subtree intercepts/iu.test(message)
          ? ' The target may be covered by a modal or overlay; try browser_press_key with Escape, or take a fresh browser_snapshot.'
          : ''
        throw new HarnessError(`browser click failed: ${message}${overlayHint}`, 'BROWSER_ACTION_FAILED', { cause: error })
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
    async pressKey(key: string): Promise<string> {
      const normalized = validateKey(key)
      const active = await ensurePage()
      try {
        await active.keyboard.press(normalized)
        await active.waitForTimeout(250)
        await active.waitForLoadState('domcontentloaded', { timeout: 5_000 }).catch(() => undefined)
      } catch (error: unknown) {
        throw new HarnessError(`browser key press failed: ${error instanceof Error ? error.message : String(error)}`, 'BROWSER_ACTION_FAILED', { cause: error })
      }
      return formatSnapshot(await snapshotPage(active))
    },
    async scroll(direction: BrowserScrollDirection, amount?: number): Promise<string> {
      const resolvedDirection = validateScrollDirection(direction)
      const pixels = validateScrollAmount(amount)
      const active = await ensurePage()
      try {
        if (resolvedDirection === 'top') await active.evaluate(() => window.scrollTo(0, 0))
        else if (resolvedDirection === 'bottom') await active.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
        else await active.mouse.wheel(0, resolvedDirection === 'down' ? pixels : -pixels)
        await active.waitForTimeout(200)
      } catch (error: unknown) {
        throw new HarnessError(`browser scroll failed: ${error instanceof Error ? error.message : String(error)}`, 'BROWSER_ACTION_FAILED', { cause: error })
      }
      return formatSnapshot(await snapshotPage(active))
    },
    async back(): Promise<string> {
      const active = await ensurePage()
      try {
        await active.goBack({ waitUntil: 'domcontentloaded', timeout: 30_000 })
      } catch (error: unknown) {
        throw new HarnessError(`browser back failed: ${error instanceof Error ? error.message : String(error)}`, 'BROWSER_NAVIGATION_FAILED', { cause: error })
      }
      return formatSnapshot(await snapshotPage(active))
    },
    async waitFor(selector?: string, milliseconds?: number): Promise<string> {
      const wantedSelector = selector === undefined ? undefined : validateSelector(selector)
      const timeout = validateWaitMs(milliseconds, wantedSelector === undefined ? 500 : 10_000)
      const active = await ensurePage()
      try {
        if (wantedSelector === undefined) await active.waitForTimeout(timeout)
        else await active.waitForSelector(wantedSelector, { state: 'visible', timeout })
      } catch (error: unknown) {
        throw new HarnessError(`browser wait failed: ${error instanceof Error ? error.message : String(error)}`, 'BROWSER_ACTION_FAILED', { cause: error })
      }
      return formatSnapshot(await snapshotPage(active))
    },
    async screenshot(fullPage = false, outputPath?: string): Promise<string> {
      const active = await ensurePage()
      const configured = outputPath?.trim()
      const path = configured === undefined || configured === ''
        ? `${miceHomePath('browser-screenshots')}/shot-${Date.now()}.png`
        : resolve(configured)
      await mkdir(dirname(path), { recursive: true })
      await active.screenshot({ path, fullPage })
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
        text: 'Use browser_navigate for JavaScript-rendered, interactive, or login-protected pages; browser tools are on by default and headless Chromium starts on first use (/browser off disables). After navigation use the returned [eN] refs with browser_click and browser_type; call browser_snapshot after manual page changes. Use browser_press_key (for example Escape to dismiss a modal/overlay, Enter, Tab, or ArrowDown), browser_scroll for long pages, browser_back for history, browser_wait for async selectors/charts or a duration, and browser_screenshot with optional fullPage and path (for example into the workspace) then read_image to inspect it. For local dashboards, charts, generated images, or HTML demos, write self-contained files in the workspace, start serve_http, and browser_navigate the returned 127.0.0.1 URL. Prefer web_search/web_fetch for simple static pages.',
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
      name: 'browser_press_key',
      description: 'Press a keyboard key or chord on the current Playwright page (for example Escape to dismiss a modal or overlay, Enter, Tab, ArrowDown, PageDown, or Control+A), then return the updated page snapshot.',
      parameters: {
        key: { type: 'string', required: true, description: 'Key name or chord such as Escape, Enter, Tab, ArrowDown, PageDown, Space, Backspace, or Control+A.' },
      },
      output: BROWSER_TEXT_OUTPUT,
      async execute(args) {
        return browserSession.pressKey(args.key)
      },
      presentCall: args => ({ card: 'generic', title: `browser_press_key ${args.key}` }),
    }),
    defineTool({
      name: 'browser_scroll',
      description: 'Scroll the current Playwright page up, down, to the top, or to the bottom, then return the updated page snapshot.',
      parameters: {
        direction: { type: 'string', required: true, enum: [...SCROLL_DIRECTIONS], description: 'Scroll direction: up, down, top, or bottom.' },
        amount: { type: 'integer', description: 'Pixels to scroll for up/down; defaults to 600, range 1-20000.' },
      },
      output: BROWSER_TEXT_OUTPUT,
      async execute(args) {
        return browserSession.scroll(args.direction, args.amount)
      },
      presentCall: args => ({ card: 'generic', title: `browser_scroll ${args.direction}` }),
    }),
    defineTool({
      name: 'browser_back',
      description: 'Go back to the previous page in the Playwright browser history and return the updated page snapshot.',
      parameters: {},
      output: BROWSER_TEXT_OUTPUT,
      async execute() {
        return browserSession.back()
      },
      presentCall: () => ({ card: 'generic', title: 'browser_back' }),
    }),
    defineTool({
      name: 'browser_wait',
      description: 'Wait for a visible CSS selector (for example a rendered chart, canvas, or loading indicator) or wait a duration, then return the updated page snapshot.',
      parameters: {
        selector: { type: 'string', description: 'Optional CSS selector to wait for visible, such as canvas or #chart. When given, milliseconds is the timeout.' },
        milliseconds: { type: 'integer', description: 'Wait duration without a selector (default 500) or selector timeout (default 10000); range 1-30000.' },
      },
      output: BROWSER_TEXT_OUTPUT,
      async execute(args) {
        return browserSession.waitFor(args.selector, args.milliseconds)
      },
      presentCall: args => ({ card: 'generic', title: `browser_wait ${args.selector ?? `${String(args.milliseconds ?? 500)}ms`}` }),
    }),
    defineTool({
      name: 'browser_screenshot',
      description: 'Capture the current Playwright page viewport (or full scrollable page with fullPage) to a PNG under the Harness home or an optional workspace/output path and return its path for read_image inspection.',
      parameters: {
        fullPage: { type: 'boolean', description: 'Capture the full scrollable page instead of the viewport; defaults to false.' },
        path: { type: 'string', description: 'Optional output PNG path, relative to the session workspace or absolute; defaults under $MICE_HOME/browser-screenshots.' },
      },
      output: BROWSER_TEXT_OUTPUT,
      async execute(args, exec) {
        const requested = args.path?.trim()
        const outputPath = requested === undefined || requested === ''
          ? undefined
          : resolve(exec.agent?.session.header.cwd ?? process.cwd(), requested)
        return browserSession.screenshot(args.fullPage === true, outputPath)
      },
      presentCall: args => ({ card: 'generic', title: args.path === undefined ? 'browser_screenshot' : `browser_screenshot ${args.path}`, kind: 'read' }),
    }),
  ]
}
