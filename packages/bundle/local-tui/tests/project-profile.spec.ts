import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  discoverProjectProfile,
  formatProjectProfile,
  summarizeLanguages,
} from '../src/project-profile.ts'

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
})

async function tempDir(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'mice-project-profile-'))
  cleanups.push(async () => { await rm(root, { recursive: true, force: true }) })
  return root
}

describe('project profile discovery', () => {
  it('summarizes observed source languages by count and ignores non-code paths', () => {
    const languages = summarizeLanguages([
      'src/a.ts', 'src/b.tsx', 'src/c.js', 'pkg/main.go', 'pkg/util.go', 'tests/test_app.py',
      'README.md', 'LICENSE',
    ])
    expect(languages).toEqual([
      { name: 'Go', files: 2 },
      { name: 'TypeScript', files: 2 },
      { name: 'JavaScript', files: 1 },
      { name: 'Python', files: 1 },
    ])
    expect(summarizeLanguages(['a.go', 'a.py', 'a.ts', 'a.rs', 'a.rb'])).toHaveLength(4)
    expect(summarizeLanguages([])).toEqual([])
  })

  it('infers package scripts with packageManager, lockfile, and default package managers', async () => {
    for (const [manager, lock, expected] of [
      ['pnpm@10.0.0', undefined, 'pnpm run test'],
      [undefined, 'pnpm-lock.yaml', 'pnpm run test'],
      [undefined, 'bun.lock', 'bun run test'],
      [undefined, 'yarn.lock', 'yarn run test'],
      [undefined, undefined, 'npm run test'],
    ] as const) {
      const cwd = await tempDir()
      await writeFile(join(cwd, 'package.json'), JSON.stringify({
        ...(manager === undefined ? {} : { packageManager: manager }),
        scripts: {
          test: 'vitest', build: 'tsc', lint: 'eslint .', typecheck: 'tsc --noEmit',
          'test:unit': 'vitest run', custom: 'echo custom',
        },
      }))
      if (lock !== undefined) await writeFile(join(cwd, lock), '')
      const profile = await discoverProjectProfile(cwd, ['src/a.ts'])
      expect(profile.manifests).toEqual(['package.json'])
      expect(profile.languages).toEqual([{ name: 'TypeScript', files: 1 }])
      expect(profile.checks.map(check => check.command)).toEqual([
        expected,
        `${expected.split(' ')[0]} run build`,
        `${expected.split(' ')[0]} run lint`,
        `${expected.split(' ')[0]} run typecheck`,
      ])
      expect(profile.checks[0]?.kind).toBe('test')
      expect(formatProjectProfile(profile)).toContain('Project profile: languages TypeScript (1); checks test')
    }
  })

  it('detects Go, Rust, Python, and Makefile checks', async () => {
    const go = await tempDir()
    await writeFile(join(go, 'go.mod'), 'module example.com/demo\n')
    const goProfile = await discoverProjectProfile(go, ['main.go', 'pkg/add.go'])
    expect(goProfile.checks).toEqual([
      { kind: 'test', command: 'go test ./...', source: 'go.mod' },
      { kind: 'build', command: 'go build ./...', source: 'go.mod' },
    ])

    const rust = await tempDir()
    await writeFile(join(rust, 'Cargo.toml'), '[package]\nname = "demo"\n')
    const rustProfile = await discoverProjectProfile(rust, ['src/lib.rs'])
    expect(rustProfile.checks).toEqual([
      { kind: 'test', command: 'cargo test', source: 'Cargo.toml' },
      { kind: 'build', command: 'cargo check', source: 'Cargo.toml' },
    ])

    const python = await tempDir()
    await writeFile(join(python, 'pyproject.toml'), '[tool.pytest.ini_options]\n')
    expect((await discoverProjectProfile(python, ['src/app.py'])).checks).toEqual([
      { kind: 'test', command: 'python3 -m pytest -q', source: 'pyproject.toml' },
    ])
    const pythonOnly = await tempDir()
    await mkdir(join(pythonOnly, 'src'))
    expect((await discoverProjectProfile(pythonOnly, ['src/app.py'])).checks).toEqual([
      { kind: 'test', command: 'python3 -m unittest', source: 'python files' },
    ])

    const pythonUnittest = await tempDir()
    await mkdir(join(pythonUnittest, 'tests'))
    await writeFile(join(pythonUnittest, 'tests/test_calc.py'), 'import unittest\n\nclass CalcTest(unittest.TestCase):\n    pass\n')
    expect((await discoverProjectProfile(pythonUnittest, ['src/calc.py', 'tests/test_calc.py'])).checks).toEqual([
      { kind: 'test', command: 'python3 -m unittest', source: 'python files' },
    ])

    const pythonPytest = await tempDir()
    await mkdir(join(pythonPytest, 'tests'))
    await writeFile(join(pythonPytest, 'tests/test_calc.py'), 'import pytest\n\ndef test_add():\n    assert True\n')
    expect((await discoverProjectProfile(pythonPytest, ['src/calc.py', 'tests/test_calc.py'])).checks).toEqual([
      { kind: 'test', command: 'python3 -m pytest -q', source: 'python tests' },
    ])

    const genericPyproject = await tempDir()
    await writeFile(join(genericPyproject, 'pyproject.toml'), '[project]\nname = "demo"\n')
    expect((await discoverProjectProfile(genericPyproject, ['src/app.py'])).checks).toEqual([
      { kind: 'test', command: 'python3 -m unittest', source: 'pyproject.toml' },
    ])

    const setupCfgPytest = await tempDir()
    await writeFile(join(setupCfgPytest, 'setup.cfg'), '[tool:pytest]\ntestpaths = tests\n')
    expect((await discoverProjectProfile(setupCfgPytest, ['src/app.py'])).checks).toEqual([
      { kind: 'test', command: 'python3 -m pytest -q', source: 'setup.cfg' },
    ])

    const toxPytest = await tempDir()
    await writeFile(join(toxPytest, 'tox.ini'), '[pytest]\naddopts = -q\n')
    expect((await discoverProjectProfile(toxPytest, ['src/app.py'])).checks).toEqual([
      { kind: 'test', command: 'python3 -m pytest -q', source: 'tox.ini' },
    ])

    const pytestIni = await tempDir()
    await writeFile(join(pytestIni, 'pytest.ini'), '[pytest]\n')
    expect((await discoverProjectProfile(pytestIni, ['src/app.py'])).checks).toEqual([
      { kind: 'test', command: 'python3 -m pytest -q', source: 'pytest.ini' },
    ])

    const setupPy = await tempDir()
    await writeFile(join(setupPy, 'setup.py'), 'from setuptools import setup\nsetup(name="demo")\n')
    expect((await discoverProjectProfile(setupPy, ['src/app.py'])).checks).toEqual([
      { kind: 'test', command: 'python3 -m unittest', source: 'setup.py' },
    ])

    const setupCfgPlain = await tempDir()
    await writeFile(join(setupCfgPlain, 'setup.cfg'), '[metadata]\nname = demo\n')
    expect((await discoverProjectProfile(setupCfgPlain, ['src/app.py'])).checks).toEqual([
      { kind: 'test', command: 'python3 -m unittest', source: 'setup.cfg' },
    ])

    const toxPlain = await tempDir()
    await writeFile(join(toxPlain, 'tox.ini'), '[tox]\nenvlist = py312\n')
    expect((await discoverProjectProfile(toxPlain, ['src/app.py'])).checks).toEqual([
      { kind: 'test', command: 'python3 -m unittest', source: 'tox.ini' },
    ])

    const testPaths = await tempDir()
    await mkdir(join(testPaths, 'tests'))
    await writeFile(join(testPaths, 'test_top.py'), 'import pytest\n')
    await writeFile(join(testPaths, 'calc_test.py'), 'import pytest\n')
    await writeFile(join(testPaths, 'tests/test_a.py'), 'import pytest\n')
    expect((await discoverProjectProfile(testPaths, [
      'src/calc.py', 'README.md', 'tests/test_a.py', 'test_top.py', 'calc_test.py', 'tests/missing.py',
    ])).checks).toEqual([
      { kind: 'test', command: 'python3 -m pytest -q', source: 'python tests' },
    ])

    const manyTests = await tempDir()
    await mkdir(join(manyTests, 'tests'))
    const paths: string[] = []
    for (let index = 0; index < 9; index += 1) {
      const name = `tests/test_${String(index)}.py`
      paths.push(name)
      await writeFile(join(manyTests, name), index === 8 ? 'import pytest\n' : 'x = 1\n')
    }
    expect((await discoverProjectProfile(manyTests, paths)).checks).toEqual([
      { kind: 'test', command: 'python3 -m unittest', source: 'python files' },
    ])

    const make = await tempDir()
    await writeFile(join(make, 'Makefile'), [
      '# comment',
      '.PHONY: test build',
      'test:',
      '\tgo test ./...',
      'check: test',
      'lint:',
      'build:',
      '\techo build',
    ].join('\n'))
    const makeProfile = await discoverProjectProfile(make, [])
    expect(makeProfile.manifests).toEqual(['Makefile'])
    expect(makeProfile.checks.map(check => check.command)).toEqual(['make test', 'make check', 'make lint', 'make build'])
    expect(makeProfile.checks.map(check => check.kind)).toEqual(['test', 'check', 'lint', 'build'])
  })

  it('handles missing or malformed manifests and renders manifests-only profiles', async () => {
    const empty = await tempDir()
    expect(formatProjectProfile(await discoverProjectProfile(empty))).toBe('')

    const malformed = await tempDir()
    await writeFile(join(malformed, 'package.json'), '{not json')
    const profile = await discoverProjectProfile(malformed, ['src/main.ts'])
    expect(profile.manifests).toEqual(['package.json'])
    expect(profile.checks).toEqual([])
    expect(formatProjectProfile(profile)).toContain('no standard test/build command detected')
    expect(formatProjectProfile(profile)).toContain('package.json')
  })
})
