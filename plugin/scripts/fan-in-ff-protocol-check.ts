#!/usr/bin/env node
// fan-in-ff-protocol-check.ts — AC62 protocol checker (判据2 能取假 / 判据3 失败路径).
// (tasks/gap-ac62-fan-in-ff-merge-lock-protocol, SPEC-fan-in-ff-merge-lock-2026-08-14)
//
// The fan-in protocol: 无锁段自测 (merge develop + full suite + doc check) + 持锁段 (`git merge
// --ff-only` under a merge lock that wraps ONLY the ff). This checker makes the protocol's
// can-be-false criteria mechanical:
//
//   判据2a — a NON-ff fan-in merge on develop ⇒ RED. After the protocol, a correct fan-in is a
//           fast-forward: develop advances to the task tip and NO fan-in merge commit is created.
//           A merge commit whose subject matches the fan-in convention (`merge: fan-in task/<id> …`
//           or git's own `Merge branch 'task/<id>'`) is a protocol violation. Historical fan-ins
//           (pre-protocol) are all such commits, so a `--baseline <ref>` is REQUIRED for a hard
//           verdict: only fan-in merge commits in `<baseline>..<develop>` are scanned. WITHOUT a
//           baseline the checker cannot tell a new violation from history ⇒ NOT-EVALUATED
//           (evaluated:false, exit 0 — 硬规则 3b: 无法评估 ≠ 合格, never conflated with green).
//   判据2b — a SUITE CALL INSIDE the locked section ⇒ RED. The merge lock is held for milliseconds
//           around the ff only; if any lock-hold interval (from .quay/fan-in-merge-lock-events.jsonl,
//           written by fan-in-ff-merge.sh) overlaps the suite-run interval (from
//           .quay/full-suite-state.json), the lock covered something it must not (AC4). A missing
//           lock-events file (no fan-in ever held the lock) is a VACUOUS pass; a MALFORMED lock log
//           (an unpaired acquire) is NOT-EVALUATED (cannot build the hold intervals).
//   判据3 — a retry record that lacks any of {taskId, attempt:int≥1, developHead:40-hex, ts} ⇒ RED.
//           The retry record is the anti-livelock data (§7) — a malformed record is unusable for
//           the "同一任务 ff 失败 ≥3 次" trigger. An absent/empty retry file is a PASS (no failures
//           recorded — nothing to validate).
//   判据4 — (gap-fanin-validated-candidate-outside-global-lock; REPLACES gap-fan-in-workflow-lock-and-S1
//           AC4 修订) the LOCK-OUTSIDE verification protocol: every recorded landing must have landed
//           the EXACT candidate its pre-landing gates verified (`.quay/fan-in-validated-candidates.jsonl`
//           `candidate-landed` {task, baseSha, candidateSha, landedSha} must match a `validated-candidate`
//           record exactly), AND no verification record may be written INSIDE that task's fan-in-lock
//           hold (that would mean the ~20-minute verification went back under the global lock). The
//           FORMER containment invariant ("the fan-in lock must cover the suite") is deliberately GONE:
//           the suite is now EXPECTED outside the lock, so keeping it would red every honest run.
//           No `candidate-landed` records yet ⇒ NOT-EVALUATED (硬规则 3b — never folded into green).
//
// Each sub-check runs when its inputs are present; the aggregate verdict is RED if ANY sub-check is
// RED. `evaluated` is true iff at least one sub-check produced a hard verdict (per sub-check the
// NOT-EVALUATED state is reported distinctly, never folded into green).
//
// Exit codes: 0 = PASS (or NOT-EVALUATED — read `evaluated`), 1 = RED (a protocol violation),
//             2 = usage/environment error.
//
// Run:
//   node --experimental-strip-types fan-in-ff-protocol-check.ts [--root <dir>] [--develop <ref>]
//       [--baseline <ref>] [--lock-events <file>] [--suite-state <file>] [--retry-record <file>]
//       [--json] [--help]

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
// getArgValue now lives in gate-script-base.ts as `flagValue` (it was one of the byte-identical
// copies of the indexOf+next-arg idiom in plugin/scripts; .quay/routine-findings.jsonl finding
// `arg-parsing-helper-family`, routine `semantic-dedup-scan`).
// `readJsonlLines` (sentinel-preserving carrier reader) — semantic-dedup-scan finding
// `byte-identical-body` (routine `semantic-dedup-scan`, runId `semantic-dedup-scan-1790592211995`)
// found this module's private copy byte-identical to direct-to-develop-bypass-check.ts's; it now
// lives in gate-script-base.ts, once. ⛔ NOT `readJsonLines` — that one drops the malformed row and
// returns [] for an absent carrier, which would make the `__unparseable` branches below permanently
// false (see the boundary test in plugin/test/gate-script-base.test.mjs).
import { isDirectEntry, flagValue, readJsonlLines } from "./gate-script-base.ts";

