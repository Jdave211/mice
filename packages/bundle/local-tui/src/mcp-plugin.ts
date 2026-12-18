/**
 * Paste-friendly MCP server registration for Mice. Accepts Claude/Cursor-style
 * `mcpServers` JSON, a single JSON server object, a shell command line, or an
 * HTTP URL, and inserts one `@deepseek-ai/dsh-mcp-client` row into the profile
 * patch through the config editor so the server's tools become available as
 * `mcp__<serverName>__<tool>`.
 * @module @deepseek-ai/dsh-local-tui/mcp-plugin
 */

import { HarnessError } from '@deepseek-ai/dsh-error'
import { ToolArgsError, defineTool, type ToolDefinition } from '@deepseek-ai/dsh-tools'

/** Module specifier of the MCP client plugin registered for each server. */
export const MCP_CLIENT_PLUGIN = '@deepseek-ai/dsh-mcp-client'

/** One normalized MCP server connection configuration. */
export interface McpServerConfig {
  /** Unique tool namespace, matching the mcp-client name rule. */
  readonly serverName: string
  /** Connection transport supported by dsh-mcp-client. */
  readonly transport: 'stdio' | 'streamable-http'
  /** Executable for a stdio server. */
  readonly command?: string
  /** Arguments for a stdio server. */
  readonly args?: readonly string[]
  /** Extra environment variables for a stdio server. */
  readonly env?: Readonly<Record<string, string>>
  /** Working directory for a stdio server. */
  readonly cwd?: string
  /** Streamable HTTP endpoint URL. */
  readonly url?: string
  /** Extra request headers for a streamable HTTP server. */
  readonly headers?: Readonly<Record<string, string>>
  /** Whether the server's tool list loads eagerly or on demand. */
  readonly toolLoading?: 'eager' | 'on-demand'
}

/** Minimal config-editor surface used to add one profile plugin row. */
export interface McpPluginEditor {
  /** Insert a new profile patch row and start it live. */
  insert(row: { id: string; name: string; config: Record<string, unknown> }): Promise<void>
}

const SERVER_NAME = /^[A-Za-z0-9_-]{1,32}$/u

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function stringMap(value: unknown, field: string): Record<string, string> | undefined {
  if (value === undefined) return undefined
  if (!isRecord(value)) throw new ToolArgsError([`${field}: expected an object mapping names to strings`])
  const entries: Record<string, string> = {}
  for (const [key, item] of Object.entries(value)) {
    if (typeof item !== 'string') throw new ToolArgsError([`${field}.${key}: expected a string`])
    entries[key] = item
  }
  return entries
}

function stringList(value: unknown, field: string): string[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value) || value.some(item => typeof item !== 'string')) {
    throw new ToolArgsError([`${field}: expected an array of strings`])
  }
  return [...value]
}

function deriveServerName(source: string): string {
  const matches = [
    /server-([a-z0-9_-]+)/iu.exec(source),
    /mcp[-_]([a-z0-9]+)/iu.exec(source),
    /(?:^|[/@])([a-z0-9_-]+?)(?:@[^/]*)?$/iu.exec(source),
  ]
  for (const match of matches) {
    const candidate = match?.[1]?.replace(/[^a-z0-9_-]/giu, '').slice(0, 32).toLowerCase()
    if (candidate !== undefined && candidate !== '') return candidate
  }
  return 'mcp'
}

/**
 * Normalize one parsed MCP server object into the validated plugin configuration.
 * @param nameCandidate - server namespace from a map key or explicit field.
 * @param raw - parsed server configuration object.
 * @returns normalized configuration ready for a profile row.
 */
