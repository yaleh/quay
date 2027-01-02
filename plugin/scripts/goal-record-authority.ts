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
// exercising the same bytes. This module is a LEAF: node builtins + git-runner + Core branch-model
// (+ the entry guard, itself a leaf), so both drivers may import it without a cycle.
//
// SECOND CONSUMER (task gap-goal-merge-record-conflict-reuse-authority): goal→develop 并入在
// `goals/*.md` 上反复撞同一类冲突，每次只能由人裁「取 develop 侧」。处置 = **同一套权威读数**，
// 权威面换成 ref（`develop`）而不是工作树：develop 侧内容胜出，分支侧被覆盖的改写落成一条
// 可逐条点名的 `record-behind-branch` 读数（写入 `goal-merge-result` 台账，读侧本文件底部 CLI）。
// ⛔ 退让的判据是「两侧 blob 不同」这个直接量（`branchSideOverwritten`），**不是** `state`——
// landed 恰好比分支更晚时 state 也是 `landed-authoritative`，那时分支侧改写同样被覆盖，读的人
// 必须仍看得见它（与「分支侧本来就没改」区分开，硬规则 3b）。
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
import { isDirectEntrySafe } from "./gate-script-base.ts";
import { goalBranchName, goalBranchRefExists } from "../../packages/quay/src/core/branch-model.ts";
// 台账的 gate 名与读法各只有一份实现（Core）：⛔ 本文件不重打 `"goal-merge-result"` 字面量，也⛔ 不
// 自己 split JSONL —— 读侧与写侧（worker-fan-in.ts 的 appendGoalMergeResultEvent）必须同名同形。
import { GOAL_MERGE_RESULT_GATE } from "../../packages/quay/src/goal-merge.ts";
import { queryGateEvents } from "../../packages/quay/src/core/gate-event-store.ts";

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

/** `goals/AC-1110-….md` → `AC-1110`（`goals/AC-1110.md` 也接受）。索引列举与并入冲突读数共用这
 *  **一个**解析（⛔ 不各写一份正则：两处对「什么是这条记录」必须逐字一致）。非 goal 记录路径 ⇒ null。 */
export function acIdFromRecordPath(relPath: string): string | null {
  if (!relPath.startsWith("goals/") || !relPath.endsWith(".md")) return null;
  const base = relPath.slice("goals/".length);
  if (base.includes("/")) return null;
  const m = /^(AC-[A-Za-z0-9._-]+?)(?:-|\.md$)/.exec(base);
  return m === null ? null : m[1];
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
    const acId = acIdFromRecordPath(rel);
    if (acId === null) continue;
    files.set(acId, rel);
  }
  return { state: "evaluated", branch, files };
}

/** 两侧 blob 都读出来之后的状态判定（**唯一**实现：`acRecordAuthority` 的 HEAD+工作树面与
 *  `compareGoalRecordFaces` 的 ref 面共用它，⛔ 不各写一份状态机）。调用方保证两侧文本都可读。 */
