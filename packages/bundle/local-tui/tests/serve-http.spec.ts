import { createServer } from 'node:net'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createServeHttpTool, runServeHttp } from '../src/serve-http.ts'

const cleanup: Array<() => Promise<void>> = []

afterEach(async () => {
  for (const task of cleanup.splice(0)) await task()
})

async function freePort(): Promise<number> {
  return await new Promise((resolvePort, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (address === null || typeof address === 'string') { reject(new Error('no port')); return }
      const port = address.port
      server.close((error) => { if (error !== undefined) reject(error); else resolvePort(port) })
    })
  })
}

async function waitGone(url: string): Promise<void> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      await fetch(url)
    } catch (_notListeningYet) {
      return
    }
    await new Promise(resolveWait => setTimeout(resolveWait, 50))
  }
  throw new Error(`server at ${url} did not stop`)
}

describe('persistent serve_http tool', () => {
  it('starts, reports, reuses, and stops a detached loopback server', async () => {
    const root = await mkdtemp(join(tmpdir(), 'mice-serve-'))
    const state = join(root, 'state', 'dev-servers.json')
    const site = join(root, 'site')
    await writeFile(join(root, 'placeholder'), '')
    cleanup.push(async () => { await rm(root, { recursive: true, force: true }) })
    const { mkdir } = await import('node:fs/promises')
    await mkdir(site)
    await writeFile(join(site, 'index.html'), '<h1>Hello Muad\'Dib</h1>')
    await writeFile(join(site, 'style.css'), 'h1 { color: red }')
    const port = await freePort()
    const options = { stateFile: state }
    const started = await runServeHttp({ action: 'start', port, directory: 'site' }, root, options)
    expect(started).toContain(`http://127.0.0.1:${port}/`)
    expect(started).toContain('Open http://127.0.0.1:')
    expect(started).toContain('browser_navigate')
    expect(started).toContain('stays running across Mice restarts')
    cleanup.push(async () => { await runServeHttp({ action: 'stop' }, root, options) })
    const page = await fetch(`http://127.0.0.1:${port}/`)
    expect(page.status).toBe(200)
    expect(await page.text()).toContain("Hello Muad'Dib")
    const css = await fetch(`http://127.0.0.1:${port}/style.css`)
    expect(css.headers.get('content-type')).toContain('text/css')
    expect((await fetch(`http://127.0.0.1:${port}/missing.html`)).status).toBe(404)
    expect((await fetch(`http://127.0.0.1:${port}/..%2Fescape`)).status).toBeGreaterThanOrEqual(400)
    expect(await runServeHttp({ action: 'start', port }, root, options)).toContain('Already running')
    expect(await runServeHttp({ action: 'status' }, root, options)).toContain(`http://127.0.0.1:${port}/`)
    const stopped = await runServeHttp({ action: 'stop', port }, root, options)
    expect(stopped).toContain('Stopped http://127.0.0.1:')
    await waitGone(`http://127.0.0.1:${port}/`)
    expect(await runServeHttp({ action: 'status' }, root, options)).toBe('No persistent dev servers are running.')
    expect(await runServeHttp({ action: 'stop', port }, root, options)).toContain('No persistent dev server is running')
  })

  it('validates ports, directories, and malformed state without leaving a server behind', async () => {
    const root = await mkdtemp(join(tmpdir(), 'mice-serve-bad-'))
    cleanup.push(async () => { await rm(root, { recursive: true, force: true }) })
    const state = join(root, 'state.json')
    await writeFile(state, '{not json')
    expect(await runServeHttp({ action: 'status' }, root, { stateFile: state })).toBe('No persistent dev servers are running.')
    await expect(runServeHttp({ action: 'start', port: 0 }, root, { stateFile: state })).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await expect(runServeHttp({ action: 'stop', port: 70000 }, root, { stateFile: state })).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    await expect(runServeHttp({ action: 'start', port: 8080, directory: 'missing' }, root, { stateFile: state })).rejects.toMatchObject({ code: 'SERVE_HTTP_DIRECTORY' })
    await writeFile(join(root, 'file.txt'), 'x')
    await expect(runServeHttp({ action: 'start', port: 8080, directory: 'file.txt' }, root, { stateFile: state })).rejects.toMatchObject({ code: 'SERVE_HTTP_DIRECTORY' })
  })

  it('registers a tool that executes against the agent workspace', async () => {
    const root = await mkdtemp(join(tmpdir(), 'mice-serve-tool-'))
    cleanup.push(async () => { await rm(root, { recursive: true, force: true }) })
    await writeFile(join(root, 'index.html'), 'ok')
    const state = join(root, 'servers.json')
    const tool = createServeHttpTool({ stateFile: state })
    expect(tool.name).toBe('serve_http')
    expect(tool.description).toContain('persistent')
    expect(tool.description).toContain('dashboards')
    expect(tool.guidance?.text).toContain('browser_navigate')
    expect(tool.guidance?.text).toContain('browser_screenshot')
    const port = await freePort()
    const exec = { agent: { session: { header: { cwd: root } } } } as never
    const started = await tool.execute!({ action: 'start', port }, exec)
    expect(String(started)).toContain(`http://127.0.0.1:${port}/`)
    cleanup.push(async () => { await runServeHttp({ action: 'stop' }, root, { stateFile: state }) })
    expect(await (await fetch(`http://127.0.0.1:${port}/`)).text()).toBe('ok')
    await expect(tool.execute!({ action: 'bogus' }, exec)).rejects.toMatchObject({ code: 'INVALID_ARGS' })
    expect(String(await tool.execute!({ action: 'stop', port }, exec))).toContain('Stopped')
  })
})
