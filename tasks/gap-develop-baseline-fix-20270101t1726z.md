---
id: gap-develop-baseline-fix-20270101t1726z
title: develop 基线连续 2 次非 clean（580 分钟，not-evaluated）—— 修基线，别让
  baseline-red-exempt 继续照常落地
status: needs-human
labels:
  - gap
  - priority:p1
parent: null
children: []
extra:
  kind: develop-red-priority
  develop: af9419d1c17b23e3094e06561e1b43e197bcb63e
  nonCleanSince: 2027-01-01T17:26:31.000Z
  consecutiveNonClean: 2
  ageMinutes: 580
  state: not-evaluated
---
## Finding

develop 基线已经连续 **2** 次求值非 clean（起点 `2027-01-01T17:26:31.000Z`，年龄 580 分钟；state=not-evaluated (task-side-signatures-unevaluable: no runnable failing-file set: suite-log-unreadable)）。
阈值 `consecutiveNonClean >= 3` 或 `ageMinutes >= 60` 已越线（命中：ageMinutes）。
这份记录由 `worker-driver.ts --mechanical-fan-in` 在写入 `.quay/develop-red-set.json` 时机械产生 —— 同一个机制此前会在 develop 自己红着的时候**照常**以 baseline-red-exempt 落地其它任务，而没有任何优先修信号（`gap-develop-red-set-no-priority-signal` 的 4 小时窗口）。

当前记录的 develop 红文件（develop=af9419d1c17b23e3094e06561e1b43e197bcb63e，evaluatedAt=2027-01-02T03:06:46.269Z）：
- (载体里没有已记录的红文件：本轮是 `not-evaluated`，基线评估本身没跑成)

## Requested action

修掉 develop 基线：要么让上面列出的红测试在 develop 上变绿（改代码 / 改成正确断言），要么修好基线评估本身（`not-evaluated` 的成因见上方）。修好之后的下一次真实求值会把 `.quay/develop-red-set.json` 写成`state: "clean"` 且 `consecutiveNonClean: 0`，本优先信号随之消失。
⛔ 不要为同一连续段再立第二条任务：载体在 `prioritySignal.taskId` 里记住这一条，重复的轮次只会写 `already-filed`。

## 根因与修复（worker 落地记录）

**根因（`.quay/fan-in-step-trace.jsonl` 逐字读数，本任务被立案的那一轮）**：
`runId=fm-gap-domain-history-counts-drop-refs-1798858589645` 的 `suite-end` @`2027-01-02T03:06:46.268Z` 是 `{exit:null, ok:false, reason:"suite red", durationMs:105138}` —— suite 进程**没有退出码**且**日志为空**（同刻 `rerun` = `rerun-not-evaluated: suite-log-unreadable`，`durationMs:0`）。即：这一轮**没有产生任何判定**。但 `runBaselineEquivalence` 把「空日志」折进 `task-side-signatures-unevaluable`（那个 token 的含义是「**有**失败行却归因不出」），而 `markDevelopRedNotEvaluated` 对该 token 走 `advanceDevelopRedReading`（+1）⇒ 连续段 `1 → 2`、年龄 580 分钟 ⇒ `ageMinutes` 臂越线且该 token 不在抑制集内 ⇒ 立出本任务，而任务里的红文件清单**是空的**（没有红可修）。
连续段的另一半（`nonCleanSince=2027-01-01T17:26:31.000Z` 的那 1 次）同样来自一次没有任何 develop 观测的轮次（绿轮）。⇒ 这条「连续非 clean」整段都不是 develop 的观测。

**修法（三半，缺一不可）**：
1. **独立成因** `no-suite-log`：没有结论的轮次不再借用「有失败行却归因不出」的 token（两种世界不得共用取值，硬规则 3b）；
2. **连续段轴**：`no-suite-log` 与 `no-task-side-failures` 同族 —— **原样沿用**（⛔ 不 +1、⛔ 不归零），因为这一轮没有观测 develop；
3. **优先轴**：零已知红时以**独立 token** `no-conclusion-round` 抑制判定（没有可修对象）；⛔ 不外溢（`oom-killed` / `task-side-signatures-unevaluable` 仍越线、`no-suite-log` 带已知红仍越线）。

**修复后载体仍然是 `not-evaluated` 且连续段仍是 2 —— 这是正确的**（develop 自那次真实求值之后就没被重新测量过）；本任务改的是「一次**什么都没测到**的轮次不得把这条轴推过阈值」，⛔ 不是伪造一次 `clean`（硬规则 3b/4b）。

## Evidence

