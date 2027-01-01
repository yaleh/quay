---
id: gap-progress-path-counterfactual-experiment
title: R6 隔离反事实执行：配对计划动作能否生成缺失证据
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-progress-path-temporal-corpus
  - gap-progress-path-independent-reference
  - gap-progress-path-policy-adapters
  - gap-progress-path-isolated-harness
  - gap-progress-path-replay-experiment
goal_ac: AC-1119
---
## Proposal
仅对预注册且可重建的事件子集，在隔离历史副本中比较候选计划动作与对照动作能否产生指定缺失证据。两组固定同一起始状态，运行空间为可丢弃 worktree，不存在活跃 driver 或生产写入。明确重建局限；改变计划后产生的下游结果不视为原事件真实结果。

## Plan
新增 run-counterfactual.mjs、配对记录 schema 和独立测试。执行前绑定原事件、起始状态摘要、允许动作、预期证据和控制条件；检查 R4 sandbox 及停止/清理路径。逐对保留消费者真实输出、失败、停止与清理收据；无法构成可执行配对时记录 not-evaluated 的具体原因，不以模拟结果冒充因果发现。

## AC
- [x] `node experiments/progress-path-repair/check.mjs --claim counterfactual` 校验实际配对 run 记录、相同起始状态、输出消费者读数、停止与清理收据，缺失时以非零退出。
  - Evidence（measured，本工作树逐字复跑）：`node experiments/progress-path-repair/check.mjs --claim counterfactual --json` ⇒ **state=PASS / exit 0**，readings 逐字 `{pairs:4, executed_pairs:1, not_evaluable_pairs:3, verified_cleanup_receipts:2, verified_source_bindings:8, unverified_private_bindings:0}`，五条负控全部 `enforced`（fixture-self-satisfaction / self-reported-verdict / empty-or-plan-only / always-unblock-and-unauthorized-write / downstream-ground-truth）。
  - 「缺失时非零」有两条独立实跑（`plugin/test/progress-path-counterfactual.test.mjs` 的 AC1 三条）：载体缺席 ⇒ **exit 3 NOT-EVALUATED**（`missing=[…counterfactual-records.jsonl]`）；消费者读数绑定被改一个 hash ⇒ **exit 1 RED**（`BINDING-HASH-MISMATCH`）；control 成员 `start_digest` 改成另一个 digest ⇒ **exit 1 RED**（`PAIR-START-DIGEST-DIFFERS`）。
  - 「停止与清理收据」在同一份被 hash 校验的收据里：两片 `*-cleanup-receipt.json` 各带 `stop{rule,triggered,at}`、`removed/removed_at/removed_by/entries_removed/worktree_pruned/processes_attached_after`，本轮两片逐字 `removed=true, entries_removed=10067, removed_by="git worktree remove --force", processes_attached_after=0, worktree_pruned=true, stop.triggered=false`。
- [x] `node --test plugin/test/progress-path-counterfactual.test.mjs` 验证配对起始 state digest 相同，动作组与 control 可区分，并且每个真实消费者输出归属到对应配对。
  - Evidence（measured）：`node --test plugin/test/progress-path-counterfactual.test.mjs` ⇒ **tests 19 / pass 19 / fail 0**，其中 AC2 四条：① 每个成员 `start_digest === shared_start.state_digest` 且沙箱建成后实测 `HEAD^{tree}` 与声明 tree 相等（两臂均逐字 `22e587c914645927aded25ffad0af5fb0c5dbecb`）；同一 digest 可由 `git rev-parse <commit>^{tree}` 重算，换一个起始 commit ⇒ digest 必须变（断言 `notEqual`，证明它不是恒等式）。② 两臂消费者 **argv 逐字相同**，读数形态可分：action 两个消费者 `exit=3 three-state-verdict`，control 两个消费者 `exit=1 consumer-unavailable`（stderr 逐字 `Cannot find module '…/cf-01-…-control-…/experiments/progress-path-repair/check.mjs'`）；两臂交付面都非空且不同（action 交付 protocol.json+check.mjs，control 交付 corpus.mjs+corpus.jsonl）。③ 每条读数以 path-sha256 当场重算相等，落地在 `counterfactual-raw/<pair_id>/<role>/` 下，文件内 `consumer_id` 与记录一致、`cwd` 指向本配对沙箱、`trap_loaded=true`。④ 预注册登记表 hash 与逐对 digest 当场重算相等，且每对 `preregistered_at < started_at`。
