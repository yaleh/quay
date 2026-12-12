// @test-group engine
// execution-throughput-profile.test.mjs — task gap-exec-profile-72h-critical-path.
// Tests for plugin/scripts/execution-throughput-profile.ts (the frozen 72h execution-stage baseline).
//
// Coverage map (the task's own ACs):
//   AC1 — `node --test plugin/test/execution-throughput-profile.test.mjs` exits 0; fixtures cover
//         COMPLETE / MISSING / CORRUPT carriers. A missing or corrupt carrier is NEVER rendered as 0
//         (the healthy-empty shape) — it is `evaluated:false` + reason + `n:null/p50:null`.
//   AC2 — a real project fixture with ≥2 source types writes path/sha256/lineCount per source;
//         an unreadable project is explicitly NOT-EVALUATED in the artifact.
//   AC3 — the artifact renders ALL 12 stage rows per project (≥8), each with n and percentile when
//         evaluated; landed tasks/h, retry/task P50/P95 and slot busy/idle carry their denominators.
//   AC4 — complexity carries changed-lines / Touches / test-tier buckets; n<5 is
//         insufficientSample with NO statistics (no cross-bucket extrapolation).
//   AC5 — two replays of the SAME frozen input produce an identical canonical JSON sha256 once
//         generatedAt is removed; the live freeze and the snapshot replay agree on source sha256.
//
// Run: scripts/test.sh --for-task gap-exec-profile-72h-critical-path

import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  runProfile,
  canonicalSha256,
  canonicalForReplay,
  STAGE_IDS,
  SOURCE_SPECS,
  MIN_BUCKET_N,
  testTierOf,
  countsTowardChangedLines,
  readSourceWindow,
  readGitExtract,
  workerSessionOf,
} from "../scripts/execution-throughput-profile.ts";
// The OTHER exported name of the same predicate (routine finding …-dup-size-accounting-predicate…).
import { countsTowardSize } from "../scripts/task-granularity-advice.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.join(HERE, "..", "scripts", "execution-throughput-profile.ts");

// Window used by every fixture: a frozen, non-now 72h slice so the test never depends on today.
const WINDOW_END = Date.parse("2026-01-04T00:00:00.000Z");
const WINDOW_HOURS = 72;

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

function writeJsonl(dir, name, records) {
  fs.mkdirSync(path.join(dir, ".quay"), { recursive: true });
  fs.writeFileSync(path.join(dir, ".quay", name), records.map((r) => JSON.stringify(r)).join("\n") + "\n");
}

function g(dir, args, { env = {}, allowFail = false } = {}) {
  try {
    return execFileSync("git", ["-C", dir, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, ...env },
    });
  } catch (e) {
    if (allowFail) return String(e.stdout ?? "");
    throw e;
  }
}

function commit(dir, msg, iso) {
  g(dir, ["add", "-A"]);
  g(dir, ["commit", "-qm", msg], {
    env: { GIT_AUTHOR_DATE: iso, GIT_COMMITTER_DATE: iso },
  });
}

const TASK_FILE = [
  "---",
  "id: t-done",
  "title: fixture task",
  "status: ready",
  "labels:",
  "  - gap",
  "parent: null",
  "children: []",
  "---",
  "## Proposal",
  "",
  "fixture proposal body long enough to be a real task body for the fixture.",
  "",
  "## AC",
  "",
  "- [ ] fixture",
  "",
  "## DoD",
  "",
  "fixture dod body long enough to be a real task body for the fixture.",
  "",
  "## Touches",
  "",
  "- `src/a.ts`",
  "- `src/a.test.ts`",
  "",
].join("\n");

/** A COMPLETE project fixture: a real git repo with a landed task + in-window driver carriers.
 *  Timestamps are inside WINDOW so `git log --since/--until` and every stage see them. */