- **EV1（正臂，生产复放）**：以本任务立案时的生产载体逐字为前态（`state:not-evaluated` / `reasonKind:no-observation-on-green-round` / `reds:[]` / `reading.consecutiveNonClean:2` / `nonCleanSince:2027-01-01T17:26:31.000Z`），投递那一轮的真实观测形状（`reasonKind:no-suite-log` @`2027-01-02T03:06:46.269Z`）⇒ 落盘 `consecutiveNonClean` 仍为 **2**（原样沿用）、`nonCleanSince` 保持、`prioritySignal.suppressed:"no-conclusion-round"` ∧ `crossed:false` ∧ `action:"none"` ∧ `taskId:null`、filer 调用次数 **0**。判据：`plugin/test/develop-red-set.test.mjs` 的 `AC1 (production replay) — the no-conclusion round CARRIES the streak…`。
- **EV2（负控 A，抑制不得外溢）**：**同一**载体、**同一**时刻、**同样**零已知红，只把 token 换回 `task-side-signatures-unevaluable`（真正的「有失败行却归因不出」）⇒ 连续段 **2 → 3**、`suppressed:null`、`crossed:true`、`triggeredBy:["consecutiveNonClean","ageMinutes"]`、`action:"filed"`、filer **1** 次。即：升级信号对「读不懂的输入」**仍然有效**，被抑制的只是「这一轮没有结论」。判据：`AC1 (negative control A) — an UNREADABLE task-side reading still ADVANCES and still crosses`。
- **EV3（负控 B，带已知红不抑制）**：`no-suite-log` + `knownReds:1` ⇒ `suppressed:null` ∧ `crossed:true`（年龄臂）；`knownReds:0` ⇒ `suppressed:"no-conclusion-round"` ∧ `crossed:false` ∧ `triggeredBy:[]`。判据：`AC1 (negative control B) — no-suite-log with a KNOWN red still crosses`。
- **EV4（token 分离 + 读侧）**：`no-suite-log` 与 `task-side-signatures-unevaluable` 落盘互不相等且都能被载体读回；`--develop-red-reading` 对含新 token 的载体输出 `state:"not-evaluated"` / `reds:0` / `crossed:false` / `suppressed:"no-conclusion-round"`（实测 stdout 逐字：`{"state":"not-evaluated","reds":0,"reasonKind":"no-suite-log","crossed":false,"suppressed":"no-conclusion-round",…}`）。判据：`AC1 (token split) …` 用例 + 上述 CLI 读数。
- **EV5（e2e，真实 fan-in 路径）**：`runMechanicalFanIn` 的 suite 命令**只输出空行并 exit 1**（生产形态：进程无输出即死）⇒ `failedTestFiles.reason:"suite-log-unreadable"`、`baselineEquivalence.developRedObservation.reasonKind:"no-suite-log"`，且**不等于** `task-side-signatures-unevaluable`。判据：`AC1 (e2e) — a fan-in whose suite emits NO log reports no-suite-log`。
- **EV6（能取假：负控把改动撤掉必须变红）**：`git show HEAD~1:plugin/scripts/worker-fan-in.ts > plugin/scripts/worker-fan-in.ts`（只撤源码、留新测试）⇒ 三条新用例 **全红**，其中生产复放那条逐字报 `AssertionError: a no-conclusion round must not advance the streak (it was 1→2 in production) / 3 !== 2`；恢复改动后 `node --test plugin/test/develop-red-set.test.mjs` ⇒ `tests 54 / pass 54 / fail 0`。完整套件读数（带修复）：`ℹ tests 54 ℹ pass 54 ℹ fail 0`（WALL≈10.1s）。
- **EV7（回归面）**：`plugin/test/worker-fan-in-baseline-red.test.mjs` ⇒ `tests 43 / pass 43 / fail 0`（A/B 的既有夹具与 `rerun-env` 两臂 e2e 不受影响）。
- **EV8（scoped 门，与 driver 的 fan-in 同一条命令）**：`bash scripts/test.sh --for-task gap-develop-baseline-fix-20270101t1726z --allow-thin` ⇒ **exit 0**（本 worktree 先按 `PREBUILT_DIST_MISSING` 的提示跑了真实 build 步骤产出 `packages/*/dist`，该产物 gitignored、不进提交）。

## 已量化但未修（⛔ 不据为己有，留给下一轮）

