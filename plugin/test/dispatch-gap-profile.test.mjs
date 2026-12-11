// @test-group engine
// dispatch-gap-profile.test.mjs — task gap-dispatch-gap-slot-to-dispatch.
// Tests for plugin/scripts/dispatch-gap-profile.ts (the slot-release → dispatch gap / attribution
// instrument).
//
// Coverage map (the task's own ACs):
//   AC1 — `node --test plugin/test/dispatch-gap-profile.test.mjs` exits 0 and covers the five
//         required attribution classes with REAL fixtures: 50s poll, wrong-root, depends_on,
//         Touches, unknown.
//   AC3 — attribution coverage is reported by ms AND by count; every unknown sample carries raw
//         source refs (there is no `other=0` escape).
//   AC4 — the Touches verdict is produced by the production `checkTouchesPair` (a recorded block
//         that does NOT reproduce falls to unknown — negative control); the wrong-root verdict is
//         derived from the paths the EVENT records, never from process.cwd().
//   AC5 — the 50s counterfactual is a READING: `productionDefaultChanged` is false and no config
//         file is written.
//   3b  — a missing / corrupt / unseeded carrier is `not-evaluated` with a reason, never 0.
//
// Run: scripts/test.sh --for-task gap-dispatch-gap-slot-to-dispatch

import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { runProfile, GAP_CLASSES, MIN_SAMPLE_N, collectRecordedPaths, resolveRecordedRoot } from "../scripts/dispatch-gap-profile.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));

// ── tmp-dir carrier (the tmp-leak-pairing-check contract) ────────────────────────────────────────
const _tmpDirs = [];
after(() => {
  for (const dir of _tmpDirs) fs.rmSync(dir, { recursive: true, force: true });
});
function tmpDir(tag) {
  const dir = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), tag));
  _tmpDirs.push(dir);
  return dir;
}

// Frozen window: no fixture depends on today.
const START = Date.parse("2026-01-01T00:00:00.000Z");
const END = START + 72 * 3600_000;
const MIN = 60_000;
const at = (min) => new Date(START + min * MIN).toISOString();

// ── fixture writers ──────────────────────────────────────────────────────────────────────────────

function writeJsonl(file, records) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, records.map((r) => JSON.stringify(r)).join("\n") + "\n");
}

function taskFile(root, id, { status = "todo", dependsOn = [], touches = ["docs/analysis/shared.md"] } = {}) {
  const dep = dependsOn.length ? `\ndepends_on:\n${dependsOn.map((d) => `  - ${d}`).join("\n")}` : "";
  const body = `---\nid: ${id}\ntitle: fixture ${id}\nstatus: ${status}${dep}\n---\n\n## Touches\n\n${touches.map((t) => `- ${t}`).join("\n")}\n`;
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.writeFileSync(path.join(root, "tasks", `${id}.md`), body);
}

function driversYml(root, { cap = 1, intervalMs = 30_000 } = {}) {
  const text = `version: 1\n\nkinds:\n  worker:\n    cap: ${cap}\n    interval_ms: ${intervalMs}\n    reconcile_interval_secs: 300\n  promotion:\n    cap: 5\n    interval_ms: 30000\n`;
  fs.mkdirSync(path.join(root, "plugin", "scripts"), { recursive: true });
  fs.writeFileSync(path.join(root, "plugin", "scripts", "drivers.yml"), text);
}

/**
 * Build one fixture project. Every fixture shares the same spine:
 *   - a round BEFORE the window start (occupancy seed, so slot readings are evaluated);
 *   - task A dispatched at +30min and released at +40min (a REAL in-window slot release);
 *   - the candidate C dispatched at +40min + gapMin.
 * The per-class difference lives in C's ready instant, its depends_on, the rounds' pool/filter
 * trace, and the dispatch event's recorded provenance paths.
 */
