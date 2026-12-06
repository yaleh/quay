// @test-group serial
// Fast source-level behavior/vector tests; the real installed-package acceptance is manual.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FIXED_GANTT_LANES, LIVE_INTERVAL_FINAL_STATES, LIVE_INTERVAL_PHASES, mergeLiveAndHistoryIntervals, packLanes } from "../src/dashboard-kernel.ts";
import { registerIntegrationBoundary } from "../../../plugin/test/helpers/integration-boundary.mjs";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkgDir = path.resolve(__dirname, "..");
const VECTORS_PATH = path.join(pkgDir, "src", "dashboard-kernel-vectors.json");
const HOUR_MS = 3_600_000;
const NOW_MS = 1_700_000_000_000;
/** A LiveGanttInterval with every non-timing field defaulted — keeps the packing tests about packing. */
function iv(taskId, startMs, endMs, extra = {}) {
  return { taskId, runId: `run-${taskId}`, startMs, endMs, phase: null, finalState: null, fanInOutcome: null, ...extra };
}

// ── AC3: the kernel's own published behaviour ──────────────────────────────────────────────────────

test("AC3: packLanes sorts by startMs and reuses the earliest lane whose previous interval has ended", () => {
  // Deliberately NOT start-ordered on the way in: `a` and `c` do not overlap (they share lane 0);
  // `b` straddles them and needs its own lane.
  const a = iv("a", 0, 10);
  const b = iv("b", 5, 15);
  const c = iv("c", 12, 20);

  const { lanes, overflow } = packLanes([c, b, a]);

  assert.equal(overflow, 0);
  assert.deepEqual(lanes.map((lane) => lane.map((x) => x.taskId)), [["a", "c"], ["b"]],
    "startMs order decides assignment: a(0) then c(12) reuse lane 0; b(5) straddles both and takes lane 1");
});

test("AC3: packLanes caps at FIXED_GANTT_LANES and reports the excess as overflow — never clips, never drops", () => {
  // 7 simultaneous runs, window far from the cap: 5 lanes get exactly one each, the 2 leftovers are
  // COUNTED. If this ever index-clipped instead, `lanes` would still be 5 long but overflow would be
  // 0 and the two extra runs would vanish from every visible surface.
  const seven = Array.from({ length: 7 }, (_, i) => iv(`s${i}`, 1_000, 2_000));
  const { lanes, overflow } = packLanes(seven, FIXED_GANTT_LANES);

  assert.equal(FIXED_GANTT_LANES, 5, "the lane count is the dashboard's fixed visual contract");
  assert.equal(lanes.length, FIXED_GANTT_LANES);
  assert.equal(overflow, 2, "exactly the runs past the cap are counted, not swallowed");
  assert.equal(lanes.reduce((n, lane) => n + lane.length, 0) + overflow, seven.length,
    "every input interval is either packed onto a lane or counted as overflow — none disappears");
  for (const lane of lanes) assert.equal(lane.length, 1, "simultaneous runs cannot share a lane");
});

test("AC3: mergeLiveAndHistoryIntervals drops history that ended before the window and in-flight that starts after now", () => {
  const windowStartMs = NOW_MS - 3 * HOUR_MS;
  const inFlight = [
    { taskId: "live-in-window", runId: "r1", startedAtMs: NOW_MS - 30 * 60_000, phase: "implementing" },
    // Starts in the FUTURE relative to `now` — not a run in this window.
    { taskId: "live-future", runId: "r2", startedAtMs: NOW_MS + HOUR_MS, phase: "implementing" },
  ];
  const records = [
    { task: "hist-in-window", run_id: "r3", started_at: iso(NOW_MS - 2 * HOUR_MS), ended_at: iso(NOW_MS - HOUR_MS), final_state: "completed", mechanical_fan_in: { outcome: "merged" } },
    // ENDED before windowStartMs — outside the window, so absent even though it is a real run.
    { task: "hist-too-old", run_id: "r4", started_at: iso(NOW_MS - 10 * HOUR_MS), ended_at: iso(NOW_MS - 9 * HOUR_MS), final_state: "failed", mechanical_fan_in: null },
  ];

  const merged = mergeLiveAndHistoryIntervals(inFlight, records, windowStartMs, NOW_MS);

  assert.deepEqual(merged.map((x) => x.taskId), ["live-in-window", "hist-in-window"],
    "only the in-window entries survive; the pre-window history and the future in-flight are both filtered out");
  assert.equal(merged[0].endMs, NOW_MS, "an in-flight interval is left OPEN — it ends at `now`");
  assert.equal(merged[1].endMs, Date.parse(records[0].ended_at), "a historical interval ends at its recorded ended_at");
});

