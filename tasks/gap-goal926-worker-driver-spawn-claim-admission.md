---
id: gap-goal926-worker-driver-spawn-claim-admission
title: Worker Driver 真实 spawn 路径在派发前执行 Claim admission：enforce 强制 Touches /
  shadow 只读不改选择 / 缺省 off 逐字保持旧行为 / 不确定 fail closed，并让 AC-1035 载体量到该路径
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
goal_ac: AC-1035
---
**type:** proposal

## Proposal

**缺口读数（2026-12-22 本轮实测，仓库根 `/data/home/yale/work/quay`；每条都给零臂与正向控制，⛔ 不是读注释推测）**

1. **真实 spawn 路径完全没有 admission**：`grep -c 'claim-task' plugin/scripts/worker-driver.ts` = **0**（正向控制：同一谓词 `grep -c 'claim-task' plugin/test/worker-claim-admission.test.mjs` = **2**，命中 `:11` 注释与 `:38` 真实 import ⇒ 零不是「谓词失效」）。worker 的唯一 spawn 点是 `runOneWorker`（定义 `plugin/scripts/worker-driver.ts:6386`，真实 `child = spawn(cmd, cmdArgs, workerSpawnOptions(...))` 在 `:6502`）；`:6314` 那条 `spawn(..., detached:true)` 属 `queueSliceBaseline` 的 archguard 观测 fork，⛔ 不是 worker 派发，不在本任务范围。
2. **今天 criterion 绿着，但绿的不是 AC-1035 的 expect**：`plugin/test/worker-claim-admission.test.mjs` 的 5 条 arm 只对 `claim-task.ts` 的判定函数取值（立案时实跑：tests 5 / pass 5 / fail 0）；文件头自己写明「Green here certifies the admission decision, not that a spawn is gated on it. The spawn gate is the wiring this base must be extended by.」⇒ 判据要被**扩展**到真实路径，⛔ 不能用「已经绿了」结案。
3. **AC-1036 的 inventory 臂记的是今天的树**：`plugin/test/claim-fenced-landing.test.mjs:107`（`AC-1036/d`）断言 `worker-driver.ts` / `worker-fan-in.ts` / `fan-in-ff-protocol-check.ts` / `integration-batch-merge.ts` 都不含 `admissionToken`/`identityMatches`（本轮：`grep -cE 'admissionToken|identityMatches' plugin/scripts/worker-driver.ts` = **0**；该臂自带正向控制扫 `claim-task.ts` ⇒ 扫描器非恒零）。本任务接线后这条会因事实改变而变红 ⇒ 必须同轮改成对新事实的正向读数；⛔ 这**不是**完成 AC-1036（fan-in 的 generation fence 仍 absent）。
4. **没有 mode 配置面**：`.quay/config.yml` 现无任何 claim 相关键；loop 段的唯一读取器是 `plugin/scripts/loop-section-config.ts`，`loop.touches_relax` 是「声明 mode、缺省 off」的既有先例（`plugin/scripts/touches-relax-config.ts`）⇒ 需要 `loop.claim_admission: off|shadow|enforce`，缺省（未声明）= 今日行为逐字不变。
5. **「未 spawn」已有现成终态形状**：`computeHaltedOutcome`（`plugin/scripts/worker-driver.ts:5377`）落 `final_state: "not-dispatched"` + 具名 reason，`FINAL_STATES`（`:901`）已含该值 ⇒ 拒绝/不确定复用这一形状即对人可见，⛔ 不静默 skip。⛔ **不新增 `FINAL_STATES` 枚举值**（下游 worker-round 分类载体会被新枚举态判失效——同 `parked-arm-enum-state-addition-invalidates-downstream-carrier`）；若确需新值，必须在本 body 列出全部消费者并同步。
6. **粒度**：`node --experimental-strip-types plugin/scripts/task-granularity-advice.ts` 以本文件同一组 Touches 跑（`--root .`）⇒ `peers: []`、`mentions: []`，无合并候选；下方「去重」段逐条给命中数。

