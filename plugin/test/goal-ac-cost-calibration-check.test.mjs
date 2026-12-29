// @test-group engine
// goal-ac-cost-calibration-check.test.mjs — AC-1087's two arms, over the PERSISTED full-history
// carrier, plus the arm that makes the defect non-recurring: the DECAY arm.
//
// THE DEFECT THIS FILE PINS. AC-1087's criterion read an 8MiB ledger tail + `slice(-400)` of the
// goal events. Measured on this repo 2026-12-27: 973,651 goal events, bound-kill events at indices
// 375,530…969,668, window start 973,710 ⇒ the killed arm could not fire, and the criterion reported
// `{measured:138, calibrated:true}` exit 0 while the full ledger held FOUR violations. The pass was
// not wrong about its window; it was a pass ABOUT its window — and any violation aged out of it
// after ~400 unrelated events, i.e. it silently oscillated between "pass" and "never measured".
//
// ⇒ The reading must come from `.quay/goal-ac-cost-calibration.json`, the persisted derivation of
// the WHOLE ledger (produced in production by `openAcCostCalibration` + the sweep's append hook,
// `packages/quay/src/core/goal-store-ledger.ts`). These tests exercise the PRODUCTION producer (⛔
// not a hand-written JSON stub) and then the real CLI, so a "the checker is red/green" claim here is
// a claim about the shipped pair.
//
// THE DECAY ARM IS THE POINT (AC3): after 500 unrelated `pass` events are appended to the same
// fixture, the violation must STILL be reported. Any reimplementation that reads a tail / a window /
// "the last N events" turns green here — which is exactly the regression this file exists to stop.
// The arm also asserts the fixture's own geometry (the kill row really is outside the last 400
// lines), so the test cannot pass vacuously on a fixture where a window would have sufficed.

import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  acCostCalibrationPathFor,
  acCostProducerFailurePathFor,
  applyGoalEventToCalibration,
  isGoalAcCostKill,
  openAcCostCalibration,
  readAcCostProducerFailure,
  recordAcCostProducerFailure,
  recordAcCostEvent,
  writeAcCostCalibration,
} from "../../packages/quay/src/core/goal-ac-cost-calibration.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");
const CHECKER = path.join(REPO_ROOT, "plugin", "scripts", "goal-ac-cost-calibration-check.ts");

const tmpDirs = [];
const mkTmp = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "goal-ac-cost-calibration-"));
  tmpDirs.push(d);
  return d;
};
after(() => {
  for (const d of tmpDirs) fs.rmSync(d, { recursive: true, force: true });
});

/** A scrubbed environment: the resolved bound must be the DEFAULT one for the fixtures (arm ②'s
 *  36000ms threshold assumes it), and the re-entrancy guard must not leak in from a parent round. */
const cleanEnv = () => {
  const env = { ...process.env };
  delete env.QUAY_ACCEPTANCE_TIMEOUT_MS;
  delete env.QUAY_GOAL_ACCEPTANCE_ACTIVE;
  return env;
};

/** One fixture goal record. `timeoutMs === null` ⇒ the field is ABSENT (⛔ never `timeoutMs: null`,
 *  which would be a written-but-unreadable declaration — a different state than "none declared"). */
const writeAc = (root, id, { timeoutMs = null, extra = "" } = {}) => {
  const file = path.join(root, "goals", `${id}-fixture-record.md`);
  const fm = ["---", `id: ${id}`, `status: achieved`, `kind: criterion`, `goal: GOAL-9001`];
  if (timeoutMs !== null) fm.push(`timeoutMs: ${timeoutMs}`);
  fm.push("---", "", "## Criterion", "", "fixture record for the AC-1087 cost-calibration arms", extra, "");
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  fs.writeFileSync(file, fm.join("\n"));
  return file;
};

const LEDGER_REL = path.join(".quay", "gate-events.jsonl");

