/**
 * Lazy, structured, role-keyed procedural memory for Mice subagents. Stores
 * progressive-disclosure playbooks with preconditions, when-to-use and
 * when-not-to-use boundaries, repair guidance, verification, success/failure
 * stats, and eval-gated promotion. Built-in playbooks are seeded once; custom
 * candidates come from completed traces and are injected into a child only
 * after an evaluation improves over its baseline.
 * @module @mice-ai/mice-local-tui/role-procedures
 */

import { createHash } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { DatabaseSync, SQLOutputValue } from 'node:sqlite'
import type { SubagentRole } from './subagents.ts'

/** Procedure lifecycle status. Only promoted procedures are injected into children. */
export type RoleProcedureStatus = 'candidate' | 'promoted' | 'retired'

/** One complete structured role playbook. */
export interface RoleProcedure {
  /** SQLite row id. */
  readonly id: number
  /** Role allowed to use this procedure. */
  readonly role: SubagentRole
  /** Stable unique name within the role. */
  readonly name: string
  /** Short catalog description. */
  readonly description: string
  /** Situations where the procedure applies. */
  readonly whenToUse: string
  /** Boundaries and situations where the procedure should not be imitated. */
  readonly whenNotToUse: string
  /** Required tools, permissions, or context before starting. */
  readonly preconditions: string
  /** Concise ordered steps or checklist. */
  readonly steps: string
  /** How to recover when a step or tool fails. */
  readonly repairOnFailure: string
  /** Evidence needed before claiming completion. */
  readonly verification: string
  /** Optional example task or result. */
  readonly examples: string
  /** Procedure version. */
  readonly version: number
  /** Promotion state; candidates never enter prompts. */
  readonly status: RoleProcedureStatus
  /** Successful completions while this procedure was injected. */
  readonly successCount: number
  /** Failed or incomplete completions while this procedure was injected. */
  readonly failureCount: number
  /** Session that originated the procedure, when known. */
  readonly sourceSession: string | undefined
  /** Whether a held-out eval passed. */
  readonly evalPassed: boolean
  /** Candidate score reported by the latest evaluation. */
  readonly evalScore: number | undefined
  /** Baseline score reported by the latest evaluation. */
  readonly evalBaseline: number | undefined
  /** Evaluation notes. */
  readonly evalNotes: string | undefined
  /** Creation epoch milliseconds. */
  readonly createdAt: number
  /** Last update epoch milliseconds. */
  readonly updatedAt: number
  /** Last injection or outcome epoch milliseconds. */
  readonly lastUsedAt: number | undefined
}

/** Input for saving a candidate role procedure. */
export interface RoleProcedureInput {
  /** Role allowed to use the procedure. */
  readonly role: SubagentRole
  /** Stable unique name within the role. */
  readonly name: string
  /** Short catalog description. */
  readonly description: string
  /** Situations where the procedure applies. */
  readonly whenToUse: string
  /** Boundaries and when not to use it. */
  readonly whenNotToUse: string
  /** Required tools, permissions, or context. */
  readonly preconditions: string
  /** Ordered steps. */
  readonly steps: string
  /** Failure repair guidance. */
  readonly repairOnFailure: string
  /** Verification evidence needed before finishing. */
  readonly verification: string
  /** Optional example. */
  readonly examples?: string | undefined
  /** Origin session, when known. */
  readonly sourceSession?: string | undefined
  /** Built-in seed version; defaults to 1. */
  readonly version?: number | undefined
}

/** Trace input distilled into a candidate procedure. */
export interface RoleTraceInput {
  /** Role used by the child. */
  readonly role: SubagentRole
  /** Original task prompt. */
  readonly task: string
  /** Ordered tool names used during the successful run. */
  readonly tools: readonly string[]
  /** Verification evidence observed, or a default reminder. */
  readonly verification?: string | undefined
  /** Repair guidance observed, or a default reminder. */
  readonly repair?: string | undefined
  /** Origin session id, when known. */
  readonly sessionId?: string | undefined
  /** Optional short label for the procedure. */
  readonly title?: string | undefined
}

/** Outcome of one held-out evaluation. */
export interface RoleProcedureEvaluation {
  /** Whether the candidate passed the held-out role eval. */
  readonly passed: boolean
  /** Score of the candidate. */
  readonly candidateScore?: number | undefined
  /** Score of the baseline without the candidate. */
  readonly baselineScore?: number | undefined
  /** Human-readable notes attached to the evaluation. */
  readonly notes?: string | undefined
}

/** Options for {@link RoleProcedureStore}. */
export interface RoleProcedureStoreOptions {
  /** Clock override for deterministic tests. */
  readonly now?: (() => number) | undefined
  /** Days before retired rows are pruned; defaults to 30. */
  readonly pruneAfterDays?: number | undefined
}

const ROLE_SET = new Set<string>(['general', 'investigate', 'research', 'implement', 'review'])
const STATUS_SET = new Set<string>(['candidate', 'promoted', 'retired'])
const SEED_VERSION = 'mice-role-procedures-v2'

