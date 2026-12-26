---
id: gap-cross-project-dogfood-quay-self-usage-c1-sdpzwv
title: "[cross-project dogfood] runAcceptance shells a criterion through
  /bin/sh, and verdictFromAcceptance maps a shell syntax error (exit 2) to…"
status: ready
labels:
  - gap
  - cross-project-dogfood
parent: null
children: []
extra: {}
---
## Proposal
Cross-project Quay dogfooding round `cpd-1110294-1798316385122-sdpzwv` read the real usage artifacts of source project `quay-self-usage` and formed this hypothesis; an independent verifier and an independent refuter both returned `supported`.

**Claim**: runAcceptance shells a criterion through /bin/sh, and verdictFromAcceptance maps a shell syntax error (exit 2) to `fail`, recording an unparsed criterion as a violated requirement, not not-evaluated.

**Quay-side components**: `packages/quay/src/core/acceptance-runner.ts`

**Why this is Quay-generic, not host-local**: the claim names Quay's own mechanism, not the source project's product; the source project is only where the failure became visible.

## Evidence
- `packages/quay/src/core/acceptance-runner.ts:121` — verdictFromAcceptance: cause is derived only from timedOut / code===null / 126|127 / exit 3
- `packages/quay/src/core/acceptance-runner.ts:132` — if (cause === null) return { verdict: "fail", cause: null, reason: r.reason };
- `packages/quay/src/core/acceptance-runner.ts:320` — spawnSync(shellCmd, { cwd, shell: true, timeout: timeoutMs, killSignal: "SIGKILL" })
- `tasks/gap-goal927-ac1069-closure-criterion-unrunnable-and-root-blind.md:22` — AC-1069 criterion is bare JS; gate-events 6/6 verdict:"fail", reason "acceptance failed (exit 2) — /bin/sh: 1: Syntax error: '(' unexpected"

- round: `cpd-1110294-1798316385122-sdpzwv` (record `cross-project-dogfood@cpd-1110294-1798316385122-sdpzwv::c1`)
- source project: `quay-self-usage`
- verifier verdict: `supported`; refuter verdict: `supported`

- REPRODUCED on Quay's own tree (this task's worktree at develop `0690e1595`), before the fix:
  `runAcceptance({ command: "printf \"(\" ; (" })` → `{ ok: false, code: 2, reason: "acceptance failed
  (exit 2) — /bin/sh: 1: Syntax error: end of file unexpected (expecting \")\")" }`, and
  `verdictFromAcceptance` → `{ verdict: "fail", cause: null }` — "this criterion is FALSE" about a
  criterion /bin/sh never executed. Same shape as the live AC-1069 ledger record.
- The discrimination the fix must keep: `exit 2` and a failing `grep -q x <missing>` ALSO report
  code 2 — after really running — so a rule that read "status 2 ⇒ not-evaluated" would swallow two
  genuine `fail`s (both are asserted as negative-control arms).

## Plan
1. Reproduce the claim from the cited positions above (the artifact that exposed it), then read the named Quay-side surface.
2. Either fix the mechanism, or record why the claim does not hold for Quay's own code — the round's refuter was satisfied, so "it is only that host" needs its own evidence.
3. Correct `## Touches` to the files the fix actually changes before editing them.

## Acceptance Criteria
- [x] the Quay-side mechanism named in the claim behaves as the claim says (reproduce it from the cited positions)
- [x] the fix is verified on Quay's own tree, not only on the source project that exposed it

## Definition of Done
- the defect is fixed or shown not to exist, and the round's claim is answered in the task body.

## Outcome — the round's claim, answered
**The claim HOLDS on Quay's own code, and is fixed here.**

- AFTER (same call, same cwd): `runAcceptance` returns `{ ok: false, code: null, unparsable: true,
  reason: "criterion not parseable by the shell — it never ran (sh -n: /bin/sh: 1: Syntax error: …)" }`
  and `verdictFromAcceptance` maps it to `{ verdict: "not-evaluated", cause: "unparsable" }`.
