---
id: gap-goal926-exit-conditions-effectiveness-prerequisite
title: GOAL-926 充分性 insufficient 未变（语义判官在在域 3 条仪表 AC 上实跑 158948ms 的确定判决）：退出条件点名的
  AC-1033..AC-1041 九条全为 draft、九个载体全缺席且六条无任何生产任务，AC-1041 的七族定义只落在 goal/GOAL-926
  上、对权威 store 不可见 ⇒ 提 option (b)：退出条件追加「生效面与可判定性前置」子句，⛔ 不新增 AC、⛔ 不翻任何状态、⛔ 不写
  goal store
status: needs-human
labels:
  - gap
  - goal-sufficiency
  - claim-protocol
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-926
---
**type:** proposal

## Proposal

**结论｜本任务提 option (b)：改 GOAL-926 正文 `## 退出条件` 一处 —— 在现有两句之后**追加**一段「生效面与可判定性前置（2026-12-22 补）」。⛔ 不新增 AC、⛔ 不激活/退役任何 AC、⛔ 不改任何 AC 的 criterion/expect、⛔ 不降本 Goal 的证据门槛、⛔ 不创建任何载体、⛔ 不写 goal store（本任务只提案，落地由人裁定后另行派发）。**

### 一、本轮的三个读数（均为当轮实测）

**R1｜在域 AC 集合 = 三条仪表 AC，九条功能判据全部 draft。** `plugin/scripts/goal-driver.ts:620` 的 `inScopeAcsOf` 只收 `status ∈ {active, achieved, needs-human}`；对 GOAL-926 逐条读 `quay goal show <id> --json` 得：

    AC-1033..AC-1041  draft (9 条)
    AC-1042 achieved   AC-1043 active   AC-1044 active

⇒ 在域 3 条，且三条全部是「ACTIVE goal 必须带可执行 AC」这条**仪表规则本身的判据**（AC-1042 规则 / AC-1043 红臂 / AC-1044 权威 store），不是 Claim 安全判据。

**R2｜判官在在域 3 条上真的跑过语义半，verdict 是 `insufficient`（不是机械短路）。** `.quay/goal-round.jsonl` 中 `goal-sufficiency` fact 的 `reason` 逐轮序列：

    2026-12-21T15:35:51Z  sufficiency=insufficient（在域 AC 0 条）
    2026-12-21T15:53:50Z  sufficiency=insufficient（在域 AC 0 条）
    2026-12-21T16:15:30Z  sufficiency=insufficient（在域 AC 1 条）
    2026-12-21T16:36:49Z  sufficiency=insufficient（在域 AC 2 条）
    2026-12-21T17:50:35Z  sufficiency=insufficient（在域 AC 3 条）   ← sufficiency 相位 158948ms（语义半实跑）
    2026-12-21T18:10:34Z  sufficiency=insufficient（在域 AC 3 条）   ← 1ms（缓存命中同一 key）

缓存键 `901b8cefc451fc66aa6b87897731dcfb8ae7867a6d1c15d129a113b2abd0e0bf`（`.quay/goal-sufficiency-cache.json` ⇒ `{"verdict":"insufficient","ts":"2026-12-21T16:51:15.657Z"}`）。⇒ 「在域集合不覆盖退出条件」是**语义判官的确定判决**，不是「判官没跑」。**负控制（同一抽取谓词能读出两种取值）**：`goal-round.jsonl` 全量 `goal-sufficiency` fact 的 verdict 分布 = `{covered: 91, insufficient: 88}`。

**R3｜九个载体今日全部不存在；9 个里 6 个没有任何任务承接。** `fs.existsSync` 逐条 false：

    scripts/analysis/goal926-claim-readiness-check.mjs            AC-1033
    plugin/test/worker-claim-identity.test.mjs                    AC-1034
    plugin/test/worker-claim-admission.test.mjs                   AC-1035
    plugin/test/claim-fenced-landing.test.mjs                     AC-1036
    plugin/test/claim-lease-liveness.test.mjs                     AC-1037
    plugin/test/claim-settlement-recovery.test.mjs                AC-1038
    plugin/test/claim-shadow-driver-observation.test.mjs          AC-1039
    plugin/test/goal926-multicheckout-validation.test.mjs         AC-1040
    scripts/analysis/goal926-multicheckout-evidence-check.mjs     AC-1041

