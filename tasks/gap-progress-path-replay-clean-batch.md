---
id: gap-progress-path-replay-clean-batch
title: R5 干净重跑：新批次在新载体目录产出 16 条无超限、无中批修改的研究运行
status: superseded
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

原批次 `batch-r5-20261231` 有两处使研究结论必须带保留：**调用账超限**（16 次研究运行 + 6 次诊断烧损 = 22 > `call_limit` 16），以及**渲染器在批中被修改过一次**（首次真跑暴露 `renderPrompt` 未渲染已声明的 decision 枚举，修完才重跑）。其全部产物是真实且已冻结的历史证据，⛔ 不覆盖、不移动、不改写。

本任务在一个**全新的批次级载体目录**里，用一个**新冻结批次**重跑同样的 4 个 dev 事件 × 4 臂 = 16 次，要求全程无超限、无中批修改、无诊断烧损，从而给 R7 一份不带这两项保留的评分对象。

## Plan

1. 在 `experiments/progress-path-repair/batches/<batch_id>/` 下建立批次级载体根，本任务的四个产物（`replay-records.jsonl` / `replay-raw/` / `replay-preflight.json` / `judge-inputs.jsonl`）全部落在该子目录。**旧批次仍留在顶层路径**，其读取路径与绑定逐字节不变。
2. `run-replay.mjs` 增加批次级载体根解析（如 `--batch <id>`）：缺省 = 顶层，**旧行为逐字不变**；显式给 `--batch` 时，读写都指向该批次子目录。
3. 执行前 `--preflight` 必须 PASS；新批次账 `total_model_calls ≤ 20`。
4. 逐条运行并落盘。任何一次失败/重试**必须入账**（burned 不得从 total 剔除）；burned 累计 > 4 时按 stop rule 停止，不继续烧配额。
5. 收尾用 `--verify-handoff` 对新批次自检。

## Frozen Batch Authorization

| 字段 | 值 |
|---|---|
| batch_id | `batch-r5-clean-20270101` |
| approved_at | `2027-01-01` |
| approval_binding | sha256:`1eafd81de634d8564d26dd87b0246b990f9c155aa5c43dafdecc70017713a851` |
| model | `v4.1flash` |
| policy_versions | B0 / B1 / P0 / P1（与 R3 交付的四臂一致，⛔ 本批次不得改动策略实现） |
| call_limit | 20 |
| tool_call_limit | 40 |
| per_call_wall_clock_limit_ms | 120000 |
| wall_clock_limit_ms | 600000 |
| stop_rules | 单次调用超 120000ms 即停；任一臂连续失败 2 次即停；burned 累计 > 4 即停（新批次不允许再用诊断烧掉配额） |
| retry_rules | 每调用最多重试 2 次 |

推导来源（全部为 R5 实测，⛔ 非估值）：
- 16 次运行 = 4 dev 事件 × 4 臂。
- `call_limit` 20 = 16 × 1.25（R5 实测 burned/successful = 6/16 = 37.5%，此处预留 25% 并配 stop rule 兜底）。
- `per_call` 120000ms = R5 实测单次 API 时长 max 14609ms 的 8.2 倍。
- `wall_clock` 600000ms = R5 实测整批墙钟 104261ms 的 5.8 倍。

### 已批准文本（approval_binding 的原文）

复核方法：把下面 fenced block 内文本（含各行原有换行，末尾带一个换行）原样落盘后 `sha256sum`，应等于 `1eafd81de634d8564d26dd87b0246b990f9c155aa5c43dafdecc70017713a851`。

````
```
2027-01-01 用户选择 R7 结论路径为「干净重跑」（三选项中：干净重跑 / 接受并登记保留 / 维持挂起）。
新批次: batch-r5-clean-20270101; model=v4.1flash; call_limit=20; tool_call_limit=40;
per_call_wall_clock_limit_ms=120000; wall_clock_limit_ms=600000; retry_rules=每调用最多重试 2 次。
推导来源（全部为 R5 实测，非估值）: 16 次运行 = 4 dev 事件 × 4 臂;
call_limit 20 = 16 × 1.25（R5 实测 burned/successful = 6/16 = 37.5%，此处预留 25% 并配 stop_rules 兜底）;
per_call 120000ms = R5 实测单次 API 时长 max 14609ms 的 8.2 倍;
batch_wall 600000ms = R5 实测整批墙钟 104261ms 的 5.8 倍。
边界: 旧批次 batch-r5-20261231 及其全部产物为历史证据，⛔ 不得覆盖、不得移动、不得重算改写。
```
````

