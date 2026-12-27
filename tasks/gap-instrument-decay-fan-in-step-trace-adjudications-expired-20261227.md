---
id: gap-instrument-decay-fan-in-step-trace-adjudications-expired-20261227
title: "instrument-decay: fan-in-step-trace.jsonl 的 7 个 rate-stopped 裁定于
  2026-12-27 再次过期 — 逐组复核后续期或改按写手/触发修复"
status: ready
labels:
  - gap
  - defect
  - meta
parent: null
children: []
extra:
  schema: execution
---
## Proposal

**2026-12-27 现状（主检出 `/data/home/yale/work/quay`，HEAD `803223351`，分支 `author`）。**
`node --experimental-strip-types plugin/scripts/instrument-decay-check.ts --carrier fan-in-step-trace.jsonl --json` 实跑：

```
ok:false  evaluated:true  decayedCount:7  adjudicatedCount:4  idleWindowExplainedCount:0
fan-in-step-trace.jsonl  freshest=2026-12-27T00:12:11.468Z  totalRecords=48004  groupCount=36
decayed[]（7 条 detail 全部 = "adjudication expired at 2026-12-27T00:00:00.000Z — re-review it (an adjudication is not a permanent exemption)"）:
  group                            kind                  count  lastWrite
  verification-round-record        rare-by-design        16     2026-12-14T15:05:42.497Z
  suite-incomplete                 conditional-on-input  172    2026-12-24T21:32:23.374Z
  suite-recovery-certified         rare-by-design        40     2026-11-10T03:18:09.876Z
  suite-recovery-accepted          conditional-on-input  66     2026-11-10T03:18:09.877Z
  suite-recovery-new-regression    rare-by-design        8      2026-11-07T05:00:15.230Z
  suite-recovery-baseline-exempt   conditional-on-input  26     2026-11-08T09:15:37.061Z
  suite-recovery-exhausted         rare-by-design        1      2026-11-06T13:27:15.265Z
```

过期 ≠ 腐烂（裁定本来就必须可过期），但也 ≠ "已经复核过"。这批 `reviewAfter` 是上一轮复核设的，今天到期后检测器只能把它们整批打回 `decayed[]`；本任务要做的是**逐组拿今天的读数重判一次**：成因仍成立就以新证据续期，不成立就改按写手/触发修复。

<!-- dedup-ref -->
**去重（按机制，不按症状词）**：prior-claim: `gap-instrument-decay-fan-in-step-trace-adjudications-expired`（2026-12-12，6 组）、prior-claim: `gap-instrument-decay-rate-stopped-four-groups-adjudications-expired`、prior-claim: `gap-instrument-decay-suite-incomplete-recovery-adjudications-expired` —— 三条全为 `done`。`done` 只证明那一次续期落了地，**不证明当前读数不暗**：本次在 HEAD `803223351` 重跑生产载体仍得 `decayedCount=7` 与逐条 expired detail ⇒ 按硬规则 5b 立新任务，旧 id 仅作追溯。OPEN 面 grep（`tasks/*.md` 中 `status ∈ {todo,ready,needs-human}` 且提及本载体或这些分组的任务）= **0**。合并候选：`node --experimental-strip-types plugin/scripts/task-granularity-advice.ts --touches plugin/scripts/instrument-decay-check.ts --touches plugin/test/instrument-decay-check.test.mjs --json` 的 `peers[] = []` ⇒ 无 Touches 重叠的 open 任务，**separate**（独立验收：本任务只复核这批裁定的日期/证据句，不改判定逻辑）。

**复核读数（本轮已实读，逐组）——判据统一：先跑 `conditionCmd`（conditional 组）或数触发（rare 组），再比"静默 vs 自身历史写入间隔"。**

