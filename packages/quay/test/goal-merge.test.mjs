// @test-group product
// goal-merge.test.mjs — `quay goal merge`'s request recording (SPEC-goal-branch-2026-10-03 §4.7).
//
// THE DEFECT CLASS THIS COVERS (硬规则 9): the human merge trigger is the ONE place a human assertion
// ("this goal is mature enough") must leave a durable product. If the verb merged silently in the
// human's terminal, or refused for a reason it did not name, "守规" and "不守" would be
// indistinguishable in the record. So the assertions below are about the EVENT WRITTEN (and, for every
// refusal, the event NOT written) — not about a return code alone.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

import {
  GOAL_MERGE_SAME_SIGNATURE_RETRY_CAP_DEFAULT,
  goalMergeFailureSignature,
  goalMergeSameSignatureStreak,
  recordGoalMergeRequest,
  readGoalMergeRequests,
  pendingGoalMerges,
  stalledGoalMerges,
} from "../src/goal-merge.ts";

const _dirs = [];
test.after(() => {
  for (const d of _dirs) fs.rmSync(d, { recursive: true, force: true });
});

function git(root, args) {
  return execFileSync("git", ["-C", root, ...args], { encoding: "utf8" });
}

function ledgerPath(root) {
  return path.join(root, ".quay", "gate-events.jsonl");
}

function requestEvents(root) {
  const p = ledgerPath(root);
  if (!fs.existsSync(p)) return [];
  return fs.readFileSync(p, "utf8").split("\n").filter(Boolean)
    .map((l) => JSON.parse(l)).filter((e) => e.gate === "goal-merge-request");
}

function appendGoalEvent(root, acId, verdict) {
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.appendFileSync(ledgerPath(root), JSON.stringify({
    id: `ev-${acId}-${verdict}`, item_id: acId, pipeline_id: acId, gate: "goal",
    actor: "test", verdict, timestamp: new Date().toISOString(), payload: { reason: "fixture" },
  }) + "\n");
}

/** Append a `goal-merge-result` event as the worker-driver's fan-in writes it (the shape
 *  `readGoalMergeResults` reads back). Lets a test stage an infrastructure-red ledger without running
 *  the whole merge. */
function appendGoalMergeResult(root, { goalId = "GOAL-900", tipSha, requestEventId, timestamp, step = "suite", reason = "boom" }) {
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.appendFileSync(ledgerPath(root), JSON.stringify({
    id: `res-${requestEventId}-${Math.random().toString(16).slice(2)}`, item_id: goalId, pipeline_id: goalId,
    gate: "goal-merge-result", actor: "quay-driver", verdict: "fail", timestamp,
    payload: { outcome: "red", step, reason, tipSha, requestEventId, landedSha: null },
  }) + "\n");
}

/** A git repo with a GOAL record, a develop branch, and (unless `branchRef:false`) a `goal/GOAL-900`
 *  branch carrying one commit. `merged:true` first merges that branch into develop (⇒ already-merged). */
function makeRepo({ tag, goalStatus = "active", branch = true, branchRef = true, merged = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `goal-merge-${tag ?? "t"}-`));
  _dirs.push(root);
  git(root, ["init", "-q"]);
  git(root, ["config", "user.email", "t@example.com"]);
  git(root, ["config", "user.name", "T"]);
  git(root, ["branch", "-M", "develop"]);
  fs.writeFileSync(path.join(root, ".gitignore"), ".quay/\n");
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  fs.writeFileSync(path.join(root, "goals", "GOAL-900-a-goal.md"),
    `---\nid: GOAL-900\ntitle: a goal\nstatus: ${goalStatus}\nkind: directive\nbranch: ${branch}\n---\n\nbody long enough to be a body \\u2014 this is filler text for the fixture\n`);
  git(root, ["add", "-A"]);
  git(root, ["commit", "-q", "-m", "base"]);
  if (branchRef) {
    git(root, ["checkout", "-q", "-b", "goal/GOAL-900"]);
    fs.writeFileSync(path.join(root, "work.txt"), "goal work\n");
    git(root, ["add", "-A"]);
    git(root, ["commit", "-q", "-m", "goal work"]);
    if (merged) {
      git(root, ["checkout", "-q", "develop"]);
      git(root, ["merge", "-q", "--no-ff", "goal/GOAL-900", "-m", "merge goal"]);
    }
    git(root, ["checkout", "-q", "develop"]);
  }
  return root;
}

