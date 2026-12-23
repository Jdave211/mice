/** Release family discovery, publish order, tag naming, and the bump judgements. */

import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { officialClientBuildEnvironment, writeClientBuildRecord } from '../client-build-environment.ts'
import { ON_DEMAND_BUNDLES } from '../../packages/util/official-bundles/src/bundles.ts'
import { releaseFamily, type ReleaseMember } from './families.ts'
import { compareVersions, nextVendorVersion, planPerPackage, planShared, reachesPayload } from './bump.ts'

/**
 * A release member standing in for a manifest on disk.
 * @param directory - repository-relative package directory.
 * @param name - package name.
 * @param manifest - manifest fields the subject reads.
 * @returns The member.
 */
function member(directory: string, name: string, manifest: Record<string, unknown> = {}): ReleaseMember {
  return { directory, name, version: '0.0.1', manifest }
}

const roots: string[] = []

function write(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
}

function buildFixture(environment: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'mice-release-build-'))
  roots.push(root)
  write(join(root, 'package.json'), `${JSON.stringify({ version: environment.MICE_CLIENT_VERSION ?? '0.0.1' })}\n`)
  write(join(root, 'apps/web/dist/index.html'), '<main></main>')
  write(join(root, 'packages/client/example/lib/client.js'), 'module.exports = {}\n')
  writeClientBuildRecord(root, environment)
  return root
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
  vi.unstubAllEnvs()
})

