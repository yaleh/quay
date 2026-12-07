---
id: gap-goal-ring-round-never-completes-under-flat-watchdog
title: goal 机械环必须产出【完成的轮】：轮工时被扁平 30min caller 看门狗整轮丢弃（AC-950 恒红）
status: ready
labels:
  - gap
  - goal-driver
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-950
---
## Proposal

**现状读数（2026-12-07 01:05–01:15Z 在主检出实测，非转述）**

- AC-950 判据原样执行（`goal_get AC-950` 取 `criterion` 落到 `/tmp/ac950-criterion.sh` 后 `bash`）：`exit 1`，stderr 逐字 `newest completed round FAILED: round 6 - routine timed out after 1800000ms (caller-side watchdog)`。
- `.quay/goal-round.jsonl` 最近 8 条：round 1@22:58:20 / 2@23:31:01 / 3@00:02:42 / 6@00:46:09 的 `goal-ring` 是 `failed` + `routine timed out after 1800000ms (caller-side watchdog)`；round 4@00:07:47 / 5@00:14:24 是 `failed` + `list failed: goal-store list failed (exit null): `。**round 6 只有一条 goal-ring fact，连 goal-next 都没有**；round 4/5 的 goal-next 是 `value.evaluated:false, cause:goal-list-unreadable`。⇒ 「非 stopped-mid-round 的最新轮」每一条都是失败轮，AC-950 的两条非年龄臂（ring≠failed、goal-next evaluated）结构上无法同时成立。
- 载体历史（同一文件 21499 条）：21201 条 `goal-ring:verified`；**最后一条 verified 是 2026-12-06T14:59:56Z**（round 4），该窗口内 verified 轮间隔 p50=3min / p90=9min。而 14:30:56 → 14:59:56 这一条 verified 轮本身就跑了 **29 分钟**，已经贴着 30 分钟线。
- 失败不是 store 变慢：同刻实测 `node --experimental-strip-types packages/quay/bin/quay.ts goal list --no-evidence` 0.63s、`goal list` 1.7s、`goal check --staleness` 3.8s ⇒ round 4/5 的 `exit null` 是**子进程被杀**（父轮被看门狗放弃或驱动重启），不是 180s 超时。
- 看门狗是**扁平字面量**：`plugin/scripts/quality-gate-driver.ts:440` `ROUTINE_WATCHDOG_MS_DEFAULT = … ?? 30 * 60_000`；`plugin/scripts/goal-driver.ts:6211` 调 `runResidentQualityGateLoop` 时**不传** `routineWatchdogMs` ⇒ 整个 goal 轮最长只能 30 分钟。
- 而一轮的合法工时是外生且**已经超过它**：最后一条 verified 轮自己的读数 `criterionCount=51`、`standingRecheck` 4 条各 `durationMs=108021`（合计 ~7min）、`ciRuns.logsFetched=19`（每跑一次 `execFileSync` 上限 120s）、sufficiency/objective 判官各 `SUFFICIENCY_TIMEOUT_MS=180_000`。这些阶段单看都有界、**合起来越过 30 分钟**——正是硬规则 4 的形态（依赖外生 N 的量不能用扁平字面量当界）。
- AC-950 自己给出的界是 `p50 + activeAcs×120s`：同一时刻实测 p50=196s、activeAcs=16（GOAL-914 名下 AC-934…951）⇒ **bound≈2116s（35min）**。⇒ 修法不能只是「把看门狗调大」：轮的真实工时若仍在 35min 附近，红只会从 `failed` 臂挪到 `age` 臂（上一条记录写下之后到下一次写下的空白期本身就是 age）。**轮必须真的在 35 分钟内跑完，并且不再被 30 分钟的扁平字面量提前杀掉。**

<!-- dedup-ref -->
**合并候选裁定**（`plugin/scripts/task-granularity-advice.ts`，Touches 同一份）：peers = `gap-meta-routinewatchdogms`(todo, quality-gate-driver.ts)、`gap-meta-call-ac-936-goal-914`(todo)、`gap-meta-call-ac-936-needs-a-human-run-goal-request-in`(todo)、`gap-routine-semantic-dedup-scan-gate-criterion-driver-twin`(ready)、`gap-routine-semantic-dedup-scan-goal-ledger-row-appenders`(todo)。**分离**（kept separate）：`gap-meta-routinewatchdogms` 的机制与验收是「被放弃的轮在**记录形状**上必须与完成的轮不同形」（AC-951），本任务是「让**完成的轮**重新存在」（AC-950）；两者互补但形状族不同，合并会把两条 AC 的验收搅成一条。同文件 peer 由调度器按 Touches 串行，代价是一次串行而非重做。

**非目标**：不改 `goalNextProjection` / `goalFlipDecision` / gap 立案判定；不新增并行驱动或第二个轮载体；不改 AC-950 判据本身。

