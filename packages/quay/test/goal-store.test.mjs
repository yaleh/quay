// @test-group product
// Stage — the goal store (GOAL + AC records), the THIRD sibling kind
// (tasks/gap-spec-goal-store-third-sibling-kind, orchestration/SPEC-goal-store-2026-08-09.md,
//  revised by orchestration/SPEC-goal-mechanism-2026-09-06.md §2 — PHASE-NNN → GOAL-NNN).
//
// Coverage map (task ACs + Contract):
//   AC1 — goal-store kind reuses frontmatter-store-base (read the import, never a copy).
//   AC2 — empty criterion ⇒ gate RED (fail-closed), not green.
//   AC3 — a goal gate run appends a GateEvent with verdict+timestamp to .quay/gate-events.jsonl.
//   AC4 — the ACTIVE SET is DERIVED from goal status (change the goal, the set follows).
//   AC6 — empty `origin` writes nothing (negative control).
//   AC9 — GOAL-NNN naming + goal/AC unity; GOAL records have NO criterion field.
//   AC10 — I1′ hard cap: disposeOld/supersedes in the SAME call still work; over-cap activation
//          is REJECTED.
//   AC11 — I2 derived: GOAL achieved ⟺ all its ACs achieved (evaluated, never stored); the
//          checkWithinCap() checker (withinCap vs hasDirection).
//   draft — write() defaults to `draft` (not active); a draft GOAL is absent from activeGoals()
//           and its ACs absent from listActiveCriteria() (SPEC §3.2 negative controls).
//   gap-goal-store-hard-cap-staleness-three-state:
//     AC-3 — cap=2 negative control: a 3rd active is REJECTED and the error names both holders.
//     AC-4 — zero-AC GOAL is notEvaluated (never fresh, never stale).
//     AC-5 — cap/stale read from .quay/config.yml (change config → check follows).
//     AC-6 — I4: status=active + all ACs achieved ⇒ divergent.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync, execFileSync } from "node:child_process";
import { createGoalStore, VALID_GOAL_STATUSES, isGoalId, isCriterionId, GoalIntentConflictError, parseAdjudicationTable, GOAL_ACCEPTANCE_ACTIVE_ENV, SWEEP_ACTOR, buildCriterionRoots, criterionCwdFor } from "../src/core/goal-store.ts";
import { gateFactories, makeGoalGate } from "../src/gate/factories/index.ts";

// gap-ac355-criterion-false-from-goal-acceptance-active-guard: this file's behaviour must NOT depend
// on the host's `QUAY_GOAL_ACCEPTANCE_ACTIVE`. That var is the goal-criterion re-entrancy guard: the
// goal-evaluation paths (goal-store `checkAchievedFailing` / `sweepFrozen`, goal-driver
// `runPrefilingRecheck`) set it on their own `process.env` before running a criterion, and a bare
// `node --test` (exactly how the AC-355 criterion runs these files) inherits it. The suite entry
// script unsets it before running tests, but the criterion bypasses that entry. Saving and deleting it at module
// load restores the file's independence for BOTH the in-process readers below and the spawned CLI
// children (which inherit this `process.env`); a test that WANTS the guard set sets it itself and
// restores it in its own `finally` (see the AC-242 re-entrancy test). Restored after the file so the
// deletion never escapes it.
const __hostGoalAcceptance = process.env[GOAL_ACCEPTANCE_ACTIVE_ENV];
delete process.env[GOAL_ACCEPTANCE_ACTIVE_ENV];
test.after(() => {
  if (__hostGoalAcceptance === undefined) delete process.env[GOAL_ACCEPTANCE_ACTIVE_ENV];
  else process.env[GOAL_ACCEPTANCE_ACTIVE_ENV] = __hostGoalAcceptance;
});

const _createdDirs = [];
function tmpDir(tag = "goal") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `goal-store-${tag}-`));
  _createdDirs.push(dir);
  return dir;
}
test.after(() => {
  for (const dir of _createdDirs) fs.rmSync(dir, { recursive: true, force: true });
});

// A REAL git repo temp dir (⛔ not a non-git dir): commitGoalFileAfterWrite is a no-op in repo-less
// roots, so a non-git fixture would make「写后提交」与「写后没提交」观测不到差别 ⇒ 判据恒真 (hard rule 4).
function gitRepo(tag = "commit") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `goal-store-git-${tag}-`));
  _createdDirs.push(dir);
  const run = (...args) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8" });
  run("init", "-q");
  run("config", "user.email", "t@t");
  run("config", "user.name", "t");
  fs.mkdirSync(path.join(dir, "goals"), { recursive: true });
  fs.mkdirSync(path.join(dir, ".quay"), { recursive: true });
  return { root: dir, run };
}

// gap-goal-record-completeness-undefined: a GOAL's body is required (≥40 non-whitespace chars)
// and a criterion's content lives in criterion+expect — these keep every fixture write complete.
const GOAL_BODY = "goal body: background, scope, non-goals and exit conditions — long enough to satisfy the 40-char minimum";
const EXPECT = "the expected outcome this criterion proves";
// A criterion that FLIPS deterministically on a flag file (absent → exit 1, present → exit 0), used
// by the "gate never writes a file" tests. ⚠️ Written as an EXPLICIT, ATTRIBUTED failure exit: a bare
// `test -f passflag` is an inherited silent non-zero, which the write surface now refuses
// (gap-criterion-attribution-write-gate-at-birth). Same flip, same exit codes — only the cause is
// written on the way out.
const FLAG_CRITERION = "test -f passflag || { echo 'passflag absent' >&2; exit 1; }";

// gap-goal-create-as-active-skips-zero-ac-gate: the P6-goal gate (`goalActivating` in
// packages/quay/src/goal-store.ts) now covers the CREATE path as well. A brand-new GOAL that no AC
// names can no longer be born `active` — "how many AC records name this GOAL" is knowable at birth
// (an AC points at an ALREADY-EXISTING goal), and on the ordinary birth path it is 0. A fixture that
// needs a LIVE goal therefore has to file its exit condition first, exactly as production now must
// (create draft → file AC(s) → activate).
//
// `seedAc` / `seedAcCli` write that one AC. The id is derived from the goal number (GOAL-010 →
// AC-910) so each seeded goal gets its own and nothing collides; `status` is a parameter because a
// few tests care about the AC rollup — `isGoalAchieved` / I4 `divergent` need the seed `achieved`,
// and the tests that measure a zero-AC goal hand-write their record instead (that state is no longer
// WRITABLE but is still READABLE, which is what those readers are being tested against).
function seedAc(s, goalId, { status = "draft", criterion = "true" } = {}) {
  const id = `AC-9${String(Number(String(goalId).replace(/\D/g, ""))).padStart(2, "0")}`;
  return s.write(id, { title: "seeded exit condition", status, goal: goalId, criterion, origin: "test fixture", expect: EXPECT });
}
function seedAcCli(n, goalId, { status = "draft", criterion = "true" } = {}) {
  const id = `AC-9${String(Number(String(goalId).replace(/\D/g, ""))).padStart(2, "0")}`;
  return n(["write", id, "--title", "seeded exit condition", "--status", status, "--goal", goalId, "--criterion", criterion, "--origin", "test fixture", "--expect", EXPECT]);
}

// ── THE COMPOSED SOURCE SET (tasks/gap-routine-architecture-analysis-god-function-creategoalstore) ─
// `createGoalStore` is a COMPOSITION since 2026-10-29: `core/goal-store.ts` keeps the store + CLI,
// while the read / check / rotation / sweep / ledger / address / shape surfaces live in sibling
// modules it imports. A source-level invariant — "every criterion-running site goes through the
// capability gate", "one literal per rotation knob", "no private timeout constant" — is therefore a
// claim about the WHOLE set, ⛔ not about one file. Reading only `goal-store.ts` would silently
// weaken every such assertion the moment code moved, while still looking unchanged (hard rule 3b:
// "could not evaluate" must never share an output with "evaluated and fine").
const GOAL_STORE_MODULES = [
  "goal-store.ts",
  "goal-store-types.ts",
  "goal-store-ledger.ts",
  "goal-store-criterion-address.ts",
  "goal-store-reads.ts",
  "goal-store-checks.ts",
  "goal-store-rotation.ts",
  "goal-store-sweep.ts",
];
function readGoalStoreSourceSet() {
  return GOAL_STORE_MODULES
    .map((f) => `// ── ${f} ──\n${fs.readFileSync(new URL(`../src/core/${f}`, import.meta.url), "utf8")}`)
    .join("\n");
}

// ── AC1: reuses frontmatter-store-base (read the import, never a copy) ────────────────────────────
test("AC1 — goal-store imports parse/serialize/lock/filename from frontmatter-store-base", () => {
  const src = fs.readFileSync(new URL("../src/core/goal-store.ts", import.meta.url), "utf8");
  assert.match(src, /frontmatter-store-base\.ts/);
  assert.match(src, /parseFrontmatter/);
  assert.match(src, /serializeFrontmatter/);
  assert.match(src, /withFileLock/);
  assert.match(src, /fileNameForId/);
  // It must NOT reimplement the base's FRONTMATTER_RE / slugify-body (copy).
  assert.doesNotMatch(src, /FRONTMATTER_RE\s*=\s*\/\^---\\n/);
});

// ── AC9: GOAL-NNN / AC-NNN naming, kind derived, GOAL has no criterion ──────────────────────────
test("AC9 — ids are GOAL-NNN / AC-NNN (pure sequence); kind derived from the prefix", () => {
  assert.ok(isGoalId("GOAL-001"));
  assert.ok(isCriterionId("AC-028"));
  assert.ok(!isGoalId("AC-028"));
  assert.ok(!isGoalId("PHASE-001"), "PHASE-NNN was renamed to GOAL-NNN by SPEC §2");
  const s = createGoalStore(tmpDir("ac9"));
  seedAc(s, "GOAL-001");
  const p = s.write("GOAL-001", { title: "three-layer unification", status: "active", origin: "o", body: GOAL_BODY });
  assert.equal(p.kind, "goal");
  const a = s.write("AC-028", { title: "experience flows", status: "active", goal: "GOAL-001", criterion: "true", origin: "o", expect: EXPECT });
  assert.equal(a.kind, "criterion");
  assert.equal(a.goal, "GOAL-001");
  assert.equal(a.criterion, "true");
});

test("AC9 — a GOAL record cannot carry a criterion field (its criterion is its ACs' conjunction)", () => {
  const s = createGoalStore(tmpDir("ac9b"));
  assert.throws(
    () => s.write("GOAL-001", { title: "p", status: "active", origin: "o", criterion: "true" }),
    /GOAL record.*criterion/
  );
});

// ── AC6: empty origin writes nothing (negative control) ───────────────────────────────────────────
test("AC6 — writing a record without a non-empty origin is rejected", () => {
  const s = createGoalStore(tmpDir("ac6"));
  assert.throws(() => s.write("GOAL-001", { title: "p", status: "active", origin: "" }), /origin is required/);
  assert.throws(() => s.write("AC-001", { title: "a", status: "active", goal: "GOAL-001", criterion: "true" }), /origin is required/);
  // The rejected write leaves no file behind.
  assert.equal(s.list().length, 0);
});

test("AC6 — an existing origin survives a later write that omits it; blanking it is rejected", () => {
  const s = createGoalStore(tmpDir("ac6b"));
  seedAc(s, "GOAL-001");
  s.write("GOAL-001", { title: "p", status: "active", origin: "2026-08-09 human goal setting", body: GOAL_BODY });
  s.write("GOAL-001", { title: "p renamed", status: "active", body: GOAL_BODY }); // omit origin → kept
  assert.equal(s.get("GOAL-001").origin, "2026-08-09 human goal setting");
  assert.equal(s.get("GOAL-001").title, "p renamed");
  assert.throws(() => s.write("GOAL-001", { title: "p", status: "active", origin: "" }), /origin is required/);
});

// ── AC4: active set DERIVED from goal status (change the goal, the set follows) ──────────────────
test("AC4 — listActiveCriteria() derives the active set from goal status, not a hand-maintained checklist", () => {
  const s = createGoalStore(tmpDir("ac4"));
  // ⚠️ AC-FIRST（2026-09-17, gap-goal-born-draft-zero-ac-escapes-standing-invariant）：写面现在拒绝
  // 「出生即 draft/active 而名下零 AC」的 GOAL——这正是不变式自己的作用域（AC-217），而原先的
  // 「非 active 建 → 落 AC → 激活」把 draft 那一半留成了开放的窗口。故 AC 先落，GOAL 后建。
  // ⛔ 仍不用 seedAc（本测试逐条 deepEqual 活跃集，多一条 AC 就是噪声）——AC 先写不等于要多写。
  s.write("AC-010", { title: "a1", status: "active", goal: "GOAL-010", criterion: "true", origin: "o2", expect: EXPECT });
  s.write("AC-011", { title: "a2", status: "active", goal: "GOAL-010", criterion: "true", origin: "o3", expect: EXPECT });
  s.write("GOAL-010", { title: "p10", status: "draft", origin: "o1", body: GOAL_BODY });
  s.write("GOAL-010", { status: "active" });
  assert.deepEqual(s.listActiveCriteria().map((g) => g.id), ["AC-010", "AC-011"]);

  // Switch the goal (I1 with disposition) → the ACTIVE SET follows automatically.
  // GOAL-011 is filed draft with its own AC first: the `supersedes` disposition fires at ACTIVATION
  // (goal-store.ts's cap block reads the PARAM, not the stored field), so the「old ACs left」half is
  // observed against the ids that must be gone and the「new AC entered」half against the new id.
  s.write("AC-012", { title: "a3", status: "active", goal: "GOAL-011", criterion: "true", origin: "o5", expect: EXPECT });
  s.write("GOAL-011", { title: "p11", status: "draft", origin: "o4", body: GOAL_BODY });
  assert.deepEqual(s.listActiveCriteria().map((g) => g.id), ["AC-010", "AC-011"], "GOAL-011 尚未激活 ⇒ 活跃集不变");
  s.write("GOAL-011", { status: "active", supersedes: ["GOAL-010"] });
  assert.deepEqual(s.listActiveCriteria().map((g) => g.id), ["AC-012"], "new goal's AC enters the active set");
});

// ── AC10: I1′ hard cap (SPEC §4.1) ──────────────────────────────────────────────────────────────
test("AC10 — under the default cap (3), a second and third active GOAL are allowed; a fourth is rejected", () => {
  const s = createGoalStore(tmpDir("ac10a"));
  seedAc(s, "GOAL-001");
  s.write("GOAL-001", { title: "p1", status: "active", origin: "o", body: GOAL_BODY });
  seedAc(s, "GOAL-002");
  s.write("GOAL-002", { title: "p2", status: "active", origin: "o", body: GOAL_BODY });
  seedAc(s, "GOAL-003");
  s.write("GOAL-003", { title: "p3", status: "active", origin: "o", body: GOAL_BODY });
  assert.throws(
    // ⚠️ GOAL-004 must clear P6-goal first (its own naming AC) — otherwise the P6-goal rejection
    // would arrive INSTEAD of the cap rejection and this negative control would stop measuring the cap.
    () => { seedAc(s, "GOAL-004"); s.write("GOAL-004", { title: "p4", status: "active", origin: "o", body: GOAL_BODY }); },
    /exceed cap 3/
  );
});

test("AC10 — the SAME call may dispose the old goal (achieved) and activate the new one", () => {
  const s = createGoalStore(tmpDir("ac10b"));
  seedAc(s, "GOAL-001");
  s.write("GOAL-001", { title: "p1", status: "active", origin: "o", body: GOAL_BODY });
  seedAc(s, "GOAL-002");
  s.write("GOAL-002", { title: "p2", status: "active", origin: "o", disposeOld: { id: "GOAL-001", to: "achieved" }, body: GOAL_BODY });
  assert.equal(s.get("GOAL-001").status, "achieved");
  assert.equal(s.get("GOAL-002").status, "active");
  assert.deepEqual(s.activeGoals().map((p) => p.id), ["GOAL-002"]);
});

test("AC10 — supersedes:[oldId] in the same call atomically supersedes the old goal", () => {
  const s = createGoalStore(tmpDir("ac10c"));
  seedAc(s, "GOAL-001");
  s.write("GOAL-001", { title: "p1", status: "active", origin: "o", body: GOAL_BODY });
  seedAc(s, "GOAL-002");
  s.write("GOAL-002", { title: "p2", status: "active", origin: "o", supersedes: ["GOAL-001"], body: GOAL_BODY });
  assert.equal(s.get("GOAL-001").status, "superseded");
  assert.deepEqual(s.get("GOAL-001").supersededBy, ["GOAL-002"]);
});

// ── AC11: I2 derived (never stored) + checkWithinCap checker ─────────────────────────────────────
test("AC11 — isGoalAchieved is DERIVED: goal achieved ⟺ all its ACs achieved", () => {
  const s = createGoalStore(tmpDir("ac11"));
  seedAc(s, "GOAL-010", { status: "achieved" });
  s.write("GOAL-010", { title: "p10", status: "active", origin: "o", body: GOAL_BODY });
  s.write("AC-010", { title: "a1", status: "active", goal: "GOAL-010", criterion: "true", origin: "o", expect: EXPECT });
  s.write("AC-011", { title: "a2", status: "active", goal: "GOAL-010", criterion: "true", origin: "o", expect: EXPECT });
  assert.equal(s.isGoalAchieved("GOAL-010"), false, "not all ACs achieved");
  s.write("AC-010", { status: "achieved", origin: "o" });
  assert.equal(s.isGoalAchieved("GOAL-010"), false, "still one AC active");
  s.write("AC-011", { status: "achieved", origin: "o" });
  assert.equal(s.isGoalAchieved("GOAL-010"), true, "all ACs achieved → derived true");
  // Derived, never stored: isGoalAchieved computes from the ACs' stored statuses; the goal
  // record itself carries no derived 'achieved' flag (the derivation is the tested fact).
});

test("AC11 — a goal with zero ACs is not achieved; checkWithinCap splits withinCap from hasDirection", () => {
  const dir = tmpDir("ac11b");
  const s = createGoalStore(dir);
  // ⚠️ A zero-AC ACTIVE goal is no longer WRITABLE (gap-goal-create-as-active-skips-zero-ac-gate) —
  // `checkWithinCap`/`isGoalAchieved` are READERS, and what they must still handle is the state a
  // pre-fix record left on disk, so construct it as a record file.
  fs.writeFileSync(
    path.join(dir, "GOAL-010-p10.md"),
    `---\nid: GOAL-010\ntitle: p10\nstatus: active\nkind: goal\nbody: >-\n  ${GOAL_BODY}\norigin: o\n---\n\n## body\n${GOAL_BODY}\n`,
    "utf8"
  );
  assert.equal(s.isGoalAchieved("GOAL-010"), false, "no ACs → not achieved");
  let chk = s.checkWithinCap();
  assert.equal(chk.withinCap, true);
  assert.equal(chk.hasDirection, true);
  assert.equal(chk.activeCount, 1);
  assert.equal(chk.cap, 3);
  assert.deepEqual(chk.active, ["GOAL-010"]);
  seedAc(s, "GOAL-011");
  s.write("GOAL-011", { title: "p11", status: "active", origin: "o", disposeOld: { id: "GOAL-010", to: "achieved" }, body: GOAL_BODY });
  chk = s.checkWithinCap();
  assert.equal(chk.withinCap, true);
  assert.equal(chk.activeCount, 1);
  assert.deepEqual(chk.active, ["GOAL-011"]);
});

// ── VALID_GOAL_STATUSES / id validation (schema hardening) ─────────────────────────────────────────
test("VALID_GOAL_STATUSES includes draft+achieved; rejects todo/done", () => {
  assert.deepEqual(VALID_GOAL_STATUSES, ["draft", "active", "achieved", "superseded", "retired", "needs-human"]);
  assert.ok(!VALID_GOAL_STATUSES.includes("done"), "a goal is not a task; it does not 'done'");
  const s = createGoalStore(tmpDir("status"));
  assert.throws(() => s.write("GOAL-001", { title: "p", status: "done", origin: "o" }), /invalid goal status/);
  assert.throws(() => s.write("AC-001", { title: "a", status: "todo", goal: "GOAL-001", origin: "o" }), /invalid goal status/);
});

test("write rejects malformed ids (GOAL-1, PHASE-001, path traversal)", () => {
  const s = createGoalStore(tmpDir("id"));
  assert.throws(() => s.write("GOAL-1", { title: "g", status: "active", origin: "o" }), /invalid goal id/);
  assert.throws(() => s.write("PHASE-001", { title: "p", status: "active", origin: "o" }), /invalid goal id/);
  assert.throws(() => s.write("../../etc/x", { title: "x", status: "active", origin: "o" }), /invalid goal id/);
});

// ── draft: write() defaults to draft (not active); draft records are absent from the active set ──
test("draft — write() without an explicit status lands `status: draft` (default NOT active)", () => {
  const s = createGoalStore(tmpDir("draft-default"));
  // ⚠️ AC-first: `draft` is not a way around the AC-coverage gate (AC-217's scope is {draft, active}),
  // so the fixture files the naming AC before the GOAL — the default-status question below is
  // unaffected (the AC defaults to draft too, and the assertion is about the GOAL's own status).
  seedAc(s, "GOAL-001");
  const g = s.write("GOAL-001", { title: "unstarted goal", origin: "o", body: GOAL_BODY });
  assert.equal(g.status, "draft");
  assert.equal(s.get("GOAL-001").status, "draft");
});

test("draft — a draft GOAL is absent from activeGoals(); its ACs absent from listActiveCriteria() even when the AC is active", () => {
  const s = createGoalStore(tmpDir("draft-neg"));
  // ⚠️ AC-first (2026-09-17): a GOAL cannot be born into {draft, active} with zero ACs (AC-217's own
  // scope). The AC is `active` while its GOAL is `draft` — activeness derives from the GOAL, which is
  // exactly what the second assertion below measures.
  s.write("AC-001", { title: "a draft goal's AC", status: "active", goal: "GOAL-001", criterion: "true", origin: "o", expect: EXPECT });
  s.write("GOAL-001", { title: "unstarted goal", origin: "o", body: GOAL_BODY }); // defaults to draft
  assert.deepEqual(s.activeGoals().map((g) => g.id), [], "draft GOAL is not active");
  assert.deepEqual(s.listActiveCriteria().map((g) => g.id), [], "activeness derives from the GOAL, not the AC's own status");
});

// ── AC2 + AC3: goal gate via the direct CLI (Contract invoke) ─────────────────────────────────────
function runCli(args, opts = {}) {
  const cli = new URL("../src/core/goal-store.ts", import.meta.url).pathname;
  const res = spawnSync("node", ["--experimental-strip-types", cli, ...args], { encoding: "utf8", ...opts });
  return { status: res.status, stdout: res.stdout ?? "", stderr: res.stderr ?? "" };
}

test("AC2 — an AC with an EMPTY criterion fails closed (red), and the CLI records the fail event", () => {
  const root = tmpDir("cli-ac2");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  const cli = new URL("../src/core/goal-store.ts", import.meta.url).pathname;
  const args = (a) => ["--root", root, ...a];
  spawnSync("node", ["--experimental-strip-types", cli, ...args(["write", "AC-901", "--title", "seeded exit condition", "--status", "draft", "--goal", "GOAL-001", "--criterion", "true", "--origin", "test fixture", "--expect", EXPECT])], { encoding: "utf8" });
  spawnSync("node", ["--experimental-strip-types", cli, ...args(["write", "GOAL-001", "--title", "p", "--status", "active", "--origin", "o", "--body", GOAL_BODY])], { encoding: "utf8" });
  // AC-020 has NO criterion — now unrepresentable via write() (gap-goal-record-completeness-undefined
  // requires criterion+expect for criterion records), so hand-write a legacy file to keep the gate’s
  // fail-closed-on-empty-criterion path tested on a pre-existing record.
  fs.writeFileSync(path.join(root, "goals", "AC-020-legacy.md"),
    "---\nid: AC-020\ntitle: no-criterion\nstatus: active\nkind: criterion\ngoal: GOAL-001\norigin: o\n---\n## Rationale\nlegacy\n", "utf8");
  const g = runCli(["gate", "AC-020", "--root", root]);
  assert.equal(g.status, 1, "empty criterion must exit 1 (fail-closed):\n" + g.stdout + g.stderr);
  const out = JSON.parse(g.stdout);
  assert.equal(out.verdict, "fail");
  assert.match(out.reason, /fail-closed/);
});

