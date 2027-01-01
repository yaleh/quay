// @test-group product
// lifecycle-promote-expect-status.test.mjs —
// gap-lifecycle-promote-silently-walks-next-edge-after-concurrent-advance.
//
// THE DEFECT: `runPromote` chooses WHICH forward edge to walk from the status it reads at call time.
// A caller that meant todo→ready and lost a race (the promotion-driver flipped the task 1.277s
// earlier, measured 2027-01-01 in /data/home/yale/work/wesep-js) silently got the ready→done edge
// instead: a different gate (acceptance, not dod), a failure whose reason named a gate the caller
// never triggered, and — if the task HAD a passing meter — a completed task nobody asked for.
//
// THE FIX UNDER TEST: an optional caller-declared `expectStatus`. The three arms below are the
// task's own AC1/AC2/AC3, in that order, each asserting the property rather than the prose.
//
// The carrier used by the repro arm is the REAL one (`.quay/task-status-events.jsonl`, written by
// `appendTaskStatusEvent`) so the "by <actor>, <when>" half of the reason is read from production
// shape, not from a hand-built string.

import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";

import { runPromote, runComplete } from "../src/gate/lifecycle.ts";
import { queryGateEvents } from "../src/gate/gate-event-store.ts";
import { appendTaskStatusEvent } from "../src/domain/task-status-events.ts";
import { stubClient, tmpLog, resetExit } from "./lifecycle-helpers.mjs";
import { makeWorkspace, runNative, runQuay, validSections, acDodChecked, STACK_FRAME_PATTERN } from "./lifecycle-helpers.mjs";

/** The driver-side advance the caller lost the race to — recorded on the real carrier under
 *  `root/.quay/task-status-events.jsonl` so `describeAdvancer` has production-shaped input. */
const DRIVER_ACTOR = "ready-pool-check --apply";
const DRIVER_AT = "2027-01-01T12:52:15.103Z";

/** Build a workspace root whose carrier says the driver moved `taskId` todo→ready at DRIVER_AT.
 *  The root is the tmp dir `tmpLog` already created (and registered for cleanup by the helper). */
function workspaceWithDriverAdvance(logPath, taskId) {
  const root = path.dirname(logPath);
  appendTaskStatusEvent(root, {
    taskId,
    from: "todo",
    to: "ready",
    kind: "promote",
    actor: { kind: "driver", id: DRIVER_ACTOR },
    at: DRIVER_AT,
    reason: "author→ready gate passed",
  });
  return root;
}

// ── AC1 复现臂 ────────────────────────────────────────────────────────────────────────────────
test("AC1: expectStatus=todo on an already-advanced (ready) task ⇒ already-advanced, naming the actor and instant, with ZERO gate events", async () => {
  resetExit();
  const logPath = tmpLog("promote-expect-status-repro");
  const id = "T-RACE";
  const root = workspaceWithDriverAdvance(logPath, id);
  // The caller believes it created the task and nothing has promoted it yet. It carries NO
  // acceptance meter — exactly the 2027-01-01 fixture: had this walked ready→done, the acceptance
  // gate would have failed with a message naming a gate the caller never asked to run.
  const client = stubClient({ id, status: "ready", extra: {} });

  const r = await runPromote({ client, id, logPath, workspaceRoot: root, expectStatus: "todo" });

  assert.equal(r.ok, false, "the call was not honoured");
  assert.equal(r.to, null, "nothing was advanced");
  assert.equal(r.outcome, "already-advanced", "machine-distinguishable from a gate failure");
  assert.equal(r.exitCode, 1);
  assert.equal(process.exitCode, 1);

  // The reason NAMES the discrepancy and its cause (actor + instant off the real carrier).
  assert.match(r.reason, /^already-advanced: expected todo but actual ready/);
  assert.ok(r.reason.includes(DRIVER_ACTOR), `reason must name the advancing actor; got: ${r.reason}`);
  assert.ok(r.reason.includes(DRIVER_AT), `reason must name the instant; got: ${r.reason}`);
  assert.ok(!/acceptance command defined/.test(r.reason), "must NOT be the acceptance gate's message");

  // ⛔ THE ARM'S POINT: it never entered a gate. Zero events, not "one fail event of another gate".
  assert.deepEqual(queryGateEvents(logPath, { pipeline_id: id }), [], "already-advanced appends NO GateEvent");

  // And the task is untouched — the whole failure mode was advancing an edge nobody asked for.
  assert.equal(client._state.status, "ready", "status unchanged");
  resetExit();
});

