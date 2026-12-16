---
id: gap-suite-home-policy-worktree-scope
title: suite HOME policy must resolve explicit workspace scopes across linked
  worktrees
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

`gap-suite-child-provider-home-isolation` already implemented the core per-run provider HOME isolation, but a local 0.36.0 installed-dist hotfix showed that its escape hatch policy can be applied only to a primary checkout path and miss the linked worktree used by fan-in. That cache-only patch is not a shippable fix: upgrades can overwrite it. Implement the policy in Quay source so the generated full-suite-runner and worker-driver artifacts use the same resolver. The portable policy is: isolated is the global default; inherit applies only to an explicitly matching workspace; exact worktree scope overrides exact source-workspace scope, which overrides the global default. Canonicalize paths best-effort with realpath so symlink aliases compare correctly. For non-Git roots, bare repositories, failed Git resolution, missing common dirs, or a root that does not equal Git's reported top-level, match only the supplied root and do not widen scope. Keep unresolved/invalid cases distinct from a successful scope match.

<!-- dedup-ref -->Related but not duplicate: `gap-suite-child-provider-home-isolation` (done) established isolated per-run HOME and the explicit inherit mode; this task fixes workspace/worktree scope resolution and ensures that behavior ships from source rather than a local dist patch.

## Plan

1. Trace the existing resolver source, full-suite-runner call site, worker-driver bundled call site, and dist build path. Keep a single source of truth and avoid a second hand-maintained resolver copy.
2. Implement explicit scope parsing and specificity: exact worktree, then validated source workspace, then isolated global default. An inherit rule without an explicit workspace scope must not become a global inherit.
3. Add hermetic tests for mode selection, path canonicalization, and every fail-closed fallback, plus a shipped-artifact check proving both produced consumers contain/use the same policy.
4. Run the focused tests and the actual Quay fan-in suite in a linked worktree with an explicitly scoped policy; record the selected scope and suite outcome without relying on the machine-local cache patch.

## AC

- [ ] With no matching workspace rule, omitted mode and global default resolve to isolated; an unscoped inherit entry is rejected or ignored as invalid rather than applying globally; an explicit environment override cannot silently broaden inherit beyond the declared workspace.
- [ ] In a hermetic Git fixture with a primary checkout and linked worktree, exact worktree rule wins over source-root rule, source-root rule applies to a linked worktree only when the Git common-dir/top-level validation succeeds, and an explicit worktree isolated rule overrides source-root inherit.
- [ ] Symlink and canonical path spellings of the same workspace match after best-effort realpath; when realpath fails, matching safely falls back to normalized supplied-root equality.
- [ ] Non-Git, bare-repository, rev-parse failure, missing/invalid common-dir, and `show-toplevel != supplied root` cases match only the supplied root and never infer a parent/source workspace; tests assert each fallback outcome explicitly.
- [ ] `node --test plugin/test/full-suite-runner-provider-home-isolation.test.mjs` and the added shipped-artifact regression test pass, proving the full-suite-runner and worker-driver bundled consumers derive from the same source policy and keep isolation as the default.

## DoD

A real Quay fan-in suite has run in a linked task worktree using the source-built Quay artifacts and an explicit workspace-scoped inherit rule; its structured output identifies the selected scope and effective mode, suite completion is complete (planned files accounted for, no incomplete marker), and the evidence names the built artifact identity so a cache-only hotfix cannot satisfy the result. The full-suite-runner source remains isolated by default when no explicit workspace scope matches.

## Touches

- plugin/scripts/full-suite-runner.ts
- plugin/scripts/worker-fan-in.ts
- plugin/test/full-suite-runner-provider-home-isolation.test.mjs
- plugin/test/plugin-test-spawns-vendored-bundle.test.mjs
- tasks/gap-suite-home-policy-worktree-scope.md