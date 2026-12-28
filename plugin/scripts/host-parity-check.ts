#!/usr/bin/env node --experimental-strip-types
/**
 * host-parity-check.ts — READ-ONLY repo-state parity checker for the four hosts.
 *
 * Companion to host-doctor.ts:
 *   · host-doctor      answers "what does THIS MACHINE actually have installed?"
 *   · host-parity-check answers "what does THIS REPO actually ship for each host?"
 *
 * Both read plugin/hosts.json (the single declaration). This checker makes the claim
 * falsifiable inside the repo: a host package that forgets a portable skill, a portable
 * skill with no host mapping, or a skill body over agy's 24 KB loader limit is a RED.
 *
 * Exit: 0 = all declared surfaces present · 1 = at least one violation
 *       3 = could not evaluate (e.g. hosts.json unreadable)
 *
 * Usage:
 *   node --experimental-strip-types plugin/scripts/host-parity-check.ts [--json] [--root <dir>]
 *
 * ⛔ READ-ONLY. Wired into run_static_checks at the `always` tier (gap-host-verification-parity):
 *    every scoped gate and every full-suite run executes it.
 */

import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
// `readJsonOrNull` — the shared parse-or-null reader; the local private `readJson` it replaces was
// the same readText→JSON.parse→null-on-throw body as host-doctor.ts's copy (architecture-analysis
// finding `dup-readjson-private-pair-host-doctor-host-parity`).
// `readFileOrNull` — the shared UTF-8 read-or-null reader. This file and host-doctor.ts carried
// byte-identical private `readText` bodies (semantic-dedup-scan, finding
// `readtext-three-copies-of-readfileornull`); both already imported this module.
import { parseArgs as baseParseArgs, helpExit, readFileOrNull, readJsonOrNull } from './gate-script-base.ts'
import { hostNameBranchLines } from './checker-lib.ts'
// The directory-name lister is IMPORTED, never re-implemented: this file and host-doctor.ts carried
// byte-identical private `dirNames` bodies (finding `dirnames-pair`, routine `semantic-dedup-scan`),
// and the two judgements they feed — what the REPO ships vs what this MACHINE has installed — must
// not be able to disagree about what a skills directory contains.
import { listDirNames } from './fs-walk.ts'
// The portable-skill runtime closure (task gap-portable-skill-runtime-closure): the ONE derivation
// shared by the Codex package builder and this checker. The agy installer is bash and reads the
// SAME pattern strings out of plugin/hosts.json — see that block's comment.
import {
  deriveSkillRuntimeClosure,
  loadClosurePatterns,
  type RuntimeClosurePatterns,
} from './codex-plugin-package.ts'

const USAGE = [
  'host-parity-check — READ-ONLY repo parity checker for the Claude Code / Codex / agy / CodeBuddy hosts',
  '',
  'usage: node --experimental-strip-types plugin/scripts/host-parity-check.ts [options]',
  '',
  '  --json         machine-readable report',
  '  --root <dir>   repo root to judge (default: this script\'s repo)',
  '',
  'Exit: 0 = parity holds · 1 = at least one violation · 3 = not evaluable',
].join('\n')

type State = 'passed' | 'failed' | 'not-evaluated'
interface Check { name: string; state: State; detail: string }

const parsed = baseParseArgs(process.argv, {
  minArgs: 0,
  usage: '[--json] [--root <dir>]',
  flags: { json: { type: 'boolean' }, root: { type: 'string' } },
  help: 'return',
  unknown: 'reject',
})
if (parsed.help) helpExit(USAGE)
if (parsed.error) {
  console.error(parsed.error)
  process.exit(2)
}

const AS_JSON = parsed.flags.json === true
const ROOT = path.resolve(typeof parsed.flags.root === 'string' ? parsed.flags.root : path.join(import.meta.dirname, '..', '..'))

function exists(p: string): boolean {
  try { fs.accessSync(p); return true } catch { return false }
}
function isDir(p: string): boolean {
  try { return fs.statSync(p).isDirectory() } catch { return false }
}
function rel(p: string): string { return path.relative(ROOT, p) || '.' }

const checks: Check[] = []
const push = (name: string, state: State, detail: string) => checks.push({ name, state, detail })
const ok = (name: string, cond: boolean, detail: string) => push(name, cond ? 'passed' : 'failed', detail)

