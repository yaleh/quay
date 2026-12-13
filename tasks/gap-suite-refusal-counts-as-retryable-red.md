---
id: gap-suite-refusal-counts-as-retryable-red
title: suite 被资源闸拒绝（SUITE-NOT-RUN）不得计入重试预算，也不得翻 needs-human
status: ready
labels:
  - gap
  - retry-classification
parent: null
children: []
extra:
  schema: execution
---
## Proposal

一次「**机器太忙、suite 根本没跑**」的拒绝，被记成一次「**任务自己有缺陷**」的失败，并计入重试预算；
连续三次就把任务机械翻成 `needs-human`。这是把基建事件错记成品质量事件，也是 needs-human 停放桶的一个源头。

### 一、立案轮读数（2026-12-06 → 12-13，主检出）

1. **生产记录逐字**（`.quay/fan-in-step-trace.jsonl`）：

   ```json
   {"event":"step-end","step":"suite-end","task":"gap-ci-runner-container-memory-cpu-swap-limits",
    "exit":1,"ok":false,"refused":true,
    "reason":"suite not run (refused): [full-suite-runner] SUITE-NOT-RUN branch=resource-gate-wait
              reason=\"resource gate says WAIT — CPU 饥饿（some avg10 >= 60）…\" — no test was executed by this round"}
   ```

2. **它被记成 red**：拒绝路径在 `plugin/scripts/worker-fan-in.ts:4838` 返回
   `failSuite("suite NOT run (refused) — …", sr.exitCode)`，而 `failSuite`（`:4057-4060`）**硬编码**
   `outcome: "red"`。

3. **下游按"真红"记账**：`judgeRetryExemption`（`plugin/scripts/worker-driver.ts:4525`）只豁免
   `unrelated-flaky` 一族；拒绝落到 `own-defect-counted` ⇒ `advanceRetryCap`（`driver-filters.ts:659`）
   计数 ⇒ 3 次后 `ready → needs-human`。

4. **频率与代价**：全量痕迹 5 次拒绝；窗口内 2 次（`2026-12-11T06:04:07Z`、`06:15:17Z`，主机 CPU 饥饿时）。
   受影响的 `gap-ci-runner-container-memory-cpu-swap-limits` 重试等待 **306 分钟**。

5. **已有正确的一半**：`classifyRecoveryRound`（`worker-fan-in.ts:975-1000`）在**恢复梯**里已经把
   `SUITE-NOT-RUN` 判成独立的 `not-run`（⛔ 不是红、不是绿、不是"读不懂"）。缺的是**主路径**与**重试记账**
   这两处没有沿用同一个取值。

## Contract

### 要实现的形状

1. `MechanicalFanInResult` 增加一个**结构化**拒绝字段（与 `suiteOutcome` 并列），
   在 `:4838` 的拒绝分支填上分支名与原始行：

   ```ts
   refused?: { branch: string; line: string } | null;
   ```

   ⛔ 不新增第二个 marker 解析器：分支名由既有的 `extractSuiteNotRunMarker` 给出。

2. `judgeRetryExemption`（`worker-driver.ts`）增加一臂 `infra-refused-exempt`：
   当 outcome 的 `mechanical_fan_in.refused` 非空 ⇒ 该 verdict **不计数、不翻 needs-human**，
   并在 round 记录的 `retry_exemptions` 里留下具名记录（与 `unrelated-flaky-exempt` 同形状）。

3. 判词：`exitedNotLandedStopNote` / `## Blocker` 投影沿用既有通道，⛔ 不改措辞格式。

### 三条硬约束

1. **不扩大到真红**：没有 `SUITE-NOT-RUN` 标记的 suite 红仍走 `own-defect-counted`（正对照）。
2. **不吞掉"读不懂"**：拒绝行存在但分支名解析不出 ⇒ 仍按 `own-defect-counted`（fail-closed，
   硬规则 3b：读不懂不得与"已豁免"同形）。
3. **不改退出码**：拒绝分支的进程退出码逐字不动（⛔ 只改记账，不改进程语义）。

### 可测契约（六键）

measure refusal_exempt_not_counted = 连续 3 次 resource-gate-wait 拒绝后 needs-human 的翻转次数（1 → 0）
band refusal_exempt_not_counted = 0
invariant real_red_still_counts = 不含 SUITE-NOT-RUN 的真 suite 红仍按 own-defect-counted 计数 +1（⛔ 豁免不得扩大到真红）
invoke `node --test --test-reporter=tap plugin/test/worker-driver-retry-classification.test.mjs`
control 删除 infra-refused-exempt 臂 ⇒ AC1 与 AC3 变红
resume n/a: 纯判定改动，不占用长跑资源，无恢复语义

## AC

- [x] AC1 拒绝不计数：夹具的 suite 日志只含
      `SUITE-NOT-RUN branch=resource-gate-wait …` ⇒ fan-in 结果 `refused` 非空，
      `judgeRetryExemption` 返回 `infra-refused-exempt`，且 `advanceRetryCap` 的连续计数**不增加**
      （断言与注入前的计数逐字相等）。
- [x] AC2 正对照（真红仍计数）：一条不含 `SUITE-NOT-RUN` 的 suite 红 ⇒ `own-defect-counted`，
      连续计数 +1。
- [x] AC3 集成（不翻 needs-human）：同一任务连续 3 次拒绝 ⇒ round 记录的 `needs_human` 为空，
      任务 status 仍为 `ready`；`retry_exemptions` 里出现 3 条 `infra-refused-exempt`。
