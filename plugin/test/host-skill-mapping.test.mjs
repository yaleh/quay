// @test-group engine
// plugin/test/host-skill-mapping.test.mjs — gap-host-skill-mapping-three-hosts (AC2 + AC3).
//
// What this file judges: every PORTABLE skill carries a `## Host mapping` section that names all
// four hosts (Claude Code / Codex / agy / CodeBuddy), and the three skills whose Method dispatches
// subagents state BOTH the no-subagent serial fallback and a fail-closed condition. A red names the
// offending skill and the specific thing it is missing — never a bare count.
//
// ⚠️ The CodeBuddy column joined 2026-12-15 (task gap-codebuddy-skill-package-parity, human ruling
// option C): the host was MCP-only until Phase 1 measured all six delivery arms as passed
// (docs/evidence/codebuddy-skill-delivery-measurement.json), and now receives the SAME 12 portable
// skills as Codex/agy at role `interactive`. Before that date this list MUST NOT name it — a mapping
// required to name a host that receives no skill would be a second, contradictory declaration.
//
// The portable list is READ from plugin/hosts.json (the single declaration), not re-listed here:
// a second list would drift and this test would then judge the wrong set (hard rule 5/11b).
//
// Both directions are exercised:
//   • POSITIVE (live repo): all declared portable skills pass.
//   • NEGATIVE (synthetic fixtures): a section that omits `agy`, an absent section, a host name
//     that appears only in a LATER section, and a subagent skill with neither serial nor
//     fail-closed wording are each RED — so a green here cannot come from a predicate that is
//     structurally unable to go red (hard rule 4 推论三 / rule 3b).
//
// ⛔ NOT here: the agy 24 KB body limit and the host-package delivery surfaces. Those belong to
//    plugin/scripts/host-parity-check.ts and its fixture test; duplicating them would create the
//    second source this repo keeps deleting.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const pluginDir = path.resolve(__dirname, '..')
const hostsJson = JSON.parse(fs.readFileSync(path.join(pluginDir, 'hosts.json'), 'utf8'))
const PORTABLE = hostsJson.portableSkills.map((s) => s.name)

// The three skills whose Method dispatches subagents in the default path (`Agent` / `codex exec`).
const SUBAGENT_SKILLS = new Set(['execute', 'loop-driver', 'quay-task-to-plan'])

// The exact host names the mapping must name. `agy` is matched case-insensitively but as a
// standalone word: `agile`/`antigravity` must not satisfy it. The required set is DERIVED from the
// declaration's own delivery class: every host whose `skills.delivery` is `plugin` or `package`
// must appear, so a host that starts receiving skills can never be missing from a mapping without
// this list being edited deliberately (the CodeBuddy row is exactly that edit, 2026-12-15).
const HOST_TOKENS = [
  { label: 'Claude Code', match: (t) => t.includes('claude code') },
  { label: 'Codex', match: (t) => /\bcodex\b/.test(t) },
  { label: 'agy', match: (t) => /\bagy\b/.test(t) },
  { label: 'CodeBuddy', match: (t) => /\bcodebuddy\b/i.test(t) },
]

// The skill-delivering hosts the declaration implies; asserted against HOST_TOKENS below so the two
// cannot drift (a host declared `none` is not required, and a `package` host is not optional).
const SKILL_DELIVERING_HOSTS = Object.entries(hostsJson.hosts ?? {})
  .filter(([, h]) => h?.skills?.delivery === 'plugin' || h?.skills?.delivery === 'package')
  .map(([id]) => id)

/**
 * Judge ONE skill body. Returns the list of problems (empty = pass). Kept pure so the negative
 * controls below can bend a single input and observe the same function go red.
 *
 * The section body is the text between the `## Host mapping` heading and the NEXT `## ` heading —
 * a host name mentioned in a later section does not count (a positional judgment, not a scan of
 * the whole file: hard rule 2).
 */