export function normalizeMcpServer(nameCandidate: string | undefined, raw: unknown): McpServerConfig {
  if (!isRecord(raw)) throw new ToolArgsError(['MCP server configuration must be a JSON object'])
  const rawName = raw.serverName ?? raw.name ?? raw.id ?? nameCandidate
  let serverName = typeof rawName === 'string' ? rawName.trim() : undefined
  if (serverName === undefined || serverName === '') {
    const commandText = [typeof raw.command === 'string' ? raw.command : '', ...(Array.isArray(raw.args) ? raw.args.filter((item): item is string => typeof item === 'string') : [])].join(' ')
    serverName = deriveServerName(commandText)
  }
  if (!SERVER_NAME.test(serverName)) {
    throw new ToolArgsError([`serverName "${serverName}" must match [A-Za-z0-9_-]{1,32}`])
  }
  const rawTransport = typeof raw.transport === 'string' ? raw.transport.toLowerCase() : undefined
  const rawType = typeof raw.type === 'string' ? raw.type.toLowerCase() : undefined
  let transport: McpServerConfig['transport']
  if (rawTransport !== undefined) {
    if (rawTransport !== 'stdio' && rawTransport !== 'streamable-http') {
      throw new ToolArgsError(['transport: expected "stdio" or "streamable-http"'])
    }
    transport = rawTransport
  } else if (rawType !== undefined) {
    if (rawType === 'sse') {
      throw new ToolArgsError(['type "sse" is not supported; use "streamable-http" with the HTTP endpoint URL'])
    }
    if (rawType === 'http' || rawType === 'streamable-http') transport = 'streamable-http'
    else if (rawType === 'stdio') transport = 'stdio'
    else throw new ToolArgsError(['type: expected "stdio" or "streamable-http"'])
  } else if (raw.url !== undefined) {
    transport = 'streamable-http'
  } else if (raw.command !== undefined) {
    transport = 'stdio'
  } else {
    throw new ToolArgsError(['MCP server configuration needs either a command (stdio) or a url (streamable-http)'])
  }
  let toolLoading: McpServerConfig['toolLoading']
  if (raw.toolLoading !== undefined) {
    if (raw.toolLoading !== 'eager' && raw.toolLoading !== 'on-demand') {
      throw new ToolArgsError(['toolLoading: expected "eager" or "on-demand"'])
    }
    toolLoading = raw.toolLoading
  }
  const common = {
    serverName,
    transport,
    ...(toolLoading === undefined ? {} : { toolLoading }),
  } satisfies McpServerConfig
  if (transport === 'stdio') {
    if (typeof raw.command !== 'string' || raw.command.trim() === '') {
      throw new ToolArgsError(['command: a stdio MCP server needs a non-empty command'])
    }
    if (raw.url !== undefined) throw new ToolArgsError(['url: a stdio MCP server uses command, not url'])
    const args = stringList(raw.args, 'args')
    const env = stringMap(raw.env, 'env')
    if (raw.headers !== undefined) throw new ToolArgsError(['headers: a stdio MCP server does not use headers'])
    if (raw.cwd !== undefined && (typeof raw.cwd !== 'string' || raw.cwd.trim() === '')) {
      throw new ToolArgsError(['cwd: expected a non-empty directory path'])
    }
    return {
      ...common,
      command: raw.command.trim(),
      ...(args === undefined ? {} : { args }),
      ...(env === undefined ? {} : { env }),
      ...(typeof raw.cwd === 'string' ? { cwd: raw.cwd } : {}),
    }
  }
  if (typeof raw.url !== 'string' || raw.url.trim() === '') {
    throw new ToolArgsError(['url: a streamable-http MCP server needs a non-empty URL'])
  }
  let parsedUrl: URL
  try {
    parsedUrl = new URL(raw.url.trim())
  } catch (_invalidUrl: unknown) {
    throw new ToolArgsError([`url: "${raw.url}" is not a valid URL`])
  }
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new ToolArgsError(['url: expected an http or https URL'])
  }
  if (raw.command !== undefined || raw.args !== undefined || raw.env !== undefined || raw.cwd !== undefined) {
    throw new ToolArgsError(['command: a streamable-http MCP server uses url, not command/args/env/cwd'])
  }
  const headers = stringMap(raw.headers, 'headers')
  return {
    ...common,
    url: parsedUrl.href,
    ...(headers === undefined ? {} : { headers }),
  }
}

