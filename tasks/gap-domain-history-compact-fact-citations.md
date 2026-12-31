---
id: gap-domain-history-compact-fact-citations
title: Fix compact fact citations end to end and distinguish wrong-kind references
status: ready
labels:
  - gap
  - defect
  - domain-history
parent: null
children: []
extra:
  schema: execution
  acceptance: bash scripts/test.sh
    plugin/test/domain-history-compact-answer.test.mjs && node
    scripts/analysis/domain-history-compact-answer.mjs --check
depends_on:
  - gap-domain-history-compact-answer-contract
goal_ac: AC-1104
---
## Proposal

Fix the concrete implementation mismatch exposed by the compact pilot: the prompt/catalog publishes frozen fact tokens (`f…`) as citable evidence, but every compact evidence slot translates sections only and calls a KNOWN fact token `answer-unknown-ref`. Preserve the full available-facts product requirement by supporting actual frozen fact citations, not deleting facts from the prompt or silently discarding the model's citations. This is an offline code repair under GOAL-932 / existing AC-1104, not a model-choice decision or a waiver of pilot/Q8 acceptance.

<!-- dedup-ref --> Mechanism search of the open store found only gap-domain-history-compact-answer-pilot reporting the failure; no open implementation owner. Shipped granularity advice evaluated the compact-answer/task-codec/reference-catalog files with peers=[]; the Q8 task is only a prose mention, not a substantive source owner. Keep one focused citation-pipeline repair, separate from the already paid pilot's evidence. The completed gap-domain-history-compact-answer-contract remains historical accepted work; this adds the missing fact-bearing branch, not a second protocol/generator.

## Plan

1. Reproduce from the retained plantuml pilot run `rep-20261230T234925Z-84fc45`: original snapshot, inputHash, unit, raw reply SHA-256 `e53c3e91c112d8713f291a2a1bc354d174850e73d8a2d328f7d8308825a1e947`, and rebuilt prompt hash `cb61d723b3f428a180c2428582f4f80ebf548b945b85b70174a5e55de125624c`. `f497486-19` resolves as a fact in catalog digest `0a86222e2d43c827018c3c9ef2da41386a3dc6bb27c28c4558243c3d6e29324e`, is printed in the prompt, yet decode refuses at development.evidence[3]. Parent independent observer `/tmp/quay-compact-fact-citation-probe-20261231.mjs` reproduces this with zero model calls. A section-only in-memory diagnostic accepts after removing 23 fact refs; that is a discriminating control ONLY, not a fix or a rewritten successful evaluation. Never modify the paid original bytes or its failure record.
2. Carry both frozen section and fact references through compact translation, shared evidence resolution, assembly, persistence and public validation/query/evidence. Reuse existing fact bundle, typed EvidenceRef and frozen fact-span/hash builders/readers; factor a shared leaf when required rather than inventing parallel citation logic. Fact identity includes source+factId and scope, and the mapping must re-derive rawHash and actual frozen bytes. Do not disguise a fact as a task section or promote model judgments to mechanical authority. Preserve original per-statement binding and fact-to-task association; a fact about another task cannot support a task-specific claim merely because its token is in the catalog. Relations retain distinct evidence from the required endpoint sides; one multi-task fact or duplicate refs cannot vacuously satisfy both sides without the declared association semantics.
3. Make known-but-wrong-kind distinct from unknown/unbound, foreign, reassigned and catalog drift across all current token consumers. A task token in an evidence-only slot or fact token in a task endpoint has a named kind mismatch, while valid fact tokens are permitted in supported evidence slots. Unknown ordinals remain unknown; malformed refs, corrupt hashes, cross-scope/foreign/unprinted facts and changed association remain nonpass. Update the prompt examples/rules to state allowed token kinds consistently. Version affected prompt/codec/cache identity when semantics change, preserve old reports/raw/catalog bindings and explicit legacy replay; no shared cache purges.
4. Add FACT-BEARING offline fixtures and real collector-backed temporary workspaces (goals, commits, lifecycle/gate events and attempts/opaque sessions) through unit AND synthesis. Assert captured prompts actually print the fact tokens exercised; verify resulting report citations read the original frozen fact bytes through public report evidence and validate. Preserve task-only behavior, multilabel/themes, cross-unit relations, original labels/direction/notes, strict JSON, immutable rejected raw, model/config/envelope protections and claims/default/latest. No blanket acceptance of a token just because it resolves.
5. Replay the unchanged paid reply under its original protocol to demonstrate the old failure, then under the explicitly repaired implementation/catalog semantics without pretending it was originally accepted or newly generated. Required result is legitimate fact citation decoding and correct per-item association; if the full old reply contains a SECOND genuine defect after the first refusal is fixed, retain and diagnose it rather than editing the original or demanding acceptance of invalid claims. Exercise a complete valid fact-bearing offline reply/report as the positive end-to-end control. Move the probe/witness into durable test/checker code; temporary paths are secondary pointers only.
6. Extend the existing compact-answer checker/test rather than adding another readiness framework. `domain-history-compact-answer.mjs --check` must execute this fact-bearing path and reject missing fact evidence support, corrupt raw hashes, wrong-kind collapse and wrong-task binding via named adverse controls. Existing offline-readiness/facts/query guards and semantic equivalence tests remain load-bearing. No live model, build inside tests, profile/provider/model change, service restart, source-project task mutation or pilot success claim in this repair. Integrate with existing driver and normal fan-in; any newly required concrete collateral file must be declared through task ABI before editing.

