---
id: gap-instrument-decay-rate-stopped-baseline-red-exempt-expired-and-suite-never-started-unregistered
title: "instrument-decay: fan-in-step-trace 的 rate-stopped 复发 —
  baseline-red-exempt 裁定于 2026-11-22 过期且证据句漂移，同载体的新写手组 suite-never-started
  至今没有任何裁定"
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

**Finding（2026-12-15 实读，主检出 `/data/home/yale/work/quay`，分支 `author`，HEAD `f4a977c5e`）。**
`node --experimental-strip-types plugin/scripts/instrument-decay-check.ts --carrier fan-in-step-trace.jsonl --json`：

```
ok:false evaluated:true decayedCount:2 adjudicatedCount:9 idleWindowExplainedCount:0 healthyCount:4 uncoveredCount:2
fan-in-step-trace.jsonl evaluated:true totalRecords=36901 freshest=2026-12-15T11:05:38.361Z groupCount=36
decayed[0] = {group:"baseline-red-exempt", kind:"rate-stopped", count:127,
              lastWrite:"2026-12-13T22:46:48.320Z",
              detail:"adjudication expired at 2026-11-22T00:00:00.000Z — re-review it (an adjudication is not a permanent exemption)"}
decayed[1] = {group:"suite-never-started", kind:"rate-stopped", count:2,
              lastWrite:"2026-12-14T09:33:50.739Z", detail:null}
```

两组都在**同一个活载体**上（载体今天仍在写：`ff` 末条 2026-12-15T11:05:38.361Z），所以这是 Shape B 的速率归零，不是载体级静默（`idleWindowExplainedCount=0`）。两组的病**不是同一个**，必须分开修：

### ① baseline-red-exempt — 裁定过期 + 证据句已漂移（「裁定不是永久豁免」）

- `MANIFEST[0].adjudicated[]` 里它的 `reviewAfter` 仍是 `2026-11-22T00:00:00.000Z`（判定时刻已过 23 天），检测器按设计把它打回 `decayed[]`。**过期本身不证明写手腐烂**（同族先例 `gap-instrument-decay-suite-skip-adjudication-expired`，done），但它要求重新复核。
- 复核读数（本任务立案时实取）：

  | 读的量 | 当前值 |
  |---|---|
  | `conditionCmd`（MANIFEST 原文，`sh -c` 执行） | **exit 0**（声明的触发条件仍成立） |
  | 窗口 = 末次本组写入之后 | 14 条 A/B：`hard-red` 7 / `not-evaluated` 7，**`exempt` 0 条** |
  | 窗口内 `baselineFiles` 取值 | 7 条为数字 `0`，7 条缺字段（`null`）——不是「读不懂就放行」 |
  | 写手路径（HEAD） | `plugin/scripts/worker-fan-in.ts:5786` `traceSuiteEvent("baseline-red-exempt", …)`（裁定 reason 里写的 `:3482-3487` 已漂移） |
  | 节奏 | 全历史 127 条（2026-10-13T00:53:58.455Z → 2026-12-13T22:46:48.320Z），最近 30 天 37 条；126 个间隔中位 0.50h / p90 12.55h / 最大 782.36h，其中 8 个 >24h |
  | 判定时刻静默 | 37.22h（截至 2026-12-15T12:00Z） |

  ⇒ **缺席有解释**（窗口内一次 `exempt` 都没有发生：`exempt ⇔ task 红集 ⊆ baseline 红集`，而窗口里 7 条 A/B 全是 `added>0` 的 hard-red），写手也在。**腐烂的是裁定记录本身**：日期过期，且 reason 里冻结的「全历史 79 条（…→ 2026-10-27T04:58:55Z）、间隔中位数 0.58h」已是假读数（现为 127 条、末条 2026-12-13T22:46:48.320Z）。冻结计数随载体增长变成假证据，是 `catch-up-develop` 裁定已经修过一次的形态。

### ② suite-never-started — 不是写手腐烂，是**这条新写手组从未被登记过裁定**

**结论（按「rare-by-design 只在写手消失或触发远未发生时立案，否则只报告裁定」这一判据，本组取后者：rare-BY-DESIGN，不是 writer rot）。** 但它的「裁定」根本不存在——`MANIFEST[0].adjudicated[]` 现有 21 条里没有它（`grep -c 'group: "suite-never-started"' plugin/scripts/instrument-decay-check.ts` = 0），所以 Shape B 只能给出 `detail:null` 的裸 `rate-stopped`，常驻检测器**每一轮都会重报同一个假阳性**。这里要修的是登记缺失，不是写手。

