---
id: gap-develop-red-set-honest-not-evaluated-on-green-round
title: 绿轮诚实第三态：carrier 写 not-evaluated + reason，读面把「红」与「读数过期」分开（人裁定 D=3）
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
## Proposal

人 2026-12-15 裁定（D）：绿轮取**候选 3（诚实第三态）**。现场读数与诊断见 finding `gap-develop-red-set-carrier-stale-on-green-round`：claudecodeui carrier 停在 `2026-12-14T15:32:15.743Z` 的 `state:"reds"` / `consecutiveNonClean:5`，之后 3 个成功轮（15:38:26 / 15:45:20 / 15:52:16 completed）与无 `baseline-red` 步的 trace 证明绿轮**没有观测源**（⛔ 不是「写了被跳过」）。

改造边界：
- 绿轮（无 baseline-red 观测）后，载体写 `state:"not-evaluated"` + `reason:"no-observation-on-green-round"`，`reds` **保留**原值（不清空、不伪造 clean）；
- `consecutiveNonClean` 不因绿轮归零——它计的是连续红轮，绿轮不是它的观测；
- 读面把「红」与「读数过期」分开（硬规则 3b），`--develop-red-reading` 输出第三态而不是继续报 `reds`；
- ⛔ 不得以「任务树 suite 绿」代理「develop 绿」（硬规则 4b：任务树含任务自己的改动）；⛔ 不写 `clean`。
- ⛔ 本任务不引入 develop-only suite 运行（那会改变成本结构，需另裁）。

## Contract

```
measure carrier_state = `.quay/develop-red-set.json` 的 state / reason / reds 三个字段
measure reading_state = `node --no-warnings --experimental-strip-types plugin/scripts/worker-driver.ts --develop-red-reading --json` 输出的 state 字段
band carrier_state = 红轮 state=reds；其后无观测的成功轮 state=not-evaluated 且 reason=no-observation-on-green-round；reds 长度不变
invariant 绿轮不产生 clean：没有真实 develop 观测时 state ⛔ 不得为 clean，consecutiveNonClean ⛔ 不得归 0
invoke `bash scripts/test.sh --for-task gap-develop-red-set-honest-not-evaluated-on-green-round --allow-thin`
control 负控：红轮仍写 state=reds 且 consecutiveNonClean 递增；无观测的轮也不得把 reds 清空
resume 写入调用点 / 载体 schema / 读面 三处，任一落地即提交，其余留可续说明
```

## Dispatch review

reviewer: human
at: 2026-12-15
changed: 人裁定 D=候选 3（诚实第三态）；本任务只改「无观测时如何记录」与读面，不改红轮观测逻辑、不新增 suite 运行。

## Implementation

三处落地（与人裁定的 `resume` 三处一一对应）：

- **载体 schema / 写入纯函数** `plugin/scripts/worker-fan-in.ts`：新增成因 token `no-observation-on-green-round`（进闭集 `DEVELOP_RED_REASON_KINDS`）与 `markDevelopRedGreenRoundNoObservation(prev, input)`——`state:"not-evaluated"`、`reason` 逐字为 token、`reds` 原样沿用（⛔ 不 upsert/remove）、连续计数**原样沿用**（⛔ 不归零、⛔ 不递增：绿轮不是红轴上的观测；递增会让一次成功轮把一个「没测过」的信号往越线上推，从而在没人观测 develop 时自动立案）。
- **写入调用点** `plugin/scripts/worker-driver.ts`：`applyDevelopRedObservation` 新增 `greenRound` 输入——与「这一轮没进 A/B」（`observation === null` 且无 `greenRound`）在**类型上**分开，⛔ 不共用一个 `null`（硬规则 3b）；`greenRoundWithoutDevelopObservation(result, task)` 只读本轮直接量（`outcome` ∈ {landed, landed-already} ∧ (`suiteOutcome` = `done` ∨ `rerun.state` = `rerun-green`)），`landed-already`（suite 根本没跑）**不算**绿轮，`evaluatedAt` 取本轮自己的 `suiteFinishedEpoch`（⛔ 不取墙钟）；接线点仍是 `--mechanical-fan-in` 的**唯一写点**（AC4「写者唯一」判据不变，调用点数仍为 1）。
- **读面** `plugin/scripts/worker-fan-in.ts`：`DevelopRedReadingReport` 新增 `reds`（载体里记下的红点**条数**）、`reasonKind`、`notEvaluatedReason`——`state` 说「这一轮测没测成」，`reds` 说「上次已知有几条红」，两者不再靠同一个数组表达。

