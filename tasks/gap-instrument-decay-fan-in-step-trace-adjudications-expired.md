---
id: gap-instrument-decay-fan-in-step-trace-adjudications-expired
title: "instrument-decay: fan-in-step-trace.jsonl 的 6 个 rate-stopped 裁定于
  2026-11-22 过期 — 复核后刷新 reviewAfter 并修正过期证据"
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

**2026-12-12 现状更新（重发版；AC1/AC3/AC5 以本节读数重写）。**
`node --experimental-strip-types plugin/scripts/instrument-decay-check.ts --carrier fan-in-step-trace.jsonl --no-block --json` 实跑（主检出 `/data/home/yale/work/quay`，2026-12-12T05:05Z）：

```
decayedCount=6  adjudicatedCount=1  totalRecords=31742  freshest=2026-12-11T21:21:31.974Z  groupCount=32
decayed:
  verification-round-record       count=10 lastWrite=2026-12-06T17:53:44.231Z  (rare-by-design)
  suite-recovery-certified        count=40 lastWrite=2026-11-10T03:18:09.876Z  (rare-by-design)
  suite-recovery-accepted         count=66 lastWrite=2026-11-10T03:18:09.877Z  (conditional-on-input)
  suite-recovery-new-regression   count=8  lastWrite=2026-11-07T05:00:15.230Z  (rare-by-design)
  suite-recovery-baseline-exempt  count=26 lastWrite=2026-11-08T09:15:37.061Z  (conditional-on-input)
  suite-recovery-exhausted        count=1  lastWrite=2026-11-06T13:27:15.265Z  (rare-by-design)
adjudicated: catch-up-develop (reviewAfter=2027-01-08T00:00:00.000Z)
```

相对 2026-12-04 的立案读数（7 组）：`catch-up-develop` 已由 commit `912164941` 续期到 `2027-01-08`（本轮不碰它）；`suite-skip` / `suite-rerun-green` / `baseline-red-exempt` 已不在过期集；新进入过期集的是 `verification-round-record`、`suite-recovery-certified`、`suite-recovery-accepted`。下面的 2026-12-04 分析与复核结论保留为历史上下文；当前验收以 AC1–AC6 为准。

**现状读数（2026-12-04，主检出 `/data/home/yale/work/quay`，HEAD `eabb8f153`，分支 `author`）**：
`node --experimental-strip-types plugin/scripts/instrument-decay-check.ts --carrier fan-in-step-trace.jsonl --no-block --json`

```
ok:false evaluated:true decayedCount:7 adjudicatedCount:0 idleWindowExplainedCount:11 healthyCount:0
fan-in-step-trace.jsonl (freshest=2026-12-04T15:12:23.530Z, totalRecords=26037, groupCount=31)
  decayed（7 条 detail 全部 = "adjudication expired at 2026-11-22T00:00:00.000Z — re-review it"）:
    suite-skip                     count=99  lastWrite=2026-11-07T07:38:33.468Z
    catch-up-develop               count=112 lastWrite=2026-10-29T23:56:43.503Z
    suite-rerun-green              count=101 lastWrite=2026-11-06T06:33:27.014Z
    baseline-red-exempt            count=90  lastWrite=2026-11-08T10:32:55.058Z
    suite-recovery-new-regression  count=8   lastWrite=2026-11-07T05:00:15.230Z
    suite-recovery-baseline-exempt count=26  lastWrite=2026-11-08T09:15:37.061Z
    suite-recovery-exhausted       count=1   lastWrite=2026-11-06T13:27:15.265Z
```

（`totalRecords=26037` 与 `wc -l` 的 26882 之差恰为 845 条 `kind:"goal-merge"` 记录 ⇒ `skipKind` 的精确等于过滤生效，读数口径自洽。）

这 7 条的 `adjudicated[]` 声明由 `gap-fan-in-step-trace-rate-stopped-adjudication` 系列落地，`reviewAfter` 一律 `2026-11-22T00:00:00.000Z`；检测器最后一次改动是 `efd7cfa9a`（2026-11-08），到期后无人续期。**过期即回到 `decayed[]` 是设计本身（"裁定不是永久豁免"），它不证明写手腐烂**；本任务要做的是逐组复核声明的成因在今天是否仍成立——成立就以新证据续期，不成立就改按写手/触发修复收口。

**复核结论（2026-12-04 实读，逐组附读数）：7 组全部仍"缺席有解释"，但其中一处证据已过期、一处措辞会误导下一次复核。**

1. **四个 `conditional-on-input` 组**（suite-skip / suite-rerun-green / baseline-red-exempt / suite-recovery-baseline-exempt）：直接执行各自 `conditionCmd`，**四条全部 exit 0** ⇒ 声明的输入条件仍成立、缺席已解释。这些命令读的是载体里的触发输入，不是"本组多久没写"。

2. **`catch-up-develop`（rare-by-design）**：写手 `worker-fan-in.ts:3486-3489`（守卫 `mergeTarget !== "develop"`）原样在场；`git for-each-ref --format='%(refname:short)' refs/heads refs/remotes | grep -cE '(^|/)goal/'` = **0** ⇒ 不存在 `goal/*` 分支，`resolveTaskMergeTarget`（`worker-driver.ts:2685`/`:2701`）必然返回 `develop` ⇒ 该步骤结构上不可达。
   ⚠️ **但 reason 里的证据句现在是假的**：它称"最后一次 goal 落地 2026-10-10T19:27:53Z 之后 goal-merge 执行 0 次"，而载体里 `kind:"goal-merge"` 有 **845** 条、末条 `2026-10-30T00:22:04.943Z`（GOAL-912）——goal-merge 确实执行过。结论不变（goal 并入不是 task fan-in 的 catch-up-develop 路径，且当前无 `goal/*` 分支），但证据句必须换成上面这条可再取假的读数。

