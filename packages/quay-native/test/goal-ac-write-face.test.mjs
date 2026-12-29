// @test-group product
// goal-ac-write-face.test.mjs — AC-190's rule ON THE WRITER'S PATH
// (tasks/gap-ac190-write-face-rule-unreachable-under-no-verify).
//
// THE DEFECT THIS SUITE PINS: the rule "a NEW `delivery-critical` task must declare a top-level
// `goal_ac`" was implemented at the git `pre-commit` hook (precommit-guard.ts ③), and the production
// filing path never reaches a hook — `task_write` → `store.ts write()` → `commitStoreWrite()` →
// `git commit --no-verify` (store-commit.ts:13-15 puts `--no-verify` in the DESIGN; measured 370/400
// of the last 400 `tasks/` commits are store-commit-shaped). So the judgment was structurally
// unreachable exactly where violations are born.
//
// EVERY CASE BELOW GOES THROUGH THE REAL ABI WRITE PATH (`store.write()` / the native CLI), ⛔ never a
// bare call of the pure predicate — 硬规则 4 推论三: a fixture proves "can produce", not "did
// produce"; the previous fix's own e2e walked the HAND path and was green while the writer path
// stayed unpoliced. The pure predicate is exercised only for the double-direction READING (AC8).
//
// Four axes, each driven to BOTH values (硬规则 4):
//   AC4  negative control — create + `delivery-critical` + no `goal_ac` ⇒ REJECTED, nothing on disk
//   AC5  reverse control  — the same record WITH a top-level `goal_ac` ⇒ written, on disk, committed
//   AC6  grandfathered    — a PRE-EXISTING delivery-critical task without goal_ac gets a status flip ⇒
//                           allowed (over the REAL repo's whole tasks/ reading, not just a fixture)
//   AC7  third party      — a workspace with NO goal layer ⇒ never blocked
//
// Run: scripts/test.sh packages/quay-native/test/goal-ac-write-face.test.mjs

import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync, spawnSync } from "node:child_process";
import { createStore } from "../src/store.ts";
import { QUAY_NATIVE_CLI } from "../../quay/test/helpers/cli-entry.mjs";
import { parseFrontmatterCompletely } from "../../quay/src/task-parsing.ts";
import {
  AC1075_SCOPE,
  ACTIVATION_LINE_ISO,
  DELIVERY_CRITICAL_LABEL,
  GOAL_CARRIER_DIR_NAME,
  INJECTED_UNBACKED_ID,
  acInScopeIds,
  activationLineMs,
  activeAcIds,
  goalCarrierHasRecords,
  hasGoalAc,
  isDeliveryCritical,
  judgeGoalAcOnCreate,
  judgeStagedDeliveryCritical,
  writeFaceRejectionOnCreate,
} from "../../quay/src/goal-ac-write-face.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..", "..");
const DETECTOR = path.join(REPO_ROOT, "plugin", "scripts", "long-term-guarantee-goal-backed-check.ts");
const GUARD_SRC = path.join(REPO_ROOT, "plugin", "scripts", "precommit-guard.ts");
const DETECTOR_SRC = path.join(REPO_ROOT, "plugin", "scripts", "long-term-guarantee-goal-backed-check.ts");
const STORE_SRC = path.join(REPO_ROOT, "packages", "quay-native", "src", "store.ts");
const CORE_SRC = path.join(REPO_ROOT, "packages", "quay", "src", "goal-ac-write-face.ts");

/** The refusal message this suite keys on — the AC-190 judgment is the ONLY thing that emits it. */
const REFUSAL_RE = /refusing to create task "/;

// ── fixtures ────────────────────────────────────────────────────────────────────────────────────────
// Fixtures live in a process-private temp dir, ⛔ never under the checked-in tree
// (checked-in-write-check judges the resolved path; a fixture inside the repo races every concurrent
// whole-tree copier — gap-fixture-dir-write-races-whole-tree-copy).

