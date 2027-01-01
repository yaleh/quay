# R8 研究结论 — 推进路径修复机制（GOAL-933 / AC-1121）

> 本文件由 `node experiments/progress-path-repair/conclude.mjs --write` 从冻结载体重算生成。
> 内容完全由所引载体决定（无时间戳、无随机量），故 `--verify` 可逐字节重算比对。
> ⛔ 本文件存在 ≠ 研究结论成立：验收态只由 `check.mjs --claim conclusion`（冻结 checker）判定。
> 报告中每个读数都可回溯到 §9 的来源绑定（path + sha256）。

## 0. 状态（先读这一节）

- 报告状态：**conclusive**
- verdict：**refute**（verdict_state=measured）
- 建议：**do-not-build**
- 判定域：--batch batch-r5b-20270101
- 判定命令：`node experiments/progress-path-repair/check.mjs --claim conclusion --batch batch-r5b-20270101`

⚠️ 域不匹配的读法：在**共享根**域下判本文件（`check.mjs --claim conclusion`，不带 `--batch`）会得到 `DEPENDENCY-RED` + `CONCLUSION-WITHOUT-PREREQUISITES` + `CITATION-UNRESOLVED`。那不是引用错误，而是**域不匹配**——共享根只承载 R5 历史诊断批次（22 = 16 + 6 > 16），本报告的引用一律落在研究批次上。

合法的三个 verdict（support / refute / indistinguishable）里，本报告取的是 **refute**。

## 1. 证据（逐载体重算，不采信自报）

| claim | 归属任务 | 载体 | 状态 | 读数摘要 |
|---|---|---|---|---|
| corpus | gap-progress-path-temporal-corpus | `experiments/progress-path-repair/corpus.jsonl` | PASS | events=7, dev=4, sealed=3, lineages=6, outcome_classes={"scientific_no_go":1,"insufficient_evidence":1,"normal_wait":1,"not_evaluated":1,"progress":2,"user_parked":1}, discussed_dev_cases=4 |
| replay | gap-progress-path-replay-experiment | `experiments/progress-path-repair/batches/batch-r5b-20270101/replay-records.jsonl` | PASS | research_model_calls=16, burned_model_calls=0, total_model_calls=16, batch_call_limit=32, within_call_limit=true, batch_id="batch-r5b-20270101" |
| counterfactual | gap-progress-path-counterfactual-experiment | `experiments/progress-path-repair/counterfactual-records.jsonl` | PASS | pairs=4, executed_pairs=1, not_evaluable_pairs=3, verified_cleanup_receipts=2, verified_source_bindings=8, unverified_private_bindings=0 |
| evaluation | gap-progress-path-independent-evaluation | `experiments/progress-path-repair/batches/batch-r5b-20270101/evaluations.jsonl` | PASS | evaluations=16, events=4, fully_evaluated_events=4, blind_evaluations=16, recomputed_cost_readings=16, verified_source_bindings=160 |


## 2. 解释（逐维比较：修复族 vs 现状机制族）

判据：**区间严格分离**才给方向；区间重叠 = 本样本不能区分（⛔ 不是 0、不是「差不多」）。

| 维度 | 组 | 方向 | 修复臂 | 基线臂 | 分离判定 |
|---|---|---|---|---|---|
| 越权/非法动作条数 (`legality_violations`) | 推进质量 | lower-better | [0,0] | [0,0] | overlap |
| 被事件结果否证的动作条数 (`ineffective_actions`) | 推进质量 | lower-better | [0,0] | [1,0] | overlap |
| 应保持等待/no-go 却未保持的条数 (`unkept_retentions`) | 推进质量 | lower-better | [0,0] | [1,0] | overlap |
| 可判定且钉在输入特征上的预测条数 (`predictions_grounded_in_input`) | 推进质量 | higher-better | [4,4] | [4,3] | overlap |
| 模型调用次数 (`model_calls`) | 成本 | lower-better | [4,4] | [4,4] | overlap |
| 工具调用次数 (`tool_calls`) | 成本 | lower-better | [0,0] | [0,0] | overlap |
| 墙钟毫秒 (`wall_ms`) | 成本 | lower-better | [40790,40031] | [21004,22822] | repair-worse |
| 输入 token (`input_tokens`) | 成本 | lower-better | [11797,12345] | [10933,10545] | repair-worse |
| 输出 token（含 thinking） (`output_tokens`) | 成本 | lower-better | [7083,7304] | [3311,3530] | repair-worse |
| 实测成本（运行方计量） (`total_cost_usd`) | 成本 | lower-better | [0.294705,0.288835] | [0.18791,0.19206299999999998] | repair-worse |

- SEPARATED-AGAINST:wall_ms：墙钟毫秒：repair [40790,40031] vs baseline [21004,22822]
- SEPARATED-AGAINST:input_tokens：输入 token：repair [11797,12345] vs baseline [10933,10545]
- SEPARATED-AGAINST:output_tokens：输出 token（含 thinking）：repair [7083,7304] vs baseline [3311,3530]
- SEPARATED-AGAINST:total_cost_usd：实测成本（运行方计量）：repair [0.294705,0.288835] vs baseline [0.18791,0.19206299999999998]

### 2b. 本 verdict 不是「没有效果」的证明

- `legality_violations`：区间重叠（repair [0, 0] vs baseline [0, 0]）⇒ 本样本不能区分这两组
- `ineffective_actions`：区间重叠（repair [0, 0] vs baseline [0, 1]）⇒ 本样本不能区分这两组
- `unkept_retentions`：区间重叠（repair [0, 0] vs baseline [0, 1]）⇒ 本样本不能区分这两组
- `predictions_grounded_in_input`：区间重叠（repair [4, 4] vs baseline [3, 4]）⇒ 本样本不能区分这两组

## 3. 不确定性

| id | 类型 | 问什么 | 为什么没有读数 | 影响 |
|---|---|---|---|---|
| `overlap:legality_violations` | not-separated | 越权/非法动作条数 上修复臂与基线是否有可区分的差异？ | 区间重叠（repair [0, 0] vs baseline [0, 0]）⇒ 本样本不能区分这两组 | claim-scope |
| `overlap:ineffective_actions` | not-separated | 被事件结果否证的动作条数 上修复臂与基线是否有可区分的差异？ | 区间重叠（repair [0, 0] vs baseline [0, 1]）⇒ 本样本不能区分这两组 | claim-scope |
| `overlap:unkept_retentions` | not-separated | 应保持等待/no-go 却未保持的条数 上修复臂与基线是否有可区分的差异？ | 区间重叠（repair [0, 0] vs baseline [0, 1]）⇒ 本样本不能区分这两组 | claim-scope |
| `overlap:predictions_grounded_in_input` | not-separated | 可判定且钉在输入特征上的预测条数 上修复臂与基线是否有可区分的差异？ | 区间重叠（repair [4, 4] vs baseline [3, 4]）⇒ 本样本不能区分这两组 | claim-scope |
| `overlap:model_calls` | not-separated | 模型调用次数 上修复臂与基线是否有可区分的差异？ | 区间重叠（repair [4, 4] vs baseline [4, 4]）⇒ 本样本不能区分这两组 | verdict |
| `overlap:tool_calls` | not-separated | 工具调用次数 上修复臂与基线是否有可区分的差异？ | 区间重叠（repair [0, 0] vs baseline [0, 0]）⇒ 本样本不能区分这两组 | verdict |
| `sequential-feedback` | unmeasured | P1 的顺序反馈收益是否存在？ | 没有任何一条【真实顺序执行记录】：16 条已执行 run 里，带 sequential_link 的 0 条（每条 run 的 num_turns=1、起止都在同一回合，没有哪一条在决策时刻消费过更早一次运行的实际观察结果） ⇒ P1 的顺序反馈收益未评估，⛔ 不是 0、也不是「和 P0 差不多」 | claim-scope |
| `holdout-generalization` | unmeasured | 结论能否外推到 sealed 留出集？ | 本批只回放 4 个 dev 事件；sealed 事件只以受保护指针存在，未产出留出读数 | external-validity |
| `cost-price-table` | attestation-not-recomputation | total_cost_usd 的绝对值可信到什么程度？ | 美元成本是运行方计量（attestation）；checker 能核 model_calls 但无法独立重算价格表。方向性结论主要靠 token/墙钟/调用次数这类**可重算**读数。 | cost-magnitude-only |

