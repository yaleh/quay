---
id: gap-cross-project-dogfood-quay-self-usage-c2-0lg3ed
title: "[cross-project dogfood] buildSufficiencyFollowupPrompt states '正文缺非空 ##
  退出条件 节' whenever exit text is empty, so a combined-heading goal is…"
status: ready
labels:
  - gap
  - cross-project-dogfood
parent: null
children: []
extra: {}
---
## Proposal
Cross-project Quay dogfooding round `cpd-736818-1796953824871-0lg3ed` read the real usage artifacts of source project `quay-self-usage` and formed this hypothesis; an independent verifier and an independent refuter both returned `supported`.

**Claim**: buildSufficiencyFollowupPrompt states '正文缺非空 ## 退出条件 节' whenever exit text is empty, so a combined-heading goal is reported as missing the section, sending the author at the wrong fix.

**Quay-side components**: `plugin/scripts/goal-driver.ts`

**Why this is Quay-generic, not host-local**: the claim names Quay's own mechanism, not the source project's product; the source project is only where the failure became visible.

## Evidence
- `plugin/scripts/goal-driver.ts:2885` — exit === "" ? `${gid} 充分性 insufficient：正文缺非空 ## 退出条件 节`
- `plugin/scripts/goal-driver.ts:2899` — "(NONE — the goal body carries no non-empty `## 退出条件` section. That absence is ITSELF why the mechanical layer judged `insufficient`...)"
- `tasks/gap-goal918-exit-conditions-combined-heading-unreadable.md:17` — 阻碍原因：GOAL-918 充分性 insufficient：正文缺非空 ## 退出条件 节
- `tasks/gap-goal918-exit-conditions-combined-heading-unreadable.md:19` — 这句是 `buildSufficiencyFollowupPrompt` 按机械分支逐字选定的 card-facing 摘要 ... 退出条件的实质已经写下，只是挂在一个机械层读不到的合并标题下

- round: `cpd-736818-1796953824871-0lg3ed` (record `cross-project-dogfood@cpd-736818-1796953824871-0lg3ed::c2`)
- source project: `quay-self-usage`
- verifier verdict: `supported`; refuter verdict: `supported`

## Plan
1. Reproduce the claim from the cited positions above (the artifact that exposed it), then read the named Quay-side surface.
2. Either fix the mechanism, or record why the claim does not hold for Quay's own code — the round's refuter was satisfied, so "it is only that host" needs its own evidence.
3. Correct `## Touches` to the files the fix actually changes before editing them.

## Acceptance Criteria
- [ ] the Quay-side mechanism named in the claim behaves as the claim says (reproduce it from the cited positions)
- [ ] the fix is verified on Quay's own tree, not only on the source project that exposed it

## Definition of Done
- the defect is fixed or shown not to exist, and the round's claim is answered in the task body.

## Touches
- `plugin/scripts/goal-driver.ts`
- `plugin/test/goal-sufficiency-followup.test.mjs`
- `tasks/gap-cross-project-dogfood-quay-self-usage-c2-0lg3ed.md`

## Dark Axis
该轴仍暗,理由:本切片只改 goal-driver 内「card-facing 机械句由哪个谓词选定」一处及其回归测试；无新增模块、无新增/删除 import 边，包间依赖拓扑未变，L_D/L_G 无新读数可采。
