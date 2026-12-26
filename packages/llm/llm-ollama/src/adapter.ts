/**
 * Native Ollama adapter for the Harness LLM service: dynamic installed-model
 * discovery through `/api/tags` and streaming chat/tool/image requests through
 * `/api/chat`.
 * @module @mice-ai/mice-llm-ollama/adapter
 */

import { randomUUID } from 'node:crypto'
import { brandString } from '@mice-ai/mice-brand'
import type { AttachmentStore, ImageAttachmentRef } from '@mice-ai/mice-attachment'
import {
  attributionHeaders,
  CONTEXT_WINDOW_EXCEEDED_CODE,
  EMPTY_RESPONSE_CODE,
  isContextWindowExceededError,
  LlmAdapter,
  LlmError,
  offloadedImageText,
  ReasoningEffortId,
  requestImageHandleText,
} from '@mice-ai/mice-llm'
import type {
  BuiltinLlmFailureCode,
  FinishReason,
  GenerateOptions,
  LlmModelInfo,
  LlmProviderInfo,
  LlmResolvedModelInfo,
  PreparedAdapterCall,
  ResolvedRetryPolicy,
  RequestMessage,
  StreamChunk,
  TokenUsage,
  ToolCallId,
} from '@mice-ai/mice-llm'
import { OllamaClient, OllamaRequestError } from './client.ts'
import type { OllamaShow } from './client.ts'
import { deriveModelProfile } from './model-profile.ts'
import type { ModelProfile } from './model-profile.ts'

/** Adapter configuration after plugin defaults are resolved. */
export interface OllamaAdapterOptions {
  /** Provider route key, such as `local`. */
  provider: string
  /** Local Ollama root (without `/api`), for example `http://127.0.0.1:11434`. */
  baseURL: string
  /** Fallback context window when `/api/show` does not report one. */
  contextWindow: number
  /** Per-request output cap and model default capability. */
  maxTokens: number
  /** Whether to request model thinking output from Ollama models that support it. */
  think?: boolean
  /** Maximum tool calls executed from one assistant response. Defaults to 1 for small local models. */
  maxToolCallsPerStep?: number
  /** Durable attachment provider for image request projection. */
  attachments?: AttachmentStore
  /** Total physical memory in gibibytes used for profile budgeting. */
  ramGB?: number
  /** Ollama keep_alive value sent with chat requests; defaults to `15m`. */
  keepAlive?: string
  /** Automatically start a loopback Ollama server when unreachable; defaults true. */
  autoStart?: boolean
  /** Automatically install Ollama when its executable is missing; defaults `MICE_OLLAMA_AUTOINSTALL` or true. */
  autoInstall?: boolean
  /** Provider-owned model-request retry policy; omission uses the normal default policy. */
  retryPolicy?: ResolvedRetryPolicy
}

interface OllamaToolCall {
  function: {
    name: string
    arguments: Record<string, unknown>
  }
}

interface OllamaMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string
  images?: string[]
  tool_calls?: OllamaToolCall[]
  tool_name?: string
  thinking?: string
}

interface OllamaChatChunk {
  message?: {
    content?: unknown
    thinking?: unknown
    tool_calls?: unknown
  }
  done?: unknown
  done_reason?: unknown
  prompt_eval_count?: unknown
  eval_count?: unknown
  error?: unknown
}

/** Whether Ollama's server rejected model-generated tool-call JSON. */
function isInvalidToolArgumentsMessage(message: string): boolean {
  return /invalid tool call arguments|tool call arguments.*(?:invalid|unexpected end of json)/iu.test(message)
}

/** Classify an Ollama failure into a provider-neutral failure code. */
function classifyError(message: string, status?: number): BuiltinLlmFailureCode {
  if (isInvalidToolArgumentsMessage(message)) return 'INVALID_TOOL_ARGUMENTS'
  if (isContextWindowExceededError(message)) return CONTEXT_WINDOW_EXCEEDED_CODE
  if (status === 401 || status === 403) return 'AUTH'
  if (status === 404 || /model.*(?:not found|does not exist)|pull model/i.test(message)) return 'UNKNOWN_MODEL'
  if (status === 429 || /rate.?limit/i.test(message)) return 'RATE_LIMIT'
  if (status === 400) return 'INVALID_REQUEST'
  if (status !== undefined && status >= 500) return 'SERVER'
  if (/timed? ?out/i.test(message)) return 'TIMEOUT'
  if (/ECONN|fetch failed|socket|connection/i.test(message)) return 'TRANSPORT'
  return 'SERVER'
}

