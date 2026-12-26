/**
 * Structural guard for small local models that announce a tool action in
 * prose ("I'll start the subagents…") and then end the turn without calling
 * any tool. At the turn-stopping boundary the guard inspects the last
 * assistant message and steers one corrective continuation so the action is
 * actually performed instead of merely promised.
 * @module @mice-ai/mice-local-tui/action-guard
 */

import type { Context } from '@mice-ai/cordis'
import type { Agent } from '@mice-ai/mice-agent'
import type { SessionEvent } from '@mice-ai/mice-session'
import { createUserMessage } from '@mice-ai/mice-llm'
import { extractTextContent } from '@mice-ai/mice-llm/message'
import { isVerificationCommand } from './test-feedback.ts'
import type { RepoMap } from './repo-map.ts'
import { classifyTask } from './task-classifier.ts'
import type { TaskClassification } from './task-classifier.ts'

declare module '@mice-ai/mice-llm' {
  interface MessageSourceMap {
    'mice-action-guard': { kind: 'mice-action-guard'; form: 'notice'; summary: string }
  }
}

/** Maximum corrective continuations per turn to prevent runaway prompt loops. */
const MAX_NUDGES_PER_TURN = 1

/** First-person future-action phrases that promise imminent work. */
const PROMISE_PATTERN = new RegExp(
  String.raw`\b(?:i(?:'ll| will| am going to|'m going to)|let me\b(?!\s+know\b)|`
  + String.raw`next,?\s+i(?:'ll| will)|first,?\s+i(?:'ll| will))\b`,
  'iu',
)

/** Executable action verbs; "wait" is deliberately absent so waiting turns close normally. */
const ACTION_PATTERN = new RegExp(
  String.raw`\b(?:start|call|run|create|write|edit|read|open|inspect|check|search|find|build|fix|update|use|`
  + String.raw`execute|test|review|analy[sz]e|explore|apply|make|launch|invoke|install|delete|remove|add|change|`
  + String.raw`modify|list|look\s+(?:up|at|through|into)|try)\b`,
  'iu',
)

const ACTION_REMINDER = 'You announced an action but did not call a tool. Do not only describe future work. '
  + 'If a tool can perform it now, call the appropriate tool immediately; otherwise answer directly '
  + 'without promising an action you did not take.'

const EVIDENCE_REMINDER = 'This question is about the current workspace. Do not guess from the folder name or path: '
  + 'inspect the actual files and nested folders with glob, grep, or read (or bash ls) first, '
  + 'then answer from what you found with concrete paths.'

const WORKSPACE_QUESTION = new RegExp(
  String.raw`\b(?:this|current|the)\s+`
  + String.raw`(?:project|repo|repository|codebase|workspace|folder|directory|app|site|website)\b`
  + String.raw`|\bwhat(?:'s|\s+is)\s+(?:in\s+)?here\b`,
  'iu',
)

const CODE_FILE = new RegExp(
  String.raw`\.(?:c|cc|cpp|cxx|h|hpp|cs|java|kt|kts|js|jsx|mjs|cjs|ts|tsx|mts|cts|py|rb|go|rs|swift|`
  + String.raw`php|scala|lua|dart|vue|svelte|html?|css|scss|sass|less|sql|sh|bash|zsh|json)$`,
  'iu',
)

const CURRENT_FACTS = new RegExp(
  String.raw`\b(?:latest|today'?s?\s+(?:news|price|weather|release|score|version)|right\s+now|currently|`
  + String.raw`current\s+(?:version|release|price|weather|news|score|rate|status|events?|president|ceo)|`
  + String.raw`news|weather|stock\s+price|exchange\s+rate|who\s+won|recent\s+release|as\s+of\s+(?:20\d{2}|now))\b`,
  'iu',
)

const EXTERNAL_URL = /https?:\/\/(?!(?:localhost|127\.0\.0\.1)(?::|\/|$))[^\s)\]>]+/iu

const BLOCKED_RESULT = new RegExp(
  String.raw`(?:permission\s+denied|access\s+denied|not\s+permitted|approval|denied|blocked|read-only|`
  + String.raw`sandbox|EACCES|EPERM|requires?\s+permission|not\s+allowed)`,
  'iu',
)

const BLOCKED_ACKNOWLEDGEMENT = new RegExp(
  String.raw`(?:permission|denied|blocked|approval|sandbox|read-only|not\s+allowed|unable|cannot|couldn't|`
  + String.raw`restricted|forbidden)`,
  'iu',
)

