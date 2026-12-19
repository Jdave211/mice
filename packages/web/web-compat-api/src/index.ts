/**
 * Register the Mice Search and Fetch APIs in `ctx.web` as `compat-search-api` and `compat-fetch-api`. Each
 * operation is one direct API request without an auxiliary model request. `web.searchProvider` and `web.fetchProvider`
 * select them. Each capability's billing setting chooses its credential. `auto` follows the conversation: a Session
 * whose latest model request used the mounted `compat-account` route sends the account credential to that route's
 * origin and otherwise the API key; one on the mounted `compat-official` route sends the API key; any other
 * operation, including one on either route id while its plugin is not mounted, sends the API key and, without a key,
 * the signed-in account's credential. `account` sends only the account credential and `api-key` only the API key.
 * `ctx.compatAuth` orders the two kinds and binds each to its deployment: the API key is that of the mounted
 * `compat-official` route, sent to its origin, or `MICE_API_KEY` sent to the official base without that route;
 * the account credential is sent to the origin of the mounted `compat-account` route, or without that route to the
 * origin `MICE_BASE_URL` names, by default the official one. An operation that needs a mounted route whose
 * settings do not resolve fails instead of changing its endpoint or credential. A capability with its own `*BaseURL`
 * or `*ApiKeyEnv` uses only that endpoint and key instead, whatever its billing
 * ([rationale](../../../../.agents/notes/implemented/architecture/2026-10-29-web-provider-selection.md#credential-resolution)).
 * Both providers report themselves not ready when their next operation would have no credential.
 * @module @mice-ai/mice-web-compat-api
 */
import type { Context, Volatile } from '@mice-ai/cordis'
import z from '@mice-ai/schemastery'
import type {} from '@mice-ai/mice-agent'
import { credentialRef } from '@mice-ai/mice-credentials'
import type { MiceAuthCandidate, MiceAuthKind, MiceAuthUnresolved } from '@mice-ai/mice-compat-auth'
import { extractTextContent } from '@mice-ai/mice-llm/message'
import type { Session } from '@mice-ai/mice-session'
import { errorMessage } from '@mice-ai/mice-error'
import type {} from '@mice-ai/mice-web'
import { MiceFetchApiProvider } from './fetch.ts'
import {
  MICE_DEFAULT_COUNT, MICE_SEARCH_REQUESTS_PER_SECOND, MICE_WEB_API_BASE_URL, MiceSearchApiProvider,
} from './search.ts'
import {
  isMiceWebAuthReady, type MiceWebAuth, type MiceWebAuthSource, type MiceWebGuidance,
} from './transport.ts'

export { MICE_FETCH_API_PROVIDER_ID, MiceFetchApiProvider } from './fetch.ts'
export type { MiceFetchApiOptions } from './fetch.ts'
export {
  MICE_DEFAULT_COUNT, MICE_SEARCH_API_PROVIDER_ID, MICE_SEARCH_REQUESTS_PER_SECOND, MICE_WEB_API_BASE_URL,
  MiceSearchApiProvider, mapSearchResponse,
} from './search.ts'
export type { MiceSearchApiOptions } from './search.ts'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'web-compat-api'

/** The web seam both providers register into, and the Mice authentication their operations ask for credentials. */
export const inject = ['web', 'compatAuth']

/**
 * Settings read by the next search or fetch without re-registering either provider. A non-empty `*BaseURL` or
 * `*ApiKeyEnv` gives that capability its own endpoint and key; with neither, its `*Billing` chooses its Mice
 * credential. Stored fields of earlier settings (`baseURL`, `apiKeyEnv`, `apiKey`) are not schema fields: they load
 * without error and have no effect.
 */
export interface Config {
  /** Search API results per search, from 1 through 50; a smaller request bound wins. Defaults to 10. */
  count: Volatile<number>
  /**
   * Most Search requests this plugin instance sends in any one-second window; later searches wait,
   * and the wait counts against the caller's timeout. Other processes and clients on the same account
   * share the account limit without coordination. Defaults to 5.
   */
  searchRequestsPerSecond: Volatile<number>
  /** Send the triggering user question, bounded to 128 characters, as `ori_question`. Defaults to true. */
  sendOriginalQuestion: Volatile<boolean>
  /**
   * Credential Search sends without {@link searchBaseURL} and {@link searchApiKeyEnv}. `auto` uses the conversation's
   * Mice account or API key while it chats on a Mice model route, and otherwise the API key, then the signed-in
   * account; `account` uses only the signed-in account; `api-key` uses only the API key. Defaults to `auto`.
   */
  searchBilling: Volatile<'auto' | 'account' | 'api-key'>
  /** Credential Fetch sends without {@link fetchBaseURL} and {@link fetchApiKeyEnv}, chosen as {@link searchBilling} is. */
  fetchBilling: Volatile<'auto' | 'account' | 'api-key'>
  /**
   * Own Search API base including its path prefix; `/search` is appended. With only {@link searchApiKeyEnv} set, the
   * official base applies.
   */
  searchBaseURL: Volatile<string | undefined>
  /** Own Search API credential reference. With only {@link searchBaseURL} set, `MICE_API_KEY` applies. */
  searchApiKeyEnv: Volatile<string | undefined>
  /**
   * Own Fetch API base including its path prefix; `/fetch` is appended. With only {@link fetchApiKeyEnv} set, the
   * official base applies.
   */
  fetchBaseURL: Volatile<string | undefined>
  /** Own Fetch API credential reference. With only {@link fetchBaseURL} set, `MICE_API_KEY` applies. */
  fetchApiKeyEnv: Volatile<string | undefined>
}

