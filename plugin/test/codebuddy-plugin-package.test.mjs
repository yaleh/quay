// @test-group engine
// plugin/test/codebuddy-plugin-package.test.mjs — gap-codebuddy-skill-package-parity (AC6).
//
// What this file judges: the CodeBuddy PACKAGE builder/verifier and installer say TRUE things about
// a package tree, and can say FALSE ones — every arm below bends exactly one input and watches the
// named check move, then restores it. The positive control is the repo's own package.
//
// ⛔ What is deliberately NOT here: any claim that a skill was DELIVERED to a running CodeBuddy
//    session. That reading needs the host CLI and an isolated config dir; it lives in the installer
//    (`--verify`, judged against the host's own `plugin list` + install tree) and in the stage-1
//    selfcheck. This file only judges the package BOUNDARY.
//
// The suite must stay hermetic: no arm reads or writes the operator's real ~/.codebuddy. The
// installer arms below always pass an explicit --config-dir/--home under a temp dir, and the
// "CLI absent" arm passes a path that does not exist (so no host is touched at all).
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const pluginDir = path.resolve(__dirname, '..')
const repoRoot = path.resolve(pluginDir, '..')
const builder = path.join(pluginDir, 'scripts', 'codebuddy-plugin-package.ts')
const installer = path.join(pluginDir, 'scripts', 'codebuddy-plugin-install.sh')
const hostsJsonPath = path.join(pluginDir, 'hosts.json')
const hostsJson = JSON.parse(fs.readFileSync(hostsJsonPath, 'utf8'))
const PORTABLE = hostsJson.portableSkills.map((s) => s.name)

const CREATED = []
function tmp(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  CREATED.push(dir)
  return dir
}
after(() => {
  for (const dir of CREATED) fs.rmSync(dir, { recursive: true, force: true })
})

function run(args, opts = {}) {
  const r = spawnSync(process.execPath, ['--no-warnings', '--experimental-strip-types', builder, ...args], {
    encoding: 'utf8', timeout: 300_000, ...opts,
  })
  let json = null
  try { json = JSON.parse(r.stdout) } catch { json = null }
  return { status: r.status, signal: r.signal, error: r.error ?? null, json, stdout: r.stdout, stderr: r.stderr }
}

function runSh(args, opts = {}) {
  const r = spawnSync('bash', [installer, ...args], { encoding: 'utf8', timeout: 300_000, ...opts })
  return { status: r.status, signal: r.signal, error: r.error ?? null, stdout: r.stdout, stderr: r.stderr }
}

/**
 * WHY a spawned tool ended the way it did — the diagnostic every failed assertion in this file carries.
 *
 * gap-codebuddy-package-assemble-fails-verify-divergent-mcp. The arms below used to interpolate only
 * `stdout`/`stderr`, so a child that produced NEITHER rendered as `"… must assemble:"` + newline +
 * newline: the same message whatever the cause. That is 硬规则 3b — the case the assertion could not
 * READ looked exactly like the case it read and judged false. The red this task was filed on was the
 * blind form (non-zero status, 0 bytes on both streams, 2 of 8 CI samples).
 *
 * `exit`/`signal`/`spawnError` make the death its own reading, and the silent case is NAMED as a
 * non-verdict instead of being allowed to pose as "the assembler said no". Both tails are kept
 * (bounded): a build-level red writes its reason to stdout (`emit`), a usage-level red to stderr.
 */
function diagnose(r) {
  const size = (s) => (s === null || s === undefined ? 'null' : `${Buffer.byteLength(s)}B`)
  const tail = (s, n = 1200) => {
    if (s === null || s === undefined) return '(null — the child produced no stream at all)'
    if (s === '') return '(empty)'
    return s.length > n ? `…(last ${n} chars)\n${s.slice(-n)}` : s
  }
  const silent = r.status !== 0 && !r.stdout && !r.stderr
  return [
    `exit=${r.status === null || r.status === undefined ? 'null' : r.status} signal=${r.signal ?? 'none'} ` +
      `stdout=${size(r.stdout)} stderr=${size(r.stderr)}` +
      (r.error ? ` spawnError=${r.error.message ?? String(r.error)}` : ''),
    silent
      ? '⚠ THE CHILD PRODUCED NO OUTPUT AT ALL — it never spoke, so this is NOT a verdict from the tool: a silent non-zero exit is a signal death (killed) or a failed spawn, never a red check.'
      : null,
    `--- stdout (tail) ---\n${tail(r.stdout)}`,
    `--- stderr (tail) ---\n${tail(r.stderr)}`,
  ].filter(Boolean).join('\n')
}

