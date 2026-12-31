---
id: gap-domain-history-synthesis-catalog-must-cover-unit-citations
title: "domain-history: 合成 catalog 必须覆盖 unit 引用过的事实，并由零成本判据守住"
status: needs-human
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1108
---
## Proposal

第三次同族缺陷：**prompt 要求回复做出它自己印不出来的引用。**

实测（`.quay/reports/runs/rep-20261231T145156Z-881bb1`，compact + prompt v9，quay-cohort）：第一个 unit 分片通过后，合成阶段在**构建期**以新具名拒绝 `answer-unit-evidence-unprintable` 终止：

```
units[u000-df80677fd887].answer.tasks[1].development.evidence[6]:
  the unit answer cites "event" fact "lifecycle-457a3a2510a8abf795ad7471cf91ac4f"
  (rawHash "9a34f813dd63a3b6914dff5162f894ee…")  — no token is printed for it
```

机制（逐处可查）：

- `task-prompts.ts#promptFactsOf` 对**每个事实族**取 `selected.slice(0, FACT_PRINT_LIMIT)`，按 factId 排序截断。
- 合成侧 `synthesisFactMaterial(corpus)` 选**全部**事实，于是必然撞上每族上限；unit 侧 `unitFactMaterial(corpus, taskIds)` 只选该 unit 的任务相关事实，量小、印得全。
- 结果：**unit 合法引用了某条事实，而合成 prompt 没有为它绑定 token** ⇒ 该引用无法以合法写法被搬运。`synthesisCatalogOf` 与 prompt 头部 facts 块用的是同一份 `synthesisFactMaterial`，所以两边一致地缺它。

这不是模型问题，是产物内部不一致——与 `gap-domain-history-synthesis-units-printed-in-v4-citation-form`（units 块印 v4 引用）同一族，只是这次缺的是**事实**那一半。

修法方向：合成的 facts 选择 = 「每族前 N 条」∪「任何 unit 答案引用过的事实」（保持确定性排序），catalog 与 prompt 头部 facts 块用同一份选择。

**并且**要造一个**零成本前置判据**：在真实语料（quay-cohort / wesep-js / plantuml-js）上，对每个 unit 答案的每一条证据引用，断言合成 prompt 的 catalog 都能绑定 token。⛔ 这条判据必须在**花钱之前**可跑，这样同类缺陷下次在 plan/preflight 阶段就红，而不是在一次 paid launch 之后。

<!-- dedup-ref -->
机制查重：`gap-domain-history-synthesis-units-printed-in-v4-citation-form`（本任务的前置，已落地 v9）修的是 units 块印 v4 引用形式；本任务修的是 catalog/facts 的**覆盖不全**。同一原则、不同机理、independent 验收。`gap-domain-history-compact-fact-citations`（done）建立 `f…` 引用与 `legacyEvidenceOfTokens`，本任务不重建。

## Plan

1. 合成侧的 facts 选择改为「每族前 `FACT_PRINT_LIMIT` ∪ unit 引用过的事实」，确定性排序；`synthesisCatalogOf` 与 `compactSynthesisPrompt` 头部 facts 块**共用同一份**选择（⛔ 两处各算一次就会再次不一致）。
2. 不能把 `FACT_PRINT_LIMIT` 直接放大：unit 侧也用同一个函数，放大它同时移动 unit prompt 字节、扩大 prompt，且与本缺陷无关。
3. 若某 unit 引用的事实**在语料里根本不存在**（不是被截断，是缺失），仍是具名拒绝，⛔ 不静默丢弃。
4. 前置判据：`plugin/scripts/domain-history-synthesis-coverage-check.ts`（新脚本，零模型调用），对给定语料的 plan 逐 unit 取答案中的证据引用，断言合成 catalog 覆盖全部；不覆盖即 exit 1 并列出 `{unitId, ref, taskId, factId|heading}`。同时登记 capability-catalog（`plugin/scripts/capability-catalog-declarations.json` 与 outline）。
5. 见证：`plugin/test/domain-history-synthesis-catalog-coverage.test.mjs`（`// @test-group engine`）三臂：
   - `ARM COVERED` 真实小语料、事实数**超过** `FACT_PRINT_LIMIT`：构建期不再拒绝，且每个 unit 引用都能在该 catalog 里解析。
   - `ARM UNION-IS-BOUNDED` 未被引用的超额事实**仍然**被截断（证明不是把上限取消了，只是并入了被引用的）。
   - `ARM MISSING-FACT-NAMED` 引用一条语料里不存在的事实 ⇒ 仍是具名拒绝，不是静默丢弃。

## AC

- [ ] `bash scripts/test.sh plugin/test/domain-history-synthesis-catalog-coverage.test.mjs` 退出码 0，含 `ARM COVERED` / `ARM UNION-IS-BOUNDED` / `ARM MISSING-FACT-NAMED` 三臂
- [ ] `node --experimental-strip-types plugin/scripts/domain-history-synthesis-coverage-check.ts --root /data/home/yale/work/quay` 在 quay-cohort 上 exit 0；把某条被引用的事实从并集里去掉后 exit 1 并列出具体引用（负控制可跑）
- [ ] `bash scripts/test.sh --test-concurrency=1 plugin/test/domain-history-*.test.mjs` 退出码 0
- [ ] 三条真实语料（quay-cohort / wesep-js / plantuml-js）逐条跑 coverage-check **全部 exit 0**，并把三条读数写进任务体（这是「不再有未覆盖引用」的实测，⛔ 不是推断）

## DoD

- [ ] 判据在**零模型调用**下可跑，并在 plan/preflight 阶段就能红（不依赖 paid launch）
- [ ] 若 prompt 字节因本改动移动，`COMPACT_PROMPT_VERSION` 相应提升并按既有约定重录 fixture（旧值保留为 `…V9`）
- [ ] 变更落在 develop，`task_check` 返回 `ok:true` 且 `acChecked == acTotal`
- [ ] 任务体记录 `rep-20261231T145156Z-881bb1` 的逐字拒绝读数作为因果证据

## Touches

- packages/quay/src/semantic/domain-history/compact-answer.ts
- packages/quay/src/semantic/domain-history/task-prompts.ts
- plugin/scripts/domain-history-synthesis-coverage-check.ts
- plugin/scripts/capability-catalog-declarations.json
- plugin/test/domain-history-synthesis-catalog-coverage.test.mjs
- plugin/test/domain-history-compact-answer.test.mjs
- plugin/test/fixtures/domain-history-compact-answer.json
- tasks/gap-domain-history-synthesis-catalog-must-cover-unit-citations.md
- packages/quay/src/semantic/domain-history/task-analyzer.ts
- packages/quay/src/semantic/domain-history/task-codec.ts

以上两项为机械必需，不是补充范围：`task-analyzer.ts` 的合成 catalog 不再按 `(inputHash, shardId)` 记忆化（否则回复回显 prompt 自己的 `catalogDigest` 会被 `answer-catalog-drift` 拒绝）；`task-codec.ts` 的 `checkSynthesisPayload` 需从 `input.units` 重新推导 `corpusDigest`（否则只按前缀推导会对每一份诚实回复报 `answer-corpus-drift`）。TypeScript 编译器在缺任一处时直接拒绝该改动（`TS2554`）。

## 执行中：manager 直接实现（非人工阻塞）

`needs-human` 在这里是生命周期里唯一的**不可派发**状态，用途是防止 driver 与 manager 并行改同一个 worktree。

理由（原文）：manager 直接实现中（防 driver 并行派发到同一 worktree）；实现完成带读数回来即解除。
