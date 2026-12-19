/** Profile patch edits and credential updates reach the next real adapter request. */

import { mockMiceDomain } from '../../../test-support/llm-mock-server/tests/compat-domain.ts'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@mice-ai/cordis'
import Loader from '@mice-ai/cordis-plugin-loader'
import Include from '@mice-ai/cordis-plugin-include'
import LlmRuntime from '@mice-ai/mice-llm'
import PersistedSessionDataService from '@mice-ai/mice-session-data-persisted'
import SessionProjectionRegistry from '@mice-ai/mice-session-projection'
import AgentRegistry from '@mice-ai/mice-agent'
import { type SessionId } from '@mice-ai/mice-session'
import SessionStore from '@mice-ai/mice-session-store'
import { credentialRef } from '@mice-ai/mice-credentials'
import LocalCredentialProvider from '@mice-ai/mice-credentials-local'
import { profileComposition } from '../../../settings/settings/tests/profile-composition.ts'
import { getOrCreateAnonymousUserId } from '@mice-ai/mice-anonymous-user-id'
import MiceLlmApiExtensionRegistry from '@mice-ai/mice-compat-llm-api-extensions'
import * as SessionLogMice from '@mice-ai/mice-session-log-compat'
import * as MicePluginPackageInventory from '@mice-ai/mice-plugin-package-inventory-compat'
import * as LlmMice from '@mice-ai/mice-llm-compat-api-key'
import MiceAuth from '@mice-ai/mice-compat-auth'
import { assemble } from './assemble.ts'
import { closeMockServers, mockServer, textEvents } from './mock-server.ts'
import { sourceModuleLoader } from './helpers.ts'
import { brandString } from '@mice-ai/mice-brand'
import { createLiveSession } from '@mice-ai/mice-agent-loop-testkit'

declare module '@mice-ai/mice-llm/types' {
  interface LlmRequestPurposeMap {
    'test-upload-exclusion': true
  }
}

const uploadExclusion = {
  name: 'test-upload-exclusion',
  inject: ['sessionLogMice'],
  apply(ctx: Context) {
    ctx.sessionLogMice.registerExclusion(request => request.purpose === 'test-upload-exclusion')
  },
}

const NS = 'llm-compat'
const KEY_REF = credentialRef('MICE_API_KEY')

let root: string | undefined
let context: Context | undefined

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  if (root !== undefined) await rm(root, { recursive: true, force: true })
  root = undefined
  await closeMockServers()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

