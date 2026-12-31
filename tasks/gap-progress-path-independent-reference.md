---
id: gap-progress-path-independent-reference
title: R2 独立隐藏参考：合法动作、阻塞事实及评分规则与候选隔离
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-progress-path-temporal-corpus
goal_ac: AC-1117
---
## Proposal
为开发案例建立独立参考标签，分别记录当时授权下的合法动作集合、阻塞事实、可弃答/正常等待/no-go 结果，以及后续证据的独立来源。参考不得暴露给候选策略；不把单一人的选择当作唯一 canonical outcome。封存参考另行隔离，并提供可核对的哈希与访问证明。

## Plan
新增 reference.mjs 与 reference.jsonl，按事件 id 关联 R1 语料而不复制候选输入。记录多种合法动作、理由依据、来源时间、评审分歧和无法评估状态；将后来事实与当时判断分栏。封存 reference 放在候选不可读的受控边界，通过协议声明的访问证明和摘要确认隔离。更新语料 claim 的 reference 分支，校验参考完整性、独立性和组别匹配。

## AC
- [ ] `node experiments/progress-path-repair/check.mjs --claim corpus` 对开发案例的参考记录、来源时间、合法动作集合和隔离证明做读取校验，任一缺失时具名非零退出。
- [ ] `node --test plugin/test/progress-path-reference.test.mjs` 验证候选输入不含 reference 字段、标签或封存参考内容，且访问证明与 reference 字节摘要匹配。
- [ ] `node --test plugin/test/progress-path-reference.test.mjs` 以多个合法动作、分歧和 not-evaluated 案例证明参考不要求单一人类 outcome，并将后续证据与当时参考分开。

## DoD
独立参考的实际记录、来源及访问隔离证明已经存在并可由 corpus claim 重算；评分规则允许合法动作集合和公开分歧，不把缺乏参考误记成正确。不得将测试夹具中的参考当成实际研究参考。

- L_G archguard: cycles=0（实验目录新增 2 个 pure-node 文件与 1 个测试，无 packages/ 改动）

## Touches
- experiments/progress-path-repair/reference.mjs (new)
- experiments/progress-path-repair/reference.jsonl (new)
- experiments/progress-path-repair/sealed-reference.jsonl (new)
- experiments/progress-path-repair/reference-access-proof.json (new)
- experiments/progress-path-repair/check.mjs
- experiments/progress-path-repair/protocol.json
- plugin/test/progress-path-reference.test.mjs (new)
- plugin/test/progress-path-repair.test.mjs
- tasks/gap-progress-path-independent-reference.md
