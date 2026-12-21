---
id: gap-ac991-cadence-bypass-consumed-by-value
title: AC-991 红因：一次性 run（含其迟到恢复）把生产载体 refreshIntervalMinutes 覆写为 null，而 cadence
  bypass 的签名只是区间值、"null" 已于 12-20 被消费 ⇒ 例程 not-due 到整个 720m 窗口
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-920
goal_ac: AC-991
---
## Finding

**结论：AC-991 现在红在「载体没声明节奏」那一臂；而例程专为此设计的自愈旁路已经耗尽——它的观测签名是区间【值】，不是【哪一次覆写】，而 `"null"` 这个签名在 2026-12-20T09:36:59Z 就被消费掉了。⇒ 产出者活着、每 60s 求值一次、Fact 里明写 `forceDueRoutines:["report-refresh"]`，却仍有 720 分钟读不到刷新。**

### 1｜判据侧读数（仓库根 `/data/home/yale/work/quay`，本轮回测）

criterion 原文取自 AC-991 记录、逐字未改，实跑：

```
$ node -e "<AC-991 criterion 原文>"
report carrier declares no usable refreshIntervalMinutes (null): a one-shot carrier is indistinguishable from a live one
EXIT=1
```

载体 `.quay/report-goal-920.json`：`generatedAt=2026-12-21T17:40:27.930Z`、`runId=rep-20261221T174022Z-1e449d`、`evaluated=true`、`report.snapshotRead:"ok"`、`maintenance.tasksScanned=3707`、**`refreshIntervalMinutes=null`** ⇒ 不是「过期」臂，是「没声明节奏」臂。

四连红（`.quay/gate-events.jsonl`，`evaluationRoot` 恒为 `/data/home/yale/work/quay`）：`16:43:29.990Z`、`17:14:49.687Z`、`17:32:30.130Z`、`17:44:56.370Z`，reason 逐字相同；此前最后四次绿是 `15:59:42Z`–`16:26:30Z`。

### 2｜谁把载体写成 null（可复算，不是推断）

- 一次性 run 写的：`.quay/reports/runs/rep-20261221T174022Z-1e449d/run.json` ⇒ `execution:"inline"`、`refreshIntervalMinutes:null`、`latestPromotion.moved:false` + 五条具名理由。它就是 `gap-goal920-production-model-latest-carrier` 的 AC4 证据（`.quay/anchor.log:203794` 原文："deterministic refresh `rep-20261221T174022Z-1e449d` left `latest.json` byte-identical"）。
- 例程写载体必然带节奏：`plugin/scripts/report-refresh-routine.ts:868` `runReport(root, now, read.config.intervalMinutes)`；`15:47:47` 与 `16:11:01` 两个 run.json 的 `refreshIntervalMinutes=720` 就是它写的。
- 一次性 run 不带节奏：`packages/quay/src/cli/report.ts:281` 只在显式 `--refresh-interval` 时写该键；`packages/quay/src/report/report-service.ts:1477` 把缺失规约为 `null`。**这个 `null` 本身是 AC-991 要的「一次性 vs 活机制」区分，⛔ 不要删、⛔ 不许改成填充 720。**
- **迟到恢复同样会覆写**：`rep-20261221T150526Z-9937f0` 15:05:26Z 起（`refreshIntervalMinutes:null`、detached），`updatedAt=16:27:05.779Z` 才 `succeeded` ⇒ 16:26:30Z 还绿的判据在 16:43 转红。`report-service.ts:769-771` 的注释只保证「resumed 仍投影非空区间」，其前提是**该 run 被 prepare 时就有区间**；一次性 run 没有。

### 3｜为什么它治不好自己（本条核心）

`plugin/scripts/report-refresh-routine.ts` 的第二道 due 时钟本该在状态变化时强行跑一次，但它的**签名只有区间值**：

- `:812` `cadenceForces = before.state === "ok" && before.evaluated === true && before.refreshIntervalMinutes !== read.config.intervalMinutes` ⇒ 今天 `true`（null ≠ 720）；
- `:837` `cadenceSignature = cadenceForces ? String(before.refreshIntervalMinutes) : null` ⇒ **字符串 `"null"`**；
- `:838` `cadenceBypassesWindow = cadenceSignature !== null && String(lastMap[CADENCE_ATTEMPT_KEY] ?? "") !== cadenceSignature`；
- `.quay/routine-last-run.json` 实测 `"report-refresh@cadence@attempt": "null"`（同键族 `"report-refresh@cadence": 1797759419120` = **2026-12-20T09:36:59.120Z**）。

