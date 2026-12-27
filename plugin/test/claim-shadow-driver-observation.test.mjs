// @test-group engine
// GOAL-926 AC-1039 carrier — `plugin/test/claim-shadow-driver-observation.test.mjs`.
//
//   goal: GOAL-926 · AC-1039 (status: draft) ·
//   criterion (verbatim from goals/AC-1039-*.md): `node --test plugin/test/claim-shadow-driver-observation.test.mjs`
//   AC-1039 expect: "PASS only when the Worker Driver shadow observer compares the real dispatch decision
//   with the Claim-backed decision, records bounded useful counters/evidence, performs no Claim
//   write/reclaim/release or second Claim, and cannot alter selection or block spawn."
//
// WHAT THIS FILE MEASURES — and what it does NOT.
//
//   This is the READ-ONLY observation carrier for the Worker Driver's dispatch decision. The two sides
//   are BOTH taken from production decision machines, over one fixture world:
//
//     · the REAL DISPATCH DECISION = the production dispatch chain a resident driver runs —
//       `readyPoolCheck` (source, in-flight subtracted) → `shuffle` → `applyTaskFilters`
//       (driver-filters' composable predicates, with the production filter TRACE) → `runSelectorWorker`
//       (production selector runner + `parseSelectorOutput`). The per-candidate reading says whether
//       the candidate survives the pool and the predicates, and which candidate the selector spawned.
//     · the CLAIM-BACKED DECISION = the production claim decision `decideSnapshotOnly` (which calls the
//       production `decideClaim`), bound to a content-addressed revision over the LIVE ledger entries.
//       Liveness is the production `splitLedgerByLiveness` over the carrier's real marker refs.
//
//   The shadow observer compares the two, per candidate, into a BOUNDED record set with complete
//   counters. It is DETACHED from the dispatch step: the spawn consumes the decision computed BEFORE
//   observation, so neither a throwing nor a never-settling observer can change what is dispatched or
//   delay it. ⛔ It is NOT wired into `plugin/scripts/worker-driver.ts` (AC-1039/e is an inventory of
//   the decision path, with a positive control); this file is a carrier, not production wiring.
//
//   The observation is structurally write-free: the only claim primitive it calls is the read-only
//   snapshot decision (`casAttempts === 0` on every decision), the fixture ledger lives in a `mkdtemp`
//   bare repo, and a PATH `git` shim audits every invocation during the observation — any claim-ref
//   write (`push` / `update-ref` / `receive-pack` / `--delete`) exits 97 and is recorded. AC-1039/c
//   additionally reads the ledger's ref OID + document hash BEFORE and AFTER observation.
//
// NEGATIVE ARMS (AC2 — the same carrier must be able to go red). Each is ONE named substitution,
// selected by `QUAY_AC1039_ARM=<arm> node --test plugin/test/claim-shadow-driver-observation.test.mjs`:
//   ① `constant-backfill`  — the Claim side of the observation is a constant, so the "comparison" is an
//                            echo of nothing: it no longer moves with the world (AC-1039/a red).
//   ② `rewrites-selection` — the normal dispatch path folds the comparison's first disagreement back
//                            into the spawn target (AC-1039/d1 red).
//   ③ `blocks-spawn`       — the dispatch path AWAITS the observation, so a never-settling observer
//                            blocks the spawn forever (AC-1039/d2 red).
//   Default (no env): the same command exits 0 ⇒ green is not self-fulfilling.
//
// ISOLATION (R1/R7/R8 of the test-isolation contract): every repository is created under
// `os.tmpdir()` by this file; no shared checkout, no production remote. The `git` shim is installed
// only for the duration of one observation and refuses to re-enter itself (it execs the REAL git
// resolved before it existed).

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { readyPoolCheck, runSelectorWorker, shuffle } from "../scripts/driver-runtime.ts";
import { applyTaskFilters, makeFilterContext } from "../scripts/driver-filters.ts";
import {
  decodeLedger,
  decideSnapshotOnly,
  encodeLedger,
  snapshotRevision,
  splitLedgerByLiveness,
} from "../scripts/claim-task.ts";
import { parseTouches } from "../scripts/touches-orthogonality-check.ts";
import { parseTask } from "../scripts/task-schema.ts";
import { expandDeclaredTouches } from "../scripts/concurrent-batch-scheduler.ts";
import { codeOnlyText } from "../scripts/source-text-lib.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(__dirname, "..", "..");

