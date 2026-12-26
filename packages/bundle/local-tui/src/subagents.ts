/**
 * Mice model-facing parallel subagent tool. One call starts a batch of
 * independent spawn children with role-specific instructions and returns their
 * names immediately; the subagent runtime delivers completion notices later.
 * @module @mice-ai/mice-local-tui/subagents
 */

import type { Agent } from '@mice-ai/mice-agent'
import type { ToolDefinition } from '@mice-ai/mice-tools'
import { ToolArgsError, ToolContextUnavailableError, defineTool } from '@mice-ai/mice-tools'
import type { ContentBlock } from '@mice-ai/mice-llm'
import type {
  SubagentActivation,
  SubagentActivationSpec,
} from '@mice-ai/mice-subagent'
import { compactText } from './render.ts'
import {
  renderRoleProcedures,
  type RoleProcedure,
  type RoleProcedureStore,
} from './role-procedures.ts'

/** Roles accepted by the Mice `subagents` tool. */
export const SUBAGENT_ROLES = ['general', 'investigate', 'research', 'implement', 'review'] as const

/** One role name accepted by the Mice `subagents` tool. */
export type SubagentRole = (typeof SUBAGENT_ROLES)[number]

/** Static Mice tool names considered by role profiles; dynamic MCP names are not listed. */
const ROLE_STATIC_TOOLS = [
  'read', 'read_image', 'write', 'edit', 'glob', 'grep', 'bash', 'project_search', 'repo_map',
  'web_search', 'web_fetch',
  'browser_navigate', 'browser_snapshot', 'browser_click', 'browser_type', 'browser_press_key', 'browser_scroll', 'browser_back', 'browser_wait', 'browser_screenshot',
  'memory_search', 'memory_save', 'memory_forget', 'todo_write', 'subagents',
  'schedule_create', 'schedule_list', 'schedule_view', 'schedule_edit',
  'convert_document', 'read_document', 'skill', 'document_render', 'document_convert', 'document_recalculate',
  'serve_http', 'add_mcp_server', 'open',
] as const

/** One role's prompt, tool policy, and explicit output contract. */
export interface RoleProfile {
  /** Short imperative role guidance injected before the task prompt. */
  readonly prompt: string
  /** Explicit result/evidence contract returned to the parent. */
  readonly outputContract: string
  /** Static tools this role may call; everything else is denied before the first request. */
  readonly allowedTools: readonly string[]
}