function makeProject(tag, opts = {}) {
  const root = tmpDir(tag);
  const {
    cap = 1,
    intervalMs = 30_000,
    candidate = { id: "cand", readyMin: 35, dependsOn: [], touches: ["docs/analysis/shared.md"] },
    gapMin = 1,
    tasks = [],
    intervalRounds = null, // fn(min) -> round partial, applied to rounds inside [release, dispatch]
    dispatchProvenance = null,
    extraOutcomes = [],
    corruptRoundLine = false,
  } = opts;

  driversYml(root, { cap, intervalMs });
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(
    path.join(root, ".quay", "config.yml"),
    `providers:\n  native:\n    enabled: true\n    path: "./packages/quay-native"\n    tasks_dir: "./tasks"\n`,
  );

  // task files: the two constants + whatever the test needs
  taskFile(root, "task-a", { status: "done" });
  taskFile(root, candidate.id, { status: "ready", dependsOn: candidate.dependsOn, touches: candidate.touches });
  for (const t of tasks) taskFile(root, t.id, t);

  // status events: the candidate's ready flip (and the tasks the fixture declares)
  const events = [];
  events.push({ schema: "task-status-event/v1", taskId: "task-a", from: "todo", to: "ready", at: at(20), producer: { entry: path.join(root, "plugin", "scripts", "ready-pool-check.ts") } });
  events.push({ schema: "task-status-event/v1", taskId: "task-a", from: "ready", to: "done", at: at(45), producer: { entry: path.join(root, "plugin", "scripts", "worker-driver.ts") } });
  if (candidate.readyMin !== null) {
    events.push({ schema: "task-status-event/v1", taskId: candidate.id, from: "todo", to: "ready", at: at(candidate.readyMin), producer: { entry: path.join(root, "plugin", "scripts", "ready-pool-check.ts") } });
  }
  for (const e of opts.extraEvents ?? []) events.push(e);
  writeJsonl(path.join(root, ".quay", "task-status-events.jsonl"), events.sort((a, b) => Date.parse(a.at) - Date.parse(b.at)));

  // outcomes: A (dispatch + release) and C (dispatch)
  const outcomes = [
    { task: "task-a", dispatched_at: at(30), started_at: at(30), worker_exited_at: at(39), fanin_ended_at: at(40), ts: at(40) },
    ...extraOutcomes,
  ];
  const candDispatchMin = 40 + gapMin;
  outcomes.push({
    task: candidate.id,
    dispatched_at: at(candDispatchMin),
    started_at: at(candDispatchMin),
    ts: at(candDispatchMin + 1),
    ...(dispatchProvenance ? { provenance: dispatchProvenance } : {}),
  });
  writeJsonl(path.join(root, ".quay", "worker-outcome.jsonl"), outcomes);

  // rounds: the seed before the window + a 1-minute heartbeat through [40, 40+gapMin]
  const rounds = [{ ts: new Date(START - MIN).toISOString(), round: 1, in_flight: 0, pool: 0, stop_reason: "pool-empty (seed)", in_flight_tasks: [], filter_trace: [] }];
  let rn = 2;
  for (let m = 40; m <= candDispatchMin; m++) {
    const extra = intervalRounds ? intervalRounds(m) : {};
    rounds.push({
      ts: at(m),
      round: rn++,
      in_flight: cap === 1 ? 0 : extra.in_flight ?? 0,
      pool: 0,
      stop_reason: "pool-empty (fixture)",
      in_flight_tasks: [],
      filter_trace: [],
      ...extra,
    });
  }
  const roundText = rounds.map((r) => JSON.stringify(r)).join("\n") + "\n" + (corruptRoundLine ? '{"ts":"2026-01-02T00:00:00.000Z","round":\n' : "");
  fs.writeFileSync(path.join(root, ".quay", "worker-round.jsonl"), roundText);

  return { root, id: tag };
}

function profile(root, { extraProjects = [] } = {}) {
  return runProfile({
    projects: [{ id: path.basename(root), root }, ...extraProjects],
    endMs: END,
    windowHours: 72,
  });
}

function projectOf(doc, root) {
  return doc.projects.find((p) => p.root === path.resolve(root));
}

