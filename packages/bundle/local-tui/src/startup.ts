/**
 * The interactive terminal profile's command-line provider: parses the first
 * prompt, saved-session resume, model override, permission preset, and color
 * and trace switches, then publishes {@link TUI_STARTUP_SERVICE}. The runner
 * consumes that service through its injected config expressions, matching the
 * headless startup pattern.
 * @module @deepseek-ai/dsh-local-tui/startup
 */

import { isAbsolute } from 'node:path'
import { Command } from 'commander'
import type { Context } from '@deepseek-ai/cordis'
import { parseCmdline } from '@deepseek-ai/dsh-cmdline'
import { DEFAULT_TASK_MODE, TASK_MODES, isTaskMode, type TaskMode } from './modes.ts'

/** Stable Cordis plugin name. */
export const name = 'local-tui-startup'

/** Services required before the interactive command line can parse. */
export const inject = ['cmdlineArgs']

/** Service provided by this plugin and injected by the terminal runner row. */
export const TUI_STARTUP_SERVICE = 'tuiStartup'

/** Parsed values the interactive terminal runner reads from its config. */
export interface TuiStartupValues {
  /** Optional first prompt; absent starts at the idle prompt. */
  prompt: string | undefined
  /** Exact saved Session to resume; absent starts a new Session. */
  resumeSessionId: string | undefined
  /** Local model tag override for this process; absent uses the selected model. */
  model: string | undefined
  /** Permission preset applied to the session; absent keeps the profile default. */
  permissionMode: string | undefined
  /** Whether tool calls and results stay visible; true unless --no-trace is passed. */
  trace: boolean
  /** Whether ANSI styling is allowed; false after --no-color. */
  color: boolean
  /** Explicit additional sandbox write roots from --add-dir. */
  additionalWritableRoots: string[]
  /** Deterministic tool-surface mode for the session. */
  taskMode: TaskMode
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Parsed arguments of this interactive terminal invocation. */
    tuiStartup: TuiStartupValues
  }
}

/**
 * Build the interactive command line owned by `dsh --profile local-tui`.
 * @returns a fresh command so tests and repeated parses do not share state.
 */
function tuiCommand(): Command {
  return new Command()
    .name('mice')
    .description('Interactive terminal coding agent for local Ollama models. Type a request, then use /help for commands; /exit or Ctrl-D leaves.')
    .helpOption('-h, --help', 'show this help')
    .option('--resume <session-id>', 'resume a saved Session by id instead of starting a new one')
    .option('--model <tag>', 'use this installed local model for this invocation without changing the saved selection')
    .option('--permission-mode <preset>', 'select a workspace permission preset for this invocation')
    .option('--no-trace', 'hide tool-call and tool-result lines')
    .option('--trace', 'show tool-call and tool-result lines (default)')
    .option('--no-color', 'disable ANSI color styling')
    .option('--add-dir <path>', 'allow an additional physical absolute directory under workspace-write (repeatable)', (value: string, previous?: string[]) => [...previous ?? [], value])
    .option('--task <mode>', `narrow the tool surface deterministically (${TASK_MODES.join(', ')}; default ${DEFAULT_TASK_MODE})`)
    .argument('[prompt...]', 'optional first prompt; words are joined by spaces, and `-` reads a single prompt from stdin')
    .addHelpText('after', `
Examples:
  mice                                              start the interactive terminal agent
  mice "fix the failing test"                       start with an initial request
  mice --resume session-…                            continue a saved conversation
  mice --model qwen3.5:4b                            override the local model for this run
  mice --permission-mode read-only                   stay read-only for this run
  mice --task search "find the Node.js release notes"  use only web_search and web_fetch
`)
}

/**
 * Parse the interactive arguments and provide {@link TUI_STARTUP_SERVICE}.
 * Help and rejected grammar exit through the launcher before the service is
 * published, leaving the runner row pending.
 * @param ctx - plugin context carrying `cmdlineArgs` and `appExit`.
 */
export function apply(ctx: Context): void {
  const program = tuiCommand()
  program.action(() => {
    if (program.args.length > 1 && program.args.includes('-')) {
      program.error('error: `-` must be the only prompt argument')
    }
    const joined = program.args.join(' ')
    if (program.args.length > 0 && joined.trim() === '') {
      program.error('error: a prompt must not be blank')
    }
    const options = program.opts<{
      resume?: string
      model?: string
      permissionMode?: string
      trace?: boolean
      color?: boolean
      addDir?: string[]
      task?: string
    }>()
    const resumeSessionId = options.resume
    if (resumeSessionId !== undefined && resumeSessionId.trim() === '') {
      program.error('error: --resume requires a non-empty session id')
    }
    const model = options.model
    if (model !== undefined && model.trim() === '') {
      program.error('error: --model requires a non-empty model tag')
    }
    const permissionMode = options.permissionMode
    if (permissionMode !== undefined && permissionMode.trim() === '') {
      program.error('error: --permission-mode requires a non-empty preset name')
    }
    if (options.addDir?.some(path => !isAbsolute(path) || path.includes('\0')) === true) {
      program.error('error: --add-dir requires an absolute directory path in the execution environment')
    }
    const rawTask = options.task ?? DEFAULT_TASK_MODE
    if (!isTaskMode(rawTask)) {
      program.error(`error: --task must be one of ${TASK_MODES.join(', ')}`)
      return
    }
    const task = rawTask
    ctx.provide(TUI_STARTUP_SERVICE, {
      prompt: program.args.length === 0 ? undefined : joined,
      resumeSessionId: resumeSessionId === undefined ? undefined : resumeSessionId.trim(),
      model: model === undefined ? undefined : model.trim(),
      permissionMode: permissionMode === undefined ? undefined : permissionMode.trim(),
      trace: options.trace !== false,
      color: options.color !== false,
      additionalWritableRoots: [...new Set(options.addDir ?? [])],
      taskMode: task,
    } satisfies TuiStartupValues)
  })
  parseCmdline(ctx, program)
}
