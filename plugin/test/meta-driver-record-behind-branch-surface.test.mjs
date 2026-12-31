// @test-group serial
// meta-driver-record-behind-branch-surface.test.mjs — task gap-meta-filegoalbranchunmergedtask
//
// 回答的问题：**当一条 AC 的 landed 记录已经坏掉、而 `goal/<goal>` 上已经有更新（已修好）的记录时，
// meta-driver 的读数能不能把「修复就在那条未并入的分支上」报出来——而不是与「从未被修过」同形？**
//
// 缺陷原样（2026-12-31 生产读数）：AC-1116 的判据在 landed 记录里根本编译不了，修好的那一份停在
// `goal/GOAL-927`（a78e9c73d）未并入；goal-driver 的 criteria 读数里有 `recordState:
// "record-behind-branch"`，但 meta-driver 自己重算判据、完全没有这条读数 ⇒ 每一轮的 divergences
// 只表现为「判据跑不动」，语义半于是反复开出同一张「重写记录」的方子；「把分支并入」这条路从未
// 出现在任何读数里。
//
// 四臂（真 git 仓库夹具，⛔ 不用注入 seam 伪造读数）：
//   · AC1 分支上更新的记录 ⇒ `attachAcRecordAuthority` 给 criterion 挂 `recordState`，且
//         `computeDivergences` 产出的 divergence 也带着它（分支名/文件/两侧时刻是直接读数）；
//   · AC2 两侧字节一致 ⇒ **无** `recordState` 键（「已并入 / 从未改过」不是同一个可区分状态）；
//   · AC3 字节不同但 **landed 更晚** ⇒ 同样无 `recordState`（该状态不是「两边不同」的别名）；
//   · AC4 分支上有记录、landed 定位不到该 AC 的文件 ⇒ `recordState:"not-evaluated"` + 成因
//         （硬规则 3b：读不懂不得与「一致」同形）。
//   · 反例控制 AC5：两个世界（分支上有更新记录 / 没有）产出的 finding evidence **不同** —— 若
//     evidence 不带 recordState，语义半看到的「同一条建议」逐字相同，这一臂会红。
//
// Run: node --test plugin/test/meta-driver-record-behind-branch-surface.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

import { attachAcRecordAuthority, computeDivergences, findingsFromProbeOutput } from "../scripts/meta-driver.ts";

/** 真 git 夹具：身份与时刻都走子进程 env（`GIT_COMMITTER_DATE`），使「哪一边更新」是确定的。 */
function makeRepo() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "meta-record-surface-"));
  const env = {
    ...process.env,
    GIT_AUTHOR_NAME: "fixture", GIT_AUTHOR_EMAIL: "fixture@example.invalid",
    GIT_COMMITTER_NAME: "fixture", GIT_COMMITTER_EMAIL: "fixture@example.invalid",
  };
  const git = (args, extraEnv = {}) => {
    const r = spawnSync("git", ["-C", tmp, ...args], { encoding: "utf8", env: { ...env, ...extraEnv } });
    if (r.status !== 0) throw new Error(`git ${args.join(" ")} exit ${r.status}: ${String(r.stderr || "").trim()}`);
    return String(r.stdout ?? "").trim();
  };
  git(["init", "-q", "-b", "main"]);
  fs.mkdirSync(path.join(tmp, "goals"), { recursive: true });
  return { tmp, git };
}

const GOAL = "GOAL-901";
const BRANCH = "goal/GOAL-901";
const T0 = "2026-12-26T00:00:00 +0000";
const T1 = "2026-12-26T00:02:00 +0000";
const T2 = "2026-12-26T00:04:00 +0000";
const LANDED_TEXT = "id: AC-901\nstatus: active\ngoal: GOAL-901\n";
const BRANCH_TEXT = "id: AC-901\nstatus: active\ngoal: GOAL-901\n# repaired on the goal branch\n";

