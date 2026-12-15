---
id: gap-task-store-read-face-diverges-when-checkout-off-merge-target
title: 主检出停在 author 时 task_get/task_list 返回过期状态（develop 上已 done）——store 权威载体未裁定
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Finding

本机实测（claudecodeui，2026-12-15）：
- `git branch --show-current` → `author`
- `git rev-list --count develop..author` → `6`
- `git rev-list --count author..develop` → `18`
- `grep -m1 '^status:' tasks/THSR-005.md` → `status: ready`
- `git show develop:tasks/THSR-005.md | grep -m1 '^status:'` → `status: done`

读面后果：MCP `task_get` / `task_list` 绑定主检出的 `tasks_dir`（`.quay/config.yml` → `providers.native.tasks_dir`），返回 `ready`；goal 缺口计算（`goal-driver.ts` 的 `count(task where goal_ac == AC and status ∈ {todo, ready})`）与 cockpit 读的也是同一份盘上文件 ⇒ 同一任务在不同读面上一半说 done、一半说 ready，且两边都不带「这是哪个 ref 的读数」。

为什么当时没出事：派发侧有 `plugin/scripts/slot-refill.ts:613` 的 `hasLandedImplementation` 兜底（deferral 在 `:1136` 的 landed-implementation），所以没有重派已落地任务——但这是**下游补丁**，不修复读面。

设计张力（需要人裁定，⛔ 本任务不直接改读面）：CLAUDE.md 已裁定写面保留 author（状态翻转落在主检出）、develop 靠 `propagateDocBranchToDevelop` 收敛 ⇒ 只要主检出不在 merge target 上，盘与 develop ref **必然**分叉。缺的是「task store 的权威载体是哪一个」这一条：
- (a) merge-target ref（`develop`）；
- (b) 主检出工作树（现状）；
- (c) provider 后端（GitHub issue 等，native 之外）。
三者只能选一个作为 `task_get` / goal 的读取面；否则「已 done」与「仍 ready」长期并存，且两个读面都自称权威（硬规则 3b：缺一个「这是哪个载体」的取值）。

## Dispatch review

reviewer: human
at: 2026-12-15
changed: 人 2026-12-15 选定本次立案范围（T1/T2/T3/T4，T5 并入 T1）；本条为 finding，触及 CLAUDE.md 写面既定方向，执行者不得自行改读面，先由人裁定权威载体。

## AC

- [x] AC1（读数）：贴出四条命令的逐字输出（`git branch --show-current` / 两向 `git rev-list --count` / 盘上 `status:` / `git show develop:tasks/<id>.md` 的 `status:`）。判据：命令与输出就地贴出。 → 已贴：Evidence「AC1 逐字读数」（2026-12-15T01:16Z；本仓 author 落后 develop 97 提交，盘上 `status: ready` / `develop:` 上 `status: done`）。
- [x] AC2（读面消费者枚举，按位置计数）：`grep -rn "readTaskStatusAtRef\|readTaskStatus(\|task_get" plugin/scripts packages/quay/src packages/quay-native/src` 的命中总数与前 3 条内容，分「读 ref」/「读盘」两栏。判据：命令输出 + 两栏计数。 → 已贴：Evidence「AC2」——命中 82（前 3 条皆注释）⇒ 按位置分类：读 ref=23 / 读盘=4（另 ABI 载体 3、非消费者 52）。
- [x] AC3（是否已有分叉读数）：`grep -rn "store-diverged\|storeDiverged" plugin/scripts tasks` 的命中数（0 ⇒ 逐字写「当前零产物」）。判据：命令输出 + 计数。 → 已贴：Evidence「AC3」——命中 1（唯一一条是本 AC 自身）⇒ 产品侧当前零产物。
- [x] AC4（裁定与后续）：由人选定 (a)/(b)/(c)，开出实现 contract 任务并在本任务互链；本任务不实现。 → 外部前置已于 2026-12-15 解除：人裁定 C=(a) merge-target ref（develop）；实现任务 gap-task-store-read-authority-develop-ref 已开出、与本任务双向互链，并已在 develop 落地（`status: done` @ 3eda4ed72）。读数与互链逐字见 Evidence「AC4」。