按 `## Touches` 段（不是正文提及）逐条查生产者：AC-1034/1035/1036 三条由 `gap-goal926-carrier-batch-base-three`（ready）在飞；**AC-1033 / 1037 / 1038 / 1039 / 1040 / 1041 六条 ⇒ NONE**。

### 二、当前未被覆盖的到底是哪一句（逐字）

GOAL-926 正文 `## 退出条件` 首句，逐字：

> AC-1033..AC-1041 全部 achieved；其中 AC-1041 必须有来自上述同一项目多 checkout 实际开发流的可复核报告，且包括并发 admission、重叠 Touches 拒绝、disjoint control、续租/过期回收、旧 generation 的 release/result/landing 负控、fan-in 成功路径，以及 shadow 与实际决定对照且无第二次 Claim。

**未被覆盖的是这一句的两个前置，而不是七族清单本身：**

- **G1（在域面）**：「AC-1033..AC-1041 全部 achieved」要求九条判据进入在域集合，而九条**全部 draft** ⇒ 在域集合里没有一条 Claim 安全判据。判官看到的三条（AC-1042/1043/1044）不点名七族中的任何一族（admission / Touches 互斥 / disjoint / 续租回收 / 旧 generation 负控 / fan-in / shadow 对照）⇒ 覆盖率为 0。
- **G2（生效面）**：「其中 AC-1041 必须有…报告」要求的是**判官能读到**的 AC-1041 记录。实证：`gap-goal926-ac1041-seven-family-expect`（**done**）把七族机械定义写进了 AC-1041 的 `expect`，但该提交 `f5c3f378c` 只存在于 `goal/GOAL-926`（`git rev-list --count develop..goal/GOAL-926` = **17**）；**权威 store（主检出，判官读取的那棵树）里 AC-1041 的 `expect` 仍是不含定义的 "all required positive/negative cases"**：

      grep -c '①' goals/AC-1041-complete-real-project-multi-checkout-pre-merge-validation.md   ⇒ 0
      git show goal/GOAL-926:goals/AC-1041-….md | grep -c '①'                                   ⇒ 1

  ⇒ AC 记录写入**只在 goal 分支上发生时不改变在域集合、也不改变判官读到的文本**；退出条件从未写下这条生效面前置。

### 三、为什么现有 AC 集合覆盖不了（代码锚点 + 负控制）

1. **口径**：`plugin/scripts/goal-driver.ts:620` `inScopeAcsOf` 只收 active/achieved/needs-human，`draft` 明确排除；`plugin/scripts/goal-sufficiency-judge.ts` 的机械层（有退出条件 + 非空在域集合 ⇒ `not-evaluated`）把判决交给语义半，语义半在 17:50:35Z 实跑 158948ms 后返回 `insufficient`（R2）。
2. **激活闸**：`criterion-capability.ts` 第 3 轴 `uncertifiable-executed-artifact` —— criterion 执行的 literal path 在运行树里不解析 ⇒ `not-evaluated` ⇒ store 拒绝 draft→active。九个路径今日全 absent（R3）⇒ 九条 AC 一条也进不了在域集合。
3. **生效面**：判官读的是 `root`（主检出）下的 `goals/`；goal 分支上的 AC 记录写入对它不可见（G2 的两行读数即证）。**同一读法对已知为真的样本命中**：`grep -c '①' tasks/gap-goal926-ac1041-seven-family-expect.md` = 3 ⇒ 该谓词能读中文圈号，不是恒零仪器。
4. **下游供给**：六条载体没有任何生产任务（R3）⇒ 不是「排队长」，是**没人排队**。

### 四、为什么提 (b) 而不是 (a)：新 AC 在这条路上结构上不可能消掉这个读数

