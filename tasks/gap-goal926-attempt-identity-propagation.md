---
id: gap-goal926-attempt-identity-propagation
title: GOAL-926 AC-1034｜把每次执行的 attempt identity（attemptId + Claim admissionToken
  + generation）从 admission 贯穿 dispatch 记录 / worker result / fan-in，且不让 Driver
  runId 顶替它
status: ready
labels:
  - gap
  - test
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-926
  actorKind: mcp
goal_ac: AC-1034
---
**type:** proposal

## Proposal

AC-1034 的载体 `plugin/test/worker-claim-identity.test.mjs` 今天绿的是**基础契约**，不是 AC-1034 的 expect。`gap-goal926-carrier-batch-base-three`（done）自己在该载体头注释里写明：

> ⛔ Green here does NOT certify that the Worker Driver propagates the identity. … the base a dispatch/worker-result/fan-in propagation must extend.

AC-1034 的 expect 要求的正是被明写留出来的那一步：「unique per-execution attemptId plus Claim owner token and generation … **propagated from admission through dispatch records, worker result, and fan-in** without confusing Driver runId with task attempt identity」。

**立案当轮三处读数**（仓库根 `/data/home/yale/work/quay`，实测，非读注释推测）：

1. Worker Driver 零消费：`grep -cE 'admissionToken|claimGeneration|claimOwner' plugin/scripts/worker-driver.ts` = **0**（同谓词对 `plugin/scripts/claim-task.ts` 命中 > 0 ⇒ 谓词非恒零，零是真读数）。
2. **dispatch 记录载体没有 identity**：`DispatchRecord`（`plugin/scripts/driver-shared.ts:346` 起；契约正本 `docs/references/worker-dispatch-carrier.md`）字段 = `schema/taskId/runId/workerPid/selectorReason/startedAtMs/timeoutDeadlineMs/cmdlineFingerprint`——`attemptId` / owner token / generation 一个都没有。
3. **worker result 与 fan-in 只有 runId**：`computeOutcome`（`plugin/scripts/worker-driver.ts:1014`）落 `run_id`；`appendFanInStepTrace`（`plugin/scripts/worker-fan-in.ts:765`）的记录 = `event/step/task/runId/ts/epoch`。⇒ 三处**只能按 runId 关联**，而 runId 是驱动过程身份、不是执行身份：GOAL-925 审计已实测「33 次尝试共享 1 个 `run_id`；4 对 task+runId 各含 2 次尝试」（`tasks/gap-goal925-worker-and-fanin-attempt-join-audit.md` Verification 段），该任务因此把「逐尝试 join」记为 `NOT-EVALUATED`。⇒ 今日「这条 fan-in 记录是哪一次执行产生的」**结构上不可回答**。

**要做的**：让 `(attemptId, admissionToken, generation)` 在**同一次执行**的链路上逐点落盘、且可 join —— admission 处铸唯一 attemptId、与 ledger 里的 (token, generation) 绑成一条 identity → 写进 dispatch 记录 → 同一 identity 进 worker result → 同一 identity 进 fan-in trace 的**每一条**记录；`run_id` 保留为**另一个**字段，⛔ 任何一处都不得拿它顶替 attemptId。

**边界（⛔ 不做，各属别的 AC 的 lane，已有开放任务承接）**：

- ⛔ spawn 前的 admission 闸 / Touches 强制 / off·shadow·enforce 策略 ⇒ `tasks/gap-goal926-worker-driver-spawn-claim-admission.md`（todo，`goal_ac: AC-1035`）。
- ⛔ generation-fenced landing（stale generation 不得改 status / 发布 / 落地）⇒ `tasks/gap-ac1036-fan-in-landing-claim-generation-fence.md`（ready，`goal_ac: AC-1036`）。
- ⛔ 不改 canonical claim ledger 的 wire format（`refs/heads/quay/claim-ledger` 的 `ledger.json` 形状）；attemptId 是**本地执行身份**，与 ledger 的 (token, generation) join，不进 ledger。
- ⛔ 不对任何真实共享/生产 remote 做 Claim / release / reclaim / push（GOAL-926 `## 独立验证与边界`）；所有 ledger 与 bare remote fixture 都建在 `mkdtemp` 里。