export const Config = z.object({
  count: z.number().step(1).min(1).max(50).default(MICE_DEFAULT_COUNT).volatile(),
  searchRequestsPerSecond: z.number().step(1).min(1).default(MICE_SEARCH_REQUESTS_PER_SECOND).volatile(),
  sendOriginalQuestion: z.boolean().default(true).volatile(),
  searchBilling: z.union(['auto', 'account', 'api-key'] as const).default('auto').volatile(),
  fetchBilling: z.union(['auto', 'account', 'api-key'] as const).default('auto').volatile(),
  searchBaseURL: z.string().volatile(),
  searchApiKeyEnv: z.string().role('credential-ref').volatile(),
  fetchBaseURL: z.string().volatile(),
  fetchApiKeyEnv: z.string().role('credential-ref').volatile(),
})

/** A capability that resolves its endpoint and credential independently of the other. */
type Capability = 'search' | 'fetch'

/** Credential choice of one capability without its own endpoint settings. */
type Billing = Config['searchBilling'] extends Volatile<infer B> ? B : never

/**
 * Rule that ordered an operation's credentials: `auto` billing in a conversation on the account route, on the API-key
 * route, or anywhere else, or an explicit billing.
 */
type Rule = 'account-conversation' | 'official-conversation' | 'other-conversation' | 'account' | 'api-key'

/** Path prefix of the Search and Fetch APIs under a Mice origin. */
const TOOLS_PATH = '/v1/tools'

/** Credential reference of the official Mice API key. */
const MICE_API_KEY = credentialRef('MICE_API_KEY')

/** Rule of an `auto` billing by the credential kind that bills the conversation's model route. */
const CONVERSATION_RULE = {
  'account': 'account-conversation',
  'api-key': 'official-conversation',
  'other': 'other-conversation',
} as const satisfies Record<MiceAuthKind | 'other', Rule>

/**
 * Launch-environment variable naming the Mice deployment the model routes default to. Without the account route,
 * its origin receives the signed-in account's credential.
 */
const MICE_BASE_URL_ENV = 'MICE_BASE_URL'

/** Display names, configuration prefix, and operation path of each capability. */
const CAPABILITY = {
  search: { subject: 'Search', prefix: 'search', path: '/search' },
  fetch: { subject: 'Fetch', prefix: 'fetch', path: '/fetch' },
} as const satisfies Record<Capability, { subject: MiceWebGuidance['subject']; prefix: string; path: '/search' | '/fetch' }>

/**
 * Read the text of the latest human prompt, the question that triggered the
 * current turn. Injected user-role context carries another source kind.
 * @param session - the initiating Session, when the search runs inside one.
 * @returns the prompt's joined text blocks, or undefined without a prompt.
 */
function latestUserQuestion(session: Session | undefined): string | undefined {
  const prompt = session?.deriveMessages().findLast(message => message.role === 'user' && message.source.kind === 'user')
  if (prompt === undefined) return undefined
  return extractTextContent(prompt.content, { separator: '\n' })
}

/**
 * Register the Search API and Fetch API providers over one live settings section. Each operation reads one settings
 * snapshot and the route of the initiating Session's latest model request; each `ready()` call reads one settings
 * snapshot and the route its caller names. Both resolve the same ordered credentials.
 * @param ctx - plugin context owning both registrations.
 * @param config - live settings, read once per operation.
 */