<!-- dedup-ref --> **去重（按机制，不按症状）**：`grep -lE '^goal_ac:[[:space:]]*AC-1035$' tasks/*.md` = **0** 命中 ⇒ 没有任何任务（任何状态）承接本 AC。`gap-goal926-carrier-batch-base-three`（done）只落了**基础判定契约**载体，其 AC1 明写「Worker Driver 与 fan-in 尚未消费 Claim identity …… 本任务不声称该接线已存在」，把接线留给后续 ⇒ 本任务是它留下的那一步，不是重复。`gap-goal926-exit-conditions-effectiveness-prerequisite`（needs-human）只是**观测** GOAL-926 充分性的判据，不承接任何 AC 实现（无 `goal_ac`）。`gap-claim-atomic-admission`(AC-1025) / `gap-c1-admission-dispatch-by-admission-token`(AC-918) / `gap-claim-protocol-shadow-experiment`(AC-1027) 全部 done 且各自绑定**别的** AC —— 它们给了本任务要消费的判定机，而不是 driver 的 spawn 门。

**要做的（把 AC-1035 的 expect 逐句落成可执行）**

- **admission before spawn**：在 `runOneWorker` 进入 `spawn()` **之前**执行一次 claim admission，调用 `claim-task.ts` 的**真实**判定机（`decideClaim` / `ledgerAdmissionCycle` / `shadowCompare` 与既有 CAS/`readLedger` 适配；⛔ 不复制一份判定逻辑，⛔ 不自造第二套 identity）。允许为测试注入 `readLedger`/`casLedger` 边界，但生产缺省 = 真实 ledger。
- **enforce 强制 Touches**：enforce 下 `checkTouches` **恒为 true**——不依赖调用方 opt-in，也不因任何传给 driver 的参数被降级；重叠/同任务候选在 CAS **之前**被拒（`cost.casAttempts = 0`），子进程一个字节都不启动，落 `not-dispatched` + 具名 reason（含 verdict，如 `touches-overlap` / `already-claimed`）。
- **off 保持旧行为**：未声明或 `off` ⇒ 零 ledger 读、零 CAS、零新增阻塞/时延路径；spawn 集合、`workerArgv`、selector 顺序与今天逐字相同。
- **shadow 只读、不改选择、不阻塞**：在同一份**冻结**快照上跑 `shadowCompare`，记「would-refuse / would-admit」读数；**实际 spawn 与 off 相同**，不写 CAS、不做第二次 Claim，快照对象前后 `deepEqual`。shadow 下 ledger 读不出 ⇒ 读数 `not-evaluated`（⛔ 不冒充 would-admit），且**仍然 spawn**（shadow 不阻塞，见 GOAL-926 §范围）。
- **enforce 不确定 ⇒ fail closed**：ledger 读不出 / CAS 结果含糊 / remote-inventory 不可用 / **配置不可读或未知 mode 字符串** 四类，各自**不 spawn**、落 `not-dispatched`、reason 互不相同且具名；⛔ 任何不确定都不得被报成 admitted；⛔ 未知 mode 不得落回 `off`（「读不懂」与「声明了 off」不同形，硬规则 3b）。
- **载体必须量到真实路径**：扩展 `plugin/test/worker-claim-admission.test.mjs`——新增 arm 直接调 `runOneWorker`（真实导出、常驻环调用的同一函数），worker argv 用会留痕的平凡子进程（如 `node -e` 写 sentinel **绝对**路径），以 **sentinel 存在/不存在** 作 spawn 发生/未发生的直接量；⛔ 不得用「重写一个 gate 存根」自证。再加至少一条**真实 driver 进程**轮（`plugin/test/helpers/worker-driver-resident-harness.mjs` 的 `runDriver`/`spawnResident` + `writeProfileCarrier` 换掉 worker 命令），在 `mkdtemp` 内证明 enforce 下两个 Touches 重叠候选只 spawn 一个。
- **不越界**：GOAL-926 是 `branch: true` ⇒ 落地目标 `goal/GOAL-926`，⛔ 不自动合 develop；⛔ 不改 GOAL-918 / GOAL-925 / AC-1030..1032 的文件；⛔ 不对任何真实共享/生产 remote 做 Claim/release/reclaim/push（所有 ledger fixture 与 fixture bare remote 都建在 `mkdtemp` 里）；⛔ 不声称完成 AC-1034（每次 attempt 唯一 identity）或 AC-1036（fan-in generation fence）——只消费既有 identity 源、只更新 AC-1036 的 inventory 读数。
- **新增脚本的注册面**：若引入新的 `plugin/scripts/*.ts`，同轮登记 `plugin/scripts/capability-catalog-declarations.json`（catalog 的 DATA 半，`select-static-checks-for-touches.ts` 认它）与 `capability-catalog.sh` 头注释/outline 约定；⛔ 只加文件不登记。

