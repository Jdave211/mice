/** The dsh-local-models app bundle declares its standalone row and selection file. */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { parseEntryYaml } from '@deepseek-ai/cordis-plugin-include'

interface PatchRow {
  insert?: Array<{ id?: string; name?: string; config?: Record<string, unknown> }>
}

describe('dsh-local-models bundle', () => {
  it('declares one standalone app row with the local Ollama endpoint and selection file', () => {
    const root = fileURLToPath(new URL('..', import.meta.url))
    const manifest = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as {
      dsh?: { bundle?: { patch?: string } }
    }
    expect(manifest.dsh?.bundle?.patch).toBe('./cordis.patch.yml')
    const rows = parseEntryYaml(readFileSync(resolve(root, 'cordis.patch.yml'), 'utf8')) as PatchRow[]
    expect(rows).toHaveLength(1)
    const app = rows[0]?.insert?.[0]
    expect(app?.id).toBe('local-models-app')
    expect(app?.name).toBe('@deepseek-ai/dsh-local-models')
    expect(app?.config).toMatchObject({
      baseURL: { __jsExpr: "process.env.DSH_OLLAMA_URL ?? process.env.DSH_LOCAL_BASE_URL ?? 'http://127.0.0.1:11434'" },
      selectionFile: { __jsExpr: "dshHomePath('local-model.json')" },
    })
  })
})
