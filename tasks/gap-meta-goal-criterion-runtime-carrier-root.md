---
id: gap-meta-goal-criterion-runtime-carrier-root
title: Author AC-1061's missing artifact (goal-criterion-runtime-carrier-root
  test) and bind a goal criterion's `.quay/` carrier read to the root that
  produced it
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1061
---
## Finding
AC-1047's judge reports AC-1061 (draft, GOAL-926) naming plugin/test/goal-criterion-runtime-carrier-root.test.mjs, an artifact absent from every judged root with no todo/ready carrier, so a goal criterion that judges a `.quay/` runtime carrier can be green on a copy produced for a different evaluation root.

本轮读数（divergences[2].reason）= `"acceptance failed (exit 1) — UNMET: 1 of 12 artifact-naming draft AC(s) name a file absent from every judged root (/data/home/yale/work/quay | /data/home/yale/work/quay-worktrees/goal-GOAL-926 plus the draft goal own refs/heads/goal/<goal>) with no todo/ready task carrying goal_ac: AC-1061 (GOAL-926) -> plugin/test/goal-criterion-runtime-carrier-root.test.mjs"`，采于 2026-12-24T20:41:17Z，由 meta-driver 机械采集。
涉及机制关键词：`goal-criterion-runtime-carrier-root`（立案前已搜既有任务，无人认领）。

## 实现与读数（本轮）

**实现（3 个源码文件 + 1 个新测试，均在任务 worktree，实现提交 `032952530`）**
- `packages/quay/src/core/goal-store-criterion-address.ts` —— 新增 `runtimeCarrierRefs` / `planRuntimeCarrierBinding` / `applyRuntimeCarrierBinding`（"WHICH TREE" 这条既有派生家族的下一层）：判据命令里点名的每个 `.quay/…` 运行载体，在判据 spawn **之前**把**生产者 root**（canonical 检出）的那一份放进求值 root；求值 root 自己声明由它产出的载体（载体 `root:` == 该 root 的 realpath）**永不覆盖**；生产者 root 没有可绑定的副本 ⇒ `verdict:"not-evaluated"`（⛔ 不读本地副本、⛔ 不写）。绑定只在真发生时留一行审计（`<求值root>/.quay/runtime-carrier-bindings.jsonl`）。
- `packages/quay/src/core/goal-store-checks.ts`（I5 `check --achieved-failing`）与 `packages/quay/src/core/goal-store.ts`（`goal gate` 动词）**两处判据执行点接入同一条派生**（⛔ 未新建并行机制）；`goal gate` 的 ledger 事件在真发生绑定时带 `payload.runtimeCarrierBound`。
- `plugin/test/goal-criterion-runtime-carrier-root.test.mjs`（新）—— 6 臂：refs / bind / own-carrier / refuse / I5 生产消费者三读数（pass → fail → not-evaluated）/ `goal gate` 动词的 ledger 记录。

**任务 AC 逐字实跑（worktree `quay-worktrees/gap-meta-goal-criterion-runtime-carrier-root`，2026-12-24T21:17:40Z）**：`/tmp/gcrcr.tap` 的 `^# Subtest:` 计数 = **6**（`# tests 6 / # pass 6 / # fail 0`）；命令链末端的 `goal gate AC-1047 --json --root /data/home/yale/work/quay` ⇒ `verdict:"pass"`、`reason:"acceptance passed (exit 0)"`、`evaluationRoot:/data/home/yale/work/quay-worktrees/goal-GOAL-926`、`timestamp 2026-12-24T21:17:40.332Z`；整条 AC 命令 **exit 0**。
⚠️ 如实归因：AC-1047 本次 exit 0 走的是它自己的 **carried 臂**（本任务 `status: ready` ∧ `goal_ac: AC-1061` ⇒ 在飞产物已有主；该字段由 `124b96b33`（同 GOAL 的 `gap-ac1061-owner-declares-wrong-goal-ac`）从 AC-1047 纠正为 AC-1061），**不是** presence 臂。presence 臂（产物落在判据的判读根上）在本分支合入 `goal/GOAL-926` 之前**结构上不可能**成立（AC-1047 判读根 = canonical 检出 + 判据 worktree + `refs/heads/goal/<goal>`），本条在此前必然红（硬规则 4c）。

