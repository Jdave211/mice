import { describe, expect, it, vi } from 'vitest'
import { Context } from '@mice-ai/cordis'
import type { Agent } from '@mice-ai/mice-agent'
import type { PostToolDecision } from '@mice-ai/mice-tools'
import { createUserMessage, type UserMessage } from '@mice-ai/mice-llm'
import { installActionGuard, promisedActionText } from '../src/action-guard.ts'

function assistantEvent(turn: number, text: string, toolCall = false): object {
  return {
    type: 'assistant/message',
    data: {
      turn,
      message: {
        role: 'assistant',
        content: [
          { type: 'text', text },
          ...(toolCall ? [{ type: 'tool-call', id: 'call-1', name: 'subagents', arguments: '{}' }] : []),
        ],
      },
    },
  }
}

async function emitStop(ctx: Context, agent: Agent, turn: number): Promise<void> {
  await ctx.serial('agent/turn-stopping', { agent, turn, signal: new AbortController().signal })
}

describe('promised-action guard', () => {
  it('recognizes announced actions while ignoring questions, waiting, and Let me know', () => {
    expect(promisedActionText("I'll start the two independent subagent tasks as requested.")).toContain('start the two independent')
    expect(promisedActionText('I understand what you want. I will execute that immediately.')).toContain('I will execute')
    expect(promisedActionText('Let me read the files now.')).toContain('Let me read')
    expect(promisedActionText('First, I will inspect the nested folders.')).toContain('inspect the nested')
    expect(promisedActionText('Should I open the project?')).toBeUndefined()
    expect(promisedActionText("I'll wait for their completion notices.")).toBeUndefined()
    expect(promisedActionText('Let me know if you need anything else.')).toBeUndefined()
    expect(promisedActionText('Here is the answer.')).toBeUndefined()
  })

  it('nudges once per turn when an action is promised without a tool call', async () => {
    const ctx = new Context()
    const dispose = installActionGuard(ctx)
    const events: object[] = [
      { type: 'step/start' },
      assistantEvent(1, "I'll start the subagents now."),
      { type: 'step/end' },
    ]
    const steer = vi.fn()
    const agent = { session: { snapshotEvents: () => events }, steer } as never
    await emitStop(ctx, agent, 1)
    expect(steer).toHaveBeenCalledTimes(1)
    const message = steer.mock.calls[0]?.[0] as { source: { kind: string }; content: Array<{ text?: string }> }
    expect(message.source.kind).toBe('mice-action-guard')
    expect(message.content[0]?.text).toContain('You announced an action but did not call a tool')

    await emitStop(ctx, agent, 1)
    expect(steer).toHaveBeenCalledTimes(1)

    events.push(assistantEvent(2, "I'll create the file now."))
    await emitStop(ctx, agent, 2)
    expect(steer).toHaveBeenCalledTimes(2)
    dispose()
    await ctx.fiber.dispose()
  })

  it('forces workspace inspection when a project question is answered without any tool call', async () => {
    const ctx = new Context()
    installActionGuard(ctx)
    const userEvent = (text: string, source = 'user'): object => ({
      type: 'user/message',
      data: { content: [{ type: 'text', text }], source: { kind: source } },
    })
    const turnStart = (turn: number): object => ({ type: 'turn/start', data: { turn } })
    const steer = vi.fn()
    const events: object[] = [
      turnStart(1),
      userEvent('please can you tell me what this project is about?'),
      assistantEvent(1, 'This project is the CFA certification preparation course.'),
    ]
    const agent = { session: { snapshotEvents: () => events }, steer } as never
    await emitStop(ctx, agent, 1)
    expect(steer).toHaveBeenCalledTimes(1)
    const message = steer.mock.calls[0]?.[0] as { source: { summary?: string }; content: Array<{ text?: string }> }
    expect(message.source.summary).toBe('workspace question answered without inspection')
    expect(message.content[0]?.text).toContain('inspect the actual files and nested folders')

    const toolUsed = [
      turnStart(2),
      userEvent('what is in the current folder?'),
      { type: 'tool/call', data: { turn: 2 } },
      assistantEvent(2, 'The folder contains README.md.'),
    ]
    const toolAgent = { session: { snapshotEvents: () => toolUsed }, steer } as never
    await emitStop(ctx, toolAgent, 2)
    expect(steer).toHaveBeenCalledTimes(1)

    const unrelated = [
      turnStart(3),
      userEvent('tell me about the weather', 'runtime-context'),
      userEvent('what is a good book?'),
      assistantEvent(3, 'Here is a recommendation.'),
    ]
    const chatAgent = { session: { snapshotEvents: () => unrelated }, steer } as never
    await emitStop(ctx, chatAgent, 3)
    expect(steer).toHaveBeenCalledTimes(1)

    const noPrompt = [
      userEvent('what is this project about?'),
      turnStart(4),
      assistantEvent(4, 'Probably finance.'),
    ]
    const noPromptAgent = { session: { snapshotEvents: () => noPrompt }, steer } as never
    await emitStop(ctx, noPromptAgent, 4)
    expect(steer).toHaveBeenCalledTimes(1)
    await ctx.fiber.dispose()
  })

  it('requires verification after code edits and acknowledges blocked operations', async () => {
    const ctx = new Context()
    installActionGuard(ctx)
    const userEvent = (text: string): object => ({
      type: 'user/message',
      data: { content: [{ type: 'text', text }], source: { kind: 'user' } },
    })
    const toolCall = (name: string, args: unknown, turn = 1): object => ({
      type: 'tool/call',
      data: { turn, step: 1, callId: 'c', name, arguments: JSON.stringify(args) },
    })
    const steer = vi.fn()
    const edited = [
      { type: 'turn/start', data: { turn: 1 } },
      userEvent('fix the parser bug'),
      toolCall('write', { file_path: 'src/parser.ts', content: 'x' }),
      assistantEvent(1, 'Fixed the parser bug.'),
    ]
    await emitStop(ctx, { session: { snapshotEvents: () => edited }, steer } as never, 1)
    expect(steer).toHaveBeenCalledTimes(1)
    expect((steer.mock.calls[0]?.[0] as { source: { summary?: string } }).source.summary).toBe('code edit without verification')
    expect((steer.mock.calls[0]?.[0] as { content: Array<{ text?: string }> }).content[0]?.text).toContain('edited code this turn')

    const verified = [
      { type: 'turn/start', data: { turn: 2 } },
      userEvent('fix the parser bug'),
      toolCall('edit', { file_path: 'src/parser.ts', old_string: 'a', new_string: 'b' }, 2),
      toolCall('bash', { command: 'pnpm test parser' }, 2),
      assistantEvent(2, 'Fixed and tested.'),
    ]
    await emitStop(ctx, { session: { snapshotEvents: () => verified }, steer } as never, 2)
    expect(steer).toHaveBeenCalledTimes(1)

    const markdownEdit = [
      { type: 'turn/start', data: { turn: 3 } },
      userEvent('update notes'),
      toolCall('edit', { file_path: 'README.md', old_string: 'a', new_string: 'b' }, 3),
      assistantEvent(3, 'Updated notes.'),
    ]
    await emitStop(ctx, { session: { snapshotEvents: () => markdownEdit }, steer } as never, 3)
    expect(steer).toHaveBeenCalledTimes(1)

    const blocked = [
      { type: 'turn/start', data: { turn: 4 } },
      userEvent('fix protected file'),
      toolCall('write', { file_path: 'config/app.json', content: '{}' }, 4),
      {
        type: 'tool/result',
        data: {
          error: { name: 'FsError', code: 'FS_PERMISSION_DENIED', reason: 'permission denied' },
          message: { toolCallId: 'c', isError: true, content: [{ type: 'text', text: 'permission denied writing config/app.json' }] },
        },
      },
      assistantEvent(4, 'Done.'),
    ]
    await emitStop(ctx, { session: { snapshotEvents: () => blocked }, steer } as never, 4)
    expect(steer).toHaveBeenCalledTimes(2)
    expect((steer.mock.calls[1]?.[0] as { source: { summary?: string } }).source.summary).toBe('blocked operation not reported')
    expect((steer.mock.calls[1]?.[0] as { content: Array<{ text?: string }> }).content[0]?.text).toContain('blocked by permissions')

    const explained = [...blocked.slice(0, 4), assistantEvent(4, 'The write was blocked by permission denied for config/app.json.')]
    await emitStop(ctx, { session: { snapshotEvents: () => explained }, steer } as never, 4)
    expect(steer).toHaveBeenCalledTimes(2)
    await ctx.fiber.dispose()
  })

  it('requires web verification for current facts and supplied URLs', async () => {
    const ctx = new Context()
    installActionGuard(ctx)
    const userEvent = (text: string): object => ({
      type: 'user/message',
      data: { content: [{ type: 'text', text }], source: { kind: 'user' } },
    })
    const webCall = (name: string, args: unknown, turn = 1): object => ({
      type: 'tool/call',
      data: { turn, step: 1, callId: 'w', name, arguments: JSON.stringify(args) },
    })
    const steer = vi.fn()
    const factQuestion = [
      { type: 'turn/start', data: { turn: 1 } },
      userEvent('What is the latest stable Node.js version?'),
      assistantEvent(1, 'Probably Node 22.'),
    ]
    await emitStop(ctx, { session: { snapshotEvents: () => factQuestion }, steer } as never, 1)
    expect(steer).toHaveBeenCalledTimes(1)
    expect((steer.mock.calls[0]?.[0] as { source: { summary?: string } }).source.summary).toBe('current facts or URL without web verification')
    expect((steer.mock.calls[0]?.[0] as { content: Array<{ text?: string }> }).content[0]?.text).toContain('Call web_search')

    const searched = [
      { type: 'turn/start', data: { turn: 2 } },
      userEvent('What is the latest stable Node.js version?'),
      webCall('web_search', { query: 'latest Node.js version' }, 2),
      assistantEvent(2, 'Node 24 is current [source](https://nodejs.org).'),
    ]
    await emitStop(ctx, { session: { snapshotEvents: () => searched }, steer } as never, 2)
    expect(steer).toHaveBeenCalledTimes(1)

    const urlQuestion = [
      { type: 'turn/start', data: { turn: 3 } },
      userEvent('Summarize https://example.com/report for me.'),
      assistantEvent(3, 'It is a report about something.'),
    ]
    await emitStop(ctx, { session: { snapshotEvents: () => urlQuestion }, steer } as never, 3)
    expect(steer).toHaveBeenCalledTimes(2)
    const fetched = [
      { type: 'turn/start', data: { turn: 4 } },
      userEvent('Summarize https://example.com/report for me.'),
      webCall('web_fetch', { url: 'https://example.com/report' }, 4),
      assistantEvent(4, 'Summary with URL https://example.com/report.'),
    ]
    await emitStop(ctx, { session: { snapshotEvents: () => fetched }, steer } as never, 4)
    expect(steer).toHaveBeenCalledTimes(2)
    const workspace = [
      { type: 'turn/start', data: { turn: 5 } },
      userEvent('What is the latest change in this project?'),
      webCall('grep', { query: 'latest' }, 5),
      assistantEvent(5, 'The latest change is in src/app.ts.'),
    ]
    await emitStop(ctx, { session: { snapshotEvents: () => workspace }, steer } as never, 5)
    expect(steer).toHaveBeenCalledTimes(2)
    await ctx.fiber.dispose()
  })

  it('proactively reminds root agents to use subagents for deep codebase work without naming them', async () => {
    const ctx = new Context()
    const dispose = installActionGuard(ctx)
    type Message = { source: { kind: string; summary?: string }; content: readonly { text?: string }[] }
    type Target = { session: { header: { origin?: string }; snapshotEvents: () => readonly never[] } }
    const makeAgent = (origin?: string): Target => ({
      session: {
        header: origin === undefined ? {} : { origin },
        snapshotEvents: () => [],
      },
    })
    const agent = makeAgent()
    const prompt = (text: string) => createUserMessage({
      content: [{ type: 'text', text }],
      source: { kind: 'user' },
    })
    const check = async (
      text: string,
      turn = 1,
      step = 1,
      target: Target = agent,
      origin?: string,
    ): Promise<{ messages: readonly Message[] }> => {
      if (origin !== undefined) target.session.header.origin = origin
      const messages = [prompt(text)]
      return await ctx.waterfall('agent/pre-step', {
        agent: target as never,
        messages,
        turn,
        step,
        signal: new AbortController().signal,
        modelSelection: { provider: 'local', model: 'qwen3.5:4b' },
      }, async () => ({ kind: 'enter' as const, messages })) as { messages: readonly Message[] }
    }
    const deep = await check('go deep into this codebase and find any issues with the code')
    expect(deep.messages).toHaveLength(2)
    expect(deep.messages[1]?.source.kind).toBe('mice-action-guard')
    expect(deep.messages[1]?.source.summary).toBe('deep task should use subagents')
    expect(deep.messages[1]?.content[0]?.text).toContain('do not modify workspace files')
    expect(await check('go deep into this codebase and find any issues with the code', 1, 1)).toMatchObject({ messages: [{ source: { kind: 'user' } }] })
    expect(await check('go deep into this codebase and find any issues with the code', 2, 1)).toMatchObject({ messages: [{ source: { kind: 'user' } }, { source: { summary: 'deep task should use subagents' } }] })
    expect(await check('go deep into this codebase and find any issues with the code', 3, 2)).toMatchObject({ messages: [{ source: { kind: 'user' } }] })
    expect(await check('hello there', 4, 1)).toMatchObject({ messages: [{ source: { kind: 'user' } }] })
    expect(await check('go deep into this codebase and find any issues with the code', 1, 1, makeAgent('subagent')))
      .toMatchObject({ messages: [{ source: { kind: 'user' } }] })
    dispose()
    await ctx.fiber.dispose()
  })

  it('classifies whole-codebase synthesis and emits count and role assignments', async () => {
    const ctx = new Context()
    const dispose = installActionGuard(ctx)
    type Message = { source: { kind: string; summary?: string }; content: readonly { text?: string }[] }
    type Target = { session: { header: { origin?: string }; snapshotEvents: () => readonly never[] } }
    const makeTarget = (): Target => ({ session: { header: {}, snapshotEvents: () => [] } })
    const prompt = (text: string) => createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } })
    const check = async (target: Target, text: string, turn = 1): Promise<readonly Message[]> => {
      const messages = [prompt(text)]
      const result = await ctx.waterfall('agent/pre-step', {
        agent: target as never,
        messages,
        turn,
        step: 1,
        signal: new AbortController().signal,
        modelSelection: { provider: 'local', model: 'qwen3.5:4b' },
      }, async () => ({ kind: 'enter' as const, messages })) as { messages: readonly Message[] }
      return result.messages
    }
    const whole = await check(makeTarget(), 'read this whole codebase and write a solid readme summarizing what it is and how it works')
    expect(whole).toHaveLength(2)
    const wholeReminder = whole[1]?.content[0]?.text ?? ''
    expect(whole[1]?.source.summary).toBe('deep task should use subagents')
    expect(wholeReminder).toContain('Task classified as codebase-understanding')
    expect(wholeReminder).toContain('complex; delegation required: 3 subagents')
    expect(wholeReminder).toContain('1) investigate')
    expect(wholeReminder).toContain('2) review')
    expect(wholeReminder).toContain('README.md')
    const readme = await check(makeTarget(), 'what is this project about? create a readme file')
    expect(readme).toHaveLength(2)
    const readmeReminder = readme[1]?.content[0]?.text ?? ''
    expect(readmeReminder).toContain('Task classified as codebase-understanding')
    expect(readmeReminder).toContain('delegation required: 2 subagents')
    expect(readmeReminder).toContain('1) investigate')
    expect(readmeReminder).toContain('2) review')
    expect(await check(makeTarget(), 'fix the parser bug')).toHaveLength(1)
    expect(await check(makeTarget(), 'hello there')).toHaveLength(1)

    const steer = vi.fn()
    const events = [
      { type: 'turn/start', data: { turn: 1 } },
      { type: 'user/message', data: { content: [{ type: 'text', text: 'what is this project about? create a readme file' }], source: { kind: 'user' } } },
      assistantEvent(1, 'The code looks mostly fine.'),
    ]
    await emitStop(ctx, { session: { snapshotEvents: () => events }, steer } as never, 1)
    expect(steer).toHaveBeenCalledTimes(1)
    const steered = steer.mock.calls[0]?.[0] as { source: { summary?: string }; content: Array<{ text?: string }> }
    expect(steered.source.summary).toBe('deep task should use subagents')
    expect(steered.content[0]?.text).toContain('Task classified as codebase-understanding')
    expect(steered.content[0]?.text).toContain('2 subagents')
    dispose()
    await ctx.fiber.dispose()
  })

  it('uses the turn-stopping fallback when a deep prompt skips subagents', async () => {
    const ctx = new Context()
    installActionGuard(ctx)
    const userEvent = (text: string): object => ({
      type: 'user/message',
      data: { content: [{ type: 'text', text }], source: { kind: 'user' } },
    })
    const steer = vi.fn()
    const events = [
      { type: 'turn/start', data: { turn: 1 } },
      userEvent('go deep into this codebase and explore for issues'),
      assistantEvent(1, 'The code looks mostly fine.'),
    ]
    await emitStop(ctx, { session: { snapshotEvents: () => events }, steer } as never, 1)
    expect(steer).toHaveBeenCalledTimes(1)
    expect((steer.mock.calls[0]?.[0] as { source: { summary?: string } }).source.summary).toBe('deep task should use subagents')
    const delegated = [
      { type: 'turn/start', data: { turn: 2 } },
      userEvent('go deep into this codebase and explore for issues'),
      { type: 'tool/call', data: { turn: 2, step: 1, callId: 's', name: 'subagents', arguments: '{}' } },
      assistantEvent(2, 'Launched two subagents.'),
    ]
    await emitStop(ctx, { session: { snapshotEvents: () => delegated }, steer } as never, 2)
    expect(steer).toHaveBeenCalledTimes(1)
    await ctx.fiber.dispose()
  })

  it('skips tool-call messages, missing assistant messages, and non-action endings', async () => {
    const ctx = new Context()
    installActionGuard(ctx)
    const steer = vi.fn()
    const toolAgent = {
      session: { snapshotEvents: () => [assistantEvent(1, "I'll call the tool.", true)] },
      steer,
    } as never
    await emitStop(ctx, toolAgent, 1)
    const emptyAgent = { session: { snapshotEvents: () => [{ type: 'step/end' }] }, steer } as never
    await emitStop(ctx, emptyAgent, 1)
    const waitAgent = {
      session: { snapshotEvents: () => [assistantEvent(1, "I'll wait for the workers.")] },
      steer,
    } as never
    await emitStop(ctx, waitAgent, 1)
    expect(steer).not.toHaveBeenCalled()
    await ctx.fiber.dispose()
  })
})

