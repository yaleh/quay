# The domain-history answer contract — the v5 short-reference protocol

Status: **shipped** (`quay-domain-history-task-prompt/v12`, `…-task-codec/compact/v4`,
`quay-domain-history-reference-catalog/v1`).
Criterion: `node scripts/analysis/domain-history-compact-answer.mjs --check`.
Witness: `bash scripts/test.sh plugin/test/domain-history-compact-answer.test.mjs`.
Task: `tasks/gap-domain-history-compact-answer-contract.md` (GOAL-932 / AC-1104);
the multi-label basis repair: `tasks/gap-domain-history-compact-theme-basis-idiom.md`;
the one bounded corrective retry (§6b): `tasks/gap-domain-history-corrective-retry-on-refusal.md`;
the synthesis ANSWER SHAPE repair (v7 → v8, §5c):
`tasks/gap-domain-history-synthesis-shape-teaches-unrefusable-spelling.md`;
the `units[]` citation projection (v8 → v9, §5d):
`tasks/gap-domain-history-synthesis-units-printed-in-v4-citation-form.md`
(witness: `bash scripts/test.sh plugin/test/domain-history-synthesis-units-print-tokens.test.mjs`).

This document is the READABLE half of the contract. The executable half is the codec; where the two
disagree, **the codec is the authority** — a document that drifts from it is a defect, not a spec.

---

## 1. The defect the contract answers

Under the v4 contract a citation is an object the model must **transcribe**:

```json
{"taskId": "gap-domain-history-shared-report-runtime",
 "section": "实现边界",
 "excerptHash": "87f68fb0cb134c3d65c567d2b7b1a8de8facf0e9d764edfc81bdc8d1c87dda76"}
```

Q8's real runs failed on exactly that transcription — never on the reading:

| failure | what the model actually got wrong |
|---|---|
| `Rhf` | a copied heading that did not match the frozen one |
| `development.evidence` one level high | the citation OBJECT placed at the wrong nesting depth |
| unbalanced JSON | the document itself |

The codec was right to refuse each one: a citation whose bytes nobody can re-derive is not a reading.
But a protocol that **requires** transcription will keep producing transcription errors. The v5
contract removes the requirement.

---

## 2. What the model is asked for

```json
{
  "schema": "quay-domain-history-task-unit-answer/compact/v1",
  "shardId": "task:units:u000-…",
  "unitId": "u000-…",
  "corpusDigest": "<echo the header verbatim>",
  "catalogDigest": "<echo the header verbatim>",
  "tasks": [
    {
      "taskRef": "t7f3a12-01",
      "themeKeys": ["thm-core"],
      "claimedStatus": "done",
      "development": {
        "expectation": "…", "interpretation": "…", "currentBoundary": "…",
        "evidence": ["s7f3a12-03"]
      },
      "openItems": []
    }
  ],
  "relations": []
}
```

The model **selects**; it never writes a heading, a task id or a hash in order to cite one. The frozen
heading is still **printed** in the prompt — as source data to read, not as a string to reproduce.

---

## 3. The frozen reference catalog

`reference-catalog.ts` binds ONE deterministic table per `(corpus, shard, inputHash)`:

| token | names |
|---|---|
| `t<tag>-<nn>` | one task of the shard |
| `s<tag>-<nn>` | one **frozen section** of one task, with its exact span and excerpt hash |
| `f<tag>-<nn>` | one frozen mechanical fact |

* The **tag** is the first six hex characters of the **binding digest** — a sha256 over exactly the
  objects this catalog froze (kind, task, heading, hash, span), in sorted task-id order and corpus
  section order. A different run, a different shard or a different corpus is a different tag.
* `catalogDigest` is a sha256 over the bound entries **including** their tokens. A reply echoes it.
* The catalog is **exclusive**: a token absent from it is not a reading, and no prefix search, case
  folding or trimming is applied to "find" one.

### A token names one OCCURRENCE, never a heading

A frozen body can carry the **same heading more than once** — the real corpus's
`gap-domain-history-real-project-evaluation` has two `## Needs-Human` sections. The catalog prints
**one token per occurrence**, each bound to its own span and excerpt hash, and a token is re-derived
against **the occurrence it was bound to** (task + heading + start/end + excerpt hash). ⛔ The rule is
not "some section with that heading exists", and it is not "the first section with that heading":

