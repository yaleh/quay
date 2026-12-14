---
id: gap-task-check-gates-blind-to-dependency-readiness
title: quay task check 两个闸都不读依赖：author→ready 与 execute→done 都对依赖未就绪的任务报 PASS
status: ready
labels:
  - gap
  - defect
  - task-store
  - ac-judge
parent: null
children: []
extra:
  schema: execution
---
## Finding

**两个闸都不读依赖。** `quay task check <id>`（`packages/quay-native/src/store.ts` 的 `check()`）有两个闸：
- author→ready（`store.ts:2215-2261`）：fourArtifacts + AC 段至少一个复选框 + `## Contract` 六键 + self-touch；
- execute→done（`store.ts:2263-2323`）：AC 全勾 + DoD 全勾 +（compound）children 全 done。

两者**都不读 `depends_on`**。2026-12-14 实测（claudecodeui 工作区，任务 `gap-agy-direct-edit-real-acceptance`，其 `depends_on: [gap-agy-direct-edit-send-integration]`，该前置 status=`ready`）：

```
$ quay task check gap-agy-direct-edit-real-acceptance
gap-agy-direct-edit-real-acceptance: PASS — all required artifacts present; eligible to move to ready
exit=0

$ node --experimental-strip-types plugin/scripts/ready-pool-check.ts \
    --root /home/yale/work/claudecodeui \
    --targeted gap-agy-direct-edit-real-acceptance --json
  "targeted_promotion": {
    "eligible": false,
    "checks": { "fourArtifacts": true, "depsReady": false, "depsDone": [], "supersededDeps": [],
                "blockingDeps": ["gap-agy-direct-edit-send-integration"] }
  }
```

⇒ 同一任务、同一天：`task_check` 报 PASS，派发闸报 `depsReady:false`。**两个判据对同一状态给出相反结论。**

派发闸的 18 个判据键里 `task_check` 只覆盖 2 个（`fourArtifacts` / `selfTouchOk`）；**依赖四维（`depsReady` / `depsDone` / `supersededDeps` / `blockingDeps`）一个都不读**。

**done 闸更糟**：AC/DoD 全勾、活前置仍 `todo` 的任务，`task check` 的 reason 是「all AC and DoD checkboxes checked; eligible to move to done」（`store.ts:2313`），唯一拦截是静态检查器 `plugin/scripts/it0-split-or-commit-check.ts:433` 的 `DEP-DONE-IFF-DEPS`——**不在闸里**。

**这是同一类缺陷的第二个实例，不是新类**：self-touch 曾在 2026-12-12 以完全相同的方式补进 `task_check`（`store.ts:2207-2213` 的「probe 2」注释：「只有 a task that would otherwise PASS ... 才被判 self-touch-missing-c8，而不是给出一个 pool 立刻拒绝的 green verdict」）。依赖维度没有被同一次扫到（硬规则 5b）。

**相关观察（⛔ 不在本任务范围，不得顺手改）**：
- `role` 双源：view-model 由 `children` 派生（`store.ts:942`），派发闸读 raw frontmatter（`plugin/scripts/ready-pool-check.ts:2446-2450` 的 `isCompoundTask`、`plugin/scripts/slot-refill.ts:1067`）。2026-12-14 全量扫 3449 个任务：35 个「view-model compound / 闸 primitive」+ 1 个反向，**全部是 done/superseded ⇒ 当前惰性**。
- 没有 write→read 的 round-trip 测试：`packages/quay/test/provider-abi-conformance.test.mjs:207-217` 只断言 `depends_on` 落到文件里，从不回读；`packages/quay/test/mcp-handlers.test.mjs:195` 的注释自认「depends_on is not in the read view-model」并绕过它。
- 依赖语义已由 `gap-abi-task-view-model-omits-depends-on` 裁决：**缺键 ⇒ `null`，显式空 ⇒ `[]`**，⛔ 不折叠（硬规则 6）。

## AC

