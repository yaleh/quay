---
id: gap-meta-producerbindingguard
title: 四个主指标 AC 在载体生产者身份不匹配时必须返回 not-evaluated(exit 3)，而非 fail/pass
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-982
---
## Finding
AC-977 made .quay/throughput-ab.json bind producerSha, but the four main-metric consumers (AC-968/973/974/975) read the carrier without checking it: AC-982's own criterion measures a producer-stale carrier yielding 1/0/1/1 instead of 3, so a carrier written by an older producer is judged as a live verdict instead of not-evaluated (hard rule 3b — 'unreadable/freshness-unknown' must not share an output shape with 'judged'). No task carries AC-982 and no live carrier owns the gap.

本轮读数（criteria[23].verdict）= `"fail"`，采于 2026-12-13T16:54:57Z，由 meta-driver 机械采集。
涉及机制关键词：`producerBindingGuard`（立案前已搜既有任务，无人认领）。

## 实现摘要

- AC-968/973/974/975 四条 goal criterion 在载体的 `JSON.parse` 之后、任何「已求值 / 未求值」判断之前，各插入**同一段**生产者绑定守卫：`producerBinding.producerSha` 必须是 40-hex **且**等于 `git hash-object plugin/scripts/throughput-ab.ts`，否则 `console.error` 写明「谁写的 / 盘上是谁」后 `process.exit(3)`；`producerSha:null` 的未绑定态同样 exit 3。
- 生产者根解析顺序：先 `carrier.root`（载体自报的产出根），取不到再退回 cwd；两处都取不到 40-hex ⇒ exit 3（「读不懂 ⇒ 未评估」，不与 pass/fail 同形）。
- 写入走 Provider ABI：`quay goal write <id> --criterion <new> --root <worktree>`；YAML 往返后除 `criterion` 外零字段变化，读回与写入逐字节一致。
- ⛔ 没有新建并行身份机制：载体侧（AC-977 的 `buildProducerBinding` / refresh routine 的 `producerIdentityForcesRemeasure`）一字未改，`plugin/scripts/throughput-ab.ts` 也未改（改它会让在飞载体的 `producerSha` 立刻过期、四个判据集体转 not-evaluated，是无谓副作用）。本任务只是给四个**消费者**补上「读绑定 + 不匹配即拒判」。
- 守卫在四条 criterion 里内联而非抽成共享模块，是判据执行环境逼出来的：AC-982 的判据把四条 criterion 复制到 `mkdtemp` 目录里跑（那里没有 workspace，`plugin/scripts/**` 不可 require），守卫必须自包含。行为层面的防漂移由 AC-982 自己永久承担——它动态读这四条 criterion 并两臂都判，任何一条丢掉守卫就会红。

### 实跑读数（本任务 worktree，`root=/home/yale/work/quay-worktrees/gap-meta-producerbindingguard`）

- 改前对照：`quay goal gate AC-982` ⇒ fail，`AC-968: producer-stale carrier gave exit 1 instead of 3 | AC-973: 0 | AC-974: 1 | AC-975: 1`（与 Finding 的 1/0/1/1 一致）。
- 改后：`quay goal gate AC-982` ⇒ **pass / exit 0**。
- 逐条两臂（复刻 AC-982 的 harness，另加 unbound 臂；表内是各自的 exit code，3 = not-evaluated）：

| AC | matched | stale | unbound |
|---|---|---|---|
| AC-968 | 1 | 3 | 3 |
| AC-973 | 0 | 3 | 3 |
| AC-974 | 1 | 3 | 3 |
| AC-975 | 1 | 3 | 3 |

- 生产载体上四条判据的既有 verdict 未被守卫改变（守卫只加 not-evaluated 臂）：AC-968 fail / AC-973 pass / AC-974 fail / AC-975 fail。
- 负控①（撤掉 AC-974 的守卫）⇒ AC-982 fail，且点名 `AC-974: producer-stale carrier gave exit 1 instead of 3 (not-evaluated)`。
- 负控②（把 AC-973 的守卫改成恒触发）⇒ AC-982 fail，且点名 `AC-973: not-evaluated even with a MATCHING producer => the gate would be vacuous`。
- 两个负控都用 `git checkout HEAD -- <goal file>` 还原，工作树干净。

### ADR-007 暗轴读数

- L_D import-graph-check: files=685 edges=2063 valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0 retiredShimHits=0（`node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --root .`，exit 0 PASS）
- 图轴以外的结构轴本轮没有复算（delta 只有 goal criterion 文本，未新增/移动模块与依赖边）；上面那行是实跑读数，不是转述。

## Acceptance Criteria
- [x] `node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-982 --root /data/home/yale/work/quay` ⇒ Exit 0: every one of AC-968/973/974/975 returns 3 (not-evaluated) when producerBinding.producerSha does not match git hash-object of plugin/scripts/throughput-ab.ts, and none of them returns 3 for a matching producer.（同一判据已在本任务 worktree 以 `--root /home/yale/work/quay-worktrees/gap-meta-producerbindingguard` 实跑 exit 0；`--root /data/home/yale/work/quay` 的那一次须等本分支落地 + doc→主检出同步后重跑）（待外部）

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假：两臂实跑 + 两个方向的负控（撤守卫 ⇒ 红并点名 stale 臂；守卫恒触发 ⇒ 红并点名 matched 臂），均已记录在上方读数里。
- [x] 修的是既有机制而不是新建并行机制：复用 AC-977 已写进载体的 `producerBinding.producerSha`（载体侧与 refresh routine 一字未改），只在四个消费者的判据里补「读绑定 + 不匹配即拒判」；`producerSha:null` 的未绑定态同样 exit 3（硬规则 3b）。

## Touches
- plugin/scripts/throughput-ab.ts
- goals/AC-968-goal-918-的主指标必须在生产载体上被测量-完整验收后-landed-tasks-h-的-a-b-读数-boots.md
- goals/AC-973-goal-918-的护栏必须在与主指标同一生产载体上被读出-首次落地率-worker-rounds-per-task-p.md
- goals/AC-974-goal-918-的退出条件-点估计至少-10-必须由两臂重算-相对提升-10-且与载体自带-claim-对账-而不只判.md
- goals/AC-975-goal-918-的主指标必须按复杂度匹配-a-b-改进须在-changed-lines-touches-test-ti.md
- tasks/gap-meta-producerbindingguard.md
