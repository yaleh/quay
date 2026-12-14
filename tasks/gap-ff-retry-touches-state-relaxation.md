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

- [x] AC1 **同一共享基线文件的冲突正臂**：临时 git fixture 使用精确路径
      `server/shared/tests/architecture-ratchet.baseline.json`；任务分支与在飞 blocker 对同一基线行作
      不兼容修改，负控 `git merge` 真产生 conflict。候选 fixture 具有最新结构化 ff-failure outcome、
      相对实际 merge target 的未落地提交、ready 超过配置阈值；该文件不在 `shared_files`。
      在 live 模式、其余 guard 合格且 quota 有空位时，生产 `applyTaskFilters`/`touchesDisjointOrAged`
      的 trace 必须逐字记录该 overlap、`relaxed:true`，候选被保留并有一条 relaxed-dispatch ledger 记录。
      断言落在实际 `worker-outcome`/trace/ledger 回读，不只断言内存 verdict。
- [x] AC2 **无历史 ff 失败的普通重叠负控**：使用同一 shared-baseline 文件与同样的已提交 branch，
      但无 ff-failure outcome；候选仍被 `overlap-shared` 阻挡、`relaxed` 缺席/false，ledger 不新增。
      再加两臂：①存在较早 ff 失败但**最新 outcome** 是 exited-not-landed 且最新 fan-in step 为 `suite` 或
      `merge-develop` ⇒ 同样阻挡；②较早有 ff 失败但**最新 outcome 是 completed**（target 已含任务 tip）⇒
      候选不再具备资格，且正常 ready 状态/派发集不包含该 task。
- [x] AC3 **quota 上限**：同一合格 ff-retry 候选在 `relaxedInFlight === max_relaxed_inflight`
      时被 `quota-available` 阻挡且不写 ledger；计数比 quota 少一时才可放行。证明状态例外不绕过名额。
- [x] AC4 **冲突后恢复 / 状态失效读数**：真实临时 git fixture 先产生上述 baseline-file ff conflict 并记录
      ff-failure；在新的 fan-in 尝试记录 `merge-develop` failure 后，最新 outcome/step 不再是 ff，谓词不得
      再用 ff-retry 资格放行（保持 `overlap-shared`）；再将冲突 resolve 并把 task tip 合入目标，写入最新
      `completed` outcome 后，资格集读数移除该 id、它不再占 relaxed in-flight quota。两臂分别回读
      worker-outcome、round/filter trace、relaxed ledger 与 git target/branch 读数。
- [x] AC5 **其余保护不变**：`relax_halted=true`、Touches 不可判定/过宽、`never_relax` 命中、
      blocker 本身已 relaxed、等待未达 `after_minutes` 五种负控均不放行；`mode: off` 与 `shadow` 的
      返回集合/顺序与改动前逐元素相同（使用既有 parity 正控）。
- [x] AC6 取假：删除 ff-retry 资格判断 ⇒ AC1 变红；把判据弱化成“branch 有提交，不要求历史 ff failure”
      ⇒ AC2 变红；把 quota 闸绕过 ⇒ AC3 变红。三个变异读数贴 §Verification。

## DoD

- [x] AC1–AC6 全部通过，命令与原始输出逐字贴入本任务 §Verification；冲突正控必须展示实际
      `git merge` conflict，而不是只把文件路径写入 fake overlap fixture。
- [x] `node --test --test-reporter=tap plugin/test/touches-relax-live-predicate.test.mjs plugin/test/worker-driver.test.mjs`
      打印 `# fail 0`；测试数与新增正/负臂数对得上。
- [x] `bash scripts/test.sh --for-task gap-ff-retry-touches-state-relaxation --allow-thin` 绿
      （首次 exit 3 = `PREBUILT_DIST_MISSING` 时，先在本 worktree 跑三条既有 build 命令再重跑）。
- [x] `npx tsc --noEmit -p tsconfig.json` 绿；
      `node --experimental-strip-types plugin/scripts/anti-drift-touches-check.ts --task gap-ff-retry-touches-state-relaxation --worktree <worktree> --merge-target develop`
      打印 `ANTI-DRIFT OK`。
