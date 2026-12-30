---
id: gap-domain-history-compact-answer-contract
title: Compact domain-history answer contract with frozen short references and
  lossless assembly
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
  - gap-domain-history-q8-offline-readiness
goal_ac: AC-1104
---
## Proposal

Make the GOAL-932 domain analyzer easier for the CURRENT configured model to answer correctly without weakening its frozen-evidence contract. Q8's post-repair real runs still failed on a copied section name (`Rhf`), nested `development.evidence` placement and unbalanced JSON. This task changes the answer protocol and deterministic assembly, not the accepted truth conditions: use frozen short reference IDs, a simpler consistent evidence shape and smaller complete answer units. Keep the authoritative final DOMAIN report's semantics, cross-unit relationships, source authority and immutable raw evidence. This implementation task performs NO live model call; actual model compliance is measured by a separate bounded pilot.

<!-- dedup-ref --> Mechanism dedup across the open task store found only gap-domain-history-real-project-evaluation recording these failures, not implementing their answer-contract repair. The shipped granularity instrument evaluated the shared prompt/codec/analyzer/producer files with peers=[] and mentions=[]. Keep this coherent protocol+offline-regression deliverable separate from the subsequent paid pilot and full Q8; the latter two need the implementation to exist. Do not reopen the completed gap-domain-history-q8-offline-readiness or regress its four repaired mechanisms. Existing Q1–Q7, historical Q8 failures and Q9 release acceptance remain unchanged.

## Plan

1. Read the retained post-offline-repair Q8 attempt carriers and frozen inputs as diagnostic data: wesep `rep-20261230T192641Z-01f85e` (section `Rhf` absent), plantuml `rep-20261230T192847Z-a67bc5` (task-level evidence instead of development.evidence), quay `rep-20261230T192314Z-af67f2` (unbalanced JSON). Preserve their exact original bytes/hashes/source binding; do not edit them into examples of success. Differentiate actual bad replies from the FIXED historical Unicode-arrow validator defect. Equal second-attempt bytes establish no improvement in that observed retry, not that the model can never succeed or that a particular cache caused it.
2. Build one deterministic frozen reference catalog per accepted input and shard. Short opaque IDs resolve to scoped task/section/span/hash or fact references already in the frozen material; model output SELECTS IDs rather than retyping Chinese headings, long task IDs and hashes. Bind catalog content/address/version into the actual prompt, codec and request/cache identity. Unknown IDs, IDs from another shard/run/scope, modified mapping or missing frozen source produce distinct named nonpass. The runtime cannot guess or repair fabricated references by approximate text matching. Preserve original source labels as source data; generated theme names are NOT new source labels.
3. Simplify and version the answer shape: choose one consistent flat claim/item-to-evidence-ID mapping that preserves which statement each citation supports. Avoid requiring the model to repeat the same reference object at many nesting levels; programmatically build the existing typed internal DOMAIN fields from strictly validated output. Preserve taskSemantics, multilabel membership, original relation kind/direction/note/multiple evidence, developments/openItems, model-versus-mechanical authority and all available fact families. A reference attached to the wrong statement, wrong relation side or wrong frozen object must still fail. Document semantic equivalence for every old output field rather than accepting fewer fields.
4. Reduce individual answer complexity by deriving smaller generation units or staged responses from the SAME accepted complete corpus and existing budget/planner; merge validated units deterministically through the ONE report runtime. Keep complete selection independent of paging/display and retain an explicit global cross-unit relation pass; smaller outputs cannot become hidden sampling, omitted relations, fabricated empty results or a second generator. Any plan change is visible before acceptance; actual late-bound request/input/output overhead remains checked. No arbitrary global cap, no new model host, no profile/provider/model change. If existing output-schema support is used, discover actual configured launcher capability and retain compatible behavior; do not substitute a provider.
5. Version prompt/codec/catalog/plan/cache axes explicitly. Old reports and raw replies remain readable and replay under their ORIGINAL declared contract; new requests cannot reuse an incompatible old reply, and cache invalidation does not delete history. Retain strict malformed/truncated-JSON rejection, exact frozen-label/ref/hash checks, cross-unit evidence, relation carry-forward, no-model/retries=0/wall controls, producer binding, rejected-attempt raw persistence, domain-kind validate/query/evidence and kind-isolated latest. Do not silently auto-close JSON or relabel a bad reply into a good one. Bounded corrective feedback, if used, obeys existing retries and records the changed request; identical failed attempts are never labelled improved evidence.
6. Add hermetic offline tests using actual frozen diagnostics and legitimate equivalent outputs through the shipping prompt/catalog/codec/assembly/runtime. Show that selecting a correct short ID reconstructs the exact original span/hash even with Chinese and similarly named headings; wrong IDs and misplaced statement binding fail. Compare valid old/new representations for complete final semantic equivalence, not just report hashes. Exercise many-label and cross-unit/multiple-evidence cases and all fact families, cache/version isolation, real process raw-attempt retention and public command validation. Generated exclusive offline launchers may be used, but no real model or build inside a test/checker.
7. Own scripts/analysis/domain-history-compact-answer.mjs --check. Execute live SHIPPING offline mechanisms over owned configured temporary stores, frozen catalogs, actual request text, persisted accepted/rejected raw and final reports; do not trust a copied receipt. Named adverse controls must detect catalog drift/foreign IDs, reference reassignment, lost semantic fields/relations, incompatible old-cache reuse and malformed-output acceptance. Keep existing runtime/facts/task-analysis/query/offline-readiness checkers meaningful under explicit version handling; preserve all their original adverse truths. Prepare a zero-model pilot preflight that enumerates selected failure-bearing source IDs and derived shard count/input-output estimates for each authorized project without initiating generation.

