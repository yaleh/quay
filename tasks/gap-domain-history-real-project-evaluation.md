---
id: gap-domain-history-real-project-evaluation
title: Real-project domain-history model evaluation through standalone public
  Quay commands
status: needs-human
labels:
  - gap
  - domain-history
  - evaluation
parent: null
children: []
extra:
  schema: execution
  acceptance: bash scripts/test.sh
    plugin/test/domain-history-evaluation-checker.test.mjs && node
    scripts/analysis/domain-history-real-evaluation.mjs --check
  report_repair_links:
    - schema: quay-report-repair-link/v1
      runId: rep-20270101T135653Z-cab602
      shardId: task:units:u000-df80677fd887
      attempt: 1
      execution: 2
      obligation:
        taskId: gap-domain-history-real-project-evaluation
        ac: AC-1108
      owner:
        kind: branch-commit
        id: task/gap-domain-history-counts-drop-refs
        revision: c23ca3a9d6d15f5d1387d978ea756ae320e584e8
      repair:
        codecVersion: quay-domain-history-task-codec/compact/v5
        revision: c23ca3a9d6d15f5d1387d978ea756ae320e584e8
      rawHash: 65c31b60a341df241a34f0b67df67a2dd224ac96fb827daee756690fec6bc08f
      note: "The reply was RIGHT: a unit answer counts its own unit's 4 tasks, and v4
        judged every task count against the WHOLE corpus (10). The repair moves
        the count's SCOPE, not its fields, so the SAME bytes are re-judged under
        the same frozen corpus."
depends_on:
  - gap-domain-history-public-query-evidence
  - gap-domain-history-q8-offline-readiness
  - gap-domain-history-compact-answer-contract
  - gap-domain-history-compact-answer-pilot
  - gap-domain-history-corrective-retry-on-refusal
goal_ac: AC-1108
---
## Proposal

Execute the separately user-approved real-model evaluation stage for GOAL-932 / AC-1108, only after the public implementation is available. This is not implementation/unit-test evidence, Cloudpit acceptance or release. Use public Quay commands independently of Cloudpit code/services/profiles/UI. Only declared wesep-js, plantuml-js and quay source roots may be selected; read and freeze their stores without modifying task/goal content or status. Runtime report artifacts may be written only to the authorized project runtime location. Preserve prior successful latest artifacts for all other kinds.

<!-- dedup-ref --> Granularity decision: a separate real-model evidence boundary, not an extension of replay tests, with exact same-store dependency on gap-domain-history-public-query-evidence. Completed PEC-013 consumer/browser evidence is not this headless Quay-native evaluation; old PEC/GOAL-923/929/931 records and active GOAL-920 obligations remain unchanged. Coordinator instrument found no unrelated open peer. No Cloudpit UI/service/acceptance prerequisite is introduced.

## Plan

1. Preflight capabilities and configured Quay role/model/transport availability through existing infrastructure. Declare actual source workspace paths, selected roots/closure/exclusions, source authorities, exact hashes and implementation revision before dispatch. The wesep request originally described a 32-task corpus; enumerate its CURRENT selected root IDs and corpus hash, disclose changes/exclusions rather than forcing that count. 12/22 windows are display only, never hidden corpus truncation.
2. Record zero-model scope/cost/context estimate and execution protection using existing configured role/planner budgets. Run a real small project and a representative larger Quay corpus evaluation/plan, with wesep as the principal requested-corpus proof. Do not launch an unbounded whole expensive Quay store by default, invent blanket resource limits, bypass configured protection or start duplicate model infrastructure. If the declared scope is unavailable/unaffordable under existing configuration, stop and report what is missing.
3. Run actual public plan/run/status/show/query/evidence/validate commands with kind domain-history. Capture source-produced run IDs, phases, source/frozen plan/report hashes, producer/model/config provenance, actual versus unavailable usage, errors and full raw model replies. Prove source stores unchanged using frozen selected source content/status readings rather than trusting a run marker. Do not replace or delete historical successful latest kinds to make tests pass.
4. Replay every recorded raw reply through shipping codecs/analyzer without another paid call. Independently review supported, adverse and unresolved semantic samples against frozen raw evidence: multilabel themes/members, cross-unit relations with original kind/direction, developments/openItems, model versus mechanical authority and goal/commit/attempt coverage. Literal hash consistency is integrity, not semantic truth. Retain misleading/missing-ref controls that the shipping validator must reject; document genuine limitations without declaring missing evidence a pass.
5. Write docs/evidence/domain-history-real-evaluation.json and .md with relocatable evidence references, precise scope and sample decisions, actual public-command outputs, implementation-before-run attribution and references to full raw runtime artifacts. No fabricated quality threshold or unmeasured numerical target. If required semantic/evidence correctness fails, leave acceptance unfinished; if resources are missing park unfinished with explicit resume prerequisites, never pass-external/done.
6. Own scripts/analysis/domain-history-real-evaluation.mjs --check. It must read authentic source-produced runtime runs AFTER this implementation, not produce a fixture/model response seam or initiate new calls. Recompute provenance/hash/citation/coverage/public-command and reviewed-sample consistency. Missing/malformed evidence, replay-only/test-origin runs, preimplementation runs or unavailable required sources are named fail/not-evaluated nonzero. Add node:test checker controls with synthetic private evidence only; tests never invoke live models.

7. Conditional re-authoring authorized by the human on 2026-12-30: keep this real-evaluation task independent of offline implementation. Do not make another paid call until the declared offline-readiness repair dependency has actually completed and its codec/raw-evidence/public-kind-validation/full-facts regression evidence is available on the authoritative implementation. A repaired-source declaration or a green test fixture is not real evaluation success. Reconcile this retained worktree with the integrated offline repair, preserve its existing commits/artifacts, and do not reintroduce the old codec or overwrite the original failure records.
8. Before a new launch, perform a ZERO-MODEL preflight through the repaired public path. Enumerate the exact current selected IDs/exclusions, task/fact source coverage/authority/cutoffs, accepted frozen input/plan and code/prompt/codec identity for the already authorized wesep-js, plantuml-js and bounded Quay roots. Preserve the original frozen 32-task wesep failure as historical; a rerun of that snapshot is not today's all-tasks corpus. Current sources have moved, so disclose added/changed/absent tasks rather than forcing a remembered count. Verify all four offline repair legs with the original counterexamples or durable equivalent witnesses, including valid-versus-false edge controls, rejected raw durability, evaluated public domain validation and actual fact material in requests/citations. If repair/prebuilt artifacts are missing or checks fail, do not launch models or mark acceptance satisfied.
9. Declare the next evaluation's existing workspace-owned role/model/configuration, per-shard input/output/context estimates, retries/wall/concurrency limits and expected call/token scope BEFORE invocation. Preserve configured protection; do not change live profiles/providers/models, silently raise the accepted budget, retry until lucky, or launch the full Quay store. The previous 500k-context/32k-output decision is historical evidence, not an automatic waiver for a different expanded corpus. Reuse only shards whose source/producer/prompt/codec/request cache identities genuinely match. Changed implementation/producer needs a fresh explicit binding and disclosed cost reading. Any budget/configuration uncertainty leaves paid launch refused and records the exact missing decision; never turn unavailable access/resources into done.
10. After offline readiness and the accepted preflight hold, execute a new bounded real evaluation through the ONE public report runtime in the authorized project runtime directories. A small diagnostic is not a substitute for the principal requested corpus or the required real-small-project evaluation. Preserve every returned raw answer (accepted AND refused), failed attempts/usage and prior claims/domain latest semantics. Stop and diagnose named failures under the existing declared retry policy instead of blindly restarting the same model call. Existing bad label/section claims must still be rejected; no post-hoc repair of the model's claims into facts.
11. Replay recorded replies and inspect actual public plan/run/status/show/query/evidence/validate output; public domain validation must genuinely evaluate the domain artifact, not count a claims-absent exit as a pass. At least the suitable Quay representative sample must exercise the available Goal/AC/Commit/lifecycle/gate/attempt/opaque-session facts through the same accepted snapshot; genuine missing/unsupported sources remain explicit, not fabricated. Keep the supported/adverse/unresolved semantic sample review INDEPENDENT of the generating worker, with frozen citations and named limitations. The generating worker cannot self-sign that independent review. Only genuine published reports plus the original required correctness/replay/public-command/independent-review evidence can satisfy the existing AC/DoD.

12. Human-approved compact-answer route (2026-12-31): keep the completed four-leg offline-readiness repair and its original acceptance intact. Full Q8 now follows TWO further concrete same-store prerequisites: a simplified answer-contract implementation/offline regression, and a separately accepted bounded real-model pilot. These are not a reason to tick this task's existing five unmet AC/DoD entries; only the original full real-project/public-command/replay/independent-semantic-review evidence can do that.
13. Before full Q8 launches again, verify the new contract implementation actually landed, original strict false-reference/JSON/authority/cross-unit controls still hold, and the small pilot genuinely produced correct published/validated reports under its declared current model/configuration and frozen scope with independent review. Merely running the pilot checker, exercising an offline fake caller, or retaining another named refusal is not successful pilot evidence. If either prerequisite is unfinished, failed, stale against the implementation to be used or missing required evidence, stop without further model calls or acceptance claims.
14. Reconcile the retained Q8 worktree/evidence with the authoritative compact protocol and pilot without losing any historical paid failures or substituting new hashes into old receipts. Generate a new zero-model full-corpus preflight: exact current requested task IDs/exclusions and fact coverage, new prompt/codec/catalog/plan/producer identities, call/input/output estimates and configured retry/wall/concurrency protection. The pilot's small scope and six-logical-call experiment do NOT become full Q8 scope or proof. No model/profile change or unconfirmed budget increase, no deletion of caches/history and no unbounded whole-store run. Replay/recheck existing evidence on a continuation rather than automatically launching another campaign after failure.
15. Execute the full already-authorized Q8 scopes only after those checks, through the one public runtime, preserving all accepted/rejected raw attempts and separate cache-hit versus actual invocation/usage readings. Stop on a genuine required failure under the accepted bounded policy and keep this task unfinished. Obtain INDEPENDENT supported/adverse/unresolved sample review over actual published reports, not the generating worker's self-signature. Retain the original principal-corpus, real-small-project and larger-Quay evaluation/plan requirements, full frozen facts/public validation, other-kind latest and source-store protections. Q9 remains blocked until these original acceptance obligations genuinely pass.

