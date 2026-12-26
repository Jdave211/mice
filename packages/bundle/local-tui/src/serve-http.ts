/**
 * Persistent static HTTP server tool for the interactive Mice terminal. A
 * detached Node server serves a workspace directory on loopback and keeps
 * serving after Mice exits or restarts; the tool records process ids under the
 * Harness home so later sessions can inspect or stop the same servers.
 * @module @mice-ai/mice-local-tui/serve-http
 */

import { spawn } from 'node:child_process'
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, resolve } from 'node:path'
import { HarnessError } from '@mice-ai/mice-error'
import { miceHomePath } from '@mice-ai/mice-home-paths'
import { ToolArgsError, defineTool } from '@mice-ai/mice-tools'

/** Loopback host used by the persistent static server. */
export const SERVE_HTTP_HOST = '127.0.0.1'

/** Default port when a caller omits it. */
export const SERVE_HTTP_DEFAULT_PORT = 8080

/** One persisted loopback server record. */
export interface ServeHttpRecord {
  /** Listening TCP port. */
  readonly port: number
  /** Detached server process id. */
  readonly pid: number
  /** Directory served as the web root. */
  readonly directory: string
  /** Reachable loopback URL. */
  readonly url: string
  /** Unix epoch milliseconds when the server was started. */
  readonly startedAt: number
}

/** Options for the persistent server operations. */
export interface ServeHttpStoreOptions {
  /** JSON file storing active server records; defaults under `$MICE_HOME`. */
  readonly stateFile?: string
}

/** Validated action arguments accepted by the `serve_http` tool. */
export interface ServeHttpAction {
  /** Start a server, report running servers, or stop one. */
  readonly action: 'start' | 'status' | 'stop'
  /** TCP port; defaults to 8080 for start and targets every server for stop. */
  readonly port?: number
  /** Directory to serve, relative to the workspace or absolute; defaults to `.`. */
  readonly directory?: string
}

/** Minimal inline static server run by the detached Node process. */
const STATIC_SERVER_SCRIPT = String.raw`
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const [root, host, rawPort] = process.argv.slice(1);
const port = Number(rawPort);
const types = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.wasm': 'application/wasm',
};
const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { allow: 'GET, HEAD' });
    res.end('Method Not Allowed');
    return;
  }
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url || '/', 'http://localhost').pathname);
  } catch (_badUrl) {
    res.writeHead(400);
    res.end('Bad Request');
    return;
  }
  let target = path.resolve(root, '.' + pathname);
  if (target !== root && !target.startsWith(root + path.sep)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  fs.stat(target, (statError, stats) => {
    if (statError) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    if (stats.isDirectory()) target = path.join(target, 'index.html');
    fs.stat(target, (fileError, fileStats) => {
      if (fileError || !fileStats.isFile()) {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }
      const type = types[path.extname(target).toLowerCase()] || 'application/octet-stream';
      res.writeHead(200, {
        'content-type': type,
        'content-length': fileStats.size,
        'cache-control': 'no-store',
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      fs.createReadStream(target).on('error', () => {
        if (!res.headersSent) res.writeHead(500);
        res.destroy();
      }).pipe(res);
    });
  });
});
server.on('error', (error) => {
  console.error(error && error.code ? error.code : String(error));
  process.exit(1);
});
server.listen(port, host, () => {
  console.log('READY');
});
`

function statePath(options: ServeHttpStoreOptions): string {
  return options.stateFile ?? miceHomePath('dev-servers.json')
}

function processAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
  } catch (error: unknown) {
    const code = (error as NodeJS.ErrnoException).code
    return code === 'EPERM'
  }
  return true
}

function parseRecords(value: unknown): ServeHttpRecord[] {
  if (typeof value !== 'object' || value === null || !('servers' in value)) return []
  const raw = (value as { servers?: unknown }).servers
  if (!Array.isArray(raw)) return []
  const records: ServeHttpRecord[] = []
  for (const entry of raw) {
    if (typeof entry !== 'object' || entry === null) continue
    const item = entry as Record<string, unknown>
    if (typeof item.port !== 'number' || !Number.isInteger(item.port) || item.port < 1 || item.port > 65535) continue
    if (typeof item.pid !== 'number' || !Number.isInteger(item.pid) || item.pid <= 0) continue
    if (typeof item.directory !== 'string' || item.directory === '') continue
    if (typeof item.url !== 'string' || item.url === '') continue
    if (typeof item.startedAt !== 'number' || !Number.isFinite(item.startedAt)) continue
    records.push({
      port: item.port,
      pid: item.pid,
      directory: item.directory,
      url: item.url,
      startedAt: item.startedAt,
    })
  }
  return records
}