- [ ] 后续真实生产读数：consumer 显式 `loop.touches_relax.mode: live` 后，至少一次合格 ff-retry 放宽在 worker-round/ledger 载体中可读（待外部）

## Verification

执行 worktree：`/data/home/yale/work/quay-worktrees/gap-ff-retry-touches-state-relaxation`
（分支 `task/gap-ff-retry-touches-state-relaxation`；执行链里已 `git merge --no-edit develop`，
gate 对着 develop = `f79304bf3` 跑）。代码提交：`599a0bad6`（实现）+ `0cc9e199a`（AC4 账本回读断言）。

### AC1 — 同一共享基线文件的冲突正臂（真 `git merge` 冲突 + 载体回读）

`[ff-retry/AC1]` 四行全部由用例从**载体**回读后打印：真 git 冲突（同一基线行两边不兼容）、
`worker-outcome.jsonl` 最新行、`applyTaskFilters` 的 trace 条目、`relaxed-dispatch.jsonl` 原始行。

```text
$ timeout 200 node --experimental-strip-types --test plugin/test/touches-relax-live-predicate.test.mjs
[ff-retry/AC1] git merge task/gap-live-cand ⇒ status=1；CONFLICT (content): Merge conflict in server/shared/tests/architecture-ratchet.baseline.json
[ff-retry/AC1] worker-outcome 最新行 = {"ts":"2026-10-17T11:00:00.000Z","finalState":"exited-not-landed","fanInOutcome":"red","fanInStep":"ff"}；git log develop..task/gap-live-cand 非空 = true
[ff-retry/AC1] trace 条目 = {"task":"gap-live-cand","filter":"touchesDisjointOrAged","blocker":"gap-live-blocker","overlapFiles":["server/shared/tests/architecture-ratchet.baseline.json"],"waitedMinutes":45,"wouldRelax":true,"relaxBlockedBy":null,"relaxed":true}
[ff-retry/AC1] 账本逐字行 = {"task":"gap-live-cand","blockers":["gap-live-blocker"],"overlapFiles":["server/shared/tests/architecture-ratchet.baseline.json"],"waitedMinutes":45,"dispatchedAt":"2026-10-17T12:00:00.000Z"}
```

### AC2 — 无历史 ff 失败的普通重叠负控（三臂）

```text
[ff-retry/AC2] 臂① 无 outcome ⇒ kept=[] overlap-shared；账本=null
[ff-retry/AC2] 臂③ 最新=completed ⇒ 资格集=[]；git 领先=false；status=done
```

臂①（同一 baseline 文件 + 同样的已提交 branch，但**无** ff-failure outcome）⇒ `overlap-shared` 阻挡、
`relaxed:false`、账本零新增；臂② 更早 ff 失败但最新 outcome 的失败步是 `suite` / `merge-develop`
⇒ 同样 `overlap-shared`（用例内逐 step 断言）；臂③ 最新 outcome 是 `completed`（target 已含任务 tip，
真实 `git merge -X theirs` 合入）⇒ 资格集为空、git 不再领先、磁盘 status=done（正常 ready/派发集不含它）。

### AC3 — quota 上限

```text
[ff-retry/AC3] quota=1 ⇒ kept=[] quota-available；账本=["{\"task\":\"gap-ff-quota-other\",\"blockers\":[\"gap-ff-quota-x\"],\"overlapFiles\":[\"plugin/scripts/x.ts\"],\"waitedMinutes\":40,\"dispatchedAt\":\"2026-10-17T11:00:00.000Z\"}"]
[ff-retry/AC3] quota=2 ⇒ kept=["gap-live-cand"]；账本行数=2
```

已放宽在飞 1 = 名额 1 ⇒ `quota-available` 阻挡且账本与基线逐字相同（零新增）；名额 2 ⇒ 放行并新增一行。
状态例外不绕过名额。

### AC4 — 冲突后恢复 / 状态失效读数

