/**
 * Pure eval metrics, baseline comparison, and regression-gate helpers for
 * `mice models eval`. Kept separate from the command so thresholds and trace
 * history behavior are unit-testable without an Ollama server.
 * @module @deepseek-ai/dsh-local-models/eval-metrics
 */

/** One persisted eval result record from `evals.jsonl`. */
export interface EvalRecord {
  /** ISO timestamp when the run completed. */
  readonly time?: string | undefined
  /** Run trace id shared by records from one eval invocation. */
  readonly traceId?: string | undefined
  /** Model tag evaluated. */
  readonly model: string
  /** Suite name: core or agent. */
  readonly suite: string
  /** Test name. */
  readonly test: string
  /** Whether the test passed. */
  readonly ok: boolean
  /** Latency in milliseconds. */
  readonly ms: number
  /** Failure detail or passing summary. */
  readonly detail: string
  /** Total prompt + completion tokens when reported. */
  readonly tokens?: number | undefined
}

/** Aggregated metrics for one set of eval records. */
export interface EvalSummary {
  /** Number of test records. */
  readonly total: number
  /** Number of passed tests. */
  readonly passed: number
  /** Number of failed tests. */
  readonly failed: number
  /** Pass fraction from 0 to 1. */
  readonly passRate: number
  /** Mean latency in milliseconds. */
  readonly avgMs: number
  /** Mean tokens when every record reported tokens; otherwise undefined. */
  readonly avgTokens?: number | undefined
  /** Sum of reported tokens when available. */
  readonly totalTokens?: number | undefined
}

/** Baseline found for one model and suite. */
export interface EvalBaseline {
  /** Trace id of the baseline run. */
  readonly traceId: string
  /** Aggregated baseline metrics. */
  readonly summary: EvalSummary
  /** Baseline records included in the summary. */
  readonly records: readonly EvalRecord[]
}

/** Configurable pass/latency/token thresholds for an eval run. */
export interface EvalGateThresholds {
  /** Minimum pass fraction; defaults to 1. */
  readonly minPassRate?: number | undefined
  /** Maximum mean latency in milliseconds when set. */
  readonly maxAvgMs?: number | undefined
  /** Allowed latency increase over the baseline in percent when set. */
  readonly maxLatencyRegressionPct?: number | undefined
  /** Allowed token increase over the baseline in percent when set. */
  readonly maxTokenRegressionPct?: number | undefined
}

/** Outcome of applying eval thresholds and baseline comparison. */
export interface EvalGateResult {
  /** Whether all configured checks passed. */
  readonly ok: boolean
  /** Human-readable violation reasons. */
  readonly reasons: readonly string[]
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  return value as Record<string, unknown>
}

/**
 * Summarize pass rate, latency, and token usage for eval records.
 * @param records - eval result records.
 * @returns aggregated summary metrics.
 */
export function summarizeEvalRecords(records: readonly EvalRecord[]): EvalSummary {
  const total = records.length
  const passed = records.filter(record => record.ok).length
  const failed = total - passed
  const passRate = total === 0 ? 0 : passed / total
  const avgMs = total === 0 ? 0 : records.reduce((sum, record) => sum + record.ms, 0) / total
  const tokenRecords = records.filter(record => typeof record.tokens === 'number')
  const hasAllTokens = total > 0 && tokenRecords.length === total
  const totalTokens = hasAllTokens ? tokenRecords.reduce((sum, record) => sum + (record.tokens ?? 0), 0) : undefined
  return {
    total,
    passed,
    failed,
    passRate,
    avgMs: Math.round(avgMs),
    ...(hasAllTokens && totalTokens !== undefined
      ? { avgTokens: Math.round(totalTokens / total), totalTokens }
      : {}),
  }
}

/**
 * Parse JSONL eval history, ignoring malformed or legacy lines.
 * @param text - JSONL history file contents.
 * @returns valid eval records in file order.
 */
export function parseEvalHistory(text: string): EvalRecord[] {
  const records: EvalRecord[] = []
  for (const line of text.split(/\r?\n/u)) {
    const trimmed = line.trim()
    if (trimmed === '') continue
    let parsed: unknown
    try {
      parsed = JSON.parse(trimmed)
    } catch (_malformedJsonLine) {
      continue
    }
    const record = asRecord(parsed)
    if (record === undefined) continue
    if (typeof record.model !== 'string' || typeof record.suite !== 'string' || typeof record.test !== 'string') continue
    if (typeof record.ok !== 'boolean' || typeof record.ms !== 'number' || typeof record.detail !== 'string') continue
    records.push({
      model: record.model,
      suite: record.suite,
      test: record.test,
      ok: record.ok,
      ms: record.ms,
      detail: record.detail,
      ...(typeof record.time === 'string' ? { time: record.time } : {}),
      ...(typeof record.traceId === 'string' ? { traceId: record.traceId } : {}),
      ...(typeof record.tokens === 'number' ? { tokens: record.tokens } : {}),
    })
  }
  return records
}

/**
 * Find the most recent prior run for one model and suite from eval history.
 * @param history - parsed eval records.
 * @param model - exact model tag.
 * @param suite - suite filter or all.
 * @param excludeTraceId - current trace id to exclude from baseline selection.
 * @returns latest baseline run, or undefined when none exists.
 */
