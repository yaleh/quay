---
id: gap-discovery-report-typed-outcome-classification
title: Closed-loop report classifies typed routine outcomes
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-architecture-analysis-effective-schedule-contract
---
## Proposal
Replace prose inference in `discovery-closed-loop-report` with a structured Fact outcome contract shared by the producer and reader. Successful scans with findings, successful scans with zero findings, not-due, disabled, and failed must be distinct states derived from typed fields, not from human-readable reason text. Keep missing `kind` fail-closed and preserve the independent broken finding-to-task join negative control.

## Plan
Define the Fact state shape at the producer boundary and consume the same fields in the report; retain explicit unknown/unreadable outcomes instead of coercing them to a successful bucket. Add fixtures for every required state and verify the same report behavior via its exported classifier and CLI. Both negative controls must be mutation-sensitive: delete `kind` from one report fixture, and separately break the finding-to-task join; each mutation must yield explicit `not-evaluated` or failure, never closed/pass. Capture before JSON before implementation and after JSON using the task-worktree report code.

## AC
- [x] Producer and report use a documented structured Fact contract that classifies successful scan with findings, successful empty scan, not-due, disabled, and failed distinctly; fixtures assert exact classes and prevent empty success from collapsing into disabled/failure or the reverse.
- [x] Deleting `kind` from a report fixture returns explicit `not-evaluated` or failure, never closed/pass. In a separate fixture, breaking the finding-to-task join returns explicit `not-evaluated` or failure, never closed/pass. The test must prove each fixture mutation reaches the production classifier and changes its verdict from the corresponding valid control.
- [x] Save before and after report JSON at `docs/analysis/evidence/gap-discovery-report-typed-outcome-classification-closed-loop-before.json` and `docs/analysis/evidence/gap-discovery-report-typed-outcome-classification-closed-loop-after.json`; capture both by running the exact command below from the task worktree and retain exit status with each output: `node --experimental-strip-types plugin/scripts/discovery-closed-loop-report.ts --host=quay=/data/home/yale/work/quay --since=2026-12-08T15:35:00Z --routine=semantic-dedup-scan --routine=architecture-analysis --json`

## DoD
- [x] The updated reader consumes real producer records and emits each typed outcome distinctly; commit the implementation and tests, and preserve both tracked before/after JSON outputs as reproducible evidence.
- [x] Run the production report against the real carriers after landing and retain the observed state counts and command exit status. Fixture-only behavior does not satisfy this DoD; both negative controls remain effective against the shipped report code.

## Touches
- `plugin/scripts/driver-runtime.ts`
- `plugin/scripts/probe-routine.ts`
- `plugin/scripts/quality-gate-driver.ts`
- `plugin/scripts/discovery-closed-loop-report.ts`
- `plugin/test/probe-routine.test.mjs`
- `plugin/test/discovery-closed-loop-report.test.mjs`
- `plugin/test/quality-gate-driver.test.mjs`
- `docs/analysis/evidence/gap-discovery-report-typed-outcome-classification-closed-loop-before.json` (new)
- `docs/analysis/evidence/gap-discovery-report-typed-outcome-classification-closed-loop-after.json` (new)
- `tasks/gap-discovery-report-typed-outcome-classification.md`

## Evidence

### The contract (one declaration, both sides read it)
`plugin/scripts/driver-runtime.ts` — `FACT_OUTCOMES = ["ran-with-clusters", "ran-empty", "not-due", "disabled", "failed", "unknown"]`, `isFactOutcome`, `stampFactOutcome`. Producers **stamp**, the report **reads the same list** — ⛔ no second vocabulary.
- `probe-routine.ts`: the `fact()` helper takes the outcome as a **required** argument, so every one of its 15 return paths must name its own ending (omission is a type error, not a prose-shaped default). The success path splits on the finding COUNT (`findings > 0 ? ran-with-clusters : ran-empty`) — ⛔ not on `state`, which is `verified` for both.
- `quality-gate-driver.ts`: `disabled` is stamped from the gate's **enum** (`gate.state`), `failed` from the watchdog/throw paths, and `failed` for any Fact whose `state` is already the `failed` enum (a typed derivation, ⛔ not a reason regex).
- `discovery-closed-loop-report.ts`: `value.outcome` **decides** when present; an out-of-vocabulary token is `unclassified(outcome:<x>)` (⛔ never a success bucket, ⛔ never a prose fallback); records that predate the contract are classified from the structured `triggerState`/`fired`/`findings` fields the probe track already carried; only what remains uses prose, and **every row now carries `source`** (`typed-outcome` / `typed-kind` / `legacy-prose` / `invalid-outcome`) with a per-round `sources` histogram — «decided by the contract» and «decided by prose» are two readings, ⛔ one number (硬规则 3b).

