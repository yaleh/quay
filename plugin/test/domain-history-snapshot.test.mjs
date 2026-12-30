// @test-group engine
// plugin/test/domain-history-snapshot.test.mjs — AC-1102's WITNESS (GOAL-932 / Q2;
// task gap-domain-history-authority-aware-snapshot).
//
// ── WHAT THIS FILE SETTLES (each arm can be FALSE) ──────────────────────────────────────────────
//   A  the CORPUS is what the caller declared, and NOTHING ELSE cuts it: explicit roots,
//      `all-tasks` through the paginated ABI, dependency closure with a depth limit, declared
//      exclusions (recorded with the cut they made), a display window that filters nothing, and no
//      hidden date / first-N / section-length cutoff. Re-freezing an unchanged store at a LATER
//      instant yields the SAME content address (a clock is not a source).
//   B  SPLIT AUTHORITY is frozen PER FIELD on a real git workspace whose ref and working tree
//      disagree: `status` from the merge-target ref, `title`/`labels`/`goal_ac`/`depends_on`/`body`
//      from the working tree, each with its own carrier, state and hash; and the explicit
//      consistent-ref mode freezes everything from the ref. A task absent from the ref has NO
//      status (⛔ not the working tree's, ⛔ not `todo`).
//   C  a source edit between plan and execution either REJECTS with a named change or produces an
//      explicit NEW snapshot; an unchanged source executes exactly the frozen rows.
//   D  the readings that must not collapse: parse-truncated vs complete, an unreadable provider vs
//      an EMPTY store, an unregistered source family vs `evaluated-zero`, a hostile locator vs a
//      clean one, and a cross-scope claim vs the snapshot's own scope.
//   E  RAW SPANS are the authored bytes: offsets slice the frozen body exactly (CRLF + 中文
//      included), `rawHash`/`excerptHash` hash the SLICE, and the canonicalized text is kept BESIDE
//      them — a canonicalized stand-in cited as raw source is refused by name.
//   F  the legacy claims snapshot (schema, id, latest path, default analysis kind) and the shipped
//      capability advertisement are UNCHANGED — and the AC-1102 CRITERION ITSELF IS RE-RUN HERE:
//      `node scripts/analysis/domain-history-snapshot.mjs --check` exits 0 and its ANTIROLLBACK arm
//      prints BOTH dependency-direction readings (0 edges into `packages/quay/src/report/`; the
//      carrier SHAPE sourced from the semantic leaf) plus its own injected controls as DETECTED.
//      Without this arm the criterion is asserted by nobody: when the report edge moved (AC-1103)
//      the checker went red and stayed red for two commits — 2 commits and no re-run, because the
//      criterion lived in no test, no CI job and no sibling AC's command set.
//
// ── WHY THE FIXTURES ARE REAL WORKSPACES ──────────────────────────────────────────────────────
// The authority split is not a shape this file can invent: it is what `packages/quay-native`'s read
// face DOES (`status` from the ref, everything else from disk) once a workspace declares
// `loop.merge_target`. So arms B/C drive `createStore(tasksDir)` on a real `git init`-ed workspace
// and pass the store's OWN rows into the freeze — a fabricated row set would pass while the shipped
// reader changes underneath.
//
// Run: node --test plugin/test/domain-history-snapshot.test.mjs
//      (or `bash scripts/test.sh plugin/test/domain-history-snapshot.test.mjs`)

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

import { makeTmpDir } from "./helpers/tmp-workspace.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");
const mod = (rel) => pathToFileURL(path.join(REPO_ROOT, rel)).href;
// AC-1102's criterion script. Arm F2 RE-RUNS it (`domain-history-snapshot.mjs --check`) instead of
// trusting that somebody else does — the report-layer edge moved 2 commits after the arm asserting
// it was written, and nothing ever re-ran it (硬规则 12b: 「已经绿过」 is a past-tense reading).
const CRITERION = path.join(REPO_ROOT, "scripts", "analysis", "domain-history-snapshot.mjs");

const SNAP = await import(mod("packages/quay/src/semantic/domain-history/snapshot.ts"));
const CONTRACT = await import(mod("packages/quay/src/semantic/domain-history/contract.ts"));
const CAPABILITIES = await import(mod("packages/quay/src/semantic/domain-history/capabilities.ts"));
const PLAN = await import(mod("packages/quay/src/semantic/report-plan.ts"));
const SNAPSHOT_CARRIER = await import(mod("packages/quay/src/report/report-snapshot.ts"));
const SEMANTIC = await import(mod("packages/quay/src/semantic/semantic-fingerprint.ts"));
const { sha256Hex } = await import(mod("packages/quay/src/kernel/sha256.ts"));
const { createStore } = await import(mod("packages/quay-native/src/store.ts"));

// ── fixtures ─────────────────────────────────────────────────────────────────────────────────

const long = (label) => `${label}: a sentence long enough to clear the artifact floor, written only for the fixture.`;

function bodyOf({ proposal = long("proposal"), plan = long("plan"), ac = long("acceptance"), dod = long("done") } = {}) {
  return ["## Proposal", proposal, "", "## Plan", plan, "", "## Acceptance Criteria", ac, "", "## Definition of Done", dod, ""].join("\n");
}

/** Hand-authored task text — the SAME shape the store writes, so `parseCarrierTaskText` and the
 *  store's `parse()` read one file, not two fixtures. */
function taskText(id, { status = "ready", title = `${id} title`, labels = ["gap"], dependsOn = null, goalAc = null, body = bodyOf() } = {}) {
  const lines = ["---", `id: ${id}`, `title: ${title}`, `status: ${status}`];
  if (labels === null) lines.push("labels: null");
  else lines.push(`labels: [${labels.join(", ")}]`);
  if (dependsOn !== null) lines.push(`depends_on: [${dependsOn.join(", ")}]`);
  if (goalAc !== null) lines.push(`goal_ac: ${goalAc}`);
  lines.push("---", body);
  return lines.join("\n");
}

function writeTask(tasksDir, id, fields = {}) {
  fs.writeFileSync(path.join(tasksDir, `${id}.md`), taskText(id, fields), "utf8");
}

function makeTasksDir(tag, ids, fieldsOf = () => ({})) {
  const dir = makeTmpDir(`${tag}-tasks-`);
  for (const id of ids) writeTask(dir, id, fieldsOf(id));
  return dir;
}

function git(cwd, ...args) {
  const res = spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8" });
  assert.equal(res.status, 0, `git ${args.join(" ")} failed: ${res.stderr}`);
  return res.stdout.trim();
}

/** A configured workspace that declares a merge target — the topology the authority split lives in. */
function makeGitWorkspace(tag, { mergeTarget = "develop", seed = () => {} } = {}) {
  const root = makeTmpDir(`${tag}-ws-`);
  const tasksDir = path.join(root, "tasks");
  fs.mkdirSync(tasksDir, { recursive: true });
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(
    path.join(root, ".quay", "config.yml"),
    ["providers:", "  native:", "    enabled: true", "    tasks_dir: tasks", "loop:", `  merge_target: ${mergeTarget}`, ""].join("\n"),
    "utf8",
  );
  git(root, "init", "-q", "-b", mergeTarget);
  git(root, "config", "user.email", "snapshot@example.test");
  git(root, "config", "user.name", "snapshot fixture");
  seed(root, tasksDir);
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "seed");
  return { root, tasksDir };
}

/** The LIVE reading a caller would pass to the freeze: the store's own rows + the carrier reading. */
function readWorkspace(tasksDir) {
  const { tasks, malformed } = createStore(tasksDir).listWithMalformed({});
  const carrier = SNAPSHOT_CARRIER.readAuthorityCarrier(tasksDir, tasks.map((task) => String(task.id)));
  return { tasks, malformed, carrier };
}

