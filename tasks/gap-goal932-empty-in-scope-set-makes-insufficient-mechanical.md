---
id: gap-goal932-empty-in-scope-set-makes-insufficient-mechanical
title: GOAL-932 充分性 insufficient（在域 AC 0 条）跨 judge+look 周期未变：退出条件①点名的九条 AC 全为
  draft 且九条 criterion 载体今日树中全不解析（能力闸
  uncertifiable-executed-artifact），而退出条件①从未写明「必须进入在域集合」⇒ 提 option (b)：退出条件①补过渡义务
  + 追加「可判定性前置」段，⛔ 不新增 AC
status: needs-human
labels:
  - gap
  - goal-sufficiency
parent: null
children: []
extra:
  schema: execution
---
**type:** proposal

## Proposal

**结论｜本任务提 option (b)：改 GOAL-932 正文 `## 退出条件` 一处（两条 hunk）——① 给退出条件①补上「进入在域集合」这条过渡义务；② 在同节末尾追加「可判定性前置」段，写明空在域集合期间的 `insufficient` 是「尚未在域」读数而不是「覆盖不成立」判决。⛔ 不新增 AC、⛔ 不激活/退役任何 AC、⛔ 不改任何 AC 的 criterion/expect、⛔ 不降证据门槛、⛔ 不写 goal store、⛔ 不编辑 `goals/*.md`。**

### 一、触发读数（本任务生成轮当场取，逐字）

```
goal_get GOAL-932 → status=active, kind=goal, activatedAt=2026-12-29T17:52:43.572Z
.quay/goal-sufficiency-followup.json  entries["GOAL-932"] =
  {key: 33e3b5fa97ef2ba755974590b492c02ab0603f018c6c32c49833aa946536ee37,
   since: 2026-12-29T18:25:12.375Z, filedAt: 2026-12-29T18:54:13.362Z}
本任务生成时 elapsed_since_first_observed_ms=1740987
```

`.quay/goal-round.jsonl`（全量 52 轮）中 GOAL-932 的 `goal-sufficiency` facts 共 **2** 条，逐字：

```
round 1  ts=2026-12-29T18:25:45.120Z  {"sufficiency":{"goal":"GOAL-932","verdict":"insufficient"}}
         reason: sufficiency=insufficient（在域 AC 0 条）
round 2  ts=2026-12-29T18:54:43.102Z  {"sufficiency":{"goal":"GOAL-932","verdict":"insufficient"}}
         reason: sufficiency=insufficient（在域 AC 0 条）
```

**负控制（硬规则 2 的零计数半边 —— 同一谓词对已知非零的样本干跑）**：同一轮（round 2）5 条 active GOAL 的 `goal-sufficiency` facts 取值分布逐字为

```
GOAL-918 covered      （在域 AC 31 条）
GOAL-920 insufficient （在域 AC 23 条）
GOAL-926 covered      （在域 AC 11 条）
GOAL-927 covered      （在域 AC 15 条）
GOAL-932 insufficient （在域 AC 0 条）   ← 唯一在域集合为空的 active GOAL
```

⇒ 该读数取得到 `covered` / `insufficient` 两种取值，不是恒真/恒零的仪器；且 GOAL-932 的 `insufficient` 与 GOAL-920 的 `insufficient` **不同形**：前者是空集短路（语义判官根本没跑），后者是 23 条在域 AC 上的语义裁决。

### 二、当前未被覆盖的是哪一句（逐字）

`goals/GOAL-932-quay-独立领域历史分析-共享报告运行管理-thsr领域策略与单向消费契约.md` 的 `## 退出条件` 第 1 条，逐字：

> 1. AC-1101..AC-1109逐项有可运行判据并由真实证据通过；不以任务合并代替AC/Goal达成。

**未被覆盖的是这一条的分句「AC-1101..AC-1109逐项有可运行判据并由真实证据通过」**：它把九条 AC 当成既成前提，却**从不要求这九条进入在域集合**，也没有任何句子规定谁、在什么条件下把这九条从 `draft` 推进去。逐点读数：

