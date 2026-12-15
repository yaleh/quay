#!/usr/bin/env node --experimental-strip-types
/**
 * codebuddy-plugin-package.ts — build/verify the CodeBuddy installable package.
 * (task gap-codebuddy-skill-package-parity, AC3/AC4; human ruling 2026-12-15, option C.)
 *
 * ── WHY THIS EXISTS ────────────────────────────────────────────────────────────────────────────
 * CodeBuddy became a SKILL-DELIVERY host on 2026-12-15 (`hosts.codebuddy.skills = {set:"portable",
 * delivery:"package"}`), after Phase 1 measured six delivery arms as passed in isolated roots
 * (docs/evidence/codebuddy-skill-delivery-measurement.json). Two facts from that measurement drive
 * this file:
 *
 *   1. `codebuddy plugin validate` does NOT check that a manifest's skill directories exist (M1
 *      negative control: a manifest naming `./skills/__does_not_exist__` still printed
 *      `valid:true`, exit 0). A green validator therefore says NOTHING about delivery — the package
 *      is judged here by the DECLARED-vs-PRESENT set, never by the validator.
 *   2. The manifest's `skills` is an EXPLICIT PATH ARRAY (`["./skills/<name>", …]`), not a glob
 *      (measured on 2.191.2 against the official `cloudbase` plugin). So "the skills array" is a
 *      surface that can silently disagree with the directories — exactly what `verify` reads.
 *
 * ── ONE LIST, NO SECOND SOURCE (硬规则 5b / DIR-028) ───────────────────────────────────────────
 * The skill set is DERIVED from `plugin/hosts.json` → `portableSkills`, the same list the Codex
 * builder, the agy installer, the parity checker and the two stage-1 selfchecks read. ⛔ There is
 * no hand-written skill list in this file, and `build` writes the manifest FROM the declaration —
 * a package that listed a different set could not be produced by this tool at all.
 *
 * The runtime closure (`skillRuntimeClosure`) and the `references/` pointer closure are the SAME
 * declaration strings the agy installer and host-parity-check read; this file adds no regex of its
 * own (that duplication is what `gap-portable-skill-runtime-closure` deleted for the other three).
 *
 * ── SOURCE PACKAGE vs ASSEMBLED PACKAGE ───────────────────────────────────────────────────────
 * `plugin/codebuddy/` is the SOURCE package: its `skills/<name>` entries are symlinks to
 * `plugin/skills/<name>` (one policy, no copied bodies — the agy layout), and `.mcp.json` is a
 * symlink to the tracked `mcp_config.json` (one MCP declaration, so it cannot drift from itself).
 * `build` produces the ASSEMBLED package: real files, dereferenced, self-contained — what
 * `codebuddy plugin install` is given. The two are judged by the same `verify`, with one difference
 * that must not be papered over: an assembled package must resolve its runtime closure against
 * ITSELF (`--self-contained`), while the source package may resolve against the sibling
 * `plugin/` root (its bodies are still in pre-publish `.ts` form there).
 *
 * ── THREE-VALUED (硬规则 3b) ────────────────────────────────────────────────────────────────────
 * A check that could not take its reading is `not-evaluated` and the exit is 3 — never folded into
 * `passed`. A zero-derived closure (`0 runtime references`, `0 references/ pointers`) is
 * `not-evaluated`: "nothing to carry" and "we could not read the bodies" must not look the same.
 *
 * Usage:
 *   node --experimental-strip-types plugin/scripts/codebuddy-plugin-package.ts verify [options]
 *   node --experimental-strip-types plugin/scripts/codebuddy-plugin-package.ts build --out <dir> [options]
 *
 *   verify:  --package <dir>   package to judge (default: <root>/plugin/codebuddy)
 *   build:   --out <dir>       directory to assemble into (must not be inside the repo's plugin/)
 *   both:    --root <dir>      repo root (default: this script's repo)
 *            --hosts <file>    declaration (default: <root>/plugin/hosts.json)
 *            --self-contained  judge as an ASSEMBLED package: the runtime closure must resolve
 *                              inside the package itself, with no sibling plugin root allowed
 *            --json            machine-readable report
 *
 * Exit: 0 = every check passed · 1 = at least one failed · 2 = usage · 3 = not-evaluated available
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs as baseParseArgs, helpExit, isDirectEntrySafe, readJsonOrNull } from './gate-script-base.ts'
import {
  deriveSkillRuntimeClosure,
  loadClosurePatterns,
  type RuntimeClosure,
  type RuntimeClosurePatterns,
} from './codex-plugin-package.ts'

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
const STABLE_DIST_PREFIX = '~/.local/share/quay/'
const MANIFEST_REL = path.join('.codebuddy-plugin', 'plugin.json')

type State = 'passed' | 'failed' | 'not-evaluated'
interface Check { name: string; state: State; detail: string }

export interface PackageConfig {
  /** canonical skill directory names, in declaration order */
  skills: string[]
  /** `plugin/hosts.json` absolute path (reported, never re-derived) */
  configPath: string
  closure: RuntimeClosurePatterns
}