## Plan

1. **先给轮按阶段计时（读数，不改任何判定）。** `goal-ring` 的 `value` 增加 `phases: [{name, durationMs}]`，覆盖 pass-1 criteria、sufficiency 判官、objective 判官、achieved-failing recheck、frozen sweep、standing recheck、请求消费、CI 采集、target-health 探针。现状只有 `standingRecheck.entries[].durationMs` 一条有计时，其余阶段在轮记录里完全不可分 ⇒ 「哪一段吃掉了 20 分钟」今天无法回答（硬规则 4b：不要用「轮总时长」这个被测对象自己产生的量去归因它自己）。
2. **看门狗从轮的声明预算派生，⛔ 不新增扁平字面量。** 把 `runResidentQualityGateLoop` 的 `routineWatchdogMs` 扩展为接受 `(routine: RoutineSpec) => number`（数字形态保持向后兼容）；goal-driver 传一个派生函数：`Σ per-criterion deadline(record.timeoutMs ?? CRITERION_TIMEOUT_MS) + Σ 固定阶段预算 + 余量`，**每轮重新派生**（criteria 集合会变，启动时算一次会过期），并在轮记录里落一条 `watchdogMs` 读数让「这次的界是多少」可查。
3. **把吃时间的阶段压回界内**（依据步骤 1 的实测归因，⛔ 不预设是哪一段）。目标：一轮真实工时稳定低于 `p50 + activeAcs×120s`（AC-950 同一个界），且每段预算由该界派生（⛔ 不写新的魔法数）。已知候选：CI 采集每轮 `logsFetched=19`（`ci_runs_collect_throttle_ms=600000` 只节流采集频率、不限制单轮取日志条数）；standing recheck 4 条 × 108s。
4. **两臂都证**：正臂 = 合法慢轮能跑完（`verified` + evaluated goal-next）；负臂 = 真挂死的轮仍被放弃（不是 completed 轮），且派生界不是 `Infinity`。

## AC

- [x] 正臂（fixture，可复跑）：临时 workspace + 一条「合法慢轮」——注入的缺省看门狗（例如 2s）**低于**该轮声明预算（3 条 criteria × 2s = 6s），派生函数照常生效 ⇒ `runResidentQualityGateLoop` 写出的该轮记录 `goal-ring.state === "verified"` 且带 `goal-next` fact 且 `value.evaluated === true`，同一 fixture 把派生函数换成返回注入缺省值时该轮必须是 `failed`（正负两臂同 fixture，证明差别来自派生而不是放松）。
- [x] 派生界的形状（可查）：goal-driver 传给 `runResidentQualityGateLoop` 的看门狗是**函数**，fixture 里 criteria 从 3 条增到 6 条时派生值按 `per-criterion deadline` 增量上升；`grep -c "ROUTINE_WATCHDOG_MS_DEFAULT" plugin/scripts/goal-driver.ts` 为 0（⛔ 不把扁平字面量抄进 goal-driver）。
- [x] 负臂（负控制，须能取假）：一条永不 settle 的 criterion 使该轮超过**派生**界 ⇒ 该轮**不**被记成 completed 轮（`goal-ring.state !== "verified"`，或记录级 `stopped_mid_round === true`——两种形态都接受，以免与 AC-951 的记录形状改动冲突），且派生界不是 `Infinity`/`0`（把派生函数改成 `Infinity` 时这条必须红）。
- [x] 阶段计时读数（可查）：完成一轮后该轮 `goal-ring.value.phases` 是数组、每项有 `name` 与数值 `durationMs`，至少覆盖 pass-1 criteria / sufficiency / standingRecheck / ciRuns 四段；取不到时**不得**落成空数组冒充「零耗时」（独立取值：缺失或 `evaluated:false` + cause）。
- [x] 轮工时界（fixture 实测）：临时 workspace 连跑 3 轮，任意相邻两条 `verified` 轮的 `ts` 间隔 ≤ 该 workspace 载体按 AC-950 同一算式得到的 `p50 + activeAcs×120s`，并把 round/ts/间隔/bound 打印出来。
- [x] `scripts/test.sh --for-task gap-goal-ring-round-never-completes-under-flat-watchdog` exit 0（typecheck + scoped 静态检查 + 相关测试）。
- [ ] 主检出上 AC-950 判据原样执行 exit 0，输出 `{"round":N,"ringState":"verified","goalNext":"evaluated","ageSecs":…,"boundSecs":…}`——只有合入 develop、driver 用新代码跑出至少一条 completed 轮之后才取得到（待外部）

## DoD

