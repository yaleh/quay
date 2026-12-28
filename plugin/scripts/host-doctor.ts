#!/usr/bin/env node --experimental-strip-types
/**
 * host-doctor.ts — READ-ONLY machine-state doctor for quay's four in-session hosts.
 *
 * Answers ONE question per host: "does this machine's USER-SPACE install give a session
 * the same quay capability the other hosts get?" It reads only; it never installs,
 * rewrites, or spawns anything that mutates state.
 *
 * Contract source: plugin/hosts.json (single source of the intended per-host surface).
 * Repo-side counterpart: plugin/scripts/host-parity-check.ts (what each package SHIPS).
 *
 * Three-valued by host — compatible / incompatible / not-evaluated. A missing CLI or an
 * unreadable record yields not-evaluated, never compatible (hard rule 6). Exit:
 *   0 = every host compatible · 1 = at least one host incompatible
 *   3 = no incompatibility, but at least one host could not be evaluated
 *
 * Why this exists (P0, 2026-12-07): the same capability was delivered three ways and
 * drifted — Claude user-scope 0.31.1 + 12 pinned project records; Codex user plugin
 * 0.32.0-dev but one skill stale and consumer configs pointing at the Claude cache / a
 * nonexistent relative path; agy with MCP but ZERO installed skills. Those are machine
 * readings, not repo readings, so no existing checker saw them.
 *
 * Judgments fixed by the 2026-12-07 decision (each one is a place the naive reading
 * would have reported the opposite):
 *   · `default_tools_approval_mode` — this machine does NOT use it: its PRESENCE in a
 *     [mcp_servers.quay] table is the red, its ABSENCE is the pass. (The key unblocks
 *     codex MCP tools, so "approve" reads like a fix; the decision is that a user-level
 *     plugin now supplies the server and the key must not be re-declared per project.)
 *   · consumer projects — declaring `command`/`args` is the red (the user-space plugin
 *     supplies the server); having no `[mcp_servers.quay]` table at all is the pass.
 *   · the quay dev workspace dogfoods the VENDORED build: args[0] must be
 *     `plugin/vendor/quay/dist/quay.js` and a declared cwd must resolve to a directory.
 *   · the quay dev workspace runs the Claude DEV channel (quay@quay-dev), so the
 *     user-scope-vs-stable-dist version skew is an independent READING there, not a red.
 *   · agy has NO project-scoped MCP config (measured 2026-12-04), so its dev dogfood channel is a
 *     SWITCH over the USER-level registry (`agy-mcp-sync.sh --dev|--release`). In the dev
 *     workspace the CHANNEL is a reading (`agy.devWorkspaceMcpSource`: release | dev | ambiguous |
 *     none); only "two channels enabled at once" is a red, because two plugins' same-named skills
 *     DUPLICATE rather than shadow (measured 2026-12-10; AGENTS.md).
 *
 * Usage:
 *   node --experimental-strip-types plugin/scripts/host-doctor.ts [--json]
 *        [--workspace <dir>] [--home <dir>] [--host claude|codex|agy]
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
// `readJsonOrNull` — the shared parse-or-null reader; the local private `readJson` it replaces was
// the same readText→JSON.parse→null-on-throw body as host-parity-check.ts's copy (architecture-analysis
// finding `dup-readjson-private-pair-host-doctor-host-parity`).
// `readFileOrNull` — the shared UTF-8 read-or-null reader. This file and host-parity-check.ts carried
// byte-identical private `readText` bodies (semantic-dedup-scan, finding
// `readtext-three-copies-of-readfileornull`); both already imported this module.
import { parseArgs as baseParseArgs, helpExit, readFileOrNull, readJsonOrNull } from './gate-script-base.ts'
// The CodeBuddy PACKAGE judgement and its install-tree reader are IMPORTED, never re-implemented:
// `readInstalledPackage` walks the host's own `installed_plugins.json` and judges that directory with
// the same `verifyPackage` the installer/verify path uses (硬规则 5b — one judgement, two callers).
// `parsePluginList` / `classifyChannel` are the channel enumeration the switch tool owns.
import { loadConfig, readInstalledPackage, type PackageConfig } from './codebuddy-plugin-package.ts'
import { classifyChannel, parsePluginList } from './codebuddy-plugin-channel.ts'
// The directory-name lister is IMPORTED, never re-implemented: this file and host-parity-check.ts
// carried byte-identical private `dirNames` bodies (finding `dirnames-pair`, routine
// `semantic-dedup-scan`), and the two judgements they feed — what this MACHINE has installed vs
// what the REPO ships — must not be able to disagree about what a skills directory contains.
import { listDirNames } from './fs-walk.ts'

const USAGE = [
  'host-doctor — READ-ONLY machine doctor for the Claude Code / Codex / agy / CodeBuddy quay surfaces',
  '',
  'usage: node --experimental-strip-types plugin/scripts/host-doctor.ts [options]',
  '',
  '  --json               machine-readable report (one object: { hosts, verdict, exit })',
  '  --workspace <dir>    project whose .claude/.codex/.agents state is judged (default: cwd)',
  '  --home <dir>         HOME to read user-level installs from (default: $HOME)',
  '  --host <id>          limit to one host: claude | codex | agy | codebuddy (default: all four)',
  '',
  'Exit: 0 compatible · 1 incompatible · 3 not-evaluated',
  '⛔ READ-ONLY: no install, no write, no rewrite of any host config.',
].join('\n')

type State = 'passed' | 'failed' | 'not-evaluated'
type Verdict = 'compatible' | 'incompatible' | 'not-evaluated'

interface Check {
  name: string
  state: State
  detail: string
}

interface HostReport {
  host: string
  verdict: Verdict
  checks: Check[]
  readings: Record<string, unknown>
}

const parsed = baseParseArgs(process.argv, {
  minArgs: 0,
  usage: '[--json] [--workspace <dir>] [--home <dir>] [--host claude|codex|agy]',
  flags: {
    json: { type: 'boolean' },
    workspace: { type: 'string' },
    home: { type: 'string' },
    host: { type: 'string' },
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
const WORKSPACE = path.resolve(typeof parsed.flags.workspace === 'string' ? parsed.flags.workspace : process.cwd())
const HOME = path.resolve(typeof parsed.flags.home === 'string' ? parsed.flags.home : (process.env.HOME || os.homedir()))
const ONLY = typeof parsed.flags.host === 'string' ? parsed.flags.host : null

// ── small readers ─────────────────────────────────────────────────────────────────────────────────

function exists(file: string): boolean {
  try {
    fs.accessSync(file)
    return true
  } catch {
    return false
  }
}

function isDir(file: string): boolean {
  try {
    return fs.statSync(file).isDirectory()
  } catch {
    return false
  }
}

function expandHome(p: string): string {
  return p.startsWith('~/') ? path.join(HOME, p.slice(2)) : p
}

/** Run a read-only command; returns null when the binary is absent / it cannot be read.
 *  `env` REPLACES the HOME / CodeBuddy-config-dir pair the CLI should honour, so a doctor run with
 *  `--home <dir>` reads the same root the file readings were taken from (measured 2026-12-16: the
 *  CodeBuddy CLI resolves BOTH from `HOME` and from `CODEBUDDY_CONFIG_DIR`, and a doctor that passed
 *  `--home` to its file readers while the CLI inherited the operator's real HOME would report about
 *  two different trees). */
