---
id: gap-goal-i5-scope-reading-killed-at-fixed-120s-cap
title: I5 achieved-failing 读数被驱动写死的 120 s 上限杀掉——inScope 自 2026-12-11
  起再不落盘，AC-216 生产半边结构上为假
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-216
---
## Proposal

**缺口（本轮回直接量，主检出 `/data/home/yale/work/quay`，2026-12-14）**：AC-216 的生产半边要求轮记录里存在 `value.achievedFailing.inScope` 含某条其 GOAL 已 achieved 的 AC。该读数**自 2026-12-11 中段起再没落过盘**：机制代码在，但取该读数的子进程被写死的 120 s 上限杀掉。

**因果链（每步可复现）**
1. `plugin/scripts/goal-driver.ts:416` 用 `timeoutMs: CRITERION_TIMEOUT_MS` 跑 `goal check --achieved-failing`，而 `CRITERION_TIMEOUT_MS = 120_000`（同文件 `:119`）。
2. 同一条命令直接跑、给 300 s：**164.8 s / exit 1 / 合法 JSON**（`scopeSize: 61`，`inScope` 含 `AC-188`，其 GOAL-007 status=`achieved`）。
3. 用与驱动同形的 120 s 跑（`timeout -s KILL 120 …`）：**120.0 s 被杀、stdout 0 字节**。
4. 被杀 ⇒ `checkAchievedFailing` 走 `if (r.error) return null`（`:417`）⇒ 轮 fact 落 `achievedFailing: null`，**不带任何成因**；下游 `standingRecheck` 只能报 `ran:false`。

**生产读数（枚举，不布尔）**
- 活载体 `.quay/goal-round.jsonl`：**173 轮**（2026-12-12T04:31Z → 2026-12-13T22:03Z），`achievedFailing` **173/173 = null**；其中 169 轮 `standingRecheck.ran=false`。
- 断点在 12-11：当天 **18 轮非空 / 73 轮 null**，`achievedFailing` 阶段耗时中位数 **120010 ms**（=上限）；12-10 及以前中位数约 **1.5 s**。最后一次带非空 `inScope` 的轮 = `2026-12-11T06:20:57.741Z`（scopeSize 68），该轮已被 8 MB retention 移入 `.quay/archive/goal-round.jsonl/`，而 AC-216 判据只读活载体。
- 下游已可见：最近一轮 `goal-gaps` 46 条里 **42 条 `not-evaluated`**（AC-161/188/189/190/192/193…），因为 `standings === null` 时 `computeGoalGaps` 对整批常设不变式落 not-evaluated（`goal-driver.ts:2556`）。I5 一暗，常设不变式既读不到 `standing-ok` 也读不到 `standing-violated`。

**为什么上一轮修复没守住**（`gap-goal-standing-ac-reverify-scope`，done）：那次把 `inScope` 枚举接进了 I5 返回值与轮 fact，但枚举与「跑 61 条判据」绑在同一次 spawn 里，而外层上限写死 120 s。判据成本随在域集合增长、并随宿主负载放大（本轮 load average ≈42）⇒ 总耗时一旦越过 120 s，**枚举与判决一起被吞**。写死字面量在空闲宿主上看似绰绰有余（实测 1.5 s），换负载即静默变红——硬规则 4 推论二那一族。故 AC-216 现在是**结构性**为假：只要 I5 超时，`inScope` 就永远不可能出现在轮记录里。

