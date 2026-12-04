---
id: gap-ac171-criterion-address-retired-goal-store-shim
title: AC-171 判据地址指向已删 shim（MODULE_NOT_FOUND）——重锚到 core/goal-store.ts 并让 goal gate 复位
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-171
---
## Proposal

**本轮逐字实测（2026-12-04，主检出 `/data/home/yale/work/quay`；这是直接测量，不是 ledger 尾巴）**

```
$ node packages/quay/src/goal-store.ts list
Error: Cannot find module '/data/home/yale/work/quay/packages/quay/src/goal-store.ts'
exit 1

$ node packages/quay/bin/quay.js goal gate AC-171 --root . --json
… "verdict": "fail" … "reason": "acceptance failed (exit 1) — … Cannot find module
'/data/home/yale/work/quay/packages/quay/src/goal-store.ts' …"
```

同一谓词换到实现真正的落点（控制臂：若「保证本身失守」，这里不会是 27）：

```
$ node packages/quay/src/core/goal-store.ts list | grep -c '"id": "AC-1[4-6][0-9]"'
27
$ node packages/quay/bin/quay.js goal list --json --no-evidence | grep -c '"id": "AC-1[4-6][0-9]"'
27
```

⇒ **保证仍在，死的是仪器。** AC-171 要的是「当前阶段 AC143–155 与下一阶段 AC156–169 共 ≥27 条已
成为 store 记录」。记录今天确实在：`quay goal list --goal GOAL-002` = 13、`--goal GOAL-003` = 14、
`--goal GOAL-001` = 0（13+14=27；第三条同时是谓词**能取假**的负控制）。判据只是仍指向 AC-911
之前的那条路径。

**成因（有提交号，不是推测）**：`fb1c1a240`（`refactor(core): delete 10 src-root forwarding shims;
repoint all consumers to src/core`，AC-911）删除了 `packages/quay/src/goal-store.ts`，实现下沉到
`packages/quay/src/core/goal-store.ts`。该提交按 import / 测试 spawn 扫了消费方，**没有扫 goal
criterion 的命令串**——判据是数据（YAML `criterion:` 块），不是 import，在代码里 grep 看不见它。

**为什么上一次的修没顶住**：`gap-goal-store-migrate-prose-phase-acs-to-records`（status: done，
`goal_ac: AC-171`）确实把 27 条记录迁进了 store，但它的验收读的是 **store 的内容**（list 能读出
27 条），从没读 **判据自己的地址能否解析**。AC-911 之后 store 内容没变、判据地址变了 ⇒ 这条
achieved AC 一旦离开复验域（GOAL-001 已 achieved、无 `long-term: true`），每轮被重跑、每轮记一次
fail，而故障面是 `MODULE_NOT_FOUND`，与「迁移真的丢了」同形（硬规则 3b：仪器坏伪装成被测量物坏）。

**修法（已裁：不重建 shim）**：重建 `packages/quay/src/goal-store.ts` 与 AC-911 方向相反，且
`plugin/scripts/import-graph-check.ts` 的 `retired-shim-file-reappears` fixture 会因此变红
⇒ 只能改判据地址。首选**同模块最小改址**：`packages/quay/src/goal-store.ts` →
`packages/quay/src/core/goal-store.ts`（verb 仍是 `list`、输出形态与 grep 谓词逐字不动）；
文档化 CLI 等价面 `quay goal list --json --no-evidence` 实测同为 27，可作备选。**每条只改地址**：
grep 谓词、`CAUSE=too-few-migrated-acs` 文案、`echo … >&2; exit 1` 同行形态、exit 码逐字保留。

**同族（按位置判，硬规则 2；本任务只报不批量改）**：`grep -rl 'packages/quay/src/goal-store\.ts'
goals/ | wc -l` = 24。这一族的清扫由在飞任务承载（见下），本任务只负责 AC-171 这一条。

<!-- dedup-ref -->
**去重与粒度**：机制级去重，`grep -l '^goal_ac: *AC-171' tasks/*.md` 只命中 done 的
`gap-goal-store-migrate-prose-phase-acs-to-records`（本任务正文已写明它为什么没顶住）。
相邻在飞任务两条、均 `status: ready`，其 AC 覆盖同一批地址清扫且 Touches 含本任务要改的 goal 文件：
`gap-ac174-criterion-address-retired-goal-store-shim`（`goal_ac: AC-174`）与
`gap-ac188-criterion-exec-paths-dead-and-carriers-frozen`（`goal_ac: AC-188`）。
**决定：separate** —— 驱动按 top-level `goal_ac` 判重，AC 级闭环需要一条自己挂 `goal_ac: AC-171`
的任务；若上述任一条已改好 AC-171 的地址，本任务退化为「重跑 gate + 留痕」的验证工作（读数仍须
由本次执行产出），不重复清扫那 20 条。
`task-granularity-advice.ts --touches goals/AC-171-migrate-live-phases-into-store.md --json`
→ `peers: []`、`mentions: []`（`goals/` 属非实质路径，调度不按它串行）。

