#!/usr/bin/env node
// release-model-check.ts — the GENERAL meter for a project's DECLARED release-branch model.
//
// SPEC: tasks/gap-release-branch-model-hardcoded-not-configurable.
//
// THE DEFECT THIS CLOSES: quay's release branch model (which branch releases advance, which branch
// they are cut from, which names are release-shaped, what a version tag looks like, who may advance
// the line) lived ONLY as literals in quay's own private scripts. A second quay-driven project with
// no `master` and no `release/*` could not DECLARE its own model, so it could not check the one
// invariant that actually matters: **the release line is locally readable, is never committed to
// directly, and stands at the most recent fully-green release**. This script is that invariant,
// runnable against ANY repository, from the `.quay/config.yml` `release:` section.
//
// WHAT IS CONVERGED (the invariant, not the mechanism): a project may use one `main`, a
// `release/*` train, or hotfix branches. Nothing here forces `master`/`release/*`/hotfix. What must
// hold is that the DECLARED line is readable, parked on a tag of the DECLARED shape, and (when
// `advance: ci`) is advanced only by a fully-green release run AND the local line is not a stale
// fossil behind the CI-advanced remote line (`origin/<line>`).
//
// FOUR-STATE OUTPUT — the whole point (硬规则 3b):
//
//   exit 0  pass            the configured model's invariants all hold (evaluated:true)
//   exit 1  fail            at least one invariant is false (evaluated:true)
//   exit 3  not-evaluated   the section/config/repo could not be READ (evaluated:false)
//                           ⛔ NEVER the same value as pass
//   exit 4  not-configured  there is no `release:` section at all (evaluated:false)
//                           ⛔ a project that declares nothing has NOT passed; it has declared
//                           nothing, and the reading says exactly that
//
// The four states do not share a word, a status string, or an exit code. That is the acceptance
// criterion this file exists for: 「没配」/「合格」/「不合格」/「无法评估」 must be distinguishable.
//
// Run:
//   node --experimental-strip-types plugin/scripts/release-model-check.ts --root <repo> [--json]
//   node --experimental-strip-types plugin/scripts/release-model-check.ts --print-globs --root <repo>
//     (config-reader mode for the shell carrier: `#source=config|default` then one glob per line;
//      exit 3 when a present `release:` section is unreadable — ⛔ never a silent default)
//   node --experimental-strip-types plugin/scripts/release-model-check.ts --print-model --root <repo>
//     (the same seam for a carrier that cannot IMPORT this module — `release-cut.mjs` is plain ESM
//      on purpose: `#source=` / `line=` / `baseline=` / `tag_prefix=` / `branch_prefix=` /
//      `advance=` / one `glob=` per glob. `branch_prefix=` is the ONE derivation of the
//      release-branch prefix, emitted here rather than copied into the carrier; the line is always
//      present, even when its value is empty.)
//   ⛔ With no arguments this is a USAGE ERROR (exit 2): an exit-0 run that judged nothing would be
//   isomorphic to the `pass` reading.

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";
import { isDirectEntry, compileGlobPattern, GLOB_DIALECTS, parseArgs as baseParseArgs } from "./gate-script-base.ts";
import { git, nonEmptyLines } from "./git-runner.ts";

// ── the declared model (a shipped twin of packages/quay/src/core/config.ts's reader) ─────────────
//
// ⛔ This is a TWO-LAYER COPY BY DESIGN, the same shape as every other shipped plugin script: the
// product reader lives in `packages/quay/src/core/config.ts` (used by `quay config validate` and
// `quay init`), and the shipped carriers cannot import the product source tree.
//
// ⛔ MIRROR — the product home is `packages/quay/src/core/config.ts::parseReleaseConfig`. The two
// bodies are TEXTUALLY IDENTICAL (whitespace/comments aside), NOT loosely equivalent: routine
// `semantic-dedup-scan` filed them as `divergent-implementation` (finding `parse-release-config-twin`,
// runId `semantic-dedup-scan-1798544557602`) because 121 normalized chars had drifted, and every
// "just one arm" edit is exactly how a checker and Core start disagreeing. The parity is pinned by
// `plugin/test/release-model-check.test.mjs`: ① comment-masked, whitespace-normalized body identity,
// ② agreement over a generated ~1.7k-input cross-product corpus, ③ `RELEASE_CONFIG_DEFAULTS` /
// `RELEASE_ADVANCE_VALUES` identity. Do not "fix" one without the other — that pin goes red.