3. **`suite-recovery-new-regression`（rare-by-design）**：写手 `worker-fan-in.ts:3970` 在场；触发 = "原并发下通过的文件在更低并发下变红"。末次写入 `2026-11-07T05:00:15.230Z` 之后的恢复阶梯轮次（`2026-11-07T08:35` certified 16、`2026-11-08T09:15` baseline-exempt 16、`2026-11-10T03:18` certified 16、`2026-12-04T02:11` blocked at 16）没有出现一次"原轮通过 → 低并发红"的翻转 ⇒ 触发未发生。

4. **`suite-recovery-exhausted`（rare-by-design）**：写手 `worker-fan-in.ts:3862`，守卫是**原轮并发已在地板**（`recoveryConcurrencySteps` 返回空 / `steps.length === 0`，:3855-3867）。末次写入后仅有的两条字面含 "recovery exhausted at floor concurrency" 的记录都是 `suite-recovery-blocked`：`2026-11-08T09:18:11.292Z`（`originalConcurrency=18`、`steps=[16]`）与 `2026-12-04T02:11:10.850Z`（`originalConcurrency=23`、`steps=[16]`）——两者 `steps` 非空，属于 `certifiedRun === null` 的**另一条**终端分支（"no declared rung produced a complete verdict"），**不是** :3862 的耗尽分支 ⇒ 触发未发生。
   ⚠️ 两处都叫 "exhausted" 但分支不同，reason 应写明这个区分，否则下一次复核仍会把它误判为腐烂。

5. **载体级静默期不解释这 7 组**：`2026-11-10T03:18:10.995Z → 2026-12-04T02:08:48.421Z`（574.84h）解释了 11 个伴生分组（`idleWindowExplained[]`），但这 7 组的末次写入都早于静默起点 24h 以上（最近的 baseline-red-exempt 早 40.76h）⇒ 静默开始前就已 stale，`decayed[]` 的归类合法。

**修法方向**：只改 `plugin/scripts/instrument-decay-check.ts` 的 MANIFEST `adjudicated[]`——为过期集中的每一条刷新 `reviewAfter`（立案时 7 条；2026-12-12 实读 6 条；新值取提交当天起 14–18 天），并改写 `catch-up-develop` 与 `suite-recovery-exhausted` 两条的 `reason`（前者换成可再取的 goal-ref 读数，后者写明两处 "exhausted" 的分支区分）。**不改 Shape B 判定逻辑、不改四个条件命令（今天仍 exit 0）、不加永久豁免开关、不新增机制**："整批 reviewAfter 同时到期"目前是第 1 次，没有发生率读数就不加新的要求（硬规则 12）。

<!-- dedup-ref --> 既有裁定与本任务的 traceability（全部 done，非重复立案）：`gap-fan-in-step-trace-rate-stopped-adjudication`（这批裁定的最初落地）、`gap-instrument-decay-explained-absence-declarations`、`gap-instrument-decay-suite-recovery-groups-unadjudicated`、`gap-instrument-decay-suite-red-blocks-landing-steps-unadjudicated`、`gap-instrument-decay-baseline-red-exempt-unadjudicated`、`gap-instrument-decay-baseline-red-exempt-condition-stale-proxy`、`gap-instrument-decay-suite-rerun-green-condition-misreads-not-evaluated`、`gap-instrument-decay-suite-rerun-green-file-pin-expired`、`gap-instrument-decay-rate-stopped-blind-to-carrier-idle-window`。按硬规则 5b 在当前 HEAD 复核：载体仍暗（`decayedCount=7`、`adjudicatedCount=0`）⇒ done ≠ absent，本次是同一批裁定的**到期续期**，不是重复。

<!-- dedup-ref --> 合并判断 = separate：`task-granularity-advice.ts --touches plugin/scripts/instrument-decay-check.ts --touches plugin/test/instrument-decay-check.test.mjs --json` 的 `peers[]` 为空——无 open 任务 Touches 重叠。

## AC

- [x] AC1（现状复现，机器面）主检出跑 `node --experimental-strip-types plugin/scripts/instrument-decay-check.ts --carrier fan-in-step-trace.jsonl --no-block --json`，断言：`decayedCount === 6`；`decayed[]` 的分组集合恰为 {verification-round-record, suite-recovery-certified, suite-recovery-accepted, suite-recovery-new-regression, suite-recovery-baseline-exempt, suite-recovery-exhausted}；每条 `detail` 匹配 `/adjudication expired at 2026-11-22T00:00:00.000Z/`；`adjudicated[]` 含 `catch-up-develop` 且其 `reviewAfter === "2027-01-08T00:00:00.000Z"`。贴出 `decayed[]` 全文（group/count/lastWrite/detail）、`freshest`、`totalRecords`。判据可假：任一条恢复写入或已续期，读数即改变；若期间确有分组恢复写入，以实跑为准并在 Evidence 写明差异与原因。

- [x] AC2（conditional-on-input 组：直接重跑各自条件）从 MANIFEST 取出当前 6 条过期分组中 `kind === "conditional-on-input"` 的每一条（2026-12-12 实读为 `suite-recovery-accepted`、`suite-recovery-baseline-exempt` 两条），在仓库根逐个 `sh -c` 执行其 `conditionCmd` 并断言 **exit 0**。贴出每条命令与 exit 码/输出。判据可假：任一条件今天 exit≠0 ⇒ 该组“成因已消失”，本条对该组改按写手/触发修复收口，**不得续期**。

