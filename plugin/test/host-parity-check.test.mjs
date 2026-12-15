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
// The supported-hosts pointer arm (gap-host-docs-supported-hosts-pointer): ONE guide, three
// carrier docs. The path is the predicate — a carrier that merely says "see the docs" does not
// name the file and must not count.
const GUIDE = 'docs/references/host-onboarding-new-coding-agent.md'
const POINTER_CARRIERS = ['README.md', 'plugin/README.md', 'plugin/skills/init/references/host-install.md']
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

/**
 * The fixture's stand-in for `plugin/scripts/start-drivers.ts`. It answers `--print-cli` because
 * `host-parity-check`'s `cli.startDrivers*` arms run the script's OWN readout
 * (tasks/gap-skill-cli-fallback-hardcodes-author-repo-layout AC9) — an existence check over a
 * document is what let both gates report PASS while `/drivers` could not run. A stub that printed
 * nothing would make that arm `not-evaluated`, which is a different fact from "the CLI resolves to
 * a file that is not there".
 */
const START_DRIVERS_STUB =
  '\nif (process.argv.includes("--print-cli")) {\n' +
  '  process.stdout.write(JSON.stringify({ state: "resolved", entry: new URL(import.meta.url).pathname, entryExists: true }) + "\\n")\n' +
  '}\nexport const fixture = 1\n'

