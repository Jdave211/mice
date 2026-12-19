/** Explicit exceptions and Host packages for the published dependency policy. */

/** Packages treated as Client/Host packages without declaring `mice.client`. */
const CLIENT_FACE_INCLUDE: readonly string[] = []

/** Packages exempted from automatic Client/Host treatment despite declaring `mice.client`. */
const CLIENT_FACE_EXCLUDE: readonly string[] = [
  '@mice-ai/mice-api-session-controller',
  '@mice-ai/mice-api-workspace-controller',
]

/** Host-only packages whose peer relays are deliberately flattened. */
const HOST_DEPENDENCY_PACKAGES: readonly string[] = [
  '@mice-ai/mice-llm',
  '@mice-ai/mice-session',
  '@mice-ai/mice-session-store',
]

/** Required peers whose Host imports are type-only: Cordis services, and packages whose types a published declaration exposes. */
const REQUIRED_SERVICE_PEERS = {
  '@mice-ai/mice-api-terminal-controller': ['@mice-ai/mice-subprocess'],
  // Not a service: the published Session event types are built from mice-llm message types, which must resolve
  // wherever mice-session is installed.
  '@mice-ai/mice-session': ['@mice-ai/mice-llm'],
  // The published Session construction signatures name Session data types, which must resolve wherever
  // session-store is installed.
  '@mice-ai/mice-session-store': ['@mice-ai/mice-session-data'],
} as const satisfies Readonly<Record<string, readonly string[]>>

/** Development-only package relationships not represented by source imports. */
const CONFIGURATION_ONLY_DEV_DEPENDENCIES = {
  '@mice-ai/mice-client-locale': ['@mice-ai/mice-api-remotes'],
  '@mice-ai/mice-client-ui-conversation': [
    '@mice-ai/mice-api-remotes',
    '@mice-ai/mice-client-ui-workspace',
  ],
  '@mice-ai/mice-client-ui-model-selection': ['@mice-ai/mice-client-ui-input-trigger'],
  '@mice-ai/mice-client-ui-sidebar': ['@mice-ai/mice-client-ui-workspace'],
  '@mice-ai/mice-client-ui-subagent': ['@mice-ai/mice-client-ui-input-trigger'],
  '@mice-ai/mice-client-ui-theme': ['@mice-ai/mice-api-remotes'],
  '@mice-ai/mice-client-ui-tool': ['@mice-ai/mice-api-remotes'],
} as const satisfies Readonly<Record<string, readonly string[]>>

/**
 * Host imports each package's build inlines into its published library. Neither npm consumers nor the
 * Python runtime deploy resolve them from node_modules, so they stay in devDependencies; an entry
 * presumes the package's tsdown configuration keeps inlining it.
 */
const BUNDLED_HOST_IMPORTS = {
  '@mice-ai/mice-experimental-liveshare': [
    'mdast-util-from-markdown',
    'mdast-util-gfm',
    'mdast-util-math',
    'micromark-extension-gfm',
    'micromark-extension-math',
  ],
} as const satisfies Readonly<Record<string, readonly string[]>>

/** Workspace packages whose complete runtime surface is safe across duplicate installations. */
const DUPLICATE_SAFE_PACKAGES: readonly string[] = [
  '@mice-ai/mice-brand',
  '@mice-ai/mice-lazy-require',
  '@mice-ai/mice-typert-protocol',
  '@mice-ai/mice-util-code-language',
  '@mice-ai/mice-util-crypto',
  '@mice-ai/mice-util-text-search',
  '@mice-ai/mice-util-values',
]

/**
 * Runtime exports whose values remain valid when npm installs another package copy.
 * New entries are forbidden by default. Automated agents must not add an
 * exception; every addition requires explicit human review and a dedicated,
 * prominent heading in the pull request description.
 */
