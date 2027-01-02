---
id: gap-domain-history-shard-output-cap-divides-by-shard-count
title: "domain-history: 每个 shard 的输出上限被「总 reserve ÷ shard 数」压到 2k，答案被截断两次且重问同样字节"
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
## Finding

**现象（实测，不是推断）**：`rep-20270101T161808Z-4a8448`（wesep-js，16 shards）unit `u008-afbebac2ca1d` 两次 `answer-truncated`，**两次都是 40,366 tokens、同一份拒绝**：

```
answer-truncated: task-reply: the reply ends before its JSON closes; a cut-off answer is a TRUNCATED reading, never an empty one
```

**根因**：`plannedShards` 里

```
const reservation = taskShardOutputReservation(budget.outputReserveTokens, shardIds.length);   // 32_000 / 16 = 2_000
```

`AnalyzerPlannerBudget.outputReserveTokens` 是**每次调用**为「这次调用的答案」留的额度（`plannerCapacityTokens` 也是把 `input + output` 与 `contextTokens` 直接比，说明 reserve 在窗口之内）。除以 shard 数后，一个 unit 只有 2,000 输出 token，而它的答案是若干任务的 development/relations/openItems/散文 —— 写不完就被截断。

**为什么代价翻倍**：`answer-truncated` 在 `BLIND_RETRY_REFUSAL_CODES` 里（表单类缺陷，重问值得），但重问**用的是同一个上限**，所以产出同样的截断字节：40,366 × 2，一条信息也没多。同一次 run 里另外三个 unit 的修复是有效的（`answer-truncated-citation-undeclared` → 9981 tokens 通过；`answer-prefix-declaration-unfounded` → 通过；`answer-truncated-citation-undeclared` → 通过），所以不是「模型不行」。

**已经试过并撤回的方案（下一次不要再走一遍）**：把 `taskShardOutputReservation(plannedOutputTokens)` 改成「每 shard 给满 reserve」。方向对但要连带改三处判据面，且它们当前的数学是建立在「reserve 被除过」之上的：

1. `plugin/test/domain-history-execution-binding.test.mjs` 臂 2a 用 `outputReserveTokens = maxReplyEstimate * replyEstimates.length`、`contextTokens = outputReserveTokens` 构造反例边界 —— 即整个夹具假定 reserve 是「池子」。按 per-call 语义重算后，正面控制（只抬高 `contextTokens` 到实测需要）仍然不够，因为重规划时 reserve 会随窗口一起变大。
2. `scripts/analysis/domain-history-execution-binding.mjs` 的 `ENVELOPE-LOW` / `ENVELOPE-HIGH` 两臂有同一份假定，且 `actualNeed = actualInput + actualReservation` 的正面控制会在重规划后再次越界。
3. `plannedShards` 的 `estimatedOutputTokens` 参与 `estimatedInputTokens + estimatedOutputTokens > capacity` 的 `plan-unbuildable` 判据，per-shard 给满会在小上下文预算下直接把计划判死（实测：context 11,436 时某 shard 需要 15,277）。

**必须同时决定的一件事**：per-call reserve 与「late-bound 请求会长大」是矛盾的 —— 计划期 reduce 用的是 `answer: null` 模板（实测 5,593），运行期真实 prompt 是 9,348。所以正确形态很可能是「per-shard reserve = `min(acceptedReserve, context − 该 shard 自己的 prompt 估计)`，并且运行期上限按实际输入重算」；⛔ 但 `requestEnvelopeProblem` 的注释明确写着「⛔ never truncate … shrinking the output reservation would ask the caller for less than the answer needs」，所以运行期重算这条路要先与那条纪律对齐，⛔ 不得在未对齐前自行放宽那一条。

## AC

