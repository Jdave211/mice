/**
 * Curated remote MCP connectors for Mice and their terminal catalog layout.
 * Connecting through `/connect` stores secrets in the local credential store,
 * registers one managed MCP server, and leaves its tools available as
 * `mcp__<id>__<tool>` in every Mice session on this machine.
 * @module @mice-ai/mice-local-tui/connectors
 */

import type { Palette } from './render.ts'

/** Broad grouping shown by `/connect`. */
export type ConnectorCategory = 'Developer' | 'Productivity' | 'Communication' | 'Google Workspace' | 'Media'

/** Token header configuration for an API-key connector. */
export interface TokenConnectorAuth {
  readonly kind: 'token'
  /** Streamable HTTP MCP endpoint. */
  readonly url: string
  /** Credential reference holding the token. */
  readonly credentialRef: string
  /** HTTP header carrying the token. */
  readonly headerName: string
  /** Prefix before the token value, such as `Bearer `. */
  readonly headerPrefix: string
  /** Human-readable token kind requested from the user. */
  readonly tokenLabel: string
  /** Page where the user creates a token. */
  readonly tokenUrl: string
  /** Short extra guidance shown during connection. */
  readonly hint?: string
}

/** Bearer-token credentials that can replace OAuth for an OAuth-capable endpoint. */
export interface OAuthTokenFallback {
  /** Credential reference holding the token. */
  readonly credentialRef: string
  /** HTTP header carrying the token. */
  readonly headerName: string
  /** Prefix before the token value, such as `Bearer `. */
  readonly headerPrefix: string
  /** Local CLI token source used when the credential is not already configured. */
  readonly cliToken?: 'github-cli'
}

/** OAuth connector configuration, either dynamic registration or an app client. */
export interface OAuthConnectorAuth {
  readonly kind: 'oauth'
  /** Streamable HTTP MCP endpoint. */
  readonly url: string
  /** Requested OAuth scope when the server needs one. */
  readonly scope?: string
  /** Existing token credentials that avoid the browser flow when already configured. */
  readonly tokenFallback?: OAuthTokenFallback
  /** Pre-registered app client requirements for providers without dynamic registration. */
  readonly appClient?: {
    /** Provider name shown in setup instructions. */
    readonly provider: string
    /** Credential reference holding the client ID. */
    readonly clientIdRef: string
    /** Credential reference holding the client secret. */
    readonly clientSecretRef: string
    /** Page for registering the app client. */
    readonly setupUrl: string
    /** Setup steps and redirect-URL guidance. */
    readonly setupHint: string
  }
}

/** Local stdio MCP connector launched by the managed server row. */
export interface StdioConnectorAuth {
  readonly kind: 'stdio'
  /** Executable launched for this connector. */
  readonly command: string
  /** Arguments passed to the executable. */
  readonly args: readonly string[]
  /** Human-readable transport label shown in the catalog. */
  readonly label: string
  /** Prerequisites or setup note shown when connecting. */
  readonly hint: string
}

/** Authentication mechanism for one connector. */
export type ConnectorAuth = TokenConnectorAuth | OAuthConnectorAuth | StdioConnectorAuth

/** One curated connector offered by `/connect`. */
export interface ConnectorSpec {
  /** Stable id, server name, and `/connect` argument. */
  readonly id: string
  /** Display name. */
  readonly name: string
  /** Catalog group. */
  readonly category: ConnectorCategory
  /** Short description of what the connector exposes. */
  readonly description: string
  /** Authentication and endpoint configuration. */
  readonly auth: ConnectorAuth
  /** Tool loading mode; defaults to `on-demand` to keep small-model prompts lean. */
  readonly toolLoading?: 'on-demand' | 'eager'
}

/** Current status of one catalog connector. */
export type ConnectorState = 'connected' | 'connecting' | 'authorizing' | 'available' | 'needs-setup' | 'error'

/** One connector's live status as reported by the connector control. */
export interface ConnectorStatus {
  /** Catalog connector id. */
  readonly id: string
  /** Coarse state used for the glyph and color. */
  readonly state: ConnectorState
  /** Optional short detail such as missing token name or failure reason. */
  readonly detail?: string
  /** Live tool count once connected. */
  readonly toolCount?: number
}

/** Callbacks the connector control uses while connecting one tool. */
export interface ConnectorConnectCallbacks {
  /** Ask the user a line-oriented question; resolves undefined when cancelled. */
  ask(question: string): Promise<string | undefined>
  /** Print one informational line. */
  notice(text: string): void
  /** Update the transient progress label. */
  progress(label: string): void
}

