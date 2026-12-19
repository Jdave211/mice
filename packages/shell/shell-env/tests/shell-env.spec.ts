/**
 * Registry tests for `@mice-ai/mice-shell-env`: built-in facts, contributor
 * ownership and validation, collection ordering, effect-scoped disposal, and
 * the explicit disposer contract.
 */

import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@mice-ai/cordis'
import type { ToolCallId } from '@mice-ai/mice-llm'
import type { Agent } from '@mice-ai/mice-agent'
import { SESSION_FORMAT_VERSION } from '@mice-ai/mice-session'
import type { ToolExecution } from '@mice-ai/mice-tools'
import { ShellEnvRegistry } from '@mice-ai/mice-shell-env'
import * as BashEnvPlugin from '@mice-ai/mice-shell-env'
import { brandString } from '@mice-ai/mice-brand'

const testToolSignal = new AbortController().signal

afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks() })

function execution(sessionId?: string): ToolExecution {
  return {
    signal: testToolSignal,
    token: Symbol('bash-env-test') as ToolExecution['token'],
    callId: brandString<ToolCallId>('bash-env-call'),
    rootCallId: brandString<ToolCallId>('bash-env-call'),
    name: 'bash',
    arguments: { command: 'true' },
    ...(sessionId === undefined
      ? {}
      : {
        agent: {
          session: {
            header: { version: SESSION_FORMAT_VERSION, id: sessionId, createdAt: 0, isSeeded: false },
          },
        } as unknown as Agent,
      }),
  }
}