function makeCompleteProject() {
  const dir = tmpDir("etp-complete-");
  fs.mkdirSync(path.join(dir, "tasks"), { recursive: true });
  fs.mkdirSync(path.join(dir, "src"), { recursive: true });
  fs.writeFileSync(path.join(dir, "tasks", "t-done.md"), TASK_FILE);
  fs.writeFileSync(path.join(dir, "src", "a.ts"), "export const a = 1;\n");

  g(dir, ["init", "-q", "-b", "develop"]);
  g(dir, ["config", "user.email", "t@example.com"]);
  g(dir, ["config", "user.name", "t"]);
  commit(dir, "base", "2026-01-01T00:00:00Z");

  // task branch: an implementation + its unit test (test tier = unit)
  g(dir, ["checkout", "-q", "-b", "task/t-done"]);
  fs.writeFileSync(path.join(dir, "src", "a.ts"), "export const a = 1;\nexport const b = 2;\nexport const c = 3;\n");
  fs.writeFileSync(path.join(dir, "src", "a.test.ts"), "// fixture test\nexport {};\n");
  commit(dir, "impl", "2026-01-02T08:00:00Z");

  // develop advances, then the task merges it back — the landing-merge carrier
  g(dir, ["checkout", "-q", "develop"]);
  fs.writeFileSync(path.join(dir, "src", "other.ts"), "export const other = 0;\n");
  commit(dir, "develop advances", "2026-01-02T09:00:00Z");
  g(dir, ["checkout", "-q", "task/t-done"]);
  g(dir, ["merge", "--no-ff", "-m", "Merge branch 'develop' into task/t-done", "develop"], {
    env: { GIT_AUTHOR_DATE: "2026-01-02T10:00:00Z", GIT_COMMITTER_DATE: "2026-01-02T10:00:00Z" },
  });
  g(dir, ["checkout", "-q", "develop"]);
  g(dir, ["merge", "--ff-only", "-q", "task/t-done"]);

  // the acceptance flip — fan-in's own product, the "accepted + landed" carrier
  fs.writeFileSync(path.join(dir, "tasks", "t-done.md"), TASK_FILE.replace("status: ready", "status: done"));
  commit(dir, "tasks: 翻 t-done done（driver 机械 fan-in）", "2026-01-03T12:00:00Z");

  // ── drivers' raw carriers, all inside the 72h window ──
  writeJsonl(dir, "task-status-events.jsonl", [
    { ts: "2026-01-03T09:00:00Z", taskId: "t-done", from: "todo", to: "ready", kind: "promote" },
  ]);
  writeJsonl(dir, "promotion-outcome.jsonl", [
    { ts: "2026-01-03T09:00:00Z", task_id: "t-done", action: "promote", result: { ok: true, detail: "todo->ready" } },
  ]);
  writeJsonl(dir, "worker-outcome.jsonl", [
    {
      // The real carrier's `ended_at` is `fanin_ended_at` (worker + fan-in); the worker SESSION end
      // is `worker_exited_at`. `suite_started_at` is the same-record suite-wait pair.
      ts: "2026-01-03T11:40:05Z",
      task: "t-done",
      started_at: "2026-01-03T09:30:00Z",
      worker_exited_at: "2026-01-03T10:30:00Z",
      suite_started_at: "2026-01-03T10:40:00Z",
      ended_at: "2026-01-03T11:40:05Z",
      fanin_ended_at: "2026-01-03T11:40:05Z",
      wall_clock_ms: 7805000,
      final_state: "completed",
    },
    {
      ts: "2026-01-03T13:30:00Z",
      task: "t-retry",
      started_at: "2026-01-03T13:00:00Z",
      worker_exited_at: "2026-01-03T13:30:00Z",
      ended_at: "2026-01-03T13:30:00Z",
      wall_clock_ms: 1800000,
      final_state: "exited-not-landed",
    },
    {
      ts: "2026-01-03T15:00:00Z",
      task: "t-retry",
      started_at: "2026-01-03T14:00:00Z",
      worker_exited_at: "2026-01-03T15:00:00Z",
      ended_at: "2026-01-03T15:00:00Z",
      wall_clock_ms: 3600000,
      final_state: "completed",
    },
  ]);
  writeJsonl(dir, "worker-round.jsonl", [
    { ts: "2026-01-03T09:00:00Z", round: 1, action: "wait", in_flight: 0, pool: 1 },
    { ts: "2026-01-03T09:10:00Z", round: 2, action: "wait", in_flight: 0, pool: 1 },
    { ts: "2026-01-03T09:20:00Z", round: 3, action: "dispatch", in_flight: 1, pool: 0 },
    { ts: "2026-01-03T09:30:00Z", round: 4, action: "dispatch", in_flight: 1, pool: 0 },
    { ts: "2026-01-03T10:30:00Z", round: 5, action: "wait", in_flight: 0, pool: 1 },
  ]);
  writeJsonl(dir, "checker-cost.jsonl", [
    { at: "2026-01-03T09:00:01Z", name: "c1", ms: 100, n: 1 },
    { at: "2026-01-03T09:00:02Z", name: "c2", ms: 200, n: 1 },
    { at: "2026-01-03T09:00:03Z", name: "c3", ms: 300, n: 1 },
  ]);
  writeJsonl(dir, "verification-round.jsonl", [
    { ts: "2026-01-03T11:30:00Z", round: 1, durationMs: 900000, state: "green" },
  ]);
  writeJsonl(dir, "per-task-suite-records.jsonl", [
    { ts: "2026-01-03T10:50:00Z", taskId: "t-done", durationMs: 60000, state: "green" },
  ]);
  writeJsonl(dir, "fan-in-step-trace.jsonl", [
    { event: "step-begin", step: "merge-develop", task: "t-done", runId: "run-1", ts: "2026-01-03T10:40:00.000Z" },
    {
      event: "step-end",
      step: "merge-develop",
      task: "t-done",
      runId: "run-1",
      ts: "2026-01-03T10:40:30.000Z",
      durationMs: 30000,
      ok: true,
    },
    { event: "step-begin", step: "typecheck", task: "t-done", runId: "run-1", ts: "2026-01-03T10:40:31.000Z" },
    {
      event: "step-end",
      step: "typecheck",
      task: "t-done",
      runId: "run-1",
      ts: "2026-01-03T10:40:35.000Z",
      durationMs: 4000,
      ok: true,
    },
    { event: "step-begin", step: "scoped-gate", task: "t-done", runId: "run-1", ts: "2026-01-03T10:40:36.000Z" },
    {
      event: "step-end",
      step: "scoped-gate",
      task: "t-done",
      runId: "run-1",
      ts: "2026-01-03T10:50:36.000Z",
      durationMs: 600000,
      ok: true,
    },
    { event: "step-begin", step: "suite-start", task: "t-done", runId: "run-1", ts: "2026-01-03T10:50:40.000Z" },
    {
      event: "step-end",
      step: "suite-end",
      task: "t-done",
      runId: "run-1",
      ts: "2026-01-03T11:30:00.000Z",
      durationMs: 2360000,
      ok: true,
    },
    { event: "step-begin", step: "ff", task: "t-done", runId: "run-1", ts: "2026-01-03T11:40:00.000Z" },
    {
      event: "step-end",
      step: "ff",
      task: "t-done",
      runId: "run-1",
      ts: "2026-01-03T11:40:05.000Z",
      durationMs: 5000,
      ok: true,
    },
  ]);
  return dir;
}