/** Result of one connect or disconnect attempt. */
export interface ConnectorOutcome {
  /** Whether the user cancelled or declined the setup. */
  readonly cancelled?: boolean
  /** Short human-readable result. */
  readonly message: string
}

/** Connector operations used by the terminal app. */
export interface ConnectorControl {
  /** List live statuses for every catalog connector. */
  list(): Promise<readonly ConnectorStatus[]>
  /** Connect one connector, prompting for any missing secrets or app client values. */
  connect(id: string, callbacks: ConnectorConnectCallbacks, signal?: AbortSignal): Promise<ConnectorOutcome>
  /** Disconnect one connector and remove its managed server row. */
  disconnect(id: string): Promise<ConnectorOutcome>
}

/** Public client ID of the Mice-owned GitHub OAuth App with device flow enabled. */
export const MICE_GITHUB_OAUTH_CLIENT_ID = 'Ov23liIxE8T6bStly0Hu'

/** Curated connectors selected for terminal coding, docs, and collaboration work. */
export const CONNECTOR_CATALOG: readonly ConnectorSpec[] = [
  {
    id: 'github',
    name: 'GitHub',
    category: 'Developer',
    description: 'Issues, pull requests, repositories, and Actions',
    auth: {
      kind: 'oauth',
      url: 'https://api.githubcopilot.com/mcp/',
      tokenFallback: {
        credentialRef: 'GITHUB_TOKEN',
        headerName: 'Authorization',
        headerPrefix: 'Bearer ',
        cliToken: 'github-cli',
      },
    },
  },
  {
    id: 'linear',
    name: 'Linear',
    category: 'Developer',
    description: 'Issues, projects, cycles, and team planning',
    auth: { kind: 'oauth', url: 'https://mcp.linear.app/mcp' },
  },
  {
    id: 'sentry',
    name: 'Sentry',
    category: 'Developer',
    description: 'Production errors, traces, and issue triage',
    auth: { kind: 'oauth', url: 'https://mcp.sentry.dev/mcp' },
  },
  {
    id: 'vercel',
    name: 'Vercel',
    category: 'Developer',
    description: 'Deployments, previews, and runtime logs',
    auth: { kind: 'oauth', url: 'https://mcp.vercel.com' },
  },
  {
    id: 'supabase',
    name: 'Supabase',
    category: 'Developer',
    description: 'Projects, SQL, migrations, and database logs',
    auth: { kind: 'oauth', url: 'https://mcp.supabase.com/mcp' },
  },
  {
    id: 'firecrawl',
    name: 'Firecrawl',
    category: 'Developer',
    description: 'Web search, scraping, crawling, and structured extraction',
    auth: {
      kind: 'token',
      url: 'https://mcp.firecrawl.dev/v2/mcp',
      credentialRef: 'FIRECRAWL_API_KEY',
      headerName: 'Authorization',
      headerPrefix: 'Bearer ',
      tokenLabel: 'Firecrawl API key',
      tokenUrl: 'https://www.firecrawl.dev/app/api-keys',
      hint: 'Create a Firecrawl API key and paste it; it is stored locally and sent as a Bearer token to the hosted MCP server.',
    },
  },
  {
    id: 'stripe',
    name: 'Stripe',
    category: 'Developer',
    description: 'Customers, payments, invoices, subscriptions, and refunds',
    auth: { kind: 'oauth', url: 'https://mcp.stripe.com' },
  },
  {
    id: 'figma',
    name: 'Figma',
    category: 'Productivity',
    description: 'Design files, components, and variables',
    auth: { kind: 'oauth', url: 'https://mcp.figma.com/mcp' },
  },
  {
    id: 'notion',
    name: 'Notion',
    category: 'Productivity',
    description: 'Pages, databases, and project documentation',
    auth: { kind: 'oauth', url: 'https://mcp.notion.com/mcp' },
  },
  {
    id: 'dropbox',
    name: 'Dropbox',
    category: 'Productivity',
    description: 'Search, read, and manage files and folders',
    auth: { kind: 'oauth', url: 'https://mcp.dropbox.com/mcp' },
  },
  {
    id: 'slack',
    name: 'Slack',
    category: 'Communication',
    description: 'Channels, messages, threads, and search',
    auth: {
      kind: 'oauth',
      url: 'https://mcp.slack.com/mcp',
      appClient: {
        provider: 'Slack',
        clientIdRef: 'MICE_SLACK_OAUTH_CLIENT_ID',
        clientSecretRef: 'MICE_SLACK_OAUTH_CLIENT_SECRET',
        setupUrl: 'https://api.slack.com/apps',
        setupHint: 'Create a Slack app and add the redirect URL shown by Mice under OAuth & Permissions.',
      },
    },
  },
  {
    id: 'gmail',
    name: 'Gmail',
    category: 'Google Workspace',
    description: 'Search, read, draft, send, reply, and organize Gmail messages and attachments',
    auth: {
      kind: 'oauth',
      url: 'https://gmailmcp.googleapis.com/mcp/v1',
      scope: 'https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/gmail.settings.basic',
      appClient: {
        provider: 'Google',
        clientIdRef: 'MICE_GOOGLE_OAUTH_CLIENT_ID',
        clientSecretRef: 'MICE_GOOGLE_OAUTH_CLIENT_SECRET',
        setupUrl: 'https://console.cloud.google.com/apis/credentials',
        setupHint: 'Enable the Gmail API and Gmail MCP API, add the gmail.modify and gmail.settings.basic scopes '
          + 'to Data Access, create a Desktop OAuth client, and turn on "Use this client for an AI-powered agent".',
      },
    },
  },
  {
    id: 'google-calendar',
    name: 'Google Calendar',
    category: 'Google Workspace',
    description: 'Calendars, events, invitations, free time, and schedules',
    auth: {
      kind: 'oauth',
      url: 'https://calendarmcp.googleapis.com/mcp/v1',
      scope: 'https://www.googleapis.com/auth/calendar.calendarlist.readonly '
        + 'https://www.googleapis.com/auth/calendar.events.freebusy '
        + 'https://www.googleapis.com/auth/calendar.events.readonly '
        + 'https://www.googleapis.com/auth/calendar.events',
      appClient: {
        provider: 'Google',
        clientIdRef: 'MICE_GOOGLE_OAUTH_CLIENT_ID',
        clientSecretRef: 'MICE_GOOGLE_OAUTH_CLIENT_SECRET',
        setupUrl: 'https://console.cloud.google.com/apis/credentials',
        setupHint: 'Enable the Google Calendar API and Calendar MCP API, add the calendar.events and calendar read '
          + 'scopes to Data Access, create a Desktop OAuth client, and turn on "Use this client for an AI-powered agent".',
      },
    },
  },
  {
    id: 'google-drive',
    name: 'Google Drive',
    category: 'Google Workspace',
    description: 'Search and read Drive files, Docs, Sheets, and PDFs',
    auth: {
      kind: 'oauth',
      url: 'https://drivemcp.googleapis.com/mcp/v1self',
      scope: 'https://www.googleapis.com/auth/drive.readonly',
      appClient: {
        provider: 'Google',
        clientIdRef: 'MICE_GOOGLE_OAUTH_CLIENT_ID',
        clientSecretRef: 'MICE_GOOGLE_OAUTH_CLIENT_SECRET',
        setupUrl: 'https://console.cloud.google.com/apis/credentials',
        setupHint: 'Enable the Google Drive API and Drive MCP API, create a Desktop OAuth client, and turn on '
          + '"Use this client for an AI-powered agent".',
      },
    },
  },
  {
    id: 'apple-music',
    name: 'Apple Music',
    category: 'Media',
    description: 'Library, playlists, catalog search, playback, and queue on this Mac',
    auth: {
      kind: 'stdio',
      command: 'uvx',
      args: ['applemusic-mcp', 'serve', '--level', 'music'],
      label: 'local Apple Music MCP via uvx',
      hint: 'Runs the community applemusic-mcp server locally through uvx and controls Apple Music on this Mac. '
        + 'Install uv if uvx is missing; run `uvx applemusic-mcp login` for Apple Music API catalog features.',
    },
  },
]

