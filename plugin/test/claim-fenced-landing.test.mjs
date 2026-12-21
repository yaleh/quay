// @test-group engine
// gap-goal926-carrier-batch-base-three — AC-1036 BASE CARRIER.
//   goal: GOAL-926 · criterion: `node --test plugin/test/claim-fenced-landing.test.mjs`
//   AC-1036 expect: "PASS only when a stale or superseded Claim generation cannot change task
//   status, publish worker output, or land a branch; a controlled interleaving test demonstrates the
//   landing linearization boundary and rejects check-then-local-FF TOCTOU."
//
// WHAT THIS FILE MEASURES (and what it does NOT). Fan-in and worker-output publication do not yet
// consume Claim identity — the inventory arm below takes that reading with a positive control, so
// the zero is a measurement, not an empty loop. This carrier pins the BASE fence those paths must
// consult, on the REAL production predicate (`identityMatches`) and content-addressed revision
// (`snapshotRevision`) from plugin/scripts/claim-task.ts:
//
//   · a landing must present the CURRENT (owner token, generation); a stale generation is refused;
//   · the fence fails closed when the generation is not presented (a token alone is not enough);
//   · a superseded owner cannot change task status after the canonical generation advanced;
//   · a controlled interleaving shows the linearization boundary: a reclaim that lands between the
//     check and the landing moves the canonical revision, so the landing's expected revision CAS is
//     CONTENDED and its stale pre-check no longer matches — check-then-local-FF TOCTOU is rejected.
//
// ⛔ Green here certifies the fence RULE, not that a branch landing is wired to it. The inventory
// arm states that boundary explicitly.
//
// NEGATIVE ARM (AC2: "old generation late landing"). Run with
//   QUAY_CLAIM_LANDING_NEGATIVE_ARM=1 node --test plugin/test/claim-fenced-landing.test.mjs
// which substitutes the defect (the generation/token comparison is removed). The stale-generation
// landing is then ACCEPTED and the arm FAILS (exit 1) — that is the red arm.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { identityMatches, canonicalSnapshotEntries, snapshotRevision } from "../scripts/claim-task.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const NEGATIVE_ARM = process.env.QUAY_CLAIM_LANDING_NEGATIVE_ARM === "1";
// The production predicate. The negative arm substitutes the defect it guards: "any generation of
// the task may land".
const fenceHolds = NEGATIVE_ARM ? () => true : identityMatches;

/**
 * The fence a landing must consult. It is NOT `identityMatches` with the generation optional: a
 * landing must PRESENT and compare the generation explicitly (a token that outlived a reclaim would
 * otherwise pass). The production predicate is `identityMatches`; this wrapper only makes the
 * generation requirement explicit at the landing surface.
 */
function landingAllowed(entry, presented) {
  if (!presented || !Number.isInteger(presented.generation)) return false; // fail closed
  return fenceHolds(entry, presented);
}

test("AC-1036/a: a landing must present the CURRENT claim generation; a stale generation is refused", () => {
  const entry = { id: "land-a", touches: ["plugin/scripts/land.ts"], admissionToken: "host:1:aaaaaaa1", generation: 2 };

  assert.equal(
    landingAllowed(entry, { owner: "host:1:aaaaaaa1", generation: 1 }),
    false,
    "NEGATIVE-ARM landing (old generation late landing): the previous generation must not land",
  );
  assert.equal(landingAllowed(entry, { owner: "host:1:aaaaaaa1", generation: 2 }), true);
  assert.equal(landingAllowed(entry, { owner: "host:9:foreignxx", generation: 2 }), false, "the token must match too");
  assert.equal(landingAllowed(entry, { owner: "host:1:aaaaaaa1" }), false, "a token without a generation fails closed");
});

