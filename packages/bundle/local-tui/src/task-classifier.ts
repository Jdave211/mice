/**
 * Deterministic task classification for the local terminal harness. Maps one
 * user request to a category, difficulty, delegation need, and a concrete
 * subagent plan (role and focus assignments) without calling a model. The
 * pre-step and turn-stopping guards share this classifier so both nudge paths
 * agree on when and how many subagents to launch.
 * @module @mice-ai/mice-local-tui/task-classifier
 */

import type { SubagentRole } from './subagents.ts'

/** High-level task category used for delegation decisions. */
export type TaskCategory =
  | 'quick-question'
  | 'focused-change'
  | 'codebase-understanding'
  | 'codebase-audit'
  | 'multi-angle-research'
  | 'multi-part-change'
  | 'general'

/** Task difficulty derived from the classification signals. */
export type TaskDifficulty = 'simple' | 'standard' | 'complex'

/** How strongly the task calls for parallel subagent delegation. */
export type DelegationNeed = 'none' | 'optional' | 'recommended' | 'required'

/** One suggested child-agent assignment. */
export interface SubagentAssignment {
  /** Role profile to use for the child. */
  readonly role: SubagentRole
  /** Self-contained focus area for the child task. */
  readonly focus: string
}

/** Concrete delegation recommendation for a classified task. */
export interface DelegationPlan {
  /** Number of children to start in one batch. */
  readonly count: number
  /** Role of each child in batch order. */
  readonly roles: readonly SubagentRole[]
  /** Focus instruction for each child, matching `count`. */
  readonly assignments: readonly SubagentAssignment[]
  /** Ownership note for the parent after children finish. */
  readonly parentNote: string
}

/** Result of classifying one user request. */
export interface TaskClassification {
  /** Task category chosen by the deterministic rules. */
  readonly category: TaskCategory
  /** Difficulty bucket derived from the signals. */
  readonly difficulty: TaskDifficulty
  /** Delegation recommendation for the task. */
  readonly delegation: DelegationNeed
  /** Signal score used for difficulty and child-count decisions. */
  readonly score: number
  /** Short human-readable reason listing matched signals. */
  readonly reason: string
  /** Concrete subagent plan, or `null` when no delegation is suggested. */
  readonly plan: DelegationPlan | null
}

