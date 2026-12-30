---
id: gap-routine-semantic-dedup-scan-merge-record-probe-divergent
title: "semantic-dedup-scan: two probes answer 'was this task's work merged'
  with different git incantations (fixed integration ref + --grep taskId vs
  --all + --grep task/branch), so they "
status: ready
labels:
  - gap
  - routine-filed
  - semantic-dedup-scan
parent: null
children: []
extra: {}
---
## Finding
two probes answer 'was this task's work merged' with different git incantations (fixed integration ref + --grep taskId vs --all + --grep task/branch), so they can disagree about the same task

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798631079045` · ts `2026-12-30T11:44:39.045Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|merge-record-probe-divergent`
- 观测符号：`hasFanInMerge`、`hasMergeRecord`
- 涉及文件：
- `plugin/scripts/slot-refill.ts:509`
- `plugin/scripts/over90-task-gate.ts:68`
- kind：`divergent-implementation`
- verdict：`divergent-implementation`

## Requested action
merge

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|merge-record-probe-divergent` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-30T11:44:39.045Z

## Plan
ONE probe, TWO readers (finding's suggestedAction = `merge`), landed in the shared git leaf
`plugin/scripts/git-runner.ts` — the module this repo already converges git probes onto
(`ancestry` / `showFile` / `headExists` came from earlier `semantic-dedup-scan` filings):

1. `git-runner.ts` gains `INTEGRATION_REF_DEFAULT` (the literal moves here, so neither reader keeps its
   own copy) and `hasMergeIntoIntegrationLine(root, taskId, ref = INTEGRATION_REF_DEFAULT)` — the ONE
   incantation `log <ref> --merges --grep <bare-id>`, returning THREE states (true / false / null for
   "git could not be asked"), per this module's standing rule.
2. `slot-refill.ts`'s `hasFanInMerge` becomes a thin fail-safe wrapper (`=== true`) over it and keeps
   its public name; `INTEGRATION_REF_DEFAULT` is re-exported from its old path.
3. `over90-task-gate.ts` DELETES its private `hasMergeRecord` (the `--all --grep task/<id>` twin) and
   `makeOver90ExecutorGone` asks the same shared probe, on the same integration line (`integrationRef`
   is an option, defaulted to the shared constant).
4. `plugin/test/git-runner.test.mjs` pins: the three states; the bare-id / adhoc-message direction; a
   PARITY test where both real readers are exercised on the same repo (never-landed shape, and landed
   with the branch already deleted); and a static guard that neither reader re-declares the argv —
   with a zero-count control, because the finding is `divergent-implementation`, i.e. it recurs the
   moment a second incantation reappears.

Why the reachability read is the one kept: `--all` counts the merge every worker makes on its OWN
task branch before fan-in (`Merge branch 'develop' into task/<id>`), so the over90 arm called a task
landed whose work never reached the integration line — the same false-positive class already fixed on
the slot-refill side (gap-hasfaninmerge-all-refs-strands-exited-not-landed-tasks).

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `merge-record-probe-divergent`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798631079045`）所描述的问题被复核并处置
  - 复核：逐字读出 `.quay/routine-findings.jsonl:5643` 的 finding 记录；两处实现确认同居一个问题的两种咒语——
    `slot-refill.ts` 的 `hasFanInMerge` = `log <integrationRef> --merges --grep <id>`（可达性 + 裸 id），
    `over90-task-gate.ts` 的 `hasMergeRecord` = `log --all --merges --grep task/<id>`（存在性 + 分支名）。
  - 处置 = **修掉**（finding 的 `suggestedAction: merge`）：咒语只留一份于 `plugin/scripts/git-runner.ts`
    的 `hasMergeIntoIntegrationLine(root, taskId, ref = INTEGRATION_REF_DEFAULT)`（三态；`INTEGRATION_REF_DEFAULT`
    一并上移，第二处 `"develop"` 字面量随之消失）；`slot-refill.hasFanInMerge` 改为一行 fail-safe 包装
    （保留原公开名，`null ⇒ false`）；`over90-task-gate.hasMergeRecord` **删除**，`makeOver90ExecutorGone`
    改问同一探针（新增 `{integrationRef}` 选项默认同一常量）。其 `--all` 假阳性（把 worker 在任务分支上
    `Merge branch 'develop' into task/<id>` 的那次合并当成「已落地」，从而静默掉真正卡住任务的 90 分钟告警）
    随之消失 —— 与 gap-hasfaninmerge-all-refs-strands-exited-not-landed-tasks 在 slot-refill 侧修的是同一类缺陷。
  - 读数：`grep -rn "hasMergeRecord" plugin/ packages/ scripts/ | grep -v /dist/ | wc -l` ⇒ **0**；
    `export function hasMergeIntoIntegrationLine` 定义 ⇒ **1** 处，消费方 ⇒ `slot-refill.ts` + `over90-task-gate.ts`。
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案
  - 已修掉，且"修掉"本身有可复验读数（本任务 worktree 内实跑）：
  - `node --test plugin/test/git-runner.test.mjs` ⇒ **32/32 pass**。新增 4 条：三态（true/false/`null`=无法问，
    非仓库与不存在 ref 都是 `null`）；裸 id 捕获 adhoc `merge: <id> — …` 落地消息（对照：`--grep task/<id>`
    在同一 fixture 上零命中）；**PARITY**（同一 repo 上两个真实 reader 答案一致：未落地形态两者 false
    而**退役的 `--all` 读法 true** —— RED-before 对照，证明 parity 断言非空转；已落地且分支已删形态两者
    true，且 over90 verdict 的 `reason` 必须是 `merge-record`，证明走的是 durable record 而非仍在的分支）；
    静态防复发闸（两个 reader 都 import 共享探针、且代码里不再出现自己的 merge-history argv）。
  - 反向控制（mutation）：把 `["-C", root, "log", "--all", …, "--merges", "--grep", \`task/${id}\`]` 抄回
    `over90-task-gate.ts` ⇒ 同文件 **2 条测试变红**（PARITY + 静态闸，报错原文点名 residual argv）；从备份还原
    （`diff -q` 一致）后复绿 ⇒ 该闸非恒真。
  - 静态闸的判定位置：`codeOffences` 的非代码 mask 把**字符串内部也算非代码**，`/["']--grep["']/` 因此**恒绿**
    （实测：对仍带该 flag 的文件报 0 命中，硬规则 4）⇒ 改用"argv 数组起始 `[`"位置判
    `\[[^\]]*["']--merges["']`，并对一个已知真样本干跑一次（零计数控制）。
  - 相邻消费者无回归：`slot-refill-s13/s14/s17` **19/19**；`over90-task-gate + inner-blocked-signal +
    supervisor-preempt-candidates` **84/84**。
  - `node_modules/.bin/tsc --noEmit` ⇒ 干净（无输出）。`archguard-runner --root .` ⇒ 六 scope 全
    `entitySccCount=0 directoryCycleCount=0`，`PASS — no dependency cycles in any scope`。
  - scoped 门（`bash scripts/test.sh --for-task gap-routine-semantic-dedup-scan-merge-record-probe-divergent
    --allow-thin`）⇒ **exit 0**（36 tests, 36 pass；含 import-graph / checked-in-write / task-contract /
    touches-one-entry / malformed-task 等静态检查全 PASS）。
  - 观察项（本任务**未**处置，不属本 finding 的两处符号）：`slot-refill.ts` 的 `hasLandedImplementation`
    仍用自己的 `execFileSync("git", …)`（另一个问题、另一种证据面：`--name-only -m --first-parent`），
    因此该文件不是"零私有 git 调用"；把它并入共享 runner 属另一件事，未夹带进本改动。

## DoD
- [x] 上面的判据实跑通过
  - 单测 32 + 19 + 84 全绿；mutation 反向控制红→还原→绿；`tsc --noEmit` 干净；archguard 无环；
    scoped 门 exit 0（36/36）。命令与读数见上一条 AC。
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑
  - 修复由派发链的 worker（本会话）在任务 worktree 内实施并提交；`semantic-dedup-scan` 例程未做任何编辑，
    本任务也未改写 `.quay/routine-findings.jsonl` 里的 finding 记录本身（只读引用）。

## ADR-007 dark-axis record
- L_G archguard: cycles=0 (six scopes; entitySccCount=0, directoryCycleCount=0, PASS — no dependency cycles)
- L_D archguard: duplicateCopies=0 (suite static gate reading, headBaseline {"embeddedInterpreterLines":6907,"duplicateCopies":0})

## Touches
- `plugin/scripts/slot-refill.ts`
- `plugin/scripts/over90-task-gate.ts`
- `plugin/scripts/git-runner.ts`
- `plugin/test/git-runner.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-merge-record-probe-divergent.md`