describe('visual verification guard', () => {
  const userEvent = (text: string, kind = 'user'): object => ({
    type: 'user/message',
    data: { content: [{ type: 'text', text }], source: { kind } },
  })
  const toolCall = (name: string, args: unknown, callId: string, turn = 1): object => ({
    type: 'tool/call',
    data: { turn, step: 1, callId, name, arguments: JSON.stringify(args) },
  })
  const toolResult = (callId: string, isError = false): object => ({
    type: 'tool/result',
    data: { message: { toolCallId: callId, isError, content: [{ type: 'text', text: isError ? 'failed' : 'ok' }] } },
  })
  const visualPrompt = 'convert the citadel pdf resume to a word document and retain the design, style, and fonts'

  it('nudges when a visual conversion finishes without rendering and inspecting the output', async () => {
    const ctx = new Context()
    installActionGuard(ctx)
    const steer = vi.fn()
    const events = [
      { type: 'turn/start', data: { turn: 1 } },
      userEvent(visualPrompt),
      toolCall('convert_document', { input: 'resume.pdf', output: 'resume.docx', format: 'docx' }, 'convert'),
      toolResult('convert'),
      assistantEvent(1, 'Converted resume.pdf to resume.docx and preserved the styling.'),
    ]
    await emitStop(ctx, { session: { snapshotEvents: () => events }, steer } as never, 1)
    expect(steer).toHaveBeenCalledTimes(1)
    const message = steer.mock.calls[0]?.[0] as { source: { summary?: string }; content: Array<{ text?: string }> }
    expect(message.source.summary).toBe('visual/design task without visual verification')
    expect(message.content[0]?.text).toContain('document_render')
    await ctx.fiber.dispose()
  })

  it('accepts a successful render after the last visual change but not before it', async () => {
    const ctx = new Context()
    installActionGuard(ctx)
    const steer = vi.fn()
    const renderBefore = [
      { type: 'turn/start', data: { turn: 1 } },
      userEvent(visualPrompt),
      toolCall('document_render', { input: 'resume.pdf', pages: [1] }, 'render'),
      toolResult('render'),
      toolCall('convert_document', { input: 'resume.pdf', output: 'resume.docx', format: 'docx' }, 'convert'),
      toolResult('convert'),
      assistantEvent(1, 'Converted and styling preserved.'),
    ]
    await emitStop(ctx, { session: { snapshotEvents: () => renderBefore }, steer } as never, 1)
    expect(steer).toHaveBeenCalledTimes(1)

    const renderAfter = [...renderBefore.slice(0, 5), toolCall('document_render', { input: 'resume.docx', pages: [1] }, 'render2'), toolResult('render2'), assistantEvent(1, 'Converted; inspected rendered page 1.')]
    const steerAfter = vi.fn()
    await emitStop(ctx, { session: { snapshotEvents: () => renderAfter }, steer: steerAfter } as never, 1)
    expect(steerAfter).not.toHaveBeenCalled()
    await ctx.fiber.dispose()
  })

  it('requires read_image after browser_screenshot and accepts an explicit visual limitation', async () => {
    const ctx = new Context()
    installActionGuard(ctx)
    const steer = vi.fn()
    const uiPrompt = 'redesign the landing page hero styling and verify it visually'
    const screenshotOnly = [
      { type: 'turn/start', data: { turn: 1 } },
      userEvent(uiPrompt),
      toolCall('edit', { file_path: 'src/App.tsx', old_string: 'a', new_string: 'b' }, 'edit'),
      toolResult('edit'),
      toolCall('bash', { command: 'pnpm test' }, 'check'),
      toolResult('check'),
      toolCall('browser_screenshot', {}, 'shot'),
      toolResult('shot'),
      assistantEvent(1, 'The hero styling looks verified.'),
    ]
    await emitStop(ctx, { session: { snapshotEvents: () => screenshotOnly }, steer } as never, 1)
    expect(steer).toHaveBeenCalledTimes(1)

    const inspected = [...screenshotOnly.slice(0, 9), toolCall('read_image', { file_path: 'shot.png' }, 'read'), toolResult('read'), assistantEvent(1, 'Inspected the screenshot.')]
    const steerInspected = vi.fn()
    await emitStop(ctx, { session: { snapshotEvents: () => inspected }, steer: steerInspected } as never, 1)
    expect(steerInspected).not.toHaveBeenCalled()

    const acknowledged = [
      { type: 'turn/start', data: { turn: 2 } },
      userEvent(uiPrompt),
      toolCall('edit', { file_path: 'src/App.tsx', old_string: 'a', new_string: 'b' }, 'edit2', 2),
      toolResult('edit2'),
      toolCall('bash', { command: 'pnpm test' }, 'check2', 2),
      toolResult('check2'),
      assistantEvent(2, 'Updated the hero styling, but I could not visually verify layout because no browser screenshot renderer was available.'),
    ]
    const steerAcknowledged = vi.fn()
    await emitStop(ctx, { session: { snapshotEvents: () => acknowledged }, steer: steerAcknowledged } as never, 2)
    expect(steerAcknowledged).not.toHaveBeenCalled()
    await ctx.fiber.dispose()
  })

  it('applies to delegated agent tasks and ignores non-visual code requests', async () => {
    const ctx = new Context()
    installActionGuard(ctx)
    const steer = vi.fn()
    const childTask = [
      { type: 'turn/start', data: { turn: 1 } },
      userEvent('make sure the converted resume docx keeps the same style as the source pdf', 'agent-message'),
      toolCall('convert_document', { input: 'resume.pdf', output: 'resume.docx', format: 'docx' }, 'child-convert'),
      toolResult('child-convert'),
      assistantEvent(1, 'The styling is preserved.'),
    ]
    await emitStop(ctx, { session: { snapshotEvents: () => childTask }, steer } as never, 1)
    expect(steer).toHaveBeenCalledTimes(1)
    const childWithRender = [...childTask.slice(0, 5), toolCall('document_render', { input: 'resume.docx', pages: [1] }, 'child-render'), toolResult('child-render'), assistantEvent(1, 'Inspected page 1.')]
    const steerChild = vi.fn()
    await emitStop(ctx, { session: { snapshotEvents: () => childWithRender }, steer: steerChild } as never, 1)
    expect(steerChild).not.toHaveBeenCalled()

    const code = [
      { type: 'turn/start', data: { turn: 2 } },
      userEvent('fix the code style issue in this parser function'),
      toolCall('edit', { file_path: 'src/parser.ts', old_string: 'a', new_string: 'b' }, 'code-edit', 2),
      toolResult('code-edit'),
      toolCall('bash', { command: 'pnpm test parser' }, 'code-test', 2),
      toolResult('code-test'),
      assistantEvent(2, 'Fixed the code style issue and ran tests.'),
    ]
    const steerCode = vi.fn()
    await emitStop(ctx, { session: { snapshotEvents: () => code }, steer: steerCode } as never, 2)
    expect(steerCode).not.toHaveBeenCalled()
    await ctx.fiber.dispose()
  })
})

