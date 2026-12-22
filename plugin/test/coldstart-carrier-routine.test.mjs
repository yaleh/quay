// @test-group engine
// plugin/test/coldstart-carrier-routine.test.mjs — tasks/gap-meta-coldstart-carrier-standby-routine-missing
// (GOAL-920 / AC-994). The AC it settles: "in a workspace whose TRACKED goal criterion reads
// `.quay/report-goal-920-coldstart.json`, the quality driver's routine table carries a
// `coldstart-carrier` routine that INVOKES the existing producer and records `verified` only when
// the producer's OWN reader reads back `evaluated:true`; a producer that fails is recorded `failed`
// with the producer's own reason."
//
// THE GAP THIS FILE EXISTS FOR: the producer (`plugin/scripts/coldstart-warmup-carrier.ts`) landed and
// is measured (~55s + 2 real model calls per run), but `grep -c coldstart quality-gate-driver.ts` was
// 0 — every write of the carrier was a human typing `--run`, and the carrier is workspace-local
// runtime state a worker can only write inside its own worktree. So the production root never had a
// carrier and AC-994 read `not-evaluated` for 19 consecutive rounds.
//
// THE ARMS (each one is falsifiable on its own):
//   A  ASSEMBLY — the tracked demand assembles the routine INTO the driver's table; the SAME fixture
//      without the demand assembles nothing (negative control), and a criterion that merely MENTIONS
//      the path in prose is not a reader (position, not keyword).
//   A2 THREE-STATE DEMAND — a goals/ record whose frontmatter cannot be parsed is `unreadable`, and
//      the round records `failed` with zero producer calls (⛔ "could not read it" ≠ "nobody needs it").
//   B  CURRENT — a fresh, evaluated, cadence-declaring carrier whose `producerSha` IS the producer on
//      disk is read through the PRODUCER's reader and reported `current` with ZERO producer calls (a
//      55s / 2-model-call protocol is not re-paid).
//   B2 PRODUCER-STALE IS NOT CURRENT (task gap-meta-runcoldstartcarrierround) — the SAME carrier with
//      a `producerSha` that is not the producer on disk (stale, or absent) is NOT `current`: the round
//      falls through and RE-MEASURES, and the Fact carries `producerShaMatches:false` plus both shas.
//      An unreadable identity (`sha:null`) is likewise not a match (identity unproven ≠ confirmed).
//      Arms B + B2 together are the two-sided reading: the gate is not "always decline".
//   C  REFRESHED — a round invokes the (seam) producer, then reads the bytes back through the
//      producer's own reader and records `verified` only because THAT reader says evaluated:true.
//   D  PRODUCER FAILS ⇒ `failed`, ⛔ never `verified` — three named failure shapes: the REAL producer's
//      own `evaluated:false` arm (default invocation path, no seam), a producer that wrote nothing,
//      and a producer that threw.
//   D2 UNREADABLE IS NOT ABSENT — a carrier with the wrong schema, or no carrier at all, after a
//      reported write is `failed:carrier-unreadable` / `failed:...ABSENT`, so the round is judged by
//      the producer's reader rather than by a local JSON.parse.
//   E  KILL SWITCH — `enabled:false` records `disabled` and calls nothing.
//   F  HALT — gates the spawn, not the routine track: `not-evaluated`, zero calls.
//   G  RATE LIMIT — a second round inside the interval is `not-due` with zero calls (the window is a
//      rate limiter: a persistent failure must not become a per-round 55s duty cycle).
//   H  ONE CARRIER, ONE PATH — this module's `CARRIER_REL` is the producer's own `COLDSTART_CARRIER_FILE`,
//      and `PRODUCER_REPO_REL` is the producer's own `COLDSTART_PRODUCER_REL` (a second literal would
//      drift silently); the identity gate ④ compares against is the `git hash-object` of exactly that
//      file (position, not a second hash site).
//
// Run: scripts/test.sh plugin/test/coldstart-carrier-routine.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { makeTmpDir } from "./helpers/tmp-workspace.mjs";
import { qualityGateRoutines } from "../scripts/quality-gate-driver.ts";
import {
  CARRIER_REL,
  DEFAULT_INTERVAL_MINUTES,
  PRODUCER_REPO_REL,
  ROUTINE_NAME,
  coldstartCarrierRoutineFromConfig,
  producerIdentityOnDisk,
} from "../scripts/coldstart-carrier-routine.ts";
// The demand judgement is the SHARED reader (goal-carrier-demand.ts), bound here to this routine's
// carrier exactly as the routine itself binds it — semantic-dedup-scan finding
// `carrier-demand-reader-triplicate` (⛔ no per-module copy of the three-state judgement).
import { readGoalCarrierDemand } from "../scripts/goal-carrier-demand.ts";
import {
  COLDSTART_CARRIER_FILE,
  COLDSTART_CARRIER_GOAL,
  COLDSTART_CARRIER_SCHEMA,
  COLDSTART_PRODUCER_REL,
  readColdstartCarrier,
  readProducerSha,
} from "../scripts/coldstart-warmup-carrier.ts";
import { ROUTINE_LAST_RUN_REL, writeLastRun } from "../scripts/probe-routine.ts";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const PERSISTED = Date.now;

