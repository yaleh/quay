---
id: gap-goal-merge-retry-cap-cause-aware
title: goal-merge 重试预算按成因分类：环境性红不计入 cap，内容性红才计
status: needs-human
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
## Proposal

**缺陷**：goal-merge 的重试预算（`cap = 3`，same-signature）把**环境性红**与**内容性红**同权计入。今天 GOAL-927 用掉的 3 次 cap 里没有一次是内容缺陷：`suite :: FINAL state=red reason=aborted`（根因是 `full-suite-state.json` 的 `notEvaluated: leaked-processes (2)`）、锁等待导致的 abort、以及修复前的 `PREBUILT_DIST_MISSING exit=3`。结果 `capped:true` 把并入直接停死，只能靠人重新发请求。

**实测基线（2027-01-02）**：`goal-merge-result` 历史 77 条中 landed 10 / red 66；red 的 step 分布 = `suite` 61 / `merge-conflict` 4 / `ff` 1；最后一次 landed 是 2026-10-30（GOAL-912）。本次会话内 GOAL-927 的连续红签名依次为 `suite :: … aborted … exit=3`、`merge-conflict :: … capability-catalog-declarations.json`、`suite :: ✖ RATCHET 2 …`、`suite :: … aborted … exit=0`，其中前两条与最后一条都不是「这棵树有缺陷」。

**拟改法**：在重试签名生成处（`plugin/scripts/worker-fan-in.ts` 的 `parseFailureSignatures` / `signatureKey` 与 `packages/quay/src/goal-merge.ts` 的 retry 状态）加一层**成因分类**：
- `environmental`（不计入 cap，只落痕）：`leaked-processes`、锁等待/单飞行 abort、resource-gate WAIT、`PREBUILT_DIST_MISSING`、无测试产出的 aborted；
- `content`（计入 cap）：`merge-conflict`、`typecheck`、测试失败、`build-dist` 真失败。

⛔ 不放松内容性的预算：内容红仍 cap=3 并把 goal 停成 needs-human 候选。

<!-- dedup-ref -->
相关但不同机制：`gap-ac133-driver-regate-and-retry-cap`（done，任务是「驱动重跑同一个闸 + 失败上限 needs-human」）与本条的「按成因分类计数」不是同一机制；`gap-goal-branch-unmerged-goal-927`（ready）是特定分支的载体任务。判定 **separate**。

## Acceptance Criteria

- [x] 分类函数对今天 4 条逐字签名分别返回 `environmental/environmental/content/content` 或 `environmental/content/...` 的可核清单（读数：一条命令打印 `签名 → 分类` 的 4 行，逐行与 `.quay/gate-events.jsonl` 的 `gate:"goal-merge-result"` 原文对照）— E1
- [x] 注入 3 次环境红 + 1 次内容红后，`pendingGoalMerges()` 里该 goal 的 `retry.attempts = 1` 且 `capped = false`（读数：`--json` 输出该字段）— E2
- [x] 注入 3 次内容红后 `retry.capped = true`，且 `stalledGoalMerges()` 点名该 goal（读数同上一命令）— E3
- [x] 环境红的每一次仍然**落痕**（不静默）：`goal-merge-result` 与 retry 状态里都能读到 `cause: "environmental"`（⛔ 不是丢弃）— E4

## Definition of Done

真实台账上出现一次「环境红之后仍保有重试预算」的连续记录（≥2 条 `goal-merge-result`，前 environmental 后 content），且 `capped: true` 只在同一 tip 上内容红达 3 次时出现；两者都可从 `.quay/gate-events.jsonl` 与 `pendingGoalMerges()` 读数复核。

## Touches

- plugin/scripts/worker-fan-in.ts
- packages/quay/src/goal-merge.ts
- plugin/test/worker-fan-in.test.mjs
- packages/quay/test/goal-merge.test.mjs
- tasks/gap-goal-merge-retry-cap-cause-aware.md

## Evidence

读数脚本（worktree 内、`.quay/` gitignored）：`.quay/ac-cause/readings.mjs` →
`node --no-warnings --experimental-strip-types .quay/ac-cause/readings.mjs [<real repo root>]`，
输出存 `.quay/ac-cause/readings-output.txt`。四个 AC 各自对应输出的一节。

**E1（AC1 — 分类清单）**：§① 打印 4 行，逐字取自真实台账（均标 `GOAL-927` + 原 timestamp），每行紧跟
`逐字核对: signature-first-line == 台账 first-line → true` 与 `两入口同判 → true`：

```
1. environmental  suite :: full-suite-runner: FINAL state=red reason=aborted durationMs=<ms> exit=3
2. content        merge-conflict :: Auto-merging plugin/scripts/capability-catalog-declarations.json
3. content        suite :: ✖ RATCHET 2 — every extracted sub-surface module is < 400 lines (<ms>)
4. environmental  suite :: full-suite-runner: FINAL state=red reason=aborted durationMs=<ms> exit=0
```

实现：`classifyGoalMergeFailureCause(step, reason)`（主入口）与 `classifyGoalMergeFailureSignature(sig)`
（只有签名时的入口）——两个入口同一份判据，读数逐行核对两入口同判。**负控制**（读数同节打印）：
纯失败断言 → `content`；带 `✖` 行的 aborted blob → `content`（Proposal 的「无测试产出的 aborted」才计环境）；
未知 step → `content`（fail-closed，不可分类⛔不得换无限重试）；`acquire-*-lock` → `environmental`。测试：
`plugin/test/worker-fan-in.test.mjs`「AC1 — the four VERBATIM signatures…」。

**E2（AC2 — 3 环境 + 1 内容）**：§② `--json` 读数
`pending[0].retry = {kind:"same-signature-retry", attempts:1, environmentalAttempts:3, cause:"content", cap:3}`，
`stalled[0].retry.capped = false`。