1. **`suite-incomplete`（conditional-on-input）**：`conditionCmd = SUITE_INCOMPLETE_TRIGGER_CMD`，在仓库根 `sh -c` 执行 **exit 0** ⇒ 窗口内每条 incomplete 都走两条合法出口之一，缺席已解释。`count=172`、`lastWrite=2026-12-24T21:32:23.374Z`（本组仍在写，不是停写）。
2. **`suite-recovery-accepted`（conditional-on-input）**：`conditionCmd = RECOVERY_ACCEPTED_TRIGGER_CMD` → **exit 0**。`count=66`、`lastWrite=2026-11-10T03:18:09.877Z`。
3. **`suite-recovery-baseline-exempt`（conditional-on-input）**：`conditionCmd = RECOVERY_EXEMPT_TRIGGER_CMD` → **exit 0**。`count=26`、`lastWrite=2026-11-08T09:15:37.061Z`。
4. **`verification-round-record`（rare-by-design）**：写手 `worker-fan-in.ts:5317`（`recordDelegatedRound`，`force` 仅 `hungByWatchdog || spawnFailed`）原样在场。触发确实发生过且被照写：2026-12-14 有 6 条 `state:"red" reason:"watchdog-killed"`（13:51:37.860Z、13:51:39.851Z、14:14:44.456Z、14:15:20.108Z、14:27:35.253Z、14:50:38.751Z），本组末次写入 `2026-12-14T15:05:42.497Z` 紧随其后 15 分钟；此后 `.quay/verification-round.jsonl` 当前段（61 条，2026-12-24T20:54→2026-12-26T23:58）与 archive 段 2026-12-15..26 **watchdog-killed / spawn-failed 均为 0**。静默 296.9h < 本组自身历史最大写入间隔 1227.5h（n=16，中位 0.9h、p90 188.2h）⇒ **写手活、路径低频，rare-by-design 成立**（结论：不是腐烂，只需按新证据续期）。
5. **`suite-recovery-certified`（rare-by-design）**：写手 `worker-fan-in.ts:5684` 在场。`count=40`、`lastWrite=2026-11-10T03:18:09.876Z`、静默 1124.7h，**> 自身历史最大写入间隔 224.1h（n=40，中位 1.7h、p90 25.7h）的 5.0 倍** ⇒ 触发没有发生的时间已远超自身节奏。成因已换了一代：恢复梯最后一次进入是 `2026-12-13T17:03:51.318Z`（`suite-recovery` / `suite-recovery-blocked` 各 +1）；此后 `suite-incomplete` 7 条**全部** `terminal=0`，全部在 0–1ms 内被同 task 的 `suite-never-started` 短路（`worker-fan-in.ts:5510-5520`，`if (zeroTerminal || staticGate.red) { … return }`）⇒ 恢复梯结构上没有再被进入，下游终端自然写不出。梯子自身缺席由**未过期**的 `suite-recovery` / `suite-recovery-blocked` 裁定覆盖（`reviewAfter=2026-12-30`，`conditionCmd` exit 0）。⛔ 现有 reason 的证据句（"恢复阶梯仍发生 17 次…全部经另一终端分支收尾"）是 2026-12-12 读数，**今天是错的**（2026-12-13 之后梯子一次都没进），续期时必须换掉。
6. **`suite-recovery-new-regression`（rare-by-design）**：写手 `worker-fan-in.ts:5703` 在场。`count=8`、`lastWrite=2026-11-07T05:00:15.230Z`、静默 1195.0h，**> 自身历史最大写入间隔 234.3h（n=8，中位 20.6h、p90 85.6h）的 5.1 倍** ⇒ 同第 5 条，超自身节奏；上游解释同上（梯子未进入）。reason 里的 "又跑了 17 轮而没有再出现" 同样已过期。
7. **`suite-recovery-exhausted`（rare-by-design）**：写手 `worker-fan-in.ts:5561`（`steps.length === 0` 分支）在场；`count=1`、`lastWrite=2026-11-06T13:27:15.265Z`、静默 1210.5h，n=1 无间隔分布可算 ⇒ 只能用上游解释（梯子未进入，且 `certifiedRun === null` 的出口走的是 `suite-recovery-blocked`）。⛔ 不得把本组与 `suite-recovery-blocked` 的 "no declared rung produced a complete verdict" 混成一条：本组是**没有更低并发档**，那条是**跑完无判词**。

