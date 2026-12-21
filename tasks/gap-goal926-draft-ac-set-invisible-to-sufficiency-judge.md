---
id: gap-goal926-draft-ac-set-invisible-to-sufficiency-judge
title: GOAL-926 充分性 insufficient（在域 AC 0 条）跨 judge+look 周期未变：九条判据
  AC-1033..AC-1041 全为 draft 且九条 criterion 载体今日树中全不解析（判据能力闸
  uncertifiable-executed-artifact）⇒ 提 option (b)：改 GOAL-926 正文两处（退出条件追加「可判定性前置」+
  AC-1041 报告七族机械定义），⛔ 不新增 AC、⛔ 不降证据门槛
status: superseded
labels:
  - gap
  - goal-sufficiency
  - claim-protocol
parent: null
children: []
extra:
  schema: execution
  superseded: true
  superseded_at: 2026-12-22
  superseded_reason: 按原文已不可采纳：HUNK 1 的「在域 AC 集合为空」已不成立（AC-1042/1043/1044 于
    15:53/16:14/16:36 激活；round 5 sufficiency 相位 72.5s，此前 1–2ms）；九个载体仍全
    absent、AC-1033..1041 仍 draft。HUNK 2 移入 AC-1041 expect；载体分批另立。
  superseded_by:
    - gap-goal926-carrier-batch-base-three
    - gap-goal926-ac1041-seven-family-expect
  actorKind: mcp
---
**type:** proposal

## Proposal

**结论｜本任务提 option (b)：改 GOAL-926 正文两处 —— ① 在 `## 退出条件` 末尾追加一段「可判定性前置」；② 同节追加 AC-1041 `expect` 所用术语「all required positive/negative cases」的机械定义（七族，逐族各需报告里的独立读数）。⛔ 不新增 AC、⛔ 不激活/退役任何 AC、⛔ 不改任何 AC 的 criterion/expect、⛔ 不降本 Goal 的证据门槛、⛔ 不创建任何载体。**

### 一、触发读数（本任务生成轮当场取）

```
goal_get GOAL-926 → status=active, kind=goal, branch=true, phase=pre-merge,
                    activatedAt=2026-12-21T04:26:40.826Z

.quay/goal-sufficiency-followup.json  entries["GOAL-926"] = {
  "key": "ed3aff06bcb406274eb6b3aea333dc5d7163bd8827e094f27933dbb583fe4757",
  "since": "2026-12-21T04:52:21.554Z",
  "filedAt": "2026-12-21T05:10:42.942Z"
}

.quay/goal-round.jsonl（GOAL-926 的 goal-sufficiency facts，共 2 条，逐字）
  round 8 ts=2026-12-21T04:52:41.657Z  {"sufficiency":{"goal":"GOAL-926","verdict":"insufficient"}}
  round 9 ts=2026-12-21T05:11:09.085Z  {"sufficiency":{"goal":"GOAL-926","verdict":"insufficient"}}
```

负控制（同一抽取谓词对其它对象命中，证明它不是恒零/恒真 —— 硬规则 2 的零计数半边）：`goal-round.jsonl` 全量 `goal-sufficiency` fact **392** 条，按 verdict 分布 `{covered:224, insufficient:161, not-evaluated:7}` —— 谓词能读出三种取值。

在域 AC 计数（硬规则 3 的枚举半边）：`goals/AC-*.md` 中 `goal: GOAL-926` 的记录 **9 条**（AC-1033..AC-1041），`status` 分布 `{draft: 9}` ⇒ 按 `inScopeAcsOf` 口径**在域 0 条**。

下游供给（枚举）：`tasks/` 中 `goal_ac: AC-1033..AC-1041` 的任务 **0 条**；正文提到九个载体路径任一的 **0 条**；全文提到 `GOAL-926` 的 **0 条**。

### 二、当前「未被覆盖」的到底是哪一句（逐字）

GOAL-926 正文 `## 退出条件` 首句，逐字：

> AC-1033..AC-1041 全部 achieved；其中 AC-1041 必须有来自上述同一项目多 checkout 实际开发流的可复核报告，且包括并发 admission、重叠 Touches 拒绝、disjoint control、续租/过期回收、旧 generation 的 release/result/landing 负控、fan-in 成功路径，以及 shadow 与实际决定对照且无第二次 Claim。

