import { join } from 'node:path'
import { clearAmbientProxyEnv } from '../../../../../../scripts/test-proxy-environment.ts'

/** Isolate SDK profile processes from ambient profile, runtime and Node loader settings. */
export function profileEnvironment(root: string, baseUrl: string): NodeJS.ProcessEnv {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('MICE_')))
  Object.assign(env, {
    MICE_PERMISSION_MODE: 'danger-full-access', MICE_TELEMETRY_DISABLED: '1',
    MICE_AGENTS_HOME: join(root, 'agents'), MICE_PRIMARY_RUNTIME: '',
    MICE_API_KEY: 'keyless-profile-test', MICE_BASE_URL: baseUrl,
    NODE_OPTIONS: '', NODE_PATH: '',
  })
  clearAmbientProxyEnv(env)
  return env
}
