// @test-group product
// criterion-capability — the execution-surface judge's unit tests.
//
// WHY THIS FILE EXISTS (task gap-meta-criterion-capability-2). `judgeCriterionCapability` decides
// whether a goal `criterion` is a READING (re-runnable forever) or an ACTION (refuse). It carried
// three axes; a fourth was missing and produced a live defect:
//
//   2026-12-11T00:31:46Z — AC-959's criterion ended in
//   `node … packages/quay/bin/quay.ts task check gap-selector-fastpath-deterministic-replay --json
//    --root /data/home/yale/work/quay`
//   and the goal store judged it `achieved` while that task was still `ready`. `quay task check`
//   SELECTS ITS GATE FROM THE TARGET'S CURRENT STATUS (`packages/quay-native/src/store.ts::check()`:
//   `todo → author->ready`, a SHAPE-only gate; `ready → execute->done`), so on a well-formed todo
//   task it exits 0 and certifies nothing about delivery. The AC went red as soon as the task was
//   promoted — a criterion that could be TRUE before its deliverable existed.
//
// WHAT THIS FILE PINS (each assertion is a pair: an arm that must refuse AND an arm that must not,
// so the judgement can be FALSE — hard rule 4):
//   · the task's own AC probe, verbatim: a `quay task check <T>` criterion with `T` not done ⇒
//     `not-evaluated` + `criterion-status-dependent-gate` (a DISTINCT stable code, hard rule 3b);
//   · the NEGATIVE arm — the same criterion with `T` at `status: done` ⇒ `read-only` (if this arm
//     ever refuses too, the axis is a blanket ban, not a reading);
//   · the PRODUCTION spelling from AC-957…AC-966 (`node --experimental-strip-types … quay.ts task
//     check <id> --json --root <abs>`), including `--root` PRECEDENCE over the criterion's cwd;
//   · unreadable status (missing file / no `status:` key) ⇒ refuse, never "fine";
//   · no over-reach (`quay task list`, a path named inside an inline `-e` program, `node --test`);
//   · the older `uncertifiable-executed-artifact` axis keeps its OWN code — the new code must not
//     swallow it (they are different facts; a caller branches on the code);
//   · when both unevaluable axes fire, the reasons enumerate BOTH (hard rule 3) while the code
//     names the more specific one.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  judgeCriterionCapability,
  quayTaskCheckInvocations,
  capabilityRefusalAt,
  capabilityRefusalReason,
  REAL_INFRA_PRAGMA,
} from "../src/core/criterion-capability.ts";

// Every temp tree this file creates is reaped (the carrier-array + after() pattern the suite's
// tmp-leak-pairing-check requires — an unpaired mkdtemp is a ratchet violation, not a style nit).
const _created = [];
after(() => {
  for (const d of _created) fs.rmSync(d, { recursive: true, force: true });
});

function tmpDir(prefix = "criterion-capability-") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  _created.push(dir);
  return dir;
}

/** A temp root holding `tasks/<id>.md` with the given frontmatter body (null ⇒ no file at all). */
function mkRoot(files) {
  const root = tmpDir();
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  for (const [id, frontmatter] of Object.entries(files)) {
    if (frontmatter === null) continue;
    fs.writeFileSync(path.join(root, "tasks", `${id}.md`), `---\nid: ${id}\ntitle: probe\n${frontmatter}\n---\n`);
  }
  return root;
}

const PROBE = "probe-task";

test("axis 4 — the task's own AC probe: `quay task check <T>` on a non-done task is not-evaluated", () => {
  const root = mkRoot({ [PROBE]: "status: todo" });
  const j = judgeCriterionCapability(`quay task check ${PROBE} --json`, { root });
  assert.equal(j.capability, "not-evaluated");
  assert.equal(j.code, "criterion-status-dependent-gate", "a DISTINCT stable code, not the generic unevaluable one");
  assert.deepEqual(j.reasons.map((r) => r.rule), ["status-dependent-task-check"]);
  assert.equal(j.reasons[0].detail, PROBE);
  assert.ok(j.reasons[0].proof.includes(path.join(root, "tasks", `${PROBE}.md`)), "the reason names the file it read");
});

