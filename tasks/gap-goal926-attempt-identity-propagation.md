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

- [x] AC1｜identity 产生点唯一且可证唯一：`mintAttemptId` 只在 `plugin/scripts/claim-task.ts` 定义——`grep -rn 'mintAttemptId' plugin/scripts/ --include=*.ts` 的全部命中贴出（定义 1 处、driver 调用 1 处、⛔ 无第二处内联铸 id）；同一 task 连续两次取值不等（贴两次实际取值）。
- [x] AC2｜三载体逐点落盘且可 join（真跑，非回显）：`node --test plugin/test/worker-claim-identity.test.mjs` exit 0，逐条贴新臂读数 —— ① 真实 driver 进程跑一次后，`.quay/worker-dispatch.json` 与 `.quay/worker-outcome.jsonl` 里同 task 两条记录 `attempt_id` 相等、都与各自 `run_id` 不等（贴两条记录原文与两个 id）；② 该 task 的 fan-in step-trace 里带 `attempt_id` 的条数 == 该 runId 的总条数（贴两个计数，且 `ac-precheck` / `suite-start` / `suite-end` 三条单发事件各出现 1 条）；③ `admission_token` / `claim_generation` 与临时 ledger 条目逐字相同（贴三元组与 ledger 行）。
- [x] AC3｜负臂能取假（三条）：`QUAY_CLAIM_ATTEMPT_JOIN_NEGATIVE_ARM=runid-substitutes-id` / `=drop-one-fan-in-id` / `=reuse-previous-id` 三取值各使对应臂 exit 1（贴三条 exit code + stderr 首句）；默认（无该 env）exit 0。⛔ 不复用既有 `QUAY_CLAIM_IDENTITY_NEGATIVE_ARM`（那是 base 载体的负臂，语义不同）。
- [x] AC4｜持久化 ≠ 内存传递：adopt/finalize 路径终态 outcome 记录里的 `attempt_id` 等于**从盘上 dispatch 记录读回**的值（贴三步：①盘上记录原文的 `attemptId`；②新进程/新构造读回后 outcome 的 `attempt_id`；③两者相等）；`claim_identity_source` 至少贴两种不同取值（`ledger` 与 `ledger-not-read` 或 `ledger-no-entry`），⛔ 不是 `null`/`""`/`"unknown"` 混用。
- [x] AC5｜既有读取面不被打破（additive 的代价要有读数）：`node --test plugin/test/duration-report.test.mjs` 与 `node --test plugin/test/worker-driver.test.mjs` 各自 exit 0（贴退出码与 `tests/pass/fail` 三数）；legacy 记录（无新字段）仍被读成「缺键」而非解析失败（贴一条 legacy 形状 fixture 的读取结果，含 `schema: null`）。
- [x] AC6｜inventory 臂随事实同步且未被放宽：`node --test plugin/test/claim-fenced-landing.test.mjs` exit 0，该臂现在有两条读数（identity 已携带 = 真 / landing fence = 仍 absent，贴两条断言原文）；另贴**改动前**它按预期变红的读数（exit 1 + 首句），证明它不是恒真。
- [x] AC7｜未越界：`git diff --name-only develop...HEAD` 逐项 ⊆ 本任务 Touches（贴列表）；`git diff develop...HEAD -- plugin/test/worker-claim-admission.test.mjs` 为空（⛔ 未改 spawn 前 admission 决策）；未动 `fan-in-ff-protocol-check.ts` / `integration-batch-merge.ts` 的 fence 判定（贴空 diff）；`plugin/scripts/claim-task.ts` 的 diff 不触及 `CLAIM_LEDGER_REF` / `encodeLedger` / `decodeLedger`（贴 diff 片段）；`node --experimental-strip-types plugin/scripts/anti-drift-touches-check.ts --merge-target develop` 贴 OK 行。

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
- tasks/gap-goal926-worker-driver-spawn-claim-admission.md (仅限：合并 `goal/GOAL-926` 时该文件带进一段过期的 `## Blocker`，本轮把它回退到已落地的真值；⛔ 不改该任务的状态/AC)

