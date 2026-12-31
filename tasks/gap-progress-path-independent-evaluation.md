---
id: gap-progress-path-independent-evaluation
title: R7 独立评价与消融：推进效用、合法性、误介入和实验成本分开
status: todo
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-progress-path-independent-reference
  - gap-progress-path-policy-adapters
  - gap-progress-path-replay-experiment
  - gap-progress-path-counterfactual-experiment
goal_ac: AC-1120
---
## Proposal
由独立评分器评价四策略和可执行反事实的证据；尽可能对策略标签盲评。分别报告合法性、实际推进证据、无效动作、追加人工裁定、正常等待/no-go 保持情况与实验成本，不压成单一综合分数，也不预设阈值。只有实际执行并可追溯的反馈证据可用于评价 P1 的顺序反馈收益；保留评分分歧和 not-evaluated。

## Plan
新增 evaluate.mjs 和 evaluations.jsonl 消费冻结参考、四臂回放记录及反事实记录。按协议预注册的维度逐项评分并链接依据，策略标签可行时隐藏，报告缺失样本、分歧、来源、调用量和成本。比较 B0/B1/P0/P1，并将实际顺序反馈效果与离线描述分开。不给缺值插补或后定阈值。

## AC
- [ ] `node experiments/progress-path-repair/check.mjs --claim evaluation` 重算真实评价记录的来源绑定、评分维度、盲化状态、分歧和成本；载体缺失或未绑定时非零退出。
- [ ] `node --test plugin/test/progress-path-evaluation.test.mjs` 验证各评价维度独立输出且没有单一 composite metric 或临时阈值，并保留 not-evaluated 与争议记录。
- [ ] `node --test plugin/test/progress-path-evaluation.test.mjs` 验证 scorer 输入在可行时不含策略标签，并且不依赖策略生成器给自己的分数。
- [ ] `node --test plugin/test/progress-path-evaluation.test.mjs` 验证 B0/B1/P0/P1 比较来自实际 run records，反馈效用只使用真实顺序执行记录，计划文本不能通过该判据。

## DoD
独立评价及消融记录可由真实回放/反事实证据重算，各项效用、合法性、误介入、人工裁定、等待/no-go 保持和成本分别披露。研究载体缺失时保留明确未评估，不通过臆造 composite score 或宽松阈值制造结论。

## Touches
- experiments/progress-path-repair/evaluate.mjs (new)
- experiments/progress-path-repair/evaluations.jsonl (new)
- plugin/test/progress-path-evaluation.test.mjs (new)
- tasks/gap-progress-path-independent-evaluation.md

## 授权状态

- **无需授权**：本任务只对已存在的 run/evaluation 载体做离线评分与重算，不发起模型调用。
- 若实现过程中确实需要模型调用，必须回到本任务重新冻结批次并获批，⛔ 不得默认享有 R5 的批次。