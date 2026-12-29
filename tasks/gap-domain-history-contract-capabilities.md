---
id: gap-domain-history-contract-capabilities
title: Domain-history versioned lossless domain contract and zero-model capabilities
status: ready
labels:
  - gap
  - domain-history
  - contract
parent: null
children: []
extra:
  schema: execution
  acceptance: bash scripts/test.sh plugin/test/domain-history-contract.test.mjs &&
    node scripts/analysis/domain-history-contract.mjs --check
depends_on: []
goal_ac: AC-1101
---
## Proposal

Deliver the versioned, lossless Quay domain-history contract and a zero-model, machine-readable capability probe for GOAL-932 / AC-1101. Quay independently owns task/goal/commit/event/attempt analysis. Cloudpit depends on Quay ONE WAY and may locally join its own sessions; Quay must not depend on Cloudpit services, profiles, UI, callbacks or session content. Opaque scope-qualified session references are permitted. The whole immutable domain report is authoritative; a PEC graph is an optional derivative and must never gate report publication.

<!-- dedup-ref --> Related completed records PEC-001, PEC-010 and PEC-013 describe audits/projection/consumer acceptance, not a lossless Quay-owned domain report generator. Keep their records and GOAL-923/929/931 untouched. GOAL-920 remains active with its existing obligations; this work does not silently reduce them. Granularity: separate contract deliverable with independent executable acceptance; ABI body overlap searches found no open peer on the verified CLI/report anchors. The parent performs the separate root-file granularity instrument pass.

## Plan

1. Add packages/quay/src/semantic/domain-history/contract.ts as the single schema/type/runtime-validation authority, plus capabilities.ts and a minimal registry.ts leaf. Use the existing report runtime with claims and domain analyzers, suggested new kind domain-history, an independent schema/cache/latest namespace and unchanged old claims default. Register narrowly scoped fact-source/analyzer implementations outside the central contract; unknown or duplicate registration and unknown kind must be named refusals. Do not introduce a general plugin framework.
2. Specify schema/producer version, workspace scope, analysis/run identity and sourceHash, declared corpus roots/closure/all-tasks selection versus display window, taskSemantics, many-label themes and members, first-class relations/developments/openItems, mechanical comparison and multiple evidence references. Relations retain original kind, direction, source refs and evidence; do not encode domain structure in claims strings. Distinguish report-local identities from stable subjects and unresolved lineage.
3. Make per-source coverage explicit: absent, unsupported, unimported, truncated, evaluated-zero and evaluated nonzero cannot collapse. Record field-level source authority, event/observed/generated clocks, interval basis separately from date precision, open intervals and observedThrough. Define safe workspace-scoped evidence locators, raw-span/content/excerpt hash semantics and cursor binding to scope/analysis/report hash/query snapshot. This defines the contract; subsequent tasks implement collectors and queries.
4. Expose `quay report capabilities --json` through the existing CLI, backed by the same capability function, without initializing a run, spawning a model or modifying a latest pointer. Declare implemented versus planned/unsupported operations honestly; Q1 cannot advertise future collectors as evaluated. Reject an unknown requested kind loudly. Publish shareable schema/capabilities/representative fixtures and a checked human reference, without consumer task IDs or UI DTOs.
5. Create one concrete fixture bundle plugin/test/fixtures/domain-history-contract.json, including old plantuml relations omitted versus explicit empty, a 16-theme multilabel report, claims-only unsupported domain reading, original relation kinds/directions, multiple refs, unresolved identities, clock/basis distinctions and invalid cross-scope/cursor/hash inputs. Deidentify replay data when necessary and retain provenance. Documentation examples must be validated by the real module.
6. Own scripts/analysis/domain-history-contract.mjs. `--check` imports the shipping contract and capability implementation, validates schema/doc/fixture consistency and real dispatch outcomes; exit 0 only when these actual checks pass. Missing/malformed/unreadable implementation or evidence yields named fail/not-evaluated with nonzero exit, never a stub green, file-existence check or borrowed old PEC verdict.
7. Resolve the task-introduced integration regressions recorded below within the original backward-compatibility and invariant obligations, not as new business ACs. Preserve legacy report verb/usage guarantees while adding capabilities. Replace the private plain-object guard by reuse of `packages/quay/src/kernel/plain-record.ts`; do not whitelist the duplicate or loosen the kernel guard. For shared `mechanical | model | proposed` vocabulary, first use an existing suitable neutral shared leaf if available; otherwise a bounded migration to `packages/quay/src/semantic/evidence-types.ts` is permitted, not a required new framework. Keep the old public PEC constant available through re-export from its existing graph-contract module rather than a duplicate literal; domain-history must not import a PEC product/integration dependency. Make the PEC scanner detect real declarations and top-level graph fields structurally at code positions, distinguishing nested metadata, comments and strings, with positive and negative controls. Do not special-case-exclude the new domain file or delete assertions. Keeping the legacy PEC regression green is Q1 anti-rollback, not a requirement to implement PEC ingestion or product integration.