/** Built-in boundary-aware role playbooks seeded once per database. */
export const BUILTIN_ROLE_PROCEDURES: readonly RoleProcedureInput[] = [
  {
    role: 'investigate',
    name: 'trace-error-root-cause',
    description: 'Reproduce an error, trace the failing path, and report evidence-backed causes.',
    whenToUse: 'Bug, crash, failing test, broken build, unexpected behavior, or log diagnosis.',
    whenNotToUse: 'Do not use for broad codebase feature reviews, web-only questions, or cases requiring file edits.',
    preconditions: 'Read/search tools are available; do not modify files.',
    steps: 'Reproduce or locate evidence with grep/read/glob; trace the call path and relevant configuration; identify the smallest confirmed cause; list supporting file paths and lines; recommend the minimal fix.',
    repairOnFailure: 'If a path or command fails, read the exact error, verify the working directory and file path, search for the symbol, and try a narrower query; never repeat the same failing call.',
    verification: 'Every finding cites concrete file paths and observed evidence; distinguish confirmed cause from hypotheses.',
    examples: 'Build fails in parser.ts after a config change: search error text, read the module and config, report the mismatch.',
    version: 1,
  },
  {
    role: 'investigate',
    name: 'map-unfamiliar-codebase',
    description: 'Map an unfamiliar project structure before proposing improvements.',
    whenToUse: 'Traverse, audit, explore, or explain a codebase, repository, or project folder.',
    whenNotToUse: 'Do not use for a single known file or a web research task; do not edit files.',
    preconditions: 'Workspace is readable; use glob/grep/read before judging from folder names.',
    steps: 'List nested files with glob; read README/manifests and entry points; sample core modules and tests; summarize architecture, strengths, risks, and prioritized improvements with paths.',
    repairOnFailure: 'If a manifest or folder is missing, inspect siblings and actual file listings before guessing; report what is absent.',
    verification: 'Summary names real inspected files and paths; no claims come only from the folder name.',
    examples: 'Audit a small JavaScript study app by reading README, source files, and notes.',
    version: 1,
  },
  {
    role: 'research',
    name: 'verify-current-facts',
    description: 'Search and verify current external facts with dated primary sources.',
    whenToUse: 'Latest, current, today, price, weather, release, version, news, URL, or other time-sensitive external facts.',
    whenNotToUse: 'Do not use for workspace code questions or stable general knowledge that needs no current source.',
    preconditions: 'web_search is available; use web_fetch only for URLs supplied or returned by search.',
    steps: 'Ask 2-4 targeted search queries; open authoritative primary sources; compare dates and claims; record URLs and access/publication dates; separate confirmed facts, conflicts, and uncertainty.',
    repairOnFailure: 'If search is empty or blocked, state the limitation, try a narrower query or a supplied URL, and never invent URLs, dates, or facts.',
    verification: 'Each external claim names a fetched source URL and date; conflicting evidence is reported as uncertainty.',
    examples: 'Check the latest release version and release date from the official project page.',
    version: 1,
  },
  {
    role: 'research',
    name: 'compare-primary-sources',
    description: 'Compare multiple sources and synthesize agreements, conflicts, and dates.',
    whenToUse: 'Compare options, verify claims across sources, evaluate a decision, or review mixed evidence.',
    whenNotToUse: 'Do not use for a direct URL fetch or a simple single-fact lookup where one primary source suffices.',
    preconditions: 'Multiple independent sources are reachable with web_search/web_fetch.',
    steps: 'Search each option or claim separately; prefer primary documentation over summaries; make a comparison of evidence and dates; note disagreements; conclude with citations and caveats.',
    repairOnFailure: 'If one source is unavailable, report the gap and rely on reachable primary sources rather than filling gaps.',
    verification: 'Synthesis cites every compared source and explicitly identifies conflicts and missing evidence.',
    examples: 'Compare two PDF-to-Word conversion libraries on tables, images, licensing, and maintenance.',
    version: 1,
  },
  {
    role: 'implement',
    name: 'scoped-change-and-verify',
    description: 'Inspect, change minimal files, and verify with relevant checks.',
    whenToUse: 'Implement a feature, fix a bug, update code, or modify project files with tests/checks available.',
    whenNotToUse: 'Do not use for read-only review/investigation or when required files or permissions are unavailable.',
    preconditions: 'Workspace write access; read files before editing; use workspace-relative paths.',
    steps: 'Read the target files and nearby tests; make the smallest focused edit; run the relevant test/build/lint/typecheck; inspect the diff/result; report changed paths and verification.',
    repairOnFailure: 'If a check fails, read the exact output, fix the cause, and rerun; if blocked by permissions or missing tooling, say exactly what failed.',
    verification: 'Report changed files, checks actually run, and results; never claim tests passed without a successful tool result.',
    examples: 'Fix a parser bug and run its unit test plus typecheck.',
    version: 1,
  },
  {
    role: 'implement',
    name: 'preserve-office-structure',
    description: 'Edit or convert Word, Excel, PowerPoint, and PDF files without flattening layout or design.',
    whenToUse: 'Document conversion, PDF to Word, Office template edits, reports, slides, or workbooks.',
    whenNotToUse: 'Do not use plain text copy/paste or rebuild a layout-rich document from extracted text when structure matters.',
    preconditions: 'Load the office skill when available; inspect source and rendered output; keep the original unless asked to overwrite.',
    steps: 'Inspect source structure (pages/slides/sheets, headings, tables, images, styles, formulas); use structure-preserving conversion/editing; preserve tables, lists, styles, headers/footers, images, and formulas; render output pages and inspect them; report structure counts and limitations.',
    repairOnFailure: 'If conversion flattens layout or images/tables, use a layout-preserving converter or state which converter ran and what was lost; never present flattened text as faithful.',
    verification: 'Output renders cleanly with expected structure (headings/tables/images/formulas) and source file remains unchanged unless requested.',
    examples: 'Convert a PDF resume to DOCX preserving headings, columns, fonts, bullets, and layout.',
    version: 1,
  },
  {
    role: 'review',
    name: 'read-only-code-review',
    description: 'Prioritized bug, security, regression, and test-gap review without edits.',
    whenToUse: 'Review code, a diff, a PR, or a project for concrete defects and test gaps.',
    whenNotToUse: 'Do not use when asked to implement fixes or when review requires modifying files.',
    preconditions: 'Read/search tools only; inspect actual files and tests.',
    steps: 'Map changed/risky files; read implementation and tests; check edge cases, error handling, security boundaries, and regressions; rank findings by severity with file paths and reasoning; avoid style nitpicks without impact.',
    repairOnFailure: 'If a suspected issue cannot be confirmed from source, search references/tests or mark it as an open question instead of asserting it.',
    verification: 'Every finding is concrete and actionable with a path/region; if no findings, name what was checked.',
    examples: 'Review a parser change for unhandled input, regressions, and missing tests.',
    version: 1,
  },
  {
    role: 'review',
    name: 'security-and-test-gaps',
    description: 'Check input validation, permission boundaries, and missing tests.',
    whenToUse: 'Security review, test coverage review, untrusted input, filesystem/network access, or authentication changes.',
    whenNotToUse: 'Do not use to modify code or when reviewing purely visual styling without security impact.',
    preconditions: 'Read/search tools; identify trust boundaries and test suites.',
    steps: 'Trace untrusted inputs and privileged operations; verify validation/escaping/permissions; compare tests to edge cases; report concrete risks and missing tests prioritized by impact.',
    repairOnFailure: 'If test infrastructure or files are absent, report that gap instead of assuming coverage.',
    verification: 'Findings cite exact files/lines and explain a reproducible failure or missing test case.',
    examples: 'Review a file conversion path for path traversal and malformed archive handling.',
    version: 1,
  },
  {
    role: 'general',
    name: 'complete-delegated-task',
    description: 'Complete a self-contained delegated task using only relevant tools and report the result.',
    whenToUse: 'Small independent task that does not fit investigate, research, implement, or review.',
    whenNotToUse: 'Do not use tools for a pure explanation or reply; do not wander outside the assigned task.',
    preconditions: 'Instructions are self-contained; use only tools needed for the task.',
    steps: 'Restate the requested outcome internally; inspect or act only as needed; verify facts with tools; return a concise result with paths/links/checks or state limitations.',
    repairOnFailure: 'If the task lacks required context or permissions, stop and state exactly what is missing.',
    verification: 'Answer directly satisfies the task and cites observed evidence; no unsupported claims.',
    examples: 'Summarize a short supplied note or answer a direct question.',
    version: 1,
  },
  {
    role: 'investigate',
    name: 'systematic-debugging-reproduce-first',
    description: 'Reproduce and minimize a failure before editing, then test one hypothesis at a time.',
    whenToUse: 'Intermittent bug, failing check, or ambiguous defect where the cause is not yet confirmed.',
    whenNotToUse: 'Do not use for read-only architecture review or when a reproduction already proves a known one-line fix.',
    preconditions: 'A runnable check, command, or minimal input exists or can be constructed; stay read-only.',
    steps: '1. Reproduce the failure with the smallest command/input; capture exact output and exit status. 2. Reduce it to the smallest failing case. 3. Write 2-3 candidate causes and the cheapest observation that distinguishes them. 4. Run one focused experiment at a time and record evidence. 5. Report the confirmed cause, failing input/command, and minimal fix; label any unconfirmed suspicion.',
    repairOnFailure: 'If reproduction fails, check the working directory, command arguments, and environment; state what could not be reproduced instead of guessing.',
    verification: 'Final findings name the exact reproduction command/input, observed output, and confirmed cause with file paths; hypotheses are clearly separated.',
    examples: 'A parser crashes only on missing fields: reduce input to one case, observe the exact branch, and report the condition.',
    version: 1,
  },
  {
    role: 'implement',
    name: 'tdd-red-green-refactor',
    description: 'Use a failing test or reproduction first, make the smallest fix, and rerun.',
    whenToUse: 'Bug fixes, behavior changes, or additions where a relevant test suite or runnable check exists.',
    whenNotToUse: 'Do not use when no test/reproduction can run; do not rewrite unrelated tests to make failures disappear.',
    preconditions: 'Read the target code and existing tests; workspace write access and a runnable check command.',
    steps: '1. Identify the behavior to change and run or add a focused failing test/reproduction. 2. Confirm the failure message matches the intended problem. 3. Make the smallest code change that addresses the cause. 4. Rerun that focused check, then the nearest broader check. 5. Refactor only if checks stay green; report changed files and results.',
    repairOnFailure: 'If the new test passes before the fix, the test does not capture the bug; sharpen it. If the fix causes another failure, read that failure and adjust the smallest responsible code.',
    verification: 'The focused test fails before the change and passes after it; report exact commands run and any remaining failures.',
    examples: 'Add a failing parser regression test for missing input, fix the guard, rerun the parser suite.',
    version: 1,
  },
  {
    role: 'implement',
    name: 'navigate-with-repo-map',
    description: 'Use the repository map to choose relevant files and imports before editing unfamiliar code.',
    whenToUse: 'Unfamiliar codebase, multi-file change, broad rename, or when you do not yet know where the behavior lives.',
    whenNotToUse: 'Do not use for a single already-open file or when repo_map is unavailable; fall back to glob/grep/read.',
    preconditions: 'repo_map tool is available; read-only exploration before edits.',
    steps: '1. Call repo_map with task keywords. 2. Read the highest-scoring files and their imported/importing neighbors. 3. Identify the exact definitions, call sites, and tests to change. 4. Search for additional references with grep before editing. 5. Re-run repo_map or grep after structural changes to catch missed call sites.',
    repairOnFailure: 'If the map shows no relevant files, retry with symbol or domain keywords and then use glob/grep; never edit based only on a filename.',
    verification: 'Every edited file was read first, related call sites were searched, and the final summary maps each change to its purpose.',
    examples: 'Find where note labels are formatted, inspect app.ts and util.ts, then update all callers and tests.',
    version: 1,
  },
  {
    role: 'implement',
    name: 'verify-before-finish',
    description: 'Run the relevant checks after the last edit and inspect failures before reporting done.',
    whenToUse: 'Any code edit, configuration change, or generated file that can affect behavior.',
    whenNotToUse: 'Do not use to justify running expensive full suites when a focused check already covers the change.',
    preconditions: 'Relevant test/build/lint/typecheck commands are known; edit feedback from writes/edits is available.',
    steps: 'After the last edit, run the nearest check (focused test, lint, typecheck, or build). If it fails, read the structured failure feedback, fix the first real failure, and rerun the same check. Inspect the final diff/status and report only commands actually run and their results.',
    repairOnFailure: 'If a check cannot run because a dependency or permission is missing, state exactly which check failed to start and why; never claim it passed.',
    verification: 'The last edit is followed by a completed verification command or an explicit, accurate explanation of why no check could run.',
    examples: 'After changing one function, run its focused test and typecheck, then report both results.',
    version: 1,
  },
  {
    role: 'general',
    name: 'evidence-before-claims',
    description: 'Separate verified observations from hypotheses and avoid unsupported claims.',
    whenToUse: 'Any task where claims depend on files, commands, documents, or current facts.',
    whenNotToUse: 'Do not use when the user asks for creative writing or clearly hypothetical brainstorming.',
    preconditions: 'Relevant tools are available for the claims the task requires.',
    steps: 'Before stating a fact, name its source type (file, command output, rendered image, fetched URL). Use the cheapest tool that verifies it. If verification is blocked, say what could not be checked and how that limits the answer. Keep hypotheses explicitly labeled and avoid inventing paths, URLs, versions, or results.',
    repairOnFailure: 'If a tool returns empty, denied, or ambiguous output, report that result and try one narrower query; never fill the gap by guessing.',
    verification: 'Each concrete claim has matching observed evidence or an explicit limitation; no invented paths, commands, URLs, or results.',
    examples: 'Answer a project question by citing read file paths instead of inferring from the repository name.',
    version: 1,
  },
  {
    role: 'general',
    name: 'office-document-fidelity',
    description: 'Handle document conversion and Office edits with structure and verification.',
    whenToUse: 'Any Word, Excel, PowerPoint, PDF, or office workflow where formatting or layout matters.',
    whenNotToUse: 'Do not use for plain prose-only conversion where no structure exists.',
    preconditions: 'Inspect source; use office skill/tools when available; keep originals.',
    steps: 'Identify structure and design elements; choose a structure-preserving path; convert or edit preserving styles/tables/images/formulas; render output and compare; report engine, structure, and limitations.',
    repairOnFailure: 'If the converter flattens or damages layout, switch to a layout-preserving engine or tell the user exactly what was lost.',
    verification: 'Rendered output shows preserved structure and content; no silent text-only rewrite.',
    examples: 'Convert a designed report PDF to editable DOCX with headings, tables, and images intact.',
    version: 1,
  },
]

