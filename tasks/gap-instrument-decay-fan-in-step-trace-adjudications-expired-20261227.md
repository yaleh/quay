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

- [x] AC1（现状复现，机器面）主检出跑 `node --experimental-strip-types plugin/scripts/instrument-decay-check.ts --carrier fan-in-step-trace.jsonl --json`，断言：`decayedCount === 7`；`decayed[]` 的分组集合**恰为** {verification-round-record, suite-incomplete, suite-recovery-certified, suite-recovery-accepted, suite-recovery-new-regression, suite-recovery-baseline-exempt, suite-recovery-exhausted}；7 条 `detail` 全部匹配 `/adjudication expired at 2026-12-27T00:00:00.000Z/`；`adjudicatedCount === 4` 且 `adjudicated[]` 的 group 集合为 {baseline-red-exempt, suite-recovery, suite-recovery-blocked, suite-never-started}。贴出 `decayed[]` 全文（group/kind/count/lastWrite/detail）、`freshest`、`totalRecords`、`groupCount`。判据可假：任一条恢复写入、被续期或被判成 idle-window-explained，读数即改变；若期间确有变化，以实跑为准并在 Evidence 写明差异与原因。
  - **Evidence（2026-12-27 12:0x，主检出 `/data/home/yale/work/quay` HEAD `6c3251655`，分支 `author`）**：`{ok:false, evaluated:true, decayedCount:7, adjudicatedCount:4, idleWindowExplainedCount:0}`，`freshest=2026-12-27T00:12:11.468Z`、`totalRecords=48004`、`groupCount=36`。`decayed[]` 全文：
    ```
    verification-round-record        kind=rate-stopped  count=16   lastWrite=2026-12-14T15:05:42.497Z  detail="adjudication expired at 2026-12-27T00:00:00.000Z — re-review it (an adjudication is not a permanent exemption)"
    suite-incomplete                 kind=rate-stopped  count=172  lastWrite=2026-12-24T21:32:23.374Z  detail=<同上 >
    suite-recovery-certified         kind=rate-stopped  count=40   lastWrite=2026-11-10T03:18:09.876Z  detail=<同上>
    suite-recovery-accepted          kind=rate-stopped  count=66   lastWrite=2026-11-10T03:18:09.877Z  detail=<同上>
    suite-recovery-new-regression    kind=rate-stopped  count=8    lastWrite=2026-11-07T05:00:15.230Z  detail=<同上>
    suite-recovery-baseline-exempt   kind=rate-stopped  count=26   lastWrite=2026-11-08T09:15:37.061Z  detail=<同上>
    suite-recovery-exhausted         kind=rate-stopped  count=1    lastWrite=2026-11-06T13:27:15.265Z  detail=<同上>
    ```
    分组集合恰为 AC1 所列 7 组；`adjudicated[]` 的 group 集合 = {baseline-red-exempt, suite-recovery, suite-recovery-blocked, suite-never-started}（adjudicatedCount=4）。无期间变化，故无差异需要解释。HEAD 由立案时的 `803223351` 前进到 `6c3251655`（只多了本任务 todo→ready 的机械晋升），读数未变。

