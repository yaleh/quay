---
id: gap-routine-semantic-dedup-scan-carrier-demand-reader-triplicate
title: "semantic-dedup-scan: Three byte-identical 371-token bodies (same
  ENOENT-vs-other-errno split, same criterion-only matching); only the name and
  the module-local CARRIER_REL differ, "
status: ready
labels:
  - gap
  - routine-filed
  - semantic-dedup-scan
parent: null
children: []
extra: {}
---
## Finding
Three byte-identical 371-token bodies (same ENOENT-vs-other-errno split, same criterion-only matching); only the name and the module-local CARRIER_REL differ, and task-semantic-routine.ts:61 already imports the copy — the copy is becoming the de-facto home

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797939510011` · ts `2026-12-22T11:38:30.011Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|carrier-demand-reader-triplicate`
- 观测符号：`readCarrierDemand`、`readColdstartCarrierDemand`
- 涉及文件：
- `plugin/scripts/coldstart-carrier-routine.ts:256`
- `plugin/scripts/ready-pool-apply-overhead-ab-refresh-routine.ts:209`
- `plugin/scripts/report-refresh-routine.ts:205`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract readCarrierDemand(root, carrierRel) and repoint all four consumers

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|carrier-demand-reader-triplicate` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-22T11:38:30.011Z

## Disposition — 已修（fixed，可核），⛔ 不是「已注意到」

**① finding 的原断言先复核成一次真实读数**（⛔ 不照抄 rationale）：在 develop 上抽出三份 `read*CarrierDemand` 的函数体，去注释 + 把函数名/接口名归一后，三份**代码完全相同**（各 34 行代码，同一 sha256 `be263862d8bf273d`）——差异只有函数名与模块内 `CARRIER_REL`，与 finding 一致。（`effect_prediction.metric` 之外的那半句「371-token」是探针的分词计数，本任务按代码行/摘要复核，不重复它的单位。）

**② 修复 = 一处实现 + 参数化的载体路径**：新增 `plugin/scripts/goal-carrier-demand.ts#readGoalCarrierDemand(root, carrierRel)`，三态判定（present / absent / unreadable，⛔ 永不折叠；ENOENT 才算 absent，其余 errno / 记录读不动 / 前沿不可解析 ⇒ unreadable；只有 `criterion` 里出现该路径才算 reader，正文提及不算 —— 位置不按关键词）。三份本地体**删除**，四个消费者各自把自己的载体路径传进去：

- `plugin/scripts/coldstart-carrier-routine.ts` → `.quay/report-goal-920-coldstart.json`
- `plugin/scripts/ready-pool-apply-overhead-ab-refresh-routine.ts` → `.quay/ready-pool-apply-overhead-ab.json`
- `plugin/scripts/report-refresh-routine.ts` → `.quay/report-goal-920.json`
- `plugin/scripts/task-semantic-routine.ts` → 同 report 载体（它本来就从 report 那份装配）

⛔ **没有**退化成「每模块一行 binder」：那会让同一判定继续以同一符号在 N 个文件里声明（thin fold），正是本 routine 下一轮还会命中的形态。

**③ 复发守卫（产物，能判红）**：`plugin/test/goal-carrier-demand.test.mjs`
- (a) 载体是**参数**：同一工作区里，criterion 读 A ⇒ `A=present`、`B=absent`（常量化的读取器过不了这条）；
- (b) 三态不同形：`goals` 是普通文件（`readdirSync` ENOTDIR）⇒ `unreadable`，⛔ 不是 `absent`；前沿不可解析 ⇒ `unreadable`；空 `goals/` / 无命中 ⇒ `absent`；
- (c) **位置判据**：指纹 `no goals/*.md criterion reads ` 与 `goals/ holds no .md records` 在 `plugin/scripts/*.ts` 的命中集合**精确等于** `["goal-carrier-demand.ts"]`，且在 `packages/*/src` 为**空集**；谓词先在两个方向的 fixture 上取过值（旧体必须命中 / 委托必须不命中），⛔ 不是只会说「干净」的谓词。

**④ 复跑命令**（⛔ 结论都可由这三条重建）：
- `git grep -nE 'function read(Coldstart)?CarrierDemand\(' <tree> -- plugin/scripts` ⇒ develop 3 处、本分支 0 处（同一条谓词，配套 dry-run：`function readGoalCarrierDemand\(` 在 `goal-carrier-demand.ts` 命中 1）；
- `node --no-warnings --experimental-strip-types --test plugin/test/goal-carrier-demand.test.mjs` ⇒ 9/9 pass；四个消费者测试合计 71/71 pass；
- `scripts/test.sh --for-task gap-routine-semantic-dedup-scan-carrier-demand-reader-triplicate --allow-thin` ⇒ exit 0（worker-driver `--verify-run`，52s，`classification:green`）。

**⑤ 未把恒零读数当读数**：`identity-replication-check.ts` 的 `byteIdentical` 在 develop 与本分支**都是 0**（它只比整文件对，看不见函数体级的重复），因此它**不是**本任务的判据 —— 记在这里，避免下一次有人拿它冒充「已测」。

## Dark axis（ADR-007）
- L_D goal-carrier-demand: carrier_files=0 shared_impl_files=1 (develop: carrier_files=3, same predicate)

（读法：同一谓词 `function read(Coldstart)?CarrierDemand\(` 命中的 plugin/scripts 文件数，pre/post 都实取过；`shared_impl_files=1` 是配套非零控制。L_G：本改动只动 plugin/scripts 内的 import 边（新增 1 个叶子模块、4 处 import），未改 `packages/**` 的分层边；`identity-replication-check.ts` 的整文件对读数两侧恒 0，不构成 L_D 读数，已在上文标注。）

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `carrier-demand-reader-triplicate`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797939510011`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/goal-carrier-demand.ts`
- `plugin/scripts/coldstart-carrier-routine.ts`
- `plugin/scripts/ready-pool-apply-overhead-ab-refresh-routine.ts`
- `plugin/scripts/report-refresh-routine.ts`
- `plugin/scripts/task-semantic-routine.ts`
- `plugin/scripts/capability-catalog-declarations.json`
- `plugin/scripts/scan-scope-declarations.json`
- `plugin/test/goal-carrier-demand.test.mjs`
- `plugin/test/coldstart-carrier-routine.test.mjs`
- `plugin/test/ready-pool-apply-overhead-ab-refresh-routine.test.mjs`
- `plugin/test/report-refresh-routine.test.mjs`
- `plugin/test/task-semantic-demand-assembly.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-carrier-demand-reader-triplicate.md`