/** 一条必然 fail 的 criterion reading（verdict 与本测试无关：要看的是记录权威面）。 */
function reading(id = "AC-901") {
  return { id, goal: GOAL, status: "active", criterion: "node -e 'process.exit(1)'", verdict: "fail", reason: "acceptance failed (exit 1)", cause: null };
}

test("AC1: an unmerged newer record on goal/<goal> surfaces on BOTH the criterion reading and its divergence", async () => {
  const { tmp, git } = makeRepo();
  fs.writeFileSync(path.join(tmp, "goals", "AC-901-fixture.md"), LANDED_TEXT, "utf8");
  git(["add", "."]);
  git(["commit", "-q", "-m", "landed"], { GIT_COMMITTER_DATE: T0, GIT_AUTHOR_DATE: T0 });
  // 落后的 landed 面：分支上更晚的一次修改（= 已修好但未并入的那一份）。
  git(["checkout", "-q", "-b", BRANCH]);
  fs.writeFileSync(path.join(tmp, "goals", "AC-901-fixture.md"), BRANCH_TEXT, "utf8");
  git(["add", "."]);
  git(["commit", "-q", "-m", "repair on goal branch"], { GIT_COMMITTER_DATE: T1, GIT_AUTHOR_DATE: T1 });
  git(["checkout", "-q", "main"]);

  const rows = [reading()];
  attachAcRecordAuthority(tmp, rows);
  assert.equal(rows[0].recordState, "record-behind-branch", "criterion reading must carry the distinguishable state");
  assert.equal(rows[0].recordBehindBranch.branch, BRANCH);
  assert.equal(rows[0].recordBehindBranch.file, "goals/AC-901-fixture.md");
  assert.notEqual(rows[0].recordBehindBranch.landedBlob, rows[0].recordBehindBranch.branchBlob);
  assert.ok(rows[0].recordBehindBranch.branchChangedAtMs > rows[0].recordBehindBranch.landedChangedAtMs);

  const div = computeDivergences(rows);
  assert.equal(div.length, 1);
  assert.equal(div[0].kind, "active-but-failing");
  assert.equal(div[0].recordState, "record-behind-branch", "the divergence itself must carry it — that is what the semantic half reads");
  assert.equal(div[0].recordBehindBranch.branch, BRANCH);

  fs.rmSync(tmp, { recursive: true, force: true });
});

test("AC2: identical records on both faces ⇒ NO recordState key (not the same as 'behind')", async () => {
  const { tmp, git } = makeRepo();
  fs.writeFileSync(path.join(tmp, "goals", "AC-901-fixture.md"), LANDED_TEXT, "utf8");
  git(["add", "."]);
  git(["commit", "-q", "-m", "landed"], { GIT_COMMITTER_DATE: T0, GIT_AUTHOR_DATE: T0 });
  git(["checkout", "-q", "-b", BRANCH]);
  fs.writeFileSync(path.join(tmp, "goals", "OTHER.md"), "id: OTHER\n", "utf8");
  git(["add", "."]);
  git(["commit", "-q", "-m", "unrelated branch commit"], { GIT_COMMITTER_DATE: T1, GIT_AUTHOR_DATE: T1 });
  git(["checkout", "-q", "main"]);

  const rows = [reading()];
  attachAcRecordAuthority(tmp, rows);
  assert.equal(Object.prototype.hasOwnProperty.call(rows[0], "recordState"), false, "same bytes ⇒ no key");
  const div = computeDivergences(rows);
  assert.equal(Object.prototype.hasOwnProperty.call(div[0], "recordState"), false);

  fs.rmSync(tmp, { recursive: true, force: true });
});