1. 九条判据记录都在（`goals/AC-1101-…` 至 `goals/AC-1109-…`，各 `kind: criterion` / `goal: GOAL-932`），`status` 分布 = `{draft: 9}` ⇒ 在域 **0** 条。
2. 口径：`inScopeAcsOf`（`plugin/scripts/goal-driver.ts:633-639`，判据在 `:637`）只收 `active|achieved|needs-human`，`draft` 明确不在域。
3. 判官：`goalSufficiencyVerdict`（`plugin/scripts/goal-sufficiency-judge.ts:49-56`）在「有退出条件 ∧ 在域 AC 为空」时 `:54` **先于语义判官** `return "insufficient"`；生产调用点 `goal-driver.ts:5469` 只在 `mechanical === "not-evaluated"` 时才调 `semanticSufficiencyVerdictDetail` ⇒ **语义判官从未为 GOAL-932 跑过**（该轮 `sufficiency` 相位 `durationMs=1`）。
4. 同一个空集也让 `goalAchievedFromRecords`（`goal-driver.ts:656-660`，`:658`）恒 `false` ⇒ **即便九条判据全部绿灯，只要仍为 `draft`，本 Goal 也不能 achieved**。
5. 本 Goal 正文「执行顺序」逐字写着「AC判据载体由各任务实现，载体未落地前保持draft并由goal-driver按真实能力激活，不造占位绿」 ⇒ 退出条件①要的「通过」与正文要的「保持 draft」之间**缺一条过渡义务**：谁把这九条推进在域集合，正文没写，退出条件也没写。

### 三、为什么现有 AC 集合覆盖不了它（代码锚点 + 枚举 + 负控制）

1. **九条 criterion 各自执行的载体今日树中都不解析**，逐字取自 round 2 的 criteria facts（9/9 同形 `status: draft` / `verdict: not-evaluated` / `cause: capability`）：

```
AC-1101  scripts/analysis/domain-history-contract.mjs
AC-1102  scripts/analysis/domain-history-snapshot.mjs
AC-1103  scripts/analysis/domain-history-runtime.mjs
AC-1104  scripts/analysis/domain-history-task-analysis.mjs
AC-1105  scripts/analysis/domain-history-facts.mjs
AC-1106  scripts/analysis/domain-history-identity.mjs
AC-1107  scripts/analysis/domain-history-query.mjs
AC-1108  scripts/analysis/domain-history-real-evaluation.mjs
AC-1109  scripts/analysis/domain-history-release.mjs
```

每条 reason 同形，以 AC-1101 逐字为例：`criterion-capability-unevaluable: criterion refused BEFORE execution — it is not a reading. uncertifiable-executed-artifact: scripts/analysis/domain-history-contract.mjs (does not resolve under the criterion's cwd, so its capability cannot be established ...)`。

2. **负控制**：`ls scripts/analysis | grep -c domain-history` ⇒ `0`；`ls scripts/analysis | wc -l` ⇒ `30`（目录非空 ⇒ 上面的 0 是「没有这些文件」，不是「目录不存在」）。
3. **驱动侧 action 在这棵树上是死路**：round 2 的 `goal-next` 行逐字

```
GOAL-932/AC-1101/uncommitted-acs/driver/fix-artifacts
reason: every AC of this active goal is still uncommitted (draft/superseded/retired);
        the gap reading only reads committed ACs — activate or re-anchor the draft ACs
```

要求是「激活或重锚」，而**激活被第 1 条的能力闸拒绝** ⇒ 在载体落地之前，这条 action 没有可执行路径。

4. **下游供给非零（与 GOAL-926 当时的 0 条相反）**：`tasks/` 中 `goal_ac:` 命中 AC-1101..AC-1109 的任务恰 **9** 条：

