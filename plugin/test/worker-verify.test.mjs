// @test-group lowconc
// worker-verify.test.mjs — worker 会话内验证入口 (gap-worker-verify-condenser): --verify-run 的失败文件
// 解析 + baseline A/B 分类（复用 worker-fan-in.ts 的 readFailedTestFiles / parseFailureSignatures /
// compareFailureSignatures / resolveRerunCommand），以及 --verify-rerun 的 argv 与三态回退。纯分类夹具
// 不 spawn；AC2 的 argv 断言经一个 exit-0 的 stub test.sh 走真实 runVerify（快速，无全量套件）。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  classifyVerifyFailures,
  readFailedTestFiles,
  parseFailureSignatures,
  resolveRerunCommand,
  scopedGateCommandFor,
  runVerify,
  runVerifyRerun,
  workerDriverSelfInvocation,
} from "../scripts/worker-driver.ts";
import { makeRoot, makeGitRoot, runGit, rmSafe } from "./helpers/worker-driver-harness.mjs";

// 一份最小 loop 契约（本仓库形态：scoped_command + rerun_command）。
function writeLoopConfig(root, { rerun = true } = {}) {
  fs.writeFileSync(path.join(root, ".quay", "config.yml"),
    "loop:\n  suite_runner: quay-buckets\n" +
    '  scoped_command: ["bash", "{worktree}/scripts/test.sh", "--for-task", "{task}", "--allow-thin"]\n' +
    (rerun ? '  rerun_command: ["bash", "{worktree}/scripts/test.sh", "{files}"]\n' : ""), "utf8");
}

function writeExitStub(root, { exitCode = 0, stdout = "" } = {}) {
  fs.mkdirSync(path.join(root, "scripts"), { recursive: true });
  fs.writeFileSync(path.join(root, "scripts", "test.sh"),
    `#!/usr/bin/env bash\n${stdout ? `printf '%s\\n' '${stdout}'` : ":"}\nexit ${exitCode}\n`, "utf8");
}

// spec reporter 失败块（node spec reporter 的真实形态：`test at <file>:N:C` + 紧随的 `✖ <name> (<ms>)`）。
const specFail = (file, name, code = "ERR_ASSERTION") =>
  `test at ${file}:12:5\n✖ ${name} (3.5ms)\ncode: '${code}'\n`;

test("AC1① — spec-reporter 失败文件解析（复用 parseFailureSignatures / readFailedTestFiles，⛔ 不重写解析器）", () => {
  const log = specFail("packages/quay/test/foo.test.mjs", "fails because x");
  const failed = readFailedTestFiles(log);
  assert.deepEqual(failed, { evaluated: true, files: ["packages/quay/test/foo.test.mjs"] });
  const sigs = parseFailureSignatures(log);
  assert.equal(sigs.evaluated, true);
  assert.equal(sigs.signatures.length, 1);
  assert.equal(sigs.signatures[0].file, "packages/quay/test/foo.test.mjs");
  assert.equal(sigs.signatures[0].name, "fails because x");
});

test("AC1① — TAP 失败文件解析（not ok - <file>: <detail>）", () => {
  const log = "not ok 1 - packages/quay/test/bar.test.mjs: expected 1 to equal 2\n";
  const failed = readFailedTestFiles(log);
  assert.deepEqual(failed, { evaluated: true, files: ["packages/quay/test/bar.test.mjs"] });
  const sigs = parseFailureSignatures(log);
  assert.equal(sigs.evaluated, true);
  assert.equal(sigs.signatures[0].file, "packages/quay/test/bar.test.mjs");
});

test("AC1② — 多文件失败：must-fix 归到全部点名文件（基线不可用 ⇒ 保守）", () => {
  const log = specFail("packages/quay/test/a.test.mjs", "boom a") +
    specFail("packages/quay/test/b.test.mjs", "boom b");
  const failed = readFailedTestFiles(log);
  const classification = classifyVerifyFailures(failed, parseFailureSignatures(log), null);
  assert.equal(classification.baselineAvailable, false);
  assert.equal(classification.classification, "not-evaluated");
  assert.deepEqual(classification.mustFix, ["packages/quay/test/a.test.mjs", "packages/quay/test/b.test.mjs"]);
});

