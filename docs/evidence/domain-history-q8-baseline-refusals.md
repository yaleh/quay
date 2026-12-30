# Q8 baseline refusals — preserved, with their ORIGINAL implementation binding

Task: `gap-domain-history-q8-offline-readiness`
Machine-readable companion: `domain-history-q8-baseline-refusals.json`
Source: `gap-domain-history-real-project-evaluation`, branch
`task/gap-domain-history-real-project-evaluation`, head `7cc804daf43043c9ab287ab1992613882b865332`.

**This file is history, not readiness.** It records what the Q8 real evaluation actually got back
from the configured model through the public CLI, and why each attempt stopped. The repair task
(`gap-domain-history-q8-offline-readiness`) copies these receipts **unchanged**: the implementation
digest they were produced under is theirs, and no new hash is substituted into them. Re-sealing an
old receipt with a new implementation would erase exactly the defect it recorded.

## The three real refusals

| id | corpus | code | verdict |
|---|---|---|---|
| `wesep-js` | wesep-js, all 32 tasks | `answer-unlabelled-member` | **model-error** |
| `plantuml-js` | plantuml-js, all 72 tasks | `answer-missing-ref` | **model-error** |
| `quay-cohort` | quay, the 10 declared GOAL-932 cohort roots | `answer-theme-basis-mismatch` | **validator-defect** |

The attribution is not prose: `domain-history-refusal-attribution.mjs` parses the assertion the
shipping validator itself quoted, re-checks it against the **frozen rows**, and derives the verdict.
A claim the corpus contradicts is `model-error`; a claim the corpus carries is `validator-defect`.

- `wesep-js` — the reduce assigned the label `gap:goal-ac-evidence-carrier` to a member whose frozen
  row carries `labels = ["gap"]`. The product refused a genuine fabrication.
- `plantuml-js` — a unit reply cited `## Proposal` for a task whose frozen body has no such heading.
  The product refused a genuine fabrication.
- `quay-cohort` — **the validator was wrong.** The reduce asserted
  `gap-domain-history-shared-report-runtime → gap-domain-history-authority-aware-snapshot`, and the
  refusal said 「the frozen corpus carries no dependency edge」. The frozen row *does* carry it:

  ```
  dependsOn.value = ["gap-domain-history-contract-capabilities",
                     "gap-domain-history-authority-aware-snapshot"]
  ```

  The shipping codec split the basis value on the ASCII `->` only, so `A → B` never reached the edge
  lookup and `to` stayed `undefined` — a **parse** failure reported as a **corpus fact**
  (硬规则 3b). The prompt itself spells event chains with `→` and stated no format.

## What the repair changed, and what stayed pinned

| leg | counterexample | measured cause | repair |
|---|---|---|---|
| grounded codec | the `→` edge refused as a corpus fact | `split("->")` only | `parseDependencyEdge` accepts `->` and `→`, requires two non-empty endpoints, and separates the FORMAT reading (`answer-edge-syntax-invalid`) from the FACT reading (`answer-theme-basis-mismatch`); the prompt declares the spelling (`prompt/v4`) |
| rejected raw reply | a decoder rejection kept only a reason string | the shard cache stores `rawText` for ACCEPTED answers only | `run-store/analyzer-attempts.ts` persists every attempt's exact bytes/hash/attempt/execution/producer/refusal before the retry |
| kind-correct validate | `report validate --kind domain-history` read the claims carrier and said absent | validate routed every kind to `validateReport` | `report/domain-validation.ts` validates the domain artifact + frozen source with named nonpasses |
| full facts | the producer froze rows WITHOUT facts; every family read `unimported` | `collectDomainFacts` had no caller on the public path | `collection-service.ts`; the public plan and the producer share it |

**Not reopened:** Q1–Q7 stay as they landed. The two genuine model fabrications above are *correct
adverse controls* — the repair does not weaken them to make a reply pass.

## Status reproduced by the repair

`node scripts/analysis/domain-history-offline-readiness.mjs --check` re-derives the codec leg from
the **same frozen edge** (read from this checkout's own task files) in both spellings, and the other
three legs from isolated offline runs. That is **offline readiness** — a different reading from
"the Q8 real evaluation now succeeds". Q8 remains unevaluated against a live model; Q9 remains
unreleased. The repaired producer can preflight the next bounded Q8 evaluation (declared
roots/IDs/exclusions, fact coverage, model/config identity, context/output/retry/wall protection and
an estimate) and **refuses to launch it without an explicit `--launch`**.
