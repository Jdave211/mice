import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, delimiter } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@mice-ai/cordis'
import { checkEditedFile, checkEditedFileSyntax, formatEditFeedback, installEditFeedback } from '../src/edit-feedback.ts'

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
})

async function tempDir(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'mice-edit-feedback-'))
  cleanups.push(async () => { await rm(root, { recursive: true, force: true }) })
  return root
}

interface NoticeMessage {
  readonly source: { readonly kind: string; readonly summary?: string }
  readonly content: readonly { readonly type: string; readonly text?: string }[]
}
interface PostDecision {
  readonly kind: string
  readonly additionalContexts?: readonly NoticeMessage[]
}

describe('edit-time feedback', () => {
  it('reports TypeScript and JSON syntax errors without writing files', async () => {
    const tsErrors = await checkEditedFileSyntax('/tmp/app.ts', 'export function broken( {\n  return 1\n}\n')
    expect(tsErrors.length).toBeGreaterThanOrEqual(1)
    expect(tsErrors.every(error => error.source === 'syntax')).toBe(true)
    expect(tsErrors[0]?.line).toBeGreaterThanOrEqual(1)
    expect(await checkEditedFileSyntax('/tmp/app.ts', 'export const ok = 1\n')).toEqual([])

    const jsonErrors = await checkEditedFileSyntax('/tmp/config.json', '{"a": 1,}')
    expect(jsonErrors).toHaveLength(1)
    expect(jsonErrors[0]?.source).toBe('syntax')
    expect(await checkEditedFileSyntax('/tmp/config.json', '{"a": 1}')).toEqual([])
    expect(await checkEditedFileSyntax('/tmp/readme.md', '# broken markdown is not syntax checked')).toEqual([])
  })

  it('checks edited files on disk and formats bounded feedback', async () => {
    const cwd = await tempDir()
    const file = join(cwd, 'broken.ts')
    await writeFile(file, 'export function oops( {\n')
    const diagnostics = await checkEditedFile({ cwd, absolutePath: file, relativePath: 'broken.ts' })
    expect(diagnostics.some(diagnostic => diagnostic.source === 'syntax')).toBe(true)
    const feedback = formatEditFeedback('broken.ts', diagnostics)
    expect(feedback).toContain('Edit feedback for broken.ts')
    expect(feedback).toContain('syntax/parse problem')
    expect(feedback.length).toBeLessThanOrEqual(1500)
  })

  it.skipIf(process.platform === 'win32')('runs Go and Rust syntax checks when their formatters exist', async () => {
    const bin = await tempDir()
    await writeFile(join(bin, 'gofmt'), '#!/bin/sh\necho "$1:4:1: expected declaration, found end" >&2\nexit 2\n')
    await writeFile(join(bin, 'rustfmt'), "#!/bin/sh\necho 'error: expected expression, found }' >&2\nexit 1\n")
    await chmod(join(bin, 'gofmt'), 0o755)
    await chmod(join(bin, 'rustfmt'), 0o755)
    const previousPath = process.env.PATH
    process.env.PATH = `${bin}${delimiter}${previousPath ?? ''}`
    try {
      const goErrors = await checkEditedFileSyntax(join(bin, 'main.go'), 'package main\n')
      expect(goErrors).toHaveLength(1)
      expect(goErrors[0]?.source).toBe('syntax')
      expect(goErrors[0]?.line).toBe(4)
      expect(goErrors[0]?.message).toContain('expected declaration')
      const rustErrors = await checkEditedFileSyntax(join(bin, 'main.rs'), 'fn main() {}\n')
      expect(rustErrors[0]?.source).toBe('syntax')
      expect(rustErrors[0]?.message).toContain('expected expression')
    } finally {
      process.env.PATH = previousPath
    }
  })

  it('attaches diagnostics as additional context after a successful write', async () => {
    const cwd = await tempDir()
    const ctx = new Context()
    installEditFeedback(ctx, { lint: false })
    const dispose = ctx.on('tools/post-execute', async (_exec, _result, next) => await next())
    const exec = {
      name: 'write',
      arguments: JSON.stringify({ file_path: 'broken.ts' }),
      agent: { session: { header: { cwd } } },
    }
    const result = { isError: false, content: [], value: '' }
    await writeFile(join(cwd, 'broken.ts'), 'export function broken( {\n')
    const decision = await ctx.waterfall('tools/post-execute', exec as never, result as never, async () => ({ kind: 'accept' as const })) as PostDecision
    expect(decision.kind).toBe('accept')
    const contexts = decision.kind === 'accept' ? decision.additionalContexts ?? [] : []
    expect(contexts).toHaveLength(1)
    expect(contexts[0]?.source).toMatchObject({ kind: 'mice-action-guard', summary: 'edit feedback' })
    const text = contexts[0]?.content.find(block => block.type === 'text')
    expect(text?.type === 'text' ? text.text : '').toContain('broken.ts')
    dispose()
    await ctx.fiber.dispose()
  })
})