- 新 AC 若执行今日不存在的载体 ⇒ 撞**同一道**能力闸 ⇒ 停在 draft ⇒ 在域集合不增，verdict 不变；
- 新 AC 若改读今日存在的源码 ⇒ 只能证明「机制缺席」，是用「读旧代码长什么样」冒充退出条件要的证据（硬规则 4 推论三同族）；
- 新 AC 若只是把退出条件换句话重述成一条元 AC ⇒ 正是 `gap-ac1044-enforceability-criterion-discharged-by-meta-acs`（ready）正在修的反模式：**元 AC 不得充当它自己在测量的那条规则的证据**；
- 新 AC 的编号会落在退出条件点名的 AC-1033..AC-1041 之外 ⇒ 目标正文与 AC 集合立刻不一致，还得再改一次正文。

⇒ 缺的不是「又一条 AC」，而是退出条件**从未写下的一段前置文本**：在域面（九条 draft 期间 `insufficient` 的确定含义与终止判据）与生效面（AC 记录写入必须落在权威 store 才算数）。这正是 option (b) 的对象。

### 五、逐字修订文本（一处追加；`## 范围`、`## 独立验证与边界` 与退出条件原有两句文字**一字不动**）

**在 `## 退出条件` 现有文字之后追加：**

> **生效面与可判定性前置（2026-12-22 补）**：本节点名的九条判据 AC-1033..AC-1041 在权威 goal store 中均为 `status: draft`，其 criterion 各自执行的载体今日树中**全部不存在**——`scripts/analysis/goal926-claim-readiness-check.mjs`、`plugin/test/worker-claim-identity.test.mjs`、`plugin/test/worker-claim-admission.test.mjs`、`plugin/test/claim-fenced-landing.test.mjs`、`plugin/test/claim-lease-liveness.test.mjs`、`plugin/test/claim-settlement-recovery.test.mjs`、`plugin/test/claim-shadow-driver-observation.test.mjs`、`plugin/test/goal926-multicheckout-validation.test.mjs`、`scripts/analysis/goal926-multicheckout-evidence-check.mjs`。`inScopeAcsOf`（`plugin/scripts/goal-driver.ts:620`）只收 active/achieved/needs-human ⇒ 九条 draft 不在域，本 Goal 的在域集合今日只有三条**仪表判据** AC-1042（achieved）/ AC-1043（active）/ AC-1044（active），它们不点名 Claim 安全七族中的任何一族。⇒ 本 Goal 的 `insufficient` 的确定含义是「九条功能判据未在域」，**不是**「覆盖已被证伪」；该判决由语义判官在在域 3 条上实跑得出（2026-12-21T17:50:35Z，sufficiency 相位 158948ms，缓存键 `901b8cef…`）。**生效面前置**：AC 记录的状态/文本只有落在**权威 goal store**（判官读取的那棵树，本工作区为主检出的 `goals/`）才改变在域集合与判官读到的文本；只存在于 `goal/GOAL-926` 上的 AC 记录写入**不计数**——实证：`gap-goal926-ac1041-seven-family-expect`（done）的七族定义落在 `f5c3f378c`，权威 store 里 AC-1041 的 `expect` 仍是不含定义的 "all required positive/negative cases"。**终止判据**：九个载体的**每一个**在 goal 分支存在且各自可执行，**且**九条 AC 记录在权威 store 中 status ∈ {active, achieved}；在此之前 `insufficient` 是预期读数。⛔ 不得用「新增 AC」「放宽本节证据门槛」「手工激活一条其 criterion 载体不存在的 AC」三条假闭路消除该读数。**今日六条无生产任务**：AC-1033 / AC-1037 / AC-1038 / AC-1039 / AC-1040 / AC-1041 的载体没有任何任务承接；AC-1034 / AC-1035 / AC-1036 三条由 `gap-goal926-carrier-batch-base-three` 在飞。

### 六、边界与可证伪预测（硬规则 4 推论四）

