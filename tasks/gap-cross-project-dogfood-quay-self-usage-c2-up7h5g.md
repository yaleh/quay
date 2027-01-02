---
id: gap-cross-project-dogfood-quay-self-usage-c2-up7h5g
title: "[cross-project dogfood] claim-task.ts:997 folds an ambiguous marker push
  into 'rejected', so admitMain prints 'already-claimed: another machine…"
status: ready
labels:
  - gap
  - cross-project-dogfood
parent: null
children: []
extra: {}
---
## Proposal
Cross-project Quay dogfooding round `cpd-18193-1798855927883-up7h5g` read the real usage artifacts of source project `quay-self-usage` and formed this hypothesis; an independent verifier and an independent refuter both returned `supported`.

**Claim**: claim-task.ts:997 folds an ambiguous marker push into 'rejected', so admitMain prints 'already-claimed: another machine claimed the marker first' and a host with no network skips a task nobody claimed.

**Quay-side components**: `plugin/scripts/claim-task.ts`

**Why this is Quay-generic, not host-local**: the claim names Quay's own mechanism, not the source project's product; the source project is only where the failure became visible.

## Evidence
- `/data/home/yale/work/quay/plugin/scripts/claim-task.ts:997` — return outcome === "definite-failure" ? "definite-failure" : "rejected";
- `/data/home/yale/work/quay/plugin/scripts/claim-task.ts:1307` — process.stdout.write(`already-claimed: task/${candidateId} marker push rejected on ${remote} (another machine claimed the marker first)\n`);
- `/data/home/yale/work/quay/tasks/gap-claim-task-check-touches-assert-unknown.md:38` — 生产上，一台建不了线程的机器会认为任务已被别人认领，从而跳过它。
- `/data/home/yale/work/quay/tasks/gap-claim-task-check-touches-assert-unknown.md:44` — develop 最近 20 条 conclusion=failure 的 CI run 中，6 条带 /plugin/test/claim-task.test.mjs passed=false

- round: `cpd-18193-1798855927883-up7h5g` (record `cross-project-dogfood@cpd-18193-1798855927883-up7h5g::c2`)
- source project: `quay-self-usage`
- verifier verdict: `supported`; refuter verdict: `supported`

## Answer (the round's claim, reproduced on Quay's own tree and fixed)

**The claim holds, exactly at the cited position.** `publishMarker` classified its own push with the
four-state `classifyPushResult` (`applied` / `contended` / `definite-failure` / `ambiguous` — the
classifier's own contract says `ambiguous` is "never a refusal … that would let a lost response look
like a decided verdict"), then FOLDED that answer back into three states:

    return outcome === "definite-failure" ? "definite-failure" : "rejected";   // pre-fix :997

so `contended` (the remote REFUSED the ref update — a decided verdict) and `ambiguous` (the exchange
broke after the request may have applied — NO verdict at all) became the same value. `admitMain`
then printed `already-claimed: … (another machine claimed the marker first)` and returned 1 for both,
and claim-task.sh's own documented exit contract says exit 1 is "a refusal … a DECIDED verdict about
an observed canonical state".

**Reproduction (executed, not read).** A real bare-repo world (machine A + a shared remote) with ONE
seam: a `git` shim on the claim process's PATH that delegates to the real git binary and fails ONLY
the `task/<id>` marker push, with the VERBATIM stderr a real connect timeout produces (measured
2027-01-02 with `GIT_SSH_COMMAND='ssh -o ConnectTimeout=2' git push ssh://10.255.255.1/x`:
`ssh: connect to host …: Connection timed out` + `fatal: Could not read from remote repository.`;
the second line alone is a DEFINITE_FAILURE phrase, which is why ambiguity is tested first and why
this was reachable on a host with no usable network). Pre-fix result:

    EXIT = 1
    STDOUT = "already-claimed: task/alpha marker push rejected on <shared.git> (another machine claimed the marker first)\n"
    STDERR = ""                                  ← no cause on stderr at all
    MARKER REFS ON SHARED REMOTE = ""            ← NOBODY had claimed the task
    LEDGER REF ON SHARED REMOTE  = "refs/heads/quay/claim-ledger"   ← our admission DID land

i.e. the ledger admitted us, the marker never existed, and the only line the dispatcher reads said
another machine had claimed it — the "skips a task nobody claimed" failure in the claim.

**The fix (three parts, one file).**
1. `publishMarker` no longer maps: it returns `classifyPushResult`'s answer unchanged (`applied` →
   `pushed`), so all four states reach the caller (`claim-task.ts:1051`).
