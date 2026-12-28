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

- [x] AC1（现状复现，机器面，**改动前**）主检出执行 `node --experimental-strip-types plugin/scripts/instrument-decay-check.ts --root . --carrier fan-in-step-trace.jsonl --json --no-block`，断言 `decayedCount === 2`、`decayed[].group` 集合恰为 `{suite-recovery, suite-recovery-blocked}`、两条 `detail` 均匹配 `/condition command did not hold \(exit 1\)/`、两条对应 `adjudicated[].reviewAfter` 均为 `2026-12-30T00:00:00.000Z`（证明不是过期所致）；贴出 `decayed[]` 全文与 `freshest` / `totalRecords` / `groupCount`。判据可假：任一条件 exit 0 或某组已续期/过期，读数即改变。
- [x] AC2（机制证明，一条 node 命令）断言窗口（`2026-12-13T17:03:51.318Z` 之后）内每一条 `suite-incomplete` 都属于三类之一：① 其后同 task 的 `suite-recovery-accepted`/`suite-recovery-baseline-exempt`；② 其后 120s 内同 task 的 `suite-never-started`；③ 其后同 task 的 `suite-recovery-exhausted`。并断言**恰好一条** incomplete 属于 ③，其 `terminal > 0`、`missing > 0`、无 `staticCheck`，且对应 exhausted 记录的 `originalConcurrency` 在 `ladder` 中**没有更低档**（立案时刻：`PEC-008`，`originalConcurrency=8`、`ladder=[64,48,32,16]`）；同时贴出 `grep -n 'steps.length === 0' plugin/scripts/worker-fan-in.ts` 与 `:5545-5561` 的现场。判据可假：若某条 incomplete 之后**没有任何**同 task 的结论性终端（accepted / baseline-exempt / blocked / exhausted / unsupported）⇒ 写手真的腐烂，本条改按写手修复收口，**不得**改条件命令。
- [x] AC3（修条件命令，须非空转）改 `RECOVERY_LADDER_CONDITION_CMD`，使窗口内每一条 `suite-incomplete` 必须满足三者之一：(a) 其后同 task 的 `suite-recovery-accepted` / `suite-recovery-baseline-exempt`；(b) 其后 120s 内同 task 的 `suite-never-started`；(c) 其后同 task 的任一结论性梯子终端 `suite-recovery-blocked` / `suite-recovery-exhausted` / `suite-recovery-unsupported`。任一不满足 ⇒ exit 1；**且窗口内 `suite-incomplete` 数为 0 仍 exit 1**（硬规则 3b：无触发输入不是条件成立）。贴新命令全文 + 在**生产载体**上直接执行的 exit 码（须为 0）。
- [x] AC4（负控制 ×3，均须 exit 1；只改临时副本，⛔ 不动生产载体）① 追加一条合成 `suite-incomplete`（`terminal: 5`、`missing: 3`、无 `staticCheck`）且不给任何终端 ⇒ exit 1；② 删掉 `PEC-008` 那条 `suite-recovery-exhausted`（保留其 incomplete）⇒ exit 1；③ 删掉 9 条里任意一条同 task 的 `suite-never-started`（保留其 `terminal:0` 的 incomplete）⇒ exit 1。贴三次的临时载体路径、命令与 exit 码。
- [x] AC5（重写两条 reason，去掉会漂移的冻结读数）把 `MANIFEST[0].adjudicated[]` 中 `suite-recovery` 与 `suite-recovery-blocked` 的 `reason` 改写为：点名三条出口（`suite-never-started` 短路 / 认证 / 结论性终端）与「原轮并发 ≤ 地板时写 `suite-recovery-exhausted`、结构上走不到 `suite-recovery-blocked`」这一分工，说明本条缺席由「需要降档的轮次极少且该次无更低档可降」解释，并给出可复算的判读形态（末次写入时刻 + 静默 vs 本组历史最大间隔）。**不得把随载体增长漂移的条数写成定论**（`catch-up-develop` 先例；需要计数时写成条件命令可复算的形态）。贴 `git diff`。判据可假：新 reason 里出现冻结条数（如「2 条」「10 条」这类会被第二天读数推翻的常量）即失败。
- [x] AC6（续期 + 正/负控制）新 `reviewAfter` 取提交当天 +14~18 天。① 正控制：改动后按墙钟跑同一 detector 命令，断言两组从 `decayed[]` 移到 `adjudicated[]`，且 `count`/`lastWrite` 与 AC1 **逐字相同**（硬规则 3b：不算腐烂 ≠ 从读数消失）；② 负控制：`--now <新 reviewAfter + 1 天>` 重放同一份载体，断言两组回到 `decayed[]`、`detail` 点名新的过期时刻。贴两次 `--json` 的相关字段。
- [x] AC7（回归）`bash scripts/test.sh --for-task <本任务 id>` 通过，含 `plugin/test/instrument-decay-check.test.mjs`。**该文件的 fixture 必须随新谓词更新**：补一条「梯子结构为空（`originalConcurrency` ≤ floor）⇒ 同 task `suite-recovery-exhausted` ⇒ exit 0」的正臂，与一条「该 exhausted 缺失 ⇒ exit 1」的负臂；否则新出口在测试里无臂可守（硬规则 4 推论三：只被 fixture 满足的判据不是测量——AC3 的**生产载体** exit 0 才是读数）。贴 tests/pass/fail 计数与 scoped 静态检查结果。

