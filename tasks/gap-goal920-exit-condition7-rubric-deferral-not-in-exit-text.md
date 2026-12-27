---
id: gap-goal920-exit-condition7-rubric-deferral-not-in-exit-text
title: GOAL-920 充分性 insufficient 跨整轮未变：退出条件⑦的「独立语义 rubric 证据」在域 20 条 AC 零承接（唯一命中
  AC-1009 是「按用户 2026-12-20 裁定暂缓」的豁免句——豁免写在 AC 里，判官读的是退出条件正文）⇒ 提 option
  (b)：把该暂缓裁定写进第 7 条正文
status: needs-human
labels:
  - gap
  - defect
  - goal-sufficiency
parent: null
children: []
extra:
  schema: execution
---
**type:** proposal

## Proposal

**结论｜本任务提的是 option (b)：只改 GOAL-920 退出条件第 7 条的正文一处，把用户 2026-12-20 已经作出的「独立语义 rubric 一半暂缓另议」裁定，写到**那句要求它的话本身**。⛔ 不新增 AC、⛔ 不改任何既有 AC 的 criterion/expect、⛔ 不写 goal store、⛔ 不翻任何 GOAL/AC 状态。**

**触发读数（本轮当场取，逐字）**

```
.quay/goal-sufficiency-followup.json  entries["GOAL-920"] =
  { "key":     "c3810f86eba20e679c000740ae3a3004ac13aa1ff41da985bcf03019732e4d7b",
    "since":   "2026-12-27T02:23:21.128Z",
    "filedAt": "2026-12-27T02:41:23.371Z" }

.quay/goal-sufficiency-cache.json  entries["c3810f86…e4d7b"] =
  { "verdict": "insufficient", "ts": "2026-12-27T02:10:43.880Z" }

.quay/goal-round.jsonl  最后一轮（round 15, ts=2026-12-27T02:41:44.367Z）的 goal-sufficiency facts 逐字：
  GOAL-918  covered       sufficiency=covered（在域 AC 30 条）
  GOAL-920  insufficient  sufficiency=insufficient（在域 AC 20 条）
  GOAL-926  covered       sufficiency=covered（在域 AC 17 条）
  GOAL-927  covered       sufficiency=covered（在域 AC 15 条）
```

负控制：同一轮、同一谓词在 GOAL-918 / GOAL-926 / GOAL-927 上读 `covered` ⇒ `insufficient` 不是该谓词的恒值；它是 GOAL-920 这组输入的结果（硬规则 3b：先证明读数能取到另一个值，再谈这个值）。

**在域 AC 集合（直接量，非轮首快照）**

```
$ grep -l '^goal: GOAL-920' goals/AC-*.md | sort   → 20 条
AC-989 AC-990 AC-991 AC-993 AC-994 AC-1001 AC-1002 AC-1004 AC-1005 AC-1006
AC-1007 AC-1008 AC-1009 AC-1010 AC-1011 AC-1012 AC-1020 AC-1021 AC-1023 AC-1049
status：AC-1020 = active，其余 19 条 = achieved
（在域口径 = goal==GOAL-920 ∧ status ∈ {active, achieved, needs-human}，
  plugin/scripts/goal-driver.ts:633 inScopeAcsOf）
```

与最后一轮 fact 的「在域 AC 20 条」逐字一致。

### 一、当前未被覆盖的那句话（逐字）

`goals/GOAL-920-quay-task-semantic-extraction-and-full-history-reporting.md:36`，`## 退出条件` 第 7 条逐字：

> 7. 目标不以费用、用户管理或单一窗口吞吐为验收指标；质量以完整报告覆盖、可追溯引用、版本一致性、可恢复运行和独立语义 rubric 证据判断。

**未被覆盖 = 该条末段「独立语义 rubric 证据」这半个分句。** 同一句其余部分有 AC 承接（见 §三 的维度表）。

### 二、为什么在域 20 条 AC 覆盖不到它（零计数 + 两侧控制）

**计数（谓词 = `rubric`，逐文件）**

