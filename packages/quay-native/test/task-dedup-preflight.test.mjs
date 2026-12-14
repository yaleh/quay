// @test-group product
// task-dedup-preflight.test.mjs — the CREATE dedup preflight on `task_write`
// (gap-task-create-dedup-preflight).
//
// WHY THIS FILE EXISTS: on 2026-12-13 `gap-quay-suite-provider-home-isolation` was CREATED and
// `superseded` 21 seconds later — a duplicate of `gap-suite-child-provider-home-isolation`, which
// was in flight at the time and already cited by another task's Evidence. The dedup step was
// PROMPT-LEVEL, so "write first, read later" bypassed it. The matcher
// (`packages/quay/src/domain/task-dedup.ts`) + the native MCP server's create preflight make it
// mechanical — ADVISORY only: warnings + one carrier line, never a blocked write.
//
// ARMS (one per AC):
//   AC1  the PURE matcher: duplicate pair scores above threshold with a reason; an unrelated task
//        scores nothing; `topN` caps the list; a candidate never matches itself.
//   AC2  the MCP create path returns `warnings` naming the neighbour AND appends one
//        `<workspaceRoot>/.quay/task-create-dedup.jsonl` line. The non-create path returns the
//        pre-change shape and appends nothing.
//   AC3  negative controls: the real incident pair hits; an unrelated create does not; a
//        non-create write does not.
//   AC4  the readings below are the ones recorded on the task (response text + carrier lines).
//
// ⛔ The MCP server is driven over REAL stdio (the same transport the provider ships), not by
// importing the handler — the warning must cross the ABI, not just exist in a local variable.
//
// Run: node --test packages/quay-native/test/task-dedup-preflight.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import {
  DEDUP_MIN_SCORE,
  nearestTasks,
  titleTokens,
  touchesOf,
} from "../../quay/src/domain/task-dedup.ts";
import { QUAY_NATIVE_CLI } from "../../quay/test/helpers/cli-entry.mjs";

// The incident pair, verbatim from the 2026-12-13 files (titles trimmed only of the YAML fold
// whitespace). The duplicate is the one that was created second and immediately superseded.
const SIBLING_ID = "gap-suite-child-provider-home-isolation";
const SIBLING_TITLE =
  "full-suite-runner 为 suite 子进程隔离 provider HOME：per-run HOME/CODEX_HOME/CLAUDE_CONFIG_DIR，防止目标仓测试把转写写进操作者真实 home";
const DUPLICATE_ID = "gap-quay-suite-provider-home-isolation";
const DUPLICATE_TITLE =
  "quay suite：provider-spawning 入口隔离 HOME/CODEX_HOME/CLAUDE_CONFIG_DIR（配套 gap-temporary-projects-cleanup-center）";

const SIBLING_BODY = [
  "## Finding",
  "The full-suite runner must give every suite child its own provider HOME so a target repo's",
  "tests cannot write transcripts into the operator's real home directory.",
  "",
  "## Touches",
  `- tasks/${SIBLING_ID}.md`,
  "- plugin/scripts/full-suite-runner.ts",
  "- plugin/test/full-suite-runner-provider-home-isolation.test.mjs",
  "",
].join("\n");

const DUPLICATE_BODY = [
  "## Finding",
  "quay suite: isolate HOME/CODEX_HOME/CLAUDE_CONFIG_DIR for provider-spawning entry points.",
  "",
  "## Touches",
  `- tasks/${DUPLICATE_ID}.md`,
  "- scripts/cold-start-e2e.sh",
  "- scripts/cold-start-oneliner-e2e.sh",
  "",
].join("\n");

// A genuinely unrelated task: no shared Touches, no shared meaningful title token, and not even
// the ubiquitous `gap` label — so its score is 0, not merely below threshold.
const UNRELATED_ID = "zzz-unrelated-yaml-colon-escaping";
const UNRELATED_TITLE = "yaml frontmatter colon escaping inside parser values";
const UNRELATED_BODY = [
  "## Finding",
  "A value starting with --- crashes the flag parser; the frontmatter parser must not.",
  "",
  "## Touches",
  `- tasks/${UNRELATED_ID}.md`,
  "- packages/quay-native/src/yaml-frontmatter.ts",
  "",
].join("\n");

// ── AC1 — the pure matcher ──────────────────────────────────────────────────────────────────────

