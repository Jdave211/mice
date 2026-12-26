/**
 * Deterministic task-mode routing for the interactive local agent. A mode
 * narrows the visible tool surface before the model sees schemas; it never asks
 * the model to choose a giant prompt or classify the task itself.
 * @module @mice-ai/mice-local-tui/modes
 */

/** Supported terminal task modes. */
export const TASK_MODES = ['coding', 'extract', 'search', 'docs', 'vision'] as const

/** One selectable task mode. */
export type TaskMode = (typeof TASK_MODES)[number]

/** Default task mode. */
export const DEFAULT_TASK_MODE: TaskMode = 'coding'

/** Human-readable mode descriptions for help and errors. */
export const TASK_MODE_DESCRIPTIONS: Readonly<Record<TaskMode, string>> = {
  coding: 'default coding/agent loop with every profile-approved tool',
  extract: 'structured extraction and inspection without shell or edits',
  search: 'web_search and web_fetch only',
  docs: 'read, write, edit, search, and web research without shell',
  vision: 'image and text reading/editing without shell or web search',
}

const MODE_TOOLS: Readonly<Record<TaskMode, readonly string[] | 'all'>> = {
  coding: 'all',
  extract: ['read', 'read_image', 'read_document', 'convert_document', 'glob', 'grep', 'repo_map', 'open', 'web_search', 'web_fetch', 'browser_navigate', 'browser_snapshot', 'browser_click', 'browser_type', 'browser_press_key', 'browser_scroll', 'browser_back', 'browser_wait', 'browser_screenshot', 'memory_search', 'memory_save', 'memory_forget'],
  search: ['open', 'web_search', 'web_fetch', 'browser_navigate', 'browser_snapshot', 'browser_click', 'browser_type', 'browser_press_key', 'browser_scroll', 'browser_back', 'browser_wait', 'browser_screenshot', 'memory_search', 'memory_save', 'memory_forget'],
  docs: ['read', 'read_image', 'read_document', 'convert_document', 'glob', 'grep', 'repo_map', 'open', 'web_search', 'web_fetch', 'browser_navigate', 'browser_snapshot', 'browser_click', 'browser_type', 'browser_press_key', 'browser_scroll', 'browser_back', 'browser_wait', 'browser_screenshot', 'write', 'edit', 'todo_write', 'memory_search', 'memory_save', 'memory_forget'],
  vision: ['read', 'read_image', 'read_document', 'convert_document', 'glob', 'grep', 'repo_map', 'open', 'write', 'edit', 'todo_write', 'memory_search', 'memory_save', 'memory_forget'],
}

/**
 * Validate a user-supplied task mode name.
 * @param value - candidate mode string.
 * @returns whether the value is a supported task mode.
 */
export function isTaskMode(value: string): value is TaskMode {
  return (TASK_MODES as readonly string[]).includes(value)
}

/**
 * Compute the tools a mode denies from the agent's currently visible tools.
 * @param mode - selected task mode.
 * @param visible - tool names currently offered to the agent.
 * @returns names to deny; empty for coding or already-narrowed surfaces.
 */
export function taskModeDeniedTools(mode: TaskMode, visible: readonly string[]): string[] {
  const allowed = MODE_TOOLS[mode]
  if (allowed === 'all') return []
  const allowedSet = new Set(allowed)
  return visible.filter(name => !allowedSet.has(name))
}
