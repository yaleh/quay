---
id: gap-progress-path-temporal-corpus
title: R1 时间截断阻塞事件语料：当时信息、授权与后续结果分离
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-progress-path-research-protocol
goal_ac: AC-1117
---
## Proposal
冻结按事件组织的真实阻塞事件语料，将事件发生时可见的信息、当时授权、缺失证据与之后结果分开记录。去重会话分叉和相关重试，开发案例与新增封存留出集分组隔离；包含正例、正常等待、真实 no-go、用户停泊和 not-evaluated 控制。跟踪产物不含原始私有会话正文，只保存脱敏摘要及受保护来源指针、哈希和版本引用。

## Plan
按 protocol.json 定义的事件单位建立 corpus.mjs、corpus.jsonl 和 fixture schema，逐事件记录 availableAt、source refs/hash/ref、authorization、missing evidence、event family、关联 task/goal 和后续结果时间。用来源和事件关系去重，显式记载组切分及开发/封存边界；留出集内容不得进入候选可见输入。让 R0 checker 的 corpus claim 对 manifest、时间截断、来源完整性、分组泄漏和脱敏边界做实际载体校验。

## AC
- [x] `node experiments/progress-path-repair/check.mjs --claim corpus` 针对已交付 corpus manifest 校验事件记录字段、来源摘要、时间可见性和分组切分；缺项时具名非零退出。
- [x] `node --test plugin/test/progress-path-corpus.test.mjs` 通过实际语料 schema/去重/分组检验，并验证开发样本与新增封存留出组不交叉。
- [x] `node --test plugin/test/progress-path-corpus.test.mjs` 对晚于决策时点的 evidence 注入、重复 session fork、未授权 raw private body 三种负控均拒绝或标记 not-evaluated。
- [x] `node --test plugin/test/progress-path-corpus.test.mjs` 验证 positive、normal-wait、actual-no-go、user-parking、not-evaluated 控制各自具备可追溯真实来源；测试夹具不计入语料 claim 的生产案例数。

## DoD
可复核的事件语料、manifest 与来源映射实际落地，按时间截断重建时不泄漏后续信息，分组去重和 sealed holdout 边界由 checker 验证。隐私边界、缺失证据及无法核实的来源如实标注；不得用夹具或待补来源宣称语料完成。

- 该轴仍暗,理由: 本任务只新增 experiments/progress-path-repair/{corpus.mjs,corpus.jsonl} 与一个 plugin/test 测试文件（无 packages/ 改动、无新增跨包导入边），L_D/L_G 图不因本改动移动；archguard 读数本轮未取，故不冒充读数。

## Touches
- experiments/progress-path-repair/corpus.mjs (new)
- experiments/progress-path-repair/corpus.jsonl (new)
- plugin/test/progress-path-corpus.test.mjs (new)
- .quay/suite-bucket-reattribution.jsonl
- tasks/gap-progress-path-temporal-corpus.md