test("AC1 — the incident pair is named, above threshold, with a reason", () => {
  const sibling = { id: SIBLING_ID, title: SIBLING_TITLE, body: SIBLING_BODY, labels: ["gap"] };
  const unrelated = { id: UNRELATED_ID, title: UNRELATED_TITLE, body: UNRELATED_BODY, labels: ["yaml"] };
  const matches = nearestTasks(
    { id: DUPLICATE_ID, title: DUPLICATE_TITLE, body: DUPLICATE_BODY, labels: ["gap"] },
    [sibling, unrelated],
  );
  assert.equal(matches.length, 1, `expected exactly the sibling, got ${JSON.stringify(matches)}`);
  assert.equal(matches[0].id, SIBLING_ID);
  assert.ok(matches[0].score >= DEDUP_MIN_SCORE, `score ${matches[0].score} must clear ${DEDUP_MIN_SCORE}`);
  assert.match(matches[0].reason, /title tokens overlap/);
  // The unrelated task is absent — not merely ranked last.
  assert.ok(!matches.some((m) => m.id === UNRELATED_ID));
});

test("AC1 — an unrelated candidate produces NO match, and a task never matches itself", () => {
  const sibling = { id: SIBLING_ID, title: SIBLING_TITLE, body: SIBLING_BODY, labels: ["gap"] };
  const candidate = { id: UNRELATED_ID, title: UNRELATED_TITLE, body: UNRELATED_BODY, labels: ["yaml"] };
  assert.deepEqual(nearestTasks(candidate, [sibling]), []);

  // Self-exclusion is positional, not incidental: the same object in the snapshot is skipped.
  assert.deepEqual(nearestTasks(candidate, [candidate]), []);
  // …and an EMPTY snapshot is empty, never "the candidate itself" (the pre-write reading).
  assert.deepEqual(nearestTasks(candidate, []), []);
});

test("AC1 — Touches overlap alone is a strong signal; topN caps the returned list", () => {
  const baseTouches = "## Touches\n- packages/quay/src/shared.ts\n- packages/quay/src/other.ts\n";
  const candidate = {
    id: "candidate",
    title: "zzz alpha",
    body: `${baseTouches}- tasks/candidate.md\n`,
    labels: [],
  };
  const sameFiles = ["a", "b", "c", "d"].map((id) => ({
    id,
    title: `zzz ${id}`,
    body: `${baseTouches}- tasks/${id}.md\n`,
    labels: [],
  }));
  const all = nearestTasks(candidate, sameFiles);
  assert.equal(all.length, 3, "default topN is 3");
  assert.ok(all.every((m) => m.score >= DEDUP_MIN_SCORE));
  assert.deepEqual(
    nearestTasks(candidate, sameFiles, 1).map((m) => m.id),
    ["a"],
    "topN=1 keeps the deterministic first (ties break by id)",
  );
});

test("AC1 — the shared readers are the Touches/title ones, not a second copy", () => {
  const task = { id: "t", title: "Provider HOME isolation, per-run", body: SIBLING_BODY };
  assert.deepEqual(touchesOf(task), [
    `tasks/${SIBLING_ID}.md`,
    "plugin/scripts/full-suite-runner.ts",
    "plugin/test/full-suite-runner-provider-home-isolation.test.mjs",
  ]);
  assert.deepEqual(titleTokens(task.title), ["provider", "home", "isolation", "per", "run"]);
});

// ── AC2/AC3 — the MCP create path over real stdio ──────────────────────────────────────────────

function carrierPath(workspaceRoot) {
  return path.join(workspaceRoot, ".quay", "task-create-dedup.jsonl");
}

function readCarrier(workspaceRoot) {
  const file = carrierPath(workspaceRoot);
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line));
}

async function connectNative(tasksDir) {
  const transport = new StdioClientTransport({
    command: "node",
    args: [QUAY_NATIVE_CLI, "mcp"],
    cwd: path.join(path.dirname(QUAY_NATIVE_CLI), "..", "bin"),
    env: { ...process.env, QUAY_NATIVE_TASKS_DIR: tasksDir },
  });
  const client = new Client({ name: "task-dedup-preflight-test", version: "0.0.1" });
  await client.connect(transport);
  return client;
}

async function writeTask(client, args) {
  return client.callTool({ name: "task_write", arguments: args });
}