function toLlmError(error: unknown, model: string): LlmError {
  if (error instanceof LlmError) return error
  if (error instanceof OllamaRequestError) {
    return new LlmError(`Ollama (${model}): ${error.message}`, classifyError(error.message, error.status), { cause: error })
  }
  const message = error instanceof Error ? error.message : String(error)
  return new LlmError(`Ollama (${model}): ${message}`, classifyError(message), { cause: error })
}

function errorCodeForStatus(status: number, message = ''): BuiltinLlmFailureCode | `HTTP_${number}` {
  if (isInvalidToolArgumentsMessage(message)) return 'INVALID_TOOL_ARGUMENTS'
  if (status === 401 || status === 403) return 'AUTH'
  if (status === 404) return 'UNKNOWN_MODEL'
  if (status === 429) return 'RATE_LIMIT'
  if (status === 400) return 'INVALID_REQUEST'
  if (status >= 500) return 'SERVER'
  return `HTTP_${status}`
}

/** Extract the context length from Ollama's architecture-prefixed model metadata. */

function inputModalitiesFor(show: OllamaShow | undefined): ('text' | 'image')[] {
  if (show?.capabilities === undefined) return ['text', 'image']
  const modalities: ('text' | 'image')[] = ['text']
  if (show.capabilities.includes('vision')) modalities.push('image')
  return modalities
}

function normalizeToolArguments(raw: unknown): Record<string, unknown> {
  if (typeof raw === 'string') {
    try {
      const parsed: unknown = JSON.parse(raw)
      return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
        ? parsed as Record<string, unknown>
        : {}
    } catch (_invalidArguments) {
      return {}
    }
  }
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? raw as Record<string, unknown> : {}
}

function textOf(content: readonly { type: string; text?: string }[]): string {
  return content.filter(block => block.type === 'text' && typeof block.text === 'string').map(block => block.text as string).join('')
}

interface PromptedToolSchema {
  readonly name: string
  readonly description: string
  readonly parameters: Record<string, unknown>
}

function promptedToolInstruction(tools: readonly PromptedToolSchema[], grammar: boolean): string {
  const lines = tools.map(tool => `- ${tool.name}: ${tool.description} Arguments schema: ${JSON.stringify(tool.parameters)}`)
  if (grammar) {
    return `You must reply with one JSON object matching the response format. To call a tool use {"tool":"<name>","arguments":{...}}; to answer without a tool use {"answer":"<text>"}. Available tools:\n${lines.join('\n')}`
  }
  return `You have no native tool-calling channel. To call a tool, reply with only one JSON object {"tool":"<name>","arguments":{...}} and no surrounding prose; otherwise reply normally in text. Available tools:\n${lines.join('\n')}`
}

function promptedToolFormat(tools: readonly PromptedToolSchema[]): Record<string, unknown> {
  return {
    type: 'object',
    additionalProperties: false,
    properties: {
      tool: { type: 'string', enum: tools.map(tool => tool.name) },
      arguments: { type: 'object', additionalProperties: true },
      answer: { type: 'string' },
    },
  }
}

type ParsedPromptedReply = { kind: 'tool'; name: string; arguments: string } | { kind: 'text'; text: string }

function parsePromptedReply(text: string, tools: readonly PromptedToolSchema[], forcedJson: boolean): ParsedPromptedReply {
  const trimmed = text.trim()
  const startsJson = trimmed.startsWith('{') && trimmed.endsWith('}')
  if (startsJson || forcedJson) {
    let parsed: unknown
    try {
      parsed = JSON.parse(trimmed)
    } catch (_notPromptedJson) {
      // Fall through to plain text when a prompted tool response is not valid JSON.
      parsed = undefined
    }
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      const record = parsed as Record<string, unknown>
      if (typeof record.answer === 'string') return { kind: 'text', text: record.answer }
      if (typeof record.tool === 'string' && tools.some(tool => tool.name === record.tool)) {
        const args = typeof record.arguments === 'object' && record.arguments !== null ? record.arguments : {}
        return { kind: 'tool', name: record.tool, arguments: JSON.stringify(args) }
      }
    }
  }
  return { kind: 'text', text }
}