const CONNECTOR_BY_ID = new Map(CONNECTOR_CATALOG.map(connector => [connector.id, connector]))

/**
 * Find one catalog connector by id or unambiguous prefix.
 * @param query - connector id supplied after `/connect`.
 * @returns the matching connector, or undefined when none or ambiguous.
 */
export function findConnector(query: string): ConnectorSpec | undefined {
  const normalized = query.trim().toLowerCase()
  if (normalized === '') return undefined
  const exact = CONNECTOR_BY_ID.get(normalized)
  if (exact !== undefined) return exact
  const matches = CONNECTOR_CATALOG.filter(connector =>
    connector.id.startsWith(normalized) || connector.name.toLowerCase().startsWith(normalized))
  return matches.length === 1 ? matches[0] : undefined
}

function fallbackTokenLabel(connector: ConnectorSpec): string {
  return connector.auth.kind === 'oauth' && connector.auth.tokenFallback?.cliToken === 'github-cli'
    ? 'GitHub CLI login'
    : 'browser sign-in'
}

function authLabel(connector: ConnectorSpec): string {
  if (connector.auth.kind === 'token') return `token ${connector.auth.credentialRef}`
  if (connector.auth.kind === 'stdio') return connector.auth.label
  if (connector.auth.appClient !== undefined) {
    const label = `${connector.auth.appClient.provider} OAuth app`
    return connector.auth.tokenFallback === undefined ? label : `${label} · or ${connector.auth.tokenFallback.credentialRef}`
  }
  if (connector.auth.tokenFallback !== undefined) {
    return `${fallbackTokenLabel(connector)} · or ${connector.auth.tokenFallback.credentialRef}`
  }
  return 'OAuth sign-in'
}

