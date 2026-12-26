/**
 * Pure terminal rendering helpers for the local TUI: ANSI styling, compact
 * previews of tool output, and banner/help/slash-command formatting.
 * @module @mice-ai/mice-local-tui/render
 */

import { MOUSE_LOGO_WIDTH, renderMouseArt } from './mouse-art.ts'

/** ANSI styling and screen helpers used by the interactive terminal. */
export interface Palette {
  /** Whether ANSI escape sequences are emitted. */
  readonly color: boolean
  /** Strong emphasis. */
  bold(text: string): string
  /** Emphasized prose rendered with ANSI italic when color is enabled. */
  italic(text: string): string
  /** Low-emphasis metadata and reasoning. */
  dim(text: string): string
  /** Brand and tool accents. */
  cyan(text: string): string
  /** Successful tool results and confirmations. */
  green(text: string): string
  /** Warnings and approval prompts. */
  yellow(text: string): string
  /** Errors and failed tools. */
  red(text: string): string
  /** Secondary accent for labels. */
  magenta(text: string): string
  /** Clear the screen and scrollback, or an empty string when color is off. */
  readonly clearScreen: string
}

/**
 * Build one palette that either emits ANSI SGR codes or leaves text plain.
 * @param color - whether ANSI output is enabled.
 * @returns the palette consumed by rendering and the terminal app.
 */
export function createPalette(color: boolean): Palette {
  const wrap = (code: string, text: string): string => color ? `\x1b[${code}m${text}\x1b[0m` : text
  return {
    color,
    bold: text => wrap('1', text),
    italic: text => wrap('3', text),
    dim: text => wrap('2', text),
    cyan: text => wrap('36', text),
    green: text => wrap('32', text),
    yellow: text => wrap('33', text),
    red: text => wrap('31', text),
    magenta: text => wrap('35', text),
    clearScreen: color ? '\x1b[2J\x1b[3J\x1b[H' : '',
  }
}

/**
 * Collapse whitespace and bound one preview string.
 * @param text - raw text from messages, arguments, or tool output.
 * @param limit - maximum output characters before the ellipsis.
 * @returns one single-line preview.
 */
export function compactText(text: string, limit = 160): string {
  const normalized = text.replace(/\s+/gu, ' ').trim()
  if (normalized.length <= limit) return normalized
  return `${normalized.slice(0, Math.max(0, limit - 1))}…`
}

/**
 * Render a short directory label for the banner: replace the home prefix with
 * `~`, then keep only the trailing path segments when still wide.
 * @param cwd - absolute working directory.
 * @param homeDirectory - optional home directory used for the `~` shortening.
 * @param limit - maximum characters before collapsing to trailing segments.
 * @returns compact directory text for display.
 */
export function compactDirectory(cwd: string, homeDirectory?: string, limit = 34): string {
  let value = cwd.trim()
  if (value === '') return ''
  if (homeDirectory !== undefined && homeDirectory.trim() !== '') {
    const home = homeDirectory.trim().replace(/\/+$/u, '')
    if (home !== '' && (value === home || value.startsWith(`${home}/`))) {
      value = `~${value.slice(home.length)}`
    }
  }
  if (value.length <= limit) return value
  const parts = value.split('/').filter(Boolean)
  if (parts.length <= 2) return value
  return `…/${parts.slice(-2).join('/')}`
}

/**
 * Format a tool call's raw JSON arguments as a short, recognizable preview.
 * @param rawArguments - exact argument JSON string from the Session log.
 * @param limit - maximum preview characters.
 * @returns a compact command, path, pattern, or raw argument preview.
 */
export function previewToolArguments(rawArguments: string, limit = 140): string {
  try {
    const parsed: unknown = JSON.parse(rawArguments)
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const record = parsed as Record<string, unknown>
      for (const key of ['command', 'file_path', 'path', 'pattern', 'query']) {
        const value = record[key]
        if (typeof value === 'string' && value.trim() !== '') return compactText(value, limit)
      }
    }
  } catch (parseError: unknown) {
    void parseError
    return compactText(rawArguments, limit)
  }
  return compactText(rawArguments, limit)
}

/** One parsed slash-command invocation. */
export interface SlashCommand {
  /** Lowercase command name without the leading slash. */
  readonly name: string
  /** Remaining argument text without surrounding whitespace. */
  readonly argument: string
}

/**
 * Parse a slash-prefixed input line into a command name and argument.
 * @param line - trimmed or untrimmed input line starting with `/`.
 * @returns the parsed command, or undefined when the line is not a slash command.
 */