// ── Constants ─────────────────────────────────────────────────────────────────────────────────────────

/** A fan-in merge commit subject: the convention `merge: fan-in task/<id> …` OR git's own auto
 *  subject for a task-branch merge `Merge branch 'task/<id>'`. A merge commit (2+ parents) whose
 *  subject matches this on develop after the protocol baseline is a NON-ff fan-in violation.
 *
 *  ⚠️ 2026-08-14 gap-ac78 fix: the bare `fan-in` alternative was TOO BROAD — it matched the LEGITIMATE
 *  step-1 `git merge develop` commit subject `Merge branch 'develop' into task/<id>` whenever the task
 *  id contains "fan-in" (e.g. task/gap-ac78-fan-in-workflow-a6-check), reddening the gate on the
 *  protocol's OWN designed flow (SPEC §3: step 1 produces a merge commit that ff carries onto develop).
 *  Tightened to the two actual fan-in conventions: the `merge: fan-in ` prefix (the explicit non-ff
 *  fan-in subject) and git's `Merge branch 'task/<id>'` (a --no-ff merge of a task branch).
 *
 *  ⚠️ 2026-09-01 fix (gap-fan-in-ff-protocol-check-false-positive-task-branch-merge): the git auto
 *  alternative `Merge branch 'task/` matched ANY task-branch merge WITHOUT distinguishing the TARGET
 *  branch. The protocol constrains DEVELOP history only (fan-in's ff target is develop), but a
 *  legitimate feature/skill merge into main/manager-doc (doc branch) — e.g. 58eaaa2d0 `Merge branch
 *  'task/quay-file-task-skill' into main/manager-doc` — carries the SAME `branch 'task/` prefix and
 *  is ff-carried to develop by the doc→develop sync, so it false-reddened 判据2a (deterministically
 *  blocked every fan-in from 14:15Z). Tightened to match only "merge into develop": the git auto
 *  subject must end there (`( into develop)?$` — a plain `Merge branch 'task/<id>'` with no `into`
 *  clause is a plain `git merge --no-ff task/<id>` ON develop and still counts), NOT `into
 *  main/manager-doc` / `into integration` / any other non-develop target. */
export const FAN_IN_MERGE_SUBJECT_RE = /\bmerge: fan-in |Merge (remote-tracking )?branch 'task\/[^']*'( into develop)?$/i;

/** A valid retry-record entry: taskId (string), attempt (int ≥ 1), developHead (40-hex), ts (ISO
 *  `YYYY-MM-DDTHH:MM:SSZ`). Missing/extra fields are allowed but these four must be well-formed. */
const ISO_TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const HEX40_RE = /^[0-9a-f]{40}$/;

// ── Pure: 判据2a (non-ff fan-in on develop) ───────────────────────────────────────────────────────────

/**
 * Decide 判据2a from a list of merge-commit subjects on `<baseline>..<develop>`. PURE: the caller
 * resolves the git log; tests inject deterministic subjects.
 * @param {string[]} mergeSubjects — subjects of every MERGE commit in <baseline>..<develop>
 * @returns {{ok:boolean, violations:string[], evaluated:boolean, reason:string}}
 */
export function checkNonFfFanIn(mergeSubjects) {
  const violations = (mergeSubjects ?? []).filter((s) => FAN_IN_MERGE_SUBJECT_RE.test(String(s ?? "")));
  if (violations.length > 0) {
    return { ok: false, violations, evaluated: true, reason: "non-ff-fan-in-merge-on-develop" };
  }
  return { ok: true, violations: [], evaluated: true, reason: "no-non-ff-fan-in-merge" };
}

// ── Pure: 判据2b (suite call inside the locked section) ───────────────────────────────────────────────

