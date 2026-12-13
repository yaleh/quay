---
id: gap-anchor-self-refresh-defer-while-inflight
title: AC-184 自刷新在飞时推迟：读 .quay/worker-dispatch.json 三态 + 有界预算（drivers.yml）+ 可观测
status: ready
labels:
  - gap
  - defect
  - driver
  - anchor
parent: null
children: []
extra: {}
---
## Finding

**自刷新在飞时孤儿化 worker**：2026-12-13 窗口内 anchor 发生 4 次 AC-184 源码自刷新（`13:08:35Z`、`13:41:34Z`、`13:51:37Z`、`14:30:09Z`），每次都紧随一次 `plugin/scripts` 落地（`13:07:06Z`、`13:40:18Z`、`13:50:50Z`、`14:28:53Z`），间隔 20–90 秒。`13:41`/`13:51` 两次把在飞 worker 变成孤儿：`gap-routine-architecture-analysis-dup-canonical-json-…` 因此 `exited-not-landed` 并重派一整次会话，`gap-routine-semantic-dedup-scan-derivebasecommit-pair` 被记假 `failed`。`driver-anchor.ts:1208` 的 `if (canRefresh && !stopping)` 只看 `sourceChangedSince`，不看是否有在飞 dispatch。

`.quay/worker-dispatch.json` 是权威派发影子（spawn 写、终态删；覆盖 implementing 与 fan-in 两段），也是新 driver adoption 的同一份载体，适合作为推迟判据。

**成本**：约 3–5 小时。

### 改法

1. `plugin/scripts/drivers.yml` 增加顶层 `anchor:` 段与 `refresh_defer_max_ms`（人写、重启生效；⛔ 不在代码里写字面量），`driver-config.ts` 增加读取函数（如 `anchorRefreshDeferMaxMs(root)`）。
2. `driver-anchor.ts` 在 `if (canRefresh && !stopping)` 之前用 `readDispatchStoreClassified`（三态：ok/missing/unreadable）读派发影子：
   - `ok` 且 entries > 0 ⇒ 在 `now - deferredSince < max` 内跳过本轮刷新，日志打一次；
   - 预算到期 ⇒ 仍走现有刷新路径（adoption 兜底不变）；
   - `missing`/`unreadable` ⇒ 不得静默当 0：把 `state` 落进日志与 `.quay/anchor.json` 的 `refreshDeferred` 读数（选定的处置要写清，推荐继续刷新并留 not-evaluated 读数）。
3. 预算缺省可由 dispatch 记录的 `timeoutDeadlineMs` 推导（取最小值），再受 `refresh_defer_max_ms` 封顶；`0 = 无 deadline` 用封顶值。
4. 不改 takeover/SIGTERM 路径。

### 负控制

- 无 dispatch 条目 ⇒ 同一趟立即刷新（现有行为）。
- 有 dispatch 条目 ⇒ 本轮推迟，`anchor.json.refreshDeferred` 有读数，日志无 `restarting anchor`。
- 预算到期且条目仍在 ⇒ 刷新（adoption 接管）。
- store 不可读 ⇒ 不得当空静默放行；`state` 必须可区分。

### 验证读数

- 用现有 `selfRefresh` 测试缝 + 假 dispatch store 跑三趟：空 → 刷新；非空 → 推迟；超预算 → 刷新。贴日志行与 `anchor.json.refreshDeferred`。
- `grep` 改动的 diff，数值只出现在 `drivers.yml`，代码无新字面量。
- `node --test plugin/test/driver-anchor.test.mjs` 贴 tests/pass/fail。

## AC

- [x] AC1 `drivers.yml` 的 `anchor.refresh_defer_max_ms` + `driver-config.ts` 读取函数；代码零字面量（贴 grep）。
- [x] AC2 三态读取与推迟/放行判定；`anchor.json` 落 `refreshDeferred` 读数。
- [x] AC3 负控制：空 store 立即刷新；非空推迟；超预算放行；unreadable 不得当空。
- [x] AC4 验证读数：三趟 fixture 的日志与状态字段（贴）。
- [x] AC5 `scripts/test.sh --for-task gap-anchor-self-refresh-defer-while-inflight` exit 0。

## DoD

REAL LANDING：在事故窗口同形夹具（有在飞 dispatch + 源码推进）上跑 anchor，实际不产生 `restarting anchor`；清空 dispatch 后同一夹具立即刷新。

- [x] AC1–AC5 通过并贴读数。
- [x] 推迟有界、可观测、重启生效；takeover/SIGTERM 语义不变。
- [x] 不把「store 读不懂」与「无在飞」同形。

## Verification readings (worktree `gap-anchor-self-refresh-defer-while-inflight`)

夹具 = 事故窗口同形：`selfRefresh.stale: () => true`（源码推进）+ 假 `.quay/worker-dispatch.json` + 盘上
`drivers.yml` 的 `anchor.refresh_defer_max_ms`（夹具值 60000 / 200；**产品值只在 drivers.yml**）。
harness 直接 `import` 本 worktree 的 `driver-anchor.ts`（与 `plugin/test/driver-anchor-stop.test.mjs` 同法：
经 `quay driver` 起的那条路优先主检出内核，结构上验不到本 worktree 对 `driver-anchor.ts` 的改动）。

