/**
 * The local environment provider as a fixture plugin. A profile row finds a bare package name only through the mice
 * installation's dependency graph, which reaches `mice-environment` and `mice-tool-environment` through the Environment
 * bundle but not `mice-environment-local`; this file imports it from this package's development dependencies.
 */
export * from '@mice-ai/mice-environment-local'