- [x] AC3（rare-by-design 组：逐组复核触发是否发生，实读）
  ① **verification-round-record**：贴出 watchdog-killed 的轮次与 spawn-failed 计数，断言最后一次 watchdog kill 早于本组末次写入 `2026-10-14T11:41:51Z`、spawn-failed 全历史 = 0 ⇒ `recordDelegatedRound(force)` 的触发事件没有发生。
  ② **suite-recovery-certified**：断言 `2026-11-10T03:18:09.876Z` 之后没有任何 `suite-recovery-certified` 记录；若恢复轮仍发生，它们都经 `suite-recovery-baseline-exempt` 落地并写 `suite-recovery-accepted`。
  ③ **suite-recovery-new-regression**：断言 `2026-11-07T05:00:15.230Z` 之后没有任何“原并发下通过的文件在更低并发下变红”的记录。
  ④ **suite-recovery-exhausted**：贴出写手 `worker-fan-in.ts` 的 `steps.length === 0` 分支现场；断言末次写入 `2026-11-06T13:27:15.265Z` 之后每一条 reason 含 "recovery exhausted at floor concurrency" 的记录都是 `step:"suite-recovery-blocked"`、`steps` 非空且 `originalConcurrency > 16`，并写明它与 `certifiedRun === null`（"no declared rung produced a complete verdict"）是两条不同分支。
  判据可假：任一条读数改变（出现 certified、出现通过→低并发红、出现原轮并发 ≤16 的耗尽）⇒ 该组转为写手/触发修复，**不得续期**。

- [x] AC4（机制落点）只改 MANIFEST `adjudicated[]` 中当前 6 条过期分组的 `reviewAfter`：新值取**本次提交当天起 14–18 天**（沿既有先例），不早于提交日、不晚于提交日 + 30 天；`suite-recovery-exhausted.reason` 按 AC3④ 写明两条 "exhausted" 分支的区分；若某组在 AC2/AC3 上被判定“成因已消失”，该组**不续期**。**不改 Shape B 判定逻辑、除 `RECOVERY_ACCEPTED_TRIGGER_CMD` 外不改任何 `conditionCmd`（2026-12-12 人裁定方案 A）、不加永久豁免开关、不新增机制、不动已续期的 `catch-up-develop`。** 贴 `git diff`。

- [x] AC5（正负控制：读数不消失 + 过期仍然生效）
  ① 正控制：改动后按墙钟跑同一条 detector 命令，断言 `decayedCount === 0`，且当前 6 组都出现在 `adjudicated[]` 里并带 **与 AC1 相同的 count/lastWrite**（⛔ 不得因“不算腐烂”从读数消失，硬规则 3b）。
  ② 负控制：`--now <新 reviewAfter + 1 天>` 重放同一份载体，断言这 6 组回到 `decayed[]`、detail 点名新的过期时刻，且 `adjudicatedCount` 相应减少——证明续期不是永久白名单。⚠️ 这批判定可能共用同一 `reviewAfter`，所以该时刻还会有其它分组一起过期；断言写成“6 组在其中”，不要写成“`decayed[]` 恰含 6 条”。贴两次 `--json` 的相关字段。

- [x] AC6（回归）`bash scripts/test.sh --for-task gap-instrument-decay-fan-in-step-trace-adjudications-expired` 通过（含 `plugin/test/instrument-decay-check.test.mjs`；其现有的过期负控制用例 `:717` 必须仍绿）；贴 scoped 静态检查与命中文件的 tests/pass/fail。

## DoD

- [x] AC1–AC6 全绿；改动只在 `plugin/scripts/instrument-decay-check.ts`、`plugin/test/instrument-decay-check.test.mjs`（仅当需要补用例时）与 `tasks/<本任务 id>.md`（经 `task_write`）。
- [x] **真实载体读数（不是 fixture 回显）**：AC5① 的 `decayedCount === 0` 由生产 `.quay/fan-in-step-trace.jsonl` 实跑产生，并贴出运行时刻、`freshest`、以及当前 6 组的 count/lastWrite。
- [x] 每组的复核读数落在任务体内（成因 + 今天取到的读数），不靠会话转述。


## Evidence

**2026-12-12 第 2 轮（本会话独立复验；worktree `gap-instrument-decay-fan-in-step-trace-adjudications-expired`，merge develop 后 HEAD `83b2bb59b`；生产载体 `/data/home/yale/work/quay/.quay/fan-in-step-trace.jsonl`，`freshest=2026-12-11T21:21:31.974Z`、`totalRecords=31742`）**

### AC1 — 独立复现（主检出，改动前代码）✅

主检出 `/data/home/yale/work/quay`（仍是改动前版本）实跑 AC1 命令：

```
decayedCount: 6  adjudicatedCount: 1  freshest: 2026-12-11T21:21:31.974Z  totalRecords: 31742
DECAYED verification-round-record        count=10 last=2026-12-06T17:53:44.231Z
DECAYED suite-recovery-certified         count=40 last=2026-11-10T03:18:09.876Z
DECAYED suite-recovery-accepted          count=66 last=2026-11-10T03:18:09.877Z
DECAYED suite-recovery-new-regression    count=8  last=2026-11-07T05:00:15.230Z
DECAYED suite-recovery-baseline-exempt   count=26 last=2026-11-08T09:15:37.061Z
DECAYED suite-recovery-exhausted         count=1  last=2026-11-06T13:27:15.265Z
   六条 detail 全部 = "adjudication expired at 2026-11-22T00:00:00.000Z — re-review it (an adjudication is not a permanent exemption)"
ADJ catch-up-develop reviewAfter=2027-01-08T00:00:00.000Z
```

