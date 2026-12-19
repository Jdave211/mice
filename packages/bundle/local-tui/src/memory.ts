/**
 * Durable local memory for Mice using SQLite FTS5 with optional Ollama
 * embeddings, background fact/procedure distillation, and bounded prompt
 * recall. Stores explicit facts, user-profile items, reusable procedures
 * (skills), and session episode summaries. Search blends lexical relevance,
 * vector similarity when configured, recency, and scope filters.
 * @module @mice-ai/mice-local-tui/memory
 */

import { mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { DatabaseSync, SQLOutputValue } from 'node:sqlite'
import { defineTool, type ToolDefinition } from '@mice-ai/mice-tools'
import type { Session, SessionEvent } from '@mice-ai/mice-session'
import { extractTextContent } from '@mice-ai/mice-llm/message'
import {
  cosineSimilarity,
  decodeVector,
  encodeVector,
  type EmbeddingProvider,
} from './embedding.ts'
import {
  heuristicDistill,
  type DistillEpisode,
  type DistilledKind,
  type DistilledMemory,
  type MemoryDistiller,
} from './distiller.ts'
import { HARNESS_MEMORY_SEEDS, HARNESS_MEMORY_VERSION } from './model-guidance.ts'

/** Memory item kind. */
export type MemoryKind = 'fact' | 'profile' | 'procedure' | 'episode'

/** Memory item namespace. */
export type MemoryScope = 'user' | 'project'

/** Source attribution of one memory item. */
export type MemorySource = 'user' | 'session' | 'consolidated'

/** One stored memory item. */
export interface MemoryEntry {
  /** SQLite row id. */
  readonly id: number
  /** Item kind. */
  readonly kind: MemoryKind
  /** User-global or project-scoped item. */
  readonly scope: MemoryScope
  /** Optional short label. */
  readonly title: string | undefined
  /** Full stored text. */
  readonly text: string
  /** Project directory the item belongs to, when scoped to a project. */
  readonly cwd: string | undefined
  /** Session id that produced the item, when known. */
  readonly sourceSession: string | undefined
  /** How the item entered memory. */
  readonly source: MemorySource
  /** Last recall epoch milliseconds when the item participated in context. */
  readonly lastRecalledAt?: number | undefined
  /** Creation epoch milliseconds. */
  readonly createdAt: number
  /** Last update epoch milliseconds. */
  readonly updatedAt: number
  /** Combined relevance and recency score when returned by search. */
  readonly score?: number | undefined
}

/** Input for saving one memory item. */
export interface MemorySaveInput {
  /** Item kind; `episode` is managed by session recording. */
  readonly kind: Exclude<MemoryKind, 'episode'>
  /** User-global or project-scoped visibility. */
  readonly scope: MemoryScope
  /** Stored text. */
  readonly text: string
  /** Optional short title. */
  readonly title?: string | undefined
  /** Project directory used for project scoping; omitted for user items. */
  readonly cwd?: string | undefined
  /** Source session when available. */
  readonly sourceSession?: string | undefined
  /** Source override; defaults to explicit user storage. */
  readonly source?: MemorySource | undefined
}

/** Search filters and limits. */
export interface MemorySearchOptions {
  /** Restrict to one kind. */
  readonly kind?: MemoryKind | undefined
  /** Restrict to one scope. */
  readonly scope?: MemoryScope | undefined
  /** Restrict project-scoped results to this directory plus user-scoped items. */
  readonly cwd?: string | undefined
  /** Maximum results; defaults to 8 and caps at 50. */
  readonly limit?: number | undefined
}

/** Runtime status summary for `/memory status`. */
export interface MemoryStatus {
  /** Total stored memory rows. */
  readonly total: number
  /** Row counts by kind. */
  readonly counts: Readonly<Record<MemoryKind, number>>
  /** Number of recorded episodes awaiting consolidation. */
  readonly pendingConsolidation: number
  /** Number of episodes required before automatic consolidation runs. */
  readonly consolidationEvery: number
  /** Configured embedding model, when set. */
  readonly embeddingModel?: string | undefined
  /** Whether the embedding provider is currently usable. */
  readonly embeddingAvailable: boolean
  /** Last embedding provider error, when it failed. */
  readonly embeddingError?: string | undefined
  /** Configured summarizer/distiller model, when set. */
  readonly summaryModel?: string | undefined
  /** Last consolidation timestamp in epoch milliseconds, when run. */
  readonly lastConsolidationAt?: number | undefined
}

/** Result of one consolidation pass. */
export interface MemoryConsolidationResult {
  /** Whether the distiller ran. */
  readonly ran: boolean
  /** Number of unconsolidated episodes supplied to the distiller. */
  readonly episodes: number
  /** Number of new durable items inserted. */
  readonly added: number
  /** Number of existing durable items matched and updated. */
  readonly updated: number
  /** Number of stale or excess entries pruned. */
  readonly pruned: number
  /** Whether the configured summarizer model was used instead of heuristic fallback. */
  readonly usedSummaryModel: boolean
  /** Why consolidation did not run, when skipped. */
  readonly reason?: string | undefined
}

/** Options for {@link LocalMemoryStore}. */
export interface LocalMemoryOptions {
  /** Optional embedding provider; omitted leaves FTS5-only search. */
  readonly embedding?: EmbeddingProvider | undefined
  /** Optional model-backed distiller; omitted uses the heuristic fallback. */
  readonly distiller?: MemoryDistiller | undefined
  /** Episodes required before automatic consolidation; defaults to env or 4. */
  readonly consolidationEvery?: number | undefined
  /** Max age in days for automatically distilled items before pruning; defaults to 90. */
  readonly staleDays?: number | undefined
  /** Clock override for deterministic tests. */
  readonly now?: (() => number) | undefined
}

/** Slash-command style memory operations used by the TUI. */
export interface MemoryStoreControl {
  /** Save an explicit item. */
  save(input: MemorySaveInput): Promise<MemoryEntry>
  /** Search facts, profiles, procedures, and episodes. */
  search(query: string, options?: MemorySearchOptions): Promise<MemoryEntry[]>
  /** Recent items in insertion order. */
  recent(options?: MemorySearchOptions): Promise<MemoryEntry[]>
  /** Delete one item by id. */
  forget(id: number): Promise<boolean>
  /** Delete every stored memory item. */
  clear(): Promise<number>
  /** Record one extractive episode summary from a live Session. */
  recordSession(session: Session): Promise<MemoryEntry | undefined>
  /** Format relevant memory for a model prompt, capped in characters. */
  recallForPrompt(prompt: string, cwd: string, maxChars?: number): Promise<string>
  /** Return compact human-readable lines for slash-command display. */
  formatEntries(entries: readonly MemoryEntry[]): string
  /** Return counts, model configuration, and consolidation state. */
  status(): Promise<MemoryStatus>
  /** Run consolidation when due, or unconditionally when forced. */
  consolidate(force?: boolean): Promise<MemoryConsolidationResult>
}

interface MemoryRow {
  id: number
  kind: string
  scope: string
  title: string | null
  text: string
  cwd: string | null
  source_session: string | null
  source: string
  embedding: Uint8Array | null
  last_recalled_at: number | null
  consolidated: number
  created_at: number
  updated_at: number
  rank?: number
}

let sqliteWarningGuardInstalled = false

function installSqliteWarningGuard(): void {
  if (sqliteWarningGuardInstalled) return
  sqliteWarningGuardInstalled = true
  process.emitWarning = new Proxy(process.emitWarning, {
    apply(target, thisArg, args: unknown[]) {
      const warning = args[0]
      let message = ''
      if (typeof warning === 'string') message = warning
      else if (warning instanceof Error) message = warning.message
      if (/SQLite is an experimental feature/iu.test(message)) return undefined
      return Reflect.apply(target, thisArg, args)
    },
  })
}

const KINDS = new Set<string>(['fact', 'profile', 'procedure', 'episode'])
const SCOPES = new Set<string>(['user', 'project'])
const SOURCES = new Set<string>(['user', 'session', 'consolidated'])

function asKind(value: string): MemoryKind {
  return KINDS.has(value) ? (value as MemoryKind) : 'fact'
}

function asScope(value: string): MemoryScope {
  return SCOPES.has(value) ? (value as MemoryScope) : 'user'
}

function asSource(value: string): MemorySource {
  return SOURCES.has(value) ? (value as MemorySource) : 'user'
}

function asBlob(value: unknown): Uint8Array | null {
  if (value instanceof Uint8Array) return value
  return null
}

function rowToEntry(row: MemoryRow, score?: number): MemoryEntry {
  return {
    id: row.id,
    kind: asKind(row.kind),
    scope: asScope(row.scope),
    title: row.title ?? undefined,
    text: row.text,
    cwd: row.cwd ?? undefined,
    sourceSession: row.source_session ?? undefined,
    source: asSource(row.source),
    ...(row.last_recalled_at === null ? {} : { lastRecalledAt: row.last_recalled_at }),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(score === undefined ? {} : { score }),
  }
}

function coerceRow(value: Record<string, SQLOutputValue> | undefined): MemoryRow | undefined {
  if (value === undefined) return undefined
  return {
    id: Number(value.id),
    kind: String(value.kind),
    scope: String(value.scope),
    title: typeof value.title === 'string' ? value.title : null,
    text: String(value.text),
    cwd: typeof value.cwd === 'string' ? value.cwd : null,
    source_session: typeof value.source_session === 'string' ? value.source_session : null,
    source: typeof value.source === 'string' ? value.source : 'user',
    embedding: asBlob(value.embedding),
    last_recalled_at: typeof value.last_recalled_at === 'number' ? value.last_recalled_at : null,
    consolidated: Number(value.consolidated ?? 0),
    created_at: Number(value.created_at),
    updated_at: Number(value.updated_at),
    ...(value.rank === undefined || value.rank === null ? {} : { rank: Number(value.rank) }),
  }
}

function coerceRows(values: readonly Record<string, SQLOutputValue>[]): MemoryRow[] {
  return values.flatMap((value) => {
    const row = coerceRow(value)
    return row === undefined ? [] : [row]
  })
}

function compact(text: string, limit: number): string {
  const normalized = text.replace(/\s+/gu, ' ').trim()
  return normalized.length <= limit ? normalized : `${normalized.slice(0, Math.max(0, limit - 1))}…`
}

function ftsQuery(query: string): string {
  const terms = query.trim().split(/\s+/u).map(term => term.replace(/["']/gu, '')).filter(term => term.length >= 2)
  if (terms.length === 0) return ''
  return [...new Set(terms)].slice(0, 12).map(term => `"${term}"`).join(' OR ')
}

function eventText(event: SessionEvent): string {
  if (event.type === 'user/message') return extractTextContent(event.data.content)
  if (event.type === 'assistant/message') return extractTextContent(event.data.message.content)
  return ''
}

function tokenSet(text: string): Set<string> {
  return new Set(text.toLowerCase().split(/[^a-z0-9]+/u).filter(token => token.length >= 3))
}

function jaccard(left: Set<string>, right: Set<string>): number {
  if (left.size === 0 || right.size === 0) return 0
  let intersection = 0
  for (const token of left) if (right.has(token)) intersection += 1
  return intersection / (left.size + right.size - intersection)
}

function envInteger(env: NodeJS.ProcessEnv, names: readonly string[], fallback: number): number {
  for (const name of names) {
    const raw = env[name]
    if (raw === undefined || raw.trim() === '') continue
    const parsed = Number(raw)
    if (Number.isInteger(parsed) && parsed > 0) return parsed
  }
  return fallback
}

function buildFilter(options: MemorySearchOptions, alias: string): { clauses: string[]; params: Array<string | number> } {
  const clauses: string[] = []
  const params: Array<string | number> = []
  if (options.kind !== undefined) {
    clauses.push(`${alias}.kind = ?`)
    params.push(options.kind)
  }
  if (options.scope !== undefined) {
    clauses.push(`${alias}.scope = ?`)
    params.push(options.scope)
  }
  if (options.cwd !== undefined) {
    clauses.push(`(${alias}.scope = 'user' OR ${alias}.cwd IS NULL OR ${alias}.cwd = ?)`)
    params.push(options.cwd)
  }
  return { clauses, params }
}

function isDurableKind(value: string): value is DistilledKind {
  return value === 'fact' || value === 'profile' || value === 'procedure'
}

/**
 * Local SQLite-backed memory store. Database opening is lazy so tests and
 * commands that never touch memory do not import `node:sqlite`.
 */
export class LocalMemoryStore implements MemoryStoreControl {
  private readonly options: LocalMemoryOptions
  private readonly consolidationEvery: number
  private readonly staleDays: number
  private readonly now: () => number

  constructor(private readonly databasePath: string, options: LocalMemoryOptions = {}) {
    this.options = options
    this.consolidationEvery = options.consolidationEvery
      ?? envInteger(process.env, ['MICE_CONSOLIDATE_EVERY', 'MICE_CONSOLIDATE_EVERY'], 4)
    this.staleDays = options.staleDays
      ?? envInteger(process.env, ['MICE_MEMORY_STALE_DAYS', 'MICE_MEMORY_STALE_DAYS'], 90)
    this.now = options.now ?? (() => Date.now())
  }

  private async open(): Promise<DatabaseSync> {
    if (this.databasePath !== ':memory:') await mkdir(dirname(this.databasePath), { recursive: true, mode: 0o700 })
    installSqliteWarningGuard()
    const { DatabaseSync: Database } = await import('node:sqlite')
    const db = new Database(this.databasePath)
    db.exec(`
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS memories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        kind TEXT NOT NULL,
        scope TEXT NOT NULL,
        title TEXT,
        text TEXT NOT NULL,
        cwd TEXT,
        source_session TEXT,
        source TEXT NOT NULL DEFAULT 'user',
        embedding BLOB,
        last_recalled_at INTEGER,
        consolidated INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS memories_scope_idx ON memories(scope, cwd);
      CREATE INDEX IF NOT EXISTS memories_source_idx ON memories(source_session);
      CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(title, text, tokenize = 'unicode61');
      CREATE TABLE IF NOT EXISTS memory_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `)
    const columns = new Set(db.prepare('PRAGMA table_info(memories)').all().map(row => String((row as Record<string, SQLOutputValue>).name ?? '')))
    for (const [name, definition] of [
      ['source', "TEXT NOT NULL DEFAULT 'user'"],
      ['embedding', 'BLOB'],
      ['last_recalled_at', 'INTEGER'],
      ['consolidated', 'INTEGER NOT NULL DEFAULT 0'],
    ] as const) {
      if (!columns.has(name)) db.exec(`ALTER TABLE memories ADD COLUMN ${name} ${definition}`)
    }
    return db
  }

  private async close(db: DatabaseSync): Promise<void> {
    try {
      db.close()
    } catch (_alreadyClosed) {
      // Closing an already-closed SQLite handle is harmless cleanup.
    }
  }

  private async embeddingFor(title: string | null, text: string): Promise<Uint8Array | undefined> {
    const provider = this.options.embedding
    if (provider === undefined || !provider.available) return undefined
    try {
      const input = `${title ?? ''}\n${text}`.trim()
      const [vector] = await provider.embed([input])
      return vector === undefined ? undefined : encodeVector(vector)
    } catch (_embeddingFailed) {
      // Memory stays usable on FTS5 when the optional embedding model is unavailable.
      return undefined
    }
  }

  private async queryVector(text: string): Promise<Float32Array | undefined> {
    const provider = this.options.embedding
    if (provider === undefined || !provider.available) return undefined
    try {
      const [vector] = await provider.embed([text])
      return vector
    } catch (_queryEmbeddingFailed) {
      return undefined
    }
  }

  private async backfillEmbeddings(db: DatabaseSync): Promise<void> {
    const provider = this.options.embedding
    if (provider === undefined || !provider.available) return
    const rows = coerceRows(db.prepare('SELECT * FROM memories WHERE embedding IS NULL ORDER BY updated_at DESC LIMIT 20').all())
    if (rows.length === 0) return
    try {
      await this.backfillRows(db, provider, rows)
    } catch (_backfillFailed) {
      // Backfill is opportunistic; future searches retry after the provider recovers.
    }
  }

  private async backfillRows(db: DatabaseSync, provider: EmbeddingProvider, rows: readonly MemoryRow[]): Promise<void> {
    const vectors = await provider.embed(rows.map(row => `${row.title ?? ''}\n${row.text}`.trim()))
    for (const [index, row] of rows.entries()) {
      const vector = vectors[index]
      if (vector === undefined) continue
      db.prepare('UPDATE memories SET embedding = ? WHERE id = ?').run(encodeVector(vector), row.id)
    }
  }

  /** Save an explicit fact, profile item, or procedure, deduplicating exact repeats. */
  async save(input: MemorySaveInput): Promise<MemoryEntry> {
    const text = input.text.trim()
    if (text === '') throw new Error('memory text must not be empty')
    const cwd = input.scope === 'project' ? (input.cwd ?? null) : null
    const title = input.title?.trim() === '' ? null : (input.title?.trim() ?? null)
    const source = input.source ?? 'user'
    const now = this.now()
    const db = await this.open()
    try {
      const existing = coerceRow(db.prepare(
        'SELECT * FROM memories WHERE kind = ? AND scope = ? AND text = ? AND COALESCE(cwd, \'\') = COALESCE(?, \'\') ORDER BY id LIMIT 1',
      ).get(input.kind, input.scope, text, cwd))
      const embedding = await this.embeddingFor(title ?? existing?.title ?? null, text)
      if (existing !== undefined) {
        db.prepare('UPDATE memories SET title = COALESCE(?, title), source = ?, embedding = COALESCE(?, embedding), updated_at = ? WHERE id = ?')
          .run(title, source, embedding ?? null, now, existing.id)
        db.prepare('DELETE FROM memories_fts WHERE rowid = ?').run(existing.id)
        db.prepare('INSERT INTO memories_fts(rowid, title, text) VALUES (?, ?, ?)').run(existing.id, title ?? existing.title ?? '', text)
        const updated = coerceRow(db.prepare('SELECT * FROM memories WHERE id = ?').get(existing.id))
        if (updated === undefined) throw new Error(`memory #${existing.id} vanished after update`)
        return rowToEntry(updated)
      }
      const result = db.prepare(
        'INSERT INTO memories(kind, scope, title, text, cwd, source_session, source, embedding, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ).run(input.kind, input.scope, title, text, cwd, input.sourceSession ?? null, source, embedding ?? null, now, now)
      const id = Number(result.lastInsertRowid)
      db.prepare('INSERT INTO memories_fts(rowid, title, text) VALUES (?, ?, ?)').run(id, title ?? '', text)
      const inserted = coerceRow(db.prepare('SELECT * FROM memories WHERE id = ?').get(id))
      if (inserted === undefined) throw new Error(`memory #${id} vanished after insert`)
      return rowToEntry(inserted)
    } finally {
      await this.close(db)
    }
  }

  /**
   * Install or refresh the built-in Mice harness self-knowledge entries in
   * durable memory. Runs once per knowledge version recorded in `memory_meta`
   * so normal startups do not reorder or rewrite remembered entries.
   * @returns number of built-in entries inserted or refreshed.
   */
  async seedHarnessKnowledge(): Promise<number> {
    const prepared = HARNESS_MEMORY_SEEDS.map(seed => ({
      kind: seed.kind,
      scope: seed.scope,
      title: seed.title,
      text: seed.text.trim(),
    }))
    const db = await this.open()
    try {
      const current = db.prepare('SELECT value FROM memory_meta WHERE key = ?').get('mice_harness_knowledge') as { value?: string } | undefined
      if (current?.value === HARNESS_MEMORY_VERSION) return 0
      const now = this.now()
      let written = 0
      for (const seed of prepared) {
        const existing = coerceRow(db.prepare(
          'SELECT * FROM memories WHERE kind = ? AND scope = ? AND title = ? AND cwd IS NULL ORDER BY id LIMIT 1',
        ).get(seed.kind, seed.scope, seed.title))
        if (existing !== undefined) {
          db.prepare(
            'UPDATE memories SET text = ?, source = \'user\', embedding = NULL, consolidated = 0, updated_at = ? WHERE id = ?',
          ).run(seed.text, now, existing.id)
          db.prepare('DELETE FROM memories_fts WHERE rowid = ?').run(existing.id)
          db.prepare('INSERT INTO memories_fts(rowid, title, text) VALUES (?, ?, ?)').run(existing.id, seed.title, seed.text)
        } else {
          const result = db.prepare(
            'INSERT INTO memories(kind, scope, title, text, cwd, source_session, source, embedding, consolidated, created_at, updated_at) VALUES (?, ?, ?, ?, NULL, NULL, \'user\', NULL, 0, ?, ?)',
          ).run(seed.kind, seed.scope, seed.title, seed.text, now, now)
          const id = Number(result.lastInsertRowid)
          db.prepare('INSERT INTO memories_fts(rowid, title, text) VALUES (?, ?, ?)').run(id, seed.title, seed.text)
        }
        written += 1
      }
      db.prepare(
        'INSERT INTO memory_meta(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      ).run('mice_harness_knowledge', HARNESS_MEMORY_VERSION)
      return written
    } finally {
      await this.close(db)
    }
  }

  /** Search memory with FTS5, optional vector similarity, recency, and scope filters. */
  async search(query: string, options: MemorySearchOptions = {}): Promise<MemoryEntry[]> {
    const limit = Math.min(50, Math.max(1, options.limit ?? 8))
    if (query.trim() === '') return this.recent({ ...options, limit })
    const db = await this.open()
    try {
      const queryVector = await this.queryVector(query.trim())
      if (queryVector !== undefined) await this.backfillEmbeddings(db)
      const filters = buildFilter(options, 'm')
      const candidates = new Map<number, { row: MemoryRow; lexical?: number; similarity?: number }>()
      const match = ftsQuery(query)
      if (match !== '') {
        const params: Array<string | number> = [match, ...filters.params, limit * 4]
        const rows = coerceRows(db.prepare(`
          SELECT m.*, bm25(memories_fts, 2.0, 1.0) AS rank
          FROM memories_fts JOIN memories m ON m.id = memories_fts.rowid
          WHERE ${['memories_fts MATCH ?', ...filters.clauses].join(' AND ')}
          ORDER BY rank LIMIT ?
        `).all(...params))
        for (const row of rows) {
          candidates.set(row.id, { row, lexical: Math.max(0, -(row.rank ?? 0)) })
        }
      }
      if (queryVector !== undefined) {
        const params: Array<string | number> = [...filters.params]
        const where = [...filters.clauses, 'm.embedding IS NOT NULL']
        const rows = coerceRows(db.prepare(`SELECT m.* FROM memories m WHERE ${where.join(' AND ')} ORDER BY m.updated_at DESC LIMIT 500`).all(...params))
        for (const row of rows) {
          if (row.embedding === null) continue
          const similarity = cosineSimilarity(queryVector, decodeVector(row.embedding))
          if (similarity < 0.2 && !candidates.has(row.id)) continue
          const existing = candidates.get(row.id)
          if (existing !== undefined) existing.similarity = similarity
          else candidates.set(row.id, { row, similarity })
        }
      }
      const now = this.now()
      const scored: Array<{ row: MemoryRow; score: number }> = []
      for (const candidate of candidates.values()) {
        const ageDays = Math.max(0, (now - candidate.row.updated_at) / 86_400_000)
        const recency = 1 / (1 + ageDays / 30)
        let score: number
        if (candidate.lexical !== undefined && candidate.similarity !== undefined) {
          score = Math.min(1, candidate.lexical / 4) * 0.55 + Math.max(0, candidate.similarity) * 0.35 + recency * 0.1
        } else if (candidate.similarity !== undefined) {
          score = Math.max(0, candidate.similarity) * 0.85 + recency * 0.15
        } else {
          score = (candidate.lexical ?? 0) + recency * 0.5
        }
        scored.push({ row: candidate.row, score })
      }
      scored.sort((left, right) => right.score - left.score || right.row.updated_at - left.row.updated_at)
      return scored.slice(0, limit).map(item => rowToEntry(item.row, item.score))
    } finally {
      await this.close(db)
    }
  }

  /** List recent items newest-first, respecting the same scope filters. */
  async recent(options: MemorySearchOptions = {}): Promise<MemoryEntry[]> {
    const limit = Math.min(50, Math.max(1, options.limit ?? 8))
    const db = await this.open()
    try {
      const filters = buildFilter(options, 'memories')
      const where = filters.clauses.length === 0 ? '' : `WHERE ${filters.clauses.join(' AND ')}`
      const params: Array<string | number> = [...filters.params, limit]
      const rows = coerceRows(db.prepare(`SELECT * FROM memories ${where} ORDER BY updated_at DESC, id DESC LIMIT ?`).all(...params))
      return rows.map(row => rowToEntry(row))
    } finally {
      await this.close(db)
    }
  }

  /** Delete one stored memory item by id. */
  async forget(id: number): Promise<boolean> {
    if (!Number.isInteger(id) || id <= 0) return false
    const db = await this.open()
    try {
      const result = db.prepare('DELETE FROM memories WHERE id = ?').run(id)
      if (Number(result.changes) === 0) return false
      db.prepare('DELETE FROM memories_fts WHERE rowid = ?').run(id)
      return true
    } finally {
      await this.close(db)
    }
  }

  /** Delete all memory rows. */
  async clear(): Promise<number> {
    const db = await this.open()
    try {
      const count = db.prepare('SELECT COUNT(*) AS count FROM memories').get() as { count: number }
      db.exec('DELETE FROM memories; DELETE FROM memories_fts; DELETE FROM memory_meta;')
      return count.count
    } finally {
      await this.close(db)
    }
  }

  /** Record an extractive episode summary for a session that has user messages. */
  async recordSession(session: Session): Promise<MemoryEntry | undefined> {
    const exchanges: string[] = []
    let title: string | undefined
    const sourceSession = String(session.id)
    for (const event of session.snapshotEvents()) {
      if (event.type === 'user/message' && event.data.source.kind === 'user') {
        const text = compact(eventText(event), 400)
        if (text === '') continue
        title ??= compact(text, 80)
        exchanges.push(`User: ${text}`)
      } else if (event.type === 'assistant/message') {
        const text = compact(eventText(event), 500)
        if (text !== '') exchanges.push(`Assistant: ${text}`)
      }
    }
    if (title === undefined || exchanges.length === 0) return undefined
    const tail = exchanges.slice(-10).join('\n')
    const now = this.now()
    const db = await this.open()
    let savedRow: MemoryRow
    try {
      const existing = coerceRow(db.prepare('SELECT * FROM memories WHERE kind = \'episode\' AND source_session = ?').get(sourceSession))
      const embedding = await this.embeddingFor(title, tail)
      let id: number
      if (existing !== undefined) {
        db.prepare('UPDATE memories SET title = ?, text = ?, embedding = ?, source = \'session\', consolidated = 0, updated_at = ? WHERE id = ?')
          .run(title, tail, embedding ?? null, now, existing.id)
        id = existing.id
      } else {
        const result = db.prepare(
          'INSERT INTO memories(kind, scope, title, text, cwd, source_session, source, embedding, consolidated, created_at, updated_at) VALUES (\'episode\', \'project\', ?, ?, ?, ?, \'session\', ?, 0, ?, ?)',
        ).run(title, tail, session.header.cwd ?? null, sourceSession, embedding ?? null, now, now)
        id = Number(result.lastInsertRowid)
      }
      db.prepare('DELETE FROM memories_fts WHERE rowid = ?').run(id)
      db.prepare('INSERT INTO memories_fts(rowid, title, text) VALUES (?, ?, ?)').run(id, title, tail)
      const row = coerceRow(db.prepare('SELECT * FROM memories WHERE id = ?').get(id))
      if (row === undefined) throw new Error(`episode memory #${id} vanished after save`)
      savedRow = row
    } finally {
      await this.close(db)
    }
    await this.consolidate(false)
    return rowToEntry(savedRow)
  }

  private async upsertDistilled(
    db: DatabaseSync,
    item: DistilledMemory,
    fallbackCwd: string | undefined,
    now: number,
  ): Promise<'added' | 'updated' | 'skipped'> {
    if (!isDurableKind(item.kind)) return 'skipped'
    const text = item.text.trim()
    if (text === '') return 'skipped'
    const scope = item.scope === 'project' ? 'project' : 'user'
    const cwd = scope === 'project' ? (item.cwd ?? fallbackCwd ?? null) : null
    const title = item.title?.trim() === '' ? null : (item.title?.trim() ?? null)
    const embedding = await this.embeddingFor(title, text)
    const itemTokens = tokenSet(text)
    const itemVector = embedding === undefined ? undefined : decodeVector(embedding)
    const existing = coerceRows(db.prepare(
      'SELECT * FROM memories WHERE kind IN (\'fact\', \'profile\', \'procedure\') AND scope = ? AND COALESCE(cwd, \'\') = COALESCE(?, \'\') ORDER BY updated_at DESC LIMIT 40',
    ).all(scope, cwd))
    let match: MemoryRow | undefined
    let bestScore = 0
    for (const row of existing) {
      const normalized = row.text.replace(/\s+/gu, ' ').trim().toLowerCase()
      const candidate = text.replace(/\s+/gu, ' ').trim().toLowerCase()
      let similarity = normalized === candidate ? 1 : jaccard(itemTokens, tokenSet(row.text))
      if (itemVector !== undefined && row.embedding !== null) {
        similarity = Math.max(similarity, cosineSimilarity(itemVector, decodeVector(row.embedding)))
      }
      const sameTitle = title !== null && row.title !== null && title.toLowerCase() === row.title.toLowerCase()
      const kindMatch = row.kind === item.kind
      if ((similarity >= 0.68 || (sameTitle && kindMatch)) && similarity > bestScore) {
        bestScore = similarity
        match = row
      }
    }
    if (match !== undefined) {
      const source = match.source === 'user' ? 'user' : 'consolidated'
      db.prepare('UPDATE memories SET title = COALESCE(?, title), text = ?, embedding = ?, source = ?, updated_at = ? WHERE id = ?')
        .run(title, text, embedding ?? null, source, now, match.id)
      db.prepare('DELETE FROM memories_fts WHERE rowid = ?').run(match.id)
      db.prepare('INSERT INTO memories_fts(rowid, title, text) VALUES (?, ?, ?)').run(match.id, title ?? match.title ?? '', text)
      return 'updated'
    }
    const result = db.prepare(
      'INSERT INTO memories(kind, scope, title, text, cwd, source_session, source, embedding, created_at, updated_at) VALUES (?, ?, ?, ?, ?, NULL, \'consolidated\', ?, ?, ?)',
    ).run(item.kind, scope, title, text, cwd, embedding ?? null, now, now)
    const id = Number(result.lastInsertRowid)
    db.prepare('INSERT INTO memories_fts(rowid, title, text) VALUES (?, ?, ?)').run(id, title ?? '', text)
    return 'added'
  }

  private pruneStale(db: DatabaseSync, now: number): number {
    const cutoff = now - this.staleDays * 86_400_000
    const staleIds = db.prepare(
      'SELECT id FROM memories WHERE (source = \'consolidated\' AND updated_at < ?) OR (kind = \'episode\' AND consolidated = 1 AND (updated_at < ? OR id NOT IN (SELECT id FROM memories WHERE kind = \'episode\' ORDER BY updated_at DESC LIMIT 30)))',
    ).all(cutoff, cutoff) as Array<{ id: number }>
    let pruned = 0
    for (const row of staleIds) {
      db.prepare('DELETE FROM memories WHERE id = ?').run(row.id)
      db.prepare('DELETE FROM memories_fts WHERE rowid = ?').run(row.id)
      pruned += 1
    }
    const excess = db.prepare(
      'SELECT id FROM memories WHERE source = \'consolidated\' AND kind IN (\'fact\', \'profile\', \'procedure\') ORDER BY updated_at DESC LIMIT -1 OFFSET 200',
    ).all() as Array<{ id: number }>
    for (const row of excess) {
      db.prepare('DELETE FROM memories WHERE id = ?').run(row.id)
      db.prepare('DELETE FROM memories_fts WHERE rowid = ?').run(row.id)
      pruned += 1
    }
    return pruned
  }

  /** Run memory consolidation when enough episodes are pending, or unconditionally when forced. */
  async consolidate(force = false): Promise<MemoryConsolidationResult> {
    const db = await this.open()
    try {
      const episodes = coerceRows(db.prepare(
        'SELECT * FROM memories WHERE kind = \'episode\' AND consolidated = 0 ORDER BY updated_at ASC LIMIT 20',
      ).all())
      if (episodes.length === 0) return { ran: false, episodes: 0, added: 0, updated: 0, pruned: 0, usedSummaryModel: false, reason: 'no-pending-episodes' }
      if (!force && episodes.length < this.consolidationEvery) {
        return { ran: false, episodes: episodes.length, added: 0, updated: 0, pruned: 0, usedSummaryModel: false, reason: `waiting for ${this.consolidationEvery} episodes` }
      }
      const existing = coerceRows(db.prepare(
        'SELECT * FROM memories WHERE kind IN (\'fact\', \'profile\', \'procedure\') ORDER BY updated_at DESC LIMIT 50',
      ).all())
      const inputs: DistillEpisode[] = episodes.map(row => ({
        title: row.title ?? undefined,
        text: row.text,
        cwd: row.cwd ?? undefined,
        updatedAt: row.updated_at,
      }))
      let items: readonly DistilledMemory[]
      let usedSummaryModel = this.options.distiller !== undefined
      if (this.options.distiller !== undefined) {
        try {
          items = await this.options.distiller.distill(inputs, existing.map(row => ({
            id: row.id,
            kind: row.kind,
            scope: row.scope,
            title: row.title ?? undefined,
            text: row.text,
          })))
        } catch (_summarizerFailed) {
          items = heuristicDistill(inputs)
          usedSummaryModel = false
        }
      } else {
        items = heuristicDistill(inputs)
      }
      const now = this.now()
      let added = 0
      let updated = 0
      for (const item of items) {
        const fallbackCwd = inputs.find(episode => episode.cwd !== undefined && episode.cwd !== '')?.cwd
        const outcome = await this.upsertDistilled(db, item, fallbackCwd, now)
        if (outcome === 'added') added += 1
        else if (outcome === 'updated') updated += 1
      }
      for (const episode of episodes) {
        db.prepare('UPDATE memories SET consolidated = 1 WHERE id = ?').run(episode.id)
      }
      const pruned = this.pruneStale(db, now)
      db.prepare('INSERT INTO memory_meta(key, value) VALUES (\'last_consolidation_at\', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
        .run(String(now))
      return { ran: true, episodes: episodes.length, added, updated, pruned, usedSummaryModel }
    } finally {
      await this.close(db)
    }
  }

  /** Build bounded memory context for one user prompt. */
  async recallForPrompt(prompt: string, cwd: string, maxChars = 1400): Promise<string> {
    const notable = /remember|recall|earlier|previous|last time|before/iu.test(prompt)
      || /we discussed|my prefer|my name|project convention/iu.test(prompt)
      || /procedure|steps?|how do we|how to/iu.test(prompt)
    const results = await this.search(prompt, { cwd, limit: notable ? 6 : 4 })
    const profile = await this.recent({ kind: 'profile', cwd, limit: 2 })
    const procedures = await this.search(prompt, { cwd, kind: 'procedure', limit: 2 })
    const seen = new Set<number>()
    const chosen: MemoryEntry[] = []
    for (const entry of [...profile, ...procedures, ...results]) {
      if (seen.has(entry.id)) continue
      if (entry.kind === 'episode' && !notable && entry.score === undefined) continue
      seen.add(entry.id)
      chosen.push(entry)
    }
    if (chosen.length > 0) {
      const db = await this.open()
      try {
        const now = this.now()
        for (const entry of chosen) db.prepare('UPDATE memories SET last_recalled_at = ? WHERE id = ?').run(now, entry.id)
      } finally {
        await this.close(db)
      }
    }
    if (chosen.length === 0) return ''
    const lines: string[] = ['<memory_context>', 'Saved local memory (may be stale; verify before relying on it):']
    let used = lines.join('\n').length
    let included = 0
    let hasProcedure = false
    for (const entry of chosen) {
      let label: string = entry.kind
      if (entry.kind === 'episode') label = `episode ${new Date(entry.updatedAt).toISOString().slice(0, 10)}`
      else if (entry.title !== undefined) label = `${entry.kind}: ${entry.title}`
      if (entry.kind === 'procedure') hasProcedure = true
      const limit = entry.kind === 'episode' ? 260 : 460
      const line = `- [${label}] (#${entry.id}) ${compact(entry.text, limit)}`
      if (used + line.length + 1 > maxChars) break
      lines.push(line)
      used += line.length + 1
      included += 1
    }
    if (included === 0) return ''
    if (hasProcedure) lines.push('Matched procedure entries are reusable skills; follow their steps when relevant.')
    lines.push('</memory_context>')
    return `${lines.join('\n')}\n\n`
  }

  /** Format entries compactly for the `/memory` output. */
  formatEntries(entries: readonly MemoryEntry[]): string {
    if (entries.length === 0) return 'No matching memory items.'
    return entries.map((entry) => {
      const when = new Date(entry.updatedAt).toISOString().slice(0, 16).replace('T', ' ')
      const title = entry.title === undefined ? '' : ` — ${entry.title}`
      return `#${entry.id} [${entry.kind}/${entry.scope}] ${when}${title}\n  ${compact(entry.text, 220)}`
    }).join('\n')
  }

  /** Return memory counts, embedding/summarizer configuration, and consolidation state. */
  async status(): Promise<MemoryStatus> {
    const db = await this.open()
    try {
      const counts: Record<MemoryKind, number> = { fact: 0, profile: 0, procedure: 0, episode: 0 }
      let total = 0
      for (const row of db.prepare('SELECT kind, COUNT(*) AS count FROM memories GROUP BY kind').all() as Array<{ kind?: unknown; count?: unknown }>) {
        const kind = asKind(String(row.kind ?? 'fact'))
        const count = Number(row.count ?? 0)
        counts[kind] += count
        total += count
      }
      const pending = db.prepare('SELECT COUNT(*) AS count FROM memories WHERE kind = \'episode\' AND consolidated = 0').get() as { count: number }
      const meta = db.prepare('SELECT value FROM memory_meta WHERE key = \'last_consolidation_at\'').get() as { value?: string } | undefined
      const embedding = this.options.embedding
      const distiller = this.options.distiller
      return {
        total,
        counts,
        pendingConsolidation: Number(pending.count),
        consolidationEvery: this.consolidationEvery,
        ...(embedding === undefined ? {} : { embeddingModel: embedding.model }),
        embeddingAvailable: embedding !== undefined && embedding.available,
        ...(embedding?.lastError === undefined ? {} : { embeddingError: embedding.lastError }),
        ...(distiller?.model === undefined ? {} : { summaryModel: distiller.model }),
        ...(meta?.value === undefined ? {} : { lastConsolidationAt: Number(meta.value) }),
      }
    } finally {
      await this.close(db)
    }
  }
}

const MEMORY_TEXT_OUTPUT = {
  schema: { type: 'string' as const },
  render: (_args: unknown, value: string) => [{ type: 'text' as const, text: value }],
}

/**
 * Register model-facing memory search, save, and forget tools.
 * @param store - durable memory store.
 * @returns tool definitions ready for the scoped tool registry.
 */
export function createMemoryTools(store: LocalMemoryStore): ToolDefinition[] {
  const searchTool = defineTool({
    name: 'memory_search',
    description: 'Search durable local memory: saved facts, user preferences, reusable procedures/skills, and summaries of earlier sessions. Uses lexical plus optional semantic recall.',
    parameters: {
      query: { type: 'string', required: true, description: 'Keywords describing what to recall.' },
      kind: { type: 'string', enum: ['fact', 'profile', 'procedure', 'episode'] as const, description: 'Optional memory kind filter.' },
      limit: { type: 'integer', description: 'Maximum results (default 8, max 50).' },
    },
    output: MEMORY_TEXT_OUTPUT,
    guidance: {
      section: 'tool:memory',
      order: 'TOOL_JOBS',
      text: 'Use memory_search to recall earlier decisions, user preferences, and saved procedures/skills. Use memory_save only for durable facts, preferences, or reusable procedures the user wants kept across sessions; do not save transient task details. Saved procedure entries are reusable skills; follow matching steps. Use memory_forget to delete stale memory.',
      retirement: 'Memory tools are no longer available; do not claim to recall or save durable memory.',
    },
    async execute(args, exec) {
      const cwd = exec.agent?.session.header.cwd
      const entries = await store.search(args.query, {
        ...(args.kind === undefined ? {} : { kind: args.kind }),
        ...(cwd === undefined ? {} : { cwd }),
        ...(args.limit === undefined ? {} : { limit: args.limit }),
      })
      return store.formatEntries(entries)
    },
    presentCall: args => ({ card: 'generic', title: `memory_search ${compact(args.query, 60)}`, kind: 'search' }),
  })
  const saveTool = defineTool({
    name: 'memory_save',
    description: 'Save one durable local memory item that should persist across sessions: a fact, a user profile preference, or a reusable procedure/skill. Do not store transient task state or secrets.',
    parameters: {
      text: { type: 'string', required: true, description: 'Fact, preference, or procedure to remember.' },
      kind: { type: 'string', enum: ['fact', 'profile', 'procedure'] as const, description: 'Memory kind; defaults to fact.' },
      scope: { type: 'string', enum: ['user', 'project'] as const, description: 'user applies everywhere; project applies in this workspace; defaults to project for facts/procedures and user for profile.' },
      title: { type: 'string', description: 'Optional short label or skill trigger.' },
    },
    output: MEMORY_TEXT_OUTPUT,
    async execute(args, exec) {
      const kind = args.kind ?? 'fact'
      const scope = args.scope ?? (kind === 'profile' ? 'user' : 'project')
      const saved = await store.save({
        kind,
        scope,
        text: args.text,
        source: 'user',
        ...(args.title === undefined ? {} : { title: args.title }),
        ...(scope === 'project' && exec.agent?.session.header.cwd !== undefined ? { cwd: exec.agent.session.header.cwd } : {}),
        ...(exec.agent === undefined ? {} : { sourceSession: String(exec.agent.session.id) }),
      })
      return `Saved memory #${saved.id} [${saved.kind}/${saved.scope}].`
    },
    presentCall: args => ({ card: 'generic', title: `memory_save ${compact(args.text, 60)}` }),
  })
  const forgetTool = defineTool({
    name: 'memory_forget',
    description: 'Delete one saved memory item by its numeric id when it is stale or the user asks to forget it.',
    parameters: {
      id: { type: 'integer', required: true, description: 'Memory id shown by memory_search.' },
    },
    output: MEMORY_TEXT_OUTPUT,
    async execute(args) {
      const removed = await store.forget(args.id)
      return removed ? `Forgot memory #${args.id}.` : `Memory #${args.id} was not found.`
    },
    presentCall: args => ({ card: 'generic', title: `memory_forget #${args.id}` }),
  })
  return [searchTool, saveTool, forgetTool]
}
