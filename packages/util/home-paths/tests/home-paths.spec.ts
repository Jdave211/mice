import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  AGENTS_HOME_DIR_NAME,
  DEFAULT_AGENTS_HOME_DISPLAY,
  DEFAULT_MICE_HOME_DISPLAY,
  MICE_HOME_DIR_NAME,
  agentsHomeDisplay,
  canonicalizeWatchPath,
  defaultAgentsHome,
  defaultMiceHome,
  miceCachePath,
  miceHomeDisplay,
  miceHomePath,
  micePath,
  expandHomePath,
  resolveAgentsHome,
  resolveMiceHome,
} from '@mice-ai/mice-home-paths'

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('mice path helpers', () => {
  it('owns the shared default MICE home directory name', () => {
    expect(MICE_HOME_DIR_NAME).toBe('.mice')
    expect(DEFAULT_MICE_HOME_DISPLAY).toBe('~/.mice')
    expect(defaultMiceHome()).toBe(join(homedir(), '.mice'))
  })

  it('expands tilde paths without changing non-tilde paths', () => {
    expect(expandHomePath('~')).toBe(homedir())
    expect(expandHomePath('~/.mice')).toBe(join(homedir(), '.mice'))
    expect(expandHomePath('~\\.mice')).toBe(join(homedir(), '.mice'))
    expect(expandHomePath('/tmp/.mice')).toBe('/tmp/.mice')
    expect(expandHomePath('~other/.mice')).toBe('~other/.mice')
  })

  it('resolves explicit path before MICE_HOME and the default', () => {
    const envHome = join(homedir(), 'env-mice')

    expect(resolveMiceHome('/tmp/explicit-mice', { MICE_HOME: '~/env-mice' })).toBe(resolve('/tmp/explicit-mice'))
    expect(resolveMiceHome(undefined, { MICE_HOME: '~/env-mice' })).toBe(envHome)
    expect(resolveMiceHome(undefined, {})).toBe(defaultMiceHome())
  })

  it('treats an empty or whitespace-only MICE_HOME as unset', () => {
    expect(resolveMiceHome(undefined, { MICE_HOME: '' })).toBe(defaultMiceHome())
    expect(resolveMiceHome(undefined, { MICE_HOME: '   ' })).toBe(defaultMiceHome())
  })

  it('joins child segments onto the resolved MICE_HOME', () => {
    vi.stubEnv('MICE_HOME', '~/env-mice')
    expect(miceHomePath()).toBe(join(homedir(), 'env-mice'))
    expect(miceHomePath('storages', 'cache')).toBe(join(homedir(), 'env-mice', 'storages', 'cache'))
  })

  it('labels a resolved home by whether it is the default root', () => {
    expect(miceHomeDisplay(resolve(defaultMiceHome()))).toBe('~/.mice')
    expect(miceHomeDisplay('/some/other/root')).toBe('$MICE_HOME')
  })

  it('owns the shared default agents home directory name', () => {
    expect(AGENTS_HOME_DIR_NAME).toBe('.agents')
    expect(DEFAULT_AGENTS_HOME_DISPLAY).toBe('~/.agents')
    expect(defaultAgentsHome()).toBe(join(homedir(), '.agents'))
  })

  it('resolves an explicit agents home before MICE_AGENTS_HOME and the default', () => {
    const envHome = join(homedir(), 'env-agents')

    expect(resolveAgentsHome('/tmp/explicit-agents', { MICE_AGENTS_HOME: '~/env-agents' })).toBe(resolve('/tmp/explicit-agents'))
    expect(resolveAgentsHome(undefined, { MICE_AGENTS_HOME: '~/env-agents' })).toBe(envHome)
    expect(resolveAgentsHome(undefined, {})).toBe(defaultAgentsHome())
  })

  it('treats an empty or whitespace-only MICE_AGENTS_HOME as unset', () => {
    expect(resolveAgentsHome(undefined, { MICE_AGENTS_HOME: '' })).toBe(defaultAgentsHome())
    expect(resolveAgentsHome(undefined, { MICE_AGENTS_HOME: '   ' })).toBe(defaultAgentsHome())
  })

  it('labels a resolved agents home by whether it is the default root', () => {
    expect(agentsHomeDisplay(resolve(defaultAgentsHome()))).toBe('~/.agents')
    expect(agentsHomeDisplay('/some/other/root')).toBe('$MICE_AGENTS_HOME')
  })

  it.each([
    [undefined, join(homedir(), '.mice')],
    ['', join(homedir(), '.mice')],
    ['   ', join(homedir(), '.mice')],
    ['~/env-mice', join(homedir(), 'env-mice')],
    ['./relative-mice', resolve('./relative-mice')],
  ] as const)('resolves cache paths with MICE_HOME=%j', (home, expectedHome) => {
    vi.stubEnv('MICE_HOME', home)
    try {
      expect(miceCachePath()).toBe(join(expectedHome, 'cache'))
      expect(miceCachePath('models', 'index.json')).toBe(join(expectedHome, 'cache', 'models', 'index.json'))
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('resolves configured cache homes before the environment', () => {
    vi.stubEnv('MICE_HOME', '~/env-mice')
    try {
      expect(miceCachePath({ miceHome: '~/explicit-mice' })).toBe(join(homedir(), 'explicit-mice', 'cache'))
      expect(miceCachePath({ miceHome: './explicit-mice' }, 'attachments', 'request-images'))
        .toBe(resolve('./explicit-mice/cache/attachments/request-images'))
      expect(miceCachePath({}, 'attachments')).toBe(join(homedir(), 'env-mice', 'cache', 'attachments'))
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it.each([
    [undefined, join(homedir(), '.mice')],
    ['', join(homedir(), '.mice')],
    ['~/env-mice', join(homedir(), 'env-mice')],
    ['./relative-mice', resolve('./relative-mice')],
  ] as const)('resolves category paths with MICE_HOME=%j', (home, expectedHome) => {
    vi.stubEnv('MICE_HOME', home)
    for (const category of ['config', 'data', 'state', 'cache', 'backup'] as const) {
      expect(micePath(category)).toBe(join(expectedHome, category))
      expect(micePath(category, 'owner', 'file.json')).toBe(join(expectedHome, category, 'owner', 'file.json'))
    }
  })

  it('resolves a configured category home before the environment', () => {
    vi.stubEnv('MICE_HOME', '~/env-mice')
    expect(micePath({ category: 'state', miceHome: '~/explicit-mice' }, 'logs')).toBe(join(homedir(), 'explicit-mice', 'state', 'logs'))
    expect(micePath({ category: 'data', miceHome: undefined })).toBe(join(homedir(), 'env-mice', 'data'))
  })

  it('canonicalizes a watcher ancestor while preserving a missing suffix', async () => {
    const root = await mkdtemp(join(tmpdir(), 'mice-watch-path-'))
    const target = join(root, 'target')
    const alias = join(root, 'alias')
    try {
      await mkdir(target)
      await symlink(target, alias, process.platform === 'win32' ? 'junction' : 'dir')
      await expect(canonicalizeWatchPath(alias)).resolves.toBe(await realpath(target))
      await expect(canonicalizeWatchPath(join(alias, 'later', 'config.yml'))).resolves.toBe(
        join(await realpath(target), 'later', 'config.yml'),
      )
      const file = join(root, 'file')
      await writeFile(file, 'not a directory')
      await expect(canonicalizeWatchPath(join(file, 'child'))).rejects.toMatchObject({ code: 'ENOTDIR' })
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})
