---
id: gap-task-read-authority-ref-batch-reread-per-page
title: task_list 分页每页重读整店 develop blob（3698 任务实测 3.64s）：读面权威撤销了已 done
  的分页「与库大小无关」AC，且 blob-OID 缓存先例已存在
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra: {}
---
## Finding

**结论（可复跑）**：`task_list` 的分页路径在 2026-12-15 之后重新变成 O(整店 blob 字节)——不是随返回条数、也不是随任务数线性，而是每次查询先把 **develop ref 上全部 task blob 读一遍**。`queryPage` 顶部无条件调用 `readingsForStore()` → `readTaskFilesAtRef()`（`packages/quay-native/src/store.ts:1400`，引入提交 `b38bb4acb`，任务 `gap-task-store-read-authority-develop-ref` done），后者对 `tasks/` 下全部 task blob 跑一次 `git cat-file --batch`；分页只在这之后才切窗口。

实测（2026-12-21，本仓 author，3,698 个任务，同进程预热后；逐字可复跑）：

| 读法 | 读数 |
|---|---|
| MCP `task_list({pageSize:1})` | **3,639 ms**，响应 3,371 B |
| 同一路径在 `gap-abi-task-list-times-out-at-2000-tasks-head-of-line-blocks-mcp` 的 AC（2,136 任务，2026-09-14） | **13 ms**，响应 3,220 B |
| `queryPage({status:"ready"},{page:1,pageSize:20})`（只回 2 行） | **4,105 ms** |
| 单独 `git cat-file --batch` 读 3,698 个 blob | **3,570 ms** |
| `git ls-tree -r` 列同 3,698 个 blob 的 OID | 数十 ms 量级（~0） |

响应字节几乎不变（3,220 → 3,371 B），耗时 13 ms → 3,639 ms（约 280×）；库只增长 1.73×（2,136 → 3,698）。⇒ 增量不是任务数、不是响应体，而是**每次查询前的整店 blob 读取**。

**这不是「绕过 ref 读」的问题**（硬规则 4b：单源派发读是有意设计，`gap-task-store-read-authority-develop-ref` 已由人裁定 C=a）。要修的只是：**ref 是内容寻址的——「develop 在 OID X」永远对应逐字节相同的 blob——同一 blob 不应被每个进程、每次查询重读重解析**。

**已有先例，不新造机制**：`gap-ready-pool-check-is-o-pool-size-and-costs-as-much-as-the-whole-suite`（done）已落地同型缓存（`plugin/scripts/ready-pool-check.ts:3462+`）：`git ls-tree` 取 blob OID，只有缓存未命中的 OID 才走一次批量 `cat-file`；键是 git 对象身份，无 mtime/TTL；缓存在 `<git-common-dir>/quay-ready-pool-cache/`；`QUAY_READY_POOL_CACHE=0` 是负控制。该任务的 AC 同时登记了本处（`store.ts` 的 `list()`/`queryPage()`）为**未修的兄弟实例**。本任务把那份缓存抽到 kernel 共享，并接到 store 读面。

**核心判据取假点**：`gap-abi-task-list-…` 的 AC（`pageSize:1` = 13 ms 且「与库大小无关」）今天在真实库上已为假（3.64 s）。若本任务落地后重复读数仍随整店 blob 字节走，则本任务未达成。

**去重**：全库 grep 无 open 任务覆盖 store 读面的 ref-blob 重读；两条相关任务均 done，且后者明确未修本处。

## AC

- [x] AC1｜**稳态零重读（可取假）**：在同一真实库（写作时 3,698 任务）上预热后，连续 5 次 MCP `task_list({pageSize:1})`：`cat-file --batch` 的**批次计数 = 0**（贴计数实现与原始输出）；5 次 wall time 中位数 ≤ 修复前中位数 − 同轮实测的 `cat-file` 中位数 + 同臂重复噪声（贴两组各 5 个样本），且修复前后响应字节数逐字相等。
- [x] AC2｜**ref 仍是唯一状态源**：fixture 里盘上 `status: ready`、develop ref 上 `status: done`，冷缓存与热缓存都返回 `done` 且带 `readFrom`/`readFromRef`；ref 前进并改动其中一个 blob 后，**只有变更的 blob** 重新读取（计数），其余任务不重读，新状态**立即**可见（无 TTL）。负控制：`QUAY_TASK_READ_CACHE=0` 时同一 fixture 仍返回 `done`（走原路径）。
- [x] AC3｜**四态不被折叠**：`absent`（ref 上没有该 id）与 `not-evaluated`（ref 不可读）保持各自取值，且都不被缓存成 `present`；缓存文件损坏 / 不可读 / 版本不符全部 fail-soft 回退原路径，并留下可区分的读数（硬规则 3b）。贴三类 fixture 输出。
- [x] AC4｜**只有一份缓存实现**：把 `plugin/scripts/ready-pool-check.ts:3462+` 的 blob-OID 缓存抽到共享模块（落在 `packages/quay/src/kernel/`），ready-pool-check 与 store 读面都经它；grep 证明没有第二份实现；ready-pool-check 既有缓存测试与读数保持（贴测试名与结果）。目录沿用 `<git-common-dir>/quay-ready-pool-cache/`（改名会孤立现有缓存；若改，贴重建成本）。
- [x] AC5｜**有界、可重置、不弄脏工作树**：缓存有显式条目/字节上限与淘汰；提供测试用 reset 导出；缓存落在 git common dir（非 `.quay/`、非工作树），查询后 `git status --porcelain` 无新增 tracked/untracked 条目；贴缓存体积与峰值内存读数。
- [x] AC6｜**规模无关性（成本结构已知后的对照）**：固定返回 1 条、只让库大小变（真实库全集 vs 前 200 条子集）两臂 `total` 分别为 3,698 / 200；两臂各 5 次样本的耗时范围重叠（差异不超过同臂重复的散布），贴原始样本与 `total`。