function stageOf(profile, id) {
  return profile.stages.find((s) => s.id === id);
}

const COMPLETE = makeCompleteProject();
const COMPLETE_RUN = await runProfile({
  projects: [{ id: "complete", root: COMPLETE }],
  endMs: WINDOW_END,
  windowHours: WINDOW_HOURS,
  generatedAt: "2026-01-04T00:00:00.000Z",
});
const P = COMPLETE_RUN.projects[0];

// ── AC1 / AC3: every stage row exists and the evaluated ones carry n + percentiles ───────────────

test("AC3: the artifact renders ALL twelve stage rows (>=8), with n and P50/P95 where evaluated", () => {
  assert.ok(STAGE_IDS.length >= 8, "the stage vocabulary is at least 8");
  assert.deepEqual(
    P.stages.map((s) => s.id),
    [...STAGE_IDS],
    "every stage id is rendered in the fixed order",
  );
  for (const id of ["queue", "worker-llm", "tool", "shell", "scoped-test", "suite", "fan-in", "land", "merge-develop", "typecheck", "suite-wait"]) {
    const s = stageOf(P, id);
    assert.equal(s.evaluated, true, `${id} must be evaluated on the complete fixture`);
    assert.equal(s.n, s.n === null ? null : s.n, `${id} n present`);
    assert.ok(typeof s.n === "number" && s.n > 0, `${id} carries a positive n`);
    assert.ok(typeof s.p50 === "number", `${id} carries a numeric P50`);
    assert.ok(typeof s.p95 === "number", `${id} carries a numeric P95`);
  }
});

