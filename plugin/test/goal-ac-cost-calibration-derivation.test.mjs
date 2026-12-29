// @test-group engine
// goal-ac-cost-calibration-derivation.test.mjs — the carrier's DERIVATION VERSION, and the pairing
// between the kill predicate's SEMANTICS and that version.
//
// THE DEFECT THIS FILE PINS (gap-ac1087-carrier-derivation-version-invalidation). The carrier
// `.quay/goal-ac-cost-calibration.json` is RESUME-ONLY derived state: `openAcCostCalibration`
// continues from `ledgerBytesScanned` and, by design, never re-folds a byte it has already folded.
// `killCount` is MONOTONE. So when `isGoalAcCostKill` was corrected (substring → cause-first +
// head-anchored, gap-meta-applygoaleventtocalibration), every WRONG kill the old predicate had
// already folded was permanently stuck in the carrier. Measured on this repo 2026-12-30:
//   · AC-1112 `{maxDurationMs: 1.204442, killCount: 6}` — a kill at a 60000ms bound, from a
//     capability REFUSAL whose artifact name merely contains `timeoutms`;
//   · AC-927  `{maxDurationMs: 2054.5, killCount: 52}` — same false cause.
// The predicate was already fixed and the criterion was STILL red. A fixed instrument that cannot
// retract its predecessor's readings is not fixed ⇒ the derived state needs to say which FOLD wrote
// it, and a mismatch must force a rebuild from byte 0.
//
// THE ARMS (each falsifiable on its own; ⛔ none of them is "I ran it and it was green"):
//   AC3  invalidation — a carrier whose `derivation` is stale (or absent: the version-less legacy
//        carrier) carrying a FALSE kill ⇒ after `openAcCostCalibration` the false kill is GONE, the
//        real duration SURVIVES, and `producedBy` flips to `goal-store:ledger-rebuild`.
//        ⛔ Its NEGATIVE CONTROL is the arm below it: the exact same bytes at the CURRENT derivation
//        are NOT retracted (that is *why* the version field has to exist, and it is measured, not
//        asserted).
//   AC4  resume — a carrier at the current derivation + ONE appended goal row ⇒ exactly ONE new
//        entry, and an already-folded kill is NOT counted twice. A full re-scan would double it.
//   AC5  predicate↔version pairing — the predicate's decision vectors and their digest are REGISTERED
//        per derivation version. Change the semantics without bumping ⇒ this file is red; bump
//        without registering ⇒ red as well.

import { test, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  GOAL_AC_COST_CALIBRATION_DERIVATION_VERSION,
  acCostCalibrationPathFor,
  isGoalAcCostKill,
  openAcCostCalibration,
  readAcCostCalibrationState,
  writeAcCostCalibration,
} from "../../packages/quay/src/core/goal-ac-cost-calibration.ts";
import { GOAL_AC_COST_CALIBRATION_SCHEMA } from "../../packages/quay/src/core/goal-store-types.ts";

const tmpDirs = [];
const mkTmp = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "goal-ac-cost-derivation-"));
  tmpDirs.push(d);
  return d;
};
after(() => {
  for (const d of tmpDirs) fs.rmSync(d, { recursive: true, force: true });
});

const WRITTEN_AT = "2026-12-29T22:51:39.988Z";

/** The REAL legacy false-kill reason, verbatim from the production carrier (AC-1112). Its only kill
 *  token is the artifact NAME `goal-ac-timeoutms-admission.test.mjs` — the substring predicate
 *  `/timeout|SIGKILL|spawn/i` folded it as a gate-bound kill; the current predicate must not. */
const LEGACY_FALSE_KILL_REASON =
  "criterion-capability-unevaluable: criterion refused BEFORE execution — it is not a reading. " +
  "uncertifiable-executed-artifact: plugin/test/goal-ac-timeoutms-admission.test.mjs (does not resolve from this checkout)";

