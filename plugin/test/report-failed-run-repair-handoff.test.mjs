// @test-group engine
// report-failed-run-repair-handoff.test.mjs — the failed-run repair handoff's own witness
// (task gap-report-failed-run-obligation-repair-handoff)
//
// WHAT THIS LOCKS (and, for each arm, WHAT WOULD MAKE IT RED):
//
//   STATES        every one of the eleven states is reachable from its OWN inputs, and the four that
//                 used to be indistinguishable — 「no link」 / 「unreadable carrier」 / 「owner
//                 unknown」 / 「a complete valid link」 — take DIFFERENT values AND different next
//                 actions. A state machine that folded two of them would fail the distinctness arm.
//   READINESS     the readiness axis is TWO measurements: the shipped codec AND whether the declared
//                 repair revision is already an ancestor of HEAD. A mismatch reads `repair-superseded`
//                 (re-declare — the DECLARATION is stale), `repair-not-ready` (land it), or
//                 `repair-readiness-undecidable` (go measure) — three states, three instructions, and
//                 ⛔ `land-repair-revision` is never issued for a repair that is already in the tree.
//                 Collapsing any two of them goes red by name (gap-meta-evaluatereportrepairlink).
//   PRECEDENCE    `repair-not-ready` cannot be promoted to `rejudge-passed` by a verdict from a codec
//                 that is not the repair's (`attributable:false`); a non-`failed` phase is refused by
//                 NAME (so `running` + dead executor stays `run-recovery.ts`'s); a parking fact wins
//                 over the mechanical next steps. Each of those is one injected input away from red.
//   SCOPE         the unit's own membership is re-derived from the frozen corpus. Substituting the
//                 corpus for the unit does NOT merely disagree with a constant — it fails to re-derive
//                 the shard's unit id, and that is the named non-pass.
//   CONSUMER      the driver layer reads the projection in THREE states (`evaluated` / named cause),
//                 rejects a carrier whose state is outside the closed set, and the meta round fact
//                 carries `value.scope="report-repair-only"` so a bounded round cannot be read as a
//                 full one. Turning the wiring off (no carrier) must change the reading — and it does,
//                 to `carrier-absent`.
//                 ⇒ AND IT REFUSES TO HAND ON AN INSTRUCTION THIS TREE HAS ALREADY SATISFIED
//                 (gap-meta-readreportrepairreading): `land-repair-revision` asserts 「the repair is not
//                 in this tree」, so the consumer checks exactly that premise and, when the revision IS
//                 an ancestor of HEAD, re-derives the projection through the ONE producer instead of
//                 re-serving it. Without that, a frozen carrier recommended `land-repair-revision` for
//                 a repair that had already landed — every round, for a day — and GOAL-932's
//                 obligation stayed parked on a human. Turning the re-derivation off makes both arms
//                 red by name (the served value returns to `land-repair-revision`).
//   BOUNDARY      `run-recovery.ts` still classifies a `running` run with a dead executor as an
//                 INTERRUPTION, and `needs-human` parking is never auto-resumed: the two positive
//                 controls that must NOT change when this chain is added.
//   REAL CASE     against the workspace's REAL cab602 carriers: unit 4 of corpus 10 is re-derived, the
//                 SAME bytes are re-judged by the SHIPPING codec, the emitted projection is identical
//                 from a FRESH PROCESS, and re-running writes no second carrier and no new attempt.
//
// ⚠️ The REAL-CASE arm needs the production carriers (`.quay/reports/runs/rep-20270101T135653Z-cab602`
//    and its frozen domain snapshot). They are gitignored runtime state, so in a fresh checkout this
//    arm SKIPS BY NAME — it never silently passes: `t.skip("cab602-carriers-absent")` is visible in the
//    suite output, and the arm's assertions are the ones the task's own `--check` runs in production.
//
// Run: node --test plugin/test/report-failed-run-repair-handoff.test.mjs

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import * as YAML from "yaml";

import {
  REPORT_REPAIR_STATES as CORE_STATES,
  REPORT_REPAIR_LINK_SCHEMA,
  REPORT_REPAIR_NEXT_ACTIONS,
} from "../../packages/quay/src/report/run-store/types.ts";
import {
  REPORT_REPAIR_STATES as DRIVER_STATES,
  readReportRepairProjection,
  readReportRepairReading,
} from "../scripts/driver-runtime.ts";
import {
  evaluateReportRepairLink,
  findReportRepairLink,
  parseReportRepairLink,
  parseReportRepairLinks,
  reportRepairNextActionFor,
} from "../../packages/quay/src/report/run-store/run-repair-links.ts";
import { executorAlive, danglingStartedPhase } from "../../packages/quay/src/report/run-store/run-recovery.ts";
import {
  collectReportRepairReading,
  readingsDigestPartsForReportRepair,
} from "../scripts/meta-driver.ts";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const SCRIPT = path.join(REPO_ROOT, "scripts", "analysis", "report-failed-run-repair-handoff.mjs");
const REAL_RUN_ID = "rep-20270101T135653Z-cab602";
const REAL_SHARD = "task:units:u000-df80677fd887";
const REAL_RUN_JSON = path.join(REPO_ROOT, ".quay", "reports", "runs", REAL_RUN_ID, "run.json");

// ── fixture: ONE valid link + the four segments a caller supplies ────────────────────────────

const VALID_LINK = {
  schema: REPORT_REPAIR_LINK_SCHEMA,
  runId: REAL_RUN_ID,
  shardId: REAL_SHARD,
  attempt: 1,
  execution: 2,
  obligation: { taskId: "gap-domain-history-real-project-evaluation", ac: "AC-1108" },
  owner: { kind: "branch-commit", id: "task/gap-domain-history-counts-drop-refs", revision: "c23ca3a9d6d15f5d1387d978ea756ae320e584e8" },
  repair: { codecVersion: "quay-domain-history-task-codec/compact/v5", revision: "c23ca3a9d6d15f5d1387d978ea756ae320e584e8" },
  rawHash: "65c31b60a341df241a34f0b67df67a2dd224ac96fb827daee756690fec6bc08f",
  note: "unit-scope repair",
};

