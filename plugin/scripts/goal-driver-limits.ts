// goal-driver-limits.ts — goal 机械环的 wall-clock 上限常量（单一真相源）。
//
// MIGRATED OUT of goal-driver.ts (tasks/gap-routine-architecture-analysis-god-module-goal-driver-7643-lines):
// the semantic / objective sufficiency judges and the achieved-frozen-failing readings now live in their
// own top-level sibling modules, and all three still need these limits. Putting them in a leaf that both
// the entry file and the siblings import keeps the import graph a DAG (import-graph-check valueSccs = 0:
// a sibling importing them back from goal-driver.ts would close a 2-node value SCC with goal-driver.ts's
// re-export). goal-driver.ts re-exports every name below, so no existing importer changes.
//
// ⛔ 值本身逐字未改（纯搬移）——每条的理由逐字随注释一起搬来。

/** 机械 spawn（一次 `list` / 一次 `check --staleness` …）的 wall-clock 上限（毫秒）——那些确实是快速
 *  机械 node 调用。
 *
 *  ⛔ 它【不再】用于跑 criterion 的两条路径（`gate` / 激活 `write`）：那两条包裹的是**任意慢的用户
 *  工作**，其截止由 record 的 `timeoutMs` 声明，而本字面量低于该声明时会把内层 deadline 提前杀掉
 *  （实测 4 个项目 104 次 `spawn timeout after 120000ms`）。二者的上限现由
 *  `goalDriverChildTimeoutMs(record.timeoutMs, kind)` 从**内层 deadline 派生**（外层 > 内层，构造上
 *  成立）——见两台 spawn 各自的调用点。
 *  (tasks/gap-goal-driver-hardcoded-120s-spawn-kill-preempts-record-timeout-and-orphans-goal-locks) */
export const CRITERION_TIMEOUT_MS = 120_000;

/** 读【复核执行根新鲜度】的两条本地只读 git 命令的 wall-clock 上界（毫秒）。⛔ 不是性能阈值
 *  （硬规则 4 推论：不设与机器规格相关的字面量）——它只防「git 挂住把整轮拖住」，取值与宿主无关。 */
export const GIT_READ_TIMEOUT_MS = 10_000;

/** 充分性语义判定 spawn 的 wall-clock 上限（毫秒）。单次 LLM 判定（退出条件 vs 在域 AC，提示词已
 *  内嵌全部事实，⛔ 无需工具调用）——成本结构与 promotion 的 fix-worker（180s，最近 400 轮 266/266
 *  零超时）同族，故取 180_000。sufficiencyTimeoutMs 测试缝可覆盖（负控制 b 的「超时」注入小值）。 */
export const SUFFICIENCY_TIMEOUT_MS = 180_000;
