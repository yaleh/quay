---
id: gap-meta-anchorhosts-2
title: drivers reading must not report a kind as stopped while that kind's own
  round carrier is advancing
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
aliveness() derives driverAlive/hostAlive from the anchor's published kind set plus legacy supervisor pid files, so a kind the live anchor is actually looping but has not published reads running:false / driverAlive:false — this round five of six kinds (promotion, outer, quality, meta, goal) read false while their own round carriers had advanced 54–74 s earlier, with promotion lastRoundOutcome=verified, making 'not-hosting-per-published-state' indistinguishable from 'the loop is dead' for the handler-routing axis.

本轮读数（drivers.promotion.running）= `false`，采于 2026-12-18T05:00:10Z，由 meta-driver 机械采集。
⚠️ 机制词 `anchorHosts` 命中【已完成】任务：gap-ac911-loaded-version-third-src-root-shim.md[done]、gap-driver-status-misreports-anchor-hosted-kind-as-down.md[done]、gap-meta-anchorhosts.md[done]、gap-routine-architecture-analysis-god-module-driver-runtime-5262-lines.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## Acceptance Criteria
- [x] `node --test plugin/test/driver-runtime-s03.test.mjs plugin/test/driver-anchor-kind-heartbeat.test.mjs` ⇒ Both files pass, including a new case: anchor process alive but the kind absent from .quay/anchor.json kinds, and that kind's own round carrier advanced within the silence window ⇒ aliveness(root,kind).running is not false; the existing anchor-dead / no-carrier fixtures still read false and not-evaluated (negative control, so the change cannot be a blanket true).

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence
- 修的是**既有机制**（`aliveness()`，即 meta-driver `collectDriverReadings` 读 `drivers.<kind>.running` 的唯一来源），⛔ 未新建并行机制：给它补上**第三条托管证据**——anchor 进程活着（`anchorHosts().anchorPid`，`pidAlive` 直接量）∧ 该 kind **自己的**轮载体末条 round `ts` 落在看门狗**同一个**静默上限（`kindSilenceMs()`）内 ⇒ `hosted=true`，`driverPid`/`driverAlive` 归因给 anchor。⛔ 不改 `anchorHosts()` 本身：它还决定 `stop` 的路由（`anchorOwns`），把「载体在推进」当成「anchor 拥有该 kind」会让 stop 绕过仍在写的 legacy 循环（`anchorOwns` 注释里那次孤儿事故形态）⇒ 只修读数面，不动控制面。
- AC 判据实跑：`node --test plugin/test/driver-runtime-s03.test.mjs plugin/test/driver-anchor-kind-heartbeat.test.mjs` ⇒ exit 0，`tests 16 / pass 16 / fail 0`。新用例：`gap-meta-anchorhosts-2 — 活 anchor 未点名该 kind，但它自己的 round 载体在静默窗内推进过 ⇒ running=true`（旧实现实际读 `host='supervisor'`）。
- 负控制（同一新用例文件，⛔ 证明不是 blanket true）：① 活 anchor 但载体还没写 ⇒ `running=false` + `heartbeat.state=not-evaluated:no-carrier`；② 活 anchor + 静默 3× 上限的陈旧载体 ⇒ `running=false`、`host=supervisor`；③ anchor 已死 + 新鲜载体 ⇒ `running=false`、`heartbeat.reason=no-host`（⛔ 不把推进归因给不存在的宿主）；④ 活 anchor + 新鲜载体 + 逐 kind pid 载体写着另一个活进程 ⇒ 不归因给 anchor（legacy claimant）。
- 判据能取假（mutation）：把实现里的 `silentMs <= limitMs` 改成 `silentMs <= -1` ⇒ 新用例红（`AssertionError: actual 'supervisor', expected 'anchor'`）；改回即绿。原实现的 pre-fix 红跑同样落在同一条断言。

## ADR-007 dark axis
- 该轴仍暗,理由:单函数（aliveness）读数修复，仅复用既有 roundHeartbeatProbe/kindSilenceMs，未新增模块或依赖边，L_D/L_G 无可归因读数变化

## Touches
- `plugin/scripts/driver-runtime.ts`
- `plugin/test/driver-runtime-s03.test.mjs`
- `plugin/test/driver-anchor-kind-heartbeat.test.mjs`
- `tasks/gap-meta-anchorhosts-2.md`