function delegationReminder(classification: TaskClassification, readOnly: boolean): string {
  const plan = classification.plan
  if (plan === null || plan.count === 0) return ''
  const assignments = plan.assignments
    .map((item, index) => `${String(index + 1)}) ${item.role} — ${item.focus}`)
    .join(' ')
  const countLabel = `${String(plan.count)} subagent${plan.count === 1 ? '' : 's'}`
  const header = `Task classified as ${classification.category} (${classification.difficulty}; delegation ${classification.delegation}: ${countLabel}). `
    + `Call the \`subagents\` tool now in ONE call with these self-contained tasks: ${assignments}`
  const writeNote = readOnly
    ? ' This request asks for findings, not edits: do not modify workspace files unless the user explicitly asks for changes.'
    : ''
  const parentNote = plan.parentNote === '' ? '' : ` ${plan.parentNote}`
  const close = ' Do not ask the user to name subagents or prescribe a count. End your turn with a brief status after launching them, then collect the completion notices and answer from their findings.'
  return `${header}${parentNote}${writeNote}${close}`
}

const VERIFY_EDIT_REMINDER = 'You edited code this turn but did not run a check, test, build, lint, or typecheck after the last edit. '
  + 'Run the relevant verification now with bash (use the project check command from repo_map/package.json/go.mod/Cargo.toml/pyproject.toml/Makefile, '
  + 'or a focused test) or explicitly state why it could not run; do not only describe future work.'

const MIDTURN_VERIFY_REMINDER = 'You have edited code files but have not run a test, build, lint, or typecheck since the edits. '
  + 'Run the relevant verification command now with bash (use the Project profile check command, or a focused test) before making more edits or finishing. '
  + 'Fix failures before continuing.'
const MIDTURN_VERIFY_EDIT_THRESHOLD = 2
const MIDTURN_VERIFY_MAX_NUDGES = 2

const WEB_FACT_REMINDER = 'The request involves current external facts or a URL. Call web_search (or web_fetch for a supplied URL) now instead of answering from memory; '
  + 'check the latest time-context date before interpreting schedules or relative dates, prefer facts already present in search results over repeated page fetches, cite the source URL and date, and state the access limitation if it fails.'

const BLOCKED_REMINDER = 'A tool or operation was blocked by permissions, policy, or a sandbox. Say explicitly what was blocked and why, and what the user can change (for example /permission), instead of implying it succeeded.'

const DOCUMENT_ARTIFACT = new RegExp(
  String.raw`\b(?:pdf|docx?|word(?:\s+document)?|powerpoint|pptx?|excel|xlsx?|spreadsheets?|workbooks?|`
  + String.raw`resumes?|résumés?|cv|slides?|decks?|presentations?|office\s+(?:file|document)s?|rtf|odt|odp|ods)\b`
  + String.raw`|\.(?:pdf|docx?|pptx?|xlsx?|odt|odp|ods|rtf)\b`,
  'iu',
)

const VISUAL_TARGET = new RegExp(
  String.raw`\b(?:ui|ux|page|website|webpage|web\s+page|dashboard|css|html|frontend|front-end|interface|`
  + String.raw`landing\s+page|theme|template|poster|flyer|graphic|image|logo|appearance|layout|slides?|deck|`
  + String.raw`resume|résumé|document|report|form|presentation)\b`,
  'iu',
)

const DESIGN_INTENT = new RegExp(
  String.raw`\b(?:design|redesign|styling|style|styled|layout|appearance|fonts?|typography|formatting|formatted|`
  + String.raw`format|theme|template|visual(?:ly)?|screenshot|render(?:ed|ing)?|preserve|retain|same|match|`
  + String.raw`compare|verify|check|inspect|look|polish|spacing|alignment|columns?)\b`,
  'iu',
)

const VISUAL_CONVERSION_TARGET = new RegExp(
  String.raw`\bconvert\b[\s\S]{0,100}\b(?:word(?:\s+document)?|docx|powerpoint|pptx|excel|xlsx|pdf|html|`
  + String.raw`slides?|deck|presentation)\b`,
  'iu',
)

const VISUAL_CHANGE_FILE = new RegExp(
  String.raw`\.(?:pdf|docx?|pptx?|xlsx?|odt|odp|ods|rtf|html?|css|scss|sass|less|svg|mdx?|tsx|jsx|vue|svelte|`
  + String.raw`png|jpe?g|webp|gif)$`,
  'iu',
)
const VISUAL_FORMATS = new Set([
  'pdf', 'doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx', 'odt', 'odp', 'ods', 'rtf', 'html', 'htm', 'css', 'svg',
])
const VISUAL_FILE_REF = /\.(?:pdf|docx?|pptx?|xlsx?|odt|odp|ods|rtf|html?|css|svg)\b/iu
const VISUAL_SHELL_WRITE = new RegExp(
  String.raw`\b(?:cp|mv|install|pandoc|soffice|libreoffice|textutil|python3?|node)\b`
  + String.raw`|>{1,2}\s*\S+\.(?:pdf|docx?|pptx?|xlsx?|html?|css|svg)\b`,
  'iu',
)

