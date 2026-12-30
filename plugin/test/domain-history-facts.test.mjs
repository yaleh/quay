// @test-group engine
// plugin/test/domain-history-facts.test.mjs — AC-1105's WITNESS
// (task gap-domain-history-goal-commit-attempt-facts; GOAL-932 Q5).
//
// ── WHAT THIS FILE SETTLES ──────────────────────────────────────────────────────────────────────
// The FIVE fact families the task-only slice did not collect (goal, commit, event, attempt,
// session-ref) are collected from REAL carriers, frozen into the snapshot, printed in the analyzer's
// REQUESTS and cited as EVIDENCE by the produced report. Every clause below can be FALSE:
//
//   1 COLLECTORS        the collectors read an isolated configured workspace's own carriers (goals/,
//                       a real git repository, .quay/gate-events.jsonl, .quay/worker-outcome.jsonl)
//                       and publish EXACT counts, states, page cursors and source authority.
//   2 PAGES-NOT-CORPUS  a page size never becomes the corpus size: pages chain by cursor, `hasMore`
//                       is true exactly when another page exists, and `recordCount` is the total.
//   3 TIMES-SEPARATED   the parser preserves dispatch / process-exit / fan-in / suite instants, says
//                       WHAT `ended_at` means, keeps a running interval OPEN against observedThrough,
//                       and never lets process / fan-in / task / goal readings collapse into one.
//   4 ATTEMPT-IDENTITY  repeated `wk-prod-anchor` run ids stay DISTINCT attempts, a reread of the
//                       same rows keeps the same ids, and a duplicated identity is refused by name.
//   5 STATES-EXPLICIT   rotation / read-failure / unsupported / unimported are each NAMED and never
//                       become `evaluated-zero`.
//   6 FROZEN            a live carrier change after the freeze cannot move the frozen facts, and a
//                       tampered bundle/family/span is refused by the collector's own verifier.
//   7 MODEL-INPUT       the captured analyzer REQUESTS carry every collected family, and the replay
//                       output CITES those facts (locator ids + spans that re-derive).
//   8 FAMILY-REMOVED    dropping a family from the model-input path changes the accepted plan's
//                       address AND makes the recorded reply `answer-corpus-drift`; claiming a
//                       dropped family's coverage is `answer-fabricated-coverage`.
//   9 ANTI-ROLLBACK     legacy worker-outcome rows parse to their legacy values, the claims
//                       capabilities are untouched, and a no-facts snapshot is byte-for-byte the
//                       pre-AC-1105 shape (no `facts` key, same address rules).
//
// Run: bash scripts/test.sh plugin/test/domain-history-facts.test.mjs
//      (⛔ no test spawns a model, no test invokes a build, every workspace is an isolated mkdtemp)

import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

import { makeTmpDir } from "./helpers/tmp-workspace.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");
const mod = (rel) => pathToFileURL(path.join(REPO_ROOT, rel)).href;

const F = await import(mod("packages/quay/src/semantic/domain-history/facts.ts"));
const SNAP = await import(mod("packages/quay/src/semantic/domain-history/snapshot.ts"));
const TP = await import(mod("packages/quay/src/semantic/domain-history/task-prompts.ts"));
const TA = await import(mod("packages/quay/src/semantic/domain-history/task-analyzer.ts"));
const A = await import(mod("packages/quay/src/semantic/domain-history/analyzer.ts"));
const C = await import(mod("packages/quay/src/semantic/domain-history/contract.ts"));
const OBS = await import(mod("packages/quay/src/observation/records.ts"));
const S = await import(mod("packages/quay/src/report/report-service.ts"));
const RRS = await import(mod("packages/quay/src/report/report-run-store.ts"));
const RM = await import(mod("packages/quay/src/report/run-store/run-manifest.ts"));
const { workspaceScopeFor } = await import(mod("packages/quay/src/semantic/semantic-fingerprint.ts"));

const CLOCK = () => new Date("2026-12-30T12:00:00.000Z");
const OBSERVED_THROUGH = "2026-12-30T11:59:00.000Z";

// ── an isolated workspace with REAL carriers ────────────────────────────────────────────────

function taskFile({ id, title, labels, goalAc, status, body }) {
  return [
    "---",
    `id: ${id}`,
    `title: ${title}`,
    `status: ${status}`,
    "labels:",
    ...labels.map((label) => `  - ${label}`),
    `goal_ac: ${goalAc}`,
    "---",
    body,
    "",
  ].join("\n");
}

function taskBody(id) {
  return [
    "## Proposal",
    `Why ${id} exists.`,
    "",
    "## Plan",
    `1. Do the thing for ${id}.`,
    "",
    "## Acceptance Criteria",
    `- [ ] ${id} works.`,
    "",
    "## Definition of Done",
    `- [ ] ${id} is proven.`,
  ].join("\n");
}

/** A configured isolated workspace: task store, goal store, gate events, worker attempts and a REAL
 *  git repository. Every carrier is written by this helper (⛔ nothing is copied from the live
 *  checkout), and each is a carrier the SHIPPING collectors read. */
function makeWorkspace(tag) {
  const root = makeTmpDir(`facts-${tag}`);
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(
    path.join(root, ".quay", "config.yml"),
    [
      "providers:",
      "  native:",
      "    enabled: true",
      `    path: "${path.join(REPO_ROOT, "packages", "quay-native")}"`,
      `    tasks_dir: "${path.join(root, "tasks")}"`,
      "loop:",
      "  merge_target: develop",
      "",
    ].join("\n"),
    "utf8",
  );

  const tasks = [
    { id: "gap-facts-a", title: "Facts task A", labels: ["gap", "domain-history"], goalAc: "AC-9001", status: "ready" },
    { id: "gap-facts-b", title: "Facts task B", labels: ["gap"], goalAc: "AC-9001", status: "done" },
    { id: "gap-facts-c", title: "Facts task C", labels: ["gap", "carrier"], goalAc: "AC-9002", status: "ready" },
  ];
  for (const task of tasks) {
    fs.writeFileSync(
      path.join(root, "tasks", `${task.id}.md`),
      taskFile({ ...task, body: taskBody(task.id) }),
      "utf8",
    );
  }

  // ── the goal store (frontmatter the shipping goal reader parses) ───────────────────────────
  const goalFile = (front, body) => ["---", ...front, "---", body, ""].join("\n");
  fs.writeFileSync(path.join(root, "goals", "GOAL-900.md"), goalFile([
    "id: GOAL-900",
    "title: The facts cohort goal",
    "status: active",
    "kind: goal",
  ], "## Outcomes\n\nThe facts cohort reads real carriers.\n"), "utf8");
  fs.writeFileSync(path.join(root, "goals", "AC-9001.md"), goalFile([
    "id: AC-9001",
    "title: Facts are collected and cited",
    "status: achieved",
    "kind: criterion",
    'goal: GOAL-900',
    'criterion: "node -e \\"process.exit(0)\\""',
  ], "## Evidence\n\nCollected.\n"), "utf8");
  fs.writeFileSync(path.join(root, "goals", "AC-9002.md"), goalFile([
    "id: AC-9002",
    "title: Facts survive a reread",
    "status: active",
    "kind: criterion",
    'goal: GOAL-900',
    'criterion: "node -e \\"process.exit(0)\\""',
  ], "## Evidence\n\nNot yet.\n"), "utf8");

  // ── gate events (the carrier `gate-event-store.ts` appends) ────────────────────────────────
  const gateEvents = [
    { id: "11111111-1111-4111-8111-111111111111", item_id: "gap-facts-a", gate: "acceptance", verdict: "fail", at: "2026-12-30T09:00:00.000Z", reason: "carrier missing" },
    { id: "22222222-2222-4222-8222-222222222222", item_id: "gap-facts-b", gate: "acceptance", verdict: "pass", at: "2026-12-30T09:30:00.000Z", reason: null },
    { id: "33333333-3333-4333-8333-333333333333", item_id: "gap-facts-c", gate: "acceptance", verdict: "pass", at: "2026-12-30T10:00:00.000Z", reason: null },
    { id: "44444444-4444-4444-8444-444444444444", item_id: "unselected-task", gate: "acceptance", verdict: "fail", at: "2026-12-30T10:30:00.000Z", reason: "not selected" },
  ];
  fs.writeFileSync(
    path.join(root, ".quay", "gate-events.jsonl"),
    gateEvents.map((event) => JSON.stringify({
      id: event.id,
      item_id: event.item_id,
      pipeline_id: event.item_id,
      gate: event.gate,
      actor: "test",
      verdict: event.verdict,
      timestamp: event.at,
      payload: event.reason === null ? {} : { reason: event.reason },
    })).join("\n") + "\n",
    "utf8",
  );

  // ── worker attempts (the carrier `worker-driver` appends) ──────────────────────────────────
  // TWO attempts share run_id `wk-prod-anchor` — the reused id from the live store. One completed
  // and landed; one exited-not-landed with a fan-in failure. A THIRD is still running (no exit).
  const attempts = [
    {
      ts: "2026-12-30T08:10:00.000Z", task: "gap-facts-a", selector_reason: "first", exit_code: 0, signal: null,
      wall_clock_ms: 60_000, final_state: "completed", failure_reason: null,
      started_at: "2026-12-30T08:00:00.000Z", ended_at: "2026-12-30T08:10:00.000Z", worker_pid: 111, run_id: "wk-prod-anchor",
      in_flight_count: 1, timed_out: false, session_id: "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa",
      mechanical_fan_in: { outcome: "landed", step: null, reason: null, landedSha: "abc1234" },
      dispatched_at: "2026-12-30T08:00:00.000Z", worker_exited_at: "2026-12-30T08:10:00.000Z",
      fanin_ended_at: "2026-12-30T08:12:00.000Z", lock_acquired_at: "2026-12-30T08:11:00.000Z",
      suite_started_at: "2026-12-30T08:10:30.000Z", suite_ended_at: "2026-12-30T08:11:30.000Z",
    },
    {
      ts: "2026-12-30T08:40:00.000Z", task: "gap-facts-c", selector_reason: "second", exit_code: 1, signal: null,
      wall_clock_ms: 30_000, final_state: "exited-not-landed", failure_reason: "AC unchecked",
      started_at: "2026-12-30T08:30:00.000Z", ended_at: "2026-12-30T08:40:00.000Z", worker_pid: 222, run_id: "wk-prod-anchor",
      in_flight_count: 1, timed_out: false, session_id: "bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb",
      mechanical_fan_in: { outcome: "red", step: "scoped-gate", reason: "scoped gate red", landedSha: null },
      dispatched_at: "2026-12-30T08:29:00.000Z", worker_exited_at: "2026-12-30T08:39:00.000Z",
      fanin_ended_at: "2026-12-30T08:40:00.000Z", lock_acquired_at: null,
      suite_started_at: null, suite_ended_at: null,
    },
    {
      // RUNNING: no exit, no fan-in, no ended_at — its interval must stay OPEN.
      ts: null, task: "gap-facts-c", selector_reason: "third", exit_code: null, signal: null,
      wall_clock_ms: null, final_state: null, failure_reason: null,
      started_at: "2026-12-30T10:30:00.000Z", ended_at: null, worker_pid: 333, run_id: "wk-prod-anchor",
      in_flight_count: 1, timed_out: false, session_id: null,
      mechanical_fan_in: null,
      dispatched_at: "2026-12-30T10:30:00.000Z", worker_exited_at: null,
      fanin_ended_at: null, lock_acquired_at: null, suite_started_at: null, suite_ended_at: null,
    },
  ];
  fs.writeFileSync(
    path.join(root, ".quay", "worker-outcome.jsonl"),
    attempts.map((record) => JSON.stringify(record)).join("\n") + "\n",
    "utf8",
  );

  // ── a REAL git repository ─────────────────────────────────────────────────────────────────
  const git = (...args) => {
    const run = spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
    assert.equal(run.status, 0, `git ${args.join(" ")} failed: ${run.stderr}`);
    return run.stdout.trim();
  };
  git("init", "-q", "-b", "main");
  git("config", "user.email", "facts@example.invalid");
  git("config", "user.name", "facts-witness");
  git("config", "commit.gpgsign", "false");
  const commit = (message, file, content, when) => {
    fs.writeFileSync(path.join(root, file), content, "utf8");
    git("add", "--", file);
    const env = { ...process.env, GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when };
    const run = spawnSync("git", ["-C", root, "commit", "-q", "-m", message], { encoding: "utf8", env });
    assert.equal(run.status, 0, `git commit failed: ${run.stderr}`);
    return git("rev-parse", "HEAD");
  };
  const first = commit("feat: land gap-facts-a\n\nTask: gap-facts-a", "a.txt", "a\n", "2026-12-30T07:00:00.000Z");
  commit("chore: unrelated change", "b.txt", "b\n", "2026-12-30T07:10:00.000Z");
  commit("docs: mention tasks/gap-facts-c.md in a paragraph", "c.txt", "c\n", "2026-12-30T07:20:00.000Z");

  return {
    root,
    tasks: tasks.map((task) => ({ ...task, depends_on: [], body: taskBody(task.id) })),
    attempts,
    gateEvents,
    commits: { first },
    scope: workspaceScopeFor(root),
  };
}

