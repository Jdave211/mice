/**
 * Local document conversion tool for Mice. Extracts PDF text with macOS
 * PDFKit (or `pdftotext` / Python PDF fallback) and converts Markdown, text,
 * HTML, RTF, DOCX, and PDF into Markdown, text, HTML, or DOCX without network
 * access or package installation.
 * @module @mice-ai/mice-local-tui/documents
 */

import { execFile } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { promisify } from 'node:util'
import { ToolArgsError, defineTool, type ToolDefinition } from '@mice-ai/mice-tools'
import { extractStructuredDocument, isStructuredDocumentFormat } from './document-context.ts'

const execFileAsync = promisify(execFile)

/** Supported output formats for {@link convertDocument}. */
export type DocumentFormat = 'md' | 'txt' | 'html' | 'docx'

/** Inputs accepted by {@link convertDocument}. */
export interface ConvertDocumentInput {
  /** Source document path relative to the workspace or absolute. */
  readonly input: string
  /** Optional destination path; defaults beside the input with the target extension. */
  readonly output?: string | undefined
  /** Target format; inferred from output extension and defaults to `md`. */
  readonly format?: DocumentFormat | undefined
}

/** Summary returned by one conversion. */
export interface ConvertDocumentResult {
  /** Absolute resolved input path. */
  readonly inputPath: string
  /** Absolute resolved output path. */
  readonly outputPath: string
  /** Source format inferred from extension. */
  readonly sourceFormat: string
  /** Output format written. */
  readonly format: DocumentFormat
  /** Extracted or converted text content. */
  readonly text: string
  /** Character count of the complete extracted source text. */
  readonly sourceChars: number
  /** Converter path used (for example `pdf2docx`, `libreoffice-writer`, `macos-pdfkit-html`, `textutil`). */
  readonly engine: string
  /** Compact structural summary of a produced DOCX (headings, tables, images, paragraphs). */
  readonly structure?: string | undefined
  /** Compact text and structure comparison between source and converted output, when measurable. */
  readonly verification?: string | undefined
  /** Layout fidelity note when only a styled-text fallback was available. */
  readonly layoutNote?: string | undefined
}

const PDFKIT_SCRIPT = `import Foundation
import PDFKit
let path = ProcessInfo.processInfo.environment["MICE_DOCUMENT_INPUT"] ?? ""
guard let doc = PDFDocument(url: URL(fileURLWithPath: path)), let text = doc.string else {
  fputs("cannot extract text from PDF: \\(path)\\n", stderr)
  exit(2)
}
print(text, terminator: "")`

const PYTHON_PDF_SCRIPT = `import sys
path = sys.argv[1]
text = None
try:
    from pypdf import PdfReader
    reader = PdfReader(path)
    text = "\\n".join((page.extract_text() or "") for page in reader.pages)
except Exception:
    try:
        from PyPDF2 import PdfReader
        reader = PdfReader(path)
        text = "\\n".join((page.extract_text() or "") for page in reader.pages)
    except Exception as exc:
        raise SystemExit(f"no Python PDF reader installed: {exc}")
print(text, end="")`

const PYTHON_PDF_TO_DOCX_SCRIPT = `import sys
try:
    from pdf2docx import Converter
except Exception as exc:
    raise SystemExit(f"pdf2docx unavailable: {exc}")
converter = Converter(sys.argv[1])
try:
    converter.convert(sys.argv[2])
finally:
    converter.close()`

const PDFKIT_HTML_SCRIPT = `import Foundation
import PDFKit
import AppKit
let path = ProcessInfo.processInfo.environment["MICE_DOCUMENT_INPUT"] ?? ""
guard let doc = PDFDocument(url: URL(fileURLWithPath: path)), doc.pageCount > 0 else {
  fputs("cannot read PDF: \\(path)\\n", stderr)
  exit(2)
}
let combined = NSMutableAttributedString()
for index in 0..<doc.pageCount {
  guard let page = doc.page(at: index), let attributed = page.attributedString else { continue }
  if index > 0 { combined.append(NSAttributedString(string: "\\n")) }
  combined.append(attributed)
}
if combined.length == 0 {
  fputs("PDF has no extractable styled text\\n", stderr)
  exit(3)
}
do {
  let html = try combined.data(from: NSRange(location: 0, length: combined.length), documentAttributes: [.documentType: NSAttributedString.DocumentType.html])
  FileHandle.standardOutput.write(html)
} catch {
  fputs("PDF HTML conversion failed: \\(error)\\n", stderr)
  exit(4)
}`


