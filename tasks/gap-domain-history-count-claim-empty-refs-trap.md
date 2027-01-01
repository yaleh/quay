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