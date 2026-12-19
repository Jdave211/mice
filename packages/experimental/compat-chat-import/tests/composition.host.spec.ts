/** The bundle's plugin row composes with real persistence and Workspace services through the Loader. */
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { strToU8, zipSync } from 'fflate'
import { afterEach, expect, it, vi } from 'vitest'
import { Context } from '@mice-ai/cordis'
import Loader from '@mice-ai/cordis-plugin-loader'
import Include from '@mice-ai/cordis-plugin-include'
import * as AgentRegistry from '@mice-ai/mice-agent'
import type { Agent, AgentHandle, CreateAgentFromDataOptions } from '@mice-ai/mice-agent'
import type { ImageAttachmentRef, SaveImageAttachment } from '@mice-ai/mice-attachment'
import { AttachmentId } from '@mice-ai/mice-attachment'
import type { ConnectionFetchRoute } from '@mice-ai/mice-client-connection'
import * as SessionStore from '@mice-ai/mice-session-store'
import type { SessionData } from '@mice-ai/mice-session-data'
import { SessionId } from '@mice-ai/mice-session'
import * as JsonlPersistence from '@mice-ai/mice-session-persistence-jsonl'
import * as SessionDataPersisted from '@mice-ai/mice-session-data-persisted'
import * as SessionProjection from '@mice-ai/mice-session-projection'
import * as SessionProjectionCache from '@mice-ai/mice-session-projection-cache'
import * as SessionTitle from '@mice-ai/mice-session-title'
import * as Storage from '@mice-ai/mice-storage'
import * as StorageDomain from '@mice-ai/mice-storage-domain'
import * as StorageJson from '@mice-ai/mice-storage-json'
import * as TypertRegistry from '@mice-ai/mice-typert-registry'
import * as Workspace from '@mice-ai/mice-workspace'
import * as MiceChatImport from '../src/index.ts'
import { UPLOAD_PATH } from '../src/protocol.ts'
import type { ExportSessionFile } from '../src/format.ts'
import type { MiceChatImportLine } from '../src/types.ts'
import type { PeerId, Principal, RemoteInvocation } from '@mice-ai/mice-typert-protocol'

declare module '@mice-ai/mice-typert-protocol' {
  interface PrincipalMap {
    /** Test-only non-owner caller shared by the access specs. */
    'test-guest': { readonly kind: 'test-guest'; readonly guest: string }
  }
}

const BASE = Date.UTC(2026, 10, 11, 2, 0, 0)
const at = (ms: number): string => new Date(BASE + ms).toISOString()

let root: string | undefined
let context: Context | undefined

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  if (root !== undefined) await rm(root, { recursive: true, force: true })
  root = undefined
})

function chat(id: string, leafAt: number): ExportSessionFile {
  return {
    id, title: `title ${id}`, inserted_at: at(0),
    messages: [
      { id: 1, parent_id: null, role: 'USER', status: 'FINISHED', inserted_at: at(leafAt - 1), fragments: [{ type: 'REQUEST', content: `question ${id}` }] },
      { id: 2, parent_id: 1, role: 'ASSISTANT', status: 'FINISHED', inserted_at: at(leafAt), fragments: [{ type: 'RESPONSE', content: `answer ${id}` }] },
    ],
  }
}

