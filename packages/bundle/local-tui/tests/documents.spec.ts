import { copyFile, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { convertDocument, createDocumentTool, markdownToHtml } from '../src/documents.ts'

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
})

async function tempDir(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'mice-docs-'))
  cleanups.push(async () => { await rm(root, { recursive: true, force: true }) })
  return root
}

describe('document conversion', () => {
  it('renders markdown into HTML and writes html/txt/docx outputs', async () => {
    const html = markdownToHtml('# Title\n\n- **bold** item\n\n`code` [link](https://example.com)\n\n```\nraw <tag>\n```')
    expect(html).toContain('<h1>Title</h1>')
    expect(html).toContain('<li><strong>bold</strong> item</li>')
    expect(html).toContain('<code>code</code>')
    expect(html).toContain('<a href="https://example.com">link</a>')
    expect(html).toContain('raw &lt;tag&gt;')
    const cwd = await tempDir()
    await writeFile(join(cwd, 'notes.md'), '# Notes\n\nHello **world**\n', 'utf8')
    const htmlResult = await convertDocument({ input: 'notes.md', output: 'notes.html' }, cwd)
    expect(htmlResult.format).toBe('html')
    expect(await readFile(join(cwd, 'notes.html'), 'utf8')).toContain('<strong>world</strong>')
    const txtResult = await convertDocument({ input: 'notes.md', format: 'txt' }, cwd)
    expect(txtResult.outputPath.endsWith('notes.txt')).toBe(true)
    expect(await readFile(txtResult.outputPath, 'utf8')).toContain('# Notes')
    if (process.platform === 'darwin') {
      const docxResult = await convertDocument({ input: 'notes.md', output: 'notes.docx' }, cwd)
      expect(docxResult.format).toBe('docx')
      const header = await readFile(docxResult.outputPath)
      expect(header.subarray(0, 2).toString('utf8')).toBe('PK')
      expect((await stat(docxResult.outputPath)).size).toBeGreaterThan(100)
    }
  })

  it('extracts PDF text into markdown/text and rejects invalid paths or formats', async () => {
    const cwd = await tempDir()
    await copyFile(resolve(import.meta.dirname, 'fixtures/sample.pdf'), join(cwd, 'sample.pdf'))
    const result = await convertDocument({ input: 'sample.pdf', output: 'sample.md' }, cwd)
    expect(result.sourceFormat).toBe('pdf')
    expect(result.format).toBe('md')
    expect(result.text).toContain('Sample Resume')
    expect(result.text).toContain('SQL')
    expect(await readFile(join(cwd, 'sample.md'), 'utf8')).toContain('Analyst')
    const txt = await convertDocument({ input: 'sample.pdf', format: 'txt' }, cwd)
    expect(txt.outputPath.endsWith('sample.txt')).toBe(true)
    await expect(convertDocument({ input: 'missing.pdf' }, cwd)).rejects.toThrow(/does not exist/u)
    await expect(convertDocument({ input: 'sample.pdf', output: '../escape.md' }, cwd)).rejects.toThrow(/workspace/u)
    await expect(convertDocument({ input: 'sample.pdf', format: 'bogus' as never }, cwd)).rejects.toThrow(/format must be/u)
    const tool = createDocumentTool()
    expect(tool.name).toBe('convert_document')
    const exec = { agent: { session: { id: 'session-docs', header: { cwd } } } } as never
    const toolText = await tool.execute?.({ input: 'sample.pdf', output: 'from-tool.md' }, exec)
    expect(String(toolText)).toContain('Converted sample.pdf (pdf) -> from-tool.md (md')
    expect(String(toolText)).toContain('Sample Resume')
    expect(tool.presentCall?.({ input: 'sample.pdf' })?.title).toContain('convert_document sample.pdf')
    await expect(tool.execute?.({ input: 'missing.pdf' }, exec)).rejects.toThrow(/does not exist/u)
  })
})