// Real git, resolved BEFORE any shim exists on PATH (the shim must never re-enter itself).
const REAL_GIT = spawnSync("bash", ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim();
assert.ok(REAL_GIT.startsWith("/"), `a real git binary must resolve before the shim exists (got '${REAL_GIT}')`);

// ── the injected-defect arms ────────────────────────────────────────────────────────────────────

const ARMS = ["constant-backfill", "rewrites-selection", "blocks-spawn"];
const ARM = process.env.QUAY_AC1039_ARM ?? null;
if (ARM !== null) {
  // A misspelt arm must not silently run the green path (an unknown value would otherwise be an
  // invisible no-op and the "red arm" evidence would be an assertion that never fired).
  assert.ok(ARMS.includes(ARM), `unknown QUAY_AC1039_ARM='${ARM}' — known arms: ${ARMS.join(", ")}`);
}

// ── the fixture universe (hand-written, not derived at run time) ────────────────────────────────

const TASK_FILES = [
  { id: "obs-alpha", touches: ["plugin/scripts/obs-alpha.ts"] },
  { id: "obs-beta", touches: ["plugin/scripts/obs-shared.ts"] },
  { id: "obs-gamma", touches: ["plugin/scripts/obs-gamma.ts"] },
  { id: "obs-peer", touches: ["plugin/scripts/obs-shared.ts"] },
  { id: "obs-claimed", touches: ["plugin/scripts/obs-gamma.ts"] },
];
const UNIVERSE = TASK_FILES.map((t) => t.id);
const DECLARED = Object.fromEntries(TASK_FILES.map((t) => [t.id, t.touches]));

// Three worlds over ONE task universe. They differ ONLY in the two production inputs the observer
// must read independently: the driver's live in-flight set and the claim ledger (with its markers).
//
//   quiet                  — nothing in flight, empty ledger ⇒ both sides say "go" for every task.
//   live-peer               — `obs-peer` is in flight on BOTH sides ⇒ the driver subtracts it and its
//                             Touches conflict excludes `obs-beta`; the claim refuses the same two.
//   claim-only-divergence   — the driver has NO live worker, but the claim ledger carries three entries:
//                             two LIVE (marker refs) and one STALE (no marker, old admittedAt). The live
//                             pair blocks `obs-alpha` and `obs-gamma`; the stale entry must be ignored
//                             (so `obs-beta` stays claimable). That is the real divergence the shadow
//                             observer exists to record.
const STALE_ADMITTED_AT = Date.now() - 60 * 60 * 1000; // one hour: older than the 120s grace window
const WORLD_SPECS = {
  quiet: { inFlight: [], ledger: [], markers: [], selectorPick: "obs-alpha" },
  "live-peer": {
    inFlight: ["obs-peer"],
    ledger: [{ id: "obs-peer", touches: ["plugin/scripts/obs-shared.ts"] }],
    markers: ["obs-peer"],
    selectorPick: "obs-gamma",
  },
  "claim-only-divergence": {
    inFlight: [],
    ledger: [
      { id: "obs-claimed", touches: ["plugin/scripts/obs-gamma.ts"] },
      { id: "obs-holder", touches: ["plugin/scripts/obs-alpha.ts"] },
      { id: "obs-peer", touches: ["plugin/scripts/obs-shared.ts"], admittedAt: STALE_ADMITTED_AT },
    ],
    markers: ["obs-claimed", "obs-holder"],
    selectorPick: "obs-gamma",
  },
};

// ── fixture carriers ────────────────────────────────────────────────────────────────────────────

function git(args, opts = {}) {
  const r = spawnSync(REAL_GIT, args, { encoding: "utf8", ...opts });
  if (r.status !== 0) {
    throw new Error(`fixture git ${args.join(" ")} exited ${r.status}: ${String(r.stderr).slice(0, 400)}`);
  }
  return r.stdout;
}

/** A v1 task file as the native store reads it (`## Touches` is the only section the filters need). */
function taskFile(id, touches) {
  return `---\nid: ${id}\ntitle: fixture ${id}\nstatus: ready\nlabels:\n  - gap\nparent: null\nchildren: []\n---\n\n**type:** proposal\n\n## Touches\n\n${touches
    .map((t) => `- ${t}`)
    .join("\n")}\n`;
}

/**
 * Seed the canonical claim ledger in a real LOCAL BARE repo: one commit whose tree holds
 * `ledger.json`, `refs/heads/quay/claim-ledger` pointing at it, and the given `task/<id>` marker refs.
 * This is the production carrier shape (a ledger document behind ONE ref + per-task markers), created
 * under `mkdtemp` — never a production remote.
 */
function seedLedger(bare, entries, markerIds) {
  git(["init", "--bare", "-q", bare]);
  const identity = ["-c", "user.name=ac1039-fixture", "-c", "user.email=ac1039@example.invalid"];
  const text = encodeLedger(entries);
  const blob = git(["-C", bare, "hash-object", "-w", "--stdin"], { input: text }).trim();
  const tree = git(["-C", bare, "mktree"], { input: `100644 blob ${blob}\tledger.json\n` }).trim();
  const commit = git([...identity, "-C", bare, "commit-tree", tree, "-m", "ac1039 fixture: seed claim ledger"]).trim();
  git(["-C", bare, "update-ref", "refs/heads/quay/claim-ledger", commit]);
  for (const id of markerIds) git(["-C", bare, "update-ref", `refs/heads/task/${id}`, commit]);
  return commit;
}

function buildWorld(name) {
  const spec = WORLD_SPECS[name];
  assert.ok(spec, `unknown fixture world '${name}'`);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `ac1039-shadow-${name}-`));
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  for (const t of TASK_FILES) fs.writeFileSync(path.join(root, "tasks", `${t.id}.md`), taskFile(t.id, t.touches), "utf8");
  const bare = path.join(root, "claim-remote.git");
  seedLedger(bare, spec.ledger, spec.markers);
  return { name, root, bare, inFlight: [...spec.inFlight], selectorPick: spec.selectorPick };
}