const VISUAL_LIMITATION_ACK = new RegExp(
  String.raw`\b(?:could\s+not|couldn't|unable\s+to|not\s+able\s+to|cannot|can't|did\s+not|didn't|was\s+not\s+able\s+to)\b`
  + String.raw`[\s\S]{0,60}\b(?:render|rendered|inspect|view|compare|verify|preview|visually|screenshot|read)\b`
  + String.raw`|\b(?:visual|render|rendered|screenshot|image)\s+(?:verification|inspection|check|comparison)\s+(?:was|is)\s+not\b`,
  'iu',
)

const READ_ONLY_ANALYSIS = new RegExp(
  String.raw`\b(?:what\s+do\s+you\s+think|what\s+are\s+my\s+chances|how\s+likely|chances?\s+(?:of|are)|`
  + String.raw`likelihood|based\s+(?:off|on)|assess|evaluate|rate\s+(?:my|this)|review|audit|analy[sz]e|`
  + String.raw`summarize|explain|tell\s+me|should\s+i|is\s+(?:my|this|it)|how\s+can\s+i|what\s+should|`
  + String.raw`find\s+(?:any\s+)?(?:issues?|problems?|bugs?)|check\s+(?:my|this|the)|read\s+(?:my|this|the)|`
  + String.raw`make\s+sure|matches?\s+(?:the\s+)?(?:source|style|design|original))\b`,
  'iu',
)

const MUTATION_REQUEST = new RegExp(
  String.raw`\b(?:convert|edit|change|modify|update|create|write|fix|build|implement|add|remove|delete|rewrite|`
  + String.raw`reformat|format|redesign|restyle|install|uninstall|download|generate|save|export|overwrite|`
  + String.raw`replace|patch|refactor|copy|move|rename|improve|simplify|optimize|migrate|upgrade|downgrade|`
  + String.raw`make(?!\s+sure)\b)`,
  'iu',
)
const NEGATED_MUTATION = new RegExp(
  String.raw`\b(?:do\s+not|don't|never|without)\s+`
  + String.raw`(?:edit|change|modify|write|create|convert|install|delete|remove)\w*`,
  'giu',
)

const PACKAGE_INSTALL = new RegExp(
  String.raw`(?:^|[;&|]\s*|\bsudo\s+)(?:pip3?|pipx|uv\s+pip)\s+install\b|`
  + String.raw`\bpython\d?(?:\.\d+)?\s+-m\s+pip\s+install\b|`
  + String.raw`\b(?:npm|pnpm|yarn|bun)\s+(?:install|i|add)\b|`
  + String.raw`\bnpx\s+(?:playwright|playwright-core)\s+install\b|`
  + String.raw`\b(?:brew|apt-get|apt|dnf|yum|pacman|apk)\s+(?:install|add)\b|`
  + String.raw`\buv\s+(?:add|sync|pip\s+install)\b|`
  + String.raw`\bcargo\s+install\b|\bgem\s+install\b|\bgo\s+install\b`,
  'iu',
)
const EXPLICIT_INSTALL_REQUEST = new RegExp(
  String.raw`\b(?:install|add|download)\b[\s\S]{0,80}\b(?:packages?|libraries|dependenc(?:y|ies)|pip3?|`
  + String.raw`python-docx|pypdf|pdf2docx|libreoffice|npm|pnpm|brew)\b`,
  'iu',
)
const MUTATING_SHELL = new RegExp(
  String.raw`\b(?:cp|mv|rm|rmdir|mkdir|touch|tee|dd|truncate|chmod|chown|ln|rsync|unzip|zip|tar|pandoc|soffice|`
  + String.raw`libreoffice|unoconv|pdftohtml|pdftoppm|img2pdf|textutil|osascript|convert|magick|wget)\b|`
  + String.raw`\bcurl\s+[^|;&]*\s-(?:o|O)\b|\bsed\s+-i\b|\bperl\s+-[a-z]*i\b|`
  + String.raw`(?:^|[^0-9&])>{1,2}\s*(?![&\d]|\/dev\/null\b)\S`,
  'iu',
)
const SCRIPT_WRITE = new RegExp(
  String.raw`\b(?:python\d?|node)\b[\s\S]*(?:open\s*\([^)]*['"](?:w|a|x|wb|ab)|writeFile|write_text|`
  + String.raw`save\s*\(|shutil\.|os\.rename|os\.remove|subprocess)`,
  'iu',
)
const READ_ONLY_DENIED_TOOLS = new Set([
  'write', 'edit', 'apply_patch', 'convert_document', 'document_convert', 'document_recalculate',
  'add_mcp_server', 'serve_http', 'schedule_create', 'schedule_edit',
])
const READ_ONLY_REMINDER = 'This request is informational/read-only. Answer, analyze, or advise without creating, converting, editing, deleting, or installing anything. Read existing files in place with `read_document` (PDF/DOCX/TXT/MD/HTML/RTF), `read`, `glob`, `grep`, `project_search`, or web tools. Do not call write/edit/convert_document/document_convert or run install/format commands unless the user explicitly asks to change or create files.'
const PACKAGE_INSTALL_DENIAL = 'Package installation is blocked by Mice policy: do not run pip/npm/brew/apt installs automatically. Use existing local tools or ask the user to install missing packages manually.'
const READ_ONLY_TOOL_DENIAL = 'This turn is an informational/read-only request, so file-changing actions are blocked. Inspect existing files in place with read_document, read, glob, grep, project_search, or web tools; do not convert, edit, write, delete, or install anything unless the user explicitly asks for a change.'

