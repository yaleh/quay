// goal-record-authority.ts — the AC-record authority reading (`landed-authoritative` /
// `record-behind-branch` / `not-evaluated`), extracted verbatim out of goal-driver.ts.
//
// WHY THIS MODULE EXISTS (the defect this extraction removes): the reading was implemented ONLY in
// goal-driver.ts, and goal-driver imports meta-driver (`goalStoreArgv` / `gateCriterion`). So the one
// consumer that decides what a round RECOMMENDS — meta-driver's divergences — structurally could not
// import it, and it recomputed each criterion from the landed store with no idea that `goal/<id>`
// carries a NEWER, UNMERGED record. Measured 2026-12-31 (task gap-meta-filegoalbranchunmergedtask):
// `goals/AC-1116-*.md` had been repaired on `goal/GOAL-927` (commit a78e9c73d) while the landed
// record still stored a criterion that cannot compile; goal-driver's round record carried
// `recordState: "record-behind-branch"` for it, yet every meta round re-derived the same
// "rewrite the record" instruction, and nothing asked anyone to land the branch.
//
// ⛔ The reading is MOVED, not re-implemented (hard rule 5b): goal-driver re-exports it, so the
// existing import surface and the existing test (plugin/test/goal-driver-record-behind-branch) keep
// exercising the same bytes. This module is a LEAF: node builtins + git-runner + Core branch-model,
// so both drivers may import it without a cycle.
//
// Authority ruling (人 2026-12-26, `tasks/gap-meta-call-which-record-of-a-goal-ac-is-in-force-fo.md`):
// **landed text stays authoritative**; when `goal/<goal>` holds a newer unmerged AC record (a repaired
// criterion, say) the read surface emits a DISTINGUISHABLE `record-behind-branch` state instead of a
// plain fail/not-evaluated. ⛔ branch-ahead text never counts toward acceptance (no gaming): this
// module only COMPARES the two faces to decide whether landed is behind — it never returns the
// branch's criterion text and never executes it.
//
// Three states (hard rule 3b: "could not read" must not look like "read and consistent"):
//   · landed-authoritative  —— no such record on the branch / identical bytes / landed's last change
//                              is not older than the branch's ⇒ no `recordState` key at all.
//   · record-behind-branch  —— bytes differ ∧ the branch's last change to that record is LATER than
//                              landed's ⇒ the caller attaches a distinguishable state (the criterion
//                              still runs on the landed text).
//   · not-evaluated         —— git/file unreadable (cause names why) ⇒ its own value, never folded
//                              into the other two.
//
// "Which side is newer" reads TWO `git log -1 --format=%ct` values (last commit touching that path).
// ⛔ Not a proxy such as "the branch is not an ancestor of develop": a branch being ahead as a whole
// does not mean THIS record changed, and that proxy would report every AC as behind (hard rule 4b).

import fs from "node:fs";
import path from "node:path";
import { git as runGit } from "./git-runner.ts";
import { goalBranchName, goalBranchRefExists } from "../../packages/quay/src/core/branch-model.ts";

export type AcRecordAuthorityState = "landed-authoritative" | "record-behind-branch" | "not-evaluated";

export interface AcRecordAuthorityReading {
  state: AcRecordAuthorityState;
  /** landed 侧的文件名（`goals/AC-…md`）；读不出时为 null。 */
  file: string | null;
  /** 分支名（`goal/<id>`）；非 branch-mode goal / 分支不在时为 null。 */
  branch: string | null;
  /** 只在 state==="record-behind-branch" 时出现：两边的 blob sha 与最后改动时刻（直接读数）。 */
  landedBlob?: string;
  branchBlob?: string;
  landedChangedAtMs?: number;
  branchChangedAtMs?: number;
  /** 只在 state==="not-evaluated" 时非 null（成因枚举，⛔ 不折成布尔）。 */
  cause?: string;
}

/** 一条 goal 分支上 `goals/AC-*.md` 的**一次**列举（每条 branch-mode GOAL 一轮一次，⛔ 不逐条 AC
 *  重复 `git ls-tree`——一个 GOAL 名下可能有几十条 AC）。 */
export type GoalBranchRecordIndex =
  | { state: "branch-absent"; branch: string | null }
  | { state: "evaluated"; branch: string; files: ReadonlyMap<string, string> }
  | { state: "not-evaluated"; branch: string | null; cause: string };

/** git 的机械调用（同步、无 shell）。⛔ 失败不抛——调用方要看的是读数，不是异常。 */
function gitIn(cwd: string, args: string[]): { ok: boolean; stdout: string; stderr: string } {
  const r = runGit(cwd, args);
  if (r.status === -1) return { ok: false, stdout: "", stderr: "git could not be invoked" };
  return { ok: r.status === 0, stdout: r.stdout.trim(), stderr: r.stderr.trim() };
}

/** AC 记录文件在 `<root>/goals` 里的定位：store 按 `<id>-*.md` 读（`<id>.md` 也接受）。 */
function acRecordFileName(root: string, acId: string): string | null {
  try {
    for (const name of fs.readdirSync(path.join(root, "goals"))) {
      if (!name.endsWith(".md")) continue;
      if (name === `${acId}.md` || name.startsWith(`${acId}-`)) return name;
    }
  } catch {
    return null;
  }
  return null;
}

/** 某路径在某 ref 上的最后一次提交时刻（毫秒 epoch）；读不出 ⇒ null（⛔ 不返回 0 冒充「很久以前」）。 */
function pathLastChangedMs(root: string, ref: string, relPath: string): number | null {
  const r = gitIn(root, ["log", "-1", "--format=%ct", ref, "--", relPath]);
  if (!r.ok || r.stdout === "") return null;
  const sec = Number.parseInt(r.stdout.trim(), 10);
  return Number.isFinite(sec) ? sec * 1000 : null;
}