test("AC3: the selector stage is honestly NOT-EVALUATED (no raw carrier records its duration)", () => {
  const s = stageOf(P, "selector");
  assert.equal(s.evaluated, false);
  assert.equal(s.n, null, "not-evaluated carries n:null, never n:0");
  assert.equal(s.p50, null);
  assert.equal(s.p95, null);
  assert.match(s.reason, /no-carrier/i);
});

test("AC3: landed tasks/h, retry/task and slot each carry a denominator", () => {
  assert.equal(P.landed.acceptedTasks, 1);
  assert.equal(P.landed.landedCommits, 1);
  assert.equal(P.landed.windowHours, 72);
  assert.equal(P.landed.tasksPerHour, Math.round((1 / 72) * 1e6) / 1e6);
  assert.match(P.landed.denominator, /72h/);

  assert.equal(P.retry.nTasks, 2, "t-done + t-retry");
  assert.equal(P.retry.nRounds, 3);
  assert.equal(P.retry.retriesPerTaskP50, 0);
  assert.equal(P.retry.retriesPerTaskP95, 1);
  assert.match(P.retry.denominator, /rounds−1|rounds-1/);

  assert.equal(P.slot.evaluated, true);
  assert.equal(P.slot.nRounds, 5);
  assert.equal(P.slot.busyRoundRatio, 0.4, "2 of 5 rounds had in_flight>0");
  // Intervals 09:00→09:10 (idle), 09:10→09:20 (idle), 09:20→09:30 (busy), 09:30→10:30 (busy, but
  // the 60m gap is CAPPED to the 10m dtCap: a long gap is driver downtime, not a busy interval).
  // ⇒ busy 20m / total 40m = 0.5. The cap is what makes a stopped driver indistinguishable from a
  // quiet one *not* count as busy time.
  assert.equal(P.slot.busyTimeRatio, 0.5, "20m busy / 40m capped total");
  assert.match(P.slot.denominator, /time-weighted/);
});

// ── AC2: source fingerprints + a project-level NOT-EVALUATED face ────────────────────────────────

test("AC2: each readable source writes path, sha256 and lineCount; >=2 source types are present", () => {
  const readable = P.sources.filter((s) => s.evaluated);
  assert.ok(readable.length >= 2, "at least two readable source types");
  for (const s of readable) {
    assert.ok(typeof s.path === "string" && path.isAbsolute(s.path), `${s.type} path is absolute`);
    assert.match(s.sha256, /^[0-9a-f]{64}$/, `${s.type} sha256 is a 64-hex digest`);
    assert.ok(typeof s.lineCount === "number" && s.lineCount > 0, `${s.type} lineCount is a real count`);
    assert.ok(typeof s.windowRecordCount === "number");
  }
  assert.equal(P.evaluated, true);
});

test("AC1/AC2: a MISSING project/carrier is not-evaluated, and its stage values are null — never 0", () => {
  const dir = tmpDir("etp-missing-");
  return runProfile({
    projects: [{ id: "missing", root: dir }],
    endMs: WINDOW_END,
    windowHours: WINDOW_HOURS,
    generatedAt: "2026-01-04T00:00:00.000Z",
  }).then((doc) => {
    const p = doc.projects[0];
    assert.equal(p.evaluated, false);
    assert.ok(p.reason, "the project names why it is not-evaluated");
    for (const s of p.sources) {
      assert.equal(s.lineCount, null, `${s.type}: an absent carrier has lineCount null, not 0`);
      assert.match(s.reason ?? "", /carrier-missing/);
    }
    for (const s of p.stages) {
      assert.equal(s.evaluated, false, `${s.id} is not-evaluated`);
      assert.equal(s.n, null, `${s.id} n is null, not 0`);
      assert.equal(s.p50, null, `${s.id} p50 is null, not 0`);
      assert.notStrictEqual(s.p50, 0, "a missing carrier must not read as a healthy 0");
      assert.ok(s.reason, `${s.id} states a reason`);
    }
    assert.equal(p.landed, null, "landed is null, not { acceptedTasks: 0 }");
  });
});

