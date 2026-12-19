/**
 * Virtual root of the worker host's in-memory filesystem. Kept
 * in one module so the process shim, the path/os shims, and the VFS image
 * collector cannot drift apart.
 */

/** Virtual filesystem root; `process.cwd()` and every absolute path start here. */
export const MICE_ROOT = '/mice'

/** `$MICE_HOME`: durable-state directory inside the image. */
export const MICE_HOME = `${MICE_ROOT}/home`

/** Flat, symlink-free package tree resolved by the worker module loader. */
export const MICE_NODE_MODULES = `${MICE_ROOT}/node_modules`

/** Image configuration directory: the VFS manifest and the shipped agent presets. */
export const MICE_CONFIG = `${MICE_ROOT}/config`

/** Default (empty) workspace directory. */
export const MICE_WORKSPACE = `${MICE_ROOT}/workspace`

/** Temporary directory reported by `os.tmpdir()`. */
export const MICE_TMP = `${MICE_ROOT}/tmp`
