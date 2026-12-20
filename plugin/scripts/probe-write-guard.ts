// probe-write-guard.ts — the mechanical FILE-ONLY guard for LLM probe spawns: a probe's semantic
// half must not modify any TRACKED file while it runs (its product is JSON on stdout; every write
// to disk is performed mechanically by the caller afterwards). "spawn 期间出现的新改动" = violation.
//
// WHY IT IS ITS OWN MODULE (was inline in meta-driver.ts until 2026-09-13): two callers now need the
// same guard — `meta-driver.ts` (the meta loop's semantic half) and `probe-routine.ts` (the generic
// probe routine hosted by the quality driver). Hosting the guard in meta-driver would force
// quality-gate-driver → probe-routine → meta-driver → quality-gate-driver: an import CYCLE.
// ⛔ 不是两份实现——meta-driver.ts re-exports these symbols, so the single implementation stays here
// (ADR-004 single-source; the re-export keeps every existing caller/test import path working).
//
// ── ATTRIBUTION (gap-meta-probe-write-guard) ──────────────────────────────────────────────────────
// 缺陷（生产实测 5 次，4 次命中 `tasks/*.md`、1 次 `.quay/routine-findings.jsonl`）：
//   共享检出里有**别的机制**在写 tracked 文件——常驻 driver 通过 task ABI 翻状态/勾 AC、routine
//   机械落 findings。探针 spawn 期间这些写入被 `probeWriteViolations` 逐字当成【探针自己的】写入
//   ⇒ 整轮被 void（`state:failed`，本轮提案/决策/任务全丢）。2026-12-20 那次违约文件
//   `tasks/gap-ac1024-role-carrier-criterion-address-binding.md` 正是另一个机制拥有的任务。
//
// 归因规则（本文件唯一实现；两个调用侧都消费它，⛔ 不各带一份 allowlist）：
//   一个新增的 tracked 改动若落在【其它写面拥有的载体目录】里（`EXTERNALLY_WRITTEN_PREFIXES`：
//   任务/目标/ADR/meta 存储与 `.quay/` 运行时载体），它**不归咎于探针**——这些路径的常规写入者
//   是 ABI 写面与常驻 driver，而探针在任何路径上的写入都属违约，故这里只放行「归属已知」的那部分，
//   其余路径照旧 fail-closed。被放行的那几条**必须留痕**（`externallyWritten`）——静默吞掉会让
//   「本轮有人写了任务」从记录里消失（硬规则 3b/9）。
//
// 为什么是路径归属而不是更精确的进程归属：Linux 不在 inode 上记录写者，spawn 结束后已关闭的 fd
// 也查不到写者；没有 fanotify/auditd 就无法事后归因。**残留盲点**：探针若写 `tasks/**.md` 这类
// ABI 载体，本守卫看不见——那类写入由 task store 自己的写面/状态事件负责，⛔ 不能靠本守卫冒充。

import { spawnSync } from "node:child_process";

/** 由【其它写面】拥有、在探针运行期间会被常驻机制写入的载体目录（repo-relative，带尾斜杠）。
 *  收录依据：provider ABI 的四个 kind 存储（tasks/goals/adr/meta）+ `.quay/` 运行时载体。 */
export const EXTERNALLY_WRITTEN_PREFIXES = ["tasks/", "goals/", "adr/", "meta/", ".quay/"] as const;

/** 当前被改动的 tracked 文件集（porcelain 的 XY 前缀去掉后的路径）。git 不可用 ⇒ null
 *  （读不出 ≠ 没有改动，硬规则 6——调用侧据此跳过守卫而不是伪装成"干净"）。 */
export function snapshotTrackedChanges(root: string): Set<string> | null {
  try {
    const r = spawnSync("git", ["-C", root, "status", "--porcelain"], { encoding: "utf8" });
    if (r.status !== 0) return null;
    const set = new Set<string>();
    for (const line of String(r.stdout ?? "").split("\n")) {
      const t = line.trim();
      if (!t || t.startsWith("??")) continue; // 未跟踪文件不算（probe 产出的落盘由调用方机械执行）
      set.add(t.slice(2).trim());
    }
    return set;
  } catch { return null; }
}

/** spawn 期间新增的改动 = 违约集合。任一侧读不出 ⇒ 返回 null（无法评估，⛔ 不当作"没违约"）。 */
export function probeWriteViolations(before: Set<string> | null, after: Set<string> | null): string[] | null {
  if (before === null || after === null) return null;
  return [...after].filter((f) => !before.has(f));
}

/** `relPath` 是否落在其它写面拥有的载体目录里（见文件头 ATTRIBUTION）。⛔ 只按**目录前缀**判定：
 *  文件名里出现 "tasks" 不算（硬规则 2——按位置，不按关键词）。 */
export function isExternallyWrittenPath(relPath: string): boolean {
  if (typeof relPath !== "string") return false;
  let p = relPath.trim().replace(/\\/g, "/");
  if (p.startsWith("./")) p = p.slice(2);
  return EXTERNALLY_WRITTEN_PREFIXES.some((prefix) => p.startsWith(prefix));
}

/** 归因后的违约读数：`violations` 未归因的新增改动（fail-closed），`externallyWritten` 落在
 *  其它写面载体里的新增改动（留痕，不违约）。任一侧快照读不出 ⇒ null（⛔ 不与"无违约"同形）。 */
export interface ProbeWriteAttribution {
  violations: string[];
  externallyWritten: string[];
}

export function attributeProbeWriteViolations(
  before: Set<string> | null,
  after: Set<string> | null,
): ProbeWriteAttribution | null {
  const newly = probeWriteViolations(before, after);
  if (newly === null) return null;
  const violations: string[] = [];
  const externallyWritten: string[] = [];
  for (const f of newly) (isExternallyWrittenPath(f) ? externallyWritten : violations).push(f);
  return { violations, externallyWritten };
}
