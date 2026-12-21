// @test-group engine
// driver-cli.test.mjs — AC1-4 (tasks/gap-ac139-unified-driver-subcommand):
// the two drivers' launch surface converges onto ONE `quay driver <verb> --kind <promotion|worker>`
// subcommand + a single generalized supervisor. AC151 ports that supervisor from bash
// (promotion-driver-launch.sh) into TS (plugin/scripts/driver-runtime.ts — Layer 0 kernel); this
// file exercises the CLI → kernel path end-to-end.
//
//   AC1 (统一入口): `quay driver <start|stop|drain|status|restart> --kind <promotion|worker>` exists,
//     both kinds start/stop/drain through it (AC150: promotion now supports drain = halt, writing its
//     own promotion-control.json). Falsifiable: a kind only starts via the old path, or worker
//     `stop` kills in-flight workers ⇒ false.
//   AC2 (单一真相源): exactly ONE respawn/supervisor loop in the repo (now in driver-runtime.ts, the
//     TS kernel — ⛔ no bash .sh carries a supervisor loop anymore). Per-kind differences are a
//     registry data table. Falsifiable: a second launch script with its own supervisor loop ⇒ false.
//   AC3 (status 带 last_record_ts): `status` reports {kind, …, carrier_records, last_record_ts}.
//     Falsifiable: status reports only a record count ⇒ false.
//   AC4 (worktree 拒绝): carrier path resolved from workspace root; start from a worktree is
//     REJECTED. Falsifiable: start from a worktree starts a supervisor on that worktree ⇒ false.
//
// Run: scripts/test.sh --for-task gap-ac139-unified-driver-subcommand
//      node --test plugin/test/driver-cli.test.mjs

import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { run } from "../../packages/quay/bin/quay.ts";
import { checkFastActivationSafety, resumeKind, restartKind, startKind, stopKind } from "../scripts/driver-runtime.ts";
import {
  assertNoOwnScopes,
  createScopeRootRegistry,
  readOwnScopes,
  reclaimOwnScopes,
  waitUntil,
} from "./helpers/anchor-scope-reaper.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCRIPTS_DIR = path.resolve(__dirname, "..", "scripts");
const REPO_ROOT = path.resolve(__dirname, "..", "..");

// The TS kernel (driver-runtime.ts) the CLI spawns + its transitive plugin/scripts deps (a fixed,
// closed set — the CLI resolves the kernel via `path.join(root, DRIVER_RUNTIME_REL)`, so the hermetic
// temp root must carry the kernel and everything it imports).
const KERNEL_DEPS = [
  "driver-runtime.ts",
  "driver-shared.ts",
  "driver-result.ts",
  "driver-filters.ts",
  // gap-abi-status-lifecycle-vocab-scattered-no-named-type: driver-filters.ts now
  // imports ./task-status.ts (the plugin tree's self-contained status-vocab copy),
  // so the hermetic temp root must carry it too or the copied kernel's import fails.
  "task-status.ts",
  "gate-script-base.ts",
  // gap-routine-semantic-dedup-scan-git-wrapper-eight-contracts: gate-script-base.ts's `git()` now
  // reaches the shared runner, so the hermetic temp root must carry git-runner.ts too (same
  // transitive-closure obligation as every other entry above).
  "git-runner.ts",
  "profile-policy.ts",
  "routine-scheduler.ts",
  "task-schema.ts",
  "touches-orthogonality-check.ts",
  "touches-parser.ts",
  "concurrent-batch-scheduler.ts",
  // gap-b2-repo-root-unification: gate-script-base / touches-orthogonality-check /
  // concurrent-batch-scheduler / derive-touches-heuristic / fast-mode-telemetry now import the
  // shared repo-root.ts — the hermetic temp root must carry it or the copied kernel's import fails.
  "repo-root.ts",
  // gap-compute-inflight-worktree-touches-no-liveness-check: concurrent-batch-scheduler.ts now
  // imports worktree-process-reaper.ts (→ suite-lock-slots.ts) for the in-flight-worktree liveness
  // check — the hermetic temp root must carry both or the copied kernel's import fails.
  "worktree-process-reaper.ts",
  "suite-lock-slots.ts",
  "derive-touches-heuristic.ts",
  "fast-mode-telemetry.ts",
  "wiring-coverage-check.ts",
  "workflow-event-schema.mjs",
  "write-json-atomic.ts",
];

// Repo-root-relative kernel deps (NOT under plugin/scripts ⇒ the flat copy above cannot carry them).
// gap-quay-init-gitignore-misses-quay-runtime-artifacts-outside-dot-quay: touches-orthogonality-check.ts
// (in KERNEL_DEPS) now imports the Core module `packages/quay/src/runtime-artifacts.ts` — the ONE
// implementation of "is this path a quay runtime artifact?" (shared with fan-in/ff-merge.ts). Same
// transitive-closure obligation as the plugin-flat entries above: without it, the hermetic temp root's
// copy of the kernel dies with ERR_MODULE_NOT_FOUND. The Core direction is the only allowed one —
// a published Core package must stay dependency-free on the plugin layer (engine.ts rule), so the
// shared module lives in Core and the plugin imports it, never the reverse.
const KERNEL_DEPS_REPO_REL = [
  "packages/quay/src/runtime-artifacts.ts",
  // gap-driver-activation-establish-doc-branch-invariant: driver-runtime.ts's activation preflight
  // imports the ONE doc-branch name resolver (Core config leaf) + the ONE invariant/judgment
  // (core/branch-model.ts). Same transitive-closure obligation as the plugin-flat entries above:
  // without them the hermetic temp root's copy of the kernel dies with ERR_MODULE_NOT_FOUND.
  // ⛔ NOT `packages/quay/src/init.ts` — the preflight deliberately imports the leaf instead (init's
  // closure is 63 files a resident driver must not load).
  "packages/quay/src/core/config.ts",
  "packages/quay/src/core/plugin-root.ts",
  "packages/quay/src/core/branch-model.ts",
  "packages/quay/src/core/branch-model-types.ts",
  "packages/quay/src/core/ancestry.ts",
  // gap-routine-semantic-dedup-scan-git-spawn-helper-nine-files: the Core git leaf's implementation
  // moved to `kernel/git-runner.ts` (domain/control-state.ts may not import `../core/…`), so
  // core/git-runner.ts is now a re-export — the hermetic temp root needs BOTH files or the copied
  // branch-model.ts's import chain dies with ERR_MODULE_NOT_FOUND.
  "packages/quay/src/kernel/git-runner.ts",
  "packages/quay/src/core/git-runner.ts",
];

// 两个 kind 的夹具【不同】，因为 --pid-file 的语义按 registry 的 pidSelf 分叉（DRIVER_KINDS[*].pidSelf）：
//   · pidSelf=true（promotion/outer/quality/meta/goal）：--pid-file = **驱动自己**的 pid 文件，写者 =
//     驱动，写在【进入常驻循环之后】。它同时是 driver-runtime 存活确认的**就绪判据**
//     （gap-driver-start-false-confirms-unsettled-driver）⇒ 代表这类 kind 的夹具必须自写，否则该 kind
//     永远不就绪（start 恒 start-pending）。
//     旧版一个只 idle 的夹具同时代表两种 kind——那只是因为 supervisor 在 spawn 时替驱动【预写】了这个
//     文件；而那个预写正是本缺陷的根因（「文件在」退化成「spawn 过」），已被移除。
//   · pidSelf=false（worker）：--pid-file = in-flight 文件（真实驱动逐 worker 追加、自己管），driver pid
//     文件仍由 supervisor 写 ⇒ 只 idle 的夹具足够。
const FAKE_DRIVER = "setInterval(() => {}, 1000);\n";
const FAKE_SELF_PID_DRIVER = [
  "const fs = require('node:fs');",
  "const argv = process.argv.slice(2);",
  "const i = argv.indexOf('--pid-file');",
  "if (i >= 0 && argv[i + 1]) fs.writeFileSync(argv[i + 1], String(process.pid));",
  "setInterval(() => {}, 1000);",
].join("\n");

