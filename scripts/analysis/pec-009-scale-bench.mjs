// pec-009-scale-bench.mjs — PEC-009: does the PEC-008 projection API stay usable at 1k/3k tasks?
//
// ── WHAT THIS IS ────────────────────────────────────────────────────────────────────────────
// A REPEATABLE benchmark over the SAME reader PEC-008 defines (`graph-projection.ts`), never a
// second implementation: a scale number produced by a different reader would be a number about
// that reader. It measures five things the goal names — ingest, full projection, a time-range
// query, a theme query and the incremental (dirty) query — and writes them to
// `docs/analysis/pec-009-scale-bench.json` for the shared checker
// (`scripts/analysis/pec-008-009-projection-scale.mjs --segment pec-009`).
//
// ── THE INPUTS (AC2: a real slice AND an artificially padded thousand) ─────────────────────
//   real-quay-slice   every `tasks/*.md` in THIS checkout, one source per file (the real counts are
//                     re-read from disk on every run and recorded, never hardcoded).
//   synthetic-1000    tasks padded to 1000, plus a task-history report overlay (themes +
//                     developments) so the relation/theme views have real rows to project.
//   synthetic-3000    the same shape at 3000 — the growth pair. A 3× input is what turns
//                     「linear」 from an assumption into a ratio.
// The task-file carriers contribute ZERO relations by construction (a task file asserts no edge);
// that is reported as `zeroRelationSourceRatio = 1` for the real slice instead of being hidden.
//
// ── WHAT THIS IS NOT (the honesty rules) ───────────────────────────────────────────────────
// · NO THRESHOLDS. A duration on this host says nothing about another host. The artifact records
//   raw p50/p95 samples and only INTERPRETS ratios between two datasets measured in the same run.
// · NO ESTIMATES. Every number in the artifact is a measured sample (or a count read off the
//   built store). There is no "expected" field.
// · NO SHRINKING. The 3000-task dataset is measured even when it is slow; a slow reading is a
//   DEFECT to record (`defects[]`), never a reason to lower the input size (AC4).
// · NO HIDING. Store truncation is surfaced, not smoothed: PEC-003 caps the ingest journal
//   (`MAX_INGEST_RECORDS`), and `incremental.readings.journalTruncated` reports when the cap was
//   reached instead of letting a journal-based delta look complete (硬规则 3b).
// · COST IS DECOMPOSED, NOT SUMMED. `projectIncremental` is measured twice — once through `root`
//   (carrier read included) and once with an injected store (diff only) — because the read term is
//   O(store bytes) and is NOT a property of the delta. Presenting their sum as "the incremental
//   query costs X" would be exactly the exogenous-N mistake AC3 forbids.
//
// ── RUN ────────────────────────────────────────────────────────────────────────────────────
//   node scripts/analysis/pec-009-scale-bench.mjs \
//     [--out docs/analysis/pec-009-scale-bench.json] [--repetitions 5] \
//     [--datasets real-quay-slice,synthetic-1000,synthetic-3000] [--follow-up-task <taskId>]
// Exit: 0 written · 2 usage · 1 the benchmark itself broke (never「a slow reading」).
//
// The checker imports `runBenchmark` and re-runs it at a SMALL size: that is what makes
// 「指标来自实际运行」 a predicate instead of a claim about a committed file.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import * as S from "../../packages/quay/src/semantic/graph/graph-store.ts";
import * as P from "../../packages/quay/src/semantic/graph/graph-projection.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HERE, "..", "..");
export const DEFAULT_OUT_REL = "docs/analysis/pec-009-scale-bench.json";
export const BENCH_SCHEMA = "quay-pec-009-scale-bench/v1";

/** The three inputs. `real` reads its size from disk so the artifact can never claim a task count
 *  the checkout does not have. */
export const DATASET_SPECS = Object.freeze([
  { id: "real-quay-slice", kind: "real", reportOverlay: false, description: "every tasks/*.md in this checkout, one source per file" },
  { id: "synthetic-1000", kind: "synthetic", taskCount: 1000, reportOverlay: true, description: "1000 synthetic task files + a report overlay (themes/developments)" },
  { id: "synthetic-3000", kind: "synthetic", taskCount: 3000, reportOverlay: true, description: "3000 synthetic task files + a report overlay — the growth pair's upper end" },
]);

/** Change amounts for the incremental readings: absolute source counts, plus ALL. A percentage
 *  would move with the dataset and make the two datasets incomparable. */
export const CHANGE_LEVELS = Object.freeze([0, 1, 10, 100, "all"]);

const TIME_RANGE = Object.freeze({ from: "2026-12-27T00:00:00.000Z", to: "2026-12-27T23:59:59.999Z" });
const SAMPLE_LIMIT = 200; // a consumer page, not the whole graph — every query reading is a page

const TEMP_ROOTS = [];
function tempRoot(label) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `pec009-${label}-`));
  TEMP_ROOTS.push(root);
  return root;
}