interface PromptState {
  readonly prompt: string
  readonly readOnly: boolean
}

function isReadOnlyPrompt(prompt: string): boolean {
  const stripped = prompt.replace(NEGATED_MUTATION, ' ')
  if (MUTATION_REQUEST.test(stripped)) return false
  return READ_ONLY_ANALYSIS.test(prompt) || prompt.trim().endsWith('?')
}

function commandFromToolArgs(args: unknown): string {
  if (typeof args !== 'object' || args === null) return ''
  const command = (args as Record<string, unknown>).command
  return typeof command === 'string' ? command : ''
}

function isMutatingShellCommand(command: string): boolean {
  return MUTATING_SHELL.test(command) || SCRIPT_WRITE.test(command)
}

function toolSafetyDenial(name: string, args: unknown, state: PromptState | undefined): string | undefined {
  if (name === 'bash') {
    const command = commandFromToolArgs(args)
    if (command !== '') {
      if (PACKAGE_INSTALL.test(command) && !(state !== undefined && EXPLICIT_INSTALL_REQUEST.test(state.prompt))) {
        return PACKAGE_INSTALL_DENIAL
      }
      if (state?.readOnly === true && isMutatingShellCommand(command)) return READ_ONLY_TOOL_DENIAL
    }
  }
  if (state?.readOnly === true && READ_ONLY_DENIED_TOOLS.has(name)) return READ_ONLY_TOOL_DENIAL
  return undefined
}

const MAX_VISUAL_FEEDBACK = 4

function visualFeedbackReminder(iteration: number): string {
  if (iteration >= MAX_VISUAL_FEEDBACK) {
    return 'Visual feedback check (limit reached): inspect the latest rendered image(s), compare with the source/target, and either make one final critical fix or finish. State what matched and any remaining visual limitations; do not exceed further render cycles.'
  }
  return `Visual feedback check (${String(iteration)}/${String(MAX_VISUAL_FEEDBACK)}): inspect the rendered image(s) just returned and judge your progress. If further conversion or editing work is still needed, continue. If this is the result, ask yourself: is it good enough to finish, or does it need another iteration? Compare layout, fonts, spacing, alignment, colors, and content against the source/target. If issues remain, fix them and render again; if it is good enough, finish with a concise summary of what you visually confirmed and any remaining limitations. If the image cannot be inspected, say so plainly.`
}

const VISUAL_VERIFY_REMINDER = 'This is a visual/design or document-formatting task. Before finishing, render and visually inspect the actual output: load the office skill and call document_render on the output pages/slides/sheets, or for UI/web call browser_screenshot then read_image. Compare layout, fonts, spacing, alignment, colors, and content against the source; never claim style or design is preserved or verified without inspecting a rendered result. If vision or a renderer is unavailable, say exactly what could not be visually verified and why. If you also changed code, run its relevant checks or tests too.'

function isVisualTask(prompt: string): boolean {
  if (DOCUMENT_ARTIFACT.test(prompt)) {
    return DESIGN_INTENT.test(prompt) || VISUAL_CONVERSION_TARGET.test(prompt)
  }
  return VISUAL_TARGET.test(prompt) && DESIGN_INTENT.test(prompt)
}

function extensionOf(path: string): string {
  const match = /\.([a-z0-9]+)$/iu.exec(path.trim())
  return match?.[1]?.toLowerCase() ?? ''
}

interface VisualTurnState {
  readonly lastChange: number
  readonly lastEvidence: number
  readonly hasEvidence: boolean
}