function seedAc(root, acId, phase = null) {
  fs.writeFileSync(path.join(root, "goals", `${acId}-an-ac.md`),
    `---\nid: ${acId}\ntitle: an ac\nstatus: active\nkind: criterion\ngoal: GOAL-900\n${phase ? `phase: ${phase}\n` : ""}---\n\nbody text long enough to parse as a record\n`);
}

// ── four MANDATORY refusals (each: rejected AND no event written) ─────────────────────────────────

test("goal merge refuses a non-active goal (and writes nothing)", () => {
  const root = makeRepo({ tag: "nonactive", goalStatus: "draft" });
  const r = recordGoalMergeRequest({ root, goalId: "GOAL-900", reason: "mature enough now" });
  assert.equal(r.ok, false);
  assert.equal(r.refusal.code, "goal-not-active");
  assert.equal(requestEvents(root).length, 0, "a refusal must not write a goal-merge-request event");
});

test("goal merge refuses a non-branch-mode goal (and writes nothing)", () => {
  const root = makeRepo({ tag: "notbranch", branch: false });
  const r = recordGoalMergeRequest({ root, goalId: "GOAL-900", reason: "mature enough now" });
  assert.equal(r.ok, false);
  assert.equal(r.refusal.code, "not-branch-mode");
  assert.equal(requestEvents(root).length, 0);
});

test("goal merge refuses when the goal branch does not exist (and writes nothing)", () => {
  const root = makeRepo({ tag: "nobranch", branchRef: false });
  const r = recordGoalMergeRequest({ root, goalId: "GOAL-900", reason: "mature enough now" });
  assert.equal(r.ok, false);
  assert.equal(r.refusal.code, "branch-missing");
  assert.equal(requestEvents(root).length, 0);
});

test("goal merge refuses an already-merged goal (and writes nothing)", () => {
  const root = makeRepo({ tag: "merged", merged: true });
  const r = recordGoalMergeRequest({ root, goalId: "GOAL-900", reason: "mature enough now" });
  assert.equal(r.ok, false);
  assert.equal(r.refusal.code, "already-merged");
  assert.equal(requestEvents(root).length, 0);
});

// ── pre-merge AC gate: refuse without --override, record the override with the unmet list with it ─

test("goal merge refuses when a pre-merge AC is not achieved; --override records the reason + the unmet AC list", () => {
  const root = makeRepo({ tag: "acgate" });
  seedAc(root, "AC-901"); // no gate event ⇒ not achieved
  const refused = recordGoalMergeRequest({ root, goalId: "GOAL-900", reason: "mature enough now" });
  assert.equal(refused.ok, false);
  assert.equal(refused.refusal.code, "pre-merge-ac-unmet");
  assert.match(refused.refusal.message, /AC-901/);
  assert.equal(requestEvents(root).length, 0, "no override ⇒ no event");

  const overridden = recordGoalMergeRequest({
    root, goalId: "GOAL-900", reason: "mature enough now", override: "AC-901 is cosmetic, tracked separately",
  });
  assert.equal(overridden.ok, true);
  const events = requestEvents(root);
  assert.equal(events.length, 1);
  assert.equal(events[0].payload.override, "AC-901 is cosmetic, tracked separately");
  assert.deepEqual(events[0].payload.unmetAcs, ["AC-901"]);
  assert.ok(events[0].payload.tipSha, "the request records the goal/<id> tip sha");
});