export function cleanupBenchTemps() {
  for (const root of TEMP_ROOTS) {
    try {
      fs.rmSync(root, { recursive: true, force: true });
    } catch {
      /* a scratch dir we cannot remove is not a verdict */
    }
  }
  TEMP_ROOTS.length = 0;
}

// ── STATISTICS ─────────────────────────────────────────────────────────────────────────────

/** Nearest-rank percentile. With n samples the 95th is the ceil(0.95·n)-th smallest — no
 *  interpolation, so the number printed is always a MEASURED sample. */
export function percentile(sortedAscending, fraction) {
  if (sortedAscending.length === 0) return null;
  const rank = Math.max(1, Math.ceil(fraction * sortedAscending.length));
  return sortedAscending[Math.min(rank, sortedAscending.length) - 1];
}

export function summarizeSamples(samples) {
  const sorted = [...samples].sort((left, right) => left - right);
  const mean = samples.reduce((sum, value) => sum + value, 0) / (samples.length || 1);
  return {
    n: samples.length,
    samples,
    p50: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    min: sorted.length > 0 ? sorted[0] : null,
    max: sorted.length > 0 ? sorted[sorted.length - 1] : null,
    meanMs: Number(mean.toFixed(3)),
  };
}

/** Time `fn` `repetitions` times after `warmup` untimed calls. `fn` must be self-contained: every
 *  sample starts from the state IT creates, so a previous sample can never make the next one cheap. */
export function measure(fn, { repetitions = 5, warmup = 1 } = {}) {
  for (let index = 0; index < warmup; index += 1) fn();
  const samples = [];
  for (let index = 0; index < repetitions; index += 1) {
    const started = process.hrtime.bigint();
    fn();
    samples.push(Number((Number(process.hrtime.bigint() - started) / 1e6).toFixed(3)));
  }
  return summarizeSamples(samples);
}

// ── INPUT CARRIERS ─────────────────────────────────────────────────────────────────────────

export function realTaskFiles(tasksDir = path.join(REPO_ROOT, "tasks")) {
  const names = fs
    .readdirSync(tasksDir)
    .filter((name) => name.endsWith(".md"))
    .sort();
  return names.map((name) => {
    const filePath = path.join(tasksDir, name);
    return { taskId: name.replace(/\.md$/, ""), filePath, text: fs.readFileSync(filePath, "utf8") };
  });
}

/** A deterministic synthetic task file: no randomness, no clock, so two runs build the same store. */
export function syntheticTaskText(index) {
  const id = `scale-task-${String(index).padStart(5, "0")}`;
  const status = ["ready", "todo", "done", "needs-human"][index % 4];
  return [
    "---",
    `id: ${id}`,
    `title: Synthetic scale task ${index}`,
    `status: ${status}`,
    "labels:",
    "  - scale",
    `  - shard-${index % 7}`,
    "---",
    "",
    "## Acceptance Criteria",
    "",
    `- [ ] synthetic criterion ${index}`,
    "",
  ].join("\n");
}

/** A task-history report over `taskIds`. One theme per 10 tasks, one development per task: that
 *  yields 1 `belongs_to` + 1 `evidenced_by` edge per task, the density PEC-008's four views need. */
export function syntheticReport(taskIds, { reportRunId = "run-pec009-bench" } = {}) {
  const themeCount = Math.max(1, Math.floor(taskIds.length / 10));
  const H = (ch) => `sha256:${String(ch).repeat(64)}`;
  const themes = [];
  for (let index = 0; index < themeCount; index += 1) {
    const anchorTaskId = taskIds[index] ?? taskIds[0];
    themes.push({
      id: `scale-theme-${index}`,
      key: `scale-theme-key-${index}`,
      title: `Scale theme ${index}`,
      summary: `synthetic theme ${index} over ${taskIds.length} tasks`,
      taskIds: [],
      evidenceRefs: [{ taskId: anchorTaskId, section: "Acceptance Criteria", startLine: 11, endLine: 13, excerptHash: H("d") }],
    });
  }
  const taskSemantics = taskIds.map((taskId, index) => ({
    taskId,
    title: `Synthetic scale task ${index}`,
    status: ["ready", "todo", "done", "needs-human"][index % 4],
    labels: ["scale", `shard-${index % 7}`],
    dependsOn: [],
    lastEventAt: "2026-12-27T10:00:00.000Z",
    timeSource: "status-event",
  }));
  const developments = taskIds.map((taskId, index) => ({
    id: `scale-dev-${index}`,
    themeId: `scale-theme-${index % themeCount}`,
    taskId,
    at: "2026-12-27T10:00:00.000Z",
    evidence: [{ taskId, section: "Acceptance Criteria", startLine: 11, endLine: 13, excerptHash: H("d") }],
  }));
  return {
    schema: "quay-task-history-report/v1",
    schemaVersion: "1",
    promptVersion: "pec-009-scale-bench",
    generatedAt: "2026-12-28T00:00:00.000Z",
    snapshotHash: H("1"),
    inputHash: H("2"),
    reportHash: H("3"),
    reportRunId,
    themes,
    taskSemantics,
    developments,
  };
}

