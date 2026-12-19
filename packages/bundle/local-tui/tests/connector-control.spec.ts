import { describe, expect, it } from 'vitest'
import { brandString } from '@mice-ai/mice-brand'
import type { CredentialRef } from '@mice-ai/mice-credentials'
import type { McpOAuthAttemptId } from '@mice-ai/mice-mcp-client/types'
import type { ConnectorConnectCallbacks } from '../src/connectors.ts'
import {
  createConnectorControl,
  type ConnectorCredentialsStore,
  type ConnectorEditor,
  type ConnectorEditorRow,
  type ConnectorManager,
  type ConnectorManagerAuthorization,
  type ConnectorManagerStatus,
  type ConnectorManagerView,
} from '../src/connector-control.ts'

interface ServerState {
  status: ConnectorManagerStatus
  authorization?: ConnectorManagerAuthorization
}

function fakeCredentials(initial: Record<string, string> = {}): ConnectorCredentialsStore & { values: Map<string, string> } {
  const values = new Map(Object.entries(initial))
  return {
    values,
    describe: async (ref: CredentialRef) => values.has(ref)
      ? { configured: true, source: 'file' }
      : { configured: false },
    resolve: async (ref: CredentialRef) => {
      const value = values.get(ref)
      return value === undefined ? undefined : { value }
    },
    set: async (ref: CredentialRef, value: string) => { values.set(ref, value) },
    unset: async (ref: CredentialRef) => { values.delete(ref) },
  }
}

function fakeWorld(onInsert?: (row: ConnectorEditorRow) => void) {
  const rows: ConnectorEditorRow[] = []
  const inserted: Array<{ id: string; name: string; config: Record<string, unknown> }> = []
  const updated: Array<{ id: string; config: Record<string, unknown> }> = []
  const removed: string[] = []
  const servers = new Map<string, ServerState>()
  const signedOut: string[] = []
  const cancelled: Array<{ name: string; id: McpOAuthAttemptId }> = []
  const editor: ConnectorEditor = {
    rows: () => rows,
    insert: async (row) => {
      inserted.push(row)
      const stored: ConnectorEditorRow = { ...row, inserted: true }
      rows.push(stored)
      onInsert?.(stored)
    },
    update: async (id, config) => {
      const index = rows.findIndex(row => row.id === id)
      if (index < 0) throw new Error(`missing row ${id}`)
      updated.push({ id, config })
      const existing = rows[index]!
      rows[index] = { ...existing, config }
    },
    remove: async (id) => {
      removed.push(id)
      const index = rows.findIndex(row => row.id === id)
      if (index >= 0) rows.splice(index, 1)
    },
  }
  const list = (): readonly ConnectorManagerView[] => [...servers.entries()].map(([name, state]) => ({
    name,
    status: state.status,
    ...state.authorization === undefined ? {} : { authorization: state.authorization },
  }))
  const manager: ConnectorManager = {
    list,
    startAuthorization: async (name) => {
      const state = servers.get(name) ?? { status: { state: 'waiting-authorization' } }
      servers.set(name, state)
      const attempt: ConnectorManagerAuthorization = {
        id: brandString<McpOAuthAttemptId>(`attempt-${name}`),
        phase: 'waiting-browser',
        authorizationUrl: `https://auth.example.test/${name}`,
      }
      state.authorization = attempt
      return attempt
    },
    cancelAuthorization: async (name, id) => { cancelled.push({ name, id }) },
    signOut: async (name) => { signedOut.push(name) },
  }
  const credentials = fakeCredentials()
  return { rows, servers, inserted, updated, removed, signedOut, cancelled, editor, manager, credentials }
}

function callbacks(answers: readonly (string | undefined)[] = []): ConnectorConnectCallbacks & {
  asked: string[]
  notices: string[]
  progressEvents: string[]
} {
  const queue = [...answers]
  const asked: string[] = []
  const notices: string[] = []
  const progressEvents: string[] = []
  return {
    asked,
    notices,
    progressEvents,
    ask: async (question) => {
      asked.push(question)
      return queue.shift()
    },
    notice: (text) => { notices.push(text) },
    progress: (label) => { progressEvents.push(label) },
  }
}

