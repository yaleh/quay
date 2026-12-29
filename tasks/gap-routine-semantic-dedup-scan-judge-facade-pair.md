---
id: gap-routine-semantic-dedup-scan-judge-facade-pair
title: "semantic-dedup-scan: Both bodies are exactly `return
  judgeRatchet(measured, baseline, worktree, head, BASELINE_AXES);` — a one-line
  facade over the already-single-homed `judgeRatch"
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
Both bodies are exactly `return judgeRatchet(measured, baseline, worktree, head, BASELINE_AXES);` — a one-line facade over the already-single-homed `judgeRatchet`, differing only in their own axis table; a third consumer already bypasses the facade and calls judgeRatchet directly

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798544557602` · ts `2026-12-29T11:42:37.602Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|judge-facade-pair`
- 观测符号：`judge`
- 涉及文件：
- `plugin/scripts/sh-census-check.ts:878`
- `plugin/scripts/shipped-set-rules.ts:448`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
merge — delete both facades or export one generic `judge` from ratchet-baseline.ts

## Disposition

取第一条分支：**删掉两个 facade**。⛔ 没有「新增一个通用 `judge` 导出自 ratchet-baseline.ts」——
`judgeRatchet` 本身就是那个通用函数（finding 原文也这么说），再加一个同形同义的 `judge` 只是给同一条
机制起第二个名字，正是这条 finding 要消除的东西。

复核读数一：finding 说的是真事（两条 facade 是同一个语句）。

```
$ git show develop:plugin/scripts/sh-census-check.ts | grep -c 'return judgeRatchet(measured, baseline, worktree, head, BASELINE_AXES);'
1
$ git show develop:plugin/scripts/shipped-set-rules.ts | grep -c 'return judgeRatchet(measured, baseline, worktree, head, BASELINE_AXES);'
1
```

复核读数二：`import-graph-check.ts` 的 `judge` **不是**第三条同体拷贝（它 `{...core, ok: core.ok && !kernelBlocked && …}`
再叠三个 blocked 轴），所以它保留，只把它的 `judgeRatchet(...)` 直调形态当作统一形态。

处置后的形态（每个 ratchet 在自己的调用点给出**自己的轴表**，没有一个第二次拼装同一 body 的包装）：

- `sh-census-check.ts` `decide()` → `judgeRatchet(measuredOf(reading), baseline, baseline, headBaseline, BASELINE_AXES)`
- `shipped-set-rules.ts` `check()` → `judgeRatchet(measuredOf(reading), baseline, baseline, head, BASELINE_AXES)`
- `verify-plugin-channel-assertions.ts` 的 shipped-set 判据 → `judgeRatchet(measured, baseline, baseline, null, BASELINE_AXES)`
- `import-graph-check.ts` → 组合式包装（不是 facade），原样保留

顺带同一簇的另一处复制（硬规则 5b：修源头，不只修被报的那一处）：两个文件里**逐字段重复声明**的
`RatchetVerdict` interface 不再是第二/第三份声明，而是 `RatchetJudgeVerdict` 的类型别名
（`sh-census-check` 用 `(typeof BASELINE_AXES)[number]`，`shipped-set-rules` 用 `BaselineAxis`）——
五字段判词的声明只剩 `ratchet-baseline.ts` 一处。

处置后读数：

```
$ grep -c 'export function judge(' plugin/scripts/sh-census-check.ts plugin/scripts/shipped-set-rules.ts
plugin/scripts/sh-census-check.ts:0
plugin/scripts/shipped-set-rules.ts:0
$ grep -rc 'return judgeRatchet(measured, baseline, worktree, head, BASELINE_AXES);' plugin/scripts/*.ts | grep -v ':0'
（无输出）
```

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|judge-facade-pair` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-29T11:42:37.602Z

## 架构轴读数（ADR-007）

- L_G archguard: cycles=0（`archguard-runner.ts --root <task worktree>`：六个 scope 全 `entitySccCount=0` / `directoryCycleCount=0`，`exit 0 PASS`；本次是删一行 facade + 类型别名，不改模块/目录依赖边）

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `judge-facade-pair`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798544557602`）所描述的问题被复核并处置
  - 复核：develop 上两条 `return judgeRatchet(measured, baseline, worktree, head, BASELINE_AXES);` 各 1 处（见 Disposition 读数一），finding 成立；第三条 `import-graph-check` 是组合包装，不属同体。
  - 处置：两个 facade 及其调用点全部改直调（commit `b05620b00`）。
  - 可核：`grep -c 'export function judge('` ⇒ 0 / 0；`grep -rc 'return judgeRatchet(measured, baseline, worktree, head, BASELINE_AXES);'` 无非 0 项。
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案
  - 修掉了，不是「已注意到」：改动是本 session 的代码提交 `b05620b00`（3 个脚本 + 3 个测试，7 文件），
    且四个消费点现在都在自己的调用点显式传 `BASELINE_AXES` —— 「第二次拼装同一 body」的位置已不存在。

## DoD
- [x] 上面的判据实跑通过
  - scoped gate（`scripts/test.sh --for-task gap-routine-semantic-dedup-scan-judge-facade-pair --allow-thin`）：scoped static checks PASS，选中测试全绿，exit 0（Touches 补齐后重跑，见下方 AC 证据行）。
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑
  - 探针只写了 `.quay/routine-findings.jsonl` 的记录与本任务；修复由派发链（worker 会话 + task 分支）执行。

## Touches
- `plugin/scripts/sh-census-check.ts`
- `plugin/scripts/shipped-set-rules.ts`
- `plugin/scripts/ratchet-baseline.ts`
- `plugin/scripts/verify-plugin-channel-assertions.ts`
- `plugin/test/sh-census-check.test.mjs`
- `plugin/test/shipped-set.test.mjs`
- `plugin/test/ratchet-baseline.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-judge-facade-pair.md`

## Blocker

**2026-12-29T14:58:26.741Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: every line of the production carrier parses [baseline A/B: HARD RED (changed-assertion) — the task's red set is NOT a subset of the develop baseline red set: added=- changed=plugin/test/rework-predictors.test.mjs,plugin/test/launch-settings.test.mjs]
- run_id：wk-prod-anchor
