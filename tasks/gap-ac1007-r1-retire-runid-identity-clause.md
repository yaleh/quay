---
id: gap-ac1007-r1-retire-runid-identity-clause
title: R1 落点：AC-1007 criterion 撤掉 validate runId == carrier.runId，保留
  namespace/intact/stale/witness
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-920
  actorKind: mcp
goal_ac: AC-1007
---
**type:** proposal

## Proposal

R1 裁定已记录在 `gap-ac1007-carrier-runid-vs-latest-ruling` 的 Evidence（人 2026-12-22「按你的建议处理」）。本任务执行落点：从 `goals/AC-1007-*.md` 的 criterion 删除 `if(V.runId!==d.runId)bad.push('validate runId != carrier.runId');` 这一句，保留 namespace 一致、`intact` 哈希、stale 保留与 witness；不新建 AC、不改 AC-1004/AC-1006/AC-991。依据：deterministic 轮 `rep-20261221T161101Z-dec332` `latestPromotion.moved=false` 仍重写载体，而模型轮 `rep-20261221T150526Z-9937f0` `moved=true`，该恒等式在稳态下由设计保证为假；当前 exit 0 是 16:27 晋升造成的偶然重合，`refreshIntervalMinutes=720` 的下一次 deterministic 轮会再红。

## AC

- [ ] AC1｜criterion 已改：`grep -c "validate runId != carrier.runId" goals/AC-1007-*.md` = 0；同一 criterion 在当前树执行 ⇒ exit 0，stdout 仍含 namespace/refObjects/validator 三字段。
- [ ] AC2｜其余半边未丢：criterion 仍含 `validate intact`、`freshness.state`、namespace/refObjects 断言，以及 witness `plugin/test/goal920-report-stale-namespace.test.mjs`；逐条贴 `grep -c` 读数。
- [ ] AC3｜可证伪：把 carrier 的 `namespace.servedModel` 改一处 ⇒ 同 criterion exit 1；恢复后 exit 0。贴两臂 exit code。
- [ ] AC4｜记录裁定与读数：任务体写 9937f0（moved:true）/ dec332（moved:false）两条 run.json 字段原文与 AC-1007 statusLog；⛔ 不改 AC-1007 的 status（保持 achieved），⛔ 不改其它 AC。

## DoD

真实落地 = goal store 读回的 AC-1007 criterion 真的不再断言 runId 恒等，且 namespace/intact/stale/witness 仍在、可被改坏打红。任务体里写「已删除」不算。

## Touches

- goals/AC-1007-goal-920-冻结后的旧报告必须保留并读为-stale-且一份报告只能使用单一完整-extraction-命名空间.md
- tasks/gap-ac1007-r1-retire-runid-identity-clause.md
