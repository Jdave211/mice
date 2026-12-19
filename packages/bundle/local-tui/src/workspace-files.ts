/**
 * Shared workspace file discovery for Mice's local indexes. Skips VCS,
 * dependency, generated, and binary paths while enforcing file-count and
 * per-file byte caps so scanning stays bounded for small local models.
 * @module @mice-ai/mice-local-tui/workspace-files
 */

import { readdir, stat } from 'node:fs/promises'
import { basename, extname, join, relative } from 'node:path'

/** Directory names never traversed by workspace indexes or maps. */
export const WORKSPACE_SKIP_DIRS: ReadonlySet<string> = new Set([
  '.git', '.hg', '.svn', 'node_modules', 'dist', 'build', 'out', 'coverage', '.next', '.nuxt',
  '.cache', '.turbo', '.venv', 'venv', 'env', '__pycache__', 'target', '.idea', '.vscode',
  '.preview', 'vendor', 'tmp', 'temp',
])

/** Lockfiles and generated metadata ignored even when their extension looks textual. */
export const WORKSPACE_SKIP_FILES: ReadonlySet<string> = new Set([
  'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lockb', 'bun.lock', 'Cargo.lock',
  'poetry.lock', 'composer.lock', 'Gemfile.lock', '.DS_Store',
])

/** Extensions indexed as UTF-8 workspace text. */
export const WORKSPACE_TEXT_EXTENSIONS: ReadonlySet<string> = new Set([
  '', '.md', '.mdx', '.txt', '.rst', '.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs',
  '.json', '.jsonc', '.yaml', '.yml', '.toml', '.ini', '.cfg', '.conf', '.env', '.css', '.scss',
  '.sass', '.less', '.html', '.htm', '.xml', '.svg', '.vue', '.svelte', '.astro', '.py', '.rb',
  '.go', '.rs', '.java', '.kt', '.kts', '.swift', '.c', '.cc', '.cpp', '.cxx', '.h', '.hpp', '.cs',
  '.php', '.scala', '.lua', '.dart', '.sh', '.bash', '.zsh', '.fish', '.sql', '.graphql', '.gql',
  '.proto', '.csv', '.tsv', '.tex', '.dockerfile', '.make', '.mk',
])

/** Extensions treated as binary and excluded from text scanning. */
export const WORKSPACE_BINARY_EXTENSIONS: ReadonlySet<string> = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.ico', '.pdf', '.doc', '.docx', '.xls', '.xlsx',
  '.ppt', '.pptx', '.zip', '.gz', '.zst', '.tar', '.7z', '.rar', '.exe', '.dll', '.so', '.dylib',
  '.wasm', '.bin', '.mp3', '.mp4', '.mov', '.avi', '.wav', '.ogg', '.woff', '.woff2', '.ttf', '.otf',
  '.db', '.sqlite', '.sqlite3', '.class', '.jar', '.pyc', '.node',
])

/** One discovered workspace file with metadata and slash-normalized relative path. */
export interface WorkspaceFile {
  /** Absolute path on disk. */
  readonly absolute: string
  /** Workspace-relative path using forward slashes. */
  readonly relative: string
  /** Last modification time in epoch milliseconds. */
  readonly mtimeMs: number
  /** File size in bytes. */
  readonly size: number
}

/** Bounds and extension filters for {@link collectWorkspaceFiles}. */
export interface CollectWorkspaceFilesOptions {
  /** Maximum file bytes considered; defaults to 512 KiB. */
  readonly maxFileBytes?: number | undefined
  /** Maximum files collected; defaults to 4000. */
  readonly maxFiles?: number | undefined
  /** Extensions to accept in addition to the default text extension set. */
  readonly extraExtensions?: ReadonlySet<string> | undefined
}

/**
 * Decide whether a workspace file path and content are readable text.
 * @param path - workspace-relative path used for extension checks.
 * @param content - UTF-8 file content already read from disk.
 * @returns true when the path is not binary/ignored and content has no NUL byte.
 */
export function looksLikeWorkspaceText(path: string, content: string): boolean {
  const extension = extname(path).toLowerCase()
  if (WORKSPACE_BINARY_EXTENSIONS.has(extension)) return false
  if (WORKSPACE_SKIP_FILES.has(basename(path))) return false
  if (extension !== '' && !WORKSPACE_TEXT_EXTENSIONS.has(extension)) return false
  if (content.includes('\u0000')) return false
  return true
}

/**
 * Collect bounded text files under one workspace directory in deterministic order.
 * @param cwd - workspace root directory.
 * @param options - file-count, byte-size, and extension bounds.
 * @returns discovered files with absolute and workspace-relative paths.
 */
export async function collectWorkspaceFiles(
  cwd: string,
  options: CollectWorkspaceFilesOptions = {},
): Promise<WorkspaceFile[]> {
  const maxFileBytes = options.maxFileBytes ?? 512 * 1024
  const maxFiles = options.maxFiles ?? 4000
  const extra = options.extraExtensions
  const output: WorkspaceFile[] = []
  const queue: string[] = [cwd]
  while (queue.length > 0 && output.length < maxFiles) {
    const directory = queue.shift()
    if (directory === undefined) break
    let entries
    try {
      entries = await readdir(directory, { withFileTypes: true })
    } catch (_unreadableDirectory) {
      continue
    }
    entries.sort((left, right) => left.name.localeCompare(right.name))
    for (const entry of entries) {
      if (output.length >= maxFiles) break
      const absolute = join(directory, entry.name)
      if (entry.isDirectory()) {
        if (!WORKSPACE_SKIP_DIRS.has(entry.name) && !entry.name.startsWith('.git')) queue.push(absolute)
        continue
      }
      if (!entry.isFile()) continue
      if (WORKSPACE_SKIP_FILES.has(entry.name)) continue
      const extension = extname(entry.name).toLowerCase()
      if (WORKSPACE_BINARY_EXTENSIONS.has(extension)) continue
      if (extension !== '' && !WORKSPACE_TEXT_EXTENSIONS.has(extension) && !extra?.has(extension)) continue
      try {
        const info = await stat(absolute)
        if (!info.isFile() || info.size > maxFileBytes || info.size === 0) continue
        output.push({
          absolute,
          relative: relative(cwd, absolute).split('\\').join('/'),
          mtimeMs: info.mtimeMs,
          size: info.size,
        })
      } catch (_unreadableFile) {
        continue
      }
    }
  }
  return output
}
