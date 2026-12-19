/** Browser half: the import action after New session and its Remote calls. */
import type { Context } from '@mice-ai/cordis'
import remote from '@mice-ai/mice-compat-chat-import/remote'
import { mountImport } from './mount.ts'
import type { MiceChatImportKey } from './locales.ts'

export { inject } from './mount.ts'
export type { MiceChatImportInjected, MiceChatImportOutcome, ImportSessionsActionProps } from './ImportSessions.tsx'
export type { MiceChatImportKey } from './locales.ts'

declare module '@mice-ai/mice-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Mice chat export import action and dialog copy. */
    compatChatImport: MiceChatImportKey
  }
}

/**
 * Mount the import action and its Remote methods.
 * @param ctx - browser plugin context.
 * @returns disposer joining UI and Remote withdrawal.
 */
export async function apply(ctx: Context): Promise<() => Promise<void>> {
  return await mountImport(ctx, remote)
}
