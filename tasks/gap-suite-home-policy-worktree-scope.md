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

- [x] With no matching workspace rule, omitted mode and global default resolve to isolated; an unscoped inherit entry is rejected or ignored as invalid rather than applying globally; an explicit environment override cannot silently broaden inherit beyond the declared workspace.
- [x] In a hermetic Git fixture with a primary checkout and linked worktree, exact worktree rule wins over source-root rule, source-root rule applies to a linked worktree only when the Git common-dir/top-level validation succeeds, and an explicit worktree isolated rule overrides source-root inherit.
- [x] Symlink and canonical path spellings of the same workspace match after best-effort realpath; when realpath fails, matching safely falls back to normalized supplied-root equality.
- [x] Non-Git, bare-repository, rev-parse failure, missing/invalid common-dir, and `show-toplevel != supplied root` cases match only the supplied root and never infer a parent/source workspace; tests assert each fallback outcome explicitly.
- [x] `node --test plugin/test/full-suite-runner-provider-home-isolation.test.mjs` and the added shipped-artifact regression test pass, proving the full-suite-runner and worker-driver bundled consumers derive from the same source policy and keep isolation as the default.

## DoD

A real Quay fan-in suite has run in a linked task worktree using the source-built Quay artifacts and an explicit workspace-scoped inherit rule; its structured output identifies the selected scope and effective mode, suite completion is complete (planned files accounted for, no incomplete marker), and the evidence names the built artifact identity so a cache-only hotfix cannot satisfy the result. The full-suite-runner source remains isolated by default when no explicit workspace scope matches.

## Dark axis (ADR-007)

- L_G archguard(package, scope=4747cc54 plugin/scripts): cycles=0 maxScc=1 evaluated=true — 未新增依赖边（worker-fan-in.ts 早已 import full-suite-runner.ts），本轮只加纯函数与两个调用点。

## Evidence