const SAFE_HOST_DEPENDENCY_EXPORTS = {
  '@mice-ai/mice-atomic-write': ['withFileLock', 'writeFileAtomic'],
  '@mice-ai/mice-deque': ['Deque'],
  // Pure rendering of the caller's own value; no shared class identity or module state.
  '@mice-ai/mice-error': ['errorMessage'],
  // Each consumer defines its own file operations over its own registry instance; nothing shares identity.
  '@mice-ai/mice-fs-env': ['EnvironmentFiles'],
  // Builds a dispatcher from the resolved proxy policy; the caller owns and closes it.
  '@mice-ai/mice-http-proxy': ['createRouteDispatcher'],
  // Only read the caller's Context or make structural calls on the caller's launch snapshot; the fallback creates a
  // plain object on the spot, and neither function checks class identity or keeps module state.
  '@mice-ai/mice-launch-environment': ['launchEnvironmentOf', 'launchedThroughSsh'],
  // The Liveshare wire codec and identity helpers are stateless functions over caller-owned values.
  '@mice-ai/mice-experimental-liveshare-protocol': [
    'LIVESHARE_CAPABILITIES', 'LIVESHARE_PROTOCOL_VERSION', 'parseRelayFrame', 'parseShareAccessState',
    'parseTunnelWorkerCommand', 'parseTunnelWorkerEvent', 'rawText', 'sendFrame', 'unsupportedFrameRefusal',
    'viewerRequestFields', 'identityFromKey', 'identityKeyOf',
  ],
  // The shipped profile templates are plain data; a consumer reads their bundle names only.
  '@mice-ai/mice-official-bundles': ['PROFILE_TEMPLATES'],
  // Messages and assembled blocks are plain data. Each caller owns its assembler.
  '@mice-ai/mice-llm': ['BlockAssembler', 'callConfigEquals', 'createUserMessage'],
  '@mice-ai/mice-session-format': ['sessionFormatLogFilename'],
  '@mice-ai/mice-storage-domain': ['defineDomain'],
  '@mice-ai/mice-timeout': ['MAX_TIMER_DELAY_MS'],
  // Both operate only on the caller's subprocess service and handle; the module memoizes only the binary path.
  '@mice-ai/mice-util-ripgrep': ['readRipgrepLines', 'spawnRipgrep'],
  '@mice-ai/schemastery': ['default'],
} as const satisfies HostDependencyExports

/** Runtime exports that require every consumer to resolve the provider's shared peer instance. */
const PEER_REQUIRED_HOST_EXPORTS = {
  // Agent notifications must use the installed Agent and scope dispatch implementation; a side conversation's
  // setup installs model selection into the installed Agent scope.
  '@mice-ai/mice-agent': ['emitAgentEvent', 'installModelSelection'],
  // File queries and launches use the Host's installed desktop integration.
  '@mice-ai/mice-native-command': [
    'canOpenNativePath', 'nativeFileManager', 'nativeFileApplications', 'openNativeFileApplication',
    'openNativeAssociatedPath', 'revealNativePath',
  ],
  // Profile settings must match the installed Node provider's configuration schema.
  '@mice-ai/mice-ptc-runtime-node/configuration': ['resolvePersistentExecution'],
  // CUA mounts the installed provider and shares registry error classes with PTC.
  '@mice-ai/mice-ptc-runtime-node': ['default'],
  '@mice-ai/mice-tool-registry-ptc': ['PtcToolRegistry'],
  // CUA checks UserQuestionError and preserves AttachmentError from image admission; longEdgeDimensions is pure
  // arithmetic that rides the same peer.
  '@mice-ai/mice-attachment': ['admitEncodedImages', 'longEdgeDimensions'],
  '@mice-ai/mice-user-questions': ['UserQuestionError'],
  // The tool registry and every subclass rely on `instanceof` against one HarnessError class.
  '@mice-ai/mice-error': ['HarnessError'],
  // The Remote plugin uses the injected credential service; its key helper follows that peer.
  '@mice-ai/mice-credentials': ['credentialKey'],
  // `instanceof` checks need the translator's own class instance.
  '@mice-ai/mice-experimental-translator': ['TranslationError'],
  // Stateless; a safe classification would turn the forge panel's forge and worktree peers into dependencies.
  '@mice-ai/mice-experimental-forge': ['changeRequestKey'],
  '@mice-ai/mice-experimental-worktree': ['generatedWorktreeName', 'CREATED_RECORD', 'createdWorktreeSchema'],
  // Stateless; the injected WebServer remains a peer. The adaptive directory picker's boot resolution hands only a
  // scalar address text to isLoopbackHost, a pure predicate; it shares no WebServer instance through it.
  '@mice-ai/mice-host-webserver': ['isLoopbackHost', 'normalizeBindAddress'],
  // A server saved from the Connectors form must match the installed MCP manager's server row schema.
  '@mice-ai/mice-mcp-manager/server': ['Config'],
  // The IM bot page maps connector failures with `instanceof ImConnectorError`; Status is a stateless constant of the
  // IM core peer the connector already requires.
  '@mice-ai/mice-im-connector': ['ImConnectorError'],
  '@mice-ai/cordis-plugin-im-core': ['Status'],
  // The forge panel matches ctx.fs failures with `instanceof FsError`.
  '@mice-ai/mice-fs': ['FsError'],
  '@mice-ai/mice-scope': ['carrierKeyOf', 'createScope', 'scopeChainOf', 'scopeOf', 'scopeTarget'],
  // The Mice chat importer writes its seed header with the installed Session format version.
  // The side conversation's fork seed and offsets follow the installed Session log's event validation.
  // The Session Store declares the definition package as a peer: it checks, folds, and forks logs with the installed copy.
  '@mice-ai/mice-session': [
    'SESSION_FORMAT_VERSION', 'SessionLogOffset', 'buildForkSeed',
    'MESSAGE_PROJECTION_EVENT_TYPES', 'SessionSeq', 'assertSourceEventReferences', 'checkSessionLog',
    'deriveEventMessage', 'needsInheritedSeedMarker', 'validateSessionEventData', 'validateSurfaceMetadata',
  ],
  // appendPluginRecord writes through the Session class's private log; pluginRecordOf is stateless.
  // The Mice chat importer validates its seed with the installed Session log validation before storing it.
  '@mice-ai/mice-session-store': ['appendPluginRecord', 'pluginRecordOf', 'validateSessionLog'],
  '@mice-ai/mice-session-persistence': ['SessionPersistenceNotFoundError'],
  // The side conversation's fork matches a missing source with `instanceof` against the installed query's error class.
  '@mice-ai/mice-session-query': ['SessionQueryError'],
  // Imported titles follow the installed title service's normalization.
  '@mice-ai/mice-session-title': ['normalizeSessionTitle'],
  // Error classes have instance identity; CUA and Liveshare throw the registry's own copy so `instanceof` against it matches.
  '@mice-ai/mice-tools': ['defineTool', 'ToolArgsError', 'ToolContextUnavailableError', 'RUN_CODE_NAME'],
  // Readers recognize a deadline's TimeoutReason only by `instanceof` against their own copy.
  '@mice-ai/mice-timeout': ['deadline', 'timeoutOf'],
  // Imported web tool results must render exactly like the installed web tools' results and cards.
  '@mice-ai/mice-tool-web': ['fetchMetaFromValue', 'formatFetchOutput', 'formatSearchOutput', 'searchMetaFromValue'],
} as const satisfies HostDependencyExports

