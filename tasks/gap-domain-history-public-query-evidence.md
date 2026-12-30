---
id: gap-domain-history-public-query-evidence
title: Public domain-history CLI, snapshot-bound queries and frozen raw evidence
status: ready
labels:
  - gap
  - domain-history
parent: null
children: []
extra:
  schema: execution
  acceptance: bash scripts/test.sh plugin/test/domain-history-cli.test.mjs && node
    scripts/analysis/domain-history-query.mjs --check
depends_on:
  - gap-domain-history-goal-commit-attempt-facts
  - gap-domain-history-identity-legacy-report-compat
goal_ac: AC-1107
---
## Proposal

Expose supported headless domain-history plan/run/status/show/query/evidence/validate/cancel commands through the existing report service for GOAL-932 / AC-1107. CLI first; this is not a new metadata-only framework, UI/session API, report engine or Atlas packing layer. Quay owns complete immutable domain artifacts independently. Cloudpit may consume Quay and locally join sessions, but Quay must have no Cloudpit routes, callback, checkout/service/profile dependency or session-content access. An optional graph cannot block whole-report publication or reads.

<!-- dedup-ref --> Granularity decision: independently verifiable public-query/evidence boundary, with exact same-store dependencies on gap-domain-history-goal-commit-attempt-facts and gap-domain-history-identity-legacy-report-compat. ABI CLI/report overlap scans found no unrelated open peer; coordinator instrument found only the cohort contract task. Shared CLI/module changes are intentionally serial, not a reason to collapse acceptance. Leave old done PEC/GOAL-923/929/931 records and active GOAL-920 obligations unchanged.

## Plan

1. Extend existing cli/report.ts and cli/help.ts. Parse a real --kind selector, declare supported kinds/commands through the shipping capability module and reject unknown kinds before a run/read fallback. Omitted kind retains legacy claims schema/latest/default semantics. Route all public commands to the same report-service/run-store and domain analyzer; no duplicate transport/role/driver infrastructure.
2. Add domain-history/query.ts with explicit task/theme/member/relation/development/open-item/fact/evidence queries over one immutable report snapshot. Cursor identity binds workspace scope, analysis/run, report/source hash, normalized query/filter/order and query snapshot. Reject changed-query, foreign-scope/run/hash or malformed cursors loudly; never silently start over or query current worktree instead.
3. Return exact counts, returned count, next cursor and hasMore with explicit coverage; paginate bounded response pages without silently truncating the selected corpus or packing it into Atlas. Whole-report show and decomposed queries must agree and preserve typed fields, original relation semantics and unknown states.
4. Evidence reads return frozen raw source content/spans and refs with verified contentHash/excerptHash from the accepted frozen input, not today's worktree or arbitrary filesystem URL. Reject traversal/cross-scope/current-file substitutions. Source now changed/deleted is a freshness fact, not permission to replace historical evidence; corruption/missing frozen raw bytes is a named nonpass/not-evaluated.
5. Enforce kind-specific latest eligibility/read rules while leaving old claims latest untouched. Public status/cancel honor durable run IDs, explicit cancellation boundary and terminal semantics. Preserve the existing lanes contract: five lanes plus overflow remains loop pulse, no schema-breaking reinterpretation as domain themes. HTTP/MCP changes are only thin adapters if an existing touched adapter needs them; do not require all transports or new consumer routes.
6. Own scripts/analysis/domain-history-query.mjs --check and docs/references/domain-history-cli.md. Operate the actual public CLI against produced replay-backed report/frozen-source artifacts, compare query/whole-report/evidence readings and capability/help declarations, and run named cursor/evidence/kind/legacy negative controls. Missing/malformed artifacts or implementation is nonpass, not test -f or declared-success green.

## Acceptance Criteria

- [x] `bash scripts/test.sh plugin/test/domain-history-cli.test.mjs` exits 0; public CLI plan/run/status/show/query/evidence/validate/cancel execute through one production service on isolated configured replay stores, --kind is parsed/documented/capability-declared, unknown kind refuses before fallback and detached/cancel terminals retain durable identity.
- [x] `bash scripts/test.sh plugin/test/domain-history-cli.test.mjs` exits 0; paginated full enumeration equals immutable report counts/fields, hasMore is accurate and foreign-scope/run/hash/query-snapshot cursors reject. Cases exceed one page and include exact empty versus absent/unsupported readings, not a single-page tautology.
- [x] `bash scripts/test.sh plugin/test/domain-history-cli.test.mjs` exits 0; after changing/deleting live task sources, evidence still returns frozen raw spans with verified content/excerpt hashes, while corrupt/missing frozen bytes, traversal and current-worktree substitutions produce named nonpass.
- [x] `bash scripts/test.sh plugin/test/domain-history-cli.test.mjs` exits 0; anti-rollback checks preserve claims quay-report/v1/default/latest and kind isolation, direct transport, and existing five-lane/overflow loop-pulse contract. No consumer/session route or Atlas packing is introduced.
- [x] `node scripts/analysis/domain-history-query.mjs --check` exits 0 only after actual public-command/query/evidence validation; changed cursor bindings, swapped evidence, missing implementation/artifacts and a domain-to-claims latest overwrite are each rejected by semantic negative controls.

