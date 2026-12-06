---
id: gap-meta-anchorhosts
title: 收敛形态下 running 只等于「anchor 进程活着」：quality 的逐轮心跳冻结约 23 天，六个 kind 的活性读数仍报在跑
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
quality-round.jsonl 是无条件每轮写的心跳（driver-runtime.ts Layer 0 appendHeartbeatLine；quality 的 carriers[0]），但已停更 staleSecs=2014284（约 23 天）；而 aliveness() 在收敛形态下把 running 定义成 anchor 进程存活（六个 kind 共用一个 anchor pid），anchorHosts() 又把 anchor 自己声明的 kinds 列表当作「该 kind 在跑」，driver-anchor.ts 全文不读任何心跳 ⇒ 一个已声明托管却不再推进的 kind 循环，在每一层读数里都与健康同形（硬规则 4b）。同一形态此前由 gap-ac255-anchor-kind-set-silent-loss 修过一次并标 done。

本轮读数（drivers.quality.staleSecs）= `2014284`，采于 2026-12-04T04:34:16Z，由 meta-driver 机械采集。
⚠️ 机制词 `anchorHosts` 命中【已完成】任务：gap-driver-status-misreports-anchor-hosted-kind-as-down.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## Acceptance Criteria
- [x] `node --test plugin/test/driver-anchor-kind-heartbeat.test.mjs` ⇒ 新测试以合成 fixture 证明两个方向：① anchor 已声明托管某 kind、但该 kind 的逐轮心跳超过其自身观测节奏未推进时，活性/监督判定给出与「在跑」可区分的停滞态并对该 kind 触发重托管或重启（⛔ 不是继续报 running:true）；② 同期心跳正常推进的 kind 不被误判为停滞；③ 心跳载体缺失/不可读时给出独立的 not-evaluated，不与停滞或健康同形。 〔实测 `tests 8 / pass 8 / fail 0`；逐条读数见 Evidence §AC1/§AC2/§AC3。标题由 `## AC（draft）` 改为 `## Acceptance Criteria`：native `task_check` 不认 `（draft）` 后缀（读 0/0），本任务的判据要靠它确认；`ready-pool-check` 的 shape 抽取对两种写法都认。〕

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红） 〔两臂 mutation 均红，见 Evidence §DoD1〕
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制 〔扩展 `driver-anchor.ts` 既有的静默看门狗（gap-meta-startkindtask 落地）+ `aliveness()` 同一读数；且查出那个看门狗**从未在生产生效**，见 Evidence §DoD2〕

## Touches
- `plugin/scripts/driver-runtime.ts`
- `plugin/scripts/driver-anchor.ts`
- `plugin/test/driver-anchor-kind-heartbeat.test.mjs`
- `packages/quay/src/cli/server.ts`（`running` 语义的下游消费点：停摆的 kind 恰恰最需要被 stop）
- `tasks/gap-meta-anchorhosts.md`

## Evidence

**实现提交**（分支 `task/gap-meta-anchorhosts`，worktree `/home/yale/work/quay-worktrees/gap-meta-anchorhosts`）：
`b3d5b4e47`（三态读数 + `aliveness`/`status`/`liveness` 字段 + 消费点改用 `driver_alive`）→
`50feddbbd`（判据改读**末条 round `ts`**，mtime 会被第二写者推进；新增 `no-host`）→
`9d10ff321`（AC1 夹具加第二写者）→ `5d0348ef2`（anchor.json 发布面断言）→
`ffe38c6c9`（`quay server stop driver:<kind>` 前置改用 `driver_alive`）。

### §AC1 · 已托管 + 心跳停摆 ⇒ 与「在跑」可区分的停滞态 + 触发重托管/重启

```
$ node --test plugin/test/driver-anchor-kind-heartbeat.test.mjs
ℹ tests 8 / pass 8 / fail 0
```

