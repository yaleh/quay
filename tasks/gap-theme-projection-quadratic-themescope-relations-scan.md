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

- [x] `node scripts/analysis/pec-009-scale-bench.mjs --repetitions 5 --out docs/analysis/pec-009-scale-bench.json` 重跑后，
      `growth.ops` 中 `projection.themes` 的 `classification` 不再是 `superlinear`（同一对数据集、同一 taskRatio≈3、
      同一 `MEASUREMENT_NOISE_FLOOR_MS`），且 `defects[]` 不再包含 `projection.themes`
- [x] 修复不改变投影语义：同一 store 上 themes 视图每行的 `nodeIds` / `relationIds` 集合与修复前**完全相同**
      （对 PEC-008 checker 的 fixture + 一个 300 主题/6000 关系的合成 store 各比对一次，集合逐行相等，序列化排序后比对）
- [x] `node scripts/analysis/pec-008-009-projection-scale.mjs --check` exit 0（PEC-008 段 16 臂全绿，PEC-009 段绿）
- [x] 代价可核：修复后同一次 bench 里 `projection.themes` 的 p50 在 3000 级输入上低于 1000 级输入的 4.5 倍
      （读数写进 `docs/analysis/pec-009-scale-bench.json`，不手写数字）

## Definition of Done

- [x] 上述四条判据实跑通过，命令与输出写入本任务 Evidence
- [x] 修复落点在 `themeScope` 的调用方（一次性建索引后按行取），⛔ 不改 `GraphStoreFile` 结构、⛔ 不引入缓存层/
      第二份图/外部图数据库（PEC-008 AC4 的 no-new-storage 约束继续有效）
- [x] 硬规则 5b：修完在**同一载体**里 grep「逐行全表扫 store.relations」这一形状的其它适用点，
      把命中数与前 3 条贴进提交（写不出这个数 = 只修了被报的那一处）

## Touches

- packages/quay/src/semantic/history-query.ts
- packages/quay/src/semantic/graph-projection.ts
- scripts/analysis/pec-009-scale-bench.mjs
- scripts/analysis/pec-008-009-projection-scale.mjs
- docs/analysis/pec-009-scale-bench.json
- plugin/test/pec-graph-projection.test.mjs
- tasks/gap-theme-projection-quadratic-themescope-relations-scan.md

## Evidence

### AC1 / AC4 — 重跑 bench，读数写进 artifact（不手写数字）

```
node scripts/analysis/pec-009-scale-bench.mjs --repetitions 5 --out docs/analysis/pec-009-scale-bench.json
# exit 0
```

`docs/analysis/pec-009-scale-bench.json`（提交版本）的 `growth.ops`，同一对 synthetic-1000 → synthetic-3000，
`taskRatio=3`，`linearBound=4.5`，`noiseFloorMs=5` —— 分类器、噪声底、数据集规模均未改动：

```
projection.themes    fromP50=35.739   toP50=124.418  timeRatio=3.481  linear-or-flat   （修复前 77.969 → 780.273, 10.007, superlinear）
projection.all       fromP50=140.512  toP50=495.865  timeRatio=3.529  linear-or-flat   （修复前 187.654 → 1150.947, 6.133, superlinear）
projection.timeline  fromP50=50.705   toP50=162.027  timeRatio=3.195  linear-or-flat
projection.residuals fromP50=29.441   toP50=108.493  timeRatio=3.685  linear-or-flat
superlinearOps=[]    defects=[]
```

- AC1：`projection.themes.classification=linear-or-flat`，`defects[]` 为空（不再含 `projection.themes`）。
- AC4：124.418 < 4.5 × 35.739 = 160.83（同一次 run 的两个读数，出自 artifact，未手写）。

### AC2 — 语义不变：索引版逐行等于修复前的两遍扫描

判据落成测试 `plugin/test/pec-graph-projection.test.mjs` → `the themes view's per-row scope is exactly what the
row-by-row scan returned`。参照实现是**修复前的两遍全表扫描，逐字保留**（`preFixThemeScope`；生产中已不存在，
因此不会与被测实现一起漂移）；比对对象是 `nodeIds`/`relationIds` 的**排序后序列化**。

```
node --test plugin/test/pec-graph-projection.test.mjs
ℹ tests 15  ℹ pass 15  ℹ fail 0
```

- PEC-008 checker 的 fixture store：逐行 0 处不同。
- 合成 store：300 主题 / **6000** 关系（300×10 任务：`belongs_to` 3000 + 主题→section 300 + task→section 2700），
  逐行 0 处不同；且 `secondPassHits>0` —— 每个 theme 的 scope 里有 9 条边只有**正确的第二遍**才找得到
  （两端都不是 theme，但两端都在 1-hop 邻域内），所以「相等」不是因为被比较的那一半从未生效。