- [x] AC4 取假：删除 `infra-refused-exempt` 臂 ⇒ AC1 与 AC3 变红；恢复后
      `node --test --test-reporter=tap plugin/test/worker-driver-retry-classification.test.mjs` 打印 `# fail 0`。
      两个读数都贴进 §Verification。
- [x] AC5 既有判据不回归：同文件既有 `insufficient-data-fallback` / `stop-terminal` /
      `own-defect-counted` 用例逐条通过。

## DoD

- [x] AC1–AC5 全部通过，命令与原始输出逐字贴进本任务 §Verification。
- [x] `node --test --test-reporter=tap plugin/test/worker-driver-retry-classification.test.mjs 2>&1 | grep -E "^# (tests|pass|fail)"` 打印 `# fail 0`。
- [x] `bash scripts/test.sh --for-task gap-suite-refusal-counts-as-retryable-red --allow-thin` 绿
      （首次 exit 3 = `PREBUILT_DIST_MISSING` 时，先在本 worktree 跑三条 build 命令再重跑）。
- [x] `npx tsc --noEmit -p tsconfig.json` 绿；`node --experimental-strip-types plugin/scripts/anti-drift-touches-check.ts --task gap-suite-refusal-counts-as-retryable-red --worktree <worktree> --merge-target develop` 打印 `ANTI-DRIFT OK`。
- [ ] 生产读数（可复跑）：下一次 `SUITE-NOT-RUN` 拒绝后，`worker-outcome.jsonl` 的该条记录带 `mechanical_fan_in.refused` 且 round 记录出现 `infra-refused-exempt`；检查命令 `node -e "const fs=require('fs');const r=fs.readFileSync('.quay/worker-outcome.jsonl','utf8').trim().split('\n').map(l=>JSON.parse(l)).filter(o=>o.mechanical_fan_in&&o.mechanical_fan_in.refused);console.log(JSON.stringify({refused:r.length}))"`。（待外部）

## Verification

### AC1–AC3 / AC5 — 目标测试文件（45/45，含本改动新增的 4 条）

命令：

```bash
node --test --test-reporter=tap plugin/test/worker-driver-retry-classification.test.mjs 2>&1 | grep -E "^# (tests|pass|fail)"
```

读数（逐字）：

```
# tests 45
# pass 45
# fail 0
```

退出码 exit=0。既有 `insufficient-data-fallback` / `stop-terminal` / `own-defect-counted` 用例逐条通过（AC5）。

### AC4 — 取假：删除 `infra-refused-exempt` 臂 ⇒ AC1 与 AC3 变红

变异：在 `plugin/scripts/worker-driver.ts` 的 `judgeRetryExemption` 中删除由
`// gap-suite-refusal-counts-as-retryable-red — 「suite 被拒绝…」` 起到
`const suiteLogBasename = …` 前的整段 `refusedRaw` 判定（即该臂），运行：

```bash
node --no-warnings --experimental-strip-types --test --test-reporter=tap \
  --test-name-pattern '拒绝轮|连续 3 次拒绝' plugin/test/worker-driver-retry-classification.test.mjs
```

原始 TAP 摘录：

```
not ok 1 - AC1 — 拒绝轮：fan-in 落结构化 refused、judge 返回 infra-refused-exempt、重试计数逐字不变
    + actual - expected
  name: 'AssertionError'
  expected: 'infra-refused-exempt'
  actual: 'insufficient-data-fallback'
not ok 2 - AC3（集成）— 连续 3 次拒绝：round 记录 needs_human 为空、status 仍 ready、3 条 infra-refused-exempt
  name: 'AssertionError'
  expected: false
  actual: true
# tests 2
# pass 0
# fail 2
```

恢复（文件 sha256 与变异前逐字相同，`8cbc8f92…94b2`）后重跑全文件：

```
# tests 45
# pass 45
# fail 0
```

### DoD — typecheck / scoped gate / anti-drift

```
$ npx tsc --noEmit -p tsconfig.json
（无输出） exit=0

$ bash scripts/test.sh --for-task gap-suite-refusal-counts-as-retryable-red --allow-thin
（首次 exit 3 = PREBUILT_DIST_MISSING；按 DoD 先在本 worktree 跑三条 build 命令，再重跑）
ℹ tests 210
ℹ suites 0
ℹ pass 209
ℹ fail 0
ℹ cancelled 0
ℹ skipped 1
exit=0

$ node --no-warnings --experimental-strip-types /data/home/yale/work/quay/plugin/scripts/anti-drift-touches-check.ts \
    --task gap-suite-refusal-counts-as-retryable-red \
    --worktree /home/yale/work/quay-worktrees/gap-suite-refusal-counts-as-retryable-red \
    --merge-target develop
ANTI-DRIFT OK: task gap-suite-refusal-counts-as-retryable-red — 3 actual file(s), all within declared Touches (4 glob(s))
exit=0
```

### 生产读数（待外部）

见 DoD 最后一条：下一次真实 `SUITE-NOT-RUN` 拒绝后读 `.quay/worker-outcome.jsonl` 与 worker round 记录。

## Touches

- plugin/scripts/worker-fan-in.ts
- plugin/scripts/worker-driver.ts
- plugin/test/worker-driver-retry-classification.test.mjs
- tasks/gap-suite-refusal-counts-as-retryable-red.md

## Dark Axis

该轴仍暗，理由：本改动只在既有 fan-in 结果里增加一个结构化字段，并在既有重试豁免判定里增加一条与
`unrelated-flaky-exempt` 并列的臂；不新增模块间 import 边、不新增包依赖、不改进程退出码与并发/资源行为，
L_D/L_G 的依赖图与环结构不变，故无可采的数值读数。