const CODEBASE_RE = /\b(?:codebase|code\s*base|repo|repository|project|workspace|the\s+code|this\s+code)\b/iu
const WHOLE_SCOPE_RE = new RegExp(
  String.raw`\b(?:(?:this|the|a)\s+)?(?:whole|entire|full|complete|all)\s+`
  + String.raw`(?:codebase|code\s*base|repo|repository|project|workspace)\b`
  + String.raw`|\b(?:codebase|repo|repository|project|workspace)\s+`
  + String.raw`(?:as\s+a\s+whole|overview|architecture(?:\s+overview)?)\b`
  + String.raw`|\b(?:all|every)\s+(?:packages?|modules?|components?|files?|directories|services?)\b`,
  'iu',
)
const READ_VERB_RE = new RegExp(
  String.raw`\b(?:read(?:\s+through)?|study|understand|learn|survey|map|inspect|scan|explore|traverse|`
  + String.raw`walk\s+through|look\s+through|go\s+through)\b`,
  'iu',
)
const SYNTHESIS_VERB_RE = new RegExp(
  String.raw`\b(?:summari[sz]e|explain|describe|document|overview|write|create|generate|update|draft|build)\b`,
  'iu',
)
const README_TARGET_RE = new RegExp(
  String.raw`\b(?:write|create|update|draft|generate|refresh|improve|add|document|summari[sz]e|explain|describe|produce|build)\b`
  + String.raw`[^.\n]{0,60}\b(?:readme(?:\.md)?|architecture\s+(?:doc(?:ument)?|docs|overview)|project\s+overview|`
  + String.raw`codebase\s+overview|documentation)\b|`
  + String.raw`\b(?:readme(?:\.md)?|documentation)\b[^.\n]{0,40}\b(?:summari[sz](?:e|ing)|explain(?:ing)?|`
  + String.raw`describ(?:e|ing)|document(?:ing)?|cover(?:ing)?|what\s+it\s+is|how\s+it\s+works)\b`,
  'iu',
)
const SUMMARIZE_SCOPE_RE = new RegExp(
  String.raw`\b(?:summari[sz]e|explain|describe|document|overview)\b[\s\S]{0,60}`
  + String.raw`\b(?:this|the)\s+(?:codebase|repo|repository|project|workspace)\b`,
  'iu',
)
const HOW_IT_WORKS_RE = new RegExp(
  String.raw`\b(?:how\s+(?:it|this|the\s+(?:project|codebase|repo|repository|app|application))\s+`
  + String.raw`(?:works|is\s+structured|fits\s+together)|what\s+it\s+is|`
  + String.raw`what\s+is\s+(?:this|the)\s+(?:project|codebase|repo|repository|app|application)(?:\s+about)?)\b`,
  'iu',
)
const THOROUGH_RE = new RegExp(
  String.raw`\b(?:thorough(?:ly)?|comprehensive|deep(?:ly)?|solid|complete|detailed|in[-\s]?depth|full(?:y)?)\b`,
  'iu',
)
const EXPLICIT_DEEP_RE = new RegExp(
  String.raw`\b(?:go\s+deep|deep\s+(?:dive|explore|exploration|analysis|review|audit)|`
  + String.raw`thorough(?:ly)?\s+(?:explore|review|audit|inspect|analy[sz]e|check)|`
  + String.raw`comprehensive\s+(?:review|audit|analysis|inspection))\b`,
  'iu',
)
const AUDIT_VERB_RE = new RegExp(
  String.raw`\b(?:audit|review|inspect|analy[sz]e|check|evaluate|assess|find|look\s+for|hunt\s+for|`
  + String.raw`identify|surface|report|spot)\b`,
  'iu',
)
const ISSUE_TARGET_RE = new RegExp(
  String.raw`\b(?:bugs?|issues?|problems?|regressions?|vulnerabilit(?:y|ies)|security|test\s+gaps?|`
  + String.raw`missing\s+tests?|edge\s+cases?|quality|risks?|improvements?|anti[-\s]?patterns?|defects?)\b`,
  'iu',
)
const RESEARCH_VERB_RE = new RegExp(
  String.raw`\b(?:research|compare|evaluate|investigate|survey|look\s+into|benchmark|explore\s+options?)\b`,
  'iu',
)
const RESEARCH_SCOPE_RE = new RegExp(
  String.raw`\b(?:options?|alternatives?|approaches?|tradeoffs?|pros\s+and\s+cons|`
  + String.raw`best\s+practices|market|competitors?|multiple\s+angles?|in\s+parallel|sources?|citations?|`
  + String.raw`evidence|benchmark\s+comparisons?)\b`,
  'iu',
)
const PARALLEL_RE = new RegExp(
  String.raw`\b(?:in\s+parallel|parallel(?:ly)?|independent(?:ly)?|simultaneously|`
  + String.raw`multiple\s+(?:tasks?|changes?|features?)|several\s+(?:tasks?|changes?|features?)|`
  + String.raw`(?:two|three|four|five|six|seven|eight|nine|ten|\d+)\s+(?:independent\s+|separate\s+|unrelated\s+)?(?:tasks?|changes?|features?|fixes|requirements?)|`
  + String.raw`split\s+(?:into|across)|task\s*1|1\.)\b`,
  'iu',
)
const MUTATION_VERB_RE = new RegExp(
  String.raw`\b(?:implement|build|create|add|fix|update|refactor|migrate|write|remove|delete|`
  + String.raw`rename|extract|convert|change|extend)\b`,
  'giu',
)
const FOCUSED_TARGET_RE = new RegExp(
  String.raw`\b(?:this|one|single|the)\s+(?:function|method|class|file|module|line|snippet|test)\b|`
  + String.raw`\b(?:fix|edit|update|change|modify|patch|rename)\s+(?:the\s+|a\s+|one\s+|an\s+)?[\w./-]+\.(?:ts|tsx|js|jsx|py|go|rs|java|rb|php|md|json|ya?ml|css|html)\b(?!\s+and\b)|`
  + String.raw`\b(?:typo|rename)\b`,
  'iu',
)

