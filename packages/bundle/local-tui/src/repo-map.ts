/**
 * Token-budgeted workspace repository map for Mice. Parses TypeScript and
 * JavaScript with the TypeScript compiler AST, extracts lightweight symbols
 * from common other languages and Markdown headings, records relative import
 * links, and renders a ranked bounded map. No network access or model calls.
 * @module @mice-ai/mice-local-tui/repo-map
 */

import { readFile } from 'node:fs/promises'
import { basename, extname, posix } from 'node:path'
import ts from 'typescript'
import { ToolArgsError, defineTool, type ToolDefinition } from '@mice-ai/mice-tools'
import { collectWorkspaceFiles, looksLikeWorkspaceText } from './workspace-files.ts'
import { discoverProjectProfile, formatProjectProfile } from './project-profile.ts'

/** One extracted source symbol with workspace-relative location. */
export interface RepoMapSymbol {
  /** Symbol name, or `default` for an anonymous default export. */
  readonly name: string
  /** Symbol kind such as function, class, method, interface, type, enum, heading, or variable. */
  readonly kind: string
  /** One-based starting line. */
  readonly line: number
  /** One-based inclusive ending line. */
  readonly endLine: number
  /** Compact declaration signature without a body. */
  readonly signature: string
  /** Whether the declaration is exported or public at top level. */
  readonly exported: boolean
  /** Parent class, interface, module, or heading path when nested. */
  readonly parent?: string | undefined
}

/** Cached per-file symbols and relative module imports. */
export interface RepoMapFile {
  /** Workspace-relative path using forward slashes. */
  readonly path: string
  /** Extracted symbols in source order. */
  readonly symbols: readonly RepoMapSymbol[]
  /** Relative or package import specifiers appearing in the file. */
  readonly imports: readonly string[]
}

/** Rendered repository map and its accounting. */
export interface RepoMapResult {
  /** Total candidate text files discovered in the workspace. */
  readonly filesScanned: number
  /** Files represented in the rendered map. */
  readonly filesIncluded: number
  /** Symbols represented in the rendered map. */
  readonly symbolsIncluded: number
  /** Total known symbols across scanned files. */
  readonly symbolsTotal: number
  /** Estimated token count using four characters per token. */
  readonly tokens: number
  /** Rendered map text bounded to the requested token budget. */
  readonly text: string
}

/** Options for {@link RepoMap}. */
export interface RepoMapOptions {
  /** Maximum files visited per workspace refresh; defaults to 4000. */
  readonly maxFiles?: number | undefined
  /** Maximum bytes read from one file; defaults to 512 KiB. */
  readonly maxFileBytes?: number | undefined
  /** Default token budget when a caller does not pass one; defaults to 1200. */
  readonly defaultTokenBudget?: number | undefined
  /** Maximum symbols kept per file; defaults to 80. */
  readonly maxSymbolsPerFile?: number | undefined
}

interface CachedFile extends RepoMapFile {
  readonly mtimeMs: number
  readonly size: number
}

const TS_EXTENSIONS = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'])
const RESOLVE_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.json']
const KNOWN_CODE_EXTENSIONS = new Set([
  ...TS_EXTENSIONS, '.py', '.rb', '.go', '.rs', '.java', '.kt', '.kts', '.swift', '.c', '.cc', '.cpp',
  '.cxx', '.h', '.hpp', '.cs', '.php', '.scala', '.lua', '.dart', '.sh', '.bash', '.zsh', '.fish',
])
const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'this', 'that', 'from', 'into', 'your', 'you', 'are', 'but', 'not', 'all',
  'can', 'use', 'how', 'what', 'when', 'where', 'which', 'will', 'would', 'should', 'about', 'file',
  'files', 'code', 'function', 'class', 'please', 'make', 'sure', 'add', 'fix', 'update', 'change',
])

function tokenize(text: string): string[] {
  return [...new Set(text.toLowerCase().split(/[^a-z0-9_$]+/u)
    .filter(token => token.length >= 2 && !STOP_WORDS.has(token)))]
}

