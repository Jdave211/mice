/**
 * Structured working-memory slots for the Mice terminal loop. Keeps the active
 * task, current plan, verified checks, recent tool activity, recalled memory,
 * and recent chat snippets in bounded sections that can be injected before a
 * turn and inspected with `/context`.
 * @module @mice-ai/mice-local-tui/context-ram
 */

import type { Session, SessionEvent } from '@mice-ai/mice-session'

/** Character budgets applied per working-memory slot. */
export interface ContextRamBudgets {
  /** Current task summary. */
  readonly task: number
  /** Todo/plan items. */
  readonly plan: number
  /** Verified tool/test outcomes. */
  readonly verified: number
  /** Completed subagent findings summaries. */
  readonly subagents: number
  /** Recent active file/command/tool actions. */
  readonly active: number
  /** Recalled durable memory block. */
  readonly memory: number
  /** Recent user/assistant chat lines. */
  readonly recent: number
  /** Total rendered block cap in characters. */
  readonly total: number
}

/** Default slot budgets sized for small local-model context windows. */
export const DEFAULT_CONTEXT_RAM_BUDGETS: ContextRamBudgets = {
  task: 180,
  plan: 280,
  verified: 220,
  subagents: 800,
  active: 260,
  memory: 900,
  recent: 240,
  total: 2300,
}

interface WorkingMemoryState {
  task: string
  plan: string[]
  verified: string[]
  subagents: string[]
  active: string[]
  memory: string
  recent: string[]
}

/** Snapshot rendered by `/context` for one live session. */
export interface ContextRamSnapshot {
  /** Current task slot. */
  readonly task: string
  /** Current plan items including status markers. */
  readonly plan: readonly string[]
  /** Verified check notes. */
  readonly verified: readonly string[]
  /** Completed subagent findings summaries. */
  readonly subagents: readonly string[]
  /** Recent active tool actions. */
  readonly active: readonly string[]
  /** Recalled memory block. */
  readonly memory: string
  /** Recent conversation lines. */
  readonly recent: readonly string[]
}

function compact(text: string, limit: number): string {
  const normalized = text.replace(/\s+/gu, ' ').trim()
  if (normalized.length <= limit) return normalized
  return `${normalized.slice(0, Math.max(0, limit - 1))}…`
}

function boundedLines(lines: readonly string[], budget: number): string[] {
  const output: string[] = []
  let used = 0
  for (const raw of lines) {
    const line = compact(raw, Math.max(20, budget))
    if (line === '') continue
    if (used + line.length + 1 > budget && output.length > 0) break
    output.push(line)
    used += line.length + 1
  }
  return output
}

function parseArguments(raw: string): Record<string, unknown> | undefined {
  try {
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return undefined
    return parsed as Record<string, unknown>
  } catch (_notJsonArguments) {
    return undefined
  }
}

function toolDetail(name: string, args: Record<string, unknown>): string {
  if (name === 'todo_write') return ''
  for (const key of ['command', 'file_path', 'path', 'pattern', 'query', 'url', 'queries']) {
    const value = args[key]
    if (typeof value === 'string' && value.trim() !== '') return compact(value, 90)
    if (Array.isArray(value)) {
      const joined = value.filter(entry => typeof entry === 'string').join('; ')
      if (joined !== '') return compact(joined, 90)
    }
  }
  return ''
}

function todoLines(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  const items: string[] = []
  for (const item of value) {
    if (typeof item !== 'object' || item === null) continue
    const record = item as Record<string, unknown>
    if (typeof record.content !== 'string') continue
    let status = '[ ]'
    if (record.status === 'completed') status = '[x]'
    else if (record.status === 'in_progress') status = '[~]'
    items.push(`${status} ${compact(record.content, 100)}`)
  }
  return items
}

/** Context RAM state machine for one live Mice session. */
export class ContextRam {
  private readonly budgets: ContextRamBudgets
  private state: WorkingMemoryState = { task: '', plan: [], verified: [], subagents: [], active: [], memory: '', recent: [] }

  constructor(budgets: Partial<ContextRamBudgets> = {}) {
    this.budgets = { ...DEFAULT_CONTEXT_RAM_BUDGETS, ...budgets }
  }

  /**
   * Replace the current task slot with the latest user request.
   * @param text - latest user request text.
   */
  setTask(text: string): void {
    this.state.task = compact(text, this.budgets.task)
  }

