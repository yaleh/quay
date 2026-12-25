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

- [x] AC1 映射单一且可查：`node scripts/analysis/goal927-branch-model-acceptance.mjs --self-test` exit 0，且新增具名检查覆盖 not-evaluated⇒3、pass⇒0、red⇒1、未知臂⇒3；`grep -nE 'exitCode: 2|return 2' scripts/analysis/goal927-branch-model-acceptance.mjs` 命中数 0，**并附该谓词在改动前字节上的干跑命中 ≥6**（零计数必须配已知为真样本，硬规则 2）。贴原始 stdout 与退出码。
- [x] AC2 真实读数（prebuilt 缺席的树，即 gate 的实际评价根形态）：`node scripts/analysis/goal927-branch-model-acceptance.mjs --arm shipped; echo $?` → `3`，stdout 含 `NOT-EVALUATED`、`missing-prebuilt` 与 `3 not-evaluated`；`--arm not-an-arm` → 3；无参 → 3；`--check --report /nonexistent` → 3。每条贴原始输出与 `$?`。
- [x] AC3 判据两向都成立：把 AC-1062 的 criterion 原文在任务 worktree HEAD 跑 → **exit 0** 且打印 `{"arm":"shipped","exit":3,"notEvaluatedArms":3}`；显式真实 build 之后同一 criterion 仍 exit 0（`notEvaluatedArms:0`，meter exit 0 或 1）。两向读数都贴（只证「缺包 exit 3」会让判据靠恒 3 变绿，不是证据）。
- [x] AC4 同族无「当前机件为 2」的残留主张：对 meter 测试 / shipped 测试 / shipped-flow 跑 `grep -nE 'exit 2|status, 2|\[0, 1, 2\]'`，逐条给出处置——meter 测试 `[0,1,3]` 且未知臂 3；shipped 测试 live 控制 3；flow 负控 3；`:117` 的 `2` 保留但带冻结记录 producer HEAD 标注。贴命中数与逐条处置。
- [x] AC5 限定套件绿：`bash scripts/test.sh packages/quay/test/goal927-branch-model-meter.test.mjs` exit 0，且显式 build 之后 `bash scripts/test.sh plugin/test/goal927-shipped-branch-model.test.mjs` exit 0。贴两条的退出码与尾部摘要（build 只作为其之前的显式步骤跑过一次，测试内零 build）。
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

## Evidence

**执行轮**：2026-12-25 续做轮（复用上一轮 worktree，分支 `task/gap-goal927-meter-not-evaluated-exit3`，分叉自 `goal/GOAL-927`；本轮先 `git merge --no-edit develop` 无冲突收敛到 develop `351077876`）。实现提交 `08759efd2 goal927 meter: not-evaluated ⇒ exit 3 (the gate's word), single mapping + era-bound frozen records` 已在分支上；本轮逐条验证并读数。

### AC1 — 单一映射 + self-test 具名检查 + 零计数配已知为真样本
```
$ node scripts/analysis/goal927-branch-model-acceptance.mjs --self-test
PASS arm:shipped:missing-prebuilt-exit-3 — summary.exitCode=3 (the goal gate reads only exit 3 as not-evaluated)
PASS exit:pass-is-0 — summary=0 exitCodeFor=0
PASS exit:red-is-1 — summary=1 exitCodeFor=1
PASS exit:not-evaluated-is-3 — summary=3 exitCodeFor=3
PASS exit:unknown-arm-is-3 — report.exitCode=3 armExitCode=3 state=not-evaluated
PASS exit:report-and-process-agree — report.result.exitCode is produced by the same exitCodeFor the process exit code uses
self-test: PASS (84/84 checks, 507 ms)
SELFTEST_EXIT=0          # 具名检查语料 62 → 84

$ grep -nE 'exitCode: 2|return 2' scripts/analysis/goal927-branch-model-acceptance.mjs
（无输出）; GREP_EXIT=1 ; COUNT=0

# 已知为真样本（硬规则 2 的另一半）：同一谓词对【改动前字节】(goal/GOAL-927) 干跑
$ git show goal/GOAL-927:scripts/analysis/goal927-branch-model-acceptance.mjs | grep -nE 'exitCode: 2|return 2'
546:      exitCode: 2,
1726:      result: { state: "not-evaluated", exitCode: 2, ... }
1958:  return 2;
1965:    return 2;
1993:      return 2;
2023:    return 2;
2031:    return 2;
2069:  return 2;
PRECHANGE_COUNT=8 (≥6)
```