/** The run's sources for a spec — the ONE definition both the builder and the delta readings use. */
export function sourcesOf(spec, realFiles) {
  if (spec.kind === "real") {
    return realFiles.map((file) => ({
      sourceKey: `task-file:${file.taskId}`,
      taskId: file.taskId,
      text: file.text,
      filePath: file.filePath,
      produce: () => S.sliceFromTaskFile({ text: file.text, taskId: file.taskId, filePath: file.filePath }),
    }));
  }
  const sources = [];
  for (let index = 0; index < spec.taskCount; index += 1) {
    const taskId = `scale-task-${String(index).padStart(5, "0")}`;
    const text = syntheticTaskText(index);
    sources.push({
      sourceKey: `task-file:${taskId}`,
      taskId,
      text,
      filePath: `tasks/${taskId}.md`,
      produce: () => S.sliceFromTaskFile({ text, taskId, filePath: `tasks/${taskId}.md` }),
    });
  }
  if (spec.reportOverlay) {
    const report = syntheticReport(sources.map((source) => source.taskId), { reportRunId: `run-pec009-${spec.id}` });
    sources.push({
      sourceKey: `task-history-report:${report.reportRunId}`,
      taskId: null,
      text: null,
      filePath: null,
      produce: () => S.sliceFromTaskHistoryReport({ report, reportRunId: report.reportRunId }),
    });
  }
  return sources;
}

/** Ingest every source into a fresh store. Returns the store plus the outcome tally (a failure is
 *  recorded, never retried into looking like success). */
export function buildStore({ label, sources, workspaceScope }) {
  const root = tempRoot(label);
  const created = S.createGraphStore({ root, workspaceScope, at: "2026-12-28T00:00:00.000Z" });
  if (created.state !== "created") throw new Error(`createGraphStore → ${created.state}`);
  const store = created.store;
  const outcomes = { applied: 0, unchanged: 0, failed: 0 };
  const failures = [];
  for (const source of sources) {
    const outcome = S.ingestSource(store, { sourceKey: source.sourceKey, sourceFingerprint: S.fingerprintOfText(source.text ?? source.sourceKey), produce: source.produce, at: "2026-12-28T00:00:01.000Z" });
    outcomes[outcome.state] = (outcomes[outcome.state] ?? 0) + 1;
    if (outcome.state === "failed") failures.push({ sourceKey: source.sourceKey, reason: outcome.reason });
  }
  return { root, store, outcomes, failures };
}

// ── COMPOSITION (AC3: the readings must be EXPLAINABLE, so the input is described) ──────────

export function compositionOf(store) {
  const nodesByKind = {};
  let undatedNodes = 0;
  for (const node of Object.values(store.nodes)) {
    nodesByKind[node.kind] = (nodesByKind[node.kind] ?? 0) + 1;
    if (node.temporal.datePrecision === "unknown") undatedNodes += 1;
  }
  const relationsByKind = {};
  for (const relation of Object.values(store.relations)) relationsByKind[relation.kind] = (relationsByKind[relation.kind] ?? 0) + 1;
  const nodeCount = Object.keys(store.nodes).length;
  const relationCount = Object.keys(store.relations).length;
  const watermarks = Object.values(store.watermarks);
  const zeroRelationSources = watermarks.filter((watermark) => watermark.relationIds.length === 0).length;
  const zeroNodeSources = watermarks.filter((watermark) => watermark.nodeIds.length === 0).length;
  const incompleteSources = watermarks.filter((watermark) => (watermark.incomplete ?? []).length > 0).length;
  const themeNodeCount = nodesByKind.theme ?? 0;
  return {
    nodeCount,
    relationCount,
    nodesByKind,
    relationsByKind,
    sourceCount: watermarks.length,
    zeroRelationSourceCount: zeroRelationSources,
    zeroRelationSourceRatio: watermarks.length === 0 ? null : Number((zeroRelationSources / watermarks.length).toFixed(4)),
    zeroNodeSourceCount: zeroNodeSources,
    incompleteSourceCount: incompleteSources,
    undatedNodeCount: undatedNodes,
    unknownNodeRatio: nodeCount === 0 ? null : Number((undatedNodes / nodeCount).toFixed(4)),
    themeNodeCount,
    relationEdgesPerTheme: themeNodeCount === 0 ? null : Number((relationCount / themeNodeCount).toFixed(3)),
    // PEC-003 caps the journal; a delta read off it is unsound at this size. Reported, not smoothed.
    ingestJournalRecords: store.ingests.length,
    ingestJournalTruncated: store.ingests.length >= S.MAX_INGEST_RECORDS,
    ingestJournalCap: S.MAX_INGEST_RECORDS,
  };
}

// ── HOST / WORKING SET ────────────────────────────────────────────────────────────────────

export function hostReadings() {
  const cpus = os.cpus();
  return {
    platform: os.platform(),
    arch: os.arch(),
    nodeVersion: process.version,
    cpuCount: cpus.length,
    cpuModel: cpus[0] ? cpus[0].model.trim() : null,
    totalMemBytes: os.totalmem(),
    freeMemBytes: os.freemem(),
    loadavgAtStart: os.loadavg(),
    osRelease: os.release(),
  };
}

