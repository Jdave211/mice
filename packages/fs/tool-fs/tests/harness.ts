import { Context } from '@mice-ai/cordis'
import WorkingDirectory from '@mice-ai/mice-working-directory'
import type { Agent } from '@mice-ai/mice-agent'
import AgentLoop from '@mice-ai/mice-agent-loop'
import { mountAgentLoopTestDependencies } from '@mice-ai/mice-agent-loop-testkit'
import LocalFileSystem from '@mice-ai/mice-fs-local'
import * as FsPolicy from '@mice-ai/mice-fs-observation-policy'
import * as ToolFs from '@mice-ai/mice-tool-fs'
import * as LlmMice from '@mice-ai/mice-llm-compat-api-key'
import MiceAuth from '@mice-ai/mice-compat-auth'

/**
 * Build the real fs-tool stack for with-key e2e tests. Agents have no session
 * cwd, so `fsCwd` is their workspace; `persona` configures the deployment prompt.
 * This helper lives outside the e2e glob so imports do not register tests.
 */
export async function fsHarness(fsCwd: string, persona = ''): Promise<Context> {
  const ctx = new Context()
  await mountAgentLoopTestDependencies(ctx, { systemPrompt: { personaPrefix: persona } })
  await ctx.plugin(AgentLoop, { agents: [] })
  await ctx.plugin(MiceAuth)
  await ctx.plugin(LlmMice)
  await ctx.plugin(LocalFileSystem, { cwd: fsCwd })
  await ctx.plugin(WorkingDirectory, { defaultDirectory: fsCwd })
  await ctx.plugin(FsPolicy)
  await ctx.plugin(ToolFs)
  return ctx
}

export function waitForIdle(ctx: Context, agent: Agent): Promise<void> {
  return new Promise((resolve) => {
    const dispose = ctx.on('agent/status', ({ agent: subject, status }) => {
      if (subject === agent && status === 'idle') {
        dispose()
        resolve()
      }
    })
  })
}
