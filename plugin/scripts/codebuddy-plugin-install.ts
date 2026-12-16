#!/usr/bin/env node --experimental-strip-types
/**
 * codebuddy-plugin-install.ts — install / verify quay's CodeBuddy package on the host.
 * (task gap-codebuddy-skill-package-parity, AC4. The ENTRY POINT is codebuddy-plugin-install.sh, a
 *  thin forwarder: a `.sh` that spells `node` itself is counted by the shell-census's embedded-
 *  interpreter ratchet, and the repo's direction is TS + a delegating entry, not a second shell
 *  program — see gate-script-lib.sh#gate_delegate_ts.)
 *
 * ── WHY THIS EXISTS ────────────────────────────────────────────────────────────────────────────
 * CodeBuddy became a package-delivery host on 2026-12-15 (human ruling option C), after Phase 1
 * measured six delivery arms as passed (docs/evidence/codebuddy-skill-delivery-measurement.json).
 * Two of those measurements are the reason this tool judges the INSTALL, not a command's exit code:
 *
 *   · `codebuddy plugin validate` exits 0 / `valid:true` even when the manifest names a skill
 *     directory that does not exist (M1 negative control) — a green validator is not delivery;
 *   · `codebuddy plugin install <dir>` printed `✘ Failed to install plugin(s): Marketplace
 *     'undefined' is not ready` and STILL EXITED 0 (re-measured 2026-12-16 on 2.191.2).
 *
 * So: install with the local-package entry Phase 1 measured (`plugin add -s user --yes`), then READ
 * BACK the install tree and the host's own `plugin list`. A missing CLI is an absent READING
 * (not-evaluated, exit 3), never a pass and never a package defect.
 *
 * ── ONE IMPLEMENTATION OF THE PACKAGE JUDGEMENT ───────────────────────────────────────────────
 * `verifyPackage` / `buildPackage` are IMPORTED from codebuddy-plugin-package.ts, not re-implemented
 * and not re-spawned: the skill set comes from plugin/hosts.json's `portableSkills`, and the runtime
 * + `references/` closures come from that same file's `skillRuntimeClosure`. ⛔ No skill list, no
 * regex, no closure derivation lives here (硬规则 5b).
 *
 * Usage:
 *   bash plugin/scripts/codebuddy-plugin-install.sh [--dry-run|--verify]
 *        [--package <dir>] [--root <dir>] [--codebuddy <path>]
 *        [--config-dir <dir>] [--home <dir>] [--timeout <seconds>] [--json] [--mcp]
 *
 * Exit: 0 = every reading passed · 1 = a reading disagrees · 2 = usage / unreadable input
 *      3 = not evaluated (no CLI, or no install tree to read)
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { parseArgs as baseParseArgs, helpExit } from './gate-script-base.ts'
import {
  buildPackage,
  loadConfig,
  readInstalledPackage,
  verifyPackage,
  type Check,
  type PackageConfig,
} from './codebuddy-plugin-package.ts'

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
const PLUGIN_NAME = 'quay'
type State = 'passed' | 'failed' | 'not-evaluated'
interface Line { state: State; text: string }

const USAGE = [
  'codebuddy-plugin-install — install / verify the quay package on a CodeBuddy host',
  '',
  'usage: bash plugin/scripts/codebuddy-plugin-install.sh [options]',
  '',
  '  --dry-run           print the declared set and every command; WRITE NOTHING',
  '  --verify            judge an EXISTING install (host `plugin list` + install tree)',
  '  --package <dir>     source package (default: <root>/plugin/codebuddy)',
  '  --root <dir>        repo root (default: this script\'s repo)',
  '  --codebuddy <path>  the CodeBuddy binary (default: $CODEBUDDY_BIN or `codebuddy` on PATH)',
  '  --config-dir <dir>  config dir (default: $CODEBUDDY_CONFIG_DIR or <home>/.codebuddy)',
  '  --home <dir>        HOME for the host CLI (default: $HOME)',
  '  --timeout <s>       per CLI call (default: 180)',
  '  --json              machine-readable verdict',
  '  --mcp               ALSO register the user-level MCP server (codebuddy-mcp-install.sh);',
  '                      with --verify, a MISSING quay row in .mcp.json is then a failure',
  '  --marketplace <name> the marketplace id to install under (default: quay). The package is',
  '                      assembled into <config dir>/plugin-packages/<name> and registered as a',
  '                      DIRECTORY marketplace, so `plugin install -s user quay@<name>` is',
  '                      reproducible and idempotent (a second run leaves the tree identical).',
  '',
  'Exit: 0 = pass · 1 = a reading disagrees · 2 = usage · 3 = not evaluated',
  '⛔ Reads/writes only the config dir you name; the operator\'s real ~/.codebuddy is untouched',
  '   unless you point --config-dir/--home at it deliberately.',
].join('\n')

const parsed = baseParseArgs(process.argv, {
  minArgs: 0,
  usage: '[--dry-run|--verify] [--package <dir>] [--root <dir>] [--codebuddy <path>] [--config-dir <dir>] [--home <dir>] [--timeout <s>] [--json] [--mcp]',
  flags: {
    'dry-run': { type: 'boolean' },
    verify: { type: 'boolean' },
    package: { type: 'string' },
    root: { type: 'string' },
    codebuddy: { type: 'string' },
    'config-dir': { type: 'string' },
    home: { type: 'string' },
    timeout: { type: 'string' },
    json: { type: 'boolean' },
    mcp: { type: 'boolean' },
    marketplace: { type: 'string' },
  },
  help: 'return',
  unknown: 'reject',
})
if (parsed.help) helpExit(USAGE)
if (parsed.error) {
  console.error(parsed.error)
  // ⛔ The sanctioned form: setting the exit CODE lets a piped stdout flush. Calling the
  // exit primitive here is what the stdout-truncation guard
  // (plugin/test/stdout-pipe-exit-guard.test.mjs) ratchets against.
  process.exitCode = 2
}

const MODE: 'install' | 'verify' | 'dry-run' =
  parsed.flags['dry-run'] === true ? 'dry-run' : parsed.flags.verify === true ? 'verify' : 'install'
const AS_JSON = parsed.flags.json === true
const ROOT = path.resolve(typeof parsed.flags.root === 'string' ? parsed.flags.root : path.join(SCRIPT_DIR, '..', '..'))
const PACKAGE = path.resolve(typeof parsed.flags.package === 'string' ? parsed.flags.package : path.join(ROOT, 'plugin', 'codebuddy'))
const HOSTS_FILE = path.join(ROOT, 'plugin', 'hosts.json')
const TARGET_HOME = typeof parsed.flags.home === 'string' ? path.resolve(parsed.flags.home) : (process.env.HOME || os.homedir())
const CONFIG_DIR = path.resolve(
  typeof parsed.flags['config-dir'] === 'string'
    ? parsed.flags['config-dir']
    : (process.env.CODEBUDDY_CONFIG_DIR || path.join(TARGET_HOME, '.codebuddy')),
)
const CODEBUDDY = typeof parsed.flags.codebuddy === 'string' ? parsed.flags.codebuddy : (process.env.CODEBUDDY_BIN || 'codebuddy')
const TIMEOUT_MS = Number(typeof parsed.flags.timeout === 'string' ? parsed.flags.timeout : 180) * 1000
const DO_MCP = parsed.flags.mcp === true
const MARKETPLACE = typeof parsed.flags.marketplace === 'string' && parsed.flags.marketplace.trim() !== ''
  ? parsed.flags.marketplace.trim()
  : 'quay'
// The assembled package lives at a STABLE path, not in a throwaway tmp dir: `plugin marketplace add`
// RECORDS the directory, so a deleted stage would leave the host's own marketplace list pointing at
// nothing (measured 2026-12-16: `marketplace add` persists `<configDir>/plugins/known_marketplaces.json`
// → source.path). A stable path also makes the install reproducible and the re-install byte-stable.
const PACKAGE_ROOT = path.join(CONFIG_DIR, 'plugin-packages', MARKETPLACE)

const lines: Line[] = []
const pass = (t: string) => lines.push({ state: 'passed', text: t })
const fail = (t: string) => lines.push({ state: 'failed', text: t })
const skip = (t: string) => lines.push({ state: 'not-evaluated', text: t })
const note = (t: string) => lines.push({ state: 'passed', text: `note: ${t}` })

// Assigned by run() below; declared here because the functions between read them.
let config: PackageConfig
let CLI_PATH: string | null = null

function finish(extra: Record<string, unknown> = {}): void {
  const failed = lines.some((l) => l.state === 'failed')
  const notEval = lines.some((l) => l.state === 'not-evaluated')
  const verdict: State = failed ? 'failed' : notEval ? 'not-evaluated' : 'passed'
  const exit = failed ? 1 : notEval ? 3 : 0
  if (AS_JSON) {
    process.stdout.write(JSON.stringify({
      tool: 'codebuddy-plugin-install',
      mode: MODE,
      package: PACKAGE,
      configDir: CONFIG_DIR,
      verdict,
      exit,
      lines,
      ...extra,
    }, null, 2) + '\n')
  } else {
    for (const l of lines) {
      const mark = l.state === 'passed' ? (l.text.startsWith('note: ') ? '' : 'PASS: ') : l.state === 'failed' ? 'FAIL: ' : 'SKIP: '
      console.log(mark ? `${mark}${l.state === 'passed' && mark === '' ? l.text : l.text}` : l.text)
    }
    console.log(`\n=== RESULT: ${verdict.replace(/-/g, ' ').toUpperCase()} (exit ${exit}) ===`)
  }
  process.exitCode = exit
}

/** Resolve the host binary: an explicit path is used as given; a bare name is searched on PATH. */
function resolveCli(candidate: string): string | null {
  if (candidate.includes(path.sep)) return fs.existsSync(candidate) ? candidate : null
  for (const dir of String(process.env.PATH ?? '').split(path.delimiter)) {
    if (!dir) continue
    const p = path.join(dir, candidate)
    try {
      fs.accessSync(p, fs.constants.X_OK)
      return p
    } catch { /* keep looking */ }
  }
  return null
}

