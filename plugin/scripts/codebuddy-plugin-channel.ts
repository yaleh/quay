#!/usr/bin/env node --experimental-strip-types
/**
 * codebuddy-plugin-channel.ts — WHICH quay channel is enabled on this CodeBuddy host, and switching
 * between them. (task gap-codebuddy-skill-release-channel, AC5; human ruling 2026-12-15, option C.)
 *
 * ── WHY A CHANNEL SWITCH AND NOT A SECOND REGISTRATION ────────────────────────────────────────
 * CodeBuddy carries the same ambiguity defence agy was measured with: two enabled plugins that ship
 * the same skill names produce REPEATED same-name slash commands (agy, measured 2025-12; CodeBuddy
 * reports it as `lastWarnedAmbiguousSkillNames`). So the invariant is `exactly_one_channel_enabled`:
 * a host may hold both installs, but at most ONE may be enabled at a time. This tool is what makes
 * that a reading instead of a habit.
 *
 * ── THE READ IS ENUMERATIVE, NEVER A BOOLEAN (硬规则 3) ────────────────────────────────────────
 * Measured 2026-12-16 on CodeBuddy 2.191.2: `codebuddy plugin list` exits 0 and prints BOTH rows when
 * two `quay@<marketplace>` plugins are installed and enabled — a green exit code cannot distinguish
 * "one channel" from "two channels at once". The reading is therefore the ROW SET:
 *
 *   release        exactly one ENABLED quay row, from a non-dev marketplace (e.g. `quay@quay`)
 *   dev            exactly one ENABLED quay row, from a `*-dev` marketplace (e.g. `quay@quay-dev`)
 *   ambiguous      two or more ENABLED quay rows — ⛔ never silently pick one (hard rule 12b)
 *   none           plugins exist (or not) but NO quay row is enabled
 *   not-evaluated  the CLI is absent, or `plugin list` could not be read — ⛔ never folded into none
 *
 * ⚠️ The classifier is the MARKETPLACE NAME, not the version suffix, and that is deliberate: a
 * release-channel artifact published from `develop` is stamped `X.Y.Z-dev` (the repo's own build
 * policy), so a version-suffix classifier would call the release channel "dev" on every non-tag
 * publish. The marketplace name is the channel's identity, and it is read from the host's own list.
 * The version is REPORTED alongside so the operator can see what each channel holds.
 *
 * ── SWITCHING (--dev / --release) ────────────────────────────────────────────────────────────
 * A switch installs the target channel if a source is named, then enables the target row and
 * disables every other enabled quay row, and RE-READS the channel to prove the switch took. The
 * source flags are what make the channel content reproducible:
 *   --dev --package <built package dir>     a package assembled from THIS checkout
 *   --release --artifact <artifact dir>     the `codebuddy-package/` inside a published artifact
 * Without a source, the switch only flips ENABLED state — and if the target channel is not
 * installed at all it FAILS (exit 1) naming the flag that would install it, rather than reporting a
 * switch it did not perform.
 *
 * Exit: 0 = release | dev | none, or a switch that took · 1 = ambiguous, or a switch that failed
 *      2 = usage · 3 = not-evaluated (no CLI / unreadable list)
 */

import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { parseArgs as baseParseArgs, helpExit, isDirectEntrySafe } from './gate-script-base.ts'

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
export const PLUGIN_NAME = 'quay'
export const RELEASE_MARKETPLACE = 'quay'
export const DEV_MARKETPLACE = 'quay-dev'

export type Channel = 'release' | 'dev' | 'ambiguous' | 'none' | 'not-evaluated'

export interface ChannelRow {
  /** `quay@<marketplace>` */
  id: string
  marketplace: string
  version: string | null
  status: string
  scope: string | null
}

export interface ChannelState {
  channel: Channel
  rows: ChannelRow[]
  enabled: ChannelRow[]
  reason: string
}

/**
 * Parse the MEASURED `codebuddy plugin list` shape (2026-12-16, 2.191.2):
 *
 *   Installed plugins:
 *
 *     > quay@quay-dev
 *       Version: 0.37.0-dev
 *       Scope: user
 *       Status: enabled
 *
 * ⛔ Only `>`-prefixed rows open an entry: a Version/Scope/Status line belongs to the LAST opened
 * row, so a reordered or missing field moves a reading rather than silently attaching to a neighbour.
 */
