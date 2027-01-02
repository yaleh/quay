---
id: gap-goal-merge-gate-baseline-red-delta
title: goal-merge 判绿改为「新增红集为空」：复用 baseline-red delta，既有红枚举放行
status: needs-human
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
## Proposal

**缺陷**：goal-merge 判绿要求 **suite 全绿**；而任务 fan-in 早已有 baseline-red A/B 口径（`baselineRedStreak` + `.quay/develop-red-set.json`，只挡**新增**红）。后果是 structure 性的：**develop 上只要存在一个既有红，任何 branch-mode goal 都永远并不进来** —— 这与「这棵树有没有被这次合并弄坏」不是同一个问题。

**实测基线（2027-01-02）**：今天两次 suite 跑出 `# tests 16343 / # pass 16343 / # fail 0`，仍因一条既有红（`design-evolution-readings.test.mjs` 的 `AC1/AC3`）被判 red；历史上 77 条 `goal-merge-result` 中 red 66、其中 `suite` 61。

**拟改法**：复用任务路径同一套读数，把 goal-merge 的判绿条件从「红集为空」改成「**新增红集为空**」：
- `newReds`（合并引入的）⇒ 拦；
- `preExistingReds`（develop 既有）⇒ 枚举进 result 但放行；
- 两类必须在 result 里**可区分地枚举**（⛔ 不折成一个布尔）。

⛔ 不放松：新增红照旧拦死；本条的放行面只覆盖「与本次合并无关的既有红」。

<!-- dedup-ref -->
相关但不同机制：`gap-develop-baseline-red-classify-deterministic-vs-load`（done，做的是把基线红分成确定性/不稳定）提供的是读数质量，本条是把该读数接进 goal-merge 的判据。判定 **separate**。

## Plan

判据面**只**接任务路径既有的那一套（⛔ 不写第二份解析器/比较器，硬规则 5b）：`readFailedTestFiles`（该重跑哪些文件）→ `parseFailureSignatures`（两棵树各一次）→ `compareFailureSignatures`（同一「等价」定义）→ `resolveRerunCommand` / `ensurePrebuiltDist` / `dispatch-worktree-setup.sh`（基线树怎么跑起来）。

- `plugin/scripts/worker-fan-in.ts`：`readGoalMergeRedInputs`（纯函数三态：合并树日志有没有可重跑的红）+ `classifyGoalMergeRedDelta`（起一棵 detached worktree @ `develop`、只重跑失败文件、比对）+ `goalMergeRedDeltaFromVerdict`（把三态判词折成两个**互斥枚举**）。`runGoalMergeFanIn` 的 suite 红分支接上它：`exempt` ⇒ 继续 ff；`hard-red` / `not-evaluated` ⇒ 红（fail-closed）。
- 证书：红轮**也**写 `.quay/goal-merge-suite-<GOAL>.env`，但写 `suite_exit=1`（旧行为是「什么都不写」，于是重试轮会留着上一轮的 `suite_exit=0`——一张陈旧绿证书与「本轮已获准落地」同形）。放行轮写 `suite_exit=0` + `baseline_red_exempt=true`（与任务路径 `:6009` 的裁定同一条）。
- `packages/quay/src/goal-merge.ts`：`GoalMergeResult` 读回 `newReds` / `preExistingReds` / `redDeltaVerdict`；`null` ≠ `[]`（缺值 = 未查）。

## Acceptance Criteria

- [x] goal-merge 的 result 同时给出 `newReds` 与 `preExistingReds` 两个**枚举**字段（读数：`goal-merge-result` 的 payload 键集，⛔ 不是单个布尔/计数）
  - 读数（AC2 臂的 payload，经 `readGoalMergeResults`）：`newReds=[]`、`preExistingReds=[{file:"plugin/test/design-evolution-readings.test.mjs", text:"AC1/AC3 (real carrier) — repo-relative identity, non-empty provenance"}]`、`redDeltaVerdict="exempt"`。三键见 `packages/quay/src/goal-merge.ts:GoalMergeResult`，写侧见 `plugin/scripts/worker-fan-in.ts:redDeltaPayload`（`red` 与两个 `landed` 出口都带）。`null` 与 `[]` 是**两个不同读数**：suite 全绿 ⇒ `[]`/`[]`（评估过的零）；没有可重跑的红 ⇒ `null`/`null` + `redDeltaVerdict:"not-evaluated"`。
- [x] 用今天 `AC1/AC3` 形状的既有红构造 ⇒ 判绿，且 `preExistingReds` 点名该测试文件（读数：同上 payload）
  - 读数：`plugin/test/worker-fan-in.test.mjs`「AC2 — merged tree red only with a PRE-EXISTING red」——夹具 develop 上有一条 `AC1/AC3` 形状的真红（真 `.mjs` 文件按 node spec reporter 打印 `test at …` + `✖ …` 并 exit 1），goal 分支没碰它。结果：`outcome=landed`、`develop` 真的前进（`git rev-parse develop` 前后不同、`--merges` 首父链上有 `goal/GOAL-901`）、`preExistingReds` 点名 `plugin/test/design-evolution-readings.test.mjs`、证书 `suite_exit=0` + `baseline_red_exempt=true`。
  - **能取假**（负控①）：把 A/B 的入口改成恒不进（`if (!inputs.evaluated)` → `if (true)`）后同一条用例立刻变红，报错逐字复现本任务的症状：`既有红不得再挡住 goal 合并（实测 step=suite reason=✖ AC1/AC3 …）'red' !== 'landed'`。
