/**
 * Safe, scoped cleanup for orphaned Ollama content-addressed blob files left
 * by failed model pulls. Only blobs not referenced by any manifest are
 * eligible, and an optional digest filter limits cleanup to one failed pull.
 * @module @mice-ai/mice-llm-ollama/ollama-blobs
 */

import { readdir, readFile, stat, unlink } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

/** Options for removing orphaned Ollama blob files. */
export interface OllamaBlobCleanupOptions {
  /** Ollama models directory; defaults to `OLLAMA_MODELS` or `~/.ollama/models`. */
  readonly modelsDir?: string
  /** Restrict cleanup to these `sha256:<hex>` digests, such as progress digests from one failed pull. */
  readonly digests?: ReadonlySet<string>
  /** Skip files modified more recently than this many milliseconds; defaults to 0. */
  readonly minAgeMs?: number
}

/** Result of one orphaned-blob cleanup pass. */
export interface OllamaBlobCleanupResult {
  /** Number of files removed. */
  readonly removedFiles: number
  /** Total bytes reclaimed from removed files. */
  readonly freedBytes: number
  /** Absolute paths removed during this pass. */
  readonly removedPaths: readonly string[]
}

function normalizeDigest(value: string): string | undefined {
  const normalized = value.trim().toLowerCase()
  return /^sha256:[0-9a-f]{64}$/u.test(normalized) ? normalized.replace(':', '-') : undefined
}

function collectDigests(value: unknown, used: Set<string>): void {
  if (typeof value === 'string') {
    const digest = normalizeDigest(value)
    if (digest !== undefined) used.add(digest)
    return
  }
  if (Array.isArray(value)) {
    for (const item of value) collectDigests(item, used)
    return
  }
  if (typeof value === 'object' && value !== null) {
    for (const item of Object.values(value)) collectDigests(item, used)
  }
}

async function collectManifestFiles(directory: string, files: string[]): Promise<void> {
  const entries = await readdir(directory, { withFileTypes: true })
  for (const entry of entries) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) await collectManifestFiles(path, files)
    else if (entry.isFile()) files.push(path)
  }
}

async function referencedDigests(manifestsDir: string): Promise<Set<string> | undefined> {
  let files: string[]
  try {
    files = []
    await collectManifestFiles(manifestsDir, files)
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
  const used = new Set<string>()
  for (const file of files) {
    const payload: unknown = JSON.parse(await readFile(file, 'utf8'))
    collectDigests(payload, used)
  }
  return used
}

/**
 * Remove unreferenced Ollama blob and partial files. Returns without deleting
 * anything when the models directory has no manifests directory or when an
 * explicit digest filter contains no valid digests. Corrupt manifests abort
 * cleanup so referenced blobs are never treated as orphans.
 * @param options - models directory, digest filter, and age threshold.
 * @returns counts and paths of removed blobs.
 */
export async function cleanupOrphanedOllamaBlobs(
  options: OllamaBlobCleanupOptions = {},
): Promise<OllamaBlobCleanupResult> {
  const configured = options.modelsDir ?? process.env.OLLAMA_MODELS?.trim()
  const modelsDir = configured === undefined || configured === '' ? join(homedir(), '.ollama', 'models') : resolve(configured)
  const used = await referencedDigests(join(modelsDir, 'manifests'))
  if (used === undefined) return { removedFiles: 0, freedBytes: 0, removedPaths: [] }
  let filter: Set<string> | undefined
  if (options.digests !== undefined) {
    filter = new Set<string>()
    for (const digest of options.digests) {
      const normalized = normalizeDigest(digest)
      if (normalized !== undefined) filter.add(normalized)
    }
    if (filter.size === 0) return { removedFiles: 0, freedBytes: 0, removedPaths: [] }
  }
  const blobsDir = join(modelsDir, 'blobs')
  let names: string[]
  try {
    names = await readdir(blobsDir)
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { removedFiles: 0, freedBytes: 0, removedPaths: [] }
    throw error
  }
  const minAgeMs = options.minAgeMs ?? 0
  const cutoff = minAgeMs > 0 ? Date.now() - minAgeMs : undefined
  const removedPaths: string[] = []
  let freedBytes = 0
  for (const name of names) {
    const base = (name.split('-partial')[0] ?? name).toLowerCase()
    if (!/^sha256-[0-9a-f]{64}$/u.test(base)) continue
    if (used.has(base)) continue
    if (filter !== undefined && !filter.has(base)) continue
    const path = join(blobsDir, name)
    let info
    try {
      info = await stat(path)
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue
      throw error
    }
    if (!info.isFile() || (cutoff !== undefined && info.mtimeMs > cutoff)) continue
    await unlink(path)
    removedPaths.push(path)
    freedBytes += info.size
  }
  return { removedFiles: removedPaths.length, freedBytes, removedPaths }
}
