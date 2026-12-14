---
id: gap-instrument-decay-recovery-ladder-condition-blind-to-never-started
title: "instrument-decay: RECOVERY_LADDER_CONDITION_CMD 未随确定性成因短路（terminal=0 /
  staticGate 红）更新 ⇒ suite-recovery 与 suite-recovery-blocked 被误报 rate-stopped"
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

**Finding（2026-12-15 复核实读，主检出 `/data/home/yale/work/quay`，HEAD `f677afe3a`）。**
`node --experimental-strip-types plugin/scripts/instrument-decay-check.ts --carrier fan-in-step-trace.jsonl --json`
⇒ `ok:false`、`decayedCount=2`、`totalRecords=35562`、`freshest=2026-12-14T18:42:03.383Z`，两组同时进 `decayed[]`：

```
suite-recovery          count=173  lastWrite=2026-12-13T17:03:51.318Z
suite-recovery-blocked  count=97   lastWrite=2026-12-13T17:03:51.318Z
detail（两条相同）: condition command did not hold (exit 1) — the declared cause is gone; the absence is unexplained
```

**机制根因：条件命令对写手路径的建模过期了，不是写手腐烂。**
`RECOVERY_LADDER_CONDITION_CMD`（`plugin/scripts/instrument-decay-check.ts:188-201`）断言：
「最近一次降档/耗尽之后，每一条 `suite-incomplete` 都必须等到同 task 的 `suite-recovery-accepted` /
`suite-recovery-baseline-exempt`」。这个模型漏掉了写手在 2026-12-14 新增的一条**确定性成因短路**。

- 提交 `58baaf537`（2026-12-14 04:25:57 +0800，任务 `gap-suite-incomplete-zero-terminal-not-recovery`）
  在 `plugin/scripts/worker-fan-in.ts:5049-5079` 加了：

  ```
  const zeroTerminal = incompleteMarker.terminal === 0;
  if (zeroTerminal || staticGate.red) { … traceSuiteEvent("suite-never-started", {…}); return failSuite(…); }
  ```

  ⇒ **`terminal === 0` 或静态门红（`staticCheck:true`）的 incomplete 结构上不进恢复梯**：它写
  `suite-never-started`（:5063）后直接返回，既不写 `suite-recovery`，也不会走到 `suite-recovery-accepted`。
  这是该任务的设计意图（「确定性成因不得进入恢复梯」），不是缺陷。

- 窗口起点之后（`2026-12-13T17:03:51.318Z`）载体里**恰好两条** `suite-incomplete`，两条都是确定性成因：

  | ts | task | terminal | planned | missing | staticCheck | 分流记录 |
  |---|---|---|---|---|---|---|
  | 2026-12-14T06:13:06.595Z | gap-worker-premerge-dead-set-check | 0 | 718 | 718 | true（kernel-sibling-resolution-check exit 1） | `suite-never-started` @ 06:13:06.596Z |
  | 2026-12-14T09:33:50.739Z | gap-fanin-suite-two-slot-canary | 0 | 1160 | 1160 | false | `suite-never-started` @ 09:33:50.739Z |

  两条都被短路分流，**没有一条是梯子的合法输入**。条件命令把它们当成「等不到认证」⇒ `bad=2` ⇒ exit 1。
  逐字复跑条件命令（加了逐条打印）：`windowStart=2026-12-13T17:03:51.318Z`、`after records 2055`、
  `cert 0`、`incomplete 2`、`bad 2`。

**所以「absence is unexplained」这个机器判词是可以被证伪的：缺席是被解释的，腐烂的是条件命令。**
写手路径在 HEAD 上仍在：`worker-fan-in.ts:5158/:5171/:5187/:5206` 写 `suite-recovery`、
`:5325` 写 `suite-recovery-blocked`、`:5267` 写 `suite-recovery-baseline-exempt`、`:5355` 写
`suite-recovery-accepted`。节奏判据：末次写入距 2026-12-15T00:00Z 约 30.9h，而两组自身历史最大写入间隔为
616.9h / 616.1h ⇒ 远未超出自身节奏。

