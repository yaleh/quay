// @test-group serial
// fan-in-validated-candidate.test.mjs — tasks/gap-fanin-validated-candidate-outside-global-lock.
//
// THE PROTOCOL UNDER TEST. The develop-target mechanical fan-in splits into two halves:
//   LOCK OUTSIDE — build an isolated candidate from an EXPLICITLY RECORDED merge-target SHA, run every
//                  pre-landing gate + the full suite against it, then record {baseSha, candidateSha};
//   LOCK INSIDE  — take the global fan-in lock, re-read the merge target, and fast-forward ONLY if it is
//                  still at baseSha; the ff target is the verified candidateSha (never a branch tip).
//
// Coverage map (task ACs):
//   AC1 — positive fast-path: the candidate is built from the recorded develop SHA, all pre-landing
//         checks run against it (the suite finishes BEFORE the lock is acquired), the in-lock CAS
//         fast-forward's target SHA equals the verified candidate SHA exactly, and the merge target's
//         final TREE is item-for-item the verified tree.
//   AC2 — concurrent develop advance (deterministic seam): the old candidate's CAS REFUSES to land and
//         is marked invalidated; the retry must rebuild from the NEW tip and RE-RUN the suite (the old
//         verification is never reused as a pass).
//   AC3 — an unrelated concurrent candidate is never mistaken for the current one: only a record
//         matching (task, baseSha, candidateSha) may enter the CAS.
//   AC4 — a refused/invalidated landing never moves develop and keeps the candidate (worktree + branch
//         + ledger evidence) for a safe retry.
//   AC5 — the existing protections are NOT weakened: merge conflict, anti-drift, and the AC/DoD gate
//         each still refuse an unqualified landing (asserted here for merge-conflict + anti-drift; the
//         AC/DoD gate is pinned in worker-driver-fan-in-s07 AC3 with the same lock-outside shape).
//   AC6 — every test drives the REAL orchestration with a FAKE suite (`suiteCommand: bash -c …`); no
//         test starts the production full suite.
//
// Run:
//   scripts/test.sh plugin/test/fan-in-validated-candidate.test.mjs
//   node --test plugin/test/fan-in-validated-candidate.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

import { runMechanicalFanIn, readFanInLockHold } from "../scripts/worker-driver.ts";
import {
  candidateLedgerPath,
  checkCandidateCas,
  findValidatedCandidate,
  markCandidateInvalidated,
  readCandidateLedger,
  recordValidatedCandidate,
} from "../../packages/quay/src/fan-in/validated-candidate.ts";
import { ffMerge } from "../../packages/quay/src/fan-in/ff-merge.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const SCRIPTS_DIR = path.join(REPO_ROOT, "plugin", "scripts");
const SLOT_LIB = path.join(SCRIPTS_DIR, "suite-slot-lib.sh");
const FF_MERGE_MODULE = path.join(REPO_ROOT, "packages", "quay", "src", "fan-in", "ff-merge.ts");

const TASK = "gap-vc";

function git(cwd, ...args) {
  return spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8" });
}

function gitOut(cwd, ...args) {
  return git(cwd, ...args).stdout.trim();
}

function makeTmp(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `faninvc-${prefix}-`));
}

function taskBody(touches = ["docs/feature.md"]) {
  return [
    "---",
    `id: ${TASK}`,
    "title: validated candidate test",
    "status: ready",
    "labels: []",
    "extra: {}",
    "---",
    "## Proposal",
    "test",
    "## Plan",
    "test",
    "## Touches",
    ...touches.map((t) => `- ${t}`),
    `- tasks/${TASK}.md`,
    "## Acceptance Criteria",
    "- [x] AC1 landed",
    "## Definition of Done",
    "- [x] landed",
    "",
  ].join("\n");
}

/** hermetic repo + task worktree: develop carries the task file (ready, all ACs checked); the task
 *  branch carries one implementation commit (`opts.implFile`, default docs/feature.md). The main
 *  checkout is parked on a doc-only work branch so develop is unlocked (the ff is a pure ref update). */
