/**
 * Verify npm's physical package placement for two incompatible MICE releases, and that one MICE release
 * installs the external package its packages share only once.
 */

import { readFileSync } from 'node:fs'
import { posix, resolve } from 'node:path'
import { inc, maxSatisfying, rsort } from 'semver'
import {
  buildRegistryIndex,
  resolveNpmPackageLock,
  type NpmLockPackage,
  type NpmPackageLock,
  type RegistryIndex,
} from './benchmark-npm-resolution.ts'

const MICE_PACKAGE = '@mice-ai/mice'
const CORDIS_PACKAGE = '@mice-ai/cordis'
const NESTED_MICE_ALIAS = 'mice-previous'
const NESTED_MICE_PATH = `node_modules/${NESTED_MICE_ALIAS}`
const DEPENDENCY_FIELDS = ['dependencies', 'optionalDependencies', 'peerDependencies'] as const
/** External package that about a hundred MICE packages pin to one version; each installation is about 9 MB. */
const SHARED_EXTERNAL_PACKAGE = 'zod'

/**
 * Resolution work accepted from the dual-release graph, in
 * `micePackagesPerVersion * checkedMiceEdges` units.
 *
 * npm's hoisted placement re-checks every internal edge against the incoming
 * edges of its peer target (`canPlacePeers` calls `checkCanPlaceNoCurrent`,
 * which walks `depValid` over that target's edges), so resolution time grows
 * with this product and not with the package count alone. Measured on an idle
 * M5 Pro with Node 24.22.3 and npm 11.19.1: 341 package(s) x 3332 internal
 * edge(s) = 1,136,212 unit(s) cost 96.16–98.21 s of npm time; the 340-package,
 * 3320-edge graph took 101.74 s on the same host. Re-measured on 2026-12-19
 * on an Apple M4 with Node 24.14.0 and npm 11.9.0: 379 package(s) x 3752
 * internal edge(s) = 1,422,008 unit(s) cost 291.90 s of npm time. The budget
 * adds 25% headroom for ordinary product growth, so a graph that grows here
 * fails with its own measured counts instead of failing on whichever runner
 * happens to be slow. Raising it requires re-measuring the resolution and
 * recording the new counts.
 */
export const MAX_RESOLUTION_WORK_UNITS = 1_777_510

/**
 * Measured npm seconds per resolution work unit on the reference host: 180.66 s
 * for 699,148 units. This conservative hang-guard calibration also covers the
 * current 1,422,008-unit graph measured at 291.90 s on an Apple M4.
 */
const SECONDS_PER_WORK_UNIT = 2.6e-4

/**
 * Wall-clock guard for the npm child process. This is a hang guard, not the
 * gate's growth criterion: {@link MAX_RESOLUTION_WORK_UNITS} decides whether the
 * graph is too large to verify, and a runner up to four times slower than the
 * measured host cannot decide this gate's outcome. Derived from the budget so a
 * raised budget cannot silently shrink the guard's headroom.
 */
const NPM_HANG_GUARD_MS = Math.round(
  4 * MAX_RESOLUTION_WORK_UNITS * SECONDS_PER_WORK_UNIT * 1000,
)

/** Synthetic incompatible versions used to expose cross-release placement errors. */
export const SYNTHETIC_MICE_VERSIONS = ['0.1.0', '0.2.0'] as const

interface MutableRegistryManifest {
  name: string
  version: string
  dependencies?: Record<string, string>
  optionalDependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
  [key: string]: unknown
}

/** Summary of a verified two-release npm layout. */
export interface MiceInstallLayoutSummary {
  readonly micePackagesPerVersion: number
  readonly checkedMiceEdges: number
}

function isMicePackage(name: string): boolean {
  return name === MICE_PACKAGE || name.startsWith(`${MICE_PACKAGE}-`)
}

function cloneForVersion(manifest: object, version: string): MutableRegistryManifest {
  const cloned = structuredClone(manifest) as MutableRegistryManifest
  cloned.version = version
  for (const field of DEPENDENCY_FIELDS) {
    const dependencies = cloned[field]
    if (dependencies === undefined) continue
    for (const name of Object.keys(dependencies)) {
      if (isMicePackage(name)) dependencies[name] = `^${version}`
    }
  }
  return cloned
}

/**
 * Replace the working release with two incompatible, internally consistent MICE releases.
 * @param index - Registry metadata containing the working release.
 * @param sourceVersion - Workspace version copied into each synthetic release.
 * @returns Registry metadata containing both synthetic MICE releases and unchanged external packages.
 */
