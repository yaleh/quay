// @test-group serial
// develop-red-set.test.mjs — gap-develop-red-set-writer
//
// WHAT IS UNDER TEST: `.quay/develop-red-set.json`, the **current develop red-signature set** — the
// mechanical "this red has DISAPPEARED" signal that the cockpit rescue path needs.
//
// THE DEFECT THE CARRIER EXISTS FOR: `.quay/baseline-red-rounds.jsonl` is append-only and per-task
// ("this task saw this red"), so it can never express "red X is gone from develop". A rescue candidate
// must not be re-dispatched on an LLM's guess that a blocker is fixed (measured AUC 0.557, no
// zero-false-positive threshold) — it needs a reading.
//
// THE MECHANISM (three parts, all here):
//   · observe  — `worker-fan-in.ts` projects the baseline A/B's parse onto `DevelopRedObservation`
//                (pure data, carried on the fan-in result);
//   · maintain — `maintainDevelopRedSet` (pure): red ⇒ upsert by `<file>::<test name>`; green-and-
//                actually-run-and-develop-advanced ⇒ remove; anything less ⇒ keep (hard rule 3b);
//   · write    — `worker-driver.ts`'s `--mechanical-fan-in` entry is the ONLY writer (AC4).
//
// FALSIFIABILITY: every "removal" claim below has a paired negative control that keeps the key —
// a file that was not re-run this round, and a develop that did not advance. If removal were a blanket
// "not observed ⇒ gone", those two arms would flip red.
//
// Run:
//   node --test plugin/test/develop-red-set.test.mjs
//   bash scripts/test.sh --for-task gap-develop-red-set-writer --allow-thin

import { test } from "node:test";
import { FIXTURE_SUITE_SILENCE_MS } from "./helpers/fixture-silence-budget.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

import {
  runMechanicalFanIn,
  parseFailureSignatures,
  developRedPoints,
  developRedKey,
  developRedSetView,
  maintainDevelopRedSet,
  markDevelopRedNotEvaluated,
  readDevelopRedSet,
  writeDevelopRedSet,
  DEVELOP_RED_SET_REL,
  DEVELOP_RED_PRIORITY_THRESHOLDS,
  advanceDevelopRedReading,
  carryDevelopRedReading,
  developRedPrioritySignal,
  developRedPriorityTaskSpec,
  minutesBetween,
  markDevelopRedGreenRoundNoObservation,
  fileDevelopRedPriorityTask,
} from "../scripts/worker-fan-in.ts";
import { applyDevelopRedObservation, greenRoundWithoutDevelopObservation, developRedCarrierApplicability } from "../scripts/worker-driver.ts";
// The FILED BODY is judged by these two shipped judges — imported, never re-implemented (a private
// copy of the `（待外部）` predicate would be exactly the drift this test exists to catch).
import { isExternalVerificationItem } from "../scripts/ready-pool-check.ts";
import { flipAcGateVerdict } from "../scripts/fan-in-ac-completion-gate.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..", "..");
const FF_MERGE_MODULE = path.join(REPO, "packages", "quay", "src", "fan-in", "ff-merge.ts");
const SLOT_LIB = path.join(REPO, "plugin", "scripts", "suite-slot-lib.sh");
const SCRIPTS = path.join(REPO, "plugin", "scripts");

const CODE_FILE = "src/feature.js";

// ── log fixtures (same shapes the real parser sees) ─────────────────────────────────────────────────
/** `__PERFILE__` marker + AssertionError (file-level red, assertion BODY carries the numbers). */
function redLog(file, assertion) {
  return `__PERFILE__ duration_ms=1 ${file} passed=false end_ms=1\n  AssertionError [ERR_ASSERTION]: ${assertion}\n`;
}
/** node spec reporter: `test at <file>:N:C` + `✖ <test name> (<ms>)`. */
function specLog(file, names) {
  return names.map((n) => `test at ${file}:10:1\n✖ ${n} (12.5ms)\n`).join("");
}
function emit(log, code) {
  const args = log.split("\n").map((l) => `'${l.replace(/'/g, `'\\''`)}'`).join(" ");
  return ["bash", "-c", `printf '%s\\n' ${args}; exit ${code}`];
}
function tmpRoot(tag) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `devredset-${tag}-`));
}
function obs({ develop, evaluatedAt, task = "gap-fixture-task", points = [], evaluatedFiles = [], baseRef }) {
  // `baseRef` 是本轮基线树起自的 ref（`mergeTarget`）。缺省省略键 = 旧观测形状（出处未知）。
  return { state: "evaluated", develop, evaluatedAt, task, points, evaluatedFiles, ...(baseRef === undefined ? {} : { baseRef }) };
}
function pt(file, name, signature = name) {
  return { key: `${file}::${name}`, file, signature };
}

// ════════════════════════════════════════════════════════════════════════════════════════════════════
// AC1 — the carrier has the contracted shape (develop / evaluatedAt / reds[] with every field)
// ════════════════════════════════════════════════════════════════════════════════════════════════════
test("AC1 — the written carrier carries develop / evaluatedAt / reds[] with every contracted field", () => {
  const root = tmpRoot("shape");
  const set = maintainDevelopRedSet(null, obs({
    develop: "a".repeat(40), evaluatedAt: "2026-10-27T00:00:00.000Z",
    points: [pt("plugin/test/a.test.mjs", "AC1 — first")],
    evaluatedFiles: ["plugin/test/a.test.mjs"],
  }), { developAdvanced: true });
  assert.deepEqual(set.reds[0], {
    key: "plugin/test/a.test.mjs::AC1 — first",
    files: ["plugin/test/a.test.mjs"],
    firstSeenAt: "2026-10-27T00:00:00.000Z",
    lastSeenAt: "2026-10-27T00:00:00.000Z",
    blockedTasks: ["gap-fixture-task"],
    lastSignature: "AC1 — first",
  });
  // …and it survives a real disk round-trip at the contracted path.
  const res = applyDevelopRedObservation({ root, observation: obs({
    develop: "a".repeat(40), evaluatedAt: "2026-10-27T00:00:00.000Z",
    points: [pt("plugin/test/a.test.mjs", "AC1 — first")],
    evaluatedFiles: ["plugin/test/a.test.mjs"],
  }) });
  assert.equal(res.written, true, `write failed: ${res.reason}`);
  const file = path.join(root, DEVELOP_RED_SET_REL);
  assert.ok(fs.existsSync(file), `carrier must exist at ${DEVELOP_RED_SET_REL}`);
  const raw = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(typeof raw.develop, "string");
  assert.equal(typeof raw.evaluatedAt, "string");
  assert.ok(Array.isArray(raw.reds) && raw.reds.length === 1);
  for (const k of ["key", "files", "firstSeenAt", "lastSeenAt", "blockedTasks", "lastSignature"]) {
    assert.ok(k in raw.reds[0], `reds[] entry is missing ${k}`);
  }
  // The reader agrees (three-valued: present-and-valid ⇒ evaluated:true).
  const read = readDevelopRedSet(root);
  assert.equal(read.evaluated, true);
  assert.deepEqual(read.set, set);
  fs.rmSync(root, { recursive: true, force: true });
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════
// AC2 — the key is `<test file>::<test name>`; the assertion body only goes into lastSignature
// ════════════════════════════════════════════════════════════════════════════════════════════════════
test("AC2 — key = file::test name; the assertion body (ratchet numbers) never enters the key, only lastSignature", () => {
  // (a) spec reporter: the test name IS the identity — the duration must not survive into the key.
  const spec = parseFailureSignatures(specLog("plugin/test/x.test.mjs", ["AC3 — gate is closed"]), "/wt");
  assert.equal(spec.evaluated, true);
  const specPoints = developRedPoints(spec.signatures);
  assert.deepEqual(specPoints.map((p) => p.key), ["plugin/test/x.test.mjs::AC3 — gate is closed"]);
  assert.doesNotMatch(specPoints[0].key, /12\.5ms/, "the duration must never reach the identity");

  // (b) file-level marker: the assertion body ("1642→1688") is a NUMBER that moves between rounds, so it
  // must live in lastSignature only. Were it part of the key, a still-red ratchet would look like
  // "old key gone + new key arrived" ⇒ a false re-dispatch (the exact failure this AC protects).
  const marker = parseFailureSignatures(
    redLog("plugin/test/ratchet.test.mjs", "expected 1642 to equal 1688"), "/wt",
  );
  assert.equal(marker.evaluated, true);
  const mPoints = developRedPoints(marker.signatures);
  assert.deepEqual(mPoints.map((p) => p.key), ["plugin/test/ratchet.test.mjs::"]);
  assert.match(mPoints[0].signature, /1642 to equal 1688/, "the body must be preserved as the reference field");
  assert.doesNotMatch(mPoints[0].key, /1642|1688/, "the assertion body must NOT be part of the key");

  // (c) the same test name with a DIFFERENT error code keeps ONE key (code is reference, not identity).
  const withCode = parseFailureSignatures(
    "test at plugin/test/y.test.mjs:1:1\n✖ AC5 — boom (3ms)\n  code: 'ERR_STRING_TOO_LONG'\n", "/wt",
  );
  assert.equal(withCode.evaluated, true);
  assert.deepEqual(developRedPoints(withCode.signatures).map((p) => p.key), ["plugin/test/y.test.mjs::AC5 — boom"]);
  assert.match(developRedPoints(withCode.signatures)[0].signature, /code: ERR_STRING_TOO_LONG/);
  assert.equal(
    developRedKey({ file: "f.mjs", text: "AC5 — boom [code: ERR_OTHER]", name: "AC5 — boom" }),
    developRedKey({ file: "f.mjs", text: "AC5 — boom", name: "AC5 — boom" }),
  );
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════
// AC3 — red ⇒ upsert; green (actually re-run on develop, develop advanced) ⇒ remove; no stale keys
//        …with BOTH negative controls (file not re-run / develop not advanced ⇒ keep)
// ════════════════════════════════════════════════════════════════════════════════════════════════════
test("AC3 — red upserts the key; a real green removes it (and the file stops carrying it)", () => {
  const root = tmpRoot("maint");
  const D1 = "1".repeat(40);
  const D2 = "2".repeat(40);
  const k1 = pt("plugin/test/a.test.mjs", "AC1 — a");
  const k2 = pt("plugin/test/b.test.mjs", "AC2 — b");

  // round 1 — develop has two reds.
  let res = applyDevelopRedObservation({ root, observation: obs({
    develop: D1, evaluatedAt: "2026-10-27T00:00:00.000Z", points: [k1, k2],
    evaluatedFiles: ["plugin/test/a.test.mjs", "plugin/test/b.test.mjs"],
  }) });
  assert.equal(res.written, true);
  assert.equal(res.reds, 2);

  // round 2 — same develop, both still red: still two, lastSeenAt moves, firstSeenAt does not.
  res = applyDevelopRedObservation({ root, observation: obs({
    develop: D1, evaluatedAt: "2026-10-27T01:00:00.000Z", points: [k1, k2],
    evaluatedFiles: ["plugin/test/a.test.mjs", "plugin/test/b.test.mjs"],
  }) });
  let cur = readDevelopRedSet(root).set;
  assert.equal(cur.reds.length, 2);
  assert.equal(cur.reds[0].firstSeenAt, "2026-10-27T00:00:00.000Z");
  assert.equal(cur.reds[0].lastSeenAt, "2026-10-27T01:00:00.000Z");

  // round 3 — develop advanced, a.test.mjs was re-run and is green there ⇒ its key is REMOVED.
  res = applyDevelopRedObservation({
    root,
    observation: obs({
      develop: D2, evaluatedAt: "2026-10-27T02:00:00.000Z", points: [k2],
      evaluatedFiles: ["plugin/test/a.test.mjs", "plugin/test/b.test.mjs"],
    }),
    isAncestor: (a, b) => a === D1 && b === D2,
  });
  assert.equal(res.written, true);
  cur = readDevelopRedSet(root).set;
  assert.deepEqual(cur.reds.map((e) => e.key), [k2.key], "the disappeared key must be gone from the file");
  assert.equal(cur.develop, D2);
  fs.rmSync(root, { recursive: true, force: true });
});

test("AC3 negative control (file not re-run) — a key whose file was NOT evaluated this round is KEPT", () => {
  const D1 = "1".repeat(40);
  const D2 = "2".repeat(40);
  const k1 = pt("plugin/test/a.test.mjs", "AC1 — a");
  const k2 = pt("plugin/test/b.test.mjs", "AC2 — b");
  const prev = maintainDevelopRedSet(null, obs({
    develop: D1, evaluatedAt: "2026-10-27T00:00:00.000Z", points: [k1, k2],
    evaluatedFiles: ["plugin/test/a.test.mjs", "plugin/test/b.test.mjs"],
  }), { developAdvanced: true });

  // develop advanced and only b.test.mjs was re-run ⇒ a.test.mjs was never observed as green.
  const next = maintainDevelopRedSet(prev, obs({
    develop: D2, evaluatedAt: "2026-10-27T02:00:00.000Z", points: [k2],
    evaluatedFiles: ["plugin/test/b.test.mjs"],
  }), { developAdvanced: true });
  assert.deepEqual(next.reds.map((e) => e.key).sort(), [k1.key, k2.key].sort());
  // …and b, which WAS re-run and is still red, keeps its identity and refreshes lastSeenAt.
  assert.equal(next.reds.find((e) => e.key === k2.key).lastSeenAt, "2026-10-27T02:00:00.000Z");
});

test("AC3 negative control (develop did not advance) — nothing is removed when develop is not a descendant", () => {
  const D1 = "1".repeat(40);
  const D2 = "2".repeat(40);
  const k1 = pt("plugin/test/a.test.mjs", "AC1 — a");
  const prev = maintainDevelopRedSet(null, obs({
    develop: D2, evaluatedAt: "2026-10-27T00:00:00.000Z", points: [k1],
    evaluatedFiles: ["plugin/test/a.test.mjs"],
  }), { developAdvanced: true });

  // The baseline this round is an OLDER develop (rolled back / different base): "it passed here" says
  // nothing about the red disappearing on the recorded develop ⇒ the key must stay.
  const next = maintainDevelopRedSet(prev, obs({
    develop: D1, evaluatedAt: "2026-10-27T02:00:00.000Z", points: [],
    evaluatedFiles: ["plugin/test/a.test.mjs"],
  }), { developAdvanced: false });
  assert.deepEqual(next.reds.map((e) => e.key), [k1.key]);
});

test("AC3 — unreadable carrier is NOT treated as an empty red set (the write is refused, nothing is lost)", () => {
  const root = tmpRoot("corrupt");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  const file = path.join(root, DEVELOP_RED_SET_REL);
  fs.writeFileSync(file, "{ this is not json", "utf8");
  const res = applyDevelopRedObservation({ root, observation: obs({
    develop: "1".repeat(40), evaluatedAt: "2026-10-27T00:00:00.000Z", points: [],
    evaluatedFiles: ["plugin/test/a.test.mjs"],
  }) });
  assert.equal(res.written, false);
  assert.match(String(res.reason), /carrier-unreadable/);
  assert.equal(fs.readFileSync(file, "utf8"), "{ this is not json", "a carrier we cannot read must not be overwritten");
  // ⛔ missing file is a legitimate first round (distinct from unreadable).
  const fresh = tmpRoot("fresh");
  assert.deepEqual(readDevelopRedSet(fresh), { evaluated: false, reason: "missing-file" });
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(fresh, { recursive: true, force: true });
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════
// AC4 — the writer is the driver process only; the read path writes nothing
// ════════════════════════════════════════════════════════════════════════════════════════════════════
test("AC4 — `writeDevelopRedSet` has exactly ONE production call site, and it is worker-driver.ts", () => {
  const callSites = [];
  for (const name of fs.readdirSync(SCRIPTS).filter((f) => f.endsWith(".ts"))) {
    const body = fs.readFileSync(path.join(SCRIPTS, name), "utf8");
    body.split("\n").forEach((line, i) => {
      if (!line.includes("writeDevelopRedSet(")) return;
      if (/^\s*(export\s+)?function\s+writeDevelopRedSet\s*\(/.test(line)) return; // the definition
      callSites.push(`${name}:${i + 1}: ${line.trim()}`);
    });
  }
  assert.equal(callSites.length, 1, `expected exactly one write call site, got:\n${callSites.join("\n")}`);
  assert.match(callSites[0], /^worker-driver\.ts:/, `the sole writer must be worker-driver.ts, got ${callSites[0]}`);
});

test("AC4 (read side) — reading the carrier writes nothing: bytes, mtime and directory listing are unchanged", () => {
  const root = tmpRoot("readonly");
  const D1 = "1".repeat(40);
  applyDevelopRedObservation({ root, observation: obs({
    develop: D1, evaluatedAt: "2026-10-27T00:00:00.000Z", points: [pt("plugin/test/a.test.mjs", "AC1 — a")],
    evaluatedFiles: ["plugin/test/a.test.mjs"],
  }) });
  const file = path.join(root, DEVELOP_RED_SET_REL);
  const before = {
    bytes: fs.readFileSync(file, "utf8"),
    mtime: fs.statSync(file).mtimeMs,
    entries: fs.readdirSync(path.join(root, ".quay")).sort(),
  };
  const read = readDevelopRedSet(root);
  assert.equal(read.evaluated, true);
  // The pure maintainer is also disk-free: calling it directly must not touch the carrier either.
  maintainDevelopRedSet(read.set, obs({
    develop: D1, evaluatedAt: "2026-10-27T03:00:00.000Z", points: [],
    evaluatedFiles: ["plugin/test/a.test.mjs"],
  }), { developAdvanced: true });
  assert.equal(fs.readFileSync(file, "utf8"), before.bytes, "the read path must not rewrite the carrier");
  assert.equal(fs.statSync(file).mtimeMs, before.mtime);
  assert.deepEqual(fs.readdirSync(path.join(root, ".quay")).sort(), before.entries, "the read path must not create files");
  fs.rmSync(root, { recursive: true, force: true });
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════
// AC4/AC3 (e2e) — the REAL fan-in produces the observation but does NOT write the carrier;
//                 the driver-side entry point is what persists it.
// ════════════════════════════════════════════════════════════════════════════════════════════════════
function git(cwd, args) {
  return execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" });
}

function write(cwd, rel, body) {
  const p = path.join(cwd, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, body, "utf8");
}

function taskBody(task) {
  return [
    "---", `id: ${task}`, "title: develop-red-set fixture", "status: ready", "labels: []", "extra: {}", "---",
    "## Proposal", "fixture", "## Plan", "fixture", "## Touches", `- ${CODE_FILE}`, `- tasks/${task}.md`,
    "## Acceptance Criteria", "- [x] AC1 fixture", "## Definition of Done", "- [x] landed", "",
  ].join("\n");
}

function makeFixture(tag, task) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), `devredset-e2e-${tag}-`));
  const repo = path.join(base, "repo");
  const worktree = path.join(base, "wt");
  fs.mkdirSync(repo, { recursive: true });
  git(repo, ["init", "-q"]);
  git(repo, ["config", "user.name", "develop-red-set-test"]);
  git(repo, ["config", "user.email", "devredset@example.com"]);
  git(repo, ["branch", "-M", "develop"]);
  write(repo, "scripts/test.sh", "#!/usr/bin/env bash\nexit 0\n");
  write(repo, "plugin/scripts/runner-static-gate.ts", "// hermetic registry stub — empty registry\n");
  write(repo, `tasks/${task}.md`, taskBody(task));
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-q", "-m", "base"]);
  git(repo, ["checkout", "-q", "-b", "author"]);
  git(repo, ["worktree", "add", "-q", worktree, "-b", `task/${task}`, "develop"]);
  write(worktree, CODE_FILE, "export const feature = 1;\n");
  git(worktree, ["add", "-A"]);
  git(worktree, ["commit", "-q", "-m", "implement feature"]);
  return { base, repo, worktree, task, slotBase: path.join(base, "full-suite.lock"), capture: path.join(base, "suite.env") };
}

test("AC3/AC4 (e2e) — a REAL fan-in observes develop's red set, and only the driver-side writer persists it", async (t) => {
  const task = "gap-devredset-fixture";
  const fx = makeFixture("red", task);
  t.after(() => { try { fs.rmSync(fx.base, { recursive: true, force: true }); } catch { /* best-effort */ } });
  const RED_FILE = "plugin/test/preexisting.test.mjs";
  const MINE_FILE = "src/feature.test.mjs";
  const baseRed = redLog(RED_FILE, "still broken on develop");
  const mineRed = redLog(MINE_FILE, "my new test fails");
  const r = await runMechanicalFanIn({
    task,
    worktree: fx.worktree,
    root: fx.repo,
    runId: "devredset-e2e",
    mergeTarget: "develop",
    forceSuite: true,
    scriptsDir: path.join(REPO, "plugin", "scripts"),
    slotBase: fx.slotBase,
    slotLib: SLOT_LIB,
    silenceMs: FIXTURE_SUITE_SILENCE_MS,
    ffMergeModule: FF_MERGE_MODULE,
    suiteCapture: fx.capture,
    suiteLogFile: path.join(fx.base, "suite.log"),
    // The merged tree shows a pre-existing develop red AND one the task itself introduced; rerunning
    // those files on develop reproduces ONLY the pre-existing one.
    suiteCommand: emit(baseRed + mineRed, 1),
    rerunCommand: emit(baseRed, 1),
    baselineProvisionCommand: null,
    scopedGateCommand: ["true"],
    docCheckCommand: ["true"],
  });
  assert.equal(r.outcome, "red", `the task-introduced red must stay red (step=${r.step})`);
  const observation = r.baselineEquivalence?.developRedObservation;
  assert.ok(observation, `fan-in must carry the develop red-set observation, got ${JSON.stringify(r.baselineEquivalence)}`);
  assert.match(observation.develop, /^[0-9a-f]{40}$/, "the observation must name the develop SHA the rerun ran against");
  // ⛔ the carrier records what is red **on develop** — never the task's own new red.
  assert.deepEqual(observation.points.map((p) => p.key), [`${RED_FILE}::`],
    `only develop's own reds belong in the set, got ${JSON.stringify(observation.points)}`);
  assert.deepEqual([...observation.evaluatedFiles].sort(), [MINE_FILE, RED_FILE].sort());
  assert.equal(observation.task, task);
  // ⛔ observing is not writing: the fan-in itself must NOT have created the carrier (AC4).
  assert.equal(fs.existsSync(path.join(fx.repo, DEVELOP_RED_SET_REL)), false,
    "fan-in must only observe — the driver entry is the sole writer");

  // …and the driver-side entry point turns exactly that observation into the carrier.
  const applied = applyDevelopRedObservation({ root: fx.repo, worktree: fx.worktree, observation });
  assert.equal(applied.written, true, `driver-side write failed: ${applied.reason}`);
  const read = readDevelopRedSet(fx.repo);
  assert.equal(read.evaluated, true);
  assert.deepEqual(read.set.reds.map((e) => e.key), [`${RED_FILE}::`]);
  assert.deepEqual(read.set.reds[0].blockedTasks, [task], "the blocked task must be recorded on the red entry");
  assert.equal(read.set.develop, observation.develop);
});

