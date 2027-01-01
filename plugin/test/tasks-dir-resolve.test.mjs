// @test-group engine
// tasks-dir-resolve.test.mjs — the ONE judge of "where is the task store of the workspace at <root>?"
// (routine `semantic-dedup-scan`, finding `resolve-tasks-dir-fork`, runId
// `semantic-dedup-scan-1798803948836`).
//
// The defect: extension-point-criteria-check.ts and malformed-task-check.ts each declared a
// `resolveTasksDir` for the same question and answered differently — one scraped the FIRST
// `tasks_dir:` line out of `.quay/config.yml` with a regex, the other loaded the real config
// (`loadConfig` → `activeProvider` → `loaded.workspaceRoot`). The fixture below is the input where
// the two answers DIVERGE, so a regression back to either local copy goes red:
//
//   providers:
//     github: { enabled: true, tasks_dir: "./github-tasks" }   ← first `tasks_dir:` line in the file
//     native: { enabled: true, tasks_dir: "./native-tasks" }   ← the native provider's own answer
//
//   regex arm  → <root>/github-tasks    (blind to WHICH provider the line belongs to)
//   config arm → <root>/native-tasks    (activeProvider(loaded, "native"))
//
// Covered here:
//   1. provider selection — the native provider's `tasks_dir` wins, not the first line in the file.
//   2. workspaceRoot base — a root that is a SUBDIRECTORY resolves against the config's own root.
//   3. the loader is ours, the config is the target's — a target with no `packages/` tree still gets
//      its DECLARED tasks_dir (the pre-fix body imported the config MODULE from `<root>`, threw, and
//      silently fell through to `<root>/tasks`).
//   4. fallback arm — no config ⇒ `<root>/tasks`, and the reading SAYS it fell back (硬规则 3b).
//   5. regression guard — neither consumer carries a private copy any more (只删不引 also goes red).
//
// Run:
//   scripts/test.sh plugin/test/tasks-dir-resolve.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { resolveTasksDir, resolveTasksDirReading } from "../scripts/tasks-dir-resolve.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");

const PROVIDERS_BLOCK = [
  "providers:",
  "  github:",
  "    enabled: true",
  '    tasks_dir: "./github-tasks"',
  '    mcp_entry: ["node", "./github.ts", "mcp"]',
  "  native:",
  "    enabled: true",
  '    path: "./packages/quay-native"',
  '    tasks_dir: "./native-tasks"',
  '    mcp_entry: ["node", "./native.ts", "mcp"]',
  "",
].join("\n");

function makeWorkspace(providers = PROVIDERS_BLOCK) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tasks-dir-resolve-"));
  fs.mkdirSync(path.join(tmp, ".quay"), { recursive: true });
  if (providers !== null) fs.writeFileSync(path.join(tmp, ".quay", "config.yml"), providers, "utf8");
  return tmp;
}

// ── 1. provider selection: the NATIVE provider's tasks_dir, not the first line in the file ────────
test("provider selection: the native provider's tasks_dir wins over the first tasks_dir: line", async () => {
  const tmp = makeWorkspace();
  try {
    const reading = await resolveTasksDirReading(tmp);
    assert.equal(reading.dir, path.join(tmp, "native-tasks"));
    assert.equal(reading.source, "config");
    assert.equal(reading.providerId, "native");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── 2. workspaceRoot base: a subdirectory root resolves against the config's OWN root ─────────────
test("workspaceRoot base: a root inside the workspace resolves against the workspace root", async () => {
  const tmp = makeWorkspace();
  const subdir = path.join(tmp, "plugin", "scripts");
  fs.mkdirSync(subdir, { recursive: true });
  try {
    const reading = await resolveTasksDirReading(subdir);
    // ⛔ NOT <subdir>/native-tasks — the regex arm resolved against --root and got exactly that.
    assert.equal(reading.dir, path.join(tmp, "native-tasks"));
    assert.equal(reading.workspaceRoot, tmp);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── 3. the loader is ours: a target with no packages/ tree still gets its DECLARED store ──────────
test("a target workspace without packages/ still resolves its declared tasks_dir", async () => {
  const tmp = makeWorkspace();
  try {
    assert.equal(fs.existsSync(path.join(tmp, "packages")), false, "fixture must have no packages/ tree");
    // The pre-fix body imported <root>/packages/quay/src/config.ts, threw, and returned <root>/tasks.
    assert.equal(await resolveTasksDir(tmp), path.join(tmp, "native-tasks"));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── 4. fallback arm: no config ⇒ <root>/tasks, and the reading NAMES the arm ─────────────────────
test("fallback: no config ⇒ <root>/tasks with an honest `fallback` reading", async () => {
  const tmp = makeWorkspace(null);
  try {
    const reading = await resolveTasksDirReading(tmp);
    assert.equal(reading.dir, path.join(tmp, "tasks"));
    assert.equal(reading.source, "fallback");
    assert.equal(reading.providerId, null);
    assert.equal(reading.workspaceRoot, null);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("fallback: a config with NO native provider ⇒ <root>/tasks", async () => {
  const tmp = makeWorkspace(
    ["providers:", "  github:", "    enabled: true", '    tasks_dir: "./github-tasks"', ""].join("\n"),
  );
  try {
    const reading = await resolveTasksDirReading(tmp);
    assert.equal(reading.dir, path.join(tmp, "tasks"));
    assert.equal(reading.source, "fallback");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── 5. regression guard: no private copy survives in either consumer ─────────────────────────────
// Deleting a consumer's import WITHOUT wiring the shared one also goes red (§ 只删不引).
test("neither consumer carries its own resolveTasksDir body; both import the shared one", () => {
  const consumers = [
    "plugin/scripts/malformed-task-check.ts",
    "plugin/scripts/extension-point-criteria-check.ts",
  ];
  const DEF = /(?:async\s+)?function\s+resolveTasksDir\s*\(/;
  for (const rel of consumers) {
    const src = fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
    assert.equal(DEF.test(src), false, `${rel} must not define resolveTasksDir itself`);
    assert.match(src, /from "\.\/tasks-dir-resolve\.ts"/, `${rel} must import the shared resolver`);
  }
  // The shared module is the single body (measure, don't assume: the count is the assertion).
  const shared = fs.readFileSync(path.join(REPO_ROOT, "plugin/scripts/tasks-dir-resolve.ts"), "utf8");
  assert.match(shared, /export async function resolveTasksDir\s*\(/);
});