interface ProcedureRow {
  id: number
  role: string
  name: string
  description: string
  when_to_use: string
  when_not_to_use: string
  preconditions: string
  steps: string
  repair_on_failure: string
  verification: string
  examples: string
  version: number
  status: string
  success_count: number
  failure_count: number
  source_session: string | null
  eval_passed: number
  eval_score: number | null
  eval_baseline: number | null
  eval_notes: string | null
  created_at: number
  updated_at: number
  last_used_at: number | null
}

let sqliteWarningGuardInstalled = false

function installSqliteWarningGuard(): void {
  if (sqliteWarningGuardInstalled) return
  sqliteWarningGuardInstalled = true
  process.emitWarning = new Proxy(process.emitWarning, {
    apply(target, thisArg, args: unknown[]) {
      const warning = args[0]
      let message = ''
      if (typeof warning === 'string') message = warning
      else if (warning instanceof Error) message = warning.message
      if (/SQLite is an experimental feature/iu.test(message)) return undefined
      return Reflect.apply(target, thisArg, args)
    },
  })
}

function asRole(value: string): SubagentRole {
  return ROLE_SET.has(value) ? (value as SubagentRole) : 'general'
}

function asStatus(value: string): RoleProcedureStatus {
  return STATUS_SET.has(value) ? (value as RoleProcedureStatus) : 'candidate'
}