/** The producer's identity ON DISK, read through the PRODUCER'S OWN function. The fixture must
 *  declare the producer that actually exists — gate ④ now REFUSES `current` otherwise, so a
 *  hard-coded sha here would make arm B assert the defect instead of the fix. */
const PRODUCER_SHA = readProducerSha().sha;
/** A 40-hex blob id that is NOT the producer on disk (the AC's own construction). */
const STALE_SHA = PRODUCER_SHA === "0".repeat(40) ? "1".repeat(40) : "0".repeat(40);

// ── fixtures ─────────────────────────────────────────────────────────────────────────────────────

/** A workspace with a TRACKED-SHAPED goal record whose `criterion` reads the cold-start carrier.
 *  `demand:false` leaves the goals/ directory without such a criterion (the assembly input gone). */
function makeWorkspace({ demand = true, config = null } = {}) {
  const root = makeTmpDir("coldstart-carrier-");
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  if (demand) {
    fs.writeFileSync(
      path.join(root, "goals", "AC-994-fixture.md"),
      [
        "---",
        "id: AC-994",
        "title: fixture criterion that reads the cold-start carrier",
        "status: active",
        "kind: criterion",
        "goal: GOAL-920",
        `criterion: "node -e \\"require('fs').statSync('${CARRIER_REL}')\\""`,
        "---",
        "",
        "fixture body",
        "",
      ].join("\n"),
      "utf8",
    );
  }
  if (config !== null) fs.writeFileSync(path.join(root, ".quay", "config.yml"), config, "utf8");
  return root;
}

/** A carrier document of the producer's OWN schema. It is fixture DATA (the producer's own protocol
 *  needs a real model host), but it is only ever READ here through the producer's reader — the round's
 *  judgement is never re-implemented in this file. */
function carrierDocument({ evaluated = true, generatedAt = new Date().toISOString(), intervalMinutes = DEFAULT_INTERVAL_MINUTES, schema = COLDSTART_CARRIER_SCHEMA, reason = null, producerSha = PRODUCER_SHA } = {}) {
  return {
    schema,
    goal: COLDSTART_CARRIER_GOAL,
    generatedAt,
    producerBinding: {
      script: PRODUCER_REPO_REL,
      producerSha,
      shaReason: null,
      hashedAt: generatedAt,
      producedBy: "coldstart-warmup-carrier",
      producedAt: generatedAt,
      intervalMinutes,
    },
    benchmark: { batchSize: 10, concurrencyTested: [4, 8, 16], workspacesPerRun: 2, scale: { callSource: "controlled-drain", sectionsPerWorkspace: 160 }, production: null },
    warmup: { allWorkspaces: evaluated, complete: evaluated, fairnessVerified: evaluated, restartVerified: evaluated, reasons: [], workspaces: [], fairness: null, restart: null },
    partialAccess: { availableDuringWarmup: evaluated, promotedToLatestOnlyWhenComplete: evaluated, reasons: [], preview: null, latest: null },
    report: { actualClaudeMapReduce: evaluated, citationsValidated: evaluated, reasons: [], runId: null, reportId: null, snapshotId: null, source: null, modelCalls: null, servedModel: null, coverage: null, citations: null },
    runs: [],
    evaluated,
    reason,
  };
}

function seedCarrier(root, doc = carrierDocument()) {
  fs.writeFileSync(path.join(root, CARRIER_REL), JSON.stringify(doc, null, 2) + "\n", "utf8");
}

/** The quality driver's non-injected options. Only the interval fields are read while the TABLE is
 *  built (the rest are read inside `run()` of routines this file never executes). */
function baseOpts() {
  return {
    planCmd: null, judgeArgv: null, judgmentCmd: null, resourceGateArgv: null,
    identityCmd: null, lineageCmd: null, deletionCmd: null, archJudgeArgv: null,
    poolJudgeIntervalMinutes: 10, judgmentIntervalMinutes: 30, archReviewIntervalMinutes: 60,
    packagingCheckCmd: null, packagingGapWorkerCmd: null, packagingGapWorkerTimeoutMs: 900_000,
    packagingHygieneIntervalMinutes: 60,
    archGapWorkerCmd: null, archGapWorkerTimeoutMs: 900_000,
  };
}