/** Boot the plugin rows through the Loader with stand-ins for the Connection route registry and the attachment store. */
async function boot(saveImage: (input: SaveImageAttachment) => Promise<ImageAttachmentRef> = () => Promise.reject(new Error('unused'))) {
  root = await realpath(await mkdtemp(join(tmpdir(), 'mice-compat-import-loader-')))
  const workspacePath = join(root, 'project')
  await mkdir(workspacePath)
  const configPath = join(root, 'cordis.yml')
  await writeFile(configPath, [
    "- name: '@mice-ai/mice-session-store'",
    "- name: '@mice-ai/mice-session-persistence-jsonl'",
    '  config:',
    `    root: ${JSON.stringify(join(root, 'sessions'))}`,
    "- name: '@mice-ai/mice-storage'",
    "- name: '@mice-ai/mice-storage-json'",
    '  config:',
    `    root: ${JSON.stringify(join(root, 'storage'))}`,
    "- name: '@mice-ai/mice-storage-domain'",
    '  config:',
    '    backend: json',
    "- name: '@mice-ai/mice-workspace'",
    "- name: '@mice-ai/mice-session-data-persisted'",
    "- name: '@mice-ai/mice-agent'",
    "- name: '@mice-ai/mice-session-projection'",
    "- name: '@mice-ai/mice-session-title'",
    '  config:',
    '    fallbackMaxWords: 8',
    '    fallbackMaxBytes: 80',
    '    maxTitleBytes: 80',
    "- name: '@mice-ai/mice-session-projection-cache'",
    '  config:',
    '    writeEveryEvents: 1',
    '    writeIntervalMs: 1000',
    "- name: '@mice-ai/mice-typert-registry'",
    '- id: compat-chat-import',
    "  name: '@mice-ai/mice-compat-chat-import'",
    '  config:',
    '    maxSessions: 1',
    '    maxUploadBytes: 4096',
    '',
  ].join('\n'))

  context = new Context()
  context.baseUrl = pathToFileURL(root).href + '/'
  const routes = new Map<string, ConnectionFetchRoute>()
  context.provide('connection', {
    fetch: {
      register: (route: ConnectionFetchRoute) => {
        routes.set(route.path, route)
        return () => { routes.delete(route.path); return Promise.resolve() }
      },
    },
  } as never)
  context.provide('attachments', { saveImage } as never)
  await context.plugin(Loader)
  context.loader.builtins.include = Include
  const modules = new Map<string, unknown>([
    ['@mice-ai/mice-session-store', SessionStore],
    ['@mice-ai/mice-session-persistence-jsonl', JsonlPersistence],
    ['@mice-ai/mice-storage', Storage],
    ['@mice-ai/mice-storage-json', StorageJson],
    ['@mice-ai/mice-storage-domain', StorageDomain],
    ['@mice-ai/mice-workspace', Workspace],
    ['@mice-ai/mice-session-data-persisted', SessionDataPersisted],
    ['@mice-ai/mice-agent', AgentRegistry],
    ['@mice-ai/mice-session-projection', SessionProjection],
    ['@mice-ai/mice-session-title', SessionTitle],
    ['@mice-ai/mice-session-projection-cache', SessionProjectionCache],
    ['@mice-ai/mice-typert-registry', TypertRegistry],
    ['@mice-ai/mice-compat-chat-import', MiceChatImport],
  ])
  context.loader.internal = {
    version: 'v2',
    async import(specifier: string) {
      if (!modules.has(specifier)) throw new Error(`unexpected Loader import: ${specifier}`)
      return modules.get(specifier)
    },
  } as never
  await context.loader.create({ name: 'cordis:include', config: { path: pathToFileURL(configPath).href } })
  await context.loader.await()

  const ctx = context
  // Stands in for the agent loop: constructs, enters, and announces the Session the import hands over.
  ctx.agents.setFactory({
    createAgent: () => Promise.reject(new Error('the import creates Agents from data only')),
    resume: () => Promise.reject(new Error('the import creates Agents from data only')),
    createFromData: async (ownerCtx: Context, data: SessionData, options: CreateAgentFromDataOptions): Promise<AgentHandle> => {
      const session = ctx.sessions.prepare(data, { mode: options.mode })
      // As the agent loop does: store the seed and markers before the Session enters the store.
      await data.flush()
      const leave = ctx.sessions.enter(session)
      ctx.sessions.announce(session)
      const agent = {} as Agent
      Object.assign(agent, { id: session.id, session, status: 'idle', ctx: ownerCtx })
      await ctx.agents.register(agent)
      return { agent, dispose: async () => { leave(); await data.close() } }
    },
  })
  const workspace = await ctx.workspaceRegistry.create(workspacePath)
  const post = (body: Uint8Array): Promise<Response> => {
    const route = routes.get(UPLOAD_PATH)
    if (route === undefined) throw new Error('upload route is not registered')
    return route.fetch(new Request(`http://127.0.0.1${UPLOAD_PATH}?workspaceId=${workspace.id}`, {
      method: 'POST', body: new Uint8Array(body), headers: { 'content-type': 'application/octet-stream' },
    }))
  }
  const importer = [...ctx.loader.entries()].find(entry => entry.options.id === 'compat-chat-import')
  return { ctx, routes, workspace, workspacePath, post, importer }
}

