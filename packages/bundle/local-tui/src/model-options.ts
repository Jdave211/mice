/**
 * Curated downloadable Ollama models shown by `/model available` inside the
 * interactive terminal. Mirrors the hardware-aware picks in
 * `packages/bundle/local-models/src/catalog.ts`; update both together.
 * @module @mice-ai/mice-local-tui/model-options
 */

import type { Palette } from './render.ts'

/** One curated downloadable local model option. */
export interface DownloadableModelOption {
  /** Ollama tag to pull or select. */
  readonly tag: string
  /** Upper-bound download size in gigabytes. */
  readonly sizeGB: number
  /** Ollama listing context window in tokens. */
  readonly contextWindow: number
  /** Capabilities advertised for the model family. */
  readonly capabilities: readonly string[]
  /** Minimum total system RAM where the model is suggested. */
  readonly minRamGB: number
  /** Total system RAM where the model fits comfortably. */
  readonly comfortableRamGB: number
  /** Tasks this model is suited for. */
  readonly tasks: readonly string[]
  /** Short selection guidance. */
  readonly note: string
}

/** Memory-fit verdict for one downloadable model. */
export type DownloadableModelFit = 'comfortable' | 'tight' | 'too-large'

/** Machine facts needed to annotate downloadable model fit. */
export interface DownloadableModelHardware {
  /** Total physical memory in gibibytes, rounded. */
  readonly ramGB: number
}

/** Curated local models a terminal user can download through Mice. */
export const DOWNLOADABLE_MODEL_OPTIONS: readonly DownloadableModelOption[] = [
  {
    tag: 'lfm3:1.7b', sizeGB: 1.7, contextWindow: 262144,
    capabilities: ['tools', 'thinking'], minRamGB: 8, comfortableRamGB: 16,
    tasks: ['tiny', 'tools', 'structured'],
    note: 'Ultra-light tool calling; not for long reasoning',
  },
  {
    tag: 'nemotron-3-nano:4b', sizeGB: 2.9, contextWindow: 262144,
    capabilities: ['tools', 'thinking'], minRamGB: 8, comfortableRamGB: 16,
    tasks: ['tiny', 'agents', 'tools'],
    note: 'Tiny text-only agentic model',
  },
  {
    tag: 'qwen3.5:2b', sizeGB: 3.1, contextWindow: 262144,
    capabilities: ['vision', 'tools', 'thinking'], minRamGB: 8, comfortableRamGB: 16,
    tasks: ['fast', 'tiny', 'general', 'vision'],
    note: 'Lightweight multimodal fallback for 8 GB machines',
  },
  {
    tag: 'qwen3.5:4b', sizeGB: 4.0, contextWindow: 262144,
    capabilities: ['vision', 'tools', 'thinking'], minRamGB: 8, comfortableRamGB: 16,
    tasks: ['coding', 'fast', 'vision'],
    note: 'Fast coding, small edits, and general chat',
  },
  {
    tag: 'ornith-1.5:9b', sizeGB: 6.6, contextWindow: 262144,
    capabilities: ['vision', 'tools', 'thinking'], minRamGB: 12, comfortableRamGB: 16,
    tasks: ['coding', 'agents', 'vision'],
    note: 'Agentic coding alternative',
  },
  {
    tag: 'qwen3.5:9b', sizeGB: 7.6, contextWindow: 262144,
    capabilities: ['vision', 'tools', 'thinking'], minRamGB: 12, comfortableRamGB: 16,
    tasks: ['general', 'coding', 'agents', 'vision'],
    note: 'General all-rounder for 12–16 GB machines',
  },
  {
    tag: 'gemma4:12b', sizeGB: 8.0, contextWindow: 262144,
    capabilities: ['vision', 'tools', 'thinking'], minRamGB: 12, comfortableRamGB: 16,
    tasks: ['vision', 'documents', 'general'],
    note: 'Multimodal documents and screenshots',
  },
  {
    tag: 'mimo-v2.6:9b', sizeGB: 8.7, contextWindow: 262144,
    capabilities: ['vision', 'tools', 'thinking'], minRamGB: 12, comfortableRamGB: 16,
    tasks: ['coding', 'agents', 'vision'],
    note: 'Coding/agent-focused 9B fine-tune',
  },
  {
    tag: 'gemma4:26b', sizeGB: 19, contextWindow: 262144,
    capabilities: ['vision', 'tools', 'thinking'], minRamGB: 24, comfortableRamGB: 32,
    tasks: ['vision', 'documents', 'quality'],
    note: 'Higher-quality multimodal MoE for 32 GB+',
  },
  {
    tag: 'qwen3.5:27b', sizeGB: 20, contextWindow: 262144,
    capabilities: ['vision', 'tools', 'thinking'], minRamGB: 24, comfortableRamGB: 32,
    tasks: ['coding', 'agents', 'quality'],
    note: 'Higher-quality coding and agents when RAM allows',
  },
  {
    tag: 'qwen4:35b-a3b', sizeGB: 37, contextWindow: 1048576,
    capabilities: ['vision', 'tools', 'thinking'], minRamGB: 48, comfortableRamGB: 64,
    tasks: ['coding', 'agents', 'quality', 'long-context'],
    note: 'Large-context MoE (3B active) for 64 GB+',
  },
]