function makeRepoWithWorktree(tag, opts = {}) {
  // `implFile` lets a test choose a CODE-face implementation instead of the doc-face default — the
  // delta classifier decides differently, and the suite-reuse path is only reachable with a non-empty
  // code delta. Use a non-`.ts` file (e.g. `src/app.mjs`): a `.ts` delta also wakes the fan-in's
  // ts-typecheck gate, which fails in a registry-less fixture and hides the step under test.
  const implFile = opts.implFile ?? "docs/feature.md";
  const base = makeTmp(tag);
  const repo = path.join(base, "repo");
  const worktree = path.join(base, "wt");
  fs.mkdirSync(repo, { recursive: true });
  git(repo, "init", "-q");
  git(repo, "config", "user.name", "faninvc-test");
  git(repo, "config", "user.email", "vc@example.com");
  git(repo, "branch", "-M", "develop");
  fs.mkdirSync(path.join(repo, "scripts"), { recursive: true });
  fs.writeFileSync(path.join(repo, "scripts", "test.sh"), "#!/usr/bin/env bash\nexit 0\n", "utf8");
  fs.mkdirSync(path.join(repo, "tasks"), { recursive: true });
  fs.writeFileSync(path.join(repo, "tasks", `${TASK}.md`), taskBody([implFile]), "utf8");
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", "base");
  git(repo, "worktree", "add", "-q", worktree, "-b", `task/${TASK}`);
  git(repo, "checkout", "-q", "-b", "develop-work");
  const implAbs = path.join(worktree, implFile);
  fs.mkdirSync(path.dirname(implAbs), { recursive: true });
  fs.writeFileSync(implAbs, "export const feature = 1;\n", "utf8");
  git(worktree, "add", "-A");
  git(worktree, "commit", "-q", "-m", "implement feature");
  return {
    base,
    repo,
    worktree,
    slotBase: path.join(base, "full-suite.lock"),
    capture: path.join(base, "suite.env"),
    runsLog: path.join(base, "suite-runs.log"),
  };
}

/** A counting FAKE suite (AC6): APPENDS one line per run so a retry's re-run is a counted fact, never a
 *  claim. (An append log, not a `>`-redirected counter: the redirect proved unobservable across the
 *  spawned suite — the append log is the reading that actually moves.) */
function countingSuite(runsLog) {
  return ["bash", "-c", `echo "SUITE-RUN" >> "${runsLog}"`];
}

function suiteRuns(runsLog) {
  try { return fs.readFileSync(runsLog, "utf8").split("\n").filter(Boolean).length; } catch { return 0; }
}

function mechOpts(m, runId, overrides = {}) {
  return {
    task: TASK,
    worktree: m.worktree,
    root: m.repo,
    runId,
    mergeTarget: "develop",
    forceSuite: true,
    scriptsDir: SCRIPTS_DIR,
    ffMergeModule: FF_MERGE_MODULE,
    slotBase: m.slotBase,
    slotLib: SLOT_LIB,
    silenceMs: 5000,
    suiteCapture: m.capture,
    suiteLogFile: path.join(m.base, `suite-${runId}.log`),
    suiteCommand: countingSuite(m.runsLog),
    scopedGateCommand: ["true"],
    docCheckCommand: ["true"],
    ...overrides,
  };
}

function ledgerOf(repo) {
  return readCandidateLedger(candidateLedgerPath(repo));
}

/** Advance `develop` WITHOUT touching any worktree (commit-tree + update-ref): the deterministic
 *  "another landing won the race" seam. */
function advanceDevelop(repo, message) {
  const tree = gitOut(repo, "rev-parse", "develop^{tree}");
  const commit = gitOut(
    repo,
    "-c", "user.name=race", "-c", "user.email=race@example.com",
    "commit-tree", tree, "-p", "develop", "-m", message,
  );
  git(repo, "update-ref", "refs/heads/develop", commit);
  return commit;
}

// ── AC1 — positive fast-path ─────────────────────────────────────────────────────────────────────────