**未被覆盖的是这句里的两处，而不是整个目标：**

- **G1（结构）**：分句「**AC-1033..AC-1041 全部 achieved**」在判官眼里**没有任何在域 AC 承接** —— 九条判据记录全部是 `status: draft`，而 `inScopeAcsOf` 只收 `active|achieved|needs-human`。⇒ 判官在读**任何**在域 AC **之前**、也在调用语义判官之前，就返回 `insufficient`。本 Goal 正文里**没有**任何「保持 draft」的人工 hold 句，故这一句是纯机制后果，却是目标正文里唯一一处它从未写明的前置。
- **G2（内容）**：分句「**且包括并发 admission、重叠 Touches 拒绝、disjoint control、续租/过期回收、旧 generation 的 release/result/landing 负控、fan-in 成功路径，以及 shadow 与实际决定对照且无第二次 Claim**」要求的是**可复核报告里的七族读数**；承接它的 AC-1041 `expect` 把这些折成未定义的「all required positive/negative cases」，只点名了七族中的最后一族（"actual shadow-vs-decision readings without a second Claim"）。AC-1040 确实点名了 overlapping / disjoint / renewal / stale-generation / fan-in，但那是**测试载体**的行为（`plugin/test/goal926-multicheckout-validation.test.mjs`），**不是报告**的内容；AC-1035 / AC-1036 / AC-1037 / AC-1038 / AC-1039 各自覆盖一族机制，也都不要求报告逐族给读数。⇒ 一份**不含** {并发 admission、重叠 Touches 拒绝、disjoint control、续租/过期回收、旧 generation 负控、fan-in 成功路径} 任何一族的报告，按现有 AC 文字仍可同时满足 AC-1040 与 AC-1041。

### 三、为什么现有 AC 集合覆盖不了（代码锚点 + 枚举读数 + 负控制）

1. **口径**：`plugin/scripts/goal-driver.ts:620` 的 `inScopeAcsOf` 只收 `status ∈ {active, achieved, needs-human}`（`:624` 的谓词），`draft` 明确排除。
2. **判官**：`plugin/scripts/goal-sufficiency-judge.ts:53-54` —— 有退出条件、但 `inScopeAcs.length === 0` ⇒ **return "insufficient"**，语义半根本没被调用。⇒ 九条判据只要还是 draft（新增一条 AC 同样会是 draft），verdict 与「覆盖条件是否成立」**无关**。
3. **激活闸**：`packages/quay/src/core/criterion-capability.ts:40` 的第 3 轴 `uncertifiable-executed-artifact`（落痕在 `:611`）—— criterion 执行的 literal path 在运行树里不解析 ⇒ capability `not-evaluated` ⇒ store 拒绝 draft→active。⇒ 按住这九条 AC 的是**载体缺席 + 该闸**，不是任何人的 hold。
4. **实跑读数（本任务生成轮，`judgeCriterionCapability({root})` 九条全跑）**：九条结果**同形** `capability: "not-evaluated"` / `code: "criterion-capability-unevaluable"` / `rules: ["uncertifiable-executed-artifact"]`，且各自 executedPath 在今日树中**全部不解析**：
   - AC-1033 `scripts/analysis/goal926-claim-readiness-check.mjs`
   - AC-1034 `plugin/test/worker-claim-identity.test.mjs`
   - AC-1035 `plugin/test/worker-claim-admission.test.mjs`
   - AC-1036 `plugin/test/claim-fenced-landing.test.mjs`
   - AC-1037 `plugin/test/claim-lease-liveness.test.mjs`
   - AC-1038 `plugin/test/claim-settlement-recovery.test.mjs`
   - AC-1039 `plugin/test/claim-shadow-driver-observation.test.mjs`
   - AC-1040 `plugin/test/goal926-multicheckout-validation.test.mjs`
   - AC-1041 `scripts/analysis/goal926-multicheckout-evidence-check.mjs`

   **负控制**：同一 instrument 对一条载体真实存在的 criterion（`node --test plugin/test/claim-task.test.mjs`）返回 `capability: "read-only"`, `code: null` ⇒ 它不是「恒 not-evaluated」的仪器。