describe('read-only and package-installation guards', () => {
  const userEvent = (text: string, kind: 'user' | 'agent-message' = 'user') => createUserMessage({
    content: [{ type: 'text', text }],
    source: kind === 'agent-message'
      ? { kind: 'agent-message', form: 'relay', senderSessionId: 'sender' as never }
      : { kind: 'user' },
  })
  type GuardMessage = { source: { kind: string; summary?: string }; content: readonly { text?: string }[] }
  const offer = async (
    ctx: Context, agent: Agent, messages: readonly UserMessage[], turn = 1, step = 1,
  ): Promise<{ messages: readonly GuardMessage[] }> => {
    const claimed = [...messages]
    const decision = await ctx.waterfall('agent/pre-step', {
      agent, messages: claimed, turn, step, signal: new AbortController().signal,
      modelSelection: { provider: 'local', model: 'qwen3.5:4b' },
    }, async () => ({ kind: 'enter' as const, messages: claimed }))
    if (decision.kind === 'reject') throw new Error('pre-step rejected')
    return { messages: decision.messages as readonly GuardMessage[] }
  }
  const preTool = async (ctx: Context, agent: Agent, name: string, args: unknown): Promise<{ kind: string; reason?: string }> => {
    return await ctx.waterfall('tools/pre-execute', {
      agent, name, arguments: args, signal: new AbortController().signal,
    } as never, async () => ({ kind: 'allow' as const }))
  }
  const makeAgent = (): Agent => ({
    session: { header: {}, snapshotEvents: () => [] },
  } as never)

  it('reminds and blocks mutations for informational prompts about resumes or files', async () => {
    const ctx = new Context()
    const dispose = installActionGuard(ctx)
    const agent = makeAgent()
    const prompt = 'web search with my suite of resumes, what do you think the chances are of me finding a ft job within 6-7 months'
    const offered = await offer(ctx, agent, [userEvent(prompt)])
    expect(offered.messages).toHaveLength(2)
    expect(offered.messages[1]?.source).toMatchObject({ kind: 'mice-action-guard', summary: 'read-only informational request' })
    expect(offered.messages[1]?.content[0]?.text).toContain('read_document')
    for (const [name, args] of [
      ['convert_document', { input: 'resume.pdf', format: 'docx' }],
      ['write', { file_path: 'resume.docx', content: 'x' }],
      ['edit', { file_path: 'a.md', old_string: 'a', new_string: 'b' }],
      ['bash', { command: 'pip3 install --break-system-packages python-docx pypdf' }],
      ['bash', { command: 'libreoffice --headless --convert-to docx resume.pdf' }],
      ['bash', { command: "python3 -c \"open('resume.docx', 'w').write('x')\"" }],
    ] as const) {
      const decision = await preTool(ctx, agent, name, args)
      expect(decision.kind, name).toBe('deny')
      expect(decision.reason).toContain('blocked')
    }
    for (const [name, args] of [
      ['read_document', { input: 'resume.pdf' }],
      ['glob', { pattern: '*.pdf' }],
      ['web_search', { queries: ['resume advice'] }],
      ['bash', { command: 'ls -la' }],
      ['bash', { command: 'python3 -c "import pypdf"' }],
    ] as const) {
      expect((await preTool(ctx, agent, name, args)).kind, name).toBe('allow')
    }
    const second = makeAgent()
    const based = await offer(ctx, second, [userEvent('im saying based off my resume, how likely is it that i land a job?')])
    expect(based.messages[1]?.source.summary).toBe('read-only informational request')
    const denied = await preTool(ctx, second, 'convert_document', { input: 'resume.pdf', output: 'resume.docx', format: 'docx' })
    expect(denied.kind).toBe('deny')
    dispose()
    await ctx.fiber.dispose()
  })

  it('allows requested edits while still blocking automatic package installation', async () => {
    const ctx = new Context()
    const dispose = installActionGuard(ctx)
    const agent = makeAgent()
    const offered = await offer(ctx, agent, [userEvent('convert resume.pdf to resume.docx and retain the style')])
    expect(offered.messages).toHaveLength(1)
    expect((await preTool(ctx, agent, 'convert_document', { input: 'resume.pdf', output: 'resume.docx', format: 'docx' })).kind).toBe('allow')
    expect((await preTool(ctx, agent, 'bash', { command: 'cp /tmp/out.docx resume.docx' })).kind).toBe('allow')
    const install = await preTool(ctx, agent, 'bash', { command: 'pip3 install --break-system-packages python-docx pypdf' })
    expect(install.kind).toBe('deny')
    expect(install.reason).toContain('Package installation is blocked')
    const explicit = makeAgent()
    await offer(ctx, explicit, [userEvent('install python-docx and pypdf with pip')])
    expect((await preTool(ctx, explicit, 'bash', { command: 'pip3 install python-docx pypdf' })).kind).toBe('allow')
    dispose()
    await ctx.fiber.dispose()
  })

  it('treats delegated analysis tasks as read-only and skips extra notices on deep prompts', async () => {
    const ctx = new Context()
    const dispose = installActionGuard(ctx)
    const child = makeAgent()
    const childOffer = await offer(ctx, child, [
      userEvent('make sure the resume PDF matches the source style and report findings', 'agent-message'),
    ])
    expect(childOffer.messages.some(message => message.source.summary === 'read-only informational request')).toBe(true)
    expect((await preTool(ctx, child, 'write', { file_path: 'out.docx', content: 'x' })).kind).toBe('deny')
    const deep = makeAgent()
    const deepOffer = await offer(ctx, deep, [userEvent('go deep into this codebase and find any issues with the code')])
    expect(deepOffer.messages.map(message => message.source.kind)).toEqual(['user', 'mice-action-guard'])
    expect(deepOffer.messages[1]?.source.summary).toBe('deep task should use subagents')
    expect((await preTool(ctx, deep, 'edit', { file_path: 'src/a.ts', old_string: 'a', new_string: 'b' })).kind).toBe('deny')
    dispose()
    await ctx.fiber.dispose()
  })
})