export type ReleaseAdvance = "ci" | "manual" | "none";

export interface ReleaseConfig {
  line: string;
  baseline: string;
  globs: string[];
  tag_prefix: string;
  advance: ReleaseAdvance;
}

export const RELEASE_ADVANCE_VALUES: readonly ReleaseAdvance[] = ["ci", "manual", "none"];

/** The historical model quay's carriers used before the section existed — ONE definition point, so
 *  the carriers' backward-compatible fallback cannot drift from the meter's `not-configured` read. */
export const RELEASE_CONFIG_DEFAULTS: Readonly<ReleaseConfig> = Object.freeze({
  line: "master",
  baseline: "develop",
  globs: Object.freeze(["release/*", "release-*"]) as unknown as string[],
  tag_prefix: "v",
  advance: "ci",
});

export type ReleaseModelResolution =
  | { state: "configured"; config: ReleaseConfig; configPath: string; source: "config" }
  | { state: "default"; config: ReleaseConfig; configPath: string | null; source: "default" }
  | { state: "unreadable"; reason: string; configPath: string | null };

/** The shipped shape judge — the MIRROR of `parseReleaseConfig` in
 *  `packages/quay/src/core/config.ts` (see the MIRROR note at the head of this section). A PRESENT
 *  value is judged here; absence is the caller's decision.
 *  ⛔ The body below is kept BYTE-IDENTICAL to the product copy (comments/whitespace aside): every
 *  arm — the eight reasons, their order, and the unknown-key sweep — must be edited in BOTH homes. */
export function parseReleaseConfig(
  raw: unknown
): { ok: true; config: ReleaseConfig } | { ok: false; reason: string } {
  if (raw === undefined) return { ok: false, reason: "`release:` is absent (the caller decides what absence means)" };
  if (raw === null) return { ok: false, reason: "`release:` is empty — declare line/baseline/globs/tag_prefix/advance, or remove the key" };
  if (typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, reason: "`release:` must be a mapping" };
  }
  const r = raw as Record<string, unknown>;
  const str = (key: string): string | null => {
    const v = r[key];
    return typeof v === "string" && v.trim() !== "" ? v : null;
  };
  const line = str("line");
  const baseline = str("baseline");
  const tagPrefix = r["tag_prefix"] === undefined
    ? RELEASE_CONFIG_DEFAULTS.tag_prefix
    : typeof r["tag_prefix"] === "string"
      ? (r["tag_prefix"] as string)
      : null;
  const advance = r["advance"] === undefined ? RELEASE_CONFIG_DEFAULTS.advance : r["advance"];
  if (!line) return { ok: false, reason: "`release.line` must be a non-empty string" };
  if (!baseline) return { ok: false, reason: "`release.baseline` must be a non-empty string" };
  if (tagPrefix === null) return { ok: false, reason: "`release.tag_prefix` must be a string (may be empty)" };
  if (!RELEASE_ADVANCE_VALUES.includes(advance as ReleaseAdvance)) {
    return { ok: false, reason: `\`release.advance\` must be one of ${RELEASE_ADVANCE_VALUES.join("|")}` };
  }
  let globs: string[];
  if (r.globs === undefined) {
    globs = [...RELEASE_CONFIG_DEFAULTS.globs];
  } else if (!Array.isArray(r.globs) || r.globs.length === 0) {
    return { ok: false, reason: "`release.globs` must be a non-empty list of branch-name glob patterns" };
  } else {
    globs = r.globs as string[];
    for (const g of globs) {
      if (typeof g !== "string" || g.trim() === "") {
        return { ok: false, reason: "`release.globs` entries must be non-empty strings" };
      }
    }
  }
  const unknown = Object.keys(r).filter((k) => !["line", "baseline", "globs", "tag_prefix", "advance"].includes(k));
  if (unknown.length > 0) {
    return { ok: false, reason: `unknown \`release:\` key(s): ${unknown.join(", ")}` };
  }
  return { ok: true, config: { line, baseline, globs, tag_prefix: tagPrefix, advance: advance as ReleaseAdvance } };
}

