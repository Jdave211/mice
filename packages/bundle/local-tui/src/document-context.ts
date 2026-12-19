/**
 * Read-only local document context extraction for Office OOXML and email files.
 * Uses the system `unzip` for OOXML parts and pure Node parsing for RFC 822
 * email/MBOX, returning readable text plus structure without writing files.
 * @module @mice-ai/mice-local-tui/document-context
 */

import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

/** Rich read-only extraction result used by `read_document`. */
export interface StructuredDocument {
  /** Extracted readable text with lightweight Markdown-style markers. */
  readonly text: string
  /** Compact structure summary when the format exposes one. */
  readonly structure?: string | undefined
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&lt;/gu, '<')
    .replace(/&gt;/gu, '>')
    .replace(/&quot;/gu, '"')
    .replace(/&apos;/gu, "'")
    .replace(/&#(\d+);/gu, (_whole, value: string) => String.fromCodePoint(Number(value)))
    .replace(/&#x([0-9a-f]+);/giu, (_whole, value: string) => String.fromCodePoint(Number.parseInt(value, 16)))
    .replace(/&amp;/gu, '&')
}

function stripXmlTags(xml: string): string {
  return decodeXmlEntities(xml.replace(/<[^>]+>/gu, ''))
}

function xmlAttribute(tag: string, name: string): string | undefined {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
  const match = new RegExp(String.raw`\b${escaped}\s*=\s*"([^"]*)"`, 'iu').exec(tag)
  return match?.[1]
}

function tagContent(xml: string, tag: string): string | undefined {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
  const match = new RegExp(String.raw`<${escaped}\b[^>]*>([\s\S]*?)<\/${escaped}>`, 'iu').exec(xml)
  return match === null ? undefined : stripXmlTags(match[1] ?? '').trim()
}

function allTagText(xml: string, tag: string): string[] {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
  const values: string[] = []
  for (const match of xml.matchAll(new RegExp(String.raw`<${escaped}\b[^>]*>([\s\S]*?)<\/${escaped}>`, 'giu'))) {
    const text = stripXmlTags(match[1] ?? '').trim()
    if (text !== '') values.push(text)
  }
  return values
}

async function unzipList(path: string): Promise<string[] | undefined> {
  try {
    const result = await execFileAsync('unzip', ['-Z1', path], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: 30_000 })
    const output = typeof result === 'string' ? result : result.stdout
    return output.split(/\r?\n/u).map(line => line.trim()).filter(line => line !== '')
  } catch (_unzipUnavailable) {
    return undefined
  }
}

async function unzipPart(path: string, entry: string): Promise<string | undefined> {
  try {
    const result = await execFileAsync('unzip', ['-p', path, entry], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, timeout: 30_000 })
    return typeof result === 'string' ? result : result.stdout
  } catch (_entryUnavailable) {
    return undefined
  }
}

function docxParagraphText(paragraph: string): string {
  const style = /<w:pStyle\b[^>]*w:val="([^"]*)"/u.exec(paragraph)?.[1] ?? ''
  const headingLevel = /heading\s*([1-6])/iu.exec(style)?.[1]
  const listPrefix = /<w:numPr\b/u.test(paragraph) ? '- ' : ''
  const text = paragraph
    .replace(/<w:instrText\b[\s\S]*?<\/w:instrText>/gu, '')
    .replace(/<w:delText\b[\s\S]*?<\/w:delText>/gu, '')
    .replace(/<w:tab\b[^>]*\/>/gu, '\t')
    .replace(/<w:br\b[^>]*\/>/gu, '\n')
    .replace(/<w:cr\b[^>]*\/>/gu, '\n')
    .replace(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/gu, '$1')
    .replace(/<w:t\b[^>]*\/>/gu, '')
    .replace(/<[^>]+>/gu, '')
  const decoded = decodeXmlEntities(text).replace(/[ \t]+$/gmu, '').trim()
  if (decoded === '') return ''
  if (headingLevel !== undefined) return `${'#'.repeat(Number(headingLevel))} ${decoded}`
  return `${listPrefix}${decoded}`
}