/**
 * THE pairing key for lock-event acquire/release pairing: `(taskId, runId, pid)` — the same set
 * `readFanInLockHold` (worker-fan-in.ts) selects an event by, i.e. the key the codebase itself calls
 * canonical. ⛔ ONE definition, two consumers (`buildLockHoldIntervals` below; `pairLockHolds` in
 * fan-in-queueing-model.ts) — 硬规则 5b. With two key definitions the SAME lock-event log yields two
 * different interval sets and two different malformed verdicts, so a verdict about a carrier depends
 * on which consumer asked (gap-fan-in-lock-hold-pairing-two-divergent-keys: this checker keyed on
 * `(taskId, pid)` while the model keyed on `(taskId, runId, pid)`, so two runs of one task under a
 * recycled pid read as two intervals to the model and as a double-acquire violation here).
 *
 * Only the KEY is shared. Each consumer keeps its own POLICY over it, written down at the consumer:
 * this checker treats a second acquire on an OPEN key as a protocol violation (`malformed`); the
 * model treats unpaired events as counted statistics (last acquire wins). ⛔ Do not unify the policy.
 * PURE.
 */
export function lockHoldKey(e) {
  const taskId = e?.taskId ?? "?";
  const runId = e?.runId ?? "?";
  const pid = e?.pid ?? "?";
  return `${taskId}|${runId}|${pid}`;
}

/**
 * Build lock-hold intervals from the lock-events log lines. Each line: `{event:"acquire"|"release",
 * epoch:number, ...}`. A hold interval is the pair (acquireEpoch, next releaseEpoch) for the same
 * lockHoldKey (taskId, runId, pid). Returns `{ intervals, malformed }` — malformed=true when a log
 * cannot be paired (a release without a preceding acquire, an acquire with no following release, an
 * unparseable line).
 *
 * POLICY (this consumer's half of the shared key — ⛔ intentionally NOT the model's): a second
 * acquire while a key is already open is a PROTOCOL VIOLATION, not a new interval, so the FIRST
 * acquire wins and the log is reported malformed. A run that legitimately acquires twice does so
 * under a different runId (a retry) ⇒ a different key ⇒ a second interval, not a violation.
 * PURE.
 * @param {Array<Record<string, any>>} events
 */
export function buildLockHoldIntervals(events) {
  const intervals = [];
  const open = new Map(); // lockHoldKey(event) → acquire epoch
  let malformed = false;
  for (const e of events) {
    if (!e || (e.event !== "acquire" && e.event !== "release")) { malformed = true; continue; }
    if (typeof e.epoch !== "number" || Number.isNaN(e.epoch)) { malformed = true; continue; }
    const key = lockHoldKey(e);
    if (e.event === "acquire") {
      if (open.has(key)) { malformed = true; continue; } // double acquire without release
      open.set(key, e.epoch);
    } else { // release
      const start = open.get(key);
      if (start == null) { malformed = true; continue; } // release without acquire
      // Carry taskId on the interval so 判据2b can scope the overlap to the SAME task's lock
      // (gap-fan-in-ff-protocol-check-cross-task-false-positive): a concurrent other-task ff merge
      // falling inside this task's suite window is a legitimate cross-task overlap, not a violation.
      intervals.push({ start, end: e.epoch, key, taskId: e.taskId });
      open.delete(key);
    }
  }
  if (open.size > 0) malformed = true; // unclosed acquires
  return { intervals, malformed };
}

/**
 * Decide 判据2b: does any lock-hold interval overlap the suite-run interval `[suiteStart, suiteEnd]`?
 * Scoped by taskId when the suite run carries one (cross-task overlap is a legitimate concurrency,
 * not a suite-call-inside-the-lock violation). PURE.
 * @param {{start:number,end:number,taskId?:string}[]} holdIntervals
 * @param {{start:number,end:number,taskId?:string|null}|null} suiteRun — null when the suite state has no run to compare
 * @returns {{ok:boolean, overlaps:{start:number,end:number,taskId?:string}[], evaluated:boolean, reason:string}}
 */
