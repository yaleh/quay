---
id: gap-domain-history-prose-token-resolution
title: "domain-history: 散文里的 token 也必须能解析（结构槽位已验，散文没人验）"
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

对已发布报告 `rep-20270101T061738Z-852dd9`（quay-cohort，prompt v11）的独立复核采样 32 条：27 supported、**5 adverse**。其中一条是**新形态且可机械抓**：

```
rel:15623fedbdf32181 — "task tbbd11d-02 consumes … that tbbd11d-01 establishes."
tbbd11d 在冻结 snapshot.json 与 plan.json 中出现 0 次，只出现在这一条注记里。
```

所有校验器都放行了，因为**token 只在结构槽位里被验**（`evidence[]`、`from`/`to`、`taskRef`、`member.taskRef`），**散文里没人验**（`note`、`expectation`、`interpretation`、`currentBoundary`、`question`、`reason`、`summary`、`title`）。于是回复可以在散文里编造一个 token 形状的指称而不被发现。

这与 `gap-domain-history-synthesis-units-printed-in-v4-citation-form`（units 块印被拒写法）同族：都是"引用正当性"，但那条修的是**印出来的形式**，这条修的是**验的范围**。

<!-- dedup-ref -->
机制查重：`gap-domain-history-mechanical-claim-checks`（done）把 attempt 失败原因印出来、把 `depends_on` 方向做成判据；本任务不重复它们，只把 token 校验的范围从结构槽位**扩展到散文**。`gap-domain-history-compact-fact-citations`（done）建立 token 与 `legacyEvidenceOfTokens`，不重建。

## Plan

1. 新增具名拒绝 `answer-prose-ref-unresolved`：decode 时扫描契约携带的**散文字段**（在**一处**枚举这些字段，取自解码后载荷自身的形状；⛔ 不扫描任意 JSON，⛔ 不扫描已有自己判据的结构化引用槽位），发现 `/[tsf][0-9a-f]{6}-\d{2}/` 形状且该 catalog 未绑定的子串即拒绝，点名字段路径、token 与 shard。
2. catalog 绑定过的 token 出现在散文里是**合法**的（注记本可以回指已引用过的 ref）。
3. 该拒绝归入**可修复**族 + `reference` 注记类（它是一个能靠重读 prompt 修正的引用缺陷）。

## AC

- [ ] `bash scripts/test.sh plugin/test/domain-history-prose-token-resolution.test.mjs` 退出码 0，含四臂：`ARM PROSE-REF-RESOLVED`、`ARM FABRICATED-PROSE-TOKEN-REFUSED`、`ARM STRUCTURED-SLOTS-UNCHANGED`、`ARM REPAIR-NOTE`
- [ ] `ARM PROSE-REF-RESOLVED` 是负控制：catalog 绑定过的散文 token **必须被接受**（证明不误杀合法回指）
- [ ] `ARM STRUCTURED-SLOTS-UNCHANGED`：结构槽位里的坏 token 仍产生它**自己**的拒绝码，不是新码
- [ ] `bash scripts/test.sh --test-concurrency=1 plugin/test/domain-history-*.test.mjs` 不新增红（既有红只有 `domain-history-compact-pilot-checker`，若不同请点名）

## DoD

- [ ] 判据能取假：把散文扫描关掉 ⇒ 臂 2 红（读数记进任务体）
- [ ] 变更落在 develop，`task_check` 返回 `ok:true`
- [ ] 任务体记录复核给出的 `tbbd11d` 逐字读数（含"在 snapshot/plan 中出现 0 次"这一实测）作为因果证据

## Touches

- packages/quay/src/semantic/domain-history/task-codec.ts
- packages/quay/src/semantic/domain-history/analyzer.ts
- packages/quay/src/semantic/domain-history/refusal-repair.ts
- plugin/test/domain-history-prose-token-resolution.test.mjs
- tasks/gap-domain-history-prose-token-resolution.md

## 执行状态

实现已并行开始（worktree `gap-domain-history-prose-token-resolution`，分支同名，从 develop 起）。