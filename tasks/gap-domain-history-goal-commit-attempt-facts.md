---
id: gap-domain-history-goal-commit-attempt-facts
title: Domain-history goal, commit, lifecycle, gate and worker-attempt facts
status: ready
labels:
  - gap
  - domain-history
parent: null
children: []
extra:
  schema: execution
  acceptance: bash scripts/test.sh plugin/test/domain-history-facts.test.mjs &&
    node scripts/analysis/domain-history-facts.mjs --check
depends_on:
  - gap-domain-history-task-theme-synthesis
goal_ac: AC-1105
---
## Proposal

Extend the task-only interim analyzer with actual Quay goal/AC/task links, git commit objects, lifecycle events, gate events and worker attempts for GOAL-932 / AC-1105. Facts must enter the frozen model input and be reachable as evidence, not merely appear in an unused manifest. Quay remains independently usable with no Cloudpit service/profile/UI/session-content dependency. Keep process-attempt outcome, fan-in result, task done and goal achieved semantically separate. Full immutable domain reports remain authoritative; graph derivatives are optional.

<!-- dedup-ref --> Granularity decision: a distinct facts/coverage acceptance boundary after gap-domain-history-task-theme-synthesis, with its exact same-store dependency in frontmatter. ABI overlap searches found no unrelated open task on observation/records.ts; coordinator instrument found no external peer. Cohort shared-file changes intentionally serialize. Preserve old completed PEC/GOAL-923/929/931 records and all active GOAL-920 obligations; do not infer full-goal completion from the earlier task-only report.

## Plan

1. Add domain-history/facts.ts with small registered collector adapters using existing Provider ABI task log/trace, goal log/statusLog and gate-event readers. Freeze goal/AC/task identity and links with per-field authority/provenance. Do not reimplement log storage or couple Quay to consumer sessions. Unsupported provider stays unknown/unsupported, never fabricated empty.
2. Read actual git commit objects for the selected workspace/repository and preserve object SHA, parents, source clocks and the matching basis relating commits to tasks/goals (explicit link, structured field, message reference or inferred match). A textual mention is not automatically a verified implementation commit, and a commit/fan-in result is not proof that task/goal acceptance passed. Matching rules and unresolved/ambiguous matches must be auditable.
3. Reuse observation/records.ts readFanInAttempts and its existing parser. Extend that parser only as needed to preserve dispatched_at, worker_exited_at and fan-in timestamps when present; retain missing fields explicitly. Distinguish final_state (process attempt), mechanical fan-in outcome, task status and goal state. Disclose ended_at meaning when it is observation/write time rather than true process termination. Running intervals retain open end and observedThrough, not invented completion. Current/live projection is a separate asOf view and cannot rewrite frozen facts.
4. Attempt identity must not be run_id alone: wk-prod-anchor is reused. Bind workspace/task plus available dispatch/session/attempt identity and stable source locator; where necessary preserve row position and content fingerprint with explicit rotation/rebase semantics. Session references are opaque scope-qualified identifiers only; never read or emit session message content, UI IDs or provider identity guessed from a missing field.
5. Enumerate full selected fact sets with bounded pages, explicit counts/cursors/hasMore and declared coverage; bounded pages cannot silently become a bounded corpus. Record per-source absent/unsupported/unimported/truncated/read-failed/rotation states, clock precision and event/observed/generated basis. Extend the immutable manifest and task analyzer/prompt/codec to consume these real facts and retain evidence refs through synthesis.
6. Own scripts/analysis/domain-history-facts.mjs --check. Operate actual collectors on configured isolated stores/git/carriers, inspect produced frozen facts AND captured production model request/replay output, and validate source-to-input-to-evidence lineage. Missing/malformed source or implementation is named nonpass for required evidence, not file-existence green or test data treated as live-project evaluation.

## Acceptance Criteria

