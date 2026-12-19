import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  BUILTIN_ROLE_PROCEDURES,
  RoleProcedureStore,
  renderRoleProcedures,
  type RoleProcedureInput,
} from '../src/role-procedures.ts'

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
})

function makeStore(options: { now?: () => number; pruneAfterDays?: number } = {}): Promise<RoleProcedureStore> {
  return mkdtemp(join(tmpdir(), 'mice-role-proc-')).then((root) => {
    cleanups.push(async () => { await rm(root, { recursive: true, force: true }) })
    return new RoleProcedureStore(join(root, 'roles.db'), { now: options.now, pruneAfterDays: options.pruneAfterDays })
  })
}

function candidate(overrides: Partial<RoleProcedureInput> = {}): RoleProcedureInput {
  return {
    role: 'review',
    name: 'check-regressions',
    description: 'Check regressions with file evidence.',
    whenToUse: 'Review changes for regressions and missing tests.',
    whenNotToUse: 'Do not use to edit files or for unrelated questions.',
    preconditions: 'Read-only tools are available.',
    steps: 'Read changed files and tests; compare behavior; report prioritized findings.',
    repairOnFailure: 'Search references when a suspicion is unconfirmed.',
    verification: 'Each finding cites a path and failure scenario.',
    examples: 'Review a parser change.',
    ...overrides,
  }
}

describe('RoleProcedureStore', () => {
  it('seeds role playbooks and lazily retrieves top matching promoted procedures', async () => {
    const store = await makeStore()
    const all = await store.list()
    expect(all).toHaveLength(BUILTIN_ROLE_PROCEDURES.length)
    expect(all.every(procedure => procedure.status === 'promoted')).toBe(true)
    const errorHits = await store.search('investigate', 'the build crashes with a stack trace error in the parser', 3)
    expect(errorHits.length).toBeGreaterThanOrEqual(1)
    expect(errorHits.length).toBeLessThanOrEqual(3)
    expect(errorHits.every(procedure => procedure.role === 'investigate')).toBe(true)
    expect(errorHits[0]?.name).toBe('trace-error-root-cause')
    expect(errorHits[0]?.whenNotToUse).toContain('file edits')
    expect(errorHits[0]?.repairOnFailure).toContain('never repeat')
    const officeHits = await store.search('implement', 'convert this designed PDF resume to Word and preserve layout', 3)
    expect(officeHits[0]?.name).toBe('preserve-office-structure')
    const fallback = await store.search('general', 'zzz qqq', 3)
    expect(fallback).toHaveLength(1)
    expect((await store.search('research', '', 3)).length).toBeLessThanOrEqual(3)
    expect(await store.list('review')).toHaveLength(2)
    const rendered = renderRoleProcedures(errorHits)
    expect(rendered).toContain('<role_playbooks>')
    expect(rendered).toContain('When to use:')
    expect(rendered).toContain('When not to use:')
    expect(rendered).toContain('Repair on failure:')
    expect(rendered).toContain('Verification:')
    expect(renderRoleProcedures([])).toBe('')
  })

  it('keeps candidates lazy until eval improves over baseline, records stats, and retires failures', async () => {
    let now = 1_000_000
    const store = await makeStore({ now: () => now, pruneAfterDays: 2 })
    const saved = await store.saveCandidate(candidate())
    expect(saved.status).toBe('candidate')
    expect(saved.version).toBe(1)
    expect((await store.search('review', 'check regressions in parser', 3)).some(procedure => procedure.id === saved.id)).toBe(false)

    const failed = await store.evaluate(saved.id, { passed: true, baselineScore: 0.9, candidateScore: 0.8, notes: 'baseline wins' })
    expect(failed?.status).toBe('candidate')
    expect(failed?.evalPassed).toBe(true)
    expect(failed?.evalScore).toBe(0.8)
    expect(failed?.evalBaseline).toBe(0.9)
    expect(await store.evaluate(0, { passed: true })).toBeUndefined()
    expect(await store.evaluate(9999, { passed: true })).toBeUndefined()

    const promoted = await store.evaluate(saved.id, { passed: true, baselineScore: 0.5, candidateScore: 0.8, notes: 'improved' })
    expect(promoted?.status).toBe('promoted')
    expect((await store.search('review', 'check regressions in parser', 3)).some(procedure => procedure.id === saved.id)).toBe(true)
    expect((await store.evaluate(saved.id, { passed: false, notes: 'regressed' }))?.status).toBe('promoted')

    const updated = await store.saveCandidate(candidate({ description: 'Updated regression checklist with evidence.' }))
    expect(updated.id).toBe(saved.id)
    expect(updated.version).toBe(2)

    const first = await store.recordOutcome(saved.id, true)
    expect(first?.successCount).toBe(1)
    expect(first?.failureCount).toBe(0)
    expect(await store.recordOutcome(0, true)).toBeUndefined()
    expect(await store.recordOutcome(9999, true)).toBeUndefined()

    const retirable = await store.saveCandidate(candidate({ name: 'fragile-candidate', description: 'Fragile candidate' }))
    await store.recordOutcome(retirable.id, false)
    await store.recordOutcome(retirable.id, false)
    const retired = await store.recordOutcome(retirable.id, false)
    expect(retired?.status).toBe('retired')
    now += 3 * 86_400_000
    expect(await store.prune()).toBeGreaterThanOrEqual(1)
    expect((await store.list('review')).some(procedure => procedure.id === retirable.id)).toBe(false)
  })

  it('validates candidate fields and distills successful traces into candidates', async () => {
    const store = await makeStore()
    await expect(store.saveCandidate(candidate({ name: 'Bad_Name' }))).rejects.toThrow(/name must be/u)
    await expect(store.saveCandidate(candidate({ description: '  ' }))).rejects.toThrow(/description must not be blank/u)
    expect(await store.distillTrace({ role: 'investigate', task: '', tools: ['read', 'grep'] })).toBeUndefined()
    expect(await store.distillTrace({ role: 'investigate', task: 'Trace a bug', tools: ['read'] })).toBeUndefined()
    const distilled = await store.distillTrace({
      role: 'investigate',
      task: 'Trace a parser crash through src/parser.ts',
      tools: ['grep', 'read', 'read', 'grep'],
      verification: 'Reproduced and cited parser.ts lines.',
      repair: 'Read the exact error and narrow the search.',
      sessionId: 'session-child-1',
      title: 'Parser crash trace',
    })
    expect(distilled?.status).toBe('candidate')
    expect(distilled?.name).toMatch(/^parser-crash-trace-[0-9a-f]{8}$/u)
    expect(distilled?.whenNotToUse).toContain('Do not copy blindly')
    expect(distilled?.steps).toContain('1. grep -> 2. read')
    expect(distilled?.sourceSession).toBe('session-child-1')
    const again = await store.distillTrace({
      role: 'investigate',
      task: 'Trace a parser crash through src/parser.ts',
      tools: ['grep', 'read', 'read', 'grep'],
      title: 'Parser crash trace',
    })
    expect(again?.id).toBe(distilled?.id)
    expect(again?.version).toBe(2)
    const list = await store.list('investigate')
    expect(list.some(procedure => procedure.id === distilled?.id)).toBe(true)
  })
})