test("axis 4 — NEGATIVE arm: the SAME criterion is read-only once the target is `done`", () => {
  // The falsifiability control: without this arm the axis would be "any task-check criterion is
  // refused", which protects nothing — it would merely ban the shape instead of reading its target.
  const root = mkRoot({ [PROBE]: "status: done" });
  const j = judgeCriterionCapability(`quay task check ${PROBE} --json`, { root });
  assert.equal(j.capability, "read-only");
  assert.equal(j.code, null);
  assert.deepEqual(j.reasons, []);
});

test("axis 4 — every non-done status refuses (ready / needs-human / quoted / unreadable)", () => {
  for (const frontmatter of ['status: ready', "status: needs-human", 'status: "ready"', "labels:\n  - x"]) {
    const root = mkRoot({ [PROBE]: frontmatter });
    const j = judgeCriterionCapability(`quay task check ${PROBE}`, { root });
    assert.equal(j.capability, "not-evaluated", `frontmatter ${JSON.stringify(frontmatter)} must refuse`);
    assert.equal(j.code, "criterion-status-dependent-gate");
  }
  // quoted `done` is still done — the parser strips the quotes
  const root = mkRoot({ [PROBE]: 'status: "done"' });
  assert.equal(judgeCriterionCapability(`quay task check ${PROBE}`, { root }).capability, "read-only");
});

test("axis 4 — a status that cannot be READ refuses (missing file, no `status:` key, no frontmatter)", () => {
  const missing = mkRoot({}); // tasks/ exists, the file does not
  const j1 = judgeCriterionCapability(`quay task check ${PROBE}`, { root: missing });
  assert.equal(j1.capability, "not-evaluated");
  assert.equal(j1.code, "criterion-status-dependent-gate");
  assert.ok(j1.reasons[0].proof.includes("cannot be established"), "a non-file provider has no status file — silence is NOT a pass");

  // a task file that exists but declares no readable status
  const root = tmpDir();
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.writeFileSync(path.join(root, "tasks", `${PROBE}.md`), "not even frontmatter\n");
  const j2 = judgeCriterionCapability(`quay task check ${PROBE}`, { root });
  assert.equal(j2.capability, "not-evaluated");
  assert.equal(j2.code, "criterion-status-dependent-gate");
});

test("axis 4 — the PRODUCTION spelling (node … quay.ts task check <id> --json --root <abs>)", () => {
  // This is the literal shape AC-957…AC-966 carry; `>/dev/null` is part of the real line.
  const store = mkRoot({ [PROBE]: "status: ready" });
  const emptyCwd = tmpDir("criterion-capability-cwd-");
  // the criterion's own tree carries the carriers it executes — this test isolates the STATUS axis
  for (const rel of ["packages/quay/bin/quay.ts", "plugin/test/some.test.mjs"]) {
    fs.mkdirSync(path.dirname(path.join(emptyCwd, rel)), { recursive: true });
    fs.writeFileSync(path.join(emptyCwd, rel), "// carrier\n");
  }
  const criterion = `node --test plugin/test/some.test.mjs && node --experimental-strip-types packages/quay/bin/quay.ts task check ${PROBE} --json --root ${store} >/dev/null`;

  const j = judgeCriterionCapability(criterion, { root: emptyCwd });
  assert.equal(j.capability, "not-evaluated", "`--root` names the store the command reads — the cwd is irrelevant here");
  assert.equal(j.code, "criterion-status-dependent-gate");
  assert.equal(j.reasons[0].detail, PROBE);

  fs.writeFileSync(path.join(store, "tasks", `${PROBE}.md`), `---\nid: ${PROBE}\ntitle: probe\nstatus: done\n---\n`);
  assert.equal(judgeCriterionCapability(criterion, { root: emptyCwd }).capability, "read-only", "…and done in that store is done");
});