test("AC1③ — 无失败行 ⇒ not-evaluated，⛔ 不得判绿", () => {
  const log = "all tests passed\n# tests 4\n";
  const failed = readFailedTestFiles(log);
  assert.equal(failed.evaluated, false);
  assert.equal(failed.reason, "no-failing-lines-in-suite-log");
  const classification = classifyVerifyFailures(failed, parseFailureSignatures(log), null);
  assert.equal(classification.classification, "not-evaluated");
  assert.deepEqual(classification.mustFix, []);
});

test("AC1④ — 基线树不可用 ⇒ not-evaluated + 全部失败记 must-fix（⛔ 不跳过、不静默判绿）", () => {
  const log = specFail("packages/quay/test/foo.test.mjs", "fails because x");
  const failed = readFailedTestFiles(log);
  const classification = classifyVerifyFailures(failed, parseFailureSignatures(log), null);
  assert.equal(classification.baselineAvailable, false);
  assert.equal(classification.classification, "not-evaluated");
  assert.equal(classification.reason, "baseline-tree-unavailable");
  assert.deepEqual(classification.mustFix, ["packages/quay/test/foo.test.mjs"]);
  assert.deepEqual(classification.baselineRed, []);
});

test("AC1⑤ — 同一文件在基线也红（逐字同签名）⇒ baseline-red，不在 must-fix 列表", () => {
  const log = specFail("packages/quay/test/foo.test.mjs", "fails because x");
  const failed = readFailedTestFiles(log);
  const taskSigs = parseFailureSignatures(log);
  const baselineSigs = parseFailureSignatures(log); // 同一份红日志 = 基线也红
  const classification = classifyVerifyFailures(failed, taskSigs, baselineSigs);
  assert.equal(classification.baselineAvailable, true);
  assert.equal(classification.classification, "baseline-red");
  assert.deepEqual(classification.mustFix, []);
  assert.deepEqual(classification.baselineRed, ["packages/quay/test/foo.test.mjs"]);
});

test("AC1⑤-负控 — 基线对同一批文件全绿 ⇒ must-fix（基线绿 ≠ 基线红）", () => {
  const log = specFail("packages/quay/test/foo.test.mjs", "fails because x");
  const failed = readFailedTestFiles(log);
  const classification = classifyVerifyFailures(failed, parseFailureSignatures(log), { evaluated: true, signatures: [] });
  assert.equal(classification.classification, "must-fix");
  assert.deepEqual(classification.mustFix, ["packages/quay/test/foo.test.mjs"]);
  assert.deepEqual(classification.baselineRed, []);
});

test("AC1⑤-混合 — 一文件 baseline-red + 一文件 must-fix ⇒ 分类 must-fix 且两个集合各自正确", () => {
  const old = specFail("packages/quay/test/old.test.mjs", "pre-existing");
  const newLog = specFail("packages/quay/test/new.test.mjs", "introduced");
  const taskLog = old + newLog;
  const failed = readFailedTestFiles(taskLog);
  const classification = classifyVerifyFailures(failed, parseFailureSignatures(taskLog), parseFailureSignatures(old));
  assert.equal(classification.classification, "must-fix");
  assert.deepEqual(classification.mustFix, ["packages/quay/test/new.test.mjs"]);
  assert.deepEqual(classification.baselineRed, ["packages/quay/test/old.test.mjs"]);
});

test("AC2 — --verify-run 实际执行的 argv 与 scopedGateCommandFor(task, worktree) 逐元素相等（真实 runVerify 绿路径）", async (t) => {
  const root = makeRoot("verify-argv");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeLoopConfig(root);
  writeExitStub(root, { exitCode: 0 });
  const reading = await runVerify({ task: "gap-x", worktree: root, root, runBaseline: false });
  assert.equal(reading.classification, "green");
  assert.deepEqual(reading.argv, scopedGateCommandFor("gap-x", root), "argv 必须与 scopedGateCommandFor 逐元素相等");
  assert.deepEqual(reading.argv, ["bash", path.join(root, "scripts", "test.sh"), "--for-task", "gap-x", "--allow-thin"]);
});

