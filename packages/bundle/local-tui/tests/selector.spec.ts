import { describe, expect, it } from 'vitest'
import { createPalette } from '../src/render.ts'
import {
  moveSelection,
  renderSelector,
  selectorKeyAction,
  selectorWindow,
} from '../src/selector.ts'

describe('terminal selector helpers', () => {
  it('computes a centered, bounded window and wraps movement', () => {
    expect(selectorWindow(0, 0, 10)).toEqual({ start: 0, end: 0 })
    expect(selectorWindow(2, 3, 10)).toEqual({ start: 0, end: 3 })
    expect(selectorWindow(0, 20, 10)).toEqual({ start: 0, end: 10 })
    expect(selectorWindow(9, 20, 10)).toEqual({ start: 4, end: 14 })
    expect(selectorWindow(19, 20, 10)).toEqual({ start: 10, end: 20 })
    expect(selectorWindow(4, 10, 0)).toEqual({ start: 4, end: 5 })
    expect(moveSelection(0, -1, 5)).toBe(4)
    expect(moveSelection(4, 1, 5)).toBe(0)
    expect(moveSelection(2, 1, 5)).toBe(3)
    expect(moveSelection(0, 1, 0)).toBe(0)
  })

  it('maps navigation, selection, and cancellation keys', () => {
    expect(selectorKeyAction({ sequence: '\x1b[A', name: 'up' })).toBe('up')
    expect(selectorKeyAction({ sequence: 'k', name: 'k' })).toBe('up')
    expect(selectorKeyAction({ sequence: '\x1b[B', name: 'down' })).toBe('down')
    expect(selectorKeyAction({ sequence: 'j', name: 'j' })).toBe('down')
    expect(selectorKeyAction({ sequence: '\r', name: 'return' })).toBe('select')
    expect(selectorKeyAction({ sequence: '\r', name: 'enter' })).toBe('select')
    expect(selectorKeyAction({ sequence: '\x1b', name: 'escape' })).toBe('cancel')
    expect(selectorKeyAction({ sequence: 'q', name: 'q' })).toBe('cancel')
    expect(selectorKeyAction({ sequence: '\x03', name: 'c', ctrl: true })).toBe('cancel')
    expect(selectorKeyAction({ sequence: '\x04', name: 'd', ctrl: true })).toBe('cancel')
    expect(selectorKeyAction({ sequence: 'x', name: 'x' })).toBeUndefined()
  })

  it('renders selected, current, detail, and scrolled windows with stable line counts', () => {
    const palette = createPalette(false)
    const items = Array.from({ length: 12 }, (_, index) => ({
      label: `model-${index + 1}`,
      ...(index === 1 ? { detail: '4.5B · Q4_K_M' } : {}),
      ...(index === 4 ? { current: true } : {}),
    }))
    const top = renderSelector({ title: 'installed local models', items, selectedIndex: 1, windowSize: 5, palette })
    expect(top).toHaveLength(7)
    expect(top[0]).toContain('installed local models')
    expect(top[1]).toContain('  model-1')
    expect(top[2]).toContain('❯ model-2')
    expect(top[2]).toContain('4.5B · Q4_K_M')
    expect(top[3]).toContain('  model-3')
    expect(top[5]).toContain('model-5')
    expect(top[5]).toContain('current')
    expect(top.at(-1)).toContain('2/12')
    const bottom = renderSelector({ title: 'installed local models', items, selectedIndex: 10, windowSize: 5, palette })
    expect(bottom).toHaveLength(7)
    expect(bottom[1]).toContain('model-8')
    expect(bottom.at(-1)).toContain('11/12')
    const styled = renderSelector({
      title: 'choose',
      items: [{ label: 'Q4_K_M', detail: '' }],
      selectedIndex: 0,
      windowSize: 5,
      palette: createPalette(true),
    })
    expect(styled[2]).toContain('\x1b[')
    const empty = renderSelector({ title: 'none', items: [], selectedIndex: 0, windowSize: 5, palette })
    expect(empty.at(-1)).toContain('0/0')
    const narrow = renderSelector({
      title: 'very long repository name that should truncate',
      items: [{
        label: 'hf.co/very/long/model-tag:Q4_K_M',
        detail: '5.6 GB · RAM fits comfortably · disk ok · slow',
        current: true,
      }],
      selectedIndex: 0,
      windowSize: 5,
      palette,
      columns: 42,
    })
    expect(narrow[0]?.length).toBeLessThanOrEqual(42)
    expect(narrow[0]).toContain('…')
    expect(narrow[1]?.length).toBeLessThanOrEqual(42)
    expect(narrow[1]).toContain('current')
    expect(narrow[1]).toContain('…')
    const tiny = renderSelector({
      title: 'title',
      items: [{ label: 'model', detail: 'detail' }],
      selectedIndex: 0,
      windowSize: 5,
      palette,
      columns: 13,
    })
    expect(tiny[0]).toContain('…')
    const zeroWidth = renderSelector({
      title: 'title',
      items: [{ label: 'model', detail: 'detail' }],
      selectedIndex: 0,
      windowSize: 5,
      palette,
      columns: 4,
    })
    expect(zeroWidth[0]).toContain('mice')
    expect(zeroWidth[1]).not.toContain('detail')
  })
})
