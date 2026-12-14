---
id: gap-worker-premerge-dead-set-check
title: worker 退出前必跑 registry-bare-filename-scan --check（dead-set test-pin 在会话内发现，<5s）
status: ready
labels:
  - gap
  - defect
  - static-gate
  - worker
parent: null
children: []
extra: {}
depends_on:
  - gap-fan-in-lock-recheck-worktree-absent-already-landed
---
## Finding

**确定性静态门只在 worker 退出后才被发现**：2026-12-13 的 `gap-routine-architecture-analysis-dup-canonical-json-five-implementations-three-se` 第一次尝试（提交 `a219ccf90`）在 `plugin/test/canonical-json-lib.test.mjs` 里用字符串字面量 pin 了 `plugin/scripts` 的裸文件名；`registry-bare-filename-scan` 把它算作 test-pin 引用，而 `proposal-convergence.ts` 在 `docs/analysis/dead-set-recomputed.json` 的死集快照里，于是 fan-in 的静态门报 `RED: referenced script(s) still in dead set`，suite 0 tests executed。worker 已退出，任务 `exited-not-landed`，重派一整次会话才修（`04c104e06`）。

该 checker 在 `plugin/scripts/runner-static-gate.ts` 的条目只在 worker 退出后的全量 suite 判 whole-store（同期落地的 `--check-delta` 只在 scoped 门被选择器选中时才跑），所以 `preMergeNote()` 里的 pre-merge scoped gate 结构上不保证跑它。`--check` 实测约 1s（本任务读数 `real 0m0.115s`~`0m1.0s`），完全适合放在 worker 回合内。

**成本**：约 1 小时。

### 改法

1. `preMergeNote()`（创建/续做 prompt 共用）新增一条 worker 退出前必跑步骤，argv 用 `kernelSiblingArgv("registry-bare-filename-scan.ts")` 解析（与 `antiDriftPreExitNote()` 同一手法）：`<argv> --check --root <worktree>`。exit 1 ⇒ 贴出点名的死集脚本，要求在本会话内修掉（不得把死脚本按 basename pin 活）；exit 3 ⇒ 如实说 cannot evaluate，不得当通过。
2. `worker-fan-in.ts` 在 `suite-start` 之前、`anti-drift` 之后加同名 step 作为不依赖 prompt 的兜底：同一 argv，exit 1 时秒级 fail，而不是跑完 suite 才红。
3. 不改 `runner-static-gate.ts` 的 tier/scoped 声明；全量 suite 仍跑同一个 checker。

### 负控制

- 干净 worktree ⇒ `--check` exit 0，步骤绿。
- 含 `proposal-convergence.ts` 裸文件名 pin 的 worktree ⇒ exit 1 且 stderr 点名该脚本。
- checker 解析不出 / `.quay/config.yml` 或 dead-set 载体缺失 ⇒ exit 3，prompt 与 step 都报 not-evaluated，不得与 pass 同形。

### 验证读数

- 在事故形态夹具（`a219ccf90` 的测试文件）上运行同一 argv：墙钟 < 5000ms 且 exit 1（贴 `time` 与 stderr 首行）。
- 干净 worktree 同 argv exit 0（负控制）。
- `node --test plugin/test/worker-driver.test.mjs plugin/test/worker-driver-fan-in-s06.test.mjs` 贴 tests/pass/fail。

## AC

- [x] AC1 `preMergeNote()` 对创建与续做两个 prompt 都输出该 argv（各贴 1 行）。
- [x] AC2 负控制：干净 worktree exit 0；死集 pin 夹具 exit 1 且点名；exit 3 不得当 pass。
- [x] AC3 验证读数：坏夹具上该步骤墙钟 < 5000ms 且 exit 1（贴读数）。
- [x] AC4 fan-in 的 step trace 中该 step 位于 `suite-start` 之前（贴顺序）。
- [x] AC5 `scripts/test.sh --for-task gap-worker-premerge-dead-set-check` exit 0。

## DoD

REAL LANDING：把事故测试形态放进一个真实 worktree，worker 的 pre-merge 步骤实际 exit 1 并点名 `proposal-convergence.ts`；清掉 pin 后同一步骤 exit 0。

- [x] AC1–AC5 通过并贴读数。
- [x] 全量 suite 的 full-tier 归属不变。
- [x] 退出码三态（0/1/3）在 prompt 与 step 中都可区分。

## Evidence

- AC1（能取假，两 builder 逐字 argv；测试断言二者各自 === `kernelSiblingArgv("registry-bare-filename-scan.ts")` + `--check --root <worktree>`）：
  - CONTINUE_ARGV: `node --no-warnings --experimental-strip-types /home/yale/work/quay-worktrees/gap-worker-premerge-dead-set-check/plugin/scripts/registry-bare-filename-scan.ts --check --root /home/yale/work/quay-worktrees/gap-worker-premerge-dead-set-check`
  - CREATE_ARGV: `node --no-warnings --experimental-strip-types /home/yale/work/quay-worktrees/gap-worker-premerge-dead-set-check/plugin/scripts/registry-bare-filename-scan.ts --check --root <the worktree path you created in step 1>`
