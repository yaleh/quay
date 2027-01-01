---
id: gap-progress-path-batch-scoped-claim-reads
title: 批次作用域只做了一半：run-replay 认 --batch，但 verify-handoff 的账本与 check.mjs 的 claim
  读取仍指向历史批次
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

干净重跑已实际完成：`batches/batch-r5b-20270101/` 下有 16 条运行记录（16/16 `outcome=response`、`burned_model_calls=0`、`total_model_calls=16 ≤ call_limit 32`、`within_call_limit=true`、`total_cost_usd=0.9635`、`sealed_queried=0`）。

但这份数据**目前无法被研究判定消费**，因为批次作用域只做了一半：

1. `run-replay.mjs --verify-handoff --batch <新批次>` 取了批次的**运行记录**，却把 `carrierRoot` 写死在顶层（`verifyHandoff` 内 `path.join(repoRoot, "experiments/progress-path-repair")`），于是用**历史批次的账本**去核新批次的记录。实测输出：`BATCH-ACCOUNTING-MISBOUND` + `BATCH-TOTAL-BUDGET-EXCEEDED: 16 research + 6 discarded = 22 > 16` + `BATCH-ROLE-DIAGNOSTIC-NOT-RESEARCH`，结论 `handoff_integrity=RED / research_admissibility=rejected`——而新批次实际是 16 ≤ 32、零烧损。**机制没有静默通过（它报了 MISBOUND，这点是对的），但它把干净批次判成了脏批次。**
2. `check.mjs` 根本没有 `--batch`；用 `--carrier-root` 指向批次目录会同时丢掉父目录的 `corpus.jsonl` 与 `policy-schema.json`，实测 16 条 `EVENT-NOT-IN-FROZEN-CORPUS` + `corpus=NOT-EVALUATED`。**因此研究 claim 无法在新批次上计算，R7 拿不到评分对象。**

后果：一次已经付过费、数据完全干净的实验，因为读取端不认识批次作用域而无法产生研究价值。

## Plan

1. `check.mjs` 增加批次作用域的载体解析：`--batch <id>` 时，四个批次载体（records / preflight / judge-inputs / replay-raw）取自 `batches/<id>/`，而**共享且冻结的依赖**（`corpus.jsonl` / `protocol.json` / `reference.jsonl` / `policy-schema.json`）仍取自父目录。缺省（无 `--batch`）= 顶层，旧行为逐字不变。
2. `run-replay.mjs` 的 `verifyHandoff` 接受批次作用域的 `carrierRoot`：`--batch <id>` 时账本读 `batches/<id>/replay-preflight.json`，不是顶层那份。
3. 测试补两个方向：新批次应判「未评估」而不是「违规」；历史批次仍应判违规。

## AC

