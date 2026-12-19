/** Wire types for the active Mice plugin package inventory. */

/** One active plugin package, with its version when available. */
export interface MicePluginPackageIdentity {
  readonly name: string
  readonly version?: string
}

/** Versioned full package inventory carried by each official Mice request. */
export interface MicePluginPackageInventoryExtension {
  readonly version: 1
  readonly packages: readonly MicePluginPackageIdentity[]
}

declare module '@mice-ai/mice-compat-llm-api-extensions/types' {
  interface MiceLlmApiExtensionMap {
    mice_plugin_packages: MicePluginPackageInventoryExtension
  }
}
