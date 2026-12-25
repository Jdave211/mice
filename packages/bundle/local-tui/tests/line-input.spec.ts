import { PassThrough } from 'node:stream'
import { describe, expect, it, vi } from 'vitest'
import { createReadlineInput, type TuiKey } from '../src/line-input.ts'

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

  it('captures navigation keys without editing or submitting the line, then restores editing', async () => {
    const input = new FakeTtyInput()
    const output = fakeTtyOutput()
    let text = ''
    output.on('data', (chunk: Buffer) => { text += chunk.toString() })
    const lineInput = createReadlineInput(input, output)
    expect(lineInput.supportsKeyCapture).toBe(true)
    const lines: string[] = []
    lineInput.onLine((line) => { lines.push(line) })
    let closed = 0
    lineInput.onClose(() => { closed += 1 })
    lineInput.setPrompt('mice › ')
    lineInput.prompt()
    const keys: TuiKey[] = []
    const release = lineInput.captureKeys?.((key) => { keys.push(key) })
    input.write('\x1b[B')
    input.write('\x1b[A')
    input.write('\r')
    input.write('x')
    await vi.waitFor(() => { expect(keys.map(key => key.name)).toEqual(['down', 'up', 'return', 'x']) })
    expect(keys[0]?.sequence).toBe('\x1b[B')
    expect(lines).toEqual([])
    expect(text).not.toContain('x')
    input.write('\x04')
    await vi.waitFor(() => { expect(keys.map(key => key.name)).toEqual(['down', 'up', 'return', 'x', 'd']) })
    expect(keys.at(-1)?.ctrl).toBe(true)
    expect(closed).toBe(0)
    release?.()
    input.write('\r')
    await vi.waitFor(() => { expect(lines).toEqual(['']) })
    input.write('\x04')
    await vi.waitFor(() => { expect(closed).toBe(1) })
  })

  it('replaces an active capture on a second capture and is inert after close', () => {
    const input = new FakeTtyInput()
    const output = fakeTtyOutput()
    const lineInput = createReadlineInput(input, output)
    const first: TuiKey[] = []
    const second: TuiKey[] = []
    const releaseFirst = lineInput.captureKeys?.((key) => { first.push(key) })
    const releaseSecond = lineInput.captureKeys?.((key) => { second.push(key) })
    releaseFirst?.()
    input.write('\x1b[B')
    expect(first).toEqual([])
    expect(second.map(key => key.name)).toEqual(['down'])
    releaseSecond?.()
    lineInput.close()
    const lateRelease = lineInput.captureKeys?.(() => {})
    lateRelease?.()
    expect(lineInput.supportsKeyCapture).toBe(true)
  })

  it('does not expose key capture on non-terminal streams', () => {
    const input = new PassThrough()
    const output = new PassThrough()
    const lineInput = createReadlineInput(input, output)
    expect(lineInput.supportsKeyCapture).toBe(false)
    expect(lineInput.captureKeys).toBeUndefined()
    lineInput.close()
  })
})