function auditSkill(name, body) {
  const problems = []
  const heading = body.match(/^##\s+.*Host mapping.*$/im)
  if (!heading) {
    problems.push('no "## Host mapping" heading')
    return problems
  }
  const rest = body.slice((heading.index ?? 0) + heading[0].length)
  const next = rest.search(/^##\s+/m)
  const section = next >= 0 ? rest.slice(0, next) : rest
  const lowered = section.toLowerCase()
  const missing = HOST_TOKENS.filter((h) => !h.match(lowered)).map((h) => h.label)
  if (missing.length > 0) problems.push(`mapping omits ${missing.join(', ')}`)

  if (SUBAGENT_SKILLS.has(name)) {
    if (!/\bserial(ly)?\b/i.test(section)) problems.push('does not state the no-subagent serial fallback')
    if (!/fail[-\s]?closed/i.test(section)) problems.push('does not state a fail-closed condition')
  }
  return problems
}

test('every portable skill in plugin/hosts.json has a Host mapping naming all four skill-delivering hosts', () => {
  assert.ok(PORTABLE.length >= 12, `portableSkills shrank to ${PORTABLE.length} — the declaration lost skills`)
  const failures = []
  for (const name of PORTABLE) {
    const file = path.join(pluginDir, 'skills', name, 'SKILL.md')
    let text
    try {
      text = fs.readFileSync(file, 'utf8')
    } catch {
      failures.push(`${name}: cannot read ${path.relative(path.resolve(pluginDir, '..'), file)}`)
      continue
    }
    const problems = auditSkill(name, text)
    if (problems.length > 0) failures.push(`${name}: ${problems.join('; ')}`)
  }
  assert.deepEqual(failures, [],
    `${failures.length}/${PORTABLE.length} portable skills fail the four-host mapping check:\n  ${failures.join('\n  ')}`)
})

test('the required host names track the declaration: every skill-delivering host has a token, and no `none` host does', () => {
  // The anti-drift half: HOST_TOKENS is hand-written (each token is a PHRASING predicate, not an id),
  // so it must be tied to the declaration it is supposed to cover. CodeBuddy moving from `none` to
  // `package` on 2026-12-15 is precisely the edit this arm makes non-silent — forgetting it would
  // have left all 12 mappings unjudged for the new host while the suite stayed green.
  assert.deepEqual(SKILL_DELIVERING_HOSTS.sort(), ['agy', 'claude', 'codebuddy', 'codex'],
    `the declaration's skill-delivering hosts changed: ${JSON.stringify(SKILL_DELIVERING_HOSTS)} — update HOST_TOKENS deliberately`)
  assert.equal(HOST_TOKENS.length, SKILL_DELIVERING_HOSTS.length,
    `HOST_TOKENS covers ${HOST_TOKENS.length} host(s) but ${SKILL_DELIVERING_HOSTS.length} host(s) deliver skills`)
  // And the CodeBuddy token is a WORD match, not a substring: a skill claiming "code buddy" in prose
  // outside the section must not satisfy it (the section scope is what makes the mapping a mapping).
  assert.equal(HOST_TOKENS.find((h) => h.label === 'CodeBuddy').match('see the codebuddy docs'), true)
  assert.equal(HOST_TOKENS.find((h) => h.label === 'CodeBuddy').match('the code buddy pattern'), false)
})

test('the subagent-dependent skills state the serial fallback AND a fail-closed condition', () => {
  // Named explicitly (not derived) so the report is readable; the set is asserted to be a subset
  // of the declared portable skills, so a rename/deletion cannot silently empty this test.
  const missing = [...SUBAGENT_SKILLS].filter((n) => !PORTABLE.includes(n))
  assert.deepEqual(missing, [], `subagent skills not declared portable any more: ${missing.join(', ')}`)
  for (const name of SUBAGENT_SKILLS) {
    const text = fs.readFileSync(path.join(pluginDir, 'skills', name, 'SKILL.md'), 'utf8')
    assert.deepEqual(auditSkill(name, text), [], `${name} must state the no-subagent serial fallback and a fail-closed condition`)
  }
})

// ── negative controls: the predicate above must be able to go RED, for the RIGHT reason ─────────
// Every arm is built by the same builder with exactly ONE input bent, so a red names its own cause.
function demoBody({ hosts = ['Claude Code', 'Codex', 'agy', 'CodeBuddy'], serial = true, failClosed = true, laterMention = '' } = {}) {
  const col = (h) => (hosts.includes(h) ? h : '—')
  const serialCell = serial ? 'or serially in this session' : 'in this session'
  return `# demo

## Host mapping

| Capability | ${col('Claude Code')} | ${col('Codex')} | ${col('agy')} | ${col('CodeBuddy')} |
|---|---|---|---|---|
| invoke | \`/demo\` | \`$demo\` | \`/demo\` | \`/demo\` |
| subagent | \`Agent\` | \`codex exec\`, ${serialCell} | ${serial ? 'serially in this session' : 'in this session'} | ${serial ? 'serially in this session' : 'in this session'} |
| MCP | plugin | user-level | user-level | user-level |

${failClosed ? 'Fail-closed: stop at needs-human rather than report a verdict that did not run.\n' : ''}
## Spec
${laterMention}
`
}

test('negative control: a mapping section that omits agy is red and names agy', () => {
  const problems = auditSkill('demo-skill', demoBody({ hosts: ['Claude Code', 'Codex'] }))
  assert.ok(problems.some((p) => p.includes('agy')), `expected a missing-agy problem, got: ${JSON.stringify(problems)}`)
})

test('negative control: an absent ## Host mapping heading is red', () => {
  const problems = auditSkill('demo-skill', '# demo\n\n## Spec\n\nClaude Code, Codex and agy all work.\n')
  assert.deepEqual(problems, ['no "## Host mapping" heading'])
})

test('negative control: a host named only in a LATER section does not satisfy the mapping', () => {
  const problems = auditSkill('demo-skill',
    demoBody({ hosts: ['Claude Code', 'Codex'], laterMention: 'This skill also runs on agy.\n' }))
  assert.ok(problems.some((p) => p.includes('agy')), `a later-section mention must not satisfy the mapping; got: ${JSON.stringify(problems)}`)
})

test('negative control: a subagent skill without serial wording or fail-closed wording is red', () => {
  const p1 = auditSkill('execute', demoBody({ serial: false }))
  assert.ok(p1.some((p) => p.includes('serial')), `expected a serial-fallback problem, got: ${JSON.stringify(p1)}`)

  const p2 = auditSkill('execute', demoBody({ failClosed: false }))
  assert.ok(p2.some((p) => p.includes('fail-closed')), `expected a fail-closed problem, got: ${JSON.stringify(p2)}`)
})

test('negative control: the same wording on a NON-subagent skill is not required (no false red)', () => {
  assert.deepEqual(auditSkill('quay-directive', demoBody({ serial: false, failClosed: false })), [])
})

test('positive control: the builder satisfies the predicate, so the negative arms differ only by their bent input', () => {
  assert.deepEqual(auditSkill('execute', demoBody()), [])
})
