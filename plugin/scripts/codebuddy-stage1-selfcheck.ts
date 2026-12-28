#!/usr/bin/env node --experimental-strip-types
/**
 * codebuddy-stage1-selfcheck.ts — the Stage-1 reading for the CodeBuddy host.
 * (tasks gap-codebuddy-mcp-only-host-onboarding AC2–AC5 → gap-codebuddy-skill-package-parity,
 *  which flipped the delivery arms on 2026-12-15; consumes gap-codebuddy-mcp-phase0-probe)
 *
 * ── WHAT THIS PROVES, AND WHAT IT DELIBERATELY DOES NOT ────────────────────────────────────────
 * ⚠️ 2026-12-15 (task gap-codebuddy-skill-package-parity, human ruling option C): CodeBuddy is no
 * longer MCP-only. It is declared `interactive` + `{set:"portable", delivery:"package"}` and
 * receives the SAME 12 portable skills as Codex/agy, after Phase 1 measured all six delivery arms
 * as passed (docs/evidence/codebuddy-skill-delivery-measurement.json). The two declaration arms
 * flipped accordingly: `declaration.skillsNone` → `declaration.skillsDelivered` (a COUNT of what the
 * package carries) and `declaration.noDriverSkillsDelivered` → `declaration.executionSkillsFailClosed`
 * (the wording that makes delivering `execute`/`loop-driver`/`drivers` defensible). Role stays
 * `interactive`: no driver primitive, no cross-session delivery.
 *
 * This check takes the readings that make the claim falsifiable:
 *
 *   1. DECLARATION   — `hosts.codebuddy` is `interactive`, declares package delivery, carries every
 *                      declared portable skill, and each execution skill states its fail-closed
 *                      clauses. A declaration drifting in EITHER direction reds.
 *   2. TRACKED CONFIG — `plugin/codebuddy/mcp_config.json` is STRICT JSON, names the stable dist
 *                      `~/.local/share/quay/quay.js mcp`, and carries no machine-absolute path.
 *   3. INSTALL        — the REAL installer (one implementation: codebuddy-mcp-install.ts) runs into
 *                      an ISOLATED config dir over a config that already carries a FOREIGN entry:
 *                      the entry must survive VERBATIM, and a second install must leave the file
 *                      byte-identical (idempotent).
 *   4. REAL SESSION   — real `codebuddy mcp list` from a NESTED cwd: the installed entry must
 *                      connect. ⛔ A `✓ Connected` is NOT a tool reading (measured 2026-12-10: the
 *                      CLI prints ✓ even when tools/list fails), so the tool count comes from the
 *                      CLIENT'S OWN initialize/tools-list, captured through a transparent proxy and
 *                      judged by the ONE existing judge (`codebuddy-mcp-path-probe.ts#judgeProxyLog`).
 *                      The Quay task-management tools must actually be named in that response.
 *   5. ISOLATION      — the operator's REAL `~/.codebuddy` config is fingerprinted before/after and
 *                      must be byte-identical; every CLI invocation must be local-only (zero
 *                      model-capable argv).
 *
 * ⛔ NOT-EVALUATED IS ITS OWN VERDICT (硬规则 3b): an absent CLI, an uninstallable isolated dist
 * (the vendored build is gitignored — a fresh worktree has none), or an unreadable config exit 3
 * with a named reason. None of them is a pass, and none is reported as a CodeBuddy defect.
 *
 * 6. PHASE 0 CONSUMPTION (task gap-codebuddy-stage1-phase0-consumption) — with `--require-phase0
 *    <path>` the Phase 0 evidence report becomes a REQUIRED INPUT, not a decoration: an absent /
 *    unparsable / unmeasured report is `not-evaluated` (exit 3, the path named) and NEVER a pass,
 *    while a usable report is CROSS-JUDGED against the live reading taken above (report tool set ⊆
 *    live tool set, protocolVersion equal, both spawn cwds nested, not-evaluated dimensions still
 *    declared). A mutation of the report that contradicts the live reading ⇒ `failed` (exit 1).
 *    ⛔ Accepting the flag and exiting 0 would be an ECHO (硬规则 4 推论三): it proves the parser
 *    saw a path, not that the report was read.
 *
 * Usage:
 *   node --experimental-strip-types plugin/scripts/codebuddy-stage1-selfcheck.ts [--json]
 *        [--codebuddy <path>] [--timeout <seconds>] [--no-live]
 *        [--require-phase0 <path>]
 *
 * Exit: 0 = pass · 1 = fail · 3 = not evaluated (named reason).
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { parse as parseYaml } from 'yaml'
// `readFileOrNull` — the shared UTF-8 read-or-null reader. This file carried a private `readText`
// with the byte-identical body (semantic-dedup-scan, finding
// `readtext-three-copies-of-readfileornull`); the shared home already existed and was already
// imported here, so the copy was pure maintainability debt.
import { parseArgs as baseParseArgs, helpExit, readFileOrNull, readJsonOrNull } from './gate-script-base.ts'
import {
  type InvocationRecord,
  type Verdict,
  diffFingerprints,
  fingerprintPaths,
  findEntry,
  makeIsolation,
  parseMcpList,
  parseVersion,
  PROXY_SHIM,
  readJsonl,
  removeIsolation,
  runCodebuddy,
  sha256File,
  userConfigPaths,
  verdictFrom,
  writeShim,
} from './codebuddy-probe-lib.ts'
import { judgeProxyLog } from './codebuddy-mcp-path-probe.ts'

interface Check { name: string; state: Verdict; detail: string; evidence?: Record<string, unknown> }

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..')
const PLUGIN_ROOT = path.join(REPO_ROOT, 'plugin')
const DECLARATION_FILE = path.join(PLUGIN_ROOT, 'codebuddy', 'mcp_config.json')
const HOSTS_FILE = path.join(PLUGIN_ROOT, 'hosts.json')
const INSTALLER = path.join(PLUGIN_ROOT, 'scripts', 'codebuddy-mcp-install.ts')
const SYNC_DIST = path.join(PLUGIN_ROOT, 'scripts', 'codex-mcp-sync.sh')
const SERVER_NAME = 'quay'
const PROXIED_SERVER_NAME = 'quay-proxied'
/** The tools a Quay MCP host must be able to CALL — the same subset the Phase 0 probe recorded. */
const TASK_MANAGEMENT_TOOLS = ['task_list', 'task_get', 'task_write', 'task_check']
/** The `probe` name the consumed Phase 0 report MUST carry (anything else is a different carrier). */
const PHASE0_PROBE = 'codebuddy-phase0-measurement'
/** The Phase 0 dimensions that must STAY declared not-evaluated — a report that silently claims
 *  them measured is exactly the "we measured everything" drift this cross-check exists to catch. */