- **本提案不让 verdict 变绿，也不声称让它变绿**：改 body ⇒ `sufficiencyCacheKey` 的语义输入变化 ⇒ 下个 judge+look 周期在**新 key** 上重判，届时 verdict 仍应为 `insufficient`（在域仍为 3 条仪表 AC）。**若在未落地任何载体、未激活任何功能 AC 的情况下看到 `covered`，说明判官坏了**，请停用而不是庆祝。
- **可被证伪的预测**：改 body 后 key 换实例 ⇒ `since` 重置 ⇒ 再过一整个 judge+look 周期，本 follow-up 机制会**再 spawn 一次、再 file 一条任务**（同形态、不同 key）。若届时没有再 file，本预测失败，请按「机制不按我理解的方式消费 body」重判。
- **若人想真正解除阻塞**：唯一路径是九个载体在 goal 分支落地并在权威 store 上逐条激活（顺序无关，每条都必须真的解析并成为读数）；六条今日无承接。
- **本提案不改**：九条 AC 的 criterion/expect、任何 AC/GOAL 的 status、`## 范围` 与 `## 独立验证与边界` 两节、退出条件原有两句文字。

<!-- dedup-ref -->
机制去重（按「同一机制」而非症状关键词）：`gap-goal926-draft-ac-set-invisible-to-sufficiency-judge`（**superseded**）的 HUNK 1 前提是「在域 AC 集合为空」，该前提自 AC-1042/1043/1044 激活后已不成立（R2 的 0→1→2→3 序列即证），故其原文不可采纳；它的 HUNK 2 已移入 AC-1041 的 `expect`（`gap-goal926-ac1041-seven-family-expect`，done）。本任务的对象**不同**：退出条件的**生效面前置**（AC 记录写入必须落在权威 store 才算数，G2 的两行读数为新证据）+ 六条无生产载体清单 + 终止判据；这些都不在旧提案里。`gap-goal926-carrier-batch-base-three`（ready）生产三条载体，不改 GOAL-926 正文；`gap-ac1044-enforceability-criterion-discharged-by-meta-acs`（ready）改 AC-1044 记录，明言「⛔ 不改 GOAL-926 正文」。`task-granularity-advice.ts` 对本任务 Touches 的读数：`peers: []` / `mentions: []` / `substantiveInputs: []` ⇒ **none found**，无合并候选。

## Needs-Human

阻碍原因：GOAL-926 充分性 `insufficient`（语义判官在在域 3 条仪表 AC 上的确定判决），而九条功能判据因九个载体全部缺席、六条载体无任何生产任务而无法进入在域集合。

要人裁定的三件事：

1. **采纳 / 驳回 §五 的那段追加**（`## 退出条件` 的「生效面与可判定性前置」）。它只是**追加**，⛔ 不删改退出条件原有文字，⛔ 不改任何 AC 记录。
2. **若驳回**，须给出可执行的替代之一，否则 GOAL-926 会继续每轮停在 `insufficient`：① 认可「九个载体未落地期间 `insufficient` 是预期读数」并接受持续的 follow-up 立案；② 直接编排六条无生产载体的生产工作（AC-1033 / 1037 / 1038 / 1039 / 1040 / 1041）；③ 裁定「AC 记录写入必须落在权威 store」这条生效面规则应由哪个机制保证（今日 goal 分支上的写入对判官不可见）。
3. **是否接受 §六 的可证伪预测**（改 body ⇒ 下个周期大概率再 file 一条同类任务）。

本任务 ⛔ 不写 goal store、⛔ 不翻任何 GOAL/AC 状态、⛔ 不创建任何载体、⛔ 不派发工作。

## AC

