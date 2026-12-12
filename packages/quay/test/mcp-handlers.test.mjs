// @test-group product
// mcp-handlers.test.mjs — gap-task-write-labels-replace-not-append-no-safe-add-action: the Core MCP
// `task_add_label` verb is the safe "append one label, keep the rest" action, because
// `task_write.labels` REPLACES the whole set. This test pins the AC: append delivery-critical to a
// task that already has [gap, defect] → [gap, defect, delivery-critical] (original labels intact),
// and a second append of the same label is a no-op (no duplicate).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { makeTmpDir } from "../../../plugin/test/helpers/tmp-workspace.mjs";
import { QUAY_CLI, QUAY_NATIVE_CLI } from "./helpers/cli-entry.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const nativeProviderDir = path.join(__dirname, "..", "..", "quay-native", "bin");

let core, workspaceRoot, tasksDir;
before(async () => {
  workspaceRoot = makeTmpDir("mcp-handlers-ws-");
  tasksDir = makeTmpDir("mcp-handlers-tasks-");
  fs.mkdirSync(path.join(workspaceRoot, ".quay"), { recursive: true });
  fs.writeFileSync(path.join(workspaceRoot, ".quay", "config.yml"), [
    "providers:",
    "  native:",
    "    enabled: true",
    `    path: "${nativeProviderDir}"`,
    `    mcp_entry: ["node", "${QUAY_NATIVE_CLI}", "mcp"]`,
    "    env:",
    `      QUAY_NATIVE_TASKS_DIR: "${tasksDir}"`,
    "",
  ].join("\n"));
  const transport = new StdioClientTransport({ command: "node", args: [QUAY_CLI, "mcp"], cwd: workspaceRoot, env: process.env });
  core = new Client({ name: "mcp-handlers-test", version: "0.0.1" });
  await core.connect(transport);
});
after(async () => { await core?.close(); });

// Seed a task carrying [gap, defect], ready to receive the safe label add.
async function seedTask(id) {
  const r = await core.callTool({
    name: "task_write",
    arguments: { id, title: id, status: "todo", labels: ["gap", "defect"], body: "## Proposal\n\nprose\n" },
  });
  assert.ok(!r.isError, `seed task_write ${id} must succeed (got isError=${r.isError})`);
}

test("task_add_label — appends delivery-critical to [gap, defect] without losing either (AC3)", async () => {
  const id = "gap-labels-add-ac3";
  await seedTask(id);
  const r = await core.callTool({ name: "task_add_label", arguments: { id, label: "delivery-critical" } });
  assert.ok(!r.isError, `task_add_label must not error (got isError=${r.isError})`);
  assert.equal(r.structuredContent.added, true);
  assert.deepEqual([...r.structuredContent.task.labels].sort(), ["defect", "delivery-critical", "gap"].sort());
});

test("task_add_label — second append of the same label is a no-op, no duplicate (AC4)", async () => {
  const id = "gap-labels-add-ac4";
  await seedTask(id);
  await core.callTool({ name: "task_add_label", arguments: { id, label: "delivery-critical" } });
  const r2 = await core.callTool({ name: "task_add_label", arguments: { id, label: "delivery-critical" } });
  assert.ok(!r2.isError, `second task_add_label must not error (got isError=${r2.isError})`);
  assert.equal(r2.structuredContent.added, false, "second append reports added:false");
  const labels = r2.structuredContent.task.labels;
  assert.equal(labels.filter((l) => l === "delivery-critical").length, 1, "no duplicate delivery-critical");
  assert.deepEqual([...labels].sort(), ["defect", "delivery-critical", "gap"].sort());
});

// ── silent-completion guard (gap-silent-completion-path-writes-no-gate-event) ───────────────────
// The 2026-09-30 defect: a bare `task_write` flipped `needs-human → done` and produced ZERO
// `complete` GateEvents. gate-event-coverage-check (fail-closed, ahead of the suite) then reddened
// the next day and every code delta's fan-in aborted at the static gate. These three tests pin the
// write-side closure: refused without the channel, recorded with it, and the reason is required.
// NB: resolved per call — `workspaceRoot` is assigned by the `before` hook, after module load.
const completeEventsFor = (id) => {
  const gateLogPath = path.join(workspaceRoot, ".quay", "gate-events.jsonl");
  if (!fs.existsSync(gateLogPath)) return [];
  return fs.readFileSync(gateLogPath, "utf8").split("\n").filter(Boolean)
    .map((line) => { try { return JSON.parse(line); } catch { return null; } })
    .filter((e) => e && e.gate === "complete" && e.verdict === "pass" && e.pipeline_id === id);
};