**为什么立案，而不是只报告「已解释缺席」。**
① 上一轮同族任务 `gap-instrument-decay-suite-incomplete-recovery-adjudications-expired`（done）的 AC2 明写：
「任一条件 exit≠0 ⇒ 该组『成因已消失』，改按写手/触发修复收口，**不得续期**」——单纯刷新 `reviewAfter`
既违反它自己的判据，也会让 `decayedCount=2` 持续为红。
② 这个红**不会自愈**：窗口起点只会被新的梯子写入推前，而梯子写入要求一条**非确定性** incomplete。
   在那之前条件恒 exit 1 ⇒ 常驻检测器每一轮都重报同一个假阳性（无界期）。
③ 硬规则 5b 的字面实例：`58baaf537` 改了写手路径，却漏改了**建模同一条路径**的条件命令——兄弟实例遗漏。
   同类先例：`gap-instrument-decay-baseline-red-exempt-condition-stale-proxy`（done，另一组的条件代理过期）。
④ 两条裁定的 `reason` 里冻结的读数已经漂移（写「161 条 / 85 条 / 末次 2026-12-11T09:50:53.356Z」，
   实测已是 173 / 97 / 2026-12-13T17:03:51.318Z）。冻结读数变成假证据是 `catch-up-develop` 那条裁定
   已经修过一次的形态。

<!-- dedup-ref --> prior-claim: `gap-instrument-decay-suite-incomplete-recovery-adjudications-expired`（done；2026-12-12 复核这两组并续期到 2026-12-27，当时条件 exit 0——本次是同一个条件命令在新的写手短路之后失效，属同一机制的下一次实例，不是重复立案）。造成本次失效的兄弟变更：`gap-suite-incomplete-zero-terminal-not-recovery`（done，58baaf537）。建立这两条裁定的机制：`gap-instrument-decay-explained-absence-declarations`（done）。同类条件代理过期先例：`gap-instrument-decay-baseline-red-exempt-condition-stale-proxy`（done）。合并检查：`task-granularity-advice.ts --touches plugin/scripts/instrument-decay-check.ts` ⇒ `peers (0)` ⇒ 无打开 peer，kept separate（本任务只改这一条条件命令 + 两条 reason + 续期，不改 Shape B 判定逻辑）。

## AC