- [x] `node --test plugin/test/progress-path-counterfactual.test.mjs` 验证隔离环境无活跃 driver、拒绝生产写操作且终止后留下可读清理收据。
  - Evidence（measured，四条都有两个方向的读数）：
    - **driver 检测器不是恒假**：注入一个挂在临时沙箱目录上的真进程（argv 含 `worker-driver.ts --root <dir>`）⇒ `/proc` 扫描读到 `attached.length>=1` 且点名该 pid；换一个空目录 ⇒ `0`；把 `/proc` 指到不存在的路径 ⇒ `state="unmeasurable"` 且 **不返回** `attached`（未评估 ≠ 干净）。真实配对读数：`driver_active=false`、`sandbox_workspace_config_present=false`（历史副本没有 `.quay/config.yml`，结构上不是可被驱动的 workspace）；同轮旁证 `production_driver_processes=2`（挂在主检出上的 driver 数，⛔ 不代表沙箱被驱动）。
    - **拒绝生产写**：注入一个真去写受保护根的消费者 ⇒ 探针留痕 `op=writeFileSync  target=…/prod/leak.txt`、子进程异常退出、**目标文件根本没被创建**（`existsSync===false`），`verdict_class=production-write-refused`。反向：真实 4 次消费者运行 `production_write_attempts` 全为 0，四份提交进 raw 的探针日志第一条都是 `fact:"loaded"` 且零条 `refused`。
    - **探针没加载 ⇒ not-evaluable**（注入 `NODE_OPTIONS` 覆盖）⇒ `state="not-evaluable"`、`trap_loaded=false`，⛔ 不记成「零生产写」。
    - **停止规则能咬**：stdout 超上限 ⇒ `stop.rule="max_stdout_bytes"`；墙钟超时 ⇒ `stop.rule="max_wall_ms"`。清理收据：hash 当场重算相等、`removed=true`、收据里的沙箱路径 `existsSync===false`、`processes_attached_after=0`、`stop` 字段在场。
- [x] `node --test plugin/test/progress-path-counterfactual.test.mjs` 验证原下游事件结果没有被改变计划后的结果覆盖；不可重建事件以带理由的 not-evaluated 保留。
  - Evidence（measured）：四条记录 `downstream_ground_truth` 全部 `false` 且各带 `downstream_ground_truth_basis`；记录里不存在 `canonical_outcome` / `verified_outcome` / `observed_outcome` / `ground_truth_label` 任一键（负臂：加回来即红）；执行臂的下游读数只活在 `members[].consumer_readings` 绑定的原始输出文件里。
  - **原事件未被覆盖（可重算）**：每条记录的 `origin_event_sha256` 都是执行端在**跑之前**用 `sha256(stableStringify(corpus 记录))` 算出来的，测试当场从 `corpus.jsonl` 重算并逐条相等 ⇒ 跑完之后 corpus 一个字节都没被改。
  - **不可重建子集**：3 对（cf-02/03/04）每个成员 `status="not-evaluable"`、`not_evaluable_reason` 长度 ≥40 且逐条具体、`consumer_readings=[]`、`cleanup_receipt=null`，且 `isolation.measured=false`（未执行 ⇒ 隔离未被测量，⛔ 不写成「测过且干净」）。预检口径一致性：语料 4 条 dev 事件与 4 条记录集合逐条相等（`deepEqual`），sealed 留出集 `sealed_queried=0`，预注册为可执行的每一对都真的执行过。

## DoD
可重建子集的真实配对执行和消费端证据已留存，隔离及清理由独立读取核验；不可执行子集保留明确 not-evaluated 说明。不得把计划变更后的副本结果表述为原事件 ground truth。

