#!/usr/bin/env node
// test-group-downgrade-check.ts — gap-test-group-downgrade-no-guard (AC1/AC2/AC3):
// block un-reasoned @test-group downgrades (product/engine → serial/lowconc) that
// silently remove a test from the default run set.
//
// THREAT (the finding this task closes): scripts/test.sh's check_group_declarations only rejected
// UNRECOGNIZED group values (typo / dropped group). A LEGAL re-tag — `// @test-group engine` →
// `// @test-group serial` — silently moved the test out of the default {product,engine} set:
// serial/lowconc route to their own lower-concurrency phases. No check reported that a test had
// been downgraded out of the default set. An actor under
// suite-time pressure could (and, per the finding, likely did) take exactly this path to shrink a
// red suite without any gate going red.
//
// DETECTION (baseline-bounded — 硬规则 5: historical debt is never re-scanned, only NEW downgrades
// after the enforcement baseline are judged, same discipline as fan-in-ff-protocol-check
// --baseline / direct-to-develop-bypass-check --baseline):
//   baseline = the commit where this guard landed on develop (develop HEAD at enforcement time).
//   A "downgrade" is a file whose @test-group moved FROM product|engine TO
//   serial|lowconc. Two paths:
//
//   1) UNCOMMITTED (working tree vs git HEAD): the downgrade sits in the working tree, so no
//      commit message can carry the reason yet → always RED. The legitimate flow is: make the
//      change, COMMIT it with the reason marker, then re-run — at that point HEAD == working tree
//      and the committed path (2) judges the reason.
//   2) COMMITTED (git HEAD vs baseline): for each file whose HEAD group is a target but whose
//      baseline group was product|engine (or the file did not exist at baseline), find every
//      commit in <baseline>..HEAD that changed the file's @test-group to a target value (git log
//      -S, OR'd across the three target tokens). A commit whose PARENT declared product|engine is a
//      real downgrade and must carry the marker `@test-group-downgrade` in its message; otherwise
//      RED. A commit whose parent declared a target (a lateral target→target move) or whose parent
//      does not have the file at all (the file was CREATED with a target group) is NOT a downgrade
//      — it never left the default set.
//
// MARKER: the commit message must contain the literal token `@test-group-downgrade`
// (commit message 显式标注理由). e.g. `test: @test-group-downgrade move flaky npm-e2e to serial`.
//
// Exit: 0 = no un-reasoned downgrade; 1 = ≥1 violation; 2 = usage/environment error (including a
// missing baseline commit — 硬规则 3b: a broken baseline FAILS CLOSED, never conflated with green);
// 3 = NOT-EVALUATED — a rev SNAPSHOT read failed (硬规则 3b, gap-ac265-develop-ci-second-regression:
// a batched `git ls-tree` / `git grep` / `git log -S` that could not read a blob used to be folded
// into "no groups" ⇒ every present file defaulted to `engine` ⇒ the baseline target set came back
// EMPTY ⇒ the "already-target at baseline ⇒ historical" filter silently stopped filtering and the
// guard reported PHANTOM violations (measured on the CI host 2026-12-16: 5 hits, all four distinct
// files `serial`/`lowconc` at BOTH baseline and HEAD, while the same commit passed locally). The
// mirror direction is worse — an unreadable `git log -S` was a `continue`, i.e. a false PASS. Both
// now carry their own value: `evaluated:false` + the failing read named in `reason`.
//
// Usage:
//   node test-group-downgrade-check.ts [--root <repo-root>] [--baseline <sha>] [--json] [--selftest]
//
// Wired: run_static_checks (AC3) via `run_checker` with @static-tier change + @static-object
// <test globs>, AND invoked from check_group_declarations() (AC1 — the declarations guard now
// includes the downgrade detector). Negative/positive controls: checker-mutation-cases/
// test-group-downgrade-check.sh (temp-git-repo fixture, real git output) + --selftest.

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
// getArgValue now lives in gate-script-base.ts as `flagValue` (it was one of the byte-identical
// copies of the indexOf+next-arg idiom in plugin/scripts; .quay/routine-findings.jsonl finding
// `arg-parsing-helper-family`, routine `semantic-dedup-scan`).
import { helpExit, readFileSafe, createSelftest, flagValue, isDirectEntry } from "./gate-script-base.ts";
import { canonicalTestFiles } from "./canonical-test-files.ts";
import { git as runGit } from "./git-runner.ts";
export { canonicalTestFiles };

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** The enforcement baseline: develop HEAD when this guard landed (the parent of the commit that
 * wired it). Only downgrades committed AFTER this commit are judged — historical group changes
 * (pre-guard) are documented debt and are not re-scanned. */
