/**
 * Local document conversion tool for Mice. Extracts PDF text with macOS
 * PDFKit (or `pdftotext` / Python PDF fallback) and converts Markdown, text,
 * HTML, RTF, DOCX, and PDF into Markdown, text, HTML, or DOCX without network
 * access or package installation.
 * @module @deepseek-ai/dsh-local-tui/documents
 */

import { execFile } from 'node:child_process'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path'
import { promisify } from 'node:util'
import { ToolArgsError, defineTool, type ToolDefinition } from '@deepseek-ai/dsh-tools'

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

async function writeDocx(text: string, outputPath: string): Promise<void> {
  if (process.platform === 'darwin' && await commandAvailable('textutil')) {
    const htmlPath = `${outputPath}.source.html`
    await writeFile(htmlPath, markdownToHtml(text), 'utf8')
    try {
      await runCommand('/usr/bin/textutil', ['-convert', 'docx', '-output', outputPath, htmlPath], { timeout: 30_000 })
    } finally {
      const { rm } = await import('node:fs/promises')
      await rm(htmlPath, { force: true })
    }
    return
  }
  if (await commandAvailable('pandoc')) {
    const txtPath = `${outputPath}.source.md`
    await writeFile(txtPath, text, 'utf8')
    try {
      await runCommand('pandoc', [txtPath, '-o', outputPath])
    } finally {
      const { rm } = await import('node:fs/promises')
      await rm(txtPath, { force: true })
    }
    return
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
  if (format === 'txt') {
    await writeFile(outputPath, text, 'utf8')
  } else if (format === 'md') {
    await writeFile(outputPath, text, 'utf8')
  } else if (format === 'html') {
    await writeFile(outputPath, markdownToHtml(text), 'utf8')
  } else {
    await writeDocx(text, outputPath)
  }
  return {
    inputPath,
    outputPath,
    sourceFormat,
    format,
    text: extracted,
    sourceChars: extracted.length,
  }
}

/**
 * Create the model-facing document conversion tool.
 * @returns tool definition registered by the interactive Mice plugin.
 */
export function createDocumentTool(): ToolDefinition {
  return defineTool({
    name: 'convert_document',
    description: 'Extract or convert a local document without network access. Reads PDF, Markdown, text, HTML, RTF, or DOCX and writes Markdown, text, HTML, or DOCX; returns the extracted text. Use this for PDFs and binary documents instead of read or installing packages.',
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
      text: 'Use convert_document to extract text from PDFs or convert documents to Markdown, HTML, TXT, or DOCX. Do not try to read binary PDF/DOCX files with read and do not install PDF packages.',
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
        return `Converted ${relative(cwd, result.inputPath) || result.inputPath} (${result.sourceFormat}) -> ${outputLabel} (${result.format}, ${result.sourceChars} chars).\n\n${preview}`
      } catch (error: unknown) {
        if (error instanceof ToolArgsError) throw error
        throw new ToolArgsError([error instanceof Error ? error.message : String(error)])
      }
    },
    presentCall: args => ({ card: 'generic', title: `convert_document ${basename(args.input)}`, kind: 'execute' }),
  })
}
