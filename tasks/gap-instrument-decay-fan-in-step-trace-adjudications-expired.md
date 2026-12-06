---
id: gap-instrument-decay-fan-in-step-trace-adjudications-expired
title: "instrument-decay: fan-in-step-trace.jsonl 的 7 个 rate-stopped 裁定于
  2026-11-22 过期 — 复核后刷新 reviewAfter 并修正 catch-up-develop 的过期证据"
status: needs-human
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

**修法方向**：只改 `plugin/scripts/instrument-decay-check.ts` 的 MANIFEST `adjudicated[]`——为这 7 条刷新 `reviewAfter`（新值晚于落地时刻、不晚于落地后 30 天，沿既有 14–18 天先例），并改写 `catch-up-develop` 与 `suite-recovery-exhausted` 两条的 `reason`（前者换成可再取的 goal-ref 读数，后者写明两处 "exhausted" 的分支区分）。**不改 Shape B 判定逻辑、不改四个条件命令（今天仍 exit 0）、不加永久豁免开关、不新增机制**："整批 reviewAfter 同时到期"目前是第 1 次，没有发生率读数就不加新的要求（硬规则 12）。

<!-- dedup-ref --> 既有裁定与本任务的 traceability（全部 done，非重复立案）：`gap-fan-in-step-trace-rate-stopped-adjudication`（这批裁定的最初落地）、`gap-instrument-decay-explained-absence-declarations`、`gap-instrument-decay-suite-recovery-groups-unadjudicated`、`gap-instrument-decay-suite-red-blocks-landing-steps-unadjudicated`、`gap-instrument-decay-baseline-red-exempt-unadjudicated`、`gap-instrument-decay-baseline-red-exempt-condition-stale-proxy`、`gap-instrument-decay-suite-rerun-green-condition-misreads-not-evaluated`、`gap-instrument-decay-suite-rerun-green-file-pin-expired`、`gap-instrument-decay-rate-stopped-blind-to-carrier-idle-window`。按硬规则 5b 在当前 HEAD 复核：载体仍暗（`decayedCount=7`、`adjudicatedCount=0`）⇒ done ≠ absent，本次是同一批裁定的**到期续期**，不是重复。

<!-- dedup-ref --> 合并判断 = separate：`task-granularity-advice.ts --touches plugin/scripts/instrument-decay-check.ts --touches plugin/test/instrument-decay-check.test.mjs --json` 的 `peers[]` 为空——无 open 任务 Touches 重叠。

## AC

- [ ] AC1（现状复现，机器面）主检出跑 `node --experimental-strip-types plugin/scripts/instrument-decay-check.ts --carrier fan-in-step-trace.jsonl --no-block --json`，断言：`decayedCount === 7`、`adjudicatedCount === 0`、`decayed[]` 的分组集合恰为 {suite-skip, catch-up-develop, suite-rerun-green, baseline-red-exempt, suite-recovery-new-regression, suite-recovery-baseline-exempt, suite-recovery-exhausted}，且每条 `detail` 匹配 `/adjudication expired at 2026-11-22T00:00:00.000Z/`；count/lastWrite 与本 Proposal 读数一致（若期间有分组恢复写入，以实跑为准并在 Evidence 说明差异）。贴出 `decayed[]` 全文、`freshest` 与 `totalRecords`。判据可假：任一条恢复写入或已续期，读数即改变。

- [ ] AC2（四个 `conditional-on-input` 组：直接重跑各自条件）从 `MANIFEST` 取出这 4 条的 `conditionCmd`，在仓库根逐个 `sh -c` 执行并断言 **exit 0**：suite-skip / suite-rerun-green / baseline-red-exempt / suite-recovery-baseline-exempt。贴出四条命令的 exit 码与输出。判据可假：任一条件今天 exit≠0 ⇒ 该组"成因已消失"，本条改按写手/触发修复收口，不得续期。

