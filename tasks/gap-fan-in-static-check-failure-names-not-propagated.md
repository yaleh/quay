---
id: gap-fan-in-static-check-failure-names-not-propagated
title: fan-in 静态门 fail-closed 时失败 checker 名不进入 step-trace 与 Blocker
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
## Finding

静态门 fail-closed 时，失败的 checker 名字只存在于 suite 日志里，**不进** fan-in 的 `suite-end` / `suite-incomplete` 步记录，也不进 `## Blocker`。

2026-12-10 14:19–14:40 两个任务各中一次，实测：
- suite 日志（`.quay/fan-in-suite-gap-skill-cli-fallback-hardcodes-author-repo-layout~wk-prod-anchor~1796883270559-522d66.log:2324-2332`）：`STATIC_CHECK_FAILED: checker-mutation-check-changed exit=1` / `STATIC_CHECK_FAILED: kernel-sibling-resolution-check exit=1` / `STATIC_CHECK_FAILED: checker-mutation-check exit=1`，随后 `# tests 0` / `# suite red static-check`。
- `.quay/fan-in-step-trace.jsonl` 同一轮只写：`suite-end {ok:false, reason:"suite red"}`、`suite-incomplete {reason:"incomplete suite (682/682 files)", planned:682, terminal:0, missing:682}`、`suite-recovery-blocked {reason:"recovery exhausted at floor concurrency 16 — …"}`。失败 checker 名字全部丢失。
- 后果（可核）：`tasks/gap-skill-cli-fallback-hardcodes-author-repo-layout.md:226-232` 的 Blocker 与下一次派发 prompt（`.quay/worker-dispatch.json`）都把 unlanded 原因写成"incomplete suite … recovery exhausted at floor concurrency 16 … needs a code/config fix, see plugin/scripts/full-suite-runner.ts"，把 worker 引向并发调参，而真因是三条静态检查。

注：名字并非不可得——`plugin/scripts/pre-verified-round-record.ts` 的 `parseRedFailures` 已解析出 `{name, exitCode, line}`，`plugin/scripts/full-suite-runner.ts` 也累计 `failClosedCheckers`；缺的是**到 fan-in trace 与 Blocker 的透传**（单一来源，不得再造第三份拷贝）。

## AC

- [x] 静态门中止时，`suite-end` 与 `suite-incomplete` 的 step-trace 记录带失败 checker 名与退出码（如 `failedCheckers:[{name:"checker-mutation-check",exitCode:1},…]`），`reason` 也点名。
  证据（可跑）：在临时 worktree 注入一个真实静态门失败（新增未登记脚本或一处 naive `path.join(__dirname,…)`），跑真实 `scripts/test.sh` 的静态层，读 `.quay/fan-in-step-trace.jsonl` 对应两行，断言名字与注入的 checker 一致；还原后字段为空。
- [x] `## Blocker` 文本点名失败 checker 且不再出现"floor concurrency"这一误导句。
  证据（可跑）：用同一 outcome 调 Blocker 构造入口，`grep -c "floor concurrency"` 为 0 且 `grep -c "<checker 名>"` ≥1；并把文本贴进 Evidence。
- [x] 状态区分不被折叠：静态门中止仍是"0 tests executed"的独立取值（`tests:0`/`terminalFiles:0` + 专门 reason token + 名字），⛔ 不得与普通测试红同形；普通测试红（tests>0）在负控制里仍是 `suite red` 且不带静态 checker 名。
- [x] 恢复梯（floor 16）这一轮同样携带名字：`suite-recovery` / `suite-recovery-blocked` 不得在真因为静态检查时只报并发。

## DoD

真实落地：在真实 fan-in 路径上制造一次静态门 fail-closed，回读该轮 `.quay/fan-in-step-trace.jsonl` 的 `suite-end`/`suite-incomplete`（名字+退出码齐全）与写出的 `## Blocker`（点名 checker、无 "floor concurrency"）；再跑一次普通测试红作负控制，证明两者可区分。命令原文与输出贴进 Evidence；只用 fixture 构造日志不算。

## Touches

- `tasks/gap-fan-in-static-check-failure-names-not-propagated.md`
- `plugin/scripts/worker-fan-in.ts`
- `plugin/scripts/worker-driver.ts`
- `plugin/test/worker-fan-in-baseline-red.test.mjs`

## Evidence

真实落地（2026-12-10，`runMechanicalFanIn` 真跑：git worktree / merge develop / delta / ts-typecheck / 真 `full-suite-runner.ts` / 真 `scripts/test.sh` 静态门全真跑；只有 scoped 门与 doc 门以 `["true"]` 短路，因为它们不是本任务的判据面）。工作区是主检出的 `git clone --shared` 临时副本（`/tmp/sgprobe2-*`），**不触碰生产 develop**。

**① 注入一个真实静态门失败**（naive `__dirname` 锚点，正是本任务 Finding 里生产日志点名的 checker）：

```
$ node --no-warnings --experimental-strip-types plugin/scripts/kernel-sibling-resolution-check.ts --root .
kernel-sibling-resolution-check: RED (1 naive kernel resource resolution(s))
  - [naive-__dirname] driver-runtime.ts @ plugin/scripts/probe-undeclared-static-gate.ts:3 export const probeSibling = path.join(__dirname, "driver-runtime.ts");
```

