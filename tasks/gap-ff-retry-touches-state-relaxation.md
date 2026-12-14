---
id: gap-ff-retry-touches-state-relaxation
title: ff 失败重派的 touches 放宽仅对最新可识别 ff failure 且仍领先 merge target 的任务生效
status: ready
labels:
  - gap
  - touches-orthogonality
parent: null
children: []
extra:
  schema: execution
---
## Proposal

按用户 2026-12-14 明确裁定，实施 finding `gap-fan-in-ff-failure-touches-starvation` 的方向 A：
**只对确实正在重试落地的 ff-failure task 放宽 touches 重叠**。禁止把 `taskBranchHasCommits(...) === true`
单独作为资格——那会把所有有提交的普通任务都当成重试，从而把一次窄范围的救饥饿机制扩成通用并发放行。

<!-- dedup-ref --> 本任务落实 finding `gap-fan-in-ff-failure-touches-starvation` 的 A 方向；该 finding 保留为只读证据与裁定记录，不作为本任务的 `depends_on` 前置。

<!-- dedup-ref --> 本任务 Touches 会与 ready peers `gap-fan-in-lock-recheck-worktree-absent-already-landed`、`gap-worker-premerge-dead-set-check` 在 `plugin/scripts/worker-driver.ts` 相交，也会与 `gap-task-check-gates-blind-to-dependency-readiness` 在 `plugin/scripts/driver-filters.ts` 相交；仍单独立案，因为这些 peers 分别处理 fan-in 锁后 worktree recheck、worker 退出前静态检查、task check 的依赖就绪闸，本任务处理 touches 放宽的 ff-retry eligibility，验收与失败语义不同。调度器按共享 Touches 文件串行化，不声称并行。

### 生产依据（ccu）

- `gap-ac443-codex-resident-create-catalog-mismatch` 有连续 `mechanical_fan_in.step="ff"`、
  `final_state="exited-not-landed"` 的 outcome 记录；随后在 `worker-round.filter_trace` 中因
  `overlap-shared` 被 `touchesDisjointOrAged` 阻挡 5225 分钟；下一次 fan-in 距前次 ff 失败 5242 分钟。
- 当时唯一 overlap 是 `server/shared/tests/architecture-ratchet.baseline.json`，它不在 ccu 的
  `shared_files` 白名单中。ccu 的 `mode` 是 `shadow`；回滚记录证明不能泛化为“基线文件都安全”。
- 现有 `exitedNotLandedAttempts(root, taskId)` 可读已完成但未落地的 fan-in 尝试及结构化 `step`；但它过滤掉
  后续 `completed` 记录，**不能单独证明某条 ff 失败仍是当前最新状态**。实现应从同一个
  `worker-outcome.jsonl` 正本读取该 task 的最新 outcome（或扩展共享 reader），并要求它仍是
  `exited-not-landed` + `mechanical_fan_in.outcome="red"` + `step="ff"`，不得靠 failure-reason 文本猜测。
  `taskBranchHasCommits` 已能证明任务分支仍有目标分支未包含的提交；实现须让它核对该任务实际 merge target，
  target/历史读数不可读时 fail-closed。

### 准入范围

候选必须同时满足：

1. 按现有 live relax 正常路径已通过 `relax_halted`、Touches 可判定、不过宽声明、ledger 可读、
   `never_relax`、等待时长及 no-chain 等现有闸；
2. **该任务在 worker-outcome.jsonl 中最新一条 outcome**（不只是在 exited-not-landed 子集中最新）是
   `final_state="exited-not-landed"`，且有结构化 `mechanical_fan_in.outcome="red"` / `step="ff"`；
   更早有 ff 失败、但后来有 completed 或其它失败步记录，不够资格；
3. `task/<id>` 相对该任务**实际 merge target** 仍有提交，且 git 读取成功。目标分支/历史读数缺失或不可读
   一律不给资格（fail-closed）；
4. 只有原 `overlap-shared` 条件不满足时，这个资格才作为另一种允许有已知 overlap 的依据；它只替代
   `shared_files` 白名单条件，⛔ 不绕过等待、`max_relaxed_inflight` quota、`never_relax`、
   `relax_halted`、无链式放宽等保护。

`shared_files` 原短路行为保持不变。`mode: off/shadow` 的过滤集合逐字不变；此例外只影响显式 `mode: live`。

## Contract

measure ff_retry_overlap_release = 最新 ff-failure 且分支领先目标的同文件冲突正臂中，被 live predicate 标记 relaxed 的候选数（0 → 1）
band ff_retry_overlap_release = 1
invariant latest_outcome_ff_and_target_ahead = 只有该任务 worker-outcome 正本最新行是 exited-not-landed 且 mechanical_fan_in.outcome=red/step=ff、任务分支相对实际 merge target 有提交才可走状态放宽；读数缺失/不可读、最新 outcome 是 completed 或最新失败步不是 ff 均 fail-closed
invoke `node --test --test-reporter=tap plugin/test/touches-relax-live-predicate.test.mjs plugin/test/worker-driver.test.mjs`
control 删除 ff-retry 状态资格但保留 shared_files 判据 ⇒ 同一 shared-baseline 冲突正臂被 overlap-shared 阻挡；无历史 ff 失败负控不得放行
resume n/a: 派发资格纯判定，无长跑作业或外部资源需要恢复

