---
id: gap-goal918-exit-conditions-combined-heading-unreadable
title: "GOAL-918 充分性 insufficient 跨整轮未变：退出条件实质已写下但挂在合并标题「## 统一指标与退出条件」下、机械层逐字读不到
  ⇒ 提案（选项 b）拆成逐字 ## 退出条件 + ## 统一指标"
status: superseded
labels:
  - gap
  - defect
  - goal-sufficiency
parent: null
children: []
extra:
  schema: execution
---
## Needs-Human

阻碍原因：GOAL-918 充分性 insufficient：正文缺非空 ## 退出条件 节

（这句是 `buildSufficiencyFollowupPrompt` 按机械分支逐字选定的 card-facing 摘要，描述的是机械层的读数。本提案第二节说明：退出条件的**实质**已经写下，只是挂在一个机械层读不到的合并标题下；处置是改正文标题结构，不是补写新要求。）

## Proposal

**这是一份提案，不直接改 goal store。** 提案类型 = 选项 (b)：把 GOAL-918 正文末尾的 `## 统一指标与退出条件` 一节拆成 `## 统一指标`（测量口径）与逐字 `## 退出条件`（三个可被 AC 集判定的终态条款）。本任务停在 `needs-human`，由人审阅批准后才作为工作执行；执行者只改 GOAL-918 的 `body`（⛔ 不改 title，⛔ 不改任何 GOAL/AC 的 status，⛔ 不改 AC-957..AC-966 的 criterion/expect）。

### 一、逐字引用：当前未被覆盖的部分

GOAL-918 的真实 body（`quay goal show GOAL-918 --json`，本会话读取，status=active）的二级标题依次为：`命题`、`范围`、`非目标`、`统一指标与退出条件` —— **没有任何一节的标题逐字等于 `退出条件`**。

退出条件的原文（逐字）：

> ## 统一指标与退出条件
>
> 主指标只计完整验收后 landed task/h，并按 changed-lines、Touches 数和 test tier 匹配复杂度。行为变更须点估计至少 +10%、bootstrap 95% CI 下界 >0；首次落地率下降不超过 2 个百分点，worker rounds/task P50/P95 不增加超过 5%，回归和人工干预每 landed task 均不增加超过 1 个百分点。AC-957..AC-966 全部由各自 runnable criterion 达成；没有证据支持的实验以 maintain 结束，不通过降低验收换绿。

**未被覆盖的部分 = 标题 `## 统一指标与退出条件` 下的整段文字**：它名义上是退出条件，但机械层一个字都读不到（读数见第二节）。

### 二、为什么现有 AC 集不覆盖它（以及为什么新增 AC 也修不了）

**机械层（确定性根因）**：`plugin/scripts/goal-driver.ts` 的 `exitConditionsText()` 用 `extractSections(body, "退出条件")` 取节；`extractSections()` 的正则要求标题**逐字以** `退出条件` 开头（`suffix = "[ \\t]*"`，且该函数注释逐字写明「⛔ 退出条件**不开**该项：`hasExitConditions` 是机械可证层」）。`## 统一指标与退出条件` 以 `统一指标与` 开头 ⇒ 读不到 ⇒ `hasExitConditions()` 返回 false ⇒ `goalSufficiencyVerdict()` 直接 `return "insufficient"`，**根本不读在域 AC**。

本会话实测（可复跑）：

```
$ node packages/quay/bin/quay.js goal show GOAL-918 --json > /tmp/goal918-probe/goal.json
$ node --no-warnings --experimental-strip-types /tmp/goal918-probe/probe.mjs
headings: ## 命题 / ## 范围 / ## 非目标 / ## 统一指标与退出条件
CURRENT verdict = insufficient
EXIT=1
```

⇒ 在域 10 条 AC（AC-957..AC-966）一条都没被读。这正是本提案选 (b) 而不是 (a) 的原因：**新增 AC 在结构上改不了这一层**（同一先例：`gap-goal909-exit-conditions-heading-unreadable`、`gap-goal906-add-exit-conditions`、`gap-goal907-add-exit-conditions`、`gap-goal908-add-exit-conditions`，均 done 且均由 (b) 修复）。

