---
id: gap-domain-history-duplicate-heading-addressability
title: Make repeated section headings addressable per occurrence (compact +
  legacy citation resolution)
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

Fix the duplicate-heading addressability defect that refused the seventh Q8 round's `quay-cohort` run. The frozen corpus really carries repeated `## Needs-Human` headings; the catalog prints one token per occurrence, but the shipping resolver re-derives a section by its HEADING with `find()`, so the second and later occurrences can never resolve and are reported as `answer-ref-reassigned` — a false claim that the mapping changed after the prompt was printed. Every printed token must address exactly one frozen section, and a genuinely changed mapping must stay refused. This is an offline correction under GOAL-932 / existing AC-1104; it decides no model change and ticks no Q8 acceptance.

<!-- dedup-ref --> Mechanism search across the open store found only gap-domain-history-real-project-evaluation reporting the defect; no implementation owner exists and `packages/**` is outside that task's Touches. The shipped granularity instrument evaluated reference-catalog.ts/task-codec.ts with peers=[] and mentions=[]. Keep one focused resolver repair, disjoint from the completed fact-citations (token kind) and theme-basis-idiom (basis spelling) repairs.

## Plan

1. Reproduce offline from the FROZEN corpus of the refused run `rep-20261231T064200Z-3d03c9` (snapshot `/data/home/yale/work/quay/.quay/domain-history-evaluation/quay-cohort-2026-12-31T06-41-59-964Z/snapshot.json`, snapshotId `dh-snap:697fc0e93146…`). The task `gap-domain-history-real-project-evaluation` carries TWO `## Needs-Human` sections; the catalog prints two tokens and, over that group, `1/2` re-derive. Parent's independent probe `/tmp/quay-dup-heading-probe-20261231.mjs` reproduces this with zero model calls, using the shipping `buildReferenceCatalog` + `verifySectionEntry` only. Never edit the paid bytes, the frozen snapshot or the refusal record.
2. Make re-derivation identity-based rather than first-match-by-heading. A token must be verified by the occurrence it was bound to (task + heading + start/end + excerpt hash), so the Nth occurrence resolves to the Nth frozen section. ⛔ No `find()` on heading alone; ⛔ no accepting a token just because SOME section with that heading exists. A token whose span/hash no longer matches, a missing task, and a vanished heading each keep their own named refusal.
3. Keep the reading vocabulary honest (硬规则 3/3b): a real, correctly-bound occurrence resolves; a token whose bound occurrence no longer exists is `answer-ref-reassigned` (mapping changed); a reply naming a heading the corpus lacks is still `answer-missing-ref`; an ordinal never printed is still `answer-unknown-ref`; a foreign tag stays `answer-foreign-ref`. Do not fold a resolution defect into a corpus claim, and do not add a new code where an existing one names the fact.
4. Cover the LEGACY path in `task-codec.ts` too: `resolveRef` selects `task.sections.find(candidate => candidate.heading === ref.section && excerptHash !== null)` and only then compares hashes, so a v4-style citation of the SECOND occurrence reads `answer-excerpt-mismatch`. Resolve among all sections sharing that heading by the excerpt hash (or canonical content hash) the reply carries, and let a genuine mismatch or ambiguous-no-match stay refused by name. One resolution rule, both contracts, no second parser.
5. Preserve cache and history: the fix must NOT change printed prompt bytes or the catalog digest when the material is unchanged (the entries already carry span and hash), so already-accepted shards remain valid cache hits; if any identity genuinely must move, bump only that axis and record the consequence explicitly, and never purge or rewrite stored replies/artifacts. Old reports, recordings and refusals stay readable.
6. Offline witnesses carrying the defect's own shape: (a) the real frozen corpus above with duplicate headings — every printed token in the duplicate group re-derives, and a deliberately altered span/hash for the second occurrence still refuses by name; (b) a synthetic corpus with three occurrences under one heading; (c) the legacy path: a citation of the second occurrence accepted, a wrong hash refused; (d) the round-7 refusal `answer-ref-reassigned` replayed from the retained raw bytes and now resolving, labelled REPLAY and never presented as a paid pass. Add the duplicate-heading case to the shared fixture so `domain-history-compact-answer` and any sibling suite exercise it.
7. Out of scope, recorded rather than silently folded in: the same round's `plantuml-js` refusal (`answer-unknown-ref`, token `sf41e72-32` never printed) is a MODEL-side error, not this defect. Any prompt-side guidance that would state the exact printed token range, and any corrective-retry-on-refusal policy, changes prompt/cache identity or per-run cost — record them as deferred options with their cost consequence; do not implement them here and do not describe this repair as making the model comply.