test("AC1 — 锁外验证 + 锁内 CAS：candidate 由记录的 develop SHA 构建、全部检查对它跑、ff 目标 SHA = 已验证 candidate、最终树逐项相同", async () => {
  const m = makeRepoWithWorktree("ac1");
  try {
    // The base the candidate MUST be built from — read BEFORE the fan-in, from the merge target.
    const baseSha = gitOut(m.repo, "rev-parse", "develop");
    const r = await runMechanicalFanIn(mechOpts(m, "vc-ac1"));
    assert.equal(r.outcome, "landed", `fan-in must land (step=${r.step} reason=${r.reason})`);
    assert.equal(r.outcome === "landed" && r.landedSha, gitOut(m.repo, "rev-parse", "develop"));

    const led = ledgerOf(m.repo);
    assert.equal(led.state, "ok", `the validated-candidate ledger must exist (${led.state})`);
    const validated = led.records.filter((x) => x.event === "validated-candidate");
    const landings = led.records.filter((x) => x.event === "candidate-landed");
    assert.equal(validated.length, 1, "exactly one validated-candidate record for this fan-in");
    assert.equal(landings.length, 1, "exactly one candidate-landed record for this fan-in");
    const v = validated[0];
    const land = landings[0];

    // (a) the candidate was built from the EXPLICITLY RECORDED develop SHA.
    assert.equal(v.baseSha, baseSha, "the recorded base must be the develop tip the candidate was built from");
    assert.equal(v.mergeTarget, "develop");

    // (b) every pre-landing check ran against the candidate: the suite finished BEFORE the lock was taken.
    assert.ok(r.suiteFinishedEpoch !== null && r.lockAcquireEpoch !== null, "suite finish + lock acquire epochs must be recorded");
    assert.ok(r.suiteFinishedEpoch <= r.lockAcquireEpoch,
      `the suite must finish before the landing lock is taken (lock-outside verification): suite ${r.suiteFinishedEpoch} vs acquire ${r.lockAcquireEpoch}`);
    assert.ok(v.epoch <= r.lockAcquireEpoch, "the validated-candidate record is written before the lock is requested");

    // (c) the in-lock CAS fast-forwarded to EXACTLY the verified candidate.
    assert.equal(land.candidateSha, v.candidateSha, "the landing must name the verified candidate");
    assert.equal(land.landedSha, v.candidateSha, "the merge target must have become the verified candidate SHA");
    assert.equal(gitOut(m.repo, "rev-parse", "develop"), v.candidateSha, "develop must be at the verified candidate");
    assert.equal(r.landedSha, v.candidateSha, "the fan-in result's landedSha must be the verified candidate");

    // (d) the merge target's final TREE is the verified tree, item for item.
    const treeDiff = git(m.repo, "diff", "--name-status", v.candidateSha, "develop");
    assert.equal(treeDiff.status, 0, "git diff candidate..develop must be runnable");
    assert.equal(treeDiff.stdout.trim(), "", `the landed tree must be identical to the verified tree, got: ${treeDiff.stdout}`);
    assert.equal(gitOut(m.repo, "rev-parse", `${v.candidateSha}^{tree}`), gitOut(m.repo, "rev-parse", "develop^{tree}"),
      "candidate and develop must have the same tree object");

    // (e) the candidate contains the recorded base (it was BUILT FROM it, not rebased onto something else).
    assert.equal(git(m.repo, "merge-base", "--is-ancestor", baseSha, v.candidateSha).status, 0,
      "the recorded base must be an ancestor of the verified candidate");
  } finally {
    fs.rmSync(m.base, { recursive: true, force: true });
  }
});

// ── AC2 + AC4 — stale candidate on a concurrent develop advance; retry rebuilds + re-runs ───────────

