/**
 * Behavioural check of this package's `node:fs` bridge over a real MemoryVfs:
 * encoding branches, Dirent, file descriptors, FileHandle append/replace semantics,
 * and Node's error codes.
 *
 * Every import resolves through `src/` so the harness and bridge share the same
 * module-level VFS slot. Mixing the bare package's built entry with `/src/*`
 * imports can create two slots, leaving the bridge with no mounted filesystem.
 */
import { expect, test } from 'vitest'
import { MemoryVfs } from '@mice-ai/mice-experimental-webworker-runtime/src/storage/memory.ts'
import { setActiveVfs } from '@mice-ai/mice-experimental-webworker-runtime/src/storage/active.ts'
import * as fs from '@mice-ai/mice-experimental-webworker-runtime/src/node/builtin_modules/implemented/fs.ts'
import * as fsp from '@mice-ai/mice-experimental-webworker-runtime/src/node/builtin_modules/implemented/fs/promises.ts'
import { promisify } from '@mice-ai/mice-experimental-webworker-runtime/src/node/builtin_modules/implemented/util.ts'
import type { VfsBigIntStats, VfsMutationSink, VfsStats } from '@mice-ai/mice-experimental-webworker-runtime/src/storage/types.ts'

let flushes = 0
const sink: VfsMutationSink = {
  record: () => {},
  flush: () => {
    flushes += 1
    return Promise.resolve()
  },
}
const vfs = new MemoryVfs({ sink })
setActiveVfs(vfs)

// Identity precondition: the bridge must read this exact mounted VFS; successful
// calls alone could come from another mounted instance.
fs.mkdirSync('/mice/.probe', { recursive: true })
fs.writeFileSync('/mice/.probe/instance', 'x')
if (!vfs.existsSync('/mice/.probe/instance')) {
  throw new Error('fs-check: the fs bridge is not reading the VFS this harness mounted '
    + '(two module instances — check that every import resolves through src/)')
}
vfs.rmSync('/mice/.probe', { recursive: true })

const check = (label: string, actual: unknown, expected: unknown): void => {
  const [seen, wanted] = [JSON.stringify(actual), JSON.stringify(expected)]
  test(label, () => { expect(seen).toBe(wanted) })
}
const throws = (label: string, run: () => unknown, code: string): void => {
  let outcome: string
  try {
    run()
    outcome = 'did not throw'
  } catch (error) {
    outcome = (error as { code?: string }).code ?? (error as Error).message
  }
  test(label, () => { expect(outcome).toContain(code) })
}

fs.mkdirSync('/mice/config', { recursive: true })
fs.writeFileSync('/mice/config/cordis.yml', '- id: timer\n')
check('readFileSync utf8', fs.readFileSync('/mice/config/cordis.yml', 'utf8'), '- id: timer\n')
check('readFileSync options object', fs.readFileSync('/mice/config/cordis.yml', { encoding: 'utf8' }), '- id: timer\n')
check('readFileSync bytes length', (fs.readFileSync('/mice/config/cordis.yml') as Uint8Array).byteLength, 12)
check('readFileSync is Buffer', Buffer.isBuffer(fs.readFileSync('/mice/config/cordis.yml')), true)
check('existsSync true', fs.existsSync('/mice/config/cordis.yml'), true)
check('existsSync false', fs.existsSync('/mice/nope'), false)
check('statSync isFile', fs.statSync('/mice/config/cordis.yml').isFile(), true)
check('statSync size', fs.statSync('/mice/config/cordis.yml').size, 12)
check('statSync dir', fs.statSync('/mice/config').isDirectory(), true)
check('realpathSync', fs.realpathSync('/mice/config/../config/cordis.yml'), '/mice/config/cordis.yml')

test('native realpath supports the filesystem provider promise wrapper', async () => {
  expect(fs.default.realpath).toBe(fs.realpath)
  const resolveNative = promisify(fs.realpath.native)
  expect(await resolveNative('/mice/config/../config/cordis.yml')).toBe('/mice/config/cordis.yml')
  await expect(resolveNative('/mice/missing-realpath')).rejects.toMatchObject({ code: 'ENOENT' })
})

test('callback realpath settles after the current call returns', async () => {
  let returned = false
  const completion = new Promise<unknown>((resolve) => {
    fs.realpath('/mice/config/cordis.yml', (error, path) => { resolve({ error, path, returned }) })
  })
  returned = true
  expect(await completion).toEqual({ error: null, path: '/mice/config/cordis.yml', returned: true })
})

fs.appendFileSync('/mice/config/cordis.yml', '- id: llm\n')
check('appendFileSync', fs.readFileSync('/mice/config/cordis.yml', 'utf8'), '- id: timer\n- id: llm\n')

