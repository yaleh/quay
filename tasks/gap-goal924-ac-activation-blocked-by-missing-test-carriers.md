---
id: gap-goal924-ac-activation-blocked-by-missing-test-carriers
title: GOAL-924 充分性 insufficient（在域 AC 0 条）跨一整个 judge+look 周期未变：三条退出条件在文字上已被
  AC-1025..AC-1027 逐条覆盖，而三条判据各点名一个今日树里不存在的 test carrier ⇒ Core 判据能力闸每轮按
  uncertifiable-executed-artifact 拒绝激活（triage 三条全判 activate、flips 三条全 ok:false）⇒
  提 option (b)：改 GOAL-924 正文两处（删掉无人实现的「保持 draft」人工 hold、补一条「可判定性前置」子句），⛔ 不新增
  AC、⛔ 不降证据门槛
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
  superseded_reason: GOAL-924 已 achieved（2026-12-20T23:57:11Z，all ACs achieved +
    sufficiency covered），AC-1025..AC-1027 均 achieved，goal-sufficiency-followup
    已无 GOAL-924 条目；本任务 AC/DoD 假定 GOAL-924 保持 active、三条 AC 保持 draft，前提消失。可判定性规则由
    AC-1042..AC-1044 承接。
  actorKind: mcp
---
**type:** proposal

## Proposal

**结论｜本任务提的是 option (b)：改 `GOAL-924` 的正文两处 —— ① 在 `## 退出条件` 末尾补一条「可判定性前置」子句；② 把末尾那段把「保持 draft」写成人工意图的句子换成机制陈述（同一句里的「不等于授权任何生产 remote 的实验性写入」逐字保留）。⛔ 不新增 AC、⛔ 不激活/退役任何 AC、⛔ 不改任何 AC 的 criterion/expect、⛔ 不降本 Goal 的证据门槛（多进程 conformance test / generation fencing / 可重放 shadow 三条要求一字不动）。**

### 一、触发读数（逐字，本任务生成轮当场取，2026-12-20T16:47Z 前后）

```
.quay/goal-sufficiency-followup.json  entries["GOAL-924"] = {
  "key": "2ef945ac340b3a775f579ffa5c9beb6348f642e16a0596fb07517cafc1300874",
  "since": "2026-12-20T16:26:36.293Z",
  "filedAt": "2026-12-20T16:47:05.954Z"      ← 本次 spawn 乐观写入（此前为 null = 此前无任何任务承接）
}

.quay/goal-round.jsonl（最后两轮，逐字）
  round 1 ts=2026-12-20T16:27:22.104Z  goal-sufficiency {"sufficiency":{"goal":"GOAL-924","verdict":"insufficient"}}
  round 2 ts=2026-12-20T16:47:30.216Z  goal-sufficiency {"sufficiency":{"goal":"GOAL-924","verdict":"insufficient"}}
```

负控制（同一抽取谓词对其它对象命中，证明它不是恒零/恒真，硬规则 2 的零计数半边）：`goal-round.jsonl` 全量 `goal-sufficiency` fact **266** 条，按 verdict 分布 `{covered:153, insufficient:108, not-evaluated:5}` —— 谓词能读出三种取值，`insufficient` 也确实在这条日志里被判过（不是只有 GOAL-924 才有的字面量）。

### 二、当前「未被覆盖」的到底是哪一句（逐字）

三条退出条件（`goals/GOAL-924-…md` 的 `## 退出条件` 节，逐字）：

> - AC-1025：共享 remote 的并发 admission 保证同 task 至多一个 owner、Touching-overlap task 至多一个同时获准，而 disjoint task 可同时获准；以受控 multi-process conformance test 证明。
> - AC-1026：reclaim 改变 owner identity/generation；旧 owner 的晚到 release 被 CAS 拒绝且不能删除新 claim。若最终 landing path 接受 claim-backed work，旧 generation 结果必须在该边界被拒绝；若该 path 实际不消费 claim identity，报告必须明确写出该范围边界，不能宣称已经 fencing work results。
> - AC-1027：单一、可重放的 shadow experiment 对比当前 snapshot decision 与候选 atomic protocol 的候选 verdict/拒绝原因/成本；证明实验不写生产 remote；并明确 shadow 不能替代并发隔离测试。