const skillBody = (name, extra = '') =>
  `# ${name}\n\n## Host mapping\n\n| invoke | Claude Code | Codex | agy | CodeBuddy |\n|---|---|---|---|---|\n| \`/${name}\` | \`/${name}\` | \`$${name}\` | \`/${name}\` | \`/${name}\` |\n\n${extra}`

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

  // Canonical skill sources. `drivers` names ONE plugin runtime tool, so the two package-delivery
  // closure arms have a real derivation to take (a body with no reference would leave them
  // not-evaluated, i.e. untested).
  for (const name of PORTABLE) writeFile(at('plugin', 'skills', name, 'SKILL.md'), skillBody(name))
  writeFile(
    at('plugin', 'skills', 'drivers', 'SKILL.md'),
    skillBody('drivers', 'Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/start-drivers.ts"`.\n'),
  )
  writeFile(at('plugin', 'scripts', 'start-drivers.ts'), START_DRIVERS_STUB)
  for (const name of HOST_ONLY) writeFile(at('plugin', 'skills', name, 'SKILL.md'), `# ${name}\n\nClaude Code only.\n`)

  // Claude package.
  writeJson(at('plugin', '.claude-plugin', 'plugin.json'), { name: 'quay', version: '0.0.0' })
  writeJson(at('plugin', '.mcp.json'), { mcpServers: { quay: { command: 'node', args: ['vendor/quay/dist/quay.js', 'mcp'] } } })

  // Codex package.
  writeJson(at('.codex-plugin', 'plugin.json'), { name: 'quay', version: '0.0.0', skills: './skills/' })
  writeJson(at('.codex-plugin', '.mcp.json'), { mcpServers: {} })

  // agy package — carries every portable skill under its PACKAGE name, as the SYMLINK the real
  // package ships (one policy, no copy; the closure arm reads through it).
  writeJson(at('plugin', 'agy', 'plugin.json'), { name: 'quay' })
  writeJson(at('plugin', 'agy', 'mcp_config.json'), { mcpServers: {} })
  fs.mkdirSync(at('plugin', 'agy', 'skills'), { recursive: true })
  for (const name of PORTABLE) fs.symlinkSync(path.join('..', '..', 'skills', name), at('plugin', 'agy', 'skills', name))

  // CodeBuddy — the PACKAGE-DELIVERY host since 2026-12-15 (task gap-codebuddy-skill-package-parity,
  // human ruling option C). It was the MCP-ONLY host before that date; the fixture now carries the
  // whole package surface the declaration claims (tracked MCP declaration + `.codebuddy-plugin/
  // plugin.json` with the explicit `./skills/<name>` array + a package-root `.mcp.json` + the 12
  // symlinked skill entries), because the positive control must be green for the RIGHT reason: each
  // arm below then reds on exactly one of those surfaces.
  writeJson(at('plugin', 'codebuddy', 'mcp_config.json'), {
    mcpServers: { quay: { type: 'stdio', command: 'node', args: ['~/.local/share/quay/quay.js', 'mcp'] } },
  })
  writeFile(
    at('plugin', 'codebuddy', '.mcp.json'),
    fs.readFileSync(at('plugin', 'codebuddy', 'mcp_config.json'), 'utf8'),
  )
  writeJson(at('plugin', 'codebuddy', '.codebuddy-plugin', 'plugin.json'), {
    name: 'quay',
    version: '0.0.0',
    skills: PORTABLE.map((n) => `./skills/${n}`),
  })
  fs.mkdirSync(at('plugin', 'codebuddy', 'skills'), { recursive: true })
  for (const name of PORTABLE) fs.symlinkSync(path.join('..', '..', 'skills', name), at('plugin', 'codebuddy', 'skills', name))

  // Core (must carry no agy/antigravity branch).
  writeFile(at('packages', 'quay', 'src', 'index.ts'), 'export const core = 1\n')
  writeFile(at('packages', 'quay-native', 'src', 'index.ts'), 'export const native = 1\n')

  // Docs the declaration names.
  writeFile(at('AGENTS.md'), '# AGENTS\n\nCodex, agy and CodeBuddy both drive quay.\n')
  writeFile(at('CLAUDE.md'), '# CLAUDE\n')

  // Supported-hosts docs (gap-host-docs-supported-hosts-pointer): the three carriers point at the
  // onboarding guide AND the guide itself is readable — without both, the pointer arm is
  // `not-evaluated` and the positive control below could never be green.
  writeFile(at('docs', 'references', 'host-onboarding-new-coding-agent.md'), '# Host onboarding\n\nThe measured procedure.\n')
  for (const p of POINTER_CARRIERS) writeFile(at(...p.split('/')), `# ${p}\n\nSee [the guide](${GUIDE}).\n`)

  // Verify entry points named by hosts.json.
  for (const p of ['plugin/scripts/host-doctor.ts', 'plugin/scripts/codex-stage1-selfcheck.sh', 'plugin/scripts/agy-stage1-selfcheck.sh', 'plugin/scripts/codebuddy-stage1-selfcheck.sh']) {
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

  // Recovery arm: restore the package (as the same symlinks the real package ships), the same check
  // flips green.
  for (const name of PORTABLE.slice(1)) fs.symlinkSync(path.join('..', '..', 'skills', name), repo.at('plugin', 'agy', 'skills', name))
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

// ── CodeBuddy: the PACKAGE-DELIVERY host (task gap-codebuddy-skill-package-parity, AC5) ──
// The direction of these arms FLIPPED on 2026-12-15 (human ruling option C), after Phase 1 measured
// six delivery arms as passed. What each arm must still prove is unchanged: that it can go red for
// ITS OWN reason. So every arm below keeps a positive control, a single bent input, and a restore.

test('host-parity-check: the codebuddy package surfaces are strict JSON, name the stable dist, and agree on mcpServers.quay', () => {
  const repo = makeRepo()
  const green = check(runParity(repo.root), 'codebuddy.packageFiles')
  assert.equal(green.state, 'passed', green.detail)
  assert.match(green.detail, /strictJson=true/)
  assert.match(green.detail, /portable stable dist=true/)
  assert.match(green.detail, /explicit \.\/skills\/<name> array=true/)
  assert.match(green.detail, /same mcpServers\.quay=true/)

  // ① a COMMENTED declaration: agy's installer-vs-validator trap, judged here instead of at install.
  writeFile(repo.at('plugin', 'codebuddy', 'mcp_config.json'), '// a comment\n{ "mcpServers": { "quay": { "command": "node", "args": ["~/.local/share/quay/quay.js", "mcp"] } } }\n')
  const commented = check(runParity(repo.root), 'codebuddy.packageFiles')
  assert.equal(commented.state, 'failed')
  assert.match(commented.detail, /strictJson=false/)

  // ② a machine-absolute path: the tracked file must stay portable.
  writeJson(repo.at('plugin', 'codebuddy', 'mcp_config.json'), {
    mcpServers: { quay: { type: 'stdio', command: 'node', args: ['/home/someone/work/quay/plugin/vendor/quay/dist/quay.js', 'mcp'] } },
  })
  const absolute = check(runParity(repo.root), 'codebuddy.packageFiles')
  assert.equal(absolute.state, 'failed')
  assert.match(absolute.detail, /machine-absolute path=true/)

  // ③ restore, then bend the MANIFEST: the explicit array must name exactly the declared set. This is
  //    the arm `plugin validate` structurally cannot give — measured 2026-12-15 (M1): a manifest
  //    naming an absent skill directory still printed valid:true.
  writeJson(repo.at('plugin', 'codebuddy', 'mcp_config.json'), {
    mcpServers: { quay: { type: 'stdio', command: 'node', args: ['~/.local/share/quay/quay.js', 'mcp'] } },
  })
  writeFile(repo.at('plugin', 'codebuddy', '.mcp.json'), fs.readFileSync(repo.at('plugin', 'codebuddy', 'mcp_config.json'), 'utf8'))
  assert.equal(check(runParity(repo.root), 'codebuddy.packageFiles').state, 'passed')

  writeJson(repo.at('plugin', 'codebuddy', '.codebuddy-plugin', 'plugin.json'), {
    name: 'quay', version: '0.0.0', skills: PORTABLE.slice(1).map((n) => `./skills/${n}`),
  })
  const shortManifest = check(runParity(repo.root), 'codebuddy.packageFiles')
  assert.equal(shortManifest.state, 'failed')
  assert.match(shortManifest.detail, /entries=11 \(declared 12\)/)
  assert.ok(shortManifest.detail.includes(PORTABLE[0]), `the red must NAME the skill the manifest dropped, got: ${shortManifest.detail}`)

  // ④ a GLOB instead of the explicit array — the form the host does not accept was never measured,
  //    so a `./skills/` string must not be silently read as "all twelve".
  writeJson(repo.at('plugin', 'codebuddy', '.codebuddy-plugin', 'plugin.json'), { name: 'quay', version: '0.0.0', skills: './skills/' })
  const glob = check(runParity(repo.root), 'codebuddy.packageFiles')
  assert.equal(glob.state, 'failed')
  assert.match(glob.detail, /explicit \.\/skills\/<name> array=false/)

  // ⑤ a DIVERGENT package-root .mcp.json — a second MCP declaration drifting from the tracked one.
  writeJson(repo.at('plugin', 'codebuddy', '.codebuddy-plugin', 'plugin.json'), {
    name: 'quay', version: '0.0.0', skills: PORTABLE.map((n) => `./skills/${n}`),
  })
  writeJson(repo.at('plugin', 'codebuddy', '.mcp.json'), {
    mcpServers: { quay: { type: 'stdio', command: 'node', args: ['~/.local/share/quay/quay.js', 'mcp', '--other'] } },
  })
  const diverged = check(runParity(repo.root), 'codebuddy.packageFiles')
  assert.equal(diverged.state, 'failed')
  assert.match(diverged.detail, /same mcpServers\.quay=false/)

  // ⑥ restore: the SAME check is green again (it is not constant in either direction).
  writeFile(repo.at('plugin', 'codebuddy', '.mcp.json'), fs.readFileSync(repo.at('plugin', 'codebuddy', 'mcp_config.json'), 'utf8'))
  assert.equal(check(runParity(repo.root), 'codebuddy.packageFiles').state, 'passed')
})

test('host-parity-check: codebuddy DELIVERS the declared set — dropping one skill reds and names it; drifting back to "none" reds', () => {
  const repo = makeRepo()
  assert.equal(check(runParity(repo.root), 'codebuddy.skillsDelivered').state, 'passed')

  // ① delete ONE delivered skill (the AC8 mutation: `plugin/codebuddy/skills/execute`) → red, named.
  fs.rmSync(repo.at('plugin', 'codebuddy', 'skills', 'execute'), { recursive: true, force: true })
  const dropped = check(runParity(repo.root), 'codebuddy.skillsDelivered')
  assert.equal(dropped.state, 'failed')
  assert.match(dropped.detail, /\b11\/12\b/, 'the detail must carry the delivered/declared count')
  assert.match(dropped.detail, /MISSING: execute/, 'the red must NAME the dropped skill')

  // ② restore the skill, drift the DECLARATION back to the pre-2026-12-15 MCP-only shape → red on
  //    the declaration half. A `none` host carrying a full skills tree is the same lie in reverse.
  fs.symlinkSync(path.join('..', '..', 'skills', 'execute'), repo.at('plugin', 'codebuddy', 'skills', 'execute'))
  assert.equal(check(runParity(repo.root), 'codebuddy.skillsDelivered').state, 'passed')
  const drifted = JSON.parse(fs.readFileSync(repo.at('plugin', 'hosts.json'), 'utf8'))
  drifted.hosts.codebuddy.skills = { set: 'none', delivery: 'none' }
  writeJson(repo.at('plugin', 'hosts.json'), drifted)
  const declRed = check(runParity(repo.root), 'codebuddy.skillsDelivered')
  assert.equal(declRed.state, 'failed')
  assert.match(declRed.detail, /"set":"none"/, 'the red must quote the drifted declaration')

  // ③ restore: green again (the check is not constant in either direction).
  writeJson(repo.at('plugin', 'hosts.json'), JSON.parse(fs.readFileSync(hostsJsonPath, 'utf8')))
  assert.equal(check(runParity(repo.root), 'codebuddy.skillsDelivered').state, 'passed')
})

test('host-parity-check: codebuddy.roleInteractive reds when the host claims driver authority', () => {
  const repo = makeRepo()
  assert.equal(check(runParity(repo.root), 'codebuddy.roleInteractive').state, 'passed')
  const drifted = JSON.parse(fs.readFileSync(repo.at('plugin', 'hosts.json'), 'utf8'))
  drifted.hosts.codebuddy.role = 'driver+interactive'
  writeJson(repo.at('plugin', 'hosts.json'), drifted)
  const red = check(runParity(repo.root), 'codebuddy.roleInteractive')
  assert.equal(red.state, 'failed')
  assert.match(red.detail, /driver\+interactive/, 'the red must quote the role it found')
  writeJson(repo.at('plugin', 'hosts.json'), JSON.parse(fs.readFileSync(hostsJsonPath, 'utf8')))
  assert.equal(check(runParity(repo.root), 'codebuddy.roleInteractive').state, 'passed')
})

test('host-parity-check: hosts.allDeclared reds when the CodeBuddy declaration disappears, naming the declared set', () => {
  const repo = makeRepo()
  const hosts = JSON.parse(fs.readFileSync(repo.at('plugin', 'hosts.json'), 'utf8'))
  delete hosts.hosts.codebuddy
  writeJson(repo.at('plugin', 'hosts.json'), hosts)

  const report = runParity(repo.root)
  const c = check(report, 'hosts.allDeclared')
  assert.equal(c.state, 'failed')
  assert.match(c.detail, /declared hosts: claude, codex, agy$/, 'the detail must enumerate the hosts it DID find')
  assert.equal(report.status, 1)
})

test('host-parity-check: every portable skill DOES have to name CodeBuddy now that it receives skills', () => {
  // This arm is the exact inverse of its pre-2026-12-15 form, which asserted the mappings must NOT
  // name the MCP-only host. A mapping is required for every host whose declaration delivers skills,
  // so the flip is what makes `skills.hostMappingCoversAllHosts` a real judge for the new column —
  // and the fixture's bodies name all four hosts, so the positive control is green for that reason.
  const repo = makeRepo()
  const report = runParity(repo.root)
  const c = check(report, 'skills.hostMappingCoversAllHosts')
  assert.equal(c.state, 'passed')
  assert.match(c.detail, /all 4 skill-delivering hosts/)
  assert.ok(c.detail.includes('codebuddy'), `the detail must enumerate the required hosts, got: ${c.detail}`)
  for (const name of PORTABLE) {
    const body = fs.readFileSync(repo.at('plugin', 'skills', name, 'SKILL.md'), 'utf8')
    assert.match(body, /CodeBuddy/, `${name}'s mapping must name the delivery host`)
  }

  // The reading is a JUDGMENT, not a constant: drop the CodeBuddy column from one body → red, named.
  writeFile(repo.at('plugin', 'skills', 'init', 'SKILL.md'),
    '# init\n\n## Host mapping\n\n| invoke | Claude Code | Codex | agy |\n|---|---|---|---|\n| `/init` | `/init` | `$init` | `/init` |\n')
  const red = check(runParity(repo.root), 'skills.hostMappingCoversAllHosts')
  assert.equal(red.state, 'failed')
  assert.match(red.detail, /init \(mapping omits codebuddy\)/)
})

test('host-parity-check: AGENTS.md must name the MCP-only host, and Core must carry no CodeBuddy BRANCH', () => {
  const repo = makeRepo()
  // ① docs.agentsMd — a host the docs never name is a host a reader cannot find.
  writeFile(repo.at('AGENTS.md'), '# AGENTS\n\nCodex and agy both drive quay.\n')
  const docs = check(runParity(repo.root), 'docs.agentsMd')
  assert.equal(docs.state, 'failed')
  assert.match(docs.detail, /CodeBuddy=false/)
  writeFile(repo.at('AGENTS.md'), '# AGENTS\n\nCodex, agy and CodeBuddy both drive quay.\n')
  assert.equal(check(runParity(repo.root), 'docs.agentsMd').state, 'passed')

  // ② core.noAgyBranch's literal list now includes the new host: a real COMPARISON reds, naming the
  //    file and the literal; restoring the Core file returns it to green.
  writeFile(repo.at('packages', 'quay', 'src', 'index.ts'), 'export const pick = (host: string) => host === "codebuddy"\n')
  const branch = check(runParity(repo.root), 'core.noAgyBranch')
  assert.equal(branch.state, 'failed')
  assert.match(branch.detail, /packages\/quay\/src\/index\.ts/)
  assert.match(branch.detail, /codebuddy/)
  writeFile(repo.at('packages', 'quay', 'src', 'index.ts'), 'export const core = 1\n')
  assert.equal(check(runParity(repo.root), 'core.noAgyBranch').state, 'passed')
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
  // Three columns, with CodeBuddy PRESENT and agy absent — so the red can only be about agy (the
  // header counts as the section body: a host named in the header is named in the mapping).
  writeFile(
    repo.at('plugin', 'skills', 'init', 'SKILL.md'),
    '# init\n\n## Host mapping\n\n| invoke | Claude Code | Codex | CodeBuddy |\n|---|---|---|---|\n| `/init` | `/init` | `$init` | `/init` |\n'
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

// ── supported-hosts pointers (gap-host-docs-supported-hosts-pointer) ───────────────────
// The docs may POINT at the onboarding guide; they may not become a second declaration. These
// arms are what makes the pointer arm a reading rather than a constant: remove a pointer and it
// reds naming that carrier; remove/rename a target and it is `not-evaluated` naming that file;
// restore either and the same check returns to passed.

test('host-parity-check: all three docs point at the onboarding guide, and the guide is readable', () => {
  const repo = makeRepo()
  const report = runParity(repo.root)
  const c = check(report, 'docs.supportedHostPointers')
  assert.equal(c.state, 'passed', c.detail)
  assert.match(c.detail, /\b3\/3\b/, 'the detail must carry the carrier count')
  assert.ok(c.detail.includes(GUIDE), 'the detail must name the guide it judged')
  assert.equal(report.status, 0)
})

test('host-parity-check: one carrier without a pointer is failed and NAMES that carrier', () => {
  const repo = makeRepo()
  writeFile(repo.at('plugin', 'README.md'), '# quay plugin\n\nHosts are declared in plugin/hosts.json.\n')

  const report = runParity(repo.root)
  const c = check(report, 'docs.supportedHostPointers')
  assert.equal(c.state, 'failed')
  assert.match(c.detail, /\b1\/3\b/, 'the detail must carry the missing/present carrier count')
  assert.ok(c.detail.endsWith('plugin/README.md'), `the detail must name ONLY the missing carrier, got: ${c.detail}`)
  assert.equal(report.status, 1)

  // Recovery arm: the same check returns to passed once the pointer is back.
  writeFile(repo.at('plugin', 'README.md'), `# quay plugin\n\nSee [the guide](../../docs/references/host-onboarding-new-coding-agent.md).\n`)
  assert.equal(check(runParity(repo.root), 'docs.supportedHostPointers').state, 'passed')
})

test('host-parity-check: a missing/renamed guide or carrier is not-evaluated (never a silent pass), and restore returns it to passed', () => {
  const repo = makeRepo()

  // (a) the TARGET disappears: a pointer can no longer be judged, so the state must be
  //     `not-evaluated` naming the guide — never "pointer present" and never a plain red.
  fs.rmSync(repo.at('docs', 'references', 'host-onboarding-new-coding-agent.md'))
  let report = runParity(repo.root)
  let c = check(report, 'docs.supportedHostPointers')
  assert.equal(c.state, 'not-evaluated')
  assert.ok(c.detail.includes(GUIDE), `the detail must name the unreadable target, got: ${c.detail}`)
  assert.equal(report.status, 3)

  // (b) restore the guide, rename a CARRIER: same tri-state rule.
  writeFile(repo.at('docs', 'references', 'host-onboarding-new-coding-agent.md'), '# Host onboarding\n\nThe measured procedure.\n')
  fs.renameSync(repo.at('README.md'), repo.at('README.md.bak'))
  report = runParity(repo.root)
  c = check(report, 'docs.supportedHostPointers')
  assert.equal(c.state, 'not-evaluated')
  assert.ok(c.detail.includes('README.md'), `the detail must name the unreadable carrier, got: ${c.detail}`)
  assert.equal(report.status, 3)

  // (c) restore both: the SAME check is passed again (the arm is not constant in either direction).
  fs.renameSync(repo.at('README.md.bak'), repo.at('README.md'))
  assert.equal(check(runParity(repo.root), 'docs.supportedHostPointers').state, 'passed')
})

// ── the skill RUNTIME CLOSURE arms (gap-portable-skill-runtime-closure AC4) ─────────────
// Both package-delivery checks are DERIVED from the skill bodies (never a bundle list), so the arm
// that proves them is the one that changes a body / deletes a target and watches the reading move.

test('host-parity-check: a portable skill naming a script that does not exist is red in BOTH package-delivery closure arms', () => {
  const repo = makeRepo()
  fs.rmSync(repo.at('plugin', 'scripts', 'start-drivers.ts'))

  const report = runParity(repo.root)
  for (const name of ['codex.runtimeClosure', 'agy.runtimeClosure']) {
    const c = check(report, name)
    assert.equal(c.state, 'failed', `${name} must red when ${'scripts/start-drivers.ts'} is absent:\n${c.detail}`)
    assert.match(c.detail, /scripts\/start-drivers\.ts/, `${name} must NAME the unresolved relative path`)
  }
  assert.equal(report.status, 1)

  // Recovery arm: restoring the file returns the SAME readings to pass.
  writeFile(repo.at('plugin', 'scripts', 'start-drivers.ts'), START_DRIVERS_STUB)
  const restored = runParity(repo.root)
  assert.equal(check(restored, 'codex.runtimeClosure').state, 'passed', check(restored, 'codex.runtimeClosure').detail)
  assert.equal(check(restored, 'agy.runtimeClosure').state, 'passed', check(restored, 'agy.runtimeClosure').detail)
  assert.equal(restored.status, 0)
})

test('host-parity-check: the closure arms follow a NEW skill reference (derivation, not a hand list)', () => {
  const repo = makeRepo()
  const before = check(runParity(repo.root), 'codex.runtimeClosure')
  assert.match(before.detail, /\b1 runtime reference/, 'precondition: one derived reference in the fixture')

  writeFile(
    repo.at('plugin', 'skills', 'loop-driver', 'SKILL.md'),
    skillBody('loop-driver', 'Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/closure-new-probe.ts"`.\n'),
  )
  const red = runParity(repo.root)
  assert.equal(check(red, 'codex.runtimeClosure').state, 'failed', 'a newly referenced, absent script must red')
  assert.match(check(red, 'codex.runtimeClosure').detail, /closure-new-probe\.ts/)

  writeFile(repo.at('plugin', 'scripts', 'closure-new-probe.ts'), '\nexport const probe = 1\n')
  const green = runParity(repo.root)
  assert.equal(check(green, 'codex.runtimeClosure').state, 'passed', check(green, 'codex.runtimeClosure').detail)
  assert.match(check(green, 'codex.runtimeClosure').detail, /\b2 runtime reference/, 'the count must follow the new body')
})

// ── AC4: the three task judges stay DISTINCT ───────────────────────────────────────────
// The tempting shortcut this refuses: "close the runtime gap" by swapping one judge for another
// (schema check ⇄ ready-pool artifact completeness ⇄ CLI `task check`) so a reference resolves
// without the mechanism being fixed. Equivalence is allowed ONLY where the code itself shares ONE
// judge, and this arm states which one that is.

test('AC4: task-schema-check, ready-pool artifact completeness and the CLI task check remain distinct judges', async () => {
  const schemaCheck = path.join(pluginDir, 'scripts', 'task-schema-check.ts')
  const poolCheck = path.join(pluginDir, 'scripts', 'ready-pool-check.ts')
  const cliCheck = path.join(repoRoot, 'packages', 'quay', 'src', 'cli', 'task-check.ts')
  for (const p of [schemaCheck, poolCheck, cliCheck]) assert.ok(fs.existsSync(p), `${p} must exist`)

  // (a) the schema judge uses the SCHEMA definition, and does not borrow the artifact judge.
  const schemaSrc = fs.readFileSync(schemaCheck, 'utf8')
  assert.match(schemaSrc, /from "\.\/task-schema\.ts"/)
  assert.doesNotMatch(schemaSrc, /task-shape-artifacts|artifactsComplete/)

  // (b) the ready-pool judge's artifact reading is the SHARED kernel module — the one explicit
  //     equivalence in this family (both the pool check and the store call the same function).
  const poolSrc = fs.readFileSync(poolCheck, 'utf8')
  assert.match(
    poolSrc,
    /import\s*\{\s*artifactsComplete[^}]*\}\s*from\s*"\.\.\/\.\.\/packages\/quay\/src\/kernel\/task-shape-artifacts\.ts"/,
    'ready-pool-check must take artifactsComplete from the shared kernel judge',
  )

  // (c) the CLI `task check` is a PROVIDER passthrough, not an alias of either plugin script.
  const cliSrc = fs.readFileSync(cliCheck, 'utf8')
  assert.match(cliSrc, /client\.taskCheck\(/)
  assert.doesNotMatch(cliSrc, /task-schema-check|ready-pool-check|artifactsComplete/)

  // (d) and they genuinely DISAGREE on one body: a legacy (no schema marker) task passes the schema
  //     check while the artifact judge reports the section it lacks. Two judges, two verdicts.
  const body = '# legacy probe\n\n## Plan\n\nshort\n'
  const taskFile = path.join(tmp('host-parity-legacy-'), 'legacy.md')
  writeFile(taskFile, `---\nid: legacy-probe\ntitle: legacy probe\nstatus: todo\n---\n${body}`)
  const schemaRun = spawnSync(process.execPath, ['--experimental-strip-types', schemaCheck, taskFile], { encoding: 'utf8', timeout: 120_000 })
  assert.equal(schemaRun.status, 0, `a legacy (no schema marker) task passes the schema check:\n${schemaRun.stdout}${schemaRun.stderr}`)
  const { artifactsComplete } = await import(path.join(repoRoot, 'packages', 'quay', 'src', 'kernel', 'task-shape-artifacts.ts'))
  const artifacts = artifactsComplete(body)
  assert.equal(artifacts.complete, false, 'the artifact judge must NOT treat that body as complete')
  assert.ok(artifacts.missing.length > 0, `the artifact judge must name what is missing (got ${JSON.stringify(artifacts)})`)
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
