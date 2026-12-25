/**
 * Terminal input seam for the interactive app. The shipped implementation uses
 * Node's readline for line editing, history, and raw Ctrl-C delivery; tests can
 * drive the same {@link LineInput} contract without a TTY.
 * @module @mice-ai/mice-local-tui/line-input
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

/** Navigation key delivered while an interactive selector captures terminal input. */
export interface TuiKey {
  /** Raw terminal sequence for the key. */
  readonly sequence: string
  /** Normalized key name such as `up`, `down`, `return`, or `escape`. */
  readonly name?: string | undefined
  /** Whether Ctrl was held. */
  readonly ctrl?: boolean | undefined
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
  /**
   * Draw the configured prompt and resume line editing.
   * @param preserveCursor - keep the typed line content when refreshing a status prompt.
   */
  prompt(preserveCursor?: boolean): void
  /** Clear any partially typed input without submitting it. */
  clearInput(): void
  /** Close the underlying input; idempotent. */
  close(): void
  /** Whether raw terminal keys can be captured for arrow-key selection. */
  readonly supportsKeyCapture?: boolean | undefined
  /**
   * Temporarily capture terminal keypresses for an interactive selector while
   * suspending line editing. Calling the returned disposer restores normal input.
   * @param handler - invoked for each captured terminal key.
   * @returns a disposer that releases key capture.
   */
  captureKeys?(handler: (key: TuiKey) => void): () => void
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
  let activeCapture: (() => void) | undefined
  const closeHandlers = new Set<() => void>()
  const finishClose = (): void => {
    if (closed) return
    closed = true
    activeCapture?.()
    if (terminal) output.write('\r\x1b[2K')
    input.pause()
    for (const handler of [...closeHandlers]) handler()
  }
  rl.on('close', finishClose)
  // Ctrl-D is advertised as exit; handle it even when the line still has text
  // (readline's built-in binding only deletes a character on a non-empty line).
  const onKeypress = (_sequence: string, key?: { readonly name?: string; readonly ctrl?: boolean }): void => {
    if (!closed && activeCapture === undefined && key?.ctrl === true && key.name === 'd') rl.close()
  }
  input.on('keypress', onKeypress)
  const base: LineInput = {
    onLine(handler) {
      rl.on('line', handler)
      return () => { rl.off('line', handler) }
    },
    onInterrupt(handler) {
      rl.on('SIGINT', handler)
      return () => { rl.off('SIGINT', handler) }
    },
    onClose(handler) {
      closeHandlers.add(handler)
      return () => { closeHandlers.delete(handler) }
    },
    setPrompt(prompt) {
      rl.setPrompt(prompt)
    },
    prompt(preserveCursor = false) {
      if (!closed) rl.prompt(preserveCursor)
    },
    clearInput() {
      if (!closed) rl.write(null, { ctrl: true, name: 'u' })
    },
    close() {
      if (closed) return
      rl.close()
      finishClose()
    },
    supportsKeyCapture: terminal,
  }
  if (!terminal) return base
  return {
    ...base,
    captureKeys(handler) {
      if (closed) return () => {}
      activeCapture?.()
      const mutable = rl as typeof rl & { _ttyWrite: (sequence: string, key?: { readonly name?: string; readonly ctrl?: boolean }) => void }
      const originalTtyWrite = mutable._ttyWrite
      let released = false
      const release = (): void => {
        if (released) return
        released = true
        input.off('keypress', onKeypressCapture)
        mutable._ttyWrite = originalTtyWrite
        if (activeCapture === release) activeCapture = undefined
      }
      const onKeypressCapture = (
        sequence: string | undefined,
        key?: { readonly name?: string; readonly ctrl?: boolean; readonly sequence?: string },
      ): void => {
        handler({
          sequence: typeof sequence === 'string' ? sequence : (key?.sequence ?? ''),
          ...(key?.name === undefined ? {} : { name: key.name }),
          ...(key?.ctrl === undefined ? {} : { ctrl: key.ctrl }),
        })
      }
      mutable._ttyWrite = () => {}
      input.on('keypress', onKeypressCapture)
      activeCapture = release
      return release
    },
  }
}
