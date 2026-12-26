/**
 * Native desktop opening for files, folders, and websites from the local TUI.
 * Files and folders open through the operating system's default application or
 * file manager; http(s) URLs open in the default browser. This is a host
 * desktop action, separate from the headless Playwright `browser_*` tools.
 * @module @mice-ai/mice-local-tui/open-device
 */

import { stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, resolve } from 'node:path'
import { HarnessError } from '@mice-ai/mice-error'
import {
  canOpenNativePath,
  openNativePath,
  openNativeUrl,
  revealNativePath,
} from '@mice-ai/mice-native-command'
import { ToolArgsError, defineTool, type ToolDefinition } from '@mice-ai/mice-tools'

/** One native-open request for a local file, folder, or website. */
export interface OpenDeviceRequest {
  /** Workspace-relative or absolute file or folder path; `~` expands to home. */
  readonly path?: string | undefined
  /** Absolute http or https URL to open in the default browser. */
  readonly url?: string | undefined
  /** Show the path in Finder, Explorer, or the file manager instead of opening it. */
  readonly reveal?: boolean | undefined
}

/** Injectable native-open operations for tests and embeds. */
export interface OpenDeviceOptions {
  /** Path opener; defaults to `openNativePath`. */
  readonly openPath?: ((path: string, signal: AbortSignal) => Promise<void>) | undefined
  /** URL opener; defaults to `openNativeUrl`. */
  readonly openUrl?: ((url: string, signal: AbortSignal) => Promise<void>) | undefined
  /** File-manager revealer; defaults to `revealNativePath`. */
  readonly revealPath?: ((path: string, signal: AbortSignal) => Promise<void>) | undefined
  /** Desktop availability probe; defaults to `canOpenNativePath`. */
  readonly canOpen?: (() => boolean) | undefined
  /** Path existence and type probe; defaults to `fs.stat`. */
  readonly statPath?: ((path: string) => Promise<{ isDirectory(): boolean }>) | undefined
}

function openErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function expandHomePath(rawPath: string): string {
  if (rawPath === '~') return homedir()
  if (rawPath.startsWith('~/') || rawPath.startsWith('~\\')) return resolve(homedir(), rawPath.slice(2))
  return rawPath
}

/**
 * Parse the raw `/open` command argument into a path or URL request.
 * Quoted targets are unquoted; `localhost`/loopback and `www.` hosts gain a scheme.
 * @param argument - raw slash-command argument text.
 * @returns a request for `openOnDevice`.
 * @throws ToolArgsError when the argument is blank.
 */
