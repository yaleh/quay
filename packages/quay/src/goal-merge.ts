// goal-merge.ts — the HUMAN merge-request half of the goal→develop final fan-in
// (SPEC-goal-branch-2026-10-03 §4.7, rulings ⑭⑱⑲⑳⑫).
//
// THE SHAPE OF THE MECHANISM (why this file exists at all):
//   A branch-mode goal's work lands on `goal/<GOAL-NNN>`; it reaches `develop` only through a
//   HUMAN-triggered request. The human never runs a 20-minute verify loop in their terminal, so the
//   verb `quay goal merge <GOAL-NNN> --reason <…>` does NOT merge: it RECORDS A REQUEST as an
//   append-only GateEvent (`gate: "goal-merge-request"`). The EXECUTION (the `--no-ff` merge, the
//   full verification, the ff of develop, the branch deletion) belongs to the worker-driver, which
//   owns task landing (DIR-131) — see `plugin/scripts/worker-fan-in.ts` `runGoalMergeFanIn`.
//
// The request/result events are the SINGLE carrier both sides read; ⛔ there is no stored `landed`
// or `pending` field (hard rule 4b): pending is DERIVED — a request exists ∧ `goal/<id>` exists ∧ it
// is not yet an ancestor of develop. The worker-driver re-derives it every round.
//
// WHY THE EVENT CARRIES A tip SHA: it records WHICH TREE the human tried (§4.10 preview), so the
// request's provenance is auditable. By ruling ⑳ the tip is NOT an execution condition — a fix that
// advances the tip is auto-retried; the human approved the goal's business objective, not one tree.

import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { ancestry } from "./core/ancestry.ts";
import { git as runGit } from "./core/git-runner.ts";
import { appendGateEvent, queryGateEvents } from "./core/gate-event-store.ts";
import { parseFrontmatter } from "./core/frontmatter-store-base.ts";
import { goalBranchName, goalBranchRefExists } from "./core/branch-model.ts";

/** The ledger gate names this mechanism writes. ⛔ Both are read back by the SAME module so a typo
 *  cannot half-match (硬规则 5b: one definition, not a string literal repeated per call site). */
export const GOAL_MERGE_REQUEST_GATE = "goal-merge-request";
export const GOAL_MERGE_RESULT_GATE = "goal-merge-result";

/** A request as read back from the ledger. `tipSha` = the `goal/<id>` tip the human previewed at
 *  request time (`""` when the branch could not be read — a distinguishable value, ⛔ not null). */
export interface GoalMergeRequest {
  eventId: string;
  goalId: string;
  actor: string;
  reason: string;
  tipSha: string;
  /** The `--override` reason, when the human knowingly waved through unmet pre-merge ACs. */
  override: string | null;
  /** The pre-merge ACs that were NOT achieved at request time (empty when none). Recorded so a
   *  retry after a fix can re-apply the override to EXACTLY these (ruling ⑳: an override is informed
   *  consent about specific gaps, ⛔ not a blank cheque). */
  unmetAcs: string[];
  timestamp: string;
}

/** A refusal from `recordGoalMergeRequest`. Enumerated (hard rule 3): every refusal names its own
 *  cause so the human sees WHY, ⛔ never a bare `ok:false`. */
export interface GoalMergeRefusal {
  code: "no-such-goal" | "goal-not-active" | "not-branch-mode" | "branch-missing" | "already-merged" | "pre-merge-ac-unmet" | "usage";
  message: string;
}

export interface GoalMergeRequestOutcome {
  ok: boolean;
  goalId: string;
  /** On success: the recorded request. */
  request?: GoalMergeRequest;
  /** On success: the pre-merge ACs not achieved at request time (what an override waved through). */
  unmetAcs?: string[];
  /** Display-only sufficiency verdict (never a blocker — §4.7: it still gates `achieved`). */
  sufficiency?: { verdict: "covered" | "insufficient" | "not-evaluated"; reason: string };
  /** On refusal. */
  refusal?: GoalMergeRefusal;
}

// ── git helpers ──────────────────────────────────────────────────────────────────────────────────

/** The INVOCATION is ./core/git-runner.ts's (semantic-dedup-scan finding `git-wrapper-eight-contracts`,
 *  runId `semantic-dedup-scan-1796827307783`); the trimmed-streams fold and the never-ran convention
 *  stay here. */