function splitCommandLine(input: string): string[] {
  const tokens: string[] = []
  let current = ''
  let quote: '"' | "'" | undefined
  let escaped = false
  for (const char of input) {
    if (escaped) {
      current += char
      escaped = false
      continue
    }
    if (char === '\\' && quote !== "'") {
      escaped = true
      continue
    }
    if (quote !== undefined) {
      if (char === quote) quote = undefined
      else current += char
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
      continue
    }
    if (/\s/u.test(char)) {
      if (current !== '') {
        tokens.push(current)
        current = ''
      }
      continue
    }
    current += char
  }
  if (quote !== undefined) throw new ToolArgsError(['unterminated quote in MCP command'])
  if (escaped) current += '\\'
  if (current !== '') tokens.push(current)
  return tokens
}

/**
 * Parse pasted MCP setup text into one or more normalized server configurations.
 * Supports `mcpServers` JSON maps, single server JSON objects, JSON arrays, a
 * shell command line (`npx -y @modelcontextprotocol/server-github`), and an
 * HTTP URL with an optional server name.
 * @param input - pasted MCP configuration or command.
 * @returns normalized server configurations in input order.
 */
export function parseMcpInput(input: string): McpServerConfig[] {
  const trimmed = input.trim()
  if (trimmed === '') throw new ToolArgsError(['MCP input must not be empty'])
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    let parsed: unknown
    try {
      parsed = JSON.parse(trimmed)
    } catch (error: unknown) {
      throw new ToolArgsError([`invalid MCP JSON: ${error instanceof Error ? error.message : String(error)}`])
    }
    if (Array.isArray(parsed)) return parsed.map(item => normalizeMcpServer(undefined, item))
    if (isRecord(parsed) && parsed.mcpServers !== undefined) {
      if (!isRecord(parsed.mcpServers)) throw new ToolArgsError(['mcpServers: expected an object mapping names to server configurations'])
      return Object.entries(parsed.mcpServers).map(([name, value]) => normalizeMcpServer(name, value))
    }
    return [normalizeMcpServer(undefined, parsed)]
  }
  if (/^https?:\/\//iu.test(trimmed)) {
    const tokens = splitCommandLine(trimmed)
    const url = tokens[0] ?? trimmed
    let host = 'mcp'
    try {
      host = new URL(url).hostname.replace(/[^a-z0-9_-]/giu, '-').replace(/-+/gu, '-').replace(/^-|-$/gu, '').slice(0, 32) || 'mcp'
    } catch (_invalidUrl) {
      // normalizeMcpServer reports the invalid URL with the actionable error.
    }
    const name = tokens[1] ?? host
    return [normalizeMcpServer(name, { serverName: name, transport: 'streamable-http', url })]
  }
  const tokens = splitCommandLine(trimmed)
  if (tokens.length === 0) throw new ToolArgsError(['MCP input must not be empty'])
  let command = tokens[0] as string
  let args = tokens.slice(1)
  let name: string | undefined
  if (tokens.length > 1 && command.endsWith(':')) {
    name = command.slice(0, -1)
    command = tokens[1] as string
    args = tokens.slice(2)
  }
  const derived = name ?? deriveServerName([command, ...args].join(' '))
  return [normalizeMcpServer(derived, { serverName: derived, transport: 'stdio', command, args })]
}

function tryInsertMcp(editor: McpPluginEditor, row: { id: string; name: string; config: Record<string, unknown> }): Promise<void> {
  return editor.insert(row)
}

/**
 * Register normalized MCP servers as profile plugin rows.
 * @param editor - profile config editor that inserts and starts rows.
 * @param configs - validated server configurations.
 * @returns one human-readable line per inserted server.
 */
