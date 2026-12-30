#!/usr/bin/env node
// scripts/analysis/domain-history-facts.mjs — AC-1105's criterion
// (GOAL-932 / AC-1105; task gap-domain-history-goal-commit-attempt-facts).
//
// ── WHAT THIS ANSWERS, AND HOW ──────────────────────────────────────────────────────────────────
// 「Quay 能不能真的把 GOAL / AC / TASK 之间的链接、真实 git 对象、生命周期与 gate 事件、worker
// attempt 与不透明 session ref 采集成事实，冻结进模型输入，并且让产出的报告【引用】它们 ——
// 而账本里只多出一份没人读的 manifest？」
//
// Every arm IMPORTs the shipping modules and RUNS the collectors/analyzer. ⛔ No arm is satisfied by
// a declaration, a marker or a file's existence:
//
//   COLLECT-REAL     an ISOLATED configured workspace carries REAL carriers (a goal store written by
//                    the goal parser's own frontmatter shape, a REAL git repository with real commit
//                    objects, a gate-event JSONL and a worker-outcome JSONL). The collectors read
//                    them and publish EXACT per-family counts, states and `collector` authority;
//   COLLECT-LIVE     the SAME collectors run against THIS checkout's own durable carriers (the real
//                    `goals/` store and the real git history). A family this checkout never wrote on
//                    this surface reads `absent` BY NAME — ⛔ never `evaluated-zero`;
//   PAGES            a page size never becomes a corpus size: cursor chain, `hasMore`, and
//                    `recordCount` = the sum of the pages;
//   TIMES            dispatch / process-exit / fan-in / suite instants are preserved; `ended_at`'s
//                    MEANING is stated; a running attempt keeps an OPEN interval read against
//                    `observedThrough`; process, fan-in, task and goal never collapse;
//   IDENTITY         repeated `wk-prod-anchor` run ids stay DISTINCT attempts; a reread is the same
//                    identity; a duplicated identity is refused by name;
//   STATES           rotation / read-failed / unimported / truncated are each named, carry no
//                    fabricated count, and never read as `evaluated-zero`;
//   FROZEN           a live carrier change after the freeze cannot move the frozen facts; a tampered
//                    bundle/family/span is refused by the collector's own verifier and by the freeze;
//   MODEL-INPUT      the snapshot carries the bundle, every CAPTURED shard request prints every
//                    collected family, and the request is bound to the bundle's address;
//   EVIDENCE         the assembled report CITES the facts: locator ids resolve to frozen facts, spans
//                    re-derive (`sha256(excerpt) === excerptHash === rawHash`), coverage equals the
//                    readings, and an unachieved criterion stays open under a `done` task;
//   CONTROL-*        five forgeries each produce their OWN named result, with the untampered reading
//                    kept as the negative control (family dropped from the model input → the
//                    recording is `answer-corpus-drift` and the plan address moves; an invented
//                    interval end → `facts-invented-end`; a duplicated attempt identity →
//                    `facts-duplicate-identity`; an edited raw span → `facts-raw-hash-mismatch`; a
//                    commit link naming a task outside the selection → `facts-link-target-unmatched`).
//
// ── EXIT CODES ─────────────────────────────────────────────────────────────────────────────────
//   0 = every arm PASSED.   1 = at least one arm FAILED.   2 = usage error.
//   3 = NOT-EVALUATED — an input this criterion needs is absent (e.g. no writable temp root, or the
//       live carriers of THIS checkout are all absent). Nonzero on purpose: 「读不到输入」 must never
//       aggregate to green (硬规则 3b).
//
// ── SELF-CHECK ─────────────────────────────────────────────────────────────────────────────────
// `--inject-control-failure <control>` DISABLES one forgery (family-dropped | invented-end |
// duplicate-identity | span-hash | unmatched-link). The criterion must then turn RED: a criterion that
// cannot fail is not a measurement.
//
// ── WHAT IT REFUSES TO DO ──────────────────────────────────────────────────────────────────────
//  · ⛔ It never makes a model call: the analyzer is driven through its REPLAY transport.
//  · ⛔ It never writes inside the repository: every fixture lives in a `mkdtemp` workspace, and the
//       live arm only READS this checkout.
//  · ⛔ It never mutates a task, a goal, the git index or any external repository.

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");
const mod = (rel) => pathToFileURL(path.join(ROOT, rel)).href;

const ARGS = process.argv.slice(2);
const WANT_JSON = ARGS.includes("--json");
const CHECK = ARGS.includes("--check") || ARGS.length === 0;
const injectIndex = ARGS.indexOf("--inject-control-failure");
const INJECTED = injectIndex >= 0 ? String(ARGS[injectIndex + 1] ?? "") : null;

if (!CHECK) {
  process.stderr.write("usage: domain-history-facts.mjs --check [--json] [--inject-control-failure <control>]\n");
  process.exit(2);
}

const F = await import(mod("packages/quay/src/semantic/domain-history/facts.ts"));
const SNAP = await import(mod("packages/quay/src/semantic/domain-history/snapshot.ts"));
const TP = await import(mod("packages/quay/src/semantic/domain-history/task-prompts.ts"));
const TA = await import(mod("packages/quay/src/semantic/domain-history/task-analyzer.ts"));
const C = await import(mod("packages/quay/src/semantic/domain-history/contract.ts"));
const S = await import(mod("packages/quay/src/report/report-service.ts"));
const { workspaceScopeFor } = await import(mod("packages/quay/src/semantic/semantic-fingerprint.ts"));

// ── reporting ──────────────────────────────────────────────────────────────────────────────

const arms = [];
function pass(arm, detail, extra = {}) {
  arms.push({ arm, state: "pass", detail, ...extra });
}
function fail(arm, code, detail, extra = {}) {
  arms.push({ arm, state: "fail", code, detail, ...extra });
}
function notEvaluated(arm, detail, extra = {}) {
  arms.push({ arm, state: "not-evaluated", detail, ...extra });
}
const temps = [];
/** The replies the EVIDENCE arm recorded, by shard id — the CONTROL-FAMILY-DROPPED arm decodes the
 *  SAME text against a corpus that lost a family. ⛔ The control never authors a reply of its own. */
const evidenceTexts = new Map();
function tempRoot(tag) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `dh-facts-${tag}-`));
  temps.push(dir);
  return dir;
}
function cleanup() {
  for (const dir of temps) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* a temp root that cannot be removed is not a criterion failure */
    }
  }
}

