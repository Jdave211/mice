/**
 * Host-side connector lifecycle for `/connect`: stores tokens and app-client
 * secrets in the local credential store, writes one managed MCP server row per
 * connected service, runs OAuth browser authorization when needed, and reports
 * live status from the MCP manager.
 * @module @mice-ai/mice-local-tui/connector-control
 */

import { createHash } from 'node:crypto'
import { execFile, spawn } from 'node:child_process'
import { credentialRef, type CredentialRef } from '@mice-ai/mice-credentials'
import type { McpOAuthAttemptId } from '@mice-ai/mice-mcp-client/types'
import { HarnessError } from '@mice-ai/mice-error'
import { authorizeGitHubDeviceFlow } from './github-device-flow.ts'
import {
  CONNECTOR_CATALOG,
  findConnector,
  type ConnectorConnectCallbacks,
  type ConnectorControl,
  type ConnectorOutcome,
  type ConnectorSpec,
  type ConnectorState,
  type ConnectorStatus,
  type OAuthConnectorAuth,
  type OAuthTokenFallback,
  type StdioConnectorAuth,
  type TokenConnectorAuth,
} from './connectors.ts'

/** Module specifier of one managed MCP server row. */
export const MCP_MANAGER_SERVER_PLUGIN = '@mice-ai/mice-mcp-manager/server'

/** One profile row readable by the connector manager. */
export interface ConnectorEditorRow {
  /** Loader entry id. */
  readonly id: string
  /** Plugin module specifier of the row. */
  readonly name: string
  /** Raw row config as written in the profile patch. */
  readonly config: Readonly<Record<string, unknown>>
  /** Whether the active profile patch directly inserted the row. */
  readonly inserted: boolean
}

/** Profile row editing operations used by connectors. */
export interface ConnectorEditor {
  /** Read active profile rows with their plugin name and config. */
  rows(): readonly ConnectorEditorRow[]
  /** Insert one row into the active profile patch and start it. */
  insert(row: { id: string; name: string; config: Record<string, unknown> }): Promise<void>
  /** Update one existing managed row's config in place. */
  update(id: string, config: Record<string, unknown>): Promise<void>
  /** Remove one previously inserted row by id. */
  remove(id: string): Promise<void>
}

/** Minimal credential operations used by connectors. */
export interface ConnectorCredentialsStore {
  /** Report whether one credential reference is configured. */
  describe(ref: CredentialRef): Promise<{ configured: boolean; source?: string }>
  /** Resolve one stored or ambient credential value. */
  resolve(ref: CredentialRef): Promise<{ value: string } | undefined>
  /** Save one non-empty secret in the managed store. */
  set(ref: CredentialRef, value: string): Promise<void>
  /** Remove one secret from the managed store. */
  unset(ref: CredentialRef): Promise<void>
}

/** One managed MCP server's status as read from the manager. */
export interface ConnectorManagerStatus {
  /** Current connection state. */
  readonly state: string
  /** Registered tools once connected. */
  readonly toolCount?: number
  /** Most recent connection failure. */
  readonly lastError?: string
  /** Current reconnect attempt. */
  readonly attempt?: number
  /** Maximum reconnect attempts per outage. */
  readonly maxAttempts?: number
}

/** One managed MCP server's active OAuth attempt. */
export interface ConnectorManagerAuthorization {
  /** Attempt id cancelled on abort. */
  readonly id: McpOAuthAttemptId
  /** Attempt phase. */
  readonly phase: string
  /** Browser authorization URL while waiting for the user. */
  readonly authorizationUrl?: string
  /** Redacted failure when the attempt failed. */
  readonly lastError?: string
}

/** One managed MCP server listed by the manager. */
export interface ConnectorManagerView {
  /** Server name, matching the catalog connector id. */
  readonly name: string
  /** Current runtime status. */
  readonly status: ConnectorManagerStatus
  /** Active authorization attempt when present. */
  readonly authorization?: ConnectorManagerAuthorization
}

