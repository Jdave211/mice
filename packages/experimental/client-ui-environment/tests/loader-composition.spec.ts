/**
 * The Environment bundle as a profile composes it: the rows its patch inserts, applied as a bundle layer over a Host
 * that runs no environment plugin, with one concrete Host alias in the SSH configuration.
 */
import { readFileSync } from 'node:fs'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@mice-ai/cordis'
import Include, { parseEntryYaml, type PatchOptions } from '@mice-ai/cordis-plugin-include'
import Loader from '@mice-ai/cordis-plugin-loader'
import { createUnpublishedSession, MemorySessionDataService } from '@mice-ai/mice-agent-loop-testkit'
import { brandString } from '@mice-ai/mice-brand'
import EnvironmentRegistry from '@mice-ai/mice-environment'
import * as SshConfigEnvironment from '@mice-ai/mice-environment-ssh-config'
import LocalFileSystem from '@mice-ai/mice-fs-local'
import LocalSandbox from '@mice-ai/mice-sandbox-local'
import SandboxPolicy from '@mice-ai/mice-sandbox-policy'
import type { SessionId } from '@mice-ai/mice-session'
import SessionProjectionRegistry from '@mice-ai/mice-session-projection'
import LocalSubprocess from '@mice-ai/mice-subprocess-local'
import SystemPrompt from '@mice-ai/mice-system-prompt'
import * as ToolEnvironment from '@mice-ai/mice-tool-environment'
import * as NativeRoot from '@mice-ai/mice-tool-registry-native'
import ToolRuntime from '@mice-ai/mice-tools'
import WorkingDirectory from '@mice-ai/mice-working-directory'
import EnvironmentOptionService from '../src/index.ts'

const root = fileURLToPath(new URL('..', import.meta.url))
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
  name: string
  dependencies: Record<string, string>
  mice: { bundle: { patch: string } }
}
const patches = parseEntryYaml(readFileSync(join(root, manifest.mice.bundle.patch), 'utf8')) as PatchOptions[]
const rows = patches.flatMap(patch => patch.insert ?? [])

/** The plugin each row of the bundle patch names, as the Loader builtin that stands in for its installed package. */
const PLUGINS: Record<string, unknown> = {
  '@mice-ai/mice-environment': EnvironmentRegistry,
  '@mice-ai/mice-environment-ssh-config': SshConfigEnvironment,
  '@mice-ai/mice-tool-environment': ToolEnvironment,
  '@mice-ai/mice-client-ui-environment': EnvironmentOptionService,
}

let context: Context | undefined
let directory: string | undefined

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  if (directory !== undefined) await rm(directory, { recursive: true, force: true })
  directory = undefined
})

/**
 * Boot the Host services a Web profile provides, then apply the bundle patch over them as a profile layer. A second
 * layer points SSH discovery at a temporary configuration, as an operator's profile patch would.
 * @returns the root context, the Include entry id of the profile, and the Session's local directory.
 */