/** EVERY host CLI call runs with the SAME HOME / CODEBUDDY_CONFIG_DIR the install wrote into.
 *  A `plugin list` that reads the operator's real config while the install went to a throwaway dir
 *  reports "No plugins installed" about a DIFFERENT directory (measured 2026-12-16: the tree arm
 *  said 12/12 while the list arm said 0/1 — both true about different roots). */
function runCli(bin: string, args: string[]): { status: number | null; out: string } {
  const r = spawnSync(bin, args, {
    encoding: 'utf8',
    timeout: TIMEOUT_MS,
    env: { ...process.env, HOME: TARGET_HOME, CODEBUDDY_CONFIG_DIR: CONFIG_DIR },
  })
  return { status: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}` }
}

// ── the declaration ────────────────────────────────────────────────────────────────────────────
/** Load + sanity-check the declaration. Returns false when there is nothing to judge — the
 *  caller then finishes WITHOUT dispatching (⛔ reading a zero-length set as a pass). */
function loadDeclaration(): boolean {
  try {
    config = loadConfig(HOSTS_FILE)
  } catch (err: any) {
    skip(`the declaration at ${HOSTS_FILE} is unusable — nothing can be judged: ${err?.message ?? err}`)
    return false
  }
  if (config.skills.length === 0) {
    skip('the declaration names no portable skill — a zero-length set is not a pass')
    return false
  }
  note(`declared portable skills (${config.skills.length}): ${config.skills.join(' ')}`)
  return true
}

/** The package's own judgement — the imported one, not a copy. */
function verifySourcePackage(): void {
  const r = verifyPackage({ packageDir: PACKAGE, config, selfContained: false, siblingPluginRoot: path.join(ROOT, 'plugin') })
  const green = r.checks.filter((c) => c.state === 'passed').length
  const notEval = r.checks.filter((c) => c.state === 'not-evaluated')
  const red = r.checks.filter((c) => c.state === 'failed')
  const delivered = r.checks.find((c) => c.name === 'package.skillsDelivered')?.detail ?? ''
  if (red.length > 0) fail(`source package verify FAILED: ${red.map((c) => `${c.name}: ${c.detail}`).join(' | ')}`)
  else if (notEval.length > 0) skip(`source package verify returned NOT-EVALUATED: ${notEval.map((c: Check) => `${c.name}: ${c.detail}`).join(' | ')}`)
  else pass(`source package verify: ${green} check(s) passed (${delivered})`)
}

// The dry-run block and the CLI resolution live in run() below, together with every other
// run-time action: an early exit is a `return`, never a process kill (see run()).

// ── the install-tree reading (does NOT need the CLI) ─────────────────────────────────────────
function installedSkillFiles(): string[] {
  const cache = path.join(CONFIG_DIR, 'plugins', 'cache')
  const out: string[] = []
  const rec = (dir: string) => {
    let entries: fs.Dirent[] = []
    try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      const p = path.join(dir, e.name)
      if (e.isDirectory()) rec(p)
      else if (e.isFile() && e.name === 'SKILL.md' && p.split(path.sep).includes('skills')) out.push(p)
    }
  }
  rec(cache)
  return out
}

function verifyInstall(): void {
  // 1. the host's own list — an entry that exists but is DISABLED is not delivery.
  if (CLI_PATH === null) {
    skip(`codebuddy plugin list: the CLI is absent — the host's own list reading could not be taken`)
  } else {
    const list = runCli(CLI_PATH, ['plugin', 'list'])
    if (list.status !== 0) skip(`codebuddy plugin list exited ${String(list.status)}: ${list.out.split(/\r?\n/)[0] ?? ''}`)
    else if (!new RegExp(`${PLUGIN_NAME}@`).test(list.out)) fail(`codebuddy plugin list carries no ${PLUGIN_NAME}@ row (list: ${list.out.trim().slice(0, 160)})`)
    else if (!/Status:\s*enabled/i.test(list.out)) fail(`codebuddy plugin list carries ${PLUGIN_NAME} but NOT enabled — an installed-but-disabled plugin delivers no skill`)
    else pass(`codebuddy plugin list carries ${PLUGIN_NAME} as enabled (${(list.out.split(/\r?\n/).find((l) => l.includes(`${PLUGIN_NAME}@`)) ?? '').trim()})`)
  }

  // 2. the INSTALL TREE, per declared name — the reading the validator cannot give (M1).
  //    ⛔ An ABSENT cache directory is `not-evaluated`, not `0/12 delivered`: "there is no install to
  //    read" and "an install is missing eleven skills" are different facts (硬规则 3b).
  if (!fs.existsSync(path.join(CONFIG_DIR, 'plugins', 'cache'))) {
    skip(`install tree: ${CONFIG_DIR}/plugins/cache does not exist — there is no install to read (⛔ an absent tree is not 0/${config.skills.length} delivered)`)
  } else {
    const files = installedSkillFiles()
    const missing = config.skills.filter((n) => !files.some((f) => f.split(path.sep).slice(-2)[0] === n))
    const delivered = config.skills.length - missing.length
    if (missing.length === 0) pass(`install tree: ${delivered}/${config.skills.length} declared skills carry skills/<name>/SKILL.md under ${CONFIG_DIR}/plugins/cache`)
    else fail(`install tree: ${delivered}/${config.skills.length} declared skills present — MISSING: ${missing.join(' ')}`)
  }

  // 2b. the INSTALLED package judged as a package: the host's own record says WHICH directory the
  //     install produced, and that directory is judged SELF-CONTAINED — so the two closures AC3
  //     names (skill RUNTIME closure and the `references/` pointer closure) are read from what the
  //     host actually holds, not from the repo it was built out of. ⛔ One judgement, reused.
  //     ⛔ NOT filtered by `--marketplace`: that flag names where an INSTALL goes, while this arm
  //     judges what the host has. Filtering here made a host with `quay@quay-dev` read as "no install
  //     at all" (measured 2026-12-16) — the channel is a different axis, owned by
  //     codebuddy-plugin-channel.sh.
  const installed = readInstalledPackage(CONFIG_DIR, config)
  if (installed.state === 'not-evaluated') {
    skip(`installed package: ${installed.reason}`)
  } else {
    const red = installed.checks.filter((c) => c.state === 'failed')
    const noEval = installed.checks.filter((c) => c.state === 'not-evaluated')
    const closure = installed.checks.filter((c) => c.name === 'package.runtimeClosure' || c.name === 'package.referencesClosure')
    if (red.length > 0) fail(`installed package ${installed.installPath} FAILED: ${red.map((c) => `${c.name}: ${c.detail}`).join(' | ')}`)
    else if (noEval.length > 0) skip(`installed package ${installed.installPath} NOT-EVALUATED: ${noEval.map((c: Check) => `${c.name}: ${c.detail}`).join(' | ')}`)
    else pass(`installed package ${installed.installPath}: ${installed.reason}; closures — ${closure.map((c) => c.detail).join(' | ')}`)
  }

  // 2c. the MCP HALF, read from the host's OWN config dir. Three-valued by design: a config dir with
  //     no quay row is "nothing to judge here" (not-evaluated) UNLESS `--mcp` says this install owns
  //     that half — then the missing row is a failure. A row that exists but points nowhere is
  //     always a failure.
  verifyMcpRow()

  // 3. the package this tree came from must still pass its own verify. This is the REPO-side arm (it
  //    needs no host), and it is what keeps "the install is fine but the source package rotted" from
  //    reading as a clean host.
  verifySourcePackage()
}