/** One fixture goal record. `timeoutMs: null` ⇒ the field is ABSENT, never written as `null`. */
const writeAc = (root, id, { timeoutMs = null } = {}) => {
  const fm = ["---", `id: ${id}`, "status: achieved", "kind: criterion", "goal: GOAL-9002"];
  if (timeoutMs !== null) fm.push(`timeoutMs: ${timeoutMs}`);
  fm.push("---", "", "## Criterion", "", "fixture record for the derivation-version arms", "");
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  fs.writeFileSync(path.join(root, "goals", `${id}-fixture-record.md`), fm.join("\n"));
};

const LEDGER = path.join(".quay", "gate-events.jsonl");

let seq = 0;
const goalRow = ({ id, verdict, reason, durationMs }) => {
  seq += 1;
  const payload = { reason };
  if (durationMs !== undefined) payload.durationMs = durationMs;
  return {
    id: `evt-${seq}`,
    item_id: id,
    pipeline_id: id,
    gate: "goal",
    actor: "goal-cli",
    verdict,
    timestamp: new Date(Date.UTC(2026, 0, 1, 0, 0, 0) + seq * 1000).toISOString(),
    payload,
  };
};
const appendRows = (root, rows) => {
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.appendFileSync(path.join(root, LEDGER), rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
};
const ledgerSize = (root) => fs.statSync(path.join(root, LEDGER)).size;
const carrierFile = (root) => acCostCalibrationPathFor(path.join(root, "goals"));
const readCarrierJson = (root) => JSON.parse(fs.readFileSync(carrierFile(root), "utf8"));

/** The production fold entry point, with the production declaration lookup shape. The fixture record
 *  declares no `timeoutMs`, so a real lookup would answer `null` for it as well. */
const fold = (root, declared = () => null) =>
  openAcCostCalibration(path.join(root, "goals"), { declaredTimeoutMsFor: declared });

/** The entry the LEGACY fold wrote for AC-1112 — copied from the production carrier, not invented:
 *  a 1.2ms "kill" at a 60000ms bound, i.e. arithmetically impossible, which is the whole point. */
const legacyFalseKillEntry = {
  maxDurationMs: 1.2044420000001992,
  durationSamples: 1,
  killCount: 6,
  lastKillReason: LEGACY_FALSE_KILL_REASON.slice(0, 160),
  lastKillAt: WRITTEN_AT,
  declaredTimeoutMsAtKill: null,
  updatedAt: WRITTEN_AT,
};

/** Write a carrier EXACTLY as a past production path left it — including a derivation that is not
 *  the current one. Hand-writing is deliberate: `writeAcCostCalibration` stamps the CURRENT version
 *  (that is the single-entry property arm ⑤ below pins), so a legacy carrier cannot be produced
 *  through the code path any more, and reproducing one is the only way to test the invalidation. */
const writeLegacyCarrier = (root, derivation, entry = legacyFalseKillEntry) => {
  const file = carrierFile(root);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    `${JSON.stringify(
      {
        schema: GOAL_AC_COST_CALIBRATION_SCHEMA,
        derivation,
        producedBy: "goal-store:append-hook",
        ledgerBytesScanned: ledgerSize(root),
        skippedLines: 0,
        updatedAt: WRITTEN_AT,
        acs: { "AC-1112": { ...entry } },
      },
      null,
      2,
    )}\n`,
  );
  return file;
};