- 写手路径在 HEAD 上活着：`plugin/scripts/worker-fan-in.ts:5428-5448`——`const zeroTerminal = incompleteMarker.terminal === 0; if (zeroTerminal || staticGate.red) { … traceSuiteEvent("suite-never-started", …); return failSuite(…) }`。它由 `gap-suite-incomplete-zero-terminal-not-recovery`（done，`58baaf537`）在 2026-12-14 引入，设计上就是**确定性成因 incomplete 的终端分支**（写一条后直接返回，不进恢复梯）⇒ 只在例外路径可达。
- 全历史 2 条，都在 2026-12-14，且与各自的 `suite-incomplete` 落在 0–1ms 内：

  ```
  2026-12-14T06:13:06.596Z  gap-worker-premerge-dead-set-check  terminal=0 staticCheck=true（kernel-sibling-resolution-check exit 1）
  2026-12-14T09:33:50.739Z  gap-fanin-suite-two-slot-canary   terminal=0 planned=1160
  ```

- 触发没有「消失」，只是它的**父输入类**暂时没再发生：末次 `suite-never-started` 之后载体里 `suite-incomplete` **0 条**（末条 incomplete 就是 2026-12-14T09:33:50.739Z 本身）。父类自身节奏：167 条，间隔中位 0.66h / p90 18.00h / 最大 574.98h（12/166 >24h）⇒ 26.44h 的静默远未超出自身节奏，写手也未消失 ⇒ **不按写手腐烂立案**。
- 因此本组的正确状态是 `rare-by-design`（与 `suite-recovery-certified` / `suite-recovery-new-regression` / `suite-recovery-exhausted` 同形），但必须有 `reviewAfter`（不是永久白名单），理由里要写死可再取假的读数（写手行号、触发形态、父类节奏）。

### 合并判断

`task-granularity-advice.ts --touches plugin/scripts/instrument-decay-check.ts --touches plugin/test/instrument-decay-check.test.mjs --json` ⇒ `peers: []`（无打开任务 Touches 重叠）⇒ **separate**：本任务只改 `MANIFEST[0].adjudicated[]` 里这两条声明与对应测试，不改 Shape B 判定逻辑、不改 `worker-fan-in.ts` 的任何写手路径、不加永久豁免开关。

<!-- dedup-ref --> prior-claim: `gap-instrument-decay-baseline-red-exempt-unadjudicated`（done）与 `gap-instrument-decay-baseline-red-exempt-condition-stale-proxy`（done）——这两条建立了/修正了本组裁定，但按硬规则 5b 在当前 HEAD 复核：`MANIFEST` 仍带 `reviewAfter=2026-11-22`、检测器仍把它列在 `decayed[]`，且 reason 的 79 条/0.58h 证据句已为假 ⇒ done ≠ absent，本次是同一机制的**下一次过期实例**。prior-claim: `gap-instrument-decay-fan-in-step-trace-adjudications-expired`（done；2026-12-12 只续期了当时触发的 6 组，明确未含 baseline-red-exempt，因为当时它未越过 24h 阈值）与 `gap-instrument-decay-suite-skip-adjudication-expired`（done；同族模板）。prior-claim: `gap-instrument-decay-recovery-ladder-condition-blind-to-never-started`（done，2026-12-15）——它续期了 `suite-recovery` / `suite-recovery-blocked` 并把 `suite-never-started` 当作分流写手引用，却**没有给这个新组登记任何裁定**（硬规则 5b 的兄弟遗漏，读 writer 路径时必然看得见它）。prior-claim: `gap-instrument-decay-suite-recovery-groups-unadjudicated`（done；为未登记组补裁定的先例）。造成本组写入形态的兄弟变更：`gap-suite-incomplete-zero-terminal-not-recovery`（done，`58baaf537`）。建立这批裁定体系的机制：`gap-fan-in-step-trace-rate-stopped-adjudication`、`gap-instrument-decay-explained-absence-declarations`（均 done）。

## 执行轮读数（2026-12-16T13:10Z，生产载体 `.quay/fan-in-step-trace.jsonl`）