/** MCP manager operations used by connectors. */
export interface ConnectorManager {
  /** Read every configured or registered managed server. */
  list(): readonly ConnectorManagerView[]
  /** Start explicit OAuth browser authorization and return the active attempt. */
  startAuthorization(name: string): Promise<ConnectorManagerAuthorization>
  /** Cancel one OAuth attempt. */
  cancelAuthorization(name: string, id: McpOAuthAttemptId): Promise<void>
  /** Sign out an OAuth server, deleting its saved grant. */
  signOut(name: string): Promise<void>
}

type GitHubDeviceFlowRunner = (
  clientId: string,
  callbacks: ConnectorConnectCallbacks,
  signal?: AbortSignal,
) => Promise<string | undefined>

/** Services used to drive connector connections. */
export interface ConnectorControlServices {
  /** Profile patch editor; required to persist connector rows. */
  readonly editor?: ConnectorEditor | undefined
  /** Local credential store; secrets and tokens are stored here. */
  readonly credentials?: ConnectorCredentialsStore | undefined
  /** Shared MCP manager; manages live server instances and OAuth attempts. */
  readonly manager?: ConnectorManager | undefined
  /** Host web server origin used for OAuth loopback callbacks. */
  readonly webServer?: { getOrigin(): string } | undefined
  /** Override browser opening, primarily for tests. */
  readonly openUrl?: ((url: string) => void) | undefined
  /** Status poll interval in milliseconds; defaults to 250. */
  readonly pollMs?: number | undefined
  /** Connection and authorization wait budget in milliseconds; defaults to 300000. */
  readonly waitTimeoutMs?: number | undefined
  /** Resolve an existing GitHub CLI login token without printing it; primarily for tests. */
  readonly githubCliToken?: (() => Promise<string | undefined>) | undefined
  /** Run the Mice-owned GitHub device authorization flow; primarily for tests. */
  readonly githubDeviceFlow?: GitHubDeviceFlowRunner | undefined
  /** Default public client ID of the project-owned Mice GitHub OAuth App. */
  readonly sharedGitHubClientId?: string | undefined
}

const DEFAULT_POLL_MS = 250
const DEFAULT_WAIT_TIMEOUT_MS = 300_000
const TOKEN_CREDENTIALS_HINT = 'stored privately in $MICE_HOME/.credentials.yaml (mode 600)'

function rowIdFor(spec: ConnectorSpec): string {
  return `connector-${spec.id}`
}

function managedRowFor(rows: readonly ConnectorEditorRow[], spec: ConnectorSpec): ConnectorEditorRow | undefined {
  const rowId = rowIdFor(spec)
  return rows.find(row => row.id === rowId && row.name === MCP_MANAGER_SERVER_PLUGIN)
    ?? rows.find(row => row.name === MCP_MANAGER_SERVER_PLUGIN && row.config.serverName === spec.id)
}

function conflictingRow(rows: readonly ConnectorEditorRow[], spec: ConnectorSpec): ConnectorEditorRow | undefined {
  const owned = managedRowFor(rows, spec)
  if (owned !== undefined) return undefined
  return rows.find(row => row.name !== MCP_MANAGER_SERVER_PLUGIN && row.config.serverName === spec.id)
}

function headerRowConfig(
  spec: ConnectorSpec,
  url: string,
  headerName: string,
  headerPrefix: string,
  credentialRefName: string,
): Record<string, unknown> {
  return {
    serverName: spec.id,
    transport: 'streamable-http',
    url,
    headers: {
      [headerName]: `${headerPrefix}\${credential:${credentialRefName}}`,
    },
    toolLoading: spec.toolLoading ?? 'on-demand',
  }
}

function tokenRowConfig(spec: ConnectorSpec, auth: TokenConnectorAuth): Record<string, unknown> {
  return headerRowConfig(spec, auth.url, auth.headerName, auth.headerPrefix, auth.credentialRef)
}

