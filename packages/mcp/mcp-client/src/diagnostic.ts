/**
 * Connection diagnostics retain cause chains. Configurations that resolve
 * secrets replace every known secret value before text leaves the instance.
 */

import {
  InsufficientScopeError, OAuthError, OAuthErrorCode, ProtocolError, SdkError, SdkErrorCode, SdkHttpError, UnauthorizedError,
} from '@modelcontextprotocol/client'
import { HarnessError } from '@mice-ai/mice-error'
import type { McpAuthorizationReason } from './types.ts'

/**
 * Every {@link McpLocalError} code:
 * - `MCP_CONNECTION_CLOSED`: the connection generation closed; outcomes of requests in flight are unknown.
 * - `MCP_TIMEOUT`: a startup, operation, or cleanup budget elapsed.
 * - `MCP_CREDENTIALS_UNAVAILABLE`: credential templates are configured but no credentials provider is mounted.
 * - `MCP_CREDENTIAL_NOT_FOUND`: a referenced credential has no configured value.
 * - `MCP_INSTRUCTIONS_TOO_LARGE`: server instructions exceed `maxInstructionBytes`.
 * - `MCP_TOOL_REGISTRATION_FAILED`: a foreign registration occupies the server's tool namespace.
 * - `MCP_AUTHORIZATION_REQUIRED`: the server needs an OAuth authorization that no saved grant satisfies; `reason` names why.
 * - `MCP_OAUTH_FAILED`: an OAuth step failed locally, such as an unavailable issuer or a rejected callback.
 */
export const MCP_LOCAL_ERROR_CODES = [
  'MCP_CONNECTION_CLOSED',
  'MCP_TIMEOUT',
  'MCP_CREDENTIALS_UNAVAILABLE',
  'MCP_CREDENTIAL_NOT_FOUND',
  'MCP_INSTRUCTIONS_TOO_LARGE',
  'MCP_TOOL_REGISTRATION_FAILED',
  'MCP_AUTHORIZATION_REQUIRED',
  'MCP_OAUTH_FAILED',
] as const

/** One {@link McpLocalError} code. */
export type McpLocalErrorCode = typeof MCP_LOCAL_ERROR_CODES[number]

/**
 * Local failure whose message contains no expanded configuration or upstream
 * text; `code` is one of {@link MCP_LOCAL_ERROR_CODES}.
 */
export class McpLocalError extends HarnessError {
  override readonly code: McpLocalErrorCode

  constructor(message: string, code: McpLocalErrorCode, options?: ErrorOptions) {
    super(message, code, options)
    this.name = 'McpLocalError'
    this.code = code
  }
}

/**
 * Every {@link McpToolError} code:
 * - `MCP_TOOL_ERROR`: the server answered the tool call with an `isError` result; the model may adjust its input.
 * - `MCP_UNSUPPORTED_TASK_EXECUTION`: the tool requires task-based execution, which the bridge does not support.
 * - `MCP_INVALID_RESULT`: the server's result violates the MCP result schema or the tool's advertised output
 *   schema, or that output schema cannot be compiled.
 * - `MCP_CONNECTION_CLOSED`: the connection closed while the request was in flight; its outcome is unknown.
 * - `MCP_TIMEOUT`: the request exceeded its deadline; its outcome is unknown.
 * - `MCP_SERVER_UNAVAILABLE`: the server was not connected, or refused the request because it no longer knows the
 *   session; the tool did not run.
 * - `MCP_REQUEST_FAILED`: any other protocol or SDK failure; `message` carries the JSON-RPC or SDK code.
 */
export const MCP_TOOL_ERROR_CODES = [
  'MCP_TOOL_ERROR',
  'MCP_UNSUPPORTED_TASK_EXECUTION',
  'MCP_INVALID_RESULT',
  'MCP_CONNECTION_CLOSED',
  'MCP_TIMEOUT',
  'MCP_SERVER_UNAVAILABLE',
  'MCP_REQUEST_FAILED',
] as const

/** One {@link McpToolError} code. */
export type McpToolErrorCode = typeof MCP_TOOL_ERROR_CODES[number]

/**
 * Failure of one MCP tool or resource request; `code` is one of
 * {@link MCP_TOOL_ERROR_CODES}. `message` may contain upstream text, redacted
 * when the instance resolves credential templates.
 */
export class McpToolError extends HarnessError {
  override readonly code: McpToolErrorCode

  constructor(message: string, code: McpToolErrorCode, options?: ErrorOptions) {
    super(message, code, options)
    this.name = 'McpToolError'
    this.code = code
  }
}

/** Codes for SDK-local failures whose consumer action differs from a generic request failure. */
const SDK_ERROR_CODES: Partial<Record<SdkErrorCode, McpToolErrorCode>> = {
  [SdkErrorCode.ConnectionClosed]: 'MCP_CONNECTION_CLOSED',
  [SdkErrorCode.RequestTimeout]: 'MCP_TIMEOUT',
  [SdkErrorCode.NotConnected]: 'MCP_SERVER_UNAVAILABLE',
  [SdkErrorCode.InvalidResult]: 'MCP_INVALID_RESULT',
}

