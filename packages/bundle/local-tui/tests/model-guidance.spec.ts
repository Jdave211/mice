import { describe, expect, it } from 'vitest'
import { CONNECTOR_CATALOG } from '../src/connectors.ts'
import {
  AUTOMATION_GUIDANCE_SECTION,
  CONNECTOR_GUIDANCE_SECTION,
  CONNECTOR_IDS,
  HARNESS_MEMORY_SEEDS,
  HARNESS_MEMORY_VERSION,
  HARNESS_SELF_SECTION,
  OFFICE_GUIDANCE_SECTION,
  SMALL_MODEL_PLAYBOOK_SECTION,
  automationGuidance,
  connectorUsageGuidance,
  harnessSelfGuidance,
  officeUsageGuidance,
  smallModelPlaybookGuidance,
} from '../src/model-guidance.ts'

describe('model guidance for connectors and Office tools', () => {
  it('describes on-demand MCP loading, connector states, and missing-connector commands', () => {
    expect(CONNECTOR_GUIDANCE_SECTION).toBe('tool:mcp-connectors')
    expect(CONNECTOR_IDS).toEqual(CONNECTOR_CATALOG.map(connector => connector.id))
    const none = connectorUsageGuidance([])
    expect(none).toContain('mcp__<server>__load_tools')
    expect(none).toContain('No hosted connectors are connected yet.')
    expect(none).toContain('/connect <id>')
    expect(none).toContain('list_mcp_resources')
    expect(none).toContain('untrusted external data')
    expect(none).toContain('Do not say you will use a tool or connector without actually calling it')
    const connected = connectorUsageGuidance(['github', 'notion', 'notion', 'custom-server'])
    expect(connected).toContain('Connected hosted connectors: GitHub (github), Notion (notion).')
    expect(connected).not.toContain('custom-server')
  })

  it('guides the model to load the office skill before using Office tools', () => {
    expect(OFFICE_GUIDANCE_SECTION).toBe('tool:local-office')
    const office = officeUsageGuidance()
    expect(office).toContain('`skill` tool with `name: "office"`')
    expect(office).toContain('document_render')
    expect(office).toContain('document_convert')
    expect(office).toContain('document_recalculate')
    expect(office).toContain('convert_document')
    expect(office).toContain('keep originals unless asked to overwrite')
  })
  it('describes the Mice harness, its commands, and tool-versus-slash-command actions', () => {
    expect(HARNESS_SELF_SECTION).toBe('harness:self')
    expect(HARNESS_MEMORY_VERSION).toContain('mice-harness-memory')
    const guidance = harnessSelfGuidance()
    expect(guidance).toContain('local-first terminal coding harness for Ollama and quantized models')
    expect(guidance).toContain('cannot execute them yourself')
    expect(guidance).toContain('/models delete <tag>')
    expect(guidance).toContain('never delete the model you are currently running on via bash')
    expect(guidance).toContain('Local web artifacts')
    expect(guidance).toContain('serve_http')
    expect(guidance).toContain('browser_wait')
    expect(guidance).toContain('read_image')
    expect(guidance).toContain('127.0.0.1')
    expect(guidance).toContain('/connect [id|<id> off]')
    expect(guidance).toContain('/browser [status|on|off|install]')
    expect(guidance).toContain('/open <path|url>')
    expect(guidance).toContain('open (native files/folders/websites on the device)')
    expect(guidance).toContain('/model <tag> (installed only; /models use <tag> downloads)')
    expect(HARNESS_MEMORY_SEEDS[1]?.text).toContain('/model <tag> switches only an already-installed model')
    expect(HARNESS_MEMORY_SEEDS[1]?.text).toContain('arrow-key picker in a terminal')
    expect(HARNESS_MEMORY_SEEDS[3]?.text).toContain('/browser install')
    expect(HARNESS_MEMORY_SEEDS[7]?.text).toContain('/browser install')
    expect(HARNESS_MEMORY_SEEDS[7]?.text).toContain('dashboards/charts/images/HTML demos')
    expect(HARNESS_MEMORY_SEEDS[7]?.text).toContain('browser_navigate')
    expect(guidance).toContain('Never invent commands')
    expect(guidance).toContain('Never describe a project, repo, folder, or codebase from its name or path alone')
    expect(guidance).toContain('first search and read the actual files')
    expect(guidance).toContain('unrestricted file access')
    expect(guidance).toContain('`write` and `edit` using workspace-relative paths')
    expect(HARNESS_MEMORY_SEEDS.map(seed => seed.title)).toEqual([
      'Mice harness: identity',
      'Mice harness: model commands',
      'Mice harness: workspace files',
      'Mice harness: actions',
      'Mice harness: subagents and automations',
      'Mice harness: Hugging Face models',
      'Mice harness: connectors',
      'Mice harness: capabilities',
    ])
    expect(HARNESS_MEMORY_SEEDS[0]?.kind).toBe('profile')
    for (const seed of HARNESS_MEMORY_SEEDS) expect(seed.text.length).toBeLessThanOrEqual(460)
  })

  it('keeps the always-present harness guidance compact for local context windows', () => {
    const total = harnessSelfGuidance().length
      + smallModelPlaybookGuidance().length
      + automationGuidance().length
      + connectorUsageGuidance([]).length
      + officeUsageGuidance().length
    expect(total).toBeLessThanOrEqual(6000)
  })

  it('provides a compact small-model coding playbook for orientation, reproduction, feedback, and verification', () => {
    expect(SMALL_MODEL_PLAYBOOK_SECTION).toBe('harness:small-model-playbook')
    const playbook = smallModelPlaybookGuidance()
    expect(playbook).toContain('repo_map')
    expect(playbook).toContain('Reproduce')
    expect(playbook).toContain('edit feedback')
    expect(playbook).toContain('structured failure feedback')
    expect(playbook).toContain('Ground claims')
    expect(playbook.split('\n')).toHaveLength(7)
  })

  it('explains schedule creation, RRULE authoring, targets, and conditional prompts', () => {
    expect(AUTOMATION_GUIDANCE_SECTION).toBe('tool:mice-automations')
    const guidance = automationGuidance()
    expect(guidance).toContain('schedule_create')
    expect(guidance).toContain('this_session')
    expect(guidance).toContain('new_once')
    expect(guidance).toContain('RRULE:FREQ=WEEKLY;BYDAY=MO,WE,SA')
    expect(guidance).toContain('below -15°C')
    expect(guidance).toContain('schedule_edit')
    expect(guidance).toContain('Only create, edit, pause, resume, or delete')
  })
})
