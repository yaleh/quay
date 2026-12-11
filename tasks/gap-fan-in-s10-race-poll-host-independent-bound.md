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
- [x] AC1（宿主无关的界）：`plugin/test/full-suite-runner-s10.test.mjs:197-198` 以 `RACE_READY_BOUND_MS = 60_000` 具名常量取代两处 8000ms/20000ms poll 界；fixture 以 `STALE_START_DELAY_MS = 10_000` 人为延迟 `staleStarted` **10s（>8s）**，实跑仍绿（27.7s，Evidence ①）。变异负控：把常量改回 `8_000` ⇒ 同一 fixture 变红 `Error: poll timeout after 8000ms`（Evidence ②）。
- [x] AC2（/tmp 清理）：只删 `playwright-artifacts-*` / `playwright_chromiumdev_profile-*` 且 mtime > 24h 的目录；`/proc` 活进程 cwd+fd 排除（sparedLive=0，即无活进程占用）。清理前 **3,812,966** 条 → 清理后 **31,142** 条（reaped=3,781,847，sparedYoung=0 sparedLive=0 failed=0）。runner 启动 before/after：sweep on **8483/8779/8469ms → 667/635/638ms**，sweep off **~4400ms → 516/513ms**（Evidence ③）。
- [x] AC3（真实复跑）：`node --test plugin/test/full-suite-runner-s10.test.mjs` 连续 3 次 exit 0，`tests 7 / pass 7 / fail 0`；并在 `RESOURCE_GATE_CPU_LIMIT=85` 下复跑一次 `tests 7 / pass 7 / fail 0`（Evidence ④）。
- [x] AC4（不回归）：`bash scripts/test.sh --for-task gap-fan-in-s10-race-poll-host-independent-bound --allow-thin` exit 0（s10 7/7 pass；Evidence ⑤）。

## DoD
- [x] AC1–AC4 以实跑读数勾选；延迟臂/变异负控红证据与 /tmp before/after 计数都在本任务体的 `## Evidence` 中。
- [x] 真实落地：改动提交在任务分支（`6607532aa`，含 `RACE_READY_BOUND_MS`）；develop 侧的可见性由本任务的 fan-in ff-merge 提供（本分支即 merge 源），不是分支外的另一次写入。`/tmp` 条目数 3,812,966 → 31,142（实测下降 3,781,824）。
- [x] 清理只删除声明前缀且 mtime > 24h 的条目；活进程 cwd/fd 占用 0 个（sparedLive=0），无法判定在用的目录保留并记数（脚本对 `/proc` 不可读时 exit 3、删 0 个；本次 readableCwds=481）。⛔ 未用 `rm -rf /tmp/*`——脚本只按两个前缀枚举。

## Evidence
① AC1 延迟臂绿（10s 延迟 + 60s 界）：
```
✔ AC1 — real two-runner race: a stale runner finishing red does NOT overwrite the newer runner's green (27737ms)
ℹ tests 1  ℹ pass 1  ℹ fail 0
```
② 变异负控红（同一 fixture，界改回 8000）：
```
✖ AC1 — real two-runner race ... (8030ms)
  Error: poll timeout after 8000ms
      at Timeout.tick [as _onTimeout] (plugin/test/helpers/full-suite-runner-harness.mjs:258:23)
ℹ tests 1  ℹ pass 0  ℹ fail 1
```
③ /tmp 清理 + runner 启动耗时（spawn→`state:"running"`）：
```
beforeEntries=3812966 afterEntries=31142 delta=3781824
matched=3781847 reaped=3781847 sparedYoung=0 sparedLive=0 failed=0 readableCwds=481
before (sweep on)  [8483, 8779, 8469]ms      ← task 基线 8.6s 复现
after  (sweep on)  [ 667,  635,  638]ms
after  (sweep off) [ 516,  513]ms            ← QUAY_TEST_SKIP_TEMP_ROOT_BACKLOG_SWEEP=1
```
④ AC3 三连跑：`tests 7 / pass 7 / fail 0` ×3，exit 0 each；`RESOURCE_GATE_CPU_LIMIT=85` ⇒ `tests 7 / pass 7 / fail 0`
⑤ AC4 scoped gate：`scripts/test.sh --for-task gap-fan-in-s10-race-poll-host-independent-bound --allow-thin` EXIT=0（s10 7/7 pass，duration 23.8s）

## ADR-007 dark axis
- 该轴仍暗,理由:本任务只改测试文件的就绪等待界与 fixture 延迟（外加宿主 /tmp 一次性清理），不动 packages/ 依赖边，无可测的 L_D/L_G 读数。

## Touches
- `plugin/test/full-suite-runner-s10.test.mjs`
- `plugin/test/helpers/full-suite-runner-harness.mjs`
- `tasks/gap-fan-in-s10-race-poll-host-independent-bound.md`