**去重（按机制，不按症状）**：`grep -lE '^goal_ac:[[:space:]]*AC-1034$' tasks/*.md` = **0** ⇒ 没有任何任务（任何状态）承接本 AC。`node --experimental-strip-types plugin/scripts/task-granularity-advice.ts --touches … --json` 的 `peers` 恰是上面两个**不同 AC** 的任务（AC-1035 / AC-1036），`mentions` 只有它俩。三者的接受面互不相同（identity 传播 vs spawn 闸 vs landing fence），本任务**不合并**进它们：合并会让 AC-1034 的缺口由一条 `goal_ac: AC-1035` 的任务承接，判官的逐 AC 关联读数就失真。`gap-claim-owner-generation-fencing`（done）只做到「release 带 owner-generation 围栏」——本任务不重复它，只消费它已经持久化的 (token, generation)。

## Plan

1. **identity 的产生点唯一**（`plugin/scripts/claim-task.ts`，⛔ 不新建平行模块）：加 `mintAttemptId({task, at})`（每次调用必唯一；`randomBytes` 已在该文件 import，复用）+ `attemptIdentityOf(entry)` + `ATTEMPT_IDENTITY_FIELDS`（字段名的唯一清单，写入侧与读回侧都从这里取，⛔ 三处手抄字段名）。identity = `{attemptId, admissionToken, generation, source}`；`source` 是**三态**（`ledger` / `ledger-not-read` / `ledger-no-entry`），⛔ 不用 `null`/`""` 顶替两种不同成因（硬规则 3b/6）。
2. **admission 处的持久化**：`driver-shared.ts` 的 `DispatchRecord` **写入侧**（`DispatchRecordInput`）要求 `attemptId` / `admissionToken` / `generation` / `claimIdentitySource`（写入点不许忘字段）；**读取侧**把新字段设成 optional，并在 `readDispatchStoreClassified` 的条目里如实报「缺键」（legacy 记录存在；契约 §2 明写 ⛔ 不得用字段形状判版本 ⇒ 这组字段**不 bump** `WORKER_DISPATCH_RECORD_SCHEMA`）。`worker-driver.ts` 在 `runOneWorker` 的 spawn 边界一次性铸 attemptId 并走 `upsertDispatchRecord`（唯一写入口）。
3. **只读取 admission 读数**：在 spawn 边界**只读**读一次 claim ledger 里该 task 的条目（复用 `claim-task.ts` 既有 decode/decodeLedger 与既有 remote 读取路径；缺 remote / 无条目 / 解析失败 ⇒ `source` 取对应两态、token/generation 落 `null`）；⛔ 不判可派/不可派、⛔ 不 CAS、⛔ 不写 ledger —— 落闸属 AC-1035 的 lane。
4. **worker result 的传播**：`computeOutcome` 与同族构造器（`computeHaltedOutcome` / `computeAdoptedOutcome` / `computeOrphanFinalizedOutcome` / `computeOrphanAlreadyLandedOutcome` / `computeResumedAfterExitOutcome`）落 `attempt_id` / `admission_token` / `claim_generation` / `claim_identity_source`；`run_id` 原样保留为**另一个**字段。**adopt / finalize 路径从 dispatch store 读回**（⛔ 不靠内存补）——这条把「persisted」与「passed along」分开。
5. **fan-in 的传播**：`MechanicalFanInOptions` 加 `attempt?: AttemptIdentity`；`runMechanicalFanIn` 在入口把该组字段装进本轮的 trace 上下文（`try/finally` 复位），`appendFanInStepTrace` 对**每一条**记录（含 `ac-precheck` / `suite-start` / `suite-end` / `suite-skip` 这类单发决策事件）带 `attempt_id`；`worker-driver.ts` 起机械 fan-in 时把本次尝试的 identity 传进去。⛔ 只在 begin/end 配对记录上带。
6. **载体扩展（criterion 本体）**：`plugin/test/worker-claim-identity.test.mjs` 保留既有 4 条 base 臂**逐字不动**，新增传播臂，用**真实生产路径**取数：
   - `plugin/test/helpers/worker-driver-harness.mjs` 的 `makeGitRoot` + `runDriver`（`--worker-cmd-exact` 给假 worker）在 `mkdtemp` 里跑**真实 `worker-driver.ts` 进程**，随后**读盘**上的 `.quay/worker-dispatch.json` 与 `.quay/worker-outcome.jsonl`，断言两条记录的 `attempt_id` 相等、且都与各自 `run_id` 不等；
   - `plugin/test/helpers/worker-driver-fan-in-harness.mjs` 的 `makeMechRepo` / `mechOpts(m, runId, overrides)` / `runMechanicalFanIn` 真跑一次机械 fan-in，断言该 runId 下**带 `attempt_id` 的条数 == 该 runId 的总条数**（覆盖率**计数**断言，⛔ 抽样 `some()`）；
   - admission 侧在 `mkdtemp` 里建临时 bare remote，真跑一次 `claim-task.ts --admit`，把它的 (token, generation) 喂进上面这条链路，断言落进两个载体的值与 ledger 条目**逐字相同**；
   - 载体自身要有**非空**断言（records > 0、同 run trace 条数 > 0）——否则「全部带 attempt_id」在零记录上恒真（硬规则 4）。