/**
 * Render the connector catalog with live statuses.
 * @param statuses - per-connector statuses; missing entries show as available.
 * @param palette - terminal styling helper.
 * @returns formatted terminal output ending in a newline.
 */
export function renderConnectorCatalog(statuses: readonly ConnectorStatus[], palette: Palette): string {
  const byId = new Map(statuses.map(status => [status.id, status]))
  const widthName = Math.max(...CONNECTOR_CATALOG.map(connector => connector.name.length))
  const lines = [
    `${palette.cyan('▸')} ${palette.bold(palette.cyan('mice'))} ${palette.dim('·')} ${palette.bold('connectors')} ${palette.dim('— curated remote MCP tools; connect once, use in every session')}`,
  ]
  const categories: readonly ConnectorCategory[] = ['Developer', 'Productivity', 'Communication', 'Google Workspace', 'Media']
  for (const category of categories) {
    const group = CONNECTOR_CATALOG.filter(connector => connector.category === category)
    if (group.length === 0) continue
    lines.push('', `  ${palette.bold(category.toUpperCase())}`)
    for (const connector of group) {
      const status = byId.get(connector.id) ?? { id: connector.id, state: 'available' as const }
      let glyph: string
      let statusText: string
      if (status.state === 'connected') {
        glyph = palette.green('●')
        statusText = palette.green(`connected${status.toolCount === undefined ? '' : ` · ${status.toolCount} tools`}`)
      } else if (status.state === 'connecting') {
        glyph = palette.yellow('◐')
        statusText = palette.yellow(status.detail === undefined ? 'connecting' : `connecting · ${status.detail}`)
      } else if (status.state === 'authorizing') {
        glyph = palette.yellow('◐')
        statusText = palette.yellow(status.detail === undefined ? 'waiting for browser sign-in' : status.detail)
      } else if (status.state === 'error') {
        glyph = palette.red('✗')
        statusText = palette.red(status.detail === undefined ? 'connection failed' : `failed · ${status.detail}`)
      } else if (status.state === 'needs-setup') {
        glyph = palette.yellow('!')
        statusText = palette.dim(status.detail === undefined ? 'setup needed' : status.detail)
      } else {
        glyph = palette.cyan('○')
        statusText = palette.dim(status.detail === undefined ? 'ready to connect' : status.detail)
      }
      lines.push(`    ${glyph} ${palette.cyan(connector.name.padEnd(widthName))}  ${statusText}  ${palette.dim('·')}  ${palette.cyan(`/connect ${connector.id}`)}`)
      lines.push(`      ${palette.dim(connector.description)} ${palette.dim('·')} ${palette.dim(authLabel(connector))}`)
    }
  }
  lines.push(
    '',
    `  ${palette.dim('Status')} ${palette.green('●')} connected ${palette.yellow('◐')} connecting/sign-in ${palette.cyan('○')} available ${palette.yellow('!')} setup needed ${palette.red('✗')} failed`,
    `  ${palette.dim('Connect:')} /connect <id>  ${palette.dim('· disconnect:')} /connect <id> off  ${palette.dim('· browse:')} /connect`,
    `  ${palette.dim('Built in:')} office skill (PDF/Word/Excel/PPT), convert_document, web_search/web_fetch, /browser, memory, serve_http — see /tools`,
  )
  return `${lines.join('\n')}\n`
}
