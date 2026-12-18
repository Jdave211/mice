#!/usr/bin/env node
/**
 * Command-line entry for dsh.
 * @module @deepseek-ai/dsh/bin
 */

/* v8 ignore file -- built-bin acceptance exercises this self-executing dispatch. */

import { runCli } from './cli-run.ts'

export { runCli } from './cli-run.ts'
export type { RunCliOptions } from './cli-run.ts'

if (import.meta.main) {
  await runCli()
}
