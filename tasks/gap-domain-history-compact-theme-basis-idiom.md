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

- [ ] `bash scripts/test.sh plugin/test/domain-history-compact-answer.test.mjs` exits 0 with a NEW multi-label witness: a theme whose members share the label set `["gap","defect","layout"]` decodes under the sanctioned idiom, while the retained spelling `{"kind":"label","value":"gap-defect-layout"}` is refused by name. The test prints the accepted payload digest and the refusal code for the adverse arm; the two arms differ only in `basis`.
- [ ] The prompt itself states the multi-label rule: the rebuilt synthesis prompt for a multi-label cluster contains the instruction, and a source-reading assertion pins it (a rule that lives only in `task-codec.ts` is the defect being repaired). Quoted line(s) and the prompt hash are in the evidence.
- [ ] `node scripts/analysis/domain-history-compact-answer.mjs --check` exits 0 and each new arm can be made to fail: compound spelling, label-not-carried, label-carried-by-some-members-only, and an unreadable basis value each turn their own arm nonpass (named, not generic).
- [ ] The retained paid reply `rep-20261231T031432Z-6122a4` still re-derives its recorded `answer-theme-basis-mismatch` from its unchanged `rawHash`; the pilot's historical evidence, its `26 pass / 3 fail / 16 not-evaluated` reading and its independent review are byte-unchanged (sha256 before/after quoted).
- [ ] `packages/quay/test/domain-history-layering.test.mjs` still reports `cycles=0 violations=0` and no new cross-layer edge is introduced; `COMPACT_PROMPT_VERSION` moved to the new identity while an older `v6` reply remains unservable as this contract's answer.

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