## DoD

- [x] AC1–AC7 全绿，每条的读数落在任务体 Evidence 段，不靠会话转述。
- [x] **真实载体读数（不是 fixture 回显）**：AC1 / AC3 / AC6 由**生产** `.quay/fan-in-step-trace.jsonl` 实跑产生，贴出运行时刻、`freshest` 与两组的 `count` / `lastWrite`。
- [x] 落地时该载体 `decayedCount === 0`，且两组仍出现在 `adjudicated[]` 并携带与 AC1 相同的 `count` / `lastWrite`（不算腐烂 ≠ 从读数消失）。
- [x] ⛔ 不动写手：`plugin/scripts/worker-fan-in.ts` 不在本任务 Touches 内。只有当 AC2 的判据**证伪**了「写手已给出结论」时，才允许改判为写手修复并另立任务。

## Evidence

分支 `task/gap-instrument-decay-recovery-ladder-condition-blind-to-exhausted-exit`，实现提交 `8c89b223b`（`instrument-decay: model the recovery ladder's third exit`），其后 `git merge --no-edit develop` 无冲突。生产载体 = `/data/home/yale/work/quay/.quay/fan-in-step-trace.jsonl`（12,508,994 B，mtime `2026-12-28T12:58:24.934Z`，全程只读）。

### AC1 — 改动前基线（生产载体，主检出，运行时刻 2026-12-28T21:12Z，改动前 HEAD `ad37436fe`）

```
$ node --experimental-strip-types plugin/scripts/instrument-decay-check.ts --root . --carrier fan-in-step-trace.jsonl --json --no-block
ok:false  evaluated:true  decayedCount:2  adjudicatedCount:6  idleWindowExplainedCount:0
carriers[fan-in-step-trace.jsonl]: totalRecords=50029  freshest=2026-12-28T12:58:24.934Z  groupCount=36
decayed[] 全文：
[{"group":"suite-recovery","kind":"rate-stopped","count":173,"lastWrite":"2026-12-13T17:03:51.318Z",
  "detail":"condition command did not hold (exit 1) — the declared cause is gone; the absence is unexplained"},
 {"group":"suite-recovery-blocked","kind":"rate-stopped","count":97,"lastWrite":"2026-12-13T17:03:51.318Z",
  "detail":"condition command did not hold (exit 1) — the declared cause is gone; the absence is unexplained"}]
```

`reviewAfter = 2026-12-30T00:00:00.000Z` 的取证与 AC 文字略有出入，如实记录：`decayed[]` 与 `adjudicated[]` 按分组**互斥**（一条被 deny 的声明不会同时产出 `adjudicated[]` 条目），所以该字段的两条读数取自**改动前的描述符本体**：

```
$ git show ad37436fe:plugin/scripts/instrument-decay-check.ts | grep -n 'reviewAfter: "2026-12-30'
890:        reviewAfter: "2026-12-30T00:00:00.000Z",
908:        reviewAfter: "2026-12-30T00:00:00.000Z",
```

「不是过期所致」的直接量是判定顺序：`evaluateAdjudication` 先判 `reviewAfter` 过期（`instrument-decay-check.ts:1684 if (reviewMs <= nowMs)` ⇒ detail 为 `adjudication expired at …`），条件失败是**另一条** detail（`:1694` 附近 `condition command did not hold`）。两条 detail 词表不同 ⇒ 出现 `condition command did not hold (exit 1)` 的当刻，reviewAfter 必然未到期（今天 2026-12-28 < 2026-12-30）。判据可假：今天直接执行该常量得 `exit=1`（同一状态的两条独立读数）。