- [x] AC2（conditional-on-input 组：直接重跑各自条件）从 MANIFEST 取出 7 条过期分组中 `kind === "conditional-on-input"` 的每一条（立案实读为 `suite-incomplete` / `suite-recovery-accepted` / `suite-recovery-baseline-exempt` 三条），在仓库根逐条 `sh -c` 执行其 `conditionCmd` 并断言 **exit 0**。贴出每条命令（常量名 + 展开后的命令）与 exit 码。判据可假：任一条件今天 exit≠0 ⇒ 该组的"成因已消失"，本条对该组改按写手/触发修复收口，**不得续期**，并在 Evidence 点名是哪条子句不成立。
  - **Evidence（在仓库根 `/data/home/yale/work/quay`，经 `sh -c` 逐条执行，工作目录同根）**：
    - `suite-incomplete` → `SUITE_INCOMPLETE_TRIGGER_CMD` → **exit 0**
      ```
      node --no-warnings --experimental-strip-types -e 'const fs=require("fs");const R=[];for(const l of fs.readFileSync(".quay/fan-in-step-trace.jsonl","utf8").split("\n")){if(!l.trim())continue;let r;try{r=JSON.parse(l)}catch{continue}if(r.kind==="goal-merge")continue;R.push(r)}const inc=R.filter(r=>r.step==="suite-incomplete"&&r.ts);let last=null;for(const r of inc)if(!last||r.ts>last)last=r.ts;if(!last)process.exit(1);const base=Date.parse(last);const {readAllRecords}=require("/data/home/yale/work/quay-worktrees/gap-instrument-decay-fan-in-step-trace-adjudications-expired-20261227/plugin/scripts/carrier-retention.ts");const V=[];for(const l of readAllRecords(".quay/verification-round.jsonl").lines){let v;try{v=JSON.parse(l)}catch{continue}if(v&&typeof v.startedAt==="string"&&Number.isFinite(Date.parse(v.startedAt)))V.push(v)}if(V.length===0){console.error("window not covered: no readable round in the live segment or any archive segment");process.exit(1)}const endMs=v=>Date.parse(v.startedAt)+(Number.isFinite(v.durationMs)?v.durationMs:0);const earliest=Math.min(...V.map(v=>Date.parse(v.startedAt)));if(earliest>base){console.error("window not covered: earliest readable round "+new Date(earliest).toISOString()+" is after the last suite-incomplete write "+last+" (archive segment missing or unreadable)");process.exit(1)}const win=V.filter(v=>endMs(v)>base);if(win.length===0){console.error("no round ran after the last suite-incomplete write — a stopped ledger and a rotted writer read the same");process.exit(1)}const first=new Map();for(const v of V){if(!v.runId)continue;const p=first.get(v.runId);if(!p||v.startedAt<p.startedAt)first.set(v.runId,v)}const trig=v=>{const n=typeof v.notEvaluated==="string"?v.notEvaluated:"";return n.indexOf("incomplete ")===0||n.indexOf("oom-killed ")===0};let bad=0;for(const v of win){if(first.get(v.runId)!==v)continue;if(!trig(v))continue;const e=endMs(v);if(!inc.some(r=>r.task===v.taskId&&Math.abs(Date.parse(r.ts)-e)<120000)){bad++;console.error("unrecorded window original round: task="+String(v.taskId)+" startedAt="+v.startedAt+" end="+new Date(e).toISOString()+" notEvaluated="+String(v.notEvaluated))}}process.exit(bad===0?0:1)'
      ```
      （`require(...)` 的绝对路径是本次复核所用 worktree 的只读 helper `carrier-retention.ts`；主检出的检测器运行时解析自己的 plugin 根。账本路径 `.quay/verification-round.jsonl` 相对仓库根。）
    - `suite-recovery-accepted` → `RECOVERY_ACCEPTED_TRIGGER_CMD` → **exit 0**
      ```
      node -e 'const fs=require("fs");const R=[];for(const l of fs.readFileSync(".quay/fan-in-step-trace.jsonl","utf8").split("\n")){if(!l.trim())continue;let r;try{r=JSON.parse(l)}catch{continue}if(r.kind==="goal-merge")continue;R.push(r)}const pre=R.filter(r=>r.ts&&(r.step==="suite-recovery-certified"||r.step==="suite-recovery-baseline-exempt"));if(pre.length===0)process.exit(1);const acc=R.filter(r=>r.step==="suite-recovery-accepted"&&r.ts);let bad=0;for(const p of pre)if(!acc.some(a=>a.task===p.task&&a.ts>=p.ts))bad++;process.exit(bad===0?0:1)'
      ```
    - `suite-recovery-baseline-exempt` → `RECOVERY_EXEMPT_TRIGGER_CMD` → **exit 0**
      ```
      node -e 'const fs=require("fs");const R=[];for(const l of fs.readFileSync(".quay/fan-in-step-trace.jsonl","utf8").split("\n")){if(!l.trim())continue;let r;try{r=JSON.parse(l)}catch{continue}if(r.kind==="goal-merge")continue;R.push(r)}const acc=R.filter(r=>r.step==="suite-recovery-accepted"&&r.ts);if(acc.length===0)process.exit(1);let bad=0;for(const a of acc){let prev=null;for(const r of R)if(r.step==="suite-incomplete"&&r.task===a.task&&r.ts&&r.ts<a.ts&&(!prev||r.ts>prev))prev=r.ts;if(prev===null){bad++;continue}if(!R.some(r=>r.task===a.task&&r.ts&&r.ts>=prev&&r.ts<=a.ts&&(r.step==="suite-recovery-certified"||r.step==="suite-recovery-baseline-exempt")))bad++}process.exit(bad===0?0:1)'
      ```
    三条全部 exit 0 ⇒ 没有任何一组的成因今天消失，三条均按新证据续期。

