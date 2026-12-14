---
id: gap-suite-incomplete-zero-terminal-not-recovery
title: suite-incomplete 的零终态（terminal=0）必须独立成态，且确定性成因不得进入恢复梯
status: ready
labels:
  - gap
  - suite-recovery
parent: null
children: []
extra:
  schema: execution
---
## Proposal

`suite-incomplete` 的判词把两种完全不同的病压成同一句，于是**没跑起来的 suite** 也被送进按并发猜测的
恢复梯，白跑 1–4 档。

### 一、立案轮读数（2026-12-06 → 12-13，主检出）

1. **生产记录里已有直接量**（`.quay/fan-in-step-trace.jsonl`，逐字）：

   ```json
   {"event":"step-end","step":"suite-incomplete","task":"gap-build-boundary-in-resident-docs",
    "reason":"incomplete suite (1081/1081 files)",
    "planned":1081,"terminal":0,"missing":1081,"oomKill":0}
   ```

   `reason` 的格式是 `${missing}/${planned}` ⇒ **`1081/1081` 表示一个文件都没有终态标记**
   （suite 根本没跑起来），与「跑了 90%、被 OOM 杀掉 10%」长成同一句话。

2. **它随后白跑一档恢复梯**（同一任务，逐字）：

   ```
   09:48:52  suite-end        static-check red — failed checkers: it0-split-or-commit-check(exit=1) (0 tests executed)
   09:48:52  suite-incomplete incomplete suite (1128/1128 files) — static-check red …
   09:50:53  suite-recovery   incomplete — static-check red …          ← 白跑一档（≈2 分钟）
   09:50:53  suite-recovery-blocked  static gate failed closed on it0-… — a deterministic static-check failure,
                                      so lowering the suite concurrency cannot change it
   ```

   判词自己承认「降并发不可能改变」，但**它先跑了一档**。

3. **ccu 侧同形**：`584/584` 出现在 8 个任务的 `suite-incomplete` 上（该批还叠加了已修复的
   `recovery-unsupported`）。

4. **代码落点**：`classifyRecoveryRound`（`plugin/scripts/worker-fan-in.ts:975-1000`）对任何
   incomplete marker 一律返回 `kind:"incomplete"`；恢复梯 `SUITE_RECOVERY_CONCURRENCY_LADDER`
   = `[64,48,32,16]`。

⇒ 缺的是**一个独立取值**：`terminal === 0` ≠ 「跑了一部分」。这正是硬规则 3b 的形态——两种成因共用
一个输出词。

## Contract

### 要实现的形状

1. `RecoveryRoundReading` 增加一个与 `incomplete` 并列的取值：

   ```ts
   | { kind: "never-started"; run: SuiteRunResult; marker: SuiteIncompleteReading; concurrency: number }
   ```

2. `classifyRecoveryRound`：在判出 marker 之后、返回 `incomplete` 之前，先判
   `marker.terminal === 0` ⇒ 返回 `never-started`。

3. 主路径（`suite-incomplete` 事件之后、进入恢复梯之前）：`never-started` 或 `staticGate.red`
   ⇒ **不进入恢复梯**，直接按确定性成因返回（reason 沿用现有 `staticGateReason` / 新增
   `suite never started (0/N files)` token），并在 step trace 写一条
   `suite-never-started`（结构化字段 `planned` / `terminal` / `missing` 原样带上）。

### 三条硬约束

1. **不吞真恢复**：`terminal > 0` 且 `missing > 0` 时仍返回 `incomplete` 并照常跑梯（正对照）。
2. **静态门优先**：`staticGate.red` 时即使 marker 是 `incomplete` 也不进梯（P4 并入本任务）。
3. **不新增读数**：`planned` / `terminal` / `missing` 都已由 runner 写进 marker，⛔ 不补写第二份。
   ⛔ 不改 `SUITE_LOG_INCOMPLETE_PREFIX` 的格式（下游解析面不变）。

### 可测契约（六键）

measure zero_terminal_kind = classifyRecoveryRound 对 terminal=0 日志返回 kind:"never-started" 的用例数（0 → 1）
band zero_terminal_kind = 1
invariant partial_run_still_recovers = terminal>0 且 missing>0 时仍返回 incomplete 并进恢复梯（⛔ 新态不得吞掉部分完成的真恢复）
invoke `node --test --test-reporter=tap plugin/test/full-suite-runner-oom-policy.test.mjs`
control 删除 terminal === 0 分支 ⇒ AC1 变红
resume n/a: 纯判定改动，不占用长跑资源，无恢复语义

## AC

- [x] AC1 零终态独立成态：夹具日志含
      `SUITE-INCOMPLETE reason=incomplete planned=1081 terminal=0 missing=1081`
      ⇒ `classifyRecoveryRound(...).kind === "never-started"`；主路径对同一日志不再发出 `suite-recovery` 步骤，
      改为 `suite-never-started`（断言 trace 里 `suite-recovery` 出现次数为 0）。