function git(root, ...args) {
  return execFileSync("git", ["-c", "core.hooksPath=/dev/null", ...args], {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

/** Every temp workspace this file creates, cleaned in ONE `after()` — the `_createdDirs` + after()
 *  carrier pattern tmp-leak-pairing-check pairs on. An unpaired `mkdtempSync` is a hard RED gate
 *  (the 2026-08-12 /tmp audit: 3389 leftover dirs / 1.1GB), so the pairing is structural here, not a
 *  thing the author remembers to do per test. */
const _createdDirs = [];
after(() => {
  for (const d of _createdDirs) fs.rmSync(d, { recursive: true, force: true });
});

/**
 * A disposable git workspace. `goalLayer` picks the enable condition's value:
 *   "records" — goals/ holds ≥1 goal-layer record      ⇒ the rule is ENABLED
 *   "empty"   — goals/ exists but is empty (the shape quay-init lays down) ⇒ DISABLED
 *   "absent"  — no goals/ at all                        ⇒ DISABLED
 */
function makeWorkspace(goalLayer = "records") {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `quay-ac190-${goalLayer}-`));
  _createdDirs.push(root);
  const tasksDir = path.join(root, "tasks");
  fs.mkdirSync(tasksDir, { recursive: true });
  if (goalLayer !== "absent") {
    const goalDir = path.join(root, GOAL_CARRIER_DIR_NAME);
    fs.mkdirSync(goalDir, { recursive: true });
    if (goalLayer === "records") {
      fs.writeFileSync(
        path.join(goalDir, "AC-1-fixture.md"),
        "---\nid: AC-1\ntitle: fixture AC\nstatus: achieved\nkind: criterion\ngoal: GOAL-1\n---\nbody\n",
      );
    }
  }
  git(root, "init", "-q");
  git(root, "config", "user.email", "t@example.com");
  git(root, "config", "user.name", "T");
  git(root, "config", "commit.gpgsign", "false");
  fs.writeFileSync(path.join(root, "README.md"), "x\n");
  git(root, "add", "-A");
  git(root, "commit", "-q", "--no-verify", "-m", "init");
  return { root, tasksDir, goalDir: path.join(root, GOAL_CARRIER_DIR_NAME), store: createStore(tasksDir, { defaultStatus: "todo" }) };
}

/** A minimal task file carrying `delivery-critical` (+ the label set a real filing has). */
function dcTaskText(id, { goalAc = null } = {}) {
  const fm = [`id: ${id}`, "title: t", "status: todo"];
  if (goalAc) fm.push(`goal_ac: ${goalAc}`);
  fm.push("labels:", "  - gap", `  - ${DELIVERY_CRITICAL_LABEL}`);
  return `---\n${fm.join("\n")}\n---\n\n## Proposal\n\ntext\n`;
}

// ── AC4 负控制：创建 + delivery-critical + 无 goal_ac ⇒ 拒（真实写路径） ────────────────────────────

test("AC4 — a NEW delivery-critical task without goal_ac is REFUSED through store.write() and does NOT land on disk", () => {
  const ws = makeWorkspace("records");
  assert.equal(goalCarrierHasRecords(ws.goalDir), true, "fixture precondition: the goal layer is present ⇒ the rule is ENABLED");

  let threw = null;
  try {
    ws.store.write("gap-new-dc", { title: "t", status: "todo", labels: ["gap", DELIVERY_CRITICAL_LABEL] }, { create: true });
  } catch (e) {
    threw = e;
  }
  assert.ok(threw, "creating a delivery-critical task without goal_ac must throw through the REAL ABI write path");
  // Attributable: the id, what is missing, and how to fix it (the spec's "含 task id + 缺什么 + 怎么补").
  assert.match(threw.message, /gap-new-dc/, "the refusal names the task id");
  assert.match(threw.message, /goal_ac/, "the refusal names the missing field");
  assert.match(threw.message, /Fix:/, "the refusal says how to fix it");
  assert.match(threw.message, new RegExp(DELIVERY_CRITICAL_LABEL), "the refusal names the label that caused it");
  // The rollback arm that matters for a creation: the file is NOT on disk.
  assert.equal(fs.existsSync(path.join(ws.tasksDir, "gap-new-dc.md")), false, "the refused task must NOT be on disk");
  // …and nothing was committed either (no half-visible record in git history).
  const log = git(ws.root, "log", "--oneline", "--", "tasks/gap-new-dc.md");
  assert.equal(log.trim(), "", "no commit may exist for the refused task");
});

test("AC4 — the same refusal reaches the CLI/ABI surface: `task create` exits non-zero and writes nothing", () => {
  const ws = makeWorkspace("records");
  const res = spawnSync(
    process.execPath,
    [
      "--no-warnings",
      "--experimental-strip-types",
      QUAY_NATIVE_CLI,
      "task",
      "create",
      "gap-new-dc-cli",
      "--title",
      "t",
      "--labels",
      `gap,${DELIVERY_CRITICAL_LABEL}`,
    ],
    { encoding: "utf8", env: { ...process.env, QUAY_NATIVE_TASKS_DIR: ws.tasksDir } },
  );
  assert.notEqual(res.status, 0, `task create must exit non-zero, got ${res.status}\nstdout=${res.stdout}\nstderr=${res.stderr}`);
  assert.match(res.stderr + res.stdout, REFUSAL_RE, "the CLI surfaces the attributable refusal, not a bare crash");
  assert.equal(fs.existsSync(path.join(ws.tasksDir, "gap-new-dc-cli.md")), false, "the refused task must NOT be on disk");
});

// ── AC5 反向对照：同一内容补上顶层 goal_ac ⇒ 落盘 + 提交成功 ──────────────────────────────────────

test("AC5 — the SAME task WITH a top-level goal_ac is written, lands on disk, and is committed", () => {
  const ws = makeWorkspace("records");
  const written = ws.store.write(
    "gap-new-dc",
    { title: "t", status: "todo", labels: ["gap", DELIVERY_CRITICAL_LABEL], goal_ac: "AC-1" },
    { create: true },
  );
  assert.ok(written, "the reverse control must succeed (the judgment can take the value false)");
  assert.equal(written.goal_ac, "AC-1");
  const file = path.join(ws.tasksDir, "gap-new-dc.md");
  assert.equal(fs.existsSync(file), true, "the accepted task IS on disk");
  assert.match(fs.readFileSync(file, "utf8"), /^goal_ac: AC-1$/m, "the top-level field is really there");
  // The commit half of AC5: the store's own branch-aware commit ran.
  const log = git(ws.root, "log", "--oneline", "--", "tasks/gap-new-dc.md").trim();
  assert.ok(log !== "", "the accepted write must be committed (the store's post-write commit ran)");
  const inHead = git(ws.root, "show", "HEAD:tasks/gap-new-dc.md");
  assert.match(inHead, /^goal_ac: AC-1$/m, "the committed blob carries the field");
});

// ── AC6 不误伤：存量被翻状态 ⇒ 放行；无标签不触发 ────────────────────────────────────────────────

test("AC6 — a PRE-EXISTING delivery-critical task without goal_ac is NOT blocked when its status is flipped", () => {
  const ws = makeWorkspace("records");
  const file = path.join(ws.tasksDir, "gap-old-unbacked.md");
  fs.writeFileSync(file, dcTaskText("gap-old-unbacked"));
  const flipped = ws.store.write("gap-old-unbacked", { status: "ready" });
  assert.equal(flipped?.status, "ready", "flipping stock status must be allowed");
  assert.match(fs.readFileSync(file, "utf8"), /^status: ready$/m);
});

test("AC6 — a NEW task with NO delivery-critical label is not affected by this rule", () => {
  const ws = makeWorkspace("records");
  const written = ws.store.write("gap-plain", { title: "t", status: "todo", labels: ["gap", "mechanism"] }, { create: true });
  assert.equal(written?.id, "gap-plain", "an unlabelled task is outside this judgment's population");
});

test("AC6 — REAL REPO reading: over the WHOLE tasks/ store, pre-existing delivery-critical tasks without goal_ac flip freely, while creation is still refused in the SAME store", () => {
  // The reading must be over the real task corpus (⛔ not just a fixture) AND the enable condition
  // must be genuinely ON during it — otherwise "nothing was blocked" is the vacuous reading of a
  // switched-off gate (硬规则 4: a reading that cannot take the other value is not a measurement).
  const ws = makeWorkspace("records");
  const realTasksDir = path.join(REPO_ROOT, "tasks");
  for (const f of fs.readdirSync(realTasksDir).filter((f) => f.endsWith(".md"))) {
    fs.cpSync(path.join(realTasksDir, f), path.join(ws.tasksDir, f));
  }

  const stock = [];
  for (const f of fs.readdirSync(ws.tasksDir).filter((f) => f.endsWith(".md"))) {
    const raw = fs.readFileSync(path.join(ws.tasksDir, f), "utf8");
    const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (!m) continue;
    const fm = parseFrontmatterCompletely(m[1]);
    if (isDeliveryCritical(fm) && !hasGoalAc(fm)) stock.push(f.replace(/\.md$/, ""));
  }
  assert.ok(stock.length > 0, `the real repo must still carry stock delivery-critical tasks without goal_ac for this reading to be non-vacuous (found ${stock.length})`);

  // (a) the grandfathering: every stock task flips without the AC-190 judgment firing.
  let flipped = 0;
  let committedId = null;
  const otherFailures = [];
  for (const id of stock) {
    try {
      ws.store.write(id, { status: "ready" }, { commit: false });
      flipped += 1;
      if (committedId === null) committedId = id;
    } catch (e) {
      if (REFUSAL_RE.test(String(e?.message))) {
        assert.fail(`stock task ${id} was blocked by the AC-190 write face — grandfather semantics broken`);
      }
      otherFailures.push(`${id}: ${e?.message}`);
    }
  }
  assert.ok(flipped > 0, "at least one stock flip must actually have gone through");
  // …and one of them WITH the commit path, so the committed half of the flip is covered too.
  ws.store.write(committedId, { status: "todo" });

  // (b) the control that makes (a) mean something: in the SAME store, with the SAME goal layer, a
  // CREATION of the violating shape IS refused.
  let threw = null;
  try {
    ws.store.write("gap-live-control", { title: "t", status: "todo", labels: [DELIVERY_CRITICAL_LABEL] }, { create: true, commit: false });
  } catch (e) {
    threw = e;
  }
  assert.ok(threw && REFUSAL_RE.test(threw.message), "the write face must be ON in this very fixture — else the stock reading is vacuous");

  console.log(
    `AC6 real-repo reading: ${stock.length} stock delivery-critical tasks without goal_ac (flipped ${flipped}, ` +
      `other failures ${otherFailures.length}); same-store creation refusal = ${threw ? "YES" : "NO"}`,
  );
  if (otherFailures.length > 0) console.log(`  (non-AC-190 flip failures: ${otherFailures.slice(0, 3).join(" | ")})`);
});

// ── AC7 第三方不误伤：没有 goal 层的工作区不得被挡 ────────────────────────────────────────────────

test("AC7 — a workspace with NO goal layer is never blocked (both shapes: no goals/ and an empty goals/)", () => {
  for (const shape of ["absent", "empty"]) {
    const ws = makeWorkspace(shape);
    const written = ws.store.write(
      `gap-3p-${shape}`,
      { title: "t", status: "todo", labels: ["gap", DELIVERY_CRITICAL_LABEL] },
      { create: true },
    );
    assert.ok(written, `goal layer "${shape}" ⇒ the rule's premise does not hold and creating must succeed`);
    assert.equal(fs.existsSync(path.join(ws.tasksDir, `gap-3p-${shape}.md`)), true);
  }
  console.log(
    "AC7 repro (re-runnable): node --no-warnings --experimental-strip-types --test packages/quay-native/test/goal-ac-write-face.test.mjs",
  );
});

// ── AC8 单源：写入面 / 检测器 / 钩子共用同一组判定函数 ──────────────────────────────────────────

test("AC8 — the three surfaces acquire the judgment from ONE module (evidence = the import/export lines themselves)", () => {
  const guardSrc = fs.readFileSync(GUARD_SRC, "utf8");
  const detectorSrc = fs.readFileSync(DETECTOR_SRC, "utf8");
  const storeSrc = fs.readFileSync(STORE_SRC, "utf8");
  assert.equal(fs.existsSync(CORE_SRC), true, "the single-source module exists");

  // The detector re-exports the Core names (its own importers — including this suite's sibling
  // long-term-guarantee-goal-backed-check.test.mjs — keep their import surface).
  assert.match(
    detectorSrc,
    /export\s*\{[\s\S]*?\}\s*from\s*["'][^"']*goal-ac-write-face\.ts["']/,
    "the detector must re-export the Core judgment names",
  );
  // The hook reaches the judgment through the detector's re-export (unchanged import surface).
  assert.match(
    guardSrc,
    /import\s*\{[\s\S]*?judgeStagedDeliveryCritical[\s\S]*?\}\s*from\s*["'][^"']*long-term-guarantee-goal-backed-check\.ts["']/,
    "the hook must import the judgment, not re-implement it",
  );
  // The store (the actual enforcement surface) imports from the Core module directly.
  assert.match(
    storeSrc,
    /import\s*\{[^}]*writeFaceRejectionOnCreate[^}]*\}\s*from\s*["'][^"']*goal-ac-write-face\.ts["']/,
    "the store's creation path must acquire the judgment from the Core module",
  );
  // ⛔ No second implementation of the judgment on any of the three surfaces.
  for (const [name, src] of [["precommit-guard.ts", guardSrc], ["store.ts", storeSrc], ["detector", detectorSrc]]) {
    assert.ok(
      !/\.includes\(\s*["']delivery-critical["']\s*\)/.test(src),
      `${name} must not re-implement the delivery-critical label comparison (single source)`,
    );
    assert.ok(
      !/function\s+judgeStagedDeliveryCritical\s*\(/.test(src),
      `${name} must not carry its own judgeStagedDeliveryCritical definition`,
    );
  }
  // The label literal (as a comparison operand) lives in exactly ONE place.
  assert.match(fs.readFileSync(CORE_SRC, "utf8"), /export const DELIVERY_CRITICAL_LABEL = "delivery-critical";/);
});

test("AC8 — judgeStagedDeliveryCritical keeps its BOTH-WAY readings (violating ⇒ offender; backed / pre-cutoff / unlabelled ⇒ none)", () => {
  const rel = "tasks/gap-x.md";
  const cutoff = activationLineMs();
  const now = Math.max(Date.now(), cutoff);

  assert.deepEqual(
    judgeStagedDeliveryCritical([{ rel, content: dcTaskText("gap-x"), filedAtMs: now }]),
    [`${rel} (id=gap-x)`],
    "violating shape ⇒ the offender string the hook printed before (byte-identical form)",
  );
  assert.deepEqual(
    judgeStagedDeliveryCritical([{ rel, content: dcTaskText("gap-x", { goalAc: "AC-1" }), filedAtMs: now }]),
    [],
    "same shape + goal_ac ⇒ allowed (the judgment can take the value false)",
  );
  assert.deepEqual(
    judgeStagedDeliveryCritical([{ rel, content: dcTaskText("gap-x"), filedAtMs: cutoff - 1000 }], cutoff),
    [],
    "pre-activation-line stock ⇒ grandfathered by the judgment, not filtered out of scope",
  );
  assert.deepEqual(
    judgeStagedDeliveryCritical([{ rel, content: dcTaskText("gap-x") }], cutoff),
    [`${rel} (id=gap-x)`],
    "no add time ⇒ 'filed now' (fail-closed)",
  );
  assert.deepEqual(
    judgeStagedDeliveryCritical([{ rel, content: "no frontmatter here", filedAtMs: now }]),
    [],
    "a file with no frontmatter is not in this judgment's population (neither reject nor pass)",
  );
});

test("AC8 — the store-side entry point is the SAME judgment, gated by an explicit and visible enable condition", () => {
  const content = dcTaskText("gap-x");
  assert.equal(
    writeFaceRejectionOnCreate({ id: "gap-x", rel: "tasks/gap-x.md", content, goalDir: null }),
    null,
    "no goal layer (null) ⇒ disabled",
  );
  const ws = makeWorkspace("empty");
  assert.equal(
    writeFaceRejectionOnCreate({ id: "gap-x", rel: "tasks/gap-x.md", content, goalDir: ws.goalDir }),
    null,
    "empty goals/ (the shape quay-init lays down) ⇒ disabled — existence alone is not the condition",
  );
  const ws2 = makeWorkspace("records");
  const msg = writeFaceRejectionOnCreate({ id: "gap-x", rel: "tasks/gap-x.md", content, goalDir: ws2.goalDir });
  assert.ok(msg && REFUSAL_RE.test(msg), "goal layer present ⇒ the same judgment fires");
  assert.equal(
    writeFaceRejectionOnCreate({ id: "gap-x", rel: "tasks/gap-x.md", content: dcTaskText("gap-x", { goalAc: "AC-1" }), goalDir: ws2.goalDir }),
    null,
    "…and it can take the value false on the same fixture",
  );
  // The real repo's own goal layer is present ⇒ the rule IS enabled in production (not a dead branch).
  assert.equal(goalCarrierHasRecords(path.join(REPO_ROOT, GOAL_CARRIER_DIR_NAME)), true, "production goal layer present");
});

// ── AC1 / AC2 判据链：真仓库绿 + 注入仍非零（⛔ 判据未被放宽） ────────────────────────────────────

test("AC1 — the detector is green on the real repo and its --json reading is OK with no violators", () => {
  const res = spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", DETECTOR, "--json"], {
    encoding: "utf8",
  });
  assert.equal(res.status, 0, `default run must be green, got ${res.status}\n${res.stdout}\n${res.stderr}`);
  const out = JSON.parse(res.stdout);
  assert.equal(out.ok, true);
  assert.deepEqual(out.violating, []);
  assert.equal(out.cutoff, ACTIVATION_LINE_ISO);
});