- [ ] AC3（三组 rare-by-design + 两处证据缺陷，实读）
  ① **catch-up-develop**：贴出 `worker-fan-in.ts:3486-3489` 写手现场；`git for-each-ref --format='%(refname:short)' refs/heads refs/remotes | grep -cE '(^|/)goal/'` 断言为 **0**；并断言 `grep -c '"kind":"goal-merge"' .quay/fan-in-step-trace.jsonl` = **845**、末条 ts = `2026-10-30T00:22:04.943Z`——用这个读数证明旧 reason 里"goal-merge 执行 0 次"的证据已过期。
  ② **suite-recovery-new-regression**：贴出 `worker-fan-in.ts:3970` 写手现场；列出末次写入 `2026-11-07T05:00:15.230Z` 之后的全部恢复阶梯记录，断言没有一条把"原轮通过的文件"判为低并发失败。
  ③ **suite-recovery-exhausted**：贴出 `worker-fan-in.ts:3855-3867` 写手现场；断言末次写入之后每一条 reason 含 "recovery exhausted at floor concurrency" 的记录都是 `step:"suite-recovery-blocked"`，且其 `originalConcurrency > 16`（18 / 23）、`steps` 非空 ⇒ `steps.length === 0` 分支未触发。
  判据可假：任一条读数改变（出现 `goal/*` 分支、出现"通过 → 低并发红"翻转、出现原轮并发 ≤16 的耗尽）⇒ 该组转为写手/触发修复，不得续期。

- [ ] AC4（机制落点）只改 MANIFEST `adjudicated[]`：把 7 条 `reviewAfter` 续期到新日期（晚于落地时刻、不晚于落地后 30 天）；`catch-up-develop.reason` 的证据句换成 AC3① 的 goal-ref 读数；`suite-recovery-exhausted.reason` 写明 `steps.length === 0`（:3859）与 `certifiedRun === null`（blocked 的 "no declared rung produced a complete verdict"）是两条不同分支。**不改 Shape B 判定逻辑、不改四个 `conditionCmd`、不加永久豁免开关、不新增机制。** 贴 `git diff`。

- [ ] AC5（正负控制：读数不消失 + 过期仍然生效）
  ① 正控制：改动后按墙钟跑同一条 detector 命令，断言 `decayedCount === 0`、`adjudicatedCount === 7`，且 7 组在 `adjudicated[]` 里带**与 AC1 相同的 count/lastWrite**（⛔ 不得因"不算腐烂"从读数消失，硬规则 3b）。
  ② 负控制：`--now <新 reviewAfter + 1 天>` 重放同一份载体，断言 `adjudicatedCount === 0`，且这 7 组回到 `decayed[]`、detail 点名新的过期时刻——证明续期不是永久白名单。⚠️ 这批判定共用同一个 `reviewAfter`，所以该时刻**全部 18 条**会同时过期（实读：`--now 2026-11-23T00:00:00.000Z` ⇒ `decayedCount=18 adjudicatedCount=0`）；断言写成"7 组在其中"，不要写成"`decayed[]` 恰含 7 条"。贴两次 `--json` 的相关字段。

- [ ] AC6（回归）`bash scripts/test.sh --for-task <本任务 id>` 通过（含 `plugin/test/instrument-decay-check.test.mjs`；其现有的过期负控制用例 `:717` 必须仍绿）；贴 scoped 静态检查与命中文件的 tests/pass/fail。

## DoD

- [ ] AC1–AC6 全绿；改动只在 `plugin/scripts/instrument-decay-check.ts`、`plugin/test/instrument-decay-check.test.mjs`（仅当需要补用例时）与 `tasks/<本任务 id>.md`（经 `task_write`）。
- [ ] **真实载体读数（不是 fixture 回显）**：AC5① 的 `adjudicatedCount === 7` 由生产 `.quay/fan-in-step-trace.jsonl` 实跑产生，并贴出运行时刻、`freshest`、以及 7 组的 count/lastWrite。
- [ ] 每组的复核读数落在任务体内（成因 + 今天取到的读数），不靠会话转述。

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
