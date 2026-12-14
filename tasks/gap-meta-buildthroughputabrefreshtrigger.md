---
id: gap-meta-buildthroughputabrefreshtrigger
title: "throughput-ab refresh: re-derive the goal-level block when the goal's
  active AC set changed since the carrier was written"
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
The refresh routine's due judgment has only three gates (age / producer-identity / carrier-not-evaluated), so an AC activated between measurement windows leaves goalOutcome.notMet stale while every round reports action:current — an achieved AC that reads that block (AC-981) goes red with no mechanism able to see the staleness.

本轮读数（divergences[3].reason）= `"acceptance failed (exit 1) — goalOutcome.notMet omits AC-982, still active under GOAL-918"`，采于 2026-12-13T18:03:00Z，由 meta-driver 机械采集。
涉及机制关键词：`buildThroughputAbRefreshTrigger`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [x] `node --test plugin/test/throughput-ab-refresh-routine-goal-outcome-staleness.test.mjs && node --test plugin/test/throughput-ab-refresh-routine.test.mjs` ⇒ A round whose carrier goalOutcome.notMet disagrees with goals/*.md's active GOAL-918 set is NOT reported as current/not-due — it carries a goal-outcome AC-set trigger and re-measures — while an equal set still yields current (negative control); the existing three-gate tests stay green.

## DoD（draft）
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## 证据（本 worker 实跑，2026-12-14，worktree `/home/yale/work/quay-worktrees/gap-meta-buildthroughputabrefreshtrigger`）
- **判据原样命令** exit 0：新文件 `tests 7 / pass 7 / fail 0`，既有 `throughput-ab-refresh-routine.test.mjs` `tests 18 / pass 18 / fail 0`（既有三闸的断言一字未改）。
- **取假（改坏同一文件后跑同一条判据，改回后复绿）**：
  - `goalOutcomeAcSetForcesRemeasure` 恒 `false` ⇒ 3 臂红（trigger/refreshed 臂、频控臂、derivation 臂），负控制仍绿 ⇒ 判据钉住的是「闸确实生效」，不是「总是绿」。
  - `classifyGoalOutcomeAcSet` 恒 `"match"` ⇒ 3 臂红；
  - `classifyGoalOutcomeAcSet` 恒 `"mismatch"` ⇒ 负控制臂（相等集合仍 current）红 ⇒ 两个方向都能红。
- **生产读数（只读，`/data/home/yale/work/quay/.quay/throughput-ab.json`）**：`carrierNotMet=[AC-968,AC-973,AC-974,AC-975,AC-981]` vs `goals/*.md` 活集合 `[AC-968,AC-974,AC-975]` ⇒ `state=mismatch`、`forces=true`、signature `goalOutcome.notMet=[AC-968,AC-973,AC-974,AC-975,AC-981] goals.active=[AC-968,AC-974,AC-975]`。即立案时 AC-973/AC-981 已 achieved 而载体仍写着它们 —— 正是 Finding 的形态，且是既有三闸全绿时的读数。
- **机制归属（DoD 2）**：没有新建并行机制。改的仍是既有 `throughput-ab-refresh` 例程的 due 判定（第四个闸 ⑤d），生产者、阈值 `T+I/60+W<=18h`、判定规则与 promote 校验一律未动；`goals/` 的读法复用生产者自己的 `readGoalAcFactsSync` + `GOAL_ID`，判据里用 `buildGoalOutcome(...).inputs.activeAcs` 对账，证明两侧是同一个读法而不是第二份 parser。
- **频控边界**：⑤d 的绕过是「状态变化触发」而非覆盖 —— 观察到的 mismatch signature 与尝试时刻记在 `routine-last-run.json` 的两个兄弟键里，同一个 mismatch 下一轮即受既有 durable window 限制（失败的生产者仍最多每次集合变化 spawn 一次，不会变成 duty cycle）。

## ADR-007 暗轴记录
- L_D import-graph-check: valueSccs=0 typeSccs=0 reverseEdges=0 files=685 edges=2069 (exit 0；本任务新增的 `throughput-ab-refresh-routine.ts → throughput-ab.ts` 值边不构成环)
- L_G goal-closure: carrierNotMet=5 liveActive=3 state=mismatch (生产载体只读读数，2026-12-14)

## Touches
- `plugin/scripts/throughput-ab-refresh-routine.ts`
- `plugin/test/throughput-ab-refresh-routine.test.mjs`
- `plugin/test/throughput-ab-refresh-routine-goal-outcome-staleness.test.mjs`
- `tasks/gap-meta-buildthroughputabrefreshtrigger.md`

## Blocker

**2026-12-13T22:23:43.202Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: The input did not match the regular expression /RESULT: FAIL/. Input: [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/agy-stage1-adapter.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：79e76935-9e0c-43a5-ba41-cc7cb5293dd1