## Acceptance Criteria

- [x] `bash scripts/test.sh plugin/test/domain-history-contract.test.mjs` exits 0 with nonzero executed test count; positive and negative cases exercise the shipping validator for all fields/states in Plan 2-3 and the representative fixture bundle, including absent relations != evaluated-zero and lossless 16-theme multilabel round-trip.
- [x] `bash scripts/test.sh plugin/test/domain-history-contract.test.mjs` exits 0; capability subprocess tests call the public zero-model CLI, compare machine fields to the contract, assert zero model/launcher calls and no run/latest writes, and reject unknown kind by a named nonzero error.
- [x] `bash scripts/test.sh plugin/test/domain-history-contract.test.mjs` exits 0; registered external leaf analyzer/fact-source dispatch succeeds without a central conditional edit, while duplicate/unknown/malformed registration refuses. Anti-rollback tests pin legacy claims schema/default/latest behavior and ensure domain capabilities do not claim unimplemented coverage.
- [x] `node scripts/analysis/domain-history-contract.mjs --check` exits 0 after importing the actual implementation and validating schema, fixtures and documentation together; malformed/cross-scope/hash/cursor and removed-implementation negative controls produce named nonpass, not false zero data.

## Definition of Done

- [x] Operate the shipping capability command and validator, retain exact commands, code revision, stdout and exit codes in task Evidence, and rerun the criterion against the final implementation. This task establishes contract correctness, not real model quality or release completion.
- [x] Positive/negative fixture arms, capability no-side-effect arm, registry dispatch arm and legacy claims anti-rollback arms actually pass through scripts/test.sh. Tests use node:test and a declared test group, isolated configured workspaces, no live models and no nested builds.
- [x] The criterion and reference share the shipping semantic contract and cannot pass on file presence alone; source registration remains a narrow seam. Do not modify old completed task/goal records, Cloudpit files or global provider status policy. Record relevant dependency-direction checks or honestly unmeasured architecture axes.

## Evidence

### Q1 continuation (2026-12-30, refutation response) — FINAL for this task

Implementation revision `47eb7a58a` (+ `5a46cd5ab`, the probe vocabulary pin), merged with `develop`
at `3795c1832` and again at `0d405cfb7` once develop advanced to `0c7db0134` (the final tree);
branch `task/gap-domain-history-contract-capabilities`; worktree
`/home/yale/work/quay-worktrees/gap-domain-history-contract-capabilities`; Node v24.21.0.
Contract v2: `quay-domain-history-report/v2` · `quay-domain-history-contract/v2` ·
`quay-domain-history-producer/v2` · capability probe `quay-report-capabilities/v2` (the pinned
runtime is an UNPUBLISHED candidate, so the versions were advanced with the shape rather than
carrying a known-lossy v1 forward).

`scripts/test.sh` consumes prebuilt dist and refuses a stale bundle, so dist was rebuilt INSIDE this
worktree (`node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs
&& bash plugin/scripts/sync-vendor.sh --sync-dist` ⇒ exit 0) — a real build step in a private
worktree, never a build inside a test. `node_modules/.bin/tsc --noEmit -p tsconfig.json` ⇒ 0 errors.
Both AC commands were re-run AFTER BOTH develop merges, on the final tree (`0d405cfb7`). Commits after that point are task-body-only writes (Evidence/checkbox
prose); the tree under test — code, fixture, docs, criterion — is unchanged by them.

The three refuted scenarios are now POSITIVE arms of the shipping validator, not workarounds:
1. `source-read-failure-state` → SOURCE_STATES now separates THREE groups: UNEVALUATED (`absent`,
   `unsupported`, `unimported`, `read-failed`, `rotation`; `recordCount` MUST be null + a named
   diagnostic), PARTIAL (`truncated`) and EVALUATED. Fixture case
   `coverage-read-failed-and-rotation` carries a REGISTERED collector that ran and was refused
   (`EACCES reading .quay/worker-attempts.jsonl`) plus a rotated-out event window. Negative
   controls: a refusal reporting `recordCount: 0` ⇒ `coverage-state-mismatch`; evidence citing a
   source that was never read ⇒ `evidence-cites-unread-source`; relabelling the refusal as
   `absent` yields a DIFFERENT document (the test arm compares the canonical bytes).
