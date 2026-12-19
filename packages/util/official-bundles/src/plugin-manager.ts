/** The package names the plugin manager protects, hides, orders, or marks experimental. */

/**
 * Plugin packages the plugin manager refuses to disable or remove, because management itself needs them; a bundle that
 * contains one is read-only as well. Removing a name drops only this `management-required` refusal; the manager's own
 * entry, installation-carried bundles, and unaddressable rows stay protected by their own rules.
 */
export const PROTECTED_PLUGINS: ReadonlySet<string> = new Set([
  '@mice-ai/mice-plugin-manager', '@mice-ai/cordis-plugin-loader',
  '@mice-ai/cordis-plugin-include', '@mice-ai/mice-api-gateway',
  '@mice-ai/mice-host-webserver', '@mice-ai/mice-client-modules',
  '@mice-ai/mice-client-ui-plugin-manager',
  '@mice-ai/mice-host-plugin-inventory', '@mice-ai/mice-typert-registry',
  '@mice-ai/mice-api-remotes', '@mice-ai/mice-api-remote-access',
  '@mice-ai/cordis-plugin-timer', '@mice-ai/mice-client-connection',
  '@mice-ai/mice-host-frontend-static', '@mice-ai/mice-tools',
  '@mice-ai/mice-hmr',
])

/**
 * Built-in profile bundles, the standalone worktree tool, the Computer Use MCP profile
 * bundle, and the execution environment option, which have no plugin manager page, also
 * while enabled. Their Host availability and activation stay intact, so a deployment's
 * configuration still enables them.
 */
export const HIDDEN_BUNDLES: ReadonlySet<string> = new Set([
  '@mice-ai/mice-base',
  '@mice-ai/mice-web-app',
  '@mice-ai/mice-desktop-host',
  '@mice-ai/mice-headless',
  '@mice-ai/mice-local',
  '@mice-ai/mice-local-models',
  '@mice-ai/mice-local-tui',
  '@mice-ai/mice-local-web',
  '@mice-ai/mice-sdk-app',
  '@mice-ai/mice-acp-app',
  '@mice-ai/mice-sdk-minimal',
  '@mice-ai/mice-experimental-tool-worktree',
  '@mice-ai/mice-cua-mcp',
  '@mice-ai/mice-client-ui-environment',
])

/** Bundles whose plugin manager cards and details require the Desktop renderer. */
export const DESKTOP_ONLY_BUNDLES: ReadonlySet<string> = new Set([
  '@mice-ai/mice-office-frame-forwarding-bundle',
])

/**
 * The optional bundles the plugin manager's main and More lists rank first, in this order. {@link MORE_BUNDLES}, not
 * this list, decides whether a bundle appears on the main list.
 */
export const EXTENSION_BUNDLES: readonly string[] = [
  '@mice-ai/mice-experimental-voice-input-bundle',
  '@mice-ai/mice-read-aloud-bundle',
  '@mice-ai/mice-experimental-plugin-market-bundle',
  '@mice-ai/mice-experimental-auto-review',
]

/**
 * The optional bundles the plugin manager's main list leaves out until the profile enables them; its More list,
 * which includes every eligible bundle, ranks them last in this order.
 */
export const MORE_BUNDLES: readonly string[] = [
  '@mice-ai/mice-experimental-inspector-profile',
  '@mice-ai/mice-cua-bundle',
  '@mice-ai/mice-timeline',
  '@mice-ai/mice-experimental-terminal-bundle',
  '@mice-ai/mice-experimental-cot-translation-bundle',
  '@mice-ai/mice-experimental-session-search',
  '@mice-ai/mice-experimental-session-titles-bundle',
  '@mice-ai/mice-experimental-badge-skill-bundle',
  '@mice-ai/mice-experimental-ralph-bundle',
  '@mice-ai/mice-compat-chat-import',
  '@mice-ai/mice-office-frame-forwarding-bundle',
  '@mice-ai/mice-session-auto-resume',
  '@mice-ai/mice-subagent-codex',
  '@mice-ai/mice-subagent-claude-code',
]

/** Official bundles the plugin manager marks with the Experimental badge. */
export const EXPERIMENTAL_BUNDLES: ReadonlySet<string> = new Set([
  '@mice-ai/mice-cua-bundle',
  '@mice-ai/mice-cua-mcp',
  '@mice-ai/mice-timeline',
  '@mice-ai/mice-experimental-terminal-bundle',
  '@mice-ai/mice-experimental-voice-input-bundle',
  '@mice-ai/mice-read-aloud-bundle',
  '@mice-ai/mice-experimental-auto-review',
  '@mice-ai/mice-experimental-inspector-profile',
  '@mice-ai/mice-experimental-forge-bundle',
  '@mice-ai/mice-experimental-tool-worktree',
  '@mice-ai/mice-experimental-cot-translation-bundle',
  '@mice-ai/mice-experimental-session-search',
  '@mice-ai/mice-experimental-session-titles-bundle',
  '@mice-ai/mice-experimental-badge-skill-bundle',
  '@mice-ai/mice-experimental-ralph-bundle',
  '@mice-ai/mice-experimental-plugin-market-bundle',
  '@mice-ai/mice-experimental-liveshare',
  '@mice-ai/mice-compat-chat-import',
  '@mice-ai/mice-session-auto-resume',
  '@mice-ai/mice-client-ui-connectors',
  '@mice-ai/mice-client-ui-environment',
  '@mice-ai/mice-office-frame-forwarding-bundle',
])
