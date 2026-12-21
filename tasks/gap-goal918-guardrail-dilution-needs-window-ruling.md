---
id: gap-goal918-guardrail-dilution-needs-window-ruling
title: AC-973 四条护栏的分子已无可修来源：转绿只剩固定候选臂窗口里的稀释（回归护栏需 landed ≥167 / +65），需要人裁定「等稀释 /
  重锚窗口 / 修正回归口径 / supersede」
status: superseded
labels:
  - gap
  - throughput
parent: null
children: []
extra:
  schema: execution
  superseded: true
  superseded_at: 2026-12-22
  superseded_reason: GOAL-918 AC-973 已由稀释转绿：.quay/throughput-ab.json generatedAt
    2026-12-21T13:38:54Z，guardrails.satisfied=true（firstLandingRate -0.63pp /
    P95 0% / regression -2.35pp / human +0.24pp），AC-973 criterion
    2026-12-21T16:47Z exit 0；任务 AC1 要求复现 exit 1 已不可满足。处置：等稀释（option
    1）已实现；不改窗口/阈值/读侧口径。
  actorKind: mcp
goal_ac: AC-973
---
## Finding

**（一）判据实跑（2026-12-16T09:0xZ，主检出 `/data/home/yale/work/quay`，AC-973 criterion 逐字原文）**

```
$ node -e "<AC-973 的 criterion 逐字原文>"
guardrails not satisfied: firstLandingRate: dropped 10.63pp > 2pp | workerRoundsPerTask.P95: +33.33% > 5% | regressionPerLandedTask: +7.07pp > 1pp | humanInterventionPerLandedTask: +3.77pp > 1pp
EXIT=1
```

载体 `.quay/throughput-ab.json`：`generatedAt=2026-12-16T08:18:06.940Z`、`readAt=2026-12-16T08:17:27.838Z`；`producerBinding.producerSha=a070d64ff83e3a5387e46040122acb90772a98b9` 与磁盘 `git hash-object plugin/scripts/throughput-ab.ts` 逐字相等 ⇒ 这是**被判读**的载体，不是 exit 3「未评估」。`guardrails.evaluated=true`、`satisfied=false`；`guardrails.window` 与 `candidate.windowStart/End` 逐字相同（`2026-12-12T17:00:00.000Z → 2026-12-16T08:17:27.838Z`，87.29h，landed 102）。

**（二）四条护栏读数（界取自 GOAL-918 body，逐字未改）**

| 护栏 | baseline | candidate | 判定 |
|---|---|---|---|
| firstLandingRate | 0.704348（81/115） | 0.598039（61/102） | fail −10.6309pp > 2pp |
| workerRoundsPerTask P50 / P95 | 1 / 3 | 1 / 4 | P50 pass 0%；P95 fail +33.3333% > 5% |
| regressionPerLandedTask | 0.086207（10/116） | 0.156863（16/102） | fail +7.0656pp > 1pp |
| humanInterventionPerLandedTask | 0.060345（7/116） | 0.098039（10/102） | fail +3.7694pp > 1pp |

**（三）修复已成立，四条里没有一条还有「可修的来源」**

写侧修复 `26fb820ee05cc5e8b8f0089a065be3acf2d1808f`（`fix(fan-in): one landing emits ONE ready→done — drop the reset→flip rewind`，committer time `2026-12-15T14:30:25Z`）落地后，窗口内 `from===\"done\" && to!==\"done\"` **0 条**（全窗口 34 条**全部**在修复前；先打印前 3 条实际记录再引用计数，硬规则 2：`2026-12-12T17:18:59.233Z worker-fan-in flipTaskDone reset gap-meta-runthroughputabrefreshround` / `2026-12-13T17:03:43.636Z cli:3855530 gap-fan-in-lock-recheck-worktree-absent-already-landed` / `2026-12-14T00:10:10.659Z worker-fan-in flipTaskDone reset gap-develop-baseline-fix-20261213t1307z`）。按 actor：`worker-fan-in flipTaskDone reset` 32、`cli:3855530` 1、`cli:1136262` 1；最后一条 `2026-12-15T10:53:44.776Z`。

