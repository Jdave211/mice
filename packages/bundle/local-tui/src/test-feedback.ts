/**
 * Structured failure feedback for Mice: recognizes verification commands
 * (tests, builds, typechecks, linters), extracts concise failing test names,
 * assertions, and file/line regions from failed output, and attaches bounded
 * model-facing guidance to continue the read/edit/test loop.
 * @module @mice-ai/mice-local-tui/test-feedback
 */

import type { Context } from '@mice-ai/cordis'
import type { PostToolDecision, ToolExecution, ToolExecutionResult } from '@mice-ai/mice-tools'
import { createUserMessage } from '@mice-ai/mice-llm'
import { extractTextContent } from '@mice-ai/mice-llm/message'

const VERIFICATION_COMMAND = new RegExp(
  String.raw`(?:^|[;&|]\s*)(?:pnpm|npm|yarn|bun|npx)\s+(?:run\s+)?(?:test|build|lint|typecheck|check)\b|`
  + String.raw`\b(?:vitest|jest|pytest|mocha|ava|tsc|eslint|oxlint|ruff|mypy|pyright|biome|`
  + String.raw`cargo\s+(?:test|check|build)|go\s+(?:test|build)|swift\s+(?:test|build)|`
  + String.raw`mvn\s+(?:test|verify)|gradle\s+(?:test|build)|make|cmake|node\s+--test|deno\s+test|`
  + String.raw`python\d?\s+-m\s+(?:pytest|unittest|py_compile)|bash\s+-n)\b`,
  'iu',
)