## AC

- [ ] AC1｜真实 spawn 路径在 spawn 前执行 admission：`plugin/test/worker-claim-admission.test.mjs` 新增 arm 直接调 `runOneWorker`，重叠候选 ⇒ sentinel **不存在**、`onSpawned` 未被调用、`outcome.final_state === "not-dispatched"`、reason 含 `touches-overlap`、`cost.casAttempts === 0`；disjoint 控制 ⇒ sentinel 存在且 final_state ≠ `not-dispatched`。读数：`node --test plugin/test/worker-claim-admission.test.mjs` exit 0 + 两条 arm 名逐条贴出。
- [ ] AC2｜enforce 强制 Touches，不依赖调用方 opt-in：arm 在 enforce 下即使边界收到「不检查 Touches」的请求仍拒（贴 `admitted:false` + verdict）；另给一条**按位置**的静态读数（enforce 分支的 `checkTouches` 不取自调用方——贴命中行号与整行内容，⛔ 用会数到注释的 grep 计数）。
- [ ] AC3｜off/未声明与今日逐字等价：readLedger 调用数 = 0、CAS 调用数 = 0、spawn 发生、`workerArgv` 未改写；**负控制**：同一条 spy 在 enforce 下调用数 ≥ 1（证明计数器能移动、不是恒零）。贴两组数字。
- [ ] AC4｜shadow 只读、不改选择、不阻塞：shadow + 重叠候选 ⇒ spawn **照样发生**（与 off 的 spawn 读数相同），同时落一条 `would-refuse (touches-overlap)` 读数；`cost.casAttempts === 0`；冻结快照前后 `assert.deepEqual` 相等；shadow + ledger 读不出 ⇒ 读数 `not-evaluated` 且仍 spawn。负控制：把 shadow 改成会阻塞的注入下该 arm 变红（贴 exit 1 + stderr 首句）。
- [ ] AC5｜enforce 不确定 ⇒ fail closed，四态可区分：①ledger 读不出 ②CAS 含糊 ③remote/inventory 不可用 ④未知 mode 字符串——四种输入各**不 spawn**、落 `not-dispatched`，四条 reason 互不相同且具名，⛔ 无一条被报成 admitted。贴四组 verdict/reason。
- [ ] AC6｜真实 driver 进程轮（不是只跑单测缝）：`mkdtemp` 隔离 repo（fixture bare remote 也在 `mkdtemp`）里用 resident harness 跑一次 enforce 轮，两个 Touches 重叠的可派候选 ⇒ `.quay/worker-outcome.jsonl` 恰有 1 条真实 spawn、另 1 条 `final_state:"not-dispatched"` 且 reason 含 `touches-overlap`；运行前后 `git remote -v` 相同（⛔ 未碰生产 remote）。贴两行 outcome 原文与 remote 读数。
- [ ] AC7｜mode 配置面单一来源：`loop.claim_admission` 由 `plugin/scripts/loop-section-config.ts` 读取（⛔ `worker-driver.ts` 不自行解析 `config.yml`）；三臂读数：未声明 ⇒ `off`、`shadow` ⇒ `shadow`、`enforce` ⇒ `enforce`，`bogus` ⇒ 独立 invalid 态（≠ off）；`node --test plugin/test/loop-section-config.test.mjs` exit 0。
- [ ] AC8｜AC-1036 的 inventory 臂随事实同步（不冒充完成 AC-1036）：`plugin/test/claim-fenced-landing.test.mjs` 的 `AC-1036/d` 改成对新事实的正向读数（driver 现在消费 `admissionToken`），仍保留一条正向控制证明扫描器非恒真；`node --test plugin/test/claim-fenced-landing.test.mjs` exit 0；body 注明 AC-1036 的 fan-in generation fence 仍未实现。
- [ ] AC9｜负臂可打红（gate 真实存在，不是恒绿）：新增独立 env `QUAY_WORKER_SPAWN_ADMISSION_NEGATIVE_ARM`（⛔ 不复用基础载体的 `QUAY_CLAIM_ADMISSION_NEGATIVE_ARM`）——取值 `skip-gate` ⇒ AC1 的 enforce 臂 exit 1；取值 `unknown-mode-falls-back-off` ⇒ AC5 ④ 臂 exit 1；两条均贴 exit 1 与 stderr 首句；默认（无该 env）绿。
- [ ] AC10｜判据原文与落地目标：`quay goal show AC-1035 --json` 的 `criterion` 逐字 = `node --test plugin/test/worker-claim-admission.test.mjs` 且执行 exit 0（贴逐字 criterion 与退出码）；worktree 的 merge target 读数为 `goal/GOAL-926`（`git merge-base --is-ancestor goal/GOAL-926 HEAD` exit 0，可直接量到「派发自 goal 分支」）；`git diff --name-only develop...HEAD` 逐项 ⊆ 本任务 Touches；`goals/AC-1034*`、`goals/AC-1036*`、GOAL-918/925 相关文件不在 diff。

