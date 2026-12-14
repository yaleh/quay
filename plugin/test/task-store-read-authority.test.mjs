// @test-group engine
// task-store-read-authority.test.mjs — 读面权威落到 merge-target ref
// (tasks/gap-task-store-read-authority-develop-ref, 人 2026-12-15 裁定 C=(a))。
//
// THE DEFECT THIS PINS: the task store's read face bound `status` to the WORKING TREE, so a
// checkout sitting on the doc branch (`author`) reported stale statuses against the line work
// actually lands on (`develop`): measured 2026-12-15, `tasks/THSR-005.md` said `ready` while
// `git show develop:tasks/THSR-005.md` said `done`, and neither read face carried "which carrier
// is this reading from" (硬规则 3b — a missing provenance value looks exactly like a correct one).
//
// AC MAP (each arm is a real git topology, not a mock):
//   AC1 — behind topology ⇒ task_get returns the MERGE TARGET's status + a source marker naming it.
//   AC2 — id only on disk (newly filed, not yet propagated) ⇒ `absent-on-merge-target`, ⛔ not todo/ready.
//   AC3 — declared ref unresolvable ⇒ `not-evaluated` + reason, and the disk status is NOT in the output.
//   AC4 — goal side (`readTaskFacts` → `computeGoalGaps`) reads through the SAME reader.
//   + control — a workspace that declares NO merge target keeps today's reading byte-for-byte
//     (a null-status task with a phantom marker would be a regression for every non-diverged store).
//
// Run: scripts/test.sh plugin/test/task-store-read-authority.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createStore } from "../../packages/quay-native/src/store.ts";
import { readTaskFacts } from "../scripts/goal-driver.ts";

function git(root, ...args) {
  return execFileSync("git", ["-C", root, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function taskFile(id, status, title = id) {
  return `---\nid: ${id}\ntitle: ${title}\nstatus: ${status}\nlabels:\n  - gap\nparent: null\nchildren: []\n---\n## Proposal\n\n${title} — a body long enough to parse.\n\n## AC\n\n- [ ] AC1 something\n\n## DoD\n\n- done\n`;
}

/**
 * Build the REAL topology the defect was measured on:
 *   · a repo with a `develop` line and a doc branch (`author`) that has NOT caught up;
 *   · one task whose status DIFFERS between the two carriers (`ready` on disk, `done` on develop);
 *   · one task that exists ONLY on the doc branch (newly filed, not yet propagated).
 * `mergeTarget` is what the workspace config declares (null = no declaration at all).
 */
function makeDivergedWorkspace(prefix, { mergeTarget = "develop" } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `quay-read-authority-${prefix}-`));
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  const loopLines = mergeTarget === null ? [] : ["loop:", `  merge_target: ${mergeTarget}`];
  fs.writeFileSync(
    path.join(root, ".quay", "config.yml"),
    ["providers:", "  native:", "    enabled: true", "    tasks_dir: \"./tasks\"", ...loopLines, ""].join("\n"),
    "utf8",
  );
  git(root, "init", "-q");
  git(root, "config", "user.email", "t@example.com");
  git(root, "config", "user.name", "t");
  git(root, "-c", "core.hooksPath=/dev/null", "symbolic-ref", "HEAD", "refs/heads/author");

  // The doc branch (`author`) carries the stale status for the landing task.
  fs.writeFileSync(path.join(root, "tasks", "LAND-1.md"), taskFile("LAND-1", "ready", "landing task"), "utf8");
  fs.writeFileSync(path.join(root, "README.md"), "fixture\n", "utf8");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "author: LAND-1 ready");

  // `develop` lands the work: LAND-1 becomes done.
  git(root, "checkout", "-q", "-b", "develop");
  fs.writeFileSync(path.join(root, "tasks", "LAND-1.md"), taskFile("LAND-1", "done", "landing task"), "utf8");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "develop: LAND-1 done");

  // Back on the lagging doc branch, then file a NEW task that has not been propagated anywhere.
  git(root, "checkout", "-q", "author");
  fs.writeFileSync(path.join(root, "tasks", "NEW-1.md"), taskFile("NEW-1", "ready", "newly filed task"), "utf8");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "author: file NEW-1");
  return root;
}

function cleanup(root) {
  fs.rmSync(root, { recursive: true, force: true });
}