function freeze(tasksDir, request, extra = {}) {
  const reading = extra.reading ?? readWorkspace(tasksDir);
  return SNAP.freezeDomainHistorySnapshot({
    root: extra.root ?? path.dirname(tasksDir),
    provider: extra.provider ?? "native",
    tasks: reading.tasks,
    malformed: reading.malformed ?? [],
    carrier: reading.carrier,
    request: { ...SNAP.DEFAULT_SNAPSHOT_REQUEST, ...request },
    // `extra.providerRead` is what the TRANSPORT said about the read (pages/total/paged) — a
    // separate input from the rows themselves, which is why it is not folded into `reading`.
    reading: extra.providerRead,
    tasksDir,
    now: extra.now,
  });
}

function assertOk(result) {
  assert.equal(result.ok, true, result.ok === false ? `${result.code}: ${result.reason}` : "freeze did not return a snapshot");
  return result.snapshot;
}

function assertRefused(result, code) {
  assert.equal(result.ok, false, `expected the named refusal ${code}, got a snapshot`);
  assert.equal(result.code, code, `expected ${code}, saw ${result.code}: ${result.reason}`);
  return result;
}

function assertVerified(snapshot) {
  const verified = SNAP.verifyDomainHistorySnapshot(snapshot);
  assert.equal(verified.state, "ok", `verification failed: ${JSON.stringify(verified.issues.slice(0, 5))}`);
  return verified.snapshot;
}

function taskById(snapshot, id) {
  const found = snapshot.tasks.find((task) => task.taskId === id);
  assert.ok(found, `task ${id} is not in the snapshot (ids: ${snapshot.tasks.map((t) => t.taskId).join(",")})`);
  return found;
}

/** A fake Provider client — the SAME `taskList` slice `readTaskSnapshot` consumes. */
function fakeClient(rows, { paged = true, pageSize = PLAN.REPORT_PLAN_PAGE_SIZE, malformed = [], throws = null } = {}) {
  const calls = [];
  return {
    calls,
    async taskList(filter = {}) {
      calls.push(filter);
      if (throws) throw new Error(throws);
      if (!paged) return { tasks: rows, malformed, paged: false, total: rows.length };
      const page = filter.page ?? 1;
      const size = filter.pageSize ?? pageSize;
      const totalPages = Math.max(1, Math.ceil(rows.length / size));
      return { tasks: rows.slice((page - 1) * size, page * size), malformed, paged: true, totalPages, total: rows.length };
    },
  };
}

function rowOf(id, { status = "ready", labels = ["gap"], dependsOn = null, body = bodyOf(), title = `${id} title`, goalAc = null } = {}) {
  return { id, title, status, labels, depends_on: dependsOn, goal_ac: goalAc, body };
}

// ══ A. CORPUS ════════════════════════════════════════════════════════════════════════════════

test("A1 all-tasks freezes EVERY task the Provider returns; paging is followed and nothing is cut", () => {
  const ids = Array.from({ length: 250 }, (_, index) => `T-${String(index + 1).padStart(3, "0")}`);
  // One task carries a THREE-character AC section: far below the extraction contract's floor. The
  // snapshot must KEEP it (a deferral is a decision about extraction, not permission to drop source).
  const shortBody = bodyOf({ ac: "ok" });
  const rows = ids.map((id) => rowOf(id, { body: id === "T-007" ? shortBody : bodyOf() }));
  const client = fakeClient(rows);

  const reading = PLAN.readTaskSnapshot(client);
  return reading.then((snapshot) => {
    assert.equal(snapshot.pages, 2, `readTaskSnapshot followed ${snapshot.pages} page(s), expected 2`);
    assert.equal(snapshot.tasks.length, 250);
    assert.equal(client.calls.length, 2, `the client was asked ${client.calls.length} time(s) — a paged Provider must be paged to the end`);
    const frozen = assertOk(
      SNAP.freezeDomainHistorySnapshot({
        root: makeTmpDir("a1-root-"),
        provider: "native",
        tasks: snapshot.tasks,
        malformed: snapshot.malformed,
        carrier: null,
        request: { mode: "all-tasks" },
        reading: { pages: snapshot.pages, total: snapshot.total, paged: true },
        tasksDir: null,
      }),
    );
    assert.equal(frozen.manifest.tasks.length, 250);
    assert.equal(frozen.manifest.providerRead.state, "paged");
    assert.ok(frozen.manifest.providerRead.diagnostics.some((d) => d.includes("pages=2")), "the paged read must be a named coverage fact");
    assertVerified(frozen);

    const short = taskById(frozen, "T-007");
    const shortSection = short.sections.find((section) => section.slot === "ac");
    assert.ok(shortSection, "the sub-floor AC section was DROPPED — a section-length floor is a hidden corpus cut");
    assert.equal(shortSection.state, "present");
    assert.equal(shortSection.contentSpan.excerpt, "ok\n", "the raw slice includes the authored line ending");
    // The extraction contract DEFERS it; the snapshot still CARRIES it. The two readings differ by
    // design, and the plan's `deferred` state proves the snapshot is the fuller one.
    const plan = SNAP.planFromFrozenSnapshot(frozen, { root: makeTmpDir("a1-plan-") });
    assert.ok(plan.sections.deferred >= 1, "the sub-floor section should be DEFERRED by the plan while remaining frozen in the snapshot");
    assert.equal(plan.snapshot.tasks, 250);
    assert.equal(plan.tasks.length, 250, "the plan's rows must cover every frozen task (no row budget unless asked)");
  });
});

test("A2 roots mode selects exactly the declared roots and refuses an absent/contradictory root", () => {
  const tasksDir = makeTasksDir("a2", ["T-1", "T-2", "T-3"]);
  const rootsOnly = assertOk(freeze(tasksDir, { mode: "roots", roots: ["T-2"] }));
  assert.deepEqual(rootsOnly.manifest.selection.resolvedIds, ["T-2"]);
  assert.deepEqual(rootsOnly.tasks.map((task) => task.taskId), ["T-2"]);
  assert.deepEqual(rootsOnly.manifest.selection.roots, ["T-2"]);
  assertVerified(rootsOnly);

  assertRefused(freeze(tasksDir, { mode: "roots", roots: ["T-NOPE"] }), "selection-root-absent");
  assertRefused(freeze(tasksDir, { mode: "roots", roots: ["T-1"], exclude: ["T-1"] }), "selection-root-excluded");
  assertRefused(freeze(tasksDir, { mode: "all-tasks", roots: ["T-1"] }), "request-invalid");
  assertRefused(freeze(tasksDir, { mode: "all-tasks", exclude: ["T-NOPE"] }), "selection-exclusion-unknown");
});

test("A3 closure follows depends_on to the declared depth, records its cut, and keeps absent edges distinct", () => {
  const tasksDir = makeTasksDir("a3", ["T-A", "T-B", "T-C", "T-D", "T-NOEDGE"], (id) => {
    if (id === "T-A") return { dependsOn: ["T-B", "T-MISSING"] };
    if (id === "T-B") return { dependsOn: ["T-C"] };
    if (id === "T-NOEDGE") return { dependsOn: null };
    return {};
  });

  const depthOne = assertOk(freeze(tasksDir, { mode: "closure", roots: ["T-A"], includeDependencies: true, depth: 1 }));
  assert.deepEqual(depthOne.manifest.selection.resolvedIds, ["T-A", "T-B"], "depth=1 is the root plus one hop");
  assert.deepEqual(depthOne.manifest.danglingDependencies, [{ taskId: "T-A", dependency: "T-MISSING" }]);
  assert.equal(depthOne.manifest.selection.closure.depth, 1);
  assertVerified(depthOne);

  const unbounded = assertOk(freeze(tasksDir, { mode: "closure", roots: ["T-A"], includeDependencies: true, depth: null }));
  assert.deepEqual(unbounded.manifest.selection.resolvedIds, ["T-A", "T-B", "T-C"]);

  const cut = assertOk(freeze(tasksDir, { mode: "closure", roots: ["T-A"], includeDependencies: true, depth: null, exclude: ["T-B"] }));
  assert.deepEqual(cut.manifest.selection.resolvedIds, ["T-A"]);
  assert.deepEqual(cut.manifest.selection.exclusions.map((x) => x.id), ["T-B"]);
  assert.ok(
    cut.manifest.diagnostics.some((d) => d.startsWith("closure-cut-by-exclusion=1")),
    `the pruned closure must SAY it was cut: ${JSON.stringify(cut.manifest.diagnostics)}`,
  );

  // `depends_on: null` (absent) and `depends_on: []` (declared empty) are different sources; neither
  // is an edge, but the freeze must not turn absent into empty.
  const noEdge = assertOk(freeze(tasksDir, { mode: "roots", roots: ["T-NOEDGE"] }));
  assert.equal(taskById(noEdge, "T-NOEDGE").dependsOn.value, null);
  assert.equal(taskById(noEdge, "T-NOEDGE").dependsOn.authority, "unknown");
});

