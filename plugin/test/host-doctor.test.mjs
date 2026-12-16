// @test-group engine
// plugin/test/host-doctor.test.mjs — gap-host-contract-doctor-parity-p0 (AC1 + AC4).
//
// What this file judges: the READ-ONLY machine doctor's three-valued contract and the four
// judgments the 2026-12-07 decision fixed.
//
//   • Every host gets its OWN verdict, and the process exit is always one of {0, 1, 3}.
//   • A reading that could not be taken (missing CLI, unreadable/corrupt record) lands in
//     `not-evaluated` — NEVER in `compatible` (hard rule 6 + 3b).
//   • `default_tools_approval_mode` PRESENT is the red and ABSENT is the green (the decision
//     inverted the naive reading — the key looks like a fix but this machine does not use it).
//   • A consumer project re-declaring `command`/`args` is the red; having no
//     `[mcp_servers.quay]` table is the green.
//   • The quay dev workspace must spawn the VENDORED build (`plugin/vendor/quay/dist/quay.js`)
//     and a declared `cwd` must resolve to a real directory.
//   • In the dev workspace the user-scope-vs-stable-dist version skew is an independent
//     READING, not a red; the same skew in a consumer workspace IS a red (both arms, so the
//     check cannot pass by being constant).
//
// ⛔ NOT here: the live machine. Every fixture is a throwaway HOME + workspace + PATH under
//    os.tmpdir(); the doctor is spawned with `--home`/`--workspace` over them, so this file
//    never reads or writes the operator's real host configs.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const pluginDir = path.resolve(__dirname, '..')
const doctor = path.join(pluginDir, 'scripts', 'host-doctor.ts')
const hostsJson = JSON.parse(fs.readFileSync(path.join(pluginDir, 'hosts.json'), 'utf8'))

const PORTABLE = hostsJson.portableSkills.map((s) => s.name)
const ALL_SKILLS = [...PORTABLE, ...Object.keys(hostsJson.hostOnlySkills)]
const pkgName = (s) => hostsJson.portableSkills.find((x) => x.name === s)?.packageName || s
const PACKAGE_NAMES = PORTABLE.map(pkgName)

// Every temp root is recorded here and removed once, after the last test — the carrier-array +
// after() pairing that plugin/scripts/tmp-leak-pairing-check.ts requires.
const CREATED_TEMP_DIRS = []
function tmp(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  CREATED_TEMP_DIRS.push(dir)
  return dir
}
after(() => {
  for (const dir of CREATED_TEMP_DIRS) fs.rmSync(dir, { recursive: true, force: true })
})

function writeFile(file, content, mode) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content)
  if (mode) fs.chmodSync(file, mode)
}
const writeJson = (file, value) => writeFile(file, `${JSON.stringify(value, null, 2)}\n`)
const writeSh = (file, body) => writeFile(file, `#!/bin/sh\n${body}\n`, 0o755)

/**
 * A throwaway machine whose every reading is COMPATIBLE-by-construction. Each knob removes or
 * bends exactly one input, so a red names its own cause.
 */
