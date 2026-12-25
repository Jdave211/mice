/**
 * Pure rendering and key handling for the terminal's arrow-key selection lists.
 * @module @mice-ai/mice-local-tui/selector
 */

import type { TuiKey } from './line-input.ts'
import type { Palette } from './render.ts'

/** One selectable item shown by an interactive terminal selector. */
export interface SelectorItem {
  /** Primary label, such as a model tag or quantization. */
  readonly label: string
  /** Optional secondary metadata shown after the label. */
  readonly detail?: string
  /** Whether this item is the active or current value. */
  readonly current?: boolean
}

/** Inputs used to render one window of a selection list. */
export interface SelectorRenderOptions {
  /** Header title shown above the options. */
  readonly title: string
  /** All selectable items in order. */
  readonly items: readonly SelectorItem[]
  /** Index of the highlighted item. */
  readonly selectedIndex: number
  /** Maximum number of item rows visible at once. */
  readonly windowSize: number
  /** Terminal styling helper. */
  readonly palette: Palette
}

/** Actions interpreted from one terminal keypress. */
export type SelectorKeyAction = 'up' | 'down' | 'select' | 'cancel'

/** Visible slice of a selection list. */
export interface SelectorWindow {
  /** First visible item index. */
  readonly start: number
  /** Exclusive end index. */
  readonly end: number
}

/**
 * Compute the visible item window centered on the selected index.
 * @param selectedIndex - highlighted item index.
 * @param count - total number of items.
 * @param windowSize - maximum visible rows.
 * @returns start and exclusive end indices.
 */
export function selectorWindow(selectedIndex: number, count: number, windowSize: number): SelectorWindow {
  if (count <= 0) return { start: 0, end: 0 }
  const visible = Math.max(1, Math.min(count, windowSize))
  const maxStart = count - visible
  const centered = selectedIndex - Math.floor(visible / 2)
  const start = Math.max(0, Math.min(maxStart, centered))
  return { start, end: start + visible }
}

/**
 * Move a selection index with wraparound.
 * @param current - current selected index.
 * @param delta - signed step, usually -1 or 1.
 * @param count - total number of items.
 * @returns the wrapped index, or zero for an empty list.
 */
export function moveSelection(current: number, delta: number, count: number): number {
  if (count <= 0) return 0
  return ((current + delta) % count + count) % count
}

/**
 * Translate one terminal keypress into a selector action.
 * @param key - keypress delivered by the terminal input.
 * @returns the selector action, or `undefined` for unhandled keys.
 */
export function selectorKeyAction(key: TuiKey): SelectorKeyAction | undefined {
  if (key.ctrl === true && (key.name === 'c' || key.name === 'd')) return 'cancel'
  switch (key.name) {
    case 'up':
    case 'k':
      return 'up'
    case 'down':
    case 'j':
      return 'down'
    case 'return':
    case 'enter':
      return 'select'
    case 'escape':
    case 'q':
      return 'cancel'
    default:
      return undefined
  }
}

/**
 * Render one complete selector frame with header, visible options, and key hints.
 * @param options - title, items, selection, window size, and palette.
 * @returns lines without trailing newlines; the line count stays stable while scrolling.
 */
export function renderSelector(options: SelectorRenderOptions): string[] {
  const { items, palette } = options
  const count = items.length
  const selectedIndex = count === 0 ? 0 : Math.max(0, Math.min(count - 1, options.selectedIndex))
  const { start, end } = selectorWindow(selectedIndex, count, options.windowSize)
  const lines = [
    `  ${palette.cyan('▸')} ${palette.bold(palette.cyan('mice'))} ${palette.dim('·')} ${palette.bold(options.title)}`,
  ]
  for (const [offset, item] of items.slice(start, end).entries()) {
    const index = start + offset
    const selected = index === selectedIndex
    const marker = selected ? palette.cyan('❯') : palette.dim(' ')
    const label = selected ? palette.bold(palette.cyan(item.label)) : item.label
    const current = item.current === true ? `  ${palette.green('current')}` : ''
    const detail = item.detail === undefined || item.detail === '' ? '' : `  ${palette.dim(item.detail)}`
    lines.push(`  ${marker} ${label}${current}${detail}`)
  }
  const position = count === 0 ? '0/0' : `${selectedIndex + 1}/${count}`
  lines.push(`  ${palette.dim(`↑/↓ move · Enter select · Esc cancel · ${position}`)}`)
  return lines
}