> 全部读数由**生产载体**实跑产生（⛔ 不是 fixture 回显）；fixture 只用于 AC6 的正负臂。
> 主检出 `/data/home/yale/work/quay`，`author` HEAD `cfe566848`。载体仍在写：`freshest=2026-12-16T13:08:51.821Z`、`totalRecords=38098`。

### AC1 — 改动前（`node --experimental-strip-types plugin/scripts/instrument-decay-check.ts --carrier fan-in-step-trace.jsonl --json`）

```
ok:false evaluated:true decayedCount:2 adjudicatedCount:10 idleWindowExplainedCount:0 healthyCount:0 uncoveredCount:0
decayed:[
 {"group":"baseline-red-exempt","kind":"rate-stopped","count":127,"lastWrite":"2026-12-13T22:46:48.320Z",
  "detail":"adjudication expired at 2026-11-22T00:00:00.000Z — re-review it (an adjudication is not a permanent exemption)"},
 {"group":"suite-never-started","kind":"rate-stopped","count":2,"lastWrite":"2026-12-14T09:33:50.739Z","detail":null}
]
```

立案时记 `totalRecords=36901` / `freshest=2026-12-15T11:05:38.361Z` / `adjudicatedCount=9`——载体此后继续增长（本任务自己的 `suite-incomplete` 裁定与一条 A/B 期间落地），故本任务只钉**形态**（组集合 / kind / detail 语义），不钉计数。

### AC2 — baseline-red-exempt 机制复核（条件 / 写手 / 节奏）

| 读的量 | 实读值（2026-12-16T13:10Z） |
|---|---|
| ① `conditionCmd` 原文经 `sh -c` 执行 | **exit 0**（声明的触发条件仍成立 ⇒ 止损臂未触发，可续期） |
| ② 窗口（末次本组写入 2026-12-13T22:46:48.320Z 之后）A/B 总数 | **23** |
| ② 窗口内 `verdict` 计数 | `hard-red` **16** / `not-evaluated` **7** |
| ② 窗口内 `exempt` 数（必须为 0） | **0** ✓ |
| ② 窗口内 `baselineFiles` 取值集合 | `{0: 12, 1: 2, 2: 2, 缺字段: 7}` ⇒ 16 条可读（条件只要求可读，⛔ 不检查取值） |
| ③ `grep -n 'traceSuiteEvent("baseline-red-exempt"' plugin/scripts/worker-fan-in.ts` | **:5828**（HEAD 实读）；其上游 `:5826` `await runBaselineEquivalence(...)`、`:5827` `if (… verdict.kind === "exempt")`；判据 `compareFailureSignatures` 在 **:1759** |
| ④ 全历史条数 / 首条 / 末次 | **127** 条；2026-10-13T00:53:58.455Z → **2026-12-13T22:46:48.320Z** |
| ④ 最近 30 天条数 | **37**（断言 ≥20 ✓） |
| ④ 126 个写入间隔 | 中位 **0.55h** / p90 **13.68h** / 最大 **782.36h**；>24h 的 **8** 个 |

⇒ **缺席有解释**：窗口内一次 `exempt` 都没有发生（`exempt ⇔ task 红集 ⊆ baseline 红集`，而窗口里 16 条 hard-red 全是 `added>0`、7 条 not-evaluated 根本没判），写手在 HEAD 上活着（:5828）、节奏也在（末次 2026-12-13、最近 30 天 37 条）。**腐烂的是裁定记录本身**：日期过期，且 reason 里冻结的「全历史 79 条 / 间隔中位数 0.58h」已随载体增长变成假读数。

### AC4 — suite-never-started 复核（写手 / 触发形态 / 父类节奏）

写手在 HEAD 上活着，且是**确定性成因短路的终端分支**：

```
plugin/scripts/worker-fan-in.ts:5470   const zeroTerminal = incompleteMarker.terminal === 0;
plugin/scripts/worker-fan-in.ts:5471   if (zeroTerminal || staticGate.red) {
plugin/scripts/worker-fan-in.ts:5484     traceSuiteEvent("suite-never-started", { … });
plugin/scripts/worker-fan-in.ts:5497     return failSuite(`${causeReason} — ${next}`, sr.exitCode);
```

全历史 **2** 条（都在 2026-12-14），每条都与同 task 的 `suite-incomplete` 落在 0–1ms 内：

