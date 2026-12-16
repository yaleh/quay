#!/usr/bin/env node --experimental-strip-types
/**
 * codebuddy-mcp-install.ts — install / verify / uninstall quay's MCP server in a CodeBuddy user
 * config, preserving every entry this tool did not create. (task gap-codebuddy-mcp-only-host-onboarding)
 *
 * ── WHAT IT OWNS, AND WHAT IT REFUSES TO TOUCH ─────────────────────────────────────────────────
 * CodeBuddy is an MCP-ONLY host in `plugin/hosts.json`: it receives the quay task-management MCP
 * server and NO skill (no package, no `plugin/codebuddy/skills/`). The ONLY thing this installer
 * writes is one member of `mcpServers` in `<config dir>/.mcp.json`.
 *
 * ⛔ THE MERGE IS VERBATIM (measured 2026-12-10, CodeBuddy 2.190.0): the CLI's own
 * `mcp add-json -s user` RE-SERIALIZES the whole file — a pre-existing foreign entry gained
 * `"type": "stdio"` and the file gained `disabledMcpServers: []`. AC3 of this task requires a
 * pre-existing entry to survive verbatim, so this installer does the edit itself: it locates the
 * `mcpServers` object and the `quay` member by a POSITIONAL scan (a small JSON scanner over the raw
 * text, never a regex over prose) and replaces/inserts exactly that span. Every other byte of the
 * file — including a foreign entry's own formatting — is left untouched.
 *
 * ── IDEMPOTENCY IS A READING, NOT A CLAIM ─────────────────────────────────────────────────────
 * If the existing `quay` member already deep-equals the desired entry, the file is NOT written at
 * all (`mode: "unchanged"`), so two installations are byte-identical. The adapter test measures the
 * sha256 before/after on a real isolated config.
 *
 * ── THREE-VALUED (硬规则 3b) ────────────────────────────────────────────────────────────────────
 * `not-evaluated` is its own verdict for "the config could not be read" — never `installed`, never
 * `failed`. Exit: 0 = installed/unchanged/verified · 1 = a check failed · 3 = not evaluated.
 *
 * Usage:
 *   node --experimental-strip-types plugin/scripts/codebuddy-mcp-install.ts [--json]
 *        [--config-dir <dir>] [--home <dir>] [--declaration <file>] [--dry-run] [--verify]
 *        [--uninstall] [--live] [--codebuddy <path>] [--timeout <seconds>]
 *
 *   --config-dir <dir>  the CodeBuddy config dir (default: $CODEBUDDY_CONFIG_DIR, else $HOME/.codebuddy)
 *   --home <dir>        HOME used to expand `~` in the declared args (default: $HOME)
 *   --declaration <f>   the tracked declaration (default: this repo's plugin/codebuddy/mcp_config.json)
 *   --dry-run           print the plan; write nothing
 *   --verify            judge an EXISTING install (no write)
 *   --uninstall         remove ONLY the `quay` member; every other entry stays byte-identical
 *   --live              ALSO run `codebuddy mcp list` and read the row (read-only; one spawn)
 *   --json              machine-readable report
 *
 * ⛔ READ-ONLY BESIDES THE ONE MEMBER IT OWNS. It never installs a skill, never starts a driver and
 *    never invokes a model session (`mcp list` / `mcp add-json` are local subcommands).
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseArgs as baseParseArgs, helpExit, readJsonOrNull } from './gate-script-base.ts'
import { runHostCli, type HostCliScope } from './codebuddy-host-cli-lib.ts'

const SERVER_NAME = 'quay'
const STABLE_DIST_REL = path.posix.join('.local', 'share', 'quay', 'quay.js')

const USAGE = [
  'codebuddy-mcp-install — install/verify/uninstall quay\'s MCP server in a CodeBuddy user config',
  '',
  'usage: node --experimental-strip-types plugin/scripts/codebuddy-mcp-install.ts [options]',
  '',
  '  --json               machine-readable report',
  '  --config-dir <dir>   CodeBuddy config dir (default: $CODEBUDDY_CONFIG_DIR, else $HOME/.codebuddy)',
  '  --home <dir>         HOME used to expand `~` in the declared args (default: $HOME)',
  '  --declaration <f>    the tracked declaration (default: plugin/codebuddy/mcp_config.json)',
  '  --dry-run            print the plan, write nothing',
  '  --verify             judge an existing install, write nothing',
  '  --uninstall          remove only the `quay` member (other entries stay verbatim)',
  '  --live               also read `codebuddy mcp list` (read-only, one spawn)',
  '  --codebuddy <path>   the CLI to read (default: codebuddy)',
  '  --timeout <seconds>  per-spawn timeout (default: 60)',
  '',
  'Modes are mutually exclusive: install (default) | --verify | --uninstall | --dry-run.',
  'Exit: 0 installed/unchanged/verified · 1 a check failed · 3 not evaluated',
].join('\n')

type State = 'passed' | 'failed' | 'not-evaluated'
interface Check { name: string; state: State; detail: string }
type Mode = 'install' | 'verify' | 'uninstall' | 'dry-run'
type Verdict = 'installed' | 'unchanged' | 'uninstalled' | 'verified' | 'would-install' | 'failed' | 'not-evaluated'

const parsed = baseParseArgs(process.argv, {
  minArgs: 0,
  usage: '[--json] [--config-dir <dir>] [--home <dir>] [--declaration <file>] [--dry-run|--verify|--uninstall] [--live]',
  flags: {
    json: { type: 'boolean' },
    'config-dir': { type: 'string' },
    home: { type: 'string' },
    declaration: { type: 'string' },
    'dry-run': { type: 'boolean' },
    verify: { type: 'boolean' },
    uninstall: { type: 'boolean' },
    live: { type: 'boolean' },
    codebuddy: { type: 'string' },
    timeout: { type: 'string' },
  },
  help: 'return',
  unknown: 'reject',
})
if (parsed.help) helpExit(USAGE)
if (parsed.error) {
  console.error(parsed.error)
  process.exit(2)
}

const AS_JSON = parsed.flags.json === true
const HOME = path.resolve(typeof parsed.flags.home === 'string' ? parsed.flags.home : (process.env.HOME || os.homedir()))
const CONFIG_DIR = path.resolve(
  typeof parsed.flags['config-dir'] === 'string'
    ? parsed.flags['config-dir']
    : (process.env.CODEBUDDY_CONFIG_DIR || path.join(HOME, '.codebuddy')),
)
const CONFIG_FILE = path.join(CONFIG_DIR, '.mcp.json')
const DECLARATION = path.resolve(
  typeof parsed.flags.declaration === 'string'
    ? parsed.flags.declaration
    : path.join(import.meta.dirname, '..', 'codebuddy', 'mcp_config.json'),
)
const CLI = typeof parsed.flags.codebuddy === 'string' ? parsed.flags.codebuddy : 'codebuddy'
const TIMEOUT_MS = Number(typeof parsed.flags.timeout === 'string' ? parsed.flags.timeout : 60) * 1000
const DO_LIVE = parsed.flags.live === true

const MODE: Mode =
  parsed.flags.uninstall === true ? 'uninstall'
    : parsed.flags.verify === true ? 'verify'
      : parsed.flags['dry-run'] === true ? 'dry-run'
        : 'install'

// ── the declaration + the per-machine entry ──────────────────────────────────────────────────────

interface DeclEntry { type?: string; command: string; args: string[]; env?: Record<string, string> }
interface Declaration { file: string; entry: DeclEntry | null; reasons: string[] }

function readDeclaration(): Declaration {
  const doc = readJsonOrNull<any>(DECLARATION)
  if (!doc) return { file: DECLARATION, entry: null, reasons: [`${DECLARATION} is missing or not JSON`] }
  const raw = doc?.mcpServers?.[SERVER_NAME]
  if (!raw || typeof raw !== 'object') {
    return { file: DECLARATION, entry: null, reasons: [`${DECLARATION} declares no mcpServers.${SERVER_NAME}`] }
  }
  const reasons: string[] = []
  if (typeof raw.command !== 'string' || raw.command.trim() === '') reasons.push('the declared entry has no command')
  if (!Array.isArray(raw.args) || raw.args.some((a: unknown) => typeof a !== 'string')) {
    reasons.push('the declared entry has no string args array')
  }
  if (reasons.length > 0) return { file: DECLARATION, entry: null, reasons }
  return {
    file: DECLARATION,
    entry: { type: typeof raw.type === 'string' ? raw.type : 'stdio', command: raw.command, args: [...raw.args], ...(raw.env ? { env: raw.env } : {}) },
    reasons: [],
  }
}

/** Expand a leading `~` (the tracked declaration stays portable; each machine expands its own). */
function expandHomeArg(a: string): string {
  return a === '~' ? HOME : a.startsWith('~/') ? path.join(HOME, a.slice(2)) : a
}

