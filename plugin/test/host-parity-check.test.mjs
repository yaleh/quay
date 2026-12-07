// @test-group engine
// plugin/test/host-parity-check.test.mjs — gap-host-contract-doctor-parity-p0 (AC2 + AC4).
//
// What this file judges: the REPO-side parity checker enumerates failures per check, by NAME
// and by COUNT — never as a single boolean — and each declared surface turns the right cell red.
//
//   • A repo that ships every declared surface is green (exit 0) — the positive control.
//   • A host package that forgets a portable skill is red AND names the missing skills plus
//     the "delivered/declared" count (the P0 baseline red reproduced: agy 1/12).
//   • A portable skill with no `## Host mapping` (or one that omits a host) is red and names
//     the offending skills.
//   • A skill body over agy's 24 KB loader limit is red and carries the byte count.
//   • An unreadable/corrupt hosts.json is `not-evaluated` + exit 3, never a green.
//   • Every arm is restored afterwards (the recovery arm), so no assertion passes by being
//     constant in the wrong direction.
//
// ⛔ NOT here: the live repo's current red/green mix. That reading belongs in the task's
//    Evidence; pinning it here would make the successor task (which flips those reds) edit
//    this file for no reason. The one live-repo test below asserts the ENUMERATION CONTRACT,
//    which is what this file is responsible for.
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
const parityCheck = path.join(pluginDir, 'scripts', 'host-parity-check.ts')
const hostsJsonPath = path.join(pluginDir, 'hosts.json')
const hostsJson = JSON.parse(fs.readFileSync(hostsJsonPath, 'utf8'))

const PORTABLE = hostsJson.portableSkills.map((s) => s.name)
const HOST_ONLY = Object.keys(hostsJson.hostOnlySkills)
// ⛔ The agy package carries the CANONICAL skill names, NOT the Codex `packageName` rename: agy's
// strict validator rejects a packaged skill whose folder name differs from its SKILL.md `name:`
// (measured 2026-12-07 on 1.5.25 — packaging init as `quay-init` fails with a mismatch warning).
// `packageName` is Codex-only and is exercised by the Codex package builder's own tests.

const CREATED_TEMP_DIRS = []
function tmp(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  CREATED_TEMP_DIRS.push(dir)
  return dir
}
after(() => {
  for (const dir of CREATED_TEMP_DIRS) fs.rmSync(dir, { recursive: true, force: true })
})

function writeFile(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content)
}
const writeJson = (file, value) => writeFile(file, `${JSON.stringify(value, null, 2)}\n`)
const skillBody = (name, extra = '') =>
  `# ${name}\n\n## Host mapping\n\n| invoke | Claude Code | Codex | agy |\n|---|---|---|---|\n| \`/${name}\` | \`/${name}\` | \`$${name}\` | \`/${name}\` |\n\n${extra}`

/**
 * A throwaway repo that ships every declared host surface. Each test bends exactly one input,
 * so a red names its own cause.
 */
function makeRepo() {
  const root = tmp('host-parity-')
  const at = (...p) => path.join(root, ...p)

  // The declaration under judgment — copied verbatim, never re-authored here. There is exactly
  // ONE: plugin/hosts.json carries both the portable and host-only (excluded) skill sets, so the
  // old second source (plugin/codex-skills.json) is not part of this fixture at all.
  fs.mkdirSync(at('plugin'), { recursive: true })
  fs.copyFileSync(hostsJsonPath, at('plugin', 'hosts.json'))

  // Canonical skill sources.
  for (const name of PORTABLE) writeFile(at('plugin', 'skills', name, 'SKILL.md'), skillBody(name))
  for (const name of HOST_ONLY) writeFile(at('plugin', 'skills', name, 'SKILL.md'), `# ${name}\n\nClaude Code only.\n`)

  // Claude package.
  writeJson(at('plugin', '.claude-plugin', 'plugin.json'), { name: 'quay', version: '0.0.0' })
  writeJson(at('plugin', '.mcp.json'), { mcpServers: { quay: { command: 'node', args: ['vendor/quay/dist/quay.js', 'mcp'] } } })

  // Codex package.
  writeJson(at('.codex-plugin', 'plugin.json'), { name: 'quay', version: '0.0.0', skills: './skills/' })
  writeJson(at('.codex-plugin', '.mcp.json'), { mcpServers: {} })

  // agy package — carries every portable skill under its PACKAGE name.
  writeJson(at('plugin', 'agy', 'plugin.json'), { name: 'quay' })
  writeJson(at('plugin', 'agy', 'mcp_config.json'), { mcpServers: {} })
  for (const name of PORTABLE) fs.mkdirSync(at('plugin', 'agy', 'skills', name), { recursive: true })

  // Core (must carry no agy/antigravity branch).
  writeFile(at('packages', 'quay', 'src', 'index.ts'), 'export const core = 1\n')
  writeFile(at('packages', 'quay-native', 'src', 'index.ts'), 'export const native = 1\n')

  // Docs the declaration names.
  writeFile(at('AGENTS.md'), '# AGENTS\n\nCodex and agy both drive quay.\n')
  writeFile(at('CLAUDE.md'), '# CLAUDE\n')

  // Verify entry points named by hosts.json.
  for (const p of ['plugin/scripts/host-doctor.ts', 'plugin/scripts/codex-stage1-selfcheck.sh', 'plugin/scripts/agy-stage1-selfcheck.sh']) {
    writeFile(at(...p.split('/')), '\n')
  }

  return { root, at }
}