export function checkSuiteInLock(holdIntervals, suiteRun) {
  if (suiteRun == null) {
    // No suite-run interval to compare against — the overlap property cannot be evaluated.
    return { ok: true, overlaps: [], evaluated: false, reason: "no-suite-run-interval" };
  }
  // 判据2b scoping (gap-fan-in-ff-protocol-check-cross-task-false-positive): the protocol violation
  // is a SUITE call inside the SAME task's locked section (SPEC §4 — the merge lock covers the ff,
  // the suite covers the 无锁段 self-test; the two locks are "对象不相干"). In a concurrent multi-
  // worktree fan-in, task A's suite (tens of minutes) and task B's millisecond ff merge legitimately
  // overlap in wall-clock time — that is NOT a violation, and flagging it is a cross-task false
  // positive. So when the suite run carries a taskId, only a lock-hold for that SAME task is a
  // violation. When the suite run lacks a taskId (legacy state), fall back to the unscoped temporal
  // overlap (backward-compatible).
  const suiteTaskId = suiteRun.taskId;
  const overlaps = holdIntervals.filter((h) => {
    const temporalOverlap = h.start <= suiteRun.end && h.end >= suiteRun.start;
    if (!temporalOverlap) return false;
    if (suiteTaskId != null) return h.taskId === suiteTaskId;
    return true; // legacy suite state: cannot scope by task
  });
  if (overlaps.length > 0) {
    return { ok: false, overlaps, evaluated: true, reason: "suite-call-inside-merge-lock" };
  }
  return { ok: true, overlaps: [], evaluated: true, reason: "no-suite-lock-overlap" };
}

// ── Pure: 判据4 (gap-fanin-validated-candidate-outside-global-lock — the LOCK-OUTSIDE protocol) ────
// THIS REPLACES the former 判据4 ("the fan-in lock must COVER the suite", gap-fan-in-workflow-lock-and-S1
// AC4 修订). That invariant is now FALSE BY DESIGN: the ~20-minute verification (all pre-landing gates +
// the full suite) moved OUT of the global `fan-in.lock`, and the lock now covers ONLY the
// ref-consistency check + the atomic fast-forward of an already-verified candidate. Keeping the old
// containment check would red every honest run — and an audit instrument that reds the correct protocol
// teaches its reader to ignore it.
//
// The protocol's replacement invariant is about the CARRIER the new scheme introduced
// (`.quay/fan-in-validated-candidates.jsonl`). Two independent ways it can be FALSE:
//   A. identity — a recorded landing (`candidate-landed`) whose `landedSha` is NOT the verified
//      `candidateSha`, or that has NO matching `validated-candidate` record (same task + baseSha +
//      candidateSha, written at/ before the landing). Either shape means a tree got landed that no
//      pre-landing gate ever verified — the exact thing the CAS exists to prevent.
//   B. lock scope — a `validated-candidate` record whose epoch falls INSIDE that task's fan-in-lock
//      hold ⇒ the verification ran UNDER the global lock again (the old protocol quietly came back).
// Both are judged over records that EXIST: with no `candidate-landed` records yet the property is
// NOT-EVALUATED (never folded into green — hard rule 3b).

/**
 * Decide 判据4 over the validated-candidate ledger + the fan-in-lock hold intervals.
 * @param {object[]} candidateRecords — parsed `.quay/fan-in-validated-candidates.jsonl` lines
 * @param {{start:number,end:number,taskId?:string}[]} fanInHoldIntervals — from buildLockHoldIntervals on the fan-in-lock events
 * @returns {{ok:boolean, evaluated:boolean, violations:string[], reason:string}}
 */