**第二层（拆好标题之后才浮现）**：退出条件里的数值判定线在 AC-957..AC-966 的 `criterion` 里不直接读，而逐字写在每条的 `expect`：`The task must retain full acceptance and the matched-complexity tasks/h plus first-landing/rework/regression/human-intervention guardrails stated in its body`。执行任务体确实逐字承载了这条判定线（`tasks/gap-exec-profile-72h-critical-path.md:21`、`tasks/gap-fleet-concurrency-resource-scan.md:24`、`tasks/gap-suite-parallel-shard-binding.md:24` 的「统一对照」段落）。所以本提案把退出条件写成这些 AC 已经能判的终态，而不是把判定线删掉或降级。

### 三、提案：要应用的文本修订（逐字）

把 `## 统一指标与退出条件` 整节替换为下面两节（`goal_write` MCP 的 `body` 整体替换；`quay goal write` 没有 `--body-file`）：

> ## 统一指标
>
> 主指标只计完整验收后 landed task/h，并按 changed-lines、Touches 数和 test tier 匹配复杂度。行为变更须点估计至少 +10%、bootstrap 95% CI 下界 >0；首次落地率下降不超过 2 个百分点，worker rounds/task P50/P95 不增加超过 5%，回归和人工干预每 landed task 均不增加超过 1 个百分点。
>
> ## 退出条件
>
> ① AC-957..AC-966 全部由各自的 runnable criterion 达成（status=achieved）。
> ② 每条产生生产行为变更的实验，其 linked task 的真实载体里带一份匹配复杂度的 A/B 读数，且该读数满足 `## 统一指标` 的判定线：accepted landed tasks/h 点估计 ≥ +10%、bootstrap 95% CI 下界 >0；首次落地率下降 ≤ 2 个百分点，worker rounds/task P50/P95 增幅 ≤ 5%，回归与人工干预每 landed task 增幅 ≤ 1 个百分点。（= AC-957..AC-966 的 expect 逐字要求的 matched-complexity tasks/h plus first-landing/rework/regression/human-intervention guardrails stated in its body。）
> ③ 没有证据支持的实验以 maintain 结束，并在其 linked task 的载体里记录 maintain 结论（未达判定线不得切换生产默认）；⛔ 不通过降低验收换绿——缺 artifact、把 not-evaluated 读数补成 0、或降级 suite 均为失败。

**不改动的部分**：`## 命题` / `## 范围` / `## 非目标` 三节逐字保留；title 逐字保留；五个数值阈值（+10%、bootstrap 95% CI 下界 >0、2 个百分点、5%、1 个百分点）全部逐字保留（从退出条件节移到 `## 统一指标`，并在退出条件 ② 里逐字再引用一次）。⛔ 这不是削弱：被移走的只有「一个机械层读不到的标题」，不是任何一条要求。

### 四、本会话实测（提案覆盖，可复跑）

真实 body 与「把第三节两节替换进真实 body」后的 body，各喂同一条生产判据（`goalSufficiencyVerdict`，`plugin/scripts/goal-driver.ts`）：

```
BEFORE(real body)          = insufficient
AFTER(proposed body)       = not-evaluated
NEGCTRL(body w/o exit sec) = insufficient     ← 负控制：谓词能取假
exit-section nonWs=500 clauses=3 lens=[58,320,122]
headings: 命题 | 范围 | 非目标 | 统一指标 | 退出条件
EXIT=0
```

⇒ 机械层从「从未读退出条件」变成「读到了、交给语义判官」。⛔ 本提案不代替语义判官的裁决；第三节的条款映射是让它有可判之物（每条退出条件都逐字落在某条 AC 的 criterion/expect 上），裁决仍由判官给出。

### 五、审阅者决策点（不属于本提案，留给人）