- [x] AC2 负控制（新态不得吞掉真恢复）：`planned=100 terminal=90 missing=10` ⇒
      `kind === "incomplete"` **且** trace 里出现 `suite-recovery`（至少一档）。
- [x] AC3 静态门不进梯：夹具日志同时含静态门失败行与 `terminal=0` ⇒ trace 里 `suite-recovery`
      出现次数为 0，且判词点名失败的 checker（`failedCheckers` 非空）。
- [x] AC4 取假：删除 `terminal === 0` 分支 ⇒ AC1 变红；恢复后
      `node --test --test-reporter=tap plugin/test/full-suite-runner-oom-policy.test.mjs` 打印 `# fail 0`。
      两个读数都贴进 §Verification。
- [x] AC5 既有判据不回归：同文件既有 `classifyRecoveryRound` / `computePlannedCompleteness` /
      `terminalFileSet` 用例逐条通过。

## DoD

- [x] AC1–AC5 全部通过，命令与原始输出逐字贴进本任务 §Verification。
- [x] `node --test --test-reporter=tap plugin/test/full-suite-runner-oom-policy.test.mjs 2>&1 | grep -E "^# (tests|pass|fail)"` 打印 `# fail 0`。
- [x] `bash scripts/test.sh --for-task gap-suite-incomplete-zero-terminal-not-recovery --allow-thin` 绿
      （首次 exit 3 = `PREBUILT_DIST_MISSING` 时，先在本 worktree 跑三条 build 命令再重跑）。
- [x] `npx tsc --noEmit -p tsconfig.json` 绿；`node --experimental-strip-types plugin/scripts/anti-drift-touches-check.ts --task gap-suite-incomplete-zero-terminal-not-recovery --worktree <worktree> --merge-target develop` 打印 `ANTI-DRIFT OK`。
- [ ] 生产读数：落地后下一次出现 `terminal=0` 时，trace 里同时有 `suite-never-started` 且无 `suite-recovery`；检查命令 `node -e "const fs=require('fs');const r=fs.readFileSync('.quay/fan-in-step-trace.jsonl','utf8').trim().split('\n').map(l=>JSON.parse(l)).filter(o=>o.step==='suite-incomplete'&&o.terminal===0);console.log(JSON.stringify({zeroTerminal:r.length}))"`（待外部）

## Verification

### 全量文件（AC5 + DoD2）——恢复后

```
$ node --test --test-reporter=tap plugin/test/full-suite-runner-oom-policy.test.mjs
# tests 35
# pass 35
# fail 0
# cancelled 0
# skipped 0
```

### 新三臂（AC1 / AC2 / AC3）

```
$ node --test --test-reporter=tap --test-name-pattern=gap-suite-incomplete-zero-terminal-not-recovery plugin/test/full-suite-runner-oom-policy.test.mjs
ok 1 - gap-suite-incomplete-zero-terminal-not-recovery AC1 — a `terminal === 0` marker is its OWN reading (`never-started`) and the main path never enters the recovery ladder (⛔ zero `suite-recovery`, one `suite-never-started`; the PRE-FIX classifier is re-run on the SAME log as the falsification arm)
ok 2 - gap-suite-incomplete-zero-terminal-not-recovery AC2 — negative control: a PARTIAL run (terminal>0, missing>0) is STILL `incomplete` and STILL walks the recovery ladder (⛔ the new state must not swallow real recovery)
ok 3 - gap-suite-incomplete-zero-terminal-not-recovery AC3 — a static-gate failure NEVER enters the ladder (even with terminal=0), and the verdict NAMES the failed checker (failedCheckers non-empty)
# tests 3
# pass 3
# fail 0
```

### AC4 取假臂 ①：删除 `classifyRecoveryRound` 里的 `terminal === 0` 分支

```
not ok 1 - gap-suite-incomplete-zero-terminal-not-recovery AC1 — a `terminal === 0` marker is its OWN reading (`never-started`) and the main path never enters the recovery ladder (⛔ zero `suite-recovery`, one `suite-never-started`; the PRE-FIX classifier is re-run on the SAME log as the falsification arm)
ok 2 - gap-suite-incomplete-zero-terminal-not-recovery AC2 — negative control: a PARTIAL run (terminal>0, missing>0) is STILL `incomplete` and STILL walks the recovery ladder (⛔ the new state must not swallow real recovery)
ok 3 - gap-suite-incomplete-zero-terminal-not-recovery AC3 — a static-gate failure NEVER enters the ladder (even with terminal=0), and the verdict NAMES the failed checker (failedCheckers non-empty)
# tests 3
# pass 2
# fail 1
```

### AC4 取假臂 ②（消费方半边）：删除主路径的 `zeroTerminal ||` 守卫（`if (zeroTerminal || staticGate.red)` → `if (staticGate.red)`）