### AC2 — 窗口内 10 条 suite-incomplete 全部有结论，恰好 1 条走出口 (c)（运行时刻 2026-12-28T21:13Z）

一条 node 命令（分类优先级 a>b>c；⏱ 用 `>=`，因为 never-started 与它的 incomplete 落在**同一毫秒**）：

```
$ cd /data/home/yale/work/quay && node -e 'const fs=require("fs"),S="2026-12-13T17:03:51.318Z",T=["suite-recovery-blocked","suite-recovery-exhausted","suite-recovery-unsupported"];
const R=fs.readFileSync("/data/home/yale/work/quay/.quay/fan-in-step-trace.jsonl","utf8").split("\n").filter(l=>l.trim()).map(l=>{try{return JSON.parse(l)}catch{return null}}).filter(r=>r&&r.kind!=="goal-merge");
const inc=R.filter(r=>r.step==="suite-incomplete"&&r.ts&&r.ts>S);const cls={a:[],b:[],c:[]};const bad=[];
for(const r of inc){const af=R.filter(x=>x.ts&&x.task===r.task&&x!==r&&Date.parse(x.ts)>=Date.parse(r.ts));
 const A=af.some(x=>x.step==="suite-recovery-accepted"||x.step==="suite-recovery-baseline-exempt");
 const B=af.some(x=>x.step==="suite-never-started"&&Date.parse(x.ts)<=Date.parse(r.ts)+120000);
 const C=af.some(x=>T.includes(x.step));
 if(A)cls.a.push(r.ts);else if(B)cls.b.push(r.ts);else if(C)cls.c.push(r.ts);else bad.push(r.ts);}
console.log("window="+S,"incomplete="+inc.length,"a="+cls.a.length,"b="+cls.b.length,"c="+cls.c.length,"unexplained="+bad.length);
for(const r of inc)console.log(" inc",r.ts,r.task,"terminal="+r.terminal,"missing="+r.missing,"planned="+r.planned,"staticCheck="+JSON.stringify(r.staticCheck));
for(const x of R.filter(r=>r.step==="suite-recovery-exhausted"))console.log(" exhausted",x.ts,x.task,"originalConcurrency="+x.originalConcurrency,"ladder="+JSON.stringify(x.ladder));'

window=2026-12-13T17:03:51.318Z incomplete=10 a=0 b=9 c=1 unexplained=0
 inc 2026-12-14T06:13:06.595Z gap-worker-premerge-dead-set-check terminal=0 missing=718 planned=718 staticCheck=true
 inc 2026-12-14T09:33:50.739Z gap-fanin-suite-two-slot-canary terminal=0 missing=1160 planned=1160 staticCheck=undefined
 inc 2026-12-16T19:32:44.690Z gap-meta-report-refresh-routine terminal=0 missing=1118 planned=1118 staticCheck=true
 inc 2026-12-20T19:45:41.314Z gap-ac1024-role-carrier-criterion-address-binding terminal=0 missing=775 planned=775 staticCheck=true
 inc 2026-12-20T22:57:12.109Z gap-claim-owner-generation-fencing terminal=0 missing=780 planned=780 staticCheck=true
 inc 2026-12-21T18:48:15.922Z gap-goal920-production-model-latest-carrier terminal=0 missing=1249 planned=1249 staticCheck=true
 inc 2026-12-24T21:32:23.374Z gap-goal-ac-timeout-calibration-derived-from-measured-cost terminal=0 missing=798 planned=798 staticCheck=true
 inc 2026-12-27T15:57:22.591Z gap-ac1087-goal-ac-cost-calibration-store-wide terminal=0 missing=1201 planned=1201 staticCheck=true
 inc 2026-12-27T19:26:42.250Z gap-routine-semantic-dedup-scan-asrecord-pair terminal=0 missing=1204 planned=1204 staticCheck=true
 inc 2026-12-28T11:34:38.152Z PEC-008 terminal=725 missing=5 planned=730 staticCheck=undefined
 exhausted 2026-11-06T13:27:15.265Z gap-worktree-quay-snapshot-copies-multi-gb-ledgers originalConcurrency=16 ladder=[64,48,32,16]
 exhausted 2026-12-28T11:34:38.163Z PEC-008 originalConcurrency=8 ladder=[64,48,32,16]
```

