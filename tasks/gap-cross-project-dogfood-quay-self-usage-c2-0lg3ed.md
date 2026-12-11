---
id: gap-cross-project-dogfood-quay-self-usage-c2-0lg3ed
title: "[cross-project dogfood] buildSufficiencyFollowupPrompt states '正文缺非空 ##
  退出条件 节' whenever exit text is empty, so a combined-heading goal is…"
status: ready
labels:
  - gap
  - cross-project-dogfood
parent: null
children: []
extra: {}
---
## Proposal
Cross-project Quay dogfooding round `cpd-736818-1796953824871-0lg3ed` read the real usage artifacts of source project `quay-self-usage` and formed this hypothesis; an independent verifier and an independent refuter both returned `supported`.

**Claim**: buildSufficiencyFollowupPrompt states '正文缺非空 ## 退出条件 节' whenever exit text is empty, so a combined-heading goal is reported as missing the section, sending the author at the wrong fix.

**Quay-side components**: `plugin/scripts/goal-driver.ts`

**Why this is Quay-generic, not host-local**: the claim names Quay's own mechanism, not the source project's product; the source project is only where the failure became visible.

## Evidence
- `plugin/scripts/goal-driver.ts:2885` — exit === "" ? `${gid} 充分性 insufficient：正文缺非空 ## 退出条件 节`
- `plugin/scripts/goal-driver.ts:2899` — "(NONE — the goal body carries no non-empty `## 退出条件` section. That absence is ITSELF why the mechanical layer judged `insufficient`...)"
- `tasks/gap-goal918-exit-conditions-combined-heading-unreadable.md:17` — 阻碍原因：GOAL-918 充分性 insufficient：正文缺非空 ## 退出条件 节
- `tasks/gap-goal918-exit-conditions-combined-heading-unreadable.md:19` — 这句是 `buildSufficiencyFollowupPrompt` 按机械分支逐字选定的 card-facing 摘要 ... 退出条件的实质已经写下，只是挂在一个机械层读不到的合并标题下

- round: `cpd-736818-1796953824871-0lg3ed` (record `cross-project-dogfood@cpd-736818-1796953824871-0lg3ed::c2`)
- source project: `quay-self-usage`
- verifier verdict: `supported`; refuter verdict: `supported`

## Plan
1. Reproduce the claim from the cited positions above (the artifact that exposed it), then read the named Quay-side surface.
2. Either fix the mechanism, or record why the claim does not hold for Quay's own code — the round's refuter was satisfied, so "it is only that host" needs its own evidence.
3. Correct `## Touches` to the files the fix actually changes before editing them.

## Result

**Claim reproduced on Quay's own tree at the cited mechanism; its combined-heading instance is already fixed by the same round's `c1-0lg3ed`, and this slice removes the residual local re-derivation + adds the regression guard.**

### 一、复现（cited positions；行号漂移已核实）

claim 点名的是 `buildSufficiencyFollowupPrompt` 的 `exit === ""` 分支。在 c1 落地**之前**的源文件
（`git show 5b6d4b3a7^:plugin/scripts/goal-driver.ts`）里，该分支在 **2920** 行、NONE 哨兵在 **2933** 行
（任务 Evidence 记的 2885/2899 对应另一 revision / 装载体；按引用的**字符串**定位，行号漂移不影响复现）。
对合并标题 `## 统一指标与退出条件` + 1 条在域 AC 调同一函数，实测：

| 读数 | c1 之前（`5b6d4b3a7^`） | 当前 develop（c1 之后） |
|---|---|---|
| `goalSufficiencyVerdict` | `insufficient` | `not-evaluated` |
| prompt 含「正文缺非空 ## 退出条件 节」 | **true** | false |
| prompt 含 `(NONE` 哨兵 | true | false |
| 合并标题下的节体原文进 prompt | false | **true** |

⇒ claim 的机理成立：「句子由退出条件文本是否为空选定」；c1 之前合并标题读成空 ⇒ 卡片把作者支到
「补写新要求」，而实质早已写下（`tasks/gap-goal918-…` 正是该形态的实例）。