function check(report, name) {
  const c = report.json?.checks?.find((x) => x.name === name)
  assert.ok(c, `check "${name}" missing from the report: ${diagnose(report)}`)
  return c
}

/** An assembled package in a temp dir (the SELF-CONTAINED form the installer hands the host).
 *  `out` is overridable so the DIAGNOSTIC arm can drive this very assertion with a build that must
 *  fail — the message it produces is the contract (AC1). */
function assemble(out = path.join(tmp('cbp-build-'), 'package')) {
  const r = run(['build', '--out', out])
  assert.equal(r.status, 0, `the repo's own package must assemble: ${diagnose(r)}`)
  return out
}

// ── the DIAGNOSTIC contract (protects every arm below) ──────────────────────────────────────
//
// gap-codebuddy-package-assemble-fails-verify-divergent-mcp. The CI red was `the repo's own package
// must assemble:` with an EMPTY body (2 of 8 samples) — a message that cannot be told apart from
// "the child was killed before it spoke". These two arms pin the three failure classes apart, so the
// next occurrence is self-diagnosing instead of costing another investigation.

test('diagnostics: a build that must fail carries exit + the tool\'s own reason (never an empty colon)', (t) => {
  // `--out` under a REGULAR FILE: the assembler's first mkdir is ENOTDIR. Driven through assemble()
  // itself — the assertion whose message was empty in CI.
  const blocker = path.join(tmp('cbp-enotdir-'), 'not-a-dir')
  fs.writeFileSync(blocker, 'x')
  let message = null
  try {
    assemble(path.join(blocker, 'package'))
  } catch (err) {
    message = err.message
  }
  assert.ok(message, 'a build under a regular file must fail (this arm needs the failure to read its message)')
  t.diagnostic(`assemble() failure message:\n${message}`)
  assert.match(message, /exit=1\b/, message)
  assert.match(message, /signal=none/, message)
  assert.match(message, /stdout=\d+B stderr=0B/, message) // an empty stream is REPORTED, not omitted
  assert.match(message, /ERROR\s+ENOTDIR/, message) // …and the reason survives in the stdout tail

  // The other side of the same contract: a USAGE red writes its reason to stderr, and the message
  // carries that stream. (`--json` is not needed; the refusal happens before the tree is touched.)
  const usage = run(['build', '--out', path.join(tmp('cbp-usage-'), 'package'), '--no-such-flag'])
  assert.equal(usage.status, 2, `an unknown flag must exit 2: ${diagnose(usage)}`)
  const usageMessage = diagnose(usage)
  t.diagnostic(`usage failure message:\n${usageMessage}`)
  assert.match(usageMessage, /exit=2\b/, usageMessage)
  assert.match(usageMessage, /stderr=\d+B/, usageMessage)
  assert.match(usageMessage, /unknown argument: --no-such-flag/, usageMessage) // non-empty stderr, by content

  // The AC's other example, the UNWRITABLE-parent form. Skipped as a READING (not as a pass) under a
  // root runner, where 0555 is not an obstacle — 硬规则 3b: "the permission arm could not be taken"
  // must not render as "it passed".
  const isRoot = typeof process.getuid === 'function' && process.getuid() === 0
  const readOnly = tmp('cbp-readonly-')
  fs.chmodSync(readOnly, 0o555)
  try {
    let eacces = null
    try {
      assemble(path.join(readOnly, 'package'))
    } catch (err) {
      eacces = err.message
    }
    if (isRoot) {
      t.diagnostic('unwritable-parent arm NOT-EVALUATED: this runner is root, so 0555 does not deny the write')
    } else {
      assert.ok(eacces, 'an --out under an unwritable parent must fail')
      t.diagnostic(`unwritable-parent message:\n${eacces}`)
      assert.match(eacces, /exit=1\b/, eacces)
      assert.match(eacces, /EACCES|EPERM/, eacces) // the reason lands in the stdout tail, NAMED
    }
  } finally {
    fs.chmodSync(readOnly, 0o755)
  }
})