/** Whole-process working set. It INCLUDES the harness, so it is an upper bound on the benchmark's
 *  own footprint — labelled as such rather than attributed to the graph. */
export function workingSet() {
  const usage = process.memoryUsage();
  return { heapUsedBytes: usage.heapUsed, rssBytes: usage.rss, externalBytes: usage.external, arrayBuffersBytes: usage.arrayBuffers };
}

// ── MEASUREMENTS ──────────────────────────────────────────────────────────────────────────

function mutateFingerprints(sources, changedCount) {
  const changed = changedCount === "all" ? sources.length : Math.min(changedCount, sources.length);
  return {
    changedCount: changed,
    sources: sources.map((source, index) => ({
      sourceKey: source.sourceKey,
      // The CURRENT fingerprint of an unchanged source: the watermark's own value when the caller
      // presents watermarks, else the fingerprint the builder ingested. Only the changed sources'
      // fingerprints move — the slice is unchanged, so the cost difference between 0 and k changed
      // sources is the delta machinery, not a bigger payload.
      sourceFingerprint: index < changed ? `sha256:${"f".repeat(64)}` : (source.sourceFingerprint ?? S.fingerprintOfText(source.text ?? source.sourceKey)),
    })),
  };
}

function projectQuery(root, query) {
  return P.projectView({ root, query });
}

/** Every reading for ONE built dataset. Ordered so the persisting write happens before the queries
 *  that must read it back from disk (the consumer's actual path). */