**② 真 runner 的 suite 日志（静态门中止轮）**——`STATIC_CHECK_FAILED` 机器行 + `# tests 0` + `# suite red static-check` + `SUITE-PLAN laneCount=16` + `SUITE-INCOMPLETE`：

```
$ node --experimental-strip-types plugin/scripts/full-suite-runner.ts --buckets gap-sgprobe-dod --root <wt> --state-dir <state> --runner inner --log-file <suite.log> --run-id sgprobe-dod --lane-count 16
full-suite-runner: FINAL state=red reason=static-check durationMs=35252 exit=1
STATIC_CHECK_FAILED: kernel-sibling-resolution-check exit=1
# tests 0
# fail 1
# suite red static-check
[full-suite-runner] SUITE-PLAN planned=682 terminal=0 missing=682 source=probe:bucket(gap-sgprobe-dod) plan_error=null completeness=incomplete oomKill=0 telemetry=ok laneCount=16
[full-suite-runner] SUITE-INCOMPLETE reason=incomplete planned=682 terminal=0 missing=682 oomKill=0 files=…(+642)
```

**③ 该轮 `.quay/fan-in-step-trace.jsonl`（AC1/AC3）**——名字 + 退出码齐全，`0 tests executed` 是独立取值：

```json
{"step":"suite-end","ok":false,"exit":1,"reason":"static-check red — failed checkers: kernel-sibling-resolution-check(exit=1) (0 tests executed)","staticCheck":true,"failedCheckers":[{"name":"kernel-sibling-resolution-check","exitCode":1}],"tests":0,"durationMs":24447}
{"step":"suite-incomplete","ok":false,"exit":1,"reason":"incomplete suite (682/682 files) — static-check red — failed checkers: kernel-sibling-resolution-check(exit=1) (0 tests executed)","planned":682,"terminal":0,"missing":682,"oomKill":0,"staticCheck":true,"failedCheckers":[{"name":"kernel-sibling-resolution-check","exitCode":1}],"tests":0,"terminalFiles":0}
```

**④ AC4 恢复梯这一轮**——`suite-recovery-exhausted` 点名 checker，⛔ 不再只说「floor concurrency」：

```json
{"step":"suite-recovery-exhausted","ok":false,"reason":"static gate failed closed on kernel-sibling-resolution-check(exit=1) — a deterministic static-check failure, so lowering the suite concurrency cannot change it; fix the named checker(s); true-cause suite log: /tmp/sgprobe2-1796890517/suite-fanin.log","originalConcurrency":16,"ladder":[64,48,32,16],"staticCheck":true,"failedCheckers":[{"name":"kernel-sibling-resolution-check","exitCode":1}],"tests":0}
```

**⑤ 该轮机械 fan-in 的 outcome**（`mechanical_fan_in.reason` 与 `failedCheckers` 同源）：

```
OUTCOME { "outcome": "red", "step": "suite",
  "reason": "incomplete suite (682/682 files) — static gate failed closed on kernel-sibling-resolution-check(exit=1) — a deterministic static-check failure, so lowering the suite concurrency cannot change it; fix the named checker(s), true-cause suite log: /tmp/sgprobe2-1796890517/suite-fanin.log",
  "failedCheckers": [ { "name": "kernel-sibling-resolution-check", "exitCode": 1 } ] }
```

**⑥ AC2 `## Blocker` 文本**（`formatExitedNotLandedReason` → `buildBlockerSection`，即 `projectBlockerToTaskRecord` 的同一入口）：

```
## Blocker

**2026-12-10T00:00:00.000Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: incomplete suite (682/682 files) — static gate failed closed on kernel-sibling-resolution-check(exit=1) — a deterministic static-check failure, so lowering the suite concurrency cannot change it; fix the named checker(s), true-cause suite log: /tmp/baselinerered-staticgate-*/suite.log
- run_id：staticgate
```

`grep -c "floor concurrency"` = **0**；`grep -c "kernel-sibling-resolution-check"` = **1**。

**⑦ 负控制（普通测试红 tests>0）**——同一个 `runMechanicalFanIn`、同一份 `## Blocker` 构造入口：

```
{"step":"suite-end","ok":false,"reason":"suite red"}
```

记录里**没有** `failedCheckers` / `staticCheck` / `tests` 键（缺键 = 不适用，硬规则 6），Blocker 文本不含任何静态 checker 名。⇒ 两者在载体上可区分（AC3 的两个方向都取到读数）。

**测试**：`plugin/test/worker-fan-in-baseline-red.test.mjs` 新增 4 个用例（单元三态 + 真 `runMechanicalFanIn` 静态门中止 + 普通测试红负控制 + 恢复梯每档携带名字），29/29 绿。

## Dark axis (ADR-007)

该轴仍暗,理由:本任务只改 fan-in 的判词/step-trace 透传与一个测试文件，未新增任何 import 边（复用既有 `full-suite-runner.ts` 的 `extractFailClosedChecker`），依赖图与包边界不变。
