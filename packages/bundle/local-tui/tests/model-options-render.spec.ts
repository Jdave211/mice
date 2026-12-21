import { describe, expect, it } from 'vitest'
import {
  DOWNLOADABLE_MODEL_OPTIONS,
  downloadableModelFit,
  filterDownloadableModels,
  renderDownloadableModels,
  renderModelGuide,
  recommendDownloadableModel,
  renderModelRecommendations,
} from '../src/model-options.ts'
import { createPalette } from '../src/render.ts'

describe('downloadable model terminal rendering', () => {
  it('classifies model fit and filters the curated catalog', () => {
    const qwen = DOWNLOADABLE_MODEL_OPTIONS.find(option => option.tag === 'qwen3.5:4b')
    expect(qwen).toBeDefined()
    expect(downloadableModelFit(qwen!, 8)).toBe('tight')
    expect(downloadableModelFit(qwen!, 16)).toBe('comfortable')
    expect(downloadableModelFit(qwen!, 4)).toBe('too-large')
    expect(filterDownloadableModels(DOWNLOADABLE_MODEL_OPTIONS, 'gemma').map(option => option.tag)).toEqual(['gemma4:12b', 'gemma4:26b'])
    expect(filterDownloadableModels(DOWNLOADABLE_MODEL_OPTIONS, 'vision')).toHaveLength(9)
  })

  it('renders grouped model cards with hardware fit and installed badges', () => {
    const output = renderDownloadableModels(
      DOWNLOADABLE_MODEL_OPTIONS,
      '',
      { ramGB: 16 },
      new Set(['qwen3.5:4b']),
      createPalette(false),
    )
    expect(output).toContain('▸ mice · downloadable local models')
    expect(output).toContain('16 GB RAM')
    expect(output).toContain('SMALL · 8 GB RAM class')
    expect(output).toContain('MID · 12–16 GB RAM class')
    expect(output).toContain('LARGE · 24–64 GB RAM class')
    expect(output).toContain('installed')
    expect(output).toContain('qwen3.5:4b')
    expect(output).toContain('Fast coding, small edits, and general chat')
    expect(output).toContain('needs 48 GB RAM')
    expect(output).toContain('In this session      /models use <tag>')
    expect(output).toContain('From a shell         mice models use <tag>')
    expect(output).toContain('Download only        /models pull <tag>')
    expect(output).toContain('Example              /models use qwen3.5:4b')
  })

  it('uses the first filtered model as the download example and handles no matches', () => {
    const output = renderDownloadableModels(
      DOWNLOADABLE_MODEL_OPTIONS,
      'gemma',
      { ramGB: 32 },
      new Set(),
      createPalette(false),
    )
    expect(output).toContain('gemma4:12b')
    expect(output).toContain('gemma4:26b')
    expect(output).not.toContain('qwen3.5:4b')
    expect(output).toContain('Example              /models use gemma4:12b')
    expect(renderDownloadableModels(DOWNLOADABLE_MODEL_OPTIONS, 'rss', { ramGB: 32 }, new Set(), createPalette(false)))
      .toContain('no downloadable models match "rss"')
  })
})

describe('model recommendations and guide rendering', () => {
  it('groups recommendations by RAM fit, filter task, and show session install commands', () => {
    const output = renderModelRecommendations(
      DOWNLOADABLE_MODEL_OPTIONS,
      'coding',
      { ramGB: 16 },
      new Set(['mimo-v2.6:9b']),
      createPalette(false),
    )
    expect(output).toContain('▸ mice · model recommendations')
    expect(output).toContain('16 GB RAM')
    expect(output).toContain('filter coding')
    expect(output).toContain('4 models fit')
    expect(output).toContain('★ Comfortable fit (4)')
    expect(output).toContain('mimo-v2.6:9b')
    expect(output).toContain('installed')
    expect(output).toContain('/models use mimo-v2.6:9b')
    expect(output).not.toContain('qwen4:35b-a3b')
    expect(renderModelRecommendations(
      DOWNLOADABLE_MODEL_OPTIONS,
      '--task nonexistent',
      { ramGB: 16 },
      new Set(),
      createPalette(false),
    )).toContain('no curated model fits')
    expect(recommendDownloadableModel(DOWNLOADABLE_MODEL_OPTIONS, 16)?.tag).toBe('qwen3.5:4b')
    expect(recommendDownloadableModel(DOWNLOADABLE_MODEL_OPTIONS, 4)).toBeUndefined()
  })

  it('groups the full guide by comfortable, tight, and too-large fits', () => {
    const tight = renderModelGuide(DOWNLOADABLE_MODEL_OPTIONS, { ramGB: 8 }, new Set(), createPalette(false))
    expect(tight).toContain('▸ mice · local model guide')
    expect(tight).toContain('Tight fit — works with limited memory headroom (4)')
    expect(tight).toContain('tight on 8 GB RAM')
    expect(tight).toContain('Needs more RAM than this machine (7)')
    expect(tight).toContain('needs 12 GB RAM')
    expect(tight).toContain('/models delete <tag>')
    const roomy = renderModelGuide(DOWNLOADABLE_MODEL_OPTIONS, { ramGB: 64 }, new Set(), createPalette(false))
    expect(roomy).toContain('Comfortable fit (11)')
    expect(roomy).not.toContain('Needs more RAM than this machine')
  })
})
