import { describe, expect, it } from 'vitest'
import {
  compactDirectory,
  compactText,
  createMarkdownStream,
  createPalette,
  errorMessage,
  formatDuration,
  formatMarkdownText,
  stripMarkdown,
  parseSlashCommand,
  previewToolArguments,
  renderBanner,
  renderHelp,
  renderModelLine,
} from '../src/render.ts'
import { MOUSE_LOGO_WIDTH, renderMouseArt } from '../src/mouse-art.ts'

describe('terminal rendering helpers', () => {
  it('emits ANSI styling only when color is enabled', () => {
    const color = createPalette(true)
    const plain = createPalette(false)
    expect(color.bold('x')).toContain('\x1b[1m')
    expect(color.italic('x')).toContain('\x1b[3m')
    expect(color.dim('x')).toContain('\x1b[2m')
    expect(color.cyan('x')).toContain('\x1b[36m')
    expect(color.green('x')).toContain('\x1b[32m')
    expect(color.yellow('x')).toContain('\x1b[33m')
    expect(color.red('x')).toContain('\x1b[31m')
    expect(color.magenta('x')).toContain('\x1b[35m')
    expect(color.clearScreen).toContain('\x1b[2J')
    expect(plain.bold('x')).toBe('x')
    expect(plain.italic('x')).toBe('x')
    expect(plain.clearScreen).toBe('')
  })

  it('compacts whitespace and bounds previews', () => {
    expect(compactText('  hello\n  world  ')).toBe('hello world')
    expect(compactText('abcdefghij', 5)).toBe('abcd…')
  })

  it('previews identifiable tool arguments', () => {
    expect(previewToolArguments('{"command":"npm test"}')).toBe('npm test')
    expect(previewToolArguments('{"file_path":"/tmp/a.ts"}')).toBe('/tmp/a.ts')
    expect(previewToolArguments('{"path":"src/index.ts"}')).toBe('src/index.ts')
    expect(previewToolArguments('{"pattern":"**/*.ts"}')).toBe('**/*.ts')
    expect(previewToolArguments('{"query":"mice"}')).toBe('mice')
    expect(previewToolArguments('{"other":1}')).toBe('{"other":1}')
    expect(previewToolArguments('not json')).toBe('not json')
    expect(previewToolArguments('[1,2]')).toBe('[1,2]')
  })

  it('parses slash commands and leaves prose untouched', () => {
    expect(parseSlashCommand('/help')).toEqual({ name: 'help', argument: '' })
    expect(parseSlashCommand('  /model qwen3.5:4b  ')).toEqual({ name: 'model', argument: 'qwen3.5:4b' })
    expect(parseSlashCommand('/Exit')).toEqual({ name: 'exit', argument: '' })
    expect(parseSlashCommand('hello')).toBeUndefined()
    expect(parseSlashCommand('/')).toEqual({ name: '', argument: '' })
  })

  it('compacts directory labels for the banner', () => {
    expect(compactDirectory('/work')).toBe('/work')
    expect(compactDirectory('')).toBe('')
    expect(compactDirectory('/Users/me/Desktop/projects/cfa', '/Users/me/')).toBe('~/Desktop/projects/cfa')
    expect(compactDirectory('/Users/me', '/Users/me')).toBe('~')
    expect(compactDirectory('/private/var/folders/x/T/opencode/mice-rps-demo4/workspace', '/Users/me')).toBe('…/mice-rps-demo4/workspace')
    expect(compactDirectory('/a/very-long-single-directory-name')).toBe('/a/very-long-single-directory-name')
  })

  it('renders banner, help, and model lines', () => {
    const palette = createPalette(false)
    const banner = renderBanner({
      model: 'qwen3.5:4b',
      provider: 'local',
      contextWindow: 16384,
      cwd: '/work',
      sessionId: 'session-1',
      resumed: true,
    }, palette)
    expect(banner).toContain('Mice')
    expect(banner).toContain('qwen3.5:4b')
    expect(banner).toContain('ctx 16384')
    expect(banner).toContain('/work')
    expect(banner).toContain('session-1')
    expect(banner).toContain('(resumed)')
    expect(renderBanner({ model: 'm', provider: 'local', cwd: '/w', sessionId: 's', resumed: false }, palette)).not.toContain('ctx')

    const narrow = renderBanner({
      model: 'qwen3.5:4b',
      provider: 'local',
      cwd: '/Users/me/Desktop/projects/cfa',
      sessionId: 'session-12345678-1234-5678-9abc-def012345678',
      title: 'CFA study project overview',
      resumed: false,
      taskMode: 'coding',
      toolCount: 30,
    }, palette, { columns: 76, homeDirectory: '/Users/me' })
    expect(narrow).toContain('session CFA study project overview')
    expect(narrow).toContain('/Users/me/Desktop/projects/cfa'.replace('/Users/me', '~'))
    expect(narrow).toContain('id      session-12345678-1234-5678-9abc-def012345678')
    for (const line of narrow.split('\n')) expect(line.length).toBeLessThanOrEqual(76)

    const longTitle = renderBanner({
      model: 'qwen3.5:4b',
      provider: 'local',
      cwd: '/private/var/folders/x/T/opencode/mice-rps-demo4/workspace',
      sessionId: 'session-12345678-1234-5678-9abc-def012345678',
      title: 'A very long generated session title that must be clipped safely',
      resumed: true,
      taskMode: 'coding',
      toolCount: 30,
    }, palette, { columns: 120 })
    for (const line of longTitle.split('\n')) expect(line.length).toBeLessThanOrEqual(120)
    expect(longTitle).toContain('…/mice-rps-demo4/workspace')
    expect(longTitle).toContain('(resumed)')
    expect(banner).toContain('▀')
    expect(banner).toContain('█')
    const help = renderHelp(palette)
    expect(help).toContain('/model [tag|use <tag>|available]')
    expect(help).toContain('/models [use|pull|delete <tag>|recommend [task]|guide]')
    expect(help).toContain('/connect [id|id off]')
    expect(help).toContain('/plugin')
    expect(help).toContain('/open <path|url>')
    expect(help).toContain('/exit, /quit')
    expect(renderModelLine('qwen3.5:4b', '4.5B · nvfp4', true, palette)).toContain('* qwen3.5:4b')
    expect(renderModelLine('other', undefined, false, palette)).toBe('  other\n')
  })

  it('renders the pixel mouse mark in plain and truecolor terminal modes', () => {
    const plain = renderMouseArt(false)
    expect(plain.length).toBeGreaterThan(4)
    expect(plain.every(line => line.length === MOUSE_LOGO_WIDTH)).toBe(true)
    expect(plain.join('\n')).toContain('▀')
    expect(plain.join('\n')).toContain('█')
    const colored = renderMouseArt(true)
    expect(colored[0]).toContain('\x1b[38;2;')
    expect(colored[0]).toContain('48;2;')
    expect(colored[0]).toMatch(/\x1b\[0m$/u)
  })

  it('renders markdown indicators as terminal text without raw markers', () => {
    const plain = createPalette(false)
    expect(formatMarkdownText('**bold** and *italic* and `code`', plain)).toBe('bold and italic and code')
    expect(formatMarkdownText('# Title\n\n- item\n> quote\n[site](https://x.test)', plain)).toBe('Title\n\n- item\nquote\nsite (https://x.test)')
    expect(formatMarkdownText('| a | b |\n| --- | --- |\n| 1 | 2 |', plain)).toBe('a  b\n1  2')
    expect(formatMarkdownText('```js\nconst x = 1\n```\nDone', plain)).toBe('const x = 1\nDone')
    expect(formatMarkdownText('[https://x.test](https://x.test)', plain)).toBe('https://x.test')
    expect(stripMarkdown('### Heading\n**bold**')).toBe('Heading\nbold')
    expect(stripMarkdown('2 * 3 * 4 and snake_case_name')).toBe('2 * 3 * 4 and snake_case_name')
    const color = createPalette(true)
    expect(formatMarkdownText('**bold** `code`', color)).toContain('\x1b[1mbold\x1b[0m')
    expect(formatMarkdownText('**bold** `code`', color)).toContain('\x1b[36mcode\x1b[0m')
    const stream = createMarkdownStream(color)
    expect(stream.push('**bo')).toBe('')
    expect(stream.push('ld**\n')).toContain('\x1b[1mbold\x1b[0m')
    expect(stream.flush()).toBe('')
    expect(stream.push('tail')).toBe('')
    expect(stream.flush()).toBe('tail')
  })

  it('formats elapsed durations', () => {
    expect(formatDuration(0)).toBe('0ms')
    expect(formatDuration(850)).toBe('850ms')
    expect(formatDuration(4200)).toBe('4.2s')
    expect(formatDuration(72_000)).toBe('1m 12s')
  })

  it('formats unknown thrown values', () => {
    expect(errorMessage(new Error('boom'))).toBe('boom')
    expect(errorMessage('plain')).toBe('plain')
  })
})