/** Role-specific profile: prompt, output contract, and restricted tool catalog. */
export const ROLE_PROFILES: Record<SubagentRole, RoleProfile> = {
  general: {
    prompt: 'Complete the delegated task directly and return a concise concrete result. Use tools only when the task requires reading, changing, or running something; if the task only asks for a reply or explanation, answer directly without calling tools. For visual, design, PDF, Office, or UI work, render and visually inspect the actual output (document_render, or browser_screenshot then read_image) before claiming style or layout is preserved.',
    outputContract: 'Return the direct outcome, concrete evidence or file paths, and any verification/limitations. For visual work name the rendered pages/screenshots inspected; state unverified limits instead of claiming fidelity. Do not wander outside the assigned task.',
    allowedTools: [
      'read', 'read_image', 'glob', 'grep', 'write', 'edit', 'bash', 'project_search', 'repo_map',
      'web_search', 'web_fetch', 'browser_navigate', 'browser_snapshot', 'browser_click', 'browser_type', 'browser_press_key', 'browser_scroll', 'browser_back', 'browser_wait', 'browser_screenshot',
      'memory_search', 'memory_save', 'memory_forget', 'todo_write',
      'read_document', 'convert_document', 'skill', 'document_render', 'document_convert', 'document_recalculate', 'serve_http',
    ],
  },
  investigate: {
    prompt: 'Investigate code, files, logs, or behavior carefully. Read relevant sources with read/glob/grep, trace causes, and return concise evidence-backed findings with file paths and specific recommendations. For documents or visual design checks, load the office skill and inspect rendered pages with document_render; never claim layout, fonts, or styling are preserved without inspecting rendered images. Do not modify files.',
    outputContract: 'Findings first; each finding names file path(s), observed evidence, impact, and recommendation. State unknowns or blocked checks explicitly. For visual checks name the rendered pages/images inspected. Never edit files or claim visual fidelity or checks you did not verify.',
    allowedTools: [
      'read', 'read_image', 'glob', 'grep', 'project_search', 'repo_map', 'web_search', 'web_fetch',
      'browser_navigate', 'browser_snapshot', 'browser_press_key', 'browser_scroll', 'browser_back', 'browser_wait', 'browser_screenshot', 'memory_search', 'todo_write',
      'read_document', 'skill', 'document_render',
    ],
  },
  research: {
    prompt: 'Do thorough research using web_search and web_fetch (and browser tools if enabled). Search multiple targeted queries, fetch primary sources, verify dates and claims, compare sources, cite URLs, and return a concise synthesis with uncertainties. When asked to remember verified findings, save a concise fact/procedure with memory_save including URLs and dates. Do not modify files.',
    outputContract: 'Concise synthesis with a Sources section; every external claim has a URL and publication/access date. Separate verified facts, conflicts, and uncertainty; never invent URLs or unsupported facts.',
    allowedTools: [
      'read', 'glob', 'grep', 'project_search', 'repo_map', 'web_search', 'web_fetch',
      'browser_navigate', 'browser_snapshot', 'browser_click', 'browser_type', 'browser_press_key', 'browser_scroll', 'browser_back', 'browser_wait', 'browser_screenshot',
      'memory_search', 'memory_save', 'todo_write',
      'read_document',
    ],
  },
  implement: {
    prompt: 'Implement the requested change in the workspace. Read before editing, use workspace-relative paths exactly as given (never add a leading slash or invent absolute paths), make minimal focused changes, run the relevant checks or tests, and return a concise summary of changed files and verification. For visual/design or PDF/Office conversion work, load the office skill, render the saved output with document_render, and inspect the rendered images against the source before claiming fidelity. Preserve unrelated work.',
    outputContract: 'List changed workspace-relative files and what changed, checks/tests actually run with results, and unresolved issues or limitations. For visual work name the rendered pages/images inspected and state unverified layout/style limits; never claim checks or visual fidelity passed without tool evidence.',
    allowedTools: [
      'read', 'read_image', 'glob', 'grep', 'write', 'edit', 'bash', 'project_search', 'repo_map',
      'memory_search', 'memory_save', 'todo_write',
      'read_document', 'convert_document', 'skill', 'document_render', 'document_convert', 'document_recalculate', 'serve_http',
    ],
  },
  review: {
    prompt: 'Review the specified code or change for concrete bugs, regressions, security issues, and missing tests. Read files with read/glob/grep only; return prioritized findings with file paths and reasoning. For design or document fidelity reviews, load the office skill and inspect rendered pages with document_render before claiming styling is preserved; state limits when visual inspection is unavailable. Do not modify files.',
    outputContract: 'Prioritized findings by severity (blocker/high/medium/low), each with file path/region, why it matters, and a concrete scenario or missing test. For visual reviews cite rendered pages/images inspected and never claim style fidelity without visual evidence. If no findings, state exactly what was checked.',
    allowedTools: [
      'read', 'read_image', 'glob', 'grep', 'project_search', 'repo_map', 'web_search', 'web_fetch',
      'browser_navigate', 'browser_snapshot', 'browser_press_key', 'browser_scroll', 'browser_back', 'browser_wait', 'browser_screenshot', 'memory_search', 'todo_write',
      'read_document', 'skill', 'document_render',
    ],
  },
}

/**
 * Build the tool-restriction deny list for one role.
 * @param role - child role whose static allowlist applies.
 * @param knownTools - currently mounted tool names, including dynamic MCP tools.
 * @returns every static or dynamically mounted tool outside that role's allowlist.
 */
export function roleToolDenials(role: SubagentRole, knownTools: readonly string[] = []): string[] {
  const allowed = new Set(ROLE_PROFILES[role].allowedTools)
  return [...new Set([...ROLE_STATIC_TOOLS, ...knownTools])].filter(tool => !allowed.has(tool))
}


const ROLE_LABELS: Record<SubagentRole, string> = {
  general: 'General task',
  investigate: 'Investigate',
  research: 'Web research',
  implement: 'Implement',
  review: 'Code review',
}

const SUBAGENT_NAME = /^[a-z][a-z0-9-]{0,31}$/u