- **回归分子结构上已不可增长**：窗口内 17 个任务带 done→non-done 事件，carrier 的 landed 集命中 16 个（= `candidateRegressedLanded=16`，15 个 reset + 1 个 `cli:3855530`）；剩下 1 个是合成 id `GRANDCHILD-REVERTED`（无任务文件，不可能落地）。该分子自 `2026-12-15T13:28Z` 载体以来**未变**（16→16）。
- **人工分子仍可能 +1，但只由人对 parked 任务的动作触发**：窗口内 14 个任务带 `→needs-human` 事件，当前仍有 2 个 parked 在 `needs-human`（`gap-instrument-decay-rate-stopped-baseline-red-exempt-expired-and-suite-never-started-unregistered` @ `11:36:55.071Z`；`gap-goal918-carrier-invalidation-on-ac-status-write` @ `14:36:51.900Z`，是修复后唯一的新事件）。carrier 分子 10，比 `13:28Z` 载体的 9 多 1 —— 来自 `gap-checker-mutation-precondition-three-state`（其 needs-human 事件在修复前 `07:43:36Z`，但它**之后**才进入 landed 集）。⇒ 该分子不是结构冻结，但自动恢复被 GOAL-918 的非目标明确禁止（「不自动恢复需要人裁定的旧 needs-human 任务」）。
- **轮次来源已在稀释方向**：修复后 landed-with-rounds 17 个，其中单轮 13 个 = **76.5%**（> firstLandingRate 的 68.4348% 界）。

**（四）稀释算术（窗口起点固定、终点随读取滚动；当前 1.169 landed/h；分子取今日读数）**

| 护栏 | 现状 | 转绿所需（分子不再增长） | 还差 |
|---|---|---|---|
| regressionPerLandedTask | 16/102 | `16/N ≤ 0.096207` ⇒ **N ≥ 167** | +65 landed ≈ **55.6h 下限** |
| humanInterventionPerLandedTask | 10/102 | `10/N ≤ 0.070345` ⇒ **N ≥ 143** | +41 |
| firstLandingRate | 61/102 | `(61+k)/(102+k) ≥ 0.684348` ⇒ **k ≥ 28** | 28 个连续干净首轮落地 |
| workerRoundsPerTask P95 | 4（≥4 轮任务 8 个，n=104） | nearest-rank `ceil(0.95n)-1` 落在值 3 上 ⇒ **n ≥ 160** | +56 个任务且不得新增 ≥4 轮任务 |

⚠️ 这是**下限**不是 ETA：窗口内每新增 1 个 rollback，回归护栏所需 N 再加约 10.4 个干净落地；每新增 1 个 landed 任务的 needs-human，人工护栏所需 N 再加约 14.2。回归护栏是绑定约束。

**（五）先前 7 个 done claim 逐条核对（它们不是「没兜住」，而是已经把可修的都修完了）**

- `gap-meta-guardrailsblock` / `gap-meta-buildguardrails`（done）：建块与可读性；本次块在场、五条读数齐全。
- `gap-goal918-firstlanding-guardrail-exited-not-landed-rounds`（done）：孤儿采纳 + 轮内 fan-in 重试；轮次分类词表仍在。
- `gap-anchor-refresh-loses-inflight-worker-round`（done）：自刷新吃掉在飞轮。
- `gap-goal918-blockernote-replays-stale-status-unlands-landed-task`（done）：projectBlocker 回写旧 status。
- `gap-goal918-flipreset-emits-done-ready-per-landing`（done）：写侧一次落地只 emit 一条 `ready→done`；**第（三）段的 0 条 post-fix 事件证明它成立**。
- `gap-meta-resolveevidence`：meta 证据闸。
⇒ 与「上一版修法没兜住」的通用假设不同：这里是**修法成立、判据却是逐时刻性质且候选臂窗口固定**。再立一个「修」的任务只会造出第 8 个 done claim 而读数不变。

**（六）只有人能裁定的四个互斥选项**

1. **等稀释**：不改任何东西，约 56h（下限、无上界）后自绿；期间 AC-973 每轮被 goal driver 判红并再立案。需要人决定是否让 driver 在本 AC 上停止逐轮再立案。
2. **重锚候选臂窗口 / `changeAnchor`** 到修复落地日（`2026-12-15T14:30:25Z` 之后）：把 15 条 reset 与修复前 needs-human 移出候选臂。这是 A/B 口径变更，不是修 bug。
3. **修正回归口径**：按载体自己的定义（\"rolled back **after landing**\"）在读侧排除「70ms 内被同一次落地翻回的 reset→flip 对」，分子 16→1。这会**反转** `gap-goal918-flipreset-emits-done-ready-per-landing` 任务体 §5「只在写侧修、不许读侧过滤」的决定，并触及人 2026-12-12「不按原因拆分护栏」裁定的边界。
4. **supersede AC-973**：若护栏半不再视为仓库意图。⛔ 目前 GOAL-918 body 仍逐字写着这四个界，本任务不主张它过期。