function docxBodyText(xml: string): { text: string; paragraphs: number; tables: number } {
  const blocks = /<w:tbl\b[^>]*>[\s\S]*?<\/w:tbl>|<w:p\b[^>]*>[\s\S]*?<\/w:p>/gu
  const lines: string[] = []
  let paragraphs = 0
  let tables = 0
  for (const match of xml.matchAll(blocks)) {
    const block = match[0]
    if (block.startsWith('<w:tbl')) {
      tables += 1
      for (const row of block.matchAll(/<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/gu)) {
        const cells = [...(row[1] ?? '').matchAll(/<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/gu)]
          .map(cell => [...(cell[1] ?? '').matchAll(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/gu)]
            .map(paragraph => docxParagraphText(paragraph[0]).replace(/^#+\s+/u, ''))
            .filter(Boolean)
            .join(' '))
        if (cells.some(cell => cell !== '')) lines.push(cells.join(' | '))
      }
      continue
    }
    const text = docxParagraphText(block)
    if (text === '') continue
    paragraphs += 1
    lines.push(text)
  }
  return { text: lines.join('\n'), paragraphs, tables }
}

async function extractDocx(path: string): Promise<StructuredDocument | undefined> {
  const entries = await unzipList(path)
  if (entries === undefined || !entries.includes('word/document.xml')) return undefined
  const files = new Set(entries)
  const documentXml = await unzipPart(path, 'word/document.xml')
  if (documentXml === undefined) return undefined
  const body = docxBodyText(documentXml)
  const sections: string[] = [body.text]
  const extraParts = [
    ...entries.filter(entry => /^word\/header\d*\.xml$/u.test(entry)).sort(),
    ...entries.filter(entry => /^word\/footer\d*\.xml$/u.test(entry)).sort(),
    ...entries.filter(entry => entry === 'word/footnotes.xml' || entry === 'word/comments.xml'),
  ]
  const extras: string[] = []
  for (const part of extraParts) {
    const xml = await unzipPart(path, part)
    if (xml === undefined) continue
    const text = docxBodyText(xml).text.trim()
    if (text !== '') extras.push(`[${part.replace(/^word\//u, '').replace(/\.xml$/u, '')}]\n${text}`)
  }
  if (extras.length > 0) sections.push('', ...extras)
  const coreXml = files.has('docProps/core.xml') ? await unzipPart(path, 'docProps/core.xml') : undefined
  if (coreXml !== undefined) {
    const metadata = [
      ['title', tagContent(coreXml, 'dc:title')],
      ['creator', tagContent(coreXml, 'dc:creator')],
      ['created', tagContent(coreXml, 'dcterms:created')],
      ['modified', tagContent(coreXml, 'dcterms:modified')],
    ].filter((entry): entry is [string, string] => entry[1] !== undefined && entry[1] !== '')
    if (metadata.length > 0) sections.push('', `Metadata: ${metadata.map(([key, value]) => `${key}=${value}`).join('; ')}`)
  }
  const relsXml = files.has('word/_rels/document.xml.rels') ? await unzipPart(path, 'word/_rels/document.xml.rels') : undefined
  if (relsXml !== undefined) {
    const links = [...relsXml.matchAll(/<Relationship\b[^>]*>/gu)]
      .map(tag => tag[0])
      .filter(tag => xmlAttribute(tag, 'TargetMode') === 'External')
      .map(tag => xmlAttribute(tag, 'Target'))
      .filter((target): target is string => target !== undefined && target !== '')
    if (links.length > 0) sections.push('', `Links: ${links.join(', ')}`)
  }
  const media = entries.filter(entry => entry.startsWith('word/media/') && !entry.endsWith('/'))
  if (media.length > 0) sections.push('', `Media files: ${String(media.length)} (${media.map(entry => entry.slice('word/media/'.length)).slice(0, 12).join(', ')})`)
  return {
    text: sections.join('\n').trim(),
    structure: `${String(body.paragraphs)} paragraphs${body.tables > 0 ? `, ${String(body.tables)} tables` : ''}${media.length > 0 ? `, ${String(media.length)} media files` : ''}${extras.length > 0 ? `, ${String(extras.length)} extra parts` : ''}`,
  }
}

function normalizePartPath(base: string, target: string): string {
  const cleaned = target.replace(/^\/+/u, '')
  if (cleaned.startsWith('xl/') || cleaned.startsWith('ppt/')) return cleaned
  const parts = `${base}/${cleaned}`.split('/')
  const resolved: string[] = []
  for (const part of parts) {
    if (part === '' || part === '.') continue
    if (part === '..') resolved.pop()
    else resolved.push(part)
  }
  return resolved.join('/')
}

function relationshipMap(xml: string | undefined, base: string): Map<string, string> {
  const map = new Map<string, string>()
  if (xml === undefined) return map
  for (const match of xml.matchAll(/<Relationship\b[^>]*>/gu)) {
    const tag = match[0]
    const id = xmlAttribute(tag, 'Id')
    const target = xmlAttribute(tag, 'Target')
    if (id !== undefined && target !== undefined) map.set(id, normalizePartPath(base, target))
  }
  return map
}

async function extractXlsx(path: string): Promise<StructuredDocument | undefined> {
  const entries = await unzipList(path)
  if (entries === undefined || !entries.includes('xl/workbook.xml')) return undefined
  const files = new Set(entries)
  const workbook = await unzipPart(path, 'xl/workbook.xml')
  if (workbook === undefined) return undefined
  const rels = relationshipMap(files.has('xl/_rels/workbook.xml.rels') ? await unzipPart(path, 'xl/_rels/workbook.xml.rels') : undefined, 'xl')
  const sharedXml = files.has('xl/sharedStrings.xml') ? await unzipPart(path, 'xl/sharedStrings.xml') : undefined
  const sharedStrings = sharedXml === undefined
    ? []
    : [...sharedXml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/gu)].map(match => allTagText(match[1] ?? '', 't').join(''))
  const sheets = [...workbook.matchAll(/<sheet\b[^>]*>/gu)].map(match => ({
    name: xmlAttribute(match[0], 'name') ?? 'Sheet',
    relId: xmlAttribute(match[0], 'r:id'),
  }))
  const sections: string[] = []
  for (const sheet of sheets) {
    const target = sheet.relId === undefined ? undefined : rels.get(sheet.relId)
    if (target === undefined) continue
    const xml = await unzipPart(path, target)
    if (xml === undefined) continue
    const rows: string[] = []
    for (const row of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/gu)) {
      const cells: string[] = []
      for (const cell of (row[1] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/gu)) {
        const attrs = cell[1] ?? ''
        const inner = cell[2] ?? ''
        const ref = xmlAttribute(attrs, 'r') ?? ''
        const type = xmlAttribute(attrs, 't') ?? ''
        const formula = tagContent(inner, 'f') ?? ''
        const raw = decodeXmlEntities(tagContent(inner, 'v') ?? '')
        const inline = type === 'inlineStr' ? allTagText(inner, 't').join('') : ''
        let value = raw
        if (type === 's') value = sharedStrings[Number(raw)] ?? raw
        else if (type === 'inlineStr') value = inline
        else if (type === 'b') value = raw === '1' ? 'TRUE' : 'FALSE'
        if (formula !== '') value = `=${formula}${value === '' ? '' : ` -> ${value}`}`
        if (value === '') continue
        cells.push(ref === '' ? value : `${ref}=${value}`)
      }
      if (cells.length > 0) rows.push(cells.join('\t'))
    }
    sections.push(`Sheet "${sheet.name}":`, rows.length > 0 ? rows.join('\n') : '(empty)')
  }
  if (sections.length === 0) return undefined
  return {
    text: sections.join('\n\n'),
    structure: `${String(sheets.length)} sheets`,
  }
}