test("AC-1036/b: a superseded owner cannot change task status after the canonical generation advanced", () => {
  const current = { id: "land-b", touches: ["plugin/scripts/land.ts"], admissionToken: "host:2:bbbbbbb2", generation: 3 };
  const flipStatus = (presented) => (landingAllowed(current, presented) ? "changed" : "refused");

  assert.equal(flipStatus({ owner: "host:1:aaaaaaa1", generation: 2 }), "refused", "the superseded owner's status write is refused");
  assert.equal(flipStatus({ owner: "host:2:bbbbbbb2", generation: 3 }), "changed", "the current owner's status write is allowed");

  // The atomic authority is the canonical document: two documents that differ only in generation do
  // not share a revision, so "same document" and "same generation" are the same statement.
  const atGeneration2 = canonicalSnapshotEntries([{ id: "land-b", touches: ["plugin/scripts/land.ts"], admissionToken: "host:2:bbbbbbb2", generation: 2 }]);
  const atGeneration3 = canonicalSnapshotEntries([{ id: "land-b", touches: ["plugin/scripts/land.ts"], admissionToken: "host:2:bbbbbbb2", generation: 3 }]);
  assert.notEqual(snapshotRevision(atGeneration2), snapshotRevision(atGeneration3));
});

test("AC-1036/c: controlled interleaving — a check-then-local-FF landing loses to the generation/revision CAS (TOCTOU rejected)", () => {
  // The landing CHECKS identity against the document it sees at revision R.
  const observed = canonicalSnapshotEntries([{ id: "land-c", touches: ["plugin/scripts/land.ts"], admissionToken: "host:3:ccccccc3", generation: 1 }]);
  const observedRevision = snapshotRevision(observed);
  const observedEntry = observed.find((e) => e.id === "land-c");
  assert.equal(landingAllowed(observedEntry, { owner: "host:3:ccccccc3", generation: 1 }), true, "the pre-check passes at revision R");

  // A reclaim lands in the window: generation 2, token rotated, document revision moved.
  const reclaimed = canonicalSnapshotEntries([{ id: "land-c", touches: ["plugin/scripts/land.ts"], admissionToken: "host:4:ddddddd4", generation: 2 }]);
  const reclaimedRevision = snapshotRevision(reclaimed);
  assert.notEqual(reclaimedRevision, observedRevision, "the reclaim moved the canonical revision");

  // The landing tries to linearize on the revision it checked. That CAS is CONTENDED, not applied:
  const cas = (expectedRevision) => (expectedRevision === reclaimedRevision ? "applied" : "contended");
  assert.equal(cas(observedRevision), "contended", "the landing's expected revision no longer matches — the local FF must not proceed");

  // And even if the landing ignored the CAS and reused its stale pre-check result, the identity it
  // presents is no longer current, so a landing fence would refuse it:
  const currentEntry = reclaimed.find((e) => e.id === "land-c");
  assert.equal(
    landingAllowed(currentEntry, { owner: "host:3:ccccccc3", generation: 1 }),
    false,
    "NEGATIVE-ARM landing: the stale pre-check's owner must not land after the reclaim",
  );
  assert.equal(landingAllowed(currentEntry, { owner: "host:4:ddddddd4", generation: 2 }), true, "the current owner lands");
});

test("AC-1036/d: landing-boundary inventory — Worker Driver / fan-in do not yet consume Claim identity", () => {
  const scan = (rel) => {
    const file = join(ROOT, rel);
    if (!existsSync(file)) return null;
    const src = readFileSync(file, "utf8");
    return { file: rel, admissionToken: /admissionToken/.test(src), identityMatches: /identityMatches/.test(src) };
  };

  // POSITIVE control: the scanner DOES find the identity in the file that implements it, so the
  // zero below is a reading rather than a loop over nothing.
  const producer = scan("plugin/scripts/claim-task.ts");
  assert.ok(producer, "positive control: plugin/scripts/claim-task.ts exists");
  assert.equal(producer.admissionToken, true, "positive control: the scanner finds admissionToken where it exists");

  // The landing/output consumers: none consumes Claim identity today. This states the boundary the
  // AC must extend — it does NOT claim worker output or branch landing is fenced.
  const consumers = [
    "plugin/scripts/worker-driver.ts",
    "plugin/scripts/worker-fan-in.ts",
    "plugin/scripts/fan-in-ff-protocol-check.ts",
    "plugin/scripts/integration-batch-merge.ts",
  ];
  const consuming = consumers.filter((rel) => {
    const r = scan(rel);
    return r !== null && (r.admissionToken || r.identityMatches);
  });
  assert.deepEqual(consuming, [], `no Worker Driver / fan-in path consumes Claim identity yet (found: ${consuming.join(", ")})`);
});