test("AC3: bytes differ but landed changed LATER ⇒ no recordState (the state is not an alias for 'different')", async () => {
  const { tmp, git } = makeRepo();
  // 分支先改（更早），landed 后改（更晚）⇒ 权威面不是「分支上更新的记录」。
  fs.writeFileSync(path.join(tmp, "goals", "AC-901-fixture.md"), LANDED_TEXT, "utf8");
  git(["add", "."]);
  git(["commit", "-q", "-m", "base"], { GIT_COMMITTER_DATE: T0, GIT_AUTHOR_DATE: T0 });
  git(["checkout", "-q", "-b", BRANCH]);
  fs.writeFileSync(path.join(tmp, "goals", "AC-901-fixture.md"), BRANCH_TEXT, "utf8");
  git(["add", "."]);
  git(["commit", "-q", "-m", "older branch edit"], { GIT_COMMITTER_DATE: T1, GIT_AUTHOR_DATE: T1 });
  git(["checkout", "-q", "main"]);
  fs.writeFileSync(path.join(tmp, "goals", "AC-901-fixture.md"), `${LANDED_TEXT}# landed edit after the branch\n`, "utf8");
  git(["add", "."]);
  git(["commit", "-q", "-m", "newer landed edit"], { GIT_COMMITTER_DATE: T2, GIT_AUTHOR_DATE: T2 });

  const rows = [reading()];
  attachAcRecordAuthority(tmp, rows);
  assert.equal(Object.prototype.hasOwnProperty.call(rows[0], "recordState"), false);

  fs.rmSync(tmp, { recursive: true, force: true });
});

test("AC4: an unreadable comparison ⇒ recordState 'not-evaluated' + named cause (never 'consistent')", async () => {
  const { tmp, git } = makeRepo();
  // landed 面没有这条 AC 的文件（store 里有、盘上定位不到）⇒ 读不懂输入，⛔ 不是「一致」。
  fs.writeFileSync(path.join(tmp, "goals", "PLACEHOLDER.md"), "id: PLACEHOLDER\n", "utf8");
  git(["add", "."]);
  git(["commit", "-q", "-m", "landed without AC-901"], { GIT_COMMITTER_DATE: T0, GIT_AUTHOR_DATE: T0 });
  git(["checkout", "-q", "-b", BRANCH]);
  fs.writeFileSync(path.join(tmp, "goals", "AC-901-fixture.md"), BRANCH_TEXT, "utf8");
  git(["add", "."]);
  git(["commit", "-q", "-m", "branch adds AC-901"], { GIT_COMMITTER_DATE: T1, GIT_AUTHOR_DATE: T1 });
  git(["checkout", "-q", "main"]);

  const rows = [reading()];
  attachAcRecordAuthority(tmp, rows);
  assert.equal(rows[0].recordState, "not-evaluated");
  assert.equal(rows[0].recordStateCause, "landed-record-absent");

  fs.rmSync(tmp, { recursive: true, force: true });
});

test("AC5 (negative control): the finding evidence DIFFERS between 'repair on unmerged branch' and 'no such record'", async () => {
  const base = { id: "AC-901", status: "active", verdict: "fail", kind: "active-but-failing", handler: null, reason: "acceptance failed (exit 1)" };
  const probe = (divergences) => findingsFromProbeOutput(
    { divergences: [{ id: "AC-901", kind: "active-but-failing", interpretation: "i", recommendation: "r" }], proposals: [], autoDrive: [], decisions: [] },
    { goals: [], draftGoals: [], criteria: [], divergences, drivers: [], goalAcTasks: null, syncHealth: {}, metaRecords: [], inertCheckers: [], focus: null, timeSeries: [], actionRecordFailures: null, parking: null, goalOutcomeDisposition: null },
  )[0];
  const withoutBranch = probe([{ ...base }]);
  const withBranch = probe([{
    ...base,
    recordState: "record-behind-branch",
    recordBehindBranch: { branch: BRANCH, file: "goals/AC-901-fixture.md", landedBlob: "a", branchBlob: "b", landedChangedAtMs: 1, branchChangedAtMs: 2 },
  }]);
  assert.notDeepEqual(withoutBranch.evidence, withBranch.evidence, "evidence must distinguish the two worlds");
  assert.deepEqual(withBranch.evidence.recordBehindBranch.branch, BRANCH);
});