| ts | task | terminal | planned | staticCheck | 与同 task `suite-incomplete` 的间隔 |
|---|---|---|---|---|---|
| 2026-12-14T06:13:06.596Z | gap-worker-premerge-dead-set-check | 0 | 718 | true（failed checker `kernel-sibling-resolution-check` exit=1） | **+1ms** |
| 2026-12-14T09:33:50.739Z | gap-fanin-suite-two-slot-canary | 0 | 1160 | （不带该字段） | **+0ms** |

父输入类 `suite-incomplete`：**自本组末次写入（2026-12-14T09:33:50.739Z）之后 0 条**；它自身的节奏（截至同一时刻，**n=167** 条记录 / 166 个间隔）= 中位 **0.66h** / p90 **18.72h** / 最大 **574.98h**，其中 **12** 个间隔 >24h。判定时刻的静默 = **51.60h**，远小于其历史最大间隔 574.98h，且 >24h 的间隔历史上出现 12 次 ⇒ **未超出自身节奏**，写手也未消失。

⇒ **结论：rare-by-design，不是 writer rot**——写手路径在场，触发在 51.60h 前实际发生过两次，只是它的父输入类暂时没再发生。⛔ 因此**不登记 `conditionCmd`**：该组当前窗口内父输入为 0 条，条件臂按「空转真值不是测量」必然 exit 1，不能用作 explained-absent。

### AC5 — 正 / 负控制（同一份生产载体，改动后）

**① 正（墙钟）** `ok:true`、`decayedCount=0`、`adjudicatedCount=12`；两组读数与 AC1 逐字相同（**已裁定 ≠ 从读数消失**）：

```
baseline-red-exempt  => kind=conditional-on-input state=explained-absent count=127 lastWrite=2026-12-13T22:46:48.320Z condition.exitCode=0
suite-never-started  => kind=rare-by-design        state=rare-by-design        count=2   lastWrite=2026-12-14T09:33:50.739Z condition=null
```

**② 负（`--now 2027-01-03T00:00:00.000Z` = 新 `reviewAfter` + 1 天）** 两组双双回到 `decayed[]`，`detail` 点名**新**的过期时刻 ⇒ 登记不是永久白名单：

```
{"group":"baseline-red-exempt","kind":"rate-stopped","count":127,"lastWrite":"2026-12-13T22:46:48.320Z",
 "detail":"adjudication expired at 2027-01-02T00:00:00.000Z — re-review it (an adjudication is not a permanent exemption)"}
{"group":"suite-never-started","kind":"rate-stopped","count":2,"lastWrite":"2026-12-14T09:33:50.739Z",
 "detail":"adjudication expired at 2027-01-02T00:00:00.000Z — re-review it (an adjudication is not a permanent exemption)"}
```
同一次重放的 `adjudicatedCount` 由 12 降到 **1**（其余 10 条也同时越过各自 reviewAfter，属预期）。

## AC