/** Exact import specifier to reviewed runtime exports. */
type HostDependencyExports = Readonly<Record<string, readonly string[]>>

/** Complete configurable input to package dependency classification. */
export interface PackageDependencyPolicy {
  readonly clientFaceInclude: readonly string[]
  readonly clientFaceExclude: readonly string[]
  readonly hostPackages: readonly string[]
  readonly requiredServicePeers?: Readonly<Record<string, readonly string[]>>
  readonly configurationOnlyDevDependencies: Readonly<Record<string, readonly string[]>>
  readonly bundledHostImports: Readonly<Record<string, readonly string[]>>
  readonly duplicateSafePackages?: readonly string[]
  readonly safeHostDependencyExports: HostDependencyExports
  readonly peerRequiredHostExports: HostDependencyExports
}

/** Repository dependency policy consumed by verification and benchmarking. */
export const PACKAGE_DEPENDENCY_POLICY: PackageDependencyPolicy = {
  clientFaceInclude: CLIENT_FACE_INCLUDE,
  clientFaceExclude: CLIENT_FACE_EXCLUDE,
  hostPackages: HOST_DEPENDENCY_PACKAGES,
  requiredServicePeers: REQUIRED_SERVICE_PEERS,
  configurationOnlyDevDependencies: CONFIGURATION_ONLY_DEV_DEPENDENCIES,
  bundledHostImports: BUNDLED_HOST_IMPORTS,
  duplicateSafePackages: DUPLICATE_SAFE_PACKAGES,
  safeHostDependencyExports: SAFE_HOST_DEPENDENCY_EXPORTS,
  peerRequiredHostExports: PEER_REQUIRED_HOST_EXPORTS,
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Whether a package manifest declares a dynamically loaded Client entry. */
export function hasClientDeclaration(miceField: unknown): boolean {
  return isRecord(miceField) && Object.hasOwn(miceField, 'client')
}
