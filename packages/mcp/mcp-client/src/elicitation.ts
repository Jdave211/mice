/**
 * MCP form-elicitation approval bridge: routes server-requested user approvals
 * (including Google Workspace input-required approval forms) to the approval
 * service and returns the selected form value to the MCP SDK retry driver.
 * @module @mice-ai/mice-mcp-client/elicitation
 */

import { AsyncLocalStorage } from 'node:async_hooks'
import type { Context } from '@mice-ai/cordis'
import type { Agent } from '@mice-ai/mice-agent'
import type { ElicitRequest, ElicitResult } from '@modelcontextprotocol/client'

/** One active MCP tool call whose elicitation request may ask the calling agent's user. */
export interface McpElicitationContext {
  /** Calling agent whose session approval trail records the decision. */
  readonly agent?: Agent | undefined
  /** Model-facing public tool name shown in the approval prompt. */
  readonly toolName?: string | undefined
  /** Cancellation signal of the calling tool execution. */
  readonly signal?: AbortSignal | undefined
}

interface ApprovalRequestLike {
  readonly agent: Agent
  readonly toolName: string
  readonly reason?: string | undefined
  readonly displayReason?: { readonly en: string; readonly [locale: string]: string } | undefined
  readonly signal?: AbortSignal | undefined
}

type ApprovalOutcomeLike = 'allowed-once' | 'rejected' | 'cancelled' | 'unavailable'

interface ApprovalLike {
  request(request: ApprovalRequestLike): Promise<ApprovalOutcomeLike>
}

const storage = new AsyncLocalStorage<McpElicitationContext>()

/**
 * Run one MCP tool call with the calling agent available to elicitation handlers.
 * @param context - calling agent, public tool name, and cancellation signal.
 * @param operation - tool-call operation that may receive elicitation requests.
 * @returns the operation's result.
 */
export function withMcpElicitationContext<T>(
  context: McpElicitationContext,
  operation: () => Promise<T>,
): Promise<T> {
  return storage.run(context, operation)
}

function approvalServiceFor(ctx: Context): ApprovalLike | undefined {
  const raw: unknown = ctx.get('approval')
  if (typeof raw !== 'object' || raw === null) return undefined
  if (!('request' in raw) || typeof raw.request !== 'function') return undefined
  return raw as ApprovalLike
}

function stringValues(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : []
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

interface ApprovalChoice {
  readonly key: string
  readonly values: readonly string[]
  readonly labels: readonly string[]
  readonly title: string | undefined
}

function approvalChoiceFromSchema(schema: unknown): ApprovalChoice | undefined {
  if (!isRecord(schema)) return undefined
  const properties = schema.properties
  if (!isRecord(properties)) return undefined
  for (const [key, raw] of Object.entries(properties)) {
    if (!isRecord(raw)) continue
    const values = stringValues(raw.enum)
    if (values.length === 0) continue
    const labels = stringValues(raw.enumNames)
    const title = typeof raw.title === 'string' ? raw.title : undefined
    return { key, values, labels, title }
  }
  return undefined
}

function chosenValue(values: readonly string[], preferred: string, prefix: string): string | undefined {
  return values.find(value => value === preferred)
    ?? values.find(value => value.startsWith(prefix))
}

/**
 * Convert one MCP form elicitation request into an approval prompt and return
 * the selected enum value as an elicitation result. Unsupported schemas or a
 * missing interactive approval service fail closed with `cancel`.
 * @param ctx - context providing the optional approval service.
 * @param serverName - MCP server namespace for the fallback tool label.
 * @param request - server-requested form elicitation.
 * @returns the SDK-compatible acceptance, denial, or cancellation result.
 */
export async function answerMcpElicitation(
  ctx: Context,
  serverName: string,
  request: ElicitRequest,
): Promise<ElicitResult> {
  if (!('requestedSchema' in request.params)) return { action: 'cancel' }
  const params = request.params
  const choice = approvalChoiceFromSchema(params.requestedSchema)
  if (choice === undefined) return { action: 'cancel' }
  const allowValue = chosenValue(choice.values, 'ALLOW_ONCE', 'ALLOW') ?? choice.values[0]
  if (allowValue === undefined) return { action: 'cancel' }
  const denyValue = chosenValue(choice.values, 'DENY_ONCE', 'DENY')
  const allowLabel = choice.labels[choice.values.indexOf(allowValue)] ?? allowValue
  const denyLabel = denyValue === undefined ? 'decline' : choice.labels[choice.values.indexOf(denyValue)] ?? denyValue
  const message = typeof params.message === 'string' ? params.message : ''
  const summary = [choice.title, message].filter(part => part !== undefined && part.trim() !== '')
    .join(' — ').replace(/\s+/gu, ' ').trim()
  const detail = `${summary}${summary === '' ? '' : ' '}(${allowLabel} / ${denyLabel})`.slice(0, 1200)
  const approval = approvalServiceFor(ctx)
  const active = storage.getStore()
  if (approval === undefined || active?.agent === undefined) return { action: 'cancel' }
  let outcome: ApprovalOutcomeLike
  try {
    outcome = await approval.request({
      agent: active.agent,
      toolName: active.toolName ?? `mcp__${serverName}__tool`,
      reason: detail,
      displayReason: { en: detail },
      ...active.signal === undefined ? {} : { signal: active.signal },
    })
  } catch (_approvalRequestFailed) {
    return { action: 'cancel' }
  }
  if (outcome === 'allowed-once') return { action: 'accept', content: { [choice.key]: allowValue } }
  if (outcome === 'rejected') {
    return denyValue === undefined
      ? { action: 'decline' }
      : { action: 'accept', content: { [choice.key]: denyValue } }
  }
  return { action: 'cancel' }
}