⇒ 两侧逐字相等 ⇒ 旁路未武装；`isDue(720m)` 对着 `report-refresh=1797867249665`（15:34:09.665Z）也判未到 ⇒ 落到 `:846-857` 的 `not-evaluated / action:"not-due"`。

同一刻生产面 Fact 逐字印证（`.quay/quality-round.jsonl`，17:43–17:47Z 连续四轮 round 10–14）：`carrierState:"ok"`、`carrierAgeMinutes:3..7`、`carrierProducerSha == onDiskProducerSha == d1eb12e53b57`、**`forceDueRoutines:["report-refresh"]`**、`action:"not-due"`、`minutesSinceLastRun:129..134`。⇒ 这一轮**知道**载体没声明节奏、**知道**自己被判 forced，然后什么也没跑。

后果可算：720m 窗口自 15:34:09Z 起，下一次自然 due ≈ `2026-12-22T03:34Z`（约 9.8 小时后）；且此后每一发同形一次性 run（`null`）对旁路都是**不可见**的——签名分不出「第一次」与「第 N 次」。这就是本条与两条已 done 的 AC-991 任务的分界：那次是产出者没跑，这次是**产出者可以跑，却被自己读者的观测键挡住**。

### 4｜可判别的对照（硬规则 4 推论四；⛔ 只在临时 fixture 根里做，⛔ 不许改生产载体）

若上述因果成立，则在同一 fixture 根里（例程 interval=720、载体 `refreshIntervalMinutes:null`、`"report-refresh@cadence@attempt":"null"` 已在、`report-refresh` 为 134 分钟前）：

- (a) 未修复源码 ⇒ `action:"not-due"`；
- (b) 把载体声明的区间换成**另一个**非法值（如 `0`）⇒ 签名变 `"0"` ≠ `"null"` ⇒ 该轮**立刻**跑；
- (c) 修复后 ⇒ 同一 `"null"` 但载体换了 `runId`（即真的又发生了一次覆写）⇒ 该轮**跑**。

(b) 不成立 ⇒ 本诊断被证伪，按新实测重写，⛔ 不许照着本条打补丁。(a)(b)(c) 三条读数原文贴 `## Evidence`。

### 5｜兄弟实例（硬规则 5b：修的不是一处）

同一函数里第二个旁路的签名也是值：`:843` `producerSignature = producerForces ? String(before.producerSha) : null`，印记键 `@producer_identity@attempt`（实测 `"report-refresh@producer_identity@attempt": "a269c17344f3f4ec0125c79feead3fd3d937683b"`）。⇒ 同形的「第一个观察吃掉整个窗口」缺陷：载体一直声明同一个旧 sha 时，第二次同形覆写不可见。**本任务的范围包含这一处**，且落点前要按 5b 在同一文件里 grep 同类签名并把命中数与前 3 条贴进证据（`grep -n "Signature =" plugin/scripts/report-refresh-routine.ts`）。

### 6｜与另一条在飞裁定的边界

`gap-ac1007-carrier-runid-vs-latest-ruling`（needs-human）管的是「载体 `runId` 该绑定谁」。本任务 **⛔ 不改载体 `runId` / `generatedAt` 的绑定语义，⛔ 不改 AC-1004/AC-1006/AC-1007/AC-991 任何判据文本，⛔ 不改 `goals/` 下任何文件，⛔ 不改 `report-service.ts` 的写侧所有权**（「一次性 run 该不该覆写规范载体」是 AC-1007 裁定空间里的事）。本任务只做**读侧**：让「这次覆写」对例程可辨认一次，从而例程能在同轮把声明节奏的载体写回去。

