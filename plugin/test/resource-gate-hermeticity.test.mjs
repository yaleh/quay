// @test-group engine
// resource-gate-hermeticity.test.mjs — the resource gate's TEST SURFACE must not be decided by the
// PRODUCTION dispatch knobs (tasks/gap-resource-gate-test-surface-env-hermeticity).
//
// SUBJECT (the M bucket this file's static attribution must carry — its subject is the gate
// MECHANISM, not the `scripts/test.sh` shell): plugin/scripts/resource-gate.sh (the thresholds),
// plugin/scripts/full-suite-runner.ts + plugin/scripts/suite-state-trigger.ts (their consumers).
//
// THE DEFECT (2026-12-11, measured — not a hypothesis): the anchor (pid 4032910) was restarted with
// `RESOURCE_GATE_CPU_LIMIT=85` as a temporary escape valve for a host PSI of 79-80 against the
// default limit 60 (recorded in `.quay/worker-dispatch.json`'s selectorReason as 「必须回退」).
// `/proc/<pid>/environ` shows it, and it propagated anchor → driver → full-suite-runner →
// `scripts/test.sh` → EVERY test child. `resource-gate.sh:126` reads
// `CPU_LIMIT="${RESOURCE_GATE_CPU_LIMIT:-60}"`, so 14 baseline reds were not test defects at all:
// 84.77 < 85 read GO, 70 < 85 read GO, and the report's `[limit 60]` byte-compare read
// `[limit 85]`. A production dispatch decision had silently re-anchored the band the tests assert.
//
// THE FIX IS TWO BOUNDARIES, and this file pins both (the AC/DoD live in the task body):
//   AC1 — `runGate()` (helpers/resource-gate-harness.mjs) CLEARS the five production knobs unless a
//         test names one explicitly.
//   AC2 — `scripts/test.sh`'s `mark_nested()` (the exec-to-node boundary) UNSETS the same five, so a
//         child `node --test` inherits none of them — while the OUTER invocation's own
//         `resource_gate_check()` (which runs BEFORE mark_nested) still reads the ambient value.
//
// ⛔ 硬规则 3b: the clearing table is asserted THREE ways — behaviourally (ambient vs explicit), by
// derivation from `resource-gate.sh` itself (a hand-copied list drifts), and twice at the shell
// boundary (the unset statement is READ OUT of scripts/test.sh and executed, never re-typed here).

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";

import { GATE, PRODUCTION_GATE_KNOBS, TEST_SH, runGate } from "./helpers/resource-gate-harness.mjs";

/** The seams every arm below pins, so the verdict is a function of the knobs — never of the host.
 *  CPU/MEM/LOAD are the deterministic readings `runGate` already documents; the own-cgroup reading
 *  is pinned to its BUSY fixture by runGate's own default (an idle dev box would otherwise take the
 *  own-cgroup-idle GO branch). */
const PINNED_SEAMS = Object.freeze({
  RESOURCE_GATE_TEST_CPU_AVG10: "10",
  RESOURCE_GATE_TEST_MEM_AVAIL_MB: "4000",
});

/** Hostile ambient values — each one flips a DIFFERENT default band, so an un-cleared knob cannot
 *  hide behind a sibling that happens to agree. */
const HOSTILE_AMBIENT = Object.freeze({
  RESOURCE_GATE_CPU_LIMIT: "85",
  RESOURCE_GATE_MEM_LIMIT_MB: "4000",
  RESOURCE_GATE_LOAD_OVER_FACTOR: "999",
  RESOURCE_GATE_WORKTREE_LOAD_MIN: "999",
  RESOURCE_GATE_WORKTREE_PRIORITY_CEILING: "1",
});

/** The gate's `[limit …]` tokens — the bands it DECIDED WITH, in order. Compared instead of the
 *  whole report because the report also carries genuinely volatile readings (run queue, node proc
 *  counts) that are not the object of this test. */
function limitBands(stdout) {
  return stdout.match(/\[limit [^\]]*\]/g) ?? [];
}

