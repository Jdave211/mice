/**
 * Test-only client roster of the assembled viewer page.
 *
 * A served viewer page is the owner's own Web shell with the owner's client plugins; this roster is the
 * subset the viewer page specs need: the wire plugin, the Gateway, remote access, the Session/Workspace controllers,
 * Session status, the menu service, presentation plugins, and the Liveshare `./client` face, which mounts the viewer
 * surfaces when the carrier names a share. Every row is the package's own `/client` face registered as a module-table
 * factory. It must be imported only after {@link prepareViewerRemoteFaces} answered the generated
 * `/remote` faces these plugins import.
 *
 * @module @mice-ai/mice-experimental-liveshare/tests/viewer-page-roster
 */

import * as apiGateway from '@mice-ai/mice-api-gateway/client'
import * as apiRemoteAccess from '@mice-ai/mice-api-remote-access/client'
import * as apiRemotes from '@mice-ai/mice-api-remotes/client'
import * as apiSessionController from '@mice-ai/mice-api-session-controller/client'
import * as apiWorkspaceController from '@mice-ai/mice-api-workspace-controller/client'
import * as clientConnection from '@mice-ai/mice-client-connection/client'
import * as clientFileUpload from '@mice-ai/mice-client-file-upload/client'
import * as clientLocale from '@mice-ai/mice-client-locale/client'
import * as clientModules from '@mice-ai/mice-client-modules/client'
import * as clientResources from '@mice-ai/mice-client-resources/client'
import * as clientShortcuts from '@mice-ai/mice-client-shortcuts/client'
import * as uiAttachment from '@mice-ai/mice-client-ui-attachment/client'
import * as uiChat from '@mice-ai/mice-client-ui-chat/client'
import * as uiContextMenu from '@mice-ai/mice-client-ui-context-menu/client'
import * as uiConversation from '@mice-ai/mice-client-ui-conversation/client'
import * as uiDeliverables from '@mice-ai/mice-client-ui-deliverables/client'
import * as uiFileDrag from '@mice-ai/mice-client-ui-file-drag/client'
import * as uiLayout from '@mice-ai/mice-client-ui-layout/client'
import * as uiRenderer from '@mice-ai/mice-client-ui-renderer/client'
import * as uiResponsive from '@mice-ai/mice-client-ui-responsive/client'
import * as uiSession from '@mice-ai/mice-client-ui-session/client'
import * as uiSessionStatus from '@mice-ai/mice-client-ui-session-status/client'
import * as uiSettings from '@mice-ai/mice-client-ui-settings/client'
import * as uiSidebar from '@mice-ai/mice-client-ui-sidebar/client'
import * as uiSidebarRight from '@mice-ai/mice-client-ui-sidebar-right/client'
import * as uiTheme from '@mice-ai/mice-client-ui-theme/client'
import * as uiTool from '@mice-ai/mice-client-ui-tool/client'
import * as uiTrajectory from '@mice-ai/mice-client-ui-trajectory/client'
import * as uiWorkspace from '@mice-ai/mice-client-ui-workspace/client'
import * as typertRegistry from '@mice-ai/mice-typert-registry/client'
import * as liveshare from '../src/client/index.ts'

/** One module-table row: the entry id the Loader creates, and that plugin's client exports. */
export interface ViewerPageRosterRow {
  readonly id: string
  readonly exports: Readonly<Record<string, unknown>>
}

/** Entry id of the module-system bootstrap whose exports the facade hands to the module system. */
export const VIEWER_PAGE_BOOTSTRAP_ID = '@mice-ai/mice-client-modules'

/** The viewer page roster; Cordis composes these entries by service injection, so order is irrelevant. */
export const VIEWER_PAGE_ROSTER: readonly ViewerPageRosterRow[] = [
  { id: '@mice-ai/mice-typert-registry', exports: typertRegistry },
  { id: '@mice-ai/mice-experimental-liveshare', exports: liveshare },
  { id: VIEWER_PAGE_BOOTSTRAP_ID, exports: clientModules },
  { id: '@mice-ai/mice-client-connection', exports: clientConnection },
  { id: '@mice-ai/mice-api-gateway', exports: apiGateway },
  { id: '@mice-ai/mice-api-remote-access', exports: apiRemoteAccess },
  { id: '@mice-ai/mice-api-remotes', exports: apiRemotes },
  { id: '@mice-ai/mice-api-session-controller', exports: apiSessionController },
  { id: '@mice-ai/mice-api-workspace-controller', exports: apiWorkspaceController },
  { id: '@mice-ai/mice-client-file-upload', exports: clientFileUpload },
  { id: '@mice-ai/mice-client-locale', exports: clientLocale },
  { id: '@mice-ai/mice-client-resources', exports: clientResources },
  { id: '@mice-ai/mice-client-shortcuts', exports: clientShortcuts },
  { id: '@mice-ai/mice-client-ui-renderer', exports: uiRenderer },
  { id: '@mice-ai/mice-client-ui-theme', exports: uiTheme },
  { id: '@mice-ai/mice-client-ui-settings', exports: uiSettings },
  { id: '@mice-ai/mice-client-ui-layout', exports: uiLayout },
  { id: '@mice-ai/mice-client-ui-responsive', exports: uiResponsive },
  { id: '@mice-ai/mice-client-ui-session', exports: uiSession },
  { id: '@mice-ai/mice-client-ui-session-status', exports: uiSessionStatus },
  { id: '@mice-ai/mice-client-ui-sidebar', exports: uiSidebar },
  { id: '@mice-ai/mice-client-ui-conversation', exports: uiConversation },
  { id: '@mice-ai/mice-client-ui-chat', exports: uiChat },
  { id: '@mice-ai/mice-client-ui-context-menu', exports: uiContextMenu },
  { id: '@mice-ai/mice-client-ui-tool', exports: uiTool },
  { id: '@mice-ai/mice-client-ui-attachment', exports: uiAttachment },
  { id: '@mice-ai/mice-client-ui-file-drag', exports: uiFileDrag },
  { id: '@mice-ai/mice-client-ui-sidebar-right', exports: uiSidebarRight },
  { id: '@mice-ai/mice-client-ui-trajectory', exports: uiTrajectory },
  { id: '@mice-ai/mice-client-ui-deliverables', exports: uiDeliverables },
  { id: '@mice-ai/mice-client-ui-workspace', exports: uiWorkspace },
]
