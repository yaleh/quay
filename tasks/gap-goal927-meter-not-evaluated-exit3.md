---
id: gap-goal927-meter-not-evaluated-exit3
title: GOAL-927 的验收计量器把「无法评估」映到 exit 2，而 gate 只把 exit 3 读成 not-evaluated ⇒ 不可测的
  shipped 臂被记成一条被违反的需求；改为 exit 3 并同步同族断言
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-927
depends_on: []
goal_ac: AC-1062
---
**type:** plan

## Proposal

**结论（2026-12-25 实读，goal criterion worktree `/home/yale/work/quay-worktrees/goal-GOAL-927`）**：GOAL-927 的五臂计量器 `scripts/analysis/goal927-branch-model-acceptance.mjs` 用 **exit 2** 表达「not-evaluated」，而 gate 的退出码词汇（`packages/quay/src/core/acceptance-runner.ts` 的 `verdictFromAcceptance`）**只把 exit 3 读成 not-evaluated**，exit 2 落进「acceptance failed」。后果不是风格问题：一个自己打印 `NOT-EVALUATED … 3 not-evaluated` 的臂被记成一条被违反的需求——AC-1056 连续 19 轮 `verdict=fail`；AC-1062 自己在本树的 gate 事件原文就是 `acceptance failed (exit 1) — UNMET: the shipped arm judged 3 arm(s) not-evaluated but exited 2 — the goal gate resolves only exit 3 as not-evaluated, so an unmeasurable arm is recorded as a violated requirement`（`evaluationRoot`=`/home/yale/work/quay-worktrees/goal-GOAL-927`）。

要改的映射点（goal/GOAL-927 上的行号）：header `:32`（`Exit: 0 = pass · 1 = red · 2 = not-evaluated / usage error / unknown arm`）、`summarizeArm` `:546`（`state: "not-evaluated", exitCode: 2`）、`armExitCode` `:1959`（兜底 `return 2`）、未知臂两条（`runArm` 报告 `:1726`、CLI `:1993`）、`parseArgs.error` `:1965`、无 mode `:1968`、`--check` 缺 `--report` `:2023`、报告不可读 `:2031`、未处理 mode `:2069`，以及 self-test 红时 `--baseline` 的拒绝 `:2011`（那也不是一次完成的判定）。

**同族实例（硬规则 5b，同一载体/同族，不是只修被报出来那一处）**：`plugin/test/goal927-shipped-branch-model.test.mjs:222`（live 缺包必须 exit 2）、`:117`（对**冻结** `docs/evidence/goal927/shipped-entry.json` 的 `missingPrebuilt.exit=2` 断言）、`packages/quay/test/goal927-branch-model-meter.test.mjs:95` 与 `:127`（`[0,1,2]` 白名单）、`:153`（未知臂 exit 2）、`scripts/analysis/goal927-shipped-flow.mjs:416`（build 阶段负控期望 meter exit 2）与其自身 header `:40` 的 `2 = not-evaluated` 约定（返回点 `:1406`/`:1430`）。⛔ 冻结记录（`docs/evidence/goal927/acceptance-baseline.*`、`independent-audit.json`、`shipped-entry.json` 的实测值）是**历史读数**，不改写；要改的是「当前机件应为 2」这一主张。

<!-- dedup-ref --> 追溯（非前置、不阻塞）：`gap-branch-model-acceptance-carrier`（T0 交付计量器，done）与 `gap-branch-model-shipped-entry-e2e`（T5 shipped 臂，done）是同一区域的既有任务；本任务不重开它们——它们交付矩阵/场景与交付链，本任务只改「无法评估」的退出码词汇。机制去重：`grep -l '^goal_ac: AC-1062' tasks/*.md` 无命中；无开放任务命名该机制。