export function parseSlashCommand(line: string): SlashCommand | undefined {
  const trimmed = line.trim()
  if (!trimmed.startsWith('/')) return undefined
  const body = trimmed.slice(1)
  const space = body.search(/\s/u)
  if (space === -1) return { name: body.toLowerCase(), argument: '' }
  return { name: body.slice(0, space).toLowerCase(), argument: body.slice(space + 1).trim() }
}

/** Startup facts rendered in the TUI banner. */
export interface BannerInfo {
  /** Active model id. */
  readonly model: string
  /** Active provider route. */
  readonly provider: string
  /** Resolved usable context window, when known. */
  readonly contextWindow?: number | undefined
  /** Working directory for the session. */
  readonly cwd: string
  /** Session id shown for `--resume`. */
  readonly sessionId: string
  /** Human-readable session title, when one has been generated. */
  readonly title?: string | undefined
  /** Whether this process resumed an existing Session. */
  readonly resumed: boolean
  /** Active deterministic task mode. */
  readonly taskMode?: string | undefined
  /** Number of tools visible to the agent, when known. */
  readonly toolCount?: number | undefined
}

/** Terminal geometry used to keep the banner from wrapping over the mouse mark. */
export interface BannerLayout {
  /** Terminal columns reported by the output stream; omit for the default wide layout. */
  readonly columns?: number | undefined
  /** Home directory used to shorten the directory row. */
  readonly homeDirectory?: string | undefined
}

/**
 * Render the opening header shown for a new or resumed Session.
 * @param info - active session facts.
 * @param palette - styling helper.
 * @param layout - optional terminal geometry and home directory for compact rendering.
 * @returns banner text ending in a blank line.
 */
export function renderBanner(info: BannerInfo, palette: Palette, layout: BannerLayout = {}): string {
  const columns = layout.columns
  const stacked = columns !== undefined && columns < 100
  const available = columns === undefined
    ? undefined
    : Math.max(16, stacked ? columns - 10 : columns - MOUSE_LOGO_WIDTH - 12)
  const fit = (value: string): string => available === undefined ? value : compactText(value, available)
  const context = info.contextWindow === undefined ? '' : ` · ctx ${info.contextWindow}`
  const tools = info.toolCount === undefined ? '' : ` · ${info.toolCount} tools`
  const mode = info.taskMode === undefined ? '' : ' · /tools'
  const title = info.title?.trim() || (info.resumed ? 'untitled session' : 'new session')
  const resumed = info.resumed ? ' (resumed)' : ''
  const label = (name: string): string => palette.dim(name.padEnd(7))
  const modelValue = fit(`${info.model} · ${info.provider}${context}`)
  const infoLines: Array<{ readonly label?: string; readonly value: string }> = [
    { value: `${palette.bold(palette.cyan('Mice'))} ${palette.dim('· local terminal agent')}` },
    { label: label('model'), value: palette.bold(modelValue) },
    ...(info.taskMode === undefined ? [] : [{
      label: label('mode'),
      value: palette.cyan(fit(`${info.taskMode}${tools}${mode}`)),
    }]),
    { label: label('cwd'), value: palette.cyan(fit(compactDirectory(info.cwd, layout.homeDirectory))) },
    { label: label('session'), value: palette.bold(fit(title)) },
    { label: label('id'), value: palette.dim(fit(`${info.sessionId}${resumed}`)) },
  ]
  const art = renderMouseArt(palette.color)
  const lines: string[] = []
  if (stacked) {
    lines.push('', ...art.map(line => `  ${line}`), '')
    for (const line of infoLines) {
      lines.push(line.label === undefined ? `  ${line.value}` : `  ${line.label} ${line.value}`)
    }
  } else {
    const infoLineStrings = infoLines.map(line => line.label === undefined ? line.value : `${line.label} ${line.value}`)
    const rows = Math.max(art.length, infoLineStrings.length)
    for (let index = 0; index < rows; index += 1) {
      const left = art[index] ?? ' '.repeat(MOUSE_LOGO_WIDTH)
      const right = infoLineStrings[index]
      lines.push(right === undefined ? `  ${left}` : `  ${left}  ${right}`)
    }
  }
  const help = '/help commands · /tools tools · /plugin plugins · Ctrl-C cancel · Ctrl-D exit'
  const helpLines: string[] = []
  if (columns === undefined) {
    helpLines.push(`  ${palette.dim(help)}`)
  } else {
    let current = ''
    for (const word of help.split(' ')) {
      const candidate = current === '' ? word : `${current} ${word}`
      if (candidate.length > columns - 2 && current !== '') {
        helpLines.push(`  ${palette.dim(current)}`)
        current = word
      } else {
        current = candidate
      }
    }
    if (current !== '') helpLines.push(`  ${palette.dim(current)}`)
  }
  return [
    '',
    ...lines,
    '',
    ...helpLines,
    '',
  ].join('\n')
}

