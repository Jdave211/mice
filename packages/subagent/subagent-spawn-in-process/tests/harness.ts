import { mountWorkingDirectoryFixture } from '../../subagent/tests/working-directory-fixture.ts'
import { join } from 'node:path'
import * as JsonlSessionPersistence from '@mice-ai/mice-session-persistence-jsonl'
import { Context } from '@mice-ai/cordis'
import type { Agent } from '@mice-ai/mice-agent'
import AgentLoop from '@mice-ai/mice-agent-loop'
import { mountAgentLoopTestDependencies } from '@mice-ai/mice-agent-loop-testkit'
import { LocalBashExecutor } from '@mice-ai/mice-bash-local'
import * as BashEnvPlugin from '@mice-ai/mice-shell-env'
import LocalSubprocessRuntime from '@mice-ai/mice-subprocess-local'
import * as ToolBash from '@mice-ai/mice-tool-bash'
import * as LlmMice from '@mice-ai/mice-llm-compat-api-key'
import SubagentRuntime from '@mice-ai/mice-subagent'
import * as Spawn from '../src/index.ts'
import MiceAuth from '@mice-ai/mice-compat-auth'
import * as ToolSubagent from '@mice-ai/mice-tool-subagent'

/**
 * Shared harness for the spawn-backend e2e: the full real stack (Mice
 * adapter + real bash tool + the subagent tool bound to the spawn backend), so
 * a real parent agent can delegate to a real in-process child that does real
 * work (writes a file). Lives outside the *.e2e.ts pattern so importing it never
 * re-registers another file's tests.
 */
export async function spawnHarness(workdir: string): Promise<Context> {
  const ctx = new Context()
  // This harness installs only the global default persona, so both parent and
  // spawned children render it. It stays neutral for both roles; the
  // delegation nudge lives in the e2e's user prompt and the subagent tool's
  // own description.
  await mountAgentLoopTestDependencies(ctx, {
    workingDirectory: true,
    systemPrompt: { personaPrefix: 'You are a coding agent. Report only when the requested work is done.' },
  })
  await ctx.plugin(AgentLoop, { agents: [] })
  await ctx.plugin(MiceAuth)
  await ctx.plugin(LlmMice)
  await ctx.plugin(LocalSubprocessRuntime)
  await ctx.plugin(BashEnvPlugin)
  await ctx.plugin(LocalBashExecutor, { cwd: workdir, timeoutMs: 30_000 })
  await ctx.plugin(ToolBash)
  await ctx.plugin(JsonlSessionPersistence, { root: join(workdir, '.sessions') })
  await mountWorkingDirectoryFixture(ctx)
  await ctx.plugin(SubagentRuntime)
  await ctx.plugin(Spawn, { providerName: 'spawn' })
  // The model-facing subagent tool, bound to the spawn backend.
  await ctx.plugin(ToolSubagent, { provider: 'spawn' })
  return ctx
}

export async function waitForIdle(ctx: Context, agent: Agent): Promise<void> {
  do {
    await agent.whenIdle()
  } while (await ctx.subagents.waitForTreeWork(agent))
}