function factCtx(ws, overrides = {}) {
  return {
    root: ws.root,
    scope: ws.scope,
    selectedTaskIds: ws.tasks.map((task) => task.id),
    taskGoalLinks: ws.tasks.filter((task) => task.goalAc).map((task) => ({ taskId: task.id, acId: task.goalAc })),
    observedThrough: OBSERVED_THROUGH,
    now: CLOCK,
    pageSize: 2,
    readers: {},
    ...overrides,
  };
}

function collect(ws, overrides = {}) {
  return F.collectDomainFacts(factCtx(ws, overrides));
}

function familyOf(bundle, source) {
  const family = bundle.families.find((candidate) => candidate.source === source);
  assert.ok(family, `the bundle carries no ${source} family`);
  return family;
}

// ══ 1. COLLECTORS ══════════════════════════════════════════════════════════════════════════

test("1a real carriers are collected per family with exact counts, states and authority", () => {
  const ws = makeWorkspace("collect");
  const bundle = collect(ws);

  const goal = familyOf(bundle, "goal");
  assert.equal(goal.state, "evaluated-nonzero");
  assert.equal(goal.recordCount, 3, "GOAL-900 + AC-9001 + AC-9002");
  assert.equal(goal.authority, "collector");
  const criteria = goal.items.filter((item) => item.recordKind === "criterion");
  assert.deepEqual(criteria.map((item) => item.factId), ["AC-9001", "AC-9002"]);
  assert.equal(criteria[0].parentGoal, "GOAL-900");
  const ac9001Tasks = criteria[0].taskLinks.map((link) => link.taskId).sort();
  assert.deepEqual(ac9001Tasks, ["gap-facts-a", "gap-facts-b"], "the task↔AC link comes from the frozen rows' goal_ac");

  const commit = familyOf(bundle, "commit");
  assert.equal(commit.state, "evaluated-nonzero");
  assert.equal(commit.recordCount, 3, "three real commits");
  const linked = commit.items.filter((item) => item.linkState === "linked");
  assert.ok(linked.length >= 2, `expected message-linked commits, saw ${JSON.stringify(commit.items.map((item) => [item.subject, item.links]))}`);
  const trailer = linked.find((item) => item.subject.startsWith("feat:"));
  assert.ok(trailer, "the Task: trailer commit is collected");
  assert.equal(trailer.sha, ws.commits.first);
  assert.deepEqual(trailer.parents, [], "the root commit's parent list is READ as empty, not invented");
  assert.equal(trailer.links[0].basis, "structured-trailer");
  assert.equal(trailer.links[0].verifiedImplementation, false, "a message mention is ⛔ never a verified implementation");
  const pathLinked = linked.find((item) => item.subject.startsWith("docs:"));
  assert.equal(pathLinked.links[0].basis, "explicit-path");

  const event = familyOf(bundle, "event");
  assert.equal(event.state, "evaluated-nonzero");
  assert.equal(event.recordCount, 3, "three gate events for the SELECTED tasks; the unselected one is not collected");
  assert.equal(event.items.every((item) => item.carrier === "gate-events"), true);
  assert.equal(event.items.every((item) => item.association.taskIds.every((taskId) => ws.tasks.some((task) => task.id === taskId))), true);
  assert.deepEqual(event.items.filter((item) => item.verdict === "fail").map((item) => item.association.targetId), ["gap-facts-a"]);
  // the family names BOTH carriers it reads, each with its own state (the fixture writes no lifecycle)
  assert.deepEqual(event.carriers.map((carrier) => [carrier.carrier, carrier.state]), [["gate-events", "ok"], ["task-status-events", "absent"]]);

  const attempt = familyOf(bundle, "attempt");
  assert.equal(attempt.state, "evaluated-nonzero");
  assert.equal(attempt.recordCount, 3);

  const sessionRef = familyOf(bundle, "session-ref");
  assert.equal(sessionRef.state, "evaluated-nonzero");
  assert.equal(sessionRef.recordCount, 2, "two attempts carry a session; the running one does not");
  for (const ref of sessionRef.items) {
    assert.match(ref.opaqueRef, /^[0-9a-f]{32}$/, "the ref is a DIGEST, never the session id");
    const serialized = JSON.stringify(ref);
    assert.equal(serialized.includes("aaaaaaa"), false, "no raw session id leaks into the fact");
    assert.equal(serialized.includes("bbbbbbb"), false, "no raw session id leaks into the fact");
  }

  assert.equal(F.verifyDomainFacts(bundle).state, "ok", "the bundle re-derives");
  assert.equal(bundle.factsHash.length, 64);
});

test("1b the collectors' own evidence spans re-derive from the frozen raw bytes", () => {
  const ws = makeWorkspace("spans");
  const bundle = collect(ws);
  const digests = new Set();
  for (const family of bundle.families) {
    for (const item of family.items) {
      assert.equal(crypto.createHash("sha256").update(item.raw, "utf8").digest("hex"), item.rawHash, `${family.source}:${item.factId} rawHash does not hash its raw bytes`);
      digests.add(item.factId);
    }
  }
  assert.ok(digests.size >= 10, `expected the five families to contribute identities, saw ${digests.size}`);
});

// ══ 2. PAGES-NOT-CORPUS ════════════════════════════════════════════════════════════════════

test("2a a page size is never the corpus size: cursors chain and recordCount is the total", () => {
  const ws = makeWorkspace("pages");
  const bundle = collect(ws, { pageSize: 2 });
  const goal = familyOf(bundle, "goal");
  assert.equal(goal.recordCount, 3);
  assert.deepEqual(goal.pages.map((page) => page.count), [2, 1], "two pages, the tail smaller");
  assert.equal(goal.pages[0].hasMore, true);
  assert.equal(goal.pages[1].hasMore, false);
  assert.equal(goal.pages[0].cursor, null);
  assert.equal(goal.pages[1].cursor, goal.pages[0].nextCursor, "the next page starts at the cursor the previous one published");
  assert.equal(goal.pages[1].nextCursor, null);
  assert.equal(goal.pages[goal.pages.length - 1].hasMore, false, "the last page says the enumeration ended");
  assert.equal(goal.hasMore, false, "and the reading carried the whole carrier — nothing is beyond the window");
  assert.equal(goal.items.length, goal.pages.reduce((sum, page) => sum + page.count, 0));
  assert.equal(goal.window.complete, true, "the read covered the whole carrier");
});

test("2b a bounded commit read says so: truncated, omitted counted, window NOT complete", () => {
  const ws = makeWorkspace("bounded");
  const bundle = collect(ws, { commitLimit: 1 });
  const commit = familyOf(bundle, "commit");
  assert.equal(commit.state, "truncated");
  assert.equal(commit.recordCount, 1, "the record(s) it KEPT");
  assert.ok(commit.omitted > 0, "what was not read is counted");
  assert.equal(commit.window.complete, false);
  assert.equal(commit.diagnostics.some((line) => line.startsWith("read-bounded:")), true);
});

// ══ 3. TIMES-SEPARATED ═════════════════════════════════════════════════════════════════════