## Acceptance Criteria

- [ ] `bash scripts/test.sh plugin/test/domain-history-compact-answer.test.mjs` exits 0 with real fact-bearing unit and synthesis cases. Printed valid `s…`/`f…` refs resolve to the exact frozen task/fact spans with correct source/scope/hash and statement association. Public artifact validate/query/evidence re-derive those citations; task-only/legacy replay still works. Wrong-task/foreign/unprinted/corrupt/reassigned facts and insufficient relation-side evidence fail by name.
- [ ] `bash scripts/test.sh plugin/test/domain-history-compact-answer.test.mjs` exits 0. Known wrong-kind references produce a distinct kind-mismatch reading; genuinely unbound IDs remain unknown. Same catalog/prompt selection is used at generation and decoding, affected version/cache axes are honest and history is retained. Existing malformed/false-reference/authority/producer/envelope/raw/latest protections remain unchanged.
- [ ] `node scripts/analysis/domain-history-compact-answer.mjs --check` exits 0 only after exercising actual shipping fact-citation pipeline. Named controls for section-only regression, wrong-kind-as-unknown, wrong-task fact binding and frozen-hash tampering each turn their own arm nonpass. The paid original snapshot/reply/hash and original refusal are preserved; offline replay is labelled replay and is not a paid pilot pass. Any newly uncovered genuine reply defect is recorded rather than repaired in the historical bytes.

## Definition of Done

- [ ] The production code, durable fact-bearing witnesses and strengthened existing checker are committed and run through the existing driver/fan-in; record exact source revisions, original failure/control and repaired per-item evidence readings. No new generator, duplicated fact store or directory/type cycle is introduced; architecture readings or unmeasured axes are explicit.
- [ ] No live model or profile changes, no nested builds in tests/checkers, no alteration/deletion of paid originals, source-project stores or other-kind latest. All required offline acceptance passes without dropping facts/citations or weakening truth/association checks. Offline repair does not complete the small pilot, full Q8, Q9 or GOAL-932.

## Touches

- packages/quay/src/semantic/domain-history/compact-answer.ts
- packages/quay/src/semantic/domain-history/reference-catalog.ts
- packages/quay/src/semantic/domain-history/task-codec.ts
- packages/quay/src/semantic/domain-history/task-prompts.ts
- packages/quay/src/semantic/domain-history/task-analyzer.ts
- packages/quay/src/semantic/domain-history/fact-evidence.ts (new)
- packages/quay/src/semantic/domain-history/query.ts
- packages/quay/test/domain-history-layering.test.mjs
- plugin/test/domain-history-compact-answer.test.mjs
- plugin/test/fixtures/domain-history-compact-answer.json
- plugin/test/domain-history-facts.test.mjs
- plugin/test/domain-history-cli.test.mjs
- plugin/test/domain-history-offline-readiness.test.mjs
- scripts/analysis/domain-history-compact-answer.mjs
- scripts/analysis/domain-history-facts.mjs
- scripts/analysis/domain-history-query.mjs
- scripts/analysis/domain-history-offline-readiness.mjs
- docs/references/domain-history-answer-contract.md
- tasks/gap-domain-history-compact-fact-citations.md

## Filing boundary

Create todo with goal_ac AC-1104, parent null, depends_on only the completed compact-answer-contract task. All AC/DoD unchecked. This is the implementation correction chosen to advance the already authorized route, not a request for the human to decide four small code details. The existing small pilot receives this hard repair dependency and stays separately accepted. Its subsequent new bounded campaign must use fresh preflight and an explicit defect-fix relaunch reason, not an automatic repeated payment on unchanged code. Q8 and Q9 dependencies and original acceptance remain intact.