test("AC3: mergeLiveAndHistoryIntervals dedups on (taskId, startMs) — in-flight wins — and never merges distinct tasks that share a run_id", () => {
  const windowStartMs = NOW_MS - 3 * HOUR_MS;
  const shared = NOW_MS - 30 * 60_000;
  const inFlight = [{ taskId: "dup", runId: "round-shared", startedAtMs: shared, phase: "implementing" }];
  const records = [
    // The SAME run, already on the outcome carrier: must collapse to the in-flight interval.
    { task: "dup", run_id: "round-shared", started_at: iso(shared), ended_at: iso(NOW_MS - 10 * 60_000), final_state: "completed", mechanical_fan_in: { outcome: "merged" } },
    // Two DISTINCT tasks in the SAME driver round (run_id is the driver-process round id, shared by
    // every task that lifetime) — deduping on run_id would collapse these; both must survive
    // (gap-dashboard-gantt-runid-dedup-collapses-driver-round-shared-id).
    { task: "peer-a", run_id: "round-shared", started_at: iso(NOW_MS - 50 * 60_000), ended_at: iso(NOW_MS - 40 * 60_000), final_state: "completed", mechanical_fan_in: null },
    { task: "peer-b", run_id: "round-shared", started_at: iso(NOW_MS - 45 * 60_000), ended_at: iso(NOW_MS - 35 * 60_000), final_state: "completed", mechanical_fan_in: null },
  ];

  const merged = mergeLiveAndHistoryIntervals(inFlight, records, windowStartMs, NOW_MS);

  assert.deepEqual(merged.map((x) => `${x.taskId}@${x.startMs}`).sort(), [
    `dup@${shared}`,
    `peer-a@${NOW_MS - 50 * 60_000}`,
    `peer-b@${NOW_MS - 45 * 60_000}`,
  ], "the shared run collapses to one interval; the two peer tasks sharing its run_id both survive");

  const dup = merged.find((x) => x.taskId === "dup");
  assert.equal(dup.phase, "implementing", "the in-flight side wins the dedup, so the open phase survives");
  assert.equal(dup.endMs, NOW_MS, "…and so does its open end");
  assert.equal(dup.finalState, null, "the historical terminal state is NOT copied onto the in-flight interval");
});

// ── AC4: the versioned cross-project equivalence vector ────────────────────────────────────────────

test("AC4: the versioned equivalence vector replays exactly (the artifact a consumer is handed describes the shipped behaviour)", () => {
  const doc = JSON.parse(fs.readFileSync(VECTORS_PATH, "utf8"));

  assert.equal(doc.schemaVersion, 1, "the vector carries a schema version so a consumer can detect an incompatible revision");
  assert.equal(doc.contract, "quay/dashboard-kernel");
  assert.ok(Array.isArray(doc.vectors) && doc.vectors.length >= 3, "the vector must cover packing, overflow and window filtering");
  assert.equal(new Set(doc.vectors.map((v) => v.name)).size, doc.vectors.length, "vector names are unique (they are the consumer's failure labels)");

  for (const v of doc.vectors) {
    const merged = mergeLiveAndHistoryIntervals(
      v.input.inFlight,
      v.input.records,
      v.input.windowStartMs,
      v.input.nowMs,
    );
    assert.deepEqual(merged, v.expectedMerged, `[${v.name}] merged intervals drifted from the published vector`);
    assert.deepEqual(packLanes(merged), v.expectedLanes, `[${v.name}] lane packing drifted from the published vector`);
  }
});

test("AC4: the vector's own inputs exercise every published state value", () => {
  const doc = JSON.parse(fs.readFileSync(VECTORS_PATH, "utf8"));
  const seen = new Set();
  for (const v of doc.vectors) {
    for (const x of v.expectedMerged) {
      if (x.phase != null) seen.add(`phase:${x.phase}`);
      if (x.finalState != null) seen.add(`final:${x.finalState}`);
    }
  }
  assert.ok(seen.has(`phase:${LIVE_INTERVAL_PHASES.find((p) => p === "implementing")}`),
    "the vector must show an in-flight phase, the half of the state vocabulary a consumer colours by phase");
  assert.ok(seen.has(`final:${LIVE_INTERVAL_FINAL_STATES.find((s) => s === "completed")}`),
    "…and a historical terminal state, the half it colours by outcome");
});

test("AC4: the state vocabulary the kernel publishes matches the union types it declares", () => {
  assert.deepEqual([...LIVE_INTERVAL_PHASES], ["implementing", "fan-in", "awaiting-land", "landed"]);
  assert.deepEqual([...LIVE_INTERVAL_FINAL_STATES], ["completed", "failed", "killed", "timed-out", "exited-not-landed"]);
});


function iso(ms) { return new Date(ms).toISOString(); }
registerIntegrationBoundary({ suiteFile: "packages/quay/test/dashboard-kernel.test.mjs", integrationFile: "packages/quay/test/dashboard-kernel.integration.mjs", workflowFile: ".github/workflows/build-integration.yml" });