test("AC1: the guard also fires when the task is past the expected status entirely (done) — an answer, not an illegal-transition throw", async () => {
  resetExit();
  const logPath = tmpLog("promote-expect-status-done");
  const id = "T-DONE";
  const client = stubClient({ id, status: "done", extra: {} });

  // Without expectStatus this is `assertTransition(done, "forward")` → THROWS. With it, the caller's
  // own premise is what failed, and that must be reported as such.
  const r = await runPromote({ client, id, logPath, expectStatus: "todo" });

  assert.equal(r.ok, false);
  assert.equal(r.outcome, "already-advanced");
  assert.match(r.reason, /^already-advanced: expected todo but actual done/);
  // No workspaceRoot ⇒ no carrier to read ⇒ NO fabricated actor/instant (缺值 = 未查, hard rule 6).
  assert.ok(!r.reason.includes("("), `no parenthetical without a readable carrier; got: ${r.reason}`);
  assert.deepEqual(queryGateEvents(logPath, { pipeline_id: id }), []);
  resetExit();
});

test("AC1: a MATCHING expectStatus does not change behaviour — todo→ready still runs the dod gate and writes", async () => {
  resetExit();
  const logPath = tmpLog("promote-expect-status-match");
  const id = "T-MATCH";
  const client = stubClient({ id, status: "todo", extra: {} });

  const r = await runPromote({ client, id, logPath, expectStatus: "todo" });

  assert.equal(r.ok, true);
  assert.equal(r.to, "ready");
  assert.equal(r.outcome, undefined, "the new discriminator appears ONLY on the guard's path");
  assert.equal(client._state.status, "ready");
  assert.deepEqual(queryGateEvents(logPath, { pipeline_id: id }).map((e) => e.gate), ["dod", "promote"]);
  resetExit();
});

// ── AC2 不变臂 ────────────────────────────────────────────────────────────────────────────────
test("AC2: the SAME fixture without expectStatus is byte-identical — the delegated failure is runComplete's own, verbatim", async () => {
  resetExit();
  const logPath = tmpLog("promote-expect-status-invariant");
  const id = "T-INVARIANT";
  const root = workspaceWithDriverAdvance(logPath, id);

  // Twin fixtures, same state: one driven through promote (default path), one through complete
  // directly. The default path must be indistinguishable from the pre-change behaviour, whose
  // failure text WAS the acceptance gate's — so promote's result must equal the delegate's exactly.
  const viaPromote = await runPromote({ client: stubClient({ id, status: "ready", extra: {} }), id, logPath, workspaceRoot: root });
  const directLogPath = tmpLog("promote-expect-status-invariant-direct");
  const viaComplete = await runComplete({ client: stubClient({ id, status: "ready", extra: {} }), id, logPath: directLogPath });

  assert.equal(viaPromote.ok, false);
  assert.equal(viaPromote.to, null);
  assert.equal(viaPromote.outcome, undefined, "no new discriminator on the default path");
  assert.equal(viaPromote.exitCode, viaComplete.exitCode);
  assert.equal(viaPromote.reason, viaComplete.reason, "reason is the delegate's, verbatim — no added note");
  assert.ok(!/already-advanced/.test(viaPromote.reason));

  // Same gate sequence as before the change: the delegated acceptance gate, and nothing else.
  assert.deepEqual(
    queryGateEvents(logPath, { pipeline_id: id }).map((e) => `${e.gate}:${e.verdict}`),
    queryGateEvents(directLogPath, { pipeline_id: id }).map((e) => `${e.gate}:${e.verdict}`)
  );
  resetExit();
});