/** Find `.quay/config.yml` upward from `startDir`, exactly like the product reader. */
function findConfig(startDir: string): string | null {
  let dir = path.resolve(startDir);
  for (;;) {
    const candidate = path.join(dir, ".quay", "config.yml");
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/** Resolve the DECLARED model. Never throws; never conflates configured / default / unreadable. */
export function readReleaseModel(startDir: string): ReleaseModelResolution {
  const configPath = findConfig(startDir);
  if (!configPath) {
    return { state: "default", config: { ...RELEASE_CONFIG_DEFAULTS, globs: [...RELEASE_CONFIG_DEFAULTS.globs] }, configPath: null, source: "default" };
  }
  let parsed: unknown;
  try {
    parsed = parseYaml(fs.readFileSync(configPath, "utf8"));
  } catch (err) {
    return { state: "unreadable", reason: `config.yml did not parse: ${(err as Error)?.message ?? String(err)}`, configPath };
  }
  const section = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>).release : undefined;
  if (section === undefined) {
    return { state: "default", config: { ...RELEASE_CONFIG_DEFAULTS, globs: [...RELEASE_CONFIG_DEFAULTS.globs] }, configPath, source: "default" };
  }
  const judged = parseReleaseConfig(section);
  if (!judged.ok) return { state: "unreadable", reason: judged.reason, configPath };
  return { state: "configured", config: judged.config, configPath, source: "config" };
}

// ── glob → branch matching (shared by the carriers, so they cannot disagree) ─────────────────────

/** Convert ONE shell-style glob (`*`, `?`) to an anchored RegExp. Kept deliberately small: the
 *  strings it sees are branch-name patterns, not arbitrary regexes — hence the `branch` dialect of
 *  the ONE compiler in ./gate-script-base.ts (finding `glob-to-regexp-family`): both `*` and `?`
 *  may cross `/`, because a `/` is part of a branch NAME (`rel/*` must match `rel/1.0`). The alias
 *  keeps the historical 1-arg signature so callers and tests import it from here unchanged. */
export function globToRegExp(glob: string): RegExp {
  return compileGlobPattern(glob, GLOB_DIALECTS.branch);
}

/** A predicate over branch names built from the DECLARED globs. */
export function makeBranchMatcher(globs: readonly string[]): (branch: string) => boolean {
  const res = globs.map(globToRegExp);
  return (branch: string) => res.some((re) => re.test(branch));
}

/** The literal prefix a script needs when CREATING a release branch (`release/*` ⇒ `release/`).
 *
 *  THE ONE derivation of it. `release-cut.mjs` is plain ESM on purpose (it must run under the
 *  `node` on PATH at cut time — see its "WHY THIS IS A `.mjs`" block) and therefore cannot import
 *  this TypeScript module; it asks for the value through the `--print-model` seam as
 *  `branch_prefix=<value>` instead of carrying a second copy of these six lines
 *  (routine `semantic-dedup-scan`, finding `release-branch-prefix`, dupKind
 *  `byte-identical-body`). ⛔ Do not re-add a local copy there: that seam line IS the merge point,
 *  and an absent one is refused by the consumer rather than defaulted. */
export function releaseBranchPrefix(globs: readonly string[]): string {
  for (const g of globs) {
    const i = g.indexOf("*");
    if (i > 0) return g.slice(0, i);
    if (i === -1) return g.endsWith("/") ? g : g + "/";
  }
  return "";
}

// ── the meter ────────────────────────────────────────────────────────────────────────────────────

export type InvariantState = "pass" | "fail" | "not-evaluated" | "skipped";

export interface InvariantReading {
  id: string;
  state: InvariantState;
  detail: string;
}

export type MeterState = "pass" | "fail" | "not-evaluated" | "not-configured";

export interface MeterReading {
  state: MeterState;
  evaluated: boolean;
  config: ReleaseConfig | null;
  configSource: "config" | "default" | "none";
  configPath: string | null;
  invariants: InvariantReading[];
  reason?: string;
}

function gitOk(root: string, args: string[]): { ok: true; stdout: string } | { ok: false; reason: string } {
  const r = git(root, args);
  if (r.status !== 0) return { ok: false, reason: `git ${args.join(" ")} exited ${r.status}: ${(r.stderr ?? "").trim()}` };
  return { ok: true, stdout: r.stdout ?? "" };
}

/** Invariant 1 — the DECLARED line is locally readable. */
function lineReadable(root: string, line: string): InvariantReading {
  const repo = gitOk(root, ["rev-parse", "--git-dir"]);
  if (!repo.ok) {
    return { id: "line-readable", state: "not-evaluated", detail: `'${root}' is not a readable git checkout: ${repo.reason}` };
  }
  const ref = `refs/heads/${line}`;
  const r = git(root, ["rev-parse", "--verify", "--quiet", ref]);
  if (r.status === 0 && r.stdout.trim() !== "") {
    return { id: "line-readable", state: "pass", detail: `${ref} resolves to ${r.stdout.trim()}` };
  }
  if (r.status === 1) {
    return { id: "line-readable", state: "fail", detail: `${ref} does not resolve — the declared release line is not locally readable` };
  }
  return { id: "line-readable", state: "not-evaluated", detail: `could not resolve ${ref} (git exited ${r.status}): ${(r.stderr ?? "").trim()}` };
}

/** Invariant 2 — the line stands at the most recent release tag, i.e. nothing was committed to it
 *  directly since that release (a directly-committed line would have advanced past its tag). */
function lineParkedOnTag(root: string, line: string, tagPrefix: string, lineOk: boolean): InvariantReading {
  if (!lineOk) {
    return { id: "line-parked-on-tag", state: "not-evaluated", detail: "the declared line is not readable, so where it stands cannot be judged" };
  }
  const r = gitOk(root, ["tag", "--points-at", `refs/heads/${line}`]);
  if (!r.ok) return { id: "line-parked-on-tag", state: "not-evaluated", detail: `could not list tags at the line: ${r.reason}` };
  const tags = nonEmptyLines(r.stdout);
  const versionTags = tags.filter((t) => t.startsWith(tagPrefix));
  if (versionTags.length > 0) {
    return { id: "line-parked-on-tag", state: "pass", detail: `line tip is held by ${versionTags.join(", ")}` };
  }
  return {
    id: "line-parked-on-tag",
    state: "fail",
    detail: `line tip is on NO tag starting with '${tagPrefix}' (tags seen: ${tags.length === 0 ? "none" : tags.join(", ")}) — the line has moved past its release, i.e. it was committed to directly`,
  };
}

/** Invariant 3 — when `advance: ci`, the release workflow's advancing job must depend on EVERY
 *  other job, so a partially-green run cannot move the line. Delegated to the ONE existing judge
 *  (`release-master-advance-needs-check.ts`) rather than re-derived here: two implementations of
 *  "needs: covers every job" would be two definitions that drift. */
function advanceInvariant(root: string, advance: ReleaseAdvance): InvariantReading {
  if (advance !== "ci") {
    return { id: "advance-ci-needs", state: "skipped", detail: `advance=${advance} — the CI-advance invariant is not declared` };
  }
  const sibling = path.join(path.dirname(fileURLToPath(import.meta.url)), "release-master-advance-needs-check.ts");
  if (!fs.existsSync(sibling)) {
    return { id: "advance-ci-needs", state: "not-evaluated", detail: `the advance judge is absent at ${sibling}` };
  }
  const r = spawnSync(
    process.execPath,
    ["--no-warnings", "--experimental-strip-types", sibling, "--root", root, "--json"],
    { encoding: "utf8" }
  );
  if (r.status === 0) return { id: "advance-ci-needs", state: "pass", detail: "the advancing job's needs: covers every other job" };
  if (r.status === 1) return { id: "advance-ci-needs", state: "fail", detail: "the advancing job's needs: does NOT cover every other job — a partially-green run could move the line" };
  return { id: "advance-ci-needs", state: "not-evaluated", detail: `the advance judge exited ${r.status}: ${(r.stderr ?? "").trim()}` };
}

/** Invariant 4 — when `advance: ci`, the CI advances the REMOTE line (origin/<line>) on a
 *  fully-green run; the LOCAL line is only a mirror. A local line that sits BEHIND origin/<line> is
 *  a fossil: it still passes `line-parked-on-tag` (its stale tip is held by an old tag), so without
 *  this check the meter reads "everything normal" while the real line moved on — the 硬规则 3b/4b
 *  shape gap-master-not-advanced-after-green-releases found. The fail detail carries the ONE repair
 *  command, so the fix is a repeatable mechanism rather than an undocumented manual dance.
 *  ⛔ A missing origin/<line> is `not-evaluated`, never a pass (硬规则 3b): "could not compare" must
 *  not share a value with "not stale". The `local ahead of origin` arm is deliberately NOT a fail
 *  here — a line advanced past its remote is the direct-commit rot already judged by
 *  `line-parked-on-tag`, and this invariant asserts only the mirror (staleness) direction. */
function lineNotStale(root: string, line: string, advance: ReleaseAdvance, lineOk: boolean): InvariantReading {
  if (advance !== "ci") {
    return { id: "line-not-stale", state: "skipped", detail: `advance=${advance} — there is no CI-advanced remote line to mirror` };
  }
  if (!lineOk) {
    return { id: "line-not-stale", state: "not-evaluated", detail: "the declared line is not readable, so staleness cannot be judged" };
  }
  const local = gitOk(root, ["rev-parse", "--verify", "--quiet", `refs/heads/${line}`]);
  if (!local.ok) return { id: "line-not-stale", state: "not-evaluated", detail: `could not resolve the local line: ${local.reason}` };
  const remote = gitOk(root, ["rev-parse", "--verify", "--quiet", `refs/remotes/origin/${line}`]);
  if (!remote.ok) {
    return {
      id: "line-not-stale",
      state: "not-evaluated",
      detail: `no remote-tracking ref origin/${line} — staleness cannot be judged locally (run: git fetch origin ${line})`,
    };
  }
  const localSha = local.stdout.trim();
  const remoteSha = remote.stdout.trim();
  if (localSha === remoteSha) {
    return { id: "line-not-stale", state: "pass", detail: `local ${line} equals origin/${line} (${localSha})` };
  }
  const behind = gitOk(root, ["rev-list", "--count", `refs/heads/${line}..refs/remotes/origin/${line}`]);
  if (!behind.ok) return { id: "line-not-stale", state: "not-evaluated", detail: `could not count how far the local line is behind: ${behind.reason}` };
  const n = Number(behind.stdout.trim());
  if (Number.isInteger(n) && n > 0) {
    return {
      id: "line-not-stale",
      state: "fail",
      detail: `local ${line} is ${n} commit(s) behind origin/${line} — the release line is a stale fossil, not the most recent fully-green release (repair: git fetch origin ${line} && git branch -f ${line} origin/${line})`,
    };
  }
  return { id: "line-not-stale", state: "pass", detail: `local ${line} is not behind origin/${line} (ahead/diverged is judged by line-parked-on-tag)` };
}

/** Judge a repository against its DECLARED model. Pure over `readReleaseModel` + git. */
export function judgeReleaseModel(root: string): MeterReading {
  const resolved = readReleaseModel(root);
  if (resolved.state === "unreadable") {
    return {
      state: "not-evaluated",
      evaluated: false,
      config: null,
      configSource: "none",
      configPath: resolved.configPath,
      invariants: [],
      reason: `the release: section is present but unreadable — ${resolved.reason}`,
    };
  }
  if (resolved.state === "default") {
    return {
      state: "not-configured",
      evaluated: false,
      config: resolved.config,
      configSource: "default",
      configPath: resolved.configPath,
      invariants: [],
      reason:
        resolved.configPath === null
          ? "no .quay/config.yml found — this project has not declared a release-branch model"
          : `no \`release:\` section in ${resolved.configPath} — this project has not declared a release-branch model (the carriers fall back to the historical model; that is NOT a declared model and NOT a pass)`,
    };
  }

  const cfg = resolved.config;
  const readable = lineReadable(root, cfg.line);
  const invariants: InvariantReading[] = [
    readable,
    lineParkedOnTag(root, cfg.line, cfg.tag_prefix, readable.state === "pass"),
    advanceInvariant(root, cfg.advance),
    lineNotStale(root, cfg.line, cfg.advance, readable.state === "pass"),
  ];

  const failed = invariants.some((i) => i.state === "fail");
  const unknown = invariants.some((i) => i.state === "not-evaluated");
  const state: MeterState = failed ? "fail" : unknown ? "not-evaluated" : "pass";
  return {
    state,
    evaluated: true,
    config: cfg,
    configSource: "config",
    configPath: resolved.configPath,
    invariants,
  };
}

// ── CLI ──────────────────────────────────────────────────────────────────────────────────────────

const USAGE =
  "Usage: release-model-check.ts --root <repo> [--json]\n" +
  "       release-model-check.ts --print-globs|--print-model --root <repo>\n" +
  "       release-model-check.ts --help\n" +
  "Exit: 0 = pass (configured model holds) | 1 = fail | 3 = not-evaluated (could not read) |\n" +
  "      4 = not-configured (no release: section — ⛔ NOT a pass) | 2 = usage/environment error.\n" +
  "⛔ With no arguments this is a USAGE ERROR; it never judges process.cwd() implicitly.";

// Finding `parsecli-nine-divergent` (routine `semantic-dedup-scan`, runId
// `semantic-dedup-scan-1798717507069`): the token loop is gone; the flag TABLE goes to the ONE shared
// parser (`gate-script-base.parseArgs`), which also owns the `--help` arm — that arm is `"return"`
// (a SUCCESS path: exit 0, usage on stdout, zero business side effect) because `main` owns the usage
// TEXT, and `errors` is `"return"` because `main` owns the exit-code vocabulary (0/1/3/4/2).
// `unknown: "reject"` is declared explicitly (the inherited `"accept"` default stores a typo'd flag
// AND eats the next token as its value — 硬规则 3b).
function parseCli(
  argv: string[]
): { root: string; json: boolean; printGlobs: boolean; printModel: boolean } | "help" | null {
  const parsed = baseParseArgs(["node", "release-model-check", ...argv], {
    minArgs: 0,
    usage: "--root <repo> [--json] | --print-globs|--print-model --root <repo> | --help",
    help: "return",
    errors: "return",
    unknown: "reject",
    flags: {
      root: { type: "string" },
      json: { type: "boolean" },
      "print-globs": { type: "boolean" },
      "print-model": { type: "boolean" },
    },
  });
  // ⛔ Do not fold `--help` into the `null` (usage-error, exit 2) path: that made a harness asking
  // "what are your flags?" read a failure and was the exact red this file introduced.
  if (parsed.help) return "help";
  // An unrecognized flag, a stray positional, or a usage error all keep the existing `null` reading
  // (exit 2). `--root` with no value is a usage error rather than an implicit cwd.
  if (parsed.error || parsed.args.length > 0) return null;
  const root = parsed.flags.root === undefined ? "" : typeof parsed.flags.root === "string" ? parsed.flags.root : "";
  if (root === "") return null;
  return { root, json: parsed.flags.json === true, printGlobs: parsed.flags["print-globs"] === true, printModel: parsed.flags["print-model"] === true };
}

function emitReading(reading: MeterReading, json: boolean): number {
  const exitCode = reading.state === "pass" ? 0 : reading.state === "fail" ? 1 : reading.state === "not-evaluated" ? 3 : 4;
  if (json) {
    process.stdout.write(
      JSON.stringify({
        status: reading.state,
        ok: reading.state === "pass",
        evaluated: reading.evaluated,
        config: reading.config,
        configSource: reading.configSource,
        configPath: reading.configPath,
        invariants: reading.invariants,
        ...(reading.reason ? { reason: reading.reason } : {}),
      }) + "\n"
    );
    return exitCode;
  }
  const prefix =
    reading.state === "pass" ? "PASS" : reading.state === "fail" ? "FAIL" : reading.state === "not-evaluated" ? "NOT-EVALUATED" : "NOT-CONFIGURED";
  process.stdout.write(`${prefix}: release model (${reading.state})\n`);
  if (reading.reason) process.stdout.write(`  reason: ${reading.reason}\n`);
  if (reading.config) {
    process.stdout.write(
      `  model: line=${reading.config.line} baseline=${reading.config.baseline} globs=[${reading.config.globs.join(", ")}] tag_prefix='${reading.config.tag_prefix}' advance=${reading.config.advance} (source=${reading.configSource})\n`
    );
  }
  for (const inv of reading.invariants) process.stdout.write(`  ${inv.state.toUpperCase().padEnd(13)} ${inv.id}: ${inv.detail}\n`);
  return exitCode;
}

function main(argv: string[]): number {
  if (argv.length === 0) {
    process.stderr.write(USAGE + "\n");
    return 2;
  }
  const cli = parseCli(argv);
  if (cli === "help") {
    process.stdout.write(USAGE + "\n");
    return 0;
  }
  if (!cli) {
    process.stderr.write(USAGE + "\n");
    return 2;
  }
  if (cli.printGlobs || cli.printModel) {
    const resolved = readReleaseModel(cli.root);
    if (resolved.state === "unreadable") {
      process.stderr.write(`CAUSE=release-model-unreadable — ${resolved.reason} (${resolved.configPath})\n`);
      return 3;
    }
    const source = resolved.state === "configured" ? "config" : "default";
    if (cli.printGlobs) {
      process.stdout.write(`#source=${source}\n`);
      for (const g of resolved.config.globs) process.stdout.write(`${g}\n`);
      return 0;
    }
    process.stdout.write(
      [
        `#source=${source}`,
        `line=${resolved.config.line}`,
        `baseline=${resolved.config.baseline}`,
        `tag_prefix=${resolved.config.tag_prefix}`,
        // The ONE derivation reaches the plain-ESM carriers through this seam (see
        // `releaseBranchPrefix` above). It is emitted even when EMPTY — the line's PRESENCE is the
        // carrier's completeness check, so an absent line means "this reader does not know the
        // derivation" (consumer refuses), never "the prefix happens to be empty".
        `branch_prefix=${releaseBranchPrefix(resolved.config.globs)}`,
        `advance=${resolved.config.advance}`,
        ...resolved.config.globs.map((g) => `glob=${g}`),
      ].join("\n") + "\n"
    );
    return 0;
  }
  return emitReading(judgeReleaseModel(cli.root), cli.json);
}

if (isDirectEntry(import.meta, process.argv[1], "release-model-check")) {
  process.exit(main(process.argv.slice(2)));
}
