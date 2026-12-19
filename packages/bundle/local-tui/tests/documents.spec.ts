import { execFile } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { afterEach, describe, expect, it } from 'vitest'
import { convertDocument, createDocumentTool, createReadDocumentTool, describeTextCoverage, enhancePdfKitHtml, markdownToHtml } from '../src/documents.ts'

const execFileAsync = promisify(execFile)
const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
})

async function tempDir(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'mice-docs-'))
  cleanups.push(async () => { await rm(root, { recursive: true, force: true }) })
  return root
}

async function hasCommand(command: string): Promise<boolean> {
  try {
    await execFileAsync('which', [command])
    return true
  } catch (_commandMissing) {
    return false
  }
}

async function writeZip(zipPath: string, files: Record<string, string>): Promise<void> {
  const source = await tempDir()
  for (const [file, content] of Object.entries(files)) {
    const target = join(source, file)
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, content, 'utf8')
  }
  await execFileAsync('zip', ['-q', '-r', zipPath, '.'], { cwd: source })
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

  it('compares normalized source and converted text terms for missing content', () => {
    expect(describeTextCoverage('Alpha beta gamma', 'alpha gamma'))
      .toBe('text coverage: 67% (2/3 source terms present; missing: beta)')
    expect(describeTextCoverage('Same text', 'Same text'))
      .toContain('100% (2/2 source terms present in output)')
    expect(describeTextCoverage('', 'anything')).toContain('no extractable terms')
  })

  it('promotes oversized PDFKit paragraphs into headings while keeping body text', () => {
    const html = '<style>.p1 { font: 11.0px Arial } .p2 { font: 24.0px Arial } .p3 { font: 14.0px Arial }</style>'
      + '<p class="p1">Body paragraph text that stays a normal paragraph.</p>'
      + '<p class="p2">Quarterly Report</p>'
      + '<p class="p3">Highlights</p>'
    const enhanced = enhancePdfKitHtml(html)
    expect(enhanced).toContain('<h1 class="p2">Quarterly Report</h1>')
    expect(enhanced).toContain('<h2 class="p3">Highlights</h2>')
    expect(enhanced).toContain('<p class="p1">Body paragraph text')
    expect(enhancePdfKitHtml('<p class="p1">No styles</p>')).toBe('<p class="p1">No styles</p>')
    expect(enhancePdfKitHtml('<style>.p1 { font: 11px Arial }</style>')).toContain('p1')
  })


  it('reads PDF and text documents in place without writing or converting files', async () => {
    const cwd = await tempDir()
    await copyFile(resolve(import.meta.dirname, 'fixtures/sample.pdf'), join(cwd, 'sample.pdf'))
    await writeFile(join(cwd, 'notes.md'), '# Notes\n\nExisting content\n', 'utf8')
    const tool = createReadDocumentTool()
    expect(tool.name).toBe('read_document')
    const exec = { agent: { session: { id: 'session-read-docs', header: { cwd } } } } as never
    const before = (await readdir(cwd)).sort()
    const pdfText = String(await tool.execute?.({ input: 'sample.pdf' }, exec))
    expect(pdfText).toContain('Read sample.pdf (pdf,')
    expect(pdfText).toContain('in place; no files written')
    expect(pdfText).toContain('Sample Resume')
    const markdownText = String(await tool.execute?.({ input: 'notes.md' }, exec))
    expect(markdownText).toContain('Existing content')
    expect((await readdir(cwd)).sort()).toEqual(before)
    expect(tool.presentCall?.({ input: 'sample.pdf' })?.title).toContain('read_document sample.pdf')
    await expect(tool.execute?.({ input: '' }, exec)).rejects.toThrow(/must not be blank/u)
    await expect(tool.execute?.({ input: 'missing.pdf' }, exec)).rejects.toThrow(/does not exist/u)
    await writeFile(join(cwd, 'legacy.doc'), 'not accepted', 'utf8')
    await expect(tool.execute?.({ input: 'legacy.doc' }, exec)).rejects.toThrow(/not supported without conversion/u)
    await writeFile(join(cwd, 'broken.xlsx'), 'not a zip', 'utf8')
    await expect(tool.execute?.({ input: 'broken.xlsx' }, exec)).rejects.toThrow(/could not parse \.xlsx/u)
  }, 30_000)

  it('extracts OOXML docx headers, comments, tables, metadata, links, and media', async () => {
    if (!await hasCommand('zip')) return
    const cwd = await tempDir()
    const zipPath = join(cwd, 'deep.docx')
    await writeZip(zipPath, {
      'word/document.xml': '<w:document><w:body>'
        + '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Project Plan</w:t></w:r></w:p>'
        + '<w:p><w:r><w:t>Intro </w:t></w:r><w:r><w:t>paragraph</w:t></w:r></w:p>'
        + '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>A1</w:t></w:r></w:p></w:tc>'
        + '<w:tc><w:p><w:r><w:t>B1</w:t></w:r></w:p></w:tc></w:tr></w:tbl>'
        + '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>'
        + '<w:r><w:t>Bullet item</w:t></w:r></w:p>'
        + '<w:p><w:r><w:t>Line</w:t><w:tab/><w:t>Tabbed</w:t></w:r></w:p>'
        + '<w:p><w:r><w:t>AMP &amp; decoded</w:t></w:r></w:p>'
        + '</w:body></w:document>',
      'word/header1.xml': '<w:hdr><w:p><w:r><w:t>Header text</w:t></w:r></w:p></w:hdr>',
      'word/comments.xml': '<w:comments><w:p><w:r><w:t>Review note</w:t></w:r></w:p></w:comments>',
      'docProps/core.xml': '<cp:coreProperties><dc:title>Plan</dc:title><dc:creator>Ada</dc:creator></cp:coreProperties>',
      'word/_rels/document.xml.rels': '<Relationships><Relationship Id="rId1" Target="https://example.com/spec" TargetMode="External"/></Relationships>',
      'word/media/image1.png': 'fake-image',
    })
    const tool = createReadDocumentTool()
    const exec = { agent: { session: { id: 'session-rich-docx', header: { cwd } } } } as never
    const text = String(await tool.execute?.({ input: 'deep.docx' }, exec))
    expect(text).toContain('# Project Plan')
    expect(text).toContain('Intro paragraph')
    expect(text).toContain('A1 | B1')
    expect(text).toContain('- Bullet item')
    expect(text).toContain('Line\tTabbed')
    expect(text).toContain('AMP & decoded')
    expect(text).toContain('[header1]')
    expect(text).toContain('Header text')
    expect(text).toContain('[comments]')
    expect(text).toContain('Review note')
    expect(text).toContain('Metadata: title=Plan; creator=Ada')
    expect(text).toContain('Links: https://example.com/spec')
    expect(text).toContain('Media files: 1 (image1.png)')
    expect(text).toContain('Structure:')
  })

  it('extracts xlsx sheet names, shared strings, values, formulas, inline strings, and booleans', async () => {
    if (!await hasCommand('zip')) return
    const cwd = await tempDir()
    await writeZip(join(cwd, 'book.xlsx'), {
      'xl/workbook.xml': '<workbook><sheets><sheet name="Revenue" sheetId="1" r:id="rId1"/>'
        + '<sheet name="Notes" sheetId="2" r:id="rId2"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/>'
        + '<Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>',
      'xl/sharedStrings.xml': '<sst><si><t>Quarter</t></si><si><t>Revenue</t></si></sst>',
      'xl/worksheets/sheet1.xml': '<worksheet><sheetData>'
        + '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>'
        + '<row r="2"><c r="A2"><v>10</v></c><c r="B2"><f>SUM(A2:A2)</f><v>10</v></c>'
        + '<c r="C2" t="b"><v>1</v></c><c r="D2" t="inlineStr"><is><t>Note</t></is></c>'
        + '<c r="E2"/></row></sheetData></worksheet>',
      'xl/worksheets/sheet2.xml': '<worksheet><sheetData><row r="1"><c r="A1"><v>5</v></c></row></sheetData></worksheet>',
    })
    const tool = createReadDocumentTool()
    const exec = { agent: { session: { id: 'session-rich-xlsx', header: { cwd } } } } as never
    const text = String(await tool.execute?.({ input: 'book.xlsx' }, exec))
    expect(text).toContain('Sheet "Revenue":')
    expect(text).toContain('A1=Quarter\tB1=Revenue')
    expect(text).toContain('A2=10')
    expect(text).toContain('B2==SUM(A2:A2) -> 10')
    expect(text).toContain('C2=TRUE')
    expect(text).toContain('D2=Note')
    expect(text).toContain('Sheet "Notes":')
    expect(text).toContain('A1=5')
    expect(text).toContain('Structure: 2 sheets')
  })

  it('extracts pptx slide order, text, and speaker notes', async () => {
    if (!await hasCommand('zip')) return
    const cwd = await tempDir()
    await writeZip(join(cwd, 'deck.pptx'), {
      'ppt/presentation.xml': '<p:presentation><p:sldIdLst><p:sldId id="256" r:id="rId2"/></p:sldIdLst></p:presentation>',
      'ppt/_rels/presentation.xml.rels': '<Relationships><Relationship Id="rId2" Target="slides/slide1.xml"/></Relationships>',
      'ppt/slides/slide1.xml': '<p:sld><p:cSld><p:spTree><p:sp><p:txBody>'
        + '<a:p><a:r><a:t>Hello slide</a:t></a:r></a:p>'
        + '<a:p><a:r><a:t>Second line</a:t></a:r></a:p>'
        + '</p:txBody></p:sp></p:spTree></p:cSld></p:sld>',
      'ppt/slides/_rels/slide1.xml.rels': '<Relationships><Relationship Id="rId1" Target="../notesSlides/notesSlide1.xml"/></Relationships>',
      'ppt/notesSlides/notesSlide1.xml': '<p:notes><p:cSld><p:spTree><p:sp><p:txBody>'
        + '<a:p><a:r><a:t>Speaker note</a:t></a:r></a:p>'
        + '</p:txBody></p:sp></p:spTree></p:cSld></p:notes>',
    })
    const tool = createReadDocumentTool()
    const exec = { agent: { session: { id: 'session-rich-pptx', header: { cwd } } } } as never
    const text = String(await tool.execute?.({ input: 'deck.pptx' }, exec))
    expect(text).toContain('Slide 1:')
    expect(text).toContain('Hello slide\nSecond line')
    expect(text).toContain('Notes: Speaker note')
    expect(text).toContain('Structure: 1 slides')
  })

  it('extracts eml headers, parts, quoted-printable/base64 bodies, and attachments', async () => {
    const cwd = await tempDir()
    await writeFile(join(cwd, 'message.eml'), [
      'From: Ada <ada@example.com>',
      'To: Bob <bob@example.com>',
      'Subject: Quarterly Plan',
      'Date: Fri, 18 Dec 2026 10:00:00 -0500',
      'Message-ID: <abc@example.com>',
      'Content-Type: multipart/mixed; boundary="mix"',
      '',
      '--mix',
      'Content-Type: multipart/alternative; boundary="alt"',
      '',
      '--alt',
      'Content-Type: text/plain; charset=utf-8',
      'Content-Transfer-Encoding: quoted-printable',
      '',
      'Hello=20team,=0AQuarterly plan ready.',
      '--alt',
      'Content-Type: text/html; charset=utf-8',
      '',
      '<html><body><p>Fallback HTML</p></body></html>',
      '--alt--',
      '--mix',
      'Content-Type: application/pdf; name="plan.pdf"',
      'Content-Disposition: attachment; filename="plan.pdf"',
      'Content-Transfer-Encoding: base64',
      '',
      'JVBERi0xLjQ=',
      '--mix--',
      '',
    ].join('\n'), 'utf8')
    const tool = createReadDocumentTool()
    const exec = { agent: { session: { id: 'session-eml', header: { cwd } } } } as never
    const text = String(await tool.execute?.({ input: 'message.eml' }, exec))
    expect(text).toContain('From: Ada <ada@example.com>')
    expect(text).toContain('Subject: Quarterly Plan')
    expect(text).toContain('Hello team,\nQuarterly plan ready.')
    expect(text).toContain('Fallback HTML')
    expect(text).toContain('Attachments: plan.pdf (application/pdf,')
    expect(text).toContain('Structure: 1 message')
  })

  it('extracts mbox messages with base64 bodies', async () => {
    const cwd = await tempDir()
    await writeFile(join(cwd, 'mail.mbox'), [
      'From ada@example.com Fri Dec 18 10:00:00 2026',
      'From: Ada <ada@example.com>',
      'To: Bob <bob@example.com>',
      'Subject: First',
      '',
      'Body one',
      '',
      'From bob@example.com Fri Dec 18 11:00:00 2026',
      'From: Bob <bob@example.com>',
      'Subject: Second',
      'Content-Type: text/plain; charset=utf-8',
      'Content-Transfer-Encoding: base64',
      '',
      'U2Vjb25kIGJvZHk=',
      '',
    ].join('\n'), 'utf8')
    const tool = createReadDocumentTool()
    const exec = { agent: { session: { id: 'session-mbox', header: { cwd } } } } as never
    const text = String(await tool.execute?.({ input: 'mail.mbox' }, exec))
    expect(text).toContain('--- Message 1 ---')
    expect(text).toContain('Subject: First')
    expect(text).toContain('Body one')
    expect(text).toContain('--- Message 2 ---')
    expect(text).toContain('Subject: Second')
    expect(text).toContain('Second body')
    expect(text).toContain('Structure: 2 messages')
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
  }, 30_000)

  it('converts PDF to DOCX through the best local structure-aware engine and reports structure', async () => {
    const cwd = await tempDir()
    await copyFile(resolve(import.meta.dirname, 'fixtures/sample.pdf'), join(cwd, 'sample.pdf'))
    const result = await convertDocument({ input: 'sample.pdf', output: 'sample.docx' }, cwd)
    expect(result.format).toBe('docx')
    expect(['pdf2docx', 'libreoffice-writer', 'macos-pdfkit-html', 'plain-text']).toContain(result.engine)
    expect(result.structure).toContain('paragraphs')
    expect(result.verification).toContain('text coverage:')
    if (result.engine === 'macos-pdfkit-html' || result.engine === 'plain-text') {
      expect(result.layoutNote).toContain('No layout-preserving')
    } else {
      expect(result.layoutNote).toBeUndefined()
    }
    const header = await readFile(result.outputPath)
    expect(header.subarray(0, 2).toString('utf8')).toBe('PK')
    expect((await stat(result.outputPath)).size).toBeGreaterThan(100)
    const tool = createDocumentTool()
    const exec = { agent: { session: { id: 'session-docs-pdf', header: { cwd } } } } as never
    const toolText = String(await tool.execute?.({ input: 'sample.pdf', output: 'from-tool.docx' }, exec))
    expect(toolText).toContain('Converted sample.pdf (pdf) -> from-tool.docx (docx')
    expect(toolText).toContain('engine: ')
    expect(toolText).toContain('Verification: text coverage:')
    expect(toolText).toContain('Structure: ')
    expect(toolText).toContain('Sample Resume')
  }, 30_000)

  it('writes styled HTML directly from PDF when PDFKit is available and copies DOCX inputs', async () => {
    const cwd = await tempDir()
    await copyFile(resolve(import.meta.dirname, 'fixtures/sample.pdf'), join(cwd, 'sample.pdf'))
    const html = await convertDocument({ input: 'sample.pdf', output: 'sample.html' }, cwd)
    expect(html.format).toBe('html')
    if (process.platform === 'darwin') {
      expect(html.engine).toBe('macos-pdfkit-html')
      expect(await readFile(html.outputPath, 'utf8')).toContain('Sample Resume')
      const docx = await convertDocument({ input: 'sample.pdf', output: 'native.docx' }, cwd)
      const copied = await convertDocument({ input: 'native.docx', output: 'copy.docx' }, cwd)
      expect(copied.engine).toBe('docx-copy')
      expect(copied.verification).toContain('byte-identical DOCX copy')
      expect((await stat(copied.outputPath)).size).toBe((await stat(docx.outputPath)).size)
    } else {
      expect(html.engine).toBe('markdown-html')
    }
  }, 30_000)
})
