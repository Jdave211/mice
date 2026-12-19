/**
 * GitHub OAuth device-flow authorization for a project-owned Mice OAuth App.
 * Uses only the public client ID, prints the one-time code, polls GitHub, and
 * returns an access token. Secrets are never embedded in the source tree.
 * @module @mice-ai/mice-local-tui/github-device-flow
 */

import { HarnessError } from '@mice-ai/mice-error'

/** Scopes requested from the GitHub MCP connector's OAuth app. */
export const GITHUB_DEVICE_FLOW_SCOPES = 'repo read:org read:user user:email'

const GITHUB_DEVICE_CODE_URL = 'https://github.com/login/device/code'
const GITHUB_TOKEN_URL = 'https://github.com/login/oauth/access_token'

/** Callbacks and injectable transport dependencies for one device authorization. */
export interface GitHubDeviceFlowOptions {
  /** Public client ID of the registered Mice GitHub OAuth App. */
  readonly clientId: string
  /** Requested scopes; defaults to the GitHub MCP connector set. */
  readonly scopes?: string | undefined
  /** Cancels polling and in-flight requests. */
  readonly signal?: AbortSignal | undefined
  /** Notifies the user of the verification URL and code. */
  readonly notice?: ((text: string) => void) | undefined
  /** Updates the terminal progress label while waiting. */
  readonly progress?: ((text: string) => void) | undefined
  /** Opens the verification URL in the default browser. */
  readonly openUrl?: ((url: string) => void) | undefined
  /** Fetch implementation; defaults to the global fetch. */
  readonly fetch?: typeof fetch | undefined
  /** Delay implementation; primarily for tests. */
  readonly sleep?: ((ms: number, signal?: AbortSignal) => Promise<void>) | undefined
  /** Clock used for expiry checks; primarily for tests. */
  readonly now?: (() => number) | undefined
}

interface DeviceCodeResponse {
  readonly deviceCode: string
  readonly userCode: string
  readonly verificationUri: string
  readonly expiresInSeconds: number
  readonly intervalSeconds: number
}

function isAborted(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true
}

function recordOf(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {}
  return Object.fromEntries(Object.entries(value))
}

