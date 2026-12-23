---
id: gap-ac1049-report-carrier-producer-stale-deadline
title: GOAL-920 AC-1049｜报告载体 producerBinding 须记录 intervalMinutes +
  producerStaleSince：生产者变更后的重测须有 2× 间隔的硬期限
status: needs-human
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

- [ ] `node --test plugin/test/report-refresh-routine.test.mjs plugin/test/goal920-report-carrier.test.mjs` ⇒ exit 0，且新臂覆盖三条：(a) bound 载体由真实写出路径（`buildGoalCarrier` / 例程轮）带 `producerBinding.intervalMinutes === 声明节奏` 且 `producerStaleSince === null`；(b) bound-但-失配 的载体在例程轮里被写入 `producerStaleSince = 该轮 started`、`intervalMinutes` 被补齐，第二次观察**保留首个时间戳**；(c) 成功重跑后载体重新 bound（`producerStaleSince === null`、`producerSha === 盘上 sha`）。
- [ ] AC-1049 判据三臂实跑（判据从 `quay goal show AC-1049 --json` 取，⛔ 不复制一份）：fixture 里 `bound ⇒ exit 0`、stale 且 `producerStaleSince` 在 2×interval 内 ⇒ `exit 3`、stale 且龄 > 2×interval ⇒ `exit 1`。⚠️ 这条只证明判据三态可取假（今天实测已是 0/3/1），**不是**实现的证据。
- [ ] 实落地产出：在任务 worktree 跑一次真实写出路径（`node --experimental-strip-types plugin/scripts/report-refresh-routine.ts --root <worktree> --json`，或等价的真实 report 运行），随后读 `.quay/report-goal-920.json` 的 `producerBinding` ⇒ 两键在场、`producerStaleSince === null`、`intervalMinutes` 等于 `.quay/config.yml` 的 `720`；再跑 `node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1049 --root <worktree>` ⇒ exit 0。
- [ ] 负控：把期限落盘那一步删掉（mutation）后，(b) 臂必须红，且 bound-失配载体走判据时 `exit 1` 而不是 `exit 3`——证明这条 AC 不是恒真。

## Definition of Done

- [ ] 上面判据实跑通过，且判据能取假：mutation（去掉 `producerStaleSince` 落盘）⇒ `report-refresh-routine.test.mjs` 红，且 fixture 里 bound-失配载体的 stale 臂返回 `exit 1` 而非 `3`；恢复后全绿。读数（命令 + exit code + 关键输出）贴进本任务。
- [ ] 真实落地，不是 fixture 回声：该任务 worktree 里由真实写出路径产出的 `.quay/report-goal-920.json` 带 `producerBinding.intervalMinutes` / `producerStaleSince` 两键，AC-1049 对这份载体 `exit 0`；并把本任务自身对 `report-goal-carrier.ts` 的改动当作真实时序：改动落地前盘上旧载体即为 producer-stale（实测 `exit 1, no usable intervalMinutes`），落地后下一轮 stamp + 成功重跑把载体带回 bound，两步读数都记下。
- [ ] 修的是既有机制：复用 `producerForces` / `evaluateReportRefreshForceDue` 的重测触发与唯一 carrier 写入路径；⛔ 不新增例程、调度器、第二个 carrier 写者或默认节奏；`absent`/`unbound` 载体的读数语义（AC-1049 的 exit 3）不变。

## Touches
- packages/quay/src/report/report-goal-carrier.ts
- plugin/scripts/report-refresh-routine.ts
- plugin/test/report-refresh-routine.test.mjs
- plugin/test/goal920-report-carrier.test.mjs
- tasks/gap-ac1049-report-carrier-producer-stale-deadline.md

## Needs-Human

**执行 2026-12-23T16:18:04.130Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：unsatisfiableUnannotatedAc=[真实落地，不是 fixture 回声：该任务 worktree 里由真实写出路径产出的 `.quay/report-goal-920.json` 带 `producerBinding.intervalMinutes` / `producerStaleSince` 两键，AC-1049 对这份载体 `exit 0`；并把本任务自身对 `report-goal-carrier.ts` 的改动当作真实时序：改动落地前盘上旧载体即为 producer-stale（实测 `exit 1, no usable intervalMinutes`），落地后下一轮 stamp + 成功重跑把载体带回 bound，两步读数都记下。]（连续 3 轮被结构上不可派的拦截挡住 ⇒ 作者/人改写；⛔ 不派 fix worker）