describe('release families', () => {
  it('publishes all current experimental packages', () => {
    const members = releaseFamily('mice').members(resolve(import.meta.dirname, '../..'))

    expect(members
      .filter(member => member.directory.startsWith('packages/experimental/'))
      .map(member => member.name)).toEqual([
      '@mice-ai/mice-experimental-api-speech-to-text',
      '@mice-ai/mice-experimental-auto-review',
      '@mice-ai/mice-experimental-badge-skill-bundle',
      '@mice-ai/mice-experimental-browser-use-chrome-devtools-mcp',
      '@mice-ai/mice-experimental-browser-use-playwright-mcp',
      '@mice-ai/mice-experimental-browser-use-runtime',
      '@mice-ai/mice-experimental-browser-use-stagehand-native',
      '@mice-ai/mice-experimental-claude-code-mods',
      '@mice-ai/mice-experimental-client-ui-claude-code-mods',
      '@mice-ai/mice-client-ui-connectors',
      '@mice-ai/mice-experimental-client-ui-cot-translation',
      '@mice-ai/mice-client-ui-environment',
      '@mice-ai/mice-experimental-client-ui-forge',
      '@mice-ai/mice-client-ui-im-connector',
      '@mice-ai/mice-client-ui-office-frame-forwarding',
      '@mice-ai/mice-client-ui-read-aloud',
      '@mice-ai/mice-client-ui-sidechat',
      '@mice-ai/mice-experimental-client-ui-stats',
      '@mice-ai/mice-experimental-client-ui-voice-input',
      '@mice-ai/mice-compat-chat-import',
      '@mice-ai/mice-experimental-computer-use-cua-driver-mcp',
      '@mice-ai/mice-experimental-computer-use-cua-driver-native',
      '@mice-ai/mice-experimental-cot-translation-bundle',
      '@mice-ai/mice-cua-bundle',
      '@mice-ai/mice-cua-macos',
      '@mice-ai/mice-cua-mcp',
      '@mice-ai/mice-cua-windows',
      '@mice-ai/mice-cua',
      '@mice-ai/mice-environment-local',
      '@mice-ai/mice-environment-ssh-config',
      '@mice-ai/mice-environment-ssh',
      '@mice-ai/mice-environment',
      '@mice-ai/mice-experimental-forge-bundle',
      '@mice-ai/mice-experimental-forge-github',
      '@mice-ai/mice-forge-gitlab',
      '@mice-ai/mice-experimental-forge-session',
      '@mice-ai/mice-experimental-forge',
      '@mice-ai/mice-frame-forwarding',
      '@mice-ai/mice-hook-protocol',
      '@mice-ai/mice-hooks-claude-code',
      '@mice-ai/mice-hooks-codex',
      '@mice-ai/mice-im-bundle',
      '@mice-ai/mice-im-connector-lark',
      '@mice-ai/mice-im-connector-qq',
      '@mice-ai/mice-im-connector',
      '@mice-ai/mice-im-session-commands',
      '@mice-ai/mice-im-telegram-store',
      '@mice-ai/mice-im',
      '@mice-ai/mice-experimental-inspector-profile',
      '@mice-ai/mice-experimental-inspector',
      '@mice-ai/mice-experimental-liveshare-protocol',
      '@mice-ai/mice-experimental-liveshare',
      '@mice-ai/mice-llm-mock',
      '@mice-ai/mice-office-frame-forwarding-bundle',
      '@mice-ai/mice-experimental-plugin-market-bundle',
      '@mice-ai/mice-experimental-ralph-bundle',
      '@mice-ai/mice-read-aloud-bundle',
      '@mice-ai/mice-read-aloud',
      '@mice-ai/mice-sandbox-policy-git',
      '@mice-ai/mice-session-auto-resume',
      '@mice-ai/mice-experimental-session-inspector',
      '@mice-ai/mice-experimental-session-search',
      '@mice-ai/mice-session-title-all-prompts-llm',
      '@mice-ai/mice-experimental-session-titles-bundle',
      '@mice-ai/mice-skill-badge',
      '@mice-ai/mice-speech-to-text-compat',
      '@mice-ai/mice-experimental-speech-to-text-sensevoice',
      '@mice-ai/mice-experimental-speech-to-text',
      '@mice-ai/mice-experimental-subagent-oar',
      '@mice-ai/mice-experimental-terminal-bundle',
      '@mice-ai/mice-terminal-panel',
      '@mice-ai/mice-text-to-speech-compat',
      '@mice-ai/mice-text-to-speech',
      '@mice-ai/mice-timeline',
      '@mice-ai/mice-tool-environment',
      '@mice-ai/mice-tool-ralph',
      '@mice-ai/mice-tool-session-query',
      '@mice-ai/mice-experimental-tool-subagent-oar',
      '@mice-ai/mice-tool-terminal',
      '@mice-ai/mice-experimental-tool-worktree',
      '@mice-ai/mice-experimental-translator',
      '@mice-ai/mice-experimental-voice-input-bundle',
      '@mice-ai/mice-webhook-github',
      '@mice-ai/mice-webhook',
      '@mice-ai/mice-experimental-webworker-packer',
      '@mice-ai/mice-experimental-webworker-runtime',
      '@mice-ai/mice-experimental-worktree',
    ])
  })

  it('excludes private applications from the publish set', () => {
    const root = mkdtempSync(join(tmpdir(), 'mice-release-private-'))
    roots.push(root)
    write(join(root, 'apps/public/package.json'), '{"name":"@mice-ai/mice-public","version":"0.0.1"}\n')
    write(join(root, 'apps/private/package.json'), '{"name":"@mice-ai/mice-private","version":"0.0.1","private":true}\n')

    expect(releaseFamily('mice').members(root).map(entry => entry.name)).toEqual(['@mice-ai/mice-public'])
  })

  it('publishes unlisted experimental packages while retaining private exclusions', () => {
    const root = mkdtempSync(join(tmpdir(), 'mice-release-experimental-'))
    roots.push(root)
    write(join(root, 'packages/experimental/prototype/package.json'), JSON.stringify({
      name: '@mice-ai/mice-experimental-prototype',
      version: '0.0.1',
      publishConfig: { access: 'public' },
    }))
    write(join(root, 'packages/experimental/inspector/package.json'), JSON.stringify({
      name: '@mice-ai/mice-experimental-inspector',
      version: '0.0.1',
      private: true,
    }))

    expect(releaseFamily('mice').members(root).map(entry => entry.name)).toEqual([
      '@mice-ai/mice-experimental-prototype',
    ])
  })

  it('bumps private mice workspaces without adding release tags', () => {
    const root = mkdtempSync(join(tmpdir(), 'mice-release-version-'))
    roots.push(root)
    write(join(root, 'package.json'), '{"version":"0.0.1"}\n')
    write(join(root, 'apps/desktop/package.json'), '{"version":"0.0.1","private":true}\n')
    write(join(root, 'packages/experimental/prototype/package.json'), '{"version":"0.0.1","private":true}\n')
    write(join(root, 'packages/core/unselected/package.json'), '{"version":"0.0.1"}\n')

    const mice = releaseFamily('mice')
    const published = member('packages/core/published', '@mice-ai/mice-published')
    const { planned } = planShared(mice, root, [published], '0.0.2')

    expect(planned.map(entry => ({ path: entry.manifestPath, tag: entry.tag }))).toEqual([
      { path: 'package.json', tag: undefined },
      { path: 'packages/core/published/package.json', tag: 'mice-v0.0.2' },
      { path: 'apps/desktop/package.json', tag: undefined },
      { path: 'packages/experimental/prototype/package.json', tag: undefined },
    ])
  })

  it.each(['0.0.2-alpha.1', '0.0.2-canary.1', '0.0.2-rc.1'])(
    'accepts the explicit mice prerelease version %s',
    (version) => {
      const root = mkdtempSync(join(tmpdir(), 'mice-release-prerelease-'))
      roots.push(root)
      write(join(root, 'package.json'), '{"version":"0.0.1"}\n')

      const mice = releaseFamily('mice')
      const published = member('packages/core/published', '@mice-ai/mice-published')
      const plan = planShared(mice, root, [published], version)

      expect(plan.version).toBe(version)
      expect(plan.planned[1]?.tag).toBe(`mice-v${version}`)
    },
  )

  it('names one tag for the whole mice family and one per vendored package', () => {
    const mice = releaseFamily('mice')
    const vendor = releaseFamily('vendor')
    const cli = member('apps/cli', '@mice-ai/mice')
    const cordis = { ...member('vendor/cordis', '@mice-ai/cordis'), version: '4.0.1' }

    expect(mice.tagFor(cli)).toBe('mice-v0.0.1')
    expect(vendor.tagFor(cordis)).toBe('vendor-cordis-v4.0.1')
    // The prefix is constructed, not recovered from a tag: a version with a
    // hyphen would defeat any suffix-stripping.
    expect(vendor.tagPrefixFor({ ...cordis, version: '4.0.0-rc.7' })).toBe('vendor-cordis-v')
    expect(vendor.tagFor({ ...cordis, version: '4.0.0-rc.7' })).toBe('vendor-cordis-v4.0.0-rc.7')
  })

  it('assigns alpha and canary dist-tags only to mice releases', () => {
    const mice = releaseFamily('mice')
    const vendor = releaseFamily('vendor')

    expect(mice.distTagForVersion('0.0.2-alpha.1')).toBe('alpha')
    expect(mice.distTagForVersion('0.0.2-canary.1')).toBe('canary')
    expect(mice.distTagForVersion('0.0.2-rc.1')).toBe('next')
    expect(mice.distTagForVersion('0.0.2')).toBeUndefined()
    expect(vendor.distTagForVersion('4.0.1-alpha.1')).toBe('next')
    expect(vendor.distTagForVersion('4.0.1-canary.1')).toBe('next')
  })

  it('rejects a family whose members disagree on the shared version', () => {
    const mice = releaseFamily('mice')
    const members = [member('apps/cli', '@mice-ai/mice'), { ...member('apps/web', '@mice-ai/mice-web-frontend'), version: '0.0.2' }]

    expect(() => { mice.verifyVersions(members) }).toThrow(/must share one version/)
    expect(() => { mice.verifyVersions([members[0]!]) }).not.toThrow()
  })

  it('accepts independent vendored versions and rejects an unpublishable one', () => {
    const vendor = releaseFamily('vendor')
    const members = [
      { ...member('vendor/cordis', '@mice-ai/cordis'), version: '4.0.1' },
      { ...member('vendor/cosmokit', '@mice-ai/cosmokit'), version: '1.8.2' },
    ]

    expect(() => { vendor.verifyVersions(members) }).not.toThrow()
    expect(() => { vendor.verifyVersions([{ ...members[0]!, version: 'latest' }]) }).toThrow(/unpublishable version/)
  })

  it('requires a current official client build only for mice artifacts', () => {
    const mice = releaseFamily('mice')
    const vendor = releaseFamily('vendor')
    const officialEnvironment = officialClientBuildEnvironment(resolve(import.meta.dirname, '../..'))
    vi.stubEnv('MICE_CLIENT_COMMIT_HASH', officialEnvironment.MICE_CLIENT_COMMIT_HASH)
    const official = buildFixture(officialEnvironment)
    const defaultBuild = buildFixture({})
    const missing = join(defaultBuild, 'missing')
    write(join(missing, 'package.json'), `${JSON.stringify({ version: officialEnvironment.MICE_CLIENT_VERSION })}\n`)

    expect(() => { mice.verifyBuildArtifacts(official) }).not.toThrow()
    expect(() => { mice.verifyBuildArtifacts(defaultBuild) }).toThrow(/MICE_CLIENT_TITLE/)
    expect(() => { mice.verifyBuildArtifacts(missing) }).toThrow(/record.*missing/)
    expect(() => { vendor.verifyBuildArtifacts(missing) }).not.toThrow()

    write(join(official, 'packages/client/example/lib/client.js'), 'module.exports = { changed: true }\n')
    expect(() => { mice.verifyBuildArtifacts(official) }).toThrow(/artifacts differ/)
  })

  it('publishes a dependency before its consumer, and orders ties by name', () => {
    const mice = releaseFamily('mice')
    const members = [
      member('packages/a/consumer', '@mice-ai/mice-consumer', { dependencies: { '@mice-ai/mice-library': 'workspace:^' } }),
      member('packages/a/library', '@mice-ai/mice-library'),
      member('packages/a/zebra', '@mice-ai/mice-zebra'),
    ]

    expect(mice.publishOrder(members).order.map(entry => entry.name)).toEqual([
      '@mice-ai/mice-library',
      '@mice-ai/mice-consumer',
      '@mice-ai/mice-zebra',
    ])
  })

  it('publishes on-demand catalog members before mice without adding installed dependencies', () => {
    const mice = member('apps/cli', '@mice-ai/mice')
    const providers = ON_DEMAND_BUNDLES.map(name => member(`packages/subagent/${name}`, name))
    const plan = releaseFamily('mice').publishOrder([mice, ...providers])
    expect(plan.order.map(entry => entry.name)).toEqual([...ON_DEMAND_BUNDLES.toSorted(), mice.name])
    expect(mice.manifest).toEqual({})
    expect(plan.droppedPeerEdges).toEqual([])
  })

  it('rejects an advertised provider missing from the public release family', () => {
    expect(() => releaseFamily('mice').publishOrder([member('apps/cli', '@mice-ai/mice')]))
      .toThrow('Official catalog prerequisite')
  })

  it('keeps catalog prerequisites ahead of a mice peer declaration', () => {
    const mice = member('apps/cli', '@mice-ai/mice')
    const providers = ON_DEMAND_BUNDLES.map(name => member(`packages/subagent/${name}`, name, {
      peerDependencies: { '@mice-ai/mice': 'workspace:*' },
    }))
    const plan = releaseFamily('mice').publishOrder([mice, ...providers])
    expect(plan.order.map(entry => entry.name)).toEqual([...ON_DEMAND_BUNDLES.toSorted(), mice.name])
    expect(plan.droppedPeerEdges).toEqual(ON_DEMAND_BUNDLES.toSorted().map(name => ({ consumer: name, peer: mice.name })))
  })

  it.each(['dependencies', 'optionalDependencies', 'peerDependencies'])(
    'requires exact packed MICE %s while preserving external ranges', (section) => {
      const pkg = member('packages/example/provider', '@mice-ai/mice-provider')
      const family = releaseFamily('mice')
      const manifest = { name: pkg.name, version: pkg.version, [section]: { '@mice-ai/mice-tools': pkg.version, external: '^4.0.0' } }
      expect(() => { family.validatePackedManifest(pkg, manifest) }).not.toThrow()
      for (const range of ['workspace:*', '^0.0.1', '~0.0.1', '0.0.2', '*']) {
        expect(() => { family.validatePackedManifest(pkg, { ...manifest, [section]: { '@mice-ai/mice-tools': range } }) })
          .toThrow(`packed ${section}.@mice-ai/mice-tools must equal`)
      }
    },
  )

  it('rejects bundled Mice packages in a release tarball', () => {
    const pkg = member('apps/cli', '@mice-ai/mice')
    const family = releaseFamily('mice')
    const manifest = { name: pkg.name, version: pkg.version }
    expect(() => { family.validatePackedManifest(pkg, manifest) }).not.toThrow()
    for (const field of ['bundleDependencies', 'bundledDependencies']) {
      expect(() => { family.validatePackedManifest(pkg, { ...manifest, [field]: ['@mice-ai/mice-acp'] }) })
        .toThrow('packed bundled dependencies break global npm installation')
    }
  })

  it('checks packed identities and preserves independent vendor versions', () => {
    const pkg = member('vendor/example', '@mice-ai/example')
    const family = releaseFamily('vendor')
    expect(() => { family.validatePackedManifest(pkg, { name: pkg.name, version: pkg.version, dependencies: { '@mice-ai/mice-tools': '^4.0.0' } }) })
      .not.toThrow()
    expect(() => { family.validatePackedManifest(pkg, { name: '@mice-ai/other', version: pkg.version }) }).toThrow('packed identity')
    expect(() => { family.validatePackedManifest(pkg, { name: pkg.name, version: '0.0.2' }) }).toThrow('packed identity')
  })

  it('reports a runtime dependency cycle instead of emitting an arbitrary order', () => {
    const mice = releaseFamily('mice')
    const members = [
      member('packages/a/left', '@mice-ai/mice-left', { dependencies: { '@mice-ai/mice-right': 'workspace:^' } }),
      member('packages/a/right', '@mice-ai/mice-right', { dependencies: { '@mice-ai/mice-left': 'workspace:^' } }),
    ]

    expect(() => { mice.publishOrder(members) }).toThrow(/dependency cycle/)
  })

  it('publishes a peer before its consumer', () => {
    const mice = releaseFamily('mice')
    const members = [
      member('packages/a/consumer', '@mice-ai/mice-consumer', { peerDependencies: { '@mice-ai/mice-zebra': 'workspace:^' } }),
      member('packages/a/zebra', '@mice-ai/mice-zebra'),
    ]

    // Name order alone would place the consumer first; the peer edge moves it.
    expect(mice.publishOrder(members).order.map(entry => entry.name)).toEqual([
      '@mice-ai/mice-zebra',
      '@mice-ai/mice-consumer',
    ])
  })

  it('orders around a peer cycle rather than refusing to publish, and reports the edge it dropped', () => {
    const mice = releaseFamily('mice')
    const members = [
      member('packages/a/left', '@mice-ai/mice-left', { peerDependencies: { '@mice-ai/mice-right': 'workspace:^' } }),
      member('packages/a/right', '@mice-ai/mice-right', { peerDependencies: { '@mice-ai/mice-left': 'workspace:^' } }),
    ]

    // Sibling packages declare each other as peers, and npm treats an unmet peer
    // as a warning, so this pair has to publish rather than fail the release.
    const plan = mice.publishOrder(members)
    expect(plan.order.map(entry => entry.name)).toEqual([
      '@mice-ai/mice-right',
      '@mice-ai/mice-left',
    ])
    // One of the two edges has to give, and which one it is belongs in the log.
    expect(plan.droppedPeerEdges).toEqual([
      { consumer: '@mice-ai/mice-right', peer: '@mice-ai/mice-left' },
    ])
  })

  it('honours an install edge even when a peer cycle surrounds it', () => {
    const mice = releaseFamily('mice')
    const members = [
      member('packages/a/base', '@mice-ai/mice-base', { peerDependencies: { '@mice-ai/mice-consumer': 'workspace:^' } }),
      member('packages/a/consumer', '@mice-ai/mice-consumer', {
        dependencies: { '@mice-ai/mice-base': 'workspace:^' },
        peerDependencies: { '@mice-ai/mice-base': 'workspace:^' },
      }),
    ]

    // The install edge is absolute: base publishes first, and the peer edge that
    // would reverse it is the one dropped.
    const plan = mice.publishOrder(members)
    expect(plan.order.map(entry => entry.name)).toEqual([
      '@mice-ai/mice-base',
      '@mice-ai/mice-consumer',
    ])
    expect(plan.droppedPeerEdges).toEqual([
      { consumer: '@mice-ai/mice-base', peer: '@mice-ai/mice-consumer' },
    ])
  })

  it('refuses an order that would publish a consumer before a dependency it installs', () => {
    const mice = releaseFamily('mice')
    const members = [
      member('packages/a/alpha', '@mice-ai/mice-alpha', { peerDependencies: { '@mice-ai/mice-bravo': 'workspace:^' } }),
      member('packages/a/bravo', '@mice-ai/mice-bravo', { peerDependencies: { '@mice-ai/mice-charlie': 'workspace:^' } }),
      member('packages/a/charlie', '@mice-ai/mice-charlie', { dependencies: { '@mice-ai/mice-alpha': 'workspace:^' } }),
    ]

    // A cycle of two peer edges closed by one install edge: dropping a peer edge
    // would order this, and the traversal drops the install edge instead. That
    // order would publish charlie before the alpha it installs, so it is refused
    // here rather than published.
    expect(() => { mice.publishOrder(members) }).toThrow(/no publish order honours @mice-ai\/mice-charlie -> @mice-ai\/mice-alpha/)
  })

  it('ignores devDependencies when ordering', () => {
    const mice = releaseFamily('mice')
    const members = [
      member('packages/a/alpha', '@mice-ai/mice-alpha', { devDependencies: { '@mice-ai/mice-zebra': 'workspace:^' } }),
      member('packages/a/zebra', '@mice-ai/mice-zebra'),
    ]

    // A dev dependency is absent from the published package, so it must not move
    // the consumer behind it.
    expect(mice.publishOrder(members).order.map(entry => entry.name)).toEqual([
      '@mice-ai/mice-alpha',
      '@mice-ai/mice-zebra',
    ])
  })

  it('accepts the harness payload and keeps upstream payloads for vendored packages', () => {
    const mice = releaseFamily('mice')
    const vendor = releaseFamily('vendor')
    const harness = member('packages/a/library', '@mice-ai/mice-library')
    const vendored = member('vendor/cordis', '@mice-ai/cordis')

    expect(() => { mice.validatePayload(harness, ['package/lib/index.js', 'package/lib/index.js.map', 'package/src/index.ts']) }).not.toThrow()
    expect(() => { vendor.validatePayload(vendored, ['package/lib/index.js', 'package/src/index.ts']) }).not.toThrow()
    expect(() => { vendor.validatePayload(vendored, []) }).toThrow(/empty tarball/)
  })

  it('requires the installed package payload the build stages', () => {
    const mice = releaseFamily('mice')
    const installed = member('apps/cli', '@mice-ai/mice')

    expect(() => { mice.validatePayload(installed, ['package/lib/index.js', 'package/src/bin.ts']) })
      .toThrow(/@mice-ai\/mice packed no documentation/)
    expect(() => { mice.validatePayload(installed, ['package/lib/index.js', 'package/docs/guide.md', 'package/src/bin.ts']) })
      .toThrow(/@mice-ai\/mice packed no upgrade guide index/)
    const docs = ['package/docs/guide.md', 'package/docs/upgrade-guide/README.md']
    expect(() => { mice.validatePayload(installed, ['package/lib/index.js', ...docs]) })
      .toThrow(/@mice-ai\/mice packed no source/)
    expect(() => { mice.validatePayload(installed, ['package/lib/index.js', ...docs, 'package/src/bin.ts']) })
      .not.toThrow()
    expect(() => { mice.validatePayload(installed, ['package/lib/index.js', ...docs, 'package/src/bin.ts', 'package/node_modules/@mice-ai/mice-acp/package.json']) })
      .toThrow('packed node_modules')
  })

  it('requires a staged documentation tree only for the family that publishes it', () => {
    expect(releaseFamily('mice').requiresStagedMiceDocs).toBe(true)
    expect(releaseFamily('vendor').requiresStagedMiceDocs).toBe(false)
  })

  it('drives the installed entry only for the family that publishes one', () => {
    expect(releaseFamily('mice').installedEntry).toEqual({ packageName: '@mice-ai/mice', binPath: 'lib/mice.js' })
    expect(releaseFamily('vendor').installedEntry).toBeUndefined()
  })

  it('rejects an unknown family identifier', () => {
    expect(() => { releaseFamily('native') }).toThrow(/unknown release family/)
  })
})

