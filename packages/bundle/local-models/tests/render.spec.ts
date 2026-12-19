import { describe, expect, it } from 'vitest'
import { LOCAL_MODEL_CATALOG } from '../src/catalog.ts'
import { renderInstalledModels, renderModelGuide, renderModelRecommendations } from '../src/render.ts'

const hw = { ramGB: 16, freeDiskGB: 120, platform: 'darwin', arch: 'arm64' }

describe('local model terminal rendering', () => {
  it('renders cards grouped by hardware fit with install commands', () => {
    const output = renderModelRecommendations(LOCAL_MODEL_CATALOG, hw, 'coding')
    expect(output).toContain('Mice · model recommendations')
    expect(output).toContain('16 GB RAM')
    expect(output).toContain('● Comfortable fit')
    expect(output).toContain('mimo-v2.6:9b')
    expect(output).toContain('8.7 GB download · 256K context · vision, tools, thinking')
    expect(output).toContain('install: mice models use mimo-v2.6:9b')
    expect(output).toContain('nothing downloads automatically')
    expect(output).not.toContain('qwen4:35b-a3b')
  })

  it('explains tight and oversized fits in the guide', () => {
    const tight = renderModelGuide(LOCAL_MODEL_CATALOG, { ...hw, ramGB: 8 })
    expect(tight).toContain('◐ Tight fit')
    expect(tight).toContain('tight on 8 GB RAM')
    expect(tight).toContain('○ Needs more RAM than this machine')
    expect(tight).toContain('needs 24 GB RAM')
    const comfortable = renderModelGuide(LOCAL_MODEL_CATALOG, { ...hw, ramGB: 64 })
    expect(comfortable).toContain('● Comfortable fit (11)')
    expect(comfortable).not.toContain('○ Needs more RAM')
  })

  it('handles an unmatched task and unavailable disk space', () => {
    const missing = renderModelRecommendations(LOCAL_MODEL_CATALOG, hw, 'nonexistent')
    expect(missing).toContain('No catalog model fits task "nonexistent"')
    const full = renderModelGuide(LOCAL_MODEL_CATALOG, { ...hw, freeDiskGB: 1 })
    expect(full).toContain('disk short')
  })

  it('renders installed model rows and the empty state', () => {
    const rows = renderInstalledModels([
      { tag: 'qwen3.5:4b', selected: true, size: '4.0 GB', contextWindow: 262144, capabilities: 'vision, tools, thinking', details: '4.5B · nvfp4', fit: 'fits comfortably' },
      { tag: 'lfm3:1.7b', selected: false, size: '1.7 GB', contextWindow: undefined, capabilities: undefined, details: '', fit: 'fits comfortably' },
    ])
    expect(rows).toContain('Mice · installed local models (2)')
    expect(rows).toContain('* qwen3.5:4b')
    expect(rows).toContain('256K ctx')
    expect(rows).toContain('4.5B · nvfp4')
    expect(renderInstalledModels([])).toContain('No models installed')
  })
})