export function measureDataset({ spec, sources, built, repetitions }) {
  const { root, store } = built;
  S.writeGraphStore(root, store, "2026-12-28T00:00:09.000Z");
  const storeBytes = fs.statSync(S.storeFileFor(root)).size;
  const composition = compositionOf(store);
  const watermarkSources = Object.values(store.watermarks).map((watermark) => ({ sourceKey: watermark.sourceKey, sourceFingerprint: watermark.sourceFingerprint }));
  const themeIds = Object.values(store.nodes).filter((node) => node.kind === "theme").map((node) => node.id.replace(/^theme:/, "")).sort();
  const readings = {};

  // ── ingest: full build from scratch (fresh root + fresh store per sample) ──
  readings["ingest.full"] = measure(
    () => {
      const fresh = buildStore({ label: `${spec.id}-full`, sources, workspaceScope: `workspace:${spec.id}` });
      if (fresh.failures.length > 0) throw new Error(`ingest failures during benchmark: ${JSON.stringify(fresh.failures.slice(0, 3))}`);
      if (Object.keys(fresh.store.nodes).length !== composition.nodeCount) {
        throw new Error(`ingest.full produced ${Object.keys(fresh.store.nodes).length} nodes, the persisted dataset has ${composition.nodeCount}`);
      }
    },
    { repetitions },
  );
  readings["ingest.full"].perSourceMs = Number((readings["ingest.full"].p50 / Math.max(1, sources.length)).toFixed(4));
  readings["ingest.full"].sourceCount = sources.length;

  // ── ingest: the all-unchanged pass (the short-circuit path a polling loop exercises) ──
  readings["ingest.unchanged"] = measure(
    () => {
      const reloaded = S.readGraphStore(root);
      if (reloaded.state !== "ok" || !reloaded.store) throw new Error(`readGraphStore → ${reloaded.state}`);
      for (const source of sources) {
        S.ingestSource(reloaded.store, { sourceKey: source.sourceKey, sourceFingerprint: S.fingerprintOfText(source.text ?? source.sourceKey), produce: source.produce, at: "2026-12-28T00:00:02.000Z" });
      }
    },
    { repetitions },
  );

  // ── ingest: the delta (k changed sources produce real work; the rest short-circuit) ──
  const produceBySource = new Map(sources.map((source) => [source.sourceKey, source.produce]));
  for (const level of CHANGE_LEVELS) {
    if (level === 0) continue;
    const { changedCount, sources: mutated } = mutateFingerprints(sources, level);
    const key = `ingest.delta-${level === "all" ? "all" : level}`;
    readings[key] = measure(
      () => {
        const reloaded = S.readGraphStore(root);
        if (reloaded.state !== "ok" || !reloaded.store) throw new Error(`readGraphStore → ${reloaded.state}`);
        for (const source of mutated) {
          S.ingestSource(reloaded.store, { sourceKey: source.sourceKey, sourceFingerprint: source.sourceFingerprint, produce: produceBySource.get(source.sourceKey), at: "2026-12-28T00:00:03.000Z" });
        }
      },
      { repetitions },
    );
    readings[key].changedSources = changedCount;
  }

  // ── projections: all four views + each view on its own page ──
  readings["projection.all"] = measure(() => {
    const all = P.projectAll({ root });
    for (const view of P.PROJECTION_VIEWS) if (all[view].state !== "ok") throw new Error(`${view} → ${all[view].state}: ${all[view].reason ?? ""}`);
  }, { repetitions });
  for (const view of P.PROJECTION_VIEWS) {
    const result = projectQuery(root, { view, limit: SAMPLE_LIMIT });
    if (result.state !== "ok") throw new Error(`${view} → ${result.state}: ${result.reason ?? ""}`);
    readings[`projection.${view}`] = measure(() => projectQuery(root, { view, limit: SAMPLE_LIMIT }), { repetitions });
    readings[`projection.${view}`].rowsReturned = result.page.returned;
    readings[`projection.${view}`].rowsTotal = result.page.total;
    readings[`projection.${view}`].unknownCount = result.unknown.count;
  }

  // ── the time-range query (a bounded window, not the whole timeline) ──
  readings["query.timeRange"] = measure(() => {
    const result = projectQuery(root, { view: "timeline", from: TIME_RANGE.from, to: TIME_RANGE.to, limit: SAMPLE_LIMIT });
    if (result.state !== "ok") throw new Error(`timeRange → ${result.state}: ${result.reason ?? ""}`);
  }, { repetitions });
  {
    const result = projectQuery(root, { view: "timeline", from: TIME_RANGE.from, to: TIME_RANGE.to, limit: SAMPLE_LIMIT });
    readings["query.timeRange"].rowsReturned = result.page.returned;
    readings["query.timeRange"].rowsTotal = result.page.total;
    readings["query.timeRange"].window = { ...TIME_RANGE };
  }

  // ── the theme query: one theme when the dataset has any, else the theme view itself ──
  if (themeIds.length > 0) {
    const themeId = themeIds[0];
    readings["query.theme"] = measure(() => {
      const result = projectQuery(root, { view: "themes", themeId, limit: SAMPLE_LIMIT });
      if (result.state !== "ok") throw new Error(`theme → ${result.state}: ${result.reason ?? ""}`);
    }, { repetitions });
    readings["query.theme"].themeId = themeId;
    readings["query.theme"].rowsTotal = projectQuery(root, { view: "themes", themeId, limit: SAMPLE_LIMIT }).page.total;
  } else {
    readings["query.theme"] = {
      state: "not-evaluated",
      reason: "this dataset's carriers assert no theme nodes (a task-file-only slice), so a theme query has nothing to answer — the themes view was still measured",
      blocking: false,
    };
  }

  // ── the incremental (dirty) query, decomposed ──
  // `throughRoot` includes the carrier read (O(store bytes)); `diffOnly` injects the already-read
  // store. Reporting the two separately is what makes 「输入变化量 ↔ 耗时」 explainable instead of
  // hiding a constant O(n) read inside a claim about the delta.
  const read = S.readGraphStore(root);
  if (read.state !== "ok" || !read.store) throw new Error(`readGraphStore → ${read.state}`);
  readings["incremental.read"] = measure(() => S.readGraphStore(root), { repetitions });
  for (const level of CHANGE_LEVELS) {
    const { changedCount, sources: presented } = mutateFingerprints(watermarkSources, level);
    const key = `incremental.diff-${level === "all" ? "all" : level}`;
    readings[key] = measure(() => {
      const result = P.projectIncremental({ root, sources: presented });
      if (result.state !== "ok") throw new Error(`projectIncremental → ${result.state}: ${result.reason ?? ""}`);
      if (result.readings.changed !== changedCount) throw new Error(`projectIncremental reported changed=${result.readings.changed}, the input changed ${changedCount}`);
    }, { repetitions });
    readings[key].changedSources = changedCount;
    readings[key].unchangedSources = presented.length - changedCount;
    readings[`${key}.diffOnly`] = measure(() => {
      const result = P.projectIncremental({ root, sources: presented, store: read });
      if (result.state !== "ok") throw new Error(`projectIncremental(injected) → ${result.state}: ${result.reason ?? ""}`);
      if (result.readings.changed !== changedCount) throw new Error(`projectIncremental(injected) reported changed=${result.readings.changed}, the input changed ${changedCount}`);
    }, { repetitions });
    const probe = P.projectIncremental({ root, sources: presented, store: read });
    readings[`${key}.diffOnly`].affectedNodeIds = probe.readings.affectedNodeIds.length;
    readings[`${key}.diffOnly`].affectedRelationIds = probe.readings.affectedRelationIds.length;
    readings[`${key}.diffOnly`].journalTruncated = probe.readings.journalTruncated;
  }

  return {
    id: spec.id,
    kind: spec.kind,
    description: spec.description,
    taskCount: spec.kind === "real" ? sources.length : spec.taskCount,
    sourceCounts: { total: sources.length, taskFiles: sources.filter((source) => source.taskId !== null).length, reports: sources.filter((source) => source.taskId === null).length },
    storeBytes,
    composition,
    ingestOutcomes: built.outcomes,
    ingestFailures: built.failures.length,
    workingSet: workingSet(),
    readings,
  };
}

// ── GROWTH (AC4: is there a quadratic path? record it, never hide it) ─────────────────────

/** Compare the same op across two datasets measured in the SAME run. `taskRatio` is the input
 *  ratio; `timeRatio` above `taskRatio * tolerance` is superlinear. No absolute threshold: the
 *  classifier is a RATIO, which survives a slower or busier host. */
