// @test-group lowconc
// gap-git-history-counts-stale-branches — readGitHistory must count only ACTIVE local branches as
// chart lanes. The old `git log --branches --source` counted every local branch, so a merged-but-
// never-deleted leftover branch (a fan-in source left dangling) kept polluting the lane count long
// after it was dead. The fix enumerates branch tips + their commit time and traverses only the
// branches with a commit inside GIT_HISTORY_ACTIVE_WINDOW_SEC; the stale branch's commits are
// already reachable from the mainline, so they are relabeled (not dropped).
//
// /git-history is a user-visible web contract ⇒ `product` group. New file ⇒ node:test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { parseVerificationRound, readLive, taskWorktreeOpen, readJournal, parseWorkerOutcomeRecords, parseWorkerOutcomeRecordsDetailed, readFanInAttempts, fanInAttemptFromRecord, workerInFlightTasks, workerDriverOnlineMs, workerTaskIdFromCmdline, workerRepoRootFromCmdline, resolveWorkerProcessName, scanLiveWorkerProcesses, readLiveWorkerProcesses, WORKER_PROCESS_NAME, WORKER_OUTCOME_REL, WORKER_ROUND_REL, isValidSessionId, sessionTranscriptPath, projectSlug, transcriptContentBlocks, parseTranscript, readTranscript, readTranscriptTail, readSession, parseClaudeAgentsJson, readTaskStatusAtRef, readTaskAtRefMeta, readTaskTitleMapAtRef, readTaskCommitTimesAtRef, readTaskCommitTimeAtRef, readTaskStatusMapAtRef, refreshDevelopRefCaches, clearTaskStatusRefCache, resetDevelopRefWalkCounts, getDevelopRefFullWalkCount, getDevelopRefBoundedWalkCount, LOOP_DRIVER_CHECK_REL, OBSERVER_REGISTRY_REL, runLoopDriverProbe, readManager, scriptBasename, RESOURCE_GATE_REL, RESOURCE_GATE_NAME, PROCESS_BUDGET_NAME, TASK_STATUS_DRIFT_CHECK_REL, TASK_STATUS_DRIFT_CHECK_NAME } from "../src/observation.ts";
import { resolvePluginScript, resolveOrchestrationFile } from "../src/core/plugin-root.ts";
import { renderSessionPage } from "../src/serve/serve-handlers.ts";
import { taskRunsBlock, handleTaskList } from "../src/serve/feat/serve-task.ts";


test("AC127: parseVerificationRound extracts the bucket-execution fields (buckets/bucket_files/bucket_duration_ms) and tolerates their absence on legacy rows (never a fabricated \"full\")", () => {
  // gap-ac127-suite-bucket-web-tests-page-visible — AC126 landed these three fields on bucket-mode
  // rounds (full-suite-runner.ts:4027-4029); the /tests reader must surface `buckets` and tolerate
  // legacy rows that carry none of them (absence → undefined, NOT a fabricated "full").
  const bucketRow = parseVerificationRound(JSON.stringify({
    round: 240, startedAt: "2026-08-22T00:00:00.000Z", durationMs: 366000,
    state: "green", pass: 500, fail: 0, cancelled: 0, tests: 500, reason: null,
    commit: "37b8afcf9d09a5e5f5f5f5f5f5f5f5f5f5f5f5f", scope: "bucket", runner: "outer",
    buckets: "M", bucket_files: 12, bucket_duration_ms: 366000,
  }));
  assert.equal(bucketRow.buckets, "M", "buckets label renders");
  assert.equal(bucketRow.bucket_files, 12, "bucket_files renders the selected test-file count");
  assert.equal(bucketRow.bucket_duration_ms, 366000, "bucket_duration_ms renders the round's own durationMs");

  // Legacy row (no bucket fields — the default full suite / pre-fix shape) ⇒ undefined, never "full".
  const legacy = parseVerificationRound(JSON.stringify({
    round: 228, startedAt: "2026-08-17T04:30:00.000Z", durationMs: 936519,
    state: "green", runner: "outer", scope: "worktree",
    commit: "426b21ceaabbe7502334d92d79ce4a4a8d935fe9",
  }));
  assert.equal(legacy.buckets, undefined, "a legacy row has no buckets field (absent-field contract)");
  assert.equal(legacy.bucket_files, undefined, "a legacy row has no bucket_files field");
  assert.equal(legacy.bucket_duration_ms, undefined, "a legacy row has no bucket_duration_ms field");
});

test("gap-test-detail-perfile-duration-failed: parseVerificationRound extracts perFile ({file,durationMs,passed}) and tolerates its absence on legacy rows", () => {
  // full-suite-runner lands `perFile` on the round record (reusing measure-suite-reporter's
  // __PERFILE__ stream); the /tests reader must surface it and tolerate legacy rows that carry none.
  const withPerFile = parseVerificationRound(JSON.stringify({
    round: 241, startedAt: "2026-08-23T00:00:00.000Z", durationMs: 500000,
    state: "red", pass: 1, fail: 1, cancelled: 0, tests: 2, reason: "failed",
    runner: "outer", scope: "worktree",
    perFile: [
      { file: "packages/quay/test/slow.test.mjs", durationMs: 210.5, passed: false },
      { file: "packages/quay/test/fast.test.mjs", durationMs: 12.25, passed: true },
    ],
  }));
  assert.ok(Array.isArray(withPerFile.perFile), "perFile is an array");
  assert.equal(withPerFile.perFile.length, 2, "both entries parsed");
  assert.deepEqual(withPerFile.perFile[0], { file: "packages/quay/test/slow.test.mjs", durationMs: 210.5, passed: false }, "failed entry (file/durationMs/passed) preserved");
  assert.deepEqual(withPerFile.perFile[1], { file: "packages/quay/test/fast.test.mjs", durationMs: 12.25, passed: true }, "passed entry preserved");

  // Legacy row (no perFile field) ⇒ undefined, never a fabricated [].
  const legacy = parseVerificationRound(JSON.stringify({
    round: 228, startedAt: "2026-08-17T04:30:00.000Z", durationMs: 936519,
    state: "green", runner: "outer", scope: "worktree",
    commit: "426b21ceaabbe7502334d92d79ce4a4a8d935fe9",
  }));
  assert.equal(legacy.perFile, undefined, "a legacy row has no perFile field (absent-field contract)");
});

test("gap-test-detail-timeline: parseVerificationRound extracts perFile timestamps ({endedAtMs,startedAtMs}) and tolerates their absence (legacy perFile entries)", () => {
  // full-suite-runner now lands perFile entries carrying endedAtMs (reporter test:complete time) and
  // startedAtMs (back-computed end − duration). The /tests reader must surface them AND keep the
  // absent-field contract: a legacy perFile entry without timestamps omits both (never a fabricated 0).
  const withTimes = parseVerificationRound(JSON.stringify({
    round: 242, startedAt: "2026-08-23T01:00:00.000Z", durationMs: 500000,
    state: "green", pass: 2, fail: 0, cancelled: 0, tests: 2,
    runner: "outer", scope: "worktree",
    perFile: [
      { file: "packages/quay/test/slow.test.mjs", durationMs: 210.5, passed: true, endedAtMs: 1724374800000, startedAtMs: 1724374800000 - 210.5 },
      { file: "packages/quay/test/fast.test.mjs", durationMs: 12.25, passed: true },
    ],
  }));
  assert.ok(Array.isArray(withTimes.perFile), "perFile is an array");
  assert.equal(withTimes.perFile[0].endedAtMs, 1724374800000, "endedAtMs extracted");
  assert.equal(withTimes.perFile[0].startedAtMs, 1724374800000 - 210.5, "startedAtMs extracted");
  // Legacy perFile entry (no timestamps) ⇒ both fields absent, never a fabricated 0.
  assert.equal(withTimes.perFile[1].endedAtMs, undefined, "legacy entry omits endedAtMs");
  assert.equal(withTimes.perFile[1].startedAtMs, undefined, "legacy entry omits startedAtMs");
});

// ── gap-live-ghost-inflight-paused-event ─────────────────────────────────────────────────────────
// readLive cross-validates the event-stream in-flight pairing (start without end) against worktree
// existence. The fast-mode worktree namespace is `<parent-of-main>/quay-worktrees` — so each fixture
// nests the workspace under a private `parent/` so `dirname(root)/quay-worktrees` is test-private and
// never touches the shared /tmp/quay-worktrees (which other suites must be able to assume is absent).
// A start-no-end run whose worktree was RELEASED (complete / crash / operational-pause, no end event)
// is a ghost and must be removed; the removal must be fail-closed (an unobservable namespace keeps the
// run — never a positive "released" from a source that could not be observed).

/** Build a nested workspace whose `dirname(root)/quay-worktrees` is test-private. */
function ghostWorkspace(prefix) {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), `${prefix}-`));
  const root = path.join(parent, "main");
  fs.mkdirSync(root, { recursive: true });
  const namespace = path.join(parent, "quay-worktrees");
  return { parent, root, namespace };
}

/** Write a single Fast start event (no end) for `taskId` into root's .workflow-events/. */
function writeStartEvent(root, taskId, startedAtMs) {
  const eventsDir = path.join(root, ".workflow-events");
  fs.mkdirSync(eventsDir, { recursive: true });
  fs.writeFileSync(
    path.join(eventsDir, `fm-${taskId}.jsonl`),
    JSON.stringify({ stage: "Fast", runId: `fm-${taskId}-1`, taskId, eventKind: "start", timing: { queuedAtMs: null, startedAtMs, endedAtMs: null } }) + "\n"
  );
}

test("AC1: readLive removes a released-worktree ghost (start-no-end + worktree absent in an observable namespace)", () => {
  const { parent, root, namespace } = ghostWorkspace("ghost-released");
  try {
    fs.mkdirSync(namespace, { recursive: true }); // worktree isolation IS in play…
    writeStartEvent(root, "GHOST-1", Date.now() - 3600_000); // …but GHOST-1's slot was released.
    assert.equal(taskWorktreeOpen(root, "GHOST-1"), false,
      "AC1: an observable namespace without the task's worktree is a positive 'released' reading");
    const live = readLive(root, { nowMs: Date.now() });
    assert.ok(!live.inFlight.some((t) => t.taskId === "GHOST-1"),
      "AC1: the released-worktree ghost is removed from readLive inFlight (not shown as 实现中)");
    assert.equal(live.inFlight.length, 0, "AC1: the ghost does not inflate the in-flight count");
    assert.ok(Number.isInteger(live.concurrencyCap) && live.concurrencyCap >= 1,
      "AC1: concurrencyCap is the worker cap (an independent integer ≥1), not a duplicate of inFlight.length");
  } finally {
    fs.rmSync(parent, { recursive: true, force: true });
  }
});

test("AC1 (concurrencyCap): readLive returns concurrencyCap = driverCap(root,'worker') (drivers.yml worker.cap=7), distinct from inFlight.length (2)", () => {
  // gap-dashboard-live-concurrency-duplicates-inflight-count AC1: the old `concurrency` field was
  // just `inFlight.length` re-named, so the display showed two identical numbers. The new field is
  // the REAL worker cap from drivers.yml — assert the two values DIFFER (7 vs 2), proving the cap is
  // no longer a duplicate of the in-flight count.
  const { parent, root, namespace } = ghostWorkspace("cap-distinct");
  try {
    // drivers.yml worker.cap=7 — the single source of truth driverCap(root,"worker") reads.
    const scriptsDir = path.join(root, "plugin", "scripts");
    fs.mkdirSync(scriptsDir, { recursive: true });
    fs.writeFileSync(path.join(scriptsDir, "drivers.yml"), "version: 1\nkinds:\n  worker:\n    cap: 7\n", "utf8");
    // Two in-flight tasks, each with its worktree slot occupied (so neither is trimmed as a ghost).
    fs.mkdirSync(namespace, { recursive: true });
    for (const id of ["CAP-A", "CAP-B"]) {
      fs.mkdirSync(path.join(namespace, id), { recursive: true });
      writeStartEvent(root, id, Date.now() - 60_000);
    }
    const live = readLive(root, { nowMs: Date.now() });
    assert.equal(live.concurrencyCap, 7, "concurrencyCap === driverCap(root,'worker') === drivers.yml worker.cap (7)");
    assert.equal(live.inFlight.length, 2, "inFlight.length is 2 (the two in-flight tasks)");
    assert.notEqual(live.concurrencyCap, live.inFlight.length,
      "concurrencyCap (7) ≠ inFlight.length (2) — the cap is no longer the same number duplicated");
  } finally {
    fs.rmSync(parent, { recursive: true, force: true });
  }
});

test("AC1 negative control: a start-no-end run WITH its worktree present stays in-flight (the filter is real, not vacuous)", () => {
  const { parent, root, namespace } = ghostWorkspace("ghost-kept");
  try {
    fs.mkdirSync(namespace, { recursive: true });
    fs.mkdirSync(path.join(namespace, "KEEP-1"), { recursive: true }); // the slot is occupied
    writeStartEvent(root, "KEEP-1", Date.now() - 60_000);
    assert.equal(taskWorktreeOpen(root, "KEEP-1"), true, "AC1: a present worktree is not released");
    const live = readLive(root, { nowMs: Date.now() });
    assert.ok(live.inFlight.some((t) => t.taskId === "KEEP-1"),
      "AC1: an in-flight run whose worktree is present stays in-flight");
  } finally {
    fs.rmSync(parent, { recursive: true, force: true });
  }
});

test("AC1 fail-closed: no worktree namespace ⇒ the run stays in-flight (never a positive 'released' from an unobservable source)", () => {
  const { parent, root } = ghostWorkspace("ghost-nons");
  try {
    writeStartEvent(root, "X-1", Date.now() - 60_000);
    assert.equal(taskWorktreeOpen(root, "X-1"), null,
      "AC1: an absent namespace is 'unknown', distinct from 'released' (hard rule ③b)");
    const live = readLive(root, { nowMs: Date.now() });
    assert.ok(live.inFlight.some((t) => t.taskId === "X-1"),
      "AC1: fail-closed — an unobservable worktree state keeps the run in-flight");
  } finally {
    fs.rmSync(parent, { recursive: true, force: true });
  }
});

// ── gap-live-page-worker-driver-inflight-invisible ─────────────────────────────────────────────
// readLive previously read ONLY `.workflow-events/*.jsonl` — the worker-driver (production executor)
// writes `.quay/worker-outcome.jsonl` / `.quay/worker-round.jsonl`, so its real in-flight work was
// invisible on the Live page (and a stale workflow-events start-no-end record from before the driver
// came online showed as a ghost). AC1 = readLive merges the worker carrier's open set; AC2 = a
// workflow-events run that started BEFORE the driver came online is dropped as a ghost.

/** Build a temp workspace with a `.quay/` dir (the worker carriers live there). */
function workerWorkspace(prefix) {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), `${prefix}-`));
  fs.mkdirSync(path.join(ws, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(ws, "tasks"), { recursive: true });
  return ws;
}

/** Write one worker-outcome record per entry into `<root>/.quay/worker-outcome.jsonl`. */
function writeWorkerOutcome(root, records) {
  const file = path.join(root, WORKER_OUTCOME_REL);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const lines = records.map((r) => JSON.stringify({
    task: r.task,
    run_id: r.run_id ?? `wk-${r.task}`,
    started_at: r.started_at,
    ended_at: r.ended_at ?? new Date(Date.parse(r.started_at) + 60_000).toISOString(),
    final_state: r.final_state,
  }) + "\n");
  fs.writeFileSync(file, lines.join(""));
}