function git(root: string, args: string[]): { status: number; stdout: string; stderr: string } {
  const r = runGit(root, args);
  return { status: r.status === -1 ? 1 : r.status, stdout: r.stdout.trim(), stderr: r.stderr.trim() };
}

/** Is `branch` already an ancestor of `develop`? The PREDICATE is `./core/ancestry.ts`
 *  (semantic-dedup-scan finding `is-ancestor-three-semantics`); the fold is this caller's own.
 *
 *  Fold: `null` ("git could not be asked" — unknown ref, not a repository, process never ran)
 *  ⇒ `false`, i.e. "not yet merged". That is the fail-OPEN direction for `already-merged`, and it
 *  is only sound because `recordGoalMergeRequest` checks the branch EXISTS first (`branch-missing`)
 *  and `develop` is a ref of any real workspace. The alternative (fail-closed) would report a
 *  merge request as already-satisfied on a broken instrument, which nothing would ever correct. */
function isAncestor(root: string, ancestor: string, descendant: string): boolean {
  return ancestry(root, ancestor, descendant) === true;
}

// ── goal-record reading (store dialect: <root>/goals/*.md — ⛔ no workspace/config needed) ───────

interface GoalAc {
  id: string;
  phase: "pre-merge" | "post-merge";
}

function goalsDir(root: string): string {
  return path.join(root, "goals");
}

/** Read one GOAL record's frontmatter. Returns null when no `<goalId>-*.md` exists (⛔ not "a record
 *  with no status" — the two are different, hard rule 6). */
