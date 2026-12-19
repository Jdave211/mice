import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { miceBrandingViolations } from './verify-mice-branding.ts'

const roots: string[] = []
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function fixture(): string {
  const root = mkdtempSync(join(tmpdir(), 'mice-branding-'))
  roots.push(root)
  mkdirSync(join(root, 'apps/cli/src'), { recursive: true })
  mkdirSync(join(root, 'mice-docs'), { recursive: true })
  writeFileSync(join(root, 'apps/cli/package.json'), JSON.stringify({ bin: { mice: 'lib/mice.js' } }))
  writeFileSync(join(root, 'README.md'), '# Mice\n')
  return root
}

describe('verify-mice-branding', () => {
  it('accepts a clean Mice surface and internal package identifiers', () => {
    const root = fixture()
    writeFileSync(join(root, 'apps/cli/src/app.ts'), "import { defineTool } from '@mice-ai/mice-tools'\nexport const label = 'mice: boot a Mice profile'\nexport const internal = '@mice-ai/mice-mcp-client'\n")
    writeFileSync(join(root, 'mice-docs/guide.mdx'), '# Mice\n\nRun `mice` with `MICE_HOME`.\n')
    expect(miceBrandingViolations(root)).toEqual([])
  })

  it('rejects leaked DeepSeek Harness and dsh branding in strings, docs, and package bins', () => {
    const root = fixture()
    writeFileSync(join(root, 'apps/cli/src/app.ts'), "export const title = 'dsh: boot a DeepSeek Harness profile'\n")
    writeFileSync(join(root, 'mice-docs/guide.mdx'), 'Run `dsh web` or `mice`.\n')
    writeFileSync(join(root, 'apps/cli/package.json'), JSON.stringify({ bin: { dsh: 'lib/bin.js', mice: 'lib/mice.js' } }))
    const violations = miceBrandingViolations(root)
    expect(violations.map(violation => violation.path)).toEqual(expect.arrayContaining(['apps/cli/src/app.ts', 'mice-docs/guide.mdx', 'apps/cli/package.json']))
  })
})