## DoD

- AC1–AC3 的读数写入本任务 Evidence 段。
- 若人已裁定：实现任务 id 已开出并互链；若未裁定：任务停 `needs-human`，逐字写明缺的是「权威载体 (a)/(b)/(c)」这一裁定。

## Evidence

读数时间：2026-12-15T01:16Z（主检出 `author` 的快照读数；本任务只记录读数与裁定落点，不实现读面改造）。

### AC1 逐字读数（落后拓扑，本仓真实复现）

本仓主检出此刻正处在 finding 描述的那个拓扑上（`author` 落后 `develop` 97 个提交），以 `gap-task-store-read-authority-develop-ref` 为 `<id>`：

```
$ date -u
2026-12-15T01:16:12Z
$ git -C /data/home/yale/work/quay branch --show-current
author
$ git -C /data/home/yale/work/quay rev-list --count develop..author
3
$ git -C /data/home/yale/work/quay rev-list --count author..develop
97
$ grep -m1 '^status:' /data/home/yale/work/quay/tasks/gap-task-store-read-authority-develop-ref.md
status: ready
$ git -C /data/home/yale/work/quay show develop:tasks/gap-task-store-read-authority-develop-ref.md | grep -m1 '^status:'
status: done
```

同一快照（2026-12-15T01:16:55Z）下逐 id 对比「盘上 status」与 `develop:` 上的 status，不一致的 id 共 **4** 条，方向无一例外是「盘上 ready / develop done」：

```
gap-goal918-firstlanding-guardrail-exited-not-landed-rounds  disk=ready  develop=done
gap-routine-semantic-dedup-scan-parse-stale-ms-duplicated-goal-dashboard  disk=ready  develop=done
gap-routine-semantic-dedup-scan-write-state-unguarded-on-full-suite-state  disk=ready  develop=done
gap-task-store-read-authority-develop-ref  disk=ready  develop=done
count=4
```

⚠️ finding 里那条 claudecodeui 读数此刻**已不复现**，如实记录（读数是时间敏感的）：

```
$ git -C /data/home/yale/work/claudecodeui branch --show-current      → author
$ git -C /data/home/yale/work/claudecodeui rev-list --count develop..author  → 0
$ git -C /data/home/yale/work/claudecodeui rev-list --count author..develop  → 0
$ grep -m1 '^status:' tasks/THSR-005.md                               → status: done
$ git show develop:tasks/THSR-005.md | grep -m1 '^status:'            → status: done
```

⇒ claudecodeui 那条是**未同步窗口内的瞬时读数**，不是永久状态；但本仓同一分钟内的 4 条读数证明这个窗口每一轮都还在出现。

### AC2 读面消费者枚举（按位置计数）

命令与逐字输出（在任务 worktree 里跑，即 develop 基线的代码树）：

```
$ grep -rn "readTaskStatusAtRef\|readTaskStatus(\|task_get" plugin/scripts packages/quay/src packages/quay-native/src | wc -l
82
$ ... | head -3
plugin/scripts/allowed-tools-plugin-prefix-check.ts:17:// prose "Use mcp__quay__task_get" is not a violation).
plugin/scripts/defect-shape-aggregate.ts:10://   1. `readTaskStatusAtRef` was verbatim-copied 3× (+ ≥10 files hand-rolling status parsing) —
plugin/scripts/defect-shape-aggregate.ts:22:// same distinctive token (`readTaskStatusAtRef`, `countAcCheckboxes`, `--git-common-dir`) are the
```

⚠️ 前 3 条**全是注释**（硬规则 2：按位置判定，注释里提到不算命中）⇒ 82 是关键词命中数，不是消费者数。按语句位置分类：