test("a post-merge AC does not block the merge request (only pre-merge ACs are the precondition)", () => {
  const root = makeRepo({ tag: "postmerge" });
  seedAc(root, "AC-901", "post-merge"); // not achieved, but post-merge ⇒ not a precondition
  const r = recordGoalMergeRequest({ root, goalId: "GOAL-900", reason: "mature enough now" });
  assert.equal(r.ok, true);
  assert.deepEqual(r.unmetAcs, []);
});

// ── success: event carries the tip sha ────────────────────────────────────────────────────────────

test("a successful request records exactly one goal-merge-request event carrying the goal/<id> tip sha", () => {
  const root = makeRepo({ tag: "success" });
  seedAc(root, "AC-901");
  appendGoalEvent(root, "AC-901", "pass"); // achieved
  const tip = git(root, ["rev-parse", "goal/GOAL-900"]).trim();
  const r = recordGoalMergeRequest({ root, goalId: "GOAL-900", reason: "tried it in the preview, mature enough" });
  assert.equal(r.ok, true);
  assert.equal(r.request.tipSha, tip);
  const events = requestEvents(root);
  assert.equal(events.length, 1);
  assert.equal(events[0].payload.tipSha, tip);
  assert.equal(events[0].pipeline_id, "GOAL-900");
  assert.equal(events[0].payload.unmetAcs.length, 0);
});

// ── derived pending reading (the worker-driver's execution input) ────────────────────────────────

test("pendingGoalMerges derives the request, and stops reporting it once merged / once the branch is gone", () => {
  const root = makeRepo({ tag: "pending" });
  recordGoalMergeRequest({ root, goalId: "GOAL-900", reason: "mature enough now" });
  const before = pendingGoalMerges(root);
  assert.equal(before.length, 1);
  assert.equal(before[0].goalId, "GOAL-900");

  // simulate a landed merge: merge the branch into develop (ancestor) ⇒ no longer pending.
  git(root, ["merge", "-q", "--no-ff", "goal/GOAL-900", "-m", "merge goal"]);
  assert.equal(pendingGoalMerges(root).length, 0, "an ancestor goal branch is not pending");
});

test("pendingGoalMerges: a red at the current tip retries WITHIN the budget, a re-request is its own kind, and a moved tip starts over", () => {
  const root = makeRepo({ tag: "explicit-retry" });
  const tip = git(root, ["rev-parse", "goal/GOAL-900"]).trim();

  // T0: a request, then a RED result at the SAME tip — the executed tree is the current tip.
  recordGoalMergeRequest({ root, goalId: "GOAL-900", reason: "first request", now: () => new Date("2026-01-01T00:00:00.000Z") });
  const firstReq = requestEvents(root)[0];
  assert.ok(firstReq?.payload?.eventId, "the first request carries an eventId");
  appendGoalMergeResult(root, {
    tipSha: tip, requestEventId: firstReq.payload.eventId, timestamp: "2026-01-01T00:05:00.000Z",
  });

  // The SAME tree just went red: it is retried, but it is a BUDGETED retry (1 of the cap), ⛔ not an
  // unbounded one — the log must be able to tell this apart from a first attempt or a moved tip.
  const first = pendingGoalMerges(root);
  assert.equal(first.length, 1, "the first red at the current tip is retried within the budget");
  assert.equal(first[0].retry.kind, "same-signature-retry");
  assert.equal(first[0].retry.attempts, 1, "one attempt recorded at this (tip, signature)");
  assert.equal(first[0].retry.cap, GOAL_MERGE_SAME_SIGNATURE_RETRY_CAP_DEFAULT);

  // A strictly-LATER request event (same tip) IS the human's explicit retry ⇒ its own kind.
  recordGoalMergeRequest({ root, goalId: "GOAL-900", reason: "retry after the infra red", now: () => new Date("2026-01-01T00:10:00.000Z") });
  const pendingAfterRerequest = pendingGoalMerges(root);
  assert.equal(pendingAfterRerequest.length, 1, "a request newer than the last red result is an explicit retry");
  assert.equal(pendingAfterRerequest[0].goalId, "GOAL-900");
  assert.equal(pendingAfterRerequest[0].retry.kind, "explicit-rerequest", "the re-request is its own kind, not a budgeted retry");

  // The re-request is consumed once a NEWER result records that it ran: same tip + same signature ⇒
  // back to a budgeted retry (2 of the cap), which is what makes an explicit re-request cost ONE
  // attempt rather than resetting the budget.
  const latestReq = requestEvents(root).at(-1);
  appendGoalMergeResult(root, {
    tipSha: tip, requestEventId: latestReq.payload.eventId, timestamp: "2026-01-01T00:15:00.000Z",
  });
  const consumed = pendingGoalMerges(root);
  assert.equal(consumed.length, 1, "the re-request was consumed by the newer result; the budget still has room");
  assert.equal(consumed[0].retry.kind, "same-signature-retry");
  assert.equal(consumed[0].retry.attempts, 2, "two consecutive same-signature attempts at this tip");

  // Ruling ⑳'s other half: advancing the tip is a NEW tree ⇒ pending as `tip-advanced`, budget reset.
  git(root, ["checkout", "-q", "goal/GOAL-900"]);
  fs.writeFileSync(path.join(root, "fix.txt"), "fix\n");
  git(root, ["add", "-A"]);
  git(root, ["commit", "-q", "-m", "fix the suite"]);
  git(root, ["checkout", "-q", "develop"]);
  const advanced = pendingGoalMerges(root);
  assert.equal(advanced.length, 1, "tip advanced ⇒ retried (ruling ⑳ unchanged)");
  assert.equal(advanced[0].retry.kind, "tip-advanced");
  assert.equal(advanced[0].retry.attempts, 0, "a new tree starts with an empty budget");
});