test("A4 a display window is carried but never filters; a clock never moves the content address", () => {
  const tasksDir = makeTasksDir("a4", ["T-1", "T-2", "T-3"]);
  const plain = assertOk(freeze(tasksDir, { mode: "all-tasks" }));
  const windowed = assertOk(
    freeze(tasksDir, { mode: "all-tasks", displayWindow: { from: "2026-01-01T00:00:00Z", to: "2026-01-02T00:00:00Z", basis: "task.createdAt" } }),
  );
  assert.deepEqual(windowed.manifest.selection.resolvedIds, plain.manifest.selection.resolvedIds, "a display window must not remove a task from the corpus");
  assert.equal(windowed.manifest.selection.displayWindow.affectsCorpus, false);
  assert.equal(windowed.manifest.tasks.length, 3);
  assert.equal(windowed.snapshotId, plain.snapshotId, "a display preference must not move the content address");
  // The display block is the ONE place a presentation preference lives — and it is visibly inert.
  assert.equal(windowed.manifest.display.window.affectsCorpus, false);
  assert.ok(windowed.manifest.display.diagnostics.some((d) => d.includes("affectsCorpus=false")));
  assert.ok(!windowed.manifest.diagnostics.some((d) => d.startsWith("display-window:")), "display facts must not sit among the corpus diagnostics");

  // `now` is a TOP-LEVEL freeze option (the clock is not part of the request/presentation shape),
  // so it goes through `extra` — putting it in `request` would leave the injected clock unused and
  // this arm would compare two readings of the same wall-clock millisecond.
  const early = assertOk(freeze(tasksDir, { mode: "all-tasks" }, { now: () => new Date("2026-01-01T00:00:00Z") }));
  const late = assertOk(freeze(tasksDir, { mode: "all-tasks" }, { now: () => new Date("2026-06-01T00:00:00Z") }));
  assert.equal(late.snapshotId, early.snapshotId, "re-freezing an unchanged store at a later instant is the SAME input");
  assert.notEqual(late.manifest.observedThrough, early.manifest.observedThrough, "…while the observation instant is still recorded");
  assertVerified(late);
});

test("A5 an empty corpus is evaluated-zero; an unconnected family is unimported; a bodyless read FAILS", () => {
  const emptyDir = makeTasksDir("a5-empty", []);
  const empty = assertOk(freeze(emptyDir, { mode: "all-tasks" }));
  const taskCoverage = empty.manifest.sources.find((source) => source.source === "task");
  assert.equal(taskCoverage.state, "evaluated-zero");
  assert.equal(taskCoverage.recordCount, 0);
  const families = empty.manifest.sources.filter((source) => source.source !== "task");
  assert.equal(families.length, 5, `expected the five non-task families, saw ${families.map((f) => f.source).join(",")}`);
  for (const family of families) {
    assert.equal(family.state, "unimported", `${family.source} must read unimported (no collector ships for it in this slice)`);
    assert.equal(family.recordCount, null, `${family.source} must NOT carry a zero count — 未采集 不是 测到零`);
    assert.ok(family.diagnostics.length > 0, `${family.source} must name why it is not read`);
  }

  // A Provider that hands back rows with NO body is a READ FAILURE, not an empty corpus.
  const bodiless = SNAP.freezeDomainHistorySnapshot({
    root: makeTmpDir("a5-bodiless-"),
    provider: "native",
    tasks: [rowOf("T-1", { body: "" }), rowOf("T-2", { body: "" })],
    malformed: [],
    carrier: null,
    request: { mode: "all-tasks" },
    tasksDir: null,
  });
  assertRefused(bodiless, "provider-read-failed");
});

// ══ B. AUTHORITY ═════════════════════════════════════════════════════════════════════════════

const REF_BODY = bodyOf({ proposal: "ref-proposal text", plan: "ref-plan text", ac: "ref-ac text", dod: "ref-dod text" });
const WORKTREE_BODY = bodyOf({ proposal: "worktree-proposal text", plan: "worktree-plan text", ac: "worktree-ac text", dod: "worktree-dod text" });

function divergentWorkspace(tag) {
  const space = makeGitWorkspace(tag, {
    seed: (_root, tasksDir) => {
      writeTask(tasksDir, "T-1", { status: "ready", labels: ["gap"], dependsOn: null, goalAc: "AC-1102", body: REF_BODY, title: "ref title" });
      writeTask(tasksDir, "T-2", { status: "ready", labels: ["gap"], dependsOn: null, body: bodyOf(), title: "T-2 title" });
    },
  });
  // The working tree now DIVERGES from the ref on status, body, labels and depends_on.
  writeTask(space.tasksDir, "T-1", { status: "done", labels: ["gap", "worktree-only"], dependsOn: ["T-2"], goalAc: "AC-1102", body: WORKTREE_BODY, title: "ref title" });
  return space;
}

test("B1 split authority: status from the merge-target ref, body/labels/deps from the working tree", () => {
  const space = divergentWorkspace("b1");
  const snapshot = assertOk(freeze(space.tasksDir, { mode: "all-tasks" }));
  const task = taskById(snapshot, "T-1");

  // status: the REF's value (the store's read face serves it), with its own provenance.
  const refStatus = spawnSync("git", ["-C", space.root, "show", "develop:tasks/T-1.md"], { encoding: "utf8" }).stdout;
  assert.match(refStatus, /^status: ready$/m);
  assert.equal(task.status.value, "ready", "status must come from the merge-target ref, NOT the working tree's `done`");
  assert.equal(task.status.authority, "ref");
  assert.equal(task.status.carrier, "merge-target-ref");
  assert.equal(task.status.state, "ref");
  // Field hashes are canonical-JSON hashes of the VALUE (the body is the one raw-bytes exception).
  assert.equal(task.status.hash, sha256Hex(JSON.stringify("ready")));
  // …and the working tree's status is still READABLE as the other side of the comparison.
  assert.equal(task.status.refVsWorktree, "disagree");
  assert.match(fs.readFileSync(path.join(space.tasksDir, "T-1.md"), "utf8"), /^status: done$/m);

  // body/labels/deps: the WORKING TREE's values (the only carrier that carries them), each labelled.
  assert.equal(task.body.value, WORKTREE_BODY);
  assert.equal(task.body.authority, "worktree");
  assert.equal(task.body.state, "worktree");
  assert.equal(task.body.hash, sha256Hex(WORKTREE_BODY));
  assert.equal(task.body.refVsWorktree, "disagree");
  assert.deepEqual(task.dependsOn.value, ["T-2"]);
  assert.equal(task.dependsOn.authority, "worktree");
  // The ref declared NO depends_on, so this is 缺值 vs a value — `not-evaluated`, NOT 「不一致」.
  assert.equal(task.dependsOn.refVsWorktree, "not-evaluated");
  assert.equal(task.dependsOn.state, "worktree");
  assert.deepEqual(task.labels.value, ["gap", "worktree-only"]);
  assert.equal(task.labels.refVsWorktree, "disagree");
  assert.equal(task.goalAc.value, "AC-1102");
  assert.equal(task.goalAc.authority, "worktree");
  assert.equal(task.goalAc.refVsWorktree, "agree", "goal_ac did not diverge, so the two carriers agree");

  // The ref commit is recorded as PROVENANCE (not as a claim that the whole row came from it).
  assert.equal(snapshot.manifest.authority.carrierState, "ref-authoritative");
  assert.equal(snapshot.manifest.authority.refSha, git(space.root, "rev-parse", "develop"));
  assert.equal(snapshot.manifest.authority.byField.find((entry) => entry.field === "status").authority, "ref");
  assert.equal(snapshot.manifest.authority.byField.find((entry) => entry.field === "body").authority, "worktree");

  // The Provider's OWN read-face marker agrees with our per-field reading (one reader, no drift).
  const live = readWorkspace(space.tasksDir).tasks.find((row) => row.id === "T-1");
  assert.equal(live.readFrom, "merge-target:develop");
  assert.equal(live.status, "ready");

  // The frozen sections are the WORKING TREE's (the carrier the body came from) — not the ref's.
  const proposal = task.sections.find((section) => section.slot === "proposal");
  assert.equal(proposal.contentSpan.excerpt, "worktree-proposal text\n");
  assertVerified(snapshot);
});