// ── AC3: the invalidation arm (positive) ─────────────────────────────────────────────────────────
for (const derivation of [null, GOAL_AC_COST_CALIBRATION_DERIVATION_VERSION - 1]) {
  const label = derivation === null ? "no stamp at all (version-less legacy carrier)" : `derivation=${derivation} (< current)`;
  test(`AC3 — a stale derivation (${label}) RETRACTS the false kill and keeps the real duration`, () => {
    const root = mkTmp();
    writeAc(root, "AC-1112");
    appendRows(root, [
      goalRow({ id: "AC-1112", verdict: "not-evaluated", reason: LEGACY_FALSE_KILL_REASON, durationMs: 1.2044420000001992 }),
    ]);
    writeLegacyCarrier(root, derivation);

    // ⛔ The arm is only meaningful if it starts from a false kill that is really there.
    const before = readCarrierJson(root);
    assert.ok(before.acs["AC-1112"].killCount > 0, `precondition: the legacy carrier must carry the false kill, got ${before.acs["AC-1112"].killCount}`);
    assert.equal(readAcCostCalibrationState(path.join(root, "goals")).state, "ok", "precondition: a stale carrier is still a USABLE carrier (not a foreign schema)");

    const cal = fold(root);

    assert.equal(cal.acs["AC-1112"].killCount, 0, "the false kill must be gone — a corrected predicate has to be able to retract its predecessor's monotone reading");
    assert.equal(cal.acs["AC-1112"].maxDurationMs, 1.2044420000001992, "⛔ the real duration reading must SURVIVE the rebuild (this is a re-fold, not a wipe)");
    assert.equal(cal.derivation, GOAL_AC_COST_CALIBRATION_DERIVATION_VERSION, "the rebuilt carrier must carry the CURRENT derivation");
    assert.equal(cal.producedBy, "goal-store:ledger-rebuild", "a rebuild must be attributable as one");
    assert.equal(cal.ledgerBytesScanned, ledgerSize(root), "the rebuild must have folded the whole ledger");

    // …and it is the carrier ON DISK, not just the returned object.
    const after = readCarrierJson(root);
    assert.equal(after.acs["AC-1112"].killCount, 0);
    assert.equal(after.derivation, GOAL_AC_COST_CALIBRATION_DERIVATION_VERSION);
    assert.equal(after.producedBy, "goal-store:ledger-rebuild");
  });
}

// ── AC3's NEGATIVE CONTROL: without the version, the false kill is permanent ─────────────────────
test("AC3 negative control — the SAME bytes at the CURRENT derivation are NOT retracted (resume-only is why the version must exist)", () => {
  const root = mkTmp();
  writeAc(root, "AC-1112");
  appendRows(root, [
    goalRow({ id: "AC-1112", verdict: "not-evaluated", reason: LEGACY_FALSE_KILL_REASON, durationMs: 1.2044420000001992 }),
  ]);
  writeLegacyCarrier(root, GOAL_AC_COST_CALIBRATION_DERIVATION_VERSION);

  const cal = fold(root);

  assert.equal(cal.acs["AC-1112"].killCount, 6, "at the current derivation the fold resumes and the (already folded) false kill stays — this is measured, not asserted as a wish");
  assert.equal(cal.producedBy, "goal-store:append-hook", "no rebuild happened, so the provenance is unchanged");
});

// ── AC4: the resume arm (negative — the increment must not degenerate into a full re-scan) ───────
test("AC4 — a current carrier resumes: exactly ONE new entry, and no already-folded kill is counted twice", () => {
  const root = mkTmp();
  writeAc(root, "AC-9001");
  writeAc(root, "AC-9002");
  const KILL = "gate spawn error: spawn timeout after 75000ms (SIGKILL)";
  appendRows(root, [goalRow({ id: "AC-9001", verdict: "not-evaluated", reason: KILL, durationMs: 75013 })]);

  // The carrier production would have on disk after that first fold.
  const first = fold(root);
  assert.equal(first.acs["AC-9001"].killCount, 1, "precondition: the real kill is folded once");
  const keysBefore = Object.keys(first.acs).length;
  assert.equal(keysBefore, 1);

  appendRows(root, [goalRow({ id: "AC-9002", verdict: "pass", reason: "acceptance passed (exit 0)", durationMs: 12.5 })]);
  const sizeAfter = ledgerSize(root);

  const cal = fold(root);

  assert.equal(Object.keys(cal.acs).length, keysBefore + 1, "exactly one new id — not zero (the row was skipped) and not more");
  assert.ok(cal.acs["AC-9002"], "the appended row's id must be present");
  assert.equal(cal.acs["AC-9002"].maxDurationMs, 12.5);
  assert.equal(cal.ledgerBytesScanned, sizeAfter, "the resume point must equal the ledger's current size");
  // ⛔ THE FALSIFIER for "incremental silently became a full re-scan": a rebuild from byte 0 would
  // fold the kill row a SECOND time (killCount is non-idempotent) — the exact failure the existing
  // decay arm caught once already (killCount 1 → 2).
  assert.equal(cal.acs["AC-9001"].killCount, 1, "a resume must not re-fold folded bytes — killCount doubling means the O(1) increment degraded into a full re-scan");
});

