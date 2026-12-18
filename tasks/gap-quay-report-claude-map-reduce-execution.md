---
id: gap-quay-report-claude-map-reduce-execution
title: Execute full-history report map-reduce through Quay's Claude launcher
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-920
depends_on:
  - gap-quay-full-history-report-generation
---
## Proposal

GOAL-920's current report run has a working snapshot, planner, deterministic reducer, cache validation and CLI/MCP/WebUI carriers, but its production CLI/MCP path does not inject a model caller and therefore reports `modelCalls=0`. This task connects the full-history report map/reduce phases to Quay's existing `launchArgv` Claude launcher so complete reports contain Claude-generated cross-task semantic synthesis rather than only the deterministic union of extraction-cache claims. It adds no HTTP completion client and no fee, user, tenant or budget policy.

<!-- dedup-ref --> Related completed task `gap-quay-full-history-report-generation` provides the deterministic report/run contract and cache/snapshot path; this task completes its currently unconnected Claude execution seam and validates actual semantic synthesis, so it remains a distinct implementation task rather than rewriting that landed work.

## Plan

Add the production ModelCall adapter for report map and recursive reduce. It must use the workspace's Quay launcher/profile, send prompts through stdin, parse stream-json result/served-model/usage, validate each response and citations, and keep per-call attempt-start/end, prompt chars, estimated/actual tokens, wall and terminal state in the run manifest. Retry only failed map/reduce shards within bounded per-call timeout, run wall and concurrency limits. Preserve the deterministic replay path for hermetic tests. A report becomes succeeded/latest only after all planned map/reduce stages and citation validation succeed; failures leave the previous latest unchanged.

## Acceptance Criteria

- [ ] `node --test plugin/test/quay-report-claude-map-reduce.test.mjs` proves the default production adapter invokes the injected launcher with prompt via stdin, parses result and served model, records actual usage when present, marks usage unavailable when absent, and rejects missing result/error/max-turn/truncated or schema-invalid responses.
- [ ] `node --test plugin/test/quay-report-claude-map-reduce-replay.test.mjs` replays recorded synthetic responses for multiple map batches and recursive reduce levels; each claim's citation is checked against the frozen full snapshot, failure of one shard does not publish a report or advance latest, and no real model is called by tests.
- [ ] `node --experimental-strip-types packages/quay/bin/quay.ts report run --root . --model v4.1flash --json` on a workspace whose frozen full snapshot has eligible extraction objects invokes Claude map/reduce (modelCalls > 0), returns succeeded, records served model and actual usage or explicit unavailable, and `report validate` proves full coverage plus citations; a no-model deterministic run must remain explicitly marked modelCalls=0 and cannot be represented as Claude synthesis.
- [ ] A fault-injected Claude map or reduce failure leaves no partial report in the formal latest pointer, preserves all completed extraction objects and phase attempts for resume, and a retry run calls only failed map/reduce shards whose inputs still match the snapshot.

## DoD

A real Quay workspace has completed a full-history report using the existing Claude launcher for map and reduce, with its immutable report/run manifests, served-model and usage readings, and citation validation available through the same report CLI/MCP/WebUI carrier; replay tests remain hermetic and distinguish deterministic-only output from model-generated synthesis.

## Touches

- packages/quay/src/report/report-map-reduce.ts
- packages/quay/src/report/report-service.ts
- packages/quay/src/report/report-run-store.ts
- packages/quay/src/report/report-model-call.ts
- packages/quay/src/cli/report.ts
- packages/quay/src/cli/help.ts
- packages/quay/src/mcp-handlers.ts
- plugin/scripts/report-model-host.ts
- plugin/scripts/capability-catalog-declarations.json
- plugin/test/quay-report-claude-map-reduce.test.mjs
- plugin/test/quay-report-claude-map-reduce-replay.test.mjs
- tasks/gap-quay-report-claude-map-reduce-execution.md