export const DEFAULT_BASELINE = "8ea050c7";

/** The groups a downgrade may move INTO — each silently leaves the default {product,engine} set.
 * `governance` is RETIRED (gap-retire-governance-group-merge-into-bucket) — it is no longer a
 * valid group, so it is not a downgrade target (a re-tag to it now fails closed in group_of). */
export const TARGET_GROUPS = ["serial", "lowconc"] as const;

/** The groups a downgrade moves OUT of — the default-run set. */
export const ORIGIN_GROUPS = ["product", "engine"] as const;

/** The commit-message marker that makes a downgrade legitimate (显式标注理由). */
export const MARKER = "@test-group-downgrade";

const GROUP_RE = /@test-group[ \t]+([A-Za-z]+)/;

// ── small helpers ────────────────────────────────────────────────────────────────────────────────────

/** First declared `@test-group <name>` in a source string; default `engine` when absent (AC7 —
 * an undeclared file defaults to engine, the current work surface). */
export function groupOfSource(src: string): string {
  const m = src.match(GROUP_RE);
  return m ? m[1] : "engine";
}

/** The INVOCATION is git-runner.ts's (semantic-dedup-scan finding `git-wrapper-eight-contracts`, runId
 *  `semantic-dedup-scan-1796827307783`); what stays here is this file's fold — `allowFail` decides
 *  whether a failed read is thrown or returned as the status the callers branch on.
 *
 *  ⚠️ `-c core.quotepath=false` (gap-c-quote-sibling-path-emitters-unswept, hard rule 5b): this is
 *  the file's ONE git exit. `ls-tree -r --name-only` feeds a PRESENCE SET compared against the
 *  caller's input paths, and `git grep -n <rev>` output is parsed as `<rev>:<path>:<line>:<text>` —
 *  a C-quoted non-ASCII test path would silently read as missing / unparseable. (The shared runner
 *  adds the flag for every call.) */
function git(root: string, args: string[], allowFail = false): { status: number; stdout: string; stderr: string } {
  const r = runGit(root, args);
  // `-1` = the process never ran; keep it distinguishable from a measured exit 1 (hard rule 3b).
  const status = r.status === -1 ? 1 : r.status;
  if (!allowFail && r.status !== 0) {
    throw new Error(`git ${args[0]} failed (exit ${r.status}): ${(r.stderr || r.stdout || (r.status === -1 ? "git could not be invoked" : "")).trim().slice(0, 500)}`);
  }
  return { status, stdout: r.stdout, stderr: r.stderr };
}

// ── git set helpers ──────────────────────────────────────────────────────────────────────────────────

/** A git read's verdict: the data AND whether it was actually obtained.
 *
 *  硬规则 3b — the reason this is a struct and not a bare Set: BOTH batched reads below used to
 *  fold "could not read" into the SAME value as "read, nothing there" (an empty set / an empty
 *  group map). Every downstream judgment is written on top of "absence means not-a-target", so that
 *  fold silently INVERTED the guard's filter (see the header's exit-3 note). A read failure must
 *  reach the caller as its own value. */
interface GitRead<T> {
  value: T;
  readable: boolean;
  reason: string | null;
}

/** `git grep`'s exit 1 means "no matches" ONLY when it wrote no diagnostic: an unreadable blob makes
 *  it exit 1 as well, but with `error: '<rev>:<path>': unable to read <oid>` on stderr (measured
 *  2026-12-16 on a fixture with one loose blob removed). Exit alone therefore cannot distinguish
 *  "clean, nothing declared" from "read failed" — stderr is the second half of the predicate. */
function isCleanNoMatch(status: number, stderr: string): boolean {
  return status === 1 && !/^(fatal|error):/m.test(stderr);
}