/** The user-level `.mcp.json` quay row — the same file `codebuddy mcp list` reads. */
function verifyMcpRow(): void {
  const file = path.join(CONFIG_DIR, '.mcp.json')
  let text: string | null = null
  try { text = fs.readFileSync(file, 'utf8') } catch { text = null }
  if (text === null) {
    skip(`MCP row: no ${file} — the user-level registration cannot be read (⛔ an absent config is not a broken one)`)
    return
  }
  let doc: any = null
  try { doc = JSON.parse(text) } catch { doc = null }
  if (doc === null) {
    skip(`MCP row: ${file} is not parseable JSON — the registration cannot be judged`)
    return
  }
  const entry = doc?.mcpServers?.quay
  if (!entry || typeof entry !== 'object') {
    if (DO_MCP) fail(`MCP row: ${file} carries no mcpServers.quay although --mcp was requested (entries: ${JSON.stringify(Object.keys(doc?.mcpServers ?? {}))})`)
    else skip(`MCP row: ${file} carries no mcpServers.quay — this config dir has no quay registration to judge (pass --mcp to require one)`)
    return
  }
  const arg0 = Array.isArray(entry.args) ? entry.args[0] : undefined
  if (typeof arg0 !== 'string' || arg0 === '') {
    fail(`MCP row: mcpServers.quay.args[0] is ${JSON.stringify(arg0 ?? null)}`)
    return
  }
  const resolved = arg0.startsWith('~/') ? path.join(TARGET_HOME, arg0.slice(2)) : arg0
  if (!fs.existsSync(resolved)) {
    fail(`MCP row: mcpServers.quay.args[0]=${arg0} does not resolve (${resolved})`)
    return
  }
  const foreign = Object.keys(doc?.mcpServers ?? {}).filter((n) => n !== 'quay')
  pass(`MCP row: mcpServers.quay -> ${arg0} (resolves; ${foreign.length} other entr${foreign.length === 1 ? 'y' : 'ies'} left untouched: ${foreign.join(' ') || '(none)'})`)
}

