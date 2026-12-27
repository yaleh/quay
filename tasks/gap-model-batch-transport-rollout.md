---
id: gap-model-batch-transport-rollout
title: Opt-in transport config for semantic warmup (production default stays
  claude-code)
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
  - gap-model-batch-quality-judge
  - gap-model-batch-token-provenance
  - gap-model-batch-concurrency-pilot
goal_ac: AC-1086
---
## Proposal

After the quality judge, token/provenance and concurrency evidence pass, expose direct transport as an explicit opt-in while keeping `claude-code` as the production default; if the judge passes, also select the conservative prompt variant. This is a configuration/rollout task, not a switch.

## Plan

1. Add `loop.semantic_warmup.transport` (default `claude-code`; allowed `claude-code|http-anthropic|http-openai`), validated fail-closed on malformed values.
2. Wire the transport to the existing batch call seam; direct is explicit only.
3. Add a prompt-variant selection flag/config for the conservative prefix; default remains the current prompt until T3 judge passes, then the flag may select the variant. A failed judge keeps the current prompt.
4. Add docs/help and tests proving default transport is claude-code, direct requires explicit config, malformed config fails closed, fallback works, and prompt default is unchanged when the judge is absent/failing.
5. Do not modify task-worker/fix-worker roles, argv or tool permissions.

## Acceptance Criteria

- [x] `node --test plugin/test/model-batch-transport-optin.test.mjs` exits 0; default transport is claude-code, direct requires explicit config, malformed config fails closed and fallback is exercised.
- [x] Prompt-variant selection remains off by default; a failing/absent quality-judge reading cannot enable it.
- [x] No task-worker/fix-worker change.

## DoD

- [x] Config, help/docs and tests agree; production default transport remains claude-code.
- [x] T3 quality judge and T4 token evidence passed before this task is promoted; T5 concurrency evidence is present.
- [x] Rollback is one config change; no new driver kind.

## Evidence

**What was built (4 files, all inside `## Touches`).** `packages/quay/src/cli/semantic-warmup.ts` — the
rollout config surface + the wiring: `readWarmupRolloutConfig` (shape walk + per-value validation),
`resolveConfiguredWarmupTransport` (flag > config > default, refuses on any unreadable declaration),
`warmupRolloutReading` (the reading the documents publish), `planWarmup`/`createWarmupRun` take the
licensed `promptVariant` and freeze `promptSchemaForVariant(variant)` into the contract, and the drain
reads the FROZEN contract schema back (`promptVariantForSchema`) to build the batch prompt — so a run
spends one text under one namespace for its whole life. `packages/quay/src/semantic/task-semantic-service.ts`
— the judge gate: `readQualityJudgeReading` / `qualityJudgeReadingOf` (verdict + the variant the verdict
is ATTRIBUTED to) and `resolvePromptVariantRollout` (the four answers that must not collapse: off /
not-evaluated / refused / enabled, plus `error` for a malformed request). `packages/quay/src/cli/help.ts`
— the three keys, the gate, the rollback, and `--prompt-variant` in the usage block.
`plugin/test/model-batch-transport-optin.test.mjs` — 5 arms, replay only (injected `spawnFn`/`fetchFn`:
zero real model calls, zero sockets).

