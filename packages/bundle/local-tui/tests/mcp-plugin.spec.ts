import { describe, expect, it } from 'vitest'
import {
  MCP_CLIENT_PLUGIN,
  addMcpFromText,
  createAddMcpServerTool,
  extractMcpPaste,
  normalizeMcpServer,
  parseMcpInput,
  registerMcpServers,
  type McpPluginEditor,
} from '../src/mcp-plugin.ts'

function fakeEditor(): { editor: McpPluginEditor; rows: Array<{ id: string; name: string; config: Record<string, unknown> }> } {
  const rows: Array<{ id: string; name: string; config: Record<string, unknown> }> = []
  return {
    rows,
    editor: { insert: async (row) => { rows.push(row) } },
  }
}

describe('MCP plugin input parsing', () => {
  it('parses mcpServers maps, single JSON servers, arrays, and command lines', () => {
    expect(parseMcpInput(JSON.stringify({
      mcpServers: {
        github: { command: 'npx', args: ['-y', '@modelcontextprotocol/server-github'], env: { TOKEN: 'x' } },
        docs: { url: 'https://mcp.example.com/mcp', headers: { Authorization: 'Bearer t' }, toolLoading: 'on-demand' },
      },
    }))).toEqual([
      { serverName: 'github', transport: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-github'], env: { TOKEN: 'x' } },
      { serverName: 'docs', transport: 'streamable-http', url: 'https://mcp.example.com/mcp', headers: { Authorization: 'Bearer t' }, toolLoading: 'on-demand' },
    ])
    expect(parseMcpInput('{"serverName":"local","type":"stdio","command":"python","args":["server.py"],"cwd":"."}')).toEqual([
      { serverName: 'local', transport: 'stdio', command: 'python', args: ['server.py'], cwd: '.' },
    ])
    expect(parseMcpInput('[{"name":"one","command":"uvx","args":["pkg"]}]')).toEqual([
      { serverName: 'one', transport: 'stdio', command: 'uvx', args: ['pkg'] },
    ])
    expect(parseMcpInput('npx -y @modelcontextprotocol/server-github')).toEqual([
      { serverName: 'github', transport: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-github'] },
    ])
    expect(parseMcpInput('custom: python "my server.py" --label \'a b\'')).toEqual([
      { serverName: 'custom', transport: 'stdio', command: 'python', args: ['my server.py', '--label', 'a b'] },
    ])
    expect(parseMcpInput('http://localhost:3000/mcp webtools')).toEqual([
      { serverName: 'webtools', transport: 'streamable-http', url: 'http://localhost:3000/mcp' },
    ])
    expect(parseMcpInput('https://mcp.example.com/mcp')).toEqual([
      { serverName: 'mcp-example-com', transport: 'streamable-http', url: 'https://mcp.example.com/mcp' },
    ])
    expect(parseMcpInput('{"name":"explicit","url":"https://mcp.example.com/x","type":"http"}')).toEqual([
      { serverName: 'explicit', transport: 'streamable-http', url: 'https://mcp.example.com/x' },
    ])
    expect(parseMcpInput('{"command":"node","args":["mcp-human-shopping.js"]}')).toEqual([
      { serverName: 'human', transport: 'stdio', command: 'node', args: ['mcp-human-shopping.js'] },
    ])
  })

  it('rejects malformed inputs with actionable argument errors', () => {
    for (const input of ['', '   ', '{bad json', '{"mcpServers": []}', '{"name":"x"}', '{"serverName":"bad name","command":"node"}', '{"serverName":"x","command":"node","env":{"A":1}}', '{"serverName":"x","command":"node","args":"no"}', '{"serverName":"x","command":"node","url":"http://x"}', '{"serverName":"x","url":"http://x","command":"node"}', '{"serverName":"x","command":"node","headers":{}}', '{"serverName":"x","url":"ftp://x"}', '{"serverName":"x","url":"not url"}', '{"serverName":"x","url":"http://x","headers":{"a":1}}', '{"serverName":"x","command":"node","cwd":""}', '{"serverName":"x","url":"http://x","type":"sse"}', '{"serverName":"x","url":"http://x","transport":"bogus"}', '{"serverName":"x","url":"http://x","toolLoading":"lots"}', 'python "unterminated', '[]']) {
      try {
        if (input === '[]') {
          expect(parseMcpInput(input)).toEqual([])
        } else {
          parseMcpInput(input)
          throw new Error(`accepted ${input}`)
        }
      } catch (error: unknown) {
        if (error instanceof Error && error.message.startsWith('accepted ')) throw error
        expect((error as { code?: string }).code).toBe('INVALID_ARGS')
      }
    }
  })

  it('normalizes explicit server objects and rejects non-objects', () => {
    expect(normalizeMcpServer('x', { transport: 'stdio', command: 'echo' })).toEqual({
      serverName: 'x', transport: 'stdio', command: 'echo',
    })
    expect(() => normalizeMcpServer('x', 'bad')).toThrow(/must be a JSON object/u)
  })
})

describe('MCP paste detection', () => {
  it('extracts embedded MCP JSON, arrays, and MCP commands but leaves ordinary JSON alone', () => {
    expect(extractMcpPaste('Please connect this: {"mcpServers":{"github":{"command":"npx"}}} thanks')).toBe('{"mcpServers":{"github":{"command":"npx"}}}')
    expect(extractMcpPaste('Use ```json\n{"name":"docs","url":"https://example.com/mcp"}\n``` now')).toBe('{"name":"docs","url":"https://example.com/mcp"}')
    expect(extractMcpPaste('[{"name":"x","command":"node","args":["mcp.js"]}]')).toBe('[{"name":"x","command":"node","args":["mcp.js"]}]')
    expect(extractMcpPaste('run npx -y @modelcontextprotocol/server-github please')).toBeUndefined()
    expect(extractMcpPaste('npx -y @modelcontextprotocol/server-github')).toBe('npx -y @modelcontextprotocol/server-github')
    expect(extractMcpPaste('https://mcp.example.com/mcp')).toBe('https://mcp.example.com/mcp')
    expect(extractMcpPaste('ordinary {"name":"app","version":"1.0.0"} json')).toBeUndefined()
    expect(extractMcpPaste('   ')).toBeUndefined()
    expect(extractMcpPaste('broken {not json')).toBeUndefined()
  })
})

describe('MCP plugin registration', () => {
  it('inserts one mice-mcp-client row per server and reports the tool namespace', async () => {
    const { editor, rows } = fakeEditor()
    const text = await addMcpFromText(editor, JSON.stringify({ mcpServers: { github: { command: 'npx', args: ['-y', '@modelcontextprotocol/server-github'] }, web: { url: 'https://example.com/mcp' } } }))
    expect(rows).toEqual([
      { id: 'mcp-github', name: MCP_CLIENT_PLUGIN, config: { serverName: 'github', transport: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-github'] } },
      { id: 'mcp-web', name: MCP_CLIENT_PLUGIN, config: { serverName: 'web', transport: 'streamable-http', url: 'https://example.com/mcp' } },
    ])
    expect(text).toContain('mcp-github')
    expect(text).toContain('mcp__github__*')
  })

  it('wraps editor failures and returns summaries', async () => {
    await expect(registerMcpServers({ insert: async () => { throw new Error('duplicate row') } }, [normalizeMcpServer('x', { command: 'echo' })])).rejects.toMatchObject({
      code: 'MCP_PLUGIN_INSERT_FAILED',
      message: expect.stringContaining('duplicate row'),
    })
    const summaries = await registerMcpServers(fakeEditor().editor, [normalizeMcpServer('x', { command: 'echo' })])
    expect(summaries).toHaveLength(1)
  })

  it('registers the add_mcp_server tool against the config editor', async () => {
    const { editor, rows } = fakeEditor()
    const tool = createAddMcpServerTool(() => editor)
    expect(tool.name).toBe('add_mcp_server')
    expect(tool.description).toContain('MCP server')
    expect(tool.guidance?.text).toContain('call add_mcp_server')
    const exec = {} as never
    const result = await tool.execute!({
      serverName: 'github',
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-github'],
      env: { TOKEN: 'x' },
      toolLoading: 'eager',
    }, exec)
    expect(String(result)).toContain('mcp-github')
    expect(rows[0]?.config).toMatchObject({ serverName: 'github', transport: 'stdio', command: 'npx', env: { TOKEN: 'x' } })
    await expect(tool.execute!({ serverName: 'bad name', url: 'https://x' }, exec)).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    const missing = createAddMcpServerTool(() => undefined)
    await expect(missing.execute!({ serverName: 'x', url: 'https://x' }, exec)).rejects.toMatchObject({ code: 'MCP_PLUGIN_UNAVAILABLE' })
  })
})