/** Build the driver's routine table the way `main()` does: assemble from the workspace (with any
 *  round seams the arm injects — the production assembly passes NONE), then inject the routine
 *  (see quality-gate-driver.ts's `coldstartCarrierRoutine: coldstartCarrier.routine`). */
function table(root, opts = {}) {
  const assembled = coldstartCarrierRoutineFromConfig(root, opts);
  const routines = qualityGateRoutines(root, assembled.routine
    ? { ...baseOpts(), coldstartCarrierRoutine: assembled.routine }
    : baseOpts());
  return { assembled, routines, entry: routines.find((r) => r.name === ROUTINE_NAME) ?? null };
}

/** A producer seam that fails loudly if the round spends the protocol: every arm that must NOT run
 *  the producer uses it, so "zero runs" is observed rather than assumed. */
function forbiddenProducer() {
  let calls = 0;
  return {
    calls: () => calls,
    run: async () => {
      calls += 1;
      throw new Error("the producer must not be invoked in this arm");
    },
  };
}

const RESULT = (fields) => ({ evaluated: false, written: false, path: "", carrier: null, error: null, ...fields });

// ── H: one carrier, one path ────────────────────────────────────────────────────────────────────
test("H — the routine's carrier path and producer path are the producer's OWN constants", async () => {
  assert.equal(CARRIER_REL, COLDSTART_CARRIER_FILE.split(path.sep).join("/"),
    "the routine must name the producer's carrier, not a second literal");
  assert.equal(PRODUCER_REPO_REL, COLDSTART_PRODUCER_REL,
    "the routine must name the producer module the producer itself declares");
  assert.ok(fs.existsSync(path.join(REPO_ROOT, PRODUCER_REPO_REL)), `the named producer must exist: ${PRODUCER_REPO_REL}`);
  assert.ok(fs.existsSync(path.join(REPO_ROOT, "plugin", "scripts", "coldstart-carrier-routine.ts")), "this module is a real tracked file");

  // The identity gate ④ compares against is `git hash-object` of the file PRODUCER_REPO_REL names —
  // read independently here, so a drifted literal (40 hex from another file) cannot pass as a match.
  const identity = await producerIdentityOnDisk();
  assert.match(String(identity.sha), /^[0-9a-f]{40}$/, `the producer identity must be a blob id; got ${JSON.stringify(identity)}`);
  const fromLiteral = execFileSync("git", ["hash-object", path.join(REPO_ROOT, PRODUCER_REPO_REL)], { encoding: "utf8" }).trim();
  assert.equal(identity.sha, fromLiteral,
    "producerIdentityOnDisk must hash the module PRODUCER_REPO_REL names (one literal, one file)");
});

// ── A: assembly, and the negative control ───────────────────────────────────────────────────────
test("A — the tracked demand puts coldstart-carrier into the driver's table; no demand puts nothing", () => {
  const root = makeWorkspace();
  const demand = readGoalCarrierDemand(root, CARRIER_REL);
  assert.equal(demand.state, "present", `the fixture's tracked criterion must be the assembly input, got ${JSON.stringify(demand)}`);
  assert.deepEqual(demand.files, ["AC-994-fixture.md"]);

  const { assembled, entry } = table(root);
  assert.ok(assembled.routine, "a tracked demand ⇒ the routine is default-assembled (no config section needed)");
  assert.equal(assembled.routine.name, ROUTINE_NAME);
  assert.equal(ROUTINE_NAME, "coldstart-carrier", "the AC names this routine");
  assert.equal(assembled.enabled, true);
  assert.ok(entry, `the driver's routine table must carry "${ROUTINE_NAME}"`);
  assert.equal(typeof entry.run, "function");
  assert.equal(entry.schedule.kind, "interval");
  assert.equal(entry.schedule.minutes, DEFAULT_INTERVAL_MINUTES);
});

test("A-negative — without the tracked demand neither the routine nor a table entry exists", () => {
  const root = makeWorkspace({ demand: false });
  const { assembled, entry } = table(root);
  assert.equal(assembled.routine, null, "no demand and no section ⇒ nothing is assembled (off by default)");
  assert.equal(entry, null, `the table must not carry "${ROUTINE_NAME}" — got ${JSON.stringify(entry && entry.name)}`);
  assert.equal(assembled.demand, "absent");

  // A criterion that merely MENTIONS the path in prose (origin/expect) is not a reader (硬规则 2).
  fs.writeFileSync(
    path.join(root, "goals", "AC-995-prose.md"),
    ["---", "id: AC-995", "title: prose mention", "status: draft", "kind: criterion", "goal: GOAL-920",
      'criterion: "node -e \\"process.exit(0)\\""', "---", "", `origin: someone once read ${CARRIER_REL} by hand`, ""].join("\n"),
    "utf8",
  );
  assert.equal(readGoalCarrierDemand(root, CARRIER_REL).state, "absent",
    "a path in the origin paragraph is not a criterion that reads it — position, not keyword");
});