- [x] AC1（现状复现，机器面，**改动前**）主检出执行 `node --experimental-strip-types plugin/scripts/instrument-decay-check.ts --carrier fan-in-step-trace.jsonl --json`，断言：`decayedCount === 2`；`decayed[].group` 集合恰为 `{"baseline-red-exempt","suite-never-started"}`；两组 `kind` 均为 `"rate-stopped"`；`baseline-red-exempt` 的 `detail` 匹配 `/adjudication expired at 2026-11-22T00:00:00\.000Z/`；`suite-never-started` 的 `detail === null`（**没有裁定**，不是裁定被推翻）。贴 `decayed[]` 全文与 `freshest` / `totalRecords`。判据可假：续期或登记任一做出后，这两条读数即改变。**实读（2026-12-16T13:10Z，`author` HEAD `cfe566848`）**：见「执行轮读数 § AC1」——`decayedCount=2`、集合与两条 `kind` 逐字相符、两条 `detail` 分别为过期句与 `null`；`totalRecords=38098`、`freshest=2026-12-16T13:08:51.821Z`。
- [x] AC2（baseline-red-exempt 机制复核：条件 / 写手 / 节奏，三者缺一不得续期）① 从 `MANIFEST[0].adjudicated[]` 取出该组 `conditionCmd` 原文 `sh -c` 执行，断言 **exit 0**；② 打印窗口（末次本组写入之后）内 A/B 的判词普查：总数、`verdict` 计数、`exempt` 数（必须为 0）、`baselineFiles` 取值集合；③ `grep -n 'traceSuiteEvent("baseline-red-exempt"' plugin/scripts/worker-fan-in.ts` 必须命中且在 HEAD 上（贴行号）；④ 统计全历史条数、最近 30 天条数、末次写入时刻、间隔中位/p90/最大与 >24h 的间隔数。断言末次写入晚于 2026-12-01 且最近 30 天 ≥20 条。**止损**：① 若 exit ≠ 0，改按写手腐烂收口，⛔ 不得续期。**实读（2026-12-16T13:10Z）**：① exit **0**（止损臂未触发）；② 窗口 A/B **23** 条，`hard-red` 16 / `not-evaluated` 7、`exempt` **0**，`baselineFiles` = `{0:12, 1:2, 2:2, 缺字段:7}`；③ 命中 `worker-fan-in.ts:5828`（HEAD），`compareFailureSignatures` :1759；④ 全历史 127 条、最近 30 天 **37** 条、末次 **2026-12-13T22:46:48.320Z**（晚于 2026-12-01 ✓）、126 间隔中位 0.55h / p90 13.68h / 最大 782.36h（8 个 >24h）。详见「执行轮读数 § AC2」。
- [x] AC3（baseline-red-exempt 裁定改写）只改 `MANIFEST[0].adjudicated[]` 中该条：`reviewAfter` 置为**落地当天 + 14–18 天**（不早于落地日、不晚于落地日 + 30 天）；`reason` 重写为可再取假的读数——写手在 HEAD 的**真实行号**、节奏统计（带「截至 <时刻>」的时间戳），并**原样保留**判据表述 `exempt ⇔ task 红集 ⊆ baseline 红集`（`⊆` 字符必须还在，现有测试 `bre.reason.includes("⊆")` 依赖它）以及「主路径 `baseline-red-exempt` 与恢复阶梯 `suite-recovery-baseline-exempt` 都是同一 A/B 的合法收尾，⛔ 不得把后者读成主路径腐烂」的近名陷阱说明；⛔ 不得再写会随载体增长漂移的冻结计数（需要计数写成「截至某时刻的读数」）。`kind` 与 `conditionCmd` 原样不动。贴 `git diff`。判据可假：`grep -c '全历史 79 条'` 与 `grep -c '0.58h'` 在新 reason 上均为 0。**已改**（提交 `93d736454`）：`reviewAfter` 2026-11-22 → **2027-01-02T00:00:00.000Z**（落地日 2026-12-16 + 17 天）；`reason` 用真实行号 `worker-fan-in.ts:5828` / `:5826-5827` / `compareFailureSignatures :1759`，节奏数字全部带「截至 2026-12-16T13:10Z」；`⊆` 判据句与近名陷阱说明原样保留；`kind` / `conditionCmd` 未动（`git diff` 只显示 `+` 行上的 reason/reviewAfter）。判据实读：新 reason 上 `全历史 79 条` = 0 次、`0.58h` = 0 次；新用例 `baseline-red-exempt — 生产声明续期…` 逐条断言这些形态。
- [x] AC4（suite-never-started 登记 rare-by-design 裁定，**不碰写手**）在 `MANIFEST[0].adjudicated[]` 新增一条 `{group:"suite-never-started", kind:"rare-by-design", reason, reviewAfter}`，`reviewAfter` 取落地当天 + 14–18 天。`reason` 必须同时写明：① 写手在 `plugin/scripts/worker-fan-in.ts:5428-5448` 的 `zeroTerminal || staticGate.red ⇒ suite-never-started ⇒ return failSuite(...)`（确定性成因 incomplete 的终端分支，结构上进不了恢复梯）；② 全历史 2 条及其 `terminal=0` / `staticCheck:true` 形态，与各自 `suite-incomplete` 的 0–1ms 相邻；③ 父输入类 `suite-incomplete` 自末次本组写入后 **0 条**，且其自身节奏（n / 中位 / p90 / 最大间隔，带时间戳）远未耗尽；④ **结论句：rare-by-design，不是 writer rot**（写手路径在场、触发在 26.44h 前实际发生过两次）。⛔ 不改 `worker-fan-in.ts`、⛔ 不加 conditionCmd（该组当前窗口内输入为 0，条件臂按「空转真值不是测量」必然 exit 1，不能用作 explained-absent）。贴 `git diff`。**已登记**：`kind:"rare-by-design"`、`reviewAfter:"2027-01-02T00:00:00.000Z"`、**无 `conditionCmd`**。reason 四项齐全：① 真实行号 `:5470` / `:5471` / `:5484` / `:5497`（并注明立案时记的 `:5428-5448` 已漂移）；② 两条全历史记录逐字（含 `terminal=0` / `planned` / `staticCheck=true` 与 +1ms / +0ms 相邻）；③ 父类窗口内 0 条 + n=167 的中位 0.66h / p90 18.72h / 最大 574.98h（带「截至」时刻）；④ 结论句「rare-by-design，不是 writer rot」。⛔ `worker-fan-in.ts` 未改（改动面只有本文件两条声明与测试）。
- [x] AC5（正 / 负控制，生产载体）① 正：改动后按墙钟跑 AC1 命令，断言 `decayedCount === 0`，两组均出现在 `adjudicated[]`，且 `count` / `lastWrite` 与 AC1 **逐字相同**（硬规则 3b：已裁定 ≠ 从读数消失；`baseline-red-exempt` 的 `condition.exitCode` 必须为 0，`state:"explained-absent"`；`suite-never-started` 的 `kind` 为 `rare-by-design`，`count:2` / `lastWrite` 照出）。② 负：`--now <新 reviewAfter + 1 天>` 重放同一份载体，断言两组回到 `decayed[]`、detail 点名**新**的过期时刻、`adjudicatedCount` 相应减少——证明登记不是永久白名单。贴两次 `--json` 的相关字段。**实读**：① `ok:true` / `decayedCount=0` / `adjudicatedCount=12`，两组 `count`(127,2) 与 `lastWrite`(2026-12-13T22:46:48.320Z, 2026-12-14T09:33:50.739Z) 与 AC1 逐字相同，`baseline-red-exempt` 的 `condition.exitCode=0` / `state=explained-absent`，`suite-never-started` 的 `kind=rare-by-design`；② `--now 2027-01-03T00:00:00.000Z` ⇒ 两组回到 `decayed[]` 且 detail 点名的正是**新**时刻 `2027-01-02T00:00:00.000Z`，`adjudicatedCount` 12 → 1。两次读数逐字见「执行轮读数 § AC5」。
- [x] AC6（回归测试）在 `plugin/test/instrument-decay-check.test.mjs` 新增：① 生产 MANIFEST 声明断言——`suite-never-started` 的 kind / reviewAfter（未来且有限）/ reason 含写手行号与触发形态；`baseline-red-exempt` 的新 reviewAfter 晚于旧的 `2026-11-22T00:00:00.000Z`；② 夹具正臂——载体里带一条早于 `freshest − staleSeconds` 的 `suite-never-started` 记录时，它进 `adjudicated[]`（`count` / `lastWrite` 照出）而不进 `decayed[]`；③ 负臂——用 `manifestSpecWithGroupOverride("suite-never-started", { reviewAfter: PAST })` 让它回到 `decayed[]` 且 detail 点名过期。④ 断言没有任何用例的绿依赖「生产里恰有一条 reviewAfter 已过期」（现有墙钟控制已是自给自足形态，⛔ 不得回退成读生产日期）。执行 `node --test --test-reporter=tap plugin/test/instrument-decay-check.test.mjs`，贴 `# tests` / `# pass` / `# fail`（fail 必须为 0）。**实读**：`# tests 97` / `# pass 97` / `# fail 0`（基线 91 + 新增 6）。新增用例即 ①②③④ 四条正/负臂 + 「无历史不裁定」+「baseline-red-exempt 续期且不冻结计数」；④ 由 `没有任何用例的绿依赖「生产里恰有一条 reviewAfter 已过期」` 承担：先断言 `MANIFEST[0].adjudicated[]` 在夹具判定时刻 `NOW_MS` 下**没有任何一条**已过期（⇒ 不存在可被依赖的“恰好过期”），再用**自己造的** `PAST` 覆盖臂行使过期行为。
- [x] AC7（回归 / scoped 门）`bash scripts/test.sh --for-task gap-instrument-decay-rate-stopped-baseline-red-exempt-expired-and-suite-never-started-unregistered`（先按脚本头注释处理 prebuilt `dist` 前置：缺产物时以 `PREBUILT_DIST_MISSING` 失败，须在 worktree 内产出后再跑正式一轮）退出 0；贴 scoped 静态检查结果（含 `anti-drift-touches-check --merge-target develop` 的 OK）与该次 `plugin/test/instrument-decay-check.test.mjs` 的 tests/pass/fail 计数。**实读**：首轮 `PREBUILT_DIST_MISSING`（exit 3）⇒ 在 worktree 内 `build-dist.mjs` ×2 + `sync-vendor.sh --sync-dist`，重跑 **exit 0**；该轮 scoped 静态检查含 `registry-bare-filename-scan` PASS、`mirror-pair-drift-check` PASS、`superseded-capability` PASS、`EARLY_GATE early-import-graph-check verdict=pass`；`anti-drift-touches-check --task … --worktree … --merge-target develop` ⇒ `ANTI-DRIFT OK … 2 actual file(s), all within declared Touches`；同轮 `instrument-decay-check.test.mjs` tests 97 / pass 97 / fail 0。