const ANSI = /\u001B\[[0-?]*[ -/]*[@-~]/gu
const FAILURE_LINE = new RegExp(
  String.raw`(?:^|\s)(?:FAIL|FAILED|ERROR|Error:|AssertionError|TypeError|ReferenceError|SyntaxError|`
  + String.raw`RangeError|panic:|Expected|Received|left:|right:|`
  + String.raw`not ok\s+\d+|✗|✕|×|`
  + String.raw`---\s+FAIL:|test\s+.+\s+FAILED|error\s+TS\d+|`
  + String.raw`[×✗]\s+.+|Assertion.*failed|assertion failed|`
  + String.raw`expected\s+.+\s+(?:but|to)\b)`,
  'iu',
)
const FILE_EXTENSIONS = String.raw`(?:ts|tsx|js|jsx|mjs|cjs|py|rs|go|rb|java|kt|swift|sh)`
const FILE_PATH = String.raw`[\w./@-]+\.${FILE_EXTENSIONS}`
const FILE_LOCATION = new RegExp(
  String.raw`(?:❯\s+|at\s+|\bat\s+|^)${FILE_PATH}(?::\d+(?::\d+)?|\(\d+(?:,\d+)?\))|`
  + String.raw`\b${FILE_PATH}:\d+(?::\d+)?`,
  'u',
)
const FAILURE_BLOCK_HEADER = /^\s*(?:FAILED|FAILURES|failures:|Test Files|Tests\s+\d+\s+failed|not ok)/iu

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

function stripAnsi(text: string): string {
  return text.replace(ANSI, '')
}

function compactLine(line: string, limit = 240): string {
  const normalized = stripAnsi(line).replace(/\s+/gu, ' ').trim()
  return normalized.length > limit ? `${normalized.slice(0, limit - 1)}…` : normalized
}

/**
 * Decide whether a shell command looks like a test, build, lint, or typecheck.
 * @param command - shell command text.
 * @returns true for verification and diagnostic commands.
 */
export function isVerificationCommand(command: string): boolean {
  return VERIFICATION_COMMAND.test(command)
}

interface BashResultDetails {
  readonly output: string
  readonly exitCode: number | undefined
  readonly failed: boolean
}

function bashResultDetails(result: Readonly<ToolExecutionResult>): BashResultDetails {
  let output = ''
  try {
    output = extractTextContent(result.content, { separator: '\n' })
  } catch (_noTextContent) {
    output = ''
  }
  let exitCode: number | undefined
  let timedOut = false
  let denied = false
  if (!result.isError && isRecord(result.value)) {
    if (result.value.kind === 'foreground') {
      if (typeof result.value.exitCode === 'number') exitCode = result.value.exitCode
      timedOut = result.value.timedOut === true
      if (isRecord(result.value.sandbox) && result.value.sandbox.denied === true) denied = true
      const stdout = isRecord(result.value.stdout) && typeof result.value.stdout.text === 'string' ? result.value.stdout.text : ''
      const stderr = isRecord(result.value.stderr) && typeof result.value.stderr.text === 'string' ? result.value.stderr.text : ''
      if (stdout !== '' || stderr !== '') output = `${stdout}${stderr === '' ? '' : `\n${stderr}`}`
    }
  }
  if (exitCode === undefined) {
    const marker = /\[exit code: (\d+)\]/gu
    let match: RegExpExecArray | null
    while ((match = marker.exec(output)) !== null) exitCode = Number(match[1])
  }
  const timedOutMarker = /\[timed out after \d+ms\]/u.test(output)
  const failed = result.isError || denied || timedOut || timedOutMarker
    || (exitCode !== undefined && exitCode !== 0)
    || (exitCode === undefined && /\b(?:FAIL|FAILED|failed)\b/u.test(output) && !/0 failed/u.test(output))
  return { output: stripAnsi(output), exitCode, failed }
}

interface JobOutputDetails {
  readonly command: string
  readonly output: string
  readonly exitCode: number | undefined
}

function jobOutputDetails(result: Readonly<ToolExecutionResult>): JobOutputDetails | undefined {
  if (result.isError || !isRecord(result.value) || !isRecord(result.value.job)) return undefined
  const job = result.value.job
  const command = typeof job.label === 'string' ? job.label : ''
  const status = typeof job.status === 'string' ? job.status : ''
  const detail = typeof job.detail === 'string' ? job.detail : ''
  const output = typeof result.value.text === 'string' ? result.value.text : ''
  if (command === '') return undefined
  const exitMatch = /exit code:\s*(-?\d+)/u.exec(detail)
  const exitCode = exitMatch?.[1] === undefined ? undefined : Number(exitMatch[1])
  const failed = status === 'failed' || (status === 'completed' && exitCode !== undefined && exitCode !== 0)
  if (!failed) return undefined
  return { command, output: stripAnsi(output), exitCode }
}

function extractBulletLines(output: string): string[] {
  const lines = output.split(/\r?\n/u).map(line => line.trimEnd())
  const selected: string[] = []
  const seen = new Set<string>()
  const push = (raw: string): void => {
    const line = compactLine(raw)
    if (line === '' || line.length < 3) return
    if (FAILURE_BLOCK_HEADER.test(line) && !/FAILED\s+\S|Test Files|Tests\s+\d+/u.test(line)) return
    const key = line.toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    selected.push(line)
  }
  const passes: Array<(line: string) => boolean> = [
    line => /^\s*(?:FAILED|FAIL|ERROR)\s+\S/u.test(line) || /^\s*(?:---\s+FAIL:|not ok\s+\d+|test\s+.+\s+FAILED)/u.test(line),
    line => /(?:AssertionError|TypeError|ReferenceError|SyntaxError|RangeError|panic:|error TS\d+|Error:)/u.test(line),
    line => /(?:❯|✗|✕|×)\s+\S/u.test(line) && FAILURE_LINE.test(line),
    line => FILE_LOCATION.test(line),
    line => FAILURE_LINE.test(line),
  ]
  for (const matcher of passes) {
    for (const line of lines) {
      if (selected.length >= 8) break
      const trimmed = line.trim()
      if (trimmed === '' || /^at\s+/u.test(trimmed) && !FILE_LOCATION.test(trimmed)) continue
      if (matcher(trimmed)) push(trimmed)
    }
    if (selected.length >= 8) break
  }
  if (selected.length === 0) {
    for (const line of lines.slice(-4)) {
      const trimmed = line.trim()
      if (trimmed !== '') push(trimmed)
    }
  }
  return selected.slice(0, 8)
}

/**
 * Summarize a failed test/build/lint output into bounded actionable feedback.
 * @param command - executed shell command.
 * @param output - combined stdout/stderr text, with or without ANSI color codes.
 * @param exitCode - process exit code when known.
 * @returns model-facing failure feedback, or undefined when output is empty and exit code is clean.
 */
export function summarizeCheckFailure(command: string, output: string, exitCode?: number): string | undefined {
  const cleaned = stripAnsi(output)
  if (cleaned.trim() === '' && (exitCode === undefined || exitCode === 0)) return undefined
  const bullets = extractBulletLines(cleaned)
  const status = exitCode === undefined ? 'failed' : `exited with status ${String(exitCode)}`
  const compactCommand = compactLine(command, 160)
  const header = `Test/check failure feedback for \`${compactCommand}\` (${status}).`
  const body = bullets.length > 0
    ? `Key failures:\n${bullets.map(line => `- ${line}`).join('\n')}`
    : 'The command failed without parsable failure lines; inspect the output above.'
  const missingRunner = /No module named ['"]?(?:pytest|nose2?|unittest2)|(?:pytest|nose2?): (?:command )?not found/iu.test(cleaned)
    ? ' The test runner is unavailable: do not retry it or attempt package installs; switch to an available runner such as `python3 -m unittest`.'
    : ''
  const footer = `Fix the first failure, then rerun the same check.${missingRunner} Do not repeat the identical command without changing code or arguments. Read surrounding source/tests if the cause is unclear.`
  return `${header}\n${body}\n${footer}`.slice(0, 1600)
}

/**
 * Install structured failure feedback after failed verification commands.
 * @param ctx - context carrying tool execution events.
 * @returns disposer that removes the listener.
 */
export function installTestFeedback(ctx: Context): () => void {
  return ctx.on('tools/post-execute', async (exec: Readonly<ToolExecution>, result: Readonly<ToolExecutionResult>, next) => {
    const downstream: PostToolDecision = await next()
    if (downstream.kind !== 'accept') return downstream
    let command = ''
    let output = ''
    let exitCode: number | undefined
    if (exec.name === 'bash') {
      const args = parseArguments(exec.arguments)
      if (args?.run_in_background === true) return downstream
      if (!result.isError && isRecord(result.value) && result.value.kind === 'promoted') return downstream
      command = typeof args?.command === 'string' ? args.command : ''
      if (command === '' || !isVerificationCommand(command)) return downstream
      const details = bashResultDetails(result)
      if (!details.failed) return downstream
      output = details.output
      exitCode = details.exitCode
    } else if (exec.name === 'job_output') {
      const details = jobOutputDetails(result)
      if (details === undefined || !isVerificationCommand(details.command)) return downstream
      command = details.command
      output = details.output
      exitCode = details.exitCode
    } else {
      return downstream
    }
    const text = summarizeCheckFailure(command, output, exitCode)
    if (text === undefined) return downstream
    const notice = createUserMessage({
      content: [{ type: 'text', text }],
      source: { kind: 'mice-action-guard', form: 'notice', summary: 'test failure feedback' },
    })
    return {
      ...downstream,
      additionalContexts: [...(downstream.additionalContexts ?? []), notice],
    }
  })
}
