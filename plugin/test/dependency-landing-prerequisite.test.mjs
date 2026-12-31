// @test-group engine
// dependency-landing-prerequisite.test.mjs — the `lands_after` LANDING-prerequisite relation
// (task gap-depends-on-landing-prerequisite-dimension).
//
// ── THE DEFECT THIS PINS ────────────────────────────────────────────────────────────────────────
// `depends_on` carried TWO questions in ONE field: "may this task START?" (dispatch) and "may its
// result LAND?" (acceptance). A dispatch gate holding only one relation must take the STRICTER
// answer, so a landing-only prerequisite silently serialises work that could have run wide
// (measured 2026-12-31: 4 landing-only edges on the `gap-progress-path-*` DAG collapsed a width-2
// chain to a dispatched width of 1). `lands_after` gives the landing half its own relation:
//
//   depsReady        — `depends_on` (+ parent) satisfied      ⇒ may enter the ready pool
//   landingDepsReady — the above AND `lands_after` satisfied  ⇒ may be flipped done
//
// ⛔ The four arms below are the falsifiable form of that split. Arm ① is the one that would have
// been UNSATISFIABLE before the split (a single boolean cannot be true and false at once); arm ③ is
// the fail-closed arm — an id this layer cannot resolve must never be reported as a satisfied
// constraint (硬规则 3b: 读不懂 must not share a shape with 合格).
//
// Run: scripts/test.sh plugin/test/dependency-landing-prerequisite.test.mjs

import { test } from "node:test";
import {
  analyzeTasks, assert, fourArtifactBody, fs, gapTask, gitCommit, makeRealGitRepo, makeWorkspace, path, writeTask,
} from "./helpers/ready-pool-check-harness.mjs";
import { frontmatterLandsAfter, judgeLandsAfter, parseFrontmatterCompletely } from "../scripts/task-schema.ts";

// ── fixture helpers ──────────────────────────────────────────────────────────────────────────────
// `writeTask` (the shared harness) emits the canonical frontmatter WITHOUT relation fields other
// than parent/children, so the new TOP-LEVEL `lands_after` edge is spliced in here. ⛔ This is a
// fixture writer, not a second schema: the projection under test (`frontmatterLandsAfter`) is the
// production reader, and the two disagreeing would fail every arm below.
function patchFrontmatter(root, id, lines) {
  const file = path.join(root, "tasks", `${id}.md`);
  const text = fs.readFileSync(file, "utf8");
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  assert.ok(m, `fixture ${id} must carry frontmatter`);
  fs.writeFileSync(file, `---\n${m[1]}\n${lines.join("\n")}\n---\n${m[2]}`);
}

function setLandsAfter(root, id, valueYaml) {
  patchFrontmatter(root, id, [`lands_after: ${valueYaml}`]);
}

function candidateOf(root, id) {
  const r = analyzeTasks({ tasksDir: path.join(root, "tasks"), root });
  const c = (r.candidates || []).find((x) => x.id === id);
  assert.ok(c, `${id} must appear in the candidate list (it is a todo task)`);
  return c;
}

// ── ① the split itself: a landing prerequisite does NOT hold back the dispatch gate ─────────────
test("lands_after unmet ⇒ depsReady=true AND landingDepsReady=false (the two readings differ)", (t) => {
  const root = makeWorkspace("lands-unmet");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  // The landing prerequisite is still OPEN (ready, not done).
  writeTask(root, "gap-landing-ref", { status: "ready", labels: ["gap"], body: fourArtifactBody() });
  writeTask(root, "gap-adapter", gapTask("gap-adapter"));
  setLandsAfter(root, "gap-adapter", "\n  - gap-landing-ref");

  const c = candidateOf(root, "gap-adapter");
  assert.equal(c.depsReady, true, "lands_after must NOT hold back the START side");
  assert.equal(c.landingDepsReady, false, "the landing side must wait for the open prerequisite");
  assert.equal(c.landsAfterStatus, "declared");
  assert.deepEqual(c.landsAfter, ["gap-landing-ref"]);
  assert.deepEqual(c.blockingLands, ["gap-landing-ref"], "the blocking prerequisite is NAMED, not summarised");
  assert.deepEqual(c.blockingDeps, [], "no start-side prerequisite is blocking");
  assert.match(c.landsAfterReason, /gap-landing-ref/);
  // ⛔ eligible is keyed on the START side alone: a landing prerequisite never withholds a promotion
  // (it withholds the done flip). Everything else about this fixture is promotion-clean.
  assert.equal(c.eligible, true, "lands_after must not make a candidate non-promotable");
});