function attemptRecord(overrides = {}) {
  return {
    schema: "quay-analyzer-attempt/v1",
    runId: REAL_RUN_ID,
    shardId: REAL_SHARD,
    shardKind: "map",
    level: 0,
    execution: 2,
    attempt: 1,
    inputHash: "6fc52ecd836c9c298fa4f505024c7b780f1385c46891d27ee81ee4c23f7a9249",
    cacheKey: "3360ca06a839b50c14b3bd5deb92fd34ffeb533b2533435b76f19070e62336fd",
    producer: { kind: "domain-history", schema: "x", codecVersion: "compact/v4", promptVersion: "v15", model: "m", planFingerprint: "p" },
    transport: "model",
    outcome: "refused",
    rawText: '{"counts":[{"family":"task","value":4}]}',
    rawHash: VALID_LINK.rawHash,
    rawChars: 38,
    rawAbsence: null,
    refusal: { code: "answer-count-contradicts-frozen", subject: "counts[0]", reason: "4 vs 10" },
    terminal: null,
    usage: { invocations: 1, actualTokens: 1, reported: true },
    startedAt: "2027-01-01T13:56:53.546Z",
    endedAt: "2027-01-01T13:57:32.786Z",
    recordedAt: "2027-01-01T13:57:32.786Z",
    digest: "d",
    ...overrides,
  };
}

function runRead(overrides = {}) {
  return { state: "ok", run: { runId: REAL_RUN_ID, phase: "failed", error: "answer-count-contradicts-frozen: counts[0]: 4 vs 10" }, reason: null, ...overrides };
}

const OK_OWNER = { state: "ok", kind: "branch-commit", id: VALID_LINK.owner.id, revision: VALID_LINK.owner.revision, detail: "verified" };

function rejudge(overrides = {}) {
  return {
    outcome: "refused",
    code: "answer-count-contradicts-frozen",
    reason: "counts[0]: 4 vs 10",
    codecVersion: VALID_LINK.repair.codecVersion,
    attributable: true,
    inputHash: "6fc52ecd836c9c298fa4f505024c7b780f1385c46891d27ee81ee4c23f7a9249",
    unitTaskCount: 4,
    corpusTaskCount: 10,
    ...overrides,
  };
}

/** Every input the evaluator needs, all VALID — each arm below breaks exactly ONE of them. */
function baseInputs(overrides = {}) {
  return {
    link: VALID_LINK,
    run: runRead(),
    attemptRead: { state: "ok", record: attemptRecord(), reason: null },
    attemptRef: { attempt: 1, execution: 2 },
    owner: OK_OWNER,
    obligationStatus: "needs-human",
    shippedCodecVersion: VALID_LINK.repair.codecVersion,
    // The readiness axis's SECOND half. The default is `false` = 「the declared revision is not an
    // ancestor of this tree」, i.e. the ordinary 「the repair has not landed here」 case; the other two
    // values are exercised explicitly by the readiness test below.
    repairRevisionInTree: false,
    rejudge: rejudge(),
    parked: null,
    implementationRevision: "a".repeat(40),
    now: "2027-01-01T16:00:00.000Z",
    ...overrides,
  };
}

const stateOf = (overrides) => evaluateReportRepairLink(baseInputs(overrides));

/** The honest 「the repair has NOT landed here」 input set: the tree ships v3, and the re-judgment was
 *  made under v3 too — so the port's `attributable` flag and the codec it names AGREE. (A port that
 *  claims attribution under a codec other than the repair's is a separate, CONTRADICTED-input arm.) */
function notReady(overrides = {}) {
  const shipped = "quay-domain-history-task-codec/compact/v3";
  return stateOf({ shippedCodecVersion: shipped, rejudge: rejudge({ codecVersion: shipped, attributable: false }), ...overrides });
}

// ── STATES: eleven states, eleven different readings ────────────────────────────────────────

test("every state is reachable from its own inputs, and all eleven are distinct readings", () => {
  const produced = new Map();
  produced.set("rejudge-refused", stateOf({}));
  produced.set("rejudge-passed", stateOf({ rejudge: rejudge({ outcome: "accepted", code: null, reason: "accepted" }) }));
  produced.set("repair-not-ready", notReady());
  produced.set("repair-superseded", stateOf({
    shippedCodecVersion: "quay-domain-history-task-codec/compact/v7",
    repairRevisionInTree: true,
    rejudge: rejudge({ codecVersion: "quay-domain-history-task-codec/compact/v7", attributable: false }),
  }));
  produced.set("repair-readiness-undecidable", stateOf({
    shippedCodecVersion: "quay-domain-history-task-codec/compact/v7",
    repairRevisionInTree: null,
    rejudge: rejudge({ codecVersion: "quay-domain-history-task-codec/compact/v7", attributable: false }),
  }));
  produced.set("owner-unresolved", stateOf({ owner: { state: "unresolved", kind: null, id: null, revision: null, detail: "commit does not exist" } }));
  produced.set("source-carrier-missing", stateOf({ run: { state: "absent", run: null, reason: null } }));
  produced.set("source-carrier-unreadable", stateOf({ run: { state: "unreadable", run: null, reason: "bad json" } }));
  produced.set("awaiting-human", stateOf({ parked: { reason: "human ruled: wait for compute" } }));
  produced.set("link-missing", stateOf({ link: undefined }));
  produced.set("link-invalid", stateOf({ link: { ...VALID_LINK, rawHash: "" } }));

  assert.deepEqual(new Set([...produced.keys()]), new Set(CORE_STATES), "the fixture must reach every declared state");
  for (const [expected, reading] of produced) {
    assert.equal(reading.state, expected, `${expected}: derived ${reading.state} — ${reading.reason}`);
    assert.ok(reading.reason.length > 12, `${expected}: the reading must carry a real reason, not a token`);
  }
  // DISTINCTNESS — the four that used to be one value must be four different readings, not just four
  // labels: their next actions differ too (an operator acts differently on each).
  const distinct = ["link-missing", "source-carrier-unreadable", "owner-unresolved", "rejudge-passed"].map((name) => produced.get(name));
  const shapes = new Set(distinct.map((reading) => `${reading.state}|${reading.nextAction.kind}|${reading.nextAction.detail}`));
  assert.equal(shapes.size, 4, `「no link」/「unreadable」/「owner unknown」/「complete」 collapsed into ${shapes.size} shape(s)`);
  assert.equal(produced.get("link-missing").nextAction.kind, "declare-link");
  assert.equal(produced.get("source-carrier-unreadable").nextAction.kind, "read-source-carrier");
  assert.equal(produced.get("owner-unresolved").nextAction.kind, "resolve-owner");
  assert.equal(produced.get("rejudge-passed").nextAction.kind, "obligation-rejudged");
});

