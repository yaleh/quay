---
id: gap-ac1049-report-carrier-producer-stale-deadline
title: GOAL-920 AC-1049｜报告载体 producerBinding 须记录 intervalMinutes +
  producerStaleSince：生产者变更后的重测须有 2× 间隔的硬期限
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-920
  actorKind: mcp
goal_ac: AC-1049
---
## Finding

AC-1049 的判据读 `.quay/report-goal-920.json` 的 `producerBinding`：`producerSha === git hash-object packages/quay/src/report/report-goal-carrier.ts` 即 pass（exit 0）；失配时必须同时读到 `b.intervalMinutes`（有限正数）与 `b.producerStaleSince`（可解析时间），且 `age ≤ 2×intervalMinutes` 才 not-evaluated（exit 3），否则 exit 1。

**现状（2026-12-24 实测）**
- `ProducerBinding` 只有四个键 `{producerPath, producerSha, reason, rule}`（`packages/quay/src/report/report-goal-carrier.ts:317-322`，`buildGoalCarrierProducerBinding` 返回同样四个）；活载体 `.quay/report-goal-920.json` 的 `Object.keys(producerBinding)` 也是这四个。全仓 `producerStaleSince` 只出现在判据记录 `goals/AC-1049-*.md` 里——**没有任何写入方，也没有任何读取方**。
- 活载体当前 bound：`producerSha = 3366e148e0e1…` 与盘上 `git hash-object packages/quay/src/report/report-goal-carrier.ts = 3366e148e0e1…` 相等，所以 AC 今天走 pass 臂。缺口是结构性的、也是**本任务自己会触发**的：一改 `report-goal-carrier.ts`，盘上载体立刻 producer-stale，而模拟该改动的实测读数是
  `exit 1 · UNMET: carrier is producer-stale (carrier 3366e148e0e1 vs disk 3fcfab558124) and declares no usable intervalMinutes, so the re-measure deadline is unbounded`
  ——即失配后载体上没有任何「期限」，判据直接 UNMET，并会一直 UNMET 到下一次成功 report 运行重写载体为止。「正在重测」与「没人管」在载体上同形。
- 有界重测的驱动**已经存在**：`plugin/scripts/report-refresh-routine.ts` 的 `producerForces`（:803）与 `evaluateReportRefreshForceDue`（:999）把 producer 失配当状态变化，按「观察签名一次」绕过 durable window 并重跑生产者；成功时新载体的 `producerSha` 自然与盘上一致。但该观察只落在这一轮 Fact 的 `carrierProducerSha` / `onDiskProducerSha` 字段里，**从不写回判据要读的那份载体** ⇒ 机制能重测，而 AC 观测不到它在重测（硬规则 4c：读数必须穿过产生处到消费者之间的每一层）。
- 顶层 `refreshIntervalMinutes` 不是替代品：它记录的是【写这一份载体的那次运行】声明的节奏（manual run 为 `null`），而判据刻意读 `producerBinding.intervalMinutes`——需要的是【标准刷新例程的重测期限】。同理 `generatedAt` 也不能反推：旧载体的 `generatedAt` 早于生产者改动，用它当 stale 起点会高估龄、把正常窗口判成过期。

**判据本身是好的，缺的是写者**：从 `quay goal show AC-1049 --json` 取出判据，在 fixture（`.quay/report-goal-920.json` + `packages/quay/src/report/report-goal-carrier.ts`）里三臂实跑，今天得到 `bound ⇒ 0`、`stale 且 producerStaleSince 在 1min（≤2×720）⇒ 3`、`stale 且龄 2160min（>2×720）⇒ 1`、`stale 无 timestamp ⇒ 1`。判据三态齐全、能取假；缺口全部在「没人写 `intervalMinutes` / `producerStaleSince`，也没有人为首次观察定锚」。

同类既有形状（参照，不是重复）：AC-1012 的 producer binding 进载体正是为了让「换了写入者」可被读者判定；`gap-meta-runcoldstartcarrierround` 也是在同一轮里先比对 producer 身份再决定 `current`。