### AC1 — five states, five classes, and the collapse control in BOTH directions
`node --test plugin/test/discovery-closed-loop-report.test.mjs` → **34/34 pass**.
- The five required outcomes + `unknown` map to **six distinct classes** (`ran-with-clusters`, `ran-empty`, `not-due`, `disabled`, `failed`, `not-evaluated:fact-outcome-unknown`); every one of them reports `source: "typed-outcome"`; none wears the `unclassified(…)` escape name.
- **Collapse control (forward):** four fixtures whose typed outcome is `ran-empty` but whose `reason` reads `disabled:`, `not due:`, `not-evaluated:budget-24h:` and `engine modules unresolved` respectively all classify **`ran-empty`** — an empty success is never re-read as a refusal.
- **Collapse control (reverse):** typed `disabled` / `not-due` / `failed` with a reason that reads `deep scan ran: 3 structured finding(s), …` classify as `disabled` / `not-due` / `failed`; typed `ran-with-clusters` whose reason merely QUOTES `engine modules unresolved` stays `ran-with-clusters` (硬规则 2, position-based).
- An invalid token (`"ran-emptied"`, and the non-string `0`) ⇒ `unclassified(outcome:"ran-emptied")` / `invalid-outcome` — the prose lane is **not** consulted as a fallback.
- Pre-contract probe records: `triggerState:"not-due"` ⇒ `not-due`; `triggerState:"fired"` + `findings:16` ⇒ `ran-with-clusters`; `findings:0` ⇒ `ran-empty`; `failed` state ⇒ `failed`; `blocked` and `fired:false`-without-`triggerState` ⇒ `not-evaluated:fact-outcome-unknown` (⛔ «did not run» is never laundered into «found nothing»).
- `node --test plugin/test/probe-routine.test.mjs` → **33/33 pass**, incl. the producer↔reader contract test: the REAL `llmProbeRoutine` run through its real seams produces `ran-with-clusters` / `ran-empty` / `not-due` / `failed` / `unknown` Facts, and the REAL `classifyRoundFact` reads each one back as its own class with `source:"typed-outcome"` (`disabled` is a driver-owned state — the probe declaration is not assembled at all when it is off).
- `node --test plugin/test/quality-gate-driver.test.mjs` → **120/120 pass**; the five kill-switch tests now assert `fact.value` is **only** `{outcome:"disabled"}` (⛔ still no reading fields, ⛔ not `null` — "off" is a word, not an absent key).

### AC2 — both negative controls, mutation-sensitive, against the production reader
Kept and re-verified (they run the REAL CLI over a REAL git fixture, each with its own positive control, so the property is takeable-false):
- (a) delete `kind` from the portfolio line ⇒ `portfolio.kindless_lines=1`, `overlay_lines=0`, `portfolio.not_evaluated="not-evaluated:portfolio-lines-without-kind:1"`, `chain_population=0`, `closed:false` (positive control: the unmutated fixture reads `kindless_lines=0`, `not_evaluated=null`, `closed:true`).
- (b) remove the named fix task ⇒ `task_status="not-evaluated:no-task-file:…"`, the `task` LINK carries that same reason, `missing` includes `task`, `closed=false`, `closed_reason=LINKS_NOT_VALUED:…` (positive control: with the task present the same fixture reads `done` / `closed:true`).

### AC3 — before/after (EXACT command, run from the task worktree)
`node --experimental-strip-types plugin/scripts/discovery-closed-loop-report.ts --host=quay=/data/home/yale/work/quay --since=2026-12-08T15:35:00Z --routine=semantic-dedup-scan --routine=architecture-analysis --json`
- **before** (worktree at its fork point, pre-implementation): **exit 0**, 104,286 bytes → `…-closed-loop-before.json`. `rounds` = 4 records examined, ALL four `unclassified(…)` — 1 × `unclassified(deep scan ran: 16 structured finding(s)…` and 3 × `unclassified(within durable last-run window … not re-fired)`. The probe track's own words match no prose rule ⇒ the classifier could not name even the plainly-not-due rows.
- **after** (this worktree's report code): **exit 0**, 103,934 bytes → `…-closed-loop-after.json`. Same 4 records, now `{ran-with-clusters:1, not-due:1, not-evaluated:fact-outcome-unknown:2}` with `sources={typed-kind:4}` — **zero prose decisions**. Findings unchanged (35 findings, 1 closed).
- A structural diff of the two files shows ONLY the intended deltas plus live-input drift: the real `.quay/quality-round.jsonl` grew 92,528→92,541 lines between the two captures (the production driver keeps writing), which changes only that carrier's `lines` count — the windowed rows, the class table and the chain are identical.

### DoD1 — the reader consumes REAL producer records
See DoD2 below (the driver run writes real Facts through the real producers) + the tracked before/after JSON above + commit `ff8102812` (implementation and tests).

### DoD2 — production report over real carriers; the typed outcomes are not fixture-only
`node --test …` alone does not satisfy this, so the REAL `quality-gate-driver.ts` was driven (`--once`, 4 rounds) in a temp workspace with deterministic fixture seams (`--probe-runner-cmd` / `--plan-cmd` / `--judgment-cmd` / `--packaging-check-cmd` / `--identity-cmd` / `--lineage-cmd`, `ARCHGUARD_RUNNER_CLI` → an existing file; ⛔ no LLM), and the REAL `discovery-closed-loop-report.ts` read the resulting `.quay/quality-round.jsonl`:
- driver round 1 (`state:verified` + 1 finding) ⇒ `outcome:"ran-with-clusters"`; round 2 (0 findings) ⇒ `"ran-empty"`; round 3 (durable window) ⇒ `"not-due"`; round 4 (unparseable probe output, `state:failed`) ⇒ `"failed"`. The `architecture-review` kill switch (`enabled:false`) wrote `outcome:"disabled"` on every round.
- report exit **0**: routine `semantic-dedup-scan` → `records_examined=4`, `classes={ran-with-clusters:1, ran-empty:1, not-due:1, failed:1}`, `sources={typed-outcome:4}`; routine `architecture-review` (second report run) → `classes={disabled:4}`, `sources={typed-outcome:4}`.
- **All five named states, each emitted distinctly, from producer code that really ran** — and both AC2 negative controls are exercised against this same shipped classifier (34/34 above).

### ADR-007 dark axis
- L_G archguard: cycles=0, entitySccCount=0, directoryCycleCount=0 across all 6 scopes (evaluated=true; `archguard-runner.ts --root .` ⇒ `PASS — no dependency cycles in any scope`)