test("the readiness axis is TWO measurements: a codec mismatch is classified by ancestry, not by the codec alone", () => {
  // gap-meta-evaluatereportrepairlink. `shipped ≠ declared` used to be ONE state whose instruction was
  // `land-repair-revision` — but a repair revision that is ALREADY an ancestor of HEAD cannot be made
  // to change what the tree ships by landing it again, so that instruction was unexecutable forever
  // (the meta driver issued it for 4 consecutive rounds). The equality itself is NOT relaxed: all
  // three readings below refuse to attribute a verdict from the shipped codec.
  const shipped = "quay-domain-history-task-codec/compact/v7";
  const wrongCodec = rejudge({ outcome: "accepted", code: null, attributable: false, codecVersion: shipped });
  const inTree = stateOf({ shippedCodecVersion: shipped, repairRevisionInTree: true, rejudge: wrongCodec });
  const absent = stateOf({ shippedCodecVersion: shipped, repairRevisionInTree: false, rejudge: wrongCodec });
  const unknown = stateOf({ shippedCodecVersion: shipped, repairRevisionInTree: null, rejudge: wrongCodec });

  assert.equal(inTree.state, "repair-superseded");
  assert.equal(absent.state, "repair-not-ready");
  assert.equal(unknown.state, "repair-readiness-undecidable");
  // Three states, three INSTRUCTIONS — the distinction that matters to the consumer:
  assert.equal(inTree.nextAction.kind, "redeclare-link");
  assert.equal(absent.nextAction.kind, "land-repair-revision");
  assert.equal(unknown.nextAction.kind, "measure-repair-readiness");
  assert.notEqual(inTree.nextAction.kind, "land-repair-revision", "a landed repair must never be told to land");
  // ⛔ and NONE of them may launder the shipped codec's acceptance into 「the repair passed」.
  for (const reading of [inTree, absent, unknown]) {
    assert.equal(reading.segments.rejudge.outcome, "accepted", "the verdict is carried — it is a real reading");
    assert.equal(reading.segments.rejudge.attributable, false);
  }
  // The undecidable arm NAMES which half was unmeasured, and the superseded arm names the revision.
  assert.match(unknown.reason, /ancestor|could not be decided/);
  assert.match(inTree.reason, /ALREADY in this tree/);
  assert.match(inTree.reason, new RegExp(VALID_LINK.owner.revision.slice(0, 8)));
  // An unresolved SHIPPED codec is the other way the axis is unmeasurable — same state, its own reason.
  const noShipped = stateOf({ shippedCodecVersion: null, rejudge: rejudge({ codecVersion: null, attributable: false }) });
  assert.equal(noShipped.state, "repair-readiness-undecidable");
  assert.match(noShipped.reason, /codec version could not be resolved/);
});

test("every declared state has a next action, and every next action is a declared one", () => {
  for (const state of CORE_STATES) {
    const action = reportRepairNextActionFor(state, { runId: REAL_RUN_ID, ownerId: "o", revision: "r", repairCodecVersion: "c" });
    assert.ok(REPORT_REPAIR_NEXT_ACTIONS.includes(action.kind), `${state} → ${action.kind} is not in the closed set`);
    assert.ok(action.detail.length > 20, `${state}: an action with no instruction is not an action`);
  }
});

// ── PRECEDENCE: the three rules that keep two mechanisms off one run ────────────────────────

test("repair-not-ready is NEVER promoted by a verdict from a codec that is not the repair's", () => {
  // The tree ships v3; the repair declares v5. A v3 verdict is carried (it is a real reading of what
  // this tree says) but it CANNOT mean 「the repair landed」.
  const acceptedByTheWrongCodec = stateOf({
    shippedCodecVersion: "quay-domain-history-task-codec/compact/v3",
    rejudge: rejudge({ outcome: "accepted", code: null, attributable: false, codecVersion: "quay-domain-history-task-codec/compact/v3" }),
  });
  assert.equal(acceptedByTheWrongCodec.state, "repair-not-ready");
  assert.equal(acceptedByTheWrongCodec.segments.rejudge.outcome, "accepted", "the verdict is still REPORTED — it is just not attributable");
  assert.equal(acceptedByTheWrongCodec.segments.rejudge.attributable, false);
  assert.equal(acceptedByTheWrongCodec.nextAction.kind, "land-repair-revision");

  // …and an attributable-accepted verdict under the right codec IS the pass. Two inputs, two states:
  // this is the pair that makes 「the repair shipped」 falsifiable.
  const acceptedByTheRightCodec = stateOf({ rejudge: rejudge({ outcome: "accepted", code: null }) });
  assert.equal(acceptedByTheRightCodec.state, "rejudge-passed");
});

test("a count-scope refusal is CARRIED, and a re-judged pass still needs the repair's own codec", () => {
  // The wrong-count / wrong-scope refusals are the codec's own readings; the HANDOFF's job is to carry
  // them faithfully and never to launder one into a pass. Three arms, three different outcomes:
  //  ① a count refusal under the repair's codec  ⇒ `rejudge-refused`, code carried verbatim
  //  ② the same refusal under any OTHER codec    ⇒ `repair-not-ready` (not attributable)
  //  ③ an acceptance under the repair's codec    ⇒ `rejudge-passed`
  const countRefusal = rejudge({ outcome: "refused", code: "answer-count-contradicts-frozen", reason: "counts[0]: 5 vs 10" });
  const a = stateOf({ rejudge: countRefusal });
  assert.equal(a.state, "rejudge-refused");
  assert.equal(a.segments.rejudge.code, "answer-count-contradicts-frozen", "the code must be carried, not paraphrased");
  assert.match(a.reason, /5 vs 10/);

  const b = stateOf({ shippedCodecVersion: "quay-domain-history-task-codec/compact/v3", rejudge: { ...countRefusal, attributable: false } });
  assert.equal(b.state, "repair-not-ready");

  const c = stateOf({ rejudge: rejudge({ outcome: "accepted", code: null }) });
  assert.equal(c.state, "rejudge-passed");
  // ⛔ and the pass says what it is NOT
  assert.match(c.reason, /re-judged is not/);
});

test("a port that CLAIMS attribution under a different codec is refused, not believed", () => {
  // The tree ships the repair's codec, but the re-judgment names another one while flagging itself
  // attributable. Trusting the flag would produce `rejudge-passed` from a verdict the repair did not
  // make — the one lie the whole readiness axis exists to prevent.
  const contradicted = stateOf({
    rejudge: rejudge({ outcome: "accepted", code: null, attributable: true, codecVersion: "quay-domain-history-task-codec/compact/v3" }),
  });
  assert.equal(contradicted.state, "repair-not-ready");
  assert.match(contradicted.reason, /claims attribution/);
  assert.equal(contradicted.segments.rejudge.attributable, false, "the segment must be NORMALISED, not echoed");
});

