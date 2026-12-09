---
id: gap-provider-abi-offline-write-conformance
title: GitHub Provider offline write behavior conforms to Native ABI
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-routine-finding-task-effect-lineage
---
## Proposal
Add offline behavioral conformance tests for GitHub MCP/fake-`gh` writes compared directly with Native. Cover a non-idempotent transition on an existing task; omitted versus null versus empty updates, including replacement, preservation, and clearing semantics; and refusal/error behavior for invalid status and unsupported fields with unchanged state. Reuse the existing behavioral ABI and provider tests rather than adding a source-text scanner: test assertions must demonstrate actual outcomes, because scanning test prose cannot prove behavior.

## Plan
Extend `packages/quay/test/provider-abi-conformance.test.mjs` with hermetic provider scenarios and use fake `gh`/fixtures so no live GitHub issue is mutated. Reuse the closest existing GitHub create/write/view-model and Native symmetry/store/CAS patterns. Compare normalized reads and error surfaces after each operation. Keep the report's two negative controls as regression acceptance: deleting `kind` and breaking the finding-to-task join in separate mutations must each return explicit `not-evaluated` or failure, never closed/pass. Add implementation changes only if the behavioral comparison exposes a real contract defect; decide on any coverage-inventory scanner only after the behavioral suite reveals an actual remaining gap.

## AC
- [x] Offline differential tests run the same non-idempotent transition against an existing task through GitHub MCP/fake-`gh` and Native; assert the resulting state on both providers and verify the transition was not an idempotent reassertion.
- [x] Differential tests exercise omitted, explicit `null`, and empty updates independently for fields with replacement/preservation/clearing semantics; read back both providers and assert the outcomes are equivalent or record a concrete, intentionally documented ABI exception.
- [x] Invalid status and unsupported-field writes return the expected refusal/error shape on both providers and leave task state unchanged; prove unchanged state by reading it before and after each refused write. Do not use network access or mutate live GitHub issues.
- [x] As report regression controls, delete `kind` from one report fixture and separately break the finding-to-task join in another; each must yield explicit `not-evaluated` or failure, never closed/pass. Save before/after report JSON and exit status at `docs/analysis/evidence/gap-provider-abi-offline-write-conformance-closed-loop-before.json` and `docs/analysis/evidence/gap-provider-abi-offline-write-conformance-closed-loop-after.json`, using this exact command from the task worktree for both captures: `node --experimental-strip-types plugin/scripts/discovery-closed-loop-report.ts --host=quay=/data/home/yale/work/quay --since=2026-12-08T15:35:00Z --routine=semantic-dedup-scan --routine=architecture-analysis --json`

## DoD
- [x] Land hermetic behavioral tests that exercise the real GitHub Provider MCP/fake-`gh` operation path and Native ABI in comparable disposable fixtures; any source fix is justified by an observed mismatch, not added speculatively. Keep tracked before/after report JSON and command exit statuses as regression evidence.
- [x] Run the differential tests against both provider implementations and verify real operation results, refusal responses, and unchanged state on refusal. Decide from these behavioral results whether a remaining inventory gap exists; a scanner-only assertion or test-text match does not satisfy DoD. Both report negative controls must remain effective against the shipped report code.
- L_D archguard(package dependency cycles): cycles=0, maxScc=1, evaluated=true (fresh snapshot of this task worktree at 9cc6e822c)

## Touches
- `packages/quay/test/provider-abi-conformance.test.mjs`
- `packages/quay-github/test/create.test.mjs`
- `packages/quay-github/test/write.test.mjs`
- `packages/quay-github/test/view-model.test.mjs`
- `packages/quay-native/test/abi-symmetry.mjs`
- `packages/quay-native/test/characterization-store-write.test.mjs`
- `packages/quay-native/test/cas-write.test.mjs`
- `plugin/test/discovery-closed-loop-report.test.mjs`
- `packages/quay-github/src/github-client.ts`
- `packages/quay-native/src/mcp-server.ts`
- `docs/analysis/evidence/gap-provider-abi-offline-write-conformance-closed-loop-before.json` (new)
- `docs/analysis/evidence/gap-provider-abi-offline-write-conformance-closed-loop-after.json` (new)
- `tasks/gap-provider-abi-offline-write-conformance.md`