const appendRows = (root, rows) => {
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.appendFileSync(path.join(root, LEDGER_REL), rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
};

let seq = 0;
const goalRow = ({ id, verdict, reason, durationMs, cause, at }) => {
  seq += 1;
  const payload = { reason };
  if (durationMs !== undefined) payload.durationMs = durationMs;
  if (cause !== undefined) payload.cause = cause;
  return {
    id: `evt-${seq}`,
    item_id: id,
    pipeline_id: id,
    gate: "goal",
    actor: "goal-cli",
    verdict,
    timestamp: at ?? new Date(Date.UTC(2026, 0, 1, 0, 0, 0) + seq * 1000).toISOString(),
    payload,
  };
};

/** Produce the carrier the way PRODUCTION does: the same function the rotation's catch-up calls,
 *  with the same declaration lookup (records on disk → declared `timeoutMs`). */
const produceCarrier = (root) => {
  const declared = new Map();
  for (const name of fs.readdirSync(path.join(root, "goals"))) {
    if (!/^AC-[0-9].*\.md$/.test(name)) continue;
    const text = fs.readFileSync(path.join(root, "goals", name), "utf8");
    const id = (text.match(/^id:[ \t]*(AC-[0-9]+)/m) ?? [])[1];
    if (!id) continue;
    const tm = (text.match(/^timeoutMs:[ \t]*([0-9]+)/m) ?? [])[1];
    declared.set(id, tm === undefined ? null : Number(tm));
  }
  return openAcCostCalibration(path.join(root, "goals"), {
    declaredTimeoutMsFor: (id) => declared.get(id) ?? null,
  });
};

/** Run the REAL checker CLI (exit codes are the contract under test, not a library return value). */
const runChecker = (root) => {
  const r = spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", CHECKER, "--root", root, "--json"], {
    encoding: "utf8",
    env: cleanEnv(),
  });
  let json = null;
  try {
    json = JSON.parse(String(r.stdout ?? ""));
  } catch {
    json = null;
  }
  return { code: r.status, stdout: String(r.stdout ?? ""), stderr: String(r.stderr ?? ""), json };
};

/** The AC-2 fixture, in the AC's own literal shape: ONE record that declares no `timeoutMs`, ONE
 *  goal event `{gate:"goal", verdict:"not-evaluated", reason:"gate spawn error: spawn timeout after
 *  75000ms (SIGKILL)"}`. ⛔ Deliberately carries NO `durationMs`: a kill is itself a measurement (the
 *  bound terminated the run), and an AC whose kill rows predate `payload.durationMs` must not be
 *  exempted — reading only duration-bearing entries would leave the OLDEST offenders unjudged, which
 *  is this task's own defect one field down. */
const KILL_REASON = "gate spawn error: spawn timeout after 75000ms (SIGKILL)";
const makeKillFixture = ({ timeoutMs = null } = {}) => {
  const root = mkTmp();
  writeAc(root, "AC-9001", { timeoutMs });
  appendRows(root, [goalRow({ id: "AC-9001", verdict: "not-evaluated", reason: KILL_REASON })]);
  return root;
};

// ── AC2: the positive arm ─────────────────────────────────────────────────────────────────────────
test("arm ① — a killed AC that declares no timeoutMs is RED and is named", () => {
  const root = makeKillFixture();
  const carrier = produceCarrier(root);
  assert.equal(Object.keys(carrier.acs).length, 1, "the production producer must have folded the kill row");
  assert.equal(carrier.acs["AC-9001"].killCount, 1);
  assert.equal(carrier.acs["AC-9001"].maxDurationMs, null, "⛔ a kill-only row has NO duration reading (null, not 0)");
  const r = runChecker(root);
  assert.equal(r.code, 1, `expected exit 1 (violation), got ${r.code}; stderr=${r.stderr}`);
  assert.ok(r.json, "the --json reading must parse");
  assert.equal(r.json.undeclaredKill, 1);
  assert.equal(r.json.judged, 1);
  assert.equal(r.json.acRecords, 1);
  assert.match(JSON.stringify(r.json.bad), /AC-9001/);
  assert.match(JSON.stringify(r.json.bad), /declares no timeoutMs/);
});

