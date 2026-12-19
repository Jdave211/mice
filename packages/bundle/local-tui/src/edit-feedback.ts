/**
 * Edit-time feedback for Mice: after a successful `write` or `edit`, quickly
 * syntax-check the changed source file and, when the workspace provides one,
 * run a fast local linter. Diagnostics are attached as bounded model-facing
 * context so small local models repair mistakes inside the same loop.
 * @module @mice-ai/mice-local-tui/edit-feedback
 */

import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { extname, isAbsolute, relative, resolve } from 'node:path'
import { promisify } from 'node:util'
import type { Context } from '@mice-ai/cordis'
import ts from 'typescript'
import { createUserMessage } from '@mice-ai/mice-llm'

const execFileAsync = promisify(execFile)

/** One concise diagnostic produced after an edit. */
export interface EditDiagnostic {
  /** Origin: syntax checker or local linter. */
  readonly source: 'syntax' | 'lint'
  /** Line number when known. */
  readonly line?: number | undefined
  /** Concise diagnostic message. */
  readonly message: string
}

/** Options for {@link installEditFeedback}. */
export interface EditFeedbackOptions {
  /** Timeout for syntax subprocesses in milliseconds; defaults to 1500. */
  readonly syntaxTimeoutMs?: number | undefined
  /** Timeout for local linter subprocesses in milliseconds; defaults to 4000. */
  readonly lintTimeoutMs?: number | undefined
  /** Disable local linter binary discovery when false. */
  readonly lint?: boolean | undefined
}

const CHECKED_EXTENSIONS = new Set([
  '.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.json', '.py', '.go', '.rs', '.sh', '.bash', '.zsh',
])
const LINT_CONFIG_FILES = [
  'eslint.config.js', 'eslint.config.mjs', 'eslint.config.cjs', 'eslint.config.ts',
  '.eslintrc', '.eslintrc.json', '.eslintrc.js', '.eslintrc.cjs', '.eslintrc.yml', '.eslintrc.yaml',
]

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseArguments(raw: unknown): Record<string, unknown> | undefined {
  if (isRecord(raw)) return raw
  if (typeof raw !== 'string') return undefined
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed)) return undefined
    return parsed
  } catch (_notJsonArguments) {
    return undefined
  }
}

function outputText(value: unknown): string {
  if (typeof value === 'string') return value
  if (value instanceof Uint8Array) return Buffer.from(value).toString('utf8')
  return ''
}

function diagnosticFromTypeScript(path: string, content: string): EditDiagnostic[] {
  const extension = extname(path).toLowerCase()
  const jsx = extension === '.tsx' || extension === '.jsx' ? ts.JsxEmit.Preserve : undefined
  const result = ts.transpileModule(content, {
    fileName: path,
    reportDiagnostics: true,
    compilerOptions: {
      allowJs: true,
      checkJs: false,
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      isolatedModules: true,
      noEmit: true,
      ...(jsx === undefined ? {} : { jsx }),
    },
  })
  const diagnostics: EditDiagnostic[] = []
  for (const diagnostic of result.diagnostics ?? []) {
    if (diagnostic.category !== ts.DiagnosticCategory.Error) continue
    const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ').replace(/\s+/gu, ' ').trim()
    let line: number | undefined
    if (diagnostic.file !== undefined && diagnostic.start !== undefined) {
      line = diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start).line + 1
    }
    diagnostics.push({ source: 'syntax', ...(line === undefined ? {} : { line }), message })
    if (diagnostics.length >= 4) break
  }
  return diagnostics
}

function diagnosticFromJson(content: string): EditDiagnostic[] {
  try {
    JSON.parse(content)
    return []
  } catch (error: unknown) {
    return [{ source: 'syntax', message: (error instanceof Error ? error.message : String(error)).slice(0, 240) }]
  }
}