- [x] AC1（现状复现，机器面，**改动前**）主检出跑 `node --experimental-strip-types plugin/scripts/instrument-decay-check.ts --carrier fan-in-step-trace.jsonl --json`，断言 `decayedCount === 2` 且 `decayed[].group` 集合恰为 `{suite-recovery, suite-recovery-blocked}`，两条 `detail` 均匹配 `/condition command did not hold \(exit 1\)/`；贴出 `decayed[]` 全文（group/count/lastWrite/detail）与 `freshest` / `totalRecords`。判据可假：任一条件恢复 exit 0 或某组已续期，读数即改变。
- [x] AC2（机制证明：这两条 incomplete 结构上进不了梯子）用**一条** node 命令断言：窗口起点（末次 `suite-recovery`/`suite-recovery-blocked` 的 ts）之后的 `suite-incomplete` 集合**恰为**上表两条，且每条满足 `terminal === 0 || staticCheck === true`，且每条都在 120s 内有一条**同 task** 的 `suite-never-started`；同时 `grep -n 'zeroTerminal || staticGate.red' plugin/scripts/worker-fan-in.ts` 命中 :5050。贴出该命令的完整输出与 grep 命中行。判据可假：若窗口内存在一条 `terminal > 0 && !staticCheck` 的 incomplete 而没有认证 ⇒ 本诊断不成立，必须改按写手腐烂收口（不得改条件命令）。
- [x] AC3（修条件命令：让它建模写手的两条出口）改 `RECOVERY_LADDER_CONDITION_CMD`，使窗口内每一条 `suite-incomplete` 必须满足**二者之一**：(a) 其后存在同 task 的 `suite-recovery-accepted` / `suite-recovery-baseline-exempt`；或 (b) 其后 120s 内存在同 task 的 `suite-never-started`（确定性成因分流）。任一不满足 ⇒ exit 1。**同时必须非空转（硬规则 3b）**：窗口内 `suite-incomplete` 数为 0 时 exit 1（无触发输入不是「条件成立」）。贴出新的命令全文 + 在**生产载体**上直接运行的 exit 码（须为 0）。判据可假：改动前的命令在本文 AC1 读数上 exit 1。
- [x] AC4（负控制 ×2，都须 exit 1；防止新谓词退化成恒真）① 在生产载体的临时副本里追加一条合成 `suite-incomplete`（`terminal: 5`、`missing: 3`、无 `staticCheck`）且不给它任何认证或分流记录 ⇒ 条件命令 exit 1。② 取副本并删掉 `gap-fanin-suite-two-slot-canary` 那条 `suite-never-started`（保留其 `terminal:0` 的 incomplete）⇒ 条件命令 exit 1。贴出两次的临时载体路径、命令与 exit 码。⛔ 不改生产载体。
- [x] AC5（刷新两条 reason，去掉会漂移的冻结读数）把 `MANIFEST[0].adjudicated[]` 中 `suite-recovery` 与 `suite-recovery-blocked` 的 `reason` 重写为：点名确定性成因短路（`worker-fan-in.ts:5049-5079` 的 `zeroTerminal || staticGate.red` ⇒ `suite-never-started`）、说明窗口内两条 incomplete 都由此分流、并给出本轮节奏读数（末次写入时刻、静默小时数、两组历史最大间隔）。**不得再把会随载体增长漂移的计数写成定论**（`catch-up-develop` 先例）；需要计数时写成可由条件命令复算的形态。贴 `git diff`。判据可假：`grep -c '161 条'` 与 `grep -c '85 条'` 在新 reason 上为 0。
- [x] AC6（续期 + 正负控制）新 `reviewAfter` 取本次提交当天 + 14–18 天，不早于提交日、不晚于提交日 + 30 天。① 正控制：改动后按墙钟跑同一条 detector 命令，断言两组从 `decayed[]` 移到 `adjudicated[]`，且带**与 AC1 相同**的 count/lastWrite（⛔ 不得因「不算腐烂」从读数消失，硬规则 3b）。② 负控制：`--now <新 reviewAfter + 1 天>` 重放同一份载体，断言两组回到 `decayed[]`、detail 点名新的过期时刻、`adjudicatedCount` 相应减少——证明续期不是永久白名单。贴两次 `--json` 的相关字段。
- [x] AC7（回归）`bash scripts/test.sh --for-task gap-instrument-decay-recovery-ladder-condition-blind-to-never-started` 通过，含 `plugin/test/instrument-decay-check.test.mjs`。**该文件的 `manifestFixtureRows()`（`stepRec("suite-incomplete", MID)`，`stepRec` 不带 `terminal`）必须随新谓词更新**：让 fixture 里的 incomplete 成为梯子合法输入（补 `terminal > 0` 且非静态红），否则正臂会因为「ineligible ⇒ 跳过」而变成空转通过；并补一条「确定性成因分流 ⇒ exit 0」与一条「分流缺失 ⇒ exit 1」的用例。贴 scoped 静态检查结果与该文件的 tests/pass/fail 计数。

## DoD

- [x] AC1–AC7 全绿。
- [x] **真实载体读数（不是 fixture 回显）**：AC1 / AC3 / AC6 的读数由**生产** `.quay/fan-in-step-trace.jsonl` 实跑产生，贴出运行时刻、`freshest` 与两组的 count/lastWrite。
- [x] 落点只在 `plugin/scripts/instrument-decay-check.ts`（`RECOVERY_LADDER_CONDITION_CMD` + 两条 `reason` + 两条 `reviewAfter`）、`plugin/test/instrument-decay-check.test.mjs`、`tasks/gap-instrument-decay-recovery-ladder-condition-blind-to-never-started.md`。⛔ 不改 Shape B 的判定逻辑、不改 `worker-fan-in.ts` 的写手路径、不加永久豁免开关、不动其它分组。
- [x] 两组的复核读数（两条 incomplete 的 ts/terminal/staticCheck、两条 `suite-never-started` 的 ts、写手行号、条件命令改动前后的 exit 码）落在任务体内，不靠会话转述。

## Evidence

**运行时刻：2026-12-15（commit `303dd7e2d`，任务分支 `task/gap-instrument-decay-recovery-ladder-condition-blind-to-never-started`，worktree `/home/yale/work/quay-worktrees/gap-instrument-decay-recovery-ladder-condition-blind-to-never-started`）。全部读数取自【生产】载体 `/data/home/yale/work/quay/.quay/fan-in-step-trace.jsonl`，不是 fixture。**

### AC1 — 改动前的现状（主检出 = 旧谓词）