test("same-signature cap: 3 consecutive same-signature reds at one tip stop the auto-retry, and a CHANGED signature or a moved tip resumes it", () => {
  const root = makeRepo({ tag: "retry-cap" });
  const tip = git(root, ["rev-parse", "goal/GOAL-900"]).trim();
  recordGoalMergeRequest({ root, goalId: "GOAL-900", reason: "mature enough now", now: () => new Date("2026-01-01T00:00:00.000Z") });
  const req = requestEvents(root)[0].payload.eventId;
  const red = (timestamp, reason = "✖ AC2 — the registry is gitignored (12.027294ms)") =>
    appendGoalMergeResult(root, { tipSha: tip, requestEventId: req, timestamp, reason });

  // Two same-signature reds at the same tip: still pending, attempts counted.
  red("2026-01-01T00:05:00.000Z");
  red("2026-01-01T00:15:00.000Z", "✖ AC2 — the registry is gitignored (9.463853ms)");
  const before = pendingGoalMerges(root);
  assert.equal(before.length, 1, "two same-signature attempts are still under the cap");
  assert.equal(before[0].retry.attempts, 2, "the timing suffix (12ms vs 9ms) must NOT make it a new signature");

  // The third: the cap is reached ⇒ NOT pending; the stalled reading still reports it, CAPPED.
  red("2026-01-01T00:25:00.000Z", "✖ AC2 — the registry is gitignored (14.936628ms)");
  assert.equal(pendingGoalMerges(root).length, 0, "three consecutive same-signature reds at one tip ⇒ capped");
  const stalled = stalledGoalMerges(root);
  assert.equal(stalled.length, 1, "a capped red is still a stalled merge (the needs-human signal)");
  assert.equal(stalled[0].goalId, "GOAL-900");
  assert.equal(stalled[0].retry.attempts, 3);
  assert.equal(stalled[0].retry.capped, true, "stalled.retry.capped marks the state that stops the loop");

  // Negative control (硬规则 4 推论三): the SAME ledger under a higher cap IS pending — so the cap is
  // what removed it, not some independent condition that happens to be false in this fixture.
  const higher = pendingGoalMerges(root, { sameSignatureRetryCap: 10 });
  assert.equal(higher.length, 1, "the same ledger under cap=10 is pending ⇒ the cap is the deciding input");
  assert.equal(stalledGoalMerges(root, { sameSignatureRetryCap: 10 })[0].retry.capped, false);

  // A DIFFERENT failure signature is new information ⇒ the streak resets and one more attempt runs.
  red("2026-01-01T00:35:00.000Z", "✖ AC5 — a different assertion fails (1.614572ms)");
  const changed = pendingGoalMerges(root);
  assert.equal(changed.length, 1, "a changed signature restores pending");
  assert.equal(changed[0].retry.kind, "same-signature-retry");
  assert.equal(changed[0].retry.attempts, 1, "the streak restarts at the new signature");
  const changedStalled = stalledGoalMerges(root);
  assert.equal(changedStalled[0].retry.capped, false, "not capped at a fresh signature");

  // A moved tip also restores pending (the repair path of ruling ⑳), even with the same signature.
  git(root, ["checkout", "-q", "goal/GOAL-900"]);
  fs.writeFileSync(path.join(root, "fix.txt"), "fix\n");
  git(root, ["add", "-A"]);
  git(root, ["commit", "-q", "-m", "advance the tip"]);
  git(root, ["checkout", "-q", "develop"]);
  assert.equal(pendingGoalMerges(root)[0]?.retry.kind, "tip-advanced", "a moved tip restores pending");
});

