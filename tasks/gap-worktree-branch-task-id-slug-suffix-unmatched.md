---
id: gap-worktree-branch-task-id-slug-suffix-unmatched
title: worktree 自然命名 task/<ID>-<slug> 不被 matcher 绑定：fan-in 静默跳过、任务卡
  not-yet-flipped（MU-01/MU-02 两次实例）
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: plan
---
## Proposal

`plugin/scripts/fast-mode-telemetry.ts` 的 worktree→task 绑定只有两个方向：`exact`（basename / 去掉 `task/` 的分支短名 === task id）与 `prefix`（presented name 是 task id 的**真前缀**，`resolveTaskName` 的候选条件是 `t.startsWith(name)`）。worker 的自然命名 `task/<ID>-<slug>` 是**反方向**：presented name 比 task id 长。`exact` 失败；`prefix` 的 `t.startsWith(name)` 也失败（`"MU-02".startsWith("MU-02-permission-…") === false`）。结果：
- `worktreePathsForTask` 找不到 worktree ⇒ worker 退出时不跑 `runMechanicalFanIn`，只读主检出 `status=ready`，记 `exited-not-landed`；
- `ready-pool-check` 的 `notYetFlipped` 因 `hasLeftoverWorktree === false` 把同一任务排除为 `not-yet-flipped`；
- 依赖它的所有任务 `depsReady=false`，`pool` 归零，driver 空转。

两次真实实例（本机 claudecodeui，2026-12-18）：
- **MU-01**：原分支 `task/mu-01-shared-instance-entry-audit`（大小写 + slug 后缀），driver 记 `exited-not-landed`；手工改成精确 `task/MU-01` 后 32G fan-in 落地 `fdba0b8f`。
- **MU-02**：原分支 `task/MU-02-permission-contract-default-deny-ratchet`，AC 7/7、status ready；`.quay/worker-outcome.jsonl` @ 03:22:44 记 `final_state=exited-not-landed`, `failure_reason=task status=ready (not done)`, `mechanical_fan_in=null`, `fanin_ended_at=null`；`ready-pool-check --json` 显示 `excluded MU-02 reasons ["not-yet-flipped"] ac_open 0`，MU-03… 全部 `blockingDeps=MU-02`；同样的精确改名 + fan-in 临时绕过正在执行。

相关但**不重复**的既有任务：`gap-worktree-task-id-mismatch-defeats-leftover-worktree-exemption`（done）修的是**截断/前缀**方向（presented name 比 task id 短，`resolveTaskName` 返回 `prefix`）；本任务补的是**后缀**方向（presented name 比 task id 长），当前代码完全没有这个方向。`gap-task-branch-prefix-assumption-scattered-read-sites-orphan-enumeration-blind` 统一的是 read site；本任务只补 matcher 的方向。

## Plan

1. `worktreeMatchesTask(worktree, taskId)`：保留 exact（basename / 去 `task/` 的短名），新增**带边界**的后缀匹配 `short.startsWith(taskId + "-")`（basename 同理）；`MU-020-…` 不得命中 `MU-02`。
2. `resolveTaskName(name, taskIdSet)`：在 `exact` / `prefix` / `unmatched` / `ungrounded` 四值之外新增 `suffix`（恰好一个 `t` 满足 `name.startsWith(t + "-")`）；多个候选（如 task ids `MU-02` 与 `MU-02-foo`，name `MU-02-foo-bar`）判 `unmatched`，不猜测；`exact` 优先。
3. `resolveWorktreeTaskId` 使用上述两函数；核对 `worker-driver.ts` 的 `worktreePathsForTask`/`worktreeExists`、`ready-pool-check.ts` 的 `notYetFlipped`、`enumerateTaskWorktree…`/`superseded-reclaim` 全部走这一个判断源，不新增第二份名字解析。
4. 测试：red-first 用 MU-02 真实形态；边界/歧义/detached-HEAD 负控；集成测 `ready-pool-check` 不再把 suffix-worktree 任务列为 `not-yet-flipped`，`worktreePathsForTask` 返回该 worktree；既有 truncation 方向测试保持绿。
5. 落地后按 AC6 做真实读数；若本轮没有真实 suffix 实例，明确记录“fixture 证明实现，生产读数未取到”，不冒充。

## Implementation notes

- 单一判断源未新增第二份解析：`worktreeMatchesTask` 派生的内部谓词 `nameBindsTask(name, taskId, taskIdSet)` 同时服务 basename 槽与分支槽；`resolveTaskName` / `resolveWorktreeTaskId` 是唯一的名字→id 判定，`worker-driver`（`worktreePresentForTask` / `worktreePathsForTask` + async）、`ready-pool-check.notYetFlipped`、`enumerateTaskWorktreeRefs`（⇒ `enumerateTaskWorktreeTasks` / superseded reclaim）全部经由它们。
- `worktreeMatchesTask` 第三个参数 `taskIdSet` **接地** suffix 臂，三态分明：省略 = 纯形状问题（边界成立即真）；给非空集 = 名字必须能反解回 `taskId`（歧义名谁都不认领、精确绑到别人的名字不冒充）；给空集 = 库读到了但没有可接地的 id ⇒ suffix 臂贡献为零（与 truncation 臂同一条 fail-closed 规则）。**理由**：若 suffix 臂在歧义时也无条件成立，`cleanupOrphanWorktree` 会把**别人的** worktree 当成残留删掉（`worktreePathsForTask` 是它的唯一来源）。
- 优先级固定为 `exact` > `prefix` > `suffix`（`resolveWorktreeTaskId` 三遍扫描），避免任何调用方自行重导。
- `TaskWorktreeRef.match` 的联合类型同步加 `suffix`；`exact` 臂保持无条件求值（库不可读时它就是全部判据）。

