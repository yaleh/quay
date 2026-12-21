---
id: gap-ac1036-fan-in-landing-claim-generation-fence
title: fan-in 的 flip/ff 落地不以 Claim generation 为线性化点：stale/superseded generation
  仍可改 status、可进 develop；把落地授权做成 ledger CAS 一个原子域，并把测试的 inventory
  零臂改成真实交错测量（AC-1036）
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1036
---
**type:** proposal

## Proposal

**结论**：AC-1036 的载体 `plugin/test/claim-fenced-landing.test.mjs` 今天**是绿的（4/4）**，但它绿的正是**未接线状态**——第 107–133 行的 `/d` 臂断言 `consuming === []`，即「Worker Driver / fan-in 都**不**消费 Claim identity」。把围栏真的接到落地路径上，这条 criterion 会**自己变红**。⇒ 现载体是「围栏规则」的自检，不是 AC-1036 expect 要求的那条「stale/superseded generation 不能改 status / 发布 worker output / 落地」。

### 一、实测读数（只读，主检出 `author`）

1. 判据现状（逐字）：`node --test plugin/test/claim-fenced-landing.test.mjs` ⇒ `tests 4 / pass 4 / fail 0`，EXIT=0。
2. 生产消费者为零：`admissionToken` / `identityMatches` 在源码里的出现处（排除 `node_modules`、`dist`、测试）只有 `plugin/scripts/claim-task.ts`（24 处）；`plugin/scripts/worker-driver.ts`、`plugin/scripts/worker-fan-in.ts`、`plugin/scripts/fan-in-ff-protocol-check.ts`、`plugin/scripts/integration-batch-merge.ts` 各 **0** 处。这正是 `/d` 臂断言的形态（`plugin/test/claim-fenced-landing.test.mjs:133`）。
3. 落地路径的真实结构：
   - 改 status：`plugin/scripts/worker-fan-in.ts:3413` `flipTaskDone`（**未导出**），调用点 `:5953`（挂在 `runFanInHooks` 的 flip 相位里，pre-flip 钩子可拒翻）。
   - 顺序是**先 flip 后 ff**（人 2026-08-14 裁定；`worker-fan-in.ts:5927` 步骤注释）：`anti-drift-land` → `ac-gate` → flip → 取落地锁 `:5998` → ff `:6018`。
   - ff 的原子性域只有 **develop 的 tip**：`packages/quay/src/fan-in/ff-merge.ts:1117` `LOCK-INSIDE COMPARE-AND-SWAP`，push 模式用 `--force-with-lease=refs/heads/develop:<leaseSha>`（`:1212`）；而 Claim ledger 是**另一个** ref 上的 CAS（`plugin/scripts/claim-task.ts:222` `CLAIM_LEDGER_REF`，`:898` 的 `--force-with-lease=<CLAIM_LEDGER_REF>:<expectedRevision>`）。两者是**两个各自独立的 CAS 域**——正是 AC origin 的原话「the existing local FF and shared Ledger CAS are separate atomicity domains」。
   - ⇒ 今天没有任何一步在 flip/ff 之前读「当前 Claim generation 是否还是本次尝试那一个」：stale/superseded generation 照样能改 status、照样能进 develop。「check-then-local-FF」的 TOCTOU 面就是 `:1117` 之前那些只读的 `git rev-parse mergeTarget`——它们在 claim 轴上 fail-open。
4. ledger 现实：`git rev-parse --verify refs/heads/quay/claim-ledger` ⇒ `fatal: Needed a single revision`（该 ref 在本仓库不存在）。⇒ 任何围栏都必须有一个**不与「通过」同形**的第三态（硬规则 3b），否则生产落地链会被 wedge 或把「没记录」读成「围栏通过」。

### 二、要建的东西（围栏 = 一个线性化点，不是第二个检查）