test("AC1: a CORRUPT carrier is not-evaluated (never 0), and a mixed carrier reports malformed lines", async () => {
  const dir = tmpDir("etp-corrupt-");
  fs.mkdirSync(path.join(dir, ".quay"), { recursive: true });
  // every in-window line is invalid JSON
  fs.writeFileSync(
    path.join(dir, ".quay", "worker-outcome.jsonl"),
    '{"ts":"2026-01-02T00:00:00Z","task":\n{"ts":"2026-01-02T01:00:00Z","task":\n',
  );
  const doc = await runProfile({
    projects: [{ id: "corrupt", root: dir }],
    endMs: WINDOW_END,
    windowHours: WINDOW_HOURS,
    generatedAt: "2026-01-04T00:00:00.000Z",
  });
  const p = doc.projects[0];
  const src = p.sources.find((s) => s.type === "worker-outcome");
  assert.equal(src.evaluated, false);
  assert.match(src.reason, /unparseable/);
  assert.equal(src.lineCount, 2, "the lines exist — the file is not empty");
  assert.equal(src.malformedLines, 2);
  assert.equal(src.windowRecordCount, 0);
  const st = stageOf(p, "worker-llm");
  assert.equal(st.evaluated, false);
  assert.equal(st.n, null);
  assert.equal(st.p50, null);
  assert.notStrictEqual(st.p50, 0, "a corrupt carrier must not read as 0");

  // mixed: valid + corrupt ⇒ still evaluated, malformed counted, only the valid record sampled
  const mixed = tmpDir("etp-mixed-");
  fs.mkdirSync(path.join(mixed, ".quay"), { recursive: true });
  fs.writeFileSync(
    path.join(mixed, ".quay", "worker-outcome.jsonl"),
    JSON.stringify({
      ts: "2026-01-03T09:00:00Z",
      task: "t-x",
      started_at: "2026-01-03T08:30:00Z",
      worker_exited_at: "2026-01-03T09:00:00Z",
      ended_at: "2026-01-03T09:00:00Z",
      wall_clock_ms: 1800000,
      final_state: "completed",
    }) + "\n" + '{"ts":"2026-01-03T10:00:00Z","task":\n',
  );
  const md = await runProfile({
    projects: [{ id: "mixed", root: mixed }],
    endMs: WINDOW_END,
    windowHours: WINDOW_HOURS,
    generatedAt: "2026-01-04T00:00:00.000Z",
  });
  const mp = md.projects[0];
  const msrc = mp.sources.find((s) => s.type === "worker-outcome");
  assert.equal(msrc.evaluated, true);
  assert.equal(msrc.malformedLines, 1);
  assert.equal(msrc.windowRecordCount, 1);
  assert.equal(stageOf(mp, "worker-llm").n, 1);
});

