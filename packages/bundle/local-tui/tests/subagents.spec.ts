import { describe, expect, it, vi } from 'vitest'
import type { Agent } from '@mice-ai/mice-agent'
import { brandString } from '@mice-ai/mice-brand'
import type { SessionId } from '@mice-ai/mice-session'
import type { SubagentActivation, SubagentActivationSpec } from '@mice-ai/mice-subagent'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { RoleProcedureStore } from '../src/role-procedures.ts'
import { createSubagentsTool, ROLE_PROFILES, SUBAGENT_ROLES, type SubagentLauncher } from '../src/subagents.ts'

interface LauncherOptions {
  maxActiveSubagents?: number
  maxDepth?: number | undefined
  failAt?: number
}

function fakeLauncher(options: LauncherOptions = {}) {
  const specs: SubagentActivationSpec[] = []
  const disposers: Array<ReturnType<typeof vi.fn<() => Promise<void>>>> = []
  const launcher: SubagentLauncher = {
    maxActiveSubagents: options.maxActiveSubagents ?? 4,
    resolveMaxDepth: () => options.maxDepth,
    startActivation: async (spec) => {
      specs.push(spec)
      if (options.failAt === specs.length) throw new Error('child start failed')
      const dispose = vi.fn<() => Promise<void>>(async () => {})
      disposers.push(dispose)
      const activation: SubagentActivation = {
        childId: brandString<SessionId>(`child-${String(specs.length)}`),
        name: spec.name ?? `agent-${String(specs.length)}`,
        result: Promise.resolve({ output: [{ type: 'text', text: 'done' }], stopReason: 'completed' }),
        dispose,
      }
      return activation
    },
  }
  return { launcher, specs, disposers }
}

const parent = { id: brandString<SessionId>('parent-session') } as Agent