export function parsePluginList(text: string): ChannelRow[] {
  const rows: ChannelRow[] = []
  let current: ChannelRow | null = null
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim()
    const head = /^>\s*(\S+)\s*$/.exec(line)
    if (head) {
      const id = head[1]
      const at = id.lastIndexOf('@')
      current = {
        id,
        marketplace: at >= 0 ? id.slice(at + 1) : '',
        version: null,
        status: 'unknown',
        scope: null,
      }
      rows.push(current)
      continue
    }
    if (current === null) continue
    const field = /^(Version|Scope|Status):\s*(.+?)\s*$/.exec(line)
    if (!field) continue
    if (field[1] === 'Version') current.version = field[2]
    else if (field[1] === 'Scope') current.scope = field[2]
    else current.status = field[2].toLowerCase()
  }
  return rows
}

/** The enumeration. `quay`-only: another plugin's rows are not this host's channel. */
export function classifyChannel(rows: ChannelRow[]): ChannelState {
  const ours = rows.filter((r) => r.id === PLUGIN_NAME || r.id.startsWith(`${PLUGIN_NAME}@`))
  const enabled = ours.filter((r) => r.status === 'enabled')
  const summary = ours.length === 0
    ? 'no quay plugin row'
    : `quay rows: ${ours.map((r) => `${r.id}[${r.status}${r.version ? ` ${r.version}` : ''}]`).join(', ')}`
  if (enabled.length > 1) {
    return { channel: 'ambiguous', rows: ours, enabled, reason: `${enabled.length} quay channels enabled at once (${enabled.map((r) => r.id).join(', ')}) — two enabled copies load duplicated same-name skills` }
  }
  if (enabled.length === 0) {
    return { channel: 'none', rows: ours, enabled, reason: `${summary}; none enabled` }
  }
  const only = enabled[0]
  const dev = /-dev$/.test(only.marketplace)
  return {
    channel: dev ? 'dev' : 'release',
    rows: ours,
    enabled,
    reason: `${summary}; enabled ${only.id}${only.version ? ` ${only.version}` : ''} (${dev ? 'dev' : 'release'} marketplace)`,
  }
}

/** The channel that a marketplace name belongs to. */
export function channelOfMarketplace(marketplace: string): 'release' | 'dev' {
  return /-dev$/.test(marketplace) ? 'dev' : 'release'
}

// ── CLI ────────────────────────────────────────────────────────────────────────────────────────

const USAGE = [
  'codebuddy-plugin-channel — read / switch the enabled quay channel on this CodeBuddy host',
  '',
  'usage: bash plugin/scripts/codebuddy-plugin-channel.sh --status [options]',
  '       bash plugin/scripts/codebuddy-plugin-channel.sh --dev     [--package <dir>] [options]',
  '       bash plugin/scripts/codebuddy-plugin-channel.sh --release [--artifact <dir>] [options]',
  '',
  '  --status            read the channel: release | dev | ambiguous | none | not-evaluated',
  '  --dev               install (if a source is given) + enable the DEV channel, disable the other',
  '  --release           install (if a source is given) + enable the RELEASE channel, disable the other',
  '  --package <dir>     --dev source: a package assembled from this checkout',
  '  --artifact <dir>    --release source: a published artifact dir (its codebuddy-package/ is used)',
  '  --codebuddy <path>  the CodeBuddy binary (default: $CODEBUDDY_BIN or `codebuddy` on PATH)',
  '  --config-dir <dir>  config dir (default: $CODEBUDDY_CONFIG_DIR or <home>/.codebuddy)',
  '  --home <dir>        HOME for the host CLI (default: $HOME)',
  '  --timeout <s>       per CLI call (default: 180)',
  '  --json              machine-readable verdict',
  '',
  'Exit: 0 = an unambiguous channel (release|dev|none) or a switch that took',
  '      1 = ambiguous, or a switch that could not be performed',
  '      2 = usage · 3 = not-evaluated (no CLI, or the list could not be read)',
  '⛔ Reads/writes only the config dir you name; the operator\'s real ~/.codebuddy is untouched',
  '   unless you point --config-dir/--home at it deliberately.',
].join('\n')

interface Options {
  status: boolean
  dev: boolean
  release: boolean
  package: string | null
  artifact: string | null
  codebuddy: string
  configDir: string
  home: string
  timeoutMs: number
  json: boolean
}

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

