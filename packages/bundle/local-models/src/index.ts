/**
 * `mice models` app: list, download, select, and delete models on the
 * locally running Ollama server. Selection is persisted under the Harness home
 * and read by the shipped `local` and `local-web` profiles.
 * @module @mice-ai/mice-local-models
 */

import { randomUUID } from 'node:crypto'
import { statfsSync } from 'node:fs'
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { totalmem } from 'node:os'
import { dirname, join } from 'node:path'
import type { Context } from '@mice-ai/cordis'
import { Command } from 'commander'
import { parseCmdline } from '@mice-ai/mice-cmdline'
import {
  OllamaClient,
  OllamaRequestError,
  cleanupOrphanedOllamaBlobs,
  deriveModelProfile,
  diagnoseHuggingFaceSource,
  formatHuggingFacePlan,
  installHuggingFaceModel,
  isLinkLikeSource,
  normalizeOllamaBaseURL,
  parseHuggingFaceSource,
  pickInstalledModel,
  readLocalModelSelection,
  writeLocalModelSelection,
} from '@mice-ai/mice-llm-ollama'
import type { OllamaPullProgress, OllamaShow } from '@mice-ai/mice-llm-ollama'
import type {} from '@mice-ai/cordis'
import { LOCAL_MODEL_CATALOG, hasDiskSpace, modelFit, requiredFreeGB } from './catalog.ts'
import { renderInstalledModels, renderModelGuide, renderModelRecommendations, type InstalledModelRow } from './render.ts'
import type { LocalHardware } from './catalog.ts'
import { USECASE_CASES, type UsecaseCase, type UsecaseReply, type UsecaseToolResult } from './usecase-cases.ts'
import {
  evaluateEvalGate,
  findLatestBaseline,
  formatEvalComparison,
  formatEvalSummary,
  parseEvalHistory,
  summarizeEvalRecords,
  type EvalGateThresholds,
  type EvalRecord,
} from './eval-metrics.ts'

/** Stable Cordis plugin name. */
export const name = 'local-models-app'

/** Services required before the command can parse its arguments. */
export const inject = ['cmdlineArgs']

/** Plugin config. */
export interface Config {
  /** Ollama root without `/api`, for example `http://127.0.0.1:11434`. */
  baseURL: string
  /** Path to the persisted selected-model JSON document. */
  selectionFile: string
}

