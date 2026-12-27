/** The mice-local-web preset bundle declares the local preset and default selection. */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { parseEntryYaml } from '@mice-ai/cordis-plugin-include'

interface PatchRow {
  id?: string
  config?: Record<string, unknown>
  insert?: Array<{ id?: string; name?: string; config?: Record<string, unknown> }>
}

describe('mice-local-web bundle', () => {
  it('declares the local preset and selects it by default', () => {
    const root = fileURLToPath(new URL('..', import.meta.url))
    const manifest = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as {
      mice?: { bundle?: { patch?: string } }
    }
    expect(manifest.mice?.bundle?.patch).toBe('./cordis.patch.yml')
    const rows = parseEntryYaml(readFileSync(resolve(root, 'cordis.patch.yml'), 'utf8')) as PatchRow[]
    expect(rows.find(row => row.id === 'agent-preset-registry')?.config).toEqual({ default: 'local' })
    const preset = rows.flatMap(row => row.insert ?? []).find(row => row.id === 'preset-local')
    expect(preset?.name).toBe('@mice-ai/mice-agent-preset')
    const config = preset?.config as { id?: string; plugins?: Array<{ id?: string; name?: string; config?: Record<string, unknown> }> }
    expect(config.id).toBe('local')
    const plugins = config.plugins ?? []
    expect(plugins.map(plugin => plugin.id)).toEqual([
      'persona', 'tool-bash', 'tool-pwsh', 'tool-fs', 'tool-fs-search', 'compaction', 'tool-todo', 'tool-web',
    ])
    expect(plugins.find(plugin => plugin.id === 'tool-fs')?.config).toMatchObject({ applyPatch: false, readMaxBytes: 16384 })
    const grouped = (plugins.find(plugin => plugin.id === 'compaction')?.config ?? []) as Array<{ id?: string; config?: Record<string, unknown> }>
    expect(grouped.find(plugin => plugin.id === 'compaction-basic')?.config).toMatchObject({ thresholdRatio: 0.85, headroomTokens: 512, retainTokens: 1024, maxTokens: 512 })
    expect(grouped.find(plugin => plugin.id === 'tool-result-pruner')?.config).toMatchObject({ thresholdChars: 8000, headChars: 5000, tailChars: 1500 })
    expect(plugins.find(plugin => plugin.id === 'persona')?.config?.prefix).toContain('never use bash mkdir or rm for a .txt file')
    expect(plugins.find(plugin => plugin.id === 'persona')?.config?.prefix).toContain('Call at most one tool per response')
    expect(plugins.find(plugin => plugin.id === 'persona')?.config?.prefix).toContain('reply without calling a tool')
  })
})