- [x] AC1 正控制：`quay task check <依赖已满足的任务>` 仍报 PASS（exit 0），reason 与改前同义。
- [x] AC2 负控制（runnable，贴输出）：对一条 `depends_on` 指向 non-done 任务的任务跑 `quay task check <id>`，必须以非 0 退出并**列出 `blockingDeps` 清单**；⛔ 不得再打印 "eligible to move to ready"。
- [x] AC3 execute→done 闸同款：一条 AC/DoD 全勾、活前置未 done 的任务，`task check` 必须失败并点名 blocking 前置（不再只由 `it0-split-or-commit-check.ts` 拦）。
- [x] AC4 单一判据：依赖判定复用 `plugin/scripts/driver-filters.ts` 的 `judgeDeps` / `judgeDepStatus`（`depsReadinessFor` / `depsReadyFor` / `findUnmetDependency` 已共用这一份）。⚠️ store 不能 import `plugin/**`（`plugin/scripts/import-graph-check.ts` 的反向边棘轮为 0），须把**规则**上移到两层都能 import 的 kernel 叶（`packages/quay/src/kernel/`，先例：`frontmatterDependsOnOrNull`），由两层各自 import 同一 function object。⛔ 不写第三份；贴 `grep -n "judgeDeps\|judgeDepStatus"` 的调用点清单。
- [x] AC5 缺值口径：`depends_on` 缺键（`null`）与显式 `[]` 都不得报阻塞；`depends_on` 指向不存在/读不出的任务必须 fail-closed 报阻塞（⛔ 不得当成 done）。
- [x] AC6 `bash scripts/test.sh --for-task gap-task-check-gates-blind-to-dependency-readiness exit 0`。

## DoD

在一个真实 workspace（claudecodeui 或本仓库）里，对一条**真实存在**的阻塞任务贴出 `task check` 的 before/after 两段输出：before 是当前的 "PASS — eligible to move to ready"，after 是带 `blockingDeps` 的失败读数；并附 `ready-pool-check --targeted <同一 id> --json` 的 `depsReady` / `blockingDeps` 作为对照，证明两个判据现在同结论。fixture 单测只算必要不充分。

- [x] AC1–AC6 全绿并贴读数。
- [x] `task_write` 的写路径与 CAS 语义逐字未变。
- [x] 未把 `role` 双源 / round-trip 缺失顺手改（它们是观察项，另有归属）。

## Evidence

实现（两个 commit 内的代码面）：`packages/quay/src/kernel/frontmatter.ts` 新增 `DepVerdict` / `DepsReadiness` / `judgeDepStatus` / `judgeDeps`（**唯一实现**，其上是同一个 `depends_on` 投影 `frontmatterDependsOnOrNull`）⇒ `plugin/scripts/driver-filters.ts` 删除本地函数体、改为 `export { judgeDeps, judgeDepStatus }` 的 re-export ⇒ `packages/quay-native/src/store.ts` 的 `depsReadinessForTask()` 直接 import kernel；`check()` 的两个闸各加一条只读判据，结果里新增 `depsReady` / `doneDeps` / `supersededDeps` / `blockingDeps` 四个读数。

### AC2 真实读数（claudecodeui 工作区，`gap-agy-direct-edit-real-acceptance`，前置 `gap-agy-direct-edit-send-integration` status=`ready`）

before（主检出旧代码）：

```
$ QUAY_NATIVE_TASKS_DIR=/home/yale/work/claudecodeui/tasks quay task check gap-agy-direct-edit-real-acceptance
gap-agy-direct-edit-real-acceptance: PASS — all required artifacts present; eligible to move to ready
exit=0
```

after（本 worktree 代码，同一 tasks dir）：

```
$ QUAY_NATIVE_TASKS_DIR=/home/yale/work/claudecodeui/tasks node --experimental-strip-types \
    <worktree>/packages/quay-native/bin/quay-native.ts task check gap-agy-direct-edit-real-acceptance
gap-agy-direct-edit-real-acceptance: FAIL — 1 depends_on prerequisite(s) not satisfied:
  gap-agy-direct-edit-send-integration (status: ready) — a task may not become ready while a LIVE
  prerequisite is not done/superseded
exit=1
```

对照（同一 id、同一天，派发闸）：

```
$ node --experimental-strip-types plugin/scripts/ready-pool-check.ts \
    --root /home/yale/work/claudecodeui --targeted gap-agy-direct-edit-real-acceptance --json
{"eligible": false, "checks": {"fourArtifacts": true, "depsReady": false, "depsDone": [],
  "supersededDeps": [], "blockingDeps": ["gap-agy-direct-edit-send-integration"], "selfTouchOk": true}}
```

⇒ 两个判据现在同结论（同为失败，同一个 `blockingDeps` id）。

### AC3 真实读数（本仓库，`gap-task-create-dedup-preflight`：AC 5/5 勾、DoD 3/3 勾、前置 `gap-registry-bare-filename-scan-check-delta-tier-change` status=`ready`）

before（主检出旧代码）：

```
$ QUAY_NATIVE_TASKS_DIR=/data/home/yale/work/quay/tasks quay task check gap-task-create-dedup-preflight
gap-task-create-dedup-preflight: PASS — all AC and DoD checkboxes checked; eligible to move to done
exit=0
```

after（本 worktree 代码）：