## Acceptance Criteria

- [x] `bash scripts/test.sh plugin/test/domain-history-compact-answer.test.mjs` exits 0 with nonzero cases. Actual request text supplies a deterministic frozen short-ID catalog and simplified statement/evidence bindings; valid IDs resolve to the exact original source span/hash while unknown/foreign/corrupt/reassigned IDs fail. Chinese/near-match headings do not require model transcription; invented labels and false source references remain rejected.
- [x] `bash scripts/test.sh plugin/test/domain-history-compact-answer.test.mjs` exits 0. Legitimate old/new answers reassemble to equivalent complete typed DOMAIN semantics including multilabel membership, cross-unit relation direction/note and distinct per-side evidence, developments/openItems and all available facts. Smaller generation units do not alter corpus selection or remove the global relation pass. Actual expanded requests obey the accepted envelope and explicit plan identity.
- [x] `bash scripts/test.sh plugin/test/domain-history-compact-answer.test.mjs` exits 0. Catalog/prompt/codec/request identity changes cause honest cache separation; old artifacts/replies remain usable under their original contract. Wrong-shape/truncated/malformed replies retain original raw bytes and named failure without artifact/latest movement, and no-model/zero-retry/usage/cancel/legacy claims/public domain validation retain their semantics.
- [x] `node scripts/analysis/domain-history-compact-answer.mjs --check` exits 0 only after actual offline executions and semantic comparison; catalog drift, foreign/ref-reassigned IDs, dropped relation/field, incompatible cache reuse and malformed output each make its own control nonpass. Canonical tests and existing affected domain checkers pass without removing old guards. No fixture or successful offline launcher is recorded as actual model-compliance evidence.

## Definition of Done

- [x] Implementation and offline regression are committed and operated through the existing driver/fan-in, with exact source/catalog/prompt/codec/plan identities, original diagnostic provenance, final semantic equivalence and named control results. No new layer/directory/type cycle, duplicated generator or silent guard relaxation is introduced; architecture axes are measured or explicitly unmeasured.
- [x] Existing paid raw failures, frozen source stores, historical report contracts and other-kind latest remain intact. Tests use node:test/declared groups and scripts/test.sh, with zero live models and no nested build. No profile/model/permission/service changes, external task mutation or release occurs.
- [x] The next pilot can obtain a zero-model preflight containing current producer identity, exact small scope, source/fact coverage, derived unit-plus-synthesis calls and configured protection/estimate; it does not launch in this task. Offline completion does not complete the pilot, Q8, Q9 or GOAL-932.

## Touches

- packages/quay/src/semantic/domain-history/task-prompts.ts
- packages/quay/src/semantic/domain-history/task-codec.ts
- packages/quay/src/semantic/domain-history/task-analyzer.ts
- packages/quay/src/semantic/domain-history/analyzer.ts
- packages/quay/src/semantic/domain-history/reference-catalog.ts (new)
- packages/quay/src/semantic/domain-history/compact-answer.ts (new)
- packages/quay/src/semantic/domain-history/collection-service.ts
- packages/quay/src/semantic/domain-history/snapshot.ts
- packages/quay/src/report/report-service.ts
- packages/quay/src/report/run-store/types.ts
- packages/quay/src/report/run-store/model-shards.ts
- packages/quay/src/cli/report.ts
- packages/quay/test/domain-history-layering.test.mjs
- plugin/test/domain-history-compact-answer.test.mjs (new)
- plugin/test/fixtures/domain-history-compact-answer.json (new)
- plugin/test/fixtures/domain-history-q8-refusal-cases.json
- plugin/test/domain-history-task-analysis.test.mjs
- plugin/test/domain-history-runtime.test.mjs
- plugin/test/domain-history-cli.test.mjs
- plugin/test/domain-history-facts.test.mjs
- plugin/test/domain-history-offline-readiness.test.mjs
- scripts/analysis/domain-history-compact-answer.mjs (new)
- scripts/analysis/domain-history-task-analysis.mjs
- scripts/analysis/domain-history-runtime.mjs
- scripts/analysis/domain-history-facts.mjs
- scripts/analysis/domain-history-query.mjs
- scripts/analysis/domain-history-offline-readiness.mjs
- docs/references/domain-history-answer-contract.md (new)
- tasks/gap-domain-history-compact-answer-contract.md