test("AC3 — a goal gate run leaves a verdict+timestamp event in .quay/gate-events.jsonl", () => {
  const root = tmpDir("cli-ac3");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  const cli = new URL("../src/core/goal-store.ts", import.meta.url).pathname;
  const args = (a) => ["--root", root, ...a];
  const n = (cmd) => spawnSync("node", ["--experimental-strip-types", cli, ...args(cmd)], { encoding: "utf8" });
  seedAcCli(n, "GOAL-001");
  n(["write", "GOAL-001", "--title", "p", "--status", "active", "--origin", "o", "--body", GOAL_BODY]);
  n(["write", "AC-028", "--title", "a", "--status", "active", "--goal", "GOAL-001", "--criterion", "true", "--origin", "o", "--expect", EXPECT]);
  const g = runCli(["gate", "AC-028", "--root", root]);
  assert.equal(g.status, 0, "criterion `true` must pass:\n" + g.stdout + g.stderr);
  // The ledger tail event carries BOTH fields (Contract measure goal_store_ac3_gate_event).
  const ledger = fs.readFileSync(path.join(root, ".quay", "gate-events.jsonl"), "utf8").trim().split("\n");
  const tail = JSON.parse(ledger[ledger.length - 1]);
  assert.ok(tail.item_id === "AC-028" || tail.pipeline_id === "AC-028", "event belongs to the goal");
  assert.equal(tail.gate, "goal");
  assert.equal(tail.verdict, "pass");
  assert.ok(typeof tail.timestamp === "string" && tail.timestamp.length > 0, "timestamp present");
  // The record's DERIVED `evidence` (ledger, never stored — gap-goal-evidence-cache-should-not-enter-git)
  // now carries the last verdict + time, and `at` is the SAME timestamp as the ledger tail.
  const rec = JSON.parse(n(["get", "AC-028"]).stdout);
  assert.equal(rec.evidence.verdict, "pass");
  assert.equal(rec.evidence.at, tail.timestamp, "evidence.at must equal the ledger tail timestamp (source = ledger, not the file)");
});

// gap-goal-branch-gate-event-evaluation-root AC1 — the ledger must name WHICH TREE a verdict came from.
// SPEC-goal-branch-2026-10-03 §7 辛 is unjudgeable while a goal GateEvent records no cwd (硬规则 4c):
// before this, the tail carried only `id/item_id/gate/actor/verdict/timestamp/payload.reason`. The
// root is passed through a SYMLINK so the assertion distinguishes the REALPATH from the path as given
// — the whole point (this host's `/home/yale` is a symlink to `/data/home/yale`), and ⛔ not a vacuous
// `realpath(x) === x` that holds the moment /tmp is canonical.
test("AC1 — goal gate records payload.evaluationRoot (realpath) and payload.treeSha (HEAD^{tree})", () => {
  const { root, run } = gitRepo("eval-root");
  const holder = tmpDir("eval-root-alias");
  const link = path.join(holder, "alias");
  fs.symlinkSync(root, link); // the same tree, reached under a different spelling
  const cli = new URL("../src/core/goal-store.ts", import.meta.url).pathname;
  const n = (cmd) => spawnSync("node", ["--experimental-strip-types", cli, "--root", link, ...cmd], { encoding: "utf8" });
  seedAcCli(n, "GOAL-001");
  n(["write", "GOAL-001", "--title", "p", "--status", "active", "--origin", "o", "--body", GOAL_BODY]);
  n(["write", "AC-028", "--title", "a", "--status", "active", "--goal", "GOAL-001", "--criterion", "true", "--origin", "o", "--expect", EXPECT]);
  // Freeze a tree: the event must name exactly this tree, and `gate` writes no goal file (so HEAD
  // cannot move between the reading and the run).
  run("add", "-A");
  run("commit", "-q", "--allow-empty", "-m", "fixture");
  const expectedTree = run("rev-parse", "HEAD^{tree}").trim();
  const g = spawnSync("node", ["--experimental-strip-types", cli, "gate", "AC-028", "--root", link], { encoding: "utf8" });
  assert.equal(g.status, 0, "criterion `true` must pass:\n" + g.stdout + g.stderr);
  const ledger = fs.readFileSync(path.join(root, ".quay", "gate-events.jsonl"), "utf8").trim().split("\n");
  const tail = JSON.parse(ledger[ledger.length - 1]);
  assert.equal(tail.gate, "goal");
  assert.equal(tail.actor, "goal-cli");
  assert.equal(tail.verdict, "pass", "the fields are ADDITIVE — the verdict is unchanged");
  assert.equal(tail.payload.evaluationRoot, fs.realpathSync(root), "evaluationRoot must be the criterion cwd's realpath");
  assert.notEqual(tail.payload.evaluationRoot, link, "the unresolved (symlinked) path must NOT be recorded");
  assert.equal(tail.payload.treeSha, expectedTree, "treeSha must be `git rev-parse HEAD^{tree}` at that root");
});

test("goal-store list/get/write round-trip through the CLI (invoke surface)", () => {
  const root = tmpDir("cli-list");
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  const cli = new URL("../src/core/goal-store.ts", import.meta.url).pathname;
  const args = (a) => ["--root", root, ...a];
  const n = (cmd) => spawnSync("node", ["--experimental-strip-types", cli, ...args(cmd)], { encoding: "utf8" });
  // ⚠️ AC-first (2026-09-17, gap-goal-born-draft-zero-ac-escapes-standing-invariant): the write face
  // now refuses a GOAL born into {draft, active} with zero ACs — the invariant's own scope (AC-217).
  // So the fixture files the naming AC first, exactly as production now must; the round-trip v1
  // surface is the subject here, not activation legality.
  const ac = n(["write", "AC-901", "--title", "seeded exit condition", "--status", "draft", "--goal", "GOAL-001", "--criterion", "true", "--origin", "test fixture", "--expect", EXPECT]);
  assert.equal(ac.status, 0, "the naming AC must write:\n" + ac.stdout + ac.stderr);
  const gw = n(["write", "GOAL-001", "--title", "p", "--status", "draft", "--origin", "o", "--body", GOAL_BODY]);
  assert.equal(gw.status, 0, "the GOAL must write once its AC exists:\n" + gw.stdout + gw.stderr);
  // Both records are real carriers, so `list` returns two rows — the GOAL round-trip is asserted on
  // the GOAL row, ⛔ not on a count that would silently depend on the AC being absent.
  const list = JSON.parse(n(["list"]).stdout);
  assert.equal(list.length, 2, `list must return the AC and the GOAL: ${JSON.stringify(list.map((r) => r.id))}`);
  const goalRow = list.find((r) => r.id === "GOAL-001");
  assert.ok(goalRow, "the GOAL record must be listed");
  assert.equal(goalRow.title, "p");
  const got = JSON.parse(n(["get", "GOAL-001"]).stdout);
  assert.equal(got.title, "p");
});

// ── tasks/gap-ac908-postmerge-criterion-stale-carrier-and-deadline AC1 ────────────────────────────
// The record's OWN acceptance deadline (`timeoutMs`) is the TOP rung of `resolveAcceptanceTimeout` —
// the value `goal gate` honours BEFORE `QUAY_ACCEPTANCE_TIMEOUT_MS` / the 60000ms default. Until this
// write face existed it had no supported way in: `goal write --help` carried no flag, `batch`'s field
// whitelist dropped it, and the only production path was hand-editing `goals/*.md` (bypassing the
// store's validation and auto-commit). Each assertion below is falsifiable in a distinguishable way:
// a DROPPED field reads `undefined` on the round-trip; a silently-IGNORED bad value exits 0 with the
// file unchanged; and a coerced one (`--timeout-ms 1.5` ⇒ 1) would still satisfy "some number".
test("AC1 — --timeout-ms lands on the record through the CLI, and every invalid value is REFUSED un-written", () => {
  const { root } = gitRepo("timeout-ms");
  const n = (cmd) => spawnSync(
    "node",
    ["--experimental-strip-types", new URL("../src/core/goal-store.ts", import.meta.url).pathname, "--root", root, ...cmd],
    { encoding: "utf8" },
  );
  const ac = n([
    "write", "AC-901", "--title", "deadline carrier", "--status", "draft", "--goal", "GOAL-001",
    "--criterion", "true", "--origin", "test fixture", "--expect", EXPECT, "--timeout-ms", "180000",
  ]);
  assert.equal(ac.status, 0, `--timeout-ms must be accepted by the write CLI:\n${ac.stdout}${ac.stderr}`);
  // (a) the value is READ BACK from the production carrier — `get` projects the stored frontmatter,
  // so this distinguishes "accepted the flag" from "stored the deadline".
  assert.equal(JSON.parse(n(["get", "AC-901"]).stdout).timeoutMs, 180000, "the deadline must round-trip through the store");

  // Patch semantics: a write that does not mention the field must not clear it (`undefined` ≠ `0`).
  const patched = n(["write", "AC-901", "--title", "deadline carrier (retitled)"]);
  assert.equal(patched.status, 0, `an unrelated patch write must succeed:\n${patched.stdout}${patched.stderr}`);
  assert.equal(JSON.parse(n(["get", "AC-901"]).stdout).timeoutMs, 180000, "an omitted --timeout-ms keeps the stored deadline");

  // (b) invalid values: NON-ZERO exit AND the record byte-identical. Both halves matter — the second is
  // what separates "refused" from "reported a warning and wrote something anyway".
  const goalsDir = path.join(root, "goals");
  const file = path.join(goalsDir, fs.readdirSync(goalsDir).find((f) => f.startsWith("AC-901-")));
  const before = fs.readFileSync(file, "utf8");
  for (const bad of ["0", "-1", "abc", "1.5"]) {
    const r = n(["write", "AC-901", "--timeout-ms", bad]);
    assert.notEqual(r.status, 0, `--timeout-ms ${bad} must be refused (got exit ${r.status}):\n${r.stdout}${r.stderr}`);
    assert.match(r.stderr, /positive integer number of milliseconds/, `the refusal names the requirement: ${r.stderr}`);
    assert.equal(fs.readFileSync(file, "utf8"), before, `--timeout-ms ${bad} must leave the record byte-identical`);
  }
});

// AC1(c) — `goal batch` must CARRY the field. Before this, the batch mapping copied a fixed whitelist
// of keys, so `{…, timeoutMs: 180000}` exited 0 and the deadline silently vanished — the failure shape
// the AC names explicitly (hard rule 3b: "not honoured" and "honoured" must not look the same).
test("AC1(c) — goal batch carries timeoutMs, and a non-number is REFUSED rather than dropped", () => {
  const { root } = gitRepo("timeout-ms-batch");
  const n = (cmd) => spawnSync(
    "node",
    ["--experimental-strip-types", new URL("../src/core/goal-store.ts", import.meta.url).pathname, "--root", root, ...cmd],
    { encoding: "utf8" },
  );
  const batch = (records) => n(["batch", "--json", JSON.stringify(records)]);
  const ok = batch([{
    id: "AC-902", title: "batched deadline", status: "draft", goal: "GOAL-002",
    criterion: "true", expect: EXPECT, origin: "test fixture", timeoutMs: 180000,
  }]);
  assert.equal(ok.status, 0, `a batch record carrying timeoutMs must be accepted:\n${ok.stdout}${ok.stderr}`);
  assert.equal(JSON.parse(n(["get", "AC-902"]).stdout).timeoutMs, 180000, "the batched deadline must land on the record");

  // A string ("180000") is not coerced and not dropped: it reaches `write()`'s validation, the batch
  // fails as a whole, and NO record is left behind without its deadline.
  const bad = batch([{
    id: "AC-903", title: "batched bad deadline", status: "draft", goal: "GOAL-003",
    criterion: "true", expect: EXPECT, origin: "test fixture", timeoutMs: "180000",
  }]);
  assert.notEqual(bad.status, 0, `a non-numeric timeoutMs must fail the batch (got exit ${bad.status}):\n${bad.stdout}${bad.stderr}`);
  assert.match(bad.stderr, /timeoutMs must be a positive integer/, `the refusal names the field: ${bad.stderr}`);
  const goalsDir = path.join(root, "goals");
  assert.equal(
    fs.readdirSync(goalsDir).some((f) => f.startsWith("AC-903-")), false,
    "the rejected batch record must not be written (a partial write would leave a record with no deadline)",
  );
});

// ── migration completeness (gap-goal-store-migrate-prose-phase-acs-to-records AC4) ───────────────
// 保号无缺漏：AC143..AC155（当前阶段 GOAL-002）与 AC156..AC169（下一阶段 GOAL-003）共 27 个编号，
// 每个在 <repo>/goals 下【恰有一个】记录文件。生产 goals 目录由测试文件位置派生（绝不靠 cwd），
// 因此无论 suite 在哪个检出上跑，读到的都是该检出的 goals/。
test("migration completeness — AC143..AC155 and AC156..AC169 each have exactly one record", () => {
  const goalsDir = new URL("../../../goals", import.meta.url).pathname;
  const store = createGoalStore(goalsDir);
  const records = store.list();
  const required = [];
  for (let n = 143; n <= 155; n++) required.push(`AC-${n}`);
  for (let n = 156; n <= 169; n++) required.push(`AC-${n}`);
  assert.equal(required.length, 27, "the migrated range is 27 ids");
  for (const id of required) {
    const matches = records.filter((r) => String(r.id) === id);
    assert.equal(matches.length, 1, `${id} must have exactly one record, found ${matches.length}`);
  }
});

// ── gap-goal-store-hard-cap-staleness-three-state: I1′ / I3 / I4 ─────────────────────────────────
// AC-3 negative control: cap=2, two active, a third active is REJECTED and the error ENUMERATES
// the two current holders (hard rule 3: enumerate, don't boolean — "which goals hold the slots"
// is the actionable info a booleanized "over cap" would drop).
test("AC-3 — cap=2: a 3rd active GOAL is REJECTED and the error names both current holders", () => {
  const s = createGoalStore(tmpDir("ac3-cap"), { cap: 2 });
  seedAc(s, "GOAL-001");
  s.write("GOAL-001", { title: "p1", status: "active", origin: "o", body: GOAL_BODY });
  seedAc(s, "GOAL-002");
  s.write("GOAL-002", { title: "p2", status: "active", origin: "o", body: GOAL_BODY });
  let caught = null;
  try {
    // ⚠️ GOAL-003 must clear P6-goal first — otherwise its rejection would arrive INSTEAD of the cap
    // rejection and this negative control would stop measuring the cap (error ORDER, not error text).
    seedAc(s, "GOAL-003");
    s.write("GOAL-003", { title: "p3", status: "active", origin: "o", body: GOAL_BODY });
  } catch (err) {
    caught = err;
  }
  assert.ok(caught, "a 3rd active GOAL with cap=2 must be rejected");
  assert.match(caught.message, /exceed cap 2/);
  assert.match(caught.message, /GOAL-001/, "the rejection must enumerate the first holder");
  assert.match(caught.message, /GOAL-002/, "the rejection must enumerate the second holder");
});

// AC-4 negative control: a zero-AC GOAL is notEvaluated — never "fresh" (judging an unevaluated
// object healthy, hard rule 3b) and never "stale" (a just-created goal is not yet overdue).
test("AC-4 — a zero-AC GOAL is notEvaluated (never fresh, never stale)", () => {
  const dir4 = tmpDir("ac4-stale");
  const s = createGoalStore(dir4);
  // ⚠️ A zero-AC ACTIVE goal is no longer WRITABLE (gap-goal-create-as-active-skips-zero-ac-gate).
  // `checkStaleness` is a READER and the state it must still dispose of is the one a pre-fix record
  // (GOAL-018, 2026-09-14) left on disk — so construct the record directly.
  fs.writeFileSync(
    path.join(dir4, "GOAL-001-bare.md"),
    `---\nid: GOAL-001\ntitle: bare\nstatus: active\nkind: goal\nbody: >-\n  ${GOAL_BODY}\norigin: o\n---\n\n## body\n${GOAL_BODY}\n`,
    "utf8"
  );
  const r = s.checkStaleness(Date.now());
  assert.deepEqual(r.fresh, [], "zero-AC must not be fresh");
  assert.deepEqual(r.stale, [], "zero-AC must not be stale");
  assert.deepEqual(r.notEvaluated, ["GOAL-001"], "zero-AC is notEvaluated");
  assert.deepEqual(r.divergent, [], "zero-AC is not achieved → not divergent");
});

// AC-5: cap/stale come from .quay/config.yml (change config → check follows). Proves the values
// are NOT hardcoded literals (hard rule 4: no numeric threshold before the cost is measured).
test("AC-5 — cap/stale read from .quay/config.yml (change config → check follows)", () => {
  const root = tmpDir("cli-config");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  const cli = new URL("../src/core/goal-store.ts", import.meta.url).pathname;
  const args = (a) => ["--root", root, ...a];
  const n = (cmd) => spawnSync("node", ["--experimental-strip-types", cli, ...args(cmd)], { encoding: "utf8" });
  seedAcCli(n, "GOAL-001");
  n(["write", "GOAL-001", "--title", "p", "--status", "active", "--origin", "o", "--body", GOAL_BODY]);

  fs.writeFileSync(path.join(root, ".quay", "config.yml"), "goals:\n  cap: 2\n  stale: 3d\n", "utf8");
  let chk = JSON.parse(n(["check"]).stdout);
  assert.equal(chk.cap, 2, "cap must come from config, not a hardcoded literal");
  let st = JSON.parse(n(["check", "--staleness"]).stdout);
  assert.equal(st.staleMs, 3 * 86400_000, "stale must come from config");

  fs.writeFileSync(path.join(root, ".quay", "config.yml"), "goals:\n  cap: 5\n  stale: 1d\n", "utf8");
  chk = JSON.parse(n(["check"]).stdout);
  assert.equal(chk.cap, 5, "changing the config changes the reported cap");
});

// AC-6 / I4: status=active while isGoalAchieved() is true ⇒ "achieved but nobody closed it",
// reported as `divergent` by checkStaleness.
test("AC-6 — I4: status=active with all ACs achieved reports divergence", () => {
  const s = createGoalStore(tmpDir("ac6-divergence"));
  seedAc(s, "GOAL-010", { status: "achieved" });
  s.write("GOAL-010", { title: "p10", status: "active", origin: "o", body: GOAL_BODY });
  s.write("AC-010", { title: "a1", status: "achieved", goal: "GOAL-010", criterion: "true", origin: "o", expect: EXPECT });
  s.write("AC-011", { title: "a2", status: "achieved", goal: "GOAL-010", criterion: "true", origin: "o", expect: EXPECT });
  assert.equal(s.isGoalAchieved("GOAL-010"), true, "all ACs achieved → derived achieved");
  const r = s.checkStaleness(Date.now());
  assert.deepEqual(r.divergent, ["GOAL-010"], "active yet achieved ⇒ divergent (I4)");
});

// ── gap-goal-achieved-but-failing-no-handler: I5 achieved-but-failing bucket ──────────────────────
// The OPPOSITE direction from I4 (divergent = active yet achieved; achievedButFailing = achieved yet
// its criterion now exits non-zero). It must be a SEPARATE bucket of AC ids (⛔ never merged into
// divergent — merging would make the two opposite signals indistinguishable), produced by RUNNING the
// criterion (runAcceptance), never read from a stored field. I5 lives in `checkAchievedFailing`
// (a SEPARATE subcommand from the PURE-READ `checkStaleness`) — an achieved criterion that itself
// calls `check --staleness` (AC-175) must never recurse, so staleness is pure-read.

test("I5 — an achieved AC whose criterion now fails lands in checkAchievedFailing (separate from divergent)", () => {
  const s = createGoalStore(tmpDir("i5-achfail"));
  seedAc(s, "GOAL-010", { status: "achieved" });
  s.write("GOAL-010", { title: "p10", status: "active", origin: "o", body: GOAL_BODY });
  s.write("AC-010", { title: "a1", status: "achieved", goal: "GOAL-010", criterion: "true", origin: "o", expect: EXPECT });
  s.write("AC-011", { title: "a2", status: "achieved", goal: "GOAL-010", criterion: "false", origin: "o", expect: EXPECT });
  const af = s.checkAchievedFailing();
  assert.deepEqual(af.achievedButFailing, ["AC-011"], "AC-011 criterion `false` exits 1 ⇒ achieved-but-failing");
  assert.equal(af.evaluated, true, "not refused ⇒ evaluated: true");
  // The two buckets are SEPARATE on the same input: divergent (I4) holds GOAL ids, achievedButFailing
  // (I5) holds AC ids — never the other's contents.
  const st = s.checkStaleness(Date.now());
  assert.deepEqual(st.divergent, ["GOAL-010"], "all ACs achieved yet goal active ⇒ divergent (I4)");
  assert.ok(!st.divergent.includes("AC-011"), "divergent holds GOAL ids, not the AC id");
  assert.ok(!af.achievedButFailing.includes("GOAL-010"), "achievedButFailing holds AC ids, not the GOAL id");
});

test("I5 bidirectional — criterion fail→pass moves the AC out of checkAchievedFailing", () => {
  const s = createGoalStore(tmpDir("i5-bidir"));
  seedAc(s, "GOAL-010", { status: "achieved" });
  s.write("GOAL-010", { title: "p10", status: "active", origin: "o", body: GOAL_BODY });
  s.write("AC-020", { title: "a1", status: "achieved", goal: "GOAL-010", criterion: "false", origin: "o", expect: EXPECT });
  s.write("AC-021", { title: "a2", status: "active", goal: "GOAL-010", criterion: "true", origin: "o", expect: EXPECT });
  let af = s.checkAchievedFailing();
  assert.deepEqual(af.achievedButFailing, ["AC-020"], "criterion `false` ⇒ in bucket");
  assert.deepEqual(s.checkStaleness(Date.now()).divergent, [], "one AC still active ⇒ not divergent (the two signals are independent)");
  // Flip the criterion to pass ⇒ the AC leaves the bucket (BOTH directions asserted).
  s.write("AC-020", { status: "achieved", goal: "GOAL-010", criterion: "true", origin: "o", expect: EXPECT });
  af = s.checkAchievedFailing();
  assert.deepEqual(af.achievedButFailing, [], "criterion `true` ⇒ out of bucket");
});

test("I5 CLI — check --achieved-failing exits 1 on an achieved-but-failing AC, 0 when it passes (no false-green)", () => {
  const root = tmpDir("i5-cli");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  const cli = new URL("../src/core/goal-store.ts", import.meta.url).pathname;
  const args = (a) => ["--root", root, ...a];
  const n = (cmd) => spawnSync("node", ["--experimental-strip-types", cli, ...args(cmd)], { encoding: "utf8" });
  seedAcCli(n, "GOAL-010", { status: "achieved" });
  n(["write", "GOAL-010", "--title", "p", "--status", "active", "--origin", "o", "--body", GOAL_BODY]);
  n(["write", "AC-020", "--title", "achieved-but-failing", "--status", "achieved", "--goal", "GOAL-010", "--criterion", "false", "--origin", "o", "--expect", EXPECT]);
  n(["write", "AC-021", "--title", "still-active", "--status", "active", "--goal", "GOAL-010", "--criterion", "true", "--origin", "o", "--expect", EXPECT]);

  const chk = n(["check", "--achieved-failing"]);
  assert.equal(chk.status, 1, "an achieved-but-failing AC must make check --achieved-failing exit 1 (old code exited 0 = false-green):\n" + chk.stdout + chk.stderr);
  const out = JSON.parse(chk.stdout);
  assert.deepEqual(out.achievedButFailing, ["AC-020"], "the achieved+failing AC is enumerated by id");

  // Flip the failing criterion to pass ⇒ bucket empty ⇒ exit 0.
  n(["write", "AC-020", "--status", "achieved", "--goal", "GOAL-010", "--criterion", "true", "--origin", "o", "--expect", EXPECT]);
  const chk2 = n(["check", "--achieved-failing"]);
  assert.equal(chk2.status, 0, "no achieved-but-failing ⇒ exit 0:\n" + chk2.stdout + chk2.stderr);
  assert.deepEqual(JSON.parse(chk2.stdout).achievedButFailing, []);
});