function desiredEntry(decl: DeclEntry): DeclEntry {
  return {
    ...decl,
    args: decl.args.map(expandHomeArg),
    ...(decl.env ? { env: Object.fromEntries(Object.entries(decl.env).map(([k, v]) => [k, expandHomeArg(v)])) } : {}),
  }
}

// ── a POSITIONAL JSON scanner (spans, not regexes) ──────────────────────────────────────────────
// The scanner is deliberately tiny and fail-closed: anything it does not understand returns null,
// and the caller reports a named not-evaluated reason instead of guessing. It never decides
// whether a value is "right" — JSON.parse (through readJsonOrNull) does that; this only answers
// WHERE a member lives in the raw text, so the merge can leave the rest of the bytes alone.

interface Member { name: string; start: number; end: number; valueStart: number }
interface ObjScan { members: Member[]; objEnd: number }

function skipWs(t: string, i: number): number {
  while (i < t.length && (t[i] === ' ' || t[i] === '\t' || t[i] === '\n' || t[i] === '\r')) i++
  return i
}

function stringEnd(t: string, i: number): number {
  if (t[i] !== '"') return -1
  let j = i + 1
  while (j < t.length) {
    if (t[j] === '\\') { j += 2; continue }
    if (t[j] === '"') return j + 1
    j++
  }
  return -1
}