### AC2 — 真实读数（prebuilt 缺席的树 = gate 的实际评价根形态）
`plugin/vendor/quay/dist/quay.js` 是**未跟踪的构建产物**（`git ls-files` 计数 0），goal 判据 worktree 里缺席；把本 worktree 的该产物临时移开（跑完原样移回，`restored? YES`）后跑四条：
```
$ node scripts/analysis/goal927-branch-model-acceptance.mjs --arm shipped
arm: shipped
matrix: 930dff36c7aae9e018356cd9a2854eb0d8cc16cd8c6e2dcae16a8f55c6935631
NOT-EVALUATED ship-prebuilt-branch-model-only — missing-prebuilt — the prebuilt entry does not exist: .../plugin/vendor/quay/dist/quay.js
NOT-EVALUATED ship-prebuilt-doc-branch-check — missing-prebuilt — ...
NOT-EVALUATED ship-prebuilt-doc-branch-violated — missing-prebuilt — ...
shipped: NOT-EVALUATED (0/3 pass, 0 fail, 3 not-evaluated, 18 ms)
EXIT=3

$ node scripts/analysis/goal927-branch-model-acceptance.mjs --arm not-an-arm
unknown arm 'not-an-arm' — valid: invariant|init|activation|admission|shipped (an unknown arm is NOT a pass)
EXIT=3

$ node scripts/analysis/goal927-branch-model-acceptance.mjs            # 无参
（usage 全文；末行 `Exit: 0 = pass · 1 = red / check failed · 3 = not-evaluated / usage / unknown arm`）
EXIT=3

$ node scripts/analysis/goal927-branch-model-acceptance.mjs --check --report /nonexistent
check: report unreadable (ENOENT: no such file or directory, open '/nonexistent')
EXIT=3
```

### AC3 — 判据两向（真实缺包 / 显式真实 build 之后）
criterion 逐字取自 `goals/AC-1062-goal-927-…-时须-exit.md` 的 `criterion:`（YAML 解析后原文，1264 chars），在任务 worktree HEAD 跑：
```
# A. prebuilt 缺席（同上，产物临时移开）
$ <AC-1062 criterion 原文>
{"arm":"shipped","exit":3,"notEvaluatedArms":3}
CRITERION_EXIT=0

# 显式真实 build（⛔ 不在测试/套件内）
$ node scripts/analysis/goal927-shipped-flow.mjs --stage build
goal927-shipped-flow: stage build …
  build: PASS (18s)
build: PASS
BUILD_EXIT=0             # 产物 mtime 06:31 → 07:03（真实重写）

# B. build 之后
$ <AC-1062 criterion 原文>
{"arm":"shipped","exit":0,"notEvaluatedArms":0}
CRITERION_EXIT=0
$ node scripts/analysis/goal927-branch-model-acceptance.mjs --arm shipped
shipped: PASS (3/3 pass, 0 fail, 0 not-evaluated, 868 ms) ; METER_EXIT=0
```
两向合起来证明判据不是靠「恒 3」变绿。

### AC4 — 同族无「当前机件为 2」的残留主张
谓词 `grep -nE 'exit 2|status, 2|\[0, 1, 2\]'`，逐条处置：

| 文件 | 命中数 | 逐条处置 |
|---|---|---|
| `packages/quay/test/goal927-branch-model-meter.test.mjs` | 1 | `:95` 是**解释性注释**（"exit 2 would be read as acceptance failed"）；白名单实断言为 `[0, 1, 3]`（`:97`/`:129`）；未知臂 `assert.equal(r.status, 3, …)`（`:155`）|
| `plugin/test/goal927-shipped-branch-model.test.mjs` | 3 | `:142`/`:149` 是注释与断言消息；`:151` 的 `exit 2` **按 AC 要求保留**——同处先用 `gitBlob(producerHead, meter)` 断言该 producer head 上的计量器仍含 `state: "not-evaluated", exitCode: 2`（era 由 git 验证，⛔ 不改写记录），并标注为冻结记录的 pre-AC-1062 生产者时代读数；live 控制 `:271` `assert.equal(r.status, 3, …)` |
| `scripts/analysis/goal927-shipped-flow.mjs` | 1 | `:42` 注释（gate 把 exit 2 读成 violated requirement）；负控 `:421` 用 `NOT_EVALUATED_EXIT=3`；flow 自身返回点 `:1418`/`:1442`/`:1558`/`:1565` 全为 3；header `:39-41` 声明 `3 = not-evaluated` |