test("AC3 — resolveRerunCommand 把 {files} 整元素 splice 成 must-fix 文件列表（⛔ 拼串）", (t) => {
  const root = makeRoot("verify-rerun-argv");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeLoopConfig(root);
  const resolved = resolveRerunCommand(root, root, ["packages/quay/test/a.test.mjs", "packages/quay/test/b.test.mjs"]);
  assert.equal(resolved.kind, "run");
  assert.deepEqual(resolved.argv, ["bash", path.join(root, "scripts", "test.sh"), "packages/quay/test/a.test.mjs", "packages/quay/test/b.test.mjs"]);
});

test("AC3 — must-fix 为空 ⇒ nothing-to-rerun（exit 0，⛔ 不 spawn）", async (t) => {
  const root = makeRoot("verify-rerun-empty");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeLoopConfig(root);
  fs.writeFileSync(path.join(root, ".quay", "verify-state-gap-x.json"),
    `${JSON.stringify({ task: "gap-x", mustFix: [], baselineRed: [], classification: "baseline-red", writtenAt: new Date().toISOString() })}\n`, "utf8");
  const reading = await runVerifyRerun({ task: "gap-x", worktree: root, root });
  assert.equal(reading.state, "nothing-to-rerun");
  assert.deepEqual(reading.files, []);
  assert.equal(reading.exitCode, 0);
});

test("AC3 — rerun_command 未声明 ⇒ not-evaluated 并退回完整 scoped 门（⛔ 不跳过验证）", async (t) => {
  const root = makeRoot("verify-rerun-nodecl");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeLoopConfig(root, { rerun: false });
  writeExitStub(root, { exitCode: 0 });
  fs.writeFileSync(path.join(root, ".quay", "verify-state-gap-x.json"),
    `${JSON.stringify({ task: "gap-x", mustFix: ["packages/quay/test/a.test.mjs"], baselineRed: [], classification: "must-fix", writtenAt: new Date().toISOString() })}\n`, "utf8");
  const reading = await runVerifyRerun({ task: "gap-x", worktree: root, root });
  assert.equal(reading.state, "not-evaluated");
  assert.equal(reading.fellBackToScopedGate, true);
  assert.deepEqual(reading.argv, scopedGateCommandFor("gap-x", root), "回退时跑的是完整 scoped 门");
  assert.equal(reading.exitCode, 0);
});

test("AC4 前置 — worker 验证入口与 scoped-gate-cache 写入共用同一 worker-driver 入口（单一真相源）", () => {
  assert.match(workerDriverSelfInvocation(), /worker-driver\.(ts|js)$/, "workerDriverSelfInvocation 指向 worker-driver");
});

// ── gap-verify-run-baseline-worktree-lacks-dist：verify 侧基线 A/B 的 dist 前置 ─────────────────────
// 夹具 = 一棵**真 git 仓库**（有 `develop` 分支，于是 `git worktree add --detach <base> develop` 走真
// git worktree）+ 真 `ensurePrebuiltDist` 入口（`packages/quay/scripts/build-dist.mjs` 桩产出
// `packages/quay/dist/quay.js`）+ 真 rerun 入口（`scripts/test.sh` 桩）。被测路径——git worktree、
// `dispatch-worktree-setup.sh` provisioning、`ensurePrebuiltDist` / tree 缓存、`runVerifyBaseline`、
// `runVerify`、`verify-state`——**全部是生产实现**；桩只替代「被构建的产物本身」与「测试运行器」，
// 与 AC2 证据要求的真实 build / 真实 test.sh 之差别见任务 Evidence（真实仓读数另跑，贴命令原文）。