test("task_write status=done without completeReason is refused, and writes no complete event (AC3 negative control)", async () => {
  const id = "gap-silent-guard-neg";
  await seedTask(id);
  // A state the normal promote path refuses — this is the exact 2026-09-30 shape (a task parked at
  // needs-human completed because its blocker was infrastructure).
  const parked = await core.callTool({ name: "task_write", arguments: { id, status: "needs-human" } });
  assert.ok(!parked.isError, `parking at needs-human must succeed (got isError=${parked.isError})`);

  const r = await core.callTool({ name: "task_write", arguments: { id, status: "done" } });
  assert.equal(r.isError, true, "status:'done' with no completeReason must be refused (isError:true)");
  assert.match(r.content?.[0]?.text ?? "", /completeReason/, "the refusal names the out-of-band channel");

  const after = await core.callTool({ name: "task_get", arguments: { id } });
  assert.equal(after.structuredContent.task.status, "needs-human", "the refused write did not mutate the task");
  assert.equal(completeEventsFor(id).length, 0, "the refused write produced no complete GateEvent");
});

test("task_write status=done with a too-short completeReason is refused (reason required, AC3)", async () => {
  const id = "gap-silent-guard-short";
  await seedTask(id);
  const r = await core.callTool({ name: "task_write", arguments: { id, status: "done", completeReason: "ok" } });
  assert.equal(r.isError, true, "a 2-char reason must not force a task to done");
  const after = await core.callTool({ name: "task_get", arguments: { id } });
  assert.equal(after.structuredContent.task.status, "todo", "the refused write left the task untouched");
  assert.equal(completeEventsFor(id).length, 0, "the refused write produced no complete GateEvent");
});

test("task_write status=done via the out-of-band channel writes status AND the complete event (AC3 positive control)", async () => {
  const id = "gap-silent-guard-pos";
  await seedTask(id);
  await core.callTool({ name: "task_write", arguments: { id, status: "needs-human" } });

  const reason = "blocker was infrastructure, not the implementation; evidence recorded in the task body";
  const r = await core.callTool({ name: "task_write", arguments: { id, status: "done", completeReason: reason } });
  assert.ok(!r.isError, `the out-of-band channel must succeed (got isError=${r.isError})`);
  assert.equal(r.structuredContent.task.status, "done", "the channel persists status=done");

  const events = completeEventsFor(id);
  assert.equal(events.length, 1, "the channel wrote exactly ONE complete/pass GateEvent");
  assert.equal(events[0].payload.verifiedBy, reason, "the event carries the caller's reason as evidence");
  assert.equal(events[0].payload.from, "needs-human", "the event records the real source status");
  assert.equal(events[0].payload.via, "out-of-band", "the event is marked as an out-of-band completion");
});

// ── the status=done arm must NOT drop the rest of the patch ────────────────────────────────────
// gap-task-write-done-branch-drops-body (2026-12-10): the `status:"done"` arm forwarded only
// `expectedStatus` into `runCompleteOutOfBand`, so `body` (and every other patch field) was
// accepted and DROPPED while the response said ok, `updatedAt` advanced, and a `complete` event
// was appended for a revision that never landed (hard rule 3b's exact shape). These tests pin both
// legs — content first, completion second — against a REAL native provider, and pin the failure
// surface: a refused leg is named, never reported as success.
const readTaskFile = (id) => fs.readFileSync(path.join(tasksDir, `${id}.md`), "utf8");
const taskGet = async (id) => (await core.callTool({ name: "task_get", arguments: { id } })).structuredContent.task;

test("task_write status=done WITH body lands the body and appends exactly one complete event (AC1)", async () => {
  const id = "gap-done-body-ac1";
  await seedTask(id);
  const before = readTaskFile(id);
  const body = "## Proposal\n\nprose\n\n## Evidence\n\nbody revision landed WITH the done flip (marker: ac1)\n";
  const reason = "evidence-only revision bundled with the out-of-band completion";

  const r = await core.callTool({ name: "task_write", arguments: { id, status: "done", completeReason: reason, body } });
  assert.ok(!r.isError, `body + status=done must succeed (got isError=${r.isError}: ${r.content?.[0]?.text})`);

  // (a) the response's own read-back carries the new body
  assert.equal(r.structuredContent.task.status, "done", "the completion leg persisted status=done");
  assert.equal(r.structuredContent.task.body, body, "the response's task read-back carries the NEW body");
  // (b) the disk file — byte-level proof the body actually landed
  const onDisk = readTaskFile(id);
  assert.notEqual(onDisk, before, "the task file ON DISK changed (the pre-fix defect left it byte-identical)");
  assert.ok(onDisk.includes("marker: ac1"), "the new body is in the file on disk");
  assert.ok(!before.includes("marker: ac1"), "the marker did not exist before the call");
  // (c) the completion ledger entry exists, exactly once, and carries the caller's reason
  const events = completeEventsFor(id);
  assert.equal(events.length, 1, "exactly ONE complete/pass GateEvent for this task");
  assert.equal(events[0].payload.verifiedBy, reason, "the event carries the caller's reason as evidence");
  assert.equal(events[0].payload.to, "done");
});

