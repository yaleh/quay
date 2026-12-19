#!/usr/bin/env node
// ready-pool-apply-overhead-ab.test.mjs — focused checks for AC-995's parity verdict
// (tasks/gap-goal-ready-pool-parity-requires-all-eight-keys).
//
// WHAT THIS PINS, AND WHY IT IS NOT THE A/B PRODUCER
// --------------------------------------------------
// `ready-pool-apply-overhead-ab.mjs` runs a real 3,582-task sandbox twice and takes minutes; it is the
// carrier producer, not a unit. This file exercises the JUDGMENT the producer applies to that carrier
// — the ready-pool parity verdict — with small fixtures, so the exact-eight-key contract can be
// checked on every scoped run.
//
// The defect being fixed: the producer used to own a free `PARITY_KEYS` list and compared values as
// `json[key] ?? null`. Six or seven compared keys therefore passed, and a surface that STOPPED
// emitting a decision field was indistinguishable from one that emitted `null` — "省掉的只是等待，
// 不是判定" could be true of the other side of the comparison while the reading still said parity.
//
// The verdict now lives in plugin/scripts/ready-pool-check.ts (`compareReadyPoolParity`). The gate is
// `keys_compared === 8` exactly; `missing_keys` only REPORTS what was omitted, deliberately not
// gating a second time, so weakening the count to `>=6` is visible to the assertions below.

import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  PARITY_DECISION_KEYS,
  PARITY_REQUIRED_KEY_COUNT,
  compareReadyPoolParity,
  parityCountIsExact,
} from "../scripts/ready-pool-check.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CHECKER = path.join(__dirname, "..", "scripts", "ready-pool-check.ts");

// Sorted so the assertion is order-independent (the checker reports canonical order).
const EXPECTED_KEYS = [
  "criterion_met",
  "deficit",
  "dispatchable_disjoint",
  "excluded",
  "floor",
  "landing_blocked",
  "pool",
  "promotions",
];

/** A detector-shaped decision surface. Non-decision fields are included on purpose: a real
 *  `ready-pool-check --json` payload carries many of them, and they must not count as "extra". */
function surface(overrides = {}) {
  return {
    pool: 7,
    floor: 20,
    deficit: 13,
    dispatchable_disjoint: 4,
    criterion_met: true,
    landing_blocked: { reason: null },
    excluded: { fixture: 1 },
    promotions: [],
    applied_promotions: [],
    sync: { short_circuited: true },
    ...overrides,
  };
}

/** Run the real checker CLI against a fixture file — the exit code is the contract, not a mocked
 *  return value (the meter is runnable). */
