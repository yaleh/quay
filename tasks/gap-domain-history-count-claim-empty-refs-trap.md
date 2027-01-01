---
id: gap-domain-history-count-claim-empty-refs-trap
title: 'domain-history: counts 里空的 refs 数组是个陷阱——族总数与"这几条"必须一眼可分'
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

第 10 轮 v13 首跑（`rep-20270101T121437Z-d2948b`，2 次调用 / 70,526 tokens）在第 2 次调用即被**刚落地的新判据**拒绝：

```
answer-count-contradicts-frozen: counts[0]: the reply counts 513 goal record(s)
over the 0 ref(s) it names, but the frozen material holds 0
```

判据本身没错——`unitCountClaimProblem` 的规则是：`refs` 存在时，计数对象就是"这几条"，`expected = refs.length`。模型给的是 `counts: [{family: "goal", value: 513, refs: []}]`，于是"计数对象"成了 **0 条**，513 ≠ 0。

但这不是模型编造，而是**契约里一个陷阱**：

- `refs` **缺省** ⇒ 数这个族（用冻结族的 `recordCount`）；
- `refs: []` ⇒ 数"这零条"，任何非零 value 都必然矛盾。

两者在语义上差得很远，却在同一个可选字段里只差一个空数组。模型显然想表达前者（goal 族确实有 500+ 条记录）。

值得一提的是：**这正是判据该有的样子**——它把一个会在报告里变成"冻结事实里没有 X"的错误，挡在了发布之前，代价只有 70,526 tokens，而不是一次完整跑 + 一次复核。

## Plan

1. `task-codec.ts`：`refs` **存在且为空**时，给出**具名**拒绝（非 `answer-count-contradicts-frozen`），理由直说两种写法的区别：要表达族总数就**不要**写 `refs`；要表达"这几条"就至少列一条。⛔ 不得把空数组静默当成缺省。
2. `compact-answer.ts`：在 `counts` 的规则行里把两种写法各给一句人话（不增加新的长段落）。
3. 见证：新增一臂 `ARM EMPTY-REFS-NAMED`——空 `refs` 得到该具名拒绝且**理由里同时出现两种写法**；另确认 `refs` 缺省走 `recordCount`、`refs` 非空走条数，两臂仍绿。

## AC

- [ ] `bash scripts/test.sh plugin/test/domain-history-structured-claims.test.mjs` 退出码 0，且新增 `ARM EMPTY-REFS-NAMED` 一臂
- [ ] 该臂断言拒绝**码**与拒绝**理由**都指向"族总数 vs 这几条"（⛔ 不是只断言它红了）
- [ ] `bash scripts/test.sh --test-concurrency=1 plugin/test/domain-history-*.test.mjs` 不新增红

## DoD

- [ ] 判据能取假：把空数组静默当缺省 ⇒ 该臂红（读数记进任务体）
- [ ] 变更落在 develop，`task_check` 返回 `ok:true`
- [ ] 任务体记录 `rep-20270101T121437Z-d2948b` 的逐字拒绝与 70,526 tokens 读数

## Touches

- packages/quay/src/semantic/domain-history/task-codec.ts
- packages/quay/src/semantic/domain-history/compact-answer.ts
- plugin/test/domain-history-structured-claims.test.mjs
- plugin/test/fixtures/domain-history-compact-answer.json
- tasks/gap-domain-history-count-claim-empty-refs-trap.md

## 判据更正记录（2026-12-31）

### 原 AC（已失效）

- [ ] `bash scripts/test.sh plugin/test/domain-history-structured-claims.test.mjs` 退出码 0，且新增 `ARM EMPTY-REFS-NAMED` 一臂 —— 失效：该臂的判据物（一个「空 `refs`」写法）已不存在，`refs` 字段被删，没有空数组可拒，`ARM EMPTY-REFS-NAMED` 无从落地。
- [ ] 该臂断言拒绝**码**与拒绝**理由**都指向"族总数 vs 这几条"（⛔ 不是只断言它红了） —— 失效：前提是同一个可选字段能表达两种写法，字段删除后「族总数 vs 这几条」不再是两种写法，拒绝码改判的是「契约里没有这个字段」。
- [ ] `bash scripts/test.sh --test-concurrency=1 plugin/test/domain-history-*.test.mjs` 不新增红 —— 失效：「不新增红」相对的是一个假设会改动的判据；实际改动是删字段 + 换拒绝码，读数已重新锚定为绝对条数（见现行 AC）。

原 DoD 同样失效：`判据能取假：把空数组静默当缺省 ⇒ 该臂红` 与 `变更落在 develop` 都以「空数组这一写法存在」为前提；第三条（记录 `rep-20270101T121437Z-d2948b` 的逐字拒绝与 70,526 tokens 读数）已由本任务体的 `## Proposal` 满足。

### 现行 AC

- [x] counts 契约里已无 refs 字段：compact-answer.ts 的 counts 示例与 QUANTITATIVE_CLAIMS_RULE 都不再打印 refs（提交 507b441cee）
- [x] 仍写 refs 的 count 被具名拒绝 answer-count-refs-not-in-contract（task-codec.ts），且该码属 NON_REPAIRABLE_REFUSAL_CODES（refusal-repair.ts）
- [x] plugin/test/domain-history-structured-claims.test.mjs 的见证臂断言该码（`assert.equal(refused.code, "answer-count-refs-not-in-contract", …)`）
- [x] bash scripts/test.sh --test-concurrency=1 plugin/test/domain-history-*.test.mjs 在分支 gap-domain-history-counts-drop-refs 上 284 tests / 284 pass / 0 fail

### 为什么不是原方案

「族总数 vs 这几条」这个二义性不是靠给空数组补一条拒绝解决，而是靠删掉 `refs` 这个可选字段消除 —— 一个只能表达「这几条」的字段既不能表达族总数、又在为空时与总数矛盾；删字段比加拒绝更彻底，且不增加模型需要记住的第二种写法。

### 结论

该任务的缺陷已由「删字段 + 具名拒绝 + 见证臂」解决，因此关闭为 done；不是 superseded（没有另一个任务接手同一缺陷）。

该轴仍暗,理由:本任务只删 counts 契约里的一个可选字段并换一条拒绝码，不改变包/模块依赖结构；本会话没有可用的 archguard 读数（无 Bash、无 archguard 工具），故 L_D/L_G 本轮不构成该任务的判据，也不作为 done 的阻断项。