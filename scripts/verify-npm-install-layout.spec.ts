import { describe, expect, it } from 'vitest'
import { resolveNpmPackageLock, type NpmPackageLock, type RegistryIndex } from './benchmark-npm-resolution.ts'
import {
  assertDualMiceInstallLayout,
  assertRequiredPeerDeclared,
  assertResolutionWorkBudget,
  assertSingleExternalInstallation,
  buildDualMiceRegistry,
  MAX_RESOLUTION_WORK_UNITS,
  withNewerExternalRelease,
} from './verify-npm-install-layout.ts'

function validLayout(): NpmPackageLock {
  return {
    lockfileVersion: 3,
    packages: {
      '': { dependencies: { '@mice-ai/mice': '0.2.0', 'mice-previous': 'npm:@mice-ai/mice@0.1.0' } },
      'node_modules/@mice-ai/cordis': { version: '4.0.1' },
      'node_modules/@mice-ai/mice': {
        version: '0.2.0',
        dependencies: { '@mice-ai/mice-child': '^0.2.0' },
        peerDependencies: { '@mice-ai/cordis': '^4.0.1' },
      },
      'node_modules/@mice-ai/mice-child': {
        version: '0.2.0',
        dependencies: { '@mice-ai/mice-leaf': '^0.2.0' },
      },
      'node_modules/@mice-ai/mice-leaf': { version: '0.2.0' },
      'node_modules/mice-previous': {
        name: '@mice-ai/mice',
        version: '0.1.0',
        dependencies: { '@mice-ai/mice-child': '^0.1.0' },
        peerDependencies: { '@mice-ai/cordis': '^4.0.1' },
      },
      'node_modules/mice-previous/node_modules/@mice-ai/mice-child': {
        version: '0.1.0',
        dependencies: { '@mice-ai/mice-leaf': '^0.1.0' },
      },
      'node_modules/mice-previous/node_modules/@mice-ai/mice-leaf': { version: '0.1.0' },
    },
  }
}

describe('npm install layout verifier', () => {
  it('creates two incompatible versions of every MICE package', () => {
    const index: RegistryIndex = new Map([
      ['@mice-ai/mice', new Map([['0.1.1-rc.2', {
        name: '@mice-ai/mice',
        version: '0.1.1-rc.2',
        dependencies: { '@mice-ai/mice-child': '^0.1.1-rc.2' },
        peerDependencies: { '@mice-ai/cordis': '^4.0.1' },
      }]])],
      ['@mice-ai/mice-child', new Map([['0.1.1-rc.2', {
        name: '@mice-ai/mice-child',
        version: '0.1.1-rc.2',
      }]])],
      ['@mice-ai/cordis', new Map([['4.0.1', {
        name: '@mice-ai/cordis',
        version: '4.0.1',
      }]])],
    ])

    const dual = buildDualMiceRegistry(index, '0.1.1-rc.2')

    expect([...dual.get('@mice-ai/mice')?.keys() ?? []]).toEqual(['0.1.0', '0.2.0'])
    expect(dual.get('@mice-ai/mice')?.get('0.1.0')).toMatchObject({
      version: '0.1.0',
      dependencies: { '@mice-ai/mice-child': '^0.1.0' },
      peerDependencies: { '@mice-ai/cordis': '^4.0.1' },
    })
    expect(dual.get('@mice-ai/mice')?.get('0.2.0')).toMatchObject({
      version: '0.2.0',
      dependencies: { '@mice-ai/mice-child': '^0.2.0' },
    })
    expect(dual.get('@mice-ai/cordis')).toBe(index.get('@mice-ai/cordis'))
  })

  it('accepts isolated MICE releases with one shared Cordis installation', () => {
    expect(assertDualMiceInstallLayout(validLayout())).toEqual({
      micePackagesPerVersion: 3,
      checkedMiceEdges: 4,
    })
  })

  it.each([
    ['react', 'node_modules/react'],
    ['react-dom', 'node_modules/react-dom'],
    ['react', 'node_modules/mice-previous/node_modules/react'],
    ['react-dom', 'node_modules/mice-previous/node_modules/react-dom'],
  ])('rejects browser runtime %s installed at %s in the MICE-only consumer', (name, path) => {
    const layout = validLayout()
    const packages = { ...layout.packages, [path]: { version: '18.3.1' } }
    expect(() => assertDualMiceInstallLayout({ ...layout, packages })).toThrow(
      `${path}: ${name} is a browser build input`,
    )
  })

  it('rejects an internal edge that crosses release versions', () => {
    const layout = validLayout()
    const packages = { ...layout.packages }
    Reflect.deleteProperty(packages, 'node_modules/mice-previous/node_modules/@mice-ai/mice-leaf')

    expect(() => assertDualMiceInstallLayout({ ...layout, packages })).toThrow(
      'node_modules/mice-previous/node_modules/@mice-ai/mice-child: dependencies '
      + '@mice-ai/mice-leaf resolves to node_modules/@mice-ai/mice-leaf@0.2.0, expected 0.1.0',
    )
  })

  it('rejects a second Cordis installation', () => {
    const layout = validLayout()
    const packages = {
      ...layout.packages,
      'node_modules/mice-previous/node_modules/@mice-ai/cordis': { version: '4.0.1' },
    }

    expect(() => assertDualMiceInstallLayout({ ...layout, packages })).toThrow(
      'expected one shared @mice-ai/cordis',
    )
  })
})