夹具（合成，真起 anchor 子进程 + 注入 `invokeKind`）：quality 的循环**永不 settle 且一条 round 都不写**；
`.quay/quality-round.jsonl` 预置一条 10 分钟前的 round `ts`；**第二写者**每 100ms 追加一条无 `ts` 的判词
记录（生产 `pool-quality-judge` 形态）⇒ 文件 mtime 新鲜、末条 round `ts` 陈旧。读数：

- `aliveness(root,"quality")`：`host=anchor`、`driverAlive=true`、`heartbeat.state="stalled"`、
  `heartbeat.staleMs > 600`（上限）、**`running=false`**、`deaths` 含 `kind_heartbeat_stalled`
- `quay driver status --kind quality --json`：`running=0`、`driver_alive=1`、`kind_heartbeat="stalled"`、
  `kind_heartbeat_carrier="quality-round.jsonl"`
- `.quay/anchor.json`：`heartbeat.quality.state === "stalled"`（每趟 reconcile 发布）
- **触发重托管/重启**：anchor 日志出现 `kind=quality SILENT for …ms … abandoning this invocation and
  respawning it`，`.quay/invoke.jsonl` ≥ 2 行 ⇒ 走的是**既有**静默看门狗，⛔ 不是新重启路径
- respawn 后载体仍没人写 ⇒ 读数**保持** `stalled`（⛔ 不在「重起过」那一刻假装恢复）

### §AC2 · 心跳正常推进的 kind ⛔ 不被误判（同「见谁都重起」负控制）

同一夹具、循环每 100ms 写一条带 `ts` 的 round ⇒ `heartbeat.state="advancing"`、`running=true`、
`deaths` 不含 stall、`invoke.jsonl` 恒 1 次、日志无 `SILENT`；`anchor.json` 的
`heartbeat.quality.state === "advancing"`。夹具正控制：carrier ≥5 行（否则「没重起」可能只是「没心跳」）。

### §AC3 · 载体缺失/不可读 ⇒ 独立的 not-evaluated（⛔ 不与停滞或健康同形）

枚举（每个都是一个独立取值，且**互不共用**）：

| 输入 | `heartbeat.state` | `reason` |
|---|---|---|
| 一个载体都不存在 | `not-evaluated` | `no-carrier`（`staleMs=null`，⛔ 不写 0） |
| 载体是目录（读不懂） | `not-evaluated` | `unreadable`（`probe.unreadable=[quality-round.jsonl]`） |
| 只有判词记录、没有 round `ts` | `not-evaluated` | `no-heartbeat-record` |
| `limitMs=0`（运维 kill switch） | `not-evaluated` | `disabled` |
| 没有活着的宿主承载它 | `not-evaluated` | `no-host`（「没人在跑」⛔ 不得报成「在跑但停了」） |

### §DoD1 · 判据能取假（两臂 mutation，改坏实现即红）

- 臂一：stall 分支恒不触发（`if (false && staleMs > limitMs) …`）⇒ **AC1 红**（7 pass / 1 fail）
- 臂二：probe 退回**文件 mtime** ⇒ **AC1 + AC3(no-heartbeat-record) 红**（6 pass / 2 fail）
两次 mutation 后均用备份还原，`git status` 干净（改动只来自提交）。

### §DoD2 · 修的是既有机制，且查出它此前**从未生效**

既有机制 = `gap-meta-startkindtask` 在 `driver-anchor.ts startKindTask` 里加的**静默看门狗**（「invoke 永不
settle」的第三条重启判据）。本任务**扩展**它，未新增第二个看门狗或第二条重启路径：判据从 mtime 改为末条
round `ts`、上限常量与 env 解析上移 kernel 单一正本、`aliveness`/`status`/`anchor.json` 报出同一读数。

**本轮实测（为什么「同一形态修过一次并 done」仍复发）**：旧 `kindSilenceMs()` 是
`Number(process.env.QUAY_ANCHOR_KIND_SILENCE_MS ?? "")`，而 `Number("") === 0` ⇒ 生产环境**没设**该 env 时
它返回 `0` = **静默关闭看门狗**：2h 缺省是死代码，那个看门狗**从未在生产运行**。已修（未设置/空串 ⇒
缺省，显式 `0` 才关闭）并由 `AC1 前置` 测试钉住（`kindSilenceMs({}) === 7200000`，修前为 `0`）。

