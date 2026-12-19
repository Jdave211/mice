// The connection-diagnostic line: cause chains survive, raw identifiers stay
// verbatim, and hostile shapes (cycles, empty messages, bare values) cannot
// break the status text they feed.
import { describe, expect, it } from 'vitest'
import { SdkErrorCode, SdkHttpError } from '@modelcontextprotocol/client'
import {
  describeError, eventStreamRefused, isPermanentStartupFailure, McpLocalError, mcpRequestError, redactSecrets, sessionRejected,
} from '@mice-ai/mice-mcp-client/src/diagnostic.ts'
import { withDeadline } from '@mice-ai/mice-mcp-client/src/deadline.ts'
import { MissingTemplateValue, resolveTemplateString } from '@mice-ai/mice-mcp-client/src/templates.ts'

describe('describeError', () => {
  it('keeps a plain error as its own string', () => {
    expect(describeError(new Error('boom'))).toBe('Error: boom')
    expect(describeError(new TypeError('fetch failed'))).toBe('TypeError: fetch failed')
  })

  it('appends the cause chain the way fetch failures carry it', () => {
    const cause = new Error('connect ECONNREFUSED 127.0.0.1:8932')
    const outer = new TypeError('fetch failed', { cause })
    expect(describeError(outer)).toBe('TypeError: fetch failed, cause: connect ECONNREFUSED 127.0.0.1:8932')
  })

  it('walks nested causes and keeps a non-generic name on an inner segment', () => {
    const inner = new RangeError('depth')
    const middle = new Error('middle', { cause: inner })
    const outer = new Error('outer', { cause: middle })
    expect(describeError(outer)).toBe('Error: outer, cause: middle, cause: RangeError: depth')
  })

  it('falls back to the syscall code when an aggregate cause has no message', () => {
    const aggregate = new Error('')
    ;(aggregate as { code?: string }).code = 'ECONNREFUSED'
    const outer = new TypeError('fetch failed', { cause: aggregate })
    expect(describeError(outer)).toBe('TypeError: fetch failed, cause: ECONNREFUSED')
  })

  it('names an empty codeless cause by its error name', () => {
    const blank = new Error('')
    const outer = new Error('outer', { cause: blank })
    expect(describeError(outer)).toBe('Error: outer, cause: Error')
  })

  it('stringifies non-error values at both positions', () => {
    expect(describeError('wire literal')).toBe('wire literal')
    const outer = new Error('outer', { cause: 'raw detail' })
    expect(describeError(outer)).toBe('Error: outer, cause: raw detail')
  })

  it('stringifies a nullish thrown value', () => {
    expect(describeError(undefined)).toBe('undefined')
    expect(describeError(null)).toBe('null')
  })

  it('stops on a circular cause chain', () => {
    const a = new Error('a')
    const b = new Error('b', { cause: a })
    a.cause = b
    expect(describeError(a)).toBe('Error: a, cause: b')
  })

  it('summarizes HTTP errors without dumping large tool-list response bodies', () => {
    const toolsBody = JSON.stringify({
      id: 0, jsonrpc: '2.0',
      result: { cacheScope: 'public', resultType: 'complete', tools: [{ name: 'create_draft', description: 'x'.repeat(5_000) }] },
    })
    const error = new SdkHttpError(SdkErrorCode.ClientHttpForbidden, `Error POSTing to endpoint: ${toolsBody}`, { status: 403, text: toolsBody })
    const summary = describeError(error)
    expect(summary).toBe('SdkHttpError: HTTP 403 Forbidden (access denied; verify that the service/API is enabled, required scopes are granted, and the OAuth client is authorized)')
    expect(summary).not.toContain('create_draft')
    expect(summary.length).toBeLessThan(300)
    const requestError = mcpRequestError(error, 'tools/list')
    expect(requestError.message).toBe(`MCP tools/list failed: CLIENT_HTTP_FORBIDDEN: ${summary.slice('SdkHttpError: '.length)}`)
    expect(requestError.message).not.toContain('create_draft')
  })

  it.each([
    [{ error: { code: 403, message: 'API disabled' } }, 403, 'HTTP 403 Forbidden: 403: API disabled'],
    [{ error: { code: 'PERMISSION_DENIED', message: 'denied' } }, 403, 'HTTP 403 Forbidden: PERMISSION_DENIED: denied'],
    [{ error: { message: 'denied' } }, 400, 'HTTP 400 Bad Request: denied'],
    [{ error: {}, message: 'top level' }, 500, 'HTTP 500 Internal Server Error: top level'],
    [{ error: {}, error_description: 'oauth desc' }, 400, 'HTTP 400 Bad Request: oauth desc'],
    [{ error: 'invalid_request', error_description: 'missing code' }, 400, 'HTTP 400 Bad Request: invalid_request: missing code'],
    [{ error: 'invalid_request', error_description: '' }, 400, 'HTTP 400 Bad Request: invalid_request'],
    [{ error: 'invalid_request' }, 400, 'HTTP 400 Bad Request: invalid_request'],
    [{ message: 'maintenance' }, 503, 'HTTP 503 Service Unavailable: maintenance'],
    [{ message: '   ' }, 403, 'HTTP 403 Forbidden (access denied; verify that the service/API is enabled, required scopes are granted, and the OAuth client is authorized)'],
    [{ result: { tools: ['x'] } }, 403, 'HTTP 403 Forbidden (access denied; verify that the service/API is enabled, required scopes are granted, and the OAuth client is authorized)'],
  ])('extracts bounded JSON detail from HTTP error bodies %j', (body, status, expected) => {
    const text = JSON.stringify(body)
    const error = new SdkHttpError(SdkErrorCode.ClientHttpForbidden, `Error POSTing to endpoint: ${text}`, { status, text })
    expect(describeError(error)).toBe(`SdkHttpError: ${expected}`)
  })

  it.each([
    ['[1,2]', 403, 'HTTP 403 Forbidden (access denied; verify that the service/API is enabled, required scopes are granted, and the OAuth client is authorized)'],
    ['null', 502, 'HTTP 502 Bad Gateway: null'],
    ['  upstream   overloaded  ', 502, 'HTTP 502 Bad Gateway: upstream overloaded'],
    ['   ', 502, 'HTTP 502 Bad Gateway'],
    [`${'x'.repeat(300)}`, 502, `HTTP 502 Bad Gateway: ${'x'.repeat(239)}…`],
  ])('bounds non-object HTTP error bodies %j', (text, status, expected) => {
    const error = new SdkHttpError(SdkErrorCode.ClientHttpForbidden, `Error POSTing to endpoint: ${text}`, { status, text })
    expect(describeError(error)).toBe(`SdkHttpError: ${expected}`)
  })

  it('uses statusText and message fallbacks when data.text is absent', () => {
    const fromMessage = new SdkHttpError(SdkErrorCode.ClientHttpForbidden, 'Error POSTing to endpoint: plain failure', { status: 503, statusText: 'Custom Down' })
    expect(describeError(fromMessage)).toBe('SdkHttpError: HTTP 503 Custom Down: plain failure')
    const opaque = new SdkHttpError(SdkErrorCode.ClientHttpForbidden, 'opaque', { status: 418 })
    expect(describeError(opaque)).toBe('SdkHttpError: HTTP 418')
  })

  it.each([
    [new Error('plain'), false],
    [new SdkHttpError(SdkErrorCode.ClientHttpForbidden, 'x', { status: 399 }), false],
    [new SdkHttpError(SdkErrorCode.ClientHttpForbidden, 'x', { status: 400 }), true],
    [new SdkHttpError(SdkErrorCode.ClientHttpForbidden, 'x', { status: 403 }), true],
    [new SdkHttpError(SdkErrorCode.ClientHttpForbidden, 'x', { status: 404 }), true],
    [new SdkHttpError(SdkErrorCode.ClientHttpForbidden, 'x', { status: 408 }), false],
    [new SdkHttpError(SdkErrorCode.ClientHttpForbidden, 'x', { status: 429 }), false],
    [new SdkHttpError(SdkErrorCode.ClientHttpForbidden, 'x', { status: 500 }), false],
  ])('classifies permanent startup failure status (%s)', (error, expected) => {
    expect(isPermanentStartupFailure(error)).toBe(expected)
  })
})