- AC2（负控制，三臂实测）：干净 worktree 同 argv exit 0（`PASS: bare-filename scan found 11 referenced script(s) + 971 extra-kind ref(s); … none in dead set (after=15)`）；事故形态夹具（复制真实载体 + 裸文件名 pin）exit 1，stderr `RED: referenced script(s) still in dead set: proposal-convergence.ts`；死集载体缺失 exit 3 `NOT-EVALUATED: docs/analysis/dead-set-recomputed.json absent (dead-set not yet recomputed)`，⛔ 与 pass 同形。prompt 同句写明 `exit 3 ⇒ not-evaluated (⛔ a pass)`；fan-in 把 exit 3 记 `verdict:"not-evaluated"`（独立取值）且不拦，0 记 `green`，1 记 `red`（见 AC4 行与 s06 三测）。
- AC3（验证读数）：事故形态夹具上同一 argv：`real 0m0.115s`（115ms < 5000ms）、`RED: referenced script(s) still in dead set: proposal-convergence.ts`、EXIT=1。真 worktree 的 DoD 探针同 argv `real 0m0.962s` exit 1。
- AC4（验证读数，一次真实 `runMechanicalFanIn` 的 per-run step trace）：`acquire-fan-in-lock > merge-develop > anti-drift > dead-set-check > delta > delta-shadow > doc-check > typecheck > build-dist > scoped-gate > instrument-probe > ac-precheck > suite-start > suite-end > …`；该步记录 `{"step":"dead-set-check","exit":0,"ok":true,"verdict":"green","wall_ms":20}`（stub 臂；生产 argv 见 AC1/AC3）。测试 `AC4 (gap-worker-premerge-dead-set-check)` 断言 anti-drift < dead-set-check < suite-start 的下标。
- AC5（真实读数）：`bash <worktree>/scripts/test.sh --for-task gap-worker-premerge-dead-set-check --allow-thin` → exit 0（`tests 195 / pass 194 / fail 0 / cancelled 0 / skipped 1`，PIPE_EXIT=0）；`worker-driver.ts --verify-run` → `exitCode:0, classification:"green", mustFix:[]`（wallMs 123165）。
- 测试读数：`node --test plugin/test/worker-driver.test.mjs` → `tests 166 / pass 165 / fail 0`；`node --test plugin/test/worker-driver-fan-in-s06.test.mjs` → `tests 19 / pass 19 / fail 0`。
- DoD REAL LANDING（真 worktree，非单元夹具）：在该 worktree 放入事故形态 `plugin/test/zz-incident-shape.test.mjs`（以裸文件名 pin `proposal-convergence.ts`），worker pre-merge 步骤的同一 argv 实跑 exit 1 并点名 `proposal-convergence.ts`（`real 0m0.962s`）；删除该文件后同一 argv exit 0（`real 0m0.955s`，`PASS … none in dead set`）。探针文件已删除，`git status` 干净。
- DoD 归属不变（能取假）：`git diff --stat develop...HEAD` = 4 files（`plugin/scripts/worker-driver.ts`、`plugin/scripts/worker-fan-in.ts`、`plugin/test/worker-driver.test.mjs`、`plugin/test/worker-driver-fan-in-s06.test.mjs`），`git diff develop...HEAD -- plugin/scripts/runner-static-gate.ts | wc -l` = 0——该 checker 的 tier/scoped 声明与全量 `--check` 调用逐字未动（HEAD 上它已是 change 档 + whole-store `--check`，由同期 `25d6cb036` 落地，本任务只接线 prompt/fan-in 步）。
- DoD 三态可区分：prompt 同句给出 `exit 1 ⇒ … fix it here; exit 3 ⇒ not-evaluated (⛔ a pass)`；fan-in `step()` 的 end 记录带 `verdict` ∈ {`green`,`red`,`not-evaluated`,`not-applicable`}，`exit` 原样保留（0/1/3），⛔ 无两态共用一个取值。
- 该轴仍暗,理由:本任务只把既有 checker 接进 worker prompt 与机械 fan-in 的步骤面，不新增/移动依赖边、不改分层结构，取不到有意义的 L_D/L_G 数值读数（4 个文件的步骤接线，`runner-static-gate.ts` 零改动）。

## Touches

- tasks/gap-worker-premerge-dead-set-check.md
- plugin/scripts/worker-driver.ts
- plugin/scripts/worker-fan-in.ts
- plugin/test/worker-driver.test.mjs
- plugin/test/worker-driver-fan-in-s06.test.mjs

## Blocker

**2026-12-14T06:13:06.617Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: suite never started (0/718 files) — static-check red — failed checkers: kernel-sibling-resolution-check(exit=1) (0 tests executed) — static gate failed closed on kernel-sibling-resolution-check(exit=1) — a deterministic static-check failure, so lowering the suite concurrency cannot change it; fix the named checker(s), true-cause suite log: /data/home/yale/work/quay/.quay/fan-in-suite-gap-worker-premerge-dead-set-check~wk-prod-anchor~1797228532836-66f00c.log
- run_id：wk-prod-anchor
- session_id：c75596e6-7d9f-4594-aa84-7fd413f3ab2c