function runCheckerFixture(fixture) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rp-parity-"));
  try {
    const file = path.join(dir, "fixture.json");
    fs.writeFileSync(file, JSON.stringify(fixture));
    const res = spawnSync(
      process.execPath,
      ["--no-warnings", "--experimental-strip-types", CHECKER, "--parity-check", file],
      { encoding: "utf8" },
    );
    let json = null;
    try { json = JSON.parse(res.stdout); } catch { /* callers assert on stdout when they need it */ }
    return { status: res.status, json, stdout: res.stdout || "", stderr: res.stderr || "" };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("AC1/AC3: exactly the eight decision keys are compared, with a machine-readable result", () => {
  assert.equal(PARITY_REQUIRED_KEY_COUNT, 8, "the required compared-key count must be eight");
  assert.deepEqual([...PARITY_DECISION_KEYS].sort(), EXPECTED_KEYS, "the compared set must be exactly the eight named keys");

  const result = compareReadyPoolParity(surface(), surface());
  assert.equal(result.ok, true, `positive fixture must pass: ${JSON.stringify(result)}`);
  assert.equal(result.keys_compared, 8);
  assert.equal(result.mismatches, 0);
  assert.deepEqual([...result.compared_keys].sort(), EXPECTED_KEYS);
  assert.deepEqual(result.missing_keys, []);
  assert.deepEqual(result.extra_keys, []);
  assert.deepEqual(result.duplicate_keys, []);
  for (const key of EXPECTED_KEYS) {
    assert.equal(result.keys[key].equal, true, `${key} must compare equal`);
  }

  // The serialized form is what a carrier/goal criterion reads.
  const decoded = JSON.parse(JSON.stringify(result));
  assert.equal(decoded.keys_compared, 8);
  assert.equal(decoded.mismatches, 0);
  assert.deepEqual([...decoded.compared_keys].sort(), EXPECTED_KEYS);
});

test("AC1: a positive fixture exits 0 through the parity checker CLI", () => {
  const res = runCheckerFixture({ before: surface(), after: surface() });
  assert.equal(res.status, 0, `expected exit 0, got ${res.status}: ${res.stderr}`);
  assert.ok(res.json, `stdout must be machine-readable JSON: ${res.stdout.slice(0, 300)}`);
  assert.equal(res.json.ok, true);
  assert.equal(res.json.keys_compared, 8);
  assert.deepEqual([...res.json.compared_keys].sort(), EXPECTED_KEYS);
});

test("AC2/AC4: a seven-key comparison is rejected and names the omitted key", () => {
  const omitted = "excluded";
  const requested = PARITY_DECISION_KEYS.filter((key) => key !== omitted);

  const result = compareReadyPoolParity(surface(), surface(), requested);
  assert.equal(result.ok, false, "six or seven compared keys can never pass");
  assert.equal(result.keys_compared, 7);
  assert.deepEqual(result.missing_keys, [omitted]);

  const res = runCheckerFixture({ before: surface(), after: surface(), requested_keys: requested });
  assert.notEqual(res.status, 0, "the checker CLI must exit nonzero for the seven-key control");
  assert.ok(
    res.json && res.json.missing_keys.includes(omitted),
    `the CLI result must identify ${omitted}: ${res.stdout.slice(0, 400)}`,
  );
});

test("AC4: the count gate is exact — a weakened `>=6` threshold is detectable here", () => {
  assert.equal(parityCountIsExact(8), true);
  assert.equal(parityCountIsExact(7), false);
  assert.equal(parityCountIsExact(6), false);
  // Mutation: if the gate were `keysCompared >= 6`, parityCountIsExact(7) would be true and the
  // assertions above — plus AC2's rejection of the seven-key control — would fail.
});

test("negative control: removing ANY one decision key from the surface is rejected", () => {
  for (const key of EXPECTED_KEYS) {
    const after = surface();
    delete after[key];
    const result = compareReadyPoolParity(surface(), after);
    assert.equal(result.ok, false, `removing ${key} must fail parity`);
    assert.equal(result.keys_compared, 7, `removing ${key} must leave seven compared keys`);
    assert.ok(result.missing_keys.includes(key), `${key} must be identified: ${JSON.stringify(result.missing_keys)}`);
  }
});

test("negative control: an absent key is not the same as an explicit null (the old `?? null` defect)", () => {
  const before = surface({ excluded: null });
  const after = surface();
  delete after.excluded;
  const result = compareReadyPoolParity(before, after);
  assert.equal(result.ok, false);
  assert.deepEqual(result.missing_keys, ["excluded"]);
});

test("negative control: a mismatched decision value is rejected and named", () => {
  const result = compareReadyPoolParity(surface(), surface({ promotions: [{ id: "unexpected" }] }));
  assert.equal(result.ok, false);
  assert.equal(result.keys_compared, 8);
  assert.equal(result.mismatches, 1);
  assert.deepEqual(result.mismatch_keys, ["promotions"]);
});

test("negative control: extra or duplicated requested keys are not the exact eight-key set", () => {
  const extra = compareReadyPoolParity(surface(), surface(), [...PARITY_DECISION_KEYS, "sync"]);
  assert.equal(extra.ok, false);
  assert.deepEqual(extra.extra_keys, ["sync"]);

  const duplicate = compareReadyPoolParity(surface(), surface(), [...PARITY_DECISION_KEYS, "pool"]);
  assert.equal(duplicate.ok, false);
  assert.deepEqual(duplicate.duplicate_keys, ["pool"]);
  assert.equal(duplicate.keys_compared, 8, "a duplicate is an exact-once failure, not a count failure");
});