describe('local failure codes', () => {
  it('rejects an elapsed deadline as MCP_TIMEOUT', async () => {
    await expect(withDeadline(new Promise(() => {}), 1, 'MCP operation timed out')).rejects.toMatchObject({
      name: 'McpLocalError', code: 'MCP_TIMEOUT', message: 'MCP operation timed out',
    })
  })

  it('reports an unconfigured credential as MCP_CREDENTIAL_NOT_FOUND', async () => {
    const failure = resolveTemplateString('${credential:MISSING}', 'env.TOKEN', async () => undefined)
    await expect(failure).rejects.toBeInstanceOf(MissingTemplateValue)
    await expect(failure).rejects.toMatchObject({ name: 'McpLocalError', code: 'MCP_CREDENTIAL_NOT_FOUND' })
  })

  it('keeps a local failure unchanged when classifying a request failure', () => {
    const closed = new McpLocalError('MCP connection closed', 'MCP_CONNECTION_CLOSED')
    expect(mcpRequestError(closed, 'resources/read', () => 'replaced')).toBe(closed)
  })

  it('keeps the original failure as cause only when no redaction applies', () => {
    const failure = new Error('rejected secret-value')
    expect(mcpRequestError(failure, 'resources/read')).toMatchObject({
      message: 'MCP resources/read failed: Error: rejected secret-value', cause: failure,
    })
    const redacted = mcpRequestError(failure, 'resources/read', text => text.replace('secret-value', '[redacted]'))
    expect(redacted.message).toBe('MCP resources/read failed: Error: rejected [redacted]')
    expect(redacted.cause).toBeUndefined()
  })
})