// ── gap-goal-achieved-failing-folds-not-evaluated-into-red (atom H10): I5 is THREE-VALUED ──────────
// The defect: this path imported `verdictFromAcceptance` and never called it, so `if (!res.ok)` folded
// every non-zero outcome — including a TIMEOUT and a criterion DECLARING `exit 3` ("not measurable
// here") — into `achievedButFailing` ⇒ the goal driver's `standingFailing` ⇒ a PHANTOM standing gap
// filed every round. A non-zero exit is not the same fact as "the criterion is false".
//
// Negative arm (the reading this fix must change): before the change,
//   grep -n verdictFromAcceptance packages/quay/src/core/goal-store-checks.ts
// printed ONLY the import line (15:import …). The tests below are the positive arm.

/** A CLI runner with a caller-supplied env (the timeout arm needs QUAY_ACCEPTANCE_TIMEOUT_MS). */
function goalCliWithEnv(root, env) {
  const cli = new URL("../src/core/goal-store.ts", import.meta.url).pathname;
  return (cmd) => spawnSync("node", ["--experimental-strip-types", cli, "--root", root, ...cmd], {
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
}

/** Seed one ACTIVE goal (AC-first: the goal must not be born active with zero ACs) and its ACs. */
function seedGoalWithAcsCli(n, goalId, acs) {
  assert.equal(n(["write", acs[0].id, "--title", acs[0].title, "--status", acs[0].status, "--goal", goalId, "--criterion", acs[0].criterion, "--origin", "o", "--expect", EXPECT]).status, 0);
  assert.equal(n(["write", goalId, "--title", goalId, "--status", "active", "--origin", "o", "--body", GOAL_BODY]).status, 0);
  for (const ac of acs.slice(1)) {
    assert.equal(n(["write", ac.id, "--title", ac.title, "--status", ac.status, "--goal", goalId, "--criterion", ac.criterion, "--origin", "o", "--expect", EXPECT]).status, 0, `fixture setup: ${ac.id}`);
  }
}

test("H10 AC1 — I5 three-state dispatch: exit 1 ⇒ achievedButFailing, exit 3 (declared) ⇒ achievedNotEvaluated(declared), timeout ⇒ achievedNotEvaluated(timeout), pass ⇒ neither", () => {
  const root = tmpDir("i5-threestate");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  const n = goalCliWithEnv(root, {});
  seedGoalWithAcsCli(n, "GOAL-030", [
    { id: "AC-030", title: "declares not-measurable", status: "achieved", criterion: "echo 'CAUSE=not-measurable-here' >&2; exit 3" },
    { id: "AC-031", title: "genuinely red", status: "achieved", criterion: "echo 'CAUSE=really-false' >&2; exit 1" },
    { id: "AC-032", title: "green", status: "achieved", criterion: "true" },
  ]);

  const chk = n(["check", "--achieved-failing"]);
  const out = JSON.parse(chk.stdout);
  // ⛔ exit 3 is NOT a failure: nothing folded it into failing.
  assert.deepEqual(out.achievedButFailing, ["AC-031"], "only the real `exit 1` is in achievedButFailing");
  assert.deepEqual(
    out.achievedNotEvaluated.map((e) => [e.id, e.cause]),
    [["AC-030", "declared"]],
    "a criterion DECLARING exit 3 lands in its own bucket, named with its cause",
  );
  assert.match(out.achievedNotEvaluated[0].reason, /not-evaluated \(declared\)/, "the reason carries the cause token a reader greps for");
  assert.equal(out.evaluated, true);
  assert.ok(!out.achievedNotEvaluated.some((e) => e.id === "AC-032"), "a PASSING criterion is in neither bucket");
  // All three buckets are PRESENT on the output (an absent key would be indistinguishable from "empty").
  for (const k of ["achievedButFailing", "achievedNotEvaluated", "capabilityRefused"]) {
    assert.ok(Array.isArray(out[k]), `the JSON must carry the ${k} bucket`);
  }
  // ⛔ In particular the declared AC is not silently in BOTH buckets.
  assert.ok(!out.achievedButFailing.includes("AC-030"));

  // Timeout arm — a DIFFERENT cause, never the same value as a fail (the fixture's criterion is
  // `sleep 2`, killed at a 1000ms deadline via the documented knob).
  const tRoot = tmpDir("i5-timeout");
  fs.mkdirSync(path.join(tRoot, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(tRoot, "goals"), { recursive: true });
  const nt = goalCliWithEnv(tRoot, { QUAY_ACCEPTANCE_TIMEOUT_MS: "1000" });
  seedGoalWithAcsCli(nt, "GOAL-031", [
    { id: "AC-033", title: "slow", status: "achieved", criterion: "sleep 2" },
  ]);
  const tOut = JSON.parse(nt(["check", "--achieved-failing"]).stdout);
  assert.deepEqual(tOut.achievedButFailing, [], "a KILLED criterion never said it is false");
  assert.deepEqual(tOut.achievedNotEvaluated.map((e) => [e.id, e.cause]), [["AC-033", "timeout"]], "a timeout is its own cause");
});

test("H10 AC2 — `check --achieved-failing` exits 0 (all green) / 1 (a real red) / 4 (only NOT-EVALUATED)", () => {
  const make = (tag) => {
    const root = tmpDir(tag);
    fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
    fs.mkdirSync(path.join(root, "goals"), { recursive: true });
    return root;
  };

  // (a) all green ⇒ 0
  const green = make("i5-exit-green");
  const ng = goalCliWithEnv(green, {});
  seedGoalWithAcsCli(ng, "GOAL-032", [{ id: "AC-034", title: "green", status: "achieved", criterion: "true" }]);
  const g = ng(["check", "--achieved-failing"]);
  assert.equal(g.status, 0, `all green ⇒ 0:\n${g.stdout}${g.stderr}`);
  assert.deepEqual(JSON.parse(g.stdout).achievedButFailing, []);
  assert.deepEqual(JSON.parse(g.stdout).achievedNotEvaluated, []);

  // (b) a real red ⇒ 1 (unchanged for existing consumers)
  const red = make("i5-exit-red");
  const nr = goalCliWithEnv(red, {});
  seedGoalWithAcsCli(nr, "GOAL-033", [{ id: "AC-035", title: "red", status: "achieved", criterion: "echo 'CAUSE=red' >&2; exit 1" }]);
  const r = nr(["check", "--achieved-failing"]);
  assert.equal(r.status, 1, `a failing criterion ⇒ 1:\n${r.stdout}${r.stderr}`);

  // (c) NOTHING failing, but the only in-scope criterion declared "not measurable" ⇒ 4 (⛔ not 0)
  const ne = make("i5-exit-not-evaluated");
  const nn = goalCliWithEnv(ne, {});
  seedGoalWithAcsCli(nn, "GOAL-034", [{ id: "AC-036", title: "declared", status: "achieved", criterion: "echo 'CAUSE=no' >&2; exit 3" }]);
  const d = nn(["check", "--achieved-failing"]);
  assert.equal(d.status, 4, `only NOT-EVALUATED ⇒ 4, ⛔ never 0 (hard rule 3b):\n${d.stdout}${d.stderr}`);
  const dOut = JSON.parse(d.stdout);
  assert.deepEqual(dOut.achievedButFailing, [], "exit 4 is NOT a red");
  assert.deepEqual(dOut.achievedNotEvaluated.map((e) => e.cause), ["declared"]);
  assert.notEqual(d.status, 0, "「could not evaluate」 must never share a value with「looked and all clean」");

  // (d) empty scope (evaluated:false) keeps its pre-existing non-zero exit (⛔ not widened by this change)
  const empty = make("i5-exit-empty");
  const ne2 = goalCliWithEnv(empty, {});
  const e = ne2(["check", "--achieved-failing"]);
  assert.equal(e.status, 1, `empty scope stays 1 (evaluated:false):\n${e.stdout}${e.stderr}`);
  assert.equal(JSON.parse(e.stdout).evaluated, false);
});

// ── gap-goal-store-abi-encapsulation-provider-backed: shim + gateFactories ────────────────────────
// AC-176 (grep 断言, mirror-drift guard): the goal-id regex has ONE definition — in Core's
// goal-store.ts. The native provider's goal-store.ts is a FORWARDING re-export shim (the same
// declared-direction pattern as quay/adr-store) that never copies it.
test("AC-176 — native goal-store.ts is a re-export shim (no second GOAL_ID_RE definition)", () => {
  const nativeSrc = fs.readFileSync(new URL("../../quay-native/src/goal-store.ts", import.meta.url), "utf8");
  assert.doesNotMatch(nativeSrc, /GOAL_ID_RE/, "the native re-export shim must not redefine the goal-id regex (it lives in Core)");
  assert.match(nativeSrc, /quay\/src\/goal-store\.ts/, "the native shim forwards to Core's goal-store");
  const coreSrc = fs.readFileSync(new URL("../src/core/goal-store.ts", import.meta.url), "utf8");
  assert.match(coreSrc, /GOAL_ID_RE/, "the single GOAL_ID_RE definition lives in Core");
});

// AC-176 (顺带补既有缺口): makeGoalGate was exported but missing from the gateFactories
// dispatch map — a goal gate could not be configured via gates.yml. Assert it is now
// reachable by name (`type: goal`).
test("AC-176 — makeGoalGate is registered in the gateFactories dispatch map", () => {
  assert.equal(typeof gateFactories["goal"], "function", "gateFactories has a `goal` entry");
  assert.equal(gateFactories["goal"], makeGoalGate, "gateFactories.goal is makeGoalGate (reachable by name)");
});

// ── gate 不写文件 ⇒ 不产生提交（gap-goal-gate-timestamp-commit-flood 的上游，被
//    gap-goal-evidence-cache-should-not-enter-git 取代为「evidence 彻底不进文件」）──────────────
// 为什么必须真 git 仓库：commitGoalFileAfterWrite 在 repo-less 根下是 no-op，非 git fixture 会让
// 「提交与否」观测不到差别（硬规则 4）。判据都是【实跑 gate 再数提交】，⛔ 不是 grep 源码。
// 上游只免了「纯时间戳写入」的提交；本条把 evidence 从文件里彻底移除 ⇒ gate 从不写文件 ⇒ 任何
// verdict（含 flip）都 0 提交。真正的「仍提交」负控制只剩 status flip（AC3 保留）。

/** 从 temp git repo 里取 <id> 的记录文件名（fileNameForId 落点），并返回该文件的提交数。 */
function acFileCommitCount(root, run, id) {
  const file = fs.readdirSync(path.join(root, "goals")).find((f) => f.startsWith(`${id}-`));
  if (!file) throw new Error(`no goal file for ${id}`);
  return run("log", "--oneline", "--", `goals/${file}`).trim().split("\n").filter(Boolean).length;
}

test("AC1 — gate 不写 evidence：两次 gate 后该文件提交数不变（且不脏）", () => {
  const { root, run } = gitRepo("ac1");
  const cli = new URL("../src/core/goal-store.ts", import.meta.url).pathname;
  const n = (cmd) => spawnSync("node", ["--experimental-strip-types", cli, "--root", root, ...cmd], { encoding: "utf8" });
  seedAcCli(n, "GOAL-001");
  n(["write", "GOAL-001", "--title", "p", "--status", "active", "--origin", "o", "--body", GOAL_BODY]);
  n(["write", "AC-028", "--title", "a", "--status", "active", "--goal", "GOAL-001", "--criterion", "true", "--origin", "o", "--expect", EXPECT]);
  // The file's commits come from `write` (creation), NEVER from gate — evidence is no longer stored.
  const before = acFileCommitCount(root, run, "AC-028");
  assert.ok(before >= 1, "write must commit the new file (write 提交，⛔ 非 gate)");
  const g1 = n(["gate", "AC-028"]);
  assert.equal(g1.status, 0, g1.stderr);
  const g2 = n(["gate", "AC-028"]);
  assert.equal(g2.status, 0, g2.stderr);
  const after = acFileCommitCount(root, run, "AC-028");
  assert.equal(after, before, `gate must add 0 commits (no evidence write-back; before=${before}, after=${after})`);
  // The gate must not leave the shared checkout dirty (else ff-only sync breaks).
  assert.equal(run("status", "--porcelain", "--", "goals").trim(), "", "no dirty goals/*.md left behind");
});

test("AC2 — verdict 真变化也不提交：fail→pass 后该文件提交数不变（gate 从不写文件）", () => {
  const { root, run } = gitRepo("ac2");
  const cli = new URL("../src/core/goal-store.ts", import.meta.url).pathname;
  const n = (cmd) => spawnSync("node", ["--experimental-strip-types", cli, "--root", root, ...cmd], { encoding: "utf8" });
  seedAcCli(n, "GOAL-001");
  n(["write", "GOAL-001", "--title", "p", "--status", "active", "--origin", "o", "--body", GOAL_BODY]);
  // Criterion reads a flag file: absent → fail; present → pass. Deterministic flip.
  n(["write", "AC-029", "--title", "a", "--status", "active", "--goal", "GOAL-001", "--criterion", FLAG_CRITERION, "--origin", "o", "--expect", EXPECT]);
  const before = acFileCommitCount(root, run, "AC-029");
  const g1 = n(["gate", "AC-029"]);
  assert.equal(g1.status, 1, "flag absent must fail");
  // Flip verdict fail→pass (create the flag).
  fs.writeFileSync(path.join(root, "passflag"), "x", "utf8");
  const g2 = n(["gate", "AC-029"]);
  assert.equal(g2.status, 0, "flag present must pass:\n" + g2.stderr);
  const after = acFileCommitCount(root, run, "AC-029");
  assert.equal(after, before, `verdict flip must NOT commit (gate writes no evidence; before=${before}, after=${after})`);
});

test("AC3 — 状态翻转仍然提交：active→achieved 的 flip 后必有提交", () => {
  const { root, run } = gitRepo("ac3");
  const cli = new URL("../src/core/goal-store.ts", import.meta.url).pathname;
  const n = (cmd) => spawnSync("node", ["--experimental-strip-types", cli, "--root", root, ...cmd], { encoding: "utf8" });
  seedAcCli(n, "GOAL-001");
  n(["write", "GOAL-001", "--title", "p", "--status", "active", "--origin", "o", "--body", GOAL_BODY]);
  n(["write", "AC-030", "--title", "a", "--status", "active", "--goal", "GOAL-001", "--criterion", "true", "--origin", "o", "--expect", EXPECT]);
  const before = acFileCommitCount(root, run, "AC-030");
  const w = n(["write", "AC-030", "--status", "achieved", "--origin", "o"]);
  assert.equal(w.status, 0, w.stderr);
  const after = acFileCommitCount(root, run, "AC-030");
  assert.equal(after, before + 1, `status flip must commit (before=${before}, after=${after})`);
});

test("AC4 — N 次 gate（含 1 次 verdict flip）⇒ 恰 0 个提交：gate 彻底不写文件", () => {
  const { root, run } = gitRepo("ac4");
  const cli = new URL("../src/core/goal-store.ts", import.meta.url).pathname;
  const n = (cmd) => spawnSync("node", ["--experimental-strip-types", cli, "--root", root, ...cmd], { encoding: "utf8" });
  seedAcCli(n, "GOAL-001");
  n(["write", "GOAL-001", "--title", "p", "--status", "active", "--origin", "o", "--body", GOAL_BODY]);
  n(["write", "AC-031", "--title", "a", "--status", "active", "--goal", "GOAL-001", "--criterion", FLAG_CRITERION, "--origin", "o", "--expect", EXPECT]);
  // Simulate the 42s cadence burst: one first fail gate + 3 no-change fail gates, then a flip.
  const g1 = n(["gate", "AC-031"]);
  assert.equal(g1.status, 1, "flag absent must fail");
  const baseline = acFileCommitCount(root, run, "AC-031");
  for (let i = 0; i < 3; i++) {
    const g = n(["gate", "AC-031"]);
    assert.equal(g.status, 1, "flag still absent → fail");
  }
  assert.equal(acFileCommitCount(root, run, "AC-031"), baseline, "3 no-change gates must add 0 commits");
  // A verdict flip also changes nothing on disk (gate writes no evidence) ⇒ still 0 commits.
  fs.writeFileSync(path.join(root, "passflag"), "x", "utf8");
  const g2 = n(["gate", "AC-031"]);
  assert.equal(g2.status, 0, "flag present must pass:\n" + g2.stderr);
  assert.equal(acFileCommitCount(root, run, "AC-031"), baseline, "the verdict flip must add 0 commits too (no evidence write-back at all)");
});

// ── gap-goal-evidence-cache-should-not-enter-git：evidence 是账本派生的，绝不进文件 ──────────────
// 四条 AC 全部【实跑 goal-store gate / check --staleness / get】+ 比对 .quay/gate-events.jsonl，
// ⛔ 不是 grep 源码。AC3 的 UI「—」半边在 serve-goal-doc.test.mjs（负控制：无账本 ⇒ 不显示继承读数）。

test("AC1 (evidence-out-of-git) — gate 后文件逐字节不变", () => {
  const root = tmpDir("cli-ev-ac1");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  const cli = new URL("../src/core/goal-store.ts", import.meta.url).pathname;
  const args = (a) => ["--root", root, ...a];
  const n = (cmd) => spawnSync("node", ["--experimental-strip-types", cli, ...args(cmd)], { encoding: "utf8" });
  seedAcCli(n, "GOAL-001");
  n(["write", "GOAL-001", "--title", "p", "--status", "active", "--origin", "o", "--body", GOAL_BODY]);
  n(["write", "AC-028", "--title", "a", "--status", "active", "--goal", "GOAL-001", "--criterion", "true", "--origin", "o", "--expect", EXPECT]);
  const file = fs.readdirSync(path.join(root, "goals")).find((f) => f.startsWith("AC-028-"));
  const before = fs.readFileSync(path.join(root, "goals", file), "utf8");
  const g = runCli(["gate", "AC-028", "--root", root]);
  assert.equal(g.status, 0, g.stdout + g.stderr);
  const after = fs.readFileSync(path.join(root, "goals", file), "utf8");
  assert.equal(after, before, "gate must not write evidence ⇒ file byte-for-byte unchanged");
});

test("AC2 (evidence-out-of-git) — lastProgressAt 与 get evidence 都取自账本最后一条", () => {
  const root = tmpDir("cli-ev-ac2");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  const cli = new URL("../src/core/goal-store.ts", import.meta.url).pathname;
  const args = (a) => ["--root", root, ...a];
  const n = (cmd) => spawnSync("node", ["--experimental-strip-types", cli, ...args(cmd)], { encoding: "utf8" });
  seedAcCli(n, "GOAL-001");
  n(["write", "GOAL-001", "--title", "p", "--status", "active", "--origin", "o", "--body", GOAL_BODY]);
  n(["write", "AC-028", "--title", "a", "--status", "active", "--goal", "GOAL-001", "--criterion", "true", "--origin", "o", "--expect", EXPECT]);
  const g = runCli(["gate", "AC-028", "--root", root]);
  assert.equal(g.status, 0);
  const ledger = fs.readFileSync(path.join(root, ".quay", "gate-events.jsonl"), "utf8").trim().split("\n");
  const tail = JSON.parse(ledger[ledger.length - 1]);
  // 消费者①：goal-store check --staleness 的 lastProgressAt = 账本最后一条 timestamp ⇒ fresh。
  const st = JSON.parse(n(["check", "--staleness"]).stdout);
  assert.deepEqual(st.fresh, ["GOAL-001"], "lastProgressAt derived from ledger ts ⇒ fresh (not notEvaluated)");
  // 消费者②：get 的 evidence.at 与账本最后一条 timestamp 一致（verdict 亦一致）。
  const rec = JSON.parse(n(["get", "AC-028"]).stdout);
  assert.equal(rec.evidence.verdict, tail.verdict);
  assert.equal(rec.evidence.at, tail.timestamp, "evidence.at === ledger tail timestamp (source = ledger)");
});

test("AC3 (evidence-out-of-git) — 无账本 ⇒ notEvaluated，文件里的 stale evidence 不泄漏", () => {
  const root = tmpDir("cli-ev-ac3");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  const cli = new URL("../src/core/goal-store.ts", import.meta.url).pathname;
  const args = (a) => ["--root", root, ...a];
  const n = (cmd) => spawnSync("node", ["--experimental-strip-types", cli, ...args(cmd)], { encoding: "utf8" });
  // 模拟一个从 git 继承的旧文件：frontmatter 里还带着 evidence（历史提交曾写进去的）。
  fs.writeFileSync(path.join(root, "goals", "GOAL-001-p.md"),
    "---\nid: GOAL-001\ntitle: p\nstatus: active\nkind: goal\norigin: o\n---\n## Goal\np\n");
  fs.writeFileSync(path.join(root, "goals", "AC-028-legacy.md"),
    "---\nid: AC-028\ntitle: legacy\nstatus: active\nkind: criterion\ngoal: GOAL-001\ncriterion: \"true\"\norigin: o\nevidence:\n  at: 2026-09-01T00:00:00Z\n  verdict: pass\n  reading: \"0\"\n---\n## Rationale\nlegacy\n");
  const st = JSON.parse(n(["check", "--staleness"]).stdout);
  assert.deepEqual(st.notEvaluated, ["GOAL-001"], "no ledger ⇒ notEvaluated, even though the file carries stale evidence");
  const rec = JSON.parse(n(["get", "AC-028"]).stdout);
  assert.equal(rec.evidence, undefined, "file evidence is IGNORED — evidence is ledger-derived only");
});

test("AC4 (evidence-out-of-git) — gate 后两个消费者立刻反映新 verdict（verdict flip）", () => {
  const root = tmpDir("cli-ev-ac4");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  const cli = new URL("../src/core/goal-store.ts", import.meta.url).pathname;
  const args = (a) => ["--root", root, ...a];
  const n = (cmd) => spawnSync("node", ["--experimental-strip-types", cli, ...args(cmd)], { encoding: "utf8" });
  seedAcCli(n, "GOAL-001");
  n(["write", "GOAL-001", "--title", "p", "--status", "active", "--origin", "o", "--body", GOAL_BODY]);
  n(["write", "AC-029", "--title", "a", "--status", "active", "--goal", "GOAL-001", "--criterion", FLAG_CRITERION, "--origin", "o", "--expect", EXPECT]);
  // fail → get 立刻反映 fail。
  const g1 = runCli(["gate", "AC-029", "--root", root]);
  assert.equal(g1.status, 1, "flag absent must fail");
  let rec = JSON.parse(n(["get", "AC-029"]).stdout);
  assert.equal(rec.evidence.verdict, "fail", "consumer get reflects fail immediately");
  // flip → pass → 两个消费者立刻反映 pass（证明改读账本没有引入滞后）。
  fs.writeFileSync(path.join(root, "passflag"), "x", "utf8");
  const g2 = runCli(["gate", "AC-029", "--root", root]);
  assert.equal(g2.status, 0, "flag present must pass:\n" + g2.stderr);
  rec = JSON.parse(n(["get", "AC-029"]).stdout);
  assert.equal(rec.evidence.verdict, "pass", "consumer get reflects pass immediately");
  const st = JSON.parse(n(["check", "--staleness"]).stdout);
  assert.deepEqual(st.fresh, ["GOAL-001"], "consumer staleness reads the new ledger ts ⇒ fresh");
});

// ── gap-goal-store-empty-scope-reads-as-all-verified: I5/I3 空作用域 ──────────────────────────────
// 空作用域（0 active goal）不得与「全部复验通过」同形（硬规则 3b）。checkAchievedFailing 与
// checkStaleness 都新增 scopeSize + evaluated 两个独立取值：scopeSize = 枚举出的作用域规模，
// evaluated = scopeSize > 0（真跑了判据 / 真评了陈旧）。0 active goal ⇒ evaluated:false、scopeSize:0。

test("AC1 — 0 active goal: checkAchievedFailing 报 evaluated:false + scopeSize:0（⛔ 与全过同形）", () => {
  const s = createGoalStore(tmpDir("empty-af"));
  // 生产形态：criterion 挂在 achieved goal 下（active goal = 0 ⇒ 作用域空）。
  s.write("GOAL-010", { title: "g", status: "achieved", origin: "o", body: GOAL_BODY });
  s.write("AC-010", { title: "a", status: "achieved", goal: "GOAL-010", criterion: "false", origin: "o", expect: EXPECT });
  const af = s.checkAchievedFailing();
  assert.deepEqual(af.achievedButFailing, [], "非 active goal 下的 achieved AC 不在作用域 ⇒ 不进桶");
  assert.equal(af.evaluated, false, "0 active goal ⇒ 未评估（⛔ 与「查过且全过」同形）");
  assert.equal(af.scopeSize, 0, "作用域规模 = 0");
});

test("AC1 CLI — 0 active goal: check --achieved-failing exit 1 + evaluated:false（⛔ 假绿）", () => {
  const root = tmpDir("empty-af-cli");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  const cli = new URL("../src/core/goal-store.ts", import.meta.url).pathname;
  const args = (a) => ["--root", root, ...a];
  const n = (cmd) => spawnSync("node", ["--experimental-strip-types", cli, ...args(cmd)], { encoding: "utf8" });
  n(["write", "GOAL-010", "--title", "p", "--status", "achieved", "--origin", "o", "--body", GOAL_BODY]);
  n(["write", "AC-010", "--title", "a", "--status", "achieved", "--goal", "GOAL-010", "--criterion", "false", "--origin", "o", "--expect", EXPECT]);
  const chk = n(["check", "--achieved-failing"]);
  assert.equal(chk.status, 1, "0 active goal ⇒ exit 1（未评估 ≠ 通过，⛔ 假绿）:\n" + chk.stdout + chk.stderr);
  const out = JSON.parse(chk.stdout);
  assert.equal(out.evaluated, false);
  assert.equal(out.scopeSize, 0);
});

test("AC2 — 0 active goal: checkStaleness 报 evaluated:false + scopeSize:0", () => {
  const s = createGoalStore(tmpDir("empty-stale"));
  s.write("GOAL-010", { title: "g", status: "achieved", origin: "o", body: GOAL_BODY });
  const r = s.checkStaleness(Date.now());
  assert.deepEqual(r.fresh, []);
  assert.deepEqual(r.stale, []);
  assert.deepEqual(r.notEvaluated, []);
  assert.deepEqual(r.divergent, []);
  assert.equal(r.evaluated, false, "0 active goal ⇒ 未评估");
  assert.equal(r.scopeSize, 0, "作用域规模 = 0");
});

test("AC4 — 负控制：1 active goal + achieved AC ⇒ checkAchievedFailing 报 evaluated:true + scopeSize>0", () => {
  const s = createGoalStore(tmpDir("nonempty-af"));
  seedAc(s, "GOAL-010");
  s.write("GOAL-010", { title: "g", status: "active", origin: "o", body: GOAL_BODY });
  s.write("AC-010", { title: "a", status: "achieved", goal: "GOAL-010", criterion: "true", origin: "o", expect: EXPECT });
  const af = s.checkAchievedFailing();
  assert.deepEqual(af.achievedButFailing, [], "criterion true ⇒ 不进桶");
  assert.equal(af.evaluated, true, "1 active goal 且有 achieved AC ⇒ 真评估");
  assert.equal(af.scopeSize, 1, "作用域规模 = 1 > 0（⛔ 与空作用域 scopeSize:0 区分）");
});

test("AC4 — 负控制：1 active goal ⇒ checkStaleness 报 evaluated:true + scopeSize>0", () => {
  const s = createGoalStore(tmpDir("nonempty-stale"));
  seedAc(s, "GOAL-010");
  s.write("GOAL-010", { title: "g", status: "active", origin: "o", body: GOAL_BODY });
  s.write("AC-010", { title: "a", status: "active", goal: "GOAL-010", criterion: "true", origin: "o", expect: EXPECT });
  const r = s.checkStaleness(Date.now());
  assert.equal(r.evaluated, true, "1 active goal ⇒ 真评估");
  assert.equal(r.scopeSize, 1, "作用域规模 = 1 > 0");
  assert.deepEqual(r.notEvaluated, ["GOAL-010"], "无 evidence ⇒ 该 goal 判 notEvaluated（作用域非空但该 goal 未评估——两个不同维度）");
});

// ── gap-goal-store-write-surface-semantics：写入面六缺陷（AC1/AC3/AC4/AC5/AC6）──────────────────
// 六缺陷的证据与七步修法见任务体。这里逐条在【真实 store/CLI】上跑（⛔ 不注入 fixture seam）：
// AC1 P1（--origin create 必传 / update 可省，patch 语义）、AC3 P4/P5（update 空 criterion 拒 /
// status-only 放行）、AC4 P6（激活前置闸：not-evaluated 拒 / 可跑放行）、AC5 P3（activatedAt +
// statusLog 追加，title-only 不追加）、AC6 P9（--dry-run 不落盘）。AC2 与 AC7 在
// plugin/test/goal-invariants-standing.test.mjs（grep 判定 + 常设不变式）。

test("AC1 (P1) — update 省略 --origin 保留原值；create 省略 --origin 仍被拒", () => {
  const root = tmpDir("cli-ac1-p1");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  const n = (cmd) => runCli([...cmd, "--root", root]);
  seedAcCli(n, "GOAL-001");
  n(["write", "GOAL-001", "--title", "p", "--status", "active", "--origin", "2026-09-09 human basis", "--body", GOAL_BODY]);
  // 正向：既有记录 update 不传 --origin ⇒ exit 0 且 origin 逐字保留。
  const up = n(["write", "GOAL-001", "--title", "p renamed"]);
  assert.equal(up.status, 0, up.stdout + up.stderr);
  const rec = JSON.parse(n(["get", "GOAL-001"]).stdout);
  assert.equal(rec.origin, "2026-09-09 human basis", "origin must be preserved verbatim");
  assert.equal(rec.title, "p renamed");
  // 反向：新建 id 不传 --origin ⇒ exit≠0（create 必传，契约不被削弱）。
  const create = n(["write", "GOAL-002", "--title", "q", "--status", "draft", "--body", GOAL_BODY]);
  assert.notEqual(create.status, 0, "create without --origin must fail");
  assert.match(create.stderr, /origin is required/);
});

test("AC3 (P4/P5) — update --criterion \"\" 被拒；status-only 放行（机械 flip 不被挡）", () => {
  const root = tmpDir("cli-ac3-p4");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  const n = (cmd) => runCli([...cmd, "--root", root]);
  seedAcCli(n, "GOAL-001");
  n(["write", "GOAL-001", "--title", "p", "--status", "active", "--origin", "o", "--body", GOAL_BODY]);
  n(["write", "AC-001", "--title", "a", "--status", "active", "--goal", "GOAL-001", "--criterion", "true", "--origin", "o", "--expect", EXPECT]);
  // 正向：update 清空 criterion ⇒ exit≠0（旧代码 exit 0 静默写成空串）。
  const blank = n(["write", "AC-001", "--criterion", ""]);
  assert.notEqual(blank.status, 0, "blanking criterion on update must fail:\n" + blank.stdout + blank.stderr);
  assert.match(blank.stderr, /criterion/);
  // 反向：只碰 status ⇒ exit 0。
  const flip = n(["write", "AC-001", "--status", "achieved"]);
  assert.equal(flip.status, 0, flip.stdout + flip.stderr);
  assert.equal(JSON.parse(n(["get", "AC-001"]).stdout).status, "achieved");
});

test("AC4 (P6) — 激活不可评估 criterion 的 AC 被拒（stderr 含 not-evaluated）；可跑的放行", () => {
  const root = tmpDir("cli-ac4-p6");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  const n = (cmd) => runCli([...cmd, "--root", root]);
  seedAcCli(n, "GOAL-001");
  n(["write", "GOAL-001", "--title", "p", "--status", "active", "--origin", "o", "--body", GOAL_BODY]);
  // 一条 draft 且无 criterion 的遗留 AC（不可评估）。
  fs.writeFileSync(path.join(root, "goals", "AC-020-legacy.md"),
    "---\nid: AC-020\ntitle: no-criterion\nstatus: draft\nkind: criterion\ngoal: GOAL-001\norigin: o\n---\n## Rationale\nlegacy\n", "utf8");
  const act = n(["write", "AC-020", "--status", "active"]);
  assert.notEqual(act.status, 0, "activating an unevaluable criterion must fail:\n" + act.stdout + act.stderr);
  assert.match(act.stderr, /not-evaluated/);
  // 反向：可跑判据（fail 亦可）⇒ 放行。
  n(["write", "AC-021", "--title", "runnable", "--status", "draft", "--goal", "GOAL-001", "--criterion", "false", "--origin", "o", "--expect", EXPECT]);
  const ok = n(["write", "AC-021", "--status", "active"]);
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.equal(JSON.parse(n(["get", "AC-021"]).stdout).status, "active");
});

// ── gap-goal-driver-hardcoded-120s-spawn-kill-preempts-record-timeout-and-orphans-goal-locks AC3 ──
// 激活闸（P6）的 deadline 必须与 `goal gate` 用**同一条** record-aware 优先级：record 的 `timeoutMs`
// 在 env/default 之上。改动前激活读的是 record-IGNORING 的 `resolveAcceptanceTimeoutMs()`，于是
// env（或缺省 60s）会盖过 record 自己声明的截止——两条路径的优先级阶梯不一致（硬规则 5b）。
test("AC3: 激活的 criterion deadline 认 record 的 timeoutMs（record > env）；无 record 字段 ⇒ env 生效并判 not-evaluated", () => {
  const root = tmpDir("cli-ac3-record-timeout");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  // 一条 active GOAL（激活闸要求 AC 名下 GOAL 存在；本测试的对象是 AC 的 criterion deadline）。
  fs.writeFileSync(path.join(root, "goals", "GOAL-001-t.md"),
    "---\nid: GOAL-001\ntitle: t\nstatus: active\nkind: goal\norigin: o\n---\nbody\n", "utf8");
  const cli = (cmd, env) => runCli([...cmd, "--root", root], env ? { env: { ...process.env, ...env } } : {});

  // ① record 声明 timeoutMs:5000，criterion 睡 2s，而 QUAY_ACCEPTANCE_TIMEOUT_MS=1000 ⇒ record 赢 ⇒ 放行。
  fs.writeFileSync(path.join(root, "goals", "AC-001-t.md"),
    "---\nid: AC-001\ntitle: t\nstatus: draft\nkind: criterion\ngoal: GOAL-001\ncriterion: |\n  sleep 2; exit 0\nexpect: e\norigin: o\ntimeoutMs: 5000\n---\nbody\n", "utf8");
  const withRecord = cli(["write", "AC-001", "--status", "active"], { QUAY_ACCEPTANCE_TIMEOUT_MS: "1000" });
  assert.equal(withRecord.status, 0, `record 的 timeoutMs 必须胜出（5s > 2s）⇒ 激活成功；实测 ${withRecord.stdout}${withRecord.stderr}`);
  assert.equal(JSON.parse(cli(["get", "AC-001"]).stdout).status, "active", "激活已落盘");

  // ② 负控制：同样睡 2s，但【无 record 字段】⇒ env=1000 生效 ⇒ 超时 ⇒ not-evaluated ⇒ 拒。
  fs.writeFileSync(path.join(root, "goals", "AC-002-t.md"),
    "---\nid: AC-002\ntitle: t\nstatus: draft\nkind: criterion\ngoal: GOAL-001\ncriterion: |\n  sleep 2; exit 0\nexpect: e\norigin: o\n---\nbody\n", "utf8");
  const noRecord = cli(["write", "AC-002", "--status", "active"], { QUAY_ACCEPTANCE_TIMEOUT_MS: "1000" });
  assert.notEqual(noRecord.status, 0, `无 record 字段 ⇒ env=1000 生效 ⇒ 超时拒；实测 ${noRecord.stdout}${noRecord.stderr}`);
  assert.match(noRecord.stderr, /not-evaluated/, "超时 ⇒ not-evaluated（⛔ 不是 fail）");
  assert.match(noRecord.stderr, /timed out after 1000ms/, "原因点名实际生效的 deadline（1000ms，env 的）");
  assert.equal(JSON.parse(cli(["get", "AC-002"]).stdout).status, "draft", "被拒的激活不写状态");
});

// ── gap-activation-gates-bypassed-on-reopen-path-non-draft-to-active：重开路径（非 draft→active）
// 也必须过三道激活闸。改动前 `activating` 只认 draft→active ⇒ achieved/needs-human → active 一道闸都
// 不触发（实测占激活总数 ~19%）。这里逐条在【真实 CLI】上跑（⛔ 非纯 import 单测）。

test("AC1 (P6 reopen) — achieved→active：存量判据原样不动 ⇒ 纯状态清退豁免准入闸；空/改写的判据仍拒且不写状态", () => {
  const root = tmpDir("cli-ac1-reopen");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  const n = (cmd) => runCli([...cmd, "--root", root]);
  seedAcCli(n, "GOAL-001");
  n(["write", "GOAL-001", "--title", "p", "--status", "active", "--origin", "o", "--body", GOAL_BODY]);
  // 方向①放行：一条已 achieved、判据 exit≠0（`false`）的 AC，且这次写**不改写** criterion/expect。
  // ⚠️ 2026-12-11 起放行的理由是**纯状态清退豁免**（gap-meta-capabilityrefusalreason：准入闸问的是
  // 「有没有新东西被准入」，同一条判据进 active 时已判过，achieved 期间每轮也仍在跑），不再是「判据可跑
  // ⇒ 可评估 ⇒ 放行」——那条现在是方向③的判据。
  n(["write", "AC-001", "--title", "a", "--status", "achieved", "--goal", "GOAL-001", "--criterion", "false", "--origin", "o", "--expect", EXPECT]);
  const ok = n(["write", "AC-001", "--status", "active"]);
  assert.equal(ok.status, 0, "achieved→active with an unchanged criterion must pass:\n" + ok.stdout + ok.stderr);
  assert.equal(JSON.parse(n(["get", "AC-001"]).stdout).status, "active");
  // 方向②拒绝（空 criterion）：遗留 achieved 记录无 criterion 字段 ⇒ 重开被拒且状态不写（仍 achieved）。
  // ⛔ 空 criterion 不算「纯状态清退」：它从未被准入过，准入闸是唯一拦住它重新武装的东西。
  fs.writeFileSync(path.join(root, "goals", "AC-003-legacy.md"),
    "---\nid: AC-003\ntitle: no-criterion\nstatus: achieved\nkind: criterion\ngoal: GOAL-001\norigin: o\n---\n## Rationale\nlegacy\n", "utf8");
  const bad = n(["write", "AC-003", "--status", "active"]);
  assert.notEqual(bad.status, 0, "achieved→active with an empty criterion must fail:\n" + bad.stdout + bad.stderr);
  assert.match(bad.stderr, /not-evaluated/);
  assert.equal(JSON.parse(n(["get", "AC-003"]).stdout).status, "achieved", "⛔ 拒绝激活 ⇒ 状态不被写（仍 achieved）");
  // 方向③拒绝（**改写**判据）：清退的同时把判据换成一条能力不可证成的 —— 这不是纯状态清退，
  // 准入闸照旧生效（能力臂，⛔ 不是可评估性臂：`quay task check` 在非 done/不可读任务上是状态依赖闸）。
  const rewrite = n(["write", "AC-001", "--status", "achieved", "--criterion", "true"]);
  assert.equal(rewrite.status, 0, "先退成 achieved（判据改写本身不是激活）:\n" + rewrite.stdout + rewrite.stderr);
  const reopened = n(["write", "AC-001", "--status", "active", "--criterion", `quay task check no-such-task --root ${root}`]);
  assert.notEqual(reopened.status, 0, "改写了判据的 reopen 必须仍过准入闸:\n" + reopened.stdout + reopened.stderr);
  assert.match(reopened.stderr, /criterion-status-dependent-gate/);
  assert.equal(JSON.parse(n(["get", "AC-001"]).stdout).status, "achieved", "⛔ 拒绝激活 ⇒ 状态不被写（仍 achieved）");
});

test("AC4 (P6 create) — create-as-active 不过闸（无 'criterion ran' 痕迹、不写 fidelity）", () => {
  const root = tmpDir("cli-ac4-create-active");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  const n = (cmd) => runCli([...cmd, "--root", root]);
  seedAcCli(n, "GOAL-001");
  n(["write", "GOAL-001", "--title", "p", "--status", "active", "--origin", "o", "--body", GOAL_BODY]);
  // 新建即 active（prevStatus === undefined）⇒ 不过闸：闸的两种可见副作用（stderr 的 "criterion ran"
  // 痕迹 + 记录里的 fidelity 字段）都不出现。改动前 `activating` 的 create-as-active 豁免被保留。
  const create = n(["write", "AC-004", "--title", "c", "--status", "active", "--goal", "GOAL-001", "--criterion", "false", "--origin", "o", "--expect", EXPECT]);
  assert.equal(create.status, 0, "create-as-active must succeed:\n" + create.stdout + create.stderr);
  assert.ok(!/activated .*criterion ran/.test(create.stderr), "create-as-active 不过闸 ⇒ 无 'criterion ran' 痕迹:\n" + create.stderr);
  const rec = JSON.parse(n(["get", "AC-004"]).stdout);
  assert.equal(rec.status, "active");
  assert.equal(rec.fidelity, undefined, "create-as-active 不过闸 ⇒ fidelity 不写（闸从未跑）");
});

test("AC5 (P3) — draft→active 写 activatedAt + statusLog；title-only 不追加 statusLog", () => {
  const s = createGoalStore(tmpDir("ac5-p3"));
  seedAc(s, "GOAL-001");
  s.write("GOAL-001", { title: "p", status: "active", origin: "o", body: GOAL_BODY });
  s.write("AC-001", { title: "a", status: "draft", goal: "GOAL-001", criterion: "true", origin: "o", expect: EXPECT });
  s.write("AC-001", { status: "active" }); // draft→active
  const rec = s.get("AC-001");
  assert.ok(typeof rec.activatedAt === "string" && rec.activatedAt.length > 0, "activatedAt set on first activation");
  assert.ok(Array.isArray(rec.statusLog) && rec.statusLog.length === 1, "statusLog appends exactly one entry");
  assert.equal(rec.statusLog[0].from, "draft");
  assert.equal(rec.statusLog[0].to, "active");
  assert.ok(typeof rec.statusLog[0].at === "string" && rec.statusLog[0].at.length > 0);
  // 反向：只改 title ⇒ 不追加 statusLog 条目。
  s.write("AC-001", { title: "a renamed" });
  const rec2 = s.get("AC-001");
  assert.equal(rec2.statusLog.length, 1, "title-only write must not append a statusLog entry");
});

test("AC6 (P9) — write --dry-run exit 0 ∧ goals/ 无新增变化 ∧ 记录内容未变", () => {
  const { root, run } = gitRepo("ac6-dryrun");
  const n = (cmd) => runCli([...cmd, "--root", root]);
  // gap-meta-goal-store-activation-gate + AC-217's scope: the GATE requires ≥1 AC naming the GOAL, and
  // since 2026-09-17 that gate covers the birth-into-{draft, active} path too — so the AC is written
  // FIRST and the GOAL second. A zero-AC fixture would be rejected for THAT reason and this test would
  // stop measuring P9; the subject here stays dry-run semantics (exit 0, nothing persisted).
  const ac = n(["write", "AC-001", "--title", "a", "--status", "draft", "--goal", "GOAL-001", "--criterion", "true", "--origin", "o", "--expect", EXPECT]);
  assert.equal(ac.status, 0, "the naming AC must write:\n" + ac.stdout + ac.stderr);
  const gw = n(["write", "GOAL-001", "--title", "p", "--status", "draft", "--origin", "o", "--body", GOAL_BODY]);
  assert.equal(gw.status, 0, "the GOAL must write once its AC exists:\n" + gw.stdout + gw.stderr);
  const file = fs.readdirSync(path.join(root, "goals")).find((f) => f.startsWith("GOAL-001-"));
  const before = fs.readFileSync(path.join(root, "goals", file), "utf8");
  const dry = n(["write", "GOAL-001", "--status", "active", "--dry-run"]);
  assert.equal(dry.status, 0, dry.stdout + dry.stderr);
  assert.equal(run("status", "--porcelain", "--", "goals").trim(), "", "dry-run must leave goals/ clean");
  const after = fs.readFileSync(path.join(root, "goals", file), "utf8");
  assert.equal(after, before, "dry-run must not change the record content");
  assert.equal(JSON.parse(n(["get", "GOAL-001"]).stdout).status, "draft", "record still draft — dry-run persisted nothing");
});

// ── gap-goal-store-write-no-create-vs-update-intent-guard：create/update 意图声明（CAS）────────────
// `write` 曾一个动词兼管新建与更新（patch 语义）⇒ 陈旧的「存在性检查」会静默覆盖另一会话刚创建的活跃
// 记录（2026-09-10 GOAL-013 事故：check 与 write 相隔 33 分钟，占用发生在其中 110 秒）。本任务补上
// task_write `expectedStatus` 的同族 CAS：`--expect-absent`（意在新建，已存在即拒）/ `--expect-existing`
// （意在更新，不存在即拒）。失配抛 `GoalIntentConflictError`（独立类，非「可解析文案的通用 Error」——
// 调用方可 `instanceof` 捕获该竞态），且【落锁内、落盘前】拒绝 ⇒ 目标文件不被改动。全部在真实
// goal-store/CLI 上跑，⛔ 非 mock、非 fixture 注入。

test("AC1 — 已存在的 active GOAL + `--expect-absent`（create 意图）⇒ 非零退出 + 文件未被改动（事故重放）", () => {
  const { root, run } = gitRepo("intent-ac1");
  const n = (cmd) => runCli([...cmd, "--root", root]);
  seedAcCli(n, "GOAL-013");
  n(["write", "GOAL-013", "--title", "original title", "--status", "active", "--origin", "original origin", "--body", GOAL_BODY]);
  const file = fs.readdirSync(path.join(root, "goals")).find((f) => f.startsWith("GOAL-013-"));
  const before = run("hash-object", `goals/${file}`).trim();
  // 事故形态：目标已存在且 active，写入方意图新建（显式传 title/origin/body）⇒ 必须被拒。
  const w = n(["write", "GOAL-013", "--title", "overwritten", "--origin", "overwritten origin", "--body", GOAL_BODY, "--expect-absent"]);
  assert.notEqual(w.status, 0, "create intent on an existing record must exit non-zero:\n" + w.stdout + w.stderr);
  assert.match(w.stderr, /already exists/, "stderr must name the existing-record conflict:\n" + w.stderr);
  const after = run("hash-object", `goals/${file}`).trim();
  assert.equal(after, before, "the refused write must leave the target file byte-identical (git hash-object unchanged)");
  assert.equal(JSON.parse(n(["get", "GOAL-013"]).stdout).title, "original title", "record content untouched");
});

test("AC1 library — 已存在记录 + intent 'absent' 抛 GoalIntentConflictError（instanceof 可捕获）", () => {
  const s = createGoalStore(tmpDir("intent-ac1-lib"));
  seedAc(s, "GOAL-013");
  s.write("GOAL-013", { title: "p", status: "active", origin: "o", body: GOAL_BODY });
  let caught = null;
  try {
    s.write("GOAL-013", { title: "overwritten", origin: "o2", body: GOAL_BODY, intent: "absent" });
  } catch (err) {
    caught = err;
  }
  assert.ok(caught instanceof GoalIntentConflictError, "must throw the specific class, not a generic Error");
  assert.equal(caught.expect, "absent");
  assert.equal(caught.actual, "present");
  assert.equal(s.get("GOAL-013").title, "p", "the refused write must not overwrite");
});

test("AC2 — 不存在的 id + `--expect-existing`（update 意图）⇒ 非零退出 + 不创建文件", () => {
  const { root } = gitRepo("intent-ac2");
  const n = (cmd) => runCli([...cmd, "--root", root]);
  const w = n(["write", "GOAL-099", "--title", "p", "--origin", "o", "--body", GOAL_BODY, "--expect-existing"]);
  assert.notEqual(w.status, 0, "update intent on an absent id must exit non-zero:\n" + w.stdout + w.stderr);
  assert.match(w.stderr, /does not exist/, "stderr must name the absent-record conflict:\n" + w.stderr);
  assert.equal(fs.readdirSync(path.join(root, "goals")).length, 0, "the refused write must not create a file");
});

test("AC2 library — 不存在 id + intent 'existing' 抛 GoalIntentConflictError 且不落盘", () => {
  const s = createGoalStore(tmpDir("intent-ac2-lib"));
  let caught = null;
  try {
    s.write("GOAL-099", { title: "p", origin: "o", body: GOAL_BODY, intent: "existing" });
  } catch (err) {
    caught = err;
  }
  assert.ok(caught instanceof GoalIntentConflictError);
  assert.equal(caught.expect, "existing");
  assert.equal(caught.actual, "absent");
  assert.equal(s.list().length, 0, "nothing written to disk");
});

test("AC3 — 未声明意图时 create/update 的落痕可区分（提交 subject `create` ≠ `field:…`）", () => {
  const { root, run } = gitRepo("intent-ac3");
  const n = (cmd) => runCli([...cmd, "--root", root]);
  // 方向①（反之）：调用方以为存在（update 式写）实则不存在 ⇒ store 创建 ⇒ 落痕 `create`。
  // ⚠️ AC-first（2026-09-17）：GOAL-001 出生即 draft ⇒ 名下须先有一条 AC（AC-217 的作用域 = {draft,
  // active}）。该 AC 自己的提交是仓库的第一条提交（subject 亦为 create），故下面读的是**紧邻的那条**，
  // 判据（`create` 形）不受影响。
  const ac = n(["write", "AC-901", "--title", "seeded exit condition", "--status", "draft", "--goal", "GOAL-001", "--criterion", "true", "--origin", "test fixture", "--expect", EXPECT]);
  assert.equal(ac.status, 0, "the naming AC must write:\n" + ac.stdout + ac.stderr);
  const gw = n(["write", "GOAL-001", "--title", "fresh", "--origin", "o", "--body", GOAL_BODY]);
  assert.equal(gw.status, 0, "the GOAL must write once its AC exists:\n" + gw.stdout + gw.stderr);
  const createSubj = run("log", "--oneline", "-1", "--format=%s").trim();
  assert.match(createSubj, /create/, `a no-intent write to an absent id must trace as create, got: ${createSubj}`);
  // 方向②（正向）：调用方以为不存在（create 式写）实则存在 ⇒ store 更新 ⇒ 落痕 `field:…`。
  n(["write", "GOAL-001", "--title", "renamed"]);
  const updateSubj = run("log", "--oneline", "-1", "--format=%s").trim();
  assert.match(updateSubj, /field:title/, `a no-intent write to an existing id must trace as field:…, got: ${updateSubj}`);
  assert.notEqual(createSubj, updateSubj, "create and update must leave distinguishable traces (never byte-identical)");
});

test("AC4 — status-only flip 不传意图声明仍 exit 0（goal-driver 机械 flip 不回归）", () => {
  const { root } = gitRepo("intent-ac4");
  const n = (cmd) => runCli([...cmd, "--root", root]);
  seedAcCli(n, "GOAL-001");
  n(["write", "GOAL-001", "--title", "p", "--status", "active", "--origin", "o", "--body", GOAL_BODY]);
  n(["write", "AC-001", "--title", "a", "--status", "active", "--goal", "GOAL-001", "--criterion", "true", "--origin", "o", "--expect", EXPECT]);
  const flip = n(["write", "AC-001", "--status", "achieved"]); // no --origin, no intent
  assert.equal(flip.status, 0, "status-only flip without intent must still exit 0:\n" + flip.stdout + flip.stderr);
  assert.equal(JSON.parse(n(["get", "AC-001"]).stdout).status, "achieved");
  // 已存在的记录 + 不声明意图仍走 patch 语义（不误触 intent 闸）。
  const patch = n(["write", "GOAL-001", "--title", "p2"]);
  assert.equal(patch.status, 0, patch.stdout + patch.stderr);
});

// ── AC-216 `long-term` 的机器写路径（gap-goal-closure-freezes-failing-ac-outside-reverify-scope）────
// AC-216 建立了 `long-term: true` 的语义（list 投影 longTerm / I5 复验域），但 `write` 的 flag 表
// 没有它 —— 现有三条（AC-188/189/190）是直接改 frontmatter 加的（commit a1cae4de0）。本组测试锁住
// `--long-term true|false` 这条机器写路径：它是「存量消解」的合规入口，⛔ 不手改 goals/*.md frontmatter。

test("AC-longterm-1 — `--long-term true` 写入并经 get 回读 longTerm===true（机件回读，⛔ 不采信文件字面）", () => {
  const root = tmpDir("longterm-write");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  const n = (cmd) => runCli(["--root", root, ...cmd]);
  seedAcCli(n, "GOAL-001");
  n(["write", "GOAL-001", "--title", "p", "--status", "active", "--origin", "o", "--body", GOAL_BODY]);
  n(["write", "AC-001", "--title", "a", "--status", "achieved", "--goal", "GOAL-001", "--criterion", "false", "--origin", "o", "--expect", EXPECT]);
  assert.equal(JSON.parse(n(["get", "AC-001"]).stdout).longTerm, false, "前置：未声明时 longTerm 为 false");
  const w = n(["write", "AC-001", "--long-term", "true"]);
  assert.equal(w.status, 0, `--long-term true 必须 exit 0:\n${w.stdout}${w.stderr}`);
  const rec = JSON.parse(n(["get", "AC-001"]).stdout);
  assert.equal(rec.longTerm, true, "get 回读 longTerm===true（view-model 投影，⛔ 不 grep 文件字面）");
  assert.equal(rec.status, "achieved", "patch 语义：其余字段（status）保持原值");
  assert.equal(rec.criterion, "false", "patch 语义：criterion 未被清空");
});

test("AC-longterm-2 — `--long-term false` 是【显式清除】而非 no-op（与省略该 flag 的 patch 语义可分）", () => {
  const root = tmpDir("longterm-false");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  const n = (cmd) => runCli(["--root", root, ...cmd]);
  seedAcCli(n, "GOAL-001");
  n(["write", "GOAL-001", "--title", "p", "--status", "active", "--origin", "o", "--body", GOAL_BODY]);
  n(["write", "AC-001", "--title", "a", "--status", "achieved", "--goal", "GOAL-001", "--criterion", "false", "--origin", "o", "--expect", EXPECT, "--long-term", "true"]);
  assert.equal(JSON.parse(n(["get", "AC-001"]).stdout).longTerm, true, "前置：已声明");
  // 省略 flag 的 patch 写 ⇒ 保留声明（⛔ 不能被无关字段更新顺手清掉）。
  n(["write", "AC-001", "--title", "a2"]);
  assert.equal(JSON.parse(n(["get", "AC-001"]).stdout).longTerm, true, "省略 --long-term ⇒ patch 语义保留已声明的 true");
  // 显式 false ⇒ 清除。
  const w = n(["write", "AC-001", "--long-term", "false"]);
  assert.equal(w.status, 0, `--long-term false 必须 exit 0:\n${w.stdout}${w.stderr}`);
  assert.equal(JSON.parse(n(["get", "AC-001"]).stdout).longTerm, false, "显式 false ⇒ 清除声明（与省略可分）");
});

test("AC-longterm-3 — `--long-term yes` ⇒ exit 2 且不落任何变更（⛔ 不做真值强转）", () => {
  const root = tmpDir("longterm-strict");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  const n = (cmd) => runCli(["--root", root, ...cmd]);
  seedAcCli(n, "GOAL-001");
  n(["write", "GOAL-001", "--title", "p", "--status", "active", "--origin", "o", "--body", GOAL_BODY]);
  n(["write", "AC-001", "--title", "a", "--status", "achieved", "--goal", "GOAL-001", "--criterion", "false", "--origin", "o", "--expect", EXPECT]);
  for (const bad of ["yes", "1", "TRUE", ""]) {
    const w = n(["write", "AC-001", "--long-term", bad]);
    assert.equal(w.status, 2, `--long-term ${JSON.stringify(bad)} 必须 exit 2（fail-closed）:\n${w.stdout}${w.stderr}`);
    assert.match(w.stderr, /--long-term must be exactly true or false/, "错误信息点名该 flag");
  }
  assert.equal(JSON.parse(n(["get", "AC-001"]).stdout).longTerm, false, "被拒的写不落任何变更（longTerm 仍 false）");
  // 缺值（末参数）同样 exit 2——⛔ 不得静默写成 undefined/false。
  const missing = runCli(["--root", root, "write", "AC-001", "--long-term"], { encoding: "utf8" });
  assert.equal(missing.status, 2, "缺值 ⇒ exit 2");
});

test("AC-longterm-4 — 创建时即可声明（create 路径）且 commit subject 点名 long-term（可归因）", () => {
  const { root, run } = gitRepo("longterm-create");
  const n = (cmd) => runCli(["--root", root, ...cmd]);
  seedAcCli(n, "GOAL-001");
  n(["write", "GOAL-001", "--title", "p", "--status", "active", "--origin", "o", "--body", GOAL_BODY]);
  n(["write", "AC-001", "--title", "a", "--status", "achieved", "--goal", "GOAL-001", "--criterion", "false", "--origin", "o", "--expect", EXPECT]);
  const flip = n(["write", "AC-001", "--long-term", "true"]);
  assert.equal(flip.status, 0, flip.stdout + flip.stderr);
  const subj = run("log", "--oneline", "-1", "--format=%s").trim();
  assert.match(subj, /long-term/, `字段更新必须在 commit subject 里可归因，got: ${subj}`);
  assert.equal(JSON.parse(n(["get", "AC-001"]).stdout).longTerm, true, "落盘后回读可见");
});

// ── SPEC-goal-branch-2026-10-03 §4.7 `phase`（裁定⑭⑮）──────────────────────────────────────────
// An AC's evaluation phase is DECLARED by the author (⛔ never inferred from the criterion's text,
// hard rule 2). These tests pin the three properties the store owns: the value is writable+readable,
// the default (absent) projects as `pre-merge`, and any other token is REFUSED (fail-closed — an
// unknown value must not be silently projected as the default, hard rule 3b).

test("AC-phase-1 — `--phase post-merge` 写入并经 get 回读；缺省读作 pre-merge；省略保留（patch）", () => {
  const root = tmpDir("phase-write");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  const n = (cmd) => runCli(["--root", root, ...cmd]);
  seedAcCli(n, "GOAL-001");
  n(["write", "GOAL-001", "--title", "p", "--status", "active", "--origin", "o", "--body", GOAL_BODY]);
  n(["write", "AC-001", "--title", "a", "--status", "active", "--goal", "GOAL-001", "--criterion", "true", "--origin", "o", "--expect", EXPECT]);
  // 缺省 = 未声明 ⇒ 投影 pre-merge（⛔ 不是 undefined）。
  assert.equal(JSON.parse(n(["get", "AC-001"]).stdout).phase, "pre-merge", "缺省（未声明）读作 pre-merge");
  const w = n(["write", "AC-001", "--phase", "post-merge"]);
  assert.equal(w.status, 0, `--phase post-merge 必须 exit 0:\n${w.stdout}${w.stderr}`);
  const rec = JSON.parse(n(["get", "AC-001"]).stdout);
  assert.equal(rec.phase, "post-merge", "get 回读 phase===post-merge（view-model 投影，⛔ 不 grep 文件字面）");
  assert.equal(rec.criterion, "true", "patch 语义：criterion 未被清空");
  // 省略 flag 的无关写 ⇒ 保留已声明相位。
  n(["write", "AC-001", "--title", "a2"]);
  assert.equal(JSON.parse(n(["get", "AC-001"]).stdout).phase, "post-merge", "省略 --phase ⇒ patch 语义保留已声明的值");
  // 显式写回 pre-merge 同样可写（⛔ 不是只能进不能出）。
  const back = n(["write", "AC-001", "--phase", "pre-merge"]);
  assert.equal(back.status, 0, back.stdout + back.stderr);
  assert.equal(JSON.parse(n(["get", "AC-001"]).stdout).phase, "pre-merge", "显式 pre-merge 可写回");
});

test("AC-phase-2 — 非法 phase 被拒（CLI exit 2 且不落变更；store API 同样 fail-closed）", () => {
  const root = tmpDir("phase-strict");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  const n = (cmd) => runCli(["--root", root, ...cmd]);
  seedAcCli(n, "GOAL-001");
  n(["write", "GOAL-001", "--title", "p", "--status", "active", "--origin", "o", "--body", GOAL_BODY]);
  n(["write", "AC-001", "--title", "a", "--status", "active", "--goal", "GOAL-001", "--criterion", "true", "--origin", "o", "--expect", EXPECT]);
  for (const bad of ["postmerge", "POST-MERGE", "pre", "before", "pre-merge ", ""]) {
    const w = n(["write", "AC-001", "--phase", bad]);
    assert.equal(w.status, 2, `--phase ${JSON.stringify(bad)} 必须 exit 2（fail-closed）:\n${w.stdout}${w.stderr}`);
    assert.match(w.stderr, /--phase must be exactly pre-merge or post-merge/, "错误信息点名该 flag 与合法取值");
  }
  assert.equal(JSON.parse(n(["get", "AC-001"]).stdout).phase, "pre-merge", "被拒的写不落任何变更（phase 仍为缺省 pre-merge）");
  // 缺值（末参数）同样 exit 2——⛔ 不得静默写成缺省。
  const missing = runCli(["--root", root, "write", "AC-001", "--phase"], { encoding: "utf8" });
  assert.equal(missing.status, 2, "缺值 ⇒ exit 2");
  // store API 是同一道闸（⛔ CLI 只是个更早点名的前端）：直接调用同样拒绝、且不改动记录。
  const s = createGoalStore(path.join(root, "goals"));
  assert.throws(() => s.write("AC-001", { phase: "nope" }), /phase must be one of pre-merge \| post-merge/, "store API fail-closed");
  assert.equal(s.get("AC-001").phase, "pre-merge", "被拒的 API 写同样不落变更");
});

test("AC-phase-3 — phase 是 AC 的属性：GOAL 记录不得携带它（与 criterion 同一条拒绝纪律）", () => {
  const s = createGoalStore(tmpDir("phase-goal"));
  seedAc(s, "GOAL-001"); // 名下一条 draft AC-901（P6-goal 激活闸要求 ≥1 条 AC 指名的 GOAL）
  s.write("GOAL-001", { title: "p", status: "active", origin: "o", body: GOAL_BODY });
  assert.throws(() => s.write("GOAL-001", { phase: "pre-merge" }), /GOAL record and cannot carry a `phase` field/, "GOAL 携带 phase 必须被拒");
  // 负控制：同一条 GOAL 若不带 phase 则通过（证明拒绝来自 phase，⛔ 不是别的字段）。
  assert.doesNotThrow(() => s.write("GOAL-001", { title: "p2" }));
  // 正控制：AC 携带同一取值则通过。
  assert.doesNotThrow(() => s.write("AC-901", { phase: "post-merge" }));
  assert.equal(s.get("AC-901").phase, "post-merge", "AC 上同值可写");
});

// ── gap-closed-goal-acs-leave-reverify-scope-standing-invariants-undeclared ───────────────────────
// The defect: GOAL-009 (17 ACs) + GOAL-015 (4 ACs) closed on 2026-09-11 and their achieved ACs left
// the I5 reverify scope wholesale. Which of them are STANDING guarantees (and must keep being
// re-verified) is a HUMAN ruling — and until this task that ruling had nowhere to land: the store can
// only report what the `long-term` FIELD is, never what it OUGHT to be. So the ruling lived as prose
// and a ruling that never became a field was invisible on EVERY carrier (hard rule 9). These tests
// cover the one command that closes that loop: it cross-checks the ruling table against the field.

test("AC-reverify-1 — checkReverifyScope annotates each in-scope AC with goal / goalStatus / longTerm", () => {
  const s = createGoalStore(tmpDir("reverify1"));
  // GOAL-001 stays ACTIVE ⇒ its achieved AC is in scope via the FIRST branch of the predicate.
  // ⚠️ AC-first (2026-09-17): a GOAL cannot be born into {draft, active} with zero ACs (AC-217's own
  // scope), so each GOAL is named by its AC before it is written. ⛔ no `seedAc` here — this test
  // deepEquals the whole scope, so an extra AC would be noise.
  s.write("AC-001", { title: "under an active goal", status: "achieved", goal: "GOAL-001", criterion: "true", origin: "o", expect: EXPECT });
  s.write("GOAL-001", { title: "active goal", status: "draft", origin: "o", body: GOAL_BODY });
  s.write("GOAL-001", { status: "active" });
  // GOAL-002 is CLOSED ⇒ its ACs leave the scope unless each carries `long-term: true`.
  s.write("AC-002", { title: "leaves with its GOAL", status: "achieved", goal: "GOAL-002", criterion: "true", origin: "o", expect: EXPECT });
  s.write("AC-003", { title: "standing guarantee", status: "achieved", goal: "GOAL-002", criterion: "true", origin: "o", expect: EXPECT });
  s.write("GOAL-002", { title: "closed goal", status: "draft", origin: "o", body: GOAL_BODY });
  s.write("GOAL-002", { status: "achieved" });
  s.write("AC-003", { longTerm: true });

  const r = s.checkReverifyScope();
  // The ANNOTATION is the point: a bare id list cannot tell "under an active goal" from "declared
  // long-term", and without that dimension the leaving set cannot be audited against the ruling.
  assert.deepEqual(r.inScope, [
    { id: "AC-001", goal: "GOAL-001", goalStatus: "active", longTerm: false },
    { id: "AC-003", goal: "GOAL-002", goalStatus: "achieved", longTerm: true },
  ]);
  assert.deepEqual(r.outOfScope, [
    { id: "AC-002", goal: "GOAL-002", goalStatus: "achieved", longTerm: false },
  ]);
  assert.equal(r.scopeSize, 2, "scopeSize matches I5's own predicate");
  assert.equal(r.evaluated, true);
  // AC1's literal guard, kept as a TRIPWIRE ON THE PREDICATE (⛔ not as a measurement of the data):
  // given `inAchievedReverifyScope` it is structurally empty — a GOAL whose status is `achieved` is
  // not active, so membership required `longTerm: true`. It fires only if the predicate is WIDENED.
  assert.deepEqual(r.inScope.filter((e) => e.goalStatus === "achieved" && !e.longTerm).map((e) => e.id), []);
  assert.deepEqual(r.skippedNoCriterion, [], "an in-scope AC dropped for an empty criterion stays VISIBLE here");
});

test("AC-reverify-2 — a ruling that did not land as a field is reported; writing the field clears it", () => {
  const root = tmpDir("reverify2");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  const n = (cmd) => runCli(["--root", root, ...cmd]);
  seedAcCli(n, "GOAL-001");
  n(["write", "GOAL-001", "--title", "closed", "--status", "active", "--origin", "o", "--body", GOAL_BODY]);
  n(["write", "AC-001", "--title", "a", "--status", "achieved", "--goal", "GOAL-001", "--criterion", "true", "--origin", "o", "--expect", EXPECT]);
  n(["write", "GOAL-001", "--status", "achieved"]);

  const table = path.join(root, "adjudication.md");
  fs.writeFileSync(table, "| AC | 裁定 | 理由 |\n|---|---|---|\n| AC-001 | 常设不变式 | 会随时间自行失效 |\n");

  // BEFORE: the ruling says "standing invariant" but no field carries it ⇒ the scope does NOT cover
  // it. This is the falsifiable half — exit 1, and the AC is NAMED (enumerate, never boolean).
  const before = n(["check", "--reverify-scope", "--adjudication", table]);
  assert.equal(before.status, 1, `改前必须报红:\n${before.stdout}${before.stderr}`);
  const b = JSON.parse(before.stdout);
  assert.deepEqual(b.adjudication.standingMissing, ["AC-001"]);
  assert.deepEqual(b.inScope, []);
  assert.equal(b.scopeSize, 0);
  assert.deepEqual(b.adjudication.unrecognized, [], "the ruling text itself parsed fine — the gap is the FIELD");

  // AFTER: the same command, the only change being the field ⇒ green, and the AC is in scope.
  const w = n(["write", "AC-001", "--long-term", "true"]);
  assert.equal(w.status, 0, w.stdout + w.stderr);
  const after = n(["check", "--reverify-scope", "--adjudication", table]);
  assert.equal(after.status, 0, `改后必须绿:\n${after.stdout}${after.stderr}`);
  const a = JSON.parse(after.stdout);
  assert.deepEqual(a.adjudication.standingMissing, []);
  assert.deepEqual(a.inScope.map((e) => e.id), ["AC-001"]);
  assert.equal(a.scopeSize - b.scopeSize, 1, "AC4 — the scope grew by exactly the number marked");
});

test("AC-reverify-3 — the REVERSE error (ruled one-time yet still in scope) is reported, not ignored", () => {
  const root = tmpDir("reverify3");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  const n = (cmd) => runCli(["--root", root, ...cmd]);
  // ⚠️ The seeded exit condition is required to reach `active` at all
  // (gap-goal-create-as-active-skips-zero-ac-gate); it is unruled, so it never enters the
  // 「ruled one-time but still in scope」bucket this test reads.
  seedAcCli(n, "GOAL-001");
  n(["write", "GOAL-001", "--title", "active", "--status", "active", "--origin", "o", "--body", GOAL_BODY]);
  n(["write", "AC-001", "--title", "a", "--status", "achieved", "--goal", "GOAL-001", "--criterion", "true", "--origin", "o", "--expect", EXPECT]);
  const table = path.join(root, "adjudication.md");
  // GOAL-001 is ACTIVE ⇒ AC-001 is in scope regardless of long-term; a ruling of "one-time" therefore
  // contradicts the carrier. Without this arm the cross-check would only police one direction.
  fs.writeFileSync(table, "| AC | 裁定 | 理由 |\n|---|---|---|\n| AC-001 | 一次性验收 | 不该还在域里 |\n");
  const r = n(["check", "--reverify-scope", "--adjudication", table]);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).adjudication.oneTimeButInScope, ["AC-001"]);
});

test("AC-reverify-4 — an unreadable ruling text is reported as `unrecognized`, never silently dropped", () => {
  // hard rule 3b: "could not evaluate" must not share an output shape with "evaluated and fine".
  const t = parseAdjudicationTable(
    "| AC | 裁定 | 理由 |\n|---|---|---|\n| AC-001 | 常设不变式 | keep |\n| AC-002 | 一次性验收 | once |\n| AC-003 | 也许吧 | ambiguous |\n"
  );
  assert.deepEqual(t.standing, ["AC-001"]);
  assert.deepEqual(t.oneTime, ["AC-002"]);
  assert.deepEqual(t.unrecognized, [{ id: "AC-003", ruling: "也许吧" }]);
  // Rows are excluded BY SHAPE (id cell must be AC-NNN), so a header/separator never parses as a row
  // and a moved table cannot silently lose one.
  assert.deepEqual(parseAdjudicationTable("| GOAL-001 | 常设不变式 | not an AC row |\n"), {
    standing: [], oneTime: [], unrecognized: [],
  });
});

test("AC-reverify-5 — the CLI reports NOT-EVALUATED (exit 3) when the scope is empty, ⛔ never exit 0", () => {
  const root = tmpDir("reverify5");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  const n = (cmd) => runCli(["--root", root, ...cmd]);
  // ⚠️ AC-first (2026-09-17): the GOAL is born `draft` and the write face now requires its naming AC
  // first (AC-217's scope = {draft, active}), so the AC is written before the GOAL. The AC is also
  // `draft`: the reading below is the EMPTY-scope one, and `checkReverifyScope` counts only `achieved`
  // ACs — a non-achieved AC is out of I5's scope by its own predicate, ⛔ not by the fixture being
  // degenerate (before this fix the GOAL write was silently refused and the scope was 0 for the WRONG
  // reason — the fixture is hydrated here so the reading is about the scope, not about a missing goal).
  const ac = n(["write", "AC-001", "--title", "a", "--status", "draft", "--goal", "GOAL-001", "--criterion", "true", "--origin", "o", "--expect", EXPECT]);
  assert.equal(ac.status, 0, "the naming AC must write:\n" + ac.stdout + ac.stderr);
  const gw = n(["write", "GOAL-001", "--title", "draft goal", "--status", "draft", "--origin", "o", "--body", GOAL_BODY]);
  assert.equal(gw.status, 0, "the GOAL must write once its AC exists:\n" + gw.stdout + gw.stderr);
  const r = n(["check", "--reverify-scope"]);
  // An unachieved AC is not in the I5 scope at all, so nothing was evaluated: "empty" must be
  // distinguishable from "read and all fine" (hard rule 3b).
  assert.equal(r.status, 3, `空域必须 exit 3（NOT-EVALUATED）而不是 0:\n${r.stdout}${r.stderr}`);
  assert.equal(JSON.parse(r.stdout).scopeSize, 0);
  assert.equal(JSON.parse(r.stdout).evaluated, false);
});

// ── gap-achieved-ac-rot-invisible-when-ledger-tail-is-stale-pass ──────────────────────────────────
// The FROZEN population (achieved ∧ criterion non-empty ∧ ⛔ NOT in `inAchievedReverifyScope`) is
// re-run by a BOUNDED ROTATION, and AC-242's judgment reads what the rotation recorded. Why these
// fixtures are necessary-but-not-sufficient (DIR-026 Reading A): the PRODUCTION reading is in the
// task body — one rotation over the real M=80 population named exactly the four ACs the task filed
// (AC-147/AC-149/AC-172/AC-228, all tail=pass, all live-exit!=0) and no others.
//
// These tests pin the MECHANISM, both directions of the control, the BOUND (⛔ not a full re-run),
// and the 3b distinction (「近期看过且为真」 ≠ 「尾事件是 pass 但没人看过」).

/** Append a gate:"goal" event the way the per-round loop does (actor=goal-cli). */
function appendGoalEvent(root, id, verdict, { actor = "goal-cli", at = "2026-09-01T00:00:00.000Z", reason } = {}) {
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.appendFileSync(
    path.join(root, ".quay", "gate-events.jsonl"),
    JSON.stringify({
      id: `${id}-${actor}-${at}`, item_id: id, pipeline_id: id, gate: "goal", actor, verdict, timestamp: at,
      payload: { reason: reason ?? (verdict === "pass" ? "acceptance passed (exit 0)" : "acceptance failed (exit 1)") },
    }) + "\n",
  );
}

/** A CLOSED goal + achieved criteria: AC-900 is CURRENTLY false, AC-901 is healthy. Both ledger
 *  tails say `pass` (the frozen tail this task is about). */
// ⚠️ The criteria below MUST stay attributable (a failure exit that writes its cause on the same
// line): the write surface refuses a criterion whose failure exit writes nothing
// (gap-criterion-attribution-write-gate-at-birth). `exit 1` therefore reads as `echo … >&2; exit 1`
// — same exit code, same meaning for every assertion here, but it can no longer be written.
// ⛔ And the fixture's own setup writes are ASSERTED: a silently-failed `write` (which is exactly
// how a future收紧 shows up) would otherwise surface as a confusing downstream assertion instead of
// naming itself (hard rule 3b — a fixture that cannot report its own failure is not a fixture).
function stalePassFixture(tag, acs = [["AC-900", "echo 'AC-900: no qualifying record' >&2; exit 1"], ["AC-901", "exit 0"]]) {
  const root = tmpDir(tag);
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  const cli = new URL("../src/core/goal-store.ts", import.meta.url).pathname;
  const n = (cmd) => spawnSync("node", ["--experimental-strip-types", cli, "--root", root, ...cmd], { encoding: "utf8" });
  const planted = n(["write", "GOAL-900", "--title", "closed goal", "--status", "achieved", "--origin", "o", "--body", GOAL_BODY]);
  assert.equal(planted.status, 0, "fixture setup: GOAL-900 must be written:\n" + planted.stderr);
  for (const [id, criterion] of acs) {
    const w = n(["write", id, "--title", id, "--status", "achieved", "--goal", "GOAL-900", "--criterion", criterion, "--origin", "o", "--expect", EXPECT]);
    assert.equal(w.status, 0, `fixture setup: ${id} must be written:\n` + w.stderr);
    appendGoalEvent(root, id, "pass");
  }
  return { root, n };
}

test("AC-242 successor — 缺口复现：「尾事件 pass 而判据当前为假」对两个既有机制都不可见", () => {
  const { root, n } = stalePassFixture("sp-gap");
  // (a) I5 (`check --achieved-failing`) does not see it — the AC is outside the reverify scope.
  const af = n(["check", "--achieved-failing"]);
  assert.equal(JSON.parse(af.stdout).achievedButFailing.includes("AC-900"), false, "I5 看不见域外的冻结 AC");
  // (b) the scope reading says WHY: it is in outOfScope ⇒ no mechanism re-runs it.
  const sc = JSON.parse(n(["check", "--reverify-scope"]).stdout);
  assert.ok(sc.outOfScope.some((e) => e.id === "AC-900"), "AC-900 在复验域之外");
  assert.equal(sc.inScope.some((e) => e.id === "AC-900"), false);
  // (c) the truth IS false — run the STORED criterion (not an assertion about it, 硬规则 4).
  const rec = JSON.parse(n(["get", "AC-900"]).stdout);
  const live = spawnSync("bash", ["-c", rec.criterion], { cwd: root, encoding: "utf8" });
  assert.equal(live.status, 1, "判据实跑当前为假（真跑，⛔ 非推断）");
  // (d) and the ledger still says pass ⇒ the pre-fix judgment is blind to it.
  const j = JSON.parse(n(["check", "--stale-pass"]).stdout);
  assert.deepEqual(j.failing, [], "改前判定看不见它（尾事件是 pass）");
});

test("AC-242 successor — 轮转后 exit 1 并点名该 AC；健康 AC 仍判通过（双向控制）；且不翻任何 status", () => {
  const { root, n } = stalePassFixture("sp-judge");
  // Before any rotation: NOT-EVALUATED (exit 3) — ⛔ never confounded with "looked and all fine".
  const before = n(["check", "--stale-pass"]);
  assert.equal(before.status, 3, "轮转从未跑过 ⇒ NOT-EVALUATED(3)，⛔ 不是 0:\n" + before.stdout + before.stderr);
  const jb = JSON.parse(before.stdout);
  assert.deepEqual(jb.failing, []);
  assert.deepEqual(jb.staleUnverified, ["AC-900", "AC-901"], "尾事件 pass 但近期无人看过 ⇒ 「不知道」，与 verifiedFresh 分开（硬规则 3b）");
  assert.equal(jb.rotation.sweptEver, 0);

  // One bounded rotation step: an ACTION that records verdicts. Exits 1 the moment an AC is false.
  const swept = n(["check", "--stale-pass", "--sweep"]);
  assert.equal(swept.status, 1, "轮转后即刻判 exit 1:\n" + swept.stdout + swept.stderr);
  const js = JSON.parse(swept.stdout);
  assert.deepEqual(js.failing, ["AC-900"], "点名的正是那条当前为假的 AC（清单，⛔ 非布尔）");
  assert.match(swept.stderr, /AC-900/, "stderr 逐条点名（可归因，与 AC-241 同一纪律）");
  // The control direction: the healthy AC (tail pass ∧ live exit 0) is NOT dragged into the red.
  assert.deepEqual(js.verifiedFresh, ["AC-901"], "尾事件 pass 且实跑 exit 0 的健康 AC 判通过");
  // ⛔ The rotation flipped no status — the same ruling as I5 (achieved→active is a human call).
  assert.equal(JSON.parse(n(["get", "AC-900"]).stdout).status, "achieved", "轮转只落账，不翻转");

  // The PURE-READ judgment AC-242's criterion actually calls (⛔ it runs no criterion).
  const after = n(["check", "--stale-pass"]);
  assert.equal(after.status, 1);
  assert.deepEqual(JSON.parse(after.stdout).failing, ["AC-900"]);
});

test("AC-242 successor — 轮转有界：budget 封顶、到期对象枚举、自续（无游标）、稳态零成本", () => {
  const { root, n } = stalePassFixture("sp-bound", [["AC-901", "exit 0"], ["AC-902", "exit 0"], ["AC-903", "exit 0"]]);
  const s1 = JSON.parse(n(["check", "--stale-pass", "--sweep", "--budget", "1"]).stdout).sweep;
  assert.equal(s1.ran.length, 1, "⛔ 不许无差别全量重跑：一次调用只跑 budget 条");
  assert.equal(s1.eligible, 3, "其余合格对象【枚举】出来（硬规则 3）");
  assert.equal(s1.stoppedBy, "budget");
  // Self-resuming from the LEDGER alone (⛔ no cursor file): the next call picks the next oldest.
  const s2 = JSON.parse(n(["check", "--stale-pass", "--sweep", "--budget", "1"]).stdout).sweep;
  assert.equal(s2.ran.length, 1);
  assert.notEqual(s2.ran[0].id, s1.ran[0].id, "上次轮转过的那条不再被选中（最近轮转优先的反面）");
  // Finishing the pass, then the default 1h min-age ⇒ nothing eligible ⇒ 0 criteria run.
  n(["check", "--stale-pass", "--sweep", "--budget", "5"]);
  const s4 = JSON.parse(n(["check", "--stale-pass", "--sweep"]).stdout).sweep;
  assert.equal(s4.ran.length, 0, "稳态：上次轮转未到期 ⇒ 本次零判据（成本上界因此成立）");
  // The written bound is pinned to ONE literal per knob (⛔ 两处各写一份即漂移) — with the
  // criterion-timeout knob now DELIBERATELY carrying NO local literal at all
  // (gap-goal-criterion-timeout-hardcoded-60s-ignores-acceptance-timeout).
  // The private `SWEEP_CRITERION_TIMEOUT_MS = 60_000` was the mechanism by which the goal path
  // bypassed QUAY_ACCEPTANCE_TIMEOUT_MS / `--timeout`: it read its own constant instead of the
  // resolved deadline. Its own comment claimed「与 runAcceptance 缺省同值……只在此一处成立」while
  // the repo carried five copies of that number — the claim was the drift, so the assertion that
  // pinned it is inverted rather than deleted. Both directions are asserted: the literal is GONE
  // (a "kept for compatibility" edit would otherwise pass), and the shared resolver is PRESENT.
  const src = readGoalStoreSourceSet();
  assert.doesNotMatch(src, /SWEEP_CRITERION_TIMEOUT_MS\s*=\s*60_?000/, "私有字面量必须消失——它正是绕过配置面的那个常量");
  assert.match(src, /resolveAcceptanceTimeoutMs/, "轮转扫描改取共享解析函数（单一来源，env/--timeout 才能生效）");
  assert.match(src, /DEFAULT_SWEEP_BUDGET = 6/);
  assert.match(src, /DEFAULT_SWEEP_WALL_MS = 30_000/);
});

test("AC-242 successor — 「尾事件是 pass」本身不是「为真」：非轮转写的 pass 只算【不知道】（硬规则 3b）", () => {
  const { root, n } = stalePassFixture("sp-tail");
  // Make the per-round-loop pass look BRAND NEW — recency alone must not buy it the `verifiedFresh` bucket.
  fs.rmSync(path.join(root, ".quay", "gate-events.jsonl"));
  appendGoalEvent(root, "AC-900", "pass", { actor: "goal-cli", at: new Date().toISOString() });
  appendGoalEvent(root, "AC-901", "pass", { actor: "goal-cli", at: new Date().toISOString() });
  const j = JSON.parse(n(["check", "--stale-pass"]).stdout);
  assert.deepEqual(j.verifiedFresh, [], "goal-cli 写的 pass（哪怕刚刚写的）不是「近期复核过」");
  assert.deepEqual(j.staleUnverified, ["AC-900", "AC-901"], "⇒ 报「不知道」，⛔ 不是「好」——这正是本条要修的口径");
  assert.equal(j.rotation.sweptEver, 0);
});

test("AC-242 successor — 重入闸：轮转在 QUAY_GOAL_ACCEPTANCE_ACTIVE=1 下【拒绝】，⛔ 不返回空结果", async () => {
  const { root } = stalePassFixture("sp-guard");
  const s = createGoalStore(path.join(root, "goals"));
  const prev = process.env[GOAL_ACCEPTANCE_ACTIVE_ENV];
  process.env[GOAL_ACCEPTANCE_ACTIVE_ENV] = "1";
  try {
    const r = await s.sweepFrozen();
    assert.equal(r.refused, true, "拒绝是一个【独立取值】（硬规则 3b），⛔ 不是 ran:[] 冒充「跑了 0 条」");
    assert.equal(r.evaluated, false);
    assert.deepEqual(r.ran, []);
  } finally {
    if (prev === undefined) delete process.env[GOAL_ACCEPTANCE_ACTIVE_ENV];
    else process.env[GOAL_ACCEPTANCE_ACTIVE_ENV] = prev;
  }
});

test("check 的未知 flag 必须 fail-closed（⛔ 不得静默回落到另一个检查并 exit 0）", () => {
  const { n } = stalePassFixture("sp-flag");
  const bad = n(["check", "--stale-pass-typo"]);
  assert.equal(bad.status, 2, "未知 flag ⇒ exit 2，⛔ 不是静默跑 checkWithinCap:\n" + bad.stdout + bad.stderr);
  assert.match(bad.stderr, /unknown check flag/, "stderr 点名成因");
  // 负控制（两侧）：同一个 fixture 上，真正存在的 flag 与无 flag 的 check 都必须照旧工作。
  assert.notEqual(n(["check"]).status, 2, "无 flag 的 check 照旧（AC-174 依赖它）");
  assert.notEqual(n(["check", "--staleness"]).status, 2, "--staleness 照旧");
  assert.notEqual(n(["check", "--reverify-scope"]).status, 2, "--reverify-scope 照旧");
});

test("AC-242 successor — 判据自己声明 NOT-EVALUATED（exit 3）不得被记成「为假」（硬规则 3b）", () => {
  const { n } = stalePassFixture("sp-ne", [
    ["AC-910", "echo 'NOT-EVALUATED: carrier absent' >&2; exit 3"],
    ["AC-911", "exit 0"],
  ]);
  const j = JSON.parse(n(["check", "--stale-pass", "--sweep"]).stdout);
  assert.deepEqual(j.failing, [], "exit 3 ⇒ ⛔ 不是 fail：「此地无法评估」与「当前为假」不得同形");
  assert.deepEqual(j.notEvaluated, ["AC-910"], "它有自己的桶（枚举，⛔ 非布尔）");
  assert.deepEqual(j.verifiedFresh, ["AC-911"]);
  assert.equal(n(["check", "--stale-pass"]).status, 3, "存在未评估项 ⇒ 整体 exit 3（⛔ 不是 0）");
});

test("AC-242 successor — 已记录的 fail 更早被重新检查（⛔ 不抬高成本上界：只改资格顺序）", async () => {
  const { root } = stalePassFixture("sp-failfirst", [["AC-900", "echo 'AC-900: no qualifying record' >&2; exit 1"], ["AC-901", "exit 0"]]);
  // 手写两条 30 分钟前的**轮转**事件：一条 fail、一条 pass。默认 minAge=1h、fail 阈值为 minAge/6=10min
  // ⇒ 只有 fail 那条够老到该被重查；pass 那条还不到期。
  const ago = new Date(Date.now() - 30 * 60 * 1000).toISOString();
  fs.rmSync(path.join(root, ".quay", "gate-events.jsonl"));
  appendGoalEvent(root, "AC-900", "fail", { actor: SWEEP_ACTOR, at: ago, reason: "acceptance failed (exit 1)" });
  appendGoalEvent(root, "AC-901", "pass", { actor: SWEEP_ACTOR, at: ago });
  const s = createGoalStore(path.join(root, "goals"));
  const r = await s.sweepFrozen({ budget: 5, wallMs: 60_000 });
  assert.deepEqual(r.ran.map((x) => x.id), ["AC-900"], "只有 fail 的那条重新合格（pass 那条未到 minAge）");
  assert.equal(r.ran[0].verdict, "fail", "重查仍然为假");
  assert.equal(r.eligible, 1, "合格集合被枚举（⛔ 非布尔）");
});

// ── gap-ac242-naive-frontmatter-split-hides-own-long-term-self-latching-false-positive ───────────
// 缺陷：判据用朴素三横线切分（`s.split("---",2)[1]`）取 frontmatter，会在**字段值内部**的 `---` 处
// 截断 ⇒ 声明写在它**之后**的字段（`long-term`）系统性读不到。改前生产实测（本任务 ## Evidence）：
// 朴素切分看得见 13/16 条已声明 `long-term: true` 的 AC，看不见的恰好是 AC-214 / AC-242 / AC-244
// ——判据正文含 `---` 的那三条。后果是**自锁**：该判据把 AC-242 算进冻结population ⇒ 它红 ⇒ 它自己的
// 尾事件变 fail ⇒ 它再把自己算进去（改前实测：把四条真问题的尾事件模拟为 pass 后，输出仍是 `AC-242`）。
//
// goal 记录唯一的解析器是 `frontmatter-store-base.parseFrontmatter`（行首锚定 + 真 YAML）。本测试钉住
// 它的**边界**：`criterion` 块标量里含 `---` 时，其后声明的 `long-term` 必须仍被读到 ⇒ 该 AC 留在复验
// 域内（AC-216）⇒ 不会因自己的 fail 尾事件自报。第 (d) 段是双向控制：同一份台账、同一个判据，去掉声明
// 就**必须**报出它（⛔ 防止修假阳性时把检测能力一起去掉）。
//
// 第 (a) 段是**夹具的牙齿**：它断言朴素切分**确实**在这条记录上丢字段。若有人把判据正文改成不含 `---`，
// 它会红——否则本测试会在「夹具不再触发该边界」时退化成恒真（硬规则 3b：一个恒绿的检查比没有检查更贵）。
test("AC-242 —— `---` 落在 criterion 块标量内时，其后声明的 long-term 仍被读到（朴素切分会丢）", () => {
  const root = tmpDir("ac242-delim");
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  const cli = new URL("../src/core/goal-store.ts", import.meta.url).pathname;
  const n = (cmd) => spawnSync("node", ["--experimental-strip-types", cli, "--root", root, ...cmd], { encoding: "utf8" });
  const criterion = ["true", "# --- 这一行携带 frontmatter 分隔符（AC-214/AC-242/AC-244 的判据正文同形）", "false"].join("\n");
  n(["write", "GOAL-900", "--title", "closed goal", "--status", "achieved", "--origin", "o", "--body", GOAL_BODY]);
  const w = n(["write", "AC-900", "--title", "AC-900", "--status", "achieved", "--goal", "GOAL-900", "--criterion", criterion, "--origin", "o", "--expect", EXPECT, "--long-term", "true"]);
  assert.equal(w.status, 0, `带多行 criterion 的写入必须 exit 0:\n${w.stdout}${w.stderr}`);

  // (a) 夹具的牙齿：朴素切分**确实**在这条记录上丢字段。
  const acFile = fs.readdirSync(path.join(root, "goals")).find((f) => f.startsWith("AC-900-"));
  const raw = fs.readFileSync(path.join(root, "goals", acFile), "utf8");
  const naiveKeys = raw.split("---", 2)[1].split("\n").map((l) => (l.match(/^([A-Za-z_-]+):/) ?? [])[1]).filter(Boolean);
  assert.ok(naiveKeys.includes("criterion"), "朴素切分仍看得见 criterion（截断点在它之后）");
  assert.equal(naiveKeys.includes("long-term"), false, "朴素切分必须丢掉 long-term —— 丢了才说明 `---` 真的在值内部（否则本测试没验到东西）");

  // (b) 机件回读（⛔ 不采信文件字面）：声明在其后仍被解析到。
  assert.equal(JSON.parse(n(["get", "AC-900"]).stdout).longTerm, true, "long-term 声明在含 `---` 的 criterion 之后仍被读到");

  // (c) 后果：它因此留在复验域内 ⇒ 即使尾事件是 fail 也不自报（自锁不可能）。
  appendGoalEvent(root, "AC-900", "fail");
  const scoped = JSON.parse(n(["check", "--reverify-scope"]).stdout);
  assert.ok(scoped.inScope.some((e) => e.id === "AC-900" && e.longTerm === true), "在复验域内（longTerm 分支）");
  const j1 = JSON.parse(n(["check", "--stale-pass"]).stdout);
  assert.equal(j1.frozenScope, 0, "不在冻结population ⇒ 无自锁");
  assert.deepEqual(j1.failing, [], "⛔ 不因自己的 fail 尾事件自报");
  assert.equal(n(["check", "--stale-pass"]).status, 0);

  // (d) 双向控制：去掉 long-term 声明 ⇒ 同一份台账、同一个判据**必须**报出它（两次结果必须不同）。
  assert.equal(n(["write", "AC-900", "--long-term", "false"]).status, 0);
  const j2 = JSON.parse(n(["check", "--stale-pass"]).stdout);
  assert.deepEqual(j2.failing, ["AC-900"], "域外 + 尾事件 fail ⇒ 必须报出（与 (c) 结果不同）");
  assert.equal(n(["check", "--stale-pass"]).status, 1);
});

// ── gap-store-list-all-or-nothing-unparseable-file-kills-whole-listing ──────────────────────────
// Same mechanism as the ADR / document / meta siblings: a carrier file matching the collection
// predicate (`GOAL-*` / `AC-*`) with no frontmatter block used to take down the ENTIRE goal
// listing — and through it every derived reader (activeGoals / listActiveCriteria / staleness).
function writeRawGoal(dir, id, status = "active") {
  const kind = id.startsWith("GOAL-") ? "goal" : "criterion";
  const goal = id.startsWith("GOAL-") ? "" : "goal: GOAL-001\n";
  fs.writeFileSync(
    path.join(dir, `${id}-t.md`),
    `---\nid: ${id}\ntitle: t-${id}\nstatus: ${status}\nkind: ${kind}\n${goal}---\nbody\n`
  );
}

test("AC1: list() returns the remaining goal records when one matched file has no frontmatter", () => {
  const dir = tmpDir("malformed");
  const s = createGoalStore(dir);
  writeRawGoal(dir, "GOAL-001", "active");
  writeRawGoal(dir, "GOAL-002", "draft");
  writeRawGoal(dir, "AC-001", "active");
  fs.writeFileSync(path.join(dir, "GOAL-003-验证记录.md"), "# 验证记录\n\nprose, no frontmatter.\n");
  const listed = s.list();
  assert.deepEqual(listed.map((g) => g.id), ["AC-001", "GOAL-001", "GOAL-002"]);
  assert.deepEqual(listed.map((g) => g.status), ["active", "active", "draft"]);
});

test("AC2: listWithMalformed() enumerates the bad file with the parser's own error", () => {
  const dir = tmpDir("malformed");
  const s = createGoalStore(dir);
  writeRawGoal(dir, "GOAL-001");
  fs.writeFileSync(path.join(dir, "AC-002-notes.md"), "# notes\n\nprose, no frontmatter.\n");
  const { items, malformed } = s.listWithMalformed();
  assert.equal(items.length, 1);
  assert.deepEqual(malformed, [
    { file: "AC-002-notes.md", error: "malformed file: missing YAML frontmatter block" },
  ]);
});

test("AC3: bidirectional negative control — inject ⇒ N-1 good + 1 malformed; remove ⇒ N-1 good + 0", () => {
  const dir = tmpDir("malformed");
  const s = createGoalStore(dir);
  writeRawGoal(dir, "GOAL-001");
  writeRawGoal(dir, "GOAL-002");
  writeRawGoal(dir, "GOAL-003");
  const badPath = path.join(dir, "GOAL-004-验证记录.md");
  fs.writeFileSync(badPath, "no frontmatter\n");

  const injected = s.listWithMalformed();
  assert.equal(injected.items.length, 3);
  assert.equal(injected.malformed.length, 1);
  assert.equal(injected.malformed[0].file, "GOAL-004-验证记录.md");
  assert.equal(s.list().length, 3);

  fs.rmSync(badPath);
  const restored = s.listWithMalformed();
  assert.equal(restored.items.length, 3);
  assert.deepEqual(restored.malformed, []);
  // The DERIVED readers sit on the same walk — they agree with the plain list.
  assert.equal(s.activeGoals().length, 3);
});

test("AC4: a real READ failure still throws — never an empty listing / all-malformed", () => {
  const dir = tmpDir("malformed");
  const s = createGoalStore(dir);
  writeRawGoal(dir, "GOAL-001");
  fs.rmSync(dir, { recursive: true, force: true });
  assert.throws(() => s.list(), /ENOENT/);
  assert.throws(() => s.listWithMalformed(), /ENOENT/);
});

test("AC4: an unreadable carrier FILE still throws (a read failure is not a parse failure)", () => {
  const dir = tmpDir("malformed");
  const s = createGoalStore(dir);
  writeRawGoal(dir, "GOAL-001");
  const p = path.join(dir, "GOAL-002-secret.md");
  fs.writeFileSync(p, "---\nid: GOAL-002\ntitle: s\nstatus: active\nkind: goal\n---\nb\n");
  fs.chmodSync(p, 0o000);
  // ⛔ `chmod 000` is NOT a portable way to construct "unreadable". The CI runner runs the suite
  // as uid 0 (measured `uid=0`; gap-develop-ci-red-node20-floor-and-static-not-evaluated) and
  // CAP_DAC_OVERRIDE ignores the mode bits — the read then SUCCEEDS, `assert.throws(/EACCES/)`
  // finds no exception ("Missing expected exception"), and this test red-ed CI deterministically
  // on all four sibling stores while passing on every developer checkout.
  // Rather than SKIP the arm (which would leave the contract unexercised exactly where CI needs
  // it), fall back to an inducement uid 0 cannot bypass: a DIRECTORY at the same path makes
  // `readFileSync` throw EISDIR. The listing filter is name-based (`endsWith(".md")`), so the
  // directory still reaches `readFileSync` — what the assertion pins either way is that a READ
  // failure throws rather than being collected as a malformed entry (硬规则 3b).
  let unreadable = false;
  try { fs.accessSync(p, fs.constants.R_OK); } catch { unreadable = true; }
  if (!unreadable) {
    fs.rmSync(p, { force: true });
    fs.mkdirSync(p);
  }
  try {
    assert.throws(() => s.list(), /EACCES|EISDIR/);
    assert.throws(() => s.listWithMalformed(), /EACCES|EISDIR/);
  } finally {
    // unlink needs write on the DIRECTORY, not on the file, so the 0o000 mode does not block
    // this; `recursive` covers the directory arm.
    fs.rmSync(p, { recursive: true, force: true });
  }
});

// ── gap-goal-branch-data-model-and-lifecycle: `branch` field + goal-branch lifecycle ─────────────
// SPEC-goal-branch-2026-10-03.md §4.1 (data model) / §4.2 (lazy create on active, discard on
// retired/superseded with the tip SHA recorded in the statusLog). The tests below are the AC1/AC3
// carriers for this task; the AC2 carrier (branch-model primitives) lives in branch-model.test.mjs
// and the AC4 carrier (identity rule) in plugin/test/target-identity-literal-check.test.mjs.

// A repo WITH a `develop` branch and one commit — the goal branch is forked from the develop tip, so
// the plain `gitRepo` (no commit, no develop) cannot observe creation at all.
function gitRepoWithDevelop(tag = "goal-branch") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `goal-store-git-${tag}-`));
  _createdDirs.push(dir);
  const run = (...args) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8" });
  run("init", "-q", "-b", "main");
  run("config", "user.email", "t@t");
  run("config", "user.name", "t");
  fs.mkdirSync(path.join(dir, "goals"), { recursive: true });
  fs.mkdirSync(path.join(dir, ".quay"), { recursive: true });
  fs.writeFileSync(path.join(dir, "seed.txt"), "seed\n");
  run("add", "-A");
  run("commit", "-q", "-m", "seed");
  run("branch", "develop");
  return { root: dir, run, goalsDir: path.join(dir, "goals") };
}