test("B2 the explicit consistent-ref mode freezes every field from the ref", () => {
  const space = divergentWorkspace("b2");
  const snapshot = assertOk(freeze(space.tasksDir, { mode: "all-tasks", authorityMode: "ref" }));
  const task = taskById(snapshot, "T-1");
  assert.equal(snapshot.manifest.authority.mode, "ref");
  // Every field the REF actually carries reads from the ref; a field the ref does not carry reads
  // as UNKNOWN (the contract's rule: value=null ⇔ authority=unknown) — never from the working tree.
  for (const field of ["title", "status", "labels", "goalAc", "body"]) {
    assert.equal(task[field].authority, "ref", `${field} must come from the ref in ref mode`);
    assert.equal(task[field].carrier, "merge-target-ref");
  }
  assert.equal(task.body.value, REF_BODY, "ref mode must freeze the REF body, not the working tree's");
  assert.equal(task.dependsOn.value, null, "the ref declared no depends_on — absent, ⛔ not the working tree's [T-2]");
  assert.equal(task.dependsOn.authority, "unknown");
  assert.equal(task.dependsOn.state, "absent-in-ref");
  assert.deepEqual(task.labels.value, ["gap"]);
  assert.equal(task.status.value, "ready");
  assertVerified(snapshot);
});

test("B3 a task absent from the ref has NO ref status (never the working tree's, never `todo`)", () => {
  const space = divergentWorkspace("b3");
  writeTask(space.tasksDir, "T-NEW", { status: "todo", labels: ["gap"], body: bodyOf(), title: "unpropagated" });
  const snapshot = assertOk(freeze(space.tasksDir, { mode: "all-tasks" }));
  const fresh = taskById(snapshot, "T-NEW");
  assert.equal(fresh.status.value, null, "a task the ref does not carry has NO authoritative status");
  assert.equal(fresh.status.authority, "unknown");
  assert.equal(fresh.status.state, "absent-on-merge-target");
  assert.equal(fresh.status.carrier, "none");
  assert.equal(fresh.status.refVsWorktree, "not-evaluated");
  assert.equal(fresh.body.value, bodyOf(), "its body is still readable from the working tree, labelled as such");
  assert.equal(fresh.body.authority, "worktree");
  // The store's own read face says exactly the same thing — one ruling, two surfaces.
  assert.equal(readWorkspace(space.tasksDir).tasks.find((row) => row.id === "T-NEW").readFrom, "absent-on-merge-target");
  assert.ok(snapshot.manifest.diagnostics.some((d) => d.includes("absent-on-merge-target=1")));
  assertVerified(snapshot);
});

test("B4 ref mode without a readable merge-target carrier is refused by name (never degraded)", () => {
  const plain = makeTasksDir("b4", ["T-1"]);
  assertRefused(freeze(plain, { mode: "all-tasks", authorityMode: "ref" }), "ref-mode-without-ref");

  // A workspace that DECLARES a ref which cannot resolve is ALSO not degraded: the split reading
  // keeps status unknown (a declared-but-unreadable authority is not the working tree's).
  const space = makeGitWorkspace("b4-declared", { seed: (_root, tasksDir) => writeTask(tasksDir, "T-1", { status: "ready" }) });
  fs.writeFileSync(
    path.join(space.root, ".quay", "config.yml"),
    ["providers:", "  native:", "    enabled: true", "    tasks_dir: tasks", "loop:", "  merge_target: ref-that-does-not-exist", ""].join("\n"),
    "utf8",
  );
  const carrier = SNAPSHOT_CARRIER.readAuthorityCarrier(space.tasksDir, ["T-1"]);
  assert.equal(carrier.state, "not-evaluated", `the declared-but-missing ref must read not-evaluated (saw ${carrier.state})`);
  assert.equal(carrier.refFiles, null, "an unreadable ref must not be filled in with the working tree");
  const split = assertOk(freeze(space.tasksDir, { mode: "all-tasks" }));
  assert.equal(split.manifest.authority.carrierState, "ref-not-evaluated");
  assert.equal(taskById(split, "T-1").status.value, null);
  assert.equal(taskById(split, "T-1").status.state, "ref-not-evaluated");
  assert.equal(split.manifest.complete, false, "a snapshot missing its authoritative status is INCOMPLETE");
});

// ══ C. THE PLAN IS BOUND; THE SOURCE CANNOT CHANGE UNDER IT ═════════════════════════════════

test("C1 an unchanged source executes EXACTLY the frozen plan; an edit rejects or explicitly replans", () => {
  const space = divergentWorkspace("c1");
  const frozen = assertOk(freeze(space.tasksDir, { mode: "all-tasks" }));
  const plan = SNAP.planFromFrozenSnapshot(frozen, { root: space.root });
  const bound = SNAP.bindPlanToSnapshot(frozen, plan);
  assert.equal(bound.ok, true, bound.ok === false ? `${bound.code}: ${bound.reason}` : "bind failed");
  assert.match(bound.fingerprint, /^fp:[0-9a-f]{64}$/);
  assert.equal(bound.snapshot.planBinding.state, "bound");
  assert.equal(bound.snapshot.planBinding.manifestHash, bound.snapshot.manifestHash);
  assertVerified(bound.snapshot);

  const unchanged = SNAP.resolveExecution({
    root: space.root,
    accepted: bound.snapshot,
    planFingerprint: bound.fingerprint,
    current: readWorkspace(space.tasksDir),
    tasksDir: space.tasksDir,
  });
  assert.equal(unchanged.state, "execute-frozen", JSON.stringify(unchanged).slice(0, 400));
  // "Exactly the frozen plan": the rows handed to execution are the ACCEPTED ones, hash-identical.
  assert.deepEqual(unchanged.tasks.map((t) => [t.taskId, t.recordHash]), bound.snapshot.tasks.map((t) => [t.taskId, t.recordHash]));

  // ── a source edit between plan and execution ──────────────────────────────────────────────
  writeTask(space.tasksDir, "T-2", { status: "ready", labels: ["gap"], dependsOn: null, body: bodyOf({ ac: "edited acceptance text" }), title: "T-2 title" });
  const rejected = SNAP.resolveExecution({
    root: space.root,
    accepted: bound.snapshot,
    planFingerprint: bound.fingerprint,
    current: readWorkspace(space.tasksDir),
    tasksDir: space.tasksDir,
  });
  assert.equal(rejected.state, "rejected");
  assert.equal(rejected.code, "source-changed");
  assert.equal(rejected.required, "explicit-replan");
  assert.deepEqual(rejected.changes.map((c) => `${c.taskId}:${c.kind}:${c.field ?? ""}`), ["T-2:field-changed:body", "T-2:section-changed:sections"]);

  const replanned = SNAP.resolveExecution({
    root: space.root,
    accepted: bound.snapshot,
    planFingerprint: bound.fingerprint,
    current: readWorkspace(space.tasksDir),
    tasksDir: space.tasksDir,
    onSourceChange: "replan",
  });
  assert.equal(replanned.state, "replanned");
  assert.notEqual(replanned.snapshot.snapshotId, bound.snapshot.snapshotId, "a replan is a NEW artifact, never an in-place refreeze");
  assert.equal(replanned.previous.snapshotId, bound.snapshot.snapshotId);
  // The OLD plan does not carry over to the new snapshot: it was verified against other bytes.
  const stale = SNAP.bindPlanToSnapshot(replanned.snapshot, plan);
  assert.equal(stale.ok, false);
  assert.equal(stale.code, "plan-source-mismatch");
  assert.ok(stale.mismatches.some((m) => m.startsWith("task:T-2")));
  // …and an unbound snapshot cannot be executed at all.
  const unbound = SNAP.resolveExecution({
    root: space.root,
    accepted: replanned.snapshot,
    planFingerprint: bound.fingerprint,
    current: readWorkspace(space.tasksDir),
    tasksDir: space.tasksDir,
  });
  assert.equal(unbound.state, "rejected");
  assert.equal(unbound.code, "plan-not-bound");
});