test("AC2/AC4 — 并发 develop 前进：旧 candidate 的 CAS 拒绝落地并作废；重试从新 tip 重建、重跑 suite 后才落地（旧验证不复用）", async () => {
  // A CODE-face implementation (`.mjs`, so the fan-in ts-typecheck gate has nothing to judge) + NO forceSuite: the suite decision is the REAL one, so the retry's
  // re-run is decided by the stale-retry guard rather than by a forced suite.
  const m = makeRepoWithWorktree("ac2", { implFile: "src/app.mjs" });
  try {
    const baseSha = gitOut(m.repo, "rev-parse", "develop");
    // DETERMINISTIC CONCURRENCY SEAM: a wrapper module around the REAL ff-merge that advances develop
    // once, at the exact instant between verification and the in-lock CAS (AC6 — no timing races).
    const seam = path.join(m.base, "ff-merge-race-seam.mjs");
    fs.writeFileSync(seam, [
      `import { execFileSync } from "node:child_process";`,
      `import { ffMerge as realFfMerge } from ${JSON.stringify(FF_MERGE_MODULE)};`,
      `export async function ffMerge(args) {`,
      `  const base = args.validatedCandidate?.baseSha;`,
      `  const tip = execFileSync("git", ["-C", args.root, "rev-parse", "develop"], { encoding: "utf8" }).trim();`,
      `  if (base && tip === base) {`,
      `    const tree = execFileSync("git", ["-C", args.root, "rev-parse", "develop^{tree}"], { encoding: "utf8" }).trim();`,
      `    const commit = execFileSync("git", ["-C", args.root, "-c", "user.name=race", "-c", "user.email=race@example.com",`,
      `      "commit-tree", tree, "-p", "develop", "-m", "concurrent landing wins the race"], { encoding: "utf8" }).trim();`,
      `    execFileSync("git", ["-C", args.root, "update-ref", "refs/heads/develop", commit]);`,
      `  }`,
      `  return realFfMerge(args);`,
      `}`,
      "",
    ].join("\n"), "utf8");

    const first = await runMechanicalFanIn(mechOpts(m, "vc-ac2-first", { ffMergeModule: seam, forceSuite: false }));
    const advancedTip = gitOut(m.repo, "rev-parse", "develop");
    try {
      // (1) the old candidate was REFUSED, with its own step (⛔ not folded into the ff retry).
      assert.equal(first.outcome, "red", `a stale candidate must not land: ${JSON.stringify({ step: first.step, reason: first.reason })}`);
      assert.equal(first.step, "validated-candidate-stale", `stale candidate must have its own step, got ${first.step}`);
      assert.match(first.reason ?? "", /NOT reusable|not reusable|rebuild/i, "the refusal must say the old verification cannot be reused");

      // (2) develop did NOT move to the stale candidate — it stayed at the winning tip.
      const afterRefusal = gitOut(m.repo, "rev-parse", "develop");
      assert.equal(afterRefusal, advancedTip, "a refused CAS must not move develop");
      assert.notEqual(afterRefusal, first.landedSha ?? "unset", "no landed sha may be reported for a refusal");

      // (3) the candidate is INVALIDATED in the ledger, with the observed tip (evidence, AC4).
      const led = ledgerOf(m.repo);
      const invalidated = led.records.filter((x) => x.event === "candidate-invalidated");
      assert.equal(invalidated.length, 1, "the stale candidate must be marked invalidated");
      assert.equal(invalidated[0].observedTip, advancedTip, "the invalidation records the tip it observed");
      assert.ok(invalidated[0].reason.includes("base-advanced") || /base-advanced/.test(invalidated[0].reason), `reason must name the advance: ${invalidated[0].reason}`);
      const firstCandidate = led.records.find((x) => x.event === "validated-candidate");
      assert.equal(firstCandidate.baseSha, baseSha, "the first candidate was built from the ORIGINAL base");

      // (4) AC4 — the retry evidence is intact: worktree + task branch + the validated record.
      assert.equal(git(m.repo, "worktree", "list", "--porcelain").stdout.includes(`task/${TASK}`), true,
        "a refused landing must keep the worktree (the retry evidence)");
      assert.equal(git(m.repo, "rev-parse", "--verify", "--quiet", `refs/heads/task/${TASK}`).status, 0,
        "a refused landing must keep the task branch");
      // the lock WAS taken for the landing attempt and released: a clean acquire→release pair.
      const hold = readFanInLockHold(m.repo, TASK, "vc-ac2-first");
      assert.ok(hold.lockAcquireEpoch !== null && hold.lockReleaseEpoch !== null, "the landing lock must be released on the refusal path");

      // (5) RETRY (real ff-merge, no seam): rebuild from the NEW tip and RE-RUN the suite.
      assert.equal(suiteRuns(m.runsLog), 1, "the first attempt ran the suite once");
      const second = await runMechanicalFanIn(mechOpts(m, "vc-ac2-second", { forceSuite: false }));
      assert.equal(second.outcome, "landed", `the retry must land (step=${second.step} reason=${second.reason})`);
      assert.equal(suiteRuns(m.runsLog), 2, "the retry must RE-RUN the suite — the previous verification must not be reused");
      // …and the reason is attributable: the run says WHY it re-ran, rather than looking like a
      // generic code delta. Without the stale-retry guard this run would have taken the
      // doc/inert-advance reuse path (skip suite) and the counter would still read 1.
      const log = path.join(m.repo, ".quay", `fan-in-${TASK}-vc-ac2-second.log`);
      const deltaStep = fs.readFileSync(log, "utf8").trim().split("\n").filter(Boolean)
        .map((l) => JSON.parse(l)).find((l) => l.step === "delta");
      assert.match(deltaStep.reason ?? "", /stale-candidate retry/, `the delta decision must name the stale retry: ${deltaStep.reason}`);

      const led2 = ledgerOf(m.repo);
      const validated2 = led2.records.filter((x) => x.event === "validated-candidate");
      assert.equal(validated2.length, 2, "the retry records a NEW validated candidate");
      const rebuild = validated2[1];
      assert.equal(rebuild.baseSha, advancedTip, "the rebuilt candidate's base is the NEW develop tip");
      assert.notEqual(rebuild.candidateSha, firstCandidate.candidateSha, "the rebuilt candidate is a DIFFERENT commit");
      assert.equal(gitOut(m.repo, "rev-parse", "develop"), rebuild.candidateSha, "the retry landed its verified candidate");
      assert.equal(git(m.repo, "merge-base", "--is-ancestor", advancedTip, rebuild.candidateSha).status, 0,
        "the rebuilt candidate contains the new tip");

      const landings = led2.records.filter((x) => x.event === "candidate-landed");
      assert.equal(landings.length, 1, "only the rebuilt candidate landed");
      assert.equal(landings[0].candidateSha, rebuild.candidateSha);
      assert.equal(landings[0].landedSha, rebuild.candidateSha);
      // The stale candidate never produced a landing record.
      assert.equal(landings.some((x) => x.candidateSha === firstCandidate.candidateSha), false,
        "the invalidated candidate must never appear as landed");
    } finally {
      fs.rmSync(m.base, { recursive: true, force: true });
    }
  } catch (e) {
    fs.rmSync(m.base, { recursive: true, force: true });
    throw e;
  }
});

// ── AC3 — an unrelated concurrent candidate is never admitted ───────────────────────────────────────