## Verification

一切读数在任务 worktree（`/home/yale/work/quay-worktrees/gap-goal926-attempt-identity-propagation`）里实测，值是**盘上载体**读出来的（不是把字段回显一遍）。

**本轮（2026-12-22 续做）**：上一轮 exited-not-landed 于 `step=catch-up-develop` 的 task 文件合并冲突。本轮先解冲突（sibling 任务文件按 per-hunk union；本任务文件保留 develop 的 `## Blocker` 与分支的 AC 勾选/Verification），再合入**合并目标** `goal/GOAL-926`（其上有兄弟任务 AC-1036 的落地），在合并后的树上**逐条重测** AC1–AC7；AC6 的旧 inventory 读数随 AC-1036 落地更新（见 AC6 一节），另补 `AC-1034/d` 臂让 inventory 重新可读。

**AC1 —— identity 产生点唯一（按位置判定：定义行锚定在行首，注释/import 里的提及不算命中）**

```
$ grep -rn 'mintAttemptId' plugin/scripts/ --include=*.ts
plugin/scripts/claim-task.ts:533:export function mintAttemptId(now: number = Date.now()): string {   ← 唯一【定义】
plugin/scripts/worker-driver.ts:5540:  const attemptId = mintAttemptId();                          ← 唯一【mint 调用】（mintAttemptIdentity 内）
（其余命中是 import 行与注释，按位置不计；⛔ 无第二处内联铸 id）
$ node -e '两次连续 mintAttemptId()'  →  两次取值不等（att-mxxst71l-36760592b2e21b997a ≠ att-mxxst7ga-9414a4c6f61a65d578）
```
spawn 边界只调 `mintAttemptIdentity(rootDir, taskId)` **一次**（worker-driver.ts:6954，位于 `new Promise` 执行器内）；`worker-claim-identity.test.mjs` 的 `AC-1034/1` 臂钉成「1 处定义 + 1 处 mint 调用 + 1 处边界调用」。

**AC2 —— 三载体逐点落盘且可 join（真跑；本轮在合入 `goal/GOAL-926` 之后重测）**

`node --test plugin/test/worker-claim-identity.test.mjs` → **exit 0**，11 tests / 11 pass / 0 fail（merge 后重跑仍 11/11）。其中：

① 真实 driver 进程（`runDriver` + 快照 worker）跑一次后，两条记录原文：
```
.quay/worker-dispatch.json（spawn 后、终态删前快照）
{"taskId":"gap-ev-a","runId":"fm-1797889202390-gap-ev-a",…,"attemptId":"att-mxxst71l-36760592b2e21b997a","admissionToken":null,"generation":null,"claimIdentitySource":"ledger-not-read","schema":"worker-dispatch-record/v1"}
.quay/worker-outcome.jsonl（末行）
{"task":"gap-ev-a",…,"run_id":"fm-1797889202390-gap-ev-a",…,"attempt_id":"att-mxxst71l-36760592b2e21b997a","admission_token":null,"claim_generation":null,"claim_identity_source":"ledger-not-read",…}
```
`attemptId == attempt_id`（同一 attempt 的 join），且 `attempt_id ≠ run_id`（两个概念、两个字段）。

② 真实机械 fan-in（`runMechanicalFanIn`，真 suite + 真 ff）：`outcome=landed`；该 runId 下 trace 记录 **26/26 带 `attempt_id`**（计数断言，不是抽样）；三个单发决策事件各 1 条且都带 id：
```
ac-precheck: 1 record, attempt_id=att-mxxst85k-d770751a7ca0afe9b8
suite-start: 1 record, attempt_id=att-mxxst85k-d770751a7ca0afe9b8
suite-end:   1 record, attempt_id=att-mxxst85k-d770751a7ca0afe9b8
样本 {"event":"step-end","step":"suite-admission","task":"gap-mfh","runId":"run-ac1034-evidence","attempt_id":"att-mxxst85k-d770751a7ca0afe9b8","admission_token":"host:70:abcdefgh","claim_generation":3,"claim_identity_source":"ledger",…}
```