// ── install ───────────────────────────────────────────────────────────────────────────────────
function stageAndInstall(): void {
  // Recorded, NOT judged: measured 2026-12-15 (M1), `plugin validate` accepts a manifest naming a
  // nonexistent skill directory.
  const validate = runCli(CLI_PATH as string, ['plugin', 'validate', PACKAGE])
  if (validate.status === 0) note(`plugin validate: exit 0 (⛔ not a delivery reading — M1 negative control)`)
  else note(`plugin validate: exit ${String(validate.status)}: ${validate.out.trim().slice(0, 200)} (recorded, not the verdict)`)

  verifySourcePackage()

  // Assemble into the STABLE package root (see PACKAGE_ROOT): the marketplace record the host keeps
  // points at this directory, so it must outlive the command.
  let built
  try {
    built = buildPackage({ root: ROOT, outDir: PACKAGE_ROOT, config, marketplaceName: MARKETPLACE })
  } catch (err: any) {
    fail(`the package builder could not assemble a self-contained package: ${err?.message ?? err}`)
    return
  }
  note(`assembled ${built.skills.length} skill(s), ${built.runtimeClosure.length} runtime file(s), ${built.references} references/ pointer(s), version ${built.version} at ${PACKAGE_ROOT}`)

  // ⛔ Exit status is NOT the reading: `plugin install` printed a failure and exited 0.
  // The marketplace is added BY NAME from that stable directory, so the install id
  // (`quay@<marketplace>`) is a stable identity the channel switch can read back.
  const mk = runCli(CLI_PATH as string, ['plugin', 'marketplace', 'add', PACKAGE_ROOT, '-n', MARKETPLACE])
  if (/✘|failed to add|error:/i.test(mk.out)) fail(`codebuddy plugin marketplace add reported a failure (exit ${String(mk.status)}): ${mk.out.trim().slice(0, 240)}`)
  else if (mk.status !== 0) fail(`codebuddy plugin marketplace add exited ${String(mk.status)}: ${mk.out.trim().slice(0, 240)}`)
  else pass(`codebuddy plugin marketplace add ${PACKAGE_ROOT} -n ${MARKETPLACE}: ${(mk.out.split(/\r?\n/).find((l) => /added/i.test(l)) ?? '').trim()}`)

  const add = runCli(CLI_PATH as string, ['plugin', 'install', '-s', 'user', `${PLUGIN_NAME}@${MARKETPLACE}`])
  if (/failed to install|✘/i.test(add.out)) fail(`codebuddy plugin install ${PLUGIN_NAME}@${MARKETPLACE} reported a failure (exit ${String(add.status)}): ${add.out.trim().slice(0, 240)}`)
  else if (add.status !== 0) fail(`codebuddy plugin install ${PLUGIN_NAME}@${MARKETPLACE} exited ${String(add.status)}: ${add.out.trim().slice(0, 240)}`)
  else pass(`codebuddy plugin install -s user ${PLUGIN_NAME}@${MARKETPLACE}: ${(add.out.split(/\r?\n/).find((l) => /installed/i.test(l)) ?? '').trim()}`)

  if (DO_MCP) {
    const r = spawnSync('bash', [path.join(SCRIPT_DIR, 'codebuddy-mcp-install.sh'), '--config-dir', CONFIG_DIR, '--home', TARGET_HOME], {
      encoding: 'utf8', timeout: TIMEOUT_MS,
    })
    if (r.status === 0) pass('MCP half: codebuddy-mcp-install.sh exit 0')
    else if (r.status === 3) skip('MCP half: codebuddy-mcp-install.sh NOT-EVALUATED (exit 3)')
    else fail(`MCP half: codebuddy-mcp-install.sh exit ${String(r.status)}`)
  }

  verifyInstall()
}