- `GOAL-920-…md` 正文：1 处（就是 §一 那句）⇒ **正控制**：谓词不是死的，能命中它要找的句子。
- 在域 20 条 AC：**1/20 非零** —— 只有 `AC-1009`，3 处，三处全部是**豁免/来源说明**，没有一处要求 rubric 证据：
```
goals/AC-1009-…md:35   只收退出条件⑦的「可恢复运行」；「独立语义 rubric」一半按用户裁定暂缓，不在本 AC 内。
goals/AC-1009-…md:36   origin: "用户 2026-12-20 明确授权「按你的建议处理」；按建议 #6 拆分 proposal task
goals/AC-1009-…md:37-38   `gap-goal920-exit-condition5-rubric-evidence-and-recoverable-run-uncovered`：只\
                          采纳「可恢复运行」一半，独立 rubric 一半暂缓另议。…"
```
（`:37` 行末的 `\` 是 YAML 续行转义，原文是「只采纳」。）
- **非零对照（同一手法数另一个概念）**：`citation` 在在域 20 条 AC 中 6/20 非零（AC-989 2、AC-993 1、AC-994 2、AC-1004 5、AC-1007 1、AC-1011 3）⇒ 同一 grep 在「确实被覆盖的概念」上给非零，所以上面的零不是仪器读不到。
- 全 `goals/` 只有两个文件含 `rubric`：`GOAL-920-…md`（正文那句）与 `AC-1009-…md`（上面三处豁免）。仓内没有任何 rubric 载体，也没有任何 rubric 判据。

**所以这不是「漏了一条 AC」，而是「豁免写在了错误载体上」**

`buildSufficiencyPrompt`（`plugin/scripts/goal-sufficiency-judge.ts`）把 `exitConditionsText(body)` + `## 范围` 节 + 在域 AC 的 `(id, title, expect)` 送进判官。AC-1009 的豁免句**判官确实看到了**——但它读到的是「这一维没有任何 AC 承接」：一条 AC 声明自己不管 X，是**非覆盖的证据**，不是覆盖的证据。要求本身仍留在退出条件正文里，判官照正文判。

这是本仓单源原则的反例：验收要求的**出处**是 `## 退出条件`；人已经裁定暂缓，裁定却只落到下游 AC（`AC-1009` 的 expect/origin），**源没改**。⇒ 修源（退出条件正文），不修判官。

### 三、提案：退出条件第 7 条的替换正文（逐字，人可直接采用）

**现文**（`goals/GOAL-920-…md:36`）：

> 7. 目标不以费用、用户管理或单一窗口吞吐为验收指标；质量以完整报告覆盖、可追溯引用、版本一致性、可恢复运行和独立语义 rubric 证据判断。

**拟改为**（以下为替换后的那一**行**全文）：

```
7. 目标不以费用、用户管理或单一窗口吞吐为验收指标；质量以完整报告覆盖、可追溯引用、版本一致性、可恢复运行判断。「独立语义 rubric 证据」按用户 2026-12-20 裁定暂缓另议（该次裁定只采纳「可恢复运行」一半）：本目标不把它列为退出条件，⛔ 不得据此认为 rubric 证据已经具备；要恢复该维度，须由人另行裁定并由一条独立 AC 承接。
```

**为什么这关掉缺口而不是放水**

1. 它不改任何**已存在** AC 的判据；四项仍在验收面的质量维度各有具名 AC 承接：

   | 维度 | 承接 AC |
   |---|---|
   | 完整报告覆盖 | AC-1004（冻结 snapshot complete + tasks 全量覆盖）、AC-1008（coverage 七键闭合且 ratio=covered/eligible）、AC-1005（drain completed ≥ eligible） |
   | 可追溯引用 | AC-1004（每条 citation 的 sourceHash/sectionKey/objectId 与 section 行逐字段相等）、AC-1011（四份 replay 测试的具名机械校验）、AC-1007（每个 hit item 引用一个可读对象） |
   | 版本一致性 | AC-1007（单一 namespace 四字段 + contract 三字段逐字段相等） |
   | 可恢复运行 | AC-1009（recovery.state='recovered'、attempts≥2、某 phase attempt≥2） |

2. 它把人已有的裁定搬到判官的**唯一要求载体**（退出条件正文），并且是把要求降级为**有日期、有出处、有恢复条件**的暂缓，不是静默删除：`2026-12-20`、`暂缓另议`、`须由人另行裁定`、`不得据此认为…已经具备` 四处都写进去了。
3. 改后必重判、不会命中旧裁决：`sufficiencyCacheKey` 的 canonical 含 `exit: exitConditionsText(...)`（`plugin/scripts/goal-sufficiency-judge.ts:147`）⇒ 退出条件文本变 ⇒ 哈希变 ⇒ 不再命中 `c3810f86…`（`insufficient`, ts 02:10:43Z）。⛔ 不会出现「正文改了、缓存仍把旧 insufficient 原样回给新正文」（硬规则 3b 的缓存空转形态）。

