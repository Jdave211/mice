import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  cosineSimilarity,
  createEmbeddingFromEnv,
  decodeVector,
  encodeVector,
  OllamaEmbeddingProvider,
} from '../src/embedding.ts'
import {
  createDistillerFromEnv,
  heuristicDistill,
  OllamaMemoryDistiller,
} from '../src/distiller.ts'
import { ContextRam } from '../src/context-ram.ts'
import { formatTraceSpans, LocalTraceRecorder, type TraceSpan } from '../src/trace.ts'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('embedding helpers', () => {
  it('computes cosine similarity and round-trips encoded vectors', () => {
    const left = Float32Array.from([1, 0, 0])
    const right = Float32Array.from([1, 1, 0])
    expect(cosineSimilarity(left, right)).toBeCloseTo(Math.SQRT1_2, 5)
    expect(cosineSimilarity(left, Float32Array.from([0, 0, 0]))).toBe(0)
    expect(cosineSimilarity(Float32Array.from([]), right)).toBe(0)
    const decoded = decodeVector(encodeVector(Float32Array.from([0.5, -0.25, 2])))
    expect([...decoded]).toEqual([0.5, -0.25, 2])
  })

  it('calls Ollama /api/embed, falls back to legacy embeddings, and disables on missing model', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ embeddings: [[1, 2], [3, 4]] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: 'not found' }), { status: 404 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ embedding: [5, 6] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: 'model "embed" not found' }), { status: 404 }))
    vi.stubGlobal('fetch', fetchMock)
    const provider = new OllamaEmbeddingProvider({ baseURL: 'http://127.0.0.1:11434/api/', model: 'embed' })
    expect(provider.available).toBe(true)
    expect((await provider.embed(['a', 'b'])).map(vector => [...vector])).toEqual([[1, 2], [3, 4]])
    expect((await provider.embed(['legacy'])).map(vector => [...vector])).toEqual([[5, 6]])
    await expect(provider.embed(['missing'])).rejects.toThrow(/not found/u)
    expect(provider.available).toBe(false)
    expect(provider.lastError).toContain('not found')
    await expect(provider.embed(['again'])).rejects.toThrow(/unavailable/u)
    expect(await provider.embed([])).toEqual([])
    expect(() => new OllamaEmbeddingProvider({ baseURL: 'http://x', model: '  ' })).toThrow(/blank/u)
  })

  it('builds an optional provider from environment variables', () => {
    expect(createEmbeddingFromEnv({})).toBeUndefined()
    const provider = createEmbeddingFromEnv({ MICE_EMBED_MODEL: 'nomic-embed-text', MICE_OLLAMA_URL: 'http://localhost:11434/' })
    expect(provider?.model).toBe('nomic-embed-text')
  })
})

describe('memory distillers', () => {
  it('extracts durable facts and procedures with the heuristic fallback', () => {
    const items = heuristicDistill([
      { title: 'Setup', cwd: '/work', updatedAt: 1, text: 'User: I prefer pnpm for installs\nAssistant: Noted\nUser: Always run tests then build the release package for deploy' },
    ])
    expect(items.some(item => item.kind === 'profile' && /pnpm/iu.test(item.text))).toBe(true)
    expect(items.some(item => item.kind === 'procedure' && /run tests then build/iu.test(item.text))).toBe(true)
  })

  it('calls the configured summarizer model, retries without format, and validates items', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: 'structured output is unavailable' }), { status: 400 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        message: {
          content: JSON.stringify([
            { kind: 'profile', scope: 'user', title: 'Package manager', text: 'Prefers pnpm' },
            { kind: 'procedure', scope: 'project', title: 'Release', text: 'Run tests then build', cwd: '/work' },
            { kind: 'bad', scope: 'user', text: 'ignore' },
            { kind: 'fact', scope: 'project', text: '' },
          ]),
        },
      }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const distiller = new OllamaMemoryDistiller({ baseURL: 'http://127.0.0.1:11434', model: 'small' })
    const items = await distiller.distill([
      { title: 'Work', cwd: '/work', updatedAt: Date.UTC(2026, 0, 1), text: 'User: I prefer pnpm' },
    ], [])
    expect(items).toEqual([
      { kind: 'profile', scope: 'user', title: 'Package manager', text: 'Prefers pnpm' },
      { kind: 'procedure', scope: 'project', title: 'Release', text: 'Run tests then build', cwd: '/work' },
    ])
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(await distiller.distill([], [])).toEqual([])
  })

  it('reads distiller configuration from the environment', () => {
    expect(createDistillerFromEnv({})).toBeUndefined()
    const configured = createDistillerFromEnv({ MICE_SUMMARY_MODEL: 'tiny', MICE_OLLAMA_URL: 'http://localhost:11434' })
    expect(configured?.model).toBe('tiny')
    expect(createDistillerFromEnv({}, 'fallback-model')?.model).toBe('fallback-model')
  })
})