function visualTurnState(agent: Agent, turn: number): VisualTurnState {
  const events = turnEvents(agent, turn)
  const failedCalls = new Set<string>()
  for (const event of events) {
    if (event.type !== 'tool/result' || event.data.message.isError !== true) continue
    failedCalls.add(String(event.data.message.toolCallId))
  }
  let lastChange = -1
  let lastEvidence = -1
  let hasEvidence = false
  for (const [index, event] of events.entries()) {
    if (event.type !== 'tool/call' || failedCalls.has(String(event.data.callId))) continue
    const name = event.data.name
    const args = parseToolArguments(event.data.arguments) ?? {}
    if (name === 'write' || name === 'edit') {
      const path = typeof args.file_path === 'string' ? args.file_path : typeof args.path === 'string' ? args.path : ''
      if (VISUAL_CHANGE_FILE.test(path)) lastChange = index
    } else if (name === 'convert_document') {
      const format = typeof args.format === 'string' ? args.format.toLowerCase() : ''
      const output = typeof args.output === 'string' ? args.output : ''
      const input = typeof args.input === 'string' ? args.input : ''
      const target = format !== '' ? format : extensionOf(output) || 'md'
      if (VISUAL_FORMATS.has(target) || VISUAL_FORMATS.has(extensionOf(input))) lastChange = index
    } else if (name === 'document_convert') {
      lastChange = index
    } else if (name === 'bash') {
      const command = typeof args.command === 'string' ? args.command : ''
      if (command !== '' && VISUAL_FILE_REF.test(command) && VISUAL_SHELL_WRITE.test(command)) lastChange = index
    } else if (name === 'document_render' || name === 'read_image') {
      lastEvidence = index
      hasEvidence = true
    }
  }
  return { lastChange, lastEvidence, hasEvidence }
}

function visualVerificationMissing(agent: Agent, turn: number, prompt: string): boolean {
  if (!isVisualTask(prompt)) return false
  const state = visualTurnState(agent, turn)
  if (state.lastChange >= 0) return !(state.hasEvidence && state.lastEvidence > state.lastChange)
  return !state.hasEvidence
}

/**
 * Detect a sentence that promises an executable action.
 * @param text - assistant prose from the step that ended the turn.
 * @returns the first matching sentence, or undefined when no promise is present.
 */
export function promisedActionText(text: string): string | undefined {
  for (const raw of text.split(/(?<=[.!?])\s+|\r?\n+/u)) {
    const sentence = raw.trim()
    if (sentence === '' || sentence.endsWith('?')) continue
    if (PROMISE_PATTERN.test(sentence) && ACTION_PATTERN.test(sentence)) return sentence
  }
  return undefined
}

function latestPromisedAction(agent: Agent, turn: number): string | undefined {
  // oxlint-disable-next-line typescript/no-deprecated -- Existing Mice guard reads live turn history; projection migration deferred.
  const events = agent.session.snapshotEvents()
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]
    if (event?.type !== 'assistant/message' || event.data.turn !== turn) continue
    if (event.data.message.content.some(block => block.type === 'tool-call')) return undefined
    return promisedActionText(extractTextContent(event.data.message.content, { separator: ' ' }))
  }
  return undefined
}

/** Return the latest human prompt text in one turn, when present. */
function latestUserPrompt(agent: Agent, turn: number): string | undefined {
  // oxlint-disable-next-line typescript/no-deprecated -- Existing Mice guard reads live turn history; projection migration deferred.
  const events = agent.session.snapshotEvents()
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]
    if (event?.type === 'turn/start' && event.data.turn === turn) return undefined
    if (event?.type !== 'user/message' || event.data.source.kind !== 'user') continue
    return extractTextContent(event.data.content, { separator: ' ' })
  }
  return undefined
}

/** Return the latest human or delegated task prompt in one turn, when present. */
function latestTaskPrompt(agent: Agent, turn: number): string | undefined {
  // oxlint-disable-next-line typescript/no-deprecated -- Existing Mice guard reads live turn history; projection migration deferred.
  const events = agent.session.snapshotEvents()
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]
    if (event?.type === 'turn/start' && event.data.turn === turn) return undefined
    if (event?.type !== 'user/message') continue
    const kind = event.data.source.kind
    if (kind !== 'user' && kind !== 'agent-message') continue
    return extractTextContent(event.data.content, { separator: ' ' })
  }
  return undefined
}

/** Whether the turn already executed at least one tool call. */
function turnCalledTool(agent: Agent, turn: number): boolean {
  // oxlint-disable-next-line typescript/no-deprecated -- Existing Mice guard reads live turn history; projection migration deferred.
  return agent.session.snapshotEvents().some(event => event.type === 'tool/call' && event.data.turn === turn)
}

