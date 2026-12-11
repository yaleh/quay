---
id: gap-cross-project-dogfood-quay-self-usage-c1-0lg3ed
title: "[cross-project dogfood] goal-driver only reads exit conditions under a
  heading literally starting `退出条件`; a `## 统一指标与退出条件` section reads as…"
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

**Claim**: goal-driver only reads exit conditions under a heading literally starting `退出条件`; a `## 统一指标与退出条件` section reads as absent and the verdict is insufficient before any AC is read.

**Quay-side components**: `plugin/scripts/goal-driver.ts`

**Why this is Quay-generic, not host-local**: the claim names Quay's own mechanism, not the source project's product; the source project is only where the failure became visible.

## Evidence
- `tasks/gap-goal918-exit-conditions-combined-heading-unreadable.md:27` — 二级标题依次为：`命题`、`范围`、`非目标`、`统一指标与退出条件` —— 没有任何一节的标题逐字等于 `退出条件`
- `tasks/gap-goal918-exit-conditions-combined-heading-unreadable.md:39` — extractSections() 的正则要求标题逐字以 `退出条件` 开头 ... ⇒ `hasExitConditions()` 返回 false ⇒ `goalSufficiencyVerdict()` 直接 `return "insufficient"`，根本不读在域 AC
- `plugin/scripts/goal-driver.ts:1154` — ⛔ 退出条件**不开**该项：`hasExitConditions` 是机械可证层，其语义不得因本次改动而变。
- `plugin/scripts/goal-driver.ts:1175` — const all = extractSections(body, "退出条件");
- `plugin/scripts/goal-driver.ts:1206` — if (!hasExitConditions(String(goal.body ?? ""))) return "insufficient";

- round: `cpd-736818-1796953824871-0lg3ed` (record `cross-project-dogfood@cpd-736818-1796953824871-0lg3ed::c1`)
- source project: `quay-self-usage`
- verifier verdict: `supported`; refuter verdict: `supported`

## Plan
1. Reproduce the claim from the cited positions above (the artifact that exposed it), then read the named Quay-side surface.
2. Either fix the mechanism, or record why the claim does not hold for Quay's own code — the round's refuter was satisfied, so "it is only that host" needs its own evidence.
3. Correct `## Touches` to the files the fix actually changes before editing them.

## Result

**Claim reproduced on Quay's own tree, then fixed.** 复现读的不是 source project 的产物，而是 `plugin/scripts/goal-driver.ts` 本体 + 本仓真实 GOAL 载体。同一进程里对同一 body 各调一次 `goalSufficiencyVerdict`（before = 把 `git show develop:plugin/scripts/goal-driver.ts` 复制成临时探针模块，after = 工作树版；探针用完即删，工作树无残留）：

| probe | before | after |
|---|---|---|
| `goals/GOAL-918-…md` 真实 body（标题 `命题/范围/非目标/统一指标与退出条件`） | `insufficient` | `not-evaluated` |
| 合成 `## 统一指标与退出条件` + 1 条在域 AC | `insufficient` | `not-evaluated` |
| 合成 `## 退出条件`（回归） | `not-evaluated` | `not-evaluated` |
| 负控制 `## 教训回读（不是退出条件）` | `insufficient` | `insufficient` |

**机理**：`exitConditionsText()` 走 `extractSections(body, "退出条件")`，其正则要求标题**逐字**等于 `退出条件`（后接水平空白即换行）；`## 统一指标与退出条件` 以 `统一指标与` 开头 ⇒ 读不到 ⇒ `hasExitConditions()` false ⇒ `goalSufficiencyVerdict` 在**任何在域 AC 被读之前** `return "insufficient"`。这正是硬规则 3b 的镜像形态：不是把「读不懂」伪装成合格，而是把「写下了」读成「没写」，目标静默卡死。