export function parseOpenCommandArgument(argument: string): OpenDeviceRequest {
  let target = argument.trim()
  if (target.length >= 2
    && ((target.startsWith('"') && target.endsWith('"')) || (target.startsWith("'") && target.endsWith("'")))) {
    target = target.slice(1, -1).trim()
  }
  if (target === '') throw new ToolArgsError(['usage: /open <path-or-url>'])
  if (/^https?:\/\//iu.test(target)) return { url: target }
  if (/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:[/?#].*)?$/iu.test(target)) return { url: `http://${target}` }
  if (/^www\./iu.test(target)) return { url: `https://${target}` }
  return { path: target }
}

/**
 * Open a local file/folder or a website on the host desktop.
 * @param request - path, URL, or reveal request.
 * @param cwd - session workspace directory used for relative paths.
 * @param signal - caller cancellation signal.
 * @param options - native opener overrides for tests and embeds.
 * @returns a concise model-facing confirmation.
 * @throws ToolArgsError for invalid arguments, missing paths, or non-http URLs.
 * @throws HarnessError when no desktop opener exists or the native opener fails.
 */
export async function runOpenOnDevice(
  request: OpenDeviceRequest,
  cwd: string,
  signal: AbortSignal,
  options: OpenDeviceOptions = {},
): Promise<string> {
  const rawPath = request.path?.trim() ?? ''
  const rawUrl = request.url?.trim() ?? ''
  const hasPath = rawPath !== ''
  const hasUrl = rawUrl !== ''
  if (hasPath === hasUrl) {
    throw new ToolArgsError(['provide exactly one of path (file or folder) or url (http or https website)'])
  }
  if (request.reveal === true && hasUrl) {
    throw new ToolArgsError(['reveal: only valid with path'])
  }
  const canOpen = options.canOpen ?? canOpenNativePath
  if (!canOpen()) {
    throw new HarnessError(
      'No native desktop opener is available on this host; run Mice in a local desktop session or open the target manually.',
      'OPEN_UNAVAILABLE',
    )
  }
  if (hasUrl) {
    let url: URL
    try {
      url = new URL(rawUrl)
    } catch {
      throw new ToolArgsError([`url: "${rawUrl}" is not a valid URL`])
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new ToolArgsError(['url: expected an http or https URL'])
    }
    const openUrl = options.openUrl ?? openNativeUrl
    try {
      await openUrl(url.href, signal)
    } catch (error: unknown) {
      if (error instanceof HarnessError) throw error
      throw new HarnessError(
        `could not open ${url.href} in the default browser: ${openErrorMessage(error)}`,
        'OPEN_FAILED',
        { cause: error },
      )
    }
    return `Opened ${url.href} in the default browser.`
  }
  const expanded = expandHomePath(rawPath)
  const resolvedPath = isAbsolute(expanded) ? resolve(expanded) : resolve(cwd, expanded)
  const statPath = options.statPath ?? (async (path: string) => await stat(path))
  let info: { isDirectory(): boolean }
  try {
    info = await statPath(resolvedPath)
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new ToolArgsError([`path does not exist: ${rawPath}`])
    }
    throw new HarnessError(
      `could not inspect ${resolvedPath}: ${openErrorMessage(error)}`,
      'OPEN_FAILED',
      { cause: error },
    )
  }
  if (request.reveal === true) {
    const revealPath = options.revealPath ?? revealNativePath
    try {
      await revealPath(resolvedPath, signal)
    } catch (error: unknown) {
      if (error instanceof HarnessError) throw error
      throw new HarnessError(
        `could not reveal ${resolvedPath}: ${openErrorMessage(error)}`,
        'OPEN_FAILED',
        { cause: error },
      )
    }
    return `Revealed ${resolvedPath} in the system file manager.`
  }
  const openPath = options.openPath ?? openNativePath
  try {
    await openPath(resolvedPath, signal)
  } catch (error: unknown) {
    if (error instanceof HarnessError) throw error
    throw new HarnessError(
      `could not open ${resolvedPath}: ${openErrorMessage(error)}`,
      'OPEN_FAILED',
      { cause: error },
    )
  }
  return info.isDirectory()
    ? `Opened folder ${resolvedPath} in the system file manager.`
    : `Opened file ${resolvedPath} in its default application.`
}

const OPEN_OUTPUT = {
  schema: { type: 'string' as const },
  render: (_args: unknown, value: string) => [{ type: 'text' as const, text: value }],
}

/**
 * Create the model-facing `open` tool for native files, folders, and websites.
 * @param options - optional native opener overrides.
 * @returns tool definition registered by the interactive Mice plugin.
 */
export function createOpenDeviceTool(options: OpenDeviceOptions = {}): ToolDefinition {
  return defineTool({
    name: 'open',
    description: 'Open a file, folder, or website in the native application on the user\'s device: files in their default app, folders in Finder/Explorer/file manager, and http(s) URLs in the default browser. Use when the user asks to open, show, launch, or view something on their machine; this opens real desktop windows, unlike browser_navigate which reads pages headlessly.',
    parameters: {
      path: { type: 'string', description: 'Workspace-relative or absolute file or folder path; ~ expands to the home directory.' },
      url: { type: 'string', description: 'http(s) URL to open in the default browser.' },
      reveal: { type: 'boolean', description: 'Show a file or folder in Finder/Explorer/file manager instead of opening it; only valid with path.' },
    },
    output: OPEN_OUTPUT,
    async execute(args, exec) {
      const cwd = exec.agent?.session.header.cwd ?? process.cwd()
      return await runOpenOnDevice(args, cwd, exec.signal, options)
    },
    presentCall: args => ({
      card: 'generic',
      title: args.url !== undefined && args.url.trim() !== '' ? `open ${args.url}` : `open ${args.path ?? ''}`.trim(),
      kind: 'execute',
      ...(args.path === undefined || args.path.trim() === '' ? {} : { locations: [{ path: args.path }] }),
    }),
  })
}
