/**
 * Host plugin importing a Mice chat export (chat.mice.ai
 * `compat_data-*.zip`) uploaded by the browser as stored MICE Sessions in a
 * chosen Workspace. The upload is processed in memory and never written to disk.
 * @module @mice-ai/mice-compat-chat-import
 */

import { randomUUID } from 'node:crypto'
import type { Context } from '@mice-ai/cordis'
import Schema from '@mice-ai/schemastery'
import { principalOf, Remote, RemoteError, TypertRemoteService } from '@mice-ai/mice-typert-protocol'
import type {} from '@mice-ai/mice-agent'
import type {} from '@mice-ai/mice-attachment'
import type {} from '@mice-ai/mice-client-connection'
import type {} from '@mice-ai/mice-session-data'
import type {} from '@mice-ai/mice-session-persistence'
import type {} from '@mice-ai/mice-workspace'
import type { WorkspaceId } from '@mice-ai/mice-workspace/types'
import { importMiceChatExport } from './importer.ts'
import { UPLOAD_PATH } from './protocol.ts'
import { createUploadRoute } from './upload.ts'
import type { ImportClaim } from './upload.ts'
import type { MiceChatImportLimits } from './types.ts'

export { ExportEntryError, ExportSourceError } from './archive.ts'
export { ExportConversationError } from './conversation.ts'
export type { ExportArchive } from './archive.ts'
export type { ConvertConversationOptions, ConvertedConversation } from './conversation.ts'
export type { MiceChatImportDependencies, MiceChatImportRequest, MiceChatImportWorkspace } from './importer.ts'
export type { ImportClaim, UploadRouteHandler } from './upload.ts'
export type {
  MiceChatImportFailureReason, MiceChatImportLimits, MiceChatImportLine, MiceChatImportResponse, MiceChatImportResult,
  MiceChatImportSkip,
} from './types.ts'

/** Deployment limits of the importer. */
export interface Config {
  /** Most Sessions one import writes, choosing the conversations the export index lists as most recently updated. */
  maxSessions: number
  /** Largest export archive, in bytes, one upload may carry; the whole archive is held in memory while it is imported. */
  maxUploadBytes: number
  /** Largest declared uncompressed size, in bytes, of one archive entry; larger entries are not decompressed. */
  maxEntryBytes: number
  /** Largest UTF-8 size, in bytes, of an imported title, matching the session-title service's limit of the composition. */
  maxTitleBytes: number
}

declare module '@mice-ai/cordis' {
  interface Context {
    /** Upload route and Remote limits of the Mice chat export importer. */
    compatChatImport: MiceChatImportService
  }
}

/** Serves the owner-only export upload route and the limits the browser checks first. */
export default class MiceChatImportService extends TypertRemoteService {
  static inject = ['typert', 'connection', 'agents', 'sessionData', 'sessionPersistence', 'workspaceRegistry']
  static Config: Schema<Config> = Schema.object({
    maxSessions: Schema.natural().min(1).default(1000)
      .description('Most Sessions one import writes, choosing the conversations the export index lists as most recently updated.'),
    maxUploadBytes: Schema.natural().min(1).default(512 * 1024 * 1024)
      .description('Largest export archive, in bytes, one upload may carry; the whole archive is held in memory while it is imported.'),
    maxEntryBytes: Schema.natural().min(1).default(256 * 1024 * 1024)
      .description('Largest declared uncompressed size, in bytes, of one archive entry; larger entries are not decompressed.'),
    maxTitleBytes: Schema.natural().min(1).default(80)
      .description('Largest UTF-8 size, in bytes, of an imported title; keep it equal to the session-title maxTitleBytes.'),
  })

  /** The running import, which owns the single import slot. */
  private active: { readonly controller: AbortController; readonly settled: Promise<void> } | undefined

  constructor(ctx: Context, private readonly config: Config) {
    super(ctx, 'compatChatImport', { namespace: 'compatChatImport' })
    const route = createUploadRoute({
      maxUploadBytes: config.maxUploadBytes,
      claim: () => this.claim(),
      // The registry lookup validates the wire id; an unknown id answers undefined.
      workspace: id => ctx.workspaceRegistry.get(id as WorkspaceId),
      import: (archive, workspace, onProgress, signal) => importMiceChatExport({
        sessionData: ctx.sessionData,
        agents: ctx.agents,
        attachments: ctx.get('attachments'),
        workspaceRegistered: id => ctx.workspaceRegistry.get(id as WorkspaceId) !== undefined,
        createId: () => randomUUID(),
        warn: (message) => { ctx.logger.warn(message) },
      }, {
        archive,
        workspace,
        limits: { maxSessions: config.maxSessions, maxEntryBytes: config.maxEntryBytes, maxTitleBytes: config.maxTitleBytes },
        onProgress,
      }, signal),
      failed: (error) => { ctx.logger.error('compat-chat-import: import failed', error) },
    })
    ctx.effect(
      () => ctx.connection.fetch.register({ path: UPLOAD_PATH, methods: ['POST'], requestBody: 'streaming', fetch: route }),
      'compat-chat-import: upload route',
    )
    ctx.effect(() => async () => {
      // Unloading cancels the running import and completes only after it stops writing.
      this.active?.controller.abort()
      await this.active?.settled
    }, 'compat-chat-import: running import')
  }

  /**
   * Report the limits the browser checks before uploading. Only the owner may
   * import, so every other principal is refused.
   * @param signal - Client cancellation or Remote withdrawal.
   * @returns the largest accepted archive size.
   * @throws {RemoteError} `compatChatImport/owner-only` for a caller that is not the owner.
   */
  @Remote
  limits(signal: AbortSignal): MiceChatImportLimits {
    signal.throwIfAborted()
    if (principalOf(this.ctx.invocation) !== undefined) {
      throw new RemoteError('compatChatImport/owner-only', 'only the owner may import Mice chat exports', {})
    }
    return { maxUploadBytes: this.config.maxUploadBytes }
  }

  private claim(): ImportClaim | undefined {
    if (this.active !== undefined) return undefined
    const controller = new AbortController()
    const { promise: settled, resolve: settle } = Promise.withResolvers<void>()
    this.active = { controller, settled }
    return {
      signal: controller.signal,
      release: () => {
        this.active = undefined
        settle()
      },
    }
  }
}
