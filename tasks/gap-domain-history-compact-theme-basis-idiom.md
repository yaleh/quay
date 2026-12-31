---
id: gap-domain-history-compact-theme-basis-idiom
title: "Give the compact synthesis a legal idiom for a MULTI-label theme basis
  (pilot refusal #2)"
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

The compact answer pilot's second paid campaign (`rep-20261231T031432Z-6122a4`, retained in
`/home/yale/work/plantuml-js/.quay/reports/runs/rep-20261231T031432Z-6122a4/`) was refused by the
SHIPPING validator:

```
answer-theme-basis-mismatch: synthesis.themes[1].basis:
  theme "gap-defect-layout" is grouped by label "gap-defect-layout"
  but member "gap-build-clean-dist-and-harness-metrics-path" does not carry it
```

Re-derived this round from the retained raw reply (zero model calls): the refused `basis.value`
`gap-defect-layout` **is the hyphen-join of that theme's OWN `labels` array**
`["gap","defect","layout"]`, which the same reply had already filled correctly. The contract prints
`labels` as an ARRAY ("the cluster's labels; each must appear on at least one member") but types
`basis` as a SINGULAR `"<a label>"`, and its only rule is "If you group a theme by a label or a
dependency edge, say so in `basis`". A multi-label cluster therefore has **no legal spelling**:
`{"kind":"label","value":"<one of the three>"}` under-states the cluster, and
`{"kind":"none","value":null}` denies the grouping that `labels` has just asserted. The invented
compound is what that gap produces.

**The control sits in the same reply, so this is a measurement and not an explanation**
(硬规则 4 推论四): `themes[0]` has ONE label (`["milestone"]`) and wrote
`{"kind":"label","value":"milestone"}` — accepted, no complaint; `themes[1]` has THREE and had to
invent a compound — refused. The only variable that differs between the two themes is label
cardinality, so the model demonstrably understands the single-label rule and breaks only where the
contract cannot express the answer.

This is a **contract repair**, not a pilot relaunch. `gap-domain-history-compact-answer-pilot` is
the acceptance owner for the paid run, and its `## Touches` and DoD forbid changing the
prompt/codec/catalog inside it. The sibling repair `gap-domain-history-compact-fact-citations`
(done) fixed the OTHER refusal in the same campaign (the `f…` citation path) and is disjoint from
this one: that repair made a token kind legal, this one makes a *statement* about a grouping legal.
Fixing it is what lets the next bounded relaunch measure the MODEL rather than a rule the model
cannot state.

<!-- dedup-ref --> The open-store search finds no implementation owner: the pilot reports the
refusal but may not change the contract, `gap-domain-history-compact-answer-contract` is `done`
(historical accepted work), and `gap-domain-history-compact-fact-citations` is `done` and closed the
disjoint `f…` defect. Keep ONE focused contract change here — no second protocol, no generator, no
evidence rewrite. The paid bytes, their `rawHash`, the independent review and the pilot's failed
verdict stay exactly as they are; a repaired contract does not retroactively pass a paid reply.

## Plan

1. Reproduce the refusal OFFLINE from the retained bytes, with ZERO model calls: rebuild the
   synthesis prompt/catalog from the frozen snapshot in the campaign bundle, re-run the shipping
   decoder on `task_synthesis--e2-a1.json`'s `rawText`, and confirm the recorded
   `answer-theme-basis-mismatch` at `themes[1].basis`. Then prove the two-in-one controlled contrast
   by flipping ONLY the label cardinality: a single-label theme under the same prompt is accepted.
   The paid original, its hash and its refusal are never edited.
2. Give the contract ONE legal idiom for a multi-label cluster and state the rule in the prompt, not
   only in `task-codec.ts`. Prefer the shape that adds NO new vocabulary to the model's job: a
   `label` basis whose value is the **theme's own validated label set** (the frozen `labels` array,
   already verified label-by-label against the members), accepted only when it is exactly that set —
   or, equivalently, requiring a multi-label theme to declare `{"kind":"none"}` and letting the
   already-verified `labels` array carry the grouping. Whichever is chosen, the rule lives in the
   prompt AND the decoder, and both say the same thing.
3. Keep the refusal vocabulary honest (硬规则 3/3b): a `label` basis that names a token NOT among
   the members' frozen labels stays `answer-theme-basis-mismatch`; a basis value that is neither a
   frozen label nor the theme's own label set must be refused by a code that names what it is,
   never folded into a generic unknown/unsupported reading. No refusal may collapse into a
   accept-shaped value on input it cannot read.