## AC

- [x] AC1（绿轮写入）：一次无 baseline-red 的成功轮后，carrier 为 `state:"not-evaluated"` + `reason:"no-observation-on-green-round"`，且 `reds` 数组长度与之前相同。判据：before/after 两段 JSON 贴出。→ 见 EV1（BEFORE/AFTER 两段 JSON 逐字贴出；测试 `AC1 (green round) — a round with no baseline-red observation writes not-evaluated + the reason, reds UNCHANGED` pass）
- [x] AC2（读面区分）：同一时刻 `--develop-red-reading` 输出 `state:"not-evaluated"`，⛔ 不是 `"reds"`；`reds` 计数与 `evaluatedAt` 仍可见。判据：贴出逐字 stdout。→ 见 EV2（逐字 stdout：`"state":"not-evaluated"` ∧ `"reds":1` ∧ `"evaluatedAt":"2026-12-14T15:52:16.000Z"`）
- [x] AC3（负控：红轮不变）：红轮仍写 `state:"reds"` 且 `consecutiveNonClean` 相对上一段递增。判据：测试用例 pass + 贴出 JSON。→ 见 EV3（`state:"reds"`、`consecutiveNonClean` 1→2；测试 `AC3 (negative control) — a RED round is untouched…` pass）
- [x] AC4（⛔ 不伪造 clean / 不归零）：绿轮后 `state !== "clean"` 且 `consecutiveNonClean` 不归 0。判据：两条断言 + 贴出读数。→ 见 EV4（两条断言均 true + 读数；测试 `AC4 — a green round NEVER fabricates clean and NEVER zeroes the streak` pass）
- [x] AC5（回归）：`bash scripts/test.sh --for-task gap-develop-red-set-honest-not-evaluated-on-green-round --allow-thin` rc=0 且 `plugin/test/develop-red-set.test.mjs` `# fail 0`。判据：贴出 rc 与 `# tests` / `# pass` / `# fail`。→ 见 EV5（scoped 门 rc=0：`ℹ tests 213 / ℹ pass 212 / ℹ fail 0 / skipped 1`；单文件 `# tests 34 / # pass 34 / # fail 0`）

## Evidence

### EV1 — AC1：红轮之后的绿轮（BEFORE / AFTER，真实写入路径 `applyDevelopRedObservation`）

复跑：`node --no-warnings --experimental-strip-types /tmp/greenround-evidence/repro.mjs <worktree>`（脚本只读 import 生产模块，未改仓库文件）。

BEFORE（一次真实红轮 @`2026-12-14T15:32:15.743Z`）：

```json
{"develop":"997d9fa5d7fee544bac6749bc3de1bd517963292","evaluatedAt":"2026-12-14T15:32:15.743Z",
 "state":"reds","reasonKind":null,"reason":null,"redsLen":1,
 "redsKeys":["plugin/test/x.test.mjs::the red"],
 "reading":{"consecutiveNonClean":1,"nonCleanSince":"2026-12-14T15:32:15.743Z","ageMinutes":0,"state":"reds"}}
```

AFTER（3 个绿轮 15:38:26 / 15:45:20 / 15:52:16，`observation === null` + `greenRound`）：

```json
{"develop":"997d9fa5d7fee544bac6749bc3de1bd517963292","evaluatedAt":"2026-12-14T15:52:16.000Z",
 "state":"not-evaluated","reasonKind":"no-observation-on-green-round","reason":"no-observation-on-green-round",
 "redsLen":1,"redsKeys":["plugin/test/x.test.mjs::the red"],"lastSeenAt":"2026-12-14T15:32:15.743Z",
 "reading":{"consecutiveNonClean":1,"nonCleanSince":"2026-12-14T15:32:15.743Z","ageMinutes":20,"state":"not-evaluated"}}
```

`redsLen 1 → 1`（不变）∧ `state reds → not-evaluated` ∧ `lastSeenAt` 未被刷新（什么都没观测到）。旧实现在这一步**整轮不写**，载体停在 BEFORE 那一份——这正是 finding 里 3 个成功轮后 carrier 仍停在 15:32 的机制。

### EV2 — AC2：`--develop-red-reading` 逐字 stdout

