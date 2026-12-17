---
id: gap-meta-tasksemanticroutinefromroutines
title: task-semantic 抽取例程在本工作区从未装配：报告载体的 section 缓存 hit=0/12219
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-993
---
## Finding
The report carrier serves 0 of 12219 sections from the extraction cache (miss=12204) and `.quay/semantic-cache/` has never been created, because the only writer — the task-semantic routine — is mounted solely from an untracked `loop.routines: routine: task-semantic` declaration this workspace's `.quay/config.yml` does not carry; so GOAL-920's 'regenerate only semantic misses, from reusable extraction' never runs in production even though its carrier task reads done.

本轮读数（criteria[34].verdict）= `"fail"`，采于 2026-12-17T00:36:15Z，由 meta-driver 机械采集。
涉及机制关键词：`taskSemanticRoutineFromRoutines`（立案前已搜既有任务，无人认领）。

## Resolution
**结论：机制在，装配输入窄了。** `taskSemanticRoutineFromRoutines`（`plugin/scripts/task-semantic-routine.ts`）是既有装配点，但它只认 `loop.routines: routine: task-semantic` 声明；本工作区的 `.quay/config.yml`（gitignored）没有该声明，于是例程从未装配、`.quay/semantic-cache/` 从未创建。本任务没有新建并行机制：把同一装配点扩成与 `report-refresh` 相同的 tracked-demand default-on 规则（复用其导出的 `readCarrierDemand`，⛔ 不复制第二份判据）：

- 无 `loop.routines` 声明时，若某个 `goals/*.md` 的 criterion 读 `.quay/report-goal-920.json` ⇒ 以 `DEFAULT_INTERVAL_MINUTES`（60m）+ 轮次缺省参数装配 task-semantic 例程（`source: "default-assembly"`）。
- 无声明且无 demand ⇒ 不装配（`routine: null` / `present: false`，例程表逐条不变）；demand 不可读（`goals/` 或 goal frontmatter 读不了）⇒ 仍装配并带 error（每轮记 `failed`，硬规则 3b）。
- 显式 `loop.routines` 声明仍优先（`source: "loop.routines"`），既有装配/取数行为不变。
- `quality-gate-driver.ts` 的装配日志同时打印 demand / demandFiles / source，未声明、声明、缺省装配三态在启动记录上不同形。

实测（任务 worktree `7cff2ba85`）：
- AC 命令两套 suite 共 22/22 pass（新 suite 9 臂 A–I；既有 suite 13 臂不变）。
- 臂 I：demand 装配的例程跑一轮后，报告运行从缓存检测到单一命名空间，载体 `maintenance` = `{sections:4, hit:4, miss:0, semanticCoverage:1}`（`hit=0/12219` 的缺陷读数已消失）。
- 取假验证：把 `if (demand.state === "present")` 改为 `if (false && demand.state === "present")` ⇒ 新 suite 断言变红（A/B/D/I/H 失败）；`git checkout --` 恢复后 9/9 绿。

## Acceptance Criteria
- [x] `node --test plugin/test/task-semantic-routine.test.mjs plugin/test/task-semantic-demand-assembly.test.mjs` ⇒ Both suites pass: the existing assembly/extraction-round behaviour is unchanged, and the new suite proves that a workspace whose goals demand `.quay/report-goal-920.json` mounts the task-semantic routine with NO `loop.routines` declaration (and that a workspace with no such demand still mounts nothing) — the same tracked-demand default-on rule `report-refresh` already uses.

  证据：在任务 worktree 实跑 `node --test plugin/test/task-semantic-routine.test.mjs plugin/test/task-semantic-demand-assembly.test.mjs` ⇒ tests 22 / pass 22 / fail 0（新 suite 9/9，既有 suite 13/13 不变）。新 suite 臂 A/B 在无 config 文件与 `loop:` 无 routines 的 fixture（`goals/AC-900-fixture.md` criterion 读 `.quay/report-goal-920.json`）均装配出 `task-semantic`（`source:"default-assembly"`, schedule interval 60m）；臂 C 该例程经注入进入 `qualityGateRoutines` 表且无注入时不出现；臂 D `routine.run()` 写出 4 个 extraction 对象并创建 `.quay/semantic-cache/objects/`；臂 I 随后一次报告运行 `hit=4, miss=0, semanticCoverage=1`；臂 E 四个负控 fixture（无 goals/、空 goals/、无关 criterion、仅 origin 散文提及）均不装配（`routine:null, present:false, demand:"absent"`）；臂 F unreadable demand 仍装配并记 `failed`；臂 G 显式声明优先；臂 H 装配行三态不同形。

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）

  证据：22/22 pass（见 AC 证据）；取假：临时把 `plugin/scripts/task-semantic-routine.ts` 的 `if (demand.state === "present")` 改为 `if (false && demand.state === "present")` 后重跑新 suite 变红（断言失败），`git checkout --` 恢复后 9/9 绿。
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

  证据：只改既有装配点 `taskSemanticRoutineFromRoutines`（`plugin/scripts/task-semantic-routine.ts`）及其 driver 日志注入（`plugin/scripts/quality-gate-driver.ts`），复用既有 demand 读取器 `readCarrierDemand`（`plugin/scripts/report-refresh-routine.ts`，⛔ 无第二份判据/第二套机制）。

- 该轴仍暗,理由:本轮只改 plugin/scripts 的例程装配与一个测试文件，未运行 archguard 静态分析，无实取 L_D/L_G 读数。

## Touches
- `plugin/scripts/task-semantic-routine.ts`
- `plugin/scripts/quality-gate-driver.ts`
- `plugin/test/task-semantic-demand-assembly.test.mjs`
- `tasks/gap-meta-tasksemanticroutinefromroutines.md`