describe('vendored version baseline', () => {
  it('drops an upstream prerelease segment and increments the patch', () => {
    expect(nextVendorVersion('4.0.0-rc.7', undefined)).toBe('4.0.1')
    expect(nextVendorVersion('1.0.0-rc.5', undefined)).toBe('1.0.1')
    expect(nextVendorVersion('1.8.1', undefined)).toBe('1.8.2')
  })

  it('increments from the last published version when a re-sync restored a lower one', () => {
    // Upstream moved rc.7 -> rc.8 after this repository published 4.0.1;
    // incrementing the manifest alone would name 4.0.1 a second time.
    expect(nextVendorVersion('4.0.0-rc.8', '4.0.1')).toBe('4.0.2')
    expect(nextVendorVersion('4.1.0', '4.0.1')).toBe('4.1.1')
  })

  it('appends a rehearsal prerelease without consuming its release numbers', () => {
    // A rehearsal burns 4.0.1-rc.1 and leaves 4.0.1 free, so the stable release
    // that follows takes those same numbers instead of skipping to 4.0.2.
    expect(nextVendorVersion('4.0.0-rc.7', undefined, 'rc.1')).toBe('4.0.1-rc.1')
    expect(nextVendorVersion('4.0.0-rc.7', '4.0.1-rc.1', 'rc.2')).toBe('4.0.1-rc.2')
    expect(nextVendorVersion('4.0.0-rc.7', '4.0.1-rc.1')).toBe('4.0.1')
    expect(nextVendorVersion('4.0.0-rc.7', '4.0.1')).toBe('4.0.2')
  })

  it('reads every member at the last Cordis release tag, not at its own tags', () => {
    const root = mkdtempSync(join(tmpdir(), 'mice-release-vendor-'))
    roots.push(root)
    const git = (...args: string[]) => execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...args])
    const manifest = (directory: string, name: string, version: string) => {
      write(join(root, directory, 'package.json'), `${JSON.stringify({ name, version })}\n`)
    }
    git('init', '-q')
    manifest('vendor/cordis', '@mice-ai/cordis', '4.2.0-alpha.1')
    manifest('vendor/cosmokit', '@mice-ai/cosmokit', '1.10.0-alpha.1')
    git('add', '-A')
    git('commit', '-q', '-m', 'release')
    // Only the Cordis tag marks the release; cosmokit's own newest tag is older.
    git('tag', 'vendor-cordis-v4.2.0-alpha.1')
    git('tag', 'vendor-cosmokit-v1.8.6-alpha.2')
    manifest('vendor/im/core', '@mice-ai/cordis-plugin-im-core', '5.0.0-alpha.0')
    git('add', '-A')
    git('commit', '-q', '-m', 'add im')

    const members = releaseFamily('vendor').members(root)
    const planned = planPerPackage(releaseFamily('vendor'), root, members, 'alpha.2')

    expect(planned.map(entry => [entry.label, entry.to])).toEqual([
      ['vendor/cordis', '4.2.0-alpha.2'],
      ['vendor/cosmokit', '1.10.0-alpha.2'],
      ['vendor/im/core', '5.0.1-alpha.2'],
    ])
  })
})