- 若人认为「总体 +10% / bootstrap CI」必须是 **goal 级**独立判据（而不是逐实验绑定），那是一次 (a) 型 AC 修订：新增一条 AC，criterion 直接读所有 landed 实验的 A/B 载体并对总体给 bootstrap CI。本提案不顺势改 AC，因为新增 AC 改不了机械层（第二节）。
- 若人认为 title 里的「分阶段实证优化」与退出条件措辞需一并调整，请在批准时一并写入；本提案不改 title（title 不造成 insufficient）。
- 应用时序：批准后先应用第三节的 body 替换；goal-driver 的下一轮收下 `not-evaluated` 并调用语义判官。

<!-- dedup-ref -->相关但不同：`gap-exec-profile-72h-critical-path`、`gap-dispatch-gap-slot-to-dispatch`、`gap-selector-fastpath-deterministic-replay` 等 10 条执行任务（`goal_ac: AC-957..AC-966`）只把**已有** AC 做出来，都不碰 AC 集合、退出条件文本或 `goals/`。全库 open 任务（todo/ready/needs-human）对 `GOAL-918` / `统一指标与退出条件` 的检索为零 ⇒ 本 goal 的退出条件/AC 改动此前无人提过。粒度：`task-granularity-advice.ts` 对本任务 Touches 返回 `peers: []`、`mentions: []`、`substantiveInputs: []` ⇒ 无合并候选，kept separate（独立验收：一条改 goal 正文，其余十条做实验）。

**不做什么**：不写 goal store（批准后才 apply）；不改任何 GOAL/AC 的 status、criterion、expect；不改代码或测试。

## AC

- [ ] AC1 机械充分性闸在真实 goal 载体上离开 `insufficient`：`node packages/quay/bin/quay.js goal show GOAL-918 --json 2>/dev/null | node --no-warnings --experimental-strip-types --input-type=module -e 'import { goalSufficiencyVerdict } from "./plugin/scripts/goal-driver.ts"; let s=""; for await (const c of process.stdin) s+=c; const g=JSON.parse(s); const acs=Array.from({length:10},(_,i)=>({id:"AC-"+(957+i)})); const v=goalSufficiencyVerdict(g,acs); console.log("verdict="+v); if (v==="insufficient") process.exit(1);'` 退出 0，stdout 为 `verdict=not-evaluated`（⛔ 不是 `verdict=insufficient`），并贴出 apply 前同一命令的 `verdict=insufficient` 读数。
- [ ] AC2 退出条件节逐字可被机械层读到且恰有 3 条编号条款：同一读数上断言 body 的 `## 退出条件` 节体非空白字符 > 40、`/^[①②③]/gm` 命中恰 3 行、节体含子串 `AC-957..AC-966`；退出 0 并打印 `nonWs=<n> clauses=3`。
- [ ] AC3 判据能取假（两次读数原样贴进 Resolution）：① 对**不含** `## 退出条件` 的合成 body（`"## 命题\n\nx"`）调用同一函数 ⇒ `insufficient`；② 对 AC1 读到的**真实** post-edit body 调用同一函数 ⇒ `not-evaluated`。
- [ ] AC4 数值判定线与 AC 承载点未被削弱：apply 后的 body 仍含逐字子串 `点估计至少 +10%`、`bootstrap 95% CI 下界 >0`、`2 个百分点`、`5%`、`1 个百分点`；且 AC-957..AC-966 的 `criterion`/`expect` 与 apply 前逐字节相同（apply 前后各取一次 sha256，两值相同）。
- [ ] AC5 只改 goal 文件、状态不动：apply 提交只含 `goals/GOAL-918-quay-execution-throughput-optimization-以完整验收后-landed-tasks-h.md` 一个文件；`quay goal show GOAL-918 --json` 的 `status` 仍为 `active`，`title` 与 `origin` 逐字节未变。

## DoD

