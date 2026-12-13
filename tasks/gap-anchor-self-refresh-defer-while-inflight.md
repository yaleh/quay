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

- [ ] AC1 `drivers.yml` 的 `anchor.refresh_defer_max_ms` + `driver-config.ts` 读取函数；代码零字面量（贴 grep）。
- [ ] AC2 三态读取与推迟/放行判定；`anchor.json` 落 `refreshDeferred` 读数。
- [ ] AC3 负控制：空 store 立即刷新；非空推迟；超预算放行；unreadable 不得当空。
- [ ] AC4 验证读数：三趟 fixture 的日志与状态字段（贴）。
- [ ] AC5 `scripts/test.sh --for-task gap-anchor-self-refresh-defer-while-inflight` exit 0。

## DoD

REAL LANDING：在事故窗口同形夹具（有在飞 dispatch + 源码推进）上跑 anchor，实际不产生 `restarting anchor`；清空 dispatch 后同一夹具立即刷新。

- [ ] AC1–AC5 通过并贴读数。
- [ ] 推迟有界、可观测、重启生效；takeover/SIGTERM 语义不变。
- [ ] 不把「store 读不懂」与「无在飞」同形。

## Touches

- tasks/gap-anchor-self-refresh-defer-while-inflight.md
- plugin/scripts/driver-anchor.ts
- plugin/scripts/driver-config.ts
- plugin/scripts/drivers.yml
- plugin/test/driver-anchor.test.mjs
