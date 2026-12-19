import { describe, expect, it } from 'vitest'
import { CONNECTOR_CATALOG, findConnector, renderConnectorCatalog } from '../src/connectors.ts'
import { createPalette } from '../src/render.ts'

describe('terminal connector catalog', () => {
  it('curates unique remote tools across developer, collaboration, and Google Workspace groups', () => {
    const ids = CONNECTOR_CATALOG.map(connector => connector.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids).toEqual(expect.arrayContaining(['github', 'linear', 'sentry', 'vercel', 'supabase', 'firecrawl', 'stripe', 'figma', 'notion', 'dropbox', 'slack', 'gmail', 'google-calendar', 'google-drive', 'apple-music']))
    expect(findConnector('firecrawl')?.name).toBe('Firecrawl')
    expect(findConnector('stripe')?.name).toBe('Stripe')
    expect(findConnector('apple-music')?.name).toBe('Apple Music')
    expect(findConnector('github')?.name).toBe('GitHub')
    expect(findConnector('google-dr')?.id).toBe('google-drive')
    expect(findConnector('goog')).toBeUndefined()
    expect(findConnector('missing')).toBeUndefined()
    for (const connector of CONNECTOR_CATALOG) {
      expect(connector.description.length).toBeGreaterThan(0)
      if (connector.auth.kind === 'oauth') {
        expect(connector.auth.url).toMatch(/^https:\/\//u)
      } else if (connector.auth.kind === 'token') {
        expect(connector.auth.url).toMatch(/^https:\/\//u)
        expect(connector.auth.credentialRef).toMatch(/^[A-Z_]+$/u)
        expect(connector.auth.tokenUrl).toMatch(/^https:\/\//u)
      } else {
        expect(connector.auth.command.length).toBeGreaterThan(0)
        expect(connector.auth.label.length).toBeGreaterThan(0)
      }
    }
  })

  it('renders grouped connectors with status glyphs and connect commands', () => {
    const output = renderConnectorCatalog([
      { id: 'github', state: 'connected', toolCount: 14 },
      { id: 'linear', state: 'connecting' },
      { id: 'notion', state: 'authorizing', detail: 'browser sign-in open' },
      { id: 'slack', state: 'needs-setup', detail: 'Slack app setup needed' },
      { id: 'gmail', state: 'error', detail: 'token expired' },
      { id: 'firecrawl', state: 'available', detail: 'token needed (FIRECRAWL_API_KEY)' },
      { id: 'stripe', state: 'available', detail: 'browser sign-in' },
      { id: 'apple-music', state: 'available', detail: 'local Apple Music MCP via uvx' },
    ], createPalette(false))
    expect(output).toContain('▸ mice · connectors')
    expect(output).toContain('DEVELOPER')
    expect(output).toContain('PRODUCTIVITY')
    expect(output).toContain('COMMUNICATION')
    expect(output).toContain('GOOGLE WORKSPACE')
    expect(output).toContain('MEDIA')
    expect(output).toContain('connected · 14 tools')
    expect(output).toContain('connecting')
    expect(output).toContain('browser sign-in open')
    expect(output).toContain('Slack app setup needed')
    expect(output).toContain('failed · token expired')
    expect(output).toContain('ready to connect')
    expect(output).toContain('/connect github')
    expect(output).toContain('/connect firecrawl')
    expect(output).toContain('/connect stripe')
    expect(output).toContain('/connect apple-music')
    expect(output).toContain('local Apple Music MCP via uvx')
    expect(output).toContain('office skill (PDF/Word/Excel/PPT)')
  })
})