describe('session rejection', () => {
  const post = (status: number, text: string | null): SdkHttpError =>
    new SdkHttpError(SdkErrorCode.ClientHttpNotImplemented, `Error POSTing to endpoint: ${text}`, { status, text })
  const stream = new SdkHttpError(SdkErrorCode.ClientHttpFailedToOpenStream, 'Failed to open SSE stream: Not Found', { status: 404 })

  it.each([
    [404, 'Session not found'],
    [404, null],
    [400, 'Bad Request: No valid session ID provided'],
    [400, '{"jsonrpc":"2.0","error":{"code":-32000,"message":"Bad Request: Server not initialized"},"id":null}'],
  ])('reads a POST answered with %i %s as a session the server no longer knows', (status, text) => {
    expect(sessionRejected(post(status, text))).toBe(true)
  })

  it.each([
    [400, 'Bad Request: invalid JSON'],
    [400, null],
    [500, 'session store unavailable'],
  ])('reads a POST answered with %i %s as an ordinary request failure', (status, text) => {
    expect(sessionRejected(post(status, text))).toBe(false)
  })

  it('keeps a refused event stream apart from a rejected session', () => {
    expect(sessionRejected(stream)).toBe(false)
    expect(eventStreamRefused(stream)).toBe(true)
    expect(eventStreamRefused(post(404, 'Session not found'))).toBe(false)
    expect(sessionRejected(new TypeError('fetch failed'))).toBe(false)
    expect(eventStreamRefused(new TypeError('fetch failed'))).toBe(false)
  })
})

describe('redactSecrets', () => {
  it('replaces every occurrence, longest secret first', () => {
    expect(redactSecrets('token token-long token', ['token', 'token-long'])).toBe('[redacted] [redacted] [redacted]')
  })

  it('returns the text unchanged without secrets', () => {
    expect(redactSecrets('plain', [])).toBe('plain')
  })
})