7. **inventory 与文档同步**：identity 字段沿用 Claim 词汇（`admissionToken` / `generation`），因此 `plugin/test/claim-fenced-landing.test.mjs` 的 `AC-1036/d` inventory 臂（扫 `admissionToken|identityMatches` 于 driver / fan-in）**会按设计变红**：同轮把它改成两条读数——「identity 已被 driver/fan-in **携带**（真）」与「landing 仍**不以** generation 为 fence（仍 absent）」——⛔ 不删臂、⛔ 不放宽成恒真、保留正向控制。`docs/references/worker-dispatch-carrier.md` 同步：新增字段一节 + 修正 §5「不要在本载体上加字段」的适用范围（该句对象是 **phase**；identity 字段另立条目并写为什么不构成 phase）。
8. **负臂（能取假，不是恒红）**：三条独立注入，各自 exit 1 + 首句：① 把记录里的 `attempt_id` 换回 `run_id` ⇒ join 臂红；② 抹掉某一条 fan-in 记录的 `attempt_id` ⇒ 覆盖率臂红（差 1 条就红，证明不是抽样）；③ 同一 task 连跑两次 ⇒ 两个 `attempt_id` 不等，且旧 id 不得验证通过新记录。

## AC

- [ ] AC1｜identity 产生点唯一且可证唯一：`mintAttemptId` 只在 `plugin/scripts/claim-task.ts` 定义——`grep -rn 'mintAttemptId' plugin/scripts/ --include=*.ts` 的全部命中贴出（定义 1 处、driver 调用 1 处、⛔ 无第二处内联铸 id）；同一 task 连续两次取值不等（贴两次实际取值）。
- [ ] AC2｜三载体逐点落盘且可 join（真跑，非回显）：`node --test plugin/test/worker-claim-identity.test.mjs` exit 0，逐条贴新臂读数 —— ① 真实 driver 进程跑一次后，`.quay/worker-dispatch.json` 与 `.quay/worker-outcome.jsonl` 里同 task 两条记录 `attempt_id` 相等、都与各自 `run_id` 不等（贴两条记录原文与两个 id）；② 该 task 的 fan-in step-trace 里带 `attempt_id` 的条数 == 该 runId 的总条数（贴两个计数，且 `ac-precheck` / `suite-start` / `suite-end` 三条单发事件各出现 1 条）；③ `admission_token` / `claim_generation` 与临时 ledger 条目逐字相同（贴三元组与 ledger 行）。
- [ ] AC3｜负臂能取假（三条）：`QUAY_CLAIM_ATTEMPT_JOIN_NEGATIVE_ARM=runid-substitutes-id` / `=drop-one-fan-in-id` / `=reuse-previous-id` 三取值各使对应臂 exit 1（贴三条 exit code + stderr 首句）；默认（无该 env）exit 0。⛔ 不复用既有 `QUAY_CLAIM_IDENTITY_NEGATIVE_ARM`（那是 base 载体的负臂，语义不同）。
- [ ] AC4｜持久化 ≠ 内存传递：adopt/finalize 路径终态 outcome 记录里的 `attempt_id` 等于**从盘上 dispatch 记录读回**的值（贴三步：①盘上记录原文的 `attemptId`；②新进程/新构造读回后 outcome 的 `attempt_id`；③两者相等）；`claim_identity_source` 至少贴两种不同取值（`ledger` 与 `ledger-not-read` 或 `ledger-no-entry`），⛔ 不是 `null`/`""`/`"unknown"` 混用。
- [ ] AC5｜既有读取面不被打破（additive 的代价要有读数）：`node --test plugin/test/duration-report.test.mjs` 与 `node --test plugin/test/worker-driver.test.mjs` 各自 exit 0（贴退出码与 `tests/pass/fail` 三数）；legacy 记录（无新字段）仍被读成「缺键」而非解析失败（贴一条 legacy 形状 fixture 的读取结果，含 `schema: null`）。
- [ ] AC6｜inventory 臂随事实同步且未被放宽：`node --test plugin/test/claim-fenced-landing.test.mjs` exit 0，该臂现在有两条读数（identity 已携带 = 真 / landing fence = 仍 absent，贴两条断言原文）；另贴**改动前**它按预期变红的读数（exit 1 + 首句），证明它不是恒真。
- [ ] AC7｜未越界：`git diff --name-only develop...HEAD` 逐项 ⊆ 本任务 Touches（贴列表）；`git diff develop...HEAD -- plugin/test/worker-claim-admission.test.mjs` 为空（⛔ 未改 spawn 前 admission 决策）；未动 `fan-in-ff-protocol-check.ts` / `integration-batch-merge.ts` 的 fence 判定（贴空 diff）；`plugin/scripts/claim-task.ts` 的 diff 不触及 `CLAIM_LEDGER_REF` / `encodeLedger` / `decodeLedger`（贴 diff 片段）；`node --experimental-strip-types plugin/scripts/anti-drift-touches-check.ts --merge-target develop` 贴 OK 行。