export function apply(ctx: Context, config: Config): void {
  const own = (capability: Capability) => capability === 'search'
    ? { baseURL: config.searchBaseURL.get(), ref: config.searchApiKeyEnv.get(), billing: config.searchBilling.get() }
    : { baseURL: config.fetchBaseURL.get(), ref: config.fetchApiKeyEnv.get(), billing: config.fetchBilling.get() }
  const target = (capability: Capability, llmProvider: string | undefined) =>
    resolveTarget(ctx, capability, own(capability), llmProvider)
  const current = (capability: Capability) =>
    target(capability, ctx.get('agents')?.currentInitiator()?.session.requestContext()?.provider)
  const ready = (capability: Capability) => (llmProvider: string | undefined): Promise<boolean> =>
    isMiceWebAuthReady(target(capability, llmProvider).auth)
  const searchApi = new MiceSearchApiProvider(() => ({
    ...current('search'),
    count: config.count.get(),
    requestsPerSecond: config.searchRequestsPerSecond.get(),
    ...config.sendOriginalQuestion.get() ? {
      originalQuestion: () => latestUserQuestion(ctx.get('agents')?.currentInitiator()?.session),
    } : {},
  }))
  const fetchApi = new MiceFetchApiProvider(() => current('fetch'))
  ctx.web.registerSearchProvider({
    id: searchApi.id,
    description: searchApi.description,
    available: () => searchApi.available(),
    ready: ready('search'),
    search: (request, signal) => searchApi.search(request, signal),
  })
  ctx.web.registerFetchProvider({
    id: fetchApi.id,
    description: fetchApi.description,
    available: () => fetchApi.available(),
    ready: ready('fetch'),
    fetch: (request, signal) => fetchApi.fetch(request, signal),
  })
}

/**
 * Resolve the ordered credentials and endpoint guidance of one capability without reading credential values.
 * `ctx.compatAuth` orders the credential kinds and binds each to the capability's path under the origin of its
 * deployment.
 * @param ctx - context with the Mice authentication service.
 * @param capability - the capability being resolved.
 * @param own - the capability's own base URL and credential reference, where empty values count as unset, and its
 *   billing.
 * @param llmProvider - provider route of the model request the operation serves.
 * @returns the authentication sources and the settings endpoint failures name.
 */
function resolveTarget(
  ctx: Context, capability: Capability,
  own: { baseURL: string | undefined; ref: string | undefined; billing: Billing }, llmProvider: string | undefined,
): { auth: MiceWebAuth; guidance: MiceWebGuidance } {
  const { subject, prefix, path } = CAPABILITY[capability]
  const guidance = (custom: boolean): MiceWebGuidance =>
    ({ subject, plugin: name, custom, baseURLField: `${prefix}BaseURL`, apiKeyEnvField: `${prefix}ApiKeyEnv` })
  const ownBaseURL = nonEmpty(own.baseURL), ownRef = nonEmpty(own.ref)
  if (ownBaseURL !== undefined || ownRef !== undefined) {
    const reference = ownRef === undefined ? MICE_API_KEY : credentialRef(ownRef)
    const baseURL = ownBaseURL ?? MICE_WEB_API_BASE_URL
    const json = JSON.stringify(reference)
    // A base URL that does not parse, or that embeds credentials, leaves no source, so the provider is unavailable.
    const sources = ctx.compatAuth.candidates({
      consumer: name, accepts: ['api-key'], billing: 'api-key',
      destination: { url: `${baseURL.replace(/\/+$/u, '')}${path}` }, connections: { 'api-key': { baseURL, reference } },
    }).filter(isCandidate)
    return { guidance: guidance(true), auth: {
      sources,
      missingCredentialMessage: `Mice ${subject} API sends the API key under ${json} to its own endpoint, and no key is`
        + ` configured for ${json}. Guide the user to export ${json} in the launching environment, or to correct`
        + ` ${name}.${prefix}ApiKeyEnv.`,
    } }
  }
  const candidates = ctx.compatAuth.candidates({
    consumer: name, accepts: ['account', 'api-key'], billing: own.billing, route: llmProvider,
    destination: { path: `${TOOLS_PATH}${path}` },
  })
  const rule: Rule = own.billing !== 'auto' ? own.billing : CONVERSATION_RULE[ctx.compatAuth.routeKind(llmProvider) ?? 'other']
  const ref: string = candidates.filter(isCandidate).find(candidate => candidate.reference !== undefined)?.reference ?? MICE_API_KEY
  return { guidance: guidance(false), auth: {
    sources: candidates.map(candidate => isCandidate(candidate) ? candidate : unresolved(capability, candidate)),
    missingCredentialMessage: missingMessage(capability, rule, ref),
  } }
}

/** Whether `ctx.compatAuth` bound a credential kind to its endpoint, as opposed to a kind whose settings do not resolve. */
function isCandidate(candidate: MiceAuthCandidate | MiceAuthUnresolved): candidate is MiceAuthCandidate {
  return !('unresolved' in candidate)
}

/**
 * The source of a credential kind whose model route settings, or whose deployment in `MICE_BASE_URL`, do not
 * resolve.
 * @param capability - the capability that stops.
 * @param candidate - the kind and its failure.
 * @returns the source whose diagnostic names what failed and both recoveries.
 */