逐项对齐本 AC 的断言：`unexplained=0` ⇒ 窗口内每条 incomplete 之后都有同 task 的结论（⛔ 没有触发 AC2 的证伪条款，所以**不改写手**）；`c=1` 恰为 `PEC-008`，`terminal=725 > 0`、`missing=5 > 0`、`staticCheck` 键**不存在**（`undefined`，不是 `false`）；对应 exhausted 的 `originalConcurrency=8`、`ladder=[64,48,32,16]` ⇒ 低于 8 的档一个都没有（地板 16），与 `steps.length === 0` 一致。全历史仅 2 条 exhausted，两条的 `originalConcurrency` 都不在各自 ladder 里有更低档。写手现场：

```
$ grep -n 'steps.length === 0' plugin/scripts/worker-fan-in.ts
5551:          if (steps.length === 0) {
```

`:5545-5561`（2026-12-28 HEAD 实读，节选）：

```ts
          const steps = recoveryConcurrencySteps(originalConcurrency);   // :5544
          ...
          if (steps.length === 0) {                                      // :5551
            const next = staticGate.red
              ? staticGateNextStep(staticGate, suiteLogFile)
              : `recovery exhausted at floor concurrency ${suiteRecoveryFloor()} — the round's own concurrency ` +
                `(${originalConcurrency ?? "unknown"}) leaves no lower declared rung; …`;   // :5558-5560
            traceSuiteEvent("suite-recovery-exhausted", {                // :5561
              exit: 0, wall_ms: 0, ok: false, reason: next,
              originalConcurrency, ladder: [...SUITE_RECOVERY_CONCURRENCY_LADDER],
              ...
            });
            return failSuite(`${reason} — ${next}`, sr.exitCode);         // :5568
          }
