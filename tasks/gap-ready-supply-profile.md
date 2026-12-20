---
id: gap-ready-supply-profile
title: P0 READY-SUPPLY-PROFILE：idle slot-hours 分解与 ready 供给/并发匹配
status: ready
labels:
  - gap
  - investigation
parent: null
children: []
extra:
  goal: GOAL-918
  priority: P0
  schema: execution
depends_on:
  - gap-opt-exposure-audit
goal_ac: AC-958
---
## Proposal

AC-958 只给出了 slot 释放→派发的分解；缺少把 idle slot-hours 按「依赖未就绪 / no-ready / Touches 冲突 / Selector / poll」重新分解、并与 ready queue 深度、依赖图宽度、项目/任务分层和并发资源匹配的复核。AC-958 旧窗口 quay 187.56 idle slot-hours（148.15 deps、20.42 no ready、18.26 Touches、poll 0.13h）是待复核读数，不是定论。

<!-- dedup-ref --> 已有 `gap-dispatch-gap-slot-to-dispatch`（AC-958）、`gap-ac69-suite-slot-full-should-queue-not-wait`、`gap-closure-detection-reads-symbols-not-checkboxes` 与 GOAL-921 的 ready-pool 任务/AC-995/996/1000；本任务不重复实现 ready-pool，只补供给画像与旧读数复核。

## Plan

1. 以 T1 manifest 为窗口锚；从 `ready-pool-check` 输出、worker-round/outcome、goal-round、task store frontmatter、`Touches` 解析读取 idle slot-hours。
2. 分解：依赖未就绪、no-ready、Touches 冲突、Selector 无有效选择、poll 等待；统计 slot-hours、占比、n、P50/P95；按项目/任务类型/复杂度分层。
3. 复核 AC-958 旧窗口 quay 187.56 / 148.15 / 20.42 / 18.26 / 0.13h；口径不一致时并列新旧读数并说明差异。
4. 产出 `docs/analysis/goal918-ready-supply.json`；`scripts/analysis/goal918-ready-supply.mjs --check` 校验分解项、单位、覆盖、时区、unknown。

## Acceptance Criteria

- [x] `node scripts/analysis/goal918-ready-supply.mjs --check` exit 0；JSON 含按原因分解的 slot-hours、n、P50/P95、分母/单位、项目/任务分层、UTC+8/UTC、缺失覆盖。
  - 实测 2026-12-20（worktree `/home/yale/work/quay-worktrees/gap-ready-supply-profile`）：`node scripts/analysis/goal918-ready-supply.mjs --check` exit 0 → `PASS on the in-repo readings (3 projects, 9 classes, legacy …)`；同一命令如实打印 1 条 `NOT-EVALUATED`（无 `--project` 时不冒充重读载体）。强臂 `node --experimental-strip-types … --check --project quay=… --project claudecodeui=… --project meta-cc=…` exit 0 → `every reading was re-read on the live carriers`（重跑 8 次 `buildProjectProfile` 后逐项 diff slot-hours / 分层 / 交叉表 / legacy）。
  - 覆盖面逐项：`supply.byProject[].byClass` 9 类全列（未出现的类记 0，不省略）；`n` 分两口径（`dispatchN` = 含该类的 dispatch 样本数，`concurrency.idleRounds` = slot-hours 积分的 worker-round 区间数，定义写明不混用）；`P50/P95` = 该类每次 dispatch 的秒数分位；`denominators`（maxSlotHours = cap × coveredHours、share 分母 = 同项目总 idle slot-hours）与 `units` 逐条；`strata.byTaskType`（labels 排序拼接）与 `strata.byComplexity`（Touches 条目数 1-3 / 4-8 / >8，即 AC-958 Proposal 自己的桶）；三个 window 各带 `utc` 与 `utc8` 两种渲染；缺失覆盖在 `windows.anchor.byProject[].coverage`（quay `head-missing`，`missingHeadHours=137.637`）。
  - 负臂 8 条逐个 exit 1，每次后 artifact sha256 逐字节还原（`sha256sum -c` OK）：删一个 class key → `byClass keys … ≠ vocabulary`；改 legacyValue → `≠ dispatch-gap-72h.json=309.43`；把 quay 的 `unknown` 改 `reproduced` → `reproduced without the carrier covering the legacy window start`；finding 改 `conclusion` → `every initial finding must stay hypothesis`；移动 anchor → `hours 72 ≠ (end−start)=71`；改 UTC+8 渲染 → `≠ UTC+08:00`；改 crossTab 计数 → `rounds sum to 1992 ≠ rounds=1991`；删整个 poolDepth 块 → `missing poolDepth`。
