---
id: gap-routine-semantic-dedup-scan-ratchet-judge
title: "semantic-dedup-scan: sh-census-check#judge and shipped-set-rules#judge
  are the same over+shrink->RatchetVerdict body differing only in Baseline type,
  and import-graph#judge is that"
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
sh-census-check#judge and shipped-set-rules#judge are the same over+shrink->RatchetVerdict body differing only in Baseline type, and import-graph#judge is that core plus three extra blocked axes (precommit-guard#judge is unrelated).

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798112340226` · ts `2026-12-24T11:39:00.226Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|ratchet-judge`
- 观测符号：`judge`
- 涉及文件：
- `plugin/scripts/sh-census-check.ts:878`
- `plugin/scripts/shipped-set-rules.ts:460`
- `plugin/scripts/import-graph-check.ts:760`
- kind：`same-symbol-multi-file`
- verdict：`real-duplication`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|ratchet-judge` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-24T11:39:00.226Z

## 复核与处置（执行轮，2026-12-24）

**finding 前提复核**（按 finding 点名的三处文件:行逐条读，⛔ 不照抄）：三处 `judge` 的 over+shrink→RatchetVerdict 核确实相同 ——
`sh-census-check.ts:878` 与 `shipped-set-rules.ts:460` 是逐字同一五字段体（仅 `Baseline` 类型不同：`{embeddedInterpreterLines, duplicateCopies}` vs `{files, bytes, shLines}`）；
`import-graph-check.ts:760` 是同一核 + 三条额外 blocked 轴（`kernelBlocked` / `retiredShimsBlocked` / `gateLayerBlocked`，各自从 reading 派生并 AND 进 `ok`）。
`precommit-guard.ts` 无 `judge` 导出（`grep -n "judge" plugin/scripts/precommit-guard.ts` 零命中）⇒「unrelated」成立。

**处置：修掉**（不是「已有机制在管」）。

- `plugin/scripts/ratchet-baseline.ts` 新增 `RatchetJudgeVerdict` + `judgeRatchet(measured, baseline, worktree, head, axes)`：
  `over` 按**调用方的 `axes` 顺序**求，shrink-only 半仍走既有 `checkBaselineShrinkOnly`，`ok = over 空 ∧ raised 空`。
  `measured`/`baseline` 故意收窄为 `Record<A, number>`（不是 `B`）：shipped-set 的基线多带一个 `shipped` 记录读数，判据只能读调用方点名的轴。
- 三个调用方改为委托：sh-census / shipped-set 各一行；import-graph 组合 `{...core, ok: core.ok && !三条 blocked 轴}`。
  各自仍拥有自己的 `Baseline` 接口、`BASELINE_AXES` 与额外 blocked 轴（这就是它们真正拥有的部分）。
- 顺手删掉 `shipped-set-rules#checkBaselineShrinkOnly` 包装：抽取后它零调用方
  （`grep -rn "checkBaselineShrinkOnly" plugin/ packages/ scripts/` 除 `ratchet-baseline.ts` 与测试外无命中）。这正是上一轮
  `check-baseline-shrink-only-2x` 在另外两个文件删掉的那类 re-bind 包装（硬规则 5b：修共享源，不留第三份在途副本）。

**硬规则 5b 同载体清扫（grep 指纹，改前/改后各一次）**：`over.length === 0` 在 `plugin/scripts` 改前 3 处（三个 `judge`）→ 改后 1 处（`ratchet-baseline.ts` 的共享体）；
另一处命中 `inner-blocked-signal.ts:826` 是无关的 `over` 数组。用 `shrink.raised` 构建 `baselineRaised` 的改后只剩共享体 1 处。
剩余 `BASELINE_AXES.filter` 命中 `shipped-set-rules.ts:465` 的 `overBaselineMessage`：那是**报错文案渲染**（要点名每轴超了多少并附 reanchor 命令），
不是 verdict 体，本轮有意不并入 —— 并进去需要把 excess 数字带进 verdict，是另一个形状。

**读数（Hard-check，非自证）**

- 差分控制（硬规则 4 推论四）：同一 root（本任务 worktree）上，**改前**主检出二进制（`ac835c6c9` 的 `plugin/scripts/*.ts`）与**改后** worktree 二进制
  分别跑 `sh-census-check.ts <root> --json` / `import-graph-check.ts <root> --json`，输出**逐字相同**（`diff` 无输出），exit 均 0。⇒ 抽取未改变任何可观察读数。
- `node --test plugin/test/ratchet-baseline.test.mjs plugin/test/sh-census-check.test.mjs plugin/test/shipped-set.test.mjs` → **52 pass / 0 fail**
  （新增 `judgeRatchet` 判据含两个变异控制：`over` 取调用方轴顺序而非对象键顺序；非轴字段 `shipped` 不得被读成轴）。
- `node --test plugin/test/import-graph-check.test.mjs` → **35 pass / 0 fail**。
- `sh-census-check.ts --selftest` 11 例全 PASS；`import-graph-check.ts --selftest` 14 例全 PASS（含 baseline-raised ⇒ exit 1 臂）。

- L_G archguard: cycles=0, entitySccs=0, scopes=6
- L_D import-graph-check: valueSccs=0, typeSccs=0, reverseEdges=0, gateLayerViolations=0, retiredShimHits=0

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `ratchet-judge`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798112340226`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/sh-census-check.ts`
- `plugin/scripts/shipped-set-rules.ts`
- `plugin/scripts/import-graph-check.ts`
- `plugin/scripts/ratchet-baseline.ts`
- `plugin/test/ratchet-baseline.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-ratchet-judge.md`