<!-- dedup-ref -->去重：立案前已按机制关键词（`producerStaleSince` / `producerBinding` / 有界重测 deadline）搜过 `tasks/`、`goals/`、`plugin/`、`packages/`；没有任何任务带 `goal_ac: AC-1049`，也没有在飞任务认领该机制。`task-granularity-advice.ts` 对拟定 Touches 报 `peers: []`、`mentions: []`（无并行合并候选）。

## Fix

1. `ProducerBinding` 增两键：`intervalMinutes: number | null` 与 `producerStaleSince: string | null`。
   - **写侧（单一来源）**：`buildGoalCarrier` 把它**已经记录为顶层 `refreshIntervalMinutes` 的同一个声明值**传给 `buildGoalCarrierProducerBinding(root, intervalMinutes)`，并写 `producerStaleSince: null`——这次构建刚从本 root 读了自己的字节，按构造就是 bound。⛔ 不新造默认节奏（一个自封的默认值正是硬规则 4 说的「不可能取假的量」）。
   - **读侧**：`readProducerBinding` / `readGoalCarrier` 的三个状态（bound / unbound / absent）照旧；legacy 载体缺这两键读作 `null`，⛔ 不把「缺键」伪造成「有期限」。
2. **期限的落盘观察者**：`report-refresh-routine.ts` 在**首次**观察到 `before.producerBindingState === "bound" && before.producerSha !== onDiskProducerSha`（即 AC-1049 唯一能做出判定的那一臂）时，先把期限写进现有载体，再走 durable window / 运行判定——**早返回也必须已经写完**：
   - `producerBinding.producerStaleSince = 该轮 started 的 ISO`，**已有值绝不覆盖**（首次观察定锚，第二次观察保留首个时间戳）；
   - `producerBinding.intervalMinutes = read.config.intervalMinutes`（仅在不可用/缺失时填）。
   - 写入必须经 `report-goal-carrier.ts` 导出的单一入口（如 `stampGoalCarrierProducerStale(root, { now, intervalMinutes })`，内部 `writeJsonAtomic` 原子替换、先校验 `isGoalCarrierDocument`、只改 binding 这两键），⛔ 例程不得手搓 JSON，也不再开第二个 carrier 写者。
   - 作用域只到「bound 但失配」这一臂：`absent` / `unbound` 载体在 AC-1049 判据里本来走 exit 3（不可判定），给它补半截 binding 只会把「legacy」伪装成「有期限的失配」。
   - 成功重跑 ⇒ 生产者写出新的 bound 载体（`producerStaleSince: null`），判据回到 pass；重跑失败 ⇒ 期限留下，超过 2× 声明间隔后 AC-1049 翻成 UNMET（exit 1），而不是让一份旧载体继续被读作「新鲜」。
3. 不改 AC-1049 判据文本、不新建例程/调度器/第二个生产者：失配的重测触发就是既有的 producer-change bypass，载体仍是那份载体。

## Acceptance Criteria

- [x] `node --test plugin/test/report-refresh-routine.test.mjs plugin/test/goal920-report-carrier.test.mjs` ⇒ exit 0，且新臂覆盖三条：(a) bound 载体由真实写出路径（`buildGoalCarrier` / 例程轮）带 `producerBinding.intervalMinutes === 声明节奏` 且 `producerStaleSince === null`；(b) bound-但-失配 的载体在例程轮里被写入 `producerStaleSince = 该轮 started`、`intervalMinutes` 被补齐，第二次观察**保留首个时间戳**；(c) 成功重跑后载体重新 bound（`producerStaleSince === null`、`producerSha === 盘上 sha`）。
- [x] AC-1049 判据三臂实跑（判据从 `quay goal show AC-1049 --json` 取，⛔ 不复制一份）：fixture 里 `bound ⇒ exit 0`、stale 且 `producerStaleSince` 在 2×interval 内 ⇒ `exit 3`、stale 且龄 > 2×interval ⇒ `exit 1`。⚠️ 这条只证明判据三态可取假（今天实测已是 0/3/1），**不是**实现的证据。
- [x] 实落地产出：在任务 worktree 跑一次真实写出路径（`node --experimental-strip-types plugin/scripts/report-refresh-routine.ts --root <worktree> --json`，或等价的真实 report 运行），随后读 `.quay/report-goal-920.json` 的 `producerBinding` ⇒ 两键在场、`producerStaleSince === null`、`intervalMinutes` 等于 `.quay/config.yml` 的 `720`；再跑 `node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1049 --root <worktree>` ⇒ exit 0。
- [x] 负控：把期限落盘那一步删掉（mutation）后，(b) 臂必须红，且 bound-失配载体走判据时 `exit 1` 而不是 `exit 3`——证明这条 AC 不是恒真。