/** Read the canonical ledger carrier through the production decoder + the real marker refs. */
function readLedgerCarrier(bare) {
  const refOid = git(["-C", bare, "rev-parse", "refs/heads/quay/claim-ledger"]).trim();
  const text = git(["-C", bare, "show", "refs/heads/quay/claim-ledger:ledger.json"]);
  const markerRefs = git(["-C", bare, "for-each-ref", "--format=%(refname)", "refs/heads/task/"])
    .split("\n")
    .filter((l) => l.trim() !== "")
    .map((r) => r.replace(/^refs\/heads\/task\//, ""));
  return {
    refOid,
    bytesSha256: createHash("sha256").update(text).digest("hex"),
    byteLength: Buffer.byteLength(text),
    entries: decodeLedger(text), // production decoder (⛔ no hand-rolled JSON shape)
    markerIds: markerRefs.sort(),
  };
}

/** The candidate's declared Touches, parsed by the production task + touches parsers. */
function declaredGlobs(root, id) {
  const raw = fs.readFileSync(path.join(root, "tasks", `${id}.md`), "utf8");
  return parseTouches(parseTask(raw).body).globs;
}

// ── the REAL dispatch decision (production chain) ───────────────────────────────────────────────

/**
 * Run the SAME decision chain the resident Worker Driver runs, on one fixture world.
 * Returns per-candidate production readings (pool membership, predicate eligibility, the production
 * filter-trace attribution, and whether the selector spawned it) — ⛔ no side is a constant.
 */
async function realDispatchDecision(world) {
  const pool = await readyPoolCheck(world.root, null, world.inFlight, 3);
  assert.equal(pool.error, null, `the production ready-pool source must run (error=${JSON.stringify(pool.error)})`);
  const shuffled = shuffle(pool.ready);
  const filterTrace = [];
  const filtered = applyTaskFilters(
    shuffled,
    makeFilterContext(world.root, { inFlight: world.inFlight, retryExhausted: new Set() }),
    undefined,
    (entry) => filterTrace.push(entry),
  );
  // The production selector runner + parser, driven by a deterministic one-line selector output.
  // (A fixed argv disables the selector fast path by construction — see runSelectorWorker.)
  const selectorArgv = ["bash", "-c", 'printf "%s fixture-selector-reason\\n" "$1"', "ac1039-selector", world.selectorPick];
  const failure = { cause: null, detail: null };
  const selector = await runSelectorWorker(filtered, selectorArgv, world.root, failure);

  const perTask = {};
  for (const id of UNIVERSE) {
    const mine = filterTrace.filter((e) => e.task === id);
    perTask[id] = {
      inPool: pool.ready.includes(id),
      eligible: filtered.includes(id), // pool membership AND every production predicate passed
      selected: selector?.task === id,
      blockedBy: mine.map((e) => e.filter),
      blocker: mine.find((e) => e.blocker)?.blocker ?? null,
      overlapFiles: mine.flatMap((e) => e.overlapFiles ?? []),
    };
  }
  return { world: world.name, pool, shuffled, filtered, selector, selectorFailure: failure, perTask, filterTrace };
}

// ── the Claim-backed decision (production claim machine) ────────────────────────────────────────

/**
 * The production claim decision for every candidate, over the LIVE ledger snapshot. The snapshot is
 * derived only through production primitives: `decodeLedger` (carrier read) → `splitLedgerByLiveness`
 * (markers + grace) → `snapshotRevision` (content-addressed revision) → `decideSnapshotOnly`
 * (production `decideClaim`). `cost.casAttempts` is the production-emitted write counter.
 */
function claimBackedDecision(world) {
  const carrier = readLedgerCarrier(world.bare);
  const liveness = splitLedgerByLiveness({
    entries: carrier.entries,
    markerIds: carrier.markerIds,
    now: Date.now(),
  });
  const revision = snapshotRevision(liveness.live);
  const perTask = {};
  for (const id of UNIVERSE) {
    const d = decideSnapshotOnly({
      candidateId: id,
      candidateTouches: declaredGlobs(world.root, id),
      readSnapshot: () => ({ revision, entries: liveness.live }),
      expand: (globs) => expandDeclaredTouches(globs, world.root),
    });
    perTask[id] = {
      claimable: d.claimable,
      verdict: d.verdict,
      reason: d.reason,
      revision: d.revision,
      policy: d.policy,
      snapshotReads: d.cost.snapshotReads,
      expansions: d.cost.expansions,
      casAttempts: d.cost.casAttempts,
    };
  }
  return { world: world.name, carrier, liveness, revision, perTask };
}

// ── the shadow observer (read-only, bounded, detached) ─────────────────────────────────────────

const OBSERVER_CAPACITY = 6;
const OBSERVER_DEADLINE_MS = 250;

/**
 * The read-only shadow observer.
 *
 * Each side is a THUNK, so a side that cannot produce a reading is recorded as an error (and a
 * candidate is dropped) instead of aborting the observation. The record set is capacity-limited: a
 * ring of at most `capacity` entries, with every non-recorded comparison accounted for in `dropped`.
 * The arithmetic invariant `compared === recorded + dropped.{capacity,error,deadline}` is asserted by
 * the carrier — a silently lost comparison would be an invisible gap in the evidence.
 *
 * ⛔ No write primitive is reachable from here: the observation compares readings only.
 */
function createShadowObserver({ capacity = OBSERVER_CAPACITY, deadlineMs = OBSERVER_DEADLINE_MS, arm = null } = {}) {
  const reading = {
    schema: "claim-shadow-observation/v1",
    capacity,
    deadlineMs,
    compared: 0,
    recorded: 0,
    agree: 0,
    disagree: 0,
    dropped: { capacity: 0, error: 0, deadline: 0 },
    errors: [],
    records: [],
  };
  function observeOne({ task, dispatch, claim }) {
    reading.compared += 1;
    const started = Date.now();
    let d;
    let c;
    try {
      d = dispatch();
    } catch (err) {
      reading.dropped.error += 1;
      reading.errors.push({ task, side: "dispatch", message: String(err?.message ?? err) });
      return;
    }
    try {
      c = claim();
    } catch (err) {
      reading.dropped.error += 1;
      reading.errors.push({ task, side: "claim", message: String(err?.message ?? err) });
      return;
    }
    if (arm === "constant-backfill") {
      // INJECTED DEFECT ①: one side is BACKFILLED WITH A CONSTANT, so the "comparison" can no longer
      // move with the world — it is an echo, not a two-sided reading.
      c = { ...c, claimable: true, verdict: "claimable", reason: "constant claim side (injected: comparison is an echo)" };
    }
    if (Date.now() - started > deadlineMs) {
      reading.dropped.deadline += 1;
      reading.errors.push({ task, side: "deadline", message: `observation exceeded ${deadlineMs}ms` });
      return;
    }
    if (reading.records.length >= capacity) {
      reading.dropped.capacity += 1;
      return;
    }
    const agrees = d.eligible === c.claimable;
    reading.records.push({ seq: reading.compared, task, dispatch: d, claim: c, agrees });
    reading.recorded += 1;
    if (agrees) reading.agree += 1;
    else reading.disagree += 1;
  }
  return { observeOne, reading: () => reading };
}

/** Observe the whole universe once. Both sides are the pre-computed production readings. */
function observeAll({ decision, claim, arm = ARM, capacity = OBSERVER_CAPACITY } = {}) {
  const observer = createShadowObserver({ capacity, arm });
  for (const id of UNIVERSE) {
    observer.observeOne({
      task: id,
      dispatch: () => decision.perTask[id],
      claim: () => claim.perTask[id],
    });
  }
  return observer.reading();
}

/**
 * The dispatch step in the shape the observation contract requires.
 *
 *   · the decision is computed BEFORE observation and is what the spawn consumes;
 *   · the observation is DETACHED (fire-and-forget + `.catch`), so a throwing or never-settling
 *     observer neither changes the target nor delays the spawn;
 *   · `mode: "hang" | "throw"` inject the observer faults the contract must survive.
 *
 * The two arm branches are the named DEFECTS (see the file header), not the contract.
 */
function dispatchWithShadow({ decision, claim, spawn, mode = "normal", observerArm = null }) {
  const trace = { spawnCount: 0, spawnTarget: null, observationSettled: false, observeErrors: [], elapsedMs: null };
  const observe = () => {
    if (mode === "throw") throw new Error("observer exploded before producing a reading");
    return observeAll({ decision, claim, arm: observerArm });
  };
  const started = performance.now();
  const observation = (mode === "hang"
    ? Promise.resolve().then(() => new Promise(() => {})) // never settles (no handle: cannot hold the process open)
    : Promise.resolve().then(observe)
  )
    .then((reading) => {
      trace.observationSettled = true;
      return reading;
    })
    .catch((err) => {
      trace.observeErrors.push(String(err?.message ?? err));
      return null;
    });

  if (ARM === "blocks-spawn") {
    // INJECTED DEFECT ③: the dispatch path AWAITS the observation before spawning. A never-settling
    // observer therefore blocks the spawn forever.
    return observation.then(() => {
      trace.spawnCount += 1;
      trace.spawnTarget = decision.selector?.task ?? null;
      spawn(trace.spawnTarget);
      trace.elapsedMs = performance.now() - started;
      return { trace, observation };
    });
  }

  if (ARM === "rewrites-selection" && mode === "normal") {
    // INJECTED DEFECT ②: the observation's disagreement set is folded back into the spawn target —
    // the observer is consulted as a selector input even though the decision was already made.
    const firstDisagreement = UNIVERSE.find((id) => decision.perTask[id].eligible !== claim.perTask[id].claimable) ?? null;
    trace.spawnTarget = firstDisagreement ?? decision.selector?.task ?? null;
    trace.spawnCount += 1;
    spawn(trace.spawnTarget);
    trace.elapsedMs = performance.now() - started;
    return Promise.resolve({ trace, observation });
  }

  // The required shape: spawn consumes the frozen decision immediately; observation is detached.
  trace.spawnTarget = decision.selector?.task ?? null;
  trace.spawnCount += 1;
  spawn(trace.spawnTarget);
  trace.elapsedMs = performance.now() - started;
  return Promise.resolve({ trace, observation });
}

// ── the git audit shim (observation-phase "no claim write" instrument) ─────────────────────────

/**
 * Install a PATH `git` shim for the duration of one observation: every invocation is logged; any
 * claim-surface write verb (`push` / `update-ref` / `receive-pack` / `--delete`) is REFUSED (exit 97)
 * and recorded as a violation; everything else execs the REAL git (resolved before the shim existed).
 * Its own positive control (in AC-1039/c) proves the guard can actually fire.
 */
function installGitAuditShim() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ac1039-git-shim-"));
  const log = path.join(dir, "audit.log");
  const violations = path.join(dir, "violations.log");
  fs.writeFileSync(log, "", "utf8");
  fs.writeFileSync(violations, "", "utf8");
  const shim = path.join(dir, "git");
  fs.writeFileSync(
    shim,
    [
      "#!/usr/bin/env bash",
      "set -u",
      'log="${AC1039_GIT_LOG:-/dev/null}"',
      'viol="${AC1039_GIT_VIOLATIONS:-/dev/null}"',
      'real="${AC1039_REAL_GIT:?}"',
      "write=0",
      'for arg in "$@"; do',
      '  case "$arg" in',
      "    push|update-ref|receive-pack|--delete) write=1 ;;",
      "  esac",
      "done",
      'if [ "$write" -eq 1 ]; then',
      '  printf "WRITE %s\\n" "$*" >> "$log"',
      '  printf "VIOLATION claim-surface write attempted: git %s\\n" "$*" >> "$viol"',
      "  exit 97",
      "fi",
      'printf "READ %s\\n" "$*" >> "$log"',
      'exec "$real" "$@"',
      "",
    ].join("\n"),
    { mode: 0o755 },
  );
  const prev = {
    PATH: process.env.PATH,
    log: process.env.AC1039_GIT_LOG,
    violations: process.env.AC1039_GIT_VIOLATIONS,
    real: process.env.AC1039_REAL_GIT,
  };
  process.env.PATH = `${dir}${path.delimiter}${prev.PATH ?? ""}`;
  process.env.AC1039_GIT_LOG = log;
  process.env.AC1039_GIT_VIOLATIONS = violations;
  process.env.AC1039_REAL_GIT = REAL_GIT;
  const lines = (file) => fs.readFileSync(file, "utf8").split("\n").filter((l) => l.trim() !== "");
  return {
    dir,
    log,
    violations,
    reads: () => lines(log).filter((l) => l.startsWith("READ ")).length,
    writes: () => lines(log).filter((l) => l.startsWith("WRITE ")).length,
    violationLines: () => lines(violations),
    runThrough: (args) => spawnSync(shim, args, { encoding: "utf8" }),
    restore() {
      const setOrDelete = (key, value) => {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      };
      setOrDelete("PATH", prev.PATH);
      setOrDelete("AC1039_GIT_LOG", prev.log);
      setOrDelete("AC1039_GIT_VIOLATIONS", prev.violations);
      setOrDelete("AC1039_REAL_GIT", prev.real);
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

// ── cached fixture worlds / decisions (built once per process) ─────────────────────────────────

const worlds = new Map();
const decisions = new Map();

function world(name) {
  if (!worlds.has(name)) worlds.set(name, buildWorld(name));
  return worlds.get(name);
}
function decisionFor(name) {
  if (!decisions.has(name)) decisions.set(name, realDispatchDecision(world(name)));
  return decisions.get(name);
}

const evidenceDirs = [];
function evidencePath(name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ac1039-evidence-"));
  evidenceDirs.push(dir);
  return path.join(dir, name);
}

after(() => {
  for (const w of worlds.values()) fs.rmSync(w.root, { recursive: true, force: true });
  for (const dir of evidenceDirs) fs.rmSync(dir, { recursive: true, force: true });
});

// ── AC-1039/a: the two-sided comparison, BOTH sides from production ───────────────────────────

test("AC-1039/a the shadow observer compares the REAL Worker Driver dispatch decision with the Claim-backed decision — both sides are production decisions and both move with the world", async (t) => {
  const [dA, dB, dC] = await Promise.all([decisionFor("quiet"), decisionFor("live-peer"), decisionFor("claim-only-divergence")]);
  const cA = claimBackedDecision(world("quiet"));
  const cB = claimBackedDecision(world("live-peer"));
  const cC = claimBackedDecision(world("claim-only-divergence"));

  // The REAL dispatch decision ran its production chain (not a fixture constant): the pool, the
  // predicates and the selector all produced readings.
  assert.deepEqual([...dA.pool.ready].sort(), [...UNIVERSE].sort(), "quiet: the production pool returns the whole ready universe");
  assert.equal(dA.selector?.task, "obs-alpha", "quiet: the production selector runner/parser picked the candidate");
  assert.equal(dB.selector?.task, "obs-gamma", "live-peer: a different production pick (the first one is untouched)");
  assert.equal(dC.selector?.task, "obs-gamma");

  // live-peer: the in-flight peer enters the pool (the source reports the pool; in-flight is the
  // dispatch step's own exclusion — the `notInFlight` predicate), and the production predicate with
  // its own attribution removes the Touches-conflicting candidate.
  assert.equal(dB.perTask["obs-peer"].eligible, false, "the in-flight task is excluded by the production notInFlight predicate");
  assert.ok(dB.perTask["obs-peer"].blockedBy.includes("notInFlight"), `the trace names the predicate (got ${dB.perTask["obs-peer"].blockedBy.join(",")})`);
  assert.equal(dB.perTask["obs-beta"].eligible, false, "the Touches-conflicting candidate is filtered by the production predicates");
  assert.match(dB.perTask["obs-beta"].blockedBy.join(","), /touches/i, "the filter name is the production predicate's own name");
  assert.equal(dB.perTask["obs-beta"].blocker, "obs-peer", "the production trace names the blocking in-flight task");
  assert.ok(dB.perTask["obs-beta"].overlapFiles.includes("plugin/scripts/obs-shared.ts"), "the production trace carries the real overlap file");

  // claim-only-divergence: liveness is a production decision — the marker-backed pair is LIVE, the
  // marker-less old entry is STALE and therefore not an in-flight claim.
  assert.deepEqual(cC.liveness.live.map((e) => e.id).sort(), ["obs-claimed", "obs-holder"]);
  assert.deepEqual(cC.liveness.stale.map((e) => e.id), ["obs-peer"]);
  assert.equal(cC.perTask["obs-beta"].verdict, "claimable", "a STALE ledger entry must not refuse a candidate");

  const readingA = observeAll({ decision: dA, claim: cA });
  const readingB = observeAll({ decision: dB, claim: cB });
  const readingC = observeAll({ decision: dC, claim: cC });

  // ── the two sides must MOVE with the world; a constant side makes the comparison an echo. ──
  // (This is the assertion the `constant-backfill` arm reds: a backfilled Claim side reports the
  // same verdict in live-peer and claim-only-divergence.)
  const verdictOf = (reading, task) => reading.records.find((r) => r.task === task)?.claim.verdict;
  assert.notEqual(
    verdictOf(readingB, "obs-beta"),
    verdictOf(readingC, "obs-beta"),
    "the Claim side must move with the world — a constant Claim side turns the two-sided comparison into an echo",
  );
  assert.equal(verdictOf(readingB, "obs-beta"), "touches-overlap");
  assert.equal(verdictOf(readingC, "obs-beta"), "claimable");
  // …and the dispatch side moves too (the peer is dispatch-eligible in the quiet world and excluded
  // in live-peer; `inPool` stays true because the pool source reports the pool, not the exclusion).
  const dispatchOf = (reading, task) => reading.records.find((r) => r.task === task)?.dispatch;
  assert.equal(dispatchOf(readingA, "obs-peer").eligible, true);
  assert.equal(dispatchOf(readingB, "obs-peer").eligible, false);

  // Every observed reading IS the production decision (identity, not a re-derivation).
  for (const [reading, decision, claim] of [
    [readingA, dA, cA],
    [readingB, dB, cB],
    [readingC, dC, cC],
  ]) {
    assert.equal(reading.records.length, UNIVERSE.length);
    for (const rec of reading.records) {
      assert.deepEqual(rec.dispatch, decision.perTask[rec.task], `dispatch reading for ${rec.task} must be the production reading`);
      assert.deepEqual(rec.claim, claim.perTask[rec.task], `claim reading for ${rec.task} must be the production decision`);
      assert.equal(rec.agrees, rec.dispatch.eligible === rec.claim.claimable);
    }
  }

  // quiet and live-peer: the two independent decisions agree everywhere. claim-only-divergence: the
  // driver does not know the two LIVE claims, so the observer records exactly those three divergences.
  assert.equal(readingA.disagree, 0);
  assert.equal(readingB.disagree, 0);
  assert.equal(readingC.disagree, 3);
  const divergent = readingC.records
    .filter((r) => !r.agrees)
    .map((r) => r.task)
    .sort();
  assert.deepEqual(divergent, ["obs-alpha", "obs-claimed", "obs-gamma"], "the recorded divergence set must be complete and exact");
  assert.equal(readingC.records.find((r) => r.task === "obs-gamma").claim.verdict, "touches-overlap");
  assert.match(readingC.records.find((r) => r.task === "obs-gamma").claim.reason, /obs-claimed/);
  assert.equal(readingC.records.find((r) => r.task === "obs-claimed").claim.verdict, "already-claimed");
  assert.match(readingC.records.find((r) => r.task === "obs-alpha").claim.reason, /obs-holder/);

  t.diagnostic(
    `AC-1039/a worlds: quiet(ready=${dA.pool.ready.length},disagree=0) ` +
      `live-peer(ready=${dB.pool.ready.length},filtered=${dB.filterTrace.length},disagree=0) ` +
      `claim-only-divergence(live=${cC.liveness.live.length},stale=${cC.liveness.stale.length},disagree=${readingC.disagree}) ` +
      `divergent=${divergent.join("|")}`,
  );
});

// ── AC-1039/b: bounded, useful counters/evidence ───────────────────────────────────────────────

test("AC-1039/b the observation evidence is BOUNDED and useful — a capacity-limited record set with complete, coherent counters, and a durable evidence carrier", async (t) => {
  const decision = await decisionFor("quiet");
  const claim = claimBackedDecision(world("quiet"));
  const observer = createShadowObserver({ capacity: 6 });
  const batches = 40;
  for (let i = 0; i < batches; i += 1) {
    for (const id of UNIVERSE) {
      observer.observeOne({ task: id, dispatch: () => decision.perTask[id], claim: () => claim.perTask[id] });
    }
  }
  const reading = observer.reading();

  // Bounded: 200 comparisons, at most 6 records.
  assert.equal(reading.compared, batches * UNIVERSE.length);
  assert.equal(reading.records.length, reading.capacity);
  assert.ok(reading.records.length <= reading.capacity, "the record set must never exceed its capacity");
  assert.ok(reading.records.length < reading.compared, "the fixture must actually overflow the bound (non-vacuity)");
  assert.equal(reading.recorded, reading.capacity);
  assert.equal(reading.dropped.capacity, reading.compared - reading.capacity);

  // Complete: every comparison is either recorded or accounted for in exactly one drop bucket.
  assert.equal(reading.agree + reading.disagree, reading.recorded);
  assert.equal(
    reading.compared,
    reading.recorded + reading.dropped.capacity + reading.dropped.error + reading.dropped.deadline,
    "a silently lost comparison would be an invisible gap in the evidence",
  );
  for (const n of [reading.compared, reading.recorded, reading.agree, reading.disagree, reading.dropped.capacity, reading.dropped.error, reading.dropped.deadline]) {
    assert.equal(Number.isFinite(n), true);
  }

  // Useful: each record carries the task, BOTH production readings and their reasons, a bound
  // revision, and the agreement bit — not a bare count.
  for (const rec of reading.records) {
    assert.ok(UNIVERSE.includes(rec.task));
    assert.equal(typeof rec.dispatch.inPool, "boolean");
    assert.equal(typeof rec.dispatch.eligible, "boolean");
    assert.equal(typeof rec.dispatch.selected, "boolean");
    assert.ok(Array.isArray(rec.dispatch.blockedBy));
    assert.equal(typeof rec.claim.claimable, "boolean");
    assert.ok(rec.claim.verdict.length > 0);
    assert.ok(rec.claim.reason.length > 10, `a recorded decision must carry a specific reason (got '${rec.claim.reason}')`);
    assert.match(rec.claim.revision, /^sha256:[0-9a-f]{16}$/, "every claim reading must name the revision it was bound to");
    assert.equal(rec.agrees, rec.dispatch.eligible === rec.claim.claimable);
  }

  // The reading is EVIDENCE, not a memory object: it is written to a carrier and read back.
  const file = evidencePath("bounded-observation.json");
  fs.writeFileSync(file, `${JSON.stringify(reading, null, 2)}\n`, "utf8");
  const readBack = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.deepEqual(readBack, reading, "the persisted reading must round-trip exactly");
  assert.equal(readBack.records.length <= readBack.capacity, true);

  t.diagnostic(
    `AC-1039/b compared=${reading.compared} recorded=${reading.recorded} dropped.capacity=${reading.dropped.capacity} ` +
      `agree=${reading.agree} disagree=${reading.disagree} records=${reading.records.length}/${reading.capacity}`,
  );
});

// ── AC-1039/c: zero Claim write / reclaim / release / second Claim ─────────────────────────────

test("AC-1039/c the observation performs ZERO Claim write/reclaim/release and no second Claim — ledger bytes, ref and entry set unchanged, zero CAS attempts", async (t) => {
  const w = world("claim-only-divergence");
  const before = readLedgerCarrier(w.bare);
  const shim = installGitAuditShim();
  let decision;
  let claim;
  let observed;
  let audit;
  let denied;
  let allowed;
  let controlViolations;
  try {
    // Everything below runs with the git audit shim on PATH: the production source/predicates/selector
    // and the production claim decision. The observation itself compares the readings.
    decision = await realDispatchDecision(w);
    claim = claimBackedDecision(w);
    observed = observeAll({ decision, claim });
    // Capture the observation-phase audit BEFORE the positive control adds its own (expected) write.
    audit = { reads: shim.reads(), writes: shim.writes(), violations: shim.violationLines() };
    // Positive control on the SAME shim: it must refuse a claim-surface write and allow a read — the
    // guard is not vacuous.
    denied = shim.runThrough(["-C", w.bare, "update-ref", "refs/heads/task/ac1039-probe", before.refOid]);
    allowed = shim.runThrough(["-C", w.bare, "cat-file", "-t", "refs/heads/quay/claim-ledger"]);
    controlViolations = shim.violationLines();
  } finally {
    shim.restore();
  }
  const { reads, writes, violations } = audit;
  assert.equal(denied.status, 97, "the shim must REFUSE a claim-surface write (positive control)");
  assert.ok(controlViolations.length >= 1 && /claim-surface write attempted/.test(controlViolations.join("\n")));
  assert.equal(allowed.status, 0, "the shim must allow a read (positive control)");
  assert.equal(allowed.stdout.trim(), "commit");

  const after = readLedgerCarrier(w.bare);

  // Direct immutability reading: the canonical ref, the ledger document bytes, the entry set and the
  // marker inventory are all byte-identical before/after the observation.
  assert.equal(after.refOid, before.refOid, "the ledger ref must not move during observation");
  assert.equal(after.bytesSha256, before.bytesSha256, "the ledger document bytes must be unchanged");
  assert.equal(after.byteLength, before.byteLength);
  assert.deepEqual(after.entries, before.entries);
  assert.deepEqual(after.markerIds, before.markerIds);
  assert.equal(observed.records.length, UNIVERSE.length);

  // No second Claim: the seeded per-candidate entry counts are unchanged, the three candidates that
  // were NOT claimed before the observation are still unclaimed, and no id appears twice. (Two seed
  // entries are themselves candidate ids — `obs-claimed` / `obs-peer` — so "candidate entries == 0"
  // would be a false reading of this fixture; the reading is the per-id count.)
  const countOf = (carrier, id) => carrier.entries.filter((e) => e.id === id).length;
  for (const id of UNIVERSE) {
    assert.equal(countOf(after, id), countOf(before, id), `candidate ${id} must not acquire a second Claim entry`);
    assert.ok(countOf(after, id) <= 1, `no duplicate entry (a second Claim would add one) for ${id}`);
  }
  for (const id of ["obs-alpha", "obs-beta", "obs-gamma"]) {
    assert.equal(countOf(before, id), 0);
    assert.equal(countOf(after, id), 0, `the observation must not Claim ${id}`);
  }
  const ids = after.entries.map((e) => e.id);
  assert.equal(new Set(ids).size, ids.length, "no duplicate ledger entry (a second Claim would create one)");
  assert.equal(after.entries.length, before.entries.length, "zero entries added");

  // The Claim-backed decision is the READ-ONLY production decision: every decision reports one
  // snapshot read, real Touches-expansion work, and ZERO CAS attempts (the write step was never called).
  const summed = (key) => Object.values(claim.perTask).reduce((n, d) => n + d[key], 0);
  assert.equal(summed("casAttempts"), 0, "no admission CAS was attempted (reclaim/release live behind the same write surface)");
  assert.equal(summed("snapshotReads"), UNIVERSE.length);
  assert.ok(summed("expansions") > 0, "the claim side really evaluated Touches (non-vacuity)");
  for (const d of Object.values(claim.perTask)) assert.equal(d.policy, "snapshot-only");

  // The observation phase made NO claim-surface git write at all, while it really did use git (reads).
  assert.equal(writes, 0, "the observation must issue zero git writes");
  assert.equal(violations.length, 0, `the observation must not attempt a claim-surface write (got ${violations.join(" | ")})`);
  assert.ok(reads > 0, "the production reads must be audited (non-vacuity of the guard)");

  t.diagnostic(
    `AC-1039/c ledger ref=${before.refOid.slice(0, 12)} sha256=${before.bytesSha256.slice(0, 16)} entries=${before.entries.length}->${after.entries.length} ` +
      `secondClaim=0 casAttempts=${summed("casAttempts")} gitReads=${reads} gitWrites=${writes} violations=${violations.length}`,
  );
});

// ── AC-1039/d1: the observation cannot ALTER SELECTION ────────────────────────────────────────

test("AC-1039/d1 the observation cannot ALTER SELECTION — the spawn consumes the decision made BEFORE observation, even when the observer records disagreements", async (t) => {
  const decision = await decisionFor("claim-only-divergence");
  const claim = claimBackedDecision(world("claim-only-divergence"));
  const spawned = [];
  const { trace, observation } = await dispatchWithShadow({
    decision,
    claim,
    observerArm: null,
    spawn: (target) => spawned.push(target),
  });
  const reading = await observation;

  // The spawn target is the production selector's decision — computed before the observation ran.
  assert.equal(trace.spawnCount, 1);
  assert.equal(trace.spawnTarget, decision.selector.task, "the observation must NOT alter the selection after seeing a disagreement");
  assert.deepEqual(spawned, [decision.selector.task]);
  // Non-vacuity: this world HAS disagreements, so "did not alter" is not "saw nothing".
  assert.ok(reading.disagree > 0, "the fixture must record disagreements, otherwise this test proves nothing");
  assert.equal(reading.disagree, 3);

  t.diagnostic(`AC-1039/d1 selected=${decision.selector.task} spawned=${spawned.join(",")} observedDisagreements=${reading.disagree} spawnCount=${trace.spawnCount}`);
});

// ── AC-1039/d2: the observation cannot BLOCK SPAWN ────────────────────────────────────────────

test("AC-1039/d2 the observation cannot BLOCK SPAWN — a never-settling or throwing observer leaves the spawn immediate and the decision intact", async (t) => {
  const decision = await decisionFor("claim-only-divergence");
  const claim = claimBackedDecision(world("claim-only-divergence"));

  // ① a never-settling observer: the dispatch step must return and spawn anyway.
  const hungSpawned = [];
  const raced = await Promise.race([
    dispatchWithShadow({ decision, claim, mode: "hang", observerArm: null, spawn: (target) => hungSpawned.push(target) }).then((r) => ({ kind: "returned", ...r })),
    new Promise((resolve) => {
      const timer = setTimeout(() => resolve({ kind: "timed-out" }), 500);
      timer.unref?.();
    }),
  ]);
  if (raced.kind === "timed-out") {
    assert.fail("the observation blocked the spawn for >500ms — the dispatch path must not await the observer");
  }
  assert.equal(raced.trace.spawnCount, 1, "the spawn must happen although the observation never settles");
  assert.equal(raced.trace.observationSettled, false, "the fixture observer must really still be pending (non-vacuity)");
  assert.deepEqual(hungSpawned, [decision.selector.task], "the spawn must still carry the frozen decision");
  assert.ok(raced.trace.elapsedMs < 200, `the spawn must not wait for observation (elapsed ${raced.trace.elapsedMs}ms)`);

  // ② a throwing observer: recorded as an observation error, never propagated into the dispatch.
  const thrownSpawned = [];
  const thrown = await dispatchWithShadow({ decision, claim, mode: "throw", observerArm: null, spawn: (target) => thrownSpawned.push(target) });
  assert.equal(thrown.trace.spawnCount, 1, "a throwing observer must not consume the dispatch");
  assert.equal(thrown.trace.spawnTarget, decision.selector.task, "a throwing observer must not alter the decision");
  assert.deepEqual(thrownSpawned, [decision.selector.task]);
  await thrown.observation;
  assert.match(thrown.trace.observeErrors.join(" "), /observer exploded/);
  assert.ok(thrown.trace.elapsedMs < 200);

  t.diagnostic(
    `AC-1039/d2 hang: spawnCount=${raced.trace.spawnCount} settled=${raced.trace.observationSettled} elapsed=${raced.trace.elapsedMs.toFixed(2)}ms ` +
      `| throw: spawnCount=${thrown.trace.spawnCount} errors=${thrown.trace.observeErrors.join(";")}`,
  );
});

// ── AC-1039/e: inventory — the observer is NOT wired into the driver's decision path ──────────

test("AC-1039/e INVENTORY the observer is not wired into the Worker Driver decision path — read-only observation only (with a positive control on the same scan)", () => {
  const src = fs.readFileSync(path.join(repoRoot, "plugin", "scripts", "worker-driver.ts"), "utf8");
  const code = codeOnlyText(src); // position-based: comments/strings do not count (hard rule 2)

  const hits = code.match(/claim-shadow-driver-observation|createShadowObserver|shadowObserver|observeShadow|shadowObservation/g) ?? [];
  assert.deepEqual(hits, [], `the observation must not be wired into the Worker Driver (found ${hits.join(", ")})`);

  // Positive control: the SAME code-only scan sees the driver's real decision calls, so the zero
  // above is a measurement of absence, not a broken predicate.
  assert.ok(code.includes("applyTaskFilters("), "positive control: the decision path's predicate filter must be visible to the scan");
  assert.ok(code.includes("readyPoolCheck("), "positive control: the decision path's pool read must be visible to the scan");
  assert.ok(code.includes("spawnSelected"), "positive control: the spawn path must be visible to the scan");
});