- **线性化点必须是 Claim ledger 的那次 CAS**（`--force-with-lease=<CLAIM_LEDGER_REF>:<expectedRevision>`，`claim-task.ts:898` 这条原语已存在），⛔ 不是「落地前再读一次 ledger」。再读一次是 check-then-act，正是 expect 要拒的形态。
- 落地协议：持落地锁 → **ledger CAS 授权本次落地**（presented = `(owner, generation)` 仍须是 ledger 的当前 entry；CAS 成功 ⇒ 本 generation 赢得落地权；失败 ⇒ contended，本次落地**拒绝**，且独占一个独立结果取值，⛔ 不折叠进 ff 的 code 1/4）→ flip status → ff。若 ledger CAS 成功而后续 flip/ff 失败，必须落一条**可区分的**「已授权未落地」记录（⛔ 不静默、不冒充落地）。
- **flip 与 ff 必须问同一个判定**（single-source，⛔ 两处各写一份比较）：stale generation 既不能改 status，也不能进 develop。
- **无 claim 记录时是第三态**：落地**必须继续**（否则整条生产落地链 wedged），但落痕里必须是与「围栏通过」可区分的取值（如 `not-evaluated: no-claim-record`）。
- **诚实边界（必须写进测试的 inventory 臂，⛔ 不得声称覆盖）**：本围栏覆盖「fan-in 入口观察到的 generation 在落地前被更替」。**worker 启动 → fan-in 入口之间**的更替需要派发时记录的 admission identity（AC-1034 propagate identity / AC-1035 spawn admission 的载体），本任务不代写。

### 三、载体要改，不是加

- `/d` 臂（`claim-fenced-landing.test.mjs:107–133`）今天断言 `consuming === []`，必须替换为**正向测量**：flip 侧与 ff 侧都 present 并比较 generation，且两侧解析到**同一个**判定实现（按调用/同一性断言，⛔ 按源码关键字，硬规则 2）。
- 交错必须打在**真实生产函数**上：真实 `ffMerge`（`packages/quay/src/fan-in/ff-merge.ts:979`）与真实 flip 路径；hermetic 临时 git 仓库 + 既有 harness（`plugin/test/helpers/worker-driver-fan-in-harness.mjs`、`plugin/test/fan-in-validated-candidate.test.mjs` 的锁内外形状 + fake suite，⛔ 不跑生产全量 suite）。现有 `/c` 臂里的 `const cas = (expectedRevision) => …` 是**测试自己写的 lambda**——它证明「能产出」，不证明「已产出」（硬规则 4 推论三）。新臂必须驱动生产实现。
- 负臂沿用现有 env 名 `QUAY_CLAIM_LANDING_NEGATIVE_ARM=1`（去掉 generation 比较 ⇒ stale generation 落地成功 ⇒ 该臂 exit 1，首句逐字贴）；默认无 env ⇒ exit 0。⛔ 恒红/恒绿都不算。

<!-- dedup-ref -->
与本任务**不同机制、不合并**：`gap-claim-owner-generation-fencing`（done，AC-1026）只围栏 **remote claim release**，任务体自述「does not fence worker output or landing」——那正是本任务要补的那半边；`gap-goal926-carrier-batch-base-three`（done，AC-1034/1035/1036 基础载体）只建了三个载体并逐条激活，其 AC1 自述「Worker Driver 与 fan-in 尚未消费 Claim identity」，⛔ 不声称接线存在。本任务改的是**落地/状态翻转这一侧的消费者**。

## AC