test("AC2/AC3/AC4 — duplicate create warns + traces; unrelated and non-create do not", async (t) => {
  // The workspace root is the parent of tasks/ — the carrier lands there, NOT in the shared
  // /tmp/.quay/ (the store's status-event writer documents that exact trap).
  const workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), "quay-task-dedup-"));
  const tasksDir = path.join(workspaceRoot, "tasks");
  fs.mkdirSync(tasksDir, { recursive: true });
  t.after(() => fs.rmSync(workspaceRoot, { recursive: true, force: true }));

  // Seed the in-flight sibling through the CLI (create is CLI-only, and this keeps the CLI path
  // from triggering the MCP preflight).
  execFileSync(
    "node",
    [QUAY_NATIVE_CLI, "task", "create", SIBLING_ID, "--title", SIBLING_TITLE, "--body", SIBLING_BODY],
    { env: { ...process.env, QUAY_NATIVE_TASKS_DIR: tasksDir }, stdio: "pipe" },
  );

  const client = await connectNative(tasksDir);
  t.after(() => client.close());

  // ── arm A: the real incident duplicate — warning names the sibling, carrier has 1 row ────────
  const dup = await writeTask(client, {
    id: DUPLICATE_ID,
    title: DUPLICATE_TITLE,
    labels: ["gap"],
    body: DUPLICATE_BODY,
  });
  assert.ok(!dup.isError, `the create must NOT be blocked: ${JSON.stringify(dup.content)}`);
  const dupWarnings = dup.structuredContent?.warnings ?? [];
  const dedupWarning = dupWarnings.find((w) => w.startsWith("task-create-dedup:"));
  assert.ok(dedupWarning, `expected a dedup warning, got ${JSON.stringify(dupWarnings)}`);
  assert.ok(dedupWarning.includes(SIBLING_ID), `warning must name ${SIBLING_ID}: ${dedupWarning}`);
  assert.match(dedupWarning, /score \d/);
  assert.match(dedupWarning, /NOT blocked/);
  assert.equal(dup.structuredContent.task.id, DUPLICATE_ID);

  let rows = readCarrier(workspaceRoot);
  assert.equal(rows.length, 1, `carrier must have exactly 1 row: ${JSON.stringify(rows)}`);
  assert.equal(rows[0].id, DUPLICATE_ID);
  assert.equal(rows[0].created, true);
  assert.equal(rows[0].nearest[0].id, SIBLING_ID);
  assert.ok(rows[0].nearest[0].score >= DEDUP_MIN_SCORE);
  assert.ok(typeof rows[0].ts === "string" && Number.isFinite(Date.parse(rows[0].ts)));

  // ── arm B: an unrelated create — no warning, carrier row with nearest: [] ───────────────────
  const unrelated = await writeTask(client, {
    id: UNRELATED_ID,
    title: UNRELATED_TITLE,
    labels: ["yaml"],
    body: UNRELATED_BODY,
  });
  assert.ok(!unrelated.isError);
  assert.equal(
    unrelated.structuredContent?.warnings,
    undefined,
    `an unrelated create must carry no warnings: ${JSON.stringify(unrelated.structuredContent?.warnings)}`,
  );
  assert.equal(unrelated.structuredContent.task.id, UNRELATED_ID);

  rows = readCarrier(workspaceRoot);
  assert.equal(rows.length, 2, `carrier must have 2 rows: ${JSON.stringify(rows)}`);
  assert.equal(rows[1].id, UNRELATED_ID);
  assert.deepEqual(rows[1].nearest, []);

  // ── arm C: a NON-create write — pre-change response shape, no carrier row ───────────────────
  const edited = await writeTask(client, { id: SIBLING_ID, title: `${SIBLING_TITLE} (edited)` });
  assert.ok(!edited.isError);
  assert.equal(
    edited.structuredContent?.warnings,
    undefined,
    `a non-create write must not gain warnings: ${JSON.stringify(edited.structuredContent?.warnings)}`,
  );
  assert.equal(edited.structuredContent.task.id, SIBLING_ID);
  assert.equal(edited.structuredContent.task.title, `${SIBLING_TITLE} (edited)`);
  assert.equal(
    readCarrier(workspaceRoot).length,
    2,
    "a non-create write must not append a dedup row",
  );
});
