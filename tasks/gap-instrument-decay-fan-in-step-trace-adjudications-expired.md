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

- [ ] AC2（conditional-on-input 组：直接重跑各自条件）从 MANIFEST 取出当前 6 条过期分组中 `kind === "conditional-on-input"` 的每一条（2026-12-12 实读为 `suite-recovery-accepted`、`suite-recovery-baseline-exempt` 两条），在仓库根逐个 `sh -c` 执行其 `conditionCmd` 并断言 **exit 0**。贴出每条命令与 exit 码/输出。判据可假：任一条件今天 exit≠0 ⇒ 该组"成因已消失"，本条对该组改按写手/触发修复收口，**不得续期**。

- [x] AC3（rare-by-design 组：逐组复核触发是否发生，实读）
  ① **verification-round-record**：贴出 watchdog-killed 的轮次与 spawn-failed 计数，断言最后一次 watchdog kill 早于本组末次写入 `2026-10-14T11:41:51Z`、spawn-failed 全历史 = 0 ⇒ `recordDelegatedRound(force)` 的触发事件没有发生。
  ② **suite-recovery-certified**：断言 `2026-11-10T03:18:09.876Z` 之后没有任何 `suite-recovery-certified` 记录；若恢复轮仍发生，它们都经 `suite-recovery-baseline-exempt` 落地并写 `suite-recovery-accepted`。
  ③ **suite-recovery-new-regression**：断言 `2026-11-07T05:00:15.230Z` 之后没有任何"原并发下通过的文件在更低并发下变红"的记录。
  ④ **suite-recovery-exhausted**：贴出写手 `worker-fan-in.ts` 的 `steps.length === 0` 分支现场；断言末次写入 `2026-11-06T13:27:15.265Z` 之后每一条 reason 含 "recovery exhausted at floor concurrency" 的记录都是 `step:"suite-recovery-blocked"`、`steps` 非空且 `originalConcurrency > 16`，并写明它与 `certifiedRun === null`（"no declared rung produced a complete verdict"）是两条不同分支。
  判据可假：任一条读数改变（出现 certified、出现通过→低并发红、出现原轮并发 ≤16 的耗尽）⇒ 该组转为写手/触发修复，**不得续期**。

- [x] AC4（机制落点）只改 MANIFEST `adjudicated[]` 中当前 6 条过期分组的 `reviewAfter`：新值取**本次提交当天起 14–18 天**（沿既有先例），不早于提交日、不晚于提交日 + 30 天；`suite-recovery-exhausted.reason` 按 AC3④ 写明两条 "exhausted" 分支的区分；若某组在 AC2/AC3 上被判定“成因已消失”，该组**不续期**。**不改 Shape B 判定逻辑、不改任何 `conditionCmd`、不加永久豁免开关、不新增机制、不动已续期的 `catch-up-develop`。** 贴 `git diff`。

- [ ] AC5（正负控制：读数不消失 + 过期仍然生效）
  ① 正控制：改动后按墙钟跑同一条 detector 命令，断言 `decayedCount === 0`，且当前 6 组都出现在 `adjudicated[]` 里并带 **与 AC1 相同的 count/lastWrite**（⛔ 不得因“不算腐烂”从读数消失，硬规则 3b）。
  ② 负控制：`--now <新 reviewAfter + 1 天>` 重放同一份载体，断言这 6 组回到 `decayed[]`、detail 点名新的过期时刻，且 `adjudicatedCount` 相应减少——证明续期不是永久白名单。⚠️ 这批判定可能共用同一 `reviewAfter`，所以该时刻还会有其它分组一起过期；断言写成“6 组在其中”，不要写成“`decayed[]` 恰含 6 条”。贴两次 `--json` 的相关字段。

- [x] AC6（回归）`bash scripts/test.sh --for-task gap-instrument-decay-fan-in-step-trace-adjudications-expired` 通过（含 `plugin/test/instrument-decay-check.test.mjs`；其现有的过期负控制用例 `:717` 必须仍绿）；贴 scoped 静态检查与命中文件的 tests/pass/fail。

