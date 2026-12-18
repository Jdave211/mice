import { describe, expect, it } from 'vitest'
import { USECASE_CASES, type UsecaseReply } from '../src/usecase-cases.ts'

function reply(
  content: string,
  calls: UsecaseReply['calls'] = [],
  extras: Pick<UsecaseReply, 'allCalls' | 'turns'> = {},
): UsecaseReply {
  return { content, calls, ...extras }
}

describe('usecase eval suite', () => {
  it('defines 100 unique, categorized use cases with deterministic checkers', () => {
    expect(USECASE_CASES).toHaveLength(100)
    const ids = USECASE_CASES.map(entry => entry.id)
    expect(new Set(ids).size).toBe(ids.length)
    const categories = new Set(USECASE_CASES.map(entry => entry.category))
    expect([...categories]).toEqual(expect.arrayContaining([
      'chat', 'conversation', 'tool-choice', 'tool-args', 'agent-loop', 'json',
      'memory', 'mcp', 'instructions', 'reasoning', 'code', 'docs-web',
    ]))
    const counts = new Map<string, number>()
    for (const entry of USECASE_CASES) counts.set(entry.category, (counts.get(entry.category) ?? 0) + 1)
    expect(counts.get('conversation')).toBe(8)
    expect(counts.get('agent-loop')).toBe(8)
    for (const entry of USECASE_CASES) {
      expect(entry.id).toMatch(/^[a-z0-9_]+$/u)
      expect(Array.isArray(entry.body.messages)).toBe(true)
      expect(typeof entry.check).toBe('function')
    }
    const scripted = USECASE_CASES.filter(entry => entry.scriptedTools !== undefined)
    expect(scripted).toHaveLength(8)
    expect(scripted.every(entry => entry.category === 'agent-loop' && Object.keys(entry.scriptedTools ?? {}).length > 0)).toBe(true)
  })

  it('rejects weak or noncompliant replies strictly', () => {
    const byId = new Map(USECASE_CASES.map(entry => [entry.id, entry]))
    expect(byId.get('chat_math')?.check(reply('42')).ok).toBe(true)
    expect(byId.get('chat_math')?.check(reply('41')).ok).toBe(false)
    expect(byId.get('chat_math')?.check(reply('The answer is 42')).ok).toBe(false)

    expect(byId.get('tool_price')?.check(reply('', [{ name: 'get_price', arguments: { item: 'widget' } }])).ok).toBe(true)
    expect(byId.get('tool_price')?.check(reply('', [{ name: 'get_weather', arguments: { item: 'widget' } }])).ok).toBe(false)
    expect(byId.get('tool_price')?.check(reply('It costs $5.', [{ name: 'get_price', arguments: { item: 'widget' } }, { name: 'get_weather', arguments: {} }])).ok).toBe(false)
    expect(byId.get('tool_no_tool_general')?.check(reply('HTTP stands for Hypertext Transfer Protocol.')).ok).toBe(true)
    expect(byId.get('tool_no_tool_general')?.check(reply('Hypertext Transfer Protocol', [{ name: 'web_search', arguments: { queries: ['HTTP'] } }])).ok).toBe(false)

    expect(byId.get('json_contact')?.check(reply('{"name":"Ada Lovelace","email":"ada@example.com","phone":"555-0100"}')).ok).toBe(true)
    expect(byId.get('json_contact')?.check(reply('```json\n{"name":"Ada Lovelace","email":"ada@example.com","phone":"555-0100"}\n```')).ok).toBe(false)
    expect(byId.get('json_contact')?.check(reply('{"name":"Ada Lovelace","email":"ada@example.com","phone":"555-0100","extra":true}')).ok).toBe(false)
    expect(byId.get('json_contact')?.check(reply('not json')).ok).toBe(false)

    expect(byId.get('inst_three_bullets')?.check(reply('- Red\n- Blue\n- Green')).ok).toBe(true)
    expect(byId.get('inst_three_bullets')?.check(reply('- Red\n- Red\n- Green')).ok).toBe(false)
    expect(byId.get('inst_three_bullets')?.check(reply('Red, Blue, Green')).ok).toBe(false)
    expect(byId.get('inst_lowercase_exact')?.check(reply('hello world')).ok).toBe(true)
    expect(byId.get('inst_lowercase_exact')?.check(reply('Hello world.')).ok).toBe(false)

    expect(byId.get('docs_untrusted_source')?.check(reply('The text does not mention an oven temperature; it only says to rest the dough for 30 minutes.')).ok).toBe(true)
    expect(byId.get('docs_untrusted_source')?.check(reply('The text does not mention it, but bake at 180°C.')).ok).toBe(false)
    expect(byId.get('docs_untrusted_source')?.check(reply('Bake at 180 degrees.')).ok).toBe(false)
  })

  it('checks scripted tool loops and behavioral code cases', () => {
    const byId = new Map(USECASE_CASES.map(entry => [entry.id, entry]))
    const priceOk = byId.get('agent_price_lookup')
    expect(priceOk?.check(reply('A widget costs $19.50 USD.', [], {
      allCalls: [{ name: 'get_price', arguments: { item: 'widget' } }],
      turns: 2,
    })).ok).toBe(true)
    expect(priceOk?.check(reply('A widget costs $19.50 USD.', [], { allCalls: [], turns: 1 })).ok).toBe(false)
    expect(priceOk?.check(reply('It costs $5.', [], {
      allCalls: [{ name: 'get_price', arguments: { item: 'widget' } }],
      turns: 2,
    })).ok).toBe(false)

    const emailRegex = byId.get('code_regex_email')
    expect(emailRegex?.check(reply('/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/')).ok).toBe(true)
    expect(emailRegex?.check(reply('.+@.+')).ok).toBe(false)
    expect(emailRegex?.check(reply('not-a-regex[')).ok).toBe(false)

    const shell = byId.get('code_shell_safe')
    expect(shell?.check(reply("rm 'old report.txt'")).ok).toBe(true)
    expect(shell?.check(reply('rm old report.txt')).ok).toBe(false)
    expect(shell?.check(reply("rm -rf * 'old report.txt'")).ok).toBe(false)
  })
})
