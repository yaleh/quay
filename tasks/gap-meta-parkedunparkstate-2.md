---
id: gap-meta-parkedunparkstate-2
title: Re-land the unpark falsifiability arm so production stops reporting a
  still-parked assertion as unpark-passed
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
AC-1060's fix (commit dfd994d34, +95 lines in the unpark judge and +65 test lines) exists only on goal/GOAL-926 — not an ancestor of develop or of the author checkout production runs — while its carrier task is already done, so the running code still returns `unpark-passed` from exit 0 alone and the production parking carrier keeps listing gap-meta-rundraftcommitmentreadingpass as unpark-passed off a command that asserts 'still-parked'.

本轮读数（parking.parked.entries）= `[{"id":"gap-meta-rundraftcommitmentreadingpass","status":"needs-human","state":"unpark-passed","command":"grep -q '^\\*\\*PARKED\\*\\*' tasks/gap-meta-rundraftcommitmentreadingpass.md && echo still-parked","expectedOutput":null,"exitCode":0,"output":"still-parked\n\n","note":"unpark check PASSES today (exit 0) but the task is still PARKED"}]`，采于 2026-12-24T21:48:56Z，由 meta-driver 机械采集。
⚠️ 机制词 `ParkedUnparkState` 命中【已完成】任务：gap-ac1060-unpark-passed-must-survive-marker-removal.md[done]、gap-meta-parkedunparkstate.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## Acceptance Criteria
- [x] `node --no-warnings --experimental-strip-types --test plugin/test/needs-human-parking-recheck.test.mjs && node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1060` ⇒ Both arms exit 0: the unpark judge's own tests pass on the marker-removal direction, and AC-1060's criterion — which re-runs every reported unpark-passed command on a copy with the PARKED marker stripped — passes against a freshly written production carrier.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制
该轴仍暗,理由:本轮无新结构（判官与其测试都只复用既有实现，分支相对 develop 无代码差异），L_D/L_G 未重测；证据是既有判官的绿/红成对读数。

## Touches
- `plugin/scripts/needs-human-parking-recheck.ts`
- `plugin/test/needs-human-parking-recheck.test.mjs`
- `tasks/gap-meta-parkedunparkstate-2.md`

## Evidence

**结论：机制已在 develop / author 上，本任务无需再 land 代码，⛔ 未新建并行机制。**
- `9108eb50a4c3faa6d3a9639924ec839eccdf7707`（"parking: an unpark pass must SURVIVE the PARKED marker being removed"，2026-12-24T21:55:47+08:00）是 develop 与生产主检出 `author` 的祖先：`git merge-base --is-ancestor 9108eb50a develop` exit 0、`… author` exit 0。它把本任务要求的可证伪前提落地，且比 goal 分支上的 `dfd994d34` 更严：可证伪复跑**不经**注入的 `run` seam（seam 不能自证 pass），并同步 `plugin/scripts/task-file-bypass-check.ts` 的 allowlist。
- `dfd994d34` 本身仍不是 develop 祖先（只在 `goal/GOAL-926` 上）——不需要 cherry-pick：等价且更强的实现已在 develop。
- 本分支相对 develop 无代码差异（两个 Touches 代码文件的 sha256 已与 develop 核对一致：`fb22deeb126fbff3ae180e11596dc02737d13166da4ea6524bd51cc03a37a13b`、`2c1365414ab0d4f0ebcbd5d4483b789247ea5b5e2176cd827c0f42f0fdbb8cab`）；本任务的提交只含本任务文件（勾选 + 本节证据）。

**AC 臂 1 — 判官自身测试**（worktree `/data/home/yale/work/quay-worktrees/gap-meta-parkedunparkstate-2`）
- `node --no-warnings --experimental-strip-types --test plugin/test/needs-human-parking-recheck.test.mjs` ⇒ exit 0，`tests 35 / pass 35 / fail 0`，含 `✔ AC2(n) — a pass must SURVIVE the PARKED marker being removed (…isbareassignmentcommand)`。

**AC 臂 2 — AC-1060 criterion 对新鲜生产载体**
- 用生产写入路径（`scanParkingBoard(cwd)` + `writeParkingReading(cwd, …)`）在该 worktree 落出 `.quay/needs-human-parking-recheck.json`（at=`2026-12-24T23:02:52.451Z`；运行时载体，收尾前删除）：`counts={"unpark-passed":0,"unpark-still-blocked":1,"no-unpark-check":2,"not-evaluated":1}`、`entries=[]`、`parked_total=11`；`gap-meta-rundraftcommitmentreadingpass` 具名为 `not-evaluated`，note 点名方向：「on a copy with every line-start **PARKED** line removed … it exited 1 — so its exit 0 IS the still-parked state and cannot tell blocked from unblocked」。
- 从 `quay goal get AC-1060 --json` 取 criterion 原文（YAML 解析后的折叠标量，⛔ 非正则截取），在 cwd=该 worktree 实跑 ⇒ exit 0：`{"unparkPassed":0,"judged":1,"clearedArmGreen":true}`（judged=1 ⇒ 不是真空）。
- 字面 AC 命令 `node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1060` ⇒ exit 0，`verdict=pass`，`evaluationRoot=/data/home/yale/work/quay-worktrees/goal-GOAL-926`（该根载体 at=`2026-12-24T22:53:05.065Z`，同形 unpark-passed=0）。

**DoD 1 的负控制（红/绿成对 ⇒ 判据能取假）**
- 变异：在 `whyPassIsNotFalsifiable` 函数体首行插 `return null;`（= 旧行为：exit 0 即铸 pass），其余字节不动 ⇒
  - `--test-name-pattern='AC2\(n\)'` ⇒ **fail 1**：`actual: 'unpark-passed'` / `expected: 'not-evaluated'`，output `still-parked`；
  - 同一变异下重写载体 ⇒ `counts={"unpark-passed":1,"unpark-still-blocked":1,"no-unpark-check":2,"not-evaluated":0}`、`entries=[gap-meta-rundraftcommitmentreadingpass]`（复现 Finding 的读数原形）；
  - AC-1060 criterion 在同一变异载体上 ⇒ **exit 1**：`UNMET: 1 unpark-passed report(s) whose own command cannot tell blocked from unblocked: gap-meta-rundraftcommitmentreadingpass: declared unpark check exits 1 on a copy with the PARKED marker removed, yet the arm reports unpark-passed`。
- 还原用字节备份 `cp`（⛔ 不用 stash / `git checkout --`），`sha256sum -c` 报 OK（`fb22deeb…a13b`），随后复跑恢复绿（上面两条读数）。

**DoD 2 — 不新建并行机制**
- 唯一判官仍是 `plugin/scripts/needs-human-parking-recheck.ts` 的 body-PARKED 臂（`ParkedUnparkState` 四态不变）；本会话未新增任何判官/探测器/载体，只做既有实现与 AC-1060 criterion 的验证 + 负控制。

**生产载体现状（主检出，不是本 worktree）**
- `/data/home/yale/work/quay/.quay/needs-human-parking-recheck.json`（at=`2026-12-24T23:00:34.907Z`）已是修复后形态：`unpark-passed=0 / unpark-still-blocked=1 / no-unpark-check=2 / not-evaluated=1` ⇒ Finding 里 21:48:56Z 那条假阳（still-parked 却报 unpark-passed）已从生产读数中消失。