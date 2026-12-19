/** The bundle package names the mice installation selects, offers, installs on demand, or retires. */

/** Installation-owned defaults used when a shipped profile is first opened. */
export interface ProfileTemplate {
  /** Ordered bundle layer list. */
  bundles: readonly string[]
}

/** The shipped profile templates auto-initialized on first use, by name. */
export const PROFILE_TEMPLATES: Record<string, ProfileTemplate> = {
  acp: {
    bundles: ['@mice-ai/mice-base', '@mice-ai/mice-acp-app'],
  },
  web: {
    bundles: ['@mice-ai/mice-base', '@mice-ai/mice-web-app'],
  },
  headless: {
    bundles: ['@mice-ai/mice-base', '@mice-ai/mice-headless'],
  },
  local: {
    bundles: ['@mice-ai/mice-base', '@mice-ai/mice-headless', '@mice-ai/mice-local'],
  },
  'local-tui': {
    bundles: ['@mice-ai/mice-base', '@mice-ai/mice-headless', '@mice-ai/mice-local', '@mice-ai/mice-local-tui'],
  },
  'local-models': {
    bundles: ['@mice-ai/mice-local-models'],
  },
  'local-web': {
    bundles: ['@mice-ai/mice-base', '@mice-ai/mice-web-app', '@mice-ai/mice-local', '@mice-ai/mice-local-web'],
  },
  sdk: {
    bundles: ['@mice-ai/mice-base', '@mice-ai/mice-sdk-app'],
  },
  'sdk-minimal': {
    bundles: ['@mice-ai/mice-sdk-minimal'],
  },
}

/**
 * Installation-owned bundle tuples that an earlier release wrote into a shipped profile; app-boot replaces an exact
 * match with the {@link PROFILE_TEMPLATES} entry of the same name and leaves every other list untouched.
 */
export const INSTALLATION_OWNED_PROFILE_TUPLES: Readonly<Record<string, readonly string[]>> = {
  headless: ['@mice-ai/mice-base', '@mice-ai/mice-web-app', '@mice-ai/mice-headless'],
}

/** Bundles an earlier release shipped and the installation no longer carries; app-boot removes them from profiles. */
export const RETIRED_BUNDLES: ReadonlySet<string> = new Set([
  // The Web composition mounts Schedule itself
  // ([upgrade guide](../../../../docs/upgrade-guide/v0.2.0-rc.2/schedule-bundle-retired/guide.md)).
  '@mice-ai/mice-experimental-schedule-bundle',
  '@mice-ai/mice-experimental-agent-team-profile',
  // The Web composition mounts personalized recommendations itself
  // ([upgrade guide](../../../../docs/upgrade-guide/v0.2.2-rc.5/personalized-recommendations-bundle-retired/guide.md)).
  '@mice-ai/mice-personalized-recommendations',
])

/** The bundle list a `mice plugin` init uses for a name with no shipped template. */
export const DEFAULT_PROFILE_BUNDLES: readonly string[] = ['@mice-ai/mice-base']

/**
 * The bundles the mice installation ships for a person to switch on: each a
 * runtime dependency of the installation that declares `mice.bundle.patch`,
 * an `icon`, and `./locale/*.json` display metadata, selected by no shipped
 * template, and offered switched off by the plugin manager when listed
 * ([rationale](../../../../.agents/notes/implemented/process/2026-09-15-shipped-optional-bundles.md),
 * [admission](../../../../.agents/notes/implemented/architecture/2026-09-21-experimental-capabilities-as-optional-bundles.md)).
 */
export const OPTIONAL_BUNDLES: readonly string[] = [
  '@mice-ai/mice-cua-bundle',
  '@mice-ai/mice-cua-mcp',
  '@mice-ai/mice-timeline',
  '@mice-ai/mice-office-frame-forwarding-bundle',
  '@mice-ai/mice-experimental-session-search',
  '@mice-ai/mice-experimental-ralph-bundle',
  '@mice-ai/mice-experimental-terminal-bundle',
  '@mice-ai/mice-experimental-badge-skill-bundle',
  '@mice-ai/mice-experimental-session-titles-bundle',
  '@mice-ai/mice-experimental-voice-input-bundle',
  '@mice-ai/mice-read-aloud-bundle',
  '@mice-ai/mice-experimental-cot-translation-bundle',
  '@mice-ai/mice-experimental-auto-review',
  '@mice-ai/mice-experimental-inspector-profile',
  '@mice-ai/mice-experimental-liveshare',
  '@mice-ai/mice-experimental-plugin-market-bundle',
  '@mice-ai/mice-experimental-tool-worktree',
  '@mice-ai/mice-experimental-forge-bundle',
  '@mice-ai/mice-compat-chat-import',
  '@mice-ai/mice-session-auto-resume',
  '@mice-ai/mice-client-ui-connectors',
  '@mice-ai/mice-client-ui-environment',
]

/** Public MICE release members available through the ordinary on-demand bundle installer. */
export const ON_DEMAND_BUNDLES: readonly string[] = [
  '@mice-ai/mice-subagent-claude-code',
  '@mice-ai/mice-subagent-codex',
]

/**
 * The official connector bundles: public MICE release members published at the MICE version and installed separately.
 * The installation does not ship them, and the plugin manager does not list one until a profile installs it.
 * `OFFICIAL_CONNECTOR_CATALOG` embeds their metadata in this order.
 */
export const CONNECTOR_BUNDLES: readonly string[] = [
  '@mice-ai/mice-feishu',
  '@mice-ai/mice-wecom',
  '@mice-ai/mice-dingtalk',
  '@mice-ai/mice-tencent-meeting',
  '@mice-ai/mice-notion',
  '@mice-ai/mice-tencent-docs',
  '@mice-ai/mice-linear',
]