/** Which of `files` exists at `rev`. */
function gitFilesAtRev(root: string, rev: string, files: string[]): GitRead<Set<string>> {
  if (files.length === 0) return { value: new Set(), readable: true, reason: null };
  const r = git(root, ["ls-tree", "-r", rev, "--name-only", "--", ...files], true);
  if (r.status !== 0) {
    return {
      value: new Set(),
      readable: false,
      reason: `git ls-tree -r ${rev} exited ${r.status}: ${(r.stderr || r.stdout).trim().slice(0, 300)}`,
    };
  }
  return { value: new Set(r.stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)), readable: true, reason: null };
}

/** A rev's `files` snapshot: which exist there, and each one's DECLARED group.
 *
 *  ⚡ BATCHED (gap-suite-split-15-over-30s-test-files): this replaces a per-file `git show <rev>:<f>`
 *  fan-out. The split of 15 monoliths into 133 shards took the check's git-spawn count from ~40 to
 *  **395** (measured: 395 spawns / 17967ms on the 16-core dev host, ~45ms each), which pushed
 *  `scripts/test.sh --list-files` from ~1s to ~19s — and the runner-grouping family shells out to
 *  that probe 1-4x per shard, so the probe's cost surfaced as >30s test files (AC3). TWO git calls
 *  now cover the whole set, with byte-identical judgment:
 *    presence — one `git ls-tree` (unchanged, was already batched);
 *    group    — one `git grep`, NOT one `git show` per file. `groupOfSource` takes the FIRST
 *               `@test-group <name>` occurrence in the file; `git grep` emits matches in path order
 *               then line order, so the first hit per path IS that occurrence.
 *  The old code's separate `git grep -l` pre-filter is subsumed: a file whose DECLARED group is a
 *  target necessarily contains a target token, so "grep any target token, then verify the declared
 *  group" and "read every declared group, then keep the targets" select exactly the same set — while
 *  the latter needs no per-candidate verification. The over-match the pre-filter guarded against (an
 *  engine-declared file whose BODY writes an "@test-group serial" fixture literal,
 *  gap-suite-classification-lpt-scheduler-ts-ization's suite-scheduler.test.mjs) is still rejected,
 *  because `GROUP_RE` only ever reads the FIRST occurrence. */
interface RevSnapshot {
  present: Set<string>;
  groups: Map<string, string>;
  readable: boolean;
  reason: string | null;
}

function presenceAndGroupsAtRev(root: string, rev: string, files: string[]): RevSnapshot {
  const ls = gitFilesAtRev(root, rev, files);
  const groups = new Map<string, string>();
  if (!ls.readable) return { present: ls.value, groups, readable: false, reason: ls.reason };
  const present = ls.value;
  if (present.size === 0) return { present, groups, readable: true, reason: null };
  const r = git(root, ["grep", "-n", "-I", "-E", "@test-group[[:space:]]+[A-Za-z]+", rev, "--", ...files], true);
  if (r.status !== 0 && !isCleanNoMatch(r.status, r.stderr)) {
    return {
      present,
      groups,
      readable: false,
      reason: `git grep ${rev} exited ${r.status}: ${(r.stderr || r.stdout).trim().slice(0, 300)}`,
    };
  }
  if (r.status === 0) {
    const prefix = `${rev}:`;
    for (const raw of r.stdout.split(/\r?\n/)) {
      if (!raw) continue;
      // `git grep -n <rev>` emits `<rev>:<path>:<lineno>:<content>`.
      const line = raw.startsWith(prefix) ? raw.slice(prefix.length) : raw;
      const c1 = line.indexOf(":");
      if (c1 === -1) continue;
      const f = line.slice(0, c1);
      if (groups.has(f)) continue; // first hit per path wins — git grep is ordered by line number
      const c2 = line.indexOf(":", c1 + 1);
      const m = (c2 === -1 ? "" : line.slice(c2 + 1)).match(GROUP_RE);
      if (m) groups.set(f, m[1]);
    }
  }
  return { present, groups, readable: true, reason: null };
}

/** The declared group of `file` from a `presenceAndGroupsAtRev` snapshot, or `null` when the file is
 *  ABSENT at that rev — `groupAt()`'s exact contract, without its per-file `git show`. An absent file
 *  and a present-but-undeclared file are different judgments (null vs the `engine` default of AC7).
 *  ⛔ Only meaningful on a READABLE snapshot (`readable:false` ⇒ the caller must not judge at all). */