function coerceRow(value: Record<string, SQLOutputValue> | undefined): ProcedureRow | undefined {
  if (value === undefined) return undefined
  return {
    id: Number(value.id),
    role: String(value.role),
    name: String(value.name),
    description: String(value.description),
    when_to_use: String(value.when_to_use),
    when_not_to_use: String(value.when_not_to_use),
    preconditions: String(value.preconditions),
    steps: String(value.steps),
    repair_on_failure: String(value.repair_on_failure),
    verification: String(value.verification),
    examples: String(value.examples ?? ''),
    version: Number(value.version ?? 1),
    status: String(value.status ?? 'candidate'),
    success_count: Number(value.success_count ?? 0),
    failure_count: Number(value.failure_count ?? 0),
    source_session: typeof value.source_session === 'string' ? value.source_session : null,
    eval_passed: Number(value.eval_passed ?? 0),
    eval_score: typeof value.eval_score === 'number' ? value.eval_score : null,
    eval_baseline: typeof value.eval_baseline === 'number' ? value.eval_baseline : null,
    eval_notes: typeof value.eval_notes === 'string' ? value.eval_notes : null,
    created_at: Number(value.created_at),
    updated_at: Number(value.updated_at),
    last_used_at: typeof value.last_used_at === 'number' ? value.last_used_at : null,
  }
}