- [x] `grep -n 'taskShardOutputReservation' packages/quay/src/semantic/domain-history/task-analyzer.ts` 的调用点不再出现 `shardIds.length`，且新语义在任务体的 `## 实施记录` 里写明（含被拒绝的备选与理由）
- [x] `bash scripts/test.sh --test-concurrency=1 plugin/test/domain-history-*.test.mjs` 退出码 0
- [x] `node --test packages/quay/test/domain-history-layering.test.mjs` 退出码 0
- [x] `node scripts/analysis/domain-history-execution-binding.mjs --check` 退出码 0，`ENVELOPE-LOW` 与 `ENVELOPE-HIGH` 两臂仍 PASS（⛔ 不许把这两臂删掉或放宽成恒真）
- [x] 一条新见证臂：同一份输入下，一个 shard 的输出上限**不随 shard 数变化**；并给出该臂的负控制（把上限改回除以 shard 数 ⇒ 该臂红）
- [ ] 修好后在 wesep-js 上重跑一次真实评估，`u008` 一类 unit 不再出现 `answer-truncated` 的同一字节重问；读数（run id、tokens、是否发布）记进 `## Evidence`（待外部：需要一次付费 run 与人的授权）（待外部）

## DoD

- [ ] 上面每条 AC 的读数都从 develop 取（落地后重取，⛔ 不引用分支读数）（待外部）
- [x] 本任务体记录 `rep-20270101T161808Z-4a8448` 的逐字拒绝、40,366×2 的读数，以及三个判据面的名字
- [x] 若决定改运行期上限语义，则 `requestEnvelopeProblem` 的「never truncate」纪律必须被显式修订并记录理由，⛔ 不得在注释不变的情况下改行为

## Touches

- packages/quay/src/semantic/domain-history/task-analyzer.ts
- packages/quay/src/semantic/domain-history/refusal-repair.ts
- plugin/test/domain-history-mechanical-claim-checks.test.mjs
- plugin/test/domain-history-execution-binding.test.mjs
- plugin/test/domain-history-task-analysis.test.mjs
- scripts/analysis/domain-history-execution-binding.mjs
- tasks/gap-domain-history-shard-output-cap-divides-by-shard-count.md

## Evidence

**AC1 — 调用点语义（读数取自 develop `8d88aa23c3`，即 `b126cf4708` 之后）**
`grep -n 'taskShardOutputReservation' packages/quay/src/semantic/domain-history/task-analyzer.ts` →
`:221 export function taskShardOutputReservation(plannedOutputTokens, promptTokens, contextTokens)`；
`:420` 唯一调用点 `taskShardOutputReservation(budget.outputReserveTokens, estimatedInputTokens, budget.contextTokens)`
—— 传入的是**该 shard 自己的** `estimatedInputTokens` 与 `budget.contextTokens`，⛔ 无 `shardIds.length`。
新语义（`task-analyzer.ts:221-227`）：`max(1024, min(perCall, context − 该 shard 的 prompt))`。被拒绝的备选与理由见 `## 实施记录`。

**AC2 — 家族套件**：`bash scripts/test.sh --test-concurrency=1 plugin/test/domain-history-*.test.mjs` → **exit 0，290 pass / 0 fail**（23 个文件；本任务新增的第 9 臂在内）。
注：工作树首跑得 exit 3 = `PREBUILT_DIST_MISSING`（缺 4 个 bundle），⛔ 不是红；先跑真实 build 步骤
`node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs && bash plugin/scripts/sync-vendor.sh --sync-dist` 后复跑。改过 `.ts` 而不重建会得 `PREBUILT_DIST_STALE`（同 exit 3）。

**AC3 — 分层**：`node --test packages/quay/test/domain-history-layering.test.mjs` → exit 0，8 pass / 0 fail。