## Acceptance Criteria

- [ ] `node scripts/analysis/domain-history-real-evaluation.mjs --check` exits 0 with these NAMED arms PASS: `EVIDENCE-SHAPE`, `IMPLEMENTATION`, `SOURCE-STORE`, `PRESERVED-OTHER-KIND-LATEST`, `CONTROL-REPLAY-ONLY`, `CONTROL-PREIMPLEMENTATION`; and all three declared real evaluations carry `transport.mode = "model"` with `replayed < shards` — a PLAN-ONLY or REFUSED reading cannot satisfy this arm (a plan is a different arm, not an evaluation).
- [ ] Each PUBLISHED report is reviewed by a reviewer independent of the executor on a stratified sample of **≥20 items** covering every claim kind the report contains, every citation resolves to a frozen span, and — **for every STRUCTURED claim kind (state, citations, membership, direction, counts, scope) — adverse = 0**. A NAMED adverse item in a structured class is an ACTIONABLE DEFECT: fixed in the product and the report re-run, never absorbed as a limitation.
- [ ] PROSE claims (`expectation` / `interpretation` / `note` / `reason` / `summary`) are reviewed and their adverse items are **recorded as named limitations of that report, ⛔ not required to be zero**. The report must disclose each one; the bar is 「disclosed and attributed」, not 「never wrong」. Rationale, measured: prose adverse ran ~16–20% while whole-artifact structured checks were 0/450; four prompt rules added to suppress the prose class produced no measurable improvement, while three validator/projection changes removed entire classes.
- [ ] The two mechanisms the prose-reduction policy depends on EXIST and are exercised by their own witnesses with negative controls: (a) counts and unit-scope assertions are carried in structured fields and checked against the frozen `recordCount` / unit membership, with the report's quantitative sentences rendered FROM those fields rather than copied from prose (`gap-domain-history-structured-quantitative-claims`); (b) a citation to a section longer than `TASK_SECTION_EXCERPT_CHARS` is ANNOTATED by the decoder with the boundary it measured (`{shownChars, sectionChars}` from the frozen lengths) and the report prints that qualifier — the reply no longer declares it (`gap-domain-history-prefix-boundary-computed-not-declared`; the earlier "must declare" form was withdrawn after three paid runs, see the criterion-correction record below).
- [ ] `bash scripts/test.sh plugin/test/domain-history-evaluation-checker.test.mjs` exits 0 with nonzero tests; checker rejects absent/malformed/swapped evidence, fake model-origin/preimplementation/replay-only runs, altered scope and semantic/citation mismatches, while a complete well-formed private positive control passes.

## Definition of Done

- [ ] Evidence binds actual source-produced postimplementation run records, frozen raw inputs/replies, selected IDs/hash, independent sample review decisions, current limitations and exact command/exit readings. Retained raw evidence survives worker cleanup in the authorized runtime, with durable digests/references.
- [ ] Required real-project/public-command/semantic arms genuinely pass; missing roles/model access/data/compute or uncorrected required defects keep this task unfinished and explicitly parked/reported, not terminal by waiver. No Cloudpit prerequisite, task-store mutation, unrelated service restart or default unbounded expensive run occurs.
- [x] Checker tests run only via scripts/test.sh, use node:test/declared group and private fixtures, and never call live models/builds. Final --check is a read-only authentic-evidence checker, not a fixture switch or evidence generator. Source-complete, evaluated and released remain distinct claims.

## Evidence

**The evaluation ran for real and its required arms did NOT pass.** Three real corpora were evaluated with the real configured model through the PUBLIC CLI; in all three the shipping codec refused the model's reply **by name**, so no domain-history report was published.

| evaluation | corpus | outcome | named refusal | attribution (re-derived) |
|---|---|---|---|---|
| `wesep-js` (principal) | wesep-js, all 32 tasks | refused | `answer-unlabelled-member` — the reduce assigned label `gap:goal-ac-evidence-carrier` to a task whose frozen row carries `["gap"]` | **model-error** |
| `plantuml-js` (real small project) | plantuml-js, all 72 tasks | refused | `answer-missing-ref` — a unit cited a `Proposal` section that `gap-harness-render-via-public-pipeline` does not have | **model-error** |
| `quay-cohort` | quay, the 10 declared GOAL-932 roots | refused | `answer-theme-basis-mismatch` — the reduce asserted a dependency edge the frozen corpus does not carry | **VALIDATOR-DEFECT** |
| `quay-larger-plan` | quay, the 104-task GOAL-9xx cohort | plan only (0 model calls) | — (27 shards, 244,520 estimated tokens) | — |