function run(cmd: string, args: string[], opts: { cwd?: string; timeoutMs?: number; env?: Record<string, string> } = {}): { ok: boolean; out: string } | null {
  const r = spawnSync(cmd, args, {
    cwd: opts.cwd || WORKSPACE,
    encoding: 'utf8',
    timeout: opts.timeoutMs ?? 15000,
    env: opts.env ? { ...process.env, ...opts.env } : process.env,
  })
  if (r.error) return null
  return { ok: r.status === 0, out: `${r.stdout || ''}${r.stderr || ''}` }
}

/**
 * Resolve a bare command name against PATH WITHOUT a shell.
 * ⛔ `sh -lc 'command -v …'` was the first version and it is untestable: a login shell
 * re-sources the profile, so a test that injects a fake CLI via PATH would still see the
 * host's real one and report a machine reading it did not take (hard rule 4).
 */
function which(cmd: string): boolean {
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean)
  for (const dir of dirs) {
    const candidate = path.join(dir, cmd)
    try {
      fs.accessSync(candidate, fs.constants.X_OK)
      if (fs.statSync(candidate).isFile()) return true
    } catch {
      /* keep looking */
    }
  }
  return false
}

/** The quay repo dogfoods the vendored build; every other project consumes a release. */
const IS_DEV_WORKSPACE = exists(path.join(WORKSPACE, 'plugin', 'hosts.json'))

const HOSTS_JSON = readJsonOrNull<{
  portableSkills: Array<{ name: string; packageName?: string }>
  hostOnlySkills: Record<string, string>
  hosts: Record<string, any>
}>(path.join(import.meta.dirname, '..', 'hosts.json'))

function portableNames(): string[] {
  return (HOSTS_JSON?.portableSkills || []).map((s) => s.name)
}
function packageName(skill: string): string {
  const e = (HOSTS_JSON?.portableSkills || []).find((s) => s.name === skill)
  return e?.packageName || skill
}
function allSkillNames(): string[] {
  return [...portableNames(), ...Object.keys(HOSTS_JSON?.hostOnlySkills || {})]
}

/** The skill source in the JUDGED workspace, falling back to this script's repo root. */
function skillFile(name: string): string | null {
  for (const root of [WORKSPACE, path.join(import.meta.dirname, '..', '..')]) {
    const f = path.join(root, 'plugin', 'skills', name, 'SKILL.md')
    if (exists(f)) return f
  }
  return null
}

function stableDistVersion(): string | null {
  const dist = path.join(HOME, '.local', 'share', 'quay', 'quay.js')
  if (!exists(dist)) return null
  const r = run(process.execPath, [dist, '--version'], { cwd: HOME })
  if (!r || !r.ok) return null
  const m = r.out.match(/\d+\.\d+\.\d+(?:-[\w.]+)?/)
  return m ? m[0] : null
}

/** Parse a `[mcp_servers.quay]` table from a TOML text (the keys this repo writes). */
function tomlQuayTable(text: string): Record<string, string> | null {
  const lines = text.split(/\r?\n/)
  const start = lines.findIndex((l) => /^\s*\[mcp_servers\.quay\]\s*$/.test(l))
  if (start < 0) return null
  const out: Record<string, string> = {}
  for (let i = start + 1; i < lines.length; i++) {
    const l = lines[i]
    if (/^\s*\[/.test(l)) break
    const m = l.match(/^\s*([A-Za-z0-9_-]+)\s*=\s*(.+?)\s*$/)
    if (!m) continue
    let v = m[2]
    if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1)
    out[m[1]] = v
  }
  return out
}

function argsFromTomlValue(v: string | undefined): string[] {
  if (!v) return []
  const m = v.match(/\[(.*)\]/)
  if (!m) return []
  return [...m[1].matchAll(/"([^"]*)"/g)].map((x) => x[1])
}

function verdictOf(checks: Check[]): Verdict {
  if (checks.some((c) => c.state === 'failed')) return 'incompatible'
  if (checks.some((c) => c.state === 'not-evaluated')) return 'not-evaluated'
  return 'compatible'
}

// ── Claude Code adapter ───────────────────────────────────────────────────────────────────────────