<!-- dedup-ref -->
去重与粒度（仅追溯，不构成任何形状上的前提）：`grep -l '^goal_ac: *AC-991' tasks/*.md` ⇒ 只有两条，均 `done`（`gap-ac991-carrier-fresh-after-kind-outage`、`gap-ac991-report-refresh-producer-not-on-production-surface`）——它们分别兑现「产出者在生产面装配」与「宿主 kind 停摆后能刷回来」，今天两条仍成立，但都没碰 cadence 签名的事件身份。`grep -ril 'cadence' tasks/*.md` 在 todo/ready/needs-human 中 0 命中。`task-granularity-advice.ts --touches plugin/scripts/report-refresh-routine.ts --touches plugin/test/report-refresh-routine.test.mjs --json` ⇒ `peers:[gap-routine-architecture-analysis-god-package-report-entity-dense-god-file]`（ready，同文件；机制不同：它是 god-package 搬移，把 `report-service.ts` 的三块搬去兄弟模块，不改 `report-refresh-routine.ts` 的任何签名/判定），决策 **separate**——同文件并发由调度器按 Touches 串行化，不在本任务里合并。

## Touches

- plugin/scripts/report-refresh-routine.ts
- plugin/test/report-refresh-routine.test.mjs
- tasks/gap-ac991-cadence-bypass-consumed-by-value.md

## AC

- [x] AC1｜red-first：新增测试臂在**未修复**的 `report-refresh-routine.ts` 上先失败（贴失败原文，失败行必须点名 `action:"not-due"` 或「旁路未武装」），应用修复后同一测试文件转绿；两段 exit code 与失败/通过行原文贴 `## Evidence`。
- [x] AC2｜两次**不同** `runId` 的同形 `null` 覆写各自武装一次（两条 `action:"refreshed"`），而同一 `runId` 的重复求值最多跑一次（第二次必须是 `action:"not-due"`，证明没有自激循环）；三条 Fact 原文贴 `## Evidence`。
- [x] AC3｜兄弟实例同批修：第二个旁路（`@producer_identity`，签名 `String(before.producerSha)`）在「载体反复声明同一个旧 sha」时也各自武装一次，而不是首个观察吃掉整个窗口；贴该臂的 Fact `action` 两条读数，并按硬规则 5b 贴 `grep -n "Signature =" plugin/scripts/report-refresh-routine.ts` 的命中数与前 3 条原文（写不出这个数 ⇒ 视为只修了被报出来的那一处）。
- [x] AC4｜⛔ 不许靠「让一次性 run 假装有节奏」过线：fixture 里 prepare 一个不带 `refreshIntervalMinutes` 的 run，其载体仍写 `refreshIntervalMinutes === null`；且本任务对生产 `.quay/report-goal-920.json` 零手工写入（`git diff develop...HEAD --name-only` 不含它、`git status --porcelain .quay/` 为空）。两条读数原文贴 `## Evidence`。
- [ ] AC5｜修复到达生产面（主检出）之后，在 `/data/home/yale/work/quay` 跑 AC-991 判据原文 ⇒ exit 0，且载体 `refreshIntervalMinutes=720`、`generatedAt` 来自例程那一轮（该轮 Fact `action:"refreshed"` 的 `runId` 与载体 `runId` 逐字相同，且不是 `rep-20261221T174022Z-1e449d` 这类一次性 run 的 runId）。（待外部）

## DoD

- [x] 该修复在**真实读取路径**上被操作过一次，不是只有测试绿：fixture 里由例程自己写出 `refreshIntervalMinutes=720` 的载体 → 一次同形一次性 run 覆写为 `null` → 下一轮例程在同一 root 把 720 写回；三段载体字节（720 → null → 720）与三段对应 Fact `action` 原文贴 `## Evidence`。
- [x] 新增/改动的测试臂可定位：`scripts/test.sh --for-task gap-ac991-cadence-bypass-consumed-by-value` exit 0，且新臂所在文件出现在该次 scoped gate 的输出里（贴 log 路径与命中行，⛔ 只用一次本地 `node --test` 单跑代替）。
- [x] 负控制可由一条命令取假：把签名改回「只有区间值」的临时副本上跑同一测试文件 ⇒ exit 非 0（贴 exit code 与失败臂名）；改回后 exit 0。⛔ 负控制只在 worktree 内的副本/补丁上做，不提交。
- [x] 判据文本与裁定边界未动：`git diff develop...HEAD -- goals/ tasks/gap-ac1007-carrier-runid-vs-latest-ruling.md` 为空，且本分支只改 `## Touches` 列出的文件（`git diff --name-only develop...HEAD` 逐条落在其内）。