async function runSyntaxCommand(
  command: string,
  args: readonly string[],
  timeout: number,
): Promise<{ readonly skipped?: true; readonly diagnostics: EditDiagnostic[] }> {
  try {
    await execFileAsync(command, [...args], { timeout, maxBuffer: 64 * 1024 })
    return { diagnostics: [] }
  } catch (error: unknown) {
    if (isRecord(error) && error.code === 'ENOENT') return { skipped: true, diagnostics: [] }
    const stderr = isRecord(error) ? outputText(error.stderr) : ''
    const stdout = isRecord(error) ? outputText(error.stdout) : ''
    const text = `${stderr}\n${stdout}`.trim()
    if (text === '' && isRecord(error) && error.killed === true) return { diagnostics: [] }
    const lines = text.split(/\r?\n/u).map(line => line.trim()).filter(line => line !== '')
    const useful = lines.filter(line =>
      /(?:Error|SyntaxError|line \d+|unexpected|expected|invalid|mismatched|unclosed)/iu.test(line)).slice(-4)
    const message = (useful.length > 0 ? useful : lines.slice(-3)).join(' | ').slice(0, 280)
    const lineMatch = /\bline\s+(\d+)\b/iu.exec(text) ?? /:(\d+):\d+:/u.exec(text)
    const line = lineMatch?.[1] === undefined ? undefined : Number(lineMatch[1])
    return {
      diagnostics: message === '' ? [] : [{
        source: 'syntax',
        ...(line === undefined || !Number.isFinite(line) ? {} : { line }),
        message,
      }],
    }
  }
}

/**
 * Check syntax of one edited file without modifying it or running a typechecker.
 * @param path - absolute or display path used for extension selection.
 * @param content - current UTF-8 file content.
 * @param timeoutMs - subprocess timeout for Python and shell syntax checks.
 * @returns bounded syntax diagnostics; empty when clean or unavailable.
 */
export async function checkEditedFileSyntax(
  path: string,
  content: string,
  timeoutMs = 1500,
): Promise<EditDiagnostic[]> {
  const extension = extname(path).toLowerCase()
  if (['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'].includes(extension)) {
    return diagnosticFromTypeScript(path, content)
  }
  if (extension === '.json') return diagnosticFromJson(content)
  if (extension === '.py') {
    const result = await runSyntaxCommand(
      'python3',
      ['-c', 'import ast, pathlib, sys; ast.parse(pathlib.Path(sys.argv[1]).read_text(encoding="utf-8"))', path],
      timeoutMs,
    )
    return result.diagnostics
  }
  if (extension === '.go') {
    const result = await runSyntaxCommand('gofmt', ['-e', path], timeoutMs)
    return result.diagnostics
  }
  if (extension === '.rs') {
    const result = await runSyntaxCommand('rustfmt', ['--edition', '2021', '--emit', 'stdout', path], timeoutMs)
    return result.diagnostics
  }
  if (extension === '.sh' || extension === '.bash' || extension === '.zsh') {
    const result = await runSyntaxCommand('bash', ['-n', path], timeoutMs)
    return result.diagnostics
  }
  return []
}

function parseUnixLinterOutput(output: string): EditDiagnostic[] {
  const diagnostics: EditDiagnostic[] = []
  const seen = new Set<string>()
  for (const raw of output.split(/\r?\n/u)) {
    const line = raw.trim()
    if (line === '') continue
    const match = /^.+?:(\d+):\d+:\s*(.+?)(?:\s+\[[^\]]+\])?$/u.exec(line)
    const message = (match?.[2] ?? line).replace(/\s+/gu, ' ').slice(0, 220)
    const lineNumber = match?.[1] === undefined ? undefined : Number(match[1])
    const key = `${String(lineNumber ?? '')}:${message}`
    if (seen.has(key)) continue
    seen.add(key)
    diagnostics.push({
      source: 'lint',
      ...(lineNumber === undefined || !Number.isFinite(lineNumber) ? {} : { line: lineNumber }),
      message,
    })
    if (diagnostics.length >= 6) break
  }
  return diagnostics
}

function localLinter(cwd: string): { readonly command: string; readonly args: readonly string[] } | undefined {
  const binDir = resolve(cwd, 'node_modules', '.bin')
  const suffix = process.platform === 'win32' ? '.cmd' : ''
  const oxlint = resolve(binDir, `oxlint${suffix}`)
  if (existsSync(oxlint)) return { command: oxlint, args: ['--format', 'unix'] }
  const eslint = resolve(binDir, `eslint${suffix}`)
  if (existsSync(eslint) && LINT_CONFIG_FILES.some(file => existsSync(resolve(cwd, file)))) {
    return { command: eslint, args: ['--format', 'unix', '--no-warn-ignored'] }
  }
  return undefined
}