2. `truncated-discards-known-items` → `truncated` is a PARTIAL reading: the items actually read are
   KEPT, coverage keeps the RETAINED `recordCount` (3) and states `omitted` (4), and the collection
   keeps its 3 themes with `omitted: 2`. Fixture case `truncated-retains-known-items`. Negative
   controls: truncation with no omission ⇒ `truncated-without-omission`; a partial reading
   relabelled `evaluated-zero` ⇒ `collection-state-mismatch`; an UNREAD collection carrying items
   ⇒ `collection-state-mismatch`.
3. `semantic-payload-provenance-unrepresentable` → every semantic item now carries `evidenceType`
   (`mechanical | model | proposed`) + `provenance` (`producerId`, `sourceKind`, `rawReplyHash`),
   and the payload lives in NAMED fields: theme `title`/`summary`, relation `note`, development
   `explanation`, open-item `question`/`reason`/`category`/`status`. A model item binds the
   COMPLETE raw reply by sha256 and must CITE it (a span whose `rawHash` equals `rawReplyHash` and
   whose `excerpt` carries the reply text), so the payload is replayable byte-for-byte. Fixture case
   `representative-thsr-model-payload`. Negative controls: unknown authority ⇒
   `evidence-type-unknown`; a mechanical item binding a reply ⇒ `provenance-mismatch`; a model
   theme naming nothing ⇒ `theme-payload-missing`; a model item whose reply is not cited ⇒
   `raw-reply-not-cited`; model payload in a `modelCalls: 0` report ⇒
   `model-provenance-without-model-calls`; a dropped payload slot ⇒ `missing-field`.

Commands and readings (worktree above, final tree):
- `bash scripts/test.sh plugin/test/domain-history-contract.test.mjs` ⇒ **exit 0**,
  `ℹ tests 18 / ℹ pass 18 / ℹ fail 0 / ℹ skipped 0` (was 17). The fixture arm evaluates all
  **28** committed cases (report=21, capabilities=2, cursor=5; was 18) and each `invalid` case must
  be refused with the EXACT code it names. New arm: "honest read-failure, partial truncation and the
  full THSR payload are representable, and cannot be faked" — it validates the three cases, asserts
  the retained items/counts and every payload field, checks the raw-reply binding by recomputing
  sha256 of the cited excerpt, round-trips the payload byte-identically, and requires each of the six
  forgeries to earn its named refusal. The capability subprocess arm also compares
  `contract.evidenceTypes` to the contract module.
- `node scripts/analysis/domain-history-contract.mjs --check` ⇒ **exit 0**,
  `8 pass · 0 fail · 0 not-evaluated` (was 7 arms): IMPORT, SURFACE (`{}` refused with 13 named
  codes; a minimal valid probe accepted), FIXTURE (28 cases; 16 themes / 24 labels / 7 multilabel;
  absent≠empty bytes `ea6a39d3…` vs `6f083b36…`), **REFUTATION** (21 checks: the three scenarios as
  positives + 6 forgeries refused), DOCS (the report example is accepted and the capabilities
  example EQUALS the shipping document), CAPABILITIES, NEGATIVE (5 controls + 6 cursor outcomes),
  ANTIROLLBACK (legacy claims contract unchanged; 3 domain modules with 5 import declarations, none
  reaching `report/report-service`, the model host or `plugin/`, checked positionally).

The criterion shares the shipping semantic contract: it imports the shipping modules, re-evaluates
the committed fixture, and its DOCS arm validates the reference's own examples — it cannot pass on
file presence. Registration is still a narrow seam (map lookup, no central conditional); the
shipping registry registers no collector.