function groupFrom(pg: { present: Set<string>; groups: Map<string, string> }, file: string): string | null {
  if (!pg.present.has(file)) return null;
  return pg.groups.get(file) ?? "engine";
}

/** The subset of `files` whose DECLARED group at `rev` is a target (serial|lowconc), WITH the read's
 *  own verdict (硬规则 3b): an unreadable snapshot must never present as "no target at this rev". */
function gitTargetFiles(root: string, rev: string, files: string[]): GitRead<Set<string>> {
  const pg = presenceAndGroupsAtRev(root, rev, files);
  const out = new Set<string>();
  for (const [f, g] of pg.groups) {
    if ((TARGET_GROUPS as readonly string[]).includes(g)) out.add(f);
  }
  return { value: out, readable: pg.readable, reason: pg.reason };
}

/** Commits in <baseline>..HEAD that changed any target-group token's occurrence count in ANY of
 *  `files`, with the paths that commit touched.
 *
 *  ⚡ BATCHED: the old form spawned `git log -S` PER FILE PER TOKEN (3 × every candidate — 147 of the
 *  395 spawns measured). git's multiple `-S` are ANDed, so one call per TOKEN over the whole path set
 *  is the batched equivalent. `--name-only` lists every path the commit touched (a SUPERSET of the
 *  paths whose token count changed) — `detectDowngrades` narrows it back down exactly, by keeping
 *  only the (commit, file) pairs whose DECLARED GROUP actually changed. That filter is what makes the
 *  superset safe: a commit that merely touched a file without moving its group is dropped, so no
 *  violation can be attributed to the wrong commit. */
function targetTokenCommits(
  root: string,
  baseline: string,
  files: string[]
): GitRead<Map<string, { subject: string; touched: Set<string> }>> {
  const out = new Map<string, { subject: string; touched: Set<string> }>();
  if (files.length === 0) return { value: out, readable: true, reason: null };
  for (const token of TARGET_GROUPS) {
    const r = git(
      root,
      // %x01 (SOH) is the record separator — NOT a literal NUL: node's spawnSync refuses argv
      // elements containing NUL bytes.
      ["log", `${baseline}..HEAD`, "--format=%x01%H%x09%s", "--name-only", "-S", `@test-group ${token}`, "--", ...files],
      true
    );
    // 硬规则 3b: a failed `git log -S` used to `continue`, i.e. "could not walk the range" became
    // "no commit in the range moved a target token" — a false PASS of exactly the shape this guard
    // exists to prevent. `git log` exits 0 for an empty range, so any non-zero here is a real failure.
    if (r.status !== 0) {
      return {
        value: out,
        readable: false,
        reason: `git log ${baseline}..HEAD -S "@test-group ${token}" exited ${r.status}: ${(r.stderr || r.stdout).trim().slice(0, 300)}`,
      };
    }
    let cur: { subject: string; touched: Set<string> } | null = null;
    for (const raw of r.stdout.split(/\r?\n/)) {
      if (raw.startsWith("\x01")) {
        const t = raw.slice(1);
        const tab = t.indexOf("\t");
        const sha = tab === -1 ? t.trim() : t.slice(0, tab);
        const subject = tab === -1 ? "" : t.slice(tab + 1);
        if (!sha) {
          cur = null;
          continue;
        }
        cur = out.get(sha) ?? { subject, touched: new Set<string>() };
        out.set(sha, cur);
        continue;
      }
      const p = raw.trim();
      if (p && cur) cur.touched.add(p);
    }
  }
  return { value: out, readable: true, reason: null };
}

// ── the detection ─────────────────────────────────────────────────────────────────────────────────────

export interface DowngradeViolation {
  kind: "uncommitted" | "committed";
  file: string;
  fromGroup: string;
  toGroup: string;
  commit?: string;
  subject?: string;
}

export interface DowngradeResult {
  violations: DowngradeViolation[];
  files: number;
  baseline: string;
  /** 硬规则 3b: `false` ⇒ a rev snapshot could not be read; `violations` is then NOT a verdict. */
  evaluated: boolean;
  /** Why the guard could not judge (null when evaluated). */
  reason: string | null;
}