describe('visual feedback checkpoints', () => {
  const visualPrompt = 'convert the citadel pdf resume to a word document and retain the design and fonts'
  const offerVisual = async (ctx: Context, agent: Agent, prompt: string): Promise<void> => {
    const claimed = [createUserMessage({ content: [{ type: 'text', text: prompt }], source: { kind: 'user' } })]
    await ctx.waterfall('agent/pre-step', {
      agent, messages: claimed, turn: 1, step: 1, signal: new AbortController().signal,
      modelSelection: { provider: 'local', model: 'qwen3.5:4b' },
    }, async () => ({ kind: 'enter' as const, messages: claimed }))
  }
  const postTool = async (
    ctx: Context, agent: Agent, name: string, isError = false,
  ): Promise<readonly { readonly summary?: string; readonly text: string }[]> => {
    const decision = await ctx.waterfall(
      'tools/post-execute',
      { agent, name, arguments: {}, signal: new AbortController().signal } as never,
      { isError, content: [] } as never,
      async () => ({ kind: 'accept' as const }),
    ) as PostToolDecision
    return (decision.additionalContexts ?? []).map(message => ({
      ...('summary' in message.source && typeof message.source.summary === 'string'
        ? { summary: message.source.summary } : {}),
      text: message.content.flatMap(block => block.type === 'text' ? [block.text] : []).join(' '),
    }))
  }
  const makeAgent = (): Agent => ({
    session: { header: {}, snapshotEvents: () => [] },
  } as never)

  it('asks whether rendered output is good enough to finish or needs another pass', async () => {
    const ctx = new Context()
    const dispose = installActionGuard(ctx)
    const agent = makeAgent()
    await offerVisual(ctx, agent, visualPrompt)
    const first = await postTool(ctx, agent, 'document_render')
    expect(first).toHaveLength(1)
    expect(first[0]?.summary).toBe('visual feedback checkpoint 1/4')
    expect(first[0]?.text).toContain('good enough to finish')
    expect(first[0]?.text).toContain('render again')
    const second = await postTool(ctx, agent, 'read_image')
    expect(second[0]?.summary).toBe('visual feedback checkpoint 2/4')
    await postTool(ctx, agent, 'document_render')
    const fourth = await postTool(ctx, agent, 'document_render')
    expect(fourth[0]?.summary).toBe('visual feedback checkpoint 4/4')
    expect(fourth[0]?.text).toContain('limit reached')
    await postTool(ctx, agent, 'document_render')
    expect(await postTool(ctx, agent, 'read_image')).toEqual([])
    dispose()
    await ctx.fiber.dispose()
  })

  it('skips feedback for errors, non-visual tasks, and unrelated tools', async () => {
    const ctx = new Context()
    const dispose = installActionGuard(ctx)
    const visual = makeAgent()
    await offerVisual(ctx, visual, visualPrompt)
    expect(await postTool(ctx, visual, 'document_render', true)).toEqual([])
    expect(await postTool(ctx, visual, 'write')).toEqual([])
    const plain = makeAgent()
    await offerVisual(ctx, plain, 'hello there')
    expect(await postTool(ctx, plain, 'read_image')).toEqual([])
    dispose()
    await ctx.fiber.dispose()
  })
})