## DoD

- [ ] AC1–AC6 全绿；改动只在 `plugin/scripts/instrument-decay-check.ts`、`plugin/test/instrument-decay-check.test.mjs`（仅当需要补用例时）与 `tasks/<本任务 id>.md`（经 `task_write`）。
- [ ] **真实载体读数（不是 fixture 回显）**：AC5① 的 `decayedCount === 0` 由生产 `.quay/fan-in-step-trace.jsonl` 实跑产生，并贴出运行时刻、`freshest`、以及当前 6 组的 count/lastWrite。
- [ ] 每组的复核读数落在任务体内（成因 + 今天取到的读数），不靠会话转述。

## Evidence

**2026-12-12 复核（worktree `gap-instrument-decay-fan-in-step-trace-adjudications-expired`，commit `7c786610b`，生产载体 `/data/home/yale/work/quay/.quay/fan-in-step-trace.jsonl`）**

### AC2 — 一条条件今天 exit≠0（本条的"判据可假"命中）

| 组 | conditionCmd | exit |
|---|---|---|
| `suite-recovery-baseline-exempt` | `RECOVERY_EXEMPT_TRIGGER_CMD` | **0** |
| `suite-recovery-accepted` | `RECOVERY_ACCEPTED_TRIGGER_CMD` | **1** |

两条都用与 `evaluateAdjudication` 相同的调用面（`spawnSync("sh", ["-c", cmd], {cwd: <main checkout>})`）实跑，`error=null`、`stderr=""`。

`RECOVERY_ACCEPTED_TRIGGER_CMD` 的反例只有一条（153 条 `suite-incomplete` 里 1 条等不到终端）：

```
{"event":"step-end","step":"suite-incomplete","task":"gap-codex-skills-pack-parity-and-install-loop",
 "runId":"wk-prod-anchor","ts":"2026-12-04T04:37:18.714Z","epoch":1796359038,"exit":1,"ok":false,
 "reason":"oom-killed (24)","planned":651,"terminal":651,"missing":0,"oomKill":24,"files":[],"durationMs":0}
```

现场（`.quay/fan-in-gap-codex-skills-pack-parity-and-install-loop-wk-prod-anchor.log`）显示该轮在写出这条
`suite-incomplete` 之后**再没有任何记录**（下一条同 task 记录是 10 小时后的 `2026-12-04T14:41:32.572Z`），
整条恢复阶梯一次都没跑（0 条 `suite-recovery` / `suite-recovery-blocked`）——进程在持锁状态下被杀。
**结论：声明的成因（"阶梯的每一条 incomplete 都必然以 accepted/blocked 收尾"）是假的**，它无法把
"恢复轮卡住"与"进程被杀"区分开（硬规则 3b 的同形问题）。按 AC2，该组**不续期**。

### AC3 — 四组 rare-by-design 实读

① **verification-round-record**：源 = `.quay/verification-round.jsonl` 当前段（66 轮，2026-12-11T02:55→21:15）
∪ `.quay/archive/verification-round.jsonl/*.gz`（6 段，2026-08-12 起共 **3620** 轮）。
**watchdog-killed 全历史 10 轮，spawn-failed 0 轮**。最后一条 watchdog kill 是
`2026-12-06T17:35:53.080Z`（task `gap-ac56-single-mutator-carrier-stale-and-no-root-latch`），
而本组末次写入是 `2026-12-06T17:53:44.231Z`——**紧随其后 18 分钟**。
⚠️ 与 AC 里钉死的 `2026-10-14T11:41:51Z` 不同：那句是 2026-11-08 立案时的读数，已过期；
且原 reason 的结论"触发事件没有发生"**方向反了**（触发确实发生、写手也照写）。
真正成立的 rare-by-design 依据是**速率**：4 个月 10 次、每次都被记录。已在 reason 里就地改正。