```
ok:false  decayedCount:2  adjudicatedCount:6  totalRecords:35589  freshest:2026-12-14T18:49:08.268Z
decayed[]:
  {group:"suite-recovery",         kind:"rate-stopped", count:173, lastWrite:"2026-12-13T17:03:51.318Z",
   detail:"condition command did not hold (exit 1) — the declared cause is gone; the absence is unexplained"}
  {group:"suite-recovery-blocked", kind:"rate-stopped", count:97,  lastWrite:"2026-12-13T17:03:51.318Z",
   detail:"condition command did not hold (exit 1) — the declared cause is gone; the absence is unexplained"}
```
`decayed[].group` 集合恰为 `{suite-recovery, suite-recovery-blocked}`；两条 detail 均匹配 `/condition command did not hold \(exit 1\)/`。（`totalRecords`/`freshest` 比立案时大：载体仍在增长——这正是 AC5 要删掉冻结计数的理由。）

### AC2 — 机制证明（一条 node 命令）

```
windowStart=2026-12-13T17:03:51.318Z  after=2082  incomplete=2  neverStarted=2
taskSet=["gap-fanin-suite-two-slot-canary","gap-worker-premerge-dead-set-check"]
INCOMPLETE task=gap-worker-premerge-dead-set-check ts=2026-12-14T06:13:06.595Z terminal=0 missing=718  staticCheck=true  eligible=true divergeAt=2026-12-14T06:13:06.596Z lagMs=1
INCOMPLETE task=gap-fanin-suite-two-slot-canary   ts=2026-12-14T09:33:50.739Z terminal=0 missing=1160 staticCheck=false eligible=true divergeAt=2026-12-14T09:33:50.739Z lagMs=0
bad=0  verdict=AC2-HOLDS
--- grep -n 'zeroTerminal || staticGate.red' plugin/scripts/worker-fan-in.ts ---
5050:          if (zeroTerminal || staticGate.red) {
```
窗口内**没有**任何一条 `terminal > 0 && !staticCheck` 的 incomplete ⇒ 本诊断成立（若存在，AC 要求改按写手腐烂收口、不得改条件命令）。两条分流记录与各自的 incomplete 落在 0–1ms 内（第二条**逐字同一毫秒**）⇒ 谓词 (b) 用 `>=` 而非 `>`。

### AC3 — 新条件命令 + 生产载体 exit 码

改动落在 `plugin/scripts/instrument-decay-check.ts` 的 `RECOVERY_LADDER_CONDITION_CMD`：窗口内 `inc.length===0 ⇒ exit 1`（非空转臂），随后每条 incomplete 必须 `certified`（同 task 后续 accepted/baseline-exempt）**或** `shortCircuited`（同 task、`r.ts <= s.ts <= r.ts+120000` 的 suite-never-started）；`bad>0 ⇒ exit 1`。

```
新命令 · 生产载体                 exit=0
旧命令 · 生产载体                 exit=1     ← 判据可假的那一半
旧命令 · 只带分流的 fixture       exit=1
新命令 · 只带分流的 fixture       exit=0     ← A/B：同一条载体，只有谓词不同
新命令 · 空转窗口（0 条 incomplete）exit=1   ← 硬规则 3b 非空转臂
```

### AC4 — 负控制 ×2（临时副本，生产载体只读）

```
① /tmp/idc-ac4-neg1/.quay/fan-in-step-trace.jsonl
   = 生产副本 + 合成 {step:"suite-incomplete", task:"gap-synthetic-ac4-negative-control",
                      terminal:5, missing:3, planned:1200, 无 staticCheck}，无认证、无分流
   条件命令 exit=1
② /tmp/idc-ac4-neg2/.quay/fan-in-step-trace.jsonl
   = 生产副本删掉 gap-fanin-suite-two-slot-canary 的 suite-never-started（removed=1），保留其 terminal:0 的 incomplete
   条件命令 exit=1
生产载体 sha256=8b6c84bc6f2187249a822d5fd9f95c883f0a7c63dc909e3ebbdf05545048d41c（两次实验都未写入它；所有写只落在 /tmp）
```

### AC5 — 两条 reason 重写（去冻结计数）