export function buildDualMiceRegistry(index: RegistryIndex, sourceVersion: string): RegistryIndex {
  const output = new Map(index)
  let micePackages = 0
  for (const [name, versions] of index) {
    if (!isMicePackage(name)) {
      output.set(name, versions)
      continue
    }
    const source = versions.get(sourceVersion)
    if (source === undefined) throw new Error(`${name} has no workspace version ${sourceVersion}`)
    micePackages++
    output.set(name, new Map(SYNTHETIC_MICE_VERSIONS.map(version => [
      version,
      cloneForVersion(source, version),
    ])))
  }
  if (micePackages === 0) throw new Error('registry contains no MICE packages')
  return output
}

function packageNameAtPath(path: string, manifest: NpmLockPackage): string | undefined {
  if (manifest.name !== undefined) return manifest.name
  const marker = 'node_modules/'
  const markerIndex = path.lastIndexOf(marker)
  if (markerIndex < 0) return undefined
  const segments = path.slice(markerIndex + marker.length).split('/')
  if (segments[0]?.startsWith('@')) {
    return segments[1] === undefined ? undefined : `${segments[0]}/${segments[1]}`
  }
  return segments[0]
}

function resolvePackagePath(
  packages: Readonly<Record<string, NpmLockPackage>>,
  sourcePath: string,
  dependency: string,
): string | undefined {
  let directory = sourcePath
  while (directory !== '.') {
    const candidate = posix.join(directory, 'node_modules', dependency)
    if (packages[candidate] !== undefined) return candidate
    directory = posix.dirname(directory)
  }
  const rootCandidate = posix.join('node_modules', dependency)
  return packages[rootCandidate] === undefined ? undefined : rootCandidate
}

function setDifference(left: ReadonlySet<string>, right: ReadonlySet<string>): string[] {
  return [...left].filter(value => !right.has(value)).sort()
}

/**
 * Assert that npm isolates both MICE releases while sharing the Cordis runtime.
 * @param packageLock - Metadata-only package lock produced by npm.
 * @returns Counts for the verified MICE packages and dependency edges.
 */
export function assertDualMiceInstallLayout(packageLock: NpmPackageLock): MiceInstallLayoutSummary {
  const [nestedVersion, rootVersion] = SYNTHETIC_MICE_VERSIONS
  const errors: string[] = []
  const namesByVersion = new Map<string, Set<string>>([
    [nestedVersion, new Set()],
    [rootVersion, new Set()],
  ])
  const installed = Object.entries(packageLock.packages)
  let checkedMiceEdges = 0

  for (const [path, manifest] of installed) {
    const name = packageNameAtPath(path, manifest)
    if (name === 'react' || name === 'react-dom') {
      errors.push(`${path}: ${name} is a browser build input, not a dependency of the synthetic MICE-only consumer`)
    }
    if (name === undefined || !isMicePackage(name)) continue
    const version = manifest.version
    if (version !== nestedVersion && version !== rootVersion) {
      errors.push(`${path}: expected MICE version ${nestedVersion} or ${rootVersion}, got ${String(version)}`)
      continue
    }
    namesByVersion.get(version)?.add(name)
    const expectedPath = version === rootVersion
      ? `node_modules/${name}`
      : name === MICE_PACKAGE
        ? NESTED_MICE_PATH
        : `${NESTED_MICE_PATH}/node_modules/${name}`
    if (path !== expectedPath) {
      errors.push(`${path}: expected ${name}@${version} at ${expectedPath}`)
    }

    for (const field of DEPENDENCY_FIELDS) {
      for (const dependency of Object.keys(manifest[field] ?? {})) {
        if (!isMicePackage(dependency)) continue
        const targetPath = resolvePackagePath(packageLock.packages, path, dependency)
        const optionalPeer = field === 'peerDependencies'
          && manifest.peerDependenciesMeta?.[dependency]?.optional === true
        if (targetPath === undefined) {
          if (field === 'optionalDependencies' || optionalPeer) continue
          errors.push(`${path}: ${field} ${dependency} does not resolve`)
          continue
        }
        checkedMiceEdges++
        const targetVersion = packageLock.packages[targetPath]?.version
        if (targetVersion !== version) {
          errors.push(
            `${path}: ${field} ${dependency} resolves to ${targetPath}@${String(targetVersion)}, expected ${version}`,
          )
        }
      }
    }
  }

  const nestedNames = namesByVersion.get(nestedVersion) ?? new Set<string>()
  const rootNames = namesByVersion.get(rootVersion) ?? new Set<string>()
  if (!nestedNames.has(MICE_PACKAGE)) errors.push(`${NESTED_MICE_PATH}: missing ${MICE_PACKAGE}@${nestedVersion}`)
  if (!rootNames.has(MICE_PACKAGE)) errors.push(`node_modules/${MICE_PACKAGE}: missing ${MICE_PACKAGE}@${rootVersion}`)
  const onlyNested = setDifference(nestedNames, rootNames)
  const onlyRoot = setDifference(rootNames, nestedNames)
  if (onlyNested.length > 0) errors.push(`only ${nestedVersion} contains: ${onlyNested.join(', ')}`)
  if (onlyRoot.length > 0) errors.push(`only ${rootVersion} contains: ${onlyRoot.join(', ')}`)

  const cordisPaths = installed.flatMap(([path, manifest]) =>
    packageNameAtPath(path, manifest) === CORDIS_PACKAGE ? [path] : [])
  if (cordisPaths.length !== 1 || cordisPaths[0] !== `node_modules/${CORDIS_PACKAGE}`) {
    errors.push(`expected one shared ${CORDIS_PACKAGE} at node_modules/${CORDIS_PACKAGE}, got ${cordisPaths.join(', ')}`)
  }

  if (errors.length > 0) throw new Error(`invalid npm install layout:\n${errors.map(error => `  - ${error}`).join('\n')}`)
  return { micePackagesPerVersion: rootNames.size, checkedMiceEdges }
}