function valueEnd(t: string, i: number): number {
  const c = t[i]
  if (c === '"') return stringEnd(t, i)
  if (c === '{' || c === '[') {
    let depth = 0
    let j = i
    while (j < t.length) {
      const ch = t[j]
      if (ch === '"') {
        const e = stringEnd(t, j)
        if (e < 0) return -1
        j = e
        continue
      }
      if (ch === '{' || ch === '[') depth++
      else if (ch === '}' || ch === ']') {
        depth--
        if (depth === 0) return j + 1
      }
      j++
    }
    return -1
  }
  let j = i
  while (j < t.length && t[j] !== ',' && t[j] !== '}' && t[j] !== ']') j++
  while (j > i && /\s/.test(t[j - 1])) j--
  return j
}

function scanObject(t: string, objStart: number): ObjScan | null {
  if (t[objStart] !== '{') return null
  const members: Member[] = []
  let i = skipWs(t, objStart + 1)
  if (t[i] === '}') return { members, objEnd: i + 1 }
  for (;;) {
    i = skipWs(t, i)
    if (t[i] !== '"') return null
    const keyEnd = stringEnd(t, i)
    if (keyEnd < 0) return null
    let name: string
    try { name = String(JSON.parse(t.slice(i, keyEnd))) } catch { return null }
    const start = i
    i = skipWs(t, keyEnd)
    if (t[i] !== ':') return null
    i = skipWs(t, i + 1)
    const valueStart = i
    const end = valueEnd(t, i)
    if (end < 0) return null
    members.push({ name, start, end, valueStart })
    i = skipWs(t, end)
    if (t[i] === ',') { i++; continue }
    if (t[i] === '}') return { members, objEnd: i + 1 }
    return null
  }
}

/** Locate `mcpServers` in the raw text, plus the spans of its own members. */
function locateMcpServers(t: string): { top: ObjScan; at: number; inner: ObjScan } | null {
  const topStart = skipWs(t, 0)
  const top = scanObject(t, topStart)
  if (!top) return null
  const ms = top.members.find((m) => m.name === 'mcpServers')
  if (!ms) return null
  const at = ms.valueStart
  if (t[at] !== '{') return null
  const inner = scanObject(t, at)
  if (!inner) return null
  return { top, at, inner }
}

function memberText(indent: string, name: string, value: unknown): string {
  return `${indent}${JSON.stringify(name)}: ${JSON.stringify(value, null, 2).replace(/\n/g, `\n${indent}`)}`
}

function detectMemberIndent(t: string, inner: ObjScan): string {
  if (inner.members.length === 0) {
    const lineStart = t.lastIndexOf('\n', inner.objEnd) + 1
    const objIndent = /^[ \t]*/.exec(t.slice(lineStart))?.[0] ?? ''
    return `${objIndent}  `
  }
  const lineStart = t.lastIndexOf('\n', inner.members[0].start) + 1
  return /^[ \t]*/.exec(t.slice(lineStart))?.[0] ?? '  '
}

