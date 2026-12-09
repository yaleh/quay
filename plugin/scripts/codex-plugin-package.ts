#!/usr/bin/env node
// codex-plugin-package.ts — the ONE mechanism that turns an assembled plugin artifact into an
// INSTALLABLE Codex plugin package, installs it, and verifies the install against the live Codex CLI.
//
// (tasks/gap-codex-skills-pack-parity-and-install-loop, human 2026-12-03.)
//
// ── WHY THIS EXISTS ──────────────────────────────────────────────────────────────────────────────
// The publish flow used to copy four skills into the artifact's `.codex-plugin/skills/` directory.
// MEASURED 2026-12-03 with an isolated CODEX_HOME: codex reads a plugin's skills from the PACKAGE
// ROOT `skills/` (resolved against `.codex-plugin/plugin.json`'s `"skills"` field), and a skill
// placed ONLY under `.codex-plugin/skills/` never appears in `codex debug prompt-input`. So the
// published Codex surface was a dead directory: every install stayed on a frozen 4-skill generation
// while the Claude Code channel moved on (codex cache 0.30.1 / 4 skills vs claude cache 0.31.1 /
// 14 skills). There was also no script at all that could reproduce the hand-assembled
// `~/.codex/quay-marketplace/plugins/quay` package (mtime 2026-11-01).
//
// This tool closes both halves:
//   build    assemble a Codex PACKAGE ROOT from an assembled artifact: `.codex-plugin/plugin.json`
//            (`"skills": "./skills/"`), the codex-form `.mcp.json` (package root + `.codex-plugin/`),
//            and `skills/<include>/` EXACTLY as `plugin/hosts.json` declares. The dead
//            `.codex-plugin/skills/` directory is never produced.
//   verify   offline structural judgment of a package root (include set exact, excluded absent,
//            mcp form, plugin.json shape) — the value can be false, and it names every failure.
//   install  materialise the package into a Codex marketplace, sync the stable dist, register it
//            with `codex plugin add`, and then VERIFY the install against the LIVE CLI: the version
//            `codex plugin list` reports, the installed cache-root `skills/` set, `codex mcp list`,
//            and the skill names `codex debug prompt-input` actually renders.
//
// ── THE SKILL LIST IS DATA, NOT CODE ────────────────────────────────────────────────────────────
// `plugin/hosts.json` is the single declaration (portableSkills = include, hostOnlySkills =
// exclude-with-reasons). This module and the tests both read it; there is no second copy. An
// excluded skill that appears in the built package reds; an include entry whose reason-carrying
// exclusion it contradicts reds too.
//
// ── THE RUNTIME CLOSURE IS DERIVED FROM THE SKILLS, NOT LISTED ─────────────────────────────────
// A portable skill's prose names plugin tools; the publish rewrite turns those into
// `${CLAUDE_PLUGIN_ROOT}/scripts/dist/<name>.js` and DELETES the raw `.ts`. `build` therefore
// re-derives the required runtime set from the skill bodies it just copied and copies each file
// from the artifact root into the package; `verify` re-derives it from the package and names every
// missing plugin-root-relative path. The patterns are the ONE declaration in
// `plugin/hosts.json` → `skillRuntimeClosure`, shared with `agy-plugin-install.sh` (硬规则 5b:
// one text, two readers — never a second hand-written regex). No bundle-name list exists anywhere.
//
// ── THREE-VALUED, NEVER BOOLEAN (硬规则 3b) ──────────────────────────────────────────────────────
// Every judgment here returns a LIST of failures (empty = pass). A reading that cannot be taken —
// the codex CLI is absent, `codex debug prompt-input` produced no JSON, the installed cache is
// missing — is reported as its own named failure, never folded into "looks fine". The CLI exits 1
// with `CAUSE=<token>` lines so a caller can see which half could not be evaluated.
//
// Usage:
//   node --experimental-strip-types plugin/scripts/codex-plugin-package.ts build \
//        --artifact <assembled artifact root> --out <dir> [--config <hosts.json>] \
//        [--codex-mcp <codex .mcp.json>] [--json]
//   node --experimental-strip-types plugin/scripts/codex-plugin-package.ts verify \
//        --package <package root> [--config <hosts.json>] [--json]
//   node --experimental-strip-types plugin/scripts/codex-plugin-package.ts install \
//        --package <package root> --dist-root <artifact root> [--codex-home <dir>] \
//        [--marketplace <name>] [--config <file>] [--mcp-sync <codex-mcp-sync.sh>] [--json]
//   node --experimental-strip-types plugin/scripts/codex-plugin-package.ts --help
//
// Exit: 0 = the requested judgment holds · 1 = it does not (every failure listed) · 2 = usage error
//       or an input this tool cannot read (NOT-EVALUATED, reported as its own CAUSE).

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { walkFiles } from "./fs-walk.ts";
import { isDirectEntrySafe } from "./gate-script-base.ts";
import { repoRoot } from "./repo-root.ts";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_MARKETPLACE = "quay-local";
const STABLE_DIST_PREFIX = "~/.local/share/quay/";
const SKILLS_HEADING = "### Available skills";

// ── the declaration (`plugin/hosts.json`) ────────────────────────────────────────────────────────
//
// The Codex package's include/exclude lists are NOT a separate file: they are the SAME
// `portableSkills` / `hostOnlySkills` declarations that drive every other host (task
// gap-host-skills-single-source). `portableSkills[].name` is the source directory under
// plugin/skills/, `packageName` (when present) is the directory name inside the package (the
// Codex package renames init -> quay-init); `hostOnlySkills` keys are the skills deliberately not
// carried, each with the reason it is host-only.

export interface SkillEntry {
  /** directory name inside the package's root `skills/` (and the name codex renders after `quay:`) */
  name: string;
  /** directory under plugin/skills/ (defaults to `name`) */
  source: string;
}

export interface SkillExclusion {
  name: string;
  reason: string;
}

export interface CodexSkillsConfig {
  packageRootSkills: string;
  codexMcpSource: string;
  include: SkillEntry[];
  exclude: SkillExclusion[];
  /** the plugin/hosts.json `skillRuntimeClosure` patterns (ONE declaration, shared with the agy
   *  installer and the repo-state parity checker — see that block's comment). */
  closure: RuntimeClosurePatterns;
  /** the resolved path this config was read from (for the readings) */
  configPath: string;
}

// ── the portable-skill RUNTIME CLOSURE ──────────────────────────────────────────────────────────
//
// (task gap-portable-skill-runtime-closure.) The publish rewrite turns every portable skill's
// `${CLAUDE_PLUGIN_ROOT}/scripts/X.ts` reference into `${CLAUDE_PLUGIN_ROOT}/scripts/dist/X.js` and
// then DELETES the raw `.ts` — so a host package assembled from those bodies must carry the bundles
// the bodies actually name. The required set is DERIVED from the package's own (post-publish) skill
// bodies; ⛔ never a hand-maintained bundle list (such a list is stale the moment a skill adds a
// reference, and its staleness is indistinguishable from "nothing to carry").
//
// ⛔ The patterns live in `plugin/hosts.json` (skillRuntimeClosure), NOT here: the agy installer is
// bash and cannot import this module, so a regex compiled here plus a second one grepped there would
// be two authorities (硬规则 5b). The declaration's strings are backslash-free POSIX ERE so the SAME
// text is readable by JS RegExp and `grep -E`.

