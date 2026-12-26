/**
 * Native Ollama local model provider plugin. Registers one provider route
 * (default `local`) backed by the local Ollama HTTP API, discovers installed
 * models dynamically, and offers model-management helpers for the local
 * profile commands.
 * @module @mice-ai/mice-llm-ollama
 */

import { totalmem } from 'node:os'
import type { Context } from '@mice-ai/cordis'
import z from '@mice-ai/schemastery'
import type {} from '@mice-ai/mice-attachment'
import { resolveRetryPolicy, RetryPolicySchema } from '@mice-ai/mice-llm'
import type { RetryPolicyConfig } from '@mice-ai/mice-llm'
import type {} from '@mice-ai/mice-tools'
import type {} from '@mice-ai/mice-agent'
import { OllamaAdapter } from './adapter.ts'
import { normalizeOllamaBaseURL } from './client.ts'
import { deriveModelProfile } from './model-profile.ts'
import { pickInstalledModel } from './selection.ts'

export {
  OllamaClient,
  OllamaRequestError,
  normalizeOllamaBaseURL,
} from './client.ts'
export type { OllamaClientOptions } from './client.ts'
export {
  ensureOllamaServer,
  installOllama,
  isLoopbackOllamaBaseURL,
  isOllamaAutoInstallEnabled,
  isOllamaAutoStartEnabled,
  ollamaInstallCommand,
  ollamaServeEnvironment,
  resolveOllamaBinary,
} from './server.ts'
export type {
  EnsureOllamaServerOptions,
  InstallOllamaOptions,
  OllamaInstallCommand,
  OllamaInstallMethod,
  OllamaInstallResult,
  OllamaServerStatus,
} from './server.ts'
export type { OllamaModelTag, OllamaPullProgress, OllamaShow } from './client.ts'
export {
  diagnoseHuggingFaceSource,
  formatHuggingFaceBytes,
  formatHuggingFacePlan,
  installHuggingFaceModel,
  installHuggingFacePlan,
  isLinkLikeSource,
  parseHuggingFaceSource,
  planHuggingFaceModel,
  precheckHuggingFaceModel,
  probeHuggingFaceHardware,
  resolveHuggingFaceModel,
} from './huggingface.ts'
export { cleanupOrphanedOllamaBlobs } from './ollama-blobs.ts'
export type { OllamaBlobCleanupOptions, OllamaBlobCleanupResult } from './ollama-blobs.ts'
export type {
  HuggingFaceCompanionFile,
  HuggingFaceGgufFile,
  HuggingFaceHardware,
  HuggingFaceInstallOptions,
  HuggingFaceInstallPlan,
  HuggingFaceInstallResult,
  HuggingFaceModelRef,
  HuggingFaceModelResolution,
  HuggingFaceOllamaClient,
  HuggingFacePlanInstallOptions,
  HuggingFacePrecheck,
  HuggingFaceRamFit,
  HuggingFaceRequestOptions,
  HuggingFaceSourceFailure,
  HuggingFaceSpeedEstimate,
  HuggingFaceSpeedLevel,
  ParseHuggingFaceSourceOptions,
} from './huggingface.ts'
export { OllamaAdapter } from './adapter.ts'
export { deriveModelProfile } from './model-profile.ts'
export type { ModelCategory, ModelProfile, ModelProfileHardware, ModelSizeTier, ToolCallMode } from './model-profile.ts'
export type { OllamaAdapterOptions } from './adapter.ts'
export {
  pickInstalledModel,
  readLocalModelSelection,
  writeLocalModelSelection,
} from './selection.ts'
export type { LocalModelSelection } from './selection.ts'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'llm-ollama'

/** The LLM seam this provider registers into. */
export const inject = ['llm']

/** Plugin config; every field is optional. */
export interface Config {
  /** Provider route key. Defaults to `local`. */
  provider?: string
  /** Ollama root (without `/api`). Defaults to `$MICE_OLLAMA_URL`, then `$MICE_LOCAL_BASE_URL`, then `http://127.0.0.1:11434`. */
  baseURL?: string
  /** Fallback context window when `/api/show` reports none. Defaults to 32768. */
  contextWindow?: number
  /** Per-request output cap and model default. Defaults to 4096. */
  maxTokens?: number
  /** Request thinking output from models that support it; omission keeps Ollama's default. */
  think?: boolean
  /** Automatically start a loopback Ollama server when unreachable; defaults to `MICE_OLLAMA_AUTOSTART` or true. */
  autoStart?: boolean
  /** Automatically install Ollama when the executable is missing; defaults to `MICE_OLLAMA_AUTOINSTALL` or true. */
  autoInstall?: boolean
  /** Maximum tool calls executed per assistant response. Defaults to 1. */
  maxToolCallsPerStep?: number
  /** Ollama keep_alive duration sent with chat requests. Defaults to `15m`. */
  keepAlive?: string
  /** Provider-owned model-request retry policy; omission uses normal mode with five retries. */
  retryPolicy?: RetryPolicyConfig
}