同一条原则（**没有观测 develop 的轮次不得单独把「develop 红太久」推过阈值**）在同一个载体里还有**第三个**适用点未修：`no-task-side-failures`（suite 红但**不是**测试级失败：静态闸红 / 被拒轮次）在连续段轴上已经**原样沿用**（2026-12-14 已修），但它**不在抑制集内** ⇒ 零已知红 + 年龄 ≥ 60 分钟时它**仍会**越线立出一条红文件清单为空的基线修复任务（与本任务被立案的形态同族，只是 token 不同）。本轮不改它的理由：它是「红轮但非测试级」这一独立世界，修它需要它**自己的**抑制 token（⛔ 三个世界不得共用取值，硬规则 3b），属于独立裁定面；本任务只收窄被报出来的那一格并保住负控。⇒ 若再现，按 `gap-develop-baseline-fix-*` 立一条以 `no-task-side-failures` 为对象的任务。

## ADR-007 暗轴

该轴仍暗,理由:本任务只在既有两个闭集里各加一个 token（`DevelopRedReasonKind` 的 `no-suite-log`、`DevelopRedPrioritySuppression` 的 `no-conclusion-round`）并改一条 `if` 的归属，没有新增/删除模块、没有改动任何 import 边，`packages/` 的依赖结构与 goal 结构逐字未动 ⇒ 没有可测的 L_D/L_G 增量。

## Touches

- tasks/gap-develop-baseline-fix-20270101t1726z.md
- plugin/scripts/worker-fan-in.ts
- plugin/test/develop-red-set.test.mjs

## AC（draft）

- [x] 修好基线评估本身（请求动作第二臂）：一轮**没有结论**的 suite 轮次（无退出码 / 空日志）取独立成因 `no-suite-log`（⛔ 不再与「有失败行却归因不出」的 `task-side-signatures-unevaluable` 共用取值），在连续段轴上**原样沿用**（⛔ 不 +1），并在**零已知红**时以独立 token `no-conclusion-round` 抑制优先判定；⛔ 不外溢到 `oom-killed` / `task-side-signatures-unevaluable`，也 ⛔ 不抑制带已知红的轮次。判据：EV1–EV5 五条用例全绿 + EV6 负控（撤源码后三条全红、生产复放那条 `3 !== 2`）
- [ ] `.quay/develop-red-set.json` 的下一次真实求值写出 `state: "clean"` 且 `consecutiveNonClean: 0`（待外部）

## DoD（draft）

- [ ] 真实落地：上面那次真实求值发生在修复提交之后，且本任务的优先信号不再越线（待外部）

## Blocker

**2027-01-02T08:36:58.448Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: suite NOT run (refused) — [full-suite-runner] SUITE-NOT-RUN branch=single-flight-refusal ts=2027-01-02T08:36:28.259Z reason="another runner is already in flight (state=running, pid=49806); re-run after it finishes" — no test was executed by this round
- run_id：wk-prod-anchor
- session_id：f9868939-7d30-4371-8cef-008a09d07bfe

## Needs-Human

**执行 2027-01-02T08:36:58.815Z — 停派终止（失败无法归因，⛔ 不再重派）**

- 阻碍原因：exited-not-landed：本轮失败已被独立证据确认为**基建事件**（subtype=refused），同一代内的基建重试预算已用尽（第二次已确认基建失败）⇒ 停止重派，⛔ 不再拿新会话撞同一堵墙。⛔ 未计入实现重试预算；人的 resolve（needs-human→ready）会开启新一代并恢复整份额度：infra budget: generation=genesis (this task has no needs-human→ready resolve event on the carrier); included=2 attempt(s); verdicts: infra-refused-exempt=2; confirmed-infra=2/1 [refused=2]; excluded-pre-reset=0; duplicate-records=0; remaining=0 — a second confirmed infrastructure failure inside the same generation parks this task instead of spending another worker session; the ordinary implementation retry budget was NOT consumed (confirmed infra failures never do), and a human resolve (needs-human→ready, kind=resolve) starts a new generation with a full budget
- 失败步/判词：step=suite: suite NOT run (refused) — [full-suite-runner] SUITE-NOT-RUN branch=single-flight-refusal ts=2027-01-02T08:36:28.259Z reason="another runner is already in flight (state=running, pid=49806); re-run after it finishes" — no test was executed by this round
- run_id：wk-prod-anchor
- session_id：f9868939-7d30-4371-8cef-008a09d07bfe
- suite 日志：/data/home/yale/work/quay/.quay/fan-in-suite-gap-develop-baseline-fix-20270101t1726z~wk-prod-anchor~1798877901699-68d92c.log
- fan-in 日志：/data/home/yale/work/quay/.quay/fan-in-gap-develop-baseline-fix-20270101t1726z-wk-prod-anchor.log