function makeMachine(opts = {}) {
  const version = opts.version ?? '1.2.3'
  // agy installs the CANONICAL skill directory names (its strict validator requires folder name
  // == SKILL.md frontmatter name, measured 2026-12-07 on agy 1.5.25). `packageName` is the Codex
  // rename only; a fixture that installs it into the agy dir encodes a layout agy cannot produce.
  const agySkillNames = opts.agySkillNames ?? PORTABLE
  const root = tmp('host-doctor-')
  const home = path.join(root, 'home')
  const ws = path.join(root, 'workspace')
  const bin = path.join(root, 'bin')
  for (const d of [home, ws, bin]) fs.mkdirSync(d, { recursive: true })

  // The stable dist Codex/agy spawn (and whose `--version` is the machine-wide baseline).
  const dist = path.join(home, '.local', 'share', 'quay', 'quay.js')
  writeFile(dist, `process.stdout.write(${JSON.stringify(`${version}\n`)})\n`)

  // ── Claude user-space install ────────────────────────────────────────────────────────────
  const claudeInstall = path.join(home, '.claude', 'plugins', 'cache', 'quay', 'quay', version)
  for (const name of ALL_SKILLS) fs.mkdirSync(path.join(claudeInstall, 'skills', name), { recursive: true })
  writeJson(path.join(claudeInstall, '.mcp.json'), { mcpServers: { quay: { command: 'node', args: [dist, 'mcp'] } } })
  writeJson(path.join(home, '.claude', 'plugins', 'installed_plugins.json'), {
    version: 2,
    plugins: { 'quay@quay': [{ scope: 'user', version, installPath: claudeInstall }] },
  })
  writeJson(path.join(home, '.claude', 'settings.json'), { enabledPlugins: { 'quay@quay': true } })

  // ── Codex user-level plugin package ─────────────────────────────────────────────────────
  const codexPlugin = path.join(home, '.codex', 'quay-marketplace', 'plugins', 'quay')
  for (const name of PACKAGE_NAMES) fs.mkdirSync(path.join(codexPlugin, 'skills', name), { recursive: true })
  writeJson(path.join(codexPlugin, '.codex-plugin', 'plugin.json'), { name: 'quay', version, skills: './skills/' })
  writeJson(path.join(codexPlugin, '.mcp.json'), { mcpServers: { quay: { command: 'node', args: [dist, 'mcp'] } } })
  writeFile(
    path.join(home, '.codex', 'config.toml'),
    [
      '[marketplaces.quay-local]',
      'source_type = "local"',
      `source = ${JSON.stringify(path.join(home, '.codex', 'quay-marketplace'))}`,
      '',
      '[plugins."quay@quay-local"]',
      'enabled = true',
      '',
    ].join('\n')
  )

  // ── agy user-level MCP + installed plugin skills ────────────────────────────────────────
  writeJson(path.join(home, '.gemini', 'config', 'mcp_config.json'), {
    mcpServers: { quay: { command: 'node', args: [dist, 'mcp'] } },
  })
  const agyPlugin = path.join(home, '.gemini', 'config', 'plugins', 'quay')
  for (const name of agySkillNames) fs.mkdirSync(path.join(agyPlugin, 'skills', name), { recursive: true })
  // The installed package manifest: the agy version-parity check's INSTALLED side. `version`
  // equals the stable dist's by construction, so a green machine is green for a reason.
  writeJson(path.join(agyPlugin, 'plugin.json'), { name: 'quay', version })

  // ── CodeBuddy user-level MCP registration (MCP-ONLY host, task
  //    gap-codebuddy-mcp-only-host-onboarding): the ONE surface it owns. Two foreign entries are
  //    present on purpose — the host is a task-management surface that must not disturb other
  //    servers a user already registered.
  writeJson(path.join(home, '.codebuddy', '.mcp.json'), {
    mcpServers: {
      'foreign-entry': { command: 'node', args: [path.join(root, 'foreign.mjs'), '--serve'] },
      quay: { type: 'stdio', command: 'node', args: [dist, 'mcp'] },
    },
  })

  // ── CodeBuddy PACKAGE install (task gap-codebuddy-skill-release-channel, AC4): the install tree
  //    the host's own cache holds, and the `plugin list` row that names it. Both are required for a
  //    "fully provisioned machine": `codebuddy.skills` reads the tree, `codebuddy.channel` reads the
  //    row set. The tree is laid out exactly as measured on 2.191.3:
  //    <config dir>/plugins/cache/<marketplace>/quay/<version>/{.codebuddy-plugin/plugin.json,skills/}
  const cbInstall = path.join(home, '.codebuddy', 'plugins', 'cache', 'quay', 'quay', version)
  writeJson(path.join(cbInstall, '.codebuddy-plugin', 'plugin.json'), {
    name: 'quay',
    version,
    skills: PORTABLE.map((n) => `./skills/${n}`),
  })
  for (const name of PORTABLE) writeFile(path.join(cbInstall, 'skills', name, 'SKILL.md'), `---\nname: ${name}\ndescription: fixture\n---\n# ${name}\n`)
  // The installed package also carries its MCP declaration (the assembled package writes BOTH names
  // from the ONE tracked file — `package.mcpDeclaration` judges that they agree and that no machine
  // path leaked, so the fixture uses the tracked file VERBATIM rather than a hand-built stub).
  const mcpDeclaration = fs.readFileSync(path.join(pluginDir, 'codebuddy', 'mcp_config.json'), 'utf8')
  writeFile(path.join(cbInstall, '.mcp.json'), mcpDeclaration)
  writeFile(path.join(cbInstall, 'mcp_config.json'), mcpDeclaration)

  // ── the workspace the doctor judges ─────────────────────────────────────────────────────
  // Portable skill bodies, small enough to sit under agy's 24 KB loader limit.
  for (const name of PORTABLE) writeFile(path.join(ws, 'plugin', 'skills', name, 'SKILL.md'), `# ${name}\n\nfixture body\n`)
  // A consumer project's project-scoped Codex config: the user-level plugin supplies the
  // server, so the table pins only the spawn cwd.
  writeFile(path.join(ws, '.codex', 'config.toml'), `[mcp_servers.quay]\ncwd = ${JSON.stringify(ws)}\n`)

  // ── fake CLIs (POSIX sh: resolvable through PATH without needing node on it) ────────────
  // `agy plugin list --json` reports `version` + `path` for the installed package (the real CLI
  // does; keeping only `name` is what this fixture used to do). Emitted with the `printf`
  // BUILTIN — PATH here holds only this fixture's bin, so an external `cat` would not resolve.
  const agyListJson = JSON.stringify([{ name: 'quay', version, path: agyPlugin }])
  writeSh(path.join(bin, 'codex'), `if [ "$1" = "mcp" ] && [ "$2" = "list" ]; then\n  printf 'quay        node     %s mcp\\n' ${JSON.stringify(dist)}\nfi\nexit 0`)
  writeSh(
    path.join(bin, 'agy'),
    [
      'if [ "$1" = "--version" ]; then echo "9.9.9"; exit 0; fi',
      `if [ "$1" = "plugin" ] && [ "$2" = "list" ]; then printf '%s\\n' '${agyListJson.replace(/'/g, "'\\''")}'; exit 0; fi`,
      `if [ "$1" = "mcp" ] && [ "$2" = "list" ]; then echo "quay  stdio  enabled  node ${dist} mcp"; exit 0; fi`,
      'exit 0',
    ].join('\n')
  )
  // The CodeBuddy CLI: `--version` + `mcp list`. The row shape is the MEASURED one (2026-12-10):
  // `name: <argv> - ✓ Connected`. `CODEBUDDY_TEST_ROW` lets one arm bend the row into the
  // failed-to-connect form without a second fixture.
  writeSh(
    path.join(bin, 'codebuddy'),
    [
      'if [ "$1" = "--version" ]; then echo "2.190.0"; exit 0; fi',
      `if [ "$1" = "mcp" ] && [ "$2" = "list" ]; then echo "Checking MCP server health..."; echo "quay: node ${dist} mcp - \${CODEBUDDY_TEST_ROW:-✓ Connected}"; exit 0; fi`,
      // `plugin list` — the channel arm's ONLY input. `CODEBUDDY_TEST_PLUGIN_LIST` bends the row set
      // (a second enabled channel, a disabled row, an empty list) without a second fixture.
      'if [ "$1" = "plugin" ] && [ "$2" = "list" ]; then',
      '  if [ -n "${CODEBUDDY_TEST_PLUGIN_LIST:-}" ]; then printf "%s\\n" "$CODEBUDDY_TEST_PLUGIN_LIST"; else',
      `    printf "%s\\n" "Installed plugins:" "" "  > quay@quay" "    Version: ${version}" "    Scope: user" "    Status: enabled"; fi`,
      '  exit 0',
      'fi',
      'exit 0',
    ].join('\n')
  )

  return { root, home, ws, bin, dist, version, codexPlugin, claudeInstall, agyPlugin }
}

function runDoctor({ home, workspace, host = null, pathEnv = null, extraEnv = {} }) {
  const args = ['--experimental-strip-types', doctor, '--json', '--workspace', workspace, '--home', home]
  if (host) args.push('--host', host)
  // ⛔ CODEBUDDY_CONFIG_DIR is cleared: the CLI honours it, so an ambient value from the operator's
  // shell would make this fixture read a config the test never created (hard rule 4 — a machine
  // reading this test did not take).
  const env = { ...process.env, CODEBUDDY_CONFIG_DIR: '', ...extraEnv }
  if (pathEnv !== null) env.PATH = pathEnv
  const r = spawnSync(process.execPath, args, { encoding: 'utf8', env, timeout: 120_000 })
  let json = null
  try {
    json = JSON.parse(r.stdout)
  } catch {
    json = null
  }
  return { status: r.status, json, stdout: r.stdout, stderr: r.stderr }
}