const lines = async (response: Response): Promise<MiceChatImportLine[]> =>
  (await response.text()).split('\n').filter(line => line !== '').map(line => JSON.parse(line) as MiceChatImportLine)

it('imports an uploaded archive through the registered route into a chosen Workspace', async () => {
  const { ctx, routes, workspace, workspacePath, post } = await boot()
  const signal = new AbortController().signal
  const as = (principal: Principal) => ctx.extend({
    invocation: {
      request: { namespace: 'compatChatImport', method: 'limits', args: {} },
      service: 'compatChatImport',
      peer: { id: 'import-peer' as PeerId, ctx, principal, interactions: 'answer', signal, dispose: async () => {} },
      signal,
      uplink: <In>(): AsyncIterable<In> => ({ [Symbol.asyncIterator]: () => ({ next: async () => ({ done: true, value: undefined }) }) }),
    } satisfies RemoteInvocation,
  }).compatChatImport
  expect(ctx.get('compatChatImport')?.limits(signal)).toEqual({ maxUploadBytes: 4096 })
  expect(as({ kind: 'owner' }).limits(signal)).toEqual({ maxUploadBytes: 4096 })
  expect(() => as({ kind: 'test-guest', guest: 'viewer' }).limits(signal))
    .toThrow(expect.objectContaining({ code: 'compatChatImport/owner-only', message: 'only the owner may import Mice chat exports' }))
  expect(routes.get(UPLOAD_PATH)).toMatchObject({ methods: ['POST'], requestBody: 'streaming' })

  // An unsupported image type exercises the Host log: it stays a placeholder.
  const pictured = chat('new', 2_000)
  pictured.messages[0]!.fragments.unshift({
    type: 'FILE',
    files: [{
      id: 'img', file_name: 'a.bmp', file_size: 1, token_usage: 1, inserted_at: at(0),
      export_path: 'chat_sessions/new_files/a.bmp', is_image: true, width: 1, height: 1,
    }],
  })
  const answer = await lines(await post(zipSync({
    'manifest.json': strToU8('{"export_format_version":3}'),
    'chat_session_index.json': strToU8(JSON.stringify([
      { id: 'new', title: 'title new', pinned: false, inserted_at: at(0), updated_at: at(2_000), message_count: 2 },
      { id: 'old', title: 'title old', pinned: false, inserted_at: at(0), updated_at: at(1_000), message_count: 2 },
    ])),
    'chat_sessions/old.json': strToU8(JSON.stringify(chat('old', 1_000))),
    'chat_sessions/new.json': strToU8(JSON.stringify(pictured)),
    'chat_sessions/broken.json': strToU8('{'),
  })))
  const last = answer.at(-1)
  if (last?.type !== 'outcome' || !last.outcome.ok) throw new Error(`unexpected answer ${JSON.stringify(answer)}`)
  expect(answer.slice(0, -1)).toEqual([{ type: 'progress', done: 0, total: 1 }, { type: 'progress', done: 1, total: 1 }])
  const result = last.outcome.value
  expect(result).toMatchObject({ workspaceId: workspace.id, workspacePath, conversationCount: 2, omittedByLimit: 1, skipped: [] })
  expect(result.sessionIds).toHaveLength(1)
  const sessionId = SessionId(result.sessionIds[0]!)

  const stored = await ctx.sessionPersistence.list()
  expect(stored.map(snapshot => [snapshot.header.id, snapshot.header.cwd, snapshot.header.createdAt]))
    .toEqual([[sessionId, workspacePath, BASE + 1_999]])
  // The Agent created on the imported data announced the Session, so the cache wrote its rows and the cold list reads the title.
  expect(ctx.sessions.get(sessionId)).toBeUndefined()
  expect(ctx.sessionProjectionCache.cachedSnapshot(stored[0]!.header, ['title'])?.values).toEqual({ title: 'title new' })
  const handle = await ctx.sessionPersistence.open(sessionId, 'read')
  try {
    const { events } = await handle.read()
    expect(events.map(event => event.type)).toEqual([
      'turn/start', 'step/start', 'system/message', 'user/message', 'assistant/message', 'step/end', 'turn/end', 'session/title', 'session/end-seed',
    ])
    expect(JSON.stringify(events)).toContain('answer new')
  } finally {
    await handle.close()
  }
  expect(ctx.workspaceRegistry.get(workspace.id)?.sessionIds).toEqual([sessionId])
  // A failure outside the archive and the conversations is logged and ends the answer without an outcome.
  const logged = vi.spyOn(ctx.logger, 'error').mockImplementation(() => {})
  const registry = ctx.workspaceRegistry
  const found = registry.get(workspace.id)
  const lookup = vi.spyOn(registry, 'get')
  lookup.mockImplementationOnce(() => found).mockImplementationOnce(() => { throw new Error('registry broken') })
  await expect((await post(zipSync({
    'manifest.json': strToU8('{"export_format_version":3}'),
    'chat_session_index.json': strToU8(JSON.stringify([
      { id: 'new', title: 'title new', pinned: false, inserted_at: at(0), updated_at: at(2_000), message_count: 2 },
    ])),
    'chat_sessions/new.json': strToU8(JSON.stringify(chat('new', 2_000))),
  }))).text()).rejects.toThrow('registry broken')
  expect(logged).toHaveBeenCalledWith('compat-chat-import: import failed', new Error('registry broken'))
  lookup.mockRestore()
  expect(await lines(await post(new Uint8Array(4097))))
    .toEqual([{ type: 'outcome', outcome: { ok: false, error: { reason: 'too-large', message: 'the archive exceeds 4096 bytes' } } }])

  await context?.fiber.dispose()
  context = undefined
  expect(routes.size).toBe(0)
})

