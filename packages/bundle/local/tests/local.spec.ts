/** The mice-local bundle's declared Cordis overrides and manifest. */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { parseEntryYaml } from '@mice-ai/cordis-plugin-include'

interface PatchRow {
  id?: string
  disabled?: unknown
  config?: Record<string, unknown>
  insert?: Array<{ id?: string; name?: string; config?: Record<string, unknown> }>
}

function rowsOf(root: string): PatchRow[] {
  const text = readFileSync(resolve(root, 'cordis.patch.yml'), 'utf8')
  const parsed = parseEntryYaml(text)
  if (!Array.isArray(parsed)) throw new TypeError('mice-local patch must parse to a patch list')
  return parsed as PatchRow[]
}

describe('mice-local bundle', () => {
  it('declares a parseable patch list with its bundle manifest', () => {
    const root = fileURLToPath(new URL('..', import.meta.url))
    const manifest = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as {
      mice?: { bundle?: { patch?: string } }
    }
    expect(manifest.mice?.bundle?.patch).toBe('./cordis.patch.yml')
    expect(rowsOf(root).length).toBeGreaterThan(0)
  })

  it('overrides existing rows only, keeping the base and headless layers intact', () => {
    const root = fileURLToPath(new URL('..', import.meta.url))
    const rows = rowsOf(root)
    const overrides = rows.filter(row => !('insert' in row))
    expect(rows.filter(row => 'insert' in row)).toHaveLength(2)
    expect(overrides.every(row => row.id !== undefined)).toBe(true)
    expect(new Set(overrides.map(row => row.id)).size).toBe(overrides.length)
  })

  it('configures a serial, bounded, read-before-write local toolset', () => {
    const root = fileURLToPath(new URL('..', import.meta.url))
    const rows = rowsOf(root)
    const byId = new Map(rows.map(row => [row.id, row]))

    expect(byId.get('fs-observation-policy')?.disabled).toBe(false)
    expect(byId.get('agent-loop')?.config).toEqual({ agents: [], maxParallelToolCalls: 1 })
    expect(byId.get('tool-fs')?.config).toMatchObject({ applyPatch: false, readMaxBytes: 16384 })
    expect(byId.get('tool-bash')?.config).toMatchObject({ enableRunInBackground: true, promoteOnTimeout: true, requireDescription: false })
    expect(byId.get('tool-jobs')?.disabled).toBeUndefined()
    expect(byId.get('tool-todo')?.config).toMatchObject({ allowParallelInProgress: false })
    expect(byId.get('compaction-basic')?.config).toMatchObject({ thresholdRatio: 0.85, headroomTokens: 512, retainTokens: 1024, maxTokens: 512 })
    expect(byId.get('tool-result-pruner')?.config).toMatchObject({ thresholdChars: 8000, headChars: 5000, tailChars: 1500 })
    expect(byId.get('repeat-tool-reminder')?.config).toMatchObject({ thresholds: [2, 3, 5], maxConsecutiveRepeats: 3 })
    expect(JSON.stringify((byId.get('repeat-tool-reminder')?.config as { maxCallsPerTurn?: unknown }).maxCallsPerTurn)).toContain('MICE_MAX_TOOL_CALLS_PER_TURN')
    expect(JSON.stringify((byId.get('repeat-tool-reminder')?.config as { maxCallsPerTurn?: unknown }).maxCallsPerTurn)).toContain('return 64')
    for (const id of [
      'plan-mode', 'command-goal', 'tool-goal', 'tool-agent-team', 'tool-subagent', 'tool-subagent-fork',
      'tool-subagent-control', 'workflow-ptc', 'tool-workflow', 'command-feedback',
      'session-title-llm',
    ]) {
      expect(byId.get(id)?.disabled, id).toBe(true)
    }
    expect(byId.get('tool-skill')?.disabled).toBeUndefined()
    expect(byId.get('tool-skill')?.config).toEqual({ catalogDescriptionMaxLength: 50 })
  })

  it('routes the default model to the native local Ollama adapter and disables cloud routes', () => {
    const root = fileURLToPath(new URL('..', import.meta.url))
    const rows = rowsOf(root)
    const inserted = rows.flatMap(row => row.insert ?? [])
    const ollama = inserted.find(row => row.name === '@mice-ai/mice-llm-ollama')
    expect(ollama?.config).toMatchObject({ provider: 'local', maxTokens: 4096, maxToolCallsPerStep: 1, retryPolicy: { mode: 'normal', maxRetries: 1 } })
    expect(inserted.find(row => row.id === 'local-coding')?.name).toBe('@mice-ai/mice-local-tui/coding')
    expect(inserted.find(row => row.id === 'local-coding')?.config).toEqual({ subagents: false })
    expect(inserted.find(row => row.id === 'web-search-playwright')?.name).toBe('@mice-ai/mice-web-search-playwright')
    expect(inserted.find(row => row.id === 'web-search-playwright')?.config).toMatchObject({ timeoutMs: 20000, settleMs: 1000 })
    expect(inserted.find(row => row.id === 'web-search-bing')?.name).toBe('@mice-ai/mice-web-search-bing')
    expect(inserted.find(row => row.id === 'web-search-searxng')?.name).toBe('@mice-ai/mice-web-search-searxng')
    expect(rows.find(row => row.id === 'web')?.config).toMatchObject({
      searchProvider: { __jsExpr: "(process.env.MICE_SEARXNG_URL) ? 'searxng' : 'playwright'" },
    })
    for (const id of ['llm-pi-ai', 'llm-compat', 'llm-compat-account', 'session-telemetry-otel']) {
      expect(rows.find(row => row.id === id)?.disabled, id).toBe(true)
    }
    expect(rows.find(row => row.id === 'agent-default-model')?.config).toMatchObject({ provider: 'local' })
  })
})
