/**
 * Connect Mice model route settings to `ctx.compatAuth` the way the route plugins do. It reimplements their
 * connection over the plugins' config resolvers, so `composition.spec.ts`, which boots the real route plugins through
 * the Loader, is what covers the production path.
 */
import type { Context } from '@mice-ai/cordis'
import type {} from '@mice-ai/mice-compat-auth'
import { launchEnvironmentOf } from '@mice-ai/mice-launch-environment'
import { Config as AccountConfig } from '@mice-ai/mice-llm-compat-account'
import { plainAccountOptions, resolveAccountOptions } from '@mice-ai/mice-llm-compat-account/src/config.ts'
import { Config as OfficialConfig } from '@mice-ai/mice-llm-compat-api-key'
import { plainOptions, resolveAdapterOptions } from '@mice-ai/mice-llm-compat-api-key/src/config.ts'

/** One model route row. */
export interface RouteRow {
  /** Provider id the route registers. */
  provider: 'compat-official' | 'compat-account'
  /** Route plugin config; the route package's own resolver turns it into the connected base URL and key reference. */
  config?: Record<string, unknown>
  /** Connect no deployment, as an adapter another package registers under this id does. Defaults to false. */
  withoutConnection?: boolean
  /** Value the route's settings throw instead of resolving. */
  throws?: unknown
  /** Base URL connected in place of the resolved one, as route settings naming an unparsable base would. */
  connectedBaseURL?: string
}

/**
 * Connect `routes` to the mounted `ctx.compatAuth`, each resolving its config per request as the route plugin does.
 * @param ctx - the root context, with the authentication service mounted.
 * @param routes - route rows, one per provider id.
 */
export function provideRoutes(ctx: Context, routes: readonly RouteRow[]): void {
  for (const route of routes) {
    if (route.withoutConnection === true) continue
    ctx.effect(() => ctx.compatAuth.connect(route.provider === 'compat-official' ? 'api-key' : 'account', route.provider, () => {
      if (route.throws !== undefined) throw route.throws
      const environment = launchEnvironmentOf(ctx)
      if (route.provider === 'compat-official') {
        const resolved = resolveAdapterOptions(plainOptions(OfficialConfig(route.config ?? {})), environment)
        return { baseURL: route.connectedBaseURL ?? resolved.baseURL, reference: resolved.apiKeyEnv, owner: 'llm-compat' }
      }
      const resolved = resolveAccountOptions(plainAccountOptions(AccountConfig(route.config ?? {})), environment)
      return { baseURL: route.connectedBaseURL ?? resolved.protocol.baseURL }
    }))
  }
}