/**
 * Classify whether one downloadable model fits total system RAM.
 * @param option - model RAM floors.
 * @param ramGB - total system RAM in gibibytes.
 * @returns comfortable, tight, or too-large.
 */
export function downloadableModelFit(
  option: Pick<DownloadableModelOption, 'minRamGB' | 'comfortableRamGB'>,
  ramGB: number,
): DownloadableModelFit {
  if (ramGB < option.minRamGB) return 'too-large'
  return ramGB >= option.comfortableRamGB ? 'comfortable' : 'tight'
}

/**
 * Pick one recommended download for first-run onboarding.
 * @param options - curated downloadable catalog.
 * @param ramGB - total system RAM in gibibytes.
 * @param task - optional task filter, defaulting to coding.
 * @returns a fitting option, preferring qwen3.5:4b for coding machines.
 */
export function recommendDownloadableModel(
  options: readonly DownloadableModelOption[],
  ramGB: number,
  task = 'coding',
): DownloadableModelOption | undefined {
  const fitting = options.filter(option => downloadableModelFit(option, ramGB) !== 'too-large')
  const preferred = fitting.find(option => option.tag === 'qwen3.5:4b'
    && (task === '' || option.tasks.includes(task)))
  if (preferred !== undefined) return preferred
  const matching = fitting.filter(option => task === '' || option.tasks.includes(task))
  const pool = matching.length > 0 ? matching : fitting
  return pool.filter(option => downloadableModelFit(option, ramGB) === 'comfortable')
    .sort((left, right) => left.sizeGB - right.sizeGB)[0]
    ?? pool.sort((left, right) => left.sizeGB - right.sizeGB)[0]
}

/**
 * Filter the curated downloadable catalog by tag, note, or capability.
 * @param options - catalog entries.
 * @param query - lowercased filter text.
 * @returns matching options sorted by download size.
 */
export function filterDownloadableModels(
  options: readonly DownloadableModelOption[],
  query: string,
): DownloadableModelOption[] {
  const normalized = query.trim().toLowerCase()
  return options
    .filter(option => normalized === ''
      || option.tag.toLowerCase().includes(normalized)
      || option.note.toLowerCase().includes(normalized)
      || option.capabilities.some(capability => capability.includes(normalized)))
    .slice()
    .sort((left, right) => left.sizeGB - right.sizeGB)
}

function fitGlyph(fit: DownloadableModelFit, palette: Palette): string {
  if (fit === 'comfortable') return palette.green('●')
  if (fit === 'tight') return palette.yellow('◐')
  return palette.dim('○')
}

function formatSize(sizeGB: number): string {
  return sizeGB < 1 ? `${Math.round(sizeGB * 1024)} MB` : `${sizeGB.toFixed(1)} GB`
}

function formatContext(tokens: number): string {
  return tokens >= 1024 * 1024 ? `${Math.round(tokens / (1024 * 1024))}M` : `${Math.round(tokens / 1024)}K`
}

function ramClass(option: DownloadableModelOption): 'small' | 'mid' | 'large' {
  if (option.minRamGB <= 8) return 'small'
  if (option.minRamGB <= 16) return 'mid'
  return 'large'
}

/**
 * Render the curated downloadable model catalog for `/model available`.
 * @param options - catalog entries to filter and display.
 * @param query - optional tag, capability, or note filter.
 * @param hardware - machine RAM used for fit annotations.
 * @param installed - installed Ollama model tags to badge.
 * @param palette - terminal styling helper.
 * @returns formatted terminal output ending in a newline.
 */
