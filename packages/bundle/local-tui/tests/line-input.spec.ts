import { PassThrough } from 'node:stream'
import { describe, expect, it, vi } from 'vitest'
import { createReadlineInput } from '../src/line-input.ts'

class FakeTtyInput extends PassThrough {
  readonly isTTY = true
  readonly setRawMode = vi.fn(() => this)
}

function fakeTtyOutput(): PassThrough & { isTTY: true; columns: number } {
  const output = new PassThrough()
  Object.defineProperty(output, 'isTTY', { value: true })
  Object.defineProperty(output, 'columns', { value: 80 })
  return output as PassThrough & { isTTY: true; columns: number }
}

describe('readline input terminal behavior', () => {
  it('exits on Ctrl-D even when the input line still has text', async () => {
    const input = new FakeTtyInput()
    const output = fakeTtyOutput()
    let text = ''
    output.on('data', (chunk: Buffer) => { text += chunk.toString() })
    const lineInput = createReadlineInput(input, output)
    let closed = 0
    lineInput.onClose(() => { closed += 1 })
    lineInput.setPrompt('mice › ')
    lineInput.prompt()
    input.write('abc')
    await vi.waitFor(() => { expect(text).toContain('abc') })
    input.write('\x04')
    await vi.waitFor(() => { expect(closed).toBe(1) })
    expect(input.listenerCount('keypress')).toBeGreaterThan(0)
    expect(text).toContain('\r\x1b[2K')
  })

  it('clears typed text on clearInput and closes idempotently', async () => {
    const input = new FakeTtyInput()
    const output = fakeTtyOutput()
    let text = ''
    output.on('data', (chunk: Buffer) => { text += chunk.toString() })
    const lineInput = createReadlineInput(input, output)
    let closed = 0
    lineInput.onClose(() => { closed += 1 })
    lineInput.setPrompt('mice › ')
    lineInput.prompt()
    input.write('typed')
    await vi.waitFor(() => { expect(text).toContain('typed') })
    lineInput.clearInput()
    await vi.waitFor(() => { expect(text).toContain('\x1b[0J') })
    lineInput.close()
    lineInput.close()
    expect(closed).toBe(1)
    expect(text).toContain('\r\x1b[2K')
  })
})