test("C2 a ref-side status change is a source change (authority provenance is inside the address)", () => {
  const space = makeGitWorkspace("c2", {
    seed: (_root, tasksDir) => writeTask(tasksDir, "T-1", { status: "ready", labels: ["gap"], body: bodyOf() }),
  });
  const frozen = assertOk(freeze(space.tasksDir, { mode: "all-tasks" }));
  const plan = SNAP.planFromFrozenSnapshot(frozen, { root: space.root });
  const bound = SNAP.bindPlanToSnapshot(frozen, plan);
  assert.equal(bound.ok, true, bound.ok === false ? `${bound.code}: ${bound.reason}` : "bind failed");
  assert.equal(taskById(bound.snapshot, "T-1").status.value, "ready");

  // The working tree is untouched; only the REF moves. A snapshot that froze "status from the ref"
  // must see it.
  writeTask(space.tasksDir, "T-1", { status: "done", labels: ["gap"], body: bodyOf() });
  git(space.root, "add", "-A");
  git(space.root, "commit", "-q", "-m", "status: ready -> done on the ref");
  const decision = SNAP.resolveExecution({
    root: space.root,
    accepted: bound.snapshot,
    planFingerprint: bound.fingerprint,
    current: readWorkspace(space.tasksDir),
    tasksDir: space.tasksDir,
  });
  assert.equal(decision.state, "rejected");
  assert.equal(decision.code, "source-changed");
  assert.deepEqual(decision.changes.map((c) => `${c.taskId}:${c.field}`), ["T-1:status"]);
});

// ══ D. READINGS THAT MUST NOT COLLAPSE ═══════════════════════════════════════════════════════

test("D1 a malformed task file is a PARTIAL reading — never advertised as complete analysis", () => {
  const tasksDir = makeTasksDir("d1", ["T-1", "T-2"]);
  fs.writeFileSync(path.join(tasksDir, "T-BAD.md"), "---\nthis: [is not: valid\n---\nbody\n", "utf8");
  const snapshot = assertOk(freeze(tasksDir, { mode: "all-tasks" }));
  assert.equal(snapshot.tasks.length, 2, "the parseable tasks are still frozen");
  const coverage = snapshot.manifest.sources.find((source) => source.source === "task");
  assert.equal(coverage.state, "truncated");
  assert.equal(coverage.recordCount, 2);
  assert.equal(coverage.omitted, 1);
  assert.equal(snapshot.manifest.malformed.length, 1);
  assert.equal(snapshot.manifest.complete, false, "an incomplete read must say so");
  assert.ok(coverage.diagnostics.some((d) => d.includes("T-BAD")), "the malformed file must be NAMED");
  // Integrity is still verifiable; the INCOMPLETENESS is a fact of the artifact, not a hash failure.
  assertVerified(snapshot);
});

test("D2 an unreadable provider and an unpaged transport are NAMED, never an empty success", async () => {
  await assert.rejects(() => PLAN.readTaskSnapshot(fakeClient([rowOf("T-1")], { throws: "provider exploded" })), /provider exploded/);

  const rows = [rowOf("T-1"), rowOf("T-2")];
  const reading = await PLAN.readTaskSnapshot(fakeClient(rows, { paged: false }));
  assert.equal(reading.pages, 1);
  const snapshot = assertOk(
    SNAP.freezeDomainHistorySnapshot({
      root: makeTmpDir("d2-root-"),
      provider: "native",
      tasks: reading.tasks,
      malformed: reading.malformed,
      carrier: null,
      request: { mode: "all-tasks" },
      reading: { pages: reading.pages, total: reading.total, paged: false },
      tasksDir: null,
    }),
  );
  assert.equal(snapshot.manifest.providerRead.state, "single-response");
  assert.ok(snapshot.manifest.providerRead.diagnostics.some((d) => d.includes("ONE response")));
  // No paging happened — and the artifact does not pretend otherwise.
  assert.equal(snapshot.manifest.tasks.length, 2);
});

test("D3 hostile and cross-scope locators are refused BEFORE any read", () => {
  const tasksDir = makeTasksDir("d3", ["T-1"]);
  const hostile = ["../evil", "/etc/passwd", "file:///tmp/x", "~/.ssh/id_rsa", "a\u0000b", "a/b", "*"];
  for (const id of hostile) {
    const reading = SNAP.inspectTaskLocator(id);
    assert.equal(reading.state, "refused", `${JSON.stringify(id)} was accepted as a locator`);
    assert.ok(reading.code, `${JSON.stringify(id)} was refused with no named code`);
  }
  assert.equal(SNAP.inspectTaskLocator("").code, "locator-ref-empty");
  const refused = SNAP.freezeDomainHistorySnapshot({
    root: makeTmpDir("d3-root-"),
    provider: "native",
    tasks: [rowOf("T-1")],
    malformed: [],
    carrier: null,
    request: { mode: "roots", roots: ["../evil"] },
    tasksDir,
  });
  assertRefused(refused, "locator-refused");

  // A symlinked task file that points OUTSIDE the store is a path escape even though the id is clean.
  const escapeTarget = path.join(makeTmpDir("d3-target-"), "elsewhere.md");
  fs.writeFileSync(escapeTarget, taskText("S-NEAK"), "utf8");
  fs.symlinkSync(escapeTarget, path.join(tasksDir, "S-NEAK.md"));
  const reading = SNAP.inspectTaskFileLocator("S-NEAK", tasksDir);
  assert.equal(reading.state, "refused");
  assert.equal(reading.code, "locator-symlink-escape");
  assertRefused(freeze(tasksDir, { mode: "all-tasks" }), "locator-refused");

  // …while the file-surface predicates on a provider WITH NO filesystem store are NOT-EVALUATED,
  // which the manifest states instead of letting them read as passing.
  const noSurface = SNAP.freezeDomainHistorySnapshot({
    root: makeTmpDir("d3-nosurface-"),
    provider: "github",
    tasks: [rowOf("T-1")],
    malformed: [],
    carrier: null,
    request: { mode: "all-tasks" },
    tasksDir: null,
  });
  assert.equal(noSurface.ok, true);
  assert.equal(noSurface.snapshot.manifest.authority.locatorSurface, "not-applicable");
  assert.ok(noSurface.snapshot.manifest.diagnostics.some((d) => d.startsWith("locator-file-surface:not-evaluated")));

  // CROSS-SCOPE: the projection's locators carry the snapshot's own scope, and the SHIPPING
  // contract judge refuses the same projection when it claims a foreign workspace.
  const tasksDir2 = makeTasksDir("d3-scope", ["T-1"]);
  const snapshot = assertOk(freeze(tasksDir2, { mode: "all-tasks" }));
  const task = taskById(snapshot, "T-1");
  const clock = { basis: "observed", precision: "second", at: snapshot.manifest.observedThrough, interval: null };
  const own = SNAP.snapshotTaskSemantics(task, { workspaceScope: snapshot.manifest.workspaceScope, observedAt: clock });
  assert.ok(own.evidence.every((ref) => ref.locator.workspaceScope === snapshot.manifest.workspaceScope));
  const issues = [];
  CONTRACT.validateTaskSemanticsItem(own, "probe", "ws:ffffffffffffffff", issues);
  assert.ok(issues.some((issue) => issue.code === "evidence-scope-mismatch"), `a cross-scope claim must be refused by name: ${JSON.stringify(issues.map((i) => i.code))}`);
});

