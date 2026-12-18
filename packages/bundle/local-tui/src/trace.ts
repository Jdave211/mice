/**
 * Structured local trace spans for Mice terminal sessions. Spans are written as
 * JSONL under the configured trace directory and kept in memory for `/trace spans`
 * inspection; failures to write spans never fail a turn.
 * @module @deepseek-ai/dsh-local-tui/trace
 */

import { appendFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'

/** Span category recorded around a model, tool, memory, context, or loop operation. */
export type TraceSpanKind = 'turn' | 'model' | 'tool' | 'memory' | 'context' | 'compaction' | 'consolidation'

/** One completed trace span. */
export interface TraceSpan {
  /** Trace id shared by all spans of one session or eval run. */
  readonly traceId: string
  /** Unique span id within the trace. */
  readonly spanId: string
  /** Optional parent span id. */
  readonly parentSpanId?: string | undefined
  /** Span category. */
  readonly kind: TraceSpanKind
  /** Human-readable span name such as tool or step label. */
  readonly name: string
  /** Span start epoch milliseconds. */
  readonly startedAt: number
  /** Span end epoch milliseconds. */
  readonly endedAt: number
  /** Duration in milliseconds. */
  readonly durationMs: number
  /** Terminal outcome. */
  readonly status: 'ok' | 'error' | 'cancelled'
  /** Structured non-sensitive attributes such as tokens, model, or error category. */
  readonly attrs?: Readonly<Record<string, string | number | boolean>> | undefined
  /** Optional error message for failed spans. */
  readonly error?: string | undefined
}

/** Sink for completed trace spans. */
export interface TraceRecorder {
  /** Persist one completed span. */
  record(span: TraceSpan): Promise<void> | void
  /** Wait for queued span writes before shutdown when supported. */
  flush?(): Promise<void> | void
}

/** Options for {@link LocalTraceRecorder}. */
export interface LocalTraceRecorderOptions {
  /** Directory receiving one `<traceId>.jsonl` file per trace. */
  readonly directory: string
  /** Optional writer override used by tests. */
  readonly append?: (path: string, line: string) => Promise<void>
}

/** JSONL trace recorder writing one file per trace id. */
export class LocalTraceRecorder implements TraceRecorder {
  private readonly directory: string
  private readonly appendLine: (path: string, line: string) => Promise<void>
  private queue: Promise<void> = Promise.resolve()

  constructor(options: LocalTraceRecorderOptions) {
    this.directory = options.directory
    this.appendLine = options.append ?? (async (path, line) => {
      await mkdir(this.directory, { recursive: true })
      await appendFile(path, line, 'utf8')
    })
  }

  record(span: TraceSpan): Promise<void> {
    const path = join(this.directory, `${span.traceId.replace(/[^A-Za-z0-9_.-]/gu, '_')}.jsonl`)
    const line = `${JSON.stringify(span)}\n`
    const next = this.queue.then(() => this.appendLine(path, line), () => this.appendLine(path, line))
    this.queue = next.then(() => undefined, () => undefined)
    return next
  }

  /** Wait until all queued span writes have settled. */
  async flush(): Promise<void> {
    await this.queue
  }
}

/**
 * Format recent spans for `/trace spans`.
 * @param spans - recorded spans in chronological order.
 * @param limit - maximum trailing spans to include.
 * @returns formatted multi-line span list.
 */
export function formatTraceSpans(spans: readonly TraceSpan[], limit = 20): string {
  if (spans.length === 0) return 'No trace spans recorded yet.'
  const rows = spans.slice(-limit).map((span) => {
    let mark = '■'
    if (span.status === 'ok') mark = '✓'
    else if (span.status === 'error') mark = '✗'
    const attrs = span.attrs === undefined
      ? ''
      : Object.entries(span.attrs).map(([key, value]) => `${key}=${String(value)}`).join(' ')
    return `  ${mark} ${span.kind.padEnd(12)} ${span.name.padEnd(18)} ${String(span.durationMs).padStart(6)}ms${attrs === '' ? '' : `  ${attrs}`}`
  })
  return rows.join('\n')
}