// ── A2: unreadable demand is its own value, and it is VISIBLE ───────────────────────────────────
test("A2 — an unparseable goals/ record reads as unreadable ⇒ assembled, and the round fails with zero calls", async () => {
  const root = makeWorkspace({ demand: false });
  // The record NAMES the carrier (so it is a candidate reader) but its frontmatter cannot be parsed.
  fs.writeFileSync(
    path.join(root, "goals", "AC-996-broken.md"),
    `---\nid: AC-996\ncriterion: [unterminated ${CARRIER_REL}\n---\n`,
    "utf8",
  );

  assert.equal(readGoalCarrierDemand(root, CARRIER_REL).state, "unreadable",
    "an unparseable declaration is not an absent one (硬规则 3b)");
  const producer = forbiddenProducer();
  const { assembled, entry } = table(root, { runProducer: producer.run });
  assert.ok(entry, "an unreadable demand still assembles the routine, so the outage is observable");

  const facts = await entry.run();
  assert.equal(facts[0].state, "failed");
  assert.equal(facts[0].value.outcome, "failed");
  assert.match(facts[0].reason, /demand could not be read/);
  assert.equal(producer.calls(), 0, "a failed declaration must not spend the protocol");
});

// ── B: a fresh, cadence-declaring measurement is not re-produced ────────────────────────────────
test("B — a fresh evaluated carrier that declares this cadence is reported current, bytes untouched", async () => {
  const root = makeWorkspace();
  seedCarrier(root);
  // The precondition is read through the PRODUCER's own reader — the fixture must be a real carrier.
  assert.equal(readColdstartCarrier(root).state, "ok", "precondition: the producer's reader accepts the fixture");

  const file = path.join(root, CARRIER_REL);
  const before = fs.readFileSync(file, "utf8");
  const producer = forbiddenProducer();
  const { entry } = table(root, { runProducer: producer.run });
  const facts = await entry.run();
  const fact = facts[0];

  assert.equal(fact.state, "verified", `got ${fact.state}: ${fact.reason}`);
  assert.equal(fact.value.action, "current", `a carrier younger than the interval must not re-run the protocol; got ${fact.value.action}: ${fact.reason}`);
  assert.equal(fact.value.evaluated, true);
  assert.equal(producer.calls(), 0, "a 55s / 2-model-call protocol must not be paid for a current carrier");
  assert.equal(fs.readFileSync(file, "utf8"), before, "the carrier bytes must be untouched");

  // The cadence is part of the judgement: a carrier declaring a DIFFERENT interval is not "current"
  // for this routine (it was produced by a producer wired to another cadence) — it goes to the
  // durable window instead, which is not due ⇒ zero calls as well, but a named non-current answer.
  seedCarrier(root, carrierDocument({ intervalMinutes: DEFAULT_INTERVAL_MINUTES * 2 }));
  const other = (await entry.run())[0];
  assert.notEqual(other.value.action, "current", `a carrier declaring another cadence must not read as current; got ${other.value.action}`);
  assert.equal(producer.calls(), 0, "the durable window (arm G) still holds the spender");
});

// ── B2: PRODUCER IDENTITY — the readings must come from the producer that is on disk NOW ─────────
test("B2 — a fresh carrier whose producerSha is NOT the producer on disk is not current: the round re-measures", async () => {
  // The defect (task gap-meta-runcoldstartcarrierround): age + cadence alone let a carrier written by
  // OLDER code answer `current` forever, so the mechanism claimed to keep the readings fresh while
  // every criterion reading them stayed not-evaluated.
  for (const [label, declaredSha] of [["a stale 40-hex sha", STALE_SHA], ["no declared sha (null)", null]]) {
    const root = makeWorkspace();
    seedCarrier(root, carrierDocument({ producerSha: declaredSha }));
    assert.equal(readColdstartCarrier(root).state, "ok", `${label}: precondition — the producer's reader accepts the fixture`);

    let calls = 0;
    const { entry } = table(root, {
      runProducer: async (workspaceRoot) => {
        calls += 1;
        seedCarrier(workspaceRoot, carrierDocument()); // the real producer would write ITS OWN identity
        return RESULT({ evaluated: true, written: true, path: path.join(workspaceRoot, CARRIER_REL) });
      },
    });
    const fact = (await entry.run())[0];

    assert.equal(calls, 1, `${label}: a producer-stale carrier must NOT suppress the protocol — got ${fact.value.action}: ${fact.reason}`);
    assert.notEqual(fact.value.action, "current", `${label}: freshness decided without the producer identity is the defect`);
    assert.equal(fact.value.action, "refreshed", `${label}: the round must fall through to the run path; got ${fact.reason}`);
    assert.equal(fact.value.producerShaMatches, false, `${label}: the mismatch must stay observable in the Fact`);
    assert.equal(fact.value.producerShaDeclared, declaredSha, `${label}: the carrier's own claim must be recorded`);
    assert.equal(fact.value.producerShaOnDisk, PRODUCER_SHA, `${label}: the ON-DISK identity must be recorded`);
  }
});