// gap-live-page-worker-inflight-bidirectional-error 方向一: the outcome carrier is written only at
// worker END, so every final_state is terminal. The old workerOutcomeOpen excluded only
// completed/spawn-failed/not-dispatched, so a destroyed worker (exited-not-landed) — and the abnormal-
// death states failed/killed/timed-out — showed as 实现中 forever. All terminal states must be NOT
// in-flight; a first-dispatched worker (no outcome record yet) is surfaced by 方向二 instead.
test("方向一: a terminal worker outcome (exited-not-landed / failed / killed / timed-out) is NOT in-flight", () => {
  const ws = workerWorkspace("worker-terminal");
  try {
    writeWorkerOutcome(ws, [
      { task: "gap-exited", started_at: "2026-08-24T07:00:00.000Z", final_state: "exited-not-landed" },
      { task: "gap-failed", started_at: "2026-08-24T07:01:00.000Z", final_state: "failed" },
      { task: "gap-killed", started_at: "2026-08-24T07:02:00.000Z", final_state: "killed" },
      { task: "gap-timedout", started_at: "2026-08-24T07:03:00.000Z", final_state: "timed-out" },
    ]);
    const live = readLive(ws, { nowMs: Date.parse("2026-08-24T08:00:00.000Z"), liveWorkers: [] });
    const ids = live.inFlight.map((t) => t.taskId);
    assert.ok(!ids.includes("gap-exited"), "方向一: exited-not-landed (destroyed worker) is NOT in-flight");
    assert.ok(!ids.includes("gap-failed"), "方向一: failed (non-zero exit) is NOT in-flight");
    assert.ok(!ids.includes("gap-killed"), "方向一: killed (signal death) is NOT in-flight");
    assert.ok(!ids.includes("gap-timedout"), "方向一: timed-out is NOT in-flight");
    assert.equal(live.status, "ok", "方向一: the worker carrier is still the telemetry (driver wired)");
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

test("AC1: completed / spawn-failed / not-dispatched worker outcomes are NOT in-flight (negative control)", () => {
  const ws = workerWorkspace("worker-closed");
  try {
    writeWorkerOutcome(ws, [
      { task: "gap-done-a", started_at: "2026-08-24T07:00:00.000Z", final_state: "completed" },
      { task: "gap-never-a", started_at: "2026-08-24T07:00:00.000Z", final_state: "spawn-failed" },
      { task: "gap-halted-a", started_at: "2026-08-24T07:00:00.000Z", final_state: "not-dispatched" },
    ]);
    const live = readLive(ws, { nowMs: Date.parse("2026-08-24T08:00:00.000Z"), liveWorkers: [] });
    const ids = live.inFlight.map((t) => t.taskId);
    assert.ok(!ids.includes("gap-done-a"), "AC1: completed (landed) is not in-flight");
    assert.ok(!ids.includes("gap-never-a"), "AC1: spawn-failed (never ran) is not in-flight");
    assert.ok(!ids.includes("gap-halted-a"), "AC1: not-dispatched (never ran) is not in-flight");
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

test("AC1: a live worker process whose task status is already done is NOT in-flight (done-skip holds for 方向二)", () => {
  const ws = workerWorkspace("worker-done-live");
  try {
    fs.writeFileSync(path.join(ws, "tasks", "gap-reflog.md"),
      "---\nid: gap-reflog\ntitle: fixture\nstatus: done\n---\n\n**type:** execution\n");
    const live = readLive(ws, {
      nowMs: Date.parse("2026-08-24T08:00:00.000Z"),
      liveWorkers: [{ taskId: "gap-reflog", pid: "100", startedAtMs: Date.parse("2026-08-24T07:00:00.000Z") }],
    });
    assert.ok(!live.inFlight.some((t) => t.taskId === "gap-reflog"),
      "AC1: status=done ⇒ a running worker process for it is still NOT in-flight (done has landed)");
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

test("AC2: a workflow-events start-no-end run that predates the driver is dropped (the 9h ghost)", () => {
  const { parent, root, namespace } = ghostWorkspace("worker-ghost");
  try {
    // The driver came online at 07:16Z (outcome carrier).
    writeWorkerOutcome(root, [
      { task: "gap-some-other", started_at: "2026-08-24T07:16:00.000Z", final_state: "exited-not-landed" },
    ]);
    // A stale workflow-events run started 3h BEFORE the driver, worktree STILL present (so the
    // existing worktree-released filter does NOT remove it — the new online-time filter must).
    fs.mkdirSync(namespace, { recursive: true });
    fs.mkdirSync(path.join(namespace, "GHOST-9H"), { recursive: true });
    writeStartEvent(root, "GHOST-9H", Date.parse("2026-08-24T04:14:26.000Z"));
    const live = readLive(root, { nowMs: Date.parse("2026-08-24T08:00:00.000Z"), liveWorkers: [] });
    assert.ok(!live.inFlight.some((t) => t.taskId === "GHOST-9H"),
      "AC2: a start-no-end run that predates the driver is a ghost, removed even though its worktree is present");
  } finally {
    fs.rmSync(parent, { recursive: true, force: true });
  }
});

test("AC2 negative control: a workflow-events run that started AFTER the driver came online stays in-flight", () => {
  const { parent, root, namespace } = ghostWorkspace("worker-kept");
  try {
    writeWorkerOutcome(root, [
      { task: "gap-some-other", started_at: "2026-08-24T07:16:00.000Z", final_state: "exited-not-landed" },
    ]);
    fs.mkdirSync(namespace, { recursive: true });
    fs.mkdirSync(path.join(namespace, "KEEP-POST"), { recursive: true });
    writeStartEvent(root, "KEEP-POST", Date.parse("2026-08-24T07:30:00.000Z"));
    const live = readLive(root, { nowMs: Date.parse("2026-08-24T08:00:00.000Z"), liveWorkers: [] });
    assert.ok(live.inFlight.some((t) => t.taskId === "KEEP-POST"),
      "AC2 negative control: a post-driver workflow-events run is not dropped by the online-time filter");
  } finally {
    fs.rmSync(parent, { recursive: true, force: true });
  }
});

// ── gap-live-page-worker-inflight-bidirectional-error 方向二 ─────────────────────────────────────
// The outcome carrier is written only at worker END, so a first-dispatched worker (no outcome record
// yet) has no carrier record — workerInFlightTasks cannot see it. The /live in-flight set now ALSO
// reads the live-process signal (a /proc cmdline carrying `quay-task-worker` + `Task: <id>`), so a
// first-dispatched worker shows in-flight. The `liveWorkers` option is the test seam.

test("方向二: a first-dispatched worker (no outcome record) is in-flight via the process signal", () => {
  const ws = workerWorkspace("worker-first");
  try {
    const startedAtMs = Date.parse("2026-08-24T07:30:00.000Z");
    const live = readLive(ws, {
      nowMs: Date.parse("2026-08-24T08:00:00.000Z"),
      liveWorkers: [{ taskId: "gap-first", pid: "100", startedAtMs }],
    });
    const t = live.inFlight.find((x) => x.taskId === "gap-first");
    assert.ok(t, "方向二: a worker with no outcome record surfaces in-flight via the process signal");
    assert.equal(t.liveness, "alive", "方向二: the process-signal worker is observably alive");
    assert.equal(t.implCompletedAtMs, null, "方向二: a running worker is still 实现中 (not awaiting-land)");
    assert.equal(t.pid, "100", "方向二: the process-signal worker carries its /proc pid through readLive (gap-webui-live-passthrough-pid)");
    assert.ok(Math.abs(t.minutes - 30) < 0.001, "方向二: elapsed minutes from the process start (~30m, got " + t.minutes + ")");
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

test("workerTaskIdFromCmdline: extracts the task id from a worker cmdline, null otherwise (pure)", () => {
  const cmd = `node /x/quay-launch.sh ${WORKER_PROCESS_NAME} -p Task: gap-live-page-worker-inflight-bidirectional-error. Repo root: /home/yale/work/quay. …`;
  assert.equal(workerTaskIdFromCmdline(cmd), "gap-live-page-worker-inflight-bidirectional-error",
    "extracts the Task: id from a worker cmdline");
  assert.equal(workerTaskIdFromCmdline("node some-other-process --flag"), null,
    "a non-worker cmdline (no quay-task-worker) is null");
  assert.equal(workerTaskIdFromCmdline(`node ${WORKER_PROCESS_NAME} -p No task marker here`), null,
    "a worker cmdline with no Task: marker is null");
  assert.equal(workerTaskIdFromCmdline(`node ${WORKER_PROCESS_NAME} -p Task: gap-t. Repo root: /tmp/ws.`), "gap-t",
    "a short id stops at the full stop (word-boundary — no over-match onto a longer id)");
  // An EMPTY needle is not a wildcard: every process cmdline `includes("")`, so accepting it would
  // let a broken profiles carrier claim unrelated processes as workers.
  assert.equal(workerTaskIdFromCmdline("node some-other-process --flag -p Task: X.", ""), null,
    "an empty worker name matches nothing (never a wildcard)");
});

// ── gap-observation-worker-process-name-from-profiles ─────────────────────────────────────────────
// The Core `/proc` scan used to require the literal `quay-task-worker` in the cmdline. Every
// third-party workspace names its worker after itself, so a REAL in-flight worker never even reached
// the `Task:` / `Repo root:` parsing: `quay driver live` / the In-flight UI answered 「nothing running」
// while a task was actively being worked. The name is now read from the workspace's own
// `.quay/profiles.yml` (`roles["task-worker"].name`), with the old literal kept ONLY as the
// compatibility default when that carrier cannot be read.

/** A temp workspace whose `.quay/profiles.yml` carries `roles["task-worker"].name` (or a raw body when
 *  `roleName` is null). Returns the absolute root; callers clean up with the returned `cleanup`. */
function profileWorkspace(tag, roleName, { raw = null, omitProfiles = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `quay-worker-name-${tag}-`));
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(path.join(root, ".quay", "config.yml"), "provider: native\n");
  if (!omitProfiles) {
    const body = raw != null
      ? raw
      : "version: 1\nprofiles:\n  worker-default:\n    launcher: claude\nroles:\n  task-worker:\n    profile: worker-default\n" +
        (roleName === null ? "" : `    name: ${roleName}\n`);
    fs.writeFileSync(path.join(root, ".quay", "profiles.yml"), body);
  }
  return root;
}

test("AC1: a renamed project's worker cmdline is MISSED by the hardcoded name and READ by the profile name", () => {
  // The real claudecodeui cmdline shape (measured on the live host): `-n <project>-task-worker` plus
  // the machine-generated `Task: <id>. Repo root: <project>.` sentence.
  const cmd =
    "claude --settings {...} --model v4.1flash -n claudecodeui-task-worker -p " +
    "You are a per-task worker … Task: MU-02. Repo root: /data/home/yale/work/claudecodeui. …";

  // RED-FIRST control: with quay's own default name this IS a valid worker cmdline and still reads as
  // "not a worker at all" — the pre-fix reading, stated explicitly so the test cannot pass vacuously.
  assert.equal(workerTaskIdFromCmdline(cmd), null,
    "control: the hardcoded quay-task-worker does NOT match a claudecodeui worker (the pre-fix miss)");
  assert.equal(workerRepoRootFromCmdline(cmd), null,
    "control: the repo-root parser is gated by the same hardcoded name");

  // The workspace's declared name resolves the SAME cmdline.
  assert.equal(workerTaskIdFromCmdline(cmd, "claudecodeui-task-worker"), "MU-02",
    "with the profile name the task id is read back");
  assert.equal(workerRepoRootFromCmdline(cmd, "claudecodeui-task-worker"), "/data/home/yale/work/claudecodeui",
    "with the profile name the declared repo root is read back");

  // …and the name comes out of the CARRIER, not out of the test's literal.
  const root = profileWorkspace("ac1", "claudecodeui-task-worker");
  try {
    const reading = resolveWorkerProcessName(root);
    assert.equal(reading.state, "resolved");
    assert.equal(reading.fromProfiles, true);
    assert.equal(reading.name, "claudecodeui-task-worker");
    assert.equal(reading.reason, null);
    assert.equal(workerTaskIdFromCmdline(cmd, reading.name), "MU-02",
      "the resolved carrier name drives the parser");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC2: the /proc scan collects ONLY the root-matching project's worker, and flips with the root", () => {
  const claudeRoot = profileWorkspace("ac2-claudecodeui", "claudecodeui-task-worker");
  const quayRoot = profileWorkspace("ac2-quay", "quay-task-worker");
  const fleetRoot = profileWorkspace("ac2-fleet", "quay-fleet-task-worker");
  const procDir = fs.mkdtempSync(path.join(os.tmpdir(), "fake-proc-names-"));
  try {
    fs.writeFileSync(path.join(procDir, "stat"), "cpu  0 0 0\nbtime 1724486400\n");
    const statPid = (pid) => `${pid} (claude) S 1 ${pid} ${pid} 0 -1 4194560 10 0 0 0 0 0 0 0 20 0 1 0 10000 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0\n`;
    const put = (pid, workerName, task, repoRoot) => {
      fs.mkdirSync(path.join(procDir, pid));
      fs.writeFileSync(
        path.join(procDir, pid, "cmdline"),
        `claude\x00-n\x00${workerName}\x00-p\x00${task == null ? "no task marker" : `Task: ${task}. Repo root: ${repoRoot}. rest`}\x00`,
      );
      fs.writeFileSync(path.join(procDir, pid, "stat"), statPid(pid));
    };
    put("100", "claudecodeui-task-worker", "MU-02", claudeRoot);
    put("101", "quay-task-worker", "gap-quay-task", quayRoot);
    put("102", "quay-fleet-task-worker", "fleet-task", fleetRoot);
    put("103", "claudecodeui-task-worker", null); // right name, NO `Repo root:` marker

    // Explicit name + root (the AC's pinned call shape).
    assert.deepEqual(
      readLiveWorkerProcesses(procDir, { root: claudeRoot, workerProcessName: "claudecodeui-task-worker" }).map((w) => w.taskId),
      ["MU-02"],
      "claudecodeui root: only the claudecodeui worker (quay/fleet workers and the marker-less one are excluded)",
    );
    // Same fake /proc, other root ⇒ the reverse answer. Same direction one more root over.
    assert.deepEqual(
      readLiveWorkerProcesses(procDir, { root: quayRoot, workerProcessName: "quay-task-worker" }).map((w) => w.taskId),
      ["gap-quay-task"],
      "quay root: only the quay worker",
    );
    assert.deepEqual(
      readLiveWorkerProcesses(procDir, { root: fleetRoot, workerProcessName: "quay-fleet-task-worker" }).map((w) => w.taskId),
      ["fleet-task"],
      "fleet root: only the fleet worker",
    );

    // PRODUCTION SHAPE: `readLive`/`serve-task` pass ONLY `{root}` — the name must come from that
    // root's own carrier, or the fix would not reach the surfaces it exists for.
    assert.deepEqual(
      scanLiveWorkerProcesses(procDir, { root: claudeRoot }).workers.map((w) => w.taskId),
      ["MU-02"],
      "without an explicit name the workspace's own profiles.yml drives the scan (production path)",
    );
    const productionReading = scanLiveWorkerProcesses(procDir, { root: claudeRoot });
    assert.equal(productionReading.processName.state, "resolved");
    assert.equal(productionReading.processName.fromProfiles, true);
    assert.equal(productionReading.procState, "ok");

    // The OLD default name is still the default when nothing is resolved — quay's own workspace keeps
    // working with no carrier at all.
    assert.deepEqual(
      readLiveWorkerProcesses(procDir, { root: quayRoot, workerProcessName: WORKER_PROCESS_NAME }).map((w) => w.taskId),
      ["gap-quay-task"],
      "the historical name is still a valid explicit name (back-compat)",
    );
  } finally {
    fs.rmSync(procDir, { recursive: true, force: true });
    fs.rmSync(claudeRoot, { recursive: true, force: true });
    fs.rmSync(quayRoot, { recursive: true, force: true });
    fs.rmSync(fleetRoot, { recursive: true, force: true });
  }
});

test("AC3: every profiles failure mode has its OWN named state, and is never mistaken for 'resolved, zero workers'", () => {
  const cases = [
    // [tag, roleName, opts, expected state]
    ["absent", null, { omitProfiles: true }, "profiles-absent"],
    ["invalid-yaml", null, { raw: "roles: [unclosed\n  - : :\n" }, "profiles-invalid-yaml"],
    ["list-doc", null, { raw: "- just\n- a list\n" }, "profiles-invalid-shape"],
    ["no-roles", null, { raw: "version: 1\nprofiles: {}\n" }, "role-missing"],
    ["no-role", null, { raw: "version: 1\nroles:\n  manager:\n    name: quay-manager\n" }, "role-missing"],
    ["name-missing", null, {}, "role-name-missing"],
    ["name-empty", "\"\"", {}, "role-name-empty"],
    ["name-blank", "\"   \"", {}, "role-name-empty"],
  ];
  const states = new Set();
  for (const [tag, roleName, opts, expected] of cases) {
    const root = profileWorkspace(`ac3-${tag}`, roleName, opts);
    try {
      const reading = resolveWorkerProcessName(root);
      assert.equal(reading.state, expected, `${tag}: state must be "${expected}" (got "${reading.state}")`);
      assert.equal(reading.fromProfiles, false, `${tag}: a fallback reading must NOT claim to come from profiles`);
      assert.equal(reading.name, WORKER_PROCESS_NAME, `${tag}: the compatibility default is still usable`);
      assert.equal(typeof reading.reason, "string", `${tag}: a fallback always names its cause`);
      assert.ok(reading.reason.length > 0, `${tag}: the reason is not empty`);
      assert.equal(reading.profilesPath, path.join(root, ".quay", "profiles.yml"),
        `${tag}: the consulted carrier path is reported`);
      states.add(reading.state);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }
  // The four failure FAMILIES are four values, not one boolean — this is the actual assertion of AC3.
  assert.deepEqual([...states].sort(), [
    "profiles-absent", "profiles-invalid-shape", "profiles-invalid-yaml",
    "role-missing", "role-name-empty", "role-name-missing",
  ], "each failure mode keeps its own value (no collapse into a single 'not resolved')");

  // NO ROOT: nothing was consulted — its own value, not `profiles-absent`.
  assert.equal(resolveWorkerProcessName(null).state, "no-root");
  assert.equal(resolveWorkerProcessName(undefined).state, "no-root");

  // RESOLVED vs FALLBACK must be distinguishable AT THE SAME worker count. A workspace with an
  // unreadable carrier and one with a resolved name both scan to zero workers here — the named
  // reading is the ONLY thing that separates 「0 个 worker 在跑」 from 「名字没读出来」.
  const broken = profileWorkspace("ac3-broken", null, { raw: "roles: [unclosed\n" });
  const healthy = profileWorkspace("ac3-healthy", "claudecodeui-task-worker");
  const emptyProc = fs.mkdtempSync(path.join(os.tmpdir(), "fake-proc-empty-"));
  try {
    const brokenScan = scanLiveWorkerProcesses(emptyProc, { root: broken });
    const healthyScan = scanLiveWorkerProcesses(emptyProc, { root: healthy });
    assert.equal(brokenScan.workers.length, 0);
    assert.equal(healthyScan.workers.length, 0);
    assert.notEqual(brokenScan.processName.state, healthyScan.processName.state,
      "same worker count, DIFFERENT readings — the two are never the same value");
    assert.equal(brokenScan.processName.state, "profiles-invalid-yaml");
    assert.equal(healthyScan.processName.state, "resolved");

    // /proc itself unreadable is a THIRD distinguishable fact.
    const noProc = scanLiveWorkerProcesses("/nonexistent-proc-dir", { root: healthy });
    assert.equal(noProc.procState, "unreadable", "/proc read failure is named, not folded into an empty set");
    assert.deepEqual(noProc.workers, []);
  } finally {
    fs.rmSync(emptyProc, { recursive: true, force: true });
    fs.rmSync(broken, { recursive: true, force: true });
    fs.rmSync(healthy, { recursive: true, force: true });
  }
});

test("AC3b: quay's own workspace (no profiles carrier) still scans `quay-task-worker`", () => {
  const root = profileWorkspace("ac3b-no-profiles", null, { omitProfiles: true });
  const procDir = fs.mkdtempSync(path.join(os.tmpdir(), "fake-proc-default-"));
  try {
    fs.writeFileSync(path.join(procDir, "stat"), "cpu  0 0 0\nbtime 1724486400\n");
    fs.mkdirSync(path.join(procDir, "200"));
    fs.writeFileSync(path.join(procDir, "200", "cmdline"),
      `claude\x00-n\x00${WORKER_PROCESS_NAME}\x00-p\x00Task: gap-legacy. Repo root: ${root}.\x00`);
    fs.writeFileSync(path.join(procDir, "200", "stat"),
      "200 (claude) S 1 200 200 0 -1 4194560 10 0 0 0 0 0 0 0 20 0 1 0 10000 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0\n");

    const scan = scanLiveWorkerProcesses(procDir, { root });
    assert.equal(scan.processName.state, "profiles-absent", "the carrier's absence is named…");
    assert.equal(scan.processName.name, WORKER_PROCESS_NAME, "…and the historical name is what gets scanned");
    assert.deepEqual(scan.workers.map((w) => w.taskId), ["gap-legacy"],
      "a carrier-less workspace still finds its quay-task-worker (back-compat, not a regression)");
  } finally {
    fs.rmSync(procDir, { recursive: true, force: true });
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("readLiveWorkerProcesses: scans a fake /proc for worker cmdlines + start times (方向二)", () => {
  const procDir = fs.mkdtempSync(path.join(os.tmpdir(), "fake-proc-"));
  try {
    const btimeSec = 1724486400;
    fs.writeFileSync(path.join(procDir, "stat"), `cpu  0 0 0\nbtime ${btimeSec}\n`);
    // /proc/<pid>/stat: pid (comm) state ppid pgrp session tty_nr tpgid flags minflt cminflt majflt
    // cmajflt utime stime cutime cstime priority nice num_threads itrealvalue starttime …
    // starttime is field 22 (the 20th token after "(comm) ", index 19 in the after-comm slice).
    const statPid = (pid, starttime) =>
      `${pid} (node) S 1 ${pid} ${pid} 0 -1 4194560 10 0 0 0 0 0 0 0 20 0 1 0 ${starttime} 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0\n`;
    fs.mkdirSync(path.join(procDir, "100"));
    fs.writeFileSync(path.join(procDir, "100", "cmdline"),
      `node\x00/x/quay-launch.sh\x00${WORKER_PROCESS_NAME}\x00-p\x00Task: gap-first. Repo root: /tmp/ws.\x00…\x00`);
    fs.writeFileSync(path.join(procDir, "100", "stat"), statPid(100, 10000));
    fs.mkdirSync(path.join(procDir, "101"));
    fs.writeFileSync(path.join(procDir, "101", "cmdline"), "node\x00not-a-worker\x00\n");
    fs.writeFileSync(path.join(procDir, "101", "stat"), statPid(101, 20000));

    const workers = readLiveWorkerProcesses(procDir);
    assert.equal(workers.length, 1, "only the quay-task-worker process is a live worker");
    assert.equal(workers[0].taskId, "gap-first", "task id extracted from the worker cmdline");
    assert.equal(workers[0].pid, "100", "pid = the /proc/<pid> directory name the worker was scanned from");
    assert.equal(workers[0].startedAtMs, (btimeSec + 100) * 1000,
      "startedAtMs = btime + starttime/100 ticks (got " + workers[0].startedAtMs + ")");
  } finally {
    fs.rmSync(procDir, { recursive: true, force: true });
  }
});

test("readLiveWorkerProcesses: unreadable /proc ⇒ [] (fail-closed, never throws)", () => {
  assert.deepEqual(readLiveWorkerProcesses("/nonexistent-proc-dir"), [], "no /proc ⇒ no live workers");
});

// gap-webui-live-passthrough-pid AC1: pid must be present on EVERY live entry (⛔ pid 缺失 ⇒ 假).
// The field is a pass-through from readLiveWorkerProcesses to the /live response — a workflow-events
// entry (pairInFlight) has no process (null), a worker-process entry (方向二) carries its /proc pid.
test("AC1: every readLive in-flight entry carries a pid field (null for workflow-events, non-null for worker process)", () => {
  const { parent, root } = ghostWorkspace("pid-passthrough");
  try {
    writeStartEvent(root, "EV-1", Date.parse("2026-08-24T07:00:00.000Z"));
    const live = readLive(root, {
      nowMs: Date.parse("2026-08-24T08:00:00.000Z"),
      liveWorkers: [{ taskId: "WK-1", pid: "100", startedAtMs: Date.parse("2026-08-24T07:30:00.000Z") }],
    });
    assert.ok(live.inFlight.length >= 2,
      "both entries surface in-flight (got " + live.inFlight.map((t) => t.taskId).join(",") + ")");
    for (const t of live.inFlight) {
      assert.ok(Object.prototype.hasOwnProperty.call(t, "pid"),
        `AC1: every live entry carries a pid field — ${t.taskId} is missing it`);
    }
    const ev = live.inFlight.find((t) => t.taskId === "EV-1");
    const wk = live.inFlight.find((t) => t.taskId === "WK-1");
    assert.equal(ev.pid, null, "AC1: a workflow-events entry has pid=null (no process known)");
    assert.equal(wk.pid, "100", "AC1: a worker-process entry carries its /proc pid through readLive");
  } finally {
    fs.rmSync(parent, { recursive: true, force: true });
  }
});

test("parseWorkerOutcomeRecords: parses the carrier, skips malformed lines, never throws", () => {
  const recs = parseWorkerOutcomeRecords(
    '{"task":"a","run_id":"r1","started_at":"2026-08-24T07:00:00.000Z","final_state":"completed"}\n' +
    'not-json\n' +
    '{"task":"b","run_id":"r2","started_at":"2026-08-24T07:01:00.000Z","final_state":"failed"}\n'
  );
  assert.equal(recs.length, 2, "skips the malformed (non-JSON) line");
  assert.equal(recs[0].task, "a");
  assert.equal(recs[1].final_state, "failed");
  assert.equal(recs[1].started_at, "2026-08-24T07:01:00.000Z");
});

test("workerDriverOnlineMs: min across outcome started_at and round ts; null when the driver never ran", () => {
  const ws = workerWorkspace("worker-online");
  try {
    writeWorkerOutcome(ws, [
      { task: "a", started_at: "2026-08-24T07:16:00.000Z", final_state: "completed" },
    ]);
    fs.writeFileSync(path.join(ws, WORKER_ROUND_REL),
      '{"ts":"2026-08-24T07:15:00.000Z","round":1,"action":"start"}\n' +
      '{"ts":"2026-08-24T07:17:00.000Z","round":2,"action":"idle"}\n');
    assert.equal(workerDriverOnlineMs(ws), Date.parse("2026-08-24T07:15:00.000Z"),
      "online instant = earliest round ts (07:15 < outcome 07:16)");
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
  const empty = workerWorkspace("worker-online-empty");
  try {
    assert.equal(workerDriverOnlineMs(empty), null, "no carrier ⇒ null (driver never ran)");
  } finally {
    fs.rmSync(empty, { recursive: true, force: true });
  }
});

// ── gap-webui-journal-stale-and-ticklog-bug ─────────────────────────────────────────────────────
// readJournal had two defects: (1) escalations.md — superseded by tick-log but still rendered first
// as a fresh 「最近记录」 9 days after its last write; (2) tick-log.md — read by the SAME `## `-
// boundary function as escalations, which found zero `## ` boundaries (the real file is
// `` - `HH:MMZ` `action` `` bullets) and fell through to a raw-tail fallback that mixed days-old
// stale entries with today's, with no date. AC1 = stale annotation; AC2 = dedicated bullet-prefix
// reader (no raw-tail fallback); AC3 = date-stamped entries.

const JOURNAL_NOW = Date.UTC(2026, 7, 23, 12, 0, 0); // 2026-08-23T12:00:00Z

/** Build a temp workspace with an orchestration/ dir; return its root. */
function journalWorkspace(prefix) {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), `${prefix}-`));
  fs.mkdirSync(path.join(ws, "orchestration"), { recursive: true });
  return ws;
}

/** Set a file's atime+mtime to a fixed instant (controls both the stale banner and date anchor). */
function setMtime(abs, ms) {
  const d = new Date(ms);
  fs.utimesSync(abs, d, d);
}

test("AC1: readJournal marks a superseded escalations.md stale, and does NOT mark a fresh one (negative control)", () => {
  const ws = journalWorkspace("journal-stale");
  try {
    const esc = path.join(ws, "orchestration", "escalations.md");
    fs.writeFileSync(esc, "# 升级项\n\n## 3. 测试升级项\n\n这是一条测试升级项。\n");
    setMtime(esc, JOURNAL_NOW - 9 * 86_400_000); // 9 days stale

    const journal = readJournal(ws, JOURNAL_NOW);
    assert.equal(journal.escalations.status, "ok", "AC1: a stale-but-readable escalations.md is still ok");
    // gap-webui-journal-body-copy-en-zh: the reader now reports the stale FACT ({date, days}) rather
    // than a pre-rendered Chinese banner, because the banner's words have to be chosen in the
    // REQUEST's language — which only the renderer knows. This assertion therefore reads the fact;
    // the WORDING ("⚠️ Stale record …" in en, the verbatim zh literal) is pinned black-box by
    // packages/quay/test/serve-journal-body-i18n.test.mjs.
    assert.deepEqual(journal.escalations.staleSource, { date: "2026-08-14", days: 9 },
      "AC1: the stale-source fact names the last-write date and the floored age in days");
    assert.doesNotMatch(journal.escalations.markdown || "", /陈旧记录/,
      "AC1: the reader no longer bakes the banner's words into the markdown it hands over");

    // Negative control — a fresh escalations.md carries no stale fact.
    setMtime(esc, JOURNAL_NOW - 3600_000); // 1 hour ago
    const fresh = readJournal(ws, JOURNAL_NOW);
    assert.equal(fresh.escalations.status, "ok");
    assert.equal(fresh.escalations.staleSource ?? null, null,
      "AC1 negative control: a fresh escalations.md is not marked stale (the fact is real, not vacuous)");
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

test("AC2: readTickLog segments by `- `HH:MMZ`` bullets and drops a days-old entry the raw-tail fallback would have kept", () => {
  const ws = journalWorkspace("journal-bullets");
  try {
    const tlog = path.join(ws, "orchestration", "tick-log.md");
    // 20 entries; entry 1 is the sentinel the old `lines.slice(-60)` fallback would have shown.
    const entries = ["- `00:00Z` `no-action` — STALE-SENTINEL-ENTRY"];
    for (let i = 1; i < 20; i++) {
      const hh = String(Math.floor(i / 4)).padStart(2, "0");
      const mm = String((i * 7) % 60).padStart(2, "0");
      entries.push(`- \`${hh}:${mm}Z\` \`no-action\` — recent entry ${i}`);
    }
    fs.writeFileSync(tlog, entries.join("\n") + "\n");
    setMtime(tlog, JOURNAL_NOW);

    const journal = readJournal(ws, JOURNAL_NOW);
    assert.equal(journal.tickLog.status, "ok", "AC2: a bulleted tick-log is ok");
    assert.doesNotMatch(journal.tickLog.markdown || "", /STALE-SENTINEL-ENTRY/,
      "AC2: the days-old entry is NOT mixed into the recent view (entry-count cap, not a raw line tail)");
    assert.match(journal.tickLog.markdown || "", /recent entry 19/,
      "AC2: the true most-recent entry is present");
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

test("AC2 negative control: a tick-log with NEITHER bullets nor `## ` sections reports 「无数据」, never a raw tail", () => {
  const ws = journalWorkspace("journal-nofmt");
  try {
    const tlog = path.join(ws, "orchestration", "tick-log.md");
    fs.writeFileSync(tlog, "# tick\n\njust some prose\nno tick entries here\n");
    setMtime(tlog, JOURNAL_NOW);

    const journal = readJournal(ws, JOURNAL_NOW);
    assert.equal(journal.tickLog.status, "empty",
      "AC2: an unrecognized tick-log is 「无数据」 (the dedicated reader has no raw-tail fallback)");
    assert.equal(journal.tickLog.markdown, null, "AC2: no markdown is fabricated from the tail");
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

test("AC3: readTickLog stamps each entry with its inferred date across a midnight rollover", () => {
  const ws = journalWorkspace("journal-dates");
  try {
    const tlog = path.join(ws, "orchestration", "tick-log.md");
    // Newest last: 23:59Z is the previous day; 00:01Z / 00:15Z are the mtime date.
    fs.writeFileSync(
      tlog,
      "- `23:59Z` `no-action` — 前一天\n" +
      "- `00:01Z` `unblock` — 今天凌晨\n" +
      "- `00:15Z` `no-action` — 今天最新\n"
    );
    setMtime(tlog, Date.UTC(2026, 7, 23, 4, 0, 0)); // 2026-08-23T04:00:00Z

    const journal = readJournal(ws, JOURNAL_NOW);
    const md = journal.tickLog.markdown || "";
    assert.match(md, /`2026-08-23 00:15Z`/, "AC3: newest entry carries its mtime date");
    assert.match(md, /`2026-08-23 00:01Z`/, "AC3: same-day entry carries the same date");
    assert.match(md, /`2026-08-22 23:59Z`/, "AC3: the pre-midnight entry rolls back one day");
    assert.doesNotMatch(md, /- `\d{2}:\d{2}Z` /, "AC3: no entry is left with a bare HH:MMZ (all stamped)");
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

test("back-compat: a legacy `## `-sectioned tick-log still reads ok (serve.test.mjs pins this shape)", () => {
  const ws = journalWorkspace("journal-legacy");
  try {
    const tlog = path.join(ws, "orchestration", "tick-log.md");
    fs.writeFileSync(tlog, "# 外层 tick 记录\n\n## 2026-08-03 05:45Z\n\n`correct` — 测试条目。\n");
    setMtime(tlog, JOURNAL_NOW);

    const journal = readJournal(ws, JOURNAL_NOW);
    assert.equal(journal.tickLog.status, "ok", "a `## `-sectioned tick-log is still ok");
    assert.match(journal.tickLog.markdown || "", /2026-08-03 05:45Z/,
      "the `## ` timestamp heading still renders (dual-format back-compat)");
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

// ── gap-webui-session-detail-view: single-session view (sessionId addressing + dual-schema parse + path-traversal guard) ──

const SESSION_VIEW_UUID = "01234567-89ab-cdef-89ab-cdef01234567";

test("AC3: isValidSessionId accepts a strict UUID and rejects path/pid/task-id shapes", () => {
  assert.equal(isValidSessionId(SESSION_VIEW_UUID), true);
  assert.equal(isValidSessionId("01234567-89AB-CDEF-89AB-CDEF01234567"), true, "case-insensitive");
  assert.equal(isValidSessionId("../etc/passwd"), false, "relative traversal");
  assert.equal(isValidSessionId("/etc/passwd"), false, "absolute path");
  assert.equal(isValidSessionId("..%2f..%2fetc"), false, "encoded traversal");
  assert.equal(isValidSessionId("3266379"), false, "pid");
  assert.equal(isValidSessionId("gap-webui-session-detail-view"), false, "task id");
  assert.equal(isValidSessionId("/home/yale/.claude/x.jsonl"), false, "transcript path");
  assert.equal(isValidSessionId(""), false);
});

test("AC3: sessionTranscriptPath is pure — traversal/path/pid/task-id inputs return null, never a path", () => {
  const home = "/tmp/home-x";
  assert.equal(sessionTranscriptPath("/home/yale/work/quay", "../etc/passwd", home), null);
  assert.equal(sessionTranscriptPath("/home/yale/work/quay", "/etc/passwd", home), null);
  assert.equal(sessionTranscriptPath("/home/yale/work/quay", "3266379", home), null);
  assert.equal(sessionTranscriptPath("/home/yale/work/quay", "gap-webui-session-detail-view", home), null);
  assert.equal(sessionTranscriptPath("/home/yale/work/quay", "", home), null);
});

test("AC1: sessionTranscriptPath derives the transcript from the sessionId (the addressing key), not pid/task/path", () => {
  const home = "/tmp/home-x";
  const p = sessionTranscriptPath("/home/yale/work/quay", SESSION_VIEW_UUID, home);
  assert.equal(p, "/tmp/home-x/.claude/projects/-home-yale-work-quay/01234567-89ab-cdef-89ab-cdef01234567.jsonl");
});

test("AC1: projectSlug matches session-liveness.sh's tr '/' '-' transform", () => {
  assert.equal(projectSlug("/home/yale/work/quay"), "-home-yale-work-quay");
  assert.equal(projectSlug("/tmp/ws"), "-tmp-ws");
});

test("AC2: transcriptContentBlocks normalizes both string content and block-array content", () => {
  assert.deepEqual(transcriptContentBlocks("hello"), [{ kind: "text", text: "hello" }]);
  const blocks = transcriptContentBlocks([
    { type: "thinking", thinking: "plan" },
    { type: "text", text: "running" },
    { type: "tool_use", id: "call_1", name: "Bash", input: { command: "echo hi" } },
  ]);
  assert.equal(blocks.length, 3);
  assert.deepEqual(blocks[0], { kind: "thinking", text: "plan" });
  assert.deepEqual(blocks[1], { kind: "text", text: "running" });
  assert.equal(blocks[2].kind, "tool_use");
  assert.equal(blocks[2].name, "Bash");
  assert.equal(blocks[2].input, '{\n  "command": "echo hi"\n}');
});

test("AC2: parseTranscript renders both -p and interactive transcripts (one shared schema family)", () => {
  // A `-p`/headless record set (SPEC §7.4: user/assistant + thinking/text/tool_use/tool_result blocks).
  const pRecords = [
    { type: "user", timestamp: "2026-08-24T00:00:00Z", message: { role: "user", content: "do the thing" } },
    { type: "assistant", timestamp: "2026-08-24T00:00:01Z", message: { role: "assistant", content: [
      { type: "thinking", thinking: "let me think" },
      { type: "text", text: "running a command" },
      { type: "tool_use", id: "call_1", name: "Bash", input: { command: "echo hi" } },
    ] } },
    { type: "user", timestamp: "2026-08-24T00:00:02Z", message: { role: "user", content: [
      { type: "tool_result", tool_use_id: "call_1", content: "hi\n", is_error: false },
    ] } },
  ].map((o) => JSON.stringify(o)).join("\n");
  const p = parseTranscript(pRecords);
  assert.equal(p.length, 3);
  assert.equal(p[0].role, "user");
  assert.equal(p[0].blocks[0].kind, "text");
  assert.equal(p[1].blocks.length, 3);
  assert.equal(p[1].blocks[0].kind, "thinking");
  assert.equal(p[1].blocks[2].kind, "tool_use");
  assert.equal(p[1].blocks[2].name, "Bash");
  assert.equal(p[2].blocks[0].kind, "tool_result");
  assert.equal(p[2].blocks[0].toolUseId, "call_1");
  assert.equal(p[2].blocks[0].isError, false);

  // An interactive transcript is a superset (SPEC §7.4): extra system/mode record types that carry no
  // `message` are skipped, the user/assistant records parse on the same path.
  const interactiveRecords = [
    { type: "system", timestamp: "2026-08-24T00:00:00Z", subtype: "init" },
    { type: "user", timestamp: "2026-08-24T00:00:01Z", message: { role: "user", content: "hi" } },
    { type: "assistant", timestamp: "2026-08-24T00:00:02Z", message: { role: "assistant", content: [{ type: "text", text: "hello" }] } },
  ].map((o) => JSON.stringify(o)).join("\n");
  const i = parseTranscript(interactiveRecords);
  assert.equal(i.length, 2, "system records (no message) are skipped");
  assert.equal(i[0].role, "user");
  assert.equal(i[1].blocks[0].kind, "text");
  assert.equal(i[1].blocks[0].text, "hello");
});

test("AC2: readTranscript reads the tail and parses structured blocks (not the 3-message preview)", () => {
  const p = path.join(os.tmpdir(), `obs-tx-${process.pid}.jsonl`);
  try {
    fs.writeFileSync(p, [
      JSON.stringify({ type: "user", timestamp: "2026-08-24T00:00:00Z", message: { role: "user", content: "go" } }),
      JSON.stringify({ type: "assistant", timestamp: "2026-08-24T00:00:01Z", message: { role: "assistant", content: [
        { type: "text", text: "ok" },
        { type: "tool_use", id: "call_9", name: "Read", input: { file_path: "/x" } },
      ] } }),
    ].join("\n"));
    const r = readTranscript(p);
    assert.equal(r.status, "ok");
    assert.equal(r.turns.length, 2);
    assert.equal(r.turns[1].blocks[1].kind, "tool_use");
    assert.equal(r.turns[1].blocks[1].input, '{\n  "file_path": "/x"\n}');
  } finally {
    fs.rmSync(p, { force: true });
  }
});

test("AC1/AC3: readSession resolves by sessionId (home-injected) and refuses non-UUID inputs", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "obs-sess-home-"));
  const root = "/home/yale/work/quay";
  const tp = path.join(home, ".claude", "projects", projectSlug(root), `${SESSION_VIEW_UUID}.jsonl`);
  fs.mkdirSync(path.dirname(tp), { recursive: true });
  fs.writeFileSync(tp, [
    JSON.stringify({ type: "user", timestamp: "2026-08-24T00:00:00Z", message: { role: "user", content: "hello" } }),
    JSON.stringify({ type: "assistant", timestamp: "2026-08-24T00:00:01Z", message: { role: "assistant", content: [{ type: "text", text: "hi" }] } }),
  ].join("\n"));
  try {
    const ok = readSession(root, SESSION_VIEW_UUID, home);
    assert.equal(ok.status, "ok");
    assert.equal(ok.turns.length, 2);
    assert.equal(ok.sessionId, SESSION_VIEW_UUID);

    const bad = readSession(root, "../etc/passwd", home);
    assert.equal(bad.status, "empty");
    assert.equal(bad.transcriptPath, null);
    assert.match(bad.reason || "", /非法/, "traversal input is rejected before any disk read");

    const missing = readSession(root, "00000000-0000-0000-0000-000000000000", home);
    assert.equal(missing.status, "empty");
    assert.match(missing.reason || "", /缺失/, "valid UUID with no transcript is an honest empty state");
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("AC2: renderSessionPage renders structured blocks — tool_use/tool_result paired + thinking marked, never a flat dump", () => {
  const turns = parseTranscript([
    { type: "user", timestamp: "2026-08-24T00:00:00Z", message: { role: "user", content: "run it" } },
    { type: "assistant", timestamp: "2026-08-24T00:00:01Z", message: { role: "assistant", content: [
      { type: "thinking", thinking: "THINKING-MARKER" },
      { type: "tool_use", id: "call_1", name: "Bash", input: { command: "INPUT-MARKER" } },
    ] } },
    { type: "user", timestamp: "2026-08-24T00:00:02Z", message: { role: "user", content: [
      { type: "tool_result", tool_use_id: "call_1", content: "RESULT-MARKER", is_error: false },
    ] } },
  ].map((o) => JSON.stringify(o)).join("\n"));

  const html = renderSessionPage({
    status: "ok",
    reason: null,
    sessionId: SESSION_VIEW_UUID,
    transcriptPath: "/tmp/x.jsonl",
    turns,
  });

  // Structured, collapsible blocks — not a flat text dump.
  assert.ok(html.includes("<details"), "renders <details> collapse units");
  assert.ok(html.includes("tx-tool-pair"), "tool_use renders as a marked pair block");
  assert.ok(html.includes("tx-thinking"), "thinking renders as a distinguishable block");

  // tool_use and its tool_result are PAIRED: the result lives INSIDE the pair's <details>, exactly once.
  assert.equal(html.split("RESULT-MARKER").length, 2, "result appears exactly once (absorbed into the pair, not duplicated)");
  const pairStart = html.indexOf("tx-tool-pair");
  const pairEnd = html.indexOf("</details>", pairStart);
  const pairBody = html.slice(pairStart, pairEnd);
  assert.ok(pairBody.includes("INPUT-MARKER"), "pair body carries the tool_use input");
  assert.ok(pairBody.includes("RESULT-MARKER"), "pair body carries the tool_result (paired, not a separate block)");
  assert.ok(pairBody.includes("tool_use · Bash"), "pair summary labels the tool");

  // thinking is distinguishable by its own marked block (not flattened into text).
  const thinkStart = html.indexOf("tx-thinking");
  const thinkEnd = html.indexOf("</details>", thinkStart);
  assert.ok(html.slice(thinkStart, thinkEnd).includes("THINKING-MARKER"), "thinking block carries the thinking text");
});

// ── gap-webui-session-discovery-claude-agents-json ────────────────────────────────────────────────
// `claude agents --json` replaces the three-role tmux guessing as the /sessions discovery source. The
// registry covers interactive AND `-p`/headless sessions equally (SPEC §2.2 更正段); the parser must
// not fabricate a `status` for a worker that omits it (absence ≠ idle, hard rule ③b).

test("parseClaudeAgentsJson parses a real registry shape: interactive rows carry status, -p worker rows carry status=null", () => {
  const text = JSON.stringify([
    { pid: 4190941, cwd: "/home/yale/work/quay", kind: "interactive", startedAt: 1787554133207, sessionId: "b02622c8-4cb7-4c2b-91c3-2a6c67fcc7a1", name: "quay-91", status: "idle" },
    { pid: 1830917, cwd: "/home/yale/work/quay", kind: "interactive", startedAt: 1787603007803, sessionId: "5a06c41c-4909-4bb4-a7f9-52891dcffb3a", name: "quay-task-worker" },
  ]);
  const rows = parseClaudeAgentsJson(text);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].pid, 4190941);
  assert.equal(rows[0].name, "quay-91");
  assert.equal(rows[0].sessionId, "b02622c8-4cb7-4c2b-91c3-2a6c67fcc7a1");
  assert.equal(rows[0].status, "idle");
  // A `-p`/headless worker omits `status` — must parse as null, NOT a fabricated "idle" (AC1: -p
  // sessions are registered just like interactive ones; absence is a missing field, not a value).
  assert.equal(rows[1].name, "quay-task-worker");
  assert.equal(rows[1].status, null);
});

test("parseClaudeAgentsJson degrades to [] on malformed / non-array input (never throws)", () => {
  assert.deepEqual(parseClaudeAgentsJson("not json"), []);
  assert.deepEqual(parseClaudeAgentsJson(""), []);
  assert.deepEqual(parseClaudeAgentsJson("{}"), []);
  assert.deepEqual(parseClaudeAgentsJson("[1, \"x\", null]"), []);
  // A missing optional field (pid) parses as null, never a fabricated 0.
  assert.deepEqual(parseClaudeAgentsJson(JSON.stringify([{ sessionId: "b02622c8-4cb7-4c2b-91c3-2a6c67fcc7a1", name: "quay-91" }]))[0].pid, null);
});

// ── gap-webui-task-runs-block ───────────────────────────────────────────────────────────────────────
// The old parseWorkerOutcomeRecords read only 4 of the 14 fields computeOutcome writes — `worker_pid`
// was on disk but dropped. AC2: the parse takes EVERY on-disk field (14) + the forward-compatible
// session_id; a missing field degrades to null (hard rule ③b), never a fabricated 0/""/false.

test("parseWorkerOutcomeRecords reads all 14 on-disk fields incl. worker_pid (AC2)", () => {
  const line = JSON.stringify({
    ts: "2026-08-25T01:00:00.000Z",
    task: "gap-webui-task-runs-block",
    selector_reason: "ready",
    exit_code: 0,
    signal: null,
    wall_clock_ms: 123456,
    final_state: "completed",
    failure_reason: null,
    started_at: "2026-08-25T00:58:00.000Z",
    ended_at: "2026-08-25T01:00:00.000Z",
    worker_pid: 4242,
    run_id: "run-abc",
    in_flight_count: 1,
    timed_out: false,
  });
  const [r] = parseWorkerOutcomeRecords(line);
  assert.equal(r.task, "gap-webui-task-runs-block");
  assert.equal(r.ts, "2026-08-25T01:00:00.000Z");
  assert.equal(r.selector_reason, "ready");
  assert.equal(r.exit_code, 0);
  assert.equal(r.signal, null);
  assert.equal(r.wall_clock_ms, 123456);
  assert.equal(r.final_state, "completed");
  assert.equal(r.failure_reason, null);
  assert.equal(r.started_at, "2026-08-25T00:58:00.000Z");
  assert.equal(r.ended_at, "2026-08-25T01:00:00.000Z");
  // The field the old 4-field parse dropped: worker_pid must survive (AC2 negative control).
  assert.equal(r.worker_pid, 4242);
  assert.equal(r.run_id, "run-abc");
  assert.equal(r.in_flight_count, 1);
  assert.equal(r.timed_out, false);
  // Forward-compatible: not on disk yet, parses to null until gap-worker-task-transcript-access-webui.
  assert.equal(r.session_id, null);
});

test("parseWorkerOutcomeRecords reads a killed record (signal set, exit_code null) and degrades missing fields to null", () => {
  const killed = JSON.stringify({
    task: "gap-webui-task-runs-block",
    exit_code: null,
    signal: "SIGTERM",
    wall_clock_ms: 5000,
    final_state: "killed",
    failure_reason: "worker killed by SIGTERM",
    started_at: "2026-08-25T00:57:00.000Z",
    ended_at: "2026-08-25T00:57:05.000Z",
    worker_pid: 4343,
    run_id: "run-def",
    in_flight_count: 1,
    timed_out: false,
  });
  // A minimal record with only `task` — every other field must degrade to null, never a fabricated 0.
  const sparse = JSON.stringify({ task: "gap-webui-task-runs-block" });
  const recs = parseWorkerOutcomeRecords(`${killed}\n${sparse}\nnot json\n`);
  assert.equal(recs.length, 2); // the malformed "not json" line is skipped
  const [k, s] = recs;
  assert.equal(k.signal, "SIGTERM");
  assert.equal(k.exit_code, null); // killed ⇒ no exit code, must stay null (not 0)
  assert.equal(k.worker_pid, 4343);
  assert.equal(k.final_state, "killed");
  assert.equal(k.failure_reason, "worker killed by SIGTERM");
  assert.equal(k.session_id, null);
  // Sparse record: worker_pid / exit_code / run_id must be null, never fabricated (hard rule ③b).
  assert.equal(s.task, "gap-webui-task-runs-block");
  assert.equal(s.worker_pid, null);
  assert.equal(s.exit_code, null);
  assert.equal(s.run_id, null);
  assert.equal(s.final_state, null);
  assert.equal(s.timed_out, null);
});

// ── gap-webui-task-runs-block AC1/AC3 — taskRunsBlock ──────────────────────────────────────────────
// The Runs block renders one row per worker-outcome attempt for THIS task only, and links the
// transcript via the existing /session endpoint (reusing isValidSessionId, never a second
// read/validation implementation).

test("taskRunsBlock renders one row per attempt for THIS task only + an honest empty state", () => {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), "obs-runs-"));
  try {
    fs.mkdirSync(path.join(ws, ".quay"), { recursive: true });
    const line = (task, worker_pid, run_id) => JSON.stringify({
      task, worker_pid, run_id,
      started_at: "2026-08-25T00:58:00.000Z",
      ended_at: "2026-08-25T01:00:00.000Z",
      final_state: "completed",
      exit_code: 0,
      wall_clock_ms: 120000,
      signal: null,
      failure_reason: null,
      ts: "2026-08-25T01:00:00.000Z",
      selector_reason: "ready",
      in_flight_count: 1,
      timed_out: false,
    });
    fs.writeFileSync(path.join(ws, ".quay", "worker-outcome.jsonl"), [
      line("gap-webui-task-runs-block", 4242, "run-a"),
      line("gap-webui-task-runs-block", 4343, "run-b"),
      line("some-other-task", 9999, "run-c"),
    ].join("\n"));

    const html = taskRunsBlock(ws, "gap-webui-task-runs-block");
    assert.ok(html.includes("<h2>Runs</h2>"), "AC1: the Runs block header renders");
    assert.ok(html.includes("4242") && html.includes("4343"), "AC1/AC2: worker_pid renders per row");
    assert.ok(html.includes("run-a") && html.includes("run-b"), "AC1: each attempt's run_id renders");
    assert.ok(!html.includes("run-c") && !html.includes("9999"), "AC1: another task's attempts are NOT rendered");

    // gap-webui-doc-tasks-residual-copy-en-zh: the empty state's wording now resolves through
    // serve-i18n.ts ROW 13, whose default is `en`. The pre-existing assertion is kept VERBATIM and
    // made explicit about the language it is about (`lang: "zh"`) — so it becomes a zh regression
    // guard rather than silently reading as an English one — and the en side is asserted alongside
    // it. ⛔ The `?lang=`-less default is NOT what these two lines test any more: a default-only
    // assertion here would have kept passing while the string moved out from under it.
    const empty = taskRunsBlock(ws, "no-such-task", { lang: "zh" });
    assert.ok(empty.includes("<h2>Runs</h2>"), "empty state still renders the Runs block (never a bare page)");
    assert.ok(empty.includes("无 worker 运行记录"), "empty state is an honest 无记录, not a fabricated row");
    assert.ok(taskRunsBlock(ws, "no-such-task", { lang: "en" }).includes("No worker runs recorded"),
      "the same empty state under en renders the English ROW 13 row");

    const absent = taskRunsBlock(path.join(ws, "does-not-exist"), "gap-webui-task-runs-block", { lang: "zh" });
    assert.ok(absent.includes("无 worker 运行记录"), "absent outcome carrier degrades to the empty state, never throws");
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

test("taskRunsBlock links the transcript only for a VALID session_id (AC3 reuse of isValidSessionId)", () => {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), "obs-runs-sess-"));
  try {
    fs.mkdirSync(path.join(ws, ".quay"), { recursive: true });
    const uuid = "b02622c8-4cb7-4c2b-91c3-2a6c67fcc7a1";
    const line = (session_id) => JSON.stringify({
      task: "gap-webui-task-runs-block",
      worker_pid: 4242,
      run_id: "run-a",
      started_at: "2026-08-25T00:58:00.000Z",
      final_state: "completed",
      exit_code: 0,
      wall_clock_ms: 120000,
      signal: null,
      failure_reason: null,
      ts: "2026-08-25T01:00:00.000Z",
      selector_reason: "ready",
      ended_at: "2026-08-25T01:00:00.000Z",
      in_flight_count: 1,
      timed_out: false,
      ...(session_id != null ? { session_id } : {}),
    });
    fs.writeFileSync(path.join(ws, ".quay", "worker-outcome.jsonl"), [
      line(uuid),                  // valid UUID → link
      line("not-a-uuid"),          // non-UUID → no link (validation reused, not a second impl)
      line(null),                  // absent → no link
    ].join("\n"));

    const html = taskRunsBlock(ws, "gap-webui-task-runs-block");
    assert.ok(html.includes(`href="/session/${uuid}"`), "AC3: a valid session_id links the existing /session endpoint");
    assert.ok(!html.includes('href="/session/not-a-uuid"'), "AC3: a non-UUID session_id is NOT linked (isValidSessionId gate)");
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

// ── gap-web-session-drops-queue-operation-records ───────────────────────────────────────────────
// The /session/<id> rendering pipeline silently dropped the two native record types that carry no
// `.message` field: `queue-operation` (a message queued because the receiver was busy, then absorbed
// mid-turn — never materializing as its own `type:"user"` record) and `attachment` `queued_command`.
// The fix renders them as a distinguishable `external` marker (AC1), leaves idle-arrival `type:"user"`
// messages alone (AC2 negative control), and never fabricates a `.message.content` record (AC3).

const absorbedLine = JSON.stringify({ type: "queue-operation", operation: "remove", timestamp: "2026-08-26T18:36:37.230Z", sessionId: "x", content: "<cross-session-message from=\"uds:/x\" from-name=\"quay-inner\" from-mode=\"bypass\">hello absorbed</cross-session-message>", reason: "absorbed_mid_turn" });
const enqueueLine = JSON.stringify({ type: "queue-operation", operation: "enqueue", timestamp: "2026-08-26T18:36:37.230Z", sessionId: "x", content: "hello queued" });
const dequeueLine = JSON.stringify({ type: "queue-operation", operation: "dequeue", timestamp: "2026-08-26T18:36:37.230Z", sessionId: "x" });
const attachmentLine = JSON.stringify({ type: "attachment", timestamp: "2026-08-26T18:36:37.230Z", sessionId: "x", attachment: { type: "queued_command", prompt: "<cross-session-message from=\"uds:/x\" from-name=\"quay-a8\" from-mode=\"bypass\">hello attachment</cross-session-message>" }, origin: {} });
const skillListingLine = JSON.stringify({ type: "attachment", timestamp: "2026-08-26T18:36:37.230Z", sessionId: "x", attachment: { type: "skill_listing", content: "- some-skill" } });
const userLine = JSON.stringify({ type: "user", timestamp: "2026-08-26T18:36:37.230Z", sessionId: "x", message: { role: "user", content: "hello direct" } });

function sessionViewFor(turns) {
  return { status: "ok", reason: null, sessionId: "11111111-1111-4111-8111-111111111111", transcriptPath: "/x.jsonl", turns, truncated: false };
}

test("AC1: an absorbed_mid_turn queue-operation is visible on /session/<id> as an external marker", () => {
  const turns = parseTranscript(absorbedLine);
  assert.equal(turns.length, 1, "the absorbed event produces exactly one turn");
  assert.equal(turns[0].role, "external");
  assert.equal(turns[0].blocks.length, 1);
  assert.equal(turns[0].blocks[0].kind, "external");
  assert.equal(turns[0].blocks[0].label, "外部消息被吸收进当前回合（未开新回合）");
  assert.ok(turns[0].blocks[0].text.includes("hello absorbed"), "the absorbed content is carried through");

  const html = renderSessionPage(sessionViewFor(turns));
  assert.ok(html.includes("外部消息被吸收进当前回合（未开新回合）"), "AC1: the distinguishable marker is rendered");
  assert.ok(html.includes("hello absorbed"), "AC1: the absorbed message body is visible on the page");
});

test("AC1: an enqueue queue-operation and a queued_command attachment render as external markers", () => {
  const turns = parseTranscript([enqueueLine, attachmentLine].join("\n"));
  assert.equal(turns.length, 2);
  assert.equal(turns[0].blocks[0].kind, "external");
  assert.ok(turns[0].blocks[0].label.includes("入队"), "enqueue carries the queued label");
  assert.ok(turns[0].blocks[0].text.includes("hello queued"));
  assert.equal(turns[1].blocks[0].kind, "external");
  assert.equal(turns[1].blocks[0].label, "外部消息附件（queued_command，未开新回合）");
  assert.ok(turns[1].blocks[0].text.includes("hello attachment"));

  const html = renderSessionPage(sessionViewFor(turns));
  assert.ok(html.includes("hello queued"), "enqueue content visible");
  assert.ok(html.includes("hello attachment"), "attachment content visible");
});

test("AC2 negative control: an idle-arrival type:\"user\" message still renders as a normal bubble", () => {
  const turns = parseTranscript(userLine);
  assert.equal(turns.length, 1);
  assert.equal(turns[0].role, "user");
  assert.equal(turns[0].blocks[0].kind, "text");
  assert.equal(turns[0].blocks[0].text, "hello direct");

  const html = renderSessionPage(sessionViewFor(turns));
  assert.ok(html.includes("hello direct"), "AC2: the direct message still renders");
  assert.ok(!html.includes("tx-external"), "AC2: no external marker for a normal user message");
});

test("AC3: queue-operation/attachment never fabricate a user turn (no .message forgery)", () => {
  const turns = parseTranscript([absorbedLine, attachmentLine, userLine].join("\n"));
  assert.equal(turns.length, 3);
  assert.equal(turns[0].role, "external");
  assert.equal(turns[0].blocks[0].kind, "external");
  assert.equal(turns[1].role, "external");
  assert.equal(turns[1].blocks[0].kind, "external");
  assert.equal(turns[2].role, "user");
  assert.equal(turns[2].blocks[0].kind, "text");
  const userTurns = turns.filter((t) => t.role === "user");
  assert.equal(userTurns.length, 1, "AC3: exactly one user turn (the real type:\"user\"), none forged from queue/attachment records");
});

test("dequeue (no content) and non-queued_command attachments are not rendered", () => {
  assert.equal(parseTranscript(dequeueLine).length, 0, "dequeue carries no content — nothing to render");
  assert.equal(parseTranscript(skillListingLine).length, 0, "skill_listing is an internal notice, not a cross-session message");
});

test("readTranscriptTail surfaces queue-operation as an external preview entry", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tx-ext-"));
  const p = path.join(dir, "s.jsonl");
  try {
    fs.writeFileSync(p, `${absorbedLine}\n`);
    const r = readTranscriptTail(p);
    assert.equal(r.status, "ok");
    assert.equal(r.messages.length, 1);
    assert.equal(r.messages[0].role, "external");
    assert.ok(r.messages[0].text.includes("外部消息被吸收进当前回合"), "list preview carries the label");
    assert.ok(r.messages[0].text.includes("hello absorbed"), "list preview carries the content");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("AC1 — readLive drops a task landed on develop (done) whose stale disk still says ready", () => {
  // gap-serve-board-test-workspace-couples-to-shared-tmp-quay-worktrees: nest root under a private
  // parent so dirname(root)/quay-worktrees is test-private (never the shared /tmp/quay-worktrees).
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), "live-stale-"));
  const root = path.join(parent, "main");
  fs.mkdirSync(root, { recursive: true });
  try {
    const tasksDir = path.join(root, "tasks");
    fs.mkdirSync(tasksDir, { recursive: true });
    const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    const writeTask = (id, status) => fs.writeFileSync(path.join(tasksDir, `${id}.md`), `---\nid: ${id}\nstatus: ${status}\n---\nbody\n`);
    git("init", "-b", "develop", "-q", ".");
    git("config", "user.email", "t@t");
    git("config", "user.name", "t");
    writeTask("gap-stale", "done");
    writeTask("gap-fresh", "ready");
    git("add", ".");
    git("commit", "-q", "-m", "develop: gap-stale done, gap-fresh ready");
    git("checkout", "-q", "-b", "manager-stale");
    writeTask("gap-stale", "ready"); // stale branch rewrites it back to ready
    git("add", ".");
    git("commit", "-q", "-m", "manager-stale: reset gap-stale to ready");

    // Orphan START events (no END) for both — both pair as in-flight BEFORE the status filter, so
    // the drop of gap-stale must come from the develop-read (done), not from any other filter.
    const eventsDir = path.join(root, ".workflow-events");
    fs.mkdirSync(eventsDir, { recursive: true });
    const nowMs = Date.now();
    const start = (runId, taskId) => ({
      schemaVersion: "1", agentLabel: "fast-mode", attempt: 0, stage: "Fast", eventKind: "start",
      runId, taskId, commandIdentity: "fast-mode-telemetry:task-start", recordedAtMs: nowMs,
      timing: { queuedAtMs: null, startedAtMs: nowMs - 120_000, endedAtMs: null },
    });
    fs.writeFileSync(path.join(eventsDir, "fm-stale-1.jsonl"), JSON.stringify(start("fm-STALE-1", "gap-stale")) + "\n");
    fs.writeFileSync(path.join(eventsDir, "fm-fresh-1.jsonl"), JSON.stringify(start("fm-FRESH-1", "gap-fresh")) + "\n");

    // Falsifiability: the develop ref says done, the working tree says ready.
    assert.equal(readTaskStatusAtRef(root, "develop", "gap-stale"), "done", "develop ref carries done");
    assert.match(fs.readFileSync(path.join(tasksDir, "gap-stale.md"), "utf8"), /^status:\s*ready/m, "working tree carries ready");

    const live = readLive(root, { nowMs, liveWorkers: [] });
    const ids = new Set(live.inFlight.map((t) => t.taskId));
    assert.ok(!ids.has("gap-stale"), "AC1: develop=done drops gap-stale even though disk=ready (⛔ 仍显示在飞 ⇒ 假)");
    assert.ok(ids.has("gap-fresh"), "AC2: gap-fresh (ready in both) stays in-flight");
  } finally {
    fs.rmSync(parent, { recursive: true, force: true });
  }
});

// ── gap-dispatch-reads-stale-main-checkout-task-status (AC2/AC3) — the develop commit-time and
// title read faces. `readTaskCommitTimesAtRef` is the updated-at source (develop last-commit time,
// NOT disk mtime — a disk write after a develop flip must not move the display); `readTaskTitleMapAtRef`
// + `readTaskAtRefMeta` are the title half of the divergence marker. All object-store reads (git log /
// ls-tree / cat-file / show), never a checkout.

/** Commit helper with pinned author/committer dates so last-commit-time assertions are deterministic. */
function commitAtPinned(root, msg, iso) {
  const env = { ...process.env, GIT_AUTHOR_DATE: iso, GIT_COMMITTER_DATE: iso };
  execFileSync("git", ["-C", root, "add", "-A"], { env });
  execFileSync("git", ["-C", root, "commit", "-q", "-m", msg], { env });
}

test("readTaskCommitTimesAtRef — one git-log pass returns each task's develop last-commit time (AC2 updated source)", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "obs-ct-"));
  try {
    const tasksDir = path.join(root, "tasks");
    fs.mkdirSync(tasksDir, { recursive: true });
    execFileSync("git", ["init", "-q", "-b", "develop", "."], { cwd: root });
    execFileSync("git", ["-C", root, "config", "user.email", "t@t"]);
    execFileSync("git", ["-C", root, "config", "user.name", "t"]);
    fs.writeFileSync(path.join(tasksDir, "gap-a.md"), "---\nid: gap-a\nstatus: ready\n---\nbody\n");
    fs.writeFileSync(path.join(tasksDir, "gap-b.md"), "---\nid: gap-b\nstatus: done\n---\nbody\n");
    commitAtPinned(root, "init", "2026-08-30T05:00:00+00:00");
    // Only gap-a is rewritten (flip to done) at a LATER pinned time.
    fs.writeFileSync(path.join(tasksDir, "gap-a.md"), "---\nid: gap-a\nstatus: done\n---\nbody\n");
    commitAtPinned(root, "gap-a flip", "2026-08-30T05:12:41+00:00");
    clearTaskStatusRefCache();

    const times = readTaskCommitTimesAtRef(root, "develop");
    assert.equal(times.size, 2, "both tasks present at develop");
    assert.equal(times.get("gap-a"), Date.parse("2026-08-30T05:12:41+00:00"), "gap-a last commit = the flip commit, not the init");
    assert.equal(times.get("gap-b"), Date.parse("2026-08-30T05:00:00+00:00"), "gap-b last commit = init");
    // The single-task read (detail page) agrees with the batched read (list page).
    assert.equal(readTaskCommitTimeAtRef(root, "develop", "gap-a"), Date.parse("2026-08-30T05:12:41+00:00"));
    assert.equal(readTaskCommitTimeAtRef(root, "develop", "gap-b"), Date.parse("2026-08-30T05:00:00+00:00"));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("readTaskTitleMapAtRef / readTaskAtRefMeta — develop title is the divergence-marker source (AC3)", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "obs-title-"));
  try {
    const tasksDir = path.join(root, "tasks");
    fs.mkdirSync(tasksDir, { recursive: true });
    execFileSync("git", ["init", "-q", "-b", "develop", "."], { cwd: root });
    execFileSync("git", ["-C", root, "config", "user.email", "t@t"]);
    execFileSync("git", ["-C", root, "config", "user.name", "t"]);
    fs.writeFileSync(path.join(tasksDir, "gap-a.md"), "---\nid: gap-a\ntitle: develop title a\nstatus: ready\n---\nbody\n");
    commitAtPinned(root, "init", "2026-08-30T05:00:00+00:00");
    // Uncommitted disk title edit (the 05:02 range-rewrite shape) — develop keeps the old title.
    fs.writeFileSync(path.join(tasksDir, "gap-a.md"), "---\nid: gap-a\ntitle: disk title a\nstatus: ready\n---\nbody\n");

    assert.equal(readTaskTitleMapAtRef(root, "develop").get("gap-a"), "develop title a", "batch title read returns the develop title, not the uncommitted disk title");
    const meta = readTaskAtRefMeta(root, "develop", "gap-a");
    assert.equal(meta.title, "develop title a", "single-task meta read returns the develop title");
    assert.equal(meta.status, "ready", "single-task meta read returns the develop status");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ── gap-tasks-page-develop-ref-full-history-git-log-cost (AC1/AC2/AC4) ────────────────────────────
// The develop-ref read face previously re-walked the whole `tasks/` history on every cache miss
// (~8.8s cold on a production-scale repo), and the detail-page single-task reads had no cache. This
// task: incremental commit-times (AC2), a background refresh (AC1/AC4), and cache-first detail reads
// (AC3, in serve-task.test.mjs).

/** Build a synthetic large repo (tasks task files, commits commits touching tasks/) via `git
 *  fast-import` — the script-generated fixture AC1/AC2 require (a real repo at this scale is too slow
 *  to build in a test). Each commit rewrites one task file with CONTENT that changes (so git's history
 *  simplification does not collapse the walk — the `updated` cost is proportional to real commits).
 *  Returns { root }. */
function buildLargeRepo(prefix, { tasks = 1500, commits = 10000 } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `${prefix}-`));
  execFileSync("git", ["init", "-q", "-b", "develop", "."], { cwd: root });
  execFileSync("git", ["-C", root, "config", "user.email", "t@t"]);
  execFileSync("git", ["-C", root, "config", "user.name", "t"]);
  const out = [];
  const dataBlock = (content) => {
    const b = Buffer.from(content, "utf8");
    out.push(`data ${b.length}`, content);
  };
  const body = (id, extra) => `---\nid: ${id}\ntitle: title ${id}\nstatus: ready\n---\n## Proposal\nbody ${extra}\n`;
  const commit = (ts, msg, prev, mark, ids) => {
    out.push("commit refs/heads/develop", `mark :${mark}`, `author t <t@t> ${ts} +0000`, `committer t <t@t> ${ts} +0000`);
    dataBlock(msg);
    if (prev != null) out.push(`from :${prev}`);
    for (const id of ids) {
      out.push(`M 100644 inline tasks/${id}.md`);
      dataBlock(body(id, msg));
    }
  };
  commit(1000000000, "init", null, 1, Array.from({ length: tasks }, (_, i) => `t-${i}`));
  let prev = 1;
  for (let c = 1; c <= commits; c++) {
    commit(1000000000 + c, `c${c}`, prev, c + 1, [`t-${c % tasks}`]);
    prev = c + 1;
  }
  execFileSync("git", ["fast-import", "--quiet"], { cwd: root, input: out.join("\n") + "\n" });
  return { root };
}

/** Append commits to develop (one `git fast-import` stream, no working-tree checkout needed — fast-import
 *  leaves the working tree empty). Each entry is { ts, msg, id }; the task file is rewritten with
 *  `status: done` and the msg in the body. */
function appendCommits(root, list) {
  const out = [];
  const dataBlock = (content) => {
    const b = Buffer.from(content, "utf8");
    out.push(`data ${b.length}`, content);
  };
  const fromSha = execFileSync("git", ["-C", root, "rev-parse", "develop"], { encoding: "utf8" }).trim();
  let prev = fromSha;
  let mark = 1;
  for (const { ts, msg, id } of list) {
    out.push("commit refs/heads/develop", `mark :${mark}`, `author t <t@t> ${ts} +0000`, `committer t <t@t> ${ts} +0000`);
    dataBlock(msg);
    out.push(`from ${prev}`);
    out.push(`M 100644 inline tasks/${id}.md`);
    dataBlock(`---\nid: ${id}\ntitle: title ${id}\nstatus: done\n---\n## Proposal\nbody ${msg}\n`);
    prev = `:${mark}`;
    mark++;
  }
  execFileSync("git", ["fast-import", "--quiet"], { cwd: root, input: out.join("\n") + "\n" });
}

test("AC1 — a COLD /tasks request spawns ZERO full tasks/ history walks; a WARM one reads a populated cache (structural count, ⛔ not a wall-clock proxy)", async () => {
  const { root } = buildLargeRepo("large-ac1-", { tasks: 1500, commits: 10000 });
  try {
    const ids = Array.from({ length: 1500 }, (_, i) => `t-${i}`);
    const tasks = ids.map((id) => ({ id, title: `title ${id}`, status: "ready", role: "primitive", labels: [], parent: null, children: [], body: "## Proposal\nbody\n", extra: {} }));
    const client = { taskList: async () => ({ tasks, malformed: [] }) };
    const render = async () => {
      let body = "";
      const res = { writeHead: () => {}, end: (chunk) => { body = chunk; } };
      await handleTaskList({}, res, new URL("http://localhost/tasks"), client, { name: "test", id: "native" }, { workspaceRoot: root });
      return body;
    };
    // ⛔ Was `coldMs < 3000` / `warmMs < 500` — a claim about THIS host's spare capacity, not about the
    // code. It was relaxed once (1.5s/200ms → 3s/500ms, gap-observation-ac1-perf-threshold-relax) and
    // stayed red 25× across 15 unrelated tasks, because a loaded host slows the walk down instead of
    // changing WHICH work the request does. The property the bound was proxying is structural and
    // load-independent: the request path reads the commit-time cache ONLY
    // (serve-task.ts `readTaskCommitTimesAtRef(..., { cacheOnly: true })`), so no request may ever
    // spawn the unbounded `git log <ref> -- tasks/` walk — the walk belongs to the background refresh.
    // A count is the direct quantity; a duration was the proxy (硬规则 4b).
    clearTaskStatusRefCache();
    resetDevelopRefWalkCounts();
    const html = await render();
    assert.equal(getDevelopRefFullWalkCount(), 0,
      `AC1: a COLD request spawned ${getDevelopRefFullWalkCount()} full tasks/ history walk(s) — the request path must read cache-only however slow the host is (⛔ ≥1 ⇒ the optimization is gone)`);
    assert.equal(getDevelopRefBoundedWalkCount(), 0, "AC1: a cold request spawns no bounded walk either (it does no commit-time git work at all)");

    // Non-vacuity: "zero walks" must not be "the request did nothing". The cheap faces still run —
    // ls-tree + cat-file --batch over the whole tree — and their product is a populated 1500-entry map.
    assert.equal(readTaskStatusMapAtRef(root, "develop").size, 1500,
      "AC1: the cold request built the CHEAP develop-status face (1500 tasks) — so 'zero full walks' means the expensive face was skipped, not that the request was a no-op");

    // Cold/warm distinction WITHOUT a clock: a cold request-path read has nothing to serve (the cache
    // is empty and `cacheOnly` never builds), so the list falls back to disk mtimes.
    assert.equal(readTaskCommitTimesAtRef(root, "develop", { cacheOnly: true }).size, 0,
      "AC1: a cold request-path commit-time read is empty (the build lives off the request path)");

    // Warm: the background refresh performs the ONE full walk, off the request path; the request then
    // reads the populated cache.
    refreshDevelopRefCaches(root, "develop");
    assert.ok(getDevelopRefFullWalkCount() >= 1,
      `the refresh tick is where the full walk lives (got ${getDevelopRefFullWalkCount()}) — 0 here would make the cold assertion above vacuous`);
    assert.equal(readTaskCommitTimesAtRef(root, "develop", { cacheOnly: true }).size, 1500,
      "AC1 warm: the request-path cache read is POPULATED — the refresh filled it, the request did not");

    resetDevelopRefWalkCounts();
    await render();
    assert.equal(getDevelopRefFullWalkCount(), 0,
      "AC1: a WARM request spawns zero full walks too (a populated cache does not change the read path)");
    assert.ok(html.length > 0, "the request rendered a body");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC2 — the commit-time refresh is incremental (a BOUNDED walk, not a re-walk of the full history)", () => {
  const { root } = buildLargeRepo("large-ac2-", { tasks: 1500, commits: 10000 });
  try {
    // Cold full build (the whole 10000-commit history) — counted, not timed.
    clearTaskStatusRefCache();
    resetDevelopRefWalkCounts();
    const before = readTaskCommitTimesAtRef(root, "develop");
    assert.equal(before.size, 1500, "full build returns all 1500 task commit times");
    assert.equal(getDevelopRefFullWalkCount(), 1, "the cold build is exactly ONE full history walk");
    assert.equal(getDevelopRefBoundedWalkCount(), 0, "the cold build takes the full path — no bounded walk");

    // N=5 new commits, then an incremental refresh.
    appendCommits(root, [1, 2, 3, 4, 5].map((c) => ({ ts: 2000000000 + c, msg: `new${c}`, id: `t-${c}` })));
    const after = readTaskCommitTimesAtRef(root, "develop", { force: true });

    // Correctness of the merge: the touched tasks move to their new times; an untouched task keeps its prior time.
    assert.equal(after.get("t-1"), 2000000001 * 1000, "incremental merge moves t-1 to its new commit time");
    assert.equal(after.get("t-5"), 2000000005 * 1000, "incremental merge moves t-5 to its new commit time");
    assert.equal(after.get("t-6"), before.get("t-6"), "an untouched task keeps its prior time");

    // The contrast (AC2), as the COST CLASS of the walk that actually ran. ⛔ Was `incrMs * 5 < fullMs`
    // — a timing ratio that a loaded host can flip (observed: the incremental refresh itself ran
    // 129s under load 23.9 and the ratio broke). The property is structural: after 5 new commits the
    // refresh diffs `oldHead..newHead` (O(new commits)) and NEVER re-walks the 10000-commit history.
    // Still falsifiable: if the implementation replayed the full history, the full-walk count would
    // be 2 (not 1) and the bounded count 0 (not 1).
    assert.equal(getDevelopRefFullWalkCount(), 1,
      `AC2: the refresh added NO full walk (still ${getDevelopRefFullWalkCount()} from the cold build) — the history was not re-walked`);
    assert.equal(getDevelopRefBoundedWalkCount(), 1,
      "AC2: the refresh took the bounded path (oldHead..newHead) exactly once");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC4 — the background refresh is fail-open: git unavailable never throws, and the next success restores the cache", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "large-ac4-"));
  try {
    const tasksDir = path.join(root, "tasks");
    fs.mkdirSync(tasksDir, { recursive: true });
    const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    git("init", "-b", "develop", "-q", ".");
    git("config", "user.email", "t@t");
    git("config", "user.name", "t");
    fs.writeFileSync(path.join(tasksDir, "gap-a.md"), "---\nid: gap-a\ntitle: title a\nstatus: done\n---\n## Proposal\nbody\n");
    fs.writeFileSync(path.join(tasksDir, "gap-b.md"), "---\nid: gap-b\ntitle: title b\nstatus: ready\n---\n## Proposal\nbody\n");
    git("add", ".");
    git("commit", "-q", "-m", "develop state");
    clearTaskStatusRefCache();

    refreshDevelopRefCaches(root, "develop");
    assert.equal(readTaskStatusMapAtRef(root, "develop").get("gap-a"), "done", "refresh built the develop status cache");

    // Make git unavailable by pointing PATH at an empty dir (execFileSync resolves `git` via PATH).
    const emptyBin = fs.mkdtempSync(path.join(os.tmpdir(), "no-git-"));
    const origPath = process.env.PATH;
    process.env.PATH = emptyBin;
    try {
      assert.doesNotThrow(() => refreshDevelopRefCaches(root, "develop"), "AC4: refresh with git unavailable does not throw");
    } finally {
      process.env.PATH = origPath;
      fs.rmSync(emptyBin, { recursive: true, force: true });
    }

    // Next successful refresh restores the cache.
    refreshDevelopRefCaches(root, "develop");
    assert.equal(readTaskStatusMapAtRef(root, "develop").get("gap-a"), "done", "AC4: the next successful refresh restores the cache content");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ── gap-needs-human-raw-fan-in-reason-observation-surface — the fan-in attempt reader ─────────────
// 人 2026-09-20: 「driver 当然应当记录相应的日志，人类观测面（如 quay cli/mcp/web）也应提供这些日志的
// 访问。」 plus the ruling that a needs-human cause is an exception and an enum of causes is unreliable
// — so this reader surfaces the 原文 and NEVER classifies it. Its second obligation is 硬规则 3b: a
// carrier it cannot read must be a DISTINGUISHABLE state, not an empty list.

/** One attempt whose mechanical fan-in failed at `step` with `reason`, plus a landed one before it. */
function writeFanInCarrier(root, task, reason, step = "suite") {
  fs.writeFileSync(path.join(root, WORKER_OUTCOME_REL), [
    JSON.stringify({
      ts: "2026-09-20T04:00:00.000Z", task, run_id: "r-landed", final_state: "completed",
      started_at: "2026-09-20T03:50:00.000Z", ended_at: "2026-09-20T04:00:00.000Z",
      mechanical_fan_in: { outcome: "landed", step: null, reason: null },
    }),
    JSON.stringify({
      ts: "2026-09-20T05:25:06.591Z", task, run_id: "r-red", final_state: "exited-not-landed",
      started_at: "2026-09-20T04:36:41.511Z", ended_at: "2026-09-20T05:25:06.591Z",
      failure_reason: "task status=ready (not done) and leftover worktree still present",
      mechanical_fan_in: {
        outcome: "red", step, reason,
        suiteLog: "fan-in-suite-" + task + "~r-red.log", fanInLog: "fan-in-" + task + "-r-red.log",
        lockHoldSecs: 453,
      },
    }),
  ].join("\n") + "\n");
}

test("readFanInAttempts: returns each attempt's step + the RAW reason (untruncated) + suiteLog/fanInLog", () => {
  const ws = workerWorkspace("fanin-attempts");
  try {
    const reason = "AssertionError [ERR_ASSERTION]: task-status-drift-check.ts: stdout differs between symlink and real invocation";
    writeFanInCarrier(ws, "T-1", reason);

    const all = readFanInAttempts(ws, {});
    assert.equal(all.status, "ok", "every line parsed ⇒ the ONLY status that means 读全了");
    assert.equal(all.attempts.length, 2);
    assert.equal(all.totalLines, 2);
    assert.equal(all.malformedLines, 0);
    assert.equal(all.carrier, WORKER_OUTCOME_REL, "the result names the carrier it read (data, not a caller literal)");

    const t1 = readFanInAttempts(ws, { taskId: "T-1" });
    assert.equal(t1.attempts.length, 2, "taskId selects this task's attempts");
    assert.equal(readFanInAttempts(ws, { taskId: "no-such-task" }).attempts.length, 0, "an unknown task selects none");

    const red = t1.attempts[1];
    assert.equal(red.run_id, "r-red");
    assert.equal(red.final_state, "exited-not-landed");
    assert.equal(red.outcome, "red");
    assert.equal(red.step, "suite", "the failing step is lifted to the top level");
    assert.equal(red.reason, reason, "reason is the 原文 — byte for byte, NOT truncated");
    assert.equal(red.suiteLog, "fan-in-suite-T-1~r-red.log", "the suite step's log file is parsed (a field on disk read by nobody until now)");
    assert.equal(red.fanInLog, "fan-in-T-1-r-red.log");
    // The projection is a SUPERSET: the full outcome record rides along, so the /task/<id> Runs block
    // reads worker_pid/mechanical_fan_in off the SAME object (one reader, not two — 硬规则 5b).
    assert.equal(red.mechanical_fan_in.step, "suite", "the nested record is preserved for renderFanInCell");
    assert.equal(red.mechanical_fan_in.lockHoldSecs, 453);

    const landed = t1.attempts[0];
    assert.equal(landed.outcome, "landed");
    assert.equal(landed.step, null);
    assert.equal(landed.reason, null, "a landed attempt has no reason — null, never a fabricated string");

    const limited = readFanInAttempts(ws, { taskId: "T-1", limit: 1 });
    assert.equal(limited.attempts.length, 1);
    assert.equal(limited.attempts[0].run_id, "r-red", "limit keeps the MOST RECENT N (tail semantics)");
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

test("readFanInAttempts: absent / unreadable / corrupt-line are three DIFFERENT states (硬规则 3b)", () => {
  // ① ABSENT carrier — this workspace never dispatched a worker. A real "nothing here".
  const absent = workerWorkspace("fanin-absent");
  try {
    const r = readFanInAttempts(absent, {});
    assert.equal(r.status, "carrier-absent");
    assert.deepEqual(r.attempts, []);
    assert.equal(r.reason, null, "absence needs no explanation");
  } finally {
    fs.rmSync(absent, { recursive: true, force: true });
  }

  // ② CORRUPT lines — the carrier exists, some of it is unreadable. The good records still come
  //    back, but the status is NOT `ok`: "read some of it" must not read as "read it all".
  const corrupt = workerWorkspace("fanin-corrupt");
  try {
    fs.writeFileSync(path.join(corrupt, WORKER_OUTCOME_REL),
      '{"task":"A","run_id":"r1","final_state":"completed"}\n' +
      '{"task":"B","run_id":"r2"\n' +   // truncated JSON
      '[]\n' +                          // valid JSON, NOT a record (the old shape fabricated an all-null record)
      'not json\n');
    const r = readFanInAttempts(corrupt, {});
    assert.equal(r.status, "malformed-lines");
    assert.equal(r.totalLines, 4);
    assert.equal(r.malformedLines, 3, "enumerated, not a boolean (硬规则 ③)");
    assert.equal(r.attempts.length, 1, "the one readable line is still returned");
    assert.equal(r.attempts[0].task, "A");
    assert.ok(r.reason != null && r.reason.includes("3 of 4"), `the reason names the counts (got ${r.reason})`);
  } finally {
    fs.rmSync(corrupt, { recursive: true, force: true });
  }

  // ③ UNREADABLE carrier — the file is there (EISDIR), the read fails for a reason that is NOT
  //    "it does not exist". This is the state the old lossy reader reported as [].
  const unreadable = workerWorkspace("fanin-unreadable");
  try {
    fs.mkdirSync(path.join(unreadable, WORKER_OUTCOME_REL), { recursive: true });
    const r = readFanInAttempts(unreadable, {});
    assert.equal(r.status, "carrier-unreadable", "读不出 is its OWN value, never shaped like an empty read");
    assert.deepEqual(r.attempts, []);
    assert.ok(r.reason != null && r.reason.includes("could not be read"), `the diagnostic is carried (got ${r.reason})`);
  } finally {
    fs.rmSync(unreadable, { recursive: true, force: true });
  }
});

// ── gap-driver-log-since-and-tail-read: `sinceMs` + the bounded tail read ─────────────────────────
//
// The consumer (claudecodeui) reads a 4.3 MB / 1860-record carrier to see the LAST few fan-in
// attempts. These tests pin the three properties that make that possible without lying:
//   AC1  `sinceMs` filters on the record's own `ts` and composes with `limit` (filter → tail N);
//   AC2  the read is TAIL-FIRST (bytesRead ≪ size) and the front of the carrier is never consulted
//        (negative control: the front replaced with unparseable noise leaves the answer identical);
//   AC3  the four carrier states survive, and the counts are NOT passed off as whole-file counts —
//        `window.truncated` separates "the whole carrier was read" from "only the tail was".

/** `count` outcome records, one per minute from `baseIso`, each carrying a mechanical fan-in step so
 *  the projection has something to lift. `padBytes` inflates each line so the tail window has to be
 *  a real fraction of the file (a few-KB fixture would fit in one window trivially and prove nothing). */
function fanInLedger(count, baseIso, { task = "T-1", padBytes = 0 } = {}) {
  const base = Date.parse(baseIso);
  const out = [];
  for (let i = 0; i < count; i++) {
    const rec = {
      ts: new Date(base + i * 60_000).toISOString(),
      task,
      run_id: `r-${i}`,
      final_state: i % 2 === 0 ? "completed" : "exited-not-landed",
      mechanical_fan_in: { outcome: i % 2 === 0 ? "landed" : "red", step: i % 2 === 0 ? null : "suite", reason: i % 2 === 0 ? null : `boom-${i}` },
    };
    if (padBytes > 0) rec.selector_reason = "x".repeat(padBytes);
    out.push(JSON.stringify(rec));
  }
  return out.join("\n") + "\n";
}

test("readFanInAttempts --since (AC1): keeps ts >= since, and composes with limit as FILTER-then-TAIL-N", () => {
  const ws = workerWorkspace("fanin-since");
  try {
    const ledger = fanInLedger(10, "2026-10-01T00:00:00.000Z"); // r-0 at 00:00 … r-9 at 00:09
    fs.writeFileSync(path.join(ws, WORKER_OUTCOME_REL), ledger);
    const sinceMs = Date.parse("2026-10-01T00:06:00.000Z");

    const r = readFanInAttempts(ws, { sinceMs });
    assert.equal(r.status, "ok");
    assert.deepEqual(r.attempts.map((a) => a.run_id), ["r-6", "r-7", "r-8", "r-9"],
      "only ts >= since survives, in carrier order (oldest → newest)");
    assert.equal(r.window.since, "2026-10-01T00:06:00.000Z", "the applied bound is published, normalized to ISO");

    // LIMIT ALONE: the newest N of everything.
    assert.deepEqual(readFanInAttempts(ws, { limit: 3 }).attempts.map((a) => a.run_id), ["r-7", "r-8", "r-9"],
      "limit alone keeps the tail");

    // COMBINED: ⛔ filter by --since FIRST, then keep the newest N. The other order would return
    // r-6,r-7,r-8 for limit=3 — the pre-filter tail would eat two of the three slots.
    const both = readFanInAttempts(ws, { sinceMs, limit: 3 });
    assert.deepEqual(both.attempts.map((a) => a.run_id), ["r-7", "r-8", "r-9"],
      "since-then-limit, never limit-then-since");
    assert.equal(both.window.since, "2026-10-01T00:06:00.000Z");

    // A cutoff after every record is a REAL empty answer (status ok), not an error and not absent.
    const late = readFanInAttempts(ws, { sinceMs: Date.parse("2027-01-01T00:00:00.000Z") });
    assert.equal(late.status, "ok", "an empty --since window is an evaluated reading");
    assert.deepEqual(late.attempts, []);

    // taskId still composes (the selection predicates are ANDed, not replaced).
    fs.writeFileSync(path.join(ws, WORKER_OUTCOME_REL), ledger + fanInLedger(2, "2026-10-01T00:20:00.000Z", { task: "T-2" }));
    assert.deepEqual(readFanInAttempts(ws, { taskId: "T-2", sinceMs }).attempts.map((a) => a.task), ["T-2", "T-2"]);
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

test("readFanInAttempts bounded read (AC2): --limit reads only the TAIL — bytesRead ≪ size, and the front is never consulted", () => {
  const ws = workerWorkspace("fanin-tail");
  try {
    const filePath = path.join(ws, WORKER_OUTCOME_REL);
    // ~2 MB of records: far more than one 256 KiB window, so growth is genuinely exercised.
    const ledger = fanInLedger(400, "2026-10-01T00:00:00.000Z", { padBytes: 4096 });
    fs.writeFileSync(filePath, ledger);
    const size = fs.statSync(filePath).size;
    assert.ok(size > 1_000_000, `fixture is big enough to have a real front half (${size} bytes)`);

    const limited = readFanInAttempts(ws, { limit: 5 });
    assert.deepEqual(limited.attempts.map((a) => a.run_id), ["r-395", "r-396", "r-397", "r-398", "r-399"]);
    assert.equal(limited.window.truncated, true, "the front was NOT covered ⇒ the counts are window-scoped");
    assert.ok(limited.window.fromByte > 0, `the window starts after byte 0 (got ${limited.window.fromByte})`);
    assert.equal(limited.window.toByte, size, "the window ends at EOF");
    assert.ok(limited.window.bytesRead < size / 2,
      `bytesRead (${limited.window.bytesRead}) is a small fraction of the ${size}-byte carrier — ⛔ no read-then-slice`);
    assert.ok(limited.totalLines < 400, `totalLines describes the WINDOW (${limited.totalLines}), never the file's 400 lines`);

    // The WHOLE-FILE arm still reads everything (that is the caller's own request) and says so.
    const all = readFanInAttempts(ws, {});
    assert.equal(all.window.fromByte, 0);
    assert.equal(all.window.truncated, false);
    assert.equal(all.window.since, null);
    assert.equal(all.totalLines, ledger.split("\n").filter((l) => l.trim()).length,
      "truncated=false means totalLines IS the carrier's line count");

    // ⛔ NEGATIVE CONTROL: replace the carrier's FRONT with unparseable noise. If the answer is
    // byte-identical, the front was provably never read (not merely "not used").
    const tailStart = limited.window.fromByte;
    const noise = Array.from({ length: 200 }, (_, i) => `<<not json ${i}>>`).join("\n") + "\n";
    const tail = fs.readFileSync(filePath).subarray(tailStart).toString("utf8");
    fs.writeFileSync(filePath, noise + tail);
    const afterNoise = readFanInAttempts(ws, { limit: 5 });
    assert.deepEqual(afterNoise.attempts, limited.attempts, "the front half is never consulted for a --limit read");
    assert.equal(afterNoise.window.truncated, true);
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

test("readFanInAttempts bounded read (AC3): the four carrier states survive, and the counts are window-scoped — never passed off as whole-file", () => {
  // ① carrier-absent — unchanged by the bounded arm.
  const absent = workerWorkspace("fanin-w-absent");
  try {
    for (const opts of [{}, { limit: 3 }, { sinceMs: Date.parse("2026-10-01T00:00:00.000Z") }]) {
      const r = readFanInAttempts(absent, opts);
      assert.equal(r.status, "carrier-absent", `absent carrier under ${JSON.stringify(opts)}`);
      assert.equal(r.window.truncated, false);
      assert.equal(r.window.bytesRead, 0);
    }
  } finally {
    fs.rmSync(absent, { recursive: true, force: true });
  }

  // ② carrier-unreadable — still its OWN value with a diagnostic, bounded or not.
  const unreadable = workerWorkspace("fanin-w-unreadable");
  try {
    fs.mkdirSync(path.join(unreadable, WORKER_OUTCOME_REL), { recursive: true });
    const r = readFanInAttempts(unreadable, { limit: 2 });
    assert.equal(r.status, "carrier-unreadable");
    assert.ok(r.reason != null && r.reason.includes("could not be read"), `(got ${r.reason})`);
  } finally {
    fs.rmSync(unreadable, { recursive: true, force: true });
  }

  // ③ malformed INSIDE the window — the status and the counts describe the window, and the reason
  //    SAYS SO instead of implying "2 of 22 in the whole carrier".
  const inWindow = workerWorkspace("fanin-w-malformed");
  try {
    // The records themselves must occupy more than one tail window, so the window starts INSIDE the
    // ledger and genuinely ends on the malformed lines (a small fixture would be read whole).
    const ledger = fanInLedger(40, "2026-10-01T00:00:00.000Z", { padBytes: 8192 });
    fs.writeFileSync(path.join(inWindow, WORKER_OUTCOME_REL), ledger + "not json\n[]\n");
    const r = readFanInAttempts(inWindow, { limit: 2 });
    assert.equal(r.window.truncated, true, "the window did not cover the carrier");
    assert.equal(r.status, "malformed-lines", "a malformed line in the window is still enumerated, not hidden");
    assert.equal(r.malformedLines, 2);
    assert.ok(r.totalLines > 2 && r.totalLines < 42, `totalLines counts the window, not the file's 42 lines (got ${r.totalLines})`);
    assert.equal(r.attempts.length, 2, "the readable tail records are still returned");
    assert.ok(r.reason != null && r.reason.includes("WINDOW ONLY"),
      `the reason names the window scope (got ${r.reason})`);
  } finally {
    fs.rmSync(inWindow, { recursive: true, force: true });
  }

  // ④ malformed OUTSIDE the window is UNKNOWN, not "zero": status stays ok, and `truncated` — the
  //    independent value — is what tells the caller the front was never read (硬规则 6 + 3b).
  const outOfWindow = workerWorkspace("fanin-w-outside");
  try {
    // Unparseable front (≈82 KB), then ≥256 KB of good records so the tail window lands entirely
    // inside the readable region — the noise is never in it.
    const noise = Array.from({ length: 10 }, (_, i) => `<<noise ${i}>> ${"y".repeat(8192)}`).join("\n") + "\n";
    fs.writeFileSync(path.join(outOfWindow, WORKER_OUTCOME_REL),
      noise + fanInLedger(60, "2026-10-01T00:00:00.000Z", { padBytes: 8192 }));
    const r = readFanInAttempts(outOfWindow, { limit: 2 });
    assert.equal(r.status, "ok", "the unparseable FRONT was never read, so it is not reported as malformed");
    assert.equal(r.malformedLines, 0);
    assert.equal(r.window.truncated, true, "…and the caller can SEE that only the tail was read");
    assert.deepEqual(r.attempts.map((a) => a.run_id), ["r-58", "r-59"]);
  } finally {
    fs.rmSync(outOfWindow, { recursive: true, force: true });
  }
});

test("parseWorkerOutcomeRecordsDetailed: line accounting; the lossy parseWorkerOutcomeRecords delegates to it", () => {
  const text = '{"task":"a","run_id":"r1"}\n\nnot json\n{"task":"b","run_id":"r2"}\n';
  const d = parseWorkerOutcomeRecordsDetailed(text);
  assert.equal(d.totalLines, 3, "blank lines are not data lines");
  assert.equal(d.malformedLines, 1);
  assert.deepEqual(d.records.map((r) => r.task), ["a", "b"]);
  assert.deepEqual(parseWorkerOutcomeRecords(text), d.records, "the legacy view is this parse's records (⛔ one parser)");

  // fanInAttemptFromRecord is a pure projection: a record with no mechanical_fan_in lifts to all-null.
  const bare = d.records[0];
  const a = fanInAttemptFromRecord(bare);
  assert.equal(a.step, null);
  assert.equal(a.reason, null);
  assert.equal(a.suiteLog, null);
  assert.equal(a.fanInLog, null);
  assert.equal(a.outcome, null);
});

// ── gap-observation-loop-driver-check-rel-module-relative ────────────────────────────────────────
// `LOOP_DRIVER_CHECK_REL` was `"../../../plugin/scripts/loop-driver-check.sh"` — a module-relative
// walk-up that `resolvePluginScript` resolves against the PLUGIN ROOT, so `<repo>/plugin/../../../…`
// never existed and the probe reported 「未接入」 in EVERY repo (a live defect, not a cosmetic one).
// `OBSERVER_REGISTRY_CONF` (now `OBSERVER_REGISTRY_REL`) was the same defect class over the
// methodology tree, read through `new URL(..., import.meta.url)` — the worktree-copy + shipped-install
// failure shape SPEC §6b forbids.
//
// The two arms here are the AC4 pair: ① the probe RESOLVES the real script and reports a real
// verdict; ② with no plugin tree reachable it reports the explicit 「未接入」 reading — never a spawn
// failure / ENOENT. Arm ② is made hermetic with the QUAY_PLUGIN_ROOT seam (plugin-root.ts), so it
// needs no second checkout.

const VERDICT_ENUM = ["LIVE", "STALLED", "DOUBLE-TRIGGER", "BANNED-MECHANISM", "DEAD"];

/** Run `fn` with QUAY_PLUGIN_ROOT pinned, restoring whatever was there before (this seam is
 *  process-global and this file's other tests resolve real plugin scripts). */
async function withPluginRoot(value, fn) {
  const had = Object.prototype.hasOwnProperty.call(process.env, "QUAY_PLUGIN_ROOT");
  const prev = process.env.QUAY_PLUGIN_ROOT;
  process.env.QUAY_PLUGIN_ROOT = value;
  try { return await fn(); } finally {
    if (had) process.env.QUAY_PLUGIN_ROOT = prev; else delete process.env.QUAY_PLUGIN_ROOT;
  }
}

test("AC2: LOOP_DRIVER_CHECK_REL is a plugin-root rel (no `../` walk-up) and the canonical resolver actually resolves it", () => {
  assert.ok(!LOOP_DRIVER_CHECK_REL.includes(".."),
    `the constant must not be a module-relative walk-up (got ${LOOP_DRIVER_CHECK_REL})`);
  assert.equal(LOOP_DRIVER_CHECK_REL, "scripts/loop-driver-check.sh",
    "the rel shape resolvePluginScriptUnder expects: relative to the PLUGIN ROOT, not to this module");
  // The load-bearing half: the rel is only a fix if the resolver can USE it. Position-based, not a
  // string comparison — resolvePluginScript is the one canonical resolver (plugin-root.ts).
  const resolved = resolvePluginScript(LOOP_DRIVER_CHECK_REL);
  assert.ok(resolved != null && resolved.endsWith(path.join("plugin", "scripts", "loop-driver-check.sh")),
    `LOOP_DRIVER_CHECK_REL must resolve through the canonical resolver (got ${resolved})`);
});

test("AC4 ①: runLoopDriverProbe over THIS repo resolves the real script and returns a real verdict (not the 未接入 reading)", async () => {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
  const r = await runLoopDriverProbe(repoRoot);
  assert.equal(r.status, "ok", `the probe resolved and ran loop-driver-check.sh (reason: ${r.reason})`);
  assert.equal(r.reason, null, "no missing-script / spawn-failure diagnostic on the resolved path");
  assert.ok(VERDICT_ENUM.includes(r.verdict), `a verdict from the script's own JSON enum (got ${r.verdict})`);
  assert.equal(typeof r.exitCode, "number", "the script's exit code is carried through (0 LIVE / 3 STALLED / …)");
  // The regression this task exists for: the reading must not be the resolved-as-未接入 shape.
  assert.ok(!String(r.reason ?? "").includes("未接入"),
    "the probe no longer reports the missing-script reading it reported in every repo before this fix");
});

test("AC4 ②: with no plugin tree reachable the probe reports the EXPLICIT 未接入 reading — never a spawn failure / ENOENT", async () => {
  const noPlugin = fs.mkdtempSync(path.join(os.tmpdir(), "obs-noplugin-"));
  try {
    const r = await withPluginRoot(noPlugin, () => runLoopDriverProbe(noPlugin));
    assert.equal(r.status, "empty", "absent mechanism ⇒ the empty reading (⛔ never a throw out of the probe)");
    assert.ok(r.reason != null && r.reason.includes("未接入"),
      `the reading NAMES the cause (got ${r.reason})`);
    assert.ok(!r.reason.includes("未能运行"),
      "it is the 「missing」 value, NOT the spawn-failure value — the two must stay distinguishable (硬规则 3b)");
    assert.equal(r.verdict, null, "no verdict is fabricated from a script that never ran");
    assert.equal(r.exitCode, null, "no exit code is fabricated either");
  } finally {
    fs.rmSync(noPlugin, { recursive: true, force: true });
  }
});

test("AC5: observer-registry.conf is read through resolveOrchestrationFile — real path in this repo, explicit 未接入 under the no-plugin seam", async () => {
  // ① this repo: the methodology tree is a sibling of plugin/, so the resolver reaches it.
  const conf = resolveOrchestrationFile(OBSERVER_REGISTRY_REL);
  assert.ok(conf != null && conf.endsWith(path.join("orchestration", "observer-registry.conf")),
    `resolved from the plugin root's sibling orchestration/ tree (got ${conf})`);
  assert.ok(fs.existsSync(conf), "…and it is a real file (a path that does not exist would be a false green)");

  // ② a product install carries no methodology tree ⇒ null, and readManager renders it as its OWN
  //    reading rather than as an empty registry (硬规则 3b).
  const noPlugin = fs.mkdtempSync(path.join(os.tmpdir(), "obs-noplugin-reg-"));
  try {
    const seam = await withPluginRoot(noPlugin, async () => ({
      file: resolveOrchestrationFile(OBSERVER_REGISTRY_REL),
      mgr: await readManager(noPlugin),
    }));
    assert.equal(seam.file, null, "no plugin root ⇒ no orchestration tree ⇒ null (the EXPECTED value for a shipped install)");
    assert.equal(seam.mgr.observers.status, "empty");
    assert.deepEqual(seam.mgr.observers.rows, []);
    assert.ok(seam.mgr.observers.reason.includes("未接入"),
      `the absent tree is named as such, not as an empty registry (got ${seam.mgr.observers.reason})`);
    // Negative control for the OTHER value of the same branch: with the real install the registry has
    // rows, so the two readings are distinguishable and ② was not vacuous.
    assert.ok((await readManager(noPlugin)).observers.rows.length > 0,
      "control: without the seam the same call reads real rows — so the assertion above is about the seam");
  } finally {
    fs.rmSync(noPlugin, { recursive: true, force: true });
  }
});

// ── gap-task-status-drift-check-serve-labels-no-rel-accessor ───────────────────────────────────────
// AC2's negative control: the landing source's display name must be DERIVED from the one rel
// constant, not a second literal that happens to be equal today. The discriminator is the middle
// test — a rel the code has never heard of must still get its own basename, which a lookup table
// (a copy moved into another file) cannot do. `scriptBasename` is the same pure function the
// sibling task introduced for resource-gate.sh / process-budget.sh
// (gap-serve-labels-hardcode-mechanism-script-basenames); this is its third application.
test("AC2: TASK_STATUS_DRIFT_CHECK_NAME is scriptBasename(TASK_STATUS_DRIFT_CHECK_REL) — derived, not a second literal", () => {
  assert.equal(TASK_STATUS_DRIFT_CHECK_NAME, scriptBasename(TASK_STATUS_DRIFT_CHECK_REL),
    "the display name IS the rel's basename (one derivation, not two naming points)");
  assert.equal(TASK_STATUS_DRIFT_CHECK_NAME, "task-status-drift-check.ts",
    "…and the byte value is unchanged from the pre-fix rendering (AC4's live assertions depend on it)");
  // The rel itself is the plugin-root-relative form the resolver consumes (path.join, per the
  // AC1b loop-shipping constraint documented next to RESOURCE_GATE_REL).
  assert.equal(TASK_STATUS_DRIFT_CHECK_REL, path.join("scripts", "task-status-drift-check.ts"),
    "the rel is the plugin-root-relative scripts/ path, built with path.join");
});

test("AC2: scriptBasename is a PURE function of its input, not a lookup table (the negative control)", () => {
  // A rel that appears in NO table anywhere. A lookup-table implementation (the copy moved into
  // another file) would have to answer `undefined`/`""` here, or a default — this test is what makes
  // 「恰好相等的第二份字面量」 distinguishable from 「派生」.
  assert.equal(scriptBasename("scripts/whatever.sh"), "whatever.sh",
    "an unknown rel still yields ITS OWN basename");
  assert.equal(scriptBasename("scripts/never-heard-of-this.ts"), "never-heard-of-this.ts");
  assert.equal(scriptBasename("/abs/path/to/another-thing.ts"), "another-thing.ts");
  // …and the derivation is total over the sibling rels too (one function, four names — no per-rel branch).
  assert.equal(RESOURCE_GATE_NAME, scriptBasename(RESOURCE_GATE_REL));
  assert.equal(PROCESS_BUDGET_NAME, scriptBasename("scripts/process-budget.sh"));
  // Two DIFFERENT rels must not collapse onto one name (a table keyed too coarsely would).
  assert.notEqual(TASK_STATUS_DRIFT_CHECK_NAME, RESOURCE_GATE_NAME);
});