// ── the stamp has ONE entry point ───────────────────────────────────────────────────────────────
test("writeAcCostCalibration is the single derivation stamp — an older value on the object is overwritten", () => {
  const root = mkTmp();
  writeAc(root, "AC-9003");
  const cal = {
    schema: GOAL_AC_COST_CALIBRATION_SCHEMA,
    derivation: null,
    producedBy: "goal-store:append-hook",
    ledgerBytesScanned: 0,
    skippedLines: 0,
    updatedAt: WRITTEN_AT,
    acs: {},
  };
  writeAcCostCalibration(path.join(root, "goals"), cal);
  assert.equal(readCarrierJson(root).derivation, GOAL_AC_COST_CALIBRATION_DERIVATION_VERSION);
  const st = readAcCostCalibrationState(path.join(root, "goals"));
  assert.equal(st.state, "ok");
  assert.equal(st.carrier.derivation, GOAL_AC_COST_CALIBRATION_DERIVATION_VERSION);
});

// ── AC5: the predicate's semantics are REGISTERED per derivation version ────────────────────────
//
// An AC5 red arm is produced by reverting `isGoalAcCostKill` to the substring semantics
// `/timeout|SIGKILL|spawn/i` WITHOUT bumping `GOAL_AC_COST_CALIBRATION_DERIVATION_VERSION`:
// `refusal-naming-an-artifact-with-timeoutms` and `head-acceptance-timed-out` flip, so both the
// named assertions and the digest below fail. Bumping the version without registering the new
// vectors fails too (`no registry entry for derivation N`).

const vectors = [
  {
    name: "cause:timeout",
    expected: true,
    row: { verdict: "not-evaluated", payload: { cause: "timeout", reason: "nothing informative here" } },
  },
  {
    name: "cause:spawn",
    expected: true,
    row: { verdict: "not-evaluated", payload: { cause: "spawn", reason: "nothing informative here" } },
  },
  {
    name: "cause:capability-with-a-kill-token-in-its-reason",
    expected: false,
    row: { verdict: "not-evaluated", payload: { cause: "capability", reason: "criterion-capability-unevaluable: SIGKILL timeout spawn" } },
  },
  {
    name: "head-acceptance-timed-out",
    expected: true,
    row: { verdict: "not-evaluated", payload: { reason: "acceptance timed out after 60000ms (killed) — partial output" } },
  },
  {
    name: "head-not-evaluated-timeout",
    expected: true,
    row: { verdict: "not-evaluated", payload: { reason: "not-evaluated (timeout): acceptance timed out after 60000ms (killed)" } },
  },
  {
    name: "head-not-evaluated-spawn",
    expected: true,
    row: { verdict: "not-evaluated", payload: { reason: "not-evaluated (spawn): acceptance failed (exit null, signal SIGKILL)" } },
  },
  {
    name: "head-gate-spawn-error-legacy-shape",
    expected: true,
    row: { verdict: "not-evaluated", payload: { reason: "gate spawn error: spawn timeout after 75000ms (SIGKILL)" } },
  },
  {
    name: "refusal-naming-an-artifact-with-timeoutms",
    expected: false,
    row: { verdict: "not-evaluated", payload: { reason: LEGACY_FALSE_KILL_REASON } },
  },
  {
    name: "kill-token-only-in-the-middle-of-prose",
    expected: false,
    row: { verdict: "not-evaluated", payload: { reason: "criterion-capability-unevaluable: the subprocess timed out? SIGKILL was not observed" } },
  },
  {
    name: "verdict-achieved-is-never-a-kill",
    expected: false,
    row: { verdict: "achieved", payload: { reason: "gate spawn error: spawn timeout after 75000ms (SIGKILL)" } },
  },
  {
    name: "cause:unparsable-is-not-a-kill",
    expected: false,
    row: { verdict: "not-evaluated", payload: { cause: "unparsable", reason: "spawn timeout SIGKILL" } },
  },
  {
    name: "no-payload-at-all",
    expected: false,
    row: { verdict: "not-evaluated" },
  },
];