分组集合恰为 AC1 点名的 6 组、detail 全部匹配 `/adjudication expired at 2026-11-22T00:00:00.000Z/`、`catch-up-develop.reviewAfter === "2027-01-08T00:00:00.000Z"` ⇒ AC1 通过。

### AC2 — 两条条件今天各重跑一次 ❌（字面断言不成立）

与 `evaluateAdjudication` 同一调用面（`spawnSync("sh", ["-c", cmd], { cwd: <主检出> })`，`error=null`、`stderr=""`）：

```
RECOVERY_EXEMPT_TRIGGER_CMD    => exit 0   (suite-recovery-baseline-exempt)
RECOVERY_ACCEPTED_TRIGGER_CMD  => exit 1   (suite-recovery-accepted)
```

`RECOVERY_ACCEPTED_TRIGGER_CMD` 的唯一反例（153 条 `suite-incomplete` 里 1 条等不到终端）：

```json
{"step":"suite-incomplete","task":"gap-codex-skills-pack-parity-and-install-loop","ts":"2026-12-04T04:37:18.714Z","reason":"oom-killed (24)","planned":651,"terminal":651,"missing":0}
```

该 task 在此记录之后 **10 小时内一条** `suite-recovery` / `suite-recovery-blocked` 都没有（下一条同 task 记录是
`2026-12-04T14:41:32.573Z` 的 `merge-develop`）——恢复阶梯一次都没跑，进程在持锁状态下被杀。

⇒ AC2 的字面断言（两条都 exit 0）**不成立**；按其"判据可假"子句，`suite-recovery-accepted` **不得续期**，已按此执行。

### 该组缺席的真实成因（本轮新增读数，说明为何不该续期、也说明条件该长什么样）

`suite-recovery-accepted` 末次写入 `2026-11-10T03:18:09.877Z` 之后的恢复阶梯终端分布：

```
suite-recovery-blocked   : 17
suite-recovery-certified :  0
suite-recovery-accepted  :  0        （同期 suite-incomplete : 18）
```

17 条 blocked 的 reason 一致指向 `static gate failed closed on it0-split-or-commit-check(exit=1) — a deterministic
static-check failure, so lowering the ...`。

⇒ 该组缺席的**真实成因**不是本裁定声明的"阶梯的每一条 `suite-incomplete` 都必然以 accepted/blocked 收尾"
（该命题已被那条被杀轮次取假），而是：**末次写入之后的每一轮阶梯都以 `certifiedRun === null`（blocked）收尾，
没有任何一档给出完整判词 ⇒ 写 accepted 的两条唯一前置分支（certified / baseline-exempt）都没发生**。
这是一条可再取假的触发输入读数，但要落成条件就得改写 `conditionCmd`，而 AC4 明文禁止。

### 为什么 AC5① 因此结构上不可达

`evaluateAdjudication`（`plugin/scripts/instrument-decay-check.ts:1403`）的次序是：`reviewAfter` 过期**先** deny；
未过期**才**跑 `conditionCmd`，exit≠0 再 deny。所以只要条件恒 exit 1，续期无效——上一轮已实跑：把 6 条
`reviewAfter` **全部**改成 `2099-01-01`，`decayedCount` 仍为 **1**，detail 变成
`condition command did not hold (exit 1) — the declared cause is gone; the absence is unexplained`。

⇒ **AC2（不得续期）与 AC5①（`decayedCount === 0`）在 AC4"不改任何 `conditionCmd`"之下不能同时成立。**
这不是缺证据，是任务体的两条 AC 互斥。

### AC3 — 逐项复核 ✅

① **verification-round-record**（本轮复验）：末次写入 `2026-12-06T17:53:44.231Z`，最后一次 watchdog kill
`2026-12-06T17:35:53.080Z`——**早于**末次写入 18 分钟，"最后一次 kill 早于本组末次写入"这一关系成立，
且写手在 kill 之后照写。⚠️ AC 里钉死的 `2026-10-14T11:41:51Z` 是 2026-11-08 立案时的读数，已过期；
原 reason 的"触发事件没有发生"方向也反了（触发确实发生、写手也照写）——reason 已就地改正为**速率**依据
（4 个月 10 次、每次都被记录）。

② **suite-recovery-certified**：`2026-11-10T03:18:09.876Z` 之后本组记录 **0** 条；同期恢复阶梯仍跑 **17** 轮
（`suite-recovery` 17 条、`suite-recovery-blocked` 17 条，末次 `2026-12-11T09:50:53.356Z`）⇒ 机制在跑、
certified 触发未发生。（原 reason 的"7 次 / 7 条"同样是立案时读数，已就地更新。）

③ **suite-recovery-new-regression**：全历史 **8** 条（`2026-10-22T01:41:45.734Z` → `2026-11-07T05:00:15.230Z`）；
末次之后恢复阶梯又跑 17 轮，**没有**再出现"原轮通过 → 低并发红"的翻转 ⇒ 触发未发生。

④ **suite-recovery-exhausted**：写手 `worker-fan-in.ts` 的 `if (steps.length === 0)` 分支在 `:4782`、写本组于 `:4792`。
本组全历史 **1** 条（`2026-11-06T13:27:15.265Z`，`originalConcurrency=16`、`ladder=[64,48,32,16]`）。
该时刻之后 reason 含 `recovery exhausted at floor concurrency` 的记录 **12** 条，**全部是 `step:"suite-recovery-blocked"`**、
`steps` 非空（都是 `[16]`）、`originalConcurrency ∈ {18,22,23,24} > 16` ⇒ 它们属于**另一条**终端分支
（`:4984`，`certifiedRun === null`，"no declared rung produced a complete verdict"），**不是** `:4782` 的
`steps.length === 0` 分支。reason 已按此改写。