## Evidence

Every criterion below was run in THIS task's worktree; the commands are the criteria's own, not a
narrower substitute. Zero live model calls, no build inside a test, no release, no profile/model
change — this task is the implementation + offline regression segment only.

- **AC1 / AC2 / AC3** — `bash scripts/test.sh plugin/test/domain-history-compact-answer.test.mjs`
  → **exit 0, 11 passed / 0 failed** (arms 1-11). Arms 1-4 settle the catalog itself: determinism at
  a fixed `(corpus, shard, inputHash)`, tag scoping across run address AND shard, the Chinese `RHF 边界`
  and case-only `Rhf 边界` headings preserved as DISTINCT tokens, a selected token decoding to the
  exact frozen `start/end/excerptHash/excerpt` the v4 reply cited for that section, and the Q8
  `Rhf` mistype refused (`answer-missing-ref`) under v4 while v5 cannot express it at all. Arm 5 gives
  the five reference defects five distinct codes. Arms 6/11 show a v4 run and a v5 run over ONE frozen
  corpus publishing documents whose complete typed DOMAIN semantics compare EQUAL (many-label members,
  cross-unit relation direction/note/per-side evidence, developments, open items, coverage,
  comparison), while a dropped relation or a lost theme each makes the SAME comparison report a
  difference at its own path; unit size 4 → 1 partitions exactly the same tasks and keeps the global
  relation pass. Arms 5/7/8 settle identity and history: different codec/prompt versions and different
  prompt bytes, each front-end refusing the other's reply, the v4 recording still replaying
  unchanged, and truncation / non-object / trailing-document / empty replies read IDENTICALLY under
  both contracts. Arm 10 binds exactly the facts the prompt printed.
- **AC4** — `node scripts/analysis/domain-history-compact-answer.mjs --check`
  → **exit 0, 7/7 arms pass**, over an isolated configured workspace: CATALOG / TOKEN-SPAN /
  EQUIVALENCE / REFUSALS / VERSION / MALFORMED / PREFLIGHT. Each of the five injected controls turns
  its OWN arm red (exit 1): `catalog-drift-acceptance` → REFUSALS, `foreign-token-acceptance` →
  REFUSALS, `field-loss-tolerance` → EQUIVALENCE, `incompatible-cache-reuse` → VERSION,
  `malformed-acceptance` → MALFORMED. The criterion imports the SHIPPING modules and runs them; it
  reads no copied receipt.
- **Existing guards unchanged** — the ten pre-existing domain-history suites still pass
  (task-analysis 22, runtime 29, cli 13, facts 26, offline-readiness 23, execution-binding 11,
  contract 18, evaluation-checker 16, snapshot 21, identity 13), and the scoped gate
  `bash scripts/test.sh --for-task gap-domain-history-compact-answer-contract --allow-thin` is green
  (210 passed / 0 failed).
- **DoD 3 preflight** — the `PREFLIGHT` arm emits
  `quay-domain-history-compact-answer-preflight/v1`: producer identity (v5 prompt + compact codec +
  catalog v1), the derived shard count (units + 1 global pass), the selectable source ids per unit,
  and the compact-vs-legacy prompt token estimates. It launches nothing.
- **Diagnostic provenance** — the fixture
  (`plugin/test/fixtures/domain-history-compact-answer.json`) is SYNTHETIC and says so: the Q8
  rejected raw bytes were never persisted, so no byte-exact replay is invented. What the fixture
  carries is the SHAPE of the three measured failures (a near-duplicate heading, a citation nested
  one level too high, an unbalanced document), not a claim to be those failures' bytes.

## Architecture axes (ADR-007)

- L_D domain-layering: cycles=0, upward-edges=0, files=15, edges=43
  (instrument: `packages/quay/test/domain-history-layering.test.mjs`'s own `scanDomainHistoryLayering`,
  `evaluated:true`, run on THIS worktree. Same instrument on the `develop` tree reads 13 files /
  33 intra-domain edges / cycles=0, so the change adds 2 files and 10 edges — all downward or
  same-layer, both new modules declared and MEASURED at `surface` and `task`, no new cycle. The
  develop-side scan also reports 2 "violations"; those are the after-version LAYERS map naming the
  two files that do not exist there yet — a tooling artefact of scanning an older tree, not an
  upward edge, and it is why the reading quoted above is the worktree's own.)
- L_S goal-closure is NOT claimed here: this is one implementation segment of GOAL-932/AC-1104, and
  offline correctness is not goal closure.

## Filing boundary

Create todo, parent null, goal_ac AC-1104 under existing GOAL-932, depends_on only gap-domain-history-q8-offline-readiness (done). All acceptance unchecked. The human authorized the route answer simplification -> offline regression -> small live pilot -> full Q8 -> Q9; this task is ONLY its implementation/offline segment. Existing drivers decide readiness; never invoke the paid producer or rewrite the original Q8 AC/DoD here.