test("AC2 — --inject-unbacked-fixture STILL exits non-zero (the criterion was not loosened to get green)", () => {
  const res = spawnSync(
    process.execPath,
    ["--no-warnings", "--experimental-strip-types", DETECTOR, "--inject-unbacked-fixture"],
    { encoding: "utf8" },
  );
  assert.notEqual(res.status, 0, "the injected unbacked fixture must stay RED");
  assert.match(res.stdout, new RegExp(INJECTED_UNBACKED_ID));
});

// ── AC-1001 写入面：queued 任务的标题点名 ACTIVE AC ⇒ 必须带 goal_ac ────────────────────────────
// (tasks/gap-goal-ac-title-link-unguarded-at-write-face). The defect: `collectGoalAcTasks` reads
// AC→task ownership ONLY from `goal_ac`, and the previous fix derived it on ONE producer's path
// (meta-driver autoDrive). Every other producer (task_write / CLI / a driver filing directly) still
// created the empty link. These cases go through the REAL write path (`store.write()`), because a
// bare call of the pure function proves "can derive", not "did derive" (硬规则 4 推论三).

/** A workspace whose goal layer carries the given ACs, on top of makeWorkspace's own goal layer
 *  (goalCarrierHasRecords must be TRUE for the judgment's enable condition to hold).
 *
 *  AC-1075 WIDENED THIS FIXTURE: the write face's in-scope reading is now "AC of an ACTIVE goal", so a
 *  fixture that writes AC files alone no longer describes a judgement-reachable workspace — every AC
 *  would fall out of scope for want of its GOAL carrier, and "no derivation happened" would be a
 *  vacuous reading of a switched-off rule (硬规则 4). So the fixture writes the GOAL carrier too, and
 *  `goalStatus` lets each arm drive that axis to BOTH values. */