5. **下游供给为零**（见 §一）⇒ 九条判据目前**没有任何任务**在生产它们的载体，与 GOAL-924 那组「四条串行 carrier 任务」不同：这里不是排队长，是**没人排队**。

<!-- dedup-ref -->
相关的**不同对象**（不合并）：`gap-goal924-ac-activation-blocked-by-missing-test-carriers`（needs-human）处理 GOAL-924 的三条 draft AC 与四个缺失载体，并改 GOAL-924 正文两处；本任务的对象是 GOAL-926 的九条 AC 与 GOAL-926 正文，修订内容也不同（GOAL-926 没有可替换的人工 hold 句，且多出 AC-1041 七族定义这一处真实内容缺口）。`task-granularity-advice.ts` 对本文 Touches 的读数：`substantiveInputs: []` / `peers: []` / `mentions: []` ⇒ **none found**，无合并候选。

### 四、为什么提 (b) 而不是 (a)：新增 AC 在这条路上结构上不可能消掉这个读数

- 新 AC 若执行任何今日不存在的载体（新报告 / 新测试）⇒ 撞**同一道**能力闸 ⇒ 停在 draft ⇒ 在域集合仍为空 ⇒ verdict 不变；
- 新 AC 若改读今日存在的源码 ⇒ 只能证明「机制缺席」（这正是本 Goal 的命题本身），是用「读旧代码长什么样」冒充退出条件要的证据（硬规则 4 推论三的同族：实现了、测试绿了、但生产没跑过）；
- 新 AC 的编号会落在退出条件点名的 AC-1033..AC-1041 之外 ⇒ 目标正文与 AC 集合立刻不一致，还得再改一次正文；
- 即便把新 AC 直接以 `active` 创建，在域集合 = {新 AC}，仍不覆盖九条要求 ⇒ 判官会（正确地）从「机械 insufficient（空集）」变成「语义 insufficient」，读数换形而不消失。

(b) 的收益**不是**把 verdict 变绿（本提案做不到，也不声称），而是三件可核的事：

1. 把「空集合」从**不可解释的读数**变成**写明前置的读数**：`insufficient` 在本 Goal 上从此有确定含义（= 未在域），并写明它的终止条件（九个载体在 `goal/GOAL-926` 上落地 ⇒ 激活可用 ⇒ 语义半接管）；
2. 把 G2 从**不可判术语**（"all required positive/negative cases"）变成**机械可判的七族定义**，让 AC-1041 的判据有确定 referent —— 这是本提案真正补上的一处覆盖缺口；
3. 明确禁止三条假闭路（新增 AC / 放宽门槛 / 手工激活无载体的 AC），避免下一轮有人用它们把读数「消掉」。

### 五、逐字修订文本（两处，均为**追加**；`## 范围`、`## 独立验证与边界` 与退出条件原有文字**一字不动**）

**HUNK 1 — 在 `## 退出条件` 现有文字之后追加一段：**

> **可判定性前置（2026-12-21 补）**：本节点名的九条判据 AC-1033..AC-1041 在 goal store 中均为 `kind: criterion` / `goal: GOAL-926` / `status: draft`，且九条 criterion 各自执行的载体在今日树中都不解析 —— `scripts/analysis/goal926-claim-readiness-check.mjs`、`plugin/test/worker-claim-identity.test.mjs`、`plugin/test/worker-claim-admission.test.mjs`、`plugin/test/claim-fenced-landing.test.mjs`、`plugin/test/claim-lease-liveness.test.mjs`、`plugin/test/claim-settlement-recovery.test.mjs`、`plugin/test/claim-shadow-driver-observation.test.mjs`、`plugin/test/goal926-multicheckout-validation.test.mjs`、`scripts/analysis/goal926-multicheckout-evidence-check.mjs`。`inScopeAcsOf`（`plugin/scripts/goal-driver.ts:620`）只收 active/achieved/needs-human，draft 不在域；`goalSufficiencyVerdict`（`plugin/scripts/goal-sufficiency-judge.ts:53-54`）在在域集合为空时先于语义判官返回 `insufficient` ⇒ 每轮 `goal-round.jsonl` 的 `goal-sufficiency GOAL-926 insufficient` 是「未在域」读数，不是「覆盖不成立」判决；按住这九条 AC 的是载体缺席 + goal-store 判据能力闸（`criterion-capability.ts` 的 `uncertifiable-executed-artifact`），不是任何人工 hold。九个载体在 `goal/GOAL-926` 上落地后，draft→active 可用，充分性转由语义半判定。⛔ 不得用新增 AC、放宽本节证据门槛、或手工激活一条其判据执行不存在载体的 AC 来消除该读数。