export const GROWTH_TOLERANCE = 1.5;

/** A ratio needs a duration above the wall clock's resolution to mean anything. Below this, the
 *  excess over the linear prediction is smaller than the run-to-run spread of a sub-millisecond
 *  sample, so the ratio is NOISE and is classified as such — not quietly as a defect, and not
 *  quietly as linear either. */
export const MEASUREMENT_NOISE_FLOOR_MS = 5;

export function growthAnalysis(datasets, fromId = "synthetic-1000", toId = "synthetic-3000") {
  const from = datasets.find((dataset) => dataset.id === fromId);
  const to = datasets.find((dataset) => dataset.id === toId);
  if (!from || !to) return { pair: [fromId, toId], state: "not-evaluated", reason: "one of the growth pair's datasets was not measured in this run", ops: [] };
  const taskRatio = to.composition.nodeCount / Math.max(1, from.composition.nodeCount);
  const ops = [];
  for (const op of Object.keys(from.readings).sort()) {
    const left = from.readings[op];
    const right = to.readings[op];
    if (!right || typeof left.p50 !== "number" || typeof right.p50 !== "number") continue;
    const timeRatio = Number((right.p50 / Math.max(left.p50, 0.001)).toFixed(3));
    const linearBound = Number((taskRatio * GROWTH_TOLERANCE).toFixed(3));
    // How much of the growth is BEYOND what a linear term predicts (in ms). Under the noise floor
    // this number cannot be distinguished from measurement jitter.
    const excessOverLinearMs = Number((right.p50 - taskRatio * left.p50).toFixed(3));
    let classification;
    if (timeRatio <= linearBound) classification = "linear-or-flat";
    else if (excessOverLinearMs < MEASUREMENT_NOISE_FLOOR_MS) classification = "within-noise";
    // 「superlinear」 is a claim about the RATIO **and** about an excess the clock can see.
    else classification = "superlinear";
    ops.push({ op, fromP50: left.p50, toP50: right.p50, timeRatio, linearBound, excessOverLinearMs, classification });
  }
  const superlinear = ops.filter((entry) => entry.classification === "superlinear");
  return {
    pair: [fromId, toId],
    taskRatio: Number(taskRatio.toFixed(3)),
    tolerance: GROWTH_TOLERANCE,
    noiseFloorMs: MEASUREMENT_NOISE_FLOOR_MS,
    ops,
    superlinearOps: superlinear.map((entry) => entry.op),
  };
}

/** Code paths a superlinear reading can be attributed to. Attribution is a HYPOTHESIS with a
 *  location and a falsifier — not a conclusion (硬规则 4 推论四). */
const SUPERLINEAR_HYPOTHESES = {
  "projection.themes": {
    // The pre-fix shape (a full relation-table scan TWICE per theme row) was removed by
    // gap-theme-projection-quadratic-themescope-relations-scan; keeping that sentence here would send
    // the next investigator to a function that no longer scans, so the hypothesis follows the code.
    hypothesis: "the theme view now costs one relation-table pass (`buildThemeScopeIndex`) plus Σ degree over each theme's 1-hop neighbourhood, so a superlinear reading means a theme's NEIGHBOURHOOD grows with the input (a hub node), or a new per-row path was added beside it",
    falsifier: "hold the relation count constant while themes grow (and the reverse): if the ratio does not follow the per-theme incident-edge count, this attribution is wrong",
    path: "packages/quay/src/semantic/graph/history-query.ts:buildThemeScopeIndex (once) + themeScopeIn (per row, from graph-projection.ts:buildThemeRows)",
  },
  "projection.all": {
    hypothesis: "composite reading: the four views run in sequence, so `all` inherits whichever view's term grew — read `growth.ops` for the superlinear view before attributing to this one",
    falsifier: "if every individual view is linear while `all` is superlinear, or if fixing the superlinear view leaves `all`'s ratio unchanged, this attribution is wrong",
    path: "packages/quay/src/semantic/graph/graph-projection.ts:projectAll",
  },
  "projection.residuals": {
    hypothesis: "the residual view's per-row subject lookup scans the claim layer for every residual",
    falsifier: "hold residuals constant and grow unrelated nodes: the ratio should stay flat",
    path: "packages/quay/src/semantic/graph/graph-projection.ts:buildResidualRows",
  },
};

export function defectsFrom(growth, { followUpTask = null } = {}) {
  const defects = [];
  for (const op of growth.superlinearOps ?? []) {
    const reading = growth.ops.find((entry) => entry.op === op);
    const attribution = SUPERLINEAR_HYPOTHESES[op] ?? { hypothesis: "unattributed: no code path has been proposed for this reading", falsifier: "—", path: null };
    defects.push({
      id: `pec-009-superlinear-${op.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`,
      kind: "superlinear-cost",
      op,
      reading: { fromP50: reading.fromP50, toP50: reading.toP50, timeRatio: reading.timeRatio, linearBound: reading.linearBound, taskRatio: growth.taskRatio },
      attribution,
      // AC4: the reading is KEPT and the input is NOT shrunk; the work is carried to a follow-up.
      disposition: "recorded, inputs NOT shrunk",
      followUpTask,
    });
  }
  return defects;
}