/**
 * Classify one failed MCP request. An {@link McpLocalError}, such as the
 * generation's closure reason, keeps its identity; any other failure becomes
 * an {@link McpToolError} whose `message` carries the JSON-RPC or SDK code.
 * Without `redact` the original failure is the `cause`; with `redact` no
 * `cause` is attached, because the original text may contain secret values.
 * @param error - the request's rejection.
 * @param operation - names the request, such as `tool "echo"` or `resources/read`.
 * @param redact - removes secret values from the message when templates are enabled.
 * @returns the classified failure to throw.
 */
export function mcpRequestError(
  error: unknown,
  operation: string,
  redact?: (text: string) => string,
): HarnessError {
  if (error instanceof McpLocalError) return error
  let code: McpToolErrorCode = 'MCP_REQUEST_FAILED'
  let detail = describeError(error)
  if (ProtocolError.isInstance(error)) detail = `JSON-RPC error ${error.code}: ${error.message}`
  else if (error instanceof SdkHttpError) {
    code = SDK_ERROR_CODES[error.code] ?? code
    detail = `${error.code}: ${httpErrorSummary(error)}`
  } else if (SdkError.isInstance(error)) {
    code = SDK_ERROR_CODES[error.code] ?? code
    detail = `${error.code}: ${error.message}`
  }
  const message = `MCP ${operation} failed: ${detail}`
  return redact === undefined
    ? new McpToolError(message, code, { cause: error })
    : new McpToolError(redact(message), code)
}

/** Safe authorization failure with no upstream messages or token values (`MCP_AUTHORIZATION_REQUIRED`). */
export class McpAuthorizationRequired extends McpLocalError {
  constructor(readonly reason: McpAuthorizationReason) {
    super('MCP OAuth requires authorization: ' + reason, 'MCP_AUTHORIZATION_REQUIRED')
  }
}

/**
 * Classify SDK authentication failures without treating ordinary forbidden responses as missing authorization.
 * @param error - local or SDK error from a connection, probe, or token request.
 * @returns an authorization reason, or undefined for other errors.
 */
export function oauthFailure(error: unknown): McpAuthorizationRequired | undefined {
  if (error instanceof McpAuthorizationRequired) return error
  if (error instanceof InsufficientScopeError) return new McpAuthorizationRequired('scope')
  if (error instanceof UnauthorizedError || error instanceof SdkHttpError && error.code === SdkErrorCode.ClientHttpAuthentication) {
    return new McpAuthorizationRequired('rejected')
  }
  if (error instanceof OAuthError && reauthorizationCodes.has(error.code)) {
    return new McpAuthorizationRequired('rejected')
  }
  return undefined
}

const reauthorizationCodes = new Set<string>([OAuthErrorCode.InvalidGrant, OAuthErrorCode.InvalidClient, OAuthErrorCode.UnauthorizedClient])

/** Wording servers put in an HTTP 400 body when they no longer know the session. */
const SESSION_REJECTION = /session|not initialized/i

/**
 * Whether the server rejected a POST because it no longer knows the Streamable HTTP session. HTTP 404 is the
 * specified answer; HTTP 400 counts only when its body names the session, because servers also answer malformed
 * requests with 400.
 * @param error - SDK error from a connection that holds a session id.
 * @returns true when later requests can succeed only after a new `initialize`.
 */
export function sessionRejected(error: unknown): boolean {
  if (!(error instanceof SdkHttpError) || error.code !== SdkErrorCode.ClientHttpNotImplemented) return false
  if (error.status === 404) return true
  const body = error.data.text
  return error.status === 400 && typeof body === 'string' && SESSION_REJECTION.test(body)
}

/**
 * Whether the server refused the event-stream GET. The refusal does not say whether the session is alive: servers
 * without an event stream answer the GET of a live session with 404 or 400.
 * @param error - SDK error from a connection that holds a session id.
 * @returns true for a refused event-stream GET.
 */
export function eventStreamRefused(error: unknown): boolean {
  return error instanceof SdkHttpError && error.code === SdkErrorCode.ClientHttpFailedToOpenStream
}

/** Placeholder written in place of a known secret value. */
const REDACTED = '[redacted]'

/**
 * Replace every occurrence of known secret values, longest first so a secret
 * that contains another is replaced whole.
 * @param text - diagnostic or upstream text.
 * @param secrets - non-empty secret values known to the instance.
 * @returns the text with each occurrence replaced by `[redacted]`.
 */
export function redactSecrets(text: string, secrets: Iterable<string>): string {
  let out = text
  for (const secret of [...secrets].sort((left, right) => right.length - left.length)) out = out.replaceAll(secret, REDACTED)
  return out
}

/** Readable text for common HTTP statuses when the SDK error has no statusText. */
const HTTP_STATUS_TEXT: Readonly<Record<number, string>> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  405: 'Method Not Allowed',
  408: 'Request Timeout',
  409: 'Conflict',
  410: 'Gone',
  413: 'Payload Too Large',
  415: 'Unsupported Media Type',
  422: 'Unprocessable Content',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
  504: 'Gateway Timeout',
}