function runParity(root) {
  const r = spawnSync(process.execPath, ['--experimental-strip-types', parityCheck, '--json', '--root', root], {
    encoding: 'utf8',
    timeout: 120_000,
  })
  let json = null
  try {
    json = JSON.parse(r.stdout)
  } catch {
    json = null
  }
  return { status: r.status, json, stdout: r.stdout, stderr: r.stderr }
}

function check(report, name) {
  const c = report.json?.checks?.find((x) => x.name === name)
  assert.ok(c, `check "${name}" missing from the report:\n${report.stdout}\n${report.stderr}`)
  return c
}

// ── positive control ─────────────────────────────────────────────────────────────────────

test('host-parity-check: a repo shipping every declared surface is green (exit 0)', () => {
  const repo = makeRepo()
  const report = runParity(repo.root)

  const red = (report.json?.checks || []).filter((c) => c.state !== 'passed')
  assert.deepEqual(red, [], `expected every check green:\n${report.stdout}`)
  assert.equal(report.json.verdict, 'compatible')
  assert.equal(report.status, 0)
})

// ── delivery arms (the P0 baseline red: agy 1/12) ───────────────────────────────────────

test('host-parity-check: an agy package missing 11 of 12 skills is red and names the count + skills', () => {
  const repo = makeRepo()
  // Keep exactly ONE portable skill — the measured P0 baseline shape.
  for (const name of PORTABLE.slice(1)) fs.rmSync(repo.at('plugin', 'agy', 'skills', name), { recursive: true, force: true })

  const report = runParity(repo.root)
  const c = check(report, 'agy.skillsDelivered')
  assert.equal(c.state, 'failed')
  assert.match(c.detail, /\b1\/12\b/, 'the detail must carry the delivered/declared count')
  for (const name of PORTABLE.slice(1)) assert.ok(c.detail.includes(name), `detail must name ${name}`)
  assert.equal(report.status, 1)

  // Recovery arm: restore the package, the same check flips green.
  for (const name of PORTABLE.slice(1)) fs.mkdirSync(repo.at('plugin', 'agy', 'skills', name), { recursive: true })
  const restored = runParity(repo.root)
  assert.equal(check(restored, 'agy.skillsDelivered').state, 'passed')
  assert.equal(restored.status, 0)
})

test('host-parity-check: a canonical SKILL.md missing from plugin/skills is red and names it', () => {
  const repo = makeRepo()
  fs.rmSync(repo.at('plugin', 'skills', 'drivers'), { recursive: true, force: true })

  const report = runParity(repo.root)
  const c = check(report, 'skills.canonicalSource')
  assert.equal(c.state, 'failed')
  assert.match(c.detail, /drivers/)
  assert.match(c.detail, /\b11\/12\b/)
})

// ── Host mapping arms ───────────────────────────────────────────────────────────────────

test('host-parity-check: a portable skill with no ## Host mapping is red and is named', () => {
  const repo = makeRepo()
  writeFile(repo.at('plugin', 'skills', 'drivers', 'SKILL.md'), '# drivers\n\nno mapping here\n')

  const report = runParity(repo.root)
  const c = check(report, 'skills.hostMappingCoversAllHosts')
  assert.equal(c.state, 'failed')
  assert.match(c.detail, /\b1\/12\b/, 'the detail must carry the failing/declared count')
  assert.match(c.detail, /drivers \(no "## Host mapping" heading\)/)
})

test('host-parity-check: a Host mapping that omits one host is red and names the omitted host', () => {
  const repo = makeRepo()
  writeFile(
    repo.at('plugin', 'skills', 'init', 'SKILL.md'),
    '# init\n\n## Host mapping\n\n| invoke | Claude Code | Codex |\n|---|---|---|\n| `/init` | `/init` | `$init` |\n'
  )

  const report = runParity(repo.root)
  const c = check(report, 'skills.hostMappingCoversAllHosts')
  assert.equal(c.state, 'failed')
  assert.match(c.detail, /init \(mapping omits agy\)/)
})