// ── AC3: the DECAY arm — the whole reason the carrier exists ─────────────────────────────────────
test("decay arm — 500 unrelated pass events later the violation is STILL red (no window decay)", () => {
  const root = makeKillFixture();
  produceCarrier(root);
  const before = runChecker(root);
  assert.equal(before.code, 1, "precondition: the fixture is red before the unrelated flood");

  // 500 unrelated goal `pass` events — the same shape a busy store keeps appending.
  const flood = [];
  for (let i = 0; i < 500; i++) {
    flood.push(goalRow({ id: `AC-${9100 + (i % 7)}`, verdict: "pass", reason: "acceptance passed (exit 0)", durationMs: 12.5 + i }));
  }
  appendRows(root, flood);
  // A real round's catch-up (incremental from the carrier's resume point) + hook on later appends.
  produceCarrier(root);

  // The fixture's OWN geometry: a 400-row tail would no longer contain the kill row at all. Without
  // this assertion the test could pass on a fixture where a bounded window happened to suffice.
  const ledgerLines = fs.readFileSync(path.join(root, LEDGER_REL), "utf8").split("\n").filter(Boolean);
  const tail400 = ledgerLines.slice(-400);
  assert.equal(tail400.length, 400);
  assert.ok(
    !tail400.some((l) => l.includes(KILL_REASON)),
    "fixture geometry: the kill row must be OUTSIDE the last 400 ledger lines (otherwise this arm proves nothing)",
  );

  const afterFlood = runChecker(root);
  assert.equal(afterFlood.code, 1, `the violation must survive 500 unrelated pass events, got exit ${afterFlood.code}`);
  assert.match(JSON.stringify(afterFlood.json.bad), /AC-9001/);
  // And the carrier did advance — the arm is not passing because the producer stopped reading.
  const carrier = JSON.parse(fs.readFileSync(acCostCalibrationPathFor(path.join(root, "goals")), "utf8"));
  assert.ok(carrier.ledgerBytesScanned > 0);
  assert.equal(carrier.acs["AC-9001"].killCount, 1);
});

// ── the append hook must agree with the rebuild (one reader, two producers) ──────────────────────
test("append hook — the O(1) producer folds the same row to the same verdict as the rebuild", () => {
  const root = mkTmp();
  writeAc(root, "AC-9002");
  // Cold carrier first (as a round's catch-up would build it), THEN the row the sweep appends.
  const cal = produceCarrier(root);
  const row = goalRow({ id: "AC-9002", verdict: "not-evaluated", reason: KILL_REASON, durationMs: 80001 });
  appendRows(root, [row]);
  recordAcCostEvent(path.join(root, "goals"), cal, { id: row.pipeline_id, timestamp: row.timestamp, verdict: row.verdict, actor: row.actor, payload: row.payload }, null);

  const hooked = JSON.parse(fs.readFileSync(acCostCalibrationPathFor(path.join(root, "goals")), "utf8"));
  assert.equal(hooked.producedBy, "goal-store:append-hook");
  assert.equal(hooked.acs["AC-9002"].killCount, 1);
  assert.equal(hooked.acs["AC-9002"].maxDurationMs, 80001);
  assert.equal(runChecker(root).code, 1);
});

// ── AC4: the negative arm ────────────────────────────────────────────────────────────────────────
test("arm ① negative — the SAME killed record with a declared timeoutMs is GREEN", () => {
  const root = makeKillFixture({ timeoutMs: 100000 });
  produceCarrier(root);
  const r = runChecker(root);
  assert.equal(r.code, 0, `a declared bound must clear arm ①, got exit ${r.code}; stderr=${r.stderr}`);
  assert.equal(r.json.undeclaredKill, 0);
  assert.equal(r.json.judged, 1);
});

