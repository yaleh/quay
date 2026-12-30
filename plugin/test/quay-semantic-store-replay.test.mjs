// @test-group engine
// quay-semantic-store-replay.test.mjs — the content-addressed extraction store, its REBUILDABLE
// index, tombstones and citation survival (task gap-quay-semantic-section-contract-cache, AC3, plus
// the DoD's "the real plan path consumes contract + store").
//
// Each leg is an arm that reds when the store lies:
//   A  content addressing + atomic readback — the objectId is the sha256 of the object's OWN content
//      (recomputed INDEPENDENTLY here, not echoed back from the module), a repeated identical write
//      dedupes to one file, and no `.tmp-*` debris survives a write.
//   B  index rebuild     — deleting index.json is RECOVERABLE: `absent` is its own state, and a
//      rebuild derives the same fingerprint→object mapping from the object dir alone.
//   C  tombstone         — deleting a section writes a FACT file; `resolve` refuses to call it a hit;
//      the object stays readable for an old report citation; and the tombstone SURVIVES an index
//      deletion + rebuild (a tombstone living only in the index would silently resurrect).
//   D  refused readings  — a stale index entry whose object is gone is `dangling` (never `hit`), a
//      corrupt object file is REJECTED by rebuild (never indexed), a stray `.tmp-*` is ignored.
//   E  the plan path     — `buildReportPlanDocument` over a fake ABI client: hits/misses/deferred,
//      the independent shape states, and the read-failure arm (no bodies ⇒ evaluated:false).
//   F  the real CLI      — `quay report plan --root <fixture workspace> --json` through the REAL
//      native Provider: exit 0, one parseable document, contract versions + counts + cache scope.
//
// Run: node --test plugin/test/quay-semantic-store-replay.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  SEMANTIC_CACHE_LAYOUT,
  createSemanticStore,
  fileStemOf,
  objectContentAddress,
} from "../../packages/quay/src/semantic/semantic-store.ts";
import { buildReportPlanDocument } from "../../packages/quay/src/semantic/report-plan.ts";
import { buildTaskSemanticKeys } from "../../packages/quay/src/semantic/semantic-fingerprint.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");

function tmpRoot(tag) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `sem-store-${tag}-`));
}

function long(label) {
  return label + ": a sentence long enough to be a real semantic section, well above the floor.";
}

function bodyOf(pairs) {
  return pairs.map(([heading, text]) => "## " + heading + "\n" + text).join("\n\n") + "\n";
}

const BODY = bodyOf([
  ["Proposal", long("proposal")],
  ["Plan", long("plan")],
  ["Acceptance Criteria", long("acceptance criteria item")],
  ["Definition of Done", long("definition of done")],
]);

function taskRow(id, body = BODY, title = "fixture " + id) {
  return { id, title, status: "ready", labels: ["gap"], depends_on: null, body };
}

/** Build the extraction object input for one section of one task. */
function objectInputFor(root, taskObj, slot, payload = { summary: "synthetic extraction for " + slot }) {
  const scope = createSemanticStore({ root }).scope;
  const keys = buildTaskSemanticKeys({ workspaceScope: scope, task: taskObj });
  const entry = keys.sections.find((k) => k.section.slot === slot);
  assert.ok(entry, "fixture precondition: the body carries a " + slot + " section");
  return {
    fingerprint: entry.fingerprint.key,
    workspaceScope: scope,
    taskId: taskObj.id,
    shape: keys.shape,
    slot,
    occurrence: entry.section.occurrence,
    sourceHash: entry.section.sourceHash,
    canonicalizationVersion: entry.fingerprint.parts.canonicalizationVersion,
    extractionContract: entry.fingerprint.parts.extractionContract,
    promptSchema: entry.fingerprint.parts.promptSchema,
    servedModel: entry.fingerprint.parts.servedModel,
    extractedAt: "2026-12-16T00:00:00.000Z",
    payload,
  };
}

/** An INDEPENDENT canonical JSON (sorted keys, no whitespace) — deliberately not the module's
 *  `stableStringify`, so the content-address assertion cannot pass by echoing the implementation. */