describe('ShellEnvRegistry', () => {
  it('collects unconditional shell facts and the current agent session id', () => {
    const ctx = new Context()
    const registry = new ShellEnvRegistry(ctx, { miceHome: './test-mice-home' })

    expect(registry.collect(execution())).toEqual({
      MICE_HOME: resolve('./test-mice-home'),
      MICE_NODE_EXECUTABLE: process.execPath,
      MICE_SHELL: '1',
    })
    expect(registry.collect(execution('session-a'))).toEqual({
      MICE_HOME: resolve('./test-mice-home'),
      MICE_NODE_EXECUTABLE: process.execPath,
      MICE_SESSION_ID: 'session-a',
      MICE_SHELL: '1',
    })
  })

  it('omits the Node executable inside a single-executable application', () => {
    vi.spyOn(process, 'getBuiltinModule').mockReturnValue({ isSea: () => true })
    expect(new ShellEnvRegistry(new Context()).collect(execution())).not.toHaveProperty('MICE_NODE_EXECUTABLE')
  })

  it('keeps the Node executable where the runtime answers no single-executable module', () => {
    vi.spyOn(process, 'getBuiltinModule').mockReturnValue(undefined)
    expect(new ShellEnvRegistry(new Context()).collect(execution()).MICE_NODE_EXECUTABLE).toBe(process.execPath)
  })

  it('collects the launcher-provided profile name, directory, and installation directory when a profile context exists', () => {
    const ctx = new Context()
    ctx.provide('profileContext', {
      name: 'web', dir: '/profiles/web', patchPath: '/profiles/web/cordis.patch.yml', installAnchor: '/mice/package.json',
      cwd: '/work', home: '/home', startedBundles: [], overlayPaths: [], telemetryDisabledEnv: undefined,
    })
    const registry = new ShellEnvRegistry(ctx, { miceHome: './test-mice-home' })
    expect(registry.collect(execution())).toMatchObject({
      MICE_INSTALL_DIR: '/mice', MICE_PROFILE: 'web', MICE_PROFILE_DIR: '/profiles/web',
    })
    for (const key of ['MICE_PROFILE', 'MICE_INSTALL_DIR', 'MICE_NODE_EXECUTABLE']) {
      expect(() => registry.register({
        name: `${key}-claimer`,
        variables: { [key]: { description: 'Reserved key.' } },
        resolve: () => ({}),
      })).toThrow(new RegExp(`reserved key "${key}"`))
    }
  })

  it('resolves MICE_HOME from the ambient override or the user-home default', () => {
    vi.stubEnv('MICE_HOME', './ambient-mice-home')
    const fromEnvironment = new ShellEnvRegistry(new Context())
    expect(fromEnvironment.collect(execution()).MICE_HOME).toBe(resolve('./ambient-mice-home'))

    vi.stubEnv('MICE_HOME', undefined)
    const fromDefault = new ShellEnvRegistry(new Context())
    expect(fromDefault.collect(execution()).MICE_HOME).toBe(join(homedir(), '.mice'))
  })

  it('collects declared contributor variables and omits unavailable values', () => {
    const ctx = new Context()
    const registry = new ShellEnvRegistry(ctx, { miceHome: './test-mice-home' })
    registry.register({
      name: 'optional-session-fact',
      variables: {
        MICE_SESSION_OPTIONAL: { description: 'Optional session-scoped test fact.' },
      },
      resolve: exec => exec.agent === undefined ? {} : { MICE_SESSION_OPTIONAL: exec.agent.session.header.id },
    })
    registry.register({
      name: 'always-available-fact',
      variables: {
        MICE_ALWAYS_AVAILABLE: { description: 'Always-available test fact.' },
      },
      resolve: () => ({ MICE_ALWAYS_AVAILABLE: 'yes' }),
    })

    expect(registry.collect(execution())).not.toHaveProperty('MICE_SESSION_OPTIONAL')
    expect(registry.collect(execution()).MICE_ALWAYS_AVAILABLE).toBe('yes')
    expect(registry.collect(execution('session-b')).MICE_SESSION_OPTIONAL).toBe('session-b')
    expect(registry.list()).toEqual([
      {
        contributor: 'always-available-fact',
        description: 'Always-available test fact.',
        key: 'MICE_ALWAYS_AVAILABLE',
      },
      {
        contributor: 'optional-session-fact',
        description: 'Optional session-scoped test fact.',
        key: 'MICE_SESSION_OPTIONAL',
      },
    ])
  })

  it('rejects duplicate variable ownership at registration time', () => {
    const ctx = new Context()
    const registry = new ShellEnvRegistry(ctx, { miceHome: './test-mice-home' })
    registry.register({
      name: 'first',
      variables: { MICE_SHARED: { description: 'First owner.' } },
      resolve: () => ({ MICE_SHARED: 'first' }),
    })

    expect(() => registry.register({
      name: 'second',
      variables: { MICE_SHARED: { description: 'Second owner.' } },
      resolve: () => ({ MICE_SHARED: 'second' }),
    })).toThrow(/MICE_SHARED.*first.*second|MICE_SHARED.*second.*first/)
  })

  it('rejects duplicate contributor names and malformed declarations', () => {
    const registry = new ShellEnvRegistry(new Context(), { miceHome: './test-mice-home' })
    registry.register({
      name: 'declared',
      variables: { MICE_DECLARED: { description: 'Declared fact.' } },
      resolve: () => ({}),
    })

    expect(() => registry.register({
      name: 'declared',
      variables: { MICE_ANOTHER: { description: 'Another fact.' } },
      resolve: () => ({}),
    })).toThrow(/already registered/)
    expect(() => registry.register({
      name: ' ',
      variables: { MICE_BLANK_NAME: { description: 'Blank owner.' } },
      resolve: () => ({}),
    })).toThrow(/name must be non-empty/)
    expect(() => registry.register({
      name: 'invalid-key',
      variables: { mice_invalid: { description: 'Invalid key.' } } as unknown as Record<'MICE_INVALID', { description: string }>,
      resolve: () => ({}),
    })).toThrow(/invalid key/)
    expect(() => registry.register({
      name: 'reserved-key',
      variables: { MICE_HOME: { description: 'Reserved key.' } },
      resolve: () => ({}),
    })).toThrow(/reserved key/)
    expect(() => registry.register({
      name: 'blank-description',
      variables: { MICE_BLANK_DESCRIPTION: { description: ' ' } },
      resolve: () => ({}),
    })).toThrow(/must describe/)
  })

  it('rejects undeclared variables returned by a contributor', () => {
    const ctx = new Context()
    const registry = new ShellEnvRegistry(ctx, { miceHome: './test-mice-home' })
    registry.register({
      name: 'drifted-provider',
      variables: { MICE_DECLARED: { description: 'Declared fact.' } },
      resolve: () => ({ MICE_UNDECLARED: 'bad' }),
    })

    expect(() => registry.collect(execution())).toThrow(/drifted-provider.*MICE_UNDECLARED/)
    expect(() => registry.collect(execution())).toThrow(expect.objectContaining({ name: 'ShellEnvError', code: 'SHELL_ENV_CONTRIBUTION_INVALID' }))
  })

  it('rejects non-string values returned by a contributor', () => {
    const registry = new ShellEnvRegistry(new Context(), { miceHome: './test-mice-home' })
    registry.register({
      name: 'wrong-value-type',
      variables: { MICE_STRING: { description: 'String fact.' } },
      resolve: () => ({ MICE_STRING: 42 }) as unknown as Record<'MICE_STRING', string>,
    })

    expect(() => registry.collect(execution())).toThrow(/wrong-value-type.*non-string.*MICE_STRING/)
    expect(() => registry.collect(execution())).toThrow(expect.objectContaining({ name: 'ShellEnvError', code: 'SHELL_ENV_CONTRIBUTION_INVALID' }))
  })

  it('removes an effect-scoped contributor when its plugin is disposed', async () => {
    const ctx = new Context()
    const registry = new ShellEnvRegistry(ctx, { miceHome: './test-mice-home' })
    const fiber = await ctx.plugin({
      inject: ['shellEnv'],
      apply(inner: Context) {
        inner.shellEnv.register({
          name: 'temporary',
          variables: { MICE_TEMPORARY: { description: 'Temporary fact.' } },
          resolve: () => ({ MICE_TEMPORARY: 'present' }),
        })
      },
    })

    expect(registry.collect(execution()).MICE_TEMPORARY).toBe('present')
    await fiber.dispose()
    expect(registry.collect(execution())).not.toHaveProperty('MICE_TEMPORARY')
  })

  it('returns an explicit contributor disposer', () => {
    const registry = new ShellEnvRegistry(new Context(), { miceHome: './test-mice-home' })
    const dispose = registry.register({
      name: 'explicit-disposal',
      variables: { MICE_EXPLICIT_DISPOSAL: { description: 'Explicitly disposed fact.' } },
      resolve: () => ({ MICE_EXPLICIT_DISPOSAL: 'present' }),
    })

    expect(registry.collect(execution()).MICE_EXPLICIT_DISPOSAL).toBe('present')
    dispose()
    expect(registry.collect(execution())).not.toHaveProperty('MICE_EXPLICIT_DISPOSAL')
  })

  it('the plugin registers the service with no contributors on load', async () => {
    const ctx = new Context()
    await ctx.plugin(BashEnvPlugin)
    expect(ctx.shellEnv).toBeInstanceOf(ShellEnvRegistry)
    expect(ctx.shellEnv.list()).toEqual([])
  })
})