// ── the declaration ─────────────────────────────────────────────────────────────────────────────

/** Read the declaration this package is built from. Throws on anything it cannot judge: a
 *  partially-read list must never become "the skill set" (硬规则 3b). */
export function loadConfig(configPath: string): PackageConfig {
  const raw = readJsonOrNull<any>(configPath)
  if (raw === null) throw new Error(`${configPath} is unreadable or not JSON`)
  if (!Array.isArray(raw.portableSkills) || raw.portableSkills.length === 0) {
    throw new Error(`${configPath}: portableSkills must be a non-empty array`)
  }
  const skills: string[] = raw.portableSkills.map((entry: any, i: number) => {
    if (!entry || typeof entry.name !== 'string' || entry.name.trim() === '') {
      throw new Error(`${configPath}: portableSkills[${i}] has no string name`)
    }
    return entry.name
  })
  const dupe = skills.find((n, i) => skills.indexOf(n) !== i)
  if (dupe) throw new Error(`${configPath}: ${dupe} is declared twice`)
  const delivery = raw.hosts?.codebuddy?.skills
  if (delivery?.set !== 'portable' || delivery?.delivery !== 'package') {
    throw new Error(
      `${configPath}: hosts.codebuddy.skills is ${JSON.stringify(delivery ?? null)} — this builder only serves a host declared {set:"portable", delivery:"package"}`,
    )
  }
  // The closure patterns are shared verbatim with the agy installer and host-parity-check.
  const closure = loadClosurePatterns(raw, configPath)
  return { skills, configPath, closure }
}

// ── the references/ pointer closure ─────────────────────────────────────────────────────────────
//
// A skill body saying "Read `references/x.md` when …" is a POINTER; if the file did not travel with
// the skill, an agent follows it and finds nothing. The set is DERIVED from the bodies with the
// pattern declared in plugin/hosts.json (`skillRuntimeClosure.references`, added 2026-12-15 so this
// file adds no hand-written regex — the agy installer reads the same string).
//
// ⛔ The leading character class is what keeps a REPO document (`docs/references/ownership.md`)
// from counting: only a `references/` that is NOT preceded by a path character is skill-relative.
export interface ReferenceClosure {
  /** per skill: the skill-relative `references/...md` paths its body points at */
  bySkill: Record<string, string[]>
  /** every pointer occurrence across the package's skills */
  references: number
}

function loadReferencePattern(configPath: string): RegExp {
  const raw = readJsonOrNull<any>(configPath)
  const value = raw?.skillRuntimeClosure?.references
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(
      `${configPath}: skillRuntimeClosure.references must be a non-empty pattern string — without it the references closure cannot be derived (a hand-written regex here would be the second copy this declaration exists to prevent)`,
    )
  }
  return new RegExp(value, 'g')
}

export function deriveReferenceClosure(skillDirs: Array<{ name: string; dir: string }>, pattern: RegExp): ReferenceClosure {
  const bySkill: Record<string, string[]> = {}
  let references = 0
  for (const { name, dir } of skillDirs) {
    let text: string
    try {
      text = fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8')
    } catch {
      continue
    }
    const found = new Set<string>()
    for (const m of text.matchAll(pattern)) {
      // The match may carry ONE leading character (the `(^|[^…])` arm); the pointer starts at the
      // literal `references/`.
      const idx = m[0].indexOf('references/')
      if (idx < 0) continue
      found.add(m[0].slice(idx))
      references++
    }
    bySkill[name] = [...found].sort()
  }
  return { bySkill, references }
}

// ── verify ──────────────────────────────────────────────────────────────────────────────────────