test("task_write status=done applies title/labels/parent/children/depends_on/goal_ac/extra — nothing accepted-but-dropped (AC2)", async () => {
  const id = "gap-done-patch-ac2";
  const parentId = "gap-done-patch-ac2-parent";
  const childId = "gap-done-patch-ac2-child";
  await seedTask(parentId);
  await seedTask(childId);
  await seedTask(id);

  const patch = {
    title: "retitled by the done flip",
    labels: ["gap", "closing"],
    parent: parentId,
    children: [childId],
    depends_on: [childId],
    goal_ac: "AC-AC2",
    extra: { schema: "execution", note: "extra-from-done-flip" },
  };
  const r = await core.callTool({
    name: "task_write",
    arguments: { id, status: "done", completeReason: "every patch field rides the same out-of-band completion call", ...patch },
  });
  assert.ok(!r.isError, `the combined call must succeed (got isError=${r.isError}: ${r.content?.[0]?.text})`);

  const t = r.structuredContent.task;
  assert.equal(t.status, "done");
  assert.equal(t.title, patch.title, "title landed");
  assert.deepEqual(t.labels, patch.labels, "labels landed (replacement semantics)");
  assert.equal(t.parent, parentId, "parent landed");
  assert.deepEqual(t.children, [childId], "children landed");
  assert.equal(t.goal_ac, "AC-AC2", "goal_ac landed");
  assert.equal(t.extra.note, "extra-from-done-flip", "extra landed");
  // `depends_on` is not in the read view-model — prove it on the carrier that must carry it.
  assert.match(readTaskFile(id), /depends_on:\s*\n\s+- gap-done-patch-ac2-child/, "depends_on landed in the frontmatter");
  assert.equal(completeEventsFor(id).length, 1, "the completion leg still appended its event");
});

test("task_write status=done with a stale expectedStatus fails closed: no body write, no event, status unchanged (AC4 CAS arm)", async () => {
  const id = "gap-done-cas-ac4";
  await seedTask(id); // status: todo
  const before = readTaskFile(id);

  const r = await core.callTool({
    name: "task_write",
    arguments: { id, status: "done", completeReason: "a stale CAS must write nothing at all", expectedStatus: "ready", body: "## Proposal\n\nprose\n\nMUST NOT LAND (marker: ac4)\n" },
  });
  assert.equal(r.isError, true, "a stale expectedStatus must be refused");
  const text = r.content?.[0]?.text ?? "";
  assert.match(text, /FIELD-PATCH leg/, "the refusal names the leg that failed");
  assert.match(text, /COMPLETION leg was NOT attempted/, "the refusal says the completion never ran");

  assert.equal(readTaskFile(id), before, "the refused call left the task file byte-identical");
  const t = await taskGet(id);
  assert.equal(t.status, "todo", "status unchanged");
  assert.ok(!t.body.includes("marker: ac4"), "the body did NOT land");
  assert.equal(completeEventsFor(id).length, 0, "no complete GateEvent was appended");
});

test("task_write status=done: a completion-leg failure after the field patch landed is NAMED, never reported as success (AC3)", async () => {
  const id = "gap-done-legfail-ac3";
  await seedTask(id);
  const body = "## Proposal\n\nprose\n\n## Evidence\n\nfield patch landed, completion refused (marker: ac3)\n";

  // A 2-char reason is refused INSIDE `runCompleteOutOfBand` — i.e. after the field-patch leg has
  // already run. That is the real "one leg succeeded, the other failed" shape this AC demands be
  // reported by name (⛔ never as ok:true).
  const r = await core.callTool({ name: "task_write", arguments: { id, status: "done", completeReason: "ok", body } });
  assert.equal(r.isError, true, "a refused completion leg must be isError:true");
  const text = r.content?.[0]?.text ?? "";
  assert.match(text, /COMPLETION leg/, "the error names the failing leg");
  assert.match(text, /FIELD-PATCH leg \(body\) LANDED/, "the error says which leg DID land");
  assert.match(text, /status is NOT done/, "the error does not claim completion");

  const t = await taskGet(id);
  assert.equal(t.body, body, "the field-patch leg really landed (the error's claim is true)");
  assert.equal(t.status, "todo", "the completion leg did NOT flip the status");
  assert.equal(completeEventsFor(id).length, 0, "no complete GateEvent for the refused completion");
});

test("task_write with body only (no status) still writes normally — negative control (AC4)", async () => {
  const id = "gap-done-body-only-neg";
  await seedTask(id);
  const body = "## Proposal\n\nprose\n\n## Evidence\n\nbody-only rewrite (marker: neg)\n";
  const r = await core.callTool({ name: "task_write", arguments: { id, body } });
  assert.ok(!r.isError, `a body-only write must succeed (got isError=${r.isError})`);
  assert.equal(r.structuredContent.task.body, body, "the body-only path still lands the body");
  assert.equal((await taskGet(id)).status, "todo", "a body-only write does not touch the status");
  assert.equal(completeEventsFor(id).length, 0, "a body-only write appends no complete event");
});

