/**
 * Deterministic first-prompt title provider for Mice sessions. Local models
 * already spend their output budget on the task itself, so Mice derives a
 * compact readable title without an extra model call, then stores it in the
 * durable session-title log.
 * @module @mice-ai/mice-local-tui/session-title
 */

import type { Context } from '@mice-ai/cordis'
import { brandString } from '@mice-ai/mice-brand'
import {
  normalizeSessionTitle,
  type SessionTitleProviderId,
} from '@mice-ai/mice-session-title'

/** Stable provider id recorded on Mice-generated session titles. */
export const MICE_SESSION_TITLE_PROVIDER = 'mice-session-title'

/** Maximum number of words kept in a derived session title. */
const MAX_TITLE_WORDS = 6

/** Maximum UTF-8 byte length of a derived session title. */
const MAX_TITLE_BYTES = 64

const POLITE_PREFIX = /^(?:(?:hi|hello|hey|ok|okay|please)[,!.:\s]+)+(?=\S)/iu
const REQUEST_PREFIX = /^(?:(?:can|could|would|will)\s+you\s+)?(?:please\s+)?(?:help\s+me\s+)?(?:to\s+)?/iu
const TELL_PREFIX = /^(?:tell|show|explain|describe)\s+me\s+(?:what\s+)?/iu
const PROJECT_QUESTION = new RegExp(
  String.raw`^(?:what\s+)?(?:is\s+)?(this|the)\s+`
  + String.raw`(project|repo|repository|codebase|app|website|folder|directory)(?:\s+(?:is\s+)?about)?\??$`,
  'iu',
)

function capitalize(word: string): string {
  return `${word.charAt(0).toUpperCase()}${word.slice(1)}`
}

/**
 * Derive a concise title from a session's first human prompt.
 * @param prompt - first eligible human message text.
 * @returns a terminal-safe title within the configured word and byte limits.
 */
export function deriveSessionTitle(prompt: string): string {
  const firstLine = prompt.split(/\r?\n/u).find(line => line.trim() !== '') ?? ''
  let text = normalizeSessionTitle(firstLine, 400)
  text = text.replace(POLITE_PREFIX, '').replace(REQUEST_PREFIX, '').replace(TELL_PREFIX, '').trim()
  const projectQuestion = PROJECT_QUESTION.exec(text)
  if (projectQuestion !== null) {
    return `${capitalize(String(projectQuestion[2]).toLowerCase())} overview`
  }
  text = text.replace(/[.!?,;:]+$/u, '').trim()
  if (text === '') return 'New session'
  const words = text.split(/\s+/u).filter(Boolean)
  let title = words.slice(0, MAX_TITLE_WORDS).join(' ')
  if (words.length > MAX_TITLE_WORDS) title += '…'
  title = capitalize(title)
  if (Buffer.byteLength(title, 'utf8') <= MAX_TITLE_BYTES) return title
  const clipped = normalizeSessionTitle(title, MAX_TITLE_BYTES - 1).trimEnd()
  return `${clipped}…`
}

/**
 * Register Mice's deterministic first-prompt session-title provider.
 * @param ctx - plugin context; the provider binds when the session-title service is available.
 */
export function installSessionTitleProvider(ctx: Context): void {
  ctx.inject(['sessionTitle'], (inner) => {
    const providerId = brandString<SessionTitleProviderId>(MICE_SESSION_TITLE_PROVIDER)
    inner.sessionTitle.register({
      id: providerId,
      automatic: 'first-prompt',
      generate(request) {
        const first = request.messages[0]
        if (first === undefined) return Promise.resolve({ title: 'New session', messageSeqs: [] })
        return Promise.resolve({ title: deriveSessionTitle(first.text), messageSeqs: [first.seq] })
      },
    })
  })
}
