import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createRepoMapTool, RepoMap } from '../src/repo-map.ts'

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
})

async function tempDir(prefix: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), prefix))
  cleanups.push(async () => { await rm(root, { recursive: true, force: true }) })
  return root
}

async function fixture(): Promise<string> {
  const cwd = await tempDir('mice-repo-map-')
  await mkdir(join(cwd, 'src'), { recursive: true })
  await mkdir(join(cwd, 'tests'), { recursive: true })
  await mkdir(join(cwd, 'node_modules', 'pkg'), { recursive: true })
  await writeFile(join(cwd, 'src', 'util.ts'), [
    '/** Format one label. */',
    'export function formatLabel(value: string): string {',
    '  return value.trim().toUpperCase()',
    '}',
    'export const DEFAULT_LABEL = "note"',
    '',
  ].join('\n'))
  await writeFile(join(cwd, 'src', 'app.ts'), [
    "import { formatLabel } from './util.ts'",
    'export interface Note { id: string; label: string }',
    'export class NoteStore {',
    '  private readonly notes: Note[] = []',
    '  add(label: string): Note {',
    '    const note = { id: String(this.notes.length), label: formatLabel(label) }',
    '    this.notes.push(note)',
    '    return note',
    '  }',
    '  list(): readonly Note[] { return this.notes }',
    '}',
    'export function listNoteLabels(store: NoteStore): string[] {',
    '  return store.list().map(note => note.label)',
    '}',
    '',
  ].join('\n'))
  await writeFile(join(cwd, 'tests', 'app.spec.ts'), [
    "import { NoteStore } from '../src/app.ts'",
    "test('stores notes', () => {",
    '  const store = new NoteStore()',
    "  expect(store.add('hello').label).toBe('HELLO')",
    '})',
    '',
  ].join('\n'))
  await writeFile(join(cwd, 'README.md'), '# Notes App\n\n## Usage\n\nStore short notes locally.\n')
  await writeFile(join(cwd, 'package.json'), JSON.stringify({ scripts: { test: 'vitest', build: 'tsc' } }))
  await writeFile(join(cwd, 'scripts.py'), 'class Runner:\n    def run(self):\n        return "ok"\n\ndef main():\n    return Runner().run()\n')
  await writeFile(join(cwd, 'node_modules', 'pkg', 'index.js'), 'export function hiddenDependency() { return 1 }\n')
  return cwd
}

describe('RepoMap', () => {
  it('extracts TypeScript AST symbols, imports, headings, and other language symbols', async () => {
    const cwd = await fixture()
    const map = new RepoMap({ defaultTokenBudget: 1200 })
    const result = await map.map(cwd, 'NoteStore formatLabel')
    expect(result.filesScanned).toBeGreaterThanOrEqual(5)
    expect(result.text).toContain('Repository map:')
    expect(result.text).toContain('src/app.ts')
    expect(result.text).toContain('Project profile:')
    expect(result.text).toContain('languages TypeScript')
    expect(result.text).toContain('npm run test')
    expect(result.text).toContain('class NoteStore')
    expect(result.text).toContain('method NoteStore.add')
    expect(result.text).toContain('function formatLabel')
    expect(result.text).toContain('src/util.ts')
    expect(result.text).not.toContain('hiddenDependency')
    expect(result.tokens).toBeLessThanOrEqual(result.text.length / 4 + 2)
    expect(result.symbolsTotal).toBeGreaterThanOrEqual(8)
    const broad = await map.map(cwd, '', { maxTokens: 1600 })
    expect(broad.text).toContain('README.md')
    expect(broad.text).toContain('heading Notes App')
    expect(broad.text).toContain('scripts.py')
    expect(broad.text).toContain('class Runner')
    expect(broad.text).not.toContain('hiddenDependency')
  })

  it('honors the token budget and refreshes changed files incrementally', async () => {
    const cwd = await fixture()
    const map = new RepoMap()
    const full = await map.map(cwd, '', { maxTokens: 1600 })
    expect(full.text).toContain('tests/app.spec.ts')
    const tiny = await map.map(cwd, '', { maxTokens: 120 })
    expect(tiny.tokens).toBeLessThanOrEqual(135)
    expect(tiny.filesIncluded).toBeLessThan(full.filesIncluded)
    expect(tiny.text).toContain('Repository map:')

    const refreshed = await map.map(cwd, 'newlyAddedWidget')
    expect(refreshed.text).not.toContain('newlyAddedWidget')
    await writeFile(join(cwd, 'src', 'app.ts'), [
      "import { formatLabel } from './util.ts'",
      'export function newlyAddedWidget(label: string): string {',
      '  return formatLabel(label)',
      '}',
      '',
    ].join('\n'))
    const updated = await map.map(cwd, 'newlyAddedWidget')
    expect(updated.text).toContain('function newlyAddedWidget')
    expect(updated.text).toContain('src/app.ts')
  })

  it('registers a model-facing repo_map tool with argument validation and cwd selection', async () => {
    const cwd = await fixture()
    const tool = createRepoMapTool(new RepoMap(), 600)
    expect(tool.name).toBe('repo_map')
    expect(tool.presentCall?.({ query: 'NoteStore' })?.title).toBe('repo_map NoteStore')
    expect(tool.presentCall?.({})?.title).toBe('repo_map')
    const exec = { agent: { session: { header: { cwd } } } } as never
    const text = String(await tool.execute?.({ query: 'formatLabel' }, exec))
    expect(text).toContain('src/app.ts')
    await expect(tool.execute?.({ query: 'x', max_tokens: 50 }, exec)).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await expect(tool.execute?.({ query: 'x', max_tokens: 50_000 }, exec)).rejects.toMatchObject({ code: 'INVALID_ARGS' })
  })
})

describe('proactive step-one repository map', () => {
  it('injects a bounded task-focused map for coding prompts and skips chat or later steps', async () => {
    const cwd = await fixture()
    const { Context } = await import('@mice-ai/cordis')
    const { createUserMessage } = await import('@mice-ai/mice-llm')
    const { installActionGuard } = await import('../src/action-guard.ts')
    const ctx = new Context()
    const dispose = installActionGuard(ctx, { repoMap: new RepoMap(), initialRepoMapTokens: 500 })
    const agent = { session: { header: { cwd }, snapshotEvents: () => [] } }
    type NoticeMessage = { source: { kind: string; summary?: string }; content: readonly { text?: string }[] }
    const decide = async (text: string, step = 1): Promise<readonly NoticeMessage[]> => {
      const messages = [createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } })]
      const result = await ctx.waterfall('agent/pre-step', {
        agent: agent as never, messages, turn: 1, step, signal: new AbortController().signal,
        modelSelection: { provider: 'local', model: 'qwen3.5:4b' },
      }, async () => ({ kind: 'enter' as const, messages })) as { messages: readonly NoticeMessage[] }
      return result.messages
    }
    const coding = await decide('fix the bug in NoteStore')
    const mapNotice = coding.find(message => message.source.summary === 'repository map')
    expect(mapNotice).toBeDefined()
    expect(mapNotice?.content[0]?.text).toContain('Repository map:')
    expect(mapNotice?.content[0]?.text).toContain('src/app.ts')
    const chat = await decide('hello there')
    expect(chat.some(message => message.source.summary === 'repository map')).toBe(false)
    const laterStep = await decide('fix the bug in NoteStore', 2)
    expect(laterStep.some(message => message.source.summary === 'repository map')).toBe(false)
    dispose()
    await ctx.fiber.dispose()
  })
})