/** Copy the kernel + its transitive deps into the temp root's plugin/scripts, then overwrite the two
 *  driver entry files with fakes so `start` spawns an idling child instead of a real driver loop. */
function copyKernel(scripts) {
  for (const dep of KERNEL_DEPS) {
    fs.copyFileSync(path.join(SCRIPTS_DIR, dep), path.join(scripts, dep));
  }
  // L3（gap-driver-binding-semantic-kind-to-profile）后 driver-runtime.ts import profile-policy.ts
  // （→ `yaml`），kernel 首次带 node_modules 依赖。给 temp root 铺 node_modules 符号链接（同
  // dispatch-worktree-setup.sh 的手法），让裸说明符 `import "yaml"` 从 temp root 向上可解析。
  const root = path.resolve(scripts, "..", "..");
  fs.symlinkSync(path.join(REPO_ROOT, "node_modules"), path.join(root, "node_modules"), "dir");
  // The Core-side deps land at their real repo-relative paths under the temp root so the copied
  // kernel's `../../packages/quay/src/…` specifiers resolve there too.
  for (const dep of KERNEL_DEPS_REPO_REL) {
    const dst = path.join(root, dep);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(path.join(REPO_ROOT, dep), dst);
  }
  fs.writeFileSync(path.join(scripts, "promotion-driver.ts"), FAKE_SELF_PID_DRIVER, "utf8");
  fs.writeFileSync(path.join(scripts, "worker-driver.ts"), FAKE_DRIVER, "utf8");
}

async function cli(args) {
  const r = await run(args, { capture: true });
  // run() leaks process.exitCode as a global side effect (a rejected/erroring command leaves it
  // non-zero); reset it so node:test does not report the whole file as failed.
  process.exitCode = 0;
  return r;
}

// ── 本文件起的 scope（gap-test-spawned-anchor-scopes-outlive-suite-again-ac1-stop-and-restart-ac5）──
// `quay driver start` 把 anchor 包进 `systemd-run --user --scope --unit=quay-anchor-<root 基名>-<ts>.scope`
// ⇒ 本文件每起一个 driver 就在 user manager 上留一个真瞬态 scope。回收/断言按【单元名前缀】做（root 是
// mkdtemp 的唯一路径，故「前缀 + 基名」恰好圈定本文件起的那些），见 helpers/anchor-scope-reaper.mjs
// 的头注释（为什么按 pid 杀 anchor 不够、为什么⛔不能按裸前缀扫）。注册点放在两个夹具工厂里 ⇒ 新增用例
// 不可能忘记注册。
const ownRoots = createScopeRootRegistry();

// A hermetic bare root (not a git repo): .quay/config.yml + the kernel (copyKernel) + fake drivers.
// The CLI resolves the kernel from THIS root via --root.
function makeRoot(tag) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `driver-cli-${tag}-`));
  const scripts = path.join(root, "plugin", "scripts");
  fs.mkdirSync(scripts, { recursive: true });
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(path.join(root, ".quay", "config.yml"), "providers: {}\n", "utf8");
  copyKernel(scripts);
  return ownRoots.register(root);
}

/** 失败安全的 driver 清理（gap-ac3-live-test-fixture-leaks-supervised-driver-processes）。
 *
 *  ⚠️ `quay driver start` 起的是 **detached** supervisor（生产需要：CLI 退出后驱动必须活着）⇒ 它和它
 *  fork 出的 driver 【不随测试进程退出而消失】，只能显式停。而 `stopKind` 唯一的杀法是从
 *  `<root>/.quay/` 读 pid 文件发信号 ⇒ **root 一旦不在，它一个信号都发不出去**，且**两种形态都静默**
 *  （实测：root 被删 ⇒ `invalid --root` + exit 2；root 在而 pid 文件没了 ⇒ `not-running` + exit 0）
 *  ⇒ 泄漏是**静默**的（硬规则 3b：读不懂输入 ⇒ 与「干净」同形）。
 *  ⇒ 顺序固定：先 stop（本测试起过的每个 kind），**最后**才 rmSync；整段在 try/finally 里 ⇒ 断言失败
 *  也照样收。
 *
 *  实测（2026-09-14，本条立案）：本文件 `ac1-stop` 的一次失败留下了一对
 *  `/tmp/driver-cli-ac1-stop-XpH3GN` 进程（supervisor + worker driver），活了 **2.7 天**
 *  （`ps -o lstart=` 2026-09-11 10:13:14）。⛔ 别把它退回成「t.after 只 rmSync、stop 写在测试体里」
 *  ——那正是这条泄漏的产生路径。
 *
 *  ⚠️ 但 `driver stop` **不是** scope 的回收（gap-test-spawned-anchor-scopes-outlive-suite-again-
 *  ac1-stop-and-restart-ac5，2026-10-15 回归）：它按 pid 停 anchor，而 scope 的成员**不只是 anchor**
 *  ——anchor 进程内的 kind 循环 spawn 的子进程同样住在那个 cgroup 里；`--collect` 只收**空** scope
 *  ⇒ anchor 死了、子进程还在，scope 就照样活过套件。且 `driver stop` 本身也可能没到达 anchor（实测
 *  遗留 scope `quay-anchor-driver-cli-ac1-stop-eEx6Ag-…` 的 anchor 至今活着，而它的 root 还在盘上
 *  = 最后一次 `fs.rmSync` 从未跑）。⇒ 收尾固定为三步：① 停 kind；② **按单元名前缀整组停 scope**；
 *  ③ 最后才 rmSync（root 一没，① 与 ② 里按 root 派生的单元名都无处可查）。 */
async function teardownDrivers(root, kinds) {
  try {
    for (const kind of kinds) {
      try { await cli(["driver", "stop", "--kind", kind, "--root", root]); } catch { /* 继续收下一个 */ }
    }
  } finally {
    await teardownRoot(root); // ② scope 整组回收 + ③ rmSync —— 与 ① 是否抛错无关（finally）
  }
}

/** 所有夹具 root 的统一收尾。⛔ 本文件【不再有】「只 rmSync、不回收 scope」的分支：那种分支的收尾
 *  正确性依赖「这个用例碰巧没起 anchor」，而缺陷正是「收尾漏了 scope」，靠用例内容去保证收尾是错的
 *  形状（2026-10-15：这正是它第二次复发时没人看见的原因）。
 *  async ⇒ `t.after(() => teardownRoot(root))` 返回 Promise，node:test 会等它（⛔ 不是 fire-and-forget）。 */
async function teardownRoot(root) {
  await reclaimOwnScopes([root]); // 必须在 rmSync 之前：单元名由 root 基名派生，root 一没就再也圈不出它们
  fs.rmSync(root, { recursive: true, force: true });
}

function git(cwd, args) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" },
  });
}

