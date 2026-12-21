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

- [ ] AC1｜red-first：新增测试臂在**未修复**的 `report-refresh-routine.ts` 上先失败（贴失败原文，失败行必须点名 `action:"not-due"` 或「旁路未武装」），应用修复后同一测试文件转绿；两段 exit code 与失败/通过行原文贴 `## Evidence`。
- [ ] AC2｜两次**不同** `runId` 的同形 `null` 覆写各自武装一次（两条 `action:"refreshed"`），而同一 `runId` 的重复求值最多跑一次（第二次必须是 `action:"not-due"`，证明没有自激循环）；三条 Fact 原文贴 `## Evidence`。
- [ ] AC3｜兄弟实例同批修：第二个旁路（`@producer_identity`，签名 `String(before.producerSha)`）在「载体反复声明同一个旧 sha」时也各自武装一次，而不是首个观察吃掉整个窗口；贴该臂的 Fact `action` 两条读数，并按硬规则 5b 贴 `grep -n "Signature =" plugin/scripts/report-refresh-routine.ts` 的命中数与前 3 条原文（写不出这个数 ⇒ 视为只修了被报出来的那一处）。
- [ ] AC4｜⛔ 不许靠「让一次性 run 假装有节奏」过线：fixture 里 prepare 一个不带 `refreshIntervalMinutes` 的 run，其载体仍写 `refreshIntervalMinutes === null`；且本任务对生产 `.quay/report-goal-920.json` 零手工写入（`git diff develop...HEAD --name-only` 不含它、`git status --porcelain .quay/` 为空）。两条读数原文贴 `## Evidence`。
- [ ] AC5｜修复到达生产面（主检出）之后，在 `/data/home/yale/work/quay` 跑 AC-991 判据原文 ⇒ exit 0，且载体 `refreshIntervalMinutes=720`、`generatedAt` 来自例程那一轮（该轮 Fact `action:"refreshed"` 的 `runId` 与载体 `runId` 逐字相同，且不是 `rep-20261221T174022Z-1e449d` 这类一次性 run 的 runId）。（待外部）

## DoD

- [ ] 该修复在**真实读取路径**上被操作过一次，不是只有测试绿：fixture 里由例程自己写出 `refreshIntervalMinutes=720` 的载体 → 一次同形一次性 run 覆写为 `null` → 下一轮例程在同一 root 把 720 写回；三段载体字节（720 → null → 720）与三段对应 Fact `action` 原文贴 `## Evidence`。
- [ ] 新增/改动的测试臂可定位：`scripts/test.sh --for-task gap-ac991-cadence-bypass-consumed-by-value` exit 0，且新臂所在文件出现在该次 scoped gate 的输出里（贴 log 路径与命中行，⛔ 只用一次本地 `node --test` 单跑代替）。
- [ ] 负控制可由一条命令取假：把签名改回「只有区间值」的临时副本上跑同一测试文件 ⇒ exit 非 0（贴 exit code 与失败臂名）；改回后 exit 0。⛔ 负控制只在 worktree 内的副本/补丁上做，不提交。
- [ ] 判据文本与裁定边界未动：`git diff develop...HEAD -- goals/ tasks/gap-ac1007-carrier-runid-vs-latest-ruling.md` 为空，且本分支只改 `## Touches` 列出的文件（`git diff --name-only develop...HEAD` 逐条落在其内）。

## Evidence

（执行轮填写：AC1–AC5 与 DoD 各条的原文读数、fixture 路径、命令与 exit code。⛔ 不把「测试全绿」当作任一读数；生产载体读数须带采集时刻，因为它随例程轮次移动。）

## Dark axis (ADR-007)

该轴仍暗,理由:本任务只改 `report-refresh-routine.ts` 内的两个旁路签名的观测身份与其测试，未新增或移动模块与依赖边，L_D/L_G 对本 diff 无增量读数。