test("3a dispatch / process-exit / fan-in instants are preserved and ended_at says what it means", () => {
  const ws = makeWorkspace("times");
  const bundle = collect(ws);
  const landed = familyOf(bundle, "attempt").items.find((item) => item.process.finalState === "completed");
  assert.ok(landed);
  assert.equal(landed.times.dispatchedAt, "2026-12-30T08:00:00.000Z");
  assert.equal(landed.times.processExitedAt, "2026-12-30T08:10:00.000Z");
  assert.equal(landed.times.fanInEndedAt, "2026-12-30T08:12:00.000Z");
  assert.equal(landed.times.suiteStartedAt, "2026-12-30T08:10:30.000Z");
  assert.equal(landed.times.suiteEndedAt, "2026-12-30T08:11:30.000Z");
  assert.equal(landed.times.endedAt, "2026-12-30T08:10:00.000Z");
  assert.equal(landed.endedAtBasis, "process-exit", "the record states its exit instant and ended_at agrees");
  assert.deepEqual(landed.intervals.process, { start: "2026-12-30T08:00:00.000Z", end: "2026-12-30T08:10:00.000Z", openStart: false, openEnded: false });
  assert.deepEqual(landed.intervals.fanIn, { start: "2026-12-30T08:11:00.000Z", end: "2026-12-30T08:12:00.000Z", openStart: false, openEnded: false });

  const running = familyOf(bundle, "attempt").items.find((item) => item.process.finalState === null);
  assert.ok(running, "the running attempt is collected");
  assert.equal(running.times.processExitedAt, null);
  assert.equal(running.times.endedAt, null);
  assert.equal(running.endedAtBasis, "unknown");
  assert.equal(running.intervals.process.end, null);
  assert.equal(running.intervals.process.openEnded, true, "a running interval stays OPEN — ⛔ no invented completion");
  assert.equal(running.observedThrough, OBSERVED_THROUGH, "it is read against the observation cutoff instead");

  // The OBSERVED-ended shape: a record whose `ended_at` is the driver's WRITE time is not a process
  // exit, and the fact says so rather than closing the attempt at the write instant.
  const written = familyOf(bundle, "attempt").items.find((item) => item.process.finalState === "exited-not-landed");
  assert.ok(written);
  assert.equal(written.times.endedAt, "2026-12-30T08:40:00.000Z");
  assert.equal(written.times.processExitedAt, "2026-12-30T08:39:00.000Z");
  assert.notEqual(written.times.endedAt, written.times.processExitedAt);
});

test("3b process, fan-in, task and goal readings never collapse (adversarial combinations)", () => {
  const ws = makeWorkspace("separation");
  // Adversarial: a task that reads DONE under an attempt whose process did not land, and whose goal
  // criterion is NOT achieved.
  const bundle = collect(ws, {
    readers: {
      readAttempts: () => ({
        status: "ok",
        reason: null,
        carrier: ".quay/worker-outcome.jsonl",
        totalLines: 1,
        malformedLines: 0,
        window: { fromByte: 0, toByte: 100, since: null, truncated: false, bytesRead: 100 },
        attempts: [{
          ts: "2026-12-30T09:00:00.000Z", task: "gap-facts-b", selector_reason: "x", exit_code: 97, signal: null,
          wall_clock_ms: 1000, final_state: "exited-not-landed", failure_reason: "boom", started_at: "2026-12-30T08:59:00.000Z",
          ended_at: "2026-12-30T09:00:00.000Z", worker_pid: 9, run_id: "wk-prod-anchor", in_flight_count: 1, timed_out: false,
          session_id: null, mechanical_fan_in: { outcome: "landed", step: null, reason: null, landedSha: "deadbee" },
        }],
      }),
    },
  });
  const attempt = familyOf(bundle, "attempt").items[0];
  assert.equal(attempt.process.finalState, "exited-not-landed", "the PROCESS reading");
  assert.equal(attempt.process.exitCode, 97);
  assert.equal(attempt.fanIn.outcome, "landed", "the FAN-IN reading is its own — it did not inherit the process state");
  assert.equal(attempt.fanIn.landedSha, "deadbee");

  // …and the TASK's own frozen status and the GOAL's own status are read elsewhere, untouched:
  const goal = familyOf(bundle, "goal");
  assert.equal(goal.items.find((item) => item.factId === "AC-9002").status, "active");
  const taskB = ws.tasks.find((task) => task.id === "gap-facts-b");
  assert.equal(taskB.status, "done", "the task reads done while its attempt did not land and its goal is not achieved");
  const serialized = JSON.stringify(attempt);
  assert.equal(serialized.includes(taskB.status), false, "the attempt fact carries NO task status");
});

// ══ 4. ATTEMPT-IDENTITY ════════════════════════════════════════════════════════════════════