```text
[ff-retry/AC4] 最新 step=merge-develop ⇒ kept=[] overlap-shared；账本行数=1（不新增）
[ff-retry/AC4] 合入目标后 git 领先=false；最新={"ts":"2026-10-17T11:50:00.000Z","finalState":"completed","fanInOutcome":null,"fanInStep":null}；资格集=[]
```

第一臂：资格成立 ⇒ `relaxed:true` 且账本写下 1 行；追加一条 `merge-develop` 失败的 fan-in outcome 后，
最新 outcome/step 不再是 ff ⇒ 谓词回到 `overlap-shared`、无 `relaxed:true` 条目、账本仍 1 行。
第二臂：真实 `git merge -X theirs` 把 task tip 合入目标（`git log develop..task/<id>` 转空）并写入最新
`completed` outcome ⇒ 资格集读数移除该 id；即便账本把它算作已放宽，挡它的仍是状态闸（`overlap-shared`），
不是名额。

### AC5 — 其余保护不变（五种负控 + off/shadow 同形）

```text
[ff-retry/AC5] 五种负控 = [["relax_halted","relax-not-halted"],["no-touches","candidate-declares-touches"],["overbroad","no-overbroad-glob"],["never_relax","not-never-relax"],["blocker-relaxed","blocker-not-relaxed"],["young","waited-enough"]]
```

六条负控（`relax_halted`、Touches 不可判定、过宽声明、`never_relax`、blocker 本身已放宽、等待未达阈值）
在 ff-retry 资格**成立**时仍各自被**它自己**的条件 id 挡住 —— 状态例外没有绕过任何一条。
`mode: off` / `shadow`：返回集合与基线谓词 `touchesDisjoint` 逐元素 `deepEqual`，不产生 `relaxed:true`
条目，账本零写入（这两态的判定路径未改）。

### AC6 — 取假（三个变异 + 一个反向变异）

变异均在 worktree 内临时改动 `plugin/scripts/driver-filters.ts` 后运行、运行完逐字还原
（`diff -q` 确认与原文件相同）。

```text
=== M1 — 删除 ff-retry 资格判断（期望 AC1 变红）
$ timeout 300 node --experimental-strip-types --test --test-reporter=tap --test-name-pattern="ff-retry/AC1|ff-retry/AC2" plugin/test/touches-relax-live-predicate.test.mjs
ok 1 - ff-retry/AC1 — …trace 记 overlap+relaxed:true 且账本一行
not ok 2 - ff-retry/AC2 — 无历史 ff 失败的普通重叠负控：…
  error: |-
    无 ff 失败历史 ⇒ 仍被滤掉
    +   'gap-live-cand'
# tests 2
# pass 1
# fail 1

=== M2 — 把判据弱化成「branch 有提交」，不要求历史 ff failure（期望 AC2 变红）
$ timeout 300 node --experimental-strip-types --test --test-reporter=tap --test-name-pattern="ff-retry/AC2" plugin/test/touches-relax-live-predicate.test.mjs
not ok 1 - ff-retry/AC2 — 无历史 ff 失败的普通重叠负控：…
  error: |-
    无 ff 失败历史 ⇒ 仍被滤掉
    +   'gap-live-cand'
# tests 1
# pass 0
# fail 1

=== M3 — 绕过 quota 闸（期望 AC3 变红）
$ timeout 300 node --experimental-strip-types --test --test-reporter=tap --test-name-pattern="ff-retry/AC3" plugin/test/touches-relax-live-predicate.test.mjs
not ok 1 - ff-retry/AC3 — 名额上限：…
  error: |-
    已放宽在飞 1 = 名额 1 ⇒ 阻挡（状态例外不绕过名额）
    +   'gap-live-cand'
# tests 1
# pass 0
# fail 1

=== M4 — 把 ff-retry 资格判据改成【恒假】（期望 AC1 变红：正臂确实依赖这条闸）
$ timeout 300 node --experimental-strip-types --test --test-reporter=tap --test-name-pattern="ff-retry/AC1" plugin/test/touches-relax-live-predicate.test.mjs
not ok 1 - ff-retry/AC1 — …
  error: |-
    候选被保留（实得 []）
# tests 1
# pass 0
# fail 1
```