test("B3 — an UNREADABLE producer identity is not a match (identity unproven ≠ identity confirmed)", async () => {
  const root = makeWorkspace();
  seedCarrier(root); // declares the real producer sha, fresh, cadence-correct
  let calls = 0;
  const reason = "git hash-object exited 128: fatal: not a git repository";
  const { entry } = table(root, {
    readProducerSha: async () => ({ sha: null, reason }),
    runProducer: async (workspaceRoot) => {
      calls += 1;
      seedCarrier(workspaceRoot, carrierDocument());
      return RESULT({ evaluated: true, written: true, path: path.join(workspaceRoot, CARRIER_REL) });
    },
  });
  const fact = (await entry.run())[0];

  assert.equal(calls, 1, `an unreadable identity must not be folded into 「current」; got ${fact.value.action}: ${fact.reason}`);
  assert.notEqual(fact.value.action, "current");
  assert.equal(fact.value.producerShaMatches, false, "both sides must be non-null for a match");
  assert.equal(fact.value.producerShaOnDisk, null);
  assert.equal(fact.value.producerShaReason, reason, "WHY the identity could not be read must not be swallowed (硬规则 3b)");
});

// ── B4: the identity STATE CHANGE bypasses the durable window ONCE (AC-1023) ───────────────────
// The production reading this arm encodes (2026-12-20): carrier declares `1f5687…`, the producer on
// disk is `cad127…`, the last attempt was 1060m ago and 1440m still to wait ⇒ the old round answered
// `not-due` and the stale carrier stayed unjudgeable for ~13.5h. A new producer blob is a STATE
// CHANGE, not a clock: it must re-measure now, and the SAME observation must stay rate-limited.
test("producer-identity mismatch bypasses the durable window once, and the same blob is rate-limited", async () => {
  const root = makeWorkspace();
  let clock = 1_800_000_000_000;
  const lastRunPath = path.join(root, ROUTINE_LAST_RUN_REL);
  const DECLARED = "a".repeat(40); // what the carrier claims — not the producer on disk
  const BLOB_1 = "b".repeat(40);
  const BLOB_2 = "c".repeat(40);
  let onDisk = BLOB_1;
  let calls = 0;
  // The protocol itself is a seam (55s + 2 real model calls). It writes nothing, so ⑥ judges the
  // BYTES ALREADY ON DISK through the producer's own reader — identity stays the only variable.
  const runProducer = async () => {
    calls += 1;
    return RESULT({ evaluated: true, written: true });
  };
  seedCarrier(root, carrierDocument({ generatedAt: new Date(clock).toISOString(), producerSha: DECLARED }));
  // The last attempt was 60s ago — deep inside the 1440m durable window, i.e. the interval alone
  // would answer `not-due` (this is the AC's exact construction).
  writeLastRun(lastRunPath, ROUTINE_NAME, clock - 60_000);

  const { entry } = table(root, { now: () => clock, runProducer, readProducerSha: async () => ({ sha: onDisk, reason: null }) });

  // ① a NEW mismatch bypasses the window ONCE and the producer runs exactly once
  const first = (await entry.run())[0];
  assert.equal(calls, 1, `a producer-identity mismatch must not be swallowed by the interval; got ${first.value.action}: ${first.reason}`);
  assert.equal(first.value.action, "refreshed");
  assert.equal(first.value.windowBypass, "producer-identity", "a state-change bypass must not share a shape with 「the interval elapsed」");
  assert.equal(first.value.producerShaMatches, false);
  assert.equal(first.value.producerShaDeclared, DECLARED);
  assert.equal(first.value.producerShaOnDisk, BLOB_1);

  // ② the SAME reading is rate-limited: inside the window, nothing spawns again
  clock += 60_000;
  const second = (await entry.run())[0];
  assert.equal(second.value.action, "not-due", `the same blob must stay rate-limited; got ${second.value.action}: ${second.reason}`);
  assert.equal(second.value.windowBypass, null);
  assert.equal(calls, 1, "the SAME producer blob must not bypass the window twice");

  // ③ a THIRD blob on disk is a NEW observation ⇒ bypasses again (cumulative spawn 2)
  onDisk = BLOB_2;
  clock += 60_000;
  const third = (await entry.run())[0];
  assert.equal(third.value.action, "refreshed", `a new producer blob must re-measure; got ${third.value.action}: ${third.reason}`);
  assert.equal(third.value.windowBypass, "producer-identity");
  assert.equal(third.value.producerShaOnDisk, BLOB_2);
  assert.equal(calls, 2);

  // ④ positive control — a carrier that BINDS the producer on disk is `current`, zero spawn: the
  //    bypass is not 「always run」.
  seedCarrier(root, carrierDocument({ generatedAt: new Date(clock).toISOString(), producerSha: BLOB_2 }));
  clock += 60_000;
  const fourth = (await entry.run())[0];
  assert.equal(fourth.value.action, "current", `a matching carrier must stay free; got ${fourth.value.action}: ${fourth.reason}`);
  assert.equal(fourth.value.producerShaMatches, true);
  assert.equal(calls, 2, "`current` must spend nothing");
});

