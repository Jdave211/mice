/**
 * Mice user-visible branding gate: primary CLI, terminal, model, web,
 * headless, profile, plugin-manager, prompt, and documentation surfaces must
 * not expose DeepSeek Harness or standalone `dsh` CLI branding. Internal
 * workspace package identifiers and frozen legacy snapshot constants are
 * intentionally outside this check.
 */

import { globSync, readFileSync } from 'node:fs'
import { relative, resolve, sep } from 'node:path'
import ts from 'typescript'

interface BrandingViolation {
  readonly path: string
  readonly line: number
  readonly text: string
}

const SOURCE_ROOTS = [
  'apps/cli/src',
  'packages/bundle/local-tui/src',
  'packages/bundle/local-models/src',
  'packages/bundle/web-app/src',
  'packages/bundle/headless/src',
  'packages/boot/app-boot/src',
  'packages/boot/plugin-manager/src',
  'packages/context/harness-dev-context/src',
  'packages/host/authentication-token/src',
  'packages/host/webserver/src',
  'packages/core/system-prompt/src',
]

const DOC_GLOBS = [
  'README.md',
  'README.zh.md',
  'mice-docs/**/*.mdx',
  'apps/cli/README*.md',
  'packages/bundle/local-tui/README*.md',
  'packages/bundle/local-models/README*.md',
  'packages/bundle/web-app/README*.md',
  'packages/bundle/headless/README*.md',
  'packages/context/harness-dev-context/README*.md',
]

const FORBIDDEN_TEXT = [
  /DeepSeek Harness/iu,
  /deepseek-harness/iu,
  /(?<![A-Za-z0-9@/._-])dsh(?![A-Za-z0-9/._-])/u,
  /(?<![A-Za-z0-9@/._-])DSH(?![A-Za-z0-9/._-])/u,
]

// Frozen legacy prompt paragraphs must keep matching older logged sessions.
const LEGACY_SKIP_MARKERS: Record<string, readonly [string, string]> = {
  'packages/context/harness-dev-context/src/index.ts': ['const LEGACY_SOURCE = {', '/* jscpd:ignore-end */'],
}

function slash(path: string): string {
  return path.split(sep).join('/')
}

function lineFor(text: string, position: number): number {
  return text.slice(0, position).split('\n').length
}

function skippedLines(source: string, file: string): Set<number> {
  const markers = LEGACY_SKIP_MARKERS[file]
  if (markers === undefined) return new Set()
  const start = source.indexOf(markers[0])
  const end = source.indexOf(markers[1])
  if (start < 0 || end < 0) return new Set()
  const first = lineFor(source, start)
  const last = lineFor(source, end)
  const lines = new Set<number>()
  for (let line = first; line <= last; line += 1) lines.add(line)
  return lines
}

function sourceStrings(source: string, file: string): BrandingViolation[] {
  const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)
  const skipped = skippedLines(source, file)
  const found: BrandingViolation[] = []
  const record = (node: ts.Node, text: string): void => {
    if (text === 'dsh') return
    const position = node.getStart(sourceFile)
    const line = sourceFile.getLineAndCharacterOfPosition(position).line + 1
    if (skipped.has(line)) return
    for (const pattern of FORBIDDEN_TEXT) {
      if (pattern.test(text)) {
        found.push({ path: file, line, text: text.replace(/\s+/gu, ' ').trim().slice(0, 160) })
        break
      }
    }
  }
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) record(node, node.text)
    else if (ts.isTemplateExpression(node)) {
      record(node.head, node.head.text)
      for (const span of node.templateSpans) record(span.literal, span.literal.text)
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  return found
}

function docViolations(source: string, file: string): BrandingViolation[] {
  const found: BrandingViolation[] = []
  for (const [index, line] of source.split(/\r?\n/u).entries()) {
    for (const pattern of FORBIDDEN_TEXT) {
      if (pattern.test(line)) {
        found.push({ path: file, line: index + 1, text: line.trim().slice(0, 160) })
        break
      }
    }
  }
  return found
}

/**
 * Scan primary Mice user-visible sources, docs, and CLI package metadata.
 * @param root - repository root directory.
 * @returns deterministic list of branding violations.
 */
export function miceBrandingViolations(root: string): BrandingViolation[] {
  const violations: BrandingViolation[] = []
  const sources = SOURCE_ROOTS.flatMap(pattern => globSync(`${pattern}/**/*.ts`, { cwd: root }))
  for (const rawPath of [...new Set(sources)].sort()) {
    const file = slash(rawPath)
    const source = readFileSync(resolve(root, rawPath), 'utf8')
    violations.push(...sourceStrings(source, file))
  }
  const docs = DOC_GLOBS.flatMap(pattern => globSync(pattern, { cwd: root, exclude: ['**/.preview/**'] }))
  for (const rawPath of [...new Set(docs)].sort()) {
    const file = slash(rawPath)
    if (file.endsWith('.i18n.yaml')) continue
    const source = readFileSync(resolve(root, rawPath), 'utf8')
    violations.push(...docViolations(source, file))
  }
  const cliManifestPath = 'apps/cli/package.json'
  const manifest = JSON.parse(readFileSync(resolve(root, cliManifestPath), 'utf8')) as { bin?: unknown; description?: unknown; repository?: unknown }
  const binKeys = typeof manifest.bin === 'object' && manifest.bin !== null && !Array.isArray(manifest.bin) ? Object.keys(manifest.bin) : []
  if (binKeys.includes('dsh')) violations.push({ path: cliManifestPath, line: 1, text: 'package bin exposes dsh' })
  if (typeof manifest.description === 'string') {
    for (const pattern of FORBIDDEN_TEXT) {
      if (pattern.test(manifest.description)) violations.push({ path: cliManifestPath, line: 1, text: manifest.description })
    }
  }
  if (typeof manifest.repository === 'object' && manifest.repository !== null && 'url' in manifest.repository) {
    const url = (manifest.repository as { url?: unknown }).url
    if (typeof url === 'string' && /deepseek-harness|deepseek\.ai/iu.test(url)) {
      violations.push({ path: cliManifestPath, line: 1, text: url })
    }
  }
  return violations
}

if (import.meta.main) {
  const root = resolve(import.meta.dirname, '..')
  const violations = miceBrandingViolations(root)
  if (violations.length > 0) {
    console.error('verify-mice-branding: user-visible Mice branding violations:')
    for (const violation of violations) {
      console.error(`  ${relative(root, resolve(root, violation.path))}:${String(violation.line)}: ${violation.text}`)
    }
    process.exitCode = 1
  } else {
    console.log('verify-mice-branding: primary Mice CLI, docs, prompts, and package metadata are Mice-only.')
  }
}