```

`suite-recovery-blocked` 在 `:5782`、`-unsupported` 在 `:5596`、`-accepted` 在 `:5812` —— exhausted 分支在 blocked 之前且 `return`，正是「原轮并发 ≤ 地板 ⇒ 结构上走不到 blocked」。

### AC3 — 新条件命令 + 在生产载体上直接执行 exit 0（运行时刻 2026-12-28T21:15Z）

新命令全文（`instrument-decay-check.ts` `RECOVERY_LADDER_CONDITION_CMD`，实测导出字符串）：

```
node -e 'const fs=require("fs");const R=[];for(const l of fs.readFileSync(".quay/fan-in-step-trace.jsonl","utf8").split("\n")){if(!l.trim())continue;let r;try{r=JSON.parse(l)}catch{continue}if(r.kind==="goal-merge")continue;R.push(r)}let start=null;for(const r of R)if((r.step==="suite-recovery"||r.step==="suite-recovery-blocked")&&r.ts&&(!start||r.ts>start))start=r.ts;if(!start)process.exit(1);const after=R.filter(r=>r.ts&&r.ts>start);const cert=after.filter(r=>r.step==="suite-recovery-accepted"||r.step==="suite-recovery-baseline-exempt");const inc=after.filter(r=>r.step==="suite-incomplete");const ns=after.filter(r=>r.step==="suite-never-started"&&r.ts);const term=after.filter(r=>r.step==="suite-recovery-blocked"||r.step==="suite-recovery-exhausted"||r.step==="suite-recovery-unsupported");if(inc.length===0)process.exit(1);let bad=0;for(const r of inc){const certified=cert.some(c=>c.ts>r.ts&&c.task===r.task);const shortCircuited=ns.some(s=>s.task===r.task&&Date.parse(s.ts)>=Date.parse(r.ts)&&Date.parse(s.ts)<=Date.parse(r.ts)+120000);const concluded=term.some(t=>t.task===r.task&&Date.parse(t.ts)>=Date.parse(r.ts));if(!certified&&!shortCircuited&&!concluded)bad++}process.exit(bad===0?0:1)'
```

在生产载体（cwd = 主检出）上**直接执行该常量**：

```
root=/data/home/yale/work/quay
exit=0
```

三条性质同一次读数就能取假：`inc.length===0 ⇒ exit 1`（非空转，AC4 第 ① 臂的另一侧由测试空转臂覆盖）、`start===null ⇒ exit 1`、任一 incomplete 三条出口全不满足 ⇒ `bad>0 ⇒ exit 1`（AC4 三臂实测）。出口 (c) 词表里 `suite-recovery-blocked` 那一臂**结构上恒不成立**（窗口起点就是「末次 suite-recovery/blocked」，`after` 用严格 `>`）——这一点写在条件命令的头注释里，避免后人把它当成「已验证生效」的分支；真正会命中的是 `exhausted` 与 `unsupported`。

### AC4 — 负控制 ×3（均只改 `/tmp` 临时副本；生产载体全程只读，mtime/size 前后不变）

三条临时载体由生产载体逐行拷贝后仅作一处改动，命令 = AC3 的新条件命令 `sh -c`，cwd = 临时根：

| 臂 | 临时载体 | 改动 | exit |
|---|---|---|---|
| ① 合成 incomplete 无终端 | `/tmp/ac4/01-synthetic-incomplete-no-terminal/.quay/fan-in-step-trace.jsonl` | 追加 `{"step":"suite-incomplete","task":"ac4-synthetic-orphan","ts":"2026-12-28T20:00:00.000Z","terminal":5,"missing":3,"planned":8}`，无同 task 终端 | **1** |
| ② 删 PEC-008 的 exhausted | `/tmp/ac4/02-drop-pec008-exhausted/.quay/fan-in-step-trace.jsonl` | 删掉 `task=PEC-008` 的 `suite-recovery-exhausted`，保留其 incomplete | **1** |
| ③ 删一条同 task never-started | `/tmp/ac4/03-drop-one-never-started/.quay/fan-in-step-trace.jsonl` | 删掉 `task=gap-meta-report-refresh-routine` 的 `suite-never-started`，保留其 `terminal=0` incomplete | **1** |

```
[01-synthetic-incomplete-no-terminal] exit=1
[02-drop-pec008-exhausted]            exit=1
[03-drop-one-never-started]           exit=1
production carrier untouched: mtime=2026-12-28T12:58:24.934Z size=12508994
```

②/③ 是「只差一条记录」的对照：它们的正控制（原件）exit 0 ⇒ 新出口是**承重的**，不是恒真（硬规则 4）。

### AC5 — 两条 reason 重写（commit `8c89b223b`）

```
$ git show 8c89b223b --stat
 plugin/scripts/instrument-decay-check.ts    | 127 ++++++++++++++++++----------
 plugin/test/instrument-decay-check.test.mjs |  83 +++++++++++++++---
 2 files changed, 151 insertions(+), 59 deletions(-)
