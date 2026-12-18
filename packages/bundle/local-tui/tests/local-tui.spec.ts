/** The shipped `local-tui` profile composes base, headless, local, and the interactive terminal layer. */

import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { composeEntries, loadProfile } from '@deepseek-ai/dsh-app-boot'
import { parseEntryYaml } from '@deepseek-ai/cordis-plugin-include'

const installAnchor = fileURLToPath(new URL('../../../../apps/cli/package.json', import.meta.url))

describe('local-tui bundle', () => {
  it('replaces the one-shot rows and mounts the interactive startup and runner', () => {
    const root = fileURLToPath(new URL('..', import.meta.url))
    const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
      dsh?: { bundle?: { patch?: string } }
    }
    expect(manifest.dsh?.bundle?.patch).toBe('./cordis.patch.yml')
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
    expect(sandbox?.config).toMatchObject({ mode: { __jsExpr: "process.env.DSH_PERMISSION_MODE ?? 'workspace-write'" } })
    const inserted = rows.flatMap(row => row.insert ?? [])
    expect(inserted.map(row => [row.id, row.name])).toEqual([
      ['local-tui-startup', '@deepseek-ai/dsh-local-tui/startup'],
      ['local-tui', '@deepseek-ai/dsh-local-tui'],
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
    const home = mkdtempSync(join(tmpdir(), 'dsh-local-tui-profile-'))
    try {
      const profile = loadProfile('dsh', 'local-tui', installAnchor, home)
      expect(profile.layers.map(layer => layer.packageName)).toEqual([
        '@deepseek-ai/dsh-base',
        '@deepseek-ai/dsh-headless',
        '@deepseek-ai/dsh-local',
        '@deepseek-ai/dsh-local-tui',
      ])
      const rows = composeEntries([...profile.layers.map(layer => layer.patches), profile.patches])
      const byId = new Map(rows.map(row => [row.id, row]))
      expect(byId.get('headless-startup')?.disabled).toBe(true)
      expect(byId.get('headless-runner')?.disabled).toBe(true)
      expect(byId.get('local-tui-startup')?.name).toBe('@deepseek-ai/dsh-local-tui/startup')
      expect(byId.get('local-tui')?.name).toBe('@deepseek-ai/dsh-local-tui')
      expect(byId.get('sandbox-policy')?.inject).toEqual(['tuiStartup'])
      expect(byId.get('agent-loop')?.config).toMatchObject({ maxParallelToolCalls: 1 })
      expect(byId.get('agent-default-model')?.config).toMatchObject({ provider: 'local' })
      expect(byId.get('llm-ollama')?.name).toBe('@deepseek-ai/dsh-llm-ollama')
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  })
})