export function renderDownloadableModels(
  options: readonly DownloadableModelOption[],
  query: string,
  hardware: DownloadableModelHardware,
  installed: ReadonlySet<string>,
  palette: Palette,
): string {
  const matched = filterDownloadableModels(options, query)
  if (matched.length === 0) {
    return `${palette.yellow('no downloadable models match')} "${query}"\n`
  }
  const widthTag = Math.max(...matched.map(option => option.tag.length))
  const widthSize = Math.max(...matched.map(option => formatSize(option.sizeGB).length))
  const widthContext = Math.max(...matched.map(option => formatContext(option.contextWindow).length))
  const widthStatus = matched.some(option => installed.has(option.tag)) ? 'installed'.length : 0
  const exampleTag = matched.some(option => option.tag === 'qwen3.5:4b')
    ? 'qwen3.5:4b'
    : (matched[0]?.tag ?? 'qwen3.5:4b')
  const lines: string[] = [
    `${palette.cyan('▸')} ${palette.bold(palette.cyan('mice'))} ${palette.dim('·')} ${palette.bold('downloadable local models')}`,
    `  ${palette.dim('machine')} ${hardware.ramGB} GB RAM  ${palette.dim('· curated picks; run')} ${palette.cyan('/models recommend [task]')} ${palette.dim('for this machine\'s RAM fit')}`,
    `  ${palette.green('●')} ${palette.dim('comfortable')}  ${palette.yellow('◐')} ${palette.dim('tight fit')}  ${palette.dim('○ needs more RAM')}`,
  ]
  const groups: ReadonlyArray<readonly ['small' | 'mid' | 'large', string]> = [
    ['small', 'SMALL · 8 GB RAM class'],
    ['mid', 'MID · 12–16 GB RAM class'],
    ['large', 'LARGE · 24–64 GB RAM class'],
  ]
  for (const [key, label] of groups) {
    const group = matched.filter(option => ramClass(option) === key)
    if (group.length === 0) continue
    lines.push('', `  ${palette.bold(label)}`)
    for (const option of group) {
      const fit = downloadableModelFit(option, hardware.ramGB)
      const glyph = fitGlyph(fit, palette)
      let status = ''
      if (widthStatus > 0) {
        status = installed.has(option.tag)
          ? `  ${palette.green('installed'.padEnd(widthStatus))}`
          : `  ${' '.repeat(widthStatus)}`
      }
      let fitText = ''
      if (fit === 'tight') fitText = `  ${palette.yellow(`tight on ${hardware.ramGB} GB RAM`)}`
      else if (fit === 'too-large') fitText = `  ${palette.dim(`needs ${option.minRamGB} GB RAM`)}`
      const meta = [
        palette.dim(formatSize(option.sizeGB).padEnd(widthSize)),
        palette.dim(`${formatContext(option.contextWindow).padEnd(widthContext)} ctx`),
        palette.dim(option.capabilities.join(' · ')),
      ].join('  ')
      lines.push(
        `    ${glyph} ${palette.cyan(option.tag.padEnd(widthTag))}${status}  ${meta}${fitText}`,
        `      ${palette.dim(option.note)}`,
      )
    }
  }
  lines.push(
    '',
    `  ${palette.dim('In this session')}      /models use <tag>  ${palette.dim('(downloads if missing, then switches)')}`,
    `  ${palette.dim('From a shell')}         mice models use <tag>  ${palette.dim('(downloads if missing, then saves default)')}`,
    `  ${palette.dim('Download only')}        /models pull <tag>  ·  mice models pull <tag>`,
    `  ${palette.dim('Hugging Face GGUF')}    /models hf <url>  ·  mice models hf <url>  ${palette.dim('(prechecks size, RAM, disk, speed)')}`,
    `  ${palette.dim('Example')}              /models use ${exampleTag}`,
    `  ${palette.dim('Optional embeddings')}  /models pull nomic-embed-text  ${palette.dim('(set MICE_EMBED_MODEL=nomic-embed-text)')}`,
    '',
    `  ${palette.dim('Mice installs and starts Ollama automatically; models download only when you ask. /models lists installed models.')}`,
  )
  return `${lines.join('\n')}\n`
}


function renderOptionCard(
  option: DownloadableModelOption,
  hardware: DownloadableModelHardware,
  installed: ReadonlySet<string>,
  palette: Palette,
  includeFitDetail: boolean,
): string[] {
  const fit = downloadableModelFit(option, hardware.ramGB)
  const glyph = fitGlyph(fit, palette)
  const badge = installed.has(option.tag) ? `  ${palette.green('installed')}` : ''
  const caps = option.capabilities.join(' · ')
  let fitNote: string
  if (fit === 'comfortable') fitNote = palette.green('fits comfortably')
  else if (fit === 'tight') fitNote = palette.yellow(`tight on ${hardware.ramGB} GB RAM`)
  else fitNote = palette.dim(`needs ${option.minRamGB} GB RAM`)
  const lines = [
    `    ${glyph} ${palette.cyan(option.tag)}${badge}  ${palette.dim(`${formatSize(option.sizeGB)} · ${formatContext(option.contextWindow)} ctx · ${caps}`)}${includeFitDetail ? `  ${fitNote}` : ''}`,
    `      ${palette.dim(option.note)}`,
    `      ${palette.dim('/models use')} ${option.tag}`,
  ]
  return lines
}

