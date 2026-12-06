---
id: gap-meta-startkindtask
title: "anchor: 永不 settle 的 kind 循环不会被重启——quality kind 曾静默冻结 23.7 天"
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
drivers.quality 报 running=true 而 quality-round.jsonl 的 lastTs 停在 2,050,717s 前；startKindTask 只在循环 throw/return 时重启，循环 await 一个永不 settle 的 promise 时既不报错也不重启，进程活着 ⇒ 任何按进程判活的读法（连同 anchor 自己的 respawn 路径）都看不见它。这与 draft GOAL-916『谁在循环外报出停摆』不是同一件事：本条修的是 anchor 既有 restart 路径的缺口，不是新增观测通道。

本轮读数（drivers.quality.staleSecs）= `2050717`，采于 2026-12-04T14:41:32Z，由 meta-driver 机械采集。
⚠️ 机制词 `startKindTask` 命中【已完成】任务：gap-driver-status-misreports-anchor-hosted-kind-as-down.md[done]、gap-driver-stop-kind-worker-message-does-not-name-drain-or-takeover-handoff.md[done]、gap-per-kind-stop-is-in-memory-and-never-crosses-dist-bundles.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

**那三条 done 任务各自管的是什么（本轮逐条核对，均不覆盖本缺口）**：第一条只解决「pid 文件写者分工 / status 误报」（who writes `.quay/<prefix>.pid`），不碰 respawn 判据；第二条只解决 `restart --kind X` 失败时恢复期望态；第三条只解决 per-kind stop 跨 bundle 失效（改成盘上通道）。三条都**没有**给「invoke 永不 settle」提供任何检测——`startKindTask` 的重启判据仍只有「返回 / 抛错」。

## 修复
在 `startKindTask` 的**既有**事件循环层 respawn 路径上补第三条判据（⛔ 不新建并行机制）：

- 参考量 = 该 kind 的**轮心跳载体**（`DRIVER_KINDS[kind].carriers`）最新 mtime。⛔ 不是 `invoke()` 的 promise —— 健康的常驻循环本来就永不 settle，拿它当判据会把六个 kind 每 N 秒全部重起一遍（这也正是本缺口长期没被修的原因：看起来「没有可用的判据」）。
- 基线 = 本次 invoke 开始的时刻；载体推进 ⇒ 刷新基线。超过上限仍未推进 ⇒ 记一条具名 `SILENT … respawning`（含静默时长、最后一次推进时刻、载体名 / mtime、`NOT ONE carrier write during this invocation` 的值），随后走**同一个** `restarts` 计数 + 同一退避 + 同一「期望态里不要了就 break」。
- 被放弃的那次 invoke 无法在进程内取消（诚实记录在日志里）；它若之后才结算，另记一行 `ABANDONED invocation … late`，⛔ 不触发任何重启。
- 上限 `KIND_SILENCE_MS_DEFAULT = 2h`，`QUAY_ANCHOR_KIND_SILENCE_MS` / `AnchorOptions.kindSilenceMs` 可覆盖，`0` = 关闭。2h 的取法不是拍脑袋：quality 的轮记录在**跑完本轮所有 due 例程之后**才写一条，而单条例程的 caller 看门狗 `ROUTINE_WATCHDOG_MS_DEFAULT` 是 30 min ⇒ 合法的两跳间隔是 30 min 的倍数；30/60 min 的界会落在合法包络**里面**（假重起）。2h 仍比实测 2,050,717s 小约 285 倍。

## AC
- [x] `node --experimental-strip-types --test plugin/test/driver-anchor-kind-silence.test.mjs` ⇒ 测试用注入的 kind 循环返回一个永不 settle 的 promise，断言 anchor 在有限期限内记录一次 respawn 并再次调用该 kind 循环；该文件现在不存在 ⇒ 判据当前为红，只有补上静默/期限检测才会绿。

## DoD
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence
**判据实跑（AC 命令，worktree 根，exit 0）**：`node --experimental-strip-types --test plugin/test/driver-anchor-kind-silence.test.mjs` ⇒ `tests 3 / pass 3 / fail 0`，`duration_ms 6673.96`。
- AC1（判据正臂）：注入的循环返回一个永不 settle 的 promise ⇒ anchor 记 `kind=quality SILENT for <ms> … abandoning this invocation and respawning it (event-loop respawn #1 …)`，并且 `.quay/invoke.jsonl` 从 1 行涨到 ≥2 行（**再次调用**该 kind 循环）。
- AC2（负控制，防「见谁都重起」的假实现）：一个**同样永不 settle、但每 100ms 追写 round 心跳**的常驻循环跑满 >4 个静默上限（2.2s）后 invoke 恒为 1 行、日志无 `SILENT for`；同时断言夹具确实写了 ≥5 行心跳（否则「没有重起」可能只是「没有心跳」）。
- AC3（因果控制）：`kindSilenceMs: 0`（关掉看门狗）时同一形态的永不 settle 循环跑满 2.2s 仍只有 1 次调用、无静默行 ⇒ AC1 的重起来自本机制，⛔ 不是既有 reconcile 起分支 / 自刷新。

**判据能取假（DoD 第 1 条，实跑）**：把 `startSilenceWatch` 的判据改成恒假（`if (false && silentForMs >= silenceMs)`），同一命令 ⇒ **AC1 失败**（`timed out after 20000ms waiting for a SILENT respawn line`），AC2/AC3 仍绿；恢复实现后三测全绿。即「改坏实现时会红」，且红的是**正臂**、负控制不受影响。

**回归（同一 worktree，既有锚测试）**：
- `node --test plugin/test/driver-anchor-stop.test.mjs` ⇒ 13/13 pass（含两条用本 worktree `driver-anchor.ts` 的 `invokeKind` 注入测：循环返回 ⇒ respawn 仍在；stop 后不再拉起）。
- `node --test plugin/test/driver-anchor-{takeover,start-lock,declaration,memory-envelope}.test.mjs` ⇒ 29 pass / 0 fail / 1 skip（既有 skip）。
- `npx tsc --noEmit` ⇒ exit 0。

**机制归属（DoD 第 2 条）**：diff 只改 `startKindTask` 的循环体 + 同文件内的两个 helper；respawn 的退避、计数、期望态判据、停机路径全部复用原代码，未新增第二套重启机制（三条已 done 的近邻任务（见 Finding）覆盖的是 pid 写者分工 / restart 失败恢复 / 跨 bundle 停机，均不覆盖本缺口）。

**已知边界（如实标注）**：被放弃的 invoke 在进程内**不可取消** —— 它若之后恢复，可能与新循环并存（与 OS 级 `SIGKILL + respawn` 的差别正在于此）。日志对此具名（`ABANDONED invocation … late`），且不触发第二次重起；真正的「杀掉旧循环」只能靠整进程自刷新/重启，那属于另一条既有路径。

## ADR-007 dark-axis record
- 该轴仍暗,理由:本 diff 只在 plugin/scripts/driver-anchor.ts 内新增两个同文件 helper 与 startKindTask 的一条内联判据，无新包、无新的 package 间依赖边、无循环；L_D/L_G 的可测读数不因本 diff 变化（未重跑 archguard）。

## Touches
- `plugin/scripts/driver-anchor.ts`
- `plugin/test/driver-anchor-kind-silence.test.mjs`
- `tasks/gap-meta-startkindtask.md`