/**
 * Render the slash-command reference.
 * @param palette - styling helper.
 * @returns help text ending in a newline.
 */
export function renderHelp(palette: Palette): string {
  const rows: ReadonlyArray<readonly [string, string]> = [
    ['/help', 'show this help'],
    ['/model [tag|use <tag>|available]', 'show/switch the model, download and switch, or list downloadable models'],
    ['/models [use|pull|delete <tag>|recommend [task]|guide]', 'pick, list, download, select, delete, recommend, or guide local models'],
    ['/models hf <url> [--quant <tag>] [--no-select] [--force]', 'pick a quantization, precheck, install, and switch to a Hugging Face GGUF model'],
    ['/connect [id|id off]', 'list and connect curated remote MCP tools (GitHub, Slack, Notion, Google...)'],
    ['/plugin [list|add|remove|enable|disable|rows|toggle|mcp]', 'manage profile bundles, plugin rows, and pasted MCP servers'],
    ['/remember <fact>', 'save a durable user preference or fact'],
    ['/learn <title>: <steps>', 'save a reusable project procedure'],
    ['/memory [query|recent|status|consolidate|forget <id>|clear]', 'search or manage saved local memory'],
    ['/skills [query]', 'list or search saved procedural skills'],
    ['/context', 'show structured working-memory slots'],
    ['/search [status|json]', 'show search provider status or SearXNG patch help'],
    ['/browser [status|on|off|headed|headless|install]', 'toggle browser tools or install matching Chromium (on by default)'],
    ['/open <path|url>', 'open a file, folder, or website on this device'],
    ['/profile', 'show model context and capabilities'],
    ['/tools', 'list tools visible to the model'],
    ['/task [mode]', 'show or switch the deterministic tool mode'],
    ['/permission [preset]', 'show or switch the permission preset'],
    ['/new', 'start a fresh saved session'],
    ['/clear', 'clear the terminal screen'],
    ['/trace [on|off|spans]', 'toggle tool tracing or show recent trace spans'],
    ['/think [on|off]', 'toggle model thinking output when supported'],
    ['/export [path]', 'export the session trace as JSONL'],
    ['/exit, /quit', 'leave Mice'],
  ]
  const width = Math.max(...rows.map(([command]) => command.length))
  return `${[
    `${palette.cyan('▸')} ${palette.bold(palette.cyan('mice'))} ${palette.dim('·')} ${palette.bold('Commands')}`,
    ...rows.map(([command, description]) => `  ${palette.cyan(command.padEnd(width))}  ${palette.dim(description)}`),
    '',
  ].join('\n')}`
}

/**
 * Render a one-line model catalog entry.
 * @param model - model id.
 * @param description - optional adapter description.
 * @param selected - whether this is the session's current model.
 * @param palette - styling helper.
 * @returns formatted catalog line ending in a newline.
 */
export function renderModelLine(model: string, description: string | undefined, selected: boolean, palette: Palette): string {
  const marker = selected ? palette.green('*') : ' '
  const suffix = description === undefined || description === '' ? '' : `  ${palette.dim(description)}`
  return `${marker} ${model}${suffix}\n`
}

/** Stateful terminal renderer for streamed assistant Markdown text. */
export interface MarkdownStream {
  /** Append streamed text and return formatted complete lines. */
  push(delta: string): string
  /** Flush any buffered partial line and reset fence state. */
  flush(): string
}

interface MarkdownState {
  inFence: boolean
}

const INLINE_MARKDOWN = new RegExp([
  '`[^`\\n]+`',
  '\\*\\*[^*\\n]+\\*\\*',
  '__[^_\\n]+__',
  '(?<![A-Za-z0-9])\\*(?!\\s)[^*\\n]*?(?<!\\s)\\*(?![A-Za-z0-9])',
  '(?<![A-Za-z0-9])_(?!\\s)[^_\\n]*?(?<!\\s)_(?![A-Za-z0-9])',
  '\\[[^\\]\\n]+\\]\\([^)\\s]+\\)',
].join('|'), 'gu')