| task | status | goal_ac |
|---|---|---|
| `gap-domain-history-contract-capabilities` | ready | AC-1101 |
| `gap-domain-history-authority-aware-snapshot` | todo | AC-1102 |
| `gap-domain-history-shared-report-runtime` | todo | AC-1103 |
| `gap-domain-history-task-theme-synthesis` | todo | AC-1104 |
| `gap-domain-history-goal-commit-attempt-facts` | todo | AC-1105 |
| `gap-domain-history-identity-legacy-report-compat` | todo | AC-1106 |
| `gap-domain-history-public-query-evidence` | todo | AC-1107 |
| `gap-domain-history-real-project-evaluation` | todo | AC-1108 |
| `gap-domain-history-release-standalone-verification` | todo | AC-1109 |

⇒ 本 Goal 的解锁路径是活的（等这九条载体落地），不是「没人排队」。这一点决定了本提案的性质：**空集是过渡态，不是设计缺陷**；缺的是把空集写成可解释读数、并写明过渡义务的那段文字。

### 四、为什么提 (b) 而不是 (a)（⛔ 不是偏好，是机械理由）

- 新 AC 若执行今日不存在的载体 ⇒ 撞**同一道**能力闸（`packages/quay/src/core/criterion-capability.ts` 的 `uncertifiable-executed-artifact`）⇒ 停在 `draft` ⇒ 在域集合仍为空 ⇒ verdict 不变。
- 新 AC 若改读今日存在的源码（例如一条「在域集合非空」的人口读数），本任务生成时已实测三臂：`GOAL-932 ⇒ exit 1`（0/9 in scope）、`GOAL-927 ⇒ exit 0`（5/5 in scope）、`cd /tmp ⇒ exit 3`（NOT-EVALUATED：store 不定位）。它一旦被激活，在域集合 = {新 AC}，判官从「机械 insufficient（空集）」换成「语义 insufficient（1 条人口 AC 覆盖不了 6 条退出条件）」——**读数换形而不消失**，还多出一条无 worker 能变绿的常红 AC 与一轮幻影派发。
- 新 AC 的编号落在退出条件点名的 AC-1101..AC-1109 之外 ⇒ 目标正文与 AC 集合立刻不一致，还得再改一次正文。
- 同族先例：AC-1042 的 `expect` 逐字写着「the meta ACs that only measure this rule (AC-1042 itself, AC-1043) do NOT discharge it」——只测规则的元 AC 不顶替规则本身。

(b) 的收益**不是**把 verdict 变绿（本提案做不到，也不声称），而是三件可核的事：

1. 把「空集合」从**不可解释的读数**变成**写明前置的读数**：`insufficient` 在 GOAL-932 上从此只有一种含义——尚未在域，而不是覆盖不成立；
2. 补上退出条件①缺的**过渡义务**（九条必须各自进入在域集合）——这是本提案真正补上的覆盖缺口；
3. 明确禁止三条假闭路：新增 AC、手工激活一条判据载体不存在的 AC、把 draft 判据的绿灯当作进展。

### 五、逐字修订文本（两条 hunk；`## 范围`、`## 边界与兼容`、`## 非目标` 一字不动）

**HUNK 1 — 退出条件① 改写（只增补在域分句）：**

原文逐字：

> 1. AC-1101..AC-1109逐项有可运行判据并由真实证据通过；不以任务合并代替AC/Goal达成。

改为逐字：

> 1. AC-1101..AC-1109逐项有可运行判据并由真实证据通过，且这九条必须各自进入在域集合（active/achieved）——判据绿灯而 status 仍为 draft 不满足本条；不以任务合并代替AC/Goal达成。

**HUNK 2 — 在 `## 退出条件` 末尾追加一段：**

