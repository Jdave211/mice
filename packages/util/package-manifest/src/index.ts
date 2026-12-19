/**
 * Public package manifest and plugin display types, with no runtime exports.
 * @module @mice-ai/mice-package-manifest
 */

export type {
  ClientModuleStylesheetDescriptor,
  ClientModuleStyleContext,
  ClientModuleMeta,
  ClientModuleMetaFactory,
  ClientAsyncRequireOptions,
  ClientBundleRequire,
  ClientModuleFactory,
  MiceClientModuleManifest,
} from './client-module.ts'

export type {
  MiceBundleManifest,
  MiceClientManifest,
  MiceEnginesManifest,
  MiceManifest,
  MicePackageManifest,
  MiceProfileManifest,
  LocalizedText,
  PluginLocalizedMeta,
} from './types.ts'
