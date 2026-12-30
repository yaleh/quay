# Real-project domain-history evaluation (GOAL-932 / AC-1108)

Task: `gap-domain-history-real-project-evaluation`
Criterion: `node scripts/analysis/domain-history-real-evaluation.mjs --check`
Machine-readable companion: `domain-history-real-evaluation.json` (this file explains and quotes it;
the JSON is the evidence, this is the reading of it).

**Verdict: NOT SATISFIED.** All three declared real corpora were evaluated with the *real* configured
model through the *public* CLI, and in all three cases the shipping codec **refused the model's reply
by name**, so **no domain-history report was published**. The criterion therefore exits `1`
(`REQUIRED-ARMS`), and the task's real-run acceptance arms remain unmet. Nothing here is a "pass
external", a fixture, or a fixture-switch: the refusals are reproduced from the frozen raw material
and the run manifests on disk.

**Three claims, kept distinct.** That the analyzer *source* is complete (it is — the implementation
landed and the evidence pins its digests) is **not** an evaluation. That an evaluation was **run**
(all three were, for real) is **not** a **publication** (none was). That a report was published
would still **not** be a **release**. Only the first claim — and the fact that the runs happened —
is true here; nothing in this document asserts the second or third.

Two of the three refusals are the model's error; **one is the validator's** (§2, third item). The
criterion no longer takes that on trust: each refusal carries an attribution the `--check` run
re-derives from the frozen rows.

## 1. What was run, and where the evidence lives

| id | corpus | outcome | run | model calls | tokens |
|---|---|---|---|---|---|
| `wesep-js` | wesep-js, all 32 tasks (`all-tasks`) | **refused**: `answer-unlabelled-member` | `rep-…` (see JSON) | 8 map + 2 reduce attempts | 175,865 (first run) |
| `plantuml-js` | plantuml-js, all 72 tasks | **refused**: `answer-missing-ref` | `rep-…` | 2 + 2 attempts on the failing shard | in JSON |
| `quay-cohort` | quay, the 10 declared GOAL-932 cohort roots | **refused**: `answer-theme-basis-mismatch` | `rep-…` | 3 + 2 reduce attempts | in JSON |
| `quay-larger-plan` | quay, the 104-task GOAL-9xx cohort (`roots`, declared prefix rule) | **planned only** (zero model calls) | — | 0 | estimate 244,520 |

Runtime artifacts (shipping layout, gitignored) live under each project's authorized runtime
location: `<root>/.quay/reports/runs/<runId>/`, `<root>/.quay/reports/analyzers/domain-history/`,
`<root>/.quay/reports/snapshots/domain/`, plus one producer bundle per evaluation under
`<root>/.quay/domain-history-evaluation/<id>-<stamp>/` (handoff, snapshot, plan, verbatim public
command transcripts, `producer.json`). The committed JSON pins each bundle by sha256 and each
artifact by its own digest; the checker re-derives every one of them.

## 2. The three refusals: TWO are the model's error, ONE is the validator's

The first version of this document said 「each refusal is correct」. **That was wrong for one of the
three.** It is no longer prose: the criterion's `<ev>/REFUSAL-ATTRIBUTION` arm parses the assertion
the shipping validator itself quoted in its refusal reason, re-checks it against the **frozen
snapshot rows**, and derives the verdict — a claim the corpus contradicts is `model-error`, a claim
the corpus carries is `validator-defect`. The evidence records that verdict and the arm fails when
the record and the derivation disagree (`domain-history-refusal-attribution.mjs`, exercised by
tests 13–16 of the witness file).

1. **`wesep-js` — `answer-unlabelled-member` → `model-error`.** The reduce assigned the label
   `gap:goal-ac-evidence-carrier` to member `gap-ac006-determinism-session-evidence`. The frozen row
   carries `labels = ["gap"]`. A member's label set is read, never assigned: the product did its job
   (硬规则 3b).
2. **`plantuml-js` — `answer-missing-ref` → `model-error`.** A unit reply cited the frozen section
   `Proposal` for `gap-harness-render-via-public-pipeline`. That frozen body carries `Finding / AC /
   DoD / Touches` and **no `## Proposal` heading**. Again the product refused a fabrication.