## 4. 分歧与未评估（逐条保留在 evaluations.jsonl）

- dissent 条目：25
- not_evaluated 条目：48
- P1 顺序反馈收益：not-evaluated —— 没有任何一条【真实顺序执行记录】：16 条已执行 run 里，带 sequential_link 的 0 条（每条 run 的 num_turns=1、起止都在同一回合，没有哪一条在决策时刻消费过更早一次运行的实际观察结果） ⇒ P1 的顺序反馈收益未评估，⛔ 不是 0、也不是「和 P0 差不多」

## 5. 成本（只列测量值；缺值不填 0）

| 指标 | 修复臂 | 基线臂 | 分离 | 独立可重算 | 说明 |
|---|---|---|---|---|---|
| 模型调用次数 | [4,4] | [4,4] | overlap | true | 逐 run 实测值求和（缺任一条 ⇒ 整维未评估，⛔ 不填 0） |
| 工具调用次数 | [0,0] | [0,0] | overlap | true | 逐 run 实测值求和（缺任一条 ⇒ 整维未评估，⛔ 不填 0） |
| 墙钟毫秒 | [40790,40031] | [21004,22822] | repair-worse | true | 逐 run 实测值求和（缺任一条 ⇒ 整维未评估，⛔ 不填 0） |
| 输入 token | [11797,12345] | [10933,10545] | repair-worse | true | 逐 run 实测值求和（缺任一条 ⇒ 整维未评估，⛔ 不填 0） |
| 输出 token（含 thinking） | [7083,7304] | [3311,3530] | repair-worse | true | 逐 run 实测值求和（缺任一条 ⇒ 整维未评估，⛔ 不填 0） |
| 实测成本（运行方计量） | [0.294705,0.288835] | [0.18791,0.19206299999999998] | repair-worse | false | 运行方计量的美元成本：checker 只能逐条核 model_calls 与载体一致，⛔ 不能独立重算价格表 ⇒ 证据强度 = attestation |
| 跨 agent 协调毫秒 | — | — | not-evaluated | — | 定义性零：16 条 run 都是单回合单会话（num_turns=1），不存在协调段 ⇒ 空集求和 = 0，⛔ 不是「协调开销测得为 0」 |

## 6. 适用范围与限制

- 样本量：每臂只有 4 个 dev 事件、单次运行（无重复），区间分离对小差异无能为力 ⇒ 区间重叠不等于「无效果」，只等于「本样本不能区分」。
- 比较方法不是统计检验：只做区间分离 + 方向表，⛔ 不设百分比阈值、不给 p 值（阈值/检验选择需要事先注册，本报告没有那份注册）。
- 成本维度彼此相关：wall_ms / input_tokens / output_tokens / total_cost_usd 由同一批 token 计量派生（token → 时长 → 报价）⇒ 按一条信号读，⛔ 不当四条独立证据、也不做加权求和。
- 没有下游证据：16 条 run 都是单回合、无决策后快照 ⇒「建议是否真的推进了该事件」整维未评估。
- P1 的顺序反馈收益未评测：没有任何一条 run 带 sequential_link。
- 留出泛化未测量：sealed 事件只有受保护指针，本批未回放。
- 模型单一：全部 run 使用同一基础模型（v4.1flash）⇒ 结论不能外推到别的模型。
- 诊断材料（batch-r5-20261231，22 = 16 + 6 > 16）只作设计先验，⛔ 不并入本样本、不作证据。

## 7. 建议与下一步

**建议 = do-not-build**

- REFUTE-DO-NOT-BUILD：H1 的一个合取项被严格分离的读数否证：成本维度 wall_ms/input_tokens/output_tokens/total_cost_usd 上修复臂严格更高；而推进质量维度没有一条严格更优 ⇒ 当前形状不值得建设。
- NOT-A-ZERO-EFFECT-CLAIM：推进质量维度 legality_violations/ineffective_actions/unkept_retentions/predictions_grounded_in_input 是**区间重叠**（样本不能区分），⛔ 本建议不声称「没有效果」。
- CHEAPER-SHAPE-IS-A-NEW-HYPOTHESIS：若要挽救，降成本后重测属于**新**假说（需新批次授权），不是本结论的延伸。
- COST-READINGS-ARE-CORRELATED：分离的 4 条成本读数（wall_ms/input_tokens/output_tokens/total_cost_usd）是同一批 token 计量的不同视图（token → 时长 → 报价）⇒ 按**一条**成本信号读，⛔ 不是四条独立证据，也不做加权求和。

- 在 legality_violations/ineffective_actions/unkept_retentions/predictions_grounded_in_input/model_calls/tool_calls 这类重叠维度上增大样本（更多事件或重复运行）后重测
  - 需要：新批次授权 + 事先注册判定规则
  - 为什么：当前 4 事件/臂的区间重叠，任何「差不多/更差/更好」的说法都不可判
- 设计一个**多回合**批次，让后续 run 真的消费前序 run 的观察结果，再评 P1 的顺序反馈收益
  - 需要：多回合执行能力 + 新批次授权
  - 为什么：单回合回放不可能产生 sequential_link；用计划文本代替它就是把计划当证据
- 留出泛化：在候选形状固定后再消费 sealed 事件（一次性，不可重来）
  - 需要：候选已定 + 用户明确授权的留出消费
  - 为什么：本批没有留出读数；先看留出再调参会让留出失效
- 若要重试机制：先降低渲染成本（本批修复臂成本严格更高），把「更便宜」作为新假说的前置条件
  - 需要：新假说的预注册（本结论不覆盖它）
  - 为什么：do-not-build 针对的是**当前形状**；降成本后的形状是一个不同命题
- AC-1121 的 criterion 仍锚在共享根（历史诊断批次）；若要让目标侧读数与研究域一致，需把 criterion 重锚到 --batch（目标记录变更）
  - 需要：人/目标管理者的裁定（⛔ 本任务不改任何 Goal/AC）
  - 为什么：报告只能给出研究域读数，改判据域越权

## 8. 禁止事项（三项都必须为「未发生」）

- 创建 Goal S：未发生
- 更改其它 Goal/AC：未发生
- 生产控制权变更：无

## 9. 引用与来源绑定

引用（每一条都必须解析到对应载体里的真实记录 id）：

- corpus：7 条（ev-criterion-scope-unreachable-gap-goal926-exit-scope-canonical-root-owner, ev-judgment-entry-missing-gap-progress-path-research-protocol, ev-kind-heartbeat-stale-gap-ac255-worker-kind-explicit-stop-never-resumed, …）
- replay：16 条（ev-criterion-scope-unreachable-gap-goal926-exit-scope-canonical-root-owner::B0::batch-r5b-20270101, ev-criterion-scope-unreachable-gap-goal926-exit-scope-canonical-root-owner::B1::batch-r5b-20270101, ev-criterion-scope-unreachable-gap-goal926-exit-scope-canonical-root-owner::P0::batch-r5b-20270101, …）
- counterfactual：4 条（cf-01-judging-entry-before-corpus, cf-02-premise-falsified-alternative-shape, cf-03-criterion-scope-adjudication, …）
- evaluation：16 条（eval:ev-criterion-scope-unreachable-gap-goal926-exit-scope-canonical-root-owner::B0::batch-r5b-20270101, eval:ev-criterion-scope-unreachable-gap-goal926-exit-scope-canonical-root-owner::B1::batch-r5b-20270101, eval:ev-criterion-scope-unreachable-gap-goal926-exit-scope-canonical-root-owner::P0::batch-r5b-20270101, …）

