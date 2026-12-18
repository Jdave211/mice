import { describe, expect, it } from 'vitest'
import {
  evaluateEvalGate,
  findLatestBaseline,
  formatEvalComparison,
  formatEvalSummary,
  parseEvalHistory,
  summarizeEvalRecords,
  type EvalRecord,
} from '../src/eval-metrics.ts'

function record(overrides: Partial<EvalRecord> = {}): EvalRecord {
  return {
    time: '2026-12-17T00:00:00Z',
    traceId: 'eval-1',
    model: 'qwen3.5:4b',
    suite: 'core',
    test: 'tool-call',
    ok: true,
    ms: 100,
    detail: 'ok',
    tokens: 50,
    ...overrides,
  }
}

describe('eval metrics', () => {
  it('summarizes pass rate, latency, and token averages', () => {
    const summary = summarizeEvalRecords([
      record(),
      record({ ok: false, ms: 300, tokens: 150, traceId: 'eval-1', test: 'json-schema' }),
    ])
    expect(summary).toEqual({ total: 2, passed: 1, failed: 1, passRate: 0.5, avgMs: 200, avgTokens: 100, totalTokens: 200 })
    expect(summarizeEvalRecords([])).toEqual({ total: 0, passed: 0, failed: 0, passRate: 0, avgMs: 0 })
    expect(summarizeEvalRecords([record({ tokens: undefined })]).avgTokens).toBeUndefined()
  })

  it('parses eval history and selects the latest baseline for a model and suite', () => {
    const history = parseEvalHistory([
      JSON.stringify(record({ traceId: 'old', ok: false, ms: 200, time: '2026-12-16T00:00:00Z' })),
      'not json',
      JSON.stringify({ legacy: true }),
      JSON.stringify(record({ traceId: 'new-1', suite: 'core', ms: 120, time: '2026-12-17T01:00:00Z' })),
      JSON.stringify(record({ traceId: 'new-1', suite: 'agent', test: 'tool-args', ms: 180, time: '2026-12-17T01:00:01Z' })),
      JSON.stringify(record({ traceId: 'other-model', model: 'other', ms: 10 })),
      JSON.stringify(record({ traceId: 'new-2', suite: 'agent', test: 'tool-args', ms: 400, time: '2026-12-17T02:00:00Z' })),
    ].join('\n'))
    expect(history).toHaveLength(5)
    expect(findLatestBaseline(history, 'qwen3.5:4b', 'core', 'new-2')?.traceId).toBe('new-1')
    expect(findLatestBaseline(history, 'qwen3.5:4b', 'all', 'new-2')?.records).toHaveLength(2)
    expect(findLatestBaseline(history, 'qwen3.5:4b', 'agent', 'new-2')?.traceId).toBe('new-1')
    expect(findLatestBaseline(history, 'qwen3.5:4b', 'core', 'new-1')?.traceId).toBe('old')
    expect(findLatestBaseline(history, 'missing', 'all')).toBeUndefined()
  })

  it('gates pass rate, latency, and regression thresholds', () => {
    const baseline = {
      traceId: 'base',
      summary: { total: 5, passed: 5, failed: 0, passRate: 1, avgMs: 100, avgTokens: 50, totalTokens: 250 },
      records: [],
    }
    const current = { total: 5, passed: 4, failed: 1, passRate: 0.8, avgMs: 180, avgTokens: 80, totalTokens: 400 }
    expect(evaluateEvalGate(current, baseline, { minPassRate: 0.8 }).ok).toBe(true)
    const gate = evaluateEvalGate(current, baseline, {
      minPassRate: 0.9,
      maxAvgMs: 150,
      maxLatencyRegressionPct: 50,
      maxTokenRegressionPct: 50,
    })
    expect(gate.ok).toBe(false)
    expect(gate.reasons).toHaveLength(4)
    expect(evaluateEvalGate({ ...current, passRate: 1, avgMs: 110, avgTokens: 60 }, baseline, {
      maxLatencyRegressionPct: 50,
      maxTokenRegressionPct: 50,
    }).ok).toBe(true)
    expect(formatEvalSummary('Eval summary', current)).toContain('4/5 passed (80.0%)')
    expect(formatEvalSummary('Eval summary', { total: 0, passed: 0, failed: 0, passRate: 0, avgMs: 0 })).toContain('avg 0ms')
    expect(formatEvalComparison(current, undefined)).toEqual(['Baseline: none recorded for this model/suite yet'])
    const diff = formatEvalComparison(current, baseline)
    expect(diff[0]).toContain('Baseline (base)')
    expect(diff[1]).toContain('pass -20.0pp')
    expect(diff[1]).toContain('latency +80ms')
    expect(diff[1]).toContain('tokens +30')
    expect(formatEvalComparison(current, { ...baseline, summary: { ...baseline.summary, avgTokens: undefined } })[1]).not.toContain('tokens')
  })
})