function pptxParagraphText(xml: string): string {
  const paragraphs: string[] = []
  for (const paragraph of xml.matchAll(/<a:p\b[^>]*>([\s\S]*?)<\/a:p>/gu)) {
    const text = allTagText(paragraph[1] ?? '', 'a:t').join(' ').trim()
    if (text !== '') paragraphs.push(text)
  }
  return paragraphs.join('\n')
}

async function extractPptx(path: string): Promise<StructuredDocument | undefined> {
  const entries = await unzipList(path)
  if (entries === undefined || !entries.includes('ppt/presentation.xml')) return undefined
  const files = new Set(entries)
  const presentation = await unzipPart(path, 'ppt/presentation.xml')
  if (presentation === undefined) return undefined
  const rels = relationshipMap(files.has('ppt/_rels/presentation.xml.rels') ? await unzipPart(path, 'ppt/_rels/presentation.xml.rels') : undefined, 'ppt')
  const slideIds = [...presentation.matchAll(/<p:sldId\b[^>]*>/gu)]
    .map(match => xmlAttribute(match[0], 'r:id'))
    .filter((id): id is string => id !== undefined)
  const sections: string[] = []
  for (const [index, relId] of slideIds.entries()) {
    const target = rels.get(relId)
    if (target === undefined) continue
    const xml = await unzipPart(path, target)
    if (xml === undefined) continue
    const slideText = pptxParagraphText(xml)
    let notesText = ''
    const relsPath = target.replace(/([^/]+)$/u, '_rels/$1.rels')
    if (files.has(relsPath)) {
      const slideRelsXml = await unzipPart(path, relsPath)
      const slideRels = relationshipMap(slideRelsXml, target.replace(/\/[^/]+$/u, ''))
      for (const noteTarget of slideRels.values()) {
        if (!noteTarget.includes('notesSlide')) continue
        const notesXml = await unzipPart(path, noteTarget)
        if (notesXml !== undefined) notesText = pptxParagraphText(notesXml)
        break
      }
    }
    sections.push(`Slide ${String(index + 1)}:`, slideText === '' ? '(no text)' : slideText)
    if (notesText !== '') sections.push(`Notes: ${notesText}`)
  }
  if (sections.length === 0) return undefined
  return {
    text: sections.join('\n\n'),
    structure: `${String(slideIds.length)} slides`,
  }
}