async function readRecords(options: ServeHttpStoreOptions): Promise<ServeHttpRecord[]> {
  const path = statePath(options)
  let raw: string
  try {
    raw = await readFile(path, 'utf8')
  } catch (_missingState) {
    // No state file means no persistent servers have been started yet.
    return []
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (_malformedState) {
    // An unreadable state file cannot identify trustworthy pids; start clean.
    return []
  }
  return parseRecords(parsed)
}

async function writeRecords(options: ServeHttpStoreOptions, records: readonly ServeHttpRecord[]): Promise<void> {
  const path = statePath(options)
  await mkdir(dirname(path), { recursive: true })
  const temporary = `${path}.tmp-${process.pid}`
  await writeFile(temporary, `${JSON.stringify({ servers: records }, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
  await rename(temporary, path)
}

async function activeRecords(options: ServeHttpStoreOptions): Promise<ServeHttpRecord[]> {
  const records = await readRecords(options)
  const active = records.filter(record => processAlive(record.pid))
  if (active.length !== records.length) await writeRecords(options, active)
  return active
}

function parsePort(raw: number, field: string): number {
  if (!Number.isInteger(raw) || raw < 1 || raw > 65535) {
    throw new ToolArgsError([`${field}: expected an integer TCP port from 1 to 65535`])
  }
  return raw
}

/**
 * Resolve and validate the directory to serve.
 * @param cwd - session working directory.
 * @param configured - optional caller-supplied directory.
 * @returns canonical absolute directory path.
 */
async function resolveServeDirectory(cwd: string, configured: string | undefined): Promise<string> {
  const candidate = configured === undefined || configured.trim() === '' ? '.' : configured.trim()
  const directory = isAbsolute(candidate) ? resolve(candidate) : resolve(cwd, candidate)
  let info
  try {
    info = await stat(directory)
  } catch (error: unknown) {
    throw new HarnessError(`serve_http: directory "${candidate}" does not exist`, 'SERVE_HTTP_DIRECTORY', { cause: error })
  }
  if (!info.isDirectory()) {
    throw new HarnessError(`serve_http: "${candidate}" is not a directory`, 'SERVE_HTTP_DIRECTORY')
  }
  return directory
}

/**
 * Start one detached static server and wait until it reports listening.
 * @param directory - absolute directory to serve.
 * @param port - loopback TCP port.
 * @returns started server record before it is persisted.
 */
async function spawnStaticServer(directory: string, port: number): Promise<ServeHttpRecord> {
  const child = spawn(process.execPath, ['-e', STATIC_SERVER_SCRIPT, directory, SERVE_HTTP_HOST, String(port)], {
    cwd: directory,
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const result = await new Promise<{ ok: true } | { ok: false; error: string }>((resolveResult) => {
    let settled = false
    let output = ''
    const finish = (value: { ok: true } | { ok: false; error: string }): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolveResult(value)
    }
    const timer = setTimeout(() => {
      finish({ ok: false, error: 'timed out waiting for the server to start' })
      try {
        child.kill('SIGTERM')
      } catch (_alreadyExited) {
        // The child exited between the timeout and the signal.
      }
    }, 5_000)
    const onData = (chunk: Buffer): void => {
      output += chunk.toString('utf8')
      if (output.includes('READY')) finish({ ok: true })
    }
    child.stdout.on('data', onData)
    child.stderr.on('data', (chunk: Buffer) => { output += chunk.toString('utf8') })
    child.once('error', (error: Error) => { finish({ ok: false, error: error.message }) })
    child.once('exit', (code, signal) => {
      const detail = output.trim()
      finish({ ok: false, error: detail !== '' ? detail : `server exited before listening (code ${String(code)}, signal ${String(signal)})` })
    })
  })
  child.stdout.removeAllListeners()
  child.stderr.removeAllListeners()
  child.stdout.destroy()
  child.stderr.destroy()
  if (!result.ok) {
    throw new HarnessError(`serve_http: could not start on port ${port}: ${result.error}`, 'SERVE_HTTP_START_FAILED')
  }
  child.unref()
  if (child.pid === undefined) {
    throw new HarnessError('serve_http: detached server has no pid', 'SERVE_HTTP_START_FAILED')
  }
  return {
    port,
    pid: child.pid,
    directory,
    url: `http://${SERVE_HTTP_HOST}:${port}/`,
    startedAt: Date.now(),
  }
}

/**
 * Start, inspect, or stop persistent loopback static servers.
 * @param action - validated tool action and options.
 * @param cwd - session working directory used for relative directories.
 * @param options - state-file override for tests and embeds.
 * @returns model-facing result text.
 */
export async function runServeHttp(
  action: ServeHttpAction,
  cwd: string,
  options: ServeHttpStoreOptions = {},
): Promise<string> {
  if (action.action === 'status') {
    const records = await activeRecords(options)
    if (records.length === 0) return 'No persistent dev servers are running.'
    return records.map(record => `${record.url} · pid ${record.pid} · ${record.directory}`).join('\n')
  }
  if (action.action === 'stop') {
    const records = await activeRecords(options)
    const port = action.port === undefined ? undefined : parsePort(action.port, 'port')
    const selected = port === undefined ? records : records.filter(record => record.port === port)
    if (selected.length === 0) {
      return port === undefined ? 'No persistent dev servers are running.' : `No persistent dev server is running on port ${String(port)}.`
    }
    for (const record of selected) {
      try {
        process.kill(record.pid, 'SIGTERM')
      } catch (_alreadyGone) {
        // A server that vanished before its recorded pid was stopped is already stopped.
      }
    }
    const remaining = records.filter(record => !selected.includes(record))
    await writeRecords(options, remaining)
    return selected.map(record => `Stopped ${record.url} (pid ${record.pid}).`).join('\n')
  }
  if (action.action !== 'start') {
    throw new ToolArgsError(['action: expected "start", "status", or "stop"'])
  }
  const port = action.port === undefined ? SERVE_HTTP_DEFAULT_PORT : parsePort(action.port, 'port')
  const records = await activeRecords(options)
  const existing = records.find(record => record.port === port)
  if (existing !== undefined) {
    return `Already running at ${existing.url} (pid ${existing.pid}) serving ${existing.directory}.`
  }
  const directory = await resolveServeDirectory(cwd, action.directory)
  const record = await spawnStaticServer(directory, port)
  const next = [...records, record]
  await writeRecords(options, next)
  return `Started ${record.url} (pid ${record.pid}) serving ${record.directory}. Open ${record.url} with browser_navigate to preview it; it stays running across Mice restarts and stops with serve_http action "stop" port ${port}.`
}

const SERVE_HTTP_OUTPUT = {
  schema: { type: 'string' as const },
  render: (_args: unknown, value: string) => [{ type: 'text' as const, text: value }],
}

/** Options for constructing the `serve_http` tool. */
export interface ServeHttpToolOptions extends ServeHttpStoreOptions {}

/**
 * Create the model-facing `serve_http` tool.
 * @param options - optional state-file override.
 * @returns a tool definition registered by the interactive Mice plugin.
 */
export function createServeHttpTool(options: ServeHttpToolOptions = {}): ReturnType<typeof defineTool> {
  return defineTool({
    name: 'serve_http',
    description: 'Start, inspect, or stop a persistent local static HTTP server for a workspace directory. Servers stay running across Mice restarts and exits; use action start with an optional port (default 8080) and directory (default .), action status to list them, and action stop to stop a server by port or all servers. Use it to preview local dashboards, charts, generated images, or HTML demos in the browser.',
    parameters: {
      action: { type: 'string', enum: ['start', 'status', 'stop'] as const, required: true, description: 'Server operation to perform.' },
      port: { type: 'integer', description: 'TCP port on 127.0.0.1; defaults to 8080 on start; omit on stop to stop every server.' },
      directory: { type: 'string', description: 'Directory to serve, relative to the session workspace or absolute; defaults to ".".' },
    },
    guidance: {
      section: 'tool:serve-http',
      order: 'TOOL_WEB_FETCH',
      text: 'Use serve_http to preview a local website, dashboard, chart, generated image, or HTML demo: write self-contained files in a workspace directory, start the server, open the returned http://127.0.0.1:<port>/ URL with browser_navigate, wait for rendering with browser_wait or browser_snapshot, then inspect with browser_screenshot (fullPage or a workspace path for export) and read_image. Leave needed servers running and stop unneeded ones with serve_http action stop.',
      retirement: 'The serve_http tool is no longer available; existing detached servers can be stopped from a shell or a later Mice session.',
    },
    output: SERVE_HTTP_OUTPUT,
    async execute(args, exec) {
      const cwd = exec.agent?.session.header.cwd ?? process.cwd()
      return runServeHttp(
        {
          action: args.action,
          ...(args.port === undefined ? {} : { port: args.port }),
          ...(args.directory === undefined ? {} : { directory: args.directory }),
        },
        cwd,
        options,
      )
    },
    presentCall: args => ({ card: 'generic', title: `serve_http ${args.action}`, kind: 'execute' }),
  })
}