export function checkValidatedCandidateLanding(candidateRecords, fanInHoldIntervals) {
  const records = (candidateRecords ?? []).filter((r) => r && typeof r === "object");
  const validated = records.filter((r) => r.event === "validated-candidate");
  const landings = records.filter((r) => r.event === "candidate-landed");
  const holds = (fanInHoldIntervals ?? []).filter(Boolean);
  const violations = [];

  // B (lock scope) — judged over EVERY verification record, independent of whether its landing was
  // recorded: a verification that ran under the global lock already violates the protocol.
  for (const match of validated) {
    if (typeof match.epoch !== "number") continue;
    const inside = holds.some(
      (h) => h.taskId === match.task && typeof h.start === "number" && typeof h.end === "number"
        && h.start < match.epoch && match.epoch < h.end,
    );
    if (inside) violations.push(`verification-record-inside-fan-in-lock: ${match.task} epoch ${match.epoch}`);
  }

  // A (identity) — judged over the recorded landings.
  for (const land of landings) {
    const match = validated.find(
      (v) => v.task === land.task && v.baseSha === land.baseSha && v.candidateSha === land.candidateSha,
    );
    if (!match) {
      violations.push(`landed-candidate-without-validated-record: ${land.task} candidate ${land.candidateSha}`);
      continue;
    }
    if (typeof land.landedSha !== "string" || land.landedSha !== land.candidateSha) {
      violations.push(`landed-sha-differs-from-verified-candidate: ${land.task} landed ${land.landedSha} verified ${land.candidateSha}`);
    }
  }

  // Whole-second epochs: a record written in the SAME second the lock was acquired cannot be proven
  // to be inside ⇒ not reported (⛔ no false red on an honest fast landing).
  const evaluated = landings.length > 0 || (validated.length > 0 && holds.length > 0);
  if (violations.length > 0) {
    return { ok: false, evaluated: true, violations, reason: "validated-candidate-protocol-violated" };
  }
  if (!evaluated) {
    return { ok: true, evaluated: false, violations: [], reason: "no-candidate-landed-record (NOT-EVALUATED)" };
  }
  return { ok: true, evaluated: true, violations: [], reason: "landings-match-verified-candidates" };
}

// ── Pure: 判据1 (lock-hold covers ONLY the ff — AC66 给 AC62 判据1 配的产物) ─────────────────────────

/**
 * Decide 判据1 (AC62 "持锁期间唯一动作=ff"): every lock-hold interval must be SHORT — `git merge
 * --ff-only` moves a ref and takes milliseconds, so a hold that is not millisecond-scale means the
 * lock covered something OTHER than the ff (a suite, an edit, a wait). The merge lock's whole point
 * (SPEC §2) is millisecond-scale hold so stale-lock recovery is almost never reached; a long hold
 * violates the protocol's own premise. PURE. NOT-EVALUATED when there are no hold intervals.
 * @param {{start:number,end:number}[]} holdIntervals — from buildLockHoldIntervals
 * @param {number} maxSeconds — the hold-length bound (default 60: ff-only is ms; >60s = not-ff)
 * @returns {{ok:boolean, violations:{start:number,end:number,key?:string}[], evaluated:boolean, reason:string}}
 */
export function checkLockHoldDuration(intervals, maxSeconds) {
  const list = (intervals ?? []).filter(Boolean);
  if (list.length === 0) {
    return { ok: true, violations: [], evaluated: false, reason: "no-lock-hold-intervals" };
  }
  const violations = list.filter((h) => h.end - h.start > maxSeconds);
  if (violations.length > 0) {
    return { ok: false, violations, evaluated: true, reason: "lock-hold-covers-non-ff-action" };
  }
  return { ok: true, violations: [], evaluated: true, reason: "all-lock-holds-ms-scale" };
}

// ── Pure: 判据3 (retry-record shape) ──────────────────────────────────────────────────────────────────

/**
 * Validate the shape of every retry-record entry. A record must carry taskId (non-empty string),
 * attempt (int ≥ 1), developHead (40-hex), ts (ISO `…Z`). PURE.
 * @param {Record<string, any>[]} records
 * @returns {{ok:boolean, bad:string[], evaluated:boolean, reason:string}}
 */
export function checkRetryRecordShape(records) {
  const bad = [];
  (records ?? []).forEach((r, i) => {
    if (!r || typeof r !== "object") { bad.push(`[${i}] not-an-object`); return; }
    if (typeof r.taskId !== "string" || !r.taskId) bad.push(`[${i}] missing/invalid taskId`);
    if (!Number.isInteger(r.attempt) || r.attempt < 1) bad.push(`[${i}] attempt must be an int ≥ 1 (got ${r.attempt})`);
    if (typeof r.developHead !== "string" || !HEX40_RE.test(r.developHead)) bad.push(`[${i}] developHead must be 40-hex (got ${r.developHead})`);
    if (typeof r.ts !== "string" || !ISO_TS_RE.test(r.ts)) bad.push(`[${i}] ts must be ISO …Z (got ${r.ts})`);
  });
  if (bad.length > 0) {
    return { ok: false, bad, evaluated: true, reason: "malformed-retry-record" };
  }
  return { ok: true, bad: [], evaluated: true, reason: "retry-record-shape-ok" };
}

// ── git / fs helpers (the impure boundary — tests can inject pure verdicts directly) ──────────────────