## DoD

- [x] AC1–AC7 全绿。
- [x] **真实载体读数（不是 fixture 回显）**：AC1 / AC2 / AC5 的读数由**生产** `.quay/fan-in-step-trace.jsonl` 实跑产生（2026-12-16T13:10Z，`freshest=2026-12-16T13:08:51.821Z`，`totalRecords=38098`；`baseline-red-exempt` `count=127` / `lastWrite=2026-12-13T22:46:48.320Z`，`suite-never-started` `count=2` / `lastWrite=2026-12-14T09:33:50.739Z`）；fixture 只用于 AC6 的正负臂。
- [ ] 落地后主检出的同一条 detector 命令给出 `ok:true` / `decayedCount:0`，且 `baseline-red-exempt` 与 `suite-never-started` 仍各自带 `count` / `lastWrite` 出现在 `adjudicated[]`（⛔ 不是从读数里消失）。（待外部）
- [x] `--now <新 reviewAfter + 1 天>` 能把两组双双打回 `decayed[]` 并点名新日期 ⇒ 两条登记都可过期、都不是白名单。（实读：`--now 2027-01-03T00:00:00.000Z`，detail 点名 `2027-01-02T00:00:00.000Z`。）
- [x] 落点只在 `plugin/scripts/instrument-decay-check.ts`（`MANIFEST[0].adjudicated[]` 的两条声明）、`plugin/test/instrument-decay-check.test.mjs`、`tasks/gap-instrument-decay-rate-stopped-baseline-red-exempt-expired-and-suite-never-started-unregistered.md`。⛔ 不改 Shape B 判定逻辑、⛔ 不改 `worker-fan-in.ts` 的写手路径、⛔ 不加永久豁免开关、⛔ 不动其它 21 条裁定。
- [x] 两组的复核读数（conditionCmd exit 码、窗口 A/B 普查、两条 suite-never-started 的 ts/terminal/staticCheck、写手真实行号、父类节奏统计）落在任务体内，不靠会话转述。