2. `readMarkerOutcome(marker, {admitted})` — new PURE, exported decision: `published` / `refused` /
   `couldNotEvaluate`, exactly one true; `skipped` is a non-verdict unless something was admitted;
   any value the reader cannot explain is `couldNotEvaluate`, never `refused` (硬规则 3b)
   (`claim-task.ts:425`).
3. `--admit` treats an unverified publication as could-not-evaluate: exit 2, a stderr cause that
   names the marker as UNVERIFIED and tells the operator to re-read with `--status` before retrying,
   and explicitly not another machine's claim (`claim-task.ts:1339-1361`). `--reclaim`'s incomplete
   takeover now routes ambiguity to its stderr cause too (`claim-task.ts:1516-1520`).

**Post-fix, same scenario:** exit 2, `remote-failure: … (the task/alpha marker publication is
UNVERIFIED: the push broke after the request may have applied … nothing here says another machine
claimed it)`, no `already-claimed` line, marker still absent on the remote. Negative controls keep
their own behaviour: a genuinely REFUSED update still prints `already-claimed` + exit 1 with empty
stderr; a DEFINITE failure still exits 2 with `marker publication could not reach`.

**Verified on Quay's own tree** (AC2): `plugin/test/claim-marker-ambiguous.test.mjs` (5 tests, real
git repos, the CLI entry `claim-task.sh`) — RED before the fix (2 failed for exactly the two
symptoms above, the JSON report reading `marker="rejected"` instead of `"ambiguous"`), GREEN after
(5/5). The claim family is unregressed: `claim-task`, `claim-protocol-owner-fencing`,
`claim-settlement-recovery`, `claim-lease-liveness`, `claim-overlap-race`,
`claim-protocol-concurrency`, `claim-protocol-shadow` → 49 pass / 1 skipped (live/gated) / 0 fail.

## Plan
1. Reproduce the claim from the cited positions above (the artifact that exposed it), then read the named Quay-side surface.
2. Either fix the mechanism, or record why the claim does not hold for Quay's own code — the round's refuter was satisfied, so "it is only that host" needs its own evidence.
3. Correct `## Touches` to the files the fix actually changes before editing them.

## Acceptance Criteria
- [x] the Quay-side mechanism named in the claim behaves as the claim says (reproduce it from the cited positions) — reproduced by execution: pre-fix `claim-task.sh --admit` exits 1 and prints `already-claimed: task/alpha marker push rejected … (another machine claimed the marker first)` while the shared remote holds the ledger ref and NO `task/*` marker (nobody claimed it); the fold is at `publishMarker`'s `return outcome === "definite-failure" ? "definite-failure" : "rejected"`.
- [x] the fix is verified on Quay's own tree, not only on the source project that exposed it — `plugin/test/claim-marker-ambiguous.test.mjs` drives the real `claim-task.sh` against real temp bare-repo worlds: RED pre-fix (2 failures on the two claimed symptoms), GREEN post-fix (5/5), plus its negative controls (contended ⇒ exit 1 already-claimed; definite ⇒ exit 2 marker-unreachable) and the claim-family regression run (49 pass / 1 skipped / 0 fail).

## Definition of Done
- the defect is fixed or shown not to exist, and the round's claim is answered in the task body.
  - FIXED (see `## Answer`): `publishMarker` passes `classifyPushResult`'s four states through, `readMarkerOutcome` (pure, unit-tested) decides, and `--admit` reports an unverified marker publication as could-not-evaluate (exit 2, cause on stderr) instead of another machine's claim.

## Dark axis (ADR-007)
- 该轴仍暗,理由:本修复只在一个文件内重构一个纯判定函数与其两个适配器调用点（无新模块、无新增或删除跨模块依赖边、不连 packages 依赖图），L_D/L_G 的读数不因本 delta 移动，也没有可由它测得的新数值。

## Touches
- `plugin/scripts/claim-task.ts`
- `plugin/test/claim-marker-ambiguous.test.mjs`
- `tasks/gap-cross-project-dogfood-quay-self-usage-c2-up7h5g.md`