test("a run that is not TERMINAL FAILED is refused by name, so run-recovery keeps interruption", () => {
  for (const phase of ["running", "queued", "succeeded", "cancelled"]) {
    const reading = stateOf({ run: { state: "ok", run: { runId: REAL_RUN_ID, phase, error: null }, reason: null } });
    assert.equal(reading.state, "link-invalid", `phase ${phase} must not be consumed by this chain`);
    assert.match(reading.reason, new RegExp(`"${phase}"`), "the refusal must NAME the phase it saw");
  }
});

test("a parking fact wins over the mechanical next steps (nothing is auto-resumed)", () => {
  const parked = stateOf({ parked: { reason: "the human parked this until a pilot is accepted" } });
  assert.equal(parked.state, "awaiting-human");
  assert.equal(parked.nextAction.kind, "await-human");
  // Even with an unresolved owner and a not-ready repair, the parked reading is the one reported —
  // a human decision is not something a mechanical step may route around.
  const parkedAndBroken = stateOf({ parked: { reason: "parked" }, owner: { state: "unresolved", kind: null, id: null, revision: null, detail: "nobody" } });
  assert.equal(parkedAndBroken.state, "awaiting-human");
});

test("a link about different bytes is refused, not re-judged", () => {
  const reading = stateOf({ link: { ...VALID_LINK, rawHash: "0".repeat(64) } });
  assert.equal(reading.state, "link-invalid");
  assert.match(reading.reason, /different bytes/);
});

// ── SCOPE: the corpus-substitution detector ─────────────────────────────────────────────────

test("the scope binding is a REAL re-derivation: unit id = hash of the unit's own membership", () => {
  // The derivation the producer uses: `u<index>-<sha256(members.join("\n")).slice(0,12)>`. This test
  // reproduces it from the SAME rule so the producer and the witness cannot drift apart silently.
  const sha = (v) => createHash("sha256").update(v).digest("hex");
  const unit4 = [
    "gap-domain-history-authority-aware-snapshot",
    "gap-domain-history-contract-capabilities",
    "gap-domain-history-goal-commit-attempt-facts",
    "gap-domain-history-identity-legacy-report-compat",
  ];
  assert.equal(sha(unit4.join("\n")).slice(0, 12), "df80677fd887", "the real unit's membership must re-derive its shard id");
  // The corpus of 10 does NOT. That is what makes 「10 substituted for 4」 a named non-pass rather
  // than a matter of opinion — no constant comparison is involved anywhere.
  const corpus10 = [...unit4, "x1", "x2", "x3", "x4", "x5", "x6"];
  assert.notEqual(sha(corpus10.join("\n")).slice(0, 12), "df80677fd887");
});

// ── CONSUMER: the driver layer reads the projection in three states ─────────────────────────

/** Every per-run temp root this file creates, reaped once at the end (⛔ a test that leaks temp
 *  dirs is its own leak: the suite's `tmp-leak-pairing-check` reads exactly this pairing). */
const TEMP_ROOTS = [];
after(() => {
  for (const root of TEMP_ROOTS) {
    try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best effort */ }
  }
});

function makeTempRoot(prefix) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  TEMP_ROOTS.push(root);
  return root;
}

function tmpRoot(tag) {
  const root = makeTempRoot(`report-repair-${tag}-`);
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  return root;
}

function writeCarrier(root, reading) {
  fs.mkdirSync(path.join(root, ".quay", "reports"), { recursive: true });
  fs.writeFileSync(
    path.join(root, ".quay", "reports", "report-repair-reading.json"),
    JSON.stringify({ schema: "quay-report-repair-reading-carrier/v1", note: "test", reading }, null, 2),
    "utf8",
  );
}

test("the driver layer: carrier-absent / unreadable / foreign-state are THREE named non-readings", () => {
  const absent = tmpRoot("absent");
  const r1 = readReportRepairReading(absent);
  assert.equal(r1.evaluated, false);
  assert.equal(r1.cause, "carrier-absent");
  assert.equal(r1.state, null, "an unread carrier must not carry a state");

  const broken = tmpRoot("broken");
  fs.mkdirSync(path.join(broken, ".quay", "reports"), { recursive: true });
  fs.writeFileSync(path.join(broken, ".quay", "reports", "report-repair-reading.json"), "{not json", "utf8");
  const r2 = readReportRepairReading(broken);
  assert.equal(r2.evaluated, false);
  assert.match(String(r2.cause), /^carrier-unreadable:/);

  const foreign = tmpRoot("foreign");
  writeCarrier(foreign, { ...stateOf({}), state: "invented-by-somebody" });
  const r3 = readReportRepairReading(foreign);
  assert.equal(r3.evaluated, false, "a state outside the closed set is a carrier this layer cannot read");
  assert.match(String(r3.cause), /not-in-the-closed-set/);

  // …and a REAL projection reads as evaluated, with every segment binding carried through.
  // ⚠️ `readReportRepairProjection` — the PURE reader — is the subject here on purpose: this arm is
  // about 「the stored file is parsed into every segment binding」, and the CONSUMER entry point adds a
  // second question (「is that instruction still live?」) which needs a workspace the producer can
  // re-derive in. That question has its own arm below.
  const good = tmpRoot("good");
  const reading = notReady();
  writeCarrier(good, reading);
  const r4 = readReportRepairProjection(good);
  assert.equal(r4.evaluated, true);
  assert.equal(r4.state, "repair-not-ready");
  assert.equal(r4.runId, REAL_RUN_ID);
  assert.equal(r4.shardId, REAL_SHARD);
  assert.equal(r4.rejudgeAttributable, false);
  assert.equal(r4.unitTaskCount, 4);
  assert.equal(r4.corpusTaskCount, 10);
  assert.equal(r4.nextAction, "land-repair-revision");

  // The three non-readings must be distinguishable from each other AND from the good one.
  assert.equal(new Set([r1.cause, r2.cause, r3.cause].map(String)).size, 3);
});