## Acceptance Criteria

- [x] `bash scripts/test.sh plugin/test/domain-history-compact-answer.test.mjs` exits 0 with a duplicate-heading witness: on the real frozen corpus every token in the repeated-heading group re-derives to its own frozen span/hash, and altering one occurrence's span or hash makes exactly that token refuse by name while its siblings still resolve.
- [x] `bash scripts/test.sh plugin/test/domain-history-compact-answer.test.mjs` exits 0: the legacy v4 path accepts a citation of a later occurrence carrying that occurrence's hash/span and refuses a wrong hash by name; missing heading, unprinted ordinal, foreign tag and genuine reassignment remain four distinct refusals. No existing adverse arm is removed or weakened.
- [x] `node scripts/analysis/domain-history-compact-answer.mjs --check` exits 0 after exercising the duplicate-heading resolution through shipping code, with a named control per new reading; the retained round-7 refusal replays offline (REPLAY, then resolved) and the paid bytes, snapshot and record are byte-unchanged. A control that re-introduces first-match-by-heading must turn its own arm red.

## Definition of Done

- [x] The resolver change, its witnesses and the checked evidence are committed and operated through the existing driver/fan-in; exact source revisions, the before/after resolver reading over the frozen corpus and the prompt/catalog identity consequence are recorded. No new generator, no second catalog, no directory/type cycle.
- [x] Zero live model calls, zero profile/model/provider changes, no nested builds in tests/checkers, no edits to paid raw replies, frozen snapshots, source-project task/goal stores or other-kind latest pointers. Duplicate-heading corpora become addressable WITHOUT relaxing any truth condition.
- [x] The repaired build makes the NEXT Q8 run's previously-failed `quay-cohort` shard resolvable under unchanged prompt/catalog identity, so its accepted shards stay cache hits; this task itself launches no campaign, ticks no Q8/Q9 acceptance and does not claim model compliance.

## Evidence

**Source revisions.** Branch `task/gap-domain-history-duplicate-heading-addressability`; resolver fix `fd6e910ee` ("domain-history: address a repeated heading per occurrence, not by heading"), develop `68dc4dbbe` merged at `d89c2796afcf`. Seven files: `packages/quay/src/semantic/domain-history/{reference-catalog,task-codec,compact-answer}.ts`, `plugin/test/domain-history-compact-answer.test.mjs`, `plugin/test/fixtures/domain-history-compact-answer.json`, `scripts/analysis/domain-history-compact-answer.mjs`, `docs/references/domain-history-answer-contract.md`.

**AC1 — duplicate-heading witness on the real frozen corpus.** `bash scripts/test.sh plugin/test/domain-history-compact-answer.test.mjs` → `tests 19, pass 19, fail 0` (exit 0). Test `19 ROUND7-REPLAY` over snapshot `dh-snap:697fc0e93146c8b8…` (`gap-domain-history-real-project-evaluation`, 2 × `## Needs-Human`): both printed tokens re-derive to their OWN span — `s688440-27` → 34510..34754 / hash `1f8ef5e0349c…`, `s688440-29` → 36433..39023 / hash `b41d411d0c43…`. Test `18 DUPLICATE-HEADING-ADDRESSABLE` (three occurrences, synthetic fixture) drifts ONE occurrence's span (`start+1`) and separately its hash (`0…0`): each run refuses exactly that token as `answer-ref-reassigned` while BOTH siblings still resolve.

**AC2 — legacy v4 path plus four distinct refusals.** Same run, test `18`: (b) a v4 citation of the LAST occurrence carrying that occurrence's `excerptHash` decodes and lands on 36433..39023, byte-identical to the v5 decode (`assert.deepEqual` on the whole payload); (d) wrong hash → `answer-excerpt-mismatch`, missing heading → `answer-missing-ref`, hash-less citation → `answer-unresolved-ref`, genuine reassignment → `answer-ref-reassigned`, asserted pairwise distinct. Existing adverse arms `5 FOUR-REFUSALS` and `13 FACT-CITATION-ADVERSE` stay green — none removed, none weakened (suite grew 17 → 19 tests).