/** Maximum characters of an HTTP error body retained in a diagnostic summary. */
const MAX_HTTP_ERROR_DETAIL_CHARS = 240

/** Collapse whitespace and bound an upstream detail line. */
function boundedHttpDetail(text: string): string | undefined {
  const compact = text.replace(/\s+/gu, ' ').trim()
  if (compact === '') return undefined
  return compact.length <= MAX_HTTP_ERROR_DETAIL_CHARS
    ? compact
    : `${compact.slice(0, MAX_HTTP_ERROR_DETAIL_CHARS - 1)}…`
}

/** Read the response body the SDK recorded on an HTTP error. */
function httpErrorBody(error: SdkHttpError): string {
  const text = error.data.text
  if (typeof text === 'string') return text
  const prefix = 'Error POSTing to endpoint: '
  return error.message.startsWith(prefix) ? error.message.slice(prefix.length) : ''
}

/** Extract a concise message from a JSON error body without exposing payload-heavy protocol results. */
function jsonHttpErrorDetail(body: string): string | undefined {
  let parsed: unknown
  try {
    parsed = JSON.parse(body)
  } catch (_notJson) {
    return undefined
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return undefined
  const record = parsed as Record<string, unknown>
  const description = typeof record.error_description === 'string' ? record.error_description : undefined
  if (typeof record.error === 'string') {
    return description === undefined || description === '' ? record.error : `${record.error}: ${description}`
  }
  if (typeof record.error === 'object' && record.error !== null && !Array.isArray(record.error)) {
    const nested = record.error as Record<string, unknown>
    if (typeof nested.message === 'string') {
      const code = typeof nested.code === 'string' || typeof nested.code === 'number' ? String(nested.code) : undefined
      return code === undefined ? nested.message : `${code}: ${nested.message}`
    }
  }
  if (typeof record.message === 'string') return record.message
  return description
}

/** Concise diagnostic detail for an HTTP error, omitting large protocol result bodies. */
function httpErrorDetail(error: SdkHttpError): string | undefined {
  const body = httpErrorBody(error)
  if (body.trim() === '') return undefined
  const json = jsonHttpErrorDetail(body)
  if (json !== undefined) return boundedHttpDetail(json)
  const trimmed = body.trim()
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) return undefined
  return boundedHttpDetail(body)
}

/**
 * Summarize an SDK HTTP error as status plus meaningful error text, never as the
 * raw response body (which may be a large JSON-RPC tool list or HTML page).
 * @param error - SDK HTTP failure.
 * @returns concise status and bounded detail.
 */
function httpErrorSummary(error: SdkHttpError): string {
  const status = error.status
  const statusText = typeof error.statusText === 'string' && error.statusText.trim() !== ''
    ? error.statusText.trim()
    : HTTP_STATUS_TEXT[status]
  let summary = statusText === undefined ? `HTTP ${status}` : `HTTP ${status} ${statusText}`
  const detail = httpErrorDetail(error)
  if (detail !== undefined) summary += `: ${detail}`
  else if (status === 403) {
    summary += ' (access denied; verify that the service/API is enabled, required scopes are granted, and the OAuth client is authorized)'
  }
  return summary
}

/**
 * Whether an HTTP failure is a permanent client error that retrying the same
 * connection cannot recover. Timeouts and rate limits remain retryable.
 * @param error - connection or probe failure.
 * @returns true for an SdkHttpError with a 4xx status other than 408 or 429.
 */
export function isPermanentStartupFailure(error: unknown): boolean {
  if (!(error instanceof SdkHttpError)) return false
  const status = error.status
  return status >= 400 && status < 500 && status !== 408 && status !== 429
}

/** One readable segment of the chain; generic `Error` names are noise and dropped. */
function segmentOf(value: unknown): string {
  if (value instanceof SdkHttpError) return `SdkHttpError: ${httpErrorSummary(value)}`
  if (!(value instanceof Error)) return String(value)
  const base = value.name === 'Error' || value.message === ''
    ? (value.message === '' ? value.name : value.message)
    : `${value.name}: ${value.message}`
  if (base !== '' && base !== 'Error') return base
  // Some aggregate connect failures carry an empty message but a syscall code.
  const code = (value as { code?: unknown }).code
  return typeof code === 'string' ? code : value.name
}

/**
 * Flatten an error and its `cause` chain into `outer, cause: inner, …`.
 * @param error - the caught value; non-Errors stringify as-is.
 * @returns the joined diagnostic line.
 */
export function describeError(error: unknown): string {
  const seen = new Set<unknown>()
  const segments: string[] = []
  let current: unknown = error
  while (current !== undefined && current !== null && !seen.has(current)) {
    seen.add(current)
    // The outer segment keeps its error name (`TypeError: fetch failed`); HTTP
    // errors use a bounded status summary instead of their potentially huge body.
    segments.push(segments.length === 0 && current instanceof Error && !(current instanceof SdkHttpError)
      ? String(current)
      : segmentOf(current))
    current = current instanceof Error ? current.cause : undefined
  }
  const head = segments[0]
  if (head === undefined) return String(error)
  return head + segments.slice(1).map(segment => `, cause: ${segment}`).join('')
}