```

`git show 8c89b223b -- plugin/scripts/instrument-decay-check.ts` 的实质改动（三条）：

1. **条件命令 + 头注释**：新增 `const term=after.filter(r=>r.step==="suite-recovery-blocked"||r.step==="suite-recovery-exhausted"||r.step==="suite-recovery-unsupported")` 与 `const concluded=term.some(t=>t.task===r.task&&Date.parse(t.ts)>=Date.parse(r.ts))`，`if(!certified&&!shortCircuited&&!concluded)bad++`。头注释从「两条出口」改为「三条出口」，点名出口 (c) 的写手位置（`:5551` / `:5561` / `:5782`）与 `blocked` 臂结构上恒不成立这件事。
2. **`suite-recovery` 的 reason** 全文（新）：

> 写手 worker-fan-in.ts:5615/:5628/:5644/:5663（2026-12-28 HEAD 实读）只在某个恢复档返回 no-conclusion 或 not-run（**降档**）时写——即梯子真的往下走了一档。**窗口内每一条 suite-incomplete 必须从三条出口之一离场**（第三条 2026-12-28 补入，取代旧文只写 (a)(b) 的建模）：(a) 同 task 后续的 suite-recovery-accepted / suite-recovery-baseline-exempt —— 恢复轮自己定论了；(b) 其后 120s 内同 task 的 suite-never-started —— worker-fan-in.ts:5506-5507 `const zeroTerminal = incompleteMarker.terminal === 0; if (zeroTerminal || staticGate.red)` 的确定性成因短路，这类 incomplete 结构上进不了梯子（写 never-started 后直接 return）；(c) 同 task 后续的**结论性梯子终端** suite-recovery-blocked / suite-recovery-exhausted / suite-recovery-unsupported —— 梯子跑完了、给出了判词，只是判词不是认证。**分工**：原轮并发已 ≤ 地板（`recoveryConcurrencySteps` 没有更低档）时，写手在 :5551 `if (steps.length === 0)` / :5561 写 suite-recovery-exhausted 后 return ⇒ 这类轮次结构上永远走不到 :5782 的 suite-recovery-blocked。**本组今天的缺席**由「需要降档的轮次极少、而那一次没有更低档可降」解释：窗口起点 2026-12-13T17:03:51.318Z 之后唯一进梯的 incomplete 是 2026-12-28T11:34:38.152Z 的 PEC-008（terminal=725、missing=5、原轮并发 8、ladder=[64,48,32,16]），它在 11ms 后被同 task 的 suite-recovery-exhausted 收尾（出口 (c)）；窗口内其余 incomplete（terminal=0 或静态门红）全部被同 task 的 suite-never-started 在同一毫秒分流（出口 (b)）。判读形态（可复算：末次写入时刻 + 静默 vs 本组历史最大写入间隔，⛔ 不写条数——它随载体增长漂移，catch-up-develop 先例）：截至 2026-12-28T21:20Z 现读，本组末次写入 2026-12-13T17:03:51.318Z、静默 ≈364h 仍小于本组历史最大写入间隔 616.9h ⇒ 静默未超出自身节奏。出口 (c) 与出口 (b) 是同一条原则的兄弟实例（硬规则 5b：上一次只补了当时看到的那一条），由 gap-instrument-decay-recovery-ladder-condition-blind-to-exhausted-exit 补入。任一出口都不满足、或窗口内一条 incomplete 都没有 ⇒ 本裁定立即失效、回到 decayed[]。

3. **`suite-recovery-blocked` 的 reason** 全文（新）：把「缺席的直接成因」写成同一条分工——进过梯子的轮次只有一次而它 `steps.length === 0` ⇒ 写 exhausted 并 return ⇒ **结构上到不了本组的 :5782**；并明确「这不是『跑完而无判词』，是『根本没有档可跑』」，两者由写手用两条不同记录区分。判读形态、可复算读数与审计口径与上面同形。

4. 5b 兄弟实例（同一文件、同一条已被证伪的证据句）：`suite-recovery-certified` 与 `suite-recovery-new-regression` 的 reason 里「自 2026-12-13 起梯子一次都没进 / 此后每条 incomplete 都 `terminal===0`」以及指向 `reviewAfter=2026-12-30` 的交叉引用，被 PEC-008 推翻、被本条续期改期 ⇒ 一并改正为「梯子只进过一次且那一轮无档可跑」+ `reviewAfter=2027-01-11`。

判据可假（本 AC 自带）：`assert.doesNotMatch(decl.reason, /\d+ 条/)` 已作为回归臂落进 `plugin/test/instrument-decay-check.test.mjs`（见 AC7），两条 reason 现在通篇不出现任何「N 条」。

### AC6 — 续期 + 正/负控制（新 `reviewAfter = 2027-01-11T00:00:00.000Z` = 提交日 2026-12-28 + 14 天）

① 正控制（墙钟，生产载体，运行时刻 2026-12-28T21:22Z，`freshest=2026-12-28T12:58:24.934Z`、`totalRecords=50029`、`groupCount=36`）：

```
ok:true evaluated:true decayedCount:0 adjudicatedCount:8
suite-recovery          state=explained-absent  reviewAfter=2027-01-11T00:00:00.000Z  count=173  lastWrite=2026-12-13T17:03:51.318Z  condition.exitCode=0
suite-recovery-blocked  state=explained-absent  reviewAfter=2027-01-11T00:00:00.000Z  count=97   lastWrite=2026-12-13T17:03:51.318Z  condition.exitCode=0
```

`count` / `lastWrite` 与 AC1 **逐字相同**（173 / 97、`2026-12-13T17:03:51.318Z`）⇒「不算腐烂」不等于「从读数消失」（硬规则 3b）。

② 负控制（`--now 2027-01-12T00:00:00.000Z`，同一份生产载体）：

```
ok:false evaluated:true decayedCount:8 adjudicatedCount:0
{"group":"suite-recovery","kind":"rate-stopped","count":173,"lastWrite":"2026-12-13T17:03:51.318Z",
 "detail":"adjudication expired at 2027-01-11T00:00:00.000Z — re-review it (an adjudication is not a permanent exemption)"}
{"group":"suite-recovery-blocked","kind":"rate-stopped","count":97,"lastWrite":"2026-12-13T17:03:51.318Z",
 "detail":"adjudication expired at 2027-01-11T00:00:00.000Z — re-review it (an adjudication is not a permanent exemption)"}