### AC4 — 机制落点（`git diff`）✅

`plugin/scripts/instrument-decay-check.ts` 的 `adjudicated[]` 中 **5** 条 `reviewAfter`
`2026-11-22T00:00:00.000Z` → `2026-12-27T00:00:00.000Z`（2026-12-12 起 **15** 天，落在 14–18 天窗口）：
`verification-round-record`、`suite-recovery-certified`、`suite-recovery-new-regression`、
`suite-recovery-baseline-exempt`、`suite-recovery-exhausted`。
`suite-recovery-accepted` **未续期**（AC2 命中）；`catch-up-develop`（2027-01-08）未动；
Shape B 判定逻辑、`conditionCmd`、`ConditionKind` 全部未改；未加任何开关。

### AC5 — ① 红 ❌（② 依赖 ①，不单独记绿）

改动后按墙钟实跑（`--root /data/home/yale/work/quay`）：

```
ok=false  decayedCount=1  adjudicatedCount=6
DECAYED: suite-recovery-accepted | adjudication expired at 2026-11-22T00:00:00.000Z — re-review it
ADJ: verification-round-record      reviewAfter=2026-12-27T00:00:00.000Z  count=10 last=2026-12-06T17:53:44.231Z
ADJ: catch-up-develop               reviewAfter=2027-01-08T00:00:00.000Z  count=112 last=2026-10-29T23:56:43.503Z
ADJ: suite-recovery-certified       reviewAfter=2026-12-27T00:00:00.000Z  count=40 last=2026-11-10T03:18:09.876Z
ADJ: suite-recovery-new-regression  reviewAfter=2026-12-27T00:00:00.000Z  count=8  last=2026-11-07T05:00:15.230Z
ADJ: suite-recovery-baseline-exempt reviewAfter=2026-12-27T00:00:00.000Z  count=26 last=2026-11-08T09:15:37.061Z
ADJ: suite-recovery-exhausted       reviewAfter=2026-12-27T00:00:00.000Z  count=1  last=2026-11-06T13:27:15.265Z
```

5 条续期组仍以原 count/lastWrite 出现在 `adjudicated[]`（未因"不算腐烂"消失）；残留的 1 条是 AC2 判定
**不得续期**的 `suite-recovery-accepted`。

### AC6 — 回归（本轮实跑）✅

工作树内先跑 `build-dist`（quay + quay-native）+ `sync-vendor --sync-dist`：

`bash scripts/test.sh --for-task gap-instrument-decay-fan-in-step-trace-adjudications-expired --allow-thin` ⇒ **exit 0**

```
ℹ tests 80  ℹ pass 80  ℹ fail 0  ℹ duration_ms 4899.359227
```

scoped 静态检查全部 PASS（`it0-split-or-commit-check-changed`、`test-framework-policy-check`、
`test-group-downgrade-check`、`test-isolation-check`、`tmp-leak-pairing-check`、`test-impl-census-check`、
`checked-in-write-check`、`task-contract-check`、`malformed-task-check`、`touches-one-entry-one-path-check`、
`concurrency-literal-check`、`target-identity-literal-check`、`worktree-namespace-literal-check`、
`serve-binding-literal-check`、`registry-path-literal-check`、`task-file-bypass-check`、`suite-slot-ssot-check`、
`suite-bucket-reattr-ratchet-check`）。

`anti-drift-touches-check --merge-target develop` ⇒ `ANTI-DRIFT OK: 2 actual file(s), all within declared Touches (3 glob(s))`。

⚠️ 环境读数（非本任务缺陷，记录备查）：`scripts/test.sh` 头部打出
`refresh-worktree-quay.sh failed (exit 3)` —— `SNAPSHOT OVER BOUND — 782672958 bytes > REFRESH_SNAPSHOT_MAX_BYTES=536870912`，
生产 `.quay` 里某个未列入 `REFRESH_SNAPSHOT_EXCLUDE` 的载体在撑大快照。本轮不阻塞（suite exit 0），
但会让后续 worktree 的 suite 环境变红。

### 与任务体的偏差（如实记录）

- 原 reason 里 `verification-round-record`、`suite-recovery-certified`、`suite-recovery-new-regression`
  三条钉死的读数已过期（分别停在 2026-10-14 / 2026-10-21 / 立案日）。任务标题要求"修正过期证据"
  （硬规则 5b：修一处 ≠ 只修被报出来的那一个），故一并就地改正；AC4 的枚举只点名了
  `suite-recovery-exhausted.reason`，这里多改了两条，请在评审时确认。
- 存档段（`.quay/archive/verification-round.jsonl/*.gz`）是"全历史"读数的**必需**来源：当前段只有 66 轮（约 1 天），
  只看当前段会把"watchdog 全历史 = 0"误报为真（硬规则 5）。
- AC1/AC3 里钉死的日期（`2026-10-14T11:41:51Z` 等）**未改任务体**（那属于改验收定义）；已在上面就地说明它们已过期、
  以及今天真正成立的关系读数。

### 需要人裁定（两条路，二选一；本轮不自行选择）

- **(A) 修 `RECOVERY_ACCEPTED_TRIGGER_CMD`**（突破 AC4 的"不改任何 `conditionCmd`"）：把条件从"每条 incomplete 都必须等到终端"
  改成**下游写手不变式**——"自本组末次写入以来，每一条 `suite-recovery-certified` / `suite-recovery-baseline-exempt`
  都必须被同 task 的 `suite-recovery-accepted` 跟随"（这两条正是写 accepted 的唯一前置分支）。它仍能取假
  （accepted 写手腐烂时立即失败），但不再把"轮次被杀、阶梯一次都没跑"误判为腐烂。改完两条条件都 exit 0 ⇒ 续期合法 ⇒ AC5① 可达。