* `find(section => section.heading === token.heading)` answers every token of a repeated heading with
  the **first** occurrence, so the 2nd..Nth occurrence could never re-derive and were reported as
  `answer-ref-reassigned` — a false claim that the mapping changed after the prompt was printed (Q8
  round 7, token `s688440-29`).
* Under the **legacy v4** shape a citation carries `(taskId, section, excerptHash)` and no position,
  so the occurrence is decided by **the hash the reply carries**, across *all* sections sharing that
  heading. A genuine mismatch is still `answer-excerpt-mismatch`, a heading the corpus lacks is still
  `answer-missing-ref`, and a citation with no hash is still `answer-unresolved-ref`.
* The only case a v4-shaped citation cannot discriminate is two occurrences of one heading with
  **byte-identical excerpts** (equal excerpt hashes by construction). The frozen corpus order then
  decides, deterministically, and the quoted bytes are the same either way.
* Printing (catalog, prompt, digests) does not move: the identity was already carried by the entries'
  spans and hashes, so a resolver repair leaves `catalogDigest` and the prompt bytes unchanged and the
  already-accepted shards stay cache hits.

---

## 4. The four reference refusals, and the other two

Resolution is **four-valued**, because four different defects have four different repairs. Collapsing
them into one "bad reference" would hide three ( epistemological rule 3/3b ).

| code | when | what it means |
|---|---|---|
| `answer-foreign-ref` | the token's tag is not this catalog's | the reply answers **another shard, run or workspace** |
| `answer-unknown-ref` | tag matches, ordinal was never bound | the id was **invented** (or mistyped) |
| `answer-ref-kind-mismatch` | the token resolves, but its KIND is not one this slot accepts | a **known** token in the wrong slot (`t…` as evidence, `f…` as an endpoint) — ⛔ never 「unknown」 |
| `answer-ref-reassigned` | the token resolves, but its object no longer re-derives from the corpus | the **mapping was modified** after the prompt was printed |
| `answer-catalog-drift` | the echoed `catalogDigest` is not this catalog's | the reply answers an **incompatible catalog** |

Plus three that are not about a token:

