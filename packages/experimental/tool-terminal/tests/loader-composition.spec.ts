import { executeToolFixture } from '@mice-ai/mice-tool-testkit'
import * as NativeToolRegistry from '@mice-ai/mice-tool-registry-native'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createUnpublishedSession, MemorySessionDataService, unsupportedModel, provideWorkingDirectoryFixture, unsupportedInbox } from '@mice-ai/mice-agent-loop-testkit'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@mice-ai/cordis'
import Loader from '@mice-ai/cordis-plugin-loader'
import Include from '@mice-ai/cordis-plugin-include'
import { brandString } from '@mice-ai/mice-brand'
import type { ToolCallId } from '@mice-ai/mice-llm'
import { type SessionId } from '@mice-ai/mice-session'
import AgentRegistry from '@mice-ai/mice-agent'
import type { Agent } from '@mice-ai/mice-agent'
import SystemPrompt from '@mice-ai/mice-system-prompt'
import ToolRuntime from '@mice-ai/mice-tools'
import TerminalSessionService from '@mice-ai/mice-terminal'
import SandboxProvider from '@mice-ai/mice-sandbox'
import type { ConfinedArgv, SandboxPolicy } from '@mice-ai/mice-sandbox'
import SandboxPolicyService from '@mice-ai/mice-sandbox-policy'
import PersistedSessionDataService from '@mice-ai/mice-session-data-persisted'
import SessionProjectionRegistry from '@mice-ai/mice-session-projection'
import LocalSubprocessRuntime from '@mice-ai/mice-subprocess-local'
import * as TerminalLocal from '@mice-ai/mice-terminal-bash'
import * as ToolPty from '@mice-ai/mice-tool-terminal'

let root: string | undefined
let context: Context | undefined

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  if (root !== undefined) await rm(root, { recursive: true, force: true })
  root = undefined
})

class PassthroughSandbox extends SandboxProvider {
  async confine(argv: readonly string[], _policy: SandboxPolicy): Promise<ConfinedArgv> {
    return { argv: [...argv], enforcement: 'full', denialSignatures: [], runnerFailureRules: [] }
  }
}

async function agent(ctx: Context, fixtureCtx: Context): Promise<Agent> {
  const scope = ctx.plugin(() => {})
  const id = brandString<SessionId>('pty-loader-agent')
  const session = await createUnpublishedSession(fixtureCtx, { id })
  const value: Agent = {
    id, options: {}, session, model: unsupportedModel(),
    inbox: unsupportedInbox(),
    status: 'idle',
    ctx: scope.ctx,
    send: () => {},
    followup: () => {}, steer: () => {}, inject: () => {}, cancel() {},
    runMaintenance: job => job(new AbortController().signal),
    whenIdle: () => Promise.resolve(),
  }
  await ctx.agents.register(value)
  return value
}

function resultText(result: { content: { type: string; text?: string }[] }): string {
  return result.content.filter(block => block.type === 'text').map(block => block.text).join('')
}

const suite = process.platform === 'linux' || process.platform === 'darwin' ? describe : describe.skip

suite('terminal real Loader composition through cordis.yml', () => {
  it('boots cordis.yml and preserves shell state across real tool calls', async () => {
    root = await mkdtemp(join(tmpdir(), 'mice-pty-loader-'))
    const configPath = join(root, 'cordis.yml')
    await writeFile(configPath, [
      "- name: '@mice-ai/mice-agent'",
      "- name: '@mice-ai/mice-system-prompt'",
      "- name: '@mice-ai/mice-tools'",
      "- name: '@mice-ai/mice-tool-registry-native'",
      "- name: '@mice-ai/mice-terminal'",
      "- name: '@mice-ai/mice-test-sandbox'",
      "- name: '@mice-ai/mice-session-data-persisted'",
      "- name: '@mice-ai/mice-session-projection'",
      "- name: '@mice-ai/mice-sandbox-policy'",
      '  config:',
      '    mode: danger-full-access',
      `    workspaceRoot: ${JSON.stringify(root)}`,
      "- name: '@mice-ai/mice-subprocess-local'",
      "- name: '@mice-ai/mice-terminal-bash'",
      '  config:',
      '    pollIntervalMs: 10',
      '    exactProbeAfterMs: 20',
      '    idleSilenceMs: 250',
      '    handoffGraceMs: 250',
      '    timeoutMs: 2000',
      '    disposeGraceMs: 500',
      "- name: '@mice-ai/mice-tool-terminal'",
      '',
    ].join('\n'))

    context = new Context()

    provideWorkingDirectoryFixture(context)
    context.baseUrl = pathToFileURL(root).href + '/'
    await context.plugin(Loader)
    context.loader.builtins.include = Include
    const modules = new Map<string, unknown>([
      ['@mice-ai/mice-agent', AgentRegistry],
      ['@mice-ai/mice-system-prompt', SystemPrompt],
      ['@mice-ai/mice-tools', ToolRuntime],
      ['@mice-ai/mice-tool-registry-native', NativeToolRegistry],
      ['@mice-ai/mice-terminal', TerminalSessionService],
      ['@mice-ai/mice-test-sandbox', PassthroughSandbox],
      ['@mice-ai/mice-session-data-persisted', PersistedSessionDataService],
      ['@mice-ai/mice-session-projection', SessionProjectionRegistry],
      ['@mice-ai/mice-sandbox-policy', SandboxPolicyService],
      ['@mice-ai/mice-subprocess-local', LocalSubprocessRuntime],
      ['@mice-ai/mice-terminal-bash', TerminalLocal],
      ['@mice-ai/mice-tool-terminal', ToolPty],
    ])
    context.loader.internal = {
      version: 'v2',
      async import(specifier: string) {
        if (!modules.has(specifier)) throw new Error(`unexpected Loader import: ${specifier}`)
        return modules.get(specifier)
      },
    } as unknown as NonNullable<typeof context.loader.internal>
    await context.loader.create({ name: 'cordis:include', config: { path: pathToFileURL(configPath).href } })
    await context.loader.await()

    const fixtureCtx = context.isolate('sessionData')
    await fixtureCtx.plugin(MemorySessionDataService)
    const owner = await agent(context, fixtureCtx)
    const signal = new AbortController().signal
    const spawn = await executeToolFixture(context, {
      signal, callId: brandString<ToolCallId>('spawn'), name: 'terminal_open', arguments: { type: 'shell', name: 'main', cwd: root }, agent: owner,
    })
    expect(resultText(spawn)).toContain('started terminal session pty-1 (main)')

    await executeToolFixture(context, {
      signal, callId: brandString<ToolCallId>('state'), name: 'terminal_send', arguments: { sessionId: 'pty-1', text: 'export KEEP=loader; cd /' }, agent: owner,
    })
    const read = await executeToolFixture(context, {
      signal, callId: brandString<ToolCallId>('read'), name: 'terminal_send', arguments: { sessionId: 'pty-1', text: 'printf "cwd=%s keep=%s\\n" "$PWD" "$KEEP"' }, agent: owner,
    })
    expect(resultText(read)).toContain('cwd=/ keep=loader')
    expect(context.terminals.list(owner)).toHaveLength(1)
  }, 15_000)
})