**AC1 — `node --test plugin/test/model-batch-transport-optin.test.mjs` ⇒ tests 5 / pass 5 / fail 0, exit 0.**
A1 default: absent declaration ⇒ `resolveConfiguredWarmupTransport` = `{transport: claude-code,
source: default, error: null}`; the spawned runner argv is byte-identical to the historical one
(`["node","runner.ts","--warmup-drain","run-1","--root",…,"--json"]`, ⛔ no `--transport` token); a real
drain over `claude-code` completes 4/4 sections, every `batch` journal line says `claude-code`, the prompt
carries no `Granularity rules` line, and `status.contract.promptSchema` is the base schema.
A2 direct: `loop.semantic_warmup.transport: http-anthropic` ⇒ `{transport: http-anthropic, source: config}`;
the runner argv carries `--transport http-anthropic`; a real drain over that carrier spawns **0** launcher
processes, sends **≥2** `/v1/messages` requests (the batch + the drain's own single-section retry), records
`http-anthropic` on every batch line and completes 4/4. The flag outranks the declaration (`source: flag`).
A3 malformed ⇒ named refusal, never a carrier: `transport: http` → `unknown transport`; `42` and `""` →
`` `loop.semantic_warmup.transport` must be a non-empty string ``; `http-openai` →
`WARMUP_TRANSPORT_NOT_IMPLEMENTED`; `prompt_variant_judge: ""` → the key is named; `semantic_warmup: yes`
→ `evaluated: false` + `must be a mapping`. A valid `--transport` flag does **not** repair a broken
declaration (asserted in every case).
A4 fallback/rollback: config declares `http-anthropic` and the endpoint is dead ⇒ **0** claude-code spawns,
`completed=0 / failed=4`, `coverage.complete=false`, every batch reason is a named `HTTP_*`; then **one**
config edit (delete the key) ⇒ `{claude-code, source: default}` and the same workspace drains 4/4.

**AC2 — the variant is off unless a judge PASSED that exact text.** (a) Off by default: `requested:
undefined` ⇒ `variant: default`, `enabled: false`, `evaluated: true`, and `buildBatchExtractionPrompt(items)`
is byte-identical to `{promptVariant: "default"}`. (b) Absent reading cannot enable: no report at
`docs/analysis/goal929-quality-judge.json` ⇒ `variant: default, enabled: false, evaluated: false`,
reason `no quality-judge report at …`. (c) Failing reading cannot enable: `decision.verdict: "fail"` ⇒
`enabled: false, evaluated: true`, reason `says "fail" — a variant that did not pass keeps the production
prompt`. (d) A report with no `decision.verdict` (the committed
`docs/analysis/goal929-quality-judge.baseline-fail.v1.json`, i.e. the superseded v1 failure) ⇒ `evaluated:
false`, reason names `no decision.verdict` — unreadable ≠ pass. (e) Attribution: a **v1** pass cannot
license v2 (`passed "conservative-granularity/v1", not "conservative-granularity/v2"`), and does license
v1. (f) Malformed request (`"cons"`, `5`, `"conservative-granularity"`) ⇒ `error` set, variant `default`,
`evaluated: false` — neither 「off」 nor 「on」. (g) Licensed: the committed report (verdict `pass`,
rollout candidate `conservative-granularity/v2`) enables v2 with schema
`quay-task-semantic-extract-prompt/v1+conservative-granularity/v2`, and still refuses v1. (h) A real drain
under that frozen contract builds the v2 prompt (contains `Granularity rules` **and** v2's addition line)
while an unlicensed run's prompt contains neither, and `run.json.contract.promptSchema` names the variant
namespace. (i) A contract whose `promptSchema` this build cannot attribute (`…+not-a-variant`) makes the
drain **refuse**: `{evaluated: false, state: "failed", terminalReason: "prompt-schema-unrecognized"}`,
`zero` model calls — ⛔ never an answer cached under a namespace its prompt does not render.
`--prompt-variant` is accepted on plan/start only; a run's variant is frozen at `start`.

**AC3 — no task-worker/fix-worker change.** `git diff --name-only develop...HEAD` = exactly
`packages/quay/src/cli/help.ts`, `packages/quay/src/cli/semantic-warmup.ts`,
`packages/quay/src/semantic/task-semantic-service.ts`, `plugin/test/model-batch-transport-optin.test.mjs`
(+ this task file). `grep -E "worker|role|profiles|argv|permission"` over that list ⇒ none.

**DoD1 — config, help/docs and tests agree; production default stays `claude-code`.** This workspace's
`.quay/config.yml` declares **no** `transport` key, so production keeps running `claude-code` (the A1
reading is the default's own reading, and the A2 reading requires an explicit declaration). `help.ts`
documents the three keys, the `--transport`/config precedence, the judge gate (including
`evaluated: false` for an absent report), and the one-key rollback; `printUsage` in
`semantic-warmup.ts` mirrors it; the vocabulary, the default and the judge path are single-sourced
(`WARMUP_TRANSPORTS` / `DEFAULT_WARMUP_TRANSPORT` / `QUALITY_JUDGE_REPORT_REL`), and the test asserts the
literal values rather than a private copy.

**DoD2 — the three upstream readings, re-run here (not quoted from the sibling tasks).**
T3 `node scripts/analysis/goal929-quality-judge.mjs --check` ⇒ **exit 0**, `decision: pass —
direct-conservative passes every rubric criterion on 189 fixed sections`; candidate readings
entityGrounding 0.951 / entityOmission 0.097 / claimSupport 0.988 / openQuestionAnchor 0.963, 2886 grounded
entities (≤1.25× the reference's 2525); `direct-base` fails and is named as a finding.
T4 `node --test plugin/test/model-batch-token-provenance.test.mjs` ⇒ **5/5, exit 0** (the transport +
exact token/cache provenance this task's status documents inherit).
T5 `node scripts/analysis/goal929-concurrency-pilot.mjs --check` ⇒ **exit 0**, cold rows c16/c32/c64/c128
(114702/61788/53635/31284 ms, p95 20137/18538/21885/20418 ms, 0 failed, 0 429), recommendation
`concurrency=128`, `production={defaultTransport: claude-code, changed: false}`.
Ordering (DoD2's 「before this task is promoted」): the judge-pass commit `d3164d5b1` is 2026-12-27 22:47
+0800 and this task's `todo→ready` promotion commit `88acea4a6` is 2026-12-28 01:51 +0800.
**Carried forward, as the judge's own rollout note requires**: opting into the conservative variant is a
measured NON-EQUIVALENCE, not an improvement — the candidate still omits 9.7 % of reference-grounded
entities (245/2525) and 33.2 % of claims against the incumbent, in exchange for cost/latency; that
trade is why this stays opt-in and one edit reversible rather than becoming a default.

**DoD3 — rollback is one config change; no new driver kind.** The A4 arm rolls back by deleting one key
(same code, same workspace, 4/4 drained afterwards). No driver file, registry or supervisor is touched:
the diff above names no driver path, and the drain remains an operator batch (⛔ no `semantic` driver kind
— the existing control-plane projection is unchanged).

**Scope deviation, stated rather than papered over.** Plan item 1 names `http-openai` as an allowed value.
No OpenAI-format carrier exists in this build, and inventing one (or aliasing it onto
`http-anthropic`'s Anthropic-format POST) would be a different wire format that fails every call. So
`http-openai` is a **declared** name that is **refused** by name (`WARMUP_TRANSPORT_NOT_IMPLEMENTED`), never
aliased and never silently replaced by the default; the shipped carriers remain `claude-code` and
`http-anthropic`. The vocabulary, help text and the A3 arm all say this in the same words.
**Limitation, also stated**: the host-level `semantic warmup projects` coordinator still creates its
per-workspace runs on the production prompt and `claude-code` — the opt-in applies to the single-workspace
drain (`semantic warmup start`). Wiring the coordinator is a separate change (its own file/Touches).

**Can the test fail? Two mutations, each red on its arm (file restored afterwards; readings taken in this
worktree).** (i) `if (judge.verdict !== "pass")` → `if (false && …)` and likewise for the candidate check ⇒
A5 red: `a judged fail keeps the production prompt`. (ii) dropping the config-transport error push ⇒ A3 red:
`transport: http ⇒ one named error (got [])`. Both arms therefore observe what they claim and are not
echoes of a green run.

**Pre-merge gates (this worktree).** `git merge --no-edit develop` ⇒ merge commit `8ff1242bd`, then again
onto `develop` = `a28e63fe` (a sibling task landed real code; `npx tsc --noEmit -p packages/quay/` ⇒ exit 0
after it). `registry-bare-filename-scan.ts --check` ⇒ `PASS … 11 referenced script(s) + 1089 extra-kind
ref(s) … none in dead set (after=15)` (exit 0). `bash scripts/test.sh --for-task
gap-model-batch-transport-rollout --allow-thin` ⇒ **exit 0, 78/78 tests pass** on the merged tree (after
rebuilding the prebuilt dist the merge invalidated: `PREBUILT_DIST_STALE` was a real reading, fixed by the
prescribed rebuild, not waived). `worker-driver.ts --write-scoped-gate-cache` ⇒ `developSha
a28e63fe11b5c7293157b704da2d5e5f5a5f9b41`. `anti-drift-touches-check.ts --merge-target develop` ⇒
`ANTI-DRIFT OK … 4 actual file(s), all within declared Touches (5 glob(s))`.

## Touches

- packages/quay/src/cli/semantic-warmup.ts
- packages/quay/src/cli/help.ts
- packages/quay/src/semantic/task-semantic-service.ts
- plugin/test/model-batch-transport-optin.test.mjs
- tasks/gap-model-batch-transport-rollout.md

## ADR-007 暗轴记录

该轴仍暗,理由:本任务只增加配置读取/文档与测试，不改变生产 import 边或执行路径，L_D/L_G 不适用也未被测量。
