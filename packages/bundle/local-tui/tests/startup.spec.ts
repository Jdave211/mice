import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { internals as cmdlineInternals, provideCmdline } from '@deepseek-ai/dsh-cmdline'
import { apply, TUI_STARTUP_SERVICE, type TuiStartupValues } from '../src/startup.ts'

const originalOut = cmdlineInternals.stdout
const originalErr = cmdlineInternals.stderr
afterEach(() => {
  cmdlineInternals.stdout = originalOut
  cmdlineInternals.stderr = originalErr
})

function invoke(args: readonly string[]): {
  ctx: Context
  values: TuiStartupValues | undefined
  exits: number[]
  out: string
  err: string
} {
  const ctx = new Context()
  const exits: number[] = []
  let out = ''
  let err = ''
  cmdlineInternals.stdout = { write: (chunk: string) => { out += chunk; return true } }
  cmdlineInternals.stderr = { write: (chunk: string) => { err += chunk; return true } }
  provideCmdline(ctx, { args, exit: (code) => { exits.push(code) } })
  apply(ctx)
  return { ctx, values: ctx.get(TUI_STARTUP_SERVICE), exits, out, err }
}

describe('local-tui startup', () => {
  it('publishes interactive defaults for a bare invocation', () => {
    const { values, exits } = invoke([])
    expect(exits).toEqual([])
    expect(values).toEqual({
      prompt: undefined,
      resumeSessionId: undefined,
      model: undefined,
      permissionMode: undefined,
      trace: true,
      color: true,
      additionalWritableRoots: [],
      taskMode: 'coding',
    })
  })

  it('joins a first prompt and parses every option', () => {
    const { values, exits } = invoke([
      '--resume', 'session-1',
      '--model', 'qwen3.5:4b',
      '--permission-mode', 'read-only',
      '--no-trace',
      '--no-color',
      '--add-dir', '/tmp/a',
      '--add-dir', '/tmp/b',
      '--add-dir', '/tmp/a',
      '--task', 'search',
      'fix', 'the', 'tests',
    ])
    expect(exits).toEqual([])
    expect(values).toEqual({
      prompt: 'fix the tests',
      resumeSessionId: 'session-1',
      model: 'qwen3.5:4b',
      permissionMode: 'read-only',
      trace: false,
      color: false,
      additionalWritableRoots: ['/tmp/a', '/tmp/b'],
      taskMode: 'search',
    })
  })

  it('keeps the stdin marker as the prompt and accepts --trace', () => {
    const stdin = invoke(['-'])
    expect(stdin.values?.prompt).toBe('-')
    const traced = invoke(['--no-trace', '--trace', 'go'])
    expect(traced.values?.trace).toBe(true)
    const untraced = invoke(['--trace', '--no-trace', 'go'])
    expect(untraced.values?.trace).toBe(false)
  })

  it.each([
    [['-', 'extra'], /only prompt argument/u],
    [['   '], /must not be blank/u],
    [['--resume', '  ', 'go'], /non-empty session id/u],
    [['--model', '  ', 'go'], /non-empty model tag/u],
    [['--permission-mode', '  ', 'go'], /non-empty preset name/u],
    [['--add-dir', 'relative', 'go'], /absolute directory path/u],
    [['--task', 'bogus', 'go'], /--task must be one of/u],
  ])('rejects invalid arguments %j', (args, message) => {
    const { values, exits, out, err } = invoke(args)
    expect(values).toBeUndefined()
    expect(exits).toEqual([1])
    expect(`${out}${err}`).toMatch(message)
  })

  it('prints help without publishing the startup service', () => {
    const { values, exits, out } = invoke(['--help'])
    expect(values).toBeUndefined()
    expect(exits).toEqual([0])
    expect(out).toContain('Usage: mice')
    expect(out).toContain('--resume <session-id>')
  })
})