// ── THE RUN ──────────────────────────────────────────────────────────────────────────────

export function runBenchmark(options = {}) {
  const repetitions = Number.isInteger(options.repetitions) && options.repetitions > 0 ? options.repetitions : 5;
  // `specs` lets the CHECKER re-run the same pipeline at a small size: the code path under test is
  // identical, only N differs — which is what makes 「measured, not estimated」 a predicate.
  const specs = options.specs ?? DATASET_SPECS.filter((spec) => (options.datasetIds ?? DATASET_SPECS.map((entry) => entry.id)).includes(spec.id));
  if (specs.length === 0) throw new Error(`no dataset spec matched ${JSON.stringify(options.datasetIds)}`);
  const realFiles = specs.some((spec) => spec.kind === "real") ? realTaskFiles() : [];
  const startedAt = new Date().toISOString();
  const host = hostReadings();
  const datasets = [];
  for (const spec of specs) {
    const sources = sourcesOf(spec, realFiles);
    const built = buildStore({ label: spec.id, sources, workspaceScope: `workspace:${spec.id}` });
    datasets.push(measureDataset({ spec, sources, built, repetitions }));
  }
  const growth = growthAnalysis(datasets);
  const defects = defectsFrom(growth, { followUpTask: options.followUpTask ?? null });
  return {
    schema: BENCH_SCHEMA,
    generatedBy: "scripts/analysis/pec-009-scale-bench.mjs",
    command: options.command ?? "node scripts/analysis/pec-009-scale-bench.mjs",
    startedAt,
    finishedAt: new Date().toISOString(),
    repetitions,
    measurementContract: {
      statistic: "nearest-rank p50/p95 over the recorded samples (every printed number is a measured sample)",
      warmupSamples: 1,
      thresholds: "none absolute — a duration is a fact about THIS host; only ratios between two datasets measured in the same run are interpreted",
      exogenousN: "taskCount/nodeCount is exogenous; durations are compared at the same N, or across N with the ratio recorded alongside",
      costDecomposition: "incremental.diff-* (carrier read included) vs incremental.diff-*.diffOnly (diff only) vs incremental.read (read only) — the three terms are reported separately on purpose",
      gc: "not forced; samples are raw wall-clock",
    },
    host,
    datasets,
    growth,
    defects,
    limits: buildLimits(datasets, defects),
    reproducibility: {
      deterministicInputs: true,
      seed: null,
      note: "inputs are index-derived (no randomness, no clock); durations vary with host load, counts do not. Re-running at a smaller size exercises the same code path.",
    },
  };
}

/** The heaviest projection IN THIS RUN, read off the recorded samples. A limit sentence that names a
 *  ranking nobody measured goes stale the moment one term is fixed: this artifact used to say 「the
 *  theme view remains the heaviest projection」, and that stopped being true once
 *  gap-theme-projection-quadratic-themescope-relations-scan hoisted the per-theme relation scan into
 *  one index — `projection.timeline` overtook it. The sentence is derived now, not asserted. */
function heaviestProjection(datasets) {
  const ops = ["projection.timeline", "projection.themes", "projection.relations", "projection.residuals"];
  let best = null;
  for (const dataset of datasets) {
    for (const op of ops) {
      const p50 = dataset.readings?.[op]?.p50;
      if (typeof p50 !== "number") continue;
      if (best === null || p50 > best.p50) best = { op, p50, dataset: dataset.id };
    }
  }
  return best === null ? "not-evaluated (no projection sample in this run)" : `${best.op} (p50 ${best.p50}ms on ${best.dataset})`;
}

