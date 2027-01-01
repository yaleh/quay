---
id: gap-domain-history-truncated-citation-must-declare-prefix
title: "domain-history: 引用整节却只读了 600 字符前缀，必须声明前缀或显式披露"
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

独立复核在**已发布**报告里反复发现同一形状，且**偏移可量化**：

- plantuml：`open:gap-compound-layout-proportion#0` 断言「没有任何 AC/DoD 行覆盖 flat 退化」，而反驳它的子句起于该节 **788 字符中的第 637 字符**（越过 `TASK_SECTION_EXCERPT_CHARS = 600` 的墙 37 个字符）。
- plantuml：`open:gap-placement-strategy-encapsulation#0` 断言「render 对比输出未被复现」，而它**就在所引那一节里**，起于 **1535 字符中的第 1087 字符**。
- wesep：`dev:wesep-web-runtime` 断言「Verification 节被截断在 1855 字符、从未给出 AC4 退出码」，而该节是**完整的 1854 字符**，三项都写着。

关键机制：**报告挂的是整节引用，模型读的却是前 600 字符**。于是引用看起来完整、断言听起来像看过了整节，而判据无法区分「我读了整节」与「我只读了前缀」。

v10 已加了一条 prompt 规则（不得从截断节选断言不存在），**实测无效**：v11 里这一类仍在。规则改不动它，需要**机制**。

本任务做机制：**让「只读了前缀」成为回复必须声明的事实**，而不是模型可以默认省略的东西。

## Plan

1. 契约新增一个引用限定：当被引节长度 > `TASK_SECTION_EXCERPT_CHARS`（即 prompt 只印了前缀）时，该引用**必须**带 `readPrefix: true`（或等价具名字段）。
2. 新增具名拒绝（例如 `answer-truncated-citation-undeclared`）：引用了会被截断的节、却没有声明只读前缀 ⇒ 拒绝，点名字段路径、节与长度。
3. 报告渲染时，**带该限定的引用旁必须打印该限定**（例：`（仅前 600 / 1854 字符）`），使读者一眼看到断言的证据边界。⛔ 不加限定就把前缀当整节用，是本任务要消灭的东西。
4. ⛔ 不改 `TASK_SECTION_EXCERPT_CHARS`（提高它只是把墙挪远，不解决「断言超出视野」）。

## AC

- [ ] `bash scripts/test.sh plugin/test/domain-history-truncated-citation.test.mjs` 退出码 0，含三臂：`ARM PREFIX-UNDECLARED-REFUSED`、`ARM PREFIX-DECLARED-ACCEPTED`、`ARM SHORT-SECTION-UNCHANGED`
- [ ] `ARM SHORT-SECTION-UNCHANGED` 是负控制：长度未超窗口的节引用**不需要**声明，且不接受多余限定（证明判据不扩大到无关引用）
- [ ] 报告渲染层有断言：带 `readPrefix` 的引用其输出中含前缀限定串（读渲染函数真实输出，⛔ 不是读字段）
- [ ] `bash scripts/test.sh --test-concurrency=1 plugin/test/domain-history-*.test.mjs` 不新增红

## DoD

- [ ] 判据能取假：关掉"未声明即拒绝"的分支 ⇒ 臂 1 红（读数记进任务体）
- [ ] 变更落在 develop，`task_check` 返回 `ok:true`
- [ ] 任务体记录上述三处实测偏移（637/788、1087/1535、1854 完整）作为因果证据

## Touches

- packages/quay/src/semantic/domain-history/task-codec.ts
- packages/quay/src/semantic/domain-history/compact-answer.ts
- packages/quay/src/semantic/domain-history/analyzer.ts
- packages/quay/src/report/report-service.ts
- plugin/test/domain-history-truncated-citation.test.mjs
- tasks/gap-domain-history-truncated-citation-must-declare-prefix.md

## 政策依据

2027-01-01 采纳的取舍：**结构化 0 容错；散文不追 0，靠缩小散文面降错；无法结构化的，改为"声明只读前缀"或显式披露。** 本任务属第三类。