// A real git main checkout + a linked worktree (both carry .quay/config.yml + the kernel), so the
// AC4 worktree path actually traverses `git worktree list`.
function makeGitWorktree() {
  const main = fs.mkdtempSync(path.join(os.tmpdir(), "driver-main-"));
  const wt = path.join(os.tmpdir(), `driver-wt-${path.basename(main)}`);
  const scripts = path.join(main, "plugin", "scripts");
  fs.mkdirSync(scripts, { recursive: true });
  fs.mkdirSync(path.join(main, ".quay"), { recursive: true });
  fs.writeFileSync(path.join(main, ".quay", "config.yml"), "providers: {}\n", "utf8");
  copyKernel(scripts);
  git(main, ["init", "-q"]);
  git(main, ["add", "-A"]);
  git(main, ["commit", "-qm", "init"]);
  git(main, ["worktree", "add", "-q", wt, "HEAD"]);
  // 注册两个 root：`--root <wt>` 被拒绝（AC4）时不会起 scope，但收尾不该依赖「这个用例碰巧没起」。
  ownRoots.register(main);
  ownRoots.register(wt);
  return { main, wt };
}

function statusJson(root, kind) {
  return cli(["driver", "status", "--kind", kind, "--root", root, "--json"]);
}

// ── shared fast activation safety (start/resume/restart) ──────────────────────────────────────────

test("start, resume, and restart share the fast tracked-tree safety gate; untracked evidence is non-blocking", async (t) => {
  const root = makeRoot("activation-safety");
  const { main: linkedMain, wt: linkedWorktree } = makeGitWorktree();
  t.after(() => { teardownRoot(linkedMain); teardownRoot(linkedWorktree); });
  git(root, ["init", "-q"]);
  git(root, ["add", "-A"]);
  git(root, ["commit", "-qm", "init"]);
  const config = path.join(root, ".quay", "config.yml");
  const originalConfig = fs.readFileSync(config, "utf8");
  const nestedWorkspacePath = path.join(root, "packages", "nested-workspace");
  fs.mkdirSync(nestedWorkspacePath, { recursive: true });
  const nestedSafety = checkFastActivationSafety(nestedWorkspacePath);
  assert.equal(nestedSafety.ok, true, `a clean nested workspace in the primary checkout is not a linked worktree: ${JSON.stringify(nestedSafety)}`);
  t.after(() => teardownDrivers(root, ["promotion", "worker"]));
  const linkedSafety = checkFastActivationSafety(linkedWorktree);
  assert.equal(linkedSafety.ok, false);
  assert.match(linkedSafety.reasons.join(" "), /primary checkout.*linked worktree/);

  fs.writeFileSync(config, `${originalConfig}# tracked edit during maintenance\n`, "utf8");
  fs.writeFileSync(path.join(root, ".quay", "worker-control.json"), JSON.stringify({
    schemaVersion: 1, halted: true, halted_by: "test-maintenance", halted_at: "2026-01-01T00:00:00Z",
    preference: {}, forced: [], relax_halted: false,
  }), "utf8");
  const blocked = checkFastActivationSafety(root);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.state, "blocked");
  assert.match(blocked.reasons.join(" "), /tracked files or index contain uncommitted changes/);

  const resumeError = [];
  const resumeBlocked = resumeKind(root, "worker", (s) => resumeError.push(s));
  assert.notEqual(resumeBlocked, 0, `resume must refuse tracked dirt: ${resumeError.join("")}`);
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, ".quay", "worker-control.json"), "utf8")).halted, true,
    "a refused resume must leave the halt unchanged");

  const startError = [];
  const startBlocked = await startKind(root, "promotion", { restartDelaySecs: 0, confirmTimeoutSecs: 0 }, () => {}, (s) => startError.push(s));
  assert.notEqual(startBlocked, 0, `start must refuse the same tracked dirt: ${startError.join("")}`);
  assert.match(startError.join(""), /shared fast safety check blocked activation/);
  assert.equal(fs.existsSync(path.join(root, ".quay", "promotion-driver-supervisor.pid")), false,
    "blocked start must not spawn a supervisor");

  fs.writeFileSync(config, originalConfig, "utf8");
  fs.writeFileSync(path.join(root, "untracked-evidence.txt"), "local evidence is not activation input\n", "utf8");
  const allowed = checkFastActivationSafety(root);
  assert.equal(allowed.ok, true, `untracked evidence is outside the shared fast gate: ${JSON.stringify(allowed)}`);
  assert.equal(allowed.state, "pass");
  const resumeAllowed = resumeKind(root, "worker", () => {});
  assert.equal(resumeAllowed, 0, "clean tracked tree + untracked evidence should resume");
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, ".quay", "worker-control.json"), "utf8")).halted, false);

  const startAllowed = await startKind(root, "promotion", { restartDelaySecs: 0, confirmTimeoutSecs: 5 }, () => {}, (s) => startError.push(s));
  assert.equal(startAllowed, 0, `the same shared fast check should permit start: ${startError.join("")}`);
  assert.equal(JSON.parse((await statusJson(root, "promotion")).stdout).alive, 1);

  fs.writeFileSync(config, `${originalConfig}# tracked edit before restart\n`, "utf8");
  const restartError = [];
  const restartBlocked = await restartKind(root, "promotion", { restartDelaySecs: 0, confirmTimeoutSecs: 0 }, () => {}, (s) => restartError.push(s));
  assert.notEqual(restartBlocked, 0, `restart must share the preflight: ${restartError.join("")}`);
  assert.match(restartError.join(""), /shared fast safety check blocked activation/);
  assert.equal(JSON.parse((await statusJson(root, "promotion")).stdout).alive, 1,
    "a blocked restart must not stop the already healthy loop before preflight");
});

test("shared activation safety blocks merge-in-progress and unmerged-index states", async (t) => {
  const root = makeRoot("activation-merge");
  git(root, ["init", "-q"]);
  git(root, ["add", "-A"]);
  git(root, ["commit", "-qm", "init"]);
  const originalBranch = git(root, ["branch", "--show-current"]).trim();
  const config = path.join(root, ".quay", "config.yml");
  git(root, ["checkout", "-qb", "safety-theirs"]);
  fs.writeFileSync(config, "providers: { theirs: true }\n", "utf8");
  git(root, ["add", ".quay/config.yml"]);
  git(root, ["commit", "-qm", "theirs"]);
  git(root, ["checkout", "-q", originalBranch]);
  fs.writeFileSync(config, "providers: { ours: true }\n", "utf8");
  git(root, ["add", ".quay/config.yml"]);
  git(root, ["commit", "-qm", "ours"]);
  try { git(root, ["merge", "--no-edit", "safety-theirs"]); } catch { /* expected content conflict */ }
  assert.ok(fs.existsSync(path.join(root, ".git", "MERGE_HEAD")), "fixture must hold an in-progress merge");
  t.after(async () => {
    try { git(root, ["merge", "--abort"]); } catch { /* preserve test cleanup */ }
    await teardownDrivers(root, ["promotion", "worker"]);
  });

  fs.writeFileSync(path.join(root, ".quay", "worker-control.json"), JSON.stringify({
    schemaVersion: 1, halted: true, halted_by: "test-maintenance", halted_at: "2026-01-01T00:00:00Z",
    preference: {}, forced: [], relax_halted: false,
  }), "utf8");
  const blocked = checkFastActivationSafety(root);
  assert.equal(blocked.ok, false);
  assert.match(blocked.reasons.join(" "), /merge is in progress/);
  assert.match(blocked.reasons.join(" "), /unmerged index entries exist/);

  const resumeError = [];
  assert.notEqual(resumeKind(root, "worker", (s) => resumeError.push(s)), 0);
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, ".quay", "worker-control.json"), "utf8")).halted, true);
  const startError = [];
  assert.notEqual(await startKind(root, "promotion", { restartDelaySecs: 0, confirmTimeoutSecs: 0 }, () => {}, (s) => startError.push(s)), 0);
  assert.match(startError.join(""), /shared fast safety check blocked activation/);
  assert.equal(fs.existsSync(path.join(root, ".quay", "promotion-driver-supervisor.pid")), false);
});

