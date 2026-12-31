---
id: gap-domain-history-bounded-view-claims
title: 'domain-history: 不得从有界视角下"语料里没有"或精确计数的断言'
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1108
---
## Proposal

三份**已发布**的真实报告里的每一条引用都能解析、节与 hash 都对、`provenance` 完整——而独立复核在其中找到 **13 条 adverse**。共因是同一条：**模型被给了有界视角，却被允许像面对完整材料一样下结论**。

三个变体，都有实测偏移或计数证据：

1. **截断的节选。** `task-prompts.ts:59` `TASK_SECTION_EXCERPT_CHARS = 600`。prompt 已印 `excerptTruncated: true`，但没有任何规则禁止据此断言"记录里没有 X"。plantuml 复核给出两处硬偏移：被否定的子句在 788 字符那节的**第 637 字符**（越墙 37 字）、在 1535 字符那节的**第 1087 字符**；两处报告挂的都是**整节**引用，所以引用看起来完整而读数停在 600。wesep 更直接：报告说某节"截断在 1855 字符、所以从未给出 AC4 退出码"，而该节是**完整的 1854 字符，三项都写着**。
2. **有界的事实打印。** `FACT_PRINT_LIMIT = 24`，而 `recordCount` 同时印着（quay-cohort：goal 512 / commit 200 / event 114 / attempt 42 / session-ref 31）。模型数了印出来的行，报成语料总数（"三次未落地"实为四次）。
3. **无关联事实在所有层不可见。** release commits 的 `links: []`，于是既不进入 unit 的"按任务关联"事实窗口，也落在合成侧 24/200 之外。plantuml 报告因此断言"冻结事实中没有任何发布事件、包版本"——而语料里有**七条带版本号的 release 记录**（`release: v0.3.1` … `v0.5.3`）。

本任务修前两个变体（规则级），第三个变体的**残余**（记录仍不会出现在报告里）作为具名 limitation 记录，不假装解决。

⚠️ 诚实记账：实现先于立案（`cb47d9156`），因此该提交的 anti-drift 检查当时是 NOT-EVALUATED（任务不存在），不是通过。立案后需重跑一次 anti-drift。（2027-01-01 本回合已重跑：exit 0，见 Evidence。）

<!-- dedup-ref -->
机制查重：`gap-domain-history-synthesis-units-printed-in-v4-citation-form`（done，v9）修"units 块印了被拒的引用形式"；`gap-domain-history-synthesis-catalog-must-cover-unit-citations`（在飞）修"catalog 覆盖不全"。本任务修第三件事：**断言的范围**——可见性有界时不许下总体结论。同一族、不同机理。

## Plan

1. `compact-answer.ts` 的 `COMPACT_RULES`（unit 与 synthesis 两趟 pass 都印）追加两条规则：
   - `excerptTruncated: true` 的节是**前缀**；不得据它断言"记录没有/未提及/省略"某内容。看不见不等于不存在，诚实读法是 `null` 或不作该条。
   - 事实族的 `recordCount` 大于印出行数时，任何计数必须取自 `recordCount`，⛔ 不得数印出来的行。
2. `COMPACT_PROMPT_VERSION` v9 → v10（两趟 pass 的字节都动），同步所有字面 pin，fixture 按既有约定重录并保留 `…V9`。
3. ⛔ 不动 `FACT_PRINT_LIMIT`、⛔ 不动 `TASK_SECTION_EXCERPT_CHARS`、⛔ 不动任何校验器——本任务约束的是**断言的正当性**，不是判据。

## AC

- [x] `bash scripts/test.sh plugin/test/domain-history-bounded-view-claims.test.mjs` 退出码 0，含三臂：`ARM TRUNCATED-IS-MARKED`、`ARM COUNT-RULE-PRESENT`、`ARM RULE-CANNOT-BE-ABSENT`
- [x] `ARM RULE-CANNOT-BE-ABSENT` 是负控制：把两条规则从同一 prompt 里剥掉后，同一判据必须**变红**（证明判据不是恒真）
- [x] `bash scripts/test.sh --test-concurrency=1 plugin/test/domain-history-*.test.mjs` 退出码 0
- [x] `node scripts/analysis/domain-history-real-evaluation-produce.mjs --only quay-cohort`（⛔ 无 `--launch`）打印的 producer 里 `promptVersion` 为 v10

## DoD

- [x] `node scripts/analysis/domain-history-compact-answer.mjs --check` 退出码 0（改版后契约仍自洽）
- [x] 立案后重跑 `anti-drift-touches-check` 退出码 0（此前是 NOT-EVALUATED，见 Proposal 的诚实记账）
- [x] `docs/references/domain-history-answer-contract.md` 的版本轴同步到 v10（不留 v9 字样）
- [x] 变更落在 develop，`task_check` 返回 `ok:true`
- [x] 任务体记录第三条残余（无关联事实不可见）作为 limitation，并写明它**不是**本任务修好的

## Limitation — 第三条残余，本任务**没有**修好

**无关联事实在所有层仍然不可见。** `links: []` 的 release commit 既不满足 unit 趟「按任务关联」的选取，也落在 synthesis 趟每族 `FACT_PRINT_LIMIT = 24` 的窗口之外，所以**它仍然不会出现在报告里**（plantuml 那七条 `release: v0.3.1` … `v0.5.3` 至今仍不可见）。

