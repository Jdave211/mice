import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { LocalMemoryStore, createMemoryTools } from '../src/memory.ts'
import { HARNESS_MEMORY_SEEDS } from '../src/model-guidance.ts'

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
})

async function makeStore(): Promise<LocalMemoryStore> {
  const root = await mkdtemp(join(tmpdir(), 'mice-memory-'))
  cleanups.push(async () => { await rm(root, { recursive: true, force: true }) })
  return new LocalMemoryStore(join(root, 'memory.db'))
}

function fakeSession(cwd: string) {
  return {
    id: 'session-episode-1',
    header: { cwd },
    snapshotEvents: () => [
      { type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'Fix the debug server port for this project' }] } },
      { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: 'Changed port to 8123 and verified curl.' }] } } },
    ],
  } as never
}

describe('LocalMemoryStore', () => {
  it('saves, deduplicates, searches with scope filters, forgets, and clears', async () => {
    const store = await makeStore()
    const profile = await store.save({ kind: 'profile', scope: 'user', text: 'Prefers concise answers and pnpm' })
    const project = await store.save({ kind: 'fact', scope: 'project', title: 'Dev port', text: 'The debug server runs on port 8123', cwd: '/work' })
    await store.save({ kind: 'fact', scope: 'project', text: 'Other project uses port 9000', cwd: '/other' })
    const procedure = await store.save({ kind: 'procedure', scope: 'project', title: 'Release', text: 'For release: run pnpm test then build', cwd: '/work' })
    const repeated = await store.save({ kind: 'profile', scope: 'user', title: 'Style', text: 'Prefers concise answers and pnpm' })
    expect(repeated.id).toBe(profile.id)
    expect(repeated.title).toBe('Style')
    expect((await store.search('debug server port', { cwd: '/work' })).map(entry => entry.id)).toContain(project.id)
    expect((await store.search('port', { cwd: '/work' })).some(entry => entry.text.includes('/other') || entry.text.includes('Other project'))).toBe(false)
    expect((await store.search('concise pnpm', { cwd: '/work' })).map(entry => entry.id)).toContain(profile.id)
    expect((await store.search('release', { cwd: '/work', kind: 'procedure' })).map(entry => entry.id)).toContain(procedure.id)
    expect(await store.search('')).toEqual(await store.recent({ limit: 8 }))
    expect(await store.search('nonexistenttokenzzz')).toEqual([])
    expect(await store.forget(project.id)).toBe(true)
    expect(await store.forget(project.id)).toBe(false)
    expect(await store.forget(0)).toBe(false)
    expect(await store.clear()).toBeGreaterThan(0)
    expect(await store.recent()).toEqual([])
  })

  it('records and updates extractive session episodes and recalls bounded context', async () => {
    const store = await makeStore()
    const session = fakeSession('/work')
    const first = await store.recordSession(session)
    expect(first?.kind).toBe('episode')
    expect(first?.title).toContain('Fix the debug server port')
    expect(first?.text).toContain('Assistant: Changed port to 8123')
    const second = await store.recordSession(session)
    expect(second?.id).toBe(first?.id)
    await store.save({ kind: 'profile', scope: 'user', text: 'User likes dark themes' })
    const recalled = await store.recallForPrompt('what port did we discuss earlier?', '/work')
    expect(recalled).toContain('<memory_context>')
    expect(recalled).toContain('episode')
    expect(recalled).toContain('8123')
    expect(recalled).toContain('User likes dark themes')
    expect(recalled.length).toBeLessThanOrEqual(1500)
    expect(await store.recallForPrompt('hello', '/work', 10)).toBe('')
    expect(await store.recordSession({ id: 'empty', header: {}, snapshotEvents: () => [] } as never)).toBeUndefined()
  })

  it('formats entries and exposes model-facing tools', async () => {
    const store = await makeStore()
    expect(store.formatEntries([])).toBe('No matching memory items.')
    const saved = await store.save({ kind: 'procedure', scope: 'project', title: 'Deploy', text: 'Run tests before deploy', cwd: '/work' })
    expect(store.formatEntries([saved])).toContain('#1 [procedure/project]')
    expect(store.formatEntries([saved])).toContain('Deploy')
    const tools = createMemoryTools(store)
    expect(tools.map(tool => tool.name)).toEqual(['memory_search', 'memory_save', 'memory_forget'])
    const exec = { agent: { session: { id: 'session-x', header: { cwd: '/work' } } } } as never
    const savedText = await tools[1]!.execute!({ text: 'Use ninja build', kind: 'fact', scope: 'project', title: 'Build' }, exec)
    expect(String(savedText)).toContain('Saved memory #2 [fact/project]')
    const found = await tools[0]!.execute!({ query: 'ninja build', kind: 'fact' }, exec)
    expect(String(found)).toContain('Use ninja build')
    expect(String(await tools[0]!.execute!({ query: 'nothing-zzz' }, exec))).toBe('No matching memory items.')
    const defaultSave = await tools[1]!.execute!({ text: 'User prefers tabs' }, exec)
    expect(String(defaultSave)).toContain('[fact/project]')
    expect(String(await tools[1]!.execute!({ text: 'Dark mode', kind: 'profile' }, exec))).toContain('[profile/user]')
    expect(String(await tools[2]!.execute!({ id: 2 }, exec))).toContain('Forgot memory #2')
    expect(String(await tools[2]!.execute!({ id: 999 }, exec))).toContain('was not found')
    expect(tools[0]!.presentCall?.({ query: 'ninja', kind: 'fact', limit: 8 })?.title).toContain('memory_search')
    expect(tools[1]!.presentCall?.({ text: 'Use ninja build', kind: 'fact', scope: 'project', title: 'Build' })?.title).toContain('memory_save')
    expect(tools[2]!.presentCall?.({ id: 2 })?.title).toContain('memory_forget')
  })
  it('seeds built-in harness self-knowledge once and recalls it for harness prompts', async () => {
    const store = await makeStore()
    await store.save({ kind: 'profile', scope: 'user', title: 'Mice harness: identity', text: 'old identity' })
    expect(await store.seedHarnessKnowledge()).toBe(HARNESS_MEMORY_SEEDS.length)
    expect(await store.seedHarnessKnowledge()).toBe(0)
    const entries = await store.recent({ limit: 20 })
    expect(entries.find(entry => entry.title === 'Mice harness: identity')?.text).toContain('local-first terminal coding harness')
    expect(entries.filter(entry => entry.title?.startsWith('Mice harness:')).length).toBe(HARNESS_MEMORY_SEEDS.length)
    const modelRecall = await store.recallForPrompt('delete a model', '/work')
    expect(modelRecall).toContain('local-first terminal coding harness')
    expect(modelRecall).toContain('/models delete <tag>')
    expect(modelRecall).toContain('Never delete the current model via bash')
    const connectRecall = await store.recallForPrompt('connect github', '/work')
    expect(connectRecall).toContain('/connect <id>')
    expect(connectRecall).toContain('GitHub uses Mice OAuth device flow, existing gh CLI login, or GITHUB_TOKEN')
    const identityRecall = await store.recallForPrompt('what sort of harness are you?', '/work')
    expect(identityRecall).toContain('You are Mice')
    const projectRecall = await store.recallForPrompt('what is this project about?', '/work')
    expect(projectRecall).toContain('explore nested folders')
    expect(projectRecall).toContain('never guess from the folder name')
    expect(await store.clear()).toBeGreaterThan(0)
    expect(await store.seedHarnessKnowledge()).toBe(HARNESS_MEMORY_SEEDS.length)
  })
})