/**
 * One MICE release in which `mice-first` depends on a package that requires zod as a peer and `mice-second`
 * pins zod. npm processes `mice-first` before `mice-second`.
 */
function sharedZodRegistry(firstDeclaresZod: boolean): RegistryIndex {
  const manifest = (name: string, fields: object = {}) =>
    [name, new Map([['1.0.0', { name, version: '1.0.0', ...fields }]])] as const
  return new Map([
    manifest('@mice-ai/mice', {
      dependencies: { '@mice-ai/mice-first': '1.0.0', '@mice-ai/mice-second': '1.0.0' },
    }),
    manifest('@mice-ai/mice-first', {
      dependencies: { 'zod-peer-host': '1.0.0', ...(firstDeclaresZod ? { zod: '4.6.6' } : {}) },
    }),
    manifest('@mice-ai/mice-second', { dependencies: { zod: '4.6.6' } }),
    manifest('zod-peer-host', { peerDependencies: { zod: '^4.0.0' } }),
    ['zod', new Map([['4.6.6', { name: 'zod', version: '4.6.6' }]])],
  ])
}

describe('shared external package installation', () => {
  it('adds one release a minor above the newest indexed version', () => {
    const index: RegistryIndex = new Map([
      ['zod', new Map([
        ['4.6.6', { name: 'zod', version: '4.6.6', engines: { node: '>=20' } }],
        ['4.4.3', { name: 'zod', version: '4.4.3' }],
      ])],
      ['other', new Map([['1.0.0', { name: 'other', version: '1.0.0' }]])],
    ])

    const newer = withNewerExternalRelease(index, 'zod')

    expect([...newer.get('zod')?.keys() ?? []]).toEqual(['4.6.6', '4.4.3', '4.7.0'])
    expect(newer.get('zod')?.get('4.7.0')).toEqual({ name: 'zod', version: '4.7.0', engines: { node: '>=20' } })
    expect(newer.get('other')).toBe(index.get('other'))
    expect([...index.get('zod')?.keys() ?? []]).toEqual(['4.6.6', '4.4.3'])
  })

  it('rejects an index without the external package', () => {
    expect(() => withNewerExternalRelease(new Map(), 'zod')).toThrow('registry contains no release of zod')
  })

  it('rejects a MICE package that leaves a required peer of its dependency undeclared', () => {
    expect(() => { assertRequiredPeerDeclared(sharedZodRegistry(false), 'zod') }).toThrow(
      'MICE package(s) depend on a package that requires zod as a peer without declaring zod:\n'
      + '  - @mice-ai/mice-first: zod-peer-host@1.0.0 requires zod@^4.0.0\n',
    )
  })

  it('accepts a declared peer, an optional peer, and a dependency range no indexed version satisfies', () => {
    expect(() => { assertRequiredPeerDeclared(sharedZodRegistry(true), 'zod') }).not.toThrow()

    const index = new Map(sharedZodRegistry(false))
    index.set('zod-peer-host', new Map([['1.0.0', {
      name: 'zod-peer-host',
      version: '1.0.0',
      peerDependencies: { zod: '^4.0.0' },
      peerDependenciesMeta: { zod: { optional: true } },
    }]]))
    expect(() => { assertRequiredPeerDeclared(index, 'zod') }).not.toThrow()

    index.set('zod-peer-host', new Map([['2.0.0', {
      name: 'zod-peer-host',
      version: '2.0.0',
      peerDependencies: { zod: '^4.0.0' },
    }]]))
    expect(() => { assertRequiredPeerDeclared(index, 'zod') }).not.toThrow()
  })

  it('accepts one top-level installation', () => {
    expect(() => {
      assertSingleExternalInstallation({
        lockfileVersion: 3,
        packages: {
          '': { dependencies: { '@mice-ai/mice': '1.0.0' } },
          'node_modules/@mice-ai/mice': { version: '1.0.0', dependencies: { zod: '4.6.6' } },
          'node_modules/zod': { version: '4.6.6' },
        },
      }, 'zod')
    }).not.toThrow()
  })

  it('rejects private copies and names the hoisted release and their paths', () => {
    expect(() => {
      assertSingleExternalInstallation({
        lockfileVersion: 3,
        packages: {
          'node_modules/@mice-ai/mice-a': { version: '1.0.0' },
          'node_modules/@mice-ai/mice-a/node_modules/zod': { version: '4.6.6' },
          'node_modules/@mice-ai/mice-b/node_modules/zod': { version: '4.6.6' },
          'node_modules/zod': { version: '4.7.0' },
        },
      }, 'zod')
    }).toThrow(
      'expected one zod installation at node_modules/zod, got 3: node_modules/zod@4.7.0 and 2 other(s) such as '
      + 'node_modules/@mice-ai/mice-a/node_modules/zod, node_modules/@mice-ai/mice-b/node_modules/zod',
    )
  })

  it('rejects a layout whose only installation is a private copy', () => {
    expect(() => {
      assertSingleExternalInstallation({
        lockfileVersion: 3,
        packages: { 'node_modules/@mice-ai/mice-a/node_modules/zod': { version: '4.6.6' } },
      }, 'zod')
    }).toThrow('got 1: no node_modules/zod and 1 other(s)')
  })

  it('rejects the layout npm computes when a peer places the newer release first', async () => {
    const result = await resolveNpmPackageLock(
      withNewerExternalRelease(sharedZodRegistry(false), 'zod'),
      { '@mice-ai/mice': '1.0.0' },
      10_000,
    )

    expect(result.packageLock.packages['node_modules/zod']?.version).toBe('4.7.0')
    expect(() => { assertSingleExternalInstallation(result.packageLock, 'zod') }).toThrow(
      'node_modules/zod@4.7.0 and 1 other(s) such as node_modules/@mice-ai/mice-second/node_modules/zod',
    )
  })

  it('accepts the layout npm computes once the package with the peer pins the same version', async () => {
    const result = await resolveNpmPackageLock(
      withNewerExternalRelease(sharedZodRegistry(true), 'zod'),
      { '@mice-ai/mice': '1.0.0' },
      10_000,
    )

    expect(result.packageLock.packages['node_modules/zod']?.version).toBe('4.6.6')
    expect(() => { assertSingleExternalInstallation(result.packageLock, 'zod') }).not.toThrow()
  })
})