test("axis 4 — `--root` PRECEDENCE: a not-done copy in the cwd does not decide when the command says otherwise", () => {
  const cwd = mkRoot({ [PROBE]: "status: todo" }); // stale checkout in the criterion's cwd
  const store = mkRoot({ [PROBE]: "status: done" }); // the store the criterion actually reads
  const criterion = `quay task check ${PROBE} --root ${store}`;
  assert.equal(judgeCriterionCapability(criterion, { root: cwd }).capability, "read-only");

  // …and the reverse: cwd says done, but the command reads a store that says todo ⇒ refuse.
  const criterion2 = `quay task check ${PROBE} --root ${cwd}`;
  assert.equal(judgeCriterionCapability(criterion2, { root: store }).capability, "not-evaluated");
});

test("axis 4 — launchers are resolved to the same program (`npx quay task check`)", () => {
  const root = mkRoot({ [PROBE]: "status: todo" });
  assert.deepEqual(quayTaskCheckInvocations(`npx --yes quay task check ${PROBE} --json`), [
    { taskId: PROBE, rootFlag: null },
  ]);
  assert.deepEqual(quayTaskCheckInvocations(`quay task check ${PROBE} --root=/abs/store`), [
    { taskId: PROBE, rootFlag: "/abs/store" },
  ]);
  assert.equal(judgeCriterionCapability(`npx --yes quay task check ${PROBE}`, { root }).capability, "not-evaluated");
});

test("axis 4 — NO over-reach: other verbs and text that merely MENTIONS the command do not fire", () => {
  const root = mkRoot({ [PROBE]: "status: todo" });
  const readOnly = [
    `quay task list --json`, // a different verb
    `quay task view ${PROBE}`, // reads the task, does not gate it
    `node -e "console.log('quay task check ${PROBE}')"`, // a string is not a verb
    `grep -rn "quay task check" plugin/`, // a pattern in an argument
  ];
  for (const criterion of readOnly) {
    const j = judgeCriterionCapability(criterion, { root });
    assert.ok(!j.reasons.some((r) => r.rule === "status-dependent-task-check"), `must not fire on: ${criterion}`);
    assert.equal(j.capability, "read-only", `nothing else fires either: ${criterion}`);
  }
  // A test FILE merely NAMED after the command: the older artifact axis fires (the file does not
  // exist under this fixture root) — ⛔ never the status axis, which is a different fact.
  const named = judgeCriterionCapability(`node --test plugin/test/quay-task-check.test.mjs`, { root });
  assert.ok(!named.reasons.some((r) => r.rule === "status-dependent-task-check"));
  // `--provider github` IS the same verb — only the store differs, and a non-file store has no
  // status file ⇒ refuse (never "fine").
  const github = judgeCriterionCapability(`quay task check ${PROBE} --provider github`, { root });
  assert.equal(github.code, "criterion-status-dependent-gate");

  assert.deepEqual(quayTaskCheckInvocations(`bash -c 'quay task check ${PROBE}'`), [], "an inline program is not inspected (same rule as executedArtifacts)");
});

test("the OLD axis keeps its OWN code — the new one never swallows `uncertifiable-executed-artifact`", () => {
  const root = mkRoot({});
  const j = judgeCriterionCapability(`node packages/quay/src/core/gone-module.ts`, { root });
  assert.equal(j.capability, "not-evaluated");
  assert.equal(j.code, "criterion-capability-unevaluable");
  assert.deepEqual(j.reasons.map((r) => r.rule), ["uncertifiable-executed-artifact"]);
});