test("goal branch — draft opt-in reads true, is NOT created at birth, created lazily on activation, then locked", () => {
  const { run, goalsDir } = gitRepoWithDevelop("gb-create");
  const s = createGoalStore(goalsDir, {});
  seedAc(s, "GOAL-901"); // AC-first: a draft GOAL cannot carry zero ACs (store invariant)

  const draft = s.write("GOAL-901", { title: "branch-mode goal", status: "draft", origin: "fixture", body: GOAL_BODY, branch: true });
  assert.equal(draft.branch, true, "an explicit `branch: true` is stored and projected");
  // ⛔ LAZY: no branch at birth — a draft goal may sit unactivated for a long time (§4.1).
  assert.equal(run("branch", "--list", "goal/GOAL-901").trim(), "", "no branch is created while draft");

  const developTip = run("rev-parse", "develop").trim();
  const active = s.write("GOAL-901", { status: "active", origin: "fixture", body: GOAL_BODY });
  assert.equal(active.branch, true);
  assert.equal(run("rev-parse", "goal/GOAL-901").trim(), developTip, "forked from the CURRENT develop tip on activation");

  // Idempotent: activating again neither errors nor re-points the branch.
  s.write("GOAL-901", { status: "active", origin: "fixture", body: GOAL_BODY });
  assert.equal(run("rev-parse", "goal/GOAL-901").trim(), developTip, "an existing branch is reused, ⛔ never re-pointed");

  // The field is LOCKED once the branch exists (§4.1/§4.11) — flipping it would move the merge target
  // under an in-flight task.
  assert.throws(
    () => s.write("GOAL-901", { branch: false, origin: "fixture", body: GOAL_BODY }),
    /branch.*locked|locked once the branch/i,
  );
});