/** Every run-time action, in one place: an early exit is a `return` and `finish()` sets the exit
 *  CODE, so nothing here kills the process (a killed process truncates a piped stdout —
 *  plugin/test/stdout-pipe-exit-guard.test.mjs ratchets that class). */
function run(): void {
  if (!loadDeclaration()) {
    finish()
    return
  }

  if (MODE === 'dry-run') {
    note(`would run: ${CODEBUDDY} plugin validate ${PACKAGE}`)
    note(`would build: an assembled package from ${PACKAGE} into ${PACKAGE_ROOT} (symlinks dereferenced)`)
    note(`would run: ${CODEBUDDY} plugin marketplace add ${PACKAGE_ROOT} -n ${MARKETPLACE}  (HOME=${TARGET_HOME} CODEBUDDY_CONFIG_DIR=${CONFIG_DIR})`)
    note(`would run: ${CODEBUDDY} plugin install -s user ${PLUGIN_NAME}@${MARKETPLACE}`)
    note(`would run: ${CODEBUDDY} plugin list`)
    note(`would read: ${CONFIG_DIR}/plugins/cache/*/${PLUGIN_NAME}/*/skills/<name>/SKILL.md  (expect ${config.skills.length}/${config.skills.length})`)
    if (DO_MCP) note(`would run: bash ${path.join(SCRIPT_DIR, 'codebuddy-mcp-install.sh')} --config-dir ${CONFIG_DIR} --home ${TARGET_HOME}`)
    note('--dry-run wrote nothing (no staging dir, no install, no MCP registration)')
    finish({ wrote: [] })
    return
  }

  CLI_PATH = resolveCli(CODEBUDDY)
  const version = CLI_PATH === null ? null : (() => {
    const r = runCli(CLI_PATH as string, ['--version'])
    return (r.out.split(/\r?\n/)[0] ?? '').trim() || null
  })()
  note(`codebuddy: ${CLI_PATH ?? '<absent>'} (version ${version ?? 'unknown'}), config dir: ${CONFIG_DIR}`)

  if (CLI_PATH === null) {
    // ⛔ The tree reading does NOT need the CLI (it is a filesystem reading of the directory the host
    // writes into), so it is still taken: "the host binary is absent" and "the installed tree is
    // incomplete" are different facts, and folding the second into the first would hide it.
    skip(`the CodeBuddy CLI (${CODEBUDDY}) is not on PATH — the host's own list reading cannot be taken (⛔ an absent host is never a pass)`)
    if (MODE === 'verify') verifyInstall()
    else verifySourcePackage()
    finish()
    return
  }

  if (MODE === 'verify') verifyInstall()
  else stageAndInstall()
  finish()
}

if (!parsed.error) run()