③ admission 侧真跑 `claim-task.ts --admit`（`mkdtemp` 里的裸 remote）：
```
admit: admitted=true marker=pushed owner=VM-16-5-ubuntu:2381791:f1844a8ce106a398 generation=1
canonical ledger entry: {"id":"gap-ev-b","touches":[],"admittedAt":1797889203140,"admissionToken":"VM-16-5-ubuntu:2381791:f1844a8ce106a398","generation":1}
dispatch: {"taskId":"gap-ev-b",…,"attemptId":"att-mxxst827-daccbaea9016947fec","admissionToken":"VM-16-5-ubuntu:2381791:f1844a8ce106a398","generation":1,"claimIdentitySource":"ledger"}
outcome:  {"task":"gap-ev-b",…,"attempt_id":"att-mxxst827-daccbaea9016947fec","admission_token":"VM-16-5-ubuntu:2381791:f1844a8ce106a398","claim_generation":1,"claim_identity_source":"ledger",…}
```
三元组与 ledger 条目**逐字相同**（`all_equal: true`），且两条载体的 `attempt_id` 相同（`join_attempt_id: true`）。

**AC3 —— 三条负臂各自能打红（默认无 env 时 exit 0）**

```
$ QUAY_CLAIM_ATTEMPT_JOIN_NEGATIVE_ARM=runid-substitutes-id node --test plugin/test/worker-claim-identity.test.mjs
EXIT=1  AssertionError [ERR_ASSERTION]: the attempt id must differ from the Driver runId
$ QUAY_CLAIM_ATTEMPT_JOIN_NEGATIVE_ARM=drop-one-fan-in-id …
EXIT=1  AssertionError [ERR_ASSERTION]: every record of run run-ac1034-fanin must carry attempt_id: 25/26 did（25 !== 26 ⇒ 差一条就红，不是抽样）
$ QUAY_CLAIM_ATTEMPT_JOIN_NEGATIVE_ARM=reuse-previous-id …
EXIT=1  AssertionError [ERR_ASSERTION]: a new execution must not reuse the previous attempt id (both were att-mxxssbhb-103a9070a396ca8872)
```
三条臂名是新 env，⛔ 未复用 base 载体的 `QUAY_CLAIM_IDENTITY_NEGATIVE_ARM`（语义不同）。每条只打红它对应的那一条臂。

**AC4 —— 持久化 ≠ 内存传递**

```
①盘上 dispatch 记录 attemptId = att-mxxstu7x-00247a242d3f4e6706   (claimIdentitySource=ledger, generation=4)
②新构造（readDispatchStore → finalizeOrphanDispatch）落盘 outcome: attempt_id = att-mxxstu7x-00247a242d3f4e6706, claim_identity_source=ledger
③两者相等 = true
```
同一臂的第二个 task（`gap-fin-b`，source=`ledger-not-read`）盘上 `attemptId=att-mxxstu7x-07f27f699abc6204cf` → outcome `attempt_id` 逐字相同 ⇒ `claim_identity_source` 实测两种不同取值（`ledger` / `ledger-not-read`），且都在枚举 `["ledger","ledger-no-entry","ledger-not-read"]` 内（⛔ 无 null/""/"unknown" 混用）。

**AC5 —— 既有读取面未被打断**