test("arm ① negative — a kill WITH a cost reading also clears when the declared bound leaves 40% headroom", () => {
  const root = mkTmp();
  writeAc(root, "AC-9006", { timeoutMs: 200000 });
  appendRows(root, [goalRow({ id: "AC-9006", verdict: "not-evaluated", reason: KILL_REASON, durationMs: 75013 })]);
  produceCarrier(root);
  const r = runChecker(root);
  assert.equal(r.code, 0, `75013ms is 37% of a declared 200000ms bound, got exit ${r.code}; stderr=${r.stderr}`);
  assert.equal(r.json.undeclaredKill, 0);
  assert.equal(r.json.over60, 0);
  assert.equal(r.json.measured, 1);
});

// ── AC5: the NOT-EVALUATED arm ───────────────────────────────────────────────────────────────────
test("unmeasured arm — a missing carrier is exit 3 with CAUSE=, ⛔ never exit 0", () => {
  const root = makeKillFixture();
  produceCarrier(root);
  fs.rmSync(acCostCalibrationPathFor(path.join(root, "goals")));
  const r = runChecker(root);
  assert.equal(r.code, 3, `a missing carrier must be NOT-EVALUATED, got exit ${r.code}`);
  assert.match(r.stderr, /CAUSE=/);
  assert.equal(r.json, null, "no JSON verdict can be produced without a carrier (⛔ not an empty violation list)");
});

// ── gap-meta-readaccostcalibration: a DARK carrier must say WHICH state it is in, and why ────────
// The lumped `carrier-missing-or-unreadable` this replaces reported six consecutive dark rounds as
// one sentence, so neither the producer nor the checker could say what repair was needed: a carrier
// that was never written, one the OS refuses, one that is half-written, and someone else's file all
// looked identical. Each arm below is a one-line mutation of the fixture, and each MUST change the
// cause — if any two collapse into one answer, this block is what turns red.

test("absent arm — CAUSE=carrier-absent, and PRODUCER= carries the producer's RECORDED failure", () => {
  const root = makeKillFixture(); // records + ledger, but NO carrier
  recordAcCostProducerFailure(path.join(root, "goals"), {
    stage: "ledger-rebuild",
    error: Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" }),
  });
  const r = runChecker(root);
  assert.equal(r.code, 3);
  assert.match(r.stderr, /^CAUSE=carrier-absent$/m, "the cause names the STATE, not a lumped missing-or-unreadable");
  assert.match(r.stderr, /^PRODUCER=.*stage=ledger-rebuild/m, "which production stage failed");
  assert.match(r.stderr, /^PRODUCER=.*code=ENOSPC/m, "the OS code, not a prose paraphrase");
  assert.match(r.stderr, /^PRODUCER=.*ENOSPC: no space left on device/m, "the producer's own message");
  assert.doesNotMatch(r.stderr, /carrier-missing-or-unreadable/, "the lumped cause must be GONE, not kept beside the new one");
});

test("absent arm — with NO producer record the line says none-recorded (an answer, not a blank)", () => {
  const root = makeKillFixture(); // nothing ever recorded a production attempt
  const r = runChecker(root);
  assert.equal(r.code, 3);
  assert.match(r.stderr, /^CAUSE=carrier-absent$/m);
  assert.match(r.stderr, /^PRODUCER=none-recorded/m, "a silent producer is a DIFFERENT answer from a producer that failed (硬规则 3b)");
});

test("torn carrier — bytes that do not parse are CAUSE=carrier-torn, ⛔ not absent", () => {
  const root = makeKillFixture();
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(acCostCalibrationPathFor(path.join(root, "goals")), '{"schema":1,"acs":');
  const r = runChecker(root);
  assert.equal(r.code, 3);
  assert.match(r.stderr, /^CAUSE=carrier-torn$/m, "a half-written file and a missing file need different repairs");
  assert.doesNotMatch(r.stderr, /^CAUSE=carrier-absent$/m);
});