**HUNK 2 — 在 `## 退出条件` 追加第二段，定义 AC-1041 `expect` 所用的术语：**

> **AC-1041 报告「all required positive/negative cases」的机械定义（2026-12-21 补）**：该短语 = 下列七族，**逐族各需报告里的独立读数**，同一段读数不得顶替两族：① 并发 admission；② 重叠 Touches 拒绝；③ disjoint control（同仓不相交 Touches 可同时获准）；④ 续租与过期回收（含 owner 活性判定）；⑤ 旧 generation 的 release / result / landing 三条负控；⑥ fan-in 成功路径；⑦ shadow 决定与实际决定逐项对照，且证明没有第二次 Claim。报告只写「全部通过」而不逐族给读数 ⇒ 不满足本句。

### 六、边界与预测（硬规则 4 推论四：给出若我错则结果会不同的对照）

- **本提案不让 verdict 变绿**，也不打算让它变。改 body ⇒ `sufficiencyCacheKey` 的语义输入（退出条件文本 / 范围节 / 标题；AC 集合不变）变化 ⇒ 下个 judge+look 周期在**新 key** 上再判一次，届时 verdict 仍应为 `insufficient`（在域仍为空）。**若在未落地任何载体的情况下看到 verdict 变成 `covered`，说明判官坏了**，请停用而不是庆祝。
- **可被证伪的预测**：改 body 后 `(GOAL-926, key)` 换实例 ⇒ `since` 重置 ⇒ 再过一整个 judge+look 周期，本 follow-up 机制会**再 spawn 一次、再 file 一条任务**（同形态、不同 key）。若届时并没有再 file，本预测失败，请按「机制不按我理解的方式消费 body」重判。
- **若人想真正解除阻塞**，唯一路径是让九个载体在 `goal/GOAL-926` 上落地（顺序无关，但每条都必须真的解析并成为读数）。当前仓库里承接这件事的任务是 **0 条**。本任务 ⛔ 不派发那些工作、⛔ 不创建任何载体。
- **本提案不改**：九条 AC 的 criterion/expect、任何 AC/GOAL 的 status、`## 范围` 与 `## 独立验证与边界` 两节、退出条件原有两句文字。

## Needs-Human

阻碍原因：GOAL-926 充分性 insufficient：在域 AC 集合为空

要人裁定的三件事：

1. **采纳 / 驳回 §五 的两处正文追加**（HUNK 1 可判定性前置；HUNK 2 AC-1041 七族机械定义）。两处都只是**追加**，⛔ 不删改退出条件原有文字。
2. **若驳回**，须给出可执行的替代之一，否则 GOAL-926 会继续停在 `insufficient`：① 认可「载体未落地期间 `insufficient` 是预期读数」并接受持续的 follow-up 立案；② 直接编排九个载体的生产工作（当前 0 条任务承接）；③ 授权把九条 AC 的 criterion 改指今日可评估的读数 —— ⛔ 但那只能证明机制缺席，不能冒充实现已存在。
3. **是否接受 §六 的预测**（改 body ⇒ 下个周期大概率再 file 一条同类任务）。

本任务 ⛔ 不写 goal store、⛔ 不翻任何 GOAL/AC 状态、⛔ 不创建任何载体、⛔ 不派发工作。

## AC