test("AC3 — 无关 candidate 不被误认：只有 (task, baseSha, candidateSha) 全匹配的记录可进入 CAS", async () => {
  // Pure: the matcher is exact on all three fields (⛔ not "any record for this task").
  const records = [
    { event: "validated-candidate", task: "t1", baseSha: "aaa", candidateSha: "bbb", epoch: 1 },
    { event: "validated-candidate", task: "t2", baseSha: "aaa", candidateSha: "bbb", epoch: 2 },
  ];
  assert.notEqual(findValidatedCandidate(records, { task: "t1", baseSha: "aaa", candidateSha: "bbb" }), null);
  assert.equal(findValidatedCandidate(records, { task: "t1", baseSha: "zzz", candidateSha: "bbb" }), null, "a different BASE must not match");
  assert.equal(findValidatedCandidate(records, { task: "t1", baseSha: "aaa", candidateSha: "ccc" }), null, "a different CANDIDATE must not match");
  assert.equal(findValidatedCandidate(records, { task: "t3", baseSha: "aaa", candidateSha: "bbb" }), null, "another task's record must not match");

  // Real: a landing whose candidate has no matching record is REFUSED and moves nothing.
  const m = makeRepoWithWorktree("ac3");
  try {
    const baseSha = gitOut(m.repo, "rev-parse", "develop");
    const taskTip = gitOut(m.worktree, "rev-parse", "HEAD");
    // A decoy candidate built from the SAME base (an unrelated concurrent fan-in's verified object).
    const decoy = gitOut(
      m.repo, "-c", "user.name=decoy", "-c", "user.email=decoy@example.com",
      "commit-tree", `${baseSha}^{tree}`, "-p", baseSha, "-m", "unrelated candidate",
    );
    // The certificate the ff gate reads: the candidate IS the suite head (delta suite_head..tip empty).
    fs.writeFileSync(m.capture, `full_suite_ran=true\nsuite_exit=0\nsuite_head=${taskTip}\n`, "utf8");
    recordValidatedCandidate(candidateLedgerPath(m.repo), {
      task: TASK, mergeTarget: "develop", baseSha, candidateSha: decoy, suiteHead: taskTip, worktree: m.worktree, runId: "decoy-run",
    });

    const refused = await ffMerge({
      task: TASK, root: m.repo, mergeTarget: "develop", worktree: m.worktree,
      suiteCapture: m.capture, scriptsDir: SCRIPTS_DIR, token: randomUUID(), lockWaitSecs: 10,
      validatedCandidate: { baseSha, candidateSha: taskTip },
    });
    assert.equal(refused.code, 4, `an unrelated candidate must be refused (stderr: ${refused.stderr})`);
    assert.match(refused.stderr, /no-matching-validated-candidate/, "the refusal must name the missing record");
    assert.equal(gitOut(m.repo, "rev-parse", "develop"), baseSha, "the merge target must not move");

    // Positive control in the SAME repo: record the REAL candidate ⇒ the very same call lands it.
    recordValidatedCandidate(candidateLedgerPath(m.repo), {
      task: TASK, mergeTarget: "develop", baseSha, candidateSha: taskTip, suiteHead: taskTip, worktree: m.worktree, runId: "real-run",
    });
    const landed = await ffMerge({
      task: TASK, root: m.repo, mergeTarget: "develop", worktree: m.worktree,
      suiteCapture: m.capture, scriptsDir: SCRIPTS_DIR, token: randomUUID(), lockWaitSecs: 10,
      validatedCandidate: { baseSha, candidateSha: taskTip },
    });
    assert.equal(landed.code, 0, `the matching candidate must land (stderr: ${landed.stderr})`);
    assert.equal(landed.landedSha, taskTip, "the landing SHA is the verified candidate");
    assert.equal(gitOut(m.repo, "rev-parse", "develop"), taskTip, "develop is now the verified candidate");
  } finally {
    fs.rmSync(m.base, { recursive: true, force: true });
  }
});

// ── AC5 — existing protections are not weakened ────────────────────────────────────────────────────