describe('connector control', () => {
  it('reports token, app-client, and managed server statuses', async () => {
    const world = fakeWorld()
    world.credentials.values.set('GITHUB_TOKEN', 'ghp_existing')
    world.rows.push({
      id: 'connector-linear', name: '@mice-ai/mice-mcp-manager/server', inserted: true,
      config: { serverName: 'linear', transport: 'streamable-http', url: 'https://mcp.linear.app/mcp' },
    })
    world.servers.set('linear', { status: { state: 'connected', toolCount: 9 } })
    world.rows.push({
      id: 'connector-notion', name: '@mice-ai/mice-mcp-manager/server', inserted: true,
      config: { serverName: 'notion', transport: 'streamable-http', url: 'https://mcp.notion.com/mcp' },
    })
    world.servers.set('notion', { status: { state: 'failed', lastError: 'boom' } })
    const control = createConnectorControl({
      editor: world.editor, credentials: world.credentials, manager: world.manager, pollMs: 1, waitTimeoutMs: 50,
    })
    const statuses = new Map((await control.list()).map(status => [status.id, status]))
    expect(statuses.get('github')).toMatchObject({ state: 'available', detail: 'token found (GITHUB_TOKEN)' })
    expect(statuses.get('linear')).toMatchObject({ state: 'connected', toolCount: 9 })
    expect(statuses.get('notion')).toMatchObject({ state: 'error', detail: 'boom' })
    expect(statuses.get('slack')).toMatchObject({ state: 'needs-setup', detail: 'Slack app setup needed' })
    expect(statuses.get('figma')).toMatchObject({ state: 'available', detail: 'browser sign-in' })
    const empty = fakeWorld()
    const unconfigured = createConnectorControl({
      editor: empty.editor, credentials: empty.credentials, manager: empty.manager, pollMs: 1, waitTimeoutMs: 50,
    })
    const none = new Map((await unconfigured.list()).map(status => [status.id, status]))
    expect(none.get('github')).toMatchObject({ state: 'available', detail: 'GitHub CLI login or GITHUB_TOKEN' })
    expect(none.get('firecrawl')).toMatchObject({ state: 'needs-setup', detail: 'token needed (FIRECRAWL_API_KEY)' })
    expect(none.get('stripe')).toMatchObject({ state: 'available', detail: 'browser sign-in' })
    expect(none.get('apple-music')).toMatchObject({ state: 'available', detail: 'local Apple Music MCP via uvx' })
  })

  it('connects Firecrawl with a stored API key, Stripe with dynamic OAuth, and Apple Music through a local stdio server', async () => {
    const world = fakeWorld((row) => {
      if (row.config.serverName === 'stripe') {
        world.servers.set('stripe', { status: { state: 'waiting-authorization' } })
        return
      }
      world.servers.set(String(row.config.serverName), { status: { state: 'connected', toolCount: 6 } })
    })
    const opened: string[] = []
    const control = createConnectorControl({
      editor: world.editor,
      credentials: world.credentials,
      manager: world.manager,
      pollMs: 1,
      waitTimeoutMs: 100,
      openUrl: (url) => {
        opened.push(url)
        world.servers.set('stripe', { status: { state: 'connected', toolCount: 6 } })
      },
    })
    const firecrawl = callbacks(['fc-test-key'])
    expect(await control.connect('firecrawl', firecrawl)).toEqual({ message: 'Firecrawl connected · 6 tools' })
    expect(firecrawl.asked).toEqual(['  Paste token › '])
    expect(firecrawl.notices.join('\n')).toContain('https://www.firecrawl.dev/app/api-keys')
    expect(world.credentials.values.get('FIRECRAWL_API_KEY')).toBe('fc-test-key')
    expect(world.inserted[0]?.config).toEqual({
      serverName: 'firecrawl',
      transport: 'streamable-http',
      url: 'https://mcp.firecrawl.dev/v2/mcp',
      headers: { Authorization: 'Bearer ${credential:FIRECRAWL_API_KEY}' },
      toolLoading: 'on-demand',
    })

    const stripe = callbacks()
    expect(await control.connect('stripe', stripe)).toEqual({ message: 'Stripe connected · 6 tools' })
    expect(stripe.asked).toEqual([])
    expect(opened).toEqual(['https://auth.example.test/stripe'])
    expect(world.inserted[1]?.config).toEqual({
      serverName: 'stripe',
      transport: 'streamable-http',
      url: 'https://mcp.stripe.com',
      oauth: { credentialKey: 'mcp-client/stripe', clientName: 'Mice' },
      toolLoading: 'on-demand',
    })

    const music = callbacks()
    expect(await control.connect('apple-music', music)).toEqual({ message: 'Apple Music connected · 6 tools' })
    expect(music.asked).toEqual([])
    expect(music.notices.join('\n')).toContain('applemusic-mcp')
    expect(opened).toEqual(['https://auth.example.test/stripe'])
    expect(world.inserted[2]?.config).toEqual({
      serverName: 'apple-music',
      transport: 'stdio',
      command: 'uvx',
      args: ['applemusic-mcp', 'serve', '--level', 'music'],
      toolLoading: 'on-demand',
    })
    expect(await control.disconnect('apple-music')).toEqual({ message: 'Apple Music disconnected.' })
    expect(world.removed).toContain('connector-apple-music')
  })

  it('reuses a configured token or the existing GitHub CLI login without OAuth app setup', async () => {
    const tokenWorld = fakeWorld((row) => {
      tokenWorld.servers.set(String(row.config.serverName), { status: { state: 'connected', toolCount: 4 } })
    })
    tokenWorld.credentials.values.set('GITHUB_TOKEN', 'ghp_existing')
    const tokenControl = createConnectorControl({
      editor: tokenWorld.editor,
      credentials: tokenWorld.credentials,
      manager: tokenWorld.manager,
      pollMs: 1,
      waitTimeoutMs: 100,
      openUrl: () => { throw new Error('should not open a browser when a token is configured') },
    })
    const existing = callbacks()
    expect(await tokenControl.connect('github', existing)).toEqual({ message: 'GitHub connected · 4 tools' })
    expect(existing.asked).toEqual([])
    expect(tokenWorld.inserted[0]?.config).toEqual({
      serverName: 'github',
      transport: 'streamable-http',
      url: 'https://api.githubcopilot.com/mcp/',
      headers: { Authorization: 'Bearer ${credential:GITHUB_TOKEN}' },
      toolLoading: 'on-demand',
    })

    const cliWorld = fakeWorld((row) => {
      cliWorld.servers.set(String(row.config.serverName), { status: { state: 'connected', toolCount: 12 } })
    })
    const opened: string[] = []
    const cliControl = createConnectorControl({
      editor: cliWorld.editor,
      credentials: cliWorld.credentials,
      manager: cliWorld.manager,
      pollMs: 1,
      waitTimeoutMs: 100,
      githubCliToken: async () => 'gho_cli_login',
      openUrl: (url) => { opened.push(url) },
    })
    const cli = callbacks()
    expect(await cliControl.connect('github', cli)).toEqual({ message: 'GitHub connected · 12 tools' })
    expect(cli.asked).toEqual([])
    expect(cli.notices.join('\n')).toContain('Using your existing GitHub CLI login for GitHub; no OAuth app setup is needed.')
    expect(cliWorld.credentials.values.get('GITHUB_TOKEN')).toBe('gho_cli_login')
    expect(opened).toEqual([])
    expect(cliWorld.inserted).toEqual([{
      id: 'connector-github',
      name: '@mice-ai/mice-mcp-manager/server',
      config: {
        serverName: 'github',
        transport: 'streamable-http',
        url: 'https://api.githubcopilot.com/mcp/',
        headers: { Authorization: 'Bearer ${credential:GITHUB_TOKEN}' },
        toolLoading: 'on-demand',
      },
    }])
  })

  it('uses the built-in Mice GitHub client ID when no credential override is configured', async () => {
    const world = fakeWorld((row) => {
      world.servers.set(String(row.config.serverName), { status: { state: 'connected', toolCount: 3 } })
    })
    let usedClientId: string | undefined
    const control = createConnectorControl({
      editor: world.editor,
      credentials: world.credentials,
      manager: world.manager,
      pollMs: 1,
      waitTimeoutMs: 100,
      sharedGitHubClientId: 'Ov23liBuiltInClientId',
      githubDeviceFlow: async (clientId) => {
        usedClientId = clientId
        return 'gho_builtin_token'
      },
    })
    expect(await control.connect('github', callbacks())).toEqual({ message: 'GitHub connected · 3 tools' })
    expect(usedClientId).toBe('Ov23liBuiltInClientId')
    expect(world.credentials.values.get('GITHUB_TOKEN')).toBe('gho_builtin_token')
  })

  it('guides GitHub login instead of prompting for a user-created OAuth app', async () => {
    const world = fakeWorld()
    const opened: string[] = []
    const control = createConnectorControl({
      editor: world.editor,
      credentials: world.credentials,
      manager: world.manager,
      pollMs: 1,
      waitTimeoutMs: 100,
      githubCliToken: async () => undefined,
      openUrl: (url) => { opened.push(url) },
    })
    const cb = callbacks()
    await expect(control.connect('github', cb)).rejects.toThrow('Run `gh auth login` in a terminal, or set GITHUB_TOKEN, then retry /connect github; no OAuth app setup is needed.')
    expect(cb.asked).toEqual([])
    expect(opened).toEqual([])
    expect(world.inserted).toEqual([])
  })

  it('runs the Mice-owned GitHub device flow when its public client ID is configured', async () => {
    const world = fakeWorld((row) => {
      world.servers.set(String(row.config.serverName), { status: { state: 'connected', toolCount: 12 } })
    })
    world.credentials.values.set('MICE_GITHUB_OAUTH_CLIENT_ID', 'mice-public-client-id')
    const flowClients: string[] = []
    const control = createConnectorControl({
      editor: world.editor,
      credentials: world.credentials,
      manager: world.manager,
      pollMs: 1,
      waitTimeoutMs: 100,
      githubCliToken: async () => { throw new Error('gh CLI fallback should not run when a device-flow client is configured') },
      githubDeviceFlow: async (clientId, cb) => {
        flowClients.push(clientId)
        cb.notice('  Open https://github.com/login/device and enter code TEST-CODE to authorize Mice.')
        return 'gho_device_token'
      },
    })
    const cb = callbacks()
    expect(await control.connect('github', cb)).toEqual({ message: 'GitHub connected · 12 tools' })
    expect(flowClients).toEqual(['mice-public-client-id'])
    expect(cb.notices.join('\n')).toContain('enter code TEST-CODE')
    expect(cb.progressEvents).toEqual(['Starting GitHub sign-in…', 'Connecting GitHub…'])
    expect(world.credentials.values.get('GITHUB_TOKEN')).toBe('gho_device_token')
    expect(world.inserted[0]?.config).toMatchObject({
      serverName: 'github',
      headers: { Authorization: 'Bearer ${credential:GITHUB_TOKEN}' },
    })

    const cancelledWorld = fakeWorld()
    cancelledWorld.credentials.values.set('MICE_GITHUB_OAUTH_CLIENT_ID', 'mice-public-client-id')
    const cancelledControl = createConnectorControl({
      editor: cancelledWorld.editor,
      credentials: cancelledWorld.credentials,
      manager: cancelledWorld.manager,
      pollMs: 1,
      waitTimeoutMs: 100,
      githubDeviceFlow: async () => undefined,
    })
    expect(await cancelledControl.connect('github', callbacks())).toEqual({ cancelled: true, message: 'GitHub connection cancelled.' })
    expect(cancelledWorld.inserted).toEqual([])
    expect(cancelledWorld.credentials.values.has('GITHUB_TOKEN')).toBe(false)
  })

  it('updates existing managed GitHub rows to the token header without duplicating rows', async () => {
    const world = fakeWorld()
    world.credentials.values.set('GITHUB_TOKEN', 'ghp_switch')
    world.rows.push({
      id: 'connector-github',
      name: '@mice-ai/mice-mcp-manager/server',
      inserted: true,
      config: {
        serverName: 'github',
        transport: 'streamable-http',
        url: 'https://api.githubcopilot.com/mcp/',
        oauth: { credentialKey: 'mcp-client/github', clientName: 'Mice' },
        toolLoading: 'on-demand',
      },
    })
    world.servers.set('github', { status: { state: 'connected', toolCount: 7 } })
    const opened: string[] = []
    const control = createConnectorControl({
      editor: world.editor,
      credentials: world.credentials,
      manager: world.manager,
      pollMs: 1,
      waitTimeoutMs: 100,
      openUrl: (url) => { opened.push(url) },
    })
    expect(await control.connect('github', callbacks())).toEqual({ message: 'GitHub connected · 7 tools' })
    expect(opened).toEqual([])
    expect(world.inserted).toEqual([])
    expect(world.updated).toEqual([{
      id: 'connector-github',
      config: {
        serverName: 'github',
        transport: 'streamable-http',
        url: 'https://api.githubcopilot.com/mcp/',
        headers: { Authorization: 'Bearer ${credential:GITHUB_TOKEN}' },
        toolLoading: 'on-demand',
      },
    }])
    expect(await control.connect('github', callbacks())).toEqual({ message: 'GitHub connected · 7 tools' })
    expect(world.updated).toHaveLength(1)
  })

  it('re-prompts on blank client answers and handles cancellation', async () => {
    const world = fakeWorld()
    const opened: string[] = []
    const control = createConnectorControl({
      editor: world.editor,
      credentials: world.credentials,
      manager: world.manager,
      pollMs: 1,
      waitTimeoutMs: 100,
      openUrl: (url) => { opened.push(url) },
    })
    const noAnswer = callbacks(['', undefined])
    expect(await control.connect('slack', noAnswer)).toEqual({ cancelled: true, message: 'Slack connection cancelled.' })
    expect(noAnswer.asked).toHaveLength(2)
    expect(noAnswer.notices.join('\n')).toContain('Slack OAuth client ID is required')
    expect(opened).toEqual(['https://api.slack.com/apps'])
    expect(world.credentials.values.size).toBe(0)
    expect(world.inserted).toEqual([])
  })

  it('runs dynamic OAuth authorization and opens the browser URL', async () => {
    const world = fakeWorld((row) => {
      if (row.config.serverName === 'linear') world.servers.set('linear', { status: { state: 'waiting-authorization' } })
    })
    const opened: string[] = []
    const control = createConnectorControl({
      editor: world.editor,
      credentials: world.credentials,
      manager: world.manager,
      pollMs: 1,
      waitTimeoutMs: 100,
      openUrl: (url) => {
        opened.push(url)
        world.servers.set('linear', { status: { state: 'connected', toolCount: 8 } })
      },
    })
    const cb = callbacks()
    expect(await control.connect('linear', cb)).toEqual({ message: 'Linear connected · 8 tools' })
    expect(opened).toEqual(['https://auth.example.test/linear'])
    expect(cb.notices.join('\n')).toContain('https://auth.example.test/linear')
    expect(world.inserted[0]?.config).toEqual({
      serverName: 'linear',
      transport: 'streamable-http',
      url: 'https://mcp.linear.app/mcp',
      oauth: { credentialKey: 'mcp-client/linear', clientName: 'Mice' },
      toolLoading: 'on-demand',
    })
  })

  it('asks once for Slack app credentials and reuses Google client setup', async () => {
    const world = fakeWorld((row) => {
      world.servers.set(String(row.config.serverName), { status: { state: 'connected', toolCount: 5 } })
    })
    const control = createConnectorControl({
      editor: world.editor,
      credentials: world.credentials,
      manager: world.manager,
      webServer: { getOrigin: () => 'http://127.0.0.1:43123' },
      pollMs: 1,
      waitTimeoutMs: 100,
      openUrl: () => undefined,
    })
    const slack = callbacks(['slack-client-id', 'slack-client-secret'])
    expect(await control.connect('slack', slack)).toEqual({ message: 'Slack connected · 5 tools' })
    expect(slack.asked).toHaveLength(2)
    expect(slack.notices.join('\n')).toContain('http://127.0.0.1:43123/mcp/oauth/callback/')
    expect(slack.notices.join('\n')).toContain('https://api.slack.com/apps')
    expect(world.inserted[0]?.config).toMatchObject({
      serverName: 'slack',
      url: 'https://mcp.slack.com/mcp',
      oauth: {
        credentialKey: 'mcp-client/slack',
        clientName: 'Mice',
        clientId: 'slack-client-id',
        clientSecretRef: 'MICE_SLACK_OAUTH_CLIENT_SECRET',
      },
    })
    expect(world.credentials.values.get('MICE_SLACK_OAUTH_CLIENT_SECRET')).toBe('slack-client-secret')

    const gmail = callbacks(['google-id', 'google-secret'])
    expect(await control.connect('gmail', gmail)).toEqual({ message: 'Gmail connected · 5 tools' })
    expect(gmail.asked).toHaveLength(2)
    expect(world.inserted[1]?.config).toMatchObject({
      serverName: 'gmail',
      url: 'https://gmailmcp.googleapis.com/mcp/v1',
      oauth: {
        scope: 'https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/gmail.settings.basic',
        clientId: 'google-id',
        clientSecretRef: 'MICE_GOOGLE_OAUTH_CLIENT_SECRET',
      },
    })
    const calendar = callbacks()
    expect(await control.connect('google-calendar', calendar))
      .toEqual({ message: 'Google Calendar connected · 5 tools' })
    expect(calendar.asked).toEqual([])
    expect(world.inserted[2]?.config).toMatchObject({
      serverName: 'google-calendar',
      url: 'https://calendarmcp.googleapis.com/mcp/v1',
    })
  })

  it('uses a pre-provisioned Google OAuth client without prompting', async () => {
    const world = fakeWorld((row) => {
      world.servers.set(String(row.config.serverName), { status: { state: 'waiting-authorization' } })
    })
    world.credentials.values.set('MICE_GOOGLE_OAUTH_CLIENT_ID', 'prebuilt-google-id')
    world.credentials.values.set('MICE_GOOGLE_OAUTH_CLIENT_SECRET', 'prebuilt-google-secret')
    const opened: string[] = []
    const control = createConnectorControl({
      editor: world.editor,
      credentials: world.credentials,
      manager: world.manager,
      pollMs: 1,
      waitTimeoutMs: 100,
      openUrl: (url) => {
        opened.push(url)
        world.servers.set('gmail', { status: { state: 'connected', toolCount: 5 } })
      },
    })
    const cb = callbacks()
    expect(await control.connect('gmail', cb)).toEqual({ message: 'Gmail connected · 5 tools' })
    expect(cb.asked).toEqual([])
    expect(cb.notices.join('\n')).not.toContain('Setup page:')
    expect(opened).toEqual(['https://auth.example.test/gmail'])
    expect(world.inserted[0]?.config).toMatchObject({
      serverName: 'gmail',
      oauth: {
        clientId: 'prebuilt-google-id',
        clientSecretRef: 'MICE_GOOGLE_OAUTH_CLIENT_SECRET',
      },
    })
  })

  it('moves progress from browser authorization to token exchange and connection retries', async () => {
    const world = fakeWorld()
    const id = brandString<McpOAuthAttemptId>('attempt-linear')
    const authorization: ConnectorManagerAuthorization = {
      id,
      phase: 'waiting-browser',
      authorizationUrl: 'https://auth.example.test/linear',
    }
    const views: ConnectorManagerView[] = [
      { name: 'linear', status: { state: 'waiting-authorization' }, authorization },
      { name: 'linear', status: { state: 'waiting-authorization' }, authorization: { ...authorization, phase: 'exchanging' } },
      { name: 'linear', status: { state: 'connecting' }, authorization: { ...authorization, phase: 'committing' } },
      { name: 'linear', status: { state: 'reconnecting' }, authorization: { ...authorization, phase: 'authorized' } },
      { name: 'linear', status: { state: 'reconnecting', attempt: 2, maxAttempts: 10 }, authorization: { ...authorization, phase: 'authorized' } },
      { name: 'linear', status: { state: 'connected', toolCount: 8 }, authorization: { ...authorization, phase: 'authorized' } },
    ]
    let started = false
    let index = 0
    const manager: ConnectorManager = {
      list: () => {
        if (!started) return []
        const view = views[Math.min(index, views.length - 1)]
        index += 1
        return view === undefined ? [] : [view]
      },
      startAuthorization: async () => {
        started = true
        index = 0
        return authorization
      },
      cancelAuthorization: async () => undefined,
      signOut: async () => undefined,
    }
    const control = createConnectorControl({
      editor: world.editor,
      credentials: world.credentials,
      manager,
      pollMs: 1,
      waitTimeoutMs: 1000,
      openUrl: () => undefined,
    })
    const cb = callbacks()
    expect(await control.connect('linear', cb)).toEqual({ message: 'Linear connected · 8 tools' })
    expect(cb.progressEvents).toEqual([
      'Connecting Linear…',
      'Starting Linear sign-in…',
      'Waiting for Linear authorization in the browser…',
      'Finishing Linear sign-in…',
      'Connecting Linear…',
      'Connecting Linear… retry 2/10',
    ])
  })

  it('cancels an in-flight OAuth wait and disconnects rows', async () => {
    const world = fakeWorld((row) => {
      world.servers.set(String(row.config.serverName), { status: { state: 'waiting-authorization' } })
    })
    const controller = new AbortController()
    const control = createConnectorControl({
      editor: world.editor,
      credentials: world.credentials,
      manager: world.manager,
      pollMs: 1,
      waitTimeoutMs: 100,
      openUrl: () => { controller.abort() },
    })
    const outcome = await control.connect('figma', callbacks(), controller.signal)
    expect(outcome).toEqual({ cancelled: true, message: 'Figma connection cancelled.' })
    expect(world.cancelled).toEqual([{ name: 'figma', id: brandString<McpOAuthAttemptId>('attempt-figma') }])

    world.rows.push({
      id: 'connector-github',
      name: '@mice-ai/mice-mcp-manager/server',
      inserted: true,
      config: { serverName: 'github', headers: { Authorization: 'Bearer ${credential:GITHUB_TOKEN}' } },
    })
    world.credentials.values.set('GITHUB_TOKEN', 'token')
    world.servers.set('github', { status: { state: 'connected', toolCount: 2 } })
    const disconnected = await control.disconnect('github')
    expect(disconnected).toEqual({ message: 'GitHub disconnected.' })
    expect(world.removed).toContain('connector-github')
    expect(world.credentials.values.has('GITHUB_TOKEN')).toBe(false)

    world.rows.push({
      id: 'connector-linear',
      name: '@mice-ai/mice-mcp-manager/server',
      inserted: true,
      config: { serverName: 'linear', oauth: { credentialKey: 'mcp-client/linear' } },
    })
    world.servers.set('linear', { status: { state: 'connected', toolCount: 3 } })
    expect(await control.disconnect('linear')).toEqual({ message: 'Linear disconnected.' })
    expect(world.signedOut).toEqual(['linear'])
    expect(await control.disconnect('linear')).toEqual({ message: 'Linear is not connected.' })
  })
})