function stdioRowConfig(spec: ConnectorSpec, auth: StdioConnectorAuth): Record<string, unknown> {
  return {
    serverName: spec.id,
    transport: 'stdio',
    command: auth.command,
    args: [...auth.args],
    toolLoading: spec.toolLoading ?? 'on-demand',
  }
}

function oauthRowConfig(spec: ConnectorSpec, auth: OAuthConnectorAuth, clientId: string | undefined): Record<string, unknown> {
  const oauth: Record<string, unknown> = {
    credentialKey: `mcp-client/${spec.id}`,
    clientName: 'Mice',
  }
  if (auth.scope !== undefined) oauth.scope = auth.scope
  if (auth.appClient !== undefined) {
    if (clientId === undefined || clientId === '') {
      throw new HarnessError(`${spec.name} requires a registered ${auth.appClient.provider} OAuth client ID`, 'CONNECTOR_CLIENT_ID_REQUIRED')
    }
    oauth.clientId = clientId
    oauth.clientSecretRef = auth.appClient.clientSecretRef
  }
  return {
    serverName: spec.id,
    transport: 'streamable-http',
    url: auth.url,
    oauth,
    toolLoading: spec.toolLoading ?? 'on-demand',
  }
}

function oauthCallbackPath(credentialKey: string): string {
  return `/mcp/oauth/callback/${createHash('sha256').update(credentialKey).digest('hex')}`
}

function launchBrowser(url: string): void {
  let command = 'xdg-open'
  let args = [url]
  if (process.platform === 'darwin') {
    command = 'open'
  } else if (process.platform === 'win32') {
    command = 'cmd'
    args = ['/c', 'start', '', url]
  }
  const child = spawn(command, args, { detached: true, stdio: 'ignore' })
  child.on('error', () => {
    // The authorization URL is printed in the terminal, so a missing browser launcher is non-fatal.
  })
  child.unref()
}

function openExternalUrl(url: string): void {
  try {
    launchBrowser(url)
  } catch (_openFailed) {
    // The authorization URL is printed in the terminal, so a missing browser launcher is non-fatal.
  }
}

function defaultGitHubCliToken(): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile('gh', ['auth', 'token'], { timeout: 5000, maxBuffer: 4096, encoding: 'utf8' }, (error, stdout) => {
      if (error !== null) {
        // A missing or signed-out GitHub CLI falls back to configuration guidance instead of an OAuth app prompt.
        resolve(undefined)
        return
      }
      const token = stdout.trim()
      resolve(token === '' ? undefined : token)
    })
  })
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => { setTimeout(resolve, ms) })
}

function waitTimedOut(now: number, deadline: number, label: string): void {
  if (now >= deadline) throw new HarnessError(`Timed out waiting for ${label}.`, 'CONNECTOR_TIMEOUT')
}

function authDetail(spec: ConnectorSpec): string {
  if (spec.auth.kind === 'token') return `token needed (${spec.auth.credentialRef})`
  if (spec.auth.kind === 'stdio') return spec.auth.label
  if (spec.auth.appClient !== undefined) {
    const fallback = spec.auth.tokenFallback === undefined ? '' : ` or ${spec.auth.tokenFallback.credentialRef}`
    return `${spec.auth.appClient.provider} app setup needed${fallback}`
  }
  if (spec.auth.tokenFallback !== undefined) {
    const label = spec.auth.tokenFallback.cliToken === 'github-cli' ? 'GitHub CLI login' : 'browser sign-in'
    return `${label} or ${spec.auth.tokenFallback.credentialRef}`
  }
  return 'browser sign-in'
}