export function readGoalRecord(root: string, goalId: string): Record<string, unknown> | null {
  const dir = goalsDir(root);
  let files: string[];
  try {
    files = fs.readdirSync(dir);
  } catch {
    return null;
  }
  const file = files.find((f) => f.startsWith(`${goalId}-`) && f.endsWith(".md"));
  if (!file) return null;
  try {
    return parseFrontmatter(fs.readFileSync(path.join(dir, file), "utf8")).frontmatter as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** The AC records filed under `goalId`, each reduced to id + evaluation phase. `phase` is DECLARED
 *  on the AC (⛔ never inferred from criterion text, 硬规则 2); absent ⇒ `pre-merge` (§4.7's
 *  asymmetric default: a mis-classified post-merge AC that reads not-evaluated is VISIBLE and blocks,
 *  whereas a mis-classified pre-merge AC that gets skipped is silent). */
export function readGoalAcs(root: string, goalId: string): GoalAc[] {
  const dir = goalsDir(root);
  let files: string[];
  try {
    files = fs.readdirSync(dir);
  } catch {
    return [];
  }
  const out: GoalAc[] = [];
  for (const f of files) {
    if (!(f.startsWith("AC-") && f.endsWith(".md"))) continue;
    let fm: Record<string, unknown>;
    try {
      fm = parseFrontmatter(fs.readFileSync(path.join(dir, f), "utf8")).frontmatter as Record<string, unknown>;
    } catch {
      continue;
    }
    if (fm.goal !== goalId) continue;
    const id = typeof fm.id === "string" ? fm.id : f.split("-").slice(0, 2).join("-");
    const phase = fm.phase === "post-merge" ? "post-merge" : "pre-merge";
    out.push({ id, phase });
  }
  return out;
}

/** The LAST recorded `gate:"goal"` verdict for an AC id, or `null` when the ledger has no event for
 *  it (never evaluated). `"pass"` is what "achieved" means at the ledger level. */
export function lastGoalVerdict(root: string, acId: string): string | null {
  const logPath = path.join(root, ".quay", "gate-events.jsonl");
  let events;
  try {
    events = queryGateEvents(logPath, { gate: "goal" });
  } catch {
    return null;
  }
  let verdict: string | null = null;
  for (const ev of events) {
    const id = String(ev.pipeline_id ?? ev.item_id ?? "");
    if (id === acId) verdict = String(ev.verdict ?? "");
  }
  return verdict;
}

/** The pre-merge ACs of `goalId` whose last ledger verdict is not `pass` — the set an `--override`
 *  would wave through. Enumerated, ⛔ never a boolean (a blocked merge must say WHICH gaps). */
export function unmetPreMergeAcs(root: string, goalId: string): string[] {
  return readGoalAcs(root, goalId)
    .filter((ac) => ac.phase === "pre-merge")
    .filter((ac) => lastGoalVerdict(root, ac.id) !== "pass")
    .map((ac) => ac.id);
}

/** Display-only sufficiency reading, best-effort from the goal round carrier. ⛔ Never a blocker here
 *  (§4.7). A carrier that cannot be read yields `not-evaluated` — a DISTINGUISHABLE value, ⛔ not
 *  `covered` (硬规则 3b). */
export function readGoalSufficiency(root: string, goalId: string): { verdict: "covered" | "insufficient" | "not-evaluated"; reason: string } {
  const rel = path.join(root, ".quay", "goal-round.jsonl");
  let text: string;
  try {
    text = fs.readFileSync(rel, "utf8");
  } catch {
    return { verdict: "not-evaluated", reason: "no goal-round carrier readable" };
  }
  let found: { verdict: string; reason: string } | null = null;
  for (const line of text.split("\n")) {
    if (!line.includes("\"sufficiency\"")) continue;
    let rec: { value?: { sufficiency?: { goal?: string; verdict?: string; cause?: string } }; reason?: string };
    try {
      rec = JSON.parse(line);
    } catch {
      continue;
    }
    const s = rec.value?.sufficiency;
    if (s && s.goal === goalId && typeof s.verdict === "string") {
      found = { verdict: s.verdict, reason: typeof rec.reason === "string" ? rec.reason : "" };
    }
  }
  if (!found) return { verdict: "not-evaluated", reason: "no sufficiency verdict recorded for this goal" };
  if (found.verdict === "covered" || found.verdict === "insufficient") return { verdict: found.verdict, reason: found.reason };
  return { verdict: "not-evaluated", reason: found.reason };
}

// ── request recording (the `quay goal merge` verb's logic) ────────────────────────────────────────

/**
 * Record a human merge request, or refuse. ⛔ This NEVER merges (see file header): it only appends a
 * `goal-merge-request` GateEvent. Every refusal path returns WITHOUT writing (the AC asserts this).
 *
 * Refusals (§4.7, ruling ⑱), evaluated in this order:
 *   1. no such goal record                     → no-such-goal
 *   2. goal status ≠ active                    → goal-not-active
 *   3. goal is not branch-mode (`branch:true`) → not-branch-mode
 *   4. `goal/<id>` does not exist              → branch-missing
 *   5. `goal/<id>` already an ancestor of develop → already-merged
 *   6. a pre-merge AC is not achieved ∧ no --override → pre-merge-ac-unmet
 */
export function recordGoalMergeRequest(opts: {
  root: string;
  goalId: string;
  reason: string;
  override?: string | null;
  actor?: string;
  now?: () => Date;
}): GoalMergeRequestOutcome {
  const { root, goalId } = opts;
  const reason = String(opts.reason ?? "").trim();
  const override = opts.override === undefined || opts.override === null ? null : String(opts.override).trim();
  const actor = opts.actor && String(opts.actor).trim() ? String(opts.actor).trim() : "human";

  if (!/^GOAL-\d{3,}$/.test(goalId)) {
    return { ok: false, goalId, refusal: { code: "usage", message: `not a GOAL id: ${JSON.stringify(goalId)}` } };
  }
  if (reason === "") {
    return { ok: false, goalId, refusal: { code: "usage", message: "--reason is required (why the goal is mature enough to merge now)" } };
  }

  const rec = readGoalRecord(root, goalId);
  if (rec === null) {
    return { ok: false, goalId, refusal: { code: "no-such-goal", message: `no goal record goals/${goalId}-*.md` } };
  }
  if (rec.status !== "active") {
    return { ok: false, goalId, refusal: { code: "goal-not-active", message: `${goalId} status is ${JSON.stringify(rec.status ?? "unknown")} — only an active goal can be merged` } };
  }
  if (rec.branch !== true) {
    return { ok: false, goalId, refusal: { code: "not-branch-mode", message: `${goalId} is not branch-mode (branch: true) — it has no goal branch to merge` } };
  }
  const branch = goalBranchName(goalId);
  if (!goalBranchRefExists(root, goalId)) {
    return { ok: false, goalId, refusal: { code: "branch-missing", message: `branch ${branch} does not exist` } };
  }
  if (isAncestor(root, branch, "develop")) {
    return { ok: false, goalId, refusal: { code: "already-merged", message: `${branch} is already an ancestor of develop` } };
  }

  const unmet = unmetPreMergeAcs(root, goalId);
  if (unmet.length > 0 && override === null) {
    return {
      ok: false, goalId,
      refusal: {
        code: "pre-merge-ac-unmet",
        message: `pre-merge AC(s) not achieved: ${unmet.join(", ")} — pass --override "<why this is acceptable>" to merge anyway`,
      },
    };
  }

  const tipSha = git(root, ["rev-parse", branch]).stdout;
  const eventId = randomUUID();
  const timestamp = (opts.now?.() ?? new Date()).toISOString();
  const request: GoalMergeRequest = { eventId, goalId, actor, reason, tipSha, override, unmetAcs: unmet, timestamp };
  appendGateEvent(path.join(root, ".quay", "gate-events.jsonl"), {
    id: eventId,
    item_id: goalId,
    pipeline_id: goalId,
    gate: GOAL_MERGE_REQUEST_GATE,
    actor,
    verdict: "request",
    timestamp,
    payload: { reason, tipSha, override, unmetAcs: unmet, eventId },
  });
  return { ok: true, goalId, request, unmetAcs: unmet, sufficiency: readGoalSufficiency(root, goalId) };
}

// ── derived pending reading (shared by the worker-driver round) ───────────────────────────────────

/** Every request event in the ledger, newest last (append order). ⛔ An unreadable ledger yields `[]`
 *  — but that is "not checked", and the caller treats an empty ledger as "no requests". */
export function readGoalMergeRequests(root: string): GoalMergeRequest[] {
  const logPath = path.join(root, ".quay", "gate-events.jsonl");
  let events;
  try {
    events = queryGateEvents(logPath, { gate: GOAL_MERGE_REQUEST_GATE });
  } catch {
    return [];
  }
  return events.map((ev) => {
    const p = (ev.payload ?? {}) as Record<string, unknown>;
    return {
      eventId: typeof p.eventId === "string" ? p.eventId : String(ev.id ?? ""),
      goalId: String(ev.pipeline_id ?? ev.item_id ?? ""),
      actor: String(ev.actor ?? ""),
      reason: typeof p.reason === "string" ? p.reason : "",
      tipSha: typeof p.tipSha === "string" ? p.tipSha : "",
      override: typeof p.override === "string" ? p.override : null,
      unmetAcs: Array.isArray(p.unmetAcs) ? p.unmetAcs.map((x) => String(x)) : [],
      timestamp: String(ev.timestamp ?? ""),
    };
  });
}

/** One recorded execution result. `tipSha` = the `goal/<id>` tip the attempt ran against; `outcome`
 *  `"landed"` or `"red"`. Written by the worker-driver (fan-in side), read by gap-filing. */
export interface GoalMergeResult {
  goalId: string;
  outcome: "landed" | "red";
  step: string | null;
  reason: string | null;
  tipSha: string;
  requestEventId: string;
  landedSha: string | null;
  timestamp: string;
}

export function readGoalMergeResults(root: string): GoalMergeResult[] {
  const logPath = path.join(root, ".quay", "gate-events.jsonl");
  let events;
  try {
    events = queryGateEvents(logPath, { gate: GOAL_MERGE_RESULT_GATE });
  } catch {
    return [];
  }
  return events.map((ev) => {
    const p = (ev.payload ?? {}) as Record<string, unknown>;
    return {
      goalId: String(ev.pipeline_id ?? ev.item_id ?? ""),
      outcome: p.outcome === "landed" ? "landed" : "red",
      step: typeof p.step === "string" ? p.step : null,
      reason: typeof p.reason === "string" ? p.reason : null,
      tipSha: typeof p.tipSha === "string" ? p.tipSha : "",
      requestEventId: typeof p.requestEventId === "string" ? p.requestEventId : "",
      landedSha: typeof p.landedSha === "string" ? p.landedSha : null,
      timestamp: String(ev.timestamp ?? ""),
    };
  });
}

/** The default cap on CONSECUTIVE red attempts that share one (actual tip, failure signature).
 *
 *  Why a cap at all (gap-goal-merge-result-tip-identity-and-retry-cap): a deterministic red
 *  (`step=merge-conflict`, or one failing assertion) does not become green by running the same tree
 *  again — an unbounded retry only burns the full suite + both fan-in locks every round. The status
 *  quo's "a moved tip retries, the same tip never does" also could not be enforced while the result
 *  event recorded the REQUEST's tip: after a branch advance every round looked like "a new tip" and
 *  the same tree was re-run forever. With the identity fixed (the result records the EXECUTED tip),
 *  the retry budget is counted per (actual tip + signature) — a red that keeps its signature at a
 *  frozen tip stops at this cap; a different signature or a moved tip resets it.
 *
 *  Same value as `plugin/scripts/driver-filters.ts` `RETRY_CAP_DEFAULT` by CONVENTION, ⛔ not by
 *  import: Core is the lower layer (plugin imports Core, never the reverse), so the leaf that both
 *  could share does not exist. */
export const GOAL_MERGE_SAME_SIGNATURE_RETRY_CAP_DEFAULT = 3;

/** WHY a pending attempt is going to run — the three log-distinguishable states the retry cap must
 *  keep apart (硬规则 3: enum, not a boolean "retrying"). A CAPPED goal is NOT pending at all, so it
 *  never appears here; the driver reports it from `stalledGoalMerges(...).retry.capped`. */
export type GoalMergeRetryKind =
  | "first-attempt"
  | "tip-advanced"
  | "explicit-rerequest"
  | "same-signature-retry";

/** The retry budget one pending attempt is drawn from, as DATA (⛔ never re-derived from log text by
 *  the consumer). `attempts` = red attempts already recorded at this (actual tip, signature). */
export interface GoalMergeRetryBudget {
  kind: GoalMergeRetryKind;
  /** The last red attempt's signature (`""` when there is no attempt at the current tip yet). */
  signature: string;
  attempts: number;
  cap: number;
}

export interface PendingGoalMerge {
  goalId: string;
  request: GoalMergeRequest;
  /** The CURRENT `goal/<id>` tip (may differ from the request's — ruling ⑳ auto-retry). */
  tipSha: string;
  /** Why this request will be attempted now (see `GoalMergeRetryKind`). */
  retry: GoalMergeRetryBudget;
}

/**
 * Whether `request` is a retry the human EXPLICITLY asked for AFTER `result` was recorded — a request
 * event strictly later than the last execution. A re-request is a human assertion ("try the merge
 * again now"), ⛔ NOT satisfied by "the tip did not move": an infrastructure red (a hook that crashed,
 * a spawn failure) leaves the tip frozen, so relying on the tip alone wedges the request forever.
 *
 * Direct measure first (硬规则 4b): the result records WHICH request it executed (`requestEventId`), so
 * a DIFFERENT eventId means this request has never been attempted. `requestEventId` is also already
 * written into the payload by `runGoalMergeFanIn`, so this is not a new field — it is the same carrier,
 * read as identity. The timestamp is the fallback for a legacy result missing the id (or an id that
 * does not parse) — a strictly-later request time still counts, equal/absent times do not (⛔ no
 * fail-open: an unreadable pair keeps the old "no retry" behavior rather than retrying on a coin flip).
 */
function requestSupersedesResult(request: GoalMergeRequest, result: GoalMergeResult): boolean {
  if (result.requestEventId !== "" && request.eventId !== "" && request.eventId !== result.requestEventId) {
    return true;
  }
  const rq = Date.parse(request.timestamp);
  const rs = Date.parse(result.timestamp);
  return Number.isFinite(rq) && Number.isFinite(rs) && rq > rs;
}

/** Strip the run-to-run NOISE from one failure line before it can serve as an identity.
 *
 *  Why this is not optional: Node's test reporter prints `(<12.345678ms>)` on every test line and the
 *  runner's final line carries `durationMs=630429` — both differ between two runs of the SAME tree.
 *  A signature that keeps them would make every attempt look like a NEW failure, so the same-signature
 *  cap could never fire (硬规则 4b: a derived quantity must still be the same quantity). */
function normalizeSignatureLine(line: string): string {
  return line
    .replace(/\u001b\[[0-9;]*m/g, "") // ANSI colour, when a runner colours its pipe
    .replace(/\(\s*\d+(?:\.\d+)?\s*ms\s*\)/g, "(<ms>)")
    .replace(/\b(durationMs|elapsedMs|took)\s*[=:]\s*\d+(?:\.\d+)?/g, "$1=<ms>")
    .replace(/\b\d+(?:\.\d+)?\s*ms\b/g, "<ms>")
    .trim();
}

/**
 * The failure SIGNATURE of one execution result: its `step` plus the FIRST informative line of its
 * `reason` (for a suite red that is the first failing test / assertion line; for a merge red, the
 * first git line). `""` for a landed attempt — a success carries no failure identity.
 *
 * DERIVED from the fields the result event already carries (硬规则 4b: ⛔ no second stored field
 * that could disagree with the reason it was computed from).
 */
export function goalMergeFailureSignature(
  result: Pick<GoalMergeResult, "outcome" | "step" | "reason">,
): string {
  if (result.outcome !== "red") return "";
  const first = String(result.reason ?? "")
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l !== "") ?? "";
  return `${result.step ?? "unknown"} :: ${normalizeSignatureLine(first)}`;
}

/** Group results by goal, preserving the ledger's append order inside each group. */
function resultsByGoal(results: GoalMergeResult[]): Map<string, GoalMergeResult[]> {
  const by = new Map<string, GoalMergeResult[]>();
  for (const r of results) {
    const list = by.get(r.goalId);
    if (list === undefined) by.set(r.goalId, [r]);
    else list.push(r);
  }
  return by;
}

/** How many TRAILING results share the last result's (actual tip, signature) — the retry budget's
 *  direct reading. A different tip, a different signature, or a landed result ends the streak. */
export function goalMergeSameSignatureStreak(results: GoalMergeResult[]): {
  attempts: number;
  signature: string;
  tipSha: string;
} {
  const last = results[results.length - 1];
  if (last === undefined) return { attempts: 0, signature: "", tipSha: "" };
  if (last.outcome !== "red") return { attempts: 0, signature: "", tipSha: last.tipSha };
  const signature = goalMergeFailureSignature(last);
  let attempts = 0;
  for (let i = results.length - 1; i >= 0; i -= 1) {
    const r = results[i];
    if (r.outcome !== "red" || r.tipSha !== last.tipSha) break;
    if (goalMergeFailureSignature(r) !== signature) break;
    attempts += 1;
  }
  return { attempts, signature, tipSha: last.tipSha };
}

export interface PendingGoalMergesOptions {
  /** Override `GOAL_MERGE_SAME_SIGNATURE_RETRY_CAP_DEFAULT` (tests / an operator hand-run). */
  sameSignatureRetryCap?: number;
}

/** Resolve the cap; an unreadable override (non-integer / < 1) falls back to the DEFAULT rather than
 *  to "unbounded" — a typo must not silently reopen the unbounded-retry loop this cap exists for. */
function resolveRetryCap(explicit: number | undefined): number {
  return typeof explicit === "number" && Number.isInteger(explicit) && explicit >= 1
    ? explicit
    : GOAL_MERGE_SAME_SIGNATURE_RETRY_CAP_DEFAULT;
}

/**
 * The DERIVED set of merge requests still to execute (⛔ no stored state — SPEC §4.7 硬规则 4b):
 *   a request exists ∧ `goal/<id>` exists ∧ it is not yet an ancestor of develop ∧
 *   (no execution at the CURRENT actual tip                                      ⇒ `first-attempt` /
 *    the last execution's tip is not the current tip                            ⇒ `tip-advanced` /
 *    the request is newer than the last execution                               ⇒ `explicit-rerequest` /
 *    fewer than `cap` consecutive reds share this (tip, signature)              ⇒ `same-signature-retry`).
 *
 * Ruling ⑳'s auto-retry rule, now enforced on the EXECUTED tip: `runGoalMergeFanIn` records the tree
 * it actually merged, so "the tip did not move" is a fact rather than a guess. A moved tip retries
 * (the human approved the objective, not one tree); the SAME tree with the SAME failure retries only
 * while its streak is under the cap — past it, the goal returns to `stalledGoalMerges` (needs-human)
 * instead of re-rolling a 20-minute suite forever. The request-time clause is the human's explicit
 * re-request: it is what rescues a goal wedged on an infrastructure red (the tip will never advance
 * to "fix" a crashed hook) and is exactly the unfreeze path once the cap is reached. The LATEST
 * request per goal wins.
 */
export function pendingGoalMerges(root: string, opts: PendingGoalMergesOptions = {}): PendingGoalMerge[] {
  const cap = resolveRetryCap(opts.sameSignatureRetryCap);
  const requests = readGoalMergeRequests(root);
  if (requests.length === 0) return [];
  const latest = new Map<string, GoalMergeRequest>();
  for (const r of requests) latest.set(r.goalId, r); // append order ⇒ last wins
  const byGoal = resultsByGoal(readGoalMergeResults(root));

  const out: PendingGoalMerge[] = [];
  for (const [goalId, request] of latest) {
    if (!goalBranchRefExists(root, goalId)) continue; // branch gone ⇒ request satisfied/discarded
    const branch = goalBranchName(goalId);
    if (isAncestor(root, branch, "develop")) continue; // already landed
    const tipSha = git(root, ["rev-parse", branch]).stdout;
    if (!tipSha) continue;
    const history = byGoal.get(goalId) ?? [];
    const prev = history[history.length - 1];
    if (prev === undefined) {
      out.push({ goalId, request, tipSha, retry: { kind: "first-attempt", signature: "", attempts: 0, cap } });
      continue;
    }
    if (prev.tipSha !== tipSha) {
      // A fix advanced the branch: this is a NEW tree, so the budget starts over.
      out.push({ goalId, request, tipSha, retry: { kind: "tip-advanced", signature: "", attempts: 0, cap } });
      continue;
    }
    if (requestSupersedesResult(request, prev)) {
      const streak = goalMergeSameSignatureStreak(history);
      out.push({ goalId, request, tipSha, retry: { kind: "explicit-rerequest", signature: streak.signature, attempts: streak.attempts, cap } });
      continue;
    }
    if (prev.outcome !== "red") continue; // the last execution at this tip already landed
    const streak = goalMergeSameSignatureStreak(history);
    if (streak.attempts >= cap) continue; // 达上限停止（同签名、同一棵树）⇒ 交回 stalled/needs-human
    out.push({ goalId, request, tipSha, retry: { kind: "same-signature-retry", signature: streak.signature, attempts: streak.attempts, cap } });
  }
  return out;
}

/** The retry state of a stalled red — the two states a human-facing signal must keep apart:
 *  `capped:false` = the auto-retry still has budget (the goal is ALSO pending), `capped:true` = the
 *  streak hit the cap at the CURRENT tip with no newer request, so nothing will retry it on its own. */
export interface GoalMergeRetryState {
  signature: string;
  attempts: number;
  cap: number;
  capped: boolean;
}

/** A merge request whose most recent execution went red and whose branch still exists and is not yet
 *  an ancestor of develop — the SPEC §4.7「有并入请求 ∧ 最近一次执行红」signal for gap filing
 *  (裁定⑫). ⛔ NOT the same as `pendingGoalMerges`: this reading reports EVERY latest-red goal (so a
 *  still-retrying one is visible too); `retry.capped` is what separates "the loop will try again"
 *  from "the loop stopped — needs human". */
export interface StalledGoalMerge {
  goalId: string;
  request: GoalMergeRequest;
  result: GoalMergeResult;
  tipSha: string;
  retry: GoalMergeRetryState;
}

/** The latest red merge requests still waiting for a fix (see `StalledGoalMerge`). The LATEST request
 *  and the LATEST result per goal win; a landed result or a deleted/ancestor branch removes the goal
 *  from the set. `retry.capped` follows `pendingGoalMerges` EXACTLY (same tip, same request, streak ≥
 *  cap) — one rule, so the two readings cannot disagree about whether the next round will run. */
export function stalledGoalMerges(root: string, opts: PendingGoalMergesOptions = {}): StalledGoalMerge[] {
  const cap = resolveRetryCap(opts.sameSignatureRetryCap);
  const requests = readGoalMergeRequests(root);
  if (requests.length === 0) return [];
  const latestReq = new Map<string, GoalMergeRequest>();
  for (const r of requests) latestReq.set(r.goalId, r);
  const byGoal = resultsByGoal(readGoalMergeResults(root));

  const out: StalledGoalMerge[] = [];
  for (const [goalId, request] of latestReq) {
    if (!goalBranchRefExists(root, goalId)) continue; // branch gone ⇒ request satisfied/discarded
    const branch = goalBranchName(goalId);
    if (isAncestor(root, branch, "develop")) continue; // already landed
    const tipSha = git(root, ["rev-parse", branch]).stdout;
    if (!tipSha) continue;
    const history = byGoal.get(goalId) ?? [];
    const result = history[history.length - 1];
    if (result === undefined || result.outcome !== "red") continue; // no execution, or the last execution landed
    const streak = goalMergeSameSignatureStreak(history);
    const capped =
      result.tipSha === tipSha && !requestSupersedesResult(request, result) && streak.attempts >= cap;
    out.push({ goalId, request, result, tipSha, retry: { signature: streak.signature, attempts: streak.attempts, cap, capped } });
  }
  return out;
}
