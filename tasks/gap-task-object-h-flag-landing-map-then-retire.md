---
id: gap-task-object-h-flag-landing-map-then-retire
title: 先出落点映射再退役由 CLI -h 帮助标志实体化出来的伪任务对象 tasks/-h.md
status: ready
labels: []
parent: null
children: []
extra: {}
---

## Proposal

`tasks/-h.md` 自 2026-10-31 起被 git 跟踪，其自身 Finding 已写明它是 CLI `-h` 帮助标志被当成任务 id 实体化出来的产物：空 body、无识别 shape、只自触自己。它在生产里仍有代价——`propagateDocBranchToDevelop` 的 `statusAtRef` 每轮对它执行一次 `git show develop:tasks/-h.md`（2026-12-18 spy 日志可证）。

本任务按 GOAL-921 的 S2 执行：**先产出落点映射，再删除**。删除属实体移除，按硬规则 5，必须先把该文件的每个独有词条映射到新正本，映射不全不得删。

## Contract

C1（映射先于删除）：先写出 `.quay/task-id-h-landing-map.json`，`terms` 枚举该文件的全部独有词条（至少：`-h` 伪任务对象、CLI 帮助标志被当成任务 id、finding shape 自触条目、promotion gate fourArtifacts/selfTouchOk 读数），`map` 把每个词条指向非空正本路径。

C2（删除后三处皆无）：工作树无 `tasks/-h.md`；`git ls-files tasks/-h.md` 为空；除 `goals/` 与 `tasks/` 之外的代码、文档、测试里对该路径的引用为 0。

C3（提交携带映射）：删除提交的 message 或同批文件里能读到完整映射，⛔ 不得单独删文件。

C4（引用不得只写 deleted）：若任何测试或夹具把它当样本使用，映射必须指向替代样本，而不是「已删除」。

measure   `.quay/task-id-h-landing-map.json` 的 `terms` 条数与 `map` 中非空落点条数；`git ls-files tasks/-h.md` 的行数；`git grep -l -- 'tasks/-h.md'` 在 `:!goals :!tasks` 范围内的命中数
band      删除后三处检查全为 0：工作树 `test ! -e tasks/-h.md` 成立、`git ls-files tasks/-h.md` 输出为空、`git grep` 无命中
invariant `map_before_delete = 1`（每个独有词条先有非空正本落点，映射不全不得删）
invariant `delete_commit_carries_map = 1`（删除提交说明或同批文件可读到完整映射）
invoke    `git rm tasks/-h.md`（同批提交 `.quay/task-id-h-landing-map.json`）
control   若某测试或夹具把它当样本，映射必须指向替代样本而非「已删除」；`git log --diff-filter=D -- tasks/-h.md` 可查到该删除提交
resume    先写映射载体 → 再删除 → 复跑三处检查；任一步完成即写盘

## Acceptance Criteria

- [x] AC1 `.quay/task-id-h-landing-map.json` 存在，`terms` 非空且每个词条都有非空落点。
- [x] AC2 `test ! -e tasks/-h.md` 成立，且 `git ls-files tasks/-h.md` 输出为空。
- [x] AC3 `git grep -l -- 'tasks/-h.md' -- . ':!goals' ':!tasks'` 无命中；若有命中，先打印前 3 条原文（硬规则 2），逐条处理后复跑为 0。
- [x] AC4 删除提交里能读到完整映射（贴进提交说明或同批文件），且 `git log --diff-filter=D -- tasks/-h.md` 可查到该提交。
- [x] AC5 在本地复跑 AC-997 的同款判据（读映射载体 + 三处检查）退出码 0。

## Definition of Done

- [x] 映射载体产出，并在删除提交里可见。
- [x] 删除提交在该任务分支上携带 `.quay/task-id-h-landing-map.json` 与 `tasks/-h.md` 删除，且可由分支历史检查确认。
- [x] 下一轮 goal 环 AC-997 转 pass。
- [x] 全量 suite 绿；若有测试引用该 id，已按 C4 指向替代样本而不是删断言。

## Touches

- `tasks/-h.md`
- `tasks/gap-task-object-h-flag-landing-map-then-retire.md`
- `scripts/analysis/goal918-exposure-audit.mjs`
- `docs/analysis/goal918-exposure-manifest.json`

## Needs-Human

**执行 2026-12-18T05:01:58.584Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：unsatisfiableUnannotatedAc=[删除已合入 develop，历史可查。]（连续 3 轮被结构上不可派的拦截挡住 ⇒ 作者/人改写；⛔ 不派 fix worker）

**更新 2026-12-18 — DoD 已修正，状态仍为 needs-human。**

- 原 DoD 要求“删除已合入 develop”，该项已改为任务分支可验证的删除提交及映射证据；其余 DoD 与 AC 保持不变。该内容修正不代表恢复派发资格或改变既有软停状态，仍需人工决定是否恢复/重新派发。