- [ ] `bash scripts/test.sh plugin/test/domain-history-facts.test.mjs` exits 0; production collectors enumerate goal/AC/task links, actual git objects, task/goal/gate events and worker attempts across pages with exact selected counts, source authority and evidence. Captured analyzer requests contain each enabled fact family and replay output cites those facts.
- [ ] `bash scripts/test.sh plugin/test/domain-history-facts.test.mjs` exits 0; parser cases preserve available dispatch/process-exit/fan-in times, distinguish observed ended_at and open observedThrough intervals, and keep process final_state, fan-in outcome, task done and goal achieved independent under adversarial combinations.
- [ ] `bash scripts/test.sh plugin/test/domain-history-facts.test.mjs` exits 0; repeated wk-prod-anchor run IDs remain distinct attempts, stable source identity survives supported rereads, rotation/truncation/failure/unsupported provider are explicit, opaque session refs carry scope without session content, and live-asOf changes cannot mutate frozen facts.
- [ ] `bash scripts/test.sh plugin/test/domain-history-facts.test.mjs` exits 0; anti-rollback cases preserve legacy observation parser fields, claims schema/default/latest behavior and task-only historical artifacts. Removing a fact family from the model-input path or inventing an end time makes the corresponding negative control fail.
- [ ] `node scripts/analysis/domain-history-facts.mjs --check` exits 0 only on actually collected and consumed facts with auditable matching/evidence; malformed/missing required source, duplicate attempt identity and changed source span/hash each yield named fail/not-evaluated nonzero.

## Definition of Done

- [ ] Evidence records concrete collector/reader call sites, exact frozen scope/counts/pages/coverage, source-to-request-to-citation examples, clock/attempt identity readings and all command exits. Do not claim a model examined data that was only attached to a manifest.
- [ ] Tests use node:test with declared group and scripts/test.sh only, isolated configured stores/git/JSONL carriers, deterministic replay and no live models/builds. Parser extensions preserve existing consumer behavior and are tested against old/new rows.
- [ ] Final criterion and semantic negative controls pass on implementation; all required families are genuinely consumed or remain honestly incomplete. No external repository/task/goal status mutation, consumer dependency or global provider policy change. Record relevant architecture direction checks or unmeasured axes.

## Touches

- packages/quay/src/observation/records.ts
- packages/quay/src/semantic/domain-history/facts.ts (new)
- packages/quay/src/semantic/domain-history/snapshot.ts (new)
- packages/quay/src/semantic/domain-history/task-analyzer.ts (new)
- packages/quay/src/semantic/domain-history/task-prompts.ts (new)
- packages/quay/src/semantic/domain-history/task-codec.ts (new)
- packages/quay/src/semantic/domain-history/capabilities.ts (new)
- plugin/test/domain-history-facts.test.mjs (new)
- scripts/analysis/domain-history-facts.mjs (new)
- tasks/gap-domain-history-goal-commit-attempt-facts.md

## Filing boundary

Initially todo, parent null, strict same-store dependency only. Drivers control readiness. Implementation/replay evidence is separate from subsequent real model evaluation and release.

## Premature-completion correction

2026-12-30 — Corrected the existing approved Q4→Q5 execution order through the lifecycle ABI: Q5 ready→todo because its original dependency `gap-domain-history-task-theme-synthesis` is not accepted/done. The coordinator's pre-landing independent generation/semantic counterexamples persist unchanged in the Q4 landed source; original Q4 acceptance remains absent. Q4 integration is not acceptance. Keep the unchanged dependency and await normal promotion only after it is satisfied; this is not a new requirement, task or scope expansion. The ready→todo retreat inserted no banner in this body; none was removed. Preserve the unchecked state established by retreat and all original wording/history/Touches/extra/goal_ac. No implementation rollback, process/config action, worker termination, goal edit or acceptance-pass claim is part of this correction.

## Blocker

**2026-12-30T01:57:56.252Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 0/8，剩余未勾 8）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：d68f143d-4492-40b2-9631-f28f952b5bdd