- [x] AC3（rare-by-design 组：逐组复核触发是否发生 + 静默是否超出自身节奏，实读）
  ① **verification-round-record**：贴出 `.quay/verification-round.jsonl` 当前段与 archive 段 2026-12-14 之后每条 `state/reason` 含 watchdog-killed 或 spawn-failed 的记录（含时刻），并断言它们全部**早于或等于**本组末次写入 `2026-12-14T15:05:42.497Z`；再从生产载体算本组 n / 首条 / 末条 / 静默 / 中位 / p90 / 最大写入间隔，断言静默 < 最大间隔 ⇒ 裁定成立。
  ② **suite-recovery-certified**：断言 `2026-11-10T03:18:09.876Z` 之后 `step:"suite-recovery-certified"` 记录数 = 0；贴出该时刻之后每条 `suite-recovery` / `suite-recovery-blocked` 的时刻与 task，并贴出 `2026-12-13T17:03:51.318Z` 之后全部 `suite-incomplete` 记录，断言每条 `terminal === 0` 且 120s 内有同 task 的 `suite-never-started`（⇒ 梯子未被进入）。贴静默与自身最大间隔的对比（立案读数：1124.7h vs 224.1h）。
  ③ **suite-recovery-new-regression**：断言 `2026-11-07T05:00:15.230Z` 之后 `step:"suite-recovery-new-regression"` 记录数 = 0，并贴同一窗口的梯子进入记录与静默/最大间隔对比（立案读数：1195.0h vs 234.3h）。
  ④ **suite-recovery-exhausted**：贴出 `worker-fan-in.ts` 的 `if (steps.length === 0)` 分支现场（`:5545-5560`，含 `recovery exhausted at floor concurrency`）与 `certifiedRun === null` 的 `suite-recovery-blocked` 出口现场（`:5812` 邻近），断言末次写入之后没有"原轮并发 ≤ floor 的耗尽"记录；写明两者是不同分支。n=1 ⇒ 只做上游归因（梯子未进入），**不得**编造间隔分布。
  判据可假：任一条读数改变（窗口内出现一次未被记录的触发、或静默不再超自身节奏、或梯子重新被进入）⇒ 该组按写手/触发修复收口或改写归因，**不得照抄立案结论续期**。
  - **Evidence ①（verification-round-record）**：账本经 `readAllRecords('.quay/verification-round.jsonl')` 读 live ∪ 21 个 archive 段（`verification-round.2026-12-07*.gz` … `2026-12-26.gz`，共 4251 条），2026-12-14T00:00Z 之后 `state/reason` 含 watchdog-killed 或 spawn-failed 的记录**恰 6 条**，全部早于或等于本组末次写入 `2026-12-14T15:05:42.497Z`：
    ```
    2026-12-14T13:51:37.860Z task=gap-routine-semantic-dedup-scan-fmtnum-sentinel-formatter-pair      state=red reason=watchdog-killed
    2026-12-14T13:51:39.851Z task=gap-routine-semantic-dedup-scan-parse-stale-ms-duplicated-goal-dashboard state=red reason=watchdog-killed
    2026-12-14T14:14:44.456Z task=gap-routine-semantic-dedup-scan-parse-stale-ms-duplicated-goal-dashboard state=red reason=watchdog-killed
    2026-12-14T14:15:20.108Z task=gap-static-gate-tests-not-run-machine-line                        state=red reason=watchdog-killed
    2026-12-14T14:27:35.253Z task=gap-routine-semantic-dedup-scan-fmtnum-sentinel-formatter-pair      state=red reason=watchdog-killed
    2026-12-14T14:50:38.751Z task=gap-static-gate-tests-not-run-machine-line                        state=red reason=watchdog-killed
    ```
    末次写入之后的触发记录 = **0**；2026-12-15 → 2026-12-27 窗口内 watchdog-killed / spawn-failed = **0**。载体读数（同一 freshest `2026-12-27T00:12:11.468Z`）：**n=16、首条 2026-09-17T06:45:53.775Z、末条 2026-12-14T15:05:42.497Z、静默 297.1h、15 个写入间隔中位 0.87h / p90 188.22h / 最大 1227.49h（5 个 >24h）**；**静默 297.1h < 最大间隔 1227.49h ⇒ 裁定成立**（写手活、路径低频）。
  - **Evidence ②（suite-recovery-certified）**：`2026-11-10T03:18:09.876Z` 之后 `step="suite-recovery-certified"` 记录数 = **0**。同窗口梯子进入记录 `suite-recovery`/`suite-recovery-blocked` 共 **58 条**（first `2026-12-04T02:11:10.847Z`、last `2026-12-13T17:03:51.318Z`），逐条：
    ```
    2026-12-04T02:11:10.847Z suite-recovery gap-agy-cli-quay-mcp-stage1
    2026-12-04T02:11:10.850Z suite-recovery-blocked gap-agy-cli-quay-mcp-stage1
    2026-12-04T17:22:14.112Z suite-recovery gap-ac315-exception-ceiling-unguarded-against-exception-file-growth
    2026-12-04T17:22:14.112Z suite-recovery-blocked gap-ac315-exception-ceiling-unguarded-against-exception-file-growth
    2026-12-04T18:53:43.435Z suite-recovery gap-routine-semantic-dedup-scan-parse-args-default-accept
    2026-12-04T18:53:43.436Z suite-recovery-blocked gap-routine-semantic-dedup-scan-parse-args-default-accept
    2026-12-06T15:33:59.866Z suite-recovery gap-build-boundary-in-resident-docs
    2026-12-06T15:33:59.866Z suite-recovery-blocked gap-build-boundary-in-resident-docs
    2026-12-06T17:27:40.026Z suite-recovery gap-build-boundary-in-resident-docs
    2026-12-06T17:27:40.026Z suite-recovery-blocked gap-build-boundary-in-resident-docs
    2026-12-06T18:05:28.250Z suite-recovery gap-ac188-criterion-exec-paths-dead-and-carriers-frozen
    2026-12-06T18:05:28.250Z suite-recovery-blocked gap-ac188-criterion-exec-paths-dead-and-carriers-frozen
    2026-12-06T20:46:51.370Z suite-recovery gap-routine-architecture-analysis-god-module-driver-runtime-5262-lines
    2026-12-06T20:46:51.370Z suite-recovery-blocked gap-routine-architecture-analysis-god-module-driver-runtime-5262-lines
    2026-12-06T20:49:50.428Z suite-recovery gap-suite-evidence-report
    2026-12-06T20:49:50.428Z suite-recovery-blocked gap-suite-evidence-report
    2026-12-09T13:57:15.758Z suite-recovery gap-portable-skill-runtime-closure
    2026-12-09T13:57:15.758Z suite-recovery-blocked gap-portable-skill-runtime-closure
    2026-12-10T06:21:22.349Z suite-recovery gap-skill-cli-fallback-hardcodes-author-repo-layout
    2026-12-10T06:21:22.349Z suite-recovery-blocked gap-skill-cli-fallback-hardcodes-author-repo-layout
    2026-12-10T06:40:59.684Z suite-recovery gap-start-drivers-installed-layout-cli-unresolvable
    2026-12-10T06:40:59.684Z suite-recovery-blocked gap-start-drivers-installed-layout-cli-unresolvable
    2026-12-11T00:40:38.500Z suite-recovery gap-selector-fastpath-deterministic-replay
    2026-12-11T00:40:38.500Z suite-recovery-blocked gap-selector-fastpath-deterministic-replay
    2026-12-11T09:31:35.617Z suite-recovery gap-goal918-carrier-retreat-prod-shaped-gate
    2026-12-11T09:31:35.617Z suite-recovery-blocked gap-goal918-carrier-retreat-prod-shaped-gate
    2026-12-11T09:36:46.162Z suite-recovery gap-resource-gate-test-surface-env-hermeticity
    2026-12-11T09:36:46.163Z suite-recovery-blocked gap-resource-gate-test-surface-env-hermeticity
    2026-12-11T09:41:05.262Z suite-recovery gap-resource-gate-test-surface-env-hermeticity
    2026-12-11T09:41:05.262Z suite-recovery-blocked gap-resource-gate-test-surface-env-hermeticity
    2026-12-11T09:44:44.023Z suite-recovery gap-goal918-carrier-retreat-prod-shaped-gate
    2026-12-11T09:44:44.024Z suite-recovery-blocked gap-goal918-carrier-retreat-prod-shaped-gate
    2026-12-11T09:50:53.356Z suite-recovery gap-develop-baseline-fix-20261211t0851z
    2026-12-11T09:50:53.356Z suite-recovery-blocked gap-develop-baseline-fix-20261211t0851z
    2026-12-12T15:58:24.930Z suite-recovery gap-ready-pool-starvation-readings
    2026-12-12T15:58:24.930Z suite-recovery-blocked gap-ready-pool-starvation-readings
    2026-12-13T14:10:56.552Z suite-recovery gap-routine-architecture-analysis-dup-canonical-json-five-implementations-three-se
    2026-12-13T14:10:56.552Z suite-recovery-blocked gap-routine-architecture-analysis-dup-canonical-json-five-implementations-three-se
    2026-12-13T14:13:05.262Z suite-recovery gap-routine-architecture-analysis-dup-canonical-json-five-implementations-three-se
    2026-12-13T14:13:05.263Z suite-recovery-blocked gap-routine-architecture-analysis-dup-canonical-json-five-implementations-three-se
    2026-12-13T16:33:45.850Z suite-recovery gap-task-create-dedup-preflight
    2026-12-13T16:33:45.851Z suite-recovery-blocked gap-task-create-dedup-preflight
    2026-12-13T16:37:16.142Z suite-recovery gap-registry-bare-filename-scan-check-delta-tier-change
    2026-12-13T16:37:16.142Z suite-recovery-blocked gap-registry-bare-filename-scan-check-delta-tier-change
    2026-12-13T16:40:54.196Z suite-recovery gap-anchor-self-refresh-defer-while-inflight
    2026-12-13T16:40:54.196Z suite-recovery-blocked gap-anchor-self-refresh-defer-while-inflight
    2026-12-13T16:44:00.504Z suite-recovery gap-registry-bare-filename-scan-check-delta-tier-change
    2026-12-13T16:44:00.504Z suite-recovery-blocked gap-registry-bare-filename-scan-check-delta-tier-change
    2026-12-13T16:47:25.676Z suite-recovery gap-anchor-self-refresh-defer-while-inflight
    2026-12-13T16:47:25.676Z suite-recovery-blocked gap-anchor-self-refresh-defer-while-inflight
    2026-12-13T16:50:21.517Z suite-recovery gap-task-create-dedup-preflight
    2026-12-13T16:50:21.517Z suite-recovery-blocked gap-task-create-dedup-preflight
    2026-12-13T16:54:01.574Z suite-recovery gap-unchecked-item-multiline-annotation
    2026-12-13T16:54:01.574Z suite-recovery-blocked gap-unchecked-item-multiline-annotation
    2026-12-13T16:56:53.277Z suite-recovery gap-os-anchor-install-hardcoded-launcher-model
    2026-12-13T16:56:53.278Z suite-recovery-blocked gap-os-anchor-install-hardcoded-launcher-model
    2026-12-13T17:03:51.318Z suite-recovery gap-orphan-already-landed-third-state-and-outcome-timestamps
    2026-12-13T17:03:51.318Z suite-recovery-blocked gap-orphan-already-landed-third-state-and-outcome-timestamps
    ```
    `2026-12-13T17:03:51.318Z` 之后 `suite-incomplete` 共 **7 条**，全部 `terminal === 0` 且 120s 内有同 task 的 `suite-never-started`（⇒ 梯子未被进入）：
    ```
    2026-12-14T06:13:06.595Z task=gap-worker-premerge-dead-set-check                       terminal=0  never-started +1ms
    2026-12-14T09:33:50.739Z task=gap-fanin-suite-two-slot-canary                           terminal=0  never-started +0ms
    2026-12-16T19:32:44.690Z task=gap-meta-report-refresh-routine                           terminal=0  never-started +0ms
    2026-12-20T19:45:41.314Z task=gap-ac1024-role-carrier-criterion-address-binding         terminal=0  never-started +0ms
    2026-12-20T22:57:12.109Z task=gap-claim-owner-generation-fencing                         terminal=0  never-started +0ms
    2026-12-21T18:48:15.922Z task=gap-goal920-production-model-latest-carrier                terminal=0  never-started +0ms
    2026-12-24T21:32:23.374Z task=gap-goal-ac-timeout-calibration-derived-from-measured-cost terminal=0  never-started +0ms
    ```
    静默/自身节奏：**n=40、首条 2026-10-20T08:11:10.427Z、末条 2026-11-10T03:18:09.876Z、静默 1124.9h、39 个间隔中位 1.66h / p90 25.73h / 最大 224.14h（5 个 >24h）** ⇒ **静默 1124.9h > 最大间隔 224.14h 的 5.0 倍**，且上游缺席已被未过期裁定覆盖 ⇒ 裁定成立。
  - **Evidence ③（suite-recovery-new-regression）**：`2026-11-07T05:00:15.230Z` 之后 `step="suite-recovery-new-regression"` 记录数 = **0**。同一窗口的梯子进入记录 n=**61**（first `2026-11-08T09:18:11.292Z`、last `2026-12-13T17:03:51.318Z`）= 上面 ② 的 58 条 + 更早 3 条：
    ```
    2026-11-08T09:18:11.292Z suite-recovery         gap-routine-semantic-dedup-scan-hand-rolled-directory-walkers
    2026-11-08T09:18:11.292Z suite-recovery-blocked gap-routine-semantic-dedup-scan-hand-rolled-directory-walkers
    2026-11-08T10:03:46.367Z suite-recovery-blocked gap-routine-semantic-dedup-scan-hand-rolled-directory-walkers
    ```
    静默/自身节奏：**n=8、首条 2026-10-22T01:41:45.734Z、末条 2026-11-07T05:00:15.230Z、静默 1195.2h、7 个间隔中位 20.62h / p90 85.60h / 最大 234.26h（3 个 >24h）** ⇒ **静默 1195.2h > 最大间隔 234.26h 的 5.1 倍**，上游归因同 ② ⇒ 裁定成立。
  - **Evidence ④（suite-recovery-exhausted）**：`worker-fan-in.ts:5551` `if (steps.length === 0) {`，写 `traceSuiteEvent("suite-recovery-exhausted", …)` 于 `:5561`；判词含 `` `recovery exhausted at floor concurrency ${suiteRecoveryFloor()} …` ``。另一条分支在 `:5749` `if (certifiedRun === null) {`、写 `"suite-recovery-blocked"` 于 `:5782`，判词逐字 `no declared rung produced a complete verdict`。本组末次写入 `2026-11-06T13:27:15.265Z` 之后，载体里 reason 含 `recovery exhausted at floor concurrency` 的记录共 **12 条，全部是 `suite-recovery-blocked`**（`steps=[16]` 非空、`originalConcurrency ∈ {18,22,23,24}` > 16）⇒ 都属于「跑完无判词」那条，**没有一条**是「原轮并发 ≤ floor」的本组触发（本组窗口内写入 = 0）。本组 n=1 ⇒ 不编造间隔分布；只做上游归因（梯子自 `2026-12-13T17:03:51.318Z` 起未进入，见 ②）⇒ 裁定成立。