/** Build Ollama chat messages from Harness request history. */
async function buildMessages(
  options: GenerateOptions,
  attachments: AttachmentStore | undefined,
  profile: ModelProfile,
): Promise<{ messages: OllamaMessage[]; containsImage: boolean }> {
  const messages: OllamaMessage[] = []
  const leadingSystem: string[] = []
  const toolNames = new Map<string, string>()
  let containsImage = false
  let seenConversation = false
  if (options.system !== undefined) {
    const system = options.system.trim()
    if (system.length > 0) leadingSystem.push(system)
  }
  for (const message of options.messages as readonly RequestMessage[]) {
    if (message.role === 'system' || message.role === 'developer') {
      const content = textOf(message.content as readonly { type: string; text?: string }[]).trim()
      if (content.length === 0) continue
      if (!seenConversation) {
        leadingSystem.push(content)
      } else {
        // Most Ollama templates accept only one leading system message. Keep
        // later prompt updates as user-role system reminders, matching pi-ai's
        // fallback for templates without native mid-history system support.
        const reminder = content.replaceAll('</system-reminder>', '<\\/system-reminder>')
        messages.push({ role: 'user', content: `<system-reminder>\n${reminder}\n</system-reminder>` })
      }
      continue
    }
    seenConversation = true
    if (message.role === 'assistant') {
      const text = textOf(message.content as readonly { type: string; text?: string }[])
      const toolCalls: OllamaToolCall[] = []
      const thinking = message.content.filter(block => block.type === 'reasoning').map(block => (block as { text?: string }).text ?? '').join('')
      for (const block of message.content) {
        if (block.type !== 'tool-call') continue
        toolNames.set(block.id, block.name)
        toolCalls.push({
          function: {
            name: block.name,
            arguments: normalizeToolArguments(block.arguments),
          },
        })
      }
      messages.push({
        role: 'assistant',
        content: text,
        ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
        ...(thinking.length > 0 ? { thinking } : {}),
      })
      continue
    }
    let text = ''
    const images: string[] = []
    const appendText = (addition: string): void => {
      if (addition.length === 0) return
      text = text === '' ? addition : `${text}\n${addition}`
    }
    for (const block of message.content) {
      if (block.type === 'text' && typeof block.text === 'string') {
        appendText(block.text)
        continue
      }
      if (block.type !== 'image') continue
      containsImage = true
      if (block.offloaded === true) {
        appendText(offloadedImageText(block.attachment))
        continue
      }
      if (attachments === undefined) {
        throw new LlmError('Ollama image input requires the durable attachment service', 'UNSUPPORTED_CONTENT')
      }
      const width = Math.min(block.attachment.width, profile.imageMaxDimension)
      const height = Math.min(block.attachment.height, profile.imageMaxDimension)
      const maxBytes = Math.min(block.attachment.bytes, profile.imageMaxBytes)
      const version = await attachments.readImageRequest(block.attachment as ImageAttachmentRef, {
        width,
        height,
        maxImageBytes: maxBytes,
        imageTargetBytes: maxBytes,
      }, options.signal)
      images.push(Buffer.from(version.data).toString('base64'))
      appendText(requestImageHandleText(block.attachment as ImageAttachmentRef, version))
    }
    if (message.role === 'tool') {
      const toolName = toolNames.get(message.toolCallId)
      messages.push({
        role: 'tool',
        content: text.length > 0 ? text : '(no output)',
        ...(toolName === undefined ? {} : { tool_name: toolName }),
        ...(images.length > 0 ? { images } : {}),
      })
    } else {
      messages.push({
        role: 'user',
        content: text,
        ...(images.length > 0 ? { images } : {}),
      })
    }
  }
  if (leadingSystem.length > 0) messages.unshift({ role: 'system', content: leadingSystem.join('\n\n') })
  return { messages, containsImage }
}

/** FIFO admission for local chat calls so parallel agents never overlap on Ollama. */
class ChatQueue {
  private tail: Promise<void> = Promise.resolve()

