import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Config as OllamaConfig, OllamaAdapter, OllamaClient, normalizeOllamaBaseURL, pickInstalledModel, readLocalModelSelection, writeLocalModelSelection } from '@mice-ai/mice-llm-ollama'
import { OllamaRequestError } from '../src/client.ts'
import { ReasoningEffortId, resolveRetryPolicy } from '@mice-ai/mice-llm'

let server: Server
let base: string
let handler: (url: URL, body: unknown, res: import('node:http').ServerResponse) => void

beforeEach(async () => {
  handler = (_url, _body, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{}') }
  server = createServer((req, res) => {
    let text = ''
    req.on('data', (chunk) => { text += chunk })
    req.on('end', () => {
      const url = new URL(req.url ?? '/', base)
      let body: unknown
      if (text === '') body = undefined
      else {
        try { const parsed: unknown = JSON.parse(text); body = parsed } catch (_malformedBody) { body = text }
      }
      handler(url, body, res)
    })
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterEach(async () => {
  await new Promise<void>(resolve => server.close(() => { resolve() }))
})

function streamBody(lines: unknown[]): string {
  return `${lines.map(line => JSON.stringify(line)).join('\n')}\n`
}

describe('OllamaClient', () => {
  it('normalizes base URLs and lists tags and show metadata', async () => {
    expect(normalizeOllamaBaseURL('http://127.0.0.1:11434/v1/')).toBe('http://127.0.0.1:11434')
    expect(() => normalizeOllamaBaseURL('ftp://bad')).toThrow(/http/)
    expect(() => normalizeOllamaBaseURL('not a url')).toThrow(/invalid base URL/)

    handler = (url, _body, res) => {
      res.writeHead(200, { 'content-type': 'application/json' })
      if (url.pathname === '/api/tags') {
        res.end(JSON.stringify({
          models: [
            { name: 'qwen3.5:9b', model: 'qwen3.5:9b', size: 6_500_000_000, modified_at: '2026-12-01T00:00:00Z', details: { parameter_size: '9B', quantization_level: 'Q4_K_M', family: 'qwen3' } },
            { model: 'fallback:1b' },
            { name: '' },
            null,
          ],
        }))
        return
      }
      if (url.pathname === '/api/show') {
        res.end(JSON.stringify({
          capabilities: ['completion', 'tools', 'vision'],
          model_info: { 'qwen3.context_length': 65536 },
          details: { family: 'qwen3' },
        }))
        return
      }
      res.end('{}')
    }
    const client = new OllamaClient(`${base}/v1/`)
    expect(client.baseURL).toBe(base)
    expect(await client.listTags()).toEqual([
      { name: 'qwen3.5:9b', model: 'qwen3.5:9b', size: 6_500_000_000, modified_at: '2026-12-01T00:00:00Z', details: { parameter_size: '9B', quantization_level: 'Q4_K_M', family: 'qwen3' } },
      { name: 'fallback:1b', model: 'fallback:1b' },
    ])
    const show = await client.show('qwen3.5:9b')
    expect(show.capabilities).toContain('vision')
    expect(show.model_info?.['qwen3.context_length']).toBe(65536)
    expect((await client.show('other'))).toMatchObject({ capabilities: expect.any(Array) })
  })

  it('maps tags/show/pull/delete failures to OllamaRequestError', async () => {
    handler = (_url, _body, res) => {
      res.writeHead(500, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: 'boom' }))
    }
    const client = new OllamaClient(base)
    await expect(client.listTags()).rejects.toBeInstanceOf(OllamaRequestError)
    await expect(client.show('x')).rejects.toMatchObject({ message: 'boom', status: 500 })
    const pull = (async () => { for await (const _ of client.pull('x')) { /* drain */ } })()
    await expect(pull).rejects.toMatchObject({ message: 'boom' })
    await expect(client.deleteModel('x')).rejects.toMatchObject({ message: 'boom' })

    handler = (_url, _body, res) => {
      res.writeHead(200, { 'content-type': 'application/x-ndjson' })
      res.end(streamBody([{ status: 'pulling', total: 100, completed: 10 }, { error: 'pull failed' }]))
    }
    const progress: unknown[] = []
    await expect((async () => {
      for await (const record of client.pull('x')) progress.push(record)
    })()).rejects.toThrow('pull failed')
    expect(progress).toEqual([{ status: 'pulling', total: 100, completed: 10 }])
  })

  it('streams pull progress and deletes models', async () => {
    const requests: Array<{ path: string; body: unknown }> = []
    handler = (url, body, res) => {
      requests.push({ path: url.pathname, body })
      if (url.pathname === '/api/pull') {
        res.writeHead(200, { 'content-type': 'application/x-ndjson' })
        res.end(streamBody([{ status: 'pulling manifest' }, { status: 'success', digest: 'abc' }]))
        return
      }
      res.writeHead(200)
      res.end(JSON.stringify({}))
    }
    const client = new OllamaClient(base)
    const records = []
    for await (const record of client.pull('qwen3.5:9b')) records.push(record)
    expect(records).toEqual([{ status: 'pulling manifest' }, { status: 'success', digest: 'abc' }])
    await client.deleteModel('qwen3.5:9b')
    expect(requests.map(request => request.path)).toEqual(['/api/pull', '/api/delete'])
    expect(requests[0]?.body).toEqual({ model: 'qwen3.5:9b', stream: true })
    expect(requests[1]?.body).toEqual({ model: 'qwen3.5:9b' })
  })
})

describe('OllamaClient local auto-start', () => {
  it('starts a loopback server after a connection failure and retries once', async () => {
    let attempts = 0
    const fetchImpl: typeof fetch = async () => {
      attempts += 1
      if (attempts === 1) throw new TypeError('fetch failed')
      return new Response(JSON.stringify({ models: [{ name: 'qwen3.5:4b' }] }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    const startServer = vi.fn(async () => undefined)
    const client = new OllamaClient('http://127.0.0.1:11434', fetchImpl, { autoStart: true, startServer })
    expect(await client.listTags()).toEqual([{ name: 'qwen3.5:4b' }])
    expect(startServer).toHaveBeenCalledTimes(1)
    expect(startServer).toHaveBeenCalledWith('http://127.0.0.1:11434', fetchImpl)
    expect(attempts).toBe(2)
  })

  it('does not auto-start when disabled or when the endpoint is remote', async () => {
    const fetchImpl: typeof fetch = async () => { throw new TypeError('fetch failed') }
    const startServer = vi.fn(async () => undefined)
    const disabled = new OllamaClient('http://127.0.0.1:11434', fetchImpl, { autoStart: false, startServer })
    await expect(disabled.listTags()).rejects.toBeInstanceOf(OllamaRequestError)
    expect(startServer).not.toHaveBeenCalled()
    const remote = new OllamaClient('http://192.0.2.1:11434', fetchImpl, { autoStart: true, startServer })
    await expect(remote.listTags()).rejects.toBeInstanceOf(OllamaRequestError)
    expect(startServer).not.toHaveBeenCalled()
  })

  it('reports server-start failure with the original connection error', async () => {
    const fetchImpl: typeof fetch = async () => { throw new TypeError('fetch failed') }
    const startServer = vi.fn(async () => { throw new Error('Ollama is not installed or was not found') })
    const client = new OllamaClient('http://127.0.0.1:11434', fetchImpl, { autoStart: true, startServer })
    await expect(client.listTags()).rejects.toThrow(/could not reach Ollama.*Ollama is not installed/)
  })

  it('chooses a generation model before embedding helpers when discovering installed models', () => {
    expect(pickInstalledModel([{ id: 'nomic-embed-text:latest' }, { id: 'qwen3.5:4b' }])).toBe('qwen3.5:4b')
    expect(pickInstalledModel([{ id: 'nomic-embed-text:latest' }])).toBe('nomic-embed-text:latest')
    expect(pickInstalledModel([])).toBeUndefined()
  })
})

describe('OllamaAdapter', () => {
  function adapter(options: Partial<ConstructorParameters<typeof OllamaAdapter>[0]> = {}): OllamaAdapter {
    return new OllamaAdapter({ provider: 'local', baseURL: base, contextWindow: 32768, maxTokens: 4096, ...options })
  }

  it('parses a provider retry policy in the plugin config and resolves its defaults', () => {
    const parsed = OllamaConfig({ retryPolicy: { mode: 'normal', maxRetries: 1 } })
    expect(parsed.retryPolicy).toMatchObject({
      mode: 'normal',
      maxRetries: 1,
      backoff: { initialDelayMs: 500, maxDelayMs: 10_000, jitterRatio: 0.1 },
    })
  })

  it('exposes a configured provider retry policy and defaults to the shared one when omitted', () => {
    const policy = resolveRetryPolicy({ mode: 'normal', maxRetries: 1 }, 'test retryPolicy')
    expect(adapter({ retryPolicy: policy }).providerRetryPolicy('local')).toBe(policy)
    expect(adapter().providerRetryPolicy('local')).toBeUndefined()
  })

  it('discovers installed models and resolves model metadata', async () => {
    handler = (url, _body, res) => {
      res.writeHead(200, { 'content-type': 'application/json' })
      if (url.pathname === '/api/tags') {
        res.end(JSON.stringify({ models: [{ name: 'qwen3.5:9b', details: { parameter_size: '9B', quantization_level: 'Q4_K_M' } }] }))
      } else if (url.pathname === '/api/show') {
        res.end(JSON.stringify({ capabilities: ['completion', 'tools'], model_info: { 'general.architecture': 'qwen3', 'qwen3.context_length': 32768 } }))
      } else {
        res.end('{}')
      }
    }
    const a = adapter()
    expect(a.providerInfo('local')).toEqual({ id: 'local', name: 'Ollama (local)' })
    expect(await a.listModels('local')).toEqual([
      { provider: 'local', id: 'qwen3.5:9b', name: 'qwen3.5:9b', description: '9B · Q4_K_M', inputModalities: ['text', 'image'] },
    ])
    expect(await a.resolveModel('local', 'qwen3.5:9b')).toEqual({
      provider: 'local', id: 'qwen3.5:9b', name: 'qwen3.5:9b', description: expect.stringContaining('ctx 32768'), inputModalities: ['text'],
      context: { contextWindow: 32768 }, defaultMaxTokens: 4096,
    })

    handler = (_url, _body, res) => {
      res.writeHead(404, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: 'model not found' }))
    }
    await expect(a.resolveModel('local', 'missing')).rejects.toMatchObject({ code: 'UNKNOWN_MODEL' })
  })

  it('streams text and reasoning chunks with usage', async () => {
    let seenBody: Record<string, unknown> | undefined
    handler = (url, body, res) => {
      if (url.pathname === '/api/show') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ capabilities: ['completion', 'tools', 'thinking'], model_info: { 'x.context_length': 8192 } }))
        return
      }
      seenBody = body as Record<string, unknown>
      res.writeHead(200, { 'content-type': 'application/x-ndjson' })
      res.end(streamBody([
        { message: { thinking: 'hmm' }, done: false },
        { message: { content: 'Hello' }, done: false },
        { message: { content: ' world' }, done: false },
        { message: {}, done: true, done_reason: 'stop', prompt_eval_count: 12, eval_count: 5 },
      ]))
    }
    const a = adapter({ think: false })
    const chunks = []
    for await (const chunk of a.stream({ provider: 'local', model: 'qwen3.5:9b', messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }], tools: [{ name: 'read', description: 'Read', parameters: { type: 'object' } }], temperature: 0.2, maxTokens: 100, stop: ['STOP'] })) chunks.push(chunk)
    expect(chunks).toEqual([
      { type: 'block-start', index: 0, blockType: 'reasoning' },
      { type: 'reasoning-delta', index: 0, text: 'hmm' },
      { type: 'block-end', index: 0, block: { type: 'reasoning', text: 'hmm' } },
      { type: 'block-start', index: 1, blockType: 'text' },
      { type: 'text-delta', index: 1, text: 'Hello' },
      { type: 'text-delta', index: 1, text: ' world' },
      { type: 'block-end', index: 1, block: { type: 'text', text: 'Hello world' } },
      { type: 'usage', usage: { inputTokens: 12, outputTokens: 5, totalTokens: 17 } },
      { type: 'finish', reason: { kind: 'stop' } },
    ])
    expect(seenBody).toMatchObject({
      model: 'qwen3.5:9b',
      stream: true,
      think: false,
      tools: [{ type: 'function', function: { name: 'read', description: 'Read', parameters: { type: 'object' } } }],
      options: { num_ctx: 8192, temperature: 0.2, num_predict: 100, stop: ['STOP'] },
    })
  })

  it('advertises thinking efforts and honors an explicit reasoningEffort override', async () => {
    let seenBody: Record<string, unknown> | undefined
    handler = (url, body, res) => {
      if (url.pathname === '/api/show') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ capabilities: ['completion', 'tools', 'thinking'], details: { parameter_size: '4.5B' }, model_info: { 'qwen3_5.context_length': 16384 } }))
        return
      }
      seenBody = body as Record<string, unknown>
      res.writeHead(200, { 'content-type': 'application/x-ndjson' })
      res.end(streamBody([
        { message: { thinking: 'considering' }, done: false },
        { message: { content: 'answer' }, done: false },
        { message: {}, done: true, done_reason: 'stop' },
      ]))
    }
    const a = adapter()
    const info = await a.resolveModel('local', 'qwen3.5:4b')
    expect(info.reasoning?.efforts.map(effort => effort.id)).toEqual(['off', 'on'])
    expect(info.reasoning?.defaultEffort).toBe('off')
    const chunks = []
    for await (const chunk of a.stream({
      provider: 'local', model: 'qwen3.5:4b', messages: [], reasoningEffort: ReasoningEffortId('on'),
    })) chunks.push(chunk)
    expect(seenBody?.think).toBe(true)
    expect(chunks).toContainEqual({ type: 'reasoning-delta', index: 0, text: 'considering' })
    for await (const _chunk of a.stream({
      provider: 'local', model: 'qwen3.5:4b', messages: [], reasoningEffort: ReasoningEffortId('off'),
    })) { /* drain */ }
    expect(seenBody?.think).toBe(false)
  })

  it('maps tool calls and history roles into Ollama chat messages', async () => {
    let seen: Record<string, unknown> | undefined
    handler = (url, body, res) => {
      if (url.pathname === '/api/show') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ capabilities: ['completion', 'tools'] }))
        return
      }
      seen = body as Record<string, unknown>
      res.writeHead(200, { 'content-type': 'application/x-ndjson' })
      res.end(streamBody([
        { message: { content: 'checking', tool_calls: [{ function: { name: 'read', arguments: { file_path: 'a.txt' } } }] }, done: false },
        { message: {}, done: true, done_reason: 'stop' },
      ]))
    }
    const a = adapter()
    const options = {
      provider: 'local', model: 'qwen3.5:9b', system: 'be brief',
      messages: [
        { role: 'developer', content: [{ type: 'text', text: 'guidance' }] },
        { role: 'user', content: [{ type: 'text', text: 'hello' }] },
        { role: 'assistant', content: [{ type: 'text', text: 'sure' }, { type: 'reasoning', text: 'why' }, { type: 'tool-call', id: 'call-1', name: 'read', arguments: '{"file_path":"a.txt"}' }] },
        { role: 'tool', toolCallId: 'call-1', source: { kind: 'tool', callId: 'call-1' }, content: [{ type: 'text', text: 'data' }] },
      ],
    } as never
    const chunks = []
    for await (const chunk of a.stream(options)) chunks.push(chunk)
    expect(chunks.filter(chunk => chunk.type === 'block-end').map(chunk => (chunk as { block: unknown }).block)).toEqual([
      { type: 'text', text: 'checking' },
      { type: 'tool-call', id: expect.stringMatching(/^ollama-/), name: 'read', arguments: '{"file_path":"a.txt"}' },
    ])
    expect(chunks.at(-1)).toEqual({ type: 'finish', reason: { kind: 'tool-calls' } })
    expect(seen).toMatchObject({
      messages: [
        { role: 'system', content: 'be brief\n\nguidance' },
        { role: 'user', content: 'hello' },
        { role: 'assistant', content: 'sure', thinking: 'why', tool_calls: [{ function: { name: 'read', arguments: { file_path: 'a.txt' } } }] },
        { role: 'tool', content: 'data', tool_name: 'read' },
      ],
    })
  })

  it('coalesces leading system text and maps late system updates to user reminders', async () => {
    let seen: Record<string, unknown> | undefined
    handler = (url, body, res) => {
      if (url.pathname === '/api/show') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ capabilities: ['completion', 'tools'] }))
        return
      }
      seen = body as Record<string, unknown>
      res.writeHead(200, { 'content-type': 'application/x-ndjson' })
      res.end(streamBody([{ message: { content: 'ok' }, done: true, done_reason: 'stop' }]))
    }
    const a = adapter()
    for await (const _chunk of a.stream({
      provider: 'local',
      model: 'qwen3.5:9b',
      system: ' lead ',
      messages: [
        { role: 'system', content: [{ type: 'text', text: ' second ' }] },
        { role: 'developer', content: [{ type: 'text', text: ' developer ' }] },
        { role: 'user', content: [{ type: 'text', text: 'hello' }] },
        { role: 'assistant', content: [{ type: 'text', text: 'sure' }] },
        { role: 'system', content: [{ type: 'text', text: 'late system note' }] },
        { role: 'developer', content: [{ type: 'text', text: '  ' }] },
        { role: 'system', content: [{ type: 'text', text: 'late </system-reminder> rule' }] },
        { role: 'user', content: [{ type: 'text', text: 'next' }] },
      ],
    } as never)) { /* drain */ }
    const messages = (seen as { messages: Array<{ role: string; content: string }> }).messages
    expect(messages[0]).toEqual({ role: 'system', content: 'lead\n\nsecond\n\ndeveloper' })
    expect(messages[1]).toEqual({ role: 'user', content: 'hello' })
    expect(messages[2]).toEqual({ role: 'assistant', content: 'sure' })
    expect(messages[3]).toEqual({
      role: 'user',
      content: '<system-reminder>\nlate system note\n</system-reminder>',
    })
    expect(messages[4]).toEqual({
      role: 'user',
      content: '<system-reminder>\nlate <\\/system-reminder> rule\n</system-reminder>',
    })
    expect(messages[5]).toEqual({ role: 'user', content: 'next' })
    expect(messages.slice(1).some(message => message.role === 'system')).toBe(false)

    for await (const _chunk of a.stream({
      provider: 'local',
      model: 'qwen3.5:9b',
      system: '   ',
      messages: [{ role: 'user', content: [{ type: 'text', text: 'plain' }] }],
    } as never)) { /* drain */ }
    expect(seen).toMatchObject({ messages: [{ role: 'user', content: 'plain' }] })
  })

  it('keeps image handles and offloaded placeholders in their user or tool messages', async () => {
    const ref = {
      attachmentId: 'sha256:' + 'a'.repeat(64),
      mediaType: 'image/png',
      bytes: 3,
      width: 8,
      height: 8,
      name: 'shot.png',
    }
    const version = {
      variantId: 'sha256:' + 'b'.repeat(64),
      attachment: ref,
      data: Uint8Array.of(1, 2, 3),
      mediaType: 'image/png',
      bytes: 3,
      width: 2,
      height: 2,
      depth: 'uchar',
      space: 'srgb',
      hasAlpha: false,
    }
    const readImageRequest = vi.fn(async () => version)
    let seen: Record<string, unknown> | undefined
    handler = (url, body, res) => {
      if (url.pathname === '/api/show') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ capabilities: ['completion', 'tools', 'vision'] }))
        return
      }
      seen = body as Record<string, unknown>
      res.writeHead(200, { 'content-type': 'application/x-ndjson' })
      res.end(streamBody([{ message: { content: 'seen' }, done: true, done_reason: 'stop' }]))
    }
    const a = adapter({ attachments: { readImageRequest } as never })
    for await (const _chunk of a.stream({
      provider: 'local',
      model: 'qwen3.5:9b',
      system: 'vision',
      messages: [
        { role: 'assistant', content: [{ type: 'tool-call', id: 'shot', name: 'read_image', arguments: '{}' }] },
        {
          role: 'tool', toolCallId: 'shot', isError: false,
          content: [{ type: 'text', text: 'Look:' }, { type: 'image', attachment: ref }],
        },
        { role: 'user', content: [{ type: 'image', attachment: ref }, { type: 'text', text: ' after' }] },
        { role: 'user', content: [{ type: 'image', attachment: ref, offloaded: true }] },
        { role: 'user', content: [{ type: 'text', text: '' }] },
      ],
    } as never)) { /* drain */ }
    const messages = (seen as {
      messages: Array<{ role: string; content: string; images?: string[] }>
    }).messages
    expect(messages.map(message => message.role)).toEqual(['system', 'assistant', 'tool', 'user', 'user', 'user'])
    expect(messages[0]).toEqual({ role: 'system', content: 'vision' })
    expect(messages[2]?.content).toContain('Look:\nImage "shot.png"')
    expect(messages[2]?.content).toContain('request preview 2x2px')
    expect(messages[2]?.images).toEqual(['AQID'])
    expect(messages[3]?.content).toContain('Image "shot.png"')
    expect(messages[3]?.content).toContain('after')
    expect(messages[3]?.images).toEqual(['AQID'])
    expect(messages[4]?.content).toContain('[image omitted to fit request image limits;')
    expect(messages[4]?.images).toBeUndefined()
    expect(messages[5]).toEqual({ role: 'user', content: '' })
    expect(readImageRequest).toHaveBeenCalledTimes(2)

    const bare = adapter()
    await expect((async () => {
      for await (const _chunk of bare.stream({
        provider: 'local',
        model: 'qwen3.5:9b',
        messages: [{ role: 'user', content: [{ type: 'image', attachment: ref }] }],
      } as never)) { /* drain */ }
    })()).rejects.toMatchObject({ code: 'UNSUPPORTED_CONTENT' })
  })

  it('falls back to prompted JSON or grammar-constrained tool calls without native tool templates', async () => {
    let seenBody: Record<string, unknown> | undefined
    handler = (url, body, res) => {
      if (url.pathname === '/api/show') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ capabilities: ['completion'], model_info: { 'x.context_length': 8192 } }))
        return
      }
      seenBody = body as Record<string, unknown>
      res.writeHead(200, { 'content-type': 'application/x-ndjson' })
      res.end(streamBody([
        { message: { content: '{"tool":"read",' }, done: false },
        { message: { content: '"arguments":{"file_path":"a.txt"}}' }, done: false },
        { message: {}, done: true, done_reason: 'stop' },
      ]))
    }
    const tools = [{ name: 'read', description: 'Read a file', parameters: { type: 'object', properties: { file_path: { type: 'string' } } } }]
    const prompted = adapter()
    const promptedChunks = []
    for await (const chunk of prompted.stream({ provider: 'local', model: 'ornith-1.5:9b', messages: [], tools } as never)) promptedChunks.push(chunk)
    expect(seenBody?.tools).toBeUndefined()
    expect(seenBody?.format).toBeUndefined()
    expect(JSON.stringify(seenBody?.messages)).toContain('no native tool-calling channel')
    expect(promptedChunks.filter(chunk => chunk.type === 'block-end').map(chunk => (chunk as { block: { type: string; name?: string; arguments?: string } }).block)).toEqual([
      { type: 'tool-call', id: expect.stringMatching(/^ollama-/), name: 'read', arguments: '{"file_path":"a.txt"}' },
    ])
    expect(promptedChunks.at(-1)).toEqual({ type: 'finish', reason: { kind: 'tool-calls' } })

    handler = (url, body, res) => {
      if (url.pathname === '/api/show') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ capabilities: ['completion'] }))
        return
      }
      seenBody = body as Record<string, unknown>
      res.writeHead(200, { 'content-type': 'application/x-ndjson' })
      res.end(streamBody([
        { message: { content: '{"answer":"hello"}' }, done: false },
        { message: {}, done: true, done_reason: 'stop' },
      ]))
    }
    const grammar = adapter()
    const grammarChunks = []
    for await (const chunk of grammar.stream({ provider: 'local', model: 'lfm3:1.7b', messages: [], tools } as never)) grammarChunks.push(chunk)
    expect(seenBody?.format).toMatchObject({ type: 'object', properties: { tool: { enum: ['read'] } } })
    expect(seenBody?.tools).toBeUndefined()
    expect(grammarChunks.map(chunk => chunk.type)).toEqual(['block-start', 'text-delta', 'block-end', 'finish'])
    expect(grammarChunks[1]).toEqual({ type: 'text-delta', index: 0, text: 'hello' })

    handler = (url, _body, res) => {
      if (url.pathname === '/api/show') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ capabilities: ['completion'] }))
        return
      }
      res.writeHead(200, { 'content-type': 'application/x-ndjson' })
      res.end(streamBody([
        { message: { content: 'plain answer' }, done: false },
        { message: {}, done: true, done_reason: 'stop' },
      ]))
    }
    const plainChunks = []
    for await (const chunk of prompted.stream({ provider: 'local', model: 'ornith-1.5:9b', messages: [], tools } as never)) plainChunks.push(chunk)
    expect(plainChunks[1]).toEqual({ type: 'text-delta', index: 0, text: 'plain answer' })
  })

  it('retries without grammar format when the runner reports structured output unavailable', async () => {
    let chatCalls = 0
    let retriedBody: Record<string, unknown> | undefined
    handler = (url, body, res) => {
      if (url.pathname === '/api/show') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ capabilities: ['completion'] }))
        return
      }
      chatCalls += 1
      if (chatCalls === 1) {
        res.writeHead(400, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ error: 'structured output is unavailable' }))
        return
      }
      retriedBody = body as Record<string, unknown>
      res.writeHead(200, { 'content-type': 'application/x-ndjson' })
      res.end(streamBody([
        { message: { content: '{"answer":"fallback ok"}' }, done: false },
        { message: {}, done: true, done_reason: 'stop' },
      ]))
    }
    const a = adapter()
    const chunks = []
    for await (const chunk of a.stream({
      provider: 'local', model: 'lfm3:1.7b', messages: [],
      tools: [{ name: 'read', description: 'Read', parameters: { type: 'object' } }],
    } as never)) chunks.push(chunk)
    expect(chatCalls).toBe(2)
    expect(retriedBody?.format).toBeUndefined()
    expect(chunks.map(chunk => chunk.type)).toEqual(['block-start', 'text-delta', 'block-end', 'finish'])
    expect(chunks[1]).toEqual({ type: 'text-delta', index: 0, text: 'fallback ok' })
  })

  it('limits one assistant response to maxToolCallsPerStep tool calls', async () => {
    handler = (url, _body, res) => {
      if (url.pathname === '/api/show') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ capabilities: ['tools'] }))
        return
      }
      res.writeHead(200, { 'content-type': 'application/x-ndjson' })
      res.end(streamBody([
        { message: { tool_calls: [
          { function: { name: 'read', arguments: { file_path: 'a' } } },
          { function: { name: 'write', arguments: { file_path: 'b' } } },
        ] }, done: false },
        { message: {}, done: true, done_reason: 'stop' },
      ]))
    }
    const a = adapter({ maxToolCallsPerStep: 1 })
    const chunks = []
    for await (const chunk of a.stream({ provider: 'local', model: 'qwen3.5:9b', messages: [] } as never)) chunks.push(chunk)
    const ends = chunks.filter(chunk => chunk.type === 'block-end').map(chunk => (chunk as { block: { name?: string } }).block)
    expect(ends.map(block => block.name)).toEqual(['read'])
  })

  it('serializes Ollama chat requests and cancels queued requests without blocking later work', async () => {
    let activeChats = 0
    let maxActiveChats = 0
    const started: string[] = []
    const releases: Array<() => void> = []
    handler = (url, body, res) => {
      if (url.pathname === '/api/show') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ capabilities: ['completion', 'tools'] }))
        return
      }
      const messages = (body as { messages?: Array<{ role?: string; content?: string }> }).messages ?? []
      const prompt = messages.find(message => message.role === 'user')?.content ?? ''
      started.push(prompt)
      activeChats += 1
      maxActiveChats = Math.max(maxActiveChats, activeChats)
      res.writeHead(200, { 'content-type': 'application/x-ndjson' })
      res.write(`${JSON.stringify({ message: { content: `reply:${prompt}` }, done: false })}\n`)
      releases.push(() => {
        activeChats -= 1
        res.end(`${JSON.stringify({ message: {}, done: true, done_reason: 'stop' })}\n`)
      })
    }
    const waitFor = async (predicate: () => boolean): Promise<void> => {
      for (let attempt = 0; attempt < 100 && !predicate(); attempt += 1) {
        await new Promise(resolve => setTimeout(resolve, 5))
      }
      expect(predicate()).toBe(true)
    }
    const a = adapter()
    const collect = async (prompt: string, signal?: AbortSignal): Promise<string> => {
      let text = ''
      for await (const chunk of a.stream({
        provider: 'local', model: 'qwen3.5:9b',
        messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
        ...(signal === undefined ? {} : { signal }),
      } as never)) {
        if (chunk.type === 'text-delta') text += chunk.text
      }
      return text
    }
    const first = collect('first')
    await waitFor(() => started.length === 1)
    const queuedController = new AbortController()
    const cancelled = collect('cancelled', queuedController.signal)
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(started).toEqual(['first'])
    queuedController.abort()
    await expect(cancelled).rejects.toMatchObject({ code: 'ABORTED' })
    const third = collect('third')
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(started).toEqual(['first'])
    releases[0]?.()
    expect(await first).toBe('reply:first')
    await waitFor(() => started.length === 2)
    expect(started).toEqual(['first', 'third'])
    releases[1]?.()
    expect(await third).toBe('reply:third')
    expect(maxActiveChats).toBe(1)
    const alreadyAborted = new AbortController()
    alreadyAborted.abort()
    await expect(collect('never', alreadyAborted.signal)).rejects.toMatchObject({ code: 'ABORTED' })
    expect(started).toEqual(['first', 'third'])
  })

  it('releases the chat queue after an active stream is aborted', async () => {
    let chats = 0
    let notifyClosed!: () => void
    const closed = new Promise<void>((resolve) => { notifyClosed = resolve })
    handler = (url, _body, res) => {
      if (url.pathname === '/api/show') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ capabilities: ['completion', 'tools'] }))
        return
      }
      chats += 1
      if (chats === 1) {
        res.writeHead(200, { 'content-type': 'application/x-ndjson' })
        res.write(`${JSON.stringify({ message: { content: 'partial' }, done: false })}\n`)
        res.on('close', () => { notifyClosed() })
        return
      }
      res.writeHead(200, { 'content-type': 'application/x-ndjson' })
      res.end(streamBody([
        { message: { content: 'after abort' }, done: false },
        { message: {}, done: true, done_reason: 'stop' },
      ]))
    }
    const a = adapter()
    const controller = new AbortController()
    const consume = async (): Promise<void> => {
      for await (const chunk of a.stream({
        provider: 'local', model: 'qwen3.5:9b', messages: [], signal: controller.signal,
      } as never)) {
        if (chunk.type === 'text-delta') controller.abort()
      }
    }
    await expect(consume()).rejects.toMatchObject({ code: 'ABORTED' })
    await closed
    let text = ''
    for await (const chunk of a.stream({
      provider: 'local', model: 'qwen3.5:9b', messages: [{ role: 'user', content: [{ type: 'text', text: 'next' }] }],
    } as never)) {
      if (chunk.type === 'text-delta') text += chunk.text
    }
    expect(chats).toBe(2)
    expect(text).toBe('after abort')
  })

  it('classifies HTTP errors, empty responses, and malformed streams', async () => {
    const a = adapter()
    handler = (url, _body, res) => {
      if (url.pathname === '/api/show') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{}'); return }
      res.writeHead(404, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: 'model not found' }))
    }
    const drain = async (options: Record<string, unknown>) => {
      for await (const _chunk of a.stream({ provider: 'local', model: 'qwen3.5:9b', messages: [], ...options } as never)) { /* drain */ }
    }
    await expect(drain({})).rejects.toMatchObject({ code: 'UNKNOWN_MODEL' })

    handler = (url, _body, res) => {
      if (url.pathname === '/api/show') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{}'); return }
      res.writeHead(500, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: 'context length exceeded' }))
    }
    await expect(drain({})).rejects.toMatchObject({ code: 'SERVER' })

    handler = (url, _body, res) => {
      if (url.pathname === '/api/show') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{}'); return }
      res.writeHead(200, { 'content-type': 'application/x-ndjson' })
      res.end(streamBody([{ message: {}, done: true, done_reason: 'stop' }]))
    }
    await expect(drain({})).rejects.toMatchObject({ code: 'EMPTY_RESPONSE' })

    handler = (url, _body, res) => {
      if (url.pathname === '/api/show') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{}'); return }
      res.writeHead(500, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: 'llama-server returned invalid tool call arguments for "write": unexpected end of JSON input' }))
    }
    await expect(drain({})).rejects.toMatchObject({ code: 'INVALID_TOOL_ARGUMENTS', message: expect.stringContaining('invalid tool call arguments for "write"') })

    handler = (url, _body, res) => {
      if (url.pathname === '/api/show') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{}'); return }
      res.writeHead(200, { 'content-type': 'application/x-ndjson' })
      res.end(streamBody([{ error: 'llama-server returned invalid tool call arguments for "write": unexpected end of JSON input' }]))
    }
    await expect(drain({})).rejects.toMatchObject({ code: 'INVALID_TOOL_ARGUMENTS' })

    handler = (url, _body, res) => {
      if (url.pathname === '/api/show') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{}'); return }
      res.writeHead(200, { 'content-type': 'application/x-ndjson' })
      res.end('{bad json}\n')
    }
    await expect(drain({})).rejects.toMatchObject({ code: 'MALFORMED_RESPONSE' })
  })
})

describe('local model selection helpers', () => {
  it('reads and writes the selected model atomically', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mice-ollama-selection-'))
    try {
      const file = join(dir, 'nested', 'local-model.json')
      expect(await readLocalModelSelection(file)).toBeUndefined()
      await writeLocalModelSelection(file, 'qwen3.5:9b')
      expect(await readLocalModelSelection(file)).toBe('qwen3.5:9b')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