function statusFromManager(view: ConnectorManagerView): ConnectorStatus {
  const status = view.status
  let state: ConnectorState
  let detail: string | undefined
  if (status.state === 'connected') state = 'connected'
  else if (status.state === 'connecting') state = 'connecting'
  else if (status.state === 'reconnecting') {
    state = 'connecting'
    detail = status.attempt === undefined || status.maxAttempts === undefined ? 'reconnecting' : `retrying ${status.attempt}/${status.maxAttempts}`
  } else if (status.state === 'waiting-authorization') {
    state = 'authorizing'
    if (view.authorization?.phase === 'waiting-browser') detail = 'browser sign-in open'
    else detail = 'sign-in required'
  } else if (status.state === 'waiting-credentials') {
    state = 'needs-setup'
    detail = 'missing credential'
  } else if (status.state === 'failed') {
    state = 'error'
    detail = status.lastError ?? 'connection failed'
  } else if (status.state === 'disabled') {
    state = 'available'
    detail = 'off'
  } else if (status.state === 'closed') {
    state = 'error'
    detail = 'connection closed'
  } else {
    state = 'available'
    detail = status.state
  }
  return {
    id: view.name,
    state,
    ...detail === undefined ? {} : { detail },
    ...status.toolCount === undefined ? {} : { toolCount: status.toolCount },
  }
}

function connectedMessage(spec: ConnectorSpec, status: ConnectorManagerStatus): string {
  const tools = status.toolCount === undefined ? '' : ` · ${status.toolCount} tools`
  return `${spec.name} connected${tools}`
}

/**
 * Create the connector control used by the interactive terminal app.
 * @param services - host services and optional test overrides.
 * @returns connector list/connect/disconnect operations.
 */
