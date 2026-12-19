/** Filesystem ownership for the Electron-managed desktop installation. */

import { join } from 'node:path'
import { resolveMiceHome } from '@mice-ai/mice-home-paths'

/** Stable desktop installation paths under the shared Harness home. */
export interface DesktopPaths {
  readonly profile: string
  readonly lock: string
}

/**
 * Resolve every Electron-owned path without changing the shared data roots.
 * @param miceHome - Harness home shared with npm-installed mice.
 * @returns immutable desktop path set.
 */
export function resolveDesktopPaths(miceHome: string = resolveMiceHome()): DesktopPaths {
  return {
    profile: join(miceHome, 'profiles', 'desktop'),
    lock: join(miceHome, 'profiles', 'desktop', 'lock'),
  }
}
