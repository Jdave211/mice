/** Provider-specific JSON, header, and contribution types for Mice request extensions. */

/** Lossless JSON value accepted by the Mice request body. */
export type MiceLlmApiJson =
  | null
  | boolean
  | number
  | string
  | MiceLlmApiJson[]
  | { [key: string]: MiceLlmApiJson }

/**
 * Merge-extensible table of top-level Mice request extension fields.
 * Contributor packages declaration-merge the field they own.
 */
export interface MiceLlmApiExtensionMap {}

/**
 * Merge-extensible table of Mice request headers and their values.
 * Contributor packages declaration-merge each `x-mice-` header they own.
 */
export interface MiceLlmApiHeaderMap {}

/** Request identity visible to header and field providers. */
export interface MiceLlmApiHeaderRequest {
  /** Session identity carried by the model request, when present. */
  readonly sessionId?: string
  /** Auxiliary request classification, when present. */
  readonly purpose?: string
}

/** Exact serialized request facts visible to extension providers. */
export interface MiceLlmApiExtensionRequest extends MiceLlmApiHeaderRequest {
  /** Parsed hostname of the outgoing Messages request. */
  readonly hostname: string
  /** Base Mice request body before extension fields are merged. */
  readonly body: Readonly<Record<string, MiceLlmApiJson>>
  /** Cancellation for request preparation; providers must stop promptly after abort. */
  readonly signal: AbortSignal
}

/** One prepared field value and its optional post-2xx commit. */
export interface PreparedMiceLlmApiExtension<T extends MiceLlmApiJson> {
  /** Detached value merged under the provider's registered field. */
  readonly value: T
  /** Commit state that depends on confirmed provider acceptance. */
  accept?(): void | Promise<void>
}

/** Provider registered under one key of {@link MiceLlmApiExtensionMap}. */
export interface MiceLlmApiExtensionProvider<T extends MiceLlmApiJson> {
  /**
   * Prepare one field for an exact serialized request.
   * @param request - immutable base request facts.
   * @returns the prepared field, or `undefined` when this request has no value for it.
   */
  prepare(
    request: MiceLlmApiExtensionRequest,
  ): PreparedMiceLlmApiExtension<T> | undefined | Promise<PreparedMiceLlmApiExtension<T> | undefined>
}

/** Provider registered under one key of {@link MiceLlmApiHeaderMap}. */
export interface MiceLlmApiHeaderProvider<T extends string> {
  /**
   * Compute this header synchronously for one model request.
   * @param request - request identity and auxiliary purpose.
   * @returns the header value, or `undefined` when this request has no value for it.
   */
  value(request: MiceLlmApiHeaderRequest): T | undefined
}

/** All fields prepared for one request plus their joint acceptance transaction. */
export interface PreparedMiceLlmApiExtensions {
  /** Detached top-level fields to merge into the base request. */
  readonly fields: Readonly<Partial<MiceLlmApiExtensionMap>>
  /**
   * Commit every captured provider after HTTP 2xx. Repeated calls join the same settlement.
   * @returns fulfillment after every commit succeeds.
   */
  accept(): Promise<void>
}
