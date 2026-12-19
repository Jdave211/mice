/**
 * `mice` argument normalization layered over the Mice profile launcher.
 * Plain invocations start the interactive local terminal agent; `run` and
 * `-p` keep one-shot headless execution; `models` is the local model manager;
 * named profiles and launcher flags stay available for advanced use.
 * @module @mice-ai/mice/mice-args
 */

const PASSTHROUGH_PROFILES = new Set([
  'local', 'local-web', 'local-models', 'local-tui', 'headless', 'web', 'sdk', 'sdk-minimal', 'acp', 'plugin',
])

const LAUNCHER_FLAGS = new Set([
  '--profile', '--patch', '--from-default-profile', '--dump-config', '--dump-default-config', '--dump-config-schema',
])

/**
 * Apply Mice environment aliases and defaults to the internal launcher variables.
 * `MICE_MODEL` overrides `MICE_LOCAL_MODEL` for one run, and with no `MICE_HOME`
 * Mice defaults its home to `~/.mice`.
 * @param env - process environment to update in place.
 * @param home - user home directory used for the default Mice home.
 */
export function applyMiceEnv(env: NodeJS.ProcessEnv = process.env, home: string = process.env.HOME ?? ''): void {
  if (env.MICE_MODEL !== undefined && env.MICE_MODEL !== '') env.MICE_LOCAL_MODEL = env.MICE_MODEL
  const homeValue = env.MICE_HOME
  if (homeValue === undefined || homeValue === '') env.MICE_HOME = `${home}/.mice`
}

/**
 * Translate the user-facing `mice` command line into the internal launcher argv.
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