Architecture axes (ADR-007) — readings taken on the merged revision `3795c1832` via archguard MCP
(`archguard_analyze`, scope `packages/quay/src/semantic/domain-history`, staleness=fresh):
- L_D archguard: cycles=0 (class-level cycle detection over 83 entities / 270 relations in the 3 modules)
- L_G archguard: entities=83 interfaces=43 functions=40 relations=270 (call=55 dependency=51 composition=40); package-level graph is NOT available for TypeScript (`packageGraphKind=none`), so the package-level reading of that axis remains unmeasured rather than assumed clean
- dependency direction: the domain contract/registry/capabilities modules import only `kernel/sha256`
  and `semantic/semantic-fingerprint`; no edge to the report service, the model host or `plugin/**`
  (the criterion's ANTIROLLBACK arm re-checks this positionally on every run).

Not claimed by this task: no collector is implemented (every family still reads `unimported`;
`read-failed` / `rotation` / `truncated` are representable READINGS, not collectors), no
domain-history generator exists (`run`/`publish` advertised `unsupported`), and nothing here
speaks to model quality, release or installation. The fixture is ~520 KiB because every invalid arm
must be a complete document the shipping validator can judge; its provenance block records that the
sample is de-identified, the model reply is synthetic text, and no consumer ids or UI DTOs are carried.

### Historical: the first candidate (`09d29bff7`) — superseded by the Q1 continuation above

Final revision `09d29bff7` (merge of `develop` into `d25de16f3`; the contract first landed at `d3bb12aa3`,
and `d25de16f3` added the `tsc` narrowing fixes) on branch `task/gap-domain-history-contract-capabilities`;
Node v24.21.0; worktree `/home/yale/work/quay-worktrees/gap-domain-history-contract-capabilities`.
`scripts/test.sh` consumes prebuilt dist and refuses a stale bundle, so dist was rebuilt INSIDE this
worktree (`node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs
&& bash plugin/scripts/sync-vendor.sh --sync-dist` ⇒ exit 0) — a real build step in a private worktree,
not a build inside any test. `node_modules/.bin/tsc --noEmit -p tsconfig.json` ⇒ 0 errors on the final tree.
Both AC commands were re-run AFTER the develop merge on this final tree.

AC-1/AC-2/AC-3 — `bash scripts/test.sh plugin/test/domain-history-contract.test.mjs` ⇒ **exit 0**,
`ℹ tests 17 / ℹ pass 17 / ℹ fail 0 / ℹ skipped 0` (nonzero executed count). Arms and what each measured:
- fixture: 18 committed cases evaluated by the shipping evaluator — report=11, capabilities=2, cursor=5;
  each `invalid` case must be refused with the EXACT code it names (a wrong-reason refusal fails).
- lossless: representative report has 16 themes / 24 labels (7 multilabel, incl. a 3-label member);
  canonical → parse → canonical is byte-identical, labels and member label sets step-by-step equal.
- absent vs evaluated-zero: the two cases canonicalise to different bytes (`b443abed…` vs `f27940d1…`)
  and relabelling one into the other is refused (`collection-state-mismatch`).
- six-state vocabulary: every state accepted in its own shape, and refused in every other
  (coverage count rules, reason/omitted rules, `truncated-without-omission`, `observed-through-*`).
- clocks: 6 accepted basis/precision combinations, 8 refused (coarse→instant widening, integer-only
  precisions, open-interval flag inconsistency, inverted interval, relabelled clock,
  `closed-after-observation-cutoff`).
- relations/subjects/evidence: original kind verbatim, direction, multi-evidence, claims-encoded
  structure refused, resolved/unresolved identity rules, traversal//absolute//scheme/home locators
  refused, excerpt-hash mismatch/pairing, by-hash-only vs present-empty excerpt remain distinct.
- derived readings: development change classification and the three-valued comparison cannot be
  asserted against their own values; `缺值` never reads as `不一致`.
- capability subprocess (see AC-2 below) and registry/derivation/anti-rollback arms (AC-3).

AC-2 — subprocess `node --no-warnings --experimental-strip-types packages/quay/bin/quay.ts report
capabilities --json` in an isolated temp workspace whose PATH holds ONLY sentinel binaries
(`claude`, `git`, `bash`, `sh`, `node`, `quay-launch.sh`, `curl`, each writing a marker) ⇒ **exit 0**;
marker dir EMPTY (no launcher could have run), workspace dir EMPTY after the run, no `.quay/reports`
created. The CLI document deep-equals `buildCapabilitiesDocument()` (canonical), and its machine
fields equal the contract module's (`sourceStates`, `sourceKinds`, `fieldAuthorities`, `clockBases`,
`clockPrecisions`, `relationDirections`, `selectionModes`, `collections`, `comparisonStates`,
`cursorStates`, `reportSchema`, `contractVersion`). `--kind not-a-kind --json` ⇒ **exit 1**,
`{evaluated:false, refusal:"unknown-kind", kind:"not-a-kind", supportedKinds:[report-claims,domain-history]}`,
no `kinds` array, no marker fired, nothing written. `--kind domain-history` still lists ALL kinds
(addressing, not filtering).

AC-3 — a fact-source leaf DEFINED IN THE TEST FILE (`commit`, registrationId `test/commit-leaf/v1`)
registers and dispatches through `registry.ts` with no central conditional edit; duplicate →
`duplicate-registration`, out-of-vocabulary → `unknown-source`, no-collector → `malformed-registration`,
known-but-unregistered dispatch → `unregistered-source`, a lying reading (state vs count/records) →
`reading-invalid`. The capability document is DERIVED: injecting a registry changes the advertised
`registrationId` for `commit`, and the shipping registry still advertises `null`. Analyzer seam:
`unregistered-kind` ≠ `unknown-kind`. Anti-rollback: `DEFAULT_ANALYSIS_KIND=report-claims`,
`ANALYSIS_KINDS[0]=report-claims`, `REPORT_DOC_SCHEMA=quay-report/v1`,
`REPORT_SNAPSHOT_SCHEMA=quay-report-snapshot/v1`, `REPORT_LAYOUT.latestFile=.quay/reports/latest.json`;
domain `run`/`publish` stay `unsupported`, and zero domain sources are advertised as evaluated.