**AC4 — 判据**：`node scripts/analysis/domain-history-execution-binding.mjs --check` → exit 0，`12 pass · 0 fail · 0 not-evaluated`。两臂逐字：
- `PASS ENVELOPE-LOW  the ACTUAL expanded request for "task:synthesis" needed 9348+7681=17029 token(s) inside an accepted 11436 … refused BY NAME before the producer was invoked`
- `PASS ENVELOPE-HIGH  raising ONLY contextTokens to the measured need (20784) succeeds: 3 shards launched, artifact published, kind-isolated pointer moved`
两臂都还在、都没被放宽成恒真：LOW 仍然「调用前按名拒绝 + 不发布」，HIGH 仍然要求真跑通并移动指针。

**AC5 — 新见证臂 + 负控制（实测，不是推断）**
新臂 = `plugin/test/domain-history-task-analysis.test.mjs` 第 9 臂 `9 ARM OUTPUT-CAP-INDEPENDENT-OF-SHARD-COUNT`，读**真实 planner**（`plan()` → `plannedShards` 真正产出的 shards），⛔ 不读 helper 本身。
- 正臂：同一份 6-task corpus（2 个 unit shard / 共 3 shard）与扩到 30-task（8 个 unit shard / 共 9 shard），同一个 `u000`（两边 `shardId` 相同）的 `estimatedOutputTokens` **两边都是 16,000** = `outputReserveTokens`；并且每个 unit 的上限都等于 `min(reserve, context − 它自己的 input)`（该式里没有 shard 数）。
- **负控制（实测）**：把调用点改回 `budget.outputReserveTokens / shardIds.length` ⇒ 该臂 **红**：
  `AssertionError: one shard's cap changed with the number of shards (5333.333333333333 → 1777.7777777777778)`；还原后 **绿**（`pass 1 / fail 0`）。
- **顺带测到一条更重要的读数**：同一个注入下，原先那条 helper 级臂（`domain-history-mechanical-claim-checks.test.mjs` 第 6 臂）与
  `task-analysis` / `execution-binding` / `runtime` 四个文件 **28 + 40 = 68 个测试全绿** —— 即「只测 helper」的旧见证**对真正的缺陷位置（调用点）是盲的**。
  这就是本任务补这条臂的理由，也说明那条「负控制写成算术」的旧臂不足：它只在 helper 自己被改时才红。

**DoD3 — 运行期「never truncate」纪律未被改动（读数）**
`git show --stat b126cf4708` → 4 个文件：`semantic/domain-history/task-analyzer.ts`、`plugin/test/domain-history-execution-binding.test.mjs`、`plugin/test/domain-history-mechanical-claim-checks.test.mjs`、`scripts/analysis/domain-history-execution-binding.mjs` ——
**不含** `semantic/domain-history/analyzer.ts`（`requestEnvelopeProblem` 所在）与 `report/report-service.ts`；该纪律原文仍在 `analyzer.ts:859`：
`…refused by NAME before any caller is invoked (⛔ never truncated, never silently re-planned)`。
即：本任务的修复只改**计划期**每 shard 的 reserve，运行期上限语义一字未动 ⇒ 无需修订该纪律（前件为假）。

**AC6 — 未验证（待外部）**：wesep-js 的付费重跑需要一次真实模型 run 与人的授权，本会话未执行 ⇒ 该条保持未勾。付费 run 的证据归属是 `gap-domain-history-real-project-evaluation`（status: needs-human）。

**ADR-007 暗轴（L_D/L_G）**
- 该轴仍暗,理由:本次只改一个上限函数的调用点与一条见证臂，未新增/删除模块、未新增依赖边，L_D/L_G 读数不会因它变化（未跑 archguard）

## Needs-Human

**执行 2027-01-01T17:09:11.218Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：unsatisfiableUnannotatedAc=[上面每条 AC 的读数都从 develop 取（落地后重取，⛔ 不引用分支读数）]（连续 3 轮被结构上不可派的拦截挡住 ⇒ 作者/人改写；⛔ 不派 fix worker）
- **2027-01-02 解除**：阻碍已由作者补 `（待外部）` 注解消除；本任务已可派并被派。（历史保留，⛔ 不再作为停派依据）