function doctorClaude(): HostReport {
  const checks: Check[] = []
  const readings: Record<string, unknown> = {}
  const h = HOSTS_JSON?.hosts?.claude
  const recordsFile = expandHome(h?.userInstall?.recordsFile || '~/.claude/plugins/installed_plugins.json')
  const userSettingsFile = expandHome(h?.userInstall?.settingsFile || '~/.claude/settings.json')

  const records = readJsonOrNull<any>(recordsFile)
  const entries: any[] = records?.plugins?.['quay@quay'] || []
  const userEntry = entries.find((e) => e?.scope === 'user')
  const projectEntries = entries.filter((e) => e?.scope === 'project')
  readings.recordsFile = recordsFile
  readings.userVersion = userEntry?.version ?? null
  readings.userInstallPath = userEntry?.installPath ?? null
  readings.projectScopedRecords = projectEntries.length
  readings.projectScopedVersions = [...new Set(projectEntries.map((e) => e?.version))]

  checks.push(userEntry
    ? { name: 'claude.userScopeInstall', state: 'passed', detail: `quay@quay user-scope ${userEntry.version} at ${userEntry.installPath}` }
    : { name: 'claude.userScopeInstall', state: records ? 'failed' : 'not-evaluated', detail: records ? 'no user-scope quay@quay record' : `cannot read ${recordsFile}` })

  checks.push(projectEntries.length === 0
    ? { name: 'claude.noProjectScopePins', state: 'passed', detail: '0 project-scope install records (user-space is the only channel)' }
    : {
      name: 'claude.noProjectScopePins',
      state: 'failed',
      detail: `${projectEntries.length} project-scope records pin quay@quay ${[...new Set(projectEntries.map((e) => e?.version))].join(',')} and stop following user-scope upgrades — remove them; the user-scope install already enables every project`,
    })

  const userSettings = readJsonOrNull<any>(userSettingsFile)
  if (!userSettings) {
    checks.push({ name: 'claude.userSettings', state: 'not-evaluated', detail: `cannot read ${userSettingsFile}` })
  } else {
    const enabled = userSettings.enabledPlugins || {}
    readings.userEnabledPlugins = enabled
    checks.push(enabled['quay@quay'] === true
      ? { name: 'claude.userEnableReleaseChannel', state: 'passed', detail: 'enabledPlugins["quay@quay"] = true' }
      : { name: 'claude.userEnableReleaseChannel', state: 'failed', detail: 'user-level settings do not enable the release channel quay@quay (AC-161 allows it)' })
    const devKeys = Object.keys(enabled).filter((k) => k.includes('quay') && k !== 'quay@quay')
    checks.push(devKeys.length === 0
      ? { name: 'claude.noDevChannelAtUserLevel', state: 'passed', detail: 'no quay dev/directory enable key at user level (AC-161)' }
      : { name: 'claude.noDevChannelAtUserLevel', state: 'failed', detail: `user-level enabledPlugins carries dev key(s): ${devKeys.join(', ')}` })
  }

  // Which channel is this workspace using?
  const proj = readJsonOrNull<any>(path.join(WORKSPACE, '.claude', 'settings.json'))
  const local = readJsonOrNull<any>(path.join(WORKSPACE, '.claude', 'settings.local.json'))
  const projEnabled = { ...(proj?.enabledPlugins || {}), ...(local?.enabledPlugins || {}) }
  readings.workspaceEnabledPlugins = projEnabled
  const devOn = projEnabled['quay@quay-dev'] === true
  const publishedOff = projEnabled['quay@quay'] === false
  const publishedOn = projEnabled['quay@quay'] === true
  if (devOn && publishedOn) {
    checks.push({ name: 'claude.workspaceChannel', state: 'failed', detail: 'both quay@quay-dev and quay@quay are enabled in this workspace — two skills/MCP copies can load' })
  } else if (devOn) {
    checks.push({
      name: 'claude.workspaceChannel',
      state: publishedOff ? 'passed' : 'failed',
      detail: publishedOff
        ? 'dev channel (quay@quay-dev) enabled; published quay@quay explicitly disabled'
        : 'dev channel enabled but published quay@quay is NOT explicitly disabled (a user-level enable can double-load)',
    })
  } else {
    checks.push({ name: 'claude.workspaceChannel', state: 'passed', detail: publishedOn ? 'published channel enabled at project level' : 'no project-level override (inherits user level)' })
  }

  // Installed skills + MCP entry of the user-scope package.
  const installPath = userEntry?.installPath ? String(userEntry.installPath) : null
  if (installPath && isDir(installPath)) {
    const skills = listDirNames(path.join(installPath, 'skills'))
    readings.installedSkills = skills
    const want = allSkillNames().sort()
    const missing = want.filter((s) => !skills.includes(s))
    checks.push(missing.length === 0 && skills.every((s) => want.includes(s))
      ? { name: 'claude.installedSkillsMatch', state: 'passed', detail: `${skills.length} skills == declared ${want.length}` }
      : { name: 'claude.installedSkillsMatch', state: 'failed', detail: `installed ${skills.length} vs declared ${want.length}; missing=${JSON.stringify(missing)}; extra=${JSON.stringify(skills.filter((s) => !want.includes(s)))}` })
    const mcp = path.join(installPath, '.mcp.json')
    checks.push(exists(mcp)
      ? { name: 'claude.installedMcpEntry', state: 'passed', detail: `${mcp} present` }
      : { name: 'claude.installedMcpEntry', state: 'failed', detail: `${mcp} missing` })
  } else {
    checks.push({ name: 'claude.installedSkillsMatch', state: userEntry ? 'failed' : 'not-evaluated', detail: userEntry ? `installPath is not a directory: ${installPath}` : 'no user-scope install to inspect' })
  }

  // Version skew against the stable dist (the user-space install Codex/agy spawn).
  // In the quay dev workspace the capability comes from the Claude DEV channel
  // (quay@quay-dev), so a lagging user-scope release is a READING, not a red — judging it
  // red would make every dev-workspace round permanently red for a state the decision
  // accepts (hard rule 12: a prerequisite that can never be satisfied blocks forever).
  const distV = stableDistVersion()
  readings.stableDistVersion = distV
  readings.versionSkew = distV && userEntry?.version
    ? { userVersion: userEntry.version, stableDist: distV, equal: distV === userEntry.version }
    : null
  if (!distV || !userEntry?.version) {
    checks.push({ name: 'claude.versionSkewVsStableDist', state: 'not-evaluated', detail: `stable dist version=${distV ?? 'unreadable'}, claude user version=${userEntry?.version ?? 'unreadable'}` })
  } else if (IS_DEV_WORKSPACE) {
    checks.push({
      name: 'claude.versionSkewVsStableDist',
      state: 'passed',
      detail: `dev workspace: user-scope ${userEntry.version} vs stable dist ${distV} — recorded as a reading, not a red (quay@quay-dev supplies this repo's capability)`,
    })
  } else {
    checks.push(distV === userEntry.version
      ? { name: 'claude.versionSkewVsStableDist', state: 'passed', detail: `claude user install == stable dist == ${distV}` }
      : { name: 'claude.versionSkewVsStableDist', state: 'failed', detail: `claude user install ${userEntry.version} != stable dist ${distV}` })
  }

  return { host: 'claude', verdict: verdictOf(checks), checks, readings }
}

// ── Codex adapter ────────────────────────────────────────────────────────────────────────────────

