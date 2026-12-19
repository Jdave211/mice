/**
 * Local Session creation and restoration adapter for Host automations. The
 * Schedule service expects a Session controller for `new_once` and `new`
 * targets; Mice supplies this lightweight adapter instead of the browser Host
 * controller so scheduled work can create and wake local Agents in-process.
 * @module @mice-ai/mice-local-tui/schedule-host
 */

import { randomUUID } from 'node:crypto'
import { Service } from '@mice-ai/cordis'
import type { Context } from '@mice-ai/cordis'
import type { Agent, AgentHandle, ModelSelection } from '@mice-ai/mice-agent'
import { installModelSelection } from '@mice-ai/mice-agent'
import type { SessionId } from '@mice-ai/mice-session'
import { brandString } from '@mice-ai/mice-brand'
import type {} from '@mice-ai/mice-agent-default-model'
import type {} from '@mice-ai/mice-fs'

/** Session creation request received from scheduled automation delivery. */
export interface LocalScheduleCreateRequest {
  /** Optional reserved Session identity; omission creates a fresh id. */
  readonly sessionId?: SessionId
  /** Working directory for a newly created Session; omission uses the process directory. */
  readonly cwd?: string
  /** Requested Agent preset; ignored because local-tui uses the host composition. */
  readonly agentPreset?: string
}

/** Result of one local automation Session creation. */
export interface LocalScheduleCreateResult {
  /** Identity of the live Session created or reused for the automation. */
  readonly sessionId: SessionId
}

/** Result of activating an existing automation target Session. */
export type LocalScheduleResolveResult = { readonly agent: Agent } | { readonly error: Error }

/**
 * Provide the minimal `sessionController` surface required by the Schedule
 * service for local automation targets: create fresh Sessions and resume or
 * locate existing Sessions. It shares the Host registry and model selection
 * with the interactive runner.
 */
export class LocalScheduleSessionController extends Service {
  static inject = ['agents', 'sessions', 'agentDefaultModel']

  private readonly handles = new Map<SessionId, AgentHandle>()

  /**
   * @param ctx - Host context carrying Agent, Session, and default model services.
   */
  constructor(ctx: Context) {
    super(ctx, 'sessionController')
    ctx.effect(() => async () => {
      const handles = [...this.handles.values()]
      this.handles.clear()
      await Promise.allSettled(handles.map(handle => handle.dispose()))
    }, 'local-tui.schedule-session-controller')
    ctx.on('agent/disposed', ({ agent }) => {
      if (this.handles.get(agent.session.id)?.agent === agent) this.handles.delete(agent.session.id)
    })
  }

  private agentSelection(): ModelSelection {
    const selection = this.ctx.get('agentDefaultModel')?.currentSelection()
    if (selection === undefined) throw new Error('local automation requires the agentDefaultModel service')
    return { ...selection }
  }

  private setup(selection: ModelSelection, resumed: boolean): (agentCtx: Context, agent: Agent) => void {
    return (agentCtx, agent) => {
      if (resumed) {
        const previous = agent.model.current()
        const configured: ModelSelection = { ...selection }
        if (configured.reasoningEffort === undefined && previous !== undefined
          && previous.provider === configured.provider && previous.model === configured.model
          && previous.reasoningEffort !== undefined) {
          configured.reasoningEffort = previous.reasoningEffort
        }
        agent.model.select(configured)
      }
      installModelSelection(agentCtx)
    }
  }

  private track(handle: AgentHandle): AgentHandle {
    this.handles.set(handle.agent.session.id, handle)
    return handle
  }

  /**
   * Create or reuse one local Session for an automation target.
   * @param request - Reserved identity, working directory, and optional preset.
   * @returns the live Session identity.
   */
  async create(request: LocalScheduleCreateRequest): Promise<LocalScheduleCreateResult> {
    if (request.sessionId !== undefined) {
      const existing = this.ctx.agents.get(request.sessionId)
      if (existing !== undefined) return { sessionId: existing.session.id }
    }
    const sessionId = request.sessionId ?? brandString<SessionId>(`session-${randomUUID()}`)
    const fs = this.ctx.get('fs')
    const cwd = request.cwd ?? (fs === undefined ? process.cwd() : fs.processPath(await fs.resolve('.')))
    const selection = this.agentSelection()
    const handle = await this.ctx.agents.create({
      sessionId,
      meta: { cwd },
      agentOptions: selection,
      setup: this.setup(selection, false),
    })
    this.track(handle)
    return { sessionId: handle.agent.session.id }
  }

  /**
   * Resolve a live Agent for an automation target, resuming a stored Session on
   * demand. Failures are returned instead of thrown so the Schedule service can
   * distinguish a missing reserved Session from an infrastructure failure.
   * @param sessionId - target Session identity.
   * @returns the live Agent or the restoration error.
   */
  async resolveAgent(sessionId: SessionId): Promise<LocalScheduleResolveResult> {
    const live = this.ctx.agents.get(sessionId)
    if (live !== undefined) return { agent: live }
    try {
      const selection = this.agentSelection()
      const handle = await this.ctx.agents.resume({
        resumeSessionId: sessionId,
        agentOptions: selection,
        setup: this.setup(selection, true),
      })
      this.track(handle)
      return { agent: handle.agent }
    } catch (error: unknown) {
      return { error: error instanceof Error ? error : new Error(String(error)) }
    }
  }
}
