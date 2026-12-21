import { describe, expect, it } from 'vitest'
import { Context } from '@mice-ai/cordis'
import { installTestFeedback, isVerificationCommand, summarizeCheckFailure } from '../src/test-feedback.ts'

interface NoticeMessage {
  readonly source: { readonly kind: string; readonly summary?: string }
  readonly content: readonly { readonly type: string; readonly text?: string }[]
}
interface PostDecision {
  readonly kind: string
  readonly additionalContexts?: readonly NoticeMessage[]
}

describe('test-failure feedback', () => {
  it('recognizes verification commands and ignores unrelated shell calls', () => {
    expect(isVerificationCommand('pnpm test parser')).toBe(true)
    expect(isVerificationCommand('pnpm run lint')).toBe(true)
    expect(isVerificationCommand('npx vitest run src/app.spec.ts')).toBe(true)
    expect(isVerificationCommand('pytest -q tests/test_app.py')).toBe(true)
    expect(isVerificationCommand('cargo test --lib')).toBe(true)
    expect(isVerificationCommand('python3 -m py_compile src/app.py')).toBe(true)
    expect(isVerificationCommand('python3 -m unittest')).toBe(true)
    expect(isVerificationCommand('python3 -m unittest tests.test_app')).toBe(true)
    expect(isVerificationCommand('git status')).toBe(false)
    expect(isVerificationCommand('ls -la')).toBe(false)
  })

  it('extracts concise failures from vitest, pytest, go, and tsc output', () => {
    const vitest = [
      '\u001B[31mFAIL\u001B[0m  tests/app.spec.ts > NoteStore > stores notes',
      'AssertionError: expected \'hello\' to be \'HELLO\'',
      '❯ tests/app.spec.ts:4:28',
      'Tests  1 failed (1)',
    ].join('\n')
    const summary = summarizeCheckFailure('pnpm vitest run', vitest, 1)
    expect(summary).toContain('pnpm vitest run')
    expect(summary).toContain('exited with status 1')
    expect(summary).toContain('FAIL tests/app.spec.ts > NoteStore > stores notes')
    expect(summary).toContain('AssertionError')
    expect(summary).toContain('tests/app.spec.ts:4:28')
    expect(summary).toContain('Fix the first failure')
    expect(summary).not.toContain('\u001B[')

    const pytest = [
      'FAILED tests/test_parser.py::test_missing_value - AssertionError: expected 1',
      'E   AssertionError: assert 2 == 3',
      'tests/test_parser.py:18: AssertionError',
      '1 failed, 4 passed',
    ].join('\n')
    const pytestSummary = summarizeCheckFailure('pytest -q', pytest, 1)
    expect(pytestSummary).toContain('FAILED tests/test_parser.py::test_missing_value')
    expect(pytestSummary).toContain('tests/test_parser.py:18')
    expect(pytestSummary).toContain('assert 2 == 3')

    const go = '--- FAIL: TestAdd (0.00s)\n    add_test.go:14: got 4, want 5\nFAIL\texample.com/calc'
    const goSummary = summarizeCheckFailure('go test ./...', go, 1)
    expect(goSummary).toContain('--- FAIL: TestAdd')

    const tsc = 'src/app.ts(12,3): error TS2322: Type \'string\' is not assignable to type \'number\'.\nFound 1 error.'
    const tscSummary = summarizeCheckFailure('pnpm typecheck', tsc, 2)
    expect(tscSummary).toContain('error TS2322')
    expect(tscSummary).toContain('src/app.ts(12,3)')
    expect(summarizeCheckFailure('pnpm test', '', 0)).toBeUndefined()

    const missing = summarizeCheckFailure('python3 -m pytest -q', '/usr/bin/python3: No module named pytest', 1)
    expect(missing).toContain('test runner is unavailable')
    expect(missing).toContain('python3 -m unittest')
  })

  it('attaches structured failure feedback to failed bash verification results', async () => {
    const ctx = new Context()
    installTestFeedback(ctx)
    const exec = {
      name: 'bash',
      arguments: JSON.stringify({ command: 'pnpm test', description: 'Run tests' }),
    }
    const result = {
      isError: false,
      content: [{ type: 'text', text: 'FAIL  tests/app.spec.ts\nAssertionError: expected 1 to be 2\n[exit code: 1]' }],
      value: {
        kind: 'foreground',
        exitCode: 1,
        stdout: { text: 'FAIL  tests/app.spec.ts\nAssertionError: expected 1 to be 2\n' },
        stderr: { text: '' },
      },
    }
    const decision = await ctx.waterfall('tools/post-execute', exec as never, result as never, async () => ({ kind: 'accept' as const })) as PostDecision
    expect(decision.kind).toBe('accept')
    const contexts = decision.kind === 'accept' ? decision.additionalContexts ?? [] : []
    expect(contexts).toHaveLength(1)
    expect(contexts[0]?.source).toMatchObject({ kind: 'mice-action-guard', summary: 'test failure feedback' })
    const text = contexts[0]?.content.find(block => block.type === 'text')
    expect(text?.type === 'text' ? text.text : '').toContain('Test/check failure feedback')
    expect(text?.type === 'text' ? text.text : '').toContain('FAIL tests/app.spec.ts')

    const passing = { ...result, content: [{ type: 'text', text: 'ok' }], value: { kind: 'foreground', exitCode: 0, stdout: { text: 'ok' }, stderr: { text: '' } } }
    const passDecision = await ctx.waterfall('tools/post-execute', exec as never, passing as never, async () => ({ kind: 'accept' as const })) as PostDecision
    expect(passDecision.kind === 'accept' ? passDecision.additionalContexts : []).toBeUndefined()

    const promoted = {
      isError: false,
      content: [{ type: 'text', text: 'FAIL partial output\n[still running after 2000ms; moved to background job job-1]' }],
      value: { kind: 'promoted', jobId: 'job-1', timeoutMs: 2000, output: 'FAIL partial output\n' },
    }
    const promotedDecision = await ctx.waterfall('tools/post-execute', exec as never, promoted as never, async () => ({ kind: 'accept' as const })) as PostDecision
    expect(promotedDecision.kind === 'accept' ? promotedDecision.additionalContexts : []).toBeUndefined()

    const jobExec = {
      name: 'job_output',
      arguments: JSON.stringify({ job_id: 'job-1' }),
    }
    const failedJob = {
      isError: false,
      content: [{ type: 'text', text: 'FAIL tests/app.spec.ts\nAssertionError: expected 1 to be 2\n[status: completed, exit code: 1]' }],
      value: {
        text: 'FAIL tests/app.spec.ts\nAssertionError: expected 1 to be 2\n',
        job: {
          id: 'job-1',
          kind: 'bash',
          label: 'pnpm test',
          status: 'completed',
          detail: 'exit code: 1',
          startedAt: 1,
          finishedAt: 2,
        },
      },
    }
    const jobDecision = await ctx.waterfall('tools/post-execute', jobExec as never, failedJob as never, async () => ({ kind: 'accept' as const })) as PostDecision
    const jobContexts = jobDecision.kind === 'accept' ? jobDecision.additionalContexts ?? [] : []
    expect(jobContexts).toHaveLength(1)
    const jobText = jobContexts[0]?.content.find(block => block.type === 'text')
    expect(jobText?.type === 'text' ? jobText.text : '').toContain('exited with status 1')
    expect(jobText?.type === 'text' ? jobText.text : '').toContain('FAIL tests/app.spec.ts')

    const runningJob = {
      ...failedJob,
      value: { ...failedJob.value, job: { ...failedJob.value.job, status: 'running', detail: undefined } },
    }
    const runningDecision = await ctx.waterfall('tools/post-execute', jobExec as never, runningJob as never, async () => ({ kind: 'accept' as const })) as PostDecision
    expect(runningDecision.kind === 'accept' ? runningDecision.additionalContexts : []).toBeUndefined()

    const passingJob = {
      ...failedJob,
      value: { ...failedJob.value, job: { ...failedJob.value.job, detail: 'exit code: 0' } },
    }
    const passingJobDecision = await ctx.waterfall('tools/post-execute', jobExec as never, passingJob as never, async () => ({ kind: 'accept' as const })) as PostDecision
    expect(passingJobDecision.kind === 'accept' ? passingJobDecision.additionalContexts : []).toBeUndefined()
    await ctx.fiber.dispose()
  })
})