test("same-signature cap: a NEW human request unfreezes a capped goal for exactly one more attempt (⛔ never wedged)", () => {
  const root = makeRepo({ tag: "unfreeze" });
  const tip = git(root, ["rev-parse", "goal/GOAL-900"]).trim();
  const first = recordGoalMergeRequest({ root, goalId: "GOAL-900", reason: "first request", now: () => new Date("2026-01-01T00:00:00.000Z") });
  const firstId = first.request.eventId;
  appendGoalMergeResult(root, { tipSha: tip, requestEventId: firstId, timestamp: "2026-01-01T00:05:00.000Z", reason: "boom assertion" });
  appendGoalMergeResult(root, { tipSha: tip, requestEventId: firstId, timestamp: "2026-01-01T00:15:00.000Z", reason: "boom assertion" });
  appendGoalMergeResult(root, { tipSha: tip, requestEventId: firstId, timestamp: "2026-01-01T00:25:00.000Z", reason: "boom assertion" });
  assert.equal(pendingGoalMerges(root).length, 0, "capped after three identical attempts");

  // AC3: a NEW request event (new eventId) is the human's explicit retry — the cap must not wedge it.
  const second = recordGoalMergeRequest({ root, goalId: "GOAL-900", reason: "retry now, I fixed something", now: () => new Date("2026-01-01T00:40:00.000Z") });
  assert.notEqual(second.request.eventId, firstId, "a re-request is a NEW eventId");
  const unfrozen = pendingGoalMerges(root);
  assert.equal(unfrozen.length, 1, "a new request unfreezes the capped goal");
  assert.equal(unfrozen[0].retry.kind, "explicit-rerequest");

  // It runs exactly ONE more time: the attempt records the new request id, and the same signature puts
  // it back at the cap (⛔ no unbounded loop, ⛔ no permanent wedge — a further request unfreezes again).
  appendGoalMergeResult(root, { tipSha: tip, requestEventId: second.request.eventId, timestamp: "2026-01-01T00:45:00.000Z", reason: "boom assertion" });
  assert.equal(pendingGoalMerges(root).length, 0, "the re-quested attempt red again ⇒ capped again");
  const third = recordGoalMergeRequest({ root, goalId: "GOAL-900", reason: "still failing, but retry once more", now: () => new Date("2026-01-01T01:00:00.000Z") });
  assert.equal(pendingGoalMerges(root).length, 1, "a later request unfreezes it again ⇒ not permanently wedged");
  assert.notEqual(third.request.eventId, second.request.eventId);
});