test('diagnostics: a child that NEVER SPOKE is named as a non-verdict, not left as an empty message', (t) => {
  // The CI signature, reproduced deterministically: a process killed before it can write anything.
  // (This is the reading the old assertion threw away — `status=null signal=SIGKILL 0B/0B`.)
  const dead = spawnSync(process.execPath, ['-e', 'process.kill(process.pid, "SIGKILL")'], { encoding: 'utf8' })
  assert.equal(dead.status, null, 'a SIGKILLed child has no exit code — status is null (this is the fixture shape)')
  assert.equal(dead.signal, 'SIGKILL', 'the signal is the ONLY thing such a child leaves behind: both streams are empty')
  assert.equal(dead.stdout, '', 'a child killed before it runs writes no stdout')
  assert.equal(dead.stderr, '', 'a child killed before it runs writes no stderr')
  const message = diagnose({ status: dead.status, signal: dead.signal, error: null, stdout: dead.stdout, stderr: dead.stderr })
  t.diagnostic(`silent-death message:\n${message}`)
  assert.match(message, /exit=null signal=SIGKILL stdout=0B stderr=0B/, message)
  assert.match(message, /NEVER SPOKE|NO OUTPUT AT ALL/, message) // 硬规则 3b: its own state, not "failed"
  // and the old shape (`text + ":\n\n\n"`, i.e. nothing after the colon) is what this forbids
  assert.doesNotMatch(message.split('\n')[0], /:\s*$/, message)
})

// ── positive control ─────────────────────────────────────────────────────────────────────

test('verify: the repo package is green and its readings are counts, not booleans', () => {
  const r = run(['verify', '--json'])
  assert.equal(r.status, 0, diagnose(r))
  assert.equal(r.json.verdict, 'passed')
  assert.equal(check(r, 'package.skillsDelivered').detail.includes(`${PORTABLE.length}/${PORTABLE.length}`), true,
    `the delivery arm must carry the declared/declared count, got: ${check(r, 'package.skillsDelivered').detail}`)
  assert.match(check(r, 'package.manifestSkills').detail, /explicit path array of 12/)
  assert.match(check(r, 'package.referencesClosure').detail, /pointer\(s\)/)
  assert.match(check(r, 'package.mcpDeclaration').detail, /same mcpServers\.quay=true/)
})

test('build: assembles a SELF-CONTAINED package that dereferences the symlinks and re-verifies green', () => {
  const out = assemble()
  // The source package's skill entries are symlinks; the assembled one must carry real files.
  const executeDir = path.join(out, 'skills', 'execute')
  assert.ok(fs.existsSync(path.join(executeDir, 'SKILL.md')), 'the assembled package must carry real skill bodies')
  assert.equal(fs.lstatSync(executeDir).isSymbolicLink(), false, 'an assembled package must not ship the source symlinks')
  assert.equal(fs.lstatSync(path.join(out, '.mcp.json')).isSymbolicLink(), false, 'the assembled .mcp.json must be a real file')
  assert.equal(fs.statSync(path.join(out, '..', '..')).isDirectory(), true)

  const verify = run(['verify', '--package', out, '--self-contained', '--json'])
  assert.equal(verify.status, 0, diagnose(verify))
  assert.match(check(verify, 'package.runtimeClosure').detail, /resolve against the package itself/)
  // The manifest is WRITTEN from the declaration, so it cannot disagree with it.
  const manifest = JSON.parse(fs.readFileSync(path.join(out, '.codebuddy-plugin', 'plugin.json'), 'utf8'))
  assert.deepEqual(manifest.skills, PORTABLE.map((n) => `./skills/${n}`))
})

// ── negative arms: the package boundary must be able to say NO ────────────────────────────

test('verify: dropping a delivered skill reds and NAMES it (the AC8 mutation)', () => {
  const out = assemble()
  fs.rmSync(path.join(out, 'skills', 'execute'), { recursive: true, force: true })
  const r = run(['verify', '--package', out, '--self-contained', '--json'])
  assert.equal(r.status, 1, diagnose(r))
  const c = check(r, 'package.skillsDelivered')
  assert.equal(c.state, 'failed')
  assert.match(c.detail, new RegExp(`MISSING: execute\\b`), `the red must name the skill, got: ${c.detail}`)
  assert.match(c.detail, new RegExp(`${PORTABLE.length - 1}/${PORTABLE.length}`))
})

