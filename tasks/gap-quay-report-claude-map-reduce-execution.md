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

- [x] `node --test plugin/test/quay-report-claude-map-reduce.test.mjs` proves the default production adapter invokes the injected launcher with prompt via stdin, parses result and served model, records actual usage when present, marks usage unavailable when absent, and rejects missing result/error/max-turn/truncated or schema-invalid responses.
- [x] `node --test plugin/test/quay-report-claude-map-reduce-replay.test.mjs` replays recorded synthetic responses for multiple map batches and recursive reduce levels; each claim's citation is checked against the frozen full snapshot, failure of one shard does not publish a report or advance latest, and no real model is called by tests.
- [x] `node --experimental-strip-types packages/quay/bin/quay.ts report run --root . --model v4.1flash --json` on a workspace whose frozen full snapshot has eligible extraction objects invokes Claude map/reduce (modelCalls > 0), returns succeeded, records served model and actual usage or explicit unavailable, and `report validate` proves full coverage plus citations; a no-model deterministic run must remain explicitly marked modelCalls=0 and cannot be represented as Claude synthesis.
- [x] A fault-injected Claude map or reduce failure leaves no partial report in the formal latest pointer, preserves all completed extraction objects and phase attempts for resume, and a retry run calls only failed map/reduce shards whose inputs still match the snapshot.

## DoD

A real Quay workspace has completed a full-history report using the existing Claude launcher for map and reduce, with its immutable report/run manifests, served-model and usage readings, and citation validation available through the same report CLI/MCP/WebUI carrier; replay tests remain hermetic and distinguish deterministic-only output from model-generated synthesis.

## Evidence (2026-12-18, worktree gap-quay-report-claude-map-reduce-execution)

Runtime readings come from a REAL Quay workspace fixture (`.quay/ac-evidence-ws`: real `.quay/config.yml` + native provider + two tasks of different shapes + six seeded extraction objects under served-model namespace `v4.1flash`); the launcher is the workspace's own `launchArgv` profile (the fixture ships none, so the shipped `plugin/.quay/profiles.yml` is used — launcher `claude`, model `v4.1flash`).

- AC1: `node --test plugin/test/quay-report-claude-map-reduce.test.mjs` → 7/7. Arm A resolves the REAL `launchArgv` and asserts `-p` is the last argv element with the prompt on stdin (never in argv); arm B/C parse `servedModel` from modelUsage/assistant/init (kept apart from the `--model` alias) and read usage=120 when reported vs `null`+`source:"none"` when not; arm D covers NO_RESULT_EVENT / RESULT_IS_ERROR / MAX_TURNS / TRUNCATED / SCHEMA_INVALID; arms E/F/G cover bounded retry, the per-snapshot shard cache (same snapshot reused, different snapshot re-called) and the fail-closed unavailable-host path.
- AC2: `node --test plugin/test/quay-report-claude-map-reduce-replay.test.mjs` → 3/3. Arm A: 72 tasks ⇒ 9 map batches + a three-level reduce (2/2/1), 14 replayed answers, 0 rejected claims, every claim re-derived from the frozen snapshot; arm B: a failing second shard ⇒ `report.json` absent, `latest` unchanged (same runId+reportId), phases freeze/scan/plan retained, sections/cache intact; arm C: `report/` keeps ONE spawn site (the adapter) and it reaches the launcher through a process boundary, never an import; every seam in both files is injected (no test spawns a model).
- AC3 model run `rep-20261218T005320Z-ece7b9`: `succeeded`, `reportReady:true`, `progress.modelCalls=2`, 6 claims all `source:"model"`, `modelSynthesis={source:"model", modelCalls:2, reusedShards:0, planCalls:2, servedModel:"v4.1flash", actualTokens:122709}`; `report validate` → `evaluated:true, intact:true, citations 6/6, freshness current, versions consistent`; the AC-989 carrier (`.quay/report-goal-920.json`) still reads `evaluated:true` with `fullHistory`/`citationsValidated`/`delivery.{cli,mcp,webUi}` all true.
- AC3 control (same workspace, warm cache, `--no-model-synthesis`) `rep-20261218T005316Z-fe2784`: `succeeded`, coverage `hit 6/6`, 12 claims all `source:"cache"`, `progress.modelCalls=0`, `modelSynthesis={source:"deterministic", modelCalls:0, reusedShards:0, servedModel:null, actualTokens:null}`, zero `modelCalls` ledger rows — a deterministic report cannot be read as Claude synthesis.
- AC4: run `ac4-fault-1` with the fault injected on the PRODUCTION path (the reduce shard's launcher spawned with `--timeout-ms 1`, so the real host is SIGKILLed mid-call) ⇒ `failed` / `TIMEOUT`, `report.json` absent, `latest` still `rep-20261218T005320Z-ece7b9` (same reportId), phases `freeze,scan,plan` retained, ledger `map:0 ok (served v4.1flash)` + `reduce:L1:0 TIMEOUT`, 6 extraction objects intact, AC-989 carrier still `evaluated:true`. Retry `ac4-retry-1` spawned EXACTLY one process (`reduce:L1:0`), reused the completed map shard (`reusedShards:1`, `modelCalls:1`), succeeded and moved `latest` — only the failed shard was re-called, under the same snapshot.
- DoD delivery: the MCP surface over stdio (`report_show`/`report_latest`/`report_validate`) returns the same carrier with `modelSynthesis` (servedModel `v4.1flash`, actualTokens, 6 claims) for run `ac4-retry-1`; the WebUI route reads the same readers (`REPORT_DELIVERY_SURFACES`, pinned by `plugin/test/goal920-report-carrier.test.mjs`).
- Gates: `scripts/test.sh --for-task … --allow-thin` green (368/368) twice; `worker-driver --verify-run` → `classification:"green", mustFix:[]`; import-graph `valueSccs=0 typeSccs=0 reverseEdges=0`; capability-catalog `489 scripts | 489 declared | 0 unclassified`.

## Dark axis (ADR-007)

- L_D archguard: cycles=0 maxScc=1 (package granularity, evaluated=true, 2026-12-18 on the quay main checkout c34ff7267)
- L_D import-graph: valueSccs=0 typeSccs=0 reverseEdges=0 (plugin/scripts/import-graph-check.ts on this worktree — the `packages/**` ⇄ `plugin/**` boundary of this task is a PROCESS, so the reverse-edge ratchet stays at its 0 baseline)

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

## Blocker

**2026-12-18T01:30:29.893Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: 109 sites > baseline 108 — fix the new one (process.exitCode), do NOT raise the baseline: [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/stdout-pipe-exit-guard.test.mjs,plugin/test/stdout-pipe-exit-guard.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：80f460e4-7463-45d3-b9c2-4e637860c2c6