- **(B) 认账现状**（本任务当前的落地形态）：`suite-recovery-accepted` 留在 `decayed[]`——这是**仪器在说真话**
  （它声明的成因确实不成立），把 `conditionCmd` 的修正拆成独立任务；同时把 AC5① 的期望读数改成 `decayedCount === 1`
  并点名残留组。

⛔ 本轮**未**自行选择：改 `conditionCmd` 是"放宽一条判定"，只能由人/作者决定；把 AC5① 的数字从 `0` 改成 `1`
是改验收定义，同样只能由作者改。


## Touches

- plugin/scripts/instrument-decay-check.ts
- plugin/test/instrument-decay-check.test.mjs
- tasks/gap-instrument-decay-fan-in-step-trace-adjudications-expired.md

## Dark Axis

- 该轴仍暗，理由：本任务只改 MANIFEST `adjudicated[]` 的 `reviewAfter` 与两段 `reason` 文本（必要时补测试夹具），不新增依赖、环或模块，无 L_D/L_G 读数可采。

## Needs-Human

**执行 2026-12-04T15:52:23.997Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：unsatisfiableUnannotatedAc=[AC4（机制落点）只改 MANIFEST `adjudicated[]`：把 7 条 `reviewAfter` 续期到新日期（晚于落地时刻、不晚于落地后 30 天）；`catch-up-develop.reason` 的证据句换成 AC3① 的 goal-ref 读数；`suite-recovery-exhausted.reason` 写明 `steps.length === 0`（:3859）与 `certifiedRun === null`（blocked 的 "no declared rung produced a complete verdict"）是两条不同分支。**不改 Shape B 判定逻辑、不改四个 `conditionCmd`、不加永久豁免开关、不新增机制。** 贴 `git diff`。]（连续 3 轮被结构上不可派的拦截挡住 ⇒ 作者/人改写；⛔ 不派 fix worker）

## Needs-Human

**执行 2026-12-06T13:28:38.223Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：unsatisfiableUnannotatedAc=[AC4（机制落点）只改 MANIFEST `adjudicated[]`：把 7 条 `reviewAfter` 续期到新日期（晚于落地时刻、不晚于落地后 30 天）；`catch-up-develop.reason` 的证据句换成 AC3① 的 goal-ref 读数；`suite-recovery-exhausted.reason` 写明 `steps.length === 0`（:3859）与 `certifiedRun === null`（blocked 的 "no declared rung produced a complete verdict"）是两条不同分支。**不改 Shape B 判定逻辑、不改四个 `conditionCmd`、不加永久豁免开关、不新增机制。** 贴 `git diff`。]（连续 3 轮被结构上不可派的拦截挡住 ⇒ 作者/人改写；⛔ 不派 fix worker）
## 2026-12-12 重发

- 重写原因：AC1/AC3/AC5 的期望读数停在 2026-12-04 的 7 组；今天实读 6 组且组成变化（见开头现状更新）。AC4 去掉被判为不可派的长句（`judgeUnsatisfiableUnannotatedAc`）。
- 停车记录：下面的两条 `## Needs-Human` 保留为历史；`needs-human-parking-recheck` 今天判 `parking-reason-stale`（`unsatisfiableUnannotatedAc` 在当前 body 上 clean）。
- 本次重发只做复核与续期，不新增机制。

## Blocker

**2026-12-12T05:27:18.280Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 4/9，剩余未勾 5）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：113eed47-c292-4a40-acaa-c63a9e9a30de


## Needs-Human

**执行 2026-12-12T14:20:00Z — AC 集互斥（AC2 与 AC5① 不能同时成立），等作者/人裁定**

- 阻碍原因：AC-SET-CONFLICT——不是"不可派"，也不是写手腐烂。`RECOVERY_ACCEPTED_TRIGGER_CMD` 今天 **exit 1**
  ⇒ AC2 判该组不得续期；而 AC5① 要求 `decayedCount === 0` 且 6 组都在 `adjudicated[]`；AC4 又明文禁止改任何
  `conditionCmd`。已实跑证明续期无效（6 条全设 2099 年仍 `decayedCount=1`）。
- 已完成且可保留：5 条续期到 `2026-12-27T00:00:00.000Z` + 3 条 reason 的过期读数就地改正 +
  `suite-recovery-exhausted.reason` 的两分支区分；AC1/AC3/AC4/AC6 绿；scoped 门 80/80 绿；anti-drift OK（0 越界）。
  分支 `task/gap-instrument-decay-fan-in-step-trace-adjudications-expired` 与 worktree 原样保留（已 merge develop）。
- 需要的裁定：见上面 `## Evidence` 末节 (A) / (B)。

## Human Ruling（2026-12-12）

**裁定：方案 A —— 修 `RECOVERY_ACCEPTED_TRIGGER_CMD`，不认账现状。**