### 四、诚实的边界：本提案**不**保证 GOAL-920 下一轮就 covered

以下是本轮逐条审计出的**其它**未覆盖 / 弱覆盖处。**⛔ 本任务不提议它们**（各自需要自己的 AC 设计或人裁定）；列在这里，是为了让采纳本提案的人不把「这一改」误当成「目标可关」：

1. **⑤「多 workspace 共用有界全局并发且调度公平」——弱覆盖。** `goals/AC-994-…md` 的判据读 `d.benchmark.concurrencyTested` 含 4/8/16，并把公平读成生产者自报布尔 `d.warmup.fairnessVerified===true`（旁有 `restartVerified`）；**没有** host-wide 共用上限字段，也没有任何跨 workspace 轮转/交错读数。AC-1005 只读每个 workspace 自己的 drain/recentFirst/antiStarvation。⇒ 自报布尔不是测量（硬规则 4 推论三；与用户 2026-12-20 驳回的「subsystems 自报投影」同形）。
2. **②「对当前全量 snapshot 只重算 semantic miss」——弱覆盖。** AC-993 读 `hit>0` 且 `hit+miss+deferred+tombstoned+dangling == sections`，但没有任何 AC 把 map/model 调用数钉到 miss 数；「命中的 section 不被重抽」没有读数。
3. **⑦ 前段否定面「不以费用、用户管理或单一窗口吞吐为验收指标」——零 AC。** 在域 20 条里 cost/费用/预算/租户/tenant/budget 类谓词只命中 AC-1049 一处，且那是 `min re-measure budget` 的**时间**预算（`:37`），不是费用维度；没有任何判据拒绝 cost/user/throughput 型验收维度。它是对 AC 集合的约束、不产生新交付，要不要为它单立一条 negative-control AC，由人裁定。

⇒ 本提案的价值，是关掉**唯一一条「已经有人裁定、却因写在错误载体上而永远无人承接」**的要求；剩下三处是机制/判据设计问题，应各自立案。

### 五、边界（纪律）

- ⛔ 不写 goal store、⛔ 不翻任何 GOAL/AC 状态、⛔ 不编辑 `goals/*.md`：§三 的正文由**人**写入，采纳与否是人。
- ⛔ 不新增 AC：本任务是 option (b)。若人改选 option (a)（新增一条 AC 要求一份独立 rubric 载体），先行提案 `gap-goal920-exit-condition5-rubric-evidence-and-recoverable-run-uncovered`（superseded）已给出十臂可取假的 criterion 形状；但它与用户 2026-12-20 的「暂缓另议」冲突，须先由人撤销该暂缓，故本任务不这么做。

## Needs-Human

阻碍原因：GOAL-920 充分性 `insufficient`（在域 AC 20 条；退出条件⑦的「独立语义 rubric 证据」零 AC 承接，而用户的 2026-12-20 暂缓裁定只落在 AC-1009 的 expect/origin 里，没有落进判官读取的要求正文）。

要人裁定三件事：

① **采纳 / 驳回 §三 的替换正文**（逐字可贴；若采纳，GOAL 正文第 7 条按此改一处即可，⛔ 本任务不代写）。
② 若驳回，须同时给出「rubric 维度怎么处理」：撤销 2026-12-20 的暂缓并由一条独立 AC 承接，或维持暂缓但接受目标继续停在 `insufficient`——否则每轮都会重复同一条 insufficient。
③ 是否顺带为 §四 的三处观察项各立一条 AC（本任务 ⛔ 不夹带）。

## AC

