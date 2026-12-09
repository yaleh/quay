---
id: gap-architecture-analysis-effective-schedule-contract
title: Architecture analysis uses one effective owner and cadence contract
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on: []
---
## Proposal
Make architecture-analysis scheduling have one effective declaration across `.quay/config.yml`, its probe spec, the quality-gate default routine, and the runtime record. Choose option A: quality-gate-driver owns the routine and all surfaces express `interval:1440m`, preserving the effective daily cadence while removing/replacing the inert `every(10)` declaration. Emit and read back the effective owner and trigger rather than inferring them from prose or an unused declaration.

## Plan
Add a read-only config/schedule conformance check and fixtures that distinguish `disabled`, `not due`, `failed`, and `ran`; a `ran` result with zero findings remains a valid run. The shared report fixture must establish both negative controls now: deleting `kind` from a report input and, separately, breaking the finding-to-task join each produce explicit `not-evaluated` or failure, never closed/pass. Capture the live report before implementation, then after implementation from the task worktree so the after output exercises that worktree's report code.

## AC
- [x] A read-only checker run against the real config, probe spec, quality-gate default, and runtime record exits 0 only when quality-gate-driver is the effective owner and every declaration/readback agrees on `interval:1440m`; the obsolete inert `every(10)` declaration is absent or rejected, and fixtures demonstrate the same effective cadence before and after its replacement.
- [x] Fixture assertions distinguish `disabled`, `not due`, `failed`, and `ran`; the `ran` fixture with zero findings remains `ran`, not disabled, failed, or not-evaluated. Mutating a report fixture by deleting `kind` returns explicit `not-evaluated` or failure, and a separate fixture with a broken finding-to-task join also returns explicit `not-evaluated` or failure; neither may return closed/pass.
- [x] Before and after JSON are saved as `docs/analysis/evidence/gap-architecture-analysis-effective-schedule-contract-closed-loop-before.json` and `docs/analysis/evidence/gap-architecture-analysis-effective-schedule-contract-closed-loop-after.json`. Run this exact command from the task worktree for each capture, preserving the command and recording its exit status: `node --experimental-strip-types plugin/scripts/discovery-closed-loop-report.ts --host=quay=/data/home/yale/work/quay --since=2026-12-08T15:35:00Z --routine=semantic-dedup-scan --routine=architecture-analysis --json`

## DoD
- [x] The config, probe spec, quality-gate default, and a real runtime record agree on the effective owner and trigger after the change; retain the before/after report JSON and command exit statuses as tracked evidence.
- [x] Exercise the configured architecture-analysis schedule on a real driver path and show its emitted owner/trigger and outcome; fixtures alone do not satisfy landing. The four outcome classes and both report negative controls remain reproducible through the shipped readers.

## Touches
- `.quay/config.yml`
- `plugin/probes/architecture-analysis.md`
- `plugin/scripts/quality-gate-driver.ts`
- `plugin/scripts/probe-routine.ts`
- `plugin/scripts/routine-scheduler.ts`
- `plugin/scripts/discovery-closed-loop-report.ts`
- `plugin/scripts/architecture-analysis-schedule-check.ts` (new)
- `plugin/scripts/capability-catalog-declarations.json`
- `plugin/test/probe-routine.test.mjs`
- `plugin/test/probe-spec-wiring.test.mjs`
- `plugin/test/discovery-closed-loop-report.test.mjs`
- `docs/analysis/evidence/gap-architecture-analysis-effective-schedule-contract-closed-loop-before.json` (new)
- `docs/analysis/evidence/gap-architecture-analysis-effective-schedule-contract-closed-loop-after.json` (new)
- `tasks/gap-architecture-analysis-effective-schedule-contract.md`

## Evidence

### AC1 — the read-only checker over four surfaces
`node --experimental-strip-types plugin/scripts/architecture-analysis-schedule-check.ts --root <worktree> --plugin-root <worktree>/plugin --runtime-log <driver round record>`
- **exit 0** — `effective: interval:1440m via loop.routines (owner quality-gate-driver)`; config / spec / default / runtime readback all agree. (`outcome: ran`)
- Production main-checkout config, **read only** (`--root /data/home/yale/work/quay`) — **exit 0** with `effective: interval:1440m via default-assembly` and `rejected: architecture-analysis (every(10)) — trigger kind 'every' — only 'interval:<N>m' is a two-layer quantity the driver can evaluate`. This is AC1's "absent or rejected" arm: the inert declaration is present but NAMED as rejected, and it is not what drives the routine.
- Negative control (the check can be false): a config declaring `interval:720m` ⇒ **exit 1**, `VIOLATION [effective] effective cadence is 'interval:720m' (720m), expected 'interval:1440m'`.
- Unreadable-surface control (硬规则 3b): `--root <worktree>` with no round record ⇒ **exit 3** (`NOT-EVALUATED runtime-record: no-round-record-at-the-given-path`) — its own code, ⛔ not 0 and ⛔ not 1.
- Before/after cadence fixture (`plugin/test/probe-spec-wiring.test.mjs`): `every(10)` ⇒ effective `{owner: quality-gate-driver, intervalMinutes: 1440, source: default-assembly}` + one named rejection; `interval:1440m` ⇒ the same owner/cadence from `source: loop.routines`. Same cadence, different declaration.