test("readGoalMergeRequests reads back the recorded request", () => {
  const root = makeRepo({ tag: "readback" });
  recordGoalMergeRequest({ root, goalId: "GOAL-900", reason: "mature enough now", actor: "alice" });
  const reqs = readGoalMergeRequests(root);
  assert.equal(reqs.length, 1);
  assert.equal(reqs[0].actor, "alice");
  assert.equal(reqs[0].reason, "mature enough now");
});

// ── stalled red reading (SPEC §4.7 裁定⑫: the gap-filing signal, distinct from pendingGoalMerges) ──

test("stalledGoalMerges reports a red merge whose branch still exists, and stops once it lands", () => {
  const root = makeRepo({ tag: "stalled" });
  const tip = git(root, ["rev-parse", "goal/GOAL-900"]).trim();
  recordGoalMergeRequest({ root, goalId: "GOAL-900", reason: "mature enough now", now: () => new Date("2026-01-01T00:00:00.000Z") });
  const req = requestEvents(root)[0];
  appendGoalMergeResult(root, { tipSha: tip, requestEventId: req.payload.eventId, timestamp: "2026-01-01T00:05:00.000Z" });

  // One red inside the budget is BOTH pending (the loop will try again) and stalled (a red exists).
  // `retry.capped:false` is what keeps the two readings from contradicting each other.
  assert.equal(pendingGoalMerges(root).length, 1, "one red is still inside the retry budget");
  const stalled = stalledGoalMerges(root);
  assert.equal(stalled.length, 1);
  assert.equal(stalled[0].goalId, "GOAL-900");
  assert.equal(stalled[0].result.outcome, "red");
  assert.equal(stalled[0].tipSha, tip);
  assert.equal(stalled[0].retry.capped, false, "not capped ⇒ the loop is still retrying it");

  // Landing the branch removes it from the stalled set (ancestor of develop ⇒ no longer red-pending).
  git(root, ["merge", "-q", "--no-ff", "goal/GOAL-900", "-m", "merge goal"]);
  assert.equal(stalledGoalMerges(root).length, 0, "an ancestor goal branch is not stalled");
});

test("goalMergeFailureSignature: step + first reason line, with run-to-run timings normalized away", () => {
  const mk = (reason, step = "suite", outcome = "red") => ({ outcome, step, reason });
  const a = goalMergeFailureSignature(mk("✖ AC2 — registry (12.027294ms)\nfull-suite-runner: FINAL state=red durationMs=630429 exit=1"));
  const b = goalMergeFailureSignature(mk("✖ AC2 — registry (9.463853ms)\nfull-suite-runner: FINAL state=red durationMs=604221 exit=1"));
  assert.equal(a, b, "the same assertion with different timings is ONE signature");
  assert.match(a, /^suite :: ✖ AC2 — registry/);
  assert.match(a, /\(<ms>\)/, "the per-test timing is normalized");
  assert.notEqual(a, goalMergeFailureSignature(mk("✖ AC3 — another assertion (1.2ms)")), "a different failure line is a different signature");
  assert.notEqual(a, goalMergeFailureSignature(mk("✖ AC2 — registry (1ms)", "merge-conflict")), "the step is part of the signature");
  assert.equal(goalMergeFailureSignature(mk(null, null, "landed")), "", "a landed attempt carries no failure signature");

  assert.deepEqual(
    goalMergeSameSignatureStreak([]),
    { attempts: 0, signature: "", tipSha: "" },
    "no attempts ⇒ an explicit zero reading",
  );
  assert.equal(
    goalMergeSameSignatureStreak([
      { outcome: "red", step: "suite", reason: "x", tipSha: "t0" },
      { outcome: "red", step: "suite", reason: "x", tipSha: "t1" },
      { outcome: "red", step: "suite", reason: "x", tipSha: "t1" },
    ]).attempts,
    2,
    "only the trailing run at ONE tip counts",
  );
});