fs.mkdirSync('/mice/config/agent-presets/standard', { recursive: true })
fs.writeFileSync('/mice/config/agent-presets/standard/SKILL.md', '# skill\n')
check('readdirSync names', fs.readdirSync('/mice/config'), ['agent-presets', 'cordis.yml'])
const entries = fs.readdirSync('/mice/config', { withFileTypes: true }) as fs.Dirent[]
check('readdirSync withFileTypes', entries.map(entry => [entry.name, entry.isFile(), entry.isDirectory()]), [
  ['agent-presets', false, true],
  ['cordis.yml', true, false],
])
check('Dirent parentPath', entries[0]!.parentPath, '/mice/config')

const temporary = fs.mkdtempSync('/mice/tmp/run-')
check('mkdtempSync creates directory', fs.statSync(temporary).isDirectory(), true)
check('mkdtempSync unique', fs.mkdtempSync('/mice/tmp/run-') === temporary, false)

throws('readFileSync missing', () => fs.readFileSync('/mice/missing'), 'ENOENT')
throws('statSync missing', () => fs.statSync('/mice/missing'), 'ENOENT')
throws('accessSync missing', () =>{  fs.accessSync('/mice/missing') }, 'ENOENT')
throws('readdirSync missing', () => fs.readdirSync('/mice/missing'), 'ENOENT')
const appendFd = fs.openSync('/mice/log.jsonl', 'a')
fs.writeSync(appendFd, '{"a":1}\n')
fs.writeSync(appendFd, '{"a":2}\n')
fs.closeSync(appendFd)
check('append fd writes', fs.readFileSync('/mice/log.jsonl', 'utf8'), '{"a":1}\n{"a":2}\n')

const readFd = fs.openSync('/mice/log.jsonl', 'r')
const target = new Uint8Array(8)
check('readSync count', fs.readSync(readFd, target, 0, 8), 8)
check('readSync bytes', new TextDecoder().decode(target), '{"a":1}\n')
check('readSync continues', fs.readSync(readFd, target, 0, 8), 8)
check('readSync second line', new TextDecoder().decode(target), '{"a":2}\n')
check('readSync at eof', fs.readSync(readFd, target, 0, 8), 0)
fs.closeSync(readFd)
throws('closed fd', () => fs.readSync(readFd, target, 0, 8), 'EBADF')

const writeFd = fs.openSync('/mice/truncated.txt', 'w')
fs.writeSync(writeFd, 'abc')
fs.closeSync(writeFd)
check('write fd truncates', fs.readFileSync('/mice/truncated.txt', 'utf8'), 'abc')

fs.renameSync('/mice/truncated.txt', '/mice/renamed.txt')
check('renameSync moves', [fs.existsSync('/mice/truncated.txt'), fs.readFileSync('/mice/renamed.txt', 'utf8')], [false, 'abc'])
fs.rmSync('/mice/renamed.txt')
check('rmSync removes', fs.existsSync('/mice/renamed.txt'), false)

// A FileHandle opened for appending must append, not replace: the JSONL session
// log writes its header frame first and every batch after it through this path.
fs.writeFileSync('/mice/log-handle.jsonl', 'header\n')
const appendHandle = await fsp.open('/mice/log-handle.jsonl', 'a')
check('append handle sees the existing size', (await appendHandle.stat()).size, 7)
const appendHandleStats = await appendHandle.stat({ bigint: true }) as VfsBigIntStats
const appendPathStats = await fsp.stat('/mice/log-handle.jsonl', { bigint: true }) as VfsBigIntStats
check('bigint handle stat matches the path identity', [
  typeof appendHandleStats.ino,
  appendHandleStats.ino === appendPathStats.ino,
  appendHandleStats.dev === appendPathStats.dev,
], ['bigint', true, true])
await appendHandle.writeFile('batch-1\n')
await appendHandle.sync()
check('handle.sync flushes the active VFS', flushes, 1)
await appendHandle.close()
const secondHandle = await fsp.open('/mice/log-handle.jsonl', 'a')
await secondHandle.writeFile('batch-2\n')
await secondHandle.close()
check('handle.writeFile appends in append mode', fs.readFileSync('/mice/log-handle.jsonl', 'utf8'), 'header\nbatch-1\nbatch-2\n')
const replaceHandle = await fsp.open('/mice/log-handle.jsonl', 'w')
await replaceHandle.writeFile('replaced\n')
await replaceHandle.close()
check('handle.writeFile replaces without append mode', fs.readFileSync('/mice/log-handle.jsonl', 'utf8'), 'replaced\n')
const truncHandle = await fsp.open('/mice/log-handle.jsonl', 'r+')
await truncHandle.truncate(4)
await truncHandle.close()
check('handle.truncate cuts the tail', fs.readFileSync('/mice/log-handle.jsonl', 'utf8'), 'repl')

check('promises.readFile', await fsp.readFile('/mice/config/cordis.yml', 'utf8'), '- id: timer\n- id: llm\n')
await fsp.writeFile('/mice/promise.txt', 'p')
check('promises.writeFile', fs.readFileSync('/mice/promise.txt', 'utf8'), 'p')
check('promises.stat', (await fsp.stat('/mice/promise.txt')).isFile(), true)
await fsp.cp('/mice/config', '/mice/config-copy')
check('promises.cp tree', await fsp.readFile('/mice/config-copy/agent-presets/standard/SKILL.md', 'utf8'), '# skill\n')
await fsp.rm('/mice/config-copy', { recursive: true })
check('promises.rm recursive', fs.existsSync('/mice/config-copy'), false)