/** Flatten one host's checks into {name: state} so a test can name the cell it asserts. */
function states(report, host) {
  const h = report.json?.hosts?.find((x) => x.host === host)
  assert.ok(h, `host ${host} missing from the report: ${report.stdout}\n${report.stderr}`)
  return Object.fromEntries(h.checks.map((c) => [c.name, c.state]))
}

const EXIT_CODES = new Set([0, 1, 3])

// ── AC1: three-valued, per-host, exit ∈ {0,1,3} ─────────────────────────────────────────────

test('host-doctor: a fully provisioned machine reports every host compatible and exits 0', () => {
  const m = makeMachine()
  const report = runDoctor({ home: m.home, workspace: m.ws, pathEnv: m.bin })

  assert.equal(report.status, 0, `expected exit 0, got ${report.status}\n${report.stdout}\n${report.stderr}`)
  assert.equal(report.json.verdict, 'compatible')
  assert.deepEqual(report.json.hosts.map((h) => h.host), ['claude', 'codex', 'agy', 'codebuddy'])
  for (const host of report.json.hosts) {
    const red = host.checks.filter((c) => c.state !== 'passed')
    assert.equal(host.verdict, 'compatible', `${host.host} is not compatible: ${JSON.stringify(red)}`)
  }
})

test('host-doctor: per-host verdicts are independent — one broken host does not flip the others', () => {
  const m = makeMachine()
  // A genuinely FAILED agy reading (the server points at a path that is not there).
  writeJson(path.join(m.home, '.gemini', 'config', 'mcp_config.json'), {
    mcpServers: { quay: { command: 'node', args: [path.join(m.root, 'gone', 'quay.js'), 'mcp'] } },
  })
  const report = runDoctor({ home: m.home, workspace: m.ws, pathEnv: m.bin })

  const byHost = Object.fromEntries(report.json.hosts.map((h) => [h.host, h.verdict]))
  assert.equal(byHost.claude, 'compatible', 'a broken agy reading must not make Claude incompatible')
  assert.equal(byHost.codex, 'compatible', 'a broken agy reading must not make Codex incompatible')
  assert.equal(byHost.agy, 'incompatible')
  assert.equal(report.json.verdict, 'incompatible')
  assert.equal(report.status, 1)
  assert.ok(EXIT_CODES.has(report.status), `exit ${report.status} is outside {0,1,3}`)
})

test('host-doctor: an unreadable Claude record reports not-evaluated, never compatible', () => {
  const m = makeMachine()
  fs.rmSync(path.join(m.home, '.claude', 'plugins', 'installed_plugins.json'))
  fs.rmSync(path.join(m.home, '.claude', 'settings.json'))
  const report = runDoctor({ home: m.home, workspace: m.ws, host: 'claude', pathEnv: m.bin })

  const s = states(report, 'claude')
  assert.equal(s['claude.userScopeInstall'], 'not-evaluated')
  assert.equal(s['claude.installedSkillsMatch'], 'not-evaluated')
  assert.equal(report.json.hosts[0].verdict, 'not-evaluated')
  assert.equal(report.status, 3, `a reading that was never taken must exit 3, got ${report.status}`)
  assert.ok(EXIT_CODES.has(report.status))
})

test('host-doctor: a corrupt (unparseable) record is not-evaluated, not a pass and not a fail', () => {
  const m = makeMachine()
  writeFile(path.join(m.home, '.claude', 'plugins', 'installed_plugins.json'), '{ this is not json')
  const report = runDoctor({ home: m.home, workspace: m.ws, host: 'claude', pathEnv: m.bin })

  assert.equal(states(report, 'claude')['claude.userScopeInstall'], 'not-evaluated')
  assert.equal(report.status, 3)
})

test('host-doctor: a missing agy CLI is not-evaluated even when every file reading passes', () => {
  const m = makeMachine()
  const emptyPath = tmp('host-doctor-nopath-')
  const report = runDoctor({ home: m.home, workspace: m.ws, host: 'agy', pathEnv: emptyPath })

  const s = states(report, 'agy')
  assert.equal(s['agy.liveMcpList'], 'not-evaluated')
  assert.equal(s['agy.pluginInstalled'], 'not-evaluated')
  assert.equal(report.json.hosts[0].verdict, 'not-evaluated')
  assert.equal(report.status, 3, `missing CLI must not be reported as compatible; exit=${report.status}`)
})

test('host-doctor: agy skills are judged by CANONICAL names — a quay-init-only package is red', () => {
  // Positive arm: the real agy layout carries canonical directory names, so `init`, not `quay-init`.
  const canonical = makeMachine()
  const green = runDoctor({ home: canonical.home, workspace: canonical.ws, host: 'agy', pathEnv: canonical.bin })
  assert.equal(states(green, 'agy')['agy.skillsAvailable'], 'passed', 'the agy package installs init, not the Codex rename')

  // Negative arm: a package carrying only the CODEX rename must not satisfy agy.
  const codexNamed = makeMachine({ agySkillNames: PACKAGE_NAMES })
  const red = runDoctor({ home: codexNamed.home, workspace: codexNamed.ws, host: 'agy', pathEnv: codexNamed.bin })
  assert.equal(states(red, 'agy')['agy.skillsAvailable'], 'failed', 'a quay-init-only package must be red')
  const check = red.json.hosts.find((h) => h.host === 'agy').checks.find((c) => c.name === 'agy.skillsAvailable')
  assert.match(check.detail, /missing=\["init"\]/, 'the red must name the canonical skill that is absent')
})