test("foreign-schema carrier — parseable but not this carrier is its own cause", () => {
  const root = makeKillFixture();
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(acCostCalibrationPathFor(path.join(root, "goals")), JSON.stringify({ schema: 99, acs: {} }));
  const r = runChecker(root);
  assert.equal(r.code, 3);
  assert.match(r.stderr, /^CAUSE=carrier-foreign-schema$/m);
  assert.match(r.stderr, /schema=99/, "the foreign schema value is named, not guessed");
});

test("unreadable carrier — the OS refuses to open it is its own cause", () => {
  const root = makeKillFixture();
  // A DIRECTORY at the carrier path: readFileSync fails with EISDIR — the file exists, and the
  // reader is refused. (chmod-based fixtures are vacuous when the suite runs as root.)
  fs.mkdirSync(acCostCalibrationPathFor(path.join(root, "goals")), { recursive: true });
  const r = runChecker(root);
  assert.equal(r.code, 3);
  assert.match(r.stderr, /^CAUSE=carrier-unreadable$/m);
  assert.doesNotMatch(r.stderr, /^CAUSE=carrier-absent$/m);
});

test("producer failure record — written on a failure, RETIRED by the next successful production", () => {
  const root = mkTmp();
  writeAc(root, "AC-9007");
  appendRows(root, [goalRow({ id: "AC-9007", verdict: "pass", reason: "acceptance passed (exit 0)", durationMs: 3 })]);
  const goalDir = path.join(root, "goals");
  assert.equal(readAcCostProducerFailure(goalDir), null, "precondition: nothing recorded");
  recordAcCostProducerFailure(goalDir, { stage: "ledger-rebuild", error: new Error("EACCES: permission denied") });
  const rec = readAcCostProducerFailure(goalDir);
  assert.equal(rec.stage, "ledger-rebuild");
  assert.match(rec.error, /EACCES/);
  assert.ok(fs.existsSync(acCostProducerFailurePathFor(goalDir)));
  // The next successful production makes the recorded reason FALSE — it must not survive as the
  // "current" explanation of a carrier that is now on disk (hard rule 4).
  produceCarrier(root);
  assert.equal(readAcCostProducerFailure(goalDir), null, "a written carrier retires the stale failure record");
});

test("guard arm — the carrier catch-up runs even when the rotation's re-entrancy guard REFUSES", () => {
  // THE PRODUCTION ROOT CAUSE (measured 2026-12-28): the catch-up sat BELOW the criterion
  // re-entrancy guard, so on a host whose environment carries QUAY_GOAL_ACCEPTANCE_ACTIVE=1 every
  // rotation returned `refused:true` before the pure-read fold — and the carrier had never been
  // written once in a 973k-event ledger. Folding the ledger runs no criterion, so it must not be
  // behind that guard. This arm drives the REAL CLI with the guard set and asserts the carrier moved.
  const root = mkTmp();
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  const cli = path.join(REPO_ROOT, "packages", "quay", "src", "core", "goal-store.ts");
  const n = (cmd, env) =>
    spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", cli, "--root", root, ...cmd], { encoding: "utf8", env });
  const body = "goal body: background, scope, non-goals and exit conditions — long enough to satisfy the 40-char minimum";
  const expect = "the expected outcome this criterion proves";
  const g = n(["write", "GOAL-900", "--title", "closed goal", "--status", "achieved", "--origin", "o", "--body", body]);
  assert.equal(g.status, 0, `fixture setup: GOAL-900 must be written:\n${g.stderr}`);
  const a = n(["write", "AC-900", "--title", "AC-900", "--status", "achieved", "--goal", "GOAL-900", "--criterion", "exit 0", "--origin", "o", "--expect", expect]);
  assert.equal(a.status, 0, `fixture setup: AC-900 must be written:\n${a.stderr}`);
  appendRows(root, [goalRow({ id: "AC-900", verdict: "pass", reason: "acceptance passed (exit 0)", durationMs: 5 })]);

  const env = { ...cleanEnv(), QUAY_GOAL_ACCEPTANCE_ACTIVE: "1" };
  const r = n(["check", "--stale-pass", "--sweep"], env);
  const sweep = JSON.parse(String(r.stdout ?? "").trim() || "{}").sweep;
  assert.equal(sweep?.refused, true, `precondition: the guard refuses this rotation\n${r.stdout}\n${r.stderr}`);
  const file = acCostCalibrationPathFor(path.join(root, "goals"));
  assert.ok(fs.existsSync(file), "the pure-read carrier catch-up must run ABOVE the criterion re-entrancy guard");
  const carrier = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.ok(carrier.ledgerBytesScanned > 0, "the folded bytes prove the catch-up really scanned, not just created a file");
  assert.equal(carrier.acs["AC-900"]?.maxDurationMs, 5, "the row the ledger held was folded into the carrier");
});

