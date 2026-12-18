/**
 * Process stream substitutions used by the interactive terminal runner; tests
 * replace these with in-memory streams without touching the real terminal.
 * @module @deepseek-ai/dsh-local-tui/runner-internals
 */

import type { TuiInput, TuiOutput } from './line-input.ts'

/** Process streams consumed by the local TUI runner. */
export const internals: {
  stdin: TuiInput
  stdout: TuiOutput
  stderr: NodeJS.WritableStream
} = {
  stdin: process.stdin,
  stdout: process.stdout,
  stderr: process.stderr,
}