export interface RuntimeClosurePatterns {
  publishedCode: RegExp;
  publishedData: RegExp;
  prePublish: RegExp;
}

/** Shape-check + compile the `skillRuntimeClosure` block. THROWS (NotEvaluated) when it cannot be
 *  read: an absent pattern would silently shrink the required set to empty (硬规则 3b). */
export function loadClosurePatterns(raw: any, configPath: string): RuntimeClosurePatterns {
  const block = raw?.skillRuntimeClosure;
  if (!block || typeof block !== "object" || Array.isArray(block)) {
    throw new NotEvaluated(
      "hosts-json-no-runtime-closure",
      `${configPath}: skillRuntimeClosure must be an object (publishedCode/publishedData/prePublish) — without it the package's runtime closure cannot be derived`,
    );
  }
  const compile = (key: keyof RuntimeClosurePatterns): RegExp => {
    const value = block[key];
    if (typeof value !== "string" || value.trim() === "") {
      throw new NotEvaluated("hosts-json-no-runtime-closure", `${configPath}: skillRuntimeClosure.${key} must be a non-empty pattern string`);
    }
    try {
      return new RegExp(value, "g");
    } catch (err: any) {
      throw new NotEvaluated("hosts-json-bad-runtime-closure", `${configPath}: skillRuntimeClosure.${key} is not a valid RegExp: ${err.message}`);
    }
  };
  return { publishedCode: compile("publishedCode"), publishedData: compile("publishedData"), prePublish: compile("prePublish") };
}

export interface RuntimeClosure {
  /** plugin-root-relative runtime files the skill bodies reference, sorted (`scripts/dist/x.js`, …) */
  required: string[];
  /** source-form `.ts` references (pre-publish bodies) — NOT package-carried files */
  prePublish: string[];
  /** how many skill roots were scanned */
  skills: number;
  /** files that carried at least one reference (the derivation's own evidence) */
  carriers: string[];
  /** total reference occurrences (dedup-collapsed); 0 means the closure could not be read */
  references: number;
}

/** Text files inside a skill directory that can carry a reference. */
const SKILL_TEXT_RE = /\.(md|markdown|txt|sh|bash|js|mjs|cjs|ts|json|ya?ml)$/;