test("the driver layer re-derives a STALE `land-repair-revision` instead of serving it (gap-meta-readreportrepairreading)", (t) => {
  // A projection is a conclusion about ONE tree, and `--emit` is run by nobody in the loop, so the
  // carrier is frozen at `implementationRevision` and served to every later round as if it were
  // current. `land-repair-revision` asserts 「the repair revision is NOT in this tree」; once that
  // revision lands the instruction is already satisfied and landing it again cannot change anything.
  //
  // ① THE INSTRUCTION IS STILL LIVE (a root with no workspace to re-derive in cannot show otherwise,
  //    so this arm is the one that proves 「not-evaluated」 is reachable, ⛔ not a silent pass).
  const blind = tmpRoot("stale-blind");
  writeCarrier(blind, notReady());
  const blindReading = readReportRepairReading(blind);
  assert.equal(blindReading.evaluated, false, "an unsatisfied-but-unverifiable premise must not read as a pass");
  assert.match(String(blindReading.cause), /^projection-stale-and-unrefreshable: /);
  assert.equal(blindReading.state, null, "⛔ the stale instruction must not survive as a state");
  assert.equal(blindReading.nextAction, null, "⛔ and it must not survive as an action either");

  // ② THE INSTRUCTION IS ALREADY SATISFIED — measured against the real carriers. Skipping by NAME
  //    when the premise does not hold in this checkout (the same discipline as the REAL-CASE arms).
  if (!realCarriersPresent()) return t.skip("cab602-carriers-absent");
  const inTree = repairRevisionInThisTree();
  if (inTree !== true) return t.skip(`declared-repair-not-in-tree (${String(inTree)})`);
  const root = fixtureWorkspace("stale-consumer");
  writeCarrier(root, notReady());
  assert.equal(readReportRepairProjection(root).nextAction, "land-repair-revision", "the stored projection must really be the stale one");

  const reading = readReportRepairReading(root);
  assert.equal(reading.evaluated, true, `the reading must be RE-DERIVED, not withheld: ${reading.cause}`);
  assert.notEqual(reading.nextAction, "land-repair-revision", "⛔ an instruction this tree has already satisfied must not be re-served");
  assert.notEqual(reading.state, "repair-not-ready");
  // …and what comes back is the PRODUCER's verdict for this tree — this layer derives no state.
  // The readiness family is compared against the ancestry measurement ONLY when the re-derived
  // reading actually landed in it: a checkout that ships the declared codec re-judges instead, and
  // pinning the state there would make this arm fail for a reason it is not about.
  if (["repair-not-ready", "repair-superseded", "repair-readiness-undecidable"].includes(reading.state)) {
    assert.equal(reading.state, expectedReadiness().state);
    assert.equal(reading.nextAction, expectedReadiness().nextAction);
  }
  assert.equal(reading.unitTaskCount, 4, "the re-derived reading keeps the unit's own scope");
  assert.equal(reading.corpusTaskCount, 10);
  // ⛔ It CONVERGED: the producer re-materialised the carrier, so the next round is a plain read and
  // the loop does not pay the re-derivation again on every tick.
  assert.equal(readReportRepairProjection(root).state, reading.state, "the projection on disk must be the re-derived one");
});

test("the driver layer's closed state set does not drift from Core's", () => {
  // ⛔ Two lists in two modules is exactly the drift shape this repo keeps paying for; the guard is
  // that they are COMPARED here rather than trusted to stay in step.
  assert.deepEqual([...DRIVER_STATES], [...CORE_STATES]);
});

test("the digest sees a CHANGED conclusion but not a re-emitted one", () => {
  const absent = collectReportRepairReading(tmpRoot("d1"));
  // ⛔ An unreadable projection contributes NO digest token: 「nobody produced one」 is not a
  // conclusion change, and waking the semantic half for it would make a workspace with nothing to
  // say look like one whose conclusion moved. The absence is still visible in the round record.
  assert.deepEqual(readingsDigestPartsForReportRepair(absent), []);

  // ⚠️ The subject here is the STORED conclusion (「does a re-emitted projection look like a change?」),
  // so the PURE reader is used: routing these fixtures through the consumer would turn them into
  // `not-evaluated` (their instruction is a `land-repair-revision` a tmp root cannot re-derive), and
  // 「[] equals []」 would then pass without ever exercising the property this arm exists for —
  // 硬规则 4c's 空转 shape, a green that measured nothing.
  const root = tmpRoot("d2");
  const reading = notReady();
  writeCarrier(root, reading);
  const first = readingsDigestPartsForReportRepair(readReportRepairProjection(root));
  // `readingAt` moves on every producer run; the digest must NOT.
  writeCarrier(root, { ...reading, readingAt: "2027-01-01T23:59:59.000Z" });
  const second = readingsDigestPartsForReportRepair(readReportRepairProjection(root));
  assert.equal(first.length, 4, "the fixture must contribute the four conclusion tokens, not an empty set");
  assert.deepEqual(first, second, "a re-emitted projection with the same conclusion must not look like a change");

  // …but a real conclusion change must. This is the arm that proves the wiring can wake the layer.
  // (A `rejudge-passed` reading is NOT a `land-repair-revision`, so the CONSUMER serves it as-is —
  // the digest below is fed through the production entry point, not around it.)
  writeCarrier(root, stateOf({ rejudge: rejudge({ outcome: "accepted", code: null }) }));
  const third = readingsDigestPartsForReportRepair(readReportRepairReading(root));
  assert.notDeepEqual(second, third, "a repair landing must change the digest");
});

test("the bounded meta round writes a fact a full round cannot be mistaken for", () => {
  const root = tmpRoot("round");
  // ⚠️ A `rejudge-passed` projection, NOT `notReady()`: this arm is about the round record's SHAPE
  // (`scope`, and the fields a bounded round must not carry). `notReady()` states a
  // `land-repair-revision`, which the consumer must re-derive — and a tmp root has no workspace for
  // the producer to re-derive in, so the record would carry a `not-evaluated` cause and the shape
  // assertion below would be made against a reading this arm never meant to construct.
  writeCarrier(root, stateOf({ rejudge: rejudge({ outcome: "accepted", code: null }) }));
  const rc = spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", path.join(REPO_ROOT, "plugin", "scripts", "meta-driver.ts"), "--root", root, "--report-repair-round"], { encoding: "utf8" });
  assert.equal(rc.status, 0, `the bounded round failed: ${rc.stderr.slice(0, 600)}`);
  const lines = fs.readFileSync(path.join(root, ".quay", "meta-driver-round.jsonl"), "utf8").trim().split("\n");
  assert.equal(lines.length, 1, "one bounded round writes exactly one record");
  const record = JSON.parse(lines[0]);
  const fact = record.facts.find((f) => f.name === "meta-driver");
  assert.ok(fact, "the round record must carry a meta-driver fact");
  assert.equal(fact.value.scope, "report-repair-only", "a bounded round MUST be distinguishable from a full one (硬规则 3b)");
  assert.equal(fact.value.reportRepair.state, "rejudge-passed");
  assert.equal(fact.value.reportRepair.nextAction, "obligation-rejudged");
  // ⛔ A full round's fields must NOT be present-but-zero here: 「0 divergences」 for work this round
  // never did is precisely the fabrication the scope field exists to prevent.
  assert.equal(Object.prototype.hasOwnProperty.call(fact.value, "divergences"), false);
});