- 本裁定**授权**执行者修改 `plugin/scripts/instrument-decay-check.ts` 中 `RECOVERY_ACCEPTED_TRIGGER_CMD` 这一条 `conditionCmd`（其余条件命令、Shape B 判定逻辑一律不动）。新条件为**下游写手不变式**：「每一条 `suite-recovery-certified` / `suite-recovery-baseline-exempt` 记录，都必须被同 task、时间在其之后的 `suite-recovery-accepted` 跟随」。
- 已在本会话对生产载体干跑该不变式：`pre=66 acc=66 unmatchedGlobal=0 unmatchedWindow=0` ⇒ 新条件今天 exit 0（不是换一个恒假条件）。
- 必带负控：删掉/篡改一条 accepted（或让一条 exempt 缺 accepted）⇒ 条件 exit 1。
- AC4 原文「不改任何 `conditionCmd`」按本裁定**收窄为**「除 `RECOVERY_ACCEPTED_TRIGGER_CMD` 外不改任何 `conditionCmd`」；其余禁令不变（不加永久豁免开关、不新增机制、不动 `catch-up-develop`）。
- AC2 仍按原字面执行（修完后两条 conditional-on-input 条件都必须 exit 0）；AC5① 期望不变（`decayedCount === 0`），现在可达。
- 分支 `task/gap-instrument-decay-fan-in-step-trace-adjudications-expired` 上的 5 条续期（到 `2026-12-27T00:00:00.000Z`）与 3 条 reason 改正保留，merge develop 后继续。

### 2026-12-12 第 3 轮（人裁定方案 A 落地；worktree 合并 develop 后从 `50a38af23` 起）

**裁定 → 实现**：`RECOVERY_ACCEPTED_TRIGGER_CMD` 由「每条 `suite-incomplete` 都必须等到 accepted/blocked」
改为下游写手不变式「每一条 `suite-recovery-certified` / `suite-recovery-baseline-exempt` 记录，都必须被
**同 task、时间不早于它**的 `suite-recovery-accepted` 跟随」；`pre.length === 0` ⇒ exit 1（fail-closed，
⛔ 不是静默豁免）。⏱ 比较用 `>=` 不用 `>`：生产载体 66 条前置里只有 **28** 条严格晚于对应 accepted，
其余 38 条同毫秒——严格大于会把 38 条合法配对误判成缺失（本地读数 `pre=66 acc=66 bad(>=)=0 matched(>)=28`）。

#### AC2 — 两条 conditional-on-input 条件今天各重跑一次 ✅

与 `evaluateAdjudication` 同一调用面（`spawnSync("sh", ["-c", cmd], { cwd: "/data/home/yale/work/quay" })`）：

```
suite-recovery-baseline-exempt  RECOVERY_EXEMPT_TRIGGER_CMD   => exit 0  stderr=""
suite-recovery-accepted         RECOVERY_ACCEPTED_TRIGGER_CMD => exit 0  stderr=""
```

`RECOVERY_ACCEPTED_TRIGGER_CMD`（按裁定改写后的全文）：

```
node -e 'const fs=require("fs");const R=[];for(const l of fs.readFileSync(".quay/fan-in-step-trace.jsonl","utf8").split("\n")){if(!l.trim())continue;let r;try{r=JSON.parse(l)}catch{continue}if(r.kind==="goal-merge")continue;R.push(r)}const pre=R.filter(r=>r.ts&&(r.step==="suite-recovery-certified"||r.step==="suite-recovery-baseline-exempt"));if(pre.length===0)process.exit(1);const acc=R.filter(r=>r.step==="suite-recovery-accepted"&&r.ts);let bad=0;for(const p of pre)if(!acc.some(a=>a.task===p.task&&a.ts>=p.ts))bad++;process.exit(bad===0?0:1)'
```

`RECOVERY_EXEMPT_TRIGGER_CMD`（**未改**，本轮只重跑）：

```
node -e 'const fs=require("fs");const R=[];for(const l of fs.readFileSync(".quay/fan-in-step-trace.jsonl","utf8").split("\n")){if(!l.trim())continue;let r;try{r=JSON.parse(l)}catch{continue}if(r.kind==="goal-merge")continue;R.push(r)}const acc=R.filter(r=>r.step==="suite-recovery-accepted"&&r.ts);if(acc.length===0)process.exit(1);let bad=0;for(const a of acc){let prev=null;for(const r of R)if(r.step==="suite-incomplete"&&r.task===a.task&&r.ts&&r.ts<a.ts&&(!prev||r.ts>prev))prev=r.ts;if(prev===null){bad++;continue}if(!R.some(r=>r.task===a.task&&r.ts&&r.ts>=prev&&r.ts<=a.ts&&(r.step==="suite-recovery-certified"||r.step==="suite-recovery-baseline-exempt")))bad++}process.exit(bad===0?0:1)'
```

#### 新条件的负控制（人裁定「必带负控」）✅

在生产载体的**副本**上跑四个臂（`/tmp/ac5-accepted-neg-*/.quay/fan-in-step-trace.jsonl`，cwd = 副本根）：

```
arm0 原样                                            => exit 0
arm1 删掉一条 suite-recovery-accepted                => exit 1
arm2 篡改一条 certified/exempt 的 task（下游找不到） => exit 1
arm3 复原                                            => exit 0
```

⇒ 新条件不是恒真：去掉一条下游 accepted、或让一条前置认证配不上同 task 的 accepted，立即取假。

#### AC5① — 正控制（墙钟，生产载体 `/data/home/yale/work/quay/.quay/fan-in-step-trace.jsonl`）✅

运行时刻 `2026-12-12T09:36:43Z`（`--root /data/home/yale/work/quay`，无 `--now` ⇒ 墙钟）：