function bounded(value: string, max = 200): string {
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (isAborted(signal)) {
      resolve()
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = (): void => {
      clearTimeout(timer)
      resolve()
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

async function postForm(
  fetchFn: typeof fetch,
  url: string,
  body: URLSearchParams,
  signal: AbortSignal | undefined,
  label: string,
): Promise<Record<string, unknown>> {
  const init: RequestInit = {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
  }
  if (signal !== undefined) init.signal = signal
  let response: Response
  try {
    response = await fetchFn(url, init)
  } catch (error: unknown) {
    if (isAborted(signal)) throw error
    throw new HarnessError(`${label} request failed: ${bounded(String(error))}`, 'GITHUB_DEVICE_FLOW_FAILED')
  }
  const text = await response.text()
  if (!response.ok) {
    throw new HarnessError(`${label} failed with HTTP ${String(response.status)}: ${bounded(text)}`, 'GITHUB_DEVICE_FLOW_FAILED')
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (_invalidJson) {
    // GitHub replaces error payloads with a bounded message instead of reflecting raw markup.
    throw new HarnessError(`${label} returned invalid JSON: ${bounded(text)}`, 'GITHUB_DEVICE_FLOW_FAILED')
  }
  return recordOf(parsed)
}

function parseDeviceCode(payload: Record<string, unknown>): DeviceCodeResponse {
  const initialError = typeof payload.error === 'string' ? payload.error : ''
  if (initialError !== '') {
    const description = typeof payload.error_description === 'string' ? `: ${bounded(payload.error_description)}` : ''
    throw new HarnessError(`GitHub device authorization failed (${initialError}${description}).`, 'GITHUB_DEVICE_FLOW_FAILED')
  }
  const deviceCode = typeof payload.device_code === 'string' ? payload.device_code : ''
  const userCode = typeof payload.user_code === 'string' ? payload.user_code : ''
  const verificationUri = typeof payload.verification_uri === 'string' ? payload.verification_uri : ''
  if (deviceCode === '' || userCode === '' || verificationUri === '') {
    throw new HarnessError('GitHub device authorization response is missing required fields.', 'GITHUB_DEVICE_FLOW_FAILED')
  }
  const expiresIn = typeof payload.expires_in === 'number' && Number.isFinite(payload.expires_in) && payload.expires_in > 0
    ? payload.expires_in
    : 900
  const interval = typeof payload.interval === 'number' && Number.isFinite(payload.interval) && payload.interval > 0
    ? payload.interval
    : 5
  return {
    deviceCode,
    userCode,
    verificationUri,
    expiresInSeconds: expiresIn,
    intervalSeconds: interval,
  }
}

/**
 * Run the GitHub device authorization flow and return an access token.
 * Returns `undefined` when the user cancels, denies the request, or aborts.
 * @param options - public client ID, callbacks, abort signal, and optional transport overrides.
 * @returns a GitHub access token, or `undefined` when authorization is cancelled or denied.
 */
export async function authorizeGitHubDeviceFlow(options: GitHubDeviceFlowOptions): Promise<string | undefined> {
  if (isAborted(options.signal)) return undefined
  const fetchFn = options.fetch ?? fetch
  const sleep = options.sleep ?? delay
  const now = options.now ?? (() => Date.now())
  const scopes = options.scopes ?? GITHUB_DEVICE_FLOW_SCOPES

  let initialPayload: Record<string, unknown>
  try {
    initialPayload = await postForm(fetchFn, GITHUB_DEVICE_CODE_URL, new URLSearchParams({
      client_id: options.clientId,
      scope: scopes,
    }), options.signal, 'GitHub device authorization')
  } catch (error: unknown) {
    if (isAborted(options.signal)) return undefined
    throw error
  }
  const device = parseDeviceCode(initialPayload)
  options.notice?.(`  Open ${device.verificationUri} and enter code ${device.userCode} to authorize Mice.`)
  options.openUrl?.(device.verificationUri)
  options.progress?.('Waiting for GitHub authorization in the browser…')

  const deadline = now() + device.expiresInSeconds * 1000
  let intervalMs = device.intervalSeconds * 1000
  for (;;) {
    if (isAborted(options.signal)) return undefined
    if (now() >= deadline) {
      throw new HarnessError('GitHub device authorization expired; run /connect github again.', 'GITHUB_DEVICE_FLOW_EXPIRED')
    }
    await sleep(intervalMs, options.signal)
    if (isAborted(options.signal)) return undefined
    if (now() >= deadline) {
      throw new HarnessError('GitHub device authorization expired; run /connect github again.', 'GITHUB_DEVICE_FLOW_EXPIRED')
    }
    let payload: Record<string, unknown>
    try {
      payload = await postForm(fetchFn, GITHUB_TOKEN_URL, new URLSearchParams({
        client_id: options.clientId,
        device_code: device.deviceCode,
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      }), options.signal, 'GitHub device token')
    } catch (error: unknown) {
      if (isAborted(options.signal)) return undefined
      throw error
    }
    const token = typeof payload.access_token === 'string' ? payload.access_token.trim() : ''
    if (token !== '') return token
    const error = typeof payload.error === 'string' ? payload.error : ''
    if (error === 'authorization_pending') continue
    if (error === 'slow_down') {
      const serverInterval = typeof payload.interval === 'number' && Number.isFinite(payload.interval) && payload.interval > 0
        ? payload.interval * 1000
        : intervalMs + 5000
      intervalMs = Math.max(intervalMs + 5000, serverInterval)
      continue
    }
    if (error === 'access_denied') return undefined
    if (error === 'expired_token') {
      throw new HarnessError('GitHub device authorization expired; run /connect github again.', 'GITHUB_DEVICE_FLOW_EXPIRED')
    }
    if (error === 'device_flow_disabled') {
      throw new HarnessError('GitHub device flow is disabled for the Mice OAuth app; enable Device Flow in the app settings.', 'GITHUB_DEVICE_FLOW_FAILED')
    }
    const description = typeof payload.error_description === 'string' ? `: ${bounded(payload.error_description)}` : ''
    throw new HarnessError(`GitHub device authorization failed (${error === '' ? 'unknown error' : error}${description}).`, 'GITHUB_DEVICE_FLOW_FAILED')
  }
}