两条 reason 现在点名 `worker-fan-in.ts:5049-5079` 的 `zeroTerminal || staticGate.red` ⇒ `suite-never-started` 短路、说明窗口内两条 incomplete 都由此分流、给出节奏读数（末次写入 `2026-12-13T17:03:51.318Z`；截至 `2026-12-15T00:00Z` 静默 30.9h；历史最大间隔 suite-recovery 616.9h（2026-11-08T09:18:11.292Z → 2026-12-04T02:11:10.847Z）、blocked 616.1h（2026-11-08T10:03:46.367Z → 2026-12-04T02:11:10.850Z）），并显式写明**条数不写进本字段**（随载体增长而漂移），需要时读 `adjudicated[].count` 现算。

```
suite-recovery         reviewAfter=2026-12-30T00:00:00.000Z  grep_'161 条'=0  grep_'85 条'=0  mentions suite-never-started=true  mentions 5049-5079=true
suite-recovery-blocked reviewAfter=2026-12-30T00:00:00.000Z  grep_'161 条'=0  grep_'85 条'=0  mentions suite-never-started=true  mentions 5049-5079=true
```

### AC6 — 续期 + 正负控制（生产载体）

`reviewAfter` = `2026-12-30T00:00:00.000Z` = 提交日 2026-12-15 + 15 天（在 14–18 天内、不晚于 +30 天）。

```
① 正控制（墙钟）  ok:true  decayedCount:0  adjudicatedCount:8  decayed:[]
   adjudicated: {group:"suite-recovery",         state:"explained-absent", count:173, lastWrite:"2026-12-13T17:03:51.318Z", conditionExit:0}
                {group:"suite-recovery-blocked", state:"explained-absent", count:97,  lastWrite:"2026-12-13T17:03:51.318Z", conditionExit:0}
   ⇒ count/lastWrite 与 AC1 **逐字相同**（硬规则 3b：不算腐烂 ≠ 从读数消失）
② 负控制（--now 2026-12-31T00:00:00.000Z = 新 reviewAfter + 1 天）
   ok:false  decayedCount:7  adjudicatedCount:1（8 → 1）
   {group:"suite-recovery",         count:173, lastWrite:…, detail:"adjudication expired at 2026-12-30T00:00:00.000Z — re-review it (an adjudication is not a permanent exemption)"}
   {group:"suite-recovery-blocked", count:97,  lastWrite:…, detail:"adjudication expired at 2026-12-30T00:00:00.000Z — re-review it (an adjudication is not a permanent exemption)"}
   ⇒ 续期不是永久白名单
```

### AC7 — 回归（scoped 门）

`manifestFixtureRows()` 的 incomplete 改带 `terminal:5, missing:3, planned:8`（合法梯子输入，不再是「因不满足前提而跳过」的空转正臂）；新增 6 条用例：正控制 (b) 分流 ⇒ exit 0、正控制 (a) 认证 ⇒ exit 0、负控制两条出口皆无 ⇒ exit 1、负控制 task 不同 / 超 120s 都不算 ⇒ exit 1、非空转臂（0 条 incomplete）⇒ exit 1、两条声明与条件命令一致且 reason 不含冻结计数。

```
bash scripts/test.sh --for-task gap-instrument-decay-recovery-ladder-condition-blind-to-never-started --allow-thin
  ⇒ exit 0（先按 PREBUILT_DIST_MISSING 的提示在 worktree 内 build-dist + sync-vendor --sync-dist 后才跑的正式一轮）
scoped 静态检查：全部 PASS / NOT-EVALUATED 如实标注（task-file-bypass PASS 45 hits 全在 allowlist、
  suite-slot-ssot PASS、landing-target PASS、registry-bare-filename-scan PASS、test-isolation PASS …）
plugin/test/instrument-decay-check.test.mjs ⇒ tests 88 / pass 88 / fail 0（改动前 82，新增 6）
worker-driver --verify-run ⇒ {"exitCode":0,"classification":"green","mustFix":[]}
anti-drift-touches-check --merge-target develop ⇒ ANTI-DRIFT OK（2 actual file(s) 全部在 Touches 内）
```

- 该轴仍暗,理由:本任务只改常驻检测器中一条条件命令的谓词、两条裁定 reason 与对应 fixture/用例，不新增模块、不新增跨包依赖，L_D/L_G 的结构面没有变化，故不产生可比的数值读数。

## Touches

- plugin/scripts/instrument-decay-check.ts
- plugin/test/instrument-decay-check.test.mjs
- tasks/gap-instrument-decay-recovery-ladder-condition-blind-to-never-started.md