- [ ] AC1｜**两处追加真的进了 goal store 的 GOAL-926 正文（⛔ 不是手改 `goals/*.md`），五条子断言全真。** 取 `node packages/quay/bin/quay.js goal show GOAL-926 --json` 的 `body`，断言：① 含 `可判定性前置（2026-12-21 补）`；② 含九个载体路径中的**每一个**（逐条 `includes`，九条全真）；③ 含 `AC-1041 报告「all required positive/negative cases」的机械定义（2026-12-21 补）` 且含七族编号 `①`…`⑦`；④ 原文 `AC-1033..AC-1041 全部 achieved` 与 `Goal branch merge 由用户在独立验证完成后决定；本 Goal 不自动 merge` 仍在；⑤ 写入当轮复核九个载体路径仍全部不解析（`fs.existsSync` 九条全 false）—— 即前置陈述在写下时是真的。任一假 ⇒ exit 1。贴命令与五条断言的实际布尔值。
- [ ] AC2｜**改动恰为两处追加，其余节逐字未动。** 改前/改后各切 `## 范围` 与 `## 独立验证与边界` 两节正文，各算 sha256，断言两对两两相等；`## 退出条件` 原有的两句 text 改后仍逐字包含；贴 `git diff -- goals/GOAL-926-*.md`，证明 diff **只有新增行**（无删除、无改写）。任一不等 ⇒ exit 1。
- [ ] AC3｜**判官在【新 key】上重判过一次（⛔ 不以 verdict 变绿为成功判据）。** 改前记下 `.quay/goal-sufficiency-followup.json` 的 `entries["GOAL-926"].key`（立案当轮读数 `ed3aff06bcb406274eb6b3aea333dc5d7163bd8827e094f27933dbb583fe4757`）；改后用 `sufficiencyCacheKey` 对改后 body 重算 key 并断言 ≠ 旧 key；断言 `.quay/goal-sufficiency-cache.json` 里旧 key 条目仍在且逐字未变（历史不被改写）；再断言其后一轮 `goal-round.jsonl` 落一条 `goal-sufficiency GOAL-926` fact（若判定时该轮尚未跑，把读数记为 `not-yet-re-judged` 并写明最后一轮的 ts，**AC 保持未勾**）。**新 verdict 仍是 `insufficient` 属预期**：把新 key / verdict / 轮次逐字记进任务体即算满足。
- [ ] AC4｜**负控制两向（硬规则 2 的两半，缺一即红）。** ① **取假方向**：谓词 `grep -c '可判定性前置（2026-12-21 补）'`（对 `goal show` 的 body）改前 = 0、改后 = 1；谓词 `grep -c 'all required positive/negative cases'` 改前 = 0、改后 ≥ 1。② **零计数方向的对照**：同一读法对一条**已知为真**的样本必须命中 —— `grep -c 'AC-1033\.\.AC-1041 全部 achieved'` 改前 = 1 且改后 = 1（证明谓词能匹配本 body 的真实中文与标点，不是读不懂输入）。六次读数（命令 + 计数 + 时点）贴进任务体。

## DoD

**真实落地 = goal store 里的 GOAL-926 对象真的带上了 HUNK 1 与 HUNK 2 两段追加、原有退出条件文字与另两节一字未动、判官真的在一个新 key 上重判过一次，而全程没有任何 GOAL/AC 状态被翻、也没有创建任何载体** —— ⛔ 不是「任务体里写了一段待批的建议文本」。

1. **落地对象**：`quay goal show GOAL-926 --json` 读回的 `body` 同时满足 AC1 的五条子断言；写入经 goal store（`goal write` / goal-store 路径），⛔ 未手改 `goals/*.md`。
2. **可被打红**：AC2 两节 sha256 逐对相等 + diff 只有新增行；AC4 两向读数都在（改前 0 / 改后 1，且已知真样本恒 1）。
3. **判据不空转**：AC3 的新 key 与旧 key 条目并存 + 其后一轮的 goal-sufficiency fact（⛔ 不是缓存命中；⛔ 不以 verdict 变绿为成功）。
4. **前置陈述是当轮真读数**：AC1⑤ 的九个 `fs.existsSync` 全 false 读数与 AC1 的写入在同一轮取得（硬规则 4c：判据点名的量在验收那一刻还取得到）。
5. **⛔ 本任务不动任何状态、不造载体**：GOAL-926 保持 `active`；AC-1033..AC-1041 全部保持 `draft`；不翻任何 AC 为 achieved；不创建九个载体；不派发工作。

## Touches

- goals/GOAL-926-cross-machine-claim-safety-in-worker-driver-and-fan-in.md
- tasks/gap-goal926-draft-ac-set-invisible-to-sufficiency-judge.md
