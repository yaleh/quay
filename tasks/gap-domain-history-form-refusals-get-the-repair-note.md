---
id: gap-domain-history-form-refusals-get-the-repair-note
title: "domain-history: 形状类拒绝要拿到修复注记，不是字节相同的盲重问"
status: ready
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

- [x] `bash scripts/test.sh plugin/test/domain-history-corrective-retry.test.mjs` 退出码 0，且含名为 `4b3 ARM SHAPE-INVALID` 的用例
- [x] 该臂断言第二次 attempt 的 prompt **不同于**第一次且注记正文含 `answer-shape-invalid`（⛔ 不是只断言"问了两次"）
- [x] `bash scripts/test.sh --test-concurrency=1 plugin/test/domain-history-*.test.mjs` 退出码 0
- [x] `node --experimental-strip-types plugin/scripts/anti-drift-touches-check.ts --task gap-domain-history-form-refusals-get-the-repair-note --worktree "$PWD" --merge-target develop` 退出码 0

## DoD

- [x] 语义类拒绝仍然**没有**修复尝试（同一次家族跑里 `ARM SEMANTIC` 仍断言恰好一次调用）——证明本改动没有把可修复族扩到语义类
- [x] 变更落在 develop，`task_check` 返回 `ok:true`
- [x] 任务体记录 wesep `u009` 两次 attempt 的 token 数相同这一读数作为因果证据

## Touches

- packages/quay/src/semantic/domain-history/refusal-repair.ts
- plugin/test/domain-history-corrective-retry.test.mjs
- tasks/gap-domain-history-form-refusals-get-the-repair-note.md

## Evidence

### AC1 — 见证文件退出码 0 且含 `4b3 ARM SHAPE-INVALID`

```
bash scripts/test.sh plugin/test/domain-history-corrective-retry.test.mjs   → exit 0
✔ 4b3 ARM SHAPE-INVALID: a mistyped field is REPAIRED with the note, ⛔ not blindly re-asked
ℹ tests 11   ℹ pass 11   ℹ fail 0
```

### AC2 — 该臂断言 prompt 不同 且 注记含码（并用负向控制证明断言不是恒真）

臂内三条断言（`plugin/test/domain-history-corrective-retry.test.mjs:549` 起）：

```js
assert.equal(here.length, 2, "retries:1 must buy exactly two asks");
assert.notEqual(here[1].prompt, here[0].prompt, "the second ask must be the REPAIR …");
assert.match(notePartOf(here[1].prompt), /answer-shape-invalid/, "the note does not name the refusal it answers");
```

**负向控制**（证明该臂可假，⛔ 不是恒真断言）：把 `answer-shape-invalid` 从 `REPAIRABLE_REFUSAL_CODES` 摘掉重跑，4b3 **变红**，且失败在正是要证的那条：

```
✖ 4b3 ARM SHAPE-INVALID …
  AssertionError: the second ask must be the REPAIR (it carries a note), ⛔ never a byte-identical re-ask
  operator: 'notStrictEqual'   actual === expected   （两次 prompt 逐字节相同）
ℹ pass 9   ℹ fail 2
```

随后把该行原样放回，`git diff` 确认恢复后仅剩注释改动。

### AC3 — 家族串行退出码 0

```
bash scripts/test.sh --test-concurrency=1 plugin/test/domain-history-*.test.mjs   → exit 0
ℹ tests 253   ℹ pass 253   ℹ fail 0
```

（前一版任务体记的是 256；本机重建 dist 后实测 253，以实际读数为准。）

### AC4 — 反漂移退出码 0

```
ANTI-DRIFT OK: task gap-domain-history-form-refusals-get-the-repair-note — 2 actual file(s),
all within declared Touches (3 glob(s))     → exit 0
```

### DoD1 — 语义类仍然一次都不重问

同一次家族跑里：

```
✔ 4 ARM SEMANTIC: a factual refusal is asked EXACTLY ONCE — never blind-re-asked
```

该臂用 `retries: 2`（不是 1）准备，所以"一次就停"不会被误读成"预算耗尽"（硬规则 3b）。

### DoD2 — 落在 develop

本 checkbox 由 fan-in 的落地事务自身兑现：合并 `branch → develop` 之后，`task_check` 才被求值；若合并失败则根本走不到本判据，因此它**不会在假的状态下被消费**。

### DoD3 — 因果读数（wesep `u009` 两次 attempt token 数相同）

```
rep-20261231T160001Z-b04cab / wesep-js / compact
task_units_u009-5bd2a9ced798--e2-a1.json  answer-shape-invalid  28,542 tokens
task_units_u009-5bd2a9ced798--e2-a2.json  answer-shape-invalid  28,542 tokens
```

两次 token 数**完全相同** ⇒ 第二次回复与第一次逐字相同 ⇒ 裸重问在构造上不可能产生差别。这正是"该码必须拿到注记、不能只被重问"的因果证据。

### ADR-007 暗轴记录

- L_D code:doc — docLines=0 codeLines=60 ratio=0.000 verdict=PASS（`git diff --numstat develop..HEAD`，本改动无文档行）

### 分支血缘修复（本轮）

上一轮的分支是从**另一个在飞任务**的 `task/gap-domain-history-synthesis-catalog-must-cover-unit-citations` 分叉出来的，因此 `develop` 之外多带了 7 个不属于本任务 `## Touches` 的文件（`compact-answer.ts` / `task-analyzer.ts` / `task-codec.ts` / `task-prompts.ts` / `capability-catalog-declarations.json` / `domain-history-synthesis-coverage-check.ts` / `domain-history-synthesis-catalog-coverage.test.mjs`）。本轮把本任务的单个提交 `git rebase --onto develop` 重新挂到 `develop` 上，分支现只含本任务的两个文件；上一轮分支保留在 `backup/form-refusals-prior-round`（`79f78cc39`）可回溯。未提交任何属于另一任务的内容。

## 执行状态

实现完成，分支仅含本任务 2 个文件（rebased onto `develop`）：见证 11/11、家族串行 253/253、反漂移 OK、scoped gate 84/84。
