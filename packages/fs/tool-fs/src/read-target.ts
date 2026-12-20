/**
 * Shared path resolution and regular-file validation for model-facing read tools.
 * @module @mice-ai/mice-tool-fs/src/read-target
 */

import type { Context } from '@mice-ai/cordis'
import { FsError } from '@mice-ai/mice-fs'
import type { FsInfo, FsTarget } from '@mice-ai/mice-fs'
import type { ToolExecution } from '@mice-ai/mice-tools'
import { resolveCallPath, type CallFiles } from './environment.ts'

/**
 * Resolve a model-supplied path, observe absence, and require a regular file.
 * @param ctx - the plugin context that emits observation events.
 * @param files - the files of the call's environment.
 * @param exec - the current tool execution, including the owning Agent and cancellation.
 * @param requestedPath - the raw path supplied to the tool.
 * @returns the resolved target and its single stat result.
 */
export async function resolveRegularReadTarget(
  ctx: Context,
  files: CallFiles,
  exec: ToolExecution,
  requestedPath: string,
): Promise<{ target: FsTarget; info: FsInfo }> {
  const target = await resolveCallPath(files, requestedPath)
  const info = await files.fs.stat(target, exec.signal)
  if (info === undefined) {
    ctx.emit('fs/observed', target, { kind: 'absent' }, exec)
    throw new FsError(`cannot read "${target.displayPath}": not found`, 'FS_NOT_FOUND')
  }
  if (info.type !== 'file') {
    throw new FsError(`cannot read "${target.displayPath}": not a regular file`, 'FS_NOT_REGULAR_FILE')
  }
  return { target, info }
}
