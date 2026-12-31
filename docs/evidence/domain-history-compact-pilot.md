# The compact answer contract's bounded real-model pilot — RESULT: **FAILED / unfinished**

Status: **pilot failed on its first declared workspace; the campaign was stopped by its own rule.**
Criterion: `node scripts/analysis/domain-history-compact-pilot.mjs --check` → **exit 1**
(`26 pass / 3 fail / 16 not-evaluated`).
Producer: `node scripts/analysis/domain-history-compact-pilot-produce.mjs --launch`.
Witness: `bash scripts/test.sh plugin/test/domain-history-compact-pilot-checker.test.mjs` (14/14).
Task: `tasks/gap-domain-history-compact-answer-pilot.md` (GOAL-932 / AC-1108).
Machine-readable half: `docs/evidence/domain-history-compact-pilot.json`.

> ⛔ **This is a SMALL diagnostic pilot. It is not the full Q8 corpus, not Q9 release acceptance,
> and it does not admit the full Q8 stage** — the pilot did not pass.

---

## 1. What was run

| workspace | failure shape (the unit's own) | preflight | paid run | published |
|---|---|---|---|---|
| `wesep-js` | copied CJK heading (`Rhf`) — `answer-missing-ref` | 2 shards, ~29.8k tokens | **not launched** | — |
| `plantuml-js` | citation placed at task level — `answer-shape-invalid` | 2 shards, ~28.6k tokens | **1 call, `rep-20261230T234925Z-84fc45`** | **no — refused** |
| `quay` | document did not close — `answer-truncated` | 2 shards, ~44.4k tokens | **not launched** | — |

Each slice is the RETAINED rejected unit's own task ids (re-derived from the rejected reply's own
bytes, and re-checked against the retained origin snapshot: the four `wesep-js` and two `quay` rows
hash identically to the origin freeze). The declared design is **one unit + one synthesis per
workspace**; the shipping planner derived exactly those two shards, under the **shipping budget**
(60k / 8k — never widened) and **`retries: 0`**.

**The campaign stopped after the first required failure** — the pilot's own rule ("stop the campaign
on a required failure instead of blindly consuming the remaining pilot calls"). The other two
workspaces remain *preflighted only*; their arms read NOT-EVALUATED, not 「passed」.

## 2. What the one paid run found

The model produced a **well-formed compact answer** — right schema, right `shardId`/`unitId`, the
shard's own `catalogDigest`, four task entries, three relations — and cited **51 tokens**: 10 task
tokens, 18 section tokens, **23 fact tokens**. Every fact token sat in a
`tasks[].development.evidence[]` array, appended as the mechanical backing of its reading
(gate verdicts, lifecycle transitions, attempts).

The shipping validator refused it:

```
answer-unknown-ref: unit.tasks[0].development.evidence[3]:
  reference "f497486-19" binds a fact, but an evidence token (`s…`) is required here
```

Three findings, each re-derived (not asserted) — by the criterion and independently by a reviewer
that did not produce the run:

1. **The refusal is CORRECT** under the shipped contract: `translateCompactUnitPayload →
   translateDevelopment → legacyEvidenceOfTokens → legacyRefOfToken` (`compact-answer.ts:453`)
   requires `kind === "section"` in every evidence slot.
2. **The prompt invited exactly this.** `f497486-19` is printed in the unit prompt's CATALOG index
   **and** beside its own row in the FACT FAMILIES block, and the prompt's rule 2 says *"cite
   evidence ONLY by the short `ref` tokens printed in the CATALOG"* while rule 3 explains that
   `f…` names a fact. **No slot in the unit *or* the synthesis answer shape accepts an `f` token.**
   The prompt printed citable tokens with no legal home; the model's use was systematic (all four
   tasks), not a slip.
3. **The refusal code is unfaithful.** `answer-unknown-ref` is documented as *「no such ordinal was
   ever bound (a typo, or an id the reply invented)」*; here the token carried **this catalog's own
   tag** and resolved to a fact. "Known token, wrong kind" is folded into "unknown token" — the
   four-code refusal vocabulary (`reference-catalog.ts`) exists precisely to keep those apart
   (硬规则 3, 3b).

Why the offline regression did not catch it: the compact contract's fixture corpus
(`plugin/test/fixtures/domain-history-compact-answer.json`) carries **no facts**, so the
"facts printed, evidence citations selected" path was never exercised offline.

## 3. The independent review (not the generating worker)