// ── merge / remove ─────────────────────────────────────────────────────────────────────────────

interface MergeResult { text: string | null; mode: 'verbatim' | 'unchanged' | 'removed' | 'unsupported'; detail: string }

function mergeEntry(raw: string, entry: DeclEntry): MergeResult {
  const loc = locateMcpServers(raw)
  if (!loc) {
    // JSON.parse may still accept it (e.g. exotic whitespace we did not model) — but a merge we
    // cannot place POSITIONALLY would rewrite foreign bytes, so it is refused, not approximated.
    return { text: null, mode: 'unsupported', detail: 'the config is valid JSON but the `mcpServers` object could not be located positionally — refusing to rewrite foreign entries' }
  }
  const indent = detectMemberIndent(raw, loc.inner)
  const existing = loc.inner.members.find((m) => m.name === SERVER_NAME)
  if (existing) {
    const parsedExisting = (() => {
      try { return JSON.parse(raw.slice(existing.valueStart, existing.end)) } catch { return undefined }
    })()
    if (JSON.stringify(parsedExisting) === JSON.stringify(entry)) {
      return { text: raw, mode: 'unchanged', detail: `${SERVER_NAME} already equals the declared entry — nothing written` }
    }
    const text = raw.slice(0, existing.start) + memberText(indent, SERVER_NAME, entry) + raw.slice(existing.end)
    return { text, mode: 'verbatim', detail: `replaced the existing ${SERVER_NAME} member only (${raw.length} -> ${text.length} bytes)` }
  }
  const member = memberText(indent, SERVER_NAME, entry)
  // Insert just before the closing brace: the comma rides on the LAST existing member (JSON style),
  // and the whitespace between that member and the closing brace (newline + closing indent) is kept
  // exactly where it was.
  const close = loc.inner.objEnd - 1
  const last = loc.inner.members[loc.inner.members.length - 1]
  if (last) {
    const between = raw.slice(last.end, close)
    const text = `${raw.slice(0, last.end)},\n${member}${between}${raw.slice(close)}`
    return { text, mode: 'verbatim', detail: `inserted the ${SERVER_NAME} member only (${raw.length} -> ${text.length} bytes)` }
  }
  const between = raw.slice(loc.at + 1, close)
  const text = `${raw.slice(0, loc.at + 1)}\n${member}${between}${raw.slice(close)}`
  return { text, mode: 'verbatim', detail: `inserted the ${SERVER_NAME} member into the empty mcpServers object (${raw.length} -> ${text.length} bytes)` }
}

function removeEntry(raw: string): MergeResult {
  const loc = locateMcpServers(raw)
  if (!loc) return { text: null, mode: 'unsupported', detail: 'the `mcpServers` object could not be located positionally' }
  const idx = loc.inner.members.findIndex((m) => m.name === SERVER_NAME)
  if (idx < 0) return { text: raw, mode: 'unchanged', detail: `no ${SERVER_NAME} member to remove` }
  const me = loc.inner.members[idx]
  const isLast = idx === loc.inner.members.length - 1
  let start = me.start
  let end = me.end
  if (isLast && idx > 0) {
    // Drop the separating comma (and the indentation of our own member) too.
    const prev = loc.inner.members[idx - 1]
    start = prev.end
    const between = raw.slice(prev.end, me.start)
    const commaAt = between.indexOf(',')
    start = prev.end + (commaAt >= 0 ? commaAt : 0)
  } else if (!isLast) {
    const after = raw.slice(me.end)
    const commaAt = after.indexOf(',')
    end = me.end + (commaAt >= 0 ? commaAt + 1 : 0)
  }
  const text = raw.slice(0, start) + raw.slice(end)
  return { text, mode: 'removed', detail: `removed the ${SERVER_NAME} member only (${raw.length} -> ${text.length} bytes)` }
}

// ── checks ─────────────────────────────────────────────────────────────────────────────────────

const checks: Check[] = []
const push = (name: string, state: State, detail: string) => checks.push({ name, state, detail })
const readings: Record<string, unknown> = {}

function verdictOfChecks(cs: Check[]): 'passed' | 'failed' | 'not-evaluated' {
  if (cs.some((c) => c.state === 'failed')) return 'failed'
  if (cs.some((c) => c.state === 'not-evaluated')) return 'not-evaluated'
  return 'passed'
}

