---
id: gap-meta-scriptstale
title: drivers 读数无法表达「driver 在跑旧代码」：meta 轮连续 6 轮被 30min 默认看门狗丢掉
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
常驻 driver 只在启动时加载代码，脚本落地后没有任何机制让它重载、也没有读数能表达这件事：meta 的 6 轮全是非 verified（lastRoundOutcome=stopped-mid-round），而它的看门狗修复（commit 9cb3a067a，21:13 落地）比该进程（19:41 起）新 ⇒ 进程在跑修复前的代码，于是每轮仍被扁平 30min 默认界杀掉，轮产出的 divergence/提案/决策全部丢弃。同族原则在 web server 侧已有 done 任务（gap-webui-server-stale-code-no-restart-detection），driver 侧是硬规则 5b 的兄弟实例、今天无主：`drivers` 读数只有 running / staleSecs，结构上无法把「活着」与「活着但在跑旧代码」分开。

本轮读数（drivers.meta.consecutiveFailedRounds）= `6`，采于 2026-12-27T13:15:11Z，由 meta-driver 机械采集。
涉及机制关键词：`scriptStale`（立案前已搜既有任务，无人认领）。

## 结论：已有机制在管，缺的是读数面（⛔ 不新建并行机制）
- 动作面早就在：supervisor 的 AC-184 `sourceCheck`（源码推进 ⇒ SIGTERM driver 走既有 respawn 循环）、anchor 的 `stale` / `bundleStale` 自刷新。它们的判据全部来自 `driver-source-watch.ts` 的 `sourceWatch` / `sourceChangedSince`。
- 已存在的陈旧**读数**只有 `supervisorStaleness`（宿主 pid 一个量，进 `aliveness()`/`status`）。而 meta 真正读的 `drivers`（`collectDriverReadings`）面上**一个陈旧量都没有** ⇒「活着」与「活着但在跑启动那一刻的旧代码」在这条读数上结构同形（硬规则 3b/4b：载体在长是代理量，回答不了「加载了什么」）。
- 且 `readingsDigest` 没有这一维 ⇒ 只补读数、不接线，语义半永不被唤醒（硬规则 9：可见性 ≠ 执行）。
⇒ 本轮**复用**同一份 `sourceWatch` / `watchedSourceFiles` / `procStartTimeMs`，只补「读数面 + digest 接线」；⛔ 没有第二份 mtime 扫描器、⛔ 没有第二个陈旧谓词。

## Plan（已实施，逐落点）
- `plugin/scripts/driver-carrier-readings.ts`：新增 `driverScriptStaleness(root, kind, pid)` —— 三态 `stale` / `fresh` / `not-evaluated`，附 `scriptPath`（模块图里 mtime 最大的被监视脚本，绝对路径）+ `processStartedAt`（`/proc` 直接量）+ 不可判成因（`no-driver-process` / `process-start-unreadable` / `no-watched-source`）。判定对象是「承载该 kind 常驻循环的那个进程」，由调用方给 pid（`aliveness().driverPid`：收敛形态 = anchor，旧形态 = driver child）。
- `plugin/scripts/meta-mechanism-eco-readings.ts`：`DriverReading` 增 `scriptStale` / `scriptStaleScript` / `scriptStaleProcessStartedAt` / `scriptStaleReason`，四键同源同态（判不出 ⇔ reason 非 null）。
- `plugin/scripts/meta-driver.ts`：`scriptStale` 三态进 `readingsDigest`（翻转才变 ⇒ 天然消抖）；脚本路径/进程起点**不进**（对结论无增量，进了会让闸恒变）。
- `plugin/scripts/driver-runtime.ts`：`quay driver status`（JSON + 人类可读一行）带 `script_stale*`；`stale` 时附 `quay driver restart` 提示（⛔ 只提示、⛔ 不自动重启——同 loaded_version 的纪律）。
- 与 `supervisorStale` 的分工（两个量，⛔ 未合并）：收敛形态下二者 pid 相同；旧形态下 `supervisorStale` 读 supervisor、本条读 driver child（child 有 AC-184 自刷新 ⇒ 通常 fresh）。

