#!/usr/bin/env node
/**
 * Zero-dependency preview builder for the Mice docs site.
 *
 * The docs browser follows the open-source DevDocs structure
 * (https://github.com/freeCodeCamp/devdocs): a manifest, per-doc entry index,
 * per-doc content DB, instant sidebar search, and keyboard navigation. The
 * Layout and components follow a docs-browser structure with the Mice palette.
 *
 * Usage:
 *   node mice-docs/preview.mjs --out mice-docs/.preview
 *   node mice-docs/preview.mjs --serve --port 4173
 */
import { createServer } from 'node:http'
import { cp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname, extname, join, normalize, resolve, sep } from 'node:path'

const root = import.meta.dirname
const args = process.argv.slice(2)
function argValue(name, fallback) {
  const index = args.indexOf(name)
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback
}
const outArg = argValue('--out', undefined)
const outDir = outArg ? resolve(process.cwd(), outArg) : resolve(root, '.preview')
const serve = args.includes('--serve') || !args.includes('--out')
const port = Number(argValue('--port', '4173'))

const docs = JSON.parse(await readFile(join(root, 'site.json'), 'utf8'))

function flattenNavigation(navigation) {
  const groups = []
  const pages = new Map()
  for (const entry of navigation.pages ?? []) {
    if (typeof entry === 'string') {
      groups.push({ name: 'documentation', pages: [entry] })
      continue
    }
    const group = { name: entry.group ?? 'docs', pages: Array.isArray(entry.pages) ? entry.pages : [] }
    groups.push(group)
  }
  for (const group of groups) {
    for (const page of group.pages) {
      pages.set(page, { group: group.name, path: page, file: join(root, `${page}.mdx`) })
    }
  }
  return { groups, pages }
}

const nav = flattenNavigation(docs.navigation ?? {})

function escapeHtml(value) {
  return String(value)
    .replace(/&/gu, '&amp;')
    .replace(/</gu, '&lt;')
    .replace(/>/gu, '&gt;')
    .replace(/"/gu, '&quot;')
}

function slugify(value) {
  return value
    .toLowerCase()
    .replace(/[`*_~]/gu, '')
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
}

function markdownToPlain(markdown) {
  return markdown
    .replace(/```[a-zA-Z0-9_-]*\n?/gu, ' ')
    .replace(/`([^`]+)`/gu, '$1')
    .replace(/<[^>]+>/gu, ' ')
    .replace(/!\[([^\]]*)\]\([^)]+\)/gu, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/gu, '$1')
    .replace(/^#{1,6}\s+/gmu, ' ')
    .replace(/\*\*([^*]+)\*\*/gu, '$1')
    .replace(/\*([^*]+)\*/gu, '$1')
    .replace(/~~([^~]+)~~/gu, '$1')
    .replace(/\s+/gu, ' ')
    .trim()
}

function resolveLink(href, page) {
  if (!href) return href
  if (/^(?:https?:|mailto:|#)/u.test(href)) return href
  let target = href
  if (!target.startsWith('/')) {
    const base = dirname(`/${page}`)
    target = normalize(`${base}/${target}`).replaceAll(sep, '/')
  }
  const [withoutHash, hash] = target.split('#')
  const clean = withoutHash.replace(/\.mdx$/u, '').replace(/\/index$/u, '/') || '/'
  return `${clean}${hash ? `#${hash}` : ''}`
}

function inlineMarkdown(text, page) {
  const codeSpans = []
  let value = escapeHtml(text)
  value = value.replace(/`([^`]+)`/gu, (_match, code) => {
    const token = `\u0000CODE${codeSpans.length}\u0000`
    codeSpans.push(`<code>${code}</code>`)
    return token
  })
  value = value.replace(/!\[([^\]]*)\]\(([^)]+)\)/gu, (_match, alt, href) => {
    const src = resolveLink(href.replace(/&amp;/gu, '&'), page)
    return `<img class="inline-img" src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" loading="lazy">`
  })
  value = value.replace(/\[([^\]]+)\]\(([^)]+)\)/gu, (_match, label, href) => {
    const url = resolveLink(href.replace(/&amp;/gu, '&'), page)
    return `<a href="${escapeHtml(url)}">${label}</a>`
  })
  value = value.replace(/\*\*([^*]+)\*\*/gu, '<strong>$1</strong>')
  value = value.replace(/__([^_]+)__/gu, '<strong>$1</strong>')
  value = value.replace(/(?<!\w)\*([^*]+)\*(?!\w)/gu, '<em>$1</em>')
  value = value.replace(/~~([^~]+)~~/gu, '<s>$1</s>')
  value = value.replace(/\u0000CODE(\d+)\u0000/gu, (_match, index) => codeSpans[Number(index)] ?? '')
  return value
}


const SHELL_COMMANDS = new Set([
  'npm', 'npx', 'pnpm', 'node', 'mice', 'git', 'gh', 'python', 'python3', 'pip', 'pytest',
  'ollama', 'cd', 'export', 'echo', 'mkdir', 'cp', 'mv', 'rm', 'cat', 'ls', 'sh', 'bash',
  'curl', 'npx', 'corepack', 'code', 'open', 'source', 'printf', 'which',
])

const GENERIC_KEYWORDS = {
  ts: ['const', 'let', 'var', 'function', 'async', 'await', 'return', 'import', 'from', 'export', 'if', 'else', 'for', 'of', 'in', 'new', 'type', 'interface', 'class', 'extends', 'implements', 'true', 'false', 'null', 'undefined', 'throw', 'try', 'catch', 'finally', 'switch', 'case', 'default', 'as', 'satisfies', 'readonly', 'enum', 'namespace', 'declare', 'void', 'unknown', 'never', 'any', 'number', 'string', 'boolean', 'Promise', 'Record', 'Partial', 'Readonly'],
  javascript: ['const', 'let', 'var', 'function', 'async', 'await', 'return', 'import', 'from', 'export', 'if', 'else', 'for', 'of', 'in', 'new', 'class', 'extends', 'true', 'false', 'null', 'undefined', 'throw', 'try', 'catch', 'finally', 'switch', 'case', 'default', 'as', 'void'],
  python: ['def', 'async', 'await', 'return', 'import', 'from', 'as', 'if', 'elif', 'else', 'for', 'in', 'while', 'with', 'class', 'True', 'False', 'None', 'try', 'except', 'finally', 'raise', 'yield', 'lambda', 'pass', 'break', 'continue'],
}