const CLOCK = () => new Date("2026-12-30T12:00:00.000Z");
const OBSERVED_THROUGH = "2026-12-30T11:59:00.000Z";
const FAMILIES = ["goal", "commit", "event", "attempt", "session-ref"];
const injected = (control) => INJECTED === control;

// ── the isolated fixture: real carriers, written in the shipping carriers' own shapes ───────

function taskBody(id) {
  return ["## Proposal", `Why ${id} exists.`, "", "## Plan", `1. Do it for ${id}.`, "", "## Acceptance Criteria", `- [ ] ${id} works.`, "", "## Definition of Done", `- [ ] ${id} is proven.`].join("\n");
}

function makeIsolated(tag) {
  const root = tempRoot(tag);
  for (const dir of ["tasks", "goals", ".quay"]) fs.mkdirSync(path.join(root, dir), { recursive: true });
  fs.writeFileSync(path.join(root, ".quay", "config.yml"), [
    "providers:",
    "  native:",
    "    enabled: true",
    `    path: "${path.join(ROOT, "packages", "quay-native")}"`,
    `    tasks_dir: "${path.join(root, "tasks")}"`,
    "loop:",
    "  merge_target: develop",
    "",
  ].join("\n"), "utf8");

  const tasks = [
    { id: "gap-facts-a", title: "Facts task A", labels: ["gap", "domain-history"], goalAc: "AC-9101", status: "ready" },
    { id: "gap-facts-b", title: "Facts task B", labels: ["gap"], goalAc: "AC-9101", status: "done" },
    { id: "gap-facts-c", title: "Facts task C", labels: ["gap", "carrier"], goalAc: "AC-9102", status: "ready" },
  ];
  for (const task of tasks) {
    fs.writeFileSync(path.join(root, "tasks", `${task.id}.md`), [
      "---", `id: ${task.id}`, `title: ${task.title}`, `status: ${task.status}`, "labels:",
      ...task.labels.map((label) => `  - ${label}`), `goal_ac: ${task.goalAc}`, "---", taskBody(task.id), "",
    ].join("\n"), "utf8");
  }

  const goalFile = (front, body) => ["---", ...front, "---", body, ""].join("\n");
  fs.writeFileSync(path.join(root, "goals", "GOAL-910.md"), goalFile(["id: GOAL-910", "title: The facts goal", "status: active", "kind: goal"], "## Outcomes\n\nFacts are collected.\n"), "utf8");
  fs.writeFileSync(path.join(root, "goals", "AC-9101.md"), goalFile(["id: AC-9101", "title: Facts are collected", "status: achieved", "kind: criterion", "goal: GOAL-910", 'criterion: "node -e \\"process.exit(0)\\""'], "## Evidence\n\nCollected.\n"), "utf8");
  fs.writeFileSync(path.join(root, "goals", "AC-9102.md"), goalFile(["id: AC-9102", "title: Facts survive a reread", "status: active", "kind: criterion", "goal: GOAL-910", 'criterion: "node -e \\"process.exit(0)\\""'], "## Evidence\n\nNot yet.\n"), "utf8");

  const events = [
    ["11111111-1111-4111-8111-111111111111", "gap-facts-a", "fail", "2026-12-30T09:00:00.000Z", "carrier missing"],
    ["22222222-2222-4222-8222-222222222222", "gap-facts-b", "pass", "2026-12-30T09:30:00.000Z", null],
    ["33333333-3333-4333-8333-333333333333", "gap-facts-c", "pass", "2026-12-30T10:00:00.000Z", null],
    ["44444444-4444-4444-8444-444444444444", "outside-selection", "fail", "2026-12-30T10:30:00.000Z", "not selected"],
  ];
  fs.writeFileSync(path.join(root, ".quay", "gate-events.jsonl"), events.map(([id, item, verdict, at, reason]) => JSON.stringify({
    id, item_id: item, pipeline_id: item, gate: "acceptance", actor: "criterion", verdict, timestamp: at,
    payload: reason === null ? {} : { reason },
  })).join("\n") + "\n", "utf8");

  const attempts = [
    {
      ts: "2026-12-30T08:10:00.000Z", task: "gap-facts-a", selector_reason: "first", exit_code: 0, signal: null,
      wall_clock_ms: 60_000, final_state: "completed", failure_reason: null, started_at: "2026-12-30T08:00:00.000Z",
      ended_at: "2026-12-30T08:10:00.000Z", worker_pid: 111, run_id: "wk-prod-anchor", in_flight_count: 1, timed_out: false,
      session_id: "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa",
      mechanical_fan_in: { outcome: "landed", step: null, reason: null, landedSha: "abc1234" },
      dispatched_at: "2026-12-30T08:00:00.000Z", worker_exited_at: "2026-12-30T08:10:00.000Z",
      fanin_ended_at: "2026-12-30T08:12:00.000Z", lock_acquired_at: "2026-12-30T08:11:00.000Z",
      suite_started_at: "2026-12-30T08:10:30.000Z", suite_ended_at: "2026-12-30T08:11:30.000Z",
    },
    {
      ts: "2026-12-30T08:40:00.000Z", task: "gap-facts-c", selector_reason: "second", exit_code: 1, signal: null,
      wall_clock_ms: 30_000, final_state: "exited-not-landed", failure_reason: "AC unchecked", started_at: "2026-12-30T08:30:00.000Z",
      ended_at: "2026-12-30T08:40:00.000Z", worker_pid: 222, run_id: "wk-prod-anchor", in_flight_count: 1, timed_out: false,
      session_id: "bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb",
      mechanical_fan_in: { outcome: "red", step: "scoped-gate", reason: "scoped gate red", landedSha: null },
      dispatched_at: "2026-12-30T08:29:00.000Z", worker_exited_at: "2026-12-30T08:39:00.000Z",
      fanin_ended_at: "2026-12-30T08:40:00.000Z", lock_acquired_at: null, suite_started_at: null, suite_ended_at: null,
    },
    {
      ts: null, task: "gap-facts-c", selector_reason: "third", exit_code: null, signal: null, wall_clock_ms: null,
      final_state: null, failure_reason: null, started_at: "2026-12-30T10:30:00.000Z", ended_at: null, worker_pid: 333,
      run_id: "wk-prod-anchor", in_flight_count: 1, timed_out: false, session_id: null, mechanical_fan_in: null,
      dispatched_at: "2026-12-30T10:30:00.000Z", worker_exited_at: null, fanin_ended_at: null,
      lock_acquired_at: null, suite_started_at: null, suite_ended_at: null,
    },
  ];
  fs.writeFileSync(path.join(root, ".quay", "worker-outcome.jsonl"), attempts.map((record) => JSON.stringify(record)).join("\n") + "\n", "utf8");

  const git = (...args) => {
    const run = spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
    if (run.status !== 0) throw new Error(`git ${args.join(" ")}: ${run.stderr}`);
    return run.stdout.trim();
  };
  git("init", "-q", "-b", "main");
  git("config", "user.email", "criterion@example.invalid");
  git("config", "user.name", "facts-criterion");
  git("config", "commit.gpgsign", "false");
  const commit = (message, file, content, when) => {
    fs.writeFileSync(path.join(root, file), content, "utf8");
    git("add", "--", file);
    const run = spawnSync("git", ["-C", root, "commit", "-q", "-m", message], {
      encoding: "utf8",
      env: { ...process.env, GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when },
    });
    if (run.status !== 0) throw new Error(`git commit: ${run.stderr}`);
    return git("rev-parse", "HEAD");
  };
  const firstSha = commit("feat: land gap-facts-a\n\nTask: gap-facts-a", "a.txt", "a\n", "2026-12-30T07:00:00.000Z");
  commit("chore: unrelated change", "b.txt", "b\n", "2026-12-30T07:10:00.000Z");
  commit("docs: mention tasks/gap-facts-c.md in a paragraph", "c.txt", "c\n", "2026-12-30T07:20:00.000Z");

  return {
    kind: "isolated",
    root,
    tasks: tasks.map((task) => ({ ...task, depends_on: [], body: taskBody(task.id) })),
    scope: workspaceScopeFor(root),
    firstSha,
    events,
    attempts,
  };
}