## Evidence

执行轮（worker 会话，2026-12-22；worktree `/data/home/yale/work/quay-worktrees/gap-ac991-cadence-bypass-consumed-by-value`，branch `task/gap-ac991-cadence-bypass-consumed-by-value`，merge-target `develop`）。每条读数带命令与 exit code；⛔ 没有把「测试全绿」当读数。

### AC1｜red-first：未修复源码上失败 → 修复后同一文件转绿

新增两臂 `H2`/`H3`（`plugin/test/report-refresh-routine.test.mjs`）。先只加测试、源码保持未修复：

```
$ node --test --experimental-strip-types --test-name-pattern "H2|H3" plugin/test/report-refresh-routine.test.mjs
✖ H2 … AssertionError: a SECOND distinct one-shot overwrite (runId rep-20261221T181158Z-7d1017) must re-arm the bypass — a value-only signature lets the first write consume the whole window; got not-due: not due: ran 0m ago within the 720m interval — nothing ran
✖ H3 … AssertionError: a SECOND write declaring the same stale sha (runId rep-stale-event-2) must re-arm the producer bypass; got not-due: not due: ran 0m ago within the 720m interval — nothing ran
ℹ tests 2 / pass 0 / fail 2        EXIT=1
```

修复后同一命令：

```
✔ H2 — each DIFFERENT one-shot overwrite re-arms the cadence bypass; the SAME write does not (1565.550937ms)
✔ H3 — the producer-identity bypass is per WRITE too: a repeatedly-declared stale sha re-arms on a new run (1419.09607ms)
ℹ tests 2 / pass 2 / fail 0        EXIT=0
```

失败行原文点名 `action:"not-due"`（见上「got not-due: …」）；两臂的失败与通过都是同一文件、同一断言。

### AC2｜两次不同 `runId` 的 `null` 覆写各自武装一次；同一 `runId` 不重复跑

真读取路径：`reportRefreshRoutineFromConfig(root).routine.run()` 装配 + `prepareReportRun`/`executeReportRun` 造一次性 run：

```
R1_FACT   {"state":"verified","action":"refreshed","runId":"rep-20261221T181301Z-eff39b","carrierState":"ok","refreshIntervalMinutes":720}
R1_CARRIER {"runId":"rep-20261221T181301Z-eff39b","refreshIntervalMinutes":720,"generatedAt":"2026-12-21T18:13:01.474Z"}
SHOT1_CARRIER {"runId":"rep-20261221T181301Z-a439db","refreshIntervalMinutes":null,"generatedAt":"2026-12-21T18:13:01.497Z"}  DECLARED_CADENCE_IS_NULL= true
R2_FACT   {"state":"verified","action":"refreshed","runId":"rep-20261221T181301Z-aeb5e5","carrierState":"ok","refreshIntervalMinutes":720}
SHOT2_CARRIER {"runId":"rep-20261221T181301Z-2cd338","refreshIntervalMinutes":null,"generatedAt":"2026-12-21T18:13:01.990Z"}  DECLARED_CADENCE_IS_NULL= true
R3_FACT   {"state":"verified","action":"refreshed","runId":"rep-20261221T181302Z-746f77","carrierState":"ok","refreshIntervalMinutes":720}
SAME_WRITE_REMATERIALISED rep-20261221T181301Z-2cd338 {"runId":"rep-20261221T181301Z-2cd338","refreshIntervalMinutes":null,...}
R4_FACT   {"state":"not-evaluated","action":"not-due","reason":"not due: ran 0m ago within the 720m interval — nothing ran"}
```

⇒ 两个不同 `runId` 的同形 `null` 覆写各得到一次 `action:"refreshed"`（`R2_FACT` / `R3_FACT`），把**同一个** `runId` 的写重放回去再求值得 `action:"not-due"`（`R4_FACT`）——没有自激循环。

### AC3｜兄弟旁路同批修（`@producer_identity`）+ 硬规则 5b

同一 fixture（真 read path）：把载体写成「旧 sha 反复声明」，两次是**不同 write**：

