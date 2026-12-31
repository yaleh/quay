# The compact answer contract's bounded real-model pilot — RESULT: **PASSED** (small diagnostic)

Status: **the third paid campaign PUBLISHED all three declared workspaces** under the repaired
contract (prompt `…/v7`, codec `…/compact/v3`), with an independent per-item semantic review on disk.
Criterion: `node scripts/analysis/domain-history-compact-pilot.mjs --check` → **exit 0**
(`45 pass / 0 fail / 0 not-evaluated`).
Producer: `node scripts/analysis/domain-history-compact-pilot-produce.mjs --launch`.
Witness: `bash scripts/test.sh plugin/test/domain-history-compact-pilot-checker.test.mjs` (16/16).
Task: `tasks/gap-domain-history-compact-answer-pilot.md` (GOAL-932 / AC-1108).
Machine-readable half: `docs/evidence/domain-history-compact-pilot.json`.

> ⛔ **This is a SMALL diagnostic pilot — it is not the full Q8 corpus and not Q9 release acceptance.**
> What it admits is the separately queued **FULL Q8 stage**; it does not establish corpus quality or
> release readiness.

> 📜 **§1 down is the PRESERVED HISTORICAL RECORD of the two failed `v6` campaigns** (Plan 8). Their
> verdicts, raw bytes, hashes and the adverse independent review are unchanged. A later contract
> publishing does **not** retroactively pass a refused reply.

---

## 0. The `v7` relaunch — the pilot PUBLISHED (2026-12-31T06:02–06:05Z)

Authorized by the task's `## Authorized v7 relaunch` block, which named the concrete defect-fix
relaunch reason (the multi-label theme-basis idiom, prompt `v7` / codec `compact/v3`, landed on
develop as `afea042c4`). The **same** declared design was executed: one unit + one synthesis per
workspace, shipping budget **60k / 8k never widened**, **`retries: 0`**, no profile/provider/model
change, `plantuml-js` tried first and the other two admitted only after it published.

| workspace | run | calls | actual tokens | published report | items (task/theme/relation/dev/open) | evidence refs re-served |
|---|---|---|---|---|---|---|
| `wesep-js` | `rep-20261231T060342Z-8c9eaa` | 2 | 103 005 | `domain-report:acde290dcb82673a` | 4 / 2 / 19 / 4 / 14 | 74 |
| `plantuml-js` | `rep-20261231T060215Z-c47597` | 2 | 77 203 | `domain-report:3b5a1a62efb052ed` | 4 / 2 / 15 / 4 / 6 | 55 |
| `quay` | `rep-20261231T060503Z-e29996` | 2 | 98 856 | `domain-report:d165e0032be3d7f3` | 2 / 1 / 11 / 2 / 63 | 120 |