test('host-doctor: NO installed agy package ⇒ skillsAvailable is not-evaluated, never failed', () => {
  // gap-host-doctor-scheduled-machine-readings (AC2 negative arm): a machine with no agy install must
  // be able to reach exit 3. Judging the workspace `.agents/skills` DEV-SWITCH fallback against the
  // DECLARED package surface turned "not installed" into "installed but incomplete" — a failed
  // reading manufactured by a missing one (硬规则 3b).
  const m = makeMachine()
  fs.rmSync(m.agyPlugin, { recursive: true, force: true })
  // The dev-switch fallback exists and is PARTIAL (as in this repo): it must not become the verdict.
  fs.mkdirSync(path.join(m.ws, '.agents', 'skills', 'quay-directive'), { recursive: true })

  const report = runDoctor({ home: m.home, workspace: m.ws, host: 'agy', pathEnv: m.bin })
  assert.equal(states(report, 'agy')['agy.skillsAvailable'], 'not-evaluated')
  const check = report.json.hosts[0].checks.find((c) => c.name === 'agy.skillsAvailable')
  assert.match(check.detail, /no installed agy package/, 'the refusal must name what is absent')
  assert.match(check.detail, /dev switch/, 'and must say why the workspace fallback is not the surface')
  assert.equal(report.json.hosts[0].verdict, 'not-evaluated', 'no install ⇒ the host is not-evaluable, not incompatible')
  assert.equal(report.status, 3, `a missing install must exit 3, got ${report.status}`)

  // Restore arm: the package back on disk returns a certain reading (the arm above cannot pass by
  // being constant).
  const restored = makeMachine()
  const green = runDoctor({ home: restored.home, workspace: restored.ws, host: 'agy', pathEnv: restored.bin })
  assert.equal(states(green, 'agy')['agy.skillsAvailable'], 'passed')
})

// ── agy version parity vs the stable dist (Codex parity: `codex.versionVsStableDist`) ───────

test('host-doctor: agy version parity — equal is passed, skew is failed naming BOTH versions', () => {
  const m = makeMachine()
  const report = runDoctor({ home: m.home, workspace: m.ws, host: 'agy', pathEnv: m.bin })
  const s = states(report, 'agy')
  assert.equal(s['agy.versionVsStableDist'], 'passed', `equal versions must be green: ${report.stdout}\n${report.stderr}`)
  // AC1: the three readings the check is built from are IN the report, not just internal state.
  const readings = report.json.hosts[0].readings
  assert.equal(readings.installedVersion, m.version)
  assert.equal(readings.installedPath, path.resolve(m.agyPlugin), 'the installed side is the package agy names')
  assert.equal(readings.stableDistVersion, m.version)

  // The installed package lags the stable dist: a red whose detail names both sides.
  const skewed = makeMachine()
  writeJson(path.join(skewed.agyPlugin, 'plugin.json'), { name: 'quay', version: '1.0.0' })
  const red = runDoctor({ home: skewed.home, workspace: skewed.ws, host: 'agy', pathEnv: skewed.bin })
  assert.equal(states(red, 'agy')['agy.versionVsStableDist'], 'failed')
  const check = red.json.hosts[0].checks.find((c) => c.name === 'agy.versionVsStableDist')
  assert.match(check.detail, /installed 1\.0\.0/, 'the red must name the installed version')
  assert.match(check.detail, /stable dist 1\.2\.3/, 'the red must name the stable version')
  assert.equal(red.status, 1, 'a red version check must reach the exit code')
})

test('host-doctor: agy version parity — a missing or corrupt plugin.json is not-evaluated, never passed/failed', () => {
  const m = makeMachine()

  // ① deleted — an absent reading, never a version comparison
  fs.rmSync(path.join(m.agyPlugin, 'plugin.json'))
  const gone = runDoctor({ home: m.home, workspace: m.ws, host: 'agy', pathEnv: m.bin })
  assert.equal(states(gone, 'agy')['agy.versionVsStableDist'], 'not-evaluated', 'a deleted plugin.json is not a version')
  const goneCheck = gone.json.hosts[0].checks.find((c) => c.name === 'agy.versionVsStableDist')
  assert.match(goneCheck.detail, /installed plugin\.json unreadable/, 'the detail must name the side that is unreadable')
  assert.notEqual(gone.json.hosts[0].verdict, 'compatible', 'an untaken reading must not yield compatible')
  assert.equal(gone.status, 3)

  // ② corrupt (unparseable) — the SAME not-evaluated state, not a failed comparison against garbage
  writeFile(path.join(m.agyPlugin, 'plugin.json'), '{ this is not json')
  const corrupt = runDoctor({ home: m.home, workspace: m.ws, host: 'agy', pathEnv: m.bin })
  assert.equal(states(corrupt, 'agy')['agy.versionVsStableDist'], 'not-evaluated')
  assert.notEqual(corrupt.json.hosts[0].verdict, 'compatible')

  // ③ restored — back to a deterministic reading (so the arms above cannot pass by being constant)
  writeJson(path.join(m.agyPlugin, 'plugin.json'), { name: 'quay', version: m.version })
  const restored = runDoctor({ home: m.home, workspace: m.ws, host: 'agy', pathEnv: m.bin })
  assert.equal(states(restored, 'agy')['agy.versionVsStableDist'], 'passed')
  assert.equal(restored.json.hosts[0].verdict, 'compatible', 'restoring a readable manifest returns a certain reading')
})

// ── the 2026-12-07 decision: default_tools_approval_mode ────────────────────────────────────

test('host-doctor: default_tools_approval_mode PRESENT is red, ABSENT is green (both arms)', () => {
  const absent = makeMachine()
  writeFile(path.join(absent.ws, '.codex', 'config.toml'), '[mcp_servers.quay]\n')
  const green = runDoctor({ home: absent.home, workspace: absent.ws, host: 'codex', pathEnv: absent.bin })
  assert.equal(states(green, 'codex')['codex.workspaceApproval'], 'passed', 'the key must be absent on this machine')

  const present = makeMachine()
  writeFile(path.join(present.ws, '.codex', 'config.toml'), '[mcp_servers.quay]\ndefault_tools_approval_mode = "approve"\n')
  const red = runDoctor({ home: present.home, workspace: present.ws, host: 'codex', pathEnv: present.bin })
  assert.equal(states(red, 'codex')['codex.workspaceApproval'], 'failed', 'a declared default_tools_approval_mode is the red')
  assert.equal(red.status, 1, 'a red check must reach the exit code')
})

test('host-doctor: a consumer project re-declaring command/args is red; no [mcp_servers.quay] table is green', () => {
  const reDeclaring = makeMachine()
  writeFile(
    path.join(reDeclaring.ws, '.codex', 'config.toml'),
    `[mcp_servers.quay]\ncommand = "node"\nargs = [${JSON.stringify(reDeclaring.dist)}, "mcp"]\n`
  )
  const red = runDoctor({ home: reDeclaring.home, workspace: reDeclaring.ws, host: 'codex', pathEnv: reDeclaring.bin })
  assert.equal(states(red, 'codex')['codex.consumerProjectMcp'], 'failed')

  const noTable = makeMachine()
  writeFile(path.join(noTable.ws, '.codex', 'config.toml'), '# no quay table here\n')
  const green = runDoctor({ home: noTable.home, workspace: noTable.ws, host: 'codex', pathEnv: noTable.bin })
  const s = states(green, 'codex')
  assert.equal(s['codex.workspaceConfig'], 'passed')
  assert.equal(s['codex.consumerProjectMcp'], 'passed', 'no table is the desired consumer state — an explicit pass, not a missing check')
})