function rowToProcedure(row: ProcedureRow): RoleProcedure {
  return {
    id: row.id,
    role: asRole(row.role),
    name: row.name,
    description: row.description,
    whenToUse: row.when_to_use,
    whenNotToUse: row.when_not_to_use,
    preconditions: row.preconditions,
    steps: row.steps,
    repairOnFailure: row.repair_on_failure,
    verification: row.verification,
    examples: row.examples,
    version: row.version,
    status: asStatus(row.status),
    successCount: row.success_count,
    failureCount: row.failure_count,
    sourceSession: row.source_session ?? undefined,
    evalPassed: row.eval_passed === 1,
    evalScore: row.eval_score ?? undefined,
    evalBaseline: row.eval_baseline ?? undefined,
    evalNotes: row.eval_notes ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastUsedAt: row.last_used_at ?? undefined,
  }
}

function tokenSet(text: string): Set<string> {
  return new Set(text.toLowerCase().split(/[^a-z0-9]+/u).filter(token => token.length >= 3))
}

function compact(text: string, limit: number): string {
  const normalized = text.replace(/\s+/gu, ' ').trim()
  return normalized.length <= limit ? normalized : `${normalized.slice(0, Math.max(0, limit - 1))}…`
}

function scoreProcedure(procedure: RoleProcedure, task: string): number {
  const taskTokens = tokenSet(task)
  if (taskTokens.size === 0) return procedure.status === 'promoted' ? 0.5 : 0
  let score = 0
  const fields: Array<[string, number]> = [
    [procedure.name.replace(/[-_]+/gu, ' '), 2],
    [procedure.description, 1.5],
    [procedure.whenToUse, 2.2],
    [procedure.preconditions, 0.4],
    [procedure.steps, 0.8],
    [procedure.verification, 0.4],
    [procedure.examples, 0.5],
  ]
  for (const [text, weight] of fields) {
    const tokens = tokenSet(text)
    let hits = 0
    for (const token of taskTokens) if (tokens.has(token)) hits += 1
    if (hits > 0) score += (hits / Math.max(2, Math.sqrt(taskTokens.size))) * weight
  }
  const avoidTokens = tokenSet(procedure.whenNotToUse)
  let avoidHits = 0
  for (const token of taskTokens) if (avoidTokens.has(token)) avoidHits += 1
  if (avoidHits > 0) score -= (avoidHits / Math.max(2, Math.sqrt(taskTokens.size))) * 1.2
  if (score <= 0) return 0
  const total = procedure.successCount + procedure.failureCount
  if (total > 0) score += (procedure.successCount / total - 0.5) * 0.4
  if (procedure.status === 'promoted') score += 0.15
  return score
}

function slug(text: string, limit = 42): string {
  const clean = text.toLowerCase().replace(/[^a-z0-9]+/gu, '-').replace(/^-+|-+$/gu, '')
  return (clean === '' ? 'procedure' : clean).slice(0, limit).replace(/-+$/u, '')
}