AC-4 — `node scripts/analysis/domain-history-contract.mjs --check` ⇒ **exit 0**,
`7 pass · 0 fail · 0 not-evaluated`:
`IMPORT`, `SURFACE` (22 exports callable; `{}` refused with 13 named codes; a minimal valid probe
accepted — a validator that accepted everything would fail this arm), `FIXTURE`, `DOCS` (the doc's
report example is accepted by `validateDomainReport` and its capabilities example EQUALS the shipping
document — a stale example reds), `CAPABILITIES`, `NEGATIVE` (cross-scope evidence → `evidence-scope-mismatch`;
stale hash → `report-hash-mismatch`; absent→evaluated-zero → `collection-state-mismatch`; malformed JSON →
`parse-error`; cursor `ok`/`cross-scope`/`foreign-report`/`foreign-analysis`/`foreign-query`/`malformed`),
`ANTIROLLBACK` (legacy claims constants unchanged; the 3 domain modules carry 5 import declarations —
`kernel/sha256`, `semantic-fingerprint`, `./contract.ts`, `./registry.ts` — none reaching
`report/report-service`, the report model host or `plugin/`, checked positionally).

Removed-implementation control (run, observed, restored): moving `contract.ts` aside ⇒ **exit 1**,
`FAIL IMPORT IMPLEMENTATION-UNREADABLE: Cannot find module …`; restoring it ⇒ **exit 0**. Absent
implementation never aggregates to a green reading.

Two JSON examples in `docs/references/domain-history-contract.md` are machine-validated in the DOCS
arm; the capabilities example must equal the shipping document, so the reference cannot drift silently.