## AC

- [ ] AC1 **同一共享基线文件的冲突正臂**：临时 git fixture 使用精确路径
      `server/shared/tests/architecture-ratchet.baseline.json`；任务分支与在飞 blocker 对同一基线行作
      不兼容修改，负控 `git merge` 真产生 conflict。候选 fixture 具有最新结构化 ff-failure outcome、
      相对实际 merge target 的未落地提交、ready 超过配置阈值；该文件不在 `shared_files`。
      在 live 模式、其余 guard 合格且 quota 有空位时，生产 `applyTaskFilters`/`touchesDisjointOrAged`
      的 trace 必须逐字记录该 overlap、`relaxed:true`，候选被保留并有一条 relaxed-dispatch ledger 记录。
      断言落在实际 `worker-outcome`/trace/ledger 回读，不只断言内存 verdict。
- [ ] AC2 **无历史 ff 失败的普通重叠负控**：使用同一 shared-baseline 文件与同样的已提交 branch，
      但无 ff-failure outcome；候选仍被 `overlap-shared` 阻挡、`relaxed` 缺席/false，ledger 不新增。
      再加两臂：①存在较早 ff 失败但**最新 outcome** 是 exited-not-landed 且最新 fan-in step 为 `suite` 或
      `merge-develop` ⇒ 同样阻挡；②较早有 ff 失败但**最新 outcome 是 completed**（target 已含任务 tip）⇒
      候选不再具备资格，且正常 ready 状态/派发集不包含该 task。
- [ ] AC3 **quota 上限**：同一合格 ff-retry 候选在 `relaxedInFlight === max_relaxed_inflight`
      时被 `quota-available` 阻挡且不写 ledger；计数比 quota 少一时才可放行。证明状态例外不绕过名额。
- [ ] AC4 **冲突后恢复 / 状态失效读数**：真实临时 git fixture 先产生上述 baseline-file ff conflict 并记录
      ff-failure；在新的 fan-in 尝试记录 `merge-develop` failure 后，最新 outcome/step 不再是 ff，谓词不得
      再用 ff-retry 资格放行（保持 `overlap-shared`）；再将冲突 resolve 并把 task tip 合入目标，写入最新
      `completed` outcome 后，资格集读数移除该 id、它不再占 relaxed in-flight quota。两臂分别回读
      worker-outcome、round/filter trace、relaxed ledger 与 git target/branch 读数。
- [ ] AC5 **其余保护不变**：`relax_halted=true`、Touches 不可判定/过宽、`never_relax` 命中、
      blocker 本身已 relaxed、等待未达 `after_minutes` 五种负控均不放行；`mode: off` 与 `shadow` 的
      返回集合/顺序与改动前逐元素相同（使用既有 parity 正控）。
- [ ] AC6 取假：删除 ff-retry 资格判断 ⇒ AC1 变红；把判据弱化成“branch 有提交，不要求历史 ff failure”
      ⇒ AC2 变红；把 quota 闸绕过 ⇒ AC3 变红。三个变异读数贴 §Verification。

## DoD

- [ ] AC1–AC6 全部通过，命令与原始输出逐字贴入本任务 §Verification；冲突正控必须展示实际
      `git merge` conflict，而不是只把文件路径写入 fake overlap fixture。
- [ ] `node --test --test-reporter=tap plugin/test/touches-relax-live-predicate.test.mjs plugin/test/worker-driver.test.mjs`
      打印 `# fail 0`；测试数与新增正/负臂数对得上。
- [ ] `bash scripts/test.sh --for-task gap-ff-retry-touches-state-relaxation --allow-thin` 绿
      （首次 exit 3 = `PREBUILT_DIST_MISSING` 时，先在本 worktree 跑三条既有 build 命令再重跑）。
- [ ] `npx tsc --noEmit -p tsconfig.json` 绿；
      `node --experimental-strip-types plugin/scripts/anti-drift-touches-check.ts --task gap-ff-retry-touches-state-relaxation --worktree <worktree> --merge-target develop`
      打印 `ANTI-DRIFT OK`。
- [ ] 后续真实生产读数：consumer 显式 `loop.touches_relax.mode: live` 后，至少一次合格 ff-retry 放宽在 worker-round/ledger 载体中可读（待外部）

## Touches

- plugin/scripts/driver-filters.ts
- plugin/scripts/worker-driver.ts
- plugin/test/touches-relax-live-predicate.test.mjs
- plugin/test/worker-driver.test.mjs
- tasks/gap-ff-retry-touches-state-relaxation.md

## Dark Axis

该轴仍暗，理由：本改动复用现有 attempt/branch 读数并给既有 live predicate 增加受约束的准入来源；不新增
模块间 import 边、不新增包依赖、不改 `off/shadow` 默认行为、consumer 配置、suite 并发或资源上限，
L_D/L_G 的依赖图与环结构不变，故无可采的数值读数。