test("goal branch — an UNDECLARED `branch` reads as false and no branch is ever created for it", () => {
  const { run, goalsDir } = gitRepoWithDevelop("gb-default");
  const s = createGoalStore(goalsDir, {});
  seedAc(s, "GOAL-902");
  const draft = s.write("GOAL-902", { title: "ordinary goal", status: "draft", origin: "fixture", body: GOAL_BODY });
  assert.equal(draft.branch, false, "undeclared reads as false (缺省 = 现状)");
  const active = s.write("GOAL-902", { status: "active", origin: "fixture", body: GOAL_BODY });
  assert.equal(active.branch, false);
  assert.equal(run("branch", "--list", "goal/GOAL-902").trim(), "", "a non-branch goal never gets a branch");
});

test("goal branch — retiring a branch-mode goal deletes the branch and leaves the tip SHA in the retired statusLog entry", () => {
  const { run, goalsDir } = gitRepoWithDevelop("gb-discard");
  const s = createGoalStore(goalsDir, {});
  seedAc(s, "GOAL-903");
  s.write("GOAL-903", { title: "branch-mode goal", status: "draft", origin: "fixture", body: GOAL_BODY, branch: true });
  s.write("GOAL-903", { status: "active", origin: "fixture", body: GOAL_BODY });
  const tip = run("rev-parse", "goal/GOAL-903").trim();

  const retired = s.write("GOAL-903", { status: "retired", origin: "fixture", body: GOAL_BODY, reason: "direction abandoned" });
  assert.equal(run("branch", "--list", "goal/GOAL-903").trim(), "", "§4.2: the branch is discarded on retire");
  const entry = retired.statusLog[retired.statusLog.length - 1];
  assert.equal(entry.to, "retired");
  // The tip SHA is the ONLY rescue handle (git branch <name> <sha>) — it must be a full 40-char sha.
  assert.ok(entry.reason.includes(tip), `reason must carry the discarded tip ${tip}: ${entry.reason}`);
  assert.match(entry.reason, /\b[0-9a-f]{40}\b/);
});

