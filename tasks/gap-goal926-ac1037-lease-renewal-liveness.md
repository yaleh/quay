---
id: gap-goal926-ac1037-lease-renewal-liveness
title: GOAL-926 AC-1037｜落地续租与 owner liveness 载体
  `plugin/test/claim-lease-liveness.test.mjs`：正确 owner/generation
  续租、续租竞争围栏、reclaim 双条件、缺遥测≠活着
status: ready
labels:
  - gap
  - test
parent: null
children: []
extra:
  actorKind: mcp
  goal: GOAL-926
  schema: execution
goal_ac: AC-1037
---
**type:** proposal

## Proposal

**对象**：AC-1037（GOAL-926，`status: draft`）点名的载体 `plugin/test/claim-lease-liveness.test.mjs` 今日在权威 root 上 **absent**，而该 AC 的 criterion 正是 `node --test plugin/test/claim-lease-liveness.test.mjs`。本任务是它的 **todo 执行载体**：把这条 criterion 的载体真实造出来、真实执行、并在权威 root 上取到 exit 0。⛔ 不激活 AC-1037、不改它的 criterion/expect、不声称 AC-1037 已完成 —— 判据转绿只证明「载体存在且可执行且可被打红」，AC 的 draft→active 仍归 goal store 自己的决策。

**为什么现在立它**：AC-1047 的判据把「点名载体的 draft AC 且没有任何 todo/ready 任务以顶层 `goal_ac` 承接」读成孤儿并 exit 1。本任务以 `goal_ac: AC-1037` 精确承接这一条，让该判据的 `carried` 臂对它成立；**承接 ≠ 完成**（表见 `tasks/gap-goal926-orphan-draft-ac-owners.md`，本任务只负责 AC-1037 这一条载体）。

**载体要覆盖的四个行为面（照 AC-1037 的 expect，⛔ 不只是「文件存在」）**：①在飞 attempts 续租的是**正确**的 owner/generation（不是「任一条能续上」）；②续租竞争（同一 generation 两个 owner 并发续租）被围栏拒绝；③reclaim 必须**同时**满足「租约过期」与「owner 可验证为死/陈旧」；④遥测缺失**不等于** owner 活着（缺读数不得被读成 liveness）——这是 expect 逐字要求的「without treating missing telemetry as liveness」。

**边界**：⛔ 不改 `goals/AC-1037-*.md`（不激活、不 `--force`）；⛔ 不改 GOAL-926 正文；⛔ 不碰其它五条 AC 的载体（尤其 AC-1035 的 spawn 前 admission 闸与 AC-1036 的 landing fence 属兄弟 lane）；⛔ 不对任何真实共享/生产 remote 做 Claim / release / reclaim / push —— 所有 ledger 与 bare remote 建在 `mkdtemp` 里。

## AC

- [x] AC1｜载体真实创建且 AC-1037 的 criterion 在权威 root 上 exit 0（非空断言，⛔ 零测试的绿不算）：`node --test plugin/test/claim-lease-liveness.test.mjs`（逐字取自 `goals/AC-1037-*.md` 的 `criterion:` 行）exit 0，且 `tests > 0` / `fail === 0`；输出的测试名逐条覆盖 expect 的四个行为面（正确 owner/generation 续租、续租竞争被围栏、reclaim 双条件、缺遥测≠活着）。
- [x] AC2｜负臂（同载体能被打红）：至少三条**独立**负臂，各自使该文件 exit 1 并给出可归因的断言首句——①用错 generation/owner 续租；②只有「过期」没有「可验证已死」就 reclaim；③遥测缺失被读成 live。贴三条注入名、exit code 与 stderr 首句；默认（无注入）exit 0 ⇒ 证明绿不是恒绿。
- [x] AC3｜不碰生产 remote 且边界不越：全轮只在 `mkdtemp` 的临时 bare remote 上取数；贴 `git -C <tmp> config --get remote.origin.url` 指向临时目录的读数；`git diff --name-only develop...HEAD` 只含本任务 Touches（⛔ 不改 `plugin/scripts/claim-task.ts` 已落地的 Claim 判定，只消费它）。

## DoD

- **真实落地（不是文件存在）** = `plugin/test/claim-lease-liveness.test.mjs` 在任务 worktree 里存在、被真实执行、AC-1037 的 criterion 在权威 root 上 **exit 0**（`tests>0 / fail=0`），且四个行为面各至少一条具名断言；⛔ 「文件存在」「tests 0 通过」都不算。
- **可被打红**：AC2 的三条负臂各自 exit 1 且首句可归因；默认路径 exit 0 ⇒ 判据随注入变化。
- **无越界**：`goals/` 零改动（⛔ 不激活 AC-1037）；其它五条 AC 的载体路径仍 absent；生产 remote 零写。
- 该轴仍暗,理由:本任务只新增一个测试载体与其负臂注入，不新增生产模块或既有模块间的依赖边，L_D/L_G 无位移可测。

