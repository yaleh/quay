---
id: gap-develop-baseline-fix-20261220t0545z
title: develop 基线连续 3 次非 clean（57 分钟，reds）—— 修基线，别让 baseline-red-exempt 继续照常落地
status: ready
labels:
  - gap
  - priority:p1
parent: null
children: []
extra:
  kind: develop-red-priority
  develop: ddfe084fb11e0de74ff9eb244d21fc8286f1f5a4
  nonCleanSince: 2026-12-20T05:45:38.000Z
  consecutiveNonClean: 3
  ageMinutes: 57
  state: reds
---
## Finding
develop 基线已经连续 **3** 次求值非 clean（起点 `2026-12-20T05:45:38.000Z`，年龄 57 分钟；state=reds）。
阈值 `consecutiveNonClean >= 3` 或 `ageMinutes >= 60` 已越线（命中：consecutiveNonClean）。
这份记录由 `worker-driver.ts --mechanical-fan-in` 在写入 `.quay/develop-red-set.json` 时机械产生 —— 同一个机制此前会在 develop 自己红着的时候**照常**以 baseline-red-exempt 落地其它任务，而没有任何优先修信号（`gap-develop-red-set-no-priority-signal` 的 4 小时窗口）。

当前记录的 develop 红文件（develop=ddfe084fb11e0de74ff9eb244d21fc8286f1f5a4，evaluatedAt=2026-12-20T06:43:33.533Z）：
- `plugin/test/throughput-ab.test.mjs::(e9) experiments: the TEN REAL artifacts in this repo all project to a disposition (硬规则 4 推论三 — not a fixture-only predicate)` (files: plugin/test/throughput-ab.test.mjs; firstSeen 2026-12-20T06:20:46.388Z)

## Requested action
修掉 develop 基线：要么让上面列出的红测试在 develop 上变绿（改代码 / 改成正确断言），要么修好基线评估本身（`not-evaluated` 的成因见上方）。修好之后的下一次真实求值会把 `.quay/develop-red-set.json` 写成`state: "clean"` 且 `consecutiveNonClean: 0`，本优先信号随之消失。
⛔ 不要为同一连续段再立第二条任务：载体在 `prioritySignal.taskId` 里记住这一条，重复的轮次只会写 `already-filed`。

## 根因与修复（worker 落地记录）
红**不是** artifact 缺失、也不是实验读数变了，而是 **carrier 解析口径与 AC-967 的判据分叉**（硬规则 3b：一个「读错对象」的判定，其红与「真的没锚定」同形）。

根因链（每一环都有本轮读数）：
1. `(e9)` 断言每条实验 AC 的 `carrierStatus === "done"`；它读到的是 `buildExperiments()` 的输出。
2. `buildExperiments()` 原来按 `taskFacts.filter(goalAc === ac).sort(id)` 取 **`carriers[0]`**（字母序第一个），再要求**它**是 `done`。
3. 但 `goal_ac` 是**多任务共享**的：实测十条实验 AC 里 **5 条**有 ≥2 个声明者（AC-958/959/960/964/966）。其中 **3 条**的字母序第一个是尚未落地的后续任务 ⇒ `carrierStatus` 读成 `todo`：
   - AC-959：`gap-prompt-selector-realworld`(todo) < `gap-selector-fastpath-deterministic-replay`(done)
   - AC-960：`gap-early-gate-net-benefit`(todo) < `gap-early-gate-ratchet-import-boundary`(done)
   - AC-966：`gap-meta-cost-decomposition`(todo) < `gap-meta-incremental-finding-fingerprint`(done)
   另两条（AC-958 / AC-964）只是**字母序运气**排到了 done 的声明者 —— 这份运气不是判据。
4. **判据正本不是排序**：AC-967 的 criterion 写的是 `linked.some(t => field(t,'status') === 'done')`（「至少一个 done 载体」）；`plugin/scripts/goal-driver.ts:608-617` 的 `acCarrierGate()` 同样以 `linked.some(t => t.status === DONE)` 判 `backed`。只有 `throughput-ab.ts` 这一处把「锚定」实现成了「首个声明者 done」。

修法（任务体允许的「改代码 / 改成正确断言」）：让 producer 与 AC-967 / `acCarrierGate` 同口径——载体选 **done 的声明者**优先（`declaredCarriers.find(done) ?? declaredCarriers[0]`），因此 `carrierTaskId` 指向真正锚定读数的那个任务；没有 done 声明者时退回字典序第一条并保留它**真实**的 status（`(e8)` 的 `ready` 负控不被读成 done）。

