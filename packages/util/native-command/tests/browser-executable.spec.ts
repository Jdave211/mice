import { join } from 'node:path'
import { expect, it } from 'vitest'
import {
  findSystemBrowserExecutable,
  playwrightChromiumInstallHint,
  resolveBrowserExecutable,
} from '../src/browser-executable.ts'

it('finds macOS browsers in the system and user application folders', () => {
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  expect(findSystemBrowserExecutable({
    platform: 'darwin',
    home: '/Users/tester',
    exists: path => path === chrome,
  })).toBe(chrome)
  const userBrave = '/Users/tester/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'
  expect(findSystemBrowserExecutable({
    platform: 'darwin',
    home: '/Users/tester',
    exists: path => path === userBrave,
  })).toBe(userBrave)
  expect(findSystemBrowserExecutable({ platform: 'darwin', exists: () => false })).toBeUndefined()
})

it('finds Windows browsers from case-insensitive environment roots', () => {
  const programFiles = { 'ProgramFiles': 'C:\\Program Files' }
  const edgeSuffix = join('Microsoft', 'Edge', 'Application', 'msedge.exe')
  const resolvedEdge = findSystemBrowserExecutable({
    platform: 'win32',
    env: programFiles,
    exists: path => path.endsWith(edgeSuffix),
  })
  expect(resolvedEdge?.endsWith(edgeSuffix)).toBe(true)
  const local = 'C:\\Users\\tester\\AppData\\Local'
  const braveSuffix = join('BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe')
  expect(findSystemBrowserExecutable({
    platform: 'win32',
    env: { localappdata: local },
    exists: path => path.endsWith(braveSuffix),
  })?.endsWith(braveSuffix)).toBe(true)
  expect(findSystemBrowserExecutable({
    platform: 'win32',
    env: { PROGRAMFILES: ' ', LOCALAPPDATA: undefined },
    exists: () => true,
  })).toBeUndefined()
  expect(findSystemBrowserExecutable({ platform: 'win32', env: {}, exists: () => true })).toBeUndefined()
})

it('finds Linux browsers from common paths and PATH entries', () => {
  expect(findSystemBrowserExecutable({
    platform: 'linux',
    env: {},
    exists: path => path === '/usr/bin/chromium',
  })).toBe('/usr/bin/chromium')
  expect(findSystemBrowserExecutable({
    platform: 'linux',
    env: { PATH: ':/opt/browsers::/usr/local/bin' },
    exists: path => path === '/opt/browsers/brave-browser',
  })).toBe('/opt/browsers/brave-browser')
  expect(findSystemBrowserExecutable({ platform: 'linux', env: { PATH: '' }, exists: () => false })).toBeUndefined()
  expect(findSystemBrowserExecutable({ platform: 'freebsd', exists: () => true })).toBeUndefined()
  expect(findSystemBrowserExecutable({ platform: 'linux', env: { PATH: '' } })).toBeUndefined()
})

it('prefers an override, then bundled Chromium, then a system browser', () => {
  const any = () => true
  expect(resolveBrowserExecutable({ override: ' /custom/chrome ', bundled: '/bundled', exists: any })).toEqual({
    kind: 'found',
    path: '/custom/chrome',
    source: 'override',
  })
  expect(resolveBrowserExecutable({ override: '/missing/chrome', bundled: '/bundled', exists: path => path === '/bundled' })).toEqual({
    kind: 'override-missing',
    path: '/missing/chrome',
  })
  expect(resolveBrowserExecutable({ override: '  ', bundled: ' /bundled ', exists: any })).toEqual({
    kind: 'found',
    path: '/bundled',
    source: 'bundled',
  })
  const system = findSystemBrowserExecutable({
    platform: 'linux',
    env: {},
    exists: path => path === '/usr/bin/google-chrome',
  })
  expect(system).toBe('/usr/bin/google-chrome')
  expect(resolveBrowserExecutable({
    platform: 'linux',
    env: {},
    bundled: '/missing/bundled',
    exists: path => path === system,
  })).toEqual({
    kind: 'found',
    path: '/usr/bin/google-chrome',
    source: 'system',
  })
  expect(resolveBrowserExecutable({
    platform: 'linux',
    env: {},
    bundled: '   ',
    exists: () => false,
  })).toEqual({ kind: 'missing' })
})

it('names the matching playwright-core install command and browser install slash command', () => {
  const hint = playwrightChromiumInstallHint('1.2.3-alpha.4')
  expect(hint).toContain('/browser install')
  expect(hint).toContain('npx --yes playwright-core@1.2.3-alpha.4 install chromium')
  expect(hint).toContain('MICE_BROWSER_EXECUTABLE')
})
