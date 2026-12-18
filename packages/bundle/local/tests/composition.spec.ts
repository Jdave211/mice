/** The shipped `local` profile composes base, headless, and the small-model patch layers. */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { composeEntries, loadProfile } from '@deepseek-ai/dsh-app-boot'
import type { EntryOptions } from '@deepseek-ai/cordis-plugin-loader'

const installAnchor = fileURLToPath(new URL('../../../../apps/cli/package.json', import.meta.url))

describe('local profile composition', () => {
  it('resolves base and headless rows with small-model overrides applied on top', () => {
    const home = mkdtempSync(join(tmpdir(), 'dsh-local-profile-'))
    try {
      const profile = loadProfile('dsh', 'local', installAnchor, home)
      expect(profile.layers.map(layer => layer.packageName)).toEqual([
        '@deepseek-ai/dsh-base',
        '@deepseek-ai/dsh-headless',
        '@deepseek-ai/dsh-local',
      ])
      const rows: readonly EntryOptions[] = composeEntries([...profile.layers.map(layer => layer.patches), profile.patches])
      const byId = new Map(rows.map(row => [row.id, row]))
      expect(byId.get('agent-loop')?.config).toMatchObject({ maxParallelToolCalls: 1 })
      expect(byId.get('tool-fs')?.config).toMatchObject({ applyPatch: false })
      expect(byId.get('fs-observation-policy')?.disabled).toBe(false)
      expect(byId.get('plan-mode')?.disabled).toBe(true)
      expect(byId.get('tool-subagent')?.disabled).toBe(true)
      expect(byId.get('tool-skill')?.disabled).toBe(true)
      expect(byId.get('headless-runner')?.name).toBe('@deepseek-ai/dsh-headless')
      expect(byId.get('web-search-searxng')?.name).toBe('@deepseek-ai/dsh-web-search-searxng')
      expect(byId.get('tool-web')?.config).toMatchObject({ search: true, fetch: true, searchMaxResults: 5 })
      expect(byId.get('agent-default-model')?.config).toMatchObject({ provider: 'local' })
      const systemPrompt = byId.get('system-prompt')?.config as { personaPrefix?: string } | undefined
      expect(systemPrompt?.personaPrefix).toContain('Call at most one tool per response')
      expect(systemPrompt?.personaPrefix).toContain('reply without calling a tool')
      expect(byId.get('llm-ollama')?.name).toBe('@deepseek-ai/dsh-llm-ollama')
      expect(byId.get('llm-pi-ai')?.disabled).toBe(true)
      expect(byId.get('llm-deepseek')?.disabled).toBe(true)
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  })
})