// ── B5: the SECOND due clock (forceDue) — the same reading, before the driver invokes the round ──
// Without it the bypass lives only INSIDE a round the driver may not call for a whole interval (the
// measured 8.5h zero-re-measure shape), i.e. it is unreachable in production.
test("forceDue — a producer-identity mismatch forces, a match does not, unreadable is unevaluated, and off/bad sections carry no predicate", async () => {
  // ① mismatch ⇒ forced + evaluated, with a named reason
  const mismatchRoot = makeWorkspace();
  seedCarrier(mismatchRoot, carrierDocument({ producerSha: "a".repeat(40) }));
  const mismatchEntry = table(mismatchRoot).entry;
  assert.equal(typeof mismatchEntry.forceDue, "function", "an ENABLED routine must carry the second due clock");
  const mismatch = await mismatchEntry.forceDue();
  assert.equal(mismatch.forced, true);
  assert.equal(mismatch.evaluated, true);
  assert.match(String(mismatch.reason), /producer identity mismatch/, "a forced reading must NAME why");

  // ② match ⇒ evaluated, NOT forced
  const matchRoot = makeWorkspace();
  seedCarrier(matchRoot, carrierDocument({ producerSha: PRODUCER_SHA }));
  const match = await table(matchRoot).entry.forceDue();
  assert.equal(match.forced, false);
  assert.equal(match.evaluated, true);
  assert.equal(match.reason, null, "「judged, no force」 names no reason");

  // ③ identity unreadable (sha:null) ⇒ NOT 「judged, no force」 (硬规则 3b)
  const reason = "git hash-object exited 128: fatal: not a git repository";
  const unreadable = await table(matchRoot, { readProducerSha: async () => ({ sha: null, reason }) }).entry.forceDue();
  assert.equal(unreadable.forced, false);
  assert.equal(unreadable.evaluated, false, "an unreadable identity must not read as a judged non-forcing predicate");
  assert.equal(unreadable.reason, reason);

  // ④ no carrier at all ⇒ the same 「could not judge」 value
  const none = await table(makeWorkspace()).entry.forceDue();
  assert.equal(none.forced, false);
  assert.equal(none.evaluated, false, "a round with no carrier to judge is not a round with nothing to force");

  // ⑤ the kill switch and a bad section are OBSERVABLE states, not state changes: no predicate
  const offRoot = makeWorkspace({ config: "loop:\n  coldstart_carrier:\n    enabled: false\n" });
  assert.equal(table(offRoot).entry.forceDue, undefined, "enabled:false must not carry a force-due predicate");
  const badRoot = makeWorkspace({ config: "loop:\n  coldstart_carrier:\n    enabled: true\n    interval: 1m\n" });
  assert.equal(table(badRoot).entry.forceDue, undefined, "a refused section must not carry a force-due predicate");
});