4. Add offline witnesses that carry the defect's own SHAPE — a **fact/theme-bearing fixture with a
   multi-member, partially-shared-label cluster** (the case `themes[1]` is an instance of, and the
   one the existing fixture corpus cannot express because its themes are single-label). The positive
   arm decodes; the adverse arm (the retained compound spelling) is refused by name.
5. Extend the EXISTING compact-answer checker/test rather than adding another readiness framework.
   `node scripts/analysis/domain-history-compact-answer.mjs --check` must execute the multi-label
   path and turn its own arms nonpass on: the compound spelling, a basis naming a label no member
   carries, a basis naming a frozen label carried by only SOME members, and a silent acceptance of
   an unreadable value. Every arm must be able to go red (硬规则 4 推论三).
6. Move the affected identities (`COMPACT_PROMPT_VERSION` → `v7`, codec axis if the READING moved)
   so a stored `v6` reply can never be served as this contract's answer, and so the pilot's
   preflight/run identity comparison keeps rejecting an older preflight. Preserve the historical
   `v6` bytes, the paid replies, the independent review and every rejection record; purge no shared
   cache.
7. Hand the pilot a concrete, implementation-bound relaunch reason: record in the pilot's body the
   exact `--relaunch-reason` text naming THIS change (plus its prompt/codec identity), so the next
   bounded campaign is a sanctioned Plan 9 relaunch and not a blind worker retry. This task itself
   makes **no** model call, starts **no** campaign and changes no model/profile/configuration.
8. Keep every existing guard load-bearing: task-only/legacy replay, wrong-kind vs unknown, foreign
   and reassigned refs, corrupt/frozen-hash tampering, strict JSON, immutable rejected raw,
   envelope/protection checks and claims/default/latest. Land through the existing driver/fan-in.

## Acceptance Criteria

- [x] `bash scripts/test.sh plugin/test/domain-history-compact-answer.test.mjs` exits 0 with a NEW multi-label witness: a theme whose members share the label set `["gap","defect","layout"]` decodes under the sanctioned idiom, while the retained spelling `{"kind":"label","value":"gap-defect-layout"}` is refused by name. The test prints the accepted payload digest and the refusal code for the adverse arm; the two arms differ only in `basis`.
- [x] The prompt itself states the multi-label rule: the rebuilt synthesis prompt for a multi-label cluster contains the instruction, and a source-reading assertion pins it (a rule that lives only in `task-codec.ts` is the defect being repaired). Quoted line(s) and the prompt hash are in the evidence.
- [x] `node scripts/analysis/domain-history-compact-answer.mjs --check` exits 0 and each new arm can be made to fail: compound spelling, label-not-carried, label-carried-by-some-members-only, and an unreadable basis value each turn their own arm nonpass (named, not generic).
- [x] The retained paid reply `rep-20261231T031432Z-6122a4` still re-derives its recorded `answer-theme-basis-mismatch` from its unchanged `rawHash`; the pilot's historical evidence, its `26 pass / 3 fail / 16 not-evaluated` reading and its independent review are byte-unchanged (sha256 before/after quoted).
- [x] `packages/quay/test/domain-history-layering.test.mjs` still reports `cycles=0 violations=0` and no new cross-layer edge is introduced; `COMPACT_PROMPT_VERSION` moved to the new identity while an older `v6` reply remains unservable as this contract's answer.

## Definition of Done

- The chosen multi-label idiom is implemented in BOTH the prompt and the decoder, with the offline witnesses (positive + every adverse arm) committed and run through the existing driver/fan-in; the exact source revisions and the before/after prompt+codec identity are recorded.
- The paid pilot evidence, its raw bytes, hashes, independent review and failed verdict are preserved unmodified; no post-hoc correction of the model's claim, no retroactive pass, no cache purge, no source-project task/goal mutation.
- No model call, no campaign launch, no profile/provider/model change, no live service restart, and no test/checker that calls a model or runs a build.
- The pilot is handed the concrete `--relaunch-reason` text (and its identity) in its own body, so the sanctioned relaunch is mechanical. This repair does not complete the pilot, full Q8, Q9 or GOAL-932.

## Touches

- packages/quay/src/semantic/domain-history/compact-answer.ts
- packages/quay/src/semantic/domain-history/task-codec.ts
- packages/quay/src/semantic/domain-history/analyzer.ts
- packages/quay/src/semantic/domain-history/reference-catalog.ts
- plugin/test/domain-history-compact-answer.test.mjs
- plugin/test/fixtures/domain-history-compact-answer.json
- plugin/test/domain-history-offline-readiness.test.mjs
- scripts/analysis/domain-history-compact-answer.mjs
- scripts/analysis/domain-history-task-analysis.mjs
- tasks/gap-domain-history-compact-answer-pilot.md
- docs/references/domain-history-answer-contract.md
- docs/evidence/domain-history-compact-pilot.md
- tasks/gap-domain-history-compact-theme-basis-idiom.md