export interface VerifyOptions {
  packageDir: string
  config: PackageConfig
  /** ASSEMBLED-package judgement: the runtime closure must resolve inside the package itself. */
  selfContained: boolean
  /** sibling plugin root the SOURCE package resolves its pre-publish `.ts` references against. */
  siblingPluginRoot: string | null
}

export interface VerifyResult {
  checks: Check[]
  state: State
  exit: 0 | 1 | 3
}

function readManifest(packageDir: string): any {
  return readJsonOrNull<any>(path.join(packageDir, MANIFEST_REL))
}

function skillFrontmatter(skillFile: string): { name: string | null; hasDescription: boolean } {
  let text = ''
  try {
    text = fs.readFileSync(skillFile, 'utf8')
  } catch {
    return { name: null, hasDescription: false }
  }
  const name = text.match(/^name:\s*(\S+)\s*$/m)
  return { name: name ? name[1] : null, hasDescription: /^description:\s*\S/m.test(text) }
}

export function verifyPackage(opts: VerifyOptions): VerifyResult {
  const checks: Check[] = []
  const push = (name: string, state: State, detail: string) => checks.push({ name, state, detail })
  const pkg = path.resolve(opts.packageDir)
  const expected = opts.config.skills

  // ── 1. the manifest: an EXPLICIT path array that equals the declaration ──────────────────────
  const manifest = readManifest(pkg)
  if (manifest === null) {
    push('package.manifest', 'failed', `${path.join(pkg, MANIFEST_REL)} is missing or not JSON — CodeBuddy reads the manifest at .codebuddy-plugin/plugin.json`)
  } else {
    const rawSkills = manifest.skills
    const asArray: string[] = Array.isArray(rawSkills) ? rawSkills.map(String) : []
    const declaredNames = asArray.map((s) => s.replace(/^\.\/skills\//, ''))
    const missingFromManifest = expected.filter((n) => !declaredNames.includes(n))
    const extraInManifest = declaredNames.filter((n) => !expected.includes(n))
    const notExplicitPath = asArray.filter((s) => !/^\.\/skills\/[^/]+$/.test(s))
    const okShape = Array.isArray(rawSkills) && notExplicitPath.length === 0
    push('package.manifestSkills',
      okShape && missingFromManifest.length === 0 && extraInManifest.length === 0 ? 'passed' : 'failed',
      okShape
        ? `manifest skills is an explicit path array of ${asArray.length} entr(y/ies); declaration has ${expected.length}` +
          (missingFromManifest.length ? `; MISSING: ${missingFromManifest.join(', ')}` : '') +
          (extraInManifest.length ? `; UNDECLARED: ${extraInManifest.join(', ')}` : '')
        : `manifest skills must be an explicit ["./skills/<name>"] array (measured form, 2.191.2), got ${JSON.stringify(rawSkills ?? null)}` +
          (notExplicitPath.length ? `; entries that are not ./skills/<name>: ${notExplicitPath.join(', ')}` : ''))
    push('package.manifestIdentity',
      typeof manifest.name === 'string' && manifest.name.trim() !== '' && typeof manifest.version === 'string' && manifest.version.trim() !== ''
        ? 'passed' : 'failed',
      `name=${JSON.stringify(manifest.name ?? null)}, version=${JSON.stringify(manifest.version ?? null)} (an install closure compares the version against the host's own plugin list)`)
  }

  // ── 2. the delivered TREE vs the declaration ─────────────────────────────────────────────────
  const skillsDir = path.join(pkg, 'skills')
  const present = (() => {
    try {
      return fs.readdirSync(skillsDir, { withFileTypes: true })
        .filter((e) => e.isDirectory() || e.isSymbolicLink())
        .map((e) => e.name)
        .sort()
    } catch {
      return null
    }
  })()
  if (present === null) {
    push('package.skillsDelivered', 'failed', `${skillsDir} is missing — the package carries no skills at its root`)
    push('package.skillFrontmatter', 'not-evaluated', 'there is no delivered tree to read frontmatter from')
  } else {
    const missing = expected.filter((n) => !present.includes(n))
    const extra = present.filter((n) => !expected.includes(n))
    push('package.skillsDelivered',
      missing.length === 0 && extra.length === 0 ? 'passed' : 'failed',
      `${present.length - extra.length}/${expected.length} declared skills present` +
        (missing.length ? `; MISSING: ${missing.join(', ')}` : '') +
        (extra.length ? `; UNDECLARED: ${extra.join(', ')}` : ''))
    // The package uses the CANONICAL names (no `packageName` rename, the agy policy): CodeBuddy
    // 2.191.2 was measured only with canonical folders, so a rename would be an UNMEASURED surface
    // rather than a supported one. A folder/`name:` mismatch is a named failure, never a warning.
    const bad: string[] = []
    for (const name of expected) {
      if (!present.includes(name)) continue
      const fm = skillFrontmatter(path.join(skillsDir, name, 'SKILL.md'))
      if (fm.name === null) bad.push(`${name}: no frontmatter name:`)
      else if (fm.name !== name) bad.push(`${name}: frontmatter name is ${fm.name} (canonical folders only — no packageName rename on this host)`)
      else if (!fm.hasDescription) bad.push(`${name}: no frontmatter description:`)
    }
    push('package.skillFrontmatter', bad.length === 0 ? 'passed' : 'failed',
      bad.length === 0
        ? `${expected.filter((n) => present.includes(n)).length}/${expected.length} delivered skills carry a matching name: and a description:`
        : `${bad.length} delivered skill(s) unreadable/incomplete: ${bad.join('; ')}`)
  }

  // ── 3. the RUNTIME CLOSURE, derived from the delivered bodies ────────────────────────────────
  const deliveredDirs = expected.filter((n) => present?.includes(n)).map((n) => path.join(skillsDir, n))
  const closure: RuntimeClosure = deriveSkillRuntimeClosure(deliveredDirs, opts.config.closure)
  if (closure.references === 0) {
    push('package.runtimeClosure', 'not-evaluated',
      `0 runtime references derived from ${closure.skills} delivered skill(s) — an empty closure cannot judge this package`)
  } else {
    const resolveRoots = opts.selfContained
      ? [pkg]
      : [pkg, ...(opts.siblingPluginRoot ? [opts.siblingPluginRoot] : [])]
    const missing: string[] = []
    for (const rel of [...closure.required, ...closure.prePublish]) {
      if (!resolveRoots.some((root) => fs.existsSync(path.join(root, rel)))) missing.push(rel)
    }
    push('package.runtimeClosure', missing.length === 0 ? 'passed' : 'failed',
      missing.length === 0
        ? `${closure.references} runtime reference(s) in ${closure.carriers.length} file(s) of ${closure.skills} skill(s) resolve against ${resolveRoots.length === 1 ? 'the package itself' : `${resolveRoots.length} roots (package + sibling plugin root)`} (${closure.required.length} published-form + ${closure.prePublish.length} source-form)`
        : `${missing.length} runtime reference(s) do NOT resolve: ${missing.join(', ')}${opts.selfContained ? ' — an ASSEMBLED package must carry its own runtime files' : ''}`)
  }

  // ── 4. the `references/` pointer closure ────────────────────────────────────────────────────
  let refClosure: ReferenceClosure | null = null
  try {
    const pattern = loadReferencePattern(opts.config.configPath)
    refClosure = deriveReferenceClosure(expected.map((n) => ({ name: n, dir: path.join(skillsDir, n) })), pattern)
    const dead: string[] = []
    for (const [name, refs] of Object.entries(refClosure.bySkill)) {
      for (const ref of refs) {
        if (!fs.existsSync(path.join(skillsDir, name, ref))) dead.push(`${name} -> ${ref}`)
      }
    }
    if (refClosure.references === 0) {
      push('package.referencesClosure', 'not-evaluated',
        '0 references/ pointers derived from the delivered skill bodies — nothing to resolve (⛔ not a pass)')
    } else {
      push('package.referencesClosure', dead.length === 0 ? 'passed' : 'failed',
        dead.length === 0
          ? `${refClosure.references} references/ pointer(s) across ${Object.values(refClosure.bySkill).filter((r) => r.length > 0).length} skill(s) resolve inside their own skill directory`
          : `${dead.length}/${refClosure.references} references/ pointer(s) point at a file that did not travel: ${dead.join(', ')}`)
    }
  } catch (err: any) {
    push('package.referencesClosure', 'not-evaluated', `the references/ closure could not be derived: ${err?.message ?? err}`)
  }

  // ── 5. the MCP declaration: ONE content, two files ──────────────────────────────────────────
  const mcpTracked = path.join(pkg, 'mcp_config.json')
  const mcpPackage = path.join(pkg, '.mcp.json')
  const readStrict = (file: string): { text: string | null; doc: any; strict: boolean } => {
    let text: string | null = null
    try { text = fs.readFileSync(file, 'utf8') } catch { text = null }
    let doc: any = null
    try { doc = text === null ? null : JSON.parse(text) } catch { doc = null }
    const strict = text !== null && doc !== null && !/^\s*(?:\/\/|\/\*)/m.test(text)
    return { text, doc, strict }
  }
  const tracked = readStrict(mcpTracked)
  const packaged = readStrict(mcpPackage)
  const entryArgs = (doc: any): string[] => (Array.isArray(doc?.mcpServers?.quay?.args) ? doc.mcpServers.quay.args.map(String) : [])
  const stableDist = (doc: any) => entryArgs(doc)[0] === `${STABLE_DIST_PREFIX}quay.js` && entryArgs(doc).includes('mcp')
  const machinePath = (text: string | null) => text !== null && /"(?:\/(?:home|Users|data|tmp)\/)/.test(text)
  const identicalContent = tracked.doc !== null && packaged.doc !== null &&
    JSON.stringify(tracked.doc?.mcpServers?.quay ?? null) === JSON.stringify(packaged.doc?.mcpServers?.quay ?? null)
  push('package.mcpDeclaration',
    tracked.strict && packaged.strict && stableDist(tracked.doc) && stableDist(packaged.doc) && !machinePath(tracked.text) && !machinePath(packaged.text) && identicalContent
      ? 'passed' : 'failed',
    `.mcp.json present=${packaged.text !== null} strict=${packaged.strict}; mcp_config.json strict=${tracked.strict}; stable dist (both)=${stableDist(tracked.doc)}/${stableDist(packaged.doc)}; no machine-absolute path=${!machinePath(tracked.text) && !machinePath(packaged.text)}; same mcpServers.quay=${identicalContent}`)

  const failed = checks.some((c) => c.state === 'failed')
  const notEval = checks.some((c) => c.state === 'not-evaluated')
  const state: State = failed ? 'failed' : notEval ? 'not-evaluated' : 'passed'
  return { checks, state, exit: failed ? 1 : notEval ? 3 : 0 }
}

// ── build: repo → assembled package ────────────────────────────────────────────────────────────

export interface BuildResult {
  packageDir: string
  skills: string[]
  runtimeClosure: string[]
  references: number
  version: string
}

/** Assemble a SELF-CONTAINED package (real files, symlinks dereferenced) from the repo tree.
 *  Fails closed on: an absent declared skill, a skill whose frontmatter cannot identify it, a
 *  runtime reference the repo does not carry, or an output directory inside the repo's plugin/. */
export function buildPackage(opts: { root: string; outDir: string; config: PackageConfig }): BuildResult {
  const root = path.resolve(opts.root)
  const pluginRoot = path.join(root, 'plugin')
  const outDir = path.resolve(opts.outDir)
  const relToPlugin = path.relative(pluginRoot, outDir)
  if (relToPlugin === '' || (!relToPlugin.startsWith('..') && !path.isAbsolute(relToPlugin))) {
    throw new Error(`--out must NOT be inside ${pluginRoot} (${outDir}); the repo tree is an INPUT — an assembled package is a different artifact`)
  }

  const sourceManifest = readManifest(path.join(pluginRoot, 'codebuddy'))
  if (sourceManifest === null) throw new Error(`${path.join(pluginRoot, 'codebuddy', MANIFEST_REL)} is unreadable — the source package's identity (name/version) comes from it`)
  if (typeof sourceManifest.version !== 'string' || sourceManifest.version.trim() === '') {
    throw new Error(`${path.join(pluginRoot, 'codebuddy', MANIFEST_REL)}: no "version" — the install closure compares it against the host's plugin list`)
  }

  fs.rmSync(outDir, { recursive: true, force: true })
  fs.mkdirSync(path.join(outDir, 'skills'), { recursive: true })
  fs.mkdirSync(path.join(outDir, '.codebuddy-plugin'), { recursive: true })

  // 1. the declared skills, DEREFERENCED (the host's installer is not assumed to follow a symlink
  //    that escapes the package root — agy's does not, measured 2025-12 / agy 1.5.22).
  for (const name of opts.config.skills) {
    const srcDir = path.join(pluginRoot, 'skills', name)
    if (!fs.existsSync(path.join(srcDir, 'SKILL.md'))) {
      throw new Error(`declared skill ${name}: ${srcDir}/SKILL.md is absent — the declaration and the repo tree disagree (refusing to ship a package missing ${name})`)
    }
    const destDir = path.join(outDir, 'skills', name)
    fs.cpSync(srcDir, destDir, { recursive: true, dereference: true })
    const fm = skillFrontmatter(path.join(destDir, 'SKILL.md'))
    if (fm.name !== name) throw new Error(`declared skill ${name}: copied SKILL.md frontmatter name is ${JSON.stringify(fm.name)} (canonical folders only)`)
    if (!fm.hasDescription) throw new Error(`declared skill ${name}: copied SKILL.md carries no description: line`)
  }

  // 2. the RUNTIME CLOSURE, derived from the bodies just copied — every referenced file is copied
  //    from the repo plugin root so the assembled package can resolve its own skill scripts.
  const closure = deriveSkillRuntimeClosure(opts.config.skills.map((n) => path.join(outDir, 'skills', n)), opts.config.closure)
  if (closure.references === 0) {
    throw new Error(`0 runtime references derived from the ${opts.config.skills.length} copied skill(s) — an empty closure cannot judge this package (硬规则 3b)`)
  }
  for (const rel of [...closure.required, ...closure.prePublish]) {
    const src = path.join(pluginRoot, rel)
    let stat: fs.Stats | null = null
    try { stat = fs.statSync(src) } catch { stat = null }
    if (!stat || !stat.isFile()) {
      throw new Error(`the repo does not carry the skill runtime file '${rel}' (looked at ${src}) — refusing to ship a package whose skill bodies point at a file it does not carry`)
    }
    const dest = path.join(outDir, rel)
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.copyFileSync(src, dest)
  }

  // 3. the manifest FROM the declaration (this file owns no list) and the MCP declaration.
  fs.writeFileSync(path.join(outDir, MANIFEST_REL), `${JSON.stringify({
    name: sourceManifest.name,
    version: sourceManifest.version,
    description: sourceManifest.description,
    skills: opts.config.skills.map((n) => `./skills/${n}`),
  }, null, 2)}\n`, 'utf8')
  const mcpText = fs.readFileSync(path.join(pluginRoot, 'codebuddy', 'mcp_config.json'), 'utf8')
  fs.writeFileSync(path.join(outDir, '.mcp.json'), mcpText, 'utf8')
  fs.writeFileSync(path.join(outDir, 'mcp_config.json'), mcpText, 'utf8')

  // 4. the assembled package must pass the SELF-CONTAINED judgement it will be installed as.
  const judged = verifyPackage({
    packageDir: outDir,
    config: opts.config,
    selfContained: true,
    siblingPluginRoot: null,
  })
  if (judged.exit !== 0) {
    const red = judged.checks.filter((c) => c.state !== 'passed').map((c) => `${c.name}: ${c.detail}`)
    throw new Error(`the assembled package does not pass its own verify:\n  - ${red.join('\n  - ')}`)
  }

  const refPattern = loadReferencePattern(opts.config.configPath)
  const refs = deriveReferenceClosure(opts.config.skills.map((n) => ({ name: n, dir: path.join(outDir, 'skills', n) })), refPattern)
  return {
    packageDir: outDir,
    skills: opts.config.skills,
    runtimeClosure: [...closure.required, ...closure.prePublish].sort(),
    references: refs.references,
    version: sourceManifest.version,
  }
}

// ── CLI ────────────────────────────────────────────────────────────────────────────────────────

const USAGE = [
  'codebuddy-plugin-package — build/verify the CodeBuddy installable package',
  '',
  'usage: node --experimental-strip-types plugin/scripts/codebuddy-plugin-package.ts <verify|build> [options]',
  '',
  '  verify  --package <dir>    package to judge (default: <root>/plugin/codebuddy)',
  '  build   --out <dir>        assemble a SELF-CONTAINED package into <dir>',
  '',
  '  --root <dir>        repo root (default: this script\'s repo)',
  '  --hosts <file>      declaration (default: <root>/plugin/hosts.json)',
  '  --self-contained    judge an ASSEMBLED package: the runtime closure must resolve inside it',
  '  --json              machine-readable report',
  '',
  'Exit: 0 = every check passed · 1 = at least one failed · 2 = usage / unreadable input',
  '      3 = a check could not be evaluated (the reading is absent, not satisfied)',
].join('\n')

// ⛔ GUARDED CLI, because this module is ALSO a library: codebuddy-plugin-install.ts imports
// verifyPackage / buildPackage / loadConfig from it. Unguarded, the import would parse the
// IMPORTER's argv against THIS file's flag set and exit 2 on `--dry-run` (the exact failure that
// added this guard). Same idiom as codex-plugin-package.ts.
function main(argv: string[]): number {
  const parsed = baseParseArgs([process.execPath, 'codebuddy-plugin-package.ts', ...argv], {
    minArgs: 0,
    usage: '<verify|build> [--package <dir>] [--out <dir>] [--root <dir>] [--hosts <file>] [--self-contained] [--json]',
    flags: {
      package: { type: 'string' },
      out: { type: 'string' },
      root: { type: 'string' },
      hosts: { type: 'string' },
      'self-contained': { type: 'boolean' },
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

  const VERB = parsed.args[0] ?? 'verify'
  if (VERB !== 'verify' && VERB !== 'build') {
    console.error(`codebuddy-plugin-package: unknown verb ${JSON.stringify(VERB)} (expected verify|build)\n\n${USAGE}`)
    return 2
  }
  const AS_JSON = parsed.flags.json === true
  const ROOT = path.resolve(typeof parsed.flags.root === 'string' ? parsed.flags.root : path.join(SCRIPT_DIR, '..', '..'))
  const HOSTS = typeof parsed.flags.hosts === 'string' ? path.resolve(parsed.flags.hosts) : path.join(ROOT, 'plugin', 'hosts.json')

function emit(report: Record<string, unknown>, exit: number): number {
  if (AS_JSON) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
  } else {
    const checks = (report.checks as Check[] | undefined) ?? []
    console.log(`codebuddy-plugin-package — ${String(report.verb)} ${String(report.packageDir ?? report.outDir ?? '')}`)
    if (typeof report.error === 'string') console.log(`  ERROR          ${String(report.error)}`)
    for (const c of checks) {
      const mark = c.state === 'passed' ? 'PASS' : c.state === 'failed' ? 'FAIL' : 'NOT-EVALUATED'
      console.log(`  ${mark.padEnd(14)} ${c.name}: ${c.detail}`)
    }
    if (report.built) {
      const b = report.built as BuildResult
      console.log(`  built ${b.skills.length} skill(s), ${b.runtimeClosure.length} runtime file(s), ${b.references} references/ pointer(s), version ${b.version}`)
    }
    console.log(`\n=== RESULT: ${String(report.verdict).toUpperCase()} (exit ${exit}) ===`)
  }
  return exit
}

let config: PackageConfig
try {
  config = loadConfig(HOSTS)
} catch (err: any) {
  return emit({ verb: VERB, verdict: 'not-evaluated', exit: 3, hosts: HOSTS, error: err?.message ?? String(err), checks: [] }, 3)
}

if (VERB === 'build') {
  const out = typeof parsed.flags.out === 'string' ? path.resolve(parsed.flags.out) : null
  if (out === null) {
    console.error(`codebuddy-plugin-package build: --out <dir> is required (the repo's plugin/ tree is an input, never the output)\n\n${USAGE}`)
    return 2
  }
  try {
    const built = buildPackage({ root: ROOT, outDir: out, config })
    const judged = verifyPackage({ packageDir: out, config, selfContained: true, siblingPluginRoot: null })
    return emit({ verb: 'build', verdict: judged.state, exit: judged.exit, hosts: HOSTS, outDir: out, packageDir: out, built, checks: judged.checks }, judged.exit)
  } catch (err: any) {
    return emit({ verb: 'build', verdict: 'failed', exit: 1, hosts: HOSTS, outDir: out, error: err?.message ?? String(err), checks: [] }, 1)
  }
}

const packageDir = typeof parsed.flags.package === 'string' ? path.resolve(parsed.flags.package) : path.join(ROOT, 'plugin', 'codebuddy')
const result = verifyPackage({
  packageDir,
  config,
  selfContained: parsed.flags['self-contained'] === true,
  siblingPluginRoot: path.join(ROOT, 'plugin'),
})
return emit({ verb: 'verify', verdict: result.state, exit: result.exit, hosts: HOSTS, packageDir, checks: result.checks }, result.exit)
}

// `process.exitCode` (not the exit primitive): a piped stdout must be allowed to flush — the
// stdout-truncation guard (plugin/test/stdout-pipe-exit-guard.test.mjs) ratchets this class.
if (isDirectEntrySafe('codebuddy-plugin-package')) process.exitCode = main(process.argv.slice(2))