const stripPublishedAnchor = (ref: string) => ref.replace(/^\$\{(?:CLAUDE_)?PLUGIN_ROOT\}\//, "");
const stripSourceAnchor = (ref: string) => ref.replace(/^(?:\$\{(?:CLAUDE_)?PLUGIN_ROOT\}\/|plugin\/)/, "");

/**
 * Derive the runtime closure from the skill bodies THEMSELVES.
 *
 * @param skillRoots the skill directories of the package/artifact being judged (post-publish bodies
 *   in an assembled package; source-form bodies in the repo — the two are reported separately).
 */
export function deriveSkillRuntimeClosure(skillRoots: string[], patterns: RuntimeClosurePatterns): RuntimeClosure {
  const required = new Set<string>();
  const prePublish = new Set<string>();
  const carriers = new Set<string>();
  let references = 0;
  let skills = 0;
  for (const root of skillRoots) {
    try {
      if (!fs.statSync(root).isDirectory()) continue;
    } catch {
      continue;
    }
    skills++;
    // The traversal is fs-walk.ts#walkFiles (`.quay/routine-findings.jsonl` finding
    // `local-recursive-walkers`, runId `semantic-dedup-scan-1796827307783`). The two axes that stay
    // THIS caller's own are the ones fs-walk's header requires to remain explicit per caller:
    //   • `entryKind: "stat"` — `statSync` follows symlinks: the agy package's skill entries ARE
    //     symlinks to the canonical skill, and the artifact's point at `../../skills/<name>`.
    //   • `sort: false` — the original walk was depth-first in readdir order; the closure aggregates
    //     into sets and sorts at the end, so preserving the traversal order means the extraction
    //     changes nothing about WHICH entries are visited (硬规则 3b), only where the loop lives.
    for (const file of walkFiles(root, { absolute: true, entryKind: "stat", sort: false })) {
      if (!SKILL_TEXT_RE.test(file)) continue;
      let text: string;
      try {
        text = fs.readFileSync(file, "utf8");
      } catch {
        continue;
      }
      let carried = false;
      for (const pattern of [patterns.publishedCode, patterns.publishedData]) {
        for (const m of text.matchAll(pattern)) {
          required.add(stripPublishedAnchor(m[0]));
          references++;
          carried = true;
        }
      }
      for (const m of text.matchAll(patterns.prePublish)) {
        prePublish.add(stripSourceAnchor(m[0]));
        references++;
        carried = true;
      }
      if (carried) carriers.add(file);
    }
  }
  return {
    required: [...required].sort(),
    prePublish: [...prePublish].sort(),
    skills,
    carriers: [...carriers].sort(),
    references,
  };
}

/** The runtime files a root does NOT carry, each named by its plugin-root-relative path. */
export function missingRuntimeFiles(rootDir: string, closure: RuntimeClosure): string[] {
  const missing: string[] = [];
  for (const rel of closure.required) {
    try {
      fs.accessSync(path.join(rootDir, rel));
    } catch {
      missing.push(rel);
    }
  }
  return missing;
}

export class NotEvaluated extends Error {
  readonly cause: string;
  constructor(cause: string, message: string) {
    super(message);
    this.cause = cause;
  }
}

/** Read + shape-check the declaration. THROWS (NotEvaluated) on anything it cannot judge — a
 *  partially-read list must never be usable as "the include set". */
export function loadSkillsConfig(configPath: string): CodexSkillsConfig {
  let raw: string;
  try {
    raw = fs.readFileSync(configPath, "utf8");
  } catch (err: any) {
    throw new NotEvaluated("hosts-json-unreadable", `${configPath} unreadable: ${err.message}`);
  }
  let parsed: any;
  try {
    parsed = JSON.parse(raw);
  } catch (err: any) {
    throw new NotEvaluated("hosts-json-unparsable", `${configPath} is not JSON: ${err.message}`);
  }
  if (!Array.isArray(parsed.portableSkills) || parsed.portableSkills.length === 0) {
    throw new NotEvaluated("hosts-json-no-portable-skills", `${configPath}: portableSkills must be a non-empty array (it IS the Codex include set)`);
  }
  const include: SkillEntry[] = parsed.portableSkills.map((entry: any, i: number) => {
    if (!entry || typeof entry.name !== "string" || entry.name.trim() === "") {
      throw new NotEvaluated("hosts-json-bad-portable-skill", `${configPath}: portableSkills[${i}] has no string name`);
    }
    if (entry.packageName !== undefined && (typeof entry.packageName !== "string" || entry.packageName.trim() === "")) {
      throw new NotEvaluated("hosts-json-bad-portable-skill", `${configPath}: portableSkills[${i}] (${entry.name}) has a non-string packageName`);
    }
    return { name: entry.packageName || entry.name, source: entry.name };
  });
  const names = include.map((e) => e.name);
  const sources = include.map((e) => e.source);
  const dupe = names.find((n, i) => names.indexOf(n) !== i) || sources.find((s, i) => sources.indexOf(s) !== i);
  if (dupe) throw new NotEvaluated("hosts-json-duplicate-portable-skill", `${configPath}: ${dupe} is declared twice (package name or source directory)`);
  if (parsed.hostOnlySkills === null || typeof parsed.hostOnlySkills !== "object" || Array.isArray(parsed.hostOnlySkills)) {
    throw new NotEvaluated("hosts-json-no-host-only-skills", `${configPath}: hostOnlySkills must be an object (it is what carries the exclusion reasons)`);
  }
  const exclude: SkillExclusion[] = Object.entries(parsed.hostOnlySkills).map(([name, reason]: [string, any]) => {
    if (typeof reason !== "string" || reason.trim().length < 20) {
      throw new NotEvaluated(
        "hosts-json-host-only-without-reason",
        `${configPath}: hostOnlySkills.${name} carries no substantive reason — an exclusion without one is indistinguishable from an oversight`,
      );
    }
    return { name, reason };
  });
  for (const ex of exclude) {
    if (names.includes(ex.name) || sources.includes(ex.name)) {
      throw new NotEvaluated(
        "hosts-json-contradiction",
        `${configPath}: ${ex.name} is BOTH included and excluded (reason on file: ${ex.reason})`,
      );
    }
  }
  const rootSkills = parsed.hosts?.codex?.skills?.packageRoot;
  if (typeof rootSkills !== "string" || rootSkills.trim() === "") {
    throw new NotEvaluated("hosts-json-no-codex-package-root", `${configPath}: hosts.codex.skills.packageRoot must be a non-empty string`);
  }
  const codexMcpSource = parsed.hosts?.codex?.mcp?.packageMcp;
  if (typeof codexMcpSource !== "string" || codexMcpSource.trim() === "") {
    throw new NotEvaluated("hosts-json-no-codex-mcp-source", `${configPath}: hosts.codex.mcp.packageMcp must be a non-empty string`);
  }
  const closure = loadClosurePatterns(parsed, configPath);
  return { packageRootSkills: rootSkills, codexMcpSource, include, exclude, closure, configPath };
}

/**
 * Resolve the declaration: an explicit path wins; otherwise the ARTIFACT's own copy (the artifact
 * root IS the plugin tree, so `plugin/hosts.json` ships at its root), otherwise the source repo's.
 * Absent everywhere ⇒ NOT-EVALUATED (never an empty include set).
 */
export function resolveConfigPath(explicit: string | undefined, artifactRoot?: string, repoRootDir?: string): string {
  if (explicit) return path.resolve(explicit);
  const candidates: string[] = [];
  if (artifactRoot) candidates.push(path.join(artifactRoot, "hosts.json"));
  if (repoRootDir) candidates.push(path.join(repoRootDir, "plugin", "hosts.json"));
  candidates.push(path.join(SCRIPT_DIR, "..", "hosts.json"));
  for (const c of candidates) {
    try {
      if (fs.statSync(c).isFile()) return c;
    } catch {
      // keep looking
    }
  }
  throw new NotEvaluated(
    "hosts-json-missing",
    `no plugin/hosts.json found (looked at: ${candidates.join(", ")})`,
  );
}

// ── shared readers ───────────────────────────────────────────────────────────────────────────────

export function readJsonFile(file: string, cause: string): any {
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (err: any) {
    throw new NotEvaluated(cause, `${file} unreadable: ${err.message}`);
  }
  try {
    return JSON.parse(raw);
  } catch (err: any) {
    throw new NotEvaluated(cause, `${file} is not JSON: ${err.message}`);
  }
}

/** The codex-form `.mcp.json` judgment (same predicate the repo-level surface test pins): a stdio
 *  `node` spawn of the STABLE, version-independent dist path, with NO `cwd` (codex then spawns with
 *  the session cwd, which is what Core's findConfig() walks up from). Returns failures, never a bool. */
export function validateCodexMcp(mcp: any, where: string): string[] {
  const failures: string[] = [];
  const server = mcp?.mcpServers?.quay;
  if (!server) return [`${where}: no mcpServers.quay declaration`];
  if (server.command !== "node") failures.push(`${where}: mcpServers.quay.command must be node, got ${JSON.stringify(server.command)}`);
  const arg0 = Array.isArray(server.args) ? server.args[0] : undefined;
  if (typeof arg0 !== "string" || !arg0.startsWith(STABLE_DIST_PREFIX)) {
    failures.push(
      `${where}: mcpServers.quay.args[0] must be the stable path ${STABLE_DIST_PREFIX}<dist>, got ${JSON.stringify(server.args)}`,
    );
  }
  if (!Array.isArray(server.args) || !server.args.includes("mcp")) {
    failures.push(`${where}: mcpServers.quay.args must include mcp`);
  }
  if (server.cwd !== undefined) {
    failures.push(`${where}: mcpServers.quay.cwd must be ABSENT (codex must spawn with the session cwd)`);
  }
  return failures;
}

function readSkillFrontmatter(skillFile: string): { name?: string; hasDescription: boolean } {
  const text = fs.readFileSync(skillFile, "utf8");
  const nameMatch = text.match(/^name:\s*(\S+)\s*$/m);
  return { name: nameMatch ? nameMatch[1] : undefined, hasDescription: /^description:\s*\S/m.test(text) };
}

// ── build: artifact → Codex package root ─────────────────────────────────────────────────────────

export interface BuildResult {
  packageDir: string;
  version: string;
  skills: string[];
  excludedAbsent: string[];
  /** the runtime files DERIVED from the package's own skill bodies and copied into it */
  runtimeClosure: string[];
  configPath: string;
}

/**
 * Assemble a Codex PACKAGE ROOT from an assembled artifact.
 *
 * The package root is a STANDALONE directory (not a subtree of the artifact): the artifact's own
 * root `skills/` stays the FULL Claude Code set, while the package carries exactly the declared
 * Codex include set. That is the whole point — the two channels do not share one `skills/`.
 *
 * Fails closed (NotEvaluated / thrown Error) on: a missing include source, a SKILL.md with no
 * `name:`/`description:` (codex drops such a skill silently — measured 2026-12-03), a rename whose
 * frontmatter line cannot be rewritten, a plugin.json that does not declare the package-root skills
 * path / codex mcp path, an unreadable codex `.mcp.json`, an output directory overlapping the
 * artifact, an artifact whose skills are not post-publish (raw `.ts` references), a runtime
 * reference the artifact does not carry, or an empty derived closure (which cannot judge anything).
 */
export function buildPackage(opts: {
  artifactRoot: string;
  outDir: string;
  config: CodexSkillsConfig;
  codexMcpPath: string;
}): BuildResult {
  const artifactRoot = path.resolve(opts.artifactRoot);
  const outDir = path.resolve(opts.outDir);
  const config = opts.config;

  const rel = path.relative(artifactRoot, outDir);
  if (rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel))) {
    throw new Error(`--out must NOT be inside --artifact (${outDir} is under ${artifactRoot}); the artifact is an input`);
  }

  // 1. the codex-form `.mcp.json` template — validated BEFORE anything is copied.
  const mcp = readJsonFile(opts.codexMcpPath, "codex-mcp-source-unreadable");
  const mcpFailures = validateCodexMcp(mcp, opts.codexMcpPath);
  if (mcpFailures.length > 0) throw new Error(`codex .mcp.json source is not codex-form:\n  - ${mcpFailures.join("\n  - ")}`);

  // 2. the artifact manifest — the package keeps its identity (name/version/interface) and MUST
  //    already declare the package-root skills dir + the sibling mcp path.
  const artifactManifestPath = path.join(artifactRoot, ".codex-plugin", "plugin.json");
  const manifest = readJsonFile(artifactManifestPath, "artifact-codex-manifest-unreadable");
  const expectedSkillsRef = `./${config.packageRootSkills}/`;
  if (manifest.skills !== expectedSkillsRef) {
    throw new Error(
      `${artifactManifestPath}: "skills" must be ${JSON.stringify(expectedSkillsRef)} (codex resolves it against the PACKAGE ROOT), got ${JSON.stringify(manifest.skills)}`,
    );
  }
  if (manifest.mcpServers !== "./.mcp.json") {
    throw new Error(
      `${artifactManifestPath}: "mcpServers" must be "./.mcp.json" (the codex-form template at the package root), got ${JSON.stringify(manifest.mcpServers)}`,
    );
  }

  // 3. fresh output tree.
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(outDir, config.packageRootSkills), { recursive: true });
  fs.mkdirSync(path.join(outDir, ".codex-plugin"), { recursive: true });

  // 4. the include set — copied from the artifact's FULL skills/ tree, renamed where declared.
  const skills: string[] = [];
  for (const entry of config.include) {
    const srcDir = path.join(artifactRoot, "skills", entry.source);
    const srcSkill = path.join(srcDir, "SKILL.md");
    if (!fs.existsSync(srcSkill)) {
      throw new Error(
        `include ${entry.name}: ${srcSkill} is absent from the artifact — the declared Codex skill set and the artifact disagree (refusing to ship a package missing ${entry.name})`,
      );
    }
    const fm = readSkillFrontmatter(srcSkill);
    if (!fm.name) throw new Error(`include ${entry.name}: ${srcSkill} has no frontmatter "name:" (codex drops such a skill)`);
    if (!fm.hasDescription) {
      throw new Error(
        `include ${entry.name}: ${srcSkill} has no frontmatter "description:" — codex omits description-less skills from its prompt (measured 2026-12-03), so it would be an invisible include`,
      );
    }
    const destDir = path.join(outDir, config.packageRootSkills, entry.name);
    fs.cpSync(srcDir, destDir, { recursive: true });
    const destSkill = path.join(destDir, "SKILL.md");
    if (entry.name !== entry.source) {
      const text = fs.readFileSync(destSkill, "utf8");
      const rewritten = text.replace(/^name:\s*\S+\s*$/m, `name: ${entry.name}`);
      if (rewritten === text) {
        throw new Error(`include ${entry.name}: could not rewrite the frontmatter "name:" line in ${destSkill}`);
      }
      fs.writeFileSync(destSkill, rewritten, "utf8");
    }
    skills.push(entry.name);
  }

  // 4b. the RUNTIME CLOSURE — derived from the skill bodies just copied (the post-publish,
  //     rewritten form), never from a hand list. Every referenced bundle/data file is copied from
  //     the artifact root into the package, so the package can resolve its own skill scripts.
  //     ⛔ A reference the artifact does not carry is a FAILED BUILD naming the relative path: a
  //     package whose skills point at a file it does not ship is exactly the defect this pass
  //     exists to prevent, and "shipped anyway, broken at run time" is indistinguishable from OK.
  const closure = deriveSkillRuntimeClosure(
    config.include.map((e) => path.join(outDir, config.packageRootSkills, e.name)),
    config.closure,
  );
  if (closure.references === 0) {
    throw new Error(
      `no runtime references were derived from the ${skills.length} portable skill(s) in ${artifactRoot}/skills — an empty closure cannot judge this package (硬规则 3b). The artifact's skills must be the POST-PUBLISH (rewritten) bodies; a pre-rewrite artifact carries only .ts references.`,
    );
  }
  if (closure.prePublish.length > 0) {
    throw new Error(
      `the artifact's portable skills still carry PRE-PUBLISH .ts reference(s) — this artifact was not rewritten by build-plugin-dist (refusing to ship a package that references raw TypeScript it cannot carry):\n  - ${closure.prePublish.join("\n  - ")}`,
    );
  }
  for (const rel of closure.required) {
    const src = path.join(artifactRoot, rel);
    let stat: fs.Stats | null = null;
    try {
      stat = fs.statSync(src);
    } catch {
      stat = null;
    }
    if (!stat || !stat.isFile()) {
      throw new Error(
        `the artifact is missing the skill runtime file '${rel}' referenced by the portable skills (looked at ${src}) — refusing to ship a package whose skill bodies point at a file it does not carry`,
      );
    }
    const dest = path.join(outDir, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }

  // 5. the exclusion set — a name that is both copied and excluded is the exact drift the reasons
  //    exist to prevent (硬规则 3b: "excluded" must not be indistinguishable from "forgotten").
  const excludedAbsent: string[] = [];
  for (const ex of config.exclude) {
    const landed = path.join(outDir, config.packageRootSkills, ex.name);
    if (fs.existsSync(landed)) {
      throw new Error(
        `excluded skill ${ex.name} landed in the package anyway (source ${path.join(artifactRoot, "skills", ex.name)}) — it is declared excluded because: ${ex.reason}`,
      );
    }
    excludedAbsent.push(ex.name);
  }

  // 6. the dead-surface regression (AC5): skills belong at the PACKAGE ROOT, never only under
  //    `.codex-plugin/skills/` — codex does not read that directory.
  if (fs.existsSync(path.join(outDir, ".codex-plugin", "skills"))) {
    throw new Error(`refusing to write ${outDir}/.codex-plugin/skills — codex does not read that directory (skills belong in the package root)`);
  }

  // 7. manifest + both codex-form `.mcp.json` copies.
  fs.writeFileSync(path.join(outDir, ".codex-plugin", "plugin.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");
  const mcpBody = JSON.stringify(mcp, null, 2) + "\n";
  fs.writeFileSync(path.join(outDir, ".mcp.json"), mcpBody, "utf8");
  fs.writeFileSync(path.join(outDir, ".codex-plugin", ".mcp.json"), mcpBody, "utf8");

  const version = manifest.version;
  if (typeof version !== "string" || version.trim() === "") {
    throw new Error(`${artifactManifestPath}: no "version" — the install closure compares it against codex plugin list`);
  }
  return { packageDir: outDir, version, skills, excludedAbsent, runtimeClosure: closure.required, configPath: config.configPath };
}

/**
 * Offline judgment of a built package root: the include set is EXACT (no missing, no extras), the
 * excluded set is absent, `.codex-plugin/plugin.json` declares the package-root skills dir, and both
 * `.mcp.json` copies are codex-form. Returns failures (never a boolean).
 */
export function verifyPackage(packageDir: string, config: CodexSkillsConfig): string[] {
  const failures: string[] = [];
  const manifestPath = path.join(packageDir, ".codex-plugin", "plugin.json");
  let manifest: any;
  try {
    manifest = readJsonFile(manifestPath, "package-manifest-unreadable");
  } catch (err: any) {
    return [`${manifestPath} unreadable: ${err.message}`];
  }
  const skillsDir = path.join(packageDir, config.packageRootSkills);
  if (!fs.existsSync(skillsDir)) {
    failures.push(`${skillsDir} missing — the package carries no skills at its root`);
  } else {
    const present = fs
      .readdirSync(skillsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
    const expected = config.include.map((e) => e.name).sort();
    const missing = expected.filter((n) => !present.includes(n));
    const extra = present.filter((n) => !expected.includes(n));
    if (missing.length > 0) failures.push(`package root skills/ is MISSING: ${missing.join(", ")}`);
    if (extra.length > 0) failures.push(`package root skills/ carries UNDECLARED: ${extra.join(", ")}`);
    for (const ex of config.exclude) {
      if (present.includes(ex.name)) failures.push(`excluded skill ${ex.name} is present (reason it is excluded: ${ex.reason})`);
    }
    for (const name of config.include.map((e) => e.name)) {
      if (!present.includes(name)) continue;
      const fm = readSkillFrontmatter(path.join(skillsDir, name, "SKILL.md"));
      if (fm.name !== name) failures.push(`${name}/SKILL.md frontmatter name is ${JSON.stringify(fm.name)}, expected ${JSON.stringify(name)}`);
      if (!fm.hasDescription) failures.push(`${name}/SKILL.md has no description: (codex hides such a skill)`);
    }
  }
  if (fs.existsSync(skillsDir)) {
    // The RUNTIME CLOSURE, re-derived from the package's own copied skill bodies. This is the
    // half the include-set check cannot see: a package can carry all of its skills and still point
    // every one of them at a `scripts/dist/*.js` it does not ship.
    const closure = deriveSkillRuntimeClosure(
      config.include.map((e) => path.join(skillsDir, e.name)),
      config.closure,
    );
    if (closure.prePublish.length > 0) {
      failures.push(
        `the package's skill bodies carry PRE-PUBLISH .ts reference(s) it cannot resolve (the package ships no raw TypeScript): ${closure.prePublish.join(", ")}`,
      );
    }
    for (const rel of missingRuntimeFiles(packageDir, closure)) {
      failures.push(`skill runtime file '${rel}' is referenced by the package's portable skills but is absent from ${packageDir}`);
    }
  }
  if (manifest.skills !== `./${config.packageRootSkills}/`) {
    failures.push(`.codex-plugin/plugin.json "skills" is ${JSON.stringify(manifest.skills)}, expected ${JSON.stringify(`./${config.packageRootSkills}/`)}`);
  }
  if (manifest.mcpServers !== "./.mcp.json") {
    failures.push(`.codex-plugin/plugin.json "mcpServers" is ${JSON.stringify(manifest.mcpServers)}, expected "./.mcp.json"`);
  }
  for (const rel of [".mcp.json", path.join(".codex-plugin", ".mcp.json")]) {
    const p = path.join(packageDir, rel);
    if (!fs.existsSync(p)) {
      failures.push(`${p} missing (a codex-form .mcp.json must be present at the package root AND its source location)`);
      continue;
    }
    try {
      failures.push(...validateCodexMcp(readJsonFile(p, "package-mcp-unreadable"), p));
    } catch (err: any) {
      failures.push(`${p}: ${err.message}`);
    }
  }
  if (fs.existsSync(path.join(packageDir, ".codex-plugin", "skills"))) {
    failures.push(`${packageDir}/.codex-plugin/skills exists — codex does not read it; skills must live in the package root (the dead-surface regression)`);
  }
  return failures;
}

// ── codex CLI readings ──────────────────────────────────────────────────────────────────────────

function runCodex(args: string[], opts: { cwd: string; codexHome: string }): { status: number; stdout: string; stderr: string } {
  const res = spawnSync("codex", args, {
    cwd: opts.cwd,
    encoding: "utf8",
    env: { ...process.env, CODEX_HOME: opts.codexHome },
    maxBuffer: 64 * 1024 * 1024,
    timeout: 180_000,
  });
  return { status: res.status ?? 1, stdout: res.stdout || "", stderr: res.stderr || "" };
}

function requireCodex(cwd: string): void {
  const probe = spawnSync("codex", ["--version"], { cwd, encoding: "utf8", timeout: 60_000 });
  if (probe.status !== 0) {
    throw new NotEvaluated(
      "codex-cli-unavailable",
      `the codex CLI is not runnable (${(probe.stderr || probe.error?.message || "no output").trim()}) — the install closure cannot be judged without it`,
    );
  }
}

/** The `quay:*` skill names codex actually renders into its prompt. Positional: only list entries
 *  under the skills heading count — a `quay:init` that appears inside a plugin DESCRIPTION or in
 *  free prose is not a rendered skill (measured 2026-12-03: a bare `grep -o 'quay:[a-z-]*'` over
 *  `codex debug prompt-input` invents a `quay:init` that no skill root lists). */
export function extractRenderedQuaySkills(promptInputJson: any): string[] {
  const texts: string[] = [];
  const walk = (v: any): void => {
    if (typeof v === "string") texts.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(promptInputJson);
  const blocks = texts.filter((t) => t.includes(SKILLS_HEADING));
  if (blocks.length === 0) {
    throw new NotEvaluated(
      "codex-prompt-input-no-skills-block",
      `codex debug prompt-input rendered no "${SKILLS_HEADING}" block — the reading cannot be taken (never read as "no skills")`,
    );
  }
  const names = new Set<string>();
  for (const text of blocks) {
    const section = text.slice(text.indexOf(SKILLS_HEADING));
    for (const line of section.split("\n")) {
      const m = line.match(/^- ([A-Za-z0-9_.:@/-]+): /);
      if (!m) continue;
      if (m[1].startsWith("quay:")) names.add(m[1].slice("quay:".length));
    }
  }
  return [...names].sort();
}

export interface InstallReadings {
  packageDir: string;
  codexHome: string;
  marketplace: string;
  installRoot: string;
  version: string;
  pluginListVersion: string;
  cacheSkills: string[];
  renderedSkills: string[];
  mcpNames: string[];
  claudeCache: { dir: string; versions: string[] } | null;
  parity: "equal" | "claude-cache-absent" | `claude-cache-differs:${string}`;
}

/**
 * Materialise + register + verify a built package into a Codex home.
 *
 * Every step is a real operation on the live CLI; the final judgment compares FOUR independent
 * readings (plugin list version, installed cache-root skills, mcp list, prompt-input skills) so a
 * half-done install cannot present as done.
 */
export function installPackage(opts: {
  packageDir: string;
  distRoot: string;
  codexHome?: string;
  marketplace?: string;
  config: CodexSkillsConfig;
  mcpSync?: string;
  /** the HOME whose `~/.local/share/quay/` the stable dist is installed into (defaults to the real
   *  home; tests pass an isolated one so a probe never rewrites the user's stable dist). */
  homeDir?: string;
  claudeCacheRoot?: string;
  requireClaudeParity?: boolean;
}): { readings: InstallReadings; failures: string[] } {
  const packageDir = path.resolve(opts.packageDir);
  const homeDir = path.resolve(opts.homeDir || os.homedir());
  const codexHome = path.resolve(
    opts.codexHome || (opts.homeDir ? path.join(homeDir, ".codex") : process.env.CODEX_HOME || path.join(homeDir, ".codex")),
  );
  const distRoot = path.resolve(opts.distRoot);
  const marketplace = opts.marketplace || DEFAULT_MARKETPLACE;
  const config = opts.config;

  const failures: string[] = [];
  const structural = verifyPackage(packageDir, config);
  if (structural.length > 0) {
    return {
      readings: {
        packageDir,
        codexHome,
        marketplace,
        installRoot: "",
        version: "",
        pluginListVersion: "",
        cacheSkills: [],
        renderedSkills: [],
        mcpNames: [],
        claudeCache: null,
        parity: "claude-cache-absent",
      },
      failures: structural.map((f) => `package-invalid: ${f}`),
    };
  }
  const manifest = readJsonFile(path.join(packageDir, ".codex-plugin", "plugin.json"), "package-manifest-unreadable");
  const version: string = manifest.version;
  const distJs = path.join(distRoot, "vendor", "quay", "dist", "quay.js");
  if (!fs.existsSync(distJs)) {
    throw new NotEvaluated("dist-root-has-no-dist", `${distRoot} carries no vendor/quay/dist/quay.js — the stable dist would not be synced from the artifact under test`);
  }
  requireCodex(packageDir);

  // 1. the marketplace root (a local marketplace whose plugins/quay IS our package).
  const mktRoot = path.join(codexHome, "quay-marketplace");
  const dest = path.join(mktRoot, "plugins", "quay");
  fs.mkdirSync(path.join(mktRoot, ".agents", "plugins"), { recursive: true });
  const marketplaceJson = path.join(mktRoot, ".agents", "plugins", "marketplace.json");
  const desiredMarketplace = {
    name: marketplace,
    interface: { displayName: "quay (local)" },
    plugins: [
      {
        name: "quay",
        source: { source: "local", path: "./plugins/quay" },
        policy: { installation: "AVAILABLE", authentication: "ON_INSTALL" },
        category: "Developer Tools",
      },
    ],
  };
  if (fs.existsSync(marketplaceJson)) {
    let existing: any;
    try {
      existing = readJsonFile(marketplaceJson, "marketplace-json-unreadable");
    } catch (err: any) {
      return { readings: emptyReadings(packageDir, codexHome, marketplace, version), failures: [err.message] };
    }
    const entry = Array.isArray(existing.plugins) ? existing.plugins.find((p: any) => p?.name === "quay") : undefined;
    if (existing.name !== marketplace || !entry || entry?.source?.path !== "./plugins/quay") {
      failures.push(
        `marketplace ${marketplaceJson} exists but does not declare plugin quay at ./plugins/quay (name=${JSON.stringify(existing.name)}, path=${JSON.stringify(entry?.source?.path)}) — refusing to overwrite a user marketplace`,
      );
    }
  } else {
    fs.writeFileSync(marketplaceJson, JSON.stringify(desiredMarketplace, null, 2) + "\n", "utf8");
  }

  // 2. config.toml registration (idempotent; never rewrites an existing source entry).
  const configToml = path.join(codexHome, "config.toml");
  const section = `[marketplaces.${marketplace}]`;
  const existingToml = fs.existsSync(configToml) ? fs.readFileSync(configToml, "utf8") : "";
  if (!existingToml.split("\n").some((l) => l.trim() === section)) {
    const prefix = existingToml.length > 0 && !existingToml.endsWith("\n") ? "\n" : "";
    fs.appendFileSync(configToml, `${prefix}\n${section}\nsource_type = "local"\nsource = "${mktRoot}"\n`, "utf8");
  }

  if (failures.length > 0) return { readings: emptyReadings(packageDir, codexHome, marketplace, version), failures };

  // 3. materialise the package (replace, never merge — a stale skill would survive a merge).
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(packageDir, dest, { recursive: true });

  // 4. the stable dist (the `.mcp.json` args[0] points here; codex does not expand `~`) AND the
  //    per-machine `~` -> $HOME expansion of the INSTALLED package's `.mcp.json`. One call does both:
  //    codex-mcp-sync.sh installs the dist from --dist-root, then rewrites the named .mcp.json. The
  //    nested `.codex-plugin/.mcp.json` stays the portable `~` template (it is the SOURCE form; the
  //    root copy is what the installed manifest declares).
  const mcpSync = opts.mcpSync || path.join(repoRoot(SCRIPT_DIR), "plugin", "scripts", "codex-mcp-sync.sh");
  const installedMcp = path.join(dest, ".mcp.json");
  const sync = spawnSync("bash", [mcpSync, "--dist-root", distRoot, "--mcp-json", installedMcp], {
    encoding: "utf8",
    env: { ...process.env, HOME: homeDir },
    timeout: 180_000,
  });
  if (sync.status !== 0) {
    failures.push(
      `codex-mcp-sync.sh --dist-root ${distRoot} --mcp-json ${installedMcp} failed: ${(sync.stderr || sync.stdout).trim()}`,
    );
    return { readings: emptyReadings(packageDir, codexHome, marketplace, version), failures };
  }
  const installedArgs0 = (() => {
    try {
      return JSON.parse(fs.readFileSync(installedMcp, "utf8"))?.mcpServers?.quay?.args?.[0];
    } catch {
      return undefined;
    }
  })();
  if (typeof installedArgs0 !== "string" || installedArgs0.startsWith("~") || !installedArgs0.startsWith(homeDir)) {
    failures.push(
      `installed .mcp.json args[0] is ${JSON.stringify(installedArgs0)} — the ~ template was not expanded to ${homeDir} (codex spawns node directly and does not expand ~)`,
    );
  }

  // 5. register with the live CLI.
  runCodex(["plugin", "remove", `quay@${marketplace}`], { cwd: packageDir, codexHome }); // absent is fine
  const add = runCodex(["plugin", "add", `quay@${marketplace}`], { cwd: packageDir, codexHome });
  if (add.status !== 0) {
    failures.push(`codex plugin add quay@${marketplace} failed: ${(add.stderr || add.stdout).trim()}`);
    return { readings: emptyReadings(packageDir, codexHome, marketplace, version), failures };
  }
  const installRoot = path.join(codexHome, "plugins", "cache", marketplace, "quay", version);

  // 6. the four independent readings.
  let pluginListVersion = "";
  const list = runCodex(["plugin", "list", "--marketplace", marketplace, "--json"], { cwd: packageDir, codexHome });
  if (list.status !== 0) {
    failures.push(`codex plugin list --marketplace ${marketplace} --json failed: ${(list.stderr || list.stdout).trim()}`);
  } else {
    try {
      const parsed = JSON.parse(list.stdout);
      const installed = Array.isArray(parsed.installed) ? parsed.installed : [];
      const entry = installed.find((p: any) => p?.name === "quay" && p?.marketplaceName === marketplace);
      if (!entry) failures.push(`codex plugin list reports no installed quay@${marketplace}`);
      else {
        pluginListVersion = entry.version;
        if (entry.version !== version) {
          failures.push(`codex plugin list version ${JSON.stringify(entry.version)} != package version ${JSON.stringify(version)}`);
        }
        if (entry.enabled === false) failures.push(`quay@${marketplace} is installed but DISABLED`);
      }
    } catch (err: any) {
      failures.push(`codex plugin list --json produced unparsable output: ${err.message}`);
    }
  }

  const cacheSkillsDir = path.join(installRoot, "skills");
  let cacheSkills: string[] = [];
  if (!fs.existsSync(cacheSkillsDir)) {
    failures.push(`installed cache root ${cacheSkillsDir} is missing — the install did not land where codex reads skills`);
  } else {
    cacheSkills = fs
      .readdirSync(cacheSkillsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
    const expected = config.include.map((e) => e.name).sort();
    const missing = expected.filter((n) => !cacheSkills.includes(n));
    const extra = cacheSkills.filter((n) => !expected.includes(n));
    if (missing.length > 0) failures.push(`installed cache root skills/ is MISSING: ${missing.join(", ")}`);
    if (extra.length > 0) failures.push(`installed cache root skills/ carries UNDECLARED: ${extra.join(", ")}`);
  }

  let mcpNames: string[] = [];
  const mcpList = runCodex(["mcp", "list", "--json"], { cwd: packageDir, codexHome });
  if (mcpList.status !== 0) {
    failures.push(`codex mcp list --json failed: ${(mcpList.stderr || mcpList.stdout).trim()}`);
  } else {
    try {
      const parsed = JSON.parse(mcpList.stdout);
      mcpNames = (Array.isArray(parsed) ? parsed : []).map((s: any) => s?.name).filter((n: any) => typeof n === "string");
      if (!mcpNames.includes("quay")) failures.push(`codex mcp list does not carry the quay server (got: ${mcpNames.join(", ") || "none"})`);
    } catch (err: any) {
      failures.push(`codex mcp list --json produced unparsable output: ${err.message}`);
    }
  }

  let renderedSkills: string[] = [];
  const promptInput = runCodex(["debug", "prompt-input"], { cwd: packageDir, codexHome });
  if (promptInput.status !== 0) {
    failures.push(`codex debug prompt-input failed: ${(promptInput.stderr || promptInput.stdout).trim()}`);
  } else {
    try {
      renderedSkills = extractRenderedQuaySkills(JSON.parse(promptInput.stdout));
      const expected = config.include.map((e) => e.name).sort();
      const missing = expected.filter((n) => !renderedSkills.includes(n));
      const extra = renderedSkills.filter((n) => !expected.includes(n));
      if (missing.length > 0) failures.push(`codex debug prompt-input does NOT render: ${missing.map((n) => `quay:${n}`).join(", ")}`);
      if (extra.length > 0) failures.push(`codex debug prompt-input renders UNDECLARED: ${extra.map((n) => `quay:${n}`).join(", ")}`);
      for (const ex of config.exclude) {
        if (renderedSkills.includes(ex.name)) failures.push(`excluded skill quay:${ex.name} IS rendered (reason it is excluded: ${ex.reason})`);
      }
    } catch (err: any) {
      failures.push(err instanceof NotEvaluated ? `${err.cause}: ${err.message}` : `codex debug prompt-input produced unparsable output: ${err.message}`);
    }
  }

  // 7. generation parity: same package version as the Claude Code channel's installed caches.
  const claudeRoot = opts.claudeCacheRoot || path.join(homeDir, ".claude", "plugins", "cache", "quay", "quay");
  let claudeCache: { dir: string; versions: string[] } | null = null;
  if (fs.existsSync(claudeRoot)) {
    const versions = fs
      .readdirSync(claudeRoot, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
    claudeCache = { dir: claudeRoot, versions };
  }
  let parity: InstallReadings["parity"] = "claude-cache-absent";
  if (claudeCache) {
    parity = claudeCache.versions.includes(version) ? "equal" : (`claude-cache-differs:${claudeCache.versions.join(",") || "empty"}` as InstallReadings["parity"]);
    if (opts.requireClaudeParity && parity !== "equal") {
      failures.push(`generation parity: package version ${version} is not in the Claude cache (${claudeRoot}: ${claudeCache.versions.join(", ") || "empty"})`);
    }
  }

  return {
    readings: {
      packageDir,
      codexHome,
      marketplace,
      installRoot,
      version,
      pluginListVersion,
      cacheSkills,
      renderedSkills,
      mcpNames,
      claudeCache,
      parity,
    },
    failures,
  };
}

function emptyReadings(packageDir: string, codexHome: string, marketplace: string, version: string): InstallReadings {
  return {
    packageDir,
    codexHome,
    marketplace,
    installRoot: "",
    version,
    pluginListVersion: "",
    cacheSkills: [],
    renderedSkills: [],
    mcpNames: [],
    claudeCache: null,
    parity: "claude-cache-absent",
  };
}

// ── CLI ─────────────────────────────────────────────────────────────────────────────────────────

const USAGE = `Usage:
  codex-plugin-package.ts build   --artifact <dir> --out <dir> [--config <json>] [--codex-mcp <path>] [--json]
  codex-plugin-package.ts verify  --package <dir> [--config <json>] [--json]
  codex-plugin-package.ts install --package <dir> --dist-root <dir> [--codex-home <dir>]
                                  [--marketplace <name>] [--config <json>] [--mcp-sync <path>]
                                  [--claude-cache <dir>] [--require-claude-parity] [--json]
  codex-plugin-package.ts --help

build    assemble a Codex PACKAGE ROOT from an assembled plugin artifact (package-root skills/ =
         the include set in plugin/hosts.json (portableSkills); codex-form .mcp.json at the root and in
         .codex-plugin/; NEVER .codex-plugin/skills/).
verify   offline structural judgment of a built package root. Exit 1 lists every failure.
install  materialise the package into a local Codex marketplace, sync the stable dist, run
         codex plugin remove/add, then verify plugin-list version + cache-root skills +
         codex mcp list + codex debug prompt-input. Exit 1 names every reading that disagreed.`;

type ArgMap = Record<string, string | true>;

function parseArgv(argv: string[], flagsWithValues: readonly string[], aliases: Record<string, string> = {}): ArgMap {
  const out: ArgMap = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith("--")) throw new NotEvaluated("unexpected-positional", `unexpected positional argument: ${token}`);
    const eq = token.indexOf("=");
    const rawName = eq === -1 ? token.slice(2) : token.slice(2, eq);
    const name = aliases[rawName] || rawName;
    if (flagsWithValues.includes(name)) {
      if (eq !== -1) {
        out[name] = token.slice(eq + 1);
      } else {
        const next = argv[i + 1];
        if (next === undefined || next.startsWith("--")) throw new NotEvaluated("missing-flag-value", `--${name} needs a value`);
        out[name] = next;
        i++;
      }
    } else {
      out[name] = eq === -1 ? true : token.slice(eq + 1);
    }
  }
  return out;
}

function fail(causeLines: string[], message?: string): number {
  if (message) process.stderr.write(`${message}\n`);
  for (const line of causeLines) process.stderr.write(`CAUSE=${line}\n`);
  return 1;
}

function main(argv: string[]): number {
  const cmd = argv[0];
  if (!cmd || cmd === "--help" || cmd === "-h" || cmd === "help" || argv.includes("--help") || argv.includes("-h")) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }
  const args = parseArgv(argv.slice(1), [
    "artifact",
    "out",
    "package",
    "config",
    "codex-mcp",
    "dist-root",
    "codex-home",
    "marketplace",
    "mcp-sync",
    "claude-cache",
    "home",
  ]);
  const asJson = args.json === true;

  try {
    if (cmd === "build") {
      if (typeof args.artifact !== "string" || typeof args.out !== "string") {
        return fail(["usage: build needs --artifact and --out"], USAGE);
      }
      const repoRootDir = safeRepoRoot();
      const configPath = resolveConfigPath(typeof args.config === "string" ? args.config : undefined, args.artifact as string, repoRootDir);
      const config = loadSkillsConfig(configPath);
      const codexMcpPath =
        typeof args["codex-mcp"] === "string"
          ? (args["codex-mcp"] as string)
          : resolveCodexMcpSource(config, args.artifact as string, repoRootDir);
      const result = buildPackage({ artifactRoot: args.artifact as string, outDir: args.out as string, config, codexMcpPath });
      if (asJson) {
        process.stdout.write(JSON.stringify({ ...result, codexMcpPath }, null, 2) + "\n");
      } else {
        process.stdout.write(
          `[codex-plugin-package] built ${result.packageDir}\n` +
            `  version: ${result.version}\n` +
            `  skills (${result.skills.length}): ${result.skills.join(" ")}\n` +
            `  excluded (absent): ${result.excludedAbsent.join(" ")}\n` +
            `  runtime closure (${result.runtimeClosure.length}, derived from the copied skill bodies): ${result.runtimeClosure.join(" ") || "(none — cannot happen: an empty closure aborts the build)"}\n` +
            `  config: ${result.configPath}\n` +
            `  mcp source: ${codexMcpPath}\n`,
        );
      }
      return 0;
    }

    if (cmd === "verify") {
      if (typeof args.package !== "string") return fail(["usage: verify needs --package"], USAGE);
      const repoRootDir = safeRepoRoot();
      const configPath = resolveConfigPath(typeof args.config === "string" ? args.config : undefined, undefined, repoRootDir);
      const config = loadSkillsConfig(configPath);
      const failures = verifyPackage(args.package as string, config);
      if (asJson) process.stdout.write(JSON.stringify({ packageDir: args.package, configPath, failures }, null, 2) + "\n");
      else if (failures.length === 0) {
        process.stdout.write(`[codex-plugin-package] verify OK: ${args.package} matches ${configPath} (${config.include.length} skills; runtime closure present)\n`);
      }
      if (failures.length > 0) return fail(failures.map((f) => `package-invalid: ${f}`));
      return 0;
    }

    if (cmd === "install") {
      if (typeof args.package !== "string" || typeof args["dist-root"] !== "string") {
        return fail(["usage: install needs --package and --dist-root"], USAGE);
      }
      const repoRootDir = safeRepoRoot();
      const configPath = resolveConfigPath(typeof args.config === "string" ? args.config : undefined, undefined, repoRootDir);
      const config = loadSkillsConfig(configPath);
      const { readings, failures } = installPackage({
        packageDir: args.package as string,
        distRoot: args["dist-root"] as string,
        codexHome: typeof args["codex-home"] === "string" ? (args["codex-home"] as string) : undefined,
        marketplace: typeof args.marketplace === "string" ? (args.marketplace as string) : undefined,
        config,
        mcpSync: typeof args["mcp-sync"] === "string" ? (args["mcp-sync"] as string) : undefined,
        homeDir: typeof args.home === "string" ? (args.home as string) : undefined,
        claudeCacheRoot: typeof args["claude-cache"] === "string" ? (args["claude-cache"] as string) : undefined,
        requireClaudeParity: args["require-claude-parity"] === true,
      });
      if (asJson) {
        process.stdout.write(JSON.stringify({ readings, failures }, null, 2) + "\n");
      } else {
        process.stdout.write(
          `[codex-plugin-package] install readings\n` +
            `  package:                  ${readings.packageDir}\n` +
            `  codex home:               ${readings.codexHome}\n` +
            `  marketplace:              ${readings.marketplace}\n` +
            `  install root:             ${readings.installRoot}\n` +
            `  artifact version:         ${readings.version}\n` +
            `  codex plugin list:        ${readings.pluginListVersion || "(no reading)"}\n` +
            `  cache-root skills (${readings.cacheSkills.length}): ${readings.cacheSkills.join(" ") || "(none)"}\n` +
            `  codex mcp list:           ${readings.mcpNames.join(", ") || "(none)"}\n` +
            `  prompt-input quay:* (${readings.renderedSkills.length}): ${readings.renderedSkills.map((s) => `quay:${s}`).join(" ") || "(none)"}\n` +
            `  claude cache:             ${readings.claudeCache ? `${readings.claudeCache.dir}: ${readings.claudeCache.versions.join(", ") || "(empty)"}` : "(absent)"}\n` +
            `  generation parity:        ${readings.parity}\n`,
        );
      }
      if (failures.length > 0) return fail(failures);
      return 0;
    }

    return fail([`unknown subcommand: ${cmd}`], USAGE);
  } catch (err: any) {
    if (err instanceof NotEvaluated) return fail([`${err.cause}: ${err.message}`]);
    return fail([`unexpected: ${err?.message || String(err)}`]);
  }
}

function safeRepoRoot(): string | undefined {
  try {
    return repoRoot(SCRIPT_DIR);
  } catch {
    return undefined;
  }
}

/** Resolve the codex-form `.mcp.json` template: the declaration's repo-relative path, tried against
 *  the artifact root (when the artifact carries it) and then the source repo. */
function resolveCodexMcpSource(config: CodexSkillsConfig, artifactRoot: string, repoRootDir: string | undefined): string {
  const candidates = [path.join(artifactRoot, config.codexMcpSource)];
  if (repoRootDir) candidates.push(path.join(repoRootDir, config.codexMcpSource));
  candidates.push(path.join(SCRIPT_DIR, "..", "..", config.codexMcpSource));
  for (const c of candidates) {
    try {
      if (fs.statSync(c).isFile()) return c;
    } catch {
      // keep looking
    }
  }
  throw new NotEvaluated(
    "codex-mcp-source-missing",
    `no ${config.codexMcpSource} found (looked at: ${candidates.join(", ")})`,
  );
}

if (isDirectEntrySafe("codex-plugin-package")) {
  process.exit(main(process.argv.slice(2)));
}