type ConfigPresence = 'readable' | 'absent' | 'unreadable'

/** A file that does not exist is a CERTAIN reading (a fresh install), not a failed one — only an
 *  existent-but-unreadable file is `unreadable` (硬规则 3b: never fold "cannot read" into "absent"). */
function readConfigText(): { text: string | null; presence: ConfigPresence; reason: string } {
  try {
    return { text: fs.readFileSync(CONFIG_FILE, 'utf8'), presence: 'readable', reason: '' }
  } catch (err: any) {
    const code = String(err?.code ?? '')
    return code === 'ENOENT'
      ? { text: null, presence: 'absent', reason: `${CONFIG_FILE} does not exist yet` }
      : { text: null, presence: 'unreadable', reason: `${CONFIG_FILE} is unreadable (${code || err?.message})` }
  }
}

/** EVERY host CLI call runs with HOME / CODEBUDDY_CONFIG_DIR redirected to the root this installer
 *  writes into, AND from that root as cwd (`mcp add --scope local` writes relative to it). The spawn
 *  skeleton lives in codebuddy-host-cli-lib.ts — the third carrier of it that the
 *  `runcli-skeleton-pair` finding did not name (硬规则 5b: fixing the reported two is not fixing the
 *  principle). `cwd` is a PARAMETER there because it is this carrier's one real difference. */
const CLI_SCOPE: HostCliScope = { home: HOME, configDir: CONFIG_DIR, timeoutMs: TIMEOUT_MS, cwd: CONFIG_DIR }

function cliVersion(): { present: boolean; version: string | null; error: string | null } {
  const r = runHostCli(CLI, ['--version'], CLI_SCOPE)
  if (r.error) return { present: false, version: null, error: r.error }
  const m = r.stdout.match(/\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?/)
  return { present: r.status === 0, version: m ? m[0] : null, error: r.status === 0 ? null : `exit ${r.status}` }
}

/** The parse of the raw `mcpServers` map — the semantic half of the reading. */
function parseServers(text: string): Record<string, any> | null {
  try {
    const doc = JSON.parse(text)
    const servers = doc?.mcpServers
    return servers && typeof servers === 'object' && !Array.isArray(servers) ? servers : null
  } catch {
    return null
  }
}

function foreignNames(servers: Record<string, any> | null): string[] {
  return servers ? Object.keys(servers).filter((n) => n !== SERVER_NAME) : []
}

function verifyEntry(servers: Record<string, any>, want: DeclEntry): Check {
  const entry = servers[SERVER_NAME]
  if (!entry || typeof entry !== 'object') {
    return { name: 'server.registered', state: 'failed', detail: `mcpServers.${SERVER_NAME} is absent` }
  }
  const argv0 = Array.isArray(entry.args) ? entry.args[0] : undefined
  if (typeof argv0 !== 'string' || argv0 === '') {
    return { name: 'server.registered', state: 'failed', detail: `mcpServers.${SERVER_NAME}.args[0] is ${JSON.stringify(argv0 ?? null)}` }
  }
  const resolved = path.resolve(expandHomeArg(argv0))
  const exists = (() => { try { fs.accessSync(resolved); return true } catch { return false } })()
  readings.serverArgv = { command: entry.command ?? null, args: entry.args ?? null, env: entry.env ?? null }
  readings.serverArgv0 = resolved
  if (!exists) {
    return { name: 'server.registered', state: 'failed', detail: `mcpServers.${SERVER_NAME}.args[0]=${argv0} does not resolve (${resolved})` }
  }
  const same = JSON.stringify(entry) === JSON.stringify(want)
  return same
    ? { name: 'server.registered', state: 'passed', detail: `mcpServers.${SERVER_NAME} == the declared entry (args[0]=${argv0}, resolves)` }
    : { name: 'server.registered', state: 'passed', detail: `mcpServers.${SERVER_NAME} present and resolvable, but it DIFFERS from the declaration (installed args=${JSON.stringify(entry.args ?? null)}, declared args=${JSON.stringify(want.args)}) — run the installer to converge` }
}

