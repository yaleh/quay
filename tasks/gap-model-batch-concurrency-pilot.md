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

The branch `task/gap-model-batch-concurrency-pilot` adds exactly the three declared artifacts (+ this task body
in the store); `git show --stat` names no other path ⇒ no production transport file, no worker argv/role/tool
permission, no plugin script touched. Everything below is a reading from the committed report
(`docs/analysis/goal929-concurrency-pilot.json`, runId `20261227T164152`), not a re-collection.

**AC1 — the bare command** `node scripts/analysis/goal929-concurrency-pilot.mjs --check` (task worktree, Node
v24.21.0, no flags) ⇒ **exit 0**:

`rows: c16=114702ms/p95 20137ms · c32=61788ms/p95 18538ms · c64=53635ms/p95 21885ms · c128=31284ms/p95 20418ms`

| c | completed/sections | calls (batch+single) | failed | http429 | retried | p50 | p95 | wall | cacheRead share | host maxLoad1 / minFreeMem / maxRss |
|---|---|---|---|---|---|---|---|---|---|---|
| 16 | 1280/1280 | 129 (128+1) | 0 | 0 | 1 | 12585ms | 20137ms | 114702ms | 1.42% | 57.62 / 138.5GB / 385MB |
| 32 | 1280/1280 | 128 (128+0) | 0 | 0 | 0 | 12608ms | 18538ms | 61788ms | 1.26% | 48.27 / 140.0GB / 388MB |
| 64 | 1280/1280 | 129 (128+1) | 0 | 0 | 1 | 12614ms | 21885ms | 53635ms | 1.16% | 45.01 / 145.4GB / 407MB |
| 128 | 1280/1280 | 138 (128+10) | 0 | 0 | 10 | 13121ms | 20418ms | 31284ms | 0.62% | 39.42 / 145.4GB / 501MB |

(`host.cpus=128`, `host.samples` 231/125/109/64 on the four rows; `callFailures=0` everywhere.)

**cold is RE-DERIVED, never trusted.** `--check` recomputes
`cache_read_input_tokens / (input_tokens + cache_read_input_tokens)` (ceiling 5%) from the raw counters and
refuses a row above it, so the report's own `cold` flag is not the evidence. Measured arms:
`warm-cache-row-128` (set `cache_read = input`) ⇒ `WARM_CACHE_ROW`; `warm-cache-row-but-share-field-lies`
(edit the share field to hide it) ⇒ `WARM_CACHE_ROW` + `CACHE_SHARE_DISAGREES`; `claimed-cold-false` ⇒
`ROW_NOT_COLD`; `reused-nonce` ⇒ `NONCE_REUSED`; `missing-http429-reading` / `missing-p95-reading` /
`missing-host-rss-reading` / `missing-tokens-for-cold-derivation` ⇒ `READING_MISSING` (a missing count is never
read as a zero). **A row that dropped sections cannot be recommended**: `recommend()` drops any level whose
`completed != sections` or whose `failed`/`http429`/`callFailures` is non-zero — observed live in an earlier,
uncommitted run where c16 finished 1279/1280 (`failed=1`) before the run was aborted by the pin check (see
DoD1); `failed` is recorded there, never rounded away.
**Unreadable report is a third value**: with no report on disk `--check` prints `NOT-EVALUATED (exit 3)`
(measured before the first run) — it does not exit 0.