function span(cls, text) {
  return `<span class="${cls}">${escapeHtml(text)}</span>`
}

function highlightJson(code) {
  const re = /("(?:\\.|[^"\\])*")(\s*:)?|(-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b)|\b(true|false|null)\b|([{}\[\],:])/gu
  let out = ''
  let last = 0
  for (const match of code.matchAll(re)) {
    out += escapeHtml(code.slice(last, match.index))
    if (match[1] !== undefined) {
      out += match[2] !== undefined
        ? span('tok-key', match[1]) + escapeHtml(match[2])
        : span('tok-string', match[1])
    } else if (match[3] !== undefined) out += span('tok-number', match[3])
    else if (match[4] !== undefined) out += span('tok-constant', match[4])
    else if (match[5] !== undefined) out += span('tok-punctuation', match[5])
    last = match.index + match[0].length
  }
  return out + escapeHtml(code.slice(last))
}

function highlightInlineTokens(text) {
  const re = /("(?:\\.|[^"\\])*")(\s*:)?|('(?:\\.|[^'\\])*')|(\b(?:true|false|null)\b)|(\b\d+(?:\.\d+)?\b)/gu
  let out = ''
  let last = 0
  for (const match of text.matchAll(re)) {
    out += escapeHtml(text.slice(last, match.index))
    if (match[1] !== undefined) {
      out += match[2] !== undefined
        ? span('tok-key', match[1]) + escapeHtml(match[2])
        : span('tok-string', match[1])
    } else if (match[3] !== undefined) out += span('tok-string', match[3])
    else if (match[4] !== undefined) out += span('tok-constant', match[4])
    else if (match[5] !== undefined) out += span('tok-number', match[5])
    last = match.index + match[0].length
  }
  return out + escapeHtml(text.slice(last))
}