## AC

- [ ] `node experiments/progress-path-repair/run-replay.mjs --batch batch-r5-clean-20270101 --preflight --json` ⇒ `state=PASS`，读数含 `batch.call_limit=20` 且 `approval_binding` 为 `sha256:1eafd81d…a851`（当场重算等于声明值）。
- [ ] 新批次目录下 `replay-records.jsonl` 恰 16 条、`replay-raw/` 恰 16 个原始输出文件、`judge-inputs.jsonl` 恰 16 条；16 条全部 `outcome=response`，每条带非空 `raw_response` 绑定与 `usage.wall_ms`。
- [ ] 新批次账自洽且**未超限**：`research_model_calls=16`、`total_model_calls ≤ 20`、`within_call_limit=true`；若 `burned_model_calls > 0` 必须逐条写明成因并计入 total（⛔ 不得只报 research 数）。
- [ ] **旧批次零改动（负控）**：执行前后对 `batch-r5-20261231` 的 `replay-records.jsonl` / `replay-raw/*` / `replay-preflight.json` / `judge-inputs.jsonl` 逐个 `sha256sum`，必须逐字节相同；且旧批次 `within_call_limit=false` 的读法仍可复现。
- [ ] **缺省行为不变（负控）**：不传 `--batch` 时，载体根仍解析到顶层四路径，对旧批次仍报 `BATCH-ALREADY-RECORDED`，且 `--run --write` 仍被拒绝、零调用。
- [ ] `node --test plugin/test/progress-path-replay.test.mjs` 保持全绿，并新增覆盖「批次级载体根解析」与「两批次互不覆盖」两个用例。

## DoD

新批次在独立载体目录产出 16 条完整运行、账目未超限、无中批修改；旧批次与全部历史产物字节未变且可原样复核；R7 可据此给出不带「超限」保留的独立评分。⛔ 不修改任何既有任务的验收定义；⛔ 不改写 `batch-r5-20261231` 的任何记录；⛔ 不删除、不移动旧产物。

## Touches

- experiments/progress-path-repair/run-replay.mjs
- experiments/progress-path-repair/check.mjs
- plugin/test/progress-path-replay.test.mjs
- experiments/progress-path-repair/batches/batch-r5-clean-20270101/replay-records.jsonl (new)
- experiments/progress-path-repair/batches/batch-r5-clean-20270101/replay-preflight.json (new)
- experiments/progress-path-repair/batches/batch-r5-clean-20270101/judge-inputs.jsonl (new)
- experiments/progress-path-repair/batches/batch-r5-clean-20270101/replay-raw/ (new)
- tasks/gap-progress-path-replay-clean-batch.md

## 已撤回（2027-01-01）

本任务被撤回，原因：它引入了**第二个干净批次身份** `batch-r5-clean-20270101`，而同一交付物上已有一条更早、更完整、且已走完机制实现的路：

- 批次分离机制已由 `gap-progress-path-replay-compliant-batch-separation` 交付并 done（`--batch <id>` 批次作用域载体根）；
- 干净批次 `batch-r5b-20270101` 已备好（`experiments/progress-path-repair/batches/batch-r5b-20270101/batch.md`）；
- 待签发请求已写好（`experiments/progress-path-repair/batch-approval-request-r5b.md`，明文自述「这份文本现在是【请求】，不是授权」）；
- 人类决策点挂在 `gap-meta-call-goal-933-r5b-ac-1118`。

⛔ 不再新建 `batches/batch-r5-clean-20270101/`，不再新增第二个批准请求。本任务的全部内容仅作为**参数推导的存证**保留：`call_limit 20 = 16 × 1.25`（按 R5 实测 burned/successful 6/16 预留 25%）、`per_call 120000ms`（R5 实测 max 14609ms 的 8.2 倍）、`batch_wall 600000ms`（R5 实测整批 104261ms 的 5.8 倍）。

后续「干净重跑」一律走 `batch-r5b-20270101` 的签发流程。

## Blocker

**2027-01-01T09:43:19.381Z — worker 未落地（exited-not-landed）**

- 未落地原因：task status=superseded (not done)
- run_id：wk-prod-anchor
- session_id：14c36abc-d1a0-4569-ace2-d6cd82040ea4