- How: `runAcceptance` asks `sh -n` (parse WITHOUT executing) whether the SAME text was ever runnable,
  but only when a run came back nonzero — a passing criterion costs no extra spawn, and the
  discrimination is deterministic (no matching on the shell's locale-dependent error message). A check
  that cannot answer (no /bin/sh, its own spawn error/deadline, win32 `cmd.exe`) keeps the previous
  mapping instead of inventing a cause, and `code` is `null` for an unparsable criterion because it has
  no exit code of its own — reporting the shell's 2 as the criterion's exit is what made the two
  indistinguishable. `NotEvaluatedCause` gains `unparsable`; `runAcceptanceCapture` carries the flag
  too, and `quay gate --dry-run` prints "the shell cannot parse this criterion — it never ran" instead
  of mirroring a fabricated `exit 2`.
- Recorded at every write point: `quay goal gate` and MCP `goal_gate` (goal ledger) both record
  `verdict:"not-evaluated"` + `payload.cause:"unparsable"`, and the acceptance gate (`quay gate`)
  records `verdict:"not-evaluated"` — while `exit 2` after really running still records `fail`.
- Verified on Quay's own tree: `packages/quay/test/goal-gate-verdict-mapping.test.mjs` 22/22 pass
  (mapping arm + real-runner arm + CLI and MCP ledger arms + the `exit 2` control),
  `packages/quay/test/acceptance.test.mjs` 44/44 pass (task-gate ledger arm, `exit 2` control,
  dry-run arm), `npx tsc --noEmit -p packages/*` exit 0 for all four packages.
- **A pre-existing assertion pinned the OLD mapping, and the full suite caught it** (the scoped gate
  cannot: the file is outside this task's delta until edited). `packages/quay/test/goal-gate.test.mjs`
  (gap-ac168-criterion-sh-incompatible arm) asserted `assert.match(reason, /exit 2/)` for a bash-only
  `<(...)` criterion — i.e. it pinned the very conflation this task removes. Its property is
  unchanged (such a criterion still does not PASS), so it was updated IN THIS COMMIT, not loosened:
  it now asserts `ok === false` AND `kind === "not-evaluated"` AND `doesNotMatch(reason, /exit 2/)`
  AND that the reason names the criterion as never parsed/run. The `exit 2` AFTER REALLY RUNNING arm
  (still `fail`) is untouched in `goal-gate-verdict-mapping.test.mjs` / `acceptance.test.mjs`.
- Scoped gate green on the CURRENT branch, after merging develop (`a0b2d105`) and rebuilding the
  bundles with fan-in's own `ensurePrebuiltDist` command sequence (the worktree's dist was
  `PREBUILT_DIST_STALE` purely on mtime after the merge rewrote the sources; content-identical, and
  `scripts/test.sh` never builds by design): `bash scripts/test.sh --for-task
  gap-cross-project-dogfood-quay-self-usage-c1-sdpzwv --allow-thin` → **171/171 pass, exit 0**
  (the 165 prior tests + the 6 in `goal-gate.test.mjs`, which the delta now scopes in).
  `anti-drift-touches-check` → OK (5 actual files, all within the declared Touches);
  `registry-bare-filename-scan --check` → exit 0; `dark-axis-record-check` → RECORDED.
  `worker-driver --verify-run` → `classification:"green"`, `mustFix:[]`; `--verify-rerun` →
  `nothing-to-rerun`.

## Axis record (ADR-007)
- L_D import-edges: added=0 removed=0 (measured on this branch's diff: `git diff develop...HEAD -- '*.ts' '*.mjs' | grep -c '^+import'` = 0 and `'^-import'` = 0)
- L_G 该轴仍暗,理由: this slice changes one leaf function's verdict mapping — no module boundary, cycle or god-package moves, and the L_G probe (git-lens-l-g-structural-drift.ts) is archived, so no L_G reading exists to take here.

## Touches
- `packages/quay/src/core/acceptance-runner.ts`
- `packages/quay/src/cli/gate.ts`
- `packages/quay/test/acceptance.test.mjs`
- `packages/quay/test/goal-gate-verdict-mapping.test.mjs`
- `packages/quay/test/goal-gate.test.mjs`
- `tasks/gap-cross-project-dogfood-quay-self-usage-c1-sdpzwv.md`

## Blocker