// ── BOUNDARY: the two positive controls that must NOT change ───────────────────────────────

test("run-recovery still owns `running` + dead executor; this chain does not claim it", () => {
  // ① the ORIGINAL path still classifies a dangling started phase as an interruption …
  const running = {
    runId: "rep-running-fixture",
    phase: "running",
    phases: [{ phase: "map", attempt: 1, at: "2027-01-01T00:00:00.000Z", wallMs: 0, tokens: { actual: null, estimated: null, unavailable: true, reason: null, source: "none" }, versions: null, note: null, status: "started" }],
    executionAttempts: 1,
  };
  assert.equal(danglingStartedPhase(running)?.phase, "map", "the interruption reading must still find the dangling phase");
  // an executor pid that cannot be alive ⇒ the OLD reader says so, with its own shape
  const liveness = executorAlive(2147483646, "rep-running-fixture");
  assert.equal(liveness.alive, false);
  assert.equal(typeof liveness.reason, "string");
  // ② …and THIS chain refuses to consume the same run.
  const reading = stateOf({ run: { state: "ok", run: { runId: "rep-running-fixture", phase: "running", error: null }, reason: null } });
  assert.equal(reading.state, "link-invalid");
  assert.match(reading.reason, /run-recovery/);
});

test("needs-human parking is reported, never auto-resumed", () => {
  const parked = stateOf({ parked: { reason: "awaiting a bounded pilot the human must accept" }, obligationStatus: "needs-human" });
  assert.equal(parked.state, "awaiting-human");
  assert.equal(parked.segments.obligation.status, "needs-human");
  assert.match(parked.reason, /parked/);
});

// ── PARSE: every malformed field names itself ──────────────────────────────────────────────

test("a malformed declaration is `invalid` and NAMES the field, never 「no link」", () => {
  const cases = [
    [{ ...VALID_LINK, runId: "" }, /runId/],
    [{ ...VALID_LINK, shardId: undefined }, /shardId/],
    [{ ...VALID_LINK, rawHash: "" }, /rawHash/],
    [{ ...VALID_LINK, attempt: 0 }, /attempt/],
    [{ ...VALID_LINK, obligation: { taskId: "t" } }, /obligation\.ac/],
    [{ ...VALID_LINK, owner: { kind: "guess", id: "x", revision: "r" } }, /owner\.kind/],
    [{ ...VALID_LINK, owner: { kind: "abi-task", id: "", revision: "r" } }, /owner\.id/],
    [{ ...VALID_LINK, repair: { revision: "r" } }, /repair\.codecVersion/],
    [{ ...VALID_LINK, schema: "quay-report-repair-link/v0" }, /schema/],
    ["a string", /must be an object/],
  ];
  for (const [input, pattern] of cases) {
    const parsed = parseReportRepairLink(input);
    assert.equal(parsed.state, "invalid", `${JSON.stringify(input).slice(0, 80)} must be invalid`);
    assert.match(String(parsed.reason), pattern);
  }
  assert.equal(parseReportRepairLink(undefined).state, "missing");
  assert.equal(parseReportRepairLink(null).state, "missing");
  assert.equal(parseReportRepairLink(VALID_LINK).state, "ok");
  // The container itself is checked: a non-array `extra.report_repair_links` is NOT 「no links」.
  const container = parseReportRepairLinks({ report_repair_links: { runId: REAL_RUN_ID } });
  assert.equal(container.length, 1);
  assert.equal(container[0].state, "invalid");
  assert.match(String(container[0].reason), /ARRAY/);
  assert.deepEqual(parseReportRepairLinks({}), []);
  assert.deepEqual(parseReportRepairLinks({ report_repair_links: [] }), []);
});

test("findReportRepairLink picks by (run, shard) and refuses a duplicated declaration by name", () => {
  const ok = parseReportRepairLink(VALID_LINK);
  const found = findReportRepairLink([{ taskId: "t1", parses: [ok] }], REAL_RUN_ID, REAL_SHARD);
  assert.equal(found?.taskId, "t1");
  assert.equal(findReportRepairLink([{ taskId: "t1", parses: [ok] }], REAL_RUN_ID, "task:units:other"), null);
  assert.equal(findReportRepairLink([{ taskId: "t1", parses: [ok] }], "rep-other", null), null);
  const duplicated = findReportRepairLink([{ taskId: "t1", parses: [ok] }, { taskId: "t2", parses: [ok] }], REAL_RUN_ID, REAL_SHARD);
  assert.equal(duplicated?.parse.state, "invalid");
  assert.match(String(duplicated?.parse.reason), /not unique/);
});

// ── REAL CASE: the production carriers, from a FRESH PROCESS ───────────────────────────────

/** Is the production run carrier on disk? (gitignored runtime state — absent in a fresh checkout.) */
function realCarriersPresent() {
  if (!fs.existsSync(REAL_RUN_JSON)) return false;
  const attempts = path.join(path.dirname(REAL_RUN_JSON), "analyzer-attempts");
  return fs.existsSync(attempts) && fs.readdirSync(attempts).some((f) => f.endsWith(".json"));
}

/** The readiness axis's SECOND half, measured the way the producer measures it (same repository, same
 *  revision, `merge-base --is-ancestor`): `true` / `false` / `null` (undecidable — ⛔ never coerced).
 *  The real-carrier tests below state the reading that FOLLOWS from it instead of accepting whichever
 *  readiness state happens to appear. */
function repairRevisionInThisTree() {
  const out = spawnSync("git", ["merge-base", "--is-ancestor", VALID_LINK.owner.revision, "HEAD"], { cwd: REPO_ROOT, encoding: "utf8" });
  if (out.status === 0) return true;
  if (out.status === 1) return false;
  return null;
}

/** The codec-mismatch reading the two measurements imply. Only meaningful when this tree does NOT
 *  ship the declared codec — the callers check that first. */
function expectedReadiness() {
  const inTree = repairRevisionInThisTree();
  if (inTree === null) return { state: "repair-readiness-undecidable", nextAction: "measure-repair-readiness" };
  return inTree
    ? { state: "repair-superseded", nextAction: "redeclare-link" }
    : { state: "repair-not-ready", nextAction: "land-repair-revision" };
}