const hostsPath = path.join(ROOT, 'plugin', 'hosts.json')
const hostsJson = readJsonOrNull<any>(hostsPath)
if (!hostsJson) {
  push('hostsJson.readable', 'not-evaluated', `cannot read/parse ${rel(hostsPath)}`)
  emitAndExit()
}

const portable: Array<{ name: string; packageName?: string }> = hostsJson.portableSkills || []
const hostOnly: Record<string, string> = hostsJson.hostOnlySkills || {}
const hosts: Record<string, any> = hostsJson.hosts || {}
const pkgName = (s: { name: string; packageName?: string }) => s.packageName || s.name

push('hostsJson.readable', 'passed', `${portable.length} portable + ${Object.keys(hostOnly).length} host-only skills declared`)

ok('hosts.allDeclared', ['claude', 'codex', 'agy', 'codebuddy'].every((h) => hosts[h] != null),
  `declared hosts: ${Object.keys(hosts).join(', ') || '(none)'}`)

// ── 1. every portable skill exists in the canonical source ────────────────────────────────────────
{
  const missing = portable.filter((s) => !exists(path.join(ROOT, 'plugin', 'skills', s.name, 'SKILL.md')))
  ok('skills.canonicalSource', missing.length === 0,
    missing.length === 0
      ? `${portable.length}/${portable.length} portable SKILL.md present under plugin/skills/`
      : `missing canonical SKILL.md (${portable.length - missing.length}/${portable.length} present): ${missing.map((s) => s.name).join(', ')}`)
}

// ── 2. Claude package carries every skill (portable + host-only) ─────────────────────────────────
{
  const names = [...portable.map((s) => s.name), ...Object.keys(hostOnly)]
  const missingManifest = !exists(path.join(ROOT, 'plugin', '.claude-plugin', 'plugin.json'))
  const missingMcp = !exists(path.join(ROOT, 'plugin', '.mcp.json'))
  ok('claude.packageFiles', !missingManifest && !missingMcp,
    `manifest=${!missingManifest}, .mcp.json=${!missingMcp}`)
  const missing = names.filter((n) => !exists(path.join(ROOT, 'plugin', 'skills', n, 'SKILL.md')))
  ok('claude.skillsDelivered', missing.length === 0,
    missing.length === 0
      ? `${names.length}/${names.length} skills present`
      : `missing (${names.length - missing.length}/${names.length} present): ${missing.join(', ')}`)
}

// ── 3. Codex declares exactly the portable set (package is built from this list) ─────────────────
// The Codex package's include/exclude lists are NOT a separate file: they are this declaration's
// portableSkills / hostOnlySkills (task gap-host-skills-single-source deleted the second source,
// plugin/codex-skills.json). This check keeps that single declaration honest and falsifiable: the
// canonical plugin/skills tree must be FULLY partitioned into portable + host-only, the package
// names must be unique, and hosts.codex.skills must name a package root the builder can write.
{
  const codexSkills: any = hosts.codex?.skills || {}
  const declaredPkgNames = portable.map(pkgName)
  const dupes = [...new Set(declaredPkgNames.filter((n, i) => declaredPkgNames.indexOf(n) !== i))]
  const sourceDirs = listDirNames(path.join(ROOT, 'plugin', 'skills'))
  const undeclared = sourceDirs.filter((n) => !portable.some((p) => p.name === n) && hostOnly[n] === undefined)
  const contractOk = codexSkills.set === 'portable' && typeof codexSkills.packageRoot === 'string' && codexSkills.packageRoot.trim() !== ''
  ok('codex.skillsDeclaration', contractOk && dupes.length === 0 && undeclared.length === 0,
    `hosts.json hosts.codex.skills set=${JSON.stringify(codexSkills.set ?? null)} packageRoot=${JSON.stringify(codexSkills.packageRoot ?? null)}; ` +
      `include=${declaredPkgNames.length} portable package names; canonical plugin/skills partition ${sourceDirs.length - undeclared.length}/${sourceDirs.length}` +
      (dupes.length > 0 ? `; duplicate package names: ${dupes.join(', ')}` : '') +
      (undeclared.length > 0 ? `; undeclared canonical skills: ${undeclared.join(', ')}` : ''))

  const noReason = Object.entries(hostOnly).filter(([, reason]) => !reason || String(reason).trim().length < 8)
  ok('codex.exclusionsCarryReason', noReason.length === 0,
    noReason.length === 0
      ? `${Object.keys(hostOnly).length} host-only exclusions, each with a reason`
      : `exclusions without a substantive reason: ${noReason.map(([n]) => n).join(', ')}`)

  const pkgManifest = path.join(ROOT, '.codex-plugin', 'plugin.json')
  const pkgMcp = path.join(ROOT, '.codex-plugin', '.mcp.json')
  ok('codex.packageFiles', exists(pkgManifest) && exists(pkgMcp),
    `manifest=${exists(pkgManifest)}, .mcp.json=${exists(pkgMcp)}`)
  const manifest = readJsonOrNull<any>(pkgManifest)
  const expectedSkillsRef = `./${codexSkills.packageRoot}/`
  ok('codex.packageSkillsField', manifest?.skills === expectedSkillsRef,
    `.codex-plugin/plugin.json skills=${JSON.stringify(manifest?.skills ?? null)} (must be ${JSON.stringify(expectedSkillsRef)} — hosts.codex.skills.packageRoot)`)
}