// ── C: the round invokes the producer and judges the BYTES IT WROTE BACK ────────────────────────
test("C — one round invokes the producer once and records verified because the producer's reader says so", async () => {
  const root = makeWorkspace();
  let calls = 0;
  const wrote = carrierDocument();
  const runProducer = async (workspaceRoot, intervalMinutes) => {
    calls += 1;
    assert.equal(workspaceRoot, root, "the producer must be invoked on the workspace under judgement");
    assert.equal(intervalMinutes, DEFAULT_INTERVAL_MINUTES, "the routine must hand its own cadence to the producer");
    seedCarrier(workspaceRoot, wrote);
    return RESULT({ evaluated: true, written: true, path: path.join(workspaceRoot, CARRIER_REL), carrier: wrote });
  };
  const { entry } = table(root, { runProducer });

  const fact = (await entry.run())[0];
  assert.equal(calls, 1);
  assert.equal(fact.name, ROUTINE_NAME);
  assert.equal(fact.state, "verified", `got ${fact.state}: ${fact.reason}`);
  assert.equal(fact.value.action, "refreshed");
  assert.equal(fact.value.outcome, "ran-with-clusters");
  assert.equal(fact.value.evaluated, true);
  // The reading fields come from the document the PRODUCER'S READER returned, not from the seam's
  // own return value (the seam here deliberately returns no reading fields beyond the result shape).
  assert.equal(fact.value.generatedAt, wrote.generatedAt);
  assert.equal(fact.value.producerSha, wrote.producerBinding.producerSha);
  assert.equal(fact.value.intervalMinutesDeclared, DEFAULT_INTERVAL_MINUTES);
});

// ── D: producer failure is NEVER verified (AC2) ────────────────────────────────────────────────
test("D — the REAL producer's evaluated:false arm ⇒ failed with the producer's own reason", async () => {
  const root = makeWorkspace();
  // NO producer seam: this arm goes through the DEFAULT invocation (dynamic import of the real
  // producer) and only switches its two arms off, so the assertion is about the wiring, not a double.
  // ⛔ The producer's own two arms are what cost ~55s + 2 real model calls; the no-arm protocol still
  //    writes the carrier and is the producer's OWN false-reading path.
  const { entry } = table(root, { producerOptions: { runScale: false, runProduction: false, log: () => {} } });
  const fact = (await entry.run())[0];

  assert.equal(fs.existsSync(path.join(root, CARRIER_REL)), true, "the producer DID write a carrier — 「written」 is the whole trap");
  const readBack = readColdstartCarrier(root);
  assert.equal(readBack.state, "ok");
  assert.equal(readBack.carrier.evaluated, false, "the producer's own reading is false without its arms");

  assert.equal(fact.state, "failed", `an evaluated:false carrier must never be recorded verified; got ${fact.state}: ${fact.reason}`);
  assert.notEqual(fact.value.action, "current");
  assert.equal(fact.value.outcome, "failed");
  assert.ok(fact.reason.includes(readBack.carrier.reason), "the round must carry the PRODUCER's own reason, not a re-worded one");
  assert.equal(fact.value.evaluated, false);
  // The attempt is recorded — a rate limiter, not a success ledger.
  const lastRun = JSON.parse(fs.readFileSync(path.join(root, ".quay", "routine-last-run.json"), "utf8"));
  assert.equal(typeof lastRun[ROUTINE_NAME], "number");
});

test("D2 — a producer that wrote nothing (its NOT-EVALUATED arm) ⇒ failed, never verified", async () => {
  const root = makeWorkspace();
  const { entry } = table(root, { runProducer: async () => RESULT({ written: false, error: "protocol aborted before a complete reading" }) });
  const fact = (await entry.run())[0];

  assert.equal(fact.state, "failed", `got ${fact.state}: ${fact.reason}`);
  assert.equal(fact.value.outcome, "failed");
  assert.match(fact.reason, /protocol aborted before a complete reading/);
  assert.equal(fact.value.written, false);
  assert.equal(fs.existsSync(path.join(root, CARRIER_REL)), false, "nothing was written and nothing is claimed");
});

test("D3 — a producer that throws ⇒ failed with that error (the attempt is still recorded)", async () => {
  const root = makeWorkspace();
  const { entry } = table(root, { runProducer: async () => { throw new Error("launcher unavailable"); } });
  const fact = (await entry.run())[0];

  assert.equal(fact.state, "failed");
  assert.match(fact.reason, /launcher unavailable/);
  const lastRun = JSON.parse(fs.readFileSync(path.join(root, ".quay", "routine-last-run.json"), "utf8"));
  assert.equal(typeof lastRun[ROUTINE_NAME], "number", "the attempt is recorded even when the producer could not be invoked");
});