/** Detect un-reasoned @test-group downgrades in `root` against the `baseline` commit. Pure git +
 * fs — the mutation case and --selftest drive it over temp repos. */
export function detectDowngrades(root: string, baseline: string): DowngradeResult {
  const files = canonicalTestFiles(root);

  // Working-tree groups (what test.sh would run today).
  const wtGroups = new Map<string, string>();
  for (const rel of files) {
    wtGroups.set(rel, groupOfSource(readFileSafe(path.join(root, rel))));
  }
  const wtTarget = new Set(files.filter((f) => (TARGET_GROUPS as readonly string[]).includes(wtGroups.get(f)!)));

  const headPG = presenceAndGroupsAtRev(root, "HEAD", files);
  if (!headPG.readable) {
    return { violations: [], files: files.length, baseline, evaluated: false, reason: headPG.reason };
  }
  const headFiles = headPG.present;
  const headList = [...headFiles];
  const headTargetRead = gitTargetFiles(root, "HEAD", headList);
  if (!headTargetRead.readable) {
    return { violations: [], files: files.length, baseline, evaluated: false, reason: headTargetRead.reason };
  }
  const headTarget = headTargetRead.value;
  // 硬规则 3b (the CI-host failure this closes): if the BASELINE read degrades, `baseTarget` comes
  // back empty and the "already-target at baseline ⇒ historical" filter below silently stops
  // filtering — every current target file becomes a candidate and the guard reports violations the
  // baseline read would have excluded (measured 2026-12-16: 5 phantom hits on CI, 0 locally on the
  // SAME commit). Judge NOTHING on a snapshot the guard could not read.
  const baseTargetRead = gitTargetFiles(root, baseline, headList);
  if (!baseTargetRead.readable) {
    return { violations: [], files: files.length, baseline, evaluated: false, reason: baseTargetRead.reason };
  }
  const baseTarget = baseTargetRead.value;

  const violations: DowngradeViolation[] = [];

  // 1) Uncommitted downgrades: working-tree group is a target, HEAD group is product/engine, and the
  //    file exists at HEAD (a NEW file may declare any group — C3 in test-framework-policy-check).
  //    A file whose HEAD group is NOT product/engine (a retired-group→target lateral move, e.g.
  //    governance→serial after governance retired — gap-retire-governance-group-merge-into-bucket)
  //    never left the default set, so it is NOT a downgrade.
  for (const f of wtTarget) {
    if (headTarget.has(f)) continue; // committed state is already target → judged by path 2
    if (!headFiles.has(f)) continue; // new file created with a target group → allowed
    const from = groupFrom(headPG, f) ?? "engine";
    if (!(ORIGIN_GROUPS as readonly string[]).includes(from)) continue; // lateral move, not a downgrade
    violations.push({ kind: "uncommitted", file: f, fromGroup: from, toGroup: wtGroups.get(f)! });
  }

  // 2) Committed downgrades: HEAD group is a target, baseline group was product/engine (or absent),
  //    and some commit after baseline moved it out of the default set without the marker.
  const committedCandidates = [...headTarget].filter((f) => !baseTarget.has(f)); // already-target at baseline → historical, no re-scan
  if (committedCandidates.length > 0) {
    const commitsRead = targetTokenCommits(root, baseline, committedCandidates);
    if (!commitsRead.readable) {
      return { violations: [], files: files.length, baseline, evaluated: false, reason: commitsRead.reason };
    }
    const commits = commitsRead.value;
    // Snapshot cache keyed by (rev, path-subset): a rev is re-read only when a DIFFERENT commit
    // touches a different set of files. Snapshotting each rev over the WHOLE candidate list instead
    // was measured slower (the `git grep` output grows with the path list) — keep the narrow reads.
    const snapCache = new Map<string, RevSnapshot>();
    const snapAt = (rev: string, list: string[]) => {
      const key = `${rev}\0${list.join(",")}`;
      const hit = snapCache.get(key);
      if (hit) return hit;
      const pg = presenceAndGroupsAtRev(root, rev, list);
      snapCache.set(key, pg);
      return pg;
    };
    for (const [sha, { subject, touched }] of commits) {
      const candidates = [...touched].filter((f) => headTarget.has(f) && !baseTarget.has(f)).sort();
      if (candidates.length === 0) continue;
      const before = snapAt(`${sha}^`, candidates);
      const after = snapAt(sha, candidates);
      // A per-commit snapshot that could not be read means THIS commit's move is unjudgeable —
      // skipping it would drop a real violation (the false-PASS direction of 硬规则 3b).
      if (!before.readable) {
        return { violations: [], files: files.length, baseline, evaluated: false, reason: before.reason };
      }
      if (!after.readable) {
        return { violations: [], files: files.length, baseline, evaluated: false, reason: after.reason };
      }
      for (const f of candidates) {
        const gBefore = groupFrom(before, f);
        const gAfter = groupFrom(after, f);
        // Created (or deleted) by this commit → not a move out of the default set (a NEW file may
        // declare any group, C3 in test-framework-policy-check — the same rule path 1 applies).
        if (gBefore === null || gAfter === null) continue;
        if (gBefore === gAfter) continue; // this commit touched the file but did not move its group
        // The batched `-S --name-only` over-selects (it lists every path the commit touched); these
        // two filters restore the per-file `-S` judgment exactly: the move must be ORIGIN → TARGET.
        if (!(ORIGIN_GROUPS as readonly string[]).includes(gBefore)) continue;
        if (!(TARGET_GROUPS as readonly string[]).includes(gAfter)) continue;
        if (subject.includes(MARKER)) continue;
        violations.push({ kind: "committed", file: f, fromGroup: gBefore, toGroup: groupFrom(headPG, f) ?? gAfter, commit: sha, subject });
      }
    }
  }

  return { violations, files: files.length, baseline, evaluated: true, reason: null };
}

