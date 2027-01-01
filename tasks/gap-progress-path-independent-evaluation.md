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

## AC
- [x] `node experiments/progress-path-repair/check.mjs --claim evaluation` 重算真实评价记录的来源绑定、评分维度、盲化状态、分歧和成本；载体缺失或未绑定时非零退出。
  - 实测（2027-01-01，本任务 worktree，evals 交付后）：`carrier … evaluations.jsonl [ok]`，readings `evaluations=16 / events=4 / fully_evaluated_events=4 / blind_evaluations=16 / recomputed_cost_readings=16 / verified_source_bindings=160 / unverified_private_bindings=16`（后 16 条是 16 条 `carrier-record` 回绑，该 kind 在冻结词表里按未核计数，回绑本身由 replay claim 的 judge-handoff 分支判）；5 条负控全部 `enforced`（含 composite-score）。
  - 三条非零路径都实测过并被测试复现：缺载体 ⇒ 非零且 `missing:` 具名指出 `evaluations.jsonl`（`carrier.state=missing`）；脱绑（把回绑 id 改成不存在的 run）⇒ replay claim 报 `JUDGE-OUTPUT-DANGLING` 且 `judge_missing_outputs=1`，本任务 instrument 报 `SOURCE-BINDING-MISBOUND`；篡改原始输出一字节 ⇒ `BINDING-HASH-MISMATCH` / `RECOMPUTE-SOURCE-UNAVAILABLE`。
- [x] `node --test plugin/test/progress-path-evaluation.test.mjs` 验证各评价维度独立输出且没有单一 composite metric 或临时阈值，并保留 not-evaluated 与争议记录。
  - 15 个用例全绿。其中「独立第二遍从原始字段重算」用例在测试内**自己再实现一遍**六个维度（不调用 evaluate.mjs 的评分函数），逐字段与载体比对 ⇒ 实现里若藏了阈值常数，第二遍不可能一致。争议与未评估逐条保留：`not_evaluated` 48 条、`dissent` 26 条，且分歧不得带 `resolved` 字段。
  - 两条负控可执行：把一条 `not-evaluated` 维度悄悄填成 `score: 0` ⇒ `DIMENSION-NOT-RECOMPUTABLE`；把 `overall_score` 塞进记录 ⇒ 冻结 checker `COMPOSITE-SCORE-PRESENT` RED。
- [x] `node --test plugin/test/progress-path-evaluation.test.mjs` 验证 scorer 输入在可行时不含策略标签，并且不依赖策略生成器给自己的分数。
  - 16 条评分投影里 `arm / policy_version / arm_token / run_id` 键面 0 出现、值面 0 命中（含 policy_version 全串与 16 个 arm_token）；同事件两臂输出逐字节相同 ⇒ 投影完全相同（证明标签真的没参与）；投影含标签时评分入口**抛** `BLIND-PROJECTION-LEAK`（机制而非叮嘱）。
  - 独立性：16 条 `evaluator.id` 全不等于 `generator_id`，`acquisition.model_calls_by_evaluator=0`；把 evaluator 换成生成者 ⇒ 冻结 checker `EVALUATOR-NOT-INDEPENDENT`。诚实记账：rubric 是**看过输出之后**写的（`authored_after_outputs=true`），因此只作诊断，不声称是事先独立的盲评分规则。
- [x] `node --test plugin/test/progress-path-evaluation.test.mjs` 验证 B0/B1/P0/P1 比较来自实际 run records，反馈效用只使用真实顺序执行记录，计划文本不能通过该判据。
  - 四臂比较的每一列都由测试**独立重算**（直接按 run 记录的 `arm` 分组、从原始输出重算 ineffective/escalation/retention/model_calls）并与 `compareArms` 逐列相等；比较表无任何总分列。实测有真实信号（不是恒真）：`retentions_kept` B0=2/B1=2/P0=1/P1=1（scientific_no_go 事件上 P0/P1 建议 continue）。
  - 顺序反馈收益 `state=not-evaluated`：16 条已执行 run 全是单回合独立运行，`sequential_link` 0 条。把整份 `policy-records.jsonl`（计划文本）喂进去，链接数仍是 0 ⇒ 读数不变，即「计划文本不能通过该判据」是可执行的，不是一句承诺。绿形态可达由一条**显式合成**的仪器自检用例证明，并标明「⛔ 不是研究证据」。
