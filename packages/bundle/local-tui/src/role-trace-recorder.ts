/**
 * Automatically collects successful subagent traces and distills them into
 * candidate role playbooks. Candidates remain inactive until evaluated; this
 * closes the collection half of the trace-distillation loop without making
 * every completed run an active procedure.
 * @module @mice-ai/mice-local-tui/role-trace-recorder
 */

import { extractTextContent } from '@mice-ai/mice-llm/message'
import type { SessionEvent } from '@mice-ai/mice-session'
import type { SubagentRunEndInfo } from '@mice-ai/mice-subagent'
import type { SubagentRole } from './subagents.ts'
import type { RoleProcedureStore } from './role-procedures.ts'

const ROLE_PATTERN = /\bRole:\s*(general|investigate|research|implement|review)\b/u
const TASK_PATTERN = /Task \(do this now\):\s*([\s\S]*?)\s*\n\s*Role:/u

interface TraceState {
  role?: SubagentRole
  task?: string
  readonly tools: Set<string>
}

/**
 * Tracks live child sessions by subagent start/end notifications and distills
 * completed multi-tool traces into inactive candidates.
 */
export class RoleTraceRecorder {
  private readonly active = new Map<string, TraceState>()

  /**
   * @param store - role procedure store receiving candidate playbooks.
   * @param onError - optional diagnostic sink for asynchronous distillation failures.
   */
  constructor(
    private readonly store: RoleProcedureStore,
    private readonly onError: (error: unknown) => void = () => {},
  ) {}

  /**
   * Begin tracking one newly published child.
   * @param childId - child session id.
   */
  start(childId: string): void {
    if (this.active.size >= 64) {
      const oldest = this.active.keys().next().value
      if (oldest !== undefined) this.active.delete(oldest)
    }
    this.active.set(childId, { tools: new Set() })
  }

  /**
   * Observe one child session event, capturing the injected role/task and tools used.
   * @param sessionId - session emitting the event.
   * @param event - durable session event.
   */
  observe(sessionId: string, event: SessionEvent): void {
    const state = this.active.get(sessionId)
    if (state === undefined) return
    if (event.type === 'user/message') {
      if (event.data.source.kind !== 'agent-message') return
      const text = extractTextContent(event.data.content, { separator: '\n' })
      const role = ROLE_PATTERN.exec(text)?.[1]
      if (role !== undefined) state.role = role as SubagentRole
      const task = TASK_PATTERN.exec(text)?.[1]?.trim()
      if (task !== undefined && task !== '') state.task = task
      return
    }
    if (event.type === 'tool/call') {
      state.tools.add(event.data.name)
    }
  }

  /**
   * Finish tracking one child; successful multi-tool traces become inactive candidates.
   * @param info - settlement notification for the child.
   * @returns once any candidate write completes; failures are reported only through onError.
   */
  async end(info: SubagentRunEndInfo): Promise<void> {
    const key = String(info.id)
    const state = this.active.get(key)
    this.active.delete(key)
    if (state === undefined || info.stopReason !== 'completed') return
    if (state.role === undefined || state.task === undefined || state.tools.size < 2) return
    try {
      await this.store.distillTrace({
        role: state.role,
        task: state.task,
        tools: [...state.tools],
        sessionId: key,
      })
    } catch (error: unknown) {
      this.onError(error)
    }
  }
}