// 桩 test.sh：两条臂由【dist 是否存在】区分——
//   无 dist ⇒ 与真实 `scripts/test.sh` 同形地 `PREBUILT_DIST_MISSING` + `# tests 0` + exit 3
//            （旧行为：基线侧读不懂 ⇒ not-evaluated）；
//   有 dist ⇒ 按 `baseline-red.txt`（committed on develop）报告失败签名行，可被 parseFailureSignatures 读。
const FIXTURE_TEST_SH = `#!/usr/bin/env bash
set -u
ROOT="$(cd "$(dirname "\${BASH_SOURCE[0]}")/.." && pwd)"
cd "\${ROOT}"
if [ "\${1:-}" = "--for-task" ]; then
  if [ -f "./.fixture-scoped-red" ]; then
    f="$(cat ./.fixture-scoped-red)"
    printf "test at %s:12:5\\n✖ boom (3.5ms)\\ncode: 'ERR_ASSERTION'\\n" "$f"
    exit 1
  fi
  exit 0
fi
if [ ! -f "packages/quay/dist/quay.js" ]; then
  printf "scripts/test.sh: PREBUILT_DIST_MISSING (fixture)\\n# tests 0\\n" >&2
  exit 3
fi
rc=0
for f in "$@"; do
  if grep -qxF "$f" "./baseline-red.txt" 2>/dev/null; then
    printf "test at %s:12:5\\n✖ boom (3.5ms)\\ncode: 'ERR_ASSERTION'\\n" "$f"
    rc=1
  fi
done
if [ "\${rc}" -eq 0 ]; then
  printf "# tests 0\\n"   # 真实运行器总有一行汇总；⛔ 空日志 = empty-suite-log（读不懂 ≠ 基线干净）
fi
exit "\${rc}"
`;

// 桩 build-dist：写一个 PREBUILT_DIST_DIRS 内的产物（真 ensurePrebuiltDist 的缓存会把它收进
// `<root>/.quay/prebuilt-dist/<treeSha>`）；每次真被调用都往 VERIFY_FIXTURE_BUILD_LOG 追加一行，
// 供 AC3 的「第二次 A/B 不重复构建」直接取数。
function fixtureBuildStub({ ok = true } = {}) {
  return `
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const log = process.env.VERIFY_FIXTURE_BUILD_LOG;
if (log) fs.appendFileSync(log, "build\\n");
if (!${ok}) {
  console.error("fixture build failed (intentional)");
  process.exit(1);
}
fs.mkdirSync(path.join(repo, "packages/quay/dist"), { recursive: true });
fs.writeFileSync(path.join(repo, "packages/quay/dist/quay.js"), "// fixture build\\n");
`;
}

function makeVerifyBaselineRepo(tag, { buildOk = true } = {}) {
  const root = makeGitRoot(tag);
  const write = (rel, text) => {
    const p = path.join(root, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, text, "utf8");
  };
  // 空 node_modules ⇒ dispatch-worktree-setup.sh 的 deps 步走 symlink 臂（⛔ 不在夹具里跑 npm install）。
  fs.mkdirSync(path.join(root, "node_modules"), { recursive: true });
  write("scripts/test.sh", FIXTURE_TEST_SH);
  // develop 上已存在的红：只有列在这里的文件在基线 rerun 里报红（与 .fixture-scoped-red 配合出两臂）。
  write("baseline-red.txt", "packages/quay/test/pre-existing.test.mjs\n");
  write("packages/quay/test/pre-existing.test.mjs", "// pre-existing red on develop\n");
  write("packages/quay/scripts/build-dist.mjs", fixtureBuildStub({ ok: buildOk }));
  write("packages/quay-native/scripts/build-dist.mjs", "console.log(\"fixture native build\");\n");
  write("plugin/scripts/sync-vendor.sh", "#!/usr/bin/env bash\nexit 0\n");
  runGit(root, ["add", "-A"]);
  runGit(root, ["commit", "-q", "-m", "verify-baseline fixture"]);
  runGit(root, ["branch", "develop"]); // runVerifyBaseline 从 develop 起基线 worktree
  writeLoopConfig(root);
  return root;
}

function scopedRedFile(root, file) {
  fs.writeFileSync(path.join(root, ".fixture-scoped-red"), `${file}\n`, "utf8");
}