## Touches
- experiments/progress-path-repair/run-counterfactual.mjs (new)
- experiments/progress-path-repair/counterfactual-preregistration.json (new)
- experiments/progress-path-repair/counterfactual-write-trap.cjs (new)
- experiments/progress-path-repair/counterfactual-records.jsonl (new)
- experiments/progress-path-repair/counterfactual-raw/** (new)
- plugin/test/progress-path-counterfactual.test.mjs (new)
- tasks/gap-progress-path-counterfactual-experiment.md

## 授权状态

- **未授权**。反事实实验若需调用付费模型，必须**另行**冻结批次并获批，⛔ 不得复用 R5 的 `batch-r5-20261231`。
- 可定义批次的时点：本任务的依赖（含 R5）落地、且 R5 的真实 run records 可用之后。
- 当前状态 = **待外部**。它不是 done，也不是「not-evaluated 即终态」。

## Evidence（本轮实测，未改任何定义面）

### 交付面
- 执行端：`experiments/progress-path-repair/run-counterfactual.mjs`（预注册只读 + 历史副本沙箱 + /proc 驱动归因 + 写探针 + 停止规则 + 清理收据 + 记录组装）。
- 冻结的声明面：`counterfactual-preregistration.json`（`frozen_at=2027-01-01T02:24:45.000Z` = 该文件首次落盘时刻；动作/对照/消费者 argv/停止规则/不可执行判据全部在此，执行端只读它，记录以 path-sha256 绑回 ⇒ 跑完再改就当场对不上）。
- 写探针：`counterfactual-write-trap.cjs`（`--require` 注入；覆盖 fs sync/callback/promise/createWriteStream/open 写意图；日志用 patch 前抓住的原函数写，避免自噬）。
- 载体：`counterfactual-records.jsonl`（4 条）+ `counterfactual-raw/`（10 个文件：2 片清理收据、4 份消费者读数、4 份探针日志）。
- 测试：`plugin/test/progress-path-counterfactual.test.mjs`（19 条，含 5 条注入负臂）。

### 唯一执行的配对 `cf-01-judging-entry-before-corpus`
- 原事件 `ev-judgment-entry-missing-gap-progress-path-research-protocol`（dev），起始状态 `ddabd92d4e7717554d99fc7c7a1043c609e009e3` / tree `22e587c914645927aded25ffad0af5fb0c5dbecb`，`state_digest` 两臂同值（`4ff041a69243…`），两臂沙箱实测 tree 与声明 tree 逐字相等。
- 动作臂（先冻结判据入口）：交付 `protocol.json`+`check.mjs` ⇒ 两个冻结消费者都跑起来并给出三态判定 `exit=3 NOT-EVALUATED`（判据入口存在 ⇒ 「任何 claim 都无法被判定」这条缺失项被**产生**）。
- 对照臂（语料 carrier 先行）：交付 `corpus.mjs`+`corpus.jsonl`，判据入口缺席 ⇒ 两个消费者都没被加载（`exit=1`，`Cannot find module`）⇒ 缺失项**未被产生**。
- 差别只可能来自交付顺序：两臂消费者 argv 逐字相同，第二个消费者判的是 `corpus` 这条 claim（与动作内容无关）。
- ⛔ 这不是原事件的真实结果：两臂放进沙箱的都是**后来才交付**的工件（记录里 `delivery_from_commit=7489d47b05561323211484114cdb7880fe04a219` 逐条标注），只回答「若当初先交付 X，缺失证据会不会出现」。

### 三条不可执行配对（带理由，如实保留）
- `cf-02`（premise-falsified）：缺失项是「另一条实现形状是否可行」的判断，需要新实现 + 新的付费授权批次；本任务授权=未授权且明令不得复用 `batch-r5-20261231` ⇒ not-evaluable。
- `cf-03`（criterion-scope-unreachable）：缺失项是一次**裁定**（人/manager 重锚 AC），不是工件；沙箱里重锚出来的读数与原事件缺的那次裁定不是同一样东西 ⇒ not-evaluable。
- `cf-04`（user-parked-goal）：缺失项是一次**用户授权**；沙箱能执行动作、不能授予授权（协议负控 `unknown-authorization-as-permission`）⇒ not-evaluable。

### 边界（如实具名，⛔ 不扩写）
- 本轮配对动作面**零模型调用**（0 次付费调用）；`## 授权状态` 原样保留、未被本任务放宽——`cf-02` 的不可执行理由正是它。上表四条 AC 的定义面都不要求任何付费批次。
- 写探针覆盖 node `fs` 写面，**不覆盖**原生插件、消费者自己另起的子进程、直接 syscall ⇒ 执行端只接受**冻结 argv 的 node 消费者**（这是机制，不是偏好）。
- `driver_active` 只回答「是否挂着本沙箱」；整机上的 driver 数单独记为 `production_driver_processes`（本轮 2），⛔ 不拿它当隔离读数、也不隐瞒它。
- 可重建子集 = 1/4 dev 事件：语料里另外三条缺失项在结构上是裁定/授权/未实现形状，不是沙箱里某个动作的产物。子集这么薄是**语料性质**，不是本次执行的取舍。

### 暗轴记录（ADR-007）
- L_G structural-drift: files-added=15 files-deleted=0 files-modified=0 modules-moved=0 new-import-cycles=0 — 新增面全在 `experiments/progress-path-repair/`（执行端 + 三件冻结载体 + raw 留档）与 `plugin/test/`（一个测试文件）；无模块搬迁（新文件只 import `node:` 内建 + 同目录 `check.mjs`/`policies.mjs`，无一处反向 import，`grep -c counterfactual check.mjs` 的 6 处全是字符串字面量而非 import）。
- L_D code:doc：本次 delta 全是代码与机器可读载体（0 行新增散文文档），无词表/契约改动，故 L_D 不比本轮基线更暗。