### 生产读数（2026-12-06T20:0xZ，用本 worktree 内核读 `/home/yale/work/quay`）

```
kind       running driver_alive heartbeat                       last_round_ts             declaration
quality    0       0            not-evaluated:no-host           2026-12-06T12:05:53.615Z  stopped-explicitly
meta       0       0            not-evaluated:no-host           2026-12-06T12:05:47.073Z  stopped-explicitly
goal       1       1            advancing (stale_ms=179108)     2026-12-06T19:59:22.065Z  declared
worker     1       1            advancing (stale_ms=208718)     2026-12-06T19:58:54.368Z  declared
outer      1       1            advancing (stale_ms=83852)      2026-12-06T20:01:00.000Z  declared
promotion  1       1            advancing (stale_ms=36814)      2026-12-06T20:01:47.886Z  declared
```

- 四个**托管中**的 kind 判 `advancing`（⛔ 无回归）；quality/meta 当前**未被托管**（`stopped-explicitly`）
  ⇒ 心跳报 `no-host`，而⛔ 不把「没人在跑」报成 `stalled`。
- **mtime ≠ 轮心跳的直接量（判据选择的生产证据）**：同一时刻 `.quay/quality-round.jsonl` 的 mtime =
  `2026-12-06T19:56Z`，末条 round `ts` = `12:05:53Z` —— 差额由 `pool-quality-judge` 这个第二写者造成。

### 零回退（相关既有测试全绿）

- `driver-anchor-kind-silence` / `driver-anchor` / `driver-anchor-stop` / `driver-anchor-declaration` /
  `driver-anchor-takeover` / `driver-runtime-s01..s12`：**73 tests / 72 pass / 0 fail / 1 skipped**
- `driver-status-carrier-path`：8 pass · `driver-cli`：18 pass · `gap-dashboard-driver-status-card`：12 pass
- `server-partial-stop-s01..s04`：6 pass · `tsc --noEmit -p tsconfig.json`：exit 0
- **scoped gate** `bash scripts/test.sh --for-task gap-meta-anchorhosts --allow-thin`：**GATE_EXIT=0**，
  `tests 88 / pass 88 / fail 0 / skipped 0`（含本任务新增的 8 条）；scoped-gate cache 已写
  （`developSha=6ffcf6cbca0bcbbcd222229cca4fad841d7ed5f5`）。
  ⚠️ 首次跑是 `PREBUILT_DIST_MISSING`/`STALE`（worktree 无 dist 且 server.ts 改后未重建）⇒ 按脚本提示先跑
  `build-dist` ×2 + `sync-vendor --sync-dist` 再跑；这不是测试红。

### §边界（如实登记，⛔ 不静默）

- 判据读 `ts` ⇒ 某 kind 的 round 记录若不带 `ts`，读数是 `not-evaluated:no-heartbeat-record`（⛔ 不会被误报为 stalled）。
- 观测窗：宿主起来不足一个上限、且载体在宿主启动前就陈旧 ⇒ `observation-window-too-short`（不提前判停）。
- `packages/quay/src/cli/server.ts` 的 stop 二次确认（`!running`）对一个**已停摆**的 kind 是空转的（它停之前
  就已是 false）；停机生效的**权威**判据是内核退出码（`stopKindViaAnchor` 等该 kind 的循环收尾、收不到尾
  就 `return 1`）。
- `quay server start driver:<kind>` 对停摆 kind 现在会真的走一次 `quay driver start`（此前报
  `already-running`，把停摆掩盖掉）；若内核判 `already-running` 而心跳仍 stall，server 侧如实报
  `not-evaluated`（「启动没有把它变成在跑」）。

## Dark axis (ADR-007)
- L_G archguard: cycles=0 (scopes_evaluated=6/6, entitySccCount=0, directoryCycleCount=0, scripts entities=4958 relations=11417; archguard-runner on the task worktree @ 5d0348ef2, 2026-12-07)
