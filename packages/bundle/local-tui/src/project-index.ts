/**
 * Local project RAG index for Mice: incrementally indexes workspace text/docs
 * into per-workspace SQLite FTS5 databases and returns ranked chunks with
 * workspace-relative paths and line ranges. Optional embeddings are used only
 * when an installed local embedding provider is configured; no downloads.
 * @module @mice-ai/mice-local-tui/project-index
 */

import { createHash } from 'node:crypto'
import { mkdir, readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import type { DatabaseSync, SQLOutputValue } from 'node:sqlite'
import { defineTool, type ToolDefinition } from '@mice-ai/mice-tools'
import {
  cosineSimilarity,
  decodeVector,
  encodeVector,
  type EmbeddingProvider,
} from './embedding.ts'
import { collectWorkspaceFiles, looksLikeWorkspaceText } from './workspace-files.ts'

/** One indexed line-range chunk returned from a search. */
export interface ProjectSearchHit {
  /** Workspace-relative file path with forward slashes. */
  readonly path: string
  /** First line of the chunk, one-based inclusive. */
  readonly startLine: number
  /** Last line of the chunk, one-based inclusive. */
  readonly endLine: number
  /** Matched snippet with highlight markers stripped when rendered. */
  readonly snippet: string
  /** Combined relevance score. */
  readonly score: number
}

/** Options for {@link ProjectIndex}. */
export interface ProjectIndexOptions {
  /** Optional local embedding provider; absent leaves FTS5-only search. */
  readonly embedding?: EmbeddingProvider | undefined
  /** Maximum file bytes indexed per file; defaults to 512 KiB. */
  readonly maxFileBytes?: number | undefined
  /** Maximum files visited per sync; defaults to 4000. */
  readonly maxFiles?: number | undefined
}

const CHUNK_LINES = 60
const CHUNK_CHARS = 2600

interface FileRow {
  path: string
  mtime_ms: number
  size: number
}

interface ChunkRow {
  id: number
  path: string
  start_line: number
  end_line: number
  text: string
  embedding: Uint8Array | null
  score?: number
  lexical?: number
  similarity?: number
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

function ftsQuery(query: string): string {
  const terms = query.trim().split(/\s+/u).map(term => term.replace(/["'()*^:]/gu, '')).filter(term => term.length >= 2)
  if (terms.length === 0) return ''
  return [...new Set(terms)].slice(0, 12).map(term => `"${term}"`).join(' OR ')
}

function asBlob(value: unknown): Uint8Array | null {
  return value instanceof Uint8Array ? value : null
}

function coerceFile(value: Record<string, SQLOutputValue> | undefined): FileRow | undefined {
  if (value === undefined) return undefined
  return { path: String(value.path), mtime_ms: Number(value.mtime_ms), size: Number(value.size) }
}

function coerceChunk(value: Record<string, SQLOutputValue>): ChunkRow {
  return {
    id: Number(value.id),
    path: String(value.path),
    start_line: Number(value.start_line),
    end_line: Number(value.end_line),
    text: String(value.text),
    embedding: asBlob(value.embedding),
    ...(value.rank === undefined || value.rank === null ? {} : { lexical: Math.max(0, -Number(value.rank)) }),
  }
}

function chunkFile(text: string): Array<{ startLine: number; endLine: number; text: string }> {
  const normalized = text.replace(/\r\n?/gu, '\n')
  const lines = (normalized.endsWith('\n') ? normalized.slice(0, -1) : normalized).split('\n')
  const chunks: Array<{ startLine: number; endLine: number; text: string }> = []
  let start = 0
  while (start < lines.length) {
    let end = Math.min(lines.length, start + CHUNK_LINES)
    let chunk = lines.slice(start, end).join('\n')
    while (chunk.length > CHUNK_CHARS && end > start + 1) {
      end -= 1
      chunk = lines.slice(start, end).join('\n')
    }
    if (chunk.trim() !== '') chunks.push({ startLine: start + 1, endLine: end, text: chunk })
    if (end <= start) end = start + 1
    start = end
  }
  return chunks
}

function renderHit(hit: ProjectSearchHit): string {
  const normalized = hit.snippet.replace(/\[[^\]]*\]/gu, ' ').replace(/\s+/gu, ' ').trim()
  const snippet = normalized.length > 320 ? `${normalized.slice(0, 319)}…` : normalized
  return `- ${hit.path}:${String(hit.startLine)}-${String(hit.endLine)} (score ${hit.score.toFixed(3)}) ${snippet}`
}

/**
 * Incremental per-workspace SQLite FTS5 index with optional local embeddings.
 */
export class ProjectIndex {
  private readonly embedding: EmbeddingProvider | undefined
  private readonly maxFileBytes: number
  private readonly maxFiles: number

  constructor(private readonly rootDirectory: string, options: ProjectIndexOptions = {}) {
    this.embedding = options.embedding
    this.maxFileBytes = options.maxFileBytes ?? 512 * 1024
    this.maxFiles = options.maxFiles ?? 4000
  }

  private databasePath(cwd: string): string {
    const hash = createHash('sha256').update(resolve(cwd)).digest('hex').slice(0, 20)
    return join(this.rootDirectory, `${hash}.db`)
  }

  private async open(cwd: string): Promise<DatabaseSync> {
    const path = this.databasePath(cwd)
    await mkdir(dirname(path), { recursive: true, mode: 0o700 })
    installSqliteWarningGuard()
    const { DatabaseSync: Database } = await import('node:sqlite')
    const db = new Database(path)
    db.exec(`
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS project_files (
        path TEXT PRIMARY KEY,
        mtime_ms REAL NOT NULL,
        size INTEGER NOT NULL,
        indexed_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS project_chunks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        path TEXT NOT NULL,
        start_line INTEGER NOT NULL,
        end_line INTEGER NOT NULL,
        text TEXT NOT NULL,
        embedding BLOB
      );
      CREATE INDEX IF NOT EXISTS project_chunks_path_idx ON project_chunks(path);
      CREATE VIRTUAL TABLE IF NOT EXISTS project_chunks_fts USING fts5(path, text, tokenize = 'unicode61');
    `)
    return db
  }

  private async close(db: DatabaseSync): Promise<void> {
    try {
      db.close()
    } catch (_alreadyClosed) {
      // Closing an already-closed SQLite handle is harmless cleanup.
    }
  }

  private async embeddingsFor(texts: readonly string[]): Promise<Array<Uint8Array | undefined>> {
    const provider = this.embedding
    if (provider === undefined || !provider.available || texts.length === 0) return texts.map(() => undefined)
    try {
      const vectors = await provider.embed(texts)
      return texts.map((_text, index) => {
        const vector = vectors[index]
        return vector === undefined ? undefined : encodeVector(vector)
      })
    } catch (_embeddingUnavailable) {
      return texts.map(() => undefined)
    }
  }

  private async queryVector(query: string): Promise<Float32Array | undefined> {
    const provider = this.embedding
    if (provider === undefined || !provider.available) return undefined
    try {
      const [vector] = await provider.embed([query])
      return vector
    } catch (_queryEmbeddingFailed) {
      return undefined
    }
  }

  private async sync(db: DatabaseSync, cwd: string): Promise<void> {
    const files = await collectWorkspaceFiles(cwd, { maxFileBytes: this.maxFileBytes, maxFiles: this.maxFiles })
    const currentPaths = new Set(files.map(file => file.relative))
    const stored = db.prepare('SELECT path, mtime_ms, size FROM project_files').all() as Array<Record<string, SQLOutputValue>>
    for (const row of stored) {
      const file = coerceFile(row)
      if (file === undefined || currentPaths.has(file.path)) continue
      db.prepare('DELETE FROM project_files WHERE path = ?').run(file.path)
      const ids = db.prepare('SELECT id FROM project_chunks WHERE path = ?').all(file.path) as Array<{ id: number }>
      for (const id of ids) db.prepare('DELETE FROM project_chunks_fts WHERE rowid = ?').run(id.id)
      db.prepare('DELETE FROM project_chunks WHERE path = ?').run(file.path)
    }
    const now = Date.now()
    for (const file of files) {
      const existing = coerceFile(db.prepare('SELECT path, mtime_ms, size FROM project_files WHERE path = ?').get(file.relative))
      if (existing !== undefined && existing.mtime_ms === file.mtimeMs && existing.size === file.size) continue
      let content: string
      try {
        content = await readFile(file.absolute, 'utf8')
      } catch (_unreadableFile) {
        continue
      }
      if (!looksLikeWorkspaceText(file.relative, content)) continue
      const oldIds = db.prepare('SELECT id FROM project_chunks WHERE path = ?').all(file.relative) as Array<{ id: number }>
      for (const id of oldIds) db.prepare('DELETE FROM project_chunks_fts WHERE rowid = ?').run(id.id)
      db.prepare('DELETE FROM project_chunks WHERE path = ?').run(file.relative)
      const chunks = chunkFile(content)
      const embeddings = await this.embeddingsFor(chunks.map(chunk => `${file.relative}\n${chunk.text}`))
      for (const [index, chunk] of chunks.entries()) {
        const result = db.prepare(
          'INSERT INTO project_chunks(path, start_line, end_line, text, embedding) VALUES (?, ?, ?, ?, ?)',
        ).run(file.relative, chunk.startLine, chunk.endLine, chunk.text, embeddings[index] ?? null)
        db.prepare('INSERT INTO project_chunks_fts(rowid, path, text) VALUES (?, ?, ?)')
          .run(Number(result.lastInsertRowid), file.relative, chunk.text)
      }
      db.prepare(`
        INSERT INTO project_files(path, mtime_ms, size, indexed_at) VALUES (?, ?, ?, ?)
        ON CONFLICT(path) DO UPDATE SET mtime_ms = excluded.mtime_ms, size = excluded.size, indexed_at = excluded.indexed_at
      `).run(file.relative, file.mtimeMs, file.size, now)
    }
  }

  /**
   * Refresh changed workspace files and search ranked chunks.
   * @param query - natural-language or symbol query.
   * @param cwd - workspace directory to index/search.
   * @param options - result limit (default 6, max 20).
   * @returns ranked hits with workspace-relative paths and one-based line ranges.
   */
  async search(query: string, cwd: string, options: { limit?: number | undefined } = {}): Promise<ProjectSearchHit[]> {
    const limit = Math.min(20, Math.max(1, options.limit ?? 6))
    const db = await this.open(cwd)
    try {
      await this.sync(db, cwd)
      const trimmed = query.trim()
      if (trimmed === '') return []
      const match = ftsQuery(trimmed)
      const queryVector = await this.queryVector(trimmed)
      const candidates = new Map<number, ChunkRow>()
      if (match !== '') {
        const rows = db.prepare(`
          SELECT c.id, c.path, c.start_line, c.end_line, c.text, c.embedding, bm25(project_chunks_fts, 1.0, 2.0) AS rank
          FROM project_chunks_fts JOIN project_chunks c ON c.id = project_chunks_fts.rowid
          WHERE project_chunks_fts MATCH ?
          ORDER BY rank LIMIT ?
        `).all(match, limit * 6) as Array<Record<string, SQLOutputValue>>
        for (const row of rows) candidates.set(Number(row.id), coerceChunk(row))
      }
      if (queryVector !== undefined) {
        const rows = db.prepare('SELECT id, path, start_line, end_line, text, embedding FROM project_chunks WHERE embedding IS NOT NULL LIMIT 1000')
          .all() as Array<Record<string, SQLOutputValue>>
        for (const row of rows) {
          const chunk = coerceChunk(row)
          if (chunk.embedding === null) continue
          const similarity = cosineSimilarity(queryVector, decodeVector(chunk.embedding))
          if (similarity < 0.2 && !candidates.has(chunk.id)) continue
          const existing = candidates.get(chunk.id)
          if (existing === undefined) candidates.set(chunk.id, { ...chunk, similarity })
          else existing.similarity = similarity
        }
      }
      const scored = [...candidates.values()].map((chunk) => {
        let score: number
        if (chunk.lexical !== undefined && chunk.similarity !== undefined) {
          score = Math.min(1, chunk.lexical / 4) * 0.55 + Math.max(0, chunk.similarity) * 0.45
        } else if (chunk.similarity !== undefined) score = Math.max(0, chunk.similarity)
        else score = chunk.lexical ?? 0
        return { chunk, score }
      }).sort((left, right) => right.score - left.score
        || left.chunk.path.localeCompare(right.chunk.path)
        || left.chunk.start_line - right.chunk.start_line)
      return scored.slice(0, limit).map(({ chunk, score }) => ({
        path: chunk.path,
        startLine: chunk.start_line,
        endLine: chunk.end_line,
        snippet: chunk.text,
        score,
      }))
    } finally {
      await this.close(db)
    }
  }
}

/**
 * Register the model-facing `project_search` tool over a project index.
 * @param index - workspace index service.
 * @returns tool definition for the scoped registry.
 */
export function createProjectIndexTool(index: ProjectIndex): ToolDefinition {
  const EMPTY = 'No matching indexed workspace chunks were found. Try different keywords or use grep/glob/read.'
  return defineTool({
    name: 'project_search',
    description: 'Search a local SQLite FTS5 index of workspace source and docs. Returns ranked chunks with workspace-relative file paths and line ranges for grounded citation. Optional local embeddings are used only when installed; no network or downloads.',
    parameters: {
      query: { type: 'string', required: true, description: 'Keywords, symbol names, or a question describing what to find in the current workspace.' },
      limit: { type: 'integer', description: 'Maximum chunks to return (default 6, max 20).' },
    },
    output: {
      schema: { type: 'string' as const },
      render: (_args: unknown, value: string) => [{ type: 'text' as const, text: value }],
    },
    guidance: {
      section: 'tool:project-index',
      order: 'TOOL_JOBS',
      text: 'Use project_search to find ranked workspace chunks with file paths and line ranges before answering questions about local code or docs; cite path:line-range and read the matched file before making precise claims.',
      retirement: 'The local project index is unavailable; use grep/glob/read instead.',
    },
    async execute(args, exec) {
      const cwd = exec.agent?.session.header.cwd ?? process.cwd()
      const hits = await index.search(args.query, cwd, args.limit === undefined ? {} : { limit: args.limit })
      if (hits.length === 0) return EMPTY
      return `Found ${String(hits.length)} workspace chunk${hits.length === 1 ? '' : 's'} (cite path:line-range):\n${hits.map(renderHit).join('\n')}`
    },
    presentCall: args => ({ card: 'generic', title: `project_search ${args.query.slice(0, 60)}`, kind: 'search' }),
  })
}