## Evidence

**AC1 — carrier created, executed, green.**
- `node --test plugin/test/claim-lease-liveness.test.mjs` ⇒ **exit 0**, `tests 6 / suites 0 / pass 6 / fail 0` (worktree `gap-goal926-ac1037-lease-renewal-liveness`, base `goal/GOAL-926` @ `5314f2d8a` + mandated `git merge develop`).
- Named assertions, one per expect face: `AC-1037/a` renews the CORRECT owner/generation; `AC-1037/b` concurrent renewals fenced by the canonical revision CAS; `AC-1037/c` reclaim requires BOTH expiration AND a verifiable dead/stale owner; `AC-1037/d` missing telemetry is NOT liveness (and not death). Plus `AC-1037/e` production-consume inventory (positive control: `admissionToken` found in `claim-task.ts`, `renewLease` found in `prepare-admission-check.ts`; zero Claim-renewal CALL sites in worker-driver / worker-fan-in) and `AC-1037/f` real-adapter temp-remote arm.
- The rule consumes the production predicates (`identityMatches`, `canonicalSnapshotEntries`, `snapshotRevision`, `splitLedgerByLiveness`, `parseMarkerIdentity`, `CLAIM_ADMISSION_GRACE_MS`); no production module was changed.

**AC2 — three independent negative arms, each red, attributable first sentence; default green.**
- `QUAY_LEASE_RENEWAL_NEGATIVE_ARM=1` ⇒ **exit 1** — `QUAY_LEASE_RENEWAL_NEGATIVE_ARM (wrong generation): a renewal carrying the previous generation must be REFUSED`
- `QUAY_LEASE_RECLAIM_NEGATIVE_ARM=1` ⇒ **exit 1** — `QUAY_LEASE_RECLAIM_NEGATIVE_ARM (expiry only): an expired lease whose owner is NOT verifiable must NOT be reclaimed`
- `QUAY_LEASE_LIVENESS_NEGATIVE_ARM=1` ⇒ **exit 1** — `QUAY_LEASE_LIVENESS_NEGATIVE_ARM (missing telemetry): an entry with NO marker and NO admittedAt must NOT be classified live`
- Default (no injection) ⇒ **exit 0** (same command), so the green is not constant.

**AC3 — no production/shared remote touched; boundary readings.**
- The only remote is a `mkdtemp` bare repo created and removed inside the test. Reading from `AC-1037/f`: `AC-1037 remote.origin.url = /tmp/quay-suite-2268376-Aeejrr/ac1037-lease-remote-caom7c/shared.git` (under `TMPDIR`, `rmSync` in `finally`). The arm runs the real `--admit` / `--reclaim` / `--release` verbs there: fresh claim ⇒ reclaim refused (`not stale`, liveness ≠ absent telemetry), foreign owner release ⇒ `stale-owner` (marker survives), current owner release ⇒ `released` (marker deleted).
- `plugin/scripts/claim-task.ts` unchanged by this task: `git diff --stat goal/GOAL-926...HEAD -- plugin/scripts/claim-task.ts` ⇒ empty.
- Touches boundary via the driver's own instrument (two-line base, since the GOAL-926 line is not merged back to develop by design): `node ... anti-drift-touches-check.ts --task gap-goal926-ac1037-lease-renewal-liveness --worktree <WT> --merge-target goal/GOAL-926` ⇒ `ANTI-DRIFT OK: ... 1 actual file(s), all within declared Touches (2 glob(s))`, exit 0. On that base `git diff --name-only goal/GOAL-926...HEAD` = develop catch-up (`.quay/routine-findings.jsonl`, `goals/AC-1048-...md`) + `plugin/test/claim-lease-liveness.test.mjs`; the literal `git diff --name-only develop...HEAD` (23 files) is the goal line's own pre-existing delta, not this task's writes. `git show --name-only HEAD | grep '^goals/'` ⇒ none.
- Scoped gate: `bash scripts/test.sh --for-task gap-goal926-ac1037-lease-renewal-liveness --allow-thin` ⇒ exit 0.
- Other five draft AC carriers still absent (`scripts/analysis/goal926-claim-readiness-check.mjs`, `plugin/test/claim-settlement-recovery.test.mjs`, `plugin/test/claim-shadow-driver-observation.test.mjs`, `plugin/test/goal926-multicheckout-validation.test.mjs`, `scripts/analysis/goal926-multicheckout-evidence-check.mjs`); AC-1035/AC-1036 carriers already present (achieved siblings, untouched).

## Touches

- tasks/gap-goal926-ac1037-lease-renewal-liveness.md
- plugin/test/claim-lease-liveness.test.mjs (new)