⚠️ **口径更正（硬规则 4/4c，逐字留档）**：AC6 的第一句写「删除 ff-retry 资格判断 ⇒ **AC1** 变红」，
实测是 **AC2** 变红、AC1 仍绿。原因是一个纯单调事实：删除这条闸就是退回**改动前**的 live 判据，而改动前的
live 本来就会在「等待够久 + 名额有空位」时放宽**任何**非白名单重叠 —— 所以正臂 AC1 在本改动前后都成立，
它对「删除」这个变异没有判别力；有判别力的是负臂 AC2（删除后它被错误放行）。AC1 的判别力由反向变异 M4
提供（资格判据恒假 ⇒ AC1 变红），即这条闸对正臂是**必要**的、只是不是唯一路径。
⇒ 三个变异都证明了各自那条判据是承重的；「AC1 变红」这一句的锚点与实现形状不符，**没有**改测试或改 AC
去凑它，读数原样贴在这里。

### DoD —— 命令与原始输出

```text
$ node --test --test-reporter=tap plugin/test/touches-relax-live-predicate.test.mjs plugin/test/worker-driver.test.mjs
# tests 179
# pass 178
# fail 0
# cancelled 0
# skipped 1
# todo 0
```

测试数对账：`touches-relax-live-predicate.test.mjs` 10 → 15（+5：AC1/AC2/AC3/AC4/AC5 各一条），
`worker-driver.test.mjs` 161 → 163（+2：`taskBranchAheadOf` 按实际 merge target 取读数、
`ffRetryRelaxEligible` 的「最新 outcome 唯一读法」），合计 +7 条新正/负臂；既有 AC-366 的 10 条
用例全部保留（live 的正臂补上了 ff-retry 前置，语义未改）。

```text
$ npx tsc --noEmit -p tsconfig.json
# exit 0（无输出）

$ node --experimental-strip-types plugin/scripts/anti-drift-touches-check.ts --task gap-ff-retry-touches-state-relaxation --worktree /data/home/yale/work/quay-worktrees/gap-ff-retry-touches-state-relaxation --merge-target develop
ANTI-DRIFT OK: task gap-ff-retry-touches-state-relaxation — 4 actual file(s), all within declared Touches (5 glob(s))

$ bash scripts/test.sh --for-task gap-ff-retry-touches-state-relaxation --allow-thin
（首次 exit 3 = PREBUILT_DIST_MISSING；按提示在本 worktree 先跑
 `node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs && bash plugin/scripts/sync-vendor.sh --sync-dist`（exit 0），再重跑。第一轮 prebuilt-dist 闸先失败、被选的 69 个测试文件未跑，静态检查全部 PASS。第二轮：）
ℹ tests 282
ℹ suites 0
ℹ pass 281
ℹ fail 0
ℹ cancelled 0
ℹ skipped 1
ℹ todo 0
ℹ duration_ms 38619.099152
tmp-root-telemetry: root=/tmp/quay-suite-2820810-85O8P6 created=10 reaped=10 leaked=0 evaluated=true
EXIT=0
```

**待外部**：DoD 最后一条（consumer 显式 `mode: live` 后的真实生产放宽读数）不在本 worktree 可完成的范围
—— 它要求目标项目（ccu）的 `.quay/config.yml` 被人显式改成 `live` 并重启 worker driver。本任务只交付
判定与测试面；该读数留待外部触发后从 `worker-round.jsonl` / `relaxed-dispatch.jsonl` 回读。

### 附带修复 — AC-367 的 live 夹具补 ff-retry 状态资格前置（第二次落地轮，2026-12-14）

上一轮 suite 的唯一红灯在 `plugin/test/touches-relax-auto-tighten.test.mjs` 的 AC5(c)
（AC-367 的用例，不是环境抖动 —— 本轮已在同一 worktree 复现后才动手）：
`闸关 ⇒ 同一候选被放宽、保留（实得 kept=[]，blockedBy=overlap-shared）`。
真因是**语义**的：该用例的候选 fixture 没有任何 ff 失败历史，而本任务按 2026-12-14 裁定把 live 的
`overlap-shared` 放宽面**收窄**成「确实在重试落地的 ff-failure 任务」——于是它不再是「本可放宽的候选」。