test("AC3 (e2e, the REACHABILITY case) — the recorded red files are re-asked on develop; a green baseline removes them", async (t) => {
  const task = "gap-devredset-fixture-green";
  const fx = makeFixture("green", task);
  t.after(() => { try { fs.rmSync(fx.base, { recursive: true, force: true }); } catch { /* best-effort */ } });
  // A file that exists on develop and is recorded in the carrier as a current develop red.
  const OLD_FILE = "plugin/test/old.test.mjs";
  // ⛔ commit it on DEVELOP (the fixture's main checkout sits on `author` — committing there would make
  // the file invisible to the baseline worktree, and the union below would silently skip it).
  git(fx.repo, ["checkout", "-q", "develop"]);
  write(fx.repo, OLD_FILE, "// pre-existing red, recorded in the carrier\n");
  git(fx.repo, ["add", "-A"]);
  git(fx.repo, ["commit", "-q", "-m", "add the pre-existing red file"]);
  git(fx.repo, ["checkout", "-q", "author"]);
  git(fx.worktree, ["merge", "--no-edit", "develop"]);
  const before = git(fx.repo, ["rev-parse", "develop"]).trim();
  fs.mkdirSync(path.join(fx.repo, ".quay"), { recursive: true });
  fs.writeFileSync(path.join(fx.repo, DEVELOP_RED_SET_REL), JSON.stringify({
    develop: before,
    evaluatedAt: "2026-10-27T00:00:00.000Z",
    reds: [{
      key: `${OLD_FILE}::`, files: [OLD_FILE],
      firstSeenAt: "2026-10-20T00:00:00.000Z", lastSeenAt: "2026-10-27T00:00:00.000Z",
      blockedTasks: ["gap-some-earlier-task"], lastSignature: "still broken on develop",
    }],
  }, null, 2), "utf8");

  const MINE_FILE = "plugin/test/mine.test.mjs";
  const r = await runMechanicalFanIn({
    task,
    worktree: fx.worktree,
    root: fx.repo,
    runId: "devredset-e2e-green",
    mergeTarget: "develop",
    forceSuite: true,
    scriptsDir: path.join(REPO, "plugin", "scripts"),
    slotBase: fx.slotBase,
    slotLib: SLOT_LIB,
    silenceMs: FIXTURE_SUITE_SILENCE_MS,
    ffMergeModule: FF_MERGE_MODULE,
    suiteCapture: fx.capture,
    suiteLogFile: path.join(fx.base, "suite.log"),
    suiteCommand: emit(redLog(MINE_FILE, "my new test fails"), 1),
    // The in-round rerun (on the TASK tree) still fails ⇒ the A/B is reached…
    rerunCommand: emit(redLog(MINE_FILE, "my new test fails"), 1),
    // …and on develop BOTH files are green: exit 0 with per-file pass markers (the real shape of a
    // green per-file rerun — no failure lines at all).
    baselineRerunCommand: emit(
      `__PERFILE__ duration_ms=1 ${MINE_FILE} passed=true end_ms=1\n__PERFILE__ duration_ms=1 ${OLD_FILE} passed=true end_ms=1\n`,
      0,
    ),
    baselineProvisionCommand: null,
    scopedGateCommand: ["true"],
    docCheckCommand: ["true"],
  });
  assert.equal(r.outcome, "red", "the task-introduced red must stay red");
  assert.equal(r.baselineEquivalence?.verdict?.kind, "hard-red");
  const observation = r.baselineEquivalence?.developRedObservation;
  assert.ok(observation, "a GREEN baseline rerun is an evaluated, zero-red observation — not 'could not read'");
  assert.deepEqual(observation.points, [], "nothing is red on develop any more");
  // ⛔ the reachability half: the carrier's own file was re-run alongside the task's failed file.
  assert.deepEqual([...observation.evaluatedFiles].sort(), [MINE_FILE, OLD_FILE].sort(),
    `the recorded red file must be re-asked on develop, got ${JSON.stringify(observation.evaluatedFiles)}`);

  // …and the driver-side writer turns that into a REMOVAL (the "red disappeared" signal).
  const applied = applyDevelopRedObservation({ root: fx.repo, worktree: fx.worktree, observation });
  assert.equal(applied.written, true, `driver-side write failed: ${applied.reason}`);
  const after = readDevelopRedSet(fx.repo);
  assert.equal(after.evaluated, true);
  assert.deepEqual(after.set.reds, [], "the disappeared key must be gone from the carrier");
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════
// AC2 (e2e) — the fan-in's develop observation keeps the TWO unevaluable worlds apart:
//   · zero failing test lines (the round's red is not a test-level failure) ⇒ `no-task-side-failures`
//     (a round that ran NO baseline file — see the streak-axis test above);
//   · failing lines that resolve to no file ⇒ `task-side-signatures-unevaluable` (input unreadable —
//     the escalation signal an operator must see).
// ════════════════════════════════════════════════════════════════════════════════════════════════════
test("AC2 (e2e) — a suite red with NO failing test line reports `no-task-side-failures`, and an unattributable one does not", async (t) => {
  const runFixture = async (tag, suiteCommand) => {
    const task = `gap-devredset-fixture-${tag}`;
    const fx = makeFixture(tag, task);
    t.after(() => { try { fs.rmSync(fx.base, { recursive: true, force: true }); } catch { /* best-effort */ } });
    const r = await runMechanicalFanIn({
      task, worktree: fx.worktree, root: fx.repo, runId: `devredset-e2e-${tag}`, mergeTarget: "develop",
      forceSuite: true, scriptsDir: path.join(REPO, "plugin", "scripts"),
      slotBase: fx.slotBase, slotLib: SLOT_LIB, silenceMs: FIXTURE_SUITE_SILENCE_MS, ffMergeModule: FF_MERGE_MODULE,
      suiteCapture: fx.capture, suiteLogFile: path.join(fx.base, "suite.log"),
      suiteCommand,
      baselineProvisionCommand: null,
      scopedGateCommand: ["true"],
      docCheckCommand: ["true"],
    });
    assert.equal(r.outcome, "red", `the verdict stays fail-closed (step=${r.step})`);
    assert.equal(r.baselineEquivalence?.verdict?.kind, "not-evaluated", "no A/B was possible ⇒ not-evaluated");
    return { r, fx };
  };

  // ① An infrastructure red: the log names NO failing test file (the 2026-12-14T19:40Z production shape,
  //    where `# fail 0` and the only `passed=false` token sat in a PASSING test's display name).
  const a = await runFixture("nofail", emit("boom: infrastructure died", 1));
  assert.equal(a.r.failedTestFiles.reason, "no-failing-lines-in-suite-log");
  const obsA = a.r.baselineEquivalence?.developRedObservation;
  assert.equal(obsA?.state, "not-evaluated");
  assert.equal(obsA?.reasonKind, "no-task-side-failures",
    "zero failing lines is NOT 'failing lines I could not attribute' (硬规则 3b: two worlds, two tokens)");

  // ② The sibling world: a failure line that names no test FILE (pseudo-stage `lint`) ⇒ the input is
  //    unreadable ⇒ the pre-existing token is unchanged.
  const b = await runFixture("unattrib", emit("not ok 1 - lint: 5 problems", 1));
  assert.equal(b.r.failedTestFiles.reason, "failing-lines-unattributable-to-files");
  const obsB = b.r.baselineEquivalence?.developRedObservation;
  assert.equal(obsB?.state, "not-evaluated");
  assert.equal(obsB?.reasonKind, "task-side-signatures-unevaluable",
    "an unattributable failing line must keep the parser-defect token");
  assert.notEqual(obsB?.reasonKind, obsA?.reasonKind, "the two worlds must not collapse into one token");
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════
// AC5 — a changed lastSignature (numbers move) does NOT change key identity
// ════════════════════════════════════════════════════════════════════════════════════════════════════
test("AC5 — a moved number in the assertion body keeps ONE key (no new key, firstSeenAt preserved)", () => {
  const D1 = "1".repeat(40);
  const D2 = "2".repeat(40);
  const first = parseFailureSignatures(redLog("plugin/test/ratchet.test.mjs", "expected 1642 to equal 1688"), "/wt");
  const second = parseFailureSignatures(redLog("plugin/test/ratchet.test.mjs", "expected 1642 to equal 1690"), "/wt");
  const s1 = maintainDevelopRedSet(null, obs({
    develop: D1, evaluatedAt: "2026-10-27T00:00:00.000Z",
    points: developRedPoints(first.signatures), evaluatedFiles: ["plugin/test/ratchet.test.mjs"],
  }), { developAdvanced: true });
  const s2 = maintainDevelopRedSet(s1, obs({
    develop: D2, evaluatedAt: "2026-10-27T01:00:00.000Z",
    points: developRedPoints(second.signatures), evaluatedFiles: ["plugin/test/ratchet.test.mjs"],
  }), { developAdvanced: true });
  assert.equal(s2.reds.length, 1, "a moved number must not manufacture a second key");
  assert.equal(s2.reds[0].key, "plugin/test/ratchet.test.mjs::");
  assert.equal(s2.reds[0].firstSeenAt, "2026-10-27T00:00:00.000Z", "firstSeenAt must survive a signature change");
  assert.equal(s2.reds[0].lastSeenAt, "2026-10-27T01:00:00.000Z");
  assert.match(s2.reds[0].lastSignature, /1690/, "the raw signature is refreshed as the reference field");
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════
// gap-develop-red-set-empty-conflates-clean-with-not-evaluated
// ════════════════════════════════════════════════════════════════════════════════════════════════════

// ── AC1 ─────────────────────────────────────────────────────────────────────────────────────────────
// 三条**互不相等**的落盘形态：not-evaluated / clean（正控制）/ reds（正控制）。
// ⛔ 变异负控（见 Evidence）：删掉 `applyDevelopRedObservation` 里 `obs.state === "not-evaluated"`
//    那条分支后，① 会退化成 `clean`（旧实现的折叠）⇒ 本测试必须变红。
const NOT_EVAL_INPUTS = [
  { reasonKind: "oom-killed", reason: "oom-killed: baseline rerun lost 514 of 579 planned files (oomKill=2, terminal=65)" },
  { reasonKind: "incomplete", reason: "incomplete: baseline rerun is missing 3 of 40 planned files (terminal=37, oomKill=0)" },
  { reasonKind: "watchdog-killed", reason: "watchdog-killed: baseline rerun aborted (spawn timeout after 300000ms (SIGKILL process group): bash)" },
];

function notEvalObs(input, { develop = "a".repeat(40), task = "gap-fixture-task" } = {}) {
  return { state: "not-evaluated", task, evaluatedAt: "2026-11-06T00:00:00.000Z", ...input, develop };
}

function readCarrierBytes(root) {
  return fs.readFileSync(path.join(root, DEVELOP_RED_SET_REL), "utf8");
}

test("AC1 ① — an incomplete / OOM-killed / watchdog-killed baseline evaluation writes an EXPLICIT not-evaluated carrier", () => {
  for (const input of NOT_EVAL_INPUTS) {
    const root = tmpRoot(`noteval-${input.reasonKind}`);
    const res = applyDevelopRedObservation({ root, observation: notEvalObs(input) });
    assert.equal(res.written, true, `[${input.reasonKind}] write failed: ${res.reason}`);
    assert.equal(res.state, "not-evaluated");
    const raw = JSON.parse(readCarrierBytes(root));
    assert.equal(raw.state, "not-evaluated", `[${input.reasonKind}] the carrier must SAY it was not evaluated`);
    assert.equal(raw.reasonKind, input.reasonKind);
    // AC3: the reason lands in the carrier **verbatim**.
    assert.equal(raw.reason, input.reason, `[${input.reasonKind}] the reason must be byte-preserved on disk`);
    assert.ok(typeof raw.reason === "string" && raw.reason.trim() !== "", "reason must be non-empty");
    assert.deepEqual(raw.reds, [], "a first-round not-evaluated carrier carries no invented reds");
    // …and the reader reports the SAME state (it is not silently re-read as clean).
    const read = readDevelopRedSet(root);
    assert.equal(read.evaluated, true, "parsable is NOT the same axis as 'the baseline was evaluated'");
    assert.equal(read.set.state, "not-evaluated");
    assert.equal(read.set.reasonKind, input.reasonKind);
    fs.rmSync(root, { recursive: true, force: true });
  }
  // The three causes are distinguishable **by value** — not three spellings of one string, and none is null.
  assert.equal(new Set(NOT_EVAL_INPUTS.map((i) => i.reasonKind)).size, 3);
  assert.equal(new Set(NOT_EVAL_INPUTS.map((i) => i.reason)).size, 3);
});

test("AC1 ②③ — clean (complete + all green) vs reds (complete + real red) vs not-evaluated are THREE DIFFERENT carriers", () => {
  const D = "b".repeat(40);
  const mk = (tag) => tmpRoot(`three-state-${tag}`);

  // ① not-evaluated
  const rootNE = mk("ne");
  applyDevelopRedObservation({ root: rootNE, observation: notEvalObs(NOT_EVAL_INPUTS[0], { develop: D }) });

  // ② positive control: a COMPLETE evaluation that found nothing (the real "clean" world).
  const rootClean = mk("clean");
  const cleanRes = applyDevelopRedObservation({ root: rootClean, observation: obs({
    develop: D, evaluatedAt: "2026-11-06T01:00:00.000Z", points: [], evaluatedFiles: ["plugin/test/a.test.mjs"],
  }) });
  assert.equal(cleanRes.written, true, `clean write failed: ${cleanRes.reason}`);

  // ③ positive control: a COMPLETE evaluation that found a red.
  const rootReds = mk("reds");
  const redsRes = applyDevelopRedObservation({ root: rootReds, observation: obs({
    develop: D, evaluatedAt: "2026-11-06T02:00:00.000Z",
    points: [pt("plugin/test/a.test.mjs", "AC1 — a")], evaluatedFiles: ["plugin/test/a.test.mjs"],
  }) });
  assert.equal(redsRes.written, true, `reds write failed: ${redsRes.reason}`);

  const ne = JSON.parse(readCarrierBytes(rootNE));
  const clean = JSON.parse(readCarrierBytes(rootClean));
  const reds = JSON.parse(readCarrierBytes(rootReds));

  assert.equal(ne.state, "not-evaluated");
  assert.equal(clean.state, "clean");
  assert.equal(reds.state, "reds");

  // ⛔ THE WHOLE POINT: the not-evaluated carrier has `reds: []` EXACTLY like the clean one, and is still
  // distinguishable. Before this task those two worlds were the same JSON.
  assert.deepEqual(ne.reds, [], "both worlds carry an empty reds array…");
  assert.deepEqual(clean.reds, [], "…which is precisely why the array alone cannot be the reading");
  assert.notDeepEqual(ne, clean, "not-evaluated MUST NOT be equal to the clean carrier");
  assert.notDeepEqual(ne, reds, "not-evaluated MUST NOT be equal to the reds carrier");
  assert.notDeepEqual(clean, reds, "clean MUST NOT be equal to the reds carrier");
  // The reds are still written (the "a red disappeared" signal keeps its input).
  assert.equal(reds.reds.length, 1);
  assert.equal(reds.reason, null);
  assert.equal(reds.reasonKind, null);
  assert.equal(clean.reason, null);
  assert.equal(clean.reasonKind, null);

  // The pure maintainer produces the same two evaluated states without touching disk.
  const pureClean = maintainDevelopRedSet(null, obs({
    develop: D, evaluatedAt: "2026-11-06T01:00:00.000Z", points: [], evaluatedFiles: ["plugin/test/a.test.mjs"],
  }), { developAdvanced: true });
  assert.equal(pureClean.state, "clean");
  const pureReds = maintainDevelopRedSet(null, obs({
    develop: D, evaluatedAt: "2026-11-06T02:00:00.000Z",
    points: [pt("plugin/test/a.test.mjs", "AC1 — a")], evaluatedFiles: ["plugin/test/a.test.mjs"],
  }), { developAdvanced: true });
  assert.equal(pureReds.state, "reds");
  const pureNE = markDevelopRedNotEvaluated(null, notEvalObs(NOT_EVAL_INPUTS[1], { develop: D }));
  assert.equal(pureNE.state, "not-evaluated");
  assert.notDeepEqual(pureNE, pureClean);

  for (const r of [rootNE, rootClean, rootReds]) fs.rmSync(r, { recursive: true, force: true });
});

test("AC1 — a not-evaluated round KEEPS the last known reds (no upsert, no remove) and never invents one", () => {
  const D1 = "1".repeat(40);
  const D2 = "2".repeat(40);
  const root = tmpRoot("noteval-keep");
  applyDevelopRedObservation({ root, observation: obs({
    develop: D1, evaluatedAt: "2026-11-06T00:00:00.000Z",
    points: [pt("plugin/test/a.test.mjs", "AC1 — a")], evaluatedFiles: ["plugin/test/a.test.mjs"],
  }) });
  assert.equal(JSON.parse(readCarrierBytes(root)).state, "reds");

  // A round that could not be evaluated must not wipe the red set (that would be the "clean" world).
  const res = applyDevelopRedObservation({ root, observation: notEvalObs(NOT_EVAL_INPUTS[0], { develop: D2 }) });
  assert.equal(res.written, true);
  const raw = JSON.parse(readCarrierBytes(root));
  assert.equal(raw.state, "not-evaluated");
  assert.deepEqual(raw.reds.map((e) => e.key), ["plugin/test/a.test.mjs::AC1 — a"], "the known red must survive");
  assert.equal(raw.reds[0].lastSeenAt, "2026-11-06T00:00:00.000Z", "not-evaluated must not refresh lastSeenAt (nothing was seen)");

  // …and it must never manufacture a red it did not observe.
  const root2 = tmpRoot("noteval-nogrow");
  const res2 = applyDevelopRedObservation({ root: root2, observation: notEvalObs(NOT_EVAL_INPUTS[2], { develop: D1 }) });
  assert.equal(res2.written, true);
  assert.deepEqual(JSON.parse(readCarrierBytes(root2)).reds, [], "not-evaluated cannot produce a red out of nothing");
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(root2, { recursive: true, force: true });
});

test("AC1/AC3 — a legacy carrier with no `state` field is NEVER read as clean", () => {
  const root = tmpRoot("legacy");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(path.join(root, DEVELOP_RED_SET_REL), JSON.stringify({
    develop: "c".repeat(40), evaluatedAt: "2026-11-06T12:40:40.902Z", reds: [],
  }), "utf8");
  const read = readDevelopRedSet(root);
  assert.equal(read.evaluated, true, "the file parses…");
  assert.equal(read.set.state, "not-evaluated", "…but it cannot say it was evaluated, so it must not claim clean");
  assert.equal(read.set.reasonKind, "legacy-carrier-no-state");
  assert.ok(String(read.set.reason).length > 0);
  assert.equal(developRedSetView(read).kind, "not-evaluated");
  fs.rmSync(root, { recursive: true, force: true });
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════
// gap-develop-red-set-honest-not-evaluated-on-green-round
//
// THE DEFECT: `baseline-red`'s A/B only runs when the suite is RED, so a GREEN round structurally has no
// develop observation. The old writer treated `observation === null` as "not applicable" and wrote
// nothing ⇒ the carrier froze on the last red round. Measured on the real workspace: after three
// consecutive successful rounds the carrier still said `state:"reds"` / `consecutiveNonClean:5`.
//
// THE FIX: a green round writes the HONEST third state — `not-evaluated` + `no-observation-on-green-round`
// — keeping `reds` and the streak. ⛔ It never writes `clean` (a green task tree is NOT a green develop —
// hard rule 4b: the task tree contains this task's own changes).
// ════════════════════════════════════════════════════════════════════════════════════════════════════
const GREEN_REASON = "no-observation-on-green-round";

/** A carrier produced by a REAL red round (the state the defect leaves behind). */
function seedRedCarrier(root, { develop = "1".repeat(40), at = "2026-12-14T15:32:15.743Z" } = {}) {
  const res = applyDevelopRedObservation({ root, observation: obs({
    develop, evaluatedAt: at, points: [RED_POINT()], evaluatedFiles: ["plugin/test/a.test.mjs"],
  }) });
  assert.equal(res.written, true, `seed write failed: ${res.reason}`);
  assert.equal(JSON.parse(readCarrierBytes(root)).state, "reds");
}

test("AC1 (green round) — a round with no baseline-red observation writes not-evaluated + the reason, reds UNCHANGED", () => {
  const root = tmpRoot("green-round-write");
  const RED_AT = "2026-12-14T15:32:15.743Z";
  const GREEN_AT = "2026-12-14T15:52:16.000Z";
  seedRedCarrier(root, { at: RED_AT });
  const before = JSON.parse(readCarrierBytes(root));
  assert.equal(before.reds.length, 1);

  // The exact production shape: observation === null (the suite was green ⇒ A/B never ran) + greenRound.
  const res = applyDevelopRedObservation({
    root,
    observation: null,
    greenRound: { task: "gap-fixture-task", evaluatedAt: GREEN_AT, develop: "2".repeat(40) },
  });
  assert.equal(res.written, true, `green-round write failed: ${res.reason}`);
  const after = JSON.parse(readCarrierBytes(root));

  assert.equal(after.state, "not-evaluated");
  assert.equal(after.reasonKind, GREEN_REASON);
  assert.equal(after.reason, GREEN_REASON, "AC1 names the literal reason token — it must land verbatim");
  assert.equal(after.evaluatedAt, GREEN_AT, "the snapshot says WHEN it was not measured");
  // ① the known red set survives byte-for-byte in identity and last-seen
  assert.equal(after.reds.length, before.reds.length, "the reds array length must not change");
  assert.deepEqual(after.reds.map((e) => e.key), before.reds.map((e) => e.key));
  assert.equal(after.reds[0].lastSeenAt, RED_AT, "nothing was observed ⇒ lastSeenAt must NOT be refreshed");
  // ② and the reader parses it without collapsing it into clean/reds
  const read = readDevelopRedSet(root);
  assert.equal(read.evaluated, true);
  assert.equal(read.set.state, "not-evaluated");
  assert.equal(read.set.reasonKind, GREEN_REASON);
  assert.equal(developRedSetView(read).kind, "not-evaluated");

  // ③ ⛔ the OLD contract is untouched: `observation: null` with NO greenRound still writes nothing
  //    ("this round did not enter A/B at all" stays distinguishable from "a green round had nothing to measure").
  const bytes = readCarrierBytes(root);
  const nope = applyDevelopRedObservation({ root, observation: null });
  assert.equal(nope.written, false);
  assert.equal(nope.reason, "no-observation");
  assert.equal(readCarrierBytes(root), bytes, "the not-applicable arm must not touch the carrier");

  fs.rmSync(root, { recursive: true, force: true });
});

test("AC1 (predicate) — greenRoundWithoutDevelopObservation reads ONLY the round's own direct readings", () => {
  const base = { outcome: "landed", suiteOutcome: "done", suiteFinishedEpoch: 1797263536, rerun: null, developSha: "d".repeat(40) };
  const got = greenRoundWithoutDevelopObservation(base, "gap-fixture-task");
  assert.deepEqual(got, { task: "gap-fixture-task", evaluatedAt: "2026-12-14T15:52:16.000Z", develop: "d".repeat(40) });

  // ⛔ landed-already (branch already on develop) ⇒ the suite NEVER ran ⇒ it is NOT a green round
  //    (otherwise every stale-worktree re-entry would bump the carrier's age).
  assert.equal(greenRoundWithoutDevelopObservation({ ...base, suiteOutcome: null, suiteFinishedEpoch: null }, "t"), null);
  // ⛔ a red round is not a green round
  assert.equal(greenRoundWithoutDevelopObservation({ ...base, outcome: "red", suiteOutcome: "red" }, "t"), null);
  // ⛔ a watchdog-killed (hung) round is no conclusion at all
  assert.equal(greenRoundWithoutDevelopObservation({ ...base, suiteOutcome: "hung" }, "t"), null);
  // …but an in-round rerun that turned green IS a green round (suite red, terminal verdict green).
  const rerunGreen = greenRoundWithoutDevelopObservation(
    { ...base, suiteOutcome: "red", rerun: { state: "rerun-green", files: ["plugin/test/a.test.mjs"] } }, "t");
  assert.equal(rerunGreen?.evaluatedAt, "2026-12-14T15:52:16.000Z");
  // An unreadable finish epoch ⇒ no fabricated timestamp (the caller falls back to its own clock).
  const noEpoch = greenRoundWithoutDevelopObservation({ ...base, suiteFinishedEpoch: null }, "t");
  assert.equal(noEpoch.evaluatedAt, undefined);
});

test("AC2 — the read side separates RED from STALE: `--develop-red-reading` reports not-evaluated, reds still visible", () => {
  const root = tmpRoot("green-round-reading");
  const RED_AT = "2026-12-14T15:32:15.743Z";
  const GREEN_AT = "2026-12-14T15:52:16.000Z";
  seedRedCarrier(root, { at: RED_AT });
  applyDevelopRedObservation({
    root, observation: null,
    greenRound: { task: "gap-fixture-task", evaluatedAt: GREEN_AT, develop: "2".repeat(40) },
  });

  const out = execFileSync("node", [
    "--no-warnings", "--experimental-strip-types", WORKER_DRIVER, "--develop-red-reading", "--root", root,
  ], { encoding: "utf8" });
  const report = JSON.parse(out.trim());
  // ⛔ THE FOLD THIS TASK KILLS: the carrier holds a red set, but the reading must NOT say "reds".
  assert.equal(report.state, "not-evaluated", "a stale red set must not be reported as a current red reading");
  assert.notEqual(report.state, "reds");
  // …while the things a human needs stay visible:
  assert.equal(report.reds, 1, "the red COUNT must stay visible alongside the not-evaluated state");
  assert.equal(report.evaluatedAt, GREEN_AT);
  assert.equal(report.reasonKind, GREEN_REASON);
  assert.equal(report.notEvaluatedReason, GREEN_REASON);
  assert.equal(report.develop, "2".repeat(40));
  // The streak is neither reset nor advanced by a green round (see AC4).
  assert.equal(report.reading.consecutiveNonClean, 1);
  assert.equal(report.reading.state, "not-evaluated");

  fs.rmSync(root, { recursive: true, force: true });
});

test("AC3 (negative control) — a RED round is untouched: state stays reds and consecutiveNonClean INCREASES", () => {
  const root = tmpRoot("red-round-control");
  const D = "3".repeat(40);
  applyDevelopRedObservation({ root, observation: obs({
    develop: D, evaluatedAt: "2026-12-14T15:00:00.000Z", points: [RED_POINT()], evaluatedFiles: ["plugin/test/a.test.mjs"],
  }) });
  const first = JSON.parse(readCarrierBytes(root));
  assert.equal(first.state, "reds");
  assert.equal(first.reading.consecutiveNonClean, 1);

  // A second red round WITH a complete observation (points + evaluatedFiles) — the pre-existing path.
  applyDevelopRedObservation({ root, observation: obs({
    develop: D, evaluatedAt: "2026-12-14T15:30:00.000Z", points: [RED_POINT()], evaluatedFiles: ["plugin/test/a.test.mjs"],
  }) });
  const second = JSON.parse(readCarrierBytes(root));
  assert.equal(second.state, "reds", "a real red observation still writes reds — the green path did not hijack it");
  assert.equal(second.reasonKind, null);
  assert.equal(second.reason, null);
  assert.equal(second.reading.consecutiveNonClean, 2, "a red round still ADVANCES the streak");
  assert.ok(second.reading.consecutiveNonClean > first.reading.consecutiveNonClean);

  fs.rmSync(root, { recursive: true, force: true });
});

test("AC4 — a green round NEVER fabricates clean and NEVER zeroes the streak", () => {
  const root = tmpRoot("green-round-no-clean");
  seedRedCarrier(root, { at: "2026-12-14T15:32:15.743Z" });
  const before = JSON.parse(readCarrierBytes(root));
  assert.equal(before.reading.consecutiveNonClean, 1);

  // Three consecutive green rounds — exactly the measured production window (15:38 / 15:45 / 15:52).
  const rounds = ["2026-12-14T15:38:26.000Z", "2026-12-14T15:45:20.000Z", "2026-12-14T15:52:16.000Z"];
  for (const at of rounds) {
    applyDevelopRedObservation({ root, observation: null, greenRound: { task: "gap-fixture-task", evaluatedAt: at } });
    const mid = JSON.parse(readCarrierBytes(root));
    assert.notEqual(mid.state, "clean", `green round @${at} must NOT claim develop is clean`);
    assert.notEqual(mid.reading.consecutiveNonClean, 0, `green round @${at} must NOT zero the streak`);
    assert.equal(mid.reds.length, before.reds.length, `green round @${at} must NOT drop the known reds`);
  }
  const after = JSON.parse(readCarrierBytes(root));
  // The streak is *carried*, not advanced: a green round is not an observation on the red axis, so it
  // neither resets the streak (forbidden) nor inflates it towards the priority threshold (a success
  // would otherwise auto-file a baseline-fix task).
  assert.equal(after.reading.consecutiveNonClean, before.reading.consecutiveNonClean);
  assert.equal(after.reading.nonCleanSince, before.reading.nonCleanSince);
  assert.equal(after.reading.state, "not-evaluated");
  // …and the pure function agrees with the write path.
  const pure = markDevelopRedGreenRoundNoObservation(
    { ...before }, { task: "t", evaluatedAt: "2026-12-14T16:00:00.000Z", develop: "4".repeat(40) });
  assert.equal(pure.state, "not-evaluated");
  assert.equal(pure.reasonKind, GREEN_REASON);
  assert.equal(pure.develop, "4".repeat(40));
  assert.equal(pure.reds.length, before.reds.length);
  // First-round (no previous carrier) ⇒ count starts at 1, never a fabricated history (硬规则 6).
  const fresh = markDevelopRedGreenRoundNoObservation(null, { task: "t", evaluatedAt: "2026-12-14T16:00:00.000Z" });
  assert.deepEqual(fresh.reds, []);
  assert.equal(fresh.reading.consecutiveNonClean, 1);
  assert.equal(fresh.reading.nonCleanSince, "2026-12-14T16:00:00.000Z");
  // A carrier that cannot say which develop it describes is refused, not faked.
  const noSha = applyDevelopRedObservation({
    root: tmpRoot("green-round-nosha"), observation: null,
    greenRound: { task: "t", evaluatedAt: "2026-12-14T16:00:00.000Z" },
  });
  assert.equal(noSha.written, false);
  assert.equal(noSha.reason, "green-round-without-develop-sha");

  fs.rmSync(root, { recursive: true, force: true });
});

// ── AC3 ─────────────────────────────────────────────────────────────────────────────────────────────
test("AC3 — the carrier still has exactly ONE production write call site, and it is worker-driver.ts", () => {
  const callSites = [];
  for (const name of fs.readdirSync(SCRIPTS).filter((f) => f.endsWith(".ts"))) {
    const body = fs.readFileSync(path.join(SCRIPTS, name), "utf8");
    body.split("\n").forEach((line, i) => {
      if (!line.includes("writeDevelopRedSet(")) return;
      if (/^\s*(export\s+)?function\s+writeDevelopRedSet\s*\(/.test(line)) return; // the definition
      callSites.push(`${name}:${i + 1}`);
    });
  }
  assert.equal(callSites.length, 1, `expected exactly ONE write call site, got:\n${callSites.join("\n")}`);
  assert.match(callSites[0], /^worker-driver\.ts:/, `the sole writer must be worker-driver.ts, got ${callSites[0]}`);
});

// ── AC2 ─────────────────────────────────────────────────────────────────────────────────────────────
// (a) ENUMERATE the production consumers — never assume the list. A new consumer reds this test.
test("AC2 — the carrier's in-repo consumers are enumerated (a new reader must be classified here first)", () => {
  const readers = [];
  for (const name of fs.readdirSync(SCRIPTS).filter((f) => f.endsWith(".ts"))) {
    const body = fs.readFileSync(path.join(SCRIPTS, name), "utf8");
    body.split("\n").forEach((line, i) => {
      if (!line.includes("readDevelopRedSet(")) return;
      if (/^\s*export\s+function\s+readDevelopRedSet\s*\(/.test(line)) return; // the definition
      readers.push(`${name}:${i + 1}`);
    });
  }
  // Consumer 1 — worker-driver.ts, `applyDevelopRedObservation` (the write-side "read the previous carrier").
  // Consumer 2 — worker-fan-in.ts, `runBaselineEquivalence`'s rerun-list builder.
  // Consumer 3 — worker-driver.ts, `--develop-red-reading` (gap-develop-red-set-no-priority-signal AC1's
  //              READ-ONLY printer: it must neither vote on the A/B verdict nor write; asserted below).
  assert.deepEqual(readers.map((s) => s.split(":")[0]).sort(), ["worker-driver.ts", "worker-driver.ts", "worker-fan-in.ts"],
    `the consumer list changed — classify the new reader against BOTH directions before landing:\n${readers.join("\n")}`);
  assert.equal(readers.length, 3, `expected exactly 3 consumers, got:\n${readers.join("\n")}`);
});

// (b) Consumer 2 — BOTH directions on the real fan-in. The carrier's state must have NO vote:
//     ① it must not turn "not evaluated" into "this task introduced the red";
//     ② it must not turn "not evaluated" into "the baseline is clean ⇒ exempt".
//     The strongest form of both assertions is EQUALITY: identical suite/rerun output + three different
//     carrier states ⇒ byte-identical verdict. Anything that let the carrier vote would break the equality.
async function fanInWithCarrier(tag, carrier, extra = {}) {
  const task = `gap-devredset-carrier-${tag}`;
  const fx = makeFixture(`carrier-${tag}`, task);
  const MINE_FILE = "plugin/test/mine.test.mjs";
  const suiteLog = redLog(MINE_FILE, "my new test fails");
  fs.mkdirSync(path.join(fx.repo, ".quay"), { recursive: true });
  fs.writeFileSync(path.join(fx.repo, DEVELOP_RED_SET_REL), JSON.stringify(carrier, null, 2), "utf8");
  const r = await runMechanicalFanIn({
    task,
    worktree: fx.worktree,
    root: fx.repo,
    runId: `devredset-carrier-${tag}`,
    mergeTarget: "develop",
    forceSuite: true,
    scriptsDir: path.join(REPO, "plugin", "scripts"),
    slotBase: fx.slotBase,
    slotLib: SLOT_LIB,
    silenceMs: FIXTURE_SUITE_SILENCE_MS,
    ffMergeModule: FF_MERGE_MODULE,
    suiteCapture: fx.capture,
    suiteLogFile: path.join(fx.base, "suite.log"),
    suiteCommand: emit(suiteLog, 1),
    // On develop the task's file is green ⇒ nothing is red on the baseline.
    rerunCommand: emit(redLog(MINE_FILE, "my new test fails"), 1),
    baselineRerunCommand: emit(`__PERFILE__ duration_ms=1 ${MINE_FILE} passed=true end_ms=1\n`, 0),
    baselineProvisionCommand: null,
    scopedGateCommand: ["true"],
    docCheckCommand: ["true"],
    ...extra,
  });
  const view = r.baselineEquivalence?.verdict;
  const observation = r.baselineEquivalence?.developRedObservation;
  fs.rmSync(fx.base, { recursive: true, force: true });
  return { r, view, observation };
}

test("AC2 ①+② — the carrier state has NO vote on the A/B verdict (not-evaluated ≠ hard-red, ≠ exempt)", async () => {
  const D = "d".repeat(40);
  const clean = await fanInWithCarrier("clean", {
    develop: D, evaluatedAt: "2026-11-06T00:00:00.000Z", state: "clean", reasonKind: null, reason: null, reds: [],
  });
  const notEval = await fanInWithCarrier("noteval", {
    develop: D, evaluatedAt: "2026-11-06T00:00:00.000Z", state: "not-evaluated",
    reasonKind: "oom-killed", reason: "oom-killed: baseline rerun lost 3 of 4 planned files", reds: [],
  });
  // ② The not-evaluated carrier must NOT be read as "the baseline is clean" ⇒ the verdict must not be exempt.
  assert.equal(notEval.view?.kind, "hard-red",
    `not-evaluated must not exempt the task's red (direction ②), got ${JSON.stringify(notEval.view)}`);
  assert.equal(notEval.view?.reason, "task-introduced-red");
  // ① …and it must not be a *different* verdict from the clean carrier either: the carrier gets no vote at
  //    all, because the decision comes from the FRESH rerun on the develop tree (which is identical here).
  assert.deepEqual(notEval.view, clean.view,
    "the carrier's state must not change the verdict — the fresh baseline rerun decides, not the carrier");
  // Both runs really did evaluate the baseline (this is not "both failed to evaluate").
  assert.equal(notEval.observation?.state, "evaluated");
  assert.equal(clean.observation?.state, "evaluated");
  assert.deepEqual(notEval.observation?.points, []);
});

test("AC2 — a not-evaluated carrier's LAST-KNOWN reds are still re-asked on develop (empty ≠ 'nothing to re-ask')", async () => {
  const task = "gap-devredset-carrier-stale";
  const fx = makeFixture("carrier-stale", task);
  try {
    const OLD_FILE = "plugin/test/old.test.mjs";
    // The stale red must exist on DEVELOP (the baseline worktree is checked out there).
    git(fx.repo, ["checkout", "-q", "develop"]);
    write(fx.repo, OLD_FILE, "// pre-existing red, recorded in the carrier\n");
    git(fx.repo, ["add", "-A"]);
    git(fx.repo, ["commit", "-q", "-m", "add the pre-existing red file"]);
    git(fx.repo, ["checkout", "-q", "author"]);
    git(fx.worktree, ["merge", "--no-edit", "develop"]);
    const before = git(fx.repo, ["rev-parse", "develop"]).trim();
    fs.mkdirSync(path.join(fx.repo, ".quay"), { recursive: true });
    fs.writeFileSync(path.join(fx.repo, DEVELOP_RED_SET_REL), JSON.stringify({
      develop: before, evaluatedAt: "2026-11-06T00:00:00.000Z",
      state: "not-evaluated", reasonKind: "watchdog-killed", reason: "watchdog-killed: baseline rerun aborted",
      reds: [{
        key: `${OLD_FILE}::`, files: [OLD_FILE],
        firstSeenAt: "2026-11-01T00:00:00.000Z", lastSeenAt: "2026-11-05T00:00:00.000Z",
        blockedTasks: ["gap-some-earlier-task"], lastSignature: "still broken on develop",
      }],
    }, null, 2), "utf8");

    const MINE_FILE = "plugin/test/mine.test.mjs";
    const r = await runMechanicalFanIn({
      task,
      worktree: fx.worktree,
      root: fx.repo,
      runId: "devredset-carrier-stale",
      mergeTarget: "develop",
      forceSuite: true,
      scriptsDir: path.join(REPO, "plugin", "scripts"),
      slotBase: fx.slotBase,
      slotLib: SLOT_LIB,
      silenceMs: FIXTURE_SUITE_SILENCE_MS,
      ffMergeModule: FF_MERGE_MODULE,
      suiteCapture: fx.capture,
      suiteLogFile: path.join(fx.base, "suite.log"),
      suiteCommand: emit(redLog(MINE_FILE, "my new test fails"), 1),
      rerunCommand: emit(redLog(MINE_FILE, "my new test fails"), 1),
      baselineRerunCommand: emit(`__PERFILE__ duration_ms=1 ${MINE_FILE} passed=true end_ms=1\n`, 0),
      baselineProvisionCommand: null,
      scopedGateCommand: ["true"],
      docCheckCommand: ["true"],
    });
    const observation = r.baselineEquivalence?.developRedObservation;
    assert.equal(observation?.state, "evaluated");
    // The stale (last-known) red file was still put back on the baseline rerun — a not-evaluated carrier
    // is not "nothing is red", so its files must keep being re-asked (otherwise the removal signal dies).
    assert.deepEqual([...observation.evaluatedFiles].sort(), [MINE_FILE, OLD_FILE].sort(),
      `the last-known red file must be re-asked, got ${JSON.stringify(observation.evaluatedFiles)}`);
  } finally {
    fs.rmSync(fx.base, { recursive: true, force: true });
  }
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════
// gap-develop-red-set-no-priority-signal — derived reading + threshold action
//
// THE DEFECT: develop itself was red for ~4h and NOTHING escalated it. The exemption mechanism stayed
// correct (14 landings of literal-equality baseline-red-exempt) — there was simply no reading that made
// "develop has been non-clean for N consecutive evaluations" visible, so no priority action existed.
//
// The reading is a pure function of (previous reading, this evaluatedAt, this carrier state) — the clock
// is the observation's own `evaluatedAt`, never the wall clock. That is what lets BOTH arms (below and
// above the declared threshold) run on the same fixture clock and still be falsifiable.
// ════════════════════════════════════════════════════════════════════════════════════════════════════

const WORKER_DRIVER = path.join(REPO, "plugin", "scripts", "worker-driver.ts");

function applyRed(root, o, opts = {}) {
  return applyDevelopRedObservation({ root, observation: o, ...opts });
}

/** A filer that behaves like the real one: it WRITES the task file it claims to have filed and records
 *  the spec. (The streak dedup itself lives in the carrier's `prioritySignal`, not in a task-file
 *  probe — the task-file-bypass ratchet forbids reading `tasks/<id>.md` outside the ABI.) */
function makeFiler(root, filed, { ok = true } = {}) {
  return (spec) => {
    filed.push(spec);
    if (!ok) return { ok: false, taskId: spec.taskId, reason: "task edit exit 1: fixture filing failure" };
    const p = path.join(root, "tasks", `${spec.taskId}.md`);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, `---\nid: ${spec.taskId}\ntitle: fixture\nstatus: todo\nlabels: []\nextra: {}\n---\n${spec.body}`, "utf8");
    return { ok: true, taskId: spec.taskId, reason: `filed as ${spec.taskId}` };
  };
}

const RED_POINT = () => pt("plugin/test/a.test.mjs", "AC2 — a");

// ── AC1 ─────────────────────────────────────────────────────────────────────────────────────────────
test("AC1 — every evaluation lands a derived reading; clean / reds / not-evaluated are DISTINGUISHABLE", () => {
  const D = "e".repeat(40);

  // ① clean — a complete evaluation that found nothing.
  const rootClean = tmpRoot("reading-clean");
  applyRed(rootClean, obs({ develop: D, evaluatedAt: "2026-12-11T00:00:00.000Z", points: [], evaluatedFiles: ["plugin/test/a.test.mjs"] }));
  const clean = readDevelopRedSet(rootClean).set;
  assert.deepEqual(clean.reading, { consecutiveNonClean: 0, nonCleanSince: null, ageMinutes: null, state: "clean" },
    "a clean evaluation must land a zeroed reading, not a missing one");

  // ② reds — two consecutive non-clean evaluations: the count advances, the streak start is PRESERVED.
  const rootReds = tmpRoot("reading-reds");
  applyRed(rootReds, obs({ develop: D, evaluatedAt: "2026-12-11T00:00:00.000Z", points: [RED_POINT()], evaluatedFiles: ["plugin/test/a.test.mjs"] }));
  assert.equal(readDevelopRedSet(rootReds).set.reading.consecutiveNonClean, 1);
  applyRed(rootReds, obs({ develop: D, evaluatedAt: "2026-12-11T00:10:00.000Z", points: [RED_POINT()], evaluatedFiles: ["plugin/test/a.test.mjs"] }));
  const reds = readDevelopRedSet(rootReds).set;
  assert.deepEqual(reds.reading, {
    consecutiveNonClean: 2, nonCleanSince: "2026-12-11T00:00:00.000Z", ageMinutes: 10, state: "reds",
  }, "the streak start must be preserved across evaluations (else 'how long has develop been red' is unreadable)");

  // ③ not-evaluated — an unreadable evaluation must NOT zero the streak, and must stay distinguishable.
  applyRed(rootReds, {
    state: "not-evaluated", task: "gap-fixture-task", evaluatedAt: "2026-12-11T00:20:00.000Z",
    reasonKind: "incomplete", reason: "incomplete: baseline rerun is missing 1 of 2 planned files", develop: D,
  });
  const ne = readDevelopRedSet(rootReds).set;
  assert.deepEqual(ne.reading, {
    consecutiveNonClean: 3, nonCleanSince: "2026-12-11T00:00:00.000Z", ageMinutes: 20, state: "not-evaluated",
  }, "a not-evaluated round is not a clean round: the streak continues and the state says so");

  // The whole point of AC1: the THREE readings are pairwise unequal (硬规则 3b).
  assert.notDeepEqual(clean.reading, reds.reading);
  assert.notDeepEqual(clean.reading, ne.reading);
  assert.notDeepEqual(reds.reading, ne.reading);

  // …and every written carrier literally carries the field (not just the in-memory object).
  for (const r of [rootClean, rootReds]) {
    const raw = JSON.parse(fs.readFileSync(path.join(r, DEVELOP_RED_SET_REL), "utf8"));
    assert.ok("reading" in raw, `the carrier at ${r} must land the reading`);
  }
  for (const r of [rootClean, rootReds]) fs.rmSync(r, { recursive: true, force: true });
});

test("AC1 (pure) — advanceDevelopRedReading: missing history starts at 1 (never faked), clean resets, unparsable age is null", () => {
  // ⛔ 缺值 = 未查: a legacy carrier has no reading ⇒ the streak starts at 1, NOT at some invented N.
  assert.deepEqual(advanceDevelopRedReading(null, "2026-12-11T00:00:00.000Z", "reds"),
    { consecutiveNonClean: 1, nonCleanSince: "2026-12-11T00:00:00.000Z", ageMinutes: 0, state: "reds" });
  // A clean previous round is not a streak base.
  const prevClean = advanceDevelopRedReading(null, "2026-12-11T00:00:00.000Z", "clean");
  assert.deepEqual(advanceDevelopRedReading(prevClean, "2026-12-11T01:00:00.000Z", "reds"),
    { consecutiveNonClean: 1, nonCleanSince: "2026-12-11T01:00:00.000Z", ageMinutes: 0, state: "reds" });
  // A live streak advances and keeps its origin.
  const s1 = advanceDevelopRedReading(null, "2026-12-11T00:00:00.000Z", "reds");
  const s2 = advanceDevelopRedReading(s1, "2026-12-11T02:05:00.000Z", "not-evaluated");
  assert.equal(s2.consecutiveNonClean, 2);
  assert.equal(s2.nonCleanSince, "2026-12-11T00:00:00.000Z");
  assert.equal(s2.ageMinutes, 125);
  assert.equal(s2.state, "not-evaluated");
  // Unparsable timestamps ⇒ age is null (⛔ not 0 — 0 is a real age).
  assert.equal(minutesBetween("not-a-date", "2026-12-11T00:00:00.000Z"), null);
  assert.equal(minutesBetween("2026-12-11T01:00:00.000Z", "2026-12-11T00:00:00.000Z"), null, "a reversed clock is unreadable");
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════
// gap-develop-baseline-fix-20261214t1839z — a red round with NO failing test line never observed develop
//   Production reading: 2026-12-14T18:39Z / 19:40Z both wrote `not-evaluated` (task-side signatures
//   "unattributable") ⇒ consecutiveNonClean 2 + age 61min ⇒ a `priority:p1` baseline-fix task was filed
//   while the 18:13Z REAL evaluation had develop at `reds: 0` (clean). The two causes are separate:
//     ① the false failing line (a ✔ test name quoting `__PERFILE__ … passed=false`) — fixed in the parser
//        (`worker-fan-in-spec-attribution.test.mjs` pins it);
//     ② the residual one pinned here — with the honest reading there are ZERO failing lines, i.e. the
//        suite red is not a test-level failure, so NOT ONE baseline file ran: that round is not an
//        observation of develop and must not advance the non-clean streak (nor claim clean).
// ════════════════════════════════════════════════════════════════════════════════════════════════════
test("AC2 (streak axis) — `no-task-side-failures` CARRIES the streak; an unreadable input still ADVANCES it", () => {
  const D = "5".repeat(40);
  const SINCE = "2026-12-14T18:39:13.139Z";
  const live = { consecutiveNonClean: 2, nonCleanSince: SINCE, ageMinutes: 0, state: "not-evaluated" };
  // ① the carry: the count does NOT move (this round ran zero baseline files ⇒ not a new observation).
  assert.deepEqual(carryDevelopRedReading(live, "2026-12-14T19:40:47.128Z"), {
    consecutiveNonClean: 2, nonCleanSince: SINCE, ageMinutes: 61, state: "not-evaluated",
  }, "a round that observed nothing must not push the streak across the threshold");
  // ② ⛔ not zeroed either: only a CLEAN evaluation may zero it (硬规则 3b — no observation ≠ clean).
  assert.notEqual(carryDevelopRedReading(live, "2026-12-14T19:40:47.128Z").consecutiveNonClean, 0);
  // ③ 缺值 = 未查: no previous reading ⇒ no invented history.
  assert.deepEqual(carryDevelopRedReading(null, "2026-12-14T19:40:47.128Z"), {
    consecutiveNonClean: 1, nonCleanSince: "2026-12-14T19:40:47.128Z", ageMinutes: 0, state: "not-evaluated",
  });

  // ④ Negative control through the REAL write path: the SAME carrier + a genuinely unreadable input
  //    (failing lines that resolve to no file) still advances the streak — the escalation signal stays.
  const root = tmpRoot("streak-axis");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(path.join(root, DEVELOP_RED_SET_REL), JSON.stringify({
    develop: D, evaluatedAt: SINCE, state: "not-evaluated", reasonKind: "incomplete", reason: "fixture",
    reds: [], reading: live, prioritySignal: developRedPrioritySignal(live, SINCE, { knownReds: 0, reasonKind: "incomplete" }),
  }), "utf8");
  applyDevelopRedObservation({ root, observation: {
    state: "not-evaluated", task: "gap-fixture-task", evaluatedAt: "2026-12-14T19:40:47.128Z",
    reasonKind: "no-task-side-failures", reason: "suite log names no failing test line", develop: D,
  } });
  const carried = readDevelopRedSet(root).set;
  assert.equal(carried.reading.consecutiveNonClean, 2, "the carrier must carry, not advance");
  assert.equal(carried.reading.nonCleanSince, SINCE, "the streak origin is preserved");
  assert.equal(carried.state, "not-evaluated", "no observation must never be written as clean");
  assert.equal(carried.reasonKind, "no-task-side-failures");

  applyDevelopRedObservation({ root, observation: {
    state: "not-evaluated", task: "gap-fixture-task", evaluatedAt: "2026-12-14T20:10:47.128Z",
    reasonKind: "task-side-signatures-unevaluable", reason: "no runnable failing-file set: failing-lines-unattributable-to-files",
    develop: D,
  } });
  const advanced = readDevelopRedSet(root).set;
  assert.equal(advanced.reading.consecutiveNonClean, 3, "an UNREADABLE task-side reading is still an escalation");
  assert.equal(advanced.reading.nonCleanSince, SINCE);
  fs.rmSync(root, { recursive: true, force: true });
});

test("AC1 (runnable command) — `--develop-red-reading` prints the reading from the REAL carrier, read-only", () => {
  const root = tmpRoot("reading-cli");
  const D = "e".repeat(40);
  applyRed(root, obs({ develop: D, evaluatedAt: "2026-12-11T00:00:00.000Z", points: [RED_POINT()], evaluatedFiles: ["plugin/test/a.test.mjs"] }));
  applyRed(root, obs({ develop: D, evaluatedAt: "2026-12-11T00:10:00.000Z", points: [RED_POINT()], evaluatedFiles: ["plugin/test/a.test.mjs"] }));

  const file = path.join(root, DEVELOP_RED_SET_REL);
  const before = { bytes: fs.readFileSync(file, "utf8"), mtime: fs.statSync(file).mtimeMs };
  const out = execFileSync("node", [
    "--no-warnings", "--experimental-strip-types", WORKER_DRIVER, "--develop-red-reading", "--root", root,
  ], { encoding: "utf8" });
  const report = JSON.parse(out.trim());
  assert.equal(report.carrier, DEVELOP_RED_SET_REL);
  assert.equal(report.evaluated, true);
  assert.equal(report.state, "reds");
  assert.equal(report.derived, false);
  assert.deepEqual(report.reading, {
    consecutiveNonClean: 2, nonCleanSince: "2026-12-11T00:00:00.000Z", ageMinutes: 10, state: "reds",
  });
  assert.deepEqual(report.threshold, { consecutiveNonClean: 3, ageMinutes: 60 });
  assert.equal(report.crossed, false, "2 rounds / 10 min is below both arms");
  assert.ok(report.liveAgeMinutes >= 10, `live age must be measured from the streak start, got ${report.liveAgeMinutes}`);
  // ⛔ read-only: printing the reading does not touch the carrier.
  assert.equal(fs.readFileSync(file, "utf8"), before.bytes);
  assert.equal(fs.statSync(file).mtimeMs, before.mtime);

  // A LEGACY carrier (no reading field) is still printable: the age is DERIVED from the real red entries,
  // but the streak count stays null — unknown is not 1, and is not 0 (硬规则 6).
  const legacy = tmpRoot("reading-cli-legacy");
  fs.mkdirSync(path.join(legacy, ".quay"), { recursive: true });
  fs.writeFileSync(path.join(legacy, DEVELOP_RED_SET_REL), JSON.stringify({
    develop: D, evaluatedAt: "2026-12-11T00:00:00.000Z", reds: [{
      key: "plugin/test/a.test.mjs::", files: ["plugin/test/a.test.mjs"],
      firstSeenAt: "2026-12-10T00:00:00.000Z", lastSeenAt: "2026-12-11T00:00:00.000Z",
      blockedTasks: ["t"], lastSignature: "x",
    }],
  }, null, 2), "utf8");
  const legacyReport = JSON.parse(execFileSync("node", [
    "--no-warnings", "--experimental-strip-types", WORKER_DRIVER, "--develop-red-reading", "--root", legacy,
  ], { encoding: "utf8" }).trim());
  assert.equal(legacyReport.evaluated, true);
  assert.equal(legacyReport.reading, null, "an old carrier has no streak count — ⛔ do not fabricate one");
  assert.equal(legacyReport.derived, true);
  assert.equal(legacyReport.crossed, false, "no reading ⇒ no threshold crossing (and that is distinguishable from clean)");
  assert.ok(legacyReport.liveAgeMinutes >= 60, `the derived age must come from the real red firstSeenAt, got ${legacyReport.liveAgeMinutes}`);

  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(legacy, { recursive: true, force: true });
});

// ── AC2 ─────────────────────────────────────────────────────────────────────────────────────────────
test("AC2 (below) — under the declared threshold the driver does NOTHING (no event, no filing)", () => {
  const root = tmpRoot("below-threshold");
  const D = "f".repeat(40);
  const filed = [];
  const pri = { enabled: true, filer: makeFiler(root, filed) };
  // Same fixture clock for both arms: rounds at t0 and t0+10min ⇒ N=2 (<3), T=10 (<60).
  const rounds = ["2026-12-11T00:00:00.000Z", "2026-12-11T00:10:00.000Z"];
  for (const at of rounds) {
    const res = applyRed(root, obs({ develop: D, evaluatedAt: at, points: [RED_POINT()], evaluatedFiles: ["plugin/test/a.test.mjs"] }), { priority: pri });
    assert.equal(res.written, true, res.reason ?? "");
    assert.equal(res.prioritySignal.crossed, false, `round ${at} must not cross`);
    assert.deepEqual(res.prioritySignal.triggeredBy, []);
    assert.equal(res.prioritySignal.action, "none");
    assert.equal(res.prioritySignal.taskId, null);
  }
  assert.equal(filed.length, 0, "below the threshold the driver must do NOTHING");
  assert.equal(readDevelopRedSet(root).set.reading.consecutiveNonClean, 2);
  // The carrier still carries the decision (crossed:false) — the absence of an action is READABLE.
  const rec = JSON.parse(fs.readFileSync(path.join(root, DEVELOP_RED_SET_REL), "utf8")).prioritySignal;
  assert.equal(rec.crossed, false);
  assert.equal(rec.action, "none");
  fs.rmSync(root, { recursive: true, force: true });
});

test("AC2 (above, N arm) — crossing N consecutive non-clean files ONE priority:p1 baseline-fix task, then dedups", () => {
  const root = tmpRoot("above-n");
  const D = "f".repeat(40);
  const filed = [];
  const pri = { enabled: true, filer: makeFiler(root, filed) };
  const at = ["2026-12-11T00:00:00.000Z", "2026-12-11T00:10:00.000Z", "2026-12-11T00:20:00.000Z"];
  let res;
  for (const t of at) {
    res = applyRed(root, obs({ develop: D, evaluatedAt: t, points: [RED_POINT()], evaluatedFiles: ["plugin/test/a.test.mjs"] }), { priority: pri });
  }
  assert.equal(res.reading.consecutiveNonClean, DEVELOP_RED_PRIORITY_THRESHOLDS.consecutiveNonClean);
  assert.equal(res.prioritySignal.crossed, true);
  assert.deepEqual(res.prioritySignal.triggeredBy, ["consecutiveNonClean"], "10 minutes is below the T arm, so only N fired");
  assert.equal(res.prioritySignal.action, "filed");
  assert.equal(filed.length, 1, "exactly one task for the streak");

  // The filed spec is a real priority filing: p1 label (an EXISTING mechanism reader), provider-ABI body.
  const spec = filed[0];
  assert.ok(spec.labels.includes("priority:p1"), `the filed task must carry the priority label, got ${JSON.stringify(spec.labels)}`);
  assert.match(spec.taskId, /^gap-develop-baseline-fix-[0-9]{8}t[0-9]{4}z$/);
  assert.equal(spec.extra.kind, "develop-red-priority");
  assert.match(spec.body, /^## Finding/m);
  assert.match(spec.body, /^## Touches/m);
  assert.ok(spec.body.includes(`- tasks/${spec.taskId}.md`), "the filed task must self-touch (promotion gate)");
  assert.ok(spec.body.includes("plugin/test/a.test.mjs"), "the red file must be declared in Touches");
  assert.match(spec.body, /^## AC（draft）/m);
  assert.match(spec.body, /^## DoD（draft）/m);

  // Round 4: the SAME streak must not file a second task.
  res = applyRed(root, obs({ develop: D, evaluatedAt: "2026-12-11T00:30:00.000Z", points: [RED_POINT()], evaluatedFiles: ["plugin/test/a.test.mjs"] }), { priority: pri });
  assert.equal(res.prioritySignal.crossed, true);
  assert.equal(res.prioritySignal.action, "already-filed");
  assert.equal(res.prioritySignal.taskId, spec.taskId);
  assert.equal(filed.length, 1, "同一连续段只立一次案");
  fs.rmSync(root, { recursive: true, force: true });
});

// ── the FILED BODY must be landable by the flip gate ────────────────────────────────────────────────
// 病（2026-12-15T13:19Z 的生产实例）：`renderDevelopRedPriorityBody` 把 `（待外部）` 写进反引号里
// （`` `（待外部）` ``），于是条目的最后一个文本是**反引号**，而 `isExternalVerificationItem` 是
// **位置判据** `/（待外部）\s*[。.]*\s*$/` ⇒ 判成「未标注」⇒ fail-closed 默认读成 `（待本任务）` ⇒
// `fan-in-ac-completion-gate` 拒翻 ⇒ 每一条机械立出的基线修复任务一到就要一个 worker 轮次去重写自己的
// AC 文本。判据不是「body 里出现了 `（待外部）` 这个词」（那在反引号里也成立），而是**shipped 分类器
// 对它的回答**。
test("AC2 (filing spec) — the mechanically filed body is LANDABLE: the shipped classifier reads its two （待外部） items as external", () => {
  const root = tmpRoot("filed-body-landable");
  const D = "f".repeat(40);
  const filed = [];
  const pri = { enabled: true, filer: makeFiler(root, filed) };
  for (const t of ["2026-12-11T00:00:00.000Z", "2026-12-11T00:10:00.000Z", "2026-12-11T00:20:00.000Z"]) {
    applyRed(root, obs({ develop: D, evaluatedAt: t, points: [RED_POINT()], evaluatedFiles: ["plugin/test/a.test.mjs"] }), { priority: pri });
  }
  assert.equal(filed.length, 1, "premise: the streak filed one task");
  const body = filed[0].body;

  const items = body.split("\n").filter((l) => /^- \[ \]/.test(l)).map((l) => l.replace(/^- \[ \] /, ""));
  assert.equal(items.length, 3, `premise: two AC items + one DoD item, got ${JSON.stringify(items)}`);
  // Every unchecked item is READ by the shipped classifier as the enum value the template declares.
  assert.equal(isExternalVerificationItem(items[0]), false, "AC1 is this executor's own arm — （待本任务） must NOT read as external");
  assert.equal(isExternalVerificationItem(items[1]), true, "AC2 declares （待外部） — the shipped classifier must SEE it (a backtick-wrapped marker is invisible)");
  assert.equal(isExternalVerificationItem(items[2]), true, "the DoD item declares （待外部） — same");

  // …and the gate the fan-in actually runs agrees: refused as filed (the executor's arm is open)…
  assert.equal(flipAcGateVerdict(body).status, "fail", "as filed, the executor still owes its own arm");
  // …and LANDABLE the moment the executor ticks its own arm. This is the reading the defect broke:
  // pre-fix this stayed `fail` forever, because the two （待外部） items were read as 待本任务.
  const ticked = body.replace("- [ ] `node --test", "- [x] `node --test");
  const verdict = flipAcGateVerdict(ticked);
  assert.equal(verdict.status, "pass-external", `AC1 ticked ⇒ only （待外部） items remain ⇒ flip allowed, got ${JSON.stringify(verdict)}`);
  assert.equal(verdict.total, 3);
  assert.equal(verdict.checked, 1);
  fs.rmSync(root, { recursive: true, force: true });
});

test("AC2 (above, T arm) — 2 rounds that span >= 60 minutes cross on ageMinutes alone", () => {
  const root = tmpRoot("above-t");
  const D = "f".repeat(40);
  const filed = [];
  const pri = { enabled: true, filer: makeFiler(root, filed) };
  applyRed(root, obs({ develop: D, evaluatedAt: "2026-12-11T00:00:00.000Z", points: [RED_POINT()], evaluatedFiles: ["plugin/test/a.test.mjs"] }), { priority: pri });
  const res = applyRed(root, obs({ develop: D, evaluatedAt: "2026-12-11T01:01:00.000Z", points: [RED_POINT()], evaluatedFiles: ["plugin/test/a.test.mjs"] }), { priority: pri });
  assert.equal(res.reading.consecutiveNonClean, 2, "the N arm is still below its threshold…");
  assert.equal(res.reading.ageMinutes, 61);
  assert.equal(res.prioritySignal.crossed, true, "…but the T arm fires");
  assert.deepEqual(res.prioritySignal.triggeredBy, ["ageMinutes"]);
  assert.equal(res.prioritySignal.action, "filed");
  assert.equal(filed.length, 1);
  fs.rmSync(root, { recursive: true, force: true });
});

test("AC2 (failure arm) — a failed filing is recorded as filing-failed with the verbatim reason (not swallowed)", () => {
  const root = tmpRoot("filing-failed");
  const D = "f".repeat(40);
  const filed = [];
  const pri = { enabled: true, filer: makeFiler(root, filed, { ok: false }) };
  let res;
  for (const t of ["2026-12-11T00:00:00.000Z", "2026-12-11T00:10:00.000Z", "2026-12-11T00:20:00.000Z"]) {
    res = applyRed(root, obs({ develop: D, evaluatedAt: t, points: [RED_POINT()], evaluatedFiles: ["plugin/test/a.test.mjs"] }), { priority: pri });
  }
  assert.equal(res.prioritySignal.action, "filing-failed");
  assert.equal(res.prioritySignal.taskId, null);
  assert.match(String(res.prioritySignal.reason), /fixture filing failure/);
  assert.ok(res.prioritySignal.actedAt !== null);
  // ⛔ 读不懂 ≠ 已处理: the failed filing is IN the carrier, so the next round retries instead of claiming done.
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, DEVELOP_RED_SET_REL), "utf8")).prioritySignal.action, "filing-failed");
  fs.rmSync(root, { recursive: true, force: true });
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════
// gap-develop-red-priority-filer-cli-unresolvable-in-consumer-host — the real production topology:
// a CONSUMER host (no `packages/` tree) whose task store CLI lives in the kernel's vendored bundle.
// The old filer spawned `path.join(root, "packages", "quay-native", "bin", "quay-native.ts")` literally
// ⇒ MODULE_NOT_FOUND every round, and `filing-failed` was not a terminal condition ⇒ the baseline-fix
// task was NEVER filed (claudecodeui 2026-12-14, `action:"filing-failed"` + `taskId:null`).
// ════════════════════════════════════════════════════════════════════════════════════════════════════
const KERNEL_PLUGIN_ROOT = path.join(REPO, "plugin");
// The contract token is pinned HERE as a literal, not imported from the implementation: a test that
// reads the same constant it asserts on cannot detect a rename (硬规则 4 — the reading must be able
// to go false). If the carrier's token changes, this arm must red.
const CLI_NOT_RESOLVABLE = "cli-not-resolvable";

function baselineFixSpec(taskId) {
  return {
    taskId,
    title: "fixture: develop baseline fix",
    labels: ["gap", "priority:p1"],
    extra: { kind: "develop-red-priority" },
    body: [
      "## Finding",
      "fixture baseline red",
      "",
      "## Touches",
      `- tasks/${taskId}.md`,
      "",
    ].join("\n"),
  };
}

test("AC1 (consumer-host topology) — a root with NO packages/ resolves the VENDORED CLI and the task really lands", () => {
  const root = tmpRoot("consumer-host-resolvable");
  try {
    assert.equal(fs.existsSync(path.join(root, "packages")), false,
      "the fixture MUST be the third-party topology (no packages/ tree) — otherwise this arm proves nothing");
    const vendored = path.join(KERNEL_PLUGIN_ROOT, "vendor", "quay-native", "dist", "quay-native.js");
    assert.equal(fs.existsSync(vendored), true, `the kernel fixture must carry the vendored bundle: ${vendored}`);

    const spec = baselineFixSpec("gap-develop-baseline-fix-20261215t0000z");
    const res = fileDevelopRedPriorityTask(root, spec, { kernelPluginRoot: KERNEL_PLUGIN_ROOT });

    assert.equal(res.ok, true, `the filer must resolve the vendored bundle, got: ${res.reason}`);
    assert.equal(res.taskId, spec.taskId);
    // The carrier is the FILE on disk — a returned `ok` alone would not prove a filing happened.
    const hits = fs.readdirSync(path.join(root, "tasks")).filter((f) => /^gap-develop-baseline-fix-.*\.md$/.test(f));
    assert.ok(hits.length >= 1, `filed_task_files must be >= 1, got ${hits.length}`);
    const raw = fs.readFileSync(path.join(root, "tasks", hits[0]), "utf8");
    assert.match(raw, new RegExp(`^id: ${spec.taskId}$`, "m"), "the landed file must carry the spec's id");
    assert.match(raw, /^title: "?fixture: develop baseline fix"?$/m);
    assert.match(raw, /^## Finding$/m, "the body must survive the CLI round-trip");
    // eslint-disable-next-line no-console
    console.log(`AC1 ls hits: ${hits.map((f) => `tasks/${f}`).join(" ")}`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC2 (negative control) — unresolvable CLI is `cli-not-resolvable` with the tried paths, and the same streak does NOT re-spawn", () => {
  const root = tmpRoot("consumer-host-unresolvable");
  try {
    const D = "f".repeat(40);
    // kernelPluginRoot:null = a host with NEITHER a packages/ tree NOR a kernel root (hermetic negative control).
    const pri = { enabled: true, kernelPluginRoot: null };
    const times = ["2026-12-11T00:00:00.000Z", "2026-12-11T00:10:00.000Z", "2026-12-11T00:20:00.000Z"];
    let res;
    for (const t of times) {
      res = applyRed(root, obs({ develop: D, evaluatedAt: t, points: [RED_POINT()], evaluatedFiles: ["plugin/test/a.test.mjs"] }), { priority: pri });
    }
    assert.equal(res.prioritySignal.crossed, true, "round 3 must cross the declared N threshold");
    assert.equal(res.prioritySignal.action, "filing-failed");
    assert.equal(res.prioritySignal.taskId, null);
    const firstReason = String(res.prioritySignal.reason);
    // 独立取值 + 尝试过的路径（⛔ 不是泛泛的 spawn error）。
    assert.match(firstReason, new RegExp(`^${CLI_NOT_RESOLVABLE}:`));
    assert.ok(firstReason.includes(path.join(root, "packages", "quay-native", "bin", "quay-native.ts")),
      `the reason must name the path that was tried, got: ${firstReason}`);
    assert.equal(fs.existsSync(path.join(root, "tasks")), false, "nothing may be filed when the CLI is unresolvable");

    // DISCRIMINATING NEGATIVE CONTROL: after the first failure, make the SOURCE-CHECKOUT layout
    // resolvable by planting an executable that would leave a marker if it were ever spawned.
    // (Without the streak dedup, round 4 would resolve it and create the marker.)
    const planted = path.join(root, "packages", "quay-native", "bin", "quay-native.ts");
    fs.mkdirSync(path.dirname(planted), { recursive: true });
    const marker = path.join(root, "spawn-marker.txt");
    fs.writeFileSync(planted, `import fs from "node:fs";\nfs.writeFileSync(${JSON.stringify(marker)}, "spawned");\n`);

    const round4 = applyRed(root, obs({ develop: D, evaluatedAt: "2026-12-11T00:30:00.000Z", points: [RED_POINT()], evaluatedFiles: ["plugin/test/a.test.mjs"] }), { priority: pri });
    assert.equal(round4.prioritySignal.crossed, true);
    assert.equal(round4.prioritySignal.action, "already-attempted",
      "same streak + cli-not-resolvable ⇒ the independent value, ⛔ not filing-failed and ⛔ not filed");
    assert.equal(round4.prioritySignal.taskId, null);
    assert.equal(round4.prioritySignal.reason, firstReason, "the verbatim original reason must be preserved, not re-derived");
    assert.equal(fs.existsSync(marker), false,
      "the same streak must NOT spawn again (the planted CLI would have created the marker)");
    // eslint-disable-next-line no-console
    console.log(`AC2 reason (round 3): ${firstReason}`);
    // eslint-disable-next-line no-console
    console.log(`AC2 reason (round 4): ${round4.prioritySignal.reason}`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC2 — the pure spec builder: a not-evaluated streak with no known red files still yields a valid, self-touching task", () => {
  const D = "f".repeat(40);
  const set = markDevelopRedNotEvaluated(null, {
    state: "not-evaluated", task: "t", evaluatedAt: "2026-12-11T00:00:00.000Z",
    reasonKind: "oom-killed", reason: "oom-killed: baseline rerun lost 5 of 6 planned files", develop: D,
  });
  // Cross the T arm with three not-evaluated rounds spaced an hour apart.
  const s2 = markDevelopRedNotEvaluated(set, {
    state: "not-evaluated", task: "t", evaluatedAt: "2026-12-11T01:30:00.000Z",
    reasonKind: "oom-killed", reason: "oom-killed: baseline rerun lost 5 of 6 planned files", develop: D,
  });
  assert.equal(s2.reading.consecutiveNonClean, 2);
  assert.equal(s2.reading.ageMinutes, 90);
  const signal = developRedPrioritySignal(s2.reading, s2.evaluatedAt, { knownReds: 0, reasonKind: "oom-killed" });
  assert.equal(signal.crossed, true);
  const spec = developRedPriorityTaskSpec(s2, s2.reading, signal);
  assert.deepEqual(spec.labels, ["gap", "priority:p1"]);
  assert.ok(spec.body.includes(`- tasks/${spec.taskId}.md`));
  assert.match(spec.body, /not-evaluated/);
  // …and the clean state can NEVER produce a crossed signal (the ladder is one-directional).
  const cleanReading = advanceDevelopRedReading(null, "2026-12-11T00:00:00.000Z", "clean");
  assert.equal(developRedPrioritySignal(cleanReading, "2026-12-11T00:00:00.000Z", { knownReds: 0, reasonKind: null }).crossed, false);
});

// ── AC4 / DoD negative control ──────────────────────────────────────────────────────────────────────
test("AC4 — a clean evaluation zeroes the reading, takes no action, and the tri-state semantics are unchanged", () => {
  const root = tmpRoot("clean-resets");
  const D = "f".repeat(40);
  const filed = [];
  const pri = { enabled: true, filer: makeFiler(root, filed) };
  applyRed(root, obs({ develop: D, evaluatedAt: "2026-12-11T00:00:00.000Z", points: [RED_POINT()], evaluatedFiles: ["plugin/test/a.test.mjs"] }), { priority: pri });
  applyRed(root, obs({ develop: D, evaluatedAt: "2026-12-11T00:10:00.000Z", points: [RED_POINT()], evaluatedFiles: ["plugin/test/a.test.mjs"] }), { priority: pri });
  const res = applyRed(root, obs({ develop: D, evaluatedAt: "2026-12-11T00:20:00.000Z", points: [], evaluatedFiles: ["plugin/test/a.test.mjs"] }), { priority: pri });
  assert.equal(res.state, "clean");
  assert.deepEqual(res.reading, { consecutiveNonClean: 0, nonCleanSince: null, ageMinutes: null, state: "clean" });
  assert.equal(res.prioritySignal.crossed, false);
  assert.equal(res.prioritySignal.action, "none");
  assert.equal(filed.length, 0, "a clean evaluation must not file anything");

  // The existing tri-state semantics are LITERALLY unchanged: the same inputs still produce the same
  // state/reason/reds shape (the new fields are additive).
  const literal = maintainDevelopRedSet(null, obs({
    develop: D, evaluatedAt: "2026-12-11T00:00:00.000Z", points: [RED_POINT()], evaluatedFiles: ["plugin/test/a.test.mjs"],
  }), { developAdvanced: true });
  assert.equal(literal.state, "reds");
  assert.equal(literal.reasonKind, null);
  assert.equal(literal.reason, null);
  assert.equal(literal.reds.length, 1);
  assert.equal(developRedSetView(readDevelopRedSet(root)).kind, "clean");
  // ⛔ the projection ignores the reading: a clean carrier with a reading and one without are BOTH clean.
  const withReading = readDevelopRedSet(root).set;
  assert.deepEqual(developRedSetView({ evaluated: true, set: { ...withReading, reading: null, prioritySignal: null } }).kind, "clean");
  // A new streak after the clean round starts at 1 — the previous streak is not resurrected.
  const next = applyRed(root, obs({ develop: D, evaluatedAt: "2026-12-11T00:30:00.000Z", points: [RED_POINT()], evaluatedFiles: ["plugin/test/a.test.mjs"] }), { priority: pri });
  assert.equal(next.reading.consecutiveNonClean, 1);
  fs.rmSync(root, { recursive: true, force: true });
});

test("DoD negative control — turning the derived reading OFF removes the action while the tri-state carrier is unchanged", () => {
  const D = "9".repeat(40);
  const at = ["2026-12-11T00:00:00.000Z", "2026-12-11T00:10:00.000Z", "2026-12-11T00:20:00.000Z"];

  // ARM A — reading ON (the production behavior): the threshold is crossed and the task is filed.
  const rootOn = tmpRoot("dod-on");
  const filedOn = [];
  const priOn = { enabled: true, filer: makeFiler(rootOn, filedOn) };
  let on;
  for (const t of at) on = applyRed(rootOn, obs({ develop: D, evaluatedAt: t, points: [RED_POINT()], evaluatedFiles: ["plugin/test/a.test.mjs"] }), { priority: priOn });
  assert.equal(on.prioritySignal.crossed, true);
  assert.equal(on.prioritySignal.action, "filed");
  assert.equal(filedOn.length, 1);

  // ARM B — reading OFF (the mutation): the same fixture clock, the same observations, the same carrier
  // state… and NO action.
  const rootOff = tmpRoot("dod-off");
  const filedOff = [];
  const priOff = { enabled: true, deriveReading: false, filer: makeFiler(rootOff, filedOff) };
  let off;
  for (const t of at) off = applyRed(rootOff, obs({ develop: D, evaluatedAt: t, points: [RED_POINT()], evaluatedFiles: ["plugin/test/a.test.mjs"] }), { priority: priOff });
  assert.equal(off.reading, null, "the derived reading was turned off");
  assert.equal(off.prioritySignal.crossed, false, "no reading ⇒ no crossing");
  assert.equal(off.prioritySignal.action, "none");
  assert.equal(filedOff.length, 0, "the action is DRIVEN by the reading — not a bypass");

  // …while the parts the exemption mechanism reads are byte-identical between the two arms.
  const carrierOn = JSON.parse(fs.readFileSync(path.join(rootOn, DEVELOP_RED_SET_REL), "utf8"));
  const carrierOff = JSON.parse(fs.readFileSync(path.join(rootOff, DEVELOP_RED_SET_REL), "utf8"));
  assert.equal(carrierOn.state, carrierOff.state);
  assert.equal(carrierOn.develop, carrierOff.develop);
  assert.equal(carrierOn.reasonKind, carrierOff.reasonKind);
  assert.equal(carrierOn.reason, carrierOff.reason);
  assert.deepEqual(carrierOn.reds, carrierOff.reds, "the red set (the exemption input) is unchanged by the reading");
  // The projection that feeds the baseline-red exemption is identical: BOTH are 'reds'.
  assert.equal(developRedSetView({ evaluated: true, set: carrierOn }).kind, "reds");
  assert.equal(developRedSetView({ evaluated: true, set: carrierOff }).kind, "reds");

  fs.rmSync(rootOn, { recursive: true, force: true });
  fs.rmSync(rootOff, { recursive: true, force: true });
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════
// gap-develop-baseline-fix-20261215t0822z — a GREEN round with NO known red is not a priority signal
//
// PRODUCTION READING (`.quay/develop-red-set.json`, 2026-12-15T09:47:36Z):
//   {"state":"not-evaluated","reasonKind":"no-observation-on-green-round","reds":[],
//    "reading":{"consecutiveNonClean":1,"nonCleanSince":"2026-12-15T08:22:57.000Z","ageMinutes":84},
//    "prioritySignal":{"crossed":true,"triggeredBy":["ageMinutes"],"action":"filed",
//                      "taskId":"gap-develop-baseline-fix-20261215t0822z"}}
// The streak started on a GREEN round (suite-end ok at 08:22:57Z) from a CLEAN carrier; every later
// round was green too (no `baseline-red` step in `.quay/fan-in-step-trace.jsonl`). The age arm then
// crossed 60min and filed a "fix the develop baseline" p1 task whose body lists NO red file — the
// requested action has no object. `suppressed` is the honest third value: this axis had no input.
// ⛔ The suppression is NARROW (green round + zero known reds): a round that TRIED and failed to read
// develop (`oom-killed`, `task-side-signatures-unevaluable`, …) is still an escalation.
// ════════════════════════════════════════════════════════════════════════════════════════════════════

/** The verbatim production carrier above (reds empty, green-round reason, an 84-minute streak). */
const PRODUCTION_GREEN_CARRIER = () => ({
  develop: "5271ab41ff1bdb3035aef59fd9a8b1c42b727b19",
  evaluatedAt: "2026-12-15T09:47:36.000Z",
  state: "not-evaluated",
  reasonKind: "no-observation-on-green-round",
  reason: "no-observation-on-green-round",
  reds: [],
  reading: {
    consecutiveNonClean: 1, nonCleanSince: "2026-12-15T08:22:57.000Z", ageMinutes: 84, state: "not-evaluated",
  },
  prioritySignal: null,
});

function seedCarrier(root, set) {
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(path.join(root, DEVELOP_RED_SET_REL), JSON.stringify(set, null, 2), "utf8");
}

test("AC1 (production replay) — a green round with zero known reds does NOT cross and files NOTHING", () => {
  const root = tmpRoot("green-no-reds");
  seedCarrier(root, PRODUCTION_GREEN_CARRIER());
  const filed = [];
  const pri = { enabled: true, filer: makeFiler(root, filed) };
  // The next round is green too (same shape the production trace shows: no baseline-red step).
  const res = applyDevelopRedObservation({
    root,
    greenRound: { task: "gap-fixture-task", evaluatedAt: "2026-12-15T10:30:00.000Z", develop: "5".repeat(40) },
    priority: pri,
  });
  assert.equal(res.written, true, res.reason ?? "");
  // The carrier keeps its honest tri-state reading (the green round is not clean, the streak is carried).
  assert.equal(res.state, "not-evaluated");
  assert.equal(res.reading.consecutiveNonClean, 1);
  assert.ok(res.reading.ageMinutes >= 60, `the fixture must span the age arm, got ${res.reading.ageMinutes}`);
  // …but the priority axis is SUPPRESSED, and suppressed is a value of its own (⛔ not "below threshold").
  assert.equal(res.prioritySignal.crossed, false);
  assert.deepEqual(res.prioritySignal.triggeredBy, []);
  assert.equal(res.prioritySignal.suppressed, "no-observation-on-green-round");
  assert.equal(res.prioritySignal.action, "none");
  assert.equal(res.prioritySignal.taskId, null);
  assert.equal(filed.length, 0, "a green round with no known red must NOT file a baseline-fix task");
  // The record survives the round-trip through the carrier validator (self-consistent on disk).
  const onDisk = readDevelopRedSet(root);
  assert.equal(onDisk.evaluated, true, onDisk.evaluated ? "" : onDisk.reason);
  assert.equal(onDisk.set.prioritySignal.suppressed, "no-observation-on-green-round");
  assert.equal(onDisk.set.prioritySignal.crossed, false);
  fs.rmSync(root, { recursive: true, force: true });
});

test("AC1 (read side) — the production green-round carrier prints crossed:false + the suppression token", () => {
  const root = tmpRoot("green-no-reds-read");
  seedCarrier(root, PRODUCTION_GREEN_CARRIER());
  const report = JSON.parse(execFileSync("node", [
    "--no-warnings", "--experimental-strip-types", WORKER_DRIVER, "--develop-red-reading", "--root", root,
  ], { encoding: "utf8" }).trim());
  assert.equal(report.state, "not-evaluated", "the tri-state is unchanged by the suppression");
  assert.equal(report.reds, 0);
  assert.equal(report.reading.consecutiveNonClean, 1);
  assert.equal(report.crossed, false, "the 84-minute green-round streak must not read as a crossed signal");
  assert.deepEqual(report.triggeredBy, []);
  assert.equal(report.suppressed, "no-observation-on-green-round");
  fs.rmSync(root, { recursive: true, force: true });
});

test("AC2 (negative control) — a round that TRIED to read develop and failed still crosses with zero reds", () => {
  const live = {
    consecutiveNonClean: 2, nonCleanSince: "2026-12-15T08:00:00.000Z", ageMinutes: 90, state: "not-evaluated",
  };
  // The SAME reading + zero known reds, but the round is an unreadable evaluation (not a green round):
  // that is a genuine escalation ("fix the baseline evaluation") and must NOT be suppressed.
  const signal = developRedPrioritySignal(live, "2026-12-15T09:30:00.000Z", { knownReds: 0, reasonKind: "oom-killed" });
  assert.equal(signal.crossed, true);
  assert.deepEqual(signal.triggeredBy, ["ageMinutes"]);
  assert.equal(signal.suppressed, null);
});

test("AC2 (negative control) — a green round carrying a KNOWN red still crosses (the stale-red arm survives)", () => {
  const live = {
    consecutiveNonClean: 2, nonCleanSince: "2026-12-15T08:00:00.000Z", ageMinutes: 90, state: "not-evaluated",
  };
  const signal = developRedPrioritySignal(live, "2026-12-15T09:30:00.000Z", {
    knownReds: 1, reasonKind: "no-observation-on-green-round",
  });
  assert.equal(signal.crossed, true, "a known red that has not been re-verified for >60min is still a priority");
  assert.deepEqual(signal.triggeredBy, ["ageMinutes"]);
  assert.equal(signal.suppressed, null);
});

test("AC2 (validator) — `suppressed` is self-consistent and the field is BACKWARD compatible", () => {
  const D = "7".repeat(40);
  const baseSignal = {
    threshold: { consecutiveNonClean: 3, ageMinutes: 60 },
    crossed: false, triggeredBy: [], at: "2026-12-15T09:30:00.000Z",
    action: "none", taskId: null, reason: null, actedAt: null,
  };
  const carrier = (prioritySignal) => ({
    develop: D, evaluatedAt: "2026-12-15T09:30:00.000Z", state: "not-evaluated",
    reasonKind: "no-observation-on-green-round", reason: "no-observation-on-green-round",
    reds: [], reading: { consecutiveNonClean: 1, nonCleanSince: "2026-12-15T08:22:57.000Z", ageMinutes: 68, state: "not-evaluated" },
    prioritySignal,
  });

  // ① backward compatible: a legacy record with NO `suppressed` key reads as `null` (not "suppressed").
  const legacy = tmpRoot("suppressed-legacy");
  seedCarrier(legacy, carrier(baseSignal));
  const legacyRead = readDevelopRedSet(legacy);
  assert.equal(legacyRead.evaluated, true);
  assert.equal(legacyRead.set.prioritySignal.suppressed, null);

  // ② self-consistency: a "suppressed" record may not also claim a crossing/action.
  const lying = tmpRoot("suppressed-lying");
  seedCarrier(lying, carrier({ ...baseSignal, crossed: true, triggeredBy: ["ageMinutes"], suppressed: "no-observation-on-green-round" }));
  const lyingRead = readDevelopRedSet(lying);
  assert.equal(lyingRead.evaluated, false, "a suppressed-but-crossed record must not be readable as valid");
  assert.match(lyingRead.reason, /suppressed-with-action/);

  // ③ an unknown suppression token is unreadable (硬规则 3b: do not guess).
  const unknown = tmpRoot("suppressed-unknown");
  seedCarrier(unknown, carrier({ ...baseSignal, suppressed: "some-new-token" }));
  const unknownRead = readDevelopRedSet(unknown);
  assert.equal(unknownRead.evaluated, false);
  assert.match(unknownRead.reason, /bad-prioritySignal:suppressed/);

  for (const r of [legacy, lying, unknown]) fs.rmSync(r, { recursive: true, force: true });
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════
// `baseRef` — WHICH REF the baseline tree came from (gap-develop-baseline-fix-20261229t2303z)
//
// MEASURED DEFECT (production, 2026-12-29T22:54Z / 23:43Z): the A/B baseline tree is
// `git worktree add --detach <dir> <mergeTarget>`, and a goal task's mergeTarget is `goal/<GOAL-ID>`.
// The writer unconditionally billed that tree's HEAD as "develop" ⇒ the carrier held
// `develop: aff833b…` (the tip of `goal/GOAL-927`, where `goal-store-types.ts` is 454 lines ⇒ RATCHET 2
// red). `aff833b…` is not an ancestor of develop, so `developAdvanced` was false on EVERY later round
// ⇒ that red was structurally unremovable, its age grew without bound, and the 60-minute threshold
// filed a baseline-fix task with nothing to fix.
// ════════════════════════════════════════════════════════════════════════════════════════════════════

test("baseRef — the snapshot records the ref its baseline tree came from, and every non-evaluated round carries it forward", () => {
  const goal = maintainDevelopRedSet(null, obs({
    develop: "f".repeat(40), baseRef: "goal/GOAL-927", evaluatedAt: "2026-12-29T22:54:51.000Z",
    points: [pt("packages/quay/test/a.test.mjs", "RATCHET 2 — every extracted module is small")],
    evaluatedFiles: ["packages/quay/test/a.test.mjs"],
  }), { developAdvanced: true });
  assert.equal(goal.baseRef, "goal/GOAL-927", "the snapshot must say WHICH ref it measured — a bare SHA cannot");

  // A not-evaluated round produced no new base ⇒ carry the previous provenance, ⛔ never invent "develop".
  const notEvaluated = markDevelopRedNotEvaluated(goal, {
    state: "not-evaluated", task: "gap-fixture-task", evaluatedAt: "2026-12-29T23:00:00.000Z",
    reasonKind: "baseline-prebuild-failed", reason: "baseline prebuild failed: fixture",
  });
  assert.equal(notEvaluated.baseRef, "goal/GOAL-927");
  // Same for the green-round third state (it has no observation source either).
  const green = markDevelopRedGreenRoundNoObservation(notEvaluated, {
    task: "gap-fixture-task", evaluatedAt: "2026-12-29T23:30:00.000Z", develop: "a".repeat(40),
  });
  assert.equal(green.baseRef, "goal/GOAL-927");

  // A legacy observation (no baseRef at all) writes `null` — "unknown provenance", ⛔ not "develop".
  const legacy = maintainDevelopRedSet(null, obs({
    develop: "b".repeat(40), evaluatedAt: "2026-12-29T23:40:00.000Z", points: [],
  }), { developAdvanced: true });
  assert.equal(legacy.baseRef, null, "missing provenance must be null — hard rule 6: absent = not checked, never a guess");
});

test("baseRef — round-trips through disk, and a malformed one is UNREADABLE (⛔ not silently dropped)", () => {
  const root = tmpRoot("baseref-roundtrip");
  const set = maintainDevelopRedSet(null, obs({
    develop: "c".repeat(40), baseRef: "goal/GOAL-927", evaluatedAt: "2026-12-29T22:54:51.000Z",
    points: [pt("packages/quay/test/a.test.mjs", "a red")], evaluatedFiles: ["packages/quay/test/a.test.mjs"],
  }), { developAdvanced: true });
  assert.equal(writeDevelopRedSet(root, set).written, true);
  const back = readDevelopRedSet(root);
  assert.equal(back.evaluated, true);
  assert.equal(back.set.baseRef, "goal/GOAL-927");

  // Legacy carrier on disk (no baseRef field) ⇒ null, and the file still parses.
  const onDisk = JSON.parse(fs.readFileSync(path.join(root, DEVELOP_RED_SET_REL), "utf8"));
  delete onDisk.baseRef;
  fs.writeFileSync(path.join(root, DEVELOP_RED_SET_REL), JSON.stringify(onDisk, null, 2), "utf8");
  assert.equal(readDevelopRedSet(root).set.baseRef, null);

  // A present-but-unusable value is NOT "absent": refuse the whole carrier (hard rule 3b).
  for (const bad of ["", 42, { ref: "develop" }]) {
    fs.writeFileSync(path.join(root, DEVELOP_RED_SET_REL), JSON.stringify({ ...onDisk, baseRef: bad }, null, 2), "utf8");
    const r = readDevelopRedSet(root);
    assert.equal(r.evaluated, false, `baseRef=${JSON.stringify(bad)} must not parse as a valid carrier`);
    assert.match(r.reason, /bad-baseRef/);
  }
  fs.rmSync(root, { recursive: true, force: true });
});

test("foreign base — a red recorded on a NON-develop line IS removable by re-run evidence (the un-wedging arm)", () => {
  const root = tmpRoot("foreign-base");
  // The production shape: a goal-branch snapshot carrying one red, whose SHA is NOT on develop's lineage.
  const planted = maintainDevelopRedSet(null, obs({
    develop: "f".repeat(40), baseRef: "goal/GOAL-927", evaluatedAt: "2026-12-29T22:54:51.000Z",
    points: [pt("packages/quay/test/a.test.mjs", "RATCHET 2 — every extracted sub-surface module is < 400 lines")],
    evaluatedFiles: ["packages/quay/test/a.test.mjs"],
  }), { developAdvanced: true });
  assert.equal(writeDevelopRedSet(root, planted).written, true);

  // Next real evaluation: the file IS re-run on develop and passes (no point observed), and the
  // recorded SHA is not an ancestor of the new one → `advanced === false`. Under the old rule the red
  // survived forever; with `foreignBase` (derived from `baseRef !== "develop"`) it is removed.
  const res = applyDevelopRedObservation({
    root,
    observation: obs({
      develop: "a".repeat(40), baseRef: "develop", evaluatedAt: "2026-12-30T00:10:00.000Z",
      points: [], evaluatedFiles: ["packages/quay/test/a.test.mjs"],
    }),
    isAncestor: () => false,
  });
  assert.equal(res.written, true);
  const after = readDevelopRedSet(root).set;
  assert.deepEqual(after.reds, [], "a red that was never a develop red must not be immortal");
  assert.equal(after.state, "clean");
  assert.equal(after.reading.consecutiveNonClean, 0);
  assert.equal(after.baseRef, "develop");
});

test("foreign base negative controls — (a) a DEVELOP snapshot that did not advance keeps its red, (b) a foreign red never re-run keeps its red", () => {
  // (a) rollback / stale baseline: provenance IS develop, so "it passed on the older tree" proves nothing.
  const rootA = tmpRoot("rollback");
  const devSnap = maintainDevelopRedSet(null, obs({
    develop: "2".repeat(40), baseRef: "develop", evaluatedAt: "2026-12-29T22:00:00.000Z",
    points: [pt("packages/quay/test/a.test.mjs", "a red")], evaluatedFiles: ["packages/quay/test/a.test.mjs"],
  }), { developAdvanced: true });
  writeDevelopRedSet(rootA, devSnap);
  applyDevelopRedObservation({
    root: rootA,
    observation: obs({
      develop: "1".repeat(40), baseRef: "develop", evaluatedAt: "2026-12-29T22:10:00.000Z",
      points: [], evaluatedFiles: ["packages/quay/test/a.test.mjs"],
    }),
    isAncestor: () => false,
  });
  assert.deepEqual(readDevelopRedSet(rootA).set.reds.map((e) => e.key), ["packages/quay/test/a.test.mjs::a red"],
    "a develop-line snapshot that did not advance must keep its red — otherwise a stale baseline tree could fake a clean develop");

  // (b) foreign base, but the file was NOT re-run this round ⇒ unobserved is not green.
  const rootB = tmpRoot("foreign-not-rerun");
  const planted = maintainDevelopRedSet(null, obs({
    develop: "f".repeat(40), baseRef: "goal/GOAL-927", evaluatedAt: "2026-12-29T22:54:51.000Z",
    points: [pt("packages/quay/test/a.test.mjs", "a red")], evaluatedFiles: ["packages/quay/test/a.test.mjs"],
  }), { developAdvanced: true });
  writeDevelopRedSet(rootB, planted);
  applyDevelopRedObservation({
    root: rootB,
    observation: obs({
      develop: "a".repeat(40), baseRef: "develop", evaluatedAt: "2026-12-30T00:10:00.000Z",
      points: [], evaluatedFiles: ["packages/quay/test/other.test.mjs"],
    }),
    isAncestor: () => false,
  });
  assert.deepEqual(readDevelopRedSet(rootB).set.reds.map((e) => e.key), ["packages/quay/test/a.test.mjs::a red"],
    "rule ① still binds: a file that was not re-run has NOT been shown green anywhere");

  for (const r of [rootA, rootB]) fs.rmSync(r, { recursive: true, force: true });
});

test("write-side gate — a fan-in whose baseline tree is NOT develop says nothing about the develop red set", () => {
  // The production defect's entry point: the carrier must not be written from a goal-branch round.
  assert.deepEqual(developRedCarrierApplicability("develop"), { applicable: true, ref: "develop", reason: null });
  // Absent merge target == the fan-in's own default (`opts.mergeTarget ?? "develop"`) — one default, one reader.
  assert.equal(developRedCarrierApplicability(undefined).applicable, true);
  assert.equal(developRedCarrierApplicability(null).applicable, true);
  assert.equal(developRedCarrierApplicability("  ").applicable, true);
  const goal = developRedCarrierApplicability("goal/GOAL-927");
  assert.equal(goal.applicable, false);
  assert.equal(goal.ref, "goal/GOAL-927");
  assert.match(String(goal.reason), /not develop/);
});