**修法（属性；实现自选，⛔ 不是把 120 s 换成更大的字面量）**
1. **枚举与执行解耦**：`inScope` 只依赖纯读。Core 已有 `goal check --reverify-scope`（实测 4.5 s / exit 0 / 61 条，每条带 `goalStatus`/`longTerm`）⇒ 每轮都落 `value.achievedFailing.inScope`，与判据执行是否完成无关。
2. **上限由工作量派生，或把工作量有界化**：本仓先例 `check --stale-pass --sweep`（`DEFAULT_SWEEP_BUDGET=6` / `DEFAULT_SWEEP_WALL_MS=30_000`）；`goalDriverChildTimeoutMs` 至今只覆盖 `"gate" | "activation"`，这条聚合读数从没进过 derive。
3. **读不到 ≠ 没跑**（硬规则 3b）：超时/被杀时 fact 必须带独立成因（如 `{evaluated:false, cause:"spawn-timeout"}`），不与「本轮停机没跑」共用裸 `null`。
4. 成本事实（供取舍）：I5 的 61 条与 pass 1 / pass 1b 本轮已 gate 过一遍（`goal-driver.ts:5383` 用 `standingReverifyAcs`），I5 再跑是重复执行——165 s 正来自这里。

<!-- dedup-ref -->
与本案相邻但不同机制（均 done）：`gap-goal-driver-hardcoded-120s-spawn-kill-preempts-record-timeout-and-orphans-goal-locks` 修的是 gate/activation 两条写路径的派生 bound；`gap-achieved-ac-rot-invisible-when-ledger-tail-is-stale-pass` / AC-242 是另一 population 的有界轮转（冻结域），不覆盖复验域这条无界聚合读数。

该轴仍暗,理由:本改动只重排 goal-driver 内部的两条 spawn 与上限派生（另加看门狗预算的一项），未改变模块依赖结构，本轮未取新的 L_D/L_G 机器读数（worktree 内无 .archguard 索引，指向主检出会测到不含本改动的树）。

## Touches
- packages/quay/src/core/goal-store-checks.ts
- packages/quay/src/core/goal-store.ts
- plugin/scripts/goal-driver.ts
- plugin/test/goal-standing-ac-reverify-scope.test.mjs
- plugin/test/goal-driver-achieved-failing-scope-fact.test.mjs
- plugin/test/goal-driver-s20.test.mjs
- tasks/gap-goal-i5-scope-reading-killed-at-fixed-120s-cap.md

## AC
- [x] `node --no-warnings --experimental-strip-types --test plugin/test/goal-driver-achieved-failing-scope-fact.test.mjs` exit 0：负控制① I5 子进程超时/被杀时轮 fact 仍带**非空 `inScope`**；负控制② 超时落**独立 `cause`**（与本轮停机没跑不同形）
- [x] `node --no-warnings --experimental-strip-types --test plugin/test/goal-standing-ac-reverify-scope.test.mjs` exit 0（AC-216 单测半边逐字；两方向负控制原样保留）
- [x] `grep -n "CRITERION_TIMEOUT_MS" plugin/scripts/goal-driver.ts`（基线 11 条）的命中里，与 `--achieved-failing` 同一次调用的那一行消失——该调用改由派生 bound 或有界工作量约束
- [ ] 主检出新轮记录里 `value.achievedFailing.inScope` 含 AC-188（GOAL-007 status=achieved）——AC-216 criterion 后半逐字 exit 0（待外部）
- [ ] 主检出最近一轮 `goal-gaps` 里常设不变式的 `not-evaluated` 条数由 42 下降，且出现 ≥1 条 `standing-ok` 或 `standing-violated`（整批不再同值）（待外部）

## DoD
- 主检出 `.quay/goal-round.jsonl` 的**落地后**新轮里 `value.achievedFailing.inScope` 非空、且 `achievedFailing` 带可区分成因字段；`goal-gaps` 中常设不变式不再是整批 `not-evaluated`。
- AC-216 criterion（含生产半边）在落地后的真实轮上 exit 0，读数取自落地之后的时间窗；⛔ fixture / 注入数据满足不算落地（硬规则 4 推论三）。
- 失败侧留痕可归因：超时路径在轮 fact 上给出 `cause`，⛔ 不再以裸 `null` 与「本轮停机没跑」同形（硬规则 3b）。