test('verify: a manifest that omits a skill reds even though the tree still carries it', () => {
  const out = assemble()
  const manifestPath = path.join(out, '.codebuddy-plugin', 'plugin.json')
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  manifest.skills = manifest.skills.filter((s) => !s.endsWith('/execute'))
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
  const r = run(['verify', '--package', out, '--self-contained', '--json'])
  assert.equal(r.status, 1, diagnose(r))
  const c = check(r, 'package.manifestSkills')
  assert.equal(c.state, 'failed')
  assert.match(c.detail, /MISSING: execute/)
})

test('verify: a references/ pointer whose file did not travel reds and names the pointer', () => {
  const out = assemble()
  // Put a pointer into a skill body, then remove the file it names: the pointer must be a dead end
  // the checker SEES, not a broken link the agent discovers at run time.
  const target = path.join(out, 'skills', 'init', 'references', 'carried-by-the-package.md')
  const bodyPath = path.join(out, 'skills', 'init', 'SKILL.md')
  const body = fs.readFileSync(bodyPath, 'utf8')
  fs.writeFileSync(target, '# carried\n')
  fs.writeFileSync(bodyPath, `${body}\nRead \`references/carried-by-the-package.md\` when the arm runs.\n`)
  const green = run(['verify', '--package', out, '--self-contained', '--json'])
  assert.equal(green.status, 0, diagnose(green))

  fs.rmSync(target)
  const red = run(['verify', '--package', out, '--self-contained', '--json'])
  assert.equal(red.status, 1, diagnose(red))
  const c = check(red, 'package.referencesClosure')
  assert.equal(c.state, 'failed')
  assert.match(c.detail, /init -> references\/carried-by-the-package\.md/)
})

test('verify: a divergent package-root .mcp.json reds (one MCP declaration, not two)', () => {
  const out = assemble()
  fs.writeFileSync(path.join(out, '.mcp.json'), `${JSON.stringify({ mcpServers: { quay: { type: 'stdio', command: 'node', args: ['~/.local/share/quay/quay.js', 'mcp', '--extra'] } } }, null, 2)}\n`)
  const r = run(['verify', '--package', out, '--self-contained', '--json'])
  assert.equal(r.status, 1, diagnose(r))
  assert.equal(check(r, 'package.mcpDeclaration').state, 'failed')
  assert.match(check(r, 'package.mcpDeclaration').detail, /same mcpServers\.quay=false/)
})

test('--self-contained: the SOURCE package reds because its runtime references resolve only via the sibling plugin root', () => {
  // The source package's bodies are still pre-publish (`.ts`), so they resolve against `plugin/`.
  // An ASSEMBLED package cannot rely on that — the flag is what makes the difference observable.
  const source = run(['verify', '--json'])
  assert.equal(source.status, 0, diagnose(source))
  assert.match(check(source, 'package.runtimeClosure').detail, /2 roots \(package \+ sibling plugin root\)/)
  const strict = run(['verify', '--self-contained', '--json'])
  assert.equal(strict.status, 1, `a source package is not self-contained\n${diagnose(strict)}`)
  assert.equal(check(strict, 'package.runtimeClosure').state, 'failed')
  assert.match(check(strict, 'package.runtimeClosure').detail, /an ASSEMBLED package must carry its own runtime files/)
})

test('build: refuses an --out inside the repo plugin/ tree, and refuses a repo missing a declared skill', () => {
  const inside = path.join(pluginDir, 'codebuddy', 'assembled-should-refuse')
  const bad = run(['build', '--out', inside])
  assert.equal(bad.status, 1, diagnose(bad))
  assert.match(bad.stdout, /must NOT be inside/)
  assert.equal(fs.existsSync(inside), false, 'a refused build must not leave an output tree behind')

  // A fixture repo (copy of the declaration + a skills tree with ONE skill removed) — the builder
  // must fail closed rather than ship a package missing a declared skill.
  const fixture = tmp('cbp-fixture-')
  fs.mkdirSync(path.join(fixture, 'plugin'), { recursive: true })
  fs.copyFileSync(hostsJsonPath, path.join(fixture, 'plugin', 'hosts.json'))
  for (const name of PORTABLE.slice(1)) {
    fs.mkdirSync(path.join(fixture, 'plugin', 'skills', name), { recursive: true })
    fs.writeFileSync(path.join(fixture, 'plugin', 'skills', name, 'SKILL.md'), `---\nname: ${name}\ndescription: fixture\n---\n# ${name}\n`)
  }
  fs.mkdirSync(path.join(fixture, 'plugin', 'codebuddy', '.codebuddy-plugin'), { recursive: true })
  fs.writeFileSync(path.join(fixture, 'plugin', 'codebuddy', 'mcp_config.json'), fs.readFileSync(path.join(pluginDir, 'codebuddy', 'mcp_config.json')))
  fs.writeFileSync(path.join(fixture, 'plugin', 'codebuddy', '.codebuddy-plugin', 'plugin.json'), `${JSON.stringify({ name: 'quay', version: '0.0.0', skills: [] }, null, 2)}\n`)
  const missing = run(['build', '--out', path.join(fixture, 'out'), '--root', fixture])
  assert.equal(missing.status, 1, `a repo missing a declared skill must not build\n${diagnose(missing)}`)
  assert.match(missing.stdout, new RegExp(`declared skill ${PORTABLE[0]}`))
})

