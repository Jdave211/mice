/**
 * Terminal layout helpers for `mice models` lists, guides, and hardware-aware
 * recommendations. All functions are pure so command output stays easy to
 * verify without a live Ollama server.
 * @module @mice-ai/mice-local-models/render
 */

import { hasDiskSpace, modelFit, requiredFreeGB, type LocalHardware, type LocalModelSpec, type ModelFit } from './catalog.ts'

const NOTE_WIDTH = 76

function wrapText(text: string, width: number = NOTE_WIDTH): string[] {
  const words = text.split(/\s+/u).filter(word => word !== '')
  if (words.length === 0) return ['']
  const lines: string[] = []
  let current = ''
  for (const word of words) {
    if (current === '') current = word
    else if (current.length + 1 + word.length <= width) current += ` ${word}`
    else {
      lines.push(current)
      current = word
    }
  }
  if (current !== '') lines.push(current)
  return lines
}

function formatContextWindow(tokens: number): string {
  return tokens >= 1024 * 1024 ? `${Math.round(tokens / (1024 * 1024))}M` : `${Math.round(tokens / 1024)}K`
}

function formatSize(sizeGB: number): string {
  if (sizeGB < 1) return `${Math.round(sizeGB * 1024)} MB`
  const value = sizeGB % 1 === 0 ? sizeGB.toFixed(0) : sizeGB.toFixed(1)
  return `${value} GB`
}

function formatDisk(hw: LocalHardware): string {
  return hw.freeDiskGB === undefined ? 'disk free unknown' : `${hw.freeDiskGB} GB disk free`
}

function fitGlyph(fit: ModelFit): string {
  if (fit === 'comfortable') return '●'
  if (fit === 'tight') return '◐'
  return '○'
}

function fitDescription(spec: LocalModelSpec, hw: LocalHardware): string {
  const fit = modelFit(spec, hw.ramGB)
  let detail: string
  if (fit === 'comfortable') detail = `comfortable on ${hw.ramGB} GB RAM`
  else if (fit === 'tight') detail = `tight on ${hw.ramGB} GB RAM · comfortable at ${spec.comfortableRamGB} GB+`
  else detail = `needs ${spec.minRamGB} GB RAM · this machine has ${hw.ramGB} GB`
  if (!hasDiskSpace(spec.sizeGB, hw.freeDiskGB)) {
    detail += ` · disk short (needs ~${Math.ceil(requiredFreeGB(spec.sizeGB))} GB)`
  }
  return detail
}

/**
 * Render one model as a readable multi-line card with fit and install guidance.
 * @param spec - catalog model.
 * @param hw - current machine facts.
 * @param includeInstall - whether to append the `mice models use` command.
 * @returns card lines without trailing newlines.
 */
export function renderModelCard(
  spec: LocalModelSpec,
  hw: LocalHardware,
  includeInstall: boolean = true,
): string[] {
  const fit = modelFit(spec, hw.ramGB)
  const caps = spec.capabilities.length === 0 ? 'no advertised capabilities' : spec.capabilities.join(', ')
  const action = includeInstall ? ` · install: mice models use ${spec.tag}` : ''
  return [
    `  ${fitGlyph(fit)} ${spec.tag}`,
    `      ${formatSize(spec.sizeGB)} download · ${formatContextWindow(spec.contextWindow)} context · ${caps}`,
    ...wrapText(spec.note).map(line => `      ${line}`),
    `      ${fitDescription(spec, hw)}${action}`,
  ]
}

function renderHeader(title: string, hw: LocalHardware, extra: readonly string[] = []): string[] {
  return [
    `  Mice · ${title}`,
    `  machine  ${hw.ramGB} GB RAM · ${formatDisk(hw)} · ${hw.platform}/${hw.arch}`,
    ...extra.map(line => `  ${line}`),
  ]
}

function groupedByFit(catalog: readonly LocalModelSpec[], hw: LocalHardware): Array<{ fit: ModelFit; specs: LocalModelSpec[] }> {
  const order: readonly ModelFit[] = ['comfortable', 'tight', 'too-large']
  return order
    .map(fit => ({ fit, specs: catalog.filter(spec => modelFit(spec, hw.ramGB) === fit) }))
    .filter(group => group.specs.length > 0)
}

function fitHeading(fit: ModelFit, count: number): string {
  let label: string
  if (fit === 'comfortable') label = 'Comfortable fit'
  else if (fit === 'tight') label = 'Tight fit — works with limited memory headroom'
  else label = 'Needs more RAM than this machine'
  return `  ${fitGlyph(fit)} ${label} (${count})`
}

