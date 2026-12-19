import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { inspectMicePackageLicenses } from './verify-mice-package-licenses.ts'

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function writeManifest(root: string, file: string, manifest: Record<string, unknown>): void {
  const path = join(root, file)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, `${JSON.stringify(manifest, null, 2)}\n`)
}

function createWorkspace(): string {
  const root = mkdtempSync(join(tmpdir(), 'mice-package-licenses-'))
  roots.push(root)
  writeManifest(root, 'package.json', {
    name: '@mice-ai/mice-root',
    license: 'MIT',
    workspaces: ['apps/*', 'packages/*/*', 'vendor/*'],
  })
  return root
}

describe('MICE package license gate', () => {
  it('checks root, unhyphenated CLI, and mice-prefixed package names while ignoring other families', () => {
    const root = createWorkspace()
    writeManifest(root, 'apps/cli/package.json', { name: '@mice-ai/mice', license: 'MIT' })
    writeManifest(root, 'packages/core/agent/package.json', {
      name: '@mice-ai/mice-agent',
      license: 'BSD-3-Clause',
    })
    writeManifest(root, 'vendor/cordis/package.json', {
      name: '@mice-ai/cordis',
      license: 'BSD-3-Clause',
    })

    expect(inspectMicePackageLicenses(root)).toEqual({
      packageCount: 3,
      failures: [
        'packages/core/agent/package.json: @mice-ai/mice-agent must declare "license": "MIT"; found "BSD-3-Clause".',
      ],
    })
  })

  it('rejects a missing license declaration', () => {
    const root = createWorkspace()
    writeManifest(root, 'packages/core/agent/package.json', { name: '@mice-ai/mice-agent' })

    expect(inspectMicePackageLicenses(root).failures).toEqual([
      'packages/core/agent/package.json: @mice-ai/mice-agent must declare "license": "MIT"; found undefined.',
    ])
  })
})