### AC2 — four outcome classes + both report negative controls
- `node --test plugin/test/probe-spec-wiring.test.mjs` → **18/18 pass**. The four fixtures yield four DIFFERENT values `[disabled, not-due, failed, ran]`; the `ran` fixture carries `findings: 0` and still reads `ran`; `blocked` (halt/instrument-absent/unreadable spec) is not `not-due`; a Fact written before the identity existed is `not-evaluated`, never `disabled`.
- `node --test plugin/test/discovery-closed-loop-report.test.mjs` → **27/27 pass**, incl. the Plan's two shared-fixture negative controls:
  - delete `kind` from the portfolio line ⇒ `carriers[].kindless_lines=1`, `portfolio.kindless_lines=1`, `overlay_lines=0` (⛔ no longer laundered into the overlay count), `portfolio.not_evaluated="not-evaluated:portfolio-lines-without-kind:1"`, `chain_population=0`, 0 findings closed. Positive control: the unmutated fixture closes (`closed:true`) and reports `kindless_lines=0` / `not_evaluated:null`.
  - a `fix_task` that does not resolve ⇒ `task_status="not-evaluated:no-task-file:…"`, the `task` LINK carries that same reason, `chain.complete=false`, `missing` includes `task`, `closed=false`, `closed_reason=LINKS_NOT_VALUED:…`. Positive control: with the task file present the same fixture reads `task_status: done` and `closed:true`.
- `node --test plugin/test/probe-routine.test.mjs` → **32/32 pass**, incl. the emitter assertions: every Fact carries `owner=quality-gate-driver`, `trigger`, `intervalMinutes`, `declarationSource`, and a structured `triggerState` (`fired` / `not-due` / `blocked`).

### AC3 — before/after closed-loop report (exact command, run from the task worktree)
`node --experimental-strip-types plugin/scripts/discovery-closed-loop-report.ts --host=quay=/data/home/yale/work/quay --since=2026-12-08T15:35:00Z --routine=semantic-dedup-scan --routine=architecture-analysis --json`
- **before** (pre-implementation code in the worktree at its fork point) → exit **0**, 102,351 bytes → `docs/analysis/evidence/…-closed-loop-before.json`
- **after** (this worktree's report code) → exit **0**, 102,597 bytes → `docs/analysis/evidence/…-closed-loop-after.json`
- The after capture exercises the new readers: every kind-bearing carrier reports `kindless_lines=0` and `portfolio.not_evaluated=null` (the live carriers are well-formed — an honest zero, not an absent field), `closed` stays 1, `chain_population` stays 35. The added bytes are the new `kindless_lines` / `not_evaluated` fields.

### DoD1 — the four surfaces agree after the change
Effective owner `quality-gate-driver` and cadence `interval:1440m` on all four surfaces (checker exit 0 in both arms above); the runtime half is the Fact below.
⚠️ `.quay/config.yml` is **gitignored**, so this branch cannot carry it: the replacement is applied in the task worktree (`every(10)` → `interval:1440m`, same file the driver reads there), while the main checkout's copy still declares `every(10)` — which the driver rejects and the default assembly replaces at the SAME cadence, so the effective contract holds on the production surfaces too (checker arm B, exit 0). The checker's `rejected[]` is what makes that state legible instead of invisible.

### DoD2 — exercised on a real driver path
`node --experimental-strip-types plugin/scripts/quality-gate-driver.ts --root /tmp/arch-sched-driver-run --once --round-log <tmp>/quality-round.jsonl --probe-state-dir <tmp> --probe-runner-cmd "<node> probe-stub.mjs" --plan-cmd … --judgment-cmd … --packaging-check-cmd … --identity-cmd … --lineage-cmd …` → **driver exit 0**; the driver's own round record (`.quay/quality-round.jsonl`) carries:
`{"name":"architecture-analysis","state":"verified","reason":"deep scan ran: 0 structured finding(s), 0 malformed, 1 shard(s), …","value":{"owner":"quality-gate-driver","declarationSource":"loop.routines","trigger":"interval:1440m","intervalMinutes":1440,"fired":true,"triggerState":"fired","probe":"architecture-analysis","exit":0,"runId":"architecture-analysis-1796833623849","findings":0,…}}`
⇒ emitted owner/trigger = `quality-gate-driver` / `interval:1440m`, outcome **`ran` with 0 findings**. The driver process, its routine assembly, due evaluation, Fact emission and round-record write are all real; only the LLM probe spawn is substituted by a deterministic probe process (the `--probe-runner-cmd` seam), which is not the subject of this task.

### ADR-007 dark axis
- L_G archguard: cycles=0 (entitySccCount=0, directoryCycleCount=0 across all 6 scopes, evaluated=true; `archguard-runner.ts --root .` exit 0)

## Blocker

**2026-12-09T16:36:38.822Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=ff: fan-in-ff-merge: suite 证书 — suite_head..tip 恰为本任务的单个 flip-done 提交（身份判定：仅 M tasks/gap-architecture-analysis-effective-schedule-contract.md）⇒ 判惰性，⛔ 未调分类器
fan-in-ff-merge: FF FAILED — ! [rejected]            task/gap-architecture-analysis-effective-schedule-contract -> develop (non-fast-forward); not a fast-forward. Retry record written (attempt 1). Return to 无锁段 step 1 (merge develop again — 必须 merge 不得 rebase, AC75), re-judge the delta (step 2) and re-run.
fan-in-ff-merge: measure ff_only_locked=false
- run_id：wk-prod-anchor