function makeWorkspaceWithAcs(acs, { goalStatus = "active" } = {}) {
  const ws = makeWorkspace("records");
  fs.writeFileSync(
    path.join(ws.goalDir, "GOAL-1-fixture.md"),
    `---\nid: GOAL-1\ntitle: fixture GOAL\nstatus: ${goalStatus}\n---\nbody\n`,
  );
  for (const [id, status] of acs) {
    fs.writeFileSync(
      path.join(ws.goalDir, `${id}-fixture.md`),
      `---\nid: ${id}\ntitle: fixture ${id}\nstatus: ${status}\nkind: criterion\ngoal: GOAL-1\n---\nbody\n`,
    );
  }
  return ws;
}

const taskFile = (ws, id) => path.join(ws.tasksDir, `${id}.md`);

test("AC-1001-1 — creating a queued task whose title names ONE ACTIVE AC DERIVES goal_ac into the bytes on disk", () => {
  const ws = makeWorkspaceWithAcs([["AC-1004", "active"]]);
  const written = ws.store.write("gap-names-active", { title: "AC-1004 fix the linker", status: "todo" }, { create: true });
  assert.equal(written?.goal_ac, "AC-1004", "the write face derives the ONE unambiguous ACTIVE AC");
  // ⛔ the real assertion: the DERIVED field is in the BORN RECORD, not only in the return value.
  const raw = fs.readFileSync(taskFile(ws, "gap-names-active"), "utf8");
  assert.match(raw, /^goal_ac: AC-1004$/m, "the derived field must be in the written bytes (the judgment sits before serialize)");
  // …and in the committed blob (the store's post-write commit ran).
  assert.match(git(ws.root, "show", "HEAD:tasks/gap-names-active.md"), /^goal_ac: AC-1004$/m, "the commit carries the field too");
});

test("AC-1001-2 — a title naming TWO ACTIVE ACs is REFUSED (never guessed), names both ids, and leaves nothing on disk", () => {
  const ws = makeWorkspaceWithAcs([
    ["AC-1004", "active"],
    ["AC-1020", "active"],
  ]);
  let threw = null;
  try {
    ws.store.write("gap-two-acs", { title: "AC-1004 vs AC-1020 ownership", status: "ready" }, { create: true });
  } catch (e) {
    threw = e;
  }
  assert.ok(threw, "≥2 ACTIVE ACs in the title with no goal_ac must be refused, not guessed");
  assert.match(threw.message, /AC-1004/, "the refusal names the first AC");
  assert.match(threw.message, /AC-1020/, "the refusal names the second AC");
  assert.match(threw.message, /goal_ac/, "the refusal names the missing field");
  assert.match(threw.message, /Fix:/, "the refusal says how to fix it");
  assert.equal(fs.existsSync(taskFile(ws, "gap-two-acs")), false, "the refused task must NOT be on disk");
  assert.equal(git(ws.root, "log", "--oneline", "--", "tasks/gap-two-acs.md").trim(), "", "no commit may exist either");

  // the reverse direction on the SAME fixture: the same title WITH an explicit goal_ac goes through.
  const explicit = ws.store.write(
    "gap-two-acs-explicit",
    { title: "AC-1004 vs AC-1020 ownership", status: "ready", goal_ac: "AC-1020" },
    { create: true },
  );
  assert.equal(explicit?.goal_ac, "AC-1020", "an explicit goal_ac resolves the ambiguity — the judgment never overwrites it");
});

test("AC-1001-3 — flipping an EXISTING queued task with no goal_ac is never blocked (grandfather at the write face)", () => {
  const ws = makeWorkspaceWithAcs([["AC-1004", "active"]]);
  const file = taskFile(ws, "gap-stock-queued");
  fs.writeFileSync(file, "---\nid: gap-stock-queued\ntitle: AC-1004 stock work\nstatus: todo\n---\n\n## Proposal\n\ntext\n");
  const flipped = ws.store.write("gap-stock-queued", { status: "ready" });
  assert.equal(flipped?.status, "ready", "a stock status flip must be allowed (creation-only scope)");
  assert.ok(!flipped?.goal_ac, "a flip must not invent a goal_ac for an existing record");
  assert.doesNotMatch(fs.readFileSync(file, "utf8"), /^goal_ac:/m, "the existing bytes gain no field");
});

test("AC-1001-4 — a workspace with NO goal layer is never blocked (both shapes: no goals/, empty goals/)", () => {
  for (const shape of ["absent", "empty"]) {
    const ws = makeWorkspace(shape);
    const written = ws.store.write(`gap-3p-ac1001-${shape}`, { title: "AC-1004 x", status: "todo" }, { create: true });
    assert.ok(written, `goal layer "${shape}" ⇒ the rule's premise does not hold and creating must succeed`);
    assert.equal(fs.existsSync(taskFile(ws, `gap-3p-ac1001-${shape}`)), true);
    assert.ok(!written?.goal_ac, "a third-party workspace gains no goal_ac it could not have meant");
  }
});