describe('resolution work budget', () => {
  it.each([
    [277, 2524, 699_148],
    [316, 2780, 878_480],
    [316, 2786, 880_376],
    [317, 2786, 883_162],
    [320, 2836, 907_520],
    [340, 3320, 1_128_800],
    [341, 3332, 1_136_212],
    [379, 3752, 1_422_008],
  ])('accepts the measured dual-release graph with %i packages and %i edges', (packages, edges, units) => {
    expect(assertResolutionWorkBudget({ micePackagesPerVersion: packages, checkedMiceEdges: edges }))
      .toBe(units)
  })

  it('accepts the measured Office install graph', () => {
    expect(assertResolutionWorkBudget({ micePackagesPerVersion: 317, checkedMiceEdges: 2800 }))
      .toBe(887_600)
  })

  it('accepts a graph exactly at the budget and rejects one internal edge above it', () => {
    const packages = 379
    const edgesAtBudget = Math.floor(MAX_RESOLUTION_WORK_UNITS / packages)

    expect(packages * edgesAtBudget).toBe(MAX_RESOLUTION_WORK_UNITS)
    expect(assertResolutionWorkBudget({ micePackagesPerVersion: packages, checkedMiceEdges: edgesAtBudget }))
      .toBe(MAX_RESOLUTION_WORK_UNITS)
    expect(() => assertResolutionWorkBudget({
      micePackagesPerVersion: packages,
      checkedMiceEdges: edgesAtBudget + 1,
    })).toThrow(`= ${String(MAX_RESOLUTION_WORK_UNITS + packages)} unit(s), budget ${String(MAX_RESOLUTION_WORK_UNITS)} unit(s)`)
  })

  it('accepts the headroom and rejects a runaway graph with its own measured counts', () => {
    expect(assertResolutionWorkBudget({ micePackagesPerVersion: 380, checkedMiceEdges: 3700 }))
      .toBe(1_406_000)
    expect(() => assertResolutionWorkBudget({ micePackagesPerVersion: 420, checkedMiceEdges: 4300 }))
      .toThrow(`420 package(s) per release x 4300 internal edge(s) = 1806000 unit(s), budget ${String(MAX_RESOLUTION_WORK_UNITS)} unit(s)`)
  })
})
