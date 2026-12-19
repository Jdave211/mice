/** MCP resource and server-manager ownership across the resolved shipped profile templates. */

import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { composeEntries, loadProfile } from '@mice-ai/mice-app-boot'
import { PROFILE_TEMPLATES } from '@mice-ai/mice-official-bundles'

const installAnchor = fileURLToPath(new URL('../package.json', import.meta.url))
const resourcePackage = '@mice-ai/mice-mcp-resources'

describe('shipped MCP resource composition', () => {
  it.each(Object.keys(PROFILE_TEMPLATES))('%s carries one shared resource consumer without a server', (name) => {
    const home = mkdtempSync(join(tmpdir(), 'mice-profile-mcp-'))
    try {
      const profile = loadProfile('mice', name, installAnchor, home)
      const warnings: string[] = []
      const rows = composeEntries([
        ...profile.layers.map(layer => layer.patches),
        profile.patches,
      ], message => warnings.push(message))

      expect(rows.filter(row => row.name === resourcePackage)).toEqual(name === 'local-models' ? [] : [
        { id: 'mcp-resources', name: resourcePackage },
      ])
      expect(rows.filter(row => row.name === '@mice-ai/mice-mcp-client')).toEqual([])
      expect(warnings).toEqual([])

      if (name === 'local-models') return
      const owners = profile.layers.filter((layer) => {
        const manifest = JSON.parse(readFileSync(join(layer.packageDir, 'package.json'), 'utf8')) as {
          dependencies?: Record<string, string>
        }
        return manifest.dependencies?.[resourcePackage] !== undefined
      })
      expect(owners.map(owner => owner.packageName)).toEqual([
        name === 'sdk-minimal' ? '@mice-ai/mice-sdk-minimal' : '@mice-ai/mice-base',
      ])
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  })

  it.each(Object.keys(PROFILE_TEMPLATES))('%s mounts the server manager only with the Web and SDK applications', (name) => {
    const home = mkdtempSync(join(tmpdir(), 'mice-profile-mcp-'))
    try {
      const profile = loadProfile('mice', name, installAnchor, home)
      const rows = composeEntries([...profile.layers.map(layer => layer.patches), profile.patches])
      expect(rows.filter(row => row.name === '@mice-ai/mice-mcp-manager')).toEqual(name === 'web' || name === 'local-web' || name === 'sdk' || name === 'local-tui'
        ? [{
          id: name === 'local-tui' ? 'local-tui-mcp-manager' : 'mcp-manager',
          name: '@mice-ai/mice-mcp-manager',
          inject: ['credentials'],
        }]
        : [])
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  })
})