```
S1_FACT {"state":"verified","action":"refreshed","runId":"rep-20261221T181302Z-b8a47f","carrierState":"ok","refreshIntervalMinutes":720}   （装配后首轮）
S2_FACT {"state":"verified","action":"refreshed","runId":"rep-20261221T181303Z-2507b2","carrierState":"ok","refreshIntervalMinutes":720}   （观测到的载体 runId=rep-stale-event-1，声明 stale sha cccc…）
S3_FACT {"state":"verified","action":"refreshed","runId":"rep-20261221T181303Z-274454","carrierState":"ok","refreshIntervalMinutes":720}   （观测到的载体 runId=rep-stale-event-2，仍是同一个 stale sha）
S4_FACT {"state":"not-evaluated","action":"not-due","reason":"not due: ran 0m ago within the 720m interval — nothing ran"}                  （重放 rep-stale-event-2 的字节 ⇒ 不再武装）
```

该臂两条 Fact `action` 读数：`S2_FACT` 与 `S3_FACT` 都是 `"refreshed"`（同一个旧 sha、不同 write ⇒ 各自武装一次），`S4_FACT` 是 `"not-due"`。

5b 读数（同一载体 = `plugin/scripts/report-refresh-routine.ts`；命中数 2，全部已修）：

```
$ grep -n "Signature =" plugin/scripts/report-refresh-routine.ts
866:  const cadenceSignature = cadenceForces
876:  const producerSignature = producerForces
COUNT=2
```

两处签名均为 `<value>@<event>`（`carrierEventIdentity` 定义在 `:716`）。

**跨文件观察（⛔ 不在本任务 Touches，未改）**：`grep -rn "Signature =" plugin/scripts/*.ts` 另命中 3 处同形「值签名」——`coldstart-carrier-routine.ts:502`（定义 `:390-393`，只含 `state/declaredSha/onDiskSha`）、`throughput-ab-refresh-routine.ts:1428`（`acSetSignature`）与 `:1433`（定义 `:535-538`，只含 `state/producerSha`）。它们是否同患「首个观察吃掉整个窗口」取决于各自载体是否被反复同形覆写；本任务不改（Touches 外，机制与证据属别的任务），只作观察项登记。

### AC4｜没有「让一次性 run 假装有节奏」

- fixture 里 `prepareReportRun`（**不带** `refreshIntervalMinutes`）+ `executeReportRun` 的载体：`SHOT1_CARRIER {"refreshIntervalMinutes":null,...}`（见 AC2 块）——真的一次性 run 仍写 `null`；测试 `C2` 也逐条断言 `refreshIntervalMinutes === null`。
- 生产载体零手工写入：`git diff --name-only develop...HEAD` = `plugin/scripts/report-refresh-routine.ts`、`plugin/test/report-refresh-routine.test.mjs`（不含 `.quay/report-goal-920.json`）；worktree `git status --porcelain .quay/` = **空**（`--verify-run` 留下的 stale `verify-state-*.json` 已在取读数前删除，它不是载体写入）；主检出 `.quay/report-goal-920.json` 仍是 `{"generatedAt":"2026-12-21T17:40:27.930Z","runId":"rep-20261221T174022Z-1e449d","refreshIntervalMinutes":null,"evaluated":true}`（与 Finding 同一读数，本任务没写过它）。

### AC5｜（待外部）本轮取不到，未勾

修复尚未到达生产面（主检出）。在 `/data/home/yale/work/quay` 跑 AC-991 判据**原文**（从 `goals/AC-991-*.md` 读出，不重打）：

```
EXIT=1
stderr: report carrier declares no usable refreshIntervalMinutes (null): a one-shot carrier is indistinguishable from a live one
carrier: {"generatedAt":"2026-12-21T17:40:27.930Z","runId":"rep-20261221T174022Z-1e449d","refreshIntervalMinutes":null,"evaluated":true}
```

⇒ 「修复到达生产面后 exit 0 且载体 720」这一臂要等本分支经 fan-in 落到 develop、主检出同步、例程下一轮写出载体之后才能取；⛔ 不以 worktree 读数冒充，AC5 保持未勾并标注（待外部）。

### DoD1｜在真实读取路径上被操作过一次：720 → null → 720

同一 root（fixture，例程自己写 → 一次性 run 覆写 → 下一轮例程写回）：