// ── the INSTALLER: three-valued, and it writes nothing when told not to ───────────────────

test('installer --dry-run prints the declared set and every command, and writes NOTHING', () => {
  const home = tmp('cbp-dry-home-')
  const configDir = path.join(home, '.codebuddy')
  const r = runSh(['--dry-run', '--home', home, '--config-dir', configDir])
  assert.equal(r.status, 0, diagnose(r))
  assert.match(r.stdout, new RegExp(`declared portable skills \\(${PORTABLE.length}\\)`))
  // The install entry is the MARKETPLACE one (gap-codebuddy-skill-release-channel, AC2): `plugin add
  // <dir>` auto-creates a `quay@local-<hash>` id that no channel switch can name, while
  // `marketplace add -n <name>` + `install quay@<name>` gives the install a STABLE identity.
  assert.match(r.stdout, /would run: .*plugin marketplace add .* -n quay/)
  assert.match(r.stdout, /would run: .*plugin install -s user quay@quay/)
  assert.match(r.stdout, /would read: .*plugins\/cache/)
  assert.equal(fs.existsSync(configDir), false, '--dry-run must not create the config dir')
})

test('installer: an ABSENT host CLI is not-evaluated (exit 3), never a pass and never a package defect', () => {
  const home = tmp('cbp-nocli-home-')
  const r = runSh(['--verify', '--home', home, '--config-dir', path.join(home, '.codebuddy'), '--codebuddy', path.join(home, 'no-such-codebuddy')])
  assert.equal(r.status, 3, diagnose(r))
  assert.match(r.stdout, /is not on PATH/)
  // The package's own verify still ran (it needs no host) and is green — the exit 3 is about the
  // MISSING READING, not about the package.
  assert.match(r.stdout, /PASS: source package verify/)
})

test('installer: an install tree missing a declared skill reds (against the host\'s own directory)', () => {
  const home = tmp('cbp-tree-home-')
  const configDir = path.join(home, '.codebuddy')
  // A synthetic install tree in the shape the host writes (plugins/cache/<mkt>/quay/<ver>/skills/…)
  // with ONE declared skill absent — the reading the installer must take without a live host.
  const cache = path.join(configDir, 'plugins', 'cache', 'local-fixture', 'quay', '0.0.0')
  for (const name of PORTABLE.slice(1)) {
    fs.mkdirSync(path.join(cache, 'skills', name), { recursive: true })
    fs.writeFileSync(path.join(cache, 'skills', name, 'SKILL.md'), `---\nname: ${name}\ndescription: fixture\n---\n# ${name}\n`)
  }
  const r = runSh(['--verify', '--home', home, '--config-dir', configDir, '--codebuddy', path.join(home, 'no-such-codebuddy')])
  // The list arm is skipped (no CLI) but the TREE arm still reads what is on disk — and a PRESENT
  // tree missing a declared skill is a real defect, so the verdict is exit 1 even though another
  // arm could not be taken (a failure outranks not-evaluated; hard rule 3b forbids the reverse).
  assert.equal(r.status, 1, diagnose(r))
  assert.match(r.stdout, /SKIP: codebuddy plugin list/)
  assert.match(r.stdout, new RegExp(`${PORTABLE.length - 1}/${PORTABLE.length} declared skills present — MISSING: ${PORTABLE[0]}`))
})