function compactSignature(text: string, limit = 140): string {
  const singleLine = text.replace(/\s+/gu, ' ').trim()
  const withoutBody = singleLine.replace(/\s*\{[\s\S]*$/u, '').replace(/;\s*$/u, '').trim()
  const value = withoutBody === '' ? singleLine : withoutBody
  return value.length > limit ? `${value.slice(0, limit - 1)}…` : value
}

function scriptKindFor(path: string): ts.ScriptKind {
  const extension = extname(path).toLowerCase()
  if (extension === '.tsx') return ts.ScriptKind.TSX
  if (extension === '.jsx') return ts.ScriptKind.JSX
  if (extension === '.js' || extension === '.mjs' || extension === '.cjs') return ts.ScriptKind.JS
  return ts.ScriptKind.TS
}

function hasModifier(node: ts.Node, kind: ts.SyntaxKind): boolean {
  if (!ts.canHaveModifiers(node)) return false
  return ts.getModifiers(node)?.some(modifier => modifier.kind === kind) === true
}

function nameText(name: ts.Node | undefined): string {
  if (name === undefined) return 'default'
  if (ts.isIdentifier(name) || ts.isPrivateIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) {
    return name.text
  }
  return name.getText()
}

function declarationSignature(sourceFile: ts.SourceFile, node: ts.Node): string {
  const text = node.getText(sourceFile).split(/\r?\n/u).slice(0, 3).join(' ')
  return compactSignature(text)
}

function extractTypeScript(path: string, content: string, maxSymbols: number): RepoMapFile {
  const sourceFile = ts.createSourceFile(path, content, ts.ScriptTarget.Latest, true, scriptKindFor(path))
  const symbols: RepoMapSymbol[] = []
  const imports = new Set<string>()
  const lineOf = (position: number): number => sourceFile.getLineAndCharacterOfPosition(position).line + 1
  const endLineOf = (node: ts.Node): number => sourceFile.getLineAndCharacterOfPosition(node.getEnd()).line + 1

  const add = (node: ts.Node, name: string, kind: string, exported: boolean, parent?: string): void => {
    if (symbols.length >= maxSymbols) return
    symbols.push({
      name,
      kind,
      line: lineOf(node.getStart(sourceFile)),
      endLine: endLineOf(node),
      signature: declarationSignature(sourceFile, node),
      exported,
      ...(parent === undefined ? {} : { parent }),
    })
  }

  const collectClassMembers = (members: ts.NodeArray<ts.ClassElement>, parent: string): void => {
    for (const member of members) {
      if (ts.isMethodDeclaration(member) || ts.isGetAccessorDeclaration(member) || ts.isSetAccessorDeclaration(member)) {
        const kind = ts.isGetAccessorDeclaration(member) ? 'getter'
          : ts.isSetAccessorDeclaration(member) ? 'setter' : 'method'
        add(member, nameText(member.name), kind, false, parent)
      } else if (ts.isPropertyDeclaration(member) && member.initializer !== undefined
        && (ts.isArrowFunction(member.initializer) || ts.isFunctionExpression(member.initializer))) {
        add(member, nameText(member.name), 'method', false, parent)
      } else if (ts.isConstructorDeclaration(member)) {
        add(member, 'constructor', 'constructor', false, parent)
      }
    }
  }

  for (const statement of sourceFile.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      imports.add(statement.moduleSpecifier.text)
      continue
    }
    if (ts.isExportDeclaration(statement) && statement.moduleSpecifier !== undefined
      && ts.isStringLiteral(statement.moduleSpecifier)) {
      imports.add(statement.moduleSpecifier.text)
      continue
    }
    if (ts.isImportEqualsDeclaration(statement) && ts.isExternalModuleReference(statement.moduleReference)
      && ts.isStringLiteral(statement.moduleReference.expression)) {
      imports.add(statement.moduleReference.expression.text)
      continue
    }
    if (ts.isFunctionDeclaration(statement)) {
      add(statement, nameText(statement.name), 'function', hasModifier(statement, ts.SyntaxKind.ExportKeyword))
    } else if (ts.isClassDeclaration(statement)) {
      const name = nameText(statement.name)
      const exported = hasModifier(statement, ts.SyntaxKind.ExportKeyword)
      add(statement, name, 'class', exported)
      collectClassMembers(statement.members, name)
    } else if (ts.isInterfaceDeclaration(statement)) {
      const name = statement.name.text
      add(statement, name, 'interface', hasModifier(statement, ts.SyntaxKind.ExportKeyword))
      for (const member of statement.members) {
        if (ts.isMethodSignature(member)) add(member, nameText(member.name), 'method', false, name)
        else if (ts.isPropertySignature(member)) add(member, nameText(member.name), 'property', false, name)
      }
    } else if (ts.isTypeAliasDeclaration(statement)) {
      add(statement, statement.name.text, 'type', hasModifier(statement, ts.SyntaxKind.ExportKeyword))
    } else if (ts.isEnumDeclaration(statement)) {
      add(statement, statement.name.text, 'enum', hasModifier(statement, ts.SyntaxKind.ExportKeyword))
    } else if (ts.isModuleDeclaration(statement)) {
      add(statement, nameText(statement.name), 'module', hasModifier(statement, ts.SyntaxKind.ExportKeyword))
    } else if (ts.isVariableStatement(statement)) {
      const exported = hasModifier(statement, ts.SyntaxKind.ExportKeyword)
      const declaration = statement.declarationList.flags & ts.NodeFlags.Const ? 'const' : 'variable'
      for (const variable of statement.declarationList.declarations) {
        if (!ts.isIdentifier(variable.name)) continue
        const initializer = variable.initializer
        const isFunction = initializer !== undefined && (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer))
        add(variable, variable.name.text, isFunction ? 'function' : declaration, exported)
      }
    }
  }
  return { path, symbols, imports: [...imports] }
}