## Dark Axis

- 该轴仍暗,理由:本任务只改常驻检测器 MANIFEST[0].adjudicated[] 里两条声明的日期与理由并补测试用例，不新增模块、不新增跨包依赖边、不改 Shape B 判定逻辑，L_D/L_G 没有可比的数值读数（不因「不是我的」而略去）。

## Touches

- plugin/scripts/instrument-decay-check.ts
- plugin/test/instrument-decay-check.test.mjs
- tasks/gap-instrument-decay-rate-stopped-baseline-red-exempt-expired-and-suite-never-started-unregistered.md

## Needs-Human

**执行 2026-12-15T11:36:55.070Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：unsatisfiableUnannotatedAc=[落地后主检出的同一条 detector 命令给出 `ok:true` / `decayedCount:0`，且 `baseline-red-exempt` 与 `suite-never-started` 仍各自带 `count` / `lastWrite` 出现在 `adjudicated[]`（⛔ 不是从读数里消失）。]（连续 3 轮被结构上不可派的拦截挡住 ⇒ 作者/人改写；⛔ 不派 fix worker）
- **2026-12-16T13:22Z 解除（CAS `--expect-status needs-human` → `ready`）**：命中的该项已按 gate 约定在行末标注`（待外部）`，因此不再被 `unsatisfiableUnannotatedAc` 拦截、任务回到可派发池；该标注只表示「证据在当前执行面之外」，**不构成 done 证据**。