describe('visual guard across subagent settlement turns', () => {
  it('requires parent visual verification when a new turn is triggered only by a settlement notice', async () => {
    const ctx = new Context()
    const dispose = installActionGuard(ctx)
    const prompt = 'convert the citadel pdf resume to a word document and retain the design, style, and fonts'
    const agentSession = {
      header: {},
      snapshotEvents: () => [] as object[],
    }
    const agent = { session: agentSession, steer: vi.fn() } as never as Agent & { steer: ReturnType<typeof vi.fn> }
    const claimed = [createUserMessage({ content: [{ type: 'text', text: prompt }], source: { kind: 'user' } })]
    const turnOne = await ctx.waterfall('agent/pre-step', {
      agent, messages: claimed, turn: 1, step: 1, signal: new AbortController().signal,
      modelSelection: { provider: 'local', model: 'qwen3.5:4b' },
    }, async () => ({ kind: 'enter' as const, messages: claimed }))
    expect(turnOne.kind).toBe('enter')
    const settlementEvents = [
      { type: 'turn/start', data: { turn: 2 } },
      {
        type: 'user/message',
        data: {
          content: [{ type: 'text', text: 'Background subagent converter finished.' }],
          source: { kind: 'subagent-settled', form: 'notice', summary: 'converter finished', senderSessionId: 'child' },
        },
      },
      assistantEvent(2, 'Based on the subagent reports, styling has been verified against the originals.'),
    ]
    agentSession.snapshotEvents = () => settlementEvents
    await emitStop(ctx, agent, 2)
    expect(agent.steer).toHaveBeenCalledTimes(1)
    const steered = agent.steer.mock.calls[0]?.[0] as { source: { summary?: string }; content: Array<{ text?: string }> }
    expect(steered.source.summary).toBe('visual/design task without visual verification')
    dispose()
    await ctx.fiber.dispose()
  })
})