test('host-doctor: the cwd-only project table `quay init` lays (AC-932 arm B) is GREEN, both keys allowed', () => {
  // The AC-932 reconciliation (2026-12-14): when no user-level quay MCP is detected, `quay init`
  // lays `.codex/config.toml` carrying ONLY `mcp.projectAllowedKeys` — `cwd`, project-relative.
  // That shape must read green here, or the checker would red the very file init is told to write.
  const m = makeMachine()
  writeFile(path.join(m.ws, '.codex', 'config.toml'), '[mcp_servers.quay]\ncwd = "."\n')
  const ok = runDoctor({ home: m.home, workspace: m.ws, host: 'codex', pathEnv: m.bin })
  const s = states(ok, 'codex')
  assert.equal(s['codex.consumerProjectMcp'], 'passed', 'allowed keys only ⇒ no server re-declaration')
  assert.equal(s['codex.workspaceCwd'], 'passed', 'a project-relative "." resolves from the workspace root')
  assert.equal(s['codex.workspaceApproval'], 'passed', 'default_tools_approval_mode must stay absent')
})

// ── the quay dev workspace: vendored build + the version-skew reading ────────────────────────

test('host-doctor: dev workspace must spawn the vendored build — TS source is red, the vendored path is green', () => {
  const m = makeMachine()
  writeJson(path.join(m.ws, 'plugin', 'hosts.json'), { fixture: 'dev workspace marker' })
  const configPath = path.join(m.ws, '.codex', 'config.toml')

  writeFile(configPath, `[mcp_servers.quay]\nargs = ["packages/quay/bin/quay.ts", "mcp"]\ncwd = ${JSON.stringify(m.ws)}\n`)
  const red = runDoctor({ home: m.home, workspace: m.ws, host: 'codex', pathEnv: m.bin })
  assert.equal(states(red, 'codex')['codex.devWorkspaceMcpSource'], 'failed', 'the TS entrypoint is not the dogfooded artifact')

  writeFile(configPath, `[mcp_servers.quay]\nargs = ["plugin/vendor/quay/dist/quay.js", "mcp"]\ncwd = ${JSON.stringify(m.ws)}\n`)
  const green = runDoctor({ home: m.home, workspace: m.ws, host: 'codex', pathEnv: m.bin })
  const s = states(green, 'codex')
  assert.equal(s['codex.devWorkspaceMcpSource'], 'passed')
  assert.equal(s['codex.devWorkspaceCwd'], 'passed', 'a declared cwd must resolve to a real directory')
})

test('host-doctor: dev workspace cwd must EXIST — a dangling cwd is red', () => {
  const m = makeMachine()
  writeJson(path.join(m.ws, 'plugin', 'hosts.json'), { fixture: 'dev workspace marker' })
  writeFile(
    path.join(m.ws, '.codex', 'config.toml'),
    `[mcp_servers.quay]\nargs = ["plugin/vendor/quay/dist/quay.js", "mcp"]\ncwd = ${JSON.stringify(path.join(m.ws, 'does-not-exist'))}\n`
  )
  const report = runDoctor({ home: m.home, workspace: m.ws, host: 'codex', pathEnv: m.bin })
  assert.equal(states(report, 'codex')['codex.devWorkspaceCwd'], 'failed')
})

test('host-doctor: user-scope version skew is a READING in the dev workspace but a RED in a consumer project', () => {
  // Same machine, same skew — the workspace (the dev channel) is what changes the judgment.
  const dev = makeMachine({ version: '0.31.1' })
  writeFile(path.join(dev.dist), `process.stdout.write("0.32.0-dev\\n")\n`)
  writeJson(path.join(dev.ws, 'plugin', 'hosts.json'), { fixture: 'dev workspace marker' })
  const devReport = runDoctor({ home: dev.home, workspace: dev.ws, host: 'claude', pathEnv: dev.bin })
  const devStates = states(devReport, 'claude')
  assert.equal(devStates['claude.versionSkewVsStableDist'], 'passed', 'the dev channel supplies this repo — skew is a reading, not a red')
  assert.deepEqual(devReport.json.hosts[0].readings.versionSkew, { userVersion: '0.31.1', stableDist: '0.32.0-dev', equal: false })

  const consumer = makeMachine({ version: '0.31.1' })
  writeFile(path.join(consumer.dist), `process.stdout.write("0.32.0-dev\\n")\n`)
  const consumerReport = runDoctor({ home: consumer.home, workspace: consumer.ws, host: 'claude', pathEnv: consumer.bin })
  assert.equal(states(consumerReport, 'claude')['claude.versionSkewVsStableDist'], 'failed', 'in a consumer project the user-scope install IS the capability')
})

// ── agy's dev dogfood channel: a SWITCH over the user-level registry ─────────────────────────
//
// agy honors no project-scoped MCP config (measured 2026-12-04), so unlike Codex there is nothing
// in-repo to pin: the dev workspace's spawn source can only be the USER-level registration, and
// the channel is switched with `agy-mcp-sync.sh`. These arms fix the judgment the doctor owes:
//   · which channel is live is a READING in the dev workspace (a consumer machine's stable-dist
//     expectation must not be applied to it — that red would fire every dev round);
//   · the one state that IS a red is two channels enabled at once (measured 2026-12-10: two
//     plugins' same-named skills DUPLICATE into same-name slash commands instead of shadowing);
//   · an unreadable registry is not-evaluated, never compatible and never incompatible.

/** The dev workspace's vendored build (gitignored, so a fixture must create it explicitly). */
const devDistPath = (ws) => path.join(ws, 'plugin', 'vendor', 'quay', 'dist', 'quay.js')

function makeDevWorkspaceMachine(opts = {}) {
  const m = makeMachine(opts)
  writeJson(path.join(m.ws, 'plugin', 'hosts.json'), { fixture: 'dev workspace marker' })
  return m
}