/** Minimal subagent service surface used by the Mice batch tool. */
export interface SubagentLauncher {
  /** Current shared concurrency limit for one subagent tree. */
  readonly maxActiveSubagents: number
  /** Resolve the delegation depth cap for a new child. */
  resolveMaxDepth(configured?: number | 'provider-managed'): number | undefined
  /** Start one parent-delivered activation and return its published identity. */
  startActivation(spec: SubagentActivationSpec): Promise<SubagentActivation>
}

/** One model-supplied task entry in a `subagents` batch. */
export interface SubagentTaskInput {
  /** Role instruction applied to the child. */
  readonly role: SubagentRole
  /** Self-contained task prompt. */
  readonly task: string
  /** Optional unique short child name. */
  readonly name?: string
}

/** One active batch entry tracked for rollback if a later start fails. */
interface StartedSubagent {
  readonly activation: SubagentActivation
  readonly role: SubagentRole
  readonly procedures: readonly RoleProcedure[]
}

/** Optional lazy role-playbook store used when spawning delegated children. */
export interface SubagentsToolOptions {
  /** Lazy role procedure store; omitted disables playbook retrieval and outcome stats. */
  readonly procedures?: RoleProcedureStore | undefined
  /** Current tool names visible to the parent; used to deny dynamically mounted MCP/plugin tools not on a role allowlist. */
  readonly knownToolNames?: ((parent: Agent) => readonly string[]) | undefined
}

function taskPrompt(role: SubagentRole, task: string, procedures: readonly RoleProcedure[] = []): string {
  const profile = ROLE_PROFILES[role]
  const playbooks = renderRoleProcedures(procedures)
  return `Task (do this now):\n${task}\n\nRole: ${role}\n${profile.prompt}\n\nOutput contract: ${profile.outputContract}${playbooks === '' ? '' : `\n\n${playbooks}`}\n\nWork autonomously without asking questions. Use workspace-relative paths for file tools (for example src/app.js), never absolute or leading-slash paths, and never repeat an identical failing tool call. Return your final result directly. Keep the result concise (under 1200 words).`
}

function validateTasks(
  tasks: readonly SubagentTaskInput[],
  limit: number,
): Array<{ readonly role: SubagentRole; readonly task: string; readonly name?: string }> {
  if (tasks.length === 0) throw new ToolArgsError(['tasks must contain at least one task'])
  if (tasks.length > limit) {
    throw new ToolArgsError([`tasks may contain at most ${String(limit)} tasks (current subagent concurrency limit)`])
  }
  const names = new Set<string>()
  return tasks.map((item, index) => {
    const task = item.task.trim()
    if (task === '') throw new ToolArgsError([`tasks[${index}].task must be a non-empty string`])
    const rawName = item.name?.trim()
    let name: string | undefined
    if (rawName !== undefined && rawName !== '') {
      if (!SUBAGENT_NAME.test(rawName) || rawName === 'lead') {
        throw new ToolArgsError([
          `tasks[${index}].name must be a short lower-case name ([a-z][a-z0-9-]{0,31}) and cannot be "lead"`,
        ])
      }
      if (names.has(rawName)) throw new ToolArgsError([`tasks[${index}].name duplicates "${rawName}"`])
      names.add(rawName)
      name = rawName
    }
    return { role: item.role, task, ...(name === undefined ? {} : { name }) }
  })
}

/**
 * Create the Mice `subagents` tool over the Host subagent service.
 * @param subagents - subagent launcher service used to start child activations.
 * @param options - optional lazy role procedure store.
 * @returns a tool definition ready for the scoped tool registry.
 */