test("unmeasured arm — a carrier with no producer provenance is exit 3 (not a calibrated store)", () => {
  const root = makeKillFixture();
  const cal = produceCarrier(root);
  writeAcCostCalibration(path.join(root, "goals"), { ...cal, producedBy: "" });
  const r = runChecker(root);
  assert.equal(r.code, 3);
  assert.match(r.stderr, /CAUSE=carrier-producedby-missing/);
});

test("unmeasured arm — a store with nothing to judge is exit 3 (an empty denominator is not calibration)", () => {
  const root = mkTmp();
  writeAc(root, "AC-9003");
  // A ledger with bytes but no reading and no kill: the carrier folds bytes (so it is a real
  // reading of a real ledger) yet has no subject to calibrate.
  appendRows(root, [goalRow({ id: "AC-9003", verdict: "pass", reason: "acceptance passed (exit 0)" })]);
  const carrier = produceCarrier(root);
  assert.ok(carrier.ledgerBytesScanned > 0, "precondition: the carrier folded real bytes");
  const r = runChecker(root);
  assert.equal(r.code, 3);
  assert.match(r.stderr, /CAUSE=no-judged-ac/);
});

// ── AC6: arm ② must be able to be FALSE ─────────────────────────────────────────────────────────
test("arm ② — 40000ms against the un-declared bound (36000ms = 60%) is RED", () => {
  const root = mkTmp();
  writeAc(root, "AC-9004");
  appendRows(root, [goalRow({ id: "AC-9004", verdict: "pass", reason: "acceptance passed (exit 0)", durationMs: 40000 })]);
  produceCarrier(root);
  const r = runChecker(root);
  assert.equal(r.code, 1, `40000ms must exceed 60% of the default bound, got exit ${r.code}`);
  assert.equal(r.json.over60, 1);
  assert.match(JSON.stringify(r.json.bad), /AC-9004/);
  assert.match(JSON.stringify(r.json.bad), /% of its own bound/);
});

test("arm ② — the SAME 40000ms record with timeoutMs 100000 is GREEN (the arm is falsifiable)", () => {
  const root = mkTmp();
  writeAc(root, "AC-9005", { timeoutMs: 100000 });
  appendRows(root, [goalRow({ id: "AC-9005", verdict: "pass", reason: "acceptance passed (exit 0)", durationMs: 40000 })]);
  produceCarrier(root);
  const r = runChecker(root);
  assert.equal(r.code, 0, `40000ms is 40% of a declared 100000ms bound, got exit ${r.code}`);
  assert.equal(r.json.over60, 0);
  assert.equal(r.json.measured, 1);
});

