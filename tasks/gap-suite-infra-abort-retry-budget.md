---
id: gap-suite-infra-abort-retry-budget
title: incomplete suite outcomes need confirmed-infrastructure attribution and a
  durable bounded retry budget
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

The suite already records incomplete/abort evidence and has retry classification, OOM attribution, and a worker-level retry cap, but these mechanisms do not consistently distinguish an incomplete suite from an attributable test failure or prevent confirmed infrastructure failures from consuming the implementation retry budget. Extend the existing Quay outcome and status-event mechanisms rather than creating a parallel attempt ledger by default. First record the suite as incomplete/not-evaluated with its run-correlated evidence (planned/terminal/missing counts, abort marker, watchdog/signal details, and per-run OOM/cgroup evidence when present). A watchdog marker, signal, missing files, or an unattributable log alone is not proof of infrastructure cause. Only independently corroborated infrastructure evidence may enter the separate infra budget; test-file assertion failures remain implementation failures, and uncertain/incomplete evidence remains not-evaluated rather than being silently classified as infra. The infra budget is task-level, bounded, persistent across driver restarts, and separate from the ordinary implementation retry cap. A second confirmed infra failure within the active generation parks with a reasoned evidence summary. A durable `needs-human -> ready` `kind=resolve` status event is the generation reset boundary; it also preserves the existing behavior that resolve clears the ordinary consecutive-failure count. The status event proves an explicit resolve boundary, not the operator's human identity.

<!-- dedup-ref -->Related but not duplicate: `gap-meta-abortdetected` (done) fixes aborted-round inert-guard dimension attribution; `gap-full-suite-scope-oom-policy-stops-whole-suite-unattributable` (done) records and classifies cgroup OOM evidence; `gap-needs-human-note-carries-step-verdict` (done) preserves the failed-step verdict in parking notes. This task joins those existing evidence surfaces to a bounded, durable infrastructure retry decision without redoing their fixes.

## Plan

1. Trace the current incomplete-suite marker, run-correlated suite/OOM evidence, `judgeRetryExemption`, `unattributablePriorAttempts`, `retryExemptionDoesNotCount`, worker outcome schema, and status-event/reconcile reset path. Prefer existing durable carriers; add only the smallest missing field or event needed for restart-safe attribution.
2. Define an explicit result vocabulary separating complete test failure, confirmed infra abort/OOM subtype, and incomplete/unknown not-evaluated. Require independent evidence for confirmed infra; do not infer it solely from missing files, `suite-watchdog`, a signal marker, or zero parsed failures.
3. Derive a bounded infra count from persisted final worker outcomes in the active resolve generation (do not count internal suite recovery rungs as separate attempts); keep it independent of the ordinary implementation retry counter. A `kind=resolve` event starts the next generation and retains the current ordinary-counter reset semantics.
4. Make the decision auditable: report the generation boundary (`eventId`, `at`, `seq`), included outcomes and verdict counts, excluded pre-reset outcomes, ambiguous/missing timestamp records, and remaining infra budget. If existing carriers cannot safely identify a generation, return not-evaluated and specify the minimal durable extension instead of guessing. Any per-attempt carrier extension must use immutable dispatch intent plus append-only events/outcomes/reconciliations, with reducer-based idempotency; do not add this machinery if existing journals suffice.
5. Add positive and negative controls for outcome classification, persistent counting across process restart, resolve reset, repeated infra park, ordinary implementation retry non-interference, and concurrent/repeated reconciliation if a new carrier is necessary.

## AC

- [ ] An incomplete suite writes or retains a run-correlated not-evaluated record with planned/terminal/missing and the available abort/OOM evidence; it cannot be reported as a complete green or as a file-level assertion failure merely because parsing found no failed test file.
- [ ] Negative controls prove `suite-watchdog` alone, a bare external-signal marker, missing planned files without corroborating infrastructure evidence, and an unattributable empty failure set do not enter the confirmed-infra budget; positive controls prove independently correlated infrastructure evidence is classified with a named subtype, while a real file-level assertion remains an implementation failure.
- [ ] Confirmed infra suite attempts use a separate task-level bounded budget (one retry; the second confirmed infra attempt parks), do not consume the ordinary implementation retry cap, and internal lower-concurrency recovery rungs count as part of one worker attempt rather than separate attempts.
- [ ] Infra budget is re-derived from persisted carriers after a worker-driver restart and does not reset on restart; the latest `needs-human -> ready` `kind=resolve` event is the explicit generation boundary, and resolve keeps the current ordinary retry-counter clearing behavior.
- [ ] Generation accounting uses stable event identity/order (`eventId`, `(carrierEpoch, seq)`) and strict attempt-start comparison; outcomes exactly at the boundary, missing timestamps, or invalid records are separately reported as ambiguous/not-evaluated and are not silently counted in either generation. If a durable attempt-generation field is needed, it is captured at dispatch and copied from the same attempt into its terminal outcome, never looked up from a mutable current-dispatch projection at completion.
- [ ] The decision output exposes the reset boundary, included/excluded outcome counts and verdict classes, ambiguous records, and remaining infra budget; repeated scans/restarts do not duplicate budget counts.
- [ ] Focused tests exercise all classification and budget arms, including ordinary implementation retry unaffected, infra retry cap, driver restart persistence, resolve reset, malformed/missing evidence, and equal-time boundary handling; existing suite OOM attribution and retry-classification tests remain green.

## DoD

A real post-change Quay worker outcome and task-status-event history have been re-read through the production classifier/reducer, with the computed generation boundary and budget accounting recorded. The existing full-suite-runner and worker-driver fan-in path has then completed a real suite, and its structured terminal outcome agrees with the classifier. Injected fixtures may prove rare infra/ambiguous branches but do not substitute for reading the production outcome/status-event carriers. No new attempt journal is shipped unless the initial carrier audit proves existing data cannot support restart-safe counting; if added, the real dispatch/outcome lifecycle must be operated end-to-end and reducer output verified after a driver restart.

## Touches

- plugin/scripts/worker-retry-exemption.ts
- plugin/scripts/worker-driver.ts
- plugin/scripts/driver-filters.ts
- plugin/test/worker-driver-retry-classification.test.mjs
- plugin/test/driver-filters.test.mjs
- tasks/gap-suite-infra-abort-retry-budget.md