function classOf(sample) {
  return sample.classes.map((c) => c.class);
}

// ── AC1: the five required classes ───────────────────────────────────────────────────────────────

test("50s poll: a dispatch inside one observed poll cycle is attributed to poll-wait", async () => {
  // 52s gap = one ~50s cycle; rounds every 60s carry a non-empty pool with an EMPTY filter trace
  // (nothing filtered), so the driver simply had not dispatched yet.
  const p = makeProject("dgp-poll", {
    gapMin: 1, // 60s > 52s below? we use a 50s gap by shifting the dispatch
    intervalRounds: () => ({ in_flight: 0, pool: 1, filter_trace: [] }),
  });
  // rewrite the dispatch 52s after the release (sub-minute precision matters for this class)
  const outcomesFile = path.join(p.root, ".quay", "worker-outcome.jsonl");
  const lines = fs.readFileSync(outcomesFile, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const cand = lines.find((l) => l.task === "cand");
  cand.dispatched_at = new Date(START + 40 * MIN + 52_000).toISOString();
  cand.ts = new Date(START + 40 * MIN + 53_000).toISOString();
  // the last heartbeat must sit within 10 min of the dispatch (no driver-down exclusion)
  const roundsFile = path.join(p.root, ".quay", "worker-round.jsonl");
  const rs = fs.readFileSync(roundsFile, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  rs.push({ ts: new Date(START + 40 * MIN + 52_000).toISOString(), round: 99, in_flight: 0, pool: 1, stop_reason: "pool-empty (fixture)", in_flight_tasks: [], filter_trace: [] });
  writeJsonl(outcomesFile, lines);
  writeJsonl(roundsFile, rs.sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts)));

  const doc = await profile(p.root);
  const proj = projectOf(doc, p.root);
  assert.equal(proj.slotReleaseToDispatch.evaluated, true);
  assert.equal(proj.slotReleaseToDispatch.n, 1, "exactly one slot-release→dispatch sample");
  const sample = proj.samplesDetail[0];
  assert.deepEqual(classOf(sample), ["poll-wait"]);
  assert.equal(sample.spineSeconds >= 52 && sample.spineSeconds <= 53, true, `spine ${sample.spineSeconds}s`);
  assert.ok(sample.refs.some((r) => r.includes("poll budget")), "the poll-wait verdict names the observed poll budget");
});