- DoD run (source runner, linked task worktree): `XDG_CONFIG_HOME=<tmpcfg> node --experimental-strip-types plugin/scripts/full-suite-runner.ts --buckets gap-suite-home-policy-worktree-scope --root /data/home/yale/work/quay-worktrees/gap-suite-home-policy-worktree-scope --state-dir <wt>/.quay --runner inner --log-file /tmp/suite-home-policy-fanin3.log`
- selected scope + effective mode (structured): `suite-home-policy {"mode":"inherit","reason":"worktree-scope","scope":"/home/yale/work/quay-worktrees/gap-suite-home-policy-worktree-scope","root":"/data/home/yale/work/quay-worktrees/gap-suite-home-policy-worktree-scope","sourceWorkspace":"/data/home/yale/work/quay","config":{"path":"<tmpcfg>/quay/suite-home-mode","state":"read"},"rejected":[]}`
- carrier rule used: `inherit /home/yale/work/quay-worktrees/gap-suite-home-policy-worktree-scope` — an explicit WORKSPACE-scoped rule in an isolated XDG_CONFIG_HOME; the machine carrier at `~/.config/quay/suite-home-mode` was NOT edited.
- suite completion: plannedFiles=1174 terminalFiles=1174 completeness=complete plannedManifestSource=`probe:test.sh --list-files`; no SUITE-INCOMPLETE marker in the log.
- suite outcome: tests=14247 pass=14245 fail=2 state=red — both reds are NOT this task's surface: (a) `select-tests-for-touches` AC3 names `plugin/test/throughput-ab-goaloutcome-guardrails.test.mjs`, which develop added in 19d5269e6 and scan-scope-declarations.json never declared (fails standalone too); (b) `help-contract-incompatible-behaviors` AC1 passes standalone 4/4 and reds only at 23 lanes, where other tests write `.quay` and its "zero .quay mtime change" assertion fires.
- built artifact identity: the real build step (`node packages/quay/scripts/build-plugin-dist.mjs`) produced `plugin/scripts/dist/full-suite-runner.js` sha256=ed34e141f9745254bac7605338be38a53a4c9fccef6ddff42e7ab2f6893f0b2e and `plugin/scripts/dist/worker-driver.js` sha256=19f7dbc34dba7fe7e89eddd6d0ab7397cd4004495f40a7504581c4f191450aac at the implementation commit; the shipped-artifact test read BOTH bundles (all sentinels present) and its negative control reds the SAME detection when a sentinel is stripped from a copy.
- a cache-only hotfix cannot satisfy this: `suite-home-policy`, `resolveSuiteHomePolicy` and `QUAY_SUITE_HOME_SCOPE` each occur 0 times in `~/.claude/plugins/cache/quay/quay/0.36.0/scripts/dist/{full-suite-runner,worker-driver}.js`.
- default isolation: with no matching rule the same source resolves `mode=isolated reason=default`; the runner arm with an unscoped `inherit` line in the carrier still isolated the suite HOME and reported the rule as rejected.
- round 3 (2026-12-16) — the two blocking reds re-measured, and the develop-wide one fixed at its source. `select-tests-for-touches` AC3 is red on **develop itself**: the fan-in `~baseline-` arm (detached worktree @ develop) reproduces it verbatim (`unclassified: 1` = `plugin/test/throughput-ab-goaloutcome-guardrails.test.mjs`, `declared 47 + exempt 4 != detected 52`), and the A/B classified it `changed-assertion` only because the branch arm records a `__PERFILE_FAILURE__` token while the baseline arm records the spec name — the SAME red point at two granularities. It is now declared under the existing `goals/` scope: `plugin/test/throughput-ab-goaloutcome-guardrails.test.mjs` reads ONE named goal record (`AC-986`) out of the LIVE `goals/` store and executes its criterion against fixture carriers (it ratchets no inventory), exactly like its declared siblings ac247/ac248/ac249/ac250. Readings after the fix: `node --experimental-strip-types plugin/scripts/select-tests-for-touches.ts --scan-scope-audit` ⇒ `declared: 48 exempt: 4 unclassified: 0`, exit 0; `node --test plugin/test/select-tests-for-touches.test.mjs` ⇒ tests 35 / pass 35 / fail 0 (both with the worktree's prebuilt dist in place — without it AC10/AC11 exit 3 PREBUILT_DIST_MISSING, a precondition reading, not a test failure).
- round 3 — `tmux-isolated.test.mjs` is a foreign load flake, not this delta: `node --test plugin/test/tmux-isolated.test.mjs` ⇒ tests 5 / pass 5 (re-measured this round, and it also passed in the fan-in's light `~rerun` arm); only the 23-lane full suite produced `server exited unexpectedly` where AC2 expects `no server running` (tmux server-exit vs socket-cleanup race). No file of this task is in its import graph.
- round 3 — re-verified this task's own AC5 surface on the merged tree: `node --test plugin/test/full-suite-runner-provider-home-isolation.test.mjs` ⇒ tests 11 / pass 11 / fail 0; `node --test plugin/test/plugin-test-spawns-vendored-bundle.test.mjs` ⇒ tests 3 / pass 3 / fail 0 after the real build step, which reproduced `plugin/scripts/dist/full-suite-runner.js` sha256=ed34e141… unchanged and rebuilt `worker-driver.js` as sha256=ef54a7e3… from the develop-advanced source (the recorded 19f7dbc3… is the implementation-commit identity).

## Touches

- plugin/scripts/full-suite-runner.ts
- plugin/scripts/worker-fan-in.ts
- plugin/scripts/scan-scope-declarations.json
- plugin/test/full-suite-runner-provider-home-isolation.test.mjs
- plugin/test/plugin-test-spawns-vendored-bundle.test.mjs
- tasks/gap-suite-home-policy-worktree-scope.md

## Blocker

**2026-12-16T09:02:12.494Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: audit must be clean: [baseline A/B: HARD RED (changed-assertion) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/tmux-isolated.test.mjs,plugin/test/tmux-isolated.test.mjs changed=plugin/test/select-tests-for-touches.test.mjs]
- run_id：wk-prod-anchor