export function findLatestBaseline(
  history: readonly EvalRecord[],
  model: string,
  suite: 'core' | 'agent' | 'usecases' | 'all',
  excludeTraceId?: string,
): EvalBaseline | undefined {
  const groups = new Map<string, { records: EvalRecord[]; order: number; time: string }>()
  let order = 0
  for (const record of history) {
    if (record.model !== model) continue
    if (suite !== 'all' && record.suite !== suite) continue
    if (record.traceId === undefined || record.traceId === excludeTraceId) continue
    order += 1
    const existing = groups.get(record.traceId)
    if (existing === undefined) {
      groups.set(record.traceId, { records: [record], order, time: record.time ?? '' })
    } else {
      existing.records.push(record)
      existing.order = order
      if ((record.time ?? '') > existing.time) existing.time = record.time ?? ''
    }
  }
  let best: { traceId: string; records: EvalRecord[]; order: number; time: string } | undefined
  for (const [traceId, group] of groups) {
    if (best === undefined || group.order > best.order) best = { traceId, ...group }
  }
  if (best === undefined) return undefined
  return { traceId: best.traceId, summary: summarizeEvalRecords(best.records), records: best.records }
}

/**
 * Apply pass-rate, latency, token, and regression thresholds.
 * @param current - current run summary.
 * @param baseline - prior baseline run when available.
 * @param thresholds - configured gate thresholds.
 * @returns gate decision and violation reasons.
 */
export function evaluateEvalGate(
  current: EvalSummary,
  baseline: EvalBaseline | undefined,
  thresholds: EvalGateThresholds = {},
): EvalGateResult {
  const reasons: string[] = []
  const minPassRate = thresholds.minPassRate ?? 1
  if (current.passRate + 1e-9 < minPassRate) {
    reasons.push(`pass rate ${(current.passRate * 100).toFixed(1)}% is below minimum ${(minPassRate * 100).toFixed(1)}%`)
  }
  if (thresholds.maxAvgMs !== undefined && current.avgMs > thresholds.maxAvgMs) {
    reasons.push(`average latency ${current.avgMs}ms exceeds ${thresholds.maxAvgMs}ms`)
  }
  if (baseline !== undefined) {
    if (thresholds.maxLatencyRegressionPct !== undefined && baseline.summary.avgMs > 0) {
      const limit = baseline.summary.avgMs * (1 + thresholds.maxLatencyRegressionPct / 100)
      if (current.avgMs > limit) {
        reasons.push(`average latency ${current.avgMs}ms regressed over baseline ${baseline.summary.avgMs}ms by more than ${thresholds.maxLatencyRegressionPct}%`)
      }
    }
    const baselineTokens = baseline.summary.avgTokens
    const currentTokens = current.avgTokens
    const maxTokenRegressionPct = thresholds.maxTokenRegressionPct
    const tokenRegression = maxTokenRegressionPct !== undefined && baselineTokens !== undefined
      && baselineTokens > 0 && currentTokens !== undefined
    if (tokenRegression && maxTokenRegressionPct !== undefined && baselineTokens !== undefined && currentTokens !== undefined) {
      const limit = baselineTokens * (1 + maxTokenRegressionPct / 100)
      if (currentTokens > limit) {
        reasons.push(`average tokens ${currentTokens} regressed over baseline ${baselineTokens} by more than ${maxTokenRegressionPct}%`)
      }
    }
  }
  return { ok: reasons.length === 0, reasons }
}

/**
 * Render one summary line for console output.
 * @param label - leading label.
 * @param summary - summary metrics.
 * @returns single summary line.
 */
export function formatEvalSummary(label: string, summary: EvalSummary): string {
  const tokens = summary.avgTokens === undefined ? '' : ` · avg ${summary.avgTokens} tok`
  return `${label}: ${summary.passed}/${summary.total} passed (${(summary.passRate * 100).toFixed(1)}%) · avg ${summary.avgMs}ms${tokens}`
}

/**
 * Render compact baseline comparison lines.
 * @param current - current run summary.
 * @param baseline - prior baseline run when available.
 * @returns baseline and delta lines.
 */
export function formatEvalComparison(current: EvalSummary, baseline: EvalBaseline | undefined): string[] {
  if (baseline === undefined) return ['Baseline: none recorded for this model/suite yet']
  const passDelta = Math.round((current.passRate - baseline.summary.passRate) * 1000) / 10
  const msDelta = current.avgMs - baseline.summary.avgMs
  const parts = [
    `pass ${passDelta >= 0 ? '+' : ''}${passDelta.toFixed(1)}pp`,
    `latency ${msDelta >= 0 ? '+' : ''}${msDelta}ms`,
  ]
  if (current.avgTokens !== undefined && baseline.summary.avgTokens !== undefined) {
    const tokenDelta = current.avgTokens - baseline.summary.avgTokens
    parts.push(`tokens ${tokenDelta >= 0 ? '+' : ''}${tokenDelta}`)
  }
  return [
    formatEvalSummary(`Baseline (${baseline.traceId})`, baseline.summary),
    `Delta vs baseline: ${parts.join(' · ')}`,
  ]
}