const PHASE0_UNATTEMPTED_DIMENSIONS = ['projectScopeInSession', 'modelRoundTripToolDiscovery']
/** A host whose DECLARATION must never hand CodeBuddy execution authority. */
const FORBIDDEN_DELIVERED_SKILLS = ['execute', 'loop-driver', 'drivers']

const USAGE = [
  'codebuddy-stage1-selfcheck — is the CodeBuddy MCP-only host actually live?',
  '',
  'usage: node --experimental-strip-types plugin/scripts/codebuddy-stage1-selfcheck.ts [options]',
  '',
  '  --json              machine-readable report',
  '  --codebuddy <path>  the CLI to drive (default: codebuddy)',
  '  --timeout <s>       per-spawn timeout (default: 180)',
  '  --no-live           skip the live arms (they then report not-evaluated, never passed)',
  '  --require-phase0 <path>',
  '                      consume the Phase 0 report as a REQUIRED input: absent/unparsable/',
  '                      unmeasured ⇒ not-evaluated (exit 3), usable ⇒ cross-judged against the',
  '                      live reading below (a contradiction ⇒ failed)',
  '',
  'Exit: 0 = pass · 1 = fail · 3 = not evaluated',
  '⛔ Writes only inside a throwaway isolated HOME/config dir; the operator\'s ~/.codebuddy is read-only.',
].join('\n')