/** Whether the turn already called the subagents tool. */
function turnCalledSubagent(agent: Agent, turn: number): boolean {
  return turnEvents(agent, turn).some(event => event.type === 'tool/call'
    && event.data.turn === turn && event.data.name === 'subagents')
}

/** Return the events from the start of one turn through the current point. */
function turnEvents(agent: Agent, turn: number): readonly SessionEvent[] {
  // oxlint-disable-next-line typescript/no-deprecated -- Existing Mice guard reads live turn history; projection migration deferred.
  const events = agent.session.snapshotEvents()
  let start = -1
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]
    if (event?.type === 'turn/start' && event.data.turn === turn) {
      start = index
      break
    }
  }
  return start < 0 ? events : events.slice(start)
}

function parseToolArguments(raw: string): Record<string, unknown> | undefined {
  try {
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return undefined
    return parsed as Record<string, unknown>
  } catch (_invalidArguments) {
    return undefined
  }
}

function toolArgumentRecord(raw: unknown): Record<string, unknown> | undefined {
  if (typeof raw === 'object' && raw !== null && !Array.isArray(raw)) return raw as Record<string, unknown>
  return typeof raw === 'string' ? parseToolArguments(raw) : undefined
}

function editedCodeWithoutCheck(agent: Agent, turn: number): boolean {
  const events = turnEvents(agent, turn)
  const failedCalls = new Set<string>()
  for (const event of events) {
    if (event.type !== 'tool/result' || event.data.message.isError !== true) continue
    const callId = String(event.data.message.toolCallId)
    if (callId !== '') failedCalls.add(callId)
  }
  let lastEdit = -1
  let lastCheck = -1
  for (const [index, event] of events.entries()) {
    if (event.type !== 'tool/call') continue
    if (event.data.name === 'write' || event.data.name === 'edit') {
      if (failedCalls.has(String(event.data.callId))) continue
      const args = parseToolArguments(event.data.arguments)
      const path = typeof args?.file_path === 'string' ? args.file_path : typeof args?.path === 'string' ? args.path : ''
      if (path !== '' && CODE_FILE.test(path)) lastEdit = index
    } else if (event.data.name === 'bash') {
      const args = parseToolArguments(event.data.arguments)
      const command = typeof args?.command === 'string' ? args.command : ''
      if (command !== '' && isVerificationCommand(command)) lastCheck = index
    }
  }
  return lastEdit >= 0 && lastCheck < lastEdit
}

function calledWebTool(agent: Agent, turn: number): boolean {
  return turnEvents(agent, turn).some(event => event.type === 'tool/call'
    && (event.data.name === 'web_search' || event.data.name === 'web_fetch' || event.data.name === 'browser_navigate'))
}

function latestAssistantText(agent: Agent, turn: number): string {
  const events = turnEvents(agent, turn)
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]
    if (event?.type !== 'assistant/message' || event.data.turn !== turn) continue
    const text = extractTextContent(event.data.message.content, { separator: ' ' }).trim()
    if (text !== '') return text
  }
  return ''
}

function blockedWithoutExplanation(agent: Agent, turn: number): boolean {
  const blocked = turnEvents(agent, turn).some((event) => {
    if (event.type !== 'tool/result') return false
    const code = event.data.error?.code ?? ''
    const reason = event.data.error?.reason ?? ''
    const text = extractTextContent(event.data.message.content, { separator: ' ' })
    return BLOCKED_RESULT.test(`${code} ${reason} ${text}`)
  })
  return blocked && !BLOCKED_ACKNOWLEDGEMENT.test(latestAssistantText(agent, turn))
}

/** Optional context services used by the Mice action guard. */
export interface ActionGuardOptions {
  /** Repository map service used to inject a small task-focused map on step one. */
  readonly repoMap?: RepoMap | undefined
  /** Token budget for the proactive step-one repository map; defaults to 380. */
  readonly initialRepoMapTokens?: number | undefined
  /** Whether deep tasks should proactively steer to the Mice `subagents` tool; defaults to true. */
  readonly autoDelegation?: boolean | undefined
}

const INITIAL_REPO_MAP_HINT = new RegExp(
  String.raw`\b(?:code|bug|fix|implement|add|feature|support|extend|create|update|change|remove|optimize|migrate|`
  + String.raw`test|build|lint|refactor|function|class|module|component|error|typecheck|parser|api|file|repo|`
  + String.raw`repository|project|workspace|readme|docs?|package|library|cli|command)\b`,
  'iu',
)