function liveCheck(): Check {
  const v = cliVersion()
  readings.cli = v
  if (!v.present) return { name: 'live.mcpRow', state: 'not-evaluated', detail: `the CodeBuddy CLI could not be read (${v.error}) — a missing client is not a pass` }
  const r = runHostCli(CLI, ['mcp', 'list'], CLI_SCOPE)
  readings.liveListExit = r.status
  if (r.error || r.status !== 0) {
    return { name: 'live.mcpRow', state: 'not-evaluated', detail: `\`mcp list\` could not be read (error=${r.error ?? 'none'}, exit=${String(r.status)}, stderr=${r.stderr.trim().slice(0, 200)})` }
  }
  const row = r.stdout.split(/\r?\n/).find((l) => new RegExp(`^\\s*${SERVER_NAME}\\s*:`).test(l))
  readings.liveRow = row ? row.trim() : null
  if (!row) return { name: 'live.mcpRow', state: 'failed', detail: `codebuddy mcp list has no ${SERVER_NAME} row` }
  // ⛔ A `✓ Connected` is NOT evidence of tool discovery (measured 2026-12-10: the CLI prints ✓ even
  // when tools/list fails) — this check only reports the connect row; the tool count is the
  // selfcheck's proxied arm.
  return /✓\s*Connected/.test(row)
    ? { name: 'live.mcpRow', state: 'passed', detail: `${row.trim()} (a connect row, not a tool count — see codebuddy-stage1-selfcheck)` }
    : { name: 'live.mcpRow', state: 'failed', detail: `the ${SERVER_NAME} row is not connected: ${row.trim()}` }
}

// ── the modes ───────────────────────────────────────────────────────────────────────────────────

function emit(verdict: Verdict, mode: Mode, extra: Record<string, unknown> = {}): never {
  const failed = verdict === 'failed'
  const notEval = verdict === 'not-evaluated'
  const exit = failed ? 1 : notEval ? 3 : 0
  const report = {
    installer: 'codebuddy-mcp-install',
    mode,
    configFile: CONFIG_FILE,
    configDir: CONFIG_DIR,
    home: HOME,
    declaration: DECLARATION,
    verdict,
    exit,
    checks,
    readings,
    ...extra,
  }
  if (AS_JSON) {
    process.stdout.write(JSON.stringify(report, null, 2) + '\n')
  } else {
    console.log(`codebuddy-mcp-install — ${mode}: ${CONFIG_FILE}`)
    for (const c of checks) {
      const mark = c.state === 'passed' ? 'PASS' : c.state === 'failed' ? 'FAIL' : 'NOT-EVALUATED'
      console.log(`  ${mark.padEnd(14)} ${c.name}: ${c.detail}`)
    }
    console.log(`\n=== RESULT: ${verdict.toUpperCase()} (exit ${exit}) ===`)
  }
  process.exit(exit)
}

const decl = readDeclaration()
readings.declarationOk = decl.entry !== null
readings.declaredEntry = decl.entry

if (!decl.entry) {
  push('declaration.readable', 'not-evaluated', decl.reasons.join('; '))
  emit('not-evaluated', MODE)
}
const want = desiredEntry(decl.entry as DeclEntry)
readings.desiredEntry = want
push('declaration.readable', 'passed', `${decl.file} -> ${SERVER_NAME} args=${JSON.stringify(want.args)}`)

// The declaration must name the STABLE, version-independent dist, never a checkout path — that is
// what makes a consumer's install machine-independent (the same rule as agy/Codex).
const argv0 = want.args[0] ?? ''
const isStableDist = path.resolve(argv0) === path.join(HOME, STABLE_DIST_REL)
push('declaration.stableDist', isStableDist ? 'passed' : 'failed',
  isStableDist ? `args[0] expands to the stable dist ${path.join(HOME, STABLE_DIST_REL)}` : `args[0] expands to ${argv0}, not the stable dist ${path.join(HOME, STABLE_DIST_REL)}`)
push('declaration.mcpSubcommand', want.args.includes('mcp') ? 'passed' : 'failed', `args=${JSON.stringify(want.args)} ${want.args.includes('mcp') ? 'carries' : 'lacks'} the \`mcp\` subcommand`)

const before = readConfigText()
readings.configPresent = before.text !== null

