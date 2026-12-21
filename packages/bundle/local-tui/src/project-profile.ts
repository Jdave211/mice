/**
 * Bounded project parameter detection for Mice coding turns: counts source
 * languages from workspace paths and infers common test, build, lint, and
 * check commands from root manifests and a Makefile. Read-only and local-only;
 * no commands run here.
 * @module @mice-ai/mice-local-tui/project-profile
 */

import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'

/** One inferred project verification command. */
export interface ProjectCheck {
  /** Check category used for ordering and concise labels. */
  readonly kind: 'test' | 'build' | 'lint' | 'check'
  /** Shell command to run from the workspace root. */
  readonly command: string
  /** Manifest or convention that supplied the command. */
  readonly source: string
}

/** One observed source language and its file count. */
export interface ProjectLanguage {
  /** Display name such as TypeScript or Go. */
  readonly name: string
  /** Number of workspace source files with that language's extensions. */
  readonly files: number
}

/** Detected project languages, inferred checks, and visible root manifests. */
export interface ProjectProfile {
  /** Observed source languages ordered by file count, at most four. */
  readonly languages: readonly ProjectLanguage[]
  /** Inferred test, build, lint, and check commands in discovery order. */
  readonly checks: readonly ProjectCheck[]
  /** Root manifest names that were present and readable. */
  readonly manifests: readonly string[]
}

const EXTENSION_LANGUAGES: Readonly<Record<string, string>> = {
  '.ts': 'TypeScript',
  '.tsx': 'TypeScript',
  '.mts': 'TypeScript',
  '.cts': 'TypeScript',
  '.js': 'JavaScript',
  '.jsx': 'JavaScript',
  '.mjs': 'JavaScript',
  '.cjs': 'JavaScript',
  '.py': 'Python',
  '.go': 'Go',
  '.rs': 'Rust',
  '.rb': 'Ruby',
  '.java': 'Java',
  '.kt': 'Kotlin',
  '.kts': 'Kotlin',
  '.swift': 'Swift',
  '.c': 'C',
  '.h': 'C',
  '.cc': 'C++',
  '.cpp': 'C++',
  '.cxx': 'C++',
  '.hpp': 'C++',
  '.cs': 'C#',
  '.php': 'PHP',
  '.scala': 'Scala',
  '.lua': 'Lua',
  '.dart': 'Dart',
  '.sh': 'Shell',
  '.bash': 'Shell',
  '.zsh': 'Shell',
  '.fish': 'Shell',
}

const SCRIPT_PRIORITY = ['test', 'build', 'lint', 'typecheck', 'type-check', 'check', 'compile'] as const
const MAX_CHECKS = 6
const MAX_SCRIPT_CHECKS = 4

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

async function readText(path: string, maxBytes = 128 * 1024): Promise<string | undefined> {
  try {
    const content = await readFile(path, 'utf8')
    return content.length > maxBytes ? content.slice(0, maxBytes) : content
  } catch (_missingManifest) {
    return undefined
  }
}

function scriptKindOf(name: string): ProjectCheck['kind'] {
  const lower = name.toLowerCase()
  if (lower.includes('test')) return 'test'
  if (lower.includes('lint')) return 'lint'
  if (lower.includes('build')) return 'build'
  return 'check'
}

function packageManagerFor(cwd: string, manifest: Record<string, unknown>): string {
  const declared = manifest.packageManager
  if (typeof declared === 'string') {
    const name = declared.trim().split('@')[0]?.toLowerCase()
    if (name === 'pnpm' || name === 'yarn' || name === 'bun' || name === 'npm') return name
  }
  if (existsSync(join(cwd, 'pnpm-lock.yaml'))) return 'pnpm'
  if (existsSync(join(cwd, 'bun.lock')) || existsSync(join(cwd, 'bun.lockb'))) return 'bun'
  if (existsSync(join(cwd, 'yarn.lock'))) return 'yarn'
  return 'npm'
}

function scriptNames(scripts: Record<string, unknown>): string[] {
  const names = Object.entries(scripts)
    .filter((entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1].trim() !== '')
    .map(([name]) => name)
  const prioritized: string[] = []
  for (const preferred of SCRIPT_PRIORITY) {
    if (names.includes(preferred) && !prioritized.includes(preferred)) prioritized.push(preferred)
  }
  for (const name of names) {
    if (prioritized.length >= MAX_SCRIPT_CHECKS) break
    if (prioritized.includes(name)) continue
    if (/^(?:test|build|lint|typecheck|type-check|check|compile)(?::[\w-]+)?$/u.test(name)) prioritized.push(name)
  }
  return prioritized.slice(0, MAX_SCRIPT_CHECKS)
}

function makefileTargets(content: string): Set<string> {
  const targets = new Set<string>()
  for (const raw of content.split(/\r?\n/u)) {
    if (raw.trimStart().startsWith('#')) continue
    const match = /^([A-Za-z0-9_.-]+)\s*:(?!=)/u.exec(raw)
    if (match?.[1] !== undefined) targets.add(match[1])
  }
  return targets
}

function hasPytestConfig(manifest: string, content: string): boolean {
  if (manifest === 'pytest.ini') return true
  if (manifest === 'pyproject.toml') return /^\s*\[tool\.pytest(?:\.|\])/mu.test(content)
  if (manifest === 'setup.cfg') return /^\s*\[tool:pytest\]/mu.test(content)
  if (manifest === 'tox.ini') return /^\s*\[pytest\]/mu.test(content)
  return false
}