test('installer: an ABSENT install tree (no cache dir at all) is not-evaluated, never "0/12 delivered"', () => {
  // The three-valued half of the arm above: "there is no install to read" must not be reported as
  // "an install is missing every skill". Same command, one difference — the cache dir does not exist.
  const home = tmp('cbp-notree-home-')
  const r = runSh(['--verify', '--home', home, '--config-dir', path.join(home, '.codebuddy'), '--codebuddy', path.join(home, 'no-such-codebuddy')])
  assert.equal(r.status, 3, diagnose(r))
  assert.match(r.stdout, /does not exist — there is no install to read/)
  assert.doesNotMatch(r.stdout, /0\/12 declared skills present/)
})

// ── the MARKETPLACE channel + the INSTALLED-package arm (gap-codebuddy-skill-release-channel) ────

const channel = path.join(pluginDir, 'scripts', 'codebuddy-plugin-channel.sh')

function runChannel(args, opts = {}) {
  const r = spawnSync('bash', [channel, ...args], { encoding: 'utf8', timeout: 300_000, ...opts })
  return { status: r.status, signal: r.signal, error: r.error ?? null, stdout: r.stdout, stderr: r.stderr }
}

/** A fake CodeBuddy CLI: only `plugin list` is needed (that is the channel's whole input). */
function fakeCodebuddy(binDir, listText) {
  fs.mkdirSync(binDir, { recursive: true })
  const cli = path.join(binDir, 'codebuddy')
  fs.writeFileSync(cli, `#!/bin/sh\nif [ "$1" = "--version" ]; then echo "2.191.3"; exit 0; fi\nif [ "$1" = "plugin" ] && [ "$2" = "list" ]; then cat "${listText}"; exit 0; fi\nexit 0\n`)
  fs.chmodSync(cli, 0o755)
  return cli
}

function pluginList(rows) {
  const body = ['Installed plugins:', '']
  for (const r of rows) body.push(`  > ${r.id}`, `    Version: ${r.version}`, '    Scope: user', `    Status: ${r.status}`, '')
  return `${body.join('\n')}\n`
}

test('channel --status: the five readings, from the host\'s OWN row set (never the exit code)', () => {
  const cases = [
    { name: 'none', rows: [], channel: 'none', exit: 0 },
    { name: 'release', rows: [{ id: 'quay@quay', version: '0.38.0', status: 'enabled' }], channel: 'release', exit: 0 },
    { name: 'dev', rows: [{ id: 'quay@quay-dev', version: '0.38.0-dev', status: 'enabled' }], channel: 'dev', exit: 0 },
    {
      name: 'ambiguous',
      rows: [
        { id: 'quay@quay', version: '0.38.0', status: 'enabled' },
        { id: 'quay@quay-dev', version: '0.38.0-dev', status: 'enabled' },
      ],
      channel: 'ambiguous',
      exit: 1,
    },
    {
      name: 'one-enabled-one-disabled is NOT ambiguous',
      rows: [
        { id: 'quay@quay', version: '0.38.0', status: 'enabled' },
        { id: 'quay@quay-dev', version: '0.38.0-dev', status: 'disabled' },
      ],
      channel: 'release',
      exit: 0,
    },
  ]
  for (const arm of cases) {
    const home = tmp(`cbp-ch-${arm.name.replace(/\W+/g, '-')}-`)
    const configDir = path.join(home, '.codebuddy')
    const listFile = path.join(home, 'list.txt')
    fs.writeFileSync(listFile, pluginList(arm.rows))
    fakeCodebuddy(path.join(home, 'bin'), listFile)
    const r = runChannel(['--status', '--json', '--home', home, '--config-dir', configDir], { env: { ...process.env, PATH: `${path.join(home, 'bin')}:${process.env.PATH}` } })
    assert.equal(r.status, arm.exit, `${arm.name}: ${diagnose(r)}`)
    const report = JSON.parse(r.stdout)
    assert.equal(report.channel, arm.channel, `${arm.name}: ${diagnose(r)}`)
  }

  // not-evaluated: no CLI at all — ⛔ never folded into `none`. (An explicit path with a separator is
  // resolved by existence, so this needs no PATH surgery — and PATH surgery would break `bash` too.)
  const home = tmp('cbp-ch-nocli-')
  const r = runChannel(['--status', '--json', '--home', home, '--config-dir', path.join(home, '.codebuddy'), '--codebuddy', path.join(home, 'no-such-codebuddy')])
  assert.equal(r.status, 3, diagnose(r))
  assert.equal(JSON.parse(r.stdout).channel, 'not-evaluated')
})