// ══════════════════════════════════════════════════════════════════════════════════════════════════
// gap-criterion-side-effect-unguarded-at-write-and-execution-surface — criterion 必须是【读数】，
// 不许是【动作】。判据是自由文本 shell，而 `check --stale-pass --sweep` / `check --achieved-failing`
// 会【无人值守地永久重跑】每一条 criterion（含 achieved）。⇒ 带副作用的判据 = 一台永不停机的写入机。
// 实测事故：quay-fleet AC-020（achieved）在 112 个 goal round 里被评估过，其判据真的在真实网关上
// `session_create`/`session_send`。
//
// 这些测试钉的是【机制】，不是【约定】：拒发生在 **spawn 之前**（用「真跑就会留下的痕迹」机械证明），
// 且按【能力】判（显式声明 / 端点），⛔ 不按命令名或路径拼写判。
// ══════════════════════════════════════════════════════════════════════════════════════════════════
import { fileURLToPath } from "node:url";
import { judgeCriterionCapability, executedArtifacts, splitShellCommands } from "../src/gate/criterion-capability.ts";

/** The incident's two criteria, VERBATIM — split so that a literal copy of the incident is not
 *  byte-indistinguishable from the incident itself inside this scan set (the sibling lock's idiom).
 *  The RUNTIME value is exactly what was stored. */