// ══ E. RAW SPANS vs CANONICAL CONTENT ═══════════════════════════════════════════════════════

test("E1 spans are the authored bytes (CRLF + 中文); canonical text is kept BESIDE them, never as them", () => {
  const crlfBody = "## Proposal\r\n提案行 one\r\n\r\n## Plan\r\nplán\r\n\r\n## Acceptance Criteria\r\n验收 ac\r\n\r\n## Definition of Done\r\ndone\r\n";
  const tasksDir = makeTasksDir("e1", ["T-1"], () => ({ body: crlfBody }));
  const snapshot = assertOk(freeze(tasksDir, { mode: "all-tasks" }));
  const task = taskById(snapshot, "T-1");
  const proposal = task.sections.find((section) => section.slot === "proposal");
  assert.equal(proposal.contentSpan.excerpt, "提案行 one\r\n", "the excerpt must be the AUTHORED slice (CRLF preserved), not a normalized copy");
  assert.equal(proposal.contentSpan.rawHash, sha256Hex("提案行 one\r\n"));
  assert.equal(proposal.contentSpan.excerptHash, sha256Hex("提案行 one\r\n"));
  // The same slice, canonicalized: DIFFERENT bytes, SAME identity as the extraction contract reports.
  assert.equal(proposal.canonicalContent, "提案行 one");
  assert.notEqual(proposal.canonicalContent, proposal.contentSpan.excerpt);
  assert.equal(proposal.contentHash, `sha256:${sha256Hex("## Proposal\n提案行 one")}`);
  // …and the raw offsets point INTO the frozen body, so any reader can re-derive the excerpt.
  const frozenBody = task.body.value;
  assert.equal(frozenBody.slice(proposal.contentSpan.start, proposal.contentSpan.end), proposal.contentSpan.excerpt);
  assertVerified(snapshot);

  // A "canonicalized as raw" forgery is refused: the excerpt no longer occupies its own span.
  const forged = JSON.parse(JSON.stringify(snapshot));
  const forgedSection = forged.tasks[0].sections.find((section) => section.slot === "proposal");
  forgedSection.contentSpan.excerpt = forgedSection.canonicalContent;
  forgedSection.contentSpan.excerptHash = sha256Hex(forgedSection.canonicalContent);
  forgedSection.contentSpan.rawHash = sha256Hex(forgedSection.canonicalContent);
  const forgedVerdict = SNAP.verifyDomainHistorySnapshot(forged);
  assert.equal(forgedVerdict.state, "invalid");
  assert.ok(forgedVerdict.issues.some((issue) => issue.code === "span-excerpt-mismatch" || issue.code === "span-hash-mismatch"));
});

test("E2 repeated headings get distinct occurrences; unregistered headings are kept with spans", () => {
  const repeated = [
    "## Proposal", long("proposal"), "",
    "## Plan", long("plan"), "",
    "## Acceptance Criteria", "first AC pass", "",
    "## Acceptance Criteria", "second AC pass", "",
    "## Definition of Done", long("dod"), "",
    "## Notes And Asides", "an unregistered heading nobody's shape declares", "",
  ].join("\n");
  const tasksDir = makeTasksDir("e2", ["T-1"], () => ({ body: repeated }));
  const snapshot = assertOk(freeze(tasksDir, { mode: "all-tasks" }));
  const task = taskById(snapshot, "T-1");
  const acs = task.sections.filter((section) => section.slot === "ac");
  assert.equal(acs.length, 2, "both AC instances must be frozen");
  assert.deepEqual(acs.map((section) => section.occurrence), [0, 1]);
  assert.notEqual(acs[0].contentHash, acs[1].contentHash, "the two instances are different content");
  assert.deepEqual(acs.map((section) => section.contentSpan.excerpt), ["first AC pass\n", "second AC pass\n"]);
  const unmapped = task.sections.filter((section) => section.state === "unrecognized");
  assert.equal(unmapped.length, 1);
  assert.equal(unmapped[0].heading, "Notes And Asides");
  assert.equal(unmapped[0].slot, null);
  assert.equal(unmapped[0].contentSpan.excerpt, "an unregistered heading nobody's shape declares\n");
  assert.deepEqual(task.unmappedHeadings, ["Notes And Asides"]);
  // The contract's section view has no slot for it, so the projection omits it THERE — while the
  // snapshot (the lossless artifact) keeps it.
  const clock = { basis: "observed", precision: "second", at: snapshot.manifest.observedThrough, interval: null };
  const projected = SNAP.snapshotTaskSemantics(task, { workspaceScope: snapshot.manifest.workspaceScope, observedAt: clock });
  assert.equal(projected.sections.filter((section) => section.slot === "ac").length, 1, "the contract view has no occurrence axis — one row per (slot, heading)");
  const issues = [];
  CONTRACT.validateTaskSemanticsItem(projected, "probe", snapshot.manifest.workspaceScope, issues);
  assert.deepEqual(issues, [], "the projection must satisfy the shipping contract judge");
  assertVerified(snapshot);
});

// ══ F. ANTI-ROLLBACK ═════════════════════════════════════════════════════════════════════════

test("F1 the legacy claims snapshot/schema/latest/default are unchanged, and no collector is advertised", () => {
  assert.equal(SNAPSHOT_CARRIER.REPORT_SNAPSHOT_SCHEMA, "quay-report-snapshot/v1");
  assert.equal(SNAPSHOT_CARRIER.REPORT_LAYOUT.latestFile, path.join(".quay", "reports", "latest.json"));
  assert.equal(CONTRACT.DEFAULT_ANALYSIS_KIND, "report-claims");
  assert.equal(CONTRACT.ANALYSIS_KINDS[0], "report-claims");

  // The legacy freeze path still produces its own content address, unchanged by the span extension.
  const reading = {
    tasks: [{ id: "T-1", title: "t", status: "ready", labels: ["gap"], depends_on: null, body: bodyOf() }],
    malformed: [],
    provider: "native",
  };
  const at = () => new Date("2026-12-30T00:00:00Z");
  const root = makeTmpDir("f1-root-");
  const frozen = SNAPSHOT_CARRIER.freezeTaskReading(reading, { root, now: at });
  assert.equal(SNAPSHOT_CARRIER.isIntactSnapshot(frozen), true);
  const expectedId = SNAPSHOT_CARRIER.computeSnapshotId({ provider: reading.provider, tasks: frozen.tasks, malformed: [] });
  assert.equal(frozen.snapshotId, expectedId);
  const written = SNAPSHOT_CARRIER.writeFrozenSnapshot(root, frozen);
  assert.equal(written.created, true);
  const readBack = SNAPSHOT_CARRIER.readFrozenSnapshot(root, frozen.snapshotId);
  assert.equal(readBack.state, "ok");
  assert.equal(readBack.snapshot.tasks[0].body, bodyOf());

  // The shipped capability advertisement is UNCHANGED: the domain snapshot collector does NOT
  // register itself, so `run`/`publish` still read unsupported and every source family unimported.
  const capabilities = CAPABILITIES.buildCapabilitiesDocument();
  assert.equal(capabilities.ok, true);
  const domain = capabilities.document.kinds.find((kind) => kind.kind === "domain-history");
  assert.equal(domain.operations.find((op) => op.operation === "run").state, "unsupported");
  assert.ok(domain.sources.every((source) => !source.state.startsWith("evaluated")), "no source family may be advertised as collected");
});