function doctorCodex(): HostReport {
  const checks: Check[] = []
  const readings: Record<string, unknown> = {}
  const h = HOSTS_JSON?.hosts?.codex
  const userConfig = expandHome(h?.userInstall?.config || '~/.codex/config.toml')
  const pluginDir = expandHome(h?.userInstall?.pluginDir || '~/.codex/quay-marketplace/plugins/quay')
  const workspaceConfig = path.join(WORKSPACE, h?.mcp?.projectConfig || '.codex/config.toml')
  const isDevWorkspace = IS_DEV_WORKSPACE

  const userText = readFileOrNull(userConfig)
  readings.userConfig = userConfig
  readings.devWorkspace = isDevWorkspace
  if (userText === null) {
    checks.push({ name: 'codex.userPluginEnabled', state: 'not-evaluated', detail: `cannot read ${userConfig}` })
  } else {
    const hasMarketplace = /\[marketplaces\.quay-local\]/.test(userText)
    const enabled = /\[plugins\."?quay@quay-local"?\]\s*\n(?:[^\n]*\n)*?enabled\s*=\s*true/.test(userText)
    checks.push(hasMarketplace && enabled
      ? { name: 'codex.userPluginEnabled', state: 'passed', detail: 'quay-local marketplace declared and quay@quay-local enabled at user level' }
      : { name: 'codex.userPluginEnabled', state: 'failed', detail: `marketplace=${hasMarketplace}, plugin enabled=${enabled} in ${userConfig}` })
  }

  const manifest = readJsonOrNull<any>(path.join(pluginDir, '.codex-plugin', 'plugin.json'))
  readings.installedVersion = manifest?.version ?? null
  if (!manifest) {
    checks.push({ name: 'codex.installedPackage', state: 'not-evaluated', detail: `no installed package at ${pluginDir}` })
  } else {
    checks.push({ name: 'codex.installedPackage', state: 'passed', detail: `quay ${manifest.version} at ${pluginDir}` })
    const skills = listDirNames(path.join(pluginDir, 'skills'))
    const want = portableNames().map(packageName).sort()
    const missing = want.filter((s) => !skills.includes(s))
    const extra = skills.filter((s) => !want.includes(s))
    readings.installedSkills = skills
    checks.push(missing.length === 0 && extra.length === 0
      ? { name: 'codex.installedSkillsMatch', state: 'passed', detail: `${skills.length} skills == declared ${want.length}` }
      : { name: 'codex.installedSkillsMatch', state: 'failed', detail: `installed ${skills.length} vs declared ${want.length}; missing=${JSON.stringify(missing)}; extra=${JSON.stringify(extra)}` })
    const mcp = readJsonOrNull<any>(path.join(pluginDir, '.mcp.json'))
    const entry = mcp?.mcpServers?.quay?.args?.[0]
    readings.installedMcpEntry = entry ?? null
    checks.push(entry && exists(expandHome(String(entry)))
      ? { name: 'codex.installedMcpEntry', state: 'passed', detail: `${entry} exists` }
      : { name: 'codex.installedMcpEntry', state: 'failed', detail: `installed .mcp.json quay args[0]=${entry ?? 'missing'} does not resolve` })
  }

  const wsText = readFileOrNull(workspaceConfig)
  if (wsText === null) {
    // AC-932 reconciliation (2026-12-14): `quay init` lays this file ONLY when no user-level quay
    // MCP is detected, so its absence is the expected reading on a machine where the user-level
    // plugin supplies the server — an explicit pass, never a missing check.
    checks.push({ name: 'codex.workspaceConfig', state: 'not-evaluated', detail: `no ${workspaceConfig} (relies on the user-level plugin; allowed)` })
    if (!isDevWorkspace) {
      checks.push({ name: 'codex.consumerProjectMcp', state: 'passed', detail: `no ${workspaceConfig} — the consumer re-declares no server; the user-level plugin supplies it` })
    }
  } else {
    const table = tomlQuayTable(wsText)
    readings.workspaceQuayTable = table
    if (!table) {
      // The 2026-12-07 decision allows a user-level plugin to supply the server, so the
      // ABSENCE of a project-scoped table is a pass — but the dev-workspace source/cwd
      // judgments then have no input, and "no input" reports as its own state (hard rule 3b).
      // A consumer gets an EXPLICIT pass (not a missing check): "there is no re-declaration"
      // is the desired state, and a check that is simply absent cannot be told apart from one
      // that was too expensive to run.
      checks.push({ name: 'codex.workspaceConfig', state: 'passed', detail: 'no project-scoped [mcp_servers.quay] (user-level plugin supplies it)' })
      if (isDevWorkspace) {
        checks.push({ name: 'codex.devWorkspaceMcpSource', state: 'not-evaluated', detail: 'no project-scoped [mcp_servers.quay] table — the spawn source cannot be read from this config' })
        checks.push({ name: 'codex.devWorkspaceCwd', state: 'not-evaluated', detail: 'no project-scoped [mcp_servers.quay] table — the spawn cwd cannot be read from this config' })
      } else {
        checks.push({ name: 'codex.consumerProjectMcp', state: 'passed', detail: 'no project-scoped [mcp_servers.quay] table — the consumer re-declares no server; the user-level plugin supplies it' })
      }
    } else {
      const cwd = table.cwd
      const approval = table.default_tools_approval_mode
      const args = argsFromTomlValue(table.args)
      const hasCommand = Boolean(table.command) || args.length > 0

      // 2026-12-07 decision: this machine does not use default_tools_approval_mode. Its
      // presence is the red — a project that re-declares it is pinning per-project policy
      // the user-level plugin already owns.
      checks.push(approval === undefined
        ? { name: 'codex.workspaceApproval', state: 'passed', detail: 'no default_tools_approval_mode (the 2026-12-07 decision: this machine does not use it)' }
        : { name: 'codex.workspaceApproval', state: 'failed', detail: `default_tools_approval_mode=${JSON.stringify(approval)} is declared — the 2026-12-07 decision is that this machine does not use it; remove it` })

      if (isDevWorkspace) {
        // The dev workspace dogfoods the VENDORED build. A relative args[0] is resolved
        // against the spawn cwd, so a declared cwd must point at a real directory.
        const expected = (h?.devWorkspace?.mcpArgs || ['plugin/vendor/quay/dist/quay.js', 'mcp'])[0]
        checks.push(args[0] === expected
          ? { name: 'codex.devWorkspaceMcpSource', state: 'passed', detail: `dev workspace spawns ${args[0]}` }
          : { name: 'codex.devWorkspaceMcpSource', state: 'failed', detail: `dev workspace spawns ${JSON.stringify(args[0] ?? null)}; expected ${expected} (the vendored build, not TS source / a plugin cache)` })
        const cwdDir = cwd ? path.resolve(WORKSPACE, cwd) : null
        checks.push(cwdDir && isDir(cwdDir)
          ? { name: 'codex.devWorkspaceCwd', state: 'passed', detail: `cwd=${cwd} resolves to ${cwdDir}` }
          : { name: 'codex.devWorkspaceCwd', state: 'failed', detail: cwd ? `cwd=${cwd} does not resolve to a directory (${cwdDir})` : 'no cwd declared — the repo-root-relative args[0] resolves against the session cwd instead' })
      } else {
        checks.push(hasCommand
          ? { name: 'codex.consumerProjectMcp', state: 'failed', detail: `consumer project declares its own command/args (${JSON.stringify(args)}); user-space plugin should supply the server — keep only cwd + default_tools_approval_mode` }
          : { name: 'codex.consumerProjectMcp', state: 'passed', detail: 'project-scoped [mcp_servers.quay] carries only the allowed keys (cwd / default_tools_approval_mode) — no server re-declaration (the shape `quay init` lays when no user-level MCP is detected)' })
        // A declared cwd must resolve; its absence is fine here (there is no relative
        // args[0] of our own to anchor — the user-level plugin supplies the server).
        checks.push(!cwd
          ? { name: 'codex.workspaceCwd', state: 'passed', detail: 'no project-scoped cwd (the user-level plugin supplies the server)' }
          : isDir(path.resolve(WORKSPACE, cwd))
            ? { name: 'codex.workspaceCwd', state: 'passed', detail: `cwd=${cwd} resolves to ${path.resolve(WORKSPACE, cwd)}` }
            : { name: 'codex.workspaceCwd', state: 'failed', detail: `cwd=${cwd} does not resolve to a directory` })
      }
    }
  }

  const cli = which('codex') ? run('codex', ['mcp', 'list'], { cwd: WORKSPACE, timeoutMs: 20000 }) : null
  if (!cli) {
    checks.push({ name: 'codex.liveMcpList', state: 'not-evaluated', detail: 'codex CLI absent or the command could not be read' })
  } else {
    const line = cli.out.split(/\r?\n/).find((l) => /^\s*quay\s{2,}/.test(l))
    readings.liveMcpRow = line ? line.trim() : null
    checks.push(line
      ? { name: 'codex.liveMcpList', state: 'passed', detail: line.trim() }
      : { name: 'codex.liveMcpList', state: 'failed', detail: 'codex mcp list has no quay row' })
  }

  const distV = stableDistVersion()
  readings.stableDistVersion = distV
  if (!distV || !manifest?.version) {
    checks.push({ name: 'codex.versionVsStableDist', state: 'not-evaluated', detail: `stable=${distV ?? 'unreadable'}, installed=${manifest?.version ?? 'unreadable'}` })
  } else {
    checks.push(distV === manifest.version
      ? { name: 'codex.versionVsStableDist', state: 'passed', detail: `installed == stable dist == ${distV}` }
      : { name: 'codex.versionVsStableDist', state: 'failed', detail: `installed ${manifest.version} != stable dist ${distV}` })
  }

  return { host: 'codex', verdict: verdictOf(checks), checks, readings }
}

// ── agy adapter ───────────────────────────────────────────────────────────────────────────────────