```
decayedCount=0  adjudicatedCount=7  healthyCount=1  freshest=2026-12-12T09:33:51.038Z  totalRecords=32078
ADJ verification-round-record        reviewAfter=2026-12-27T00:00:00.000Z  count=10 last=2026-12-06T17:53:44.231Z
ADJ catch-up-develop                 reviewAfter=2027-01-08T00:00:00.000Z  count=112 last=2026-10-29T23:56:43.503Z  condition.exitCode=0
ADJ suite-recovery-certified         reviewAfter=2026-12-27T00:00:00.000Z  count=40 last=2026-11-10T03:18:09.876Z
ADJ suite-recovery-accepted          reviewAfter=2026-12-27T00:00:00.000Z  count=66 last=2026-11-10T03:18:09.877Z  condition.exitCode=0
ADJ suite-recovery-new-regression    reviewAfter=2026-12-27T00:00:00.000Z  count=8  last=2026-11-07T05:00:15.230Z
ADJ suite-recovery-baseline-exempt   reviewAfter=2026-12-27T00:00:00.000Z  count=26 last=2026-11-08T09:15:37.061Z  condition.exitCode=0
ADJ suite-recovery-exhausted         reviewAfter=2026-12-27T00:00:00.000Z  count=1  last=2026-11-06T13:27:15.265Z
```

6 组的 count/lastWrite 与 AC1 读数逐一相同（⛔ 未因「不算腐烂」从读数消失，硬规则 3b）；`decayedCount === 0` 达成。

#### AC5② — 负控制（`--now 2026-12-28T00:00:00.000Z` 重放同一份生产载体）✅

```
decayedCount=6  adjudicatedCount=1        （adjudicated 只剩 catch-up-develop）
DECAYED verification-round-record      | adjudication expired at 2026-12-27T00:00:00.000Z — re-review it (an adjudication is not a permanent exemption)
DECAYED suite-recovery-certified       | adjudication expired at 2026-12-27T00:00:00.000Z — re-review it (…)
DECAYED suite-recovery-accepted        | adjudication expired at 2026-12-27T00:00:00.000Z — re-review it (…)
DECAYED suite-recovery-new-regression  | adjudication expired at 2026-12-27T00:00:00.000Z — re-review it (…)
DECAYED suite-recovery-baseline-exempt | adjudication expired at 2026-12-27T00:00:00.000Z — re-review it (…)
DECAYED suite-recovery-exhausted       | adjudication expired at 2026-12-27T00:00:00.000Z — re-review it (…)
```

6 组全部回到 `decayed[]`、detail 点名新过期时刻 `2026-12-27T00:00:00.000Z`，`adjudicatedCount` 7→1
⇒ 续期不是永久白名单。

#### AC4 — 机制落点（最终 `git diff`）✅

`git diff develop...HEAD -- plugin/scripts/instrument-decay-check.ts`：

- **6** 条 `reviewAfter`：`2026-11-22T00:00:00.000Z` → `2026-12-27T00:00:00.000Z`（2026-12-12 起 **15** 天，落在 14–18 天窗口）
  —— `verification-round-record`、`suite-recovery-certified`、`suite-recovery-accepted`、
  `suite-recovery-new-regression`、`suite-recovery-baseline-exempt`、`suite-recovery-exhausted`。
- **1** 条 `conditionCmd`：`suite-recovery-accepted` 用的 `RECOVERY_ACCEPTED_TRIGGER_CMD`（`## Human Ruling` 明确授权，
  且 AC4 原文已按该裁定收窄为「除它之外不改任何 `conditionCmd`」）；`suite-recovery-accepted.reason` 同步改写，
  写明新不变式 + 旧条件为何退役。
- **未动**：`catch-up-develop`（2027-01-08）、Shape B 判定逻辑、其余 3 条 `conditionCmd`、`ConditionKind`；
  未加永久豁免开关、未新增机制。

#### AC6 — 回归（新代码重跑）✅

工作树内先 `build-dist`（quay + quay-native）+ `sync-vendor --sync-dist`（首次 scoped gate 报
`PREBUILT_DIST_STALE`，重建后通过），然后
`bash scripts/test.sh --for-task gap-instrument-decay-fan-in-step-trace-adjudications-expired --allow-thin` ⇒ **exit 0**：

```
ℹ tests 82  ℹ pass 82  ℹ fail 0  ℹ duration_ms 4531.236975
```

（较上轮 80 条 +2：新增负控制 ⑧ 与正控制 ⑨。）scoped 静态检查全部 PASS
（`superseded-capability-check`、`mirror-pair-drift-check`、`serve-binding-literal-check`、
`repo-root-derivation-check`、`test-framework-policy-check`、`test-group-downgrade-check`、
`test-isolation-check`、`tmp-leak-pairing-check`、`test-impl-census-check`、`task-contract-check`、
`malformed-task-check`、`touches-one-entry-one-path-check`、`concurrency-literal-check`、
`target-identity-literal-check`、`worktree-namespace-literal-check`、`registry-path-literal-check`、
`task-file-bypass-check`、`suite-slot-ssot-check`、`suite-bucket-reattr-ratchet-check` 等）。

⚠️ `it0-split-or-commit-check --changed` 本轮报 **NOT-EVALUATED**（"no task file in this delta (base develop)"）
——按硬规则 3b 这**不是 PASS**；全量档的整库注册仍由 full-suite gate 跑。

#### 测试面的改动（如实记录）

- 负控制 ④ 原本靠「incomplete 等不到终端」让 `suite-recovery-accepted` 取假；裁定收窄条件后这条路不再成立，
  故给它注入 `exemptWithoutAccepted`（一条认证前置缺下游 accepted），使三组仍全部回到 `decayed[]`。
- 新增负控制 ⑧（一条认证前置没有下游 accepted ⇒ 只有 `suite-recovery-accepted` 回到 `decayed[]`）。
- 新增正控制 ⑨（同毫秒落盘的 exempt+accepted 必须算配对）——防有人把 `>=` 收紧成 `>` 之后 38/66 条合法配对变恒红。