**先把话说准（否则本提案不可复核）**：这三条退出条件在**文字上**已被三条 AC 逐条 1:1 覆盖（AC-1025/AC-1026/AC-1027，`goal` 均为 `GOAL-924`，`kind: criterion`，`status: draft`）。所以本 Goal 的缺口**不是**「退出条件缺一条覆盖它的 AC」，而是：**这三条 AC 全部不在域（draft），在域集合为空 ⇒ 充分性判官的机械半直接输出 `insufficient`，语义半根本没有被调用**（下节有代码锚点与读数）。

被「未覆盖」的因此是**整块退出条件**，而覆盖它失败的那一句、也是本提案要动的那一句，逐字是（同文件末尾段）：

> AC-1025..AC-1027 在专用 red-first carrier/test artifact 落地前保持 draft；用户已授权 Goal active，不等于授权任何生产 remote 的实验性写入。

这句话把一个**机制事实**写成了**人工意图**：读它的人会以为「draft 是有人按住不放」。第三、四节给出读数证明**没有任何机制实现这个 hold**，真正按住这三条 AC 的是 goal-store 的判据能力闸。

### 三、为什么现有 AC 集合覆盖不了（枚举 + 计数 + 负控制，硬规则 3）

1. **口径（代码锚点）**：`plugin/scripts/goal-driver.ts:620-626` 的 `inScopeAcsOf` 只收 `status ∈ {active, achieved, needs-human}`，`draft` 明确排除；`plugin/scripts/goal-sufficiency-judge.ts:53-55` 的 `goalSufficiencyVerdict` 在 `inScopeAcs.length === 0` 时 **return "insufficient"**（此时根本不走语义半）。⇒ 三条 AC 只要还是 draft，verdict 就必然是 `insufficient`，与「退出条件是否被覆盖」**无关**。
2. **分诊读数（`goal-ring` 的 `triage`，round 2 逐字）**：三条 AC 的 decision **全部是 `activate`**，理由是「结构完备（goal 锚合法 + criterion 非空 + 无 posture）」。⇒ ⑧ draft-AC 分诊**根本没有把这当成 hold**（`hold` 只有在 goal 声明 posture 时才出）。
3. **激活被拒读数（`goal-ring` 的 `activationBlocked`，round 2 逐字）**：

```
[{"ac":"AC-1025","goal":"GOAL-924","cause":"criterion-capability-unevaluated","storeCode":"criterion-capability-unevaluable",
  "missingCarriers":["plugin/test/claim-overlap-race.test.mjs"],"rules":["uncertifiable-executed-artifact"],"carrierReading":"judged", …},
 {"ac":"AC-1026", … "missingCarriers":["plugin/test/claim-protocol-owner-fencing.test.mjs"], "rules":["uncertifiable-executed-artifact"], …},
 {"ac":"AC-1027", … "missingCarriers":["plugin/test/claim-protocol-shadow.test.mjs"], "rules":["uncertifiable-executed-artifact"], …}]
```

   以及 `flips` 三条 `{"to":"active","ok":false,…}`。store 侧的完整理由（criteria 相位 `reason` 字段逐字，三条只差文件名）：

> `criterion-capability-unevaluable: criterion refused BEFORE execution — it is not a reading. uncertifiable-executed-artifact: plugin/test/claim-overlap-race.test.mjs (does not resolve under the criterion's cwd, so its capability cannot be established (and the interpreter would report its absence as a plain failure, ⛔ not as not-evaluated)). Fix: make it a zero-side-effect reading (assert on a file/log/state); if a real one-shot proof is needed, run it explicitly with --allow-side-effects.`

   ⇒ **真正按住三条 AC 的是 `packages/quay/src/core/criterion-capability.ts` 的第 3 轴（`:40` 的 `uncertifiable-executed-artifact`、`:591` 的落痕）**，不是任何人。
4. **载体盘点（枚举，不抽样）**：三条 AC 的 criterion 共点名 **4 个** test carrier，今日树中**全部不存在**（`ls plugin/test/claim-*.test.mjs` 只命中既有的 `claim-task.test.mjs`）：
   - `plugin/test/claim-overlap-race.test.mjs`（AC-1025 第 1 个参数）
   - `plugin/test/claim-protocol-concurrency.test.mjs`（AC-1025 第 2 个参数；`activationBlocked` 只报了第 1 个就停下——**这一条是「读数没报全」的边界，不是「只需要一个文件」**）
   - `plugin/test/claim-protocol-owner-fencing.test.mjs`（AC-1026）
   - `plugin/test/claim-protocol-shadow.test.mjs`（AC-1027）