export function createSubagentsTool(subagents: SubagentLauncher, options: SubagentsToolOptions = {}): ToolDefinition {
  return defineTool({
    name: 'subagents',
    description:
      'Start one or more independent background subagents in parallel. Each task runs in its own context with the '
      + 'same workspace and tools; this call returns child names immediately, and completion notices arrive later. '
      + 'Use role "investigate" for codebase diagnosis, "research" for thorough cited web research, "implement" for '
      + 'a scoped code change, "review" for a read-only review, or "general" for anything else. Write each task as a '
      + 'complete self-contained instruction; children do not see this conversation.',
    parameters: {
      tasks: {
        type: 'array',
        required: true,
        description: '1-8 independent tasks to run in parallel; each task starts one subagent.',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            role: {
              type: 'string',
              required: true,
              enum: [...SUBAGENT_ROLES],
              description: 'Task role: general | investigate | research | implement | review.',
            },
            task: {
              type: 'string',
              required: true,
              description: 'Complete self-contained instructions for the subagent, including what to inspect or change and what to return.',
            },
            name: {
              type: 'string',
              description: 'Optional unique child name: lower-case letters, digits, hyphens; starts with a letter; max 32 chars.',
            },
          },
        },
      },
    },
    output: {
      schema: { type: 'string' as const },
      render: (_args: unknown, value: string) => [{ type: 'text' as const, text: value }],
    },
    guidance: {
      section: 'tool:mice-subagents',
      order: 'TOOL_SUBAGENT',
      text: 'Use `subagents` to run complex independent work in parallel: codebase investigation, thorough web research, read-only review, or scoped implementation. Put all independent tasks in one `subagents` call with a self-contained task prompt per child. Children run in the background; end your turn with a brief status unless you have unrelated work, and completion notices will start your next turn. Never poll subagents with job_list, job_output, job_wait, or job_kill. Do not delegate work you can finish immediately, do not duplicate a child\'s task, and do not call `subagents` from inside a delegated task. For high-stakes research, verify findings in a fresh reviewer/research child or against primary sources before relying on them. For deep codebase exploration, audits, multi-angle reviews, or independent parallel work, proactively call `subagents` with 2-3 self-contained tasks and choose the roles yourself; the user does not need to say "subagents" or give a count. Subagents cannot manage scheduled tasks and their approval prompts are disabled, so keep tasks within the current workspace permissions. Before your final answer, collect the needed child results, inspect any integrated changes, and run relevant tests.',
      retirement: 'Subagent delegation is no longer available; do not claim to start subagents.',
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const parent = exec.agent
      if (parent === undefined) {
        throw new ToolContextUnavailableError('subagents tool requires a calling agent (exec.agent was undefined)')
      }
      const prepared = validateTasks(args.tasks as readonly SubagentTaskInput[], subagents.maxActiveSubagents)
      const maxDepth = subagents.resolveMaxDepth()
      const started: StartedSubagent[] = []
      try {
        for (const item of prepared) {
          let procedures: readonly RoleProcedure[] = []
          if (options.procedures !== undefined) {
            try {
              procedures = await options.procedures.search(item.role, item.task, 3)
            } catch (_roleProcedureSearchFailed) {
              // Playbook recall is optional; a damaged store must not block delegation.
              procedures = []
            }
          }
          const prompt: ContentBlock[] = [{ type: 'text', text: taskPrompt(item.role, item.task, procedures) }]
          const denied = roleToolDenials(item.role, options.knownToolNames?.(parent) ?? [])
          const activation = await subagents.startActivation({
            provider: 'spawn',
            label: `${ROLE_LABELS[item.role]}: ${compactText(item.task, 48)}`,
            ...(item.name === undefined ? {} : { name: item.name }),
            prompt,
            parent,
            ...(maxDepth === undefined ? {} : { maxDepth }),
            ...(denied.length === 0 ? {} : { toolFilter: { deny: denied } }),
            signal: exec.signal,
            delivery: 'parent',
          })
          started.push({ activation, role: item.role, procedures })
          if (options.procedures !== undefined) {
            const store = options.procedures
            void activation.result.then((result) => {
              for (const procedure of procedures) {
                void store.recordOutcome(procedure.id, result.stopReason === 'completed' && result.output.length > 0).catch(() => undefined)
              }
            }).catch(() => undefined)
          }
        }
      } catch (error: unknown) {
        await Promise.allSettled(started.map(item => item.activation.dispose()))
        throw error
      }
      const lines = [
        `Started ${String(started.length)} subagent${started.length === 1 ? '' : 's'} in parallel:`,
        ...started.map(item => `- ${item.activation.name} (${item.role})`),
        'End your turn now with a brief status unless you have unrelated work that does not depend on them. Completion notices arrive automatically and start your next turn; do not call job_list, job_output, job_wait, job_kill, or subagents to check on them. Collect results from the notices before your final answer.',
      ]
      return lines.join('\n')
    },
    presentCall: args => ({
      card: 'generic',
      title: `subagents (${String(args.tasks.length)})`,
      kind: 'other',
    }),
  })
}
