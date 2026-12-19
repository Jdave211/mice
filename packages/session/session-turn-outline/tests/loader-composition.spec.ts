/**
 * REAL-composition proof: the shipped YAML shape (session + projection
 * registry + session-turn-outline) boots through the vendored Loader, the
 * function plugin's namespace survives (no default export), and a logged turn
 * with its prompt serves the outline through the composed registry.
 */

import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@mice-ai/cordis'
import Loader from '@mice-ai/cordis-plugin-loader'
import Include from '@mice-ai/cordis-plugin-include'
import { createAssistantMessage, createUserMessage } from '@mice-ai/mice-llm'
import { type SessionId } from '@mice-ai/mice-session'
import SessionStore from '@mice-ai/mice-session-store'
import PersistedSessionDataService from '@mice-ai/mice-session-data-persisted'
import SessionProjectionRegistry from '@mice-ai/mice-session-projection'
import * as SessionTurnOutlinePlugin from '@mice-ai/mice-session-turn-outline'
import { brandString } from '@mice-ai/mice-brand'
import { createLiveSession } from '@mice-ai/mice-agent-loop-testkit'

let root: string | undefined
let context: Context | undefined

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  if (root !== undefined) await rm(root, { recursive: true, force: true })
  root = undefined
})

async function loadYaml(lines: readonly string[]): Promise<Context> {
  root = await mkdtemp(join(tmpdir(), 'mice-session-turn-outline-loader-'))
  const configPath = join(root, 'cordis.yml')
  await writeFile(configPath, [...lines, ''].join('\n'))

  context = new Context()
  context.baseUrl = pathToFileURL(root).href + '/'
  await context.plugin(Loader)
  context.loader.builtins.include = Include
  const modules = new Map<string, unknown>([
    ['@mice-ai/mice-session-store', SessionStore],
    ['@mice-ai/mice-session-data-persisted', PersistedSessionDataService],
    ['@mice-ai/mice-session-projection', SessionProjectionRegistry],
    ['@mice-ai/mice-session-turn-outline', SessionTurnOutlinePlugin],
  ])
  context.loader.internal = {
    version: 'v2',
    async import(specifier: string) {
      if (!modules.has(specifier)) throw new Error(`unexpected Loader import: ${specifier}`)
      return modules.get(specifier)
    },
  } as unknown as NonNullable<typeof context.loader.internal>
  await context.loader.create({
    name: 'cordis:include',
    config: { path: pathToFileURL(configPath).href },
  })
  await context.loader.await()
  return context
}

describe('real Loader composition', () => {
  it('loads the shipped session-turn-outline YAML shape and serves the outline', async () => {
    const loaded = await loadYaml([
      "- name: '@mice-ai/mice-session-store'",
      "- name: '@mice-ai/mice-session-data-persisted'",
      "- name: '@mice-ai/mice-session-projection'",
      "- name: '@mice-ai/mice-session-turn-outline'",
    ])

    const unloaded = [...loaded.loader.entries()]
      .filter(entry => entry.fiber === undefined && !entry.disabled)
      .map(entry => entry.options.name)
    expect(unloaded).toEqual([])

    const session = await createLiveSession(loaded, { id: brandString<SessionId>('composed') })
    const boundary = session.append('turn/start', { turn: 1 }).seq
    session.append('user/message', createUserMessage({
      content: [{ type: 'text', text: 'composed prompt' }],
      source: { kind: 'user' },
    }), { surfaceOp: 'append' })
    session.append('assistant/message', {
      stream: [],
      turn: 1,
      step: 1,
      message: createAssistantMessage({
        content: [{ type: 'text', text: 'composed answer' }],
        source: { provider: 'compat-official', model: 'compat-v4-flash' },
      }),
    }, { surfaceOp: 'append' })
    session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
    expect(loaded.sessionProjections.snapshot(session).values.turnOutline)
      .toEqual([{ turn: 1, seq: boundary, prompt: 'composed prompt', response: 'composed answer' }])
  })

  it('keeps the function-plugin namespace free of a default export', () => {
    // A default export beside the named form makes the Loader discard the
    // namespace (postmortem 0001) — pin its absence.
    expect('default' in SessionTurnOutlinePlugin).toBe(false)
  })
})