## Evidence

退役本体（映射 + 删除）已由同机制的先行任务落在 develop 上（`3b2f935d5`）。本任务本轮把 AC3/AC5 的**残余引用**清零——GOAL-918 exposure 分析（2026-12-20 落地，晚于退役两天）重新拼写了被退役路径，使 AC-997 判据自 12-20 起一直为红。

**AC1** — `.quay/task-id-h-landing-map.json` 存在（与删除同批提交 `3b2f935d5`），`terms` 5 条、逐条落点非空。AC-997 判据输出：
`{"terms":5,"map":{"h-flag-pseudo-task-object":"goals/AC-997-the-h-task-object-is-retired-only-after-a-complete-landing-m.md","cli-help-flag-parsed-as-task-id":"packages/quay/bin/quay.ts","finding-shape-self-touch-entry":"docs/references/task-schema-canonical.md","fourArtifacts-selfTouchOk-promotion-reading":"plugin/scripts/ready-pool-check.ts","spurious-empty-body-task-object":"docs/references/task-schema-canonical.md"}}`

**AC2** — `test ! -e tasks/-h.md` 成立；`git ls-files tasks/-h.md` 输出为空（0 行）。

**AC3** — 基线（处理前）`git grep -n -- 'tasks/-h.md' -- . ':!goals' ':!tasks'` 命中 **2 个文件 / 3 行**，前 3 条原文：
1. `docs/analysis/goal918-exposure-manifest.json:2327:      "change": "tasks/-h.md (a pseudo-task materialised by the CLI help flag) retired after a landing map",`
2. `docs/analysis/goal918-exposure-manifest.json:2401:          "path": "tasks/-h.md"`
3. `docs/analysis/goal918-exposure-manifest.json:2465:          "source": "tasks/-h.md (a pseudo-task materialised by the CLI help flag) retired after a landing map",`

生成器 `scripts/analysis/goal918-exposure-audit.mjs:325/331` 是同一机制的第二个文件。逐条处理：AC-997 行的 `change`/`source` 改为**描述该对象**（不再拼写路径），`checks` 由 `{check:"path-absent-at-ref", ref:"develop", path:"tasks/-h.md"}` 改为 `{check:"ref-file-matches", ref:"develop", path:".quay/task-id-h-landing-map.json", pattern:"\"h-flag-pseudo-task-object\""}`——用**落点映射这个 artifact** 证明退役，而不是命名被退役的路径（该行本身就在判据扫描面内，拼写它会让判据打回自己记录的那次退役）。复跑 `git grep …`：**exit 1，0 命中**。

**负控制（硬规则 2 的零计数半边）** — 把该 `pattern` 改成落点映射里不存在的词条 ⇒ `goal918-exposure-audit.mjs --check` 报 `FAIL row AC-997 checks: develop:.quay/task-id-h-landing-map.json no longer matches /"no-such-term-in-the-landing-map"/`、**exit 1**；还原后 `PASS on 16 rows`、**exit 0**。⇒ 该断言可被取假，不是恒真。

**AC4** — `git log --diff-filter=D --oneline -- tasks/-h.md` → `3b2f935d5 tasks: retire the -h pseudo task object after a complete landing map (AC-997)`；提交说明写明删除理由，同批文件即完整映射（`git show --stat 3b2f935d5`：`.quay/task-id-h-landing-map.json | 26 +` / `tasks/-h.md | 26 -`）。

**AC5** — 本地复跑 AC-997 同款判据（`node -e "…"`）**exit 0**，输出 `{"terms":5,…}`。

**C4** — 无测试/夹具把该 id 当样本；命中的两处是 GOAL-918 exposure 的只读分析脚本与其生成物，不是断言样本，故「替代样本」项不适用。

**Scoped 门** — 合并 develop 后在 worktree 上跑 `worker-driver.ts --verify-run`：`exitCode=0`、`classification=green`、`mustFix=[]`、`wallMs=41074`（argv 即 `test.sh --for-task <id> --allow-thin`）。
**registry-bare-filename-scan** — `PASS: … none in dead set (after=15)`，exit 0。
**anti-drift Touches** — 本任务改动的 4 个文件全部声明在 `## Touches`。

## ADR-007 暗轴记录

- L_D git-lens: `docLines=0 codeLines=28 ratio=0.000 verdict=PASS flagged=false`（`git diff --numstat develop...HEAD`；本 diff 只动注释/字符串与一个常量表，无依赖边变更）
- L_G：本 worktree 实跑 `git-lens-instrument.mjs lg --work-dir .` 返回 `NOT-EVALUATED(scope-not-evaluated: cannot read query manifest …/query/manifest.json)`（exit 3，「读不到」≠「0 cycles」）。

该轴仍暗,理由:本 diff 只改一个只读分析脚本的 AC-997 行与其生成物，不改 import 边 / SCC / 包 fan，L_G 图对本 diff 无增量。
