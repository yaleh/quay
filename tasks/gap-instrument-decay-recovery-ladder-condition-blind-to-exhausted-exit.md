---
id: gap-instrument-decay-recovery-ladder-condition-blind-to-exhausted-exit
title: "instrument-decay: RECOVERY_LADDER_CONDITION_CMD 未建模恢复梯的第三条结论出口（原轮并发 ≤ 地板
  ⇒ suite-recovery-exhausted）⇒ suite-recovery / suite-recovery-blocked 再次被误报
  rate-stopped"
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

**现状读数（2026-12-28 现读，主检出 `/data/home/yale/work/quay`，HEAD `43b35d249`，分支 `author`）。**
`node --experimental-strip-types plugin/scripts/instrument-decay-check.ts --root . --carrier fan-in-step-trace.jsonl --json --no-block` 实跑：

```
ok:false  evaluated:true  decayedCount:2  adjudicatedCount:6  idleWindowExplainedCount:0
fan-in-step-trace.jsonl  totalRecords=50029  freshest=2026-12-28T12:58:24.934Z  groupCount=36
decayed[]:
  suite-recovery          kind=rate-stopped  count=173  lastWrite=2026-12-13T17:03:51.318Z
  suite-recovery-blocked  kind=rate-stopped  count=97   lastWrite=2026-12-13T17:03:51.318Z
  detail（两条相同）: condition command did not hold (exit 1) — the declared cause is gone; the absence is unexplained
```

两组在 `adjudicated[]` 里的 `reviewAfter` 都是 `2026-12-30T00:00:00.000Z`（**未过期**）⇒ 它们进 `decayed[]` 的唯一原因不是裁定到期，而是 `RECOVERY_LADDER_CONDITION_CMD` 在生产载体上 exit 1（本轮已直接执行该常量：`exit=1`）。

**机制根因：条件命令未建模恢复梯的第三条「结论出口」。** 写手**没有腐烂**，证据在下面。
`worker-fan-in.ts` 的恢复梯分支（2026-12-28 HEAD 实读）共有五条出口：

- `:5506-5520` `if (zeroTerminal || staticGate.red) { traceSuiteEvent("suite-never-started", …); return }`（确定性成因短路，不进梯子）
- `:5545-5561` `if (steps.length === 0) { traceSuiteEvent("suite-recovery-exhausted", …); return }` —— **原轮并发已 ≤ 地板 ⇒ 梯子上没有更低档**，直接写「耗尽」并返回
- `:5615/:5628/:5644/:5663` `suite-recovery`（真的降了一档）
- `:5782` `suite-recovery-blocked`（跑完所有档、无判词）
- `:5812` `suite-recovery-accepted`（某档给出完整判词）

条件命令（`instrument-decay-check.ts:188-214`）只建模了两条出口：(a) 同 task 之后的 `suite-recovery-accepted` / `suite-recovery-baseline-exempt`；(b) 其后 120s 内同 task 的 `suite-never-started`。**第三条出口 `suite-recovery-exhausted`（`:5561`）不在模型里**，而它是一条结论性终端，并且**位于 `suite-recovery-blocked` 之前**：`steps.length === 0` 时结构上永远写不到 `:5782`。该记录类型本身是已知的（MANIFEST 里另有一条 `rare-by-design` 裁定覆盖它），缺的是它作为**上游 incomplete 的出口**这一角色。

今天命中的正是它：

```
2026-12-28T11:34:38.152Z  suite-incomplete          task=PEC-008  planned=730 terminal=725 missing=5 oomKill=0（无 staticCheck）
2026-12-28T11:34:38.163Z  suite-recovery-exhausted  task=PEC-008  originalConcurrency=8  ladder=[64,48,32,16]
  reason="recovery exhausted at floor concurrency 16 — the round's own concurrency (8) leaves no lower declared rung"
```

⇒ 这是一条**合法进梯**的真 incomplete（`terminal>0`、`missing>0`、静态门不红），梯子也确实在 11ms 后给出了结论，只是结论走第三条出口。窗口（`2026-12-13T17:03:51.318Z` 之后）内其余 `suite-incomplete` 全部满足出口 (b)（0–1ms 内被同 task 的 `suite-never-started` 分流），只有这一条 `bad++` ⇒ exit 1。

**这不是写手腐烂，也不是「静默超节奏」**：两组写手路径 `:5615…` / `:5782` 在 HEAD 上原样在场；自 `2026-12-13T17:03:51.318Z` 起静默 **355.9h**（14.83 天），仍**短于** MANIFEST 记录的本组历史最大写入间隔 **616.9h / 616.1h**（比值 0.58）⇒ 按本仓裁定惯例，缺席仍在本组自身节奏之内；成因是「需要降档的轮次只发生过 1 次、而那一次没有更低档可降」。