// ---------------------------------------------------------------------------
// The `{ bigint: true }` stats the filesystem service reads.
//
// `mice-fs-local` stats EVERY target this way before it lists or reads: it masks
// `mode` with a BigInt literal and builds its version token from
// `dev:ino:size:mtimeNs:ctimeNs`. A number-valued `mode` here made that mask
// throw `Cannot mix BigInt and other types`, which the service reported as
// FS_IO_ERROR and skill discovery swallowed as "empty directory" — the worker
// booted with an empty skill catalog and no error anywhere.
// ---------------------------------------------------------------------------

const bigStats = (path: string): VfsBigIntStats => fs.statSync(path, { bigint: true }) as VfsBigIntStats

fs.writeFileSync('/mice/versioned.txt', 'one')
{
  const stats = bigStats('/mice/versioned.txt')
  check('bigint stat reports mode as a BigInt', typeof stats.mode, 'bigint')
  check('bigint mode masks to the creation-default file permission', Number(stats.mode & 0o777n), 0o644)
  check('bigint stat reports the identity fields the version token needs', [
    typeof stats.dev, typeof stats.ino, typeof stats.size, typeof stats.mtimeNs, typeof stats.ctimeNs,
  ], ['bigint', 'bigint', 'bigint', 'bigint', 'bigint'])
  check('bigint nanosecond time scales the millisecond time', stats.mtimeNs === stats.mtimeMs * 1_000_000n, true)
  check('bigint stat still answers the type predicates', [stats.isFile(), stats.isDirectory()], [true, false])
  check('plain stat keeps its number shape', typeof fs.statSync('/mice/versioned.txt').mode, 'number')
}

{
  // Two writes inside one millisecond must not produce one version: the service's
  // stale-write guard compares these tokens.
  const token = (path: string): string => {
    const stats = bigStats(path)
    return `${stats.dev}:${stats.ino}:${stats.size}:${stats.mtimeNs}:${stats.ctimeNs}`
  }
  const before = token('/mice/versioned.txt')
  fs.writeFileSync('/mice/versioned.txt', 'two')
  check('a rewrite changes the version token', token('/mice/versioned.txt') !== before, true)
  check('an unchanged file keeps its version token', token('/mice/versioned.txt'), token('/mice/versioned.txt'))
}

{
  const first = bigStats('/mice/versioned.txt').ino
  fs.writeFileSync('/mice/versioned.txt', 'three')
  check('identity survives a write to the same path', String(bigStats('/mice/versioned.txt').ino), String(first))
  fs.rmSync('/mice/versioned.txt')
  fs.writeFileSync('/mice/versioned.txt', 'four')
  check('a removed and recreated path reports a new identity', bigStats('/mice/versioned.txt').ino !== first, true)
}

check('a directory reports the creation-default mode in the bigint shape', Number(bigStats('/mice/config').mode & 0o777n), 0o755)

// ---------------------------------------------------------------------------
// Permission bits round-trip: creation takes the caller's mode, chmod changes
// it, stat reads back the stored value. mice-credentials-local's owner-only
// check reads exactly this (writeFileAtomic writes `wx` + mode 600, renames
// into place, then the provider stats the result).
// ---------------------------------------------------------------------------

const plainMode = (path: string): number => (fs.statSync(path) as VfsStats).mode & 0o777

fs.writeFileSync('/mice/secrets.tmp', 'k: v\n', { mode: 0o600, flag: 'wx' })
fs.renameSync('/mice/secrets.tmp', '/mice/secrets.yaml')
check('a wx write with mode 600 stats as 600 after rename', plainMode('/mice/secrets.yaml'), 0o600)
fs.writeFileSync('/mice/secrets.yaml', 'k: w\n')
check('a rewrite keeps the creation bits', plainMode('/mice/secrets.yaml'), 0o600)
const chmodHandle = await fsp.open('/mice/secrets.yaml', 'r+')
await chmodHandle.chmod(0o640)
await chmodHandle.close()
check('FileHandle.chmod updates the opened file', plainMode('/mice/secrets.yaml'), 0o640)
fs.chmodSync('/mice/secrets.yaml', 0o640)
check('chmod reads back exactly what was set', plainMode('/mice/secrets.yaml'), 0o640)
await fsp.chmod('/mice/secrets.yaml', 0o600)
check('promises.chmod reads back through the bigint shape', Number(bigStats('/mice/secrets.yaml').mode & 0o777n), 0o600)
fs.mkdirSync('/mice/vault', { mode: 0o700 })
check('mkdir honours its mode option', plainMode('/mice/vault'), 0o700)
check('promises.stat forwards the bigint option', typeof (await fsp.stat('/mice/config', { bigint: true })).mode, 'bigint')
