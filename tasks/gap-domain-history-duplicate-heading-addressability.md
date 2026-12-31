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

- [ ] `bash scripts/test.sh plugin/test/domain-history-compact-answer.test.mjs` exits 0 with a duplicate-heading witness: on the real frozen corpus every token in the repeated-heading group re-derives to its own frozen span/hash, and altering one occurrence's span or hash makes exactly that token refuse by name while its siblings still resolve.
- [ ] `bash scripts/test.sh plugin/test/domain-history-compact-answer.test.mjs` exits 0: the legacy v4 path accepts a citation of a later occurrence carrying that occurrence's hash/span and refuses a wrong hash by name; missing heading, unprinted ordinal, foreign tag and genuine reassignment remain four distinct refusals. No existing adverse arm is removed or weakened.
- [ ] `node scripts/analysis/domain-history-compact-answer.mjs --check` exits 0 after exercising the duplicate-heading resolution through shipping code, with a named control per new reading; the retained round-7 refusal replays offline (REPLAY, then resolved) and the paid bytes, snapshot and record are byte-unchanged. A control that re-introduces first-match-by-heading must turn its own arm red.

## Definition of Done

- [ ] The resolver change, its witnesses and the checked evidence are committed and operated through the existing driver/fan-in; exact source revisions, the before/after resolver reading over the frozen corpus and the prompt/catalog identity consequence are recorded. No new generator, no second catalog, no directory/type cycle.
- [ ] Zero live model calls, zero profile/model/provider changes, no nested builds in tests/checkers, no edits to paid raw replies, frozen snapshots, source-project task/goal stores or other-kind latest pointers. Duplicate-heading corpora become addressable WITHOUT relaxing any truth condition.
- [ ] The repaired build makes the NEXT Q8 run's previously-failed `quay-cohort` shard resolvable under unchanged prompt/catalog identity, so its accepted shards stay cache hits; this task itself launches no campaign, ticks no Q8/Q9 acceptance and does not claim model compliance.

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