function doctorAgy(): HostReport {
  const checks: Check[] = []
  const readings: Record<string, unknown> = {}
  const h = HOSTS_JSON?.hosts?.agy
  const userMcp = expandHome(h?.mcp?.config || '~/.gemini/config/mcp_config.json')
  const limit = Number(h?.skillBodyLimitBytes || 24000)
  const dist = path.join(HOME, '.local', 'share', 'quay', 'quay.js')

  const mcp = readJsonOrNull<any>(userMcp)
  const entry = mcp?.mcpServers?.quay
  const arg0 = entry?.args?.[0]
  readings.userMcp = userMcp
  readings.userMcpArg0 = arg0 ?? null

  // ── the CHANNEL (gap-agy-dev-dogfood-mcp-channel) ───────────────────────────────────────────
  // agy has NO project-scoped MCP config (measured 2026-12-04), so a dev workspace cannot pin its
  // spawn source the way Codex pins `.codex/config.toml`. The dev dogfood channel is a SWITCH over
  // the USER-level registry (`agy-mcp-sync.sh --dev|--release`), and this is the reading of which
  // one is live. It is derived from the registry's OWN `disabled` flags — never from the sync
  // script's say-so (hard rule 4b: a quantity the writer produces is not a measurement of the host).
  const devEntry = mcp?.mcpServers?.['quay-dev']
  const devDistRel = String((h?.devWorkspace?.mcpArgs || ['plugin/vendor/quay/dist/quay.js', 'mcp'])[0])
  const devDist = path.resolve(WORKSPACE, devDistRel)
  const registrationPath = (e: any): string | null => {
    const a = e?.args?.[0]
    return typeof a === 'string' && a ? path.resolve(expandHome(a)) : null
  }
  const releaseActive = Boolean(entry) && entry.disabled !== true
  const devActive = Boolean(devEntry) && devEntry.disabled !== true
  const channel = !mcp
    ? 'not-evaluated'
    : releaseActive && devActive
      ? 'ambiguous'
      : devActive
        ? (registrationPath(devEntry) === devDist ? 'dev' : 'dev-other')
        : releaseActive
          ? (registrationPath(entry) === path.resolve(dist) ? 'release' : 'release-other')
          : 'none'
  readings.agyChannel = channel
  readings.agyDevDist = devDist
  readings.agyRegistrations = {
    quay: entry ? { enabled: releaseActive, args: entry.args ?? null } : null,
    'quay-dev': devEntry ? { enabled: devActive, args: devEntry.args ?? null } : null,
  }

  if (!mcp) {
    checks.push({ name: 'agy.userMcp', state: 'not-evaluated', detail: `cannot read ${userMcp}` })
  } else if (IS_DEV_WORKSPACE) {
    // The dev workspace dogfoods the VENDORED build, but a consumer project consumes the release:
    // judging the dev channel against the consumer expectation would make every dev round red for
    // a state the switch exists to produce (hard rule 12 — a prerequisite that can never be
    // satisfied blocks forever). Which channel is live is a READING here; a broken one is a red.
    if (channel === 'ambiguous') {
      checks.push({ name: 'agy.userMcp', state: 'failed', detail: `'quay' and 'quay-dev' are BOTH enabled in ${userMcp} — two channels at once; run agy-mcp-sync.sh --dev|--release` })
    } else if (channel === 'dev') {
      checks.push({ name: 'agy.userMcp', state: 'passed', detail: `dev workspace: dev channel active -> ${devDist} (no 'quay' row — one registration; a disabled row still spawns, measured)` })
    } else if (channel === 'release') {
      checks.push({ name: 'agy.userMcp', state: 'passed', detail: `dev workspace: release channel active -> ${arg0} (the dev switch is off — a reading, not a red)` })
    } else if (channel === 'dev-other') {
      checks.push({ name: 'agy.userMcp', state: 'failed', detail: `'quay-dev' spawns ${registrationPath(devEntry)} — not this checkout's vendored build ${devDist}` })
    } else if (channel === 'release-other') {
      checks.push({ name: 'agy.userMcp', state: 'failed', detail: `'quay' spawns ${registrationPath(entry)} — not the stable dist ${dist}` })
    } else {
      checks.push({ name: 'agy.userMcp', state: 'failed', detail: `no ENABLED quay server in ${userMcp} (both rows absent or disabled)` })
    }
  } else if (!entry || entry.disabled === true) {
    checks.push({ name: 'agy.userMcp', state: 'failed', detail: `no enabled quay server in ${userMcp}` })
  } else if (devActive) {
    checks.push({ name: 'agy.userMcp', state: 'failed', detail: `'quay-dev' is enabled next to 'quay' in ${userMcp} — a consumer machine must not run two channels` })
  } else if (!arg0 || !exists(expandHome(String(arg0)))) {
    checks.push({ name: 'agy.userMcp', state: 'failed', detail: `quay args[0]=${arg0 ?? 'missing'} does not resolve` })
  } else if (path.resolve(expandHome(String(arg0))) !== path.resolve(dist)) {
    checks.push({ name: 'agy.userMcp', state: 'failed', detail: `quay args[0]=${arg0} is not the stable dist ${dist}` })
  } else {
    checks.push({ name: 'agy.userMcp', state: 'passed', detail: `user-level quay -> ${arg0}` })
  }

  // ── the dev workspace's MCP source (Codex parity: `codex.devWorkspaceMcpSource`) ─────────────
  // Only judged in the dev workspace (mirroring Codex): a consumer project has no dev channel to
  // be wrong about. The reading is WHICH channel is live and WHERE it spawns from; the measured
  // unsafe state is two channels at once (duplicate same-name slash commands, 2026-12-10).
  if (IS_DEV_WORKSPACE) {
    if (!mcp) {
      checks.push({ name: 'agy.devWorkspaceMcpSource', state: 'not-evaluated', detail: `cannot read ${userMcp} — the channel cannot be read` })
    } else if (channel === 'dev') {
      checks.push({ name: 'agy.devWorkspaceMcpSource', state: exists(devDist) ? 'passed' : 'failed', detail: exists(devDist) ? `dev channel: quay-dev -> ${devDist}` : `dev channel: quay-dev -> ${devDist}, which does NOT exist (the vendored build is gitignored — build it)` })
    } else if (channel === 'release') {
      checks.push({ name: 'agy.devWorkspaceMcpSource', state: 'passed', detail: `release channel: quay -> ${registrationPath(entry)} (the dev switch is off; recorded as a reading, not a red)` })
    } else if (channel === 'ambiguous') {
      checks.push({ name: 'agy.devWorkspaceMcpSource', state: 'failed', detail: `both 'quay' and 'quay-dev' are enabled — they do not shadow each other, they DUPLICATE (measured 2026-12-10); run agy-mcp-sync.sh --dev|--release` })
    } else if (channel === 'dev-other') {
      checks.push({ name: 'agy.devWorkspaceMcpSource', state: 'failed', detail: `the dev channel spawns ${registrationPath(devEntry)}; expected the vendored build ${devDist}` })
    } else if (channel === 'release-other') {
      checks.push({ name: 'agy.devWorkspaceMcpSource', state: 'failed', detail: `the release channel spawns ${registrationPath(entry)}; expected the stable dist ${dist}` })
    } else {
      checks.push({ name: 'agy.devWorkspaceMcpSource', state: 'failed', detail: `no enabled quay registration in ${userMcp} (channel=none)` })
    }
  }

  const agyBin = which('agy')
  readings.agyCliPresent = agyBin
  let pluginNames: string[] = []
  // `agy plugin list --json` names the installed package's version and its path on disk. Both
  // are KEPT (the parse used to keep only `name`): the version parity check below needs the
  // path to find the package manifest, and the CLI-reported version is a cross-check reading.
  let listedPath: string | null = null
  let listedVersion: string | null = null
  if (agyBin) {
    const list = run('agy', ['plugin', 'list', '--json'], { cwd: WORKSPACE, timeoutMs: 20000 })
    if (list) {
      try {
        const arr = JSON.parse(list.out)
        if (Array.isArray(arr)) {
          const entries = arr.map((p: any) => (p && typeof p === 'object' ? p : { name: p }))
          pluginNames = entries.map((p: any) => String(p?.name ?? '')).filter(Boolean)
          const mine = entries.find((p: any) => String(p?.name ?? '') === 'quay')
          listedPath = typeof mine?.path === 'string' && mine.path ? mine.path : null
          listedVersion = typeof mine?.version === 'string' && mine.version ? mine.version : null
        }
      } catch {
        /* unreadable -> pluginNames stays [] but the check below reports not-evaluated */
      }
    }
  }
  readings.installedPlugins = pluginNames
  readings.agyPluginListPath = listedPath
  readings.agyPluginListVersion = listedVersion
  checks.push(pluginNames.length > 0
    ? { name: 'agy.pluginInstalled', state: 'passed', detail: `agy plugin list: ${pluginNames.join(', ')}` }
    : { name: 'agy.pluginInstalled', state: agyBin ? 'failed' : 'not-evaluated', detail: agyBin ? 'agy plugin list is empty — no installed package carries the skills' : 'agy CLI absent' })

  // ── version parity against the stable dist (Codex parity: `codex.versionVsStableDist`) ──────
  // Installed side = the INSTALLED PACKAGE's own `plugin.json`, in the directory `agy plugin list
  // --json` names (conventional `<pluginsDir>/quay` when the CLI is absent or names a directory
  // that is not there). ⛔ The CLI's own `version` field is NOT the judge: it is a reading, and
  // deleting/corrupting `plugin.json` must land in `not-evaluated` — reading the CLI instead would
  // make that negative arm green (hard rule 3b). The stable side reuses `stableDistVersion()`
  // (no second version reader).
  const pluginsDir = expandHome(h?.userInstall?.pluginsDir || '~/.gemini/config/plugins')
  const installedPath = listedPath && isDir(expandHome(listedPath)) ? path.resolve(expandHome(listedPath)) : path.join(pluginsDir, 'quay')
  const agyManifest = readJsonOrNull<any>(path.join(installedPath, 'plugin.json'))
  const installedVersion = typeof agyManifest?.version === 'string' && agyManifest.version ? agyManifest.version : null
  const distV = stableDistVersion()
  readings.installedPath = installedPath
  readings.installedVersion = installedVersion
  readings.stableDistVersion = distV
  if (!installedVersion || !distV) {
    // Name WHICH side could not be read — "not evaluated" must not be a bare, unexplained state.
    const sides = [
      installedVersion ? null : `installed plugin.json unreadable at ${installedPath}`,
      distV ? null : `stable dist unreadable at ${dist}`,
    ].filter(Boolean)
    checks.push({ name: 'agy.versionVsStableDist', state: 'not-evaluated', detail: `${sides.join('; ')} (installed=${installedVersion ?? 'unreadable'}, stable=${distV ?? 'unreadable'})` })
  } else {
    checks.push(installedVersion === distV
      ? { name: 'agy.versionVsStableDist', state: 'passed', detail: `installed == stable dist == ${distV}` }
      : { name: 'agy.versionVsStableDist', state: 'failed', detail: `installed ${installedVersion} (at ${installedPath}) != stable dist ${distV}` })
  }

  // Skills of the INSTALLED agy package. The package is agy's delivery surface
  // (plugin/hosts.json `hosts.agy.skills.delivery: "package"`); `.agents/skills` is the workspace
  // DEV-SWITCH fallback (`quay init --agents-skills`, off by default), which is a DIFFERENT surface.
  // ⛔ Read the plugins dir from DISK, not from `agy plugin list`: gating a filesystem
  // reading on the CLI made a present-but-unlisted package report "0 of 12 skills" — that
  // is a FAILED reading produced by a MISSING one (hard rule 3b).
  // ⛔ And when there is NO installed package, the reading is not-evaluated, never failed: judging
  // the dev-switch fallback against the DECLARED package surface turned "agy is not installed here"
  // into "agy is installed and its package is incomplete" — a failure manufactured by an absent
  // input, and the reason a host with no agy install could never reach exit 3 (hard rule 3b; the
  // Claude/Codex siblings already report a missing install as not-evaluated).
  const pluginSkills = listDirNames(path.join(HOME, '.gemini', 'config', 'plugins', 'quay', 'skills'))
  const workspaceSkills = listDirNames(path.join(WORKSPACE, '.agents', 'skills'))
  readings.pluginSkills = pluginSkills
  readings.workspaceSkills = workspaceSkills
  // ⛔ agy's package uses the CANONICAL skill directory names: its strict validator rejects a
  // folder name that differs from the SKILL.md frontmatter name (measured 2026-12-07, agy
  // 1.5.25). `packageName` is Codex-only (the Codex builder rewrites the frontmatter); applying
  // it here would report a correctly installed agy package's `init` as a missing `quay-init`
  // forever (gap-host-doctor-agy-canonical-skill-names).
  const want = portableNames().sort()
  if (pluginSkills.length === 0) {
    const pkgDir = path.join(HOME, '.gemini', 'config', 'plugins', 'quay')
    checks.push({
      name: 'agy.skillsAvailable',
      state: 'not-evaluated',
      detail: `no installed agy package to inspect (${pkgDir} has no skills/); the workspace .agents/skills fallback holds ${workspaceSkills.length} (a dev switch, not the declared package surface)`,
    })
  } else {
    const missing = want.filter((s) => !pluginSkills.includes(s))
    checks.push(missing.length === 0
      ? { name: 'agy.skillsAvailable', state: 'passed', detail: `${pluginSkills.length} quay skills visible == declared ${want.length}` }
      : { name: 'agy.skillsAvailable', state: 'failed', detail: `quay skills visible=${pluginSkills.length} vs declared ${want.length}; missing=${JSON.stringify(missing)}` })
  }

  // agy's 24KB body limit — the two big skills are truncated on this host.
  const oversized: Array<{ name: string; bytes: number }> = []
  for (const name of portableNames()) {
    const f = skillFile(name)
    if (!f) continue
    const bytes = Buffer.byteLength(readFileOrNull(f) || '', 'utf8')
    if (bytes > limit) oversized.push({ name, bytes })
  }
  readings.skillBodyLimit = limit
  readings.oversizedSkills = oversized
  checks.push(oversized.length === 0
    ? { name: 'agy.skillBodyLimit', state: 'passed', detail: `all portable skills <= ${limit} B` }
    : { name: 'agy.skillBodyLimit', state: 'failed', detail: `${oversized.length} skill(s) exceed agy's ${limit} B body limit and will be truncated: ${oversized.map((o) => `${o.name}(${o.bytes})`).join(', ')}` })

  if (!agyBin) {
    checks.push({ name: 'agy.liveMcpList', state: 'not-evaluated', detail: 'agy CLI absent' })
  } else {
    const list = run('agy', ['mcp', 'list'], { cwd: WORKSPACE, timeoutMs: 20000 })
    const row = list?.out.split(/\r?\n/).find((l) => /^quay\s/.test(l.trim()))
    readings.liveMcpRow = row ? row.trim() : null
    checks.push(row
      ? { name: 'agy.liveMcpList', state: 'passed', detail: row.trim() }
      : { name: 'agy.liveMcpList', state: 'failed', detail: 'agy mcp list has no quay row' })
  }

  const ver = agyBin ? run('agy', ['--version'], { cwd: WORKSPACE }) : null
  readings.agyVersion = ver ? ver.out.trim().split(/\r?\n/)[0] : null

  return { host: 'agy', verdict: verdictOf(checks), checks, readings }
}

