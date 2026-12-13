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

该 checker 在 `plugin/scripts/runner-static-gate.ts:688` 标 `# @static-tier full`（whole-store ⇒ scoped 模式推迟到全量 suite），所以 `preMergeNote()`（`plugin/scripts/worker-driver.ts:2724`）里的 pre-merge scoped gate 结构上不会跑它。`--check` 实测约 1.3s（`.quay/checker-cost.jsonl` 最近一条 `registry-bare-filename-scan ms=1336`），完全适合放在 worker 回合内。

**成本**：约 1 小时。

### 改法

1. `preMergeNote()`（创建/续做 prompt 共用）新增一条 worker 退出前必跑步骤，argv 用 `kernelSiblingArgv("registry-bare-filename-scan.ts")` 解析（与 `antiDriftPreExitNote()` 同一手法）：`<argv> --check --root <worktree>`。exit 1 ⇒ 贴出点名的死集脚本，要求在本会话内修掉（不得把死脚本按 basename pin 活）；exit 3 ⇒ 如实说 cannot evaluate，不得当通过。
2. `worker-fan-in.ts` 在 `suite-start` 之前、`anti-drift` 之后加同名 step 作为不依赖 prompt 的兜底：同一 argv，exit 1 时秒级 fail，而不是跑完 suite 才红。
3. 不改 `# @static-tier full` 归属；全量 suite 仍跑同一个 checker。

### 负控制

- 干净 worktree ⇒ `--check` exit 0，步骤绿。
- 含 `proposal-convergence.ts` 裸文件名 pin 的 worktree ⇒ exit 1 且 stderr 点名该脚本。
- checker 解析不出 / `.quay/config.yml` 或 dead-set 载体缺失 ⇒ exit 3，prompt 与 step 都报 not-evaluated，不得与 pass 同形。

### 验证读数

- 在事故形态夹具（`a219ccf90` 的测试文件）上运行同一 argv：墙钟 < 5000ms 且 exit 1（贴 `time` 与 stderr 首行）。
- 干净 worktree 同 argv exit 0（负控制）。
- `node --test plugin/test/worker-driver.test.mjs plugin/test/worker-driver-fan-in-s06.test.mjs` 贴 tests/pass/fail。

## AC

- [ ] AC1 `preMergeNote()` 对创建与续做两个 prompt 都输出该 argv（各贴 1 行）。
- [ ] AC2 负控制：干净 worktree exit 0；死集 pin 夹具 exit 1 且点名；exit 3 不得当 pass。
- [ ] AC3 验证读数：坏夹具上该步骤墙钟 < 5000ms 且 exit 1（贴读数）。
- [ ] AC4 fan-in 的 step trace 中该 step 位于 `suite-start` 之前（贴顺序）。
- [ ] AC5 `scripts/test.sh --for-task gap-worker-premerge-dead-set-check` exit 0。

## DoD

REAL LANDING：把事故测试形态放进一个真实 worktree，worker 的 pre-merge 步骤实际 exit 1 并点名 `proposal-convergence.ts`；清掉 pin 后同一步骤 exit 0。

- [ ] AC1–AC5 通过并贴读数。
- [ ] 全量 suite 的 full-tier 归属不变。
- [ ] 退出码三态（0/1/3）在 prompt 与 step 中都可区分。

## Touches

- tasks/gap-worker-premerge-dead-set-check.md
- plugin/scripts/worker-driver.ts
- plugin/scripts/worker-fan-in.ts
- plugin/test/worker-driver.test.mjs
- plugin/test/worker-driver-fan-in-s06.test.mjs