describe('version precedence', () => {
  it('orders alpha, canary, and release-candidate versions by semver precedence', () => {
    expect(compareVersions('4.0.1-alpha.1', '4.0.1-canary.1')).toBeLessThan(0)
    expect(compareVersions('4.0.1-canary.1', '4.0.1-rc.1')).toBeLessThan(0)
    expect(compareVersions('4.0.1-rc.1', '4.0.1')).toBeLessThan(0)
  })

  it('ranks a release above the prerelease it follows', () => {
    // git --sort=v:refname disagrees, placing 4.0.1-rc.1 above 4.0.1, which is
    // why the newest published version is chosen here rather than by git.
    expect(compareVersions('4.0.1', '4.0.1-rc.1')).toBeGreaterThan(0)
    expect(compareVersions('4.0.1-rc.1', '4.0.1')).toBeLessThan(0)
  })

  it('compares numeric prerelease fields numerically', () => {
    expect(compareVersions('4.0.1-rc.10', '4.0.1-rc.1')).toBeGreaterThan(0)
    expect(compareVersions('4.0.1-rc.2', '4.0.1-rc.10')).toBeLessThan(0)
  })

  it('ranks a numeric field below an alphanumeric one, and a shorter list below a longer', () => {
    expect(compareVersions('4.0.1-1', '4.0.1-alpha')).toBeLessThan(0)
    expect(compareVersions('4.0.1-rc', '4.0.1-rc.1')).toBeLessThan(0)
    expect(compareVersions('4.0.2', '4.0.1')).toBeGreaterThan(0)
    expect(compareVersions('4.0.1-rc.1', '4.0.1-rc.1')).toBe(0)
  })
})