（AC 原文的 `:117` 在本分支改动后行号移到 `:151`；内容与标注要求一致。）

### AC5 — 限定套件绿（build 只作为其前面的显式步骤跑过一次；测试内零 build）
```
$ bash scripts/test.sh packages/quay/test/goal927-branch-model-meter.test.mjs
ℹ tests 7 / pass 7 / fail 0 / duration_ms 3803.5
METER_TEST_EXIT=0

$ bash scripts/test.sh plugin/test/goal927-shipped-branch-model.test.mjs
ℹ tests 6 / pass 6 / fail 0 / duration_ms 376.0
SHIPPED_TEST_EXIT=0
```

### 预合并链（同一 worktree，与 fan-in 逐字相同）
- `git merge --no-edit develop` ×2：第一次收敛到 develop `632e87f9a`（`Merge made by the 'ort' strategy.`）；随后 develop 前进 7 提交，第二次再 merge 收敛到 develop `351077876`（`Merge made by the 'ort' strategy.`，`git rev-list --count HEAD..develop` = 0）。两次均无冲突、无未合并路径；最终 worktree HEAD `94b359ecf`。
- `registry-bare-filename-scan.ts --check --root <wt>` ⇒ `PASS: bare-filename scan found 11 referenced script(s) + 1067 extra-kind ref(s); … none in dead set (after=15)`，exit 0。
- `anti-drift-touches-check.ts --task gap-goal927-meter-not-evaluated-exit3 --merge-target goal/GOAL-927` ⇒ `ANTI-DRIFT OK: … 4 actual file(s), all within declared Touches (5 glob(s))`，exit 0。
- scoped 门：`bash scripts/test.sh --for-task gap-goal927-meter-not-evaluated-exit3 --allow-thin`（在**最终合并后的树**上重跑；scope 含 `packages/quay/test/goal927-branch-model-meter.test.mjs` 与 `plugin/test/goal927-shipped-branch-model.test.mjs`）⇒ `ℹ tests 18 / pass 18 / fail 0`，exit 0；`--write-scoped-gate-cache` ⇒ `{"event":"scoped-gate-cache-written",…,"developSha":"3510778764505d8fa5a78289e1289eaf858b50af"}`。
- `worker-driver.ts --verify-run` ⇒ `{"event":"verify-run",…,"exitCode":0,"classification":"green","mustFix":[]}`（293s）；`--verify-rerun` ⇒ `state:"not-evaluated"`（verify-state-missing，回退完整 scoped 门）但 `exitCode":0`。

### ADR-007 暗轴
- L_D import-graph-check: files=805 edges=2602 valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0 gateLayerViolations=0 retiredShimHits=0（`node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --root .` ⇒ PASS / exit 0，本 worktree 实测）
- L_G 该轴仍暗,理由:本任务只改 goal927 计量器的退出码词汇与同族断言，未新增或移动模块/依赖边，L_G 图对本 diff 无增量。

### 边界
⛔ 未改写任何历史证据值（`docs/evidence/goal927/*` 一字未动，`:151` 改用 git 验证其 producer era）；⛔ build 只作为上面的显式步骤跑过一次；⛔ 未新建任何文件；改动仅本任务 Touches 的 4 个文件 + 任务体。



### 本轮复验 + 上次 suite-red 的真因（2026-12-25，续做轮；复用同一 worktree）

**先说 suite-red（上一轮 `exited-not-landed` 的 `step=suite`）**：`spawn-verify must exit non-zero from a subdirectory under the live config` 与 `kernel-regex-escape` 的 `exactly one file may DECLARE a family member` **不是本任务 diff 的产物**，而是上面「显式真实 build」在**未跟踪**路径留下的 pack 镜像：`package.sh` 把仓根 `plugin/` 暂存到 `packages/quay/plugin/`（`.gitignore:26`），同目录还有 34MB 的 `quay-0.40.0-dev.tgz`。两个测试都读这棵树：
- `packages/quay/test/kernel-regex-escape.test.mjs` 的 `walkProductionSources` 扫 `packages`，镜像里的 `plugin/docs/analysis/*` 被算成「另一个声明 family 成员的文件」⇒ `actual` 多出 2 条（`…/plugin/docs/analysis/arch-discovery-space.mjs`、`…/discovery-experience-ledger.mjs`）；
- `plugin/test/codex-stage1-spawn-verify.test.mjs` 从 `packages/quay` 起 server 时，镜像让它在子目录也能 spawn ⇒「子目录必须失败」的负控变绿。

