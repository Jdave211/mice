/**
 * `mice` argument normalization layered over the `dsh` profile launcher.
 * Plain invocations start the interactive local terminal agent; `run` and
 * `-p` keep one-shot headless execution; `models` is the local model manager;
 * named profiles and launcher flags stay available for advanced use.
 * @module @deepseek-ai/dsh/mice-args
 */

const PASSTHROUGH_PROFILES = new Set([
  'local', 'local-web', 'local-models', 'local-tui', 'headless', 'web', 'sdk', 'sdk-minimal', 'acp', 'plugin',
])

const LAUNCHER_FLAGS = new Set([
  '--profile', '--patch', '--from-default-profile', '--dump-config', '--dump-default-config', '--dump-config-schema',
])

/** Public Mice environment variable to legacy launcher variable mappings. */
const MICE_ENV_ALIASES: ReadonlyArray<readonly [string, string]> = [
  ['MICE_HOME', 'DSH_HOME'],
  ['MICE_MODEL', 'DSH_LOCAL_MODEL'],
  ['MICE_OLLAMA_URL', 'DSH_OLLAMA_URL'],
  ['MICE_LOCAL_BASE_URL', 'DSH_LOCAL_BASE_URL'],
  ['MICE_CONTEXT_WINDOW', 'DSH_LOCAL_CONTEXT_WINDOW'],
  ['MICE_SEARXNG_URL', 'DSH_SEARXNG_URL'],
  ['MICE_BING_URL', 'DSH_BING_URL'],
  ['MICE_MEMORY_DB', 'DSH_MICE_MEMORY_DB'],
  ['MICE_BROWSER_EXECUTABLE', 'DSH_BROWSER_EXECUTABLE'],
  ['MICE_OLLAMA_KEEP_ALIVE', 'DSH_OLLAMA_KEEP_ALIVE'],
  ['MICE_PERMISSION_MODE', 'DSH_PERMISSION_MODE'],
]

/**
 * Apply public Mice environment aliases to the internal launcher variables.
 * MICE_* takes precedence when both names are present; with neither MICE_HOME
 * nor DSH_HOME set, Mice defaults its home to `~/.mice`.
 * @param env - process environment to update in place.
 * @param home - user home directory used for the default Mice home.
 */
export function applyMiceEnv(env: NodeJS.ProcessEnv = process.env, home: string = process.env.HOME ?? ''): void {
  for (const [miceName, legacyName] of MICE_ENV_ALIASES) {
    const value = env[miceName]
    if (value !== undefined && value !== '') env[legacyName] = value
  }
  if (env.MICE_LOCAL_MODEL !== undefined && env.MICE_LOCAL_MODEL !== '' && (env.MICE_MODEL === undefined || env.MICE_MODEL === '')) {
    env.DSH_LOCAL_MODEL = env.MICE_LOCAL_MODEL
  }
  const homeValue = env.MICE_HOME ?? env.DSH_HOME
  if (homeValue === undefined || homeValue === '') env.DSH_HOME = `${home}/.mice`
}

/**
 * Translate the user-facing `mice` command line into a `dsh` launcher argv.
 * @param argv - arguments after the `mice` command name.
 * @returns arguments for {@link runCli}.
 */
export function transformMiceArgs(argv: readonly string[]): string[] {
  const first = argv[0]
  if (first === undefined) return ['--profile', 'local-tui']
  if (first === 'run') {
    if (argv.length === 1) return ['--profile', 'local-tui']
    return ['--profile', 'local', '--trace', ...argv.slice(1)]
  }
  if (first === 'models') return ['local-models', ...argv.slice(1)]
  if (first === '-p' || first === '--print') return ['--profile', 'local', '--trace', ...argv.slice(1)]
  if (first === '--version' || first === '-V') return ['--version']
  if (PASSTHROUGH_PROFILES.has(first) || LAUNCHER_FLAGS.has(first)) return [...argv]
  return ['--profile', 'local-tui', ...argv]
}