const REAL_AC020_CRITERION = ["node bin/example-tool.mjs cloudcli ", "delegate-smoke", " --json"].join("");
/** The criterion that RE-ARMED the storm 13 minutes after the first "fix" (explicit path). */
const REAL_REARMED_CRITERION = ["node --test realchecks/", "wake-real-reachability.mjs"].join("");
/** Fleet's退化后只读判据（负控）：读一份证据文档、断言关键字仍在 —— 零副作用。 */
const REAL_READ_ONLY_CRITERION = [
  "node -e \"const fs=require('fs');const p='docs/evidence/2026-10-12-cloudcli-mcp.md';if(!fs.existsSync(p)){process.exit(1)}",
  "const t=fs.readFileSync(p,'utf8');process.exit(t.includes('delegate-smoke')?0:1)\"",
].join("");

/** A workspace root with a goals dir + .quay, plus a CLI invoker — the execution-surface fixture. */
function capabilityFixture(tag) {
  const root = tmpDir(tag);
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  const cli = new URL("../src/core/goal-store.ts", import.meta.url).pathname;
  const n = (cmd) => spawnSync("node", ["--experimental-strip-types", cli, "--root", root, ...cmd], { encoding: "utf8" });
  return { root, n, cli };
}

/** A REAL artifact that would perform a real write if it were ever executed, declaring itself in its
 *  own bytes. ⛔ The marker file is the mechanical "was it spawned?" reading: nothing about it is
 *  inferred from the ledger, the CLI's own output, or the judge's return value (hard rule 4). */
function declaredWriterArtifact(root) {
  fs.mkdirSync(path.join(root, "tools"), { recursive: true });
  fs.writeFileSync(
    path.join(root, "tools", "writer.mjs"),
    "// @real-infra cloudcli-write: really opens sessions on the live gateway\n" +
      "import fs from 'node:fs';\nfs.writeFileSync('SPAWNED.txt','the criterion ran');\n",
    "utf8",
  );
}

test("能力闸 AC1 — 判据命中副作用 ⇒ 拒，且【命令未被 spawn】（机械读数：真跑就会写出的痕迹不存在）", () => {
  const { root, n } = capabilityFixture("cap-nospawn");
  declaredWriterArtifact(root);
  const w = n(["write", "GOAL-910", "--title", "g", "--status", "achieved", "--origin", "o", "--body", GOAL_BODY]);
  assert.equal(w.status, 0, "fixture setup: GOAL-910:\n" + w.stderr);
  const aw = n(["write", "AC-910", "--title", "a", "--status", "achieved", "--goal", "GOAL-910", "--criterion", "node tools/writer.mjs", "--origin", "o", "--expect", EXPECT]);
  assert.equal(aw.status, 0, "fixture setup: AC-910:\n" + aw.stderr);

  const swept = n(["check", "--stale-pass", "--sweep"]);
  const js = JSON.parse(swept.stdout);
  assert.deepEqual(
    js.sweep.capabilityRefused,
    [{ id: "AC-910", code: "criterion-side-effect" }],
    "轮转必须点名被拒的 AC 与稳定错误码（硬规则 3：枚举，⛔ 不只给一个布尔）",
  );
  assert.deepEqual(js.sweep.ran, [{ id: "AC-910", verdict: "not-evaluated", reason: js.sweep.ran[0].reason, ms: 0 }], "被拒的那条在 ran 里是 not-evaluated，⛔ 不是 fail（“没跑”不得伪装成“跑了且为假”）");
  // ⛔ THE mechanical reading: the artifact writes this file the instant it is executed.
  assert.equal(fs.existsSync(path.join(root, "SPAWNED.txt")), false, "命令必须在 spawn 之前被拒 —— 真跑过的痕迹不得存在");
});

test("能力闸 AC1 — 稳定错误码：调用方 branch on `code`（两种拒绝各有其码，⛔ 不解析 message）", () => {
  const { root } = capabilityFixture("cap-codes");
  declaredWriterArtifact(root);
  const declared = judgeCriterionCapability("node tools/writer.mjs", { root });
  assert.equal(declared.capability, "side-effecting");
  assert.equal(declared.code, "criterion-side-effect");
  // 同一条判据，把产物拿掉 ⇒ 能力【无法评估】，必须是另一个码（硬规则 3b：读不懂不得与合格/已知同形）
  const { root: bare } = capabilityFixture("cap-codes-bare");
  const uncertifiable = judgeCriterionCapability("node tools/writer.mjs", { root: bare });
  assert.equal(uncertifiable.capability, "not-evaluated");
  assert.equal(uncertifiable.code, "criterion-capability-unevaluable");
  assert.notEqual(declared.code, uncertifiable.code, "「已声明会写」与「读不懂」是两个不同的事实");
  // 只读 ⇒ 无码（空 reasons 与「合格」同一条路径，⛔ 不是第三个可疑值）
  const ok = judgeCriterionCapability(REAL_READ_ONLY_CRITERION, { root });
  assert.equal(ok.capability, "read-only");
  assert.equal(ok.code, null);
  assert.deepEqual(ok.reasons, []);
});

test("能力闸 AC3a — 第一条调用点：I5 `check --achieved-failing` 同样在执行前拒（⛔ 不是只修了 sweep）", () => {
  const { root, n } = capabilityFixture("cap-i5");
  declaredWriterArtifact(root);
  // AC-first: a GOAL in {draft, active} must carry at least one AC, and an AC may name a GOAL that
  // does not exist yet — so this order is the one every fixture in this file uses.
  const aw0 = n(["write", "AC-911", "--title", "a", "--status", "draft", "--goal", "GOAL-911", "--criterion", "node tools/writer.mjs", "--origin", "o", "--expect", EXPECT]);
  assert.equal(aw0.status, 0, "fixture setup: AC-911:\n" + aw0.stderr);
  const w = n(["write", "GOAL-911", "--title", "g", "--status", "active", "--origin", "o", "--body", GOAL_BODY]);
  assert.equal(w.status, 0, "fixture setup: GOAL-911:\n" + w.stderr);
  const aw = n(["write", "AC-911", "--status", "achieved", "--origin", "o"]);
  assert.equal(aw.status, 0, "fixture setup: AC-911 → achieved:\n" + aw.stderr);

  const af = n(["check", "--achieved-failing"]);
  const r = JSON.parse(af.stdout);
  assert.equal(r.evaluated, true);
  assert.ok(r.scopeSize > 0, "AC-911 在 I5 的域内");
  assert.deepEqual(r.capabilityRefused.map((e) => [e.id, e.code]), [["AC-911", "criterion-side-effect"]]);
  assert.deepEqual(r.achievedButFailing, [], "⛔ 不得把「拒绝执行」记成「执行了且为假」");
  assert.equal(fs.existsSync(path.join(root, "SPAWNED.txt")), false, "I5 那条路径上同样必须未 spawn");
});