// ── AC1 (falsifiable): both kinds start/stop through `quay driver`; stop/drain are separate verbs ──

test("AC1 — both kinds start + status + stop through `quay driver`", async (t) => {
  const root = makeRoot("ac1");
  // ⛔ 不在测试体里 stop、也不只 rmSync：断言一失败 stop 就跑不到，而 rmSync 一跑 stop 就空转
  // （gap-ac3-live-test-fixture-leaks-supervised-driver-processes）。
  t.after(() => teardownDrivers(root, ["promotion", "worker"]));

  for (const kind of ["promotion", "worker"]) {
    const start = await cli(["driver", "start", "--kind", kind, "--root", root]);
    assert.equal(start.code, 0, `start ${kind} failed: ${start.stdout}\n${start.stderr}`);

    const st = await statusJson(root, kind);
    assert.equal(st.code, 0, `status ${kind} failed: ${st.stdout}\n${st.stderr}`);
    const json = JSON.parse(st.stdout.trim());
    assert.equal(json.kind, kind, `status kind=${kind}: ${st.stdout}`);
    assert.equal(json.alive, 1, `${kind} should be alive after start: ${st.stdout}`);
    assert.equal(json.running, 1, `${kind} running=1 after start`);

    const stop = await cli(["driver", "stop", "--kind", kind, "--root", root]);
    assert.equal(stop.code, 0, `stop ${kind} failed: ${stop.stdout}\n${stop.stderr}`);
  }
});

test("AC1 — stop/drain are separate verbs; both kinds support drain = halt (AC150-2)", async (t) => {
  const root = makeRoot("ac1-drain");
  t.after(() => teardownRoot(root));

  // promotion DOES support drain now (AC150-2): writes promotion-control.json halted=true.
  const p = await cli(["driver", "drain", "--kind", "promotion", "--root", root]);
  assert.equal(p.code, 0, `drain for promotion must succeed: ${p.stdout}\n${p.stderr}`);
  const pctl = JSON.parse(fs.readFileSync(path.join(root, ".quay", "promotion-control.json"), "utf8"));
  assert.equal(pctl.halted, true, "promotion drain writes halted=true");
  assert.equal(pctl.schemaVersion, 1, "promotion drain preserves schemaVersion");

  // worker DOES support drain = halt (write worker-control.json halted=true).
  const d = await cli(["driver", "drain", "--kind", "worker", "--root", root]);
  assert.equal(d.code, 0, `drain for worker must succeed: ${d.stdout}\n${d.stderr}`);
  const ctl = JSON.parse(fs.readFileSync(path.join(root, ".quay", "worker-control.json"), "utf8"));
  assert.equal(ctl.halted, true, "drain writes halted=true");
  assert.equal(ctl.schemaVersion, 1, "drain preserves schemaVersion");

  // ⛔ 两 kind 独立：halting one does NOT halt the other (distinct control files, AC150-2)。
  const pctl2 = JSON.parse(fs.readFileSync(path.join(root, ".quay", "promotion-control.json"), "utf8"));
  assert.equal(pctl2.halted, true, "worker drain leaves promotion-control.json untouched (independent halt)");
});

test("AC1 — worker `stop` does NOT kill in-flight workers (⛔ falsifiable: kill in-flight ⇒ false)", async (t) => {
  const root = makeRoot("ac1-stop");
  const inflight = path.join(root, ".quay", "worker-driver-inflight.pid");
  let inflightPid = "";
  t.after(async () => {
    try {
      // 夹具自己的 in-flight sleeper（⛔ 不属于 driver，teardownDrivers 不管它）。
      if (inflightPid) { try { process.kill(Number(inflightPid), "SIGKILL"); } catch { /* gone */ } }
    } finally {
      // driver 的清理在 finally 里 ⇒ sleeper 那步抛错也照样收 driver。
      await teardownDrivers(root, ["worker"]);
    }
  });

  const start = await cli(["driver", "start", "--kind", "worker", "--root", root]);
  assert.equal(start.code, 0, `worker start failed: ${start.stdout}\n${start.stderr}`);

  // A real live "in-flight worker": a detached long sleep whose pid we record in the in-flight pid
  // file (the file the real worker driver appends worker pids to). `spawn` + `detached` + `unref`
  // (⛔ not spawnSync — that would BLOCK until the sleeper exits and then report a dead pid).
  const sleeper = spawn("sleep", ["300"], { detached: true, stdio: "ignore" });
  inflightPid = String(sleeper.pid);
  sleeper.unref();
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(inflight, `${inflightPid}\n`, "utf8");

  const stop = await cli(["driver", "stop", "--kind", "worker", "--root", root]);
  assert.equal(stop.code, 0, `worker stop failed: ${stop.stdout}\n${stop.stderr}`);

  // The in-flight worker is STILL alive (worker stop kills the supervisor+driver, ⛔ not in-flight).
  try { process.kill(Number(inflightPid), 0); } catch { assert.fail(`worker stop killed the in-flight worker ${inflightPid}`); }
});

// ── AC2 (falsifiable): a single supervisor loop, in the TS kernel — no duplicate launch script ────

test("AC2 — exactly ONE respawn/supervisor loop in the repo (TS kernel; ⛔ no .sh supervisor anymore)", () => {
  // The would-be duplicate from AC138's Touches must not exist.
  assert.ok(
    !fs.existsSync(path.join(SCRIPTS_DIR, "worker-driver-launch.sh")),
    "no worker-driver-launch.sh (the duplicate supervisor AC139 prevents)"
  );
  // AC151: the supervisor loop (__supervise internal mode + runSupervisor) now lives in the TS kernel.
  // A bash .sh with its own supervisor loop ⇒ false.
  const superviseSh = fs.readdirSync(SCRIPTS_DIR).filter((f) => f.endsWith(".sh") &&
    fs.readFileSync(path.join(SCRIPTS_DIR, f), "utf8").includes("__supervise"));
  assert.deepEqual(
    superviseSh,
    [],
    `⛔ no .sh carries the supervisor loop anymore (ported to driver-runtime.ts), got: ${superviseSh.join(",")}`
  );
  // The kernel carries the single supervisor loop + registry data table.
  const kernel = fs.readFileSync(path.join(SCRIPTS_DIR, "driver-runtime.ts"), "utf8");
  assert.ok(kernel.includes("runSupervisor"), "driver-runtime.ts carries the supervisor respawn loop");
  assert.ok(kernel.includes("DRIVER_KINDS"), "driver-runtime.ts carries the registry data table");
});

// ── AC3 (falsifiable): status reports last_record_ts, not just a count ─────────────────────────────

