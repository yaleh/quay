---
id: gap-task-store-read-authority-develop-ref
title: 读面权威落到 develop ref：task_get/task_list/goal 从 merge-target 读并带来源标记（人裁定 C=a）
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

人 2026-12-15 裁定（C）：task store 的**权威载体取 (a) merge-target ref**（本仓 `develop`）。现场读数与诊断见 finding `gap-task-store-read-face-diverges-when-checkout-off-merge-target`：claudecodeui 实测主检出在 `author`（`develop..author`=6、`author..develop`=18），盘上 `tasks/THSR-005.md` = `ready`，`git show develop:tasks/THSR-005.md` = `done`，而 MCP `task_get` 读盘 ⇒ 读面报 ready，goal 缺口计算同源。

改造边界：
- 读数必须来自 merge-target ref，并**带来源标记**（读的人能看出这是哪个 ref 的读数）；
- merge-target 上不存在的 id（新立案、尚未传播）必须给**独立取值**（`absent-on-merge-target`），⛔ 不是猜测 ready/todo，也⛔ 不是静默回退盘上值；
- ref 不可读 ⇒ `not-evaluated` + reason，⛔ 不折成盘上值；
- `task_get` / `task_list` 与 goal 缺口计算（`goal-driver.ts` 的 `computeGoalGaps`）用**同一个读取器**；
- ⛔ 不改写面（status 翻转仍落主检出 author，由现有 propagate/ff-only 同步到 develop）；本任务只改正读面权威。

## Contract

```
measure store_read_provenance = `quay task get <id> --json` 输出的 status 与 readFrom 两个字段
measure goal_gap_input = `node --no-warnings --experimental-strip-types plugin/scripts/goal-driver.ts --json` 的 gaps 数组（同一读取器）
band store_read_provenance = author 落后 develop 的拓扑上 status 取 develop 值且 readFrom 标出 merge-target；develop 缺该 id 时 readFrom 标 absent-on-merge-target
invariant 读面单一权威：同一 id 的 status 只能来自 merge-target ref；不可读 ⇒ not-evaluated；⛔ 任何路径静默回退盘上值
invoke `bash scripts/test.sh --for-task gap-task-store-read-authority-develop-ref --allow-thin`
control 负控：只有盘上存在的 id 在 merge-target 缺失 ⇒ absent-on-merge-target（⛔ 不是 ready/todo）；ref 不可读 ⇒ not-evaluated；ref 与盘一致时读数与今日逐字相同
resume 读取器 / MCP 读面 / goal 面 三处，任一落地即提交，其余留可续说明
```

## Dispatch review

reviewer: human
at: 2026-12-15
changed: 人裁定 C=(a) merge-target ref 为权威载体；本任务只改读面，不动写面与同步机制。

## AC

- [x] AC1（正臂，落后拓扑）：author 落后 develop 且两者对同一 id 状态不同的拓扑上，`task_get` 返回 **develop 的 status** 且带来源字段（`readFrom` 标出 merge-target ref）；贴出逐字 JSON 与两向 `git rev-list --count`。
- [x] AC2（负控：新立案未传播）：只在盘上存在、merge-target 上不存在的 id ⇒ 返回独立取值 `absent-on-merge-target`（或等价 token），⛔ 不是 `todo`/`ready`。判据：测试用例 pass + 贴出输出。
- [x] AC3（不可读）：merge-target ref 不存在/不可解析 ⇒ `not-evaluated` + reason，且输出里**不含**盘上 status。判据：测试用例 pass + 贴出输出。
- [x] AC4（goal 面同源）：`computeGoalGaps` 的输入来自同一读取器（grep 调用点），并在落后拓扑上按 merge-target 的 status 计算缺口。判据：grep 命中 + 一次 goal 读数。
- [x] AC5（回归）：`bash scripts/test.sh --for-task gap-task-store-read-authority-develop-ref --allow-thin` rc=0 且相关测试 `# fail 0`。判据：贴出 rc 与 `# tests` / `# pass` / `# fail`。

## DoD

