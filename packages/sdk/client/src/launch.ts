/**
 * Resolve the public SDK launch configuration to one mice subprocess.
 * @module @mice-ai/mice-sdk-client/launch
 */

import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { HarnessClientOptions } from './types.ts'

/** Default bound for a profile to answer the SDK initialize handshake. */
export const DEFAULT_INITIALIZE_TIMEOUT_MS = 10_000

/** Internal generic process launch used by the transport and fake-runtime tests. */
export interface RuntimeProcessOptions {
  command: string
  args: string[]
  cwd?: string
  /** Materialize the complete child environment when the client starts its subprocess. */
  environment: () => NodeJS.ProcessEnv
  description: string
  initializeTimeoutMs: number
  requestTimeoutMs?: number
  shutdownTimeoutMs?: number
  disposeEofGraceMs?: number
  disposeGraceMs?: number
}

/** Node argv plus internal profile patches required by one resolved mice entry. */
export interface MiceNodeLaunch {
  /** Arguments before the profile selector. */
  nodeArgs: string[]
  /** Internal patches applied below caller-supplied patches. */
  patches: string[]
  /** Environment values required by the resolved entry mode. */
  environment: NodeJS.ProcessEnv
}

interface PackageManifest {
  version?: unknown
  bin?: unknown
}

/** Read a package manifest from one resolved package.json URL. */
function manifest(url: string): PackageManifest {
  return JSON.parse(readFileSync(fileURLToPath(url), 'utf8')) as PackageManifest
}

/**
 * Resolve and version-check a mice executable from package manifests.
 * @param miceManifestUrl - resolved URL of the mice package manifest.
 * @param clientManifestUrl - resolved URL of the SDK client manifest.
 * @returns the absolute mice executable path.
 */
export function resolveMiceBinFromManifests(miceManifestUrl: string, clientManifestUrl: string): string {
  const miceManifest = manifest(miceManifestUrl)
  const clientManifest = manifest(clientManifestUrl)
  if (typeof miceManifest.version !== 'string' || miceManifest.version !== clientManifest.version) {
    throw new Error(`mice SDK client ${String(clientManifest.version)} requires the same mice version, got ${String(miceManifest.version)}`)
  }
  const bin = typeof miceManifest.bin === 'object' && miceManifest.bin !== null
    ? (miceManifest.bin as Record<string, unknown>).mice
    : miceManifest.bin
  if (typeof bin !== 'string' || bin === '') throw new Error('@mice-ai/mice declares no mice executable')
  return resolve(dirname(fileURLToPath(miceManifestUrl)), bin)
}

/**
 * Resolve and version-check the built mice executable installed with this SDK.
 * @returns the absolute built executable path, whether or not it exists in a source checkout.
 */
export function installedMiceBin(): string {
  return resolveMiceBinFromManifests(
    import.meta.resolve('@mice-ai/mice/package.json'),
    new URL('../package.json', import.meta.url).href,
  )
}

/**
 * Resolve the Node launch for one same-version mice package.
 * @param miceManifestUrl - resolved URL of the mice package manifest.
 * @param clientManifestUrl - resolved URL of the SDK client manifest.
 * @param sourceLoaderUrl - optional absolute tsx loader URL for deterministic tests.
 * @returns built output, or the source entry plus its compatibility patch and tsx environment.
 */
export function resolveMiceNodeLaunchFromManifests(
  miceManifestUrl: string,
  clientManifestUrl: string,
  sourceLoaderUrl?: string,
): MiceNodeLaunch {
  const bin = resolveMiceBinFromManifests(miceManifestUrl, clientManifestUrl)
  if (existsSync(bin)) return { nodeArgs: [bin], patches: [], environment: {} }

  const packageDir = dirname(fileURLToPath(miceManifestUrl))
  const sourceBin = resolve(packageDir, 'src/bin.ts')
  const sourcePatch = resolve(packageDir, 'src/sdk-source.cordis.patch.yml')
  const sourceTsconfig = resolve(packageDir, 'tsconfig.json')
  if (!existsSync(sourceBin) || !existsSync(sourcePatch) || !existsSync(sourceTsconfig)) {
    throw new Error(
      `@mice-ai/mice is missing its built executable ${bin} and complete source launch files ${sourceBin}, ${sourcePatch}, ${sourceTsconfig}`,
    )
  }
  const loader = sourceLoaderUrl ?? import.meta.resolve('tsx/esm')
  return {
    nodeArgs: ['--import', loader, sourceBin],
    patches: [sourcePatch],
    environment: { TSX_TSCONFIG_PATH: sourceTsconfig },
  }
}

/**
 * Resolve the installed mice package to a built or source Node launch.
 * @returns the launch descriptor for the current checkout or installed package.
 */
function installedMiceNodeLaunch(): MiceNodeLaunch {
  return resolveMiceNodeLaunchFromManifests(
    import.meta.resolve('@mice-ai/mice/package.json'),
    new URL('../package.json', import.meta.url).href,
  )
}

/**
 * Resolve caller-relative filesystem inputs and construct canonical mice argv.
 * @param options - public SDK launch options.
 * @param callerCwd - parent-process directory used for lexical resolution.
 * @returns one generic subprocess spec for the JSON-RPC transport.
 */
export function resolveMiceLaunch(
  options: HarnessClientOptions = {},
  callerCwd: string = process.cwd(),
): RuntimeProcessOptions {
  const profile = options.profile ?? 'sdk'
  const miceLaunch = options.miceBin === undefined
    ? installedMiceNodeLaunch()
    : { nodeArgs: [resolve(callerCwd, options.miceBin)], patches: [], environment: {} }
  const patches = [
    ...miceLaunch.patches,
    ...(options.patches ?? []).map(path => resolve(callerCwd, path)),
  ]
  const miceHome = options.miceHome === undefined ? undefined : resolve(callerCwd, options.miceHome)
  return {
    command: process.execPath,
    args: [...miceLaunch.nodeArgs, '--profile', profile, ...patches.flatMap(path => ['--patch', path])],
    ...options.processCwd === undefined ? {} : { cwd: resolve(callerCwd, options.processCwd) },
    environment: () => ({
      ...(options.env ?? process.env),
      ...miceLaunch.environment,
      ...miceHome === undefined ? {} : { MICE_HOME: miceHome },
    }),
    description: `mice profile ${JSON.stringify(profile)}`,
    initializeTimeoutMs: options.initializeTimeoutMs ?? DEFAULT_INITIALIZE_TIMEOUT_MS,
    ...options.requestTimeoutMs === undefined ? {} : { requestTimeoutMs: options.requestTimeoutMs },
    ...options.shutdownTimeoutMs === undefined ? {} : { shutdownTimeoutMs: options.shutdownTimeoutMs },
    ...options.disposeEofGraceMs === undefined ? {} : { disposeEofGraceMs: options.disposeEofGraceMs },
    ...options.disposeGraceMs === undefined ? {} : { disposeGraceMs: options.disposeGraceMs },
  }
}