test("AC3 — status reports last_record_ts (the carrier's last-record timestamp), not just a count", async (t) => {
  const root = makeRoot("ac3");
  t.after(() => teardownRoot(root));

  // Negative control: no carrier yet ⇒ last_record_ts is null (⛔ not fabricated).
  const before = JSON.parse((await statusJson(root, "promotion")).stdout.trim());
  assert.equal(before.kind, "promotion");
  assert.equal(before.carrier_records, 0, `no carrier yet ⇒ 0 records: ${JSON.stringify(before)}`);
  assert.equal(before.last_record_ts, null, `no carrier yet ⇒ null ts: ${JSON.stringify(before)}`);

  // Write a carrier with a known last-record timestamp (the promotion outcome ledger shape).
  const outcome = path.join(root, ".quay", "promotion-outcome.jsonl");
  fs.writeFileSync(outcome, '{"ts":"2026-08-23T12:00:00Z","task":"X","action":"promote"}\n', "utf8");

  const after = JSON.parse((await statusJson(root, "promotion")).stdout.trim());
  assert.equal(after.carrier_records, 1, `one carrier record: ${JSON.stringify(after)}`);
  assert.equal(after.last_record_ts, "2026-08-23T12:00:00Z", `last_record_ts = the carrier's last ts: ${JSON.stringify(after)}`);
  assert.match(after.carrier_path, /promotion-outcome\.jsonl$/, `carrier_path names the primary carrier: ${after.carrier_path}`);
  // The death-alarm field `alive` is also present (status is the AC138-1 / liveness consumer).
  assert.equal(typeof after.alive, "number", "status carries alive");
});

// ── AC4 (falsifiable): start from a worktree is rejected, no supervisor on the worktree ────────────

test("AC4 — start from a worktree is REJECTED (no supervisor on the worktree)", async (t) => {
  const { main, wt } = makeGitWorktree();
  t.after(() => {
    teardownRoot(main);
    teardownRoot(wt);
  });

  const sharedGate = checkFastActivationSafety(wt);
  assert.equal(sharedGate.ok, false, "the shared activation check must identify linked task worktrees");
  assert.match(sharedGate.reasons.join(" "), /primary checkout.*linked worktree/);
  const r = await cli(["driver", "start", "--kind", "promotion", "--root", wt]);
  assert.equal(r.code, 1, `worktree start must exit non-zero: ${r.stdout}\n${r.stderr}`);
  assert.match(r.stderr, /worktree/, `rejection names a worktree: ${r.stderr}`);
  assert.ok(
    !fs.existsSync(path.join(wt, ".quay", "promotion-driver-supervisor.pid")),
    "no supervisor pid file in the worktree (falsifiable: supervisor on worktree ⇒ false)"
  );
  // Rejected, not relocated: nothing was started anywhere.
  assert.ok(
    !fs.existsSync(path.join(main, ".quay", "promotion-driver-supervisor.pid")),
    "no supervisor started in the main checkout either (reject ≠ relocate)"
  );
});

test("AC4 — cwd inside a worktree is also rejected (spawned subprocess)", (t) => {
  const { main, wt } = makeGitWorktree();
  t.after(() => {
    teardownRoot(main);
    teardownRoot(wt);
  });

  const r = spawnSync(
    process.execPath,
    [path.join(REPO_ROOT, "packages", "quay", "bin", "quay.js"), "driver", "start", "--kind", "promotion"],
    { cwd: wt, encoding: "utf8" },
  );
  assert.notEqual(r.status, 0, `cwd-in-worktree start must exit non-zero: ${r.stdout}\n${r.stderr}`);
  assert.match(r.stderr, /worktree/, `cwd rejection names a worktree: ${r.stderr}`);
});

// ── gap-driver-drain-no-inverse AC1 (falsifiable): drain has an inverse (resume) ───────────────────

test("AC1 — resume is drain's inverse: clears halted=false (surface recovery, ⛔ no driver-internal exports)", async (t) => {
  const root = makeRoot("resume");
  t.after(() => teardownRoot(root));

  // drain writes halted=true (worker-control.json).
  const d = await cli(["driver", "drain", "--kind", "worker", "--root", root]);
  assert.equal(d.code, 0, `drain must succeed: ${d.stdout}\n${d.stderr}`);
  const ctl = JSON.parse(fs.readFileSync(path.join(root, ".quay", "worker-control.json"), "utf8"));
  assert.equal(ctl.halted, true, "drain writes halted=true");

  // resume (drain's inverse) writes halted=false back.
  const r = await cli(["driver", "resume", "--kind", "worker", "--root", root]);
  assert.equal(r.code, 0, `resume must succeed: ${r.stdout}\n${r.stderr}`);
  const ctl2 = JSON.parse(fs.readFileSync(path.join(root, ".quay", "worker-control.json"), "utf8"));
  assert.equal(ctl2.halted, false, "resume writes halted=false");
  assert.equal(ctl2.halted_by, null, "resume clears halted_by (⛔ not a fake boolean)");
  assert.equal(ctl2.halted_at, null, "resume clears halted_at");
  assert.equal(ctl2.schemaVersion, 1, "resume preserves schemaVersion");
});

// ── gap-driver-drain-no-inverse AC2 (falsifiable): start when halted REFUSES, ⛔ no silent respawn ──

test("AC2 — start when halted REFUSES with a clear message + resume hint (⛔ no silent respawn loop)", async (t) => {
  const root = makeRoot("start-halted");
  t.after(() => teardownDrivers(root, ["worker"]));

  // drain+stop 的模拟：drain 写 halted=true（stop 只杀 supervisor+driver、不碰控制态——同真实语义）。
  const d = await cli(["driver", "drain", "--kind", "worker", "--root", root]);
  assert.equal(d.code, 0, `drain must succeed: ${d.stdout}\n${d.stderr}`);

  // start 遇 halted=true ⇒ 明确拒绝（退出码非 0）+ 提示解闸命令，⛔ 不 spawn supervisor（respawn 循环根）。
  const s = await cli(["driver", "start", "--kind", "worker", "--root", root]);
  assert.notEqual(s.code, 0, `start must refuse when halted: ${s.stdout}\n${s.stderr}`);
  assert.match(s.stderr, /halted/, `refusal names "halted": ${s.stderr}`);
  assert.match(s.stderr, /resume/, `refusal hints the resume command: ${s.stderr}`);
  assert.ok(
    !fs.existsSync(path.join(root, ".quay", "worker-driver-supervisor.pid")),
    "no supervisor spawned while halted (falsifiable: a spawned supervisor ⇒ respawn loop)"
  );

  // resume 解闸后 start 成功（表层恢复闭环，⛔ 不再 respawn 循环）。
  const r = await cli(["driver", "resume", "--kind", "worker", "--root", root]);
  assert.equal(r.code, 0, `resume must succeed: ${r.stdout}\n${r.stderr}`);
  const s2 = await cli(["driver", "start", "--kind", "worker", "--root", root]);
  assert.equal(s2.code, 0, `start after resume succeeds: ${s2.stdout}\n${s2.stderr}`);
  const st = JSON.parse((await statusJson(root, "worker")).stdout.trim());
  assert.equal(st.running, 1, `worker running=1 after resume+start: ${JSON.stringify(st)}`);
});

