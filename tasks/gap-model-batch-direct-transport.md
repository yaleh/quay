---
id: gap-model-batch-direct-transport
title: Direct HTTP transport for semantic warmup/report batch inference (opt-in,
  Claude Code stays default)
status: ready
labels:
  - gap
  - model-batch
parent: null
children: []
extra:
  schema: execution
  priority: P0
depends_on: []
goal_ac: AC-1082
---
## Proposal

semantic warmup/report batch inference is pure inference: `--tools ""`, `--max-turns 1`, no session/MCP. The current path launches one Claude Code process per call and carries a large fixed system prompt. Direct HTTP measured 16/32/64/128 concurrency on cold 1,280-section slices with 0 failed and 0 429, but production must remain on Claude Code by default. This task adds a direct HTTP transport behind an explicit seam while reusing the existing batch prompt, per-item parser/validation and single-item retry.

## Plan

1. Add a transport seam/interface for the warmup model call; default transport is `claude-code`.
2. Implement `http-anthropic` direct transport using the configured Anthropic base URL/auth, with 429/timeout named readings, exact usage capture and the same `buildBatchExtractionPrompt` / `parseBatchExtractionAnswer` / `validateExtractionPayload` / single-retry path.
3. Keep Claude Code as the fallback and the production default; no task-worker or fix-worker role/tool-permission change.
4. Add `plugin/test/model-batch-direct-transport.test.mjs` with replay/no-real-model tests for shared parser, 429, timeout, retry and default-preserved behavior.

## Acceptance Criteria

- [x] `node --test plugin/test/model-batch-direct-transport.test.mjs` exits 0; tests prove both transports use the same batch prompt/parser/validation/single retry and that the default transport remains `claude-code`.
- [x] Direct HTTP 429 and timeout are recorded as named readings, not silently retried forever; a failed call leaves an explicit failure.
- [x] Exact input/output/cache token usage and `transport` are available from the call result; no real model is invoked by the test.

## DoD

- [x] Direct transport is opt-in only; Claude Code fallback remains executable.
- [x] No task-worker/fix-worker argv/role/tool permission changes.
- [x] Evidence records the test command, a replay seam, and a real smoke call (not in the automated test).

## Evidence

**AC1 — the test command** (`2026-12-27`, worktree `gap-model-batch-direct-transport`, exit 0):
`node --test plugin/test/model-batch-direct-transport.test.mjs` → `tests 6 · pass 6 · fail 0`.
A1 default preserved: `DEFAULT_WARMUP_TRANSPORT === "claude-code"`; the default runner argv carries
NO `--transport` token at all (byte-identical shape); an unknown name (`http`, `direct`, a bare
boolean) resolves to NO carrier and names the error. A2 same ask: both carriers receive
**byte-identical prompt sequences**, where `prompts[0] === buildBatchExtractionPrompt(<the same
targets>)` — one batch + exactly the two single-section retries for the omitted/blank-summary items
— and cache **identical payloads** (same 4 summaries, sorted).

**AC2 — named 429 / timeout** (A3, A4): a throttled direct call is ONE request per attempt with
`HTTP_429_RATE_LIMITED: …`, `status: 429`, `tokens: null`, every item's `attempt-end` failed with
that reason and `coverage.complete === false` (⛔ no in-carrier backoff loop — the drain's
`maxAttempts` is the whole retry policy). A call past its wall bound is
`HTTP_TIMEOUT_AFTER_4242MS: …` with `status: null` and `body: null`, and the bound is carried on the
request as a real `AbortSignal`.

**AC3 — exact usage + transport on the call result** (A5): `transport: "http-anthropic"` and
`tokens {inputTokens: 11, outputTokens: 22, cacheReadInputTokens: 33, cacheCreationInputTokens: 44}`
(the provider's own four numbers); the claude-code carrier reads the SAME four keys off the
launcher's `result` event through the same `tokenUsageOf` (a launcher that reports none reads
`null`, ⛔ never zeros).

**Replay seam** (no real model in the test): the direct carrier takes an injected `fetchFn` (the
request is still BUILT for real — URL, `anthropic-version`, credential header, model, `max_tokens`,
`AbortSignal`; only the socket is a fixture) and the claude-code carrier an injected `spawnFn` (real
launcher argv, fixture answer). The file opens no socket and spawns no process.