**修法**（`plugin/scripts/goal-driver.ts`）：
1. 把「按 `## ` 切节」收成**唯一一份** `splitSections()`（原 `extractSections` 内联的那条正则搬到那里）；`extractSections` 降为它的谓词过滤，`范围` 的前缀行为逐字不变。
2. 新增段级谓词 `headingCarriesSegment(heading, segment)`：以 `与/和/及/、/,/，///` 切段、剥掉段尾的括号限定语后，**某一段逐字等于**该名。`isExitConditionsHeading` 是它对 `退出条件` 的薄包装。
   - 接受：`退出条件`、`退出条件（终态）`、`统一指标与退出条件`、`退出条件与元机制回读`。
   - ⛔ 拒绝：`教训回读（不是退出条件）` / `非退出条件`——这是本仓 GOAL-909/910 的**真实**标题，所以必须按「段」判而不是 `includes()`，否则会把「不是退出条件」读成退出条件节。
3. 同文件**兄弟实例**（硬规则 5b）：`businessObjectiveText()` 原先用逐字正则取 `## 业务目标`，`## 业务目标（…）` 同样被读成「没写下」；改用同一谓词。全库 0 个 GOAL 用带限定语的该标题 ⇒ 零 blast radius（负控制见下）。

**三态语义不变**：判不出仍取 `insufficient`，该方向没有放宽；变的只有「这一节在哪」的识别面（谓词只扩识别，不产 `covered`）。

**影响面实测**（本仓 55 个 `kind: goal` 文件，同一探针对 before/after 各扫一遍）：**恰好 1 个** verdict 改变 —— `GOAL-918: insufficient -> not-evaluated`；其余 54 个逐条不变。修后仍 `insufficient` 的 4 个（GOAL-004/006/901/902）正文**没有任何**标题提到 `退出条件` ⇒ 没有遗留的「写下了但读不到」。两个含 `（不是退出条件）` 标题的 goal（GOAL-909/910）照旧读到它们真正的 `## 退出条件` 节。

**测试**（`plugin/test/goal-sufficiency-gate.test.mjs`，`node --no-warnings --experimental-strip-types --test …` ⇒ 7/7 pass）：新增 3 条钉住修法本身——
- 退出条件标题形态：4 个正控制（逐字 / 段尾限定语 / 合并在前 / 合并在后）+ 3 个负控制（`（不是退出条件）`、空合并节、散文提及）；
- 合并标题下的节体**逐字进判官 prompt**（不只是布尔可读——否则修好的只是布尔，判官仍无输入）；
- `## 业务目标（…）` 兄弟实例：无该节时 prompt 仍显式说「未写下」（⛔ 不拿整篇 body 顶替）。

**负控制实跑**：把 `plugin/scripts/goal-driver.ts` 回退到 develop 版、只留测试改动 ⇒ 新增的退出条件两条**转红**（4/7，其余 4 条仍绿，即断言测的是修法不是常量）；`业务目标` 一条在 before 探针上实测 `before carries text=false / before says NOT WRITTEN=true`，after 相反。

**Round 问句的直接回答**：claim 成立，且**不是**只对 source project 成立——它就在本仓 `goal-driver.ts`，用本仓 GOAL-918 真实载体复现并修好。附带影响：needs-human 提案 `gap-goal918-exit-conditions-combined-heading-unreadable`（选项 b：拆 goal 正文标题）里的**机械层论据**已由本切片解除——拆标题仍是内容层改进（把测量口径与终态条款分开喂判官），但不再是机械层能读到退出条件的**前提**。

## Acceptance Criteria
- [x] the Quay-side mechanism named in the claim behaves as the claim says (reproduce it from the cited positions)
- [x] the fix is verified on Quay's own tree, not only on the source project that exposed it

## Definition of Done
- the defect is fixed or shown not to exist, and the round's claim is answered in the task body.

## Dark Axis
该轴仍暗,理由:本切片只改 goal 正文的节标题识别谓词（同文件内；无新增模块、无新增依赖边，反向还撤掉了一条 goal-driver → regex-escape 的 import 边），模块拓扑与包间依赖未变，L_D/L_G 无新读数可采。

## Touches
- `plugin/scripts/goal-driver.ts`
- `plugin/test/goal-sufficiency-gate.test.mjs`
- `tasks/gap-cross-project-dogfood-quay-self-usage-c1-0lg3ed.md`