test("AC-1001-5 — the remaining axes take BOTH values through the same write path (status / PARKED / active / id count / declared)", () => {
  const ws = makeWorkspaceWithAcs([["AC-1004", "active"]]);

  // status: queued (todo) derives — already covered — non-queued (done) does NOT.
  const done = ws.store.write("gap-done-names", { title: "AC-1004 x", status: "done" }, { create: true });
  assert.ok(!done?.goal_ac, "status done ⇒ not queued ⇒ allow, no derivation");
  assert.doesNotMatch(fs.readFileSync(taskFile(ws, "gap-done-names"), "utf8"), /^goal_ac:/m);

  // PARKED body: AC-1001's scope exempted it, **AC-1075 REPLACED THAT EXPECTATION** — the wider
  // scope this write face now runs does NOT exempt PARKED (AC-1075's criterion judges a PARKED
  // todo/ready task that names an in-scope AC exactly like an unparked one; a parked carrier that
  // omits `goal_ac` is precisely the "a human holds it ⇒ nobody owns this AC" shape the criterion was
  // filed to remove). ⛔ This is not a relaxation to get a suite green: the narrowing lives in
  // `AC1001_SCOPE`, which is still exported and still takes the value false on this very arm — the
  // assertion below records BOTH readings.
  const parkedCand = { title: "AC-1004 x", status: "todo", body: "**PARKED** — 等人\r\n", goal_ac: null };
  assert.equal(
    judgeGoalAcOnCreate(parkedCand, { ...AC1075_SCOPE, acIds: ["AC-1004"] }).action,
    "derive",
    "AC-1075 scope: PARKED is NOT an exemption ⇒ the title still derives",
  );
  assert.equal(
    judgeGoalAcOnCreate(parkedCand, { statuses: new Set(["todo", "ready"]), exemptParked: true, acIds: ["AC-1004"] }).action,
    "allow",
    "the PARKED exemption is a SCOPE axis, not a hard-coded branch: the AC-1001 shape still allows it — that is why replacing the expectation here had to be recorded, not silently relaxed",
  );
  const parked = ws.store.write(
    "gap-parked-names",
    { title: "AC-1004 x", status: "todo", body: "**PARKED** — 等人\r\n" },
    { create: true },
  );
  assert.equal(parked?.goal_ac, "AC-1004", "PARKED ⇒ STILL derives under the AC-1075 scope this write face runs");
  assert.match(fs.readFileSync(taskFile(ws, "gap-parked-names"), "utf8"), /^goal_ac: AC-1004$/m, "…and the field is in the bytes");

  // id count 0: the title names only a NON-active (absent ⇒ not active) AC.
  const none = ws.store.write("gap-no-active-named", { title: "AC-998 old debt", status: "todo" }, { create: true });
  assert.ok(!none?.goal_ac, "a title naming no ACTIVE AC ⇒ allow, no derivation");

  // declared already: never overwritten.
  const declared = ws.store.write("gap-declared", { title: "AC-1004 x", status: "todo", goal_ac: "AC-1" }, { create: true });
  assert.equal(declared?.goal_ac, "AC-1", "an explicitly declared goal_ac is left exactly as the author wrote it");
});

test("AC-1001 — the ACTIVE-set reading keeps 'could not evaluate' distinguishable from 'no active AC' (硬规则 3b)", () => {
  const ws = makeWorkspaceWithAcs([
    ["AC-1004", "active"],
    ["AC-1005", "achieved"],
  ]);
  const reading = activeAcIds(ws.goalDir);
  assert.equal(reading.evaluated, true);
  assert.deepEqual(reading.ids, ["AC-1004"], "achieved ACs are not in the ACTIVE set; the active one is");
  assert.deepEqual(reading.unreadable, []);

  // a carrier file that cannot yield an id is REPORTED, never silently dropped as "not active"
  fs.writeFileSync(path.join(ws.goalDir, "AC-broken-fixture.md"), "---\nstatus: active\n---\n");
  const withBroken = activeAcIds(ws.goalDir);
  assert.deepEqual(withBroken.unreadable, ["AC-broken-fixture.md"]);
  assert.deepEqual(withBroken.ids, ["AC-1004"], "the readable part of the set is still a real reading");

  // missing directory ⇒ evaluated:false — ⛔ NOT the same value as "zero active ACs"
  const missing = activeAcIds(path.join(ws.root, "no-goals-here"));
  assert.equal(missing.evaluated, false);
  assert.deepEqual(missing.ids, []);

  // …and the judge distinguishes them in its verdict, not just in a field nobody reads
  const notEvaluated = judgeGoalAcOnCreate({ title: "AC-1004 x", status: "todo", body: "", goal_ac: null, activeAcs: null });
  const emptySet = judgeGoalAcOnCreate({ title: "AC-1004 x", status: "todo", body: "", goal_ac: null, activeAcs: [] });
  assert.equal(notEvaluated.action, "allow");
  assert.match(notEvaluated.why, /not-evaluable/, "an unreadable ACTIVE set says so");
  assert.equal(emptySet.action, "allow");
  assert.doesNotMatch(emptySet.why, /not-evaluable/, "an empty ACTIVE set must NOT borrow the not-evaluable wording");
});

// ── AC-1075 写入面：achieved AC × needs-human（人持有）载体不得读成「没人拥有这条 AC」──────────
// (tasks/gap-ac1075-goal-ac-write-face-scope-achieved-needs-human). AC-1001's scope — {active} ACs,
// {todo, ready} tasks, PARKED exempt — was structurally blind to the "a person holds the carrier"
// shape, so an ACHIEVED AC whose only carrier is a needs-human task still read as unowned. The
// criterion that measures it exits 1 on 3 such carriers (filed before the rule landed; those are
// amended through `task_write`, ⛔ not retro-fixed by a write-face judgment — which runs on CREATION).
// Every case below goes through the REAL write path (`store.write()`), because the pure arm proving
// "can derive" is not the same as "did derive" (硬规则 4 推论三).

test("AC-1075-1 — a needs-human task naming an ACHIEVED AC of an ACTIVE goal gets goal_ac in the bytes AND in the committed blob", () => {
  const ws = makeWorkspaceWithAcs([["AC-1072", "achieved"]]);
  const written = ws.store.write(
    "gap-human-held",
    { title: "AC-1072 裁定走哪条", status: "needs-human" },
    { create: true },
  );
  assert.equal(written?.goal_ac, "AC-1072", "the write face derives the ONE in-scope (achieved) AC");
  const raw = fs.readFileSync(taskFile(ws, "gap-human-held"), "utf8");
  assert.match(raw, /^goal_ac: AC-1072$/m, "the derived field is in the written bytes");
  assert.match(raw, /^status: needs-human$/m, "the status is the one AC-1001's scope never judged");
  assert.match(git(ws.root, "show", "HEAD:tasks/gap-human-held.md"), /^goal_ac: AC-1072$/m, "…and the commit carries it too");
});

test("AC-1075-2 — the SAME fixture with the GOAL not `active` does NOT derive (the AC is out of scope)", () => {
  const ws = makeWorkspaceWithAcs([["AC-1072", "achieved"]], { goalStatus: "achieved" });
  assert.equal(acInScopeIds(ws.goalDir).ids.includes("AC-1072"), false, "fixture precondition: a non-active GOAL puts its ACs out of scope");
  const written = ws.store.write("gap-human-held-nogoal", { title: "AC-1072 裁定", status: "needs-human" }, { create: true });
  assert.ok(!written?.goal_ac, "an AC of a non-active goal is not in scope ⇒ allow, no derivation");
  assert.doesNotMatch(fs.readFileSync(taskFile(ws, "gap-human-held-nogoal"), "utf8"), /^goal_ac:/m);
});

test("AC-1075-3 — the SAME fixture with the AC `superseded` does NOT derive", () => {
  const ws = makeWorkspaceWithAcs([["AC-1072", "superseded"]]);
  assert.equal(acInScopeIds(ws.goalDir).ids.includes("AC-1072"), false, "fixture precondition: superseded is not an in-scope AC status");
  const written = ws.store.write("gap-human-held-superseded", { title: "AC-1072 裁定", status: "needs-human" }, { create: true });
  assert.ok(!written?.goal_ac, "superseded ⇒ out of scope ⇒ allow, no derivation");
  assert.doesNotMatch(fs.readFileSync(taskFile(ws, "gap-human-held-superseded"), "utf8"), /^goal_ac:/m);
});

