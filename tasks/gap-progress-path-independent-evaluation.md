---
id: gap-progress-path-independent-evaluation
title: R7 独立评价与消融：推进效用、合法性、误介入和实验成本分开
status: ready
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

本任务承接原 R5 AC5 的独立逐 run 评分绑定，以及完整 `check.mjs --claim replay` 与 `check.mjs --claim evaluation` 的研究验收责任。R5 仅承担零模型工程安全修复和原始产物完整性/盲评价交接；工程交付不等于实验合规或 Goal 通过。全部 Goal AC 与既有依赖边保持不变。授权来源未核实或超出冻结预算的记录只作诊断/违规材料，不得计入合规 PASS，不得调高预算或编造授权。

## Plan
新增 evaluate.mjs 和 evaluations.jsonl 消费冻结参考、四臂回放记录及反事实记录。按协议预注册的维度逐项评分并链接依据，策略标签可行时隐藏，报告缺失样本、分歧、来源、调用量和成本。比较 B0/B1/P0/P1，并将实际顺序反馈效果与离线描述分开。不给缺值插补或后定阈值。

对原 R5 的 16 条已执行 run 逐条保留独立身份的 judge 记录（evaluator ≠ generator），从 evaluations.jsonl 经 judge-inputs 的 run_id / info_set_sha256 / response_binding 追溯到原始输出、receipts 和整批成本失败账；缺任一判断或绑定必须具名非零退出。分别运行完整 `node experiments/progress-path-repair/check.mjs --claim replay` 与 `node experiments/progress-path-repair/check.mjs --claim evaluation`，不得用交接完整性校验替代研究验收。独立评分可作为诊断留存，但不能修复授权或预算违规：原批实测 22 = 16 + 6 > 16，即使补齐评分也必须拒绝其合规 PASS；授权不明、缺账或篡改分别报告，不以缺值当通过。本任务仍只做离线评分与重算，不发起模型调用。

## AC
- [ ] `node experiments/progress-path-repair/check.mjs --claim evaluation` 重算真实评价记录的来源绑定、评分维度、盲化状态、分歧和成本；载体缺失或未绑定时非零退出。
- [ ] `node --test plugin/test/progress-path-evaluation.test.mjs` 验证各评价维度独立输出且没有单一 composite metric 或临时阈值，并保留 not-evaluated 与争议记录。
- [ ] `node --test plugin/test/progress-path-evaluation.test.mjs` 验证 scorer 输入在可行时不含策略标签，并且不依赖策略生成器给自己的分数。
- [ ] `node --test plugin/test/progress-path-evaluation.test.mjs` 验证 B0/B1/P0/P1 比较来自实际 run records，反馈效用只使用真实顺序执行记录，计划文本不能通过该判据。
- [ ] 承接原 R5 AC5：实际运行完整 `node experiments/progress-path-repair/check.mjs --claim replay` 与 `node experiments/progress-path-repair/check.mjs --claim evaluation`，核验原 16 条已执行 run 全部绑定 evaluations.jsonl 中独立身份（evaluator ≠ generator）的 judge 记录及原始输出、receipts、judge-inputs 和完整成本失败账；缺失或脱绑时具名非零退出。完整研究验收仅可由授权可核、冻结预算合规的真实证据达 PASS；授权不明或超限记录只能作诊断/违规材料，原批 22 > 16 即使补齐独立评分仍不得计入合规 PASS，不得调高预算、编授权或以交接完整代替研究通过；本条不得据该违规批次勾选。

## DoD
独立评价及消融记录可由真实回放/反事实证据重算，各项效用、合法性、误介入、人工裁定、等待/no-go 保持和成本分别披露。研究载体缺失时保留明确未评估，不通过臆造 composite score 或宽松阈值制造结论。

独立逐 run 评分绑定及完整 replay/evaluation 两个研究 claim 的验收由本任务承担，不再作为 R5 工程交付的反向条件。只有真实、独立、来源可核且满足原冻结授权/预算的研究证据可构成合规 PASS；授权不明、预算超限、缺账、篡改和未评估均须如实区分。原批 22 > 16 不因独立评分补齐或工程完成而转为合规，不追认、不扩大预算；研究验收未通过则本任务及 Goal 不得因此宣称完成。

## Touches
- experiments/progress-path-repair/evaluate.mjs (new)
- experiments/progress-path-repair/evaluations.jsonl (new)
- plugin/test/progress-path-evaluation.test.mjs (new)
- tasks/gap-progress-path-independent-evaluation.md

## 授权状态

- **无需授权**：本任务只对已存在的 run/evaluation 载体做离线评分与重算，不发起模型调用。
- 若实现过程中确实需要模型调用，必须回到本任务重新冻结批次并获批，⛔ 不得默认享有 R5 的批次。