/** 列举一个 goal 分支上的 AC 记录文件（`AC-<id>` → `goals/AC-<id>-….md`）。 */
export function readGoalBranchAcRecordIndex(root: string, goalId: string): GoalBranchRecordIndex {
  if (!goalId.startsWith("GOAL-")) return { state: "branch-absent", branch: null };
  if (!goalBranchRefExists(root, goalId)) return { state: "branch-absent", branch: null };
  const branch = goalBranchName(goalId);
  const tree = gitIn(root, ["ls-tree", "--name-only", branch, "--", "goals/"]);
  if (!tree.ok) return { state: "not-evaluated", branch, cause: "branch-tree-unreadable" };
  const files = new Map<string, string>();
  for (const line of tree.stdout.split("\n")) {
    const rel = line.trim();
    if (!rel.startsWith("goals/") || !rel.endsWith(".md")) continue;
    const base = rel.slice("goals/".length);
    const m = /^(AC-[A-Za-z0-9._-]+?)(?:-|\.md$)/.exec(base);
    if (m === null) continue;
    files.set(m[1], rel);
  }
  return { state: "evaluated", branch, files };
}

/** 一条 AC 记录相对 `goal/<goal>` 的权威读数。`index` 缺省时内部现读（测试/单条调用方便；生产
 *  pass 1 每条 branch-mode GOAL 传同一个 index）。纯读：⛔ 不写盘、⛔ 不执行任何 criterion。 */
export function acRecordAuthority(
  root: string,
  goalId: string,
  acId: string,
  index: GoalBranchRecordIndex = readGoalBranchAcRecordIndex(root, goalId),
): AcRecordAuthorityReading {
  // 无分支面（非 branch-mode / 已并入删除）⇒ landed 就是唯一面：没有「分支上更新的记录」可比。
  if (index.state === "branch-absent") return { state: "landed-authoritative", file: null, branch: null };
  if (index.state === "not-evaluated") {
    return { state: "not-evaluated", file: null, branch: index.branch, cause: index.cause };
  }
  const branch = index.branch;
  const landedName = acRecordFileName(root, acId);
  if (landedName === null) {
    // store 的 list 里有这条 AC、但盘上定位不到它的文件 ⇒ 读不懂输入，⛔ 不当作「一致」。
    return { state: "not-evaluated", file: null, branch, cause: "landed-record-absent" };
  }
  const file = `goals/${landedName}`;
  const branchFile = index.files.get(acId);
  // 分支上没有这条记录（未新增 / 未改名）⇒ landed 权威面没有落后。
  if (branchFile === undefined || branchFile === null) return { state: "landed-authoritative", file, branch };

  // 字节比较：直接读两侧的真实记录文本（⛔ 不用 store 投影比——投影丢字段时会漏掉一次真实修改）。
  const branchBlob = gitIn(root, ["rev-parse", "--verify", "--quiet", `${branch}:${branchFile}`]);
  if (!branchBlob.ok || branchBlob.stdout === "") {
    return { state: "not-evaluated", file, branch, cause: "branch-blob-unreadable" };
  }
  const landedBlob = gitIn(root, ["hash-object", "--", path.join(root, "goals", landedName)]);
  if (!landedBlob.ok || landedBlob.stdout === "") {
    return { state: "not-evaluated", file, branch, cause: "landed-blob-unreadable" };
  }
  if (landedBlob.stdout === branchBlob.stdout) return { state: "landed-authoritative", file, branch };

  const branchChanged = pathLastChangedMs(root, branch, branchFile);
  const landedChanged = pathLastChangedMs(root, "HEAD", file);
  if (branchChanged === null) return { state: "not-evaluated", file, branch, cause: "branch-record-time-unreadable" };
  if (landedChanged === null) return { state: "not-evaluated", file, branch, cause: "landed-record-time-unreadable" };
  if (branchChanged > landedChanged) {
    return {
      state: "record-behind-branch",
      file,
      branch,
      landedBlob: landedBlob.stdout,
      branchBlob: branchBlob.stdout,
      landedChangedAtMs: landedChanged,
      branchChangedAtMs: branchChanged,
    };
  }
  // 字节不同、但 landed 的最后改动不早于分支 ⇒ 权威面更晚或两边各自改过：**不**报落后
  // （该状态断言的是「分支上有更新且未合并的记录」，不是一个「两边不同」的别名）。
  return { state: "landed-authoritative", file, branch };
}

/** 读数上的可区分字段（无状态时返回空对象 ⇒ 现有读取方逐字不受影响）。`recordState` +
 *  `recordBehindBranch` 是「分支上有更新且未合并的记录」的**唯一**字段形状（goal-driver 的 criteria
 *  读数与 meta-driver 的 divergence 共用它，⛔ 不各写一份）。 */
export function acRecordStateFields(r: AcRecordAuthorityReading): Record<string, unknown> {
  if (r.state === "record-behind-branch") {
    return {
      recordState: "record-behind-branch",
      recordBehindBranch: {
        branch: r.branch,
        file: r.file,
        landedBlob: r.landedBlob,
        branchBlob: r.branchBlob,
        landedChangedAtMs: r.landedChangedAtMs,
        branchChangedAtMs: r.branchChangedAtMs,
      },
    };
  }
  if (r.state === "not-evaluated") return { recordState: "not-evaluated", recordStateCause: r.cause };
  return {};
}
