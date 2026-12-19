/** The standalone SDK-minimal bundle's complete declared Cordis tree. */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { parseEntryYaml } from '@mice-ai/cordis-plugin-include'

function packageName(specifier: string): string {
  return specifier.startsWith('@') ? specifier.split('/').slice(0, 2).join('/') : specifier.split('/')[0]!
}

describe('mice-sdk-minimal bundle', () => {
  it('declares one standalone allowlisted tree with every row dependency', () => {
    const root = fileURLToPath(new URL('..', import.meta.url))
    const manifest = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>
      mice?: { bundle?: { patch?: string } }
    }
    expect(manifest.mice?.bundle?.patch).toBe('./cordis.patch.yml')
    const patches = parseEntryYaml(readFileSync(resolve(root, manifest.mice!.bundle!.patch!), 'utf8')) as Array<{ insert?: Array<{ id?: string; inject?: string[]; name?: string; config?: Record<string, unknown>; disabled?: unknown }> }>
    expect(patches).toHaveLength(1)
    const rows = patches[0]?.insert ?? []
    expect(rows.map(row => [row.id, row.name])).toEqual([
      ['sdk-app-startup', '@mice-ai/mice-sdk-app'],
      ['sdk-jsonrpc-server', '@mice-ai/mice-sdk-jsonrpc-server'],
      ['compat-llm-api-extensions', '@mice-ai/mice-compat-llm-api-extensions'],
      ['session-log-compat', '@mice-ai/mice-session-log-compat'],
      ['plugin-package-inventory-compat', '@mice-ai/mice-plugin-package-inventory-compat'],
      ['compat-auth', '@mice-ai/mice-compat-auth'],
      ['llm-compat', '@mice-ai/mice-llm-compat-api-key'],
      ['sandbox', '@mice-ai/mice-sandbox-local'],
      ['filesystem', '@mice-ai/mice-fs-local'],
      ['attachment-local', '@mice-ai/mice-attachment-local'],
      ['tool-fs', '@mice-ai/mice-tool-fs'],
      ['working-directory', '@mice-ai/mice-working-directory'],
      ['session-projection', '@mice-ai/mice-session-projection'],
      ['token-meter', '@mice-ai/mice-token-meter'],
      ['compaction-basic', '@mice-ai/mice-compaction-basic'],
      ['image-offload', '@mice-ai/mice-compaction-image-offload'],
      ['sandbox-policy', '@mice-ai/mice-sandbox-policy'],
      ['subprocess', '@mice-ai/mice-subprocess-local'],
      ['pty', '@mice-ai/mice-terminal'],
      ['terminal-bash', '@mice-ai/mice-terminal-bash'],
      ['terminal-pwsh', '@mice-ai/mice-terminal-bash'],
      ['timer', '@mice-ai/cordis-plugin-timer'],
      ['llm', '@mice-ai/mice-llm'],
      ['session', '@mice-ai/mice-session-store'],
      ['session-title', '@mice-ai/mice-session-title'],
      ['system-prompt', '@mice-ai/mice-system-prompt'],
      ['tools', '@mice-ai/mice-tools'],
      ['tool-registry-native', '@mice-ai/mice-tool-registry-native'],
      ['mcp-resources', '@mice-ai/mice-mcp-resources'],
      ['agent', '@mice-ai/mice-agent'],
      ['llm-retry', '@mice-ai/mice-llm-retry'],
      ['jobs', '@mice-ai/mice-jobs-local'],
      ['agent-loop', '@mice-ai/mice-agent-loop'],
      ['persistent-bash', '@mice-ai/mice-tool-bash-persistent'],
      ['persistent-pwsh', '@mice-ai/mice-tool-pwsh-persistent'],
      ['sessions', '@mice-ai/mice-session-persistence-jsonl'],
      ['session-data-persisted', '@mice-ai/mice-session-data-persisted'],
      ['session-checkpoint-policy', '@mice-ai/mice-session-checkpoint-policy'],
    ])
    expect(rows.find(row => row.id === 'sdk-app-startup')?.config).toEqual({ profile: 'sdk-minimal' })
    expect(rows.find(row => row.id === 'sdk-jsonrpc-server')).toMatchObject({
      inject: ['sdkAppStartup', 'loader'],
      config: { maxTokensAsSuccess: false },
    })
    expect(rows.find(row => row.id === 'llm-compat')?.config).toEqual({
      apiKeyEnv: 'MICE_API_KEY',
      defaultContextWindow: { __jsExpr: 'Number(process.env.MICE_CONTEXT_WINDOW ?? 1000000)' },
      streamIdleTimeoutMs: 172800000,
    })
    expect(rows.find(row => row.id === 'system-prompt')?.config).toEqual({
      includeHarnessIdentity: false,
      includeRuntimeContext: false,
      personaPrefix: { __jsExpr: "process.env.MICE_SYSTEM_PROMPT ?? 'You are a helpful software engineer assistant.'" },
    })
    expect(rows.find(row => row.id === 'agent-loop')?.config).toEqual({ agents: [] })
    expect(rows.find(row => row.id === 'tool-fs')?.config).toEqual({ read: false, readImage: true, write: false, edit: false })
    expect(rows.find(row => row.id === 'compaction-basic')?.config).toBeUndefined()
    expect(rows.find(row => row.id === 'terminal-bash')).toMatchObject({
      disabled: { __jsExpr: "process.platform === 'win32'" },
    })
    expect(rows.find(row => row.id === 'terminal-pwsh')).toMatchObject({
      disabled: { __jsExpr: "process.platform !== 'win32'" },
      config: { shellDialect: 'pwsh', timeoutMs: 300000 },
    })
    expect(Object.keys(manifest.dependencies ?? {}).sort()).toEqual(
      [...new Set(rows.map(row => row.name).filter((name): name is string => name !== undefined).map(packageName))].sort(),
    )
  })
})
