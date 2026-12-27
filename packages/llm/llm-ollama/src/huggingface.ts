/**
 * Hugging Face GGUF model resolution, hardware prechecks, and installation
 * through Ollama's `hf.co` pull support. Accepts model pages, direct GGUF
 * links, `hf.co` references, and optional `:quant` suffixes.
 * @module @mice-ai/mice-llm-ollama/huggingface
 */

import { statfsSync } from 'node:fs'
import { homedir, totalmem } from 'node:os'
import { basename } from 'node:path'
import { HarnessError } from '@mice-ai/mice-error'
import type { OllamaModelTag, OllamaPullProgress } from './client.ts'
import { cleanupOrphanedOllamaBlobs } from './ollama-blobs.ts'

/** Parsed Hugging Face model reference. */
export interface HuggingFaceModelRef {
  /** Normalized `owner/repo` repository id. */
  readonly repoId: string
  /** Git revision or branch; defaults to `main`. */
  readonly revision: string
  /** Requested GGUF path when the source was a direct file link. */
  readonly filePath?: string
  /** Requested repository subfolder from a `/tree/<revision>/<folder>` link. */
  readonly folder?: string
  /** Requested quantization tag from a `:quant` suffix or query parameter. */
  readonly quant?: string
}

/** Structured explanation for a string that is not a supported Hugging Face model link. */
export interface HuggingFaceSourceFailure {
  /** Failure class for CLI, TUI, and tool callers. */
  readonly code: 'HF_INVALID_SOURCE' | 'HF_NOT_MODEL' | 'HF_UNSUPPORTED_LINK'
  /** Actionable explanation naming the supported model-link forms. */
  readonly message: string
}

/** One selectable GGUF model file or split-GGUF shard group. */
export interface HuggingFaceGgufFile {
  /** Primary repository path, or the first shard for a split-GGUF group. */
  readonly path: string
  /** Every repository path belonging to this selectable entry. */
  readonly paths: readonly string[]
  /** Total download size across all repository paths, in bytes. */
  readonly sizeBytes: number
  /** Quantization label parsed from its filename when identifiable. */
  readonly quant?: string
  /** Stable tag accepted by Ollama, e.g. `Q4_K_M` or a full filename. */
  readonly tag: string
}

/** Additional repository GGUF file Ollama downloads with the selected model, such as an mmproj projector. */
export interface HuggingFaceCompanionFile {
  /** Repository path of the companion GGUF file. */
  readonly path: string
  /** File size in bytes when reported by the repository metadata. */
  readonly sizeBytes: number
}

/** Resolved repository GGUF choices. */
export interface HuggingFaceModelResolution {
  /** Parsed source reference. */
  readonly ref: HuggingFaceModelRef
  /** Selectable GGUF files or split groups, sorted by name. */
  readonly files: readonly HuggingFaceGgufFile[]
  /** Companion GGUF files downloaded automatically alongside any selected model. */
  readonly companions: readonly HuggingFaceCompanionFile[]
}

/** Hardware facts used by the Hugging Face precheck. */
export interface HuggingFaceHardware {
  /** Total physical RAM in gibibytes, rounded. */
  readonly ramGB: number
  /** Available disk space in decimal gigabytes, when known. */
  readonly freeDiskGB?: number | undefined
  /** Runtime platform name, for example `darwin`. */
  readonly platform?: string
  /** Runtime CPU architecture, for example `arm64`. */
  readonly arch?: string
}

/** RAM fit verdict for one Hugging Face GGUF file. */
export type HuggingFaceRamFit = 'comfortable' | 'tight' | 'too-large'

/** Rough generation-speed classes from active weight size. */
export type HuggingFaceSpeedLevel = 'fast' | 'moderate' | 'slow' | 'very-slow' | 'unlikely'

/** Estimated throughput class and explanatory note. */
export interface HuggingFaceSpeedEstimate {
  /** Coarse speed class; `unlikely` means the file exceeds RAM budget. */
  readonly level: HuggingFaceSpeedLevel
  /** Parsed active parameter count in billions, when the name exposes it. */
  readonly activeParametersB?: number
  /** Parsed total parameter count in billions, when the name exposes it. */
  readonly totalParametersB?: number
  /** Human-readable estimate and caveat. */
  readonly note: string
}

/** Hardware and disk precheck result for one selectable GGUF file. */
export interface HuggingFacePrecheck {
  /** Selected model file size in bytes. */
  readonly sizeBytes: number
  /** Selected model file size in decimal gigabytes. */
  readonly sizeGB: number
  /** Total download size in bytes, including automatically downloaded companion files. */
  readonly downloadSizeBytes: number
  /** Total download size in decimal gigabytes, including companion files. */
  readonly downloadSizeGB: number
  /** Total system RAM used for the fit verdict. */
  readonly ramGB: number
  /** Conservative minimum RAM in gibibytes. */
  readonly minRamGB: number
  /** RAM in gibibytes where the model should fit comfortably. */
  readonly comfortableRamGB: number
  /** RAM fit for this machine. */
  readonly ramFit: HuggingFaceRamFit
  /** Free disk space in decimal gigabytes when measurable. */
  readonly freeDiskGB?: number
  /** Conservative disk space requirement in decimal gigabytes. */
  readonly diskRequiredGB: number
  /** Whether enough disk space is available. */
  readonly diskFit: boolean
  /** Rough generation-speed estimate. */
  readonly speed: HuggingFaceSpeedEstimate
  /** Whether RAM and disk checks both allow a normal install. */
  readonly canRun: boolean
  /** Plain-language reasons why the precheck failed or warned. */
  readonly reasons: readonly string[]
}

/** One resolved, prechecked installation plan. */
export interface HuggingFaceInstallPlan {
  /** Original source string, trimmed. */
  readonly source: string
  /** Parsed source reference. */
  readonly ref: HuggingFaceModelRef
  /** Selected GGUF file or split group. */
  readonly file: HuggingFaceGgufFile
  /** Companion GGUF files downloaded automatically alongside the selected model. */
  readonly companions: readonly HuggingFaceCompanionFile[]
  /** Ollama model tag used by `/api/pull`. */
  readonly reference: string
  /** Precheck result for this machine. */
  readonly precheck: HuggingFacePrecheck
  /** Other selectable tags in the repository, for error guidance. */
  readonly availableTags: readonly string[]
}

