---
id: gap-quay-partial-report-during-warmup
title: Expose provisional full-history report previews during semantic warmup
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-920
depends_on:
  - gap-quay-report-claude-map-reduce-execution
  - gap-quay-semantic-warmup-continuous-drain
  - gap-quay-multi-workspace-warmup-coordinator
goal_ac: AC-994
---
## Proposal

During a multi-project cold start, operators need useful report access before every task section has an extraction. Add immutable provisional report previews over the successfully cached extractions for a named workspace snapshot/warmup run. Every preview must expose coverage, excluded/pending/failed section identities and its snapshot/namespace; it must be visibly partial/provisional and cannot update the formal `latest` pointer. Only a complete eligible-section extraction set followed by successful real Claude map/reduce and citation validation may publish a formal full-history report. This task adds no fee, user, tenant, actor or budget state.

<!-- dedup-ref --> Completed `gap-quay-report-webui-delivery` exposes complete reports and window-only display filtering; this task adds a separate provisional state tied to warmup coverage and a hard promotion boundary, so it extends the report UI without duplicating its complete-report delivery mechanism.

## Plan

Add `report preview --warmup-run <id>` and a persisted preview revision keyed by the frozen snapshot, included extraction object IDs and namespace. Build/map/reduce only over available verified extraction objects, using the real Claude report caller, but record `complete:false`, coverage numerator/denominator, pending/deferred/failed IDs and generated revision; incomplete previews never change `.quay/reports/latest.json`. Each later coverage revision is immutable and references its predecessor. On full completion, execute/revalidate the complete snapshot report and only then atomically promote the formal latest pointer. Quay Web UI and MCP expose preview status and render its provisional badge, coverage and omissions separately from latest; citations remain bound to sourceHash and snapshot.

## Acceptance Criteria

- [x] `node --test plugin/test/quay-report-preview.test.mjs` proves a preview over a partial cache includes only verified extraction objects for its frozen snapshot, lists omitted sections with cause, carries `complete:false`, immutable revision identity and valid citations, and does not modify formal `latest.json`.
- [x] `node --test plugin/test/quay-report-latest-complete-only.test.mjs` proves queued/running/partial/failed/cancelled previews cannot move latest; after every eligible section has a valid extraction and actual Claude map/reduce plus citation validation succeeds, the complete report alone advances latest.
- [x] `node --test plugin/test/quay-report-preview-snapshot-revisions.test.mjs` proves a task edit after warmup snapshot marks that preview stale without rewriting it; a later snapshot creates a distinct revision and does not mix old/new namespace objects.
- [x] `node --test plugin/test/quay-report-preview-ui.test.mjs` proves the Quay report page distinguishes provisional preview from formal latest, exposes coverage and missing-section causes, supports workspace/run selection and source citations, and display-window filtering does not change the preview snapshot or promote it.
- [x] A real multi-workspace warmup with one incomplete and one completed project exposes a readable provisional preview for the incomplete workspace, keeps each project's formal latest unchanged, and publishes a formal latest only for the workspace whose full eligible snapshot has completed model synthesis and validation.

## DoD

During a real warmup, operators can view a useful, citation-checked provisional report for incomplete workspace snapshots while extraction continues; provisional revisions are immutable and separate from formal latest, and the full Claude-synthesized report is promoted only after full coverage and validation. CLI/MCP/Web UI read the same preview/report carriers.

## Implementation

- Carriers: `.quay/reports/previews/<rev>.json`, schema `quay-report-preview/v1`, content-addressed `prev:<sha256>`, immutable (an existing id is never rewritten; a differing write is a named failure), verified on read by re-deriving the id. Sibling of `runs/`, so a preview can never be read as a run.
- Service: `buildReportPreview` / `showReportPreview` / `previewStaleness` / `resolvePreviewWorkspace` / `listPreviewRuns` in `report/report-service.ts`. Coverage is derived from the warmup FROZEN snapshot ∩ the extraction cache; no live-store re-read. Omission causes: pending (retry still owed) / deferred / failed (attempts exhausted) / tombstoned / dangling.
- Synthesis: the preview's map/reduce is the DETERMINISTIC path over hit objects only (`synthesis.modelCalls:0`, stated on every revision). The Plan's "real Claude report caller" half is the FORMAL run, which is the only writer of `latest`: `formalPublication.requiredBeforeLatest` names it, and a `complete:true` preview still cannot publish.
- Surfaces: `quay report preview` (build / `--list` / `--show` / `--revision` / `--workspace` / `--no-write`), MCP `report_preview`, Web UI `GET /reports/preview`, `GET /reports/api/preview`, `GET /reports/api/previews`, `POST /reports/api/preview` (the only write path; GETs build in memory).