function isPythonTestPath(path: string): boolean {
  const lower = path.toLowerCase()
  if (!lower.endsWith('.py')) return false
  const segments = lower.split('/')
  const base = segments.at(-1) ?? ''
  return segments.slice(0, -1).some(segment => segment === 'test' || segment === 'tests')
    || base.startsWith('test_') || base.endsWith('_test.py')
}

async function pythonTestsUsePytest(cwd: string, paths: readonly string[]): Promise<boolean> {
  let read = 0
  for (const path of paths) {
    if (read >= 8) break
    if (!isPythonTestPath(path)) continue
    read += 1
    const content = await readText(join(cwd, path))
    if (content !== undefined && /\b(?:import\s+pytest\b|from\s+pytest\b)/u.test(content)) return true
  }
  return false
}

/**
 * Count source languages in a workspace file list.
 * @param paths - workspace-relative file paths.
 * @returns observed languages ordered by descending file count then name, at most four.
 */
export function summarizeLanguages(paths: readonly string[]): ProjectLanguage[] {
  const counts = new Map<string, number>()
  for (const path of paths) {
    const language = EXTENSION_LANGUAGES[extname(path).toLowerCase()]
    if (language === undefined) continue
    counts.set(language, (counts.get(language) ?? 0) + 1)
  }
  return [...counts.entries()]
    .map(([name, files]) => ({ name, files }))
    .sort((left, right) => right.files - left.files || left.name.localeCompare(right.name))
    .slice(0, 4)
}

/**
 * Infer project languages, common checks, and manifest names from one workspace.
 * @param cwd - workspace root directory.
 * @param paths - workspace-relative files already discovered by the repository map.
 * @returns the bounded project profile.
 */
export async function discoverProjectProfile(cwd: string, paths: readonly string[] = []): Promise<ProjectProfile> {
  const languages = summarizeLanguages(paths)
  const checks: ProjectCheck[] = []
  const manifests: string[] = []
  const seenCommands = new Set<string>()
  const addCheck = (kind: ProjectCheck['kind'], command: string, source: string): void => {
    if (checks.length >= MAX_CHECKS || seenCommands.has(command)) return
    seenCommands.add(command)
    checks.push({ kind, command, source })
  }

  const packageText = await readText(join(cwd, 'package.json'))
  if (packageText !== undefined) {
    manifests.push('package.json')
    let parsed: unknown
    try {
      parsed = JSON.parse(packageText)
    } catch (_invalidPackageJson) {
      parsed = undefined
    }
    if (isRecord(parsed) && isRecord(parsed.scripts)) {
      const manager = packageManagerFor(cwd, parsed)
      for (const name of scriptNames(parsed.scripts)) {
        addCheck(scriptKindOf(name), `${manager} run ${name}`, 'package.json scripts')
      }
    }
  }

  const goMod = await readText(join(cwd, 'go.mod'))
  if (goMod !== undefined) {
    manifests.push('go.mod')
    addCheck('test', 'go test ./...', 'go.mod')
    addCheck('build', 'go build ./...', 'go.mod')
  }

  const cargo = await readText(join(cwd, 'Cargo.toml'))
  if (cargo !== undefined) {
    manifests.push('Cargo.toml')
    addCheck('test', 'cargo test', 'Cargo.toml')
    addCheck('build', 'cargo check', 'Cargo.toml')
  }

  const pythonManifests = ['pyproject.toml', 'pytest.ini', 'tox.ini', 'setup.py', 'setup.cfg']
  let pythonManifest: string | undefined
  let pytestSource: string | undefined
  for (const name of pythonManifests) {
    const content = await readText(join(cwd, name))
    if (content === undefined) continue
    manifests.push(name)
    pythonManifest ??= name
    if (hasPytestConfig(name, content)) pytestSource ??= name
  }
  if (pythonManifest !== undefined || languages.some(language => language.name === 'Python')) {
    if (pytestSource !== undefined || await pythonTestsUsePytest(cwd, paths)) {
      addCheck('test', 'python3 -m pytest -q', pytestSource ?? 'python tests')
    } else {
      addCheck('test', 'python3 -m unittest', pythonManifest ?? 'python files')
    }
  }

  const makefile = await readText(join(cwd, 'Makefile')) ?? await readText(join(cwd, 'makefile'))
  if (makefile !== undefined) {
    manifests.push('Makefile')
    const targets = makefileTargets(makefile)
    for (const target of ['test', 'check', 'lint', 'build'] as const) {
      if (targets.has(target)) addCheck(target, `make ${target}`, 'Makefile')
    }
  }

  return { languages, checks, manifests }
}

/**
 * Render one bounded model-facing project profile line.
 * @param profile - detected languages, checks, and manifests.
 * @returns compact single-line profile, or an empty string when nothing was detected.
 */
export function formatProjectProfile(profile: ProjectProfile): string {
  const parts: string[] = []
  if (profile.languages.length > 0) {
    parts.push(`languages ${profile.languages.map(language => `${language.name} (${String(language.files)})`).join(', ')}`)
  }
  if (profile.checks.length > 0) {
    parts.push(`checks ${profile.checks.map(check => `${check.kind} \`${check.command}\``).join(', ')}`)
  }
  if (profile.manifests.length > 0 && profile.checks.length === 0) {
    parts.push(`manifests ${profile.manifests.join(', ')}; no standard test/build command detected, inspect scripts/tests`)
  }
  if (parts.length === 0) return ''
  return `Project profile: ${parts.join('; ')}.`.slice(0, 760)
}
