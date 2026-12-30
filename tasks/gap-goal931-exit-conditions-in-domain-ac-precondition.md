---
id: gap-goal931-exit-conditions-in-domain-ac-precondition
title: GOAL-931 充分性 insufficient（在域 AC 0 条）跨 judge+look 周期未变：八条 AC 全 draft 且 8/8
  判据载体在主干树中不解析 ⇒ 提 option (b) 改退出条件两处（可判定性前置 + PEC-013 验收执行面），⛔ 不新增 AC、⛔ 不降证据门槛
status: superseded
labels:
  - gap
  - goal-sufficiency
  - superseded-by-fact
parent: null
children: []
extra:
  schema: execution
---
**type:** proposal

## Proposal

**结论｜本任务提 option (b)：改 GOAL-931 正文 `## 退出条件` 两处文本（HUNK 1 追加「可判定性前置」段、HUNK 2 改写第二分句的验收执行面）。⛔ 不新增 AC、⛔ 不激活/退役任何 AC、⛔ 不改任何 AC 的 criterion/expect、⛔ 不降本 Goal 的证据门槛、⛔ 不写 goal store（goals/*.md 只能由人写入）。**

### 一、本任务生成轮当场取的读数（不是推断）

（1）**裁决与耗时**：`.quay/goal-round.jsonl` 的 round 27（run_id=gl-prod-anchor，ts=2026-12-28T06:56:48.226Z）逐字

```
FACT goal-sufficiency => {"sufficiency":{"goal":"GOAL-931","verdict":"insufficient"}}
phases: {"name":"sufficiency","durationMs":1}
```

sufficiency 相位 1 ms ⇒ **语义判官从未被调用**，裁决由机械层直接产出。round 26（06:33:26Z）的同名 fact 逐字相同。

（2）**在域 AC 计数（枚举，不是布尔）**：goals/ 中 goal: GOAL-931 的 AC 记录 8 条（AC-1088..AC-1095），status 分布 {draft: 8}。按 plugin/scripts/goal-driver.ts:633 的 inScopeAcsOf 口径（status ∈ {active, achieved, needs-human}）⇒ **在域 0 条**。

（3）**为什么 8 条全是 draft**：用 Core 的同一份判定器 judgeCriterionCapability 逐条实跑（root = 本仓主检出；8 条同形，逐条点名缺失载体）：

```
AC-1088 | not-evaluated | criterion-capability-unevaluable | uncertifiable-executed-artifact: scripts/analysis/pec-001-boundary-audit.mjs
AC-1089 | not-evaluated | criterion-capability-unevaluable | uncertifiable-executed-artifact: scripts/analysis/pec-002-graph-contract.mjs
AC-1090 | not-evaluated | criterion-capability-unevaluable | uncertifiable-executed-artifact: scripts/analysis/pec-003-005-graph-history.mjs
AC-1091 | not-evaluated | criterion-capability-unevaluable | uncertifiable-executed-artifact: scripts/analysis/pec-006-007-residual-decision.mjs
AC-1092 | not-evaluated | criterion-capability-unevaluable | uncertifiable-executed-artifact: scripts/analysis/pec-008-009-projection-scale.mjs
AC-1093 | not-evaluated | criterion-capability-unevaluable | uncertifiable-executed-artifact: scripts/analysis/pec-010-handoff.mjs
AC-1094 | not-evaluated | criterion-capability-unevaluable | uncertifiable-executed-artifact: scripts/analysis/pec-011-012-agent-decision.mjs
AC-1095 | not-evaluated | criterion-capability-unevaluable | uncertifiable-executed-artifact: scripts/analysis/pec-013-multiproject-acceptance.mjs
```

即：8 条 AC 的 criterion 各自执行一个**由对应 PEC 任务才创建**的 scripts/analysis/pec-*.mjs；该文件落地主干之前，判据能力无法认证 ⇒ goal-store 的能力闸拒绝 draft→active（packages/quay/src/core/criterion-capability.ts 第 3 轴 uncertifiable-executed-artifact）。

（4）**负控制（本判定不是恒假）**：同一条 criterion、同一个判定器，只把 root 换成已产出该载体的 worktree：

```
/data/home/yale/work/quay                     => not-evaluated  criterion-capability-unevaluable
/data/home/yale/work/quay-worktrees/PEC-001   => read-only      null
```

⇒ 判定器会翻面；not-evaluated 确实在说「载体缺席」，不是「仪器坏了」（硬规则 4 推论二）。

（5）**下游供给（枚举）**：tasks/ 中 goal_ac ∈ {AC-1088..AC-1095} 的任务 13 条（PEC-001..PEC-013），status 分布 {ready: 1, todo: 12}。⇒ 载体不是「没人做」，是「还没轮到」；这正是本裁决会在窗口期原样复读的原因。

### 二、逐字引用：当前未被覆盖的是哪一句

GOAL-931 正文 `## 退出条件` 全文逐字：

> AC-1088..AC-1095 全部有真实证据并通过对应 gate；PEC-013 的多项目浏览器验收完成。

未被覆盖的是**第一分句把它当作度量、而该度量在当前状态下不存在**，以及**第二分句没有说验收在哪个界面跑**：

- **G1（可判定性）**：「AC-1088..AC-1095 … 通过对应 gate」把「8 条 AC 的 gate 结果」当成退出度量。但 gate 只对在域 AC 运行，而在域判定排除 draft；8 条此刻全 draft ⇒ 在域投影恒空 ⇒ 该度量在当前状态下结构性不存在。退出条件里没有一句话说这个窗口期该怎么读，于是同一个 insufficient 每轮原样复读，而它在读法上与「覆盖真的不够」同形——⛔ 正是硬规则 3b 记下的形态。
- **G2（验收执行面未指定）**：「PEC-013 的多项目浏览器验收完成」没有说这次验收由哪个界面执行。Goal 正文已把 ClaudeCodeUI 侧划出去（「ClaudeCodeUI 侧实现由其在自身 repo 建任务、自行触发和验收」「Fast 不等待 Foundation」），但这句按字面可读成「要 ClaudeCodeUI 自己的 UI 证明那条证据链」——那就把另一个项目的交付品变成了本 Goal 的退出条件，超出本 Goal 的权限。

### 三、为什么现有 AC 集合覆盖不了它

- 8 条 AC 的 expect 逐条读下来，覆盖的是 Goal 正文「长期 AC」1–8 的**内容**（证据分型 mechanical/model/proposed、unknown/coverage 独立取值、稳定主题 ID 与 merge/split、done≠accepted、千级规模可测量、真实生产集成、缺失关系不编造）。它们**没有一条**判「这 8 条本身何时进入在域集合」，也没有一条判「PEC-013 的验收在哪一个界面跑」。
- 这不是「8 条写得不够细」：把任何一条 expect 写得更细，都不会让它在载体落地前变成在域 AC——在域是 status 的函数，不是 expect 的函数。所以 G1/G2 是**定义层**的缺口，只能由 Goal 正文承接。

### 四、为什么本提案覆盖它（两处 hunk 全文，建议逐字追加/替换）

**HUNK 1 —— 追加到 `## 退出条件` 末尾：**

```
**可判定性前置（reachability precondition）**：本 Goal 的退出只用「在域 AC 的 gate 结果」度量；在域 = status ∈ {active, achieved, needs-human}，draft 不在域。AC-1088..AC-1095 的 criterion 各执行一个由对应 PEC 任务创建的判据载体，载体落地前这些 AC 只能停在 draft，在域投影为空。因此**在至少一条 AC 进入在域之前，充分性读数 insufficient 一律读作「尚不可判定」，不读作「覆盖不足」**；该窗口由「任一判据载体落地 ⇒ 分诊判 activate ⇒ 写入 active」结束，此后出现的 insufficient 才表示覆盖本身不成立，才需要改 AC 集合或本段。
```

**HUNK 2 —— 把第二分句改为：**

```
PEC-013 的多项目浏览器验收完成：验收由 Quay 侧执行（Quay serve，或按 PEC-010 交接契约驱动的最小消费端），使用 plantuml-js、ClaudeCodeUI、Quay 三个项目的真实数据；ClaudeCodeUI 侧界面实现与其验收归属 ClaudeCodeUI 自身 repo 的任务，不计入本 Goal 的退出条件，其未落地时该维度显式记为 not-evaluated（外部），不得读作通过。
```

HUNK 2 **是证据口径变更**（把 ClaudeCodeUI 维度从隐含的退出要求改为显式 not-evaluated 外部），只有人能定；人若不采纳，只落 HUNK 1 即可——两处 hunk 相互独立。

### 五、被否决的 option (a)，及其实测反证

option (a)（新增一条 AC）在此**机械上无效**：新 AC 同样以 draft 落盘；在域判定排除 draft；所以新增 AC 不会改变「在域 AC 集合为空」，裁决仍是 insufficient（plugin/scripts/goal-sufficiency-judge.ts 的 `if (inScopeAcs.length === 0) return "insufficient"` 在调用语义判官之前返回）。要让它进在域，同样得等它自己的判据载体落地——而这件事 PEC-001 已经在做（读数（4）证明：同一条 criterion 在其 worktree 中已判 read-only）。新增一条只会把同一个条件多写一遍，不增加任何测量。

⛔ 也不采用「拿一条既存的无关 checker 当 criterion 凑在域数」——那是拿判据刷数，不是测量（硬规则 4 推论三：要读的量必须读生产载体）。

### 六、诚实边界：本提案不会自己改变裁决

本提案是文本修订，**不会**把 insufficient 变成 covered/not-evaluated：机械层只看在域集合是否为空。裁决真正翻面的触发是**任一判据载体落地主干**（读数（4）的负控制就是它的读数）。本提案买到的是另外三件：① 让每轮复读的 insufficient 有一个写明了的读法，不再与「覆盖不足」同形；② 把 PEC-013 的验收执行面钉死，避免把另一个项目的交付品当成自己的退出条件；③ 让下一个看到这个裁决的人不必重做上面这套测量。

<!-- dedup-ref -->
去重/粒度决定：mechanism 查重命中 gap-goal926-draft-ac-set-invisible-to-sufficiency-judge（同一机制「draft AC 集合对充分性判官不可见」的早期实例，已 superseded），本任务不是它的重复而是它的后继读数：那一轮止步于文字提议，本轮带 8/8 载体实测与负控制。task-granularity-advice 对 draft Touches 报 peers=[] mentions=[] ⇒ separate（无同伴可并）。

## AC

- [ ] AC1（待外部）：人 yale 在本任务 Resolution 区记录裁定——采纳 HUNK 1 / HUNK 2 / 两者 / 都不采纳，并附一句理由；这一行只能由人 yale 写入（待外部）
- [ ] AC2（待外部）：若采纳，goals/GOAL-931-interactive-project-evolution-cockpit-foundation-track-quay.md 的 `## 退出条件` 节逐字包含所采纳的 hunk 文本，且该节仍非空（hasExitConditions 判 true），以 `grep -F` 对采纳句子的逐字命中为证；只能由人 yale 写入（待外部）

## DoD

- 人裁定记录在案（Resolution 区，逐字）；采纳则 `## 退出条件` 的新正文在 goals/ 里可逐字 grep 到——「任务里写了提案」不算落地（DIR-026 Reading A）。
- 本任务不写 goal store、不改任何 AC 的 criterion/expect、不激活或退役任何 AC；`git diff` 对 goals/ 的改动为 0 行（人写入的那次提交除外）。
- 落地后取一次真实读数（下一轮 goal-driver 的 goal-sufficiency fact）并写进 Resolution：写明裁决是否改变；若未改变，须写明「改变它的是载体落地而非本文本」这一结论的读数来源。

## Touches

- goals/GOAL-931-interactive-project-evolution-cockpit-foundation-track-quay.md
- tasks/gap-goal931-exit-conditions-in-domain-ac-precondition.md

## Needs-Human

阻碍原因：GOAL-931 充分性 insufficient：在域 AC 集合为空

需要人裁定的两件事：① HUNK 1 采不采纳（这是读法澄清，不改证据门槛）；② HUNK 2 采不采纳（它把 ClaudeCodeUI 维度从隐含的退出要求改为显式 not-evaluated 外部，**是**证据口径变更，只有人能定）。

## Resolution — 2026-12-30 superseded by fact（已由事件越过；不是被驳回）

- `goals/GOAL-931-interactive-project-evolution-cockpit-foundation-track-quay.md` 的 `status` = **achieved**（`statusLog` 记 `2026-12-28T19:00:44.544Z`，`from: active`）。
- GOAL-931 的 AC 记录 **9 条全部 `achieved`**（AC-1088..AC-1096），按 `inScopeAcsOf` 口径在域 9 条 ⇒ 本任务 HUNK 1 自述的「在域 AC 0 条」窗口，已按它自己的措辞结束（「该窗口由『任一判据载体落地 ⇒ 分诊判 activate ⇒ 写入 active』结束」），此后不存在「尚不可判定」的读法需求。
- AC-1095（PEC-013 多项目浏览器验收）已 `achieved`；其判据 2026-12-30 复跑 `summary: arms=10 pass=10 fail=0`、`verdict: pass (exit 0)`，含 12 张非空白截图与 plantuml-js / ClaudeCodeUI / Quay 三项目真实数据、`liveHashMatch=true` ⇒ 本任务 HUNK 2 要钉的「验收执行面」已由 AC-1095 的 `expect` 逐字钉住（Quay 侧执行、真实项目数据、截图与交互轨迹保留），无需改 GOAL 正文。
- 人 2026-12-30 裁定：**GOAL-931 正文一行都不改**（目标已 achieved，没有循环在消费这段文本）。
⇒ 本任务无残余裁定需求；置 `superseded`，标签加 `superseded-by-fact`。同轮 `gap-goal931-pec013-exit-clause-in-scope-carrier` 一并 superseded。