**发生次数（硬规则 12b：查历史，不等下一轮）**：`suite-recovery-exhausted` 在载体全历史共 **2 条**，两次都收尾了一条**真 incomplete**（`terminal > 0`、非静默短路）——
- `2026-11-06T13:27:15.265Z`：`task=gap-worktree-quay-snapshot-copies-multi-gb-ledgers`，同 task 的 `suite-incomplete`（`terminal=641`）在 **11ms 前**落盘，`originalConcurrency=16` = 地板；
- `2026-12-28T11:34:38.163Z`：本次这条（`PEC-008`，`originalConcurrency=8`，`ladder=[64,48,32,16]`）。
⇒ 这个出口至少从 2026-11-06 起就在生产上反复收尾真 incomplete，条件命令从未建模过它；本次不是新写手路径，而是一条**长期未建模的结论出口**第二次出现在窗口里。（⛔ 不声称 2026-11-06 那次当时也把裁定打回 `decayed[]`——那要读当时的 MANIFEST 与窗口起点，本轮未测。）

**这是 5b 的同族第二实例，不是新问题类别**：`gap-instrument-decay-recovery-ladder-condition-blind-to-never-started`（done）补的是出口 (b)；本条的出口 (c) 是同一原则在同一条件命令里的兄弟实例——上一次只补了当时看到的那一条。并且 `gap-instrument-decay-fan-in-step-trace-adjudications-expired-20261227`（done）的 AC3④ 明写「断言末次写入之后没有『原轮并发 ≤ floor 的耗尽』记录」，**该断言已被今天这条生产记录推翻**（其 AC5① 的 `decayedCount === 0` 亦已不成立）：done ≠ absent。

<!-- dedup-ref --> prior-claim: `gap-instrument-decay-recovery-ladder-condition-blind-to-never-started`（done；同一条件命令、同一对分组、同一 `detail`，但修的是出口 (b) `suite-never-started`；本条是出口 (c)，机制不同 ⇒ not a duplicate）。同族于：`gap-instrument-decay-fan-in-step-trace-adjudications-expired-20261227`（done；其 AC3④/AC5① 已被今天的载体推翻）、`gap-instrument-decay-suite-incomplete-recovery-adjudications-expired`（done；三组裁定初次续期）、`gap-fan-in-step-trace-rate-stopped-adjudication`（done；这批裁定的最初落地）。合并判断 = **separate**：`task-granularity-advice.ts --touches plugin/scripts/instrument-decay-check.ts --touches plugin/test/instrument-decay-check.test.mjs --json` 的 `peers=[]`、`mentions=[]`（2026-12-28 实跑，无 open 任务 Touches 重叠）；且本条要新增一个出口谓词并配正/负臂测试，独立验收。⛔ 不把本条写成「把条件放松到恒真」：出口 (c) 只接受**同 task、其后落盘**的结论性终端，`inc.length === 0` 仍 exit 1。

## AC