② **suite-recovery-certified**：`2026-11-10T03:18:09.876Z` 之后 `suite-recovery-certified` 记录 **0** 条；
同期恢复阶梯仍跑 **17** 轮（`suite-recovery` 17 条、`suite-recovery-blocked` 17 条，末次
`2026-12-11T09:50:53.356Z`），全部经 baseline-exempt / blocked 收尾 ⇒ 恢复机制在跑、certified 触发未发生。
（原 reason 的"7 次 / 7 条"同样是立案时读数，已就地更新。）

③ **suite-recovery-new-regression**：全历史 **8** 条
（`2026-10-22T01:41:45.734Z` → `2026-11-07T05:00:15.230Z`）；末次之后恢复阶梯又跑 17 轮，
**没有**再出现一次"原轮通过 → 低并发红"的翻转 ⇒ 触发未发生。（原 reason 写"全历史 1 条"，已更新。）

④ **suite-recovery-exhausted**：写手 `worker-fan-in.ts` 的 `if (steps.length === 0)` 分支在 `:4782`，
写 `suite-recovery-exhausted` 于 `:4792`。本组全历史 **1** 条：
`2026-11-06T13:27:15.265Z`，`originalConcurrency=16`、`ladder=[64,48,32,16]`。
该时刻之后载体里 reason 含 `recovery exhausted at floor concurrency` 的记录 **12** 条，
**全部是 `step:"suite-recovery-blocked"`**、`steps` 非空（都是 `[16]`）、
`originalConcurrency ∈ {18,22,23,24} > 16` ⇒ 它们属于**另一条**终端分支
（`:4984`，`certifiedRun === null`，"no declared rung produced a complete verdict"），
**不是** `:4782` 的 `steps.length === 0` 分支。reason 已按此改写。

### AC4 — 机制落点（`git diff`）

`plugin/scripts/instrument-decay-check.ts`：`adjudicated[]` 里 **5** 条 `reviewAfter`
`2026-11-22T00:00:00.000Z` → `2026-12-27T00:00:00.000Z`（提交日 2026-12-12 起 **15** 天，
落在 14–18 天窗口内）：`verification-round-record`、`suite-recovery-certified`、
`suite-recovery-new-regression`、`suite-recovery-baseline-exempt`、`suite-recovery-exhausted`。
`suite-recovery-accepted` **未续期**（AC2 命中）。`catch-up-develop`（2027-01-08）未动。
Shape B 判定逻辑、`conditionCmd`、`ConditionKind` 全部未改；未加任何开关。

### AC5 — ① 未达成（本任务因此不可 done）

改动后按墙钟实跑（`--root /data/home/yale/work/quay`）：

```
ok=false  decayedCount=1  adjudicatedCount=6
  DECAYED: suite-recovery-accepted | adjudication expired at 2026-11-22T00:00:00.000Z — re-review it
  ADJ: verification-round-record      reviewAfter=2026-12-27T00:00:00.000Z
  ADJ: catch-up-develop               reviewAfter=2027-01-08T00:00:00.000Z
  ADJ: suite-recovery-certified       reviewAfter=2026-12-27T00:00:00.000Z
  ADJ: suite-recovery-new-regression  reviewAfter=2026-12-27T00:00:00.000Z
  ADJ: suite-recovery-baseline-exempt reviewAfter=2026-12-27T00:00:00.000Z
  ADJ: suite-recovery-exhausted       reviewAfter=2026-12-27T00:00:00.000Z
```

**AC5① 的 `decayedCount === 0` 在结构上不可达**（不是"还没续期"）：把 6 条 `reviewAfter`
**全部**改成 `2099-01-01` 后实跑，`decayedCount` 仍是 **1**，detail 变成
`condition command did not hold (exit 1) — the declared cause is gone; the absence is unexplained`。
`evaluateAdjudication` 在 `reviewMs <= nowMs` 之后还会跑 `conditionCmd`，exit≠0 一律 deny，
**续期对 `suite-recovery-accepted` 不起作用**。