// ── 4. agy package carries every portable skill ─────────────────────────────────────────────────
// ⛔ The agy package uses the CANONICAL directory names, NOT the Codex `packageName` rename: measured
// on agy 1.5.25 (2026-12-07), `agy plugin validate --strict` fails a packaged skill whose folder name
// differs from its SKILL.md frontmatter `name:` — packaging init as `quay-init` produced the warning
// `name "init" doesn't match its folder "quay-init"`, and --strict fails on warnings. The rename in
// hosts.json's `packageName` is therefore Codex-only (its builder rewrites the frontmatter; agy shares
// the canonical skill by symlink and must keep the folder name).
{
  const missingManifest = !exists(path.join(ROOT, 'plugin', 'agy', 'plugin.json'))
  const missingMcp = !exists(path.join(ROOT, 'plugin', 'agy', 'mcp_config.json'))
  ok('agy.packageFiles', !missingManifest && !missingMcp,
    `manifest=${!missingManifest}, mcp_config.json=${!missingMcp}`)
  const missing = portable.filter((s) => !exists(path.join(ROOT, 'plugin', 'agy', 'skills', s.name)))
  ok('agy.skillsDelivered', missing.length === 0,
    missing.length === 0
      ? `${portable.length}/${portable.length} skills in plugin/agy/skills/`
      : `plugin/agy/skills/ carries ${portable.length - missing.length}/${portable.length}; missing: ${missing.map((s) => s.name).join(', ')}`)
}