test("a FILE-LIST runner (`node --test a b`) is judged on EVERY positional, in either order", () => {
  // WHY: reading only the first positional made the verdict a function of ARGUMENT ORDER. Measured
  // 2026-12-20 on AC-1025, whose criterion runs `node --test plugin/test/claim-overlap-race.test.mjs
  // plugin/test/claim-protocol-concurrency.test.mjs`: that second file has never existed in git
  // history, yet `node --test <present> <absent>` exited 0 and the criterion was flipped `achieved`,
  // while the same two files swapped were refused. Each assertion below is a PAIR (hard rule 4): the
  // refusal must fire on the absent artifact, and must NOT fire when all named artifacts exist.
  const root = tmpDir("criterion-capability-list-");
  fs.mkdirSync(path.join(root, "plugin", "test"), { recursive: true });
  for (const f of ["present-a.test.mjs", "present-b.test.mjs"]) {
    fs.writeFileSync(path.join(root, "plugin", "test", f), "// carrier\n");
  }
  const P = "plugin/test/present-a.test.mjs";
  const Q = "plugin/test/present-b.test.mjs";
  const A = "plugin/test/absent-probe.test.mjs";
  const refusals = (criterion) =>
    judgeCriterionCapability(criterion, { root, declaration: { writeCapableCommands: [], realEndpoints: [] } })
      .reasons.filter((r) => r.rule === "uncertifiable-executed-artifact")
      .map((r) => r.detail);

  assert.deepEqual(refusals(`node --test ${P} ${A}`), [A], "absent artifact in the SECOND position");
  assert.deepEqual(refusals(`node --test ${A} ${P}`), [A], "absent artifact in the FIRST position");
  assert.deepEqual(refusals(`node --test ${A}`), [A], "a single absent artifact still refuses (no regression)");
  assert.deepEqual(refusals(`node --test ${P} ${Q}`), [], "NEGATIVE arm: a fully present list must not refuse");

  // ⛔ The widening is a FILE-LIST reading, never "every positional": for a single-program
  // interpreter the second positional is an ARGUMENT (`node script.mjs data.json`), so refusing it
  // would invent a refusal for a criterion that executes only the first file.
  assert.deepEqual(refusals(`node ${P} ${A}`), [], "a plain program's 2nd positional is not an executed artifact");
  // …and only the VALUE-LESS runner flag switches the mode on: `--test-reporter=tap` configures the
  // run and names no file, so it must not turn `--test`'s file-list reading on by prefix.
  assert.deepEqual(refusals(`node --test-reporter=tap ${P} ${A}`), [], "a `--test-*` option is not the runner flag");
});

test("a shell REDIRECTION target is neither a flag nor a positional — it is never an executed artifact", () => {
  // WHY (measured 2026-12-29): AC-333's criterion ends
  //   `node --experimental-strip-types --test "$T" > /tmp/ac333.out 2>&1 || { … tail -c 300 … }`
  // and the `--test` file-list reading took `/tmp/ac333.out` as one of the EXECUTED files. The
  // gate then demanded that temp file EXIST, so the same tree was judged `read-only` on a host that
  // had it (left by an earlier run) and `not-evaluated` on a fresh CI checkout. That single
  // environment-dependent refusal kept the AC8 production-surface "zero false positives" assertion
  // red for nine consecutive days. A redirect operand is a file the SHELL opens — the program never
  // sees it — so it is not evidence about what the criterion executes.
  const root = tmpDir("criterion-capability-redirect-");
  fs.mkdirSync(path.join(root, "plugin", "test"), { recursive: true });
  fs.writeFileSync(path.join(root, "plugin", "test", "present.test.mjs"), "// carrier\n");
  const P = "plugin/test/present.test.mjs";
  const refusals = (criterion) =>
    judgeCriterionCapability(criterion, { root, declaration: { writeCapableCommands: [], realEndpoints: [] } })
      .reasons.filter((r) => r.rule === "uncertifiable-executed-artifact")
      .map((r) => r.detail);

  // The exact shape: a SEPARATED operand after `>`, plus the attached `2>&1` fd redirect.
  assert.deepEqual(refusals(`node --test ${P} > /tmp/absent-probe.out 2>&1`), [], "a `> <file>` operand is not an artifact");
  assert.deepEqual(refusals(`node --test ${P} >> /tmp/absent-probe.out`), [], "an append redirect operand is not an artifact");
  assert.deepEqual(refusals(`node --test ${P} 2> /tmp/absent-probe.err`), [], "a numbered-fd redirect operand is not an artifact");
  assert.deepEqual(refusals(`node --test ${P} >/tmp/absent-probe.out`), [], "an ATTACHED redirect target is not an artifact");
  assert.deepEqual(refusals(`node --test ${P} < /tmp/absent-probe.in`), [], "an input redirect operand is not an artifact");

  // ⛔ The refusal must still fire through a redirect, in BOTH positions: the redirect handling may
  // not become a hole that hides a genuinely absent executed artifact.
  const A = "plugin/test/absent-probe.test.mjs";
  assert.deepEqual(refusals(`node --test ${A} > /tmp/log 2>&1`), [A], "an absent artifact BEFORE the redirect still refuses");
  assert.deepEqual(refusals(`node --test > /tmp/log 2>&1 ${A}`), [A], "an absent artifact AFTER the redirect still refuses");
});

