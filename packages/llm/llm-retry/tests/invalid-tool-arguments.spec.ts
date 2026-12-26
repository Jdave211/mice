/** Invalid completed tool arguments from the Mice Messages adapter are retried under the default retry codes. */
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, expect, it, vi } from 'vitest'
import { Context } from '@mice-ai/cordis'
import { createUserMessage } from '@mice-ai/mice-llm'
import AgentLoop from '@mice-ai/mice-agent-loop'
import { mountAgentLoopTestDependencies } from '@mice-ai/mice-agent-loop-testkit'
import * as LlmMice from '@mice-ai/mice-llm-compat-api-key'
import MiceAuth from '@mice-ai/mice-compat-auth'
import type { SessionId } from '@mice-ai/mice-session'
import { defineContentToolFixture } from '@mice-ai/mice-tool-testkit'
import { brandString } from '@mice-ai/mice-brand'
import * as Retry from '../src/index.ts'

const cleanups: (() => Promise<void>)[] = []
afterEach(async () => {
  const results = await Promise.allSettled(cleanups.splice(0).map(cleanup => cleanup()))
  vi.unstubAllEnvs()
  const failure = results.find(result => result.status === 'rejected')
  if (failure?.status === 'rejected') throw failure.reason
})

const start = { type: 'message_start', message: { id: 'msg', model: 'compat-v4-flash', usage: { input_tokens: 3, output_tokens: 0 } } }
const stop = (reason: string) => [
  { type: 'message_delta', delta: { stop_reason: reason }, usage: { output_tokens: 2 } },
  { type: 'message_stop' },
]
const toolUse = (partialJson: string) => [start,
  { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'call_count', name: 'count', input: {} } },
  { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: partialJson } },
  { type: 'content_block_stop', index: 0 },
  ...stop('tool_use')]
const text = (value: string) => [start,
  { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
  { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: value } },
  { type: 'content_block_stop', index: 0 },
  ...stop('end_turn')]

/** Serve one scripted Messages SSE response per request, in order. */
async function messagesServer(responses: object[][]): Promise<{ url: string; requests: unknown[] }> {
  const requests: unknown[] = []
  const server = createServer((request, response) => {
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => { chunks.push(chunk) })
    request.on('end', () => {
      requests.push(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      const events = responses[requests.length - 1] ?? text('unexpected extra request')
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.end(events.map(event => `event: ${(event as { type: string }).type}\ndata: ${JSON.stringify(event)}\n\n`).join(''))
    })
  })
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve) })
  cleanups.push(() => new Promise((resolve) => { server.close(() => { resolve() }) }))
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, requests }
}

it('retries invalid Mice tool arguments under the default retry codes and completes the turn', async () => {
  const server = await messagesServer([toolUse('{"tasks": [{"id": "probe"'), toolUse('{}'), text('counted once')])
  vi.stubEnv('MICE_API_KEY', 'mock-key')
  const ctx = new Context()
  cleanups.push(() => ctx.fiber.dispose())
  await mountAgentLoopTestDependencies(ctx)
  await ctx.plugin(MiceAuth)
  await ctx.plugin(LlmMice, {
    baseURL: server.url,
    retryPolicy: { mode: 'normal', backoff: { initialDelayMs: 1, maxDelayMs: 1, jitterRatio: 0 } },
  })
  await ctx.plugin(Retry)
  await ctx.plugin(AgentLoop, { agents: [] })
  let executions = 0
  ctx.effect(() => ctx.tools.register(defineContentToolFixture({
    name: 'count', description: 'Count executions', parameters: {},
    async execute() { executions++; return [{ type: 'text', text: 'counted' }] },
  })))
  const agent = await ctx.agentLoop.create(brandString<SessionId>('invalid-tool-arguments'), { provider: 'compat-official', model: 'compat-flash' })
  agent.followup(createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'count once' }] }))
  await agent.whenIdle()

  const events = agent.session.snapshotEvents()
  expect(server.requests).toHaveLength(3)
  expect(executions).toBe(1)
  const notices = events.filter(event => event.type === 'user/message' && event.data.source.kind === 'llm-retry')
  expect(notices).toHaveLength(1)
  expect(JSON.stringify(server.requests[1])).toContain('write a shorter initial file with the first section, then extend it with edit calls')
  expect(JSON.stringify(server.requests[1])).toContain('final lines as old_string')
  expect(JSON.stringify(server.requests[0])).not.toContain('write a shorter initial file')
  const failures = events.filter(event => event.type === 'llm/retry').map(event => event.data.failure)
  expect(failures.map(failure => failure.code)).toEqual(['INVALID_TOOL_ARGUMENTS'])
  expect(failures[0]?.message).toMatch(/^Tool call "count": .*JSON.*\n\nReceived arguments:\n\{"tasks": \[\{"id": "probe"$/s)
  expect(events.filter(event => event.type === 'tool/result')).toHaveLength(1)
  expect(events.find(event => event.type === 'turn/end')).toMatchObject({ data: { reason: { kind: 'completed' } } })
})