## Definition of Done

- [x] 上面判据实跑通过，且判据能取假：mutation（去掉 `producerStaleSince` 落盘）⇒ `report-refresh-routine.test.mjs` 红，且 fixture 里 bound-失配载体的 stale 臂返回 `exit 1` 而非 `3`；恢复后全绿。读数（命令 + exit code + 关键输出）贴进本任务。
- [x] 真实落地，不是 fixture 回声：该任务 worktree 里由真实写出路径产出的 `.quay/report-goal-920.json` 带 `producerBinding.intervalMinutes` / `producerStaleSince` 两键，AC-1049 对这份载体 `exit 0`；并把本任务自身对 `report-goal-carrier.ts` 的改动当作真实时序：改动落地前盘上旧载体即为 producer-stale（实测 `exit 1, no usable intervalMinutes`），落地后下一轮 stamp + 成功重跑把载体带回 bound，两步读数都记下。
- [x] 修的是既有机制：复用 `producerForces` / `evaluateReportRefreshForceDue` 的重测触发与唯一 carrier 写入路径；⛔ 不新增例程、调度器、第二个 carrier 写者或默认节奏；`absent`/`unbound` 载体的读数语义（AC-1049 的 exit 3）不变。

## Evidence（2026-12-26 复验）

**本会话做了什么（先说清楚）**：实现已于 2026-12-24 落在 develop（`7e32c193d report carrier: record a bounded producer-stale re-measure deadline (AC-1049)`，4 文件 +360/−10）。任务在重试上限后曾被标 needs-human，2026-12-26 由人改回 ready。本会话在一个从 develop 切出的干净任务 worktree（`/home/yale/work/quay-worktrees/gap-ac1049-report-carrier-producer-stale-deadline`，fork-point `ead1f5f73`）里**逐条实跑四条 AC / 三条 DoD**，**未再改代码**（`git status --porcelain` 只剩未跟踪的证据目录 `.quay/ac1049-evidence/`；分支 delta 只有任务文件）。

### AC1 — 两个目标测试文件（命令 + 读数）

```
$ node --test plugin/test/report-refresh-routine.test.mjs plugin/test/goal920-report-carrier.test.mjs
ℹ tests 44   ℹ pass 44   ℹ fail 0        ⇒ exit 0
```

- **(a)** `goal920-report-carrier.test.mjs` › `AC-1049 — the binding mirrors the declared cadence and a fresh carrier is not stale`：真实报告运行写出的载体 `refreshIntervalMinutes === 720` 且 `producerBinding.intervalMinutes === 720`、`producerStaleSince === null`；同臂还断言 one-shot 写（`refreshIntervalMinutes: null`）⇒ 两键皆 `null`（⛔ 不造默认节奏）。
- **(b)** `report-refresh-routine.test.mjs` › `AC-1049 — a bound-but-stale carrier is dated in the observing round (first observation wins)`：round1 `state=failed` 后载体 `producerStaleSince=2026-12-24T01:00:00.000Z`、`intervalMinutes=720`，且 `producerSha` / `generatedAt` 未被改写；round2（时钟 07:00）锚点仍是 `01:00:00.000Z`。`goal920…` › `AC-1049 — the stamp anchors the FIRST observation and refuses a non-bound carrier` 同向断言第二次 `written:false`。
- **(c)** 成功重跑后载体重新 bound：`producerSha === git hash-object packages/quay/src/report/report-goal-carrier.ts`、`producerStaleSince === null`（routine 轮 round3 + goal920 重跑臂各一次）。

