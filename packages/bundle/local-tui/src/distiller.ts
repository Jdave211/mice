/**
 * Background memory consolidation helpers for Mice. A configurable smaller
 * Ollama model extracts durable facts, preferences, and reusable procedures
 * from unconsolidated session episodes; a deterministic heuristic fallback
 * keeps consolidation available when no summarizer model is installed.
 * @module @deepseek-ai/dsh-local-tui/distiller
 */

/** Kinds a distiller may write into semantic memory. */
export type DistilledKind = 'fact' | 'profile' | 'procedure'

/** One episode supplied to a distiller. */
export interface DistillEpisode {
  /** Stored episode title. */
  readonly title: string | undefined
  /** Extractive episode exchange summary. */
  readonly text: string
  /** Project directory recorded for the episode, when known. */
  readonly cwd: string | undefined
  /** Episode update time in epoch milliseconds. */
  readonly updatedAt: number
}

/** One existing memory item shown to the distiller for deduplication. */
export interface DistillExisting {
  /** Stored memory id. */
  readonly id: number
  /** Stored memory kind. */
  readonly kind: string
  /** Stored memory scope. */
  readonly scope: string
  /** Optional title. */
  readonly title: string | undefined
  /** Stored memory text. */
  readonly text: string
}

/** One distilled memory candidate. */
export interface DistilledMemory {
  /** Durable item kind. */
  readonly kind: DistilledKind
  /** User-global or project-scoped item. */
  readonly scope: 'user' | 'project'
  /** Optional short title or skill trigger. */
  readonly title?: string | undefined
  /** Durable fact, preference, or procedure steps. */
  readonly text: string
  /** Project directory for project-scoped items. */
  readonly cwd?: string | undefined
}

/** Service that distills episode summaries into durable memory items. */
export interface MemoryDistiller {
  /** Configured summarizer model tag when model-backed. */
  readonly model?: string | undefined
  /** Distill episodes into durable items. */
  distill(episodes: readonly DistillEpisode[], existing: readonly DistillExisting[]): Promise<readonly DistilledMemory[]>
}

/** Options for {@link OllamaMemoryDistiller}. */
export interface OllamaDistillerOptions {
  /** Ollama root without `/api`. */
  readonly baseURL: string
  /** Installed summarizer/distiller model tag. */
  readonly model: string
  /** Per-request timeout in milliseconds; defaults to 60000. */
  readonly timeoutMs?: number
}

const DISTILL_SCHEMA = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      kind: { type: 'string', enum: ['fact', 'profile', 'procedure'] },
      scope: { type: 'string', enum: ['user', 'project'] },
      title: { type: 'string' },
      text: { type: 'string' },
      cwd: { type: 'string' },
    },
    required: ['kind', 'scope', 'text'],
  },
} as const

const DISTILL_SYSTEM = [
  'You maintain durable local memory for a terminal coding agent.',
  'From the supplied session episodes, extract only durable user facts, preferences, project conventions, and reusable procedures/skills that will help future sessions.',
  'Ignore transient task steps, one-off debugging details, secrets, credentials, and guesses not stated by the user or verified in the episode.',
  'Prefer merging into an existing item when it conveys the same fact; return only new or updated items.',
  'Return ONLY a JSON array with no markdown fences or commentary. Each item: {"kind":"fact"|"profile"|"procedure","scope":"user"|"project","title":"optional short label or skill trigger","text":"durable item or procedure steps","cwd":"optional project directory"}.',
].join(' ')

function compact(text: string, limit: number): string {
  const normalized = text.replace(/\s+/gu, ' ').trim()
  return normalized.length <= limit ? normalized : `${normalized.slice(0, Math.max(0, limit - 1))}…`
}

function parseJsonArray(content: string): unknown {
  const trimmed = content.trim()
  const withoutFences = trimmed.replace(/^```(?:json)?\s*/iu, '').replace(/\s*```$/u, '').trim()
  try {
    return JSON.parse(withoutFences)
  } catch (_notDirectJson) {
    const start = withoutFences.indexOf('[')
    const end = withoutFences.lastIndexOf(']')
    if (start >= 0 && end > start) return JSON.parse(withoutFences.slice(start, end + 1))
    throw new Error('summarizer response did not contain a JSON array')
  }
}

function normalizeDistilled(value: unknown, allowedCwds: readonly string[]): DistilledMemory[] {
  if (!Array.isArray(value)) return []
  const items: DistilledMemory[] = []
  for (const entry of value.slice(0, 24)) {
    if (typeof entry !== 'object' || entry === null) continue
    const record = entry as Record<string, unknown>
    const kind = record.kind
    const scope = record.scope
    if (kind !== 'fact' && kind !== 'profile' && kind !== 'procedure') continue
    if (scope !== 'user' && scope !== 'project') continue
    if (typeof record.text !== 'string') continue
    const text = record.text.replace(/\s+/gu, ' ').trim().slice(0, 1200)
    if (text.length < 3) continue
    const title = typeof record.title === 'string' ? record.title.replace(/\s+/gu, ' ').trim().slice(0, 120) : undefined
    const rawCwd = typeof record.cwd === 'string' ? record.cwd.trim() : ''
    const cwd = scope === 'project'
      ? allowedCwds.find(candidate => candidate === rawCwd) ?? allowedCwds[0]
      : undefined
    items.push({
      kind,
      scope,
      text,
      ...(title === undefined || title === '' ? {} : { title }),
      ...(cwd === undefined || cwd === '' ? {} : { cwd }),
    })
  }
  return items
}