- [x] AC4（机制落点）只改 MANIFEST `adjudicated[]` 中当前 7 条过期分组的 `reviewAfter` 与 `reason`：新 `reviewAfter` 取**本次提交当天起 14–18 天**（沿既有先例），不早于提交日、不晚于提交日 + 30 天；`suite-recovery-certified` / `suite-recovery-new-regression` / `suite-recovery-exhausted` 三段的 `reason` 必须改写为**今天仍可现读**的因果链——点名"恢复梯自 `2026-12-13T17:03:51.318Z` 起未被进入（此后每条 incomplete 都 `terminal===0` 并被 `suite-never-started` 短路），该上游缺席由 `suite-recovery` / `suite-recovery-blocked` 的未过期裁定（`reviewAfter=2026-12-30`）覆盖"，**不得**保留"恢复阶梯仍发生 17 次"这类会随载体增长变假的冻结计数；`verification-round-record` / 3 条 conditional 的 `reason` 若其证据句已过期同样替换为可现读形式。**不改 Shape B 判定逻辑、不改任何 `conditionCmd`、不加永久豁免开关、不新增机制、不动未过期的 4 条裁定（含 `suite-never-started` 的 2027-01-02）**。贴 `git diff`。
  - **Evidence**：提交 `91c7fb6c3`（分支 `task/gap-instrument-decay-fan-in-step-trace-adjudications-expired-20261227`）：
    ```
    $ git show --stat --oneline 91c7fb6c3
    91c7fb6c3 instrument-decay: re-review 7 expired fan-in-step-trace adjudications (2026-12-27)
     plugin/scripts/instrument-decay-check.ts | 133 ++++++++++++++++--------------
     1 file changed, 74 insertions(+), 59 deletions(-)
    ```
    7 条 `reviewAfter`（提交日 2026-12-27 + 15 天，均在 14–18 天窗口内）：
    ```
    verification-round-record        2026-12-27 → 2027-01-11T00:00:00.000Z
    suite-incomplete                 2026-12-27 → 2027-01-11T00:00:00.000Z
    suite-recovery-certified         2026-12-27 → 2027-01-11T00:00:00.000Z
    suite-recovery-accepted          2026-12-27 → 2027-01-11T00:00:00.000Z
    suite-recovery-new-regression    2026-12-27 → 2027-01-11T00:00:00.000Z
    suite-recovery-baseline-exempt   2026-12-27 → 2027-01-11T00:00:00.000Z
    suite-recovery-exhausted         2026-12-27 → 2027-01-11T00:00:00.000Z
    ```
    - `suite-recovery-certified` / `suite-recovery-new-regression` / `suite-recovery-exhausted` 三段 reason 已改写为上面 AC3 的现读因果链，点名写手行号（`:5684` / `:5703` / `:5551+:5561`）与闸门 `:5506 `zeroTerminal` / :5507 `staticGate.red``，并显式标注「恢复梯自 2026-12-13T17:03:51.318Z 起未被进入…上游缺席由 suite-recovery / suite-recovery-blocked 的未过期裁定（reviewAfter=2026-12-30）覆盖」；旧文中「恢复阶梯仍发生 17 次」「末次之后又跑了 17 轮」已删除，并以 ⛔ 注明其为 2026-12-12 冻结计数、已为假。
    - `verification-round-record` / 3 条 conditional 的 reason 中过期证据句已替换为带「截至 2026-12-27T00:12Z」锚点的现读形式；写手行号刷新为 `:5341`（verification-round-record）、`:5476`（suite-incomplete）、`:5812`（suite-recovery-accepted）、`:5724`（suite-recovery-baseline-exempt）。
    - **未改**：Shape B 判定逻辑、任一 `conditionCmd` 常量、kind、无新增机制/永久豁免开关；未过期裁定（`suite-skip` 2026-12-29、`suite-recovery` / `suite-recovery-blocked` 2026-12-30、`suite-rerun-green` / `rerun` 2027-01-01、`baseline-red-exempt` / `suite-never-started` 2027-01-02、`baseline-red` / `develop-red-set` 2027-01-04、`catch-up-develop` 2027-01-08）全部原样。