// ── AC3 文案臂 ───────────────────────────────────────────────────────────────────────────────
test("AC3: ready + no acceptance meter + declared intent ⇒ the failure reason NAMES the edge that was walked", async () => {
  resetExit();
  const logPath = tmpLog("promote-expect-status-note");
  const id = "T-NOTE";
  const client = stubClient({ id, status: "ready", extra: {} });

  const r = await runPromote({ client, id, logPath, expectStatus: "ready" });

  assert.equal(r.ok, false);
  assert.match(
    r.reason,
    /^promote walked ready→done, not todo→ready .*completing requires an acceptance meter — /,
    `the note must open the reason; got: ${r.reason}`
  );
  // The gate's own sentence is kept AFTER the note — never replaced (the meter's reason is evidence).
  assert.match(r.reason, /no acceptance command defined/);
  assert.equal(client._state.status, "ready", "still fail-closed: no status write on a failed completion");
  resetExit();
});

test("AC3: the note is scoped to the meterless case — with a passing meter the same call completes and says nothing extra", async () => {
  resetExit();
  const logPath = tmpLog("promote-expect-status-note-metered");
  const id = "T-NOTE-METER";
  const client = stubClient({ id, status: "ready", extra: { acceptance: "true" } });

  const r = await runPromote({ client, id, logPath, expectStatus: "ready" });

  assert.equal(r.ok, true);
  assert.equal(r.to, "done");
  assert.ok(!/completing requires an acceptance meter/.test(r.reason), `no note on a passing meter; got: ${r.reason}`);
  assert.deepEqual(queryGateEvents(logPath, { pipeline_id: id }).map((e) => e.gate), ["acceptance", "complete"]);
  resetExit();
});

// ── The carrier reader's honesty boundary ────────────────────────────────────────────────────
test("AC1: an unreadable/absent carrier yields NO parenthetical rather than a guessed actor", async () => {
  resetExit();
  const logPath = tmpLog("promote-expect-status-nocarrier");
  const id = "T-NOCARRIER";
  // A workspaceRoot that exists but has no `.quay/task-status-events.jsonl` — the "not there" case
  // the carrier reader distinguishes from "there and empty".
  const root = path.dirname(logPath);
  const client = stubClient({ id, status: "ready", extra: {} });

  const r = await runPromote({ client, id, logPath, workspaceRoot: root, expectStatus: "todo" });

  assert.equal(r.reason, "already-advanced: expected todo but actual ready");
  resetExit();
});

// ── The CLI surface (Plan §2) ────────────────────────────────────────────────────────────────
test("CLI: `quay promote <ready> --expected-status todo` surfaces already-advanced and writes nothing", () => {
  const { workspaceRoot, tasksDir } = makeWorkspace("expect-status-cli-mismatch");
  runNative(["task", "create", "LC-ES", "--title", "already ready", "--status", "ready",
    "--body", validSections + acDodChecked], tasksDir);
  const r = runQuay(["promote", "LC-ES", "--expected-status", "todo"], workspaceRoot);
  assert.equal(r.status, 1, `expected exit 1; got ${r.status}, stdout=${r.stdout}`);
  assert.match(r.stdout, /^already-advanced: expected todo but actual ready\s*$/m);
  // Not the acceptance gate's message — the whole defect was the failure naming a gate nobody ran.
  assert.ok(!/acceptance command defined/.test(r.stdout), `got: ${r.stdout}`);
});

test("CLI: a mistyped `--expected-status` is a USAGE ERROR, not a silently-absent intent", () => {
  const { workspaceRoot, tasksDir } = makeWorkspace("expect-status-cli-typo");
  runNative(["task", "create", "LC-ES2", "--title", "typo", "--status", "todo",
    "--body", validSections + acDodChecked], tasksDir);
  // Without this guard the typo would parse as "no intent declared" and the verb would happily walk
  // whatever edge the read status implies — the same silent-intent-loss, one layer up.
  for (const args of [
    ["promote", "LC-ES2", "--expected-status", "redy"],
    ["promote", "LC-ES2", "--expected-status"], // parseFlags stores `true` for a valueless flag
  ]) {
    const r = runQuay(args, workspaceRoot);
    assert.equal(r.status, 1, `expected exit 1 for ${args.join(" ")}; got ${r.status}`);
    assert.match(r.stderr, /^quay promote: --expected-status requires one of todo\|ready\|done\|needs-human\|superseded/m);
    assert.ok(!STACK_FRAME_PATTERN.test(r.stderr), `a usage error must not print a stack; got: ${r.stderr}`);
  }
});