function runCli(bin: string, args: string[], o: Options): { status: number | null; out: string } {
  const r = spawnSync(bin, args, {
    encoding: 'utf8',
    timeout: o.timeoutMs,
    env: { ...process.env, HOME: o.home, CODEBUDDY_CONFIG_DIR: o.configDir },
  })
  return { status: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}` }
}

function emit(report: Record<string, unknown>, exit: number, asJson: boolean): number {
  if (asJson) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
  else {
    for (const l of (report.lines as string[] | undefined) ?? []) console.log(l)
    console.log(`\n=== CHANNEL: ${String(report.channel).toUpperCase()} (exit ${exit}) ===`)
  }
  return exit
}

function readChannel(bin: string | null, o: Options): { state: ChannelState; lines: string[] } {
  if (bin === null) {
    return {
      state: { channel: 'not-evaluated', rows: [], enabled: [], reason: `the CodeBuddy CLI (${o.codebuddy}) is not on PATH — the enabled-channel reading cannot be taken` },
      lines: [`NOT-EVALUATED: the CodeBuddy CLI (${o.codebuddy}) is not on PATH — the enabled-channel reading cannot be taken`],
    }
  }
  const list = runCli(bin, ['plugin', 'list'], o)
  if (list.status !== 0) {
    return {
      state: { channel: 'not-evaluated', rows: [], enabled: [], reason: `codebuddy plugin list exited ${String(list.status)}: ${list.out.split(/\r?\n/)[0] ?? ''}` },
      lines: [`NOT-EVALUATED: codebuddy plugin list exited ${String(list.status)}: ${list.out.split(/\r?\n/)[0] ?? ''}`],
    }
  }
  const state = classifyChannel(parsePluginList(list.out))
  const lines = state.rows.length === 0
    ? [`PASS: ${state.reason}`]
    : state.rows.map((r) => `${r.status === 'enabled' ? 'ENABLED ' : '        '} ${r.id}${r.version ? ` ${r.version}` : ''}${r.scope ? ` (${r.scope})` : ''}`)
  lines.push(`channel: ${state.channel} — ${state.reason}`)
  return { state, lines }
}

function switchTo(target: 'release' | 'dev', opts: Options, bin: string | null, lines: string[]): number {
  const AS_JSON = opts.json
  const marketplace = target === 'dev' ? DEV_MARKETPLACE : RELEASE_MARKETPLACE
  const id = `${PLUGIN_NAME}@${marketplace}`
  const source = target === 'dev' ? opts.package : opts.artifact !== null ? path.join(opts.artifact, 'codebuddy-package') : null
  if (bin === null) {
    lines.push(`FAIL: the CodeBuddy CLI (${opts.codebuddy}) is not on PATH — nothing can be switched`)
    return emit({ channel: 'not-evaluated', action: target, lines }, 3, AS_JSON)
  }

  let installed = parsePluginList(runCli(bin, ['plugin', 'list'], opts).out).some((r) => r.id === id)
  if (!installed && source !== null) {
    const mk = runCli(bin, ['plugin', 'marketplace', 'add', source, '-n', marketplace], opts)
    lines.push(`${mk.status === 0 ? 'PASS' : 'FAIL'}: plugin marketplace add ${source} -n ${marketplace} (exit ${String(mk.status)}) ${mk.out.trim().split(/\r?\n/).slice(-1)[0] ?? ''}`)
    if (mk.status !== 0 || /✘|failed to add|error:/i.test(mk.out)) return emit({ channel: 'not-evaluated', action: target, lines }, 1, AS_JSON)
    const ins = runCli(bin, ['plugin', 'install', '-s', 'user', id], opts)
    lines.push(`${ins.status === 0 && !/failed to install|✘/i.test(ins.out) ? 'PASS' : 'FAIL'}: plugin install -s user ${id} (exit ${String(ins.status)}) ${ins.out.trim().split(/\r?\n/).slice(-1)[0] ?? ''}`)
    installed = parsePluginList(runCli(bin, ['plugin', 'list'], opts).out).some((r) => r.id === id)
  }
  if (!installed) {
    lines.push(`FAIL: ${id} is not installed, so there is nothing to switch to. Install it first:`
      + ` ${target === 'dev' ? '--dev --package <built package dir>' : '--release --artifact <published artifact dir>'}`)
    return emit({ channel: 'none', action: target, lines }, 1, AS_JSON)
  }

  // Enable the target FIRST, then disable the others: an interruption between the two leaves the
  // target live (a briefly-ambiguous host) rather than a host with NO channel.
  const en = runCli(bin, ['plugin', 'enable', id], opts)
  lines.push(`${en.status === 0 ? 'PASS' : 'FAIL'}: plugin enable ${id} (exit ${String(en.status)})`)
  if (en.status !== 0) return emit({ channel: 'not-evaluated', action: target, lines }, 1, AS_JSON)

  const after = parsePluginList(runCli(bin, ['plugin', 'list'], opts).out)
  for (const row of after) {
    if (row.status !== 'enabled' || row.id === id) continue
    const dis = runCli(bin, ['plugin', 'disable', row.id], opts)
    lines.push(`${dis.status === 0 ? 'PASS' : 'FAIL'}: plugin disable ${row.id} (exit ${String(dis.status)})`)
  }

  // The switch is proven by a RE-READ, never by the commands' own exit codes (硬规则 4b).
  const reread = readChannel(bin, opts)
  lines.push(`re-read: ${reread.state.reason}`)
  const ok = reread.state.channel === target
  if (!ok) lines.push(`FAIL: expected channel ${target} after the switch, read ${reread.state.channel}`)
  return emit({ channel: reread.state.channel, action: target, rows: reread.state.rows, lines }, ok ? 0 : 1, AS_JSON)
}

function main(argv: string[]): number {
  const parsed = baseParseArgs([process.execPath, 'codebuddy-plugin-channel.ts', ...argv], {
    minArgs: 0,
    usage: '(--status | --dev | --release) [--package <dir>] [--artifact <dir>] [--codebuddy <path>] [--config-dir <dir>] [--home <dir>] [--timeout <s>] [--json]',
    flags: {
      status: { type: 'boolean' },
      dev: { type: 'boolean' },
      release: { type: 'boolean' },
      package: { type: 'string' },
      artifact: { type: 'string' },
      codebuddy: { type: 'string' },
      'config-dir': { type: 'string' },
      home: { type: 'string' },
      timeout: { type: 'string' },
      json: { type: 'boolean' },
    },
    help: 'return',
    unknown: 'reject',
  })
  if (parsed.help) helpExit(USAGE)
  if (parsed.error) {
    console.error(parsed.error)
    return 2
  }

  const verbs = [parsed.flags.status === true, parsed.flags.dev === true, parsed.flags.release === true].filter(Boolean).length
  if (verbs !== 1) {
    console.error(`codebuddy-plugin-channel: name exactly ONE of --status | --dev | --release (got ${verbs})\n\n${USAGE}`)
    return 2
  }

  const home = typeof parsed.flags.home === 'string' ? path.resolve(parsed.flags.home) : (process.env.HOME || '')
  const o: Options = {
    status: parsed.flags.status === true,
    dev: parsed.flags.dev === true,
    release: parsed.flags.release === true,
    package: typeof parsed.flags.package === 'string' ? path.resolve(parsed.flags.package) : null,
    artifact: typeof parsed.flags.artifact === 'string' ? path.resolve(parsed.flags.artifact) : null,
    codebuddy: typeof parsed.flags.codebuddy === 'string' ? parsed.flags.codebuddy : (process.env.CODEBUDDY_BIN || 'codebuddy'),
    configDir: path.resolve(
      typeof parsed.flags['config-dir'] === 'string'
        ? parsed.flags['config-dir']
        : (process.env.CODEBUDDY_CONFIG_DIR || path.join(home, '.codebuddy')),
    ),
    home,
    timeoutMs: Number(typeof parsed.flags.timeout === 'string' ? parsed.flags.timeout : 180) * 1000,
    json: parsed.flags.json === true,
  }
  const AS_JSON = o.json
  const bin = resolveCli(o.codebuddy)
  const lines: string[] = [`codebuddy: ${bin ?? '<absent>'}, config dir: ${o.configDir}`]

  if (o.status) {
    const read = readChannel(bin, o)
    lines.push(...read.lines)
    const exit = read.state.channel === 'not-evaluated' ? 3 : read.state.channel === 'ambiguous' ? 1 : 0
    return emit({ channel: read.state.channel, rows: read.state.rows, reason: read.state.reason, lines }, exit, AS_JSON)
  }
  return switchTo(o.dev ? 'dev' : 'release', o, bin, lines)
}

// ⛔ GUARDED CLI, because host-doctor.ts imports the pure reading (parsePluginList/classifyChannel)
// from this module: unguarded, the import would parse the DOCTOR's argv against THIS file's flags.
if (isDirectEntrySafe('codebuddy-plugin-channel')) process.exitCode = main(process.argv.slice(2))