/**
 * Install the turn-stopping guards that keep small models honest: one steers
 * announced-but-uncalled actions, the other forces workspace inspection
 * before answering a question about the current project or folders.
 * @param ctx - context carrying Agent loop events; disposal removes the listener.
 * @param options - optional repository map service for a bounded step-one orienting context.
 * @returns disposer for the guard listener.
 */
export function installActionGuard(ctx: Context, options: ActionGuardOptions = {}): () => void {
  const nudged = new WeakMap<Agent, { readonly turn: number; readonly count: number }>()
  const preStepped = new WeakMap<Agent, number>()
  const promptStates = new WeakMap<Agent, PromptState>()
  const visualFeedbackCounts = new WeakMap<Agent, number>()
  const editVerificationStates = new WeakMap<Agent, { edits: number; nudges: number }>()
  const autoDelegation = options.autoDelegation !== false
  const stopPreStep = ctx.on('agent/pre-step', async (payload, next) => {
    const decision = await next()
    if (decision.kind === 'reject' || payload.signal.aborted) return decision
    const { agent, turn, step } = payload
    const prompt = decision.messages
      .filter(message => message.source.kind === 'user' || message.source.kind === 'agent-message')
      .map(message => extractTextContent(message.content, { separator: ' ' }))
      .join(' ')
      .trim()
    if (prompt !== '') {
      promptStates.set(agent, { prompt, readOnly: isReadOnlyPrompt(prompt) })
      visualFeedbackCounts.delete(agent)
    }
    if (step === 1) editVerificationStates.delete(agent)
    if (step !== 1) return decision
    const classification = prompt === '' ? undefined : classifyTask(prompt)
    const deep = autoDelegation && classification?.plan !== null && classification?.plan !== undefined
    const readOnly = promptStates.get(agent)?.readOnly === true
    const extra: ReturnType<typeof createUserMessage>[] = readOnly && !deep
      ? [createUserMessage({
        content: [{ type: 'text', text: READ_ONLY_REMINDER }],
        source: { kind: 'mice-action-guard', form: 'notice', summary: 'read-only informational request' },
      })]
      : []
    if (options.repoMap !== undefined && prompt !== '' && INITIAL_REPO_MAP_HINT.test(prompt)) {
      const cwd = agent.session.header.cwd
      if (cwd !== undefined) {
        let map: Awaited<ReturnType<RepoMap['map']>> | undefined
        try {
          map = await options.repoMap.map(cwd, prompt, { maxTokens: options.initialRepoMapTokens ?? 380 })
        } catch (_repoMapUnavailable) {
          // Repository mapping is optional context; failures must never block the turn.
        }
        if (map !== undefined && map.symbolsTotal > 0 && map.filesIncluded > 0) {
          extra.push(createUserMessage({
            content: [{ type: 'text', text: map.text }],
            source: { kind: 'mice-action-guard', form: 'notice', summary: 'repository map' },
          }))
        }
      }
    }
    if (!deep) {
      return extra.length === 0 ? decision : { ...decision, messages: [...decision.messages, ...extra] }
    }
    if (agent.session.header.origin === 'subagent' || (agent.session.header.delegationDepth ?? 0) > 0) return decision
    if (preStepped.get(agent) === turn) return extra.length === 0 ? decision : { ...decision, messages: [...decision.messages, ...extra] }
    if (classification === undefined || classification.plan === null) {
      return extra.length === 0 ? decision : { ...decision, messages: [...decision.messages, ...extra] }
    }
    preStepped.set(agent, turn)
    return {
      ...decision,
      messages: [
        ...decision.messages,
        ...extra,
        createUserMessage({
          content: [{ type: 'text', text: delegationReminder(classification, readOnly) }],
          source: { kind: 'mice-action-guard', form: 'notice', summary: 'deep task should use subagents' },
        }),
      ],
    }
  })
  const stopPreTool = ctx.on('tools/pre-execute', async (exec, next) => {
    const state = exec.agent === undefined ? undefined : promptStates.get(exec.agent)
    const denial = toolSafetyDenial(exec.name, exec.arguments, state)
    if (denial !== undefined) return { kind: 'deny' as const, reason: denial }
    if (exec.agent !== undefined && exec.name === 'bash') {
      const command = commandFromToolArgs(exec.arguments)
      if (command !== '' && isVerificationCommand(command)) {
        const editState = editVerificationStates.get(exec.agent)
        if (editState !== undefined) editState.edits = 0
      }
    }
    return next()
  })
  const stopPostTool = ctx.on('tools/post-execute', async (exec, result, next) => {
    const downstream = await next()
    const agent = exec.agent
    if (agent === undefined || result.isError) return downstream
    if (exec.name === 'write' || exec.name === 'edit') {
      const args = toolArgumentRecord(exec.arguments)
      const path = typeof args?.file_path === 'string' ? args.file_path : typeof args?.path === 'string' ? args.path : ''
      if (path === '' || !CODE_FILE.test(path)) return downstream
      const editState = editVerificationStates.get(agent) ?? { edits: 0, nudges: 0 }
      editState.edits += 1
      editVerificationStates.set(agent, editState)
      if (editState.edits < MIDTURN_VERIFY_EDIT_THRESHOLD || editState.nudges >= MIDTURN_VERIFY_MAX_NUDGES) return downstream
      editState.edits = 0
      editState.nudges += 1
      const reminder = createUserMessage({
        content: [{ type: 'text', text: MIDTURN_VERIFY_REMINDER }],
        source: { kind: 'mice-action-guard', form: 'notice', summary: 'verification needed after edits' },
      })
      return {
        ...downstream,
        additionalContexts: [...(downstream.additionalContexts ?? []), reminder],
      }
    }
    if (exec.name !== 'document_render' && exec.name !== 'read_image') return downstream
    const state = promptStates.get(agent)
    if (state === undefined || !isVisualTask(state.prompt)) return downstream
    const previous = visualFeedbackCounts.get(agent) ?? 0
    if (previous >= MAX_VISUAL_FEEDBACK) return downstream
    const iteration = previous + 1
    visualFeedbackCounts.set(agent, iteration)
    const checkpoint = createUserMessage({
      content: [{ type: 'text', text: visualFeedbackReminder(iteration) }],
      source: {
        kind: 'mice-action-guard',
        form: 'notice',
        summary: `visual feedback checkpoint ${String(iteration)}/${String(MAX_VISUAL_FEEDBACK)}`,
      },
    })
    return {
      ...downstream,
      additionalContexts: [...(downstream.additionalContexts ?? []), checkpoint],
    }
  })
  const stopTurnStopping = ctx.on('agent/turn-stopping', ({ agent, turn }) => {
    const state = nudged.get(agent)
    const count = state?.turn === turn ? state.count : 0
    if (count >= MAX_NUDGES_PER_TURN) return
    const promised = latestPromisedAction(agent, turn)
    const prompt = latestUserPrompt(agent, turn) ?? ''
    const taskPrompt = latestTaskPrompt(agent, turn) ?? prompt
    const storedPrompt = promptStates.get(agent)?.prompt ?? ''
    const visualPrompt = taskPrompt !== '' ? taskPrompt : storedPrompt
    const classification = prompt === '' ? undefined : classifyTask(prompt)
    const readOnly = promptStates.get(agent)?.readOnly === true || isReadOnlyPrompt(prompt)
    let reminder: { readonly text: string; readonly summary: string } | undefined
    if (promised !== undefined) {
      reminder = { text: ACTION_REMINDER, summary: 'promised action without a tool call' }
    } else if (autoDelegation && !turnCalledSubagent(agent, turn) && classification?.plan !== null && classification?.plan !== undefined) {
      reminder = { text: delegationReminder(classification, readOnly), summary: 'deep task should use subagents' }
    } else if (!turnCalledTool(agent, turn) && WORKSPACE_QUESTION.test(prompt)) {
      reminder = { text: EVIDENCE_REMINDER, summary: 'workspace question answered without inspection' }
    } else if (blockedWithoutExplanation(agent, turn)) {
      reminder = { text: BLOCKED_REMINDER, summary: 'blocked operation not reported' }
    } else if (visualVerificationMissing(agent, turn, visualPrompt)
      && !VISUAL_LIMITATION_ACK.test(latestAssistantText(agent, turn))) {
      reminder = { text: VISUAL_VERIFY_REMINDER, summary: 'visual/design task without visual verification' }
    } else if (editedCodeWithoutCheck(agent, turn)) {
      reminder = { text: VERIFY_EDIT_REMINDER, summary: 'code edit without verification' }
    } else if (!calledWebTool(agent, turn) && (
      (CURRENT_FACTS.test(prompt) && !WORKSPACE_QUESTION.test(prompt)) || EXTERNAL_URL.test(prompt)
    )) {
      reminder = { text: WEB_FACT_REMINDER, summary: 'current facts or URL without web verification' }
    }
    if (reminder === undefined) return
    nudged.set(agent, { turn, count: count + 1 })
    agent.steer(createUserMessage({
      content: [{ type: 'text', text: reminder.text }],
      source: { kind: 'mice-action-guard', form: 'notice', summary: reminder.summary },
    }))
  })
  return () => {
    stopPreStep()
    stopPreTool()
    stopPostTool()
    stopTurnStopping()
  }
}