- 同时经真实视图比对（`P.projectView({view:"themes"})` 的每行 vs 参照），覆盖**调用点**而不只是辅助函数。
- 负控制（判据能取假）：把 `themeScopeIn` 的第二遍删掉重跑 ⇒ 该用例 ✖ fail；恢复后 15/15 ✔
  （`md5sum` 证明恢复后的源码与负控制前的备份一致）。

### AC3 — 共用 checker

```
node --experimental-strip-types scripts/analysis/pec-008-009-projection-scale.mjs --check
summary: arms=25 pass=25 fail=0 not-evaluated=0 (blocking=0)
verdict: pass (exit 0)
```

PEC-008 段 16 臂全绿，PEC-009 段 9 臂全绿。

**同一次修复暴露的仪器缺陷也一并修在同一处**：`pec-009:self-bite` 的三条缺陷形状变异（删缺陷 /
无 follow-up / 无 falsifier）原本拿 **artifact 里现存的 `defects[0]`** 当变异对象 —— 本修复让 `defects[]`
合法地变空，这三条就变成「没有对象可变异」（其中两条直接抛 `TypeError`）。这正是硬规则 3b 的形状：一个
只在「上一轮刚好有缺陷」时才咬的负控制，其通过不携带信息。现在三条变异**自造被变异对象**（在副本上种一条
superlinear 读数 + 对应 defect），并先断言「未变异的种子能通过谓词」，否则下面的变异全是空转。

### 归因与 artifact 措辞（第二次提交）

修复让两条**生成式断言**失去真值，一并改掉（都是「说得比测得多」）：

1. `limits.knownBottlenecks[0].description` 原写死「the theme view remains the heaviest projection」；
   同一次 run 里 `projection.timeline`（162.027ms）已超过 `projection.themes`（124.418ms）。现改为
   `heaviestProjection(datasets)` 从样本里读：`"the heaviest projection in this run is
   projection.timeline (p50 162.027ms on synthetic-3000)"`；读不出样本时给 `not-evaluated`（⛔ 不回落成「没有」）。
2. `SUPERLINEAR_HYPOTHESES` 里 `projection.themes` 的假设仍描述已被删除的「每行扫全表两遍」形状 ——
   留着会把下一个调查者指向一个不再扫表的函数。假设与 falsifier 改写为现在的形状（一次建索引 +
   Σ 1-hop 邻域度数）；`projection.all` 也去掉「继承 themes 的二次项」的硬编码归因（改为读 `growth.ops`
   找真正超线性的视图）。

### DoD2 — 落点

- `history-query.ts`：新增 `buildThemeScopeIndex(store)`（一遍 `O(relations)` 建 `nodeId → 关系` 邻接表）与
  `themeScopeIn(index, themeId)`（按 1-hop 邻域取，代价 = 该主题实际**输出**的边量 → output-sensitive）。
  `themeScope(store, id)` 保留为单次调用站点的薄包装，语义不变。
- `graph-projection.ts:buildThemeRows`：**在行循环之前建一次索引**，每行改调 `themeScopeIn` —— 这就是原任务的
  逐行全表扫调用点。单个 theme 过滤的站点（`buildRelationRows` / `buildResidualRows` / `queryHistory`）保持原样。
- `GraphStoreFile` 结构未改；索引是调用内的临时结构，不落盘、不跨调用复用 ⇒ 不是缓存层、没有第二份图/外部图数据库。

### DoD3 — 硬规则 5b：同一载体里同形状的其它适用点

```
grep -rn "Object.values(store.relations" packages/quay/src/ --include=*.ts | wc -l
9
```

前 3 条命中：

```
packages/quay/src/semantic/history-query.ts:840:  for (const relation of Object.values(store.relations ?? {})) {
packages/quay/src/semantic/history-query.ts:1122:  for (const relation of Object.values(store.relations)) {
packages/quay/src/semantic/graph-projection.ts:428:  const relations = Object.values(store.relations ?? {});
```

9 条按「是否位于**逐行循环**内」分类：**2 条是同形状**，其余 7 条是每次查询/每次调用一次（顶层扫描）。

1. `themeScope` 的两遍扫描 —— 本任务已修（现为 `buildThemeScopeIndex`，每查询一次）。
2. `graph-projection.ts:1487 subjectOfResidual` —— **仍是逐行**：在 `buildResidualRows` 的 residual 行循环里
   （`:1580`）对每个 residual 全表扫 `store.relations` 找它的 subject。同形状，未在本任务修复，理由写明：
   本任务的读数是 `projection.themes`（修复前 ratio 10.0）；`projection.residuals` 在同一 run 里是
   3.685（`linear-or-flat`，上界 4.5），即该 term 在实测规模上尚未表现为缺陷。把未取读数的第二个函数一起改，
   是把「我认为它也是二次的」当成结论（硬规则 4 推论四），所以只记录、记为后续候选。

## ADR-007 暗轴记录

该轴仍暗,理由:本任务只改一个只读投影的索引方式（`themeScope` 的调用方一次性建索引后按行取），不改变包依赖方向（semantic→semantic 不变），L_D/L_G 在立项与本轮均未取读数。
