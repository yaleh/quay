---
id: gap-domain-history-authority-aware-snapshot
title: Domain-history authority-aware corpus selection and immutable source snapshot
status: ready
labels:
  - gap
  - domain-history
parent: null
children: []
extra:
  schema: execution
  acceptance: bash scripts/test.sh plugin/test/domain-history-snapshot.test.mjs &&
    node scripts/analysis/domain-history-snapshot.mjs --check
depends_on:
  - gap-domain-history-contract-capabilities
goal_ac: AC-1102
---
## Proposal

Implement an explicit, reproducible domain-history corpus and immutable source manifest for GOAL-932 / AC-1102. Corpus roots/all tasks/closure are analysis inputs; a display window is not a corpus filter. Freeze complete selected inputs and citation text before planning or generation. Quay owns this independently: no Cloudpit runtime/service/profile/session-content dependency and no callback. Preserve existing claims behavior and the active GOAL-920 obligations; a whole domain report, not its optional graph projection, is authoritative.

<!-- dedup-ref --> Reuse the field authority established by completed gap-task-store-read-authority-develop-ref without changing general provider status policy: native task status is ref-authoritative while body/dependencies and other ABI fields may be worktree-authoritative. Granularity decision: separate snapshot acceptance from gap-domain-history-contract-capabilities; strict same-store dependency is declared in frontmatter. The coordinator's granularity pass found only the newly filed contract peer, no other open peer; intentional shared-file overlap is serial development, not permission to merge acceptance boundaries.

## Plan

1. Add semantic/domain-history/snapshot.ts consuming the shipping contract and narrow source registry. Extend existing report/report-snapshot.ts and semantic/report-plan.ts, not a parallel report store or second provider reader. Represent workspace scope, provider, requested roots/closure/all-tasks mode, resolved IDs, explicit exclusions, source family states, authority per field, source/ref provenance and a content-addressed manifest.
2. Enumerate all selected tasks through the existing Provider ABI with complete pagination and closure semantics. No implicit now-minus-seven-days, first-500-tasks, section-char truncation or display-window filtering. Unsupported provider operations/fallbacks are named coverage facts; missing source, unsupported source and evaluated-zero are distinct. Initial collectors are task/section collectors with an extensible manifest; goal/commit/attempt families remain explicitly unsupported/unimported until their collector task implements them.
3. Reuse semantic/section-contract.ts's existing scanner for all occurrences and raw source spans. Preserve full frozen body bytes and raw citation content/excerpts alongside hashes, including repeated headings and noncanonical sections; do not invent another heading parser. If scanner interfaces need a span extension, preserve current claims semantics and canonicalization behavior.
4. Freeze actual field readings plus their authority (native status/ref SHA versus worktree body/deps/labels as supplied), rather than falsely describing the whole task row as one ref blob. Bind the zero-model plan fingerprint and execution plan to the same frozen manifest and selection. On concurrent source changes either reject and require an explicit replan, or execute EXACTLY the accepted frozen plan. Never silently refreeze/expand/trim corpus during execution.
5. Validate workspace-scoped locators before reads; reject traversal, cross-workspace claims, hostile symlink/path escapes and arbitrary file URLs. Preserve truncation/read/rotation/incompleteness diagnostics in the manifest; an incomplete read is never advertised as complete analysis. Source hash covers the exact semantic inputs, authority and selection, not mutable display preferences or a guessed current timestamp.
6. Own scripts/analysis/domain-history-snapshot.mjs --check. Import shipping semantic checks, read actual source-produced snapshot/plan artifacts exercised by the checker, recompute selection/hash/span invariants and emit named fail/not-evaluated nonzero on absent/malformed input. Do not merely check file presence, fixtures asserting their own hashes, or a marker saying snapshot complete.

## Acceptance Criteria

- [ ] `bash scripts/test.sh plugin/test/domain-history-snapshot.test.mjs` exits 0 with executed node:test cases for explicit roots, all-tasks pagination, closure/exclusions, display-only windows, repeated headings/full raw spans, no hidden date/task/section cutoff and absent versus evaluated-zero coverage.
- [ ] `bash scripts/test.sh plugin/test/domain-history-snapshot.test.mjs` exits 0; a configured temporary native workspace with divergent ref status and worktree body/deps freezes the correct per-field values/provenance, and a source edit between plan and execution deterministically rejects/replans explicitly or executes the unchanged frozen plan.
- [ ] `bash scripts/test.sh plugin/test/domain-history-snapshot.test.mjs` exits 0; truncated/unreadable/unsupported providers and hostile/cross-scope locators produce named nonpass/coverage, never empty-success. Anti-rollback cases keep legacy claims snapshot/schema/latest/default behavior unchanged.
- [ ] `node scripts/analysis/domain-history-snapshot.mjs --check` exits 0 only after validating actual produced manifest, plan fingerprint, complete raw spans and content hashes with shipping code; changing a frozen body/hash, selected root or authority provenance is detected by named negative-control arms.

## Definition of Done

- [ ] Operate freeze and plan via existing production builders against an isolated configured source workspace; Evidence records exact selected IDs/exclusions, field authorities, snapshot/plan hashes, source change policy, commands and real exit codes. This is zero-model mechanism evidence, not the later live-project evaluation.
- [ ] Replay and tamper controls actually exercise shipping snapshot/plan readers, not a duplicate parser. scripts/test.sh is the only test entrypoint; tests are isolated, declare their group, make no live model calls and run no builds.
- [ ] Final criterion passes on the implemented files; missing families remain honestly unsupported rather than fake zero. No changes to global provider status policy, old goal/task records or external repository files. Record dependency-direction evidence or explicitly unmeasured axes.

## Touches

- packages/quay/src/report/report-snapshot.ts
- packages/quay/src/semantic/report-plan.ts
- packages/quay/src/semantic/section-contract.ts
- packages/quay/src/semantic/domain-history/snapshot.ts (new)
- plugin/test/domain-history-snapshot.test.mjs (new)
- scripts/analysis/domain-history-snapshot.mjs (new)
- tasks/gap-domain-history-authority-aware-snapshot.md

## Filing boundary

Initially todo, parent null, exact same-store dependencies only. Read-back absent-on-merge-target is synchronization pending, not evidence of implementation completion. Drivers control subsequent readiness; the filer does not run acceptance commands.