| 栏 | 计数 | 落点 |
|---|---|---|
| 读 ref（`readTaskStatusAtRef` 家族：定义 / import / re-export / 调用） | **23** | `task-schema.ts:309`（唯一读者定义）；`driver-filters.ts` 8 条（:25 import、:181 re-export、:187 ref-优先包装定义、:188/:223/:682/:1342/:2014 调用）；`ready-pool-check.ts` 4 条（:187/:2552/:3762/:4374）；`worker-driver.ts` 6 条（:133/:2019/:2320/:2729/:2737/:6882）；`meta-driver.ts` 2 条（:116/:792）；`observation.ts` 2 条（:356 定义/:718 调用） |
| 读盘（直接读 `<root>/tasks/<id>.md`） | **4** | `over90-task-gate.ts:110`（定义）/:190（调用）；`routine-file-gate.ts:666`（定义）/:726（调用） |
| 读面注册 / 经 ABI·MCP 调用的载体（不带 ref 语义） | **3** | `packages/quay/src/mcp-handlers.ts:237`、`packages/quay-native/src/mcp-server.ts:226`、`packages/quay/src/provider-client.ts:141` |
| 非消费者（注释 / 文档串 / 配置声明 / fixture / 纯文本） | **52** | 82 − 23 − 4 − 3 |

一处需要点名的异常：`plugin/scripts/driver-filters.ts:187` 的 `readTaskStatus` 是 **ref 优先 + 盘上兜底**（`readTaskStatusAtRef(root, "develop", id)` 取到非 null 就用，否则退回盘上），即消费面里唯一一处「两个载体都可能出值、且输出不带来源字段」的读法——正是本 finding 要消灭的形态。

### AC3 是否已有分叉读数

```
$ grep -rn "store-diverged\|storeDiverged" plugin/scripts tasks
tasks/gap-task-store-read-face-diverges-when-checkout-off-merge-target.md:41:- [ ] AC3（是否已有分叉读数）：`grep -rn "store-diverged\|storeDiverged" plugin/scripts tasks` 的命中数（0 ⇒ 逐字写「当前零产物」）。判据：命令输出 + 计数。
```

命中数 = **1**，且这唯一一条是**本任务自己的 AC3 行**（自指）⇒ 产品侧**当前零产物**：没有任何机件产出「store 已分叉」这一读数。裁定落地后的替代物是读面的 `readFrom` 来源字段（实现任务 AC1），不是本 token。

### AC4 裁定与后续（人已裁定，外部前置已解除）

- 裁定：**C = (a) merge-target ref（`develop`）为 task store 的权威载体**（人 2026-12-15；见本文件尾部注记与实现任务的 `## Proposal` / `## Dispatch review`）。
- 实现任务已开出并**双向互链**：
  - 本任务 → `gap-task-store-read-authority-develop-ref`（本文件尾部注记）；
  - 该任务 → 本 finding（`tasks/gap-task-store-read-authority-develop-ref.md:14`：「现场读数与诊断见 finding `gap-task-store-read-face-diverges-when-checkout-off-merge-target`」）。
- 该实现任务**已落地于 develop**：`git show develop:tasks/gap-task-store-read-authority-develop-ref.md | grep -m1 '^status:'` → `status: done`（develop 提交 `3eda4ed72`），其 AC1–AC5 全勾，唯一读取器落点 `packages/quay/src/kernel/task-read-authority.ts`。
- 本 finding 只记录裁定与读数，⛔ 不实现读面改造（`## Finding` / `## Dispatch review` 已钉死该边界；AC4 尾部原注记「（待外部）」所指的裁定，已于 2026-12-15 实际发生）。

### ADR-007 暗轴

- L_G import-graph（task worktree，2026-12-15）：files=689 edges=2092 value=1921 type=171 valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0（`node --experimental-strip-types plugin/scripts/import-graph-check.ts --json --root .`，`verdict.ok=true`）。
- L_D archguard: 本任务不改任何代码（唯一改动是本任务体的 Evidence 段），不新增跨层依赖边 ⇒ L_D 不得较基线变化。

## Touches

- plugin/scripts/slot-refill.ts
- plugin/scripts/task-schema.ts
- packages/quay-native/src/store.ts
- tasks/gap-task-store-read-face-diverges-when-checkout-off-merge-target.md

---
_2026-12-14T16:42:25.601Z_: 人 2026-12-15 裁定：C 取 (a) merge-target ref（develop）为 task store 的权威载体。实现任务已开出并互链：gap-task-store-read-authority-develop-ref。本 finding 只记录裁定，不实现。
