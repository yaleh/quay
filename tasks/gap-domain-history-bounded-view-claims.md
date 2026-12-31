---
id: gap-domain-history-bounded-view-claims
title: 'domain-history: 不得从有界视角下"语料里没有"或精确计数的断言'
status: needs-human
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1108
---
## Proposal

三份**已发布**的真实报告里的每一条引用都能解析、节与 hash 都对、`provenance` 完整——而独立复核在其中找到 **13 条 adverse**。共因是同一条：**模型被给了有界视角，却被允许像面对完整材料一样下结论**。

三个变体，都有实测偏移或计数证据：

1. **截断的节选。** `task-prompts.ts:59` `TASK_SECTION_EXCERPT_CHARS = 600`。prompt 已印 `excerptTruncated: true`，但没有任何规则禁止据此断言"记录里没有 X"。plantuml 复核给出两处硬偏移：被否定的子句在 788 字符那节的**第 637 字符**（越墙 37 字）、在 1535 字符那节的**第 1087 字符**；两处报告挂的都是**整节**引用，所以引用看起来完整而读数停在 600。wesep 更直接：报告说某节"截断在 1855 字符、所以从未给出 AC4 退出码"，而该节是**完整的 1854 字符，三项都写着**。
2. **有界的事实打印。** `FACT_PRINT_LIMIT = 24`，而 `recordCount` 同时印着（quay-cohort：goal 512 / commit 200 / event 114 / attempt 42 / session-ref 31）。模型数了印出来的行，报成语料总数（"三次未落地"实为四次）。
3. **无关联事实在所有层不可见。** release commits 的 `links: []`，于是既不进入 unit 的"按任务关联"事实窗口，也落在合成侧 24/200 之外。plantuml 报告因此断言"冻结事实中没有任何发布事件、包版本"——而语料里有**七条带版本号的 release 记录**（`release: v0.3.1` … `v0.5.3`）。

本任务修前两个变体（规则级），第三个变体的**残余**（记录仍不会出现在报告里）作为具名 limitation 记录，不假装解决。

⚠️ 诚实记账：实现先于立案（`cb47d9156`），因此该提交的 anti-drift 检查当时是 NOT-EVALUATED（任务不存在），不是通过。立案后需重跑一次 anti-drift。

<!-- dedup-ref -->
机制查重：`gap-domain-history-synthesis-units-printed-in-v4-citation-form`（done，v9）修"units 块印了被拒的引用形式"；`gap-domain-history-synthesis-catalog-must-cover-unit-citations`（在飞）修"catalog 覆盖不全"。本任务修第三件事：**断言的范围**——可见性有界时不许下总体结论。同一族、不同机理。

## Plan

1. `compact-answer.ts` 的 `COMPACT_RULES`（unit 与 synthesis 两趟 pass 都印）追加两条规则：
   - `excerptTruncated: true` 的节是**前缀**；不得据它断言"记录没有/未提及/省略"某内容。看不见不等于不存在，诚实读法是 `null` 或不作该条。
   - 事实族的 `recordCount` 大于印出行数时，任何计数必须取自 `recordCount`，⛔ 不得数印出来的行。
2. `COMPACT_PROMPT_VERSION` v9 → v10（两趟 pass 的字节都动），同步所有字面 pin，fixture 按既有约定重录并保留 `…V9`。
3. ⛔ 不动 `FACT_PRINT_LIMIT`、⛔ 不动 `TASK_SECTION_EXCERPT_CHARS`、⛔ 不动任何校验器——本任务约束的是**断言的正当性**，不是判据。

## AC

- [ ] `bash scripts/test.sh plugin/test/domain-history-bounded-view-claims.test.mjs` 退出码 0，含三臂：`ARM TRUNCATED-IS-MARKED`、`ARM COUNT-RULE-PRESENT`、`ARM RULE-CANNOT-BE-ABSENT`
- [ ] `ARM RULE-CANNOT-BE-ABSENT` 是负控制：把两条规则从同一 prompt 里剥掉后，同一判据必须**变红**（证明判据不是恒真）
- [ ] `bash scripts/test.sh --test-concurrency=1 plugin/test/domain-history-*.test.mjs` 退出码 0
- [ ] `node scripts/analysis/domain-history-real-evaluation-produce.mjs --only quay-cohort`（⛔ 无 `--launch`）打印的 producer 里 `promptVersion` 为 v10

## DoD

- [ ] `node scripts/analysis/domain-history-compact-answer.mjs --check` 退出码 0（改版后契约仍自洽）
- [ ] 立案后重跑 `anti-drift-touches-check` 退出码 0（此前是 NOT-EVALUATED，见 Proposal 的诚实记账）
- [ ] `docs/references/domain-history-answer-contract.md` 的版本轴同步到 v10（不留 v9 字样）
- [ ] 变更落在 develop，`task_check` 返回 `ok:true`
- [ ] 任务体记录第三条残余（无关联事实不可见）作为 limitation，并写明它**不是**本任务修好的

## Touches

- packages/quay/src/semantic/domain-history/compact-answer.ts
- plugin/test/domain-history-bounded-view-claims.test.mjs
- plugin/test/domain-history-compact-answer.test.mjs
- plugin/test/domain-history-synthesis-shape-agrees-with-validator.test.mjs
- plugin/test/fixtures/domain-history-compact-answer.json
- docs/references/domain-history-answer-contract.md
- tasks/gap-domain-history-bounded-view-claims.md

## 执行状态

实现已提交于分支 `task/gap-domain-history-bounded-view-claims`：commit `cb47d9156`，见证 3/3、家族串行 259/259、分层 8/8、`domain-history-compact-answer.mjs --check` 15/15。