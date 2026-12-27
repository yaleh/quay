---
id: gap-model-batch-concurrency-pilot
title: "GOAL-929 concurrency pilot: reproducible cold 16/32/64/128 evidence producer"
status: ready
labels:
  - gap
  - model-batch
parent: null
children: []
extra:
  schema: execution
  priority: P1
depends_on:
  - gap-model-batch-direct-transport
goal_ac: AC-1086
---
## Proposal

The existing direct benchmark measured cold 16/32/64/128 concurrency, but it lives in a validation worktree and is not yet a task-owned evidence producer. This task turns it into the reproducible concurrency-pilot evidence for GOAL-929 and records 429/failed/retried/p95/host resources without changing production transport.

## Plan

1. Port/reuse `scripts/analysis/direct-warmup-bench.mjs` into `scripts/analysis/goal929-concurrency-pilot.mjs` (or a thin wrapper) with the same batch prompt/parser/retry.
2. Run cold 16/32/64/128 on unseen sections or unique nonces; record calls, 429, failed, retried, p50/p95 and host load/RSS.
3. `--check` validates the report, rejects warm-cache runs as cold evidence, and states whether 128 is recommended and whether 256 needs a pilot.
4. Do not change default transport.

## Acceptance Criteria

- [x] `node scripts/analysis/goal929-concurrency-pilot.mjs --check` exits 0 only with cold 16/32/64/128 rows and 429/failed/retried/p95/host readings; a warm-cache row is rejected.
- [x] The report states the recommended concurrency and its evidence; no production default switch.
- [x] The checker has a negative control for missing/insufficient rows.

## DoD

- [x] Evidence is reproducible from the committed script and a named section slice.
- [x] No task-worker/fix-worker change.

## Touches

- scripts/analysis/goal929-concurrency-pilot.mjs (new)
- scripts/analysis/direct-warmup-bench.mjs (new)
- docs/analysis/goal929-concurrency-pilot.json (new)
- tasks/gap-model-batch-concurrency-pilot.md

## Evidence

Commit on branch `task/gap-model-batch-concurrency-pilot` (`d510b9859`) adds exactly the three declared artifacts
+ this task body; `git show --stat` names no other path ⇒ no production transport file, no worker argv/role/
tool-permission, no plugin script touched.

**AC1 — the bare command** (`node scripts/analysis/goal929-concurrency-pilot.mjs --check`, run in the task
worktree, Node v24.21.0, no flags, exit **0**):
`rows: c16=120572ms/p95 19333ms · c32=63051ms/p95 18810ms · c64=51281ms/p95 20121ms · c128=37245ms/p95 20290ms`.
All four rows carry the required readings, and each is a **cold** row:

| c | completed/sections | calls (batch+single) | failed | http429 | retried | p95 | wall | cacheRead share | host maxLoad1 / minFreeMem / maxRss |
|---|---|---|---|---|---|---|---|---|---|
| 16 | 1280/1280 | 148 (128+20) | 0 | 0 | 20 | 19333ms | 120572ms | 1.03% | 62.96 / 138.4GB / 389MB |
| 32 | 1280/1280 | 148 (128+20) | 0 | 0 | 20 | 18810ms | 63051ms | 1.29% | 41.74 / 147.4GB / 470MB |
| 64 | 1280/1280 | 149 (128+21) | 0 | 0 | 21 | 20121ms | 51281ms | 1.11% | 34.42 / 145.3GB / 473MB |
| 128 | 1280/1280 | 138 (128+10) | 0 | 0 | 10 | 20290ms | 37245ms | 0.70% | 34.42 / 145.0GB / 477MB |

`--check` does **not** trust the report's own `cold` flag: it recomputes
`cache_read_input_tokens / (input_tokens + cache_read_input_tokens)` (ceiling 5%) from the raw counters and refuses
a row above it. **Warm-cache row rejected** (measured, `--negative-control` arm `warm-cache-row-128`: set
`cache_read = input` ⇒ `WARM_CACHE_ROW`); editing the share field to hide it ⇒ `WARM_CACHE_ROW` +
`CACHE_SHARE_DISAGREES` (arm `warm-cache-row-but-share-field-lies`). A row that merely claims `cold=false`
⇒ `ROW_NOT_COLD`; two rows sharing a nonce ⇒ `NONCE_REUSED`; a report with a hole where an `http429`/`p95`/host
reading belongs ⇒ `READING_MISSING` (a missing count is never read as a zero).
**Unreadable report is a third value, not a pass**: with no report on disk `--check` prints
`NOT-EVALUATED (exit 3)` (measured before the first run) — it does not exit 0.