test("AC1/AC2 — 基线树在重跑前拿到 dist：develop 上的既存红 = baseline-red（⛔ 不是 not-evaluated）", async (t) => {
  const root = makeVerifyBaselineRepo("verify-baseline-red");
  t.after(() => rmSafe(root));
  // 任务树的 scoped 门红在「develop 上同样红」的文件 ⇒ 基线重跑应逐字命中同一签名。
  scopedRedFile(root, "packages/quay/test/pre-existing.test.mjs");

  const reading = await runVerify({ task: "gap-x", worktree: root, root });

  // 基线 rerun 只有在【真的拿到 dist】时才会吐失败签名行（夹具 test.sh 的 dist 前置）⇒ 本断言
  // 同时证明「基线 worktree 在重跑前有 dist」与「既存红被正确判为 baseline-red」。
  assert.equal(reading.exitCode, 1);
  assert.equal(reading.classification, "baseline-red");
  assert.equal(reading.baselineAvailable, true);
  assert.deepEqual(reading.baselineRed, ["packages/quay/test/pre-existing.test.mjs"]);
  assert.deepEqual(reading.mustFix, []);
  // AC3：读数带出与 fan-in 侧同一套词表。
  assert.equal(reading.prebuiltSource, "fresh-build");
  assert.equal(typeof reading.build_dist_ms, "number");
  const state = JSON.parse(fs.readFileSync(path.join(root, ".quay", "verify-state-gap-x.json"), "utf8"));
  assert.equal(state.classification, "baseline-red");
  assert.equal(state.prebuiltSource, "fresh-build");
  assert.equal(typeof state.build_dist_ms, "number");
});

test("AC2 负控 — 只在任务分支引入的红仍为 must-fix（基线树对同一文件全绿，⛔ 不因有了 dist 就豁免）", async (t) => {
  const root = makeVerifyBaselineRepo("verify-baseline-mustfix");
  t.after(() => rmSafe(root));
  // 该文件不在 develop 的基线红集里（也不在基线树里）⇒ 基线 rerun 零失败行 = 评估过、零红。
  const introduced = "packages/quay/test/introduced-by-task.test.mjs";
  fs.writeFileSync(path.join(root, introduced), "// introduced by the task branch\n", "utf8");
  scopedRedFile(root, introduced);

  const reading = await runVerify({ task: "gap-x", worktree: root, root });

  assert.equal(reading.classification, "must-fix");
  assert.equal(reading.baselineAvailable, true);
  assert.deepEqual(reading.mustFix, [introduced]);
  assert.deepEqual(reading.baselineRed, []);
});

test("AC1 — 基线树构建失败 = fail-closed：not-evaluated 且 reason 点名构建失败（⛔ 不得读成基线干净）", async (t) => {
  const root = makeVerifyBaselineRepo("verify-baseline-buildfail", { buildOk: false });
  t.after(() => rmSafe(root));
  scopedRedFile(root, "packages/quay/test/pre-existing.test.mjs");

  const reading = await runVerify({ task: "gap-x", worktree: root, root });

  assert.equal(reading.classification, "not-evaluated");
  assert.equal(reading.baselineAvailable, false);
  assert.equal(reading.prebuiltSource, "build-failed");
  assert.match(reading.reason ?? "", /baseline-prebuild-failed/, "reason 必须点名构建失败");
  // 保守：失败文件不会被当成 baseline-red（既存红豁免）而放行。
  assert.deepEqual(reading.baselineRed, []);
  assert.deepEqual(reading.mustFix, ["packages/quay/test/pre-existing.test.mjs"]);
  const state = JSON.parse(fs.readFileSync(path.join(root, ".quay", "verify-state-gap-x.json"), "utf8"));
  assert.equal(state.prebuiltSource, "build-failed");
});

test("AC3 — 同一 develop tree 的第二次 A/B 命中 tree-cache（build_dist_ms:null，⛔ 不重复构建）", async (t) => {
  const root = makeVerifyBaselineRepo("verify-baseline-cache");
  const buildLog = path.join(root, "build-invocations.log");
  const prevLog = process.env.VERIFY_FIXTURE_BUILD_LOG;
  process.env.VERIFY_FIXTURE_BUILD_LOG = buildLog;
  t.after(() => {
    if (prevLog === undefined) delete process.env.VERIFY_FIXTURE_BUILD_LOG;
    else process.env.VERIFY_FIXTURE_BUILD_LOG = prevLog;
    rmSafe(root);
  });
  scopedRedFile(root, "packages/quay/test/pre-existing.test.mjs");

  const first = await runVerify({ task: "gap-x", worktree: root, root });
  assert.equal(first.prebuiltSource, "fresh-build");
  assert.equal(typeof first.build_dist_ms, "number");
  assert.equal(fs.readFileSync(buildLog, "utf8").trim().split("\n").length, 1, "第一次 A/B 真构建一次");

  const second = await runVerify({ task: "gap-x", worktree: root, root });
  assert.equal(second.classification, "baseline-red", "缓存命中不改变分类（基线树仍有 dist）");
  assert.equal(second.prebuiltSource, "tree-cache");
  assert.equal(second.build_dist_ms, null, "缓存命中 = 没测 build（null，⛔ 不是 0）");
  assert.equal(fs.readFileSync(buildLog, "utf8").trim().split("\n").length, 1, "第二次 A/B 不得重复构建");
  const state = JSON.parse(fs.readFileSync(path.join(root, ".quay", "verify-state-gap-x.json"), "utf8"));
  assert.equal(state.prebuiltSource, "tree-cache");
  assert.equal(state.build_dist_ms, null);
});