if (MODE === 'verify') {
  if (before.text === null) {
    push('config.readable', 'not-evaluated', `${before.reason} — there is no installed state to verify`)
    emit('not-evaluated', MODE)
  }
  push('config.readable', 'passed', `${CONFIG_FILE} (${Buffer.byteLength(before.text, 'utf8')} B)`)
  const servers = parseServers(before.text)
  if (!servers) {
    push('config.shape', 'not-evaluated', `${CONFIG_FILE} is not JSON or carries no mcpServers object — no reading can be taken`)
    emit('not-evaluated', MODE)
  }
  push('config.shape', 'passed', `mcpServers carries ${Object.keys(servers).length} entry/entries`)
  push('foreign.preserved', 'passed', `entries this tool did not create: ${JSON.stringify(foreignNames(servers))} (a verify pass writes nothing)`)
  const entryCheck = verifyEntry(servers, want)
  checks.push({ ...entryCheck, name: 'server.registered' })
  if (DO_LIVE) checks.push(liveCheck())
  const v = verdictOfChecks(checks)
  emit(v === 'passed' ? 'verified' : v, MODE)
}

if (MODE === 'uninstall') {
  if (before.text === null) {
    // An ABSENT config is a certain reading ("nothing is installed"), not a failed one — only an
    // existent-but-unreadable file is not-evaluated.
    push('config.readable', before.presence === 'absent' ? 'passed' : 'not-evaluated', before.reason)
    emit(before.presence === 'absent' ? 'unchanged' : 'not-evaluated', MODE)
  }
  const merged = removeEntry(before.text)
  if (merged.text === null) {
    push('config.shape', 'not-evaluated', merged.detail)
    emit('not-evaluated', MODE)
  }
  if (merged.mode === 'unchanged') {
    push('server.registered', 'passed', merged.detail)
    emit('unchanged', MODE)
  }
  fs.writeFileSync(CONFIG_FILE, merged.text as string)
  push('server.removed', 'passed', merged.detail)
  const after = parseServers(fs.readFileSync(CONFIG_FILE, 'utf8'))
  push('foreign.preserved', after ? 'passed' : 'failed', after ? `remaining entries: ${JSON.stringify(foreignNames(after))}` : 'the rewritten config is no longer parseable')
  emit('uninstalled', MODE)
}

// install / dry-run
let baseText = before.text
if (baseText === null) {
  if (before.presence === 'unreadable') {
    // Cannot read ⇒ cannot preserve foreign entries ⇒ refuse (硬规则 3b). An ABSENT file is the
    // normal first-install state and is created below.
    push('config.readable', 'not-evaluated', before.reason)
    emit('not-evaluated', MODE)
  }
  push('config.readable', 'passed', `${before.reason} — a fresh config will be created`)
  baseText = `${JSON.stringify({ mcpServers: {} }, null, 2)}\n`
  readings.configCreated = true
} else {
  push('config.readable', 'passed', `${CONFIG_FILE} (${Buffer.byteLength(baseText, 'utf8')} B)`)
}
const serversBefore = parseServers(baseText)
if (!serversBefore) {
  push('config.shape', 'not-evaluated', baseText === before.text ? `${CONFIG_FILE} is not JSON or carries no mcpServers object — refusing to overwrite it` : 'the empty base config is unparseable')
  emit('not-evaluated', MODE)
}
readings.foreignEntriesBefore = foreignNames(serversBefore)

const merged = mergeEntry(baseText, want)
if (merged.text === null) {
  push('config.shape', 'not-evaluated', merged.detail)
  emit('not-evaluated', MODE)
}
readings.mergeMode = merged.mode

if (MODE === 'dry-run') {
  push('install.plan', 'passed', merged.detail)
  emit('would-install', MODE, { plannedText: merged.text })
}

if (merged.mode === 'unchanged') {
  push('install.idempotent', 'passed', `${merged.detail}; the file was not written`)
} else {
  fs.mkdirSync(CONFIG_DIR, { recursive: true })
  fs.writeFileSync(CONFIG_FILE, merged.text as string)
  push('install.idempotent', 'passed', `${merged.detail}; a second run with the same declaration writes nothing`)
}
const afterServers = parseServers(fs.readFileSync(CONFIG_FILE, 'utf8'))
push('foreign.preserved', afterServers && JSON.stringify(foreignNames(afterServers)) === JSON.stringify(readings.foreignEntriesBefore) ? 'passed' : 'failed',
  afterServers ? `entries this tool did not create: ${JSON.stringify(foreignNames(afterServers))} (verbatim merge, mode=${merged.mode})` : 'the written config is not parseable')
checks.push(verifyEntry(afterServers ?? {}, want))
if (DO_LIVE) checks.push(liveCheck())
const finalVerdict = verdictOfChecks(checks)
emit(finalVerdict === 'passed' ? (merged.mode === 'unchanged' ? 'unchanged' : 'installed') : finalVerdict, MODE)