function indentationOf(line: string): number {
  let count = 0
  for (const char of line) {
    if (char === ' ') count += 1
    else if (char === '\t') count += 4
    else break
  }
  return count
}

function pythonBlockEnd(lines: readonly string[], startIndex: number): number {
  const baseIndent = indentationOf(lines[startIndex] ?? '')
  for (let index = startIndex + 1; index < lines.length; index += 1) {
    const line = lines[index] ?? ''
    if (line.trim() === '' || line.trimStart().startsWith('#')) continue
    if (indentationOf(line) <= baseIndent) return index
  }
  return lines.length
}

function genericExtractor(
  path: string,
  content: string,
  rules: readonly { readonly pattern: RegExp; readonly kind: string }[],
  options: { readonly python?: boolean } = {},
): RepoMapFile {
  const lines = content.replace(/\r\n?/gu, '\n').split('\n')
  const symbols: RepoMapSymbol[] = []
  for (const [index, line] of lines.entries()) {
    const trimmed = line.trim()
    if (trimmed === '' || trimmed.startsWith('//') || trimmed.startsWith('#') && !options.python) continue
    for (const rule of rules) {
      const match = rule.pattern.exec(line)
      if (match === null) continue
      const name = match[1] ?? match[2]
      if (name === undefined || name === '') continue
      const exported = !name.startsWith('_')
      symbols.push({
        name,
        kind: rule.kind,
        line: index + 1,
        endLine: options.python === true && rule.kind === 'function' || rule.kind === 'class'
          ? pythonBlockEnd(lines, index)
          : index + 1,
        signature: compactSignature(trimmed, 100),
        exported,
      })
      break
    }
  }
  return { path, symbols, imports: [] }
}