// ── gap-ac8-production-surface-billed-per-task — global production-surface readings in --verify-run ──
// The goal-store AC8(生产面) test reads the LIVE goals/ tree; its red is a baseline property unless the
// task's own delta touches that surface. `runVerify` now reads the task's committed delta and passes it
// to `classifyVerifyFailures`, so such a red is NOT reported as must-fix. ⛔ delta unreadable ⇒ no split
// (fail-closed: behavior identical to before this mechanism).
const AC8_VERIFY_NAME = "能力闸 AC8(生产面) — 本仓库真 goals 树零误报：这把闸不是无差别拒绝";
const AC8_VERIFY_FILE = "packages/quay/test/goal-store.test.mjs";
const AC8_VERIFY_LOG = specFail(AC8_VERIFY_FILE, AC8_VERIFY_NAME);

test("gap-ac8 AC1 — a registered global reading is split out of must-fix when the task delta does NOT touch its surface", () => {
  const failed = readFailedTestFiles(AC8_VERIFY_LOG);
  const c = classifyVerifyFailures(failed, parseFailureSignatures(AC8_VERIFY_LOG), { evaluated: true, signatures: [] }, ["src/feature.js"]);
  assert.equal(c.classification, "global-surface", `a clean baseline + unrelated delta must read global-surface, got ${JSON.stringify(c)}`);
  assert.deepEqual(c.mustFix, [], "the global reading is not the task's to fix");
  assert.deepEqual(c.globalSurface, [AC8_VERIFY_FILE]);
  assert.deepEqual(c.baselineRed, []);
});

test("gap-ac8 AC1 (baseline also red) — the global reading is carried in globalSurface, not baselineRed, when the delta is unrelated", () => {
  const failed = readFailedTestFiles(AC8_VERIFY_LOG);
  const sigs = parseFailureSignatures(AC8_VERIFY_LOG);
  const c = classifyVerifyFailures(failed, sigs, sigs, ["src/feature.js"]);
  assert.deepEqual(c.mustFix, []);
  assert.deepEqual(c.globalSurface, [AC8_VERIFY_FILE]);
  assert.deepEqual(c.baselineRed, [], "a global reading is not merely 'baseline-red' — it has its own bucket");
});

test("gap-ac8 AC2 (negative control) — the same reading STAYS must-fix when the delta touches goals/ (the gate can still catch a real break)", () => {
  const failed = readFailedTestFiles(AC8_VERIFY_LOG);
  const c = classifyVerifyFailures(failed, parseFailureSignatures(AC8_VERIFY_LOG), { evaluated: true, signatures: [] }, ["goals/AC-999-fixture.md"]);
  assert.equal(c.classification, "must-fix");
  assert.deepEqual(c.mustFix, [AC8_VERIFY_FILE]);
  assert.deepEqual(c.globalSurface, []);
});

test("gap-ac8 fail-closed — an unreadable delta (null) buys NO exemption: the reading stays must-fix", () => {
  const failed = readFailedTestFiles(AC8_VERIFY_LOG);
  const c = classifyVerifyFailures(failed, parseFailureSignatures(AC8_VERIFY_LOG), { evaluated: true, signatures: [] }, null);
  assert.equal(c.classification, "must-fix");
  assert.deepEqual(c.mustFix, [AC8_VERIFY_FILE]);
  assert.deepEqual(c.globalSurface, []);
});