### AC2 — 判据三臂（判据从 goal store 取，⛔ 未复制一份）

harness `.quay/ac1049-evidence/run-ac1049-arms.mjs`：`quay goal show AC-1049 --json` 取 `criterion`，在最小 fixture（git repo + producer 文件 + 载体）里 `sh -c <criterion>` 实跑；读数落 `ac1049-arms-readings.json`。

```
bound                             ⇒ exit 0  {"bound":true,"producerSha":"376ef85d6623"}
stale-in-window (1min / 2×720)    ⇒ exit 3  NOT-EVALUATED: producer-stale 1min of a 720min re-measure budget — re-measure due but not overdue
stale-overdue (2160min > 1440)    ⇒ exit 1  UNMET: ... beyond 2x the declared 720min interval — the refresh routine is not re-measuring
stale-no-deadline（无两键）        ⇒ exit 1  UNMET: ... declares no usable intervalMinutes, so the re-measure deadline is unbounded
stale-unstamped-after-fix-shape   ⇒ exit 1  UNMET: ... records no producerStaleSince, so a producer edit parks this AC in producer-stale with no due date
ARMS PASS  expected={bound:0, stale-in-window:3, stale-overdue:1, stale-no-deadline:1, stale-unstamped-after-fix-shape:1}
```

### AC3 — 实落地产出（本 worktree，真实写出路径）

```
$ node --experimental-strip-types plugin/scripts/report-refresh-routine.ts --root <WT> --json
  ⇒ exit 0 · state=verified · action=refreshed · evaluated=true · tasksScanned=3810
          · runId=rep-20261226T064937Z-18c4fc
$ <WT>/.quay/report-goal-920.json  producerBinding
  keys               = [producerPath, producerSha, reason, rule, intervalMinutes, producerStaleSince]
  intervalMinutes    = 720        （= .quay/config.yml `loop.report_refresh.interval: interval:720m`）
  producerStaleSince = null
  producerSha        = 4582bec804f2…  （= git hash-object packages/quay/src/report/report-goal-carrier.ts）
  generatedAt        = 2026-12-26T06:49:41.212Z
$ node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1049 --root <WT>
  ⇒ verdict=pass · reason="acceptance passed (exit 0)" · exit 0
```

（本会话第一次真跑 06:41:30.757Z 的同形读数另存 `real-run-1.json`。）

### AC4 — 负控（mutation）

- 注入：`plugin/scripts/report-refresh-routine.ts:1754` 的 stamp 条件前置 `false &&`（= 把期限落盘那一步删掉）⇒
  `node --test --test-name-pattern=AC-1049 plugin/test/report-refresh-routine.test.mjs` ⇒ **1 fail**：
  `AssertionError: the deadline must be ON THE CARRIER (hard rule 4c: AC-1049 reads this file, not the Fact) — actual: null, expected: '2026-12-24T01:00:00.000Z'`
- 同一 mutation 下，bound-失配载体（有 `intervalMinutes=720`、`producerStaleSince=null`）走判据 ⇒ **exit 1**：`UNMET: ... records no producerStaleSince`（⛔ 不是 exit 3）。
- 恢复：`sha1sum = d6d64828703c9ac6a309068dba34b84e807343f9`、`git status --porcelain -- plugin/` 为空 ⇒ 44/44 全绿。

### DoD-2 — 真实时序（pre-fix → 改动落地 → stamp → 成功重测）

在 pre-fix commit `e39eb4a96` 的临时 worktree 里跑真实代码（同一 checkout、非 fixture；结束后已删除，读数留在 `.quay/ac1049-evidence/timeline/`）：