```
$ node --test plugin/test/duration-report.test.mjs          → exit 0  (tests 9 / pass 9 / fail 0)
$ node --test plugin/test/worker-driver.test.mjs            → exit 0  (tests 181 / pass 180 / fail 0 / skipped 1)   ← 本轮在合入 goal/GOAL-926 后、无并发负载下重跑
$ node --test plugin/test/worker-claim-admission.test.mjs   → exit 0  (tests 11 / pass 11 / fail 0)
```
⚠️ 一次**并发负载下**的 `worker-driver.test.mjs` 重跑曾出现 2 条 15s 超时（`AC2 正臂/负臂` 的 `worker-spawned` 等待）——那是等待窗口被并发测试挤爆，不是本改动的回归：同一文件在无并发时 **181/180/0/1 exit 0**，且该两臂在**改动前的基线树**（`93c0c9567`）上孤立跑同样通过（≈19s）。A/B 见上表。
legacy 记录（无新字段、无 `schema`）读取结果：`readDispatchStoreClassified` → `status:"ok"`、`entries[0].schema = null`、`record` 可读（⛔ 不是解析失败）、`attemptIdentityFromDispatchRecord(record) = null`、`"attemptId" in record = false`（= 缺键，⛔ 不是默认身份）。

**AC6 —— inventory 臂随事实同步且未被放宽**

`node --test plugin/test/claim-fenced-landing.test.mjs` → **exit 0**（8 tests / 8 pass：兄弟任务 AC-1036 的 7 条行为臂 + 本任务的 `AC-1034/d` inventory 臂）。该臂现在的两条读数（断言原文）：
- READING ①（identity 已携带 = 真）：`reading ①: worker-driver.ts carries the attempt identity` / `reading ①: worker-fan-in.ts carries the attempt identity`
- READING ②（landing **已**围栏 = 真）：`reading ②: the flip surface (worker-fan-in.ts) is fenced` / `reading ②: the ff surface (ff-merge.ts) is fenced`
- `t.diagnostic`（逐文件两值）：`worker-driver.ts{carries=true,fences=false} worker-fan-in.ts{carries=true,fences=true} ff-merge.ts{carries=false,fences=true} claim-landing-fence.ts{carries=false,fences=true} loop-section-config.ts{carries=false,fences=false}`

⚠️ **AC 原文第二读数（"landing fence = 仍 absent"）已被事实取代，不是被放宽**：`gap-ac1036-fan-in-landing-claim-generation-fence` 在本任务在飞期间经机械 fan-in 落到 `goal/GOAL-926`（`a1f73cf5f`），`claim-landing-fence.ts` + `flipTaskDone`/`ffMerge` 两侧围栏已成为事实。继续写"absent"就是硬规则 4b 禁止的**过期读数**；本臂因此把第二读数改为当下的真值（**present=true**，比原值更严），并保留能取假的两条控制：`claim-landing-fence.ts{carries=false}`（两谓词不是同一面旗）与 `loop-section-config.ts{carries=false,fences=false}`（两谓词都能为假）。兄弟任务的 7 条行为臂**逐字未动**（⛔ 未回退别人的读数，硬规则 5b）。

另贴**改动前**（旧 inventory 臂：断言 fan-in/landing 不消费任何 Claim identity）它按预期变红的读数——证明该臂不是恒真：
```
$ git show 93c0c9567:plugin/test/claim-fenced-landing.test.mjs > plugin/test/zz-prechange-fence.test.mjs
$ node --test --test-name-pattern 'AC-1036/d' plugin/test/zz-prechange-fence.test.mjs   → EXIT=1
AssertionError [ERR_ASSERTION]: the fan-in landing boundary still consumes NO Claim identity (AC-1036 remains unimplemented; found: plugin/scripts/worker-fan-in.ts)
（临时文件已删除；`git status` 无残留）
```

**AC7 —— 未越界**