function formatBytes(bytes: number | undefined): string {
  if (bytes === undefined) return ''
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`
  return `${bytes} B`
}

async function resolveModelSelection(
  client: OllamaClient,
  selectionFile: string,
  explicit?: string,
): Promise<string | undefined> {
  const chosen = (explicit ?? '').trim()
  if (chosen !== '') return chosen
  const saved = await readLocalModelSelection(selectionFile)
  if (saved !== undefined && saved.trim() !== '') return saved.trim()
  return pickInstalledModel((await client.listTags()).map(tag => ({ id: tag.name || tag.model || '' })))
}

function installedFitLabel(sizeGB: number | undefined, fit: string): string {
  if (sizeGB === undefined) return 'fit unknown'
  if (fit === 'comfortable') return 'fits comfortably'
  if (fit === 'tight') return 'tight fit'
  return 'needs more RAM'
}

function parseContextWindow(show: OllamaShow | undefined): number | undefined {
  if (show?.model_info === undefined) return undefined
  for (const [key, value] of Object.entries(show.model_info)) {
    if (key === 'context_length' || key.endsWith('.context_length')) {
      const parsed = typeof value === 'number' ? value : Number(value)
      if (Number.isInteger(parsed) && parsed > 0) return parsed
    }
  }
  return undefined
}

function toolSupport(show: OllamaShow | undefined): string {
  if (show?.capabilities === undefined) return 'unknown (Ollama reported no capability list)'
  return show.capabilities.includes('tools')
    ? 'yes (function calling advertised; harness tools will be offered)'
    : 'no (Ollama does not advertise function calling; tool use may fail)'
}

function hardware(selectionFile: string): LocalHardware {
  let freeDiskGB: number | undefined
  try {
    let probe = dirname(selectionFile)
    try { statfsSync(probe) } catch { probe = process.cwd() }
    const stats = statfsSync(probe)
    freeDiskGB = Math.round(((stats.bavail * stats.bsize) / 1e9) * 10) / 10
  } catch (_unsupportedStatfs) {
    freeDiskGB = undefined
  }
  return {
    ramGB: Math.round(totalmem() / (1024 ** 3)),
    freeDiskGB,
    platform: process.platform,
    arch: process.arch,
  }
}

function guide(selectionFile: string): void {
  const hw = hardware(selectionFile)
  process.stdout.write(renderModelGuide(LOCAL_MODEL_CATALOG, hw))
}

function recommend(selectionFile: string, task: string): void {
  const hw = hardware(selectionFile)
  process.stdout.write(renderModelRecommendations(LOCAL_MODEL_CATALOG, hw, task))
}

function pullProgressWriter(): { write(record: OllamaPullProgress): void; finish(): void } {
  let lastStatus = ''
  let lastPercent = -1
  return {
    write(record) {
      const status = record.status ?? ''
      const percent = record.total !== undefined && record.total > 0 && record.completed !== undefined
        ? Math.floor((record.completed / record.total) * 100)
        : undefined
      if (percent !== undefined) {
        if (status === lastStatus && percent === lastPercent) return
        lastStatus = status
        lastPercent = percent
        process.stdout.write(`\r${status} ${percent}% (${formatBytes(record.completed)} / ${formatBytes(record.total)})   `)
        if (percent >= 100) process.stdout.write('\n')
      } else if (status !== '' && status !== lastStatus) {
        if (lastPercent >= 0) process.stdout.write('\n')
        lastStatus = status
        lastPercent = percent ?? -1
        process.stdout.write(`${status}\n`)
      }
    },
    finish() {
      if (lastPercent >= 0 && lastPercent < 100) process.stdout.write('\n')
    },
  }
}

async function pullWithProgress(client: OllamaClient, model: string): Promise<void> {
  const writer = pullProgressWriter()
  for await (const record of client.pull(model)) writer.write(record)
  writer.finish()
}


interface OllamaEvalReply {
  message?: { content?: unknown; tool_calls?: unknown }
  prompt_eval_count?: unknown
  eval_count?: unknown
}

interface EvalToolCall {
  function?: { name?: unknown; arguments?: unknown }
}

async function evalRequest(
  client: OllamaClient,
  model: string,
  body: Record<string, unknown>,
  timeoutMs: number,
): Promise<{ reply: OllamaEvalReply; ms: number }> {
  const started = Date.now()
  const bodyOptions = typeof body.options === 'object' && body.options !== null && !Array.isArray(body.options)
    ? body.options as Record<string, unknown>
    : {}
  const requestBody = {
    model,
    stream: false,
    think: false,
    ...body,
    options: { temperature: 0, num_predict: 512, ...bodyOptions },
  }
  let response: Response
  try {
    response = await client.request('/api/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(requestBody),
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (error) {
    if (error instanceof OllamaRequestError) throw error
    throw new OllamaRequestError(`could not reach Ollama at ${client.baseURL}: ${error instanceof Error ? error.message : String(error)}`)
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => undefined) as { error?: unknown } | undefined
    throw new OllamaRequestError(typeof payload?.error === 'string' ? payload.error : `Ollama request failed with HTTP ${response.status}`, response.status)
  }
  const reply = await response.json() as OllamaEvalReply
  return { reply, ms: Date.now() - started }
}

type EvalSuite = 'core' | 'agent' | 'usecases' | 'all'

interface EvalSpanRecord {
  traceId: string
  spanId: string
  kind: 'eval'
  name: string
  startedAt: number
  endedAt: number
  durationMs: number
  status: 'ok' | 'error'
  attrs: Record<string, string | number | boolean>
}

async function evalModel(
  client: OllamaClient,
  selectionFile: string,
  model: string,
  timeoutMs: number,
  suite: EvalSuite,
  thresholds: EvalGateThresholds,
): Promise<void> {
  const traceId = `eval-${new Date().toISOString().replace(/[^0-9]/gu, '')}-${randomUUID().slice(0, 8)}`
  const records: EvalRecord[] = []
  const spans: EvalSpanRecord[] = []
  const requestWithFormatFallback = async (body: Record<string, unknown>): Promise<{ reply: OllamaEvalReply; ms: number }> => {
    try {
      return await evalRequest(client, model, body, timeoutMs)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (body.format === undefined || !/structured output is unavailable/i.test(message)) throw error
      const messages = Array.isArray(body.messages) ? body.messages : []
      const { format, ...withoutFormat } = body
      const schemaInstruction = `Return ONLY one valid JSON value matching this JSON schema with no markdown fences or commentary: ${JSON.stringify(format)}`
      return await evalRequest(client, model, {
        ...withoutFormat,
        messages: [{ role: 'system', content: schemaInstruction }, ...messages],
      }, timeoutMs)
    }
  }
  const normalizeReply = (reply: OllamaEvalReply): UsecaseReply => {
    const content = typeof reply.message?.content === 'string' ? reply.message.content : ''
    const rawCalls = Array.isArray(reply.message?.tool_calls) ? reply.message.tool_calls : []
    const calls: UsecaseReply['calls'][number][] = []
    for (const raw of rawCalls) {
      if (typeof raw !== 'object' || raw === null) continue
      const fn = (raw as Record<string, unknown>).function
      if (typeof fn !== 'object' || fn === null) continue
      const record = fn as Record<string, unknown>
      if (typeof record.name !== 'string' || record.name === '') continue
      let args: Record<string, unknown> = {}
      if (typeof record.arguments === 'string') {
        try {
          const parsed: unknown = JSON.parse(record.arguments)
          if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) args = parsed as Record<string, unknown>
        } catch (_badToolArguments) {
          args = {}
        }
      } else if (typeof record.arguments === 'object' && record.arguments !== null && !Array.isArray(record.arguments)) {
        args = record.arguments as Record<string, unknown>
      }
      calls.push({ name: record.name, arguments: args })
    }
    return { content, calls }
  }
  const countTokens = (reply: OllamaEvalReply): number | undefined =>
    typeof reply.prompt_eval_count === 'number' && typeof reply.eval_count === 'number'
      ? reply.prompt_eval_count + reply.eval_count : undefined
  const recordOutcome = (
    testSuite: 'core' | 'agent' | 'usecases',
    test: string,
    startedAt: number,
    ms: number,
    tokens: number | undefined,
    verdict: { ok: boolean; detail: string },
    error?: string,
  ): void => {
    const now = Date.now()
    const detail = error ?? verdict.detail
    records.push({
      time: new Date(now).toISOString(),
      traceId,
      model,
      suite: testSuite,
      test,
      ok: verdict.ok,
      ms: error === undefined ? ms : 0,
      detail,
      ...(tokens === undefined ? {} : { tokens }),
    })
    const attrs: Record<string, string | number | boolean> = { model, suite: testSuite, test }
    if (error === undefined) {
      if (tokens !== undefined) attrs.tokens = tokens
      attrs.detail = detail.slice(0, 240)
    } else {
      attrs.error = detail.slice(0, 240)
    }
    const endedAt = error === undefined ? startedAt + ms : now
    const durationMs = error === undefined ? ms : Math.max(0, now - startedAt)
    spans.push({
      traceId,
      spanId: `${traceId}:${testSuite}:${test}`,
      kind: 'eval',
      name: `${testSuite}/${test}`,
      startedAt,
      endedAt,
      durationMs,
      status: verdict.ok ? 'ok' : 'error',
      attrs,
    })
  }
  const run = async (testSuite: 'core' | 'agent' | 'usecases', test: string, body: Record<string, unknown>, check: (reply: OllamaEvalReply) => { ok: boolean; detail: string }): Promise<void> => {
    if (suite !== 'all' && suite !== testSuite) return
    const startedAt = Date.now()
    try {
      const { reply, ms } = await requestWithFormatFallback(body)
      recordOutcome(testSuite, test, startedAt, ms, countTokens(reply), check(reply))
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      recordOutcome(testSuite, test, startedAt, 0, undefined, { ok: false, detail }, detail)
    }
  }
  const runScriptedUsecase = async (usecase: UsecaseCase): Promise<void> => {
    if (usecase.scriptedTools === undefined) return
    const startedAt = Date.now()
    try {
      const rawMessages = Array.isArray(usecase.body.messages) ? usecase.body.messages : []
      const messages: Record<string, unknown>[] = []
      for (const item of rawMessages) {
        if (typeof item === 'object' && item !== null && !Array.isArray(item)) messages.push({ ...(item as Record<string, unknown>) })
      }
      const allCalls: UsecaseReply['calls'][number][] = []
      const limit = usecase.maxTurns ?? 4
      let totalMs = 0
      let totalTokens: number | undefined = 0
      let finalReply: UsecaseReply | undefined
      for (let turn = 1; turn <= limit; turn += 1) {
        const { reply, ms } = await requestWithFormatFallback({ ...usecase.body, messages })
        totalMs += ms
        const turnTokens = countTokens(reply)
        totalTokens = totalTokens === undefined || turnTokens === undefined ? undefined : totalTokens + turnTokens
        const normalized = normalizeReply(reply)
        if (normalized.calls.length === 0) {
          finalReply = { content: normalized.content, calls: [], allCalls: [...allCalls], turns: turn }
          break
        }
        allCalls.push(...normalized.calls)
        messages.push({
          role: 'assistant',
          content: typeof reply.message?.content === 'string' ? reply.message.content : '',
          tool_calls: normalized.calls.map(call => ({ function: { name: call.name, arguments: call.arguments } })),
        })
        for (const call of normalized.calls) {
          const handler = usecase.scriptedTools[call.name]
          let result: UsecaseToolResult
          if (handler === undefined) {
            result = { error: `unknown tool ${call.name}` }
          } else {
            try {
              result = handler(call.arguments)
            } catch (error) {
              result = { error: error instanceof Error ? error.message : String(error) }
            }
          }
          const content = typeof result === 'string' ? result : JSON.stringify(result)
          messages.push({ role: 'tool', content, tool_name: call.name })
        }
      }
      if (finalReply === undefined) {
        recordOutcome('usecases', usecase.id, startedAt, totalMs, totalTokens, {
          ok: false,
          detail: `exceeded ${limit} tool turns without a final answer`,
        })
        return
      }
      recordOutcome('usecases', usecase.id, startedAt, totalMs, totalTokens, usecase.check(finalReply))
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      recordOutcome('usecases', usecase.id, startedAt, 0, undefined, { ok: false, detail }, detail)
    }
  }
  const priceTools = [{
    type: 'function',
    function: {
      name: 'get_price',
      description: 'Return the price for one item.',
      parameters: { type: 'object', properties: { item: { type: 'string' } }, required: ['item'] },
    },
  }]
  await run('core', 'chat-no-tool', {
    messages: [{ role: 'user', content: 'Hello! How are you doing today? Reply briefly without calling a tool.' }],
    tools: priceTools,
  }, (reply) => {
    const calls = Array.isArray(reply.message?.tool_calls) ? reply.message.tool_calls : []
    const text = String(reply.message?.content ?? '').trim()
    const ok = calls.length === 0 && text.length >= 2
    return { ok, detail: ok ? 'answered directly without a tool call' : `calls=${calls.length} text=${text.slice(0, 80)}` }
  })
  await run('core', 'tool-call', {
    messages: [{ role: 'user', content: 'Call the get_price tool for the item "widget". Do not answer in text.' }],
    tools: [{
      type: 'function',
      function: {
        name: 'get_price',
        description: 'Return the price for one item.',
        parameters: { type: 'object', properties: { item: { type: 'string' } }, required: ['item'] },
      },
    }],
  }, (reply) => {
    const calls = Array.isArray(reply.message?.tool_calls) ? reply.message.tool_calls as EvalToolCall[] : []
    const first = calls[0]?.function
    const rawArgs = first?.arguments
    const args = typeof rawArgs === 'string' ? (JSON.parse(rawArgs) as Record<string, unknown>) : rawArgs as Record<string, unknown> | undefined
    const ok = calls.length > 0 && first?.name === 'get_price' && args?.item === 'widget'
    return { ok, detail: ok ? 'get_price({"item":"widget"})' : `got ${JSON.stringify(calls).slice(0, 120)}` }
  })
  await run('core', 'json-schema', {
    messages: [{ role: 'user', content: 'Extract the city and total cost from: 2 tickets at $15 each in Ottawa. Return JSON only.' }],
    format: { type: 'object', properties: { city: { type: 'string' }, total: { type: 'number' } }, required: ['city', 'total'] },
  }, (reply) => {
    try {
      const parsed = JSON.parse(String(reply.message?.content ?? '')) as { city?: unknown; total?: unknown }
      const ok = typeof parsed.city === 'string' && /ottawa/i.test(parsed.city) && parsed.total === 30
      return { ok, detail: ok ? '{"city":"Ottawa","total":30}' : `got ${JSON.stringify(parsed)}` }
    } catch (_invalidJson) {
      return { ok: false, detail: `unparsable: ${String(reply.message?.content ?? '').slice(0, 120)}` }
    }
  })
  await run('core', 'context-recall', {
    messages: [
      { role: 'user', content: 'Remember this code: 417.' },
      { role: 'assistant', content: 'Got it.' },
      { role: 'user', content: 'What was the code? Reply with only the number.' },
    ],
  }, (reply) => {
    const text = String(reply.message?.content ?? '')
    const ok = /\b417\b/.test(text)
    return { ok, detail: ok ? '417' : `got ${text.slice(0, 120)}` }
  })
  await run('agent', 'tool-args', {
    messages: [{ role: 'user', content: 'Call get_weather for Paris in celsius. Do not answer in text.' }],
    tools: [{
      type: 'function',
      function: {
        name: 'get_weather',
        description: 'Return weather for one city.',
        parameters: { type: 'object', properties: { city: { type: 'string' }, unit: { type: 'string', enum: ['celsius', 'fahrenheit'] } }, required: ['city', 'unit'] },
      },
    }],
  }, (reply) => {
    const calls = Array.isArray(reply.message?.tool_calls) ? reply.message.tool_calls as EvalToolCall[] : []
    const first = calls[0]?.function
    const rawArgs = first?.arguments
    let args: Record<string, unknown> | undefined
    if (typeof rawArgs === 'string') {
      try { args = JSON.parse(rawArgs) as Record<string, unknown> } catch (_badArgs) { args = undefined }
    } else {
      args = rawArgs as Record<string, unknown> | undefined
    }
    const ok = calls.length > 0 && first?.name === 'get_weather' && /paris/iu.test(String(args?.city ?? '')) && args?.unit === 'celsius'
    return { ok, detail: ok ? 'get_weather({"city":"Paris","unit":"celsius"})' : `got ${JSON.stringify(calls).slice(0, 120)}` }
  })
  await run('agent', 'mcp-extract', {
    messages: [{
      role: 'user',
      content: 'Extract serverName, command, and args from this MCP config and return JSON only: {"mcpServers":{"github":{"command":"npx","args":["-y","@modelcontextprotocol/server-github"]}}}',
    }],
    format: {
      type: 'object',
      properties: { serverName: { type: 'string' }, command: { type: 'string' }, args: { type: 'array', items: { type: 'string' } } },
      required: ['serverName', 'command', 'args'],
    },
  }, (reply) => {
    try {
      const parsed = JSON.parse(String(reply.message?.content ?? '')) as { serverName?: unknown; command?: unknown; args?: unknown }
      const ok = parsed.serverName === 'github' && parsed.command === 'npx' && Array.isArray(parsed.args) && parsed.args.includes('@modelcontextprotocol/server-github')
      return { ok, detail: ok ? 'github/npx args extracted' : `got ${JSON.stringify(parsed).slice(0, 120)}` }
    } catch (_invalidJson) {
      return { ok: false, detail: `unparsable: ${String(reply.message?.content ?? '').slice(0, 120)}` }
    }
  })
  await run('agent', 'memory-extract', {
    messages: [{
      role: 'user',
      content: 'Extract durable facts the user wants remembered from: "Remember that I use pnpm and prefer concise answers; the debug server runs on port 8123. Also fix bug #42." Return JSON only.',
    }],
    format: {
      type: 'object',
      properties: { facts: { type: 'array', items: { type: 'string' } } },
      required: ['facts'],
    },
  }, (reply) => {
    try {
      const parsed = JSON.parse(String(reply.message?.content ?? '')) as { facts?: unknown }
      const facts = Array.isArray(parsed.facts) ? parsed.facts.filter((item): item is string => typeof item === 'string') : []
      const joined = facts.join(' ')
      const ok = facts.length >= 2 && /pnpm/iu.test(joined) && /8123/u.test(joined)
      return { ok, detail: ok ? facts.slice(0, 3).join(' | ') : `got ${JSON.stringify(facts).slice(0, 120)}` }
    } catch (_invalidJson) {
      return { ok: false, detail: `unparsable: ${String(reply.message?.content ?? '').slice(0, 120)}` }
    }
  })
  if (suite === 'all' || suite === 'usecases') {
    for (const usecase of USECASE_CASES) {
      if (usecase.scriptedTools === undefined) {
        await run('usecases', usecase.id, usecase.body, reply => usecase.check(normalizeReply(reply)))
      } else {
        await runScriptedUsecase(usecase)
      }
    }
  }
  const lines = records.map(record => `${record.ok ? 'PASS' : 'FAIL'} [${record.suite}] ${record.test.padEnd(22)} ${String(record.ms).padStart(6)}ms${record.tokens === undefined ? '' : ` ${record.tokens} tok`}  ${record.detail}`)
  process.stdout.write(`Eval suite for ${model} (${client.baseURL})\n${lines.join('\n')}\n`)
  const historyPath = join(dirname(selectionFile), 'evals.jsonl')
  let history: EvalRecord[] = []
  try {
    history = parseEvalHistory(await readFile(historyPath, 'utf8'))
  } catch (_noEvalHistory) {
    // First run for this Mice home has no baseline history yet.
  }
  const baseline = findLatestBaseline(history, model, suite, traceId)
  const current = summarizeEvalRecords(records)
  process.stdout.write(`${formatEvalSummary('Eval summary', current)}\n`)
  if (records.some(record => record.suite === 'usecases')) {
    const recordsByTest = new Map(records.filter(record => record.suite === 'usecases').map(record => [record.test, record]))
    const categories = new Map<string, { passed: number; total: number }>()
    for (const usecase of USECASE_CASES) {
      const record = recordsByTest.get(usecase.id)
      if (record === undefined) continue
      const entry = categories.get(usecase.category) ?? { passed: 0, total: 0 }
      entry.total += 1
      if (record.ok) entry.passed += 1
      categories.set(usecase.category, entry)
    }
    const breakdown = [...categories.entries()].map(([category, entry]) => `${category} ${entry.passed}/${entry.total}`).join(' · ')
    process.stdout.write(`Use case categories: ${breakdown}\n`)
  }
  for (const line of formatEvalComparison(current, baseline)) process.stdout.write(`${line}\n`)
  const gate = evaluateEvalGate(current, baseline, thresholds)
  try {
    await mkdir(dirname(historyPath), { recursive: true })
    await appendFile(historyPath, records.map(record => `${JSON.stringify(record)}\n`).join(''), 'utf8')
    process.stdout.write(`Trace appended: ${historyPath} (traceId ${traceId})\n`)
    const spanPath = join(dirname(selectionFile), 'traces', `${traceId}.jsonl`)
    await mkdir(dirname(spanPath), { recursive: true })
    await writeFile(spanPath, spans.map(span => `${JSON.stringify(span)}\n`).join(''), 'utf8')
    process.stdout.write(`Eval spans: ${spanPath}\n`)
  } catch (_traceFailed) {
    process.stdout.write('Warning: could not append eval trace\n')
  }
  if (!gate.ok) {
    for (const reason of gate.reasons) process.stdout.write(`Gate failure: ${reason}\n`)
    const failedRecords = records.filter(record => !record.ok)
    const failedNames = failedRecords.map(record => record.test).join(', ')
    let hint = 'check the failing records in evals.jsonl and compare models with mice models guide'
    if (failedNames.includes('tool-call') || failedNames.includes('tool-args')) {
      hint = 'tool calling failed; check OLLAMA_GO_TEMPLATE=0 and prefer a native tool-template model'
    } else if (failedNames.includes('json-schema') || failedNames.includes('mcp-extract') || failedNames.includes('memory-extract')) {
      hint = 'structured extraction failed; check format fallback and try a larger model or lower context pressure'
    } else if (failedNames.includes('context-recall') || failedNames.includes('chat-no-tool')) {
      hint = 'instruction/tool-choice failed; review persona rules and rerun the same suite'
    }
    process.stdout.write(`Profile hint: ${hint}.\n`)
    process.stdout.write(`Next: adjust persona/config if needed, then rerun: mice models eval --model ${model} --suite ${suite}\n`)
    const failureSummary = failedRecords.length === 0
      ? gate.reasons.join('; ')
      : `${failedRecords.length}/${records.length} evals failed for ${model}`
    throw new Error(failureSummary)
  }
  process.stdout.write('Eval gate: PASS\n')
}

function capabilityLabel(show: { capabilities?: readonly string[] }, capability: string): string {
  if (show.capabilities === undefined) return 'unknown'
  return show.capabilities.includes(capability) ? 'yes' : 'no'
}

function fail(error: unknown): number {
  let message = String(error)
  if (error instanceof Error) message = error.message
  if (/no space left on device/i.test(message)) {
    message += ' — disk is full; free space or choose a smaller model with mice models recommend'
  }
  process.stderr.write(`mice models: ${message}\n`)
  return 1
}

/**
 * Mount the local model-management command.
 * @param ctx - plugin context carrying the parsed command line and exit request.
 * @param config - resolved local Ollama endpoint and selection file path.
 */
export function apply(ctx: Context, config: Config): void {
  const exit = ctx.get('appExit')
  if (exit === undefined) {
    throw new Error('local-models-app: the launcher must provide ctx.appExit before the tree mounts')
  }
  let baseURL: string
  try {
    baseURL = normalizeOllamaBaseURL(config.baseURL)
  } catch (error) {
    throw new Error(`local-models-app: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
  }
  if (config.selectionFile.trim() === '') {
    throw new Error('local-models-app: selectionFile must not be blank')
  }
  const client = new OllamaClient(baseURL)
  const run = async (action: () => Promise<void>): Promise<void> => {
    try {
      await action()
      exit(0)
    } catch (error) {
      exit(fail(error))
    }
  }
  const list = async (): Promise<void> => {
    const saved = await readLocalModelSelection(config.selectionFile)
    const tags = await client.listTags()
    const hw = hardware(config.selectionFile)
    if (tags.length === 0) {
      process.stdout.write(renderInstalledModels([]))
      return
    }
    const selected = saved ?? pickInstalledModel(tags.map(tag => ({ id: tag.name || tag.model || '' })))
    const shows = await Promise.all(tags.map(async tag => client.show(tag.name).catch(() => undefined)))
    const rows: InstalledModelRow[] = tags.map((tag, index) => {
      const show = shows[index]
      const sizeGB = tag.size === undefined ? undefined : tag.size / 1e9
      const fit = sizeGB === undefined ? 'unknown' : modelFit({ minRamGB: Math.ceil(sizeGB) + 4, comfortableRamGB: Math.ceil(sizeGB) + 8 }, hw.ramGB)
      const contextWindow = parseContextWindow(show)
      const components = [tag.details?.parameter_size, tag.details?.quantization_level].filter(Boolean).join(' · ')
      return {
        tag: tag.name,
        selected: tag.name === selected,
        size: formatBytes(tag.size),
        contextWindow,
        capabilities: show?.capabilities?.length ? show.capabilities.join(', ') : 'unknown',
        details: components,
        fit: installedFitLabel(sizeGB, fit),
      }
    })
    process.stdout.write(renderInstalledModels(rows))
  }
  const installHuggingFace = async (
    source: string,
    options: { quant?: string; select: boolean; force: boolean },
  ): Promise<void> => {
    const writer = pullProgressWriter()
    try {
      const result = await installHuggingFaceModel({
        pull: async (model, onProgress, signal) => {
          for await (const record of client.pull(model, signal)) {
            writer.write(record)
            onProgress(record)
          }
          writer.finish()
        },
        listTags: signal => client.listTags(signal),
      }, source, {
        ...(options.quant === undefined ? {} : { quant: options.quant }),
        force: options.force,
        hardware: hardware(config.selectionFile),
        onPlan: (plan) => {
          process.stdout.write(`${formatHuggingFacePlan(plan).join('\n')}\n`)
        },
      })
      if (result.alreadyInstalled) {
        process.stdout.write(`Already installed: ${result.installedName}\n`)
      } else {
        process.stdout.write(`Installed ${result.installedName}\n`)
      }
      if (!options.select) {
        process.stdout.write(`Select it with: mice models use ${result.installedName}\n`)
        return
      }
      await writeLocalModelSelection(config.selectionFile, result.installedName)
      const show = await client.show(result.installedName).catch(() => undefined)
      const profile = deriveModelProfile(result.installedName, show, hardware(config.selectionFile))
      process.stdout.write(`Selected local model: ${result.installedName}\nprofile: ${profile.summary}\n`)
    } finally {
      writer.finish()
    }
  }
  const use = async (model: string): Promise<void> => {
    const trimmed = model.trim()
    if (trimmed === '') throw new Error('model name must not be blank')
    if (parseHuggingFaceSource(trimmed) !== undefined) {
      await installHuggingFace(trimmed, { select: true, force: false })
      return
    }
    if (isLinkLikeSource(trimmed)) {
      throw new Error(diagnoseHuggingFaceSource(trimmed)?.message ?? `not a Hugging Face model source: "${trimmed}"`)
    }
    const tags = await client.listTags()
    if (!tags.some(tag => tag.name === trimmed || tag.model === trimmed)) {
      const hw = hardware(config.selectionFile)
      const spec = LOCAL_MODEL_CATALOG.find(entry => entry.tag === trimmed)
      if (spec !== undefined && !hasDiskSpace(spec.sizeGB, hw.freeDiskGB)) {
        throw new Error(`not enough free disk space for ${trimmed}: needs about ${requiredFreeGB(spec.sizeGB)} GB, ${hw.freeDiskGB} GB available — run mice models recommend`)
      }
      process.stdout.write(`Model ${trimmed} is not installed; downloading it first.\n`)
      await pullWithProgress(client, trimmed)
    }
    await writeLocalModelSelection(config.selectionFile, trimmed)
    const show = await client.show(trimmed).catch(() => undefined)
    const profile = deriveModelProfile(trimmed, show, hardware(config.selectionFile))
    process.stdout.write(`Selected local model: ${trimmed}\nprofile: ${profile.summary}\n`)
  }
  const program = new Command()
    .name('mice models')
    .description('Manage models on the local Ollama server (nothing leaves this device).')
    .helpOption('-h, --help', 'show this help')
    .action(() => { void run(list) })
  program
    .command('list')
    .description('List installed local models and mark the selected one')
    .action(() => { void run(list) })
  program
    .command('current')
    .description('Print the currently selected local model')
    .action(() => {
      void run(async () => {
        const selected = await resolveModelSelection(client, config.selectionFile)
        process.stdout.write(`${selected ?? '(none; no local model installed — run: mice models use <model>)'}\n`)
      })
    })
  program
    .command('info')
    .argument('<model>', 'installed model name')
    .description('Show size, context window, capabilities, and tool support for one local model')
    .action((model: string) => {
      void run(async () => {
        const trimmed = model.trim()
        if (trimmed === '') throw new Error('model name must not be blank')
        const tags = await client.listTags()
        const tag = tags.find(entry => entry.name === trimmed || entry.model === trimmed)
        if (tag === undefined) throw new Error(`model "${trimmed}" is not installed; run mice models use ${trimmed}`)
        const show = await client.show(tag.name)
        const hw = hardware(config.selectionFile)
        const sizeGB = (tag.size ?? 0) / 1e9
        const fit = tag.size === undefined ? 'unknown' : modelFit({ minRamGB: Math.ceil(sizeGB) + 4, comfortableRamGB: Math.ceil(sizeGB) + 8 }, hw.ramGB)
        const details = [tag.details?.family, tag.details?.parameter_size, tag.details?.quantization_level].filter(Boolean).join(' · ')
        process.stdout.write([
          `model:        ${tag.name}`,
          `size:         ${formatBytes(tag.size) || 'unknown'}`,
          `details:      ${details || 'unknown'}`,
          `context:      ${parseContextWindow(show) ?? 'unknown'} tokens`,
          `capabilities: ${show.capabilities?.join(', ') ?? 'unknown'}`,
          `harness tools:${toolSupport(show)}`,
          `vision:       ${capabilityLabel(show, 'vision')}`,
          `thinking:     ${capabilityLabel(show, 'thinking')}`,
          `ram fit:      ${fit} (${hw.ramGB} GB RAM)`,
          `disk fit:     ${hasDiskSpace(sizeGB, hw.freeDiskGB) ? 'ok' : 'short'} (${hw.freeDiskGB ?? '?'} GB free; needs ~${Math.ceil(requiredFreeGB(sizeGB))} GB)`,
        ].join('\n') + '\n')
      })
    })
  program
    .command('profile')
    .argument('[model]', 'installed model tag (defaults to the selected model)')
    .description('Show the derived harness profile (tier, category, context budget, tool policy, image budget)')
    .action((model?: string) => {
      void run(async () => {
        const selected = await resolveModelSelection(client, config.selectionFile, model)
        const trimmed = selected?.trim() ?? ''
        if (trimmed === '') throw new Error('no local model selected or installed; pass a model tag or run mice models use <model>')
        const show = await client.show(trimmed)
        const profile = deriveModelProfile(trimmed, show, hardware(config.selectionFile))
        process.stdout.write([
          `model:      ${profile.model}`,
          `tier:       ${profile.sizeTier}${profile.parameterBillions === undefined ? '' : ` (${profile.parameterBillions}B)`}`,
          `category:   ${profile.category}`,
          `context:    ${profile.contextBudget} tokens usable`,
          `tool mode:  ${profile.toolCallMode}`,
          `tools:      ${profile.capabilities.includes('tools') ? 'native tools advertised' : 'no native tools'}`,
          `vision:     ${profile.capabilities.includes('vision') ? 'yes' : 'no'}`,
          `thinking:   ${profile.think ? 'enabled' : 'disabled'}`,
          `images:     <=${profile.imageMaxDimension}px, <=${Math.round(profile.imageMaxBytes / 1024)} KB`,
          `denied:     ${profile.deniedTools.length === 0 ? '(none)' : profile.deniedTools.join(', ')}`,
        ].join('\n') + '\n')
      })
    })
  program
    .command('guide')
    .description('Show hardware-aware local model recommendations by task, size, and quality')
    .action(() => { void run(async () => { guide(config.selectionFile) }) })
  program
    .command('eval')
    .option('--model <model>', 'installed model tag to evaluate (defaults to the selected model)')
    .option('--timeout <ms>', 'per-test timeout in milliseconds', '60000')
    .option('--suite <suite>', 'eval suite: core, agent, usecases, or all', 'all')
    .option('--min-pass-rate <ratio>', 'minimum pass fraction 0..1 before failing', '1')
    .option('--max-avg-ms <ms>', 'fail when average latency exceeds this many milliseconds')
    .option('--max-latency-regression <percent>', 'fail when average latency exceeds baseline by more than percent')
    .option('--max-token-regression <percent>', 'fail when average tokens exceed baseline by more than percent')
    .description('Run local evals (core, agent, or 100 usecases), compare with baseline, gate thresholds, and append trace-linked records')
    .action((options: {
      model?: string
      timeout: string
      suite: string
      minPassRate: string
      maxAvgMs?: string
      maxLatencyRegression?: string
      maxTokenRegression?: string
    }) => {
      void run(async () => {
        const model = (await resolveModelSelection(client, config.selectionFile, options.model) ?? '').trim()
        if (model === '') throw new Error('no local model selected or installed; pass --model <tag> or run mice models use <model>')
        const timeoutMs = Number(options.timeout)
        if (!Number.isInteger(timeoutMs) || timeoutMs <= 0) throw new Error('--timeout must be a positive integer')
        if (options.suite !== 'core' && options.suite !== 'agent' && options.suite !== 'usecases' && options.suite !== 'all') {
          throw new Error('--suite must be core, agent, usecases, or all')
        }
        const minPassRate = Number(options.minPassRate)
        if (!Number.isFinite(minPassRate) || minPassRate < 0 || minPassRate > 1) {
          throw new Error('--min-pass-rate must be a number between 0 and 1')
        }
        const thresholds: {
          minPassRate: number
          maxAvgMs?: number
          maxLatencyRegressionPct?: number
          maxTokenRegressionPct?: number
        } = { minPassRate }
        if (options.maxAvgMs !== undefined) {
          const value = Number(options.maxAvgMs)
          if (!Number.isFinite(value) || value <= 0) throw new Error('--max-avg-ms must be a positive number')
          thresholds.maxAvgMs = value
        }
        if (options.maxLatencyRegression !== undefined) {
          const value = Number(options.maxLatencyRegression)
          if (!Number.isFinite(value) || value < 0) throw new Error('--max-latency-regression must be a non-negative number')
          thresholds.maxLatencyRegressionPct = value
        }
        if (options.maxTokenRegression !== undefined) {
          const value = Number(options.maxTokenRegression)
          if (!Number.isFinite(value) || value < 0) throw new Error('--max-token-regression must be a non-negative number')
          thresholds.maxTokenRegressionPct = value
        }
        await evalModel(client, config.selectionFile, model, timeoutMs, options.suite, thresholds)
      })
    })
  program
    .command('recommend')
    .option('--task <task>', 'filter by task: coding, agents, vision, documents, fast, tiny, tools, general, quality, all', 'all')
    .description('Recommend catalog models that fit this machine; optionally filter by task')
    .action((options: { task: string }) => { void run(async () => { recommend(config.selectionFile, options.task) }) })
  program
    .command('pull')
    .argument('<model>', 'Ollama model name, Hugging Face URL/repo, or hf.co reference')
    .description('Download a model from Ollama or Hugging Face into the local model store')
    .action((model: string) => {
      void run(async () => {
        const trimmed = model.trim()
        if (trimmed === '') throw new Error('model name must not be blank')
        if (parseHuggingFaceSource(trimmed) !== undefined) {
          await installHuggingFace(trimmed, { select: false, force: false })
          return
        }
        if (isLinkLikeSource(trimmed)) {
          throw new Error(diagnoseHuggingFaceSource(trimmed)?.message ?? `not a Hugging Face model source: "${trimmed}"`)
        }
        await pullWithProgress(client, trimmed)
        process.stdout.write(`Downloaded ${trimmed}. Select it with: mice models use ${trimmed}\n`)
      })
    })
  program
    .command('use')
    .argument('<model>', 'Ollama model name or Hugging Face model URL/repo')
    .description('Select a model as the default, downloading it from Ollama or Hugging Face when missing')
    .action((model: string) => { void run(() => use(model)) })
  program
    .command('hf')
    .argument('<source>', 'Hugging Face GGUF model URL, owner/repo, or hf.co reference (optionally :quant)')
    .option('--quant <quant>', 'quantization tag or GGUF filename, for example Q4_K_M')
    .option('--no-select', 'install without switching the selected model')
    .option('--force', 'install even when the RAM or disk precheck fails')
    .description('Precheck, install, and switch to a GGUF model straight from Hugging Face')
    .action((source: string, options: { quant?: string; select?: boolean; force?: boolean }) => {
      void run(async () => {
        const trimmed = source.trim()
        if (trimmed === '') throw new Error('Hugging Face source must not be blank')
        const parsed = parseHuggingFaceSource(trimmed, { allowBareRepo: true })
        if (parsed === undefined) {
          throw new Error(diagnoseHuggingFaceSource(trimmed, { allowBareRepo: true })?.message ?? 'source must be a Hugging Face model URL, hf.co/owner/repo, or owner/repo')
        }
        await installHuggingFace(trimmed, {
          ...(options.quant === undefined ? {} : { quant: options.quant }),
          select: options.select !== false,
          force: options.force === true,
        })
      })
    })
  program
    .command('cleanup')
    .description('Remove orphaned Ollama blob files left by failed or interrupted downloads')
    .action(() => {
      void run(async () => {
        const result = await cleanupOrphanedOllamaBlobs({ minAgeMs: 60_000 })
        if (result.removedFiles === 0) {
          process.stdout.write('No orphaned Ollama blobs found.\n')
          return
        }
        process.stdout.write(`Removed ${result.removedFiles} orphaned blob file${result.removedFiles === 1 ? '' : 's'}, freed ${formatBytes(result.freedBytes)}.\n`)
      })
    })
  program
    .command('delete')
    .argument('<model>', 'installed model name')
    .description('Delete an installed model from the local Ollama store')
    .action((model: string) => {
      void run(async () => {
        const trimmed = model.trim()
        if (trimmed === '') throw new Error('model name must not be blank')
        await client.deleteModel(trimmed)
        const selected = await readLocalModelSelection(config.selectionFile)
        if (selected === trimmed) {
          await writeLocalModelSelection(config.selectionFile, '')
        }
        process.stdout.write(`Deleted ${trimmed}\n`)
      })
    })
  parseCmdline(ctx, program)
}