## Filing boundary

Create `todo`, `parent: null`, `goal_ac: AC-1104` (GOAL-932 Q4 — the compact answer contract's own
AC), `depends_on` only `gap-domain-history-compact-answer-contract`. It is the missing
implementation owner `gap-domain-history-compact-answer-pilot` names as a hard same-store
dependency; that pilot now `depends_on` this task, so the pilot is mechanically not dispatchable
until the repair lands. No model is called during implementation, and this task may not tick, relax
or rewrite any pilot/Q8/Q9 acceptance.

## Evidence

Every reading below comes from this branch (`task/gap-domain-history-compact-theme-basis-idiom`, base
`263d38297` + implementation commit `81bfa2d`, merged with `develop`) with **zero model calls** and
**zero build steps**. The paid campaign's bytes were only READ.

### AC1 — the witness (`node --experimental-strip-types --test plugin/test/domain-history-compact-answer.test.mjs` → 17/17 pass)

- **test 16 MULTI-LABEL-BASIS, positive arm.** A theme whose members carry the label set
  `["gap","defect","layout"]` decodes under the declared idiom
  (`{"kind":"none","value":null}` + the theme's own already-verified `labels` array).
  Accepted payload digest (sha256 of the decoded themes) =
  `46a920749f11d918b936acc3622f3d040239655c5163bc2d159d493b4166fb63`.
- **adverse arm.** The retained spelling `{"kind":"label","value":"gap-defect-layout"}` reads
  `answer-theme-basis-mismatch` at `synthesis.themes[0].basis`, reason
  `theme "gap-defect-layout" is grouped by label "gap-defect-layout" but member "witness-core" does not carry it`.
  The test strips `basis` from both arms and `deepEqual`s them, so the two differ in `basis` and nothing else.
- **the other two readings, same test.** `answer-basis-partial-label` (`layout`, carried by 1 of 2
  members) and `answer-basis-not-a-label` (array / number / empty string). A frozen label that no
  member of the cluster carries stays `answer-theme-basis-mismatch`.
- The witness lives in the fixture (`multiLabelWitness`: 3 tasks, a fully-shared and a
  partially-shared cluster) because the shared corpus cannot express the shape — all its themes are
  single-label, which is exactly why the paid reply had to invent one.

### AC2 — the rule lives in the ASK, not only in the codec

Rebuilt synthesis prompt for the multi-label witness: identity `quay-domain-history-task-prompt/v7`,
sha256 `448f5e4404bb3b83520d7a649ec20a1fc0697934d6ece6849aa67df9e0fff8d1`. Two instruction lines, quoted
verbatim (pinned by a source-reading assertion that filters the prompt's `- ` lines — ⛔ not a comment,
⛔ not a paraphrase):

> - A `label` basis names exactly ONE frozen label, and that label must be carried by EVERY member of the theme. It is ⛔ not the theme key, and ⛔ never several labels joined into one name: a theme whose `labels` are "gap", "defect" and "layout" does NOT have the basis "gap-defect-layout" — no member carries a label by that name, so that reading is refused.
> - When no single label is carried by EVERY member — the ordinary case of a theme grouped by several labels — say `{"kind":"none","value":null}`: the theme's own `labels` array carries the grouping, and the codec has already checked each of those labels against the members. A `none` basis therefore does ⛔ not mean 「grouped by nothing」; it means 「not grouped by one label or one edge」.

The prompt's answer-shape line was moved with them (`value: "<ONE label that every member carries (⛔
never several labels joined together), or one edge …, or null>"`).

### AC3 — the criterion and four control arms (`node scripts/analysis/domain-history-compact-answer.mjs --check` → **exit 0, 12/12 arms pass**)

`MULTI-LABEL-BASIS PASS` prints each reading by name; each has its OWN injected control and each
control turns that arm red (exit 1) with the sub-reading it lost:

| control (`--inject-control-failure …`) | red reading |
|---|---|
| `multi-label-compound-acceptance` | `COMPOUND-ACCEPTED: the invented hyphen-join (the paid reply's own spelling) was ACCEPTED` |
| `multi-label-unshared-acceptance` | `UNSHARED-ACCEPTED: a frozen label no member of the cluster carries (witness-only) was ACCEPTED` |
| `multi-label-partial-acceptance` | `PARTIAL-ACCEPTED: a real label carried by SOME members only (layout) was ACCEPTED` |
| `multi-label-unreadable-acceptance` | `UNREADABLE-ACCEPTED: a ["gap","defect","layout"] basis … was ACCEPTED — an unreadable value must never share the shape of a reading` |