⇒ AC2（"该组不得续期"）与 AC5①（"decayedCount === 0"）在本读数下**互斥**。
AC4 又禁止改 `conditionCmd`。三条约束不能同时满足，需要人裁定走哪条路：

- **(A)** 修 `RECOVERY_ACCEPTED_TRIGGER_CMD`，把"进程被杀、阶梯一次都没跑"的轮次与"阶梯卡住"分开
  （例如：该 task 上 incomplete 之后**连一条** `suite-recovery` 降档记录都没有 ⇒ 判为轮次中断，
  不是写手腐烂）。这会突破 AC4 的"不改任何 conditionCmd"，但那是当前唯一能同时满足 AC2 与 AC5① 的形。
- **(B)** 接受 `suite-recovery-accepted` 停在 `decayed[]`（本任务的现状），把它转成写手/触发修复的独立任务。

### AC6 — 回归

`bash scripts/test.sh --for-task gap-instrument-decay-fan-in-step-trace-adjudications-expired --allow-thin`：

```
ℹ tests 80
ℹ pass 80
ℹ fail 0
ℹ duration_ms 5444.827886
```

（工作树内先跑 `build-dist` + `sync-vendor --sync-dist` 产出 `PREBUILT_DIST`。）
现有过期负控制用例 `:1258`（墙钟未钉死）与钉死孪生臂 `:1295` 均绿——
它按生产 `reviewAfter` 现算 expired/live 两臂，不硬编码日期，所以续期不破它。
scoped 静态检查（Touches / concurrency-literal / test-group-downgrade / test-file-snapshot）全部 PASS；
`anti-drift-touches-check` OK（0 越界文件）。

### 与任务体的偏差（如实记录）

- 原 reason 里 `verification-round-record`、`suite-recovery-certified`、`suite-recovery-new-regression`
  三条**钉死的读数已过期**（分别停在 2026-10-14 / 2026-10-21 / 立案日）。任务标题要求"修正过期证据"
  （硬规则 5b：修一处 ≠ 只修被报出来的那一个），故一并就地改正；AC4 的枚举只点名了
  `suite-recovery-exhausted.reason`，这里多改了两条，请在评审时确认。
- 存档段（`.quay/archive/verification-round.jsonl/*.gz`）是"全历史"读数的**必需**来源：
  当前段只有 66 轮（约 1 天）。只看当前段会把"watchdog 全历史 = 0"误报为真（硬规则 5）。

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
- 停车记录：上面的两条 `## Needs-Human` 保留为历史；`needs-human-parking-recheck` 今天判 `parking-reason-stale`（`unsatisfiableUnannotatedAc` 在当前 body 上 clean）。
- 本次重发只做复核与续期，不新增机制。

## Blocker

**2026-12-12T05:27:18.280Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 4/9，剩余未勾 5）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：113eed47-c292-4a40-acaa-c63a9e9a30de

## Needs-Human

**执行 2026-12-12T14:0x:xx — AC2/AC5① 互斥（第 3 次；这次是 AC 之间的真冲突，不是不可派）**

- 阻碍原因：`suite-recovery-accepted` 的 `RECOVERY_ACCEPTED_TRIGGER_CMD` 今天 **exit 1**（反例：`2026-12-04T04:37:18.714Z` 那条 `oom-killed (24)` 的 `suite-incomplete` 之后再无终端记录——该轮进程在持锁状态下被杀，恢复阶梯一次都没跑）。AC2 因此判"成因已消失 ⇒ 不得续期"，而 AC5① 要求 `decayedCount === 0`。已实跑证明这不因续期而改变：6 条全设成 2099 年，`decayedCount` 仍为 1。AC4 又禁止改 `conditionCmd` ⇒ 三条约束不能同时满足。
- 已落地：5 条续期到 `2026-12-27T00:00:00.000Z` + 3 条 reason 的过期读数就地改正 + `suite-recovery-exhausted.reason` 的两分支区分（commit `7c786610b`）。AC1/AC3/AC4/AC6 绿，AC2/AC5 红。
- 需要的裁定：见 Evidence 末尾的 (A) / (B)。