**AC2 — recommendation + its evidence, and no default switch.** The report's
`recommendation.evidence` (verbatim): `c=128: 1280/1280 sections, calls=138 (batch 128 + single 10), failed=0,
http429=0, retried=10, p95=20290ms (floor 18810ms, ceiling 28215ms), wall=37245ms = 0.73x the c=64 row's
51281ms; host maxLoad1=34.42, minFreeMem=145024192512, maxRss=476995584`.
The stated policy (highest level whose whole prefix is clean, p95 ≤ 1.5× the clean p95 floor, wall ≤ 0.85× the
previous level) recomputes from the rows to the same `concurrency=128`: gains 0.52× (32/16), 0.81× (64/32),
0.73× (128/64), all p95 ≤ 28215ms. `nextLevel={concurrency:256, pilotNeeded:true, reason:"…27% wall-time gain
with 0 failed / 0 429 ⇒ the ceiling is not reached; 256 has not been measured"}`.
**Production default untouched**: `production={defaultTransport:"claude-code", changed:false}`; `--check` fails
on `changed !== false` or on any other `defaultTransport` (`PRODUCTION_DEFAULT_CHANGED`).

**AC3 — negative control, including missing / insufficient rows** (`--negative-control`, control=pass,
**18/18 mutations refused**, exit 0):
`missing-row-64` ⇒ `ROWS_INSUFFICIENT,ROWS_MISSING` · `insufficient-rows-keep-16-32` ⇒
`ROWS_INSUFFICIENT,ROWS_MISSING×2` · `empty-rows` ⇒ `ROWS_INSUFFICIENT` · `row-failed-hidden-as-zero-completed`
⇒ `READING_INVALID` · `rows-not-comparable-prompt-sha` ⇒ `ROWS_NOT_COMPARABLE` ·
`declared-slice-sha-disagrees-with-rows` ⇒ `DESIGN_ROWS_DISAGREE` · `missing-p95-reading` /
`missing-http429-reading` / `missing-host-rss-reading` / `missing-tokens-for-cold-derivation` ⇒ `READING_MISSING` ·
`comment-recommendation-not-in-rows` ⇒ `RECOMMENDATION_DISAGREES` · `recommendation-evidence-empty` ⇒
`RECOMMENDATION_EVIDENCE_MISSING` · `production-default-switched` ⇒ `PRODUCTION_DEFAULT_CHANGED` ·
`schema-wrong` ⇒ `SCHEMA_WRONG` · `reused-nonce`, `claimed-cold-false`, both warm arms as above.
The unmutated control arm must pass for the run to mean anything (a control that also fails ⇒ exit 3
not-evaluated, never a silent pass).

**DoD1 — reproducible from the committed script + a named section slice.** Named slice =
`selectWarmupTargets(servedModel=v4.1flash)` then `[offset=0, +1280)` at `batch-size 10`, direct transport,
model `deepseek-v4.1-flash` (runId `20261227T162524`), frozen once and replayed for all four rows.
`--slice` (no model call) re-derived it from the current store: `identityCount=1280`,
`identitySha256=84d86ad2356672608e47b920c4580ac71eb670eb438376413bb1d1304b47a036`, `matchesReport: true`;
each row also carries `promptSha256=4a74a625c83fba97a0725cc38c54f800603c512c89db330c79232b0079216d7b` (identical
across rows, enforced by `--check` ⇒ same batch prompt text, not four different questions).
Reproduce:
`node scripts/analysis/goal929-concurrency-pilot.mjs --run --root <workspace> --sections 1280 --batch-size 10 --concurrencies 16,32,64,128`
then `--check`, `--negative-control`, `--slice --root <workspace>`.
Limits (also in the report's `limits`): host load/RSS are shared-host samples, not attributable to this process
alone; the four rows ran sequentially so ambient load is part of each row (the c32/c64/c128 load maxima coincide
at the loadavg quantum — `/proc/loadavg` is 2-decimal, verified live before citing it); cold is credential
evidence (unique nonce + cache-read share), not a provider-side cache assertion.

**DoD2 — no task-worker/fix-worker change**: the commit's file list is the three artifacts above; no
`plugin/scripts/task-*-worker*`, no role/argv/tool-permission surface.

## ADR-007 暗轴记录

该轴仍暗,理由:本任务只新增/迁移只读 benchmark 证据脚本，不改变生产 import 边或执行路径，L_D/L_G 不适用也未被测量。