- [ ] AC1｜判据在接线后仍绿且不再自证未接线：`node --test plugin/test/claim-fenced-landing.test.mjs` exit 0；该文件内不再有「消费者为空」的断言（`grep -n "consuming, \[\]" plugin/test/claim-fenced-landing.test.mjs` 无命中），并新增一条**正向**测量：flip 侧与 ff 侧都 present `(owner, generation)`、且两侧调用的是**同一个**判定函数（按同一性/调用轨迹断言）。逐字贴该断言、新用例名与 `tests/pass/fail` 计数。
- [ ] AC2｜stale generation 不能改 status：经真实 flip 路径（导出 `flipTaskDone` 或经 `runMechanicalFanIn` 驱动）在 hermetic 仓库里跑两臂：①presented generation == ledger 当前 ⇒ status 变 `done`；②ledger 已前进一代（reclaim 已落地）而 presented 是旧代 ⇒ status **保持 `ready`**、**不 emit** done 事件、返回独占的 refuse 取值（⛔ 不折叠成 "flip failed"）。逐臂贴 status 读数、事件文件命中数与 EXIT。
- [ ] AC3｜stale generation 不能发布/落地：hermetic 仓库 + 真实 `ffMerge`，在「检查通过之后、ref 移动之前」注入一次 reclaim（ledger CAS 前进一代）⇒ 落地被拒：`git -C <repo> rev-parse develop` 逐字**不变**、返回独立 code（≠0/≠1/≠4，与现有取值不撞）、落痕载体里有一条含 presented generation 与 expected ledger revision。正臂：generation 未变 ⇒ ff 成功且 develop 前进到 candidate。逐条贴前后 SHA 与 code。
- [ ] AC4｜线性化点在 ledger CAS 上、不是二次读：同一 hermetic 仓库里让同一 task 的两个 owner 交错落地，断言**只有一次** ledger CAS 成功、另一次得到 contended；⛔ 不得出现「两次都读到旧 revision 然后都成功」（那正是 check-then-local-FF 的 TOCTOU）。贴两条结果的 ledger revision 与 `git rev-parse` 读数。
- [ ] AC5｜无 claim 记录是第三态、不是 pass：ledger ref 不存在时落地**仍然成功**（⛔ 不 wedged），但落痕取值与「围栏通过」可区分（如 `not-evaluated: no-claim-record`），逐字贴该取值（⛔ 只贴「成功」不算）；再补一条：entry 存在但 admissionToken 短于可用下限 ⇒ fail-closed 拒绝并给出可区分取值。
- [ ] AC6｜负臂可打红且默认不红：`QUAY_CLAIM_LANDING_NEGATIVE_ARM=1 node --test plugin/test/claim-fenced-landing.test.mjs` ⇒ exit 1，首句逐字贴；无该 env ⇒ exit 0。并且既有回归臂不因接线而红：`node --test plugin/test/fan-in-validated-candidate.test.mjs plugin/test/worker-fan-in.test.mjs plugin/test/fan-in-ff-merge.test.mjs` exit 0（贴各自计数）。
- [ ] AC7｜单一真相源：generation 比较的实现只有**一处**，被 flip 侧与 ff 侧共同消费（按 import/调用断言，⛔ 只按注释关键字）。贴两处消费者的实现指向（函数/模块 + 行）。若确需新增模块，落地前先把该路径加入本任务 Touches 并满足其注册闸（anti-drift 会拒未声明路径）。

## DoD

真实落地 = 围栏在**生产落地路径**上被消费、且被受控交错证实为线性化点；载体里多一段「围栏规则」自检不算。

- `git show develop:plugin/scripts/worker-fan-in.ts` 与 `git show develop:packages/quay/src/fan-in/ff-merge.ts` 各含围栏消费点（flip 侧 present+比较；ff 侧在持锁临界区内），且都指向同一判定实现。
- `git show develop:plugin/test/claim-fenced-landing.test.mjs` 的 `/d` 臂已改为正向测量；交错臂驱动真实 `ffMerge`/flip 路径（⛔ 测试自写 lambda）；负臂 `QUAY_CLAIM_LANDING_NEGATIVE_ARM=1` 可打红。
- 生产读数（非夹具）：在当前主检出上跑 AC6 的三个既有回归文件全绿；并在 `refs/heads/quay/claim-ledger` 不存在的现实下（今天探测原文 `fatal: Needed a single revision`）实测落一次不被 wedged，贴该次读数与探测原文。
- 诚实边界：测试的 inventory 臂逐字写明「worker 启动 → fan-in 入口之间的 generation 更替不在本围栏覆盖内（AC-1034/1035 载体）」，⛔ 不得把该区间声称为已覆盖。
- 该轴仍暗,理由: 本任务不新增/移动生产模块（判定落在既有 `ff-merge.ts` / `claim-task.ts` / `worker-fan-in.ts` 内），L_D/L_G 无位移可测。

## Touches

- tasks/gap-ac1036-fan-in-landing-claim-generation-fence.md
- plugin/scripts/worker-fan-in.ts
- plugin/scripts/claim-task.ts
- packages/quay/src/fan-in/ff-merge.ts
- plugin/test/claim-fenced-landing.test.mjs