// ── CLI ───────────────────────────────────────────────────────────────────────────────────────────────

function usage(): never {
  console.error(
    "usage: node test-group-downgrade-check.ts [--root <repo-root>] [--baseline <sha>] [--json] [--selftest]\n" +
      "Exit: 0 = no un-reasoned @test-group downgrade; 1 = violation(s); 2 = usage/environment error; " +
      "3 = NOT-EVALUATED (a rev snapshot could not be read)."
  );
  process.exit(2);
}

export function main(argv: string[]): number {
  const args = argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) helpExit("usage: node test-group-downgrade-check.ts [--root <repo-root>] [--baseline <sha>] [--json] [--selftest]");
  if (args.includes("--selftest")) {
    return runSelftest() ? 0 : 1;
  }
  const asJson = args.includes("--json");
  const positional = args.filter((a) => !a.startsWith("--"));
  const root = path.resolve(positional[0] ?? process.cwd());
  const baseline = flagValue(args, "--baseline") ?? DEFAULT_BASELINE;

  if (!fs.existsSync(path.join(root, "scripts", "test.sh"))) {
    console.error(`ERROR: ${path.join(root, "scripts", "test.sh")} not found — is <repo-root> correct?`);
    return 2;
  }

  // 硬规则 3b: a broken/missing baseline FAILS CLOSED — a downgrade check that cannot see the
  // baseline must never return the same value as "no downgrades".
  const verify = git(root, ["rev-parse", "--verify", `${baseline}^{commit}`], true);
  if (verify.status !== 0) {
    console.error(
      `NOT-EVALUATED: baseline commit ${baseline} is not present in this worktree — the @test-group downgrade guard cannot see its enforcement baseline. ` +
        `A downgrade after the baseline would be invisible (硬规则 3b: 无法评估 ≠ 合格). ` +
        `Run in a real checkout with ${baseline} in history, or pass --baseline <sha>.`
    );
    return 2;
  }

  const result = detectDowngrades(root, baseline);

  // 硬规则 3b: a snapshot the guard could not READ is its own value — never `ok:true` (a false PASS)
  // and never a violation list (phantom reds). Exit 3 is the repo's NOT-EVALUATED code.
  if (!result.evaluated) {
    if (asJson) {
      console.log(JSON.stringify({ ok: false, evaluated: false, reason: result.reason, baseline, files: result.files, violations: [] }, null, 2));
      return 3;
    }
    console.error(
      `NOT-EVALUATED: the @test-group downgrade guard could not read a rev snapshot — ${result.reason}\n` +
        `Nothing was judged (硬规则 3b: 读不出来 ≠ 没有降级). The judgment that degrades silently is the ` +
        `baseline target set: an unreadable baseline makes every current target file a candidate.`
    );
    return 3;
  }

  if (asJson) {
    console.log(JSON.stringify({ ok: result.violations.length === 0, evaluated: true, reason: null, baseline, files: result.files, violations: result.violations }, null, 2));
    return result.violations.length === 0 ? 0 : 1;
  }

  console.log(`test-group-downgrade-check — @test-group downgrade guard (baseline ${baseline}, ${result.files} glob file(s))`);
  if (result.violations.length === 0) {
    console.log("PASS: no test file was moved out of the default {product,engine} set without a commit-message reason.");
    return 0;
  }
  console.log(`FAIL: ${result.violations.length} un-reasoned @test-group downgrade(s):`);
  for (const v of result.violations) {
    if (v.kind === "committed") {
      console.log(`  - [committed] ${v.file}: ${v.fromGroup} → ${v.toGroup} (commit ${v.commit?.slice(0, 7)} "${v.subject}")`);
      console.log(`      a move out of {product,engine} must carry the reason marker "${MARKER}" in the commit message`);
    } else {
      console.log(`  - [uncommitted] ${v.file}: ${v.fromGroup} → ${v.toGroup} (working tree, not committed)`);
      console.log(`      commit the downgrade first with the reason marker "${MARKER}" in the commit message`);
    }
  }
  return 1;
}