// F2 — the criterion is RE-RUN, and its two direction readings are READ (not assumed). The failure
// this closes is not a wrong assertion but an UNRUN one: `scripts/analysis/domain-history-snapshot.mjs`
// asserted that `snapshot.ts` carried ONE `report/report-snapshot.ts` edge; AC-1103 moved the
// carrier SHAPE to `semantic/carrier-types.ts` two commits later, and no test / CI job / sibling AC
// ever executed the checker again. Exit 0 here is therefore a claim about the SHIPPING tree on
// every run of this suite, and the arm's injected controls are asserted as DETECTED so a predicate
// that reports nothing cannot read as green.
test("F2 the AC-1102 criterion is re-run here: `--check` exits 0 with both dependency-direction readings", () => {
  const run = spawnSync(process.execPath, ["--no-warnings", CRITERION, "--check", "--json"], { encoding: "utf8", timeout: 240_000 });
  assert.equal(run.status, 0, `the criterion must exit 0 on the real tree (stdout:\n${run.stdout}\nstderr:\n${run.stderr})`);
  const doc = JSON.parse(run.stdout);
  assert.equal(doc.evaluated, true, `evaluated must be true (summary ${JSON.stringify(doc.summary)})`);
  assert.equal(doc.summary.fail, 0, JSON.stringify(doc.arms.filter((arm) => arm.state !== "pass")));
  assert.equal(doc.summary.notEvaluated, 0, JSON.stringify(doc.arms.filter((arm) => arm.state === "not-evaluated")));

  const arm = doc.arms.find((entry) => entry.arm === "ANTIROLLBACK");
  assert.ok(arm, `the ANTIROLLBACK arm must be reported (arms: ${doc.arms.map((a) => a.arm).join(", ")})`);
  assert.equal(arm.state, "pass", arm.detail);

  // reading ① — edges INTO the report LAYER, counted by RESOLVED PATH. 0 is the invariant: the
  // dependency runs report → semantic/domain-history, so a type edge back would close a directory
  // cycle (`packages/quay/test/directory-cycle.test.mjs`).
  assert.equal(arm.reportLayerEdges, 0, `expected 0 report-layer edges, saw ${JSON.stringify(arm.reportLayerEdgeSpecs)}`);
  // path, not text — the semantic leaf `../report-plan.ts` must NOT be read as a report edge.
  assert.deepEqual(
    arm.pathNotSubstring,
    { spec: "../report-plan.ts", resolved: "packages/quay/src/semantic/report-plan.ts", reportLayer: false },
    "the predicate must resolve specifiers, not match the substring /report/",
  );
  // reading ② — the carrier SHAPE is REUSED from the semantic leaf.
  assert.equal(arm.carrierShapeSource, "packages/quay/src/semantic/carrier-types.ts");
  assert.match(String(arm.carrierShapeImport), /\bAuthorityCarrier\b/, "the SHAPE itself, not just the path, must be imported");
  // The arm's OWN injected controls, asserted as DETECTED: old report edge → named red, local
  // carrier shape → named red, unresolvable specifier → named unreadable (硬规则 3b).
  assert.deepEqual(arm.controls, {
    injectedOldReportEdgeNamed: true,
    unresolvableSpecifierReadAsUnreadable: true,
    localCarrierShapeNamedRed: true,
  });
  // And the detail line carries BOTH readings by name, so a reader sees WHY it is green.
  assert.match(arm.detail, /edges into packages\/quay\/src\/report\/ = 0/);
  assert.match(arm.detail, /carrier SHAPE source = packages\/quay\/src\/semantic\/carrier-types\.ts/);
});

// ══ G. Q2 COUNTEREXAMPLES (independent refutation, 2026-12-30) ════════════════════════════════
//
// Each arm below is one of the three counterexamples the parent recorded in the task's
// `## Independent Snapshot Refutation Evidence`, and each has BOTH a positive arm (the corrected
// reading) and a negative arm (the defect is DETECTED, not merely absent). They belong to the
// original Q2 scope (provenance / provider-read completeness / dependency closure) — no new
// acceptance item, mechanism or threshold.

/** A Provider with NO filesystem store: `carrier: null`, no `tasksDir`, rows only. */
function freezeProviderOnly(rows, request, reading) {
  return SNAP.freezeDomainHistorySnapshot({
    root: makeTmpDir("g-provider-"),
    provider: "github",
    tasks: rows,
    malformed: [],
    carrier: null,
    request,
    reading,
    tasksDir: null,
  });
}

/** A deep clone with the manifest hash and snapshot id RECOMPUTED, so a forged document is
 *  internally hash-consistent and only a SEMANTIC check can catch it. */
function forgeConsistently(snapshot, mutate) {
  const doc = JSON.parse(JSON.stringify(snapshot));
  mutate(doc);
  doc.manifestHash = SNAP.computeManifestHash(doc.manifest);
  doc.snapshotId = SNAP.computeSnapshotId({ manifestHash: doc.manifestHash, tasks: doc.tasks });
  return doc;
}

function codesOf(verdict) {
  return verdict.issues.map((issue) => issue.code);
}

test("G1 a provider with no filesystem surface freezes PROVIDER provenance, never a fabricated worktree/ref", () => {
  const snapshot = assertOk(freezeProviderOnly([rowOf("P-1"), rowOf("P-2")], { mode: "all-tasks" }));
  const p1 = taskById(snapshot, "P-1");
  // Every non-ref field names the DERIVED source it actually came from.
  for (const field of ["status", "title", "labels", "body"]) {
    assert.equal(p1[field].carrier, "provider-abi", `${field} must name the Provider view-model as its carrier`);
    assert.equal(p1[field].authority, "collector", `${field} is a DERIVED reading, not 「the working tree」`);
    assert.equal(p1[field].state, "provider", `${field} must say WHICH surface carried it`);
  }
  // …and a field the Provider row did not carry is a PROVIDER absence, not a working-tree one.
  for (const field of ["dependsOn", "goalAc"]) {
    assert.equal(p1[field].value, null);
    assert.equal(p1[field].authority, "unknown");
    assert.equal(p1[field].carrier, "none");
    assert.equal(p1[field].state, "missing-in-provider", "「provider 没给」 must not be labelled 「文件里没有」");
  }
  // The SUMMARY agrees with the rows it summarizes…
  for (const entry of snapshot.manifest.authority.byField) {
    if (entry.field === "depends_on" || entry.field === "goal_ac") {
      // No row carried this field at all ⇒ no carrier may be named for it (缺值 = 未查).
      assert.deepEqual(entry, { field: entry.field, authority: "unknown", carrier: "none" }, `byField.${entry.field} names a carrier although no row carried the field`);
      continue;
    }
    assert.equal(entry.carrier, "provider-abi", `byField.${entry.field} names a carrier no row used`);
    assert.equal(entry.authority, "collector", `byField.${entry.field} names an authority no row used`);
  }
  assert.equal(snapshot.manifest.authority.carrierState, "ref-inactive");
  assert.equal(snapshot.manifest.authority.ref, null);
  assert.equal(snapshot.manifest.sources.find((source) => source.source === "task").authority, "collector");
  // …while the DECLARED policy is still published, as its own block, saying what it always said.
  assert.deepEqual(
    snapshot.manifest.authority.policy,
    {
      mode: "split",
      byField: [
        { field: "status", authority: "ref", carrier: "merge-target-ref" },
        { field: "title", authority: "worktree", carrier: "worktree" },
        { field: "labels", authority: "worktree", carrier: "worktree" },
        { field: "depends_on", authority: "worktree", carrier: "worktree" },
        { field: "goal_ac", authority: "worktree", carrier: "worktree" },
        { field: "body", authority: "worktree", carrier: "worktree" },
      ],
    },
    "the read-face POLICY must stay visible even when no carrier could exercise it",
  );
  assertVerified(snapshot);

  // NEGATIVE: relabel a row as 「worktree」 and re-hash it so the row is internally consistent —
  // the summary cross-check still catches the invention by name.
  const forged = forgeConsistently(snapshot, (doc) => {
    doc.tasks[0].status = { ...doc.tasks[0].status, authority: "worktree", carrier: "worktree", state: "worktree" };
    doc.tasks[0].recordHash = SNAP.computeTaskRecordHash(doc.tasks[0]);
  });
  const forgedVerdict = SNAP.verifyDomainHistorySnapshot(forged);
  assert.equal(forgedVerdict.state, "invalid");
  assert.ok(
    codesOf(forgedVerdict).includes("authority-summary-disagrees-with-rows"),
    `a summary that names a carrier no field used must be refused by name: ${JSON.stringify(codesOf(forgedVerdict))}`,
  );

  // NEGATIVE: a summary that claims ref provenance while carrierState is ref-inactive.
  const refClaim = forgeConsistently(snapshot, (doc) => {
    doc.manifest.authority.byField = doc.manifest.authority.byField.map((entry) =>
      entry.field === "status" ? { ...entry, authority: "ref", carrier: "merge-target-ref" } : entry,
    );
    doc.manifest.authority.carrierState = "ref-inactive";
  });
  assert.ok(
    codesOf(SNAP.verifyDomainHistorySnapshot(refClaim)).includes("authority-summary-disagrees-with-rows"),
    "a summary claiming the ref for a field no row read from the ref must be refused",
  );
});

