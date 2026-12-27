// @test-group serial
// goal-driver-record-behind-branch.test.mjs — option (c)
// （tasks/gap-meta-record-authority-behind-branch-state；裁定见
//  tasks/gap-meta-call-which-record-of-a-goal-ac-is-in-force-fo.md 的 extra.superseded_reason）。
//
// 回答的问题：**当 `goal/<goal>` 上有一条比 landed（canonical）更新、且尚未合并的 AC 记录时，
// goal driver 的读面能不能把它与普通 fail/not-evaluated 区分开——同时 landed 文本仍是唯一权威？**
//
// 三臂（真 git 仓库夹具，⛔ 不用注入 seam 伪造读数）：
//   · AC1-a 分支记录更新（字节不同 ∧ 分支上最后一次改动更晚）⇒ criteria 读数的
//           `recordState === "record-behind-branch"`，附两侧 blob/时刻；
//   · AC1-b 分支记录与 landed 字节一致 ⇒ **无** `recordState` 键（「同文本 ⇒ 无该状态」）；
//   · AC2   分支上的 criterion 文本**不被执行**：landed 的判据写的是必然为假的东西（fail），
//           分支上那条写的是必然为真的东西（pass，且它依赖的文件只在分支树上）⇒ verdict 必须是
//           landed 的 fail。若实现读/执行了分支文本，这里会变 pass（反例判据）。
//   · 额外控制：字节不同但 **landed 更晚**（分支记录落后）⇒ 同样不得报 record-behind-branch
//           ——该状态断言的是「分支上有更新且未合并的记录」，不是「两边不同」的别名。
//
// ⚠️ 夹具是**本文件私有**的（同 goal-driver-criterion-worktree.test.mjs 的先例：改共享 harness
//    会越出本任务的 ## Touches）。
//
// Run: node --test plugin/test/goal-driver-record-behind-branch.test.mjs

import { test } from "node:test";
import {
  assert, fs, os, path, repoRoot, runGoalRound, spawnSync,
} from "./helpers/goal-driver-harness.mjs";

const GOAL = "GOAL-901";
const BRANCH = "goal/GOAL-901";
/** landed 判据：任何树上都不存在的文件 ⇒ 必然 fail。 */
const NEVER_FILE = "never-anywhere.txt";
/** 分支判据依赖的文件：**只在 goal 分支的树上** ⇒ 若分支文本被执行，判据会 pass。 */
const BRANCH_ONLY_FILE = "branch-only-marker.txt";
const GOAL_T0 = "2026-12-26T00:00:00 +0000";
const GOAL_T1 = "2026-12-26T00:02:00 +0000";
const GOAL_T2 = "2026-12-26T00:04:00 +0000";

/** 真 git 夹具的 runner：身份走子进程 env（memory: fixture-git-identity-in-child-env），
 *  commit 时刻可覆盖 —— 「哪边更新」是本任务的方向判据，必须能造出确定的先后。 */
function gitRunner(tmp) {
  const baseEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: "fixture", GIT_AUTHOR_EMAIL: "fixture@example.invalid",
    GIT_COMMITTER_NAME: "fixture", GIT_COMMITTER_EMAIL: "fixture@example.invalid",
  };
  return (args, extraEnv = {}) => {
    const r = spawnSync("git", ["-C", tmp, ...args], { encoding: "utf8", env: { ...baseEnv, ...extraEnv } });
    if (r.error) throw new Error(`git ${args.join(" ")} spawn error: ${r.error.message}`);
    if (r.status !== 0) throw new Error(`git ${args.join(" ")} exit ${r.status}: ${String(r.stderr || "").trim().slice(0, 300)}`);
    return String(r.stdout ?? "").trim();
  };
}

function writeGoalRecord(root, { id, status, branch }) {
  const lines = ["---", `id: ${id}`, `title: ${id} fixture`, `status: ${status}`, "kind: goal"];
  if (branch !== undefined) lines.push(`branch: ${branch}`);
  lines.push("origin: test fixture", "---", "", "## body", "x", "");
  fs.writeFileSync(path.join(root, "goals", `${id}-fixture.md`), lines.join("\n"), "utf8");
}

/** 写一条 AC 记录；`extraBody` 让「同一文件再次提交」能被区分（方向控制用）。 */
function writeAcRecord(root, { id, goal, status, criterion, extraBody = "x" }) {
  const lines = [
    "---", `id: ${id}`, `title: ${id} fixture`, `status: ${status}`, "kind: criterion", `goal: ${goal}`,
    "criterion: |", `  ${criterion}`, "origin: test fixture", "---", "", "## body", extraBody, "",
  ];
  fs.writeFileSync(path.join(root, "goals", `${id}-fixture.md`), lines.join("\n"), "utf8");
}