- 五条 AC 全绿，改动经 `scripts/test.sh` 泳道通过并合入 develop。
- **真实落后拓扑读数**：本机主检出（author）与 develop 分叉时，`task_get` 的 status 与 `git show develop:tasks/<id>.md` 的 status 一致，且 `readFrom` 指向 merge-target；before/after 两向都贴。
- ⛔ 不修改写面（status 翻转仍落主检出）；若同步机制（propagate/ff-only）暴露新缺口，另立任务，不在本任务里一并改。

## Evidence

### 实现落点（读取器 / MCP 读面 / goal 面三处）

- **唯一读取器** = `packages/quay/src/kernel/task-read-authority.ts`（kernel 叶子，只 import `node:*` 与同目录 kernel 叶 `./fs-path.ts`——这是 store 与 goal-driver 两层都能 import 的前提）。四态互不折叠：`present` / `absent`（`absent-on-merge-target`）/ `not-evaluated`（带 reason）/ 「本工作区没声明 merge target」（`resolveReadAuthority().active === false`，读面保持今日行为、逐字不变）。「realpath 成功则取之，否则 `path.resolve`」的函数体**不在本文件重写**：`plugin/test/fs-path.test.mjs` 的位置判据只允许每个交付面一处，故 import kernel 叶 `realpathOrResolve`。
- **读面** = `packages/quay-native/src/store.ts`：`get()` / `list()` / `listWithMalformed()` / `queryPage()` 把 `status` 换成 ref 读数并带 `readFrom` + `readFromRef`；写面与闸（`write`/`appendNote` 的回读、`check()`、`depsReadinessForTask()`、`childrenStatus()`）走 `readDisk()`——worker 在 task worktree 里勾的 AC、刚翻的 status 都在那棵树上，⛔ 不能被读面权威覆盖。list 面用**一次批量** ref 读（3 次 git spawn），不是每任务一次。
- **goal 面** = `plugin/scripts/goal-driver.ts` `readTaskFacts()`：同一读取器；ref 上存在的 id 其 status/goal_ac 取自 ref，缺失/不可读 ⇒ `status: null`（⛔ 不拿盘上值顶上）；id 集合取「盘上 ∪ ref 上」的并集。
- **符号来源（AC-262 边界）**：goal 面经 `plugin/scripts/driver-runtime.ts` 的 **Layer-0 单一导入面**取 `readTaskFilesAtRef` / `resolveReadAuthority`（该模块 re-export Core 符号是既有机制），⛔ goal-driver 不写 Core 源码树字面量——`plugin/test/goal-driver-s06.test.mjs` 的 AC3 按源文本（剥 `//` 行注释后）扫 goal-driver / meta-driver，出厂布局里本就没有那棵树。布局知识仍只留在 `driver-runtime.ts` 一处。
- 激活判据：工作区自己声明 `loop.merge_target`（回退 `loop.fork_baseline`）才切到 ref。⛔ 不默认 `develop` 去猜——本仓 `init` 明确不写 `merge_target`，凭 `?? "develop"` 猜正是本任务要消灭的那类猜测；未声明 ⇒ 读面与今日逐字相同。

### AC1 逐字读数

```
$ git -C <fixture> rev-list --count develop..author
1
$ git -C <fixture> rev-list --count author..develop
1
$ grep -m1 '^status:' tasks/LAND-1.md
status: ready
$ git show develop:tasks/LAND-1.md | grep -m1 '^status:'
status: done
== task_get ==
{"id":"LAND-1","status":"done","readFrom":"merge-target:develop","readFromRef":{"ref":"develop","sha":"84902522657fc310ab3dbfbd9e02856ec62daf30","reason":null}}
```

本机主检出实测（此时两向都为 0，即当刻未分叉——如实记录；读面仍指向 merge-target 而非盘）：

