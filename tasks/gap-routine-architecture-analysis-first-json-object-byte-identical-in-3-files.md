---
id: gap-routine-architecture-analysis-first-json-object-byte-identical-in-3-files
title: "architecture-analysis: Three copies of `firstJsonObject` whose 24-line
  bodies hash identically (sha256
  fbcff052034b40a9b65dfeba21e7ac6d2a95cbec69b48f0502ae7a4a337295d0): packages/q"
status: ready
labels:
  - gap
  - routine-filed
  - architecture-analysis
parent: null
children: []
extra: {}
---
## Finding
Three copies of `firstJsonObject` whose 24-line bodies hash identically (sha256 fbcff052034b40a9b65dfeba21e7ac6d2a95cbec69b48f0502ae7a4a337295d0): packages/quay/src/semantic/task-semantic-service.ts:524-548, plugin/scripts/task-semantic-routine.ts:333-357, plugin/scripts/report-model-host.ts:162-186 — 245 normalized tokens / 27 statements each, ~48 savable lines. archguard detect_duplicates on the live plugin/scripts scope (2026-12-19T11:27:29Z, 386 files / 11921 functions) groups the two plugin copies as 40101239b3fb8574; grepping tasks/*.md finds NO task naming firstJsonObject, so this is unfiled (the 3 open gap-routine-semantic-dedup-scan-* tasks cover other mechanisms).

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1797679467587` · ts `2026-12-19T11:24:27.587Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|first-json-object-byte-identical-in-3-files`
- 观测符号：`firstJsonObject`
- 涉及文件：
- `packages/quay/src/semantic/task-semantic-service.ts:524`
- `plugin/scripts/task-semantic-routine.ts:333`
- `plugin/scripts/report-model-host.ts:162`
- kind：`duplication`
- verdict：`confirmed`

## Requested action
One algorithm per home, not one file: collapse the plugin pair into a single scripts implementation the other imports, and treat the packages/quay/src copy as a pinned MIRROR (⛔ not a cross-layer import — plugin/scripts is laid into consumer workspaces) with a test importing both plus a negative-control arm, per the git-runner.ts precedent.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|first-json-object-byte-identical-in-3-files` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-19T11:24:27.587Z

## Disposition（本轮复核与处置）

**复核属实**：三份 `firstJsonObject` 的 24 行函数体逐字节同体（finding 的归一化 sha256 `fbcff052…`）。
用同一 archguard CLI 做 A/B 复核（读数见下）：pre-fix 的两份 plugin 副本从 `develop:` 取出重扫，**复现
finding 记录的同一组 `40101239b3fb8574`**（成员 `report-model-host.ts:162` / `task-semantic-routine.ts:333`）；
post-fix 在整棵 `plugin/scripts` scope 重扫，`firstJsonObject` 不再出现在任何组里。

**处置（按 Requested action：一个算法一个 home，不是合并成一个文件）**：
- 插件侧两处合并为唯一 home `plugin/scripts/report-model-host.ts::firstJsonObject`；
  `plugin/scripts/task-semantic-routine.ts` 改为 `import { firstJsonObject } from "./report-model-host.ts"`
  并本地 re-export（保留原导出面；是真 LOCAL binding —— 该文件此前已因 `export { X } from "…"`
  没有本地名踩过 `spawnCapture is not defined`）。
- Core 侧 `packages/quay/src/semantic/task-semantic-service.ts::firstJsonObject` 保留为 **DECLARED MIRROR**
  （⛔ 不跨层 import：`plugin/scripts` 会被铺进 consumer workspace，那里没有 `packages/quay/src`）。
  两侧都加了 `⛔ MIRROR:` 注释；两处 body 归一化 sha256 仍相同（`fd03e6dac784ef3885…`），即镜像未漂移。
  该跨层对**仍有重复**是设计决定（镜像），由测试钉住；插件**内部**的重复已消失。
- 新增 `plugin/test/first-json-object-mirror.test.mjs`：导入两个 home 逐 fixture 比对（含 string/escape 臂，
  以及「第一个平衡对象」臂），并用一个「退役的 depth-only」实现走**同一** agreement predicate 作负控制 ——
  它必须被判红，否则该 pin 是空转（硬规则 4 推论三）。

**可复现读数（本轮实跑）**：
- 定义点计数（`export function firstJsonObject(`）：`report-model-host.ts`=1、`task-semantic-routine.ts`=0、
  `task-semantic-service.ts`=1（合计 3→2：插件 2→1，跨层镜像 1 保留）。
- archguard `query --duplicates`（同版本 `/data/home/yale/work/archguard/dist/cli/index.js`，默认阈值
  6 statements / 50 tokens）：
  - **负控制**（pre-fix 两文件，`develop:` 副本，scope=2 files）：`groups=1`，`hash=40101239b3fb8574`，
    成员 `report-model-host.ts:162` / `task-semantic-routine.ts:333` —— 与 finding 逐字一致，说明该谓词
    对「已知为真」的样本确实取到非零。
  - **post-fix**（整棵 `plugin/scripts`，manifest `entityCount=6071`）：`groups=2`，两组分别是
    `parseHostReadinessSection`↔`parseReportRefreshSection` 与 `lineTs`↔`staticBlockNamedArtifact`，
    **没有任何组**含 `firstJsonObject`。
- `node --experimental-strip-types --test plugin/test/first-json-object-mirror.test.mjs` ⇒ **5/5 pass**（含负控制臂）。
- 回归：`plugin/test/task-semantic-routine.test.mjs` **21/21**、
  `plugin/test/quay-report-claude-map-reduce{,-replay}.test.mjs` **10/10**。

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `first-json-object-byte-identical-in-3-files`（routine `architecture-analysis`，runId `architecture-analysis-1797679467587`）所描述的问题被复核并处置 —— 复核属实（pre-fix 负控制复现同组 `40101239b3fb8574`）；处置=插件两处合并到唯一 home `plugin/scripts/report-model-host.ts`（`task-semantic-routine.ts` 改为 import + 本地 re-export），Core 一处保留为 DECLARED MIRROR 并由新测试钉住
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案 —— 已修掉；可核产物＝①`plugin/scripts` 内定义点 2→1（`report-model-host.ts`=1 / `task-semantic-routine.ts`=0）②两处遗留实现 body 归一化 sha256 仍相同（`fd03e6da…`，镜像未漂移）③archguard post-fix `firstJsonObject` 组数=0 且负控制组数=1（同 hash）④`plugin/test/first-json-object-mirror.test.mjs` 5/5（含负控制臂）

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑 —— 本轮修复由 worker 派发链执行，finding 的立案通道未代跑

## L_G 读数（ADR-007）
- L_G archguard: duplicateGroups=2, firstJsonObjectGroups=0, negativeControlGroups=1 （post-fix `plugin/scripts` scope；负控制=pre-fix 两文件重扫得同组 40101239b3fb8574）

## 本轮续做（2026-12-20）：上轮 suite red 的真因与处置

上一轮 `exited-not-landed` 的唯一红点是 `plugin/test/worker-driver-resident-s07.test.mjs` 的两条负臂
（`countOf(p, "byte-identical")` 期望 0、实读 5）。**真因不是本任务的 delta**：该 prompt 里嵌的是 kernel 的
**绝对路径**，而本任务的 worktree 恰好以其 id 命名（`…-first-json-object-byte-identical-in-3-files`）——
裸 `countOf` 把【路径】读成了【指令】（硬规则 2「按位置判定」的反例；主检出根路径 `/data/home/yale/work/quay`
同一文件 17/17 绿，worktree 里 2 条红，正是这条不对称的读数）。

处置（改的是**读数面**，⛔ 不是把断言放宽）：新增 `promptText()`，把仓库根路径（含 realpath，`/data/home`
与 `/home` 两种形态都可能进 prompt）抹成 `<REPO_ROOT>` 后再计数，散文指令逐字保留；本文件 10 个
prompt 计数点全部改用它（`grep -c 'countOf(p, '` = 0）。负臂仍能取假：同一测试内加了两条对照——
① 只有一条 kernel 绝对路径时计 0；② 散文里同一针仍计 1。

复跑读数：`node --test plugin/test/worker-driver-resident-s07.test.mjs` ⇒ **17/17 pass**（含上面两条对照）。

## Touches
- `packages/quay/src/semantic/task-semantic-service.ts`
- `plugin/scripts/task-semantic-routine.ts`
- `plugin/scripts/report-model-host.ts`
- `plugin/test/first-json-object-mirror.test.mjs`
- `plugin/test/worker-driver-resident-s07.test.mjs`
- `tasks/gap-routine-architecture-analysis-first-json-object-byte-identical-in-3-files.md`

## Blocker

**2026-12-19T15:52:10.225Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: AC1: the hand-run byte-identical re-sync instruction is gone (the machine does it) [baseline A/B: HARD RED (changed-assertion) — the task's red set is NOT a subset of the develop baseline red set: added=- changed=plugin/test/worker-driver-resident-s07.test.mjs]
- run_id：wk-prod-anchor
