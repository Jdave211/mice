/** Platform-neutral assembly of generated Host Remote contributions. */

import type { Context } from '@mice-ai/cordis'
import productAnalyticsRemote from '@mice-ai/mice-client-product-analytics/remote'
export type {} from '@mice-ai/mice-client-product-analytics/remote'
import agentPresetsRemote from '@mice-ai/mice-agent-preset-registry/remote'
import userQuestionsRemote from '@mice-ai/mice-user-questions/remote'
import commandsRemote from '@mice-ai/mice-commands/remote'
import agentTeamsRemote from '@mice-ai/mice-agent-team/remote'
export type {} from '@mice-ai/mice-agent-team/remote'
import accountRemote from '@mice-ai/mice-compat-account/remote'
import settingsControllerRemote from '@mice-ai/mice-api-settings-controller/remote'
import officeKitRemote from '@mice-ai/mice-office-kit/remote'
import goalsRemote from '@mice-ai/mice-goal/remote'
import scheduleRemote from '@mice-ai/mice-schedule/remote'
import llmRemote from '@mice-ai/mice-llm/remote'
import dynamicRemote from '@mice-ai/mice-cordis-host-runner/remote'
import pluginManagerRemote from '@mice-ai/mice-plugin-manager/remote'
import mcpManagerRemote from '@mice-ai/mice-mcp-manager/remote'
import toolResultsRemote from '@mice-ai/mice-client-ui-trajectory/remote'
import pluginRegistryProbeRemote from '@mice-ai/mice-client-ui-plugin-manager/remote'
import connectorAccountsRemote from '@mice-ai/mice-client-ui-connector-account/remote'
import pluginMarketRemote from '@mice-ai/mice-plugin-market/remote'
import actionCardsRemote from '@mice-ai/mice-action-cards/remote'
import pluginRecommendationsRemote from '@mice-ai/mice-plugin-recommendations/remote'
import pluginInventoryRemote from '@mice-ai/mice-host-plugin-inventory/remote'
import messageFeedbackRemote from '@mice-ai/mice-message-feedback/remote'
import permissionPresetsRemote from '@mice-ai/mice-permission-presets/remote'
import sessionFeedbackRemote from '@mice-ai/mice-command-feedback/remote'
import fileUploadsRemote from '@mice-ai/mice-client-file-upload/remote'
import fileReferencesRemote from '@mice-ai/mice-file-reference/remote'
import sessionReferencesRemote from '@mice-ai/mice-session-reference/remote'
import subagentsRemote from '@mice-ai/mice-subagent/remote'
import sessionStatusRemote from '@mice-ai/mice-client-ui-session-status/remote'
export type {} from '@mice-ai/mice-client-ui-session-status/remote'
import sessionRemote from '@mice-ai/mice-api-session-controller/remote'
import jobRemote from '@mice-ai/mice-api-job-controller/remote'
import workspaceRemote from '@mice-ai/mice-api-workspace-controller/remote'
import terminalRemote from '@mice-ai/mice-api-terminal-controller/remote'
import workspaceFilesRemote from '@mice-ai/mice-api-workspace-files/remote'
import webRemote from '@mice-ai/mice-web/remote'
import type { ClientRemote } from '@mice-ai/mice-api-gateway/client'