> **可判定性前置（2026-12-30 补）**：本节点名的九条判据 AC-1101..AC-1109 在 goal store 中均为 `kind: criterion` / `goal: GOAL-932` / `status: draft`，且九条 criterion 各自执行的载体在今日树中都不解析（`scripts/analysis/domain-history-{contract,snapshot,runtime,task-analysis,facts,identity,query,real-evaluation,release}.mjs`）。`inScopeAcsOf`（`plugin/scripts/goal-driver.ts:633`）只收 active/achieved/needs-human，draft 不在域；`goalSufficiencyVerdict`（`plugin/scripts/goal-sufficiency-judge.ts:54`）在在域集合为空时先于语义判官返回 `insufficient`，生产调用点（`goal-driver.ts:5469`）只在机械层判 `not-evaluated` 时才调语义判官 ⇒ 每轮 `goal-round.jsonl` 的 `goal-sufficiency GOAL-932 insufficient（在域 AC 0 条）` 是「尚未在域」读数，不是「覆盖不成立」判决。按住这九条 AC 的是载体缺席 + goal-store 判据能力闸（`criterion-capability.ts` 的 `uncertifiable-executed-artifact`），不是任何人工 hold。九条载体落地后，criterion 载体解析 ⇒ draft→active 可用 ⇒ 充分性转由语义半判定。⛔ 不得用新增 AC、放宽本节证据门槛、或手工激活一条其判据执行不存在载体的 AC 来消除该读数；⛔ 不得把 draft 判据的绿灯当作进展。

### 六、边界与预测（硬规则 4 推论四：给出若我错则结果会不同的对照）

- **本提案不让 verdict 变绿**，也不打算让它变。改 body ⇒ `sufficiencyCacheKey` 的语义输入（退出条件文本 / 范围节 / 标题；在域 AC 集合不变 = 空）变化 ⇒ 下个 judge+look 周期在**新 key** 上再判一次，届时 verdict 仍应为 `insufficient`（在域仍空）。**若在未落地任何载体的情况下看到 verdict 变成 `covered`，说明判官坏了**，请停用而不是庆祝。
- **可被证伪的预测**：改 body 后 (GOAL-932, key) 换实例 ⇒ `since` 重置 ⇒ 再过一整个 judge+look 周期，本 follow-up 机制会**再 spawn 一次、再 file 一条任务**（同形态、不同 key）。若届时并没有再 file，本预测失败，请按「机制不按我理解的方式消费 body」重判。
- **人若想真正解除阻塞**：唯一路径是让九条载体至少一条落地（对应 criterion 脚本出现 ⇒ 该 AC 可激活）。承接这件事的任务见 §三.4；本任务 ⛔ 不派发那些工作、⛔ 不创建任何载体。
- **本提案不改**：九条 AC 的 criterion/expect、任何 AC/GOAL 的 status、`## 范围` / `## 边界与兼容` / `## 非目标` 三节。

### 七、与在飞任务的关系（⛔ 不是重复立案）

<!-- dedup-ref -->
- 逐文件扫 `goal_ac:`，命中 AC-1101..AC-1109 的恰九条（§三.4 表），全部是**执行**载体：只把**已有**的 AC 做出来，都不碰 AC 集合、退出条件文本或 GOAL 正文。
- 按机制词复扫（`充分性` / `sufficiency` / `在域` 交 `GOAL-932`）⇒ **0 条**；故 GOAL-932 的退出条件改动此前无人提过。
- 同族先例（不同对象，不合并）：`gap-goal926-draft-ac-set-invisible-to-sufficiency-judge`（GOAL-926 的同形态提案，已 superseded）、`gap-goal903-exit-conditions-unwritten-and-overreach`（已 done）。
- 粒度读数（`task-granularity-advice.ts`，本文 Touches）：`substantiveInputs: []` / `peers: []` / `mentions: []` ⇒ **none found**，无合并候选。

## AC