export function createConnectorControl(services: ConnectorControlServices): ConnectorControl {
  const pollMs = services.pollMs ?? DEFAULT_POLL_MS
  const waitTimeoutMs = services.waitTimeoutMs ?? DEFAULT_WAIT_TIMEOUT_MS
  const openUrl = services.openUrl ?? openExternalUrl
  const githubCliToken = services.githubCliToken ?? defaultGitHubCliToken
  const githubDeviceFlow = services.githubDeviceFlow ?? ((clientId, callbacks, signal) =>
    authorizeGitHubDeviceFlow({
      clientId,
      signal,
      notice: callbacks.notice,
      progress: callbacks.progress,
      openUrl,
    }))

  const requireEditor = (): ConnectorEditor => {
    if (services.editor === undefined) throw new HarnessError('connector setup requires the profile configuration editor', 'CONNECTOR_EDITOR_UNAVAILABLE')
    return services.editor
  }
  const requireManager = (): ConnectorManager => {
    if (services.manager === undefined) throw new HarnessError('connector setup requires the MCP manager', 'CONNECTOR_MANAGER_UNAVAILABLE')
    return services.manager
  }
  const requireCredentials = (): ConnectorCredentialsStore => {
    if (services.credentials === undefined) throw new HarnessError('connector setup requires the credentials store', 'CONNECTOR_CREDENTIALS_UNAVAILABLE')
    return services.credentials
  }

  async function askRequired(callbacks: ConnectorConnectCallbacks, question: string, label: string): Promise<string | undefined> {
    for (;;) {
      const asked = await callbacks.ask(question)
      if (asked === undefined) return undefined
      const trimmed = asked.trim()
      if (trimmed !== '') return trimmed
      callbacks.notice(`  ${label} is required; paste it or press Ctrl-C to cancel.`)
    }
  }

  async function ensureFallbackToken(
    spec: ConnectorSpec,
    fallback: OAuthTokenFallback,
    callbacks: ConnectorConnectCallbacks,
    signal: AbortSignal | undefined,
  ): Promise<'ready' | 'missing' | 'cancelled'> {
    const credentials = requireCredentials()
    const ref = credentialRef(fallback.credentialRef)
    const described = await credentials.describe(ref)
    if (described.configured) return 'ready'
    if (fallback.cliToken !== 'github-cli') return 'missing'
    const clientIdRef = credentialRef('MICE_GITHUB_OAUTH_CLIENT_ID')
    const clientIdInfo = await credentials.describe(clientIdRef)
    let clientId: string | undefined
    if (clientIdInfo.configured) {
      const resolved = await credentials.resolve(clientIdRef)
      clientId = resolved?.value.trim()
    }
    if (clientId === undefined || clientId === '') clientId = services.sharedGitHubClientId?.trim()
    if (clientId !== undefined && clientId !== '') {
      callbacks.progress(`Starting ${spec.name} sign-in…`)
      const token = await githubDeviceFlow(clientId, callbacks, signal)
      if (token === undefined) return 'cancelled'
      await credentials.set(ref, token)
      return 'ready'
    }
    const token = await githubCliToken()
    if (token === undefined) return 'missing'
    await credentials.set(ref, token)
    callbacks.notice(`  Using your existing GitHub CLI login for ${spec.name}; no OAuth app setup is needed.`)
    return 'ready'
  }

  async function ensureToken(spec: ConnectorSpec, auth: TokenConnectorAuth, callbacks: ConnectorConnectCallbacks): Promise<boolean> {
    const credentials = requireCredentials()
    const ref = credentialRef(auth.credentialRef)
    const described = await credentials.describe(ref)
    if (described.configured) return true
    const hint = auth.hint === undefined ? '' : `\n  ${auth.hint}`
    callbacks.notice(`  ${spec.name} needs a token.${hint}\n  Create one: ${auth.tokenUrl}\n  Paste ${auth.tokenLabel} (${TOKEN_CREDENTIALS_HINT}):`)
    const value = await askRequired(callbacks, '  Paste token › ', auth.tokenLabel)
    if (value === undefined) return false
    await credentials.set(ref, value)
    return true
  }

  async function ensureAppClient(
    spec: ConnectorSpec,
    auth: OAuthConnectorAuth,
    callbacks: ConnectorConnectCallbacks,
  ): Promise<string | undefined> {
    if (auth.appClient === undefined) return undefined
    const credentials = requireCredentials()
    const clientIdRef = credentialRef(auth.appClient.clientIdRef)
    const clientSecretRef = credentialRef(auth.appClient.clientSecretRef)
    const idInfo = await credentials.describe(clientIdRef)
    const secretInfo = await credentials.describe(clientSecretRef)
    if (idInfo.configured && secretInfo.configured) {
      const resolved = await credentials.resolve(clientIdRef)
      if (resolved === undefined) return undefined
      return resolved.value
    }
    const origin = services.webServer?.getOrigin()
    const redirect = origin === undefined ? undefined : `${origin}${oauthCallbackPath(`mcp-client/${spec.id}`)}`
    const redirectLine = redirect === undefined ? '' : `\n  OAuth redirect URL: ${redirect}`
    callbacks.notice(`  ${spec.name} needs a one-time ${auth.appClient.provider} OAuth app client.
  ${auth.appClient.setupHint}
  Setup page: ${auth.appClient.setupUrl}${redirectLine}
  Mice opens that setup page now; after you paste the client values it opens ${auth.appClient.provider} sign-in in your browser.`)
    openUrl(auth.appClient.setupUrl)
    let clientId: string
    if (idInfo.configured) {
      const resolved = await credentials.resolve(clientIdRef)
      if (resolved === undefined) return undefined
      clientId = resolved.value
    } else {
      const asked = await askRequired(
        callbacks,
        `  ${auth.appClient.provider} OAuth client ID (or Ctrl-C to cancel) › `,
        `${auth.appClient.provider} OAuth client ID`,
      )
      if (asked === undefined) return undefined
      clientId = asked
      await credentials.set(clientIdRef, clientId)
    }
    if (!secretInfo.configured) {
      const asked = await askRequired(
        callbacks,
        `  ${auth.appClient.provider} OAuth client secret (${TOKEN_CREDENTIALS_HINT}; Ctrl-C cancels) › `,
        `${auth.appClient.provider} OAuth client secret`,
      )
      if (asked === undefined) return undefined
      await credentials.set(clientSecretRef, asked)
    }
    return clientId
  }

  async function waitForConnected(
    manager: ConnectorManager,
    spec: ConnectorSpec,
    signal: AbortSignal | undefined,
  ): Promise<ConnectorOutcome> {
    const deadline = Date.now() + waitTimeoutMs
    for (;;) {
      const view = manager.list().find(entry => entry.name === spec.id)
      if (view !== undefined && view.status.state === 'connected') {
        return { message: connectedMessage(spec, view.status) }
      }
      if (view !== undefined && view.status.state === 'failed') {
        throw new HarnessError(`${spec.name} connection failed: ${view.status.lastError ?? 'unknown error'}`, 'CONNECTOR_CONNECT_FAILED')
      }
      if (signal?.aborted === true) return { cancelled: true, message: `${spec.name} connection cancelled.` }
      waitTimedOut(Date.now(), deadline, `${spec.name} connection`)
      await sleep(pollMs)
    }
  }

  async function authorizeOAuth(
    manager: ConnectorManager,
    spec: ConnectorSpec,
    callbacks: ConnectorConnectCallbacks,
    signal: AbortSignal | undefined,
  ): Promise<ConnectorOutcome> {
    const initial = manager.list().find(entry => entry.name === spec.id)
    if (initial !== undefined && initial.status.state === 'connected') {
      return { message: connectedMessage(spec, initial.status) }
    }
    let openedUrl: string | undefined
    let progressLabel = ''
    const progress = (label: string): void => {
      if (label === progressLabel) return
      progressLabel = label
      callbacks.progress(label)
    }
    progress(`Starting ${spec.name} sign-in…`)
    const attempt = await manager.startAuthorization(spec.id)
    const deadline = Date.now() + waitTimeoutMs
    for (;;) {
      const view = manager.list().find(entry => entry.name === spec.id)
      const authorization = view?.authorization
      if (view !== undefined && view.status.state === 'connected') {
        return { message: connectedMessage(spec, view.status) }
      }
      if (authorization?.phase === 'failed') {
        throw new HarnessError(`${spec.name} authorization failed: ${authorization.lastError ?? 'unknown error'}`, 'CONNECTOR_AUTH_FAILED')
      }
      if (authorization?.phase === 'cancelled') {
        return { cancelled: true, message: `${spec.name} authorization cancelled.` }
      }
      if (view !== undefined && view.status.state === 'failed') {
        throw new HarnessError(`${spec.name} connection failed: ${view.status.lastError ?? 'unknown error'}`, 'CONNECTOR_CONNECT_FAILED')
      }
      if (signal?.aborted === true) {
        const attemptId = authorization?.id ?? attempt.id
        await manager.cancelAuthorization(spec.id, attemptId).catch(() => undefined)
        return { cancelled: true, message: `${spec.name} connection cancelled.` }
      }
      if (authorization?.authorizationUrl !== undefined && openedUrl !== authorization.authorizationUrl) {
        openedUrl = authorization.authorizationUrl
        callbacks.notice(`  Open this page to sign in to ${spec.name}:\n  ${authorization.authorizationUrl}`)
        openUrl(authorization.authorizationUrl)
        progress(`Waiting for ${spec.name} authorization in the browser…`)
      } else if (authorization?.phase === 'exchanging' || authorization?.phase === 'committing') {
        progress(`Finishing ${spec.name} sign-in…`)
      } else if (authorization?.phase === 'authorized') {
        const retry = view?.status.state === 'reconnecting' && view.status.attempt !== undefined
          ? ` retry ${view.status.attempt}/${view.status.maxAttempts ?? '?'}`
          : ''
        progress(`Connecting ${spec.name}…${retry}`)
      }
      waitTimedOut(Date.now(), deadline, `${spec.name} authorization`)
      await sleep(pollMs)
    }
  }

  async function ensureRow(spec: ConnectorSpec, config: Record<string, unknown>): Promise<ConnectorEditorRow> {
    const editor = requireEditor()
    const existing = managedRowFor(editor.rows(), spec)
    if (existing !== undefined) {
      if (JSON.stringify(existing.config) !== JSON.stringify(config)) {
        await editor.update(existing.id, config)
        return managedRowFor(editor.rows(), spec) ?? { ...existing, config }
      }
      return existing
    }
    const conflict = conflictingRow(editor.rows(), spec)
    if (conflict !== undefined) {
      throw new HarnessError(`server "${spec.id}" is already configured by profile row "${conflict.id}"`, 'CONNECTOR_ROW_CONFLICT')
    }
    await editor.insert({ id: rowIdFor(spec), name: MCP_MANAGER_SERVER_PLUGIN, config })
    const inserted = managedRowFor(editor.rows(), spec)
    if (inserted !== undefined) return inserted
    return { id: rowIdFor(spec), name: MCP_MANAGER_SERVER_PLUGIN, config, inserted: true }
  }

  async function list(): Promise<readonly ConnectorStatus[]> {
    const rows = services.editor?.rows() ?? []
    const views = new Map((services.manager?.list() ?? []).map(view => [view.name, view]))
    const statuses: ConnectorStatus[] = []
    for (const spec of CONNECTOR_CATALOG) {
      const row = managedRowFor(rows, spec)
      if (row !== undefined) {
        const view = views.get(spec.id)
        if (view !== undefined) {
          statuses.push(statusFromManager(view))
        } else if (services.manager !== undefined) {
          statuses.push({ id: spec.id, state: 'error', detail: 'server not loaded' })
        } else {
          statuses.push({ id: spec.id, state: 'needs-setup', detail: 'MCP manager unavailable' })
        }
        continue
      }
      if (spec.auth.kind === 'token') {
        if (services.credentials === undefined) {
          statuses.push({ id: spec.id, state: 'needs-setup', detail: 'credentials unavailable' })
          continue
        }
        const info = await services.credentials.describe(credentialRef(spec.auth.credentialRef))
        statuses.push({
          id: spec.id,
          state: info.configured ? 'available' : 'needs-setup',
          detail: info.configured ? `token found (${spec.auth.credentialRef})` : `token needed (${spec.auth.credentialRef})`,
        })
        continue
      }
      if (spec.auth.kind === 'stdio') {
        statuses.push({ id: spec.id, state: 'available', detail: authDetail(spec) })
        continue
      }
      if (spec.auth.tokenFallback !== undefined && services.credentials !== undefined) {
        const tokenInfo = await services.credentials.describe(credentialRef(spec.auth.tokenFallback.credentialRef))
        if (tokenInfo.configured) {
          statuses.push({ id: spec.id, state: 'available', detail: `token found (${spec.auth.tokenFallback.credentialRef})` })
          continue
        }
      }
      if (spec.auth.appClient !== undefined) {
        if (services.credentials === undefined) {
          statuses.push({ id: spec.id, state: 'needs-setup', detail: authDetail(spec) })
          continue
        }
        const clientId = await services.credentials.describe(credentialRef(spec.auth.appClient.clientIdRef))
        const clientSecret = await services.credentials.describe(credentialRef(spec.auth.appClient.clientSecretRef))
        statuses.push({
          id: spec.id,
          state: clientId.configured && clientSecret.configured ? 'available' : 'needs-setup',
          detail: clientId.configured && clientSecret.configured ? 'browser sign-in ready' : authDetail(spec),
        })
        continue
      }
      statuses.push({ id: spec.id, state: 'available', detail: authDetail(spec) })
    }
    return statuses
  }

  async function connect(id: string, callbacks: ConnectorConnectCallbacks, signal?: AbortSignal): Promise<ConnectorOutcome> {
    const spec = findConnector(id)
    if (spec === undefined) throw new HarnessError(`unknown connector "${id}" — run /connect`, 'CONNECTOR_UNKNOWN')
    const editor = requireEditor()
    const manager = requireManager()
    requireCredentials()
    const existing = managedRowFor(editor.rows(), spec)
    if (existing !== undefined) {
      const view = manager.list().find(entry => entry.name === spec.id)
      if (view !== undefined && view.status.state === 'connected' && spec.auth.kind === 'token') {
        return { message: connectedMessage(spec, view.status) }
      }
    }
    let clientId: string | undefined
    if (spec.auth.kind === 'token') {
      const ready = await ensureToken(spec, spec.auth, callbacks)
      if (!ready) return { cancelled: true, message: `${spec.name} connection cancelled.` }
      await ensureRow(spec, tokenRowConfig(spec, spec.auth))
    } else if (spec.auth.kind === 'stdio') {
      callbacks.notice(`  ${spec.auth.hint}`)
      await ensureRow(spec, stdioRowConfig(spec, spec.auth))
    } else {
      const fallback = spec.auth.tokenFallback
      if (fallback !== undefined) {
        const fallbackState = await ensureFallbackToken(spec, fallback, callbacks, signal)
        if (fallbackState === 'cancelled') return { cancelled: true, message: `${spec.name} connection cancelled.` }
        if (fallbackState === 'ready') {
          await ensureRow(spec, headerRowConfig(spec, spec.auth.url, fallback.headerName, fallback.headerPrefix, fallback.credentialRef))
          callbacks.progress(`Connecting ${spec.name}…`)
          return await waitForConnected(manager, spec, signal)
        }
      }
      if (spec.auth.appClient === undefined && fallback?.cliToken === 'github-cli') {
        throw new HarnessError(
          `${spec.name} needs an existing GitHub CLI login or ${fallback.credentialRef}. Run \`gh auth login\` in a terminal, or set ${fallback.credentialRef}, then retry /connect ${spec.id}; no OAuth app setup is needed.`,
          'CONNECTOR_GITHUB_LOGIN_REQUIRED',
        )
      }
      clientId = await ensureAppClient(spec, spec.auth, callbacks)
      if (spec.auth.appClient !== undefined && clientId === undefined) {
        return { cancelled: true, message: `${spec.name} connection cancelled.` }
      }
      await ensureRow(spec, oauthRowConfig(spec, spec.auth, clientId))
      callbacks.progress(`Connecting ${spec.name}…`)
      return await authorizeOAuth(manager, spec, callbacks, signal)
    }
    callbacks.progress(`Connecting ${spec.name}…`)
    return await waitForConnected(manager, spec, signal)
  }

  async function disconnect(id: string): Promise<ConnectorOutcome> {
    const spec = findConnector(id)
    if (spec === undefined) throw new HarnessError(`unknown connector "${id}" — run /connect`, 'CONNECTOR_UNKNOWN')
    const editor = requireEditor()
    const row = managedRowFor(editor.rows(), spec)
    if (row === undefined) return { message: `${spec.name} is not connected.` }
    if (spec.auth.kind === 'oauth' && services.manager !== undefined && row.config.oauth !== undefined) {
      const view = services.manager.list().find(entry => entry.name === spec.id)
      if (view !== undefined) await services.manager.signOut(spec.id)
    }
    await editor.remove(row.id)
    if (services.credentials !== undefined) {
      const refs: string[] = []
      if (spec.auth.kind === 'token') refs.push(spec.auth.credentialRef)
      else if (spec.auth.kind === 'oauth' && spec.auth.tokenFallback !== undefined
        && JSON.stringify(row.config).includes(`\${credential:${spec.auth.tokenFallback.credentialRef}}`)) {
        refs.push(spec.auth.tokenFallback.credentialRef)
      }
      for (const name of refs) {
        const ref = credentialRef(name)
        const info = await services.credentials.describe(ref)
        if (info.configured && info.source === 'file') await services.credentials.unset(ref)
      }
    }
    return { message: `${spec.name} disconnected.` }
  }

  return { list, connect, disconnect }
}