- [x] AC5（正负控制：读数不消失 + 过期仍然生效）
  ① 正控制：改动后按墙钟跑同一条 detector 命令，断言 `decayedCount === 0`（或至少 7 组不在 `decayed[]`），且这 7 组出现在 `adjudicated[]` 里并带**与 AC1 相同的 count / lastWrite**（⛔ 不得因"不算腐烂"从读数里消失，硬规则 3b）。贴 `--json` 相关字段。
  ② 负控制：`--now <新 reviewAfter + 1 天>` 重放同一份载体，断言这 7 组回到 `decayed[]` 且 detail 点名新的过期时刻——证明续期不是永久白名单。⚠️ 同一 `reviewAfter` 下可能还有其它分组一起过期，断言写成"7 组在其中"，不要写成"`decayed[]` 恰含 7 条"。贴两次 `--json` 的相关字段。
  - **Evidence ①（正控制，墙钟在 2026-12-27，生产载体 `.quay/fan-in-step-trace.jsonl`）**：`{ok:true, evaluated:true, decayedCount:0, adjudicatedCount:11, idleWindowExplainedCount:0}`，`freshest=2026-12-27T00:12:11.468Z`、`totalRecords=48004`。7 组全在 `adjudicated[]`，count / lastWrite 与 AC1 逐字相同：
    ```
    verification-round-record        state=rare-by-design      count=16   lastWrite=2026-12-14T15:05:42.497Z  reviewAfter=2027-01-11T00:00:00.000Z
    suite-incomplete                 state=explained-absent    count=172  lastWrite=2026-12-24T21:32:23.374Z  reviewAfter=2027-01-11T00:00:00.000Z
    suite-recovery-certified         state=rare-by-design      count=40   lastWrite=2026-11-10T03:18:09.876Z  reviewAfter=2027-01-11T00:00:00.000Z
    suite-recovery-accepted          state=explained-absent    count=66   lastWrite=2026-11-10T03:18:09.877Z  reviewAfter=2027-01-11T00:00:00.000Z
    suite-recovery-new-regression    state=rare-by-design      count=8    lastWrite=2026-11-07T05:00:15.230Z  reviewAfter=2027-01-11T00:00:00.000Z
    suite-recovery-baseline-exempt   state=explained-absent    count=26   lastWrite=2026-11-08T09:15:37.061Z  reviewAfter=2027-01-11T00:00:00.000Z
    suite-recovery-exhausted         state=rare-by-design      count=1    lastWrite=2026-11-06T13:27:15.265Z  reviewAfter=2027-01-11T00:00:00.000Z
    ```
  - **Evidence ②（负控制，`--now 2027-01-12T00:00:00.000Z` 重放同一载体）**：`{ok:false, evaluated:true, decayedCount:11, adjudicatedCount:0}`，exit 1。7 组全部回到 `decayed[]`，`kind=rate-stopped`，detail 均点名新过期时刻：
    ```
    adjudication expired at 2027-01-11T00:00:00.000Z — re-review it (an adjudication is not a permanent exemption)
    ```
    `decayed[]` 全组（11 条）= 本任务 7 组 + 同一 `--now` 下一起到期的 {baseline-red-exempt, suite-recovery, suite-recovery-blocked, suite-never-started} ⇒ **7 组在其中**（不是「恰含 7 条」）⇒ 续期不是永久白名单。