**AC2 — recommendation + its evidence, and no default switch.** `recommendation.concurrency=128`,
`recommendation.evidence` (verbatim): `c=128: 1280/1280 sections, calls=138 (batch 128 + single 10), failed=0,
http429=0, retried=10, p95=20418ms (floor 18538ms, ceiling 27808ms), wall=31284ms = 0.58x the c=64 row's
53635ms; host maxLoad1=39.42, minFreeMem=145398288384, maxRss=500600832`.
The stated policy (highest level whose whole prefix is clean, `p95 <= 1.5x` the clean p95 floor, `wall <= 0.85x`
the previous level's) is recomputed by `--check` from the rows, and `steps` publishes every step so the
non-monotonic one is visible rather than smoothed: gains `0.539` (32/16), `0.868` (64/32 — **above** the 0.85 bar,
so that single step does not by itself qualify its level), `0.583` (128/64). The recommendation therefore rests on
the 128 step's own gain, not on a hand-written number.
`nextLevel={concurrency:256, pilotNeeded:true, reason:"…still returned 42% wall-time gain with 0 failed / 0 429
⇒ the ceiling is not reached; 256 has not been measured"}`.
**Production default untouched**: `production={defaultTransport:"claude-code", changed:false}`; `--check` fails
on `changed !== false` or any other `defaultTransport` (`PRODUCTION_DEFAULT_CHANGED`).

**AC3 — negative control incl. missing / insufficient rows** (`--negative-control`: control=pass,
**21/21 mutations refused**, exit 0): `missing-row-64` ⇒ `ROWS_INSUFFICIENT,ROWS_MISSING` ·
`insufficient-rows-keep-16-32` ⇒ `ROWS_INSUFFICIENT,ROWS_MISSING×2` · `empty-rows` ⇒ `ROWS_INSUFFICIENT` ·
`row-failed-hidden-as-zero-completed` ⇒ `READING_INVALID` · `rows-not-comparable-prompt-sha` ⇒
`ROWS_NOT_COMPARABLE` · `declared-slice-sha-disagrees-with-rows` ⇒ `DESIGN_ROWS_DISAGREE,SLICE_SHA_DISAGREES` ·
`slice-not-embedded` ⇒ `SLICE_NOT_EMBEDDED` · `slice-list-tampered` ⇒ `SLICE_SHA_DISAGREES` ·
`slice-corpus-unpinned` ⇒ `SLICE_CORPUS_UNPINNED` · `comment-recommendation-not-in-rows` ⇒
`RECOMMENDATION_DISAGREES` · `recommendation-evidence-empty` ⇒ `RECOMMENDATION_EVIDENCE_MISSING` ·
`production-default-switched` ⇒ `PRODUCTION_DEFAULT_CHANGED` · `schema-wrong` ⇒ `SCHEMA_WRONG` · plus the cold
arms above. If the unmutated control arm itself fails, the mode returns **exit 3 not-evaluated** instead of a
pass (mutations prove nothing about a checker whose control is broken).

**DoD1 — reproducible from the committed script + a named section slice.**
The named slice is EMBEDDED in the report: 1280 identities + `identitySha256=09ba18097c143f12fde67668fde1c9e8
1651aa08d4f04bfe017128690354beeb` + the corpus it was read from, `tasksSha256=8a4df20a2b5fb01cde715e15a7d14425
25bfcbbcccea347948c44709a5b1ef4c` over 3870 task files. `--slice` (no model call) ⇒ **exit 0 MATCH**:
`resolved 1280/1280`, recomputed hash from the embedded list equals the declared hash, replayed
`promptSha256=9ce492a185adec816d167c9d511e7c5ebb302019a3462b6795b088c53fc71e7e` equals the recorded one, and
`corpusMatches=true` for the recorded corpus. `--run --from-report <report>` replays exactly that list.
**Why a frozen corpus:** the first full run was against the LIVE main-checkout store and died mid-run — between
the c32 and c64 rows one pinned identity (`gap-goal926-in-scope-ac-set-carries-goal-mechanism-acs|ac#0`) was
ticked by the running loop, so the bench refused to run a different slice than the pinned one
(`1/1280 pinned identities are no longer selectable … refusing to run a different slice`). The live board is a
MOVING corpus, which is why the report names its corpus by hash and the committed rows were measured on a frozen
copy of it (`design.sectionSlice.storeRoot` = that copy; the hash, not the path, identifies the corpus).
Reproduce:
`node scripts/analysis/goal929-concurrency-pilot.mjs --run --root <frozen-store> --sections 1280 --batch-size 10 --concurrencies 16,32,64,128`
then `--check`, `--slice`, `--negative-control`.
Limits (also in the report's `limits`): host load/RSS are shared-host samples, not attributable to this process
alone (the four rows ran sequentially, so ambient load is part of each row — `/proc/loadavg` is 2-decimal, checked
live before citing it); cold is credential evidence (unique nonce + cache-read share), not a provider-side cache
assertion; the retry path is part of the measurement, so a level with retries did more calls than batches.

**DoD2 — no task-worker/fix-worker change**: the file list is the three artifacts above; no
`plugin/scripts/task-*-worker*`, no role/argv/tool-permission surface.

## ADR-007 暗轴记录

该轴仍暗,理由:本任务只新增/迁移只读 benchmark 证据脚本，不改变生产 import 边或执行路径，L_D/L_G 不适用也未被测量。