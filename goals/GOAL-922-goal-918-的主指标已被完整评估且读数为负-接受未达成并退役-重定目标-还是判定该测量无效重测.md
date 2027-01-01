---
id: GOAL-922
title: GOAL-918 的主指标已被完整评估且读数为负：接受未达成并退役/重定目标，还是判定该测量无效重测
status: draft
kind: goal
origin: >-
  【要裁定什么】The main-metric carrier now evaluates fully and reads not-achieved
  (AC-968: improvement CI lower bound not > 0; AC-974: point estimate -37.62% vs
  the goal's own +10% exit condition; AC-975: improvement absent inside every
  complexity stratum; AC-973: guardrails breached while its record says
  achieved). Which disposition does GOAL-918 take?

  【选项与代价】(a) Accept not-achieved and retire or re-scope GOAL-918 — closes the
  throughput objective negative, stops AC-968/974/975 failing forever, and keeps
  the measurement machinery that was built. (b) Rule the A/B measurement invalid
  and re-measure — costs another full carrier window, and the ruling must name
  WHY it is invalid (capacity parity was already declared comparable under
  AC-983), otherwise it re-reads the same sign. (c) Redefine the exit condition
  — the cheapest wording change, but AC-975 shows the improvement is absent in
  every complexity bucket, so a redefined honest bar is not reachable by this
  candidate either.

  【实测依据】goalOutcomeDisposition.carrierAction =
  "escalate-needs-human"（meta-driver 机械采集于 2026-12-19T11:31:43Z）

  【为什么不能机械决定】goalOutcomeDisposition (carrier read 2026-12-19T11:28:50.796Z)
  records carrierAction=escalate-needs-human, verdict=not-achieved,
  goalStatus=active, notMet=[AC-968,AC-974,AC-975],
  contradictedAchieved=[AC-973], three guardrail violations — and its own reason
  states that re-measuring the same carrier cannot turn a negative conclusion
  positive (re-scope / retire / rule invalid are the human's). Draft GOAL-919
  (ageDays 6.45) asked the window/floor question while the window was
  UNEVALUABLE, so it does not settle a measured negative; a machine must not
  pick retire-vs-remeasure because that changes the program objective.

  【怎么关闭】认可某个选项 ⇒ goal-store write <id> --status active；否决 ⇒ 保持 draft 或标
  superseded。
subjectGoal: GOAL-918
---
## 当前裁定（2027-01-02）：采纳 (d) = 3 + 4 组合

**3**：以「这条主指标不可用作退出判据」为由**退役该度量**——不是判 GOAL-918 无效，也不是判它达成，而是判
「完整验收后 landed tasks/h」这一维**在现有设计与现有载体上不具备退出判据的资格**。
**4**：把**供给侧**作为**新目标单独立案**（另立 GOAL；⛔ 本记录不创建它，见「需求 4」节）。

本记录**仍为 `draft`**，原因不是没裁定，而是两件独立事实：
- 「认可某选项 ⇒ active」这一步要占 1 个 active slot，而 `.quay/config.yml` 的 `goals.cap: 5` 当前正好被
  GOAL-918/920/927/932/933 占满（5/5）⇒ 激活会被上限闸拒绝（GOAL-930 出生即遇到同一条闸，见其「状态说明」）。
- 裁定之后的落地工作是**两件彼此独立的另案**（见下文 3 / 4 两节），本记录不替它们承诺实施。

⛔ 本记录**不改** GOAL-918 的 `## 退出条件`、**不改**任何 AC 的 status/criterion/阈值/读数、**不创建**新 goal、
**不动**任何生产配置。负结果一律不得改写为成功。

---

## 为什么这条度量不可用作退出判据

不是"结果不好看所以不用"，是**两处结构性缺陷使它对 GOAL-918 那批改动缺乏检定力**（硬规则 4 推论三/四）。
两条都是可复读的载体读数，不是论证。

### 读数一：anchor 污染 —— 两臂根本不是「改前 / 改后」

- `changeAnchor = 2026-12-07T02:06:01Z`（`e61f18fe985878dd5b52f6ef8e3adedb0e34c676`，任务
  `gap-meta-routinewatchdogms`，`goal_ac: AC-951`——**不在实验集合 AC-957..AC-966 之内**）。
- 该 anchor 比**第一条实验落地**早 **94.216h**；且被冻结基线夹住（`clampedByBaseline: true`，
  `changeAnchorPrecedesBaseline: true`）。
- **10 次 GOAL-918 落地，10/10 全部落在冻结基线窗口内**（窗口 2026-12-09T17:00:00Z → 2026-12-12T17:00:00Z；
  实际落地分布 2026-12-11T00:19:53Z（AC-957）→ 2026-12-12T07:18:23Z（AC-966））。
- ⇒ **「基线臂」里已经包含全部改动落地。** 两臂实际是「改动密集期 vs 其后的摊薄期」，不是
  treated / untreated；anchor 又只锚到一个实验集合之外的任务，结构上无法回答「自这些改动起」。
- 出处：`docs/analysis/goal918-exposure-manifest.json`（T1，`OPT-EXPOSURE-AUDIT`），
  生成器 `scripts/analysis/goal918-exposure-audit.mjs`，重算 `node scripts/analysis/goal918-exposure-audit.mjs --check`。

### 读数二：供给侧受限 —— 速度侧的改动动不了这个量

3 个项目合计 **807.152 idle slot-hours**，其构成：

| 类别 | slot-hours | 占比 |
|---|---|---|
| `no-ready-candidate` | 429.953 | **53.3%** |
| `depends-on` | 290.136 | **35.9%** |
| `touches` | 55.717 | 6.9% |
| `unknown` | 30.453 | 3.8% |
| **`poll-wait`** | **0.536** | **0.07%** |
| `selector` | 0.356 | 0.04% |

quay 自身：`cap 5`、idle **209.737 slot-hours（占 cap 73.5%）**、平均占用 **1.323**、dispatch 0.875/h。

- ⇒ 空闲的 **89%（53.3% + 35.9%）是「没活可派」，不是「派得不快」**；轮询等待只占 0.07%。
- ⇒ 在 supply-bound 条件下，`landed tasks/h` 对**执行速度**类改动**结构性不敏感**：GOAL-918 的九项优化
  即使全部生效，也无法把这个量抬上去。**一个在供给受限下测不出效应的指标，不足以充当这批改动的退出判据。**
- 出处：`docs/analysis/goal918-ready-supply.json`（T3，`READY-SUPPLY-PROFILE`，与 AC-958 同一 `buildProjectProfile`），
  重算 `node scripts/analysis/goal918-ready-supply.mjs --check`。

### 这两条读数各否掉什么、不否掉什么

| | 结论 |
|---|---|
| **否掉** | 「点估计 −28.71% 证明 GOAL-918 的改动使吞吐变差」——anchor 污染使"基线"含 treated，无 untreated 对照 |
| **否掉** | 「测出 0 效应 ⇒ 优化无效」——供给受限下该指标本就不该有效应；且暴露审计显示 4 项特性生产暴露为 0、3 项 `unknown`，未执行过的改动无从产生效应 |
| **不否掉** | 「在声明的口径下，退出条件未被证明」——这是 AC-968/974/975 的原话，为真，**保留** |
| **不否掉** | 分面调查的方法与读数本身（T1–T8 九份 artifact 照旧有效、可复算） |

---

## 需求 3：退役度量（是退役**度量**，不是退役目标）

含义与边界：

- **退役的**：「完整验收后 landed tasks/h（+10% 且逐复杂度分层成立）」这一维作为 GOAL-918 的**退出判据**。
- **保留的**：GOAL-918 已达成的建树 AC（AC-957..AC-966，10/10 achieved）与其产物；已落地且无回归证据的机制
  （T2/T4/T7/T8 的代码）；九份分面 artifact 与汇总报告；AC-968/974/975 的**历史读数与状态原样不动**。
- **不等同于**：判 GOAL-918 达成、判 GOAL-918 失败、清空负结果。退役度量之后 GOAL-918 **没有可用的主指标退出条件**，
  因此它既不能被自动判 achieved，也不应继续被自动判 not-achieved 而反复升级。
- **落地方式（另案，不在本记录）**：GOAL-918 的 `## 退出条件` 需由人改写成不含该主指标的形态，或转 `maintain` 记账；
  AC-968/974/975 各自的 `superseded` / `retired` 处置需在 GOAL-918 记录与这三条 AC 上分别落，
  ⛔ 本记录不代它们做这件事（`retired` / `superseded` 只能由人裁定）。

## 需求 4：供给侧作为新目标单独立案

本记录**只声明要立案什么，不创建它**。新 GOAL 立案时应携带（供立案时逐条兑现）：

1. **命题**：执行吞吐的约束在**供给**（可派任务到达率 + 依赖资格），不在执行速度；检验「提高可派供给 / 放宽或
   加速依赖资格」能否提高 landed tasks/h。
2. **主指标**：⛔ **不得**再单独使用 `landed tasks/h` 作退出判据（同一条 anchor 与 supply-bound 缺陷）；须选
   能**归因到供给改动**的量，并要求 treated/untreated 分离成立（并发或 switchback 臂，而非前/后窗口配额）。
3. **前置**：T3 的 **30.453 slot-hours `unknown` 残余必须先解决**（在把余下空闲归因给任何类别之前）；
   `poolDepth` 读的是 driver 每轮的 `pool`（已过资格谓词），不是「ready 状态任务数」，这条口径也要先钉死。
4. **护栏**：放宽依赖/资格会降低落地质量，须同步设计护栏（不得只测吞吐）。
5. **配额**：`goals.cap: 5` 现 5/5 满 ⇒ 新 GOAL 立案前必须先腾 slot（否则会被上限闸拒绝）。
6. **不做**：本记录不创建 GOAL、不占 slot、不改任何生产配置、不停任何 driver。

---

## 历史：2026-12-20 用户裁定（逐字保留，不改）

用户明确：**不整体回退 GOAL-918**。不选 (a) retire/re-scope，不选 (b) 判定测量无效重测，也不选 (c) 改阈值；保持 GOAL-918 active，先做分面调查（GOAL-918 下的 T1–T9：`gap-opt-exposure-audit`、`gap-fanin-longitudinal`、`gap-ready-supply-profile`、`gap-suite-resource-profile`、`gap-early-gate-net-benefit`、`gap-meta-cost-decomposition`、`gap-resource-gate-impact`、`gap-prompt-selector-realworld`、`gap-opt-synthesis-recommendations`），调查完成后形成具体调整建议。建议实施需用户后续授权；不切换生产配置、不整体回退、不停其他 goals/drivers。

GOAL-922 仍为 **draft**：本裁定不是对原三选项的接受，而是新增的 **(d) 分面调查路径**；AC-999 仍按 GOAL-922 离开 draft 才为真。既有 AC-968/973/974/975 的状态、阈值和读数一律不变；负结果不得改写为成功。

## 历史：2026-12-19 立案时的三个原选项（已被 (d) 取代，保留为记录）

- (a) 接受 not-achieved 并 retire / re-scope GOAL-918；
- (b) 判定该 A/B 测量无效并重测（须说明 **为什么** 无效，否则会重读出同一符号）；
- (c) 改退出条件（但 AC-975 显示每个复杂度桶内都没有改进，重定一个诚实的门槛同样够不着）。

## 退出条件

认可某个选项 ⇒ `goal-store write <id> --status active`；否决 ⇒ 保持 draft 或标 superseded。

☞ 本记录当前：**裁定已作出（见首节 3+4）**，但 status 仍 `draft` —— 「认可」这一步的 active slot 现被 5/5 占满，
且落地已明确拆成两件独立另案（退役度量的落点在 GOAL-918 记录上；新目标另立）。**是否把本记录本身转 `active`，
由人决定；本记录不自行转。**