**并发事实（必须记录，⛔ 不据为己有）**：`plugin/scripts/throughput-ab.ts` 的同一处修复在 **`ce47d83e4`（2026-12-20 14:30:51 +0800，`gap-meta-runcoldstartcarrierround` 的 worker）** 上**先**落地并在本轮 merge develop 时进入本分支；本 worker 独立推导出同一根因与同一修法（见下方负控），merge 冲突时**采用 develop 侧实现**（本分支对该文件只剩一行解释性注释），并把本任务独有的**回归测试 `(e9b)`** 作为净增量。红集当时仍红的原因是**时间**而非判据：记录里的 `develop=ddfe084fb`（14:40）**不含** `ce47d83e4`（`git merge-base --is-ancestor ce47d83e4 ddfe084fb` ⇒ false），修复当时还没到 develop。

**兄弟实例（硬规则 5b）**：`carriers[0]` 这种「取第一个」在 `throughput-ab.ts` 里只此一处；同文件其余 `goalAc` 使用点只有 `readTaskFactsSync()` 的字段读取（`:2076`）与 reason token（`:329`），不含载体选择。仓库内其它 `goalAc` 消费者（`goal-driver.ts` 的 `acCarrierGate`、`goal-filing-chain-audit.ts`）本来就是 `some(done)` / 「任一 done 即 backed」口径，无需改。

## Touches
- tasks/gap-develop-baseline-fix-20261220t0545z.md
- plugin/test/throughput-ab.test.mjs
- plugin/scripts/throughput-ab.ts

## AC（draft）
- [x] `node --test <上面列出的红文件>` 在 develop 上全绿（待本任务）
- [ ] `.quay/develop-red-set.json` 的下一次真实求值写出 `state: "clean"` 且 `consecutiveNonClean: 0`（待外部）

## DoD（draft）
- [ ] 真实落地：上面那次真实求值发生在修复提交之后，且本任务的优先信号不再越线（待外部）

## Evidence
本轮读数（worktree `gap-develop-baseline-fix-20261220t0545z`，fork point = develop `a7487bced`；收尾时 HEAD 已 merge develop 到 `f4813f7c`，其间依次 merge 过 `54a8b4dc4` / `82a21cc5b`）：

- **A（修复前，负控）**：`git stash push -- plugin/scripts/throughput-ab.ts` 后
  `node --test --test-name-pattern="e9" plugin/test/throughput-ab.test.mjs` ⇒
  `✖ (e9) … AC-959: its goal_ac carrier task must be done for AC-967 / 'todo' !== 'done'`，与 develop 红集记录的失败逐字一致。
- **B（修复后）**：同一命令 ⇒ `✔ (e9)`；`node --test plugin/test/throughput-ab.test.mjs` ⇒
  `ℹ tests 71 / ℹ pass 71 / ℹ fail 0`。
- **新增回归（同测试内对照，硬规则 4 推论三）**：`(e9b)` 在 fixture 里插一个**字母序更靠前**的 `todo` 声明者
  （`aaa-second-claimant` < `carrier-ac-959`），断言块仍 `evaluated:true`、`carrierTaskId === "carrier-ac-959"`、
  `notEvaluated` 为空。负控下 `(e9b)` 同样红（`'todo' !== 'done'`）⇒ 该断言不是恒真。
- **merge develop 后（最终树，含 `f4813f7c`）**：`node --test --test-name-pattern="e8|e9"` ⇒ `✔ e8 / ✔ e9 / ✔ e9b`（3/3）；
  最终树上 `git diff develop -- plugin/scripts/throughput-ab.ts` 只剩一行注释（实现 = develop 的 `ce47d83e4`）。
- **scoped 门（与 fan-in 逐字相同，跑在最终树上）**：`scripts/test.sh --for-task gap-develop-baseline-fix-20261220t0545z --allow-thin`
  ⇒ `EXIT=0`，`ℹ tests 71 / ℹ pass 71 / ℹ fail 0`；同树早一轮 `worker-driver.ts --verify-run` ⇒
  `{"exitCode":0,"classification":"green","mustFix":[],"baselineRed":[]}`。
  （首轮 `--verify-run` 读到 `not-evaluated / no-failing-lines-in-suite-log`，成因是 worktree 缺预构建 dist（`PREBUILT_DIST_MISSING`, exit 3）——
  这是**仪器缺件**不是红；按 `scripts/test.sh` 自报的三条命令在 worktree 内构建后重跑，才得到上面的 green。）
- **判据正本对照**：AC-967 criterion 的 `linked.some(status==='done')`、`goal-driver.ts:608-617` `acCarrierGate()`
  的 `linked.some(...DONE)` —— 本次修法把 producer 对齐到既有正本，不是新造口径。

未取读数：`.quay/develop-red-set.json` 的下一次真实求值由 fan-in 之后的 `worker-driver.ts --mechanical-fan-in` 写；
per-task worker 结构上不产生该读数（见 AC2 / DoD 的 `（待外部）`）。

## ADR-007 暗轴
- 该轴仍暗,理由:本任务净增一条同测试内回归、并对 `throughput-ab.ts` 只保留一行注释（实现由 develop 的 `ce47d83e4` 提供），未新增/删除模块、未改 import 图或包边界，因此没有可测的 L_D/L_G 增量。
