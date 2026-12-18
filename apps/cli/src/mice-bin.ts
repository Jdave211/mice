#!/usr/bin/env node
/**
 * Public `mice` command-line entry: normalizes product arguments and then runs
 * the shared profile launcher in this installation's module tree.
 * @module @deepseek-ai/dsh/mice-bin
 */

/* v8 ignore file -- built-bin acceptance exercises this self-executing dispatch. */

import { pathToFileURL } from 'node:url'
import { realpathSync } from 'node:fs'
import { runCli } from './cli-run.ts'
import { applyMiceEnv, transformMiceArgs } from './mice-args.ts'

if (import.meta.main) {
  applyMiceEnv()
  const entry = process.platform === 'win32' ? pathToFileURL(realpathSync.native(import.meta.filename)).href : import.meta.url
  if (entry === import.meta.url) await runCli(undefined, transformMiceArgs(process.argv.slice(2)))
  else {
    const canonical = await import(entry) as typeof import('./mice-bin.ts')
    void canonical
    await runCli(undefined, transformMiceArgs(process.argv.slice(2)))
  }
}