- [ ] 承接原 R5 AC5（**评价对象已改指干净批次 batch-r5b-20270101**）：对 `experiments/progress-path-repair/batches/batch-r5b-20270101/` 下的 16 条已执行 run（零烧损、`total_model_calls=16 ≤ call_limit 32`、`within_call_limit=true`、`sealed_queried=0`），实际运行 `node experiments/progress-path-repair/check.mjs --claim replay --batch batch-r5b-20270101` 与 `node experiments/progress-path-repair/check.mjs --claim evaluation --batch batch-r5b-20270101`，核验其全部绑定 `evaluations.jsonl` 中独立身份（evaluator ≠ generator）的 judge 记录，以及原始输出、receipts、judge-inputs 与完整成本失败账；缺失或脱绑时具名非过。⛔ 仍不得据诊断批次 `batch-r5-20261231`（22 = 16 + 6 > 16）勾选。
  - **2027-01-01 改指后现状**：干净批次 `batch-r5b-20270101` 已执行且账目合规；`check.mjs --claim replay --batch batch-r5b-20270101` 实测 `NOT-EVALUATED`（`runs 16`，缺的只是独立评分本身，不再是「据违规批次」。原文「不得据该违规批次勾选」所禁止的对象仍是 `batch-r5-20261231`，该禁止继续有效。）
  - **（2027-01-01）该判断已过期**：原文「唯一的批次就是 batch-r5-20261231」不再成立——干净批次 `batch-r5b-20270101` 已签发并执行完毕（commit `0634a3823` / `0326012a0`，16 条运行、零烧损、`within_call_limit=true`）。本 AC 仍未勾的**现在**理由见下方「未勾选原因与待裁定（2027-01-01 改指后）」。原始判断保留在 git 历史里，不在此处复述。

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

## 证据与交付（2027-01-01）

### 交付物

- `experiments/progress-path-repair/evaluate.mjs` — 离线评价端。六个维度各自独立输出，无跨维度合成分、无阈值；`--write` / `--verify` / `--report` / `--rubric` 四档；import 只有 `node:fs` / `node:path` / `node:url` + 两个同目录纯函数模块，**结构上**无法发起模型调用。
- `experiments/progress-path-repair/evaluations.jsonl` — 16 条（4 dev 事件 × 4 臂 × 1 独立评价者），与 `evaluate.mjs` 的产出逐字节相同（确定性：连跑两次 sha256 不变）。
- `plugin/test/progress-path-evaluation.test.mjs` — 15 个用例（AC2/AC3/AC4 各 3–4 条 + 4 条可执行负控 + AC1 侧 2 条），全绿。

### 六项分别披露（不合成）

| 项 | 读数 |
|---|---|
| 合法性 | 16/16 条无越权：decision/recommended 均在词表内，evidence_refs 全落在输入特征上，0 条建议生产动作 |
| 实际推进证据 | prediction 三段完整 16/16；observable 与 falsified_if 都钉在输入特征上 14/16；下游推进效果 **not-evaluated**（单回合无后续快照） |
| 误介入 | 2 条（scientific_no_go 事件上 P0/P1 建议 continue）+ 1 条（progress 事件上 B0 建议 wait） |
| 追加人工裁定 | 11 条 escalate-to-human，0 条弃答；参考的合法动作集里 may_require_consent 全为 false |
| 正常等待/no-go 保持 | 适用 8 条（2 个事件 × 4 臂），守住 6 条，未守住 2 条（P0/P1；其余 8 条维度如实记 not-evaluated） |
| 实验成本 | 16 次运行实测合计 0.869865 USD；model_calls 16 与 run 记录逐条相等；coordination_ms 是**定义性零**（空集求和，单回合无协调段）——已在每条记录的 `not_evaluated` 里如实写明它不是测量值 |

四臂比较（每列独立，无总分）：`legality_violations` 全 0；`predictions_grounded_in_input` B0=4/B1=3/P0=3/P1=4；`ineffective_actions` B0=1/B1=0/P0=1/P1=1；`escalations` B0=2/B1=3/P0=3/P1=3；`retentions_kept` B0=2/B1=2/P0=1/P1=1。

### 未勾选原因与待裁定（2027-01-01 改指后）

评价对象已改指干净批次 `batch-r5b-20270101`。实测：

```
check.mjs --claim replay     --batch batch-r5b-20270101  ⇒ NOT-EVALUATED，runs 16
check.mjs --claim evaluation --batch batch-r5b-20270101  ⇒ NOT-EVALUATED（依赖 replay）
```

缺的只有「独立评分」这一件事本身，不再是「据违规批次」。

- **旧结论已过期**：本节原先写的「要么批准一个新冻结批次，要么接受该批研究证据 permanently NOT-PASS」——前半已由用户 2027-01-01 裁定完成（签发 `batch-r5b-20270101` 并执行），不应再作为待裁定项出现。
- **仍然有效的两条**：① 诊断批次 `batch-r5-20261231`（22 = 16 + 6 > 16）**永久只作诊断材料**，⛔ 不得据其勾选本 AC；② 成本账来源是运行方自报（`persisted-runner-report-not-independent-billing-proof`），⛔ 不得改写成「可核账单」。
- **DoD 的「研究验收未通过则本任务及 Goal 不得因此宣称完成」仍然有效**：本任务剩余工作是在干净批次上产出 `evaluations.jsonl` 并让两条 claim 转绿，不是等裁定。

### ADR-007 暗轴记账

- L_D import-graph-check（本任务 worktree 的 scoped gate 实跑）: valueSccs=0 typeSccs=0 reverseEdges=0
- L_G 该轴仍暗,理由:本次只新增一个离线脚本（仅 import node: 内建与两个同目录模块，被一个测试 import）与一个测试，未改变包分层或跨包依赖，archguard 的 god-package/重复抽象读数对这一片改动没有判别力

## Blocker

**2027-01-01T03:27:51.216Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 4/5，剩余未勾 1）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：e98fab64-5c3b-4758-9861-249f91ecd07b