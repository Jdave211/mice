/** Mice Files API identifiers. @module mice-llm-compat/file-id */

import type { Branded } from '@mice-ai/mice-brand'

/** Opaque identifier returned by the Mice Files API. */
export type MiceFileId = Branded<'MiceFileId'>

/**
 * Brand a provider-returned file identifier after wire validation.
 * @param id - non-empty Files API identifier.
 * @returns the same string with its provider identity attached at type level.
 */
export function MiceFileId(id: string): MiceFileId {
  return id as MiceFileId
}

/** Non-secret digest identifying one endpoint and API-key file namespace. */
export type MiceFileScope = Branded<'MiceFileScope'>

/**
 * Brand a locally derived namespace digest.
 * @param scope - SHA-256 digest of endpoint and API key.
 * @returns the same string with namespace identity attached at type level.
 */
export function MiceFileScope(scope: string): MiceFileScope {
  return scope as MiceFileScope
}