test("both unevaluable axes fire ⇒ reasons enumerate BOTH, code names the more specific one", () => {
  const root = mkRoot({ [PROBE]: "status: todo" });
  const j = judgeCriterionCapability(`node packages/quay/src/core/gone-module.ts && quay task check ${PROBE}`, { root });
  assert.equal(j.capability, "not-evaluated");
  assert.equal(j.code, "criterion-status-dependent-gate");
  assert.deepEqual(
    j.reasons.map((r) => r.rule).sort(),
    ["status-dependent-task-check", "uncertifiable-executed-artifact"],
    "hard rule 3: enumerate what fired, never collapse to one boolean",
  );
});

test("capabilityRefusalAt — the real store is read through the criterion's own `--root`", () => {
  // The goal store calls this with (criterion, criterionCwd, workspaceRoot); a branch-mode criterion
  // runs on a worktree, so the store it names is the one that must be read.
  const worktree = tmpDir("criterion-capability-wt-");
  // the criterion's own tree — a real worktree carries the CLI it executes (otherwise the older
  // artifact axis fires first, which is a different fact and not what this test is about)
  fs.mkdirSync(path.join(worktree, "packages", "quay", "bin"), { recursive: true });
  fs.writeFileSync(path.join(worktree, "packages", "quay", "bin", "quay.ts"), "// cli entry\n");
  const workspace = mkRoot({ [PROBE]: "status: ready" });
  const criterion = `node --experimental-strip-types packages/quay/bin/quay.ts task check ${PROBE} --json --root ${workspace}`;

  const refusal = capabilityRefusalAt(criterion, worktree, workspace);
  assert.notEqual(refusal, null);
  assert.equal(refusal.code, "criterion-status-dependent-gate");
  const rendered = capabilityRefusalReason(refusal);
  assert.ok(rendered.startsWith("criterion-status-dependent-gate:"), "the stable code leads the human-readable reason");

  fs.writeFileSync(path.join(workspace, "tasks", `${PROBE}.md`), `---\nid: ${PROBE}\ntitle: probe\nstatus: done\n---\n`);
  assert.equal(capabilityRefusalAt(criterion, worktree, workspace), null, "a landed deliverable clears the refusal");
});

test("a declared real-infra artifact still outranks axis 4 (the same precedence as before)", () => {
  const root = mkRoot({ [PROBE]: "status: todo" });
  fs.writeFileSync(path.join(root, "gateway.mjs"), `// ${REAL_INFRA_PRAGMA}\nexport const x = 1;\n`);
  const j = judgeCriterionCapability(`node gateway.mjs && quay task check ${PROBE}`, { root });
  assert.equal(j.capability, "side-effecting");
  assert.equal(j.code, "criterion-side-effect");
});