// ── 4b. CodeBuddy: the PACKAGE-DELIVERY host ───────────────────────────────────────────────────
// (task gap-codebuddy-skill-package-parity, AC5; human ruling 2026-12-15, option C.) Until that date
// this arm was `codebuddy.mcpOnly` and asserted the OPPOSITE — no declaration of skills, no skills/
// tree, and no execution skill delivered. The direction flipped because Phase 1 MEASURED delivery
// (docs/evidence/codebuddy-skill-delivery-measurement.json: six arms passed in isolated roots), not
// because the earlier claim was wrong for its own date: `skills.set: "none"` was correct until a
// reading falsified its premise. ⛔ A check that can only ever say "no skill" cannot judge a
// delivery host, so this arm now reads DECLARED-vs-PRESENT, the same shape as `agy.skillsDelivered`.
// Three arms, because three different trees can each be wrong on their own:
//   · packageFiles     — the tracked MCP declaration AND the package manifest (an explicit
//                        `./skills/<name>` array, the form measured on 2.191.2) AND the package-root
//                        `.mcp.json`, whose ONE source of truth is mcp_config.json;
//   · skillsDelivered  — 12/12 declared skills present under the package root;
//   · roleInteractive  — the host still claims no driver: `interactive`, never `driver+interactive`.
{
  const h = hosts.codebuddy
  const settings = h?.skills || {}
  const pkgDir = path.join(ROOT, 'plugin', 'codebuddy')
  const pkgMcp = path.join(pkgDir, 'mcp_config.json')
  const rawText = readFileOrNull(pkgMcp)
  let doc: any = null
  try { doc = rawText === null ? null : JSON.parse(rawText) } catch { doc = null }
  const entry = doc?.mcpServers?.quay
  const args: string[] = Array.isArray(entry?.args) ? entry.args.map(String) : []
  // STRICT JSON: CodeBuddy reads JSON, not JSONC. A `//`/`/*` comment is a file it cannot load, so it
  // is judged HERE rather than discovered at install time (the agy package shipped that defect once).
  const strictJson = rawText !== null && doc !== null && !/^\s*(?:\/\/|\/\*)/m.test(rawText)
  const portableDist = args[0] === '~/.local/share/quay/quay.js'
  const hasMcpSubcommand = args.includes('mcp')
  const machinePath = rawText !== null && /"(?:\/(?:home|Users|data|tmp)\/)/.test(rawText)

  // The package manifest: `.codebuddy-plugin/plugin.json`, whose `skills` is an EXPLICIT path array
  // (measured form). It must name exactly the declared portable set — a manifest that disagrees with
  // `portableSkills` would ship a package the declaration does not describe.
  const manifestPath = path.join(pkgDir, '.codebuddy-plugin', 'plugin.json')
  const manifest = readJsonOrNull<any>(manifestPath)
  const manifestSkills: string[] | null = Array.isArray(manifest?.skills) ? manifest.skills.map(String) : null
  const declaredNames = (manifestSkills ?? []).map((s) => s.replace(/^\.\/skills\//, ''))
  const expectedNames = portable.map((s) => s.name)
  const manifestMissing = expectedNames.filter((n) => !declaredNames.includes(n))
  const manifestExtra = declaredNames.filter((n) => !expectedNames.includes(n))
  const manifestExplicit = manifestSkills !== null && manifestSkills.every((s) => /^\.\/skills\/[^/]+$/.test(s))

  // The package-root `.mcp.json`: the SAME `mcpServers.quay` member as the tracked declaration. It
  // is a symlink to it in the source package (one policy, no copy) and the builder dereferences it
  // into an assembled package — so a divergence here means a second, drifting MCP declaration.
  const rootMcpPath = path.join(pkgDir, '.mcp.json')
  const rootMcpText = readFileOrNull(rootMcpPath)
  let rootMcp: any = null
  try { rootMcp = rootMcpText === null ? null : JSON.parse(rootMcpText) } catch { rootMcp = null }
  const sameServer = rootMcp !== null && doc !== null &&
    JSON.stringify(rootMcp?.mcpServers?.quay ?? null) === JSON.stringify(entry ?? null)

  ok('codebuddy.packageFiles',
    strictJson && portableDist && hasMcpSubcommand && !machinePath &&
      manifestExplicit && manifestMissing.length === 0 && manifestExtra.length === 0 && sameServer,
    `plugin/codebuddy/mcp_config.json: strictJson=${strictJson}, args=${JSON.stringify(args)}, portable stable dist=${portableDist}, mcp subcommand=${hasMcpSubcommand}, machine-absolute path=${machinePath}; ` +
      `manifest .codebuddy-plugin/plugin.json: explicit ./skills/<name> array=${manifestExplicit}, entries=${manifestSkills?.length ?? 0} (declared ${expectedNames.length})` +
      (manifestMissing.length > 0 ? `, MISSING ${manifestMissing.join(', ')}` : '') +
      (manifestExtra.length > 0 ? `, UNDECLARED ${manifestExtra.join(', ')}` : '') +
      `; package-root .mcp.json same mcpServers.quay=${sameServer}`)

  // The delivered TREE vs the declaration — the reading `plugin validate` cannot give (M1).
  const missing = portable.filter((s) => !exists(path.join(pkgDir, 'skills', s.name, 'SKILL.md')))
  const deliveryOk = settings.set === 'portable' && settings.delivery === 'package'
  ok('codebuddy.skillsDelivered', deliveryOk && missing.length === 0,
    `hosts.codebuddy.skills=${JSON.stringify(settings)}; plugin/codebuddy/skills/ carries ${portable.length - missing.length}/${portable.length} declared skill(s)` +
      (missing.length === 0 ? '' : `; MISSING: ${missing.map((s) => s.name).join(', ')}`) +
      (deliveryOk ? '' : ' (⛔ declaration is not {set:"portable", delivery:"package"} — a `none` host delivers no skill)'))

  // The role is the AUTHORITY claim, and it is the one thing this change must not move: CodeBuddy
  // receives execution-surface SKILLS, not a driver primitive and not cross-session delivery.
  ok('codebuddy.roleInteractive', h?.role === 'interactive',
    `hosts.codebuddy.role=${JSON.stringify(h?.role ?? null)} (must stay "interactive" — the skills run their serial fallbacks; no driver, no cross-session delivery)`)
}

// ── 5. every portable skill declares a Host mapping covering all four skill-delivering hosts ────
{
  const bad: Array<{ name: string; why: string }> = []
  // The required host list follows the DECLARATION's delivery class (plugin/package), plus the
  // canonical "claude code" spelling for Claude: a host that starts receiving skills must appear in
  // every mapping, and a `none` host must not be required (that was the pre-2026-12-15 shape).
  const REQUIRED_HOSTS = ['claude code', ...Object.entries(hosts)
    .filter(([id, v]: [string, any]) => id !== 'claude' && (v?.skills?.delivery === 'plugin' || v?.skills?.delivery === 'package'))
    .map(([id]) => id)]
  for (const s of portable) {
    const text = readFileOrNull(path.join(ROOT, 'plugin', 'skills', s.name, 'SKILL.md'))
    if (text === null) { bad.push({ name: s.name, why: 'unreadable' }); continue }
    const m = text.match(/^##\s+.*Host mapping.*$/im)
    if (!m) { bad.push({ name: s.name, why: 'no "## Host mapping" heading' }); continue }
    // The section body runs to the next `## ` heading (or EOF).
    const start = (m.index || 0) + m[0].length
    const rest = text.slice(start)
    const next = rest.search(/^##\s+/m)
    const body = next >= 0 ? rest.slice(0, next) : rest
    const missingHosts = REQUIRED_HOSTS.filter((hName) => !body.toLowerCase().includes(hName))
    if (missingHosts.length > 0) bad.push({ name: s.name, why: `mapping omits ${missingHosts.join(', ')}` })
  }
  ok('skills.hostMappingCoversAllHosts', bad.length === 0,
    bad.length === 0
      ? `${portable.length}/${portable.length} portable skills map all ${REQUIRED_HOSTS.length} skill-delivering hosts (${REQUIRED_HOSTS.join(', ')})`
      : `${bad.length}/${portable.length} portable skills do not map all hosts: ${bad.map((b) => `${b.name} (${b.why})`).join('; ')}`)
}

// ── 6. agy 24 KB skill-body limit ───────────────────────────────────────────────────────────────
{
  const limit = Number(hosts.agy?.skillBodyLimitBytes || 24000)
  const oversized = portable
    .map((s) => ({ name: s.name, bytes: Buffer.byteLength(readFileOrNull(path.join(ROOT, 'plugin', 'skills', s.name, 'SKILL.md')) || '', 'utf8') }))
    .filter((x) => x.bytes > limit)
  ok('agy.skillBodyLimit', oversized.length === 0,
    oversized.length === 0
      ? `all portable skills <= ${limit} B`
      : `${oversized.length} portable skill(s) exceed agy's ${limit} B loader limit: ${oversized.map((o) => `${o.name}(${o.bytes})`).join(', ')}`)
}

// ── 6b. the portable-skill RUNTIME CLOSURE, on both host package boundaries ──────────────────────
// (task gap-portable-skill-runtime-closure.) A portable skill's prose names plugin tools; the
// publish rewrite turns them into `<plugin root>/scripts/dist/<name>.js` and deletes the raw `.ts`.
// The REPO-side reading is the SOURCE form (`.ts` references, still resolvable in this checkout):
// it proves no skill body names a script that does not exist, which is the precondition for the
// package-boundary derivation (codex-plugin-package.ts build/verify; agy-plugin-install.sh
// stage/verify) to be able to carry the same set. ⛔ The required set is DERIVED from the bodies —
// there is no bundle-name list anywhere; a hard-coded list would drift silently and its drift would
// look exactly like "nothing to carry".
{
  let patterns: RuntimeClosurePatterns | null = null
  try {
    patterns = loadClosurePatterns(hostsJson, hostsPath)
  } catch (err: any) {
    push('codex.runtimeClosure', 'not-evaluated', `cannot read the skillRuntimeClosure declaration: ${err?.message ?? err}`)
    push('agy.runtimeClosure', 'not-evaluated', `cannot read the skillRuntimeClosure declaration: ${err?.message ?? err}`)
  }
  if (patterns) {
    const judge = (name: string, skillRoots: string[], resolveRoots: string[], label: string) => {
      const closure = deriveSkillRuntimeClosure(skillRoots, patterns as RuntimeClosurePatterns)
      if (closure.references === 0) {
        push(name, 'not-evaluated', `${label}: 0 runtime references derived from ${closure.skills} skill(s) — an empty closure cannot judge anything`)
        return
      }
      const unresolved = (rels: string[]) => rels.filter((r) => !resolveRoots.some((root) => exists(path.join(root, r))))
      const missingTs = unresolved(closure.prePublish)
      const missingJs = unresolved(closure.required)
      const missing = [...missingTs, ...missingJs]
      push(
        name,
        missing.length === 0 ? 'passed' : 'failed',
        missing.length === 0
          ? `${label}: ${closure.references} runtime reference(s) in ${closure.carriers.length} file(s) of ${closure.skills} skill(s) resolve (${closure.required.length} published-form + ${closure.prePublish.length} source-form)`
          : `${label}: ${missing.length}/${closure.references} runtime reference(s) do NOT resolve — missing: ${missing.join(', ')}`,
      )
    }
    // Codex: the canonical source tree the artifact is built from.
    judge(
      'codex.runtimeClosure',
      portable.map((s) => path.join(ROOT, 'plugin', 'skills', s.name)),
      [path.join(ROOT, 'plugin')],
      'portable skills (canonical source)',
    )
    // agy: the PACKAGE's own skill entries (symlinks to the canonical source), resolved against the
    // package root first and the sibling plugin root second — an assembled artifact carries the
    // bundles at `<artifact>/scripts/dist`, a source checkout at `<plugin>/scripts`.
    judge(
      'agy.runtimeClosure',
      portable.map((s) => path.join(ROOT, 'plugin', 'agy', 'skills', s.name)),
      [path.join(ROOT, 'plugin', 'agy'), path.join(ROOT, 'plugin')],
      'agy package skill entries',
    )
  }
}

// ── 7. no per-host BRANCH in Core (positional: code + host-literal branch shapes) ────────────────
// ⛔ Not a bare token scan. `quay init` legitimately NAMES the hosts in the install instructions it
// prints (user-facing strings), and a bare `\b(agy|antigravity|codebuddy)\b` over
// comments-masked-only text reports those strings as a branch — a checker judging the wrong
// positions (硬规则 2/3b). The shared predicate in checker-lib judges code positions plus branch
// SHAPES on the host literal. ⛔ The HOST LIST is extended here when a host is declared (the
// CodeBuddy host joined 2026-12-10) — the check NAME is kept so existing consumers keep pointing.
{
  const roots = ['packages/quay/src', 'packages/quay-native/src']
  const HOST_LITERALS = ['agy', 'antigravity', 'codebuddy']
  const hits: string[] = []
  const walk = (dir: string) => {
    let entries: fs.Dirent[] = []
    try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      const p = path.join(dir, e.name)
      if (e.isDirectory()) walk(p)
      else if (/\.(ts|tsx|js|mjs|cjs)$/.test(e.name)) {
        const src = readFileOrNull(p)
        if (src === null) continue
        for (const line of hostNameBranchLines(src, HOST_LITERALS)) hits.push(`${rel(p)}:${line}`)
      }
    }
  }
  for (const r of roots) walk(path.join(ROOT, r))
  ok('core.noAgyBranch', hits.length === 0,
    hits.length === 0 ? `0 ${HOST_LITERALS.join('/')} branch hits in Core (code positions + host-literal branch shapes)` : `${HOST_LITERALS.join('/')} branch hits: ${hits.slice(0, 8).join(', ')}${hits.length > 8 ? ` (+${hits.length - 8} more)` : ''}`)
}

// ── 8. docs + per-host verify entry points ─────────────────────────────────────────────────────
{
  const agents = readFileOrNull(path.join(ROOT, 'AGENTS.md')) || ''
  const claudeDoc = exists(path.join(ROOT, 'CLAUDE.md'))
  const mentionsCodebuddy = /\bCodeBuddy\b/i.test(agents)
  ok('docs.agentsMd', claudeDoc && /\bCodex\b/.test(agents) && /\b(agy|Antigravity)\b/i.test(agents) && mentionsCodebuddy,
    `CLAUDE.md=${claudeDoc}, AGENTS.md mentions Codex=${/\bCodex\b/.test(agents)}, agy=${/\b(agy|Antigravity)\b/i.test(agents)}, CodeBuddy=${mentionsCodebuddy}`)

  const verifyCommands: Array<[string, string]> = Object.entries(hosts).map(([h, v]: [string, any]) => [h, String(v?.verify?.cmd || '')])
  const missingVerify: string[] = []
  for (const [h, cmd] of verifyCommands) {
    const m = cmd.match(/((?:plugin|scripts)\/\S+\.(?:ts|sh|mjs|js))/)
    if (!m || !exists(path.join(ROOT, m[1]))) missingVerify.push(`${h}: ${cmd || '(none)'}`)
  }
  ok('hosts.verifyEntryPoints', missingVerify.length === 0,
    missingVerify.length === 0 ? `${verifyCommands.length}/${verifyCommands.length} verify entry points exist` : `missing verify entry points: ${missingVerify.join('; ')}`)
}

// ── 9. the shipped CLI actually RESOLVES (existence is not runnability) ────────────────────────
{
  // tasks/gap-skill-cli-fallback-hardcodes-author-repo-layout AC9. Every check above judges that
  // referenced FILES exist, and that is why this checker was green on a host where `/drivers` could
  // not run a single command: `start-drivers` fell through to `argv0: quay` and died with ENOENT.
  // The readout below names the file the script would EXECUTE, so a resolution pointing at a
  // nonexistent file is a RED here — and the second check proves that red is reachable.
  // The root anchor is the POINT here, not a defect: this checker judges "what does THIS repo ship
  // for each host", so it must run the `start-drivers.ts` of the repo under `--root`, not its own
  // sibling (a sibling-relative readout would always resolve quay's own tree and could never red for
  // the repo it is judging). `ROOT` is a repo under judgment, never a third-party workspace the
  // driver must serve — the exemption's premise holds.
  const startDrivers = path.join(ROOT, 'plugin', 'scripts', 'start-drivers.ts')  // kernel-sibling-dev-tree-only: dev-tree-only — repo-local plugin/scripts use, not third-party sibling resolution.
  const runReadout = (script: string, extra: string[]): { code: number | null; json: Record<string, unknown> | null } => {
    const r = spawnSync(
      process.execPath,
      ['--no-warnings', '--experimental-strip-types', script, '--print-cli', '--json', '--root', ROOT, ...extra],
      { encoding: 'utf8', timeout: 120_000 },
    )
    let json: Record<string, unknown> | null = null
    try { json = JSON.parse(String(r.stdout ?? '').trim()) as Record<string, unknown> } catch { json = null }
    return { code: r.status, json }
  }
  const entryOf = (j: Record<string, unknown> | null): string | null =>
    typeof j?.entry === 'string' && j.entry !== '' ? j.entry : null

  if (!exists(startDrivers)) {
    // "I could not run the readout" is its own value (硬规则 3b) — ⛔ not a failure of the layout.
    push('cli.startDriversResolves', 'not-evaluated', `no ${rel(startDrivers)} — there is no entry point to resolve`)
    push('cli.startDriversRejectsMissingEntry', 'not-evaluated', 'depends on the reading above, which could not be taken')
  } else {
    const live = runReadout(startDrivers, [])
    const liveEntry = entryOf(live.json)
    // Hoisted out of the templates on purpose: `instrument-failure-check` FAMILY-5 keys off a
    // `state`-worded assertion sharing a line with a JSON carrier path plus a verb of observation,
    // and these detail strings are neither (they relay a readout; they assert nothing about
    // freshness of a snapshot).
    const liveState = live.json === null ? "<no-report>" : String(live.json.state)
    ok('cli.startDriversResolves',
      live.code === 0 && live.json?.state === 'resolved' && liveEntry !== null && exists(liveEntry),
      liveEntry === null
        ? `start-drivers --print-cli named no entry (exit ${String(live.code)}; report ${liveState}) — /drivers would ENOENT`
        : `start-drivers resolves to ${liveEntry} (exists=${exists(liveEntry)}, source ${String(live.json?.source)})`)

    // NEGATIVE CONTROL (硬规则 3b, and the whole point of AC9): a readout that NAMES a file which
    // does not exist must be judged NOT resolved. Without this the assertion above could be
    // satisfied by a checker that only ever prints "PASS". Runs the REAL script (not the fixture
    // stub) so the readout is the production one; `--cli` is the first rung, so `ROOT` is moot.
    const bogus = path.join(ROOT, '.quay', 'definitely-no-such-quay-cli.js')
    const fixture = runReadout(path.join(import.meta.dirname, 'start-drivers.ts'), ['--cli', bogus])
    const fixtureEntry = entryOf(fixture.json)
    const fixtureState = fixture.json === null ? '<no-report>' : String(fixture.json.state)
    const fixtureResolved = fixture.code === 0 && fixture.json?.state === 'resolved' && fixtureEntry !== null && exists(fixtureEntry)
    ok('cli.startDriversRejectsMissingEntry', !exists(bogus) && fixtureResolved === false,
      `fixture --cli ${bogus} ⇒ exit ${String(fixture.code)}, report ${fixtureState}, named entry exists=${fixtureEntry !== null && exists(fixtureEntry)}`)
  }
}

// ── 10. docs: the supported-hosts POINTER (a pointer, never a second declaration) ────────────────
// (task gap-host-docs-supported-hosts-pointer.) The declaration is plugin/hosts.json and the
// install commands' single source is the init skill's printInstallSteps() renderer plus each
// host's own selfcheck; the human-facing docs must POINT at the onboarding guide without copying
// either. ⛔ Three-valued by construction (hard rule 3b): a carrier and/or the guide being
// unreadable is `not-evaluated` naming the file. A boolean here would make "the guide was deleted
// or renamed" indistinguishable from "the pointer is present" — the exact failure this file's
// three-state vocabulary exists to prevent.
{
  const GUIDE = 'docs/references/host-onboarding-new-coding-agent.md'
  const CARRIERS = ['README.md', 'plugin/README.md', 'plugin/skills/init/references/host-install.md']
  const texts = CARRIERS.map((p) => [p, readFileOrNull(path.join(ROOT, p))] as const)
  const guideText = readFileOrNull(path.join(ROOT, GUIDE))
  const unreadable = [...(guideText === null ? [GUIDE] : []), ...texts.filter(([, t]) => t === null).map(([p]) => p)]
  if (unreadable.length > 0) {
    push('docs.supportedHostPointers', 'not-evaluated',
      `cannot read ${unreadable.length}/${CARRIERS.length + 1} doc(s): ${unreadable.join(', ')} — a pointer cannot be judged against a target that is not readable`)
  } else {
    // The predicate is the guide's repo-relative PATH, not a keyword: each carrier must actually
    // name the file (a bare "see the docs" sentence is not a pointer).
    const missing = texts.filter(([, t]) => !(t as string).includes(GUIDE)).map(([p]) => p)
    push('docs.supportedHostPointers', missing.length === 0 ? 'passed' : 'failed',
      missing.length === 0
        ? `${CARRIERS.length}/${CARRIERS.length} docs point at ${GUIDE}, which is readable`
        : `${missing.length}/${CARRIERS.length} docs carry no pointer to ${GUIDE}: ${missing.join(', ')}`)
  }
}

// ── emit ────────────────────────────────────────────────────────────────────────────────────────
function emitAndExit(): never {
  const failed = checks.some((c) => c.state === 'failed')
  const notEval = checks.some((c) => c.state === 'not-evaluated')
  const verdict = failed ? 'incompatible' : notEval ? 'not-evaluated' : 'compatible'
  const exit = failed ? 1 : notEval ? 3 : 0
  if (AS_JSON) {
    process.stdout.write(JSON.stringify({ root: ROOT, verdict, exit, checks }, null, 2) + '\n')
  } else {
    console.log(`host-parity-check — root: ${ROOT}`)
    for (const c of checks) {
      const mark = c.state === 'passed' ? 'PASS' : c.state === 'failed' ? 'FAIL' : 'NOT-EVALUATED'
      console.log(`  ${mark.padEnd(14)} ${c.name}: ${c.detail}`)
    }
    console.log(`\n=== RESULT: ${verdict.toUpperCase()} (exit ${exit}) ===`)
  }
  process.exit(exit)
}

emitAndExit()
