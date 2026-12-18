---
id: gap-ac998-criteria-parallel-ab-rerunnable-carrier
title: AC-998：判据并行的同判据集 A/B 必须由仓库脚本可独立重跑，且载体读数与两处引用点同源
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-998
---
**type:** proposal

## Proposal

**Finding（2026-12-18 实测）：AC-998 的判据此刻为真，环报的缺口不是判据红，而是「零 goal_ac 载体」。**

- 判据读数：`.quay/gate-events.jsonl` 里 AC-998 最近 5 条 `gate=goal` 事件全为 `pass`（最近一次 `2026-12-18T07:42:29.230Z`，`acceptance passed (exit 0)`）。本树用判据原文 `node -e` 跑，exit 0，读出 `verdict=adopt`、N=1 `142608ms` / `timeout_count=0`、N=4 `68818ms` / `timeout_count=0`，两臂 `criteria_count=40`，三处 `criteria_set_fingerprint` 同为 `de3bb25d601128ab8755c89a335801c938056c3110083126d7b2e738a4907c07`。
- 缺口成因（`plugin/scripts/goal-driver.ts` 的 `computeGoalGaps` + `acCarrierGate`）：AC-998 于 `2026-12-18T04:54:26Z` 激活，晚于 `AC_CARRIER_RULE_EPOCH_MS` ⇒ 零 `goal_ac` 链接被判 `unlinked-postrule`；唯一认领 `gap-goal-ring-criteria-parallel-controlled-ab` 已 done 但 frontmatter 里没有 `goal_ac` ⇒ 判据 pass 也翻不动 `active→achieved`（`goal-driver.ts` 的 I2 翻转只放行 `backed` / `unlinked`），于是环每轮落 `gap` 态并 spawn 一个 gap-filing agent。本任务就是那条带 `goal_ac: AC-998` 的载体。

**第二个缺陷：载体不可独立重跑，且两处引用点的数字在载体里查不到。**

- `git log -- .quay/goal-criteria-parallel-ab.json` 只有一次手工提交（`7eba02827`），仓里没有产生它的脚本 ⇒ GOAL-921 退出条件⑤「每条结论的载体都能被独立重跑」不成立。
- 引用点与载体不同源：`plugin/scripts/drivers.yml` 的 `criteria_concurrency: 4` 注释与 `plugin/scripts/goal-driver.ts` 的 `goalCriteriaConcurrency` 文档都写「N=4 相位 49,068ms vs N=1 132,687ms」，而载体 `arms[]` 记的是 `68,818` / `142,608`（`generatedAt` `05:20:27`，窗口 `05:16:56 → 05:20:27`）。前一组数字只活在前一个任务任务体的「复跑」一行（三次运行里的末次），读者从载体上取不到 ⇒「与载体一致」这句话在真实载体上恒假。

**做法（一个机制，三件）**

1. 新增 `scripts/goal-criteria-parallel-ab.mjs`：用与 pass 1 同一谓词从 goal store 取判据集，对**同一有序集合**跑 N=1 与 N=4 两臂，复用 `gateCriterion` 与 `createOrderedGatePool`（⛔ 不复制第二份实现），写出载体：`arms` 恒两条、三处指纹写入、每臂记 `criteria_count` / `criteria_phase_ms` / `timeout_count` / 窗口 / `host_load`，每次运行另记进 `runs[]`，使任何被引用的数字都能在载体里逐字定位。判据集不可比或负载读不到 ⇒ `not-evaluated` + 非空 `reason`，⛔ 不以 0 或 `adopt` 的形态顶替。
2. 用该脚本重新生成 `.quay/goal-criteria-parallel-ab.json`。`adopt` 只在 N=4 相位严格小于 N=1 且超时条数不增时成立；新鲜读数若不支持 `adopt`，如实写 `reject` / `not-evaluated` 并把两处引用点的数字按载体更正（⛔ 不为让配置自洽而挑一组好看的读数）。生产是否继续并行由人裁定，执行者只负责让载体与引用点同源。
3. 单测 `scripts/goal-criteria-parallel-ab.test.mjs` 钉住判决面：N=4 不更快 ⇒ 不得 `adopt`；两臂指纹不等 ⇒ 实验作废且 `reason` 非空；`runs[]` 与 `arms[]` 的读数可互相定位。

<!-- dedup-ref -->
与既有认领 `gap-goal-ring-criteria-parallel-controlled-ab`（done）是**同承载、不同机制**：那条交付实验与并行实现，本条交付可重跑的产生器与「载体 ↔ 引用点」同源。同 goal 下 `gap-ac995-…-rerunnable-carrier` 与 `gap-ac996-…-independent-replay` 是各自 AC 的同类缺口，按独立验收分开立案。

## 完成记录（2026-12-18 真实执行）

命令原文（在任务 worktree 根 `/home/yale/work/quay-worktrees/gap-ac998-criteria-parallel-ab-rerunnable-carrier` 执行）：

```
node --experimental-strip-types scripts/goal-criteria-parallel-ab.mjs
node --experimental-strip-types scripts/goal-criteria-parallel-ab.mjs --out <tmpdir>/.quay/goal-criteria-parallel-ab.json
node --experimental-strip-types scripts/goal-criteria-parallel-ab.mjs --check
node --test scripts/goal-criteria-parallel-ab.test.mjs
```