  /**
   * Replace the recalled memory slot from a `<memory_context>` block.
   * @param memoryContext - rendered memory context block.
   */
  setMemory(memoryContext: string): void {
    const stripped = memoryContext
      .replace(/<\/?memory_context>/gu, '')
      .split(/\r?\n/u)
      .map(line => line.trim())
      .filter(line => line !== '')
      .map(line => line.replace(/^- /u, ''))
      .join(' | ')
    this.state.memory = compact(stripped, this.budgets.memory)
  }

  /**
   * Record a model tool call and update plan/active slots.
   * @param name - tool name.
   * @param rawArguments - raw JSON arguments from the Session event.
   */
  noteToolCall(name: string, rawArguments: string): void {
    const args = parseArguments(rawArguments) ?? {}
    if (name === 'todo_write') {
      const lines = todoLines(args.todos)
      if (lines !== undefined) this.state.plan = boundedLines(lines, this.budgets.plan)
      return
    }
    const detail = toolDetail(name, args)
    const line = detail === '' ? name : `${name}: ${detail}`
    this.state.active = boundedLines([...this.state.active.slice(-5), line], this.budgets.active)
    if (name === 'bash' && detail !== '') this.lastCommand = detail
  }

  private lastCommand = ''

  /**
   * Record one tool result and note successful verification commands.
   * @param name - tool name.
   * @param isError - whether the tool result failed.
   * @param preview - compacted result preview.
   */
  noteToolResult(name: string, isError: boolean, preview: string): void {
    if (!isError && name === 'bash' && this.lastCommand !== '' && /(?:test|build|lint|check|typecheck|vitest|tsc)/iu.test(this.lastCommand)) {
      const line = `verified: bash \`${compact(this.lastCommand, 70)}\` ok`
      this.state.verified = boundedLines([...this.state.verified.slice(-4), line], this.budgets.verified)
    } else if (!isError && (name === 'write' || name === 'edit' || name === 'read') && preview !== '') {
      // Tool results are captured through active call metadata; no extra verification note.
    }
    if (isError) {
      const line = `error: ${name} ${compact(preview, 90)}`
      this.state.verified = boundedLines([...this.state.verified.slice(-4), line], this.budgets.verified)
    }
  }

  /**
   * Record one completed subagent notice so its findings survive later compaction.
   * @param content - model-visible settlement notice text.
   */
  noteSubagentSettled(content: string): void {
    const normalized = content.trim()
    if (normalized === '') return
    const line = `subagent: ${compact(normalized, 220)}`
    this.state.subagents = boundedLines([...this.state.subagents, line].slice(-3), this.budgets.subagents)
  }

  /**
   * Rebuild recent history, plan, active actions, and checks from Session events.
   * @param session - live or resumed Session.
   */
  updateFromSession(session: Session): void {
    const events: readonly SessionEvent[] = session.snapshotEvents()
    const recent: string[] = []
    const active: string[] = []
    const verified: string[] = []
    this.state.subagents = []
    let task = ''
    let plan: string[] = []
    const calls = new Map<string, { name: string; arguments: string }>()
    for (const event of events) {
      if (event.type === 'user/message') {
        const content = event.data.content.filter(block => block.type === 'text').map(block => block.type === 'text' ? block.text : '').join(' ')
        if (event.data.source.kind === 'subagent-settled') {
          this.noteSubagentSettled(content)
        } else if (event.data.source.kind === 'user' && content.trim() !== '') {
          task = compact(content, this.budgets.task)
          recent.push(`user: ${compact(content, 120)}`)
        } else if (content.trim() !== '') recent.push(`user: ${compact(content, 120)}`)
      } else if (event.type === 'assistant/message') {
        const content = event.data.message.content.filter(block => block.type === 'text').map(block => block.type === 'text' ? block.text : '').join(' ')
        if (content.trim() !== '') recent.push(`assistant: ${compact(content, 120)}`)
      } else if (event.type === 'tool/call') {
        calls.set(String(event.data.callId), { name: event.data.name, arguments: event.data.arguments })
        const args = parseArguments(event.data.arguments) ?? {}
        if (event.data.name === 'todo_write') {
          const lines = todoLines(args.todos)
          if (lines !== undefined) plan = lines
        }
        const detail = toolDetail(event.data.name, args)
        active.push(detail === '' ? event.data.name : `${event.data.name}: ${detail}`)
      } else if (event.type === 'tool/result') {
        const call = calls.get(String(event.data.message.toolCallId))
        if (call?.name !== 'bash') continue
        const args = parseArguments(call.arguments) ?? {}
        const command = typeof args.command === 'string' ? args.command : ''
        const isError = event.data.message.isError === true
        if (!isError && command !== '' && /(?:test|build|lint|check|typecheck|vitest|tsc)/iu.test(command)) {
          verified.push(`verified: bash \`${compact(command, 70)}\` ok`)
        }
      }
    }
    if (task !== '') this.state.task = task
    this.state.recent = boundedLines(recent.slice(-4), this.budgets.recent)
    this.state.active = boundedLines(active.slice(-6), this.budgets.active)
    if (plan.length > 0) this.state.plan = boundedLines(plan, this.budgets.plan)
    if (verified.length > 0) this.state.verified = boundedLines(verified.slice(-4), this.budgets.verified)
  }

