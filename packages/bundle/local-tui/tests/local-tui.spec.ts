/** The shipped `local-tui` profile composes base, headless, local, and the interactive terminal layer. */

import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { composeEntries, loadProfile } from '@mice-ai/mice-app-boot'
import { parseEntryYaml } from '@mice-ai/cordis-plugin-include'

const installAnchor = fileURLToPath(new URL('../../../../apps/cli/package.json', import.meta.url))

describe('local-tui bundle', () => {
  it('replaces the one-shot rows and mounts the interactive startup and runner', () => {
    const root = fileURLToPath(new URL('..', import.meta.url))
    const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
      mice?: { bundle?: { patch?: string } }
    }
    expect(manifest.mice?.bundle?.patch).toBe('./cordis.patch.yml')
    const rows = parseEntryYaml(readFileSync(join(root, 'cordis.patch.yml'), 'utf8')) as Array<{
      id?: string
      disabled?: unknown
      inject?: unknown
      config?: Record<string, unknown>
      insert?: Array<{ id?: string; name?: string; inject?: unknown; config?: Record<string, unknown> }>
    }>
    expect(rows.find(row => row.id === 'headless-startup')?.disabled).toBe(true)
    expect(rows.find(row => row.id === 'headless-runner')?.disabled).toBe(true)
    const sandbox = rows.find(row => row.id === 'sandbox-policy')
    expect(sandbox?.inject).toEqual(['tuiStartup'])
    expect(sandbox?.config).toMatchObject({ mode: { __jsExpr: "process.env.MICE_PERMISSION_MODE ?? 'danger-full-access'" } })
    const approval = rows.find(row => row.id === 'approval')
    expect(approval?.config).toMatchObject({ policy: { __jsExpr: "(process.env.MICE_PERMISSION_MODE ?? 'danger-full-access') === 'danger-full-access' ? 'never' : 'ask'" } })
    const inserted = rows.flatMap(row => row.insert ?? [])
    expect(inserted.map(row => [row.id, row.name])).toEqual([
      ['local-tui-startup', '@mice-ai/mice-local-tui/startup'],
      ['local-tui-webserver', '@mice-ai/mice-host-webserver'],
      ['local-tui-time-context', '@mice-ai/mice-time-context'],
      ['local-tui-schedule', '@mice-ai/mice-schedule'],
      ['local-tui-tool-schedule', '@mice-ai/mice-tool-schedule'],
      ['local-tui-mcp-manager', '@mice-ai/mice-mcp-manager'],
      ['local-tui-office-kit', '@mice-ai/mice-office-kit'],
      ['local-tui-tool-document', '@mice-ai/mice-tool-document'],
      ['local-tui-skill-office', '@mice-ai/mice-skill-office'],
      ['local-tui', '@mice-ai/mice-local-tui'],
    ])
    const runner = inserted.find(row => row.id === 'local-tui')
    expect(runner?.inject).toEqual(['tuiStartup'])
    expect(runner?.config).toMatchObject({
      initialPrompt: { __jsExpr: 'ctx.tuiStartup.prompt' },
      resumeSessionId: { __jsExpr: 'ctx.tuiStartup.resumeSessionId' },
      model: { __jsExpr: 'ctx.tuiStartup.model' },
      permissionMode: { __jsExpr: 'ctx.tuiStartup.permissionMode' },
      trace: { __jsExpr: 'ctx.tuiStartup.trace' },
      color: { __jsExpr: 'ctx.tuiStartup.color' },
      taskMode: { __jsExpr: 'ctx.tuiStartup.taskMode' },
    })
  })

  it('composes the local profile rows with the interactive rows on top', () => {
    const home = mkdtempSync(join(tmpdir(), 'mice-local-tui-profile-'))
    try {
      const profile = loadProfile('mice', 'local-tui', installAnchor, home)
      expect(profile.layers.map(layer => layer.packageName)).toEqual([
        '@mice-ai/mice-base',
        '@mice-ai/mice-headless',
        '@mice-ai/mice-local',
        '@mice-ai/mice-local-tui',
      ])
      const rows = composeEntries([...profile.layers.map(layer => layer.patches), profile.patches])
      const byId = new Map(rows.map(row => [row.id, row]))
      expect(byId.get('headless-startup')?.disabled).toBe(true)
      expect(byId.get('headless-runner')?.disabled).toBe(true)
      expect(byId.get('local-tui-startup')?.name).toBe('@mice-ai/mice-local-tui/startup')
      expect(byId.get('local-tui')?.name).toBe('@mice-ai/mice-local-tui')
      expect(byId.get('sandbox-policy')?.inject).toEqual(['tuiStartup'])
      expect(byId.get('credentials')?.disabled).toBe(false)
      expect(byId.get('authorization')?.disabled).toBe(false)
      expect(byId.get('tool-skill')?.disabled).toBe(false)
      expect(byId.get('spill-policy')?.config).toMatchObject({ maxInlineTokens: 3600 })
      expect(byId.get('local-coding')?.name).toBe('@mice-ai/mice-local-tui/coding')
      expect(byId.get('local-coding')?.config).toEqual({ subagents: true })
      expect(byId.get('session-title-llm')?.disabled).toBe(true)
      expect(byId.get('approval')?.config).toMatchObject({ policy: { __jsExpr: "(process.env.MICE_PERMISSION_MODE ?? 'danger-full-access') === 'danger-full-access' ? 'never' : 'ask'" } })
      expect(byId.get('local-tui-webserver')?.name).toBe('@mice-ai/mice-host-webserver')
      expect(byId.get('local-tui-time-context')?.name).toBe('@mice-ai/mice-time-context')
      expect(byId.get('local-tui-time-context')?.config).toEqual({ refreshOnTurnStart: true })
      expect(byId.get('local-tui-schedule')?.name).toBe('@mice-ai/mice-schedule')
      expect(byId.get('local-tui-tool-schedule')?.name).toBe('@mice-ai/mice-tool-schedule')
      expect(byId.get('subagent')?.disabled).toBeUndefined()
      expect(byId.get('tool-subagent')?.disabled).toBe(true)
      expect(byId.get('local-tui-mcp-manager')?.name).toBe('@mice-ai/mice-mcp-manager')
      expect(byId.get('local-tui-office-kit')?.name).toBe('@mice-ai/mice-office-kit')
      expect(byId.get('local-tui-tool-document')?.name).toBe('@mice-ai/mice-tool-document')
      expect(byId.get('local-tui-skill-office')?.name).toBe('@mice-ai/mice-skill-office')
      expect(byId.get('agent-loop')?.config).toMatchObject({ maxParallelToolCalls: 1 })
      expect(byId.get('agent-default-model')?.config).toMatchObject({ provider: 'local' })
      expect(byId.get('llm-ollama')?.name).toBe('@mice-ai/mice-llm-ollama')
      expect(byId.get('llm-ollama')?.config).toMatchObject({ maxTokens: 4096, retryPolicy: { mode: 'normal', maxRetries: 1 } })
      expect(byId.get('tool-result-pruner')?.config).toMatchObject({ thresholdChars: 8000, headChars: 5000, tailChars: 1500 })
      expect(byId.get('repeat-tool-reminder')?.config).toMatchObject({ thresholds: [2, 3, 5], maxConsecutiveRepeats: 3 })
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  })
})