/** Run `fn` with `process.env` carrying the given ambient knobs, restoring every touched key. */
function withAmbient(knobs, fn) {
  const saved = new Map();
  for (const [k, v] of Object.entries(knobs)) {
    saved.set(k, process.env[k]);
    process.env[k] = v;
  }
  try {
    return fn();
  } finally {
    for (const [k, v] of saved) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

/** `mark_nested()`'s body, read OUT of the real script (⛔ never re-typed — a copy here would be a
 *  second source of truth that can drift away from the one the suite actually executes). */
function markNestedBody() {
  const src = fs.readFileSync(TEST_SH, "utf8");
  const m = src.match(/\nmark_nested\(\) \{\n([\s\S]*?)\n\}\n/);
  assert.ok(m, "scripts/test.sh must still define mark_nested() — the exec-to-node boundary this test pins");
  return m[1];
}

/** The `unset <the five production knobs>` STATEMENT as written in mark_nested. */
function markNestedUnsetStatement() {
  const m = markNestedBody().match(/(unset[ \t]+RESOURCE_GATE_[A-Z0-9_ \t]*)/);
  assert.ok(
    m,
    "mark_nested() must unset the five PRODUCTION gate knobs — without it every child `node --test` inherits the driver's ambient value and 14 baseline reds come back",
  );
  return m[1].trim().replace(/[ \t]+/g, " ");
}

// ── AC1 — runGate clears the production knobs ────────────────────────────────────────────────────
test("AC1 — runGate is hermetic: an ambient RESOURCE_GATE_CPU_LIMIT=85 must not re-anchor the band", () => {
  const armed = withAmbient({ RESOURCE_GATE_CPU_LIMIT: "85" }, () =>
    runGate({ ...PINNED_SEAMS }, ["--for", "full-suite"]),
  );
  assert.equal(armed.status, 0, `cpu avg10=10 < 60 ⇒ GO (exit 0); got ${armed.status}\n${armed.stdout}`);
  assert.match(armed.stdout, /\[limit 60\]/, "the gate must decide with its DEFAULT band, not the ambient mitigation");
  assert.doesNotMatch(armed.stdout, /\[limit 85\]/, "the ambient RESOURCE_GATE_CPU_LIMIT=85 leaked into the gate's band");
});

test("AC1 control — the clearing table is not a dead path: an EXPLICIT override still reaches the gate", () => {
  // The mutation direction the AC1 arm above cannot see on its own: if `runGate` stopped forwarding
  // overrides (or the gate stopped reading the knob), the arm above would pass VACUOUSLY — both
  // readings would be 60 and nothing would be pinned. This arm makes the value observable in BOTH
  // directions: the same knob, named explicitly, MUST read 85.
  const explicit = runGate({ ...PINNED_SEAMS, RESOURCE_GATE_CPU_LIMIT: "85" }, ["--for", "full-suite"]);
  assert.equal(explicit.status, 0, `cpu avg10=10 < 85 ⇒ GO; got ${explicit.status}\n${explicit.stdout}`);
  assert.match(explicit.stdout, /\[limit 85\]/, "an explicitly named override must reach the gate (otherwise AC1's arm is vacuous)");
});

test("AC1 — the cleared set is DERIVED from resource-gate.sh, not hand-copied", () => {
  // Every `NAME="${RESOURCE_GATE_NAME:-<digits>}"` in the product is a production threshold the
  // test surface must be hermetic against. Reading it out of the product means adding a sixth knob
  // (or removing one) REDS this test until the table is updated — a hand-maintained list would just
  // silently fall behind (硬规则 5b: the defect is the class, not the one instance).
  const src = fs.readFileSync(GATE, "utf8");
  const derived = [...src.matchAll(/^[A-Z_]+="\$\{(RESOURCE_GATE_[A-Z0-9_]+):-\d+\}"/gm)].map((m) => m[1]);
  assert.ok(derived.length >= 5, `expected the gate to declare its production knobs; parsed ${JSON.stringify(derived)}`);
  assert.deepEqual(
    [...PRODUCTION_GATE_KNOBS].sort(),
    [...new Set(derived)].sort(),
    "PRODUCTION_GATE_KNOBS must equal the knobs resource-gate.sh actually reads",
  );
});

test("AC1 — ALL FIVE ambient knobs together change no `[limit …]` band (an un-cleared one cannot hide)", () => {
  // One run with every hostile value set at once: any single un-cleared knob changes at least one
  // band relative to the clean baseline, so this is a per-knob assertion at a fifth of the cost.
  const clean = runGate({ ...PINNED_SEAMS }, ["--for", "full-suite"]);
  const polluted = withAmbient(HOSTILE_AMBIENT, () => runGate({ ...PINNED_SEAMS }, ["--for", "full-suite"]));
  assert.ok(limitBands(clean.stdout).length > 0, `the gate must print its bands; got:\n${clean.stdout}`);
  assert.deepEqual(
    limitBands(polluted.stdout),
    limitBands(clean.stdout),
    `an ambient production knob changed the gate's band.\nclean:\n${clean.stdout}\npolluted:\n${polluted.stdout}`,
  );
});

// ── AC2 — scripts/test.sh's exec-to-node boundary unsets the same five ────────────────────────────
test("AC2 — mark_nested() unsets exactly the five production gate knobs", () => {
  const stmt = markNestedUnsetStatement();
  const names = stmt.split(/\s+/).slice(1);
  assert.deepEqual(
    [...names].sort(),
    [...PRODUCTION_GATE_KNOBS].sort(),
    `mark_nested() must unset the same five knobs runGate clears; it unsets ${JSON.stringify(names)}`,
  );
});

test("AC2 — the boundary statement, executed, makes a child read [limit 60] (and the control reads [limit 85])", () => {
  // The statement is READ OUT of scripts/test.sh (markNestedUnsetStatement) and executed by a real
  // bash — so deleting or emptying the unset reds HERE, and a re-typed copy in this file could
  // never mask that. The gate is the child, exactly as `exec node --test` would inherit it.
  const stmt = markNestedUnsetStatement();
  const env = { ...process.env, ...PINNED_SEAMS, RESOURCE_GATE_CPU_LIMIT: "85" };
  const run = (script) =>
    spawnSync("bash", ["-c", `${script}\nbash "$1" --for full-suite`, "bash", GATE], { encoding: "utf8", env });

  const armed = run(stmt);
  assert.equal(armed.status, 0, `GO expected (avg10=10); got ${armed.status}\n${armed.stdout}\n${armed.stderr}`);
  assert.match(armed.stdout, /\[limit 60\]/, "a child of the exec-to-node boundary must read the DEFAULT band");
  assert.doesNotMatch(armed.stdout, /\[limit 85\]/);

  // Negative control: the SAME command without the statement inherits the ambient 85 ⇒ [limit 85].
  // Without this arm the assertion above would also pass if the gate simply ignored the knob.
  const control = spawnSync("bash", ["-c", `bash "$1" --for full-suite`, "bash", GATE], { encoding: "utf8", env });
  assert.match(
    control.stdout,
    /\[limit 85\]/,
    `control: an UNGUARDED child must inherit the ambient band (else the arm above proves nothing)\n${control.stdout}`,
  );
});

test("AC2 control (negative) — the OUTER invocation's own gate still reads the ambient value", () => {
  // AC2's second half: the unset lives at the exec-to-node boundary, NOT at the top of the script.
  // The outer `resource_gate_check()` (run_selected) must still see the ambient 85 — that is the
  // escape valve the 2026-12-11 mitigation was reaching for. Pinned positionally: mark_nested's
  // definition must appear AFTER resource_gate_check is invoked in run_selected.
  const src = fs.readFileSync(TEST_SH, "utf8");
  const gateCall = src.indexOf("    resource_gate_check\n");
  const nestedCall = src.indexOf("    mark_nested\n");
  assert.ok(gateCall > 0, "run_selected must still call resource_gate_check on the full-suite path");
  assert.ok(nestedCall > gateCall, "mark_nested must run AFTER the outer resource_gate_check, or the ambient escape valve stops working");
});
