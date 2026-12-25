import { describe, expect, it, vi } from 'vitest'
import { HarnessError } from '@mice-ai/mice-error'
import type { HuggingFaceInstallPlan, HuggingFaceInstallResult } from '@mice-ai/mice-llm-ollama'
import { createInstallHuggingFaceModelTool } from '../src/huggingface-tool.ts'

const file = {
  path: 'model-Q4_K_M.gguf',
  paths: ['model-Q4_K_M.gguf'],
  sizeBytes: 2_000_000_000,
  quant: 'Q4_K_M',
  tag: 'Q4_K_M',
}

const plan: HuggingFaceInstallPlan = {
  source: 'owner/repo',
  ref: { repoId: 'owner/repo', revision: 'main' },
  file,
  companions: [],
  reference: 'hf.co/owner/repo:Q4_K_M',
  precheck: {
    sizeBytes: file.sizeBytes,
    sizeGB: 2,
    downloadSizeBytes: file.sizeBytes,
    downloadSizeGB: 2,
    ramGB: 16,
    minRamGB: 6,
    comfortableRamGB: 10,
    ramFit: 'comfortable',
    freeDiskGB: 50,
    diskRequiredGB: 4.2,
    diskFit: true,
    speed: { level: 'moderate', note: 'roughly 8–20 tokens/sec' },
    canRun: true,
    reasons: [],
  },
  availableTags: ['Q4_K_M'],
}

const result: HuggingFaceInstallResult = {
  ...plan,
  installedName: 'hf.co/owner/repo:Q4_K_M',
  alreadyInstalled: false,
}

function agentStub(model = 'old') {
  let current = { provider: 'local', model }
  const select = vi.fn((selection: { provider: string; model: string }) => { current = { ...selection } })
  const agent = {
    model: {
      current: () => ({ ...current }),
      select,
    },
  }
  return { agent, select, current: () => current }
}

describe('install_hf_model tool', () => {
  it('installs, reports the plan, persists the selection, and switches the session', async () => {
    const install = vi.fn(async (_source, options) => {
      options.onPlan(plan)
      return result
    })
    const persistSelection = vi.fn(async () => {})
    const tool = createInstallHuggingFaceModelTool({ install, persistSelection })
    const state = agentStub()
    const signal = new AbortController().signal
    const output = await tool.execute({ source: 'https://huggingface.co/owner/repo', quant: 'Q4_K_M' }, {
      agent: state.agent,
      signal,
    } as never)
    expect(install).toHaveBeenCalledWith('https://huggingface.co/owner/repo', expect.objectContaining({
      signal,
      quant: 'Q4_K_M',
      force: false,
    }))
    expect(persistSelection).toHaveBeenCalledWith('hf.co/owner/repo:Q4_K_M')
    expect(state.select).toHaveBeenCalledWith({ provider: 'local', model: 'hf.co/owner/repo:Q4_K_M' })
    expect(state.current()).toEqual({ provider: 'local', model: 'hf.co/owner/repo:Q4_K_M' })
    expect(output).toContain('Hugging Face: owner/repo')
    expect(output).toContain('Ollama tag: hf.co/owner/repo:Q4_K_M')
    expect(output).toContain('Installed hf.co/owner/repo:Q4_K_M')
    expect(output).toContain('Switched this session to hf.co/owner/repo:Q4_K_M')
    expect(tool.presentCall?.({ source: 'https://example.test/model' })?.title).toContain('install_hf_model')
    expect(tool.output.render({}, 'done')).toEqual([{ type: 'text', text: 'done' }])
  })

  it('falls back to the local provider when the Agent has no current selection', async () => {
    const persistSelection = vi.fn(async () => {})
    const select = vi.fn()
    const tool = createInstallHuggingFaceModelTool({
      install: async (_source, options) => {
        options.onPlan(plan)
        return result
      },
      persistSelection,
    })
    await tool.execute({ source: 'owner/repo' }, {
      agent: { model: { current: () => undefined, select } },
      signal: new AbortController().signal,
    } as never)
    expect(select).toHaveBeenCalledWith({ provider: 'local', model: 'hf.co/owner/repo:Q4_K_M' })
  })

  it('can install without switching and reports already-installed models', async () => {
    const install = vi.fn(async (_source, options) => {
      options.onPlan(plan)
      return { ...result, alreadyInstalled: true }
    })
    const persistSelection = vi.fn(async () => {})
    const tool = createInstallHuggingFaceModelTool({ install, persistSelection })
    const state = agentStub()
    const output = await tool.execute({ source: 'owner/repo', switch: false, force: true }, {
      agent: state.agent,
      signal: new AbortController().signal,
    } as never)
    expect(install).toHaveBeenCalledWith('owner/repo', expect.objectContaining({ force: true }))
    expect(install.mock.calls[0]?.[1]).not.toHaveProperty('quant')
    expect(persistSelection).not.toHaveBeenCalled()
    expect(state.select).not.toHaveBeenCalled()
    expect(output).toContain('Already installed: hf.co/owner/repo:Q4_K_M')
    expect(output).toContain('Left the current model unchanged; select it later with /models use hf.co/owner/repo:Q4_K_M.')
  })

  it('requires an active Agent', async () => {
    const tool = createInstallHuggingFaceModelTool({
      install: vi.fn(async () => result),
      persistSelection: vi.fn(async () => {}),
    })
    await expect(tool.execute({ source: 'owner/repo' }, { signal: new AbortController().signal } as never))
      .rejects.toMatchObject({ code: 'HF_NO_AGENT' })
  })

  it('adds plan lines to installation errors and preserves cancellation', async () => {
    const tool = createInstallHuggingFaceModelTool({
      install: async (_source, options) => {
        options.onPlan(plan)
        throw new HarnessError('precheck failed: needs more RAM', 'HF_PRECHECK_FAILED')
      },
      persistSelection: vi.fn(async () => {}),
    })
    const state = agentStub()
    await expect(tool.execute({ source: 'owner/repo' }, {
      agent: state.agent,
      signal: new AbortController().signal,
    } as never)).rejects.toMatchObject({
      code: 'HF_PRECHECK_FAILED',
      message: expect.stringContaining('precheck:'),
    })

    const rawTool = createInstallHuggingFaceModelTool({
      install: async () => { throw 'plain-failure' },
      persistSelection: vi.fn(async () => {}),
    })
    await expect(rawTool.execute({ source: 'owner/repo' }, {
      agent: state.agent,
      signal: new AbortController().signal,
    } as never)).rejects.toMatchObject({ code: 'HF_INSTALL_FAILED', message: 'plain-failure' })

    const aborted = new AbortController()
    aborted.abort()
    const abortError = new Error('cancelled')
    const abortTool = createInstallHuggingFaceModelTool({
      install: async () => { throw abortError },
      persistSelection: vi.fn(async () => {}),
    })
    await expect(abortTool.execute({ source: 'owner/repo' }, {
      agent: state.agent,
      signal: aborted.signal,
    } as never)).rejects.toBe(abortError)
  })
})