function authorityFromBlobs(args: {
  file: string;
  branch: string;
  landedBlob: string;
  branchBlob: string;
  landedChangedAtMs: number;
  branchChangedAtMs: number;
}): AcRecordAuthorityReading {
  if (args.landedBlob === args.branchBlob) {
    return { state: "landed-authoritative", file: args.file, branch: args.branch };
  }
  if (args.branchChangedAtMs > args.landedChangedAtMs) {
    return {
      state: "record-behind-branch",
      file: args.file,
      branch: args.branch,
      landedBlob: args.landedBlob,
      branchBlob: args.branchBlob,
      landedChangedAtMs: args.landedChangedAtMs,
      branchChangedAtMs: args.branchChangedAtMs,
    };
  }
  // 字节不同、但 landed 的最后改动不早于分支 ⇒ 权威面更晚或两边各自改过：**不**报落后
  // （该状态断言的是「分支上有更新且未合并的记录」，不是一个「两边不同」的别名）。
  return { state: "landed-authoritative", file: args.file, branch: args.branch };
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
  return authorityFromBlobs({
    file, branch,
    landedBlob: landedBlob.stdout,
    branchBlob: branchBlob.stdout,
    landedChangedAtMs: landedChanged,
    branchChangedAtMs: branchChanged,
  });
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

// ── goal→develop 并入：`goals/*.md` 冲突的机械处置（gap-goal-merge-record-conflict-reuse-authority）──
//
// 判据（人 2026-12-26 权威面裁定 + 本任务验收红线）：
//   · 权威面 = landed（develop）。冲突处置取 develop 侧内容（`git checkout --ours`），⛔ 不取分支侧；
//   · 但**分支侧被覆盖的改写必须留读数**，且能与「分支侧本来就没改」区分开 ⇒ 每条冲突产出
//     `branchSideOverwritten`（两侧 blob 不同的直接量，读不出时为 null = 未评估）；
//   · 分支侧内容按名可取回：读数里带 `branchBlob`（`git cat-file -p <sha>` 即原文），分支本身也仍在。
//
// ⛔ 这里不执行、不采纳分支侧 criterion（与 `acRecordAuthority` 同一条红线：分支文本永不参与验收）。

/** 并入时 goal 记录的权威面 ref。⛔ 不是 `HEAD`：并入跑在 detached 的临时 worktree 里，主检出的 HEAD
 *  是 doc 分支（`author`），权威面是 develop 提交。 */
export const GOAL_MERGE_LANDED_REF = "develop";

/** 冲突的处置方式。当前只有一种；枚举而不是布尔，将来加「并集/重新生成」时读者不必改字段形状。 */
export type GoalRecordConflictResolvedBy = "develop-authority";

/** 一条 goal 记录冲突的处置读数（写进 `goal-merge-result` 台账，读侧 = 本文件底部 CLI）。 */
export interface GoalRecordConflictResolution {
  /** 冲突路径（`goals/AC-1110-….md`）——读数按名点得住的那一列。 */
  record: string;
  acId: string | null;
  resolvedBy: GoalRecordConflictResolvedBy;
  /** 复用的权威读数状态（`landed-authoritative` / `record-behind-branch` / `not-evaluated`）。 */
  state: AcRecordAuthorityState;
  /** 分支侧改写是否**真的被覆盖**（两侧 blob 不同的直接量）。null = 有一侧读不出（⛔ 不折成 false）。 */
  branchSideOverwritten: boolean | null;
  landedBlob: string | null;
  branchBlob: string | null;
  landedChangedAtMs: number | null;
  branchChangedAtMs: number | null;
  /** 只在 state==="not-evaluated" 时出现：读不出的成因（⛔ 不折成布尔）。 */
  cause?: string;
}

interface GoalRecordFacesReading {
  reading: AcRecordAuthorityReading;
  landedBlob: string | null;
  branchBlob: string | null;
  landedChangedAtMs: number | null;
  branchChangedAtMs: number | null;
}

/** 两个 **ref 面**上同一条记录的比较（`acRecordAuthority` 的 landed 面是工作树+HEAD，此处是显式 ref）。
 *  状态机仍走 `authorityFromBlobs` —— 同一份判定，⛔ 不在此处重写一遍。 */
function readGoalRecordFaces(
  root: string,
  o: { branch: string; recordPath: string; landedRef: string },
): GoalRecordFacesReading {
  const file = o.recordPath;
  const branchBlob = gitIn(root, ["rev-parse", "--verify", "--quiet", `${o.branch}:${file}`]);
  if (!branchBlob.ok || branchBlob.stdout === "") {
    return {
      reading: { state: "not-evaluated", file, branch: o.branch, cause: "branch-blob-unreadable" },
      landedBlob: null, branchBlob: null, landedChangedAtMs: null, branchChangedAtMs: null,
    };
  }
  const landedBlob = gitIn(root, ["rev-parse", "--verify", "--quiet", `${o.landedRef}:${file}`]);
  if (!landedBlob.ok || landedBlob.stdout === "") {
    return {
      reading: { state: "not-evaluated", file, branch: o.branch, cause: "landed-blob-unreadable" },
      landedBlob: null, branchBlob: branchBlob.stdout, landedChangedAtMs: null, branchChangedAtMs: null,
    };
  }
  if (landedBlob.stdout === branchBlob.stdout) {
    const equalChanged = pathLastChangedMs(root, o.landedRef, file);
    const equalBranchChanged = pathLastChangedMs(root, o.branch, file);
    return {
      reading: { state: "landed-authoritative", file, branch: o.branch },
      landedBlob: landedBlob.stdout, branchBlob: branchBlob.stdout,
      landedChangedAtMs: equalChanged, branchChangedAtMs: equalBranchChanged,
    };
  }
  const branchChanged = pathLastChangedMs(root, o.branch, file);
  const landedChanged = pathLastChangedMs(root, o.landedRef, file);
  const cause = branchChanged === null ? "branch-record-time-unreadable"
    : landedChanged === null ? "landed-record-time-unreadable" : null;
  if (cause !== null) {
    return {
      reading: { state: "not-evaluated", file, branch: o.branch, cause },
      landedBlob: landedBlob.stdout, branchBlob: branchBlob.stdout,
      landedChangedAtMs: landedChanged, branchChangedAtMs: branchChanged,
    };
  }
  return {
    reading: authorityFromBlobs({
      file, branch: o.branch,
      landedBlob: landedBlob.stdout, branchBlob: branchBlob.stdout,
      landedChangedAtMs: landedChanged as number, branchChangedAtMs: branchChanged as number,
    }),
    landedBlob: landedBlob.stdout, branchBlob: branchBlob.stdout,
    landedChangedAtMs: landedChanged, branchChangedAtMs: branchChanged,
  };
}

/** 两个 ref 面上同一条记录的权威读数（`record-behind-branch` 的复用入口，权威面由调用方指名）。 */
export function compareGoalRecordFaces(
  root: string,
  o: { branch: string; recordPath: string; landedRef: string },
): AcRecordAuthorityReading {
  return readGoalRecordFaces(root, o).reading;
}

/** 把一条冲突记录按「develop 权威」处置并产出读数。纯读：⛔ 不写盘、⛔ 不动索引（取 ours 的动作在
 *  并入方 worker-fan-in.ts 里，本函数只回答「被覆盖了哪一侧的什么文本」）。 */
export function resolveGoalRecordConflictByDevelopAuthority(
  root: string,
  goalId: string,
  recordPath: string,
): GoalRecordConflictResolution {
  const branch = goalBranchName(goalId);
  const faces = readGoalRecordFaces(root, { branch, recordPath, landedRef: GOAL_MERGE_LANDED_REF });
  const branchSideOverwritten =
    faces.branchBlob === null || faces.landedBlob === null
      ? null
      : faces.branchBlob !== faces.landedBlob;
  const r: GoalRecordConflictResolution = {
    record: recordPath,
    acId: acIdFromRecordPath(recordPath),
    resolvedBy: "develop-authority",
    state: faces.reading.state,
    branchSideOverwritten,
    landedBlob: faces.landedBlob,
    branchBlob: faces.branchBlob,
    landedChangedAtMs: faces.landedChangedAtMs,
    branchChangedAtMs: faces.branchChangedAtMs,
  };
  if (faces.reading.cause !== undefined) r.cause = faces.reading.cause;
  return r;
}

/** 台账里的一条（一次尝试 × 一条记录）。`at` 是该次 `goal-merge-result` 事件的时间戳——同一记录在
 *  多次尝试里各占一行，读的人才分得清「今天撞了两次」而不是「两行重复」。 */
export interface GoalRecordConflictLedgerEntry {
  goalId: string;
  at: string;
  outcome: string | null;
  resolution: GoalRecordConflictResolution;
}

export interface GoalRecordConflictLedgerReading {
  /** 逐条冲突处置读数（按事件时间顺序，一行一条）。 */
  entries: GoalRecordConflictLedgerEntry[];
  /** 命中 `goal-merge-result` 的事件数（含**没有**冲突的尝试 ⇒ 「这次没撞」不是「读不懂」）。 */
  events: number;
  /** `conflictResolutions` 不是数组 / 条目缺必需字段的条数（⛔ 读不懂 ≠ 没有冲突）。 */
  unreadable: number;
}

function isoMs(ms: number | null): string {
  return ms === null ? "unknown" : new Date(ms).toISOString();
}

/** 一行 `记录 → resolved-by → behind-branch 摘要`（AC 的读数形状；三段，⛔ 不做成 JSON 才可读的树）。
 *  `behind-branch` 的取值来自两侧 blob 的直接比较（`overwritten`），⛔ 不由 `state` 反推：landed 更晚时
 *  state 也是 `landed-authoritative`，那时分支侧改写同样被覆盖，读数必须仍说 yes。 */
export function formatGoalRecordConflictResolution(entry: GoalRecordConflictLedgerEntry): string {
  const r = entry.resolution;
  const overwritten = r.branchSideOverwritten === null
    ? "unknown"
    : r.branchSideOverwritten ? "yes" : "no";
  const times = r.state === "record-behind-branch"
    ? ` branchChanged=${isoMs(r.branchChangedAtMs)} landedChanged=${isoMs(r.landedChangedAtMs)}`
    : "";
  const cause = r.cause === undefined ? "" : ` cause=${r.cause}`;
  const behind = `behind-branch=${overwritten} state=${r.state} branch=${r.branchBlob ?? "unknown"} landed=${r.landedBlob ?? "unknown"}${times}${cause}`;
  const attempt = entry.outcome === null ? "" : ` attempt=${entry.outcome}`;
  return `${r.record} → resolved-by=${r.resolvedBy} → ${behind} @ ${entry.at}`;
}

/** 从 `goal-merge-result` 台账读所有 goal 记录冲突处置读数。`goalId` 缺省 = 全部 goal。 */
export function readGoalRecordConflictResolutions(
  gateLogPath: string,
  goalId?: string,
): GoalRecordConflictLedgerReading {
  const events = queryGateEvents(gateLogPath, goalId === undefined
    ? { gate: GOAL_MERGE_RESULT_GATE }
    : { gate: GOAL_MERGE_RESULT_GATE, pipeline_id: goalId });
  const out: GoalRecordConflictLedgerEntry[] = [];
  let unreadable = 0;
  for (const ev of events) {
    const payload = (ev.payload ?? {}) as Record<string, unknown>;
    const list = payload.conflictResolutions;
    if (list === undefined) continue;
    if (!Array.isArray(list)) { unreadable += 1; continue; }
    for (const raw of list) {
      const rec = raw as Record<string, unknown>;
      if (rec === null || typeof rec !== "object" || typeof rec.record !== "string" || typeof rec.resolvedBy !== "string") {
        unreadable += 1;
        continue;
      }
      out.push({
        goalId: ev.pipeline_id ?? ev.item_id ?? "",
        at: ev.timestamp,
        outcome: typeof payload.outcome === "string" ? payload.outcome : null,
        resolution: rec as unknown as GoalRecordConflictResolution,
      });
    }
  }
  return { entries: out, events: events.length, unreadable };
}

// ── CLI：读台账（AC 的「一条命令打印 N 行」）─────────────────────────────────────────────────────
//
//   node --experimental-strip-types plugin/scripts/goal-record-authority.ts \
//     --goal-merge-conflicts --root <workspace-root> [--goal GOAL-927] [--json]
//
// 一行一条（`formatGoalRecordConflictResolution`）；零条时打印一行 `no … recorded`（⛔ 不静默无输出：
// 「没撞过」与「命令没跑」必须同形可辨）。`unreadable>0` 时向 stderr 具名报告，退出码仍为 0——
// 它是读数的完整性警示，不是「命令失败」。用法错误 exit 2。
export function main(argv: string[]): number {
  const flag = (name: string): string | null => {
    const i = argv.indexOf(name);
    if (i < 0) return null;
    const v = argv[i + 1];
    return v === undefined || v.startsWith("--") ? null : v;
  };
  if (!argv.includes("--goal-merge-conflicts")) {
    process.stderr.write(
      "usage: goal-record-authority.ts --goal-merge-conflicts --root <workspace-root> [--goal GOAL-NNN] [--json]\n",
    );
    return 2;
  }
  const root = flag("--root");
  if (root === null) {
    process.stderr.write("goal-record-authority: --root <workspace-root> is required\n");
    return 2;
  }
  const goalId = flag("--goal");
  const reading = readGoalRecordConflictResolutions(path.join(root, ".quay", "gate-events.jsonl"), goalId ?? undefined);
  if (argv.includes("--json")) {
    process.stdout.write(`${JSON.stringify(reading, null, 2)}\n`);
  } else if (reading.entries.length === 0) {
    process.stdout.write(`no goal-record conflict resolutions recorded (goal-merge-result events: ${reading.events})\n`);
  } else {
    for (const entry of reading.entries) process.stdout.write(`${formatGoalRecordConflictResolution(entry)}\n`);
  }
  if (reading.unreadable > 0) {
    process.stderr.write(`goal-record-authority: ${reading.unreadable} unreadable conflictResolutions entr(ies) — the lines above are NOT a complete reading\n`);
  }
  return 0;
}

if (isDirectEntrySafe("goal-record-authority")) process.exit(main(process.argv.slice(2)));