test("AC-1075-4 — a PARKED needs-human task STILL derives (⛔ PARKED is not an exemption in this scope)", () => {
  const ws = makeWorkspaceWithAcs([["AC-1072", "achieved"]]);
  const written = ws.store.write(
    "gap-human-held-parked",
    { title: "AC-1072 裁定", status: "needs-human", body: "**PARKED** — 等人裁定\r\n" },
    { create: true },
  );
  assert.equal(written?.goal_ac, "AC-1072", "the human-held PARKED shape is exactly the one AC-1075 was filed for");
  assert.match(fs.readFileSync(taskFile(ws, "gap-human-held-parked"), "utf8"), /^goal_ac: AC-1072$/m);
});

test("AC-1075-5 — flipping an EXISTING task to needs-human is never blocked and never gains a field (creation-only scope unchanged)", () => {
  const ws = makeWorkspaceWithAcs([["AC-1072", "achieved"]]);
  const file = taskFile(ws, "gap-stock-flip");
  fs.writeFileSync(file, "---\nid: gap-stock-flip\ntitle: AC-1072 旧载体\nstatus: todo\n---\n\n## Proposal\n\ntext\n");
  const flipped = ws.store.write("gap-stock-flip", { status: "needs-human" });
  assert.equal(flipped?.status, "needs-human", "the escalation into needs-human must be allowed");
  assert.ok(!flipped?.goal_ac, "a status flip must not invent a goal_ac");
  assert.doesNotMatch(fs.readFileSync(file, "utf8"), /^goal_ac:/m, "the existing bytes gain no field");
});

test("AC-1075-6 — a workspace with NO goal layer is still never blocked (both shapes, needs-human + achieved-AC title)", () => {
  for (const shape of ["absent", "empty"]) {
    const ws = makeWorkspace(shape);
    const written = ws.store.write(`gap-3p-ac1075-${shape}`, { title: "AC-1072 裁定", status: "needs-human" }, { create: true });
    assert.ok(written, `goal layer "${shape}" ⇒ the rule's premise does not hold and creating must succeed`);
    assert.equal(fs.existsSync(taskFile(ws, `gap-3p-ac1075-${shape}`)), true);
    assert.ok(!written?.goal_ac, "a third-party workspace gains no goal_ac it could not have meant");
  }
});

test("AC-1075 — acInScopeIds keeps all three states distinguishable (in-scope / out-of-scope / not-evaluated)", () => {
  const ws = makeWorkspaceWithAcs([
    ["AC-2001", "active"],
    ["AC-2002", "achieved"],
    ["AC-2003", "superseded"],
    ["AC-2004", "draft"],
  ]);
  const reading = acInScopeIds(ws.goalDir);
  assert.equal(reading.evaluated, true, "the directory was readable");
  // ⚠️ UPDATED by tasks/gap-ac1075-in-scope-set-grows-after-filing: `AC-2004` (draft) is now IN
  // scope. Until that task the expectation here was ["AC-1","AC-2001","AC-2002"] with "superseded/
  // draft are not" — the write face now admits every `draft` AC by STATUS alone (the criterion's
  // population is untouched; the write face may be WIDER than the criterion it enforces). `superseded`
  // (AC-2003) remains the out-of-scope value, so the three-state distinction is still exercised.
  assert.deepEqual(reading.ids, ["AC-1", "AC-2001", "AC-2002", "AC-2004"], "active AND achieved ACs of an ACTIVE goal are in scope (AC-1 is the base fixture's own achieved AC under the same ACTIVE GOAL-1), plus every `draft` AC by status alone (AC-2004); `superseded` (AC-2003) is not");
  assert.deepEqual(reading.unreadable, []);

  // GOAL file missing ⇒ that AC is OUT of scope (the criterion's own "not in the set"), ⛔ not "unreadable"
  fs.writeFileSync(
    path.join(ws.goalDir, "AC-2005-fixture.md"),
    "---\nid: AC-2005\ntitle: orphan\nstatus: achieved\nkind: criterion\ngoal: GOAL-404\n---\nbody\n",
  );
  const orphan = acInScopeIds(ws.goalDir);
  assert.equal(orphan.ids.includes("AC-2005"), false, "an AC whose GOAL carrier is missing is not in scope");
  assert.deepEqual(orphan.unreadable, [], "…and it is NOT reported as unreadable — the criterion does not have that state either");

  // a carrier that cannot yield an id is REPORTED, and the rest of the set stays a real reading
  fs.writeFileSync(path.join(ws.goalDir, "AC-broken1075-fixture.md"), "---\nstatus: achieved\n---\n");
  const withBroken = acInScopeIds(ws.goalDir);
  assert.deepEqual(withBroken.unreadable, ["AC-broken1075-fixture.md"], "the id-less carrier is enumerated, never silently folded out of scope");
  assert.deepEqual(withBroken.ids, ["AC-1", "AC-2001", "AC-2002", "AC-2004"], "the readable part of the set is still a real reading (AC-2004 = the draft arm's id)");

  // missing directory ⇒ evaluated:false — ⛔ NOT the same value as "zero in-scope ACs"
  const missing = acInScopeIds(path.join(ws.root, "no-goals-here"));
  assert.equal(missing.evaluated, false, "an unreadable directory is not the zero reading");
  assert.deepEqual(missing.ids, []);
  assert.equal(acInScopeIds(null).evaluated, false, "no goal dir at all is likewise not-evaluated");

  // …and the judge separates the two in its VERDICT, not just in a field nobody reads.
  const notEvaluated = judgeGoalAcOnCreate({ title: "AC-2001 x", status: "needs-human", body: "", goal_ac: null }, { ...AC1075_SCOPE, acIds: null });
  const emptySet = judgeGoalAcOnCreate({ title: "AC-2001 x", status: "needs-human", body: "", goal_ac: null }, { ...AC1075_SCOPE, acIds: [] });
  assert.equal(notEvaluated.action, "allow");
  assert.match(notEvaluated.why, /not-evaluable/, "an unreadable in-scope set says so");
  assert.equal(emptySet.action, "allow");
  assert.doesNotMatch(emptySet.why, /not-evaluable/, "an empty in-scope set must NOT borrow the not-evaluable wording");
});

// ── AC-1099 写入面：draft superseder（draft AC × supersedes achieved AC）⇒ 也在域内 ──────────────
// (tasks/gap-ac1099-draft-superseder-out-of-scope-reading — AC-1099's criterion.) AC-1075's reading is
// {active, achieved} ACs of an ACTIVE goal, so a task naming a still-`draft` AC is silently out of
// population: the carrier `tasks/gap-meta-call-ac-1097-…` was filed while its AC was `draft` (it only
// became `active` 1h46m later), the creation-time judge therefore allowed it, and the record landed
// with NO `goal_ac` — the ownership reading then reports `absent` for an AC a person is holding.
// AC-1099 is ADDITIVE over AC-1075: the same judge, the same judged task statuses, a WIDER READING of
// the in-scope AC set. Every case below goes through the REAL write path (`store.write()`), ⛔ the pure
// arm proving "can derive" is not the same as "did derive" (硬规则 4 推论三).