/**
 * A PRIVATE copy of the real carriers + the obligation task, with the link declared.
 *
 * ⛔ Why a copy and not the live tree: the arms below run `--emit`, which WRITES a projection
 * carrier, and a criterion that wrote into the workspace it is judging could not tell 「the chain
 * re-derived this」 from 「the chain remembered what it wrote last time」. The copy is byte-identical
 * for everything that is JUDGED, so the baseline digests in the evidence doc still apply.
 */
function fixtureWorkspace(tag, { withLink = true, withMeta = false, withParking = "not-evaluated" } = {}) {
  const root = makeTempRoot(`cab602-${tag}-`);
  const reportsSrc = path.join(REPO_ROOT, ".quay", "reports");
  const reportsDst = path.join(root, ".quay", "reports");
  fs.mkdirSync(path.join(reportsDst, "runs"), { recursive: true });
  fs.mkdirSync(path.join(reportsDst, "snapshots", "domain"), { recursive: true });
  fs.cpSync(path.join(reportsSrc, "runs", REAL_RUN_ID), path.join(reportsDst, "runs", REAL_RUN_ID), { recursive: true });
  const snapName = "dh-snap_45edb3696569fc09a19c190c3aaba936e1ce4c50d12923b0b10f8460556e5eee.json";
  fs.copyFileSync(path.join(reportsSrc, "snapshots", "domain", snapName), path.join(reportsDst, "snapshots", "domain", snapName));
  if (fs.existsSync(path.join(reportsSrc, "latest.json"))) fs.copyFileSync(path.join(reportsSrc, "latest.json"), path.join(reportsDst, "latest.json"));

  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  const taskSrc = path.join(REPO_ROOT, "tasks", "gap-domain-history-real-project-evaluation.md");
  const taskText = fs.readFileSync(taskSrc, "utf8");
  const end = taskText.startsWith("---") ? taskText.indexOf("\n---", 3) : -1;
  assert.ok(end > 0, "the obligation task must carry a frontmatter block");
  // ⛔ The BODY is copied byte for byte — only `extra.report_repair_links` is added, which is exactly
  // the change the task sanctions (the AC/DoD/status digests must therefore still match).
  const body = taskText.slice(end + 4);
  const fm = YAML.parse(taskText.slice(3, end)) ?? {};
  fm.extra = { ...(fm.extra ?? {}) };
  if (withLink) fm.extra.report_repair_links = [VALID_LINK];
  fs.writeFileSync(path.join(root, "tasks", "gap-domain-history-real-project-evaluation.md"), `---\n${YAML.stringify(fm)}---\n${body}`, "utf8");

  // A SYNTHETIC parking carrier in the private fixture — ⛔ the test never reads production runtime
  // state for this. It carries the production shape for this obligation: `not-evaluated` («the
  // parking record carries no readable reason»), which is NOT a parking.
  if (withParking !== null) {
    fs.writeFileSync(
      path.join(root, ".quay", "needs-human-parking-recheck.json"),
      JSON.stringify({ at: "2027-01-01T00:00:00.000Z", tasks: [{ id: "gap-domain-history-real-project-evaluation", state: withParking, judge: null, recordedReason: withParking === "still-blocked" ? "a human said: wait for compute" : null, currentHits: [], note: "fixture" }] }),
      "utf8",
    );
  }

  if (withMeta) {
    const fact = { name: "meta-driver", state: "verified", reason: "fixture", value: { scope: "report-repair-only", reportRepair: { runId: REAL_RUN_ID } } };
    fs.writeFileSync(path.join(root, ".quay", "meta-driver-round.jsonl"), JSON.stringify({ round: 0, run_id: "fixture", pid: 1, ts: new Date(Date.now() + 60_000).toISOString(), halted: false, facts: [fact] }) + "\n", "utf8");
  }
  return root;
}

const runScript = (args, root) => spawnSync(process.execPath, [SCRIPT, ...args, "--root", root], { encoding: "utf8" });