## DoD

真实落地 = 在**任务 worktree 里**跑 `node --test plugin/test/worker-claim-identity.test.mjs` exit 0，且它的传播臂是从**真实 driver 进程 / 真实机械 fan-in 进程写出的盘上载体**读出来的（不是把字段回显一遍）；同一 attempt 的 identity 在 dispatch / worker result / fan-in 三个载体上**逐字一致**，而 `run_id` 在任一处都不被当作 attemptId；三条负臂各自能打红。⛔「字段加上了」「测试绿了」不是落地（DIR-026 Reading A）；⛔ 只改写入点不改读回侧（或反之）不算贯通。

- **ADR-007 暗轴**：本任务**新增一条依赖边**（`worker-driver.ts → claim-task.ts`）并改两个载体的记录形状 ⇒ 这不是「暗轴无位移」的场合，⛔ 不得用 `该轴仍暗,理由:` 免责。必须给直接读数：`node --experimental-strip-types plugin/scripts/import-graph-check.ts --root <worktree>` 的 `valueSccs` / `typeSccs` / `reverseEdges` / `violations` 四数（贴原文），并用 archguard 对 `L_D` 给一条读数；若出现 cycle 或 reverse edge，先修再落。
- **遗留（不冒充完成）**：本任务只做 AC-1034 的 identity 铸造与三载体传播；AC-1035（spawn 前 admission 闸）、AC-1036（fan-in generation fence）、AC-1037/1038（续租 / 结算恢复）、AC-1039..1041（shadow 对照 / 多 checkout 验证）各自仍是独立判据，本任务不因「传了 identity」而完成它们。
- **与 peer 任务的相遇规则**：AC-1035 / AC-1036 的两条任务共用部分 Touches，调度按 Touches 串行；若它们先落，本任务必须在它们**已落的事实上增量**（尤其 `plugin/test/claim-fenced-landing.test.mjs` 的 inventory 臂：读现状再扩展，⛔ 不得回退别人的读数——硬规则 5b）。

## Touches

- tasks/gap-goal926-attempt-identity-propagation.md
- plugin/scripts/claim-task.ts
- plugin/scripts/driver-shared.ts
- plugin/scripts/worker-driver.ts
- plugin/scripts/worker-fan-in.ts
- plugin/test/worker-claim-identity.test.mjs
- plugin/test/claim-fenced-landing.test.mjs
- docs/references/worker-dispatch-carrier.md
- plugin/test/worker-driver.test.mjs (仅当既有断言 pin 住 dispatch 记录形状而需同步时)

## Blocker

**2026-12-21T21:03:21.102Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=catch-up-develop: Auto-merging tasks/gap-goal926-worker-driver-spawn-claim-admission.md
CONFLICT (content): Merge conflict in tasks/gap-goal926-worker-driver-spawn-claim-admission.md
Automatic merge failed; fix conflicts and then commit the result.
- run_id：wk-prod-anchor
