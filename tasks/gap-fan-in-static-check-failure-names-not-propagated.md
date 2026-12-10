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

- [ ] 静态门中止时，`suite-end` 与 `suite-incomplete` 的 step-trace 记录带失败 checker 名与退出码（如 `failedCheckers:[{name:"checker-mutation-check",exitCode:1},…]`），`reason` 也点名。
  证据（可跑）：在临时 worktree 注入一个真实静态门失败（新增未登记脚本或一处 naive `path.join(__dirname,…)`），跑真实 `scripts/test.sh` 的静态层，读 `.quay/fan-in-step-trace.jsonl` 对应两行，断言名字与注入的 checker 一致；还原后字段为空。
- [ ] `## Blocker` 文本点名失败 checker 且不再出现"floor concurrency"这一误导句。
  证据（可跑）：用同一 outcome 调 Blocker 构造入口，`grep -c "floor concurrency"` 为 0 且 `grep -c "<checker 名>"` ≥1；并把文本贴进 Evidence。
- [ ] 状态区分不被折叠：静态门中止仍是"0 tests executed"的独立取值（`tests:0`/`terminalFiles:0` + 专门 reason token + 名字），⛔ 不得与普通测试红同形；普通测试红（tests>0）在负控制里仍是 `suite red` 且不带静态 checker 名。
- [ ] 恢复梯（floor 16）这一轮同样携带名字：`suite-recovery` / `suite-recovery-blocked` 不得在真因为静态检查时只报并发。

## DoD

真实落地：在真实 fan-in 路径上制造一次静态门 fail-closed，回读该轮 `.quay/fan-in-step-trace.jsonl` 的 `suite-end`/`suite-incomplete`（名字+退出码齐全）与写出的 `## Blocker`（点名 checker、无 "floor concurrency"）；再跑一次普通测试红作负控制，证明两者可区分。命令原文与输出贴进 Evidence；只用 fixture 构造日志不算。

## Touches

- `tasks/gap-fan-in-static-check-failure-names-not-propagated.md`
- `plugin/scripts/worker-fan-in.ts`
- `plugin/scripts/worker-driver.ts`
- `plugin/test/worker-fan-in-baseline-red.test.mjs`