- [x] AC-958 旧窗口读数被逐项复核；无法复现的项标 `unknown`，不改写旧记录。
  - 复核对象是 `docs/analysis/dispatch-gap-72h.json` 本身（逐字读，未改写），窗口 2026-12-08T00:30Z..2026-12-11T00:30Z（从该 artifact 的 `window` 读，不硬编码）；每个项目 10 个指标（totalSlotHours + 9 类），共 30 项，逐项状态见 `legacyAc958Reverification.byProject[].metrics`。
  - `claudecodeui` 10/10 `reproduced`（309.43 / depends-on 207.917 / no-ready 78.585 / touches 22.775 / selector 0.079 / unknown 0.074 …全部同值）；`meta-cc` 10/10 `reproduced`（358.852 / no-ready 358.797 / unknown 0.054 …）。
  - `quay` 10/10 `unknown`：`.quay/worker-round.jsonl` 现首条记录 2026-12-15T10:38:13Z，晚于旧窗口结束 2026-12-11T00:30Z（载体已被轮转）⇒ 无法重算；旧值原样保留在 `legacyValue`（187.558 / depends-on 148.151 / no-ready 20.422 / touches 18.261 / selector 0.411 / poll-wait 0.133 / unknown 0.181），每项带 reason，⛔ 不写 0、不猜、不改写。任务体引用的 2 位小数（187.56 / 148.15 / 20.42 / 18.26 / 0.13）逐项与 artifact 的 2 位渲染一致（`taskBodyQuoted[*].agrees=true`）。

## DoD

- [x] 能回答「idle slot-hours 主要卡在哪一层、供给速度与并发资源是否匹配」；给出分母与单位。
  - 主要卡在 supply 层，且不是 50s poll：measured 窗口 2026-12-15T12:00Z..2026-12-18T12:00Z（UTC，72h；已扣 driver 停机 ⇒ coveredHours 57.047 / 69.249 / 62.061h）。三项目合计 idle **807.152** worker-slot-hours，分母 cap × coveredHours = **941.785**（85.7%）：no-ready-candidate 429.953（53.3%）、depends-on 290.136（35.9%）、touches 55.717（6.9%）、unknown 30.453（3.8%）、poll-wait 0.536（**0.07%**）、selector 0.356（0.04%）。单位/分母写在 `units`、`denominators` 与每个 `concurrency` 块。
  - 并发 vs 供给（driver 自己的每轮读数 `pool` × `cap − in_flight`，`poolDepth.crossTab`）：quay 83.0% 轮次「有空闲 slot 且 pool=0」、16.2%「有空闲且有可派候选」、0.9%「候选在满容量后排队」；claudecodeui 85.7% / 14.1% / 0.2%；meta-cc 99.8% / 0.2% / 0%。⇒ 并发资源不是绑定约束，供给速度才是。
  - 供给速度分层（measured）：quay 63 次派发、0.875/h，按 Touches 复杂度 P50 gap 5.4k s（1-3，n=19）/ 3.7k s（4-8，n=25）/ 3.2k s（>8，n=19），P95 55.7k / 45.9k / 42.5k s；claudecodeui 134 次、1.861/h（>8 桶 n=93，P50 2.8k s）；meta-cc 4 次、0.056/h（`insufficientSample`）。
- [x] 不改生产配置、不改阈值、不发起高负载实验；初步发现仅作待核对假设。
  - 本分支只新增 2 个文件（`scripts/analysis/goal918-ready-supply.mjs`、`docs/analysis/goal918-ready-supply.json`）；`drivers.yml` / `profiles.yml` / `.quay/config.yml` / `goals/*.md` / AC-958 历史 artifact 一律未动，未重跑 A/B，未启动任何 driver 或 worker。
  - `supply.findings` 三项全部 `status: "hypothesis"` 且各带 `needsVerification`；`methodLimits` 5 条写明测量边界（含状态事件载体为什么不能当 ready 队列用：143 个当前 `done` 的任务在该载体里没有 done 事件，事件派生的 ready 计数读 173 而 store 只有 18–21）。