本任务相对 fan-in 合并目标 `goal/GOAL-926` 的改动（`git diff --name-only goal/GOAL-926 HEAD`，本轮 `commit` 之后取值）：
```
docs/references/worker-dispatch-carrier.md
plugin/scripts/claim-task.ts
plugin/scripts/driver-shared.ts
plugin/scripts/worker-driver.ts
plugin/scripts/worker-fan-in.ts
plugin/test/claim-fenced-landing.test.mjs
plugin/test/worker-claim-identity.test.mjs
tasks/gap-goal926-attempt-identity-propagation.md
```
逐项 ⊆ `## Touches`。
  ⚠️ 诚实边界①：`git diff --name-only develop...HEAD` 在本分支上**还会**列出先于本任务落在 `goal/GOAL-926` 的兄弟任务提交（AC-1035 的 `loop-section-config.ts` / `worker-claim-admission.test.mjs` / `claim-protocol-owner-fencing.test.mjs`；AC-1036 的 `packages/quay/src/fan-in/claim-landing-fence.ts` / `ff-merge.ts`；以及 `goals/AC-1041..1044` + `packages/quay/test/*` 共 15 个文件）——那是分支基线（goal 分支，develop 尚未收）带来的，不是本任务的改动面；本任务的增量以上表为准。
  ⚠️ 诚实边界②：`tasks/gap-goal926-worker-driver-spawn-claim-admission.md`（兄弟任务文件）在合并 goal 时曾被本分支带上一段过期 `## Blocker`，本轮已 `git checkout goal/GOAL-926 --` 回退到落地真值（该任务已 done）。该回退在 anti-drift 的两行基线（fork 点）上仍显示为「本任务的写入」，故**已在 `## Touches` 显式声明**（⛔ 不改该任务的状态/AC，只去掉过期 Blocker）。
- `git diff goal/GOAL-926 HEAD -- plugin/test/worker-claim-admission.test.mjs` = **空**（⛔ 未改 spawn 前 admission 决策）。
- `git diff goal/GOAL-926 HEAD -- plugin/scripts/fan-in-ff-protocol-check.ts plugin/scripts/integration-batch-merge.ts` = **空**（⛔ 未动 fence 判定）。
- `git diff -U0 goal/GOAL-926 HEAD -- plugin/scripts/claim-task.ts | grep -E '^[+-].*(CLAIM_LEDGER_REF|encodeLedger|decodeLedger)'` 命中 **0 行**（⛔ 未触 ledger wire format；develop 侧那个 `CLAIM_LEDGER_REF` 命中属 AC-1036 的 `captureClaimLanding`，在 goal 基线里、不在本任务增量内）。
- `anti-drift-touches-check.ts --task gap-goal926-attempt-identity-propagation --worktree <wt> --merge-target goal/GOAL-926` → 见收尾读数（OK）。

**ADR-007 暗轴（L_D / L_G 直接读数；数值，不是 prose）**

- L_D import-graph: valueSccs=0 typeSccs=0 reverseEdges=0 violations=0 (files=775, edges=2457, value 2237 / type 220) ← 合入 goal/GOAL-926 后重跑
- L_G archguard: `query --cycles` → "No dependency cycles detected"；summary entities=6249 relations=9198（scope=plugin/scripts，本任务重跑）

本任务新增两条依赖边：`worker-driver.ts → claim-task.ts` 与 `worker-fan-in.ts → claim-task.ts`（identity 词汇）。两者都不成环（上两读数为 0）：`claim-task.ts` 不 import 任何 driver 模块，方向单一（plugin → claim-task）。

**遗留（不冒充完成）**

本任务只做 AC-1034：identity 的铸造与三载体传播。AC-1035（spawn 前 admission 闸）与 AC-1036（fan-in generation fence）**都已由兄弟任务落地到 `goal/GOAL-926`**（本任务只消费它们的既有部件，不声称完成它们）；AC-1037/1038（续租 / 结算恢复）、AC-1039..1041（shadow 对照 / 多 checkout 验证）各自仍是独立判据。

## Blocker

**2026-12-21T21:03:21.102Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=catch-up-develop: Auto-merging tasks/gap-goal926-worker-driver-spawn-claim-admission.md
CONFLICT (content): Merge conflict in tasks/gap-goal926-worker-driver-spawn-claim-admission.md
Automatic merge failed; fix conflicts and then commit the result.
- run_id：wk-prod-anchor