describe('Mice parallel subagents tool', () => {
  it('starts each task as a named parent-delivered spawn child with role guidance', async () => {
    const fake = fakeLauncher({ maxDepth: 1 })
    const tool = createSubagentsTool(fake.launcher)
    const controller = new AbortController()
    const result = await tool.execute!({
      tasks: [
        { role: 'investigate', task: '  Trace why the build fails  ', name: 'scout' },
        { role: 'research', task: 'Compare local model runtimes' },
        { role: 'implement', task: 'Fix the failing build' },
      ],
    }, { agent: parent, signal: controller.signal } as never)
    expect(String(result)).toContain('Started 3 subagents in parallel:')
    expect(String(result)).toContain('- scout (investigate)')
    expect(String(result)).toContain('- agent-2 (research)')
    expect(String(result)).toContain('- agent-3 (implement)')
    expect(fake.specs).toHaveLength(3)
    expect(fake.specs[0]).toMatchObject({
      provider: 'spawn',
      name: 'scout',
      parent,
      delivery: 'parent',
      maxDepth: 1,
      signal: controller.signal,
      label: 'Investigate: Trace why the build fails',
    })
    const firstPrompt = fake.specs[0]?.prompt[0]?.type === 'text' ? fake.specs[0].prompt[0].text : ''
    expect(firstPrompt).toContain('Role: investigate')
    expect(firstPrompt).toContain('Do not modify files.')
    expect(firstPrompt).toContain('Task (do this now):\nTrace why the build fails')
    expect(firstPrompt).toContain('Work autonomously without asking questions.')
    const secondPrompt = fake.specs[1]?.prompt[0]?.type === 'text' ? fake.specs[1].prompt[0].text : ''
    expect(secondPrompt).toContain('Role: research')
    expect(secondPrompt).toContain('web_search and web_fetch')
    expect(fake.specs[1]?.name).toBeUndefined()
  })

  it('validates task count, task text, and child names before starting anything', async () => {
    const fake = fakeLauncher({ maxActiveSubagents: 2 })
    const tool = createSubagentsTool(fake.launcher)
    const exec = { agent: parent, signal: new AbortController().signal } as never
    await expect(tool.execute!({ tasks: [] }, exec)).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await expect(tool.execute!({
      tasks: [{ role: 'general', task: 'a' }, { role: 'general', task: 'b' }, { role: 'general', task: 'c' }],
    }, exec)).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await expect(tool.execute!({ tasks: [{ role: 'general', task: '  ' }] }, exec)).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await expect(tool.execute!({ tasks: [{ role: 'general', task: 'x', name: 'Bad_Name' }] }, exec)).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await expect(tool.execute!({ tasks: [{ role: 'general', task: 'x', name: 'lead' }] }, exec)).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await expect(tool.execute!({
      tasks: [
        { role: 'general', task: 'a', name: 'worker' },
        { role: 'general', task: 'b', name: 'worker' },
      ],
    }, exec)).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await expect(tool.execute!({ tasks: [{ role: 'general', task: 'x' }] }, { signal: new AbortController().signal } as never))
      .rejects.toMatchObject({ code: 'TOOL_CONTEXT_UNAVAILABLE' })
    expect(fake.specs).toEqual([])
  })

  it('disposes already-started children if a later start fails', async () => {
    const fake = fakeLauncher({ failAt: 2 })
    const tool = createSubagentsTool(fake.launcher)
    await expect(tool.execute!({
      tasks: [
        { role: 'investigate', task: 'first' },
        { role: 'research', task: 'second' },
      ],
    }, { agent: parent, signal: new AbortController().signal } as never)).rejects.toThrow('child start failed')
    expect(fake.disposers).toHaveLength(1)
    expect(fake.disposers[0]).toHaveBeenCalledTimes(1)
  })

  it('renders one-task output and exposes concurrency metadata', async () => {
    const fake = fakeLauncher({ maxActiveSubagents: 1 })
    const tool = createSubagentsTool(fake.launcher)
    const exec = { agent: parent, signal: new AbortController().signal } as never
    const result = await tool.execute!({ tasks: [{ role: 'general', task: 'one task' }] }, exec)
    expect(String(result)).toContain('Started 1 subagent in parallel:')
    expect(tool.output.render({}, 'done')).toEqual([{ type: 'text', text: 'done' }])
    expect(tool.isConcurrencySafe?.({ tasks: [{ role: 'general', task: 'one task' }] })).toBe(true)
  })

  it('puts the task first and includes guidance for every role', async () => {
    const fake = fakeLauncher({ maxActiveSubagents: SUBAGENT_ROLES.length })
    const tool = createSubagentsTool(fake.launcher)
    await tool.execute!({
      tasks: SUBAGENT_ROLES.map(role => ({ role, task: `do ${role}` })),
    }, { agent: parent, signal: new AbortController().signal } as never)
    expect(fake.specs).toHaveLength(SUBAGENT_ROLES.length)
    for (const [index, spec] of fake.specs.entries()) {
      const role = SUBAGENT_ROLES[index]!
      const text = spec.prompt[0]?.type === 'text' ? spec.prompt[0].text : ''
      expect(text.startsWith(`Task (do this now):\ndo ${role}`)).toBe(true)
      expect(text).toContain(`Role: ${role}`)
      expect(text).toContain('Work autonomously without asking questions.')
      expect(text).toContain('Return your final result directly.')
    }
    const general = fake.specs[0]?.prompt[0]?.type === 'text' ? fake.specs[0].prompt[0].text : ''
    expect(general).toContain('answer directly without calling tools')
    const investigate = fake.specs[1]?.prompt[0]?.type === 'text' ? fake.specs[1].prompt[0].text : ''
    expect(investigate).toContain('Do not modify files.')
    const research = fake.specs[2]?.prompt[0]?.type === 'text' ? fake.specs[2].prompt[0].text : ''
    expect(research).toContain('web_search and web_fetch')
    const implement = fake.specs[3]?.prompt[0]?.type === 'text' ? fake.specs[3].prompt[0].text : ''
    expect(implement).toContain('minimal focused changes')
    const review = fake.specs[4]?.prompt[0]?.type === 'text' ? fake.specs[4].prompt[0].text : ''
    expect(review).toContain('prioritized findings')
  })

  it('applies role tool allowlists, explicit output contracts, and lazy role playbooks only to children', async () => {
    const root = await mkdtemp(join(tmpdir(), 'mice-subagents-proc-'))
    try {
      const store = new RoleProcedureStore(join(root, 'role-procedures.db'))
      const fake = fakeLauncher({ maxActiveSubagents: 2 })
      const tool = createSubagentsTool(fake.launcher, {
        procedures: store,
        knownToolNames: () => ['mcp__github__create_issue', 'custom_dynamic_tool'],
      })
      const result = await tool.execute!({
        tasks: [
          { role: 'investigate', task: 'Trace the build crash error from the parser stack trace' },
          { role: 'implement', task: 'Fix the parser bug and run tests' },
        ],
      }, { agent: parent, signal: new AbortController().signal } as never)
      expect(String(result)).toContain('Started 2 subagents in parallel:')
      const investigate = fake.specs[0]
      const implement = fake.specs[1]
      const investigatePrompt = investigate?.prompt[0]?.type === 'text' ? investigate.prompt[0].text : ''
      expect(investigatePrompt).toContain('Output contract:')
      expect(investigatePrompt).toContain('<role_playbooks>')
      expect(investigatePrompt).toContain('trace-error-root-cause')
      expect(investigatePrompt).toContain('When not to use:')
      expect(investigatePrompt).toContain('Repair on failure:')
      const investigateFilter = investigate?.toolFilter
      expect(investigateFilter?.deny).toContain('write')
      expect(investigateFilter?.deny).toContain('edit')
      expect(investigateFilter?.deny).toContain('bash')
      expect(investigateFilter?.deny).toContain('mcp__github__create_issue')
      expect(investigateFilter?.deny).toContain('custom_dynamic_tool')
      expect(investigateFilter?.deny).not.toContain('read')
      expect(investigateFilter?.deny).not.toContain('glob')
      const implementPrompt = implement?.prompt[0]?.type === 'text' ? implement.prompt[0].text : ''
      expect(implementPrompt).toContain('Output contract:')
      expect(implementPrompt).not.toContain('trace-error-root-cause')
      expect(implementPrompt).toContain('<role_playbooks>')
      const implementFilter = implement?.toolFilter
      expect(implementFilter?.deny).toContain('web_search')
      expect(implementFilter?.deny).toContain('mcp__github__create_issue')
      expect(implementFilter?.deny).not.toContain('write')
      expect(implementFilter?.deny).not.toContain('bash')
      expect(ROLE_PROFILES.review.allowedTools).not.toContain('bash')
      await new Promise(resolve => setTimeout(resolve, 0))
      const investigateRows = await store.list('investigate')
      expect(investigateRows.find(row => row.name === 'trace-error-root-cause')?.successCount).toBeGreaterThan(0)
      expect(investigateRows.find(row => row.name === 'trace-error-root-cause')?.failureCount).toBe(0)
      const implementRows = await store.list('implement')
      expect(implementRows.find(row => row.name === 'scoped-change-and-verify')?.successCount).toBeGreaterThan(0)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('exposes parallel roles, guidance, and a compact presence card', () => {
    const tool = createSubagentsTool(fakeLauncher().launcher)
    expect(tool.name).toBe('subagents')
    expect(SUBAGENT_ROLES).toEqual(['general', 'investigate', 'research', 'implement', 'review'])
    expect(tool.description).toContain('role "investigate"')
    expect(JSON.stringify(tool.guidance)).toContain('Use `subagents`')
    expect(JSON.stringify(tool.guidance)).toContain('completion notices')
    expect(tool.presentCall?.({ tasks: [{ role: 'research', task: 'x' }] })?.title).toBe('subagents (1)')
  })
})