```
{"carrier":".quay/develop-red-set.json","evaluated":true,"reason":null,"develop":"997d9fa5d7fee544bac6749bc3de1bd517963292","evaluatedAt":"2026-12-14T15:52:16.000Z","state":"not-evaluated","reds":1,"reasonKind":"no-observation-on-green-round","notEvaluatedReason":"no-observation-on-green-round","reading":{"consecutiveNonClean":1,"nonCleanSince":"2026-12-14T15:32:15.743Z","ageMinutes":20,"state":"not-evaluated"},"derived":false,"liveAgeMinutes":154,"threshold":{"consecutiveNonClean":3,"ageMinutes":60},"crossed":false,"triggeredBy":[],"action":{"threshold":{"consecutiveNonClean":3,"ageMinutes":60},"crossed":false,"triggeredBy":[],"at":"2026-12-14T15:52:16.000Z","action":"none","taskId":null,"reason":null,"actedAt":null}}
```

读面三件事分开：`state:"not-evaluated"`（这一轮没测量，⛔ 不是 `"reds"`）∧ `reds:1`（上次已知的红**条数**仍可见）∧ `evaluatedAt:"2026-12-14T15:52:16.000Z"`（这份快照是什么时候的）。

### EV3 — AC3 负控：红轮逐字不变

```
{"state":"reds","reasonKind":null,"reason":null,"consecutiveNonClean(前一段)":1,"consecutiveNonClean":2,"redsLen":1}
```

同一载体上，绿轮之后再跑一次**真实红轮**（完整 `points` + `evaluatedFiles`）⇒ 仍写 `state:"reds"`、`reasonKind/reason` 仍为 `null`、连续计数 1 → 2（递增）。测试：`AC3 (negative control) — a RED round is untouched: state stays reds and consecutiveNonClean INCREASES` pass。

### EV4 — AC4：不伪造 clean / 不归零

```
state !== "clean" after green rounds:                         true  (state=not-evaluated)
consecutiveNonClean !== 0 after green rounds:                 true  (1)
reds length unchanged across the 3 green rounds:              true  (1 -> 1)
streak NOT inflated by green rounds:                          true  (1 -> 1)
```

### EV5 — AC5：回归

scoped 门（worktree，`bash scripts/test.sh --for-task gap-develop-red-set-honest-not-evaluated-on-green-round --allow-thin`）：

```
rc=0
ℹ tests 213
ℹ pass 212
ℹ fail 0
ℹ skipped 1
```

单文件（`node --test --test-reporter=tap plugin/test/develop-red-set.test.mjs`）：

```
# tests 34
# pass 34
# fail 0
```

`plugin/test/develop-red-set.test.mjs` 的 34 条里 4 条是本任务新增，均在 scoped 门内实跑（日志行号 410/412/414 = AC1/AC2/AC4 三条）。

**可证伪（变异负控，三个变异各自实测，跑完即还原）**：① 删掉 `applyDevelopRedObservation` 的绿轮分支 ⇒ 3 条红（AC1/AC2/AC4）；② 让绿轮写 `state:"clean"` ⇒ 3 条红；③ 让绿轮把 `consecutiveNonClean` 归 0 并清空 `reds` ⇒ 3 条红。AC3 负控在三个变异下**都不红**（它守的是红轮那一侧），说明两条臂测的是不同的事。

### EV6 — DoD：生产载体读数（`（待外部）`的一半已标明）

生产读数（主检出 `.quay/develop-red-set.json`，**改动落地前**的代码写出，即缺陷现场）：

```json
{"develop":"997d9fa5d7fee544bac6749bc3de1bd517963292","evaluatedAt":"2026-12-14T15:55:15.479Z",
 "state":"clean","reasonKind":null,"reason":null,"reds":[],
 "reading":{"consecutiveNonClean":0,"nonCleanSince":null,"ageMinutes":null,"state":"clean"}}
```

`.quay/fan-in-step-trace.jsonl`（36325 行 / 1298 轮）的读数：

- 走到 `suite-end` 且 `ff`、**没有** `baseline-red` 步的轮：**853**；
- 记过 `baseline-red` 步的轮：**247**；
- 载体自己的 `evaluatedAt`（15:55:15Z）**之后**绿轮落地且无 `baseline-red` 步的轮：**4** ⇒ 载体仍断言 `state:"clean"`，而此后没有任何一轮测量过 develop。