```
720 : R1_CARRIER {"runId":"rep-20261221T181301Z-eff39b","refreshIntervalMinutes":720,"generatedAt":"2026-12-21T18:13:01.474Z"}   ← Fact R1_FACT action:"refreshed"
null: SHOT1_CARRIER {"runId":"rep-20261221T181301Z-a439db","refreshIntervalMinutes":null,"generatedAt":"2026-12-21T18:13:01.497Z"}  ← 一次性 run（无节奏）
720 : R2_CARRIER {"runId":"rep-20261221T181301Z-aeb5e5","refreshIntervalMinutes":720,"generatedAt":"2026-12-21T18:13:01.964Z"}     ← Fact R2_FACT action:"refreshed"
```

### DoD2｜scoped gate（新臂所在文件出现在其输出里）

```
$ bash <WT>/scripts/test.sh --for-task gap-ac991-cadence-bypass-consumed-by-value --allow-thin
EXIT=0        （最终树：/tmp/ac991-scoped-gate-final2.log）
$ grep "report-refresh-routine.test.mjs" <log>   ⇒   + plugin/test/report-refresh-routine.test.mjs
$ grep "H2 —\|H3 —" <log>                      ⇒   ✔ H2 — each DIFFERENT one-shot overwrite re-arms the cadence bypass; the SAME write does not
                                                   ✔ H3 — the producer-identity bypass is per WRITE too: a repeatedly-declared stale sha re-arms on a new run
ℹ tests 21 / pass 21 / fail 0
```

（行号不引：它随 develop 合进来的 task-store 体量移动 —— 上一棵树上是 432/493/494，合并后同一批命中在 1473/1534/1535，故按 grep 命中内容引用，⛔ 不把会滑动的行号当读数。）

同一命令由 `worker-driver.ts --verify-run` 再跑一次（补建 prebuilt dist 后）：`{"exitCode":0,"classification":"green","mustFix":[],"baselineAvailable":true}`。

### DoD3｜负控制（一条命令取假）

worktree 内把两处签名改回「只有值」（`sed -i 's/@\${carrierEventIdentity(before)}//g'`，⛔ 未提交）后跑同一测试文件：

```
✖ H2 … got not-due: not due: ran 0m ago within the 720m interval — nothing ran
✖ H3 … got not-due: not due: ran 0m ago within the 720m interval — nothing ran
ℹ tests 2 / pass 0 / fail 2        EXIT=1
```

`git checkout -- plugin/scripts/report-refresh-routine.ts` 复原后：`ℹ tests 21 / pass 21 / fail 0`，`EXIT=0`。

### DoD4｜判据文本与裁定边界未动

```
$ git diff develop...HEAD -- goals/ tasks/gap-ac1007-carrier-runid-vs-latest-ruling.md
（空）
$ git diff --name-only develop...HEAD
plugin/scripts/report-refresh-routine.ts
plugin/test/report-refresh-routine.test.mjs
tasks/gap-ac991-cadence-bypass-consumed-by-value.md        （本品）
```

逐条落在 `## Touches` 内。

另两条读数（同一状态，两个判据，都点名 AC5 是唯一未勾项）：

```
$ quay task check gap-ac991-cadence-bypass-consumed-by-value --root <WT> --json
{"gate":"execute->done","ok":false,"acTotal":5,"acChecked":4,"dodTotal":4,"dodChecked":4,"reason":"4/5 AC checkboxes checked"}   EXIT=1

$ fan-in-ac-completion-gate.ts --task gap-ac991-cadence-bypass-consumed-by-value --worktree <WT> --json
{"ok":true,"status":"pass-external","total":9,"checked":8,"unchecked":1,"message":"剩余未勾 1 项均为（待外部）/外层验证——可翻 done"}   EXIT=0
```

⇒ 严格 gate 拒绝翻 done（AC5 未取到），fan-in 的 AC-completion gate 认它是（待外部）。本 worker 不把 AC5 勾上；是否落 done 由收尾/裁定面按（待外部）语义决定。

## Dark axis (ADR-007)

该轴仍暗,理由:本任务只改 `report-refresh-routine.ts` 内的两个旁路签名的观测身份与其测试，未新增或移动模块与依赖边，L_D/L_G 对本 diff 无增量读数。