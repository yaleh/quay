// @test-group engine
// gap-goal926-carrier-batch-base-three — AC-1035 BASE CARRIER.
//   goal: GOAL-926 · criterion: `node --test plugin/test/worker-claim-admission.test.mjs`
//   AC-1035 expect: "PASS only when the real Worker Driver path performs admission before spawning,
//   forces Touches checking in enforce mode, preserves off-mode behavior, compares shadow read-only
//   without changing selection, and fails closed in enforce mode on uncertainty."
//
// WHAT THIS FILE MEASURES (and what it does NOT). The real Worker Driver does not call admission yet
// (plugin/test/claim-fenced-landing.test.mjs carries the landing-boundary inventory, with a positive
// control). This carrier pins the BASE admission contract the spawn gate must consult, on the REAL
// production decision machine imported from plugin/scripts/claim-task.ts:
//
//   · ENFORCE mode evaluates the candidate's `## Touches` against every admitted peer and refuses an
//     overlap BEFORE any CAS is attempted (no partial write);
//   · a disjoint candidate is admitted (the boundary is not "serialize everything");
//   · OFF mode (`checkTouches:false`) preserves the legacy behaviour, while same-task id exclusion
//     still holds (it is not a way to claim a task twice);
//   · SHADOW comparison is read-only: equal frozen input ⇒ deep-equal result, and the frozen
//     snapshot/candidates are not mutated;
//   · ENFORCE mode FAILS CLOSED on uncertainty: an unreadable state, an unwritable CAS, and an
//     ambiguous CAS are never reported as admissions.
//
// ⛔ Green here certifies the admission decision, not that a spawn is gated on it. The spawn gate is
// the wiring this base must be extended by.
//
// NEGATIVE ARM (AC2: "overlapping Touches both admitted"). Run with
//   QUAY_CLAIM_ADMISSION_NEGATIVE_ARM=1 node --test plugin/test/worker-claim-admission.test.mjs
// which drops the Touches enforcement in the enforce-mode arm (the defect). The overlapping pair is
// then BOTH admitted and the arm FAILS (exit 1) — that is the red arm.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ledgerAdmissionCycle,
  shadowCompare,
  canonicalSnapshotEntries,
  snapshotRevision,
} from "../scripts/claim-task.ts";

const NEGATIVE_ARM = process.env.QUAY_CLAIM_ADMISSION_NEGATIVE_ARM === "1";
// The negative arm substitutes the defect: "the Touches mutual-exclusion is not enforced".
const enforceTouches = !NEGATIVE_ARM;

const expand = (globs) => new Set(globs);
const canon = (entries) => canonicalSnapshotEntries(entries);

/** An in-memory canonical ledger with the SAME expected-old-revision CAS shape as the remote ref. */
function ledger(seed = []) {
  let state = {
    revision: seed.length === 0 ? "" : snapshotRevision(seed),
    entries: canon(seed),
  };
  return {
    read: () => state,
    cas: ({ expectedRevision, entries }) => {
      if (expectedRevision !== state.revision) return "contended";
      state = { revision: snapshotRevision(entries), entries: canon(entries) };
      return "applied";
    },
    state: () => state,
  };
}

function admit(led, { id, touches, owner, now, checkTouches, casOverride, readOverride }) {
  return ledgerAdmissionCycle({
    candidateId: id,
    candidateTouches: touches,
    readLedger: readOverride ?? led.read,
    casLedger: casOverride ?? led.cas,
    expand,
    now,
    admissionToken: owner,
    maxAttempts: 2,
    ...(checkTouches === undefined ? {} : { checkTouches }),
  });
}

test("AC-1035/a: enforce mode refuses overlapping Touches BEFORE any CAS is attempted", () => {
  const led = ledger();
  const first = admit(led, { id: "admit-a", touches: ["plugin/scripts/shared.ts"], owner: "host:1:aaaaaaa1", now: 1, checkTouches: enforceTouches });
  assert.equal(first.admitted, true, "the first candidate is admitted");

  const before = led.state();
  const second = admit(led, { id: "admit-b", touches: ["plugin/scripts/shared.ts"], owner: "host:1:bbbbbbb2", now: 2, checkTouches: enforceTouches });
  assert.equal(
    second.admitted,
    false,
    "NEGATIVE-ARM admission (overlapping Touches both admitted): the overlapping candidate must be refused",
  );
  assert.equal(second.verdict, "touches-overlap");
  assert.equal(second.cost.casAttempts, 0, "a Touches refusal happens before the ledger is written");
  assert.deepEqual(led.state(), before, "the refused admission wrote nothing");
});