/** Completed Hugging Face install result. */
export interface HuggingFaceInstallResult extends HuggingFaceInstallPlan {
  /** Exact installed Ollama model name reported by `/api/tags`. */
  readonly installedName: string
  /** Whether the model was already installed before this call. */
  readonly alreadyInstalled: boolean
}

/** Callback-based pull/list dependency used by install workflows. */
export interface HuggingFaceOllamaClient {
  /** Download one Ollama model reference while reporting progress records. */
  pull(model: string, onProgress: (progress: OllamaPullProgress) => void, signal?: AbortSignal): Promise<void>
  /** List installed Ollama model tags. */
  listTags(signal?: AbortSignal): Promise<readonly Pick<OllamaModelTag, 'name' | 'model'>[]>
}

/** Options controlling Hugging Face source parsing. */
export interface ParseHuggingFaceSourceOptions {
  /** Allow bare `owner/repo[:quant]` repository ids in addition to URLs and `hf.co` refs. */
  readonly allowBareRepo?: boolean
}

/** Options controlling Hugging Face resolution and installation. */
export interface HuggingFaceRequestOptions {
  /** Hugging Face base URL; defaults to `HF_ENDPOINT` or `https://huggingface.co`. */
  readonly endpoint?: string
  /** Optional bearer token for gated or private repositories. */
  readonly token?: string
  /** Inject a fetch implementation for tests. */
  readonly fetchImpl?: typeof fetch
  /** Cancellation signal forwarded to Hugging Face metadata requests. */
  readonly signal?: AbortSignal
}

/** Options controlling one Hugging Face installation. */
export interface HuggingFaceInstallOptions extends HuggingFaceRequestOptions {
  /** Explicit quantization tag or filename; overrides a source suffix. */
  readonly quant?: string
  /** Continue despite RAM or disk precheck failures. */
  readonly force?: boolean
  /** Hardware override; omitted probes local RAM and disk. */
  readonly hardware?: HuggingFaceHardware
  /** Disk path to probe for free space when hardware is omitted. */
  readonly diskPath?: string
  /** Cancellation signal forwarded to network and Ollama calls. */
  readonly signal?: AbortSignal
  /** Called after selection and precheck, before any model download starts. */
  readonly onPlan?: (plan: HuggingFaceInstallPlan) => void
  /** Called with Ollama download progress records. */
  readonly onProgress?: (progress: OllamaPullProgress) => void
}