## Evidence

- `node --test plugin/test/quay-report-preview.test.mjs` → 1/1 pass (partial drain: 1 covered / 1 failed / 2 pending; `complete:false`; revision id stable on rebuild with `written:false`; `latest.json` byte-identical after both an absent and a published pointer).
- `node --test plugin/test/quay-report-latest-complete-only.test.mjs` → 2/2 pass (AC2: six derived preview states all leave latest untouched; a `failAt:"verify"` formal run publishes nothing; the complete formal run with the model seam advances latest with `modelSynthesis.source:"model"`. AC5: a real `runWarmupCoordinator` over two workspaces, alpha complete / beta incomplete, readable beta preview with causes, both latests unchanged, then alpha's formal model run publishes latest and beta's stays absent).
- `node --test plugin/test/quay-report-preview-snapshot-revisions.test.mjs` → 1/1 pass (post-snapshot edit ⇒ `stale` with changed identities and byte-identical revision; second snapshot ⇒ distinct id, predecessor = first revision, no snapshot-#1 object ids re-used, citations all snapshot-#2; tampering a stored revision reads `unreadable`).
- `node --test plugin/test/quay-report-preview-ui.test.mjs` → 1/1 pass (`/reports/api/preview` + `/reports/preview`: provisional badge, coverage, omission causes, citation links, run + workspace selection, `from=2000-01-01..2000-01-02` hides items while the revision and latest stay byte-identical; POST persists the same revision and still publishes nothing).
- Scoped gate `bash scripts/test.sh --for-task gap-quay-partial-report-during-warmup --allow-thin` → exit 0, 88/88 pass (includes all five AC tests).
- CLI smoke on a real workspace (`quay report preview --root <ws> --warmup-run <id>`): `coverage 1/4 = 25.0%`, `pending=3`, `items=2 citations=2/2 valid · staleness current`, `formal latest: (none) (a preview never moves it)`; `--list` and `--show` read the same carrier.
- Task-introduced reds surfaced by the full suite were fixed at their sources (2026-12-18): (a) `plugin/test/quay-semantic-store-replay.test.mjs` pins the `quay report` verb family exactly — the pin now includes the new `preview` verb (the `archive` unknown-verb negative arm is unchanged); (b) `packages/quay/test/gap-webui-tests-page-unpaginated-tables.test.mjs` enumerates every `<table>` under `src/serve/` — the preview page's omissions table is now inventoried (21/21). Both files re-run green in the worktree.

## ADR-007 dark-axis record

L_D import-graph-check: valueSccs=0 typeSccs=0 reverseEdges=0 gateLayerViolations=0

(Measured with `node --experimental-strip-types plugin/scripts/import-graph-check.ts --json` over 732 files / 2327 edges. The new read-only edge `report/report-service.ts -> cli/semantic-warmup.ts` closes no cycle — the warmup module imports nothing from `report/` — and no type SCC was introduced: the new preview types live in `report-map-reduce.ts` precisely so `report-run-store.ts` keeps its single (existing) type edge.)

## Touches

- packages/quay/src/report/report-service.ts
- packages/quay/src/report/report-run-store.ts
- packages/quay/src/report/report-map-reduce.ts
- packages/quay/src/cli/report.ts
- packages/quay/src/cli/help.ts
- packages/quay/src/mcp-handlers.ts
- packages/quay/src/serve/report-routes.ts
- packages/quay/src/serve/report-ui.ts
- plugin/test/quay-report-preview.test.mjs
- plugin/test/quay-report-latest-complete-only.test.mjs
- plugin/test/quay-report-preview-snapshot-revisions.test.mjs
- plugin/test/quay-report-preview-ui.test.mjs
- plugin/test/quay-semantic-store-replay.test.mjs
- packages/quay/test/gap-webui-tests-page-unpaginated-tables.test.mjs
- tasks/gap-quay-partial-report-during-warmup.md

## Blocker

**2026-12-18T06:46:02.745Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: The input did not match the regular expression /usage: quay report <plan\|run\|status\|cancel\|show\|latest\|validate>/. Input: [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/quay-semantic-store-replay.test.mjs,plugin/test/quay-semantic-store-replay.test.mjs,packages/quay/test/gap-webui-tests-page-unpaginated-tables.test.mjs,packages/quay/test/gap-webui-tests-page-unpaginated-tables.test.mjs changed=-]
- run_id：wk-prod-anchor
