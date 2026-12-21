#!/usr/bin/env node
/**
 * Build the Models reference page from the checked-in Ollama library snapshot.
 *
 * Usage:
 *   node mice-docs/generate-models.mjs
 *
 * The snapshot in `mice-docs/data/ollama-models.json` was fetched from
 * https://ollama.com/library and its model pages on 2026-12-17. Models with a
 * downloadable local variant up to 40 GB are included; cloud-only models and
 * families whose smallest local variant exceeds 40 GB are excluded.
 */
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const root = import.meta.dirname
const snapshot = JSON.parse(await readFile(join(root, 'data/ollama-models.json'), 'utf8'))
const maxGB = snapshot.maxDownloadGB

function formatSize(tag) {
  const parts = tag.size.trim().split(/\s*-\s*/u).map((part) => {
    const match = part.match(/^([0-9.]+)\s*(TB|GB|MB)$/u)
    return match === null ? part : `${match[1]}\u00a0${match[2]}`
  })
  if (parts.length === 2) {
    const left = parts[0] ?? ''
    const right = parts[1] ?? ''
    const leftUnit = left.split(' ')[1]
    const rightUnit = right.split(' ')[1]
    if (leftUnit !== undefined && leftUnit === rightUnit) return `${left.split(' ')[0]}–${right}`
    return `${left}–${right}`
  }
  return parts[0] ?? tag.size
}

function isMlx(tag) {
  return /-mlx(?:-|$)/iu.test(tag.tag)
}

function isSimpleTag(model, tag) {
  const suffix = tag.tag.slice(model.name.length + 1)
  if (suffix === 'latest') return true
  return /^(?:e?\d+(?:\.\d+)?[bm])(?:-a\d+(?:\.\d+)?b)?$/iu.test(suffix)
}

function variantList(model) {
  const preferred = model.tags.filter(tag => !isMlx(tag))
  let primary = preferred.filter(tag => isSimpleTag(model, tag))
  if (primary.length === 0) primary = preferred
  primary.sort((left, right) => {
    const leftLatest = left.tag.endsWith(':latest') ? 0 : 1
    const rightLatest = right.tag.endsWith(':latest') ? 0 : 1
    return leftLatest - rightLatest || left.size_min_gb - right.size_min_gb || left.tag.localeCompare(right.tag)
  })
  const shown = primary.slice(0, 8)
  const totalLocal = model.tags.length + (model.omitted_tags ?? 0)
  const remaining = totalLocal - shown.length
  const items = shown.map(tag => `\`${tag.tag}\` ${formatSize(tag)}`)
  if (remaining > 0) items.push(`+${remaining} more tags`)
  return items.join(', ')
}

function contextRank(value) {
  const match = value.match(/^(\d+(?:\.\d+)?)\s*([KM]?)$/u)
  if (match === null) return 0
  const number = Number(match[1])
  const unit = match[2]
  if (unit === 'M') return number * 1024
  if (unit === 'K') return number
  return number / 1024
}

function contextSummary(model) {
  const values = [...new Set(model.tags.map(tag => tag.context).filter(Boolean))]
  values.sort((left, right) => contextRank(right) - contextRank(left))
  return values.length === 0 ? '—' : values.join(', ')
}

function inputSummary(model) {
  const order = ['Text', 'Image', 'Audio', 'Video']
  const values = new Set()
  for (const tag of model.tags) {
    for (const input of tag.inputs.split(',').map(value => value.trim()).filter(Boolean)) values.add(input)
  }
  const sorted = [...values].sort((left, right) => {
    const leftIndex = order.indexOf(left)
    const rightIndex = order.indexOf(right)
    return (leftIndex === -1 ? 99 : leftIndex) - (rightIndex === -1 ? 99 : rightIndex) || left.localeCompare(right)
  })
  return sorted.length === 0 ? '—' : sorted.join(', ')
}

function capabilitySummary(model) {
  return model.capabilities.length === 0 ? '—' : model.capabilities.join(', ')
}

function table(models) {
  const lines = [
    '| Model | Capabilities | Local variants (≤40 GB) | Context / input | Pulls |',
    '| --- | --- | --- | --- | --- |',
  ]
  for (const model of models) {
    const context = contextSummary(model)
    const inputs = inputSummary(model)
    const contextInput = context === '—' && inputs === '—' ? '—' : `${context} · ${inputs}`
    lines.push(`| [${model.name}](https://ollama.com/library/${model.name}) | ${capabilitySummary(model)} | ${variantList(model)} | ${contextInput} | ${model.pulls || '—'} |`)
  }
  return lines.join('\n')
}

const byName = new Map(snapshot.models.map(model => [model.name, model]))
const embeddings = snapshot.models.filter(model => model.capabilities.includes('embedding'))
const generation = snapshot.models.filter(model => !model.capabilities.includes('embedding'))

function tierOf(model) {
  const size = model.tags[0]?.size_min_gb ?? 0
  if (size < 2) return 'under2'
  if (size < 6) return '2to6'
  if (size < 12) return '6to12'
  if (size < 24) return '12to24'
  return '24to40'
}

const tiers = [
  ['under2', 'Under 2 GB', 'Small machines, fast classification, extraction, and lightweight tools.'],
  ['2to6', '2–6 GB', '8–12 GB RAM class: everyday chat, small coding models, and tiny multimodal models.'],
  ['6to12', '6–12 GB', '12–16 GB RAM class: capable 7B–12B agents, coding models, and multimodal work.'],
  ['12to24', '12–24 GB', '24–32 GB RAM class: stronger 20B–35B models and larger MoE variants.'],
  ['24to40', '24–40 GB', '48–64 GB RAM/VRAM class: large dense or MoE models; slower on CPU-only machines.'],
]