test("driver help documents shared fast safety and the optional extended audit", async () => {
  const help = await cli(["driver", "--help"]);
  assert.equal(help.code, 0, `driver help exits 0: ${help.stderr}`);
  assert.match(help.stdout, /Shared activation safety: start\/resume\/restart require the primary checkout/);
  assert.match(help.stdout, /untracked evidence is ignored/);
  assert.match(help.stdout, /restart-readiness-check\.sh remains an optional extended exp5 handoff audit, not a lifecycle prerequisite/);
});

// ══════════════════════════════════════════════════════════════════════════════════════════════════
// gap-driver-status-all — ONE read-only aggregate for every kind + the serve carrier
// ══════════════════════════════════════════════════════════════════════════════════════════════════
//
// 缺陷（实测 2026-12-06）：一次 halt/resume 会话在 ~3 分钟里发了 SEVEN 次 `driver status`、覆盖六个
// kind，然后跑了两次 start-drivers —— 同一个问题被逐 kind 问了一遍。`--all` 用一个只读进程回答整个问题。
//
// ⚠️ 这些用例把 QUAY_PLUGIN_ROOT 钉到【本检出】的 plugin 根（plugin-root.ts 记录的同一个 hermetic
// 测试缝）：不钉的话 CLI 会从**主检出**解析 kernel（worktree 加载时 selfPluginRoot 会重定位），
// 于是用例测的是主检出那一版 kernel，而不是本任务改的那一版。

/** Spawn the REAL `quay` CLI with QUAY_PLUGIN_ROOT pinned to THIS checkout's plugin root (the
 *  hermetic seam plugin-root.ts documents). ⛔ Spawn a subprocess rather than `run()`'s in-process
 *  capture: the aggregate awaits six concurrent child kernels, and `run()`'s process.stdout.write
 *  override then races the node:test reporter (the reporter's TAP frames land in the captured
 *  string). A subprocess has its own stdio and is also the faithful CLI surface. */
