/**
 * Shared Mice coding kit plugin for one-shot and interactive local profiles:
 * mounts the token-budgeted `repo_map` tool, proactive step-one orientation,
 * edit-time syntax/lint feedback, structured failed-check feedback, the
 * always-present small-model coding playbook, and the bundled `swe-coding`
 * skill. The local profile mounts it for `mice run` / headless and local-web;
 * local-tui overrides `subagents` when its batch subagent tool is available.
 * @module @mice-ai/mice-local-tui/coding
 */

import type { Context } from '@mice-ai/cordis'
import z from '@mice-ai/schemastery'
import type {} from '@mice-ai/mice-skill'
import type {} from '@mice-ai/mice-system-prompt'
import type {} from '@mice-ai/mice-tools'
import { installActionGuard } from './action-guard.ts'
import {
  CODING_SKILL_DESCRIPTION,
  CODING_SKILL_NAME,
  codingSkillContent,
} from './coding-skill.ts'
import { installEditFeedback } from './edit-feedback.ts'
import { SMALL_MODEL_PLAYBOOK_SECTION, smallModelPlaybookGuidance } from './model-guidance.ts'
import { createRepoMapTool, RepoMap } from './repo-map.ts'
import { installTestFeedback } from './test-feedback.ts'

/** Stable Cordis plugin name. */
export const name = 'local-coding'

/** Configuration for the shared Mice coding kit. */
export interface Config {
  /** Whether the batch `subagents` tool is mounted and deep tasks may be steered to it; defaults to false. */
  subagents?: boolean
}

/** Validated configuration schema for the shared coding kit. */
export const Config: z<Config> = z.object({
  subagents: z.boolean(),
})

/** Token budget bounds and defaults for the repository map. */
const DEFAULT_REPO_MAP_TOKENS = 1200
const DEFAULT_INITIAL_REPO_MAP_TOKENS = 380

function envNumber(name: string, legacyName: string, fallback: number, min: number, max: number): number {
  const raw = process.env[name] ?? process.env[legacyName]
  if (raw === undefined || raw === '') return fallback
  const value = Number(raw)
  return Number.isFinite(value) && value >= min ? Math.min(max, Math.floor(value)) : fallback
}

function envDisabled(name: string, legacyName: string): boolean {
  return (process.env[name] ?? process.env[legacyName]) === '0'
}

/**
 * Mount the Mice coding kit on one context.
 * @param ctx - plugin context; missing optional services simply skip their registration.
 * @param config - coding-kit options such as whether subagents are available.
 */
export function apply(ctx: Context, config: Config = {}): void {
  const repoMap = new RepoMap({
    defaultTokenBudget: envNumber('MICE_REPO_MAP_TOKENS', 'MICE_REPO_MAP_TOKENS', DEFAULT_REPO_MAP_TOKENS, 120, 16_000),
  })
  const initialRepoMapTokens = envNumber(
    'MICE_INITIAL_REPO_MAP_TOKENS',
    'MICE_INITIAL_REPO_MAP_TOKENS',
    DEFAULT_INITIAL_REPO_MAP_TOKENS,
    120,
    4000,
  )
  installActionGuard(ctx, {
    repoMap,
    initialRepoMapTokens,
    autoDelegation: config.subagents === true,
  })
  installEditFeedback(ctx, { lint: !envDisabled('MICE_EDIT_LINT', 'MICE_EDIT_LINT') })
  if (!envDisabled('MICE_TEST_FEEDBACK', 'MICE_TEST_FEEDBACK')) installTestFeedback(ctx)
  ctx.inject(['systemPrompt'], (inner) => {
    inner.systemPrompt.section({
      name: SMALL_MODEL_PLAYBOOK_SECTION,
      order: inner.systemPrompt.getSectionOrder('MCP_SERVERS') - 150,
      text: smallModelPlaybookGuidance(),
      retirement: 'The small-model coding playbook no longer applies.',
    })
  })
  ctx.inject(['tools'], (child) => {
    child.tools.register(createRepoMapTool(repoMap))
  })
  ctx.inject(['skills'], (child) => {
    child.skills.register({
      name: CODING_SKILL_NAME,
      description: CODING_SKILL_DESCRIPTION,
      source: 'bundled',
      content: codingSkillContent(),
    })
  })
}
