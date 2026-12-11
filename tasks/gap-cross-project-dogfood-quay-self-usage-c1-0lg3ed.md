---
id: gap-cross-project-dogfood-quay-self-usage-c1-0lg3ed
title: "[cross-project dogfood] goal-driver only reads exit conditions under a
  heading literally starting `退出条件`; a `## 统一指标与退出条件` section reads as…"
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

**Claim**: goal-driver only reads exit conditions under a heading literally starting `退出条件`; a `## 统一指标与退出条件` section reads as absent and the verdict is insufficient before any AC is read.

**Quay-side components**: `plugin/scripts/goal-driver.ts`

**Why this is Quay-generic, not host-local**: the claim names Quay's own mechanism, not the source project's product; the source project is only where the failure became visible.

## Evidence
- `tasks/gap-goal918-exit-conditions-combined-heading-unreadable.md:27` — 二级标题依次为：`命题`、`范围`、`非目标`、`统一指标与退出条件` —— 没有任何一节的标题逐字等于 `退出条件`
- `tasks/gap-goal918-exit-conditions-combined-heading-unreadable.md:39` — extractSections() 的正则要求标题逐字以 `退出条件` 开头 ... ⇒ `hasExitConditions()` 返回 false ⇒ `goalSufficiencyVerdict()` 直接 `return "insufficient"`，根本不读在域 AC
- `plugin/scripts/goal-driver.ts:1154` — ⛔ 退出条件**不开**该项：`hasExitConditions` 是机械可证层，其语义不得因本次改动而变。
- `plugin/scripts/goal-driver.ts:1175` — const all = extractSections(body, "退出条件");
- `plugin/scripts/goal-driver.ts:1206` — if (!hasExitConditions(String(goal.body ?? ""))) return "insufficient";

- round: `cpd-736818-1796953824871-0lg3ed` (record `cross-project-dogfood@cpd-736818-1796953824871-0lg3ed::c1`)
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
- `tasks/gap-cross-project-dogfood-quay-self-usage-c1-0lg3ed.md`