⚠️ **落地后那次真实绿轮的生产复读 `（待外部）`**：机械 fan-in 执行的是**主检出**的代码，本任务的改动在合入 develop 之前不会在生产路径上运行 ⇒ 「改动之后由一次真实绿轮写出的载体」不可能在本轮内取得（⛔ 不以 fixture 冒充）。落地后复跑即得：

```
node --no-warnings --experimental-strip-types plugin/scripts/worker-driver.ts --develop-red-reading --root <workspace>
# 期望：下一轮绿轮之后 state=not-evaluated ∧ reasonKind=no-observation-on-green-round
```

判据（可直接核）：`grep -c '"step":"baseline-red"' .quay/fan-in-step-trace.jsonl` 在该轮区间内为 0，且同轮的 `.quay/develop-red-set.json` 的 `evaluatedAt` 等于该轮 `suite-end` 的时刻。

## ADR-007 dark axis

- L_D import-graph-check: files=687 edges=2083 valueSccs=0 typeSccs=0 reverseEdges=0 gateLayerViolations=0 retiredShimHits=0（`node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --root .`，exit 0 PASS）
- L_G archguard-runner: scopes=6 entitySccCount=0 directoryCycleCount=0（`node --no-warnings --experimental-strip-types plugin/scripts/archguard-runner.ts --root .`，exit 0「PASS — no dependency cycles in any scope」）

## DoD

- 五条 AC 全绿，改动经 `scripts/test.sh` 泳道通过并合入 develop。
- **生产载体读数**：本仓一次真实绿轮后读 `.quay/develop-red-set.json`（贴 JSON），并用 `.quay/fan-in-step-trace.jsonl` 证明该轮**没有** `baseline-red` 步——⛔ 不用 fixture 冒充生产读数。→ 落地前的生产读数与 853/247/4 的 trace 读数见 EV6；落地后那一份 `（待外部）`，附可复跑命令与判据。
- ⛔ 不改红轮观测源；不改 claudecodeui 或任何外部工作区。（改动只在 `plugin/scripts/worker-fan-in.ts` / `plugin/scripts/worker-driver.ts` / `plugin/test/develop-red-set.test.mjs`；红轮观测源 `runBaselineEquivalence` 与本任务无关，逐字未改。）

## Touches

- plugin/scripts/worker-driver.ts
- plugin/scripts/worker-fan-in.ts
- plugin/test/develop-red-set.test.mjs
- tasks/gap-develop-red-set-honest-not-evaluated-on-green-round.md

## Blocker

**2026-12-14T19:29:33.856Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=validated-candidate-stale: fan-in-ff-merge: suite 证书 — suite_head..tip 恰为本任务的单个 flip-done 提交（身份判定：仅 M tasks/gap-develop-red-set-honest-not-evaluated-on-green-round.md）⇒ 判惰性，⛔ 未调分类器
fan-in-ff-merge: inert-base-advance recovery NOT taken — the advance since the verified base touches code the checkers read (plugin/scripts/duration-report.ts plugin/scripts/psi-failure-correlation-check.ts plugin/scripts/psi-window-join.ts plugin/scripts/relaxed-dispatch-ledger.ts plugin/scripts/scan-scope-declarations.json plugin/scripts/touches-relax-tighten.ts plugin/test/gap-routine-semantic-dedup-scan-fmtnum-sentinel-formatter-pair.test.mjs)
fan-in-ff-merge: VALIDATED CANDIDATE REFUSED (stale) — base-advanced: recorded 875290c6be334f25be96eabb025543207fc8ccca observed 64a662406e58e3d7953676e7600ba1c5379e0c20. The pre-landing checks verified 384d1388dd2ea923ba0646a5d4a11cfc03761c3d on base 875290c6be334f25be96eabb025543207fc8ccca; develop is now 64a662406e58e3d7953676e7600ba1c5379e0c20. NOT fast-forwarding: the old verification belongs to another tree and must NOT be reused. REBUILD the candidate from the new tip and re-run the pre-landing gates + suite (a fresh fan-in does exactly this).
candidate 384d1388dd2ea923ba0646a5d4a11cfc03761c3d was verified on base 875290c6be334f25be96eabb025543207fc8ccca; develop advanced before the CAS. The candidate is invalidated: rebuild it from the new tip and re-run the pre-landing gates + suite (the next fan-in does this); the previous verification is NOT reusable.
- run_id：wk-prod-anchor
