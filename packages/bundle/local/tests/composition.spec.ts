/** The shipped `local` profile composes base, headless, and the small-model patch layers. */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { composeEntries, loadProfile } from '@mice-ai/mice-app-boot'
import type { EntryOptions } from '@mice-ai/cordis-plugin-loader'

const installAnchor = fileURLToPath(new URL('../../../../apps/cli/package.json', import.meta.url))

describe('local profile composition', () => {
  it('resolves base and headless rows with small-model overrides applied on top', () => {
    const home = mkdtempSync(join(tmpdir(), 'mice-local-profile-'))
    try {
      const profile = loadProfile('mice', 'local', installAnchor, home)
      expect(profile.layers.map(layer => layer.packageName)).toEqual([
        '@mice-ai/mice-base',
        '@mice-ai/mice-headless',
        '@mice-ai/mice-local',
      ])
      const rows: readonly EntryOptions[] = composeEntries([...profile.layers.map(layer => layer.patches), profile.patches])
      const byId = new Map(rows.map(row => [row.id, row]))
      expect(byId.get('agent-loop')?.config).toMatchObject({ maxParallelToolCalls: 1 })
      expect(byId.get('tool-fs')?.config).toMatchObject({ applyPatch: false })
      expect(byId.get('fs-observation-policy')?.disabled).toBe(false)
      expect(byId.get('plan-mode')?.disabled).toBe(true)
      expect(byId.get('tool-subagent')?.disabled).toBe(true)
      expect(byId.get('tool-skill')?.disabled).toBeUndefined()
      expect(byId.get('headless-runner')?.name).toBe('@mice-ai/mice-headless')
      expect(byId.get('local-coding')?.name).toBe('@mice-ai/mice-local-tui/coding')
      expect(byId.get('local-coding')?.config).toEqual({ subagents: false })
      expect(byId.get('web-search-searxng')?.name).toBe('@mice-ai/mice-web-search-searxng')
      expect(byId.get('tool-web')?.config).toMatchObject({ search: true, fetch: true, searchMaxResults: 5, fetchMaxInputChars: 1000000, fetchMaxOutputChars: 12000 })
      expect(byId.get('web-fetch-http')?.config).toMatchObject({ maxBodyChars: 1000000 })
      expect(byId.get('agent-default-model')?.config).toMatchObject({ provider: 'local' })
      const systemPrompt = byId.get('system-prompt')?.config as { personaPrefix?: string } | undefined
      expect(systemPrompt?.personaPrefix).toContain('Call at most one tool per response')
      expect(systemPrompt?.personaPrefix).toContain('reply without calling a tool')
      expect(systemPrompt?.personaPrefix).toContain('do not guess from the folder name')
      expect(systemPrompt?.personaPrefix).toContain('first explore')
      expect(systemPrompt?.personaPrefix).toContain('write and edit')
      expect(systemPrompt?.personaPrefix).toContain('workspace-relative')
      expect(byId.get('llm-ollama')?.name).toBe('@mice-ai/mice-llm-ollama')
      expect(JSON.stringify(byId.get('llm-ollama')?.config)).toContain('MICE_OLLAMA_AUTOSTART')
      expect(byId.get('llm-pi-ai')?.disabled).toBe(true)
      expect(byId.get('llm-compat')?.disabled).toBe(true)
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  })
})
