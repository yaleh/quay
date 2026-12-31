---
id: gap-domain-history-form-refusals-get-the-repair-note
title: "domain-history: 形状类拒绝要拿到修复注记，不是字节相同的盲重问"
status: needs-human
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1104
---
## Proposal

`answer-shape-invalid` 在盲重问 allow-list 里，却**不在可修复族**里。于是"某个字段不是契约声明的形状"这种缺陷，会得到一个**字节相同、不带任何纠正信息**的第二次尝试。

实测（`.quay/reports/runs/rep-20261231T160001Z-b04cab`，wesep-js，compact）：

```
task_units_u009-5bd2a9ced798--e2-a1.json  answer-shape-invalid  28,542 tokens
task_units_u009-5bd2a9ced798--e2-a2.json  answer-shape-invalid  28,542 tokens
refusal.reason: evidence must be an array of references — a frozen section
  {taskId, section, excerptHash} or a frozen fact {source, factId, rawHash}
```

两次 attempt **token 数完全相同**：模型输出了同一份"把中文散文塞进 `development.evidence`"的回复，第二次与第一次逐字相同，所以这次重问在构造上不可能不同。

而参考类注记讲的**正好是**这件事——"Return ONE complete answer object for the SAME shard … with every citation replaced by exactly one of the tokens above"。也就是说：注释内容早就存在，只是这个拒绝码没被允许拿它。

判据边界不变（⛔ 不是放宽）：同一个校验器、同一个拒绝码、同一份判据，唯一变化是第二次尝试**带上了纠正信息**。

<!-- dedup-ref -->
机制查重：`gap-domain-history-refusal-retry-classification`（已落地）建立"语义类不盲重问 + 保真类可修复"的分类表；本任务把同一张表里**漏掉的形式类**补进去，属同一机制的直接延伸，independent 验收。`gap-domain-history-corrective-retry-on-refusal`（done）建立修复机制本身，不重建。

## Plan

1. `refusal-repair.ts`：`answer-shape-invalid` 移入 `REPAIRABLE_REFUSAL_CODES`，`REPAIR_NOTE_KIND` 记 `reference`（其缺陷是"形状/引用"而非"读法对错"）。
2. 保留它在 `BLIND_RETRY_REFUSAL_CODES` 里：修复用过之后，形式类仍可字节重问——两者不冲突。
3. 见证新增 `4b3 ARM SHAPE-INVALID`：把一个字段置为散文，断言第二次尝试**带注记**（prompt 字节不同、注记里出现 `answer-shape-invalid`）、lineage 记该码、且 `retries:1` 恰好两次。
4. 表 pin 从 8 个可修复码改为 9 个。

## AC

- [ ] `bash scripts/test.sh plugin/test/domain-history-corrective-retry.test.mjs` 退出码 0，且含名为 `4b3 ARM SHAPE-INVALID` 的用例
- [ ] 该臂断言第二次 attempt 的 prompt **不同于**第一次且注记正文含 `answer-shape-invalid`（⛔ 不是只断言"问了两次"）
- [ ] `bash scripts/test.sh --test-concurrency=1 plugin/test/domain-history-*.test.mjs` 退出码 0
- [ ] `node --experimental-strip-types plugin/scripts/anti-drift-touches-check.ts --task gap-domain-history-form-refusals-get-the-repair-note --worktree "$PWD" --merge-target develop` 退出码 0

## DoD

- [ ] 语义类拒绝仍然**没有**修复尝试（同一次家族跑里 `ARM SEMANTIC` 仍断言恰好一次调用）——证明本改动没有把可修复族扩到语义类
- [ ] 变更落在 develop，`task_check` 返回 `ok:true`
- [ ] 任务体记录 wesep `u009` 两次 attempt 的 token 数相同这一读数作为因果证据

## Touches

- packages/quay/src/semantic/domain-history/refusal-repair.ts
- plugin/test/domain-history-corrective-retry.test.mjs
- tasks/gap-domain-history-form-refusals-get-the-repair-note.md

## 执行状态

实现已完成并提交于分支 `task/gap-domain-history-form-refusals-get-the-repair-note`（commit `79f78cc39`）：见证 11/11、家族串行 256/256。