const SYNTHESIS_ASSIGNMENTS: readonly SubagentAssignment[] = [
  {
    role: 'investigate',
    focus: 'Map the repository architecture, entry points, packages/modules, and how they connect; return concrete file paths and evidence.',
  },
  {
    role: 'review',
    focus: 'Check existing README and documentation claims against the code, identify gaps, and list what the README must cover; return path-backed findings.',
  },
  {
    role: 'investigate',
    focus: 'Inspect build, test, configuration, scripts, and main user/data flows; return concrete file paths and evidence.',
  },
]

const AUDIT_ASSIGNMENTS: readonly SubagentAssignment[] = [
  {
    role: 'investigate',
    focus: 'Trace likely bugs and root causes in risky areas; return file paths, reproduction clues, and impact.',
  },
  {
    role: 'review',
    focus: 'Review correctness, regressions, security issues, and missing tests; return prioritized path-backed findings.',
  },
  {
    role: 'review',
    focus: 'Check edge cases, error handling, and architecture or quality risks beyond the obvious paths.',
  },
]

const RESEARCH_ASSIGNMENTS: readonly SubagentAssignment[] = [
  {
    role: 'research',
    focus: 'Research the first angle or option set using primary sources; return dated citations and evidence.',
  },
  {
    role: 'research',
    focus: 'Compare alternatives and opposing angles; return tradeoffs, conflicts, and dated citations.',
  },
  {
    role: 'research',
    focus: 'Verify the strongest claims and dates against primary sources; report uncertainties and gaps.',
  },
]

const MULTI_PART_ASSIGNMENTS: readonly SubagentAssignment[] = [
  {
    role: 'investigate',
    focus: 'Map affected files, tests, dependencies, and independent work slices for each requested part; return a concrete plan.',
  },
  {
    role: 'implement',
    focus: 'Implement one independent slice on files distinct from other work; run focused checks and report changed paths and results.',
  },
  {
    role: 'review',
    focus: 'Review the integrated changes for conflicts, regressions, and missing tests after the slices complete.',
  },
]

function buildPlan(
  count: number,
  assignments: readonly SubagentAssignment[],
  parentNote: string,
): DelegationPlan {
  const selected = assignments.slice(0, count)
  return {
    count: selected.length,
    roles: selected.map(item => item.role),
    assignments: selected,
    parentNote,
  }
}

function childCount(score: number, threshold: number): number {
  return score >= threshold ? 3 : 2
}

/**
 * Classify one user request for proactive subagent delegation.
 * @param prompt - the raw user prompt text.
 * @returns the deterministic category, difficulty, delegation need, and plan.
 */