function stripHtmlForEmail(html: string): string {
  return decodeXmlEntities(html
    .replace(/<script\b[\s\S]*?<\/script>/giu, '')
    .replace(/<style\b[\s\S]*?<\/style>/giu, '')
    .replace(/<br\s*\/?>/giu, '\n')
    .replace(/<\/(?:p|div|li|tr|h[1-6]|blockquote)>/giu, '\n')
    .replace(/<[^>]+>/gu, ''))
    .replace(/[ \t]+\n/gu, '\n')
    .replace(/\n{3,}/gu, '\n\n')
    .trim()
}

function splitHeaderBody(raw: string): { headerText: string; body: string } {
  const normalized = raw.replace(/\r\n?/gu, '\n')
  const separator = normalized.indexOf('\n\n')
  if (separator < 0) return { headerText: normalized, body: '' }
  return { headerText: normalized.slice(0, separator), body: normalized.slice(separator + 2) }
}

function parseMailHeaders(headerText: string): Map<string, string> {
  const headers = new Map<string, string>()
  let current = ''
  for (const line of headerText.split('\n')) {
    if (/^[ \t]/u.test(line) && current !== '') {
      headers.set(current, `${headers.get(current) ?? ''} ${line.trim()}`)
      continue
    }
    const colon = line.indexOf(':')
    if (colon <= 0) continue
    current = line.slice(0, colon).trim().toLowerCase()
    const value = line.slice(colon + 1).trim()
    const existing = headers.get(current)
    headers.set(current, existing === undefined ? value : `${existing}, ${value}`)
  }
  return headers
}

function decodeBytes(bytes: Buffer, charset: string): string {
  try {
    return new TextDecoder(charset || 'utf-8').decode(bytes)
  } catch (_unknownCharset) {
    return new TextDecoder('utf-8').decode(bytes)
  }
}

function decodeTransfer(body: string, encoding: string, charset: string): string {
  const normalized = encoding.toLowerCase().trim()
  if (normalized === 'base64') {
    const bytes = Buffer.from(body.replace(/\s+/gu, ''), 'base64')
    return decodeBytes(bytes, charset)
  }
  if (normalized === 'quoted-printable') {
    const unfolded = body.replace(/=\n/gu, '')
    const bytes: number[] = []
    for (let index = 0; index < unfolded.length; index += 1) {
      const char = unfolded[index] ?? ''
      if (char === '=' && /^[0-9a-f]{2}$/iu.test(unfolded.slice(index + 1, index + 3))) {
        bytes.push(Number.parseInt(unfolded.slice(index + 1, index + 3), 16))
        index += 2
      } else {
        bytes.push(char.charCodeAt(0))
      }
    }
    return decodeBytes(Buffer.from(bytes), charset)
  }
  return decodeBytes(Buffer.from(body, 'utf8'), charset)
}

function contentTypeValue(headers: Map<string, string>): string {
  return headers.get('content-type') ?? 'text/plain; charset=utf-8'
}

function boundaryOf(contentType: string): string | undefined {
  return /boundary\s*=\s*/iu.test(contentType)
    ? /boundary\s*=\s*"?([^";\s]+)"?/iu.exec(contentType)?.[1]
    : undefined
}

function charsetOf(contentType: string): string {
  return /charset\s*=\s*"?([^";\s]+)"?/iu.exec(contentType)?.[1] ?? 'utf-8'
}

interface EmailContent {
  readonly headers: Map<string, string>
  readonly text: string[]
  readonly attachments: string[]
}