const PYTHON_RULES = [
  { pattern: /^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(/u, kind: 'function' },
  { pattern: /^\s*class\s+([A-Za-z_]\w*)\b/u, kind: 'class' },
] as const
const GO_RULES = [
  { pattern: /^\s*func\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)\s*\(/u, kind: 'function' },
  { pattern: /^\s*type\s+([A-Za-z_]\w*)\s+(?:struct|interface)\b/u, kind: 'type' },
  { pattern: /^\s*type\s+([A-Za-z_]\w*)\b/u, kind: 'type' },
] as const
const RUST_RULES = [
  { pattern: /^\s*(?:pub\s+)?(?:async\s+)?(?:unsafe\s+)?fn\s+([A-Za-z_]\w*)/u, kind: 'function' },
  { pattern: /^\s*(?:pub\s+)?struct\s+([A-Za-z_]\w*)/u, kind: 'struct' },
  { pattern: /^\s*(?:pub\s+)?enum\s+([A-Za-z_]\w*)/u, kind: 'enum' },
  { pattern: /^\s*(?:pub\s+)?trait\s+([A-Za-z_]\w*)/u, kind: 'trait' },
  { pattern: /^\s*impl(?:<[^>]*>)?\s+([A-Za-z_][\w:]*)/u, kind: 'impl' },
  { pattern: /^\s*(?:pub\s+)?mod\s+([A-Za-z_]\w*)/u, kind: 'module' },
] as const
const C_LIKE_RULES = [
  { pattern: /^\s*(?:export\s+)?(?:public\s+|private\s+|protected\s+|internal\s+|static\s+|final\s+|abstract\s+|async\s+)*(?:class|interface|struct|record|enum|trait|object|protocol|actor)\s+([A-Za-z_]\w*)/u, kind: 'type' },
  { pattern: /^\s*(?:export\s+)?(?:public\s+|private\s+|protected\s+|internal\s+|static\s+|final\s+|abstract\s+|async\s+)*(?:function|func|fun|sub|proc|def)\s+([A-Za-z_]\w*)\s*[(<]/u, kind: 'function' },
] as const
const RUBY_RULES = [
  { pattern: /^\s*def\s+(?:self\.)?([A-Za-z_][\w!?=]*)/u, kind: 'function' },
  { pattern: /^\s*class\s+([A-Za-z_]\w*)/u, kind: 'class' },
  { pattern: /^\s*module\s+([A-Za-z_]\w*)/u, kind: 'module' },
] as const
const SHELL_RULES = [
  { pattern: /^\s*(?:function\s+)?([A-Za-z_][\w:-]*)\s*\(\)\s*\{/u, kind: 'function' },
] as const
const MARKDOWN_RULES = [
  { pattern: /^(#{1,6})\s+(.+?)\s*#*$/u, kind: 'heading' },
] as const

function extractMarkdown(path: string, content: string): RepoMapFile {
  const lines = content.replace(/\r\n?/gu, '\n').split('\n')
  const symbols: RepoMapSymbol[] = []
  for (const [index, line] of lines.entries()) {
    const match = MARKDOWN_RULES[0].pattern.exec(line)
    if (match === null) continue
    const title = (match[2] ?? '').trim()
    if (title === '') continue
    symbols.push({
      name: title,
      kind: 'heading',
      line: index + 1,
      endLine: index + 1,
      signature: line.trim().slice(0, 100),
      exported: true,
    })
  }
  return { path, symbols, imports: [] }
}

function extractRepoMapFile(path: string, content: string, maxSymbols: number): RepoMapFile {
  const extension = extname(path).toLowerCase()
  if (TS_EXTENSIONS.has(extension)) return extractTypeScript(path, content, maxSymbols)
  if (extension === '.py') return genericExtractor(path, content, PYTHON_RULES, { python: true })
  if (extension === '.go') return genericExtractor(path, content, GO_RULES)
  if (extension === '.rs') return genericExtractor(path, content, RUST_RULES)
  if (extension === '.rb') return genericExtractor(path, content, RUBY_RULES)
  if (extension === '.sh' || extension === '.bash' || extension === '.zsh' || extension === '.fish') {
    return genericExtractor(path, content, SHELL_RULES)
  }
  if (['.java', '.kt', '.kts', '.swift', '.c', '.cc', '.cpp', '.cxx', '.h', '.hpp', '.cs', '.php', '.scala', '.lua', '.dart']
    .includes(extension)) {
    return genericExtractor(path, content, C_LIKE_RULES)
  }
  if (extension === '.md' || extension === '.mdx') return extractMarkdown(path, content)
  return { path, symbols: [], imports: [] }
}

function resolveRelativeImport(sourcePath: string, specifier: string, knownPaths: ReadonlySet<string>): string | undefined {
  if (!specifier.startsWith('.')) return undefined
  const base = posix.normalize(posix.join(posix.dirname(sourcePath), specifier))
  const candidates = [base, ...RESOLVE_EXTENSIONS.map(extension => `${base}${extension}`)]
  for (const extension of RESOLVE_EXTENSIONS) candidates.push(posix.join(base, `index${extension}`))
  for (const candidate of candidates) if (knownPaths.has(candidate)) return candidate
  // TypeScript ESM commonly imports a `.js` path that maps to a `.ts` source file.
  if (base.endsWith('.js')) {
    for (const extension of RESOLVE_EXTENSIONS) {
      const swapped = `${base.slice(0, -3)}${extension}`
      if (knownPaths.has(swapped)) return swapped
    }
  }
  return undefined
}

function isCodePath(path: string): boolean {
  return KNOWN_CODE_EXTENSIONS.has(extname(path).toLowerCase())
}

function symbolText(symbol: RepoMapSymbol): string {
  return `${symbol.parent === undefined ? '' : `${symbol.parent}.`}${symbol.name} ${symbol.signature}`.toLowerCase()
}

function baseScore(file: CachedFile, importers: ReadonlyMap<string, ReadonlySet<string>>, importCount: number): number {
  const extension = extname(file.path).toLowerCase()
  const depth = file.path.split('/').length - 1
  let score = 1
  if (isCodePath(file.path)) score += 1.5
  if (extension === '.md' || extension === '.mdx') score += 0.4
  const stem = basename(file.path, extension).toLowerCase()
  if (['index', 'main', 'app', 'server', 'cli', 'entry', 'mod', 'lib'].includes(stem)) score += 1.2
  score += Math.min(2.5, file.symbols.filter(symbol => symbol.exported).length * 0.18)
  score += Math.min(1.5, file.symbols.length * 0.04)
  score += Math.min(2, (importers.get(file.path)?.size ?? 0) * 0.45)
  score += Math.min(1, importCount * 0.12)
  score -= Math.min(2, depth * 0.15)
  return Math.max(0.05, score)
}

function scoreFile(
  file: CachedFile,
  queryTokens: readonly string[],
  importers: ReadonlyMap<string, ReadonlySet<string>>,
  importCount: number,
): number {
  const pathLower = file.path.toLowerCase()
  const pathStem = basename(file.path, extname(file.path)).toLowerCase()
  let score = 0
  for (const token of queryTokens) {
    if (pathLower === token || pathStem === token) score += 7
    else if (pathStem.includes(token)) score += 4
    else if (pathLower.includes(token)) score += 2.5
    let symbolHits = 0
    for (const symbol of file.symbols) {
      const name = symbol.name.toLowerCase()
      if (name === token) symbolHits += 3
      else if (name.includes(token)) symbolHits += 1.5
      if (symbol.signature.toLowerCase().includes(token)) symbolHits += 0.25
    }
    score += Math.min(10, symbolHits)
  }
  if (score > 0) {
    score += Math.min(2, file.symbols.filter(symbol => symbol.exported).length * 0.08)
    score += Math.min(1.5, (importers.get(file.path)?.size ?? 0) * 0.25)
    score += Math.min(0.8, importCount * 0.05)
  }
  return score
}

function renderSymbol(symbol: RepoMapSymbol, queryTokens: readonly string[]): string | undefined {
  const path = symbol.parent === undefined ? '' : `${symbol.parent}.`
  const signature = symbol.signature.replace(/\s+/gu, ' ').trim()
  const lower = `${symbol.parent === undefined ? '' : `${symbol.parent}.`}${symbol.name} ${signature}`.toLowerCase()
  const relevant = queryTokens.some(token => lower.includes(token))
  if (!relevant && queryTokens.length > 0 && !symbol.exported && symbol.kind !== 'heading') return undefined
  if (!relevant && queryTokens.length === 0 && ['variable', 'constructor', 'property'].includes(symbol.kind)
    && !symbol.exported) return undefined
  const display = `${symbol.kind} ${path}${symbol.name}`
  const suffix = signature === '' || signature === display ? '' : ` — ${signature.slice(0, 96)}`
  return `  L${String(symbol.line)} ${display}${suffix}`
}

/**
 * In-memory incremental repository map keyed by workspace path and file mtime.
 */
export class RepoMap {
  private readonly defaultTokenBudget: number
  private readonly maxFiles: number
  private readonly maxFileBytes: number
  private readonly maxSymbolsPerFile: number
  private readonly workspaces = new Map<string, Map<string, CachedFile>>()

  constructor(options: RepoMapOptions = {}) {
    this.defaultTokenBudget = options.defaultTokenBudget ?? 1200
    this.maxFiles = options.maxFiles ?? 4000
    this.maxFileBytes = options.maxFileBytes ?? 512 * 1024
    this.maxSymbolsPerFile = options.maxSymbolsPerFile ?? 80
  }

  private async refresh(cwd: string): Promise<Map<string, CachedFile>> {
    const root = cwd
    const scanned = await collectWorkspaceFiles(root, { maxFiles: this.maxFiles, maxFileBytes: this.maxFileBytes })
    let cache = this.workspaces.get(root)
    if (cache === undefined) {
      cache = new Map()
      this.workspaces.set(root, cache)
    }
    const currentPaths = new Set(scanned.map(file => file.relative))
    for (const path of cache.keys()) if (!currentPaths.has(path)) cache.delete(path)
    for (const file of scanned) {
      const existing = cache.get(file.relative)
      if (existing !== undefined && existing.mtimeMs === file.mtimeMs && existing.size === file.size) continue
      let content: string
      try {
        content = await readFile(file.absolute, 'utf8')
      } catch (_unreadableFile) {
        continue
      }
      if (!looksLikeWorkspaceText(file.relative, content)) continue
      const parsed = extractRepoMapFile(file.relative, content, this.maxSymbolsPerFile)
      cache.set(file.relative, { ...parsed, mtimeMs: file.mtimeMs, size: file.size })
    }
    return cache
  }

  /**
   * Build a ranked, token-budgeted repository map for one workspace.
   * @param cwd - workspace root directory.
   * @param query - optional keywords or task description used to rank files and symbols.
   * @param options - optional token budget override; clamped to 120-16000.
   * @returns rendered map, accounting, and estimated token count.
   */
  async map(cwd: string, query = '', options: { readonly maxTokens?: number | undefined } = {}): Promise<RepoMapResult> {
    const cache = await this.refresh(cwd)
    const files = [...cache.values()]
    const knownPaths = new Set(files.map(file => file.path))
    const imports = new Map<string, string[]>()
    const importers = new Map<string, Set<string>>()
    for (const file of files) {
      const targets: string[] = []
      for (const specifier of file.imports) {
        const target = resolveRelativeImport(file.path, specifier, knownPaths)
        if (target === undefined || target === file.path) continue
        targets.push(target)
        const set = importers.get(target) ?? new Set<string>()
        set.add(file.path)
        importers.set(target, set)
      }
      imports.set(file.path, [...new Set(targets)])
    }
    const queryTokens = tokenize(query)
    const directScores = new Map<string, number>()
    for (const file of files) {
      const direct = queryTokens.length === 0
        ? baseScore(file, importers, imports.get(file.path)?.length ?? 0)
        : scoreFile(file, queryTokens, importers, imports.get(file.path)?.length ?? 0)
      if (direct > 0) directScores.set(file.path, direct)
    }
    const scores = new Map<string, number>()
    for (const [path, score] of directScores) {
      scores.set(path, Math.max(scores.get(path) ?? 0, score))
      for (const target of imports.get(path) ?? []) {
        if (queryTokens.length === 0 && directScores.has(target)) continue
        scores.set(target, Math.max(scores.get(target) ?? 0, score * 0.28))
      }
      for (const importer of importers.get(path) ?? []) {
        if (queryTokens.length === 0 && directScores.has(importer)) continue
        scores.set(importer, Math.max(scores.get(importer) ?? 0, score * 0.35))
      }
    }
    const ranked = files
      .map(file => ({ file, score: scores.get(file.path) ?? 0 }))
      .filter(entry => entry.score > 0)
      .sort((left, right) => right.score - left.score || left.file.path.localeCompare(right.file.path))

    const tokenBudget = Math.min(16_000, Math.max(120, Math.floor(options.maxTokens ?? this.defaultTokenBudget)))
    const charBudget = tokenBudget * 4
    const totalSymbols = files.reduce((total, file) => total + file.symbols.length, 0)
    const textLines: string[] = []
    const omissionReserve = 96
    const header = `Repository map: ${String(files.length)} files, ${String(totalSymbols)} symbols; ranked ${queryTokens.length === 0 ? 'by structure' : 'for query'} (budget ~${String(tokenBudget)} tokens). Read specific files before editing.`
    const visibleBudget = Math.max(200, charBudget - omissionReserve)
    if (header.length > visibleBudget) {
      const clipped = `${header.slice(0, Math.max(80, visibleBudget - 2))}…`
      return {
        filesScanned: files.length,
        filesIncluded: 0,
        symbolsIncluded: 0,
        symbolsTotal: totalSymbols,
        tokens: Math.ceil(clipped.length / 4),
        text: clipped,
      }
    }
    textLines.push(header)
    let used = header.length + 1
    const profileLine = formatProjectProfile(await discoverProjectProfile(cwd, files.map(file => file.path)))
    if (profileLine !== '' && used + profileLine.length + 1 <= visibleBudget) {
      textLines.push(profileLine)
      used += profileLine.length + 1
    }
    let filesIncluded = 0
    let symbolsIncluded = 0
    let truncated = false
    for (const { file, score } of ranked) {
      const fileLine = `- ${file.path} (score ${score.toFixed(2)}, ${String(file.symbols.length)} symbols)`
      if (used + fileLine.length + 1 > visibleBudget) {
        truncated = true
        break
      }
      const symbolLines: string[] = []
      const candidates = file.symbols
        .map((symbol, index) => {
          const lower = symbolText(symbol)
          const hits = queryTokens.reduce((count, token) => count + (lower.includes(token) ? 1 : 0), 0)
          return { symbol, index, hits }
        })
        .sort((left, right) => right.hits - left.hits || left.index - right.index)
      for (const { symbol } of candidates) {
        if (symbolLines.length >= 12) break
        const rendered = renderSymbol(symbol, queryTokens)
        if (rendered === undefined) continue
        const symbolChars = symbolLines.reduce((total, line) => total + line.length + 1, 0)
        if (used + fileLine.length + 1 + symbolChars + rendered.length + 1 > visibleBudget) {
          truncated = true
          break
        }
        if (symbolLines.includes(rendered)) continue
        symbolLines.push(rendered)
      }
      if (symbolLines.length === 0 && (used + fileLine.length + 1 > visibleBudget)) {
        truncated = true
        break
      }
      textLines.push(fileLine)
      used += fileLine.length + 1
      filesIncluded += 1
      for (const line of symbolLines) {
        textLines.push(line)
        used += line.length + 1
        symbolsIncluded += 1
      }
      if (truncated) break
    }
    if (truncated || filesIncluded < files.length) {
      const omittedFiles = Math.max(0, ranked.length - filesIncluded)
      const notice = `… ${String(omittedFiles)} more ranked file${omittedFiles === 1 ? '' : 's'} hidden; refine query, lower scope, or call project_search/read.`
      if (used + notice.length + 1 <= charBudget) {
        textLines.push(notice)
        used += notice.length + 1
      }
    }
    const text = textLines.join('\n')
    return {
      filesScanned: files.length,
      filesIncluded,
      symbolsIncluded,
      symbolsTotal: totalSymbols,
      tokens: Math.ceil(text.length / 4),
      text,
    }
  }
}

/**
 * Register the model-facing `repo_map` tool over a workspace map service.
 * @param repoMap - repository map service.
 * @param defaultMaxTokens - default token budget when the call omits max_tokens.
 * @returns tool definition ready for the scoped tool registry.
 */
export function createRepoMapTool(repoMap: RepoMap, defaultMaxTokens?: number): ToolDefinition {
  return defineTool({
    name: 'repo_map',
    description: 'Return a compact token-budgeted map of workspace files, key symbols with line numbers (classes, functions, methods, types, headings), relative import links, and detected project languages/check commands from root manifests. Use before broad edits or on unfamiliar codebases to choose files to read and checks to run.',
    parameters: {
      query: {
        type: 'string',
        description: 'Optional task keywords, feature names, or symbol names used to rank relevant files and symbols.',
      },
      max_tokens: {
        type: 'integer',
        description: 'Optional approximate token budget (120-16000; default 1200). Smaller budgets return a narrower map.',
      },
    },
    output: {
      schema: { type: 'string' as const },
      render: (_args: unknown, value: string) => [{ type: 'text' as const, text: value }],
    },
    guidance: {
      section: 'tool:repo-map',
      order: 'TOOL_GREP',
      text: 'Use `repo_map` first on unfamiliar codebases or before broad changes to see relevant files, key symbols with line numbers, import links, and detected project languages/check commands from root manifests within a small token budget. Pass query keywords to focus it; then read the specific files with `read` before editing. Do not paste the whole map back to the user.',
      retirement: 'The repository map is unavailable; use glob/grep/project_search and read instead.',
    },
    async execute(args, exec) {
      if (args.max_tokens !== undefined && (!Number.isFinite(args.max_tokens) || args.max_tokens < 120 || args.max_tokens > 16_000)) {
        throw new ToolArgsError(['max_tokens must be between 120 and 16000'])
      }
      const cwd = exec.agent?.session.header.cwd ?? process.cwd()
      const maxTokens = args.max_tokens ?? defaultMaxTokens
      const result = await repoMap.map(cwd, args.query ?? '', maxTokens === undefined ? {} : { maxTokens })
      return result.text
    },
    presentCall: args => ({
      card: 'generic',
      title: `repo_map${args.query === undefined || args.query.trim() === '' ? '' : ` ${args.query.trim().slice(0, 48)}`}`,
      kind: 'search',
    }),
  })
}