// ── CodeBuddy adapter (user-level MCP surface) ─────────────────────────────────────────────────
//
// CodeBuddy has been a PACKAGE-DELIVERY host since 2026-12-15 (hosts.codebuddy.skills =
// {set:"portable", delivery:"package", packageRoot:"skills"} — task gap-codebuddy-skill-package-
// parity, human ruling option C). This adapter deliberately still reads the ONE surface it always
// read — the user-level `.mcp.json` registration — plus the CLI's own `mcp list` row; it asserts
// nothing about skills. The PACKAGE judgment is `host-parity-check.ts` (repo state) and
// `codebuddy-plugin-package.ts` (declared-vs-present, closure, install tree) — ⛔ not a third copy
// here. A future package arm for this host belongs in this adapter only if it can be taken without
// the operator's real install being a red for a legitimate dev state (the same rule as below).
//
// ⛔ THE SPAWN SOURCE IS A READING, NOT A CONSUMER RED. The tracked declaration names the stable
// dist `~/.local/share/quay/quay.js`; a machine whose row points somewhere else (a dev checkout, a
// different channel) is REPORTED with both paths. Judging "not the stable dist" red here would make
// every dev round permanently red for a state the decision accepts (hard rule 12). What IS red is
// an entry that does not resolve at all, or a missing/disabled row when the CLI is present.
function doctorCodebuddy(): HostReport {
  const checks: Check[] = []
  const readings: Record<string, unknown> = {}
  const h = HOSTS_JSON?.hosts?.codebuddy
  const envKey = typeof h?.mcp?.configDirEnv === 'string' && h.mcp.configDirEnv ? String(h.mcp.configDirEnv) : 'CODEBUDDY_CONFIG_DIR'
  const envDir = process.env[envKey]
  const declaredConfig = path.resolve(expandHome(String(h?.mcp?.config ?? '~/.codebuddy/.mcp.json')))
  // The CLI honours the config-dir env var; the doctor must read the file the CLI would read.
  const configFile = envDir ? path.join(path.resolve(envDir), '.mcp.json') : declaredConfig
  const dist = path.join(HOME, '.local', 'share', 'quay', 'quay.js')
  readings.configDirEnv = envKey
  readings.configDirEnvValue = envDir ? path.resolve(envDir) : null
  readings.configFile = configFile
  readings.stableDist = dist

  const doc = readJsonOrNull<any>(configFile)
  const text = readFileOrNull(configFile)
  const entry = doc?.mcpServers?.quay
  const arg0 = Array.isArray(entry?.args) ? entry.args[0] : undefined
  const foreign = doc?.mcpServers && typeof doc.mcpServers === 'object' ? Object.keys(doc.mcpServers).filter((n) => n !== 'quay') : []
  readings.mcpEntries = doc?.mcpServers ? Object.keys(doc.mcpServers) : null
  readings.foreignEntries = foreign

  if (text === null) {
    checks.push({ name: 'codebuddy.userMcp', state: 'not-evaluated', detail: `no readable ${configFile} — there is no user-level CodeBuddy install to inspect` })
  } else if (!doc) {
    checks.push({ name: 'codebuddy.userMcp', state: 'not-evaluated', detail: `${configFile} is not parseable JSON — the registration cannot be judged` })
  } else if (!entry || typeof entry !== 'object') {
    checks.push({ name: 'codebuddy.userMcp', state: 'failed', detail: `${configFile} carries no mcpServers.quay (entries: ${JSON.stringify(readings.mcpEntries)})` })
  } else if (typeof arg0 !== 'string' || arg0 === '') {
    checks.push({ name: 'codebuddy.userMcp', state: 'failed', detail: `mcpServers.quay.args[0] is ${JSON.stringify(arg0 ?? null)}` })
  } else {
    const resolved = path.resolve(expandHome(arg0))
    readings.resolvedArgv0 = resolved
    if (!exists(resolved)) {
      checks.push({ name: 'codebuddy.userMcp', state: 'failed', detail: `quay args[0]=${arg0} does not resolve (${resolved})` })
    } else if (resolved === path.resolve(dist)) {
      checks.push({ name: 'codebuddy.userMcp', state: 'passed', detail: `user-level quay -> the stable dist ${arg0} (${foreign.length} other entr${foreign.length === 1 ? 'y' : 'ies'} preserved)` })
    } else {
      // A READING with both paths, not a red: another channel (dev checkout) is a legitimate state
      // for this machine, and the doctor reports which source is live rather than judging it.
      checks.push({ name: 'codebuddy.userMcp', state: 'passed', detail: `user-level quay -> ${arg0} (readable; NOT the stable dist ${dist} — recorded as a reading, not a red)` })
    }
  }

  const cliPresent = which('codebuddy')
  readings.cliPresent = cliPresent
  const cliEnv = { HOME, CODEBUDDY_CONFIG_DIR: path.dirname(configFile) }
  const ver = cliPresent ? run('codebuddy', ['--version'], { cwd: WORKSPACE, timeoutMs: 20000, env: cliEnv }) : null
  readings.codebuddyVersion = ver ? ver.out.trim().split(/\r?\n/)[0] : null
  if (!cliPresent) {
    checks.push({ name: 'codebuddy.liveMcpList', state: 'not-evaluated', detail: 'codebuddy CLI absent — a missing client is not a pass' })
  } else {
    const list = run('codebuddy', ['mcp', 'list'], { cwd: WORKSPACE, timeoutMs: 30000, env: cliEnv })
    if (!list) {
      checks.push({ name: 'codebuddy.liveMcpList', state: 'not-evaluated', detail: '`codebuddy mcp list` could not be executed' })
    } else {
      // `Needs approval` rows arrive on stderr (measured 2026-12-10) — both streams are scanned.
      const out = list.out
      const row = out.split(/\r?\n/).find((l) => /^\s*quay\s*:/.test(l))
      readings.liveMcpRow = row ? row.trim() : null
      if (!row) {
        checks.push({ name: 'codebuddy.liveMcpList', state: 'failed', detail: `codebuddy mcp list has no quay row (command ok=${list.ok}; output: ${out.trim().slice(0, 200) || '(empty)'})` })
      } else if (/✓\s*Connected/.test(row)) {
        // ⛔ A ✓ is a CONNECT reading, never a tool count: measured 2026-12-10, the CLI prints ✓ even
        // when tools/list fails. The tool count belongs to codebuddy-stage1-selfcheck's proxied arm.
        checks.push({ name: 'codebuddy.liveMcpList', state: 'passed', detail: `${row.trim()} (a connect row — the tool count is read by codebuddy-stage1-selfcheck)` })
      } else {
        checks.push({ name: 'codebuddy.liveMcpList', state: 'failed', detail: `the quay row is not connected: ${row.trim()}` })
      }
    }
  }

  // ── codebuddy.skills — the INSTALLED PACKAGE (task gap-codebuddy-skill-release-channel, AC4) ──
  //
  // Three values, and the third one is the point: installed-and-complete / installed-and-missing-a-
  // skill / NOT EVALUATED (no CLI, no install tree). ⛔ "no install" is never 0/12 delivered —
  // "there is nothing to read" and "the install lost a skill" are different facts (硬规则 3b).
  //
  // ⛔ The judgement is the ONE package judgement, not a fourth declared-vs-present copy: the host's
  // own `installed_plugins.json` names the directory, and `readInstalledPackage` judges THAT with
  // `verifyPackage` (manifest skills array, delivered tree, runtime closure, references/ closure).
  let pkgConfig: PackageConfig | null = null
  try {
    pkgConfig = loadConfig(path.join(import.meta.dirname, '..', 'hosts.json'))
  } catch (err: any) {
    readings.codebuddyPackageError = String(err?.message ?? err)
  }
  if (!cliPresent) {
    checks.push({ name: 'codebuddy.skills', state: 'not-evaluated', detail: 'codebuddy CLI absent — a missing client is not a pass (the installed package cannot be judged)' })
  } else if (pkgConfig === null) {
    checks.push({ name: 'codebuddy.skills', state: 'not-evaluated', detail: `the declaration's portableSkills could not be read: ${String(readings.codebuddyPackageError)}` })
  } else {
    const installed = readInstalledPackage(path.dirname(configFile), pkgConfig)
    readings.codebuddyInstalled = installed.installPath
    readings.codebuddySkillCount = `${installed.skillsPresent}/${installed.skillsExpected}`
    if (installed.installPath === null) {
      // ⛔ "there is no install tree to read" — never 0/12 delivered.
      checks.push({ name: 'codebuddy.skills', state: 'not-evaluated', detail: installed.reason })
    } else if (installed.missing.length > 0 || installed.checks.some((c) => c.state === 'failed')) {
      const red = installed.checks.filter((c) => c.state === 'failed').map((c) => `${c.name}: ${c.detail}`)
      const named = installed.missing.length > 0 ? `MISSING: ${installed.missing.join(' ')}` : ''
      checks.push({ name: 'codebuddy.skills', state: 'failed', detail: `${installed.reason}${named ? ` — ${named}` : ''}${red.length ? ` — ${red.join(' | ')}` : ''}` })
    } else {
      // The arm's OWN question is the count; the closure readings are reported with their states so
      // an unevaluated closure is visible rather than folded into "passed" (硬规则 3b).
      const closures = installed.checks.filter((c) => c.name.startsWith('package.'))
      const closureText = closures.map((c) => `${c.name}=${c.state}`).join(' ')
      checks.push({ name: 'codebuddy.skills', state: 'passed', detail: `${installed.reason}; package judgements — ${closureText}` })
    }
  }

  // ── codebuddy.channel — AT MOST ONE enabled channel (task gap-codebuddy-skill-release-channel,
  //    AC5). The reading is the ROW SET, not the command's exit code: measured 2026-12-16,
  //    `codebuddy plugin list` exits 0 while printing two enabled `quay@…` rows, and two enabled
  //    copies load duplicated same-name skills. `none` is a legitimate state (no plugin installed —
  //    the MCP-only onboarding this host shipped before package delivery), so it is a READING;
  //    only `ambiguous` is red.
  if (!cliPresent) {
    checks.push({ name: 'codebuddy.channel', state: 'not-evaluated', detail: 'codebuddy CLI absent — the enabled-channel reading cannot be taken' })
  } else {
    const pluginList = run('codebuddy', ['plugin', 'list'], { cwd: WORKSPACE, timeoutMs: 30000, env: cliEnv })
    if (!pluginList) {
      checks.push({ name: 'codebuddy.channel', state: 'not-evaluated', detail: '`codebuddy plugin list` could not be executed' })
    } else {
      const chan = classifyChannel(parsePluginList(pluginList.out))
      readings.codebuddyChannel = chan.channel
      readings.codebuddyChannelRows = chan.rows
      checks.push(chan.channel === 'ambiguous'
        ? { name: 'codebuddy.channel', state: 'failed', detail: `${chan.reason} — run codebuddy-plugin-channel.sh --release (or --dev) to leave exactly one enabled` }
        : { name: 'codebuddy.channel', state: 'passed', detail: chan.reason })
    }
  }

  return { host: 'codebuddy', verdict: verdictOf(checks), checks, readings }
}

