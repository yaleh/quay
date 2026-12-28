---
id: gap-theme-projection-quadratic-themescope-relations-scan
title: themes 投影存在 O(themes×relations) 路径：themeScope 逐行全表扫关系（PEC-009 规模读数）
status: ready
labels:
  - gap
  - performance
  - scale
  - semantic
parent: null
children: []
extra: {}
depends_on:
  - PEC-009
goal_ac: AC-1092
---
## Finding

PEC-009 的规模读数（`docs/analysis/pec-009-scale-bench.json`）在 synthetic-1000 → synthetic-3000 这一对
（节点 2100 → 6300，比值 3.0）上给出一条**超线性**读数：

- `projection.themes` p50 ≈ 78ms → 773ms，**timeRatio ≈ 9.9**（线性上界 4.5）
- `projection.all`（四视图串行）随之 ≈ 190ms → 1193ms，比值 ≈ 6.3 —— 复合读数，归因到同一个 term

归因（假说，带可证伪条件）：`packages/quay/src/semantic/history-query.ts:themeScope` 对**每一个 theme 行**
都把 `store.relations` 全表扫两遍（第一遍找与 theme 节点相连的边，第二遍找两端都已入集合的边），
因此 themes 视图在「主题数与关系数同时随任务数增长」时是 O(themes × relations)。
可证伪对照：让关系数固定、只让主题数增长（或反之），若比值不随之塌回线性，则该归因不成立。

按 PEC-009 AC4 的处置口径：**保留失败读数，不缩小输入，把修复拆成本任务**。

## Acceptance Criteria

- [ ] `node scripts/analysis/pec-009-scale-bench.mjs --repetitions 5 --out docs/analysis/pec-009-scale-bench.json` 重跑后，
      `growth.ops` 中 `projection.themes` 的 `classification` 不再是 `superlinear`（同一对数据集、同一 taskRatio≈3、
      同一 `MEASUREMENT_NOISE_FLOOR_MS`），且 `defects[]` 不再包含 `projection.themes`
- [ ] 修复不改变投影语义：同一 store 上 themes 视图每行的 `nodeIds` / `relationIds` 集合与修复前**完全相同**
      （对 PEC-008 checker 的 fixture + 一个 300 主题/6000 关系的合成 store 各比对一次，集合逐行相等，序列化排序后比对）
- [ ] `node scripts/analysis/pec-008-009-projection-scale.mjs --check` exit 0（PEC-008 段 16 臂全绿，PEC-009 段绿）
- [ ] 代价可核：修复后同一次 bench 里 `projection.themes` 的 p50 在 3000 级输入上低于 1000 级输入的 4.5 倍
      （读数写进 `docs/analysis/pec-009-scale-bench.json`，不手写数字）

## Definition of Done

- [ ] 上述四条判据实跑通过，命令与输出写入本任务 Evidence
- [ ] 修复落点在 `themeScope` 的调用方（一次性建索引后按行取），⛔ 不改 `GraphStoreFile` 结构、⛔ 不引入缓存层/
      第二份图/外部图数据库（PEC-008 AC4 的 no-new-storage 约束继续有效）
- [ ] 硬规则 5b：修完在**同一载体**里 grep「逐行全表扫 store.relations」这一形状的其它适用点，
      把命中数与前 3 条贴进提交（写不出这个数 = 只修了被报的那一处）

## Touches

- packages/quay/src/semantic/history-query.ts
- packages/quay/src/semantic/graph-projection.ts
- scripts/analysis/pec-009-scale-bench.mjs
- docs/analysis/pec-009-scale-bench.json
- plugin/test/pec-graph-projection.test.mjs
- tasks/gap-theme-projection-quadratic-themescope-relations-scan.md

## ADR-007 暗轴记录

该轴仍暗，理由：本任务只改一个只读投影的索引方式，不改变包依赖方向（semantic→semantic 不变），L_D/L_G 在立项时未取读数。