/**
 * SQLite-backed lazy role playbook store. Connections open per operation so
 * long-lived Mice sessions never retain file handles; built-ins seed once.
 */
export class RoleProcedureStore {
  private readonly now: () => number
  private readonly pruneAfterDays: number

  constructor(private readonly databasePath: string, options: RoleProcedureStoreOptions = {}) {
    this.now = options.now ?? (() => Date.now())
    this.pruneAfterDays = options.pruneAfterDays ?? 30
  }

  private async open(): Promise<DatabaseSync> {
    if (this.databasePath !== ':memory:') await mkdir(dirname(this.databasePath), { recursive: true, mode: 0o700 })
    installSqliteWarningGuard()
    const { DatabaseSync: Database } = await import('node:sqlite')
    const db = new Database(this.databasePath)
    db.exec(`
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS role_procedures (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        role TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT NOT NULL,
        when_to_use TEXT NOT NULL,
        when_not_to_use TEXT NOT NULL,
        preconditions TEXT NOT NULL,
        steps TEXT NOT NULL,
        repair_on_failure TEXT NOT NULL,
        verification TEXT NOT NULL,
        examples TEXT NOT NULL DEFAULT '',
        version INTEGER NOT NULL DEFAULT 1,
        status TEXT NOT NULL DEFAULT 'candidate',
        success_count INTEGER NOT NULL DEFAULT 0,
        failure_count INTEGER NOT NULL DEFAULT 0,
        source_session TEXT,
        eval_passed INTEGER NOT NULL DEFAULT 0,
        eval_score REAL,
        eval_baseline REAL,
        eval_notes TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        last_used_at INTEGER,
        UNIQUE(role, name)
      );
      CREATE INDEX IF NOT EXISTS role_procedures_role_idx ON role_procedures(role, status);
      CREATE TABLE IF NOT EXISTS role_procedures_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `)
    await this.seedBuiltins(db)
    return db
  }

  private async close(db: DatabaseSync): Promise<void> {
    try {
      db.close()
    } catch (_alreadyClosed) {
      // Closing an already-closed SQLite handle is harmless cleanup.
    }
  }