const outcomeOf = (row) => isGoalAcCostKill({ id: "AC-0000", timestamp: WRITTEN_AT, actor: "fixture", ...row });

/** ONE registry entry per derivation version, each a LITERAL (⛔ never derived from the predicate it
 *  is meant to judge — a digest computed from the thing under test is an identity, not a measurement). */
const REGISTERED_DERIVATIONS = {
  1: {
    note: "cause-first (payload.cause) + head-anchored reason fallback — gap-meta-applygoaleventtocalibration",
    outcomes: {
      "cause:timeout": true,
      "cause:spawn": true,
      "cause:capability-with-a-kill-token-in-its-reason": false,
      "head-acceptance-timed-out": true,
      "head-not-evaluated-timeout": true,
      "head-not-evaluated-spawn": true,
      "head-gate-spawn-error-legacy-shape": true,
      "refusal-naming-an-artifact-with-timeoutms": false,
      "kill-token-only-in-the-middle-of-prose": false,
      "verdict-achieved-is-never-a-kill": false,
      "cause:unparsable-is-not-a-kill": false,
      "no-payload-at-all": false,
    },
    // sha256 over `name=outcome` lines, sorted by name — the one value that moves if ANY vector moves.
    digest: "eb25a929a49a525fcd7577b68f2af47115adcf60755262179987e718e8630a68",
  },
};

test("AC5 — the kill predicate's semantics match the registry entry for the CURRENT derivation version", () => {
  const v = GOAL_AC_COST_CALIBRATION_DERIVATION_VERSION;
  const registered = REGISTERED_DERIVATIONS[v];
  assert.ok(
    registered,
    `no registry entry for derivation ${v} — bumping GOAL_AC_COST_CALIBRATION_DERIVATION_VERSION means REGISTERING its predicate's decision vectors here (otherwise the bump cannot be told apart from a silent semantics change)`,
  );

  // 1. The vector SET is part of the contract: deleting an inconvenient vector must be red too.
  assert.deepEqual(
    vectors.map((x) => x.name),
    Object.keys(registered.outcomes),
    "the registered vector set must match the vectors this test actually runs",
  );

  // 2. Named, per-vector assertions — the failure text AC5 asks for.
  for (const x of vectors) {
    assert.equal(
      outcomeOf(x.row),
      x.expected,
      `vector "${x.name}": the predicate answered the wrong way (registered for derivation ${v}: ${registered.outcomes[x.name]})`,
    );
    assert.equal(
      registered.outcomes[x.name],
      x.expected,
      `vector "${x.name}": the REGISTRY disagrees with the arm's own expectation`,
    );
  }

  // 3. The digest — one comparison that catches any outcome this list did not name individually.
  const digest = crypto
    .createHash("sha256")
    .update(vectors.map((x) => `${x.name}=${outcomeOf(x.row)}`).sort().join("\n"))
    .digest("hex");
  assert.equal(
    digest,
    registered.digest,
    `the predicate's decision digest moved without a derivation bump — if the semantics changed on purpose, bump GOAL_AC_COST_CALIBRATION_DERIVATION_VERSION and register derivation ${v + 1}; computed digest: ${digest}`,
  );
});