// ── selftest (ADR-018: demonstrate BOTH the RED and GREEN state) ─────────────────────────────────────

export function runSelftest(): boolean {
  const st = createSelftest({ flavor: "counters", label: "test-group-downgrade-check" });
  const check = st.check;

  // Pure helpers.
  check("groupOfSource: engine", groupOfSource('// @test-group engine\n') === "engine");
  check("groupOfSource: lowconc", groupOfSource('// @test-group lowconc\n') === "lowconc");
  check("groupOfSource: default engine", groupOfSource('// no declaration\n') === "engine");
  check("groupOfSource: first only", groupOfSource('// @test-group serial\n// @test-group engine\n') === "serial");
  check("MARKER present", "@test-group-downgrade move flaky".includes(MARKER));
  check("MARKER absent", "move flaky to serial".includes(MARKER) === false);

  // Integration: temp git repos with real engine→serial downgrades. Each scenario gets a FRESH
  // repo (a prior RED case in the same history would legitimately stay red and mask a later GREEN).
  const makeFixture = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "test-group-downgrade-"));
    const run = (args: string[]) => git(dir, args, true);
    const testFile = "plugin/test/fixture.test.mjs";
    const src = (g: string) => `// @test-group ${g}\nimport { test } from "node:test";\ntest("x", () => {});\n`;
    fs.mkdirSync(path.join(dir, "plugin", "test"), { recursive: true });
    fs.mkdirSync(path.join(dir, "scripts"), { recursive: true });
    fs.writeFileSync(path.join(dir, "scripts", "test.sh"), 'glob=(plugin/test/*.test.mjs)\n');
    fs.writeFileSync(path.join(dir, "seed.txt"), "a\n");
    run(["init", "-q"]);
    run(["config", "user.email", "t@t"]);
    run(["config", "user.name", "t"]);
    run(["add", "seed.txt"]);
    run(["commit", "-qm", "c1"]);
    fs.writeFileSync(path.join(dir, testFile), src("engine"));
    run(["add", testFile]);
    run(["commit", "-qm", "add engine test"]);
    const baseline = run(["rev-parse", "HEAD"]).stdout.trim();
    return { dir, run, testFile, src, baseline };
  };
  const cleanup = (dir: string) => fs.rmSync(dir, { recursive: true, force: true });

  try {
    // GREEN baseline: no downgrade.
    {
      const fx = makeFixture();
      try {
        let res = detectDowngrades(fx.dir, fx.baseline);
        check("GREEN: no downgrade passes", res.violations.length === 0, JSON.stringify(res.violations));

        // RED: uncommitted engine→serial downgrade.
        fs.writeFileSync(path.join(fx.dir, fx.testFile), fx.src("serial"));
        res = detectDowngrades(fx.dir, fx.baseline);
        check("RED: uncommitted downgrade detected", res.violations.length === 1 && res.violations[0].kind === "uncommitted" && res.violations[0].toGroup === "serial", JSON.stringify(res.violations));

        // RED: committed downgrade WITHOUT marker.
        fx.run(["commit", "-aqm", "move to serial"]);
        res = detectDowngrades(fx.dir, fx.baseline);
        check("RED: committed downgrade without marker detected", res.violations.length === 1 && res.violations[0].kind === "committed" && !res.violations[0].subject!.includes(MARKER), JSON.stringify(res.violations));
      } finally {
        cleanup(fx.dir);
      }
    }

    // GREEN: committed downgrade WITH marker.
    {
      const fx = makeFixture();
      try {
        fs.writeFileSync(path.join(fx.dir, fx.testFile), fx.src("serial"));
        fx.run(["commit", "-aqm", `test: ${MARKER} move flaky to serial`]);
        const res = detectDowngrades(fx.dir, fx.baseline);
        check("GREEN: marked downgrade passes", res.violations.length === 0, JSON.stringify(res.violations));
      } finally {
        cleanup(fx.dir);
      }
    }

    // NOT-EVALUATED (硬规则 3b, gap-ac265-develop-ci-second-regression): a BASELINE snapshot that
    // cannot be READ must not present as "no target at baseline". Construction: HEAD is given its own
    // readable blob, then the BASELINE blob is removed from the object store — exactly the CI shape
    // (the HEAD read succeeds, the baseline read degrades to `error: unable to read <oid>`). Before
    // the fix this returned `violations: []` + the baseline target set EMPTY, i.e. every current
    // target file became a candidate and the guard reported phantom downgrades.
    {
      const fx = makeFixture();
      try {
        fs.writeFileSync(path.join(fx.dir, fx.testFile), fx.src("serial"));
        fx.run(["commit", "-aqm", "move to serial"]);
        const blob = fx.run(["rev-parse", `${fx.baseline}:${fx.testFile}`]).stdout.trim();
        fs.rmSync(path.join(fx.dir, ".git", "objects", blob.slice(0, 2), blob.slice(2)), { force: true });
        const res = detectDowngrades(fx.dir, fx.baseline);
        check(
          "NOT-EVALUATED: an unreadable BASELINE snapshot is not 'no downgrade at baseline'",
          res.evaluated === false && res.violations.length === 0 && /unable to read|grep/.test(res.reason ?? ""),
          JSON.stringify(res),
        );
      } finally {
        cleanup(fx.dir);
      }
    }

    // GREEN: NEW file created with a target group is not a downgrade.
    {
      const fx = makeFixture();
      try {
        fs.writeFileSync(path.join(fx.dir, "plugin/test/new-serial.test.mjs"), fx.src("serial"));
        fx.run(["add", "plugin/test/new-serial.test.mjs"]);
        fx.run(["commit", "-qm", "add new serial test"]);
        const res = detectDowngrades(fx.dir, fx.baseline);
        check("GREEN: new file with target group passes", res.violations.length === 0, JSON.stringify(res.violations));
      } finally {
        cleanup(fx.dir);
      }
    }

    // GREEN: an origin-declared file whose BODY mentions a target token is NOT a downgrade —
    // gitTargetFiles must read the DECLARED group (first `@test-group`), not grep any occurrence.
    // gap-suite-classification-lpt-scheduler-ts-ization's suite-scheduler.test.mjs writes
    // "@test-group serial"/"@test-group lowconc" fixture files and was falsely flagged engine → engine.
    {
      const fx = makeFixture();
      try {
        fs.appendFileSync(path.join(fx.dir, fx.testFile), "\n// fixture writer emits: @test-group serial\n");
        fx.run(["commit", "-aqm", "add body target-token literal (not a downgrade)"]);
        const res = detectDowngrades(fx.dir, fx.baseline);
        check("GREEN: body target-token mention on an engine file is not a downgrade", res.violations.length === 0, JSON.stringify(res.violations));
      } finally {
        cleanup(fx.dir);
      }
    }
  } finally {
    // no-op — per-fixture cleanup already ran
  }
  return st.report();
}

const isDirect = isDirectEntry(import.meta, undefined, "test-group-downgrade-check");
if (isDirect) {
  process.exit(main(process.argv));
}