## AC

- [ ] (a) AC-171 的判据真的通过：`node packages/quay/bin/quay.js goal gate AC-171 --root . --json` 输出 `"verdict": "pass"`（贴完整 JSON 原文）。
- [ ] (b) 只改地址、不改语义：`git diff <base>...HEAD -- goals/AC-171-migrate-live-phases-into-store.md` 的删/增行成对且差异只在命令地址；`grep -c 'packages/quay/src/goal-store\.ts' goals/AC-171-migrate-live-phases-into-store.md` = 0，`grep -c 'packages/quay/src/core/goal-store\.ts' goals/AC-171-migrate-live-phases-into-store.md` = 1；`grep -c 'CAUSE=too-few-migrated-acs' …` = 1、`grep -c '"id": "AC-1\[4-6\]\[0-9\]"' …` = 1（谓词与 CAUSE 文案逐字未变）。
- [ ] (c) 谓词仍能取假（负控制，枚举到读数）：`quay goal list --goal GOAL-002 --json --no-evidence | grep -c '"id": "AC-1[4-6][0-9]"'` = 13、`--goal GOAL-003` = 14、`--goal GOAL-001` = 0；三条读数逐条贴出。**三条若都等于 27，说明谓词被放宽，判红。**
- [ ] (d) 失败归因形态未破：`node --no-warnings --experimental-strip-types plugin/scripts/criterion-failure-attribution-check.ts --root .` exit 0（棘轮未上升），且 `grep -n 'CAUSE=too-few-migrated-acs' goals/AC-171-migrate-live-phases-into-store.md` 命中的那一行**同时**含 ` >&2; exit 1;`（贴该行原文）。
- [ ] (e) 同族只报不改：贴 `grep -rl 'packages/quay/src/goal-store\.ts' goals/ | wc -l` 的读数，并把 `plugin/scripts/` 下的命中逐条分类——`import-graph-check.ts` 的 `RETIRED_SRC_ROOT_SHIMS` 与 fixture 是**合法保留**，`criterion-failure-attribution-check.ts:19,292` 的文档串已 stale；**不得**批量替换。
- [ ] (f) 自检：`node --experimental-strip-types plugin/scripts/task-schema-check.ts tasks/gap-ac171-criterion-address-retired-goal-store-shim.md` exit 0。

## DoD

- AC-171 在**真实载体**（`goals/`，不是 fixture）上读两次并留痕：改址前 `goal gate AC-171 --json` = fail（`Cannot find module …/packages/quay/src/goal-store.ts`），改址后 = pass；两次 JSON 原文进任务 Notes（硬规则 4 推论三：判据必须读生产载体）。
- 判据没有被削弱：grep 谓词、`CAUSE=` 文案、exit 码、`echo … >&2; exit 1` 同行形态逐字保留，diff 里只有地址变化；⛔ 不得靠给判断加豁免名单求绿。
- 未重建 shim：`git ls-files packages/quay/src/goal-store.ts` 为空、`import-graph-check.ts` 的 `retiredShimHits` 为 0；未新增第二个地址解析检查器（该守卫由在飞的 AC-188 任务承载）。
- 若相邻在飞任务已先落地并改好地址，本任务以其**本次执行**的读数为准复跑 gate 并留痕；不得引用他人记录冒充自己的读数。
- 生产面再评估：合入 develop 后 goal-driver 的下一轮把 AC-171 记为 pass、不再为它立「真缺」任务——这一步只能在本任务落地后观察，不作为执行者的勾选项。

## Touches

- goals/AC-171-migrate-live-phases-into-store.md
- tasks/gap-ac171-criterion-address-retired-goal-store-shim.md

> 本任务只改 goal 记录数据（criterion 地址），不写代码/测试；判据地址解析的守卫由
> `gap-ac188-criterion-exec-paths-dead-and-carriers-frozen` 承载，故 Touches 里没有测试文件。