/**
 * Render the complete hardware-aware catalog guide.
 * @param catalog - ordered local model catalog.
 * @param hw - current machine facts.
 * @returns formatted guide ending in a newline.
 */
export function renderModelGuide(catalog: readonly LocalModelSpec[], hw: LocalHardware): string {
  const lines = [
    ...renderHeader('local model guide', hw, ['note     hardware-aware picks only; no cloud tags and nothing downloads automatically']),
  ]
  for (const group of groupedByFit(catalog, hw)) {
    lines.push('', fitHeading(group.fit, group.specs.length))
    for (const spec of group.specs) lines.push(...renderModelCard(spec, hw))
  }
  lines.push(
    '',
    '  Rules of thumb',
    '    · 8 GB RAM: 2B–4B Q4 models; 12–16 GB: one 7B–12B model at a time; 24 GB+: 26B–35B tier.',
    '    · Leave roughly 4 GB RAM and 2 GB plus the model size free on disk.',
    '    · Check an installed model with: mice models info <model>',
    '    · Tool calling needs Ollama Jinja templates: start ollama serve with OLLAMA_GO_TEMPLATE=0',
  )
  return `${lines.join('\n')}\n`
}

/**
 * Render hardware-aware model recommendations, optionally filtered by task.
 * @param catalog - ordered local model catalog.
 * @param hw - current machine facts.
 * @param task - task keyword or `all`.
 * @returns formatted recommendations ending in a newline.
 */
export function renderModelRecommendations(catalog: readonly LocalModelSpec[], hw: LocalHardware, task: string): string {
  const wanted = task.trim().toLowerCase()
  const matching = catalog.filter(spec => modelFit(spec, hw.ramGB) !== 'too-large'
    && (wanted === '' || wanted === 'all' || spec.tasks.includes(wanted)))
  if (matching.length === 0) {
    return `${renderHeader('model recommendations', hw).join('\n')}\nNo catalog model fits task "${task}" on this machine; try mice models guide\n`
  }
  const filterLabel = wanted === '' || wanted === 'all' ? 'all tasks' : wanted
  const lines = renderHeader('model recommendations', hw, [
    `filter   ${filterLabel} · ${matching.length} model${matching.length === 1 ? '' : 's'} fit this machine · nothing downloads automatically`,
  ])
  for (const group of groupedByFit(matching, hw)) {
    lines.push('', fitHeading(group.fit, group.specs.length))
    for (const spec of group.specs) lines.push(...renderModelCard(spec, hw))
  }
  lines.push(
    '',
    '  Pick one with: mice models use <tag>   (downloads if missing, then selects it)',
    '  Download only: mice models pull <tag>',
  )
  return `${lines.join('\n')}\n`
}

/** One installed model row rendered by `mice models list`. */
export interface InstalledModelRow {
  /** Installed Ollama tag. */
  readonly tag: string
  /** Human-readable selected marker. */
  readonly selected: boolean
  /** Formatted download size, or empty when unknown. */
  readonly size: string
  /** Resolved context window, or undefined when unknown. */
  readonly contextWindow: number | undefined
  /** Advertised capabilities. */
  readonly capabilities: string | undefined
  /** Parameter and quantization details. */
  readonly details: string
  /** Fit label for this machine's RAM. */
  readonly fit: string
}

/**
 * Render installed models as an aligned table with one row per model.
 * @param rows - installed model rows.
 * @returns formatted table ending in a newline.
 */
export function renderInstalledModels(rows: readonly InstalledModelRow[]): string {
  if (rows.length === 0) {
    return '  Mice · installed local models (0)\n  No models installed. Download one with: mice models use <tag>  (browse: mice models guide)\n'
  }
  const widthTag = Math.max(...rows.map(row => row.tag.length))
  const widthSize = Math.max(...rows.map(row => row.size.length))
  const widthContext = Math.max(...rows.map(row => row.contextWindow === undefined ? 1 : `${formatContextWindow(row.contextWindow)} ctx`.length))
  const widthCaps = Math.max(...rows.map(row => (row.capabilities ?? '').length))
  const lines = [`  Mice · installed local models (${rows.length})  ${'* selected'}`]
  for (const row of rows) {
    const marker = row.selected ? '*' : ' '
    const size = row.size.padEnd(widthSize)
    const context = (row.contextWindow === undefined ? '?' : formatContextWindow(row.contextWindow)).padEnd(widthContext - 4) + ' ctx'
    const caps = (row.capabilities ?? 'unknown').padEnd(widthCaps)
    const details = row.details === '' ? '' : `  ${row.details}`
    lines.push(`    ${marker} ${row.tag.padEnd(widthTag)}  ${size}  ${context}  ${caps}  ${row.fit}${details}`)
  }
  return `${lines.join('\n')}\n`
}