`reviewedBy: independent-reviewer:agent-2f9c41-r1` — a fresh-context reviewer that rebuilt the unit
prompt from the frozen snapshot (48 548 chars, sha256 `cb61d723…` = the run's recorded `promptHash`),
re-ran the shipping decoder on the recorded `rawText`, and re-derived the verdict:

* `refusalAssessment.verdict = "correct"`, with the code path and the kind check quoted;
* `codeFaithfulness`: the code word misdescribes the defect (see finding 3);
* `promptInvitation`: the used tokens were printed and no slot could accept them;
* samples: **1 supported** (the refusal itself) and **2 adverse** (code-name infidelity; systematic
  prompt/codec disagreement).

The adverse samples are why `plantuml-js/SEMANTIC-REVIEW` is a named failure rather than a pass.

## 4. What the criterion's verdict says, arm by arm

```
FAIL   26 pass / 3 fail / 16 not-evaluated
```

* `PASS` — implementation binding, scope (three distinct declared shapes), every workspace's
  zero-model `PREFLIGHT` (2 derived shards, shipping budget, retries 0), `plantuml-js/RUN` (real
  model transport, 1 call, 25 766 actual tokens, resolved producer `model:report-synthesizer:f63f44…`,
  `claude-fjdac` / `v4.1flash-anthropic`, no cache hit), `POSTDATE` (after the contract's landing
  commit), every workspace's `SHAPE` (the retained origin bytes exhibit the declared defect),
  `REPLAY` (the raw reply re-decodes/refuses identically under a catalog REBUILT from the frozen
  snapshot), `SOURCE-STORE` (no task/goal file written), `PRESERVED-OTHER-KIND-LATEST`, `REVIEW`,
  `LIMITATIONS`, and all eight `FORGE-*` controls (each forgery is caught by its own detector).
* `FAIL plantuml-js/COMMANDS` — the run did not publish: `report status` reads `failed`,
  `report validate --kind domain-history` reads `evaluated:false`.
* `FAIL plantuml-js/SEMANTIC-REVIEW` — the campaign is not published; the reviewer nevertheless
  re-derived its refusal as correct, and recorded two adverse samples.
* `FAIL REQUIRED-ARMS` — **0/3 workspaces published.** This is the CRUX of the result: one call was
  spent, and nothing was published. 「the run was made」 is not 「the pilot passed」.
* `NOT-EVALUATED` (16) — the two unlaunched workspaces and every reading that depends on a published
  artifact. ⛔ None of them is recorded as a pass (硬规则 3b).

## 5. What this does and does not admit

* **Admits nothing.** A failed pilot does not admit the separately queued FULL Q8 stage; that
  stage's declared dependency on this one is exactly the mechanism that keeps a paid corpus run
  from launching on top of a contract the model cannot answer.
* **Does not change Q8 or Q9.** This pilot neither relaxes nor rewrites the full-corpus evaluation
  or release acceptance, and it did not touch any source project's task/goal store (every campaign
  records an empty write set, and the other kind's `latest.json` is byte-identical before/after).
* **Does not change the contract.** No prompt, codec, catalog, profile, provider or model was
  modified by this task; its `## Touches` reach only the pilot's own scripts, its checker witness
  and this evidence.

## 6. The next experiment this result asks for (NOT performed here)

One of these, decided by the contract's owner, then a **re-run of this same pilot**:

1. **Make fact tokens legal where the model wants them** — accept `f…` in evidence slots by
   translating a fact ref into a frozen-span citation (or a distinct `factEvidence` field), judged
   by the shipping decoder; or
2. **Stop printing fact tokens the answer may not cite** — print facts without `f…` refs (or only in
   the shards whose answer shape accepts them), and say so in the prompt rules; and
3. **Fix the code word** — a wrong-kind citation deserves its own name (e.g.
   `answer-ref-kind-mismatch`), not `answer-unknown-ref`; and
4. **Give the offline suite a fact-bearing fixture**, so 「facts printed + tokens selected」 is
   exercised without a paid run.

Until then, the pilot's honest state is **unfinished / needs-human**.

## 7. Reproduce (all zero-model except the paid run)

```bash
# the criterion over the recorded evidence (read-only, no model call, writes nothing)
node --experimental-strip-types scripts/analysis/domain-history-compact-pilot.mjs --check

# its witness (private in-memory campaigns; no model call, no build, no publish)
bash scripts/test.sh plugin/test/domain-history-compact-pilot-checker.test.mjs

# the zero-model preflight of the three declared slices (no run, no pointer touched)
node --experimental-strip-types scripts/analysis/domain-history-compact-pilot-produce.mjs --preflight

# the paid act (⛔ refuses to buy a second campaign without --relaunch-reason)
node --experimental-strip-types scripts/analysis/domain-history-compact-pilot-produce.mjs --launch --only plantuml-js
```