test("AC5 — develop ref 保护未弱化：已验证 candidate 不含 base（非 fast-forward）⇒ 拒，develop 不前进、历史不被改写", async () => {
  const m = makeRepoWithWorktree("ac5-ref");
  try {
    const baseSha = gitOut(m.repo, "rev-parse", "develop");
    const taskTip = gitOut(m.worktree, "rev-parse", "HEAD");
    // develop moves to a SIBLING of the task branch's base ⇒ the task tip does not descend from it.
    const sibling = gitOut(
      m.repo, "-c", "user.name=sib", "-c", "user.email=sib@example.com",
      "commit-tree", `${baseSha}^{tree}`, "-p", baseSha, "-m", "sibling landing",
    );
    git(m.repo, "update-ref", "refs/heads/develop", sibling);
    fs.writeFileSync(m.capture, `full_suite_ran=true\nsuite_exit=0\nsuite_head=${taskTip}\n`, "utf8");
    // A record that (wrongly) claims the sibling tip as the candidate's base.
    recordValidatedCandidate(candidateLedgerPath(m.repo), {
      task: TASK, mergeTarget: "develop", baseSha: sibling, candidateSha: taskTip, suiteHead: taskTip, worktree: m.worktree, runId: "nonff",
    });
    const refused = await ffMerge({
      task: TASK, root: m.repo, mergeTarget: "develop", worktree: m.worktree,
      suiteCapture: m.capture, scriptsDir: SCRIPTS_DIR, token: randomUUID(), lockWaitSecs: 10,
      validatedCandidate: { baseSha: sibling, candidateSha: taskTip },
    });
    assert.equal(refused.code, 4, `a non-fast-forward landing must be refused (stderr: ${refused.stderr})`);
    assert.match(refused.stderr, /candidate-does-not-contain-base/, "the refusal must name the non-ff shape (not the stale-base shape)");
    assert.equal(gitOut(m.repo, "rev-parse", "develop"), sibling, "develop must NOT be rewritten to a non-descendant");
    assert.notEqual(git(m.repo, "merge-base", "--is-ancestor", sibling, taskTip).status, 0, "fixture sanity: the two tips really diverged");
  } finally {
    fs.rmSync(m.base, { recursive: true, force: true });
  }
});

test("AC5 — anti-drift Touches 闸未弱化：改动 Touches 之外的文件 ⇒ red，develop 不动、无落地记录", async () => {
  const m = makeRepoWithWorktree("ac5-anti");
  try {
    const baseSha = gitOut(m.repo, "rev-parse", "develop");
    // A stray file OUTSIDE the task's declared ## Touches (docs/feature.md, tasks/<id>.md).
    fs.mkdirSync(path.join(m.worktree, "src"), { recursive: true });
    fs.writeFileSync(path.join(m.worktree, "src", "stray.ts"), "export const x = 1;\n", "utf8");
    git(m.worktree, "add", "-A");
    git(m.worktree, "commit", "-q", "-m", "stray write outside Touches");

    const r = await runMechanicalFanIn(mechOpts(m, "vc-ac5-anti"));
    assert.equal(r.outcome, "red", "a write outside ## Touches must be refused");
    assert.ok(["anti-drift", "anti-drift-land"].includes(r.step), `expected an anti-drift refusal, got ${r.step}`);
    assert.equal(gitOut(m.repo, "rev-parse", "develop"), baseSha, "a refused landing must not move develop");
    const led = ledgerOf(m.repo);
    assert.equal(led.records.some((x) => x.event === "candidate-landed"), false, "no landing record for a refused landing");
  } finally {
    fs.rmSync(m.base, { recursive: true, force: true });
  }
});

test("AC5 — merge 冲突闸未弱化：develop 与任务分支改同一文件 ⇒ red，develop 不动", async () => {
  const m = makeRepoWithWorktree("ac5-conflict");
  try {
    const baseSha = gitOut(m.repo, "rev-parse", "develop");
    git(m.repo, "checkout", "-q", "develop");
    fs.mkdirSync(path.join(m.repo, "docs"), { recursive: true });
    fs.writeFileSync(path.join(m.repo, "docs", "feature.md"), "# develop side conflict\n", "utf8");
    git(m.repo, "add", "-A");
    git(m.repo, "commit", "-q", "-m", "develop advances on the same file");
    const advanced = gitOut(m.repo, "rev-parse", "develop");
    git(m.repo, "checkout", "-q", "develop-work");

    const r = await runMechanicalFanIn(mechOpts(m, "vc-ac5-conflict"));
    assert.equal(r.outcome, "red");
    assert.equal(r.step, "merge-develop", `a merge conflict must be refused at merge-develop, got ${r.step}`);
    assert.equal(gitOut(m.repo, "rev-parse", "develop"), advanced, "a conflicted merge must not move develop");
    assert.notEqual(baseSha, advanced, "fixture sanity: develop really advanced");
    // ⛔ and the conflict path never acquired the landing lock (verification is outside it).
    assert.equal(r.lockAcquireEpoch, null, "a pre-landing failure holds no lock");
  } finally {
    fs.rmSync(m.base, { recursive: true, force: true });
  }
});

// ── AC6 — protocol unit tests (three-state carriers, three-valued CAS) ──────────────────────────────