载体读数（逐字取自 `.quay/goal-criteria-parallel-ab.json`，`generatedAt` = `2026-12-18T08:11:21.112Z`）：

- `criteria_set_fingerprint` = `de3bb25d601128ab8755c89a335801c938056c3110083126d7b2e738a4907c07`（顶层 + 两臂三处同值）
- 臂 N=1：`criteria_count=40`、`criteria_phase_ms=137978`、`timeout_count=0`，窗口 `2026-12-18T08:08:02.462Z → 2026-12-18T08:10:20.440Z`，`host_load` `evaluated=true` / `samples=70` / 1m-load `48.82..162.16` / `parallelism=128`
- 臂 N=4：`criteria_count=40`、`criteria_phase_ms=60671`、`timeout_count=0`，窗口 `2026-12-18T08:10:20.441Z → 2026-12-18T08:11:21.112Z`，`host_load` `evaluated=true` / `samples=32` / 1m-load `161.26..179.33` / `parallelism=128`（两臂区间重叠 ⇒ 可比）
- `runs[]` 两条（`run_index` 0/1），与 `arms[]` 的 `criteria_phase_ms` / `timeout_count` / `criteria_count` / 窗口同值
- `verdict=adopt`：N=4 相位 137978ms → 60671ms 严格更短，超时条数 0 → 0 不增

AC1 的独立重跑（`--out` 到 tmpdir）同样真实执行：exit 0；以该 tmpdir 为 cwd 跑 AC-998 的 `criterion:` 原文 exit 0，stdout = `{"verdict":"adopt","arms":[{"n":1,"ms":152780,"timeouts":0},{"n":4,"ms":59136,"timeouts":0}]}`。

## Acceptance Criteria

- [x] AC1 `node --experimental-strip-types scripts/goal-criteria-parallel-ab.mjs --out <tmpdir>/.quay/goal-criteria-parallel-ab.json` 退出码 0；随后以 `<tmpdir>` 为 cwd 跑 AC-998 的 `criterion:` 原文，退出码 0 且 stdout 含 `verdict` 与两臂读数。
- [x] AC2 载体自洽：`arms.length===2`、`arms[].n` 依次为 1 与 4、两臂与顶层三处 `criteria_set_fingerprint` 相等、每臂 `criteria_count>0` 且 `criteria_phase_ms>0` 且 `timeout_count` 为非负数字（`node -e` 断言，exit 0）。
- [x] AC3 载体可定位每一次运行：`runs.length>=2`，每条含 `window_start`、`window_end`、`criteria_phase_ms`、`criteria_count`、`timeout_count`；`arms[]` 的 `criteria_phase_ms` 与 `timeout_count` 能在 `runs[]` 中找到同值记录（`node -e` 断言，exit 0）。
- [x] AC4 引用点同源：`plugin/scripts/drivers.yml` 与 `plugin/scripts/goal-driver.ts` 中被引作 A/B 结果的两个毫秒数与超时/条数读数，都能在 `.quay/goal-criteria-parallel-ab.json` 的 `arms[]` 里逐字找到；删掉载体或改任一侧数字，该断言非零退出（正负两臂都跑一遍）。
- [x] AC5 `node --test scripts/goal-criteria-parallel-ab.test.mjs` 退出码 0，且其中至少有一条负控制：把 N=4 的相位时长改成不小于 N=1，判决函数必须给出非 `adopt` 且 `reason` 非空。
- [x] AC6 本任务文件带顶层 `goal_ac: AC-998`（`grep -c '^goal_ac: AC-998$' tasks/gap-ac998-criteria-parallel-ab-rerunnable-carrier.md` 输出 1）。
- [ ] AC7 AC-998 的达成翻转由环的 I2 在下一轮写入（`acCarrierGate` 见到 done 的 `goal_ac` 载体 ⇒ `backed` 才放行）；执行者只能证明载体侧读数成立（待外部）。

## Definition of Done

- [x] 生成器与单测在仓里，任何人用同一命令即可重跑两臂并重写载体，不依赖一次性临时脚本或人工常量。
- [x] `.quay/goal-criteria-parallel-ab.json` 由该生成器的一次真实执行产生；两臂读数、`runs[]`、窗口与 `host_load` 抄进本任务完成记录，并附命令原文。
- [x] 两处引用点的数字与载体 `arms[]` 是同一组数，且单测钉住这条同源关系（删掉 `runs[]` 或改任一侧数字会红）。
- [ ] AC-998 离开环的 `gap` 人口：落地后环的 `goal-gaps` 读数不再给它落 `gap` 态，翻转本身由环写入（待外部）。

## 架构轴（ADR-007）

- L_D：该轴仍暗,理由:本任务只新增一个独立产生器脚本及其单测（scripts/goal-criteria-parallel-ab.mjs / .test.mjs）并复用既有 gateCriterion 与 createOrderedGatePool，不改变 packages/ 的依赖结构，L_D 无新增可测面。

## Touches

- `scripts/goal-criteria-parallel-ab.mjs`
- `scripts/goal-criteria-parallel-ab.test.mjs`
- `.quay/goal-criteria-parallel-ab.json`
- `plugin/scripts/drivers.yml`
- `plugin/scripts/goal-driver.ts`
- `tasks/gap-ac998-criteria-parallel-ab-rerunnable-carrier.md`