粒度：`node --experimental-strip-types plugin/scripts/task-granularity-advice.ts --touches scripts/analysis/goal927-branch-model-acceptance.mjs --touches packages/quay/test/goal927-branch-model-meter.test.mjs --touches plugin/test/goal927-shipped-branch-model.test.mjs --touches scripts/analysis/goal927-shipped-flow.mjs --json` 得 `peers: []`（`mentions` 仅 `gap-ac1061-owner-declares-wrong-goal-ac`，只提到 meter 路径、Touches 不重叠）⇒ 保持独立，不合并。

## Plan

1. **单一映射**：`0` 仅当本次运行的全部场景都被判定且全 pass；`1` 仅当有具名产品反例（也是完成的判定）；其余一切（not-evaluated 行、未知臂、用法错误、报告不可读、未处理 mode、self-test 红而拒绝产出基线）统一 `3`。进程退出码与报告里的 `result.exitCode` 必须同源（同一映射函数），header/usage 文档同步改写，⛔ 不留把 not-evaluated 映到 2 的点。
2. **self-test 断言映射本身，而不是只改字面量**：为「not-evaluated summary ⇒ `armExitCode` 3」「pass ⇒ 0」「red ⇒ 1」「未知臂 ⇒ 3」各加一条具名检查，并让缺包 shipped 负控同时断言 `exitCode===3`；`--self-test` 仍 exit 0 且检查数上升（原 62）。
3. **消费侧同落地**：meter 测试 `[0,1,2]`→`[0,1,3]`、未知臂→3；shipped 测试的 live 缺包控制→3，并在同一 suite 内把 `:117` 明确标注为**冻结记录的 pre-AC-1062 生产者时代**读数（记录其 `identity.code.head`），⛔ 不改写该记录、也⛔不把它表述为当前机件的契约；shipped-flow 的 build 阶段负控期望 3，且 flow 自身的 not-evaluated 退出码一并改为 3（header + 返回点）。
4. **在判据实际会读的那棵树上验证**：先在任务 worktree HEAD（即将落地的字节）跑 AC-1062 的 criterion 原文 → exit 0 且打印 `{"arm":"shipped","exit":3,"notEvaluatedArms":3}`；再做一次**显式真实 build**（`node scripts/analysis/goal927-shipped-flow.mjs --stage build`；⛔ 不在测试/自动套件内 build）后重跑同一 criterion → 仍 exit 0（此时 `notEvaluatedArms:0`，meter exit 0 或 1），证明判据不是靠「恒 3」变绿。
5. **落地**：任务经正常 fan-in 落回 `goal/GOAL-927`（`goal_ac: AC-1062` 派生的 merge target）；goal driver 的 `ensureGoalCriterionWorktree` 把判据 worktree 刷到该 tip 后，在其上再跑一次 criterion，并让 AC-1056 的一次 goal-gate 读数从 `fail` 变 `not-evaluated`（映射由既有 `verdictFromAcceptance` 提供，⛔ 不新造第二套映射）。
6. **边界**：只动本任务 Touches 的文件；⛔ 不改写历史证据值、⛔ 不在测试/自动套件内 build、⛔ 不碰其它任务文件、⛔ 不改分支模型产品实现（T1–T5 的落点）。

## Acceptance Criteria