```
gap-task-create-dedup-preflight: FAIL — AC and DoD checkboxes complete, but 1 depends_on
  prerequisite(s) still not done: gap-registry-bare-filename-scan-check-delta-tier-change
  (status: ready) — a task may not move to done while a LIVE prerequisite is not done/superseded
exit=1
```

### AC1 真实读数（正控制，本仓库 `gap-prompt-compact-pilot`，两个依赖均 `done`）

```
$ QUAY_NATIVE_TASKS_DIR=/data/home/yale/work/quay/tasks node --experimental-strip-types \
    <worktree>/packages/quay-native/bin/quay-native.ts task check gap-prompt-compact-pilot
gap-prompt-compact-pilot: PASS — all required artifacts present; eligible to move to ready
exit=0
```

### AC5 读数（fixture 单测，`packages/quay-native/test/store.test.mjs`）

`deps AC5: absent / explicit [] never block; a DANGLING prerequisite fails closed (never counted as done)` —— 缺键（`store.get(...).depends_on === null`）与显式 `[]` 都 `ok:true, depsReady:true, blockingDeps:[]`；`depends_on: [DEP-THAT-DOES-NOT-EXIST]` ⇒ `ok:false, blockingDeps:["DEP-THAT-DOES-NOT-EXIST"]`，reason 写 `(status: missing)`（fail-closed，⛔ 不当成 done）。

### AC4 调用点清单（`grep -n "judgeDeps\|judgeDepStatus"`，按消费者）

- 定义（唯一实现）：`packages/quay/src/kernel/frontmatter.ts:181 judgeDepStatus` / `:190 judgeDeps`。
- re-export（同一 function object）：`plugin/scripts/driver-filters.ts:156`。
- 消费者：`plugin/scripts/driver-filters.ts:166`（`allDepsDone`，供 `depsSatisfied` 谓词）、`plugin/scripts/ready-pool-check.ts:2482`（`depsReadinessFor`）、`plugin/scripts/it0-split-or-commit-check.ts:432`（`DEP-DONE-IFF-DEPS`）、`plugin/scripts/portfolio-choice.ts:91`（`findUnmetDependency`）、`plugin/scripts/meta-driver.ts:804`、`plugin/scripts/dispatch-gap-profile.ts:621`、`plugin/scripts/worker-driver.ts:2477`、**新增** `packages/quay-native/src/store.ts:2134`（`depsReadinessForTask`，两个闸共用）。
- 单一来源判据（取假）：`store.test.mjs` 的 `deps AC4` 断言 `pluginJudgeDeps === kernelJudgeDeps`、`pluginJudgeDepStatus === kernelJudgeDepStatus`（**对象同一性**，不是行为等价——重新长出第二份函数体会让它变红）。

### AC6 读数

```
$ bash scripts/test.sh --for-task gap-task-check-gates-blind-to-dependency-readiness --allow-thin
exit=0   （含 scoped 静态检查全绿 + 存储 gate 单测 31/31，其中新增 6 条 deps 用例全 ✔）
$ node --experimental-strip-types --test plugin/test/driver-filters.test.mjs
ℹ tests 103  ℹ pass 103  ℹ fail 0
$ for d in packages/*/; do npx tsc --noEmit -p "$d"; done   # 四个包全绿
```

### 2026-12-14 续轮复验（合入 develop 后逐条重跑；上一轮两条载体任务已转 terminal，故换用当前真实的活前置）

本轮把落后的 develop（307 个提交）合入后，上一轮 suite 红的三处（`goal918-carrier-criteria-three-state` / `agy-stage1-adapter` / `full-suite-runner-provider-home-isolation`）在 develop 上已修：单跑全部绿（`goal918` 18/18、`agy-stage1-adapter` 46/46、`full-suite-runner-provider-home-isolation` 5/5）。AC 逐条重跑：

- **AC1 正控制**（本仓库 `gap-prompt-compact-pilot`，两个依赖均 `done`）：`PASS — all required artifacts present; eligible to move to ready`，exit=0。
- **AC2 负控制**（archguard 工作区，真实任务 `gap-implicit-scope-and-root-fan-readings` status=`todo`，其 `depends_on: [gap-scope-resolution-contract-dts]` 该前置 status=`needs-human`）：
  - before（develop 代码）：`PASS — all required artifacts present; eligible to move to ready`，exit=0
  - after（本 worktree 代码，同一 tasks dir）：`FAIL — 1 depends_on prerequisite(s) not satisfied: gap-scope-resolution-contract-dts (status: needs-human) — a task may not become ready while a LIVE prerequisite is not done/superseded`，exit=1
  - 对照（同一 id、同一时刻，派发闸）：`ready-pool-check --root /data/home/yale/work/archguard --targeted gap-implicit-scope-and-root-fan-readings --json` ⇒ `eligible:false, checks.depsReady:false, checks.blockingDeps:["gap-scope-resolution-contract-dts"]` ⇒ **两个判据同结论**。