async function lintEditedFile(
  cwd: string,
  absolutePath: string,
  relativePath: string,
  timeoutMs: number,
): Promise<EditDiagnostic[]> {
  const linter = localLinter(cwd)
  if (linter === undefined) return []
  try {
    const { stdout, stderr } = await execFileAsync(linter.command, [...linter.args, relativePath], {
      cwd,
      timeout: timeoutMs,
      maxBuffer: 256 * 1024,
    })
    return parseUnixLinterOutput(`${stdout}${stderr}`)
  } catch (error: unknown) {
    if (isRecord(error) && error.killed === true) return []
    if (isRecord(error) && (error.code === 'ENOENT' || error.code === 2)) return []
    const output = isRecord(error) ? `${outputText(error.stdout)}${outputText(error.stderr)}` : ''
    const parsed = parseUnixLinterOutput(output)
    if (parsed.length > 0) return parsed
    if (absolutePath === '') return []
    return []
  }
}

/**
 * Run syntax and available fast lint checks for one edited file.
 * @param input - workspace root, absolute file path, and workspace-relative path.
 * @param options - timeout and lint controls.
 * @returns bounded diagnostics ordered syntax first, then lint.
 */
export async function checkEditedFile(
  input: { readonly cwd: string; readonly absolutePath: string; readonly relativePath: string },
  options: EditFeedbackOptions = {},
): Promise<EditDiagnostic[]> {
  const extension = extname(input.relativePath).toLowerCase()
  if (!CHECKED_EXTENSIONS.has(extension)) return []
  let content: string
  try {
    content = await readFile(input.absolutePath, 'utf8')
  } catch (_unreadableEditedFile) {
    return []
  }
  const syntax = await checkEditedFileSyntax(input.absolutePath, content, options.syntaxTimeoutMs ?? 1500)
  if (syntax.length > 0) return syntax
  if (options.lint === false) return []
  return await lintEditedFile(input.cwd, input.absolutePath, input.relativePath, options.lintTimeoutMs ?? 4000)
}

/**
 * Format edit diagnostics into one compact model-facing reminder.
 * @param relativePath - workspace-relative path shown in the notice.
 * @param diagnostics - syntax and lint diagnostics.
 * @returns bounded feedback text.
 */
export function formatEditFeedback(relativePath: string, diagnostics: readonly EditDiagnostic[]): string {
  const hasSyntax = diagnostics.some(diagnostic => diagnostic.source === 'syntax')
  const lines = diagnostics.slice(0, 6).map((diagnostic) => {
    const location = diagnostic.line === undefined ? '' : ` line ${String(diagnostic.line)}`
    return `- ${diagnostic.source}${location}: ${diagnostic.message}`
  })
  const heading = hasSyntax
    ? `Edit feedback for ${relativePath}: syntax/parse problem(s) found. Fix these before continuing or running tests:`
    : `Edit feedback for ${relativePath}: local lint diagnostic(s):`
  const footer = hasSyntax
    ? 'Edit the file again to repair the syntax error, then re-check.'
    : 'Review the reported lines; fix real issues before finishing or explain why a diagnostic is intentional.'
  return `${heading}\n${lines.join('\n')}\n${footer}`.slice(0, 1500)
}

/**
 * Install the edit-feedback listener after successful write/edit tool calls.
 * @param ctx - context carrying tool execution events.
 * @param options - subprocess timeout and lint controls.
 * @returns disposer that removes the listener.
 */
export function installEditFeedback(ctx: Context, options: EditFeedbackOptions = {}): () => void {
  return ctx.on('tools/post-execute', async (exec, result, next) => {
    const downstream = await next()
    if (result.isError || downstream.kind !== 'accept') return downstream
    if (exec.name !== 'write' && exec.name !== 'edit') return downstream
    const args = parseArguments(exec.arguments)
    const filePath = typeof args?.file_path === 'string' ? args.file_path.trim() : ''
    if (filePath === '') return downstream
    const cwd = exec.agent?.session.header.cwd ?? process.cwd()
    const absolutePath = isAbsolute(filePath) ? filePath : resolve(cwd, filePath)
    const relativePath = relative(cwd, absolutePath).split('\\').join('/') || filePath
    const diagnostics = await checkEditedFile({ cwd, absolutePath, relativePath }, options)
    if (diagnostics.length === 0) return downstream
    const notice = createUserMessage({
      content: [{ type: 'text', text: formatEditFeedback(relativePath, diagnostics) }],
      source: { kind: 'mice-action-guard', form: 'notice', summary: 'edit feedback' },
    })
    return {
      ...downstream,
      additionalContexts: [...(downstream.additionalContexts ?? []), notice],
    }
  })
}