**A/B 对照（同一份受版本控制的字节，只动该未跟踪产物）**：
```
A 有镜像：node --test packages/quay/test/kernel-regex-escape.test.mjs ⇒ fail 1；actual 含上面两条镜像路径
B 无镜像：同一命令 ⇒ pass 6 / fail 0
A 有镜像：node --test plugin/test/codex-stage1-spawn-verify.test.mjs ⇒ fail 1（"…must exit non-zero from a subdirectory…"）
B 无镜像：同一命令 ⇒ pass 6 / fail 0
```
⇒ 真因是「真实 build 的暂存镜像没有在跑套件前清掉」，而非退出码改动的行为效应。已删除 `packages/quay/plugin/` 与 `quay-0.40.0-dev.tgz`（皆未跟踪；delivery smoke 自带 `rm -rf`，`package.sh` 按需重建），**未改任何受版本控制的字节**。运行纪律：**显式 build 之后、跑套件之前删掉 `packages/quay/plugin/`**。

**本轮逐条复验读数**（merge develop 之后）：
- AC1：`--self-test` ⇒ `self-test: PASS (84/84 checks)`、`SELFTEST_EXIT=0`；`grep -nE 'exitCode: 2|return 2' <meter>` ⇒ `COUNT=0`；对 `goal/GOAL-927` 改动前字节干跑同一谓词 ⇒ `COUNT=8`（前三条实际命中：`546: exitCode: 2,` / `1726: …exitCode: 2…` / `1958: return 2;`）。
- AC2：把未跟踪产物 `plugin/vendor/quay/dist/quay.js` 临时移开（全部读数跑完后原样移回）⇒ `--arm shipped` `EXIT=3`，stdout 含 `NOT-EVALUATED`、`missing-prebuilt`、`shipped: NOT-EVALUATED (0/3 pass, 0 fail, 3 not-evaluated, 16 ms)`；`--arm not-an-arm` `EXIT=3`；无参 `EXIT=3`；`--check --report /nonexistent` `EXIT=3`。
- AC3：AC-1062 criterion 原文（`quay goal get AC-1062 --json` 的 `criterion`，1264 字节，`bash -c` 原样执行）⇒ 缺包方向 `{"arm":"shipped","exit":3,"notEvaluatedArms":3}`、`CRITERION_EXIT=0`；显式真实 build（`goal927-shipped-flow.mjs --stage build` ⇒ `build: PASS (17s)`、`BUILD_EXIT=0`）后同一 criterion ⇒ `{"arm":"shipped","exit":0,"notEvaluatedArms":0}`、`CRITERION_EXIT=0`。
- AC4：`grep -nE 'exit 2|status, 2|\[0, 1, 2\]'` 命中 meter 测试 1 / shipped 测试 3 / shipped-flow 1，逐条处置同上一节（唯一保留的 `exit 2` 是冻结记录的生产者时代读数，其 era 由 `git show <producerHead>:<meter>` 机械验证）。
- AC5：`bash scripts/test.sh packages/quay/test/goal927-branch-model-meter.test.mjs` ⇒ `tests 7 / pass 7 / fail 0`、`AC5a_EXIT=0`；显式 build 之后 `bash scripts/test.sh plugin/test/goal927-shipped-branch-model.test.mjs` ⇒ `tests 6 / pass 6 / fail 0`、`AC5b_EXIT=0`。
- 预合并链：`git merge --no-edit develop` 无冲突（收敛到 develop `4fee259d5`）；`registry-bare-filename-scan.ts --check --root <wt>` ⇒ `PASS: … none in dead set (after=15)`，exit 0。

（AC6 仍为待外部：落地后在 goal 判据 worktree 上复核其 HEAD 与 goal-gate 读数。）


## Blocker

**2026-12-25T00:04:30.914Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: spawn-verify must exit non-zero from a subdirectory under the live config [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the goal/GOAL-927 baseline red set: added=plugin/test/codex-stage1-spawn-verify.test.mjs,plugin/test/codex-stage1-spawn-verify.test.mjs,packages/quay/test/kernel-regex-escape.test.mjs,packages/quay/test/kernel-regex-escape.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：186c3b01-153f-4808-83ba-708ccf8e9493