  /**
   * Wait for the previous chat call to finish, respecting cancellation while queued.
   * @param signal - optional cancellation before the request is sent.
   * @returns a release callback that admits the next queued chat call.
   */
  async acquire(signal?: AbortSignal): Promise<() => void> {
    if (signal?.aborted === true) throw new LlmError('Ollama request aborted', 'ABORTED')
    let release!: () => void
    const turn = new Promise<void>((resolve) => { release = resolve })
    const previous = this.tail
    this.tail = previous.then(() => turn)
    await new Promise<void>((resolve, reject) => {
      let settled = false
      const finish = (error?: LlmError): void => {
        if (settled) return
        settled = true
        signal?.removeEventListener('abort', onAbort)
        if (error === undefined) resolve()
        else {
          release()
          reject(error)
        }
      }
      const onAbort = (): void => { finish(new LlmError('Ollama request aborted', 'ABORTED')) }
      signal?.addEventListener('abort', onAbort, { once: true })
      void previous.then(() => { finish() })
    })
    return release
  }
}

/** Native Ollama LLM adapter. */
export class OllamaAdapter extends LlmAdapter {
  private readonly client: OllamaClient
  private readonly showCache = new Map<string, OllamaShow>()
  private readonly chatQueue = new ChatQueue()

  constructor(
    private readonly options: OllamaAdapterOptions,
    fetchImpl: typeof fetch = fetch,
  ) {
    super()
    this.client = new OllamaClient(options.baseURL, fetchImpl, {
      ...(options.autoStart === undefined ? {} : { autoStart: options.autoStart }),
      ...(options.autoInstall === undefined ? {} : { autoInstall: options.autoInstall }),
    })
  }

  /**
   * Load model metadata through the local cache shared by resolve and stream.
   * @param model - Ollama model tag.
   * @param signal - optional cancellation for the initial lookup.
   * @returns metadata from `/api/show`.
   */
  async showMetadata(model: string, signal?: AbortSignal): Promise<OllamaShow> {
    const cached = this.showCache.get(model)
    if (cached !== undefined) return cached
    const show = await this.client.show(model, signal)
    this.showCache.set(model, show)
    return show
  }

  override providerInfo(provider: string): LlmProviderInfo {
    return { id: provider, name: 'Ollama (local)' }
  }

  override providerRetryPolicy(_provider: string): ResolvedRetryPolicy | undefined {
    return this.options.retryPolicy
  }

  override async listModels(provider: string): Promise<readonly LlmModelInfo[]> {
    try {
      const tags = await this.client.listTags()
      return tags.map(tag => ({
        provider,
        id: tag.name,
        name: tag.name,
        ...(tag.details?.parameter_size === undefined ? {} : {
          description: [tag.details.parameter_size, tag.details.quantization_level].filter(Boolean).join(' · '),
        }),
        inputModalities: ['text', 'image'],
      }))
    } catch (error) {
      throw toLlmError(error, '*')
    }
  }

  override async resolveModel(provider: string, model: string, signal?: AbortSignal): Promise<LlmResolvedModelInfo> {
    try {
      const show = await this.showMetadata(model, signal)
      const profile = this.profileFor(model, show)
      const supportsThinking = show?.capabilities?.includes('thinking') === true
      const defaultEffort = ReasoningEffortId(profile.think ? 'on' : 'off')
      const reasoning = supportsThinking
        ? {
          efforts: [
            { id: ReasoningEffortId('off'), name: 'off', description: 'Disable model thinking output' },
            { id: ReasoningEffortId('on'), name: 'on', description: 'Stream model thinking before the answer' },
          ],
          defaultEffort,
        }
        : undefined
      return {
        provider,
        id: model,
        name: model,
        inputModalities: inputModalitiesFor(show),
        description: profile.summary,
        context: { contextWindow: profile.contextBudget },
        defaultMaxTokens: this.options.maxTokens,
        ...(reasoning === undefined ? {} : { reasoning }),
      }
    } catch (error) {
      throw toLlmError(error, model)
    }
  }

  private profileFor(model: string, show: OllamaShow): ModelProfile {
    return deriveModelProfile(model, show, { ramGB: this.options.ramGB ?? 16 }, {
      contextWindow: this.options.contextWindow,
      ...(this.options.maxToolCallsPerStep === undefined ? {} : { maxToolCallsPerStep: this.options.maxToolCallsPerStep }),
      ...(this.options.think === undefined ? {} : { think: this.options.think }),
    })
  }