export type { ClientRemote } from '@mice-ai/mice-api-gateway/client'
export type {
  BundleDetail, BundleInfo, BundleRowInfo, ChangeResult, IncompatiblePlugin, InspectOptions, InstallBundleOptions, InstallSpecKind,
  ManagementError, PackageResult,
  PluginChange, PluginEntryId, PluginInfo, PluginInspectProblem, PluginInstallCancellation, PluginInstallFailureKind,
  PluginInstallLogChunk, PluginInstallProgress, PluginInstallRequestId, PluginRegistries, PluginSpecInspection,
  PluginUpdateProgress, PluginUpdateResult, PluginUpdateStep, PluginVersion, PluginVersionList, RegistryAttempt,
  ReadOnlyReason, Registry, RestartReason,
} from '@mice-ai/mice-plugin-manager/types'
export type { McpManagedServerStatus, McpManagedServerView } from '@mice-ai/mice-mcp-manager/types'
export type {} from '@mice-ai/mice-plugin-manager/remote'
export type {} from '@mice-ai/mice-mcp-manager/remote'
export type {} from '@mice-ai/mice-client-ui-plugin-manager/remote'
export type {} from '@mice-ai/mice-client-ui-connector-account/remote'
export type {} from '@mice-ai/mice-client-ui-trajectory/remote'
export type {} from '@mice-ai/mice-plugin-market/remote'
export type {} from '@mice-ai/mice-action-cards/remote'
export type {} from '@mice-ai/mice-plugin-recommendations/remote'
export type {
  MarketCompatibility, MarketIndexSummary, MarketInstallation, MarketInstallationStatus, MarketListingEntry, MarketListingVersion,
  MarketQuery, MarketSearchResult, MarketSort, PluginDetail, PluginDetailDocumentId, PluginDetailOrigin,
} from '@mice-ai/mice-plugin-market/types'
export type { PluginInventorySnapshot } from '@mice-ai/mice-host-plugin-inventory/types'
export type {} from '@mice-ai/mice-agent-preset-registry/remote'
export type {} from '@mice-ai/mice-user-questions/remote'
export type {} from '@mice-ai/mice-commands/remote'
export type {} from '@mice-ai/mice-web/remote'
export type {} from '@mice-ai/mice-api-settings-controller/remote'
export type {} from '@mice-ai/mice-compat-account/remote'
export type {} from '@mice-ai/mice-goal/remote'
export type {} from '@mice-ai/mice-schedule/remote'
export type {} from '@mice-ai/mice-office-kit/remote'
export type {} from '@mice-ai/mice-llm/remote'
export type {} from '@mice-ai/mice-host-plugin-inventory/remote'
export type {} from '@mice-ai/mice-message-feedback/remote'
export type {} from '@mice-ai/mice-permission-presets/remote'
export type {} from '@mice-ai/mice-command-feedback/remote'
export type {} from '@mice-ai/mice-client-file-upload/remote'
export type {} from '@mice-ai/mice-file-reference/remote'
export type {} from '@mice-ai/mice-session-reference/remote'
export type {} from '@mice-ai/mice-subagent/remote'
export type * from '@mice-ai/mice-subagent/client'
export type {} from '@mice-ai/mice-api-session-controller/remote'
export type * from '@mice-ai/mice-api-session-controller/types'
export type {} from '@mice-ai/mice-api-job-controller/remote'
export type * from '@mice-ai/mice-api-job-controller/types'
export type {} from '@mice-ai/mice-api-workspace-controller/remote'
export type * from '@mice-ai/mice-api-workspace-controller/types'
export type {} from '@mice-ai/mice-api-workspace-files/remote'
export type * from '@mice-ai/mice-api-workspace-files/types'
export type {} from '@mice-ai/mice-api-terminal-controller/remote'
export type * from '@mice-ai/mice-api-terminal-controller/types'
// The forwarded-event allowlist's selection seat: without it in the consumer's
// compilation face `TypertRemoteEvent` is `never` and every `$on` call fails.
export type { ApiRemoteForwardedEvent } from '../types.ts'
// The owner packages' client-safe `./types` exports supply the `Events`
// signatures `$on` hands to a listener, so a consumer reads the very
// declaration the Host emits rather than a flattened restatement of it.
export type {} from '@mice-ai/mice-commands/types'
export type {} from '@mice-ai/mice-web/types'
export type {} from '@mice-ai/mice-cordis-host-runner/types'
export type {} from '@mice-ai/mice-credentials/types'
export type {} from '@mice-ai/mice-llm/types'
export type {} from '@mice-ai/mice-agent-preset-registry/types'
export type {} from '@mice-ai/mice-permission-presets/types'
export type {} from '@mice-ai/mice-settings/types'
export type {} from '@mice-ai/mice-user-approval/types'
export type {} from '@mice-ai/mice-user-questions/types'
export type {} from '@mice-ai/mice-api-session-controller/types'

/**
 * The carrier's Client-facing types, re-exported so a business package names one
 * assembly package instead of both this facade and the Connection plugin. Type-only:
 * the carrier's runtime values stay behind their own module edge.
 */
export type {
  ConnectionHandle, ConnectionSinks, ContentBlock,
  MessageId,
  RpcId, RpcRequest, RpcResponse, RpcResult, SessionId,
  StreamChunk,
} from '@mice-ai/mice-client-connection/client'
export type {} from '@mice-ai/mice-api-gateway/client'
export type {} from '@mice-ai/mice-cordis-host-runner/remote'