## DoD

真实落地 = 生产 `runOneWorker`（常驻环调用的**同一函数**，不是副本）在 `spawn()` 之前真的跑完 admission，且「拒绝」有一个**外部可观测**的后果（子进程从未启动的 sentinel + `not-dispatched` outcome 行），并用至少一次**真实 driver 进程**轮在隔离 fixture 上复现；`off` 的逐字等价、`shadow` 的只读不改选择、`enforce` 的四类不确定 fail-closed 各有**能取假的**读数（含反向控制），且 AC-1036 的 inventory 读数随事实更新而不是被删掉。fixture-only / 「单测绿了」不算落地（DIR-026 Reading A）。

- ADR-006/007 暗轴义务：本任务改变 driver spawn 决策的调用图（`worker-driver → claim-task`）与 loop 配置读取面。执行者必须在 DoD 给出 `L_D` / `L_C` 的直接读数（archguard 或等价的直接量），⛔ 不得用「测试绿」代替；若某轴确实不变，写明为何不变与用什么读到的。
- 遗留（不冒充完成）：本任务只接 AC-1035 的 spawn admission；AC-1034（每次 attempt 唯一 identity）、AC-1036（fan-in generation fence）、AC-1037/1038（续租/结算恢复）、AC-1039..1041（shadow 观测/多 checkout 验证）各自仍是独立判据，本任务不因消费了它们的既有部件而完成它们。

## Touches

- tasks/gap-goal926-worker-driver-spawn-claim-admission.md
- plugin/scripts/worker-driver.ts
- plugin/scripts/claim-task.ts
- plugin/scripts/loop-section-config.ts
- plugin/scripts/capability-catalog-declarations.json (仅当新增 plugin/scripts/*.ts 时)
- plugin/test/worker-claim-admission.test.mjs
- plugin/test/claim-fenced-landing.test.mjs
- plugin/test/loop-section-config.test.mjs

## Blocker

**2026-12-21T20:07:45.594Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: …and none of those are the canonical claim identity [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the goal/GOAL-926 baseline red set: added=plugin/test/claim-protocol-owner-fencing.test.mjs,plugin/test/claim-protocol-owner-fencing.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：251a7b40-78ce-4a99-9bcc-d2b0c7724ad1
