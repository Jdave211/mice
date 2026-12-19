import { afterEach, describe, expect, it, vi } from 'vitest'
import { authorizeGitHubDeviceFlow } from '../src/github-device-flow.ts'

afterEach(() => {
  vi.unstubAllGlobals()
})

function jsonResponse(body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

function deviceCodeResponse(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    device_code: 'device-123',
    user_code: 'ABCD-EFGH',
    verification_uri: 'https://github.com/login/device',
    expires_in: 900,
    interval: 2,
    ...overrides,
  }
}

function recordingFetch(responses: readonly (Response | Error)[]) {
  const calls: Array<{ url: string; init: RequestInit | undefined }> = []
  let index = 0
  const fetchFn: typeof fetch = async (input, init) => {
    calls.push({ url: String(input), init })
    const response = responses[index]
    index += 1
    if (response === undefined) throw new Error('unexpected fetch call')
    if (response instanceof Error) throw response
    return response
  }
  return { calls, fetchFn }
}

describe('GitHub device flow', () => {
  it('shows the user code, polls through pending and slow_down responses, and returns the token', async () => {
    const { calls, fetchFn } = recordingFetch([
      jsonResponse(deviceCodeResponse()),
      jsonResponse({ error: 'authorization_pending' }),
      jsonResponse({ error: 'slow_down', interval: 5 }),
      jsonResponse({ access_token: 'gho_test_token', token_type: 'bearer' }),
    ])
    const notices: string[] = []
    const progress: string[] = []
    const opened: string[] = []
    const sleeps: number[] = []
    const token = await authorizeGitHubDeviceFlow({
      clientId: 'mice-public-client-id',
      fetch: fetchFn,
      sleep: async (ms) => { sleeps.push(ms) },
      notice: (text) => { notices.push(text) },
      progress: (label) => { progress.push(label) },
      openUrl: (url) => { opened.push(url) },
    })
    expect(token).toBe('gho_test_token')
    expect(notices).toEqual(['  Open https://github.com/login/device and enter code ABCD-EFGH to authorize Mice.'])
    expect(progress).toEqual(['Waiting for GitHub authorization in the browser…'])
    expect(opened).toEqual(['https://github.com/login/device'])
    expect(sleeps).toEqual([2000, 2000, 7000])
    expect(calls.map(call => call.url)).toEqual([
      'https://github.com/login/device/code',
      'https://github.com/login/oauth/access_token',
      'https://github.com/login/oauth/access_token',
      'https://github.com/login/oauth/access_token',
    ])
    const initialBody = new URLSearchParams(String(calls[0]?.init?.body))
    expect(initialBody.get('client_id')).toBe('mice-public-client-id')
    expect(initialBody.get('scope')).toBe('repo read:org read:user user:email')
    const tokenBody = new URLSearchParams(String(calls[3]?.init?.body))
    expect(tokenBody.get('client_id')).toBe('mice-public-client-id')
    expect(tokenBody.get('device_code')).toBe('device-123')
    expect(tokenBody.get('grant_type')).toBe('urn:ietf:params:oauth:grant-type:device_code')
    expect(calls[0]?.init?.headers).toMatchObject({ Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' })
  })

  it('uses global fetch, default timing, and custom scopes when transport overrides are absent', async () => {
    const calls: Array<{ url: string; body: string }> = []
    const fetchFn: typeof fetch = async (input, init) => {
      calls.push({ url: String(input), body: String(init?.body) })
      if (calls.length === 1) {
        return jsonResponse(deviceCodeResponse({ interval: 0.001 }))
      }
      return jsonResponse({ access_token: 'gho_default_transport' })
    }
    vi.stubGlobal('fetch', fetchFn)
    const token = await authorizeGitHubDeviceFlow({ clientId: 'mice-client', scopes: 'read:user' })
    expect(token).toBe('gho_default_transport')
    expect(calls).toHaveLength(2)
    expect(new URLSearchParams(calls[0]?.body).get('scope')).toBe('read:user')
  })

  it('returns undefined when access is denied, the caller aborts, or sleep is aborted', async () => {
    const denied = recordingFetch([
      jsonResponse(deviceCodeResponse()),
      jsonResponse({ error: 'access_denied' }),
    ])
    expect(await authorizeGitHubDeviceFlow({
      clientId: 'mice-client',
      fetch: denied.fetchFn,
      sleep: async () => undefined,
      now: () => 0,
    })).toBeUndefined()

    const aborted = recordingFetch([])
    const controller = new AbortController()
    controller.abort()
    expect(await authorizeGitHubDeviceFlow({
      clientId: 'mice-client',
      fetch: aborted.fetchFn,
      signal: controller.signal,
    })).toBeUndefined()
    expect(aborted.calls).toEqual([])

    const abortOnNotice = new AbortController()
    const noticeAbort = await authorizeGitHubDeviceFlow({
      clientId: 'mice-client',
      fetch: recordingFetch([jsonResponse(deviceCodeResponse({ interval: 60 }))]).fetchFn,
      signal: abortOnNotice.signal,
      now: () => 0,
      notice: () => { queueMicrotask(() => { abortOnNotice.abort() }) },
    })
    expect(noticeAbort).toBeUndefined()

    const abortAtLoop = new AbortController()
    const loopAbort = await authorizeGitHubDeviceFlow({
      clientId: 'mice-client',
      fetch: recordingFetch([jsonResponse(deviceCodeResponse({ interval: 60 }))]).fetchFn,
      signal: abortAtLoop.signal,
      now: () => 0,
      progress: () => { abortAtLoop.abort() },
    })
    expect(loopAbort).toBeUndefined()

    const abortAtDelay = new AbortController()
    let nowCalls = 0
    const delayAbort = await authorizeGitHubDeviceFlow({
      clientId: 'mice-client',
      fetch: recordingFetch([jsonResponse(deviceCodeResponse({ interval: 60 }))]).fetchFn,
      signal: abortAtDelay.signal,
      now: () => {
        nowCalls += 1
        if (nowCalls === 2) abortAtDelay.abort()
        return 0
      },
    })
    expect(delayAbort).toBeUndefined()
  })

  it('explains disabled device flow and expired authorization errors', async () => {
    const disabled = recordingFetch([
      jsonResponse(deviceCodeResponse()),
      jsonResponse({ error: 'device_flow_disabled' }),
    ])
    await expect(authorizeGitHubDeviceFlow({
      clientId: 'mice-client',
      fetch: disabled.fetchFn,
      sleep: async () => undefined,
      now: () => 0,
    })).rejects.toThrow('GitHub device flow is disabled for the Mice OAuth app; enable Device Flow in the app settings.')

    const expiredToken = recordingFetch([
      jsonResponse(deviceCodeResponse()),
      jsonResponse({ error: 'expired_token' }),
    ])
    await expect(authorizeGitHubDeviceFlow({
      clientId: 'mice-client',
      fetch: expiredToken.fetchFn,
      sleep: async () => undefined,
      now: () => 0,
    })).rejects.toThrow('GitHub device authorization expired; run /connect github again.')

    let clockCalls = 0
    const expiredBeforePoll = recordingFetch([jsonResponse(deviceCodeResponse({ expires_in: 10 }))])
    await expect(authorizeGitHubDeviceFlow({
      clientId: 'mice-client',
      fetch: expiredBeforePoll.fetchFn,
      sleep: async () => undefined,
      now: () => {
        clockCalls += 1
        return clockCalls === 1 ? 0 : 11_000
      },
    })).rejects.toThrow('GitHub device authorization expired; run /connect github again.')

    let clock = 0
    const expiredAfterSleep = recordingFetch([jsonResponse(deviceCodeResponse({ expires_in: 10 }))])
    await expect(authorizeGitHubDeviceFlow({
      clientId: 'mice-client',
      fetch: expiredAfterSleep.fetchFn,
      sleep: async () => { clock = 11_000 },
      now: () => clock,
    })).rejects.toThrow('GitHub device authorization expired; run /connect github again.')
  })

  it('uses fallback lifetimes and handles a slow_down response without an interval', async () => {
    const raw = new Response('{"device_code":"device-raw","user_code":"RAW-CODE","verification_uri":"https://github.com/login/device","expires_in":1e999,"interval":0}', {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
    const { fetchFn } = recordingFetch([
      raw,
      jsonResponse({ error: 'slow_down' }),
      jsonResponse({ access_token: 'gho_slow_token' }),
    ])
    const sleeps: number[] = []
    expect(await authorizeGitHubDeviceFlow({
      clientId: 'mice-client',
      fetch: fetchFn,
      sleep: async (ms) => { sleeps.push(ms) },
      now: () => 0,
    })).toBe('gho_slow_token')
    expect(sleeps).toEqual([5000, 10_000])

    const missingDefaults = recordingFetch([
      jsonResponse({ device_code: 'device-default', user_code: 'DEF-CODE', verification_uri: 'https://github.com/login/device' }),
      jsonResponse({ access_token: 'gho_default_token' }),
    ])
    expect(await authorizeGitHubDeviceFlow({
      clientId: 'mice-client',
      fetch: missingDefaults.fetchFn,
      sleep: async () => undefined,
      now: () => 0,
    })).toBe('gho_default_token')
  })

  it('rejects initial OAuth errors, HTTP failures, network failures, and invalid JSON', async () => {
    const longDescription = 'x'.repeat(300)
    const described = recordingFetch([
      jsonResponse({ error: 'invalid_client', error_description: longDescription }),
    ])
    await expect(authorizeGitHubDeviceFlow({
      clientId: 'mice-client',
      fetch: described.fetchFn,
    })).rejects.toThrow('GitHub device authorization failed (invalid_client:')

    const undecorated = recordingFetch([jsonResponse({ error: 'unsupported_grant_type' })])
    await expect(authorizeGitHubDeviceFlow({
      clientId: 'mice-client',
      fetch: undecorated.fetchFn,
    })).rejects.toThrow('GitHub device authorization failed (unsupported_grant_type).')

    const httpFailure: typeof fetch = async () => new Response('upstream unavailable', { status: 503 })
    await expect(authorizeGitHubDeviceFlow({
      clientId: 'mice-client',
      fetch: httpFailure,
    })).rejects.toThrow('GitHub device authorization failed with HTTP 503: upstream unavailable')

    const networkFailure = recordingFetch([new Error('network down')])
    await expect(authorizeGitHubDeviceFlow({
      clientId: 'mice-client',
      fetch: networkFailure.fetchFn,
    })).rejects.toThrow('GitHub device authorization request failed: Error: network down')

    const htmlFetch: typeof fetch = async () => new Response('<html>not json</html>', { status: 200 })
    await expect(authorizeGitHubDeviceFlow({
      clientId: 'mice-client',
      fetch: htmlFetch,
    })).rejects.toThrow('GitHub device authorization returned invalid JSON: <html>not json</html>')
  })

  it('rejects incomplete or non-object device responses', async () => {
    for (const body of [
      { user_code: 'ONLY-CODE' },
      { device_code: 'ONLY-DEVICE' },
      { device_code: 'D', user_code: 'U' },
    ]) {
      const { fetchFn } = recordingFetch([jsonResponse(body)])
      await expect(authorizeGitHubDeviceFlow({
        clientId: 'mice-client',
        fetch: fetchFn,
      })).rejects.toThrow('GitHub device authorization response is missing required fields.')
    }
    for (const raw of ['[]', 'null', '42']) {
      const fetchFn: typeof fetch = async () => new Response(raw, { status: 200 })
      await expect(authorizeGitHubDeviceFlow({
        clientId: 'mice-client',
        fetch: fetchFn,
      })).rejects.toThrow('GitHub device authorization response is missing required fields.')
    }
  })

  it('handles token polling failures and unexpected token responses', async () => {
    const tokenFailure = recordingFetch([
      jsonResponse(deviceCodeResponse()),
      new Error('token endpoint down'),
    ])
    await expect(authorizeGitHubDeviceFlow({
      clientId: 'mice-client',
      fetch: tokenFailure.fetchFn,
      sleep: async () => undefined,
      now: () => 0,
    })).rejects.toThrow('GitHub device token request failed: Error: token endpoint down')

    const tokenAbort = new AbortController()
    let tokenCalls = 0
    const abortedTokenFetch: typeof fetch = async () => {
      tokenCalls += 1
      if (tokenCalls === 1) return jsonResponse(deviceCodeResponse())
      tokenAbort.abort()
      throw new Error('aborted token request')
    }
    expect(await authorizeGitHubDeviceFlow({
      clientId: 'mice-client',
      fetch: abortedTokenFetch,
      signal: tokenAbort.signal,
      sleep: async () => undefined,
      now: () => 0,
    })).toBeUndefined()

    const initialAbort = new AbortController()
    const abortedInitialFetch: typeof fetch = async () => {
      initialAbort.abort()
      throw new Error('aborted device request')
    }
    expect(await authorizeGitHubDeviceFlow({
      clientId: 'mice-client',
      fetch: abortedInitialFetch,
      signal: initialAbort.signal,
    })).toBeUndefined()

    const unknown = recordingFetch([
      jsonResponse(deviceCodeResponse()),
      jsonResponse({}),
    ])
    await expect(authorizeGitHubDeviceFlow({
      clientId: 'mice-client',
      fetch: unknown.fetchFn,
      sleep: async () => undefined,
      now: () => 0,
    })).rejects.toThrow('GitHub device authorization failed (unknown error).')

    const describedError = recordingFetch([
      jsonResponse(deviceCodeResponse()),
      jsonResponse({ error: 'server_error', error_description: 'try later' }),
    ])
    await expect(authorizeGitHubDeviceFlow({
      clientId: 'mice-client',
      fetch: describedError.fetchFn,
      sleep: async () => undefined,
      now: () => 0,
    })).rejects.toThrow('GitHub device authorization failed (server_error: try later).')
  })
})
