/**
 * Playwright browser executable resolution and install guidance shared by
 * interactive browser tools and Playwright-backed web search.
 * @module @mice-ai/mice-native-command/browser-executable
 */

import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const DARWIN_BROWSERS = [
  'Google Chrome.app/Contents/MacOS/Google Chrome',
  'Chromium.app/Contents/MacOS/Chromium',
  'Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  'Brave Browser.app/Contents/MacOS/Brave Browser',
] as const

const WIN32_BROWSERS: ReadonlyArray<readonly [root: string, relative: string]> = [
  ['PROGRAMFILES', 'Google/Chrome/Application/chrome.exe'],
  ['PROGRAMFILES(X86)', 'Google/Chrome/Application/chrome.exe'],
  ['LOCALAPPDATA', 'Google/Chrome/Application/chrome.exe'],
  ['PROGRAMFILES', 'Microsoft/Edge/Application/msedge.exe'],
  ['PROGRAMFILES(X86)', 'Microsoft/Edge/Application/msedge.exe'],
  ['PROGRAMFILES', 'Chromium/Application/chrome.exe'],
  ['LOCALAPPDATA', 'BraveSoftware/Brave-Browser/Application/brave.exe'],
  ['PROGRAMFILES', 'BraveSoftware/Brave-Browser/Application/brave.exe'],
]

const LINUX_BROWSERS = [
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/microsoft-edge',
  '/usr/bin/microsoft-edge-stable',
  '/usr/bin/brave-browser',
  '/snap/bin/chromium',
] as const

const LINUX_COMMANDS = [
  'google-chrome',
  'google-chrome-stable',
  'chromium',
  'chromium-browser',
  'microsoft-edge',
  'brave-browser',
] as const

/** Environment and filesystem facts used to locate a system browser. */
export interface SystemBrowserExecutableOptions {
  /** Host platform; defaults to `process.platform`. */
  readonly platform?: NodeJS.Platform | undefined
  /** Host environment; defaults to `process.env`. */
  readonly env?: Readonly<Record<string, string | undefined>> | undefined
  /** User home directory for per-user macOS applications; defaults to `os.homedir()`. */
  readonly home?: string | undefined
  /** File-existence probe; defaults to `fs.existsSync`. */
  readonly exists?: ((path: string) => boolean) | undefined
}

/** Which lookup supplied the resolved browser executable. */
export type BrowserExecutableSource = 'override' | 'bundled' | 'system'

/** Result of resolving a Playwright-compatible browser executable. */
export type BrowserExecutableResolution =
  | { readonly kind: 'found'; readonly path: string; readonly source: BrowserExecutableSource }
  | { readonly kind: 'override-missing'; readonly path: string }
  | { readonly kind: 'missing' }

/** Inputs for choosing a user override, Playwright's bundled build, or a system browser. */
export interface ResolveBrowserExecutableOptions extends SystemBrowserExecutableOptions {
  /** `MICE_BROWSER_EXECUTABLE` value; blank values fall through to the next source. */
  readonly override?: string | undefined
  /** Playwright's expected browser executable path. */
  readonly bundled?: string | undefined
}

function windowsEnvironmentValue(
  env: Readonly<Record<string, string | undefined>>,
  name: string,
): string | undefined {
  const exact = env[name]
  if (exact !== undefined) return exact
  const wanted = name.toUpperCase()
  for (const [key, value] of Object.entries(env)) {
    if (key.toUpperCase() === wanted) return value
  }
  return undefined
}

/**
 * Locate an installed Chrome, Chromium, Edge, or Brave executable when
 * Playwright's own browser download is absent.
 * @param options - platform, environment, home, and existence overrides for tests.
 * @returns the first existing browser executable path, or `undefined`.
 */
export function findSystemBrowserExecutable(options: SystemBrowserExecutableOptions = {}): string | undefined {
  const platform = options.platform ?? process.platform
  const env = options.env ?? process.env
  const exists = options.exists ?? existsSync
  const candidates: string[] = []
  if (platform === 'darwin') {
    const home = options.home ?? homedir()
    for (const relative of DARWIN_BROWSERS) {
      candidates.push(join('/Applications', relative), join(home, 'Applications', relative))
    }
  } else if (platform === 'win32') {
    for (const [rootVariable, relative] of WIN32_BROWSERS) {
      const root = windowsEnvironmentValue(env, rootVariable)?.trim()
      if (root === undefined || root === '') continue
      candidates.push(join(root, ...relative.split('/')))
    }
  } else if (platform === 'linux') {
    candidates.push(...LINUX_BROWSERS)
    const path = env.PATH ?? ''
    for (const directory of path.split(':')) {
      if (directory === '') continue
      for (const command of LINUX_COMMANDS) candidates.push(join(directory, command))
    }
  }
  return candidates.find(candidate => exists(candidate))
}

/**
 * Select the browser executable Playwright should launch: an explicit
 * override when set, Playwright's downloaded Chromium, or an installed system
 * Chromium-compatible browser, in that order.
 * @param options - override, bundled path, and system lookup overrides.
 * @returns the chosen path and source, or the specific missing-browser reason.
 */
export function resolveBrowserExecutable(options: ResolveBrowserExecutableOptions = {}): BrowserExecutableResolution {
  const exists = options.exists ?? existsSync
  const override = options.override?.trim()
  if (override !== undefined && override !== '') {
    return exists(override)
      ? { kind: 'found', path: override, source: 'override' }
      : { kind: 'override-missing', path: override }
  }
  const bundled = options.bundled?.trim()
  if (bundled !== undefined && bundled !== '' && exists(bundled)) {
    return { kind: 'found', path: bundled, source: 'bundled' }
  }
  const system = findSystemBrowserExecutable(options)
  if (system === undefined) return { kind: 'missing' }
  return { kind: 'found', path: system, source: 'system' }
}

/**
 * Build the actionable missing-browser message for browser tools and
 * Playwright web search.
 * @param playwrightVersion - the installed `playwright-core` version whose browser revision is required.
 * @returns guidance that installs the matching Chromium build or names an executable.
 */
export function playwrightChromiumInstallHint(playwrightVersion: string): string {
  return `Playwright Chromium is not installed and no system Chrome, Chromium, Edge, or Brave browser was found. Run \`/browser install\` in the Mice terminal or \`npx --yes playwright-core@${playwrightVersion} install chromium\`, or set MICE_BROWSER_EXECUTABLE to a Chromium-compatible executable.`
}