## Touches

- scripts/analysis/goal918-ready-supply.mjs (new)
- docs/analysis/goal918-ready-supply.json (new)
- tasks/gap-ready-supply-profile.md

## Evidence

**产物（新增 2 个文件，可独立重跑）：**

- `scripts/analysis/goal918-ready-supply.mjs`：`--check`（仓内读数重推）/ `--rebuild`（live 载体重测）/ `--check --project id=root …`（最强臂：重跑测量并逐项 diff）。idle slot-hours 分解**不重写**：`--rebuild` import `plugin/scripts/dispatch-gap-profile.ts` 调它的 `buildProjectProfile`（AC-958 用同一个函数产出 `dispatch-gap-72h.json`），区间循环、`drivers.yml` cap 解析、分类与 Touches/依赖复核因此是同一份代码。
- `docs/analysis/goal918-ready-supply.json`：`windows`（T1 anchor + measured + legacyAc958，每个都 UTC/UTC+8 双渲染）、`supply`（byClass / strata / poolDepth / concurrency / findings）、`legacyAc958Reverification`（30 项逐项）、`methodLimits`、`adr007`。

**方法（可被独立重跑的部分）：**

- 窗口锚：`windows.anchor` 逐字取自 `docs/analysis/goal918-exposure-manifest.json#windows.baselineFrozen`（2026-12-09T17:00Z..2026-12-12T17:00Z），`--check` 每次重读比对。
- measured 窗口是**字面常量**（不是从 live 载体推出来的）：载体增长时窗口不能漂，否则 artifact 不可复核；其 `why` 记录选择原因。
- idle slot-hours = Σ(cap − in_flight) × dt，dt 为到下一轮的间隔且上限 10 分钟；更长的间隔记为 driver 停机并排除（`downtimeHoursExcluded`），所以并发分母是 covered time 而非墙钟。
- `byClass` 的 slotHours/share 是时间加权（worker-round 区间），dispatchN/P50/P95 是 dispatch 样本口径；`definitions.nAndPercentiles` 与 `byClassDefinition` 都写明不混用。`definitions.classViews` 说明为什么某类可以 `slotHours=0` 而 `dispatchN>0`（`task-not-ready` / `pool-ineligible` 是 supply-gap 类，idle 分类器不会产出）。
- 分层：taskType = 已派发任务 frontmatter `labels` 排序拼接；complexity = 声明 `## Touches` 条目数，桶沿用 AC-958 Proposal 自己的 1-3 / 4-8 / >8。
- legacy 复核：对同一闭窗重跑 `buildProjectProfile`，逐指标与 `dispatch-gap-72h.json` 的读数比；载体起点晚于窗口 ⇒ `unknown`（带 reason），相等 ⇒ `reproduced`，不等 ⇒ `diverged`（并列两值与差异说明）。

**读数边界（`methodLimits`，不藏起来）：**

- `.quay/*.jsonl` 不记 root/进程树 ⇒ 任务 worktree 自己 scoped 门里的执行与生产执行无法区分（与 AC-958 artifact 同一限制）。
- Touches/依赖分类按**当前** task store 重判 ⇒ 旧窗口里被事后编辑过的任务可以改变 legacy 归因；这正是 `diverged` 状态暴露的东西。
- `poolDepth` 用的是 driver 每轮自己的 `pool`（过了资格谓词之后的可派候选），不是「多少任务处于 ready 状态」；后者在本仓库的状态事件载体上不可测（143 个 done 任务无 done 事件）。
- 轮转：`.quay/worker-round.jsonl` 已被轮转过一次（首条记录 2026-12-15T10:38Z），这是 quay 锚窗与旧窗都不可复现的直接原因。

## ADR-007 dark axis

该轴仍暗,理由:本任务只新增一个只读叶子仪器（scripts/analysis/*.mjs）与其 JSON 产物——它 import 既有 dispatch-gap-profile.ts / task-schema.ts / touches-orthogonality-check.ts，但没有任何模块 import 它（不入 plugin/scripts 的 L_D 闭包），不改生产路径；本轮未取 archguard 的 L_D/L_G 数值读数。
