/**
 * Host-native command execution and path-opening utilities.
 * @module @mice-ai/mice-native-command
 */

export { runNativeCommand } from './runner.ts'
export { isWsl } from './host-environment.ts'
export type { HostEnvironmentFacts } from './host-environment.ts'
export type { NativeCommandRunner } from './runner.ts'
export {
  canOpenNativePath,
  nativeFileManager,
  revealNativePath,
  openNativePath,
  openNativeAssociatedPath,
  openNativeTextFile,
  openNativeUrl,
} from './path-opener.ts'
export type {
  NativeFileManager,
  PathOpenerInternals,
  PathOpenerRunner,
} from './path-opener.ts'

export { nativeFileApplications, openNativeFileApplication } from './file-applications.ts'
export type { NativeFileApplication } from './types.ts'

export { desktopEntryFields, desktopDataDirectories, desktopApplicationIcon } from './desktop-entry.ts'

export {
  findSystemBrowserExecutable,
  playwrightChromiumInstallHint,
  resolveBrowserExecutable,
} from './browser-executable.ts'
export type {
  BrowserExecutableResolution,
  BrowserExecutableSource,
  ResolveBrowserExecutableOptions,
  SystemBrowserExecutableOptions,
} from './browser-executable.ts'