**结论（写清楚，避免下一轮再判一遍）**：7 组里 4 组的裁定**仍成立**（3 条 conditional 的 `conditionCmd` 今天 exit 0；`verification-round-record` 触发发生过且静默未超自身历史最大间隔）；3 条下游终端（`certified` / `new-regression` / `exhausted`）的触发静默**确已远超自身节奏**，但它们是被**上游梯子未进入**解释的（而梯子层面的裁定未过期），所以正确处置是**带着新因果链续期，并把两段已变假的 evidence 句改写成可现读的形式**——不是改 Shape B 逻辑、也不是加永久豁免。

## AC

- [ ] AC1（现状复现，机器面）主检出跑 `node --experimental-strip-types plugin/scripts/instrument-decay-check.ts --carrier fan-in-step-trace.jsonl --json`，断言：`decayedCount === 7`；`decayed[]` 的分组集合**恰为** {verification-round-record, suite-incomplete, suite-recovery-certified, suite-recovery-accepted, suite-recovery-new-regression, suite-recovery-baseline-exempt, suite-recovery-exhausted}；7 条 `detail` 全部匹配 `/adjudication expired at 2026-12-27T00:00:00.000Z/`；`adjudicatedCount === 4` 且 `adjudicated[]` 的 group 集合为 {baseline-red-exempt, suite-recovery, suite-recovery-blocked, suite-never-started}。贴出 `decayed[]` 全文（group/kind/count/lastWrite/detail）、`freshest`、`totalRecords`、`groupCount`。判据可假：任一条恢复写入、被续期或被判成 idle-window-explained，读数即改变；若期间确有变化，以实跑为准并在 Evidence 写明差异与原因。

- [ ] AC2（conditional-on-input 组：直接重跑各自条件）从 MANIFEST 取出 7 条过期分组中 `kind === "conditional-on-input"` 的每一条（立案实读为 `suite-incomplete` / `suite-recovery-accepted` / `suite-recovery-baseline-exempt` 三条），在仓库根逐条 `sh -c` 执行其 `conditionCmd` 并断言 **exit 0**。贴出每条命令（常量名 + 展开后的命令）与 exit 码。判据可假：任一条件今天 exit≠0 ⇒ 该组的"成因已消失"，本条对该组改按写手/触发修复收口，**不得续期**，并在 Evidence 点名是哪条子句不成立。

- [ ] AC3（rare-by-design 组：逐组复核触发是否发生 + 静默是否超出自身节奏，实读）
  ① **verification-round-record**：贴出 `.quay/verification-round.jsonl` 当前段与 archive 段 2026-12-14 之后每条 `state/reason` 含 watchdog-killed 或 spawn-failed 的记录（含时刻），并断言它们全部**早于或等于**本组末次写入 `2026-12-14T15:05:42.497Z`；再从生产载体算本组 n / 首条 / 末条 / 静默 / 中位 / p90 / 最大写入间隔，断言静默 < 最大间隔 ⇒ 裁定成立。
  ② **suite-recovery-certified**：断言 `2026-11-10T03:18:09.876Z` 之后 `step:"suite-recovery-certified"` 记录数 = 0；贴出该时刻之后每条 `suite-recovery` / `suite-recovery-blocked` 的时刻与 task，并贴出 `2026-12-13T17:03:51.318Z` 之后全部 `suite-incomplete` 记录，断言每条 `terminal === 0` 且 120s 内有同 task 的 `suite-never-started`（⇒ 梯子未被进入）。贴静默与自身最大间隔的对比（立案读数：1124.7h vs 224.1h）。
  ③ **suite-recovery-new-regression**：断言 `2026-11-07T05:00:15.230Z` 之后 `step:"suite-recovery-new-regression"` 记录数 = 0，并贴同一窗口的梯子进入记录与静默/最大间隔对比（立案读数：1195.0h vs 234.3h）。
  ④ **suite-recovery-exhausted**：贴出 `worker-fan-in.ts` 的 `if (steps.length === 0)` 分支现场（`:5545-5560`，含 `recovery exhausted at floor concurrency`）与 `certifiedRun === null` 的 `suite-recovery-blocked` 出口现场（`:5812` 邻近），断言末次写入之后没有"原轮并发 ≤ floor 的耗尽"记录；写明两者是不同分支。n=1 ⇒ 只做上游归因（梯子未进入），**不得**编造间隔分布。
  判据可假：任一条读数改变（窗口内出现一次未被记录的触发、或静默不再超自身节奏、或梯子重新被进入）⇒ 该组按写手/触发修复收口或改写归因，**不得照抄立案结论续期**。