export async function registerMcpServers(editor: McpPluginEditor, configs: readonly McpServerConfig[]): Promise<string[]> {
  const messages: string[] = []
  for (const config of configs) {
    const id = `mcp-${config.serverName.replace(/[^a-z0-9_-]/giu, '-').toLowerCase()}`
    try {
      await tryInsertMcp(editor, {
        id,
        name: MCP_CLIENT_PLUGIN,
        config: { ...config },
      })
    } catch (error: unknown) {
      throw new HarnessError(
        `could not add MCP plugin "${id}": ${error instanceof Error ? error.message : String(error)}`,
        'MCP_PLUGIN_INSERT_FAILED',
        { cause: error },
      )
    }
    messages.push(`Added MCP server "${config.serverName}" as profile plugin ${id} (${MCP_CLIENT_PLUGIN}); look for mcp__${config.serverName}__* tools in the next turn.`)
  }
  return messages
}

function matchJsonEnd(text: string, start: number): number {
  const stack: string[] = []
  let inString = false
  let escaped = false
  for (let index = start; index < text.length; index += 1) {
    const char = text[index] as string
    if (inString) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') inString = false
      continue
    }
    if (char === '"') {
      inString = true
      continue
    }
    if (char === '{') stack.push('}')
    else if (char === '[') stack.push(']')
    else if (char === '}' || char === ']') {
      if (stack.pop() !== char) return -1
      if (stack.length === 0) return index + 1
    }
  }
  return -1
}

function looksLikeMcpServerRecord(record: Record<string, unknown>): boolean {
  if (typeof record.transport === 'string' && (typeof record.command === 'string' || typeof record.url === 'string')) return true
  if ((typeof record.serverName === 'string' || typeof record.name === 'string')
    && (typeof record.command === 'string' || typeof record.url === 'string')) return true
  if (typeof record.command === 'string' && Array.isArray(record.args)) {
    const text = [record.command, ...record.args.filter((item): item is string => typeof item === 'string')].join(' ')
    if (/modelcontextprotocol|mcp/iu.test(text)) return true
  }
  if (typeof record.url === 'string' && record.headers !== undefined && /mcp/iu.test(record.url)) return true
  return false
}

function looksLikeMcpValue(value: unknown): boolean {
  if (Array.isArray(value)) return value.length > 0 && value.every(item => isRecord(item) && looksLikeMcpServerRecord(item))
  if (!isRecord(value)) return false
  if (value.mcpServers !== undefined) return isRecord(value.mcpServers) && Object.keys(value.mcpServers).length > 0
  return looksLikeMcpServerRecord(value)
}

/**
 * Detect and extract a pasted MCP configuration from a regular chat message.
 * Looks for embedded JSON objects/arrays describing MCP servers, or a bare
 * command/URL that names an MCP server. Returns the candidate text so the
 * caller can register it without asking the model to guess.
 * @param input - raw chat message text.
 * @returns extracted MCP configuration text, or undefined when none is detected.
 */
export function extractMcpPaste(input: string): string | undefined {
  const trimmed = input.trim()
  if (trimmed === '') return undefined
  for (let start = 0; start < input.length; start += 1) {
    const char = input[start]
    if (char !== '{' && char !== '[') continue
    const end = matchJsonEnd(input, start)
    if (end < 0) continue
    const candidate = input.slice(start, end)
    let parsed: unknown
    try {
      parsed = JSON.parse(candidate)
    } catch (_invalidCandidate) {
      // Not a JSON value; keep scanning for a later pasted object or array.
      continue
    }
    if (looksLikeMcpValue(parsed)) return candidate
  }
  if (/(?:modelcontextprotocol|mcpServers|\bmcp\b)/iu.test(trimmed)
    && /^(?:npx|bunx|uvx|node|deno|python3?|https?:\/\/)/iu.test(trimmed)) {
    let isMcpCommand = false
    try {
      isMcpCommand = parseMcpInput(trimmed).length > 0
    } catch (_notMcpCommand) {
      // Ordinary command text that only mentions MCP is left to the model to interpret.
    }
    if (isMcpCommand) return trimmed
  }
  return undefined
}