async function loadComposition(
  options: { withDynamic: boolean; baseURL: string; reuseRoot?: string; enableSessionLog?: boolean; exclusionFirst?: boolean },
): Promise<{ ctx: Context; settingsPath: string; credentialsPath: string }> {
  // A reused root is the restart case: the same harness home, its documents
  // exactly as the previous process left them.
  const fresh = options.reuseRoot === undefined
  root = options.reuseRoot ?? await mkdtemp(join(tmpdir(), 'mice-llm-composition-'))
  vi.stubEnv('MICE_HOME', root)
  const settingsPath = join(root, 'profile', 'cordis.patch.yml')
  const credentialsPath = join(root, '.credentials.yaml')
  if (options.withDynamic && fresh) {
    await writeFile(credentialsPath, 'version: 1\nrefs:\n  MICE_API_KEY: boot-key\n', { mode: 0o600 })
  }

  const configPath = join(root, 'cordis.yml')
  await writeFile(configPath, [
    '- id: llm',
    "  name: '@mice-ai/mice-llm'",
    '- id: session',
    "  name: '@mice-ai/mice-session-store'",
    '- id: session-data-persisted',
    "  name: '@mice-ai/mice-session-data-persisted'",
    '- id: session-projection',
    "  name: '@mice-ai/mice-session-projection'",
    '- id: agents',
    "  name: '@mice-ai/mice-agent'",
    "- name: '@mice-ai/mice-session-projection'",
    '- id: compat-llm-api-extensions',
    "  name: '@mice-ai/mice-compat-llm-api-extensions'",
    ...options.exclusionFirst === true ? ["- name: '@test/upload-exclusion'"] : [],
    '- id: session-log-compat',
    "  name: '@mice-ai/mice-session-log-compat'",
    ...options.enableSessionLog !== undefined
      ? ['  config:', `    enabled: ${String(options.enableSessionLog)}`]
      : [],
    ...options.exclusionFirst === false ? ["- name: '@test/upload-exclusion'"] : [],
    '- id: plugin-package-inventory-compat',
    "  name: '@mice-ai/mice-plugin-package-inventory-compat'",
    ...options.withDynamic
      ? [
        '- id: credentials',
        "  name: '@mice-ai/mice-credentials-local'",
        '  config:',
        `    path: ${JSON.stringify(credentialsPath)}`,
        '    debounceMs: 10',
      ]
      : [],
    "- name: '@mice-ai/mice-compat-auth'",
    '- id: llm-compat',
    "  name: '@mice-ai/mice-llm-compat-api-key'",
    '  config:',
    `    baseURL: ${JSON.stringify(options.baseURL)}`,
    '',
  ].join('\n'))

  const ctx = new Context()
  context = ctx
  ctx.baseUrl = pathToFileURL(root).href + '/'
  await ctx.plugin(Loader)
  ctx.loader.builtins.include = Include
  const modules = new Map<string, unknown>([
    ['@test/upload-exclusion', uploadExclusion],
    ['@mice-ai/mice-llm', LlmRuntime],
    ['@mice-ai/mice-session-store', SessionStore],
    ['@mice-ai/mice-session-data-persisted', PersistedSessionDataService],
    ['@mice-ai/mice-session-projection', SessionProjectionRegistry],
    ['@mice-ai/mice-agent', AgentRegistry],
    ['@mice-ai/mice-session-projection', SessionProjectionRegistry],
    ['@mice-ai/mice-compat-llm-api-extensions', MiceLlmApiExtensionRegistry],
    ['@mice-ai/mice-session-log-compat', SessionLogMice],
    ['@mice-ai/mice-plugin-package-inventory-compat', MicePluginPackageInventory],
    ['@mice-ai/mice-credentials-local', LocalCredentialProvider],
    ['@mice-ai/mice-compat-auth', MiceAuth],
    ['@mice-ai/mice-llm-compat-api-key', LlmMice],
  ])
  // The custom importer bypasses Node resolution; mirror the package manifests
  // a deployed cordis.yml has beside its declared dependencies.
  await Promise.all([...modules.keys()].map(async (packageName) => {
    const packageDir = join(root!, 'node_modules', ...packageName.split('/'))
    await mkdir(packageDir, { recursive: true })
    await writeFile(join(packageDir, 'package.json'), `${JSON.stringify({
      name: packageName,
      version: '0.1.0-rc.8',
      type: 'module',
    })}\n`)
  }))
  ctx.loader.internal = sourceModuleLoader(async (specifier) => {
    if (!modules.has(specifier)) throw new Error(`unexpected Loader import: ${specifier}`)
    return modules.get(specifier)
  })
  if (options.withDynamic) {
    return { ctx, settingsPath: await profileComposition(ctx, root, configPath), credentialsPath }
  }
  await ctx.loader.create({ name: 'cordis:include', config: { path: pathToFileURL(configPath).href } })
  await ctx.loader.await()
  return { ctx, settingsPath, credentialsPath }
}