function inferSourceFormat(path: string): string {
  const extension = extname(path).toLowerCase()
  return extension === '' ? 'txt' : extension.slice(1)
}

function isDocumentFormat(value: string): value is DocumentFormat {
  return value === 'md' || value === 'txt' || value === 'html' || value === 'docx'
}

function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/giu, ' ')
    .replace(/&amp;/giu, '&')
    .replace(/&lt;/giu, '<')
    .replace(/&gt;/giu, '>')
    .replace(/&quot;/giu, '"')
    .replace(/&#39;|&apos;/giu, "'")
}

function stripHtml(text: string): string {
  return decodeEntities(text
    .replace(/<script\b[\s\S]*?<\/script>/giu, '')
    .replace(/<style\b[\s\S]*?<\/style>/giu, '')
    .replace(/<\/(?:p|div|li|tr|h[1-6]|section|article)>/giu, '\n')
    .replace(/<br\s*\/?>/giu, '\n')
    .replace(/<[^>]+>/gu, ''))
    .replace(/[ \t]+\n/gu, '\n')
    .replace(/\n{3,}/gu, '\n\n')
    .trim()
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/gu, '&amp;')
    .replace(/</gu, '&lt;')
    .replace(/>/gu, '&gt;')
    .replace(/"/gu, '&quot;')
}

function inlineMarkdown(text: string): string {
  let output = escapeHtml(text)
  output = output.replace(/`([^`]+)`/gu, '<code>$1</code>')
  output = output.replace(/\*\*([^*]+)\*\*/gu, '<strong>$1</strong>')
  output = output.replace(/__([^_]+)__/gu, '<strong>$1</strong>')
  output = output.replace(/(?<!\w)\*([^*]+)\*(?!\w)/gu, '<em>$1</em>')
  output = output.replace(/\[([^\]]+)\]\(([^)]+)\)/gu, '<a href="$2">$1</a>')
  return output
}

/**
 * Convert basic Markdown lines into a standalone HTML document body.
 * @param markdown - markdown or plain text input.
 * @returns complete HTML document string.
 */
export function markdownToHtml(markdown: string): string {
  const lines = markdown.replace(/\r\n?/gu, '\n').split('\n')
  const body: string[] = []
  let inList = false
  let inCode = false
  for (const raw of lines) {
    const line = raw.trimEnd()
    if (line.startsWith('```')) {
      if (inCode) {
        body.push('</code></pre>')
        inCode = false
      } else {
        if (inList) {
          body.push('</ul>')
          inList = false
        }
        body.push('<pre><code>')
        inCode = true
      }
      continue
    }
    if (inCode) {
      body.push(escapeHtml(raw))
      continue
    }
    const heading = /^(#{1,6})\s+(.*)$/u.exec(line)
    if (heading !== null) {
      if (inList) {
        body.push('</ul>')
        inList = false
      }
      const level = (heading[1] ?? '#').length
      body.push(`<h${level}>${inlineMarkdown(heading[2] ?? '')}</h${level}>`)
      continue
    }
    const bullet = /^\s*[-*+]\s+(.*)$/u.exec(line)
    if (bullet !== null) {
      if (!inList) {
        body.push('<ul>')
        inList = true
      }
      body.push(`<li>${inlineMarkdown(bullet[1] ?? '')}</li>`)
      continue
    }
    if (inList) {
      body.push('</ul>')
      inList = false
    }
    if (line.trim() === '') {
      body.push('')
      continue
    }
    if (/^\s*(?:---+|___+|\*\*\*+)\s*$/u.test(line)) {
      body.push('<hr>')
      continue
    }
    body.push(`<p>${inlineMarkdown(line)}</p>`)
  }
  if (inList) body.push('</ul>')
  if (inCode) body.push('</code></pre>')
  return `<!doctype html><html><head><meta charset="utf-8"></head><body>${body.join('\n')}</body></html>`
}