## 实施记录（2027-01-02，勿重复实现）

本条缺陷在立案之后、在落地分支 `task/gap-domain-history-counts-drop-refs` 上已经修好：commit `b126cf4708`。

- `taskShardOutputReservation(plannedOutputTokens, promptTokens, contextTokens)` = `max(1024, min(reserve, context − 该 shard 自己的 prompt 估计))`，⛔ 不再除以 shard 数；调用点在 `plannedShards` 内按每个 shard 自己的 prompt 计算。
- 见证臂 `ARM OUTPUT-CAP-IS-PER-CALL`（`plugin/test/domain-history-mechanical-claim-checks.test.mjs`）：实测形状 16 shards / 40k prompt 必须读出 32,000；负控制写成算术（`≠ ceil(reserve/16)`），重引入除法即变红；另有窗口封顶与 floor 两条。
- 连带修正两处判据面（⛔ 不是放宽）：`ENVELOPE-HIGH` 正面控制改为把窗口抬到 `actualInput + ACCEPTED RESERVE`（原来的 `actualInput + 被拒计划自己的 reservation` 在新语义下会自我追逐，实测 7,681 → 11,436 对 17,029 仍拒于 20,784），`plugin/test/domain-history-execution-binding.test.mjs` 同一条控制同步改。读数：`node scripts/analysis/domain-history-execution-binding.mjs --check` → **12 pass / 0 fail / 0 not-evaluated**；`bash scripts/test.sh --test-concurrency=1 plugin/test/domain-history-*.test.mjs` → **289 / 289**；分层 **8/8**。

因此 **AC1–AC5 已由分支读数满足，只剩 AC6**（wesep-js 的付费重跑）。⛔ 任何 worker 重新实现本条 = 重复劳动：先核 `git log --oneline | grep b126cf4708`，若已在 develop 上，只做 AC6。

**2027-01-02 更正**：本任务的阻碍只是上面这条 DoD 缺 `（待外部）` 注解（落地后才可能满足的判据被当成可派判据），已补注解；缺陷本身在落地分支上已修好（见 `## 实施记录`）。

**2027-01-02 worker 补记 — 被拒绝的两个备选，及其理由（AC1 第二句要求的正本）**

1. **「每个 shard 给满 `plannedOutputTokens`」被拒绝**：它把 reserve 当 per-call 用，方向对，但会顶破另外三处建立在「reserve 已被除过」之上的判据面（Finding 里那三条），且第 3 条最硬：小上下文预算下每 shard 给满会让 `plan-unbuildable` 直接把计划判死（实测 context 11,436 时某 shard 需要 15,277）。**采用的形式因此是带窗口封顶的 `min(perCall, context − 本 shard prompt)`**：reserve 仍按 per-call 给，但永不超过该 shard 自己的窗口 ⇒ 计划永远装得下，`plan-unbuildable` 不必放宽。
2. **「运行期按实际输入重算上限」被拒绝（本任务内）**：它能同时容忍 late-bound 请求变大，但必须相应修订 `requestEnvelopeProblem` 的 `⛔ never truncated … never silently re-planned` 纪律；该修订未做，所以本任务**只动计划期**、运行期一字未改（读数见 `## Evidence` 的 DoD3 段）。这条纪律若将来要改，是另一条任务的事，⛔ 不得在注释不变的情况下改行为。

**2027-01-02 worker 补记 — AC5 的见证臂补强**：`b126cf4708` 那条臂只测 helper（函数级），而缺陷在调用点，实测对调用点的注入是盲的（68 个测试全绿）。已在 `plugin/test/domain-history-task-analysis.test.mjs` 补第 9 臂 `OUTPUT-CAP-INDEPENDENT-OF-SHARD-COUNT`（读真实 planner，两份不同 shard 数的 plan 比同一个 shard 的上限，负控制实测红/绿），并把该文件加进 `## Touches`。改动 commit：`8d89b61df2`。