## AC

- [x] AC1 red-first：fixture 使用 `task/MU-02-permission-contract-default-deny-ratchet` + `MU-02`；修复前 `worktreeMatchesTask` 为 false、`resolveWorktreeTaskId` 为 unmatched（测试必须红），修复后均绑定 `MU-02`。
- [x] AC2 边界/负控：`task/MU-020-foo` 不绑定 `MU-02`；`task/MU-02` 精确；`task/MU-02-foo` 绑定；空名、无 branch 的 detached HEAD、无 `task/` 前缀等 fail-closed 形态不误匹配。
- [x] AC3 歧义：task ids `MU-02` 与 `MU-02-foo`，name `MU-02-foo-bar` ⇒ suffix 方向两候选 ⇒ `unmatched`，不猜测；name `MU-02-foo` ⇒ `exact`；既有 `prefix` 方向测试不回归。
- [x] AC4 消费者集成：带 `task/<ID>-<slug>` worktree 的任务在 `ready-pool-check --json` 中不再被列为 `not-yet-flipped`；`worktreePathsForTask` 返回该 worktree；`exited-not-landed` + `mechanical_fan_in=null` 不再由“找不到 worktree”触发。
- [x] AC5 `bash scripts/test.sh --for-task gap-worktree-branch-task-id-slug-suffix-unmatched --allow-thin` 退出 0；`anti-drift-touches-check.ts` 报告所有实际变更在 Touches 内；类型检查通过；既有测试不删不跳。
- [x] AC6 生产读数：在真实 worktree（带 `task/<ID>-<slug>` 分支）上运行 `ready-pool-check --json` / matcher，记录带 suffix 的 worktree 是否正确绑定；若执行窗口没有真实 suffix 实例，明确写“fixture 证明实现，生产读数未取到”，不冒充。

## Definition of Done

- [x] matcher 的 suffix 方向真实落地在 `plugin/scripts/fast-mode-telemetry.ts`（必要时 `plugin/scripts/worker-driver.ts`），不是只加测试或注释。
- [x] AC1–AC4 的 red-first 与正/负控在 scoped suite 绿；AC5 的 anti-drift/typecheck 通过。
- [x] AC6 的真实读数写进任务体；没有真实实例时明确标未取到，不冒充。
- [x] 不改变项目 profiles、worker 启动名或 CLI 契约；只修 matcher 的绑定方向。

## Evidence（2026-12-18，task worktree 实测）

### AC1 — red-first（能取假）
- 命令：`node --test --test-name-pattern="red-first|BOUNDARY|AMBIGUOUS" plugin/test/fast-mode-telemetry.test.mjs`
- **修复前**（把 `plugin/scripts/fast-mode-telemetry.ts` 退回 `HEAD` 后实跑）：`✖ AC1 (red-first) …`、`✖ AC2 …`、`✖ AC3 …` = 3 fail / 0 pass ⇒ 红。
- **修复后**：3 pass / 0 fail；整文件 `node --test plugin/test/fast-mode-telemetry.test.mjs` = **101 pass / 0 fail**（既有 truncation 方向 4 条断言未改全绿，无删无跳）。

### AC2 / AC3 — 边界、fail-closed、歧义（同文件）
- `task/MU-020-foo` 查 `MU-02` ⇒ `worktreeMatchesTask === false` 且 `resolveTaskName("MU-020-foo", {MU-02}) === {null, "unmatched"}`（边界是 `-`；共享字符前缀不算）。
- `task/MU-02` ⇒ exact；`task/MU-02-foo` ⇒ 绑定；空 path + detached HEAD、无关 basename、`develop`、别的任务的 slug ⇒ 全 false；`resolveWorktreeTaskId({path:"",branch:null})` ⇒ `{null, null, "unmatched"}`（⛔ 不冒充别的 id）。
- 歧义：ids `{MU-02, MU-02-foo}` + name `MU-02-foo-bar` ⇒ `unmatched`（两候选不猜）；`MU-02-foo` ⇒ `exact`；grounded 负控 `worktreeMatchesTask(…, "MU-02", {MU-02,MU-02-foo})` 对 `task/MU-02-foo-bar` 与 `task/MU-02-foo` 均 **false**（⛔ `cleanupOrphanWorktree` 不得删别人的 worktree），对 `MU-02-foo` 查询为 true（正控）。
- 既有 `prefix` 方向：`resolveTaskName("gap-full-name-with-a-long", …)` 仍 `prefix`；`resolveWorktreeTaskId` 既有断言逐字保留；`resolveTaskName("gap-full-name-with-a-long-suffix-x", …)` 仍 `unmatched`（原因升级为「两候选歧义」，注释已同步）。