  private async seedBuiltins(db: DatabaseSync): Promise<void> {
    const current = db.prepare('SELECT value FROM role_procedures_meta WHERE key = ?').get('builtin_version') as { value?: string } | undefined
    if (current?.value === SEED_VERSION) return
    const now = this.now()
    for (const seed of BUILTIN_ROLE_PROCEDURES) {
      const existing = coerceRow(db.prepare('SELECT * FROM role_procedures WHERE role = ? AND name = ?').get(seed.role, seed.name))
      if (existing !== undefined) {
        db.prepare(`
          UPDATE role_procedures SET description = ?, when_to_use = ?, when_not_to_use = ?, preconditions = ?,
            steps = ?, repair_on_failure = ?, verification = ?, examples = ?, version = ?, updated_at = ?
          WHERE id = ?
        `).run(seed.description, seed.whenToUse, seed.whenNotToUse, seed.preconditions, seed.steps,
          seed.repairOnFailure, seed.verification, seed.examples ?? '', seed.version ?? 1, now, existing.id)
      } else {
        db.prepare(`
          INSERT INTO role_procedures(role, name, description, when_to_use, when_not_to_use, preconditions,
            steps, repair_on_failure, verification, examples, version, status, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'promoted', ?, ?)
        `).run(seed.role, seed.name, seed.description, seed.whenToUse, seed.whenNotToUse, seed.preconditions,
          seed.steps, seed.repairOnFailure, seed.verification, seed.examples ?? '', seed.version ?? 1, now, now)
      }
    }
    db.prepare('INSERT INTO role_procedures_meta(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run('builtin_version', SEED_VERSION)
  }

  /**
   * Retrieve the top matching promoted procedures for one role and task.
   * Candidates and retired procedures are never injected.
   * @param role - child role.
   * @param task - task prompt used for lexical matching.
   * @param limit - maximum procedures, default 3.
   * @returns promoted procedures ordered by relevance, stats, and status.
   */
  async search(role: SubagentRole, task: string, limit = 3): Promise<RoleProcedure[]> {
    const capped = Math.min(3, Math.max(1, limit))
    const db = await this.open()
    try {
      const rows = db.prepare(
        "SELECT * FROM role_procedures WHERE role = ? AND status = 'promoted' ORDER BY updated_at DESC LIMIT 100",
      ).all(role) as Array<Record<string, SQLOutputValue>>
      const procedures = rows.flatMap((row) => {
        const parsed = coerceRow(row)
        return parsed === undefined ? [] : [rowToProcedure(parsed)]
      })
      const scored = procedures
        .map(procedure => ({ procedure, score: scoreProcedure(procedure, task) }))
        .filter(entry => entry.score > 0 || task.trim() === '')
        .sort((left, right) => right.score - left.score
          || right.procedure.successCount - left.procedure.successCount
          || left.procedure.id - right.procedure.id)
      if (scored.length > 0) return scored.slice(0, capped).map(entry => entry.procedure)
      return procedures.slice(0, 1)
    } finally {
      await this.close(db)
    }
  }

  /**
   * Save a new candidate procedure or update an existing candidate with the same role/name.
   * @param input - structured playbook fields; status stays candidate until evaluation.
   * @returns stored candidate with its id and counters.
   */
  async saveCandidate(input: RoleProcedureInput): Promise<RoleProcedure> {
    if (!ROLE_SET.has(input.role)) throw new Error(`role-procedures: unknown role "${String(input.role)}"`)
    const name = input.name.trim()
    if (!/^[a-z0-9][a-z0-9-]{1,63}$/u.test(name)) throw new Error('role-procedures: name must be 2-64 lower-case letters, digits, or hyphens')
    for (const [field, value] of [
      ['description', input.description], ['whenToUse', input.whenToUse], ['whenNotToUse', input.whenNotToUse],
      ['preconditions', input.preconditions], ['steps', input.steps], ['repairOnFailure', input.repairOnFailure],
      ['verification', input.verification],
    ] as const) {
      if (value.trim() === '') throw new Error(`role-procedures: ${field} must not be blank`)
    }
    const now = this.now()
    const db = await this.open()
    try {
      const existing = coerceRow(db.prepare('SELECT * FROM role_procedures WHERE role = ? AND name = ?').get(input.role, name))
      if (existing !== undefined) {
        const nextVersion = existing.version + 1
        db.prepare(`
          UPDATE role_procedures SET description = ?, when_to_use = ?, when_not_to_use = ?, preconditions = ?,
            steps = ?, repair_on_failure = ?, verification = ?, examples = ?, version = ?, updated_at = ?
          WHERE id = ?
        `).run(input.description, input.whenToUse, input.whenNotToUse, input.preconditions, input.steps,
          input.repairOnFailure, input.verification, input.examples ?? '', nextVersion, now, existing.id)
        const updated = coerceRow(db.prepare('SELECT * FROM role_procedures WHERE id = ?').get(existing.id))
        if (updated === undefined) throw new Error(`role-procedures: #${existing.id} vanished after update`)
        return rowToProcedure(updated)
      }
      const result = db.prepare(`
        INSERT INTO role_procedures(role, name, description, when_to_use, when_not_to_use, preconditions,
          steps, repair_on_failure, verification, examples, version, status, source_session, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'candidate', ?, ?, ?)
      `).run(input.role, name, input.description, input.whenToUse, input.whenNotToUse, input.preconditions,
        input.steps, input.repairOnFailure, input.verification, input.examples ?? '', input.sourceSession ?? null, now, now)
      const inserted = coerceRow(db.prepare('SELECT * FROM role_procedures WHERE id = ?').get(Number(result.lastInsertRowid)))
      if (inserted === undefined) throw new Error('role-procedures: candidate vanished after insert')
      return rowToProcedure(inserted)
    } finally {
      await this.close(db)
    }
  }

  /**
   * Distill one successful trace into a candidate with boundary and repair metadata.
   * @param input - role, task, tool sequence, and optional verification/repair notes.
   * @returns candidate procedure, or undefined when the trace is not a useful success.
   */
  async distillTrace(input: RoleTraceInput): Promise<RoleProcedure | undefined> {
    const task = compact(input.task, 200)
    const tools = [...new Set(input.tools.map(tool => tool.trim()).filter(tool => tool !== ''))]
    if (task === '' || tools.length < 2) return undefined
    const hash = createHash('sha256').update(`${input.role}\n${task}\n${tools.join(',')}`).digest('hex').slice(0, 8)
    const name = `${slug(input.title ?? task)}-${hash}`
    const steps = `Checklist distilled from a successful ${input.role} run: ${tools.map((tool, index) => `${String(index + 1)}. ${tool}`).join(' -> ')}. Inspect actual paths and inputs at each step.`
    return await this.saveCandidate({
      role: input.role,
      name,
      description: `Distilled workflow for: ${compact(input.title ?? input.task, 100)}`,
      whenToUse: `Tasks similar to: ${task}`,
      whenNotToUse: 'Do not copy blindly across different repositories, files, tools, or permissions; re-check the current workspace first.',
      preconditions: `Role ${input.role} with the tools used by the original trace available.`,
      steps,
      repairOnFailure: input.repair ?? 'If a tool fails, read the exact error, verify paths/permissions, and change approach; never repeat the same failing call.',
      verification: input.verification ?? 'Verify each claim or edit against tool output before finishing.',
      examples: compact(input.task, 160),
      ...(input.sessionId === undefined ? {} : { sourceSession: input.sessionId }),
    })
  }

  /**
   * Record one completion outcome for a procedure that was injected into a child.
   * @param id - procedure row id.
   * @param success - whether the child completed the task successfully.
   * @returns the updated procedure, or undefined when the row does not exist.
   */
  async recordOutcome(id: number, success: boolean): Promise<RoleProcedure | undefined> {
    if (!Number.isInteger(id) || id <= 0) return undefined
    const now = this.now()
    const db = await this.open()
    try {
      const existing = coerceRow(db.prepare('SELECT * FROM role_procedures WHERE id = ?').get(id))
      if (existing === undefined) return undefined
      const successes = existing.success_count + (success ? 1 : 0)
      const failures = existing.failure_count + (success ? 0 : 1)
      const nextStatus = existing.status === 'candidate' && !success && failures >= 3 && successes === 0
        ? 'retired'
        : existing.status
      db.prepare('UPDATE role_procedures SET success_count = ?, failure_count = ?, status = ?, updated_at = ?, last_used_at = ? WHERE id = ?')
        .run(successes, failures, nextStatus, now, now, id)
      const updated = coerceRow(db.prepare('SELECT * FROM role_procedures WHERE id = ?').get(id))
      return updated === undefined ? undefined : rowToProcedure(updated)
    } finally {
      await this.close(db)
    }
  }

  /**
   * Apply one held-out role eval; a candidate is promoted only when it passes and
   * its score strictly beats the baseline when numeric scores are supplied.
   * @param id - candidate id.
   * @param evaluation - pass/fail, scores, and notes.
   * @returns updated procedure, or undefined when missing.
   */
  async evaluate(id: number, evaluation: RoleProcedureEvaluation): Promise<RoleProcedure | undefined> {
    if (!Number.isInteger(id) || id <= 0) return undefined
    const db = await this.open()
    try {
      const existing = coerceRow(db.prepare('SELECT * FROM role_procedures WHERE id = ?').get(id))
      if (existing === undefined) return undefined
      const improved = evaluation.candidateScore === undefined
        || evaluation.baselineScore === undefined
        || evaluation.candidateScore > evaluation.baselineScore
      const qualifies = evaluation.passed && improved
      const status = existing.status === 'promoted' ? 'promoted' : qualifies ? 'promoted' : 'candidate'
      const now = this.now()
      db.prepare(`
        UPDATE role_procedures SET status = ?, eval_passed = ?, eval_score = ?, eval_baseline = ?, eval_notes = ?, updated_at = ?
        WHERE id = ?
      `).run(status, evaluation.passed ? 1 : 0, evaluation.candidateScore ?? null,
        evaluation.baselineScore ?? null, evaluation.notes ?? null, now, id)
      const updated = coerceRow(db.prepare('SELECT * FROM role_procedures WHERE id = ?').get(id))
      return updated === undefined ? undefined : rowToProcedure(updated)
    } finally {
      await this.close(db)
    }
  }

  /**
   * Delete retired rows older than the prune window and cap candidate/retired noise.
   * @returns number of deleted rows.
   */
  async prune(): Promise<number> {
    const cutoff = this.now() - this.pruneAfterDays * 86_400_000
    const db = await this.open()
    try {
      const stale = db.prepare(
        "SELECT id FROM role_procedures WHERE status = 'retired' AND updated_at < ?",
      ).all(cutoff) as Array<{ id: number }>
      let removed = 0
      for (const row of stale) {
        db.prepare('DELETE FROM role_procedures WHERE id = ?').run(row.id)
        removed += 1
      }
      const excess = db.prepare(`
        SELECT id FROM (
          SELECT id, ROW_NUMBER() OVER (PARTITION BY role ORDER BY updated_at DESC, id DESC) AS position
          FROM role_procedures WHERE status = 'candidate'
        ) WHERE position > 20
      `).all() as Array<{ id: number }>
      for (const row of excess) {
        db.prepare('DELETE FROM role_procedures WHERE id = ?').run(row.id)
        removed += 1
      }
      return removed
    } finally {
      await this.close(db)
    }
  }

  /**
   * List stored procedures, optionally for one role.
   * @param role - optional role filter.
   * @returns all procedures ordered by role and id.
   */
  async list(role?: SubagentRole): Promise<RoleProcedure[]> {
    const db = await this.open()
    try {
      const rows = role === undefined
        ? db.prepare('SELECT * FROM role_procedures ORDER BY role, id').all()
        : db.prepare('SELECT * FROM role_procedures WHERE role = ? ORDER BY id').all(role)
      return (rows as Array<Record<string, SQLOutputValue>>).flatMap((row) => {
        const parsed = coerceRow(row)
        return parsed === undefined ? [] : [rowToProcedure(parsed)]
      })
    } finally {
      await this.close(db)
    }
  }
}

/**
 * Render retrieved role playbooks as one compact prompt block.
 * @param procedures - top matching promoted procedures for the child role.
 * @returns empty string when no procedures were retrieved.
 */
export function renderRoleProcedures(procedures: readonly RoleProcedure[]): string {
  if (procedures.length === 0) return ''
  const blocks = procedures.map((procedure, index) => [
    `### ${String(index + 1)}. ${procedure.name} (v${String(procedure.version)})`,
    `Description: ${procedure.description}`,
    `When to use: ${procedure.whenToUse}`,
    `When not to use: ${procedure.whenNotToUse}`,
    `Preconditions: ${procedure.preconditions}`,
    `Steps: ${procedure.steps}`,
    `Repair on failure: ${procedure.repairOnFailure}`,
    `Verification: ${procedure.verification}`,
    ...(procedure.examples === '' ? [] : [`Example: ${procedure.examples}`]),
  ].join('\n'))
  return `<role_playbooks>\nApply a playbook only when its boundaries match this task; adapt to actual files and evidence.\n${blocks.join('\n\n')}\n</role_playbooks>`
}