**Negative control (the parity arm can bite)**: adding carrier-local prompt shaping
(`prompt.trim()`) inside `createHttpAnthropicWarmupCallFn` turned A2 RED —
`AssertionError: both carriers received byte-identical prompt sequences`; reverted, green again.

**Real smoke call — direct carrier** (development evidence, NOT in the automated test):
base `http://127.0.0.1:26510/`, `ANTHROPIC_AUTH_TOKEN`, model `v4.1flash`, one 2-section batch ⇒
`status 200`, `ok: true`, `transport: "http-anthropic"`, wall 1490 ms,
`tokens {input 380, output 169, cache_read 0, cache_create 0}`, and `parseBatchExtractionAnswer`
resolved `s1`+`s2` (0 missing, 0 extra).

**Real smoke call — DEFAULT carrier (fallback still executable)**: a real `claude -p` through the
semantic-extractor argv (`--tools "" --max-turns 1 --no-session-persistence --output-format
stream-json --verbose`) ⇒ 2/2 items parsed, wall 1832 ms, `tokens {input 13314, output 206,
cache_read 1536}`, `costUsd 0.072488`, `provenance.transport: "claude-code"`. Same 2-section batch as
the direct call: **380 vs 13314 input tokens** — the fixed system-prompt cost the Proposal names.

**Pre-merge gates** (this worktree): `git merge --no-edit develop` (no conflicts) ·
`registry-bare-filename-scan.ts --check` PASS · `bash scripts/test.sh --for-task
gap-model-batch-direct-transport --allow-thin` exit 0 (92 pass / 0 fail) ·
`anti-drift-touches-check.ts` → `ANTI-DRIFT OK … 5 actual file(s), all within declared Touches`.

**本轮续做（2026-12-27, resumed round — verification only, no re-implementation）**: the prior round
exited-not-landed on a checker reading `checked 0/6` while the ticks were already on the branch.
Re-read through the ABI: `task_check` → `ok: true, acTotal 3 / acChecked 3, dodTotal 3 / dodChecked 3,
reason: all AC and DoD checkboxes checked`. Re-ran every pre-merge gate on a tree that CONTAINS
`develop@1e83062b0` (`git rev-list --count HEAD..develop` = 0 at gate time):
`node --test plugin/test/model-batch-direct-transport.test.mjs` → 6 pass / 0 fail ·
`registry-bare-filename-scan.ts --check` PASS (exit 0) ·
`anti-drift-touches-check.ts` → `ANTI-DRIFT OK … 5 actual file(s)` (exit 0) ·
`worker-driver.ts --verify-run` on exactly this tree → `exitCode 0, classification: "green"`, and the
cache was written for that same sha (`--write-scoped-gate-cache` → `developSha 1e83062b0…`).
Note for the fan-in A/B: the scoped gate needs a PREBUILT dist in this worktree — without one it
reports exit 3 `PREBUILT_DIST_MISSING`/`_STALE`, which is **not-evaluated, not green** (this was the
first reading of the resumed round, before `ensurePrebuiltDist`).

## Touches

- packages/quay/src/cli/semantic-warmup.ts
- packages/quay/src/cli/help.ts
- packages/quay/src/core/profile-roles.ts
- plugin/scripts/task-semantic-routine.ts
- plugin/test/model-batch-direct-transport.test.mjs
- tasks/gap-model-batch-direct-transport.md

## ADR-007 暗轴记录

该轴仍暗,理由:本任务只增加 batch inference 的传输 seam 与测试，不改变包依赖方向或生产任务执行路径，L_D/L_G 不适用也未被测量。

## Blocker

**2026-12-27T10:31:10.227Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 0/6，剩余未勾 6）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：d7e72c2d-41ae-4856-bb30-e132987b5718

**状态：已解除（2026-12-27 续做轮）** —— 上条读物经 ABI 复核不成立：`task_check` 现读
`acChecked 3/3 · dodChecked 3/3`，本轮 pre-merge 门全绿（见 Evidence「本轮续做」）。此段保留为上一轮
的描述原文，不删。