- [ ] AC1 映射单一且可查：`node scripts/analysis/goal927-branch-model-acceptance.mjs --self-test` exit 0，且新增具名检查覆盖 not-evaluated⇒3、pass⇒0、red⇒1、未知臂⇒3；`grep -nE 'exitCode: 2|return 2' scripts/analysis/goal927-branch-model-acceptance.mjs` 命中数 0，**并附该谓词在改动前字节上的干跑命中 ≥6**（零计数必须配已知为真样本，硬规则 2）。贴原始 stdout 与退出码。
- [ ] AC2 真实读数（prebuilt 缺席的树，即 gate 的实际评价根形态）：`node scripts/analysis/goal927-branch-model-acceptance.mjs --arm shipped; echo $?` → `3`，stdout 含 `NOT-EVALUATED`、`missing-prebuilt` 与 `3 not-evaluated`；`--arm not-an-arm` → 3；无参 → 3；`--check --report /nonexistent` → 3。每条贴原始输出与 `$?`。
- [ ] AC3 判据两向都成立：把 AC-1062 的 criterion 原文在任务 worktree HEAD 跑 → **exit 0** 且打印 `{"arm":"shipped","exit":3,"notEvaluatedArms":3}`；显式真实 build 之后同一 criterion 仍 exit 0（`notEvaluatedArms:0`，meter exit 0 或 1）。两向读数都贴（只证「缺包 exit 3」会让判据靠恒 3 变绿，不是证据）。
- [ ] AC4 同族无「当前机件为 2」的残留主张：对 meter 测试 / shipped 测试 / shipped-flow 跑 `grep -nE 'exit 2|status, 2|\[0, 1, 2\]'`，逐条给出处置——meter 测试 `[0,1,3]` 且未知臂 3；shipped 测试 live 控制 3；flow 负控 3；`:117` 的 `2` 保留但带冻结记录 producer HEAD 标注。贴命中数与逐条处置。
- [ ] AC5 限定套件绿：`bash scripts/test.sh packages/quay/test/goal927-branch-model-meter.test.mjs` exit 0，且显式 build 之后 `bash scripts/test.sh plugin/test/goal927-shipped-branch-model.test.mjs` exit 0。贴两条的退出码与尾部摘要（build 只作为其之前的显式步骤跑过一次，测试内零 build）。
- [ ] AC6 落地后判据 worktree 的 HEAD 等于 `goal/GOAL-927` tip，criterion 在该树 exit 0，且 AC-1056 的一次 goal-gate 读数为 `not-evaluated`（不再 `fail`）；贴两行读数与该 worktree 的 HEAD sha（待外部）。

## DoD

- 落地到 `goal/GOAL-927`（正常 fan-in），且 AC-1062 的判据在 goal driver 实际评估的那棵树上 exit 0——GOAL-927 的「验收计量器以本仓库退出码词汇表达无法评估」成为可执行事实，而非文档声明。
- 一个无法评估的 shipped 臂在 goal gate 账本上读 `not-evaluated`，不再被记成一条被违反的需求；`0/1` 只出现在完成的判定（全 pass / 具名产品反例）上，且由「真实缺包运行」与「真实 build 后运行」两向读数共同证明。
- 同族实例（meter 测试、shipped 测试、shipped-flow 负控与自身退出码）全部与新词汇一致；历史证据载体原样保留并标注其生产者时代，没有被「顺手刷新」成与事实不符。
- 实现、自身测试与真实运行读数都在 goal 分支可核；⛔ 没有在测试/自动套件里 build，⛔ 没有改写其它任务文件或历史证据值，⛔ 没有动 T1–T5 的产品实现。

## Touches

- scripts/analysis/goal927-branch-model-acceptance.mjs (new)
- scripts/analysis/goal927-shipped-flow.mjs (new)
- packages/quay/test/goal927-branch-model-meter.test.mjs (new)
- plugin/test/goal927-shipped-branch-model.test.mjs (new)
- tasks/gap-goal927-meter-not-evaluated-exit3.md

**前四条为什么标 `(new)`**：这四个文件**确实存在，但只在 `goal/GOAL-927` 上**（`git ls-tree goal/GOAL-927 -- <path>` 有；`author`/`develop` 无）。本任务 `goal_ac: AC-1062` ⇒ 派发 worktree 从 `goal/GOAL-927` 分叉（`resolveTaskMergeTarget`），四文件在那里都在场，本任务只改它们、⛔ 不新建任何文件。`(new)` 是迁就晋升闸的**读根**：`ready-pool-check.ts` 的 `touchesResolve` 用 canonical checkout 的工作树做 `fs.existsSync`（`checkTouchesResolve(task.body, root)`），那棵树在 develop 线上、看不见 goal 分支产物 ⇒ 不加标注即被记成 `majorityMissing`（4/5 missing）。⛔ 不改晋升判据；「goal 分支产物对 admission 读根不可见」是独立的机制缺口，本任务不修、不据此放宽任何判据。

## Blocker

**2026-12-24T22:58:34.090Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 0/6，剩余未勾 6）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