/** DoD: the current scale ceiling and the known bottlenecks, in the artifact the checker reads. */
function buildLimits(datasets, defects) {
  const maxTasks = datasets.reduce((max, dataset) => Math.max(max, dataset.taskCount), 0);
  const maxNodes = datasets.reduce((max, dataset) => Math.max(max, dataset.composition.nodeCount), 0);
  const journalTruncated = datasets.filter((dataset) => dataset.composition.ingestJournalTruncated).map((dataset) => dataset.id);
  return {
    scaleValidated: { datasets: datasets.map((dataset) => dataset.id), maxTaskCount: maxTasks, maxNodeCount: maxNodes, note: "validated means MEASURED at this size, not promised" },
    scaleCap: `measured up to ${maxTasks} task carriers / ${maxNodes} graph nodes in one store; beyond this no reading exists — the next size must be measured, not extrapolated`,
    knownBottlenecks: [
      {
        area: "themes projection",
        description: defects.some((defect) => defect.op === "projection.themes")
          ? "superlinear in this run: see defects[] for the measured ratio and the attributed code path"
          : `no superlinear reading in this run; the heaviest projection in this run is ${heaviestProjection(datasets)} (read off the samples, not asserted)`,
        reading: datasets.map((dataset) => ({ dataset: dataset.id, p50: dataset.readings["projection.themes"]?.p50 ?? null })),
      },
      {
        area: "carrier read",
        description: "every projection/query re-reads and re-parses the whole store file: O(store bytes) per call, independent of how much changed. The incremental query cannot avoid this term on its own — it is measured as `incremental.read` and is why `projectIncremental` also accepts an injected store",
        reading: datasets.map((dataset) => ({ dataset: dataset.id, storeBytes: dataset.storeBytes, readP50: dataset.readings["incremental.read"]?.p50 ?? null })),
      },
      {
        area: "ingest journal",
        description: journalTruncated.length > 0
          ? `PEC-003 caps the ingest journal at ${S.MAX_INGEST_RECORDS} records; reached by ${journalTruncated.join(", ")}. A delta derived from the journal would be incomplete at these sizes — the incremental query therefore derives from watermarks and reports journalTruncated instead`
          : `PEC-003 caps the ingest journal at ${S.MAX_INGEST_RECORDS} records; not reached by these datasets`,
        reading: datasets.map((dataset) => ({ dataset: dataset.id, records: dataset.composition.ingestJournalRecords, truncated: dataset.composition.ingestJournalTruncated })),
      },
    ],
    externalGraphDatabase: false,
    storage: "the existing PEC-003 local store only (one JSON file per workspace); no graph database, no cache, no second graph",
    noTruncation: { allSourcesIngested: datasets.every((dataset) => dataset.ingestFailures === 0), datasetIds: datasets.map((dataset) => dataset.id), note: "every input source was ingested; failures would be counted, never dropped" },
  };
}

// ── CLI ───────────────────────────────────────────────────────────────────────────────────

function parseArgs(argv) {
  const options = { out: path.join(REPO_ROOT, DEFAULT_OUT_REL), repetitions: 5, datasetIds: null, followUpTask: null };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--out") options.out = path.resolve(argv[(index += 1)] ?? "");
    else if (arg.startsWith("--out=")) options.out = path.resolve(arg.slice("--out=".length));
    else if (arg === "--repetitions") options.repetitions = Number(argv[(index += 1)]);
    else if (arg.startsWith("--repetitions=")) options.repetitions = Number(arg.slice("--repetitions=".length));
    else if (arg === "--datasets") options.datasetIds = String(argv[(index += 1)] ?? "").split(",").filter(Boolean);
    else if (arg.startsWith("--datasets=")) options.datasetIds = arg.slice("--datasets=".length).split(",").filter(Boolean);
    else if (arg === "--follow-up-task") options.followUpTask = argv[(index += 1)] ?? null;
    else if (arg.startsWith("--follow-up-task=")) options.followUpTask = arg.slice("--follow-up-task=".length);
    else throw new Error(`unknown argument ${JSON.stringify(arg)}`);
  }
  return options;
}

function main(argv) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (err) {
    process.stderr.write(`${(err && err.message) || err}\n`);
    process.exit(2);
  }
  if (!Number.isInteger(options.repetitions) || options.repetitions <= 0) {
    process.stderr.write("--repetitions must be a positive integer\n");
    process.exit(2);
  }
  try {
    const result = runBenchmark({
      repetitions: options.repetitions,
      datasetIds: options.datasetIds ?? undefined,
      followUpTask: options.followUpTask,
      command: `node scripts/analysis/pec-009-scale-bench.mjs --repetitions ${options.repetitions}${options.followUpTask ? ` --follow-up-task ${options.followUpTask}` : ""} --out ${DEFAULT_OUT_REL}`,
    });
    fs.mkdirSync(path.dirname(options.out), { recursive: true });
    fs.writeFileSync(options.out, JSON.stringify(result, null, 2) + "\n");
    const lines = [`pec-009 scale bench · schema=${result.schema} · repetitions=${result.repetitions}`];
    for (const dataset of result.datasets) {
      lines.push(
        `  ${dataset.id}: tasks=${dataset.taskCount} sources=${dataset.sourceCounts.total} nodes=${dataset.composition.nodeCount} relations=${dataset.composition.relationCount} store=${dataset.storeBytes}B unknownRatio=${dataset.composition.unknownNodeRatio} zeroRelationSources=${dataset.composition.zeroRelationSourceRatio}`,
      );
      for (const [op, reading] of Object.entries(dataset.readings)) {
        if (typeof reading.p50 === "number") lines.push(`    ${op.padEnd(34)} p50=${String(reading.p50).padStart(9)}ms p95=${String(reading.p95).padStart(9)}ms n=${reading.n}`);
      }
    }
    if (result.growth.superlinearOps && result.growth.superlinearOps.length > 0) lines.push(`  superlinear ops: ${result.growth.superlinearOps.join(", ")}`);
    lines.push(`  wrote ${path.relative(REPO_ROOT, options.out) || options.out}`);
    process.stdout.write(lines.join("\n") + "\n");
    process.exit(0);
  } catch (err) {
    process.stderr.write(`bench failed: ${(err && err.stack) || err}\n`);
    process.exit(1);
  } finally {
    cleanupBenchTemps();
  }
}

const invokedDirectly = process.argv[1] !== undefined && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (invokedDirectly) main(process.argv.slice(2));