- [x] AC6（回归）`bash scripts/test.sh --for-task gap-instrument-decay-fan-in-step-trace-adjudications-expired-20261227` 通过（必含 `plugin/test/instrument-decay-check.test.mjs`；其既有的"墙钟走过 reviewAfter ⇒ 回到 decayed[]"负控制用例必须仍绿）；贴 scoped 静态检查与命中文件的 tests/pass/fail 计数。
  - **Evidence**：在 worktree `/data/home/yale/work/quay-worktrees/gap-instrument-decay-fan-in-step-trace-adjudications-expired-20261227`（已 `git merge develop` = Already up to date）先跑真实 build 步骤 `node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs && bash plugin/scripts/sync-vendor.sh --sync-dist`（exit 0；新 worktree 缺 `packages/*/dist` 时 test.sh 以 `PREBUILT_DIST_MISSING` exit 3，构建后才可测），再跑：
    - `bash scripts/test.sh --for-task gap-instrument-decay-fan-in-step-trace-adjudications-expired-20261227` → **exit 0**（无 `--allow-thin` 也通过）
    - `bash scripts/test.sh --for-task gap-instrument-decay-fan-in-step-trace-adjudications-expired-20261227 --allow-thin`（driver fan-in 的同一条 scoped 门）→ **exit 0**
    - 命中文件 `plugin/test/instrument-decay-check.test.mjs`：**tests 105 / pass 105 / fail 0 / cancelled 0 / skipped 0**（其中 `CLI 负控制 — 不给 --now：墙钟走过 reviewAfter ⇒ 裁定回到 decayed[]、exit 1` 仍绿）
    - scoped 静态检查代表性 PASS：`early-import-graph-check` PASS（valueSccs=0/typeSccs=0/reverseEdges=0）、`superseded-capability-check` PASS（5 superseded）、`mirror-pair-drift-check` PASS、`registry-path-literal-check` PASS、`registry-bare-filename-scan --check-delta` PASS（delta base=develop@6c3251655 changed=2）、`serve-binding-literal-check` PASS、`test-file-snapshot`/`sh-census`/`host-parity` 均 PASS；`it0-split-or-commit-check --changed` 为 NOT-EVALUATED（delta 无既有 task file，属第三态，不计 PASS 也不计 FAIL）。
  - 另：`node --no-warnings --experimental-strip-types plugin/scripts/anti-drift-touches-check.ts --task <id> --worktree <WT> --merge-target develop` → `ANTI-DRIFT OK: … 1 actual file(s), all within declared Touches`；`registry-bare-filename-scan.ts --check --root <WT>` → `PASS … none in dead set (after=15)`。