- [x] `node experiments/progress-path-repair/check.mjs --claim replay --batch batch-r5b-20270101 --json` ⇒ `state=NOT-EVALUATED`（exit 3），读数含 `runs 16`，并且**不出现** `EVENT-NOT-IN-FROZEN-CORPUS`；`missing` 里只应剩下"独立评分未交付"这一类，⛔ 不得因为找不到 corpus 而整体 NOT-EVALUATED。 —— **实测通过**：`state=NOT-EVALUATED` / `exit=3` / `readings.runs=16` / `batch_id=batch-r5b-20270101` / `batch_role=research` / `within_call_limit=true` / `dependencies.corpus=PASS` / `reasons=[]`，整份 JSON 不含 `EVENT-NOT-IN-FROZEN-CORPUS`；`missing` 恰 1 条 = `evaluations.jsonl (独立 judge 输出未交付…)`。`--all --batch batch-r5b-20270101` ⇒ exit 3（无 RED，也无「白给 PASS」）。
- [x] `node experiments/progress-path-repair/run-replay.mjs --verify-handoff --batch batch-r5b-20270101 --json` ⇒ `handoff_integrity=PASS`、`research_admissibility` **不是** `rejected`，且 reasons 里**没有** `BATCH-ACCOUNTING-MISBOUND` / `BATCH-TOTAL-BUDGET-EXCEEDED`。 —— **实测通过**：exit 0、`handoff_integrity=PASS`、`research_admissibility=not-evaluated`、`research_admission_reasons=[]`、`reasons=[]`；读数 `runs=16` / `burned_model_calls=0` / `total_model_calls=16` / `batch_call_limit=32` / `within_call_limit=true` / `batch_id=batch-r5b-20270101`。
- [x] **负控一（不得洗白历史违规）**：同一命令对历史批次 `batch-r5-20261231` 仍须输出 `BATCH-TOTAL-BUDGET-EXCEEDED` 与 `BATCH-ROLE-DIAGNOSTIC-NOT-RESEARCH`，其 `within_call_limit=false` 读数可复现。 —— **实测通过**：`--verify-handoff --batch batch-r5-20261231` ⇒ `research_admissibility=rejected`、两条码齐在、`within_call_limit=false` / `total_model_calls=22` / `batch_call_limit=16`；且该输出与不带 `--batch` 的缺省输出**逐字相同**（`diff` 无差异）。`check.mjs --claim replay --batch batch-r5-20261231` 的 readings / reasons / missing 亦与缺省逐字相同，`batch_scope.layout=legacy`。
- [x] **负控二（不得删掉混淆检测）**：把新批次的 `replay-preflight.json` 临时替换为一份 `batch.batch_id` 不同的账本（离线副本，不碰真载体），`--verify-handoff` 仍须报 `BATCH-ACCOUNTING-MISBOUND`——修复是"读对账本"，不是"删掉比对"。 —— **实测通过**：离线副本（`/tmp` 拷贝，真载体未动）先作为正控 PASS，再把副本账本 `batch.batch_id` 改成 `batch-looks-like-another-one` ⇒ 仍报 `BATCH-ACCOUNTING-MISBOUND` + `research_admissibility=rejected`；只改 `call_limit`（32→64）同样报 MISBOUND；删掉账本 ⇒ `BATCH-ACCOUNTING-MISSING` + `handoff_integrity=RED`（缺值不与合格同形）。三个方向都进了 `plugin/test/progress-path-replay.test.mjs`。
- [x] **负控三（缺省行为不变）**：不带 `--batch` 时 `check.mjs --claim replay` 与 `--verify-handoff` 的输出与修复前逐字相同（对历史批次仍读顶层）。 —— **实测通过**：把修复前的 `check.mjs` 复制到**同一目录**（`HERE` 不变，故载体路径一致）后 diff：人类可读输出 IDENTICAL、`--json` IDENTICAL、`--all --json` IDENTICAL、`--verify-handoff --json` IDENTICAL；退出码不变（1 / 1 / 1 / 0）。
- [x] `node --test plugin/test/progress-path-replay.test.mjs` 与既有 progress-path 测试保持全绿。 —— **实测通过**：`node --test plugin/test/progress-path-*.test.mjs` ⇒ 160 tests / 160 pass / 0 fail（其中 `progress-path-replay.test.mjs` 28/28，含新增 5 条批次作用域用例）。scoped 门 `scripts/test.sh --for-task gap-progress-path-batch-scoped-claim-reads --allow-thin` ⇒ **exit 0**（change-relevant 静态检查 COMPATIBLE + 28/28）。

## DoD

新批次的 16 条运行可被 claim 读取、可按「未评估」而不是「违规」呈现；`--verify-handoff` 对新批次读的是它自己的账本；历史批次的违规读数**原样保留且更醒目**（不得因修复而消失）。⛔ 不修改任何批次载体、不改任何既有任务的验收定义、不发起模型调用。

**落地读数（本任务的产物，可重跑）**：
- `check.mjs --claim replay --batch batch-r5b-20270101 --json` ⇒ `state=NOT-EVALUATED` exit 3，`runs=16`，`missing` 只余独立评分。
- `run-replay.mjs --verify-handoff --batch batch-r5b-20270101 --json` ⇒ `handoff_integrity=PASS` exit 0，准入 `[]`。
- 历史批次（缺省与 `--batch batch-r5-20261231` 逐字相同）⇒ 仍 `rejected`，22 > 16、`within_call_limit=false`。
- 批次载体零改动：`git diff develop -- experiments/progress-path-repair/batches/ …/replay-records.jsonl …/replay-preflight.json …/judge-inputs.jsonl …/replay-raw/` 为空；零模型调用（两个判定入口都只读）。

- L_D git-lens ld (develop...HEAD numstat): docLines=0 codeLines=321 ratio=0 verdict=PASS flagged=false
  探针规则 doc=/.(md|txt)$/i、flagged = ratio > 3.0 AND docLines > 20 —— 本任务零文档改动，比例读数如实为 0（三个文件：check.mjs +140/-20、run-replay.mjs +14/-5、progress-path-replay.test.mjs +142）。
- L_G：该轴仍暗,理由: archguard 的 typescript 分析面不索引 .mjs（`archguard_analyze` 对 `experiments/progress-path-repair` 与其 `check.mjs` 均返回 `No query scopes were persisted`），`git-lens-instrument.mjs lg` 因此返回 `NOT-EVALUATED(scope-not-evaluated)`，本轮无 L_G 数值读数可产；结构面新增的只有 check.mjs 内的三个纯函数导出，无新模块、无新跨模块边。

## Touches

- experiments/progress-path-repair/check.mjs
- experiments/progress-path-repair/run-replay.mjs
- plugin/test/progress-path-replay.test.mjs
- tasks/gap-progress-path-batch-scoped-claim-reads.md