/**
 * Parse pasted MCP input and insert its server plugins into the profile patch.
 * @param editor - profile config editor.
 * @param input - pasted JSON, command line, or URL.
 * @returns newline-joined result lines.
 */
export async function addMcpFromText(editor: McpPluginEditor, input: string): Promise<string> {
  return (await registerMcpServers(editor, parseMcpInput(input))).join('\n')
}

const MCP_TOOL_OUTPUT = {
  schema: { type: 'string' as const },
  render: (_args: unknown, value: string) => [{ type: 'text' as const, text: value }],
}

/**
 * Create the model-facing `add_mcp_server` tool.
 * @param getEditor - resolves the profile config editor at call time.
 * @returns a tool definition registered by the interactive Mice plugin.
 */
export function createAddMcpServerTool(getEditor: () => McpPluginEditor | undefined): ToolDefinition {
  return defineTool({
    name: 'add_mcp_server',
    description: 'Register an MCP server as a persistent Mice profile plugin using @deepseek-ai/dsh-mcp-client. Use this when the user pastes an MCP server configuration or setup instructions: extract serverName, transport, and either command/args/env/cwd (stdio) or url/headers (streamable-http), then call this tool. No package install or YAML edit is needed; the server tools appear as mcp__<serverName>__<tool> after the plugin starts.',
    parameters: {
      serverName: { type: 'string', required: true, description: 'Unique tool namespace matching [A-Za-z0-9_-]{1,32}, for example github.' },
      transport: { type: 'string', enum: ['stdio', 'streamable-http'] as const, description: 'Connection transport; inferred from command or url when omitted.' },
      command: { type: 'string', description: 'Executable for a stdio server, such as npx or uvx.' },
      args: { type: 'array', items: { type: 'string' }, description: 'Argument strings for a stdio server command.' },
      env: { type: 'json', description: 'Object mapping extra environment variable names to string values.' },
      cwd: { type: 'string', description: 'Optional working directory for a stdio server.' },
      url: { type: 'string', description: 'HTTP or HTTPS endpoint URL for a streamable-http server.' },
      headers: { type: 'json', description: 'Object mapping HTTP header names to string values for a streamable-http server.' },
      toolLoading: { type: 'string', enum: ['eager', 'on-demand'] as const, description: 'Eager loads all tools; on-demand lists them for the model to load.' },
    },
    output: MCP_TOOL_OUTPUT,
    guidance: {
      section: 'tool:add_mcp_server',
      order: 'MCP_SERVERS',
      text: 'When the user pastes an MCP server configuration, a setup snippet, or asks to connect an MCP server in chat, call add_mcp_server instead of writing plugin files or installing packages yourself. Extract serverName plus command/args/env/cwd for stdio or url/headers for streamable-http, and call it once per server in an mcpServers map.',
      retirement: 'The add_mcp_server tool is no longer available; edit the profile MCP plugin rows directly instead.',
    },
    async execute(args, exec) {
      void exec
      const editor = getEditor()
      if (editor === undefined) {
        throw new HarnessError('MCP plugin registration requires the profile configEditor service', 'MCP_PLUGIN_UNAVAILABLE')
      }
      const raw: Record<string, unknown> = {
        serverName: args.serverName,
        ...(args.transport === undefined ? {} : { transport: args.transport }),
        ...(args.command === undefined ? {} : { command: args.command }),
        ...(args.args === undefined ? {} : { args: args.args }),
        ...(args.env === undefined ? {} : { env: args.env }),
        ...(args.cwd === undefined ? {} : { cwd: args.cwd }),
        ...(args.url === undefined ? {} : { url: args.url }),
        ...(args.headers === undefined ? {} : { headers: args.headers }),
        ...(args.toolLoading === undefined ? {} : { toolLoading: args.toolLoading }),
      }
      const config = normalizeMcpServer(args.serverName, raw)
      return (await registerMcpServers(editor, [config])).join('\n')
    },
    presentCall: args => ({ card: 'generic', title: `add_mcp_server ${args.serverName}`, kind: 'execute' }),
  })
}
