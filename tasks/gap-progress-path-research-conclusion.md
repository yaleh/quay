---
id: gap-progress-path-research-conclusion
title: R8 研究结论：元机制的支持、反驳或未区分结果可追溯
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-progress-path-replay-experiment
  - gap-progress-path-counterfactual-experiment
  - gap-progress-path-independent-evaluation
goal_ac: AC-1121
---
## Proposal
仅基于冻结语料和真实完成的对照回放、隔离反事实及独立评价，生成可追溯研究结论。分别呈现证据、解释与不确定性，比较推进结果、合法性与成本，并建议 adopt、shadow、do-not-build 或 need-more-study。结论允许明确反驳机制或结果无法区分；缺预算或实验未运行属于未完成前置，不可包装成终局不确定性。

## Plan
新增 conclude.mjs 与结论报告，读取 R5/R6/R7 已绑定载体并重算其状态、来源和完成判据。逐项归纳支持、反证、分歧、范围限制和未评估原因，避免成本节省等未经测量主张。只有所有必需真实运行完成后才能形成结论性报告；否则 checker 给具名 RED/not-evaluated。任务不创建 Goal S、不编辑其它 goal、不启用生产机制。

## AC
- [ ] `node experiments/progress-path-repair/check.mjs --claim conclusion` 校验结论报告引用与 R5、R6、R7 的真实 run/evaluation 记录匹配；任一前置未完成、未绑定或仅有计划时以非零退出。
- [ ] `node --test plugin/test/progress-path-conclusion.test.mjs` 验证报告分开列明证据、解释、不确定性、适用范围、成本及建议类型，并可表达支持、反驳或未区分结果。
- [ ] `node --test plugin/test/progress-path-conclusion.test.mjs` 验证缺预算或缺真实运行产物不会被记录成 terminal uncertainty、conclusion pass 或研究成功。
- [ ] `node --test plugin/test/progress-path-conclusion.test.mjs` 验证结论生成不创建 Goal S、不更改其它 goal、不启用生产访问，且任何成本节省声明都要求实际测量来源。

## DoD
结论仅在前置研究实际完成并可由 checker 追溯重算时成立，负结果和范围限制都保留；当前缺少的真实实验或授权保持未完成。报告不扩展 goal 范围、不改变生产权限，也不把推测表述成观测结论。

## Touches
- experiments/progress-path-repair/conclude.mjs (new)
- experiments/progress-path-repair/conclusion.md (new)
- plugin/test/progress-path-conclusion.test.mjs (new)
- tasks/gap-progress-path-research-conclusion.md

## 授权状态

- **无需授权**：本任务只读取 R5/R6/R7 已绑定载体并重算，不发起模型调用。
- 结论中任何成本数字必须来自已测量的运行载体（DoD 既有要求），⛔ 不得由本任务估算生成。