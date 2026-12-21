// @test-group engine
// gap-goal926-carrier-batch-base-three — AC-1034 BASE CARRIER.
//   goal: GOAL-926 · criterion: `node --test plugin/test/worker-claim-identity.test.mjs`
//   AC-1034 expect: "PASS only when a unique per-execution attemptId plus Claim owner token and
//   generation are persisted and propagated from admission through dispatch records, worker result,
//   and fan-in without confusing Driver runId with task attempt identity."
//
// WHAT THIS FILE MEASURES (and what it does NOT). GOAL-926's Worker Driver / fan-in wiring does not
// exist yet (the landing-boundary inventory in plugin/test/claim-fenced-landing.test.mjs reports the
// zero, with a positive control). This carrier therefore pins the BASE contract that wiring must
// consume, on the REAL production claim state machine imported from plugin/scripts/claim-task.ts:
//
//   · one ADMISSION is one ATTEMPT, and its identity is the pair (admissionToken, generation);
//   · that identity is PERSISTED in the canonical ledger document (the ref's bytes) and survives
//     the document's wire form (encodeLedger/decodeLedger);
//   · the SAME identity is PROPAGATED to the marker carrier (formatMarkerMessage/parseMarkerIdentity);
//   · a second execution of the same task gets a NEW identity (reclaim advances the generation and
//     rotates the token), so an old owner is not the current attempt;
//   · a Driver runId is NOT an attempt identity: it cannot stand in for the token, and an extra
//     runId field alongside a correct identity neither grants nor revokes a match.
//
// ⛔ Green here does NOT certify that the Worker Driver propagates the identity. It certifies that
// the identity exists, is persisted, is carried by both real carriers, and is distinguishable from
// a runId — the base a dispatch/worker-result/fan-in propagation must extend.
//
// NEGATIVE ARM (AC2: "same task, two owners"). Run with
//   QUAY_CLAIM_IDENTITY_NEGATIVE_ARM=1 node --test plugin/test/worker-claim-identity.test.mjs
// which substitutes the defect this carrier guards (every presented owner of the task matches).
// The stale-owner assertions then FAIL (exit 1) — that is the red arm, not a flake.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ledgerAdmissionCycle,
  identityMatches,
  nextGeneration,
  formatMarkerMessage,
  parseMarkerIdentity,
  encodeLedger,
  decodeLedger,
  canonicalSnapshotEntries,
  snapshotRevision,
} from "../scripts/claim-task.ts";

const NEGATIVE_ARM = process.env.QUAY_CLAIM_IDENTITY_NEGATIVE_ARM === "1";
// The production predicate. The negative arm substitutes the DEFECT it guards
// ("any presented owner of the same task is accepted"), so the assertions below are proven to fire.
const identityHolds = NEGATIVE_ARM ? () => true : identityMatches;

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

function admit(led, { id, touches, owner, now, checkTouches }) {
  return ledgerAdmissionCycle({
    candidateId: id,
    candidateTouches: touches,
    readLedger: led.read,
    casLedger: led.cas,
    expand,
    now,
    admissionToken: owner,
    ...(checkTouches === undefined ? {} : { checkTouches }),
  });
}

test("AC-1034/a: one admission = one attempt; its (token, generation) is persisted in the canonical ledger", () => {
  const led = ledger();
  const out = admit(led, { id: "carrier-a", touches: ["plugin/scripts/a.ts"], owner: "host:10:aaaaaaaa", now: 1 });
  assert.equal(out.admitted, true, "the first admission must land");
  assert.equal(out.generation, 1, "the first admission of a task is generation 1");

  const persisted = led.state().entries.find((e) => e.id === "carrier-a");
  assert.ok(persisted, "the canonical document the CAS wrote must carry the entry");
  assert.equal(persisted.admissionToken, "host:10:aaaaaaaa");
  assert.equal(persisted.generation, 1);

  // The identity is part of the DOCUMENT (not an in-memory side channel): it survives its wire form.
  const roundTrip = decodeLedger(encodeLedger(led.state().entries));
  assert.deepEqual(roundTrip, canon(led.state().entries));
  assert.equal(identityMatches(roundTrip[0], { owner: "host:10:aaaaaaaa", generation: 1 }), true);
});

test("AC-1034/b: a second execution of the same task gets a NEW attempt identity — an old owner is not the current attempt", () => {
  const first = { id: "carrier-b", touches: ["plugin/scripts/b.ts"], admittedAt: 1, admissionToken: "host:20:bbbbbbbb", generation: 1 };
  assert.equal(nextGeneration([first], "carrier-b"), 2, "the next admission of the same task takes generation 2");

  const reclaimed = { ...first, admissionToken: "host:21:cccccccc", generation: 2 };
  assert.notEqual(first.admissionToken, reclaimed.admissionToken, "a reclaim rotates the owner token");

  assert.equal(
    identityHolds(reclaimed, { owner: "host:20:bbbbbbbb", generation: 1 }),
    false,
    "NEGATIVE-ARM identity (same task, two owners): a pre-reclaim owner must NOT match the current attempt",
  );
  assert.equal(identityMatches(reclaimed, { owner: "host:21:cccccccc", generation: 2 }), true);
});

test("AC-1034/c: the marker carrier records the SAME identity the canonical ledger holds", () => {
  const owner = "host:30:dddddddd";
  const entry = { id: "carrier-c", touches: ["plugin/scripts/c.ts"], admissionToken: owner, generation: 3 };

  const subject = formatMarkerMessage({ taskId: "carrier-c", generation: 3, owner, host: "host-1", iso: "2026-12-22T00:00:00.000Z" });
  const fromMarker = parseMarkerIdentity(subject);
  assert.deepEqual(fromMarker, { taskId: "carrier-c", generation: 3, owner }, "the marker records the generation+owner in its subject");

  assert.equal(identityMatches(entry, fromMarker), true, "the two carriers agree on the current identity");
  assert.equal(
    identityHolds(entry, { owner, generation: 2 }),
    false,
    "NEGATIVE-ARM identity: a marker carrying the PREVIOUS generation must not validate the current entry",
  );
});

test("AC-1034/d: a Driver runId is not an attempt identity — it cannot stand in for the token, and is not consulted", () => {
  const entry = { id: "carrier-d", touches: ["plugin/scripts/d.ts"], admissionToken: "host:40:eeeeeeee", generation: 2 };

  // A runId-shaped value in the owner slot is refused: the token is the identity, not the round id.
  assert.equal(identityMatches(entry, { owner: "fm-20261222-runid", generation: 2 }), false);
  assert.equal(
    identityHolds(entry, { owner: "fm-20261222-runid", generation: 2 }),
    false,
    "NEGATIVE-ARM identity: a Driver runId must never be accepted as the Claim owner token",
  );

  // An identity that CARRIES a runId alongside is judged by (token, generation) only: the extra
  // field neither grants nor revokes a match — the two identities stay separate concepts.
  assert.equal(identityMatches(entry, { owner: "host:40:eeeeeeee", generation: 2, runId: "fm-1" }), true);

  // The generation is a per-task attempt counter, not a driver-round counter: another task starts at 1.
  assert.equal(nextGeneration([{ id: "carrier-d", touches: ["plugin/scripts/d.ts"], generation: 5 }], "carrier-other"), 1);
});