```
not ok 1 - gap-suite-incomplete-zero-terminal-not-recovery AC1 — a `terminal === 0` marker is its OWN reading (`never-started`) and the main path never enters the recovery ladder (⛔ zero `suite-recovery`, one `suite-never-started`; the PRE-FIX classifier is re-run on the SAME log as the falsification arm)
ok 2 - gap-suite-incomplete-zero-terminal-not-recovery AC2 — negative control: a PARTIAL run (terminal>0, missing>0) is STILL `incomplete` and STILL walks the recovery ladder (⛔ the new state must not swallow real recovery)
ok 3 - gap-suite-incomplete-zero-terminal-not-recovery AC3 — a static-gate failure NEVER enters the ladder (even with terminal=0), and the verdict NAMES the failed checker (failedCheckers non-empty)
# tests 3
# pass 2
# fail 1
```

两个取假臂删除后都恢复原状；恢复后的读数见上面「全量文件」`# fail 0`。

### measure 读数

measure zero_terminal_kind = 1（0 → 1）：AC1 的 unit 臂（`classifyRecoveryRound(...).kind === "never-started"`）
+ AC1 的消费方臂（`suite-recovery` 计数 0 / `suite-never-started` 计数 1 / `recoveryRoundsSeen(argvFile)` 为空）。

### tsc

```
$ npx tsc --noEmit -p tsconfig.json
tsc exit=0
```

### scoped gate

```
$ bash scripts/test.sh --for-task gap-suite-incomplete-zero-terminal-not-recovery --allow-thin
…（首次 exit 3 = PREBUILT_DIST_MISSING：按 DoD 先在本 worktree 跑三条 build 命令 ——
   node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs
   && bash plugin/scripts/sync-vendor.sh --sync-dist —— 再重跑）
ℹ tests 45
ℹ suites 0
ℹ pass 45
ℹ fail 0
GATE EXIT=0
```

### anti-drift

```
$ node --no-warnings --experimental-strip-types plugin/scripts/anti-drift-touches-check.ts --task gap-suite-incomplete-zero-terminal-not-recovery --worktree /home/yale/work/quay-worktrees/gap-suite-incomplete-zero-terminal-not-recovery --merge-target develop
ANTI-DRIFT OK: task gap-suite-incomplete-zero-terminal-not-recovery — 2 actual file(s), all within declared Touches (3 glob(s))
```

### P4 落点（确定性静态门不进梯）——相邻测试文件同步到新契约

`gap-fan-in-static-check-failure-names-not-propagated` 的两条用例原先断言「静态门红的恢复梯档位点名 checker」；
本条 P4 使该路径**结构上不再存在**（静态门红不进梯）。两条用例已按新契约改写：
静态门红 + `terminal=0` ⇒ 零档，名字由主路径的 `suite-never-started` 一步承载；
真·部分完成（`terminal>0, missing>0`，非静态门）⇒ 梯子照跑（活性负控制）。

```
$ node --test --test-reporter=tap plugin/test/worker-fan-in-baseline-red.test.mjs
# tests 33
# pass 33
# fail 0
```

### 生产读数（外部）

落地后的生产轮次里出现 `terminal=0` 时，trace 应同时有 `suite-never-started` 且无 `suite-recovery`。
该读数只能由**落地之后**的生产轮次给出，故 DoD 末项保留未勾并标注（待外部）。

## Touches

- plugin/scripts/worker-fan-in.ts
- plugin/test/full-suite-runner-oom-policy.test.mjs
- plugin/test/worker-fan-in-baseline-red.test.mjs
- tasks/gap-suite-incomplete-zero-terminal-not-recovery.md

## Dark Axis

该轴仍暗，理由：本改动只在既有判定函数里增加一个与 `incomplete` 并列的取值，并让主路径按该取值跳过恢复梯；
不新增模块间 import 边、不新增包依赖、不改生产默认与并发/资源行为，L_D/L_G 的依赖图与环结构不变，
故无可采的数值读数。

## Blocker

**2026-12-13T21:36:54.081Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: the ladder's terminal event is written (the instrument-decay contract pairs it with suite-incomplete) [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/worker-fan-in-baseline-red.test.mjs,plugin/test/worker-fan-in-baseline-red.test.mjs,plugin/test/full-suite-runner-provider-home-isolation.test.mjs,plugin/test/agy-stage1-adapter.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：ab33a140-e2b6-48ef-8eae-965303d8cd1b
- 2026-12-14 续轮：上述 worker-fan-in-baseline-red 两条红是**本条 P4 的合法后果**（静态门红不再进梯），
  已把该相邻测试文件同步到新契约并纳入 Touches；provider-home-isolation / agy-stage1-adapter 两条
  在隔离运行下分别 `# pass 5 / # fail 0`、`# pass 46 / # fail 0`，属套件并发下的环境读数。
