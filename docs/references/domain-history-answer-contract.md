# The domain-history answer contract — the v5 short-reference protocol

Status: **shipped** (`quay-domain-history-task-prompt/v5`, `…-task-codec/compact/v1`,
`quay-domain-history-reference-catalog/v1`).
Criterion: `node scripts/analysis/domain-history-compact-answer.mjs --check`.
Witness: `bash scripts/test.sh plugin/test/domain-history-compact-answer.test.mjs`.
Task: `tasks/gap-domain-history-compact-answer-contract.md` (GOAL-932 / AC-1104).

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

---

## 4. The four reference refusals, and the other two

Resolution is **four-valued**, because four different defects have four different repairs. Collapsing
them into one "bad reference" would hide three ( epistemological rule 3/3b ).

| code | when | what it means |
|---|---|---|
| `answer-foreign-ref` | the token's tag is not this catalog's | the reply answers **another shard, run or workspace** |
| `answer-unknown-ref` | tag matches, ordinal was never bound | the id was **invented** (or mistyped) |
| `answer-ref-reassigned` | the token resolves, but its object no longer re-derives from the corpus | the **mapping was modified** after the prompt was printed |
| `answer-catalog-drift` | the echoed `catalogDigest` is not this catalog's | the reply answers an **incompatible catalog** |

Plus two that are not about a token:

| code | when |
|---|---|
| `answer-contract-mismatch` | the reply declares the **other** answer contract (a v4 reply in a v5 slot, or the reverse) |
| `answer-catalog-absent` | the decode was handed **no** catalog at all — it says so instead of resolving nothing and passing |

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
the corpus does not carry (`answer-theme-basis-mismatch`), a wrong-shaped answer
(`answer-shape-invalid`), a truncated one (`answer-truncated`).

A second decoder beside the first would be a second place for those rules to live, and the two would
drift. A translator cannot drift: it has no opinions.

**Consequence, stated as the acceptance criterion it satisfies**: a legitimate v4 answer and a
legitimate v5 answer over the same readings publish documents whose **complete typed DOMAIN semantics**
compare equal — many-label membership, cross-unit relation direction/note/per-side evidence,
developments, open items, coverage and the mechanical comparison. `compareDomainSemantics` compares
that projection, **never** a report hash: two reports can share every reading and differ only in when
they were produced.

---

## 6. Version axes

| axis | v4 | v5 |
|---|---|---|
| prompt | `quay-domain-history-task-prompt/v4` | `quay-domain-history-task-prompt/v5` |
| codec | `quay-domain-history-task-codec/v2` | `quay-domain-history-task-codec/compact/v1` |
| unit answer schema | `…task-unit-answer/v1` | `…task-unit-answer/compact/v1` |
| synthesis schema | `…task-synthesis/v1` | `…task-synthesis/compact/v1` |
| catalog | — | `quay-domain-history-reference-catalog/v1` |

* `corpusDigest` is **identical** under both contracts for one corpus: the corpus binding is not a
  property of the answer format, and keeping it stable is what lets two replies be compared as
  readings of one corpus.
* Every axis that changes is a **cache axis**. The prompt bytes differ, so `sha256(prompt)` differs,
  so a v4 shard can never be served to a v5 request. Each front-end refuses the other's reply by name.
* **Historical artifacts are untouched.** Old reports and raw replies stay readable and replay under
  the contract they declared; cache invalidation deletes history. That is why `answerProtocol`
  defaults to `"legacy"` — every stored artifact in this workspace declared it — and why new
  generation must select `"compact"` explicitly.

---

## 7. What is NOT in this contract

* No model call, no network, no profile/model/provider change. The contract is offline-checkable;
  **model compliance is a separate, paid pilot**, and no fixture or offline launcher may be recorded
  as model-compliance evidence ( epistemological rule 4, corollary 3 ).
* No repair: a malformed, truncated, list-wrapped or multi-document reply keeps its own named refusal
  and its original raw bytes.
* No new generator, no second layer, no directory or type cycle: the catalog and the translator are
  leaves beside the existing codec, and the report runtime is unchanged.
