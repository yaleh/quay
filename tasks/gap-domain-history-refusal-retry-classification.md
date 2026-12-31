---
id: gap-domain-history-refusal-retry-classification
title: "domain-history: 语义类拒绝不得盲重问，保真类拒绝可修复"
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

Q8 第 9 轮付费运行 `rep-20261231T102225Z-52c050` 在 synthesis shard 上以
`answer-relation-drift` 拒答，耗尽 484,004 tokens / 5 calls。随后两次盲重问各花 159,288 tokens，
两次请求字节完全相同（`rawHash 9394d952…`），第二次在构造上不可能与第一次不同。

两个独立缺陷：

**缺陷 A（可修复边界漏了一类）。** `answer-relation-drift` 与 `answer-omitted-relation` 在
`refusal-repair.ts` 的 `NON_REPAIRABLE_REFUSAL_CODES` 里。但这两条判定的不是"这个读法对不对"，
而是"reduce 有没有把你**自己的** unit 答案原样搬运"——正确值就是 synthesis prompt 中
`units[].answer` 已经印出的那些 relation 的 kind/direction/from/to/note/evidence。模型手上就有
正确值，所以这是**程序性保真**纠正，与已在可修复集里的 `answer-fact-unbound-task`（"你自己声明的
任务关联不覆盖这句话"）同一族。修复注记只需说"从 unit 自己的答案里原样抄 note 与 evidence"，
不泄露任何语料内容、不暗示 graders 想要哪个 token。

**缺陷 B（违反自家真值条件）。** `report-service.ts:1893` 的 `decodeRetryable` 对**任何** model
transport 上的解码拒绝都盲重问。这与 `refusal-repair.ts` 头注释写明的 Plan 6f
"a claim the corpus contradicts must not be re-rolled until it passes" 直接冲突：对一条语义拒绝
重发相同字节，就是反复掷骰直到通过。实测代价 159,288 tokens/次，且本次两个请求字节相同，
成功率在构造上为零。

两者都只在**判定表**上改，不改任何真值条件：修复后的接受仍要过同一个 `checkSynthesisReduce`，
盲重问的取消只是不再花一次调用去问同一句话。

<!-- dedup-ref -->
机制查重：`tasks/gap-domain-history-corrective-retry-on-refusal.md`（已 done）建立了"每 shard 最多一次纠正式重试"的机制，本任务不重建它，只修它引用的**分类边界**（哪一类可修、哪一类可盲重问）。未发现其它同机制任务。

## Plan

1. `refusal-repair.ts`：把 `answer-relation-drift` / `answer-omitted-relation` 移入
   `REPAIRABLE_REFUSAL_CODES`，并新增 `REPAIR_NOTE_KINDS`（每个可修复码显式归入
   `reference` 或 `fidelity` 两类注记之一；未列 ⇒ 该码就不在可修复集里，测试钉死键集相等）。
2. `repairNoteFor` 按 kind 分派两种正文：`reference` 保持今日字节不变；`fidelity` 只有一段
   确定性正文（说明本拒绝是"保真"而非"语料说错"、unit 答案已印在上方、原样搬运
   kind/direction/from/to/note/evidence、不得改写 note 也不得另选引用），且**不打印任何 token 范围**
   ——它不需要，打印反而扩大了注记面。
3. 新增 `isBlindRetryableRefusal`（allow-list：`answer-malformed-json` / `answer-not-an-object` /
   `answer-shape-invalid` / `answer-truncated` —— 都是**发射形式**缺陷，重发同一问句确实可能得到
   不同的字节）。`report-service.ts` 的 `decodeRetryable` 增加该条件，其余语义拒绝在第一次就终止。
4. 见证测试（零模型调用，走真实 `execute()` 路径 + fake model port）：
   - ARM SEMANTIC：synthesis 首次即 `answer-relation-drift`，且该拒绝**不可修复时**（用一个
     未被列入可修复集的语义码，例如 `answer-theme-basis-mismatch`）⇒ 恰好 1 次调用、1 条 ledger。
   - ARM FIDELITY：synthesis 首次 `answer-relation-drift`，第二次按注记修正后通过 ⇒ 2 次调用，
     attempt 2 的 lineage `refusal.code === "answer-relation-drift"`，注记正文为 fidelity 版，
     且注记中不含任何 `t…/s…/f…` token。
   - ARM FORM（负控制）：`answer-malformed-json` 仍盲重问 ⇒ 2 次调用，证明改动没有波及形式类。
5. 落地：scoped 测试绿 ⇒ 合入 develop。

## AC

- [ ] `node scripts/test.sh plugin/test/domain-history-corrective-retry.test.mjs` 退出码 0，且该文件包含名为 `ARM SEMANTIC` / `ARM FIDELITY` / `ARM FORM` 的三个用例
- [ ] ARM SEMANTIC 断言：一次不可修的语义拒绝导致 `retries + 1 ≥ 2` 时**仍只有 1 次**模型调用，且 `result.run.modelCalls` 该 shard 记录数为 1
- [ ] ARM FIDELITY 断言：`answer-relation-drift` 经一次修复后通过（2 次调用），attempt 2 的 `repair.refusal.code === "answer-relation-drift"`，其注记以 fidelity 正文开头且不含匹配 `/[tsf][0-9a-f]{6}-[0-9]{2}/` 的 token
- [ ] ARM FORM 负控制断言：`answer-malformed-json` 在 `retries:1` 下产生 2 次调用
- [ ] `node scripts/test.sh --for-task gap-domain-history-refusal-retry-classification` 退出码 0

## DoD

- [ ] 改动经真实 `execute()` 运行路径验证（非仅单元函数），三个 ARM 在同一份 prepared run 机制内可重复
- [ ] 变更落在 develop，`node packages/quay/bin/quay.js task check gap-domain-history-refusal-retry-classification` 报 `ok:true` 且 `missing:[]`
- [ ] 任务体内引用保留运行 `rep-20261231T102225Z-52c050` 的字节相同 attempt 对照（缺陷证据）与本轮改后的分类读数（修复证据）

## Touches

- packages/quay/src/semantic/domain-history/refusal-repair.ts
- packages/quay/src/report/report-service.ts
- plugin/test/domain-history-corrective-retry.test.mjs
- tasks/gap-domain-history-refusal-retry-classification.md