| code | when |
|---|---|
| `answer-contract-mismatch` | the reply declares the **other** answer contract (a v4 reply in a v5 slot, or the reverse) |
| `answer-catalog-absent` | the decode was handed **no** catalog at all — it says so instead of resolving nothing and passing |
| `answer-unit-evidence-unprintable` | (a BUILD-side reading, ⛔ not a reply's) a unit answer cites an object the GLOBAL prompt's catalog binds **no token** for, so the prompt cannot print that citation in the one legal spelling — see §5d |

**Why a kind mismatch is not 「unknown」.** The paid pilot's reply cited `f497486-19` — a token the
prompt had printed and the catalog had bound — and the decoder answered `answer-unknown-ref`, 「an
evidence token (`s…`) is required here」. That sentence says the runtime does not know the id, which was
false: it had handed the model that id one message earlier. A known-wrong-kind token and an unbound id
are two defects with two repairs (re-slot the citation vs. re-check the catalog/prompt), so they carry
two codes.

---

## 4b. Fact citations (the second admissible evidence kind)

The catalog freezes facts as well as sections (`f<tag>-<nn>`), the prompt prints them beside their
material, and an `evidence` array therefore accepts **both** kinds. A fact reference is an object:

```json
{"source": "commit", "factId": "7956176abb3aa85ef7b19c8e2ee00af1f927395f",
 "rawHash": "…"}
```

* **Which kind goes where**: `t…` only in a task slot (`taskRef`, a relation endpoint, a theme
  member, an edge endpoint); `s…` and `f…` in any `evidence` array. This is stated in the prompt's own
  rules, so the answer shape and the decoding rule cannot disagree.
* **Identity is `(source, factId)`**, plus the workspace scope: two families may use one id space, and
  a fact from another workspace is `answer-cross-scope-ref`.
* **The bytes are re-derived, never trusted**: `rawHash` must equal the frozen fact's own hash *and*
  `sha256(frozen raw)`, and `report evidence <evidenceId>` returns the frozen bytes through the public
  surface (`locator.source ≠ "task"` resolves out of the fact bundle).
* **One builder for one fact**: `fact-evidence.ts#evidenceRefOfFact` is the SAME function the
  mechanical fact items use, so a model-cited fact and a mechanically projected fact are one citation
  (`ev:<source>:<factId>`), not two addresses for one object.
* **Association is declared, not implied**: a fact supports a statement about a task only if its OWN
  frozen record names that task (`taskIds` — a task row's `goal_ac`, a commit's message link, an
  event's association). A fact printed for another task is `answer-fact-unbound-task`; being printed
  in the catalog is not an association.
* **A relation's two sides are two CITATIONS**: the floor is distinct citations, and a citation covers
  an endpoint through its declared association. One fact that names both endpoints is still ONE
  citation — it cannot satisfy a two-sided relation on its own.

| code | when | what it means |
|---|---|---|
| `answer-unknown-fact` | the corpus holds no such `(source, factId)` — or holds no facts at all | the citation names a fact this frozen corpus never collected |
| `answer-fact-hash-mismatch` | `rawHash` is absent, or the frozen bytes no longer hash to it | the cited bytes are not the frozen bytes |
| `answer-fact-unbound-task` | the fact's declared association does not name the statement's task | a fact about another task |

---

## 4c. A token written in PROSE is a reference too

Status: shipped (`compact-answer.ts#proseReferenceRefusal`; task
`gap-domain-history-prose-token-resolution`). Witness:
`plugin/test/domain-history-prose-token-resolution.test.mjs`.

Tokens were resolved in the **structured** slots only — `evidence[]`, `from`/`to`, `taskRef`,
`members[].taskRef`, `basis.value` — each with its own named refusal. Prose is by construction the
part of an answer no validator reads, so a reply could invent a token-shaped referent, say anything
it liked about it, and publish it.

Measured on the independent review of `rep-20270101T061738Z-852dd9` (quay-cohort, v11): 27 of 32
sampled items supported, 5 adverse, one of them a relation note reading 「task **tbbd11d-02** consumes
… that **tbbd11d-01** establishes」 where `tbbd11d` occurs **zero** times in the frozen
`snapshot.json` and `plan.json`. Every validator passed it.

| code | when | what it means |
|---|---|---|
| `answer-prose-ref-unresolved` | a PROSE field carries a token-shaped substring (`/[tsf][0-9a-f]{6}-\d+/`) that this shard's catalog does not bind | the reply **fabricated a referent in a sentence** — the one place references were not being resolved |

* **Which fields are prose** is ONE enumeration (`PROSE_SLOTS`), per answer shape: the unit pass
  `development.expectation` / `.interpretation` / `.currentBoundary`, `openItems[].question` /
  `.reason`, `relations[].note`; the global pass `themes[].title` / `.summary`, `relations[].note`.
  ⛔ Not a walk over arbitrary JSON, and ⛔ not the structured citation slots — those already resolve,
  and re-scanning them would make one defect report two codes.
* **A token the catalog BINDS is legal in prose.** A note may refer back to a ref the reply already
  cites; refusing that would reject correct answers. Only the unbound token is the defect.
* **⛔ Non-token-shaped text is never refused** — no reading of a sentence, no language judgement.
  `s7f3a1-03` (five hex chars), a date, a raw hash all pass.
* **Repairable** (`reference` note kind): the correction is to cite the object by the token this
  prompt printed, or to say it in words. ⛔ It may not be blind-re-asked — the repair carries the
  verdict back, which is the whole point of §6b.

---

## 5. Why this is not a relaxation

The truth conditions are unchanged, and the guarantee is **structural**, not a promise:

```
translate (compact reply + catalog)  →  a LEGACY-SHAPED payload
judge     (legacy payload, corpus)   →  the SHIPPING decodeUnitAnswer / decodeSynthesisAnswer
```

The compact front-end (`compact-answer.ts`) **only resolves tokens**. Every judgement stays in the one
decoder that already owns it: invented theme labels (`answer-unlabelled-member`), a fabricated coverage
reading (`answer-fabricated-coverage`), a dropped unit relation (`answer-omitted-relation`), a
cross-unit relation cited from one side only (`answer-multi-evidence-missing`), a dependency-edge basis
the corpus does not carry (`answer-theme-basis-mismatch`), a label basis that is not a label at all
(`answer-basis-not-a-label`) or that covers only part of the cluster (`answer-basis-partial-label` —
see §5b), a wrong-shaped answer (`answer-shape-invalid`), a truncated one (`answer-truncated`).

A second decoder beside the first would be a second place for those rules to live, and the two would
drift. A translator cannot drift: it has no opinions.

**Consequence, stated as the acceptance criterion it satisfies**: a legitimate v4 answer and a
legitimate v5 answer over the same readings publish documents whose **complete typed DOMAIN semantics**
compare equal — many-label membership, cross-unit relation direction/note/per-side evidence,
developments, open items, coverage and the mechanical comparison. `compareDomainSemantics` compares
that projection, **never** a report hash: two reports can share every reading and differ only in when
they were produced.

---

## 5b. The theme basis: one label, one edge, or none

A theme states *why* its members are together in `basis`. The contract prints exactly three kinds, and
a `label` basis has exactly **one** legal value shape: the single frozen label that **every member
carries**.

* `{"kind":"label","value":"<one frozen label>"}` — accepted only when each member's frozen label set
  contains it. ⛔ Not the theme key, ⛔ not several labels joined into one name.
* `{"kind":"dependency-edge","value":"t…->t…"}` — one frozen edge in a declared spelling.
* `{"kind":"none","value":null}` — **the multi-label idiom.** A theme grouped by several labels (no
  single label carried by every member) says `none`, and its own `labels` array — already verified
  label-by-label against the members — carries the grouping. `none` therefore means 「not grouped by
  one label or one edge」, ⛔ not 「grouped by nothing」.

A `label` basis produces three DIFFERENT readings, because they need three different repairs:

| reading | when | repair the code names |
|---|---|---|
| `answer-basis-not-a-label` | the value is not one readable label token (an array, a number, an empty string) | write ONE label, or `{"kind":"none","value":null}` |
| `answer-basis-partial-label` | the label is real and SOME members carry it | name a label EVERY member carries, or say `none` |
| `answer-theme-basis-mismatch` | NO member carries it (an invented token, e.g. the hyphen-join of the theme's own `labels`) | the label is not in this cluster at all |

**Why this section exists** (task `gap-domain-history-compact-theme-basis-idiom`): the paid pilot's
second campaign grouped one theme by `["gap","defect","layout"]` and wrote `gap-defect-layout` as its
basis — the hyphen-join of its own `labels` array — because the contract printed no legal spelling for
a multi-label cluster. The refusal was CORRECT; the absence of a legal spelling was the defect. The
control sat in the same reply: `themes[0]` was grouped by one label, wrote one label, and was accepted.
Replayed offline against the repaired decoder, the unchanged paid bytes still re-derive
`answer-theme-basis-mismatch` at `synthesis.themes[1].basis`, and flipping **only** that basis to
`{"kind":"none","value":null}` makes the whole reply decode — so the missing idiom was the sole blocker.

---

## 5c. The ANSWER SHAPE must not teach a spelling the codec refuses

The same defect as §5b, one layer down: not a missing idiom, but an **example that contradicts the
validator**. The GLOBAL pass's `ANSWER SHAPE` block used to print two placeholders a model copies
faithfully, both of which the codec then refuses:

| placeholder (v7) | what the codec actually requires | refusal |
|---|---|---|
| `relations[].note: "<what this relation means in your reading>"` | the `note` carried from the unit answer, **byte for byte** | `answer-relation-drift` |
| `members[].labels: "<that member's ORIGINAL labels for this theme>"` | a **SUBSET** of that task's frozen `labels`, at least one | `answer-unlabelled-member` |

v8 rewrites both placeholders and states the two rules explicitly. **No judgement moved**: the same
codec, the same refusals, the same truth condition — a reply that still re-words a carried relation,
or still assigns a label the frozen row does not carry, is refused exactly as before. What changed is
that obeying the example and obeying the prose are now the same act.

Two measured witnesses, both refused by the OLD prompt:

- `rep-20261231T102225Z-52c050` (Q8 round 9): the synthesis re-worded unit `u002`'s relation note and
  re-cited it with gate facts instead of the unit's sections → `answer-relation-drift`.
- the retained `wesep-js` evaluation: a theme member claimed `gap:goal-ac-evidence-carrier` while its
  frozen row carries `["gap"]` → `answer-unlabelled-member`.

The version moved to `…/v8` because the prompt BYTES moved; a shard cached under v7 is not a reading
of v8 (硬规则 3b), so it must not be served as one.

---

## 5d. The `units[]` block must not teach a spelling the codec refuses

The same family as §5c, with a DIFFERENT carrier: not the `ANSWER SHAPE` block, but the **material**
the global pass is asked to reduce. The GLOBAL prompt prints each unit's **decoded** answer so the
reduce can carry the unit's relations unchanged — and a decoded answer's evidence is a **v4 object**:

```json
{"evidenceId": "ev:…",
 "locator": {"source": "task", "ref": "<taskId>", "selector": "<heading>"},
 "spans": [{"excerptHash": "…"}], "observedAt": {…}}
```

while the SAME prompt's rules demand that a citation be one of the `s…`/`f…` tokens it printed, and
its synthesis rule demands that every unit relation be carried unchanged **including its evidence**.
So 「carry it unchanged」 was **unsatisfiable as printed**: re-reading the answer breaks the rule,
copying it earns a refusal.

Measured: Q8 round 10 (`.quay/reports/runs/rep-20261231T135329Z-4e0ce0`, prompt `v8`) —

| attempt | verdict | why |
|---|---|---|
| 1 | `answer-relation-drift` | the reduce re-worded a unit relation's `note` |
| 2 (with the repair note) | `answer-unknown-ref` on `synthesis.relations[5].evidence[0]` = `gap-domain-history-shared-report-runtime#4801-f42d03385cd3` | the model **copied** a `taskId#hash` out of the `units[]` block |

Both ids and hashes were REAL — they exist in the frozen corpus. The prompt taught a spelling the
codec forbids, which is the §5c defect one layer down.

v9 projects the block instead of copying it: every evidence reference in `units[].answer` is resolved
and printed as the token **this** prompt's catalog binds for that (task, heading) or fact — the same
projection `taskRefs` already performs, over the same catalog (⛔ no second mapping table, no second
catalog). 「Carry it unchanged」 becomes both satisfiable and the only correct action.

* **No judgement moved.** The decoder is untouched: it still accepts only tokens and still refuses a
  `taskId#hash` (§4).
* **The binding did not move.** The prompt's `corpusDigest` is still derived from the **decoded**
  answers, because the reply is judged against those and a token's meaning is the frozen object it
  names. A digest over the printed spelling would bind a reply to a FORMAT.
* **A citation with no token is a NAMED refusal**, not a fallback: if a unit answer cites an object
  this prompt's catalog binds no token for (the ordinary case is a fact the family's print limit kept
  off the page), the build refuses `answer-unit-evidence-unprintable` and prints **no** prompt. ⛔ A
  silent fallback to the v4 form would re-introduce exactly the spelling this section removes.

The version moved to `…/v9` for this change (and to `…/v10` for §5e, `…/v11` for §5f), each time
because the prompt BYTES moved; a shard cached under v8 is not a reading of v9, one cached under v9 is
not a reading of v10, and one cached under v10 is not a reading of v11 (硬规则 3b), so it may not be
served as one.

---

## 5e. A bounded view may not be reported as a complete corpus

Three PUBLISHED reports passed every validator — resolving citations, exact bytes, intact provenance
— and an independent semantic review still found **13 adverse items** across them. The common cause
is one: the model was shown a **bounded** view and was free to conclude as if it had seen everything.

| bounded view | what a reply then claimed | what the corpus actually carries |
|---|---|---|
| `TASK_SECTION_EXCERPT_CHARS = 600` (a section's prefix) | 「the record never states the AC4 exit code」 | the section is a complete 1854 chars and states it — the refuting clause in another report begins at char 637 of 788, i.e. 37 past the wall |
| `FACT_PRINT_LIMIT = 24` per family, with `recordCount` printed beside it | 「five attempts, three of them non-landed」 | the family holds five attempts, **four** of them non-landed or failed |
| facts selected **by task association** | 「no release event or package version exists」 | seven versioned release commits (`release: v0.3.1` … `v0.5.3`), unlinked, hence visible in no window |

v10 adds two rules to `COMPACT_RULES` (printed by BOTH passes):

- a section marked `excerptTruncated: true` is a PREFIX — ⛔ never conclude that the record does not
  say something from it; not-visible is not the same as not-there (硬规则 6);
- where a family's printed rows are fewer than its `recordCount`, any count a reply states comes from
  `recordCount`, ⛔ never from counting the rows that were printed.

**No judgement moved**: `FACT_PRINT_LIMIT`, `TASK_SECTION_EXCERPT_CHARS` and every validator are
untouched. The rules constrain the LEGITIMACY of a claim, not the check that judges it.

**The residual this does *not* fix, stated rather than hidden:** a fact whose frozen record names no
task is invisible to the unit pass (selection is by task association) and generally falls outside the
synthesis pass's 24-per-family window. The rules turn「the record contains no such thing」into honest
silence, ⛔ they do not make those records appear in the report. A report's silence about a corpus
subject is a stated limitation of the reading, not a claim that the subject is absent.

---

## 5f. A projection may not make a stated fact look absent (v11)

The same review that produced §5e also found two errors that are **mechanically checkable**, and
both had a cause in this contract rather than in the model's judgement.

**a. The printed ATTEMPT line carried the state but not the reason.** The frozen attempt row states
`processFinalState` / `fanInOutcome`; the frozen row does **not** state why (its `processReason` /
`fanInReason` live on the fact, not on the excerpt the prompt quotes). The projection printed only
the state, so a reviewer read the block and reported 「the frozen attempt rows carry no failure
reason」 — about rows whose `process.failureReason` and `fanIn.reason` the corpus really holds. That
is an absence of the **projection** read as an absence of the **fact** (硬规则 3/3b).
v11 prints, on ONE line and only when the record states them, `processReason=` / `fanInReason=`,
plus the sibling scalars the same excerpt drops (`exit=`, `signal=`, `timedOut=true`, `fanInStep=`,
`landed=`). ⛔ A field the record does not state is printed **nowhere at all** — never as `reason=""`,
`reason=null` or `reason=unknown`, each of which would let a reply quote back a value nobody read.
⛔ The fan-in LOG PATHS are deliberately not printed: a path is a locator whose bytes the prompt never
carried. ⛔ No validator moved and `corpusDigest` is unchanged (it folds `(factId, rawHash)`).

**b. A `depends_on` edge's DIRECTION was never checked** — a codec change, not a prompt change.
`dependsOn` is the one relation the frozen corpus states directionally, and a reply may write
`from → to` while the corpus says `to.dependsOn ∋ from`. Measured on the same report: 9 `depends_on`
relations, **3 inverted** against the frozen field (e.g. `evaluation → release` while
`gap-domain-history-release-standalone-verification.dependsOn` is
`['gap-domain-history-real-project-evaluation']`). All 9 passed, because nothing read the direction.
The new refusal `answer-relation-direction-contradicts-frozen` is raised **only** when the `from`
row does not declare `to` **and** the `to` row declares `from` — i.e. only an INVERTED declared edge.
⛔ A `depends_on` that agrees with the frozen field stays legal, a relation whose kind is not
`depends_on` is not judged by this rule (the corpus states no direction for those), and a
non-task endpoint (a theme) is outside it (there is no frozen row to contradict).

---

## 5g. A citation must DECLARE that it saw only a prefix (v12)

§5e stated the rule: a section printed with `excerptTruncated: true` is a **prefix**, so a reply may not
report 「the record never states X」 on the strength of it. That rule is prose, and prose measurably did
not hold — three published reports cite a section and assert something only its prefix supports, with
every validator green:

| report | claim | where the support actually is |
|---|---|---|
| plantuml `open:gap-compound-layout-proportion#0` | 「no AC/DoD line covers the flat degradation」 | the refuting clause begins at char **637 of 788** |
| plantuml `open:gap-placement-strategy-encapsulation#0` | 「render comparison output not reproduced」 | in the very section cited, from char **1087 of 1535** |
| wesep `dev:wesep-web-runtime` | 「the span is cut at 1855 chars … the record never states the AC4 exit code」 | a **complete** 1854-char section that states it |

So the boundary is now a **field the decoder checks**, and the window is ⛔ **not** widened
(`TASK_SECTION_EXCERPT_CHARS` stays 600 — moving the wall does not fix 「asserting beyond your view」):

* **The declaration.** A citation of a section whose frozen excerpt is longer than the window carries
  `readPrefix: true` on that evidence reference — in the compact contract, the entry is the object
  `{"ref": "s…", "readPrefix": true}` instead of a bare token; in the v4 contract, the reference is
  `{taskId, section, excerptHash, readPrefix: true}`.
* **Two refusals, one boundary.** `answer-truncated-citation-undeclared` when the declaration is
  missing (it names the field path, the task, the heading, the window and the section's own length);
  `answer-prefix-declaration-unfounded` when a declaration is made for a section that FITS the window
  — accepting that silently would print a boundary the material does not have and would make the field
  unfalsifiable (硬规则 4). A section at or under the window needs no declaration and is untouched.
* **The report prints it.** `readPrefix` is recorded from the FROZEN section (⛔ never from the reply's
  word), and `quay report query` prints, beside the claim that carries the citation,
  `（仅前 600 / 1854 字符）` — so a reader sees the evidence boundary without re-deriving it.
* **Historical replays.** The retained paid replies were produced before this field existed. They are
  decoded through an explicit `citationMode: "historical"` seam (`task-codec.ts`), which reproduces the
  answer their own codec produced and is ⛔ never reachable from the run path: a reply cannot declare
  itself old. The version axes moved for the live path — prompt `v11 → v12`, codec
  `compact/v3 → compact/v4`.

---

## 6. Version axes

| axis | v4 | v5 (fact-citation repair → multi-label basis repair → synthesis-shape repair → units[] projection) |
|---|---|---|
| prompt | `quay-domain-history-task-prompt/v4` | `quay-domain-history-task-prompt/v12` |
| codec | `quay-domain-history-task-codec/v2` | `quay-domain-history-task-codec/compact/v4` |
| unit answer schema | `…task-unit-answer/v1` | `…task-unit-answer/compact/v1` |
| synthesis schema | `…task-synthesis/v1` | `…task-synthesis/compact/v1` |
| catalog | — | `quay-domain-history-reference-catalog/v1` |

* `corpusDigest` is **identical** under both contracts for one corpus: the corpus binding is not a
  property of the answer format, and keeping it stable is what lets two replies be compared as
  readings of one corpus.
* Every axis that changes is a **cache axis**. The prompt bytes differ, so `sha256(prompt)` differs,
  so a v4 shard can never be served to a v5 request. Each front-end refuses the other's reply by name.
* The fact-citation repair moved the **prompt** axis (`v5 → v6`, the rules now say which kind belongs
  in which slot) and the **codec** axis (`compact/v1 → compact/v2`, the decoder reads `f…` citations and
  separates a known-wrong-kind token from an unbound id). The **catalog** axis did not move: the
  catalog already bound fact entries, and a token still means the same object — so a reply recorded
  against the same corpus still echoes the same `catalogDigest` and can be REPLAYED (labelled a
  replay, ⛔ never a new pilot pass).
* The multi-label basis repair moved **both** axes again: the **prompt** (`v6 → v7`, the rules now
  print which basis spelling is legal for a cluster no single label covers) and the **codec**
  (`compact/v2 → compact/v3`, a `label` basis is read as three outcomes instead of one — see §5b). The
  **catalog** axis did not move, so the paid reply's `catalogDigest` still matches; what changed is
  that a v6/compact-v2 shard is not a hit for a v7/compact-v3 request (the identity is part of the
  shard cache key AND of every attempt's producer record, so an older preflight is rejected by the
  pilot's own identity comparison rather than being silently accepted).
* The synthesis-shape repair (`v7 → v8`, §5c) and the `units[]` projection (`v8 → v9`, §5d) each moved
  the **prompt** axis ALONE. Both changed what the GLOBAL pass prints, and neither touched the codec or
  the catalog: the material, the tokens and every truth condition were the same before and after, so a
  stored reply still echoes the same `catalogDigest` — what cannot be reused is a **shard** produced
  against the older prompt bytes.
* **Historical artifacts are untouched.** Old reports and raw replies stay readable and replay under
  the contract they declared; cache invalidation deletes history. That is why `answerProtocol`
  defaults to `"legacy"` — every stored artifact in this workspace declared it — and why new
  generation must select `"compact"` explicitly.

---

## 6b. The one bounded corrective retry

Status: shipped (`packages/quay/src/semantic/domain-history/refusal-repair.ts`; task
`gap-domain-history-corrective-retry-on-refusal`). Criterion: the `CORRECTIVE-RETRY` arms of
`scripts/analysis/domain-history-compact-answer.mjs --check` and
`scripts/analysis/domain-history-runtime.mjs --check`; witness
`plugin/test/domain-history-corrective-retry.test.mjs`.

The shard loop's retry used to re-send the **same bytes**, so a refused reply could only be refused
again. In the retained Q8 run `rep-20261231T064640Z-d6633e` the failing shard `u012` was asked twice
and the two replies were byte-identical — attempt 2 could not differ by construction.

A refused reply is now classified into **one of two families** by **one table**
(`REFUSAL_REPAIR_TABLE`):

| family | codes | why |
|---|---|---|
| REPAIRABLE | `answer-unknown-ref`, `answer-foreign-ref`, `answer-ref-kind-mismatch`, `answer-fact-unbound-task`, `answer-prose-ref-unresolved`, `answer-malformed-json`, `answer-not-an-object` | a token the reply named does not address an object of the catalog its prompt printed (including an id-shaped string written INSIDE prose — §4c), or the bytes were not one well-formed answer object. Both are answered by **re-reading the material the reply was already given**. |
| NOT REPAIRABLE | every semantic/factual claim — `answer-missing-ref`, `answer-unlabelled-member`, `answer-theme-basis-mismatch`, `answer-basis-partial-label`, `answer-basis-not-a-label`, `answer-relation-drift`, `answer-omitted-relation`, `answer-multi-evidence-missing`, `answer-fabricated-coverage`, `answer-excerpt-mismatch`, `answer-fact-hash-mismatch`, `answer-ref-reassigned`, `answer-cross-scope-ref`, `answer-catalog-drift`, `answer-contract-mismatch`, `answer-truncated`, `answer-absent` — plus every terminal/transport code | a factual disagreement must never be re-rolled until it passes. A repaired acceptance would be a **relaxed truth condition**. |

**Any code not in the table is NOT repairable** (fail-closed): an unclassified or newly added refusal
cannot silently acquire a repair attempt.

The repair is:
* **inside the declared budget.** Total attempts stay `retries + 1`; the repair spends an attempt the
  run already declared. `retries: 0` ⇒ no repair, exactly as before. ⛔ Never an extra invocation,
  never a widened budget.
* **at most ONE per shard,** and only on a real model transport. A replay/recording never synthesizes
  a repair (its recorded bytes would decode identically).
* **a note appended to the shard's own bytes** — the material stays byte-identical:

  ```
  REPAIR NOTE — the previous reply to this shard was refused
  REFUSAL: <code> at <subject>: <the validator's own reason, capped at 400 chars>
  This refusal is about a REFERENCE or about the FORM of the answer object — ⛔ not about what the
  corpus says. …
  Only the tokens printed by THIS prompt may be cited. The complete ranges it printed are:
    task tokens (t…): t<tag>-01 .. t<tag>-NN (N tokens)
    section tokens (s…): s<tag>-01 .. s<tag>-NN (N tokens)
    fact tokens (f…): (none printed — no token of this kind exists in this prompt)
  …
  ```

  It carries **no frozen content** beyond the token ranges the shard's own prompt already printed, no
  expected answer and no hint at which token a grader wants. The same `(refusal, catalog)` always
  yields the same note bytes.
* **visible and replayable.** The repaired attempt's ledger record (`run.modelCalls[].repair`) and the
  shard cache entry (`repair`) carry the lineage: the refusal, the note's hash and length, the
  repaired prompt's hash, the shard's own first-ask prompt hash, and the refused attempt's ordinal. The
  repaired acceptance is stored **under the shard's own key** (the first-ask prompt hash), so it stays
  a cache hit — and a hit is only served when the lineage **rebuilds** to the same bytes. A lineage
  that no longer rebuilds (the catalog/codec moved, the refusal is no longer repairable, the adapter
  lost the capability) is the named refusal `repair-lineage-unrebuildable`, ⛔ never a silent hit.
* **not a capability of every adapter.** The content comes from the adapter
  (`AnalyzerAdapter.repairRequest`); the legacy v4 contract prints no catalog, so it carries none and
  keeps today's behaviour byte for byte.

---

## 7. What is NOT in this contract

* No model call, no network, no profile/model/provider change. The contract is offline-checkable;
  **model compliance is a separate, paid pilot**, and no fixture or offline launcher may be recorded
  as model-compliance evidence ( epistemological rule 4, corollary 3 ).
* One bounded **corrective retry per shard** for reference/format refusals — and nothing more (§6b):
  it spends the run's already-declared `retries`, carries the validator's own verdict back into the
  next ask, never touches a factual refusal, and never re-rolls a semantic claim into acceptance.
* No relaxation: a malformed, truncated, list-wrapped or multi-document reply keeps its own named
  refusal and its original raw bytes; a factual refusal is re-asked unchanged (or not at all).
* No new generator, no second layer, no directory or type cycle: the catalog and the translator are
  leaves beside the existing codec, and the report runtime is unchanged.
