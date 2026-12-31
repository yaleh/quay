---
id: gap-domain-history-synthesis-shape-teaches-unrefusable-spelling
title: "domain-history: 合成 prompt 的 ANSWER SHAPE 教了校验器会拒绝的写法"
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

Q8（`gap-domain-history-real-project-evaluation`）的两条未通过臂，其拒答都被归因为 model-error，但根因在 prompt 的 ANSWER SHAPE：**它示范的写法，校验器会按名拒绝**。这是产品自己的产物与自己的判据不一致，模型只是照着抄。

两处具体不一致，逐字取自 `packages/quay/src/semantic/domain-history/compact-answer.ts` 的 `taskSynthesisPrompt` 形状块：

1. **关系的 `note`。** 形状块写 `note: "<what this relation means in your reading>"`——"你的读法"，即鼓励改写。而同一份 prompt 下方的指令写 "Every relation a unit pass recorded must be carried here UNCHANGED — same kind, direction, from, to, note and evidence tokens"，校验器 `checkSynthesisReduce` 对 note 做**逐字相等**比较（`task-codec.ts:1146`）。第 9 轮 `rep-20261231T102225Z-52c050` 的 synthesis 正是照形状块改写了 note（'t01/t02…' → 'The shared runtime's complete gate passed…'）并被 `answer-relation-drift` 拒绝。**形状块与指令互相矛盾，且形状块在模型看来权重更高。**

2. **主题成员的 `labels`。** 形状块写 `members: [{ taskRef: "t<tag>-<nn>", labels: ["<that member's ORIGINAL labels for this theme>"] }]`，指令写 "each of its members lists the frozen labels that put it there"。两句都读得出「为了这个主题，给成员分配它所属的标签」。而校验器要求严格**子集**：`task-codec.ts:948-956` 逐标签检查 `task.labels.includes(label)`，不合即 `answer-unlabelled-member`（"a member's label set is READ, never assigned"）。wesep-js 的拒答就是成员 `gap-ac006-determinism-session-evidence` 声称 `gap:goal-ac-evidence-carrier` 而其冻结行只有 `["gap"]`。

两处修法都只改**措辞**，不改任何判据：校验器一行不动，拒绝的仍然是它本来就拒绝的东西。改动后模型有一条**可表达**的正路（照抄 note；只列该行真有的标签），而不是被 shape 引到死路上。

<!-- dedup-ref -->
机制查重：`gap-domain-history-compact-theme-basis-idiom`（已 done）修的是同一族缺陷——prompt 没有给出一个合法拼法（多标签主题的 basis），做法是"把诚实的拼法变成可表达的"，本任务沿用同一条原则、改的是另外两个字段。`gap-domain-history-compact-answer-contract`（已 done）建立 shape 与 codec 的对应关系，本任务不重建它。未发现其它同机制任务。

## Plan

1. `compact-answer.ts`：合成形状块的 `relations[].note` 占位改为照抄语义（例如 `<that unit relation's note, copied VERBATIM — ⛔ not a new reading>`），并在紧随其后的指令里补一条与校验器逐字一致的规则（note 与 evidence 都从 unit 自己的答案抄，不得改写、不得另选引用）。
2. `compact-answer.ts`：成员的 `labels` 占位与指令改为子集语义（"a SUBSET of that task's frozen `labels` printed above; ⛔ never a label the row does not carry, ⛔ never the theme key; at least one"）。
3. 提升 `TASK_PROMPT_VERSION`（v7 → v8）：prompt 字节变了，缓存若仍按旧版本命中，就是「读不懂伪装成合格」（硬规则 3b）。
4. 见证：在 `plugin/test/domain-history-corrective-retry.test.mjs` **之外**新建 `plugin/test/domain-history-synthesis-shape-agrees-with-validator.test.mjs`（`// @test-group engine`），用**可失败**的字串判据把"形状块说的"与"校验器做的"钉在一起，并带一个把旧模板喂给同一判据必须失败的负控制。

## AC

- [ ] `node scripts/test.sh plugin/test/domain-history-synthesis-shape-agrees-with-validator.test.mjs` 退出码 0，且该文件含 `ARM SHAPE-AGREES` 与 `ARM OLD-TEMPLATE-FAILS` 两个用例
- [ ] ARM SHAPE-AGREES 断言：`taskSynthesisPrompt(...)` 产出的合成 prompt 的 `relations[].note` 占位不含 `in your reading`，且 prompt 正文含一条"note 与 evidence 从 unit 自己的答案照抄/不得改写"的规则、含成员 labels 的子集规则（`SUBSET` 与 `never a label the row does not carry` 两处字串各自命中）
- [ ] ARM OLD-TEMPLATE-FAILS 负控制：把**旧**模板字串（含 `in your reading`）喂给同一个判据函数，断言它被判定为不合格 —— 证明该判据不是恒真（硬规则 4 推论三）
- [ ] `node scripts/test.sh --for-task gap-domain-history-synthesis-shape-teaches-unrefusable-spelling` 退出码 0

## DoD

- [ ] 生成路径经真实 `execute()` 之外的**真实 prompt 产物**验证：判据读的是 `taskSynthesisPrompt` 真实产出的字节，不是 fixture 里手抄的一份
- [ ] `TASK_PROMPT_VERSION` 已提升，且 `grep -c "task-prompt/v7" packages/quay/src/semantic/domain-history/` 为 0（无残留旧版本字面量）
- [ ] 变更落在 develop，`task_check` 返回 `ok:true` 且 `acChecked == acTotal`、`dodChecked == dodTotal`、`depsReady:true`
- [ ] 任务体记录两处旧措辞与新措辞的逐字对照，以及各自对应的校验器行号

## Touches

- packages/quay/src/semantic/domain-history/compact-answer.ts
- packages/quay/src/semantic/domain-history/task-prompts.ts
- plugin/test/domain-history-synthesis-shape-agrees-with-validator.test.mjs
- tasks/gap-domain-history-synthesis-shape-teaches-unrefusable-spelling.md