修法**只补前置**、不改 AC-367 的双向断言（`relax_halted=false` ⇒ 放宽；`=true` ⇒ 首个不满足者是
`relax-not-halted`）：给同一个 fixture 加两条**真实直接量** ——（i）真 git 仓库里
`task/gap-live-cand` 相对 `develop` 领先 1 条提交；（ii）`.quay/worker-outcome.jsonl` 最新一条是
`exited-not-landed` + `mechanical_fan_in{outcome:"red",step:"ff"}`。
反方向（无 ff 历史 ⇒ 仍被 `overlap-shared` 挡）由本任务 AC2 承接，故该用例对 `relax_halted` 的
判别力未削弱。`plugin/test/touches-relax-auto-tighten.test.mjs` 因此进入本任务 `## Touches`。

```text
$ node --experimental-strip-types --test --test-reporter=tap plugin/test/touches-relax-auto-tighten.test.mjs
ok 4 - AC5(c) — relax_halted:true ⇒ live 下本可放宽的候选被滤掉；负控制：清成 false ⇒ 同一候选被放宽
# tests 10
# pass 10
# fail 0
```

### 第二次落地轮 — 回归读数（2026-12-14T04:31Z）

develop = `e7f0dfe78`（本轮 merge 的 develop parent，之后 develop 未移动）；scoped-gate 缓存按该 sha 记录。

```text
$ node --test --test-reporter=tap plugin/test/touches-relax-live-predicate.test.mjs plugin/test/worker-driver.test.mjs
# tests 179
# pass 178
# fail 0
# cancelled 0
# skipped 1
# todo 0

$ node --test --test-reporter=tap plugin/test/touches-relax-auto-tighten.test.mjs
ok 4 - AC5(c) — relax_halted:true ⇒ live 下本可放宽的候选被滤掉；负控制：清成 false ⇒ 同一候选被放宽
# tests 10
# pass 10
# fail 0

$ npx tsc --noEmit -p tsconfig.json
# exit 0（无输出）

$ node --experimental-strip-types plugin/scripts/anti-drift-touches-check.ts --task gap-ff-retry-touches-state-relaxation --worktree /data/home/yale/work/quay-worktrees/gap-ff-retry-touches-state-relaxation --merge-target develop
ANTI-DRIFT OK: task gap-ff-retry-touches-state-relaxation — 6 actual file(s), all within declared Touches (6 glob(s))

$ bash scripts/test.sh --for-task gap-ff-retry-touches-state-relaxation --allow-thin
ℹ tests 292
ℹ suites 0
ℹ pass 291
ℹ fail 0
ℹ cancelled 0
ℹ skipped 1
ℹ todo 0
ℹ duration_ms 35891.819179
tmp-root-telemetry: root=/tmp/quay-suite-4096127-X4aGBk created=10 reaped=10 leaked=0 evaluated=true
EXIT=0
```

## Touches

- plugin/scripts/driver-filters.ts
- plugin/scripts/worker-driver.ts
- plugin/test/touches-relax-live-predicate.test.mjs
- plugin/test/worker-driver.test.mjs
- plugin/test/touches-relax-auto-tighten.test.mjs
- tasks/gap-ff-retry-touches-state-relaxation.md

## Dark Axis

该轴仍暗，理由：本改动复用现有 attempt/branch 读数并给既有 live predicate 增加受约束的准入来源；不新增
模块间 import 边、不新增包依赖、不改 `off/shadow` 默认行为、consumer 配置、suite 并发或资源上限，
L_D/L_G 的依赖图与环结构不变，故无可采的数值读数。

## Blocker

**2026-12-14T04:22:18.049Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: 闸关 ⇒ 同一候选被放宽、保留（实得 kept=[]，blockedBy=overlap-shared） [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/touches-relax-auto-tighten.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：819b59ad-70ff-4199-894f-bafc3a347e3f