test("AC1: a skipped/cached fan-in step is accounted for, NEVER sampled as a 0ms duration", async () => {
  const dir = tmpDir("etp-skipped-");
  writeJsonl(dir, "fan-in-step-trace.jsonl", [
    { event: "step-begin", step: "scoped-gate", task: "t-done", runId: "r", ts: "2026-01-03T10:40:36.000Z" },
    {
      event: "step-end",
      step: "scoped-gate",
      task: "t-done",
      runId: "r",
      ts: "2026-01-03T10:40:36.000Z",
      durationMs: 0,
      ok: true,
      reason: "no-scoped-command-declared",
    },
    { event: "step-begin", step: "merge-develop", task: "t-done", runId: "r", ts: "2026-01-03T10:40:00.000Z" },
    {
      event: "step-end",
      step: "merge-develop",
      task: "t-done",
      runId: "r",
      ts: "2026-01-03T10:40:30.000Z",
      durationMs: 30000,
      ok: true,
      reason: "cache-hit(worker-premerge)",
    },
  ]);
  const doc = await runProfile({
    projects: [{ id: "skipped", root: dir }],
    endMs: WINDOW_END,
    windowHours: WINDOW_HOURS,
    generatedAt: "2026-01-04T00:00:00.000Z",
  });
  const p = doc.projects[0];
  const scoped = stageOf(p, "scoped-test");
  assert.equal(scoped.evaluated, false, "no executed scoped-gate sample ⇒ not-evaluated");
  assert.equal(scoped.n, null);
  assert.equal(scoped.p50, null);
  assert.notStrictEqual(scoped.p50, 0, "a skipped step must not read as a 0ms scoped test");
  assert.match(scoped.reason, /no-executed-samples/);
  const acc = p.stepAccounting.find((s) => s.step === "scoped-gate");
  assert.equal(acc.records, 1);
  assert.equal(acc.executed, 0);
  assert.equal(acc.skipped, 1);
  assert.deepEqual(acc.reasons, { "no-scoped-command-declared": 1 });
  const mergeAcc = p.stepAccounting.find((s) => s.step === "merge-develop");
  assert.equal(mergeAcc.executed, 0);
  assert.equal(mergeAcc.cacheHit, 1);
  assert.equal(stageOf(p, "merge-develop").evaluated, false, "a cache hit is not an execution");
});

// ── AC4: complexity buckets ──────────────────────────────────────────────────────────────────────

test("AC4: changed-lines / Touches / test-tier axes exist; a bucket below n=5 carries NO statistics", () => {
  const axes = new Set(P.complexity.buckets.map((b) => b.axis));
  assert.deepEqual([...axes].sort(), ["changedLines", "testTier", "touches"]);
  assert.equal(P.complexity.nLanded, 1, "the complexity denominator is the landed set");
  assert.equal(P.complexity.nWithMerge, 1);
  assert.equal(P.complexity.nMissingMerge, 0);
  const touched = P.complexity.buckets.find((b) => b.axis === "changedLines" && b.bucket === "0-50");
  assert.ok(touched, "the 3-code-line fixture falls in the 0-50 bucket");
  assert.equal(touched.n, 1);
  assert.equal(touched.insufficientSample, true, `n=1 < ${MIN_BUCKET_N} ⇒ insufficient-sample`);
  assert.equal(touched.stats, null, "no statistics are rendered for an insufficient bucket");
  assert.match(touched.reason, /insufficient-sample/);
  const tier = P.complexity.buckets.find((b) => b.axis === "testTier" && b.bucket === "unit");
  assert.ok(tier && tier.n >= 1, "the landing diff touches a *.test.ts ⇒ unit tier");
});

test("AC4: the tier/changed-line classifiers are positional, not keyword-matched prose", () => {
  assert.equal(testTierOf(["src/a.ts"]), "none");
  assert.equal(testTierOf(["src/a.test.ts"]), "unit");
  assert.equal(testTierOf(["e2e/login.spec.ts"]), "e2e");
  assert.equal(countsTowardChangedLines("src/a.ts"), true);
  assert.equal(countsTowardChangedLines("tasks/t.md"), false);
  assert.equal(countsTowardChangedLines("package-lock.json"), false);
});