### 二、根因与现状（为什么当前树不再发作）

同一 dogfood 轮的 `c1-0lg3ed`（done，2026-12-11 10:58 落地 `5b6d4b3a7`）把 `exitConditionsText()` 的标题识别
改为段级谓词 `headingCarriesSegment`：`## 统一指标与退出条件` 现在可读 ⇒ `buildSufficiencyFollowupPrompt`
的 `exit === ""` 前提对合并标题不再成立，该句不再发出。

本仓 55 个 `kind: goal` 文件实测：51 个正文有提到 `退出条件` 的 `##` 标题，**51/51 被谓词接受，0 个
「写下了但读不到」**；0 个只在 `###` 下写（`splitSections` 只切 `##`）。

### 三、本切片改了什么（把「句子与裁决同源」变成可执行不变量）

原实现的 `mechanicalReason` 用 `exit === ""` **重推** `goalSufficiencyVerdict` 的机械分支（靠注释
「分支顺序与…一致」手工维持）——这正是 c2 的形态：**句子由一个本地重写的谓词选定**，谓词与裁决一旦漂移，
卡片就指错修法。改为直接问裁决：

- `verdict = goalSufficiencyVerdict(goal, inScopeAcs)`；
- `verdict !== "insufficient"` ⇒ 无机械句（语义裁决的卡片摘要仍由既有「quote VERBATIM」指令承载）；
- `verdict === "insufficient"` ⇒ 用裁决自己的谓词 `hasExitConditions(body)` / 零在域 AC 选句。

**行为差分**：对 develop 版与本切片各跑 18 组输入（合并标题 / 带限定语标题 / 否定标题
`## 教训回读（不是退出条件）` / `## 8. 退出条件` / 空节 / 无节 × 0/1 条 AC），提示词逐字相同
（`compared=18 diffs=0`）——只换选定来源，不改行为。

### 四、回归测试与负控制

`plugin/test/goal-sufficiency-followup.test.mjs` 新增 `c2:` 一条：合并标题 ⇒ ⛔ 不报缺节 + 节体原文进
prompt；真无节 ⇒ 同一句仍在（谓词两半都验）；另 4 组输入断言「机械句 ⟺
`goalSufficiencyVerdict === "insufficient"`」。负控制实跑：把 `plugin/scripts/goal-driver.ts` 回退到
`5b6d4b3a7^` ⇒ 新增测试**转红**（`AssertionError: 合并标题 ⛔ 不得被报成缺节`）；恢复后 17/17 pass。

### 五、AC 逐条

- AC1：第一节的真实载体读数（c1 前 = claim 的形态；行号漂移按引用字符串定位）。
- AC2：全部验证在本仓树上（本仓 `goal-driver.ts` 源码 + 本仓 GOAL-918 形态的合成载体 + 本仓 55 个
  `kind: goal` 扫描），不依赖 source project。

**Round 问句的直接回答**：claim 成立（在 c1 之前的本仓代码上可复现）；其合并标题实例已由同轮
`c1-0lg3ed` 修好；本切片补的是那句话的**选定来源**（裁决同源，而非本地重写谓词）与回归守卫，使
「合并标题被报成缺节」在这一面无法再静默回归。

## Acceptance Criteria
- [x] the Quay-side mechanism named in the claim behaves as the claim says (reproduce it from the cited positions)
- [x] the fix is verified on Quay's own tree, not only on the source project that exposed it

## Definition of Done
- the defect is fixed or shown not to exist, and the round's claim is answered in the task body.

## Touches
- `plugin/scripts/goal-driver.ts`
- `plugin/test/goal-sufficiency-followup.test.mjs`
- `tasks/gap-cross-project-dogfood-quay-self-usage-c2-0lg3ed.md`

## Dark Axis
该轴仍暗,理由:本切片只改 goal-driver 内「card-facing 机械句由哪个谓词选定」一处及其回归测试；无新增模块、无新增/删除 import 边，包间依赖拓扑未变，L_D/L_G 无新读数可采。