const curatedPicks = [
  ['qwen3.5', 'qwen3.5:4b', 'Fast default for 8 GB class machines; vision, tools, and thinking'],
  ['qwen3.5', 'qwen3.5:2b', 'Smallest Qwen3.5 with vision and tools'],
  ['qwen3.5', 'qwen3.5:9b', 'General all-rounder baseline for 12–16 GB machines'],
  ['mimo-v2.6', 'mimo-v2.6:9b', 'Coding and agent-focused 9B distill; vision, tools, thinking'],
  ['ornith-1.5', 'ornith-1.5:9b', 'Agentic coding alternative to MiMo'],
  ['gemma4', 'gemma4:12b', 'Multimodal document and screenshot work; vision, tools, thinking, audio'],
  ['gemma4', 'gemma4:26b', 'Higher-quality multimodal model for 32 GB+ machines'],
  ['qwen3.5', 'qwen3.5:27b', 'Higher-quality coding and agent model when memory allows'],
  ['qwen4', 'qwen4:35b-a3b', 'Large-context MoE (3B active) for 64 GB+ machines'],
  ['nemotron-3-nano', 'nemotron-3-nano:4b', 'Tiny text-only agentic model with tools and thinking'],
  ['lfm3', 'lfm3:1.7b', 'Ultra-light tool calling; not for long reasoning'],
  ['nomic-embed-text', 'nomic-embed-text:latest', 'Lightweight local embeddings for search, retrieval, and hybrid memory'],
]

const lines = []
lines.push('---')
lines.push('title: "Models"')
lines.push(`description: "Local Ollama model library: ${snapshot.modelsIncluded} model families with downloadable variants up to ${maxGB} GB, grouped by entry download size."`)
lines.push('---')
lines.push('')
lines.push(`This catalog is generated from the [Ollama library](https://ollama.com/library) snapshot on ${snapshot.fetchedAt}. It includes every model family with at least one downloadable local variant up to **${maxGB} GB** — models reasonable for consumer hardware up to roughly 64 GB unified memory or VRAM.`)
lines.push('')
lines.push(`- **${snapshot.modelsIncluded} model families included** (${embeddings.length} embedding models, ${generation.length} generation models)`)
lines.push(`- **${snapshot.excludedCloudOnly} cloud-only families excluded** — Ollama lists them as \`:cloud\` tags with no local download`)
lines.push(`- **${snapshot.excludedOverLimit} families excluded** because every local tag is larger than ${maxGB} GB`)
lines.push('')
lines.push('<Note>')
lines.push('  Downloading is always explicit. Mice never pulls a model on its own; run `mice models use <tag>` or `mice models pull <tag>`. Mice starts a locally installed Ollama server automatically, and uses an already-installed local model when no selection exists. Use `mice models recommend` to check fit against this machine\'s RAM and disk.')
lines.push('</Note>')
lines.push('')
lines.push('## Recommended picks')
lines.push('')
lines.push('These curated cards are grouped by use case; every pull is explicit.')
lines.push('')
lines.push('<CardGroup cols={2}>')
for (const [name, tagName, why] of curatedPicks) {
  const model = byName.get(name)
  const tag = model?.tags.find(item => item.tag === tagName)
  const size = tag === undefined ? '—' : formatSize(tag)
  const context = tag?.context ?? '—'
  lines.push(`  <Card title="${tagName} · ${size}" href="https://ollama.com/library/${name}">`)
  lines.push(`    \`${context} context\` · ${why} · run \`mice models use ${tagName}\``)
  lines.push('  </Card>')
}
lines.push('</CardGroup>')
lines.push('')
lines.push('## Embedding models')
lines.push('')
lines.push(`These ${embeddings.length} local embedding models turn text and images into vectors for semantic search, retrieval-augmented generation, clustering, deduplication, classification, and database-backed embedding tasks — for example embedding records into a vector store you query later. Within Mice, set \`MICE_EMBED_MODEL\` to use an installed embedding model for hybrid memory and project indexing; without one, Mice falls back to SQLite FTS5.`)
lines.push('')
lines.push(table(embeddings))
lines.push('')
lines.push('## Generation models by entry size')
lines.push('')
lines.push('Each family is grouped by its smallest downloadable local variant. The variant column lists representative local tags; follow the model link for the complete tag list on Ollama.')
lines.push('')
for (const [key, title, description] of tiers) {
  const models = generation.filter(model => tierOf(model) === key)
  lines.push(`### ${title} (${models.length} models)`)
  lines.push('')
  lines.push(description)
  lines.push('')
  lines.push(table(models))
  lines.push('')
}
lines.push('## Pull and run')
lines.push('')
lines.push('```sh')
lines.push('mice models use qwen3.5:4b   # downloads if needed, then selects')
lines.push('mice models pull qwen3.5:4b  # downloads only')
lines.push('mice models info qwen3.5:4b')
lines.push('mice')
lines.push('```')
lines.push('')
lines.push('See [Models and Ollama](/guides/models) for derived profiles, context budgets, thinking controls, and evals.')

await writeFile(join(root, 'reference', 'models.mdx'), `${lines.join('\n')}\n`, 'utf8')
console.log(`Generated ${snapshot.modelsIncluded} models (${embeddings.length} embedding, ${generation.length} generation) into mice-docs/reference/models.mdx`)
