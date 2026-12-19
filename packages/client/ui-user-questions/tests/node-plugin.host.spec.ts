import SessionProjectionRegistry from '@mice-ai/mice-session-projection'
import * as NativeToolRegistry from '@mice-ai/mice-tool-registry-native'
import { Context } from '@mice-ai/cordis'
import { MemorySessionDataService } from '@mice-ai/mice-agent-loop-testkit'
import { afterEach, describe, expect, it } from 'vitest'
import ToolRuntime from '@mice-ai/mice-tools'
import SystemPrompt from '@mice-ai/mice-system-prompt'
import UserQuestionService from '@mice-ai/mice-user-questions'
import { apply } from '../src/index.ts'

let ctx: Context | undefined

afterEach(async () => {
  await ctx?.fiber.dispose()
  ctx = undefined
})

describe('ui-user-questions node plugin', () => {
  it('mounts no model-facing tool', async () => {
    ctx = new Context()
    await ctx.plugin(MemorySessionDataService)
    await ctx.plugin(SessionProjectionRegistry)
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    await ctx.plugin(NativeToolRegistry)
    await ctx.plugin(UserQuestionService)

    await ctx.plugin({ apply }).await()

    // Host UI registration must leave each preset's model-facing tool list intact.
    expect(ctx.tools.get('ask_user_question')).toBeUndefined()
  })
})