test("AC-1035/b: disjoint control — a candidate with non-overlapping Touches is admitted", () => {
  const led = ledger([{ id: "admit-a", touches: ["plugin/scripts/shared.ts"], admissionToken: "host:1:aaaaaaa1", generation: 1 }]);
  const out = admit(led, { id: "admit-c", touches: ["plugin/scripts/other.ts"], owner: "host:1:ccccccc3", now: 3 });
  assert.equal(out.admitted, true);
  assert.equal(out.verdict, "admitted");
  assert.deepEqual(led.state().entries.map((e) => e.id).sort(), ["admit-a", "admit-c"]);
});

test("AC-1035/c: off mode preserves legacy behaviour, but same-task exclusion still holds", () => {
  const led = ledger([{ id: "off-a", touches: ["plugin/scripts/shared.ts"], admissionToken: "host:1:aaaaaaa1", generation: 1 }]);

  const overlap = admit(led, { id: "off-b", touches: ["plugin/scripts/shared.ts"], owner: "host:1:bbbbbbb2", now: 2, checkTouches: false });
  assert.equal(overlap.admitted, true, "off mode does not evaluate Touches");

  const sameTask = admit(led, { id: "off-a", touches: ["plugin/scripts/shared.ts"], owner: "host:1:ccccccc3", now: 3, checkTouches: false });
  assert.equal(sameTask.admitted, false, "a task already in-flight is refused even in off mode");
  assert.equal(sameTask.verdict, "already-claimed");
});

test("AC-1035/d: shadow comparison is read-only — frozen input is unchanged and replays identically", () => {
  const snapshot = [];
  const candidates = [
    { id: "shadow-1", touches: ["plugin/scripts/shared.ts"] },
    { id: "shadow-2", touches: ["plugin/scripts/shared.ts"] },
  ];
  const snapshotCopy = structuredClone(snapshot);
  const candidatesCopy = structuredClone(candidates);

  const a = shadowCompare({ snapshot, candidates, expand });
  const b = shadowCompare({ snapshot, candidates, expand });

  assert.deepEqual(snapshot, snapshotCopy, "the shadow must not mutate the frozen snapshot");
  assert.deepEqual(candidates, candidatesCopy, "the shadow must not mutate the candidates");
  assert.deepEqual(a, b, "same frozen input ⇒ same comparison (replayable, not an asserted experiment)");

  // The comparison RECORDS a disagreement; recording it changed no selection.
  assert.deepEqual(a.snapshotOnly.map((d) => d.accepted), [true, true], "the current policy admits from the stale snapshot");
  assert.equal(a.casLedger[1].verdict, "touches-overlap", "the ledger arm refuses the overlapping second candidate");
  assert.equal(a.disagreements.length, 1);
  assert.equal(a.disagreements[0].candidate, "shadow-2");
});

test("AC-1035/e: enforce mode fails closed on uncertainty — none of these is an admission", () => {
  const unreadable = admit(ledger(), {
    id: "uncertain-1",
    touches: ["plugin/scripts/a.ts"],
    owner: "host:1:aaaaaaa1",
    now: 1,
    readOverride: () => { throw new Error("shared remote unreadable"); },
  });
  assert.equal(unreadable.admitted, false);
  assert.equal(unreadable.verdict, "remote-failure");
  assert.equal(unreadable.definite, true);

  const led = ledger();
  const unwritable = admit(led, {
    id: "uncertain-2",
    touches: ["plugin/scripts/a.ts"],
    owner: "host:1:bbbbbbb2",
    now: 2,
    casOverride: () => { throw new Error("push could not be attempted"); },
  });
  assert.equal(unwritable.admitted, false);
  assert.equal(unwritable.verdict, "remote-failure");
  assert.equal(led.state().entries.length, 0, "nothing was admitted");

  const ambiguous = admit(led, {
    id: "uncertain-3",
    touches: ["plugin/scripts/a.ts"],
    owner: "host:1:ccccccc3",
    now: 3,
    casOverride: () => "ambiguous",
  });
  assert.equal(ambiguous.admitted, false, "an ambiguous CAS that cannot be reconciled as OURS is not an admission");
  assert.equal(ambiguous.verdict, "cas-contended");
  assert.equal(led.state().entries.length, 0);
});