export function gitLogMergeSubjects(root, baseline, develop) {
  try {
    const out = execFileSync(
      "git",
      ["-C", root, "log", `${baseline}..${develop}`, "--merges", "--format=%s"],
      { encoding: "utf8", timeout: 10_000, stdio: ["ignore", "pipe", "ignore"] },
    );
    return out.trim().split("\n").filter(Boolean);
  } catch {
    return null; // ref unresolved or git unavailable
  }
}

// readJsonlLines — extracted to gate-script-base.ts (see the import note at the top of this file).

/** Parse the suite-run interval from a full-suite-state file: `{state, startedAt, finishedAt}`.
 *  Returns `{start, end, taskId}` in epoch seconds (finishedAt is epoch; startedAt is ISO or epoch),
 *  or null when there is no completed run to compare. `taskId` is the suite run's owning task (null
 *  when the state file does not carry one) — 判据2b scopes the suite-in-lock overlap to it
 *  (gap-fan-in-ff-protocol-check-cross-task-false-positive). A suite that is `running` right now has
 *  no end yet — the lock must never be held during it, so end = now. */
export function suiteRunInterval(root, suiteStateFile) {
  if (!fs.existsSync(suiteStateFile)) return null;
  let d;
  try { d = JSON.parse(fs.readFileSync(suiteStateFile, "utf8")); } catch { return null; }
  if (d == null || typeof d !== "object") return null;
  const started = d.startedAt ?? d.started;
  let start = null;
  if (typeof started === "number") start = started;
  else if (typeof started === "string") {
    const t = Date.parse(started.replace("Z", "+00:00"));
    if (!Number.isNaN(t)) start = t / 1000;
  }
  if (start == null) return null;
  let end = null;
  if (typeof d.finishedAt === "number") end = d.finishedAt;
  else if (typeof d.finishedAt === "string") {
    const t = Date.parse(d.finishedAt.replace("Z", "+00:00"));
    if (!Number.isNaN(t)) end = t / 1000;
  }
  if (end == null) end = Math.floor(Date.now() / 1000); // still running (or finishedAt missing)
  if (end < start) end = start;
  const taskId = typeof d.taskId === "string" && d.taskId ? d.taskId : null;
  return { start, end, taskId };
}

// ── CLI ───────────────────────────────────────────────────────────────────────────────────────────────

const usage = `fan-in-ff-protocol-check.ts — AC62 protocol checker (判据2 能取假 / 判据3 失败路径)
  non-ff fan-in merge on develop ⇒ red; suite call inside the locked section ⇒ red;
  malformed ff-retry record ⇒ red (tasks/gap-ac62-fan-in-ff-merge-lock-protocol)

Usage:
  node --experimental-strip-types fan-in-ff-protocol-check.ts [--root <dir>] [--develop <ref>]
      [--baseline <ref>] [--lock-events <file>] [--suite-state <file>] [--retry-record <file>]
      [--json] [--help]

  --root <dir>          repo root (default: cwd). Default artifact paths resolve under its .quay/.
  --develop <ref>       the merge-target ref to scan for non-ff fan-ins (default: develop)
  --baseline <ref>      判据2a: only fan-in merges NEWER than this commit are violations. WITHOUT a
                        baseline the checker is NOT-EVALUATED (cannot tell new from history).
  --lock-events <file>  判据2b: the fan-in-ff-merge.sh lock-event log (default <root>/.quay/fan-in-
                        merge-lock-events.jsonl)
  --fan-in-lock-events <file>  判据4: the fan-in lock-event log (default
                        <root>/.quay/fan-in-lock-events.jsonl) — read for the LOCK-SCOPE half: a
                        validated-candidate record written INSIDE a hold means verification went back
                        under the global lock
  --candidate-ledger <file>  判据4: the validated-candidate ledger (default
                        <root>/.quay/fan-in-validated-candidates.jsonl) — the pre-landing verification
                        records + the landings that must match them exactly
  --suite-state <file>  判据2b: the suite-state file (default <root>/.quay/full-suite-state.json)
  --retry-record <file> 判据3: the ff retry-record log (default <root>/.quay/fan-in-retries.jsonl)
  --max-hold-seconds <n> 判据1 (AC62 唯一动作=ff): a lock-hold interval LONGER than this many seconds
                        ⇒ RED (ff-only is milliseconds; >60s means the lock covered something else).
                        Default 60. Pass --max-hold-seconds 0 to judge any non-zero hold as red.
  --json                machine-readable output { evaluated, ok, checks:[...], reason }
  --help                this help

Exit codes:
  0  PASS or NOT-EVALUATED (read \`evaluated\` — false = could not judge, never conflated with green)
  1  RED — a protocol violation (non-ff fan-in / suite-in-lock / non-ff lock-hold / malformed retry record)
  2  usage / environment error`;