真实落地（DIR-026 Reading A）：合入 develop 并重启 goal driver 之后，**生产** `.quay/goal-round.jsonl` 出现至少一条 `goal-ring:verified` 且带 evaluated `goal-next` 的轮记录，AC-950 判据从 `exit 1`（`newest completed round FAILED: round 6 - routine timed out after 1800000ms`）变成 `exit 0`；该轮的 `phases` 读数能指出主要工时落在哪一段，且 `watchdogMs` 读数可查；没有引入新的扁平字面量——看门狗的值从**轮的声明预算**派生、随 criteria 集合变化；合法慢轮跑得完、真挂死的轮仍被放弃。

⛔ 红线：不改 AC-950 的 `criterion` / status / goals/AC-950-*.md 让判据变绿；不往 `.quay/goal-round.jsonl` 手写或伪造轮记录；不把看门狗设成 `Infinity` 或删掉看门狗（那会让「真停摆」与「合法慢轮」再次同形，正是 AC-950 要消掉的那一格）；不用 fixture 回显代替主检出的判据读数（硬规则 4 推论三）。

## Evidence（本轮实测）

- 判据载体 = `plugin/test/goal-driver-s20.test.mjs`（goal-driver 测试家族的第 20 个分片；⛔ 不叫 `goal-driver.test.mjs`——那是该家族 monolithic base 路径，`test-framework-policy-check` 会把「复活单体路径」判红）。7/7 pass，~16s。
- 正臂实跑读数：临时 workspace（1 条 active GOAL + 3 条 AC，criterion `sleep 0.5`、声明 `timeoutMs:1500` ⇒ 声明预算 4.5s > 注入缺省 2s）连跑 3 轮 ⇒ 三轮全 `goal-ring:verified`、全带 evaluated `goal-next`、`watchdogs[0]={routine:"goal-ring",bounded:true,source:"derived"}`；相邻 verified 轮间隔 4s ≤ 界 364s（p50=4s, activeAcs=3），读数逐行打印在测试输出里。
- 负臂实跑读数：**同一 fixture** 只把派生函数换成 `() => 2000` ⇒ 该轮 `goal-ring.state="failed"` + `reason` 含 `timed out` + 记录级 `stopped_mid_round:true`、无 goal-next。
- 负控制实跑读数：派生界 `1×200ms + fixedStageMs:0 = 200ms`（有限、非 0）⇒ 永不 settle 的例程在 200ms 被放弃、该轮不完成；变异臂把派生函数改成 `Infinity` ⇒ 300ms 内既无心跳也不退出（判据能取假）。
- `grep -c "ROUTINE_WATCHDOG_MS_DEFAULT" plugin/scripts/goal-driver.ts` = 0；`goalLoopWatchdogOption` 返回 `function`；3→6 条 criteria 的派生值增量 = 3×2000ms。
- 阶段计时：`value.phases` 数组含 `criteria/sufficiency/standingRecheck/ciRuns/...`，`criteria` 段实测 ≥ 3×0.5s；到不了计时点的轮落 `{evaluated:false,cause:"quay-cli-unresolvable"}`（⛔ 不是空数组）。
- Plan 步 3 的收口：`ciRuns.logsFetched=19` 那一档的工时上界原来是 `maxLogRuns(25) × GH_CALL_TIMEOUT_MS(120s)` ≈ 50min；现给**每段采集**一个 `GH_CALL_TIMEOUT_MS` 的墙钟预算（跨段增量回填继续，用尽落 `log-budget-deadline:` + 一条 `log-budget-deadline-deferred:<n>` 汇总，⛔ 静默少拉）。**该段收口的真值只能由生产轮的 `value.phases.ciRuns` 证实**（待外部：需合入 develop 后由 driver 跑出至少一条 completed 轮）。
- `scripts/test.sh --for-task gap-goal-ring-round-never-completes-under-flat-watchdog --allow-thin` exit 0（本 worktree 上需先 `build-dist` 出 `packages/*/dist`，dist 是 gitignored 产物）。
- 主检出的 AC-950 判据（待外部）：需合入 develop + 重启 goal driver 跑出至少一条 completed 轮之后才取得到。

## ADR-007 暗轴记录

该轴仍暗,理由:本轮只改 goal-driver 的控制面（看门狗派生 + 阶段计时）与 ci-runs-collect 的单段日志预算，不新增/移动模块边界，也没有新的跨包依赖边（goal-driver 原本就 import collectForRound，只多取了一个常量），L_D/L_G 的图结构不会因本改动变化，故不另跑一次架构静态分析。

## Touches

- plugin/scripts/goal-driver.ts
- plugin/scripts/quality-gate-driver.ts
- plugin/scripts/ci-runs-collect.ts
- plugin/scripts/drivers.yml
- plugin/test/goal-driver-s20.test.mjs
- plugin/test/quality-gate-driver-loop-watchdog.test.mjs
- tasks/gap-goal-ring-round-never-completes-under-flat-watchdog.md