/** Ollama chat-based distiller using a configurable local summarizer model. */
export class OllamaMemoryDistiller implements MemoryDistiller {
  readonly model: string
  private readonly baseURL: string
  private readonly timeoutMs: number

  constructor(options: OllamaDistillerOptions) {
    const model = options.model.trim()
    if (model === '') throw new Error('MICE_SUMMARY_MODEL must not be blank')
    this.baseURL = options.baseURL.replace(/\/+$/u, '').replace(/\/api$/u, '')
    this.model = model
    this.timeoutMs = options.timeoutMs ?? 60_000
  }

  async distill(episodes: readonly DistillEpisode[], existing: readonly DistillExisting[]): Promise<readonly DistilledMemory[]> {
    if (episodes.length === 0) return []
    const allowedCwds = [...new Set(episodes.flatMap(episode => episode.cwd === undefined || episode.cwd === '' ? [] : [episode.cwd]))]
    const existingText = existing.slice(0, 30).map(item => `- (#${item.id}) [${item.kind}/${item.scope}] ${item.title === undefined ? '' : `${item.title}: `}${compact(item.text, 200)}`).join('\n')
    const episodeText = episodes.map((episode, index) => {
      const date = new Date(episode.updatedAt).toISOString().slice(0, 10)
      if (episode.cwd === undefined || episode.cwd === '') return `Episode ${index + 1} (${date}):\n${episode.text}`
      return `Episode ${index + 1} (${date}, cwd ${episode.cwd}):\n${episode.text}`
    }).join('\n\n')
    const userPrompt = `Existing durable memory:\n${existingText === '' ? '(none)' : existingText}\n\nNew session episodes:\n${episodeText}`
    const baseBody = {
      model: this.model,
      stream: false,
      think: false,
      options: { temperature: 0, num_predict: 1024 },
      messages: [
        { role: 'system', content: DISTILL_SYSTEM },
        { role: 'user', content: userPrompt },
      ],
    }
    let response = await fetch(`${this.baseURL}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ ...baseBody, format: DISTILL_SCHEMA }),
      signal: AbortSignal.timeout(this.timeoutMs),
    })
    if (!response.ok) {
      const message = await response.text().catch(() => '')
      if (/structured output is unavailable/iu.test(message)) {
        const fallbackBody = {
          ...baseBody,
          messages: [
            { role: 'system', content: `${DISTILL_SYSTEM} The response must be valid JSON.` },
            { role: 'user', content: userPrompt },
          ],
        }
        response = await fetch(`${this.baseURL}/api/chat`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify(fallbackBody),
          signal: AbortSignal.timeout(this.timeoutMs),
        })
      }
    }
    if (!response.ok) {
      const detail = await response.text().catch(() => '')
      throw new Error(`summarizer model "${this.model}" failed: HTTP ${response.status}${detail === '' ? '' : ` ${detail.slice(0, 200)}`}`)
    }
    const payload = await response.json() as { message?: { content?: unknown } }
    const content = typeof payload.message?.content === 'string' ? payload.message.content : ''
    return normalizeDistilled(parseJsonArray(content), allowedCwds)
  }
}

/**
 * Deterministic fallback used when no configured summarizer model is available.
 * @param episodes - episode summaries to scan.
 * @returns durable heuristic memory candidates.
 */
export function heuristicDistill(episodes: readonly DistillEpisode[]): readonly DistilledMemory[] {
  const results: DistilledMemory[] = []
  const seen = new Set<string>()
  const durable = /(?:prefer|remember|always|never|uses? |runs? on|port \d+|convention|style|workflow|then )/iu
  for (const episode of episodes.slice(-12)) {
    const cwd = episode.cwd
    const lines = episode.text.split(/\r?\n/u)
    for (const rawLine of lines) {
      const line = rawLine.replace(/^\s*(?:User|Assistant):\s*/u, '').replace(/\s+/gu, ' ').trim()
      if (line.length < 12 || line.length > 360 || !durable.test(line)) continue
      const key = line.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      const procedure = /\b(?:first|then|after that|steps?|workflow|run)\b/iu.test(line) && /\b(?:then|after|run)\b/iu.test(line)
      let kind: DistilledKind = 'fact'
      if (procedure) kind = 'procedure'
      else if (/\b(?:prefer|like|want|always|never)\b/iu.test(line)) kind = 'profile'
      const scope: 'user' | 'project' = kind === 'profile' ? 'user' : 'project'
      results.push({
        kind,
        scope,
        ...(episode.title === undefined ? {} : { title: compact(episode.title, 80) }),
        ...(scope === 'project' && cwd !== undefined ? { cwd } : {}),
        text: line,
      })
      if (results.length >= 12) return results
    }
  }
  return results
}

/**
 * Read a configured distiller model from environment or an explicit fallback.
 * @param env - environment variables to read.
 * @param fallbackModel - selected local model used when no summary model is configured.
 * @returns configured distiller, or undefined when no model is available.
 */
export function createDistillerFromEnv(
  env: NodeJS.ProcessEnv = process.env,
  fallbackModel?: string,
): OllamaMemoryDistiller | undefined {
  const model = (env.MICE_SUMMARY_MODEL ?? env.DSH_SUMMARY_MODEL ?? fallbackModel ?? '').trim()
  if (model === '') return undefined
  const baseURL = env.MICE_OLLAMA_URL
    ?? env.DSH_OLLAMA_URL
    ?? env.MICE_LOCAL_BASE_URL
    ?? env.DSH_LOCAL_BASE_URL
    ?? 'http://127.0.0.1:11434'
  return new OllamaMemoryDistiller({ baseURL, model })
}