describe('mid-turn verification nudge', () => {
  const offerPrompt = async (ctx: Context, agent: Agent, prompt: string): Promise<void> => {
    const messages = [createUserMessage({ content: [{ type: 'text', text: prompt }], source: { kind: 'user' } })]
    await ctx.waterfall('agent/pre-step', {
      agent, messages, turn: 1, step: 1, signal: new AbortController().signal,
      modelSelection: { provider: 'local', model: 'qwen3.5:4b' },
    }, async () => ({ kind: 'enter' as const, messages }))
  }
  const preTool = async (ctx: Context, agent: Agent, name: string, args: unknown): Promise<void> => {
    await ctx.waterfall('tools/pre-execute', {
      agent, name, arguments: args, signal: new AbortController().signal,
    } as never, async () => ({ kind: 'allow' as const }))
  }
  const postTool = async (
    ctx: Context, agent: Agent, name: string, args: unknown, isError = false,
  ): Promise<readonly { summary?: string; text: string }[]> => {
    const decision = await ctx.waterfall(
      'tools/post-execute',
      { agent, name, arguments: JSON.stringify(args), signal: new AbortController().signal } as never,
      { isError, content: [] } as never,
      async () => ({ kind: 'accept' as const }),
    ) as PostToolDecision
    return (decision.additionalContexts ?? []).map(message => ({
      ...('summary' in message.source && typeof message.source.summary === 'string'
        ? { summary: message.source.summary } : {}),
      text: message.content.flatMap(block => block.type === 'text' ? [block.text] : []).join(' '),
    }))
  }
  const makeAgent = (): Agent => ({
    session: { header: {}, snapshotEvents: () => [] },
  } as never)

  it('nudges after two code edits without verification and resets after a check', async () => {
    const ctx = new Context()
    const dispose = installActionGuard(ctx)
    const agent = makeAgent()
    await offerPrompt(ctx, agent, 'Implement the parser and store feature.')
    const first = await postTool(ctx, agent, 'edit', { file_path: 'src/a.py', old_string: 'a', new_string: 'b' })
    expect(first).toEqual([])
    const second = await postTool(ctx, agent, 'write', { file_path: 'src/b.py', content: 'x = 1' })
    expect(second).toHaveLength(1)
    expect(second[0]?.summary).toBe('verification needed after edits')
    expect(second[0]?.text).toContain('Run the relevant verification command now')
    const third = await postTool(ctx, agent, 'edit', { file_path: 'src/a.py', old_string: 'b', new_string: 'c' })
    expect(third).toEqual([])
    await preTool(ctx, agent, 'bash', { command: 'python3 -m unittest' })
    const fourth = await postTool(ctx, agent, 'edit', { file_path: 'src/a.py', old_string: 'c', new_string: 'd' })
    expect(fourth).toEqual([])
    const fifth = await postTool(ctx, agent, 'edit', { file_path: 'src/a.py', old_string: 'd', new_string: 'e' })
    expect(fifth).toHaveLength(1)
    expect(fifth[0]?.summary).toBe('verification needed after edits')
    const sixth = await postTool(ctx, agent, 'edit', { file_path: 'src/a.py', old_string: 'e', new_string: 'f' })
    const seventh = await postTool(ctx, agent, 'edit', { file_path: 'src/a.py', old_string: 'f', new_string: 'g' })
    expect(sixth).toEqual([])
    expect(seventh).toEqual([])
    await preTool(ctx, agent, 'bash', { command: 'python3 -m unittest' })
    await postTool(ctx, agent, 'edit', { file_path: 'src/a.py', old_string: 'g', new_string: 'h' })
    expect(await postTool(ctx, agent, 'edit', { file_path: 'src/a.py', old_string: 'h', new_string: 'i' })).toEqual([])
    dispose()
    await ctx.fiber.dispose()
  })

  it('ignores failed edits, non-code files, and resets on a new turn', async () => {
    const ctx = new Context()
    const dispose = installActionGuard(ctx)
    const agent = makeAgent()
    await offerPrompt(ctx, agent, 'Implement the parser and store feature.')
    expect(await postTool(ctx, agent, 'edit', { file_path: 'src/a.py' }, true)).toEqual([])
    expect(await postTool(ctx, agent, 'write', { file_path: 'README.md' })).toEqual([])
    expect(await postTool(ctx, agent, 'write', { file_path: 'notes.txt' })).toEqual([])
    expect(await postTool(ctx, agent, 'read', { file_path: 'src/a.py' })).toEqual([])
    expect(await postTool(ctx, agent, 'edit', { file_path: 'src/a.py' })).toEqual([])
    const nudge = await postTool(ctx, agent, 'edit', { file_path: 'src/a.py' })
    expect(nudge).toHaveLength(1)
    await offerPrompt(ctx, agent, 'A new turn starts here.')
    await postTool(ctx, agent, 'edit', { file_path: 'src/a.py' })
    expect(await postTool(ctx, agent, 'edit', { file_path: 'src/a.py' })).toHaveLength(1)
    dispose()
    await ctx.fiber.dispose()
  })
})
