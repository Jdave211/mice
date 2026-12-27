import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  diagnoseHuggingFaceSource,
  formatHuggingFaceBytes,
  formatHuggingFacePlan,
  installHuggingFaceModel,
  installHuggingFacePlan,
  isLinkLikeSource,
  parseHuggingFaceSource,
  planHuggingFaceModel,
  precheckHuggingFaceModel,
  probeHuggingFaceHardware,
  resolveHuggingFaceModel,
  type HuggingFaceGgufFile,
  type HuggingFaceInstallPlan,
  type HuggingFaceModelRef,
  type HuggingFaceOllamaClient,
} from '../src/huggingface.ts'

const GB = 1_000_000_000

function gguf(path: string, gigs: number, quant?: string): HuggingFaceGgufFile {
  return {
    path,
    paths: [path],
    sizeBytes: Math.round(gigs * GB),
    ...(quant === undefined ? {} : { quant }),
    tag: quant ?? path.split('/').at(-1) ?? path,
  }
}

function metadataResponse(files: readonly unknown[]): Response {
  return new Response(JSON.stringify(files), { status: 200, headers: { 'content-type': 'application/json' } })
}

function fakeFetch(files: readonly unknown[], onCall?: (url: string, init?: RequestInit) => void): typeof fetch {
  return async (input, init) => {
    onCall?.(String(input), init)
    return metadataResponse(files)
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('parseHuggingFaceSource', () => {
  it('parses model pages, hf.co references, direct GGUF links, and quant suffixes', () => {
    expect(parseHuggingFaceSource('https://huggingface.co/bartowski/Llama-3.2-1B-Instruct-GGUF')).toEqual({
      repoId: 'bartowski/Llama-3.2-1B-Instruct-GGUF',
      revision: 'main',
    })
    expect(parseHuggingFaceSource('hf.co/bartowski/SmolLM2-135M-Instruct-GGUF:Q4_K_M')).toEqual({
      repoId: 'bartowski/SmolLM2-135M-Instruct-GGUF',
      revision: 'main',
      quant: 'Q4_K_M',
    })
    expect(parseHuggingFaceSource('https://www.huggingface.co/owner/repo')).toEqual({
      repoId: 'owner/repo',
      revision: 'main',
    })
    expect(parseHuggingFaceSource('https://hf.co/owner/repo/blob/dev/sub/model-Q4_K_M.gguf')).toEqual({
      repoId: 'owner/repo',
      revision: 'dev',
      filePath: 'sub/model-Q4_K_M.gguf',
      quant: 'Q4_K_M',
    })
    expect(parseHuggingFaceSource('https://huggingface.co/owner/repo/resolve/main/model.gguf')).toEqual({
      repoId: 'owner/repo',
      revision: 'main',
      filePath: 'model.gguf',
      quant: undefined,
    })
    expect(parseHuggingFaceSource('https://huggingface.co/owner/repo?quant=Q5_K_M')).toEqual({
      repoId: 'owner/repo',
      revision: 'main',
      quant: 'Q5_K_M',
    })
    expect(parseHuggingFaceSource('https://huggingface.co/owner/repo:Q8_0?quant=Q4_K_M')).toEqual({
      repoId: 'owner/repo',
      revision: 'main',
      quant: 'Q4_K_M',
    })
    expect(parseHuggingFaceSource('https://huggingface.co/owner/repo/tree/main')).toEqual({
      repoId: 'owner/repo',
      revision: 'main',
    })
    expect(parseHuggingFaceSource('https://huggingface.co/owner/repo/tree/dev/quantized/q4')).toEqual({
      repoId: 'owner/repo',
      revision: 'dev',
      folder: 'quantized/q4',
    })
    expect(parseHuggingFaceSource('https://huggingface.co/owner/repo/tree/main/?quant=Q4_K_M')).toEqual({
      repoId: 'owner/repo',
      revision: 'main',
      quant: 'Q4_K_M',
    })
    expect(parseHuggingFaceSource('owner/repo/', { allowBareRepo: true })).toEqual({
      repoId: 'owner/repo',
      revision: 'main',
    })
    expect(parseHuggingFaceSource('https://huggingface.co/owner/repo/blob')).toBeUndefined()
    expect(parseHuggingFaceSource('https://huggingface.co/owner/repo/blob/dev')).toBeUndefined()
    expect(parseHuggingFaceSource('owner/repo:Q4_K_M', { allowBareRepo: true })).toEqual({
      repoId: 'owner/repo',
      revision: 'main',
      quant: 'Q4_K_M',
    })
  })

  it('rejects non-Hugging Face, malformed, and bare sources without the option', () => {
    expect(parseHuggingFaceSource('')).toBeUndefined()
    expect(parseHuggingFaceSource('owner/repo')).toBeUndefined()
    expect(parseHuggingFaceSource('owner/repo/extra', { allowBareRepo: true })).toBeUndefined()
    expect(parseHuggingFaceSource('not a url')).toBeUndefined()
    expect(parseHuggingFaceSource('https://example.com/owner/repo')).toBeUndefined()
    expect(parseHuggingFaceSource('ftp://huggingface.co/owner/repo')).toBeUndefined()
    expect(parseHuggingFaceSource('http://')).toBeUndefined()
    expect(parseHuggingFaceSource('https://huggingface.co/owner')).toBeUndefined()
    expect(parseHuggingFaceSource('https://huggingface.co/owner/repo/tree')).toBeUndefined()
    expect(parseHuggingFaceSource('https://huggingface.co/owner//repo')).toEqual({
      repoId: 'owner/repo',
      revision: 'main',
    })
    expect(parseHuggingFaceSource('https://huggingface.co/owner/repo/blob')).toBeUndefined()
    expect(parseHuggingFaceSource('https://huggingface.co/owner/repo/blob/dev')).toBeUndefined()
    expect(parseHuggingFaceSource('https://huggingface.co/owner/bad%20repo')).toBeUndefined()
    expect(parseHuggingFaceSource('https://huggingface.co/owner/repo/blob/main/%E0%A4%A')).toBeUndefined()
    expect(parseHuggingFaceSource('https://huggingface.co/owner/repo:bad%20quant')).toBeUndefined()
    expect(parseHuggingFaceSource('https://huggingface.co/owner/repo?quant=bad%20quant')).toEqual({
      repoId: 'owner/repo',
      revision: 'main',
    })
    expect(parseHuggingFaceSource('https://huggingface.co/owner/repo/blob/main/')).toBeUndefined()
    expect(parseHuggingFaceSource('https://huggingface.co/owner/repo:')).toBeUndefined()
    expect(parseHuggingFaceSource('owner/repo:Q4_K_M', { allowBareRepo: true })).toEqual({
      repoId: 'owner/repo',
      revision: 'main',
      quant: 'Q4_K_M',
    })
  })

  it('diagnoses non-model links, unsupported paths, and invalid sources', () => {
    expect(diagnoseHuggingFaceSource('https://huggingface.co/owner/repo')).toBeUndefined()
    expect(diagnoseHuggingFaceSource('https://huggingface.co/datasets/owner/repo')).toMatchObject({
      code: 'HF_NOT_MODEL', message: expect.stringContaining('dataset links are not supported'),
    })
    expect(diagnoseHuggingFaceSource('https://huggingface.co/spaces/owner/repo')).toMatchObject({
      code: 'HF_NOT_MODEL', message: expect.stringContaining('Space links are not supported'),
    })
    expect(diagnoseHuggingFaceSource('https://huggingface.co/models?search=gguf')).toMatchObject({
      code: 'HF_NOT_MODEL', message: expect.stringContaining('model listing links do not identify one repository'),
    })
    expect(diagnoseHuggingFaceSource('https://huggingface.co/papers/1234')).toMatchObject({
      code: 'HF_NOT_MODEL', message: expect.stringContaining('papers links are not model repositories'),
    })
    expect(diagnoseHuggingFaceSource('https://huggingface.co/collections/owner/foo')).toMatchObject({
      code: 'HF_NOT_MODEL', message: expect.stringContaining('collections links are not model repositories'),
    })
    expect(diagnoseHuggingFaceSource('https://huggingface.co/settings/tokens')).toMatchObject({
      code: 'HF_NOT_MODEL', message: expect.stringContaining('/settings links are not model repositories'),
    })
    expect(diagnoseHuggingFaceSource('https://huggingface.co/')).toMatchObject({
      code: 'HF_NOT_MODEL', message: expect.stringContaining('home page is not a model repository'),
    })
    expect(diagnoseHuggingFaceSource('https://huggingface.co/owner')).toMatchObject({
      code: 'HF_NOT_MODEL', message: expect.stringContaining('profile link'),
    })
    expect(diagnoseHuggingFaceSource('https://huggingface.co/owner/repo/tree')).toMatchObject({
      code: 'HF_UNSUPPORTED_LINK', message: expect.stringContaining('must include a revision'),
    })
    expect(diagnoseHuggingFaceSource('https://huggingface.co/owner/repo/blob/main')).toMatchObject({
      code: 'HF_UNSUPPORTED_LINK', message: expect.stringContaining('must include a GGUF file path'),
    })
    expect(diagnoseHuggingFaceSource('https://huggingface.co/owner/repo/blob/main/')).toMatchObject({
      code: 'HF_UNSUPPORTED_LINK', message: expect.stringContaining('must include a GGUF file path'),
    })
    expect(diagnoseHuggingFaceSource('https://huggingface.co/owner/repo/blob')).toMatchObject({
      code: 'HF_UNSUPPORTED_LINK', message: expect.stringContaining('must include a revision'),
    })
    expect(diagnoseHuggingFaceSource('https://huggingface.co/owner/repo/commit/abc')).toMatchObject({
      code: 'HF_UNSUPPORTED_LINK', message: expect.stringContaining('unsupported Hugging Face link'),
    })
    expect(diagnoseHuggingFaceSource('https://huggingface.co/owner/repo/blob/main/%E0%A4%A')).toMatchObject({
      code: 'HF_UNSUPPORTED_LINK', message: expect.stringContaining('invalid URL encoding'),
    })
    expect(diagnoseHuggingFaceSource('https://huggingface.co/owner/bad%20repo')).toMatchObject({
      code: 'HF_UNSUPPORTED_LINK', message: expect.stringContaining('not a valid model repository'),
    })
    expect(diagnoseHuggingFaceSource('https://example.com/owner/repo')).toMatchObject({
      code: 'HF_INVALID_SOURCE', message: expect.stringContaining('not a Hugging Face model source'),
    })
    expect(diagnoseHuggingFaceSource('')).toMatchObject({
      code: 'HF_INVALID_SOURCE', message: expect.stringContaining('not a Hugging Face model source'),
    })
    expect(isLinkLikeSource('https://example.com/x')).toBe(true)
    expect(isLinkLikeSource('hf.co/owner/repo')).toBe(true)
    expect(isLinkLikeSource('huggingface.co')).toBe(true)
    expect(isLinkLikeSource('owner/repo')).toBe(false)
    expect(isLinkLikeSource('qwen3.5:4b')).toBe(false)
  })
})

describe('resolveHuggingFaceModel', () => {
  it('lists GGUF choices, groups split shards, excludes projectors, and parses metadata', async () => {
    const seenUrls: string[] = []
    let seenInit: RequestInit | undefined
    const fetchImpl = fakeFetch([
      null,
      { type: 'directory', path: 'dir' },
      { type: 'file', path: 'README.md', size: 10 },
      { type: 'file', path: 'm-Q4_K_M.gguf', size: 1000 * GB },
      { type: 'file', path: 'm-Q8_0.gguf', lfs: { size: 2000 * GB } },
      { type: 'file', path: 'mmproj-model.gguf', size: 50 * GB },
      { type: 'file', path: 'mmproj-empty.gguf' },
      { type: 'file', path: 'split-IQ4_XS-00002-of-00002.gguf', size: 30 },
      { type: 'file', path: 'split-IQ4_XS-00001-of-00002.gguf', lfs: { size: 20 } },
      { type: 'file', path: 'odd-Q4_0_4_4.gguf' },
      { type: 'file', path: 'm-BF16.gguf', size: 1 },
      { type: 'file', path: 'm-F16.gguf', size: 1 },
      { type: 'file', path: 'm-F32.gguf', size: 1 },
      { type: 'file', path: 'm-FP16.gguf', size: 1 },
      { type: 'file', path: 'm-FP32.gguf', size: 1 },
      { type: 'file', path: 'm-MXFP4.gguf', size: 1 },
      { type: 'file', path: 'plain.gguf', size: 7 },
      { type: 'file', path: 'bad-00001-of-00000.gguf', size: 5 },
      { type: 'file', path: 'bad-00000-of-00001.gguf', size: 6 },
    ], (url, init) => {
      seenUrls.push(url)
      seenInit = init
    })
    const signal = new AbortController().signal
    const resolution = await resolveHuggingFaceModel('huggingface.co/owner/repo:Q8_0', {
      endpoint: 'https://hf.test///',
      token: 'secret-token',
      fetchImpl,
      signal,
    })
    expect(seenUrls).toEqual([
      'https://hf.test/api/models/owner/repo/revision/main',
      'https://hf.test/api/models/owner/repo/tree/main?recursive=true&expand=false',
    ])
    expect(seenInit?.headers).toEqual({ accept: 'application/json', authorization: 'Bearer secret-token' })
    expect(seenInit?.signal).toBe(signal)
    expect(resolution.ref).toEqual({ repoId: 'owner/repo', revision: 'main', quant: 'Q8_0' })
    expect(resolution.files).toMatchObject([
      { path: 'bad-00000-of-00001.gguf', paths: ['bad-00000-of-00001.gguf'], sizeBytes: 6, tag: 'bad-00000-of-00001.gguf' },
      { path: 'bad-00001-of-00000.gguf', paths: ['bad-00001-of-00000.gguf'], sizeBytes: 5, tag: 'bad-00001-of-00000.gguf' },
      { path: 'm-BF16.gguf', quant: 'BF16', tag: 'BF16' },
      { path: 'm-F16.gguf', quant: 'F16', tag: 'F16' },
      { path: 'm-F32.gguf', quant: 'F32', tag: 'F32' },
      { path: 'm-FP16.gguf', quant: 'FP16', tag: 'FP16' },
      { path: 'm-FP32.gguf', quant: 'FP32', tag: 'FP32' },
      { path: 'm-MXFP4.gguf', quant: 'MXFP4', tag: 'MXFP4' },
      { path: 'm-Q4_K_M.gguf', quant: 'Q4_K_M', tag: 'Q4_K_M' },
      { path: 'm-Q8_0.gguf', quant: 'Q8_0', tag: 'Q8_0' },
      { path: 'odd-Q4_0_4_4.gguf', quant: 'Q4_0_4_4', sizeBytes: 0, tag: 'Q4_0_4_4' },
      { path: 'plain.gguf', sizeBytes: 7, tag: 'plain.gguf' },
      { path: 'split-IQ4_XS-00001-of-00002.gguf', paths: ['split-IQ4_XS-00001-of-00002.gguf', 'split-IQ4_XS-00002-of-00002.gguf'], sizeBytes: 50, quant: 'IQ4_XS', tag: 'IQ4_XS' },
    ])
    expect(resolution.files.some(file => file.path.includes('mmproj'))).toBe(false)
    expect(resolution.companions).toEqual([
      { path: 'mmproj-empty.gguf', sizeBytes: 0 },
      { path: 'mmproj-model.gguf', sizeBytes: 50 * GB },
    ])
  })

  it('rejects diffusion and text-to-image repositories with a clear unsupported-model error', async () => {
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input)
      if (url.includes('/revision/main')) {
        return new Response(JSON.stringify({
          pipeline_tag: 'text-to-image',
          library_name: 'diffusers',
          tags: ['diffusers', 'text-to-image', 'gguf', 'comfyui'],
        }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      return metadataResponse([{ type: 'file', path: 'qwen-image-Q4_0.gguf', size: 4 * GB }])
    }
    await expect(resolveHuggingFaceModel('owner/qwen-image', { fetchImpl })).rejects.toMatchObject({
      code: 'HF_UNSUPPORTED_MODEL',
      message: expect.stringContaining('text-to-image model'),
    })
    await expect(resolveHuggingFaceModel('owner/qwen-image', { fetchImpl })).rejects.toThrow(/ComfyUI/)

    const textGeneration: typeof fetch = async (input) => {
      if (String(input).includes('/revision/main')) {
        return new Response(JSON.stringify({
          pipeline_tag: 'text-generation',
          library_name: 'transformers',
          tags: ['gguf', 'text-generation'],
        }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      return metadataResponse([{ type: 'file', path: 'model-Q4_K_M.gguf', size: 2 * GB }])
    }
    await expect(resolveHuggingFaceModel('owner/chat-model', { fetchImpl: textGeneration }))
      .resolves.toMatchObject({ ref: { repoId: 'owner/chat-model' } })
  })

  it('uses HF_ENDPOINT and token environment variables and rejects malformed metadata', async () => {
    vi.stubEnv('HF_ENDPOINT', 'https://env-hf.test/')
    vi.stubEnv('HUGGING_FACE_HUB_TOKEN', 'env-token')
    const seen: Array<{ url: string; auth: unknown }> = []
    vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
      seen.push({ url: String(input), auth: (init?.headers as Record<string, string> | undefined)?.authorization })
      return metadataResponse([{ type: 'file', path: 'm-Q4_K_M.gguf', size: 1 }])
    })
    await expect(resolveHuggingFaceModel('owner/repo')).resolves.toMatchObject({ ref: { repoId: 'owner/repo' } })
    expect(seen).toEqual([
      { url: 'https://env-hf.test/api/models/owner/repo/revision/main', auth: 'Bearer env-token' },
      { url: 'https://env-hf.test/api/models/owner/repo/tree/main?recursive=true&expand=false', auth: 'Bearer env-token' },
    ])

    vi.stubEnv('HF_TOKEN', 'primary-env-token')
    vi.stubGlobal('fetch', fakeFetch([{ type: 'file', path: 'm-Q4_K_M.gguf', size: 1 }]))
    let seenAuth: unknown
    vi.stubGlobal('fetch', async (_input: string | URL | Request, init?: RequestInit) => {
      seenAuth = (init?.headers as Record<string, string> | undefined)?.authorization
      return metadataResponse([{ type: 'file', path: 'm-Q4_K_M.gguf', size: 1 }])
    })
    await resolveHuggingFaceModel('owner/repo', { token: 'option-token' })
    expect(seenAuth).toBe('Bearer option-token')

    vi.stubEnv('HF_TOKEN', '')
    vi.stubEnv('HUGGING_FACE_HUB_TOKEN', '   ')
    let plainHeaders: unknown
    vi.stubGlobal('fetch', async (_input: string | URL | Request, init?: RequestInit) => {
      plainHeaders = init?.headers
      return metadataResponse([{ type: 'file', path: 'm-Q4_K_M.gguf', size: 1 }])
    })
    await resolveHuggingFaceModel('owner/repo')
    expect(plainHeaders).toEqual({ accept: 'application/json' })
  })

  it('maps fetch, HTTP, JSON, and empty-repository failures', async () => {
    const call = async (fetchImpl: typeof fetch, source = 'owner/repo'): Promise<unknown> =>
      await resolveHuggingFaceModel(source, { fetchImpl })
    await expect(call(fakeFetch([]))).rejects.toMatchObject({ code: 'HF_NO_GGUF' })
    await expect(call(async () => { throw new Error('offline') })).rejects.toMatchObject({ code: 'HF_NETWORK_ERROR', message: expect.stringContaining('offline') })
    await expect(call(async () => { throw 'offline-text' })).rejects.toMatchObject({ code: 'HF_NETWORK_ERROR', message: expect.stringContaining('offline-text') })
    await expect(call(async () => new Response('no', { status: 401 }))).rejects.toMatchObject({ code: 'HF_ACCESS_DENIED' })
    await expect(call(async () => new Response('no', { status: 403 }))).rejects.toMatchObject({ code: 'HF_ACCESS_DENIED' })
    await expect(call(async () => new Response('no', { status: 404 }))).rejects.toMatchObject({ code: 'HF_NOT_FOUND' })
    await expect(call(async () => new Response('no', { status: 429 }))).rejects.toMatchObject({ code: 'HF_RATE_LIMITED', message: expect.stringContaining('rate limited') })
    await expect(call(async () => new Response('no', { status: 500 }))).rejects.toMatchObject({ code: 'HF_REQUEST_FAILED' })
    await expect(call(async () => new Response('not-json', { status: 200 }))).rejects.toMatchObject({ code: 'HF_INVALID_RESPONSE' })
    await expect(call(fakeFetch([{ type: 'file', path: 'not-gguf.bin', size: 1 }]))).rejects.toMatchObject({ code: 'HF_NO_GGUF' })
    await expect(call(async () => new Response('{}', { status: 200 }))).rejects.toMatchObject({ code: 'HF_INVALID_RESPONSE' })
    await expect(call(fakeFetch([{ type: 'file', path: 'm.gguf', size: 1 }]), 'not-hf')).rejects.toMatchObject({ code: 'HF_INVALID_SOURCE' })
    await expect(call(fakeFetch([]), 'https://huggingface.co/datasets/owner/repo')).rejects.toMatchObject({
      code: 'HF_NOT_MODEL', message: expect.stringContaining('dataset links are not supported'),
    })
  })

  it('supports tree-folder links and reports projector, folder, and direct-file link errors', async () => {
    const files = [
      { type: 'file', path: 'q4/model-Q4_K_M.gguf', size: 2 * GB },
      { type: 'file', path: 'q8/model-Q8_0.gguf', size: 4 * GB },
      { type: 'file', path: 'mmproj-model.gguf', size: 500_000_000 },
    ]
    const scoped = await resolveHuggingFaceModel('https://huggingface.co/owner/repo/tree/main/q4', { fetchImpl: fakeFetch(files) })
    expect(scoped.ref).toEqual({ repoId: 'owner/repo', revision: 'main', folder: 'q4' })
    expect(scoped.files.map(file => file.path)).toEqual(['q4/model-Q4_K_M.gguf'])
    expect(scoped.companions).toEqual([{ path: 'mmproj-model.gguf', sizeBytes: 500_000_000 }])
    await expect(resolveHuggingFaceModel('https://huggingface.co/owner/repo/tree/main/empty', { fetchImpl: fakeFetch(files) }))
      .rejects.toMatchObject({ code: 'HF_NO_GGUF', message: expect.stringContaining('under "empty"') })
    await expect(resolveHuggingFaceModel('owner/repo', {
      fetchImpl: fakeFetch([{ type: 'file', path: 'mmproj-model.gguf', size: 500_000_000 }]),
    })).rejects.toMatchObject({ code: 'HF_NO_GGUF', message: expect.stringContaining('only projector (mmproj)') })
    await expect(resolveHuggingFaceModel('https://huggingface.co/owner/repo/blob/main/README.md', { fetchImpl: fakeFetch(files) }))
      .rejects.toMatchObject({ code: 'HF_FILE_NOT_FOUND', message: expect.stringContaining('not a .gguf model file') })
    await expect(resolveHuggingFaceModel('https://huggingface.co/owner/repo/blob/main/mmproj-model.gguf', { fetchImpl: fakeFetch(files) }))
      .rejects.toMatchObject({ code: 'HF_FILE_NOT_FOUND', message: expect.stringContaining('projector (mmproj) companion') })
    await expect(resolveHuggingFaceModel({
      repoId: 'owner/repo', revision: 'main', folder: 'q4', filePath: 'q8/model-Q8_0.gguf',
    }, { fetchImpl: fakeFetch(files) })).rejects.toMatchObject({
      code: 'HF_FILE_NOT_FOUND', message: expect.stringContaining('outside the linked folder "q4"'),
    })
  })

  it('rejects invalid, mismatched, duplicated, and incomplete split GGUF shards', async () => {
    const resolve = (paths: readonly string[]): Promise<unknown> => resolveHuggingFaceModel('owner/repo', {
      fetchImpl: fakeFetch(paths.map(path => ({ type: 'file', path, size: GB }))),
    })
    await expect(resolve(['m-00003-of-00002.gguf'])).rejects.toMatchObject({
      code: 'HF_INCOMPLETE_SHARDS', message: expect.stringContaining('exceeds total'),
    })
    await expect(resolve(['m-00001-of-00002.gguf', 'm-00002-of-00003.gguf'])).rejects.toMatchObject({
      code: 'HF_INCOMPLETE_SHARDS', message: expect.stringContaining('inconsistent'),
    })
    await expect(resolve(['m-00001-of-00002.gguf', 'm-00001-of-00002.gguf'])).rejects.toMatchObject({
      code: 'HF_INCOMPLETE_SHARDS', message: expect.stringContaining('duplicated'),
    })
    await expect(resolve(['m-00001-of-00002.gguf'])).rejects.toMatchObject({
      code: 'HF_INCOMPLETE_SHARDS', message: expect.stringContaining('expected shards 1-2, found 1'),
    })
  })

  it('accepts an already-parsed reference object', async () => {
    const ref: HuggingFaceModelRef = { repoId: 'owner/repo', revision: 'dev', quant: 'Q8_0' }
    const resolution = await resolveHuggingFaceModel(ref, { fetchImpl: fakeFetch([{ type: 'file', path: 'm-Q8_0.gguf', size: 1 }]) })
    expect(resolution.ref).toBe(ref)
  })
})

describe('Hugging Face prechecks and formatting', () => {
  it('formats byte counts and probes local hardware', () => {
    expect(formatHuggingFaceBytes(1_500_000_000)).toBe('1.5 GB')
    expect(formatHuggingFaceBytes(12_345_678)).toBe('12 MB')
    expect(formatHuggingFaceBytes(1234)).toBe('1 KB')
    const dir = mkdtempSync(join(tmpdir(), 'mice-hf-'))
    try {
      const hardware = probeHuggingFaceHardware(dir)
      expect(hardware.ramGB).toBeGreaterThan(0)
      expect(hardware.freeDiskGB).toBeGreaterThanOrEqual(0)
      expect(hardware.platform).toBe(process.platform)
      expect(hardware.arch).toBe(process.arch)
      const missing = probeHuggingFaceHardware(join(dir, 'missing'))
      expect(missing.freeDiskGB).toBeUndefined()
      vi.stubEnv('OLLAMA_MODELS', dir)
      expect(probeHuggingFaceHardware().freeDiskGB).toBeGreaterThanOrEqual(0)
      vi.stubEnv('OLLAMA_MODELS', '')
      vi.unstubAllEnvs()
      expect(probeHuggingFaceHardware().freeDiskGB).toBeGreaterThanOrEqual(0)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('computes RAM, disk, and speed verdicts', () => {
    const file = gguf('Foo-3B-Q4_K_M.gguf', 3, 'Q4_K_M')
    const comfortable = precheckHuggingFaceModel(file, 'owner/Foo-3B-GGUF', { ramGB: 16, freeDiskGB: 20 })
    expect(comfortable).toMatchObject({ ramFit: 'comfortable', minRamGB: 7, comfortableRamGB: 11, diskFit: true, canRun: true, reasons: [] })
    expect(comfortable.speed.level).toBe('moderate')

    const tight = precheckHuggingFaceModel(file, 'owner/Foo-3B-GGUF', { ramGB: 8, freeDiskGB: 20 })
    expect(tight.ramFit).toBe('tight')
    expect(tight.canRun).toBe(true)
    expect(tight.reasons.join(' ')).toContain('tight RAM fit')

    const tooLarge = precheckHuggingFaceModel(gguf('Foo-20B-Q4_K_M.gguf', 20, 'Q4_K_M'), 'owner/Foo-20B-GGUF', { ramGB: 8, freeDiskGB: 1 })
    expect(tooLarge).toMatchObject({ ramFit: 'too-large', diskFit: false, canRun: false })
    expect(tooLarge.speed.level).toBe('unlikely')
    expect(tooLarge.reasons.join(' ')).toContain('needs about 24 GB RAM')
    expect(tooLarge.reasons.join(' ')).toContain('free disk')

    const diskUnknown = precheckHuggingFaceModel(file, 'owner/Foo-3B-GGUF', { ramGB: 16 })
    expect(diskUnknown.diskFit).toBe(true)
    expect(diskUnknown.freeDiskGB).toBeUndefined()

    expect(precheckHuggingFaceModel(gguf('Small-1B-Q4_K_M.gguf', 1, 'Q4_K_M'), 'owner/Small-1B', { ramGB: 16, freeDiskGB: 20 }).speed.level).toBe('fast')
    expect(precheckHuggingFaceModel(gguf('Mid-Q4_K_M.gguf', 6, 'Q4_K_M'), 'owner/Mid', { ramGB: 32, freeDiskGB: 20 }).speed.level).toBe('slow')
    expect(precheckHuggingFaceModel(gguf('Big-Q4_K_M.gguf', 12, 'Q4_K_M'), 'owner/Big', { ramGB: 32, freeDiskGB: 20 }).speed.level).toBe('very-slow')
    const moe = precheckHuggingFaceModel(gguf('Qwen3-30B-A3B-Q4_K_M.gguf', 18, 'Q4_K_M'), 'owner/Qwen3-30B-A3B-GGUF', { ramGB: 32, freeDiskGB: 50 })
    expect(moe.speed).toMatchObject({ level: 'moderate', activeParametersB: 3, totalParametersB: 30 })
    const zeroParams = precheckHuggingFaceModel(gguf('model-0B-A0B.gguf', 2, 'Q4_K_M'), 'owner/model-0B', { ramGB: 16, freeDiskGB: 20 })
    expect(zeroParams.speed.activeParametersB).toBeUndefined()
    expect(zeroParams.speed.totalParametersB).toBeUndefined()
  })

  it('formats install plans across fit and disk states', () => {
    const file = gguf('m-Q4_K_M.gguf', 2, 'Q4_K_M')
    const basePlan: HuggingFaceInstallPlan = {
      source: 'owner/repo',
      ref: { repoId: 'owner/repo', revision: 'main' },
      file,
      companions: [],
      reference: 'hf.co/owner/repo:Q4_K_M',
      precheck: precheckHuggingFaceModel(file, 'owner/repo', { ramGB: 16, freeDiskGB: 20 }),
      availableTags: ['Q4_K_M'],
    }
    expect(formatHuggingFacePlan(basePlan).join('\n')).toContain('fits comfortably')
    expect(formatHuggingFacePlan(basePlan).join('\n')).toContain('disk ok')
    const withCompanion = formatHuggingFacePlan({
      ...basePlan,
      companions: [{ path: 'mmproj-model.gguf', sizeBytes: 500_000_000 }],
      precheck: precheckHuggingFaceModel(file, 'owner/repo', { ramGB: 16, freeDiskGB: 20 }, 500_000_000),
    }).join('\n')
    expect(withCompanion).toContain('companions: mmproj-model.gguf (500 MB)')
    expect(withCompanion).toContain('needs ~4.8 GB')
    expect(precheckHuggingFaceModel(file, 'owner/repo', { ramGB: 16, freeDiskGB: 3 }, 500_000_000)).toMatchObject({
      sizeBytes: 2 * GB,
      sizeGB: 2,
      downloadSizeBytes: 2.5 * GB,
      downloadSizeGB: 2.5,
      diskRequiredGB: 4.8,
      diskFit: false,
    })
    expect(formatHuggingFacePlan({
      ...basePlan,
      availableTags: ['Q4_K_M', 'Q6_K', 'Q8_0'],
    }).join('\n')).toContain('available quants: Q4_K_M, Q6_K, Q8_0 (choose with :tag or --quant)')
    const tight = formatHuggingFacePlan({
      ...basePlan,
      precheck: precheckHuggingFaceModel(file, 'owner/repo', { ramGB: 8, freeDiskGB: 1 }),
    }).join('\n')
    expect(tight).toContain('tight fit')
    expect(tight).toContain('disk short')
    const tooLarge = formatHuggingFacePlan({
      ...basePlan,
      file: { ...file, paths: ['m-Q4_K_M-00001-of-00002.gguf', 'm-Q4_K_M-00002-of-00002.gguf'] },
      precheck: precheckHuggingFaceModel(gguf('m-Q4_K_M.gguf', 20, 'Q4_K_M'), 'owner/repo', { ramGB: 8 }),
    }).join('\n')
    expect(tooLarge).toContain('too large')
    expect(tooLarge).toContain('2 shards')
    expect(tooLarge).toContain('disk free unknown')
  })
})

describe('Hugging Face planning and installation', () => {
  const repoFiles = [
    { type: 'file', path: 'm-Q8_0.gguf', size: 4 * GB },
    { type: 'file', path: 'm-Q4_K_M.gguf', size: 2 * GB },
    { type: 'file', path: 'm-Q4_K_S.gguf', size: 1 * GB },
  ]

  it('lists each available quant once when duplicate files share a quantization tag', async () => {
    const hardware = { ramGB: 16, freeDiskGB: 50 }
    const plan = await planHuggingFaceModel('owner/repo', {
      fetchImpl: fakeFetch([
        { type: 'file', path: 'v1/m-Q4_K_M.gguf', size: 2 * GB },
        { type: 'file', path: 'v2/m-Q4_K_M.gguf', size: 2 * GB },
        { type: 'file', path: 'v1/m-Q8_0.gguf', size: 4 * GB },
      ]),
      hardware,
    })
    expect(plan.availableTags).toEqual(['Q4_K_M', 'Q8_0'])
    expect(formatHuggingFacePlan(plan).join('\n')).toContain('available quants: Q4_K_M, Q8_0 (choose with :tag or --quant)')
  })

  it('selects the preferred fitting quant, an explicit quant, or a direct file', async () => {
    const hardware = { ramGB: 16, freeDiskGB: 50 }
    const defaultPlan = await planHuggingFaceModel('owner/repo', { fetchImpl: fakeFetch(repoFiles), hardware })
    expect(defaultPlan.reference).toBe('hf.co/owner/repo:Q4_K_M')
    expect(defaultPlan.availableTags).toEqual(['Q4_K_M', 'Q4_K_S', 'Q8_0'])

    const quantPlan = await planHuggingFaceModel('https://huggingface.co/owner/repo:Q8_0', { fetchImpl: fakeFetch(repoFiles), hardware })
    expect(quantPlan.reference).toBe('hf.co/owner/repo:Q8_0')
    const lowercaseQuant = await planHuggingFaceModel('owner/repo', { fetchImpl: fakeFetch(repoFiles), hardware, quant: 'q4_k_s' })
    expect(lowercaseQuant.reference).toBe('hf.co/owner/repo:Q4_K_S')
    const unknownQuant = await planHuggingFaceModel('owner/repo', {
      fetchImpl: fakeFetch([
        { type: 'file', path: 'a-IQ4_XS.gguf', size: 2 * GB },
        { type: 'file', path: 'b-IQ4_XS.gguf', size: GB },
      ]),
      hardware,
    })
    expect(unknownQuant.file.path).toBe('b-IQ4_XS.gguf')
    expect(unknownQuant.reference).toBe('hf.co/owner/repo:IQ4_XS')
    await expect(planHuggingFaceModel('owner/repo:Q2_K', { fetchImpl: fakeFetch(repoFiles), hardware }))
      .rejects.toMatchObject({ code: 'HF_QUANT_NOT_FOUND', message: expect.stringContaining('"q2_k"') })
    const filenameQuant = await planHuggingFaceModel('owner/repo', { fetchImpl: fakeFetch(repoFiles), hardware, quant: 'm-Q8_0.gguf' })
    expect(filenameQuant.reference).toBe('hf.co/owner/repo:Q8_0')
    const pathQuant = await planHuggingFaceModel('owner/repo', { fetchImpl: fakeFetch([{ type: 'file', path: 'sub/m-Q8_0.gguf', size: GB }, ...repoFiles]), hardware, quant: 'sub/m-Q8_0.gguf' })
    expect(pathQuant.reference).toBe('hf.co/owner/repo:Q8_0')

    const direct = await planHuggingFaceModel('https://huggingface.co/owner/repo/blob/main/m-Q8_0.gguf', { fetchImpl: fakeFetch(repoFiles), hardware })
    expect(direct.reference).toBe('hf.co/owner/repo:Q8_0')
    await expect(planHuggingFaceModel('owner/repo', { fetchImpl: fakeFetch(repoFiles), hardware, quant: 'Q2_K' }))
      .rejects.toMatchObject({ code: 'HF_QUANT_NOT_FOUND', message: expect.stringContaining('Q4_K_M') })
    await expect(planHuggingFaceModel('https://huggingface.co/owner/repo/blob/main/missing.gguf', { fetchImpl: fakeFetch(repoFiles), hardware }))
      .rejects.toMatchObject({ code: 'HF_FILE_NOT_FOUND' })
    await expect(planHuggingFaceModel('https://huggingface.co/owner/repo/blob/main/', { fetchImpl: fakeFetch(repoFiles), hardware }))
      .rejects.toMatchObject({ code: 'HF_UNSUPPORTED_LINK' })
  })

  it('chooses a smaller fitting quant when the preferred one is too large, and honors force', async () => {
    const files = [
      { type: 'file', path: 'm-Q4_K_M.gguf', size: 10 * GB },
      { type: 'file', path: 'm-Q4_K_S.gguf', size: 2 * GB },
    ]
    const fitting = await planHuggingFaceModel('owner/repo', { fetchImpl: fakeFetch(files), hardware: { ramGB: 10, freeDiskGB: 50 } })
    expect(fitting.file.path).toBe('m-Q4_K_S.gguf')
    expect(fitting.precheck.canRun).toBe(true)
    const forced = await planHuggingFaceModel('owner/repo', { fetchImpl: fakeFetch(files), hardware: { ramGB: 10, freeDiskGB: 50 }, force: true })
    expect(forced.file.path).toBe('m-Q4_K_M.gguf')
    expect(forced.precheck.canRun).toBe(false)
    const noneFit = await planHuggingFaceModel('owner/repo', { fetchImpl: fakeFetch(files), hardware: { ramGB: 2, freeDiskGB: 50 } })
    expect(noneFit.file.path).toBe('m-Q4_K_S.gguf')
    expect(noneFit.precheck.canRun).toBe(false)
  })

  it('includes companion projector size in the download plan, precheck, and quant choice', async () => {
    const files = [
      { type: 'file', path: 'm-Q4_K_M.gguf', size: 10 * GB },
      { type: 'file', path: 'm-Q4_K_S.gguf', size: 2 * GB },
      { type: 'file', path: 'mmproj-model.gguf', size: 4 * GB },
    ]
    const planned = await planHuggingFaceModel('owner/repo', {
      fetchImpl: fakeFetch(files),
      hardware: { ramGB: 16, freeDiskGB: 9 },
    })
    expect(planned.file.path).toBe('m-Q4_K_S.gguf')
    expect(planned.companions).toEqual([{ path: 'mmproj-model.gguf', sizeBytes: 4 * GB }])
    expect(planned.precheck).toMatchObject({
      sizeGB: 2,
      downloadSizeBytes: 6 * GB,
      downloadSizeGB: 6,
      diskRequiredGB: 8.6,
      diskFit: true,
    })
    const forced = await planHuggingFaceModel('owner/repo', {
      fetchImpl: fakeFetch(files),
      hardware: { ramGB: 16, freeDiskGB: 9 },
      force: true,
    })
    expect(forced.file.path).toBe('m-Q4_K_M.gguf')
    expect(forced.precheck).toMatchObject({ downloadSizeGB: 14, diskRequiredGB: 17.4, diskFit: false })
  })

  it('uses probed hardware and preserves parsed source text', async () => {
    const ref: HuggingFaceModelRef = { repoId: 'owner/repo', revision: 'main', filePath: 'm-Q4_K_M.gguf' }
    const dir = mkdtempSync(join(tmpdir(), 'mice-hf-plan-'))
    try {
      const planned = await planHuggingFaceModel(ref, { fetchImpl: fakeFetch(repoFiles), diskPath: dir })
      expect(planned.source).toBe('owner/repo/m-Q4_K_M.gguf')
      expect(planned.precheck.ramGB).toBeGreaterThan(0)
      const textRef: HuggingFaceModelRef = { repoId: 'owner/repo', revision: 'main' }
      const plannedText = await planHuggingFaceModel(textRef, { fetchImpl: fakeFetch(repoFiles), diskPath: dir })
      expect(plannedText.source).toBe('owner/repo')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('plans source objects without filePath and honors HF_ENDPOINT', async () => {
    const ref: HuggingFaceModelRef = { repoId: 'owner/repo', revision: 'dev', quant: 'Q8_0' }
    vi.stubEnv('HF_ENDPOINT', 'https://override.test')
    let seenUrl = ''
    const planned = await planHuggingFaceModel(ref, {
      hardware: { ramGB: 16, freeDiskGB: 50 },
      fetchImpl: async (input) => {
        seenUrl = String(input)
        return metadataResponse(repoFiles)
      },
    })
    expect(seenUrl).toContain('https://override.test/api/models/owner/repo/tree/dev')
    expect(planned.reference).toBe('hf.co/owner/repo:Q8_0')
    expect(planned.source).toBe('owner/repo')
  })

  it('installs, verifies the exact tag, reuses an installed model, and reports precheck failures', async () => {
    const hardware = { ramGB: 16, freeDiskGB: 50 }
    let installed = false
    const pull = vi.fn<HuggingFaceOllamaClient['pull']>(async (_model, onProgress) => {
      onProgress({ status: 'pulling', total: 10, completed: 5 })
      installed = true
    })
    const listTags = vi.fn<HuggingFaceOllamaClient['listTags']>(async () => installed ? [{ name: 'hf.co/owner/repo:Q4_K_M', model: 'hf.co/owner/repo:Q4_K_M' }] : [])
    const progress: unknown[] = []
    const plans: string[] = []
    const result = await installHuggingFaceModel({ pull, listTags }, 'owner/repo', {
      fetchImpl: fakeFetch(repoFiles),
      hardware,
      onPlan: (plan) => { plans.push(plan.reference) },
      onProgress: (record) => { progress.push(record) },
    })
    expect(result).toMatchObject({ installedName: 'hf.co/owner/repo:Q4_K_M', alreadyInstalled: false })
    expect(plans).toEqual(['hf.co/owner/repo:Q4_K_M'])
    expect(pull).toHaveBeenCalledWith('hf.co/owner/repo:Q4_K_M', expect.any(Function), undefined)
    expect(progress).toEqual([{ status: 'pulling', total: 10, completed: 5 }])

    const alreadyPull = vi.fn<HuggingFaceOllamaClient['pull']>(async () => {})
    const already = await installHuggingFaceModel({
      pull: alreadyPull,
      listTags: async () => [{ name: 'Alias', model: 'hf.co/owner/repo:Q4_K_M' }],
    }, 'owner/repo', { fetchImpl: fakeFetch(repoFiles), hardware })
    expect(already).toMatchObject({ installedName: 'Alias', alreadyInstalled: true })
    expect(alreadyPull).not.toHaveBeenCalled()

    const refusedPull = vi.fn<HuggingFaceOllamaClient['pull']>(async () => {})
    const refusedDeps: HuggingFaceOllamaClient = {
      pull: refusedPull,
      listTags: async () => [],
    }
    await expect(installHuggingFaceModel(refusedDeps, 'owner/repo', {
      fetchImpl: fakeFetch(repoFiles),
      hardware: { ramGB: 2, freeDiskGB: 50 },
    })).rejects.toMatchObject({ code: 'HF_PRECHECK_FAILED' })
    expect(refusedPull).not.toHaveBeenCalled()

    const fullDiskPull = vi.fn<HuggingFaceOllamaClient['pull']>(async () => {})
    const fullDiskDeps: HuggingFaceOllamaClient = {
      pull: fullDiskPull,
      listTags: async () => [],
    }
    await expect(installHuggingFaceModel(fullDiskDeps, 'owner/repo', {
      fetchImpl: fakeFetch(repoFiles),
      hardware: { ramGB: 16, freeDiskGB: 0.5 },
      force: true,
    })).rejects.toMatchObject({
      code: 'HF_DISK_INSUFFICIENT',
      message: expect.stringContaining('Free disk space before installing'),
    })
    expect(fullDiskPull).not.toHaveBeenCalled()

    const forcedInstalled = { value: false }
    const forcedPull = vi.fn<HuggingFaceOllamaClient['pull']>(async () => { forcedInstalled.value = true })
    const forcedDeps: HuggingFaceOllamaClient = {
      pull: forcedPull,
      listTags: async () => forcedInstalled.value ? [{ name: 'hf.co/owner/repo:Q4_K_M' }] : [],
    }
    const forced = await installHuggingFacePlan(forcedDeps, await planHuggingFaceModel('owner/repo', {
      fetchImpl: fakeFetch(repoFiles),
      hardware: { ramGB: 2, freeDiskGB: 50 },
      force: true,
    }), { force: true })
    expect(forced.installedName).toBe('hf.co/owner/repo:Q4_K_M')
    expect(forcedPull).toHaveBeenCalledTimes(1)
  })

  it('cleans unfinished blobs on disk-full pulls and hints for access-denied Ollama pulls', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mice-hf-blobs-'))
    const models = join(dir, 'models')
    try {
      const manifests = join(models, 'manifests', 'registry.ollama.ai', 'library', 'demo')
      const blobs = join(models, 'blobs')
      mkdirSync(manifests, { recursive: true })
      mkdirSync(blobs, { recursive: true })
      const usedDigest = `sha256:${'a'.repeat(64)}`
      const trackedDigest = `sha256:${'b'.repeat(64)}`
      writeFileSync(join(manifests, 'Q4_K_M'), JSON.stringify({ config: { digest: usedDigest }, layers: [{ digest: usedDigest }] }))
      writeFileSync(join(blobs, `sha256-${'a'.repeat(64)}`), Buffer.alloc(10))
      writeFileSync(join(blobs, `sha256-${'b'.repeat(64)}`), Buffer.alloc(1000))
      writeFileSync(join(blobs, `sha256-${'b'.repeat(64)}-partial`), Buffer.alloc(500))
      vi.stubEnv('OLLAMA_MODELS', models)
      const hardware = { ramGB: 16, freeDiskGB: 50 }
      const plan = await planHuggingFaceModel('owner/repo', { fetchImpl: fakeFetch(repoFiles), hardware })
      const diskPull = vi.fn<HuggingFaceOllamaClient['pull']>(async (_model, onProgress) => {
        onProgress({ status: 'pulling', digest: trackedDigest, total: 1000, completed: 100 })
        throw new Error('write /blobs: no space left on device')
      })
      await expect(installHuggingFacePlan({ pull: diskPull, listTags: async () => [] }, plan)).rejects.toMatchObject({
        code: 'HF_DISK_FULL', message: expect.stringContaining('Removed 2 KB of unfinished download data'),
      })
      expect(existsSync(join(blobs, `sha256-${'a'.repeat(64)}`))).toBe(true)
      expect(existsSync(join(blobs, `sha256-${'b'.repeat(64)}`))).toBe(false)
      expect(existsSync(join(blobs, `sha256-${'b'.repeat(64)}-partial`))).toBe(false)

      const authPull = vi.fn<HuggingFaceOllamaClient['pull']>(async () => {
        throw new Error('pull model manifest: 401 Unauthorized')
      })
      await expect(installHuggingFacePlan({ pull: authPull, listTags: async () => [] }, plan)).rejects.toMatchObject({
        code: 'HF_PULL_ACCESS_DENIED', message: expect.stringContaining('HF_TOKEN'),
      })

      const noLocationPull = vi.fn<HuggingFaceOllamaClient['pull']>(async () => {
        throw new Error('http: no Location header in response')
      })
      await expect(installHuggingFacePlan({ pull: noLocationPull, listTags: async () => [] }, plan)).rejects.toMatchObject({
        code: 'HF_PULL_NO_LOCATION',
        message: expect.stringContaining('known Ollama bug'),
      })

      const genericPull = vi.fn<HuggingFaceOllamaClient['pull']>(async () => {
        throw new Error('network reset')
      })
      await expect(installHuggingFacePlan({ pull: genericPull, listTags: async () => [] }, plan)).rejects.toThrow('network reset')

      const noDigestPull = vi.fn<HuggingFaceOllamaClient['pull']>(async () => {
        throw new Error('disk full')
      })
      await expect(installHuggingFacePlan({ pull: noDigestPull, listTags: async () => [] }, plan)).rejects.toMatchObject({
        code: 'HF_DISK_FULL', message: expect.not.stringContaining('Removed'),
      })

      const controller = new AbortController()
      controller.abort()
      const abortPull = vi.fn<HuggingFaceOllamaClient['pull']>(async () => {
        throw new Error('aborted pull')
      })
      await expect(installHuggingFacePlan({ pull: abortPull, listTags: async () => [] }, plan, { signal: controller.signal }))
        .rejects.toThrow('aborted pull')

      const corrupt = join(dir, 'corrupt')
      mkdirSync(join(corrupt, 'manifests', 'registry.ollama.ai'), { recursive: true })
      writeFileSync(join(corrupt, 'manifests', 'registry.ollama.ai', 'bad'), '{invalid')
      vi.stubEnv('OLLAMA_MODELS', corrupt)
      const cleanupFailsPull = vi.fn<HuggingFaceOllamaClient['pull']>(async (_model, onProgress) => {
        onProgress({ status: 'pulling', digest: trackedDigest, total: 1000, completed: 100 })
        throw new Error('no space left on device')
      })
      await expect(installHuggingFacePlan({ pull: cleanupFailsPull, listTags: async () => [] }, plan)).rejects.toMatchObject({
        code: 'HF_DISK_FULL', message: expect.not.stringContaining('Removed'),
      })
    } finally {
      vi.unstubAllEnvs()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('rejects unverified pulls and default progress callbacks', async () => {
    const pull = vi.fn<HuggingFaceOllamaClient['pull']>(async (_model, onProgress) => {
      onProgress({ status: 'pulling', total: 10, completed: 5 })
    })
    const listTags = vi.fn<HuggingFaceOllamaClient['listTags']>(async () => [])
    const deps: HuggingFaceOllamaClient = { pull, listTags }
    const plan = await planHuggingFaceModel('owner/repo', {
      fetchImpl: fakeFetch(repoFiles),
      hardware: { ramGB: 16, freeDiskGB: 50 },
    })
    await expect(installHuggingFacePlan(deps, plan)).rejects.toMatchObject({ code: 'HF_INSTALL_UNVERIFIED' })
    expect(pull).toHaveBeenCalledTimes(1)
    expect(listTags).toHaveBeenCalledTimes(2)

    const aliasDeps: HuggingFaceOllamaClient = {
      pull: async (_model, onProgress) => { onProgress({ status: 'pulling' }) },
      listTags: (() => {
        let calls = 0
        return async () => {
          calls += 1
          return calls === 1 ? [] : [{ name: 'Alias', model: plan.reference }]
        }
      })(),
    }
    await expect(installHuggingFaceModel(aliasDeps, 'owner/repo', {
      fetchImpl: fakeFetch(repoFiles),
      hardware: { ramGB: 16, freeDiskGB: 50 },
    })).resolves.toMatchObject({ installedName: 'Alias', alreadyInstalled: false })
  })
})