test('build: the tracked marketplace declaration travels, and --marketplace renames it (the channel identity)', () => {
  const tracked = JSON.parse(fs.readFileSync(path.join(pluginDir, 'codebuddy', '.codebuddy-plugin', 'marketplace.json'), 'utf8'))
  assert.equal(tracked.name, 'quay', 'the RELEASE channel is the tracked declaration')
  assert.deepEqual(tracked.plugins.map((p) => p.name), ['quay'])
  assert.equal(tracked.plugins[0].source.path, '.')

  const plain = assemble()
  const copied = JSON.parse(fs.readFileSync(path.join(plain, '.codebuddy-plugin', 'marketplace.json'), 'utf8'))
  assert.equal(copied.name, 'quay', 'without --marketplace the assembled package keeps the tracked name')

  // ⛔ MEASURED (2026-12-16, 2.191.3): the CLI keys a registered marketplace by its MANIFEST name, not
  // by the `-n` alias — two directory marketplaces whose manifests both say `name: "quay"` collapse
  // into ONE listed marketplace and the second `plugin install quay@<alias>` fails with
  // `✘ Marketplace '<alias>' is not ready`. So the dev channel's package must DECLARE its own name.
  const out = path.join(tmp('cbp-mkt-'), 'package')
  const built = run(['build', '--out', out, '--marketplace', 'quay-dev', '--json'])
  assert.equal(built.status, 0, diagnose(built))
  const dev = JSON.parse(fs.readFileSync(path.join(out, '.codebuddy-plugin', 'marketplace.json'), 'utf8'))
  assert.equal(dev.name, 'quay-dev')
  assert.deepEqual(dev.plugins, copied.plugins, 'only the marketplace NAME moves — the plugin entry is the declaration')
})

test('installer --verify: the INSTALLED package is judged self-contained (the closures AC3 names)', () => {
  const home = tmp('cbp-installed-home-')
  const configDir = path.join(home, '.codebuddy')
  // The host's OWN record, in the shape measured on 2.191.3 — the installer must read the directory
  // it names rather than guess the cache layout.
  const installPath = path.join(configDir, 'plugins', 'cache', 'quay', 'quay', '0.0.0')
  fs.mkdirSync(path.dirname(installPath), { recursive: true })
  fs.cpSync(assemble(), installPath, { recursive: true })
  fs.writeFileSync(path.join(configDir, 'plugins', 'installed_plugins.json'), `${JSON.stringify({
    version: 2,
    plugins: { 'quay@quay': [{ scope: 'user', installPath, version: '0.0.0' }] },
  }, null, 2)}\n`)

  const r = runSh(['--verify', '--home', home, '--config-dir', configDir, '--codebuddy', path.join(home, 'no-such-codebuddy')])
  const installedLine = r.stdout.split('\n').find((l) => l.includes('installed package'))
  assert.ok(installedLine, `the installed-package arm must be reported: ${diagnose(r)}`)
  assert.match(installedLine, /^PASS: installed package/, `${installedLine}\n${diagnose(r)}`)
  assert.match(installedLine, /resolve against the package itself/, `the runtime closure must be read from the INSTALLED tree\n${diagnose(r)}`)
  assert.match(installedLine, /references\/ pointer\(s\)/, `the references/ closure must be read from the INSTALLED tree\n${diagnose(r)}`)

  // Negative arm: the same tree, one skill removed ⇒ the installed-package arm reds.
  fs.rmSync(path.join(installPath, 'skills', PORTABLE[0]), { recursive: true, force: true })
  const red = runSh(['--verify', '--home', home, '--config-dir', configDir, '--codebuddy', path.join(home, 'no-such-codebuddy')])
  const redLine = red.stdout.split('\n').find((l) => l.includes('installed package'))
  assert.match(redLine, /^FAIL: installed package/, `${redLine}\n${diagnose(red)}`)
  assert.match(redLine, new RegExp(`MISSING: ${PORTABLE[0]}\\b`), `${redLine}\n${diagnose(red)}`)
  assert.equal(red.status, 1, diagnose(red))
})

