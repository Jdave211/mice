import { describe, expect, it } from 'vitest'
import {
  DEFAULT_TASK_MODE,
  TASK_MODES,
  TASK_MODE_DESCRIPTIONS,
  isTaskMode,
  taskModeDeniedTools,
} from '../src/modes.ts'

describe('task modes', () => {
  it('lists the deterministic modes and descriptions', () => {
    expect(TASK_MODES).toEqual(['coding', 'extract', 'search', 'docs', 'vision'])
    expect(DEFAULT_TASK_MODE).toBe('coding')
    for (const mode of TASK_MODES) expect(TASK_MODE_DESCRIPTIONS[mode]).toMatch(/\S/u)
  })

  it('validates mode names', () => {
    expect(isTaskMode('search')).toBe(true)
    expect(isTaskMode('bogus')).toBe(false)
    expect(isTaskMode('')).toBe(false)
  })

  it('computes the denied tools per mode from the visible profile surface', () => {
    const visible = ['read', 'read_image', 'write', 'edit', 'glob', 'grep', 'bash', 'todo_write', 'web_search', 'web_fetch', 'serve_http', 'add_mcp_server', 'open', 'memory_search', 'memory_save', 'memory_forget', 'browser_navigate', 'browser_snapshot', 'browser_click', 'browser_type', 'browser_press_key', 'browser_scroll', 'browser_back', 'browser_wait', 'browser_screenshot']
    expect(taskModeDeniedTools('coding', visible)).toEqual([])
    expect(taskModeDeniedTools('search', visible)).toEqual(['read', 'read_image', 'write', 'edit', 'glob', 'grep', 'bash', 'todo_write', 'serve_http', 'add_mcp_server'])
    expect(taskModeDeniedTools('extract', visible)).toEqual(['write', 'edit', 'bash', 'todo_write', 'serve_http', 'add_mcp_server'])
    expect(taskModeDeniedTools('docs', visible)).toEqual(['bash', 'serve_http', 'add_mcp_server'])
    expect(taskModeDeniedTools('vision', visible)).toEqual(['bash', 'web_search', 'web_fetch', 'serve_http', 'add_mcp_server', 'browser_navigate', 'browser_snapshot', 'browser_click', 'browser_type', 'browser_press_key', 'browser_scroll', 'browser_back', 'browser_wait', 'browser_screenshot'])
    expect(taskModeDeniedTools('search', ['read'])).toEqual(['read'])
  })
})