- [ ] AC4（机制落点）只改 MANIFEST `adjudicated[]` 中当前 7 条过期分组的 `reviewAfter` 与 `reason`：新 `reviewAfter` 取**本次提交当天起 14–18 天**（沿既有先例），不早于提交日、不晚于提交日 + 30 天；`suite-recovery-certified` / `suite-recovery-new-regression` / `suite-recovery-exhausted` 三段的 `reason` 必须改写为**今天仍可现读**的因果链——点名"恢复梯自 `2026-12-13T17:03:51.318Z` 起未被进入（此后每条 incomplete 都 `terminal===0` 并被 `suite-never-started` 短路），该上游缺席由 `suite-recovery` / `suite-recovery-blocked` 的未过期裁定（`reviewAfter=2026-12-30`）覆盖"，**不得**保留"恢复阶梯仍发生 17 次"这类会随载体增长变假的冻结计数；`verification-round-record` / 3 条 conditional 的 `reason` 若其证据句已过期同样替换为可现读形式。**不改 Shape B 判定逻辑、不改任何 `conditionCmd`、不加永久豁免开关、不新增机制、不动未过期的 4 条裁定（含 `suite-never-started` 的 2027-01-02）**。贴 `git diff`。

- [ ] AC5（正负控制：读数不消失 + 过期仍然生效）
  ① 正控制：改动后按墙钟跑同一条 detector 命令，断言 `decayedCount === 0`（或至少 7 组不在 `decayed[]`），且这 7 组出现在 `adjudicated[]` 里并带**与 AC1 相同的 count / lastWrite**（⛔ 不得因"不算腐烂"从读数里消失，硬规则 3b）。贴 `--json` 相关字段。
  ② 负控制：`--now <新 reviewAfter + 1 天>` 重放同一份载体，断言这 7 组回到 `decayed[]` 且 detail 点名新的过期时刻——证明续期不是永久白名单。⚠️ 同一 `reviewAfter` 下可能还有其它分组一起过期，断言写成"7 组在其中"，不要写成"`decayed[]` 恰含 7 条"。贴两次 `--json` 的相关字段。

- [ ] AC6（回归）`bash scripts/test.sh --for-task gap-instrument-decay-fan-in-step-trace-adjudications-expired-20261227` 通过（必含 `plugin/test/instrument-decay-check.test.mjs`；其既有的"墙钟走过 reviewAfter ⇒ 回到 decayed[]"负控制用例必须仍绿）；贴 scoped 静态检查与命中文件的 tests/pass/fail 计数。

## DoD

- [ ] AC1–AC6 全绿；改动只在 `plugin/scripts/instrument-decay-check.ts`、`plugin/test/instrument-decay-check.test.mjs`（仅当需要补/改用例时）与本任务体（经 `task_write`）。
- [ ] **真实载体读数（不是 fixture 回显）**：AC5① 的 `decayedCount === 0` 由生产 `.quay/fan-in-step-trace.jsonl` 实跑产生，并贴出运行时刻、`freshest`、以及 7 组续期后的 count / lastWrite。
- [ ] 每组的复核读数（成因 + 今天取到的数）落在任务体内，不靠会话转述。

## Touches

- plugin/scripts/instrument-decay-check.ts
- plugin/test/instrument-decay-check.test.mjs
- tasks/gap-instrument-decay-fan-in-step-trace-adjudications-expired-20261227.md

## Dark Axis

- 该轴仍暗，理由：本任务只改 MANIFEST `adjudicated[]` 的 `reviewAfter` 与若干 `reason` 文本（必要时补测试夹具），不新增依赖、环或模块，无 L_D / L_G 读数可采。