1. pre-fix 例程真跑 ⇒ `action=refreshed`；载体 `producerBinding` **只有四键** `producerPath,producerSha,reason,rule`，`producerSha=3366e148e0e1`。
2. 把本任务的改动落进该 worktree（`git checkout task/… -- report-goal-carrier.ts report-refresh-routine.ts`）⇒ 盘上 `4582bec804f2`、载体仍 `3366e148e0e1` ⇒ `quay goal gate AC-1049` **exit 1**：`UNMET: carrier is producer-stale (carrier 3366e148e0e1 vs disk 4582bec804f2) and declares no usable intervalMinutes, so the re-measure deadline is unbounded`。
3. 重测尝试失败的一轮（真实 assembly `reportRefreshRoutineFromConfig` + 注入失败的 `runReport`）⇒ `state=failed`，`producerStaleStamp={written:true, producerStaleSince:2026-12-26T05:00:00.000Z, intervalMinutes:720}`；载体 `producerSha` / `generatedAt` 未变 ⇒ 判据 **exit 3**：`NOT-EVALUATED: producer-stale 105min of a 720min re-measure budget — re-measure due but not overdue`。
4. 第二次观察（时钟 06:30）⇒ `written:false`，锚点仍 `05:00:00.000Z`（首次观察定锚）。
5. 成功重跑 ⇒ `action=refreshed`，载体 `producerSha=4582bec804f2`、`producerStaleSince=null` ⇒ 判据 **exit 0**（pass）。

### DoD-3 — 修的是既有机制

- 唯一写入路径：`stampGoalCarrierProducerStale` 经 `writeJsonAtomic` 改既有载体、先 `isGoalCarrierDocument` 校验；`absent` / `unbound` 载体被拒绝（`goal920…` 断言 `written:false` 且不写半截 binding），AC-1049 对它们的 exit 3 语义不变。
- ⛔ 无新例程 / 调度器 / 第二写者：`report-refresh-routine.test.mjs` 的 AC4-② 读数 `{"assemblyCallSitesBefore":2,"assemblyCallSitesAfter":2,"routineBuilders":1}`。
- 重测触发仍是既有 `producerForces` / `evaluateReportRefreshForceDue`；本任务只在它之前加一次落盘。

### 过程门（本 worktree，供 fan-in 对照）

```
registry-bare-filename-scan --check --root <WT>                     ⇒ PASS (exit 0)
scripts/test.sh --for-task gap-ac1049-… --allow-thin                ⇒ exit 0（tests 117 / pass 117 / fail 0）
  （首次跑 exit 3 = PREBUILT_DIST_MISSING；先做真实 build 后重跑，见上）
anti-drift-touches-check --task … --merge-target develop            ⇒ ANTI-DRIFT OK（0 actual file，全在 declared Touches 内）
```

## ADR-007 dark-axis

该轴仍暗,理由:本任务不新增/不删除任何模块依赖边（新函数与两键都在既有 `report-goal-carrier.ts` 内，唯一调用点经既有 `importQuaySrc` 命名空间进入），本轴上没有可归因于本任务的结构变化读数。

## Touches
- packages/quay/src/report/report-goal-carrier.ts
- plugin/scripts/report-refresh-routine.ts
- plugin/test/report-refresh-routine.test.mjs
- plugin/test/goal920-report-carrier.test.mjs
- tasks/gap-ac1049-report-carrier-producer-stale-deadline.md

## Needs-Human

**执行 2026-12-23T16:18:04.130Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：unsatisfiableUnannotatedAc=[真实落地，不是 fixture 回声：该任务 worktree 里由真实写出路径产出的 `.quay/report-goal-920.json` 带 `producerBinding.intervalMinutes` / `producerStaleSince` 两键，AC-1049 对这份载体 `exit 0`；并把本任务自身对 `report-goal-carrier.ts` 的改动当作真实时序：改动落地前盘上旧载体即为 producer-stale（实测 `exit 1, no usable intervalMinutes`），落地后下一轮 stamp + 成功重跑把载体带回 bound，两步读数都记下。]（连续 3 轮被结构上不可派的拦截挡住 ⇒ 作者/人改写；⛔ 不派 fix worker）

> 2026-12-26 复验：上面这条 AC 已在本 worktree 用真实写出路径实跑到（见 Evidence/AC3 与 DoD-2），实现本身已在 develop（`7e32c193d`），故本段保留为历史，不再阻塞。