test("4a repeated wk-prod-anchor run ids stay distinct attempts, and a reread is stable", () => {
  const ws = makeWorkspace("identity");
  const first = collect(ws);
  const attempts = familyOf(first, "attempt").items;
  assert.equal(attempts.length, 3);
  assert.deepEqual([...new Set(attempts.map((item) => item.runId))], ["wk-prod-anchor"], "one reused run id");
  assert.equal(new Set(attempts.map((item) => item.factId)).size, 3, "three distinct identities");
  for (const item of attempts) assert.match(item.factId, /^gap-facts-[abc]#\d+-[0-9a-f]{12}$/);

  const second = collect(ws);
  assert.deepEqual(
    familyOf(second, "attempt").items.map((item) => item.factId),
    attempts.map((item) => item.factId),
    "a reread of unchanged rows yields the SAME identities",
  );
  assert.equal(second.factsHash, first.factsHash, "and the same bundle address");
});

test("4b a duplicated identity is refused by name, not merged", () => {
  const ws = makeWorkspace("duplicate");
  const bundle = collect(ws);
  const attempt = familyOf(bundle, "attempt");
  const clone = JSON.parse(JSON.stringify(attempt.items[0]));
  attempt.items.push(clone);
  attempt.recordCount = attempt.items.length;
  const verdict = F.verifyDomainFacts(bundle);
  assert.equal(verdict.state, "invalid");
  assert.equal(verdict.issues.some((issue) => issue.code === "facts-duplicate-identity"), true, JSON.stringify(verdict.issues));
});

// ══ 5. STATES-EXPLICIT ═════════════════════════════════════════════════════════════════════

test("5a read-failure, rotation, unsupported and unimported are each NAMED and never evaluated-zero", () => {
  const ws = makeWorkspace("states");

  const readFailed = collect(ws, { readers: { listGoals: () => ({ status: "read-failed", items: [], malformed: [], reason: "permission denied" }) } });
  const goal = familyOf(readFailed, "goal");
  assert.equal(goal.state, "read-failed");
  assert.equal(goal.recordCount, null);
  assert.equal(goal.items.length, 0);
  assert.ok(goal.diagnostics.some((line) => line.includes("permission denied")));

  // A carrier that moved under the read keeps what it read and DISCLOSES the rotation — it does not
  // become an empty `rotation` state (that would delete the very records that prove the read ran).
  const rotated = collect(ws, {
    readers: {
      scanGateEvents: () => ({ status: "ok", events: [{ id: "9", itemId: "gap-facts-a", gate: "acceptance", actor: "t", verdict: "fail", timestamp: "2026-12-30T09:00:00.000Z", reason: "moved" }], lines: 4, malformedLines: 0, bytes: 100, reason: null, rotation: "vanished" }),
    },
  });
  const rotatedEvent = familyOf(rotated, "event");
  assert.equal(rotatedEvent.state, "evaluated-nonzero", "the records read ARE retained");
  assert.equal(rotatedEvent.window.rotation, "vanished", "and the rotation is its OWN reading");
  assert.equal(rotatedEvent.window.complete, false, "a rotated carrier is ⛔ never a complete window");
  assert.equal(rotatedEvent.diagnostics.some((line) => line.startsWith("rotation:")), true, "the rotation is named, not implied");
  assert.equal(F.verifyDomainFacts(rotated).state, "ok", "the bundle still re-derives");

  const unreadableAttempts = collect(ws, { readers: { readAttempts: () => ({ status: "carrier-unreadable", reason: "EACCES", carrier: ".quay/worker-outcome.jsonl", totalLines: 0, malformedLines: 0, attempts: [], window: { fromByte: 0, toByte: 0, since: null, truncated: false, bytesRead: 0 } }) } });
  assert.equal(familyOf(unreadableAttempts, "attempt").state, "read-failed");

  // A carried-but-uncollected family is `unimported` in the coverage rows — with NO count.
  const bundle = collect(ws);
  const partial = { ...bundle, families: bundle.families.filter((family) => family.source !== "commit") };
  const rows = F.factCoverageRows(partial);
  const commitRow = rows.find((row) => row.source === "commit");
  assert.equal(commitRow.state, "unimported");
  assert.equal(commitRow.recordCount, null);
  assert.ok(commitRow.diagnostics.length > 0, "an unimported row names WHY");

  // Every UNEVALUATED state carries NO count anywhere in the bundle.
  for (const family of partial.families) {
    if (family.recordCount === null) assert.equal(family.items.length, 0);
  }
});

test("5b the snapshot's coverage rows are the COLLECTED readings, not an advertisement", () => {
  const ws = makeWorkspace("coverage");
  const bundle = collect(ws);
  const frozen = SNAP.freezeDomainHistorySnapshot({
    root: ws.root, provider: "native", tasks: ws.tasks, malformed: [], carrier: null,
    request: { ...SNAP.DEFAULT_SNAPSHOT_REQUEST }, tasksDir: null, now: CLOCK, facts: bundle,
  });
  assert.equal(frozen.ok, true, JSON.stringify(frozen));
  const rows = frozen.snapshot.manifest.sources.filter((row) => row.source !== "task");
  assert.deepEqual(rows.map((row) => row.source), ["goal", "commit", "event", "attempt", "session-ref"]);
  for (const row of rows) {
    const family = familyOf(bundle, row.source);
    assert.equal(row.state, family.state, `${row.source} state`);
    assert.equal(row.recordCount, family.recordCount, `${row.source} count`);
  }
});

// ══ 6. FROZEN ══════════════════════════════════════════════════════════════════════════════

test("6a a live carrier change after the freeze cannot move the frozen facts", () => {
  const ws = makeWorkspace("frozen");
  const bundle = collect(ws);
  const frozen = SNAP.freezeDomainHistorySnapshot({
    root: ws.root, provider: "native", tasks: ws.tasks, malformed: [], carrier: null,
    request: { ...SNAP.DEFAULT_SNAPSHOT_REQUEST }, tasksDir: null, now: CLOCK, facts: bundle,
  });
  assert.equal(frozen.ok, true, JSON.stringify(frozen));
  const before = JSON.stringify(frozen.snapshot.facts);

  // The live carriers move: a new commit, a new gate event, a rewritten goal status.
  fs.appendFileSync(path.join(ws.root, ".quay", "gate-events.jsonl"), JSON.stringify({
    id: "55555555-5555-4555-8555-555555555555", item_id: "gap-facts-a", pipeline_id: "gap-facts-a",
    gate: "acceptance", actor: "test", verdict: "pass", timestamp: "2026-12-30T13:00:00.000Z", payload: {},
  }) + "\n");
  spawnSync("git", ["-C", ws.root, "commit", "-q", "--allow-empty", "-m", "feat: later"], { encoding: "utf8" });
  const stale = fs.readFileSync(path.join(ws.root, "goals", "AC-9002.md"), "utf8").replace("status: active", "status: achieved");
  fs.writeFileSync(path.join(ws.root, "goals", "AC-9002.md"), stale);

  assert.equal(JSON.stringify(frozen.snapshot.facts), before, "the frozen bundle is unchanged by the live carriers");
  assert.equal(SNAP.verifyDomainHistorySnapshot(frozen.snapshot).state, "ok", "and it still re-derives");

  // A FRESH collection is a DIFFERENT reading — the two are distinguishable by address.
  const after = collect(ws);
  assert.notEqual(after.factsHash, bundle.factsHash, "a changed live source is a different bundle");
});

test("6b a tampered bundle is refused by the collector's verifier and by the freeze", () => {
  const ws = makeWorkspace("tamper");
  const bundle = collect(ws);
  const tampered = JSON.parse(JSON.stringify(bundle));
  const event = tampered.families.find((family) => family.source === "event");
  event.items[0].raw = event.items[0].raw.replace("fail", "pass");
  const verdict = F.verifyDomainFacts(tampered);
  assert.equal(verdict.state, "invalid");
  assert.equal(verdict.issues.some((issue) => issue.code === "facts-raw-hash-mismatch"), true, JSON.stringify(verdict.issues));

  const frozen = SNAP.freezeDomainHistorySnapshot({
    root: ws.root, provider: "native", tasks: ws.tasks, malformed: [], carrier: null,
    request: { ...SNAP.DEFAULT_SNAPSHOT_REQUEST }, tasksDir: null, now: CLOCK, facts: tampered,
  });
  assert.equal(frozen.ok, false);
  assert.equal(frozen.code, "facts-invalid", "a bundle that does not re-derive never becomes a frozen source");
});

// ══ 7. MODEL-INPUT + 8. FAMILY-REMOVED (the analyzer pipeline) ════════════════════════════

function freezeWithFacts(ws, facts) {
  const frozen = SNAP.freezeDomainHistorySnapshot({
    root: ws.root, provider: "native", tasks: ws.tasks, malformed: [], carrier: null,
    request: { ...SNAP.DEFAULT_SNAPSHOT_REQUEST }, tasksDir: null, now: CLOCK, facts,
  });
  assert.equal(frozen.ok, true, JSON.stringify(frozen));
  const plan = SNAP.planFromFrozenSnapshot(frozen.snapshot, { root: ws.root, now: CLOCK });
  const bound = SNAP.bindPlanToSnapshot(frozen.snapshot, plan);
  assert.equal(bound.ok, true, JSON.stringify(bound));
  return bound.snapshot;
}

/** The captured REQUESTS the runtime would send, in plan order. */
function planAndCapture(snapshot) {
  const built = TA.createTaskDomainAnalyzer({ snapshot, responses: {}, recordedAt: "2026-12-30T12:00:00.000Z" });
  assert.equal(built.ok, true, JSON.stringify(built));
  const adapter = built.value;
  const frozen = adapter.buildFrozenInput(S.domainSnapshotFrozenSource(snapshot));
  assert.equal(frozen.ok, true, JSON.stringify(frozen));
  const plan = adapter.plan(frozen.value);
  assert.equal(plan.ok, true, JSON.stringify(plan));
  const context = { answers: new Map() };
  const requests = [];
  for (const shard of plan.value.shards) {
    const request = adapter.requestFor(shard, frozen.value, context);
    requests.push(request);
    // The reduce's prompt prints the answers already executed; record an empty shell per unit so the
    // prompt shape matches what the runtime would hand it.
    if (shard.kind === "map") context.answers.set(shard.shardId, { unitId: TP.unitIdOfShard(shard.shardId), tasks: [], relations: [] });
  }
  return { adapter, frozen: frozen.value, plan: plan.value, requests };
}

function digestOfPrompt(prompt) {
  const header = JSON.parse(prompt.slice(0, prompt.indexOf("\n\n")));
  return header.corpusDigest;
}

/** Record the replies a replay needs, BOUND to the prompts the adapter itself builds — the reduce's
 *  digest covers the MAP answers, so the two are recorded in execution order (map first, then the
 *  global pass over the decoded map payloads). Returns the replay store AND the texts by shard. */
function recordReplies(snapshot, adapter, frozen, plan) {
  const corpus = TP.buildTaskCorpus(snapshot, { basis: "observed", precision: "second", at: snapshot.frozenAt, interval: null });
  const first = corpus.tasks[0];
  const section = first.sections.find((entry) => entry.state === "present" && entry.excerptHash !== null) ?? first.sections[0];
  const themeKey = "t01-facts-cohort";
  const label = first.labels[0];
  const responses = {};
  const texts = new Map();
  const answers = new Map();
  const context = { answers };
  const unitReply = (shard, request) => {
    const header = JSON.parse(request.prompt.slice(0, request.prompt.indexOf("\n\n")));
    return {
      schema: TP.TASK_UNIT_ANSWER_SCHEMA,
      shardId: shard.shardId,
      unitId: header.unitId,
      corpusDigest: header.corpusDigest,
      tasks: header.unitTaskIds.map((taskId) => ({
        taskId,
        themeKeys: [themeKey],
        claimedStatus: (corpus.byId.get(taskId) ?? { status: null }).status,
        development: null,
        openItems: [],
      })),
      relations: [],
    };
  };
  const synthesisReply = (shard, request) => {
    const header = JSON.parse(request.prompt.slice(0, request.prompt.indexOf("\n\n")));
    return {
      schema: TP.TASK_SYNTHESIS_ANSWER_SCHEMA,
      shardId: shard.shardId,
      corpusDigest: header.corpusDigest,
      themes: [{
        key: themeKey,
        title: "The facts cohort",
        summary: "Tasks read against one frozen factual material.",
        labels: [label],
        members: header.tasks.map((task) => {
          const frozenTask = corpus.byId.get(task.taskId);
          return { taskId: task.taskId, labels: [frozenTask.labels.includes(label) ? label : frozenTask.labels[0]] };
        }),
        basis: { kind: "label", value: label },
        evidence: [{ taskId: first.taskId, section: section.heading, excerptHash: section.excerptHash }],
      }],
      relations: [],
    };
  };
  for (const shard of plan.shards.filter((entry) => entry.kind === "map")) {
    const request = adapter.requestFor(shard, frozen, context);
    const reply = unitReply(shard, request);
    const text = JSON.stringify(reply);
    responses[request.id] = text;
    texts.set(shard.shardId, text);
    const decoded = adapter.decode(shard, frozen, text, context);
    assert.equal(decoded.ok, true, `recording unit ${shard.shardId}: ${JSON.stringify(decoded)}`);
    answers.set(shard.shardId, decoded.value.payload);
  }
  for (const shard of plan.shards.filter((entry) => entry.kind === "reduce")) {
    const request = adapter.requestFor(shard, frozen, context);
    const text = JSON.stringify(synthesisReply(shard, request));
    responses[request.id] = text;
    texts.set(shard.shardId, text);
    const decoded = adapter.decode(shard, frozen, text, context);
    assert.equal(decoded.ok, true, `recording synthesis: ${JSON.stringify(decoded)}`);
    answers.set(shard.shardId, decoded.value.payload);
  }
  return { responses, texts, answers };
}

test("7a the captured analyzer requests carry every collected family", () => {
  const ws = makeWorkspace("requests");
  const snapshot = freezeWithFacts(ws, collect(ws));
  const captured = planAndCapture(snapshot);
  const bundle = snapshot.facts;
  assert.ok(bundle, "the snapshot carries the frozen bundle");

  for (const request of captured.requests) {
    for (const source of ["goal", "commit", "event", "attempt", "session-ref"]) {
      assert.equal(request.prompt.includes(`"source": "${source}"`), true, `${request.shardId} does not print the ${source} family`);
    }
    const header = JSON.parse(request.prompt.slice(0, request.prompt.indexOf("\n\n")));
    assert.equal(header.facts.factsHash, bundle.factsHash, `${request.shardId} is bound to the frozen bundle`);
    // The unit pass prints the facts that name ITS tasks; the global pass prints all of them.
    if (request.shardKind === "map") {
      const unitFacts = header.facts.families.flatMap((family) => family.facts);
      assert.ok(unitFacts.length > 0, "the unit pass printed the facts linked to its tasks");
      for (const fact of unitFacts) assert.ok(fact.taskIds.length > 0, "a unit-printed fact names a task of the unit");
    } else {
      const printed = header.facts.families.flatMap((family) => family.facts);
      assert.equal(printed.length, bundle.families.reduce((sum, family) => sum + family.items.length, 0), "the global pass prints every fact");
    }
  }

  // Removing a family from the model-input path MOVES the accepted plan's address.
  const fewer = JSON.parse(JSON.stringify(bundle));
  fewer.families = fewer.families.filter((family) => family.source !== "commit");
  fewer.factsHash = F.computeFactsHash(fewer);
  const reducedSnapshot = freezeWithFacts({ ...ws, tasks: ws.tasks }, fewer);
  const reduced = planAndCapture(reducedSnapshot);
  assert.notEqual(reduced.frozen.inputHash, captured.frozen.inputHash, "a family dropped from the input is a DIFFERENT input address");
});

test("7b the replay output CITES the frozen facts, and its spans re-derive", async () => {
  const ws = makeWorkspace("citations");
  const facts = collect(ws);
  const snapshot = freezeWithFacts(ws, facts);
  const captured = planAndCapture(snapshot);
  const built = TA.createTaskDomainAnalyzer({ snapshot, responses: {}, recordedAt: "2026-12-30T12:00:00.000Z" });
  assert.equal(built.ok, true, JSON.stringify(built));
  const adapter = built.value;
  const frozen = adapter.buildFrozenInput(S.domainSnapshotFrozenSource(snapshot));
  const { responses } = recordReplies(snapshot, adapter, frozen.value, captured.plan);
  const rebuilt = TA.createTaskDomainAnalyzer({ snapshot, responses, recordedAt: "2026-12-30T12:00:00.000Z" });
  const replay = rebuilt.value;

  // Drive the shipping execution order: decode every shard, then reduce.
  const answers = new Map();
  const context = { answers };
  for (const shard of captured.plan.shards.filter((entry) => entry.kind === "map")) {
    const answer = await replay.call(replay.requestFor(shard, frozen.value, context));
    const decoded = replay.decode(shard, frozen.value, answer.text, context);
    assert.equal(decoded.ok, true, `unit ${shard.shardId} did not decode: ${JSON.stringify(decoded)}`);
    answers.set(shard.shardId, decoded.value.payload);
  }
  for (const shard of captured.plan.shards.filter((entry) => entry.kind === "reduce")) {
    const answer = await replay.call(replay.requestFor(shard, frozen.value, context));
    const decoded = replay.decode(shard, frozen.value, answer.text, context);
    assert.equal(decoded.ok, true, `synthesis did not decode: ${JSON.stringify(decoded)}`);
    answers.set(shard.shardId, decoded.value.payload);
  }
  const assembled = replay.assemble(frozen.value, captured.plan, answers);
  assert.equal(assembled.ok, true, JSON.stringify(assembled));
  const stamped = replay.stamp(assembled.value, {
    workspaceScope: snapshot.manifest.workspaceScope,
    analysisId: "analysis:facts",
    runId: "run-facts",
    sourceHash: snapshot.manifestHash,
    observedThrough: snapshot.frozenAt,
    generatedAt: "2026-12-30T12:00:01.000Z",
    modelCalls: 0,
  });
  assert.equal(stamped.ok, true, JSON.stringify(stamped));
  const document = stamped.value.report;
  assert.equal(C.validateDomainReport(document).ok, true, JSON.stringify(C.validateDomainReport(document).issues?.slice(0, 3)));

  // ── the citations are the FACTS ─────────────────────────────────────────────────────────
  const factSources = new Map();
  for (const family of facts.families) for (const item of family.items) factSources.set(`${family.source}:${item.factId}`, item);
  const cited = [];
  for (const name of ["relations", "openItems", "developments", "themes", "taskSemantics"]) {
    for (const item of document[name].items) for (const ref of item.evidence ?? []) cited.push(ref);
  }
  const factCitations = cited.filter((ref) => ref.locator.source !== "task");
  assert.ok(factCitations.length > 0, "no evidence reference names a fact family");
  assert.deepEqual(
    [...new Set(factCitations.map((ref) => ref.locator.source))].sort(),
    ["attempt", "commit", "event", "goal", "session-ref"],
    "the report cites every collected family, including the opaque session reference",
  );
  for (const ref of factCitations) {
    const fact = factSources.get(`${ref.locator.source}:${ref.locator.ref}`);
    assert.ok(fact, `the citation ${ref.locator.source}:${ref.locator.ref} names no frozen fact`);
    for (const span of ref.spans) {
      assert.equal(crypto.createHash("sha256").update(span.excerpt, "utf8").digest("hex"), span.excerptHash, "an excerpt must hash to its own excerptHash");
      assert.equal(span.excerptHash, fact.rawHash, "the cited span IS the fact's frozen bytes");
      assert.equal(span.excerpt, fact.raw);
    }
    assert.equal(ref.locator.workspaceScope, document.identity.workspaceScope, "the locator is scoped to the report");
  }

  // A session reference is cited where it belongs (on the attempt whose record carried one).
  const attemptOpen = document.openItems.items.filter((item) => item.kind === "worker-attempt-not-landed");
  assert.ok(attemptOpen.length >= 1, "the failed attempt is an open item");
  assert.equal(attemptOpen.some((item) => item.evidence.some((ref) => ref.locator.source === "session-ref")), true, "a session-ref fact is cited on its attempt");

  // …and the goal/task separation reaches the document: gap-facts-b is done while AC-9002 is open.
  const openGoal = document.openItems.items.find((item) => item.openItemId === "open:fact:goal:AC-9002");
  assert.ok(openGoal, "the unachieved criterion is an open item");
  assert.equal(document.openItems.items.some((item) => item.openItemId === "open:fact:goal:AC-9001"), false, "an achieved criterion is not an open item");
  assert.equal(document.openItems.items.some((item) => item.openItemId === "open:mechanical:gap-facts-b"), false, "gap-facts-b reads done");

  // ── coverage: the report states each family's OWN reading ───────────────────────────────
  const coverage = document.coverage.filter((row) => row.source !== "task");
  for (const row of coverage) assert.equal(row.state, familyOf(facts, row.source).state);
});

test("7c the SAME facts flow through the shared report runtime and the artifact re-derives from disk", async () => {
  const ws = makeWorkspace("runtime");
  const snapshot = freezeWithFacts(ws, collect(ws));
  const captured = planAndCapture(snapshot);
  const recorder = TA.createTaskDomainAnalyzer({ snapshot, responses: {}, recordedAt: "2026-12-30T12:00:00.000Z" });
  assert.equal(recorder.ok, true);
  const recorderFrozen = recorder.value.buildFrozenInput(S.domainSnapshotFrozenSource(snapshot));
  const { responses } = recordReplies(snapshot, recorder.value, recorderFrozen.value, captured.plan);
  const analyzer = TA.createTaskDomainAnalyzer({ snapshot, responses, recordedAt: "2026-12-30T12:00:00.000Z" });
  assert.equal(analyzer.ok, true);
  const registry = A.createAnalyzerAdapterRegistry();
  assert.equal(A.registerAnalyzerAdapter(registry, analyzer.value).ok, true);

  const prepared = S.prepareReportRun({
    root: ws.root,
    tasks: ws.tasks,
    provider: "native",
    namespace: {
      servedModel: "unassigned",
      promptSchema: "quay-extraction-prompt/v1",
      extractionContract: "quay-extraction-contract/v1",
      canonicalizationVersion: "quay-canonicalization/v1",
      scope: ws.scope,
    },
    analyzerKind: "domain-history",
    analyzerAdapters: registry,
    domainHandoff: {
      snapshot,
      plan: captured.plan,
      reference: { ref: snapshot.manifest.authority?.ref ?? null, refSha: snapshot.manifest.authority?.refSha ?? null },
      protection: S.domainSnapshotProtection(snapshot),
    },
  });
  const result = await S.executeReportRun({ root: ws.root, runId: prepared.runId, analyzerAdapters: registry });
  assert.equal(result.run.phase, "succeeded", String(result.error));
  assert.equal(result.run.progress.modelCalls, 0, "a replay costs no model call");
  const artifact = RRS.readAnalyzerArtifact(ws.root, prepared.runId, A.validateDomainArtifact);
  assert.equal(artifact.state, "ok");
  assert.equal(C.validateDomainReport(artifact.document).ok, true);
  const manifest = RM.readRun(ws.root, prepared.runId).run;
  assert.equal(manifest.analyzer.frozenInput.inputHash, captured.frozen.inputHash, "the runtime accepted the facts-bearing input");
  const factRows = manifest.analyzer.frozenInput.rows.filter((row) => row.source.startsWith("fact:"));
  assert.deepEqual(factRows.map((row) => row.source).sort(), ["fact:attempt", "fact:commit", "fact:event", "fact:goal", "fact:session-ref"]);
  assert.equal(artifact.document.openItems.state, "evaluated-nonzero");
});

test("8 a removed family breaks the recording AND a fabricated coverage claim is refused by name", () => {
  const ws = makeWorkspace("removed");
  const full = collect(ws);
  const fullSnapshot = freezeWithFacts(ws, full);
  const fullCapture = planAndCapture(fullSnapshot);
  const recorder = TA.createTaskDomainAnalyzer({ snapshot: fullSnapshot, responses: {}, recordedAt: "2026-12-30T12:00:00.000Z" });
  assert.equal(recorder.ok, true);
  const recorderFrozen = recorder.value.buildFrozenInput(S.domainSnapshotFrozenSource(fullSnapshot));
  const { responses, texts } = recordReplies(fullSnapshot, recorder.value, recorderFrozen.value, fullCapture.plan);

  // 1. The SAME recorded reply against a corpus WITHOUT the commit family: the digest moved, so the
  //    reply is a recording of OTHER material (`answer-corpus-drift`) — never silently accepted.
  const fewer = JSON.parse(JSON.stringify(full));
  fewer.families = fewer.families.filter((family) => family.source !== "commit");
  fewer.factsHash = F.computeFactsHash(fewer);
  const reducedSnapshot = freezeWithFacts({ ...ws, tasks: ws.tasks }, fewer);
  const reduced = TA.createTaskDomainAnalyzer({ snapshot: reducedSnapshot, responses, recordedAt: "2026-12-30T12:00:00.000Z" });
  assert.equal(reduced.ok, true);
  const reducedCaptured = planAndCapture(reducedSnapshot);
  const reducedFrozen = reduced.value.buildFrozenInput(S.domainSnapshotFrozenSource(reducedSnapshot));
  const unitShard = reducedCaptured.plan.shards.find((shard) => shard.kind === "map");
  const recordedUnitText = texts.get(unitShard.shardId);
  assert.equal(typeof recordedUnitText, "string", "the full run recorded this unit shard");
  const drift = reduced.value.decode(unitShard, reducedFrozen.value, recordedUnitText, { answers: new Map() });
  assert.equal(drift.ok, false);
  assert.equal(drift.code, "answer-corpus-drift", JSON.stringify(drift));

  // 2. A claim that the (dropped) commit family was evaluated is refused BY NAME.
  const synthesisShard = reducedCaptured.plan.shards.find((shard) => shard.kind === "reduce");
  const synthesisPromptDigest = digestOfPrompt(
    reduced.value.promptFor(synthesisShard, reducedFrozen.value, { answers: new Map() }),
  );
  const fabricated = JSON.stringify({
    schema: TP.TASK_SYNTHESIS_ANSWER_SCHEMA,
    shardId: synthesisShard.shardId,
    corpusDigest: synthesisPromptDigest,
    coverage: [{ source: "commit", state: "evaluated-zero", recordCount: 0 }],
    themes: [],
    relations: [],
  });
  const refusal = reduced.value.decode(synthesisShard, reducedFrozen.value, fabricated, { answers: new Map() });
  assert.equal(refusal.ok, false);
  assert.equal(refusal.code, "answer-fabricated-coverage", JSON.stringify(refusal));
});

// ══ 9. ANTI-ROLLBACK ═══════════════════════════════════════════════════════════════════════

test("9a legacy worker-outcome rows parse to their legacy values (the new keys read null)", () => {
  const legacy = JSON.stringify({
    ts: "2026-09-01T00:00:00.000Z", task: "gap-legacy", selector_reason: "old", exit_code: 0, signal: null,
    wall_clock_ms: 1000, final_state: "completed", failure_reason: null,
    started_at: "2026-08-31T23:59:00.000Z", ended_at: "2026-09-01T00:00:00.000Z", worker_pid: 7,
    run_id: "wk-prod-anchor", in_flight_count: 1, timed_out: false, session_id: null,
    mechanical_fan_in: { outcome: "landed", step: null, reason: null, landedSecs: 1 },
  });
  const record = OBS.parseWorkerOutcomeRecordLine(legacy);
  assert.equal(record.task, "gap-legacy");
  assert.equal(record.final_state, "completed");
  assert.equal(record.ended_at, "2026-09-01T00:00:00.000Z");
  assert.equal(record.mechanical_fan_in.outcome, "landed");
  assert.equal(record.dispatched_at, null, "a legacy row states no dispatch instant — ⛔ never fabricated");
  assert.equal(record.worker_exited_at, null);
  assert.equal(record.fanin_ended_at, null);
  assert.equal(record.suite_started_at, null);
  // The pre-existing keys keep their exact meaning.
  assert.deepEqual(
    Object.keys(record).filter((key) => !["dispatched_at", "worker_exited_at", "fanin_ended_at", "lock_acquired_at", "suite_started_at", "suite_ended_at"].includes(key)).sort(),
    ["ended_at", "exit_code", "failure_reason", "final_state", "in_flight_count", "mechanical_fan_in", "run_id", "selector_reason", "session_id", "signal", "started_at", "task", "timed_out", "ts", "wall_clock_ms", "worker_pid"],
  );
});

test("9b a no-facts snapshot is the pre-AC-1105 shape: no facts key, same address rules, task-only coverage", () => {
  const ws = makeWorkspace("legacy");
  const frozen = SNAP.freezeDomainHistorySnapshot({
    root: ws.root, provider: "native", tasks: ws.tasks, malformed: [], carrier: null,
    request: { ...SNAP.DEFAULT_SNAPSHOT_REQUEST }, tasksDir: null, now: CLOCK,
  });
  assert.equal(frozen.ok, true, JSON.stringify(frozen));
  assert.equal("facts" in frozen.snapshot, false, "no bundle ⇔ no facts key");
  assert.equal("facts" in frozen.snapshot.manifest, false);
  assert.equal(SNAP.verifyDomainHistorySnapshot(frozen.snapshot).state, "ok");
  for (const row of frozen.snapshot.manifest.sources.filter((entry) => entry.source !== "task")) {
    assert.equal(row.state, "unimported", `${row.source} still reads unimported when nothing collected it`);
    assert.equal(row.recordCount, null);
  }
  // Re-freezing the SAME rows with an EMPTY carrier change is the same address (unchanged hashing).
  const again = SNAP.freezeDomainHistorySnapshot({
    root: ws.root, provider: "native", tasks: ws.tasks, malformed: [], carrier: null,
    request: { ...SNAP.DEFAULT_SNAPSHOT_REQUEST }, tasksDir: null, now: () => new Date("2026-12-31T00:00:00.000Z"),
  });
  assert.equal(again.snapshot.manifestHash, frozen.snapshot.manifestHash, "a later clock is not a changed input");
  assert.equal(again.snapshot.snapshotId, frozen.snapshot.snapshotId);
});

test("9c the claims capabilities are untouched by the facts cohort", async () => {
  const CAP = await import(mod("packages/quay/src/semantic/domain-history/capabilities.ts"));
  const REG = await import(mod("packages/quay/src/semantic/domain-history/registry.ts"));
  const probe = CAP.buildCapabilitiesDocument({});
  assert.equal(probe.ok, true, JSON.stringify(probe));
  const domain = probe.document.kinds.find((kind) => kind.kind === "domain-history");
  assert.ok(domain);
  const operations = Object.fromEntries(domain.operations.map((operation) => [operation.operation, operation.state]));
  assert.equal(operations["run-task-only"], "implemented", "the shipped task-only generator keeps its own operation");
  assert.equal(operations.run, "unsupported", "the FULL run is still refused — the facts collectors do not widen it");
  assert.equal(operations.publish, "unsupported");
  // The SHIPPING fact-source registry still carries no collectors (the capability probe keeps saying
  // `unimported`); the collectors are bound per run, so no advertisement widens on its own.
  for (const row of domain.sources) assert.equal(row.registrationId, null, `${row.source} must not be advertised as a shipped collector`);
  assert.equal(REG.shippingFactSourceRegistry().sources.size, 0);
  const claims = probe.document.kinds.find((kind) => kind.kind === "report-claims");
  assert.equal(claims.state, "implemented");
  assert.equal(claims.isDefault, true);
});

// ══ 11. ORIGINAL-SCOPE REPAIR WITNESSES (Q5-I1..I5 + the legacy projection) ════════════════
//
// Each witness below reproduces ONE counterexample the independent review recorded against the
// first Q5 implementation. They drive the SHIPPING readers and the PRODUCTION path (a real
// appendTaskStatusEvent write, a real gate-event carrier, a real fs.renameSync under a real read,
// a real torn JSONL line, the real driver-log projection) — ⛔ no source-token assertion and ⛔ no
// injected verdict.

const GATE_CARRIER = (root) => path.join(root, ".quay", "gate-events.jsonl");
const ATTEMPT_CARRIER = (root) => path.join(root, ".quay", "worker-outcome.jsonl");

test("11a (Q5-I1) a selected task's REAL todo→ready transition enters the frozen facts", async () => {
  const ws = makeWorkspace("repair-lifecycle");
  fs.rmSync(GATE_CARRIER(ws.root), { force: true }); // the ONLY event source is the lifecycle carrier
  const TSE = await import(mod("packages/quay/src/domain/task-status-events.ts"));
  const appended = TSE.appendTaskStatusEvent(ws.root, {
    taskId: "gap-facts-a",
    from: "todo",
    to: "ready",
    kind: "promote",
    actor: { kind: "probe", id: "witness" },
    at: "2026-12-30T09:00:00.000Z",
    recordedAt: "2026-12-30T09:00:00.000Z",
  });
  assert.equal(appended.ok, true, JSON.stringify(appended));
  // the SHIPPING reader is the source of truth for this carrier (⛔ the collector agrees with it, it
  // does not re-parse the file):
  assert.deepEqual(
    TSE.readTaskStatusTransitions(ws.root).transitions.map((t) => [t.taskId, t.from, t.to, t.source, t.inferred]),
    [["gap-facts-a", "todo", "ready", "task-status-events", false]],
  );
  TSE.appendTaskStatusEvent(ws.root, { taskId: "gap-not-selected", from: "todo", to: "ready", kind: "promote", actor: "witness", at: "2026-12-30T09:05:00.000Z" });

  const bundle = collect(ws);
  const event = familyOf(bundle, "event");
  assert.equal(event.state, "evaluated-nonzero");
  const lifecycle = event.items.filter((item) => item.carrier === "task-status-events");
  assert.equal(lifecycle.length, 1, "the transition of a SELECTED task is frozen; the unselected one is not");
  const fact = lifecycle[0];
  assert.equal(fact.itemId, "gap-facts-a");
  assert.deepEqual([fact.from, fact.to, fact.kind], ["todo", "ready", "promote"]);
  assert.equal(fact.at, "2026-12-30T09:00:00.000Z");
  assert.deepEqual(fact.association, { basis: "direct-task", targetId: "gap-facts-a", taskIds: ["gap-facts-a"], chain: ["gap-facts-a"] });
  assert.deepEqual([fact.recordSource, fact.inferred], ["task-status-events", false]);
  // The GATE carrier is absent and the LIFECYCLE carrier was read — two readings, one family:
  assert.deepEqual(event.carriers.map((carrier) => [carrier.carrier, carrier.state]), [["gate-events", "absent"], ["task-status-events", "ok"]]);
  assert.equal(crypto.createHash("sha256").update(fact.raw, "utf8").digest("hex"), fact.rawHash, "the lifecycle fact's bytes re-derive");
  assert.equal(F.verifyDomainFacts(bundle).state, "ok", JSON.stringify(F.verifyDomainFacts(bundle).issues?.slice(0, 3)));
  // ⛔ a recorded transition is not an acceptance and does not become a task status:
  assert.equal(JSON.stringify(fact).includes('"done"'), false);
});

test("11b (Q5-I2) a multibyte character straddling the 1 MiB read boundary is preserved", async () => {
  const GES = await import(mod("packages/quay/src/core/gate-event-store.ts"));
  const CHUNK = 1 << 20;
  /** A carrier whose selected event's reason is `验证失败` with `验` starting at exactly
   *  `CHUNK - 1 + extraPadBytes` (extra=0 ⇒ the character STRADDLES the 1 MiB boundary). */
  const buildCarrier = (extraPadBytes) => {
    const target = {
      id: "8b8b8b8b-8b8b-4b8b-8b8b-8b8b8b8b8b8b", item_id: "gap-facts-a", pipeline_id: "gap-facts-a",
      gate: "acceptance", actor: "witness", verdict: "fail", timestamp: "2026-12-30T08:30:00.000Z",
      payload: { reason: "验证失败" },
    };
    const serialized = JSON.stringify(target);
    const withinLine = Buffer.byteLength(serialized.slice(0, serialized.indexOf("验证失败")), "utf8");
    const prefixTarget = CHUNK - 1 + extraPadBytes - withinLine;
    const row = (i) => JSON.stringify({
      id: `p-${String(i).padStart(5, "0")}`, item_id: "gap-not-selected", pipeline_id: "gap-not-selected",
      gate: "acceptance", actor: "witness", verdict: "pass", timestamp: "2026-12-30T08:00:00.000Z", payload: {},
    });
    const rowBytes = Buffer.byteLength(row(0), "utf8") + 1;
    let full = Math.floor(prefixTarget / rowBytes);
    let remainder = prefixTarget - full * rowBytes;
    if (remainder !== 0 && remainder < 12) {
      full -= 1;
      remainder += rowBytes;
    }
    const lines = [];
    for (let i = 0; i < full; i++) lines.push(row(i));
    if (remainder > 0) lines.push(`{"pad":"${"x".repeat(remainder - 11)}"}`);
    const prefix = lines.length === 0 ? "" : `${lines.join("\n")}\n`;
    assert.equal(Buffer.byteLength(prefix, "utf8"), prefixTarget, "the prefix is byte-exact");
    const text = `${prefix}${serialized}\n`;
    const charOffset = Buffer.byteLength(prefix, "utf8") + withinLine;
    assert.equal(charOffset, CHUNK - 1 + extraPadBytes, "the multibyte character starts at the intended byte");
    return { text, charOffset };
  };

  for (const extra of [0, 1]) {
    const ws = makeWorkspace(`repair-utf8-${extra}`);
    const carrier = GATE_CARRIER(ws.root);
    const built = buildCarrier(extra);
    fs.writeFileSync(carrier, built.text, "utf8");
    // The SHIPPING public reader has always decoded this correctly — the collector must AGREE with it.
    const publicEvent = GES.queryGateEvents(carrier).find((event) => event.item_id === "gap-facts-a");
    assert.equal(publicEvent.payload.reason, "验证失败", `extra=${extra}: the public reader lost the character`);

    const bundle = collect(ws);
    const fact = familyOf(bundle, "event").items.find((item) => item.itemId === "gap-facts-a");
    assert.ok(fact, `extra=${extra}: the selected event was not collected`);
    assert.equal(fact.reason, "验证失败", `extra=${extra}: the collector read ${JSON.stringify(fact.reason)} (char at byte ${built.charOffset})`);
    assert.equal(fact.reason.includes("\uFFFD"), false, `extra=${extra}: U+FFFD replacement means a chunk boundary corrupted the bytes`);
    assert.equal(fact.raw.includes("验证失败"), true, "the frozen bytes carry the carrier's own text");
    assert.equal(crypto.createHash("sha256").update(fact.raw, "utf8").digest("hex"), fact.rawHash, "the citation span re-derives");
    assert.equal(F.verifyDomainFacts(bundle).state, "ok");
  }
});

test("11c (Q5-I3) an incomplete upstream attempt set cannot produce a complete session-reference set", () => {
  const ws = makeWorkspace("repair-derived");
  const attempt = (sessionId) => JSON.stringify({
    ts: "2026-12-30T08:10:00.000Z", task: "gap-facts-a", selector_reason: "only", exit_code: 0, signal: null,
    wall_clock_ms: 1000, final_state: "completed", failure_reason: null, started_at: "2026-12-30T08:09:00.000Z",
    ended_at: "2026-12-30T08:10:00.000Z", worker_pid: 1, run_id: "wk-prod-anchor", in_flight_count: 1, timed_out: false,
    session_id: sessionId, mechanical_fan_in: { outcome: "landed", step: null, reason: null, landedSha: null },
  });
  // ONE valid attempt + ONE torn line.
  fs.writeFileSync(ATTEMPT_CARRIER(ws.root), `${attempt("aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa")}\n{"task":"gap-facts-a","ts":\n`, "utf8");

  const torn = collect(ws);
  const attempts = familyOf(torn, "attempt");
  assert.equal(attempts.state, "truncated");
  assert.equal(attempts.recordCount, 1);
  const sessionRef = familyOf(torn, "session-ref");
  assert.equal(sessionRef.recordCount, 1, "the parsed VALID evidence is preserved");
  assert.equal(sessionRef.state, "truncated", "a derived family cannot be more complete than its source");
  assert.equal(sessionRef.window.complete, false, "`complete: true` here is exactly the false claim the review found");
  assert.equal(sessionRef.omitted, 1, "the unreadable upstream ROW is counted (⛔ not a count of distinct sessions)");
  assert.equal(sessionRef.diagnostics.some((line) => line.startsWith("derived-incomplete:")), true, "and it is named");
  assert.equal(F.verifyDomainFacts(torn).state, "ok", "a truncated derived reading is a valid bundle");

  // The forgery the review found: claim a COMPLETE window over the incomplete source.
  const forged = JSON.parse(JSON.stringify(torn));
  const forgedRef = forged.families.find((family) => family.source === "session-ref");
  forgedRef.state = "evaluated-nonzero";
  forgedRef.omitted = null;
  forgedRef.window = { ...forgedRef.window, complete: true, incompleteReason: null };
  forged.factsHash = F.computeFactsHash(forged);
  const verdict = F.verifyDomainFacts(forged);
  assert.equal(verdict.state, "invalid");
  assert.equal(verdict.issues.some((issue) => issue.code === "facts-derived-coverage-complete"), true, JSON.stringify(verdict.issues));

  // Repairing the torn row with an attempt carrying a DIFFERENT session exposes the extra reference.
  fs.writeFileSync(ATTEMPT_CARRIER(ws.root), `${attempt("aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa")}\n${attempt("bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb")}\n`, "utf8");
  const repaired = collect(ws);
  assert.equal(familyOf(repaired, "attempt").state, "evaluated-nonzero");
  assert.equal(familyOf(repaired, "session-ref").recordCount, 2, "the second session reference is now exposed");
  assert.equal(familyOf(repaired, "session-ref").window.complete, true);
});

test("11d (Q5-I4) a real rename UNDER a real read is rotation — and the records read are kept", () => {
  const ws = makeWorkspace("repair-rotation");
  const carrier = GATE_CARRIER(ws.root);

  // ── unchanged-carrier POSITIVE: the same read, nothing moves under it ──────────────────────
  const clean = collect(ws);
  const cleanEvent = familyOf(clean, "event");
  assert.equal(cleanEvent.window.rotation, null);
  assert.equal(cleanEvent.window.complete, true, "an unchanged carrier is a complete window");

  // ── the REAL rename, from inside the PRODUCTION scan, under a REAL read ───────────────────
  const moved = { done: false, at: null };
  let rotatedBundle;
  try {
    rotatedBundle = collect(ws, {
      readers: {
        scanGateEvents: (root) => F.scanGateEventsFile(root, {
          afterChunk: (bytesRead) => {
            if (moved.done) return;
            moved.done = true;
            moved.at = bytesRead;
            fs.renameSync(carrier, `${carrier}.rotated`); // a REAL filesystem move, under the open fd
          },
        }),
      },
    });
  } finally {
    if (fs.existsSync(`${carrier}.rotated`)) fs.renameSync(`${carrier}.rotated`, carrier);
  }
  assert.equal(moved.done, true, "the rename really ran inside the read");
  assert.equal(fs.existsSync(`${carrier}.rotated`), false, "and the carrier was restored in finally");
  const rotated = familyOf(rotatedBundle, "event");
  assert.equal(rotated.window.rotation, "vanished", "the final stat of the real path failed ⇒ rotation, ⛔ not a clean read");
  assert.equal(rotated.window.complete, false);
  assert.ok(rotated.items.length > 0, "the records that WERE read are preserved");
  assert.equal(rotated.state, "evaluated-nonzero");
  assert.equal(rotated.diagnostics.some((line) => line.startsWith("rotation:")), true, "and the rotation is named");
  assert.equal(F.verifyDomainFacts(rotatedBundle).state, "ok", "a rotated reading is still a valid frozen bundle");

  // A rotation is DISCLOSED, never blessed as complete, and never erased silently.
  const completeForgery = JSON.parse(JSON.stringify(rotatedBundle));
  const forgedWindow = completeForgery.families.find((family) => family.source === "event").window;
  forgedWindow.complete = true;
  forgedWindow.incompleteReason = null;
  completeForgery.factsHash = F.computeFactsHash(completeForgery);
  assert.equal(F.verifyDomainFacts(completeForgery).issues.some((issue) => issue.code === "facts-rotation-complete"), true);
  const silentForgery = JSON.parse(JSON.stringify(rotatedBundle));
  const silentFamily = silentForgery.families.find((family) => family.source === "event");
  silentFamily.diagnostics = silentFamily.diagnostics.filter((line) => !line.startsWith("rotation:"));
  silentForgery.factsHash = F.computeFactsHash(silentForgery);
  assert.equal(F.verifyDomainFacts(silentForgery).issues.some((issue) => issue.code === "facts-rotation-unnamed"), true);

  // ── absence BEFORE reading is `absent`, ⛔ not rotation ────────────────────────────────────
  // A carrier that is renamed away before the read never existed for this read: it reports
  // `absent` per carrier and the family reads `absent` (nothing was read at all) — the SAME
  // filesystem event (a rename) therefore has two distinguishable readings, which is the point.
  const away = makeWorkspace("repair-rotation-absent");
  const awayCarrier = GATE_CARRIER(away.root);
  fs.renameSync(awayCarrier, `${awayCarrier}.gone`);
  const absentEvent = familyOf(collect(away), "event");
  assert.equal(absentEvent.window.rotation, null, "a carrier that was never there did not rotate");
  assert.equal(absentEvent.carriers.find((entry) => entry.carrier === "gate-events").state, "absent");
  assert.equal(absentEvent.state, "absent", "nothing was read (no lifecycle carrier in this fixture either) ⇒ absent, ⛔ not evaluated-zero");
  assert.equal(absentEvent.recordCount, null);
  assert.equal(absentEvent.diagnostics.some((line) => line.startsWith("gate-events:") && line.includes("never wrote")), true);
});

test("11e (Q5-I5) a gate event on the selected task's LINKED criterion is collected with its association", () => {
  const ws = makeWorkspace("repair-criterion");
  const append = (event) => fs.appendFileSync(GATE_CARRIER(ws.root), `${JSON.stringify({
    pipeline_id: event.item_id, gate: "goal", actor: "criterion", payload: { reason: "criterion failed" }, ...event,
  })}\n`, "utf8");
  // The criterion writer's OWN shape: item_id/pipeline_id = the AC id, gate = `goal`.
  append({ id: "66666666-6666-4666-8666-666666666666", item_id: "AC-9001", verdict: "fail", timestamp: "2026-12-30T10:00:00.000Z" });
  // …plus a criterion nobody in the selection links, and an unselected task:
  append({ id: "77777777-7777-4777-8777-777777777777", item_id: "AC-9999", verdict: "fail", timestamp: "2026-12-30T10:05:00.000Z" });
  append({ id: "88888888-8888-4888-8888-888888888888", item_id: "unselected-task", verdict: "fail", timestamp: "2026-12-30T10:10:00.000Z" });

  const bundle = collect(ws);
  const event = familyOf(bundle, "event");
  const criterionEvent = event.items.find((item) => item.itemId === "AC-9001");
  assert.ok(criterionEvent, "the failing gate on the LINKED criterion is collected");
  assert.equal(criterionEvent.carrier, "gate-events");
  assert.equal(criterionEvent.gate, "goal");
  assert.equal(criterionEvent.verdict, "fail");
  // AC-9001 is linked by gap-facts-a AND gap-facts-b through their frozen `goal_ac` rows:
  assert.equal(criterionEvent.association.basis, "linked-criterion");
  assert.deepEqual(criterionEvent.association.taskIds, ["gap-facts-a", "gap-facts-b"]);
  assert.deepEqual(criterionEvent.association.chain, ["AC-9001", "GOAL-900"], "the chain that produced the association is auditable");
  // The direct-task gates are still collected, under their own basis:
  assert.equal(event.items.some((item) => item.association.basis === "direct-task" && item.itemId === "gap-facts-a"), true);
  // …and nothing outside the selection leaked in:
  assert.equal(event.items.some((item) => item.itemId === "AC-9999" || item.itemId === "unselected-task"), false);
  assert.equal(F.verifyDomainFacts(bundle).state, "ok");
  // ⛔ a failing gate event never turns into a task status or a goal achieved:
  const goal = familyOf(bundle, "goal");
  assert.equal(goal.items.find((item) => item.factId === "AC-9002").status, "active");
  assert.equal(goal.items.find((item) => item.factId === "AC-9001").status, "achieved", "the GOAL STORE's own status, ⛔ not the gate verdict");
});

test("11f the legacy driver-log projection is unchanged, and the domain collector still sees the clocks", () => {
  const ws = makeWorkspace("repair-legacy");
  const legacy = {
    ts: "2026-09-01T00:00:00.000Z", task: "gap-facts-a", selector_reason: "old", exit_code: 0, signal: null,
    wall_clock_ms: 1000, final_state: "completed", failure_reason: null,
    started_at: "2026-08-31T23:59:00.000Z", ended_at: "2026-09-01T00:00:00.000Z", worker_pid: 7,
    run_id: "wk-prod-anchor", in_flight_count: 1, timed_out: false, session_id: null,
    mechanical_fan_in: { outcome: "landed", step: null, reason: null, landedSha: null },
  };
  const modern = {
    ...legacy, ts: "2026-12-30T08:10:00.000Z",
    started_at: "2026-12-30T08:00:00.000Z", ended_at: "2026-12-30T08:10:00.000Z",
    dispatched_at: "2026-12-30T08:00:00.000Z", worker_exited_at: "2026-12-30T08:10:00.000Z",
    fanin_ended_at: "2026-12-30T08:12:00.000Z", lock_acquired_at: "2026-12-30T08:11:00.000Z",
    suite_started_at: "2026-12-30T08:10:30.000Z", suite_ended_at: "2026-12-30T08:11:30.000Z",
  };
  fs.writeFileSync(ATTEMPT_CARRIER(ws.root), `${JSON.stringify(legacy)}\n${JSON.stringify(modern)}\n`, "utf8");

  // The PUBLIC projection is pinned — for the legacy row AND for the row that carries the clocks:
  const publicRead = OBS.readFanInAttempts(ws.root, {});
  assert.equal(publicRead.attempts.length, 2);
  for (const attempt of publicRead.attempts) {
    assert.deepEqual(Object.keys(attempt), [...OBS.ATTEMPT_PROJECTION_KEYS], "the public attempt key sequence is unchanged");
  }
  for (const key of OBS.ATTEMPT_CLOCK_KEYS) assert.equal(key in publicRead.attempts[1], false, `the public projection must not publish ${key}`);
  // …while a caller that ASKS for the clocks gets the ones the row states (and only those):
  const clocked = OBS.readFanInAttempts(ws.root, { attemptClocks: true });
  assert.equal(clocked.attempts[1].dispatched_at, "2026-12-30T08:00:00.000Z");
  assert.equal(clocked.attempts[1].worker_exited_at, "2026-12-30T08:10:00.000Z");
  assert.equal(clocked.attempts[1].fanin_ended_at, "2026-12-30T08:12:00.000Z");
  assert.equal("dispatched_at" in clocked.attempts[0], false, "the LEGACY row states no dispatch instant — the key stays absent, ⛔ never `null`");

  // The DOMAIN facts read the same rows through the same reader and keep the clocks they state:
  const attemptFamily = familyOf(collect(ws), "attempt");
  assert.equal(attemptFamily.recordCount, 2);
  const modernFact = attemptFamily.items.find((item) => item.times.dispatchedAt === "2026-12-30T08:00:00.000Z");
  assert.ok(modernFact, "the domain collector sees the attempt's own clocks");
  assert.equal(modernFact.times.processExitedAt, "2026-12-30T08:10:00.000Z");
  assert.equal(modernFact.times.suiteStartedAt, "2026-12-30T08:10:30.000Z");
  assert.equal(modernFact.endedAtBasis, "process-exit");
  const legacyFact = attemptFamily.items.find((item) => item.carrierPosition === 0);
  assert.equal(legacyFact.times.dispatchedAt, null, "a legacy row carries no clock — 缺值 reads null, ⛔ never fabricated");
  assert.equal(legacyFact.endedAtBasis, "observation-write", "its only end is the write instant, and the fact says so");
});

// ══ 10. THE CRITERION ══════════════════════════════════════════════════════════════════════

test("10a scripts/analysis/domain-history-facts.mjs --check exits 0, and an injected control turns it red", () => {
  const checker = path.join(REPO_ROOT, "scripts", "analysis", "domain-history-facts.mjs");
  const run = (...args) => spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", checker, "--check", ...args], {
    encoding: "utf8",
    env: { ...process.env, DH_TEST: "1" },
  });

  const green = run();
  assert.equal(green.status, 0, `the criterion did not pass:\n${green.stdout}\n${green.stderr}`);
  assert.match(green.stdout, /0 failed, 0 not-evaluated/, "every arm must be pass — not-evaluated is not a pass");
  // ── every arm this criterion owns, INCLUDING the six original-scope repairs ────────────────
  // (an arm that is renamed or silently dropped fails this list rather than shrinking the check)
  const ARMS = [
    "IMPORT", "COLLECT-REAL", "COLLECT-LIVE", "PAGES", "TIMES", "IDENTITY", "STATES", "FROZEN",
    "MODEL-INPUT", "EVIDENCE", "CONTROL-FAMILY-DROPPED", "CONTROL-INVENTED-END", "CONTROL-SPAN-HASH",
    "CONTROL-UNMATCHED-LINK",
    "REPAIR-LIFECYCLE", "REPAIR-UTF8", "REPAIR-DERIVED", "REPAIR-ROTATION", "REPAIR-CRITERION-GATE",
    "REPAIR-LEGACY-PROJECTION",
  ];
  for (const arm of ARMS) {
    assert.equal(new RegExp(`\\[pass\\] ${arm}\\b`).test(green.stdout), true, `${arm} is not a passing arm:\n${green.stdout}`);
  }
  assert.equal(green.stdout.includes("20 passed, 0 failed"), true, `the criterion reported a different arm count:\n${green.stdout.split("\n").slice(-3).join("\n")}`);
  assert.equal(/\[FAIL\]/.test(green.stdout), false, green.stdout);

  // The criterion must be able to FAIL: with one probe disabled, exactly its own arm turns red.
  const CONTROLS = [
    "family-dropped", "invented-end", "duplicate-identity", "span-hash", "unmatched-link",
    "lifecycle-blind", "utf8-boundary", "derived-complete", "rotation-hidden", "criterion-gate-blind",
    "legacy-projection",
  ];
  for (const control of CONTROLS) {
    const red = run("--inject-control-failure", control);
    assert.equal(red.status, 1, `--inject-control-failure ${control} did not turn the criterion red:\n${red.stdout}`);
    const failed = red.stdout.split("\n").filter((line) => line.startsWith("[FAIL]"));
    assert.equal(failed.length, 1, `exactly one arm must be red for ${control}, saw ${JSON.stringify(failed)}`);
    assert.match(failed[0], /injected ON PURPOSE/, `the red arm for ${control} must say the probe was deliberately disabled`);
    assert.equal(red.stdout.includes("passed, 0 failed"), false, "a red criterion must not report zero failures");
  }
});