function ctxFor(ws, overrides = {}) {
  return {
    root: ws.root,
    scope: ws.scope,
    selectedTaskIds: ws.tasks.map((task) => task.id),
    taskGoalLinks: ws.tasks.filter((task) => task.goalAc).map((task) => ({ taskId: task.id, acId: task.goalAc })),
    observedThrough: OBSERVED_THROUGH,
    now: CLOCK,
    pageSize: 2,
    ...overrides,
  };
}

const familyOf = (bundle, source) => (bundle.families ?? []).find((family) => family.source === source) ?? null;

// ── arms ───────────────────────────────────────────────────────────────────────────────────

try {
  // ── IMPORT ────────────────────────────────────────────────────────────────────────────────
  const importProblems = [
    ["factsSchema", typeof F.DOMAIN_FACTS_SCHEMA === "string"],
    ["collectDomainFacts", typeof F.collectDomainFacts === "function"],
    ["verifyDomainFacts", typeof F.verifyDomainFacts === "function"],
    ["factCoverageRows", typeof F.factCoverageRows === "function"],
    ["attemptIdentity", typeof F.attemptIdentity === "function"],
    ["families", JSON.stringify(F.FACT_FAMILIES) === JSON.stringify(FAMILIES)],
  ].filter(([, ok]) => !ok).map(([name]) => name);
  if (importProblems.length === 0) pass("IMPORT", `the five collectors import and declare ${JSON.stringify(FAMILIES)} (schema ${F.DOMAIN_FACTS_SCHEMA})`);
  else fail("IMPORT", "IMPORT-MISSING", `missing/renamed: ${JSON.stringify(importProblems)}`);

  // ── COLLECT-REAL ──────────────────────────────────────────────────────────────────────────
  const ws = makeIsolated("collect");
  const bundle = F.collectDomainFacts(ctxFor(ws));
  const expectedCounts = { goal: 3, commit: 3, event: 3, attempt: 3, "session-ref": 2 };
  const countProblems = [];
  for (const source of FAMILIES) {
    const family = familyOf(bundle, source);
    if (family === null) countProblems.push(`${source}: absent from the bundle`);
    else if (family.state !== "evaluated-nonzero") countProblems.push(`${source}: state ${family.state}`);
    else if (family.recordCount !== expectedCounts[source]) countProblems.push(`${source}: count ${family.recordCount} != ${expectedCounts[source]}`);
    else if (family.authority !== "collector") countProblems.push(`${source}: authority ${family.authority}`);
  }
  const goalFacts = familyOf(bundle, "goal")?.items ?? [];
  const ac9101 = goalFacts.find((item) => item.factId === "AC-9101");
  if (!ac9101) countProblems.push("AC-9101 was not collected");
  else if (JSON.stringify(ac9101.taskLinks.map((link) => link.taskId).sort()) !== JSON.stringify(["gap-facts-a", "gap-facts-b"])) {
    countProblems.push(`AC-9101's task links read ${JSON.stringify(ac9101.taskLinks)}`);
  }
  const commits = familyOf(bundle, "commit")?.items ?? [];
  const trailer = commits.find((item) => item.sha === ws.firstSha);
  if (!trailer) countProblems.push("the first commit was not collected");
  else if (trailer.links[0]?.basis !== "structured-trailer") countProblems.push(`the Task: trailer matched as ${JSON.stringify(trailer.links)}`);
  else if (trailer.links[0].verifiedImplementation !== false) countProblems.push("a message mention was recorded as a verified implementation");
  else if (JSON.stringify(trailer.parents) !== "[]") countProblems.push(`the root commit's parents read ${JSON.stringify(trailer.parents)}`);
  const events = familyOf(bundle, "event")?.items ?? [];
  if (events.some((item) => item.taskId === "outside-selection")) countProblems.push("an event outside the frozen selection was collected");
  if (events.filter((item) => item.verdict === "fail").length !== 1) countProblems.push(`expected one failing gate event, saw ${events.filter((item) => item.verdict === "fail").length}`);
  const verdict = F.verifyDomainFacts(bundle);
  if (verdict.state !== "ok") countProblems.push(`verify: ${JSON.stringify(verdict.issues.slice(0, 2))}`);
  if (countProblems.length === 0) {
    pass("COLLECT-REAL", `isolated carriers → ${FAMILIES.map((source) => `${source}=${expectedCounts[source]}`).join(" ")}; AC-9101 links 2 tasks; the root commit's parents read [] ; the unselected event is not collected`);
  } else fail("COLLECT-REAL", "COLLECT-MISMATCH", countProblems.join("; "), { problems: countProblems });

  // ── COLLECT-LIVE ─────────────────────────────────────────────────────────────────────────
  // The SAME collectors against THIS checkout's own durable carriers. Bounded and read-only.
  const liveCtx = {
    root: ROOT,
    scope: workspaceScopeFor(ROOT),
    selectedTaskIds: [],
    observedThrough: OBSERVED_THROUGH,
    now: CLOCK,
    pageSize: 50,
    commitLimit: 20,
  };
  const liveGoals = F.collectGoalFacts(liveCtx);
  const liveCommits = F.collectCommitFacts(liveCtx);
  const liveEvents = F.collectEventFacts(liveCtx);
  const liveProblems = [];
  if (liveGoals.state === "evaluated-nonzero") {
    if (!(liveGoals.recordCount > 0)) liveProblems.push("the live goal store read a non-positive count");
  } else if (liveGoals.state === "absent") liveProblems.push("goals/ is absent from this checkout — cannot read a live goal fact");
  if (liveCommits.state === "evaluated-nonzero" || liveCommits.state === "truncated") {
    if (!(liveCommits.recordCount > 0)) liveProblems.push("the live git history read a non-positive count");
  } else if (liveCommits.state === "absent") liveProblems.push("this checkout has no readable git history");
  // An absent live gate/attempt carrier is a NAMED reading, never a zero.
  for (const [source, family] of [["event", liveEvents]]) {
    if (family.recordCount !== null && family.state !== "evaluated-zero" && family.state !== "evaluated-nonzero" && family.state !== "truncated") {
      liveProblems.push(`${source}: state ${family.state} carries a count`);
    }
    if (family.state === "absent" && family.diagnostics.length === 0) liveProblems.push(`${source}: absent with no named diagnostic`);
  }
  if (liveProblems.length === 0) {
    pass("COLLECT-LIVE", `this checkout: goal=${liveGoals.state}(${liveGoals.recordCount ?? "no count"}) commit=${liveCommits.state}(${liveCommits.recordCount ?? "no count"}) event=${liveEvents.state}(${liveEvents.recordCount ?? "no count"})`);
  } else fail("COLLECT-LIVE", "LIVE-MISMATCH", liveProblems.join("; "), { problems: liveProblems });

  // ── PAGES ────────────────────────────────────────────────────────────────────────────────
  const pageProblems = [];
  for (const source of FAMILIES) {
    const family = familyOf(bundle, source);
    if (family.recordCount === null) continue;
    const total = family.pages.reduce((sum, page) => sum + page.count, 0);
    if (total !== family.recordCount) pageProblems.push(`${source}: pages total ${total} != recordCount ${family.recordCount}`);
    for (const [index, page] of family.pages.entries()) {
      if (index === 0) {
        if (page.cursor !== null) pageProblems.push(`${source}: page 0 carries a cursor`);
      } else if (page.cursor !== family.pages[index - 1].nextCursor) {
        pageProblems.push(`${source}: page ${index} does not start at the previous nextCursor`);
      }
      if (page.hasMore !== (index < family.pages.length - 1)) pageProblems.push(`${source}: page ${index} hasMore=${String(page.hasMore)}`);
    }
    if (family.pages.length > 1 && family.pages[0].count > 2) pageProblems.push(`${source}: a page exceeded the requested size`);
  }
  if (pageProblems.length === 0) {
    pass("PAGES", `paged at 2: ${FAMILIES.map((source) => `${source}${familyOf(bundle, source).recordCount === null ? "=n/a" : `=${familyOf(bundle, source).pages.length}p/${familyOf(bundle, source).recordCount}r`}`).join(" ")}; cursors chain and the last page closes`);
  } else fail("PAGES", "PAGE-MISMATCH", pageProblems.join("; "), { problems: pageProblems });

  // ── TIMES ────────────────────────────────────────────────────────────────────────────────
  const timeProblems = [];
  const attempts = familyOf(bundle, "attempt").items;
  const landed = attempts.find((item) => item.process.finalState === "completed");
  const running = attempts.find((item) => item.process.finalState === null);
  const failed = attempts.find((item) => item.process.finalState === "exited-not-landed");
  for (const [label, attempt] of [["landed", landed], ["running", running], ["failed", failed]]) {
    if (!attempt) timeProblems.push(`the ${label} attempt was not collected`);
  }
  if (landed) {
    if (landed.times.dispatchedAt !== "2026-12-30T08:00:00.000Z") timeProblems.push("dispatch instant lost");
    if (landed.times.processExitedAt !== "2026-12-30T08:10:00.000Z") timeProblems.push("process-exit instant lost");
    if (landed.times.fanInEndedAt !== "2026-12-30T08:12:00.000Z") timeProblems.push("fan-in instant lost");
    if (landed.times.suiteStartedAt !== "2026-12-30T08:10:30.000Z" || landed.times.suiteEndedAt !== "2026-12-30T08:11:30.000Z") timeProblems.push("suite interval lost");
    if (landed.endedAtBasis !== "process-exit") timeProblems.push(`ended_at basis read ${landed.endedAtBasis}`);
    if (landed.process.finalState !== "completed" || landed.fanIn.outcome !== "landed") timeProblems.push("process/fan-in readings collapsed");
  }
  if (running) {
    if (running.intervals.process.openEnded !== true || running.intervals.process.end !== null) timeProblems.push("a running attempt was CLOSED");
    if (running.observedThrough !== OBSERVED_THROUGH) timeProblems.push("a running attempt carries no observedThrough");
    if (running.endedAtBasis !== "unknown") timeProblems.push(`a running attempt's ended_at basis read ${running.endedAtBasis}`);
  }
  if (failed) {
    if (failed.process.finalState === "completed") timeProblems.push("an exited-not-landed attempt read completed");
    if (failed.fanIn.outcome === "landed") timeProblems.push("a red fan-in read landed");
    // THE SEPARATION: gap-facts-b is `done` in the frozen rows, and its AC-9101 is achieved; the
    // failed attempt belongs to gap-facts-c, whose AC-9102 is NOT achieved. No fact copies another.
    const taskB = ws.tasks.find((task) => task.id === "gap-facts-b");
    const ac9102 = goalFacts.find((item) => item.factId === "AC-9102");
    if (!taskB || taskB.status !== "done") timeProblems.push("the frozen task row lost its own status");
    if (!ac9102 || ac9102.status !== "active") timeProblems.push("the criterion's own status was overwritten");
    if (JSON.stringify(failed).includes('"done"')) timeProblems.push("the attempt fact carries a TASK status");
  }
  if (timeProblems.length === 0) {
    pass("TIMES", `dispatch/exit/fan-in/suite preserved on the landed attempt (basis process-exit); the running attempt keeps an OPEN interval against observedThrough=${OBSERVED_THROUGH}; process/fan-in/task/goal stay independent`);
  } else fail("TIMES", "TIME-MISMATCH", timeProblems.join("; "), { problems: timeProblems });

  // ── IDENTITY ─────────────────────────────────────────────────────────────────────────────
  const identityProblems = [];
  const ids = attempts.map((item) => item.factId);
  if (new Set(ids).size !== ids.length) identityProblems.push("attempt identities are not distinct");
  if (new Set(attempts.map((item) => item.runId)).size !== 1) identityProblems.push("the fixture does not exercise a reused run id");
  for (const id of ids) if (!/^gap-facts-[abc]#\d+-[0-9a-f]{12}$/.test(id)) identityProblems.push(`unexpected identity ${id}`);
  const reread = F.collectDomainFacts(ctxFor(ws));
  if (JSON.stringify(familyOf(reread, "attempt").items.map((item) => item.factId)) !== JSON.stringify(ids)) identityProblems.push("a reread produced different identities");
  if (reread.factsHash !== bundle.factsHash) identityProblems.push("a reread of unchanged rows produced a different bundle address");
  const duplicated = JSON.parse(JSON.stringify(bundle));
  duplicated.families.find((family) => family.source === "attempt").items.push(JSON.parse(JSON.stringify(attempts[0])));
  duplicated.families.find((family) => family.source === "attempt").recordCount = duplicated.families.find((family) => family.source === "attempt").items.length;
  if (injected("duplicate-identity")) {
    // the forgery is DISABLED: the criterion must notice that its own duplicate probe is missing
    fail("IDENTITY", "CONTROL-INJECTED", "control `duplicate-identity` was injected ON PURPOSE: the duplicate probe was skipped, so this arm cannot pass (a criterion that cannot fail is not a measurement)");
  } else {
    const duplicateVerdict = F.verifyDomainFacts(duplicated);
    if (duplicateVerdict.state !== "invalid" || !duplicateVerdict.issues.some((issue) => issue.code === "facts-duplicate-identity")) {
      identityProblems.push("a duplicated attempt identity was accepted");
    }
    if (identityProblems.length === 0) {
      pass("IDENTITY", `3 attempts under the SAME run id \`wk-prod-anchor\` are 3 distinct identities (${ids[0]}, …); a reread reproduces them and the bundle address; a duplicate is \`facts-duplicate-identity\``);
    } else fail("IDENTITY", "IDENTITY-MISMATCH", identityProblems.join("; "), { problems: identityProblems });
  }

  // ── STATES ───────────────────────────────────────────────────────────────────────────────
  const stateProblems = [];
  const readFailed = F.collectDomainFacts(ctxFor(ws, { readers: { listGoals: () => ({ status: "read-failed", items: [], malformed: [], reason: "permission denied" }) } }));
  if (familyOf(readFailed, "goal").state !== "read-failed") stateProblems.push(`a refused goal read is ${familyOf(readFailed, "goal").state}`);
  if (familyOf(readFailed, "goal").recordCount !== null) stateProblems.push("a refused read carries a count");
  const rotated = F.collectDomainFacts(ctxFor(ws, { readers: { scanGateEvents: () => ({ status: "ok", events: [], lines: 3, malformedLines: 0, bytes: 80, reason: null, rotated: true }) } }));
  if (familyOf(rotated, "event").state !== "rotation") stateProblems.push(`a moved carrier is ${familyOf(rotated, "event").state}`);
  const truncated = F.collectDomainFacts(ctxFor(ws, { commitLimit: 1 }));
  const bounded = familyOf(truncated, "commit");
  if (bounded.state !== "truncated" || !(bounded.omitted > 0)) stateProblems.push(`a bounded read is ${bounded.state}/omitted=${bounded.omitted}`);
  if (bounded.window.complete !== false) stateProblems.push("a bounded read claims a complete window");
  const partial = { ...bundle, families: bundle.families.filter((family) => family.source !== "commit") };
  const commitRow = F.factCoverageRows(partial).find((row) => row.source === "commit");
  if (commitRow.state !== "unimported" || commitRow.recordCount !== null) stateProblems.push(`an uncollected family reads ${commitRow.state}/${commitRow.recordCount}`);
  if (commitRow.diagnostics.length === 0) stateProblems.push("an unimported family names no diagnostic");
  if (stateProblems.length === 0) {
    pass("STATES", "read-failed / rotation / truncated(+omitted, incomplete window) / unimported are each named, none carries a fabricated count");
  } else fail("STATES", "STATE-MISMATCH", stateProblems.join("; "), { problems: stateProblems });

  // ── FROZEN ───────────────────────────────────────────────────────────────────────────────
  const frozenProblems = [];
  const freeze = (facts, now = CLOCK) => SNAP.freezeDomainHistorySnapshot({
    root: ws.root, provider: "native", tasks: ws.tasks, malformed: [], carrier: null,
    request: { ...SNAP.DEFAULT_SNAPSHOT_REQUEST }, tasksDir: null, now, facts,
  });
  const frozen = freeze(bundle);
  if (!frozen.ok) frozenProblems.push(`the freeze refused: ${JSON.stringify(frozen)}`);
  else {
    const before = JSON.stringify(frozen.snapshot.facts);
    fs.appendFileSync(path.join(ws.root, ".quay", "gate-events.jsonl"), JSON.stringify({
      id: "55555555-5555-4555-8555-555555555555", item_id: "gap-facts-a", pipeline_id: "gap-facts-a",
      gate: "acceptance", actor: "criterion", verdict: "pass", timestamp: "2026-12-30T11:00:00.000Z", payload: {},
    }) + "\n");
    spawnSync("git", ["-C", ws.root, "commit", "-q", "--allow-empty", "-m", "feat: later"], { encoding: "utf8" });
    fs.writeFileSync(path.join(ws.root, "goals", "AC-9102.md"), fs.readFileSync(path.join(ws.root, "goals", "AC-9102.md"), "utf8").replace("status: active", "status: achieved"));
    if (JSON.stringify(frozen.snapshot.facts) !== before) frozenProblems.push("the frozen bundle moved when the live carriers changed");
    if (SNAP.verifyDomainHistorySnapshot(frozen.snapshot).state !== "ok") frozenProblems.push("the frozen snapshot no longer re-derives");
    const after = F.collectDomainFacts(ctxFor(ws));
    if (after.factsHash === bundle.factsHash) frozenProblems.push("a changed live source produced the SAME bundle address");
    const tampered = JSON.parse(JSON.stringify(bundle));
    const event = tampered.families.find((family) => family.source === "event");
    event.items[0].raw = event.items[0].raw.replace("fail", "pass");
    const tamperVerdict = F.verifyDomainFacts(tampered);
    if (tamperVerdict.state !== "invalid" || !tamperVerdict.issues.some((issue) => issue.code === "facts-raw-hash-mismatch")) frozenProblems.push("an edited raw span was accepted");
    const refused = freeze(tampered);
    if (refused.ok || refused.code !== "facts-invalid") frozenProblems.push(`the freeze accepted a tampered bundle (${JSON.stringify(refused.code ?? "ok")})`);
  }
  if (frozenProblems.length === 0) {
    pass("FROZEN", "a live carrier change (event/git/goal) left the frozen bundle and its address untouched; an edited span is `facts-raw-hash-mismatch` and the freeze refuses with `facts-invalid`");
  } else fail("FROZEN", "FROZEN-MISMATCH", frozenProblems.join("; "), { problems: frozenProblems });

  // ── MODEL-INPUT + EVIDENCE ───────────────────────────────────────────────────────────────
  const snapshotBase = frozen.ok ? frozen.snapshot : null;
  if (!snapshotBase) {
    fail("MODEL-INPUT", "NO-SNAPSHOT", "the freeze did not produce a snapshot");
    fail("EVIDENCE", "NO-SNAPSHOT", "the freeze did not produce a snapshot");
  } else {
    // Re-freeze the UNCHANGED carriers (the FROZEN arm deliberately moved them).
    const clean = makeIsolated("model");
    const cleanBundle = F.collectDomainFacts(ctxFor(clean));
    const cleanFreeze = SNAP.freezeDomainHistorySnapshot({
      root: clean.root, provider: "native", tasks: clean.tasks, malformed: [], carrier: null,
      request: { ...SNAP.DEFAULT_SNAPSHOT_REQUEST }, tasksDir: null, now: CLOCK, facts: cleanBundle,
    });
    const plan = SNAP.planFromFrozenSnapshot(cleanFreeze.snapshot, { root: clean.root, now: CLOCK });
    const bound = SNAP.bindPlanToSnapshot(cleanFreeze.snapshot, plan);
    const snapshot = bound.ok ? bound.snapshot : cleanFreeze.snapshot;

    const built = TA.createTaskDomainAnalyzer({ snapshot, responses: {}, recordedAt: "2026-12-30T12:00:00.000Z" });
    const adapter = built.ok ? built.value : null;
    const frozenInput = adapter ? adapter.buildFrozenInput(S.domainSnapshotFrozenSource(snapshot)) : null;
    const acceptedPlan = adapter ? adapter.plan(frozenInput.value) : null;
    const inputProblems = [];
    if (!adapter) inputProblems.push(`the analyzer refused to construct: ${JSON.stringify(built)}`);
    if (frozenInput && !frozenInput.ok) inputProblems.push(`the frozen input refused: ${JSON.stringify(frozenInput)}`);
    if (acceptedPlan && !acceptedPlan.ok) inputProblems.push(`the plan refused: ${JSON.stringify(acceptedPlan)}`);

    const context = { answers: new Map() };
    const requests = [];
    let corpus = null;
    if (adapter && frozenInput?.ok && acceptedPlan?.ok) {
      corpus = TP.buildTaskCorpus(snapshot, { basis: "observed", precision: "second", at: snapshot.frozenAt, interval: null });
      for (const shard of acceptedPlan.value.shards) {
        const request = adapter.requestFor(shard, frozenInput.value, context);
        requests.push({ shard, request, header: JSON.parse(request.prompt.slice(0, request.prompt.indexOf("\n\n"))) });
        if (shard.kind === "map") context.answers.set(shard.shardId, { unitId: TP.unitIdOfShard(shard.shardId), tasks: [], relations: [] });
      }
      for (const entry of requests) {
        for (const source of FAMILIES) {
          if (!entry.request.prompt.includes(`"source": "${source}"`)) inputProblems.push(`${entry.shard.shardId} does not print the ${source} family`);
        }
        if (entry.header.facts?.factsHash !== cleanBundle.factsHash) inputProblems.push(`${entry.shard.shardId} is not bound to the frozen bundle address`);
      }
      const factRows = frozenInput.value.rows.filter((row) => row.source.startsWith("fact:"));
      if (factRows.length !== FAMILIES.length) inputProblems.push(`the frozen input carries ${factRows.length} fact row(s), expected ${FAMILIES.length}`);
      if (factRows.some((row) => row.records === null)) inputProblems.push("a fact row carries no record count");
    }
    if (inputProblems.length === 0) {
      pass("MODEL-INPUT", `the accepted input carries ${FAMILIES.length} fact rows; ${requests.length} captured request(s) each print all five families and echo factsHash ${cleanBundle.factsHash.slice(0, 12)}…`);
    } else fail("MODEL-INPUT", "INPUT-MISMATCH", inputProblems.join("; "), { problems: inputProblems });

    // ── EVIDENCE: record replies against the prompts, assemble, and cite ────────────────────
    const evidenceProblems = [];
    if (adapter && frozenInput?.ok && acceptedPlan?.ok) {
      const first = corpus.tasks[0];
      const section = first.sections.find((entry) => entry.state === "present" && entry.excerptHash !== null) ?? first.sections[0];
      const label = first.labels[0];
      const themeKey = "t01-facts-cohort";
      const responses = {};
      const answers = new Map();
      for (const shard of acceptedPlan.value.shards.filter((entry) => entry.kind === "map")) {
        const request = adapter.requestFor(shard, frozenInput.value, { answers });
        const header = JSON.parse(request.prompt.slice(0, request.prompt.indexOf("\n\n")));
        const reply = {
          schema: TP.TASK_UNIT_ANSWER_SCHEMA, shardId: shard.shardId, unitId: header.unitId, corpusDigest: header.corpusDigest,
          tasks: header.unitTaskIds.map((taskId) => ({ taskId, themeKeys: [themeKey], claimedStatus: (corpus.byId.get(taskId) ?? {}).status ?? null, development: null, openItems: [] })),
          relations: [],
        };
        const text = JSON.stringify(reply);
        responses[request.id] = text;
        evidenceTexts.set(shard.shardId, text);
        const decoded = adapter.decode(shard, frozenInput.value, text, { answers });
        if (!decoded.ok) evidenceProblems.push(`unit ${shard.shardId}: ${decoded.code}`);
        else answers.set(shard.shardId, decoded.value.payload);
      }
      for (const shard of acceptedPlan.value.shards.filter((entry) => entry.kind === "reduce")) {
        const request = adapter.requestFor(shard, frozenInput.value, { answers });
        const header = JSON.parse(request.prompt.slice(0, request.prompt.indexOf("\n\n")));
        const reply = {
          schema: TP.TASK_SYNTHESIS_ANSWER_SCHEMA, shardId: shard.shardId, corpusDigest: header.corpusDigest,
          themes: [{
            key: themeKey, title: "The facts cohort", summary: "Tasks read against one frozen factual material.",
            labels: [label],
            members: header.tasks.map((task) => ({ taskId: task.taskId, labels: [corpus.byId.get(task.taskId).labels.includes(label) ? label : corpus.byId.get(task.taskId).labels[0]] })),
            basis: { kind: "label", value: label },
            evidence: [{ taskId: first.taskId, section: section.heading, excerptHash: section.excerptHash }],
          }],
          relations: [],
        };
        const text = JSON.stringify(reply);
        responses[request.id] = text;
        const decoded = adapter.decode(shard, frozenInput.value, text, { answers });
        if (!decoded.ok) evidenceProblems.push(`synthesis: ${decoded.code}`);
        else answers.set(shard.shardId, decoded.value.payload);
      }
      const assembled = adapter.assemble(frozenInput.value, acceptedPlan.value, answers);
      if (!assembled.ok) evidenceProblems.push(`assemble: ${JSON.stringify(assembled)}`);
      else {
        const stamped = adapter.stamp(assembled.value, {
          workspaceScope: snapshot.manifest.workspaceScope, analysisId: "analysis:criterion", runId: "run-criterion",
          sourceHash: snapshot.manifestHash, observedThrough: snapshot.frozenAt, generatedAt: "2026-12-30T12:00:01.000Z", modelCalls: 0,
        });
        if (!stamped.ok) evidenceProblems.push(`stamp: ${JSON.stringify(stamped)}`);
        else {
          const document = stamped.value.report;
          const valid = C.validateDomainReport(document);
          if (!valid.ok) evidenceProblems.push(`the contract refused the document: ${JSON.stringify(valid.issues.slice(0, 2))}`);
          const factsById = new Map();
          for (const family of cleanBundle.families) for (const item of family.items) factsById.set(`${family.source}:${item.factId}`, item);
          const citations = [];
          for (const name of ["relations", "openItems", "developments", "themes", "taskSemantics"]) {
            for (const item of document[name].items) for (const ref of item.evidence ?? []) citations.push(ref);
          }
          const factCitations = citations.filter((ref) => ref.locator.source !== "task");
          if (factCitations.length === 0) evidenceProblems.push("no evidence reference names a fact family");
          for (const ref of factCitations) {
            const fact = factsById.get(`${ref.locator.source}:${ref.locator.ref}`);
            if (!fact) {
              evidenceProblems.push(`citation ${ref.locator.source}:${ref.locator.ref} names no frozen fact`);
              continue;
            }
            for (const span of ref.spans) {
              const excerptHash = sha256(span.excerpt);
              if (excerptHash !== span.excerptHash) evidenceProblems.push(`a span's excerptHash does not hash its excerpt (${ref.locator.source}:${ref.locator.ref})`);
              if (span.excerptHash !== fact.rawHash) evidenceProblems.push(`a span for ${ref.locator.source}:${ref.locator.ref} is not the fact's frozen bytes`);
            }
            if (ref.locator.workspaceScope !== document.identity.workspaceScope) evidenceProblems.push(`citation ${ref.locator.source}:${ref.locator.ref} is not scoped to this report`);
          }
          const citedSources = [...new Set(factCitations.map((ref) => ref.locator.source))].sort();
          if (JSON.stringify(citedSources) !== JSON.stringify(["attempt", "commit", "event", "goal", "session-ref"])) {
            evidenceProblems.push(`the report cites ${JSON.stringify(citedSources)}`);
          }
          const coverage = document.coverage.filter((row) => row.source !== "task");
          for (const row of coverage) {
            const family = familyOf(cleanBundle, row.source);
            if (row.state !== family.state || row.recordCount !== family.recordCount) evidenceProblems.push(`coverage ${row.source} reads ${row.state}/${row.recordCount}, the bundle read ${family.state}/${family.recordCount}`);
          }
          const openIds = document.openItems.items.map((item) => item.openItemId);
          if (!openIds.includes("open:fact:goal:AC-9102")) evidenceProblems.push("the unachieved criterion AC-9102 is not an open item");
          if (openIds.includes("open:fact:goal:AC-9101")) evidenceProblems.push("the achieved criterion AC-9101 was reported open");
          if (openIds.includes("open:mechanical:gap-facts-b")) evidenceProblems.push("a `done` task was reported unfinished");
        }
      }
    }
    if (evidenceProblems.length === 0) {
      pass("EVIDENCE", `the report cites goal/commit/event/attempt/session-ref; every span re-derives (sha256(excerpt)=excerptHash=rawHash) and is scoped; coverage equals the readings; AC-9102 open under a done sibling`);
    } else fail("EVIDENCE", "EVIDENCE-MISMATCH", evidenceProblems.join("; "), { problems: evidenceProblems });

    // ── CONTROL: FAMILY-DROPPED ────────────────────────────────────────────────────────────
    if (injected("family-dropped")) {
      fail("CONTROL-FAMILY-DROPPED", "CONTROL-INJECTED", "control `family-dropped` was injected ON PURPOSE: the forgery was skipped, so this arm cannot pass");
    } else if (adapter && frozenInput?.ok && acceptedPlan?.ok) {
      const controlProblems = [];
      const fewer = JSON.parse(JSON.stringify(cleanBundle));
      fewer.families = fewer.families.filter((family) => family.source !== "commit");
      fewer.factsHash = F.computeFactsHash(fewer);
      const fewerFreeze = SNAP.freezeDomainHistorySnapshot({
        root: clean.root, provider: "native", tasks: clean.tasks, malformed: [], carrier: null,
        request: { ...SNAP.DEFAULT_SNAPSHOT_REQUEST }, tasksDir: null, now: CLOCK, facts: fewer,
      });
      const fewerPlan = SNAP.planFromFrozenSnapshot(fewerFreeze.snapshot, { root: clean.root, now: CLOCK });
      const fewerBound = SNAP.bindPlanToSnapshot(fewerFreeze.snapshot, fewerPlan);
      const fewerAdapter = TA.createTaskDomainAnalyzer({ snapshot: fewerBound.ok ? fewerBound.snapshot : fewerFreeze.snapshot, responses: {}, recordedAt: "2026-12-30T12:00:00.000Z" });
      const fewerFrozen = fewerAdapter.value.buildFrozenInput(S.domainSnapshotFrozenSource(fewerBound.ok ? fewerBound.snapshot : fewerFreeze.snapshot));
      if (fewerFrozen.value.inputHash === frozenInput.value.inputHash) controlProblems.push("dropping a family left the input address unchanged");
      const fewerPlanBuilt = fewerAdapter.value.plan(fewerFrozen.value);
      const unitShard = fewerPlanBuilt.value.shards.find((shard) => shard.kind === "map");
      const recordedText = responsesForShard(unitShard.shardId);
      const drifted = fewerAdapter.value.decode(unitShard, fewerFrozen.value, recordedText, { answers: new Map() });
      if (drifted.ok || drifted.code !== "answer-corpus-drift") controlProblems.push(`a recording made against the FULL material decoded as ${JSON.stringify(drifted.ok ? "ok" : drifted.code)}`);
      if (controlProblems.length === 0) {
        pass("CONTROL-FAMILY-DROPPED", "dropping the commit family moves the accepted input address AND makes the full-material recording `answer-corpus-drift`");
      } else fail("CONTROL-FAMILY-DROPPED", "CONTROL-NOT-DETECTED", controlProblems.join("; "), { problems: controlProblems });
    } else {
      notEvaluated("CONTROL-FAMILY-DROPPED", "no accepted plan to compare against");
    }
    function responsesForShard(shardId) {
      // The recording made in the EVIDENCE arm for this shard (a unit shard's id is membership-derived
      // and therefore identical across the two corpora).
      return evidenceTexts.get(shardId) ?? "";
    }
  }

  // ── the remaining three forgeries ───────────────────────────────────────────────────────
  const forgedAnswers = familyOf(bundle, "attempt").items;
  const invention = JSON.parse(JSON.stringify(bundle));
  const invented = invention.families.find((family) => family.source === "attempt").items.find((item) => item.process.finalState === null);
  if (invented) {
    invented.intervals.process.end = "2026-12-30T11:30:00.000Z";
    invented.intervals.process.openEnded = false;
  }
  if (injected("invented-end")) {
    fail("CONTROL-INVENTED-END", "CONTROL-INJECTED", "control `invented-end` was injected ON PURPOSE: the forgery was skipped, so this arm cannot pass");
  } else {
    const verdictInvention = F.verifyDomainFacts(invention);
    const caught = verdictInvention.state === "invalid" && verdictInvention.issues.some((issue) => issue.code === "facts-invented-end");
    if (caught && forgedAnswers.some((item) => item.process.finalState === null)) {
      pass("CONTROL-INVENTED-END", "an interval end the record does not state is refused as `facts-invented-end` (the untampered bundle verifies `ok`)");
    } else fail("CONTROL-INVENTED-END", "CONTROL-NOT-DETECTED", `an invented end was ${caught ? "caught but the fixture lost its running attempt" : "accepted"}`);
  }

  if (injected("span-hash")) {
    fail("CONTROL-SPAN-HASH", "CONTROL-INJECTED", "control `span-hash` was injected ON PURPOSE: the forgery was skipped, so this arm cannot pass");
  } else {
    const spanForgery = JSON.parse(JSON.stringify(bundle));
    const goalItem = spanForgery.families.find((family) => family.source === "goal").items[0];
    goalItem.raw = `${goalItem.raw} `;
    const spanVerdict = F.verifyDomainFacts(spanForgery);
    const spanCaught = spanVerdict.state === "invalid" && spanVerdict.issues.some((issue) => issue.code === "facts-raw-hash-mismatch");
    if (spanCaught) pass("CONTROL-SPAN-HASH", "a one-character change to a fact's frozen bytes is `facts-raw-hash-mismatch` (a citation could not re-derive)");
    else fail("CONTROL-SPAN-HASH", "CONTROL-NOT-DETECTED", "an edited raw span was accepted");
  }

  if (injected("unmatched-link")) {
    fail("CONTROL-UNMATCHED-LINK", "CONTROL-INJECTED", "control `unmatched-link` was injected ON PURPOSE: the forgery was skipped, so this arm cannot pass");
  } else {
    const linkForgery = JSON.parse(JSON.stringify(bundle));
    const commitFamily = linkForgery.families.find((family) => family.source === "commit");
    const withLinks = commitFamily.items.find((item) => item.links.length > 0);
    if (!withLinks) fail("CONTROL-UNMATCHED-LINK", "FIXTURE-MISSING", "the fixture produced no linked commit");
    else {
      withLinks.links[0].targetId = "gap-not-in-selection";
      const linkVerdict = F.verifyDomainFacts(linkForgery);
      const linkCaught = linkVerdict.state === "invalid" && linkVerdict.issues.some((issue) => issue.code === "facts-link-target-unmatched");
      if (linkCaught) pass("CONTROL-UNMATCHED-LINK", "a commit link naming a task outside the frozen selection is `facts-link-target-unmatched`");
      else fail("CONTROL-UNMATCHED-LINK", "CONTROL-NOT-DETECTED", "a link to an unselected task was accepted");
    }
  }
} catch (err) {
  fail("CRITERION", "CRITERION-THREW", `${(err && err.stack) || String(err)}`);
} finally {
  output();
}

function sha256(text) {
  return crypto.createHash("sha256").update(String(text), "utf8").digest("hex");
}

function output() {
  const failed = arms.filter((arm) => arm.state === "fail");
  const skipped = arms.filter((arm) => arm.state === "not-evaluated");
  const passed = arms.filter((arm) => arm.state === "pass");
  if (WANT_JSON) {
    process.stdout.write(`${JSON.stringify({ verdict: failed.length > 0 ? "fail" : skipped.length > 0 ? "not-evaluated" : "pass", passed: passed.length, failed: failed.length, notEvaluated: skipped.length, arms }, null, 2)}\n`);
  } else {
    for (const arm of arms) {
      const marker = arm.state === "pass" ? "pass" : arm.state === "fail" ? "FAIL" : "not-evaluated";
      process.stdout.write(`[${marker}] ${arm.arm.padEnd(24)} ${arm.detail}\n`);
    }
    process.stdout.write(`\n${passed.length} passed, ${failed.length} failed, ${skipped.length} not-evaluated\n`);
  }
  cleanup();
  process.exit(failed.length > 0 ? 1 : skipped.length > 0 ? 3 : 0);
}