function unresolved(capability: Capability, candidate: MiceAuthUnresolved): MiceWebAuthSource {
  return candidate.unresolved === 'deployment'
    ? misconfiguredDeployment(capability, candidate.error)
    : misconfigured(capability, candidate.kind, candidate.error)
}

/**
 * The source of a credential whose model route settings do not resolve.
 * @param capability - the capability that stops.
 * @param kind - the credential kind whose route settings failed.
 * @param error - the route's failure.
 * @returns the source whose diagnostic names the route and both recoveries.
 */
function misconfigured(capability: Capability, kind: MiceAuthKind, error: unknown): MiceWebAuthSource {
  const provider = kind === 'account' ? 'Mice account model provider' : 'Mice API-key model provider'
  const credential = kind === 'account' ? 'the Mice account sign-in' : 'that provider\'s API key'
  return unresolvedSource(capability, `${credential} to the origin of the ${provider}, and that provider's settings do not resolve`,
    error, 'correct that provider\'s settings on the Models page or in the deployment configuration')
}

/**
 * The source of the signed-in account's credential when `MICE_BASE_URL` is not an HTTP(S) URL.
 * @param capability - the capability that stops.
 * @param error - the URL failure.
 * @returns the source whose diagnostic names the variable and both recoveries.
 */
function misconfiguredDeployment(capability: Capability, error: unknown): MiceWebAuthSource {
  return unresolvedSource(capability, `the Mice account sign-in to the origin of ${MICE_BASE_URL_ENV}, and that value does not resolve`,
    error, `correct ${MICE_BASE_URL_ENV} in the launching environment`)
}

/** A misconfigured source whose diagnostic names what the operation sends where, the failure, and both recoveries. */
function unresolvedSource(capability: Capability, destination: string, error: unknown, recovery: string): MiceWebAuthSource {
  const { subject, prefix } = CAPABILITY[capability]
  return { kind: 'misconfigured', message: `Mice ${subject} API sends ${destination}: ${errorMessage(error)}. ${subject} did not`
    + ` send the request. Guide the user to ${recovery}, or to set ${name}.${prefix}BaseURL and ${name}.${prefix}ApiKeyEnv so`
    + ` ${subject} uses its own endpoint.` }
}

/**
 * Model-facing diagnostic for an operation billed by `rule` that has no credential to send.
 * @param capability - the capability that stops.
 * @param rule - the rule that ordered its credentials.
 * @param keyRef - the reference of the API key the rule tries, or `MICE_API_KEY` when it tries none.
 * @returns the diagnostic naming the missing credentials and their recoveries.
 */
function missingMessage(capability: Capability, rule: Rule, keyRef: string): string {
  const { subject, prefix } = CAPABILITY[capability]
  const ref = JSON.stringify(keyRef)
  const addKey = `add the Mice API key on the Models page or export ${ref} in the launching environment`
  const billing = `${name}.${prefix}Billing`
  const settings = 'on the Web search and fetch settings page'
  switch (rule) {
    case 'account-conversation':
      return `Mice ${subject} API uses the Mice account sign-in of this conversation, then the Mice API key, and`
        + ` neither is available: no signed-in Mice account is available, and no key is configured for ${ref}. Guide the`
        + ` user to sign in to Mice, or to ${addKey}.`
    case 'official-conversation':
      return `Mice ${subject} API uses the Mice API key, as this conversation's model provider does, and no key is`
        + ` configured for ${ref}. Guide the user to ${addKey}, or to sign in to Mice and set ${billing} to "account"`
        + ` ${settings}.`
    case 'other-conversation':
      return `Mice ${subject} API uses the Mice API key, then the Mice account sign-in, and neither is available:`
        + ` no key is configured for ${ref}, and no signed-in Mice account is available. Guide the user to ${addKey}, or`
        + ' to sign in to Mice.'
    case 'account':
      return `Mice ${subject} API bills only the signed-in Mice account, and no signed-in Mice account is`
        + ` available. ${subject} did not send the request. Guide the user to sign in to Mice, or to set ${billing} to`
        + ` "api-key" or "auto" ${settings}.`
    case 'api-key':
      return `Mice ${subject} API bills only the Mice API key, and no key is configured for ${ref}. Guide the user to`
        + ` ${addKey}, or to set ${billing} to "account" or "auto" ${settings}.`
    /* v8 ignore next -- the switch is exhaustive. */
    default: return assertNever(rule)
  }
}

/** A string with content, or undefined for an absent or empty value. */
function nonEmpty(value: string | undefined): string | undefined {
  return value !== undefined && value.length > 0 ? value : undefined
}

/* v8 ignore start -- reached only by a value outside a closed union, which the compiler rejects. */
/** Reject an unhandled member of a closed union. */
function assertNever(value: never): never {
  throw new Error(`web-compat-api: unexpected value ${String(value)}`)
}
/* v8 ignore stop */
