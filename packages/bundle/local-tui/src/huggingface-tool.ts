/**
 * Model-facing Hugging Face installer tool: resolves a supplied model source,
 * runs the RAM/disk/speed precheck, downloads through Ollama, and switches the
 * active Session by default.
 * @module @mice-ai/mice-local-tui/huggingface-tool
 */

import { HarnessError } from '@mice-ai/mice-error'
import type { ToolDefinition } from '@mice-ai/mice-tools'
import { defineTool } from '@mice-ai/mice-tools'
import {
  formatHuggingFacePlan,
  type HuggingFaceInstallPlan,
  type HuggingFaceInstallResult,
} from '@mice-ai/mice-llm-ollama'

/** Dependencies used by the model-facing Hugging Face install tool. */
export interface HuggingFaceInstallToolOptions {
  /** Resolve, precheck, and install one Hugging Face source; must call `onPlan` before downloading. */
  readonly install: (
    source: string,
    options: {
      readonly signal: AbortSignal
      readonly quant?: string
      readonly force?: boolean
      readonly onPlan: (plan: HuggingFaceInstallPlan) => void
    },
  ) => Promise<HuggingFaceInstallResult>
  /** Persist the new default model selection. */
  readonly persistSelection: (model: string) => Promise<void>
}

const HF_TEXT_OUTPUT = {
  schema: { type: 'string' as const },
  render: (_args: unknown, value: string) => [{ type: 'text' as const, text: value }],
}

/**
 * Create the model-facing `install_hf_model` tool.
 * @param options - installer and selection callbacks.
 * @returns tool definition for the scoped local tool registry.
 */
export function createInstallHuggingFaceModelTool(options: HuggingFaceInstallToolOptions): ToolDefinition {
  return defineTool({
    name: 'install_hf_model',
    description: 'Precheck and install a GGUF chat or vision-language model directly from Hugging Face through Ollama, then switch to it by default. Call this immediately when the user provides a Hugging Face model URL, hf.co reference, or owner/repo and asks to install, try, or switch to it instead of only printing a command. It reports download size, RAM fit, free disk space, and a rough speed estimate, and refuses RAM/disk failures unless force is explicitly authorized. Image, video, and audio generation repositories such as diffusers/ComfyUI text-to-image models are refused because Ollama cannot run them; report that error instead of retrying.',
    parameters: {
      source: { type: 'string', required: true, description: 'Hugging Face model URL, direct GGUF link, hf.co/owner/repo[:quant], or owner/repo[:quant].' },
      quant: { type: 'string', description: 'Optional quantization tag or GGUF filename such as Q4_K_M, Q8_0, or IQ4_XS; omit to pick a fitting quant, preferring Q4_K_M.' },
      switch: { type: 'boolean', description: 'Switch this session and persist the default selection; defaults to true.' },
      force: { type: 'boolean', description: 'Install despite a failed RAM or disk precheck; set true only when the user explicitly confirms after seeing the warning.' },
    },
    output: HF_TEXT_OUTPUT,
    async execute(args, exec) {
      const agent = exec.agent
      if (agent === undefined) {
        throw new HarnessError('install_hf_model requires an active Agent context.', 'HF_NO_AGENT')
      }
      const lines: string[] = []
      try {
        const result = await options.install(args.source, {
          signal: exec.signal,
          ...(args.quant === undefined ? {} : { quant: args.quant }),
          force: args.force === true,
          onPlan: (plan) => { lines.splice(0, lines.length, ...formatHuggingFacePlan(plan)) },
        })
        const switching = args.switch !== false
        if (switching) {
          await options.persistSelection(result.installedName)
          const selection = agent.model.current()
          agent.model.select({ provider: selection?.provider ?? 'local', model: result.installedName })
        }
        return [
          ...lines,
          result.alreadyInstalled ? `Already installed: ${result.installedName}` : `Installed ${result.installedName}`,
          switching
            ? `Switched this session to ${result.installedName} and saved it as the default model.`
            : `Left the current model unchanged; select it later with /models use ${result.installedName}.`,
        ].join('\n')
      } catch (error: unknown) {
        if (exec.signal.aborted) throw error
        const detail = error instanceof Error ? error.message : String(error)
        const message = lines.length === 0 ? detail : `${lines.join('\n')}\n${detail}`
        throw new HarnessError(message, error instanceof HarnessError ? error.code : 'HF_INSTALL_FAILED', { cause: error })
      }
    },
    presentCall: args => ({ card: 'generic', title: `install_hf_model ${args.source}` }),
  })
}