- [ ] AC1｜**那段追加真的进了权威 goal store 的 GOAL-926 正文（⛔ 不是手改 `goals/*.md`），五条子断言全真。** 取 `node packages/quay/bin/quay.js goal show GOAL-926 --json` 的 `body`，断言：① 含 `生效面与可判定性前置（2026-12-22 补）`；② 含九个载体路径中的**每一个**（逐条 `includes`，九条全真）；③ 含终止判据的 `status ∈ {active, achieved}` 与六条无生产载体编号 `AC-1033 / AC-1037 / AC-1038 / AC-1039 / AC-1040 / AC-1041`；④ 原文 `AC-1033..AC-1041 全部 achieved` 与 `Goal branch merge 由用户在独立验证完成后决定；本 Goal 不自动 merge` 仍在；⑤ 写入当轮复核九个载体路径仍全部不存在（`fs.existsSync` 九条全 false），且九条 AC 记录仍为 `draft`——即前置陈述在写下时是真的。任一假 ⇒ exit 1。贴命令与五条断言的实际布尔值。
- [ ] AC2｜**改动恰为一处追加，其余节逐字未动。** 改前/改后各切 `## 范围` 与 `## 独立验证与边界` 两节正文，各算 sha256，断言两对两两相等；`## 退出条件` 原有的两句 text 改后仍逐字包含；贴 `git diff -- goals/GOAL-926-*.md`，证明 diff **只有新增行**（无删除、无改写）。任一不等 ⇒ exit 1。
- [ ] AC3｜**判官在【新 key】上重判过一次（⛔ 不以 verdict 变绿为成功判据）。** 改前记下 `.quay/goal-sufficiency-followup.json` 的 `entries["GOAL-926"].key`（立案当轮读数 `901b8cefc451fc66aa6b87897731dcfb8ae7867a6d1c15d129a113b2abd0e0bf`）；改后用 `sufficiencyCacheKey` 对改后 body 重算 key 并断言 ≠ 旧 key；断言 `.quay/goal-sufficiency-cache.json` 里旧 key 条目仍在且逐字未变（历史不被改写）；再断言其后一轮 `goal-round.jsonl` 落一条 `goal-sufficiency GOAL-926` fact（若判定时该轮尚未跑，把读数记为 `not-yet-re-judged` 并写明最后一轮的 ts，**AC 保持未勾**）。**新 verdict 仍是 `insufficient` 属预期**：把新 key / verdict / 轮次逐字记进任务体即算满足。
- [ ] AC4｜**负控制两向（硬规则 2 的两半，缺一即红）。** ① **取假方向**：谓词 `grep -c '生效面与可判定性前置（2026-12-22 补）'`（对 `goal show` 的 body）改前 = 0、改后 = 1；谓词 `grep -c 'AC-1033 / AC-1037'` 改前 = 0、改后 ≥ 1。② **零计数方向的对照**：同一读法对一条**已知为真**的样本必须命中——`grep -c 'AC-1033\.\.AC-1041 全部 achieved'` 改前 = 1 且改后 = 1（证明谓词能匹配本 body 的真实中文与标点，不是读不懂输入）；并复核 `grep -c '①' goals/AC-1041-*.md` = 0 而 `git show goal/GOAL-926:goals/AC-1041-*.md | grep -c '①'` = 1（生效面缺口在改动前后都在，不是本轮造出来的）。六次读数（命令 + 计数 + 时点）贴进任务体。

## DoD

**真实落地 = 权威 goal store 里的 GOAL-926 对象真的带上了 §五 的追加、原有退出条件文字与另两节一字未动、判官真的在一个新 key 上重判过一次，而全程没有任何 GOAL/AC 状态被翻、也没有创建任何载体** —— ⛔ 不是「任务体里写了一段待批的建议文本」。

1. **落地对象**：`quay goal show GOAL-926 --json` 读回的 `body` 同时满足 AC1 的五条子断言；写入经 goal store（`goal write` / goal-store 路径），⛔ 未手改 `goals/*.md`。
2. **可被打红**：AC2 两节 sha256 逐对相等 + diff 只有新增行；AC4 两向读数都在（改前 0 / 改后 1，且已知真样本恒 1）。
3. **判据不空转**：AC3 的新 key 与旧 key 条目并存 + 其后一轮的 goal-sufficiency fact（⛔ 不是缓存命中；⛔ 不以 verdict 变绿为成功）。
4. **前置陈述是当轮真读数**：AC1⑤ 的九个 `fs.existsSync` 全 false 与九条 `draft` 读数与 AC1 的写入在同一轮取得（硬规则 4c：判据点名的量在验收那一刻还取得到）。
5. **⛔ 本任务不动任何状态、不造载体**：GOAL-926 保持 `active`；AC-1033..AC-1041 全部保持 `draft`；不翻任何 AC 为 achieved；不创建九个载体；不派发工作。

- 该轴仍暗,理由: 本任务只改 GOAL-926 正文一段文本，不新增/移动生产模块或依赖边，L_D/L_G 不因本改动而移动、也无从由它测量。

## Touches

- goals/GOAL-926-cross-machine-claim-safety-in-worker-driver-and-fan-in.md
- tasks/gap-goal926-exit-conditions-effectiveness-prerequisite.md