// ── gap-meta-applygoaleventtocalibration: a refusal BEFORE execution is not a gate-bound kill ────
// THE DEFECT. The kill predicate was `/timeout|SIGKILL|spawn/i` tested against the WHOLE free-text
// reason, so it decided by KEYWORD: a capability refusal whose ARTIFACT NAME contains `timeoutms`
// (live: AC-1112 via `plugin/test/goal-ac-timeoutms-admission.test.mjs`) was folded as a kill — and
// `killCount` is monotone, so the false entry is permanent. Measured over this repo's live ledger
// (`.quay/gate-events.jsonl`, 2026-12-30; 23,319 not-evaluated goal rows): the substring form called
// 60 rows kills that the producer's own `payload.cause` says are NOT kills (56 of them capability
// refusals), while a real kill phrased `timed out` matched nothing at all.
//
// ⇒ A kill is decided STRUCTURALLY (`payload.cause ∈ {timeout, spawn}`) when the producer recorded
// one, and by the HEAD of the message for the pre-`cause` history — never by a keyword scan, so a
// token inside an artifact path cannot reach it.

/** The live AC-1112 refusal, verbatim in shape: a refusal that NEVER RAN, whose artifact name
 *  carries the kill token `timeoutms`. */
const CAPABILITY_REFUSAL_REASON =
  "criterion-capability-unevaluable: criterion refused BEFORE execution — it is not a reading. " +
  "uncertifiable-executed-artifact: plugin/test/goal-ac-timeoutms-admission.test.mjs (does not resolve under the criterion cwd)";

const foldRow = (cal, { id, reason, durationMs, cause }) =>
  applyGoalEventToCalibration(
    cal,
    { id, verdict: "not-evaluated", payload: { reason, ...(durationMs === undefined ? {} : { durationMs }), ...(cause === undefined ? {} : { cause }) } },
    null,
    "2026-12-30T00:00:00.000Z",
  );

test("kill predicate — a pre-execution refusal is not a kill AND a real spawn kill is (both arms, one run)", () => {
  const cal = { schema: 1, producedBy: "", ledgerBytesScanned: 0, skippedLines: 0, updatedAt: "", acs: {} };
  foldRow(cal, { id: "AC-CAP", reason: CAPABILITY_REFUSAL_REASON });
  foldRow(cal, { id: "AC-KILL", reason: KILL_REASON });
  // The refusal creates NO entry at all (nothing measured, nothing killed) — ⛔ not an entry with 0.
  assert.equal(cal.acs["AC-CAP"], undefined, "a refusal that measured nothing and killed nothing must not create a carrier entry");
  assert.equal(cal.acs["AC-KILL"].killCount, 1, "the genuine spawn/timeout kill is still counted — this arm fails if the kill side is disabled");
});

test("kill predicate — `payload.cause` decides structurally, whatever the message happens to spell", () => {
  const cal = { schema: 1, producedBy: "", ledgerBytesScanned: 0, skippedLines: 0, updatedAt: "", acs: {} };
  // The producer's own cause is authoritative in BOTH directions.
  foldRow(cal, { id: "AC-C1", reason: CAPABILITY_REFUSAL_REASON, cause: "capability" });
  foldRow(cal, { id: "AC-C2", reason: "acceptance failed (exit 3) — NOT-EVALUATED: no spawn evidence yet", cause: "declared" });
  foldRow(cal, { id: "AC-T1", reason: "acceptance timed out after 60000ms (killed)", cause: "timeout", durationMs: 60000 });
  foldRow(cal, { id: "AC-S1", reason: "acceptance failed (exit null, signal SIGKILL)", cause: "spawn", durationMs: 12 });
  assert.equal(cal.acs["AC-C1"], undefined, "cause=capability is a refusal, never a kill");
  assert.equal(cal.acs["AC-C2"], undefined, "cause=declared is a not-evaluated that did not die at a bound");
  assert.equal(cal.acs["AC-T1"].killCount, 1, "cause=timeout is a kill even without the word `timeout` in the reason");
  assert.equal(cal.acs["AC-S1"].killCount, 1, "cause=spawn is a kill even without the word `spawn` in the reason");
});