async function commandAvailable(command: string): Promise<boolean> {
  try {
    await execFileAsync('which', [command], { timeout: 2000 })
    return true
  } catch (_commandMissing) {
    return false
  }
}

async function runCommand(
  command: string,
  args: readonly string[],
  options: { env?: NodeJS.ProcessEnv; timeout?: number } = {},
): Promise<string> {
  const result = await execFileAsync(command, [...args], {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    timeout: options.timeout ?? 30_000,
    ...(options.env === undefined ? {} : { env: options.env }),
  })
  return result.stdout
}

/** Extract text from a PDF using local system tools only. */
async function extractPdfText(path: string): Promise<string> {
  const errors: string[] = []
  if (process.platform === 'darwin' && await commandAvailable('swift')) {
    try {
      const text = await runCommand('/usr/bin/swift', ['-e', PDFKIT_SCRIPT], {
        env: { ...process.env, MICE_DOCUMENT_INPUT: path },
        timeout: 45_000,
      })
      if (text.trim() !== '') return text
      errors.push('swift PDFKit returned empty text')
    } catch (error: unknown) {
      errors.push(`swift PDFKit: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  if (await commandAvailable('pdftotext')) {
    try {
      const text = await runCommand('pdftotext', [path, '-'])
      if (text.trim() !== '') return text
      errors.push('pdftotext returned empty text')
    } catch (error: unknown) {
      errors.push(`pdftotext: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  if (await commandAvailable('python3')) {
    try {
      const text = await runCommand('python3', ['-c', PYTHON_PDF_SCRIPT, path])
      if (text.trim() !== '') return text
      errors.push('python3 PDF reader returned empty text')
    } catch (error: unknown) {
      errors.push(`python3 PDF reader: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  if (errors.length === 0) throw new Error('no PDF text extractor is available on this system')
  throw new Error(`could not extract PDF text: ${errors.join('; ')}`)
}

async function fileHasContent(path: string): Promise<boolean> {
  try {
    return (await stat(path)).size > 0
  } catch (_missingOutput) {
    return false
  }
}

async function findSoffice(): Promise<string | undefined> {
  const explicit = process.env.MICE_SOFFICE_BIN
  if (explicit !== undefined && explicit.trim() !== '' && await commandAvailable(explicit)) return explicit
  for (const candidate of ['soffice', 'libreoffice']) if (await commandAvailable(candidate)) return candidate
  for (const candidate of [
    '/Applications/LibreOffice.app/Contents/MacOS/soffice',
    '/opt/homebrew/bin/soffice',
    '/usr/local/bin/soffice',
  ]) {
    if (await commandAvailable(candidate)) return candidate
  }
  return undefined
}

async function convertPdfWithSoffice(soffice: string, inputPath: string, outputPath: string): Promise<boolean> {
  const scratch = await mkdtemp(join(tmpdir(), 'mice-pdf-word-'))
  try {
    const profile = join(scratch, 'profile')
    const outDir = join(scratch, 'out')
    await mkdir(outDir, { recursive: true })
    await runCommand(soffice, [
      '--headless', '--norestore', '--nolockcheck', '--nodefault', '--nofirststartwizard',
      `-env:UserInstallation=file://${profile}`,
      '--infilter=writer_pdf_import',
      '--convert-to', 'docx:Office Open XML Text',
      '--outdir', outDir, inputPath,
    ], { timeout: 120_000 })
    const produced = join(outDir, `${basename(inputPath, extname(inputPath))}.docx`)
    if (!await fileHasContent(produced)) return false
    await copyFile(produced, outputPath)
    return true
  } finally {
    await rm(scratch, { recursive: true, force: true })
  }
}

/**
 * Promote likely heading paragraphs in PDFKit's Cocoa HTML output based on
 * font size relative to the document body, preserving inline run styling.
 * @param html - HTML emitted by NSAttributedString from PDFKit.
 * @returns HTML with oversized short paragraphs changed to h1-h3 where clear.
 */
export function enhancePdfKitHtml(html: string): string {
  const classes = new Map<string, number>()
  for (const match of html.matchAll(/\.(p\d+)\s*\{[^}]*?font(?:-size)?\s*:\s*[^;}]*?([0-9.]+)px/gu)) {
    const name = match[1]
    const size = Number(match[2])
    if (name !== undefined && Number.isFinite(size) && size > 0) classes.set(name, size)
  }
  if (classes.size < 2) return html
  const paragraphs = [...html.matchAll(/<p class="(p\d+)"([^>]*)>([\s\S]*?)<\/p>/gu)]
  if (paragraphs.length === 0) return html
  const weights = new Map<number, number>()
  for (const match of paragraphs) {
    const size = classes.get(match[1] ?? '')
    if (size === undefined) continue
    const text = (match[3] ?? '').replace(/<[^>]+>/gu, '').trim()
    weights.set(size, (weights.get(size) ?? 0) + text.length + 1)
  }
  if (weights.size === 0) return html
  const bodySize = [...weights.entries()].sort((left, right) => right[1] - left[1] || left[0] - right[0])[0]?.[0]
  if (bodySize === undefined) return html
  return html.replace(/<p class="(p\d+)"([^>]*)>([\s\S]*?)<\/p>/gu, (whole, className: string, attrs: string, inner: string) => {
    const size = classes.get(className)
    const text = inner.replace(/<[^>]+>/gu, '').trim()
    if (size === undefined || text === '' || text.length > 180) return whole
    const ratio = size / bodySize
    const tag = ratio >= 1.5 ? 'h1' : ratio >= 1.25 ? 'h2' : ratio >= 1.12 ? 'h3' : undefined
    if (tag === undefined) return whole
    return `<${tag} class="${className}"${attrs}>${inner}</${tag}>`
  })
}

async function convertPdfWithStyledHtml(inputPath: string, outputPath: string): Promise<boolean> {
  if (process.platform !== 'darwin' || !await commandAvailable('swift')) return false
  const html = await runCommand('/usr/bin/swift', ['-e', PDFKIT_HTML_SCRIPT], {
    env: { ...process.env, MICE_DOCUMENT_INPUT: inputPath },
    timeout: 60_000,
  })
  if (html.trim() === '') return false
  if (await commandAvailable('textutil')) {
    const htmlPath = `${outputPath}.source.html`
    await writeFile(htmlPath, enhancePdfKitHtml(html), 'utf8')
    try {
      await runCommand('/usr/bin/textutil', ['-convert', 'docx', '-output', outputPath, htmlPath], { timeout: 60_000 })
      return await fileHasContent(outputPath)
    } finally {
      await rm(htmlPath, { force: true })
    }
  }
  return false
}

async function pdfStyledHtml(inputPath: string): Promise<string | undefined> {
  if (process.platform !== 'darwin' || !await commandAvailable('swift')) return undefined
  try {
    const html = await runCommand('/usr/bin/swift', ['-e', PDFKIT_HTML_SCRIPT], {
      env: { ...process.env, MICE_DOCUMENT_INPUT: inputPath },
      timeout: 60_000,
    })
    return html.trim() === '' ? undefined : html
  } catch (_pdfHtmlFailed) {
    return undefined
  }
}

async function analyzeDocx(path: string): Promise<string | undefined> {
  if (!await commandAvailable('unzip')) return undefined
  try {
    const xml = await runCommand('unzip', ['-p', path, 'word/document.xml'])
    const count = (pattern: RegExp): number => (xml.match(pattern) ?? []).length
    const paragraphs = count(/<w:p\b/gu)
    const tables = count(/<w:tbl\b/gu)
    const headings = count(/<w:pStyle\b[^>]*w:val="(?:Heading|heading)[^"]*"/gu) + count(/<w:outlineLvl\b/gu)
    const images = count(/<w:drawing\b|<w:pict\b/gu)
    const lists = count(/<w:numPr\b/gu)
    const pageBreaks = count(/<w:br\b[^>]*w:type="page"/gu)
    const fonts = [...new Set([...xml.matchAll(/<w:rFonts\b[^>]*?w:ascii="([^"]+)"/gu)]
      .map(match => match[1])
      .filter((font): font is string => font !== undefined && font.trim() !== ''))]
    const parts = [`${String(paragraphs)} paragraphs`]
    if (headings > 0) parts.push(`${String(headings)} headings`)
    if (tables > 0) parts.push(`${String(tables)} tables`)
    if (images > 0) parts.push(`${String(images)} images`)
    if (lists > 0) parts.push(`${String(lists)} list items`)
    if (pageBreaks > 0) parts.push(`${String(pageBreaks)} page breaks`)
    if (fonts.length > 0) parts.push(`fonts: ${fonts.slice(0, 6).join(', ')}`)
    return parts.join(', ')
  } catch (_docxInspectFailed) {
    return undefined
  }
}

function textTokens(text: string): string[] {
  return text.toLowerCase().match(/[a-z0-9]{2,}/gu) ?? []
}

/**
 * Compare normalized source and converted text terms to expose lost content
 * alongside the DOCX structure summary.
 * @param source - extracted source document text.
 * @param converted - extracted converted document text.
 * @returns coverage summary with up to eight missing source terms.
 */
export function describeTextCoverage(source: string, converted: string): string {
  const sourceTokens = textTokens(source)
  const convertedSet = new Set(textTokens(converted))
  const uniqueSource = [...new Set(sourceTokens)]
  if (uniqueSource.length === 0) return 'text coverage: source has no extractable terms'
  const missing = uniqueSource.filter(token => !convertedSet.has(token))
  const preserved = uniqueSource.length - missing.length
  const percent = Math.round((preserved / uniqueSource.length) * 100)
  if (missing.length === 0) return `text coverage: ${String(percent)}% (${String(preserved)}/${String(uniqueSource.length)} source terms present in output)`
  return `text coverage: ${String(percent)}% (${String(preserved)}/${String(uniqueSource.length)} source terms present; missing: ${missing.slice(0, 8).join(', ')})`
}

interface PdfDocxResult {
  readonly engine: string
  readonly layoutNote?: string | undefined
}

async function convertPdfToDocx(inputPath: string, outputPath: string): Promise<PdfDocxResult> {
  if (await commandAvailable('python3')) {
    try {
      await runCommand('python3', ['-c', PYTHON_PDF_TO_DOCX_SCRIPT, inputPath, outputPath], { timeout: 120_000 })
      if (await fileHasContent(outputPath)) return { engine: 'pdf2docx' }
    } catch (_pdf2docxUnavailable) {
      await rm(outputPath, { force: true })
    }
  }
  const soffice = await findSoffice()
  if (soffice !== undefined) {
    try {
      if (await convertPdfWithSoffice(soffice, inputPath, outputPath)) return { engine: 'libreoffice-writer' }
    } catch (_sofficeFailed) {
      await rm(outputPath, { force: true })
    }
  }
  try {
    if (await convertPdfWithStyledHtml(inputPath, outputPath)) {
      return {
        engine: 'macos-pdfkit-html',
        layoutNote: 'No layout-preserving PDF converter (pdf2docx or LibreOffice Writer PDF import) was found; styled text was preserved in DOCX. Tables, columns, exact spacing, and some images may differ; install pdf2docx or LibreOffice for full layout reconstruction, then verify rendered pages.',
      }
    }
  } catch (_styledHtmlFailed) {
    await rm(outputPath, { force: true })
  }
  const text = await extractPdfText(inputPath)
  await writeDocx(text.endsWith('\n') ? text : `${text}\n`, outputPath)
  return {
    engine: 'plain-text',
    layoutNote: 'Only plain-text PDF extraction was available, so original layout/styling could not be preserved. Install pdf2docx or LibreOffice Writer PDF import for faithful conversion; verify before relying on formatting.',
  }
}

async function extractSourceText(path: string, sourceFormat: string): Promise<string> {
  if (sourceFormat === 'pdf') return await extractPdfText(path)
  if (sourceFormat === 'md' || sourceFormat === 'markdown' || sourceFormat === 'txt' || sourceFormat === 'text') {
    return await readFile(path, 'utf8')
  }
  if (sourceFormat === 'html' || sourceFormat === 'htm') {
    return stripHtml(await readFile(path, 'utf8'))
  }
  if (process.platform === 'darwin' && await commandAvailable('textutil')) {
    return await runCommand('/usr/bin/textutil', ['-convert', 'txt', '-stdout', path])
  }
  if (sourceFormat === 'docx') {
    if (await commandAvailable('unzip')) {
      const xml = await runCommand('unzip', ['-p', path, 'word/document.xml'])
      return stripHtml(xml.replace(/<w:tab\b[^>]*\/>/giu, '\t').replace(/<\/w:p>/giu, '\n'))
    }
  }
  throw new Error(`cannot read .${sourceFormat} input without textutil or a supported converter`)
}

async function writeDocx(text: string, outputPath: string): Promise<string> {
  if (process.platform === 'darwin' && await commandAvailable('textutil')) {
    const htmlPath = `${outputPath}.source.html`
    await writeFile(htmlPath, markdownToHtml(text), 'utf8')
    try {
      await runCommand('/usr/bin/textutil', ['-convert', 'docx', '-output', outputPath, htmlPath], { timeout: 30_000 })
    } finally {
      await rm(htmlPath, { force: true })
    }
    return 'textutil'
  }
  if (await commandAvailable('pandoc')) {
    const txtPath = `${outputPath}.source.md`
    await writeFile(txtPath, text, 'utf8')
    try {
      await runCommand('pandoc', [txtPath, '-o', outputPath])
    } finally {
      await rm(txtPath, { force: true })
    }
    return 'pandoc'
  }
  throw new Error('DOCX conversion requires macOS textutil or pandoc')
}

/**
 * Convert one local document and write the requested output file.
 * @param input - conversion request.
 * @param cwd - workspace directory used to resolve relative paths.
 * @returns conversion summary and extracted source text.
 */
export async function convertDocument(input: ConvertDocumentInput, cwd: string): Promise<ConvertDocumentResult> {
  if (input.input.trim() === '') throw new ToolArgsError(['input must not be blank'])
  const inputPath = isAbsolute(input.input) ? resolve(input.input) : resolve(cwd, input.input)
  try {
    const info = await stat(inputPath)
    if (!info.isFile()) throw new Error('not a file')
  } catch (_missingInput) {
    throw new ToolArgsError([`input file does not exist: ${input.input}`])
  }
  const sourceFormat = inferSourceFormat(inputPath)
  const explicitFormat = input.format?.toLowerCase()
  if (explicitFormat !== undefined && !isDocumentFormat(explicitFormat)) {
    throw new ToolArgsError(['format must be one of md, txt, html, docx'])
  }
  let format: DocumentFormat = explicitFormat === undefined ? 'md' : explicitFormat
  const outputSpec = input.output?.trim() ?? ''
  if (outputSpec !== '') {
    const extension = extname(outputSpec).toLowerCase().slice(1)
    if (isDocumentFormat(extension)) format = extension
  }
  let outputPath = join(dirname(inputPath), `${basename(inputPath, extname(inputPath))}.${format}`)
  if (outputSpec !== '') {
    outputPath = isAbsolute(outputSpec) ? resolve(outputSpec) : resolve(cwd, outputSpec)
  }
  const rel = relative(cwd, outputPath)
  if (rel.startsWith('..') || isAbsolute(rel)) {
    throw new ToolArgsError(['output path must stay inside the workspace directory'])
  }
  const extracted = await extractSourceText(inputPath, sourceFormat)
  const text = extracted.endsWith('\n') ? extracted : `${extracted}\n`
  await mkdir(dirname(outputPath), { recursive: true })
  let engine = 'text'
  let layoutNote: string | undefined
  if (format === 'txt' || format === 'md') {
    await writeFile(outputPath, text, 'utf8')
    if (format === 'md' && sourceFormat === 'docx' && process.platform === 'darwin' && await commandAvailable('textutil')) engine = 'textutil'
  } else if (format === 'html') {
    if (sourceFormat === 'pdf') {
      const styled = await pdfStyledHtml(inputPath)
      if (styled !== undefined) {
        await writeFile(outputPath, enhancePdfKitHtml(styled), 'utf8')
        engine = 'macos-pdfkit-html'
      } else {
        await writeFile(outputPath, markdownToHtml(text), 'utf8')
        engine = 'markdown-html'
      }
    } else {
      await writeFile(outputPath, markdownToHtml(text), 'utf8')
      engine = 'markdown-html'
    }
  } else if (sourceFormat === 'pdf') {
    const converted = await convertPdfToDocx(inputPath, outputPath)
    engine = converted.engine
    layoutNote = converted.layoutNote
  } else if (sourceFormat === 'docx') {
    if (resolve(inputPath) === resolve(outputPath)) engine = 'in-place'
    else {
      await copyFile(inputPath, outputPath)
      engine = 'docx-copy'
    }
  } else {
    engine = await writeDocx(text, outputPath)
  }
  const structure = format === 'docx' ? await analyzeDocx(outputPath) : undefined
  let verification: string | undefined
  if (format === 'docx' && sourceFormat === 'docx' && resolve(inputPath) !== resolve(outputPath)) {
    verification = 'byte-identical DOCX copy; structure and styles preserved'
  } else if (format === 'docx' && sourceFormat === 'pdf') {
    try {
      const convertedText = await extractSourceText(outputPath, 'docx')
      verification = describeTextCoverage(extracted, convertedText)
    } catch (_convertedTextUnavailable) {
      // Output text verification is optional when no DOCX reader is available.
      verification = undefined
    }
  }
  return {
    inputPath,
    outputPath,
    sourceFormat,
    format,
    text: extracted,
    sourceChars: extracted.length,
    engine,
    ...(structure === undefined ? {} : { structure }),
    ...(verification === undefined ? {} : { verification }),
    ...(layoutNote === undefined ? {} : { layoutNote }),
  }
}

/**
 * Create the model-facing in-place document reader. Unlike `convert_document`,
 * it extracts text and structure without writing or converting any file, so
 * informational questions and read-only turns can inspect PDFs and Office
 * documents without creating copies.
 * @returns tool definition registered by the interactive Mice plugin.
 */
export function createReadDocumentTool(): ToolDefinition {
  return defineTool({
    name: 'read_document',
    description: 'Read and extract text and structure from an existing local PDF, DOCX, XLSX, PPTX, Markdown, TXT, HTML, RTF, EML, or MBOX without writing or converting any file. Office files include headers/footers/comments, sheet cells/formulas, or slide notes and speaker notes when present. Use this to answer questions about a document or email in place; use convert_document only when the user explicitly asks to convert or create a copy.',
    parameters: {
      input: { type: 'string', required: true, description: 'Source document path, relative to the workspace or absolute.' },
    },
    output: {
      schema: { type: 'string' as const },
      render: (_args: unknown, value: string) => [{ type: 'text' as const, text: value }],
    },
    guidance: {
      section: 'tool:documents',
      order: 'TOOL_JOBS',
      text: 'Use read_document to inspect existing PDF, DOCX, XLSX, PPTX, Markdown, TXT, HTML, RTF, EML, or MBOX content in place without creating or modifying files. It extracts Office headers/footers/comments, spreadsheet cells/formulas, slide notes, and email headers/body/attachments; render pages with document_render for visual layout. Use convert_document only when the user explicitly asks to convert or create an output copy. Never convert files or install packages just to answer an informational question.',
      retirement: 'In-place document reading is unavailable; do not claim to inspect PDF/DOCX content.',
    },
    async execute(args, exec) {
      if (args.input.trim() === '') throw new ToolArgsError(['input must not be blank'])
      const cwd = exec.agent?.session.header.cwd ?? process.cwd()
      const inputPath = isAbsolute(args.input) ? resolve(args.input) : resolve(cwd, args.input)
      try {
        const info = await stat(inputPath)
        if (!info.isFile()) throw new Error('not a file')
      } catch (_missingInput) {
        throw new ToolArgsError([`input file does not exist: ${args.input}`])
      }
      const format = inferSourceFormat(inputPath)
      const supported = ['pdf', 'docx', 'xlsx', 'pptx', 'md', 'markdown', 'txt', 'text', 'html', 'htm', 'rtf', 'eml', 'mbox']
      if (!supported.includes(format)) {
        throw new ToolArgsError([`read_document supports PDF, DOCX, XLSX, PPTX, Markdown, TXT, HTML, RTF, EML, and MBOX; .${format} is not supported without conversion`])
      }
      let extracted: string
      let richStructure: string | undefined
      if (isStructuredDocumentFormat(format)) {
        const rich = await extractStructuredDocument(inputPath, format)
        if (rich !== undefined) {
          extracted = rich.text
          richStructure = rich.structure
        } else if (format === 'docx') {
          extracted = await extractSourceText(inputPath, format)
        } else {
          throw new ToolArgsError([`read_document could not parse .${format} input in place; ensure the file is a valid Office/email file and unzip is available, or use the office skill tools`])
        }
      } else {
        extracted = await extractSourceText(inputPath, format)
      }
      const structure = richStructure ?? (format === 'docx' ? await analyzeDocx(inputPath) : undefined)
      const preview = extracted.length > 12000 ? `${extracted.slice(0, 11999)}…` : extracted
      const structureLine = structure === undefined ? '' : `\nStructure: ${structure}.`
      return `Read ${relative(cwd, inputPath) || inputPath} (${format}, ${extracted.length} chars, in place; no files written).${structureLine}\n\n${preview}`
    },
    presentCall: args => ({ card: 'generic', title: `read_document ${basename(args.input)}`, kind: 'read', locations: [{ path: args.input }] }),
  })
}

/**
 * Create the model-facing document conversion tool.
 * @returns tool definition registered by the interactive Mice plugin.
 */
export function createDocumentTool(): ToolDefinition {
  return defineTool({
    name: 'convert_document',
    description: 'Convert a local document to Markdown, text, HTML, or DOCX without network access, writing the output to the requested or default path. PDF-to-DOCX uses structure-aware conversion and reports engine, structure, text coverage, and layout limits. Use read_document instead for read-only questions about existing documents; use convert_document only when the user asks to convert or create a file.',
    parameters: {
      input: { type: 'string', required: true, description: 'Source document path, relative to the workspace or absolute.' },
      output: { type: 'string', description: 'Output path inside the workspace; defaults to the input basename with the target extension.' },
      format: { type: 'string', enum: ['md', 'txt', 'html', 'docx'] as const, description: 'Output format; inferred from output extension and defaults to md.' },
    },
    output: {
      schema: { type: 'string' as const },
      render: (_args: unknown, value: string) => [{ type: 'text' as const, text: value }],
    },
    guidance: {
      section: 'tool:documents',
      order: 'TOOL_JOBS',
      text: 'Use read_document to inspect existing PDF/DOCX/TXT/Markdown/HTML/RTF content in place without writing files. Use convert_document only when the user explicitly asks to convert or create an output copy; PDF-to-DOCX tries pdf2docx, LibreOffice Writer PDF import, then styled PDFKit HTML and reports engine, output structure, text coverage, and layout limits. For Office edits/conversions, load the office skill, then render output with document_render and inspect its images before claiming style or design is preserved. Never convert files or install packages just to answer an informational question.',
      retirement: 'Document conversion is unavailable; do not claim to read or convert PDF/DOCX files.',
    },
    async execute(args, exec) {
      const cwd = exec.agent?.session.header.cwd ?? process.cwd()
      try {
        const result = await convertDocument({
          input: args.input,
          ...(args.output === undefined ? {} : { output: args.output }),
          ...(args.format === undefined ? {} : { format: args.format }),
        }, cwd)
        const outputLabel = relative(cwd, result.outputPath) || result.outputPath
        const preview = result.text.length > 12000 ? `${result.text.slice(0, 11999)}…` : result.text
        const structure = result.structure === undefined ? '' : `\nStructure: ${result.structure}.`
        const verification = result.verification === undefined ? '' : `\nVerification: ${result.verification}.`
        const note = result.layoutNote === undefined ? '' : `\nLayout note: ${result.layoutNote}`
        return `Converted ${relative(cwd, result.inputPath) || result.inputPath} (${result.sourceFormat}) -> ${outputLabel} (${result.format}, ${result.sourceChars} chars, engine: ${result.engine}).${verification}${structure}${note}\n\n${preview}`
      } catch (error: unknown) {
        if (error instanceof ToolArgsError) throw error
        throw new ToolArgsError([error instanceof Error ? error.message : String(error)])
      }
    },
    presentCall: args => ({ card: 'generic', title: `convert_document ${basename(args.input)}`, kind: 'execute' }),
  })
}