it('cancels a running import when the plugin unloads and finishes unloading only after it stops', async () => {
  const saving = Promise.withResolvers<undefined>()
  const release = Promise.withResolvers<ImageAttachmentRef>()
  const { ctx, routes, post, importer } = await boot(() => {
    saving.resolve(undefined)
    return release.promise
  })
  const conversation = chat('pictured', 1_000)
  conversation.messages[0]!.fragments.unshift({
    type: 'FILE',
    files: [{ id: 'img', file_name: 'a.png', file_size: 1, token_usage: 1, inserted_at: at(0), export_path: 'chat_sessions/pictured_files/a.png', is_image: true, width: 1, height: 1 }],
  })
  const response = await post(zipSync({
    'manifest.json': strToU8('{"export_format_version":3}'),
    'chat_session_index.json': strToU8(JSON.stringify([
      { id: 'pictured', title: 'pictured', pinned: false, inserted_at: at(0), updated_at: at(1_000), message_count: 2 },
    ])),
    'chat_sessions/pictured.json': strToU8(JSON.stringify(conversation)),
    'chat_sessions/pictured_files/a.png': new Uint8Array([1]),
  }))
  await saving.promise
  expect(await lines(await post(new Uint8Array(1))))
    .toEqual([{ type: 'outcome', outcome: { ok: false, error: { reason: 'busy', message: 'another import is running' } } }])
  let unloaded = false
  const disposing = importer!.fiber!.dispose().then(() => { unloaded = true })
  await new Promise(resolve => setTimeout(resolve, 20))
  expect(unloaded).toBe(false)
  release.resolve({ attachmentId: AttachmentId(`sha256:${'a'.repeat(64)}`), mediaType: 'image/png', bytes: 1, width: 1, height: 1, name: 'a.png' })
  await disposing
  expect(await lines(response)).toEqual([{ type: 'progress', done: 0, total: 1 }])
  expect(routes.size).toBe(0)
  expect(await ctx.sessionPersistence.list()).toEqual([])
})