async function boot(): Promise<{ ctx: Context; profile: string; local: string }> {
  directory = await realpath(await mkdtemp(join(tmpdir(), 'mice-environment-bundle-')))
  const local = join(directory, 'project')
  await mkdir(local)
  const sshConfig = join(directory, 'ssh_config')
  await writeFile(sshConfig, 'Host dev\n  HostName dev.example\nHost *.wild\n  User nobody\n')
  const file = join(directory, 'cordis.yml')
  await writeFile(file, [
    '- name: cordis:session-projection',
    '- name: cordis:system-prompt', '  config:', "    personaPrefix: ''",
    '- name: cordis:tools',
    '- name: cordis:tool-registry-native',
    '- name: cordis:fs-local', '  config:', `    cwd: ${JSON.stringify(local)}`,
    '- name: cordis:working-directory', '  config:', `    defaultDirectory: ${JSON.stringify(local)}`,
    '- name: cordis:subprocess', '- name: cordis:sandbox',
    '- name: cordis:sandbox-policy', '  config:', '    mode: danger-full-access',
  ].join('\n') + '\n')
  const layer: PatchOptions[] = patches.map(patch => ({
    ...patch,
    ...patch.insert === undefined ? {} : { insert: patch.insert.map(row => ({ ...row, name: `cordis:${row.name}` })) },
  }))
  const operator: PatchOptions = {
    id: 'environment-ssh-config',
    config: { file: sshConfig, ssh: { ssh: ['/nonexistent/configured-ssh'] } },
  }
  const ctx = new Context()
  context = ctx
  ctx.baseUrl = pathToFileURL(directory).href + '/'
  await ctx.plugin(Loader)
  ctx.loader.builtins.include = Include
  Object.assign(ctx.loader.builtins, {
    'session-projection': SessionProjectionRegistry, 'system-prompt': SystemPrompt, tools: ToolRuntime,
    'tool-registry-native': NativeRoot, 'fs-local': LocalFileSystem, 'working-directory': WorkingDirectory,
    subprocess: LocalSubprocess, sandbox: LocalSandbox, 'sandbox-policy': SandboxPolicy,
  })
  for (const [name, plugin] of Object.entries(PLUGINS)) ctx.loader.builtins[name] = plugin
  const profile = await ctx.loader.create({
    name: 'cordis:include', config: { path: pathToFileURL(file).href, patches: [...layer, operator] },
  })
  await ctx.loader.await()
  for (const entry of ctx.loader.entries()) await entry.fiber?.await()
  await ctx.plugin(MemorySessionDataService)
  return { ctx, profile, local }
}

describe('Environment bundle', () => {
  it('inserts the registry, SSH discovery, tool routing and the option, each a runtime dependency, with no configuration', () => {
    expect(patches.map(patch => Object.keys(patch))).toEqual([['insert']])
    expect(rows.map(row => [row.id, row.name])).toEqual([
      ['environment', '@mice-ai/mice-environment'],
      ['environment-ssh-config', '@mice-ai/mice-environment-ssh-config'],
      ['tool-environment', '@mice-ai/mice-tool-environment'],
      ['client-ui-environment', '@mice-ai/mice-client-ui-environment'],
    ])
    // tool-environment keeps allowHostSwitch at false, and discovery reads the user's own SSH configuration.
    expect(rows.filter(row => row.config !== undefined || row.disabled !== undefined)).toEqual([])
    for (const row of rows) {
      if (row.name !== manifest.name) expect(manifest.dependencies).toHaveProperty(row.name)
    }
    // Discovery starts each alias through the single-destination SSH provider as a child plugin, so the bundle
    // installs that package without a row of its own.
    expect(manifest.dependencies).toHaveProperty('@mice-ai/mice-environment-ssh')
  })

  it('offers each concrete SSH Host alias in the option without change_host, and unloads with the profile', async () => {
    const { ctx, profile, local } = await boot()
    expect(ctx.environments.list()).toEqual([{ handle: 'ssh-dev', displayName: 'dev' }])
    expect(ctx.toolEnvironments.hosts().map(host => [host.handle, host.local])).toEqual([['local', true], ['ssh-dev', false]])
    expect(ctx.tools.getAll().map(tool => tool.name)).not.toContain('change_host')

    const session = await createUnpublishedSession(ctx, { id: brandString<SessionId>('environment-bundle') })
    await expect(ctx.environmentOption.state(session, AbortSignal.timeout(5_000))).resolves.toEqual({
      hosts: [{ handle: 'ssh-dev', displayName: 'dev' }], selection: null, startDirectory: local,
    })
    // The option reaches the alias through the registry and the SSH provider, which starts the configured ssh.
    const listing = ctx.environmentOption.listDirectories('ssh-dev', '/', AbortSignal.timeout(20_000))
    await expect(listing).rejects.toThrow('/nonexistent/configured-ssh')
    await expect(listing).rejects.toMatchObject({ code: 'environmentOption/unavailable' })

    const fiber = ctx.loader.resolve(profile).fiber!
    ctx.loader.remove(profile)
    await fiber.await()
    for (const service of ['environments', 'toolEnvironments', 'environmentOption'] as const) expect(ctx.get(service)).toBeUndefined()
  }, 30_000)
})
