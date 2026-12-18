/** `mice` argument normalization for the interactive, one-shot, model, and profile forms. */

import { describe, expect, it } from 'vitest'
import { applyMiceEnv, transformMiceArgs } from '../src/mice-args.ts'

describe('mice argument normalization', () => {
  it('starts the interactive local terminal profile for a bare invocation', () => {
    expect(transformMiceArgs([])).toEqual(['--profile', 'local-tui'])
  })

  it('starts interactive mode with an initial prompt or TUI flags', () => {
    expect(transformMiceArgs(['fix the tests'])).toEqual(['--profile', 'local-tui', 'fix the tests'])
    expect(transformMiceArgs(['--resume', 'session-1'])).toEqual(['--profile', 'local-tui', '--resume', 'session-1'])
    expect(transformMiceArgs(['--model', 'qwen3.5:4b'])).toEqual(['--profile', 'local-tui', '--model', 'qwen3.5:4b'])
    expect(transformMiceArgs(['--help'])).toEqual(['--profile', 'local-tui', '--help'])
  })

  it('maps run and print mode to the one-shot local profile', () => {
    expect(transformMiceArgs(['run', 'do', 'it'])).toEqual(['--profile', 'local', '--trace', 'do', 'it'])
    expect(transformMiceArgs(['-p', 'do', 'it'])).toEqual(['--profile', 'local', '--trace', 'do', 'it'])
    expect(transformMiceArgs(['--print', 'do', 'it'])).toEqual(['--profile', 'local', '--trace', 'do', 'it'])
  })

  it('maps a bare run to interactive mode and models to local-models', () => {
    expect(transformMiceArgs(['run'])).toEqual(['--profile', 'local-tui'])
    expect(transformMiceArgs(['models', 'list'])).toEqual(['local-models', 'list'])
    expect(transformMiceArgs(['models'])).toEqual(['local-models'])
  })

  it('keeps explicit profiles and launcher flags untouched', () => {
    expect(transformMiceArgs(['local-web', '--port', '3099'])).toEqual(['local-web', '--port', '3099'])
    expect(transformMiceArgs(['local', 'task'])).toEqual(['local', 'task'])
    expect(transformMiceArgs(['--profile', 'web', '--help'])).toEqual(['--profile', 'web', '--help'])
    expect(transformMiceArgs(['--patch', 'extra.yml'])).toEqual(['--patch', 'extra.yml'])
    expect(transformMiceArgs(['plugin', '--profile', 'local', 'list'])).toEqual(['plugin', '--profile', 'local', 'list'])
  })

  it('maps MICE_* environment aliases and defaults the Mice home to ~/.mice', () => {
    const env: NodeJS.ProcessEnv = {
      MICE_HOME: '/tmp/mice-home',
      MICE_MODEL: 'qwen3.5:4b',
      MICE_LOCAL_MODEL: 'ignored:1b',
      MICE_OLLAMA_URL: 'http://127.0.0.1:11434',
      MICE_LOCAL_BASE_URL: 'http://127.0.0.1:11435',
      MICE_CONTEXT_WINDOW: '16384',
      MICE_SEARXNG_URL: 'http://127.0.0.1:8080',
      MICE_BING_URL: 'https://bing.example/search',
      MICE_MEMORY_DB: '/tmp/memory.db',
      MICE_BROWSER_EXECUTABLE: '/tmp/chrome',
      MICE_OLLAMA_KEEP_ALIVE: '30m',
      MICE_PERMISSION_MODE: 'read-only',
      DSH_LOCAL_MODEL: 'legacy:old',
    }
    applyMiceEnv(env, '/home/demo')
    expect(env).toMatchObject({
      DSH_HOME: '/tmp/mice-home',
      DSH_LOCAL_MODEL: 'qwen3.5:4b',
      DSH_OLLAMA_URL: 'http://127.0.0.1:11434',
      DSH_LOCAL_BASE_URL: 'http://127.0.0.1:11435',
      DSH_LOCAL_CONTEXT_WINDOW: '16384',
      DSH_SEARXNG_URL: 'http://127.0.0.1:8080',
      DSH_BING_URL: 'https://bing.example/search',
      DSH_MICE_MEMORY_DB: '/tmp/memory.db',
      DSH_BROWSER_EXECUTABLE: '/tmp/chrome',
      DSH_OLLAMA_KEEP_ALIVE: '30m',
      DSH_PERMISSION_MODE: 'read-only',
    })
    const defaults: NodeJS.ProcessEnv = {}
    applyMiceEnv(defaults, '/home/demo')
    expect(defaults.DSH_HOME).toBe('/home/demo/.mice')
    const legacy: NodeJS.ProcessEnv = { DSH_HOME: '/legacy', MICE_LOCAL_MODEL: 'mice:2b' }
    applyMiceEnv(legacy, '/home/demo')
    expect(legacy.DSH_HOME).toBe('/legacy')
    expect(legacy.DSH_LOCAL_MODEL).toBe('mice:2b')
  })

  it('passes version through to the launcher', () => {
    expect(transformMiceArgs(['--version'])).toEqual(['--version'])
    expect(transformMiceArgs(['-V'])).toEqual(['--version'])
  })
})