## DoD

- [x] AC1–AC6 全绿；改动只在 `plugin/scripts/instrument-decay-check.ts`、`plugin/test/instrument-decay-check.test.mjs`（仅当需要补/改用例时）与本任务体（经 `task_write`）。
  - Evidence：唯一代码改动 = `plugin/scripts/instrument-decay-check.ts`（提交 `91c7fb6c3`，+74/−59）；`plugin/test/instrument-decay-check.test.mjs` **未修改**（既有 105 用例在续期后仍全绿，无需补/改）；本任务体经 `task_write` 更新。
- [x] **真实载体读数（不是 fixture 回显）**：AC5① 的 `decayedCount === 0` 由生产 `.quay/fan-in-step-trace.jsonl` 实跑产生，并贴出运行时刻、`freshest`、以及 7 组续期后的 count / lastWrite。
  - Evidence：运行时刻 2026-12-27（墙钟），`freshest=2026-12-27T00:12:11.468Z`、`totalRecords=48004`、`groupCount=36`；7 组 count/lastWrite 见 AC5① 表（16 / 172 / 40 / 66 / 8 / 26 / 1 与其各自 lastWrite）。
- [x] 每组的复核读数（成因 + 今天取到的数）落在任务体内，不靠会话转述。
  - Evidence：AC3①②③④ 逐组落数（触发记录、梯子进入 n/首末、静默 vs 自身最大间隔、两条 exhausted 分支的区分），AC2 落 3 条 `conditionCmd` 展开命令与 exit 码。

## Touches

- plugin/scripts/instrument-decay-check.ts
- plugin/test/instrument-decay-check.test.mjs
- tasks/gap-instrument-decay-fan-in-step-trace-adjudications-expired-20261227.md

## Dark Axis

- 该轴仍暗，理由：本任务只改 MANIFEST `adjudicated[]` 的 `reviewAfter` 与若干 `reason` 文本（必要时补测试夹具），不新增依赖、环或模块，无 L_D / L_G 读数可采。