5. **缺口环也看不见它（零行 + 负控制）**：round 2 的 `goal-gaps` 共 **231** 行，按 goal 分布里 `GOAL-921:5` / `GOAL-920:4` / `GOAL-923:4` / `GOAL-001:11` …，而 **`GOAL-924` = 0 行**。原因在 `goal-driver.ts:1061` 的注释：「draft/superseded/retired 的 AC 不是缺口对象」。⇒ 这个 Goal 对缺口环**完全隐形**，唯一的信号就是本提案所消费的那条 sufficiency fact。
<!-- dedup-ref -->
6. **四个 carrier 由 4 条已立案任务串行供给**（不是没人管，是排队长）：`gap-claim-overlap-race-reproduction`（ready，无依赖）→ `gap-claim-protocol-shadow-experiment`（todo，deps: 上一条）→ `gap-claim-atomic-admission`（todo，deps: shadow）→ `gap-claim-owner-generation-fencing`（todo，deps: atomic）。⇒ AC-1027 要等第 2 条落地、AC-1025 要等第 3 条（它同时要 concurrency + overlap-race 两个文件）、AC-1026 要等第 4 条。**这四条都是本 Goal 名下的工作（`goal_ac` 已填），但它们的完成不会让充分性变绿——只会在最后一刻把三条 AC 一起送进在域集合。** ⇒ 在那之前，`insufficient` 会一轮一轮复读，而每读一次都有一次 spawn 机会。

### 四、为什么提 (b) 而不是 (a)：新增 AC 在这条路上**结构上不可能**消掉这个读数

- 新增一条能覆盖这三条退出条件的 AC，它的 criterion 必然要么 **(i) 执行今天不存在的载体**（conformance/fencing/shadow 的测试或报告）⇒ 撞**同一道**能力闸（`uncertifiable-executed-artifact`）⇒ 新 AC 也停在 draft ⇒ 在域集合仍为空 ⇒ verdict 不变；要么 **(ii) 读今天存在的源码**（如 `grep plugin/scripts/claim-task.ts`）⇒ 它只能证明**机制缺席**（这正是本 Goal 的命题，不是退出条件要的证据），那就是用一条读「旧代码长什么样」的判据冒充「并发隔离/owner fencing 已成立」——正是硬规则 4 推论三禁的「更新了、测试绿了、但生产没跑过」的同族造假。
- 所以 (a) 在这里不是一个更严格的选择，而是一个**要么无效、要么造假**的选择。(b) 的收益是别的种类的：(i) 把「空集合」从**不可解释的读数**变成**写明前置的读数**（硬规则 3b：`未在域` 必须与 `覆盖不成立` 可区分——今天它们同形，都是 `insufficient`）；(ii) 删掉一句**没有任何机制实现**的人工 hold（硬规则 9：守与不守在任何记录上都无法区分的规则，只能靠意志；而这里的读数 `triage=activate` 恰恰证明它没被守）。

### 五、逐字修订文本（两处，除此之外正文一字不动）

**HUNK 1 —— 在 `## 退出条件` 的三条 bullet 之后、`既有 completed tasks …` 那段之前，新增一段：**

> **可判定性前置（2026-12-21 补）**：三条判据各点名 test carrier（`plugin/test/claim-overlap-race.test.mjs` + `plugin/test/claim-protocol-concurrency.test.mjs` / `plugin/test/claim-protocol-owner-fencing.test.mjs` / `plugin/test/claim-protocol-shadow.test.mjs`），四个载体在今日树中都不存在。goal-store 的判据能力闸（`packages/quay/src/core/criterion-capability.ts` 的 `uncertifiable-executed-artifact`）因此在 carrier 落地前拒绝激活这三条 AC，`inScopeAcsOf` 的在域集合为空 ⇒ 充分性判官输出 `insufficient` 是**预期读数**，含义是【未在域】而非【覆盖缺口】。⛔ 不得用新增 AC、放宽本节证据门槛（多进程 conformance test / generation fencing / 可重放 shadow）或手工激活一条其判据执行不存在载体的 AC 来消除该读数；carrier 落地后 ⑧ 分诊会自动激活，充分性转由语义半判定。

**HUNK 2 —— 末尾段的第二句整体替换（第一句「既有 completed tasks …」逐字不动）：**