export const Config: z<Config> = z.object({
  provider: z.string().default('local'),
  baseURL: z.string(),
  contextWindow: z.number().default(32768),
  maxTokens: z.number().default(4096),
  think: z.boolean(),
  autoStart: z.boolean().default(true),
  autoInstall: z.boolean(),
  maxToolCallsPerStep: z.number().default(1),
  keepAlive: z.string().default('15m'),
  retryPolicy: RetryPolicySchema,
})

function resolveBaseURL(configBaseURL: string | undefined): string {
  const raw = configBaseURL
    ?? process.env.MICE_OLLAMA_URL
    ?? process.env.MICE_LOCAL_BASE_URL
    ?? 'http://127.0.0.1:11434'
  return normalizeOllamaBaseURL(raw)
}

/** Register the native Ollama adapter route. */
export function apply(ctx: Context, config: Config): void {
  const provider = config.provider ?? 'local'
  if (provider.trim() === '') throw new Error('llm-ollama: provider must not be blank')
  const contextWindow = config.contextWindow ?? 32768
  const maxTokens = config.maxTokens ?? 4096
  if (!Number.isInteger(contextWindow) || contextWindow <= 0) {
    throw new Error('llm-ollama: contextWindow must be a positive integer')
  }
  if (!Number.isInteger(maxTokens) || maxTokens <= 0) {
    throw new Error('llm-ollama: maxTokens must be a positive integer')
  }
  const maxToolCallsPerStep = config.maxToolCallsPerStep ?? 1
  if (!Number.isInteger(maxToolCallsPerStep) || maxToolCallsPerStep < 1) {
    throw new Error('llm-ollama: maxToolCallsPerStep must be a positive integer')
  }
  const keepAlive = config.keepAlive ?? '15m'
  if (keepAlive.trim() === '') throw new Error('llm-ollama: keepAlive must not be blank')
  const retryPolicy = resolveRetryPolicy(config.retryPolicy, 'llm-ollama: retryPolicy')
  const attachments = ctx.get('attachments')
  const adapter = new OllamaAdapter({
    provider,
    baseURL: resolveBaseURL(config.baseURL),
    contextWindow,
    maxTokens,
    retryPolicy,
    ...(config.think === undefined ? {} : { think: config.think }),
    ...(config.autoStart === undefined ? {} : { autoStart: config.autoStart }),
    ...(config.autoInstall === undefined ? {} : { autoInstall: config.autoInstall }),
    maxToolCallsPerStep,
    keepAlive,
    ...(attachments === undefined ? {} : { attachments }),
  })
  ctx.llm.registerAdapter([provider], adapter)
  // Tool policy follows the derived model profile per agent; tiny/extractor
  // models lose shell/search/planning tools and non-vision models lose image reads.
  ctx.inject(['tools'], (child) => {
    child.effect(() => {
      const stop = child.on('agent/created', async ({ agent }) => {
        let selection = agent.model.current()
        if (selection?.provider === provider && selection.model.trim() === '') {
          const installed = pickInstalledModel(await adapter.listModels(provider))
          if (installed === undefined) {
            throw new Error('no local Ollama model is installed; run `mice models use qwen3.5:4b` to download and select one')
          }
          agent.model.select({ ...selection, model: installed })
          selection = agent.model.current()
        }
        if (selection?.provider !== provider) return
        let show: Awaited<ReturnType<typeof adapter.showMetadata>>
        try {
          show = await adapter.showMetadata(selection.model)
        } catch (_profileUnavailable) {
          // A missing model or endpoint surfaces on the first request; keep the tool surface unchanged.
          return
        }
        const profile = deriveModelProfile(selection.model, show, { ramGB: Math.round(totalmem() / (1024 ** 3)) }, {
          contextWindow,
          maxToolCallsPerStep,
          ...(config.think === undefined ? {} : { think: config.think }),
        })
        if (profile.deniedTools.length > 0) {
          const visible = agent.ctx.tools.getAll(agent).map(tool => tool.name)
          const deny = profile.deniedTools.filter(name => visible.includes(name))
          if (deny.length > 0) agent.ctx.tools.restrict({ deny })
        }
      })
      return () => { stop() }
    })
  })
}