test("wrong-root: a dispatch whose EVENT-recorded root is another project's root is wrong-root", async () => {
  const sibling = tmpDir("dgp-sibling");
  fs.mkdirSync(path.join(sibling, "tasks"), { recursive: true });
  const p = makeProject("dgp-wrongroot", {
    gapMin: 20, // long spine, so wrong-root must WIN over everything else
    intervalRounds: () => ({ in_flight: 0, pool: 0, filter_trace: [] }),
    dispatchProvenance: {
      role: "task-worker",
      argv: [
        "claude",
        "--mcp-config",
        JSON.stringify({ mcpServers: { plugin_quay_quay: { command: "node", args: [path.join(sibling, "plugin", "vendor", "quay", "dist", "quay.js"), "mcp"] } } }),
      ],
    },
  });
  const doc = await profile(p.root, { extraProjects: [{ id: "sibling", root: sibling }] });
  const proj = projectOf(doc, p.root);
  const sample = proj.samplesDetail[0];
  assert.deepEqual(classOf(sample), ["wrong-root"], "wrong-root takes priority in the spine ladder");
  assert.ok(proj.wrongRoot.mismatch >= 1, "the raw root reading is a MISMATCH, not a not-evaluated");
  assert.equal(proj.wrongRoot.samples[0].kind, "foreign-project");
  assert.match(proj.wrongRoot.samples[0].reason, /ANOTHER project's root/);
});

test("wrong-root negative control: a plugin-installation path is not-evaluated, never a match or a mismatch", () => {
  const pluginPath = "/home/someone/.claude/plugins/cache/quay/quay/0.34.0/scripts/dist/worker-driver.js";
  const r = resolveRecordedRoot(pluginPath, "/data/proj/a", ["/data/proj/b"]);
  assert.equal(r.verdict, "not-evaluated");
  assert.equal(r.kind, "plugin-install");
  // and the harness transcript dir DOES answer the question (it encodes the cwd)
  const harness = resolveRecordedRoot("/home/someone/.claude/projects/-data-proj-a/abc.jsonl", "/data/proj/a", ["/data/proj/b"]);
  assert.equal(harness.verdict, "match");
  const foreignHarness = resolveRecordedRoot("/home/someone/.claude/projects/-data-proj-b/abc.jsonl", "/data/proj/a", ["/data/proj/b"]);
  assert.equal(foreignHarness.verdict, "mismatch");
});

test("depends_on: the candidate was not ready because its depends_on edge was live at the release instant", async () => {
  const p = makeProject("dgp-deps", {
    gapMin: 31, // dispatch at +71min, i.e. one minute AFTER the candidate becomes ready at +70
    candidate: { id: "cand", readyMin: 70, dependsOn: ["prereq"], touches: ["docs/analysis/shared.md"] },
    tasks: [{ id: "prereq", status: "todo", touches: ["docs/other.md"] }],
    // the prereq is still todo at the release instant; it only becomes done later
    extraEvents: [{ schema: "task-status-event/v1", taskId: "prereq", from: "ready", to: "done", at: at(60), producer: { entry: "/x/worker-driver.ts" } }],
    intervalRounds: () => ({ in_flight: 0, pool: 0, filter_trace: [] }),
  });
  const doc = await profile(p.root);
  const proj = projectOf(doc, p.root);
  const sample = proj.samplesDetail[0];
  assert.equal(sample.primaryClass, "depends-on");
  assert.ok(classOf(sample).includes("depends-on"));
  assert.ok(
    sample.refs.some((r) => r.includes("depends_on unmet") && r.includes("prereq") && r.includes("judgeDeps")),
    `supply ref names the live edge: ${sample.refs.join(" | ")}`,
  );
});

test("Touches: a recorded block that the production checkTouchesPair reproduces is attributed to touches", async () => {
  const p = makeProject("dgp-touches", {
    gapMin: 10, // 600s spine > one poll cycle
    candidate: { id: "cand", readyMin: 35, dependsOn: [], touches: ["docs/analysis/shared.md"] },
    tasks: [{ id: "peer", status: "ready", touches: ["docs/analysis/shared.md"] }],
    intervalRounds: () => ({
      in_flight: 0,
      pool: 1,
      filter_trace: [{ task: "cand", filter: "touchesDisjointOrAged", blocker: "peer", overlapFiles: ["docs/analysis/shared.md"] }],
      in_flight_tasks: ["peer"],
    }),
  });
  // the overlapFiles path must exist in the tree for the expander to see the overlap
  fs.mkdirSync(path.join(p.root, "docs", "analysis"), { recursive: true });
  fs.writeFileSync(path.join(p.root, "docs", "analysis", "shared.md"), "shared\n");

  const doc = await profile(p.root);
  const proj = projectOf(doc, p.root);
  const sample = proj.samplesDetail[0];
  assert.deepEqual(classOf(sample), ["touches"]);
  assert.ok(sample.refs.some((r) => r.includes("checkTouchesPair=true")));
});

test("Touches negative control: a recorded block that does NOT reproduce falls to unknown (never touches)", async () => {
  const p = makeProject("dgp-touches-negctl", {
    gapMin: 10,
    candidate: { id: "cand", readyMin: 35, dependsOn: [], touches: ["docs/analysis/a.md"] },
    tasks: [{ id: "peer", status: "ready", touches: ["docs/analysis/b.md"] }],
    intervalRounds: () => ({
      in_flight: 0,
      pool: 1,
      filter_trace: [{ task: "cand", filter: "touchesDisjointOrAged", blocker: "peer", overlapFiles: ["docs/analysis/a.md"] }],
      in_flight_tasks: ["peer"],
    }),
  });
  fs.mkdirSync(path.join(p.root, "docs", "analysis"), { recursive: true });
  fs.writeFileSync(path.join(p.root, "docs", "analysis", "a.md"), "a\n");
  fs.writeFileSync(path.join(p.root, "docs", "analysis", "b.md"), "b\n");

  const doc = await profile(p.root);
  const proj = projectOf(doc, p.root);
  const sample = proj.samplesDetail[0];
  assert.deepEqual(classOf(sample), ["unknown"], "a non-reproducing block is NOT trusted");
  assert.ok(sample.refs.some((r) => r.includes("no touches/selector/root witness")));
});

test("unknown: an unexplained spine keeps its raw source refs (no `other=0` escape)", async () => {
  const p = makeProject("dgp-unknown", {
    gapMin: 10,
    candidate: { id: "cand", readyMin: 35, touches: ["docs/analysis/shared.md"] },
    intervalRounds: () => ({ in_flight: 0, pool: 1, filter_trace: null }), // the pool step did not run
  });
  const doc = await profile(p.root);
  const proj = projectOf(doc, p.root);
  const sample = proj.samplesDetail[0];
  assert.equal(sample.primaryClass, "unknown");
  assert.ok(sample.refs.length >= 5, "refs carry the dispatch line, the release line, occupancy and the spine witness");
  assert.ok(sample.refs.some((r) => r.startsWith("worker-outcome.jsonl:")), "the raw carrier line is named");
  // the artifact's unknownSamples rows reproduce the same refs (AC3)
  assert.equal(proj.attribution.unknownSamples.length, 1);
  assert.ok(proj.attribution.unknownSamples[0].refs.length >= 5);
  assert.ok(proj.attribution.coverageByCount < 1);
});

// ── AC2 / AC3: the aggregate rows ────────────────────────────────────────────────────────────────

test("every project renders n, P50/P95, >50s and >100s shares, and flags insufficient-sample under n<20", async () => {
  const p = makeProject("dgp-row", { gapMin: 1, intervalRounds: () => ({ in_flight: 0, pool: 1, filter_trace: [] }) });
  const doc = await profile(p.root);
  const row = projectOf(doc, p.root).slotReleaseToDispatch;
  assert.equal(row.n, 1);
  assert.equal(row.insufficientSample, true);
  assert.equal(row.n < MIN_SAMPLE_N, true);
  assert.equal(typeof row.p50Ms, "number");
  assert.equal(typeof row.p95Ms, "number");
  assert.equal(typeof row.gt50sShare, "number");
  assert.equal(typeof row.gt100sShare, "number");
  // a project with NO sample must be not-evaluated (n:0), never a 0-ms percentile
  const empty = tmpDir("dgp-empty");
  fs.mkdirSync(path.join(empty, "tasks"), { recursive: true });
  writeJsonl(path.join(empty, ".quay", "worker-round.jsonl"), []);
  const doc2 = await runProfile({ projects: [{ id: "empty", root: empty }], endMs: END, windowHours: 72 });
  const row2 = doc2.projects[0].slotReleaseToDispatch;
  assert.equal(row2.evaluated, false);
  assert.equal(row2.p50Ms, null);
  assert.equal(row2.p95Ms, null);
  assert.ok(row2.reason.length > 0);
});

test("AC3: coverage is reported by ms and by count, and the class table always sums to the sample count", async () => {
  const p = makeProject("dgp-cover", { gapMin: 1, intervalRounds: () => ({ in_flight: 0, pool: 1, filter_trace: [] }) });
  const doc = await profile(p.root);
  const a = projectOf(doc, p.root).attribution;
  assert.equal(a.evaluated, true);
  const sumCount = GAP_CLASSES.reduce((x, c) => x + a.byCount[c], 0);
  assert.equal(sumCount, a.n, "every sample has exactly one primary class");
  assert.equal(typeof a.coverageByMs, "number");
  assert.equal(typeof a.coverageByCount, "number");
  assert.ok(a.coverageByMs <= 1 && a.coverageByMs >= 0);
  for (const c of GAP_CLASSES) assert.ok(c in a.byMs, `class ${c} is always rendered`);
});

// ── AC5: the counterfactual is a reading, never a change ────────────────────────────────────────

test("AC5: the poll-zero counterfactual reports avoided idle slot-hours and changes no production default", async () => {
  const p = makeProject("dgp-cf", { gapMin: 1, intervalRounds: () => ({ in_flight: 0, pool: 1, filter_trace: [] }) });
  const before = new Set(fs.readdirSync(p.root));
  const doc = await profile(p.root);
  const cf = projectOf(doc, p.root).counterfactual;
  assert.equal(cf.productionDefaultChanged, false);
  assert.equal(cf.evaluated, true);
  assert.equal(typeof cf.avoidedIdleSlotHours, "number");
  assert.equal(typeof cf.theoreticalCeilingDispatchesPerHour, "number");
  assert.equal(typeof cf.upliftPoint, "number");
  // no config was written or modified by the reading
  const after = new Set(fs.readdirSync(p.root));
  assert.deepEqual([...after].sort(), [...before].sort());
  assert.equal(doc.threshold.criterion.includes("≥10%"), true);
  assert.equal(typeof doc.threshold.proceedToEventDispatch, "boolean");
});

// ── 3b: unreadable inputs are not zeros ─────────────────────────────────────────────────────────

test("3b: a corrupt round line is counted (never dropped) and a missing carrier is not-evaluated", async () => {
  const p = makeProject("dgp-corrupt", { gapMin: 1, corruptRoundLine: true, intervalRounds: () => ({ in_flight: 0, pool: 1, filter_trace: [] }) });
  const doc = await profile(p.root);
  const proj = projectOf(doc, p.root);
  const roundSrc = proj.sources.find((s) => s.type === "worker-round");
  assert.equal(roundSrc.malformed, 1, "the torn line is counted, not silently dropped");
  const legacy = proj.sources.find((s) => s.type === "dispatch-record (legacy)");
  assert.equal(legacy.exists, false);
  assert.equal(legacy.evaluated, false);
  assert.match(legacy.reason, /carrier absent/);
  assert.equal(legacy.inWindowRecords, null, "an absent carrier renders null, not 0");
});

test("3b: no occupancy seed renders the slot row not-evaluated instead of pretending it is 0", async () => {
  const root = tmpDir("dgp-noseed");
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.writeFileSync(path.join(root, "tasks", "cand.md"), "---\nid: cand\nstatus: ready\n---\n\n## Touches\n\n- x.md\n");
  driversYml(root, { cap: 5 });
  // a dispatch but NO round at all before it, and no pre-window outcome ⇒ no seed
  writeJsonl(path.join(root, ".quay", "worker-outcome.jsonl"), [{ task: "cand", dispatched_at: at(30), ts: at(31) }]);
  writeJsonl(path.join(root, ".quay", "task-status-events.jsonl"), [{ taskId: "cand", from: "todo", to: "ready", at: at(20) }]);
  const doc = await runProfile({ projects: [{ id: "noseed", root }], endMs: END, windowHours: 72 });
  const proj = doc.projects[0];
  assert.equal(proj.capacity.occupancyEvaluated, false);
  assert.equal(proj.slotReleaseToDispatch.evaluated, false);
  assert.equal(proj.slotReleaseToDispatch.p50Ms, null);
  assert.match(proj.capacity.occupancySeedSource, /not-evaluated/);
});

// ── the refs really are raw: path collection ─────────────────────────────────────────────────────

test("collectRecordedPaths descends into JSON-in-a-string argv values (the real provenance shape)", () => {
  const paths = collectRecordedPaths({
    argv: [
      "claude",
      "--mcp-config",
      JSON.stringify({ mcpServers: { q: { command: "node", args: ["/opt/quay/dist/quay.js", "mcp"] } } }),
    ],
  });
  assert.ok(paths.includes("/opt/quay/dist/quay.js"), `got ${JSON.stringify(paths)}`);
});