// ── D2-carrier: the verdict comes from the PRODUCER'S READER, not a local JSON.parse ────────────
test("D4 — a reported write whose carrier is unreadable / absent / wrong-schema ⇒ failed with a named carrier state", async () => {
  const cases = [
    {
      label: "absent",
      write: null,
      expect: /ABSENT/,
    },
    {
      label: "unreadable",
      write: (root) => fs.writeFileSync(path.join(root, CARRIER_REL), "not json at all", "utf8"),
      expect: /unreadable/,
    },
    {
      // evaluated:true but NOT the producer's schema: a local `JSON.parse` + `evaluated === true`
      // check would pass this; the producer's own reader must reject it.
      label: "wrong schema",
      write: (root) => seedCarrier(root, carrierDocument({ schema: "someone-elses/v1", evaluated: true })),
      expect: /unreadable/,
    },
  ];
  for (const c of cases) {
    const root = makeWorkspace();
    const { entry } = table(root, {
      runProducer: async () => {
        if (c.write) c.write(root);
        return RESULT({ evaluated: true, written: true, path: path.join(root, CARRIER_REL) });
      },
    });
    const fact = (await entry.run())[0];
    assert.equal(fact.state, "failed", `${c.label}: got ${fact.state}: ${fact.reason}`);
    assert.match(fact.reason, c.expect, `${c.label}: the reason must name the carrier state the producer's reader returned; got ${fact.reason}`);
    assert.equal(fact.value.outcome, "failed");
  }
});

// ── E: the kill switch is observable and spends nothing ────────────────────────────────────────
test("E — enabled:false records not-evaluated:disabled and invokes nothing", async () => {
  const root = makeWorkspace({ config: "loop:\n  coldstart_carrier:\n    enabled: false\n" });
  const producer = forbiddenProducer();
  const { assembled, entry } = table(root, { runProducer: producer.run });
  assert.ok(assembled.routine, "a declared (disabled) section must still assemble — the kill switch is observable");
  assert.equal(assembled.enabled, false);

  const fact = (await entry.run())[0];
  assert.equal(fact.state, "not-evaluated");
  assert.equal(fact.value.outcome, "disabled");
  assert.match(fact.reason, /disabled/);
  assert.equal(producer.calls(), 0, "a disabled round must not spend a 55s / 2-model-call protocol");
  assert.equal(fs.existsSync(path.join(root, CARRIER_REL)), false);
});

// ── F: halt gates the spawn, not the routine track ────────────────────────────────────────────
test("F — a halted round records not-evaluated and invokes nothing", async () => {
  const root = makeWorkspace();
  const producer = forbiddenProducer();
  const { entry } = table(root, { runProducer: producer.run });
  const fact = (await entry.run({ halted: true }))[0];

  assert.equal(fact.state, "not-evaluated");
  assert.equal(fact.value.outcome, "unknown", "halted is not a scan result — the venue's `unknown` value");
  assert.match(fact.reason, /halted/);
  assert.equal(producer.calls(), 0);
});

// ── G: the durable window rate-limits the protocol ────────────────────────────────────────────
test("G — a second round inside the interval is not-due with zero producer calls", async () => {
  const root = makeWorkspace();
  let clock = PERSISTED();
  let calls = 0;
  let mode = "seed";
  const runProducer = async (workspaceRoot) => {
    calls += 1;
    if (mode === "fail") return RESULT({ written: false, error: "nope" });
    seedCarrier(workspaceRoot, carrierDocument({ intervalMinutes: null }));
    return RESULT({ evaluated: true, written: true });
  };
  const { entry } = table(root, { now: () => clock, runProducer });

  const first = (await entry.run())[0];
  assert.equal(first.state, "verified", `precondition: the first round runs; got ${first.state}: ${first.reason}`);
  assert.equal(calls, 1);

  // The carrier declares NO cadence, so `current` cannot fire — the DURABLE WINDOW is what must hold
  // the second round. (With a cadence-declaring carrier, arm B's `current` path answers instead.)
  const mtimeBefore = fs.statSync(path.join(root, CARRIER_REL)).mtimeMs;
  clock += DEFAULT_INTERVAL_MINUTES * 60_000 - 1000;
  const second = (await entry.run())[0];
  assert.equal(second.state, "not-evaluated", `got ${second.state}: ${second.reason}`);
  assert.equal(second.value.action, "not-due");
  assert.equal(second.value.outcome, "not-due");
  assert.equal(calls, 1, "the durable window must hold the protocol inside the interval");
  assert.equal(fs.statSync(path.join(root, CARRIER_REL)).mtimeMs, mtimeBefore, "the carrier was not rewritten");

  // The window is a RATE LIMITER, not a success ledger: a FAILED attempt also advances it.
  mode = "fail";
  clock += 2000;
  const failing = (await entry.run())[0];
  assert.equal(failing.state, "failed", `after the window elapses the round is attempted again; got ${failing.state}: ${failing.reason}`);
  assert.equal(calls, 2);
  clock += 1000;
  const fourth = (await entry.run())[0];
  assert.equal(fourth.value.action, "not-due", `a failed attempt must still rate-limit; got ${fourth.value.action}: ${fourth.reason}`);
  assert.equal(calls, 2, "a failed attempt must not re-spend the protocol inside the interval");
});