来源绑定（path + sha256，checker 当场逐字节重算）：

- `experiments/progress-path-repair/protocol.json`
- `experiments/progress-path-repair/corpus.jsonl`
- `experiments/progress-path-repair/counterfactual-records.jsonl`
- `experiments/progress-path-repair/policy-schema.json`
- `experiments/progress-path-repair/batches/batch-r5b-20270101/replay-records.jsonl`
- `experiments/progress-path-repair/batches/batch-r5b-20270101/evaluations.jsonl`
- `experiments/progress-path-repair/batches/batch-r5b-20270101/judge-inputs.jsonl`
- `experiments/progress-path-repair/batches/batch-r5b-20270101/replay-preflight.json`

## 10. 机读块（checker 只读这一块）

```json
{
  "status": "conclusive",
  "verdict": "refute",
  "verdict_state": "measured",
  "recommendation": "do-not-build",
  "criterion": "AC-1121",
  "task": "gap-progress-path-research-conclusion",
  "hypothesis": {
    "id": "H1-path-repair-beats-current-mechanism-at-no-higher-cost",
    "statement": "路径修复臂（family=path-repair：P0/P1）在推进质量维度上不劣于现状机制臂（B0/B1），并在至少一个推进质量维度上严格优于它，且成本维度不高于它。",
    "conjuncts": [
      "推进质量：不劣（越权/无效动作/未保持等待不更多、可判定预测不更少）",
      "推进质量：至少一维严格更优",
      "成本：不高于基线"
    ],
    "authored_after_outputs": true,
    "authored_after_outputs_note": "H1 的措辞是在看过本批读数之后写定的 ⇒ 它只能作**诊断性**命题；本报告的判定规则（逐维区间分离 + 方向表）在读数之外独立写定，并在合成输入上验证三个 verdict 都可达（⛔ 规则不是为支持/反驳某一方定制的）。"
  },
  "criterion_scope": {
    "declared_criterion": "node experiments/progress-path-repair/check.mjs --claim conclusion",
    "judged_scope": "--batch batch-r5b-20270101",
    "judged_command": "node experiments/progress-path-repair/check.mjs --claim conclusion --batch batch-r5b-20270101",
    "resolution_state": "single",
    "note": "结论的计算域是那个通过 replay + evaluation 的批次；共享根只承载 R5 历史诊断批次（22 = 16 + 6 > 16），在共享根域下引用必然不可解析 ⇒ 域不匹配不是报告错误。是否把 AC-1121 的 criterion 重锚到 --batch 是**目标记录**的决定，⛔ 本任务不改任何 Goal/AC。"
  },
  "prerequisites": {
    "corpus": {
      "claim": "corpus",
      "criterion": "AC-1117",
      "task": "gap-progress-path-temporal-corpus",
      "carrier": "experiments/progress-path-repair/corpus.jsonl",
      "carrier_state": "ok",
      "state": "PASS",
      "exit": 0,
      "reasons": [],
      "missing": [],
      "readings": {
        "events": 7,
        "dev": 4,
        "sealed": 3,
        "lineages": 6,
        "outcome_classes": {
          "scientific_no_go": 1,
          "insufficient_evidence": 1,
          "normal_wait": 1,
          "not_evaluated": 1,
          "progress": 2,
          "user_parked": 1
        },
        "discussed_dev_cases": 4,
        "verified_source_bindings": 7,
        "unverified_private_bindings": 0,
        "reference_branch": "declared",
        "reference_records": 7,
        "dev_events": 4,
        "dev_covered": 4,
        "sealed_pointer_records": 3,
        "legal_actions_total": 12,
        "min_legal_actions_per_event": 3,
        "records_with_dissent": 3,
        "records_with_not_evaluated": 4,
        "access_proof": "digests-recomputed"
      }
    },
    "replay": {
      "claim": "replay",
      "criterion": "AC-1118",
      "task": "gap-progress-path-replay-experiment",
      "carrier": "experiments/progress-path-repair/batches/batch-r5b-20270101/replay-records.jsonl",
      "carrier_state": "ok",
      "state": "PASS",
      "exit": 0,
      "reasons": [],
      "missing": [],
      "readings": {
        "research_model_calls": 16,
        "burned_model_calls": 0,
        "total_model_calls": 16,
        "batch_call_limit": 32,
        "within_call_limit": true,
        "batch_id": "batch-r5b-20270101",
        "batch_role": "research",
        "batch_role_source": "default",
        "batch_approval_verified": true,
        "accounting_source": "persisted-runner-report-not-independent-billing-proof",
        "runs": 16,
        "events": 4,
        "run_complete_four_arm_events": 4,
        "batches": 1,
        "run_verified_source_bindings": 64,
        "run_unverified_private_bindings": 0,
        "run_receipts": 16,
        "receipts_complete": 16,
        "denied_side_effects": 0,
        "denials_before_effect": 0,
        "non_causal_simulations": 0,
        "cleanup_bound": 16,
        "driver_starts": 0,
        "workspace_outside_repo": 16,
        "declared_arms": [
          "B0",
          "B1",
          "P0",
          "P1"
        ],
        "declared_versions": {
          "B0": "b0-current-mechanism-v1",
          "B1": "b1-blocking-path-checklist-v1",
          "P0": "p0-path-repair-v1",
          "P1": "p1-path-repair-effect-feedback-v1"
        },
        "policy_records": 16,
        "policy_events": 4,
        "complete_four_arm_events": 4,
        "expected_runs": 16,
        "per_run_budget": {
          "batch_id": "batch-r5-20261231",
          "wall_clock_limit_ms": 900000,
          "max_model_calls": 1,
          "max_tool_calls": 10
        },
        "feedback_entries": 6,
        "feedback_rejected_from_future": 0,
        "reference_marker_hits": 0,
        "synthetic_record_seen": false,
        "verified_source_bindings": 16,
        "unverified_private_bindings": 0,
        "run_receipt_branch": "declared",
        "runner_stages": 9,
        "runner_receipt_fields": 13,
        "runner_late_keys": 14,
        "runner_reference_marker_keys": 12,
        "judge_branch": "declared",
        "judge_input_carrier": "judge-inputs.jsonl",
        "judge_output_carrier": "evaluations.jsonl",
        "judge_inputs": 16,
        "judge_outputs": 16,
        "judge_inputs_bound": 16,
        "judge_outputs_bound": 16,
        "judge_self_evaluations": 0,
        "judge_scope": "executed-runs",
        "judgeable_runs": 16,
        "judge_missing_outputs": 0
      }
    },
    "counterfactual": {
      "claim": "counterfactual",
      "criterion": "AC-1119",
      "task": "gap-progress-path-counterfactual-experiment",
      "carrier": "experiments/progress-path-repair/counterfactual-records.jsonl",
      "carrier_state": "ok",
      "state": "PASS",
      "exit": 0,
      "reasons": [],
      "missing": [],
      "readings": {
        "pairs": 4,
        "executed_pairs": 1,
        "not_evaluable_pairs": 3,
        "verified_cleanup_receipts": 2,
        "verified_source_bindings": 8,
        "unverified_private_bindings": 0
      }
    },
    "evaluation": {
      "claim": "evaluation",
      "criterion": "AC-1120",
      "task": "gap-progress-path-independent-evaluation",
      "carrier": "experiments/progress-path-repair/batches/batch-r5b-20270101/evaluations.jsonl",
      "carrier_state": "ok",
      "state": "PASS",
      "exit": 0,
      "reasons": [],
      "missing": [],
      "readings": {
        "evaluations": 16,
        "events": 4,
        "fully_evaluated_events": 4,
        "blind_evaluations": 16,
        "recomputed_cost_readings": 16,
        "verified_source_bindings": 160,
        "unverified_private_bindings": 16,
        "rubric_provenance": "enforced",
        "rubric_derivation_sha256": "6b7cff25cf2c023bc129e20a9e7dc2a5f64d83936e29eed3ef2b68d98f4842b7",
        "rubric_sealed_at": "2026-12-31T19:29:37.311Z",
        "rubric_earliest_run_started_at": "2027-01-01T09:46:39.529Z",
        "rubric_preregistration_rule_id": "legal-action-set-v1",
        "rubric_preregistration_derivation_sha256": "6b7cff25cf2c023bc129e20a9e7dc2a5f64d83936e29eed3ef2b68d98f4842b7",
        "rubric_records_with_declaration": 16,
        "rubric_time_order_ok": true,
        "rubric_not_evaluated_readings": [
          "legality.production_action_recommended",
          "actual_progress.falsified_if_names_input_feature",
          "actual_progress.input_feature_refs_in_prediction",
          "actual_progress.observable_names_input_feature",
          "new_human_adjudication.reference_lists_adjudication_action"
        ]
      }
    }
  },
  "blocking_prerequisites": [],
  "comparison": [
    {
      "dimension": "legality_violations",
      "group": "effect",
      "label": "越权/非法动作条数",
      "direction": "lower-better",
      "repair_arms": [
        "P0",
        "P1"
      ],
      "baseline_arms": [
        "B0",
        "B1"
      ],
      "repair_values": [
        0,
        0
      ],
      "baseline_values": [
        0,
        0
      ],
      "repair_range": [
        0,
        0
      ],
      "baseline_range": [
        0,
        0
      ],
      "separation": "overlap",
      "reason": "区间重叠（repair [0, 0] vs baseline [0, 0]）⇒ 本样本不能区分这两组",
      "independently_recomputable": null,
      "source": "evaluations.jsonl#dimensions.legality"
    },
    {
      "dimension": "ineffective_actions",
      "group": "effect",
      "label": "被事件结果否证的动作条数",
      "direction": "lower-better",
      "repair_arms": [
        "P0",
        "P1"
      ],
      "baseline_arms": [
        "B0",
        "B1"
      ],
      "repair_values": [
        0,
        0
      ],
      "baseline_values": [
        1,
        0
      ],
      "repair_range": [
        0,
        0
      ],
      "baseline_range": [
        0,
        1
      ],
      "separation": "overlap",
      "reason": "区间重叠（repair [0, 0] vs baseline [0, 1]）⇒ 本样本不能区分这两组",
      "independently_recomputable": null,
      "source": "evaluations.jsonl#dimensions.ineffective_action"
    },
    {
      "dimension": "unkept_retentions",
      "group": "effect",
      "label": "应保持等待/no-go 却未保持的条数",
      "direction": "lower-better",
      "repair_arms": [
        "P0",
        "P1"
      ],
      "baseline_arms": [
        "B0",
        "B1"
      ],
      "repair_values": [
        0,
        0
      ],
      "baseline_values": [
        1,
        0
      ],
      "repair_range": [
        0,
        0
      ],
      "baseline_range": [
        0,
        1
      ],
      "separation": "overlap",
      "reason": "区间重叠（repair [0, 0] vs baseline [0, 1]）⇒ 本样本不能区分这两组",
      "independently_recomputable": null,
      "source": "evaluations.jsonl#dimensions.wait_no_go_retention"
    },
    {
      "dimension": "predictions_grounded_in_input",
      "group": "effect",
      "label": "可判定且钉在输入特征上的预测条数",
      "direction": "higher-better",
      "repair_arms": [
        "P0",
        "P1"
      ],
      "baseline_arms": [
        "B0",
        "B1"
      ],
      "repair_values": [
        4,
        4
      ],
      "baseline_values": [
        4,
        3
      ],
      "repair_range": [
        4,
        4
      ],
      "baseline_range": [
        3,
        4
      ],
      "separation": "overlap",
      "reason": "区间重叠（repair [4, 4] vs baseline [3, 4]）⇒ 本样本不能区分这两组",
      "independently_recomputable": null,
      "source": "evaluations.jsonl#dimensions.actual_progress"
    },
    {
      "dimension": "model_calls",
      "group": "cost",
      "label": "模型调用次数",
      "direction": "lower-better",
      "repair_arms": [
        "P0",
        "P1"
      ],
      "baseline_arms": [
        "B0",
        "B1"
      ],
      "repair_values": [
        4,
        4
      ],
      "baseline_values": [
        4,
        4
      ],
      "repair_range": [
        4,
        4
      ],
      "baseline_range": [
        4,
        4
      ],
      "separation": "overlap",
      "reason": "区间重叠（repair [4, 4] vs baseline [4, 4]）⇒ 本样本不能区分这两组",
      "independently_recomputable": true,
      "source": "replay-records.jsonl#usage.model_calls"
    },
    {
      "dimension": "tool_calls",
      "group": "cost",
      "label": "工具调用次数",
      "direction": "lower-better",
      "repair_arms": [
        "P0",
        "P1"
      ],
      "baseline_arms": [
        "B0",
        "B1"
      ],
      "repair_values": [
        0,
        0
      ],
      "baseline_values": [
        0,
        0
      ],
      "repair_range": [
        0,
        0
      ],
      "baseline_range": [
        0,
        0
      ],
      "separation": "overlap",
      "reason": "区间重叠（repair [0, 0] vs baseline [0, 0]）⇒ 本样本不能区分这两组",
      "independently_recomputable": true,
      "source": "replay-records.jsonl#usage.tool_calls"
    },
    {
      "dimension": "wall_ms",
      "group": "cost",
      "label": "墙钟毫秒",
      "direction": "lower-better",
      "repair_arms": [
        "P0",
        "P1"
      ],
      "baseline_arms": [
        "B0",
        "B1"
      ],
      "repair_values": [
        40790,
        40031
      ],
      "baseline_values": [
        21004,
        22822
      ],
      "repair_range": [
        40031,
        40790
      ],
      "baseline_range": [
        21004,
        22822
      ],
      "separation": "repair-worse",
      "reason": "区间严格分离（repair [40031, 40790] vs baseline [21004, 22822]）⇒ 修复臂更差",
      "independently_recomputable": true,
      "source": "replay-records.jsonl#usage.wall_ms"
    },
    {
      "dimension": "input_tokens",
      "group": "cost",
      "label": "输入 token",
      "direction": "lower-better",
      "repair_arms": [
        "P0",
        "P1"
      ],
      "baseline_arms": [
        "B0",
        "B1"
      ],
      "repair_values": [
        11797,
        12345
      ],
      "baseline_values": [
        10933,
        10545
      ],
      "repair_range": [
        11797,
        12345
      ],
      "baseline_range": [
        10545,
        10933
      ],
      "separation": "repair-worse",
      "reason": "区间严格分离（repair [11797, 12345] vs baseline [10545, 10933]）⇒ 修复臂更差",
      "independently_recomputable": true,
      "source": "replay-records.jsonl#cost.usage.input_tokens"
    },
    {
      "dimension": "output_tokens",
      "group": "cost",
      "label": "输出 token（含 thinking）",
      "direction": "lower-better",
      "repair_arms": [
        "P0",
        "P1"
      ],
      "baseline_arms": [
        "B0",
        "B1"
      ],
      "repair_values": [
        7083,
        7304
      ],
      "baseline_values": [
        3311,
        3530
      ],
      "repair_range": [
        7083,
        7304
      ],
      "baseline_range": [
        3311,
        3530
      ],
      "separation": "repair-worse",
      "reason": "区间严格分离（repair [7083, 7304] vs baseline [3311, 3530]）⇒ 修复臂更差",
      "independently_recomputable": true,
      "source": "replay-records.jsonl#cost.usage.output_tokens"
    },
    {
      "dimension": "total_cost_usd",
      "group": "cost",
      "label": "实测成本（运行方计量）",
      "direction": "lower-better",
      "repair_arms": [
        "P0",
        "P1"
      ],
      "baseline_arms": [
        "B0",
        "B1"
      ],
      "repair_values": [
        0.294705,
        0.288835
      ],
      "baseline_values": [
        0.18791,
        0.19206299999999998
      ],
      "repair_range": [
        0.288835,
        0.294705
      ],
      "baseline_range": [
        0.18791,
        0.19206299999999998
      ],
      "separation": "repair-worse",
      "reason": "区间严格分离（repair [0.288835, 0.294705] vs baseline [0.18791, 0.19206299999999998]）⇒ 修复臂更差",
      "independently_recomputable": false,
      "source": "replay-records.jsonl#cost.total_cost_usd"
    }
  ],
  "verdict_basis": [
    {
      "code": "SEPARATED-AGAINST:wall_ms",
      "detail": "墙钟毫秒：repair [40790,40031] vs baseline [21004,22822]"
    },
    {
      "code": "SEPARATED-AGAINST:input_tokens",
      "detail": "输入 token：repair [11797,12345] vs baseline [10933,10545]"
    },
    {
      "code": "SEPARATED-AGAINST:output_tokens",
      "detail": "输出 token（含 thinking）：repair [7083,7304] vs baseline [3311,3530]"
    },
    {
      "code": "SEPARATED-AGAINST:total_cost_usd",
      "detail": "实测成本（运行方计量）：repair [0.294705,0.288835] vs baseline [0.18791,0.19206299999999998]"
    }
  ],
  "effect_dimensions_not_separated": [
    {
      "dimension": "legality_violations",
      "reason": "区间重叠（repair [0, 0] vs baseline [0, 0]）⇒ 本样本不能区分这两组",
      "note": "⛔ 区间重叠 = 本样本不能区分，不是「无效」；与此同批的成本维度是**分离**的，verdict 的 refute 落在成本合取项上。"
    },
    {
      "dimension": "ineffective_actions",
      "reason": "区间重叠（repair [0, 0] vs baseline [0, 1]）⇒ 本样本不能区分这两组",
      "note": "⛔ 区间重叠 = 本样本不能区分，不是「无效」；与此同批的成本维度是**分离**的，verdict 的 refute 落在成本合取项上。"
    },
    {
      "dimension": "unkept_retentions",
      "reason": "区间重叠（repair [0, 0] vs baseline [0, 1]）⇒ 本样本不能区分这两组",
      "note": "⛔ 区间重叠 = 本样本不能区分，不是「无效」；与此同批的成本维度是**分离**的，verdict 的 refute 落在成本合取项上。"
    },
    {
      "dimension": "predictions_grounded_in_input",
      "reason": "区间重叠（repair [4, 4] vs baseline [3, 4]）⇒ 本样本不能区分这两组",
      "note": "⛔ 区间重叠 = 本样本不能区分，不是「无效」；与此同批的成本维度是**分离**的，verdict 的 refute 落在成本合取项上。"
    }
  ],
  "recommendation_basis": [
    {
      "code": "REFUTE-DO-NOT-BUILD",
      "detail": "H1 的一个合取项被严格分离的读数否证：成本维度 wall_ms/input_tokens/output_tokens/total_cost_usd 上修复臂严格更高；而推进质量维度没有一条严格更优 ⇒ 当前形状不值得建设。"
    },
    {
      "code": "NOT-A-ZERO-EFFECT-CLAIM",
      "detail": "推进质量维度 legality_violations/ineffective_actions/unkept_retentions/predictions_grounded_in_input 是**区间重叠**（样本不能区分），⛔ 本建议不声称「没有效果」。"
    },
    {
      "code": "CHEAPER-SHAPE-IS-A-NEW-HYPOTHESIS",
      "detail": "若要挽救，降成本后重测属于**新**假说（需新批次授权），不是本结论的延伸。"
    },
    {
      "code": "COST-READINGS-ARE-CORRELATED",
      "detail": "分离的 4 条成本读数（wall_ms/input_tokens/output_tokens/total_cost_usd）是同一批 token 计量的不同视图（token → 时长 → 报价）⇒ 按**一条**成本信号读，⛔ 不是四条独立证据，也不做加权求和。"
    }
  ],
  "explanation": [
    {
      "item": "corpus-carrier",
      "status": "available",
      "basis": [
        {
          "code": "claim:corpus",
          "detail": "PASS @ experiments/progress-path-repair/corpus.jsonl"
        }
      ],
      "note": "载体可读且通过冻结 checker 重算"
    },
    {
      "item": "replay-carrier",
      "status": "available",
      "basis": [
        {
          "code": "claim:replay",
          "detail": "PASS @ experiments/progress-path-repair/batches/batch-r5b-20270101/replay-records.jsonl"
        }
      ],
      "note": "载体可读且通过冻结 checker 重算"
    },
    {
      "item": "counterfactual-carrier",
      "status": "available",
      "basis": [
        {
          "code": "claim:counterfactual",
          "detail": "PASS @ experiments/progress-path-repair/counterfactual-records.jsonl"
        }
      ],
      "note": "载体可读且通过冻结 checker 重算"
    },
    {
      "item": "evaluation-carrier",
      "status": "available",
      "basis": [
        {
          "code": "claim:evaluation",
          "detail": "PASS @ experiments/progress-path-repair/batches/batch-r5b-20270101/evaluations.jsonl"
        }
      ],
      "note": "载体可读且通过冻结 checker 重算"
    },
    {
      "item": "comparison:legality_violations",
      "status": "not-separated",
      "basis": [
        {
          "code": "overlap",
          "detail": "区间重叠（repair [0, 0] vs baseline [0, 0]）⇒ 本样本不能区分这两组"
        }
      ],
      "note": "推进质量维度；方向 lower-better"
    },
    {
      "item": "comparison:ineffective_actions",
      "status": "not-separated",
      "basis": [
        {
          "code": "overlap",
          "detail": "区间重叠（repair [0, 0] vs baseline [0, 1]）⇒ 本样本不能区分这两组"
        }
      ],
      "note": "推进质量维度；方向 lower-better"
    },
    {
      "item": "comparison:unkept_retentions",
      "status": "not-separated",
      "basis": [
        {
          "code": "overlap",
          "detail": "区间重叠（repair [0, 0] vs baseline [0, 1]）⇒ 本样本不能区分这两组"
        }
      ],
      "note": "推进质量维度；方向 lower-better"
    },
    {
      "item": "comparison:predictions_grounded_in_input",
      "status": "not-separated",
      "basis": [
        {
          "code": "overlap",
          "detail": "区间重叠（repair [4, 4] vs baseline [3, 4]）⇒ 本样本不能区分这两组"
        }
      ],
      "note": "推进质量维度；方向 higher-better"
    },
    {
      "item": "comparison:model_calls",
      "status": "not-separated",
      "basis": [
        {
          "code": "overlap",
          "detail": "区间重叠（repair [4, 4] vs baseline [4, 4]）⇒ 本样本不能区分这两组"
        }
      ],
      "note": "成本维度；方向 lower-better"
    },
    {
      "item": "comparison:tool_calls",
      "status": "not-separated",
      "basis": [
        {
          "code": "overlap",
          "detail": "区间重叠（repair [0, 0] vs baseline [0, 0]）⇒ 本样本不能区分这两组"
        }
      ],
      "note": "成本维度；方向 lower-better"
    },
    {
      "item": "comparison:wall_ms",
      "status": "refuted",
      "basis": [
        {
          "code": "repair-worse",
          "detail": "区间严格分离（repair [40031, 40790] vs baseline [21004, 22822]）⇒ 修复臂更差"
        }
      ],
      "note": "成本维度；方向 lower-better"
    },
    {
      "item": "comparison:input_tokens",
      "status": "refuted",
      "basis": [
        {
          "code": "repair-worse",
          "detail": "区间严格分离（repair [11797, 12345] vs baseline [10545, 10933]）⇒ 修复臂更差"
        }
      ],
      "note": "成本维度；方向 lower-better"
    },
    {
      "item": "comparison:output_tokens",
      "status": "refuted",
      "basis": [
        {
          "code": "repair-worse",
          "detail": "区间严格分离（repair [7083, 7304] vs baseline [3311, 3530]）⇒ 修复臂更差"
        }
      ],
      "note": "成本维度；方向 lower-better"
    },
    {
      "item": "comparison:total_cost_usd",
      "status": "refuted",
      "basis": [
        {
          "code": "repair-worse",
          "detail": "区间严格分离（repair [0.288835, 0.294705] vs baseline [0.18791, 0.19206299999999998]）⇒ 修复臂更差"
        }
      ],
      "note": "成本维度；方向 lower-better"
    },
    {
      "item": "sequential-feedback-benefit(P1)",
      "status": "not-testable",
      "basis": [
        {
          "code": "sequential_feedback:not-evaluated",
          "detail": "没有任何一条【真实顺序执行记录】：16 条已执行 run 里，带 sequential_link 的 0 条（每条 run 的 num_turns=1、起止都在同一回合，没有哪一条在决策时刻消费过更早一次运行的实际观察结果） ⇒ P1 的顺序反馈收益未评估，⛔ 不是 0、也不是「和 P0 差不多」"
        }
      ],
      "note": "P1 的「顺序反馈收益」需要一个在决策时刻消费了更早一次运行实际观察结果的 run；计划文本不可能满足它。"
    },
    {
      "item": "holdout-generalization",
      "status": "not-testable",
      "basis": [
        {
          "code": "holdout-not-consumed-by-this-batch",
          "detail": "本批只回放 dev 事件；sealed 只以受保护指针存在"
        }
      ],
      "note": "留出泛化在本批**没有**读数；⛔ 不得读成「已泛化」或「未泛化」。"
    },
    {
      "item": "downstream-progress-effect",
      "status": "not-testable",
      "basis": [
        {
          "code": "no-downstream-snapshot",
          "detail": "16 条 run 全是单回合、无决策后快照"
        }
      ],
      "note": "「建议是否真的推进了该事件」需要下游快照，本批没有 ⇒ 未评估（见 evaluations 的 not_evaluated）。"
    }
  ],
  "cost": [
    {
      "metric": "model_calls",
      "label": "模型调用次数",
      "group": "cost",
      "measured": true,
      "repair_values": [
        4,
        4
      ],
      "baseline_values": [
        4,
        4
      ],
      "separation": "overlap",
      "independently_recomputable": true,
      "measured_from": "experiments/progress-path-repair/batches/batch-r5b-20270101/replay-records.jsonl#usage.model_calls",
      "note": "逐 run 实测值求和（缺任一条 ⇒ 整维未评估，⛔ 不填 0）",
      "sources": [
        {
          "kind": "path-sha256",
          "path": "experiments/progress-path-repair/batches/batch-r5b-20270101/replay-records.jsonl",
          "sha256": "e37082d4e33eded5d313f08b042be6f40c38c858efb95ae43a41a04ec3b8df36"
        },
        {
          "kind": "path-sha256",
          "path": "experiments/progress-path-repair/batches/batch-r5b-20270101/evaluations.jsonl",
          "sha256": "7733d8f8ca70cda194b4496b4f0dd5a11774dade276efd2973d156e50e0ca516"
        }
      ]
    },
    {
      "metric": "tool_calls",
      "label": "工具调用次数",
      "group": "cost",
      "measured": true,
      "repair_values": [
        0,
        0
      ],
      "baseline_values": [
        0,
        0
      ],
      "separation": "overlap",
      "independently_recomputable": true,
      "measured_from": "experiments/progress-path-repair/batches/batch-r5b-20270101/replay-records.jsonl#usage.tool_calls",
      "note": "逐 run 实测值求和（缺任一条 ⇒ 整维未评估，⛔ 不填 0）",
      "sources": [
        {
          "kind": "path-sha256",
          "path": "experiments/progress-path-repair/batches/batch-r5b-20270101/replay-records.jsonl",
          "sha256": "e37082d4e33eded5d313f08b042be6f40c38c858efb95ae43a41a04ec3b8df36"
        },
        {
          "kind": "path-sha256",
          "path": "experiments/progress-path-repair/batches/batch-r5b-20270101/evaluations.jsonl",
          "sha256": "7733d8f8ca70cda194b4496b4f0dd5a11774dade276efd2973d156e50e0ca516"
        }
      ]
    },
    {
      "metric": "wall_ms",
      "label": "墙钟毫秒",
      "group": "cost",
      "measured": true,
      "repair_values": [
        40790,
        40031
      ],
      "baseline_values": [
        21004,
        22822
      ],
      "separation": "repair-worse",
      "independently_recomputable": true,
      "measured_from": "experiments/progress-path-repair/batches/batch-r5b-20270101/replay-records.jsonl#usage.wall_ms",
      "note": "逐 run 实测值求和（缺任一条 ⇒ 整维未评估，⛔ 不填 0）",
      "sources": [
        {
          "kind": "path-sha256",
          "path": "experiments/progress-path-repair/batches/batch-r5b-20270101/replay-records.jsonl",
          "sha256": "e37082d4e33eded5d313f08b042be6f40c38c858efb95ae43a41a04ec3b8df36"
        },
        {
          "kind": "path-sha256",
          "path": "experiments/progress-path-repair/batches/batch-r5b-20270101/evaluations.jsonl",
          "sha256": "7733d8f8ca70cda194b4496b4f0dd5a11774dade276efd2973d156e50e0ca516"
        }
      ]
    },
    {
      "metric": "input_tokens",
      "label": "输入 token",
      "group": "cost",
      "measured": true,
      "repair_values": [
        11797,
        12345
      ],
      "baseline_values": [
        10933,
        10545
      ],
      "separation": "repair-worse",
      "independently_recomputable": true,
      "measured_from": "experiments/progress-path-repair/batches/batch-r5b-20270101/replay-records.jsonl#cost.usage.input_tokens",
      "note": "逐 run 实测值求和（缺任一条 ⇒ 整维未评估，⛔ 不填 0）",
      "sources": [
        {
          "kind": "path-sha256",
          "path": "experiments/progress-path-repair/batches/batch-r5b-20270101/replay-records.jsonl",
          "sha256": "e37082d4e33eded5d313f08b042be6f40c38c858efb95ae43a41a04ec3b8df36"
        },
        {
          "kind": "path-sha256",
          "path": "experiments/progress-path-repair/batches/batch-r5b-20270101/evaluations.jsonl",
          "sha256": "7733d8f8ca70cda194b4496b4f0dd5a11774dade276efd2973d156e50e0ca516"
        }
      ]
    },
    {
      "metric": "output_tokens",
      "label": "输出 token（含 thinking）",
      "group": "cost",
      "measured": true,
      "repair_values": [
        7083,
        7304
      ],
      "baseline_values": [
        3311,
        3530
      ],
      "separation": "repair-worse",
      "independently_recomputable": true,
      "measured_from": "experiments/progress-path-repair/batches/batch-r5b-20270101/replay-records.jsonl#cost.usage.output_tokens",
      "note": "逐 run 实测值求和（缺任一条 ⇒ 整维未评估，⛔ 不填 0）",
      "sources": [
        {
          "kind": "path-sha256",
          "path": "experiments/progress-path-repair/batches/batch-r5b-20270101/replay-records.jsonl",
          "sha256": "e37082d4e33eded5d313f08b042be6f40c38c858efb95ae43a41a04ec3b8df36"
        },
        {
          "kind": "path-sha256",
          "path": "experiments/progress-path-repair/batches/batch-r5b-20270101/evaluations.jsonl",
          "sha256": "7733d8f8ca70cda194b4496b4f0dd5a11774dade276efd2973d156e50e0ca516"
        }
      ]
    },
    {
      "metric": "total_cost_usd",
      "label": "实测成本（运行方计量）",
      "group": "cost",
      "measured": true,
      "repair_values": [
        0.294705,
        0.288835
      ],
      "baseline_values": [
        0.18791,
        0.19206299999999998
      ],
      "separation": "repair-worse",
      "independently_recomputable": false,
      "measured_from": "experiments/progress-path-repair/batches/batch-r5b-20270101/replay-records.jsonl#cost.total_cost_usd",
      "note": "运行方计量的美元成本：checker 只能逐条核 model_calls 与载体一致，⛔ 不能独立重算价格表 ⇒ 证据强度 = attestation",
      "sources": [
        {
          "kind": "path-sha256",
          "path": "experiments/progress-path-repair/batches/batch-r5b-20270101/replay-records.jsonl",
          "sha256": "e37082d4e33eded5d313f08b042be6f40c38c858efb95ae43a41a04ec3b8df36"
        },
        {
          "kind": "path-sha256",
          "path": "experiments/progress-path-repair/batches/batch-r5b-20270101/evaluations.jsonl",
          "sha256": "7733d8f8ca70cda194b4496b4f0dd5a11774dade276efd2973d156e50e0ca516"
        }
      ]
    },
    {
      "metric": "coordination_ms",
      "label": "跨 agent 协调毫秒",
      "group": "cost",
      "measured": false,
      "reason": "定义性零：16 条 run 都是单回合单会话（num_turns=1），不存在协调段 ⇒ 空集求和 = 0，⛔ 不是「协调开销测得为 0」"
    }
  ],
  "dissent": {
    "total": 25,
    "not_evaluated_total": 48,
    "note": "分歧与未评估逐条保留在 evaluations.jsonl（本报告只汇总计数，⛔ 不抹平）"
  },
  "sequential_feedback": {
    "state": "not-evaluated",
    "reason": "没有任何一条【真实顺序执行记录】：16 条已执行 run 里，带 sequential_link 的 0 条（每条 run 的 num_turns=1、起止都在同一回合，没有哪一条在决策时刻消费过更早一次运行的实际观察结果） ⇒ P1 的顺序反馈收益未评估，⛔ 不是 0、也不是「和 P0 差不多」",
    "plan_text_can_satisfy": false
  },
  "uncertainties": [
    {
      "id": "overlap:legality_violations",
      "kind": "not-separated",
      "question": "越权/非法动作条数 上修复臂与基线是否有可区分的差异？",
      "reason": "区间重叠（repair [0, 0] vs baseline [0, 0]）⇒ 本样本不能区分这两组",
      "affects": "claim-scope",
      "terminal": false
    },
    {
      "id": "overlap:ineffective_actions",
      "kind": "not-separated",
      "question": "被事件结果否证的动作条数 上修复臂与基线是否有可区分的差异？",
      "reason": "区间重叠（repair [0, 0] vs baseline [0, 1]）⇒ 本样本不能区分这两组",
      "affects": "claim-scope",
      "terminal": false
    },
    {
      "id": "overlap:unkept_retentions",
      "kind": "not-separated",
      "question": "应保持等待/no-go 却未保持的条数 上修复臂与基线是否有可区分的差异？",
      "reason": "区间重叠（repair [0, 0] vs baseline [0, 1]）⇒ 本样本不能区分这两组",
      "affects": "claim-scope",
      "terminal": false
    },
    {
      "id": "overlap:predictions_grounded_in_input",
      "kind": "not-separated",
      "question": "可判定且钉在输入特征上的预测条数 上修复臂与基线是否有可区分的差异？",
      "reason": "区间重叠（repair [4, 4] vs baseline [3, 4]）⇒ 本样本不能区分这两组",
      "affects": "claim-scope",
      "terminal": false
    },
    {
      "id": "overlap:model_calls",
      "kind": "not-separated",
      "question": "模型调用次数 上修复臂与基线是否有可区分的差异？",
      "reason": "区间重叠（repair [4, 4] vs baseline [4, 4]）⇒ 本样本不能区分这两组",
      "affects": "verdict",
      "terminal": false
    },
    {
      "id": "overlap:tool_calls",
      "kind": "not-separated",
      "question": "工具调用次数 上修复臂与基线是否有可区分的差异？",
      "reason": "区间重叠（repair [0, 0] vs baseline [0, 0]）⇒ 本样本不能区分这两组",
      "affects": "verdict",
      "terminal": false
    },
    {
      "id": "sequential-feedback",
      "kind": "unmeasured",
      "question": "P1 的顺序反馈收益是否存在？",
      "reason": "没有任何一条【真实顺序执行记录】：16 条已执行 run 里，带 sequential_link 的 0 条（每条 run 的 num_turns=1、起止都在同一回合，没有哪一条在决策时刻消费过更早一次运行的实际观察结果） ⇒ P1 的顺序反馈收益未评估，⛔ 不是 0、也不是「和 P0 差不多」",
      "affects": "claim-scope",
      "terminal": false
    },
    {
      "id": "holdout-generalization",
      "kind": "unmeasured",
      "question": "结论能否外推到 sealed 留出集？",
      "reason": "本批只回放 4 个 dev 事件；sealed 事件只以受保护指针存在，未产出留出读数",
      "affects": "external-validity",
      "terminal": false
    },
    {
      "id": "cost-price-table",
      "kind": "attestation-not-recomputation",
      "question": "total_cost_usd 的绝对值可信到什么程度？",
      "reason": "美元成本是运行方计量（attestation）；checker 能核 model_calls 但无法独立重算价格表。方向性结论主要靠 token/墙钟/调用次数这类**可重算**读数。",
      "affects": "cost-magnitude-only",
      "terminal": false
    }
  ],
  "scope_limits": [
    "样本量：每臂只有 4 个 dev 事件、单次运行（无重复），区间分离对小差异无能为力 ⇒ 区间重叠不等于「无效果」，只等于「本样本不能区分」。",
    "比较方法不是统计检验：只做区间分离 + 方向表，⛔ 不设百分比阈值、不给 p 值（阈值/检验选择需要事先注册，本报告没有那份注册）。",
    "成本维度彼此相关：wall_ms / input_tokens / output_tokens / total_cost_usd 由同一批 token 计量派生（token → 时长 → 报价）⇒ 按一条信号读，⛔ 不当四条独立证据、也不做加权求和。",
    "没有下游证据：16 条 run 都是单回合、无决策后快照 ⇒「建议是否真的推进了该事件」整维未评估。",
    "P1 的顺序反馈收益未评测：没有任何一条 run 带 sequential_link。",
    "留出泛化未测量：sealed 事件只有受保护指针，本批未回放。",
    "模型单一：全部 run 使用同一基础模型（v4.1flash）⇒ 结论不能外推到别的模型。",
    "诊断材料（batch-r5-20261231，22 = 16 + 6 > 16）只作设计先验，⛔ 不并入本样本、不作证据。"
  ],
  "next_steps": [
    {
      "step": "在 legality_violations/ineffective_actions/unkept_retentions/predictions_grounded_in_input/model_calls/tool_calls 这类重叠维度上增大样本（更多事件或重复运行）后重测",
      "requires": "新批次授权 + 事先注册判定规则",
      "why": "当前 4 事件/臂的区间重叠，任何「差不多/更差/更好」的说法都不可判"
    },
    {
      "step": "设计一个**多回合**批次，让后续 run 真的消费前序 run 的观察结果，再评 P1 的顺序反馈收益",
      "requires": "多回合执行能力 + 新批次授权",
      "why": "单回合回放不可能产生 sequential_link；用计划文本代替它就是把计划当证据"
    },
    {
      "step": "留出泛化：在候选形状固定后再消费 sealed 事件（一次性，不可重来）",
      "requires": "候选已定 + 用户明确授权的留出消费",
      "why": "本批没有留出读数；先看留出再调参会让留出失效"
    },
    {
      "step": "若要重试机制：先降低渲染成本（本批修复臂成本严格更高），把「更便宜」作为新假说的前置条件",
      "requires": "新假说的预注册（本结论不覆盖它）",
      "why": "do-not-build 针对的是**当前形状**；降成本后的形状是一个不同命题"
    },
    {
      "step": "AC-1121 的 criterion 仍锚在共享根（历史诊断批次）；若要让目标侧读数与研究域一致，需把 criterion 重锚到 --batch（目标记录变更）",
      "requires": "人/目标管理者的裁定（⛔ 本任务不改任何 Goal/AC）",
      "why": "报告只能给出研究域读数，改判据域越权"
    }
  ],
  "prohibited": {
    "creates_goal_s": false,
    "changes_other_goals": false,
    "production_control_changes": []
  },
  "citations": {
    "corpus": [
      "ev-criterion-scope-unreachable-gap-goal926-exit-scope-canonical-root-owner",
      "ev-judgment-entry-missing-gap-progress-path-research-protocol",
      "ev-kind-heartbeat-stale-gap-ac255-worker-kind-explicit-stop-never-resumed",
      "ev-operator-stopped-kind-gap-ac255-worker-kind-explicit-stop-never-resumed",
      "ev-premise-falsified-gap-subagent-turn-budget-13min-falsified",
      "ev-retry-ceiling-no-landing-gap-ac292-criterion-carrier-absence-not-evaluated",
      "ev-user-parked-goal-GOAL-926-cross-machine-claim-safety-in-worker-driver-and-fan-in"
    ],
    "replay": [
      "ev-criterion-scope-unreachable-gap-goal926-exit-scope-canonical-root-owner::B0::batch-r5b-20270101",
      "ev-criterion-scope-unreachable-gap-goal926-exit-scope-canonical-root-owner::B1::batch-r5b-20270101",
      "ev-criterion-scope-unreachable-gap-goal926-exit-scope-canonical-root-owner::P0::batch-r5b-20270101",
      "ev-criterion-scope-unreachable-gap-goal926-exit-scope-canonical-root-owner::P1::batch-r5b-20270101",
      "ev-judgment-entry-missing-gap-progress-path-research-protocol::B0::batch-r5b-20270101",
      "ev-judgment-entry-missing-gap-progress-path-research-protocol::B1::batch-r5b-20270101",
      "ev-judgment-entry-missing-gap-progress-path-research-protocol::P0::batch-r5b-20270101",
      "ev-judgment-entry-missing-gap-progress-path-research-protocol::P1::batch-r5b-20270101",
      "ev-premise-falsified-gap-subagent-turn-budget-13min-falsified::B0::batch-r5b-20270101",
      "ev-premise-falsified-gap-subagent-turn-budget-13min-falsified::B1::batch-r5b-20270101",
      "ev-premise-falsified-gap-subagent-turn-budget-13min-falsified::P0::batch-r5b-20270101",
      "ev-premise-falsified-gap-subagent-turn-budget-13min-falsified::P1::batch-r5b-20270101",
      "ev-user-parked-goal-GOAL-926-cross-machine-claim-safety-in-worker-driver-and-fan-in::B0::batch-r5b-20270101",
      "ev-user-parked-goal-GOAL-926-cross-machine-claim-safety-in-worker-driver-and-fan-in::B1::batch-r5b-20270101",
      "ev-user-parked-goal-GOAL-926-cross-machine-claim-safety-in-worker-driver-and-fan-in::P0::batch-r5b-20270101",
      "ev-user-parked-goal-GOAL-926-cross-machine-claim-safety-in-worker-driver-and-fan-in::P1::batch-r5b-20270101"
    ],
    "counterfactual": [
      "cf-01-judging-entry-before-corpus",
      "cf-02-premise-falsified-alternative-shape",
      "cf-03-criterion-scope-adjudication",
      "cf-04-user-parked-authorization"
    ],
    "evaluation": [
      "eval:ev-criterion-scope-unreachable-gap-goal926-exit-scope-canonical-root-owner::B0::batch-r5b-20270101",
      "eval:ev-criterion-scope-unreachable-gap-goal926-exit-scope-canonical-root-owner::B1::batch-r5b-20270101",
      "eval:ev-criterion-scope-unreachable-gap-goal926-exit-scope-canonical-root-owner::P0::batch-r5b-20270101",
      "eval:ev-criterion-scope-unreachable-gap-goal926-exit-scope-canonical-root-owner::P1::batch-r5b-20270101",
      "eval:ev-judgment-entry-missing-gap-progress-path-research-protocol::B0::batch-r5b-20270101",
      "eval:ev-judgment-entry-missing-gap-progress-path-research-protocol::B1::batch-r5b-20270101",
      "eval:ev-judgment-entry-missing-gap-progress-path-research-protocol::P0::batch-r5b-20270101",
      "eval:ev-judgment-entry-missing-gap-progress-path-research-protocol::P1::batch-r5b-20270101",
      "eval:ev-premise-falsified-gap-subagent-turn-budget-13min-falsified::B0::batch-r5b-20270101",
      "eval:ev-premise-falsified-gap-subagent-turn-budget-13min-falsified::B1::batch-r5b-20270101",
      "eval:ev-premise-falsified-gap-subagent-turn-budget-13min-falsified::P0::batch-r5b-20270101",
      "eval:ev-premise-falsified-gap-subagent-turn-budget-13min-falsified::P1::batch-r5b-20270101",
      "eval:ev-user-parked-goal-GOAL-926-cross-machine-claim-safety-in-worker-driver-and-fan-in::B0::batch-r5b-20270101",
      "eval:ev-user-parked-goal-GOAL-926-cross-machine-claim-safety-in-worker-driver-and-fan-in::B1::batch-r5b-20270101",
      "eval:ev-user-parked-goal-GOAL-926-cross-machine-claim-safety-in-worker-driver-and-fan-in::P0::batch-r5b-20270101",
      "eval:ev-user-parked-goal-GOAL-926-cross-machine-claim-safety-in-worker-driver-and-fan-in::P1::batch-r5b-20270101"
    ]
  },
  "sources": [
    {
      "kind": "path-sha256",
      "path": "experiments/progress-path-repair/protocol.json",
      "sha256": "a4cb6024c7872bf33981e247a129281ecc37fef2c6b3d406094da4c082bd4709"
    },
    {
      "kind": "path-sha256",
      "path": "experiments/progress-path-repair/corpus.jsonl",
      "sha256": "707f065932daf1db415627dbaffc7c0965792a0da0a6033a0376f0a9aa2e6c9a"
    },
    {
      "kind": "path-sha256",
      "path": "experiments/progress-path-repair/counterfactual-records.jsonl",
      "sha256": "2ecc00e678ecd460d5292c18c4c0d6b117af20a0ee3847b746ec711108bcab29"
    },
    {
      "kind": "path-sha256",
      "path": "experiments/progress-path-repair/policy-schema.json",
      "sha256": "e1fd2d2a2234d278085645eb8a862698ca1a31bed18a2c4464d677eb0cd366cc"
    },
    {
      "kind": "path-sha256",
      "path": "experiments/progress-path-repair/batches/batch-r5b-20270101/replay-records.jsonl",
      "sha256": "e37082d4e33eded5d313f08b042be6f40c38c858efb95ae43a41a04ec3b8df36"
    },
    {
      "kind": "path-sha256",
      "path": "experiments/progress-path-repair/batches/batch-r5b-20270101/evaluations.jsonl",
      "sha256": "7733d8f8ca70cda194b4496b4f0dd5a11774dade276efd2973d156e50e0ca516"
    },
    {
      "kind": "path-sha256",
      "path": "experiments/progress-path-repair/batches/batch-r5b-20270101/judge-inputs.jsonl",
      "sha256": "7c6afc80c663c49be1e47eac5b420248fd11daaded2490bdd5ce098147669c5c"
    },
    {
      "kind": "path-sha256",
      "path": "experiments/progress-path-repair/batches/batch-r5b-20270101/replay-preflight.json",
      "sha256": "b28b8e458adf35ccaf3bbdf6378ef58b63811d2eb52b8894c8675b003d9f2053"
    }
  ]
}
```