/**
 * 夹具：
 *   base（T0）           GOAL-901(branch:true, active) + AC-901/902/903（criterion = `test -f never-anywhere.txt`）
 *   goal/GOAL-901 (T1)   AC-901 的 criterion 改成 `test -f branch-only-marker.txt`（+ 该文件），
 *                        AC-903 的 body 改一次（分支版）
 *   main (T2)            AC-903 的 body 另改一次（landed 版，比分支更晚）
 *   ⇒ AC-901 = 分支更新；AC-902 = 两侧一致；AC-903 = 字节不同但 landed 更晚。
 */
function mkFixture() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "goal-record-authority-"));
  const ns = fs.mkdtempSync(path.join(os.tmpdir(), "goal-record-authority-ns-"));
  fs.mkdirSync(path.join(tmp, "goals"), { recursive: true });
  fs.mkdirSync(path.join(tmp, ".quay"), { recursive: true });
  fs.writeFileSync(path.join(tmp, ".gitignore"), ".quay/\n", "utf8");
  fs.writeFileSync(path.join(tmp, ".quay", "config.yml"), `loop:\n  worktree_root: ${ns}\n`, "utf8");
  const git = gitRunner(tmp);
  git(["init", "-q", "-b", "main"]);
  git(["config", "user.name", "fixture"]);
  git(["config", "user.email", "fixture@example.invalid"]);

  writeGoalRecord(tmp, { id: GOAL, status: "active", branch: true });
  writeAcRecord(tmp, { id: "AC-901", goal: GOAL, status: "active", criterion: `test -f ${NEVER_FILE}` });
  writeAcRecord(tmp, { id: "AC-902", goal: GOAL, status: "active", criterion: `test -f ${NEVER_FILE}` });
  writeAcRecord(tmp, { id: "AC-903", goal: GOAL, status: "active", criterion: `test -f ${NEVER_FILE}` });
  git(["add", "-A"]);
  git(["commit", "-q", "-m", "base"], { GIT_AUTHOR_DATE: GOAL_T0, GIT_COMMITTER_DATE: GOAL_T0 });
  git(["branch", "develop"]);

  // goal 分支：AC-901 的记录被「修好」（criterion 改成只有分支树上满足的东西）+ AC-903 的分支版。
  git(["checkout", "-q", "-b", BRANCH]);
  writeAcRecord(tmp, { id: "AC-901", goal: GOAL, status: "active", criterion: `test -f ${BRANCH_ONLY_FILE}` });
  fs.writeFileSync(path.join(tmp, BRANCH_ONLY_FILE), "on the goal branch only\n", "utf8");
  writeAcRecord(tmp, { id: "AC-903", goal: GOAL, status: "active", criterion: `test -f ${NEVER_FILE}`, extraBody: "branch version" });
  git(["add", "-A"]);
  git(["commit", "-q", "-m", "goal branch edits"], { GIT_AUTHOR_DATE: GOAL_T1, GIT_COMMITTER_DATE: GOAL_T1 });
  const tip = git(["rev-parse", "HEAD"]);
  git(["checkout", "-q", "main"]);

  // main：AC-903 再改一次（比分支更晚）⇒ 字节不同，但 branch **不是**更新的那一侧。
  writeAcRecord(tmp, { id: "AC-903", goal: GOAL, status: "active", criterion: `test -f ${NEVER_FILE}`, extraBody: "landed version, later" });
  git(["add", "-A"]);
  git(["commit", "-q", "-m", "landed edit later"], { GIT_AUTHOR_DATE: GOAL_T2, GIT_COMMITTER_DATE: GOAL_T2 });

  return { tmp, ns, git, tip };
}

/** 一轮的测试缝：⛔ 每个可能 spawn LLM 的口都堵死（同 goal-driver-criterion-worktree 的 ROUND_OPTS）。 */
const ROUND_OPTS = {
  scriptRoot: repoRoot,
  gapWorkerCmd: "true",
  resourceGateArgv: ["true"],
  sufficiencyCmd: [],
  objectiveCmd: [],
  sufficiencyFollowupCmd: "true",
};