/**
 * Reject a verified dual-release graph that exceeds the resolution work budget.
 * @param summary - Counts returned by {@link assertDualMiceInstallLayout}.
 * @returns The verified resolution work units.
 */
export function assertResolutionWorkBudget(summary: MiceInstallLayoutSummary): number {
  const units = summary.micePackagesPerVersion * summary.checkedMiceEdges
  if (units > MAX_RESOLUTION_WORK_UNITS) {
    throw new Error(
      'dual-release graph exceeds the resolution work budget: '
      + `${String(summary.micePackagesPerVersion)} package(s) per release x `
      + `${String(summary.checkedMiceEdges)} internal edge(s) = ${String(units)} unit(s), `
      + `budget ${String(MAX_RESOLUTION_WORK_UNITS)} unit(s)\n`
      + '  npm re-checks every internal edge against the incoming edges of its peer target, so the resolution\n'
      + '  cost grows with this product. Measure the new cost and raise MAX_RESOLUTION_WORK_UNITS in\n'
      + '  scripts/verify-npm-install-layout.ts.',
    )
  }
  return units
}

/**
 * Add the release a later registry holds: one minor above the newest indexed version of an external package.
 *
 * The local index lists only the versions in the pnpm lockfile, so every range resolves to the locked version
 * and npm cannot hoist anything else. A release other than the MICE pin that a third-party peer range accepts
 * is the input that makes npm hoist a version MICE packages cannot share.
 * @param index - Registry metadata for one MICE release.
 * @param name - External package that receives the newer release.
 * @returns Registry metadata with that release added; `index` is unchanged.
 */
export function withNewerExternalRelease(index: RegistryIndex, name: string): RegistryIndex {
  const versions = index.get(name)
  const newest = rsort([...versions?.keys() ?? []])[0]
  const manifest = newest === undefined ? undefined : versions?.get(newest)
  const next = newest === undefined ? null : inc(newest, 'minor')
  if (manifest === undefined || next === null) throw new Error(`registry contains no release of ${name}`)
  return new Map(index).set(name, new Map(versions).set(next, { ...manifest, version: next }))
}

interface PeerDeclarations {
  readonly peerDependencies?: Record<string, string>
  readonly peerDependenciesMeta?: Record<string, unknown>
}

function requiresPeer(manifest: PeerDeclarations | undefined, name: string): boolean {
  if (manifest?.peerDependencies?.[name] === undefined) return false
  const meta = manifest.peerDependenciesMeta?.[name]
  return !(typeof meta === 'object' && meta !== null && 'optional' in meta && meta.optional === true)
}

/**
 * Assert that every MICE package depending on an external package that requires `name` as a peer declares `name`.
 *
 * npm installs a required peer that no dependent provides at the newest release the peer range accepts, and
 * whether that release reaches the top level depends on the order npm processes the tree. This check reads
 * manifests, so it also covers MICE packages outside the `@mice-ai/mice` graph and orders npm does not
 * produce today.
 * @param index - Registry metadata for one MICE release.
 * @param name - External package required as a peer.
 */