```
$ git -C /data/home/yale/work/quay branch --show-current   → author
$ git -C /data/home/yale/work/quay rev-list --count develop..author   → 0
$ git -C /data/home/yale/work/quay rev-list --count author..develop   → 0
$ task_get(gap-task-store-read-authority-develop-ref)
{"id":"gap-task-store-read-authority-develop-ref","status":"ready","readFrom":"merge-target:develop",
 "readFromRef":{"ref":"develop","sha":"b03bc6ca0e619ff2fe2d9dd54c68bcdb4ed97b8c","reason":null}}
$ git -C /data/home/yale/work/quay show develop:tasks/gap-task-store-read-authority-develop-ref.md | grep -m1 '^status:'
status: ready          （与 task_get 一致；before：旧读面返回同样的 ready 但没有任何来源字段）
```

### 真实落后拓扑读数（本轮 retry 复核，2026-12-15；主检出确实与 develop 分叉）

前一轮记录的两向计数是 0/0（当刻未分叉），没有覆盖 DoD 要求的「分叉时」读数。本轮 retry 的现场
是一个**真实分叉**的主检出（`author` 领先 1、落后 36），且盘上与 develop 对同一 id 的 status
**确实不同**（`gap-routine-semantic-dedup-scan-write-state-unguarded-on-full-suite-state` 盘上
`ready`、develop `done`）——正是 finding 里那个缺陷的现场形态。

```
$ git -C /data/home/yale/work/quay branch --show-current   → author
$ git -C /data/home/yale/work/quay rev-list --count develop..author   → 1
$ git -C /data/home/yale/work/quay rev-list --count author..develop   → 36
$ grep -m1 '^status:' tasks/gap-routine-semantic-dedup-scan-write-state-unguarded-on-full-suite-state.md
status: ready
$ git -C /data/home/yale/work/quay show develop:tasks/gap-routine-semantic-dedup-scan-write-state-unguarded-on-full-suite-state.md | grep -m1 '^status:'
status: done
== after（本分支 store 读面，指向主检出 tasksDir）==
{"id":"gap-routine-semantic-dedup-scan-write-state-unguarded-on-full-suite-state","status":"done","readFrom":"merge-target:develop","readFromRef":{"ref":"develop","sha":"dbbe21ece8c0965be129608147de54b8c9809fe4","reason":null}}
== before（主检出旧代码，同一 store 同一 id）==
{"id":"gap-routine-semantic-dedup-scan-write-state-unguarded-on-full-suite-state","status":"ready","readFrom":null}
```

⇒ status 与 `git show develop:tasks/<id>.md` 一致（`done`），`readFrom` 指向 merge-target；before
是盘上值且无任何来源字段。

### AC2 逐字读数（盘上有、ref 上没有）

```
{"id":"NEW-1","status":null,"readFrom":"absent-on-merge-target","readFromRef":{"ref":"develop","sha":"84902522657fc310ab3dbfbd9e02856ec62daf30","reason":null}}
```

### AC3 逐字读数（声明的 ref 解析不了）

```
{"id":"LAND-1","status":null,"readFrom":"not-evaluated","readFromRef":{"ref":"no-such-line","sha":null,"reason":"ref-unresolvable:no-such-line"}}
disk status leaked into output: false        （判据：/"status":"ready"/ 在整条输出里不命中）
```

### AC4 grep 命中 + 一次 goal 读数

```
plugin/scripts/driver-runtime.ts:894:  readTaskFileAtRef,          ← Layer-0 导入面（re-export Core 符号）
plugin/scripts/driver-runtime.ts:895:  readTaskFilesAtRef,
plugin/scripts/driver-runtime.ts:896:  resolveReadAuthority,
plugin/scripts/goal-driver.ts:57:import { …, readTaskFilesAtRef, resolveReadAuthority, … } from "./driver-runtime.ts";
plugin/scripts/goal-driver.ts:1000:  const authority = resolveReadAuthority(dir);
plugin/scripts/goal-driver.ts:1001:  const batch = authority.active ? readTaskFilesAtRef(authority) : null;
packages/quay-native/src/store.ts:1047:    if (authorityMemo === null) authorityMemo = resolveReadAuthority(tasksDir);
packages/quay-native/src/store.ts:1115:    return readTaskFileAtRef(a, id);
packages/quay-native/src/store.ts:1122:    const batch = readTaskFilesAtRef(a);
```