- **Correction to the previous round's finding.** That round recorded 「each refusal is correct」. It was **wrong for the third**: the frozen row `gap-domain-history-shared-report-runtime` carries `dependsOn = ["gap-domain-history-contract-capabilities","gap-domain-history-authority-aware-snapshot"]` — exactly the edge the refusal says the corpus does not carry. The reply wrote the edge `A → B`; the shipping codec splits a `dependency-edge` basis on the ASCII `->` only (`packages/quay/src/semantic/domain-history/task-codec.ts`, dependency-edge branch), so `to` is `undefined` and the refusal fires with a message that blames the **corpus** for what is a **parse** failure (硬规则 3b: 「读不懂」 must not be reported as 「检查失败」). The synthesis prompt never states an ASCII format (`task-prompts.ts`: `value: "<the label or edge you grouped by, or null>"`) and spells event chains with `→`. **The model was right; the validator was wrong.**
- **The attribution is now derived, not asserted.** New `scripts/analysis/domain-history-refusal-attribution.mjs` parses the assertion the validator itself quoted, re-checks it against the frozen rows, and returns `model-error` (corpus contradicts the claim) / `validator-defect` (corpus carries it) / `evaluated:false` (unreadable — ⛔ never a pass). `--check` requires each refused evaluation to RECORD that attribution and fails when the record and the derivation disagree (new arm `<ev>/REFUSAL-ATTRIBUTION`, 4 arms). The detector is pinned by `implementation.refusalAttributionSha256` alongside the checker and producer hashes.
- Each refusal was **reproduced** on a second run with the already-answered shards reused (wesep 8 reused/2 attempts, plantuml 2 reused/2 attempts): deterministic, not a flake.
- The model really was invoked: `transport=model`, `modelBinding.state=bound` (`model:report-synthesizer:<argv digest>`), per-call `servedModel=v4.1flash`, real usage (wesep first run `actual=175,865` tokens), each workspace's OWN `report-synthesizer` role (no peer profile was modified).
- Nothing was published and nothing moved: no analyzer artifact on a refused run, no kind pointer moved, all three claims `latest.json` byte-identical before/after, the selected task/goal files unchanged.
- Scope/protection: the whole 3,959-task Quay store was **not** launched — its plan is refused by name (`plan-unbuildable: the shard needs 2,105,373 token(s) but the budget allows 60,000`). The shipping DEFAULT budget also binds on wesep: the late-bound reduce needs 147,658 tokens and is refused (`request-envelope-exceeded`), so the three evaluations declare ONE accepted budget (500k/32k, inside the role's 917k window) with a per-evaluation `budgetDecision`.
- `node scripts/analysis/domain-history-real-evaluation.mjs --check` → **exit 1**, `56 pass / 1 fail / 1 not-evaluated`, the one fail being `REQUIRED-ARMS` ("the principal-requested-corpus arm is not PUBLISHED … the real-small-project arm is not PUBLISHED"), the not-evaluated being `CONTROL-CITATION-MISMATCH` (nothing published ⇒ no citation to forge ⇒ reported as not-evaluated, never a hollow pass).
- `bash scripts/test.sh plugin/test/domain-history-evaluation-checker.test.mjs` → **16/16 pass, exit 0** (private complete positive control passes; absent/malformed/swapped evidence, replay-only, preimplementation, altered scope, citation mismatch, moved source store, empty sample review and a deleted artifact are each rejected or not-evaluated by name; `--inject-control-failure replay-only` turns the criterion red; tests 13–16 pin the attribution detector: a contradicted claim ⇒ model-error, a carried edge with `→` ⇒ validator-defect + parse cause, an unreadable refusal ⇒ not-evaluated, a recorded attribution that disagrees ⇒ rejected).
- Evidence document: `docs/evidence/domain-history-real-evaluation.json` (+ `.md`), with per-evaluation bundles under each project's `.quay/domain-history-evaluation/<id>-<stamp>/` and the shipping run/shard/snapshot carriers under `.quay/reports/`.

### Re-verification 2026-12-30, third worker round (branch `task/gap-domain-history-real-project-evaluation`)

Re-verified end-to-end in the task worktree merged with develop `adf0e6ca7` (every develop delta since the previous round is a task-file/goal-file commit). Nothing in the verdict moved:

| command | exit | reading |
|---|---|---|
| `node --no-warnings --experimental-strip-types plugin/scripts/registry-bare-filename-scan.ts --check --root <wt>` | `0` | `PASS: … 11 referenced script(s) + 1099 extra-kind ref(s); … none in dead set (after=15)` |
| `bash scripts/test.sh --for-task gap-domain-history-real-project-evaluation --allow-thin` | `0` | scoped gate green; `plugin/test/domain-history-evaluation-checker.test.mjs` is among the resolved tests and reads `tests 16 / pass 16 / fail 0` |
| `node --no-warnings --experimental-strip-types plugin/scripts/anti-drift-touches-check.ts --task … --merge-target develop` | `0` | `ANTI-DRIFT OK: 6 actual file(s), all within declared Touches (7 glob(s))` |
| `node scripts/analysis/domain-history-real-evaluation.mjs --check` | **`1`** | `FAIL 56 pass / 1 fail / 1 not-evaluated`; fail = `REQUIRED-ARMS` (`wesep-js:refused-real-run[answer-unlabelled-member]`, `plantuml-js:refused-real-run[answer-missing-ref]`); not-evaluated = `CONTROL-CITATION-MISMATCH` (`NO-PUBLISHED-REPORT` — nothing is published, so there is no citation to forge; ⛔ never a hollow pass) |

- The attribution re-derives unchanged: `quay-cohort/REFUSAL-ATTRIBUTION` still judges **VALIDATOR-DEFECT** («the frozen material carries what the refusal says it does not; … the refused value separates its endpoints with "→" — a separator the shipping codec does not parse»), while `wesep-js` and `plantuml-js` remain **model-error**.
- The shipped defect is still present on today's develop at `packages/quay/src/semantic/domain-history/task-codec.ts:839` (`basisValue.value.split("->")`, no `→` arm) — and `grep -l task-codec.ts tasks/*.md` returns only two tasks, **both `done`**, so **no open task owns the fix**.
- **AC disposition, verified one by one.** AC1 / AC2 / AC3 — **not satisfied**: each names `--check` exiting 0, and it honestly exits 1; a refused run is not a published evaluation, so no tick is possible without fabricating the very pass this task exists to prevent. AC4 — **satisfied**, re-run this round through `scripts/test.sh` (16/16).
- **DoD disposition.** DoD3 — **satisfied** this round: the checker tests run only through `scripts/test.sh`, declare `// @test-group engine` + `node:test` + private fixtures, call no live model or build (they invoke the read-only checker and `report status|show|validate|capabilities|query`), `--check` writes nothing (its one injection flag `--inject-control-failure` only *disables* a control, i.e. can only make the criterion red), and the evidence document now states the source-complete / evaluated / released separation explicitly (commit `45e9c867d`). DoD1 — **not satisfied**: its 「independent sample review decisions」 clause needs a published report to have samples, and the recorded review says so by name («no report was published … so there was no per-item semantic reading to sample»). DoD2 — **not satisfied**: the required arms do not pass.

### Round 4 (worker, 2026-12-30T19:2xZ): first evaluation AFTER the offline repair — still refused, now purely model-side

The offline Q8 repair landed (`gap-domain-history-q8-offline-readiness`, done) and this round RE-RAN the real evaluation through the public CLI on all three declared corpora. Zero-model preflight at 19:20:47Z (wesep 36 tasks → 10 shards / 191,194 est; plantuml 72 → 19 / 340,321; quay-cohort 10 → 4 / 131,005; GOAL-9xx 104 → 27 / 450,115 plan; whole 3,973-task store REFUSED by name at 2,113,876 vs the shipping 60,000). The four offline-readiness legs passed in this tree before any paid launch.

| evaluation | run | calls | tokens | refusal | raw-byte reading | attribution |
|---|---|---|---|---|---|---|
| quay-cohort | rep-20261230T192314Z-af67f2 | 4 | 169,238 | `answer-truncated` | JSON.parse fails; brace depth 2 at end (malformed, not cut off) | not derivable (reply-side) |
| wesep-js | rep-20261230T192641Z-01f85e | 4 | 134,096 | `answer-missing-ref` | cites section `Rhf`, which the frozen row does not carry (it carries 裁定记录 etc.) | **model-error**, derived |
| plantuml-js | rep-20261230T192847Z-a67bc5 | 2 | 40,540 | `answer-shape-invalid` | `development.evidence` missing; evidence placed at task level | not derivable (reply-side) |

- **The round-1 validator defect is GONE.** The `→`/`->` edge parser change is in the code that ran. ⚠️ This round's runs never reached the synthesis pass, so the fix is not corroborated by a live reply — it is witnessed offline (CODEC-GROUNDED leg), and the round-1 validator-defect entry is kept as history for the code that produced it.
- **Retrying cannot help**: every second attempt returned byte-identical bytes with identical tokens in 0.78–1.09 s against the first attempt's 15–69 s. The retry policy was honoured once and stopped.
- **Nothing published**: no `analyzer-report.json` in any run dir, no kind pointer names a refused run, all three claims `latest.json` byte-identical.
- **`--check` → exit 1**, `102 pass / 1 fail / 3 not-evaluated`; the fail is `REQUIRED-ARMS`, the not-evaluated are the two reply-side attributions and `CONTROL-CITATION-MISMATCH` (nothing published ⇒ no citation to forge).
- **One criterion change, declared**: `<ev>/RUN-REFUSED` now accepts a RETAINED attempt carrier as the raw-reply source (a refusal on the FIRST shard leaves the cache empty while the bytes are retained). An empty cache with no carrier is still a named failure. Witness 16/16 green.
- **AC1–AC3 / DoD1–DoD2 remain unchecked.** The criterion they name exits 1; a refused run is not a published evaluation.

### Round 5 (worker, 2026-12-31): re-verified, and the two `REQUIRED-ARMS` refusals re-derived by a SECOND route — no mis-attribution found

Merged develop `15abf04c7` (delta = task/goal files only), re-ran the criterion, and re-derived the two refusals that hold `REQUIRED-ARMS` red **from the retained raw bytes, the shipping codec source and the prompt text the model was actually given** — a route the generating round did not use. Round 1 is why this second route is worth running: exactly one of three refusals there had been mis-attributed.

| command | exit | reading |
|---|---|---|
| `node scripts/analysis/domain-history-real-evaluation.mjs --check` | `1` | `102 pass / 1 fail / 3 not-evaluated`; fail = `REQUIRED-ARMS` (wesep-js + plantuml-js not PUBLISHED); not-evaluated = the two reply-side attributions + `CONTROL-CITATION-MISMATCH` (`NO-PUBLISHED-REPORT`) |
| `bash scripts/test.sh --for-task gap-domain-history-real-project-evaluation --allow-thin` | `0` | scoped gate green; `plugin/test/domain-history-evaluation-checker.test.mjs` is among the resolved tests (⚠️ the first attempt exited `3` `PREBUILT_DIST_STALE` — the merged-in Q8 sources are newer than the copied dist; rebuilt dist inside the worktree, gitignored, then green) |
| `bash scripts/test.sh plugin/test/domain-history-evaluation-checker.test.mjs` | `0` | `tests 16 / pass 16 / fail 0` |
| `node --no-warnings --experimental-strip-types plugin/scripts/registry-bare-filename-scan.ts --check --root <wt>` | `0` | `PASS: … 11 referenced script(s) + 1100 extra-kind ref(s); … none in dead set (after=15)` |
| `node --no-warnings --experimental-strip-types plugin/scripts/anti-drift-touches-check.ts --task … --merge-target develop` | `0` | `ANTI-DRIFT OK: 3 actual file(s), all within declared Touches (7 glob(s))` |

The re-derivation (written up in `docs/evidence/domain-history-real-evaluation.md` §9):

- **`wesep-js` `answer-missing-ref`** — the reply cites section `Rhf`, and elsewhere `拟用正文（提案，不应用）`, against a task whose actual headings are `裁定记录` and `裁定记录（提案，不适用）`: one invented label, one near-miss paraphrase of a real one ⇒ **label hallucination**, reply-side.
- **`plantuml-js` `answer-shape-invalid`** — the reply emits the prompt's three `development` string fields verbatim (`expectation` / `interpretation` / `currentBoundary`) and hoists `evidence` to **task level**. The prompt states the nested placement explicitly (`task-prompts.ts`, the unit ANSWER SHAPE block prints `development.evidence` as `[{taskId, section, excerptHash}]`), so 「the prompt never said where evidence goes」 is **not** an available explanation ⇒ reply-side.
- **`quay-cohort` `answer-truncated`** — the retained bytes (10,798 chars; re-hashing `rawText` reproduces the recorded `rawHash`) end in a deliberate closing run yet never reach depth 0 (final depth **2**) and `JSON.parse` dies at offset 4804 ⇒ an **unbalanced** reply, which is exactly the arm the codec reserves for it (`parseReply`: `scanStructure.closedAt === null && first === "{"`). ⛔ not a capture defect, ⛔ not an output-cap cut (a cut does not end at a closing sequence). Attempt 2 is byte-identical ⇒ reply-side.
- **Negative result, recorded as one**: unlike round 1, this second route found **no** mis-attribution. The round-4 attribution table stands unchanged. The residual blocker is unchanged in kind — it is a model-compliance question with an owner, not a worker-repairable red.
- **AC / DoD disposition, re-verified one by one.** AC1 / AC2 / AC3 — **not satisfied** (each names `--check` exiting 0; it exits 1). AC4 — **satisfied** (16/16 through `scripts/test.sh` this round). DoD1 / DoD2 — **not satisfied** (no published report ⇒ no samples; the required arms do not pass). DoD3 — **satisfied**.

## Blocker / why this task stays UNFINISHED

AC1–AC3 require `--check` to exit 0 on **published** real-model evaluations, and it honestly exits 1: the configured model's replies are refused by the shipping validator on all three declared corpora. A refused run is recorded as a real-model evaluation with a named outcome and IS verified (real invocations, the exact code, its attribution against the frozen rows, no publication, answered shards intact) — but it is **not** a published evaluation, so it cannot satisfy a real-run arm. Declaring it a pass would be the "missing evidence declared a pass" this task forbids.

The three refusals are **two different blockers**:

1. **`quay-cohort` — a PRODUCT DEFECT with a named, cheap fix (not this task's write set).** The codec's `dependency-edge` basis parser accepts ASCII `->` only and reports an unparseable value as 「the frozen corpus carries no dependency edge」, i.e. a parse failure disguised as a corpus fact. Fix = accept `→` (or any `\s*(->|→)\s*`) **or** give an unparseable basis its own refusal code. It belongs to the synthesis codec's own task; `packages/**` is outside this task's `## Touches`, and changing it would invalidate the implementation boundary this evidence is pinned to.
2. **`wesep-js` + `plantuml-js` — model-compliance failures.** The configured model assigns a label and cites a section the frozen rows do not carry. Nothing in this evaluation can make that model comply.

To close this task, one of these must happen (each is a change of definition or of the product, not something this executor may declare):

1. the analyzer's prompts/decoding are changed so the configured model's replies comply with the frozen material — **and** the `→` parse defect above is fixed (product change, with its own acceptance); or
2. a model that complies with the frozen-only rule is configured for the evaluation and recorded as the declared producer (a producer choice for the owner, not one this executor makes after seeing which model passes); or
3. the owner re-scopes the AC to accept a named refusal as the terminal evaluation outcome.

Re-run recipe once one holds: `node scripts/analysis/domain-history-real-evaluation-produce.mjs --only <id>` (writes a new bundle under the project's runtime dir), then rebuild `docs/evidence/domain-history-real-evaluation.json` from the bundles and re-run `--check`.

**2026-12-30 — third worker round: re-verified, still blocked, and not a worker-repairable red.** The dispatch note for this round read 「续做只需验证并勾选 AC」. **That premise does not hold for AC1–AC3**: the criterion they name honestly exits 1, so ticking them would manufacture the pass this task forbids. The round's real output is the re-verification above plus a now-explicit claim separation in the evidence document; the branch's scoped gate, bare-filename scan, anti-drift Touches check and AC4 test are all green, so the only thing standing between this branch and a landable state is the product/definition decision named above. **Recommended disposition: park this task `needs-human`** (resume prerequisites = the three options, verbatim). Also note: the `→` codec defect has **no open task** to fix it, so option 1 currently has no owner either.

**2026-12-30 — fourth worker round: the offline repair is done, the evaluation was re-run for real, and it is STILL not a worker-repairable red.** Six real-model evaluations across two rounds, zero publications. What is left is ONE question with an owner: the configured model does not comply with the frozen-only citation / answer-shape contract (three DIFFERENT model-side defects this round), and this executor may not switch models or re-scope the AC. Resume prerequisites (unchanged, now sharper): (1) configure and record a model that complies — an owner decision; or (2) simplify the prompts/answer shape so the configured model can comply (product change, outside this task's write scope); or (3) re-scope the AC to accept a named refusal as the terminal evaluation outcome — an owner decision. The re-run recipe (`--only <id>` then rebuild the evidence and re-run `--check`) is unchanged.

**2026-12-31 — fifth worker round: same dispatch premise, same honest answer, and now the refusals re-derived by a second route.** The dispatch again read 「续做只需验证并勾选 AC」. AC1–AC3 were re-checked one by one and **cannot be ticked**: `--check` exits 1 because nothing was ever published. What this round adds is a second, independent derivation of the two `REQUIRED-ARMS` refusals (raw bytes + codec source + the prompt text the model was given), which came back **reply-side for both** — no mis-attribution this time, so the attribution table is confirmed rather than corrected. One consequence is worth carrying to the owner: for `plantuml-js` the prompt *does* state the nested `development.evidence` placement and the model followed the schema's three sibling fields while hoisting `evidence` one level, so resume option 2 would have to reduce **answer-shape complexity**, not add instructions. **Disposition unchanged: park `needs-human`**; the three options above are the resume prerequisites.

## Dark-axis record (ADR-007)

- 该轴仍暗,理由:本轮只在 scripts/analysis/ 下新增一个只读判定脚本、一个执行脚本、一个归因判定模块与一个 node:test 见证文件（外加证据文档），没有改动 packages/ 的任何源文件，因此没有产生新的包依赖边或重复实现可供 L_D/L_G 测量；架构读数与上一轮（gap-domain-history-public-query-evidence）相同。归因模块被 checker 与见证文件同时 import，不是第二套实现。（第五轮只追加证据文档 §9 的一节文字，同样未新增任何模块或依赖边。）

## Touches

- scripts/analysis/domain-history-real-evaluation.mjs (new)
- scripts/analysis/domain-history-real-evaluation-produce.mjs (new)
- scripts/analysis/domain-history-refusal-attribution.mjs (new)
- docs/evidence/domain-history-real-evaluation.json (new)
- docs/evidence/domain-history-real-evaluation.md (new)
- plugin/test/domain-history-evaluation-checker.test.mjs (new)
- tasks/gap-domain-history-real-project-evaluation.md

## Filing boundary

Initially todo, parent null, strict same-store dependency. Filing does not execute a model. The user approved this later evaluation stage; the assigned executor must still honor existing configured execution protections and preserve all unavailable evidence as unfinished.

## Blocker

**2026-12-30T12:35:37.573Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 2/7，剩余未勾 5）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：9d78160d-4653-4423-8cc1-0c927cde8ea3

## Needs-Human

**执行 2026-12-30T12:35:37.893Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）
- 失败步/判词：AC 未全勾（checked 2/7，剩余未勾 5）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：9d78160d-4653-4423-8cc1-0c927cde8ea3

## Human-authorized conditional Q8 re-evaluation — 2026-12-30

The human directly requested: “请在 GOAL-932 下按机制查重后创建修复任务，覆盖 Q8 暴露的 codec、raw 持久化、validate kind 路由和完整 facts 输入四项：先确认任务 ID 空闲再写入，写后用 task_get 核查；先离线修复并回归，再重新花费模型费用；有条件地恢复 Q8，做新一轮有界真实评估。” This authorizes re-authoring for a conditional new evaluation, not a finding that prior failures passed. The original refusals, attribution, source bindings, cached accepted replies, paid runtime evidence, Blocker/Needs-Human history and all AC/DoD wording/checkboxes are retained. The five remaining unchecked AC/DoD entries do not become true through recovery.

The offline repair is carried by a concrete same-store dependency. Returning this task to todo arms the ordinary promotion path ONLY after that repair is done; it does not directly set ready, start a worker/driver, initiate a model, approve an unknown budget, change a profile or complete this task. Promotion, worker preflight, real execution, independent sample review and final evidence remain distinct. If the offline dependency or zero-model scope/cost/configuration preflight is unsatisfied, paid execution must not occur. There is no dependency on the release task and no relaxation of its required successful evaluation prerequisite.

<!-- dedup-ref --> Traceability: gap-domain-history-q8-offline-readiness is the hard offline dependency declared in top-level depends_on, alongside the preserved gap-domain-history-public-query-evidence dependency. The offline repair must actually complete before this conditional evaluation can become author-to-ready eligible; offline readiness does not satisfy any of this task's real-evaluation AC/DoD.

## Needs-Human

**执行 2026-12-31 — 第六轮：需要人类裁定（owner decision required）**

- 阻碍原因：AC1–AC3 都要求 `node scripts/analysis/domain-history-real-evaluation.mjs --check` 在**已发布**的真实模型评估之上退出 0，而它在三个已声明语料上一律诚实地退出 `1`（`102 pass / 1 fail / 3 not-evaluated`，fail = `REQUIRED-ARMS`；`CONTROL-CITATION-MISMATCH` 因没有任何已发布报告而报 not-evaluated，⛔ 不是空过）。本轮复核确认：本任务发现过的**唯一 validator 缺陷**——codec 的 `dependency-edge` 只认 ASCII `->`、把解析失败说成「语料没有这条边」——已由 Q8 离线修复（commit `02fa6f37a`，`packages/quay/src/semantic/domain-history/task-codec.ts:735-746` 的 `DEPENDENCY_EDGE_ARROWS = ["->", "→"]`）永久修好，且 `git show develop:...task-codec.ts | grep -c DEPENDENCY_EDGE_ARROWS` = `2`，develop 上仍在；**因此剩余的三个拒绝全部在回复侧**（`wesep-js` = `model-error`，由归因仪器从冻结行重算；`plantuml-js` 与 `quay-cohort` = 直接读原始字节判定的回复侧，见证据文档 §9）。本执行器既不能在看到哪个模型通过之后再挑模型，也不能改 `packages/**`（会破坏本证据钉住的实现边界），更不能改写自己的 AC——所以这条红不是本轮能修的。
- 恢复前置（三选一，即本任务 Blocker 段的原文三条）：(1) 配置并记录一个遵守 frozen-only 引用/答案形状契约的模型（owner 决定）；(2) 简化答案形状，使当前配置的模型能遵守（产品改动，须有自己的验收；`task-prompts.ts` + codec）；(3) 由 owner 重新界定 AC1–AC3，接受具名拒绝作为终态评估结果。
- 选项 (2) 目前**没有 owner**（可核读数）：`grep -ln "answer-shape|answer shape|task-prompts\.ts" tasks/*.md` 命中 6 个任务文件，其中 5 个是 `status: done`（goal-commit-attempt-facts、production-execution-binding、q8-offline-readiness、task-theme-synthesis、routine-architecture-analysis-god-package-semantic-domain-history-354-entities），第 6 个就是本任务——所以走这条要先有人（人/manager）立案，再谈派发。
- 恢复后执行（recipe 不变）：`node scripts/analysis/domain-history-real-evaluation-produce.mjs --only <id>` 产生新 bundle → 从 bundle 重建 `docs/evidence/domain-history-real-evaluation.json` → 重跑 `--check`。
- 本轮读数（全部在本任务 worktree 内、已合并 develop `59225aa74` 后取得）：`--check` exit `1`（`102 pass / 1 fail / 3 not-evaluated`）；`bash scripts/test.sh --for-task … --allow-thin` exit `0`（含 `early-import-graph-check`、delta bare-filename scan、test-isolation 基线、`tmp-root-telemetry … leaked=0`）；`bash scripts/test.sh plugin/test/domain-history-evaluation-checker.test.mjs` `tests 16 / pass 16 / fail 0`；`registry-bare-filename-scan.ts --check` exit `0`（`… none in dead set (after=15)`）；`anti-drift-touches-check.ts --merge-target develop` exit `0`（`3 actual file(s), all within declared Touches (7 glob(s))`）。
- AC/DoD 处置（逐条）：AC1 / AC2 / AC3 — **未满足**，不得勾（它们各自要求 `--check` 退出 0，而它诚实退出 1；具名拒绝不是已发布评估）。AC4 — **已勾且本轮重跑为绿**。DoD1 / DoD2 — **未满足**（无已发布报告 ⇒ 无样本可独立复核；required arms 不通过）。DoD3 — **已勾**。
- 本轮**没有**发起任何模型调用（既有的第二次尝试已证明同一 shard 的第二次回复与第一次逐字节相同，重试不可能改变结果），因此没有新增花费。
- 保留（⛔ 不删）：分支 `task/gap-domain-history-real-project-evaluation`、worktree、三个语料的冻结快照、每次拒绝的 raw bytes 与 attribution、以及 `docs/evidence/domain-history-real-evaluation.md` §10（本轮书面记录）。

## Human-authorized compact-answer route — 2026-12-31

The human directly requested: “按推荐路线走：先立答案契约简化任务，再离线回归、小型实测、完整 Q8、最后 Q9。” This is NEEDS-REAUTHOR for conditional full re-evaluation after new product and pilot evidence, not a finding that the current failed evaluations passed and not permission to pick a model after observing success. Preserve the unchanged original AC/DoD wording and checkbox state (AC4 and DoD3 only checked), all original Plan/history/Blocker/Needs-Human/refusal attribution and paid raw evidence, metadata, goal binding, and previous dependencies.

<!-- dedup-ref --> The concrete sequence is gap-domain-history-compact-answer-contract (implementation + zero-model offline regression), then gap-domain-history-compact-answer-pilot (bounded actual model compliance), then THIS full gap-domain-history-real-project-evaluation, then the unchanged gap-domain-history-release-standalone-verification. The first two are hard top-level dependencies of this task alongside its prior prerequisites; no prerequisite points backwards to this task and no cross-repository ID is introduced. Returning this task to todo arms only the ordinary post-prerequisite promotion path, never a direct ready/done transition or immediate paid invocation. No recovery or driver action is performed by this text alone; fresh ABI CAS and state/readback record the actual administrative action.

2026-12-31 clarification: the sixth-round statement that answer-shape option (2) has no owner is HISTORICAL and is now superseded by the registered owners gap-domain-history-compact-answer-contract and gap-domain-history-compact-answer-pilot. Their acceptance is distinct from full Q8 and does not activate or achieve AC-1108.

## Round 7 (2026-12-31, seventh worker round): full Q8 executed under the compact contract — one NEW product defect, one model error, still no publication

The dispatch again read 「续做只需验证并勾选 AC」. AC1–AC3 still **cannot** be ticked: `--check` honestly exits 1, its ONLY failing arm being `REQUIRED-ARMS`. What changed is that this round **actually executed the full Q8 stage** (the step the human's route named after the passed pilot), and its blocker is no longer purely model-side.

**Prerequisites verified before any spend**: `gap-domain-history-compact-answer-contract` done + `gap-domain-history-compact-answer-pilot` done (45 pass / 0 fail on three workspaces). The shipping per-run factory builds the LEGACY contract and the public CLI has no protocol flag, so the producer now DECLARES the compact protocol axis (`answerProtocol: "compact"`) and mints the run through the same runtime entry points the CLI's `report run` calls; every READ is the public CLI verbatim. New checker arm `<ev>/PROTOCOL` re-reads the manifest's cache identity and fails an undeclared/mislabelled contract.

| evaluation | corpus | tasks → shards | outcome | calls / tokens |
|---|---|---|---|---|
| `quay-cohort` | the 10 declared GOAL-932 roots | 10 → 4 | **refused** `answer-ref-reassigned` | 3 / 144,428 |
| `plantuml-js` | all 72 tasks | 72 → 19 | **refused** `answer-unknown-ref` | 14 / 445,760 |
| `wesep-js` | all 39 current tasks | 39 → 11 | **preflight only, NOT launched** (see below) | 0 |
| `quay-larger-plan` | the 104-task GOAL-9xx cohort | 104 → 27 | **plan only** | 0 |

Whole 3,985-task store NOT launched: `plan-unbuildable: the shard needs 2562232 token(s) but the budget allows 60000`.

- **`quay-cohort` — a NEW PRODUCT DEFECT (validator), re-derived.** `RC.verifySectionEntry` resolves a catalog section by `heading` with `find()`. The task `gap-domain-history-real-project-evaluation` carries **two** `## Needs-Human` sections, so the catalog prints two tokens (`s688440-27`, `s688440-29`) and the second can **never** re-derive — the refusal reports that lookup ambiguity as 「the mapping was changed after the prompt was printed」 (硬规则 3b). The model picked a REAL token of a REAL section. Proven mechanically by a NEW arm `<ev>/REF-ADDRESSABILITY`, which runs the shipping resolver over every duplicate-heading group in the FROZEN corpus (`1/2 tokens resolve`), with `plantuml-js` (0 groups) as the discrimination control. The defect lives in `packages/quay/src/semantic/domain-history/reference-catalog.ts` — `packages/**` is outside this task's Touches, so it was **not fixed here**.
- **`plantuml-js` — a MODEL error, re-derived.** At shard `u012` the catalog printed `sf41e72-01` … `sf41e72-28`; the reply cited `sf41e72-32`, absent from both the catalog and the regenerated prompt bytes (0 hits). 12 of 19 shards had already been accepted; attempt 2 was byte-identical, so retrying cannot help.
- **`wesep-js` was deliberately NOT launched**: it carries a task with three `## Needs-Human` headings (`gap-target-activity-gate-calibration`), so it is exposed to the same defect, and with `quay-cohort` already refused no outcome could turn the criterion green this round. Its principal-corpus arm stays **unproven, not refuted**; ~251k tokens were not spent to confirm a defect already proven.
- **Producer fix (in Touches)**: a refused run used to crash the producer before it wrote a bundle; it now records a `refused-real-run` bundle (paid calls, retained raw bytes, named code). A new zero-model `--record-run <runId>` mode recorded the quay-cohort run **without paying again** (`--record-run rep-20261231T064200Z-3d03c9`, modelCalls 0).
- **Criterion / tests this round**: `node scripts/analysis/domain-history-real-evaluation.mjs --check` → exit `1`, **144 pass / 1 fail / 5 not-evaluated** (the fail is `REQUIRED-ARMS`; the not-evaluated are the four compact-refusal attributions the assertion detector does not parse, and `CONTROL-CITATION-MISMATCH` — ⛔ never a hollow pass). `bash scripts/test.sh plugin/test/domain-history-evaluation-checker.test.mjs` → **16/16 pass, exit 0** (witness extended for the new arms and the widened implementation pin).
- **AC/DoD, one by one**: AC1/AC2/AC3 **not satisfied** (each names `--check` exit 0; it exits 1; a refused run is not a published evaluation). AC4 **satisfied** (16/16 through `scripts/test.sh`). DoD1/DoD2 **not satisfied** (no published report ⇒ no semantic samples; required arms do not pass). DoD3 **satisfied**.
- **Resume prerequisites are now narrower and concrete**: (i) the duplicate-heading addressability defect must be fixed in `reference-catalog.ts` (a product change with its own acceptance — it currently has **no owner task**; `packages/**` is outside this task); (ii) the configured model must stop minting out-of-catalog ids on at least one refusal-free pass — or the answer contract must be simplified further; (iii) alternatively the owner re-scopes AC1–AC3. Options (i)+(ii) are prerequisites for a re-run; option (iii) is an owner decision.

## Needs-Human

**执行 2026-12-31 — 第七轮：仍是 needs-human，但阻碍已从「模型不合规」缩小为一个具名产品缺陷 + 一个模型缺陷**

- 阻碍原因：AC1–AC3 要求 `--check` 在**已发布**评估之上退出 0，本轮如实退出 `1`（`144 pass / 1 fail / 5 not-evaluated`，唯一 fail = `REQUIRED-ARMS`）。本轮是**首次真正执行完整 Q8 阶段**（紧凑答案契约下的全语料真实评估），两个付费运行的拒绝**不是同一类**：
- `quay-cohort` = **validator 缺陷（新生效的产品缺陷）**：`RC.verifySectionEntry` 按 heading 用 `find()` 解析 section，而本任务体带**两个** `## Needs-Human` 段 ⇒ 第二个 token（`s688440-29`）永远无法 re-derive，拒绝却报成「映射被改过」。新判据臂 `<ev>/REF-ADDRESSABILITY` 在冻结语料上直接跑 shipping 解析器复现（1/2 可解析），`plantuml-js`（0 组重复）为判别对照。缺陷在 `packages/quay/src/semantic/domain-history/reference-catalog.ts`——`packages/**` 不在本任务 Touches 内，本轮**未修**，且该修复**目前没有 owner 任务**。
- `plantuml-js` = **model-error**：shard `u012` 的目录只印到 `sf41e72-28`，回复引用 `sf41e72-32`（目录与 prompt 字节中均 0 命中），19 个 shard 已接受 12 个后失败；第二次尝试与第一次逐字节相同。
- `wesep-js` **本轮未启动**（它含一个带三个 `## Needs-Human` 段的任务，暴露于同一缺陷；且 `quay-cohort` 已因该缺陷拒绝 ⇒ 再跑不可能让判据转绿），因此主语料臂是**未证明**，不是被驳回。
- 恢复前置（更新后）：(i) 修 `reference-catalog.ts` 的重复 heading 可寻址性（产品改动，需自己的验收与 owner）；(ii) 让当前配置模型不再构造目录外 id，或进一步简化答案形状；(iii) 由 owner 重新界定 AC1–AC3。另：紧凑协议目前**无法从公开 CLI 选择**（shipping 工厂只造 legacy，`analyzerAdaptersFromEnv` 只造 replay registry），本任务以生产者声明协议轴 + 同一 runtime 入口点执行——这一产品面缺口本身也需要一个 owner 决定。
- 本轮花费（已发生的实测读数）：17 次模型调用 / 590,188 actual tokens（`quay-cohort` 3 次 / 144,428；`plantuml-js` 14 次 / 445,760），全部为**真实模型调用**，无一次被记成发布。
- 保留（⛔ 不删）：分支、worktree、四个语料的冻结快照（含本轮 06:39 零模型 preflight）、每个拒绝的 raw bytes 与 retained attempts、`docs/evidence/domain-history-real-evaluation.md` §11。

- 该轴仍暗,理由:第七轮只改 scripts/analysis/ 下的 checker 与 producer、plugin/test 的见证文件和证据文档（新增一个只读判据臂与一个零模型记录模式），未改动 packages/ 任何源文件，因此没有新增包依赖边或重复实现可供 L_D/L_G 测量；本轮发现的重复 heading 缺陷是 packages/ 内的既有缺陷，按 Touches 边界不修，不影响本任务的架构读数。

## Round 8 (2026-12-31, eighth worker round): the two unattributed refusals become CHECKS — disposition unchanged

The dispatch again read 「续做只需验证并勾选 AC」. AC1–AC3 still cannot be ticked: `--check` honestly exits 1 and its only failing arm is still `REQUIRED-ARMS`. **No model call was made and no evidence was regenerated this round.**

Round 7's own record admits the limitation: the assertion detector did not parse the compact `catalog token` / `answer-unknown-ref` shapes, so `REFUSAL-ATTRIBUTION` reported not-evaluated for those refusals. This round closed it:

- `domain-history-refusal-attribution.mjs` gained a `catalog-token` assertion kind and reads both refusal shapes; the verdict is derived against a catalog **rebuilt from the same frozen rows** (shipping `CA.unitCatalogOf` + `RC.verifySectionEntry`) and handed in by the criterion — never read back off the record.
- The cause is compared by **mechanism class**, so an ambiguous lookup and a parse/separator defect cannot pass as each other.
- A token is called the model's invention **only when the rebuild printed a sibling under the same tag**; a tag the rebuild never reproduced is `CATALOG-TAG-ABSENT` (not-evaluated). A zero count is a reading only once the predicate fired on a known-present sample.

| arm | round 7 | round 8 |
|---|---|---|
| `quay-cohort` `answer-ref-reassigned` (`s688440-29`) | NOT-EVALUATED | **PASS — validator-defect** (ambiguous by-heading lookup) |
| `plantuml-js` `answer-unknown-ref` (`sf41e72-32`) | NOT-EVALUATED | **PASS — model-error** (id never printed) |

Criterion: `144 pass / 1 fail / 5 not-evaluated` → **`146 pass / 1 fail / 3 not-evaluated`**, exit still `1`. The same refusal shape now yields **opposite** verdicts from the corpus alone — the detector discriminates rather than rubber-stamps. The remaining not-evaluated are the two reply-**shape** refusals (`answer-shape-invalid`, `answer-truncated`, which need the raw reply bytes this module deliberately does not read) and `CONTROL-CITATION-MISMATCH` (nothing published).

Witness: `bash scripts/test.sh plugin/test/domain-history-evaluation-checker.test.mjs` → **18/18 pass** (tests 17–18 added: an addressed token under a duplicated heading ⇒ validator-defect; an unprinted token with a printed sibling ⇒ model-error; a missed tag ⇒ not-evaluated; a present-but-unresolvable unique heading ⇒ not-evaluated).

**AC/DoD disposition, unchanged and re-verified one by one**: AC1 / AC2 / AC3 — **not satisfied** (`--check` exits 1; a refused run is not a published evaluation). AC4 — **satisfied** (18/18 through `scripts/test.sh`). DoD1 / DoD2 — **not satisfied**. DoD3 — **satisfied**.

**Resume prerequisites unchanged** (round 7's three options): (i) fix the duplicate-heading addressability defect in `packages/quay/src/semantic/domain-history/reference-catalog.ts` — still present at `task.sections.find(...)`, **still no owner task**, and `packages/**` is outside this task's Touches; (ii) the configured model must stop minting out-of-catalog ids, or the answer contract simplified further; (iii) the owner re-scopes AC1–AC3. **Disposition: still park `needs-human`.**

## Needs-Human

**执行 2026-12-31T08:21:08.213Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）
- 失败步/判词：AC 未全勾（checked 2/7，剩余未勾 5）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：b9603a45-ce4c-49e6-a560-97f7df8c7b95

## Round-9 handoff — the two repairs this stage was blocked on, and the terms of the re-run (2026-12-31)

The human approved this exact sequence: finish the duplicate-heading repair, add **one bounded corrective retry per shard for reference/format refusals only** as a product change with its own acceptance, and then re-run the full Q8 stage — explicitly **not** as a hidden retry inside this evaluation task.

| prerequisite | state at this writing |
|---|---|
| `gap-domain-history-duplicate-heading-addressability` | **done**; resolver change landed as `fd6e910ee` (`verifySectionEntry` + legacy `resolveRef` now match the bound occurrence's span/hash inside duplicate-heading groups). Independently re-verified by the coordinator on the SAME frozen corpus this task refused: the repeated `## Needs-Human` group went from `1/2` to **`2/2`** resolvable, while a drifted span/hash still refuses. The catalog BINDING is untouched, so printed prompt bytes and the catalog digest are unchanged and already-accepted shards stay valid cache hits. |
| `gap-domain-history-corrective-retry-on-refusal` | **declared dependency of this task**; must be `done` before any new paid campaign. It replaces the blind re-ask with ONE repair attempt for reference/format refusals, inside the run's EXISTING `retries` budget, and never for semantic/factual refusals. |

**Re-run terms (all mandatory):**

1. **No launch before the retry task is `done`.** A green offline repair is not paid-run evidence.
2. **Zero-model preflight first**, under the identity actually shipped at that moment (prompt/codec/catalog digests recorded, not assumed): exact current selected IDs/exclusions and fact coverage per corpus, derived shard counts, per-shard input/output estimates, declared `retries >= 1` (the repair attempt comes out of that budget — do NOT widen context/output/corpus, and do not raise `retries` beyond what the existing declaration already allows), configured protection, and the resolved producer identity.
3. **Order: `quay-cohort` (10 tasks / 4 shards) → `plantuml-js` (72 / 19) → `wesep-js` (current all-tasks, principal).** Smallest and previously product-blocked first; the principal corpus last so it is not spent before the two cheap signals are read.
4. **Stop on a genuine failure.** One repair attempt per shard is the entire allowance. If the same shard is refused twice, record the second refusal and the repair-note bytes and STOP — that reading (model vs answer contract) is an owner decision, not another campaign.
5. **Record the repair.** Every repaired shard carries its lineage (refusal code, subject, note hash, both attempt prompt hashes, each attempt's own usage). The artifact/manifest must make the repair visible; nothing may be presented as a first-attempt acceptance.
6. **Criterion stays honest.** `--check` exits 0 only on genuinely published, publicly validated reports with complete raw replay and an INDEPENDENT semantic review. Refused/plan-only readings stay named non-results; `CONTROL-CITATION-MISMATCH` stays not-evaluated when nothing is published.
7. **AC/DoD are ticked only by their own evidence**, one by one. This handoff ticks nothing.
8. **Unchanged:** model/provider/profile/configuration, the accepted-budget semantics, other-kind `latest.json` pointers, the three source project stores, and Q9's acceptance (which still requires this task's genuine success).

**Exact `--relaunch-reason` text for the next campaign** (names both repairs and their identities):

```
two product repairs this stage was blocked on have landed:
(1) duplicate-heading addressability — the shipping resolver now re-derives a catalog token
against the OCCURRENCE it was bound to (span+hash), not the first section carrying that heading,
so the repeated '## Needs-Human' group in gap-domain-history-real-project-evaluation resolves
2/2 on the unchanged frozen corpus; the catalog binding and printed prompt bytes are unchanged,
so already-accepted shards remain valid cache hits;
(2) one bounded corrective retry per shard for reference/format refusals only (answer-unknown-ref,
answer-foreign-ref, answer-ref-kind-mismatch, answer-fact-unbound-task, answer-malformed-json,
answer-not-an-object), inside the run's existing retries budget, carrying a deterministic note
with the refusal and the shard's own printed token ranges; semantic/factual refusals are never
repaired. This campaign therefore measures the model rather than a rule it could not state or a
citation address the runtime could not resolve.
```

No campaign has been launched by this handoff; the driver remains blocked on the declared dependency.

## Needs-Human

**执行 2026-12-31T10:27Z — 第九轮首次付费运行的读数与一项成本裁定（⛔ 不是再派一个 worker 能解决）**

- 运行 `rep-20261231T102225Z-52c050`（quay-cohort，10 任务）**失败**：`answer-relation-drift` —— 全局合成把 unit `u002-3ea385ed3f5a` 的关系 `precedes|forward|…|…` 连 NOTE 一起改写，而契约要求原样搬运。**这是模型保真度（复制自己上一轮的答案）问题，不是语料事实问题。**
- **花费结构（实测，不是估算）**：5 次调用 / **484,004** tokens。其中单元 shard 各 48–60k；**合成两次各 159,288 tokens，且第二次是盲重试**（`answer-relation-drift` 不在新的 REPAIRABLE 六码表里 ⇒ 第二次请求字节相同、拒绝相同）——**即约 159k 是纯浪费**。
- 本轮 corpus 的单次成本比第七轮（144k / 3 调用）高约 3.3×，原因是 cohort 内任务体自身变长（多个任务的 `## Needs-Human`/轮次记录持续追加）。
- 按第九轮 handoff 的条款，遇到真实失败应停下并交由 owner 裁定，因此**不继续自动重跑**：若原样重派，下一轮会在同一语料上重复同一拒绝与同一开销。

**恢复前置（需人裁定其一或多项）**

1. **把纠正式重试与 `retries` 解耦**：现在 `retries: 0` 会连修复机会一起关掉，而 `retries: 1` 又为非可修复拒绝白白再花一次。建议改为「`retries` 只控制盲重试；每个 shard 至多一次修复尝试独立存在」。此改动会**显著降低失败成本**（本例省 ~159k）。
2. **把 `answer-relation-drift` / `answer-omitted-relation` 纳入可修复类**（保真类：注记只要求「原样搬运 unit uN 的该条关系」，内容来自模型自己已产出的 unit 答案，不泄露语料）。这是对已批准「仅解析类」边界的**扩展**，须 owner 同意。
3. **限定单次评估的语料内容预算**（例如每任务仅冻结摘要 + 限量小节），以压住 150k/次的合成输入；这会改变 corpus 语义，须单独验收。
4. 或改模型／重新界定 AC（owner 决定）。

- 已保留：该运行的 run.json、5 份 attempt 原始字节与谱系、冻结快照；未发布、未移动任何 latest。
- 本轮没有勾选任何 AC/DoD；未改模型/配置/预算。

## 第 10 轮：用现管线重跑（2026-12-31 决定，取代第 9 轮停放时的四条待选）

第 9 轮停放时我列过四条恢复路线（解耦重试/扩可修复族/限语料预算/换模型或改 AC）。第 10 轮不选任何一条，因为取证否掉了它们的共同前提：**保留的证据是旧代码产出的，它不能推断现管线会在哪里失败。**

### 为什么原证据不能再用

`node scripts/analysis/domain-history-real-evaluation.mjs --check` 当前读数 55 pass / 2 fail / 1 not-evaluated，两条 FAIL 是：

- `IMPLEMENTATION` — 证据记录 `promptVersion=quay-domain-history-task-prompt/v3`，本树 ship 的是 v8；分析器源码 digest 由 `aa2faf55…` 变为 `5cd71f53…`；producer 自身 digest 亦变。**即：三条拒绝全部由不同代码产出。**
- `REQUIRED-ARMS` — wesep-js 拒于 `answer-unlabelled-member`、plantuml-js 拒于 `answer-missing-ref`，两者都还没有一个 PUBLISHED 的真实运行。

三条拒绝的逐字归因（证据文档自带，非本轮新判）：

| 评估 | 拒绝码 | 归因 | 现状 |
|---|---|---|---|
| quay-cohort | `answer-theme-basis-mismatch`（`… → …` 分隔符） | **validator-defect** | 已由 `gap-domain-history-compact-theme-basis-idiom` 修（两种箭头拼法均已声明） |
| wesep-js | `answer-unlabelled-member`（成员声称 `gap:goal-ac-evidence-carrier`，冻结行只有 `["gap"]`） | model-error | 根因判定为 prompt 的 ANSWER SHAPE 教了"分配标签"的写法，已由 `gap-domain-history-synthesis-shape-teaches-unrefusable-spelling` 修为子集语义 |
| plantuml-js | `answer-missing-ref`（给一个 Finding 形状的任务引用了 `## Proposal`） | model-error | 同族形状/引用缺陷，同上轮已落的重复标题可寻址 + 本轮形状修复 |

### 本轮路线（已执行，不再请示）

1. 修复产品缺陷（已完成并各自带见证）：纠正式重试的分类边界（语义拒绝不再盲重问；保真类可修复）、合成形状与校验器一致（v8）。
2. `--dry-plan` 零模型调用预检三项：wesep 42 tasks/12 shards/estimate 236,602；plantuml 72/19/340,321；quay-larger 104/27/449,374。
3. 由小到大跑真实运行：wesep-js → plantuml-js → quay-cohort（含 larger plan 臂），每项跑完立刻用 checker 复核；任一项拒答即停，**不重试、不补勾**，把该次的拒绝字节作为归因输入。
4. 独立语义复核（supported/adverse/unresolved 三类样本 + 冻结证据链接），复核者与执行者分离。
5. 更新 `docs/evidence/domain-history-real-evaluation.json` 的实现 digest 与四条 evaluation，再跑 `--check` 至 0 fail；`REQUIRED-ARMS` 全部 PUBLISHED 方可勾 AC1–AC3。

### 成本口径（如实记账）

第 9 轮单次 quay-cohort 已花 484,004 tokens 且失败，其中 159,288 花在字节相同的盲重问上。本轮换来的改变是：盲重问被机制性移除；保真类拒绝可经一次带注记的修复；形状不再教一种会被拒的写法。三项真实运行的 dry-plan 估算合计约 1,026,297 tokens，另加可能的修复调用。**若某项在首个 synthesis 调用即被拒，成本停在该次已花的调用上，不会再有整轮重掷。**

### 不在本轮范围

- 不改模型。
- 不放松任何判据（`answer-missing-ref` / `answer-unlabelled-member` 仍是拒绝，只是不再教人写出它们）。
- 不动 Cloudpit，不做无关服务重启，不改任务/目标存储以外的任何状态。

## 执行中：manager 直接执行第 10 轮（非人工阻塞）

本任务此刻 `needs-human` **不是因为缺人来决定什么**，而是因为它是生命周期里唯一的**不可派发**状态。

事实链（2026-12-31 12:2xZ 实测）：manager 为把本任务从"第 9 轮停放"拉回执行，用合法后退边 `needs-human → todo` 退回；**数步之内 promotion-driver 把它机械晋升回 `ready`**（`todo → ready` 的 dod 门自动通过，因为四个工件齐备）。而 `ready` 是**可派发态**：worker-driver 会在下一 tick 派发一个 worker 来执行本任务。此刻 manager 正在同一任务上直接跑付费真实评估（`wesep-js`，`--launch`，run `rep-20261231T123401Z-4f7907`）。两个执行者同时跑同一评估＝同一份付费调用被花两次，且两份 evidence 互相覆盖。

所以先停放在 `needs-human`，理由记在这里：**防止并发执行者**。评估与复核完成后，本任务会带着真实读数回到 `ready`/`done`，届时该状态才重新有意义。

⚠️ 这是机制缺口，记下来备立任务：**生命周期没有"由非 driver 执行者在做"这一态** —— `todo` 会在分钟级被自动晋升回 `ready`，于是"我想自己做完、别派发"这件事在现有状态集里**不可表达**，只能借用 `needs-human`。⛔ 不要因此把 `needs-human` 读成"有人在等人工决定"。

## 第 10 轮实测结果（2026-12-31，未通过——如实记录）

### 三项真实运行全部 PUBLISHED

| 评估 | 协议 | 调用 | tokens | 结果 |
|---|---|---|---|---|
| quay-cohort | compact v8→v9 | 4 | ~130k | succeeded，`reportValidated:true` |
| wesep-js | compact v9 | 15 | 567,433 | succeeded（45 tasks / 13 shards） |
| plantuml-js | compact v9 | 22 | 894,993 | succeeded（72 tasks / 19 shards） |

这是本 program 首次让三项都产出真实发布报告。此前所有运行都停在 v4 协议或构建期拒绝上。

### 独立语义复核找到了校验器抓不到的错

| 报告 | 样本 | supported | adverse |
|---|---|---|---|
| quay-cohort（v9） | 29 | 25 | 4 |
| wesep-js（v9） | 25 | 22 | 3 |
| plantuml-js（v9） | 17 | 11 | 6 |
| quay-cohort（v10 重跑） | 34 | 25 | 9 |

**共同机制：模型对「只给它看了一部分」的材料下总体结论。** 三个变体，均有实测偏移：

1. 节选窗口 `TASK_SECTION_EXCERPT_CHARS = 600`——被否定的子句在 788 字符那节的**第 637 字符**、在 1535 字符那节的**第 1087 字符**；报告挂的是整节引用，所以引用看起来完整而读数停在 600。
2. 事实打印上限 `FACT_PRINT_LIMIT = 24`（`recordCount` 同时印着）——模型数印出的行报成总数。
3. **无任务关联的事实对所有层不可见**（`links: []` 的 7 条 release 记录）：plantuml 报告因此断言"冻结事实中没有任何发布事件、包版本"。

### 已修并验证的部分

- v10 规则（禁止从有界视角断言不存在 / 禁止数样本）⇒ 重审确认**变体 2 消失、计数全对**。
- 内部一致性注记（`answer-theme-basis-mismatch` 可修复）⇒ 重审确认**主题 labels/members 矛盾消失**。
- 完整修复链（拒绝分类、v8 形状、compact 可达、v9 units token、catalog 覆盖+零成本覆盖判据、形式类注记）均已带见证提交，串行等待 fan-in。

### 仍然不通过的原因（本轮未解决）

- **变体 1 仍出现**（4 条）：规则写在 prompt 里，模型仍然从 600 字符前缀推断计数（"two HARD RED runs"实为一次、"Both AC are ticked"实为五条）。
- **`depends_on` 方向颠倒 9 条里 3 条**：反向违约自身 note 与冻结 `dependsOn` 字段；校验器只验引用可解析与 hash，不验方向。
- **两条最伤的**："冻结 attempt 行里没有失败原因"——而事实投影**从不打印**`process.failureReason` / `fanIn.reason`，被引用的行里恰恰写着失败原因。这是变体 3 在事实侧的实例。

### 结论：本任务**不通过**，且不得以「三项 PUBLISHED」代替

AC3 要求独立复核的样本支持本评估。复核给出的 adverse 是具名的、可复算的。按本任务的 AC/DoD 定义，**发布不等于正确**，因此保持 `needs-human`，不勾 AC1–AC3。

### 剩余工作（下一轮起点，不是结论）

1. 让「投影未打印的字段」可被问到：attempt 事实需带 `process.failureReason` / `fanIn.reason`，或报告必须声明该项目不可judge。
2. `depends_on` 方向与冻结 `dependsOn` 的一致性需要一个真判据（现有校验器不验方向）。
3. 节选窗口的推断问题：规则无效，需要机制（令模型无法从截断前缀得出计数，或令计数类断言必须引用 `recordCount` 而拒绝其它来源）。

## 判据更正记录（2026-12-31）

**旧的四条 AC（逐字保留）：**

- [ ] `node scripts/analysis/domain-history-real-evaluation.mjs --check` exits 0 on source-produced postimplementation real-model runs, with a real small project, principal wesep requested-corpus proof and larger Quay representative evaluation/plan. Evidence declares exact current selected roots/IDs/hash/exclusions, scope changes from the original 32-task request, display-only windows, preflight estimate/configured protection and genuine model invocation provenance.
- [ ] `node scripts/analysis/domain-history-real-evaluation.mjs --check` exits 0 after checking public plan/run/status/show/query/evidence/validate outputs, complete raw reply replay, preserved other-kind latest and unchanged source task/goal stores. A replay-only or preimplementation receipt cannot satisfy the real-run arm.
- [ ] `node scripts/analysis/domain-history-real-evaluation.mjs --check` exits 0 only with independently reviewed supported/adverse/unresolved semantic samples and frozen evidence links, not hashes alone. Missing/misleading references are rejected by shipping validation, model judgments remain distinct from mechanical facts, all required fact families have honest coverage and required correctness defects remain nonpass.
- [x] `bash scripts/test.sh plugin/test/domain-history-evaluation-checker.test.mjs` exits 0 with nonzero tests; checker rejects absent/malformed/swapped evidence, fake model-origin/preimplementation/replay-only runs, altered scope and semantic/citation mismatches, while a complete well-formed private positive control passes. This test result alone is not live evaluation evidence.

**为什么改（四条，逐条对应）：**

1. **AC1–AC3 原是同一条命令 exit 0 说了三遍。** 三条判据指向同一个聚合读数，失败无法归属（实测读数是 `55 pass / 2 fail / 1 not-evaluated`，AC 文本却没说它要哪几个臂）；反过来，checker 若有一个恒真臂，三条会同时变绿。改为**点名臂**，一条臂组一条 AC。
2. **决定性那一句没有定义。** 「required correctness defects remain nonpass」里"required"由谁定、按什么标准，全文没有。第 10 轮实测有 22 条具名 adverse，它们算不算 required 无规则可依——于是本任务**既不能被诚实判通过，也不能被诚实判失败**。改为：**具名 adverse = 可执行的缺陷**，必须修并重跑，或者由报告自己具名披露；门槛不因 adverse 而下调，任务也不再因为"有 adverse"而无限站住。
3. **可机械核的断言被交给了人判断。** 第 10 轮 22 条 adverse 里，计数错误、`depends_on` 方向颠倒（9 条 3 条）、"该行没有失败原因"（行里写着 `failureReason`）**全部可由冻结语料机械复算**。把这类交给抽样复核，是低级手段（20–34 样本、不可复现、换人可能不同结论）；真正需要判断的只剩主题语义。改为：机械可核的必须有**具名判据 + 负控制**。
4. **"larger Quay" 那一臂允许只交 plan。** AC1 原文字面是 "evaluation/plan"，于是三项"真实评估"里可以有一项根本没跑模型却仍满足条件。改为：**plan-only 不能计入评估臂**。

**顺序上的一处自我更正：** "adverse 多少算过"这个门槛，我是在**看到结果之后**才提出来的。方法上那无效——门槛必须先写死再跑。本节的 ≥20 与 adverse=0 追溯生效：它适用于**下一次**运行，而不是用来解释已经跑过的四次复核。

## 判据政策（2027-01-01 采纳，取代「adverse 一律为 0」）

**取舍：结构化 0 容错；散文不追 0，靠缩小散文面降错；无法结构化的改为声明只读前缀或显式披露。**

依据是实测，不是偏好：

| 证据 | 读数 |
|---|---|
| 结构化claim（引用/方向/成员/状态/机械开放项）整件检查 | **约 450 次检查 0 错** |
| 散文claim（explanation/note/reason）按种类抽样 | **约 16–20% 有 adverse**（最新一跑 5/32） |
| 今天加进 prompt 的 4 条抑制散文错误的规则 | **对目标缺陷无可测效果**（v11 里同类仍在） |
| 三项判据/投影改动（方向判据、attempt 原因投影、散文 token 判据） | **各自整类消失**（9/9 方向正确；2 条"无原因"消失；编造 token 被拒） |

⇒ 结论：**用结构换准确率，不是用字数换准确率。**

本任务此前的 AC2 要求"所有 adverse = 0"，在此政策下**不可达且会永久阻塞**；改为按类别分治：结构化必须为 0，散文必须**披露并归属**。这不是放松——结构化那一半被**加严**了（新增 counts/scope 两类零容错判据与 prefixes 声明判据）。

## Round 11 (2027-01-02, eleventh round): the compact contract's own traps are gone — ONE evaluation PUBLISHED and independently reviewed; two corpora named their next defect and it is filed

**Published for the first time under the corrected contract**: `rep-20270101T160821Z-640c67` (quay-cohort, 10 tasks / 4 shards) — `phase: succeeded`, 4 model calls, `replayed 0/4`, `reportValidated: true`, ~220k tokens, and **zero repair attempts** (all three unit shards and the reduce answered first time).

**Nine paid refusals became named, fixed, witnessed traps** (branch `task/gap-domain-history-counts-drop-refs`, task `gap-domain-history-counts-drop-refs`):
`counts` 的 `refs: []` 二义性（删字段，v15）· 引号占位符被抄成 `"42"`（裸 JSON，v14）· `refs` 先 kind 校验后解析 · count 判据按全语料而非「被问到的任务」（codec v5）· `scope[].subject` 写 prompt 自己印的 `taskId` 被判「invented」（codec v6 接受印过的 `taskId`）· `{ref}` 少一键被判 shape（codec v6 = 裸 token）· 组装期 `unknown-field …readPrefix`（契约闭合集缺该字段）· reduce 表头不打印 `excerptTruncated` 使规则不可判（prompt v16）· 修复注记教了被判据拒绝的写法（新增 `declaration` 注记）。

**The published report was reviewed by an INDEPENDENT reviewer** (fresh context, read-only), 41 stratified items: 26 structured / 15 prose, **38 supported / 3 adverse / 0 unresolved**.
- STRUCTURED adverse ×2 — **the same defect**: `omitted` was computed as `factAmount − mergedList.length`, and the merged list also carries non-fact items, so the report claimed 「20 omitted」 where 30 fact-derived rows were dropped and 「33」 where 49 were. The declaration `truncated` was honest; the NUMBER beside it was not. **Fixed** (`collectionOfCapped(items, available, publishedFactDerived)` + ARM 5 with the measured 90/60/10 shape and a complete-collection negative control), commit `535b3b72f6`. ⇒ this published report does NOT satisfy the structured-adverse-zero AC; it must be re-published and re-reviewed.
- PROSE adverse ×1 — one open item attributes its requirement to the wrong section (substance right). To be recorded as a named limitation of the re-run.
- Everything else verified at scale: 291/291 task spans re-derive byte-exactly (`body.slice == excerpt`, sha256 == rawHash), 900/900 fact rawHash, 40/40 section contentHash, 10/10 statuses from `develop@0a697f6`, **9/9 `depends_on` directions correct** (the round-10 「3 of 9 inverted」 is gone), 60/60 `readPrefix` declarations with exact lengths and 0 unfounded.

**The other two corpora named their next defect** (both fixed, both need a re-run):
- `plantuml-js` `rep-20270101T161729Z-8d0558` — 9 calls, 6 units through (u004 repaired fine), died on `answer-fact-unbound-task` **after** its repair: the repair note for that code describes a DIFFERENT defect (「cite a token this prompt printed」, which the reply had done). Root cause: the fact's own declared `taskIds` did not name the claimed task. Fixed with a fifth note kind `association`.
- `wesep-js` `rep-20270101T161808Z-4a8448` — 13 calls, 8 units through (three repairs succeeded), died on `answer-truncated` **twice with the identical 40,366-token bytes**: the per-shard output cap is `outputReserveTokens ÷ shardCount` = 2,000, while `outputReserveTokens` is a PER-CALL quantity. Filed as `gap-domain-history-shard-output-cap-divides-by-shard-count` (todo) with the measured readings, the three judgement surfaces a fix must move (two `ENVELOPE-*` arms, their `.mjs` criterion, and `plan-unbuildable`'s capacity comparison), and the `requestEnvelopeProblem` never-truncate discipline that must be reconciled first. ⛔ A half-done version of that fix was written and REVERTED rather than shipped unverified.

**Current readings** (worktree `gap-domain-history-counts-drop-refs`, family + layering): `bash scripts/test.sh --test-concurrency=1 plugin/test/domain-history-*.test.mjs` → 288 tests / 288 pass / 0 fail; `node --test packages/quay/test/domain-history-layering.test.mjs` → 8/8.

**What remains for THIS task** (⛔ none of it is a waiver):
1. `gap-domain-history-shard-output-cap-divides-by-shard-count` lands ⇒ wesep-js can run.
2. Re-publish all three evaluations under the fixed contract; the quay-cohort re-run is REQUIRED by the structured-adverse-zero AC (the current published report has 2).
3. Re-review each published report independently (≥20 stratified items) and record the prose limitations.
4. `docs/evidence/domain-history-real-evaluation.json` rebuilt from the new bundles; `node scripts/analysis/domain-history-real-evaluation.mjs --check` green — it currently FAILs `REQUIRED-ARMS` (wesep-js / plantuml-js are still refused runs), `PRESERVED-OTHER-KIND-LATEST` (stale recorded after-reading), and the per-evaluation arms still read the OLD refusal blocks.
5. Land the branch: the checker must run against `develop`, which does not yet carry these fixes. Landing vehicle: task `gap-domain-history-counts-drop-refs` (mechanical fan-in by the driver; ⛔ no hand-ff).

**Q9 stays `todo`**: its release arm needs Q8 green AND a human-named publishing destination.

## 判据更正记录（2027-01-02）：AC4(b) 由「回复必须声明」改为「解码器自动标注」

**原作废的判据**：a citation to a section longer than `TASK_SECTION_EXCERPT_CHARS` must declare that only the prefix was read, and the report prints that qualifier.

**为什么作废（实测，不是偏好）**：prompt 把 section 印成前 600 字符，而「哪一段被截断」是解码器精确知道、回复看不见的事实。要求回复声明，等于把答案压在一个它在打印摘要里无法分辨的阈值上（612 与 600 无法区分）。三次付费 run 逐条读数：

| run | unit | 读数 | 形态 |
|---|---|---|---|
| `rep-20270101T173416Z-b9bd17` | u003 | 48,820 + 4,529 tokens | 先对 592 字符（放得下）的 section 声明 → `answer-prefix-declaration-unfounded`；修完又在 612 字符的 section 上漏声明 → `answer-truncated-citation-undeclared` |
| `rep-20270101T161808Z-4a8448` | u003 | 57,822 tokens | 对放得下的 section 声明 |
| `rep-20270101T173215Z-eeb1bf` | u002 | 25,141 tokens | 同上，且前一次为 `answer-malformed-json` |

**现判据（更强的那一半保留）**：边界由解码器按冻结长度自动标注，两个拒绝码 `answer-truncated-citation-undeclared` / `answer-prefix-declaration-unfounded` 退役；**报告仍必须打印该 qualifier**（`PrefixReading{shownChars, sectionChars}` 已在契约闭合集内并有自己的校验：`sectionChars > shownChars`，否则 `prefix-declaration-unfounded` 拒收）。⛔ 这不是放宽：原先判据的两半里，被去掉的是「要求回复计算它看不见的数字」，保留并被加强的是「报告必须披露边界」。

**见证**：`plugin/test/domain-history-truncated-citation.test.mjs` 臂 1/2/3（`BOUNDARY-IS-COMPUTED` / `DECLARATION-IS-IGNORED` / `SHORT-SECTION-CARRIES-NO-BOUNDARY`），负控制实测：把「未声明⇒接受并标注」改回「未声明⇒拒绝」⇒ 臂 1 红（`plugin/test` 5 条里 2 红），恢复后 5/5 绿。