## Definition of Done

- [x] Evidence retains public command transcript/exit codes, report/run/snapshot identity, complete pagination counts and frozen raw evidence verification with changed/deleted current-source controls. Capability/help examples match actual supported behavior, not a source-only declaration.
- [x] Node tests declare groups, own their configured workspaces/processes and use scripts/test.sh only; no live models, builds, consumer service or new all-transport acceptance prerequisite. All final criterion arms are exercised on shipping code.
- [x] Whole immutable report remains authoritative and independently accessible; invalid graph does not deny publication/evidence. Old schema/latest/default, lanes and direct-transport anti-rollback arms pass; no external task IDs/dependencies or changes to old goal/task records.

## Evidence

- `bash scripts/test.sh plugin/test/domain-history-cli.test.mjs` → 13/13 pass, exit 0 (arms 1a/1b/1c one-service+kind selector, 2a/2b/2c/2d enumeration+cursors+empty-vs-absent, 3a/3b/3c frozen evidence + substituted/corrupt/missing/traversal, 4a/4b anti-rollback + no new route, 5 the criterion).
- `node scripts/analysis/domain-history-query.mjs --check` → 12 pass / 0 fail / 0 not-evaluated, exit 0; exit 1 under each of `--inject-control-failure evidence-substitution|cursor-scope|antirollback|no-implementation` (each control is load-bearing).
- Real report produced by the PUBLIC CLI in an isolated configured workspace with recorded shard answers (zero model calls): run `rep-20261230T084336Z-a6c358`, artifact `domain-report:402c167d05461d02`, snapshot `dh-snap:07a231ddd7734616…`; the installed snapshot re-derives the report's own `identity.sourceHash` (`4441ff0004ed7d4a…`, 5 fact-family rows folded). This is that run's transcript — the ids are workspace-derived (a fresh mkdtemp per run), while the criterion prints and re-checks the same fields every time it is run.
- Pagination: page-size-1 enumeration of all five report collections reconstructs each collection item-for-item with exact counts (plus the `member`/`evidence` projections, whose counts are recomputed from the report rather than taken from the query); foreign scope / foreign report (another run) / foreign query (page size) / malformed / `position-drift` cursors all exit 1.
- Evidence: `ev-task-001` returns the frozen bytes with re-verified rawHash/excerptHash and is byte-identical after the live task file is edited and deleted; a snapshot re-frozen from the current worktree is `frozen-source-mismatch` (exit 1), an absent one `frozen-source-missing` (exit 3), edited frozen bytes `corrupt-frozen-bytes`, a traversal locator `locator-refused`.
- Anti-rollback: claims `quay-report/v1` still publishes and reads through `report show`; the claims `.quay/reports/latest.json` is byte-identical across domain runs; the domain pointer is kind-isolated; `quay lanes` still reports 5 lanes + `overflow`.
- Scoped gate `bash scripts/test.sh --for-task gap-domain-history-public-query-evidence --allow-thin` → 91/91 pass, exit 0, re-run after every develop advance (last: develop `ed1cd79b9`, recorded in `.quay/scoped-gate-cache.json`); `anti-drift-touches-check` → 8 changed files, all within the declared Touches; `registry-bare-filename-scan --check` exit 0.

## Dark-axis record (ADR-007)

- L_D archguard: package-cycles=0, maxScc=1, scope=packages/quay/src, head=a6f802c52, evaluated=true (the new `semantic/domain-history/query.ts` is a leaf reader: it imports the contract/facts/kernel only, and the one new edge `report-readings → report-service` closes no SCC).
- 该轴仍暗,理由:L_G（重复实现/神包）未在本轮单独取读数 —— 本改动新增一个纯读取模块并复用既有 contract/facts/service，未新建第二套解析或存储。

## Touches

- packages/quay/src/cli/report.ts
- packages/quay/src/cli/help.ts
- packages/quay/src/report/report-readings.ts
- packages/quay/src/semantic/domain-history/query.ts (new)
- packages/quay/src/semantic/domain-history/capabilities.ts (new)
- docs/references/domain-history-cli.md (new)
- plugin/test/domain-history-cli.test.mjs (new)
- scripts/analysis/domain-history-query.mjs (new)
- tasks/gap-domain-history-public-query-evidence.md

## Filing boundary

Initially todo, parent null, strict same-store dependencies. Drivers decide readiness. Public replay/implementation evidence does not substitute for the real-project model evaluation or actual release tasks.

## Blocker

**2026-12-30T09:31:12.792Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: The input did not match the regular expression /usage: quay report <plan\|run\|status\|cancel\|show\|latest\|validate\|preview>/. Input: [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/full-suite-runner-cgroup.test.mjs,plugin/test/full-suite-runner-cgroup.test.mjs,plugin/test/quay-semantic-store-replay.test.mjs,plugin/test/quay-semantic-store-replay.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：b55de88c-b361-4177-87b0-c6a995e36020