test("G2 an enumeration that contradicts the transport's own count is INCOMPLETE — never certified complete", () => {
  const mismatch = assertOk(freezeProviderOnly([rowOf("P-1")], { mode: "all-tasks" }, { pages: 1, total: 2, paged: false }));
  assert.equal(mismatch.manifest.providerRead.received, 1);
  assert.equal(mismatch.manifest.providerRead.total, 2);
  assert.equal(mismatch.manifest.providerRead.enumeration, "incomplete");
  assert.equal(mismatch.manifest.complete, false, "a reading missing rows may not certify the whole filtered set");
  assert.ok(
    mismatch.manifest.diagnostics.some((d) => d.startsWith("provider-read:enumeration-incomplete") && d.includes("received=1") && d.includes("total=2")),
    `the contradiction must be NAMED with both numbers: ${JSON.stringify(mismatch.manifest.diagnostics)}`,
  );
  // Integrity still verifies: the incompleteness is a FACT of the artifact, not a hash failure.
  assertVerified(mismatch);

  // POSITIVE: agreeing numbers are complete.
  const consistent = assertOk(freezeProviderOnly([rowOf("P-1")], { mode: "all-tasks" }, { pages: 1, total: 1, paged: false }));
  assert.equal(consistent.manifest.providerRead.enumeration, "consistent");
  assert.equal(consistent.manifest.complete, true);

  // POSITIVE: the comparison is against the RAW read set — a declared exclusion cuts AFTER it.
  const tasksDir = makeTasksDir("g2", ["T-1", "T-2", "T-3"]);
  const cut = assertOk(
    freeze(tasksDir, { mode: "all-tasks", exclude: ["T-3"] }, { reading: readWorkspace(tasksDir), providerRead: { pages: 1, total: 3, paged: false } }),
  );
  assert.equal(cut.manifest.providerRead.received, 3, "all three rows were read…");
  assert.deepEqual(cut.manifest.selection.resolvedIds, ["T-1", "T-2"], "…and the selection then cut one");
  assert.equal(cut.manifest.providerRead.enumeration, "consistent");
  assert.equal(cut.manifest.complete, true, "a legitimate exclusion must NOT read as a lost row");

  // POSITIVE: no count reported ⇒ nothing is claimed (neither 「complete」 nor 「zero」).
  const unknown = assertOk(freezeProviderOnly([rowOf("P-1")], { mode: "all-tasks" }, { pages: 1, total: null, paged: false }));
  assert.equal(unknown.manifest.providerRead.enumeration, "not-reported");
  assert.ok(unknown.manifest.providerRead.diagnostics.some((d) => d.includes("total-not-reported")));
  assert.equal(unknown.manifest.complete, true, "an unreported count is not a failure — and not a claim either");

  // NEGATIVE: flip `complete` back to true on the mismatching artifact, hash-consistently.
  const certified = forgeConsistently(mismatch, (doc) => {
    doc.manifest.complete = true;
  });
  assert.ok(
    codesOf(SNAP.verifyDomainHistorySnapshot(certified)).includes("provider-read-incomplete-certified-complete"),
    "a corpus whose transport count contradicts its rows may not be certified complete",
  );

  // NEGATIVE: relabel the enumeration as consistent — the two numbers are RE-DERIVED, so the label
  // is not trusted (and `providerRead` is outside the content address, so no hash catches this).
  const relabelled = JSON.parse(JSON.stringify(mismatch));
  relabelled.manifest.providerRead.enumeration = "consistent";
  assert.ok(
    codesOf(SNAP.verifyDomainHistorySnapshot(relabelled)).includes("provider-read-enumeration-mismatch"),
    "the enumeration must be re-derived from received/total, never trusted",
  );
});

test("G3 an unread depends_on cannot prove a closure; a DECLARED empty list still can", () => {
  // The defect: a Provider row that OMITS depends_on, with no carrier able to establish absence.
  const unprovable = assertRefused(
    freezeProviderOnly([rowOf("P-1")], { mode: "closure", roots: ["P-1"], includeDependencies: true, depth: null }),
    "closure-unprovable",
  );
  assert.deepEqual(unprovable.details.unprovable, [{ taskId: "P-1", depth: 0 }], "the refusal names WHICH node could not be expanded");

  // …including a node reached THROUGH a known edge (the check is not root-only).
  const deep = assertRefused(
    freezeProviderOnly([rowOf("P-1", { dependsOn: ["P-2"] }), rowOf("P-2")], { mode: "closure", roots: ["P-1"], includeDependencies: true, depth: null }),
    "closure-unprovable",
  );
  assert.deepEqual(deep.details.unprovable, [{ taskId: "P-2", depth: 1 }]);

  // POSITIVE: an EXPLICIT `[]` IS a reading — the same request resolves, and says so.
  const explicitEmpty = assertOk(
    freezeProviderOnly([rowOf("P-1", { dependsOn: [] })], { mode: "closure", roots: ["P-1"], includeDependencies: true, depth: null }),
  );
  assert.deepEqual(explicitEmpty.manifest.selection.resolvedIds, ["P-1"]);
  assert.deepEqual(taskById(explicitEmpty, "P-1").dependsOn.value, []);
  assert.equal(explicitEmpty.manifest.complete, true);
  assertVerified(explicitEmpty);

  // POSITIVE: a DECLARED depth that stops AT the unknown node needs no edges — and says so.
  const limited = assertOk(
    freezeProviderOnly([rowOf("P-1", { dependsOn: ["P-2"] }), rowOf("P-2")], { mode: "closure", roots: ["P-1"], includeDependencies: true, depth: 1 }),
  );
  assert.deepEqual(limited.manifest.selection.resolvedIds, ["P-1", "P-2"]);
  assert.equal(limited.manifest.complete, true);
  assert.ok(
    limited.manifest.diagnostics.some((d) => d.startsWith("closure-edge-unknown-at-depth-limit=1") && d.includes("P-2")),
    `the boundary must be NAMED, not silently treated as an empty edge list: ${JSON.stringify(limited.manifest.diagnostics)}`,
  );

  // POSITIVE: `roots` mode makes no closure claim, so an unknown edge list is not a defect.
  const rootsOnly = assertOk(freezeProviderOnly([rowOf("P-1")], { mode: "roots", roots: ["P-1"] }));
  assert.equal(taskById(rootsOnly, "P-1").dependsOn.authority, "unknown");
  assert.equal(rootsOnly.manifest.complete, true);

  // POSITIVE (native): an ABSENT depends_on in a real task FILE is a KNOWN empty edge list.
  const tasksDir = makeTasksDir("g3", ["T-1", "T-2"]);
  const nativeClosure = assertOk(freeze(tasksDir, { mode: "closure", roots: ["T-1"], includeDependencies: true, depth: null }));
  assert.deepEqual(nativeClosure.manifest.selection.resolvedIds, ["T-1"]);
  assert.equal(nativeClosure.manifest.complete, true);
  assertVerified(nativeClosure);
});