// Routine finding `dup-size-accounting-predicate-two-exported-names`: the changed-lines 口径
// (`countsTowardChangedLines`, here) and the size 口径 (`countsTowardSize`, in
// task-granularity-advice.ts) were two byte-identical copies of one exclusion rule. The rule is now
// ONE predicate; this table is the SHARED reading of it, driven through BOTH exported names so a
// one-sided edit (or a re-copy) is RED rather than a silent split.
test("AC6: size accounting is ONE predicate — countsTowardSize aliases countsTowardChangedLines", () => {
  // Excluded: repo bookkeeping (task store, goals, runtime state) and lockfiles, by PREFIX/BASENAME.
  const EXCLUDED = [
    "tasks/gap-x.md",
    "tasks/",
    "goals/AC-1.md",
    ".quay/gate-events.jsonl",
    "package-lock.json",
    "npm-shrinkwrap.json",
    "yarn.lock",
    "pnpm-lock.yaml",
    "bun.lock",
    "bun.lockb",
    "packages/quay/package-lock.json",
  ];
  // Counted: real work — including near-miss prefixes that a substring/keyword match would wrongly eat.
  const COUNTED = [
    "src/a.ts",
    "plugin/scripts/execution-throughput-profile.ts",
    "docs/a.md",
    "docs/analysis/execution-throughput-profile-72h.json",
    "tasksy/x.ts",
    "goalsy/AC-1.md",
    ".quayx/state.json",
    "lockfile.yaml",
  ];
  for (const p of EXCLUDED) {
    assert.equal(countsTowardChangedLines(p), false, `excluded by the changed-lines 口径: ${p}`);
    assert.equal(countsTowardSize(p), false, `excluded by the size 口径: ${p}`);
    assert.equal(countsTowardSize(p), countsTowardChangedLines(p), `the two 口径 disagree on ${p}`);
  }
  for (const p of COUNTED) {
    assert.equal(countsTowardChangedLines(p), true, `counted by the changed-lines 口径: ${p}`);
    assert.equal(countsTowardSize(p), true, `counted by the size 口径: ${p}`);
  }
  assert.equal(countsTowardSize, countsTowardChangedLines, "countsTowardSize must BE the one predicate, not a copy of it");
});

// ── AC5: determinism + freeze/replay ─────────────────────────────────────────────────────────────

test("AC5: two runs of the SAME frozen input have the same canonical sha256 once generatedAt is removed", async () => {
  const a = await runProfile({
    projects: [{ id: "complete", root: COMPLETE }],
    endMs: WINDOW_END,
    windowHours: WINDOW_HOURS,
    generatedAt: "2026-01-04T00:00:00.000Z",
  });
  const b = await runProfile({
    projects: [{ id: "complete", root: COMPLETE }],
    endMs: WINDOW_END,
    windowHours: WINDOW_HOURS,
    generatedAt: "2099-12-31T23:59:59.000Z",
  });
  assert.notEqual(a.generatedAt, b.generatedAt, "the two runs really differ in generatedAt");
  assert.equal(canonicalSha256(a), canonicalSha256(b), "canonical JSON (generatedAt removed) is identical");
  assert.equal(a.replay.canonicalSha256, b.replay.canonicalSha256);
  assert.equal(canonicalForReplay(a), canonicalForReplay(b));
});

test("AC5: a frozen snapshot replays to the same artifact twice and preserves source sha256", async () => {
  const snap = tmpDir("etp-snapshot-");
  const live = await runProfile({
    projects: [{ id: "complete", root: COMPLETE }],
    endMs: WINDOW_END,
    windowHours: WINDOW_HOURS,
    snapshotOut: snap,
    generatedAt: "2026-01-04T00:00:00.000Z",
  });
  const r1 = await runProfile({
    snapshotIn: snap,
    endMs: WINDOW_END,
    windowHours: WINDOW_HOURS,
    generatedAt: "2026-01-04T00:00:00.000Z",
  });
  const r2 = await runProfile({
    snapshotIn: snap,
    endMs: WINDOW_END,
    windowHours: WINDOW_HOURS,
    generatedAt: "2099-12-31T23:59:59.000Z",
  });
  assert.equal(r1.inputs.mode, "snapshot");
  assert.equal(r1.inputs.frozen, true);
  assert.equal(canonicalSha256(r1), canonicalSha256(r2), "same frozen snapshot ⇒ same canonical sha256");
  assert.equal(r1.window.start, live.window.start, "the window is the frozen input's, not the replay call's");
  assert.equal(r1.window.end, live.window.end);
  // fingerprint agreement between the live freeze and its replay
  for (const s of r1.projects[0].sources) {
    const l = live.projects[0].sources.find((x) => x.type === s.type);
    assert.equal(s.sha256, l.sha256, `${s.type}: the snapshot preserves the live windowed sha256`);
  }
});