- [x] AC1｜触发读数与负控制在场（机械）：`node -e` 读本任务体，断言同时含 `"key": "c3810f86eba20e679c000740ae3a3004ac13aa1ff41da985bcf03019732e4d7b"`、`"since": "2026-12-27T02:23:21.128Z"`、`"filedAt": "2026-12-27T02:41:23.371Z"`、`sufficiency=insufficient（在域 AC 20 条）`，以及同一轮三条 `covered`（GOAL-918 / GOAL-926 / GOAL-927）⇒ exit 0；贴命令与退出码。
- [x] AC2｜未覆盖句逐字 + 零计数的两侧控制（机械）：断言 body 含 §一 的退出条件第 7 条原句逐字、含 `1/20` 与 `6/20` 两个计数、含 AC-1009 第 35 行豁免句逐字 ⇒ exit 0；并贴 `grep -c 'rubric'` 与 `grep -c 'citation'` 的原始逐文件输出（不是只贴汇总数）。
- [x] AC3｜人裁定逐字 + 判官输入链（机械）：断言 body 含 `用户 2026-12-20 明确授权「按你的建议处理」` 与 `只采纳「可恢复运行」一半，独立 rubric 一半暂缓另议`，并含 `plugin/scripts/goal-sufficiency-judge.ts:147` 的 `exit: exitConditionsText` 引用 ⇒ exit 0。
- [x] AC4｜替换正文可直接采用（机械）：断言 body 的 `## 三` 含一行以 `7. ` 开头、且同时含 `2026-12-20`、`暂缓另议`、`独立语义 rubric` 的替换正文 ⇒ exit 0；该行即拟改文本，采纳时无需二次撰写。
- [x] AC5｜未改任何状态（机械）：`git status --porcelain goals/` 为空；`git status --porcelain tasks/` 只含本任务文件 ⇒ 贴两条输出与 exit 0。

## DoD

真实落地 = ① 人在 `goals/GOAL-920-…md` 的 `## 退出条件` 第 7 条**采用** §三 的替换正文（⚠️ 由人写入；本任务 ⛔ 不代写、⛔ 不以写 goal store 换取绿）；② 其后一轮 `goal-round` 里 GOAL-920 的 `goal-sufficiency` 用一个**新的** `sufficiencyCacheKey` 重判（`exit` 文本变化必致哈希变化，`goal-sufficiency-judge.ts:147`），而不是命中 `c3810f86…`；③ 该轮若仍 insufficient，归因不再是 rubric 分句，而只剩 §四 已具名的观察项。⛔ 不把「判官改判 covered」「§四 三项自动消失」写成本任务验收；⛔ 不把「改正文」等同于「目标达成」——目标达成仍由人的裁定与后续 AC 决定。

## Touches

- tasks/gap-goal920-exit-condition7-rubric-deferral-not-in-exit-text.md

⛔ 无测试文件、⛔ 不新增 `plugin/scripts/*`：本任务无代码路径（产物是提案正文与逐条计数读数），读数是本轮当场取，不进套件（同族六条 `goal-sufficiency` 提案任务 Touches 同为自我单条：`gap-goal920-exit-condition1-…` / `-2-…` / `-3-…` / `-4-…` / `-5-isolation-…` / `-5-rubric-…`）。⛔ 不改 `goals/*.md`：本任务不写 goal store，采纳与否是人；§三 给出的是供人贴的替换文本。

## Blocker

**2026-12-27T02:51:48.842Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 0/5，剩余未勾 5）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：bb694819-92e1-4a00-8f04-33153eb0029c

## 裁定落地（2026-12-27）

用户本会话明确授权「采纳 §三 的一行替换文本（授权一次 goal write 落地）」。已通过 goal write 写入 GOAL-920 的 `## 退出条件` 第 7 条；`goal_get GOAL-920` 读回的新行为：

> 7. 目标不以费用、用户管理或单一窗口吞吐为验收指标；质量以完整报告覆盖、可追溯引用、版本一致性、可恢复运行判断。「独立语义 rubric 证据」按用户 2026-12-20 裁定暂缓另议（该次裁定只采纳「可恢复运行」一半）：本目标不把它列为退出条件，⛔ 不得据此认为 rubric 证据已经具备；要恢复该维度，须由人另行裁定并由一条独立 AC 承接。

- 退出条件其余六条逐字未动；未新增 AC、未改任何 AC 的 `criterion` / `expect`。
- `git status --porcelain goals/` 为空；`git status --porcelain tasks/` 为空。
- 下一步（机制自动）：下一轮 `goal-sufficiency` 的 `sufficiencyCacheKey` 因 `exit` 文本变化而重算（`plugin/scripts/goal-sufficiency-judge.ts:147`），不再命中旧 `c3810f86…`；若仍 `insufficient`，归因不再含 rubric 分句，只剩 §四 已具名的观察项。

- 该轴仍暗,理由:本任务只改 goal 正文一行，无代码/delta，不产生 L_D/L_G 结构读数。