test("AC6 — ledger 三态读取（absent / unreadable / ok+malformed）且 CAS 判定三值，不与「合格」共用取值", () => {
  const dir = makeTmp("unit");
  try {
    const ledger = path.join(dir, "ledger.jsonl");
    // absent
    assert.equal(readCandidateLedger(ledger).state, "absent");
    // ok with a malformed line
    fs.writeFileSync(ledger, `${JSON.stringify({ event: "validated-candidate", task: "t", baseSha: "a", candidateSha: "b", epoch: 5 })}\n{not-json}\n`, "utf8");
    const ok = readCandidateLedger(ledger);
    assert.equal(ok.state, "ok");
    assert.equal(ok.malformed, 1, "the malformed line is counted, not silently dropped");
    assert.equal(ok.records.length, 1);

    const rec = findValidatedCandidate(ok.records, { task: "t", baseSha: "a", candidateSha: "b" });
    assert.notEqual(rec, null);
    // CAS: matching base ⇒ land; advanced base ⇒ refuse; unreadable tip ⇒ refuse but NOT-EVALUATED.
    assert.deepEqual(checkCandidateCas(rec, "a"), { ok: true, evaluated: true, reason: "base-sha-unchanged" });
    const advanced = checkCandidateCas(rec, "c");
    assert.equal(advanced.ok, false);
    assert.equal(advanced.evaluated, true);
    const unreadable = checkCandidateCas(rec, null);
    assert.equal(unreadable.ok, false, "an unreadable tip must refuse (缺值 = 未查)");
    assert.equal(unreadable.evaluated, false, "…and must be distinguishable from a judged advance (硬规则 3b)");
    const noRecord = checkCandidateCas(null, "a");
    assert.equal(noRecord.ok, false, "no validated record ⇒ no landing");
    assert.equal(noRecord.reason, "no-matching-validated-candidate");

    // unreadable (a directory where the file should be)
    fs.mkdirSync(path.join(dir, "as-dir"), { recursive: true });
    fs.mkdirSync(path.join(dir, "as-dir", "ledger.jsonl"), { recursive: true });
    assert.equal(readCandidateLedger(path.join(dir, "as-dir", "ledger.jsonl")).state, "unreadable");

    // invalidation record carries the observed tip
    const inv = markCandidateInvalidated(ledger, {
      task: "t", mergeTarget: "develop", baseSha: "a", candidateSha: "b", observedTip: "c", reason: "base-advanced",
    });
    assert.equal(inv.ok, true);
    const after = readCandidateLedger(ledger);
    const invRec = after.records.find((x) => x.event === "candidate-invalidated");
    assert.equal(invRec.observedTip, "c");
    assert.equal(invRec.candidateSha, "b");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ── P1-4 — 惰性推进（簿记）不得把已验证的 candidate 判死 ────────────────────────────────────
// 缺陷：CAS 只接受 `observedTip === baseSha`，于是 develop 在 suite 期间收到的【任何】提交都让候选作废
// ——包括驱动自己写的 `tasks/*.md`（实测 2026-12-14：6 次 base-advanced 全部只含 tasks/*.md，分类器
// 对每一份都判惰性；develop 当时约每 3.5 分钟一条、96% 是簿记，而 suite 要 15–16 分钟 ⇒ 几乎必然作废，
// 且每次作废又写一条簿记提交，形成正反馈）。
// 判据：① 惰性推进 ⇒ 锁内把 observedTip 合进 candidate 后落地，且推进被保留（⛔ 不是丢弃重写）；
//      ② 非惰性（代码）推进 ⇒ 仍然 code 4 拒绝（既有保护未被弱化，能取假）。

test("P1-4 — 惰性 base 推进（仅 tasks/*.md）⇒ 锁内重合并后落地，推进被保留且账本成对", async () => {
  const m = makeRepoWithWorktree("p14-inert", { implFile: "src/app.mjs" });
  try {
    const baseSha = gitOut(m.repo, "rev-parse", "develop");
    const taskTip = gitOut(m.worktree, "rev-parse", "HEAD");
    // develop advances by a BOOKKEEPING commit only (a sibling task file) — the exact production shape.
    const adv = path.join(m.base, "adv");
    assert.equal(git(m.repo, "worktree", "add", "-q", adv, "develop").status, 0);
    fs.writeFileSync(path.join(adv, "tasks", "other-task.md"), "---\nid: other-task\nstatus: todo\n---\n", "utf8");
    git(adv, "add", "-A");
    git(adv, "commit", "-q", "-m", "tasks: other-task state");
    const advancedTip = gitOut(adv, "rev-parse", "HEAD");
    assert.notEqual(advancedTip, baseSha, "fixture sanity: develop really advanced");
    // develop must not stay checked out anywhere: a ref update to a branch that IS checked out is
    // refused by receive.denyCurrentBranch (the production push would hit the same wall).
    assert.equal(git(m.repo, "worktree", "remove", adv).status, 0);

    fs.writeFileSync(m.capture, `full_suite_ran=true\nsuite_exit=0\nsuite_head=${taskTip}\n`, "utf8");
    recordValidatedCandidate(candidateLedgerPath(m.repo), {
      task: TASK, mergeTarget: "develop", baseSha, candidateSha: taskTip, suiteHead: taskTip, worktree: m.worktree, runId: "inert-advance",
    });

    const landed = await ffMerge({
      task: TASK, root: m.repo, mergeTarget: "develop", worktree: m.worktree,
      suiteCapture: m.capture, scriptsDir: SCRIPTS_DIR, token: randomUUID(), lockWaitSecs: 10,
      validatedCandidate: { baseSha, candidateSha: taskTip },
    });
    assert.equal(landed.code, 0, `惰性推进必须落地（stderr: ${landed.stderr}）`);
    const tip = gitOut(m.repo, "rev-parse", "develop");
    assert.notEqual(tip, taskTip, "落地的不是原 candidate（锁内做了重合并，⛔ 丢弃推进）");
    assert.equal(git(m.repo, "merge-base", "--is-ancestor", advancedTip, tip).status, 0,
      "推进必须被保留（落地对象包含 observedTip）");
    assert.equal(git(m.repo, "merge-base", "--is-ancestor", taskTip, tip).status, 0,
      "已验证的 candidate 必须被包含（无历史重写）");
    assert.match(landed.stderr, /inert/i, "判词必须说明这是惰性推进的恢复（可归因）");

    // 账本成对且身份一致：新的 validated-candidate + 匹配的 candidate-landed（协议审计据此判 A）。
    const records = ledgerOf(m.repo).records;
    const lastValidated = [...records].reverse().find((x) => x.event === "validated-candidate");
    const lastLanded = [...records].reverse().find((x) => x.event === "candidate-landed");
    assert.equal(lastValidated.baseSha, advancedTip, "新 candidate 的 base 就是 observedTip");
    assert.equal(lastValidated.candidateSha, tip, "新 candidate 的 sha 就是落地对象");
    assert.equal(lastLanded.candidateSha, tip);
    assert.equal(lastLanded.landedSha, tip, "landedSha === candidateSha（协议审计的 A 判据）");
  } finally {
    fs.rmSync(m.base, { recursive: true, force: true });
  }
});

test("P1-4（能取假）— 非惰性 base 推进（代码）仍 code 4 拒绝：develop 不动、候选作废", async () => {
  const m = makeRepoWithWorktree("p14-code", { implFile: "src/app.mjs" });
  try {
    const baseSha = gitOut(m.repo, "rev-parse", "develop");
    const taskTip = gitOut(m.worktree, "rev-parse", "HEAD");
    const adv = path.join(m.base, "adv");
    assert.equal(git(m.repo, "worktree", "add", "-q", adv, "develop").status, 0);
    fs.mkdirSync(path.join(adv, "src"), { recursive: true });
    fs.writeFileSync(path.join(adv, "src", "other.mjs"), "export const other = 1;\n", "utf8");
    git(adv, "add", "-A");
    git(adv, "commit", "-q", "-m", "feat: unrelated code");
    const advancedTip = gitOut(adv, "rev-parse", "HEAD");
    assert.equal(git(m.repo, "worktree", "remove", adv).status, 0);

    fs.writeFileSync(m.capture, `full_suite_ran=true\nsuite_exit=0\nsuite_head=${taskTip}\n`, "utf8");
    recordValidatedCandidate(candidateLedgerPath(m.repo), {
      task: TASK, mergeTarget: "develop", baseSha, candidateSha: taskTip, suiteHead: taskTip, worktree: m.worktree, runId: "code-advance",
    });

    const refused = await ffMerge({
      task: TASK, root: m.repo, mergeTarget: "develop", worktree: m.worktree,
      suiteCapture: m.capture, scriptsDir: SCRIPTS_DIR, token: randomUUID(), lockWaitSecs: 10,
      validatedCandidate: { baseSha, candidateSha: taskTip },
    });
    assert.equal(refused.code, 4, `代码推进必须仍然拒绝（stderr: ${refused.stderr}）`);
    assert.match(refused.stderr, /base-advanced/, "判词仍点名 base-advanced");
    assert.match(refused.stderr, /REBUILD the candidate/, "语义不变：必须从新 tip 重建并重跑");
    assert.equal(gitOut(m.repo, "rev-parse", "develop"), advancedTip, "develop 不得被改写");
    assert.equal(gitOut(m.worktree, "rev-parse", "HEAD"), taskTip, "worktree 不得被合入（拒绝路径零副作用）");
    const records = ledgerOf(m.repo).records;
    assert.equal(records.some((x) => x.event === "candidate-invalidated"), true, "候选被作废（证据保留）");
    assert.equal(records.some((x) => x.event === "candidate-landed"), false, "拒绝不得留下落地记录");
  } finally {
    fs.rmSync(m.base, { recursive: true, force: true });
  }
});