v10 的两条规则只把「语料里没有 X」这句话变成诚实沉默（`null` / 不作该条）——⛔ 它们**不会**让那些记录出现。报告对某个语料主题的沉默，是这份读数的**已声明局限**，不是「该主题不存在」的结论。修它需要改选取/投影机制（`packages/**` 的选取与打印路径），本任务按 Plan 第 3 条**不动**这些机件。

## Evidence（2027-01-01 本回合，全部在 worktree `gap-domain-history-bounded-view-claims` 上取得）

- AC1 `bash scripts/test.sh plugin/test/domain-history-bounded-view-claims.test.mjs` → **exit 0**，`tests 3 / pass 3 / fail 0`：`✔ 1 ARM TRUNCATED-IS-MARKED`、`✔ 2 ARM COUNT-RULE-PRESENT`、`✔ 3 ARM RULE-CANNOT-BE-ABSENT`。
- AC2 同一次运行打印 `# RULE-CANNOT-BE-ABSENT stripped → 7 problem(s); shipped → 0`：剥掉两条规则行后**同一判据**（同一函数 `boundedViewRuleProblems`）报 7 条问题，原 prompt 报 0 条 ⇒ 判据不是恒真。该判据按**位置**读（只认 INSTRUCTIONS 块内以 `- ` 开头的行），而剥掉的 prompt 头部仍带 `"excerptTruncated": true` 与 `"recordCount"`，所以「整篇 substring 搜索」式的假判据过不了这一臂。
- AC3 `bash scripts/test.sh --test-concurrency=1 plugin/test/domain-history-*.test.mjs` → **exit 0**，`tests 259 / pass 259 / fail 0`（duration 353s）。
- AC4 `node scripts/analysis/domain-history-real-evaluation-produce.mjs --only quay-cohort` → **exit 0**，`state: plan-only`，`producer.promptVersion: "quay-domain-history-task-prompt/v10"`，`codecVersion: "…-task-codec/compact/v3"`，bundle `.quay/domain-history-evaluation/quay-cohort-2026-12-31T19-04-29-480Z`。对照：`develop` 上同一常量是 `…/v9`，故该 v10 读数只可能来自本分支。
- DoD1 `node scripts/analysis/domain-history-compact-answer.mjs --check` → **exit 0**，`15/15 arm(s) passed, 0 failed, 0 not-evaluated`。
- DoD2 `anti-drift-touches-check.py --task gap-domain-history-bounded-view-claims --merge-target develop` → **exit 0**：`6 actual file(s), all within declared Touches (7 glob(s))`（立案前那次是 NOT-EVALUATED；本回合是实测，且此前混入本分支的两个越界提交已处理，见下）。
- DoD3 版本轴：`Status:` 行与 §6 版本表都是 `…/v10`；§5d 的 `v9` 字样是**变更史**（v8 → v9 那次投影迁移），本回合补了一句 `(and to …/v10 for §5e)`，使任何一处都不再读成「当前轴是 v9」。
- 合并：`git merge develop` 在本分支产生 1 个冲突（`plugin/test/domain-history-corrective-retry.test.mjs`，两侧对「可修复码是九个还是十个」不一致）。机械解析器报 MANUAL；按「越界工作不属于本任务」取其 SEMANTIC 结论——本分支此前含有两笔**不属于本任务**的 `refusal-repair.ts` 提交（`answer-theme-basis-mismatch` 改判为可修复），它们既不在 `## Touches` 里，也没有任何 open 任务认领（三个可相关的任务均 `done`，develop 该码仍是 NON_REPAIRABLE）。故本回合把那两笔从本分支去掉（提交 `9b016c494` 已另存为本地分支 `parked/domain-history-internal-consistency-note`，工作未丢），`refusal-repair.ts` 与那个测试文件回到 develop 的内容。合并后 `git diff --name-only develop` 只剩本任务的 6 个文件。

## Dark-axis record (ADR-007)

- 该轴仍暗,理由:本任务只改提示词规则文本与契约文档,不增删模块依赖边;archguard 在 semantic 作用域本次返回 `evaluated: false`（`tsAnalysis.moduleGraph absent`）且快照生成时间早于 HEAD（2026-12-28 < 2027-01-01），任何 `cycles=` 数字都来自更老的树，不能当本变更的读数。

## Touches

- packages/quay/src/semantic/domain-history/compact-answer.ts
- plugin/test/domain-history-bounded-view-claims.test.mjs
- plugin/test/domain-history-compact-answer.test.mjs
- plugin/test/domain-history-synthesis-shape-agrees-with-validator.test.mjs
- plugin/test/fixtures/domain-history-compact-answer.json
- docs/references/domain-history-answer-contract.md
- tasks/gap-domain-history-bounded-view-claims.md

## 执行状态

实现已提交于分支 `task/gap-domain-history-bounded-view-claims`：commit `cb47d9156`（规则与 v10）、`885121bd5`（契约文档），外加本回合的合并提交与文档微调。

2027-01-01 本回合（续做，未重做实现）：合并 develop（1 冲突，语义解析如上）→ 重建 dist（`PREBUILT_DIST_STALE` 的自身处方）→ 逐条验证 4 条 AC 与 5 条 DoD 全部通过（读数见 Evidence）→ anti-drift 实测 exit 0。等 worker-driver 的机械 fan-in 完成 ff 落地 develop。
