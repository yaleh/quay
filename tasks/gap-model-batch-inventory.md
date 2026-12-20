---
id: gap-model-batch-inventory
title: driver status --all 增加 semantic/report 只读投影，并与各自 status 命令对账
status: ready
labels:
  - gap
parent: null
children: []
extra:
  goal: GOAL-923
  schema: execution
depends_on:
  - gap-semantic-extractor-role
  - gap-report-synthesizer-role
goal_ac: AC-1016
---
## Proposal

GOAL-923 S3：`quay driver status --all` 目前只列六个 resident kind；`semantic warmup status` 与 report run manifest 是另外两套控制面，没有一个地方能回答「当前这个 workspace 有哪些 model batch 在跑」。本任务增加**只读投影**，不新增 driver kind：把 semantic/report 的运行状态读进 `driver status --all`，并与各自 status 命令对账。

## Plan

1. 在 Core 增加只读 reader（例如 `core/model-batch-inventory.ts`）：读 `.quay/semantic-cache/warmup/*/run.json` 与 `.quay/reports/latest.json` + `runs/<runId>/run.json`，不写任何状态。
2. 在 `cli/driver.ts` 的 `status --all` 输出中加入 `semantic` 与 `report` 两组读数：`runId`/`latestRunId`、`state`/`phase`、`job`、`role`、`completed/total`、`pid`/`alive`。
3. 五态区分：`absent`（没有载体）、`not-evaluated`（载体不可读/字段缺失）、`active`、`completed`、`failed`；⛔ 空值不得与 `idle` 同形。
4. 复用 `semantic-warmup.ts` 与 `report-run-store.ts` 的 reader，不复制 JSON.parse；`driver status --all` 仍是只读。
5. 新增 `plugin/test/model-batch-inventory.test.mjs`：fixture 覆盖五态、与 `semantic status`/`report status` 对账、无写副作用。
6. **落点偏差（实测，见 `## Evidence` 的 L_D 读数）**：reader 落在 `packages/quay/src/model-batch-inventory.ts`（src 根），不在 `core/` —— `report/` 已 import `core/`，`core/ → report/` 会把 `core ⇄ report` 闭合成目录环；src 根是两族之上的装配层，且 `report/` 不 import 任何 src 根模块 ⇒ 无环。

## Acceptance Criteria

- [x] `node --test plugin/test/model-batch-inventory.test.mjs` exit 0；测试断言 `driver status --all` 含 semantic/report 两组、五态可区分、与 status 命令读数一致、调用前后载体字节不变。
- [x] `node --experimental-strip-types packages/quay/bin/quay.ts driver status --all --root . --json` 在真实 quay workspace 上 exit 0，输出含 semantic/report 键；无 run 时是 `absent` 而不是空对象。

## DoD

- [x] 真实 quay 与 plantuml-js 的 `driver status --all` 都能读出 semantic/report 投影；没有 warmup/report 时明确 `absent`。
- [x] `semantic status` / `report status` 与 `driver status --all` 对同一 run 的 runId/state/job/role 一致。
- [x] 命令只读；不新增 driver kind；不写 `.quay/` 任何文件。

## Touches

- packages/quay/src/model-batch-inventory.ts
- packages/quay/src/cli/driver.ts
- plugin/test/model-batch-inventory.test.mjs
- tasks/gap-model-batch-inventory.md

## Evidence

- **AC1** — `node --test plugin/test/model-batch-inventory.test.mjs` (Node v24.21.0)：`pass 4 / fail 0`，臂 A 五态（absent/not-evaluated/active/completed/failed 各一），臂 B 空 workspace 两族 `absent`（⛔ 非 `{}`），臂 C 真实 CLI 投影出 semantic/report 全字段 + 文本臂，臂 D 与 `semantic warmup status` / `report status` 逐字段对账，臂 E 整棵树 bytes+size+mtime 不变且无新路径，臂 F 未知 carrier 词 ⇒ `not-evaluated` 且保留原词。负控（3 次变异，均已还原）：absent→active 塌缩、cancelled 理由丢弃、CLI 去掉投影 —— 分别 red 2 / 1 / 2 个臂（含 A）。测试命令即 AC 原文的裸命令，不需额外 flag。
- **AC2** — 在真实 quay workspace（主检出）上 `driver status --all --root . --json`（代码取自本任务 worktree）：exit 0，keys=`schemaVersion,root,kinds,serve,semantic,report`；`semantic.state="absent"`（该 workspace 无 warmup carrier）、`report.state="completed"`（rep-20261220T093704Z-058bcf）。
- **DoD1** — 真实 quay：`semantic absent` / `report completed 7/7`；真实 plantuml-js：`semantic completed`（wsw-1797756529614-dtda4s，0 frozen targets）/ `report absent`（无 `latest.json`，理由明确）。两处均 exit 0。
- **DoD2** — 同一 run 对账：quay `report status` 的 runId/phase=succeeded/executorPid=null/completedPhases=7 与投影行逐项相等；plantuml-js `semantic warmup status wsw-1797756529614-dtda4s` 的 runId/state=completed/completed=0/total=0/provenance=null/runner.pid=2351678/runner.alive=false 与投影行逐项相等。
- **DoD3** — 主检出 `.quay/reports` + `.quay/semantic-cache` 792 个文件的 size+mtime 在命令前后逐行 diff 为空；`packages/quay/src/driver-vocab.ts` 未改（`KINDS` 仍六种，⛔ 无新 kind）；fixture 上以 bytes+size+mtime 三重量断言（臂 E）。
- L_D import-graph: core-to-report edges=0 report-to-srcRoot edges=0 srcRoot-to-report edges=2
  (`grep -rl 'from "../report/' packages/quay/src/core/ | wc -l` = 0；`grep -rh 'from "../[A-Za-z0-9_-]*\.ts"' packages/quay/src/report/ | wc -l` = 0；
   `grep -rl 'from "./report/' packages/quay/src/*.ts | wc -l` = 2 —— 第 1 条是既有的 mcp-handlers.ts、第 2 条是本任务新增的 model-batch-inventory.ts；
   `report/` 的非本地 import 只有 core|kernel|semantic ⇒ 新增这条边不闭合成环)
- L_D import-graph-check（本分支 scoped gate 的 early gate，`plugin/scripts/import-graph-check.ts`，packages/ 全节点集）：files=754 edges=2392（value 2177 / type 215）valueSccs=0 typeSccs=0 reverseEdges=0，PASS（与 headBaseline 相同）—— 新增的 src 根 → report 边没有制造强连通分量，也没有 packages→plugin 反向边；上面那行 grep 是同一事实的局部读数。
- L_G 该轴仍暗,理由: 本分支未跑 archguard analyze（`.archguard/query/*` 是主检出的旧读数、不对应本 diff），故 L_G 的 cycles/god-packages 读数本轮取不到；上面的 L_D 是 import-graph（我自跑的边数 + import-graph-check 的 SCC/反向边读数），不是 archguard 输出。