- [x] 注入一条新增红 ⇒ 判红，且 `newReds` 点名该文件、`preExistingReds` 不把它算进去（读数同上，两字段互斥可核）
  - 读数：「AC3/AC4 — an INJECTED new red」——goal 分支新增 `plugin/test/brand-new-failure.test.mjs`（develop 上没有这个文件）。结果：`outcome=red`、`step=suite`、`newReds=[{file:"plugin/test/brand-new-failure.test.mjs"}]`、`preExistingReds=[{file:"plugin/test/design-evolution-readings.test.mjs"}]`、`redDeltaVerdict="hard-red"`；两字段交集为空（用例显式断言 `preExistingReds.filter(p => newFiles.has(p.file)).length === 0`）。
  - **能取假**（负控②）：把 `hard-red` 折进 `exempt` 后同一条用例变红：`新增红必须拦下（实测 step=null reason=null）'landed' !== 'red'`。
- [x] 新增红仍会阻止 ff（读数：`ff-merge.ts` 拒绝路径被触发一次，develop 未前进）
  - 读数：红轮把**真读数**写进证书（`suite_exit=1`、`suite_head=<合并提交>`、`suite_red_verdict=hard-red`）；同一用例把这份**生产写出来的**证书喂给 `ffMerge(...)`，返回 `code≠0`、`stderr` 点名 `suite_exit=1`，并且 `git rev-parse develop` 前后相等（拒绝后 ref 一动未动）。
  - 旧行为的缺口（本任务顺带修）：红轮**不写** capture ⇒ per-goal 固定路径上留着上一轮的 `suite_exit=0`，ff 闸的证书判据第一项恰好就是 `suite_exit === "0"` ⇒ 一张陈旧证书与「本轮已获准落地」同形（硬规则 3b）。

## Definition of Done

一次真实 goal-merge 在 develop **存在既有红**时落到 develop，且 result 里 `newReds` / `preExistingReds` 都实枚举了内容；另有一次注入的**新增红**被拦下并点名。

**DoD 状态（执行侧如实记录）**：AC2/AC3/AC4 三个臂都是**真执行**（真 git 仓库、真 `git worktree add --detach develop` 基线树、真 `node` 跑真测试文件、真 `--no-ff` 合并 + 真 ff 落地 / 真 ff 闸拒绝），但它们的仓库是夹具，**不是**本工作区的 `develop`。生产面那一条（拿一个真实的 `GOAL-NNN` 在本仓 develop 上试）需要一次真的人发起的 `quay goal merge` + 一轮 worker-driver，⛔ 不在本 worker 可执行范围（worker 不得动 develop）。⇒ 生产读数待下一次真实 goal 并入产生；本条已就绪的前提是：develop 当前那条既有红（`design-evolution-readings.test.mjs` AC1/AC3，在主检出实测 `fail 1`）会让该轮**走 exempt 分支**而不是硬红。

## ADR-007 L_D/L_G 轴

- L_D import-graph-check: valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0 gateLayerViolations=0, files=891 edges=2974, evaluated=true（**2027-01-02 续跑轮：合并 develop 之后**在本任务 worktree 实测：`node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --root <worktree> --json`；同一命令在合并前的树上是 files=940 edges=3080 且 SCC/violation 读数同样全 0 —— 两次数值不同只是因为 develop 侧文件增删，**判定量未动**）。本改动**没有新增任何 import 边**（新函数只用同模块既有符号 + 既有 import），所以这条读数是「结构量未回升」的直接量，⛔ 不是「这轴与本次改动无关」的推断。

## Verification（本轮实测命令与读数）

**2027-01-02 续跑轮（全部在本任务 worktree 根，坐标逐条可复跑）**：