⛔ 本任务**不改**阈值（2pp / 5% / 1pp）、**不改**窗口、**不改** criterion、**不读侧过滤** —— 以上任一都只能由人裁。

**（七）证据边界（硬规则 4c）**

- 载体只在 `throughput-ab-refresh` 例程重测时刷新；重测的调用时机本身是 `gap-goal918-carrier-remeasure-invocation-interval-gate`（AC-977，needs-human）的主题。本读数取 `08:18:06Z` 载体，producer 绑定与磁盘相等，故本判词只对该载体成立。
- P95 的 `n≥160` 以「不新增 ≥4 轮任务」为前提；若新增，所需 n 同步上移。

<!-- dedup-ref -->
**查重（按机制，非症状）**：`grep -rl '^goal_ac: AC-973' tasks/*.md` 命中 7 个，**全部 status=done**；todo / ready / needs-human 中对 `goal_ac: AC-973` **零命中**。机制相邻但不同：`gap-goal918-carrier-remeasure-invocation-interval-gate`（AC-977，needs-human）管「载体何时被重测」；`gap-goal918-carrier-invalidation-on-ac-status-write`（AC-981，needs-human）管「载体在 AC 状态写入时何时失效」；本任务管「读数正确、分子已无可修来源之后，AC-973 的逐时刻红窗由谁终结」。粒度：`task-granularity-advice.ts --touches plugin/scripts/throughput-ab.ts --json` ⇒ `peers: []` ⇒ **separate / none found**（本条不主张任何代码实现面）。

## AC

- [ ] AC1（判据实跑，可复跑且区分 exit 3）逐字复跑 AC-973 的 criterion，贴 stderr 原文与 exit code（期望 exit 1 且含四条越线），并贴载体 `generatedAt` + `producerBinding.producerSha` 与磁盘 `git hash-object plugin/scripts/throughput-ab.ts` 相等的读数（证明是被判读，不是「未评估」）。
- [ ] AC2（分子无可修来源，枚举且先打印前 3 条）用一条可复跑脚本枚举窗口内全部 `from===\"done\" && to!==\"done\"` 与 `→needs-human` 事件：贴条数、actor 分布、最后一条时刻、以及修复落地时刻 `2026-12-15T14:30:25Z` 之后的条数（期望 done→non-done = 0；needs-human = 1，且该任务仍 parked 未进 landed 集），并证明回归分子唯一的未落地承载者是合成 id `GRANDCHILD-REVERTED`。
- [ ] AC3（稀释算术可复算）用载体读数复算第（四）节的四个所需量（回归 N≥167、人工 N≥143、首轮 k≥28、P95 n≥160），每项给出算式与代入值；若读取时窗口已推进，贴新读数与差值，⛔ 不把立案读数写死当判据。
- [ ] AC4（人的裁定，四选一）由人在第（六）节四选一（等稀释 / 重锚窗口 / 修正回归口径 / supersede AC-973）并写明理由；该行只能由人写入（待外部）。

## DoD

- [ ] AC1–AC3 的读数在立案时已逐字记录且可复跑；本任务对 AC-973 的 criterion、阈值、候选臂窗口与回归口径 `git diff` 零 hunk。
- [ ] AC4 的裁定写入本文后，若指向代码/口径实现，**另立任务**承接；⛔ 不在本条内实现，⛔ 不以「等稀释」冒充 done。
- [ ] 在裁定之前，本任务保持 `needs-human`：不派 worker、不宣称 AC-973 已修好、不改判据换绿。

## Touches

- tasks/gap-goal918-guardrail-dilution-needs-window-ruling.md

## Needs-Human

**为什么是 needs-human**：四条护栏的分子在 `2026-12-15T14:30:25Z` 写侧修复之后已没有可修的来源（回归分子结构上不可增长；人工分子只可能由人对 2 个 parked needs-human 任务的动作改变），剩下的红是固定候选臂窗口里的历史事件稀释问题。任何能把它更早变绿的动作 —— 移动窗口 / `changeAnchor`、在读侧改回归口径、放宽阈值、supersede —— 都是**验收语义**决策，不是 worker 可执行的修复。人 2026-12-12 已否决「按原因拆分护栏」（降低验收强度），因此这里必须回到人，而不是由执行者改写判据。