### AC4 — the paid reply stays history (zero model calls)

`PAID-BASIS-REPLAY PASS`: from the unchanged `rawText` of
`rep-20261231T031432Z-6122a4/analyzer-attempts/task_synthesis--e2-a1.json`
(`sha256(rawText) = c5c7e798882e4d2b0ba5e5c1cdba5eb5a71f45e4da1f02f99ceec7adb47274a3` = its recorded
`rawHash`), replayed against the rebuilt corpus (`corpusDigest 451aa64b…`), catalog
(`catalogDigest d07776be…`) and the paid MAP answer, the decoder re-derives the recorded refusal
**byte-identically** — code `answer-theme-basis-mismatch`, subject `synthesis.themes[1].basis`,
reason `theme "gap-defect-layout" is grouped by label "gap-defect-layout" but member "gap-build-clean-dist-and-harness-metrics-path" does not carry it`.
The controlled contrast then flips ONLY that basis to `{"kind":"none","value":null}` and the WHOLE
reply decodes — the missing idiom was the sole blocker, and label cardinality (1 label vs 3) is the
only variable between the reply's two themes.

Byte-unchanged, sha256 before == after (measured before the implementation commit and again after the
scoped gate; identical):

```
504e79ec680c2ce99d977880a50953de1f05a512e2ce687cb65f5c10fad7be19  …-pilot/docs/evidence/domain-history-compact-pilot.md
7edddbbbc991fa9da29f2490787630bbfb3de350c92c47dccdd8843011c6fbfb  …-pilot/docs/evidence/domain-history-compact-pilot.json
5cb12c9d3124e1590afae4700a2cd31ec66998b924e4837c21cbe04af57b7ceb  …/rep-20261231T031432Z-6122a4/run.json
42835c1c58dcba27874d4b01f5be93b1fa7e259f691d527b8312cf3f64d0aede  …/analyzer-attempts/task_synthesis--e2-a1.json
3e8f08d8896bd0a72297960f621286db8f4e5208863dcea1758fdddf2dca287f  …/analyzer-attempts/task_units_u000-7ce1947e031a--e2-a1.json
11e6a8741becbb60e6daa7c89b8975e9f976930e208c2197dc8ce98edb146b11  …/plantuml-js-2026-12-31T03-14-32-616Z/snapshot.json
```

The pilot's `26 pass / 3 fail / 16 not-evaluated` reading and its independent review
(`independent-reviewer:agent-2f9c41-r1`) live in those two unchanged carriers. No cache was purged and
no paid byte was rewritten; the only fixture field re-recorded is `paidReplay.repairedPromptHash` (the
unit prompt's own bytes legitimately move with the version label), and the previous value is kept as
`paidReplay.repairedPromptHashV6`.

### AC5 — axes and layering

- `node --experimental-strip-types --test packages/quay/test/domain-history-layering.test.mjs` → 8/8
  pass, including L2 (base ← primitives ← derive ← surface ← task holds on the REAL tree) and L3 (no
  file-level cycle). The same module's exported scanner, run on the real tree, reads
  `{evaluated:true, violations:0, cycles:0}` — i.e. **cycles=0 violations=0**. The repair adds no
  import: `task-codec.ts` only gains branches, and the new fixture/test/checker code adds no
  cross-layer edge.
- L_G archguard: cycles=0 (`domain-history` scope `0c851681`, 16 packages, every package
  `cycleCount=0`, head `81bfa2d`) — the numeric reading for the ADR-007 dark axis.
- Identity: `COMPACT_PROMPT_VERSION` `v6 → v7`, `COMPACT_CODEC_VERSION` `compact/v2 → compact/v3`,
  catalog axis **unmoved**. Test 17 writes a shard under the v6 identity and reads it under v7 —
  `absent` — while the same read under v6 returns `ok` (so the miss is the identity, not an empty
  cache); and the campaign's recorded `v6` + `compact/v2` no longer equal the shipped axes, which is
  what makes the pilot's preflight comparison reject an older preflight.

### Touches note

`docs/evidence/domain-history-compact-pilot.md` is declared above but deliberately **not written**:
that path exists only on the unmerged `task/gap-domain-history-compact-answer-pilot` branch (its
247-line evidence carrier). Creating it on this branch would fork one document into two versions and
add/add-conflict when that branch merges. What this task owes the pilot — the concrete
`--relaunch-reason` text — is recorded in the **pilot's own body** instead (Plan 7), not in a second
copy of its evidence.