// ── agy 24 KB loader limit ─────────────────────────────────────────────────────────────

test("host-parity-check: a skill body over agy's 24000 B limit is red and carries its byte count", () => {
  const repo = makeRepo()
  const oversized = 36_227
  writeFile(repo.at('plugin', 'skills', 'init', 'SKILL.md'), `${skillBody('init')}\n${'x'.repeat(oversized)}\n`)

  const report = runParity(repo.root)
  const c = check(report, 'agy.skillBodyLimit')
  assert.equal(c.state, 'failed')
  assert.match(c.detail, /init\(\d+\)/, 'the detail must name the skill and its measured size')
  const bytes = Number(c.detail.match(/init\((\d+)\)/)[1])
  assert.ok(bytes > 24000, `reported size ${bytes} must exceed the 24000 B limit`)
})

// ── not-evaluated (hard rule 3b) ───────────────────────────────────────────────────────

test('host-parity-check: an unreadable/corrupt hosts.json is not-evaluated (exit 3), never green', () => {
  const repo = makeRepo()
  writeFile(repo.at('plugin', 'hosts.json'), '{ not json at all')

  const report = runParity(repo.root)
  assert.ok(report.json, `the checker must still emit a report:\n${report.stdout}\n${report.stderr}`)
  const c = check(report, 'hostsJson.readable')
  assert.equal(c.state, 'not-evaluated')
  assert.equal(report.json.verdict, 'not-evaluated')
  assert.equal(report.status, 3)
})

// ── the wiring contract (gap-host-verification-parity AC1) ─────────────────────────────
// The checker existing is not the same claim as the checker RUNNING. This parses the static-check
// registry the scoped runner itself parses (never a hand-listed copy) and asserts the entry is at
// the `always` tier, i.e. present in the selection for ANY task delta — so a silent removal or a
// demotion to `change` reds here instead of leaving "每轮运行" to be believed from a commit message.

test('the static gate runs host-parity-check every round: `always` tier, selected for any task delta', async () => {
  const { parseStaticCheckRegistry, selectStaticChecksForTouches } = await import('../scripts/select-static-checks-for-touches.ts');
  const registrySrc = fs.readFileSync(path.join(pluginDir, 'scripts', 'runner-static-gate.ts'), 'utf8');
  const registry = parseStaticCheckRegistry(registrySrc);
  const entry = registry.find((c) => c.name === 'host-parity-check');
  assert.ok(entry, 'host-parity-check must be a registered run_checker entry in runner-static-gate.ts');
  assert.equal(entry.tier, 'always', `host-parity-check must run in every scoped gate, got tier=${JSON.stringify(entry.tier)}`);
  assert.match(entry.commandLine, /host-parity-check\.ts/, 'the registered command must invoke the checker');

  const selection = selectStaticChecksForTouches(['tasks/some-unrelated-task.md'], registry);
  assert.ok(
    selection.selected.some((c) => c.name === 'host-parity-check'),
    `an unrelated task delta must still select host-parity-check (deferred: ${JSON.stringify(selection.deferred.filter((d) => /host-parity/.test(d)))}）`,
  );
});

// ── the enumeration contract on the live repo ──────────────────────────────────────────

test('host-parity-check: the live repo report is a per-check enumeration, not a single boolean', () => {
  const report = runParity(repoRoot)
  assert.ok(report.json, `expected JSON on stdout:\n${report.stdout}\n${report.stderr}`)
  assert.ok(Array.isArray(report.json.checks) && report.json.checks.length > 0, 'checks must be a non-empty array')

  const VALID = new Set(['passed', 'failed', 'not-evaluated'])
  for (const c of report.json.checks) {
    assert.equal(typeof c.name, 'string')
    assert.ok(c.name.length > 0, `a check has an empty name: ${JSON.stringify(c)}`)
    assert.ok(VALID.has(c.state), `${c.name}: state ${JSON.stringify(c.state)} is outside the three-valued vocabulary`)
    assert.equal(typeof c.detail, 'string')
    assert.ok(c.detail.length > 0, `${c.name}: an empty detail is a reading that was never taken`)
  }

  // The exit code is derived from the checks, and it is always one of the three contract values.
  const failed = report.json.checks.some((c) => c.state === 'failed')
  const notEval = report.json.checks.some((c) => c.state === 'not-evaluated')
  assert.equal(report.status, failed ? 1 : notEval ? 3 : 0)
  assert.ok([0, 1, 3].includes(report.status), `exit ${report.status} is outside {0,1,3}`)
})