### AC4 — 消费者集成（真 git 仓库，非 mock）
- `plugin/test/worker-driver.test.mjs`：分支 `task/gap-slug-a-natural-worker-branch` ⇒ `worktreePresentForTask(root,"gap-slug") === true`、`worktreePathsForTask(root,"gap-slug") === [wtPath]`；async 版同；`worktreePathsForTask(root,"gap-other") === []`。
- 歧义控制（同库另有 `gap-slug-async`）：`worktreePathsForTask(root,"gap-slug")` 与 `…("gap-slug-async")` 均为 `[]`。
- `plugin/test/ready-pool-check-s02.test.mjs`（`analyzeTasks`，生产入口）：`ready` 含该任务；`excluded` 中**没有** `not-yet-flipped`；`mismatched_worktrees.records === []`；前置「无 worktree ⇒ `notYetFlipped === true`」与双向对照「移除 worktree ⇒ 又 `true`」都取到过（⇒ 变的是豁免臂，不是 fixture）。
- A/B：把 `fast-mode-telemetry.ts` 退回 `HEAD` 再跑同 3 条 ⇒ 2 条 worker-driver 测试 + AC4 集成测试 **红**；恢复后全绿。`exited-not-landed`/`mechanical_fan_in=null` 的触发条件 `worktreePathsForTask === []` 由此不再由 suffix 命名造成。

### AC5 — 门
- `bash scripts/test.sh --for-task gap-worktree-branch-task-id-slug-suffix-unmatched --allow-thin` ⇒ **exit 0**（`ℹ tests 288 / pass 287 / fail 0 / skipped 1`；唯一 skip 是既有的 `shipped 自包含 — bundle worker-driver.js …` `# SKIP`，非本任务新增；EARLY_GATE `import-graph` PASS，scoped static checks 全 PASS）。
- **合入 develop@5d5184f7e 之后重跑过一遍同样的命令**（重建 dist + sync-vendor 后）：exit 0，`tests 288 / pass 287 / fail 0` —— 缓存按该 develop sha 记录，⛔ 不用「合并前的树」冒充。
- `anti-drift-touches-check.ts --task … --merge-target develop` ⇒ `ANTI-DRIFT OK: … all within declared Touches`（exit 0）。
- `registry-bare-filename-scan.ts --check --root <worktree>` ⇒ PASS（exit 0）。
- `npx tsc --noEmit` ⇒ exit 0。
- 未删除、未 skip 任何既有测试（改动只在既有文件里追加断言/新增测试）。

### AC6 — 生产读数
- ①**活的载体**（本机 2026-12-18，主检出 `/data/home/yale/work/quay`）：`git worktree list --porcelain` = 66 个 worktree，任务库 = 3588 个真实 id；用修复后的 `resolveWorktreeTaskId` 逐个判定 ⇒ `exact=10 / prefix=1 / suffix=0 / unmatched=55`。
  ⇒ **本窗口没有真实的 suffix 实例 ⇒「fixture 证明实现，生产读数未取到」**（本仓库 driver 一律按 `task/<task-id>` 精确命名；MU-01/MU-02 两实例发生在 claudecodeui 工作区）。
- ②**用生产任务库接地的新方向读数**（不是手搓 2-id 集）：取本仓库真实 id `gap-ac270-master-moved-to-untagged-workflow-commits`，在 3588-id 的真实集合上求值：
  `<id>-a-natural-worker-slug` ⇒ `{match:"suffix", taskId:<id>}` 且 `worktreeMatchesTask === true`；
  `<id>X`（非 `-` 边界）⇒ `unmatched` / false（负控）；
  `task/<id>` ⇒ `exact`；40 字符前缀 ⇒ 仍 `prefix`（截断方向未回归）。
- ③ 生产 `ready-pool-check --json` 读数在本窗口**没有 suffix worktree 可读**（同 ①），不以 fixture 冒充生产判据。

## ADR-007 暗轴记录

- L_D code:doc — docLines=0 codeLines=319 ratio=0 verdict=PASS
- L_G：该轴仍暗,理由:本 worktree 无 archguard query/manifest.json ⇒ git-lens lg 探针 exit 3 NOT-EVALUATED（⛔ 不得当作「无 cycle」，那是未评估）；本 diff 只在既有 matcher 函数内增量修改，未新增 import 边或新模块

## Touches

- plugin/scripts/fast-mode-telemetry.ts
- plugin/scripts/ready-pool-check.ts
- plugin/scripts/worker-driver.ts
- plugin/test/fast-mode-telemetry.test.mjs
- plugin/test/ready-pool-check-s02.test.mjs
- plugin/test/worker-driver.test.mjs
- tasks/gap-worktree-branch-task-id-slug-suffix-unmatched.md