test('host-doctor: agy dev workspace — the RELEASE channel is a reading, not a consumer red', () => {
  const m = makeDevWorkspaceMachine()
  const report = runDoctor({ home: m.home, workspace: m.ws, host: 'agy', pathEnv: m.bin })

  const s = states(report, 'agy')
  assert.equal(s['agy.devWorkspaceMcpSource'], 'passed', `the channel must be read in a dev workspace:\n${report.stdout}`)
  assert.equal(s['agy.userMcp'], 'passed', 'the release channel satisfies the dev workspace (the switch is merely off)')
  assert.equal(report.json.hosts[0].readings.agyChannel, 'release')
  assert.equal(report.json.hosts[0].verdict, 'compatible', `a dev workspace on the release channel is not a red:\n${report.stdout}`)
  assert.equal(report.status, 0)
})

test('host-doctor: agy dev workspace — the DEV channel (quay disabled + quay-dev at the vendored build) passes', () => {
  const m = makeDevWorkspaceMachine()
  const devDist = devDistPath(m.ws)
  writeFile(devDist, '// vendored build\n')
  writeJson(path.join(m.home, '.gemini', 'config', 'mcp_config.json'), {
    mcpServers: {
      quay: { command: 'node', args: [m.dist, 'mcp'], disabled: true },
      'quay-dev': { command: 'node', args: [devDist, 'mcp'], disabled: false },
    },
  })
  const report = runDoctor({ home: m.home, workspace: m.ws, host: 'agy', pathEnv: m.bin })

  const s = states(report, 'agy')
  assert.equal(report.json.hosts[0].readings.agyChannel, 'dev')
  assert.equal(s['agy.devWorkspaceMcpSource'], 'passed', `the dev channel is the dogfooded state:\n${report.stdout}`)
  assert.equal(s['agy.userMcp'], 'passed', 'a consumer-project red must NOT be manufactured by the dev switch')
  // The vendored build is not the stable dist, so the OTHER agy checks must still be read honestly
  // (this arm exists to prove the dev channel is judged as itself, not waved through).
  assert.equal(s['agy.versionVsStableDist'], 'passed')
  assert.equal(report.status, 0, `the dev channel must be green:\n${report.stdout}`)
})

test('host-doctor: agy dev workspace — BOTH channels enabled is the hazard red (they duplicate, not shadow)', () => {
  const m = makeDevWorkspaceMachine()
  const devDist = devDistPath(m.ws)
  writeFile(devDist, '// vendored build\n')
  writeJson(path.join(m.home, '.gemini', 'config', 'mcp_config.json'), {
    mcpServers: {
      quay: { command: 'node', args: [m.dist, 'mcp'], disabled: false },
      'quay-dev': { command: 'node', args: [devDist, 'mcp'], disabled: false },
    },
  })
  const report = runDoctor({ home: m.home, workspace: m.ws, host: 'agy', pathEnv: m.bin })

  const s = states(report, 'agy')
  assert.equal(report.json.hosts[0].readings.agyChannel, 'ambiguous')
  assert.equal(s['agy.devWorkspaceMcpSource'], 'failed')
  assert.equal(s['agy.userMcp'], 'failed')
  assert.equal(report.status, 1, 'two enabled channels must reach the exit code')
  const check = report.json.hosts[0].checks.find((c) => c.name === 'agy.devWorkspaceMcpSource')
  assert.match(check.detail, /DUPLICATE/, 'the red must say WHY two channels are unsafe, not merely that there are two')
})

test('host-doctor: agy dev workspace — a dev channel whose vendored build is MISSING is red, naming the build', () => {
  const m = makeDevWorkspaceMachine()
  const devDist = devDistPath(m.ws)
  writeJson(path.join(m.home, '.gemini', 'config', 'mcp_config.json'), {
    mcpServers: {
      quay: { command: 'node', args: [m.dist, 'mcp'], disabled: true },
      'quay-dev': { command: 'node', args: [devDist, 'mcp'], disabled: false },
    },
  })
  const report = runDoctor({ home: m.home, workspace: m.ws, host: 'agy', pathEnv: m.bin })

  assert.equal(report.json.hosts[0].readings.agyChannel, 'dev', 'the channel is still READ — the build being absent is the finding')
  assert.equal(states(report, 'agy')['agy.devWorkspaceMcpSource'], 'failed')
  const check = report.json.hosts[0].checks.find((c) => c.name === 'agy.devWorkspaceMcpSource')
  assert.ok(check.detail.includes(devDist), `the red must name the missing build path:\n${check.detail}`)
  assert.equal(report.status, 1)
})

test('host-doctor: agy dev workspace — an UNREADABLE registry is not-evaluated, never compatible/incompatible', () => {
  const m = makeDevWorkspaceMachine()
  writeFile(path.join(m.home, '.gemini', 'config', 'mcp_config.json'), '{ this is not json')
  const report = runDoctor({ home: m.home, workspace: m.ws, host: 'agy', pathEnv: m.bin })

  const s = states(report, 'agy')
  assert.equal(s['agy.devWorkspaceMcpSource'], 'not-evaluated')
  assert.equal(s['agy.userMcp'], 'not-evaluated')
  assert.equal(report.json.hosts[0].verdict, 'not-evaluated')
  assert.equal(report.status, 3, `an untaken reading must exit 3, got ${report.status}`)
})

test('host-doctor: agy — the dev-channel reading exists ONLY in the dev workspace (consumer projects do not get it)', () => {
  const consumer = makeMachine() // no plugin/hosts.json ⇒ not the dev workspace
  const report = runDoctor({ home: consumer.home, workspace: consumer.ws, host: 'agy', pathEnv: consumer.bin })
  assert.equal(states(report, 'agy')['agy.devWorkspaceMcpSource'], undefined, 'a consumer project has no dev channel to judge')

  // …but a CONSUMER machine running two channels is still a red (the switch is a dev-workspace tool;
  // a consumer that ended up with both rows would double-load skills in every session).
  const doubled = makeMachine()
  const devDist = path.join(doubled.root, 'dev-quay.js')
  writeFile(devDist, '// dev\n')
  writeJson(path.join(doubled.home, '.gemini', 'config', 'mcp_config.json'), {
    mcpServers: {
      quay: { command: 'node', args: [doubled.dist, 'mcp'], disabled: false },
      'quay-dev': { command: 'node', args: [devDist, 'mcp'], disabled: false },
    },
  })
  const red = runDoctor({ home: doubled.home, workspace: doubled.ws, host: 'agy', pathEnv: doubled.bin })
  assert.equal(states(red, 'agy')['agy.userMcp'], 'failed', 'two channels on a consumer machine is a red')
  assert.equal(states(red, 'agy')['agy.devWorkspaceMcpSource'], undefined)
  assert.equal(red.status, 1)
})