// ── ② the prerequisite lands ⇒ both readings clear ──────────────────────────────────────────────
test("the landing prerequisite landing clears landingDepsReady (state change, not a constant)", (t) => {
  const root = makeWorkspace("lands-met");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-landing-ref", { status: "ready", labels: ["gap"], body: fourArtifactBody() });
  writeTask(root, "gap-adapter", gapTask("gap-adapter"));
  setLandsAfter(root, "gap-adapter", "\n  - gap-landing-ref");

  assert.equal(candidateOf(root, "gap-adapter").landingDepsReady, false, "precondition: blocked while open");

  // The prerequisite lands (todo/ready → done). The SAME fixture, one status flipped.
  writeTask(root, "gap-landing-ref", { status: "done", labels: ["gap"], body: fourArtifactBody() });

  const after = candidateOf(root, "gap-adapter");
  assert.equal(after.depsReady, true);
  assert.equal(after.landingDepsReady, true, "a landed prerequisite must clear the landing gate");
  assert.deepEqual(after.blockingLands, []);
  assert.deepEqual(after.doneLands, ["gap-landing-ref"]);
  assert.equal(after.landsAfterReason, null, "no constraint outstanding ⇒ no reason invented");
});

// ── ③ fail-closed: an id that cannot be resolved is NOT a satisfied constraint ─────────────────
test("lands_after naming a NONEXISTENT id ⇒ never landing-ready (unreadable ≠ satisfied)", (t) => {
  const root = makeWorkspace("lands-ghost");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-adapter", gapTask("gap-adapter"));
  setLandsAfter(root, "gap-adapter", "\n  - gap-this-task-does-not-exist");

  const c = candidateOf(root, "gap-adapter");
  assert.equal(c.depsReady, true, "a landing relation never touches the start side");
  assert.equal(c.landingDepsReady, false, "an unresolvable prerequisite must fail CLOSED");
  assert.deepEqual(c.blockingLands, ["gap-this-task-does-not-exist"]);
  assert.equal(c.landsAfterStatus, "declared", "the declaration itself is well-formed — the ID is the problem");
});

// ── ③b the sibling fail-closed arm: a value this layer cannot READ is not "no constraint" ──────
test("a malformed lands_after value is malformed, never silently 'no constraint'", (t) => {
  const root = makeWorkspace("lands-malformed");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-adapter", gapTask("gap-adapter"));
  // A scalar where a list belongs — the shape a hand-write typo actually produces.
  setLandsAfter(root, "gap-adapter", "gap-landing-ref");

  const c = candidateOf(root, "gap-adapter");
  assert.equal(c.landsAfterStatus, "malformed");
  assert.equal(c.landingDepsReady, false, "读不懂不得伪装成通过 (硬规则 3b)");
  assert.match(c.landsAfterReason, /unreadable/);
  // The same value read through the schema projection directly (not just through the pool reading).
  const reading = frontmatterLandsAfter(parseFrontmatterCompletely("lands_after: gap-landing-ref"));
  assert.equal(reading.status, "malformed");
  assert.equal(reading.malformed !== null, true);
});

