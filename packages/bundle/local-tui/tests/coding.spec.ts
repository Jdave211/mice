import { describe, expect, it } from 'vitest'
import { Context } from '@mice-ai/cordis'
import SkillRegistry from '@mice-ai/mice-skill'
import type { ToolDefinition } from '@mice-ai/mice-tools'
import * as Coding from '../src/coding.ts'
import {
  CODING_SKILL_DESCRIPTION,
  CODING_SKILL_NAME,
  codingSkillContent,
} from '../src/coding-skill.ts'

interface SectionDefinition {
  readonly name: string
  readonly order: number
  readonly text: string | (() => string)
  readonly retirement?: string
}

describe('Mice coding kit and skill', () => {
  it('keeps the bundled swe-coding skill concise and actionable', () => {
    expect(CODING_SKILL_NAME).toBe('swe-coding')
    expect(Math.ceil(CODING_SKILL_DESCRIPTION.length / 4)).toBeLessThanOrEqual(50)
    const content = codingSkillContent()
    expect(Math.ceil(content.length / 4)).toBeLessThanOrEqual(475)
    expect(content).toContain('Project profile')
    expect(content).toContain('repo_map')
    expect(content).toContain('go test ./pkg -run TestName')
    expect(content).toContain('python3 -m unittest path.test')
    expect(content).toContain('python3 -m pytest -q path::test')
    expect(content).toContain('cargo test name')
    expect(content).toContain('Never weaken existing tests')
    expect(content).toContain('job_output')
    expect(content).toContain('git diff --stat')
  })

  it('mounts repo_map, the playbook section, and the skill through the shared plugin', async () => {
    const ctx = new Context()
    try {
      await ctx.plugin(SkillRegistry)
      const tools: ToolDefinition[] = []
      const sections: SectionDefinition[] = []
      ctx.provide('tools', {
        register(tool: ToolDefinition) {
          tools.push(tool)
          return () => {}
        },
      } as never)
      ctx.provide('systemPrompt', {
        section(definition: SectionDefinition) {
          sections.push(definition)
          return () => {}
        },
        getSectionOrder() {
          return 100
        },
      } as never)
      const fiber = await ctx.plugin(Coding, { subagents: true })
      expect(Coding.name).toBe('local-coding')
      expect(tools.map(tool => tool.name)).toEqual(['repo_map'])
      expect(sections.map(section => section.name)).toEqual(['harness:small-model-playbook'])
      const playbook = sections[0]?.text
      expect(typeof playbook === 'function' ? playbook() : playbook).toContain('project check command')
      const skill = await ctx.skills.get(CODING_SKILL_NAME)
      expect(skill?.description).toBe(CODING_SKILL_DESCRIPTION)
      expect(skill?.source).toBe('bundled')
      expect(skill?.content).toContain('# SWE coding workflow')
      await fiber.dispose()
      expect(tools).toHaveLength(1)
      expect((await ctx.skills.list()).some(item => item.name === CODING_SKILL_NAME)).toBe(false)
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('honors the subagents flag and environment overrides', async () => {
    const previousTokens = process.env.MICE_REPO_MAP_TOKENS
    const previousInitial = process.env.MICE_INITIAL_REPO_MAP_TOKENS
    process.env.MICE_REPO_MAP_TOKENS = 'not-a-number'
    process.env.MICE_INITIAL_REPO_MAP_TOKENS = '50'
    const ctx = new Context()
    try {
      const tools: ToolDefinition[] = []
      ctx.provide('tools', { register(tool: ToolDefinition) { tools.push(tool); return () => {} } } as never)
      await ctx.plugin(Coding, { subagents: false })
      expect(tools).toHaveLength(1)
    } finally {
      if (previousTokens === undefined) delete process.env.MICE_REPO_MAP_TOKENS
      else process.env.MICE_REPO_MAP_TOKENS = previousTokens
      if (previousInitial === undefined) delete process.env.MICE_INITIAL_REPO_MAP_TOKENS
      else process.env.MICE_INITIAL_REPO_MAP_TOKENS = previousInitial
      await ctx.fiber.dispose()
    }
  })
})