- [ ] AC1（现状复现，机器面，**改动前**）主检出执行 `node --experimental-strip-types plugin/scripts/instrument-decay-check.ts --root . --carrier fan-in-step-trace.jsonl --json --no-block`，断言 `decayedCount === 2`、`decayed[].group` 集合恰为 `{suite-recovery, suite-recovery-blocked}`、两条 `detail` 均匹配 `/condition command did not hold \(exit 1\)/`、两条对应 `adjudicated[].reviewAfter` 均为 `2026-12-30T00:00:00.000Z`（证明不是过期所致）；贴出 `decayed[]` 全文与 `freshest` / `totalRecords` / `groupCount`。判据可假：任一条件 exit 0 或某组已续期/过期，读数即改变。
- [ ] AC2（机制证明，一条 node 命令）断言窗口（`2026-12-13T17:03:51.318Z` 之后）内每一条 `suite-incomplete` 都属于三类之一：① 其后同 task 的 `suite-recovery-accepted`/`suite-recovery-baseline-exempt`；② 其后 120s 内同 task 的 `suite-never-started`；③ 其后同 task 的 `suite-recovery-exhausted`。并断言**恰好一条** incomplete 属于 ③，其 `terminal > 0`、`missing > 0`、无 `staticCheck`，且对应 exhausted 记录的 `originalConcurrency` 在 `ladder` 中**没有更低档**（立案时刻：`PEC-008`，`originalConcurrency=8`、`ladder=[64,48,32,16]`）；同时贴出 `grep -n 'steps.length === 0' plugin/scripts/worker-fan-in.ts` 与 `:5545-5561` 的现场。判据可假：若某条 incomplete 之后**没有任何**同 task 的结论性终端（accepted / baseline-exempt / blocked / exhausted / unsupported）⇒ 写手真的腐烂，本条改按写手修复收口，**不得**改条件命令。
- [ ] AC3（修条件命令，须非空转）改 `RECOVERY_LADDER_CONDITION_CMD`，使窗口内每一条 `suite-incomplete` 必须满足三者之一：(a) 其后同 task 的 `suite-recovery-accepted` / `suite-recovery-baseline-exempt`；(b) 其后 120s 内同 task 的 `suite-never-started`；(c) 其后同 task 的任一结论性梯子终端 `suite-recovery-blocked` / `suite-recovery-exhausted` / `suite-recovery-unsupported`。任一不满足 ⇒ exit 1；**且窗口内 `suite-incomplete` 数为 0 仍 exit 1**（硬规则 3b：无触发输入不是条件成立）。贴新命令全文 + 在**生产载体**上直接执行的 exit 码（须为 0）。
- [ ] AC4（负控制 ×3，均须 exit 1；只改临时副本，⛔ 不动生产载体）① 追加一条合成 `suite-incomplete`（`terminal: 5`、`missing: 3`、无 `staticCheck`）且不给任何终端 ⇒ exit 1；② 删掉 `PEC-008` 那条 `suite-recovery-exhausted`（保留其 incomplete）⇒ exit 1；③ 删掉 9 条里任意一条同 task 的 `suite-never-started`（保留其 `terminal:0` 的 incomplete）⇒ exit 1。贴三次的临时载体路径、命令与 exit 码。
- [ ] AC5（重写两条 reason，去掉会漂移的冻结读数）把 `MANIFEST[0].adjudicated[]` 中 `suite-recovery` 与 `suite-recovery-blocked` 的 `reason` 改写为：点名三条出口（`suite-never-started` 短路 / 认证 / 结论性终端）与「原轮并发 ≤ 地板时写 `suite-recovery-exhausted`、结构上走不到 `suite-recovery-blocked`」这一分工，说明本条缺席由「需要降档的轮次极少且该次无更低档可降」解释，并给出可复算的判读形态（末次写入时刻 + 静默 vs 本组历史最大间隔）。**不得把随载体增长漂移的条数写成定论**（`catch-up-develop` 先例；需要计数时写成条件命令可复算的形态）。贴 `git diff`。判据可假：新 reason 里出现冻结条数（如「2 条」「10 条」这类会被第二天读数推翻的常量）即失败。
- [ ] AC6（续期 + 正/负控制）新 `reviewAfter` 取提交当天 +14~18 天。① 正控制：改动后按墙钟跑同一 detector 命令，断言两组从 `decayed[]` 移到 `adjudicated[]`，且 `count`/`lastWrite` 与 AC1 **逐字相同**（硬规则 3b：不算腐烂 ≠ 从读数消失）；② 负控制：`--now <新 reviewAfter + 1 天>` 重放同一份载体，断言两组回到 `decayed[]`、`detail` 点名新的过期时刻。贴两次 `--json` 的相关字段。
- [ ] AC7（回归）`bash scripts/test.sh --for-task <本任务 id>` 通过，含 `plugin/test/instrument-decay-check.test.mjs`。**该文件的 fixture 必须随新谓词更新**：补一条「梯子结构为空（`originalConcurrency` ≤ floor）⇒ 同 task `suite-recovery-exhausted` ⇒ exit 0」的正臂，与一条「该 exhausted 缺失 ⇒ exit 1」的负臂；否则新出口在测试里无臂可守（硬规则 4 推论三：只被 fixture 满足的判据不是测量——AC3 的**生产载体** exit 0 才是读数）。贴 tests/pass/fail 计数与 scoped 静态检查结果。

## DoD

- [ ] AC1–AC7 全绿，每条的读数落在任务体 Evidence 段，不靠会话转述。
- [ ] **真实载体读数（不是 fixture 回显）**：AC1 / AC3 / AC6 由**生产** `.quay/fan-in-step-trace.jsonl` 实跑产生，贴出运行时刻、`freshest` 与两组的 `count` / `lastWrite`。
- [ ] 落地时该载体 `decayedCount === 0`，且两组仍出现在 `adjudicated[]` 并携带与 AC1 相同的 `count` / `lastWrite`（不算腐烂 ≠ 从读数消失）。
- [ ] ⛔ 不动写手：`plugin/scripts/worker-fan-in.ts` 不在本任务 Touches 内。只有当 AC2 的判据**证伪**了「写手已给出结论」时，才允许改判为写手修复并另立任务。

## Touches

- plugin/scripts/instrument-decay-check.ts
- plugin/test/instrument-decay-check.test.mjs
- tasks/gap-instrument-decay-recovery-ladder-condition-blind-to-exhausted-exit.md

## Dark Axis

- 该轴仍暗，理由：只改一个 MANIFEST 常量（条件命令字符串）+ 两条 reason 文本 + 配套测试夹具，不新增依赖、环或模块，无 L_D / L_G 读数可采。