describe('ContextRam', () => {
  it('tracks task, plan, active, verified, memory, and recent slots with bounds', () => {
    const ram = new ContextRam({ total: 1000 })
    ram.setTask('  Fix the failing build  ')
    ram.setMemory('<memory_context>\n- [profile] Prefers pnpm\n</memory_context>')
    ram.noteToolCall('todo_write', JSON.stringify({ todos: [
      { content: 'Run tests', status: 'in_progress' },
      { content: 'Edit source', status: 'completed' },
    ] }))
    ram.noteToolCall('bash', JSON.stringify({ command: 'pnpm test' }))
    ram.noteToolResult('bash', false, 'ok')
    ram.noteToolCall('read', JSON.stringify({ file_path: 'src/index.ts' }))
    ram.noteToolResult('read', true, 'not found')
    const rendered = ram.render()
    expect(rendered).toContain('<working_memory>')
    expect(rendered).toContain('task: Fix the failing build')
    expect(rendered).toContain('[~] Run tests')
    expect(rendered).toContain('active:\n  bash: pnpm test')
    expect(rendered).toContain('verified:\n  verified: bash `pnpm test` ok')
    expect(rendered).toContain('error: read not found')
    expect(rendered).toContain('memory: [profile] Prefers pnpm')
    expect(rendered.length).toBeLessThanOrEqual(1050)
    expect(ram.format()).toContain('plan:')
    ram.reset()
    expect(ram.render()).toBe('')
    expect(ram.format()).toContain('task: (none)')
  })

  it('rebuilds structured slots from Session events', () => {
    const ram = new ContextRam()
    ram.updateFromSession({
      snapshotEvents: () => [
        { type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'Fix release script' }] } },
        { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: 'I will inspect it' }] } } },
        { type: 'tool/call', data: { callId: 'c1', name: 'todo_write', arguments: JSON.stringify({ todos: [{ content: 'Inspect', status: 'pending' }] }) } },
        { type: 'tool/call', data: { callId: 'c2', name: 'bash', arguments: JSON.stringify({ command: 'pnpm build' }) } },
        { type: 'tool/result', data: { message: { toolCallId: 'c2', content: [{ type: 'text', text: 'ok' }] } } },
        {
          type: 'user/message',
          data: {
            source: { kind: 'subagent-settled' },
            content: [{ type: 'text', text: 'Background subagent review-1 finished. Its closing message: Missing tests in parser.' }],
          },
        },
      ],
    } as never)
    const snap = ram.snapshot()
    expect(snap.task).toBe('Fix release script')
    expect(snap.plan).toContain('[ ] Inspect')
    expect(snap.active.some(line => line.includes('bash: pnpm build'))).toBe(true)
    expect(snap.verified.some(line => line.includes('verified: bash'))).toBe(true)
    expect(snap.recent.some(line => line.startsWith('user:'))).toBe(true)
    expect(snap.recent.some(line => line.startsWith('assistant:'))).toBe(true)
    expect(snap.subagents.some(line => line.includes('review-1') && line.includes('Missing tests'))).toBe(true)
    ram.noteSubagentSettled('   ')
    ram.noteSubagentSettled('Background subagent review-2 finished. Its closing message: ' + 'Parser drops unicode escapes in every string literal. '.repeat(8))
    expect(ram.snapshot().subagents.some(line => line.includes('review-2') && line.includes('unicode escapes'))).toBe(true)
    expect(ram.snapshot().subagents.every(line => line.length <= 230)).toBe(true)
    expect(ram.render()).toContain('subagents:')
    expect(ram.format()).toContain('subagents:')
  })
})

describe('LocalTraceRecorder', () => {
  it('writes JSONL spans per trace, survives writer errors, and formats recent lines', async () => {
    const written: string[] = []
    let failNext = false
    const recorder = new LocalTraceRecorder({
      directory: '/tmp/traces-unused',
      append: async (path, line) => {
        if (failNext) {
          failNext = false
          throw new Error('disk busy')
        }
        written.push(`${path}:${line}`)
      },
    })
    const span: TraceSpan = {
      traceId: 'session/a',
      spanId: 'span-1',
      kind: 'tool',
      name: 'bash',
      startedAt: 1,
      endedAt: 5,
      durationMs: 4,
      status: 'ok',
      attrs: { resultChars: 12 },
    }
    await recorder.record(span)
    failNext = true
    await expect(recorder.record({ ...span, spanId: 'span-2' })).rejects.toThrow(/disk busy/u)
    await recorder.record({ ...span, spanId: 'span-3' })
    await recorder.flush()
    expect(written).toHaveLength(2)
    expect(written[0]).toContain('session_a.jsonl')
    expect(written[0]).toContain('"spanId":"span-1"')
    expect(formatTraceSpans([])).toBe('No trace spans recorded yet.')
    const lines = formatTraceSpans([span, { ...span, status: 'error', name: 'read' }, { ...span, status: 'cancelled' }])
    expect(lines).toContain('✓ tool')
    expect(lines).toContain('✗ tool')
    expect(lines).toContain('■ tool')
  })
})