在 landed 提交上，goal store 的真实载体（`quay goal show GOAL-918 --json` 读回，而不是只贴源码/文件片段）已带**逐字** `## 退出条件` 节（①–③），`goalSufficiencyVerdict(GOAL-918,[AC-957..AC-966])` 实跑读数为 `not-evaluated` 而不是 `insufficient`；`## 统一指标` 与退出条件 ② 仍逐字承载全部数值判定线，没有一条要求被删弱；`## 命题`/`## 范围`/`## 非目标`、title、origin、GOAL status 与 AC 文件均未改动。Resolution 贴出 AC1 的真实载体前后两次读数、AC3 的红/绿两次读数、AC4 的 sha256 与子串读数、AC5 的单文件 diff 证据。

## Touches

- goals/GOAL-918-quay-execution-throughput-optimization-以完整验收后-landed-tasks-h.md
- tasks/gap-goal918-exit-conditions-combined-heading-unreadable.md

⛔ 无测试文件、不新增 `plugin/scripts/*`：本任务的产品是提案文本与判据干跑读数，唯一改动是 goal 正文，故无源码测试文件可列（同族先例 `gap-goal917-codebuddy-host-declaration-uncovered`，同为 goal-sufficiency 提案任务）。
⛔ 本任务自身不写 goal store：`goals/*.md` 只在人批准后由执行者按第三节逐字应用。

## Dark Axis

该轴仍暗，理由：本任务只改 GOAL-918 的 body 文本（提案 b），不改变生产代码、延迟、并发或资源行为；无 L_D/L_G 轴读数可采。

## Evidence（立案轮读数，2026-12-11）

```
$ node packages/quay/bin/quay.js goal show GOAL-918 --json > /tmp/goal918-probe/goal.json
$ node --no-warnings --experimental-strip-types /tmp/goal918-probe/probe2.mjs
BEFORE(real body)          = insufficient
AFTER(proposed body)       = not-evaluated
NEGCTRL(body w/o exit sec) = insufficient
exit-section nonWs=500 clauses=3 lens=[58,320,122]
headings: 命题 | 范围 | 非目标 | 统一指标 | 退出条件

$ node --experimental-strip-types plugin/scripts/task-granularity-advice.ts \
    --touches "goals/GOAL-918-quay-execution-throughput-optimization-以完整验收后-landed-tasks-h.md" \
    --touches "tasks/gap-goal918-exit-conditions-combined-heading-unreadable.md" --json
peers: []   mentions: []   substantiveInputs: []
```


## Resolution（2026-12-12，人授权复核后放弃）

**判定：superseded —— 机械层已经修好，本提案的事实前提过期；未执行任何 goal store 写。**

- **合并标题现在能被机械层读到**：`plugin/scripts/goal-driver.ts` 已有 `headingCarriesSegment` / `isExitConditionsHeading`（commit `5b6d4b3a7`，2026-12-11 10:58:52 +0800）。
- **实测（body 仍是原来的合并标题）**：`goalSufficiencyVerdict(GOAL-918, 10 ACs) = not-evaluated`；负控制 `goalSufficiencyVerdict(GOAL-918, []) = insufficient`；body 的二级标题逐字仍为 `## 命题 | ## 范围 | ## 非目标 | ## 统一指标与退出条件`。
- **AC1 的前置读数已不可能产出**：它要求 apply 前同一命令读到 `verdict=insufficient`；今天 apply 前已经是 `not-evaluated`（上一条读数）。
- **剩下的 insufficient 不在这一层**：GOAL-918 今天的 `insufficient` 来自语义判官（`.quay/goal-round.jsonl` round 36，2026-12-12T05:09:33.654Z，`{"goal":"GOAL-918","verdict":"insufficient"}`），缺的是 AC 覆盖，而不是“缺 `## 退出条件` 节”。该缺口由 `gap-goal918-guardrails-not-read-by-any-ac` 承接。
- **未改动**：`goals/` 零改动（复核 `git status --porcelain goals/` 为空）。

⇒ 本任务唯一剩余的工作只是改标题形态（cosmetic），不会改变判官的 insufficient，反而可能在 goal 正文变更时制造漂移；标 superseded。