export function assertRequiredPeerDeclared(index: RegistryIndex, name: string): void {
  const undeclared: string[] = []
  for (const [miceName, versions] of index) {
    if (!isMicePackage(miceName)) continue
    for (const manifest of versions.values()) {
      if (manifest.dependencies?.[name] !== undefined) continue
      for (const [dependency, range] of Object.entries({ ...manifest.optionalDependencies, ...manifest.dependencies })) {
        const candidates = index.get(dependency)
        const resolved = candidates === undefined ? null : maxSatisfying([...candidates.keys()], range)
        const external = resolved === null ? undefined : candidates?.get(resolved)
        if (!requiresPeer(external, name)) continue
        undeclared.push(`${miceName}: ${dependency}@${String(resolved)} requires ${name}@${String(external?.peerDependencies?.[name])}`)
      }
    }
  }
  if (undeclared.length === 0) return
  throw new Error(
    `MICE package(s) depend on a package that requires ${name} as a peer without declaring ${name}:\n`
    + `${undeclared.sort().map(line => `  - ${line}`).join('\n')}\n`
    + `  Add ${name} to each package's dependencies at the version other MICE packages pin. npm otherwise\n`
    + `  installs the newest ${name} release that peer range accepts, and MICE packages that cannot share it\n`
    + '  install their own copies.',
  )
}

/**
 * Assert that npm installs an external package shared by MICE packages exactly once, at the top level.
 * @param packageLock - Metadata-only package lock npm produced for one MICE release.
 * @param name - External package that must have a single installation.
 */
export function assertSingleExternalInstallation(packageLock: NpmPackageLock, name: string): void {
  const expected = `node_modules/${name}`
  const paths = Object.entries(packageLock.packages).flatMap(([path, manifest]) =>
    packageNameAtPath(path, manifest) === name ? [path] : [])
  if (paths.length === 1 && paths[0] === expected) return
  const hoisted = packageLock.packages[expected]?.version
  const others = paths.filter(path => path !== expected)
  throw new Error(
    `expected one ${name} installation at ${expected}, got ${String(paths.length)}: `
    + `${hoisted === undefined ? `no ${expected}` : `${expected}@${hoisted}`} and ${String(others.length)} other(s)`
    + `${others.length === 0 ? '' : ` such as ${others.slice(0, 3).join(', ')}`}\n`
    + `  A ${name} release other than the one MICE packages pin reached the top level, so each of them\n`
    + `  installs its own copy. A MICE package whose external dependency requires ${name} as a peer must pin\n`
    + `  ${name} to the same version, so npm places that version first.`,
  )
}

function workspaceVersion(root: string): string {
  const manifest = JSON.parse(readFileSync(resolve(root, 'apps/cli/package.json'), 'utf8')) as { version?: unknown }
  if (typeof manifest.version !== 'string') throw new Error('apps/cli/package.json has no string version')
  return manifest.version
}

async function main(): Promise<void> {
  const root = resolve(import.meta.dirname, '..')
  const version = workspaceVersion(root)
  const release = buildRegistryIndex(root)
  assertRequiredPeerDeclared(release, SHARED_EXTERNAL_PACKAGE)
  const shared = await resolveNpmPackageLock(
    withNewerExternalRelease(release, SHARED_EXTERNAL_PACKAGE),
    { [MICE_PACKAGE]: version },
    NPM_HANG_GUARD_MS,
    'npm resolution hang guard',
  )
  assertSingleExternalInstallation(shared.packageLock, SHARED_EXTERNAL_PACKAGE)
  const index = buildDualMiceRegistry(release, version)
  const [nestedVersion, rootVersion] = SYNTHETIC_MICE_VERSIONS
  const result = await resolveNpmPackageLock(index, {
    [MICE_PACKAGE]: rootVersion,
    [NESTED_MICE_ALIAS]: `npm:${MICE_PACKAGE}@${nestedVersion}`,
  }, NPM_HANG_GUARD_MS, 'npm resolution hang guard')
  if (result.archiveRequests !== 0) throw new Error(`npm requested ${String(result.archiveRequests)} package archive(s)`)
  const summary = assertDualMiceInstallLayout(result.packageLock)
  const units = assertResolutionWorkBudget(summary)
  console.log(
    `verify-npm-install-layout: ${String(summary.micePackagesPerVersion)} MICE package(s) per release and `
    + `${String(summary.checkedMiceEdges)} internal edge(s) verified in ${(result.durationMs / 1000).toFixed(2)} s; `
    + `${String(units)} of ${String(MAX_RESOLUTION_WORK_UNITS)} budgeted resolution work unit(s); `
    + `both releases share one Cordis installation; one release installs ${SHARED_EXTERNAL_PACKAGE} once beside a `
    + `newer registry release; ${String(result.unknownPackages.length)} unavailable optional package name(s) `
    + 'ignored by npm.',
  )
}

if (import.meta.main) {
  try {
    await main()
  } catch (error) {
    console.error(`verify-npm-install-layout: ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  }
}