- `git merge --no-edit develop` ⇒ 无冲突；`develop` 为 HEAD 的祖先（可 ff）。
- `npx tsc --noEmit` ⇒ exit 0。
- `registry-bare-filename-scan.ts --check` ⇒ `PASS: … none in dead set (after=15)`，exit 0。
- `anti-drift-touches-check --task … --merge-target develop` ⇒ `ANTI-DRIFT OK — 3 actual file(s), all within declared Touches`，exit 0（任务体更新后又跑了一次，读数相同）。
- 首跑 `scripts/test.sh --for-task … --allow-thin` ⇒ **exit 3 `PREBUILT_DIST_STALE`**（⛔ 不是测试红：合并带进来的 `packages/quay/src/report/run-store/run-repair-links.ts` 比 dist 新）。按脚本自报的命令重建（`build-dist.mjs` ×2 + `sync-vendor.sh --sync-dist`；dist 已 gitignore ⇒ 工作树仍干净）后重跑。
- 重跑 `bash scripts/test.sh --for-task gap-goal-merge-gate-baseline-red-delta --allow-thin` ⇒ `ℹ tests 104 / pass 104 / fail 0`，**exit 0**。
- **最终树上的第三次同门**（任务体更新 + 再合并 develop 之后）⇒ 再次 `ℹ tests 104 / pass 104 / fail 0`，**exit 0**；三条 AC 用例在这一轮里逐条实绿：`✔ AC1 (负控) — … verdict not-evaluated, both fields null`、`✔ AC2 — merged tree red only with a PRE-EXISTING red ⇒ LANDS`、`✔ AC3/AC4 — an INJECTED new red …`。**这与 DoD 的关系**：这是**本任务自身代码**的 scoped 门，⛔ 不是 DoD 那条「真实 goal-merge 落到 develop」的生产读数（后者仍未取）。
- 更新后的任务文件过形状门（`--strict-subset` 单文件）：`task-contract-check` ⇒ `no violations`；`malformed-task-check` ⇒ exit 0；`touches-one-entry-one-path-check` ⇒ `0 multi-path bullet(s)`，均 exit 0。
- `worker-driver.ts --write-scoped-gate-cache --task … --develop-sha fa09dbc97b…` ⇒ `{"event":"scoped-gate-cache-written","developSha":"fa09dbc97b8288604c0544dbc13f6dd8daded935"}`，exit 0。**缓存键的已知短命性（如实记录）**：本文件这次写回本身又会让 develop 前进一个 docs-only 提交，所以 fan-in 读到的 develop sha 很可能与缓存键差一格 ⇒ 缓存**不命中 ⇒ 重跑 scoped 门**（`worker-fan-in.ts:5360` 的 `scopedCacheHit` 为假即走 run 分支）。这是安全方向：⛔ 不会把「没跑」读成绿。

**实现轮（前序）读数（保留）**：

- `node --experimental-strip-types --test plugin/test/worker-fan-in.test.mjs packages/quay/test/goal-merge.test.mjs` ⇒ 31 + 14 全绿。
- `plugin/test/worker-driver.test.mjs` 的 11 条既有 `goal-merge e2e` 全绿（含「suite 红的最后一条 step-end 仍是 suite」——A/B 没跑时**不写**轨迹条目，这条既有判据逐字保持）。

## Touches

- plugin/scripts/worker-fan-in.ts
- packages/quay/src/goal-merge.ts
- plugin/test/worker-fan-in.test.mjs
- tasks/gap-goal-merge-gate-baseline-red-delta.md

## Blocker

**2027-01-02T10:49:44.296Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: suite NOT run (refused) — [full-suite-runner] SUITE-NOT-RUN branch=single-flight-refusal ts=2027-01-02T10:48:50.968Z reason="another runner is already in flight (state=running, pid=9478); re-run after it finishes" — no test was executed by this round
- run_id：wk-prod-anchor
- session_id：e9fe3671-3b22-41f3-b211-43bc97284dc0

## Needs-Human

**执行 2027-01-02T10:49:44.661Z — 停派终止（失败无法归因，⛔ 不再重派）**

- 阻碍原因：exited-not-landed：本轮失败已被独立证据确认为**基建事件**（subtype=refused），同一代内的基建重试预算已用尽（第二次已确认基建失败）⇒ 停止重派，⛔ 不再拿新会话撞同一堵墙。⛔ 未计入实现重试预算；人的 resolve（needs-human→ready）会开启新一代并恢复整份额度：infra budget: generation=genesis (this task has no needs-human→ready resolve event on the carrier); included=2 attempt(s); verdicts: infra-refused-exempt=2; confirmed-infra=2/1 [refused=2]; excluded-pre-reset=0; duplicate-records=0; remaining=0 — a second confirmed infrastructure failure inside the same generation parks this task instead of spending another worker session; the ordinary implementation retry budget was NOT consumed (confirmed infra failures never do), and a human resolve (needs-human→ready, kind=resolve) starts a new generation with a full budget
- 失败步/判词：step=suite: suite NOT run (refused) — [full-suite-runner] SUITE-NOT-RUN branch=single-flight-refusal ts=2027-01-02T10:48:50.968Z reason="another runner is already in flight (state=running, pid=9478); re-run after it finishes" — no test was executed by this round
- run_id：wk-prod-anchor
- session_id：e9fe3671-3b22-41f3-b211-43bc97284dc0
- suite 日志：/data/home/yale/work/quay/.quay/fan-in-suite-gap-goal-merge-gate-baseline-red-delta~wk-prod-anchor~1798885493065-33309b.log
- fan-in 日志：/data/home/yale/work/quay/.quay/fan-in-gap-goal-merge-gate-baseline-red-delta-wk-prod-anchor.log