// ── ④ absent ≡ declared-empty (缺值 ≠ 有约束为真) ────────────────────────────────────────────
test("an empty lands_after behaves exactly like an absent one", (t) => {
  const root = makeWorkspace("lands-empty");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-absent", gapTask("gap-absent"));
  writeTask(root, "gap-empty", gapTask("gap-empty"));
  setLandsAfter(root, "gap-empty", "[]");

  const absent = candidateOf(root, "gap-absent");
  const empty = candidateOf(root, "gap-empty");

  // The JUDGMENT is identical (this is the behavior AC4 pins): no constraint, nothing blocking.
  assert.equal(absent.landingDepsReady, true);
  assert.equal(empty.landingDepsReady, true);
  assert.deepEqual(absent.blockingLands, []);
  assert.deepEqual(empty.blockingLands, []);
  assert.equal(absent.landsAfterReason, null);
  assert.equal(empty.landsAfterReason, null);
  assert.deepEqual(absent.landsAfter, []);
  assert.deepEqual(empty.landsAfter, []);
  // …while the relation's own STATE still tells them apart (⛔ the empty list is a DECLARATION, not
  // a missing field — the distinction depends_on already keeps as [] vs null).
  assert.equal(absent.landsAfterStatus, "absent");
  assert.equal(empty.landsAfterStatus, "declared");
});

// ── the judge itself (unit arm — the pool reading above is the integration arm) ─────────────────
test("judgeLandsAfter: superseded prerequisites do not block a landing, unreadable ones do", () => {
  const statuses = { "gap-done": "done", "gap-retired": "superseded", "gap-open": "ready" };
  const statusOf = (id) => statuses[id] ?? null;
  const read = (raw) => frontmatterLandsAfter(parseFrontmatterCompletely(raw));

  const done = judgeLandsAfter(read("lands_after: [gap-done]"), statusOf);
  assert.equal(done.ready, true);
  assert.deepEqual(done.doneLands, ["gap-done"]);

  const retired = judgeLandsAfter(read("lands_after: [gap-retired]"), statusOf);
  assert.equal(retired.ready, true, "a retired prerequisite is terminal, not outstanding");
  assert.deepEqual(retired.supersededLands, ["gap-retired"]);
  assert.deepEqual(retired.doneLands, [], "⛔ superseded is NEVER merged into done (硬规则 3b)");

  const open = judgeLandsAfter(read("lands_after: [gap-open]"), statusOf);
  assert.equal(open.ready, false);
  assert.deepEqual(open.blockingLands, ["gap-open"]);

  const mixed = judgeLandsAfter(read("lands_after: [gap-done, gap-open]"), statusOf);
  assert.equal(mixed.ready, false, "one open prerequisite is enough — the conjunction has no partial pass");
  assert.deepEqual(mixed.doneLands, ["gap-done"]);
  assert.deepEqual(mixed.blockingLands, ["gap-open"]);
});

// ── the LANDING judge in the worker driver (worker-driver.ts computeLandingState) ──────────────
// The relation is only real if the machinery that DECIDES "did this land?" reads it too: a task whose
// own work is complete but whose `lands_after` prerequisite has not landed must not be reported as
// landed. `computeLandingState(..., landedSha=null)` is the status-based branch — the one that has no
// ff-result to derive the answer from and therefore trusts the task-side reading.
test("computeLandingState: a done task is NOT landed while its lands_after prerequisite is open", async (t) => {
  const { computeLandingState } = await import("../scripts/worker-driver.ts");
  const root = makeRealGitRepo("lands-compute");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  writeTask(root, "gap-upstream", { status: "ready", labels: ["gap"], body: fourArtifactBody() });
  writeTask(root, "gap-downstream", { status: "done", labels: ["gap"], body: fourArtifactBody() });
  setLandsAfter(root, "gap-downstream", "\n  - gap-upstream");
  gitCommit(root, "fixture");

  const blocked = computeLandingState(root, "gap-downstream", null);
  assert.equal(blocked.state, "failed", "own status=done is not enough — the landing relation must hold");
  assert.match(blocked.reason, /gap-upstream/, "the blocking prerequisite is NAMED in the reason");

  // Negative control for the arm itself: the SAME fixture with the prerequisite landed verifies —
  // i.e. the failure above is caused by `lands_after`, not by the fixture refusing everything.
  writeTask(root, "gap-upstream", { status: "done", labels: ["gap"], body: fourArtifactBody() });
  gitCommit(root, "fixture: upstream lands");
  const cleared = computeLandingState(root, "gap-downstream", null);
  assert.equal(cleared.state, "verified", "an open relation that is not declared must not block");
});
