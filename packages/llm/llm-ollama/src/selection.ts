/**
 * Persisted local Ollama model selection under the Harness home.
 * @module @deepseek-ai/dsh-llm-ollama/selection
 */

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

/** Stored selection document. */
export interface LocalModelSelection {
  model: string
}

/**
 * Read the selected model, or `undefined` when no selection file exists or it is unreadable.
 * @param path - selection file path.
 * @returns selected model tag, or `undefined` when absent.
 */
export async function readLocalModelSelection(path: string): Promise<string | undefined> {
  let parsed: unknown
  try {
    parsed = JSON.parse(await readFile(path, 'utf8'))
  } catch (_unreadableSelection) {
    // A missing or malformed selection file means no selection; the caller falls back to discovery.
    return undefined
  }
  if (typeof parsed !== 'object' || parsed === null) return undefined
  const model = (parsed as Record<string, unknown>).model
  return typeof model === 'string' && model !== '' ? model : undefined
}

/**
 * Persist the selected model atomically.
 * @param path - selection file path.
 * @param model - selected Ollama model tag.
 */
export async function writeLocalModelSelection(path: string, model: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const temporary = `${path}.tmp-${process.pid}`
  await writeFile(temporary, `${JSON.stringify({ model } satisfies LocalModelSelection, null, 2)}\n`, 'utf8')
  await rename(temporary, path)
}