  override async prepareCall(provider: string, model: string, signal?: AbortSignal): Promise<PreparedAdapterCall> {
    const info = await this.resolveModel(provider, model, signal)
    const snapshot = this.options
    return {
      model: info,
      stream: options => this.streamWith(options, snapshot),
    }
  }

  override stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    return this.streamWith(options, this.options)
  }

  private async * streamWith(options: GenerateOptions, snapshot: OllamaAdapterOptions): AsyncIterable<StreamChunk> {
    const release = await this.chatQueue.acquire(options.signal)
    try {
      yield* this.streamUnlocked(options, snapshot)
    } finally {
      release()
    }
  }

  private async * streamUnlocked(options: GenerateOptions, snapshot: OllamaAdapterOptions): AsyncIterable<StreamChunk> {
    let show: OllamaShow | undefined
    try {
      show = await this.showMetadata(options.model, options.signal)
    } catch (error) {
      throw toLlmError(error, options.model)
    }
    const effort = options.reasoningEffort
    let think = snapshot.think
    if (effort !== undefined) think = effort !== 'off' && effort !== 'none' && effort !== 'false'
    const profile = deriveModelProfile(options.model, show, { ramGB: snapshot.ramGB ?? 16 }, {
      contextWindow: snapshot.contextWindow,
      ...(snapshot.maxToolCallsPerStep === undefined ? {} : { maxToolCallsPerStep: snapshot.maxToolCallsPerStep }),
      ...(think === undefined ? {} : { think }),
    })
    const { messages, containsImage } = await buildMessages(options, snapshot.attachments, profile)
    const inputModalities = inputModalitiesFor(show)
    if (containsImage && !inputModalities.includes('image')) {
      throw new LlmError(`Ollama model "${options.model}" does not report vision support`, 'UNSUPPORTED_CONTENT')
    }
    const tools = (options.tools ?? []).filter(tool => tool.deferLoading !== true).map(tool => ({
      type: 'function',
      function: { name: tool.name, description: tool.description, parameters: tool.parameters },
    }))
    const promptedTools: PromptedToolSchema[] = (options.tools ?? [])
      .filter(tool => tool.deferLoading !== true)
      .map(tool => ({ name: tool.name, description: tool.description, parameters: tool.parameters }))
    const usePromptedTools = promptedTools.length > 0 && profile.toolCallMode !== 'native-template'
    let grammarTools = usePromptedTools && profile.toolCallMode === 'grammar-constrained'
    let requestMessages = messages
    if (usePromptedTools) {
      const instruction = promptedToolInstruction(promptedTools, grammarTools)
      const firstSystem = messages.findIndex(message => message.role === 'system')
      if (firstSystem >= 0) {
        requestMessages = messages.map((message, index) => index === firstSystem
          ? { ...message, content: `${message.content}\n\n${instruction}` }
          : message)
      } else {
        requestMessages = [{ role: 'system', content: instruction }, ...messages]
      }
    }
    const contextWindow = profile.contextBudget
    const body = {
      model: options.model,
      messages: requestMessages,
      stream: true,
      ...(tools.length > 0 && !usePromptedTools ? { tools } : {}),
      ...(grammarTools ? { format: promptedToolFormat(promptedTools) } : {}),
      think: profile.think,
      keep_alive: snapshot.keepAlive ?? '15m',
      options: {
        num_ctx: contextWindow,
        ...(options.temperature === undefined ? {} : { temperature: options.temperature }),
        ...(options.maxTokens === undefined ? {} : { num_predict: options.maxTokens }),
        ...(options.stop === undefined ? {} : { stop: options.stop }),
      },
    }
    let response: Response
    try {
      response = await this.clientChat(body, options.signal)
    } catch (error) {
      throw toLlmError(error, options.model)
    }
    if (!response.ok && grammarTools) {
      const payload = await response.json().catch(() => undefined) as { error?: unknown } | undefined
      if (typeof payload?.error === 'string' && /structured output is unavailable/i.test(payload.error)) {
        grammarTools = false
        const { format: _unsupportedFormat, ...promptedBody } = body
        try {
          response = await this.clientChat(promptedBody, options.signal)
        } catch (error) {
          throw toLlmError(error, options.model)
        }
      }
    }
    if (!response.ok) {
      const payload = await response.json().catch(() => undefined) as { error?: unknown } | undefined
      const message = typeof payload?.error === 'string' ? payload.error : `Ollama request failed with HTTP ${response.status}`
      throw new LlmError(`Ollama (${options.model}): ${message}`, errorCodeForStatus(response.status, message), { cause: response.status })
    }
    if (response.body === null) {
      throw new LlmError(`Ollama (${options.model}) returned an empty response stream`, 'STREAM_CLOSED')
    }
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let nextIndex = 0
    let textBlock: { index: number; text: string } | undefined
    let reasoningBlock: { index: number; text: string } | undefined
    let toolCallEmitted = false
    let emittedOutput = false
    let toolCallCount = 0
    const maxToolCalls = profile.maxToolCallsPerStep
    let promptedText = ''
    let doneReason: string | undefined
    let usage: TokenUsage | undefined
    const closeReasoning = (): StreamChunk | undefined => {
      if (reasoningBlock === undefined) return undefined
      const block = { type: 'reasoning' as const, text: reasoningBlock.text }
      const chunk: StreamChunk = { type: 'block-end', index: reasoningBlock.index, block }
      reasoningBlock = undefined
      return chunk
    }
    const closeText = (): StreamChunk | undefined => {
      if (textBlock === undefined) return undefined
      const block = { type: 'text' as const, text: textBlock.text }
      const chunk: StreamChunk = { type: 'block-end', index: textBlock.index, block }
      textBlock = undefined
      return chunk
    }
    const handleChunk = (raw: unknown): StreamChunk[] => {
      if (typeof raw !== 'object' || raw === null) return []
      const chunk = raw as OllamaChatChunk
      if (typeof chunk.error === 'string') {
        throw new LlmError(`Ollama (${options.model}): ${chunk.error}`, classifyError(chunk.error))
      }
      const chunks: StreamChunk[] = []
      const message = chunk.message
      const reasoning = typeof message?.thinking === 'string' ? message.thinking : ''
      if (reasoning.length > 0) {
        emittedOutput = true
        if (textBlock !== undefined) {
          const closed = closeText()
          if (closed !== undefined) chunks.push(closed)
        }
        if (reasoningBlock === undefined) {
          reasoningBlock = { index: nextIndex++, text: '' }
          chunks.push({ type: 'block-start', index: reasoningBlock.index, blockType: 'reasoning' })
        }
        reasoningBlock.text += reasoning
        chunks.push({ type: 'reasoning-delta', index: reasoningBlock.index, text: reasoning })
      }
      const content = typeof message?.content === 'string' ? message.content : ''
      if (content.length > 0) {
        emittedOutput = true
        if (usePromptedTools) {
          promptedText += content
        } else {
          if (reasoningBlock !== undefined) {
            const closed = closeReasoning()
            if (closed !== undefined) chunks.push(closed)
          }
          if (textBlock === undefined) {
            textBlock = { index: nextIndex++, text: '' }
            chunks.push({ type: 'block-start', index: textBlock.index, blockType: 'text' })
          }
          textBlock.text += content
          chunks.push({ type: 'text-delta', index: textBlock.index, text: content })
        }
      }
      if (Array.isArray(message?.tool_calls) && message.tool_calls.length > 0) {
        emittedOutput = true
        for (const closed of [closeReasoning(), closeText()]) {
          if (closed !== undefined) chunks.push(closed)
        }
        for (const rawCall of message.tool_calls) {
          if (toolCallCount >= maxToolCalls) break
          if (typeof rawCall !== 'object' || rawCall === null) continue
          const fn = (rawCall as { function?: unknown }).function
          if (typeof fn !== 'object' || fn === null) continue
          const record = fn as { name?: unknown; arguments?: unknown }
          if (typeof record.name !== 'string' || record.name.length === 0) continue
          const id = brandString<ToolCallId>(`ollama-${randomUUID()}`)
          const args = typeof record.arguments === 'string'
            ? record.arguments
            : JSON.stringify(record.arguments ?? {})
          const index = nextIndex++
          chunks.push({ type: 'block-start', index, blockType: 'tool-call' })
          chunks.push({ type: 'tool-call-delta', index, id, name: record.name, argumentsDelta: args })
          chunks.push({ type: 'block-end', index, block: { type: 'tool-call', id, name: record.name, arguments: args } })
          toolCallEmitted = true
          toolCallCount += 1
        }
      }
      if (chunk.done === true) {
        if (typeof chunk.done_reason === 'string') doneReason = chunk.done_reason
        const input = typeof chunk.prompt_eval_count === 'number' ? chunk.prompt_eval_count : undefined
        const output = typeof chunk.eval_count === 'number' ? chunk.eval_count : undefined
        if (input !== undefined || output !== undefined) {
          usage = {
            inputTokens: input ?? 0,
            outputTokens: output ?? 0,
            ...(input !== undefined && output !== undefined ? { totalTokens: input + output } : {}),
          }
        }
      }
      return chunks
    }
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (options.signal?.aborted) throw new LlmError('Ollama request aborted', 'ABORTED')
        buffer += decoder.decode(value, { stream: true })
        let newline = buffer.indexOf('\n')
        while (newline >= 0) {
          const line = buffer.slice(0, newline).trim()
          buffer = buffer.slice(newline + 1)
          if (line.length > 0) {
            let parsed: unknown
            try { parsed = JSON.parse(line) } catch (error) {
              throw new LlmError(`Ollama (${options.model}) returned malformed JSON`, 'MALFORMED_RESPONSE', { cause: error })
            }
            for (const out of handleChunk(parsed)) yield out
          }
          newline = buffer.indexOf('\n')
        }
      }
      buffer += decoder.decode()
      const tail = buffer.trim()
      if (tail.length > 0) {
        let parsed: unknown
        try { parsed = JSON.parse(tail) } catch (error) {
          throw new LlmError(`Ollama (${options.model}) returned malformed JSON`, 'MALFORMED_RESPONSE', { cause: error })
        }
        for (const out of handleChunk(parsed)) yield out
      }
    } catch (error) {
      if (error instanceof LlmError) throw error
      if (options.signal?.aborted) throw new LlmError('Ollama request aborted', 'ABORTED', { cause: error })
      throw toLlmError(error, options.model)
    } finally {
      await reader.cancel().catch(() => {
        // Stream cleanup after the response is complete or abandoned.
      })
    }
    if (usePromptedTools && promptedText.trim() !== '') {
      const parsedReply = parsePromptedReply(promptedText, promptedTools, grammarTools)
      if (parsedReply.kind === 'tool' && toolCallCount < maxToolCalls) {
        for (const closed of [closeReasoning(), closeText()]) {
          if (closed !== undefined) yield closed
        }
        const id = brandString<ToolCallId>(`ollama-${randomUUID()}`)
        const index = nextIndex++
        yield { type: 'block-start', index, blockType: 'tool-call' }
        yield { type: 'tool-call-delta', index, id, name: parsedReply.name, argumentsDelta: parsedReply.arguments }
        yield { type: 'block-end', index, block: { type: 'tool-call', id, name: parsedReply.name, arguments: parsedReply.arguments } }
        toolCallEmitted = true
        toolCallCount += 1
      } else {
        const answerText = parsedReply.kind === 'tool' ? promptedText : parsedReply.text
        if (reasoningBlock !== undefined) {
          const closed = closeReasoning()
          if (closed !== undefined) yield closed
        }
        if (textBlock === undefined) {
          const index = nextIndex++
          yield { type: 'block-start', index, blockType: 'text' }
          yield { type: 'text-delta', index, text: answerText }
          yield { type: 'block-end', index, block: { type: 'text', text: answerText } }
        }
      }
    }
    for (const closed of [closeReasoning(), closeText()]) {
      if (closed !== undefined) yield closed
    }
    if (!emittedOutput && !toolCallEmitted) {
      throw new LlmError(`Ollama (${options.model}) returned an empty response`, EMPTY_RESPONSE_CODE)
    }
    if (usage !== undefined) yield { type: 'usage', usage }
    let reason: FinishReason = { kind: 'stop' }
    if (toolCallEmitted) reason = { kind: 'tool-calls' }
    else if (doneReason === 'length') reason = { kind: 'max-tokens' }
    yield { type: 'finish', reason }
  }

  private async clientChat(body: unknown, signal?: AbortSignal): Promise<Response> {
    const headers = { ...attributionHeaders(), accept: 'application/x-ndjson', 'content-type': 'application/json' }
    return this.client.request('/api/chat', {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: signal ?? null,
    })
  }
}