// ── CodeBuddy: the MCP-ONLY host (task gap-codebuddy-mcp-only-host-onboarding, AC5) ───────────────
//
// CodeBuddy owns exactly ONE machine surface — the user-level `.mcp.json` registration — plus the
// CLI's own `mcp list` row. The four arms below fix the judgment:
//   · a registration that resolves is a PASS, and a resolvable one on a DIFFERENT source is a
//     READING (both paths named), never a consumer red (hard rule 12 — a dev channel must be able
//     to reach exit 0);
//   · a registration that does NOT resolve, or a missing quay row, is a red;
//   · an absent config / absent CLI is NOT-EVALUATED, never compatible (硬规则 6/3b).

test('host-doctor: codebuddy — a registered user-level server that resolves is compatible, and the foreign entries are reported', () => {
  const m = makeMachine()
  const report = runDoctor({ home: m.home, workspace: m.ws, host: 'codebuddy', pathEnv: m.bin })

  const s = states(report, 'codebuddy')
  assert.equal(s['codebuddy.userMcp'], 'passed', `${report.stdout}\n${report.stderr}`)
  assert.equal(s['codebuddy.liveMcpList'], 'passed')
  assert.equal(report.json.hosts[0].readings.resolvedArgv0, m.dist, 'the reading names the dist that would be spawned')
  assert.deepEqual(report.json.hosts[0].readings.foreignEntries, ['foreign-entry'], 'other servers are reported, never judged')
  assert.equal(report.json.hosts[0].readings.codebuddyVersion, '2.190.0')
  assert.equal(report.status, 0)
})

test('host-doctor: codebuddy — a registration pointing at a missing dist is red; a DIFFERENT but resolvable source is a reading, not a red', () => {
  const broken = makeMachine()
  writeJson(path.join(broken.home, '.codebuddy', '.mcp.json'), {
    mcpServers: { quay: { type: 'stdio', command: 'node', args: [path.join(broken.root, 'gone', 'quay.js'), 'mcp'] } },
  })
  const red = runDoctor({ home: broken.home, workspace: broken.ws, host: 'codebuddy', pathEnv: broken.bin })
  assert.equal(states(red, 'codebuddy')['codebuddy.userMcp'], 'failed')
  assert.match(red.json.hosts[0].checks.find((c) => c.name === 'codebuddy.userMcp').detail, /does not resolve/)
  assert.equal(red.status, 1)

  // A dev-checkout source: readable, resolvable, NOT the stable dist — a reading that names both.
  const dev = makeMachine()
  const devDist = path.join(dev.root, 'dev-quay.js')
  writeFile(devDist, '// dev build\n')
  writeJson(path.join(dev.home, '.codebuddy', '.mcp.json'), {
    mcpServers: { quay: { type: 'stdio', command: 'node', args: [devDist, 'mcp'] } },
  })
  const reading = runDoctor({ home: dev.home, workspace: dev.ws, host: 'codebuddy', pathEnv: dev.bin })
  assert.equal(states(reading, 'codebuddy')['codebuddy.userMcp'], 'passed', 'a dev channel is a reading, never a permanent red')
  const detail = reading.json.hosts[0].checks.find((c) => c.name === 'codebuddy.userMcp').detail
  assert.match(detail, /NOT the stable dist/, 'the reading must name the skew')
  assert.ok(detail.includes(devDist), 'and the source it actually spawns')
})

test('host-doctor: codebuddy — an absent config or an absent CLI is not-evaluated, never compatible', () => {
  // ① no user-level config at all (onboarding never ran here) — a raw reading, not a red.
  const m = makeMachine()
  fs.rmSync(path.join(m.home, '.codebuddy', '.mcp.json'))
  const noCfg = runDoctor({ home: m.home, workspace: m.ws, host: 'codebuddy', pathEnv: m.bin })
  assert.equal(states(noCfg, 'codebuddy')['codebuddy.userMcp'], 'not-evaluated')
  assert.notEqual(noCfg.json.hosts[0].verdict, 'compatible')
  assert.equal(noCfg.status, 3, 'a missing install must exit 3 (hard rule 6)')

  // ② a config with NO quay member: the file is readable, so this IS a red.
  const absent = makeMachine()
  writeJson(path.join(absent.home, '.codebuddy', '.mcp.json'), { mcpServers: { 'foreign-entry': { command: 'node', args: ['/x'] } } })
  const red = runDoctor({ home: absent.home, workspace: absent.ws, host: 'codebuddy', pathEnv: absent.bin })
  assert.equal(states(red, 'codebuddy')['codebuddy.userMcp'], 'failed')
  assert.equal(red.status, 1)

  // ③ the CLI disappears: the FILE reading still passes, the live row is not-evaluated.
  const noCli = makeMachine()
  const emptyPath = tmp('host-doctor-codebuddy-nopath-')
  const report = runDoctor({ home: noCli.home, workspace: noCli.ws, host: 'codebuddy', pathEnv: emptyPath })
  assert.equal(states(report, 'codebuddy')['codebuddy.userMcp'], 'passed')
  assert.equal(states(report, 'codebuddy')['codebuddy.liveMcpList'], 'not-evaluated')
  assert.equal(report.status, 3, `a missing CLI must not read as compatible; exit=${report.status}`)
})

test('host-doctor: codebuddy — a row that is NOT connected is red (the failed-to-connect shape, measured 2026-12-10)', () => {
  const m = makeMachine()
  const report = runDoctor({ home: m.home, workspace: m.ws, host: 'codebuddy', pathEnv: m.bin, extraEnv: { CODEBUDDY_TEST_ROW: '✗ Failed to connect' } })
  assert.equal(states(report, 'codebuddy')['codebuddy.liveMcpList'], 'failed')
  assert.match(report.json.hosts[0].checks.find((c) => c.name === 'codebuddy.liveMcpList').detail, /not connected/)
  assert.equal(report.status, 1)
})