test("AC1: behind topology — task_get reports the MERGE TARGET's status and names the carrier", (t) => {
  const root = makeDivergedWorkspace("ac1");
  t.after(() => cleanup(root));

  // The topology really is diverged, in both directions (the reading below is only meaningful here).
  const behind = Number(git(root, "rev-list", "--count", "develop..author").trim());
  const ahead = Number(git(root, "rev-list", "--count", "author..develop").trim());
  assert.equal(behind, 1, "the doc branch is one commit AHEAD (the new filing)");
  assert.equal(ahead, 1, "the doc branch is one commit BEHIND (the landing)");

  // The two carriers disagree on disk — this is the defect's precondition.
  const disk = fs.readFileSync(path.join(root, "tasks", "LAND-1.md"), "utf8").match(/^status:\s*(\S+)/m)[1];
  const atDevelop = git(root, "show", "develop:tasks/LAND-1.md").match(/^status:\s*(\S+)/m)[1];
  assert.equal(disk, "ready");
  assert.equal(atDevelop, "done");

  const store = createStore(path.join(root, "tasks"));
  const read = store.get("LAND-1");
  assert.ok(read, "the task is readable");
  assert.equal(read.status, "done", "the read face takes the merge target's status, not the working tree's");
  assert.equal(read.readFrom, "merge-target:develop", "the reading names the carrier it came from");
  assert.equal(read.readFromRef.ref, "develop");
  assert.equal(read.readFromRef.sha, git(root, "rev-parse", "develop").trim(), "the marker pins the exact commit read");
  // The non-status half of the view still comes from the working tree (that is where in-flight work is).
  assert.match(read.body, /## Proposal/, "body still comes from the working tree");
});

test("AC1 (list face): task_list entries carry the same provenance and can be filtered by it", (t) => {
  const root = makeDivergedWorkspace("ac1-list");
  t.after(() => cleanup(root));
  const store = createStore(path.join(root, "tasks"));
  const all = store.list();
  const land = all.find((x) => x.id === "LAND-1");
  assert.equal(land.status, "done");
  assert.equal(land.readFrom, "merge-target:develop");
  // The status filter must judge the AUTHORITATIVE status: `ready` on disk is NOT what the pool is.
  const ready = store.list({ status: "ready" }).map((x) => x.id);
  assert.deepEqual(ready, [], "no task reads ready — LAND-1 is done on the merge target, NEW-1 is absent there");
});

test("AC2: an id that exists only on disk is `absent-on-merge-target` — never todo/ready", (t) => {
  const root = makeDivergedWorkspace("ac2");
  t.after(() => cleanup(root));
  const store = createStore(path.join(root, "tasks"));
  const read = store.get("NEW-1");
  assert.ok(read, "the task exists in the working tree");
  assert.equal(read.readFrom, "absent-on-merge-target");
  assert.equal(read.status, null, "no status value — ⛔ not the disk's `ready`, ⛔ not a guessed `todo`");
  assert.equal(read.readFromRef.ref, "develop");
  assert.notEqual(read.status, "ready");
  assert.notEqual(read.status, "todo");
});

test("AC3: an unresolvable merge target is `not-evaluated` + reason, and the disk status does not leak", (t) => {
  const root = makeDivergedWorkspace("ac3", { mergeTarget: "no-such-line" });
  t.after(() => cleanup(root));
  const store = createStore(path.join(root, "tasks"));
  const read = store.get("LAND-1");
  assert.ok(read);
  assert.equal(read.readFrom, "not-evaluated");
  assert.equal(read.status, null);
  assert.equal(read.readFromRef.reason, "ref-unresolvable:no-such-line");
  // The negative control the AC names: the working tree's `ready` must appear NOWHERE in the output.
  const serialized = JSON.stringify(read);
  assert.ok(!/"status":"ready"/.test(serialized), `the disk status must not leak into the reading: ${serialized}`);
  assert.ok(serialized.includes('"status":null'));
});

test("AC4: the goal face reads task status through the same carrier (readTaskFacts)", async (t) => {
  const root = makeDivergedWorkspace("ac4");
  t.after(() => cleanup(root));
  const facts = await readTaskFacts(root);
  assert.ok(facts, "the facts reading succeeded");
  const land = facts.find((f) => f.id === "LAND-1");
  assert.equal(land.status, "done", "the goal gap calculation sees the merge target's status");
  const fresh = facts.find((f) => f.id === "NEW-1");
  assert.equal(fresh.status, null, "an unpropagated task has no status on the carrier — ⛔ not the disk's ready");
});

test("control: a workspace that declares NO merge target keeps today's reading byte-for-byte", (t) => {
  const root = makeDivergedWorkspace("control", { mergeTarget: null });
  t.after(() => cleanup(root));
  const store = createStore(path.join(root, "tasks"));
  const read = store.get("LAND-1");
  assert.ok(read);
  // No declared carrier ⇒ the working tree IS the store; nothing about the reading changes.
  assert.equal(read.status, "ready");
  assert.equal("readFrom" in read, false, "no phantom provenance on a store that declares no merge target");
  assert.equal("readFromRef" in read, false);
  // …and it stays that way on the list face.
  assert.equal(store.list().find((x) => x.id === "LAND-1").status, "ready");
});
