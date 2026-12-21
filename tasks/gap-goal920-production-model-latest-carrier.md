---
id: gap-goal920-production-model-latest-carrier
title: 生产 latest 由一份真实 Claude map/reduce 的 report 持有——AC-1004 的「状态半边」，与晋升闸门（机制半边）解耦
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-report-map-call-output-reliability
goal_ac: AC-1004
---
## Finding

**结论**：AC-1004 的判据有两半。「机制半边」= `assessLatestEligibility` 闸门在 `report-service.ts` 的单一写入路径上生效（deterministic / 空 report 写 report 但不移动指针），归 `gap-goal920-latest-promotion-model-citation-gate`，**已绿**。「状态半边」= 生产 `.quay/reports/latest.json` 由一份**真实 Claude map/reduce** 的 report 持有，归本任务。原任务把两半压在一起，导致已绿的闸门被 report 管线的缺陷扣住无法落地。

### 一、为什么必须拆

原任务的 AC7 要求「真实 model run 成功后 latest 指向它」。该 run 的三次真实尝试全部失败，失败面在 `plugin/scripts/report-model-host.ts` / `packages/quay/src/report/report-model-call.ts`（map 输出 21.5% 失败率，四种形态），⛔ 不在原任务 Touches 内——原任务自己已写「修复面不在本任务的 Touches」。⇒ 两条 AC 属于两条交付；压在一起就是用别人的缺陷扣住自己的交付（硬规则 12「永远差最后一步」）。

### 二、当前生产读数（2026-12-21T11:2xZ，主检出）

```
.quay/reports/latest.json → rep-20261221T010535Z-6f1d38
  modelSynthesis.source = "deterministic", modelCalls = 0
  usage.actual = null, usage.unavailable = true
  updatedAt = 2026-12-21T01:05:40Z
```

AC-1004 criterion 当场 **exit 1**，5 条 UNMET：2 条属闸门（witness 缺失，随闸门分支合并消失），3 条属本任务（`modelSynthesis.source` / `modelCalls` / `servedModel` 与 `usage.actual`）。

### 三、依赖

`depends_on: gap-report-map-call-output-reliability`——那份任务的 AC7 正是「真实 model run 成功」，与本任务共用同一次生产 run。⛔ 不在它之前跑：会重复付模型费且必然失败。

## AC

- [ ] AC1｜**前置读数在场。** 贴 `depends_on` 任务 AC7 的读数：那份 run 的 `run.json` 中 `phase === "succeeded"`、`modelSynthesis.source === "model"`、`modelCalls > 0`。前置未达成 ⇒ 本任务保持未勾并逐字写明缺什么（⛔ 不以「前置任务已 done」代替该读数）。
- [ ] AC2｜**生产 latest 由该 run 持有。** `.quay/reports/latest.json` 的 `runId` 等于 AC1 那份 run；其 `report.json` 的 `modelSynthesis.source === "model"`、`modelCalls > 0`、`servedModel` 为非空白字符串、`usage.actual` 为有限数。贴 `latest.json` 全文与该 report 的上述字段逐字读数。
- [ ] AC3｜**AC-1004 criterion 整体 exit 0。** 贴 criterion 的逐字命令与 stdout（⛔ 不以「AC2 的两条子断言绿」代替整体判据）。
- [ ] AC4｜**负控制：闸门仍在生效。** 在同一个 workspace 上再跑一次 deterministic refresh，断言 `latest.json` **逐字节不变**（贴改前/改后 sha256 与字节数）、`run.latestPromotion.moved === false` 且 `reasons` 非空且具名。⛔ 这一条存在是为了证明闸门没有为了让 AC3 变绿而被放宽。
- [ ] AC5｜**AC-989 载体不回归。** 该 deterministic refresh 轮仍产出 `evaluated:true` 的 `.quay/report-goal-920.json` 载体，且 `delivery.latestPointer` 在该轮上为 `false`；同一 workspace 的 model run 上为 `true`（两方向读数都要）。

## DoD

**真实落地 = 生产主检出的正式 `.quay/reports/latest.json` 由一份真实 Claude map/reduce 的 report 持有，且在同一 workspace 上 deterministic refresh 仍然逐字节移不动它。**

1. **落地对象**：AC2 的全部字段在**生产** `.quay/reports/latest.json` 与它点名的 `report.json` 上同时成立，贴逐字读数。
2. **判据不空转**：AC3 的 criterion 是**整体** exit 0，不是它的子断言全绿；AC4 的负控制字节读数在（⛔ 恒真读数不算）。
3. **可被打红**：AC4 的 deterministic refresh 若移动了指针，本 DoD 即不成立——两个方向都能证明。
4. **证据留痕**：读数落成 `.quay/gap-goal920-production-model-latest-carrier/` 下的证据文件，可被下一轮独立复算。
5. **⛔ 本任务不改闸门实现**：`assessLatestEligibility` 的语义若需改动，另立任务；本任务只验收生产状态。

## Touches

- tasks/gap-goal920-production-model-latest-carrier.md

⛔ **无代码路径**：本任务的交付物是**生产载体状态**，判据全部是只读复算（`latest.json` / `report.json` / AC-1004 criterion），⛔ 不新增检查器、⛔ 不改 `report-service.ts` / `report-run-store.ts` 的任何一行。`task-granularity-advice.ts` 对上面唯一 Touches 的读数是自触（C8 要求的 `tasks/<id>.md`），无 peer、无合并候选。