function cliPinned(args, pluginRoot = path.join(REPO_ROOT, "plugin")) {
  const r = spawnSync(
    process.execPath,
    [path.join(REPO_ROOT, "packages", "quay", "bin", "quay.js"), ...args],
    { encoding: "utf8", timeout: 120_000, env: { ...process.env, QUAY_PLUGIN_ROOT: pluginRoot } },
  );
  return { code: r.status ?? 1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

const ALL_KINDS = ["promotion", "worker", "outer", "quality", "meta", "goal"];

test("gap-driver-status-all AC1 — `status --all --json` returns every kind + serve in one process", async (t) => {
  const root = makeRoot("status-all");
  t.after(() => teardownRoot(root));

  // A carrier with a known ts + a halted worker-control: both readings must show through the aggregate
  // (a row that only ever carries defaults cannot distinguish "read" from "not read" — hard rule 4).
  fs.writeFileSync(
    path.join(root, ".quay", "promotion-outcome.jsonl"),
    '{"ts":"2026-12-07T01:02:03Z","task":"X","action":"promote"}\n',
    "utf8",
  );
  fs.writeFileSync(
    path.join(root, ".quay", "worker-control.json"),
    JSON.stringify({ schemaVersion: 1, halted: true, halted_by: "probe", halted_at: "2026-12-07T00:00:00Z", preference: {}, forced: [], relax_halted: false }),
    "utf8",
  );

  const r = await cliPinned(["driver", "status", "--all", "--json", "--root", root]);
  assert.equal(r.code, 0, `--all failed: ${r.stdout}\n${r.stderr}`);
  const doc = JSON.parse(r.stdout.trim());

  assert.equal(doc.schemaVersion, 1, "aggregate carries a schemaVersion");
  assert.equal(doc.root, root, "aggregate names the root it read");
  // Six-kind completeness — ⛔ a missing kind is a silent omission (hard rule 3b).
  assert.deepEqual(doc.kinds.map((k) => k.kind), ALL_KINDS, `every kind appears exactly once: ${JSON.stringify(doc.kinds.map((k) => k.kind))}`);
  for (const k of doc.kinds) {
    assert.equal(k.evaluated, true, `${k.kind} must produce a status frame: ${JSON.stringify(k)}`);
    assert.equal(typeof k.alive, "boolean", `${k.kind}.alive is a boolean`);
    assert.equal(k.status?.kind, k.kind, `${k.kind} row must carry ITS OWN kernel frame, not the default kind (argv --kind)`);
    assert.ok("pid" in k && "carrier" in k && "last_record_ts" in k && "control" in k, `${k.kind} carries the aggregate fields`);
  }

  const promotion = doc.kinds.find((k) => k.kind === "promotion");
  assert.equal(promotion.carrier_records, 1, `promotion carrier count: ${JSON.stringify(promotion)}`);
  assert.equal(promotion.last_record_ts, "2026-12-07T01:02:03Z", `promotion last_record_ts: ${JSON.stringify(promotion)}`);
  assert.match(promotion.carrier, /promotion-outcome\.jsonl$/, `promotion carrier path: ${promotion.carrier}`);

  // Control state — worker halted, promotion not; both are REAL readings (evaluated:true).
  const worker = doc.kinds.find((k) => k.kind === "worker");
  assert.deepEqual(
    worker.control,
    { evaluated: true, halted: true, halted_by: "probe", halted_at: "2026-12-07T00:00:00Z", reason: null },
    `worker control state: ${JSON.stringify(worker.control)}`,
  );
  assert.deepEqual(
    promotion.control,
    { evaluated: true, halted: false, halted_by: null, halted_at: null, reason: null },
    `promotion control state: ${JSON.stringify(promotion.control)}`,
  );

  // Serve carrier — absent is `not-running` + evaluated, ⛔ not omitted and ⛔ not "not-evaluated".
  assert.equal(doc.serve.evaluated, true, `absent serve carrier is still an evaluated reading: ${JSON.stringify(doc.serve)}`);
  assert.equal(doc.serve.state, "not-running");
  assert.equal(doc.serve.alive, false, "no server ⇒ alive:false (⛔ not null: the reading was obtained)");
  assert.equal(doc.serve.pid, null);
  assert.match(doc.serve.carrier, /\.quay\/server\.json$/, `serve carrier path: ${doc.serve.carrier}`);
});

test("gap-driver-status-all AC1 — serve carrier: live pid ⇒ running; unreadable ⇒ not-evaluated", async (t) => {
  const root = makeRoot("status-all-serve");
  t.after(() => teardownRoot(root));
  const servePath = path.join(root, ".quay", "server.json");

  fs.writeFileSync(
    servePath,
    JSON.stringify({
      schemaVersion: 1,
      pid: process.pid, // a pid that is ALIVE by construction (this test process)
      startedAt: "2026-12-07T00:00:00Z",
      services: [{ name: "web", pid: process.pid, host: "127.0.0.1", port: 4173 }],
    }),
    "utf8",
  );
  const running = JSON.parse((await cliPinned(["driver", "status", "--all", "--json", "--root", root])).stdout.trim());
  assert.equal(running.serve.state, "running", `live pid ⇒ running: ${JSON.stringify(running.serve)}`);
  assert.equal(running.serve.alive, true);
  assert.equal(running.serve.pid, process.pid);
  assert.equal(running.serve.carrier, servePath);

  // Unreadable carrier is NOT-EVALUATED, ⛔ never "not-running" (hard rule 3b).
  fs.writeFileSync(servePath, "{ not json", "utf8");
  const unreadable = JSON.parse((await cliPinned(["driver", "status", "--all", "--json", "--root", root])).stdout.trim());
  assert.equal(unreadable.serve.state, "not-evaluated", `unparseable carrier ⇒ not-evaluated: ${JSON.stringify(unreadable.serve)}`);
  assert.equal(unreadable.serve.evaluated, false);
  assert.equal(unreadable.serve.alive, null, "no reading ⇒ alive is null, ⛔ not false");
});

test("gap-driver-status-all AC1 — a kind with NO reading is reported as evaluated:false, never omitted", async (t) => {
  const root = makeRoot("status-all-nokernel");
  t.after(() => teardownRoot(root));
  // An empty plugin root ⇒ the kernel cannot be resolved ⇒ every kind refuses. The aggregate must
  // still return SIX rows (omission would make "could not read" indistinguishable from "healthy").
  const emptyPlugin = fs.mkdtempSync(path.join(os.tmpdir(), "driver-cli-nokernel-"));
  t.after(() => fs.rmSync(emptyPlugin, { recursive: true, force: true }));

  const r = await cliPinned(["driver", "status", "--all", "--json", "--root", root], emptyPlugin);
  assert.equal(r.code, 0, `the aggregate still delivers a reading: ${r.stdout}\n${r.stderr}`);
  const doc = JSON.parse(r.stdout.trim());
  assert.deepEqual(doc.kinds.map((k) => k.kind), ALL_KINDS, "every kind is present even when none could be read");
  for (const k of doc.kinds) {
    assert.equal(k.evaluated, false, `${k.kind} must be NOT-EVALUATED: ${JSON.stringify(k)}`);
    assert.equal(k.alive, false, `${k.kind} alive is false (no live process was observed)`);
    assert.equal(k.pid, null, `${k.kind} pid is null (no reading)`);
    assert.match(k.reason, /kernel/, `${k.kind} reason names the missing kernel: ${k.reason}`);
    assert.equal(k.control.evaluated, false, `${k.kind} control is not-evaluated too`);
  }
});

test("gap-driver-status-all AC2 — usage is fail-closed (--all with --kind, with a value, or on another verb)", async (t) => {
  const root = makeRoot("status-all-usage");
  t.after(() => teardownRoot(root));

  const withKind = await cliPinned(["driver", "status", "--all", "--kind", "worker", "--root", root]);
  assert.equal(withKind.code, 2, `--all + --kind is a usage error: ${withKind.stdout}\n${withKind.stderr}`);
  assert.match(withKind.stderr, /mutually exclusive/, `names the exclusion: ${withKind.stderr}`);
  assert.match(withKind.stderr, /--all/, `names --all: ${withKind.stderr}`);

  const withValue = await cliPinned(["driver", "status", "--all", "bogus", "--root", root]);
  assert.equal(withValue.code, 2, `--all takes no value: ${withValue.stdout}\n${withValue.stderr}`);
  assert.match(withValue.stderr, /takes no value/, `says the flag is boolean: ${withValue.stderr}`);

  const wrongVerb = await cliPinned(["driver", "start", "--all", "--root", root]);
  assert.equal(wrongVerb.code, 2, `--all is status-only: ${wrongVerb.stdout}\n${wrongVerb.stderr}`);
  assert.match(wrongVerb.stderr, /only valid for `status`/, `names the one valid verb: ${wrongVerb.stderr}`);
  // Refused BEFORE any spawn — no supervisor pid carrier.
  assert.ok(
    !fs.existsSync(path.join(root, ".quay", "promotion-driver-supervisor.pid")),
    "a refused --all must not spawn a supervisor",
  );

  // Unknown kind stays fail-closed through the existing delegation path.
  const badKind = await cliPinned(["driver", "status", "--kind", "bogus", "--root", root]);
  assert.notEqual(badKind.code, 0, `unknown kind must fail: ${badKind.stdout}\n${badKind.stderr}`);
  assert.match(badKind.stderr, /missing\/invalid --kind/, `unknown kind is named: ${badKind.stderr}`);
});

test("gap-driver-status-all AC1 — human-readable `--all` prints one line per kind + serve", async (t) => {
  const root = makeRoot("status-all-text");
  t.after(() => teardownRoot(root));

  const r = await cliPinned(["driver", "status", "--all", "--root", root]);
  assert.equal(r.code, 0, `--all text failed: ${r.stdout}\n${r.stderr}`);
  assert.match(r.stdout, /^driver status --all — root=/m, `header names the aggregate: ${r.stdout}`);
  for (const kind of ALL_KINDS) {
    assert.match(r.stdout, new RegExp(`^${kind}: `, "m"), `${kind} has its own row: ${r.stdout}`);
  }
  assert.match(r.stdout, /^serve: state=/m, `serve has its own row: ${r.stdout}`);
  assert.equal(r.stdout.at(-1), "\n", "output ends with a newline");
});

// ══════════════════════════════════════════════════════════════════════════════════════════════════
// 零泄漏判据（gap-test-spawned-anchor-scopes-outlive-suite-again-ac1-stop-and-restart-ac5）
// ══════════════════════════════════════════════════════════════════════════════════════════════════
//
// 两半，缺一不可：
//   · AC — 本文件的零泄漏断言在【真起了一个 scope 又没回收】时变红。⛔ 不是「把断言写得更醒目」：
//     判据必须是**能取假**的量（硬规则 4 推论三），否则它只证明「断言写得出来」。
//   · 文件末尾的 after() —— 断言本文件起的 scope 全都没了。放在 after 里而不是每个用例里：用例的
//     t.after 只管自己那一个 root，而泄漏形态之一是**收尾被打断**（进程被杀/超时）⇒ 需要一道与
//     具体用例无关的末尾闸。

test("零泄漏断言可取假 — 夹具伪造一个本前缀的残留 scope 时，assertNoOwnScopes 变红（falsifiable）", async (t) => {
  // 一个自己的 root（⛔ 不用 makeRoot：不需要内核闭包，且这条要的是「基名唯一」这一个性质）。
  const probeRoot = ownRoots.register(fs.mkdtempSync(path.join(os.tmpdir(), "driver-cli-leakprobe-")));
  t.after(() => teardownRoot(probeRoot));

  // 零残留时断言通过（先立负控制：这条测试不是因为「断言恒抛」而通过）。
  assertNoOwnScopes([probeRoot], "control/pre");

  // 伪造一个残留 scope：单元名按 anchor 自己的派生规则造（`quay-anchor-<root 基名>-<ts>.scope`），
  // 成员用一个会自己退出的 `sleep`（夹具崩了也不会留 scope）。
  const unit = `quay-anchor-${path.basename(probeRoot)}-${Date.now()}.scope`;
  const child = spawn(
    "systemd-run",
    ["--user", "--scope", "--quiet", "--collect", `--unit=${unit}`, "sleep", "60"],
    { detached: true, stdio: "ignore" },
  );
  child.unref();

  const seen = await waitUntil(() => readOwnScopes([probeRoot]).liveUnits.includes(unit), 20_000);
  assert.ok(seen, "夹具的残留 scope 必须真的出现在 user manager 上（⛔ 不是注入一个假读数）");
  assert.throws(
    () => assertNoOwnScopes([probeRoot], "control/leaked"),
    /仍有 1 个/,
    "有残留 scope 时零泄漏断言必须变红（否则它不是一个测量）",
  );

  // 回收之后再次通过 ⇒ 同一个断言在同一进程里既红过也绿过（取值随被测量变化，不是常数）。
  const rec = await reclaimOwnScopes([probeRoot]);
  assert.deepEqual(rec.remainingLive, [], `回收后不该有在跑的成员: ${JSON.stringify(rec.attempts)}`);
  assertNoOwnScopes([probeRoot], "control/post");
});

// ── doc-branch activation preflight (gap-driver-activation-establish-doc-branch-invariant) ──────
//
// The owner-less invariant this task closes: the doc-branch judgment was only ever called by
// `quay init`; a project whose first commit landed AFTER init kept its main checkout on `develop`,
// which forces fan-in into `merge` mode, where ONE untracked file refuses every landable task.
// The preflight now rides the SAME `requireFastActivationSafety` that start/resume/restart share.
//
// ⛔ Readings are DIRECT git quantities (branch name / `rev-parse` / `status --porcelain`) and the
// paths they protect (refs, worktree), never the preflight's own log lines. The log-line assertions
// below pin the ENUMERATED verdict only; the state readings are what would take a false value.

/** A real temp git repo on `develop` with one commit. `.quay/` is gitignored: the driver's own
 *  runtime files (control state / anchor logs) must not perturb `git status`, which AC1 compares
 *  byte-for-byte before/after activation. */
function makeDocBranchFixture(tag, { config = "providers: {}\n" } = {}) {
  const root = makeRoot(`docbranch-${tag}`);
  fs.writeFileSync(path.join(root, ".quay", "config.yml"), config, "utf8");
  fs.writeFileSync(path.join(root, ".gitignore"), ".quay/\n", "utf8");
  git(root, ["init", "-q", "-b", "develop"]);
  git(root, ["add", ".gitignore"]);
  git(root, ["commit", "-qm", "init"]);
  return root;
}

const branchOf = (root) => git(root, ["branch", "--show-current"]).trim();
const shaOf = (root, rev) => git(root, ["rev-parse", rev]).trim();
const statusOf = (root) => git(root, ["status", "--porcelain"]);
function refShaOrNull(root, ref) {
  try {
    return git(root, ["rev-parse", "--verify", `${ref}^{commit}`]).trim();
  } catch {
    return null; // absent ref — distinct from a sha (⛔ never a "" that reads like a value)
  }
}

test("doc-branch activation AC1 — startKind establishes the doc branch without touching the tree", async (t) => {
  const root = makeDocBranchFixture("ac1");
  t.after(() => teardownDrivers(root, ["promotion", "worker"]));
  const developBefore = shaOf(root, "develop");
  const statusBefore = statusOf(root);
  const out = [];
  const err = [];
  const rc = await startKind(root, "promotion", { restartDelaySecs: 0, confirmTimeoutSecs: 5 }, (s) => out.push(s), (s) => err.push(s));
  assert.equal(rc, 0, `start must succeed after establishing the doc branch: ${out.join("")}\n${err.join("")}`);
  assert.equal(branchOf(root), "author", `the main checkout must be ON the doc branch: ${out.join("")}`);
  assert.equal(shaOf(root, "author"), developBefore, "the created doc branch must sit at the pre-call develop tip (NO new commit)");
  assert.equal(shaOf(root, "develop"), developBefore, "develop must not move");
  assert.equal(statusOf(root), statusBefore, "git status --porcelain must be byte-identical (same commit ⇒ zero tree effect)");
  assert.match(out.join(""), /main checkout: develop -> author \(created at [0-9a-f]{8}\)/, `the transition must be reported: ${out.join("")}`);
});

test("doc-branch activation AC3 — a name collision REFUSES activation and moves no ref", async (t) => {
  const root = makeDocBranchFixture("collision");
  // A pre-existing `author` sharing NO ancestry with develop (an unrelated root commit).
  git(root, ["checkout", "-q", "--orphan", "author"]);
  git(root, ["commit", "-q", "--allow-empty", "-m", "foreign root"]);
  const foreignSha = shaOf(root, "author");
  git(root, ["checkout", "-q", "develop"]);
  const developBefore = shaOf(root, "develop");
  const out = [];
  const err = [];
  const rc = await startKind(root, "promotion", { restartDelaySecs: 0, confirmTimeoutSecs: 0 }, (s) => out.push(s), (s) => err.push(s));
  assert.notEqual(rc, 0, `activation must be REFUSED on a name collision: ${out.join("")}${err.join("")}`);
  assert.match(err.join(""), /doc-branch invariant is violated and could not be repaired/);
  assert.match(err.join(""), /name collision|shares NO ancestry/i);
  assert.equal(branchOf(root), "develop", "HEAD must not move onto the foreign branch");
  assert.equal(shaOf(root, "develop"), developBefore, "develop must not move");
  assert.equal(shaOf(root, "author"), foreignSha, "the colliding branch must not be re-pointed");
  assert.equal(refShaOrNull(root, `author-pre-quay-init-${foreignSha.slice(0, 8)}`), null,
    "⛔ the refusal must not secretly carry out --adopt-branch-model");
  assert.equal(fs.existsSync(path.join(root, ".quay", "promotion-driver-supervisor.pid")), false,
    "a refused activation must not spawn a supervisor");
});

test("doc-branch activation AC4 — a doc branch strictly behind develop is fast-forwarded losslessly", async (t) => {
  const root = makeDocBranchFixture("behind");
  t.after(() => teardownDrivers(root, ["worker"]));
  git(root, ["branch", "author"]); // author == C1
  fs.writeFileSync(path.join(root, "develop-only.txt"), "x\n", "utf8");
  git(root, ["add", "develop-only.txt"]);
  git(root, ["commit", "-qm", "advance develop"]); // C2, author now 1 behind
  const developTip = shaOf(root, "develop");
  const statusBefore = statusOf(root);
  fs.writeFileSync(path.join(root, ".quay", "worker-control.json"), JSON.stringify({
    schemaVersion: 1, halted: true, halted_by: "test-doc-branch", halted_at: "2026-01-01T00:00:00Z",
    preference: {}, forced: [], relax_halted: false,
  }), "utf8");
  const out = [];
  const rc = resumeKind(root, "worker", (s) => out.push(s));
  assert.equal(rc, 0, `activation must succeed: ${out.join("")}`);
  assert.equal(branchOf(root), "author", "the main checkout must now be ON the related doc branch");
  assert.equal(shaOf(root, "author"), developTip, "author must be fast-forwarded to the develop tip");
  assert.equal(git(root, ["rev-list", "--count", "author..develop"]).trim(), "0", "no unique commits may be lost or created");
  assert.equal(statusOf(root), statusBefore, "the worktree must equal develop's tip (no new commit, no stray file)");
  assert.match(out.join(""), /main checkout: develop -> author \(fast-forwarded at [0-9a-f]{8}\)/, `the lossless ff must be reported: ${out.join("")}`);
});

after(async () => {
  const roots = ownRoots.list();
  const rec = await reclaimOwnScopes(roots);
  assertNoOwnScopes(roots, "driver-cli.test.mjs — 末尾零泄漏闸");
  if (rec.before.length > 0) {
    // 走到这里说明**逐个用例的收尾漏了**：末尾闸兜住了它，但漏这件事本身要留痕（⛔ 不静默）。
    process.stderr.write(
      `driver-cli.test.mjs: per-case teardown missed ${rec.before.length} scope(s); the end-of-file gate reclaimed them: ` +
      `${rec.before.join(", ")} (rounds=${rec.rounds}, ${JSON.stringify(rec.attempts)})\n`,
    );
  }
});
