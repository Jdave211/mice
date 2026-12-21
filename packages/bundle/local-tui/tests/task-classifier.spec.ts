import { describe, expect, it } from 'vitest'
import { classifyTask } from '../src/task-classifier.ts'

describe('task classifier', () => {
  it('classifies a whole-codebase README request as complex synthesis with three subagents', () => {
    const result = classifyTask('read this whole codebase and write a solid readme summarizing what it is and how it works')
    expect(result).toMatchObject({
      category: 'codebase-understanding',
      difficulty: 'complex',
      delegation: 'required',
    })
    expect(result.score).toBeGreaterThanOrEqual(8)
    expect(result.plan).toMatchObject({
      count: 3,
      roles: ['investigate', 'review', 'investigate'],
    })
    expect(result.plan?.parentNote).toContain('README.md')
    expect(result.reason).toContain('whole-codebase scope')
    expect(result.reason).toContain('README/docs target')
  })

  it('classifies a project README request without whole-codebase wording as two subagents', () => {
    const result = classifyTask('what is this project about? create a readme file')
    expect(result).toMatchObject({
      category: 'codebase-understanding',
      difficulty: 'complex',
      delegation: 'required',
    })
    expect(result.plan).toMatchObject({
      count: 2,
      roles: ['investigate', 'review'],
    })
  })

  it('classifies broad codebase audits as complex and read-only', () => {
    const result = classifyTask('go deep into this codebase and find any issues with the code')
    expect(result).toMatchObject({
      category: 'codebase-audit',
      difficulty: 'complex',
      delegation: 'required',
    })
    expect(result.plan?.count).toBe(3)
    expect(result.plan?.roles).toEqual(['investigate', 'review', 'review'])
    expect(result.reason).toContain('explicit deep task')
  })

  it('classifies multi-angle research and parallel multi-part changes', () => {
    const research = classifyTask('research the latest Ollama tool-calling best practices and compare top options')
    expect(research).toMatchObject({
      category: 'multi-angle-research',
      difficulty: 'complex',
      delegation: 'recommended',
    })
    expect(research.plan).toMatchObject({ count: 2, roles: ['research', 'research'] })

    const parallel = classifyTask('implement feature A and feature B in parallel')
    expect(parallel).toMatchObject({
      category: 'multi-part-change',
      difficulty: 'complex',
      delegation: 'recommended',
    })
    expect(parallel.plan).toMatchObject({ count: 2, roles: ['investigate', 'implement'] })
  })

  it('leaves focused changes and simple questions undelegated', () => {
    expect(classifyTask('fix the parser bug')).toMatchObject({
      category: 'focused-change',
      difficulty: 'simple',
      delegation: 'none',
      plan: null,
    })
    expect(classifyTask('write README.md')).toMatchObject({
      category: 'focused-change',
      delegation: 'none',
      plan: null,
    })
    expect(classifyTask('what is this project about?')).toMatchObject({
      category: 'quick-question',
      difficulty: 'simple',
      delegation: 'none',
      plan: null,
    })
    expect(classifyTask('hello there')).toMatchObject({
      category: 'general',
      delegation: 'none',
      plan: null,
    })
  })

  it('classifies summarize/explain codebase requests as synthesis', () => {
    const result = classifyTask('summarize this repository')
    expect(result).toMatchObject({
      category: 'codebase-understanding',
      difficulty: 'complex',
      delegation: 'required',
    })
    expect(result.plan?.count).toBe(2)
  })
})