test("AC1+AC2: canonical AC 与 goal 分支记录不同 ⇒ recordState=record-behind-branch；同文本 ⇒ 无该状态；分支文本不被执行（verdict 仍由 landed 判据决定）", async () => {
  const { tmp, ns, git, tip } = mkFixture();
  try {
    const r = await runGoalRound(tmp, ROUND_OPTS);
    const criteria = new Map(r.fact.value.criteria.map((c) => [c.id, c]));

    // ── AC2 的正控制：判据真的跑了，且两侧的文本会给出**相反**的 verdict ──────────────────────
    // criteria worktree detached 在 goal/<id> tip ⇒ BRANCH_ONLY_FILE 在那棵树上存在。
    const wtPath = path.join(ns, `goal-${GOAL}`);
    assert.equal(
      fs.existsSync(path.join(wtPath, BRANCH_ONLY_FILE)),
      true,
      "夹具前提：判据 cwd（goal/<id> tip 的树）上有分支判据依赖的文件——否则「分支文本被执行」不可辨",
    );
    assert.equal(
      fs.existsSync(path.join(wtPath, NEVER_FILE)),
      false,
      "夹具前提：landed 判据依赖的文件任何树上都不存在 ⇒ landed 判据必然 fail",
    );

    const ac901 = criteria.get("AC-901");
    assert.ok(ac901, `AC-901 必须在 criteria 读数里（实测=${JSON.stringify([...criteria.keys()])}）`);
    // AC1-a：分支上有更新且未合并的记录 ⇒ 可区分状态。
    assert.equal(
      ac901.recordState,
      "record-behind-branch",
      `实测=${JSON.stringify(ac901)}`,
    );
    assert.equal(ac901.recordBehindBranch?.branch, BRANCH, "读数点名是哪条分歧分支");
    assert.equal(ac901.recordBehindBranch?.file, "goals/AC-901-fixture.md", "读数点名是哪条记录");
    assert.notEqual(ac901.recordBehindBranch?.landedBlob, ac901.recordBehindBranch?.branchBlob, "两侧 blob 必须不同");
    assert.ok(
      Number(ac901.recordBehindBranch?.branchChangedAtMs) > Number(ac901.recordBehindBranch?.landedChangedAtMs),
      `方向读数：分支上这条记录的最后改动必须更晚（实测=${JSON.stringify(ac901.recordBehindBranch)}）`,
    );
    // AC2：landed 文本仍是唯一权威——分支上那条 criterion 依赖 BRANCH_ONLY_FILE（在判据 cwd 上为真），
    // 若实现读了/执行了分支文本，这里的 verdict 会变成 pass。
    assert.equal(ac901.verdict, "fail", `landed 判据必然为假；实测=${JSON.stringify(ac901)}`);
    assert.equal(
      r.fact.value.criteria.find((c) => c.id === "AC-901")?.status,
      "active",
      "⛔ 分支文本不计入验收 ⇒ 不得因分支上有「修好的」判据而 flip 这条 AC",
    );

    // AC1-b：两侧字节一致 ⇒ **无** recordState 键（「同文本 ⇒ 无该状态」）。
    const ac902 = criteria.get("AC-902");
    assert.ok(ac902, "AC-902 必须在 criteria 读数里");
    assert.equal(ac902.verdict, "fail", "同一份 landed 判据 ⇒ 同样为假（现有红行为不变）");
    assert.equal(
      Object.prototype.hasOwnProperty.call(ac902, "recordState"),
      false,
      `同文本 ⇒ ⛔ 不得出现 recordState（实测=${JSON.stringify(ac902)}）`,
    );

    // 方向控制：字节不同，但 landed 的最后改动更晚 ⇒ 分支记录不是「更新的那一版」，不得报该状态。
    const ac903 = criteria.get("AC-903");
    assert.ok(ac903, "AC-903 必须在 criteria 读数里");
    assert.equal(ac903.verdict, "fail");
    assert.equal(
      Object.prototype.hasOwnProperty.call(ac903, "recordState"),
      false,
      `分支记录落后于 landed ⇒ ⛔ 不得报 record-behind-branch（实测=${JSON.stringify(ac903)}）`,
    );

    // goal 分支本身没被本轮改动（读数不写分支）。
    assert.equal(git(["rev-parse", BRANCH]), tip, "记录比较是纯读：goal 分支 tip 不得变化");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.rmSync(ns, { recursive: true, force: true });
  }
});

test("AC2: 分支记录更新不影响现有判定——verdict 仍是三态词表、landed 为假的三条仍是 fail（新状态只是附加读数）", async () => {
  const { tmp, ns } = mkFixture();
  try {
    const r = await runGoalRound(tmp, ROUND_OPTS);
    const rows = r.fact.value.criteria;
    // 三态词表不变：新状态只出现在 recordState，verdict 仍是 pass|fail|not-evaluated。
    for (const row of rows) {
      assert.ok(
        ["pass", "fail", "not-evaluated"].includes(row.verdict),
        `verdict 词表不得被扩成第四态（实测=${JSON.stringify(row)}）`,
      );
    }
    // 现有红的行为不变：landed 判据必然为假的三条仍然都是 fail。
    for (const id of ["AC-901", "AC-902", "AC-903"]) {
      assert.equal(rows.find((row) => row.id === id)?.verdict, "fail", `${id} 的 landed 判据为假 ⇒ 仍是 fail`);
    }
    assert.ok(rows.length >= 3, `criteria 必须真的枚举了这三条（否则上面的断言是空转；实测 ${rows.length} 条）`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.rmSync(ns, { recursive: true, force: true });
  }
});