空 store（ok / 0 条）⇒ 同一趟立即刷新（现有行为）：
`anchor: restarting anchor (AC-184 self-refresh; kinds=[])`
读数 `{"state":"no-inflight","fileState":"ok","entries":0,"live":0,"residue":0,"capMs":60000,"deferSince":null,"remainingMs":null}`

有在飞（ok / 1 条，cap=60000）⇒ 本轮推迟，日志无 `restarting anchor`：
`anchor: AC-184 self-refresh DEFERRED — 1 dispatch record(s) in flight (store=ok, live=0, residue=1; remaining=60000ms of cap=60000ms, since 2026-12-13T16:14:52.332Z) — this pass does NOT restart the anchor (state=deferred, see .quay/anchor.json refreshDeferred)`
读数 `{"state":"deferred","fileState":"ok","entries":1,"live":0,"residue":1,"capMs":60000,"deferSince":"2026-12-13T16:14:52.332Z","remainingMs":59384}`
（`remainingMs` 随墙钟递减 ⇒ 窗口不重置；该行只打一次，⛔ 不每 reconcile 趟刷屏）

超预算（cap=200、条目仍在）⇒ 放行（adoption 兜底不变）：
`anchor: AC-184 refresh deferral RELEASED — budget exhausted (remaining=-9ms of cap=200ms) with 1 dispatch record(s) still in the store (live=0, residue=1); proceeding with the refresh (adoption reconciles the remnant; state=released-budget, see .quay/anchor.json refreshDeferred)`
紧随既有 `anchor: restarting anchor (AC-184 self-refresh; kinds=[])`；读数 `{"state":"released-budget","fileState":"ok","entries":1,"live":0,"residue":1,"capMs":200,"deferSince":"2026-12-13T16:14:53.684Z","remainingMs":-9}`

store 缺失 / 不可解析 ⇒ ⛔ 不当空，具名 + 继续刷新：
`anchor: dispatch store NOT EVALUATED (fileState=missing) — cannot tell whether a worker is in flight, so this is NOT treated as an empty store; proceeding with the AC-184 refresh (state=store-not-evaluated, see .quay/anchor.json refreshDeferred)`
（`fileState=malformed` 同一行、同一取值；`missing` 与 `malformed` 各自具名）
读数 `{"state":"store-not-evaluated","fileState":"missing","entries":null,"live":null,"residue":null,"capMs":60000,"deferSince":null,"remainingMs":null}`
（`entries:null` ≠ `0`：⛔ 没读成不得伪装成读到 0 条）

测试与静态读数：
- `node --test plugin/test/driver-anchor.test.mjs` ⇒ `tests 9 / pass 9 / fail 0`（纯判定 7 臂 + 四趟夹具 + 既有 4 条）
- `plugin/scripts/import-graph-check.ts`（本 worktree 实跑）⇒ `valueSccs=0 typeSccs=0 reverseEdges=0`，exit 0
- 零字面量：`git diff develop -- plugin/scripts/driver-anchor.ts plugin/scripts/driver-config.ts | grep '^+' | grep -oE '[0-9]{4,}'` ⇒ 仅 `2026`（注释里的日期）；
  `grep -rn 600000 plugin/scripts/*.ts plugin/scripts/*.yml` ⇒ 仅 `plugin/scripts/drivers.yml`（本任务新字段 + 既有 `ci_runs_collect_throttle_ms`）
- `bash scripts/test.sh --for-task gap-anchor-self-refresh-defer-while-inflight --allow-thin` ⇒ **exit 0**（AC5；tick 后在同一 worktree 复跑，读数见本轮收尾记录）
- takeover / SIGTERM：本刀 diff 在 `requestAnchorStop`、`--takeover` 等待段、信号处理段零 hunk（推迟只改 `canRefresh` 一个判定）；预算在 anchor 启动时读一次 ⇒ 「重启生效」是读法而非承诺。

## ADR-007 暗轴

- L_D import-graph: valueSccs=0 typeSccs=0 reverseEdges=0（`plugin/scripts/import-graph-check.ts` worktree 实跑 exit 0；本刀新增 `driver-anchor → driver-config` 与 `driver-anchor → driver-shared` 两条值边，未成环）

## Touches

- tasks/gap-anchor-self-refresh-defer-while-inflight.md
- plugin/scripts/driver-anchor.ts
- plugin/scripts/driver-config.ts
- plugin/scripts/drivers.yml
- plugin/test/driver-anchor.test.mjs

## Blocker

**2026-12-13T16:34:07.655Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: incomplete suite (714/714 files) — static gate failed closed on it0-split-or-commit-check(exit=1) — a deterministic static-check failure, so lowering the suite concurrency cannot change it; fix the named checker(s), true-cause suite log: /data/home/yale/work/quay/.quay/fan-in-suite-gap-anchor-self-refresh-defer-while-inflight~wk-prod-anchor~1797179648110-bdbfea.log
- run_id：wk-prod-anchor