// ── the literal CLI entry point ─────────────────────────────────────────────────────────────────

test("AC1: the CLI entry point produces the artifact and exits 0", () => {
  const out = execFileSync(
    process.execPath,
    [
      "--experimental-strip-types",
      SCRIPT,
      "--project",
      `complete=${COMPLETE}`,
      "--end",
      "2026-01-04T00:00:00Z",
      "--window-hours",
      "72",
      "--json",
    ],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28 },
  );
  const doc = JSON.parse(out);
  assert.equal(doc.schema, "quay.execution-throughput-profile");
  assert.equal(doc.projects[0].id, "complete");
  assert.equal(doc.projects[0].landed.acceptedTasks, 1);
  assert.match(doc.replay.canonicalSha256, /^[0-9a-f]{64}$/);
});

// ── the readers are exported and window-correct ─────────────────────────────────────────────────

test("readSourceWindow keeps only in-window records and hashes the windowed bytes", async () => {
  const dir = tmpDir("etp-window-");
  fs.mkdirSync(path.join(dir, ".quay"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, ".quay", "worker-outcome.jsonl"),
    [
      JSON.stringify({ ts: "2025-12-01T00:00:00Z", task: "old", wall_clock_ms: 1 }),
      JSON.stringify({ ts: "2026-01-03T00:00:00Z", task: "in", wall_clock_ms: 2 }),
      JSON.stringify({ ts: "2026-02-01T00:00:00Z", task: "future", wall_clock_ms: 3 }),
    ].join("\n") + "\n",
  );
  const spec = SOURCE_SPECS.find((s) => s.type === "worker-outcome");
  const r = await readSourceWindow(
    path.join(dir, ".quay", "worker-outcome.jsonl"),
    spec,
    Date.parse("2026-01-01T00:00:00Z"),
    Date.parse("2026-01-04T00:00:00Z"),
  );
  assert.equal(r.windowRecordCount, 1);
  assert.equal(r.records[0].task, "in");
  assert.equal(r.lineCount, 3, "lineCount counts the whole file, not only the window");
  assert.equal(r.malformedLines, 0);
});

test("workerSessionOf separates the worker session from the attempt wall (fan-in excluded)", () => {
  const base = { started_at: "2026-01-03T09:00:00Z", ended_at: "2026-01-03T10:00:00Z" };
  // worker_exited_at wins (the session is 30m, the attempt 60m)
  const a = workerSessionOf({ ...base, worker_exited_at: "2026-01-03T09:30:00Z", fanin_ended_at: base.ended_at });
  assert.equal(a.source, "worker_exited_at");
  assert.equal(a.ms, 30 * 60 * 1000);
  // no worker_exited_at + a real fan-in ⇒ refused rather than silently using the attempt wall
  assert.equal(workerSessionOf({ ...base, fanin_ended_at: base.ended_at }), null);
  // fanin_ended_at EXPLICITLY null ⇒ no fan-in ran, so ended_at IS the worker exit
  const c = workerSessionOf({ ...base, fanin_ended_at: null });
  assert.equal(c.source, "ended_at_no_fanin");
  assert.equal(c.ms, 60 * 60 * 1000);
  // an absent fanin_ended_at key is unknown, not proof of "no fan-in"
  assert.equal(workerSessionOf(base), null);
});

test("readGitExtract counts the done-flip and derives the landing numstat", () => {
  const x = readGitExtract(COMPLETE, Date.parse("2026-01-01T00:00:00Z"), WINDOW_END);
  assert.equal(x.evaluated, true);
  assert.equal(x.targetBranch, "develop");
  assert.deepEqual(x.landed.map((l) => l.taskId), ["t-done"]);
  assert.ok(x.merges["t-done"], "the landing merge is indexed");
  const files = x.merges["t-done"].numstat.map((r) => r[0]);
  assert.ok(files.includes("src/a.ts"));
  assert.ok(files.includes("src/a.test.ts"));
  assert.match(x.taskFiles["t-done"] ?? "", /## Touches/);
});