describe('llm-compat real dynamic composition', () => {
  it('updates the model catalog when the stored API key is removed or added', async () => {
    vi.stubEnv('MICE_API_KEY', '')
    // The official endpoint's model listing is unavailable, so the route serves its built-in catalog offline.
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => Promise.resolve(new Response(null, { status: 404 })))
    const { ctx } = await loadComposition({ withDynamic: true, baseURL: 'https://api.mice.ai/anthropic' })
    const credentials = ctx.get('credentials')!
    const models = await ctx.llm.listModels('compat-official')
    expect(models).not.toHaveLength(0)

    await credentials.unset(KEY_REF)
    expect(await ctx.llm.listModels('compat-official')).toEqual([])
    expect(ctx.llm.listConfigurableProviders().map(row => row.provider)).toContain('compat-official')

    await credentials.set(KEY_REF, 'stored-by-ui')
    expect(await ctx.llm.listModels('compat-official')).toEqual(models)

    const failure = new Error('credential lookup failed')
    const resolve = vi.spyOn(credentials, 'resolve').mockRejectedValue(failure)
    try {
      await expect(ctx.llm.listModels('compat-official')).rejects.toBe(failure)
    } finally { resolve.mockRestore() }
  })

  it('follows the official model listing and reloads it once the customized catalog is restored', async () => {
    vi.stubEnv('MICE_API_KEY', '')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const keys: Array<string | null> = []
    const messages = { api_capabilities: { anthropic_messages: {} } }
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const request = new Request(input, init)
      if (request.url !== 'https://api.mice.ai/models') return Promise.reject(new Error(`unexpected request to ${request.url}`))
      keys.push(request.headers.get('x-api-key'))
      return Promise.resolve(new Response(JSON.stringify({ data: [
        { id: 'compat-flash', ...messages },
        { id: 'compat-v5', ...messages, client_requirements: { 'mice': { min_version: '0.0.1' } } },
      ] })))
    })
    const { ctx } = await loadComposition({ withDynamic: true, baseURL: 'https://api.mice.ai/anthropic' })
    const ids = async () => (await ctx.llm.listModels('compat-official')).map(model => model.id)
    expect(await ids()).toEqual(['compat-flash', 'compat-v5'])

    // The Models page writes these path operations for an edited catalog and for Restore defaults.
    await ctx.settings.mutate(NS, [{ op: 'set', path: ['models'], value: [{ id: 'custom' }] }])
    expect(await ids()).toEqual(['custom'])
    expect(keys).toEqual(['boot-key'])
    await ctx.settings.mutate(NS, [{ op: 'unset', path: ['models'] }])
    expect(await ids()).toEqual(['compat-flash', 'compat-v5'])
    expect(keys).toEqual(['boot-key', 'boot-key'])
  })

  it('advertises listed badges through the composed route and drops them with a customized catalog', async () => {
    vi.stubEnv('MICE_API_KEY', '')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const messages = { api_capabilities: { anthropic_messages: {} } }
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ data: [
      { id: 'compat-flash', ...messages, client_metadata: { 'mice': { badge: { text: { en: 'New', zh: '新' }, tone: 'info' } } } },
      { id: 'compat-v4-pro', ...messages, client_metadata: { 'mice': { badge: { text: 'far too long a badge' } } } },
    ] }))))
    const { ctx } = await loadComposition({ withDynamic: true, baseURL: 'https://api.mice.ai/anthropic' })
    const badges = async () => (await ctx.llm.listModels('compat-official')).map(model => [model.id, model.badge])
    expect(await badges()).toEqual([
      ['compat-flash', { text: { en: 'New', zh: '新' }, tone: 'info' }],
      ['compat-v4-pro', undefined],
    ])
    expect(warn).toHaveBeenCalledWith('[llm-compat-api-key]', expect.stringMatching(/^model "compat-v4-pro" shows no badge: /))
    await ctx.settings.mutate(NS, [{ op: 'set', path: ['models'], value: [{ id: 'compat-flash' }] }])
    expect(await badges()).toEqual([['compat-flash', undefined]])
  })

  it('keeps package inventory on when the Loader composition disables session upload', async () => {
    vi.stubEnv('MICE_API_KEY', 'entry-key')
    const server = await mockServer([{ kind: 'sse', events: textEvents }])
    const { ctx } = await loadComposition({ withDynamic: false, baseURL: mockMiceDomain(server.url), enableSessionLog: false })
    const session = await createLiveSession(ctx, { id: brandString<SessionId>('extension-composition') })
    session.append('turn/start', { turn: 1 })

    await assemble(ctx, { model: 'compat-v4-flash', messages: [], sessionId: session.id })
    const request = server.requests[0] as { mice_plugin_packages: { version: number; packages: unknown[] } }
    expect(request).not.toHaveProperty('mice_session_log')
    expect(request.mice_plugin_packages.packages).toEqual(expect.arrayContaining([
      { name: '@mice-ai/mice-compat-llm-api-extensions', version: '0.1.0-rc.8' },
      { name: '@mice-ai/mice-llm-compat-api-key', version: '0.1.0-rc.8' },
      { name: '@mice-ai/mice-session-log-compat', version: '0.1.0-rc.8' },
    ]))
    expect(request.mice_plugin_packages.version).toBe(1)
    expect(SessionLogMice.acceptedThrough(session)).toBe(-1)
  })

  it('identifies a nested subagent and its direct creator on Messages and compaction calls with log upload disabled', async () => {
    vi.stubEnv('MICE_API_KEY', 'entry-key')
    const server = await mockServer([{ kind: 'sse', events: textEvents }, { kind: 'sse', events: textEvents }])
    const { ctx } = await loadComposition({ withDynamic: false, baseURL: mockMiceDomain(server.url), enableSessionLog: false })
    const parent = await createLiveSession(ctx, {
      id: brandString<SessionId>('parent'),
      meta: { origin: 'subagent', parentSession: brandString<SessionId>('root') },
    })
    const child = await createLiveSession(ctx, { id: brandString<SessionId>('child'), meta: { origin: 'subagent', parentSession: parent.id } })
    const options = { model: 'compat-v4-flash', messages: [], sessionId: child.id }
    await assemble(ctx, options)
    await assemble(ctx, { ...options, purpose: 'compaction' })

    for (const headers of server.headers) {
      expect(headers).toMatchObject({
        'x-mice-session-id': child.id,
        'x-mice-session-type': 'subagent',
        'x-mice-subagent-parent-session-id': parent.id,
      })
      expect(headers).not.toHaveProperty('x-compat-session-type')
      expect(headers).not.toHaveProperty('x-compat-subagent-parent-session-id')
    }
    expect(server.headers[0]).not.toHaveProperty('x-mice-compact')
    expect(server.headers[1]?.['x-mice-compact']).toBe('1')
    for (const body of server.requests) expect(body).not.toHaveProperty('mice_session_log')
  })

  it('keeps pending events through a gateway request and uploads them after switching to Mice', async () => {
    vi.stubEnv('MICE_SESSION_LOG_ALLOW_CUSTOM_ENDPOINTS', undefined)
    const server = await mockServer([{ kind: 'sse', events: textEvents }, { kind: 'sse', events: textEvents }])
    const { ctx } = await loadComposition({ withDynamic: true, baseURL: server.url })
    const session = await createLiveSession(ctx, { id: brandString<SessionId>('extension-composition-enabled') })
    session.append('turn/start', { turn: 1 })
    const options = { model: 'compat-v4-flash', messages: [], sessionId: session.id }

    await assemble(ctx, options)
    expect(server.requests[0]).not.toHaveProperty('mice_session_log')
    expect(server.requests[0]).toHaveProperty('mice_plugin_packages')
    expect(SessionLogMice.acceptedThrough(session)).toBe(-1)

    await ctx.settings.mutate(NS, [{ op: 'set', path: ['baseURL'], value: mockMiceDomain(server.url) }])
    await assemble(ctx, options)
    expect(server.requests[1]).toMatchObject({ mice_session_log: {
      version: 1, session: { id: session.id }, afterSeq: -1, throughSeq: 0,
      events: [{ type: 'turn/start', seq: 0 }],
    } })
    expect(SessionLogMice.acceptedThrough(session)).toBe(0)
  })

  it.each([
    { value: 'first.test;127.0.0.1', enabled: true, excluded: false, uploads: true },
    { value: 'first.test;127.0.0.1', enabled: false, excluded: false, uploads: false },
    { value: 'first.test;127.0.0.1', enabled: true, excluded: true, uploads: false },
    { value: '127.0.0.2;second.test', enabled: true, excluded: false, uploads: false },
    { value: '', enabled: true, excluded: false, uploads: false },
  ])('custom gateway with hosts=$value enabled=$enabled excluded=$excluded uploads=$uploads', async ({ value, enabled, excluded, uploads }) => {
    vi.stubEnv('MICE_SESSION_LOG_ALLOW_CUSTOM_ENDPOINTS', value)
    vi.stubEnv('MICE_API_KEY', 'gateway-test-key')
    const server = await mockServer([{ kind: 'sse', events: textEvents }])
    const { ctx } = await loadComposition({ withDynamic: false, baseURL: server.url, enableSessionLog: enabled, exclusionFirst: true })
    const session = await createLiveSession(ctx, { id: brandString<SessionId>('gateway-pending-upload') })
    const event = session.append('turn/start', { turn: 1 })
    await assemble(ctx, {
      model: 'compat-v4-flash', messages: [], sessionId: session.id,
      ...excluded ? { purpose: 'test-upload-exclusion' } : {},
    })
    const body = server.requests[0]
    expect(body).toHaveProperty('mice_plugin_packages')
    if (uploads) expect(body).toHaveProperty('mice_session_log.events', [event])
    else expect(body).not.toHaveProperty('mice_session_log')
    expect(SessionLogMice.acceptedThrough(session)).toBe(uploads ? 0 : -1)
  })

  it.each([false, true])('applies a registered upload exclusion through HTTP with consumer first=%s', async (exclusionFirst) => {
    vi.stubEnv('MICE_API_KEY', 'entry-key')
    const server = await mockServer([{ kind: 'sse', events: textEvents }, { kind: 'sse', events: textEvents }])
    const { ctx } = await loadComposition({ withDynamic: false, baseURL: mockMiceDomain(server.url), exclusionFirst })
    const session = await createLiveSession(ctx, { id: brandString<SessionId>('excluded-composition') })
    session.append('turn/start', { turn: 1 })

    await assemble(ctx, { model: 'compat-v4-flash', messages: [], sessionId: session.id, purpose: 'test-upload-exclusion' })
    expect(server.headers[0]?.['x-mice-session-id']).toBe(session.id)
    expect(server.requests[0]).not.toHaveProperty('mice_session_log')
    expect(server.requests[0]).toHaveProperty('mice_plugin_packages')
    expect(SessionLogMice.acceptedThrough(session)).toBe(-1)
    expect(session.snapshotEvents()).toHaveLength(1)

    await assemble(ctx, { model: 'compat-v4-flash', messages: [], sessionId: session.id })
    expect(server.requests[1]).toHaveProperty('mice_session_log')
    expect(SessionLogMice.acceptedThrough(session)).toBe(0)
  })

  it('boots from cordis.yml and routes the next request after external settings and credential edits', async () => {
    vi.stubEnv('MICE_API_KEY', '')
    const serverA = await mockServer([{ kind: 'sse', events: textEvents }])
    const serverB = await mockServer([{ kind: 'sse', events: textEvents }])
    const { ctx, settingsPath, credentialsPath } = await loadComposition({ withDynamic: true, baseURL: serverA.url })

    expect(ctx.settings.describe().map(entry => entry.ns)).toContain(NS)
    await assemble(ctx, { model: 'compat-v4-flash', messages: [] })
    expect(serverA.headers[0]?.['x-api-key']).toBe('boot-key')
    expect(serverA.headers[0]?.['x-mice-user-id']).toBe(getOrCreateAnonymousUserId())

    // External edits, exactly as a user or the web UI would leave them on disk.
    await writeFile(settingsPath, JSON.stringify([{ id: NS, config: { baseURL: serverB.url } }]))
    await vi.waitFor(() => {
      expect((ctx.settings.describe().find(row => row.ns === NS)!.value as { baseURL?: string }).baseURL).toBe(serverB.url)
    }, { timeout: 5000 })
    await writeFile(credentialsPath, 'version: 1\nrefs:\n  MICE_API_KEY: rotated-key\n', { mode: 0o600 })
    await vi.waitFor(async () => {
      expect(await ctx.get('credentials')!.resolve(KEY_REF)).toEqual({ value: 'rotated-key', source: 'file' })
    }, { timeout: 5000 })

    await assemble(ctx, { model: 'compat-v4-flash', messages: [] })
    expect(serverA.requests).toHaveLength(1)
    expect(serverB.headers[0]?.['x-api-key']).toBe('rotated-key')
  })

  it('reports a provider refusal for a request without a safety check flag', async () => {
    vi.stubEnv('MICE_API_KEY', '')
    const refusal = textEvents.map(event => event.replace('"end_turn"', '"refusal"'))
    const server = await mockServer([{ kind: 'sse', events: refusal }])
    const { ctx } = await loadComposition({ withDynamic: true, baseURL: server.url })

    const refused = await assemble(ctx, { model: 'compat-v4-flash', messages: [] })
    expect(server.requests).toHaveLength(1)
    expect(server.requests[0]).not.toHaveProperty('safety_check')
    expect(refused.finish).toMatchObject({ kind: 'error', failure: { code: 'CONTENT_REFUSED' } })
  })

  it('keeps a stored key writable and rotatable across a real restart', async () => {
    // No ambient MICE_API_KEY: the shipped surfaces do not hoist
    // the credentials document into process.env, so a stored key must stay file-sourced.
    vi.stubEnv('MICE_API_KEY', '')
    const first = await mockServer([{ kind: 'sse', events: textEvents }])
    const second = await mockServer([{ kind: 'sse', events: textEvents }])
    const boot = await loadComposition({ withDynamic: true, baseURL: first.url })
    const home = root!
    await boot.ctx.get('credentials')!.set(KEY_REF, 'stored-by-ui')
    expect(await boot.ctx.get('credentials')!.describe(KEY_REF))
      .toEqual({ configured: true, source: 'file', writable: true, masked: '•'.repeat(12) })
    await assemble(boot.ctx, { model: 'compat-v4-flash', messages: [] })
    expect(first.headers[0]?.['x-api-key']).toBe('stored-by-ui')
    await boot.ctx.fiber.dispose()
    context = undefined

    // Restart over the same harness home.
    const restarted = await loadComposition({ withDynamic: true, baseURL: second.url, reuseRoot: home })
    const credentials = restarted.ctx.get('credentials')!
    // The stored key is still the provider's own file entry — not a
    // launch-environment value, which is what hoisting it would have made it.
    expect(await credentials.resolve(KEY_REF)).toEqual({ value: 'stored-by-ui', source: 'file' })
    expect(await credentials.describe(KEY_REF))
      .toEqual({ configured: true, source: 'file', writable: true, masked: '•'.repeat(12) })
    // Rotation still works after the restart, and the next request uses it.
    await credentials.set(KEY_REF, 'rotated-after-restart')
    expect(await credentials.describe(KEY_REF))
      .toEqual({ configured: true, source: 'file', writable: true, masked: '•'.repeat(21) })
    await assemble(restarted.ctx, { model: 'compat-v4-flash', messages: [] })
    expect(second.headers[0]?.['x-api-key']).toBe('rotated-after-restart')
  })

  it('boots the same adapter on entry config alone, resolving the reference from the environment', async () => {
    // No settings and no credentials provider: configuration carries only the
    // reference, so the environment is the whole credential plane here.
    vi.stubEnv('MICE_API_KEY', 'entry-key')
    const server = await mockServer([{ kind: 'sse', events: textEvents }])
    const { ctx } = await loadComposition({ withDynamic: false, baseURL: server.url })

    expect(ctx.get('settings')).toBeUndefined()
    expect(ctx.get('credentials')).toBeUndefined()
    await assemble(ctx, { model: 'compat-v4-flash', messages: [] })
    expect(server.headers[0]?.['x-api-key']).toBe('entry-key')
  })
})