export function classifyTask(prompt: string): TaskClassification {
  const text = prompt.replace(/\s+/gu, ' ').trim()
  const codebase = CODEBASE_RE.test(text)
  const wholeScope = WHOLE_SCOPE_RE.test(text)
  const readVerb = READ_VERB_RE.test(text)
  const synthesisVerb = SYNTHESIS_VERB_RE.test(text)
  const readmeTarget = README_TARGET_RE.test(text)
  const howItWorks = HOW_IT_WORKS_RE.test(text)
  const summarizeScope = SUMMARIZE_SCOPE_RE.test(text)
  const thorough = THOROUGH_RE.test(text)
  const explicitDeep = EXPLICIT_DEEP_RE.test(text)
  const auditVerb = AUDIT_VERB_RE.test(text)
  const issueTarget = ISSUE_TARGET_RE.test(text)
  const researchVerb = RESEARCH_VERB_RE.test(text)
  const researchScope = RESEARCH_SCOPE_RE.test(text)
  const parallel = PARALLEL_RE.test(text)
  const mutationMatches = [...text.matchAll(MUTATION_VERB_RE)]
  const mutationCount = mutationMatches.length
  const focusedTarget = FOCUSED_TARGET_RE.test(text) && !wholeScope && !explicitDeep && !readmeTarget

  const reasons: string[] = []
  let score = 0
  const add = (points: number, reason: string): void => {
    score += points
    reasons.push(reason)
  }

  if (codebase) add(1, 'codebase context')
  if (wholeScope) add(3, 'whole-codebase scope')
  if (readVerb) add(1, 'read/inspect verb')
  if (synthesisVerb) add(1, 'synthesis verb')
  if (readmeTarget) add(1, 'README/docs target')
  if (howItWorks) add(1, 'how-it-works request')
  if (summarizeScope) add(1, 'codebase summary request')
  if (thorough) add(1, 'thoroughness signal')
  if (explicitDeep) add(2, 'explicit deep task')
  if (auditVerb) add(1, 'audit/review verb')
  if (issueTarget) add(1, 'issue/risk target')
  if (researchVerb) add(1, 'research/compare verb')
  if (researchScope) add(1, 'research scope')
  if (parallel) add(2, 'parallel/independent work')
  if (mutationCount >= 2) add(1, 'multiple change verbs')
  if (focusedTarget) add(-2, 'focused single target')

  const auditCondition = (
    (explicitDeep && (codebase || wholeScope || issueTarget))
    || (auditVerb && issueTarget && (codebase || wholeScope))
    || (auditVerb && wholeScope)
  ) && !focusedTarget
  const researchCondition = researchVerb && researchScope && !codebase && mutationCount === 0
  const synthesisCondition = !focusedTarget && (
    (wholeScope && codebase)
    || (readVerb && codebase)
    || (readmeTarget && (codebase || readVerb || wholeScope))
    || (howItWorks && codebase && (wholeScope || readVerb || thorough))
    || (summarizeScope && codebase)
  )
  const multiPartCondition = parallel && mutationCount > 0 && !auditCondition

  if (auditCondition) {
    add(2, 'category: audit')
    const count = childCount(score, 7)
    const plan = buildPlan(count, AUDIT_ASSIGNMENTS, 'Findings only: keep the workspace read-only unless the user explicitly asks for fixes.')
    return {
      category: 'codebase-audit',
      difficulty: 'complex',
      delegation: 'required',
      score,
      reason: reasons.join(', '),
      plan,
    }
  }
  if (synthesisCondition) {
    add(2, 'category: codebase synthesis')
    const count = childCount(score, 8)
    const plan = buildPlan(count, SYNTHESIS_ASSIGNMENTS, 'Keep the final artifact write (for example README.md) in the parent after collecting findings.')
    return {
      category: 'codebase-understanding',
      difficulty: 'complex',
      delegation: 'required',
      score,
      reason: reasons.join(', '),
      plan,
    }
  }
  if (researchCondition) {
    add(1, 'category: multi-angle research')
    const count = childCount(score, 5)
    const plan = buildPlan(count, RESEARCH_ASSIGNMENTS, 'The parent synthesizes the final answer and cites the collected sources.')
    return {
      category: 'multi-angle-research',
      difficulty: 'complex',
      delegation: score >= 4 ? 'required' : 'recommended',
      score,
      reason: reasons.join(', '),
      plan,
    }
  }
  if (multiPartCondition) {
    add(2, 'category: multi-part change')
    const count = childCount(score, 7)
    const plan = buildPlan(count, MULTI_PART_ASSIGNMENTS, 'Assign distinct files to implement children; the parent integrates the diff and runs relevant checks.')
    return {
      category: 'multi-part-change',
      difficulty: 'complex',
      delegation: 'recommended',
      score,
      reason: reasons.join(', '),
      plan,
    }
  }
  if (mutationCount > 0) {
    return {
      category: 'focused-change',
      difficulty: focusedTarget || score <= 2 ? 'simple' : 'standard',
      delegation: 'none',
      score: Math.max(0, score),
      reason: reasons.length === 0 ? 'focused change request' : reasons.join(', '),
      plan: null,
    }
  }
  const isQuestion = text.endsWith('?') || /^(?:what|how|why|when|where|who|which|is|are|can|could|should|would|do|does|did|explain|describe)\b/iu.test(text)
  if (isQuestion) {
    return {
      category: 'quick-question',
      difficulty: 'simple',
      delegation: 'none',
      score: Math.max(0, score),
      reason: reasons.length === 0 ? 'direct question' : reasons.join(', '),
      plan: null,
    }
  }
  return {
    category: 'general',
    difficulty: score >= 2 ? 'standard' : 'simple',
    delegation: 'none',
    score: Math.max(0, score),
    reason: reasons.length === 0 ? 'general request' : reasons.join(', '),
    plan: null,
  }
}