**presence 臂的合入后读数（hermetic 克隆，⛔ 未动生产仓库与 `goal/GOAL-926`）**：`git clone --shared` 到 `/tmp/gcrcr-replica` → 把 `origin/task/gap-meta-goal-criterion-runtime-carrier-root` merge 进克隆的 `refs/heads/goal/GOAL-926`（tip `37eba8a38`，`git rev-parse --verify --quiet refs/heads/goal/GOAL-926:plugin/test/goal-criterion-runtime-carrier-root.test.mjs` = `e207ac223a…`）→ 从 store 抽出的 AC-1047 criterion 逐字执行 ⇒ **exit 0**，judged set 中 AC-1061 = `{"artifactRoots":{"plugin/test/goal-criterion-runtime-carrier-root.test.mjs":"/tmp/gcrcr-replica"},"missing":[],"unevaluable":[]}`；再把克隆里本任务 `status: ready→done` 复跑 ⇒ 仍 **exit 0**、`carried:false`、`missing:[]` ⇒ 翻转 done 之后判据靠 presence 臂而不是 carried 臂。

**判据能取假（DoD#1）**：把 `applyRuntimeCarrierBinding` 临时改成「什么都不拷」的负控 ⇒ 同一测试 **3 臂转红**（bind / I5 / gate；`# pass 3 / # fail 3`），恢复后 6/6 全绿 ⇒ 绿不是恒绿。

**缺陷本体的真实一对 root（纯读，未写任何 root）**：对 AC-1060 的 criterion，`evaluationRoot=/data/home/yale/work/quay-worktrees/goal-GOAL-926`、`producingRoot=/data/home/yale/work/quay` ⇒ `state:"bind"`（canonical `at=2026-12-24T21:15:11.930Z` vs goal worktree `at=2026-12-24T21:09:37.547Z`）—— 正是「判据在它没产出的副本上求值」的那一对；绑定后判据读到的是生产者 root 的那一份。

## Acceptance Criteria
- [x] `node --test --test-reporter=tap plugin/test/goal-criterion-runtime-carrier-root.test.mjs > /tmp/gcrcr.tap && [ "$(grep -c '^# Subtest:' /tmp/gcrcr.tap)" -ge 2 ] && node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1047 --json --root /data/home/yale/work/quay` ⇒ The named test exists and runs at least two discriminating arms (a carrier produced for a foreign root is not green; one produced for the criterion's own root is), and AC-1047's own judge exits 0 because the draft AC no longer names an unowned, absent artifact.
  - 读数（2026-12-24T21:17:40Z）：subtest 计数 **6**、`# pass 6 / # fail 0`、`goal gate AC-1047` ⇒ `verdict:"pass"`（exit 0）；foreign/own 两臂见上节 bind / own-carrier 读数，取假见负控。

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）—— 逐字实跑 exit 0（读数见上节），负控 3 臂转红后恢复 6/6。
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制 —— 修的是既有 criterion-address 家族（`goal-store-criterion-address.ts`）与既有两个判据执行点（`goal gate` / I5），未新建并行探测器或第五态。
- 该轴仍暗,理由:本任务只在既有判据执行面新增一条派生 + 两处接入 + 一个测试，不新增跨包依赖边、不改分层、不触碰生产 remote，L_D/L_G 无位移可测。

## Touches
- `packages/quay/src/core/goal-store-criterion-address.ts`
- `packages/quay/src/core/goal-store-checks.ts`
- `packages/quay/src/core/goal-store.ts`
- `plugin/test/goal-criterion-runtime-carrier-root.test.mjs (new)`
- `docs/carrier-registry.json`（登记本任务新增的载体 `runtime-carrier-bindings.jsonl`——`plugin/test/carrier-registry-completeness.test.mjs` 的 (1) 完备性闸）
- `tasks/gap-meta-goal-criterion-runtime-carrier-root.md`

## Blocker

**2026-12-24T22:48:28.506Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=catch-up-develop: Auto-merging plugin/scripts/needs-human-parking-recheck.ts
CONFLICT (content): Merge conflict in plugin/scripts/needs-human-parking-recheck.ts
Auto-merging plugin/scripts/task-file-bypass-check.ts
CONFLICT (content): Merge conflict in plugin/scripts/task-file-bypass-check.ts
Auto-merging plugin/test/needs-human-parking-recheck.test.mjs
CONFLICT (content): Merge conflict in plugin/test/needs-human-parking-recheck.test.mjs
Auto-merging tasks/gap-ac1058-criterion-key-mismatch-and-ac-supersede-mirror-unwritten.md
Automatic merge failed; fix conflicts and then commit the result.
- run_id：wk-prod-anchor
- session_id：13d873e6-8a80-4a7f-9e8f-bab1ba52282d