test('installer --verify: the MCP row arm is three-valued (absent ⇒ not-evaluated, --mcp makes it a red)', () => {
  const home = tmp('cbp-mcprow-home-')
  const configDir = path.join(home, '.codebuddy')
  // An existing row that points nowhere is a FAIL — never "not evaluated".
  fs.mkdirSync(configDir, { recursive: true })
  fs.writeFileSync(path.join(configDir, '.mcp.json'), `${JSON.stringify({ mcpServers: { quay: { type: 'stdio', command: 'node', args: ['/nonexistent/quay.js', 'mcp'] } } }, null, 2)}\n`)
  const broken = runSh(['--verify', '--home', home, '--config-dir', configDir, '--codebuddy', path.join(home, 'no-such-codebuddy')])
  const brokenLine = broken.stdout.split('\n').find((l) => l.startsWith('FAIL: MCP row'))
  assert.match(brokenLine, /does not resolve/, `${brokenLine}\n${diagnose(broken)}`)

  // No quay row at all: not a defect on its own, but a FAILURE once `--mcp` says this install owns it.
  fs.writeFileSync(path.join(configDir, '.mcp.json'), `${JSON.stringify({ mcpServers: { 'foreign-entry': { command: 'node', args: ['/x'] } } }, null, 2)}\n`)
  const silent = runSh(['--verify', '--home', home, '--config-dir', configDir, '--codebuddy', path.join(home, 'no-such-codebuddy')])
  assert.match(silent.stdout.split('\n').find((l) => l.includes('MCP row')), /^SKIP:/, diagnose(silent))
  const required = runSh(['--verify', '--mcp', '--home', home, '--config-dir', configDir, '--codebuddy', path.join(home, 'no-such-codebuddy')])
  assert.match(required.stdout.split('\n').find((l) => l.startsWith('FAIL: MCP row')), /although --mcp was requested/, diagnose(required))
})

test('installer: a package install leaves the user-level .mcp.json BYTE-IDENTICAL (the AC6 coexistence arm)', () => {
  const home = tmp('cbp-coexist-home-')
  const configDir = path.join(home, '.codebuddy')
  fs.mkdirSync(configDir, { recursive: true })
  // A pre-existing registration whose OTHER members the installer must not touch. The bytes are what
  // AC6 promises stay unchanged — not "an entry with the same name is still there".
  const before = `${JSON.stringify({
    mcpServers: {
      'foreign-entry': { type: 'stdio', command: 'node', args: ['/tmp/foreign.mjs', '--serve'] },
      quay: { type: 'stdio', command: 'node', args: ['~/.local/share/quay/quay.js', 'mcp'] },
    },
  }, null, 2)}\n`
  fs.writeFileSync(path.join(configDir, '.mcp.json'), before)

  // A fake host CLI that ACCEPTS the marketplace + install verbs (the installer judges their OUTPUT,
  // so the fake prints the measured success lines) and lists the plugin afterwards.
  const bin = path.join(home, 'bin')
  fs.mkdirSync(bin, { recursive: true })
  const cli = path.join(bin, 'codebuddy')
  fs.writeFileSync(cli, [
    '#!/bin/sh',
    'if [ "$1" = "--version" ]; then echo "2.191.3"; exit 0; fi',
    'if [ "$1" = "plugin" ] && [ "$2" = "validate" ]; then echo "valid"; exit 0; fi',
    'if [ "$1" = "plugin" ] && [ "$2" = "marketplace" ]; then echo "✔ Marketplace quoted added successfully"; exit 0; fi',
    'if [ "$1" = "plugin" ] && [ "$2" = "install" ]; then echo "✔ Successfully installed plugin: quay@quay."; exit 0; fi',
    'if [ "$1" = "plugin" ] && [ "$2" = "list" ]; then printf "%s\\n" "Installed plugins:" "" "  > quay@quay" "    Version: 0.0.0" "    Scope: user" "    Status: enabled"; exit 0; fi',
    'exit 0',
  ].join('\n'))
  fs.chmodSync(cli, 0o755)

  const r = runSh(['--home', home, '--config-dir', configDir, '--codebuddy', cli])
  assert.match(r.stdout, /plugin install -s user quay@quay/, diagnose(r))
  assert.equal(fs.readFileSync(path.join(configDir, '.mcp.json'), 'utf8'), before,
    `the package install must not rewrite the user-level MCP config — AC6 is a BYTE promise\n${diagnose(r)}`)
})