**6 model calls / 279 064 actual tokens total.** Every campaign was preflighted in the same act
(zero model calls, `launchAuthorized:true`, `prompt v7` + `compact/v3` identity identical to the
document) and **derived exactly 2 shards** — the declared one-unit-plus-synthesis shape, not an
expanded scope. Each run published 11 public command transcripts (`status` `succeeded`,
`validate` `evaluated:true`), replayed both raw replies under a catalog **rebuilt from the frozen
snapshot** (zero new calls), and left the source task/goal stores byte-identical (empty write set;
the other kind's `latest.json` unchanged).

**Independent semantic review** — `independent-reviewer:agent-rv7k2q9x`, a reviewer that is neither
the generating worker nor the producing model: **15 samples, 5 per campaign, covering all five report
collections in each. All 15 `supported`; none adverse, none unresolved.** It did not take the
report's word for anything: it re-opened the real `tasks/*.md`, re-computed `sha256` over
`snapshot.body[start:end]` for each cited span, and matched **223/223 task-sourced spans
byte-for-byte** (98 wesep / 53 plantuml / 72 quay) plus each `bodyHash` against the whole frozen body.

**Three caveats the reviewer recorded inside `supported` rationales** (none is a false claim against
the item's own evidence, all are stated here so the reading is not overclaimed):

1. `wesep-js` `theme:734b6fe71def452d` — the theme's "each maps to one active GOAL" is the
   proposal-time reading asserted **inside the member bodies**; the frozen goal store now reads
   GOAL-002/004/005 `achieved`, GOAL-003 `needs-human`. The item's own evidence supports it; the goal
   store does not.
2. `plantuml-js` `gap-build-clean-dist-…` is `finding`-shaped with no `## Proposal`; the report
   normalizes it into the `proposal` slot **but prints `heading: "Finding"`** — transparent, not
   fabricated.
3. **Scope noise, not inaccuracy:** `quay`'s `openItems` carries ~55 goal-AC status items outside the
   selected roots (each individually verified true), and `wesep-js` carries several.

**Reproduce:** see §8. **Limits:** three workspaces, one unit plus one synthesis each, six calls.

---

# HISTORICAL RECORD — the two failed `v6` campaigns (preserved verbatim, Plan 8)

## 1. What was run

| workspace | failure shape (the unit's own) | preflight | paid runs | published |
|---|---|---|---|---|
| `wesep-js` | copied CJK heading (`Rhf`) — `answer-missing-ref` | 2 shards, ~30.4k tokens (re-preflighted 2026-12-31T03:27Z under v6/v2) | **never launched** | — |
| `plantuml-js` | citation placed at task level — `answer-shape-invalid` | 2 shards | **run #1** `rep-20261230T234925Z-84fc45` (1 call) — refused; **run #2** `rep-20261231T031432Z-6122a4` (2 calls) — unit accepted, synthesis refused | **no** |
| `quay` | document did not close — `answer-truncated` | 2 shards, ~44.8k tokens (re-preflighted 2026-12-31T03:28Z under v6/v2) | **never launched** | — |

Each slice is the RETAINED rejected unit's own task ids. The declared design is **one unit + one
synthesis per workspace**, under the **shipping budget** (60k / 8k — never widened) and
**`retries: 0`**. Run #2 was launched under the task's Plan 9 relaunch rule (`--relaunch-reason`,
used once, for one concrete reason: the fact-token evidence mismatch repaired by
`gap-domain-history-compact-fact-citations`, prompt `v6` / codec `compact/v2`), on the **previously
refused `plantuml-js` slice first**. It cost **2 calls / 69 710 actual tokens** through the workspace's
own resolved producer (`model:report-synthesizer:f63f44ba6e7e9b08`, `claude-fjdac` /
`v4.1flash-anthropic`), no cache hit.

**The campaign stopped by its own rule** after run #2's required failure. `wesep-js` and `quay`
remain preflighted-only (their arms read NOT-EVALUATED, ⛔ not pass); **no third campaign was
started** (Plan 9: a genuine failure is not a reason to buy the same failure again).

## 2. What the second paid run found — the repair works, a different defect remains

**2a. The repaired contract ACCEPTED a real reply carrying fact citations.** The unit shard
(`task:units:u000-7ce1947e031a`) was decoded through the shipping codec with the corpus and catalog
REBUILT from the frozen snapshot, and came out `accepted`. Its reply cites **17 `f…` fact tokens, all
distinct** (plus 21 `s…` occurrences over 12 distinct sections and 10 `t…` occurrences over 4 distinct
tasks — re-counted in this round from the retained raw reply, zero model calls). Acceptance is not a
hash check on a document: the codec resolved
every one of those fact tokens to its frozen fact and verified `rawHash = sha256(frozen raw)`. That
is exactly the behaviour run #1 was refused for — the repair reaches the real defect.

**2b. The synthesis shard was refused, and the refusal is CORRECT.** The model's synthesis reply is
well formed (right schema, right `shardId`, right `corpusDigest`/`catalogDigest`, both themes carry
the frozen labels verbatim) except one claim:

```
answer-theme-basis-mismatch: synthesis.themes[1].basis:
  theme "gap-defect-layout" is grouped by label "gap-defect-layout"
  but member "gap-build-clean-dist-and-harness-metrics-path" does not carry it
```

The frozen row's labels are `["gap","defect","layout"]`. The string `gap-defect-layout` **appears
nowhere in the corpus and nowhere in the synthesis prompt** (the prompt prints each task's labels as
a JSON array). The model reused its own compound theme *key* as the `basis.value` — a claim about the
corpus that the corpus does not support. A basis that no member carries is a fabricated grouping, so
the validator was right to refuse it, and its code names the right thing.

**2c. It is a narrow, model-side slip with ONE latent prompt gap — re-derived, not asserted.** The
independent reviewer (§4) localised it with an in-memory control over the unchanged paid bytes: with
`themes[1].basis` set to `{"kind":"none","value":null}` (**A**) or to `{"kind":"label","value":"gap"}`
— a label the member genuinely carries (**B**) — the reply **decodes** (2 themes, 3 relations, 10
resolved evidence refs); the value re-serialised unchanged (**C**) is still refused with the same code.
So exactly one field obstructs, and no other defect sits behind it.

The model put its own compound theme *key* into a slot the prompt calls "<a label>": false under any
reading, since every frozen label is printed as its own string and `gap-defect-layout` occurs on no
frozen row. The attribution is therefore **model-error, not a product defect** — but the prompt does
carry a **latent** gap: it never says that a `label` basis must be ONE frozen label carried by EVERY
member (that rule lives only in `task-codec.ts:953-963`), and it has no idiom at all for "grouped by
the conjunction of three labels". The gap did not cause this refusal (variant B passes); it would
bite a multi-member theme whose members share only some labels — e.g. `m1`, a genuine frozen label
present on 1 of the 3 milestone tasks, would be refused. The reviewer's minimal fix is one instruction
line plus one shape line (see §7). A contract change, which this pilot may not make: its `## Touches`
reach only the pilot's own scripts, its witness and this evidence.

**2d. A controlled contrast inside the SAME reply — the defect is label CARDINALITY, not the model's
reading of labels** (2026-12-31, zero model calls, re-derived from the retained `rawText`). The two
themes of that one reply differ in exactly one variable:

| theme | its `labels` | the `basis` the model wrote | verdict |
|---|---|---|---|
| `themes[0]` `milestone` | `["milestone"]` — **1** label | `{"kind":"label","value":"milestone"}` | accepted |
| `themes[1]` `gap-defect-layout` | `["gap","defect","layout"]` — **3** labels | `{"kind":"label","value":"gap-defect-layout"}` | `answer-theme-basis-mismatch` |

The refused value is the **hyphen-join of exactly those three frozen labels** — a string the reply's
own `labels` array had already carried and the decoder had already verified label-by-label against
the member. So the model was not fabricating a corpus claim (§2b's reading): it was trying to state
the cluster's whole label set in a slot the prompt types as a SINGLE `"<a label>"`. Handling the
single-label theme correctly in the same reply is what isolates the failure to **multi-label
cardinality** and promotes §2c's *latent* prompt gap to the direct cause of these bytes: a
multi-label cluster has no legal spelling — naming one of its labels under-states the cluster, and
`{"kind":"none"}` denies the grouping `labels` has just asserted. The decoder already separates
"cannot parse" from "the corpus does not carry it" on the EDGE branch
(`answer-edge-syntax-invalid` vs `answer-theme-basis-mismatch`); the LABEL branch has no such
counterpart. `gap-domain-history-compact-theme-basis-idiom` owns that contract repair — this pilot
still may not make it, and this reading reassigns nothing about the paid bytes or their verdict.

## 3. The retained historical failure, replayed under both identities (Plan 8)

The first paid run is preserved verbatim — it is **not** rewritten and **not** retroactively passed
(`docs/evidence/domain-history-compact-pilot.json` → `history[0]`):

| | |
|---|---|
| run | `rep-20261230T234925Z-84fc45`, 1 call, 25 766 tokens |
| contract identity **recorded then** | prompt `quay-domain-history-task-prompt/v5`, codec `…/compact/v1` |
| recorded failure | `answer-unknown-ref` on `f497486-19` (a KNOWN fact token in a section-only slot) |
| raw reply | retained byte for byte; its recorded `rawHash` still equals `sha256(rawText)` |
| independent adverse review | preserved (`independent-reviewer:agent-2f9c41-r1`) |
| contract identity **now** | prompt `…/v6`, codec `…/compact/v2` |
| **replay under the current identity** | **decodes** (`replayed: "decoded"`, no refusal) |
| counted as a paid pass? | ⛔ **`countsAsPaidPass: false`** — a repaired replay is a NEW diagnostic reading |

The two identities are recorded side by side because they answer different questions: the historical
reading says *what the model did under v5*; the repaired replay says *the same unchanged bytes reach
the present contract*. Neither one is a published pilot reading.

## 4. The independent review (not the generating worker)

`independent-reviewer:agent-v4.1flash-20261231T0327Z` (producer `task-worker:gap-domain-history-compact-answer-pilot`),
recorded 2026-12-31T03:27:43Z in the campaign bundle's `review.json`; folded into
`docs/evidence/domain-history-compact-pilot.json` → `campaigns[1].review` and `review`, and judged by
the criterion's `REVIEW` arm. It re-derived everything from primary bytes and trusted no recorded
reading: sha256 of the raw reply re-hashed to the recorded `rawHash`; `deriveReplay` re-implemented
from scratch over the frozen snapshot; the shipping decoders imported from this worktree at
`c663d67a…`; the v6 synthesis prompt rebuilt (128 843 chars, `sha256 28921dad…`) so the quoted
instruction lines are the bytes the model actually saw; its own decode of the accepted **unit** reply
produces `payloadDigest e7f56524…`, equal to the producer's own cached shard record. Verdict:

| | |
|---|---|
| refusal correct? | **correct** — reproduced character-identically (`task-codec.ts:953-963`) |
| code faithful? | yes, but the weaker of two readings: the value is **not a label anywhere in the corpus**, not "a label on the wrong members"; a dedicated `answer-basis-not-a-label` would keep those apart (硬规则 3/3b), mirroring the Q8 split of `answer-edge-syntax-invalid` |
| attribution | **model-error** (prompt gap latent, not proximate — see §2c) |
| localized control | only `themes[1].basis` blocks: `none/null` **decodes**, `"gap"` **decodes**, unchanged value still refused |
| paid bytes | untouched — re-hashed after review, unchanged (`c5c7e798…74a3`) |

⛔ The review **does not** make the pilot a pass: a correct refusal of a required shard is still a
required failure, and the criterion keeps it red (§5).

## 5. What the criterion's verdict says, arm by arm

```
FAIL   26 pass / 3 fail / 16 not-evaluated
```

* `PASS` — evidence shape, implementation binding (11 sources hash to the recorded digest; contract
  `…/v6` + `…/compact/v2`; boundary `2026-12-31T10:53:01+08:00`), scope (three distinct declared
  shapes, 6 declared logical shards, retries 0, shipping budget), every workspace's zero-model
  `PREFLIGHT` (2 derived shards each), every workspace's `SHAPE` (the retained origin bytes exhibit
  the declared defect), `plantuml-js/RUN` (real model transport, 2 calls, 2 ledger entries, 69 710
  tokens, resolved producer, retries 0, no cache hit), `POSTDATE`, `REPLAY` (the accepted reply
  re-decodes to its stored payload digest and the refused one re-derives its recorded code, under a
  catalog REBUILT from the frozen snapshot), `SOURCE-STORE`, `PRESERVED-OTHER-KIND-LATEST`,
  `LIMITATIONS`, `REVIEW` (the independent judgement of §4 is now on disk), and all eight `FORGE-*`
  self-controls.
* `FAIL plantuml-js/COMMANDS` — the run did not publish: `report status` reads `failed`,
  `report validate --kind domain-history` reads `evaluated:false`.
* `FAIL plantuml-js/SEMANTIC-REVIEW` — the reviewer re-derived the refusal as **CORRECT**, so the arm
  reports `CAMPAIGN-NOT-PUBLISHED`: a refused shard is a required failure, ⛔ not a semantic pass.
* `FAIL REQUIRED-ARMS` — **0/3 published**. The crux: the repair is demonstrated, the pilot is not.
* `NOT-EVALUATED` (16) — the two unlaunched workspaces and every reading that depends on a published
  artifact. ⛔ None is recorded as a pass (硬规则 3b).

**TWO criterion defects were found and fixed here (neither is a pilot result):**

**(i) a false-always arm.** The `PREFLIGHT` arm demanded
`launchAuthorized === false` of *every* preflight, while the producer writes `true` on the zero-model
preflight embedded in a paid campaign (it is the reading that authorized that spend) and `false` only
on a plan-only bundle. The arm was therefore **false-always for every real campaign** — no pilot
could ever pass it — and the private fixture encoded the same impossible value, so the witness could
not see it (硬规则 4 推论三 / 4c). The arm now judges by KIND, the fixture carries the shape the
producer really writes, and a new regression test (test 15) fails if a campaign's preflight denies
the spend it authorized.

**(ii) a preflight that could describe a different experiment.** Plan 9 asks for a *fresh* zero-model
preflight of the **current** source. Measured on the real record: `wesep-js` and `quay` carried
preflights taken under prompt `v5` / codec `…/compact/v1` — i.e. **before** the fact-citation repair —
while this document binds `v6` / `…/compact/v2`, and the `PREFLIGHT` arm passed both anyway. Every
other check in that arm (2 shards, shipping budget, `retries:0`) is satisfied by a stale preflight,
so the arm was a green reading of the *wrong object* (硬规则 4c: the judgement named a quantity that
a layer between production and reading had silently replaced). The arm now requires the campaign's
declared `promptVersion`/`codecVersion`/`catalogVersion` to equal the document's implementation
identity, regression test **16** forges a v5 preflight and requires a named red, and the two stale
preflights were **re-taken** at zero model cost (`wesep-js` `03:27:50Z`, `quay` `03:28:09Z`, both
under `v6`/`v2`). ⛔ This changed no paid reading: refreshed preflights are plan-only bundles, and the
`plantuml-js` campaign — the one that spent money — was **not** re-preflighted.

## 6. What this does and does not admit — ⚠️ SUPERSEDED by §0

> Written when the pilot had failed. The last bullet ("does not spend again") still binds, and so
> does every "does not change" bullet; only "**Admits nothing**" was reversed — the published `v7`
> campaign in §0 now admits the separately queued **FULL Q8 stage** (and nothing beyond it).

* **Admits nothing.** A failed pilot does not admit the separately queued FULL Q8 stage.
* **Does not change Q8 or Q9.** No task or goal store in the three source projects was changed
  (every campaign records an empty write set; the other kind's `latest.json` is byte-identical
  before/after).
* **Does not change the contract.** No prompt, codec, catalog, profile, provider or model was
  modified by this task.
* **Does not spend again.** A fresh worker rechecks this campaign; `--launch` refuses without a new
  `--relaunch-reason`, and Plan 9 forbids a third campaign on a genuine failure.

## 7. The next experiment this result asks for — ✅ PERFORMED, see §0

> This section is preserved as the historical request. Its four items were carried out by the
> contract-owner task `gap-domain-history-compact-theme-basis-idiom` (prompt `v7` + codec
> `compact/v3`), and the relaunch it asks for was executed in §0 — one bounded campaign, same
> declared slices, `plantuml-js` first.

The remaining blocker is **one prompt clarification**, not a model capability. The independent
reviewer's exact recommendation (re-derived from the prompt bytes the model actually saw, §4):

1. **instruction list** — "A `label` basis names ONE frozen label that is printed on EVERY member of
   the theme — never the theme key, never a compound or joined name; if the members share several
   labels, name one of them; if they share none, use `{"kind":"none","value":null}`.";
2. **ANSWER SHAPE** — `"value": "<ONE frozen label printed on every member — not the theme key, not a
   compound>"`;
3. **offline fixtures** — a theme-basis fixture carrying that shape **and** the multi-member case the
   gap is latent for (members sharing only some labels), so the next paid run is not the first time
   the rule is exercised;
4. *(optional, same reading)* split `answer-basis-not-a-label` out of `answer-theme-basis-mismatch`,
   the way Q8 split `answer-edge-syntax-invalid` out of it (硬规则 3/3b).

That is a contract-owner change (prompt bytes are a cache axis: `…/v6` → `…/v7`; a new refusal code is
a codec change). **After** it lands, the honest next step is one more run of this same declared pilot
under a **new** `--relaunch-reason` naming that change, again starting with the `plantuml-js` slice —
not a whole-corpus run. Until then the pilot's state is **unfinished / needs-human**.

## 8. Reproduce (all zero-model except the paid run)

```bash
# the criterion over the recorded evidence (read-only, no model call, writes nothing)
# → exit 0, 45 pass / 0 fail / 0 not-evaluated on the §0 evidence
node --experimental-strip-types scripts/analysis/domain-history-compact-pilot.mjs --check

# its witness (private in-memory campaigns; no model call, no build, no publish)
bash scripts/test.sh plugin/test/domain-history-compact-pilot-checker.test.mjs

# the zero-model preflight of the three declared slices (no run, no pointer touched)
node --experimental-strip-types scripts/analysis/domain-history-compact-pilot-produce.mjs --preflight

# the paid act (⛔ refuses to buy another campaign without a NEW --relaunch-reason)
# §0 was launched ONE slice at a time — plantuml-js first, the other two only after it published:
#   --launch --only plantuml-js --relaunch-reason "<the v7 theme-basis idiom text>"
node --experimental-strip-types scripts/analysis/domain-history-compact-pilot-produce.mjs --launch --only plantuml-js

# the evidence document (bundles + reviewer records + the preserved history; launches nothing)
node --experimental-strip-types scripts/analysis/domain-history-compact-pilot-produce.mjs --assemble \
  --out docs/evidence/domain-history-compact-pilot.json
```
