---
id: gap-meta-applygoaleventtocalibration
title: A criterion refused before execution must not be folded into the cost
  carrier as a gate-bound kill
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1087
---
## Finding
applyGoalEventToCalibration decides 'killed at the gate bound' by substring-matching the free-text reason (/timeout|SIGKILL|spawn/i), so a capability refusal that never ran is recorded as a kill when its artifact name contains a kill token (live instance: AC-1112 via goal-ac-timeoutms-admission.test.mjs), and the same predicate silently files a real 'timed out' kill as no kill; killCount is monotone, so the false entry is permanent.

本轮读数（divergences[4].reason）= `"acceptance failed (exit 1) — … [truncated, 720 chars of stdout omitted] clared-kill\", \"file\": \"AC-1112-a-record-whose-criterion-spawns-a-child-process-must-be-refu.md\", \"message\": \"AC-1112 was killed at the gate bound (criterion-capability-unevaluable: criterion refused BEFORE execution — it is not) and declares no timeoutMs\" } ], \"producedBy\": \"goal-store:append-hook\", \"ledgerBytesScanned\": 319408938, \"carrierUpdatedAt\": \"2026-12-29T22:01:08.037Z\", \"unreadableRecords\": [], \"orphanEntries\": 0 }"`，采于 2026-12-29T22:03:27Z，由 meta-driver 机械采集。
涉及机制关键词：`applyGoalEventToCalibration`（立案前已搜既有任务，无人认领）。

## Acceptance Criteria
- [x] `node --no-warnings --experimental-strip-types --input-type=module -e "import {applyGoalEventToCalibration} from './packages/quay/src/core/goal-ac-cost-calibration.ts'; const cal={acs:{}}; const fold=(id,reason,durationMs)=>applyGoalEventToCalibration(cal,{id,verdict:'not-evaluated',payload:durationMs?{reason,durationMs}:{reason}},null,'T'); fold('AC-CAP','criterion-capability-unevaluable: criterion refused BEFORE execution — it is not a reading. uncertifiable-executed-artifact: plugin/test/goal-ac-timeoutms-admission.test.mjs (does not resolve under the criterion cwd)'); fold('AC-KILL','gate spawn error: spawn timeout after 75000ms (SIGKILL)'); const cap=cal.acs['AC-CAP'],kill=cal.acs['AC-KILL']; const bad=[]; if(cap&&cap.killCount>0)bad.push('a capability refusal (never executed) was folded as a bound kill (killCount='+cap.killCount+')'); if(!kill||kill.killCount!==1)bad.push('a genuine spawn/timeout kill is no longer counted (killCount='+(kill?kill.killCount:'absent')+')'); if(bad.length){console.error('UNMET: '+bad.join(' | '));process.exit(1)} console.log(JSON.stringify({capKill:cap?cap.killCount:0,kill:kill.killCount}))"` ⇒ Folding a pre-execution capability refusal records no kill, while folding a real spawn/timeout kill records exactly one — both arms in one run, so disabling the kill arm fails too.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## 实施与读数（worker 记录）

判定改为 **cause-first / 表头锚定**（硬规则 2 按位置判定），仍是一个机制、一个定义：
`isGoalAcCostKill(row)` —— `payload.cause` 存在时 `killed ⟺ cause ∈ {timeout, spawn}`（该字段由
`verdictFromAcceptance` 生产，capability 拒绝是 `cause:"capability"`）；无 `cause` 的旧历史行只看
**消息表头**（`not-evaluated (timeout|spawn): …` / `gate spawn error …` / `acceptance timed out …` /
`spawn error|failed|failure …`），因此以稳定 CODE 开头的拒绝（`criterion-capability-unevaluable:` …）
无论真实产物路径里带什么 kill token 都进不来。`GOAL_AC_COST_KILL_REASON_RE` 由无锚子串改为锚定形态，
仍由 `plugin/scripts/goal-ac-cost-calibration-check.ts` 原样 re-export（判据侧同步，无第二份定义）。

**生产载体实测**（`.quay/gate-events.jsonl`，2026-12-30，23,319 条 `not-evaluated` goal 行，
真值取生产者自己的 `payload.cause`）：旧谓词把 **60** 条**不是** kill 的行判成 kill（其中 56 条是
capability 拒绝），cause 齐全的行上假阴性 0；另有无 `cause` 的旧历史行 1 条（AC-255，非 kill）。
新谓词在同一批行上 fp=0 / fn=0。故「假阳性永久化」这条路被切断；`killCount` 单调性不再是缺陷放大器。

**判据取假（负控制）**：把 `isGoalAcCostKill` 退回旧的 `/timeout|SIGKILL|spawn/i` 无锚子串后，
AC 命令输出 `UNMET: a capability refusal (never executed) was folded as a bound kill (killCount=1)`、
exit 1；新增的 5 条测试（两臂同轮、cause 双向、无 cause 的 `timed out` 臂、两条端到端）**全部转红**；
还原后 22/22 绿。

- L_G 该轴仍暗,理由: 本次只在既有模块内改判定谓词与注释（0 新增 import、0 新增/删除模块），依赖边集合不变，未跑 archguard 读数

## Touches
- `packages/quay/src/core/goal-ac-cost-calibration.ts`
- `plugin/test/goal-ac-cost-calibration-check.test.mjs`
- `tasks/gap-meta-applygoaleventtocalibration.md`