const parsed = baseParseArgs(process.argv, {
  minArgs: 0,
  usage: '[--json] [--codebuddy <path>] [--timeout <s>] [--no-live] [--require-phase0 <path>]',
  flags: {
    json: { type: 'boolean' },
    codebuddy: { type: 'string' },
    timeout: { type: 'string' },
    'no-live': { type: 'boolean' },
    'require-phase0': { type: 'string' },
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
const CLI = typeof parsed.flags.codebuddy === 'string' ? parsed.flags.codebuddy : (process.env.CODEBUDDY_BIN || 'codebuddy')
const TIMEOUT_MS = Number(typeof parsed.flags.timeout === 'string' ? parsed.flags.timeout : 180) * 1000
const LIVE = parsed.flags['no-live'] !== true
/** The Phase 0 report the caller requires us to CONSUME — null = not required (flag absent). */
const REQUIRE_PHASE0 = typeof parsed.flags['require-phase0'] === 'string' ? (parsed.flags['require-phase0'] as string) : null

const checks: Check[] = []
const push = (name: string, state: Verdict, detail: string, evidence?: unknown) =>
  checks.push(evidence === undefined ? { name, state, detail } : { name, state, detail, evidence })
const readings: Record<string, unknown> = {}

function runNode(args: string[], env: NodeJS.ProcessEnv = process.env, cwd = REPO_ROOT) {
  return spawnSync(process.execPath, ['--no-warnings', '--experimental-strip-types', ...args], {
    cwd, env, encoding: 'utf8', timeout: TIMEOUT_MS, maxBuffer: 32 * 1024 * 1024,
  })
}

function exists(p: string): boolean { try { fs.accessSync(p); return true } catch { return false } }

/**
 * An UNAUTHENTICATED client is a missing READING, not a host defect (see agy-stage1-selfcheck's same
 * rule): it can say nothing about the package or the server. This selfcheck only uses local
 * subcommands (`--version`, `mcp list`, `mcp add-json`), so on today's CLI it never needs a login —
 * but a version that starts requiring one must land in `not-evaluated` WITH THIS REASON, never in
 * `failed` (which would blame the onboarding) and never in `passed` (硬规则 3b).
 */
function looksUnauthenticated(text: string): boolean {
  return /authentication failed|not authenticated|authentication required|please (?:log|sign) ?in|unauthori[sz]ed/i.test(text)
}

// ── 1. the declaration (hosts.json) ─────────────────────────────────────────────────────────────

/**
 * The three fail-closed clauses a host that receives the EXECUTION-SURFACE skills must state in its
 * `## Host mapping` (task gap-codebuddy-skill-package-parity, AC2/AC5; human ruling 2026-12-15).
 * They are the whole risk of granting `execute` / `loop-driver` / `drivers` to a host with no
 * subagent primitive: a serial run is allowed, a FABRICATED independent audit is not, and a gate
 * refusal is not a disagreement to be overcome. Each predicate is a phrase the body must carry —
 * a prose mention elsewhere in the file does not count (the section slice is positional).
 */
const FAIL_CLOSED_CLAUSES: Array<{ id: string; match: (section: string) => boolean }> = [
  { id: 'serial-fallback', match: (t) => /\bserial(ly)?\b/i.test(t) },
  { id: 'independent-audit-not-fabricated', match: (t) => /independent/i.test(t) && /\baudit/i.test(t) },
  { id: 'gate-refusal-not-force-passed', match: (t) => /\bgate\b/i.test(t) && /refus/i.test(t) && /(?:never|⛔|not)\b[^.\n]{0,140}(?:force|push|pass)/i.test(t) },
]

/** The section body of a `## … Host mapping …` heading, to the next `## ` heading (or EOF). */
function hostMappingSection(text: string): string | null {
  const m = text.match(/^##\s+.*Host mapping.*$/im)
  if (!m) return null
  const rest = text.slice((m.index ?? 0) + m[0].length)
  const next = rest.search(/^##\s+/m)
  return next >= 0 ? rest.slice(0, next) : rest
}

function checkHostDeclaration(): void {
  const hosts = readJsonOrNull<any>(HOSTS_FILE)
  const h = hosts?.hosts?.codebuddy
  if (!h) {
    push('declaration.codebuddy', 'failed', `${HOSTS_FILE} declares no hosts.codebuddy`)
    return
  }
  readings.declaration = { role: h.role, skills: h.skills, mcpKind: h.mcp?.kind ?? null }
  push('declaration.codebuddy', h.role === 'interactive' ? 'passed' : 'failed',
    `hosts.codebuddy.role=${JSON.stringify(h.role ?? null)} (must be "interactive" — CodeBuddy must never be a driver)`)
  // ── the DELIVERY arm (flipped 2026-12-15: this arm used to assert `skills.set === "none"`) ────
  // The direction changed because Phase 1 MEASURED delivery, not because the old claim was wrong for
  // its date. It is a COUNT of what the package actually carries, never a boolean on the declaration:
  // a declaration saying `portable` while the tree carries nothing is the failure mode to catch.
  const declared = h.skills ?? {}
  const declaredOk = declared.set === 'portable' && declared.delivery === 'package'
  const pkgDir = path.join(PLUGIN_ROOT, 'codebuddy')
  const portable: Array<{ name?: unknown }> = Array.isArray(hosts?.portableSkills) ? hosts.portableSkills : []
  const missing = portable
    .map((s) => String(s?.name ?? ''))
    .filter((n) => n !== '' && !exists(path.join(pkgDir, 'skills', n, 'SKILL.md')))
  const delivered = portable.length - missing.length
  push('declaration.skillsDelivered',
    declaredOk && portable.length > 0 && missing.length === 0 ? 'passed' : 'failed',
    `hosts.codebuddy.skills=${JSON.stringify(declared)} (must be {set:"portable", delivery:"package"}); ` +
      `plugin/codebuddy/skills/ carries ${delivered}/${portable.length} declared skill(s)` +
      (missing.length === 0 ? '' : `; MISSING: ${missing.join(', ')}`))

  // ── the fail-closed wording arm (replaces `declaration.noDriverSkillsDelivered`) ─────────────
  // Handing this host `execute` / `loop-driver` / `drivers` is only defensible because each of them
  // states what it will NOT do. A delivered execution skill whose mapping is silent about the
  // serial fallback, the un-fabricable independent audit, or the un-forceable gate refusal has lost
  // the wording that made the grant safe — so the wording is judged HERE, per skill and per clause.
  const silent: string[] = []
  for (const name of FORBIDDEN_DELIVERED_SKILLS) {
    const text = readFileOrNull(path.join(PLUGIN_ROOT, 'skills', name, 'SKILL.md'))
    if (text === null) { silent.push(`${name}: SKILL.md unreadable`); continue }
    const section = hostMappingSection(text)
    if (section === null) { silent.push(`${name}: no "## Host mapping" section`); continue }
    const missingClauses = FAIL_CLOSED_CLAUSES.filter((c) => !c.match(section)).map((c) => c.id)
    if (missingClauses.length > 0) silent.push(`${name}: missing ${missingClauses.join(', ')}`)
  }
  push('declaration.executionSkillsFailClosed', silent.length === 0 ? 'passed' : 'failed',
    silent.length === 0
      ? `all ${FORBIDDEN_DELIVERED_SKILLS.length} delivered execution skills state ${FAIL_CLOSED_CLAUSES.map((c) => c.id).join(' / ')} in their ## Host mapping`
      : `${silent.length}/${FORBIDDEN_DELIVERED_SKILLS.length} delivered execution skill(s) carry incomplete fail-closed wording: ${silent.join('; ')}`)
}

// ── 2. the tracked declaration ──────────────────────────────────────────────────────────────────

function stableDistWrite(isoHome: string): string {
  return path.join(isoHome, '.local', 'share', 'quay', 'quay.js')
}

function checkTrackedConfig(isoHome: string): boolean {
  const raw = readFileOrNull(DECLARATION_FILE)
  if (raw === null) {
    push('config.tracked', 'failed', `${DECLARATION_FILE} is missing`)
    return false
  }
  let doc: any = null
  try { doc = JSON.parse(raw) } catch (err: any) {
    push('config.tracked', 'failed', `${DECLARATION_FILE} is not STRICT JSON (${err?.message}) — CodeBuddy reads JSON, not JSONC`)
    return false
  }
  const entry = doc?.mcpServers?.[SERVER_NAME]
  push('config.tracked', 'passed', `${DECLARATION_FILE} is strict JSON and declares mcpServers.${SERVER_NAME}`)
  const argv0 = Array.isArray(entry?.args) ? String(entry.args[0] ?? '') : ''
  const portable = argv0.startsWith('~/.local/share/quay/')
  const expanded = argv0.startsWith('~/') ? path.join(isoHome, argv0.slice(2)) : argv0
  const isStable = path.resolve(expanded) === path.resolve(stableDistWrite(isoHome))
  push('config.stableDist', portable && isStable && argv0.includes('mcp') === false && Array.isArray(entry?.args) && entry.args.includes('mcp')
    ? 'passed'
    : 'failed',
  `args=${JSON.stringify(entry?.args ?? null)} — must be ["~/.local/share/quay/quay.js", "mcp"] (portable tilde, stable dist, mcp subcommand)`)
  const absolute = /"(?:\/(?:home|Users|data|tmp)\/)/.test(raw)
  push('config.noMachinePath', absolute ? 'failed' : 'passed',
    absolute ? `${DECLARATION_FILE} pins a machine-absolute path — the tracked file must stay portable` : 'no machine-absolute path in the tracked declaration')
  return portable && isStable && Array.isArray(entry?.args) && entry.args.includes('mcp')
}

// ── 3. the isolated workspace the REAL session runs from ───────────────────────────────────────

/**
 * Build the workspace a real session launches from: a COPY of this repo's own `.quay/config.yml`
 * (so the spawned server reads the real declaration) plus symlinks for every RELATIVE path that
 * config names — derived from the config itself, never a hand-written list. The links are read-only
 * surfaces (packages/tasks/adr); the session only initializes and lists tools.
 */
function prepareWorkspace(workspace: string): { ok: boolean; reason: string; links: string[] } {
  const cfg = readFileOrNull(path.join(REPO_ROOT, '.quay', 'config.yml'))
  if (cfg === null) return { ok: false, reason: 'this repo has no readable .quay/config.yml to copy', links: [] }
  let doc: any = null
  try { doc = parseYaml(cfg) } catch (err: any) { return { ok: false, reason: `.quay/config.yml is unparsable: ${err?.message}`, links: [] } }
  const rels: string[] = []
  for (const p of Object.values<any>(doc?.providers ?? {})) {
    if (!p || p.enabled !== true) continue
    for (const v of [p.path, p.tasks_dir, ...Object.values<string>(p.env ?? {})]) {
      if (typeof v === 'string' && (v.startsWith('./') || v.startsWith('../'))) rels.push(v)
    }
  }
  const links: string[] = []
  for (const rel of rels) {
    const first = rel.replace(/^\.\//, '').split('/')[0]
    if (!first || first === '..' || first === '.') continue
    const target = path.join(REPO_ROOT, first)
    const link = path.join(workspace, first)
    if (!exists(target) || exists(link)) continue
    try { fs.symlinkSync(target, link); links.push(`${first} -> ${target}`) } catch { /* a link we cannot make is reported below */ }
  }
  fs.mkdirSync(path.join(workspace, '.quay'), { recursive: true })
  fs.writeFileSync(path.join(workspace, '.quay', 'config.yml'), cfg)
  const missing = rels.map((r) => r.replace(/^\.\//, '').split('/')[0]).filter((f, i, a) => a.indexOf(f) === i && !exists(path.join(workspace, f)))
  return missing.length === 0
    ? { ok: true, reason: `copied .quay/config.yml; ${links.length} relative path(s) resolve (${links.join(', ')})`, links }
    : { ok: false, reason: `the copied config names ${missing.length} relative path(s) with no workspace counterpart: ${missing.join(', ')}`, links }
}

// ── 6. the Phase 0 report as a REQUIRED input (--require-phase0) ───────────────────────────────
//
// ⛔ The flag existing and exiting 0 would be an ECHO (硬规则 4 推论三): it shows the parser saw a
// path, not that the report was read. So the report's readings ENTER the verdict in two ways:
//   · unreadable/unmeasured ⇒ every phase0 arm not-evaluated (exit 3), the path/reason named;
//   · usable ⇒ the report is CROSS-JUDGED against the LIVE reading taken above. Each cross arm can
//     be made to take FALSE by a report mutation (see the negative arms in
//     plugin/test/codebuddy-stage1-adapter.test.mjs) — that mutability is what makes it a
//     measurement rather than a restatement of the report.

function phase0Path(p: string): string {
  // The SAME root anchor the tracked-config arm uses (REPO_ROOT from import.meta.dirname), so the
  // criterion's own cwd cannot change what gets read.
  return path.isAbsolute(p) ? p : path.join(REPO_ROOT, p)
}

function checkPhase0Consumption(requested: string): void {
  const file = phase0Path(requested)
  const live = (readings.proxied as any)?.judgment ?? null
  const dependentsNotEvaluated = (why: string): void => {
    for (const name of ['phase0.taskManagementTools', 'phase0.initialize', 'phase0.nestedCwd', 'phase0.dimensionsNotAttempted']) {
      push(name, 'not-evaluated', why)
    }
  }

  const raw = readFileOrNull(file)
  if (raw === null) {
    push('phase0.consumed', 'not-evaluated',
      `the required Phase 0 report is MISSING at ${file} — an absent carrier is not a measurement (硬规则 5)`)
    dependentsNotEvaluated(`the Phase 0 report at ${file} could not be read, so there is nothing to cross-judge`)
    return
  }
  let doc: any = null
  try { doc = JSON.parse(raw) } catch (err: any) {
    push('phase0.consumed', 'not-evaluated',
      `the required Phase 0 report at ${file} is NOT parseable JSON (${err?.message ?? String(err)}) — an unreadable report is not a pass`)
    dependentsNotEvaluated(`the Phase 0 report at ${file} is unparsable, so there is nothing to cross-judge`)
    return
  }
  if (doc?.probe !== PHASE0_PROBE) {
    push('phase0.consumed', 'not-evaluated',
      `the file at ${file} is not the Phase 0 report: probe=${JSON.stringify(doc?.probe ?? null)} (required ${JSON.stringify(PHASE0_PROBE)})`)
    dependentsNotEvaluated(`the file at ${file} is not the Phase 0 report, so there is nothing to cross-judge`)
    return
  }
  if (doc?.assertMeasured?.ok !== true) {
    push('phase0.consumed', 'not-evaluated',
      `the Phase 0 report at ${file} does not assert a complete measurement: assertMeasured=${JSON.stringify(doc?.assertMeasured ?? null)} — an unmeasured report is not a pass`)
    dependentsNotEvaluated(`the Phase 0 report at ${file} is unmeasured (assertMeasured.ok !== true), so its readings cannot be cross-judged`)
    return
  }
  push('phase0.consumed', 'passed',
    `consumed ${file}: probe=${String(doc.probe)}, assertMeasured.ok=true, verdicts={compatibility:${String(doc?.verdicts?.compatibility)}, mcpPath:${String(doc?.verdicts?.mcpPath)}}`)

  // ── arm 6a. the report's tool set must be a SUBSET of the live client's tools/list ──────────
  const reportTools: string[] = Array.isArray(doc?.quayPositiveControl?.toolsResponse?.names)
    ? doc.quayPositiveControl.toolsResponse.names.map((n: unknown) => String(n))
    : []
  const liveTools: string[] = live && Array.isArray(live?.toolsResponse?.names) && live.toolsResponse.ok === true
    ? live.toolsResponse.names.map((n: unknown) => String(n))
    : []
  const reportLacksTaskTools = TASK_MANAGEMENT_TOOLS.filter((t) => !reportTools.includes(t))
  const absentFromLive = reportTools.filter((t) => !liveTools.includes(t))
  if (reportTools.length === 0) {
    push('phase0.taskManagementTools', 'not-evaluated',
      `the Phase 0 report names no tools under quayPositiveControl.toolsResponse.names — nothing to cross-judge`)
  } else if (reportLacksTaskTools.length > 0) {
    push('phase0.taskManagementTools', 'failed',
      `the Phase 0 report does not declare the Quay task-management tools ${reportLacksTaskTools.join('/')} (it names ${reportTools.length}: ${reportTools.join(', ')}) — the consumed report must be about THIS host`)
  } else if (liveTools.length === 0) {
    push('phase0.taskManagementTools', 'not-evaluated',
      `no live tools/list reading was taken (${LIVE ? 'the live arm did not produce a tool set' : '--no-live'}), so the report's ${reportTools.length} tool(s) cannot be cross-judged`)
  } else if (absentFromLive.length > 0) {
    push('phase0.taskManagementTools', 'failed',
      `the Phase 0 report declares ${reportTools.length} tool(s); ${absentFromLive.length} do NOT appear in the live client's tools/list: ${absentFromLive.join(', ')} (live count ${liveTools.length})`)
  } else {
    push('phase0.taskManagementTools', 'passed',
      `all ${reportTools.length} Phase 0 tool(s) are present in the live tools/list (${liveTools.length} live tool(s), absent from live = [])`)
  }

  // ── arm 6b. initialize protocolVersion must be the SAME on both sides ───────────────────────
  const reportInit = doc?.quayPositiveControl?.initializeResponse
  const reportProto = typeof reportInit?.protocolVersion === 'string' ? reportInit.protocolVersion : null
  const liveProto = typeof live?.initializeResponse?.protocolVersion === 'string' ? live.initializeResponse.protocolVersion : null
  const liveInitOk = Boolean(live?.initializeResponse?.seen === true && live?.initializeResponse?.ok === true)
  if (reportInit?.seen !== true || reportInit?.ok !== true || reportProto === null) {
    push('phase0.initialize', 'not-evaluated',
      `the Phase 0 report does not carry a completed initialize (seen=${String(reportInit?.seen ?? null)}, ok=${String(reportInit?.ok ?? null)}, protocolVersion=${JSON.stringify(reportProto)}) — nothing to cross-judge`)
  } else if (!liveInitOk || liveProto === null) {
    push('phase0.initialize', 'not-evaluated',
      `the live client's initialize was not observed (${LIVE ? 'the live arm produced no completed handshake' : '--no-live'}), so protocolVersion ${reportProto} cannot be cross-judged`)
  } else if (reportProto !== liveProto) {
    push('phase0.initialize', 'failed',
      `protocolVersion mismatch: the Phase 0 report says ${reportProto}, the live client negotiated ${liveProto}`)
  } else {
    push('phase0.initialize', 'passed',
      `protocolVersion agrees on both sides: report=${reportProto}, live=${liveProto} (live initialize seen && ok)`)
  }

  // ── arm 6c. BOTH spawn cwds must be a nested session cwd ────────────────────────────────────
  // A path SEGMENT test, not a substring test: "/tmp/not-nested" contains "nested" as a substring
  // and would otherwise be reported as a nested cwd (the negative arm below pins this).
  const isNestedCwd = (cwd: unknown): boolean => typeof cwd === 'string' && cwd.split(/[\\/]+/).includes('nested')
  const reportCwd = doc?.quayPositiveControl?.proxySpawn?.cwd
  const liveCwd = live?.proxySpawn?.cwd
  if (typeof reportCwd !== 'string' || reportCwd.length === 0) {
    push('phase0.nestedCwd', 'not-evaluated',
      `the Phase 0 report carries no proxySpawn.cwd (${JSON.stringify(reportCwd ?? null)}) — nothing to cross-judge`)
  } else if (!isNestedCwd(reportCwd)) {
    push('phase0.nestedCwd', 'failed',
      `the Phase 0 report's session cwd is NOT nested: ${reportCwd} (no "nested" path segment); live cwd: ${String(liveCwd ?? '(none)')}`)
  } else if (typeof liveCwd !== 'string' || liveCwd.length === 0) {
    push('phase0.nestedCwd', 'not-evaluated',
      `no live session cwd was observed (${LIVE ? 'the live arm produced no proxy spawn' : '--no-live'}), so report cwd ${reportCwd} cannot be cross-judged`)
  } else if (!isNestedCwd(liveCwd)) {
    push('phase0.nestedCwd', 'failed',
      `the LIVE session cwd is NOT nested: ${liveCwd} (no "nested" path segment); report cwd: ${reportCwd}`)
  } else {
    push('phase0.nestedCwd', 'passed',
      `both session cwds are nested: report=${reportCwd}, live=${liveCwd}`)
  }

  // ── arm 6d. the un-attempted dimensions must STILL be declared, with reasons ────────────────
  const notEvaluated = Array.isArray(doc?.notEvaluated) ? doc.notEvaluated : null
  if (notEvaluated === null) {
    push('phase0.dimensionsNotAttempted', 'not-evaluated',
      `the Phase 0 report carries no notEvaluated array — the un-attempted dimensions cannot be read`)
  } else {
    const named = (d: string): any => notEvaluated.find((e: any) => typeof e?.dimension === 'string' && String(e.dimension).includes(d))
    const missing = PHASE0_UNATTEMPTED_DIMENSIONS.filter((d) => !named(d))
    const noReason = PHASE0_UNATTEMPTED_DIMENSIONS.filter((d) => { const e = named(d); return e && !(typeof e.reason === 'string' && e.reason.trim().length > 0) })
    if (missing.length > 0 || noReason.length > 0) {
      push('phase0.dimensionsNotAttempted', 'failed',
        `the Phase 0 report no longer declares its un-attempted dimension(s) with a reason: missing=${missing.join(', ') || '[]'}, no-reason=${noReason.join(', ') || '[]'} (notEvaluated now carries ${notEvaluated.length} entr(y/ies)) — a report that claims everything measured must not pass silently`)
    } else {
      push('phase0.dimensionsNotAttempted', 'passed',
        `${PHASE0_UNATTEMPTED_DIMENSIONS.length} dimension(s) still declared not-evaluated WITH reasons: ${PHASE0_UNATTEMPTED_DIMENSIONS.join(', ')} (notEvaluated carries ${notEvaluated.length} entr(y/ies))`)
    }
  }
}

// ── the run ────────────────────────────────────────────────────────────────────────────────────

const iso = makeIsolation('codebuddy-stage1-')
const invocations: InvocationRecord[] = []
const realCfg = userConfigPaths(os.homedir())
const realFingerprintsBefore = fingerprintPaths(realCfg.paths)

function finish(): never {
  const realAfter = fingerprintPaths(realCfg.paths)
  const isolationDiff = diffFingerprints(realFingerprintsBefore, realAfter)
  push('isolation.userConfigUntouched', isolationDiff.length === 0 ? 'passed' : 'failed',
    isolationDiff.length === 0
      ? `the operator's ${realCfg.paths.length} real CodeBuddy config path(s) are byte-identical before/after (${realCfg.configDir})`
      : `the real CodeBuddy config CHANGED: ${isolationDiff.join(', ')}`)
  const modelCapable = invocations.filter((i) => i.modelCapable)
  push('isolation.zeroModelCalls', modelCapable.length === 0 ? 'passed' : 'failed',
    `${invocations.length} CLI invocation(s), ${modelCapable.length} model-capable (every spawn ran with HOME/CODEBUDDY_CONFIG_DIR redirected and CODEBUDDY_BASE_URL on a discard port)`)
  readings.invocations = invocations

  removeIsolation(iso)
  const verdict = verdictFrom(checks.map((c) => c.state))
  const exit = verdict === 'failed' ? 1 : verdict === 'not-evaluated' ? 3 : 0
  const report = { selfcheck: 'codebuddy-stage1', isolatedRoot: iso.root, verdict, exit, checks, readings }
  if (AS_JSON) {
    process.stdout.write(JSON.stringify(report, null, 2) + '\n')
  } else {
    console.log(`codebuddy-stage1-selfcheck — isolated root: ${iso.root}`)
    for (const c of checks) {
      const mark = c.state === 'passed' ? 'PASS' : c.state === 'failed' ? 'FAIL' : 'NOT-EVALUATED'
      console.log(`  ${mark.padEnd(14)} ${c.name}: ${c.detail}`)
    }
    console.log(`\n=== RESULT: ${verdict.toUpperCase()} (exit ${exit}) ===`)
  }
  process.exit(exit)
}

checkHostDeclaration()
checkTrackedConfig(iso.homeDir)

// The installed dist the tracked declaration points at: installed from THIS tree's vendored build
// by the ONE existing installer-of-the-stable-dist (codex-mcp-sync.sh), so the reading is a real
// `~/.local/share/quay/quay.js` rather than a stub. A worktree without a build reports not-evaluated.
{
  const distSrc = path.join(PLUGIN_ROOT, 'vendor', 'quay', 'dist', 'quay.js')
  if (!exists(distSrc)) {
    push('dist.installed', 'not-evaluated', `no vendored build at ${distSrc} — build the plugin (node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs && bash plugin/scripts/sync-vendor.sh --sync-dist)`)
  } else {
    const r = spawnSync('bash', [SYNC_DIST, '--install-only', '--dist-root', PLUGIN_ROOT], {
      cwd: REPO_ROOT, encoding: 'utf8', timeout: TIMEOUT_MS, env: { ...process.env, HOME: iso.homeDir },
    })
    const ok = r.status === 0 && exists(stableDistWrite(iso.homeDir))
    push('dist.installed', ok ? 'passed' : 'not-evaluated',
      ok ? `installed this tree's vendored build to ${stableDistWrite(iso.homeDir)}`
        : `could not install the stable dist into the isolated HOME (exit ${String(r.status)}): ${(r.stderr || r.stdout || '').trim().slice(0, 300)}`)
  }
}

// The real CLI (its ABSENCE is a recorded reading, never a CodeBuddy defect).
const version = (() => {
  if (!LIVE) return { present: false, version: null, reason: '--no-live' }
  const r = runCodebuddy({ bin: CLI, args: ['--version'], cwd: iso.workspace, iso, timeoutMs: TIMEOUT_MS, log: invocations })
  const v = parseVersion(r.stdout)
  return { present: r.status === 0 && v !== null, version: v, reason: r.error ? `could not execute ${CLI} (${r.error})` : `exit ${String(r.status)}` }
})()
readings.codebuddy = version
if (!version.present) {
  readings.cliReason = version.reason
}

// ── the workspace + the install (with a FOREIGN entry present) ─────────────────────────────────
const ws = prepareWorkspace(iso.workspace)
push('workspace.prepared', ws.ok ? 'passed' : 'not-evaluated', ws.reason + (ws.ok ? '' : ' — a real session needs a real declaration'))

const FOREIGN_ENTRY = {
  command: 'node',
  args: ['/opt/foreign/not-ours.mjs', '--serve'],
  env: { FOREIGN_MARKER: 'created-by-someone-else' },
}
const configFile = path.join(iso.configDir, '.mcp.json')
fs.mkdirSync(iso.configDir, { recursive: true })
fs.writeFileSync(configFile, `${JSON.stringify({ mcpServers: { 'foreign-entry': FOREIGN_ENTRY } }, null, 2)}\n`)
const foreignBlockBefore = (() => {
  const t = fs.readFileSync(configFile, 'utf8')
  const start = t.indexOf('"foreign-entry"')
  const end = t.indexOf('}\n  }', start) + 1
  return t.slice(start, end)
})()
const shaBefore = sha256File(configFile)

function runInstaller(...extra: string[]) {
  return runNode([INSTALLER, '--json', '--config-dir', iso.configDir, '--home', iso.homeDir, ...extra], {
    ...process.env, HOME: iso.homeDir, CODEBUDDY_CONFIG_DIR: iso.configDir,
  })
}

{
  const first = runInstaller()
  const doc = (() => { try { return JSON.parse(first.stdout) } catch { return null } })()
  const after1 = fs.readFileSync(configFile, 'utf8')
  const foreignVerbatim = after1.includes(foreignBlockBefore)
  push('install.foreignEntryVerbatim', foreignVerbatim ? 'passed' : 'failed',
    foreignVerbatim
      ? `the pre-existing "foreign-entry" block is byte-identical after install (${foreignBlockBefore.length} B, ${FOREIGN_ENTRY.args.join(' ')})`
      : `the pre-existing "foreign-entry" block was REWRITTEN by the installer — entries this tool did not create must survive verbatim`)
  push('install.ran', first.status === 0 && doc?.verdict === 'installed' ? 'passed' : 'failed',
    `codebuddy-mcp-install exited ${String(first.status)} (verdict ${JSON.stringify(doc?.verdict ?? null)}): ${(doc?.checks || []).map((c: any) => `${c.name}:${c.state}`).join(', ')}`)
  readings.install = { exit: first.status, verdict: doc?.verdict ?? null, checks: doc?.checks ?? null, mergeMode: doc?.readings?.mergeMode ?? null }

  const shaAfterFirst = sha256File(configFile)
  const second = runInstaller()
  const shaAfterSecond = sha256File(configFile)
  const secondDoc = (() => { try { return JSON.parse(second.stdout) } catch { return null } })()
  push('install.idempotent', shaAfterFirst !== null && shaAfterFirst === shaAfterSecond && secondDoc?.verdict === 'unchanged' ? 'passed' : 'failed',
    `second install: sha256 ${shaAfterFirst === shaAfterSecond ? 'unchanged' : 'CHANGED'} (${shaAfterFirst} -> ${shaAfterSecond}), verdict ${JSON.stringify(secondDoc?.verdict ?? null)} — idempotency is the byte reading, not a claim`)
  readings.idempotency = { shaFirst: shaAfterFirst, shaSecond: shaAfterSecond, verdict: secondDoc?.verdict ?? null }

  const verify = runInstaller('--verify')
  const verifyDoc = (() => { try { return JSON.parse(verify.stdout) } catch { return null } })()
  push('install.verify', verify.status === 0 && verifyDoc?.verdict === 'verified' ? 'passed' : 'failed',
    `--verify exited ${String(verify.status)} (verdict ${JSON.stringify(verifyDoc?.verdict ?? null)}): ${(verifyDoc?.checks || []).map((c: any) => `${c.name}:${c.state}`).join(', ')}`)
  readings.verify = verifyDoc
  readings.shaBeforeSeed = shaBefore
}

// ── the REAL session from a NESTED cwd ─────────────────────────────────────────────────────────

const installedEntry = (() => {
  try { return JSON.parse(fs.readFileSync(configFile, 'utf8'))?.mcpServers?.[SERVER_NAME] ?? null } catch { return null }
})()

if (!LIVE || !version.present || !ws.ok) {
  push('session.directConnect', 'not-evaluated',
    !LIVE ? '--no-live: no real session was run'
      : !version.present ? `the CodeBuddy CLI could not be read (${version.reason}) — absence is not a pass`
        : 'the isolated workspace could not be prepared, so a session has no declaration to read')
  push('session.tools', 'not-evaluated', 'depends on the readings above, which could not be taken')
} else {
  const direct = runCodebuddy({ bin: CLI, args: ['mcp', 'list'], cwd: iso.nestedCwd, iso, timeoutMs: TIMEOUT_MS, log: invocations })
  const list1 = parseMcpList(direct.stdout, direct.stderr)
  const row = findEntry(list1, SERVER_NAME)
  const unauthenticated = looksUnauthenticated(`${direct.stdout}\n${direct.stderr}`)
  readings.directList = { exit: direct.status, row: row ?? null, unauthenticated, stdout: direct.stdout.trim().slice(0, 800) }
  push('session.directConnect',
    row?.status === 'connected' ? 'passed' : (direct.error || unauthenticated) ? 'not-evaluated' : 'failed',
    row?.status === 'connected'
      ? `codebuddy mcp list from the nested cwd (${iso.nestedCwd}): ${row.raw}`
      : unauthenticated
        ? `the CLI reports an AUTHENTICATION failure, not a connection failure — the live reading cannot be taken (sign in and re-run): ${`${direct.stdout}${direct.stderr}`.trim().split(/\r?\n/)[0]?.slice(0, 200)}`
        : `no connected ${SERVER_NAME} row from ${iso.nestedCwd} (rows: ${JSON.stringify(list1.entries.map((e) => `${e.name}:${e.status}`))}, error=${direct.error ?? 'none'})`)

  // An unauthenticated client cannot answer either question (initialize or tools): both stay
  // not-evaluated with the SAME named reason, never "failed" (which would blame the onboarding).
  if (unauthenticated) {
    push('session.tools', 'not-evaluated', 'the CLI is not authenticated — the tools reading cannot be taken (sign in and re-run)')
  }

  // ── the CALL/PATH reading: the CLIENT'S OWN initialize + tools/list, through a transparent proxy.
  // ⛔ The proxy adds no behaviour (it forwards lines), so it cannot manufacture a handshake; the
  // judgement is `judgeProxyLog` — the ONE parser the Phase 0 probe introduced (硬规则 5b).
  if (unauthenticated) {
    // (the tools arm above already carries the reason; the proxy arm would only repeat it)
  } else if (!installedEntry) {
    push('session.tools', 'not-evaluated', 'the installed entry could not be read — nothing to proxy')
  } else {
    const shimDir = path.join(iso.root, 'shim')
    fs.mkdirSync(shimDir, { recursive: true })
    const shim = writeShim(shimDir, 'mcp-proxy.mjs', PROXY_SHIM)
    const logFile = path.join(iso.root, 'proxy-events.jsonl')
    const target = { command: process.execPath, args: [String(installedEntry.args[0]), ...installedEntry.args.slice(1)], env: installedEntry.env ?? {} }
    const add = runCodebuddy({
      bin: CLI,
      args: ['mcp', 'add-json', '-s', 'user', PROXIED_SERVER_NAME, JSON.stringify({
        type: 'stdio',
        command: process.execPath,
        args: [shim],
        env: { CODEBUDDY_PROXY_LOG: logFile, CODEBUDDY_PROXY_TARGET: JSON.stringify(target) },
      })],
      cwd: iso.nestedCwd, iso, timeoutMs: TIMEOUT_MS, log: invocations,
    })
    const proxiedRun = add.status === 0
      ? runCodebuddy({ bin: CLI, args: ['mcp', 'list'], cwd: iso.nestedCwd, iso, timeoutMs: TIMEOUT_MS, log: invocations })
      : null
    const { events, missing, error: logError } = readJsonl(logFile)
    const judged = judgeProxyLog(events)
    readings.proxied = { addExit: add.status, listExit: proxiedRun?.status ?? null, events: events.length, logMissing: missing, logError, judgment: judged }
    const tools = judged.toolsResponse
    const foundTaskTools = TASK_MANAGEMENT_TOOLS.filter((t) => tools.names.includes(t))
    const initOk = judged.initializeRequest.seen && judged.initializeResponse.ok
    push('session.initialize', initOk ? 'passed' : 'not-evaluated',
      initOk
        ? `the CLIENT completed initialize (protocolVersion ${String(judged.initializeResponse.protocolVersion)}, server ${JSON.stringify(judged.initializeResponse.serverInfo)}) with cwd ${String(judged.proxySpawn.cwd)}`
        : `the client's own initialize was not observed (events=${events.length}, missing=${missing}${logError ? `, ${logError}` : ''}) — an unobserved handshake is not a handshake`)
    push('session.tools', tools.ok && foundTaskTools.length === TASK_MANAGEMENT_TOOLS.length ? 'passed' : initOk ? 'failed' : 'not-evaluated',
      tools.ok
        ? `${tools.count} tool(s) listed; the declared Quay task-management tools present: ${foundTaskTools.join('/')} (${foundTaskTools.length}/${TASK_MANAGEMENT_TOOLS.length})${tools.count !== foundTaskTools.length ? `; all: ${tools.names.join(', ')}` : ''}`
        : `tools/list did not return a tool set (ok=${tools.ok}, error=${JSON.stringify(tools.error)}) — a ✓ Connected is NOT a tool count (measured 2026-12-10)`)
  }
}

// The Phase 0 report is CONSUMED last: every cross arm needs the live reading above to exist.
if (REQUIRE_PHASE0 !== null) checkPhase0Consumption(REQUIRE_PHASE0)

finish()