```
$ readTaskFacts(<fixture: develop..author=0, author..develop=1>)
[ { "id": "T-DONE", "status": "done",  "goalAc": "AC-901", ... },     ← 盘上是 ready，读数取 develop 的 done
  { "id": "T-READY", "status": "ready", "goalAc": "AC-900", ... } ]
```

### AC5 回归

```
$ bash scripts/test.sh --for-task gap-task-store-read-authority-develop-ref --allow-thin ; echo rc=$?
ℹ tests 154
ℹ pass 154
ℹ fail 0
rc=0
```
新增用例：`plugin/test/task-store-read-authority.test.mjs`（6/6 pass：AC1 / AC1-list / AC2 / AC3 / AC4 / control）。

### ADR-007 暗轴

- L_G import-graph: valueSccs=0 typeSccs=0 reverseEdges=0 (files=688 edges=2087 value=1916 type=171) kernelViolations=0
- L_D archguard: 本任务未新增跨层依赖边方向——kernel 叶只 import `node:*` 与同目录 kernel 叶；`plugin/scripts/driver-runtime.ts` → kernel 的 re-export 属既有的 plugin→packages 方向（`packages/**` ⛔ → `plugin/**` 仍为 0，reverseEdges=0）

### 观察（不属本任务范围，供另立任务）

本仓现有的「从 ref 读任务」实现不止一处：`packages/quay/src/observation.ts`（`listTaskFilesAtRef` + `readTaskFilesAtRefBatch`）、`plugin/scripts/ready-pool-check.ts:2975`（`readTaskFilesAtRefBatch`）、`plugin/scripts/task-schema.ts`（`readTaskStatusAtRef`）。本任务新增的 kernel 读取器只被 store 读面与 goal 面消费；那三处折叠进同一实现会改 serve / driver 的既有契约与时序（每处都带自己的缓存与统计口径），故不在本任务内一并改。

## Touches

- packages/quay/src/kernel/task-read-authority.ts
- packages/quay-native/src/store.ts
- packages/quay-native/src/mcp-server.ts
- plugin/scripts/task-schema.ts
- plugin/scripts/goal-driver.ts
- plugin/scripts/driver-runtime.ts
- plugin/test/task-store-read-authority.test.mjs
- tasks/gap-task-store-read-authority-develop-ref.md

## Blocker

**2026-12-14T22:06:09.765Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=validated-candidate-stale: fan-in-ff-merge: inert-base-advance recovery NOT taken — the advance since the verified base touches code the checkers read (plugin/scripts/driver-filters.ts plugin/scripts/promotion-driver.ts plugin/scripts/ready-pool-check.ts plugin/scripts/task-ops.ts plugin/scripts/worker-driver.ts plugin/test/driver-filters-retry-cap.test.mjs)
fan-in-ff-merge: VALIDATED CANDIDATE REFUSED (stale) — base-advanced: recorded 9a90ce6ef2c6628a339ca86b4ebe9788bfa3784c observed 0061b3ad81df56cf76e0971e6d27817962270ea1. The pre-landing checks verified b302e9057c3888b0bc0e515be75c28d33e2d8a57 on base 9a90ce6ef2c6628a339ca86b4ebe9788bfa3784c; develop is now 0061b3ad81df56cf76e0971e6d27817962270ea1. NOT fast-forwarding: the old verification belongs to another tree and must NOT be reused. REBUILD the candidate from the new tip and re-run the pre-landing gates + suite (a fresh fan-in does exactly this).
candidate b302e9057c3888b0bc0e515be75c28d33e2d8a57 was verified on base 9a90ce6ef2c6628a339ca86b4ebe9788bfa3784c; develop advanced before the CAS. The candidate is invalidated: rebuild it from the new tip and re-run the pre-landing gates + suite (the next fan-in does this); the previous verification is NOT reusable.
- run_id：wk-prod-anchor
- session_id：58a41374-224b-4c42-8b75-d6c5d9bbd6f7