- 原文（逐字，改前，已在本轮读取中 `includes() === true`、出现次数 = 1）：

> AC-1025..AC-1027 在专用 red-first carrier/test artifact 落地前保持 draft；用户已授权 Goal active，不等于授权任何生产 remote 的实验性写入。

- 拟改为：

> AC-1025..AC-1027 的 draft→active 不由人工 hold 决定，而由 goal-driver ⑧ draft-AC 分诊 + goal-store 判据能力闸决定（每轮落痕于 goal-round 的 `triage` / `activationBlocked` / `flips`）；用户已授权 Goal active，不等于授权任何生产 remote 的实验性写入。

改动要点：删掉「保持 draft」这个无人实现的意图，换成**可核对的机制陈述**并点名落痕载体；「不等于授权任何生产 remote 的实验性写入」逐字保留（那是本 Goal 唯一的安全约束，不允许在编辑中丢掉）。

### 六、边界与预测（诚实，硬规则 4 推论四：给出若我错则结果会不同的对照）

- **本提案不让 verdict 立刻变 `covered`**，也不打算让它变。它让 `insufficient` 从「与覆盖缺口同形的复读」变成「有前置、有终止条件的读数」：四个 carrier 落地 ⇒ 三条 AC 自动激活（`triage=activate` 已证明 ⑧ 会做这件事）⇒ 在域集合非空 ⇒ 语义半接管。
- **预测（可被证伪）**：`sufficiencyCacheKey` 含 goal body 文本（`goal-sufficiency-judge.ts` 的 `sufficiencyCacheKey(goal, inScopeAcs)`），所以改 body 会让 `(GOAL-924, key)` 换实例、`since` 重置 ⇒ **再过一整个 judge+look 周期，本 follow-up 机制会再 spawn 一次、再 file 一条任务**（内容会是同一个 `insufficient`，但 key 不同）。若届时并没有再 file，本预测失败，请按「机制不按我理解的方式消费 body」重判。
- **因此若人不接受「再 file 一条」**，唯一有效的替代不是改文本而是**缩短那条 4 段串行链**（把 `gap-claim-protocol-shadow-experiment` 与 `gap-claim-atomic-admission` 的顺序/依赖放宽，或让 AC-1025 的 criterion 先只依赖一个文件）——那是另一次裁定，不在本提案内。
- **本提案不改**：三条 AC 的 criterion/expect、任何 AC/GOAL 的 status、`## 命题` / `## 范围` / `## 非目标` / `## 退出条件` 的三条 bullet 原文。

## Needs-Human

阻碍原因：GOAL-924 充分性 insufficient：在域 AC 集合为空

要人裁定的三件事：

1. **采纳 / 驳回 §五 的两处文本修订**（HUNK 1 新增「可判定性前置」段；HUNK 2 把「保持 draft」换成机制陈述）。两处都可改字，但 HUNK 2 **不得**丢掉「不等于授权任何生产 remote 的实验性写入」。
2. **若驳回**，须给出可执行的替代之一，否则本 Goal 会继续停在 `insufficient`：① 认可「carrier 未齐期间 `insufficient` 是预期读数」并明确接受持续的 follow-up 立案；② 处理那条 4 段串行 carrier 链（缩短/并行），让在域集合尽快非空；③ 把三条 AC 的 criterion 改指别的可评估载体（⛔ 不得改成读旧源码——那只能证明机制缺席）。
3. **是否接受 §六 的预测**：改 body 会换 sufficiency key ⇒ 下个周期大概率再 file 一条同类任务。接受则按 ① 处理，不接受则走 ②。

本任务 ⛔ 不写 goal store、⛔ 不翻任何 GOAL/AC 状态、⛔ 不派发 carrier 任务。

## AC