- [ ] **AC1｜人已就本提案给出裁定（采纳 / 改写 / 拒绝），裁定与其理由写进本任务体**（待外部）
- [ ] **AC2｜若采纳：HUNK 1 与 HUNK 2 逐字写入 `goals/GOAL-932-…md` 的 body（经 goal store CLI，⛔ 不是本任务执行者手改），并由 `goal_get GOAL-932` 读回三条子断言——① 退出条件①含子串「且这九条必须各自进入在域集合（active/achieved）」；② 退出条件节含子串「可判定性前置（2026-12-30 补）」；③ `## 范围`/`## 边界与兼容`/`## 非目标` 三节逐字未变（`git diff develop -- goals/GOAL-932-*.md` 证明）**（待外部）
- [ ] **AC3｜若采纳：新 key 实例落盘——`.quay/goal-sufficiency-followup.json` 中 GOAL-932 的 `key` ≠ `33e3b5fa…`（`since` 随之重置），且改后至少一轮 `goal-round.jsonl` 的 `goal-sufficiency` 仍为 `insufficient`（在域 AC 0 条）：证明改的是可解释性，不是伪造绿灯**（待外部）
- [ ] **AC4｜若拒绝：拒绝理由与替代路线（例如「先落一条载体再激活」）写进本任务体，并指名该替代路线需要新立哪条任务**（待外部）
- [ ] **AC5｜本提案的两个机械前提可在任何一轮被独立复算（执行者可核，不依赖裁定）**：① `node packages/quay/bin/quay.js goal list --json` 取 GOAL-932 与 AC-1101..AC-1109，谓词「在域（active/achieved/needs-human）条数」= `0`；② 九条 criterion 的 executed path 在树中全不解析（`ls scripts/analysis/domain-history-*.mjs` 全部 No such file，而 `ls scripts/analysis | wc -l` = `30` 非零）。贴逐字输出。

## DoD

真实落地 = **GOAL-932 的 `## 退出条件` 里真的有了「九条必须各自进入在域集合」这条义务，并有了写明空集读数含义的「可判定性前置」段**，由人（或人授权的 goal store 写入）落盘并用 `goal_get` 读回。⛔ 不是「任务体里写了一段待批的建议文本」。

1. **落地对象**：`goal_get GOAL-932` 返回的 body 命中 AC2 的三条子断言（逐字）。
2. **可被打红**：AC5 的两个机械前提读数在改前（§三 已贴今天的）与改后（仍 0/9，除非某条载体已落地）都在场。
3. **文本最小改动**：`git diff develop -- goals/GOAL-932-*.md` 只含 HUNK 1/2，其余节逐字未动。
4. **verdict 未被伪造**：改后至少一轮 `goal-round.jsonl` 的 `goal-sufficiency` 仍为 `insufficient`，且 key 已换新实例（AC3）。
5. **⛔ 本任务不翻任何状态**：不写 GOAL-932 的 `status`、不写任何 AC 的 `status`、不激活/退役任何 AC；若人给了拒绝裁定，本任务的 DoD = AC4 落地（裁定 + 替代路线），不要求 body 变化。

## Touches

- goals/GOAL-932-quay-独立领域历史分析-共享报告运行管理-thsr领域策略与单向消费契约.md
- tasks/gap-goal932-empty-in-scope-set-makes-insufficient-mechanical.md

⛔ **无测试文件、不新增 `plugin/scripts/*` 检查器**：本任务无代码路径（产物是 GOAL-932 body 的退出条件文本 + 人的裁定），其判据是 AC5 的两个机械谓词当场干跑（含负控制），不进套件。按 `gap-goal903-exit-conditions-unwritten-and-overreach` / `gap-goal926-draft-ac-set-invisible-to-sufficiency-judge` 同族先例（同为 goal-sufficiency 提案任务，Touches 均无测试文件）。

## Needs-Human

阻碍原因：GOAL-932 充分性 insufficient：在域 AC 集合为空

本任务的产品是**提案**：是否采纳 HUNK 1/2、或拒绝并改走「先落一条载体再激活」，只能由人裁定（执行者不得代写 `goals/*.md`，也不得为消除读数而改 AC 状态）。人裁定前本任务不派发。