function formatInline(text: string, palette: Palette): string {
  return text.replace(INLINE_MARKDOWN, (match) => {
    if (match.startsWith('`')) return palette.cyan(match.slice(1, -1))
    if (match.startsWith('**')) return palette.bold(match.slice(2, -2))
    if (match.startsWith('__')) return palette.bold(match.slice(2, -2))
    if (match.startsWith('[')) {
      const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/u.exec(match)
      if (link === null) return match
      const [, label, url] = link
      if (label === undefined || url === undefined) return match
      return label === url ? label : `${label} (${url})`
    }
    return palette.italic(match.slice(1, -1))
  })
}

function formatMarkdownLine(line: string, palette: Palette, state: MarkdownState): string | undefined {
  const fence = /^\s*```/u.test(line)
  if (fence) {
    state.inFence = !state.inFence
    return undefined
  }
  if (state.inFence) return palette.cyan(line)
  if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/u.test(line)) return palette.dim('----------')
  if (/^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$/u.test(line)) return undefined
  const heading = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/u.exec(line)
  if (heading !== null) return palette.bold(formatInline(heading[1] ?? '', palette))
  const quote = /^\s{0,3}>\s?(.*)$/u.exec(line)
  if (quote !== null) return palette.dim(formatInline(quote[1] ?? '', palette))
  if (line.includes('|')) {
    const cells = line.replace(/^\s*\|/u, '').replace(/\|\s*$/u, '').split('|').map(cell => cell.trim())
    if (cells.length >= 2) return cells.map(cell => formatInline(cell, palette)).join('  ')
  }
  const bullet = /^(\s*)[-*+]\s+(.*)$/u.exec(line)
  if (bullet !== null) return `${bullet[1] ?? ''}- ${formatInline(bullet[2] ?? '', palette)}`
  return formatInline(line, palette)
}

/**
 * Create a line-buffered formatter that strips Markdown indicators and emits
 * terminal styling for streamed assistant text.
 * @param palette - ANSI styling helper; plain output still removes indicators.
 * @returns a stateful markdown stream with push and flush operations.
 */
export function createMarkdownStream(palette: Palette): MarkdownStream {
  let buffer = ''
  const state: MarkdownState = { inFence: false }
  return {
    push(delta: string): string {
      buffer += delta.replace(/\r\n?/gu, '\n')
      let output = ''
      let newline = buffer.indexOf('\n')
      while (newline !== -1) {
        const line = buffer.slice(0, newline)
        buffer = buffer.slice(newline + 1)
        const formatted = formatMarkdownLine(line, palette, state)
        if (formatted !== undefined) output += `${formatted}\n`
        newline = buffer.indexOf('\n')
      }
      return output
    },
    flush(): string {
      const line = buffer
      buffer = ''
      const formatted = line === '' ? undefined : formatMarkdownLine(line, palette, state)
      state.inFence = false
      return formatted ?? ''
    },
  }
}

/**
 * Format a complete assistant message as terminal text with Markdown
 * indicators removed.
 * @param text - complete model-generated text.
 * @param palette - ANSI styling helper.
 * @returns formatted terminal text without a forced trailing newline.
 */
export function formatMarkdownText(text: string, palette: Palette): string {
  const stream = createMarkdownStream(palette)
  return `${stream.push(text)}${stream.flush()}`
}

/**
 * Remove Markdown rich-text indicators from plain text without ANSI styling.
 * @param text - raw text from model output or tool results.
 * @returns plain text with Markdown markers removed.
 */
export function stripMarkdown(text: string): string {
  return formatMarkdownText(text, createPalette(false))
}

/**
 * Format an elapsed duration for status lines and wake-up notices.
 * @param milliseconds - elapsed duration in milliseconds.
 * @returns compact duration such as `850ms`, `4.2s`, or `1m 12s`.
 */
export function formatDuration(milliseconds: number): string {
  const safe = Math.max(0, Math.round(milliseconds))
  if (safe < 1000) return `${safe}ms`
  const seconds = safe / 1000
  if (seconds < 60) return `${seconds.toFixed(1)}s`
  const minutes = Math.floor(seconds / 60)
  const remainder = Math.round(seconds - minutes * 60)
  return `${minutes}m ${remainder}s`
}

/**
 * Convert an unknown thrown value to a concise user-facing message.
 * @param error - caught value.
 * @returns message text with an error prefix stripped when present.
 */
export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}