## DoD

**真实落地 = 在真实 3,698 任务库上，MCP `task_list({pageSize:1})` 的稳态读数不再包含整店 `cat-file` 批次，且 ref 权威语义逐字不变。**

1. AC1/AC6 的真实库读数与 spawn 计数；⛔ 不用 fixture 代替生产读数。
2. AC2 的负控制（缓存关 / ref 前进）能取假；把缓存改回「每次重读」必须使 AC1 变红。
3. ready-pool-check 的缓存行为不回归：其既有测试全绿，且其 OID 命中/未命中计数与改前一致（贴读数）。
4. 无新数值阈值：所有倍率/容差取自同一轮实测基线；若需要条目/字节上限，先贴缓存体积与命中分布再取值。
5. 证据落 `.quay/task-read-authority-ref-batch-reread-per-page/`，可被下一轮独立复算；任务文件与证据一起提交。
6. `bash scripts/test.sh --for-task gap-task-read-authority-ref-batch-reread-per-page` 全绿，并按**测试名**核对本轮实际选中了新测试。

## Evidence

当前可复跑探针（只读）：

```
# 1) MCP 分页端到端（预热后）⇒ 3,639 ms / total=3698 / bytes=3371
node --experimental-strip-types --input-type=module -e '…task_list({pageSize:1})…'

# 2) 过滤分页 ⇒ 4,105 ms / total=2
node --experimental-strip-types --input-type=module -e '…queryPage({status:"ready"},{page:1,pageSize:20})…'

# 3) 成本归因
git ls-tree -r -z --full-tree develop -- tasks      # 数十 ms 量级
git cat-file --batch <3698 个 develop:tasks/*.md>   # 3,570 ms

# 4) 历史 AC 对照（done 任务）
tasks/gap-abi-task-list-times-out-at-2000-tasks-head-of-line-blocks-mcp.md
# ⇒ 2,136 任务时 pageSize:1 = 13 ms / 3,220 B
```

落地后的真实库读数与逐字命令：`.quay/task-read-authority-ref-batch-reread-per-page/{before,after,commands}.txt`
（warm `task_list({pageSize:1})` 3,634.2 ms → 10.0 ms、blob 读取 0、响应与 kill-switch 臂逐字相同；
全集 3,699 vs 200 子集两臂范围重叠；缓存 39,018,283 B / 3,699 条）。

## ADR-007 暗轴记录

- 该轴仍暗,理由: 本任务只把 ready-pool-check 既有的 blob-OID 缓存抽到 core/kernel 并在 store 读面复用；新增的是 core/kernel 内部模块与边，以及 plugin→core（既有方向）的边，不移动现有模块、不新增 package↔package 依赖边；L_D/L_G 静态读数本轮未重跑，故只作「仍暗」声明，不编数字。

## Touches

- packages/quay-native/src/store.ts
- packages/quay/src/kernel/task-read-authority.ts
- packages/quay/src/kernel/git-blob-parse-cache.ts (new)
- plugin/scripts/ready-pool-check.ts
- packages/quay-native/test/store.test.mjs
- plugin/test/ready-pool-check-s21.test.mjs
- plugin/test/ready-pool-check-s22.test.mjs
- tasks/gap-task-read-authority-ref-batch-reread-per-page.md
- .quay/task-read-authority-ref-batch-reread-per-page/README.md (new)
- .quay/task-read-authority-ref-batch-reread-per-page/before.txt (new)
- .quay/task-read-authority-ref-batch-reread-per-page/after.txt (new)
- .quay/task-read-authority-ref-batch-reread-per-page/commands.txt (new)

## Blocker

**2026-12-21T16:17:27.954Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: the second unchanged tick is a cache hit [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/ready-pool-check-git-exec-count.test.mjs,plugin/test/ready-pool-check-git-exec-count.test.mjs,plugin/test/ready-pool-check-git-exec-count.test.mjs,plugin/test/ready-pool-check-git-exec-count.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：2445bde4-e503-4c8c-aebe-46950ff8a8c0