3. **`quay-cohort` — `answer-theme-basis-mismatch` → `validator-defect`.** The reduce asserted the
   dependency edge `gap-domain-history-shared-report-runtime → gap-domain-history-authority-aware-snapshot`,
   and the refusal says 「the frozen corpus carries no dependency edge」. **It does carry it**:

   ```
   $ node -e '…frozen row of gap-domain-history-shared-report-runtime…'
   dependsOn.value = ["gap-domain-history-contract-capabilities","gap-domain-history-authority-aware-snapshot"]
   ```

   The shipping codec splits a `dependency-edge` basis value on the ASCII `->` only
   (`packages/quay/src/semantic/domain-history/task-codec.ts`, the dependency-edge branch), so a
   value written `A → B` never reaches the edge lookup — `to` is `undefined` and the refusal fires
   with a message that blames the **corpus** for what is a **parse** failure (硬规则 3b: 「读不懂」
   must not be reported as 「检查失败」). Nothing in the synthesis prompt states an ASCII format
   (`task-prompts.ts`: `value: "<the label or edge you grouped by, or null>"`), and the prompt
   itself spells event chains with `→`. The model was right; the validator was wrong.

Each refusal was **reproduced on a second run** with the already-answered shards reused
(`wesep: 8 reused / 2 attempts`, `plantuml: 2 reused / 2 attempts`): the refusal is deterministic,
not a flake.

## 3. The model really was invoked (provenance, not a marker)

* transport `model` on every run; `modelBinding.state = bound`; producer identity
  `model:report-synthesizer:<argv digest>`; `cacheability.cacheable = true`.
* per-call ledger entries carry `servedModel = v4.1flash`, a wall time and a terminal; the runs
  report real usage (wesep's first run: `actual = 175,865` tokens; `usage.source = launcher`).
* the configuration came from each workspace's **own** `report-synthesizer` role (wesep:
  `launcher: claude`, declared model `null` → served `v4.1flash`; plantuml-js: `claude-fjdac` /
  `v4.1flash-anthropic`; quay: `claude-fjdac` / `v4.1flash`). No profile in any workspace was
  modified.
* the analyzer sources that produced these runs still hash to the digest the evidence records
  (`implementation.sourceDigest`), and the three harness files (checker, producer, refusal
  attribution detector) hash to their recorded digests.

## 4. What the criterion verified, and what it refused to verify

`--check` (read-only: it makes no model call and writes nothing) re-derives, per evaluation: the
frozen snapshot address and every row's record hash, the declared selection against the frozen
manifest, the live store's re-freeze (freshness), the run manifest's real-invocation readings, the
named refusal **and its attribution against the frozen rows**, the absence of a published artifact
and of any kind-pointer movement, the answered shards in the cache, the source-store before/after
readings, and the other kinds' `latest.json` digests. It also runs three self-controls: a
replay-only receipt, a preimplementation receipt and a citation mismatch are each rejected by name.

The run currently reads `56 pass / 1 fail / 1 not-evaluated` (the attribution arm is the 4 new
passing arms over the previous `52 pass`).

Two arms did not pass, and they are the point of the task:

* `REQUIRED-ARMS` — **FAIL**: `principal-requested-corpus` (wesep) and `real-small-project`
  (plantuml) are **refused**, not published. A refused run is recorded as a real-model evaluation
  with a named outcome, but it is **not** a published evaluation and does not satisfy an AC arm that
  requires one.
* `CONTROL-CITATION-MISMATCH` — **NOT-EVALUATED**: with nothing published there is no citation to
  forge, so the control cannot be exercised. It is reported as not-evaluated rather than as a hollow
  pass.

## 5. Scope, protection and cost — what was and was not done

* Sources were restricted to the three declared roots (`wesep-js`, `plantuml-js`, `quay`); their
  task/goal stores were **read and frozen, never modified** (the bundles' per-file before/after maps
  are empty of changes).
* The whole Quay store (3,959 tasks) was **not** launched. Its plan is refused by the shipping
  planner by name — `plan-unbuildable: the shard needs 2,105,373 token(s) but the budget allows
  60,000` — which is recorded as the reading that justifies the bounded selections.
