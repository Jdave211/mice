/** The shipped `local-web` profile composes base, web-app, local, and local-web with the local preset default. */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { composeEntries, loadProfile } from '@deepseek-ai/dsh-app-boot'
import type { EntryOptions } from '@deepseek-ai/cordis-plugin-loader'

const installAnchor = fileURLToPath(new URL('../../../../apps/cli/package.json', import.meta.url))

describe('local-web profile composition', () => {
  it('keeps the Web hover rows disabled while selecting the local preset and provider', () => {
    const home = mkdtempSync(join(tmpdir(), 'dsh-local-web-profile-'))
    try {
      const profile = loadProfile('dsh', 'local-web', installAnchor, home)
      expect(profile.layers.map(layer => layer.packageName)).toEqual([
        '@deepseek-ai/dsh-base',
        '@deepseek-ai/dsh-web-app',
        '@deepseek-ai/dsh-local',
        '@deepseek-ai/dsh-local-web',
      ])
      const rows: readonly EntryOptions[] = composeEntries([...profile.layers.map(layer => layer.patches), profile.patches])
      const byId = new Map(rows.map(row => [row.id, row]))
      const registry = byId.get('agent-preset-registry')
      expect(registry?.disabled).toBe(false)
      expect(registry?.config).toEqual({ default: 'local' })
      expect(byId.get('preset-local')?.name).toBe('@deepseek-ai/dsh-agent-preset')
      expect(byId.get('tool-fs')?.disabled).toBe(true)
      expect(byId.get('web-search-searxng')?.name).toBe('@deepseek-ai/dsh-web-search-searxng')
      expect(byId.get('agent-default-model')?.config).toMatchObject({ provider: 'local' })
      expect(byId.get('fs-observation-policy')?.disabled).toBe(false)
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  })
})