function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  const keys = Object.keys(value).sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonicalJson(value[k])).join(",") + "}";
}

function objectsDirOf(root) {
  return path.join(root, SEMANTIC_CACHE_LAYOUT.objectsDir);
}

/** The object id an INDEPENDENT recomputation gives for the bytes actually on disk. */
function independentAddressOnDisk(file) {
  const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  const { schema, objectId, ...rest } = parsed;
  assert.equal(schema, "quay-extraction-object/v1");
  return "sha256:" + createHash("sha256").update(canonicalJson(rest), "utf8").digest("hex");
}

// ── A. content addressing, atomicity, dedupe ───────────────────────────────────────────────────

test("A1 an object is content-addressed, atomically readable, and an identical re-write dedupes", () => {
  const root = tmpRoot("address");
  try {
    const store = createSemanticStore({ root, now: () => new Date("2026-12-16T01:02:03Z") });
    const input = objectInputFor(root, taskRow("gap-t1"), "ac");
    const first = store.writeObject(input);
    const second = store.writeObject(input);

    assert.equal(first.created, true);
    assert.equal(second.created, false, "the same content must dedupe, not create a second file");
    assert.equal(second.objectId, first.objectId);
    assert.equal(first.path, path.join(objectsDirOf(root), fileStemOf(first.objectId) + ".json"));

    const onDisk = fs.readdirSync(objectsDirOf(root));
    assert.deepEqual(onDisk, [fileStemOf(first.objectId) + ".json"], "exactly one object file, no temp debris");

    const read = store.readObject(first.objectId);
    assert.ok(read, "the object must read back");
    assert.deepEqual(read.payload, input.payload);
    assert.equal(read.fingerprint, input.fingerprint);
    assert.equal(read.sourceHash, input.sourceHash);

    // CONTENT ADDRESSING, INDEPENDENTLY RECOMPUTED: the id names the content, not the call order.
    assert.equal(independentAddressOnDisk(first.path), first.objectId);
    assert.equal(objectContentAddress(input), first.objectId);

    // A DIFFERENT payload for the same fingerprint is a DIFFERENT object (content, not identity).
    const other = store.writeObject({ ...input, payload: { summary: "a different extraction" } });
    assert.notEqual(other.objectId, first.objectId);
    assert.equal(other.created, true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("A2 a write leaves no .tmp-* file behind, and a stray temp file is IGNORED (not indexed)", () => {
  const root = tmpRoot("tmp");
  try {
    const store = createSemanticStore({ root, now: () => new Date("2026-12-16T02:00:00Z") });
    const written = store.writeObject(objectInputFor(root, taskRow("gap-t2"), "proposal"));
    assert.equal(fs.readdirSync(objectsDirOf(root)).some((n) => n.includes(".tmp-")), false);

    fs.writeFileSync(path.join(objectsDirOf(root), "deadbeef.tmp-1-abc"), "{ half a doc", "utf8");
    const rebuilt = store.rebuildIndex();
    assert.equal(rebuilt.ignoredTemporary, 1, "the debris is COUNTED, not silently swallowed");
    assert.equal(rebuilt.objectCount, 1, "it is not indexed as an object");
    assert.equal(rebuilt.index.entries.length, 1);
    assert.equal(rebuilt.index.entries[0].objectId, written.objectId);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ── B. the index is DERIVED: deleting it is recoverable ───────────────────────────────────────

test("B1 deleting index.json is `absent` (not an error), and a rebuild reproduces the mapping", () => {
  const root = tmpRoot("rebuild");
  try {
    const store = createSemanticStore({ root, now: () => new Date("2026-12-16T03:00:00Z") });
    const ac = store.writeObject(objectInputFor(root, taskRow("gap-t3"), "ac"));
    const dod = store.writeObject(objectInputFor(root, taskRow("gap-t3"), "dod"));
    const before = store.rebuildIndex();

    const mapping = (index) =>
      index.entries
        .map((e) => e.fingerprint + "=" + e.objectId)
        .sort();
    const expected = [mapping(before.index)];

    fs.rmSync(path.join(root, SEMANTIC_CACHE_LAYOUT.indexFile));
    const absent = store.readIndex();
    assert.equal(absent.state, "absent", "a deleted index is ABSENT — a real reading, not a failure");
    assert.equal(absent.reason !== null, true);
    assert.equal(store.resolve(before.index.entries[0].fingerprint).state, "miss", "with no index there is no hit to claim");

    const after = store.rebuildIndex();
    assert.equal(store.readIndex().state, "ok");
    assert.deepEqual(mapping(after.index), expected[0], "the rebuild must derive the same mapping from the object dir");
    assert.equal(after.objectCount, 2);
    assert.deepEqual([ac.objectId, dod.objectId].sort(), before.index.entries.map((e) => e.objectId).sort());
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ── C. tombstones are FACTS (index-independent), citations survive ───────────────────────────

test("C1 a deleted section is tombstoned, never a hit — and its object stays readable for an old citation", () => {
  const root = tmpRoot("tombstone");
  try {
    const store = createSemanticStore({ root, now: () => new Date("2026-12-16T04:00:00Z") });
    const input = objectInputFor(root, taskRow("gap-t4"), "plan");
    const written = store.writeObject(input);
    store.rebuildIndex();
    assert.equal(store.resolve(input.fingerprint).state, "hit");

    const { tombstone } = store.tombstone({
      fingerprint: input.fingerprint,
      objectId: written.objectId,
      taskId: input.taskId,
      slot: input.slot,
      occurrence: input.occurrence,
      reason: "section removed by task-body edit",
    });
    assert.equal(tombstone.objectId, written.objectId);

    const resolved = store.resolve(input.fingerprint);
    assert.equal(resolved.state, "tombstoned", "a deletion fact must not resolve as a hit");
    assert.equal(resolved.reason, "section removed by task-body edit");

    // The OBJECT IS NOT DELETED: an already-published report keeps a readable citation.
    assert.equal(fs.existsSync(written.path), true, "a tombstone must not delete the object file");
    const cited = store.readCitation(written.objectId);
    assert.ok(cited, "the old citation still resolves");
    assert.deepEqual(cited.payload, input.payload);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("C2 the tombstone SURVIVES index deletion + rebuild (it is a fact file, not an index entry)", () => {
  const root = tmpRoot("tombstone-rebuild");
  try {
    const store = createSemanticStore({ root, now: () => new Date("2026-12-16T05:00:00Z") });
    const input = objectInputFor(root, taskRow("gap-t5"), "dod");
    const written = store.writeObject(input);
    store.rebuildIndex();
    store.tombstone({ fingerprint: input.fingerprint, objectId: written.objectId, taskId: input.taskId, slot: input.slot, occurrence: input.occurrence });

    fs.rmSync(path.join(root, SEMANTIC_CACHE_LAYOUT.indexFile));
    const rebuilt = store.rebuildIndex();
    assert.equal(rebuilt.tombstoneCount, 1);
    assert.equal(
      store.resolve(input.fingerprint).state,
      "tombstoned",
      "if this reads `hit`, the tombstone lived only in the deleted index and the deletion was silently reversed",
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ── D. refused readings: dangling, corrupt, and the difference between them ──────────────────

test("D1 an index entry whose object vanished is `dangling`, and a rebuild turns it into an honest miss", () => {
  const root = tmpRoot("dangling");
  try {
    const store = createSemanticStore({ root, now: () => new Date("2026-12-16T06:00:00Z") });
    const input = objectInputFor(root, taskRow("gap-t6"), "ac");
    const written = store.writeObject(input);
    store.rebuildIndex();

    fs.rmSync(written.path);
    const stale = store.resolve(input.fingerprint);
    assert.equal(stale.state, "dangling", "an index pointing at nothing is NOT a hit (硬规则 3b)");
    assert.equal(stale.object, null);
    assert.equal(stale.objectId, written.objectId);

    const rebuilt = store.rebuildIndex();
    assert.equal(rebuilt.objectCount, 0);
    assert.equal(store.resolve(input.fingerprint).state, "miss", "after the rebuild it is a plain miss — work to do, not a reading");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("D2 a corrupt object file is REJECTED by rebuild (its bytes do not hash to its name)", () => {
  const root = tmpRoot("corrupt");
  try {
    const store = createSemanticStore({ root, now: () => new Date("2026-12-16T07:00:00Z") });
    const good = store.writeObject(objectInputFor(root, taskRow("gap-t7"), "proposal"));

    const bogusStem = "a".repeat(64);
    fs.writeFileSync(
      path.join(objectsDirOf(root), bogusStem + ".json"),
      JSON.stringify({ schema: "quay-extraction-object/v1", objectId: "sha256:" + bogusStem, fingerprint: "fp1:forged", taskId: "gap-t7", slot: "ac", occurrence: 0, sourceHash: "sha256:x" }),
      "utf8",
    );
    const rebuilt = store.rebuildIndex();
    assert.equal(rebuilt.rejectedCorrupt, 1, "a forged object must be counted as rejected");
    assert.equal(rebuilt.objectCount, 1, "only the real object is indexed");
    assert.equal(rebuilt.index.entries.some((e) => e.fingerprint === "fp1:forged"), false, "the forged fingerprint must not be indexed");
    assert.equal(store.resolve("fp1:forged").state, "miss");
    assert.equal(store.readObject(good.objectId) !== null, true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ── E. the plan path consumes this store (no model call site exists on it) ──────────────────

function fakeClient(tasks, malformed = []) {
  const calls = [];
  return {
    calls,
    async taskList(filter) {
      calls.push(filter);
      return { tasks, malformed };
    },
  };
}

async function planFor(root, tasks, options = {}) {
  const snapshot = await fakeClient(tasks).taskList({});
  return buildReportPlanDocument(
    { tasks: snapshot.tasks, malformed: snapshot.malformed, pages: 1, total: snapshot.tasks.length, provider: "native" },
    { root, ...options },
  );
}

test("E1 the plan reflects the store: an extraction object turns one section from miss to hit", async () => {
  const root = tmpRoot("plan-hit");
  try {
    const tasks = [taskRow("gap-p1")];
    const before = await planFor(root, tasks);
    assert.equal(before.sections.hit, 0);
    assert.equal(before.sections.total, 4);
    assert.equal(before.sections.miss, 4);
    assert.equal(before.sections.partition, true, "total must equal the sum of the five state buckets");
    assert.equal(before.evaluated, true);
    assert.equal(before.cache.index.state, "absent");

    const store = createSemanticStore({ root });
    const input = objectInputFor(root, tasks[0], "ac");
    store.writeObject(input);
    store.rebuildIndex();

    const after = await planFor(root, tasks);
    assert.equal(after.sections.hit, 1, "the cached AC extraction must be read as a HIT");
    assert.equal(after.sections.miss, 3);
    assert.equal(after.cache.objects, 1);
    assert.equal(after.cache.rebuildable, true);
    const acRow = after.tasks[0].sections.find((s) => s.slot === "ac");
    assert.equal(acRow.state, "hit");
    assert.equal(acRow.key, input.fingerprint);

    // A deferred section is its own state, never a miss and never a hit.
    const shortBody = bodyOf([["Proposal", long("p")], ["Acceptance Criteria", "tiny"], ["Definition of Done", long("d")]]);
    const deferredPlan = await planFor(root, [taskRow("gap-p2", shortBody)]);
    assert.equal(deferredPlan.sections.deferred, 1);
    assert.deepEqual(deferredPlan.sections.deferredSections.map((d) => d.slot), ["ac"]);
    assert.equal(deferredPlan.tasks[0].sections.find((s) => s.slot === "ac").state, "deferred");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("E2 independent shape states are counted, never folded into the section counts", async () => {
  const root = tmpRoot("plan-shape");
  try {
    const tasks = [
      taskRow("gap-recognized"),
      taskRow("gap-unrecognized", bodyOf([["Overview", long("overview")]])),
      taskRow("gap-missing", "a task with no headings at all, just prose about the work to do.\n"),
    ];
    const plan = await planFor(root, tasks);
    assert.equal(plan.snapshot.tasks, 3);
    assert.equal(plan.shapeStates.recognized, 1);
    assert.equal(plan.shapeStates["unrecognized-shape"], 1);
    assert.equal(plan.shapeStates["missing-shape"], 1);
    assert.equal(plan.sections.total, 4, "only the recognized task contributes sections");
    assert.deepEqual(
      plan.shapeStates.tasksWithoutShape.map((t) => t.taskId).sort(),
      ["gap-missing", "gap-unrecognized"],
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("E3 a Provider that returns NO bodies is a READ FAILURE (evaluated:false), not a store full of missing shapes", async () => {
  const root = tmpRoot("plan-nobodies");
  try {
    const plan = await planFor(root, [{ id: "gap-x", title: "t", status: "ready", labels: [], body: "" }]);
    assert.equal(plan.evaluated, false);
    assert.match(plan.reason, /no body text/);
    // The counts still exist, but a consumer is told not to read them as coverage.
    assert.equal(plan.shapeStates["missing-shape"], 1);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ── F. the REAL CLI path on a REAL fixture workspace (DoD: plan path consumes contract + store) ─

function makeWorkspace(tag) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `sem-ws-${tag}-`));
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "packages"), { recursive: true });
  fs.symlinkSync(path.join(REPO_ROOT, "packages", "quay-native"), path.join(root, "packages", "quay-native"));
  fs.writeFileSync(
    path.join(root, ".quay", "config.yml"),
    [
      "providers:",
      "  native:",
      "    enabled: true",
      '    path: "./packages/quay-native"',
      '    tasks_dir: "./tasks"',
      '    mcp_entry: ["node", "--no-warnings", "--experimental-strip-types", "./bin/quay-native.ts", "mcp"]',
      "    env:",
      '      QUAY_NATIVE_TASKS_DIR: "./tasks"',
      "",
    ].join("\n"),
    "utf8",
  );
  return root;
}

function writeTaskFile(root, id, status, body) {
  const text = [
    "---",
    "id: " + id,
    "title: fixture " + id,
    "status: " + status,
    "labels:",
    "  - gap",
    "parent: null",
    "children: []",
    "extra: {}",
    "---",
    body,
  ].join("\n");
  fs.writeFileSync(path.join(root, "tasks", id + ".md"), text, "utf8");
}

test("F1 `quay report plan --root <workspace> --json` prints ONE evaluated document and stays READ-ONLY", () => {
  const root = makeWorkspace("cli");
  try {
    writeTaskFile(root, "gap-cli-plan", "ready", BODY);
    writeTaskFile(root, "gap-cli-finding", "todo", bodyOf([["Finding", long("finding")], ["AC", long("ac")], ["DoD", long("dod")]]));
    writeTaskFile(root, "gap-cli-unknown", "todo", bodyOf([["Overview", long("overview")]]));
    writeTaskFile(root, "gap-cli-missing", "todo", "prose only, no headings\n");

    const res = spawnSync(
      process.execPath,
      ["--no-warnings", "--experimental-strip-types", path.join(REPO_ROOT, "packages", "quay", "bin", "quay.ts"), "report", "plan", "--root", root, "--json"],
      { encoding: "utf8", cwd: root },
    );
    assert.equal(res.status, 0, "report plan must exit 0 on an evaluated reading; stderr: " + res.stderr);
    const doc = JSON.parse(res.stdout);
    assert.equal(doc.command, "report plan");
    assert.equal(doc.schema, "quay-report-plan/v1");
    assert.equal(doc.evaluated, true);
    assert.equal(doc.snapshot.tasks, 4);
    assert.equal(doc.contract.canonicalizationVersion, "quay-section-canonicalization/v1");
    assert.equal(doc.contract.extractionContract, "quay-section-extraction/v1");
    assert.equal(doc.shapeStates.recognized, 2);
    assert.equal(doc.shapeStates["unrecognized-shape"], 1);
    assert.equal(doc.shapeStates["missing-shape"], 1);
    assert.equal(doc.sections.total, 7, "4 (plan shape) + 3 (finding shape)");
    assert.equal(doc.sections.partition, true);
    assert.equal(doc.sections.hit, 0);
    assert.equal(doc.sections.miss, 7);
    assert.match(doc.cache.scope, /^ws:[0-9a-f]{16}$/);
    assert.equal(doc.cache.rebuildable, true);
    assert.equal(doc.cache.index.state, "absent");

    // READ-ONLY: a plan writes no cache file. (The rebuildability probe is a DRY rebuild.)
    assert.equal(fs.existsSync(path.join(root, SEMANTIC_CACHE_LAYOUT.dir)), false, "report plan must not create the cache dir");

    // NEGATIVE arm: a sub-verb this build does not ship fails loudly instead of printing nothing.
    // (`run` is shipped by gap-quay-full-history-report-generation, so the probe uses a verb that
    // is not part of the family at all — the arm's claim is 「an unknown sub-verb is named」, not
    // 「run is unknown」.)
    const unsupported = spawnSync(
      process.execPath,
      ["--no-warnings", "--experimental-strip-types", path.join(REPO_ROOT, "packages", "quay", "bin", "quay.ts"), "report", "archive", "--root", root],
      { encoding: "utf8", cwd: root },
    );
    assert.equal(unsupported.status, 2);
    // The family list is pinned exactly, so the pin moves with the shipped verb set (the `archive`
    // probe still proves an unknown verb is named). This has moved TWICE now:
    //   1st: `preview` joined it in gap-quay-partial-report-during-warmup.
    //   2nd: `query` and `evidence` joined it on 2026-12-30 in 7be52a09e (AC-1107,
    //        gap-domain-history-public-query-evidence) — which did not move this pin, so the
    //        AC-1011 replay went red on a usage line whose product side was correct.
    // The single source of truth for the intended order is the usage line in
    // packages/quay/src/cli/report.ts:1124 — when you add a public `quay report` verb there,
    // move this pin to match in the SAME change.
    assert.match(unsupported.stderr, /usage: quay report <plan\|run\|status\|cancel\|show\|latest\|validate\|query\|evidence\|preview>/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("F2 the MCP `report_plan` tool answers the SAME document (one implementation, two surfaces)", async () => {
  const root = makeWorkspace("mcp");
  try {
    writeTaskFile(root, "gap-mcp-plan", "ready", BODY);
    writeTaskFile(root, "gap-mcp-unknown", "todo", bodyOf([["Overview", long("overview")]]));

    const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
    const { StdioClientTransport } = await import("@modelcontextprotocol/sdk/client/stdio.js");
    const env = { ...process.env };
    delete env.CLAUDE_PLUGIN_ROOT;
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ["--no-warnings", "--experimental-strip-types", path.join(REPO_ROOT, "packages", "quay", "bin", "quay.ts"), "mcp"],
      cwd: root,
      env,
      stderr: "pipe",
    });
    const client = new Client({ name: "quay-semantic-store-replay", version: "0.0.1" });
    await client.connect(transport);
    try {
      const res = await client.callTool({ name: "report_plan", arguments: {} });
      assert.notEqual(res.isError, true, "report_plan must not error on a healthy workspace: " + JSON.stringify(res.content));
      const doc = res.structuredContent && res.structuredContent.schema ? res.structuredContent : JSON.parse(res.content[0].text);
      assert.equal(doc.schema, "quay-report-plan/v1");
      assert.equal(doc.evaluated, true);
      assert.equal(doc.snapshot.tasks, 2);
      assert.equal(doc.sections.total, 4);
      assert.equal(doc.shapeStates["unrecognized-shape"], 1);
      assert.match(doc.cache.scope, /^ws:[0-9a-f]{16}$/);
      assert.equal(doc.contract.canonicalizationVersion, "quay-section-canonicalization/v1");
      // The MCP surface bounds ROWS (default 200) but never the COUNTS — here nothing is omitted.
      assert.equal(doc.tasksOmitted, 0);
    } finally {
      await client.close();
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