function highlightShellLine(line) {
  if (/^\s*#/u.test(line)) return span('tok-comment', line)
  const re = /(#.*$)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(\$\{?[A-Za-z_][A-Za-z0-9_]*\}?)|(https?:\/\/[^\s]+)|(--?[A-Za-z][A-Za-z0-9-]*)|(&&|\|\||[|;<>])|(\b[A-Za-z_][A-Za-z0-9_.-]*\b)|(\b\d+(?:\.\d+)?\b)/gu
  let out = ''
  let last = 0
  for (const match of line.matchAll(re)) {
    out += escapeHtml(line.slice(last, match.index))
    if (match[1] !== undefined) out += span('tok-comment', match[1])
    else if (match[2] !== undefined) out += span('tok-string', match[2])
    else if (match[3] !== undefined) out += span('tok-variable', match[3])
    else if (match[4] !== undefined) out += span('tok-url', match[4])
    else if (match[5] !== undefined) out += span('tok-flag', match[5])
    else if (match[6] !== undefined) out += span('tok-operator', match[6])
    else if (match[7] !== undefined) out += SHELL_COMMANDS.has(match[7]) ? span('tok-command', match[7]) : escapeHtml(match[7])
    else if (match[8] !== undefined) out += span('tok-number', match[8])
    last = match.index + match[0].length
  }
  return out + escapeHtml(line.slice(last))
}

function highlightTranscriptLine(line) {
  const prompt = /^(\s*)(mice ›|›)\s?(.*)$/u.exec(line)
  if (prompt !== null) return `${prompt[1]}${span('tok-prompt', prompt[2])} ${highlightInlineTokens(prompt[3] ?? '')}`
  const dollar = /^(\s*)\$ (.*)$/u.exec(line)
  if (dollar !== null) return `${dollar[1]}${span('tok-prompt', '$')} ${highlightShellLine(dollar[2] ?? '')}`
  const tool = /^(\s*)([⚙✓✗▸✻✳●○↺!])\s+mice\s+·\s?(.*)$/u.exec(line)
  if (tool !== null) {
    const markerClass = tool[2] === '✓' ? 'tok-ok'
      : tool[2] === '✗' ? 'tok-error'
        : tool[2] === '⚙' ? 'tok-tool'
          : tool[2] === '▸' ? 'tok-arrow'
            : tool[2] === '!' ? 'tok-error' : 'tok-spinner'
    return `${tool[1]}${span(markerClass, tool[2])} ${span('tok-brand', 'mice')} ${span('tok-dim', '·')} ${highlightInlineTokens(tool[3] ?? '')}`
  }
  return highlightInlineTokens(line)
}

function highlightGeneric(code, language) {
  const keywords = GENERIC_KEYWORDS[language]
  if (keywords === undefined) return escapeHtml(code)
  const comment = language === 'python' ? '#[^\\n]*' : '\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/'
  const re = new RegExp(`(${comment})|("(?:\\\\.|[^"\\\\])*"|'(?:\\\\.|[^'\\\\])*'|\`(?:\\\\.|[^\`\\\\])*\`)|\\b(${keywords.join('|')})\\b|\\b(\\d+(?:\\.\\d+)?)\\b|([A-Za-z_$][\\w$]*)(?=\\s*\\()`, 'gu')
  let out = ''
  let last = 0
  for (const match of code.matchAll(re)) {
    out += escapeHtml(code.slice(last, match.index))
    if (match[1] !== undefined) out += span('tok-comment', match[1])
    else if (match[2] !== undefined) out += span('tok-string', match[2])
    else if (match[3] !== undefined) out += span('tok-keyword', match[3])
    else if (match[4] !== undefined) out += span('tok-number', match[4])
    else if (match[5] !== undefined) out += span('tok-function', match[5])
    last = match.index + match[0].length
  }
  return out + escapeHtml(code.slice(last))
}

function highlightYamlLine(line) {
  if (/^\s*#/u.test(line)) return span('tok-comment', line)
  const listItem = /^(\s*)(- )(.*)$/u.exec(line)
  if (listItem !== null) {
    const rest = listItem[3] ?? ''
    const colon = /^([\w.-]+)(:)(.*)$/u.exec(rest)
    if (colon !== null) {
      const value = colon[3] ?? ''
      return `${listItem[1]}${span('tok-punctuation', '- ')}${span('tok-key', colon[1])}${span('tok-punctuation', colon[2])}${highlightYamlValue(value)}`
    }
    return `${listItem[1]}${span('tok-punctuation', '- ')}${highlightYamlValue(rest)}`
  }
  const pair = /^(\s*)([\w.-]+)(:)(.*)$/u.exec(line)
  if (pair !== null) {
    return `${pair[1]}${span('tok-key', pair[2])}${span('tok-punctuation', pair[3])}${highlightYamlValue(pair[4] ?? '')}`
  }
  return highlightYamlValue(line)
}

function highlightYamlValue(value) {
  let out = ''
  let last = 0
  const re = /(#.*$)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(\b(?:true|false|null|yes|no)\b)|(\b\d+(?:\.\d+)?\b)|(\$\{?[A-Za-z_][A-Za-z0-9_]*\}?)/gu
  for (const match of value.matchAll(re)) {
    out += escapeHtml(value.slice(last, match.index))
    if (match[1] !== undefined) out += span('tok-comment', match[1])
    else if (match[2] !== undefined) out += span('tok-string', match[2])
    else if (match[3] !== undefined) out += span('tok-constant', match[3])
    else if (match[4] !== undefined) out += span('tok-number', match[4])
    else if (match[5] !== undefined) out += span('tok-variable', match[5])
    last = match.index + match[0].length
  }
  return out + escapeHtml(value.slice(last))
}

function highlightCode(code, language) {
  const lang = (language ?? 'text').toLowerCase()
  if (/^(?:json|jsonc)$/u.test(lang)) return highlightJson(code)
  if (/^(?:python|py)$/u.test(lang)) return highlightGeneric(code, 'python')
  if (/^(?:ts|typescript)$/u.test(lang)) return highlightGeneric(code, 'ts')
  if (/^(?:js|javascript)$/u.test(lang)) return highlightGeneric(code, 'javascript')
  if (/^(?:ya?ml)$/u.test(lang)) {
    return code.split('\n').map(highlightYamlLine).join('\n')
  }
  if (lang === 'console') {
    return code.split('\n').map(highlightTranscriptLine).join('\n')
  }
  if (/^(?:sh|bash|zsh|shell)$/u.test(lang)) {
    return code.split('\n').map(highlightShellLine).join('\n')
  }
  return code.split('\n').map(highlightTranscriptLine).join('\n')
}
function parseAttributes(source) {
  const attributes = {}
  for (const match of source.matchAll(/([a-zA-Z][\w-]*)=("[^"]*"|'[^']*'|\{[^}]*\})/gu)) {
    const key = match[1]
    let value = match[2] ?? ''
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1)
    else if (value.startsWith('{') && value.endsWith('}')) value = value.slice(1, -1)
    attributes[key] = value
  }
  return attributes
}

function renderCard(attributes, body, page) {
  const title = attributes.title ?? ''
  const href = resolveLink(attributes.href ?? '#', page)
  const description = body.trim().replace(/^<p>|<\/p>$/gu, '')
  return `<a class="doc-card" href="${escapeHtml(href)}"><span class="doc-card-title">${inlineMarkdown(title, page)}<span class="doc-card-arrow">→</span></span><span class="doc-card-desc">${description}</span></a>`
}

function renderDocLink(attributes, body, page) {
  const title = attributes.title ?? ''
  const href = resolveLink(attributes.href ?? '#', page)
  const description = inlineMarkdown(body.trim().replace(/\s+/gu, ' '), page)
  return `<a class="doc-link" href="${escapeHtml(href)}"><span class="doc-link-main"><span class="doc-link-title">${inlineMarkdown(title, page)}</span><span class="doc-link-desc">${description}</span></span><span class="doc-link-arrow">→</span></a>`
}

const COPY_ICON = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>'
const CHECK_ICON = '<svg class="check-icon" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>'

function renderCodeBlock(rawCode, language, title = '') {
  const lang = language || 'text'
  const caption = title === '' ? '' : `<figcaption class="code-caption">${escapeHtml(title)}</figcaption>`
  return `<figure class="code-block">${caption}<div class="code-frame"><button class="code-copy" type="button" data-code="${encodeURIComponent(rawCode)}" aria-label="Copy code" title="Copy code">${COPY_ICON}</button><pre><code data-language="${escapeHtml(lang)}">${highlightCode(rawCode, lang)}</code></pre></div></figure>`
}

function collectComponent(lines, start, tagName) {
  let depth = 0
  const collected = []
  const openPattern = new RegExp(`<${tagName}\\b`, 'u')
  const closePattern = new RegExp(`</${tagName}>`, 'u')
  for (let index = start; index < lines.length; index += 1) {
    const line = lines[index]
    if (openPattern.test(line) && /\/>\s*$/u.test(line) === false) depth += line.match(new RegExp(`<${tagName}\\b`, 'gu'))?.length ?? 0
    if (closePattern.test(line)) depth -= line.match(new RegExp(`</${tagName}>`, 'gu'))?.length ?? 0
    collected.push({ line, index })
    if (depth <= 0) return { lines: collected.map(item => item.line), end: index }
  }
  return { lines: collected.map(item => item.line), end: lines.length - 1 }
}

function renderBlocks(source, page, context = {}) {
  const lines = source.replace(/\r\n?/gu, '\n').split('\n')
  const html = []
  let index = 0
  while (index < lines.length) {
    const line = lines[index]
    if (line.trim() === '') {
      index += 1
      continue
    }
    const fence = /^```\s*([\w-]*)(?:\s+title=(?:"([^"]*)"|'([^']*)'|([^\s]+)))?\s*$/u.exec(line.trim())
    if (fence !== null) {
      const language = fence[1] ?? 'text'
      const title = fence[2] ?? fence[3] ?? fence[4] ?? ''
      const code = []
      index += 1
      while (index < lines.length && !/^```\s*$/u.test(lines[index].trim())) {
        code.push(lines[index])
        index += 1
      }
      index += 1
      const rawCode = code.join('\n')
      html.push(renderCodeBlock(rawCode, language, title))
      continue
    }
    if (/^<HomeSection\b/u.test(line)) {
      const attributes = parseAttributes(line)
      const title = attributes.title ?? ''
      const lead = attributes.lead === undefined ? '' : `<p class="home-section-lead">${inlineMarkdown(attributes.lead, page)}</p>`
      html.push(`<div class="home-section"><p class="eyebrow">${escapeHtml(attributes.eyebrow ?? '')}</p><h2 id="${slugify(title)}">${inlineMarkdown(title, page)}</h2>${lead}</div>`)
      index += 1
      continue
    }
    if (/^<LinkGroup\b/u.test(line)) {
      const attributes = parseAttributes(line)
      const cols = attributes.cols ?? '2'
      const collected = collectComponent(lines, index, 'LinkGroup')
      const inner = collected.lines.join('\n')
      const links = []
      const linkRegex = /<Link\b([^>]*)>([\s\S]*?)<\/Link>/gu
      for (const match of inner.matchAll(linkRegex)) {
        const linkAttrs = parseAttributes(match[1])
        links.push(renderDocLink(linkAttrs, match[2], page))
      }
      html.push(`<div class="link-grid cols-${escapeHtml(cols)}">${links.join('')}</div>`)
      index = collected.end + 1
      continue
    }
    if (/^<Link\b/u.test(line)) {
      const collected = collectComponent(lines, index, 'Link')
      const openMatch = /^<Link\b([^>]*)>/u.exec(collected.lines[0])
      const linkAttrs = parseAttributes(openMatch?.[1] ?? '')
      const body = collected.lines.join('\n').replace(/^<Link\b[^>]*>/u, '').replace(/<\/Link>\s*$/u, '')
      html.push(renderDocLink(linkAttrs, body, page))
      index = collected.end + 1
      continue
    }
    if (/^<CardGroup\b/u.test(line)) {
      const attributes = parseAttributes(line)
      const cols = attributes.cols ?? '2'
      const collected = collectComponent(lines, index, 'CardGroup')
      const inner = collected.lines.join('\n')
      const cards = []
      const cardRegex = /<Card\b([^>]*)>([\s\S]*?)<\/Card>/gu
      for (const match of inner.matchAll(cardRegex)) {
        const cardAttrs = parseAttributes(match[1])
        cards.push(renderCard(cardAttrs, inlineMarkdown(match[2].trim(), page), page))
      }
      html.push(`<div class="card-grid cols-${escapeHtml(cols)}">${cards.join('')}</div>`)
      index = collected.end + 1
      continue
    }
    if (/^<Card\b/u.test(line)) {
      const collected = collectComponent(lines, index, 'Card')
      const openMatch = /^<Card\b([^>]*)>/u.exec(collected.lines[0])
      const attrs = parseAttributes(openMatch?.[1] ?? '')
      const body = collected.lines.join('\n').replace(/^<Card\b[^>]*>/u, '').replace(/<\/Card>\s*$/u, '')
      html.push(renderCard(attrs, inlineMarkdown(body.trim(), page), page))
      index = collected.end + 1
      continue
    }
    const callout = /^<(Note|Tip|Warning|Check|Info)\b[^>]*>/u.exec(line)
    if (callout !== null) {
      const tag = callout[1]
      const collected = collectComponent(lines, index, tag)
      const inner = collected.lines.join('\n').replace(new RegExp(`^<${tag}\\b[^>]*>`, 'u'), '').replace(new RegExp(`</${tag}>\\s*$`, 'u'), '')
      let kind = 'note'
      if (tag === 'Tip') kind = 'tip'
      else if (tag === 'Warning' || tag === 'Check') kind = 'warning'
      let label = 'note'
      if (tag === 'Check') label = 'check'
      else if (tag === 'Warning') label = 'warning'
      else if (tag === 'Tip') label = 'tip'
      html.push(`<div class="callout ${kind}"><span class="callout-label">${label}</span>${renderBlocks(inner.trim(), page, context)}</div>`)
      index = collected.end + 1
      continue
    }
    if (/^<AccordionGroup\b/u.test(line) || /^<\/AccordionGroup>/u.test(line)) {
      index += 1
      continue
    }
    if (/^<Accordion\b/u.test(line)) {
      const collected = collectComponent(lines, index, 'Accordion')
      const open = /^<Accordion\b([^>]*)>/u.exec(collected.lines[0])
      const attrs = parseAttributes(open?.[1] ?? '')
      const inner = collected.lines.join('\n').replace(/^<Accordion\b[^>]*>/u, '').replace(/<\/Accordion>\s*$/u, '')
      html.push(`<details class="accordion"><summary>${inlineMarkdown(attrs.title ?? 'Details', page)}</summary><div class="accordion-body">${renderBlocks(inner.trim(), page, context)}</div></details>`)
      index = collected.end + 1
      continue
    }
    const heading = /^(#{1,6})\s+(.*)$/u.exec(line)
    if (heading !== null) {
      const level = Math.min(6, (heading[1] ?? '#').length + (context.inCard ? 0 : 0))
      const text = heading[2] ?? ''
      const id = slugify(text)
      if (level >= 2 && level <= 3 && context.collectToc !== false) {
        context.toc?.push({ level, id, text: text.replace(/`/gu, '') })
      }
      const displayLevel = level === 1 ? 2 : level
      html.push(`<h${displayLevel} id="${id}">${inlineMarkdown(text, page)}<a class="anchor-link" href="#${id}">#</a></h${displayLevel}>`)
      index += 1
      continue
    }
    if (/^\s*(?:---+|\*\*\*+|___+)\s*$/u.test(line)) {
      html.push('<hr>')
      index += 1
      continue
    }
    if (line.trim().startsWith('|')) {
      const rows = []
      while (index < lines.length && lines[index].trim().startsWith('|')) {
        rows.push(lines[index].trim())
        index += 1
      }
      const cells = rows.map(row => row.replace(/^\|/u, '').replace(/\|$/u, '').split('|').map(cell => cell.trim()))
      const hasHeader = cells.length >= 2 && cells[1].every(cell => /^:?-{2,}:?$/u.test(cell))
      const bodyCells = hasHeader ? cells.slice(2) : cells
      const header = hasHeader ? `<thead><tr>${cells[0].map(cell => `<th>${inlineMarkdown(cell, page)}</th>`).join('')}</tr></thead>` : ''
      const tableBody = bodyCells.map(row => `<tr>${row.map(cell => `<td>${inlineMarkdown(cell, page)}</td>`).join('')}</tr>`).join('')
      html.push(`<div class="table-wrap"><table>${header}<tbody>${tableBody}</tbody></table></div>`)
      continue
    }
    const bullet = /^(\s*)[-*+]\s+(.*)$/u.exec(line)
    if (bullet !== null) {
      const ordered = false
      const items = []
      const baseIndent = (bullet[1] ?? '').length
      while (index < lines.length) {
        const match = /^(\s*)[-*+]\s+(.*)$/u.exec(lines[index])
        if (match === null) break
        const indent = (match[1] ?? '').length
        if (indent < baseIndent) break
        const nested = indent > baseIndent
        const text = match[2] ?? ''
        const task = /^\[( |x|X)\]\s+(.*)$/u.exec(text)
        let content = inlineMarkdown(text, page)
        if (task) {
          let checked = ''
          if (task[1].toLowerCase() === 'x') checked = 'checked'
          content = `<input type="checkbox" disabled ${checked}> ${inlineMarkdown(task[2] ?? '', page)}`
        }
        items.push(nested ? `<ul><li>${content}</li></ul>` : `<li>${content}</li>`)
        index += 1
      }
      html.push(`<${ordered ? 'ol' : 'ul'}>${items.join('')}</${ordered ? 'ol' : 'ul'}>`)
      continue
    }
    const orderedItem = /^\s*(\d+)[.)]\s+(.*)$/u.exec(line)
    if (orderedItem !== null) {
      const items = []
      while (index < lines.length) {
        const match = /^\s*(\d+)[.)]\s+(.*)$/u.exec(lines[index])
        if (match === null) break
        items.push(`<li>${inlineMarkdown(match[2] ?? '', page)}</li>`)
        index += 1
      }
      html.push(`<ol>${items.join('')}</ol>`)
      continue
    }
    if (line.trim().startsWith('>')) {
      const quoteLines = []
      while (index < lines.length && lines[index].trim().startsWith('>')) {
        quoteLines.push(lines[index].trim().replace(/^>\s?/u, ''))
        index += 1
      }
      html.push(`<blockquote><p>${inlineMarkdown(quoteLines.join(' '), page)}</p></blockquote>`)
      continue
    }
    const figureTag = /^<Figure\b([^>]*?)\/?>$/u.exec(line.trim())
    if (figureTag !== null) {
      const attrs = parseAttributes(figureTag[1] ?? '')
      const src = resolveLink(attrs.src ?? '', page)
      const href = attrs.href === undefined ? src : resolveLink(attrs.href, page)
      const alt = escapeHtml(attrs.alt ?? '')
      const caption = attrs.caption === undefined ? '' : `<figcaption>${inlineMarkdown(attrs.caption, page)}</figcaption>`
      html.push(`<figure class="doc-figure"><a href="${escapeHtml(href)}" target="_blank" rel="noreferrer"><img src="${escapeHtml(src)}" alt="${alt}" loading="lazy"></a>${caption}</figure>`)
      index += 1
      continue
    }
    if (/^<\/?[a-zA-Z]/u.test(line.trim())) {
      html.push(line)
      index += 1
      continue
    }
    const paragraph = [line.trim()]
    index += 1
    while (index < lines.length) {
      const next = lines[index]
      if (next.trim() === '' || /^(?:#{1,6}\s|```|<CardGroup\b|<Card\b|<LinkGroup\b|<Link\b|<HomeSection\b|<Note\b|<Tip\b|<Warning\b|<Check\b|<Accordion\b|\s*[-*+]\s|\s*\d+[.)]\s|>|\|)/u.test(next)) break
      paragraph.push(next.trim())
      index += 1
    }
    html.push(`<p>${inlineMarkdown(paragraph.join(' '), page)}</p>`)
  }
  return html.join('\n')
}

function parseFrontmatter(source) {
  const match = /^---\n([\s\S]*?)\n---\n?/u.exec(source)
  if (match === null) return { meta: {}, body: source }
  const meta = {}
  for (const line of match[1].split('\n')) {
    const keyValue = /^([\w-]+):\s*(.*)$/u.exec(line.trim())
    if (keyValue === null) continue
    let value = keyValue[2] ?? ''
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1)
    meta[keyValue[1]] = value
  }
  return { meta, body: source.slice(match[0].length) }
}

function footerHtml(activePage) {
  const groups = new Map()
  for (const group of nav.groups) {
    if (group.name.toLowerCase() === 'documentation') continue
    groups.set(group.name, group.pages)
  }
  const pick = (name) => groups.get([...groups.keys()].find(key => key.toLowerCase() === name)) ?? []
  const start = pick('start')
  const guides = pick('guides')
  const reference = pick('reference')
  const link = (path) => {
    const meta = pageMeta.get(path)
    return `<a href="/${path === 'index' ? '' : path}">${escapeHtml(meta?.label ?? path)}</a>`
  }
  const version = docs.version ?? ''
  return `<footer class="site-footer"><div class="wrap">
    <div class="footer-grid">
      <div class="footer-col footer-brand"><div class="brand"><img class="brand-mark" src="/logo/mice-logo.png" alt="Mice logo"><span class="brand-word">mice</span><span class="brand-sub">-docs</span></div><p>A local-first coding harness for local models.</p><div class="footer-status"><span class="footer-dot" aria-hidden="true"></span>${escapeHtml(version)} · MIT License</div></div>
      <div class="footer-col"><h4>start</h4>${start.map(link).join('')}</div>
      <div class="footer-col"><h4>guides</h4>${guides.slice(0, 6).map(link).join('')}</div>
      <div class="footer-col"><h4>reference</h4>${reference.slice(0, 5).map(link).join('')}</div>
      <div class="footer-col"><h4>project</h4><a href="https://github.com/Jdave211/mice" target="_blank" rel="noreferrer">GitHub</a><a href="https://www.npmjs.com/package/@mice-ai/mice" target="_blank" rel="noreferrer">npm</a><a href="https://github.com/Jdave211/mice/issues" target="_blank" rel="noreferrer">Issues</a><a href="https://github.com/Jdave211/mice/blob/main/LICENSE" target="_blank" rel="noreferrer">License — MIT</a></div>
    </div>
    <div class="footer-bottom"><span>© 2026 Mice contributors</span><span>local-first · Ollama · no telemetry</span></div>
  </div></footer>`
}

// Load all pages first so descriptions can feed navigation and links can be verified.
const pageMeta = new Map()
for (const [path, info] of nav.pages) {
  if (!existsSync(info.file)) {
    pageMeta.set(path, { ...info, title: info.path, description: '' })
    continue
  }
  const raw = await readFile(info.file, 'utf8')
  const { meta } = parseFrontmatter(raw)
  pageMeta.set(path, {
    ...info,
    title: meta.title ?? info.path,
    description: meta.description ?? '',
    label: info.path === 'index' || info.path.endsWith('/overview') ? 'Overview' : (meta.title ?? info.path.split('/').at(-1).replaceAll('-', ' ')),
  })
}

function searchBoxHtml() {
  return `<div class="side-search"><div class="side-search-box"><svg class="side-search-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M15.5 14h-.79l-.28-.27C15.41 12.59 16 11.11 16 9.5 16 5.91 13.09 3 9.5 3S3 5.91 3 9.5 5.91 16 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"/></svg><input class="side-search-input" type="search" placeholder="Search docs…" aria-label="Search documentation" autocomplete="off" autocapitalize="off" spellcheck="false"><kbd>/</kbd><button class="side-search-clear" type="button" aria-label="Clear search" hidden>×</button></div><div class="search-results" hidden></div></div>`
}

function sidebarHtml(activePath) {
  const out = [searchBoxHtml(), `<a class="sidebar-back" href="/">← docs home</a>`]
  for (const group of nav.groups) {
    if (group.name.toLowerCase() === 'documentation') continue
    out.push(`<div class="side-group"><span class="side-group-label">${escapeHtml(group.name)}</span><div class="side-links">`)
    for (const path of group.pages) {
      const meta = pageMeta.get(path)
      const label = meta?.label ?? path
      const href = `/${path}`
      out.push(`<a href="${href}"${path === activePath ? ' class="active"' : ''}>${escapeHtml(label)}</a>`)
    }
    out.push('</div></div>')
  }
  return out.join('\n')
}

await mkdir(join(outDir, 'assets'), { recursive: true })
await cp(join(root, 'assets'), join(outDir, 'assets'), { recursive: true })
await cp(join(root, 'favicon.png'), join(outDir, 'favicon.png'))
await cp(join(root, 'logo'), join(outDir, 'logo'), { recursive: true })
await cp(join(root, 'install.sh'), join(outDir, 'install.sh'))
await cp(join(root, 'install.ps1'), join(outDir, 'install.ps1'))

const diagnostics = []
const outputPaths = []
const searchEntries = []
const devdocsEntries = []
const devdocsDb = {}
const devdocsTypes = new Map()
const orderedPaths = [...nav.pages.keys()]
for (const path of orderedPaths) {
  const info = pageMeta.get(path)
  if (!existsSync(info.file)) {
    diagnostics.push(`missing page: ${info.file}`)
    continue
  }
  const raw = await readFile(info.file, 'utf8')
  const { meta, body } = parseFrontmatter(raw)
  const toc = []
  const articleBody = renderBlocks(body, path, { toc })
  const title = meta.title ?? info.label
  const description = meta.description ?? ''
  const isHome = path === 'index'
  const shareTitle = isHome ? 'Mice' : `${title} · Mice docs`
  const shareDescription = isHome
    ? 'A local-first coding agent with tools and parallel subagents for local models.'
    : description
  const shareUrl = `https://theharnesscompany.ca${isHome ? '/' : `/${path}`}`
  const shareImage = 'https://theharnesscompany.ca/logo/mice-logo.png'
  const eyebrow = isHome ? 'documentation' : info.group.toLowerCase()
  const routePath = isHome ? '/' : `/${path}`
  const plainBody = markdownToPlain(body)
  const pageTitle = info.label
  const searchText = `${pageTitle} ${description} ${plainBody}`.trim()
  searchEntries.push({ name: pageTitle === 'Overview' && info.path !== 'index' ? `${info.group} overview` : title, pageTitle, type: info.group, href: routePath, text: searchText })
  devdocsEntries.push({ name: pageTitle === 'Overview' && info.path !== 'index' ? `${info.group} overview` : title, path: path === 'index' ? '' : path, type: info.group })
  devdocsDb[path] = articleBody
  devdocsTypes.set(info.group, (devdocsTypes.get(info.group) ?? 0) + 1)
  for (const item of toc) {
    searchEntries.push({ name: item.text, pageTitle, type: info.group, href: `${routePath}#${item.id}`, text: searchText })
    devdocsEntries.push({ name: item.text, path: `${path === 'index' ? '' : path}#${item.id}`, type: info.group })
    devdocsTypes.set(info.group, (devdocsTypes.get(info.group) ?? 0) + 1)
  }
  const orderedIndex = orderedPaths.indexOf(path)
  const previous = orderedPaths[orderedIndex - 1]
  const next = orderedPaths[orderedIndex + 1]
  let prevHref = ''
  if (previous !== undefined) prevHref = previous === 'index' ? '/' : `/${previous}`
  const nextHref = next === undefined ? '' : `/${next}`
  const prevHtml = previous === undefined ? '<span></span>' : `<a class="prev" href="${prevHref}"><span>← previous</span>${escapeHtml(pageMeta.get(previous)?.label ?? previous)}</a>`
  const nextHtml = next === undefined ? '<span></span>' : `<a class="next" href="${nextHref}"><span>next →</span>${escapeHtml(pageMeta.get(next)?.label ?? next)}</a>`
  const prevNext = isHome ? '' : `<div class="page-nav">${prevHtml}${nextHtml}</div>`
  const tocLinks = toc.map((item) => {
    const linkClass = item.level === 3 ? ' class="toc-h3"' : ''
    return `<a${linkClass} href="#${item.id}">${escapeHtml(item.text)}</a>`
  }).join('')
  const tocHtml = toc.length === 0 || isHome ? '' : `<aside class="toc"><p class="toc-title">on this page</p>${tocLinks}</aside>`
  const routeHref = path === 'index' ? '/' : `/${path}`
  const installCommand = docs.install ?? 'npm install -g @mice-ai/mice@latest'
  const rawInstallOptions = Array.isArray(docs.installOptions) && docs.installOptions.length > 0 ? docs.installOptions : [installCommand]
  const installOptions = rawInstallOptions.map((option) => {
    if (typeof option === 'string') return { command: option, prompt: '$' }
    if (typeof option === 'object' && option !== null) {
      return {
        command: typeof option.command === 'string' && option.command !== '' ? option.command : installCommand,
        prompt: typeof option.prompt === 'string' && option.prompt !== '' ? option.prompt : '$',
      }
    }
    return { command: installCommand, prompt: '$' }
  })
  const primaryInstall = installOptions[0] ?? { command: installCommand, prompt: '$' }
  const installOptionsJson = JSON.stringify(installOptions).replace(/</gu, '\\u003c')
  const navLinks = (docs.navbar?.links ?? []).map((link) => {
    const href = resolveLink(link.href ?? '/', path)
    const external = /^https?:/u.test(href)
    const active = href === '/' ? routeHref === '/' : routeHref === href || routeHref.startsWith(`${href}/`)
    const target = external ? ' target="_blank" rel="noreferrer"' : ''
    return `<a href="${escapeHtml(href)}"${active ? ' class="active"' : ''}${target}>${escapeHtml(link.label ?? '')}</a>`
  }).join('')
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(isHome ? 'Documentation · Mice' : `${title} · Mice docs`)}</title>
  <meta name="description" content="${escapeHtml(description)}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Mice">
  <meta property="og:title" content="${escapeHtml(shareTitle)}">
  <meta property="og:description" content="${escapeHtml(shareDescription)}">
  <meta property="og:url" content="${escapeHtml(shareUrl)}">
  <meta property="og:image" content="${shareImage}">
  <meta property="og:image:alt" content="Mice pixel mouse logo">
  <meta name="twitter:card" content="summary">
  <meta name="twitter:title" content="${escapeHtml(shareTitle)}">
  <meta name="twitter:description" content="${escapeHtml(shareDescription)}">
  <meta name="twitter:image" content="${shareImage}">
  <meta name="twitter:image:alt" content="Mice pixel mouse logo">
  <link rel="icon" href="/favicon.png" type="image/png">
  <link rel="stylesheet" href="/assets/docs.css">
</head>
<body>
  <header class="topbar">
    <div class="wrap topbar-inner">
      <a class="brand" href="/"><img class="brand-mark" src="/logo/mice-logo.png" alt="Mice logo"><span class="brand-word">mice<span class="brand-sub">-docs</span></span></a>
      <nav class="topnav">${navLinks}<button class="install-pill" type="button" data-copy="${escapeHtml(primaryInstall.command)}" aria-label="Copy: ${escapeHtml(primaryInstall.command)}" title="${escapeHtml(primaryInstall.command)}"><span class="install-text">${escapeHtml(primaryInstall.command)}</span><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg></button></nav>
      <button class="nav-toggle" type="button" aria-label="Toggle docs navigation" onclick="const d=document.querySelector('.mobile-menu');if(d)d.open=!d.open"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16"/><path d="M4 12h16"/><path d="M4 19h16"/></svg>menu</button>
    </div>
  </header>
  <div class="wrap">
    <div class="docs-grid">
      <aside class="sidebar">${sidebarHtml(path)}</aside>
      <div class="content-column">
        <details class="mobile-menu"><summary>menu · docs</summary><div class="mobile-menu-inner">${sidebarHtml(path)}</div></details>
        <div class="article-layout${isHome ? ' home-layout' : ''}">
          <main class="article${isHome ? ' home-article' : ''}">
            <p class="eyebrow">${escapeHtml(eyebrow)}</p>
            <h1>${inlineMarkdown(title, path)}</h1>
            ${isHome && description !== '' ? `<p class="lead">${inlineMarkdown(description, path)}</p>` : ''}
            <div class="article-body">${articleBody}</div>
            ${prevNext}
          </main>
          ${tocHtml}
        </div>
      </div>
    </div>
  </div>
  ${footerHtml(path)}
  <script type="application/json" id="install-options">${installOptionsJson}</script>
  <script>
    (function () {
      var CHECK_SVG = '<svg class="check-icon" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>'
      function flashCopied(button) {
        var icon = button.querySelector('svg')
        if (button.dataset.copyIcon === undefined && icon) button.dataset.copyIcon = icon.outerHTML
        if (icon && !icon.classList.contains('check-icon')) icon.outerHTML = CHECK_SVG
        button.classList.add('copied')
        clearTimeout(button.copyTimer)
        button.copyTimer = setTimeout(function () {
          button.classList.remove('copied')
          var current = button.querySelector('svg')
          if (current && button.dataset.copyIcon) current.outerHTML = button.dataset.copyIcon
        }, 1500)
      }
      document.addEventListener('click', function (event) {
        var button = event.target.closest('.code-copy')
        if (button) {
          var code = decodeURIComponent(button.getAttribute('data-code') || '')
          if (navigator.clipboard) navigator.clipboard.writeText(code).then(function () { flashCopied(button) })
          return
        }
        var copyLine = event.target.closest('.copy-line[data-copy]')
        if (copyLine && navigator.clipboard) {
          navigator.clipboard.writeText(copyLine.getAttribute('data-copy') || '')
          flashCopied(copyLine)
          return
        }
        var install = event.target.closest('.install-pill[data-copy]')
        if (install && navigator.clipboard) {
          navigator.clipboard.writeText(install.getAttribute('data-copy') || '')
          flashCopied(install)
        }
      })
    })()
  </script>
  <script>
    (function () {
      var node = document.getElementById('install-options')
      if (!node) return
      var options
      try { options = JSON.parse(node.textContent || '[]') } catch (_invalidOptions) { return }
      if (!Array.isArray(options) || options.length < 2) return
      var buttons = Array.prototype.slice.call(document.querySelectorAll('.install-pill, .copy-line[data-install-cycle]'))
      if (buttons.length === 0) return
      var current = 0
      var hovered = false
      var pausedUntil = 0
      function render() {
        var option = options[current]
        buttons.forEach(function (button) {
          button.setAttribute('data-copy', option.command)
          button.setAttribute('aria-label', 'Copy: ' + option.command)
          button.setAttribute('title', option.command)
          var target = button.classList.contains('copy-line')
            ? button.querySelector('.copy-text')
            : button.querySelector('.install-text')
          if (!target) return
          if (button.classList.contains('copy-line')) {
            target.textContent = ''
            var prompt = document.createElement('span')
            prompt.className = 'copy-dollar'
            prompt.textContent = option.prompt
            target.appendChild(prompt)
            target.appendChild(document.createTextNode(option.command))
          } else {
            target.textContent = option.command
          }
          button.classList.remove('install-swap')
          void button.offsetWidth
          button.classList.add('install-swap')
        })
      }
      buttons.forEach(function (button) {
        button.addEventListener('mouseenter', function () { hovered = true })
        button.addEventListener('mouseleave', function () { hovered = false })
        button.addEventListener('focus', function () { hovered = true })
        button.addEventListener('blur', function () { hovered = false })
        button.addEventListener('click', function () { pausedUntil = Date.now() + 3200 })
      })
      setInterval(function () {
        if (document.hidden || hovered || Date.now() < pausedUntil) return
        current = (current + 1) % options.length
        render()
      }, 3000)
    })()
  </script>
  <script src="/assets/docs-search.js"></script>
  <script>
    (function () {
      var links = Array.prototype.slice.call(document.querySelectorAll('.toc a'))
      if (links.length === 0) return
      var targets = links.map(function (link) {
        var id = decodeURIComponent((link.getAttribute('href') || '').slice(1))
        return document.getElementById(id)
      }).filter(Boolean)
      function update() {
        var activeId = targets.length > 0 ? targets[0].id : ''
        for (var i = 0; i < targets.length; i += 1) {
          if (targets[i].getBoundingClientRect().top <= 140) activeId = targets[i].id
        }
        links.forEach(function (link) {
          link.classList.toggle('active', link.getAttribute('href') === '#' + activeId)
        })
      }
      update()
      window.addEventListener('scroll', update, { passive: true })
      window.addEventListener('resize', update)
    })()
  </script>
</body>
</html>`
  const internalLinks = [...html.matchAll(/href="(\/[^"#]*)/gu)].map(match => match[1])
  for (const link of internalLinks) {
    if (link.startsWith('/assets/') || link.startsWith('/logo/') || link === '/favicon.png') continue
    const normalized = link === '/' ? '/' : link.replace(/\/$/u, '')
    const route = normalized === '/' ? 'index' : normalized.slice(1)
    if (!nav.pages.has(route)) diagnostics.push(`${path}: broken internal link ${link}`)
  }
  const destination = path === 'index'
    ? join(outDir, 'index.html')
    : join(outDir, ...path.split('/'), 'index.html')
  await mkdir(dirname(destination), { recursive: true })
  await writeFile(destination, html, 'utf8')
  outputPaths.push(destination)
}

// Write the search index and DevDocs-style documentation data.
const searchSorted = searchEntries
const indexJson = JSON.stringify({
  entries: devdocsEntries,
  types: [...devdocsTypes.entries()].map(([name, count]) => ({ name, slug: name.toLowerCase(), count })),
})
const dbJson = JSON.stringify(devdocsDb)
await mkdir(join(outDir, 'mice'), { recursive: true })
await writeFile(join(outDir, 'search-index.json'), JSON.stringify(searchSorted), 'utf8')
await writeFile(join(outDir, 'mice/index.json'), indexJson, 'utf8')
await writeFile(join(outDir, 'mice/db.json'), dbJson, 'utf8')
const manifestEntry = {
  name: 'Mice',
  slug: 'mice',
  type: 'mice',
  links: { home: '/', code: docs.footer?.github ?? 'https://github.com/Jdave211/mice' },
  version: docs.version ?? '',
  release: docs.version ?? '',
  mtime: Math.floor(Date.now() / 1000),
  db_size: Buffer.byteLength(dbJson),
  index_size: Buffer.byteLength(indexJson),
  attribution: 'Mice documentation',
}
await writeFile(join(outDir, 'docs.json'), `${JSON.stringify([manifestEntry], null, 2)}\n`, 'utf8')
await writeFile(join(outDir, 'mice/meta.json'), `${JSON.stringify(manifestEntry, null, 2)}\n`, 'utf8')

if (diagnostics.length > 0) {
  for (const item of diagnostics) console.error(`docs preview: ${item}`)
  process.exitCode = 1
} else {
  console.log(`Built ${outputPaths.length} docs pages into ${outDir}`)
}

if (serve) {
  const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8' }
  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? '/', 'http://localhost')
      let pathname = decodeURIComponent(url.pathname)
      if (pathname === '/') pathname = '/index.html'
      let file = normalize(join(outDir, pathname))
      if (!file.startsWith(outDir)) {
        response.writeHead(403)
        response.end('Forbidden')
        return
      }
      const fileInfo = await stat(file).catch(() => undefined)
      if (fileInfo?.isDirectory() === true) file = join(file, 'index.html')
      else if (fileInfo === undefined && !extname(file)) file = join(file, 'index.html')
      if (!existsSync(file)) {
        response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
        response.end('Not found')
        return
      }
      const data = await readFile(file)
      response.writeHead(200, { 'content-type': mime[extname(file)] ?? 'application/octet-stream' })
      response.end(data)
    } catch (error) {
      response.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' })
      response.end(String(error))
    }
  })
  server.listen(port, '127.0.0.1', () => {
    console.log(`Mice docs preview: http://127.0.0.1:${port}/`)
  })
}