export function main(argv) {
  const args = argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    process.stdout.write(usage + "\n");
    return 0;
  }
  const root = path.resolve(flagValue(args, "--root") ?? process.cwd());
  const develop = flagValue(args, "--develop") ?? "develop";
  const baseline = flagValue(args, "--baseline");
  const lockEventsFile = path.resolve(flagValue(args, "--lock-events") ?? path.join(root, ".quay", "fan-in-merge-lock-events.jsonl"));
  const fanInLockEventsFile = path.resolve(flagValue(args, "--fan-in-lock-events") ?? path.join(root, ".quay", "fan-in-lock-events.jsonl"));
  const candidateLedgerFile = path.resolve(flagValue(args, "--candidate-ledger") ?? path.join(root, ".quay", "fan-in-validated-candidates.jsonl"));
  const suiteStateFile = path.resolve(flagValue(args, "--suite-state") ?? path.join(root, ".quay", "full-suite-state.json"));
  const retryRecordFile = path.resolve(flagValue(args, "--retry-record") ?? path.join(root, ".quay", "fan-in-retries.jsonl"));
  const rawMaxHold = flagValue(args, "--max-hold-seconds");
  const maxHoldSeconds = rawMaxHold != null ? Number(rawMaxHold) : 60;
  if (rawMaxHold != null && (!Number.isFinite(maxHoldSeconds) || maxHoldSeconds < 0)) {
    process.stderr.write(`fan-in-ff-protocol-check: --max-hold-seconds must be a non-negative number (got '${rawMaxHold}')\n`);
    return 2;
  }
  const asJson = args.includes("--json");

  const checks = [];
  let anyEvaluated = false;
  let anyRed = false;

  // ── 判据2a — non-ff fan-in on develop (requires a baseline) ──────────────────────────────────────
  if (baseline != null) {
    const subjects = gitLogMergeSubjects(root, baseline, develop);
    if (subjects == null) {
      checks.push({ check: "non-ff-fan-in", evaluated: false, ok: true, reason: "baseline-or-develop-unresolvable" });
    } else {
      const v = checkNonFfFanIn(subjects);
      anyEvaluated = true;
      if (!v.ok) anyRed = true;
      checks.push({ check: "non-ff-fan-in", evaluated: v.evaluated, ok: v.ok, violations: v.violations, reason: v.reason });
    }
  } else {
    checks.push({ check: "non-ff-fan-in", evaluated: false, ok: true, reason: "no-baseline (NOT-EVALUATED)" });
  }

  // ── 判据2b — suite call inside the locked section ─────────────────────────────────────────────────
  const events = readJsonlLines(lockEventsFile);
  if (events == null) {
    // No lock-events file: the lock was never held in this repo — vacuous pass, but not a hard verdict.
    checks.push({ check: "suite-in-lock", evaluated: false, ok: true, reason: "no-lock-events-file" });
  } else {
    const unparseable = events.some((e) => e && e.__unparseable);
    if (unparseable) {
      checks.push({ check: "suite-in-lock", evaluated: false, ok: true, reason: "malformed-lock-events (NOT-EVALUATED)" });
    } else {
      const { intervals, malformed } = buildLockHoldIntervals(events);
      if (malformed) {
        checks.push({ check: "suite-in-lock", evaluated: false, ok: true, reason: "unpaired-lock-events (NOT-EVALUATED)" });
        checks.push({ check: "lock-hold-only-ff", evaluated: false, ok: true, reason: "unpaired-lock-events (NOT-EVALUATED)" });
      } else {
        const suiteRun = suiteRunInterval(root, suiteStateFile);
        const v = checkSuiteInLock(intervals, suiteRun);
        if (v.evaluated) anyEvaluated = true;
        if (!v.ok) anyRed = true;
        checks.push({ check: "suite-in-lock", evaluated: v.evaluated, ok: v.ok, overlaps: v.overlaps, reason: v.reason });
        // 判据1 (AC66 给 AC62 判据1 配的产物): 持锁期间唯一动作=ff ⇒ every hold must be SHORT
        // (ff-only is milliseconds; a longer hold means the lock covered something other than the ff).
        const v1 = checkLockHoldDuration(intervals, maxHoldSeconds);
        if (v1.evaluated) anyEvaluated = true;
        if (!v1.ok) anyRed = true;
        checks.push({ check: "lock-hold-only-ff", evaluated: v1.evaluated, ok: v1.ok, violations: v1.violations, reason: v1.reason });
      }
    }
  }

  // ── 判据4 (gap-fanin-validated-candidate-outside-global-lock) — the lock-OUTSIDE protocol ───────
  // The suite is EXPECTED to run outside the fan-in lock now; what must be checked instead is that
  // every recorded landing landed the EXACT verified candidate, and that no verification record was
  // written while holding the global lock.
  const candidateRecords = readJsonlLines(candidateLedgerFile);
  if (candidateRecords == null) {
    checks.push({ check: "validated-candidate-landing", evaluated: false, ok: true, violations: [], reason: "no-validated-candidate-ledger (NOT-EVALUATED)" });
  } else if (candidateRecords.some((e) => e && e.__unparseable)) {
    checks.push({ check: "validated-candidate-landing", evaluated: false, ok: true, violations: [], reason: "malformed-validated-candidate-ledger (NOT-EVALUATED)" });
  } else {
    // The hold intervals are read from the fan-in lock events; an unreadable/unpaired log leaves the
    // identity half (A) judgeable on its own and the lock-scope half (B) with no holds to compare.
    const fanInEvents = readJsonlLines(fanInLockEventsFile);
    let fanInIntervals = [];
    if (fanInEvents != null && !fanInEvents.some((e) => e && e.__unparseable)) {
      const built = buildLockHoldIntervals(fanInEvents);
      fanInIntervals = built.malformed ? [] : built.intervals;
    }
    const v4 = checkValidatedCandidateLanding(candidateRecords, fanInIntervals);
    if (v4.evaluated) anyEvaluated = true;
    if (!v4.ok) anyRed = true;
    checks.push({ check: "validated-candidate-landing", evaluated: v4.evaluated, ok: v4.ok, violations: v4.violations, reason: v4.reason });
  }

  // ── 判据3 — retry-record shape ────────────────────────────────────────────────────────────────────
  const records = readJsonlLines(retryRecordFile);
  if (records == null) {
    checks.push({ check: "retry-record-shape", evaluated: true, ok: true, reason: "no-retry-record-file (nothing to validate)" });
  } else {
    const unparseable = records.some((r) => r && r.__unparseable);
    if (unparseable) {
      checks.push({ check: "retry-record-shape", evaluated: true, ok: false, reason: "unparseable-retry-record-line" });
      anyRed = true;
    } else {
      const v = checkRetryRecordShape(records);
      anyEvaluated = true;
      if (!v.ok) anyRed = true;
      checks.push({ check: "retry-record-shape", evaluated: v.evaluated, ok: v.ok, bad: v.bad, reason: v.reason });
    }
  }

  const result = {
    evaluated: anyEvaluated,
    ok: !anyRed,
    reason: anyRed ? "protocol-violation" : anyEvaluated ? "pass" : "not-evaluated",
    checks,
  };

  if (asJson) {
    process.stdout.write(JSON.stringify(result, null, 2) + "\n");
  } else {
    console.log(`fan-in-ff-protocol-check: evaluated=${result.evaluated} ok=${result.ok} (${result.reason})`);
    for (const c of checks) {
      const tag = c.evaluated ? (c.ok ? "OK" : "RED") : "NOT-EVALUATED";
      console.log(`  ${tag} ${c.check} — ${c.reason}${c.violations?.length ? ` (${c.violations.length} fan-in merge commit(s))` : ""}${c.bad?.length ? ` (${c.bad.length} malformed)` : ""}`);
    }
  }
  return anyRed ? 1 : 0;
}

if (isDirectEntry(import.meta, undefined, "fan-in-ff-protocol-check")) {
  const code = main(process.argv);
  process.exitCode = code;
}