function collectEmailPart(raw: string, result: EmailContent, depth = 0): void {
  const { headerText, body } = splitHeaderBody(raw)
  const headers = parseMailHeaders(headerText)
  const contentType = contentTypeValue(headers)
  const mime = contentType.split(';')[0]?.trim().toLowerCase() ?? 'text/plain'
  if (depth < 6 && mime.startsWith('multipart/')) {
    const boundary = boundaryOf(contentType)
    if (boundary !== undefined) {
      const delimiter = `--${boundary}`
      for (const chunk of body.split(delimiter).slice(1)) {
        const part = chunk.replace(/^\n/u, '').replace(/\n--$/u, '')
        if (part.startsWith('--')) break
        if (part.trim() !== '') collectEmailPart(part, result, depth + 1)
      }
      return
    }
  }
  const transfer = headers.get('content-transfer-encoding') ?? ''
  const decoded = decodeTransfer(body, transfer, charsetOf(contentType))
  if (mime === 'text/plain') {
    const text = decoded.trim()
    if (text !== '') result.text.push(text)
    return
  }
  if (mime === 'text/html') {
    const text = stripHtmlForEmail(decoded)
    if (text !== '') result.text.push(text)
    return
  }
  const disposition = headers.get('content-disposition') ?? ''
  const filename = /filename\s*=\s*"?([^";\r\n]+)"?/iu.exec(disposition)?.[1]
    ?? /name\s*=\s*"?([^";\r\n]+)"?/iu.exec(contentType)?.[1]
    ?? 'attachment'
  const bytes = Buffer.byteLength(decoded, 'utf8')
  result.attachments.push(`${filename} (${mime}, ${String(bytes)} bytes)`)
}

function parseEmailMessage(raw: string): EmailContent {
  const { headerText } = splitHeaderBody(raw)
  const headers = parseMailHeaders(headerText)
  const result: EmailContent = { headers, text: [], attachments: [] }
  collectEmailPart(raw, result)
  return result
}

function formatEmailMessage(content: EmailContent): string {
  const lines: string[] = []
  for (const [key, label] of [
    ['from', 'From'], ['to', 'To'], ['cc', 'Cc'], ['bcc', 'Bcc'], ['subject', 'Subject'],
    ['date', 'Date'], ['reply-to', 'Reply-To'], ['message-id', 'Message-ID'],
    ['in-reply-to', 'In-Reply-To'], ['references', 'References'], ['list-id', 'List-Id'],
  ] as const) {
    const value = content.headers.get(key)
    if (value !== undefined && value !== '') lines.push(`${label}: ${value}`)
  }
  if (lines.length > 0) lines.push('')
  if (content.text.length > 0) lines.push(content.text.join('\n\n'))
  if (content.attachments.length > 0) lines.push('', `Attachments: ${content.attachments.join('; ')}`)
  return lines.join('\n').trim()
}

async function extractEmail(path: string, format: string): Promise<StructuredDocument | undefined> {
  const raw = await readFile(path, 'utf8')
  if (format === 'eml') {
    const content = parseEmailMessage(raw)
    const text = formatEmailMessage(content)
    return text === '' ? undefined : { text, structure: '1 message' }
  }
  const messages = raw.split(/(?=^From )/mu).map(part => part.trim()).filter(part => part !== '')
  if (messages.length === 0) return undefined
  const limited = messages.slice(0, 50)
  const sections = limited.map((message, index) => `--- Message ${String(index + 1)} ---\n${formatEmailMessage(parseEmailMessage(message))}`)
  if (messages.length > limited.length) sections.push(`... ${String(messages.length - limited.length)} more messages omitted`)
  return { text: sections.join('\n\n'), structure: `${String(messages.length)} messages` }
}

/**
 * Extract rich read-only context from OOXML Office files and email files.
 * @param path - absolute local file path.
 * @param format - lower-case extension without the dot.
 * @returns extracted text and structure, or undefined when unsupported/unavailable.
 */
export async function extractStructuredDocument(path: string, format: string): Promise<StructuredDocument | undefined> {
  if (format === 'docx') return await extractDocx(path)
  if (format === 'xlsx') return await extractXlsx(path)
  if (format === 'pptx') return await extractPptx(path)
  if (format === 'eml' || format === 'mbox') return await extractEmail(path, format)
  return undefined
}

/**
 * Whether {@link extractStructuredDocument} handles the format.
 * @param format - lower-case extension without the dot.
 * @returns true for docx, xlsx, pptx, eml, and mbox.
 */
export function isStructuredDocumentFormat(format: string): boolean {
  return format === 'docx' || format === 'xlsx' || format === 'pptx' || format === 'eml' || format === 'mbox'
}
