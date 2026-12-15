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
  return { status: r.status, json, stdout: r.stdout, stderr: r.stderr }
}

function runSh(args, opts = {}) {
  const r = spawnSync('bash', [installer, ...args], { encoding: 'utf8', timeout: 300_000, ...opts })
  return { status: r.status, stdout: r.stdout, stderr: r.stderr }
}

function check(report, name) {
  const c = report.json?.checks?.find((x) => x.name === name)
  assert.ok(c, `check "${name}" missing from the report:\n${report.stdout}\n${report.stderr}`)
  return c
}

/** An assembled package in a temp dir (the SELF-CONTAINED form the installer hands the host). */
function assemble() {
  const out = path.join(tmp('cbp-build-'), 'package')
  const r = run(['build', '--out', out])
  assert.equal(r.status, 0, `the repo's own package must assemble:\n${r.stdout}\n${r.stderr}`)
  return out
}

// ── positive control ─────────────────────────────────────────────────────────────────────

test('verify: the repo package is green and its readings are counts, not booleans', () => {
  const r = run(['verify', '--json'])
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`)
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
  assert.equal(verify.status, 0, `${verify.stdout}\n${verify.stderr}`)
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
  assert.equal(r.status, 1)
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
  assert.equal(r.status, 1)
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
  assert.equal(green.status, 0, `${green.stdout}\n${green.stderr}`)

  fs.rmSync(target)
  const red = run(['verify', '--package', out, '--self-contained', '--json'])
  assert.equal(red.status, 1)
  const c = check(red, 'package.referencesClosure')
  assert.equal(c.state, 'failed')
  assert.match(c.detail, /init -> references\/carried-by-the-package\.md/)
})

test('verify: a divergent package-root .mcp.json reds (one MCP declaration, not two)', () => {
  const out = assemble()
  fs.writeFileSync(path.join(out, '.mcp.json'), `${JSON.stringify({ mcpServers: { quay: { type: 'stdio', command: 'node', args: ['~/.local/share/quay/quay.js', 'mcp', '--extra'] } } }, null, 2)}\n`)
  const r = run(['verify', '--package', out, '--self-contained', '--json'])
  assert.equal(r.status, 1)
  assert.equal(check(r, 'package.mcpDeclaration').state, 'failed')
  assert.match(check(r, 'package.mcpDeclaration').detail, /same mcpServers\.quay=false/)
})

test('--self-contained: the SOURCE package reds because its runtime references resolve only via the sibling plugin root', () => {
  // The source package's bodies are still pre-publish (`.ts`), so they resolve against `plugin/`.
  // An ASSEMBLED package cannot rely on that — the flag is what makes the difference observable.
  const source = run(['verify', '--json'])
  assert.equal(source.status, 0)
  assert.match(check(source, 'package.runtimeClosure').detail, /2 roots \(package \+ sibling plugin root\)/)
  const strict = run(['verify', '--self-contained', '--json'])
  assert.equal(strict.status, 1, `a source package is not self-contained:\n${strict.stdout}`)
  assert.equal(check(strict, 'package.runtimeClosure').state, 'failed')
  assert.match(check(strict, 'package.runtimeClosure').detail, /an ASSEMBLED package must carry its own runtime files/)
})

test('build: refuses an --out inside the repo plugin/ tree, and refuses a repo missing a declared skill', () => {
  const inside = path.join(pluginDir, 'codebuddy', 'assembled-should-refuse')
  const bad = run(['build', '--out', inside])
  assert.equal(bad.status, 1)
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
  assert.equal(missing.status, 1, `a repo missing a declared skill must not build:\n${missing.stdout}`)
  assert.match(missing.stdout, new RegExp(`declared skill ${PORTABLE[0]}`))
})

// ── the INSTALLER: three-valued, and it writes nothing when told not to ───────────────────

test('installer --dry-run prints the declared set and every command, and writes NOTHING', () => {
  const home = tmp('cbp-dry-home-')
  const configDir = path.join(home, '.codebuddy')
  const r = runSh(['--dry-run', '--home', home, '--config-dir', configDir])
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`)
  assert.match(r.stdout, new RegExp(`declared portable skills \\(${PORTABLE.length}\\)`))
  assert.match(r.stdout, /would run: .*plugin add -s user --yes/)
  assert.match(r.stdout, /would read: .*plugins\/cache/)
  assert.equal(fs.existsSync(configDir), false, '--dry-run must not create the config dir')
})

test('installer: an ABSENT host CLI is not-evaluated (exit 3), never a pass and never a package defect', () => {
  const home = tmp('cbp-nocli-home-')
  const r = runSh(['--verify', '--home', home, '--config-dir', path.join(home, '.codebuddy'), '--codebuddy', path.join(home, 'no-such-codebuddy')])
  assert.equal(r.status, 3, `${r.stdout}\n${r.stderr}`)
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
  assert.equal(r.status, 1, `${r.stdout}\n${r.stderr}`)
  assert.match(r.stdout, /SKIP: codebuddy plugin list/)
  assert.match(r.stdout, new RegExp(`${PORTABLE.length - 1}/${PORTABLE.length} declared skills present — MISSING: ${PORTABLE[0]}`))
})

test('installer: an ABSENT install tree (no cache dir at all) is not-evaluated, never "0/12 delivered"', () => {
  // The three-valued half of the arm above: "there is no install to read" must not be reported as
  // "an install is missing every skill". Same command, one difference — the cache dir does not exist.
  const home = tmp('cbp-notree-home-')
  const r = runSh(['--verify', '--home', home, '--config-dir', path.join(home, '.codebuddy'), '--codebuddy', path.join(home, 'no-such-codebuddy')])
  assert.equal(r.status, 3, `${r.stdout}\n${r.stderr}`)
  assert.match(r.stdout, /does not exist — there is no install to read/)
  assert.doesNotMatch(r.stdout, /0\/12 declared skills present/)
})