- [ ] AC1｜**两处修订已写入 goal store（⛔ 不是手改 `goals/*.md`），四条子断言全真。** 取 `quay goal get GOAL-924 --json`（或 `goal-store.ts get GOAL-924 --json`）的 `body`，断言：① 仍含 `AC-1025` / `AC-1026` / `AC-1027` 三个 id；② **含**新子句特征串 `可判定性前置（2026-12-21 补）` 与 `uncertifiable-executed-artifact`；③ **不含**旧句 `AC-1025..AC-1027 在专用 red-first carrier/test artifact 落地前保持 draft`；④ **含** `不由人工 hold 决定` 且 `不等于授权任何生产 remote 的实验性写入` 仍在。任一假 ⇒ exit 1。贴出取 body 的命令与四条断言的实际布尔值。
- [ ] AC2｜**改动恰为两处，其余节逐字未动。** 对 `## 命题` / `## 范围` / `## 非目标` 三节正文在改前、改后各切一次片并各算一次 sha256，断言三对两两相等；并贴 `git diff -- goals/GOAL-924-*.md`，证明改动只有 HUNK 1 / HUNK 2（frontmatter `origin` 若追加裁定说明，须在 diff 里单列并说明是记录用途）。任一不等 ⇒ exit 1。
- [ ] AC3｜**判官在【新 key】上重判过一次（⛔ 不以 verdict 变绿为成功判据）。** 改前记下 `.quay/goal-sufficiency-followup.json` 的 `entries["GOAL-924"].key`（立案当轮读数：`2ef945ac340b3a775f579ffa5c9beb6348f642e16a0596fb07517cafc1300874`）与 `.quay/goal-sufficiency-cache.json` 里该 key 的条目；改后断言 ① 原 key 条目仍在且逐字未变（历史不被改写）；② 出现一个**新** key 条目；③ 其后一轮 `goal-round.jsonl` 落一条 `goal-sufficiency` fact。**新 verdict 仍是 `insufficient` 属预期**（carrier 未落地 ⇒ 在域仍为空）：把新 key / verdict / 轮次逐字记进任务体即算满足；⛔ 不得为让它变绿而继续改文本、改判官 prompt 或激活 AC。
- [ ] AC4｜**负控制两向（硬规则 2 的两半，缺一即红）。** ① **零计数方向**：谓词 `grep -c '在专用 red-first carrier/test artifact 落地前保持 draft' goals/GOAL-924-*.md` 在**改前**必须 ≥1（证明它对一个已知为真的样本确实命中，不是读不懂输入）；② **取假方向**：同一谓词在**改后**必须 = 0，且 `grep -c '不由人工 hold 决定'` 改前 0 / 改后 1。四次读数（命令 + 计数 + 时点）贴进任务体。

## DoD

**真实落地 = goal store 里的 `GOAL-924` 对象真的带上了 HUNK 1 的新子句、且旧的人工 hold 句真的不在了，改动只有这两处，判官真的在一个新 key 上重判过一次，而全程没有任何 AC/GOAL 状态被翻** —— ⛔ 不是「任务体里写了一段待批的建议文本」。

1. **落地对象**：`goal-store` 读回的 `GOAL-924.body` 同时满足 AC1 的四条子断言；写入经 goal store（`quay goal write` / `goal-store.ts`），⛔ 未手改 `goals/*.md`。
2. **可被打红**：AC4 两向读数都在（改前 ≥1 / 改后 =0），且 AC2 的三节 sha256 逐对相等 —— 两个方向都能证明「这次改动是这两处，不是整篇重写」。
3. **判据不空转**：AC3 的新 key 条目 + 其后一轮的 `goal-sufficiency` fact（⛔ 不是缓存命中；⛔ 不以 verdict 变绿为成功）。
4. **证据留痕**：上述读数落成 `.quay/goal924-*` 证据文件或写进任务体，可被下一轮独立复算。
5. **⛔ 本任务不动任何状态**：不写 `GOAL-924.status`（保持 `active`）、不写 AC-1025/1026/1027 的任何字段（保持 `draft`）、不翻任何 AC 为 achieved、不派发 carrier 任务。

## Touches

- goals/GOAL-924-跨机器-claim-的-touches-原子准入与-owner-generation-fencing.md
- tasks/gap-goal924-ac-activation-blocked-by-missing-test-carriers.md

⛔ **无测试文件、不新增 `plugin/scripts/*` 检查器**：本任务无代码路径，产物是 **goal store 里 `GOAL-924` 的正文**，其判据是 AC1-AC4 的可执行谓词当场干跑（含 AC4 两向负控制），不进套件。四个 test carrier 是**下游 carrier 任务**的交付物（`gap-claim-overlap-race-reproduction` 等），不在本任务的 Touches 里 —— 本任务只动正文。`task-granularity-advice.ts` 对上面两条 Touches 的读数是 `substantiveInputs: [] / peers: [] / mentions: []`（`goals/*.md` 被该工具按非实质路径处理）⇒ 与任何在飞任务都不共享实质源文件，**none found**，无合并候选。