## Acceptance Criteria
- [x] `node --test plugin/test/driver-reading-script-stale.test.mjs` ⇒ 测试跑两个臂：起点早于脚本改动的 driver ⇒ 该 kind 的读数报陈旧加载（scriptStale:true 且指向脚本路径/进程起点），脚本未变的 driver ⇒ 报非陈旧；两臂都从真实读出面取数，改坏实现必红。

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence
**臂 1 / 臂 2 都从真实读出面取数**：测试经 `collectDriverReadings(root)`（meta 每轮实际消费的 `drivers` 面）取行，夹具里是**真实子进程**（`node -e setInterval`）+ 真实 `/proc` + 真实 `fs`；⛔ 不注入 mtime、⛔ 不 mock 判定。

1. `node --test plugin/test/driver-reading-script-stale.test.mjs` ⇒ `tests 2 / pass 2 / fail 0`。
   - 臂 1（起点早于改动）：`scriptStale=true`、`scriptStaleScript=<夹具>/kernel/plugin/scripts/meta-driver.ts`、`scriptStaleProcessStartedAt` 落在该子进程 spawn 附近（`>= spawnedAt-5000 && <= now`）。
   - 臂 2（脚本未变）：`scriptStale=false`、`scriptStaleReason=null`。
   - 同夹具追加一臂：把 pid 载体换成**改动之后**启动的进程 ⇒ 翻回 `false`（证明吃的是那个进程的启动时刻，⛔ 不是「见过一次改动就恒 stale」）。
   - 臂 3（3b）：无 pid ⇒ `null` + `no-driver-process`；死 pid ⇒ `null` + `process-start-unreadable`；盘上无源（unwatched）⇒ `null` + `no-watched-source`。
2. **判据能取假（两次改坏实现，本会话实跑）**：
   - 把 `const stale = watch.mtimeMs > processStartedAt` 改成 `const stale = false` ⇒ 臂 1 红（`scriptStale:false`，期望 true），臂 3 仍绿（它验的是 not-evaluated 分支）⇒ 恢复后 2/2 绿。
   - 改成 `const stale = true` ⇒ 臂 2 红（未改动脚本的夹具报 `scriptStale:true`）⇒ 恢复后 2/2 绿。（两次改动均已逐字还原，`git diff` 只剩本任务的实现。）
3. 既有读数面未回归：`node --test plugin/test/meta-driver.test.mjs` ⇒ 235/235（digest golden 有意重钉 `3ddb28bff4449db8` → `5eae33343c9048d7`，理由写在该测试注释里；另加正/负两臂：`u`/`fresh`/`stale` 三者互不相同，而脚本路径/进程起点变化**不**改变摘要）；`driver-status-carrier-path` 8/8；`driver-runtime-s06 + carrier-registry-completeness` 12/12；`driver-cli` 21/21。

## Touches
- `plugin/scripts/driver-carrier-readings.ts`
- `plugin/scripts/driver-runtime.ts`
- `plugin/scripts/meta-mechanism-eco-readings.ts`
- `plugin/scripts/meta-driver.ts`
- `plugin/test/driver-reading-script-stale.test.mjs`
- `plugin/test/meta-driver.test.mjs`
- `tasks/gap-meta-scriptstale.md`

## ADR-007 dark axis
- L_D import-graph-check: valueSccs=0 typeSccs=0 reverseEdges=0 (evaluated=true, files=805, edges=2617, kernelViolations=0, retiredShimHits=0, gateLayerViolations=0; `node --experimental-strip-types plugin/scripts/import-graph-check.ts --json`, 2026-12-27) —— 本轮新增的唯一依赖边是 carrier-readings → driver-source-watch 的**读取**引用，环与反向边计数与基线同值（archguard detect_cycles 对 plugin/scripts 返回 `[]` = 未评估，故用本仓库的 import-graph 直接量，见该脚本头注释）。
- 该轴仍暗,理由:L_G 未测量 —— 本轮只加一条只读判定函数与一处复用边，未运行 archguard 分析，故无重复/上帝包读数；请勿把上面那条 L_D 读数当 L_G 的替代。