/** Write one AC carrier with the AC-1099 axes EXPLICIT: `supersedes` is the RAW YAML line(s), so a
 *  caller can drive both list shapes (inline `[AC-x]` and block `  - AC-x`) through the same fixture,
 *  and `goal` can be pointed at a GOAL with no carrier (proving the arm never consults it). */
function writeAcCarrier(ws, { id, status, supersedes = null, goal = "GOAL-1" }) {
  const lines = [`id: ${id}`, `title: fixture ${id}`, `status: ${status}`, "kind: criterion", `goal: ${goal}`];
  if (supersedes !== null) lines.push(supersedes);
  fs.writeFileSync(path.join(ws.goalDir, `${id}-fixture.md`), `---\n${lines.join("\n")}\n---\nbody\n`);
}

test("AC-1099-1 — a DRAFT AC superseding an ACHIEVED AC is in domain, and a needs-human task naming it gets goal_ac in the BYTES", () => {
  const ws = makeWorkspaceWithAcs([]);
  writeAcCarrier(ws, { id: "AC-3002", status: "achieved" });
  // ⛔ the draft's OWN `goal:` is a GOAL with NO carrier: the criterion's arm asks nothing of it, so
  // pointing it at nothing is the sharpest way to prove the widening does not smuggle that clause in.
  writeAcCarrier(ws, { id: "AC-3001", status: "draft", supersedes: "supersedes: [AC-3002]", goal: "GOAL-404" });

  const reading = acInScopeIds(ws.goalDir);
  assert.equal(reading.evaluated, true, "the directory was readable");
  assert.ok(reading.ids.includes("AC-3001"), "the draft superseder is in domain even though its GOAL has no record");
  assert.deepEqual(reading.unreadable, []);

  const written = ws.store.write("gap-draft-superseder", { title: "AC-3001 的裁定", status: "needs-human" }, { create: true });
  assert.equal(written?.goal_ac, "AC-3001", "the write face derives the ONE in-domain AC the title names");
  const raw = fs.readFileSync(taskFile(ws, "gap-draft-superseder"), "utf8");
  assert.match(raw, /^goal_ac: AC-3001$/m, "the derived field is in the WRITTEN BYTES, ⛔ not only the return value");
  assert.match(git(ws.root, "show", "HEAD:tasks/gap-draft-superseder.md"), /^goal_ac: AC-3001$/m, "…and the created commit carries it");
});

// ⚠️ REWRITTEN by tasks/gap-ac1075-in-scope-set-grows-after-filing. This case used to assert that a
// `draft` whose `supersedes` names no `achieved` record stayed OUT of domain; AC-1075's DRAFT arm
// (a `draft` AC is in scope by STATUS alone) SUBSUMES the superseder arm, so those three drafts are
// now in domain and the superseder target no longer decides membership. The old expectation could not
// survive the widening: it was an assertion about the READING this task deliberately widens, not an
// independent property. What still discriminates is asserted instead — and the store-level
// out-of-domain value moved to a TERMINAL status (`superseded`/`retired`), see AC-1075-draft-2 below.
test("AC-1099-2 — the superseder arm is now a SUBSET of AC-1075's draft arm: every `draft` AC is in domain whatever its `supersedes` target", () => {
  const ws = makeWorkspaceWithAcs([]);
  writeAcCarrier(ws, { id: "AC-3012", status: "superseded" });
  writeAcCarrier(ws, { id: "AC-3013", status: "active" });
  writeAcCarrier(ws, { id: "AC-3011", status: "draft", supersedes: "supersedes: [AC-3012]" }); // target superseded
  writeAcCarrier(ws, { id: "AC-3014", status: "draft", supersedes: "supersedes: [AC-3013]" }); // target merely active
  writeAcCarrier(ws, { id: "AC-3015", status: "draft", supersedes: "supersedes: [AC-9999]" }); // no such record

  const reading = acInScopeIds(ws.goalDir);
  for (const id of ["AC-3011", "AC-3014", "AC-3015"]) {
    assert.equal(reading.ids.includes(id), true, `${id} is a \`draft\` ⇒ in domain through AC-1075's draft arm (the target record no longer decides)`);
  }
  // ⛔ The terminal statuses stay OUT: this is the arm that still takes the value false.
  assert.equal(reading.ids.includes("AC-3012"), false, "a `superseded` AC is out of domain");
  assert.equal(reading.ids.includes("AC-3013"), true, "a merely `active` AC under the ACTIVE GOAL-1 is in domain via AC-1075's first arm (⛔ not via the draft arm)");
  assert.deepEqual(reading.unreadable, [], "a superseded id with NO record is 'not in the set' — ⛔ never an unreadable carrier");

  for (const id of ["AC-3011", "AC-3014", "AC-3015"]) {
    const taskId = `gap-draft-in-domain-${id.slice(3)}`;
    const written = ws.store.write(taskId, { title: `${id} x`, status: "needs-human" }, { create: true });
    assert.equal(written?.goal_ac, id, `${id} is in domain ⇒ the write face derives it`);
    assert.match(fs.readFileSync(taskFile(ws, taskId), "utf8"), new RegExp(`^goal_ac: ${id}$`, "m"), `${id}: the bytes carry the field`);
  }
});

test("AC-1099-3 — the arm fires ONLY for a `draft` superseder: an ACTIVE one over the same achieved target does not enter through it", () => {
  const ws = makeWorkspaceWithAcs([]);
  writeAcCarrier(ws, { id: "AC-3022", status: "achieved" });
  // ACTIVE superseder, GOAL without a carrier ⇒ AC-1075's arm cannot reach it either. If the AC-1099
  // arm dropped its `status === "draft"` clause, THIS is the fixture that would turn red.
  writeAcCarrier(ws, { id: "AC-3021", status: "active", supersedes: "supersedes: [AC-3022]", goal: "GOAL-404" });

  assert.equal(acInScopeIds(ws.goalDir).ids.includes("AC-3021"), false, "an active superseder is out of domain (its GOAL is not active, and AC-1099 only admits `draft`)");
  const written = ws.store.write("gap-active-superseder", { title: "AC-3021 x", status: "needs-human" }, { create: true });
  assert.ok(!written?.goal_ac, "…so nothing is derived for it");
  assert.doesNotMatch(fs.readFileSync(taskFile(ws, "gap-active-superseder"), "utf8"), /^goal_ac:/m);
});

test("AC-1099-4 — BOTH YAML `supersedes` shapes are read: inline `[AC-x]` and block `  - AC-x`, each deriving through the write path", () => {
  const ws = makeWorkspaceWithAcs([]);
  writeAcCarrier(ws, { id: "AC-3032", status: "achieved" });
  writeAcCarrier(ws, { id: "AC-3034", status: "achieved" });
  writeAcCarrier(ws, { id: "AC-3031", status: "draft", supersedes: "supersedes: [AC-3032]" });
  writeAcCarrier(ws, { id: "AC-3033", status: "draft", supersedes: "supersedes:\n  - AC-3034" });

  const reading = acInScopeIds(ws.goalDir);
  assert.ok(reading.ids.includes("AC-3031"), "inline list form is read");
  assert.ok(reading.ids.includes("AC-3033"), "block list form is read (both forms exist in this store)");

  const inline = ws.store.write("gap-inline-supersedes", { title: "AC-3031 x", status: "needs-human" }, { create: true });
  const block = ws.store.write("gap-block-supersedes", { title: "AC-3033 x", status: "needs-human" }, { create: true });
  assert.equal(inline?.goal_ac, "AC-3031");
  assert.equal(block?.goal_ac, "AC-3033");
  assert.match(fs.readFileSync(taskFile(ws, "gap-inline-supersedes"), "utf8"), /^goal_ac: AC-3031$/m);
  assert.match(fs.readFileSync(taskFile(ws, "gap-block-supersedes"), "utf8"), /^goal_ac: AC-3033$/m);
});