* The shipping **default** planner budget (60k context) is real protection and it **binds**: on the
  32-task wesep corpus the late-bound reduce needs 147,658 tokens and is refused by name
  (`request-envelope-exceeded`). The three evaluations therefore declare **one accepted budget**
  (500k context / 32k reserve, inside the role's 917k window); the widening is declared per
  evaluation (`plan.budgetDecision`) and the criterion refuses a widened budget without one.
* No `latest.json` of another kind moved; the claims pointers are byte-identical before and after
  (all three workspaces).
* The wesep approval artifact was **reused** where an approved input already existed for the same
  content address (the runtime refuses to overwrite a different document at one address); the reuse
  is recorded per evaluation in `approvedInput`.

## 6. Limitations (stated, not waived)

* **The refused reply itself is not retained.** A failed shard keeps only its terminal and reason in
  the manifest ledger, so the raw bytes of a *rejected* answer cannot be replayed — only the shards
  that were accepted can be (and they are). Retaining refused reply bytes is a product gap this
  evaluation surfaced. What survives is the validator's own quoted message, which is why the
  attribution arm derives from that and says so instead of claiming the whole reply was replayed.
* **The quay-cohort refusal is a validator defect, not a model error.** The codec splits a
  `dependency-edge` basis on ASCII `->` only and reports a parse failure as 「the frozen corpus
  carries no …」. Until that is fixed, a compliant reply written with `→` cannot publish. (This is
  §2's third refusal; the first version of this document got it backwards.)
* `report validate` validates the **claims** report of a run; on a domain run it honestly reads
  `state = absent` / `evaluated = false` / exit 3. The domain artifact is validated by the contract
  inside this criterion, not by that command.
* The analysis reads the **task** family only. `goal / commit / event / attempt / session-ref` are
  declared unimported with **no count**; nothing here is evidence that any goal or acceptance
  passed.
* The source stores are live workspaces. A source that moved after the freeze is reported per id as
  a freshness fact; the frozen address, not today's bytes, is the corpus identity.
* The implementation boundary a run must postdate is declared in the evidence
  (`implementation.evaluationBoundary`) and corroborated by the shipping-source digest and the
  producing script's hash. The harness was produced and exercised in one worktree session, so a
  git-commit anchor would reject the very runs it made (a constant-false criterion).

## 7. Why this is not a done task, and how to finish it

The acceptance criteria require the criterion to exit 0 on **real-model published runs** for the
principal corpus and a real small project. What actually happened is that the configured model
produced replies the shipping validator refuses. Recording that as a pass would be exactly the
"missing evidence declared a pass" the task forbids.

The three refusals split into two DIFFERENT blockers, and they need different fixes:

* **`quay-cohort` is a product defect with a named, cheap fix.** The basis value's separator is
  parsed as ASCII `->` only, and an unparseable value is reported as a false claim about the corpus.
  Either accept `→` (and any `\s*(->|→)\s*`) or refuse an unparseable basis with its own code —
  never as `answer-theme-basis-mismatch`. This belongs to the codec's own task, not to this
  evaluation (`packages/` is outside this task's write set).
* **`wesep-js` and `plantuml-js` are model-compliance failures** with the configured model: it
  assigns a label and cites a section the frozen rows do not carry. Nothing in this evaluation can
  make that model comply.

To finish this task, one of the following has to become true — none of them is within this
evaluation's authority to declare by itself:

1. the analyzer's prompts/decoding are changed so the configured model's replies comply with the
   frozen material — *and* the `→` parse defect above is fixed (a product change, with its own
   acceptance); or
2. a model that complies with the frozen-only rule is configured for the evaluation and recorded as
   the declared producer (a producer choice the owner makes, not one this executor picks after
   seeing which model passes); or
3. the AC is re-scoped (by the owner) to accept a named refusal as the terminal evaluation outcome —
   which is a change of the acceptance definition, not something this executor may do.

Until then: `node scripts/analysis/domain-history-real-evaluation.mjs --check` exits `1` with
`REQUIRED-ARMS`, and that red is the finding.
