---
id: gap-routine-architecture-analysis-god-package-serve-view-render-mixed-concerns-131
title: "architecture-analysis: serve-render.ts is 1310 lines / 41 exports mixing
  four responsibilities its own symbol list separates cleanly — markdown
  rendering (renderMarkdown 605, inlin"
status: ready
labels:
  - gap
  - routine-filed
  - architecture-analysis
parent: null
children: []
extra: {}
---
## Finding
serve-render.ts is 1310 lines / 41 exports mixing four responsibilities its own symbol list separates cleanly — markdown rendering (renderMarkdown 605, inlineMarkdown 731, linkifyEntities), HTML shell/table helpers (tableWrap 63, escapeHtml), three CSS theme blocks (pageStyles 78, modernistStyles, detailStyles, shellStyles) and pagination (DEFAULT_PAGE_SIZE) — inside serve/view, the package with repo-max fanIn 573 / fanOut 200 / 90 entities / cycleCount 0; it is the last unexecuted step of the roadmap recorded by done task gap-routine-architecture-analysis-god-package-serve-view-fanin-516 ('finally serve-render.ts page chrome').

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1798026681094` · ts `2026-12-23T11:51:21.094Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|god-package-serve-view-render-mixed-concerns-1310-lines`
- 观测符号：`renderMarkdown`、`inlineMarkdown`、`tableWrap`、`pageStyles`、`modernistStyles`、`shellStyles`、`escapeHtml`、`linkifyEntities`
- 涉及文件：
- `packages/quay/src/serve/view/serve-render.ts:605`
- `packages/quay/src/serve/view/serve-render.ts:731`
- `packages/quay/src/serve/view/serve-render.ts:63`
- `packages/quay/src/serve/view/serve-render.ts:78`
- kind：`god-package`
- verdict：`confirmed`

## Requested action
extract serve/view/markdown.ts (renderer + inline/linkify) and serve/view/styles.ts (theme CSS consts) leaving serve-render.ts as page chrome, then re-run the directory-cycle guard and archguard get_package_metrics on 26b300e9 to show serve/view fanOut drops without adding a package with a new inbound/outbound pair.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|god-package-serve-view-render-mixed-concerns-1310-lines` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-23T11:51:21.094Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `god-package-serve-view-render-mixed-concerns-1310-lines`（routine `architecture-analysis`，runId `architecture-analysis-1798026681094`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/serve/view/serve-render.ts`
- `tasks/gap-routine-architecture-analysis-god-package-serve-view-render-mixed-concerns-131.md`