Architecture axes (ADR-007) — readings taken on the FINAL revision via archguard MCP
(`archguard_analyze` scope `packages/quay/src/semantic/domain-history`, staleness=fresh, head 09d29bff7):
- L_D archguard: cycles=0 (class-level cycle detection over 82 entities / 255 relations in the 3 new modules)
- L_G archguard: entities=82 interfaces=42 functions=40 relations=255 (call=55 dependency=51 composition=36); package-level graph is NOT available for TypeScript (`packageGraphKind=none`), so the package-level reading of that axis remains unmeasured rather than assumed clean
- dependency direction: the domain contract/registry/capabilities modules reach only `kernel/` and
  `semantic/semantic-fingerprint.ts`; no edge to the report service, the model host or `plugin/**`
  (the criterion's ANTIROLLBACK arm re-checks this positionally on every run)

Not claimed by this task: no collector is implemented (every source family reads `unimported`), no
domain-history generator exists (`run`/`publish` advertised `unsupported`), and nothing here speaks to
model quality, release or installation. The 400 KiB fixture repeats the representative document for
each invalid arm because every case must be a complete document the shipping validator can judge; the
provenance block records that the sample is de-identified and carries no consumer ids or UI DTOs.

## Touches

- packages/quay/src/semantic/domain-history/contract.ts (new)
- packages/quay/src/semantic/domain-history/capabilities.ts (new)
- packages/quay/src/semantic/domain-history/registry.ts (new)
- packages/quay/src/cli/report.ts
- packages/quay/src/cli/help.ts
- docs/references/domain-history-contract.md (new)
- plugin/test/fixtures/domain-history-contract.json (new)
- plugin/test/domain-history-contract.test.mjs (new)
- scripts/analysis/domain-history-contract.mjs (new)
- tasks/gap-domain-history-contract-capabilities.md
- packages/quay/src/semantic/evidence-types.ts (new)
- packages/quay/src/semantic/graph/contract/graph-contract.ts
- scripts/analysis/pec-002-graph-contract.mjs
- plugin/test/pec-graph-contract.test.mjs

## Filing boundary

Created as todo through the Provider ABI; no manual promotion or execution by the filer. Existing drivers choose readiness. Model runs, build/release and installation evidence remain distinct later tasks. New criterion scripts must stay nonpass while their actual implementation/evidence is absent.

## Independent Refutation Evidence

2026-12-30 — independent coordinator review of committed task-branch candidate `09d29bff7`, recorded in `/tmp/quay-q1-independent-refutation-20261230.json` and read by the task ABI operator. The coordinator reports worker PID 652512 exited, ListAgents no longer listed that worker, and no finished outcome or develop implementation landing was present at review time. The available dispatch snapshot still names that same old PID, not a newly identified replacement worker; a dispatch record alone is not liveness evidence. This is an attributed read-only validator refutation, not a test/model/build run performed by the ABI operator and not proof of final implementation landing.

Reproduction precondition and method: on candidate `09d29bff7`, load `plugin/test/fixtures/domain-history-contract.json#representative-lossless-multilabel` and first validate the unchanged base through the shipping `validateDomainReport` (observed base accepted, ok=true). Clone the accepted document separately for each scenario below, apply only the stated change plus necessary consistent state/count/reason metadata, and rederive reportHash/reportId using the candidate's shipping hash/identity producers before validation. All reported mutations had reportHash/reportId recomputed, so these are representability failures rather than stale-hash rejection. Source line numbers below are anchored to that candidate, not assumed current HEAD positions.

- `source-read-failure-state` — `packages/quay/src/semantic/domain-history/contract.ts:113-126`: SOURCE_STATES has no unknown/not-evaluated/unreadable state. A registered collector encounters permission-denied while reading its source; this is not absent, unsupported, unimported or evaluated-zero. Setting `coverage[0].state=not-evaluated` and validating the rehashed document actually yields `source-state-unknown`. Thus the original honest per-source coverage requirement has an unrepresentable read-failure case.
- `truncated-discards-known-items` — same source `:847-859`: retain 16 observed themes, set collection state to truncated, provide a named reason and omitted=2, then validate the rehashed document. Observed refusal: `collection-state-mismatch` at `themes.items`. The candidate forces every non-evaluated state, including truncated, to have empty items, rejecting a truthful partial result unless known data is discarded. A complete collection and a partial collection retaining known items must remain distinct without losing those items.
- `semantic-payload-provenance-unrepresentable` — same source `:274-323` and `:867-874`: preserve actual THSR semantics by adding theme title/summary, open-item question/reason and relation evidenceType=model to otherwise accepted data, rehashing before validation. The actual refusals are `unknown-field` for `themes.items[0].title/summary`, `openItems.items[0].question/reason` and `relations.items[0].evidenceType`. DomainTheme exposes only id/labels/members/evidence; OpenItem has no question/reason/text/category/status; Development encodes mechanical field deltas only; Relation lacks per-item mechanical/model/proposed authority. No equivalent original/payload/provenance container is available in that candidate. Round-tripping the reduced fixture cannot demonstrate lossless THSR domain semantics.

Interpretation and checkbox disposition: the historical 17 passing tests and 7 passing checker arms above remain preserved as observations of the then-existing fixtures and checks. They DO NOT prove that real semantic payload, honest unknown/read-failure coverage, or partial collections retaining known items are representable. Original AC1 (all required Plan 2-3 fields/states and lossless round-trip) and DoD1 (established contract correctness) are therefore unchecked again. Other historical narrow command/fixture checks remain checked only for what their recorded evidence actually establishes; they are not an overall acceptance verdict. No new AC, changed acceptance wording, scope/Touches expansion, status change or goal binding change is made by this correction.

Required continuation within ORIGINAL Q1: complete the already-approved lossless semantic contract and honest coverage semantics; make all three valid scenarios above positive arms in the existing test/fixture/checker files. Preserve original semantic content and per-item authority using explicit fields or a genuinely lossless equivalent representation; do not solve rejection by discarding fields/items, fabricating zero or encoding domain structure in claim strings. Wrong/unknown state tokens, contradictory state/count/omission metadata, malformed payload/provenance, lost semantic fields/direction/evidence, and hash/cursor/scope tampering must remain negative controls. Rerun the original commands through scripts/test.sh and the existing criterion against the corrected final candidate, recording actual results before restoring the affected checkboxes. Q1 remains ready and unfinished; do not claim the complete lossless contract accepted/stable, mark done or bypass fan-in on the old green fixture set.

## Blocker

**2026-12-29T19:30:54.462Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: The input did not match the regular expression /usage: quay report <plan\|run\|status\|cancel\|show\|latest\|validate\|preview>/. Input: [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/quay-semantic-store-replay.test.mjs,plugin/test/quay-semantic-store-replay.test.mjs,packages/quay/test/kernel-record-narrow.test.mjs,packages/quay/test/kernel-record-narrow.test.mjs,plugin/test/pec-graph-contract.test.mjs,plugin/test/pec-graph-contract.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：cc9bce78-6c21-44a0-b5d9-bc48ee08a9f7

## Integration Regression Evidence

Recorded 2026-12-30 from the coordinator-supplied actual second-attempt outcome and failure locations; this ABI-only update did not execute tests, the checker, models, builds or workers, and did not independently reread the suite log. Actual attempt end: `2026-12-29T19:30:54.462Z`; outcome `exited-not-landed`; step `suite`; baseline A/B verdict **HARD RED (`task-introduced-red`)**. Artifact: `.quay/fan-in-suite-gap-domain-history-contract-capabilities~wk-prod-anchor~1798571314591-c18702.log`. This is the same terminal outcome retained in Blocker, not a successful landing.

Three exact regression locations and bounded continuation:

- `plugin/test/quay-semantic-store-replay.test.mjs:487` expects the legacy usage regex `usage: quay report <plan|run|status|cancel|show|latest|validate|preview>`; prepending the new capabilities verb broke it. Prefer a CLI backward-compatible fix in the already-declared CLI files. Only if preserving the old usage is impossible, justify an additive regression assertion update that preserves all old verb guarantees; do not weaken those guarantees. The replay test is not added to Touches by this update because that conditional need has not been established.
- `packages/quay/test/kernel-record-narrow.test.mjs:253` rejects the private plain-object guard introduced in `packages/quay/src/semantic/domain-history/contract.ts`. Reuse `packages/quay/src/kernel/plain-record.ts` rather than whitelist the duplicate or loosen the guard. The shared helper is normally read-only reuse and is not added to Touches; `kernel-record-narrow.test.mjs` is not added for weakening.
- `plugin/test/pec-graph-contract.test.mjs:340` identifies the new contract's `EVIDENCE_TYPES` const and literal `[mechanical,model,proposed]` duplication, and a false positive on `CapabilityDocument {evidenceType,contractVersion}`. The coordinator identifies `scripts/analysis/pec-002-graph-contract.mjs:627–639` as const-redeclaration detection plus regex interface-body extraction and substring `includes`, which counts nested metadata names as true graph fields. Fix both vocabulary ownership and code-position structural detection, with positive controls that still catch actual duplicate declarations/graph fields and negative controls for nested metadata and non-code mentions. Use an existing neutral vocabulary leaf if suitable, or the permitted bounded `semantic/evidence-types.ts` migration, retaining the old public PEC constant by re-export rather than another literal. Do not special-case-exclude the domain file or delete assertions. This is legacy PEC anti-rollback within Q1, not PEC ingestion or product integration.

The historical **18 targeted tests passed** and **8 checker arms passed** remain true observations for their recorded candidate and narrow scope. They do **not** override this full-suite red, prove implementation landing, or establish overall acceptance. The earlier Evidence heading saying FINAL and historical checkbox interpretations are retained verbatim as history, not a superseding integration verdict. Existing AC/DoD wording and checkbox states are unchanged by this update; no new business ACs are added, and original backward-compatibility/invariant obligations remain in force. **Q1 is not done; Q2 remains blocked.** The existing Blocker is preserved; no blocker is cleared and no retry count, task status, goal binding or dependency is changed.

Implementation continuation remains owned by the existing driver. The coordinator reports no live Q1 worker and no quay workers listed immediately before this request; this is attributed pre-write information, not an independent live-process observation by the ABI operator. No worker is started here. The ready-status CAS guards status only, not worker liveness or concurrent same-status body edits; these additions record compatible evidence and concrete repair Touches within the original scope, without adding ACs or dropping existing requirements.

## Integration Repair Evidence (2026-12-30, this round) — the three suite reds are resolved

The second attempt ended `exited-not-landed` at `step=suite` with baseline A/B **HARD RED**
(`task-introduced-red`): `plugin/test/quay-semantic-store-replay.test.mjs`,
`packages/quay/test/kernel-record-narrow.test.mjs` and `plugin/test/pec-graph-contract.test.mjs` were
red on the task branch and green on develop (artifact
`.quay/fan-in-suite-gap-domain-history-contract-capabilities~wk-prod-anchor~1798571314591-c18702.log`,
actual error sites at lines 10798 / 11073 / 11956). All three are repaired inside the ORIGINAL Q1
scope and inside the declared Touches — no AC was unchecked, no assertion was deleted, no
special-case exclusion was added, and the evidence recorded above stands for its own revisions.

Implementation revision `ee8ef5724`, then merged with `develop` at `abd4be38f` (branch
`task/gap-domain-history-contract-capabilities`, worktree
`/data/home/yale/work/quay-worktrees/gap-domain-history-contract-capabilities`, Node v24.21.0).

1. **legacy `quay report` usage** (`plugin/test/quay-semantic-store-replay.test.mjs:487`) —
   `packages/quay/src/cli/report.ts` no longer splices `capabilities` into the bracketed verb group.
   The group keeps its ORIGINAL members and `capabilities` is documented on its own line, so the
   legacy prefix still matches while the new verb stays advertised. Positive read:
   `node packages/quay/bin/quay.js report archive` ⇒ exit 2, first stderr line
   `usage: quay report <plan|run|status|cancel|show|latest|validate|preview> [...]`.
   `node --test plugin/test/quay-semantic-store-replay.test.mjs` ⇒ **12/12 pass**.
2. **private plain-object guard** (`packages/quay/test/kernel-record-narrow.test.mjs:253`) —
   `semantic/domain-history/contract.ts` no longer declares `isRecord`; it imports
   `isPlainRecord as isRecord` from `kernel/plain-record.ts` and re-exports it, so the kernel leaf
   stays the one declaration and the guard was neither loosened nor exempted. ⇒ **7/7 pass**.
3. **duplicate vocabulary + false-positive field shape** (`plugin/test/pec-graph-contract.test.mjs:340`) —
   ONE home for the shared vocabulary: the new neutral leaf
   `packages/quay/src/semantic/evidence-types.ts` DECLARES `EVIDENCE_TYPES` / `EvidenceType`;
   `graph-contract.ts` and `domain-history/contract.ts` both import and re-export it (the old public
   PEC constant stays on its surface; neither contract imports the other, and domain-history still
   reaches no PEC product/integration module). `scripts/analysis/pec-002-graph-contract.mjs` now
   judges by POSITION instead of by substring: (a) an OWNERSHIP table — every vocabulary name has
   exactly one declaring file and any other `const|let|var <name>` is a finding, so a duplicate
   re-introduced *inside* an allowed file is caught too; (b) `findVocabularyDeclarations` reports
   every declaring position, so the one-home cardinality is asserted directly; (c) type members are
   read at brace depth 0 only, so nested metadata and the sibling name `evidenceTypes` are not
   `evidenceType`; (d) the three-word literal counts only as an ASSIGNED value outside a string;
   (e) a member whose type is expressed THROUGH the contract
   (`contractVersion: typeof G.GRAPH_CONTRACT_VERSION`) is a reading, not a redefinition. Added
   arms: one cardinality test, one positive control (a second declaration **and** a locally spelled
   graph shape ARE reported) and one negative control (nested metadata / sibling name / carrier
   string / contract-typed consumer are NOT). The domain-history module is NOT excluded and no
   assertion was deleted. ⇒ `plugin/test/pec-graph-contract.test.mjs` **23/23 pass** (was 20);
   `node scripts/analysis/pec-002-graph-contract.mjs` ⇒ `verdict: pass (exit 0)`,
   `consumer-pec003 … redefinitions=0`.

Commands and readings on the merged final tree (`abd4be38f`):
- `bash scripts/test.sh plugin/test/domain-history-contract.test.mjs` ⇒ **exit 0**,
  `ℹ tests 18 / pass 18 / fail 0 / skipped 0`.
- `node scripts/analysis/domain-history-contract.mjs --check` ⇒ **exit 0**,
  `8 pass · 0 fail · 0 not-evaluated`; `ANTIROLLBACK` now reads
  `legacy claims default/schema/snapshot/latest unchanged; 3 domain module(s) with 8 import
  declaration(s), none reaching the report service, the model host or the plugin layer`
  (5 → 8 imports; the new ones are `kernel/plain-record.ts` and `semantic/evidence-types.ts`).
- `bash scripts/test.sh --for-task gap-domain-history-contract-capabilities --allow-thin` ⇒
  **exit 0** (the driver's own scoped gate).
- `node --test` on the three regression files ⇒ 12/12, 7/7, 23/23 pass.
- `node_modules/.bin/tsc --noEmit -p tsconfig.json` ⇒ 0 errors.
- `plugin/scripts/import-graph-check.ts` ⇒ PASS (`valueSccs=0 typeSccs=0 reverseEdges=0
  kernelChecked=true`, kernel violations 0).
- `plugin/scripts/registry-bare-filename-scan.ts --check` ⇒ exit 0, none in the dead set.
- `plugin/scripts/anti-drift-touches-check.ts --merge-target develop` ⇒ `ANTI-DRIFT OK — 13 actual
  file(s), all within declared Touches (14 glob(s))`.

Unchanged from the sections above: no collector, no domain-history generator, `run`/`publish` still
advertised `unsupported`, zero domain sources advertised as evaluated, legacy claims
default/schema/snapshot/latest untouched, and the Q1 semantic repairs (honest `read-failed`/`rotation`
states, `truncated` keeping known items, the full THSR payload with per-item provenance) still pass.
`dist` was rebuilt inside this worktree (the suite consumes a prebuilt bundle and refuses a stale
one) — a real build step in a private worktree, never a build inside a test.