**E3（AC3 — 3 内容）**：§③ 同一 fixture 再注入 2 条同签名内容红 ⇒ `pending: []` 且
`stalled = [{goalId:"GOAL-950", retry:{attempts:3, environmentalAttempts:3, cause:"content", cap:3, capped:true}}]`。
同节负控制：同一台账在 `sameSignatureRetryCap:10` 下仍 pending ⇒ 决定输入是 cap 而不是别的什么；
且 cap 之后再注入一条环境红仍然 `capped:true`（环境红⛔不退还已用尽的预算）。

**E4（AC4 — 落痕不静默）**：§④ 真实 `runGoalMergeFanIn`（注入 anti-drift 命令造成红）写出的
`goal-merge-result` 事件：环境臂 `payload.cause="environmental"`（原文 `reason=aborted … exit=3` 同时保留），
内容臂 `payload.cause="content"`；`stalledGoalMerges().retry` 同时可读
`{cause:"content", environmentalAttempts:1}`。写侧在 `red()` 一处统一盖章（同一分类函数），
读侧（预算计数）由同一函数派生 ⇒ 记录与预算不可能各说各话；旧事件（无 `cause` 字段）仍按其
`step/reason` 正确分类。

**DoD 读数**：§⑤ 对真实台账（按 `gate === "goal-merge-result"` 精确计数 **111** 条；⚠️ 字符串出现 249 次，
其余 138 条是别的 gate 的 payload 里提到它——关键词数不是记录数）：
- 同一 goal 同一 tip 上「前 environmental → 后 content」的**连续对 6 对**（例：`GOAL-927` tip `04f3a2a5`：
  `2027-01-01T17:28:32Z` aborted(env) → `17:29:54Z` merge-conflict(content)），即「环境红之后仍保有重试预算」；
  逐条样例在 §⑤ 打印。
- 旧（成因不分类）规则会 cap、而内容红计数 < 3 的 goal+tip 记录点 **37** 个；新规则下
  「内容红 < 3 却 capped」的点 **0** 个 ⇒ `capped:true` 只在同 tip 内容红达 3 次时出现。

**Falsifiability（硬规则 4 推论三）**：把分类器改成恒 `content`（在函数首行插入 `return "content"`）后重跑，
三条新测试全红（3/3 fail）；恢复后 3/3 绿。核心单测与既有 e2e 不受影响：
`packages/quay/test/goal-merge.test.mjs` 14/14、`plugin/test/worker-fan-in.test.mjs` 17/17、
`plugin/test/worker-driver.test.mjs --test-name-pattern=goal-merge` 13/13；worktree scoped 门
`scripts/test.sh --for-task gap-goal-merge-retry-cap-cause-aware --allow-thin` = 104/104 pass，exit 0。

**已知取舍（不隐藏）**：按 Proposal 的设计，环境红**永不**计入 cap，故一个持续存在的环境故障会让该 goal
每轮自动重试而不转 needs-human。`suite-capability`（未声明测试能力）被**故意**判为 `content`：它是稳定
属性而非瞬时噪声，若豁免就正好重开 cap 要关掉的无界重试。`stalledGoalMerges()` 仍逐轮报告该 goal
（`capped:false`），立案与信号不断。

## ADR-007 暗轴

- L_D 该轴仍暗,理由:本次只在 goal-merge 的重试计数里加一层成因分类（Core 一个纯函数 + 既有调用点），未新增或删除任何模块依赖边，L_D/L_C 结构不变。

## Blocker

**2027-01-02T15:04:19.648Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: suite NOT run (refused) — [full-suite-runner] SUITE-NOT-RUN branch=single-flight-refusal ts=2027-01-02T15:03:58.494Z reason="another runner is already in flight (state=running, pid=44647); re-run after it finishes" — no test was executed by this round
- run_id：wk-prod-anchor
- session_id：62a88cc9-4502-4834-a975-440018307867

## Needs-Human

**执行 2027-01-02T15:04:20.016Z — 停派终止（失败无法归因，⛔ 不再重派）**

- 阻碍原因：exited-not-landed：本轮失败已被独立证据确认为**基建事件**（subtype=refused），同一代内的基建重试预算已用尽（第二次已确认基建失败）⇒ 停止重派，⛔ 不再拿新会话撞同一堵墙。⛔ 未计入实现重试预算；人的 resolve（needs-human→ready）会开启新一代并恢复整份额度：infra budget: generation=genesis (this task has no needs-human→ready resolve event on the carrier); included=2 attempt(s); verdicts: infra-refused-exempt=2; confirmed-infra=2/1 [refused=2]; excluded-pre-reset=0; duplicate-records=0; remaining=0 — a second confirmed infrastructure failure inside the same generation parks this task instead of spending another worker session; the ordinary implementation retry budget was NOT consumed (confirmed infra failures never do), and a human resolve (needs-human→ready, kind=resolve) starts a new generation with a full budget
- 失败步/判词：step=suite: suite NOT run (refused) — [full-suite-runner] SUITE-NOT-RUN branch=single-flight-refusal ts=2027-01-02T15:03:58.494Z reason="another runner is already in flight (state=running, pid=44647); re-run after it finishes" — no test was executed by this round
- run_id：wk-prod-anchor
- session_id：62a88cc9-4502-4834-a975-440018307867
- suite 日志：/data/home/yale/work/quay/.quay/fan-in-suite-gap-goal-merge-retry-cap-cause-aware~wk-prod-anchor~1798901343131-411211.log
- fan-in 日志：/data/home/yale/work/quay/.quay/fan-in-gap-goal-merge-retry-cap-cause-aware-wk-prod-anchor.log
