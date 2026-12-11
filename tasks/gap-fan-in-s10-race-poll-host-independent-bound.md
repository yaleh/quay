---
id: gap-fan-in-s10-race-poll-host-independent-bound
title: full-suite-runner-s10 的 AC1 两跑者竞态用 8s 墙钟 poll，宿主 runner 启动 8.6s ⇒ 恒红；并清理
  /tmp 381 万陈旧条目
status: ready
labels:
  - gap
  - defect
  - priority:p1
parent: null
children: []
extra:
  schema: execution
depends_on: []
---
## Finding
`plugin/test/full-suite-runner-s10.test.mjs:187` 的 `AC1 — real two-runner race` 用 `poll(..., {timeoutMs:8000})` 等 fake runner A 进入 `running`/touch `staleStarted`。这是宿主相关的墙钟界：2026-12-11 在本机实测 full-suite-runner 从 spawn 到写 `running` 需要 **8.6s**（连续 3 次：8646/8713/8676ms；`QUAY_TEST_SKIP_TEMP_ROOT_BACKLOG_SWEEP=1` 时 4401/4507ms），8s 界在 suite 负载下必红（s10 的 AC1 连续 3/3 红，错误 `poll timeout after 8000ms` at `plugin/test/helpers/full-suite-runner-harness.mjs:235`）。这不是任务引入的红：同一文件在 suite 中记录的另一个红点 `AC2 negative control` 由 `RESOURCE_GATE_CPU_LIMIT=85` 造成，归 gap-resource-gate-test-surface-env-hermeticity。

墙钟界之外还有宿主侧放大项：`/tmp` 现有 **3,812,442** 个条目——`playwright-artifacts-*` 1,890,924 + `playwright_chromiumdev_profile-*` 1,890,923（最老 19 天），其余 ~30k。full-suite-runner 每轮启动的 24h temp-root backlog sweep 要遍历它们，实测把启动从 4.4s 抬到 8.6s ⇒ 直接吃掉 8s poll 的余量。

修法：(1) 把该 poll 的界改成与宿主无关的量（例如 60s 的具名常量，或事件驱动等 runner 的 running 事件），并加变异负控；(2) 清理 `/tmp` 下陈旧的 playwright 产物（限定前缀 + mtime 阈值，排除活进程正在用的目录），记录清理前后条目数与 runner 启动耗时。

## AC
- [ ] AC1（宿主无关的界）：把 `AC1 — real two-runner race` 的 8000ms 界改成与宿主无关的判据（≥60s 的具名常量，或等 runner 自己写出 `running` 的事件）；判据：人为让 fake suite 的 `staleStarted` 延迟 >8s（例如 10s）时测试仍绿；变异负控：把界改回 8000ms ⇒ 同一 fixture 必须变红（贴红证据）。
- [ ] AC2（/tmp 清理）：清理 `/tmp` 下匹配 `playwright-artifacts-*` / `playwright_chromiumdev_profile-*` 且 mtime 超过声明阈值的目录，排除活进程 cwd/fd 正在使用的目录；记录清理前条目数（基线 **3,812,442**）与清理后条目数，以及 full-suite-runner 启动耗时 before/after（基线 8.6s / 跳过 sweep 4.4s）。
- [ ] AC3（真实复跑）：`node --test plugin/test/full-suite-runner-s10.test.mjs` 连续 ≥3 次 exit 0；并与 A 修复一起在 `RESOURCE_GATE_CPU_LIMIT=85` 环境下复跑 s10，贴出 `tests/pass/fail`。
- [ ] AC4（不回归）：不改变产品代码语义；`bash scripts/test.sh --for-task gap-fan-in-s10-race-poll-host-independent-bound --allow-thin` exit 0。

## DoD
- [ ] AC1–AC4 以实跑读数勾选；延迟臂/变异负控红证据与 /tmp before/after 计数都在任务体里。
- [ ] 真实落地：改动在 develop 上可见（`git show develop:plugin/test/full-suite-runner-s10.test.mjs` 或 harness 含新的界），且 `/tmp` 条目数从 3,812,442 实测下降。
- [ ] 清理只删除声明前缀且超过阈值的条目；无法判定是否在用的目录保留并记数，⛔ 不用 `rm -rf /tmp/*` 这类无界删除。

## Touches
- `plugin/test/full-suite-runner-s10.test.mjs`
- `plugin/test/helpers/full-suite-runner-harness.mjs`
- `tasks/gap-fan-in-s10-race-poll-host-independent-bound.md`