/**
 * Render hardware-aware model recommendations grouped by RAM fit.
 * @param options - curated model options.
 * @param task - optional task filter such as coding, agents, vision, documents, or all.
 * @param hardware - machine RAM facts.
 * @param installed - installed model tags to badge.
 * @param palette - terminal styling helper.
 * @returns formatted recommendations ending in a newline.
 */
export function renderModelRecommendations(
  options: readonly DownloadableModelOption[],
  task: string,
  hardware: DownloadableModelHardware,
  installed: ReadonlySet<string>,
  palette: Palette,
): string {
  const wanted = task.trim().toLowerCase()
  const matching = options.filter((option) => {
    if (downloadableModelFit(option, hardware.ramGB) === 'too-large') return false
    return wanted === '' || wanted === 'all' || option.tasks.includes(wanted)
  })
  const lines = [
    `${palette.cyan('▸')} ${palette.bold(palette.cyan('mice'))} ${palette.dim('·')} ${palette.bold('model recommendations')}`,
    `  ${palette.dim('machine')} ${hardware.ramGB} GB RAM  ${palette.dim('· filter')} ${wanted === '' ? 'all tasks' : wanted}`,
  ]
  if (matching.length === 0) {
    lines.push('', `  ${palette.yellow('no curated model fits')} task "${task}" on this machine ${palette.dim('— try /models guide')}`)
    return `${lines.join('\n')}\n`
  }
  lines[1] = `  ${palette.dim('machine')} ${hardware.ramGB} GB RAM  ${palette.dim('· filter')} ${wanted === '' ? 'all tasks' : wanted} ${palette.dim('·')} ${matching.length} model${matching.length === 1 ? '' : 's'} fit ${palette.dim('· /models use <tag> downloads if missing, then switches')}`
  const groups: ReadonlyArray<readonly [DownloadableModelFit, string]> = [
    ['comfortable', '★ Comfortable fit'],
    ['tight', '◐ Tight fit — works with limited headroom'],
  ]
  for (const [fitKey, title] of groups) {
    const group = matching.filter(option => downloadableModelFit(option, hardware.ramGB) === fitKey)
    if (group.length === 0) continue
    lines.push('', `  ${palette.bold(title)} ${palette.dim(`(${group.length})`)}`)
    for (const option of group) lines.push(...renderOptionCard(option, hardware, installed, palette, false))
  }
  return `${lines.join('\n')}\n`
}

/**
 * Render the complete curated local model guide grouped by RAM fit.
 * @param options - curated model options.
 * @param hardware - machine RAM facts.
 * @param installed - installed model tags to badge.
 * @param palette - terminal styling helper.
 * @returns formatted guide ending in a newline.
 */
export function renderModelGuide(
  options: readonly DownloadableModelOption[],
  hardware: DownloadableModelHardware,
  installed: ReadonlySet<string>,
  palette: Palette,
): string {
  const lines = [
    `${palette.cyan('▸')} ${palette.bold(palette.cyan('mice'))} ${palette.dim('·')} ${palette.bold('local model guide')}`,
    `  ${palette.dim('machine')} ${hardware.ramGB} GB RAM  ${palette.dim('· curated picks only; nothing downloads automatically')}`,
    '',
    `  ${palette.green('●')} ${palette.dim('fits comfortably')}  ${palette.yellow('◐')} ${palette.dim('tight fit')}  ${palette.dim('○ needs more RAM')}`,
  ]
  const groups: ReadonlyArray<readonly [DownloadableModelFit, string]> = [
    ['comfortable', 'Comfortable fit'],
    ['tight', 'Tight fit — works with limited memory headroom'],
    ['too-large', 'Needs more RAM than this machine'],
  ]
  for (const [fitKey, title] of groups) {
    const group = options.filter(option => downloadableModelFit(option, hardware.ramGB) === fitKey)
    if (group.length === 0) continue
    lines.push('', `  ${palette.bold(title)} ${palette.dim(`(${group.length})`)}`)
    for (const option of group) lines.push(...renderOptionCard(option, hardware, installed, palette, true))
  }
  lines.push('', `  ${palette.dim('Use')} /models use <tag> ${palette.dim('to download if needed and switch ·')} /models hf <url> ${palette.dim('for Hugging Face GGUF ·')} /models delete <tag> ${palette.dim('to remove')}`)
  return `${lines.join('\n')}\n`
}