describe('payload change judgement', () => {
  const sourceShipping = member('vendor/cosmokit', '@mice-ai/cosmokit', {
    files: ['lib/index.js', 'lib/types/**/*.d.ts', 'src'],
  })
  const buildOutputOnly = member('vendor/cordis', '@mice-ai/cordis', {
    files: ['lib/index.js', 'lib/types/**/*.d.ts', 'bin.js'],
  })

  it('counts the manifest and the files npm always publishes', () => {
    expect(reachesPayload(sourceShipping, 'vendor/cosmokit/package.json')).toBe(true)
    expect(reachesPayload(sourceShipping, 'vendor/cosmokit/README.md')).toBe(true)
    expect(reachesPayload(sourceShipping, 'vendor/cosmokit/src/index.ts')).toBe(true)
  })

  it('counts build inputs for a package whose payload is build output', () => {
    // cordis publishes lib/ only, and lib/ is not tracked: without this, a real
    // source change reads as "nothing changed" and the next publish fails on a
    // version whose bytes moved.
    expect(reachesPayload(buildOutputOnly, 'vendor/cordis/src/context.ts')).toBe(true)
    expect(reachesPayload(buildOutputOnly, 'vendor/cordis/tsconfig.json')).toBe(true)
  })

  it('ignores paths no tarball carries', () => {
    expect(reachesPayload(sourceShipping, 'vendor/cosmokit/tests/unit.spec.ts')).toBe(false)
    expect(reachesPayload(sourceShipping, 'vendor/cosmokit/CHANGELOG.md')).toBe(false)
    // The README pattern is deliberately loose: over-reporting a change costs one
    // unnecessary patch bump, while under-reporting fails the next publish on a
    // version whose bytes moved.
    expect(reachesPayload(sourceShipping, 'vendor/cosmokit/README.i18n.yaml')).toBe(true)
    expect(reachesPayload(member('packages/a/library', '@mice-ai/mice-library', { files: ['lib/index.js'] }),
      'packages/a/library/tests/library.spec.ts')).toBe(false)
  })
})