test("AC-1099-5 — a PARKED needs-human carrier of a draft superseder STILL derives (PARKED is not an exemption, as under AC-1075)", () => {
  const ws = makeWorkspaceWithAcs([]);
  writeAcCarrier(ws, { id: "AC-3042", status: "achieved" });
  writeAcCarrier(ws, { id: "AC-3041", status: "draft", supersedes: "supersedes: [AC-3042]" });

  const written = ws.store.write(
    "gap-draft-parked",
    { title: "AC-3041 裁定", status: "needs-human", body: "**PARKED** — 等人裁定\r\n" },
    { create: true },
  );
  assert.equal(written?.goal_ac, "AC-3041", "the human-held PARKED shape is exactly what this widening exists for");
  assert.match(fs.readFileSync(taskFile(ws, "gap-draft-parked"), "utf8"), /^goal_ac: AC-3041$/m);
});

test("AC-1099-6 — a title naming TWO in-domain draft superseders is still REFUSED (widening the reading did not weaken the ≥2 rule)", () => {
  const ws = makeWorkspaceWithAcs([]);
  writeAcCarrier(ws, { id: "AC-3052", status: "achieved" });
  writeAcCarrier(ws, { id: "AC-3054", status: "achieved" });
  writeAcCarrier(ws, { id: "AC-3051", status: "draft", supersedes: "supersedes: [AC-3052]" });
  writeAcCarrier(ws, { id: "AC-3053", status: "draft", supersedes: "supersedes: [AC-3054]" });

  assert.throws(
    () => ws.store.write("gap-two-drafts", { title: "AC-3051 与 AC-3053 两件事", status: "needs-human" }, { create: true }),
    REFUSAL_RE,
    "two in-domain ACs ⇒ refuse, never guess — the rule the widening inherits unchanged",
  );
  assert.equal(fs.existsSync(taskFile(ws, "gap-two-drafts")), false, "a refusal writes nothing (zero-write property)");
});

// ── AC-1075 write face, THIRD arm: the in-scope set GROWS AFTER FILING (draft AC) ──────────────────
// (tasks/gap-ac1075-in-scope-set-grows-after-filing). The defect this arm closes is a TIMING one, not
// a missing clause: `goals/AC-1097-…` was created `status: draft`, the carrier naming it was filed
// while it was still draft (so the creation-time judge correctly said "the title names no in-scope
// goal AC"), and the AC only became `active` 1h46m LATER — through a GOAL-STORE write that never
// reaches this write face. There is no second judgment, so the carrier keeps no link forever and the
// criterion reports it as unowned. The fix therefore widens the READING the write face uses: a `draft`
// AC is in the write face's population by STATUS ALONE (⛔ its `goal:` and that GOAL's `status` are
// NOT consulted — `draft → active` is exactly the input that changes underneath us).
// ⛔ The criterion itself is untouched: the write face is allowed to be WIDER than the criterion it
// enforces (it writes a link; the criterion counts a population); the dangerous direction is the
// reverse. Every case below goes through the REAL write path (`store.write()`), ⛔ the pure arm
// proving "can derive" is not the same as "did derive" (硬规则 4 推论三).

test("AC-1075-draft-1 — a `draft` AC is in domain whatever its GOAL says, and a needs-human carrier gets goal_ac in the BYTES and the committed blob", () => {
  // Three GOAL shapes, one per the criterion's own silence about them: an ACTIVE goal, a `draft`
  // goal, and a `goal:` naming a carrier that does not exist at all.
  const shapes = [
    { name: "active-goal", make: () => makeWorkspaceWithAcs([["AC-4001", "draft"]]) },
    { name: "draft-goal", make: () => makeWorkspaceWithAcs([["AC-4002", "draft"]], { goalStatus: "draft" }) },
    {
      name: "no-goal-record",
      make: () => {
        const ws = makeWorkspaceWithAcs([]);
        writeAcCarrier(ws, { id: "AC-4003", status: "draft", goal: "GOAL-404" });
        return ws;
      },
    },
  ];
  for (const { name, make } of shapes) {
    const acId = { "active-goal": "AC-4001", "draft-goal": "AC-4002", "no-goal-record": "AC-4003" }[name];
    const ws = make();
    assert.equal(
      acInScopeIds(ws.goalDir).ids.includes(acId),
      true,
      `${name}: a \`draft\` AC is in domain by STATUS alone — the GOAL is not consulted`,
    );
    const taskId = `gap-draft-arm-${name}`;
    const written = ws.store.write(taskId, { title: `${acId} 的裁定`, status: "needs-human" }, { create: true });
    assert.equal(written?.goal_ac, acId, `${name}: the write face derives the one in-domain draft AC`);
    // ⛔ the real assertion: the field is in the WRITTEN BYTES, not only in the return value…
    assert.match(fs.readFileSync(taskFile(ws, taskId), "utf8"), new RegExp(`^goal_ac: ${acId}$`, "m"), `${name}: the bytes carry it`);
    // …and in the blob the store committed.
    assert.match(
      git(ws.root, "show", `HEAD:tasks/${taskId}.md`),
      new RegExp(`^goal_ac: ${acId}$`, "m"),
      `${name}: the created commit carries it`,
    );
  }
});

test("AC-1075-draft-2 — the arm is NOT vacuous: a `superseded` / `retired` AC stays OUT of domain and derives nothing", () => {
  const ws = makeWorkspaceWithAcs([
    ["AC-4011", "superseded"],
    ["AC-4012", "retired"],
  ]);
  const reading = acInScopeIds(ws.goalDir);
  for (const id of ["AC-4011", "AC-4012"]) {
    assert.equal(reading.ids.includes(id), false, `${id} is a terminal status ⇒ not in the write face's population`);
    const taskId = `gap-terminal-${id.slice(3)}`;
    const written = ws.store.write(taskId, { title: `${id} 的裁定`, status: "needs-human" }, { create: true });
    assert.ok(!written?.goal_ac, `${id} is out of domain ⇒ allow, no derivation`);
    assert.doesNotMatch(fs.readFileSync(taskFile(ws, taskId), "utf8"), /^goal_ac:/m, `${id}: the bytes gain no field either`);
  }
});

test("AC-1075-draft-3 — a title naming an AC id with NO record derives nothing (the arm never invents a link)", () => {
  const ws = makeWorkspaceWithAcs([]);
  // `AC-9999` has no carrier anywhere; the achieved `AC-1` (base fixture) is in domain, so the title
  // naming ONLY the missing id must stay allowed — an unknown id is "not in the set", not a derivation.
  assert.equal(acInScopeIds(ws.goalDir).ids.includes("AC-9999"), false);
  const written = ws.store.write("gap-unknown-ac", { title: "AC-9999 的裁定", status: "needs-human" }, { create: true });
  assert.ok(!written?.goal_ac, "an id with no record carries no AC to derive ⇒ allow");
  assert.doesNotMatch(fs.readFileSync(taskFile(ws, "gap-unknown-ac"), "utf8"), /^goal_ac:/m);
});