**AC3 — checked criterion, named control.** `node scripts/analysis/domain-history-compact-answer.mjs --check` → `14/14 arm(s) passed, 0 failed, 0 not-evaluated` (exit 0). `DUPLICATE-HEADING`: "3/3 tokens of a heading repeated 3× re-derive to their OWN spans; the LAST occurrence decodes through BOTH contracts to span 402..454; drifting one occurrence refuses THAT token as answer-ref-reassigned while its sibling still resolves; a hash no occurrence carries is answer-excerpt-mismatch and a missing heading is answer-missing-ref". `ROUND7-REPLAY` replays the retained round-7 refusal from UNCHANGED raw bytes: `s688440-29` now decodes to span 36433..39023 (**was `answer-ref-reassigned`**) with the recorded refusal preserved. The re-introduced-defect control is registered by name — `scripts/analysis/domain-history-compact-answer.mjs:2055` maps control `first-match-by-heading` → arm `DUPLICATE-HEADING` — and test `9 CHECKER-EXITS-0/1` asserts every injected control turns its own arm red.

**Prompt/catalog identity did NOT move** (cache preserved): catalog digest `4fc963aa211490d62871718b…`, prompt sha256 `821406aab2d6b45ba25b26a6…` — recomputed and asserted equal to the values the refused round-7 prompt was printed under.

**Before/after resolver reading over the frozen corpus:** before → 1/2 occurrences of `## Needs-Human` re-derived and `s688440-29` read `answer-ref-reassigned`; after → 2/2 re-derive and `s688440-29` → span 36433..39023.

**ADR-007 dark axes — direct readings, not a disclaimer:**
- L_G archguard: cycles=0 (`archguard_detect_cycles`, package granularity, `evaluated=true`, `cycles=[]`, `maxScc=1`, `bridges=[]`, 9152 entities over 73 packages, scope fresh at `d89c2796afcf`).
- L_D import-graph: valueSccs=0 typeSccs=0 reverseEdges=0 (`node --experimental-strip-types plugin/scripts/import-graph-check.ts --root <worktree>`, exit 0; headBaseline `{"valueSccs":0,"typeSccs":0,"reverseEdges":0}`), gateLayerViolations=0, retiredShimHits=0.

**Scoped gate and drift guards:** `bash scripts/test.sh --for-task gap-domain-history-duplicate-heading-addressability --allow-thin` → exit 0 (`tests 113, pass 113, fail 0`, every static arm PASS). `registry-bare-filename-scan.ts --check` → PASS (exit 0). `anti-drift-touches-check.ts` → 7 actual file(s), all within the declared Touches (10 glob(s)).

**Boundary honoured:** zero live model calls, zero profile/model/provider changes, no build inside any test or checker (the gitignored `dist` was rebuilt once as a real build step so the scoped gate could consume it), no edit to paid raw replies, frozen snapshots, source-project task/goal stores or other-kind latest pointers. No new generator, no second catalog, no directory/type cycle. The prior round's `exited-not-landed` blocker is discharged: the single implementation commit was already on the branch; this round verified every AC against it and recorded the readings above.

## Touches

- packages/quay/src/semantic/domain-history/reference-catalog.ts
- packages/quay/src/semantic/domain-history/task-codec.ts
- packages/quay/src/semantic/domain-history/compact-answer.ts
- packages/quay/test/domain-history-layering.test.mjs
- plugin/test/domain-history-compact-answer.test.mjs
- plugin/test/fixtures/domain-history-compact-answer.json
- plugin/test/domain-history-cli.test.mjs
- scripts/analysis/domain-history-compact-answer.mjs
- docs/references/domain-history-answer-contract.md
- tasks/gap-domain-history-duplicate-heading-addressability.md

## Filing boundary

Create todo, parent null, goal_ac AC-1104 (GOAL-932), depends_on only the completed gap-domain-history-compact-answer-contract. All checkboxes start unchecked. This is an offline product repair chosen under the already authorized development route, not a model/config decision: no paid call, no prompt/cache identity move unless proven unavoidable, and no change to the real-evaluation task's acceptance or to Q9.