```

（该次 `--no-block` 故进程 exit 0，`ok:false`；过期 detail 点名新日期 `2027-01-11T00:00:00.000Z`，不是旧日期 ⇒ 续期确实生效且仍可过期。）

### AC7 — 回归（`scripts/test.sh --for-task …`）

工作树缺少 `packages/*/dist` 时第一次运行以**具名前置状态**结束，不计为测试失败，如实记录：

```
scripts/test.sh: PREBUILT_DIST_MISSING: … packages/quay/dist/quay.js / packages/quay-native/dist/quay-native.js   (exit 3)
```

用 fan-in 的同一个入口补上产物（`worker-fan-in.ts ensurePrebuiltDist`，⛔ 不是手搓 build 命令）：

```
{"ok":true,"source":"fresh-build","buildDistMs":671,"reason":null}
```

随后（运行时刻 2026-12-28T21:23Z）：

```
$ bash scripts/test.sh --for-task gap-instrument-decay-recovery-ladder-condition-blind-to-exhausted-exit --allow-thin
early-import-graph-check: PASS — valueSccs=0 ≤ 0, typeSccs=0 ≤ 0, reverseEdges=0 ≤ 0
== scoped static checks (change-relevant tier; …) ==  → 27 条 scoped check，无 FAIL / 无 ✖
ℹ tests 109   ℹ pass 109   ℹ fail 0   ℹ skipped 0   ℹ todo 0
exit=0
```

`--verify-run` 同一入口复核（worker-driver）：`"exitCode":0,"wallMs":80119,"classification":"green","mustFix":[],"baselineRed":[],"globalSurface":[]` ⇒ 无 must-fix 文件，无需 `--verify-rerun`。

`plugin/test/instrument-decay-check.test.mjs` 的新/改臂（共 5 个 `test(`）：

- 正臂 `恢复阶梯条件 — 正控制 (c)：梯子结构为空 ⇒ 同 task 的 suite-recovery-exhausted ⇒ exit 0`（fixture：`steps.length === 0` 形状 + `originalConcurrency:8`、`ladder:[64,48,32,16]`）；
- 正臂 `… (c)：suite-recovery-unsupported 同样是结论性终端 ⇒ exit 0`（覆盖词表的第三个成员）；
- 负臂 `… (c)：结论性终端缺失（incomplete 之后什么都没有）⇒ exit 1`（与正臂只差一条记录 ⇒ 证明该臂承重）；
- 负臂 `… (c)：结论性终端属于别的 task ⇒ exit 1`（同 task 是承重的）；
- MANIFEST 臂重写：两条 reason 必须点名三条出口、`zeroTerminal`、`worker-fan-in.ts:5506-5507`、可复算判读形态，且 `doesNotMatch(/\d+ 条/)`（⛔ 冻结条数）。

### DoD 复核

- AB1–AC7 全绿，读数在本段（不靠会话转述）。
- 真实载体读数：AC1（改动前 decayedCount=2）/ AC3（exit 0）/ AC6（正控制 decayedCount=0 + 负控制 8）全部由**生产** `.quay/fan-in-step-trace.jsonl` 实跑；运行时刻、`freshest`、两组的 `count`/`lastWrite` 均已贴。
- 落地时 `decayedCount === 0` 且两组仍在 `adjudicated[]`，`count`/`lastWrite` 与 AC1 逐字相同（173/97、`2026-12-13T17:03:51.318Z`）。
- ⛔ 写手未动：`plugin/scripts/worker-fan-in.ts` 不在本次改动内（anti-drift：`ANTI-DRIFT OK … 2 actual file(s), all within declared Touches (3 glob(s))`）；AC2 未触发证伪条款（`unexplained=0`）。

## Touches

- plugin/scripts/instrument-decay-check.ts
- plugin/test/instrument-decay-check.test.mjs
- tasks/gap-instrument-decay-recovery-ladder-condition-blind-to-exhausted-exit.md

## Dark Axis

- 该轴仍暗，理由：只改一个 MANIFEST 常量（条件命令字符串）+ 两条 reason 文本 + 配套测试夹具，不新增依赖、环或模块，无 L_D / L_G 读数可采。