  /** Clear all slots for a fresh session. */
  reset(): void {
    this.state = { task: '', plan: [], verified: [], subagents: [], active: [], memory: '', recent: [] }
    this.lastCommand = ''
  }

  /**
   * Return the current working-memory snapshot.
   * @returns copied slot values for inspection or tests.
   */
  snapshot(): ContextRamSnapshot {
    return {
      task: this.state.task,
      plan: [...this.state.plan],
      verified: [...this.state.verified],
      subagents: [...this.state.subagents],
      active: [...this.state.active],
      memory: this.state.memory,
      recent: [...this.state.recent],
    }
  }

  /**
   * Render the bounded model-facing `<working_memory>` prefix.
   * @returns bounded block, or an empty string when no slot has content.
   */
  render(): string {
    const sections: Array<{ label: string; lines: readonly string[]; inline?: string | undefined }> = [
      { label: 'task', lines: this.state.task === '' ? [] : [this.state.task], inline: this.state.task },
      { label: 'plan', lines: this.state.plan },
      { label: 'active', lines: this.state.active },
      { label: 'verified', lines: this.state.verified },
      { label: 'subagents', lines: this.state.subagents },
      { label: 'memory', lines: this.state.memory === '' ? [] : [this.state.memory], inline: this.state.memory },
      { label: 'recent', lines: this.state.recent },
    ]
    const lines: string[] = []
    let used = '<working_memory>\n</working_memory>\n\n'.length
    for (const section of sections) {
      if (section.lines.length === 0) continue
      if (section.inline !== undefined && section.inline !== '') {
        const line = `${section.label}: ${section.inline}`
        if (used + line.length + 1 > this.budgets.total) break
        lines.push(line)
        used += line.length + 1
        continue
      }
      const header = `${section.label}:`
      if (used + header.length + 1 > this.budgets.total) break
      lines.push(header)
      used += header.length + 1
      for (const item of section.lines) {
        const line = `  ${item}`
        if (used + line.length + 1 > this.budgets.total) break
        lines.push(line)
        used += line.length + 1
      }
    }
    if (lines.length === 0) return ''
    return `<working_memory>\n${lines.join('\n')}\n</working_memory>\n\n`
  }

  /**
   * Render a human-readable view for `/context`.
   * @returns multi-line slot report ending in a newline.
   */
  format(): string {
    const snap = this.snapshot()
    const rows: string[] = []
    rows.push(`task: ${snap.task === '' ? '(none)' : snap.task}`)
    rows.push(`plan: ${snap.plan.length === 0 ? '(none)' : ''}${snap.plan.length === 0 ? '' : `\n${snap.plan.map(item => `  ${item}`).join('\n')}`}`)
    rows.push(`verified: ${snap.verified.length === 0 ? '(none)' : ''}${snap.verified.length === 0 ? '' : `\n${snap.verified.map(item => `  ${item}`).join('\n')}`}`)
    rows.push(`active: ${snap.active.length === 0 ? '(none)' : ''}${snap.active.length === 0 ? '' : `\n${snap.active.map(item => `  ${item}`).join('\n')}`}`)
    rows.push(`subagents: ${snap.subagents.length === 0 ? '(none)' : ''}${snap.subagents.length === 0 ? '' : `\n${snap.subagents.map(item => `  ${item}`).join('\n')}`}`)
    rows.push(`memory: ${snap.memory === '' ? '(none)' : snap.memory}`)
    rows.push(`recent: ${snap.recent.length === 0 ? '(none)' : ''}${snap.recent.length === 0 ? '' : `\n${snap.recent.map(item => `  ${item}`).join('\n')}`}`)
    return `${rows.join('\n')}\n`
  }
}