// The payload vocabulary of the selected namespaces, re-exported so a Client
// contribution can name what it sends and receives without importing a Host
// package: this assembly is the one place both planes legitimately meet.
export type {
  ApprovalRequestId,
  CordisHalfState,
  CordisDynamicPackageId,
  CordisDynamicPluginId,
  CordisDynamicPluginRunId,
  CordisDynamicRunMode,
  CordisInspectMethodManifest,
  CordisInspectPlatform,
  CordisInspectProviderManifest,
  CordisInspectProviderView,
  CordisInspectQueryRequest,
  CordisInspectQueryResolution,
  CordisInspectQueryResolved,
  CordisInspectRequestId,
  CordisInspectResolveAck,
  CordisRunDiagnostic,
  CordisRunStatus,
  DynamicCordisClientSource,
  DynamicCordisHostHalfResult,
  DynamicCordisInventoryRow,
  DynamicCordisInvokeResult,
  DynamicCordisPackage,
  DynamicCordisRequestResolved,
  DynamicCordisResolveAck,
  DynamicCordisRetracted,
  DynamicCordisRunRequest,
  DynamicCordisRunResolution,
  DynamicCordisRunAttempt,
  DynamicCordisRunResponse,
  DynamicCordisStopResponse,
  DynamicCordisUndefineReceipt,
  RequestRunOutcome,
} from '@mice-ai/mice-cordis-host-runner/types'
// Credential state vocabulary for the credentials namespace (values never ride it).
export type { CredentialInfo } from '@mice-ai/mice-credentials/types'
// Redacted namespace vocabulary for the settings namespace (secrets never ride
// it). It travels with its seam, whose `./types` the Client face already reads.
export type {
  SettingsDescribeValue, SettingsNamespaceView, SettingsPathOpView, SettingsSecretView,
} from '@mice-ai/mice-settings/types'
// Provider registry and discovery vocabulary for the llm namespace.
export type {
  LlmConfigurableProvider, LlmDiscoveredModel,
  LlmModelDiscoveryRequest, LlmNativeAuth, LlmProviderInfo,
} from '@mice-ai/mice-llm/types'
// Reference-discovery result vocabulary for the fileReferences and
// sessionReferenceResolver namespaces.
export type { FileReferenceCandidate } from '@mice-ai/mice-file-reference/types'
export type { SessionReferenceMentionCandidate } from '@mice-ai/mice-session-reference/types'

// The Remote failure vocabulary, re-exported so business packages keep naming
// this assembly alone. Types only: a value export would make spec imports load
// this module's owner /remote artifacts; specs take RemoteError from
// mice-client-test-runtime instead.
export type {
  RemoteErrorCode, RemoteErrorDetailsMap, RemoteFailure, RemoteResult,
} from '@mice-ai/mice-typert-protocol'
export type { RemoteHostFacts } from '@mice-ai/mice-api-gateway/client'

declare module '@mice-ai/cordis' {
  interface Context {
    /** Generated Remote namespaces selected by this Client assembly. */
    remote: ClientRemote
  }
}

/** Required service: the typed Client Remote contribution mount. */
export const inject = ['remote']

/**
 * Mount the Host capabilities explicitly selected for this Client assembly.
 * @param ctx - Client Cordis root carrying the typed API service.
 * @returns disposer after every selected Remote namespace is ready.
 */
export async function apply(ctx: Context): Promise<() => Promise<void>> {
  const disposers: Array<() => Promise<void>> = []
  try {
    for (const contribution of [
      productAnalyticsRemote, agentPresetsRemote, commandsRemote, agentTeamsRemote, settingsControllerRemote, accountRemote,
      goalsRemote, llmRemote, dynamicRemote, scheduleRemote,
      pluginInventoryRemote, pluginManagerRemote, mcpManagerRemote, pluginMarketRemote, pluginRegistryProbeRemote,
      connectorAccountsRemote,
      toolResultsRemote,
      messageFeedbackRemote, sessionFeedbackRemote,
      fileUploadsRemote, fileReferencesRemote, sessionReferencesRemote,
      permissionPresetsRemote, subagentsRemote, sessionRemote, sessionStatusRemote, jobRemote,
      workspaceRemote, workspaceFilesRemote, terminalRemote,
      officeKitRemote, userQuestionsRemote, webRemote, actionCardsRemote, pluginRecommendationsRemote,
    ]) {
      disposers.push(await ctx.remote.$mount(contribution))
    }
  } catch (error) {
    for (const dispose of disposers.reverse()) await dispose()
    throw error
  }
  // Unwound in reverse mount order, so a namespace never outlives one mounted
  // after it.
  return async () => {
    for (const dispose of disposers.reverse()) await dispose()
  }
}
