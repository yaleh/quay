---
id: gap-domain-history-counts-drop-refs
title: "domain-history: compact 契约的拼写/作用域陷阱——9 次付费 run 逐条点名并修复（codec v6 / prompt v16）"
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
## Proposal

compact 回答契约在真实付费 run 上暴露的每一条都是「**一个字段两种读法**」或「**形状教了一种判据拒绝的写法**」。逐条点名（每条都是实测 run id + 实测 tokens）：

1. `rep-20270101T121437Z-d2948b`（2 次调用 / 70,526 tokens）：`counts: [{family:"goal", value:513, refs: []}]` → 判据读成「513 条记录 over 0 refs」，即 `refs` 缺省＝数族、`refs: []`＝数「这零条」，同一可选字段两种读法。
2. `rep-20270101T123252Z-f6f62e`（105,298 tokens）：形状里的占位符是**带引号**的 `"value": "<…>"`，模型照抄成字符串 `"42"` → `answer-shape-invalid`。
3. `rep-20270101T130330Z-a00f89`：`counts[0].refs[0]` 在解析成冻结 id **之前**就做 kind 校验，任何带 refs 的计数都不可验证。
4. `rep-20270101T135653Z-cab602`（43,272 tokens）：一个 4 任务的 unit 诚实数了 4，判据拿全语料 10 去比。
5. `rep-20270101T143424Z-2fe2d7`（82,663 + 79,309 tokens）：synthesis `scope[0].subject` 写 prompt 自己打印的原始 `taskId` → `answer-unknown-ref`；修好后又 `answer-truncated-citation-undeclared`，而**那一条修复注记的收尾句正好教它写裸 token**。
6. `rep-20270101T145213Z-356203`（44,741 + 39,591 tokens）：unit 的 `evidence` 写 `{ref}`（少一个键）与 `scope[4].subject` 写原始 id，两种拼写陷阱各一次。
7. `rep-20270101T151821Z-f5f459`（全部 unit + 修好的 synthesis 都过）：组装阶段 `unknown-field … evidence[*].readPrefix` —— 接口声明了该字段、闭合字段集没有它。
8. `rep-20270101T153814Z-d430fb`（85,257 + 80,599 tokens）：规则要求按 `excerptTruncated` 声明，而 **GLOBAL pass 的表头根本不打印这个标志**，两次猜法各被一条不同码拒绝。
9. `rep-20270101T160821Z-640c67`：**发布成功**（4 calls、replayed 0/4、reportValidated true）。

## AC

- [ ] `grep -n 'COMPACT_PROMPT_VERSION = ' packages/quay/src/semantic/domain-history/compact-answer.ts` 读出 `…/task-prompt/v16`；`grep -n 'COMPACT_CODEC_VERSION = '` 同文件读出 `…/task-codec/compact/v6`
- [ ] `bash scripts/test.sh --test-concurrency=1 plugin/test/domain-history-*.test.mjs` 退出码 0（分支尖 287 tests / 287 pass / 0 fail）
- [ ] `node --test packages/quay/test/domain-history-layering.test.mjs` 退出码 0（8/8）
- [ ] 六条见证臂按名存在（`grep -c` 于 plugin/test）：`ARM TASK-COUNT-IS-UNIT-SCOPED`、`ARM RAW-TASK-ID-BINDS`、`ARM WRAPPED-TOKEN-IS-THE-TOKEN`、`PREFIX-READING-IS-IN-THE-CLOSED-SET`、`declaration` 注记臂（`domain-history-corrective-retry` 内）、`ARM REFS-IS-NAMED`
- [ ] 本条契约下的 quay-cohort 评估 PUBLISHED：`rep-20270101T160821Z-640c67`，`phase: succeeded`，producer 报 `reportValidated: true` 且 `replayed: "0/4"`
- [ ] 8 个提交经机械 fan-in 落进 develop（`git log --oneline develop | grep -c 'domain-history:'` 至少含 `c23ca3a9d6`、`5c6a44dde3`、`266140c57c`、`a417e6d81f`、`8749b2dea8`、`a0163704da`）

## DoD

- [ ] 落进 develop 后，上面每一条 AC 的读数**从 develop 重新取**（⛔ 不引用分支读数），并写进 `## Evidence`
- [ ] `quay task check` 返回 `ok:true`；未落地前本任务不得为 done（merge ≠ done 的反向同样成立：done 需要 develop 上的读数）
- [ ] 本任务体记录 9 次 run 的逐条 run id 与 tokens（已在 Proposal 中）

## Touches

- packages/quay/src/semantic/domain-history/compact-answer.ts
- packages/quay/src/semantic/domain-history/task-codec.ts
- packages/quay/src/semantic/domain-history/refusal-repair.ts
- packages/quay/src/semantic/domain-history/contract.ts
- plugin/test/domain-history-structured-claims.test.mjs
- plugin/test/domain-history-compact-answer.test.mjs
- plugin/test/domain-history-corrective-retry.test.mjs
- plugin/test/domain-history-contract.test.mjs
- plugin/test/domain-history-bounded-view-claims.test.mjs
- plugin/test/domain-history-synthesis-shape-agrees-with-validator.test.mjs
- plugin/test/fixtures/domain-history-compact-answer.json
- tasks/gap-domain-history-counts-drop-refs.md