- **AC3**（falcon 工作区真实任务体 `A2V-E2E-05`：AC/DoD 5/5 全勾、前置 `A2V-E2E-02` status=`needs-human`；在其 tasks 目录的**临时副本**里把 `status` 置为 `ready` 以走 done 闸，不改真实盘）：
  - before（develop 代码）：`PASS — all AC and DoD checkboxes checked; eligible to move to done`，exit=0
  - after（本 worktree 代码）：`FAIL — AC and DoD checkboxes complete, but 1 depends_on prerequisite(s) still not done: A2V-E2E-02 (status: needs-human) — a task may not move to done while a LIVE prerequisite is not done/superseded`，exit=1
- **AC4 / AC5**：`node --experimental-strip-types --test packages/quay-native/test/store.test.mjs` ⇒ `tests 31 / pass 31 / fail 0`（含 `deps AC4` 的**对象同一性**断言与 `deps AC5` 的缺键 / 显式 `[]` / 悬空前置三条用例）。
- **AC6**：`bash scripts/test.sh --for-task gap-task-check-gates-blind-to-dependency-readiness --allow-thin` ⇒ exit=0（先按 PREBUILT_DIST_STALE 提示重建：`build-dist.mjs` ×2 + `sync-vendor.sh --sync-dist`）。
- **Anti-drift Touches**：`anti-drift-touches-check.ts --task … --worktree … --merge-target develop` ⇒ `ANTI-DRIFT OK: 4 actual file(s), all within declared Touches`。

> 上一轮记录的两条载体（claudecodeui `gap-agy-direct-edit-real-acceptance`、本仓库 `gap-task-create-dedup-preflight`）现均已 terminal/done，其 before/after 读数不再可复现——本节是它们的当前替代读数（同一判据、同一代码路径）。


## Touches

- tasks/gap-task-check-gates-blind-to-dependency-readiness.md
- packages/quay-native/src/store.ts
- packages/quay-native/test/store.test.mjs
- packages/quay/src/kernel/frontmatter.ts
- plugin/scripts/driver-filters.ts

## Dark Axis

该轴仍暗,理由:本改动只在既有 check() 里增加一条只读判据并复用既有 judgeDeps，不新增模块间依赖、不改并发/资源/生产默认，L_D/L_G 图与改前相同，故无可采的数值读数。

## Blocker

**2026-12-13T18:03:02.136Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: [green exit] the sibling run's namespace is untouched [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/full-suite-runner-provider-home-isolation.test.mjs,plugin/test/agy-stage1-adapter.test.mjs changed=-]
- run_id：wk-prod-anchor

## Needs-Human

**执行 2026-12-13T19:43:57.221Z — 停派终止（失败无法归因，⛔ 不再重派）**

- 阻碍原因：LOOP DEADLOCK: task gap-task-check-gates-blind-to-dependency-readiness has been blocked by the SAME pre-existing red set for 3 consecutive fan-in rounds (signature unchanged across rounds). Blocked red points: plugin/test/agy-stage1-adapter.test.mjs, plugin/test/full-suite-runner-provider-home-isolation.test.mjs. No other task in the carrier shares this signature yet — if more arrive, they are mutually landing gates. Suggested resolution: land ANY ONE of them first (each one's own fix is outside the blocked set, so the red set does not grow); the others' blocked sets then shrink by that red point and they land in turn. If a landing still makes it worse, a human must decide the order. ⛔ The gates were NOT relaxed: every new/changed red point still hard-fails this task (baseline-equivalence exemption never covers a red the task introduced). — 停止自动重派（电路断路器：同一既存红签名连续 3 轮未变）。⛔ 判据未放宽：本次新增 / 断言文本变化的红点仍然硬红（既存红等价豁免只覆盖「不变差」的方向）。
- 失败步/判词：step=suite: AssertionError [ERR_ASSERTION]: [green exit] the sibling run's namespace is untouched [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/full-suite-runner-provider-home-isolation.test.mjs,plugin/test/agy-stage1-adapter.test.mjs changed=-]
- run_id：wk-prod-anchor
- suite 日志：/data/home/yale/work/quay/.quay/fan-in-suite-gap-task-check-gates-blind-to-dependency-readiness~wk-prod-anchor~1797184982614-d71017.log
- fan-in 日志：/data/home/yale/work/quay/.quay/fan-in-gap-task-check-gates-blind-to-dependency-readiness-wk-prod-anchor.log