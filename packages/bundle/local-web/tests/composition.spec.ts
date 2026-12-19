/** The shipped `local-web` profile composes base, web-app, local, and local-web with the local preset default. */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { composeEntries, loadProfile } from '@mice-ai/mice-app-boot'
import type { EntryOptions } from '@mice-ai/cordis-plugin-loader'

const installAnchor = fileURLToPath(new URL('../../../../apps/cli/package.json', import.meta.url))

describe('local-web profile composition', () => {
  it('keeps the Web hover rows disabled while selecting the local preset and provider', () => {
    const home = mkdtempSync(join(tmpdir(), 'mice-local-web-profile-'))
    try {
      const profile = loadProfile('mice', 'local-web', installAnchor, home)
      expect(profile.layers.map(layer => layer.packageName)).toEqual([
        '@mice-ai/mice-base',
        '@mice-ai/mice-web-app',
        '@mice-ai/mice-local',
        '@mice-ai/mice-local-web',
      ])
      const rows: readonly EntryOptions[] = composeEntries([...profile.layers.map(layer => layer.patches), profile.patches])
      const byId = new Map(rows.map(row => [row.id, row]))
      const registry = byId.get('agent-preset-registry')
      expect(registry?.disabled).toBe(false)
      expect(registry?.config).toEqual({ default: 'local' })
      expect(byId.get('preset-local')?.name).toBe('@mice-ai/mice-agent-preset')
      expect(byId.get('tool-fs')?.disabled).toBe(true)
      expect(byId.get('web-search-searxng')?.name).toBe('@mice-ai/mice-web-search-searxng')
      expect(byId.get('agent-default-model')?.config).toMatchObject({ provider: 'local' })
      expect(byId.get('fs-observation-policy')?.disabled).toBe(false)
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  })
})