// ── main ─────────────────────────────────────────────────────────────────────────────────────────

const ALL_HOSTS = ['claude', 'codex', 'agy', 'codebuddy']
const want = ONLY ? [ONLY] : ALL_HOSTS
const unknownHost = want.find((h) => !ALL_HOSTS.includes(h))
if (unknownHost) {
  console.error(`unknown --host: ${unknownHost} (expected ${ALL_HOSTS.join(' | ')})`)
  process.exit(2)
}

const reports: HostReport[] = []
for (const host of want) {
  if (host === 'claude') reports.push(doctorClaude())
  else if (host === 'codex') reports.push(doctorCodex())
  else if (host === 'agy') reports.push(doctorAgy())
  else reports.push(doctorCodebuddy())
}

const failed = reports.some((r) => r.verdict === 'incompatible')
const notEvaluated = reports.some((r) => r.verdict === 'not-evaluated')
const overall: Verdict = failed ? 'incompatible' : notEvaluated ? 'not-evaluated' : 'compatible'
const exit = failed ? 1 : notEvaluated ? 3 : 0

if (AS_JSON) {
  process.stdout.write(JSON.stringify({ workspace: WORKSPACE, home: HOME, verdict: overall, exit, hosts: reports }, null, 2) + '\n')
} else {
  console.log(`host-doctor — workspace: ${WORKSPACE}`)
  console.log(`              home:      ${HOME}`)
  for (const r of reports) {
    console.log(`\n=== ${r.host}: ${r.verdict.toUpperCase()} ===`)
    for (const c of r.checks) {
      const mark = c.state === 'passed' ? 'PASS' : c.state === 'failed' ? 'FAIL' : 'NOT-EVALUATED'
      console.log(`  ${mark.padEnd(14)} ${c.name}: ${c.detail}`)
    }
  }
  console.log(`\n=== RESULT: ${overall.toUpperCase()} (exit ${exit}) ===`)
}
process.exit(exit)
