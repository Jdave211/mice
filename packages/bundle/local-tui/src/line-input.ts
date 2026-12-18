/**
 * Terminal input seam for the interactive app. The shipped implementation uses
 * Node's readline for line editing, history, and raw Ctrl-C delivery; tests can
 * drive the same {@link LineInput} contract without a TTY.
 * @module @deepseek-ai/dsh-local-tui/line-input
 */

import { createInterface } from 'node:readline'

/** Readable input face used by the terminal app. */
export interface TuiInput extends NodeJS.ReadableStream {
  /** Whether this stream is attached to a terminal. */
  readonly isTTY?: boolean | undefined
}

/** Writable output face used by the terminal app. */
export interface TuiOutput extends NodeJS.WritableStream {
  /** Whether this stream is attached to a terminal. */
  readonly isTTY?: boolean | undefined
  /** Current terminal width when known. */
  readonly columns?: number | undefined
}

/** Line-oriented interactive input with a replaceable prompt. */
export interface LineInput {
  /**
   * Subscribe to submitted lines.
   * @param handler - invoked once per newline-terminated line.
   * @returns a disposer removing the listener.
   */
  onLine(handler: (line: string) => void): () => void
  /**
   * Subscribe to Ctrl-C interrupts.
   * @param handler - invoked when readline receives SIGINT.
   * @returns a disposer removing the listener.
   */
  onInterrupt(handler: () => void): () => void
  /**
   * Subscribe to input close (Ctrl-D or stream end).
   * @param handler - invoked once when the line reader closes.
   * @returns a disposer removing the listener.
   */
  onClose(handler: () => void): () => void
  /**
   * Set the prompt drawn by the next {@link prompt} call.
   * @param prompt - prompt text, possibly containing ANSI styling.
   */
  setPrompt(prompt: string): void
  /** Draw the configured prompt and resume line editing. */
  prompt(): void
  /** Close the underlying input; idempotent. */
  close(): void
}

/**
 * Create the real readline-backed input for a terminal or pipe.
 * @param input - process stdin or a test stream.
 * @param output - process stdout or a test sink.
 * @returns the line input consumed by {@link TuiApp}.
 */
export function createReadlineInput(input: TuiInput, output: TuiOutput): LineInput {
  const terminal = input.isTTY === true && output.isTTY === true
  const rl = createInterface({
    input,
    output,
    terminal,
    historySize: 500,
    removeHistoryDuplicates: true,
    tabSize: 2,
  })
  let closed = false
  return {
    onLine(handler) {
      rl.on('line', handler)
      return () => { rl.off('line', handler) }
    },
    onInterrupt(handler) {
      rl.on('SIGINT', handler)
      return () => { rl.off('SIGINT', handler) }
    },
    onClose(handler) {
      const listener = (): void => { handler() }
      rl.on('close', listener)
      return () => { rl.off('close', listener) }
    },
    setPrompt(prompt) {
      rl.setPrompt(prompt)
    },
    prompt() {
      if (!closed) rl.prompt()
    },
    close() {
      if (closed) return
      closed = true
      rl.close()
      // Closing readline alone does not release a TTY stream's active handle;
      // pausing input lets the launcher's exitCode drain the process.
      input.pause()
    },
  }
}