test("kill predicate — a pre-`cause` kill phrased `timed out` is counted (the old substring form missed it)", () => {
  // ⛔ Deliberately carries NONE of `timeout` / `SIGKILL` / `spawn`: the substring predicate called
  // this "no kill", so a real bound kill was filed as an ordinary not-evaluated.
  const legacyKill = "acceptance timed out after 60000ms (killed) — raise the declared bound";
  assert.equal(isGoalAcCostKill({ id: "AC-L1", verdict: "not-evaluated", payload: { reason: legacyKill } }), true);
  // …and the refusal arm is untouched by that widening: its head is the stable CODE.
  assert.equal(isGoalAcCostKill({ id: "AC-C3", verdict: "not-evaluated", payload: { reason: CAPABILITY_REFUSAL_REASON } }), false);
  // A kill token NOT at the head is prose, not a verdict (hard rule 2 — 按位置判定).
  assert.equal(isGoalAcCostKill({ id: "AC-C4", verdict: "not-evaluated", payload: { reason: "no evidence in spawn.log yet" } }), false);
  // A pass that mentions a kill is still a pass.
  assert.equal(isGoalAcCostKill({ id: "AC-P1", verdict: "pass", payload: { reason: "the criterion survived its timeout budget" } }), false);
});

test("end-to-end — a refusal-only history is NOT an undeclared-kill violation (exit 3, never exit 1)", () => {
  const root = mkTmp();
  writeAc(root, "AC-9010"); // declares no timeoutMs — the arm that made a false kill visible
  appendRows(root, [goalRow({ id: "AC-9010", verdict: "not-evaluated", reason: CAPABILITY_REFUSAL_REASON, cause: "capability" })]);
  const carrier = produceCarrier(root);
  assert.ok(carrier.ledgerBytesScanned > 0, "precondition: the producer folded the refusal row");
  assert.equal(carrier.acs["AC-9010"], undefined, "a refusal is not a reading and not a kill — it must not enter the carrier as either");
  const r = runChecker(root);
  assert.equal(r.code, 3, `a store whose only history is a refusal has nothing to calibrate (exit 3), got ${r.code}; stderr=${r.stderr}`);
  assert.match(r.stderr, /CAUSE=no-judged-ac/);
  assert.doesNotMatch(r.stdout, /killed at the gate bound/, "the refusal must never be reported as a kill");
});

test("end-to-end — refusals beside a real kill for the SAME AC count exactly ONE kill", () => {
  const root = mkTmp();
  writeAc(root, "AC-9011"); // no declared timeoutMs
  // The live AC-1112 trajectory: many refusals, then one real gate-bound kill.
  appendRows(root, [
    goalRow({ id: "AC-9011", verdict: "not-evaluated", reason: CAPABILITY_REFUSAL_REASON, cause: "capability" }),
    goalRow({ id: "AC-9011", verdict: "not-evaluated", reason: CAPABILITY_REFUSAL_REASON }),
    goalRow({ id: "AC-9011", verdict: "not-evaluated", reason: CAPABILITY_REFUSAL_REASON, cause: "capability" }),
    goalRow({ id: "AC-9011", verdict: "not-evaluated", reason: "not-evaluated (timeout): acceptance timed out after 60000ms (killed)", cause: "timeout", durationMs: 60000 }),
  ]);
  const carrier = produceCarrier(root);
  assert.equal(carrier.acs["AC-9011"].killCount, 1, "exactly the one real kill — ⛔ not 4 (the three refusals must not be folded)");
  assert.equal(carrier.acs["AC-9011"].lastKillReason.includes("timed out"), true);
  const r = runChecker(root);
  assert.equal(r.code, 1, "the real undeclared kill is still RED");
  assert.equal(r.json.undeclaredKill, 1);
});