test('host-doctor: codebuddy — one broken host does not flip the others (independence arm)', () => {
  const m = makeMachine()
  writeJson(path.join(m.home, '.codebuddy', '.mcp.json'), { mcpServers: { quay: { command: 'node', args: [path.join(m.root, 'gone', 'x.js')] } } })
  const report = runDoctor({ home: m.home, workspace: m.ws, pathEnv: m.bin })
  const byHost = Object.fromEntries(report.json.hosts.map((h) => [h.host, h.verdict]))
  assert.equal(byHost.codebuddy, 'incompatible')
  for (const other of ['claude', 'codex', 'agy']) assert.equal(byHost[other], 'compatible', `${other} must not inherit codebuddy's red`)
  assert.equal(report.status, 1)
})

test('host-doctor: the doctor is a SCHEDULED instrument — it is not wired into the suite or the static gate', () => {
  // AC5 of gap-codebuddy-mcp-only-host-onboarding keeps the guide's §4.1 rule: a NON-hermetic
  // instrument (it reads $HOME and spawns CLIs) must not run in the suite or the fan-in gate. This
  // arm is what makes that claim falsifiable — a future edit that registers it in
  // runner-static-gate.ts (or in scripts/test.sh's check list) reds HERE instead of silently
  // turning every scoped run into a machine reading. The main-suite TEST above is hermetic
  // (throwaway HOME/workspace/PATH), which is why it may run there.
  const root = path.resolve(__dirname, '..', '..')
  const carriers = [path.join(root, 'plugin', 'scripts', 'runner-static-gate.ts'), path.join(root, 'scripts', 'test.sh')]
  for (const file of carriers) {
    const src = fs.readFileSync(file, 'utf8')
    // Positional: a run_checker/call to host-doctor.ts, not a prose mention of its name.
    const invoked = new RegExp(`(?:run_checker|node[^\\n]*)\\s[^\\n]*host-doctor\\.ts`).test(src)
    assert.equal(invoked, false, `${path.relative(root, file)} must not INVOKE host-doctor.ts (scheduled instrument, not a gate)`)
  }
})

// ── CodeBuddy PACKAGE + CHANNEL arms (task gap-codebuddy-skill-release-channel, AC4/AC5) ─────────

test('host-doctor: codebuddy.skills — 12/12 installed is compatible; a missing skill is red and NAMED', () => {
  const green = makeMachine()
  const ok = runDoctor({ home: green.home, workspace: green.ws, host: 'codebuddy', pathEnv: green.bin })
  assert.equal(states(ok, 'codebuddy')['codebuddy.skills'], 'passed', `${ok.stdout}\n${ok.stderr}`)
  assert.match(
    ok.json.hosts[0].checks.find((c) => c.name === 'codebuddy.skills').detail,
    new RegExp(`12/12`),
    'the arm must carry the declared/declared count'
  )
  assert.equal(ok.json.hosts[0].readings.codebuddySkillCount, '12/12')

  // Negative arm: the install tree loses one declared skill.
  const red = makeMachine()
  fs.rmSync(path.join(red.home, '.codebuddy', 'plugins', 'cache', 'quay', 'quay', red.version, 'skills', PORTABLE[0]), { recursive: true, force: true })
  const report = runDoctor({ home: red.home, workspace: red.ws, host: 'codebuddy', pathEnv: red.bin })
  const check = report.json.hosts[0].checks.find((c) => c.name === 'codebuddy.skills')
  assert.equal(check.state, 'failed')
  assert.match(check.detail, new RegExp(`11/12`))
  assert.match(check.detail, new RegExp(`MISSING: ${PORTABLE[0]}\\b`), 'the red must name the skill that is absent')
})

test('host-doctor: codebuddy.skills — NO install tree is not-evaluated (never 0/12 delivered)', () => {
  const m = makeMachine()
  fs.rmSync(path.join(m.home, '.codebuddy', 'plugins'), { recursive: true, force: true })
  const report = runDoctor({ home: m.home, workspace: m.ws, host: 'codebuddy', pathEnv: m.bin })
  const check = report.json.hosts[0].checks.find((c) => c.name === 'codebuddy.skills')
  assert.equal(check.state, 'not-evaluated', 'an absent install tree is an absent reading, not a defect')
  assert.match(check.detail, /no installed quay package/)
})

test('host-doctor: codebuddy.channel — exactly one enabled channel passes; TWO enabled channels is red', () => {
  const one = makeMachine()
  const ok = runDoctor({ home: one.home, workspace: one.ws, host: 'codebuddy', pathEnv: one.bin })
  assert.equal(states(ok, 'codebuddy')['codebuddy.channel'], 'passed', `${ok.stdout}\n${ok.stderr}`)
  assert.equal(ok.json.hosts[0].readings.codebuddyChannel, 'release')

  // The measured ambiguity (2026-12-16, 2.191.3): TWO enabled `quay@…` rows, and `plugin list` still
  // exits 0 — which is exactly why the reading is the ROW SET and not the exit code.
  const two = makeMachine()
  const report = runDoctor({
    home: two.home,
    workspace: two.ws,
    host: 'codebuddy',
    pathEnv: two.bin,
    extraEnv: {
      CODEBUDDY_TEST_PLUGIN_LIST: [
        'Installed plugins:', '',
        '  > quay@quay', '    Version: 1.2.3', '    Scope: user', '    Status: enabled', '',
        '  > quay@quay-dev', '    Version: 1.2.3', '    Scope: user', '    Status: enabled',
      ].join('\n'),
    },
  })
  const check = report.json.hosts[0].checks.find((c) => c.name === 'codebuddy.channel')
  assert.equal(check.state, 'failed')
  assert.match(check.detail, /2 quay channels enabled at once/)
  assert.equal(report.json.hosts[0].verdict, 'incompatible')
  assert.equal(report.status, 1)

  // The dev channel is a READING, not a red: one enabled row from a `*-dev` marketplace.
  const dev = makeMachine()
  const devReport = runDoctor({
    home: dev.home,
    workspace: dev.ws,
    host: 'codebuddy',
    pathEnv: dev.bin,
    extraEnv: {
      CODEBUDDY_TEST_PLUGIN_LIST: [
        'Installed plugins:', '',
        '  > quay@quay-dev', '    Version: 1.2.3-dev', '    Scope: user', '    Status: enabled',
      ].join('\n'),
    },
  })
  assert.equal(states(devReport, 'codebuddy')['codebuddy.channel'], 'passed')
  assert.equal(devReport.json.hosts[0].readings.codebuddyChannel, 'dev')
})