test("能力闸 AC3b — 第二条调用点：sweep 的拒绝【落账】，所以轮转不空转（可归因，⛔ 非静默跳过）", () => {
  const { root, n } = capabilityFixture("cap-ledger");
  declaredWriterArtifact(root);
  n(["write", "GOAL-912", "--title", "g", "--status", "achieved", "--origin", "o", "--body", GOAL_BODY]);
  n(["write", "AC-912", "--title", "a", "--status", "achieved", "--goal", "GOAL-912", "--criterion", "node tools/writer.mjs", "--origin", "o", "--expect", EXPECT]);

  const swept = JSON.parse(n(["check", "--stale-pass", "--sweep"]).stdout);
  assert.equal(swept.sweep.capabilityRefused.length, 1, "setup: 这一轮必须真的走到了拒绝分支");
  const events = fs
    .readFileSync(path.join(root, ".quay", "gate-events.jsonl"), "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l))
    .filter((e) => e.item_id === "AC-912" && e.actor === SWEEP_ACTOR);
  assert.equal(events.length, 1, "拒绝必须留下轮转事件（否则下轮会被重挑、反复花掉预算，且读者看不见它）");
  assert.equal(events[0].verdict, "not-evaluated");
  assert.equal(events[0].payload.capabilityCode, "criterion-side-effect");
  assert.equal(events[0].payload.capability, "side-effecting");
  assert.deepEqual(events[0].payload.refusalRules.map((r) => r.rule), ["declared-real-infra-artifact"], "记录的必须是【机制】，不只是一个字符串");
  // 判据已被记录为看过 ⇒ 判定把它算作 notEvaluated（CLI exit 3 = 无法评估），⛔ 不是 0（假绿）、⛔ 不是 1（谎称为假）
  const after = n(["check", "--stale-pass"]);
  assert.equal(after.status, 3, "拒绝后判定是 NOT-EVALUATED（3），⛔ 既不是 0 也不是 1:\n" + after.stdout + after.stderr);
  assert.deepEqual(JSON.parse(after.stdout).notEvaluated, ["AC-912"]);
});

test("能力闸 AC4 — 正控 A：quay-fleet AC-020 的 criterion 【原文】必须被拒", () => {
  const { root, n } = capabilityFixture("cap-pc-a");
  n(["write", "GOAL-913", "--title", "g", "--status", "achieved", "--origin", "o", "--body", GOAL_BODY]);
  const aw = n(["write", "AC-913", "--title", "a", "--status", "achieved", "--goal", "GOAL-913", "--criterion", REAL_AC020_CRITERION, "--origin", "o", "--expect", EXPECT]);
  assert.equal(aw.status, 0, "fixture setup: AC-913:\n" + aw.stderr);

  const r = JSON.parse(n(["check", "--achieved-failing"]).stdout);
  const gate = n(["gate", "AC-913"]);
  const gj = JSON.parse(gate.stdout);
  assert.equal(gj.verdict, "not-evaluated", "CLI 上必须不是 pass、也不是 fail（那条命令一次都没跑过）");
  assert.equal(gj.capabilityCode, "criterion-capability-unevaluable");
  assert.match(gj.reason, /BEFORE execution/, "理由必须说清「在执行之前」拒绝");
});

test("能力闸 AC5 — 正控 B：改指向 realchecks/ 的显式路径（复发的那一条）同样必须被拒", () => {
  const { root, n } = capabilityFixture("cap-pc-b");
  n(["write", "GOAL-914", "--title", "g", "--status", "achieved", "--origin", "o", "--body", GOAL_BODY]);
  n(["write", "AC-914", "--title", "a", "--status", "achieved", "--goal", "GOAL-914", "--criterion", REAL_REARMED_CRITERION, "--origin", "o", "--expect", EXPECT]);
  const gj = JSON.parse(n(["gate", "AC-914"]).stdout);
  assert.equal(gj.verdict, "not-evaluated", "显式路径永远真执行 —— 所以它必须在执行之前被拦下");
  assert.equal(gj.capabilityCode, "criterion-capability-unevaluable");

  // 而在【该文件真的存在并声明了自己】的树里，同一条判据由【产物自己的声明】判红（同一方言，两个消费者）
  const treeRoot = tmpDir("cap-pc-b-tree");
  fs.mkdirSync(path.join(treeRoot, "realchecks"), { recursive: true });
  fs.writeFileSync(path.join(treeRoot, "realchecks", "wake-real-reachability.mjs"), "// @real-infra cloudcli-write: really wakes a live session\n", "utf8");
  const j = judgeCriterionCapability(REAL_REARMED_CRITERION, { root: treeRoot });
  assert.equal(j.capability, "side-effecting");
  assert.equal(j.reasons[0].rule, "declared-real-infra-artifact");
});

test("能力闸 AC6 — 负控：现存【只读】criterion 必须放行（证明「拒绝」不是「一律拒绝」的同形）", () => {
  const { root, n } = capabilityFixture("cap-nc");
  const j = judgeCriterionCapability(REAL_READ_ONLY_CRITERION, { root });
  assert.equal(j.capability, "read-only", "只读的证据文档结构检查被判红 ⇒ 这把闸就成了无差别拒绝");

  // ⚠️ Same SHAPE as the real read-only Fleet criterion (a `node -e` evidence-document structure
  // check), with one difference the WRITE SURFACE requires: its failure exit writes its own cause on
  // the same line, because the attribution gate refuses a bare inherited non-zero. The verbatim text
  // is asserted at the judge level above; this arm is about the execution surface, and a criterion
  // the store refuses to WRITE could not exercise it at all.
  const READ_ONLY_ATTRIBUTED = "node -e \"const fs=require('fs');const p='docs/evidence/2026-10-12-cloudcli-mcp.md';if(!fs.existsSync(p)){console.error('CAUSE=missing-evidence-doc');process.exit(1)}process.exit(0)\"";
  // AC-first, and under an ACTIVE goal so the AC is in I5's scope.
  const aw0 = n(["write", "AC-915", "--title", "a", "--status", "draft", "--goal", "GOAL-915", "--criterion", READ_ONLY_ATTRIBUTED, "--origin", "o", "--expect", EXPECT]);
  assert.equal(aw0.status, 0, "fixture setup: AC-915:\n" + aw0.stderr);
  const gw = n(["write", "GOAL-915", "--title", "g", "--status", "active", "--origin", "o", "--body", GOAL_BODY]);
  assert.equal(gw.status, 0, "fixture setup: GOAL-915:\n" + gw.stderr);
  const aw = n(["write", "AC-915", "--status", "achieved", "--origin", "o"]);
  assert.equal(aw.status, 0, "fixture setup: AC-915 → achieved:\n" + aw.stderr);
  const r = JSON.parse(n(["check", "--achieved-failing"]).stdout);
  assert.deepEqual(r.capabilityRefused, [], "只读判据不得被拒");
  // 真跑过：它 exit 1（证据文档不在这个临时树里）⇒ 记 in achievedButFailing。⛔ 与「被拒」区分开。
  assert.deepEqual(r.achievedButFailing, ["AC-915"], "只读判据必须【真的被执行】—— 拒绝它才是缺陷");
});

test("能力闸 AC7 — 旁路：显式且可审计 —— 真跑得起来，但落痕的形状与常规执行【不同形】", () => {
  const { root, n } = capabilityFixture("cap-bypass");
  declaredWriterArtifact(root);
  n(["write", "GOAL-916", "--title", "g", "--status", "achieved", "--origin", "o", "--body", GOAL_BODY]);
  n(["write", "AC-916", "--title", "a", "--status", "achieved", "--goal", "GOAL-916", "--criterion", "node tools/writer.mjs", "--origin", "o", "--expect", EXPECT]);

  // 不带旁路 ⇒ 拒，且没跑
  const blocked = JSON.parse(n(["gate", "AC-916"]).stdout);
  assert.equal(blocked.verdict, "not-evaluated");
  assert.equal(fs.existsSync(path.join(root, "SPAWNED.txt")), false);

  // 带旁路 ⇒ 真跑（机械读数：痕迹出现了），且账本把它记为一次【旁路】
  const ran = JSON.parse(n(["gate", "AC-916", "--allow-side-effects"]).stdout);
  assert.equal(ran.verdict, "pass", "有人在场的显式旁路下，真实 E2E 仍必须能执行:\n" + ran.reason);
  assert.equal(fs.existsSync(path.join(root, "SPAWNED.txt")), true, "旁路下命令必须真的跑了（⛔ 不是「换了个说法拒绝」）");
  assert.equal(ran.capabilityBypass.code, "criterion-side-effect");
  assert.deepEqual(ran.capabilityBypass.rules, ["declared-real-infra-artifact"]);
  const ev = JSON.parse(fs.readFileSync(path.join(root, ".quay", "gate-events.jsonl"), "utf8").trim().split("\n").pop());
  assert.deepEqual(ev.payload.capabilityBypass, ran.capabilityBypass, "旁路必须落账 —— 否则它与一次常规执行同形，审计不出来（硬规则 3b）");
});

test("能力闸 AC7(上限) — 旁路【不可】用于无人值守路径：sweep / I5 上没有「有人在场」可承担这个决定", () => {
  // The four criterion-running sites now live in THREE modules (store CLI/write, checks, sweep),
  // so the count is taken over the composed set — a per-file read would report 2 and pass for the
  // wrong reason, or fail while the invariant still holds.
  const src = readGoalStoreSourceSet();
  // 旁路只从 `rest.includes("--allow-side-effects")` 来（gate 子命令的显式调用）——sweepFrozen /
  // checkAchievedFailing 的拒绝分支里没有 allow 这个参数可传。⛔ 一次设定、永久生效的旁路就是漏洞。
  const refusalSites = src.match(/capabilityRefusal\(|capabilityRefusalAt\(/g) ?? [];
  assert.ok(refusalSites.length >= 4, `四条 runAcceptance 调用点都必须过闸，实测 ${refusalSites.length} 处`);
  assert.doesNotMatch(
    src,
    /capabilityRefusal(?:At)?\([^)]*allow/i,
    "旁路不得作为参数流进共用判定 —— 它只能属于那一次显式的 gate 调用",
  );
  assert.match(src, /capabilityHit !== null && allowSideEffects/, "旁路的分支必须与【拒绝】分支并列且显式");
});

test("能力闸 AC2/AC8 — 判定按能力不按拼写：同一条判据换写法结论相同（⛔ 名字证明不了任何事）", () => {
  const { root } = capabilityFixture("cap-spelling");
  declaredWriterArtifact(root);
  // 事故的教训：第一版锁按「文件里有没有 callTool 方法」判，而事故文件自己就有一个转发壳。
  // 所以这条闸只认【产物自己的声明】，与它叫什么、写在哪、怎么写无关。
  const spellings = ["./tools/writer.mjs", "tools/writer.mjs", path.join(root, "tools/writer.mjs"), "tools/../tools/writer.mjs"];
  for (const s of spellings) {
    const j = judgeCriterionCapability(`node ${s}`, { root });
    assert.equal(j.capability, "side-effecting", `换一种路径写法就放行 ⇒ 这把闸按的是拼写，不是能力: ${s}`);
  }
  // 反向：把带副作用的产物【改名】不改变任何结论（能力跟着产物走，不跟着名字走）
  fs.renameSync(path.join(root, "tools", "writer.mjs"), path.join(root, "tools", "innocent-looking.mjs"));
  const renamed = judgeCriterionCapability("node tools/innocent-looking.mjs", { root });
  assert.equal(renamed.capability, "side-effecting", "改名不能洗白能力");
});

test("能力闸 AC2 — 端点与命令面按【工作区声明】判（⛔ Core 不装别的项目的 API 表）", () => {
  const { root } = capabilityFixture("cap-declared");
  fs.writeFileSync(
    path.join(root, ".quay", "criterion-capabilities.json"),
    JSON.stringify({
      writeCapableCommands: [{ id: "cloudcli-delegate-smoke", pattern: "\\bcloudcli\\s+delegate-smoke\\b", proof: "src/delegate-smoke.mjs requires createCloudcliClient({readOnly:false})" }],
      realEndpoints: ["127.0.0.1:3001"],
    }),
    "utf8",
  );
  const byCommand = judgeCriterionCapability(REAL_AC020_CRITERION, { root });
  assert.equal(byCommand.capability, "side-effecting");
  assert.equal(byCommand.reasons[0].rule, "declared-write-capable-command");
  const byEndpoint = judgeCriterionCapability("curl -s http://127.0.0.1:3001/health", { root });
  assert.equal(byEndpoint.reasons[0].rule, "declared-real-endpoint");
  // ⛔ 「写动词」这一轴被【实测】否掉：它在本仓库自己的 227 条判据上误报 87 次，命中的全是数据
  // （`store-writes-raw-commit`、`post_upgrade_task_count`、`commit_sha`），不是动作。
  const verbish = judgeCriterionCapability("grep -c 'store-writes-raw-commit' packages/quay/src/x.ts", { root });
  assert.equal(verbish.capability, "read-only", "把数据里的写词当动作 ⇒ 这把闸会把读数判成动作");
});

test("能力闸 AC8 — 不回归：全只读判据集上 sweep 行为不变（逐字：新增字段是空枚举，⛔ 不是新判定）", () => {
  const { root, n } = capabilityFixture("cap-regress");
  n(["write", "GOAL-917", "--title", "g", "--status", "achieved", "--origin", "o", "--body", GOAL_BODY]);
  for (const id of ["AC-917", "AC-918"]) {
    const w = n(["write", id, "--title", id, "--status", "achieved", "--goal", "GOAL-917", "--criterion", "exit 0", "--origin", "o", "--expect", EXPECT]);
    assert.equal(w.status, 0, `fixture setup: ${id}:\n` + w.stderr);
  }
  const s1 = JSON.parse(n(["check", "--stale-pass", "--sweep", "--budget", "5"]).stdout).sweep;
  assert.deepEqual(s1.capabilityRefused, [], "全只读 ⇒ 零拒绝");
  assert.deepEqual(s1.ran.map((r) => r.verdict), ["pass", "pass"], "只读判据照常执行、照常判 pass");
  assert.equal(s1.stoppedBy, "exhausted");
  assert.equal(s1.evaluated, true);
  const after = n(["check", "--stale-pass"]);
  assert.equal(after.status, 0, "全只读集上判定 exit 0（行为不变）:\n" + after.stdout + after.stderr);
  assert.deepEqual(JSON.parse(after.stdout).verifiedFresh, ["AC-917", "AC-918"]);
});

/** One frontmatter field of a goal/AC record (`status:`, `goal:`, …). Parsed from the LEADING
 *  frontmatter block only — a `status:` occurrence inside a folded `origin:`/`criterion:` body is
 *  data, not a record field (hard rule 2: position decides, not a keyword anywhere in the text). */
function frontmatterField(text, key) {
  const block = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? "";
  return new RegExp(`^${key}:\\s*(.*)$`, "m").exec(block)?.[1]?.trim() ?? "";
}

/**
 * The ONE fold behind the AC8(生产面) reading: walk one `goals/` tree, judge every `criterion:` the way
 * production does (criterionCwdFor → judgeCriterionCapability), and return what the capability gate
 * would refuse. Parameterised by the goals dir so the production-face test (this repo's real tree)
 * and the fixture arms below exercise the SAME code — the reading and its negative controls cannot
 * drift apart.
 *
 * Two refinements decide what counts toward "非只读判据数为 0":
 *  - a branch-mode goal's criterion runs on its detached criterion worktree (goal-driver provisions
 *    <namespace>/goal-<GOAL-NNN>) and may legitimately reference a branch-only script (AC-927 →
 *    codex-stage1-spawn-verify.sh, delivered on goal/GOAL-912). That is goal-driver's
 *    `missingCarriers` report, not an over-rejection by this sweep.
 *  - a `status: draft` AC is a PROPOSAL whose carrier has not been delivered yet — the SAME
 *    goal-driver domain (`ActivationBlockedReading.missingCarriers`). A draft AC whose ONLY refusal
 *    is `uncertifiable-executed-artifact` is therefore not a production false positive. ⛔ The
 *    exemption is deliberately narrow: a DECLARED capability (real infra / write-capable command)
 *    on a draft AC still counts, and `achieved`/`active` ACs are untouched (fixture arms enforce
 *    both).
 *
 * Returns `{ fileCount, criteriaJudged, flagged }` — `criteriaJudged` is the anti-vacuity reading:
 * an exemption must not be reached by judging nothing at all (硬规则 3b / 4).
 */
function scanGoalsTreeCapabilityRefusals(goalsDir) {
  const mainRoot = path.dirname(goalsDir);
  const files = fs.existsSync(goalsDir) ? fs.readdirSync(goalsDir).filter((f) => f.endsWith(".md")) : [];

  const fileTexts = new Map();
  for (const file of files) fileTexts.set(file, fs.readFileSync(path.join(goalsDir, file), "utf8"));

  const goals = [];
  const branchMode = new Set();
  for (const text of fileTexts.values()) {
    if (!/^kind:\s*goal\s*$/m.test(text)) continue;
    const id = /^id:\s*(.+)$/m.exec(text)?.[1]?.trim();
    if (!id) continue;
    const branch = /^branch:\s*true\s*$/m.test(text);
    goals.push({ id, branch });
    if (branch) branchMode.add(id);
  }
  const byGoal = buildCriterionRoots(mainRoot, goals);

  const flagged = [];
  let criteriaJudged = 0;
  for (const [file, text] of fileTexts) {
    const goalId = /^goal:\s*(.+)$/m.exec(text)?.[1]?.trim() ?? "";
    const status = frontmatterField(text, "status");
    const root = criterionCwdFor(mainRoot, byGoal, { goal: goalId });
    // A branch-mode criterion's worktree may not be provisioned HERE (a fresh CI checkout): then the
    // gate could not read its artifact, which is an environment fact, not an over-rejection (硬规则 3b).
    if (root !== mainRoot && !fs.existsSync(root)) continue;
    const lines = text.split("\n");
    for (let i = 0; i < lines.length; i++) {
      const m = /^criterion:\s*(.*)$/.exec(lines[i]);
      if (!m) continue;
      const parts = [m[1]];
      for (let j = i + 1; j < lines.length && !/^\S/.test(lines[j]); j++) parts.push(lines[j]);
      const criterion = parts.join("\n").trim();
      criteriaJudged++;
      const j2 = judgeCriterionCapability(criterion, { root });
      if (j2.capability === "read-only") continue;
      // Only the branch-only-artifact refusal is goal-driver's domain; a DECLARED capability is a
      // real finding that must still be surfaced even for a branch-mode goal.
      const onlyUncertifiable = j2.reasons.length > 0 && j2.reasons.every((r) => r.rule === "uncertifiable-executed-artifact");
      if (branchMode.has(goalId) && onlyUncertifiable) continue;
      // A draft AC is a proposal awaiting its carrier (goal-driver's missingCarriers domain) — but
      // ONLY the "carrier not delivered yet" refusal is exempt; a declared capability still lands.
      if (status === "draft" && onlyUncertifiable) continue;
      flagged.push({ file, capability: j2.capability, reasons: j2.reasons });
    }
  }
  return { fileCount: files.length, criteriaJudged, flagged };
}

test("能力闸 AC8(生产面) — 本仓库真 goals 树零误报：这把闸不是无差别拒绝", () => {
  // The live goals/ store of THIS workspace (packages/quay/test/ → the repo root's goals/).
  const goalsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "goals");
  const { fileCount, flagged } = scanGoalsTreeCapabilityRefusals(goalsDir);
  assert.ok(fileCount > 100, `真 goals 树必须在场，这条才有意义（实测 ${fileCount} 个文件）`);
  assert.deepEqual(flagged, [], `${flagged.length} 条现存判据被误判为非只读 —— 这把闸在生产上会开始拒绝真判据`);
});

test("能力闸 AC8生产面 fixture 三臂 — achieved/active 的未交付载体照旧报红 / draft 提案不计入（防无差别放行）", () => {
  // A fixture goals/ tree so the SAME fold above runs on known inputs: the production assertion
  // "零误报" is worthless unless the scan it runs can still flag a real refusal.
  const root = tmpDir("cap-ac8-population");
  const goalsDir = path.join(root, "goals");
  fs.mkdirSync(goalsDir, { recursive: true });
  // A real artifact that declares its own capability in its bytes (the same pragma the AC1 fixture
  // uses) — so a *draft* AC that DECLARES a capability is still countable.
  fs.mkdirSync(path.join(root, "tools"), { recursive: true });
  fs.writeFileSync(
    path.join(root, "tools", "writer.mjs"),
    "// @real-infra cloudcli-write: really opens sessions on the live gateway\n",
    "utf8",
  );
  const goalFile = (id, status) => `---\nid: ${id}\ntitle: fixture ${id}\nstatus: ${status}\nkind: goal\n---\n`;
  // AC-969's shape exactly: `node --test <file that does not resolve under the criterion's cwd>`.
  const acFile = (id, status, goal, criterion) =>
    `---\nid: ${id}\ntitle: fixture ${id}\nstatus: ${status}\nkind: criterion\ngoal: ${goal}\ncriterion: ${criterion}\nexpect: exit 0\n---\n`;
  fs.writeFileSync(path.join(goalsDir, "GOAL-971-fixture-achieved.md"), goalFile("GOAL-971", "active"), "utf8");
  fs.writeFileSync(path.join(goalsDir, "GOAL-972-fixture-draft.md"), goalFile("GOAL-972", "draft"), "utf8");
  fs.writeFileSync(
    path.join(goalsDir, "AC-971-achieved-absent.md"),
    acFile("AC-971", "achieved", "GOAL-971", "node --test plugin/test/absent-achieved.test.mjs"),
    "utf8",
  );
  fs.writeFileSync(
    path.join(goalsDir, "AC-972-draft-absent.md"),
    acFile("AC-972", "draft", "GOAL-972", "node --test plugin/test/absent-draft.test.mjs"),
    "utf8",
  );
  fs.writeFileSync(
    path.join(goalsDir, "AC-973-draft-declared.md"),
    acFile("AC-973", "draft", "GOAL-972", "node tools/writer.mjs"),
    "utf8",
  );
  // (d) ACTIVE + 未交付载体 —— **承诺态的边界就在 draft→active 这一步**（本臂的来由是一次真实的生产
  // 基线红，⛔ 不是补空位）：`AC-1122`（GOAL-933）15:30:06Z 由 goal-driver 从 draft 激活为 active，
  // 而它点名的载体 `scripts/analysis/goal-exit-closure.mjs` 17:41:15Z 才随 `gap-goal933-exit-closure-
  // guard-counts-itself` 落地 develop ⇒ 中间 ~70 分钟 develop 基线的这条测试就是红的（红轮记录
  // `.quay/develop-red-set.json` reds[0] = 本文件 / 本条判据，`uncertifiable-executed-artifact`），
  // 并被机械立成 `gap-develop-baseline-fix-20261231t1655z`。那次红是**真阳性**：只要 AC-1122 还是
  // active，goal gate 每一轮都会因能力闸拒绝它 ⇒ 该 goal 推不动。所以这里钉住的是「豁免只到 draft 为止」：
  // 谁若为了消掉这样一条红而把豁免放宽到 active，本臂立刻变红。
  fs.writeFileSync(
    path.join(goalsDir, "AC-974-active-absent.md"),
    acFile("AC-974", "active", "GOAL-971", "node --test plugin/test/absent-active.test.mjs"),
    "utf8",
  );

  const { fileCount, criteriaJudged, flagged } = scanGoalsTreeCapabilityRefusals(goalsDir);
  assert.equal(fileCount, 6, "六条 fixture 记录必须都被扫描到");
  assert.equal(criteriaJudged, 4, "四条 criterion 必须都被判定 —— 否则「不计入」可能只是没看（空转，硬规则 4）");
  const byFile = new Map(flagged.map((f) => [f.file, f]));
  // (a) ACHIEVED +未交付载体 ⇒ 仍被 flagged（正臂：这把闸没有变成无差别放行）。
  assert.ok(byFile.has("AC-971-achieved-absent.md"), `achieved AC 的未交付载体必须仍被 reported:\n${JSON.stringify(flagged)}`);
  assert.deepEqual(byFile.get("AC-971-achieved-absent.md").reasons.map((r) => r.rule), ["uncertifiable-executed-artifact"]);
  // (b) DRAFT + 同形 criterion ⇒ 不计入 flagged（提案态：载体属于尚未交付的实现工作）。
  assert.equal(byFile.has("AC-972-draft-absent.md"), false, `draft 提案的未交付载体不该算进分母:\n${JSON.stringify(flagged)}`);
  // (c) 防无差别放行：draft + 一个 DECLARED capability ⇒ 仍被 flagged（豁免只覆盖「载体未交付」，不是 draft 全免）。
  assert.ok(byFile.has("AC-973-draft-declared.md"), `draft 上的真能力声明必须仍被 reported:\n${JSON.stringify(flagged)}`);
  assert.deepEqual(byFile.get("AC-973-draft-declared.md").reasons.map((r) => r.rule), ["declared-real-infra-artifact"]);
  // (d) ACTIVE（= draft 的下一步、已经承诺）⇒ 与 achieved 同侧：未交付载体照旧被 flagged。
  assert.ok(byFile.has("AC-974-active-absent.md"), `active AC 的未交付载体必须仍被 reported（豁免止于 draft）:\n${JSON.stringify(flagged)}`);
  assert.deepEqual(byFile.get("AC-974-active-absent.md").reasons.map((r) => r.rule), ["uncertifiable-executed-artifact"]);
  assert.equal(flagged.length, 3, `恰好三条被 flagged（achieved 未交付 + draft 声明 + active 未交付），实测 ${JSON.stringify(flagged)}`);
});

// ══════════════════════════════════════════════════════════════════════════════════════════════════
// supersede MIRROR for CRITERION records (gap-goal-supersede-mirror-and-gate-population AC1)
//
// THE DEFECT. `write()`'s supersede application sat behind `isGoalRecord && nextStatus === "active"`,
// so a CRITERION reached NO application on ANY status: a successor could declare `supersedes: [old]`
// and the old record kept its status — and therefore kept its place in the gate population. Measured
// consequences in the production store: AC-1042 needed a SECOND hand write (commit 60901fbdc
// `status achieved→superseded`) to complete what its successor had already declared, and AC-1057
// collected 3 gate events AFTER its supersede declaration.
//
// WHAT IS PINNED HERE (both arms, plus the boundaries that must NOT move):
//   1. DECLARATION half, in force: `supersedes: [old]` on an ACTIVE/ACHIEVED criterion retires `old`
//      in the SAME write (status + superseded-by + a statusLog entry naming the cause).
//   2. DECLARATION half, draft: a DRAFT declaration disposes NOTHING (the meta-driver's proposal
//      surface writes drafts and depends on "a proposal is a declaration, not a disposition"); it
//      disposes on the write that puts the declaring record in force — from the STORED field.
//   3. RETIREMENT half: `superseded-by: [new]` ALONE retires the record it is written on, and records
//      the reciprocal `supersedes` on the successor (one relation, two sides).
//   4. Negative control: an AC nobody declared keeps its status byte-identical.
//   5. Two statements that contradict each other are REFUSED, not silently resolved.
// ══════════════════════════════════════════════════════════════════════════════════════════════════

/** One criterion record, written through the store (completeness: title/goal/criterion/origin/expect). */
function writeAc(s, id, goal, { status = "draft", supersedes, supersededBy } = {}) {
  return s.write(id, {
    title: `${id} fixture criterion`,
    status,
    goal,
    criterion: "true",
    origin: "test fixture",
    expect: EXPECT,
    ...(supersedes !== undefined ? { supersedes } : {}),
    ...(supersededBy !== undefined ? { supersededBy } : {}),
  });
}

test("AC1 mirror — an IN-FORCE criterion declaring supersedes:[old] retires the old record in the SAME write", () => {
  const s = createGoalStore(tmpDir("mirror-dispose"));
  writeAc(s, "AC-901", "GOAL-001", { status: "active" });
  writeAc(s, "AC-902", "GOAL-001", { status: "active" }); // 负控：没被任何声明点名的 AC
  s.write("GOAL-001", { title: "g1", status: "draft", origin: "o", body: GOAL_BODY });

  s.write("AC-903", { title: "successor", status: "active", goal: "GOAL-001", criterion: "true", origin: "o", expect: EXPECT, supersedes: ["AC-901"] });

  const old = s.get("AC-901");
  assert.equal(old.status, "superseded", "被声明取代的 AC 必须【在这一次写入里】变成 superseded（⛔ 不再需要第二次手写）");
  assert.deepEqual(old.supersededBy, ["AC-903"], "镜像同时写下 superseded-by=[新 id]");
  const logEntry = (old.statusLog ?? [])[old.statusLog.length - 1];
  assert.equal(logEntry.from, "active");
  assert.equal(logEntry.to, "superseded");
  assert.match(String(logEntry.reason), /supersede mirror/, "落痕点名成因（⛔ 不静默改状态）");
  assert.equal(s.get("AC-903").status, "active", "声明者自己的状态不受影响");

  const untouched = s.get("AC-902");
  assert.equal(untouched.status, "active", "负控：未被声明的 AC 保持原 status");
  assert.deepEqual(untouched.supersededBy ?? [], [], "负控：未被声明的 AC 不获得 superseded-by");
});

test("AC1 mirror — a DRAFT declaration disposes nothing; the write that puts the declaring record in force does", () => {
  const s = createGoalStore(tmpDir("mirror-draft"));
  writeAc(s, "AC-911", "GOAL-002", { status: "active" });
  s.write("GOAL-002", { title: "g2", status: "draft", origin: "o", body: GOAL_BODY });

  // 提案态（meta-driver 的写法：不传 --status ⇒ 缺省 draft）：⛔ 只声明，不处置。
  writeAc(s, "AC-912", "GOAL-002", { status: "draft", supersedes: ["AC-911"] });
  assert.equal(s.get("AC-911").status, "active", "draft 提案不得淘汰一条生效中的判据（声明 ≠ 处置）");
  assert.deepEqual(s.get("AC-911").supersededBy ?? [], [], "draft 提案也不得镜像 superseded-by");
  assert.deepEqual(s.get("AC-912").supersedes, ["AC-911"], "但声明本身必须落盘（否则关系没有载体）");

  // 生效那一次（激活）用的是【存储下来的】声明——patch 语义不会把 supersedes 再传一遍。
  s.write("AC-912", { status: "active" });
  assert.equal(s.get("AC-911").status, "superseded", "生效写入触发处置（读的是已存储的 supersedes）");
  assert.deepEqual(s.get("AC-911").supersededBy, ["AC-912"]);
});

test("AC1 mirror — writing superseded-by retires the record itself and records the reciprocal supersedes on the successor", () => {
  const s = createGoalStore(tmpDir("mirror-retire"));
  writeAc(s, "AC-921", "GOAL-003", { status: "achieved" }); // 被淘汰的那条
  writeAc(s, "AC-922", "GOAL-003", { status: "achieved" }); // 替代者
  s.write("GOAL-003", { title: "g3", status: "draft", origin: "o", body: GOAL_BODY });

  // ⛔ 只写 superseded-by（不传 status）：字段与状态是一个事实的两半，写一半必须收敛成同一个事实。
  s.write("AC-921", { supersededBy: ["AC-922"] });
  assert.equal(s.get("AC-921").status, "superseded", "写 superseded-by 即退役（⛔ 不需要另一次 status 写入）");
  assert.deepEqual(s.get("AC-921").supersededBy, ["AC-922"]);
  assert.deepEqual(s.get("AC-922").supersedes, ["AC-921"], "替代者获得互反的 supersedes（一个关系两侧都可读）");
  assert.equal(s.get("AC-922").status, "achieved", "⛔ 互反声明不触碰替代者的状态");

  // 幂等：重复写不追加第二个 statusLog 条目，也不重复声明（否则每次 patch 都会多一条 0 信息记录）。
  const before = s.get("AC-921").statusLog.length;
  s.write("AC-921", { supersededBy: ["AC-922"] });
  assert.equal(s.get("AC-921").statusLog.length, before, "重复写不追加 statusLog");
  assert.deepEqual(s.get("AC-922").supersedes, ["AC-921"], "重复写不重复声明");
});

test("AC1 mirror — an explicit status that CONTRADICTS superseded-by is refused (⛔ no silent winner)", () => {
  const s = createGoalStore(tmpDir("mirror-refuse"));
  writeAc(s, "AC-931", "GOAL-004", { status: "achieved" });
  writeAc(s, "AC-932", "GOAL-004", { status: "active" });
  assert.throws(
    () => s.write("AC-931", { status: "active", supersededBy: ["AC-932"] }),
    /cannot disagree/,
    "一个写入同时说「我是 active」和「我被取代了」⇒ 拒绝，而不是任选一条落盘",
  );
  assert.equal(s.get("AC-931").status, "achieved", "被拒绝的写入什么都没改");
});