interface TreeEntry {
  readonly path: string
  readonly size: number | undefined
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function normalizeSegment(value: string): string | undefined {
  const trimmed = value.trim()
  return /^[A-Za-z0-9._-]+$/u.test(trimmed) ? trimmed : undefined
}

function splitQuantSuffix(value: string): { readonly name: string; readonly quant?: string } {
  const colon = value.lastIndexOf(':')
  if (colon <= 0 || colon === value.length - 1) return { name: value }
  const quant = normalizeSegment(value.slice(colon + 1))
  if (quant === undefined) return { name: value }
  return { name: value.slice(0, colon), quant }
}

function parseRepoParts(owner: string, repo: string): { readonly repoId: string } | undefined {
  const normalizedOwner = normalizeSegment(owner)
  const normalizedRepo = normalizeSegment(repo)
  if (normalizedOwner === undefined || normalizedRepo === undefined) return undefined
  return { repoId: `${normalizedOwner}/${normalizedRepo}` }
}

const HUGGING_FACE_HOST = /^(?:www\.)?(?:huggingface\.co|hf\.co)$/iu
const NON_MODEL_ROUTES = new Set([
  'account', 'billing', 'blog', 'collections', 'datasets', 'docs', 'enterprise', 'join', 'login', 'logout',
  'models', 'new', 'notifications', 'organizations', 'papers', 'pricing', 'search', 'settings', 'spaces', 'tasks', 'terms',
])

/**
 * Whether text looks like a remote URL or bare Hugging Face host path rather
 * than a local model tag.
 * @param raw - candidate model source or tag.
 * @returns true for absolute URLs and `huggingface.co`/`hf.co` references.
 */
export function isLinkLikeSource(raw: string): boolean {
  const trimmed = raw.trim()
  return /^[a-z][a-z0-9+.-]*:\/\//iu.test(trimmed) || /^(?:www\.)?(?:huggingface\.co|hf\.co)(?:\/|$)/iu.test(trimmed)
}

function sourceUrl(raw: string, allowBareRepo: boolean): URL | undefined {
  const trimmed = raw.trim()
  if (trimmed === '') return undefined
  if (/^[a-z][a-z0-9+.-]*:\/\//iu.test(trimmed)) {
    try {
      return new URL(trimmed)
    } catch (_invalidUrl) {
      return undefined
    }
  }
  if (/^(?:www\.)?(?:huggingface\.co|hf\.co)(?:\/|$)/iu.test(trimmed)) {
    try {
      return new URL(`https://${trimmed}`)
    } catch (_invalidUrl) {
      return undefined
    }
  }
  if (!allowBareRepo) return undefined
  const parts = trimmed.replace(/\/+$/u, '').split('/')
  if (parts.length !== 2) return undefined
  try {
    return new URL(`https://huggingface.co/${trimmed.replace(/\/+$/u, '')}`)
  } catch (_invalidUrl) {
    return undefined
  }
}

function invalidSource(raw: string): HuggingFaceSourceFailure {
  return {
    code: 'HF_INVALID_SOURCE',
    message: `not a Hugging Face model source: "${raw.trim()}". Link to https://huggingface.co/<owner>/<repo>, hf.co/<owner>/<repo>, /tree/<revision>[/<folder>], or a .gguf file link.`,
  }
}

function nonModelRouteFailure(route: string): HuggingFaceSourceFailure {
  const guidance = 'link to a GGUF model repository instead: https://huggingface.co/<owner>/<repo>.'
  if (route === 'datasets') return { code: 'HF_NOT_MODEL', message: `Hugging Face dataset links are not supported; ${guidance}` }
  if (route === 'spaces') return { code: 'HF_NOT_MODEL', message: `Hugging Face Space links are not supported; ${guidance}` }
  if (route === 'models') return { code: 'HF_NOT_MODEL', message: `Hugging Face model listing links do not identify one repository; ${guidance}` }
  if (route === 'papers' || route === 'collections') {
    return { code: 'HF_NOT_MODEL', message: `Hugging Face ${route} links are not model repositories; ${guidance}` }
  }
  return { code: 'HF_NOT_MODEL', message: `Hugging Face /${route} links are not model repositories; ${guidance}` }
}

type HuggingFaceSourceInspection =
  | { readonly ref: HuggingFaceModelRef; readonly failure?: undefined }
  | { readonly ref?: undefined; readonly failure: HuggingFaceSourceFailure }

function inspectHuggingFaceSource(raw: string, options: ParseHuggingFaceSourceOptions = {}): HuggingFaceSourceInspection {
  const trimmed = raw.trim()
  const url = sourceUrl(trimmed, options.allowBareRepo === true)
  if (url === undefined || (url.protocol !== 'http:' && url.protocol !== 'https:') || !HUGGING_FACE_HOST.test(url.hostname)) {
    return { failure: invalidSource(raw) }
  }
  const segments: string[] = []
  for (const rawSegment of url.pathname.split('/').filter(segment => segment !== '')) {
    try {
      segments.push(decodeURIComponent(rawSegment))
    } catch (_invalidEncoding) {
      return { failure: { code: 'HF_UNSUPPORTED_LINK', message: `Hugging Face link contains invalid URL encoding: "${trimmed}".` } }
    }
  }
  const [owner, rawRepo, ...rest] = segments
  if (owner === undefined) {
    return { failure: { code: 'HF_NOT_MODEL', message: 'Hugging Face home page is not a model repository; link to https://huggingface.co/<owner>/<repo>.' } }
  }
  const route = owner.toLowerCase()
  if (NON_MODEL_ROUTES.has(route)) return { failure: nonModelRouteFailure(route) }
  if (rawRepo === undefined) {
    return { failure: { code: 'HF_NOT_MODEL', message: `Hugging Face profile link "${trimmed}" is not a model repository; link to https://huggingface.co/<owner>/<repo>.` } }
  }
  const quantFromQuery = url.searchParams.get('quant')?.trim()
  const queryQuant = quantFromQuery !== undefined && quantFromQuery !== '' ? normalizeSegment(quantFromQuery) : undefined
  const repoAndQuant = splitQuantSuffix(rawRepo)
  const repoPart = parseRepoParts(owner, repoAndQuant.name)
  if (repoPart === undefined) {
    return {
      failure: {
        code: 'HF_UNSUPPORTED_LINK',
        message: `Hugging Face link "${trimmed}" is not a valid model repository; owner and repository names may use letters, digits, ".", "_", and "-".`,
      },
    }
  }
  if (rest.length === 0) {
    const quant = queryQuant ?? repoAndQuant.quant
    return {
      ref: {
        repoId: repoPart.repoId,
        revision: 'main',
        ...(quant === undefined ? {} : { quant }),
      },
    }
  }
  const mode = rest[0]?.toLowerCase()
  const revision = rest[1]
  if (mode === 'tree') {
    if (revision === undefined || revision === '') {
      return { failure: { code: 'HF_UNSUPPORTED_LINK', message: `Hugging Face tree link "${trimmed}" must include a revision: /tree/<revision>[/<folder>].` } }
    }
    const folderParts = rest.slice(2).filter(part => part !== '')
    const folder = folderParts.length === 0 ? undefined : folderParts.join('/')
    const quant = queryQuant ?? repoAndQuant.quant
    return {
      ref: {
        repoId: repoPart.repoId,
        revision,
        ...(folder === undefined ? {} : { folder }),
        ...(quant === undefined ? {} : { quant }),
      },
    }
  }
  if (mode === 'blob' || mode === 'resolve') {
    if (revision === undefined || revision === '') {
      return { failure: { code: 'HF_UNSUPPORTED_LINK', message: `Hugging Face file link "${trimmed}" must include a revision and GGUF path: /${mode}/<revision>/<file.gguf>.` } }
    }
    const fileParts = rest.slice(2).filter(part => part !== '')
    if (fileParts.length === 0) {
      return { failure: { code: 'HF_UNSUPPORTED_LINK', message: `Hugging Face file link "${trimmed}" must include a GGUF file path: /${mode}/<revision>/<file.gguf>.` } }
    }
    const filePath = fileParts.join('/')
    const quant = queryQuant ?? repoAndQuant.quant ?? quantFromFilename(filePath)
    return {
      ref: {
        repoId: repoPart.repoId,
        revision,
        filePath,
        ...(quant === undefined ? {} : { quant }),
      },
    }
  }
  return {
    failure: {
      code: 'HF_UNSUPPORTED_LINK',
      message: `unsupported Hugging Face link "${trimmed}"; use a model page, /tree/<revision>[/<folder>], /blob/<revision>/<file.gguf>, or /resolve/<revision>/<file.gguf>.`,
    },
  }
}

/**
 * Parse a Hugging Face model page, `/tree/` repository/folder link, direct
 * `/blob/` or `/resolve/` GGUF link, `hf.co` reference, or optional bare
 * `owner/repo[:quant]` source.
 * @param raw - source text from a CLI argument or tool call.
 * @param options - source parsing options.
 * @returns parsed model reference, or `undefined` when the text is not a supported Hugging Face model source.
 */
export function parseHuggingFaceSource(raw: string, options: ParseHuggingFaceSourceOptions = {}): HuggingFaceModelRef | undefined {
  const inspected = inspectHuggingFaceSource(raw, options)
  return inspected.ref
}

/**
 * Explain why source text is not a supported Hugging Face model link.
 * @param raw - source text from a CLI argument or tool call.
 * @param options - source parsing options.
 * @returns structured failure when the text is invalid or not a model link; `undefined` for valid model sources.
 */
export function diagnoseHuggingFaceSource(
  raw: string,
  options: ParseHuggingFaceSourceOptions = {},
): HuggingFaceSourceFailure | undefined {
  const inspected = inspectHuggingFaceSource(raw, options)
  return inspected.ref === undefined ? inspected.failure : undefined
}

/**
 * Format a byte count as decimal GB/MB for terminal output.
 * @param bytes - byte count.
 * @returns compact human-readable size.
 */
export function formatHuggingFaceBytes(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`
  if (bytes >= 1e6) return `${Math.round(bytes / 1e6)} MB`
  return `${Math.round(bytes / 1e3)} KB`
}

function quantFromFilename(path: string): string | undefined {
  const name = basename(path).replace(/\.gguf$/iu, '').replace(/-\d{5}-of-\d{5}$/iu, '')
  const matches = [...name.matchAll(/(?:^|[-._])(I?Q\d(?:_[A-Z0-9]+)*|BF16|F16|F32|FP16|FP32|MXFP4)(?=$|[-._])/giu)]
  const last = matches.at(-1)?.[1]
  return last
}

function optionTag(file: { readonly quant?: string | undefined; readonly path: string }): string {
  return file.quant ?? basename(file.path)
}

function optionTags(files: readonly HuggingFaceGgufFile[]): string[] {
  return [...new Set(files.map(optionTag))]
}

function splitShard(path: string): { readonly base: string; readonly index: number; readonly total: number } | undefined {
  const match = /^(.*)-(\d{5})-of-(\d{5})\.gguf$/iu.exec(path)
  if (match === null) return undefined
  const base = match[1]
  const index = Number(match[2])
  const total = Number(match[3])
  if (base === undefined || !Number.isInteger(index) || !Number.isInteger(total) || index < 1 || total < 1) return undefined
  return { base, index, total }
}

function buildGgufFiles(entries: readonly TreeEntry[]): HuggingFaceGgufFile[] {
  interface Group {
    readonly primaryPath: string
    readonly plain: boolean
    readonly parts: Array<{ path: string; index: number }>
    readonly total: number
    size: number
  }
  const groups = new Map<string, Group>()
  for (const entry of entries) {
    if (!/\.gguf$/iu.test(entry.path)) continue
    const name = basename(entry.path).toLowerCase()
    if (name.includes('mmproj')) continue
    const shard = splitShard(entry.path)
    if (shard !== undefined && shard.index > shard.total) {
      throw new HarnessError(
        `Hugging Face split GGUF "${entry.path}" is invalid: shard ${shard.index} exceeds total ${shard.total}.`,
        'HF_INCOMPLETE_SHARDS',
      )
    }
    const key = shard === undefined ? entry.path : shard.base
    let group = groups.get(key)
    if (group === undefined) {
      group = {
        primaryPath: shard === undefined
          ? entry.path
          : `${shard.base}-00001-of-${String(shard.total).padStart(5, '0')}.gguf`,
        plain: shard === undefined,
        parts: [],
        size: 0,
        total: shard === undefined ? 0 : shard.total,
      }
      groups.set(key, group)
    }
    if (shard !== undefined && !group.plain) {
      if (group.total !== shard.total) {
        throw new HarnessError(
          `Hugging Face split GGUF "${entry.path}" is inconsistent: expected ${group.total} shards but found a file declaring ${shard.total}.`,
          'HF_INCOMPLETE_SHARDS',
        )
      }
      if (group.parts.some(part => part.index === shard.index)) {
        throw new HarnessError(
          `Hugging Face split GGUF "${entry.path}" is duplicated: shard ${shard.index} of ${shard.total} appears more than once.`,
          'HF_INCOMPLETE_SHARDS',
        )
      }
      group.parts.push({ path: entry.path, index: shard.index })
    }
    group.size += entry.size ?? 0
  }

  const files: HuggingFaceGgufFile[] = []
  for (const group of groups.values()) {
    let orderedPaths: string[]
    if (group.plain) {
      orderedPaths = [group.primaryPath]
    } else {
      const parts = [...group.parts].sort((left, right) => left.index - right.index)
      if (parts.length !== group.total) {
        throw new HarnessError(
          `Hugging Face split GGUF "${group.primaryPath}" is incomplete: expected shards 1-${group.total}, found ${parts.length}. Link to a complete split model or choose another quantization.`,
          'HF_INCOMPLETE_SHARDS',
        )
      }
      orderedPaths = parts.map(part => part.path)
    }
    const quant = quantFromFilename(group.primaryPath)
    files.push({
      path: group.primaryPath,
      paths: orderedPaths,
      sizeBytes: group.size,
      ...(quant === undefined ? {} : { quant }),
      tag: optionTag({ quant, path: group.primaryPath }),
    })
  }
  return files.sort((left, right) => left.path.localeCompare(right.path))
}

function buildCompanionFiles(entries: readonly TreeEntry[]): HuggingFaceCompanionFile[] {
  return entries
    .filter((entry) => {
      const name = basename(entry.path).toLowerCase()
      return /\.gguf$/iu.test(entry.path) && name.includes('mmproj')
    })
    .map(entry => ({ path: entry.path, sizeBytes: entry.size ?? 0 }))
    .sort((left, right) => left.path.localeCompare(right.path))
}

function endpointFor(options: HuggingFaceRequestOptions): string {
  const raw = options.endpoint ?? process.env.HF_ENDPOINT ?? 'https://huggingface.co'
  return raw.replace(/\/+$/u, '')
}

function tokenFor(options: HuggingFaceRequestOptions): string | undefined {
  const value = options.token ?? process.env.HF_TOKEN ?? process.env.HUGGING_FACE_HUB_TOKEN
  return value === undefined || value.trim() === '' ? undefined : value.trim()
}

function authHeaders(options: HuggingFaceRequestOptions): Record<string, string> {
  const token = tokenFor(options)
  const headers: Record<string, string> = { accept: 'application/json' }
  if (token !== undefined) headers.authorization = `Bearer ${token}`
  return headers
}

const UNSUPPORTED_PIPELINES = new Set([
  'text-to-image', 'image-to-image', 'image-to-video', 'text-to-video', 'video-to-video',
  'unconditional-image-generation', 'image-editing', 'image-to-3d', 'text-to-3d',
  'text-to-speech', 'text-to-audio', 'audio-to-audio', 'image-to-audio', 'text-to-music',
])

/**
 * Read Hugging Face model metadata and reject repositories whose declared task
 * is image, video, or audio generation rather than an Ollama-runnable chat or
 * vision-language model. Metadata lookup is best-effort so an unreachable or
 * older metadata endpoint does not block otherwise valid GGUF resolution.
 * @param fetchImpl - fetch implementation used for the metadata request.
 * @param endpoint - normalized Hugging Face endpoint.
 * @param ref - parsed repository reference.
 * @param options - authorization and cancellation options.
 * @returns an actionable refusal, or undefined when the repository is allowed or unknown.
 */
async function unsupportedModelReason(
  fetchImpl: typeof fetch,
  endpoint: string,
  ref: HuggingFaceModelRef,
  options: HuggingFaceRequestOptions,
): Promise<string | undefined> {
  const url = `${endpoint}/api/models/${ref.repoId}/revision/${encodeURIComponent(ref.revision)}`
  let response: Response
  try {
    response = await fetchImpl(url, { headers: authHeaders(options), signal: options.signal ?? null })
  } catch (error: unknown) {
    if (options.signal?.aborted === true) throw error
    return undefined
  }
  if (!response.ok) return undefined
  let payload: unknown
  try {
    payload = await response.json()
  } catch (_invalidMetadata) {
    return undefined
  }
  if (!isRecord(payload)) return undefined
  const pipeline = typeof payload.pipeline_tag === 'string' ? payload.pipeline_tag.trim().toLowerCase() : ''
  const library = typeof payload.library_name === 'string' ? payload.library_name.trim().toLowerCase() : ''
  const tags = Array.isArray(payload.tags)
    ? payload.tags.filter((tag): tag is string => typeof tag === 'string').map(tag => tag.toLowerCase())
    : []
  const diffusion = library === 'diffusers' || tags.includes('diffusers') || tags.includes('comfyui')
  if (!diffusion && !UNSUPPORTED_PIPELINES.has(pipeline)) return undefined
  const kind = pipeline !== '' ? pipeline : diffusion ? 'diffusion' : 'non-chat'
  const runtimeHint = diffusion || pipeline.includes('image') || pipeline.includes('video')
    ? 'Use ComfyUI or the model\'s own runtime instead; Mice installs GGUF chat and vision-language models that Ollama can run.'
    : 'Mice installs GGUF chat and vision-language models that Ollama can run.'
  return `Hugging Face repository ${ref.repoId} is a ${kind} model, not a chat/text-generation model that Ollama can run. ${runtimeHint}`
}

/**
 * Resolve a Hugging Face repository to its selectable GGUF files.
 * @param source - Hugging Face URL, `hf.co` reference, or parsed reference.
 * @param options - network options.
 * @returns parsed reference and sorted GGUF choices.
 * @throws HarnessError when the source is invalid, inaccessible, or contains no GGUF files.
 */
export async function resolveHuggingFaceModel(
  source: string | HuggingFaceModelRef,
  options: HuggingFaceRequestOptions = {},
): Promise<HuggingFaceModelResolution> {
  let ref: HuggingFaceModelRef
  if (typeof source === 'string') {
    const inspected = inspectHuggingFaceSource(source, { allowBareRepo: true })
    if (inspected.ref === undefined) throw new HarnessError(inspected.failure.message, inspected.failure.code)
    ref = inspected.ref
  } else {
    ref = source
  }
  const fetchImpl = options.fetchImpl ?? fetch
  const endpoint = endpointFor(options)
  const unsupported = await unsupportedModelReason(fetchImpl, endpoint, ref, options)
  if (unsupported !== undefined) throw new HarnessError(unsupported, 'HF_UNSUPPORTED_MODEL')
  const url = `${endpoint}/api/models/${ref.repoId}/tree/${encodeURIComponent(ref.revision)}?recursive=true&expand=false`
  let response: Response
  try {
    response = await fetchImpl(url, { headers: authHeaders(options), signal: options.signal ?? null })
  } catch (error: unknown) {
    throw new HarnessError(`could not reach Hugging Face: ${error instanceof Error ? error.message : String(error)}`, 'HF_NETWORK_ERROR', { cause: error })
  }
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new HarnessError(`Hugging Face denied access to ${ref.repoId} (HTTP ${response.status}). Accept the repository license on huggingface.co and set HF_TOKEN for gated or private models.`, 'HF_ACCESS_DENIED')
    }
    if (response.status === 404) {
      throw new HarnessError(`Hugging Face model ${ref.repoId} was not found at revision ${ref.revision}.`, 'HF_NOT_FOUND')
    }
    if (response.status === 429) {
      throw new HarnessError(`Hugging Face rate limited requests for ${ref.repoId} (HTTP 429). Retry shortly or set HF_TOKEN for a higher request limit.`, 'HF_RATE_LIMITED')
    }
    throw new HarnessError(`Hugging Face returned HTTP ${response.status} for ${ref.repoId}.`, 'HF_REQUEST_FAILED')
  }
  let payload: unknown
  try {
    payload = await response.json()
  } catch (error: unknown) {
    throw new HarnessError(`Hugging Face returned invalid JSON for ${ref.repoId}.`, 'HF_INVALID_RESPONSE', { cause: error })
  }
  if (!Array.isArray(payload)) {
    throw new HarnessError(`Hugging Face returned unexpected metadata for ${ref.repoId}.`, 'HF_INVALID_RESPONSE')
  }
  const entries: TreeEntry[] = []
  for (const item of payload) {
    if (!isRecord(item) || item.type !== 'file' || typeof item.path !== 'string') continue
    const directSize = typeof item.size === 'number' && Number.isFinite(item.size) ? item.size : undefined
    const lfs = isRecord(item.lfs) && typeof item.lfs.size === 'number' && Number.isFinite(item.lfs.size) ? item.lfs.size : undefined
    entries.push({ path: item.path, size: directSize ?? lfs })
  }
  const folder = ref.folder
  const scopedEntries = folder === undefined
    ? entries
    : entries.filter(entry => entry.path.startsWith(`${folder}/`))
  const files = buildGgufFiles(scopedEntries)
  const companions = buildCompanionFiles(entries)
  if (files.length === 0) {
    const projectorOnly = scopedEntries.some((entry) => {
      const name = basename(entry.path).toLowerCase()
      return /\.gguf$/iu.test(entry.path) && name.includes('mmproj')
    })
    if (projectorOnly) {
      throw new HarnessError(`Hugging Face repository ${ref.repoId} contains only projector (mmproj) GGUF files and no runnable model.`, 'HF_NO_GGUF')
    }
    if (ref.folder !== undefined) {
      throw new HarnessError(`Hugging Face repository ${ref.repoId} contains no GGUF files under "${ref.folder}" at revision ${ref.revision}.`, 'HF_NO_GGUF')
    }
    throw new HarnessError(`Hugging Face repository ${ref.repoId} contains no GGUF files.`, 'HF_NO_GGUF')
  }
  if (ref.filePath !== undefined) {
    const target = ref.filePath
    if (!files.some(file => file.paths.includes(target))) {
      if (!/\.gguf$/iu.test(target)) {
        throw new HarnessError(`Hugging Face file "${target}" is not a .gguf model file; link to a GGUF file or repository page.`, 'HF_FILE_NOT_FOUND')
      }
      if (companions.some(companion => companion.path === target)) {
        throw new HarnessError(`Hugging Face file "${target}" is a projector (mmproj) companion, not a runnable model; link to a model GGUF file.`, 'HF_FILE_NOT_FOUND')
      }
      if (ref.folder !== undefined && entries.some(entry => entry.path === target)) {
        throw new HarnessError(`Hugging Face file "${target}" is outside the linked folder "${ref.folder}".`, 'HF_FILE_NOT_FOUND')
      }
    }
  }
  return { ref, files, companions }
}

const QUANT_PREFERENCE = ['Q4_K_M', 'Q4_K_S', 'Q5_K_M', 'Q3_K_M', 'Q5_K_S', 'Q6_K', 'Q8_0', 'Q4_0', 'Q2_K'] as const

function preferenceRank(file: HuggingFaceGgufFile): number {
  const quant = file.quant?.toUpperCase()
  const index = QUANT_PREFERENCE.findIndex(preferred => preferred === quant)
  return index === -1 ? QUANT_PREFERENCE.length : index
}

function parseParameterCounts(repoId: string, filePath: string): { readonly activeB?: number; readonly totalB?: number } {
  const text = `${repoId.slice(repoId.lastIndexOf('/') + 1)} ${basename(filePath)}`
  const activeMatch = /(?:^|[-_.\s])A(\d+(?:\.\d+)?)B(?=$|[-_.\s])/iu.exec(text)
  const totalMatch = /(?:^|[-_.\s])(\d+(?:\.\d+)?)B(?=$|[-_.\s])/iu.exec(text)
  const parse = (match: RegExpExecArray | null): number | undefined => {
    if (match?.[1] === undefined) return undefined
    const value = Number(match[1])
    return Number.isFinite(value) && value > 0 ? value : undefined
  }
  const activeB = parse(activeMatch)
  const totalB = parse(totalMatch)
  return {
    ...(activeB === undefined ? {} : { activeB }),
    ...(totalB === undefined ? {} : { totalB }),
  }
}

function speedEstimate(
  sizeBytes: number,
  repoId: string,
  filePath: string,
  ramFit: HuggingFaceRamFit,
): HuggingFaceSpeedEstimate {
  const counts = parseParameterCounts(repoId, filePath)
  const sizeGB = sizeBytes / 1e9
  const ratio = counts.activeB !== undefined && counts.totalB !== undefined && counts.totalB > 0 && counts.activeB < counts.totalB
    ? counts.activeB / counts.totalB
    : 1
  const activeWeightGB = sizeGB * ratio
  const shared = {
    ...(counts.activeB === undefined ? {} : { activeParametersB: counts.activeB }),
    ...(counts.totalB === undefined ? {} : { totalParametersB: counts.totalB }),
  }
  if (ramFit === 'too-large') {
    return {
      ...shared,
      level: 'unlikely',
      note: 'exceeds the conservative RAM budget; it may fail to load or swap heavily',
    }
  }
  const caveat = 'rough estimate from active weight size; actual speed depends on GPU/backend and context'
  if (activeWeightGB <= 1.5) return { ...shared, level: 'fast', note: `roughly 20+ tokens/sec on Apple silicon or a supported GPU; ${caveat}` }
  if (activeWeightGB <= 4) return { ...shared, level: 'moderate', note: `roughly 8–20 tokens/sec on Apple silicon or a supported GPU; ${caveat}` }
  if (activeWeightGB <= 9) return { ...shared, level: 'slow', note: `roughly 3–8 tokens/sec; GPU offload recommended; ${caveat}` }
  return { ...shared, level: 'very-slow', note: `roughly 1–3 tokens/sec; expect memory pressure unless GPU offload helps; ${caveat}` }
}

/**
 * Probe local RAM and free disk space for prechecking a Hugging Face model.
 * @param diskPath - optional path on the target volume; defaults to `OLLAMA_MODELS`, then the user's home directory.
 * @returns hardware facts used by the precheck.
 */
export function probeHuggingFaceHardware(diskPath?: string): HuggingFaceHardware {
  const ramGB = Math.round(totalmem() / (1024 ** 3))
  let freeDiskGB: number | undefined
  try {
    const probe = diskPath ?? process.env.OLLAMA_MODELS ?? homedir()
    const stats = statfsSync(probe)
    freeDiskGB = Math.round(((stats.bavail * stats.bsize) / 1e9) * 10) / 10
  } catch (_unsupportedStatfs) {
    freeDiskGB = undefined
  }
  return {
    ramGB,
    ...(freeDiskGB === undefined ? {} : { freeDiskGB }),
    platform: process.platform,
    arch: process.arch,
  }
}

/**
 * Compute the RAM, disk, and rough speed precheck for one GGUF file.
 * @param file - selected GGUF file.
 * @param repoId - Hugging Face repository id, used for parameter-count hints.
 * @param hardware - total RAM and optional free disk space.
 * @param companionSizeBytes - total size of companion files Ollama downloads with the model.
 * @returns precheck verdict and reasons.
 */
export function precheckHuggingFaceModel(
  file: HuggingFaceGgufFile,
  repoId: string,
  hardware: HuggingFaceHardware,
  companionSizeBytes = 0,
): HuggingFacePrecheck {
  const sizeGB = file.sizeBytes / 1e9
  const downloadSizeBytes = file.sizeBytes + Math.max(0, companionSizeBytes)
  const downloadSizeGB = downloadSizeBytes / 1e9
  const minRamGB = Math.ceil(sizeGB) + 4
  const comfortableRamGB = Math.ceil(sizeGB) + 8
  const ramFit: HuggingFaceRamFit = hardware.ramGB < minRamGB
    ? 'too-large'
    : hardware.ramGB >= comfortableRamGB ? 'comfortable' : 'tight'
  const diskRequiredGB = Math.round((downloadSizeGB * 1.1 + 2) * 10) / 10
  const diskFit = hardware.freeDiskGB === undefined || hardware.freeDiskGB >= diskRequiredGB
  const speed = speedEstimate(file.sizeBytes, repoId, file.path, ramFit)
  const reasons: string[] = []
  if (ramFit === 'too-large') reasons.push(`needs about ${minRamGB} GB RAM; this machine has ${hardware.ramGB} GB`)
  if (!diskFit && hardware.freeDiskGB !== undefined) reasons.push(`needs about ${diskRequiredGB} GB free disk; ${hardware.freeDiskGB} GB available`)
  if (ramFit === 'tight') reasons.push(`tight RAM fit (comfortable at about ${comfortableRamGB} GB)`)
  return {
    sizeBytes: file.sizeBytes,
    sizeGB: Math.round(sizeGB * 10) / 10,
    downloadSizeBytes,
    downloadSizeGB: Math.round(downloadSizeGB * 10) / 10,
    ramGB: hardware.ramGB,
    minRamGB,
    comfortableRamGB,
    ramFit,
    ...(hardware.freeDiskGB === undefined ? {} : { freeDiskGB: hardware.freeDiskGB }),
    diskRequiredGB,
    diskFit,
    speed,
    canRun: ramFit !== 'too-large' && diskFit,
    reasons,
  }
}

function chooseFile(
  files: readonly HuggingFaceGgufFile[],
  ref: HuggingFaceModelRef,
  hardware: HuggingFaceHardware,
  companionSizeBytes: number,
  quant: string | undefined,
  force: boolean,
): HuggingFaceGgufFile {
  const availableTags = optionTags(files)
  if (ref.filePath !== undefined) {
    const wantedPath = ref.filePath.replace(/^\/+/u, '')
    const file = files.find(entry => entry.paths.includes(wantedPath))
    if (file === undefined) {
      throw new HarnessError(`Hugging Face file "${wantedPath}" was not found; available: ${availableTags.join(', ')}`, 'HF_FILE_NOT_FOUND')
    }
    return file
  }
  const requested = (quant ?? ref.quant)?.trim().toLowerCase()
  if (requested !== undefined && requested !== '') {
    const file = files.find(entry => entry.quant?.toLowerCase() === requested
      || entry.tag.toLowerCase() === requested
      || entry.path.toLowerCase() === requested)
    if (file === undefined) {
      throw new HarnessError(`quantization "${requested}" was not found; available: ${availableTags.join(', ')}`, 'HF_QUANT_NOT_FOUND')
    }
    return file
  }
  const ranked = [...files].sort((left, right) => preferenceRank(left) - preferenceRank(right) || left.sizeBytes - right.sizeBytes)
  const preferred = ranked[0]
  if (force && preferred !== undefined) return preferred
  const fits = ranked.filter((file) => {
    const precheck = precheckHuggingFaceModel(file, ref.repoId, hardware, companionSizeBytes)
    return precheck.ramFit !== 'too-large' && precheck.diskFit
  })
  if (fits[0] !== undefined) return fits[0]
  return ranked.reduce((smallest, file) => file.sizeBytes < smallest.sizeBytes ? file : smallest)
}

/**
 * Format a resolved install plan as terminal lines.
 * @param plan - selected plan and precheck result.
 * @returns display lines without trailing newline.
 */
export function formatHuggingFacePlan(plan: HuggingFaceInstallPlan): string[] {
  const { precheck, file } = plan
  const shards = file.paths.length > 1 ? ` · ${file.paths.length} shards` : ''
  const ram = precheck.ramFit === 'comfortable'
    ? 'fits comfortably'
    : precheck.ramFit === 'tight' ? 'tight fit' : 'too large'
  const disk = precheck.freeDiskGB === undefined
    ? 'disk free unknown'
    : `${precheck.diskFit ? 'ok' : 'short'} (${precheck.freeDiskGB} GB free, needs ~${precheck.diskRequiredGB} GB)`
  const lines = [
    `Hugging Face: ${plan.ref.repoId}`,
    `file: ${file.path} (${formatHuggingFaceBytes(file.sizeBytes)}${shards})`,
  ]
  if (plan.companions.length > 0) {
    const companionBytes = plan.companions.reduce((total, companion) => total + companion.sizeBytes, 0)
    lines.push(`companions: ${plan.companions.map(companion => basename(companion.path)).join(', ')} (${formatHuggingFaceBytes(companionBytes)})`)
  }
  lines.push(
    `Ollama tag: ${plan.reference}`,
    `precheck: ${precheck.sizeGB.toFixed(1)} GB model · RAM ${ram} (${precheck.ramGB} GB available, needs ~${precheck.minRamGB} GB; comfortable ~${precheck.comfortableRamGB} GB) · disk ${disk}`,
    `estimated speed: ${precheck.speed.level} — ${precheck.speed.note}`,
  )
  if (plan.availableTags.length > 1) {
    lines.push(`available quants: ${plan.availableTags.join(', ')} (choose with :tag or --quant)`)
  }
  return lines
}

/**
 * Resolve one Hugging Face source into an install plan and run the hardware precheck.
 * @param source - Hugging Face model source.
 * @param options - quant, hardware, network, and force options.
 * @returns selected file, Ollama reference, precheck, and alternatives.
 */
export async function planHuggingFaceModel(
  source: string | HuggingFaceModelRef,
  options: Omit<HuggingFaceInstallOptions, 'onProgress' | 'onPlan'> = {},
): Promise<HuggingFaceInstallPlan> {
  const resolution = await resolveHuggingFaceModel(source, options)
  const hardware = options.hardware ?? probeHuggingFaceHardware(options.diskPath)
  const companionSizeBytes = resolution.companions.reduce((total, companion) => total + companion.sizeBytes, 0)
  const file = chooseFile(resolution.files, resolution.ref, hardware, companionSizeBytes, options.quant, options.force === true)
  const precheck = precheckHuggingFaceModel(file, resolution.ref.repoId, hardware, companionSizeBytes)
  const reference = `hf.co/${resolution.ref.repoId}:${file.tag}`
  return {
    source: typeof source === 'string' ? source.trim() : `${source.repoId}${source.filePath === undefined ? '' : `/${source.filePath}`}`,
    ref: resolution.ref,
    file,
    companions: resolution.companions,
    reference,
    precheck,
    availableTags: optionTags(resolution.files),
  }
}

function failureText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function isDiskFullFailure(error: unknown, text: string): boolean {
  const code = error instanceof Error && 'code' in error ? (error as { readonly code?: unknown }).code : undefined
  return code === 'ENOSPC' || /no space left|enospc|disk (?:is )?full|not enough (?:disk |free )?space/iu.test(text)
}

function isAccessDeniedFailure(text: string): boolean {
  return /\b(?:401|403)\b|unauthori[sz]ed|forbidden|access denied|gated|invalid token|authentication required/iu.test(text)
}

/** Options controlling installation from an already-resolved plan. */
export interface HuggingFacePlanInstallOptions {
  /** Continue despite RAM or disk precheck failures. */
  readonly force?: boolean
  /** Cancellation signal forwarded to Ollama calls. */
  readonly signal?: AbortSignal
  /** Called with Ollama download progress records. */
  readonly onProgress?: (progress: OllamaPullProgress) => void
}

/**
 * Install an already-resolved Hugging Face plan through Ollama's `hf.co` pull.
 * @param deps - pull and tag-list operations.
 * @param plan - resolved and prechecked plan.
 * @param options - force, cancellation, and progress options.
 * @returns plan plus the exact installed model name.
 * @throws HarnessError when the precheck fails without force or installation cannot be verified.
 */
export async function installHuggingFacePlan(
  deps: HuggingFaceOllamaClient,
  plan: HuggingFaceInstallPlan,
  options: HuggingFacePlanInstallOptions = {},
): Promise<HuggingFaceInstallResult> {
  if (!plan.precheck.canRun && options.force !== true) {
    throw new HarnessError(
      `Hugging Face precheck failed for ${plan.reference}: ${plan.precheck.reasons.join('; ')}. Pick a smaller quantization or use --force to install anyway.`,
      'HF_PRECHECK_FAILED',
    )
  }
  if (plan.precheck.freeDiskGB !== undefined && plan.precheck.downloadSizeBytes > plan.precheck.freeDiskGB * 1e9) {
    throw new HarnessError(
      `Hugging Face download for ${plan.reference} needs ${plan.precheck.downloadSizeGB.toFixed(1)} GB free disk; ${plan.precheck.freeDiskGB} GB available. Free disk space before installing.`,
      'HF_DISK_INSUFFICIENT',
    )
  }
  const tags = await deps.listTags(options.signal)
  const existing = tags.find(tag => tag.name.toLowerCase() === plan.reference.toLowerCase()
    || tag.model?.toLowerCase() === plan.reference.toLowerCase())
  if (existing !== undefined) {
    return { ...plan, installedName: existing.name, alreadyInstalled: true }
  }
  const seenDigests = new Set<string>()
  try {
    await deps.pull(plan.reference, (progress) => {
      if (typeof progress.digest === 'string' && progress.digest !== '') seenDigests.add(progress.digest)
      options.onProgress?.(progress)
    }, options.signal)
  } catch (error: unknown) {
    if (options.signal?.aborted === true) throw error
    const text = failureText(error)
    if (isDiskFullFailure(error, text)) {
      let freedBytes = 0
      if (seenDigests.size > 0) {
        const cleaned = await cleanupOrphanedOllamaBlobs({ digests: seenDigests })
          .catch((_cleanupFailed: unknown) => undefined)
        freedBytes = cleaned?.freedBytes ?? 0
      }
      const freed = freedBytes > 0 ? ` Removed ${formatHuggingFaceBytes(freedBytes)} of unfinished download data.` : ''
      throw new HarnessError(
        `Ollama ran out of disk space while pulling ${plan.reference}.${freed} Free disk space and retry, or pick a smaller quantization.`,
        'HF_DISK_FULL',
        { cause: error },
      )
    }
    if (isAccessDeniedFailure(text)) {
      throw new HarnessError(
        `Ollama could not pull ${plan.reference}: ${text}. For gated or private Hugging Face repositories, accept the license on huggingface.co and provide Hugging Face credentials to Ollama (for example HF_TOKEN in the Ollama server environment).`,
        'HF_PULL_ACCESS_DENIED',
        { cause: error },
      )
    }
    if (/no location header in response/iu.test(text)) {
      throw new HarnessError(
        `Ollama failed while pulling ${plan.reference}: ${text}. This is a known Ollama bug when pulling Hugging Face repositories with extra layers; update Ollama and retry, or use an Ollama-supported GGUF chat repository.`,
        'HF_PULL_NO_LOCATION',
        { cause: error },
      )
    }
    throw error
  }
  const after = await deps.listTags(options.signal)
  const installed = after.find(tag => tag.name.toLowerCase() === plan.reference.toLowerCase()
    || tag.model?.toLowerCase() === plan.reference.toLowerCase())
  if (installed === undefined) {
    throw new HarnessError(`Ollama finished pulling ${plan.reference} but did not list the model afterward.`, 'HF_INSTALL_UNVERIFIED')
  }
  return { ...plan, installedName: installed.name, alreadyInstalled: false }
}

/**
 * Install a GGUF model from Hugging Face through Ollama's native `hf.co` pull,
 * running RAM/disk/speed prechecks first and refusing unsafe installs unless forced.
 * @param deps - pull and tag-list operations.
 * @param source - Hugging Face model source or parsed reference.
 * @param options - install options and callbacks.
 * @returns plan and exact installed model name.
 * @throws HarnessError when resolution, precheck, download, or verification fails.
 */
export async function installHuggingFaceModel(
  deps: HuggingFaceOllamaClient,
  source: string | HuggingFaceModelRef,
  options: HuggingFaceInstallOptions = {},
): Promise<HuggingFaceInstallResult> {
  const plan = await planHuggingFaceModel(source, options)
  options.onPlan?.(plan)
  return await installHuggingFacePlan(deps, plan, options)
}