test("REAL cab602: unit 4 of corpus 10 re-derived, same bytes re-judged by the SHIPPING codec", (t) => {
  if (!realCarriersPresent()) return t.skip("cab602-carriers-absent");
  const root = fixtureWorkspace("emit");
  const runFile = path.join(root, ".quay", "reports", "runs", REAL_RUN_ID, "run.json");
  const before = fs.readFileSync(runFile);
  const attemptDir = path.join(path.dirname(runFile), "analyzer-attempts");
  const attemptsBefore = fs.readdirSync(attemptDir).sort();

  const first = runScript(["--emit", "--json"], root);
  assert.equal(first.status, 0, `--emit failed: ${first.stderr.slice(0, 1200)}`);
  const readingA = JSON.parse(first.stdout);
  const carrierPath = path.join(root, ".quay", "reports", "report-repair-reading.json");
  const carrierA = fs.readFileSync(carrierPath, "utf8");

  // ① the SCOPE is COMPUTED from the frozen corpus, not declared
  assert.equal(readingA.segments.rejudge.unitTaskCount, 4);
  assert.equal(readingA.segments.rejudge.corpusTaskCount, 10);
  assert.equal(readingA.segments.event.shardId, REAL_SHARD);
  assert.equal(readingA.segments.event.phase, "failed");
  assert.equal(readingA.segments.event.errorCode, "answer-count-contradicts-frozen");
  // ② the OWNER resolved against a real commit, not a string in the declaration
  assert.equal(readingA.segments.owner.state, "ok");
  assert.equal(readingA.segments.owner.revision, VALID_LINK.owner.revision);
  // ③ the SAME bytes were re-judged by the SHIPPING codec (zero model calls)
  assert.notEqual(readingA.segments.rejudge.outcome, "not-run", "the re-judgment must actually run");
  assert.equal(readingA.segments.rejudge.inputHash, "6fc52ecd836c9c298fa4f505024c7b780f1385c46891d27ee81ee4c23f7a9249");
  // ④ the state is the HONEST one for a tree that does not ship the repair, and the next action names
  //    exactly what must land. ⛔ `rejudge-passed` here would be a lie about this checkout. WHICH
  //    readiness state it is depends on the axis's second measurement (is the declared repair
  //    revision already an ancestor of HEAD?), so the expectation is COMPUTED here, not assumed —
  //    that is the whole point of gap-meta-evaluatereportrepairlink.
  assert.ok(
    ["repair-not-ready", "repair-superseded", "repair-readiness-undecidable", "rejudge-passed", "rejudge-refused"].includes(readingA.state),
    `unexpected state ${readingA.state}: ${readingA.reason}`,
  );
  // ④b the parking carrier MUST NOT be read as a parking unless it actually says so: this obligation's
  //     production entry is `not-evaluated` (「the parking record carries no readable reason」), and an
  //     unreadable record that silently became `awaiting-human` would park the obligation forever.
  assert.notEqual(readingA.state, "awaiting-human", "an `not-evaluated` parking record is NOT a parking (硬规则 3b)");
  if (readingA.state === "rejudge-passed" || readingA.state === "rejudge-refused") {
    // This checkout ships the repair's own codec ⇒ the verdict IS attributable to the repair.
    assert.equal(readingA.segments.rejudge.codecVersion, VALID_LINK.repair.codecVersion);
    assert.equal(readingA.segments.rejudge.attributable, true);
  } else {
    const readiness = expectedReadiness();
    assert.equal(readingA.state, readiness.state, `readiness reading disagrees with merge-base --is-ancestor: ${readingA.reason}`);
    assert.equal(readingA.nextAction.kind, readiness.nextAction);
    assert.equal(readingA.segments.rejudge.attributable, false);
    // ④c the criterion's OWN defect: a revision that is already an ancestor of this tree must never
    //     carry 「land that revision」 — that instruction cannot change what this tree ships.
    if (repairRevisionInThisTree() === true) assert.notEqual(readingA.nextAction.kind, "land-repair-revision");
  }

  // ⑤ a FRESH PROCESS reaches the same substantive state and next action (no parent memory)
  const second = runScript(["--emit", "--json"], root);
  assert.equal(second.status, 0, `--emit (second process) failed: ${second.stderr.slice(0, 1200)}`);
  const readingB = JSON.parse(second.stdout);
  assert.equal(readingB.state, readingA.state);
  assert.equal(readingB.nextAction.kind, readingA.nextAction.kind);
  assert.equal(readingB.segments.rejudge.outcome, readingA.segments.rejudge.outcome);
  // The projection is re-emitted from the SAME carriers, so every field but the producer's own clock
  // must be identical — and the carrier must still be ONE file, not a growing set.
  const strip = (text) => JSON.stringify({ ...JSON.parse(text), reading: { ...JSON.parse(text).reading, readingAt: null } });
  assert.equal(strip(fs.readFileSync(carrierPath, "utf8")), strip(carrierA), "re-running must not produce a DIFFERENT projection");
  assert.equal(fs.readdirSync(path.join(root, ".quay", "reports")).filter((f) => f.includes("report-repair")).length, 1, "scanning again must not duplicate the projection carrier");

  // ⑥ IMMUTABILITY: the failed run and its attempt ledger are untouched and NO second attempt
  //    appeared — the re-judgment spent nothing.
  assert.ok(before.equals(fs.readFileSync(runFile)), "the failed run.json must be byte-identical");
  assert.deepEqual(fs.readdirSync(attemptDir).sort(), attemptsBefore, "no new analyzer attempt may appear");
});

test("REAL cab602: a READABLE parking record is a parking; an unreadable one is not", (t) => {
  if (!realCarriersPresent()) return t.skip("cab602-carriers-absent");
  // The carrier this repo publishes for this obligation says `not-evaluated` («the parking record
  // carries no readable reason»). Reading that as 「parked」 would park the obligation forever — the
  // 硬规则 3b defect in its most expensive form. The SAME fixture with a readable `still-blocked`
  // record must flip to `awaiting-human`, so the two readings are provably different.
  const unreadableParking = fixtureWorkspace("park-unreadable", { withParking: "not-evaluated" });
  const a = JSON.parse(runScript(["--emit", "--json"], unreadableParking).stdout);
  assert.notEqual(a.state, "awaiting-human");
  assert.notEqual(a.nextAction.kind, "await-human");
  // …and it is the same readiness reading the axis implies (never 「land」 for a landed repair).
  if (["repair-not-ready", "repair-superseded", "repair-readiness-undecidable"].includes(a.state)) {
    assert.equal(a.nextAction.kind, expectedReadiness().nextAction);
  }

  const readableParking = fixtureWorkspace("park-still-blocked", { withParking: "still-blocked" });
  const b = JSON.parse(runScript(["--emit", "--json"], readableParking).stdout);
  assert.equal(b.state, "awaiting-human");
  assert.equal(b.nextAction.kind, "await-human");
  assert.match(b.reason, /still-blocked/);
});

test("REAL cab602: the criterion reports every arm, and its five controls each go red by name", (t) => {
  if (!realCarriersPresent()) return t.skip("cab602-carriers-absent");
  const root = fixtureWorkspace("check");
  const withMeta = runScript(["--check", "--json"], root);
  const parsed = JSON.parse(withMeta.stdout);
  const report = withMeta.stdout + withMeta.stderr;
  for (const name of ["LINK", "EVENT", "OBLIGATION", "OWNER", "SCOPE", "REJUDGE", "CONSUMPTION", "IMMUTABILITY", "CONTROLS"]) {
    assert.ok(parsed.arms.some((a) => a.name === name), `arm ${name} was not reported at all`);
  }
  // The seven arms that do NOT depend on a production meta round must all be green on the real
  // carriers — that is the substantive claim of this task.
  for (const name of ["LINK", "EVENT", "OBLIGATION", "OWNER", "SCOPE", "REJUDGE", "IMMUTABILITY"]) {
    const found = parsed.arms.find((a) => a.name === name);
    assert.equal(found.state, "ok", `${name} is ${found.state} on the real carriers: ${found.reason}`);
  }
  // CONSUMPTION is the ONE arm that needs the production consumer record; on a private copy it must
  // be RED and NAMED — ⛔ never silently green (that would be the 「自身回显」 this task forbids).
  const consumption = parsed.arms.find((a) => a.name === "CONSUMPTION");
  assert.equal(consumption.state, "failed", "a copy with no meta round must NOT report the consumer arm as satisfied");
  assert.match(String(consumption.reason), /reportRepair|meta round/);
  // …and the five injected defects must each be exercised by name.
  for (const control of ["link-unbound", "obligation-segment-dropped", "rawhash-tampered", "scope-substituted", "readiness-axis"]) {
    assert.match(JSON.stringify(parsed.arms.find((a) => a.name === "CONTROLS")), new RegExp(control), `control ${control} was not exercised`);
  }
  // The controls arm itself must be GREEN: each injected defect produced its own expected non-pass.
  assert.equal(parsed.arms.find((a) => a.name === "CONTROLS").state, "ok", `controls: ${parsed.arms.find((a) => a.name === "CONTROLS").reason}`);
  assert.ok(report.length > 0);
});
