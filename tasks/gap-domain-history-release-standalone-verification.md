---
id: gap-domain-history-release-standalone-verification
title: Actual domain-history build/release and clean installed headless verification
status: todo
labels:
  - gap
  - domain-history
  - release
parent: null
children: []
extra:
  schema: execution
  acceptance: bash scripts/test.sh
    plugin/test/domain-history-release-checker.test.mjs && node
    scripts/analysis/domain-history-release.mjs --check
depends_on:
  - gap-domain-history-real-project-evaluation
goal_ac: AC-1109
---
## Proposal

Perform actual standard Quay build/release and clean installed-artifact headless verification for GOAL-932 / AC-1109 after real-project source/model evidence. Source complete, built, released, installed and deployed are distinct evidence states; merged code or a local source replay is not a released capability. The installed Quay artifact must provide domain-history independently of any Cloudpit checkout, service, profiles, UI or sessions. Preserve old claims schema/default/latest and kind isolation. Immutable whole-domain reports are authoritative; optional graph availability cannot block them.

<!-- dedup-ref --> Granularity decision: independent actual delivery/installed-artifact boundary, with exact same-store dependency on gap-domain-history-real-project-evaluation. Earlier completed PEC/GOAL-923/929/931 delivery claims do not cover this new capability and remain untouched; GOAL-920 obligations stay intact. Coordinator's root-file pass found no unrelated open peer. No Cloudpit task IDs, consumer acceptance prerequisite or unrelated live service restart is permitted.

## Plan

1. Use the existing discovered standard delivery mechanisms: packages/quay/scripts/package.sh builds and npm-packs the artifact; packages/quay/scripts/build-dist.mjs and build-plugin-dist.mjs own bundling; plugin/scripts/release-cut.sh and its release-cut.mjs renderer own the standard release protocol/channel when a release cut is required. Read their current help/protocol and delivery manifests at execution time, not a remembered command sequence. Do not create a second release system or modify release policy to make this task pass.
2. Execute a REAL build/release as its own delivery action with actual output artifacts. Never invoke build inside scripts/test.sh tests, checker --check, fan-in or automatic test validation. Subsequent tests/checkers consume prebuilt output and report missing artifacts honestly. Include independently consumable versioned contract/capabilities/representative fixtures in the immutable release using existing packaging hooks, with minimal packaging-closure edits only if required.
3. Bind source implementation/evaluation revision, release tag/version/channel, build commands, artifact digest, manifest commit/version/digests and actual installed binary identity. Verify the release contains the implementation and prior real-project evidence; do not demand equality to an unrelated moving HEAD. No source-path fallback, symlink-to-checkout installation or stale dist reuse can satisfy the installed arm.
4. Install the produced artifact in a clean headless environment with no Cloudpit checkout/service/profile and no Quay source tree available. Through that installed public CLI operate capabilities, plan, run with full recorded-reply replay, status, show, query, evidence, validate and explicit cancel on an isolated run. Exercise nonterminal/terminal semantics, whole-report/queries/frozen raw evidence, unknown-kind refusal, kind-specific latest and legacy claims compatibility. Reuse the previously recorded real replies; this is not another live-model evaluation.
5. The user approved release verification via the existing authorized standard channel. If irreversible publishing needs a destination/credential/authorization that is unspecified, do not invent one: park/report that exact missing release step and retain unfinished acceptance. Do not substitute a local tarball for a claimed published release or claim a deployment that did not occur. No unrelated services are restarted.
6. Write docs/evidence/domain-history-release.json and .md. Own scripts/analysis/domain-history-release.mjs --check: read actual build/release/install manifests and installed-command readings, recompute digests/provenance/contract-fixture consistency and distinguish source/built/released/installed/deployed. --check must not build/publish/install or call models. Absent/malformed evidence is named fail/not-evaluated nonzero; private synthetic checker fixtures can test rejection but can never satisfy actual release evidence.

## Acceptance Criteria

- [ ] `node scripts/analysis/domain-history-release.mjs --check` exits 0 only with actual standard build/release artifact evidence, source/evaluation binding, immutable contract/capabilities/fixture payload and manifest commit/version/digests. An existing unrelated tarball, stale dist or source-only test result is rejected; required unspecified publishing destination leaves the release arm unfinished.
- [ ] `node scripts/analysis/domain-history-release.mjs --check` exits 0 after verifying clean INSTALLED-artifact capabilities/plan/run-replay/status/show/query/evidence/validate/cancel command readings without Cloudpit or source checkout. Installed binary/artifact identity and no source-path fallback are demonstrated, not inferred from package existence.
- [ ] `node scripts/analysis/domain-history-release.mjs --check` exits 0 only when installed default claims schema/latest and kind isolation survive domain success/failure/cancel, frozen evidence verifies and unknown kinds refuse; build/release/installed/deployed states remain separately evidenced without a fabricated deployment claim.
- [ ] `bash scripts/test.sh plugin/test/domain-history-release-checker.test.mjs` exits 0 with nonzero node:test cases covering correct private positive evidence and negative controls for absent/malformed/swapped manifest, wrong version/commit/digest, source fallback, stale dist, replay-only publication claim and missing installed readings. Tests and checker never spawn a build/publish/install or live model.

## Definition of Done

- [ ] Actual build/release/install/public-command evidence is durable and digest-bound, with exact commands/exits, artifact and installed identity, standard channel/version and required prior evaluation references. A source-complete or merely built state cannot be promoted into a release/install/deploy claim.
- [ ] Required delivery and installed correctness arms genuinely pass; absent credentials/destination/authorization/resources keep the task unfinished with an exact resume prerequisite, never pass-external/done. No unrelated live service restart or consumer acceptance is introduced.
- [ ] Checker tests use scripts/test.sh only and prebuilt/private evidence; no nested builds in tests/fan-in. Final --check consumes authentic producer evidence, rejects synthetic substitution and preserves old schema/default/latest. Operate existing release tooling rather than editing protocol/goal/task history to waive failures.

## Touches

- packages/quay/package.json
- packages/quay/scripts/package.sh
- packages/quay/scripts/build-dist.mjs
- packages/quay/scripts/build-plugin-dist.mjs
- scripts/analysis/domain-history-release.mjs (new)
- docs/evidence/domain-history-release.json (new)
- docs/evidence/domain-history-release.md (new)
- plugin/test/domain-history-release-checker.test.mjs (new)
- tasks/gap-domain-history-release-standalone-verification.md

## Filing boundary

Initially todo, parent null, strict same-store dependency. Filing performs no build/publish/install. Existing release tools are operation references, not permission to rewrite their protocol or to publish to an invented destination. Any additional concrete tracked delivery-manifest edits required by the standard tool must be declared through the task ABI before editing; never substitute a directory-wide Touches.