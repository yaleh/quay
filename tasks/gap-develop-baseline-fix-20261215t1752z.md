---
id: gap-develop-baseline-fix-20261215t1752z
title: develop 基线连续 2 次非 clean（909 分钟，reds）—— 修基线，别让 baseline-red-exempt 继续照常落地
status: ready
labels:
  - gap
  - priority:p1
parent: null
children: []
extra:
  kind: develop-red-priority
  develop: 1280319df4a9211e116759a8a238465712d4e990
  nonCleanSince: 2026-12-15T17:52:32.000Z
  consecutiveNonClean: 2
  ageMinutes: 909
  state: reds
---
## Finding
develop 基线已经连续 **2** 次求值非 clean（起点 `2026-12-15T17:52:32.000Z`，年龄 909 分钟；state=reds）。
阈值 `consecutiveNonClean >= 3` 或 `ageMinutes >= 60` 已越线（命中：ageMinutes）。
这份记录由 `worker-driver.ts --mechanical-fan-in` 在写入 `.quay/develop-red-set.json` 时机械产生 —— 同一个机制此前会在 develop 自己红着的时候**照常**以 baseline-red-exempt 落地其它任务，而没有任何优先修信号（`gap-develop-red-set-no-priority-signal` 的 4 小时窗口）。

当前记录的 develop 红文件（develop=1280319df4a9211e116759a8a238465712d4e990，evaluatedAt=2026-12-16T09:01:36.572Z）：
- `plugin/test/select-tests-for-touches.test.mjs::AC3 — the REAL repo: declared + exempt = detected, 0 unclassified (--scan-scope-audit)` (files: plugin/test/select-tests-for-touches.test.mjs; firstSeen 2026-12-16T09:01:36.572Z)

## Requested action
修掉 develop 基线：要么让上面列出的红测试在 develop 上变绿（改代码 / 改成正确断言），要么修好基线评估本身（`not-evaluated` 的成因见上方）。修好之后的下一次真实求值会把 `.quay/develop-red-set.json` 写成`state: "clean"` 且 `consecutiveNonClean: 0`，本优先信号随之消失。
⛔ 不要为同一连续段再立第二条任务：载体在 `prioritySignal.taskId` 里记住这一条，重复的轮次只会写 `already-filed`。

## 根因与修复（worker 落地记录，2026-12-16）

### 第一臂（让红测试变绿）：这条红**在 develop 上已经绿了**，修复由相邻任务落地，本任务只做重测 + 留痕

载体那一次观测（`evaluatedAt=2026-12-16T09:01:36.572Z`）来自 baseline-red A/B 在 **develop=1280319df** 这棵树上的重跑；
失败签名是 `plugin/test/select-tests-for-touches.test.mjs::AC3 — the REAL repo: … (--scan-scope-audit)`，其审计输出为
`detected 52 / declared 47 / exempt 4 / unclassified 1`，未分类的那一条正是
`plugin/test/throughput-ab-goaloutcome-guardrails.test.mjs`。

1. **红是真的，且成因是声明数据缺一条分类**（两条可证伪的直接量）：
   - `git show 1280319df:plugin/scripts/scan-scope-declarations.json | grep -c throughput-ab-goaloutcome-guardrails` ⇒ **0**
   - `git show develop:plugin/scripts/scan-scope-declarations.json | grep -c throughput-ab-goaloutcome-guardrails` ⇒ **1**
   - 负控：把工作树的 `scan-scope-declarations.json` 换回 `1280319df` 那一版后重跑审计 ⇒ **exit 1**、
     `declared: 47 / exempt: 4 / unclassified: 1`，点名 `plugin/test/throughput-ab-goaloutcome-guardrails.test.mjs`
     —— 与载体记录逐字同形；换回 develop 版 ⇒ exit 0、`unclassified: 0`（EV2）。
2. **修复已经由相邻任务落地，本任务⛔ 不需要重做**：`7a2f51e25`（"test: classify the throughput-ab goals scan +
   make the @test-group guard's unreadable reads NOT-EVALUATED"，2026-12-16 16:52:34 +0800）把该测试以
   「SINGLE-RECORD LOOKUP, not an inventory ratchet」的理由加进 `exemptions`；它经 `453a93774` 于
   **17:05:31 +0800（= 09:05:31Z）** 第一次进入 develop 的 first-parent 链 ⇒ 比载体那次观测（09:01:36.572Z）
   **晚 3 分 55 秒**。载体里那条红因此是**修复进 develop 之前**的快照，不是当前 develop 的读数。

### 第二臂（修基线评估本身）：没有缺陷可修，逐条给出理由

- **载体为什么停在 `state: "not-evaluated"`**（`reasonKind = no-observation-on-green-round`）：绿轮结构上
  从不进 baseline-red A/B（`worker-fan-in.ts` 的 `markDevelopRedGreenRoundNoObservation` 三条不变量），
  所以「这一轮没测过 develop」必须有**独立取值**，⛔ 不能折成 `clean`（硬规则 3b / 4b）。
  这是 `gap-develop-red-set-honest-not-evaluated-on-green-round` 与 `-carrier-stale-on-green-round` 的设计，不是缺陷；
  把胶着的陈旧红改写成 clean 才是伪造。
- **机械立出的任务体能否被翻 done 闸读成它自己声明的那样**：`renderDevelopRedPriorityBody` 曾把 `（待外部）`
  写进反引号里 ⇒ 位置判据 `isExternalVerificationItem` 读不到（`gap-develop-baseline-fix-20261215t1319z` 已就地修好）。
  本任务体就是修好后的模板产物，复测：勾掉 AC1 后 `flipAcGateVerdict(body).status === "pass-external"`
  （`total:3 / checked:1 / unchecked:2`）—— ⛔ 无残留缺陷（EV5）。

### 残留（不在本任务范围内）

绿轮不清陈旧红：载体里那条 red 要等**某一轮 suite 红**、且 baseline-red A/B 在 develop 基线上重跑了它
（`rerunFiles = failed.files ∪ 载体已记录红文件`，可达性由 `gap-develop-red-set-writer` AC3 提供），
才按「每个文件都跑过 + 本轮通过 + develop 前进」三条判据移除，届时载体写
`state: "clean"` / `consecutiveNonClean: 0`。本任务无法自己制造那一轮（suite 现在全绿）⇒ AC2 / DoD 必须留在（待外部）。

## Touches
- tasks/gap-develop-baseline-fix-20261215t1752z.md
- plugin/test/select-tests-for-touches.test.mjs

## AC（draft）
- [x] `node --test <上面列出的红文件>` 在 develop 上全绿（待本任务）—— 见 EV1/EV2
- [ ] `.quay/develop-red-set.json` 的下一次真实求值写出 `state: "clean"` 且 `consecutiveNonClean: 0`（待外部）

## DoD（draft）
- [ ] 真实落地：上面那次真实求值发生在修复提交之后，且本任务的优先信号不再越线（待外部）

## 证据（EV）

- **EV1（AC1：红文件在当前 develop 上全绿）**：worktree 检出于 develop `7f6bfbc9a4cfc3e52170928d1e75e0a8d8a95163`
  （本任务零代码改动）；`node --no-warnings --experimental-strip-types --test plugin/test/select-tests-for-touches.test.mjs`
  ⇒ exit 0，`tests 35 / pass 35 / fail 0`（15.5s）。前置：工作树是新建的 ⇒ 先按 `PREBUILT_DIST_MISSING` 的指引 build
  （`node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs && bash plugin/scripts/sync-vendor.sh --sync-dist`）；
  未 build 时只有 AC10/AC11 两条以 exit 3 红（Kernel 明确报 `PREBUILT_DIST_MISSING`，环境前提不是本测试的逻辑），build 后 35/35 绿。
- **EV2（AC1 可证伪 / 负控）**：见「根因与修复」第 1 条 —— 把 declaration 换回 `1280319df` 版 ⇒ 审计 exit 1 且
  unclassified 恰好是载体点名的那一条；换回后 `git status --porcelain plugin/scripts/scan-scope-declarations.json` 为空（工作树无残留）。
- **EV3（扫描面审计直接量，develop HEAD）**：`node --no-warnings --experimental-strip-types plugin/scripts/select-tests-for-touches.ts
  --scan-scope-audit --root <worktree>` ⇒ exit 0，`detected scan-type tests: 52 / declared: 47 / exempt: 5 / unclassified: 0`，
  `OK: every scan-type test is declared or exempt`。
- **EV4（载体侧直接量）**：`node --no-warnings --experimental-strip-types plugin/scripts/worker-driver.ts --develop-red-reading --json --root /data/home/yale/work/quay`
  ⇒ `state:"not-evaluated" / reasonKind:"no-observation-on-green-round" / reds:1 / consecutiveNonClean:2 /
  ageMinutes:928 / liveAgeMinutes:933 / crossed:true / triggeredBy:["ageMinutes"] / action:"already-filed"`（taskId = 本任务）。
- **EV5（翻 done 闸，本任务体）**：勾掉 AC1 后 `flipAcGateVerdict(body)` ⇒ `status:"pass-external"`、`total:3 / checked:1 / unchecked:2`
  —— 两个剩余未勾项都被位置判据读成（待外部）。

## ADR-007 dark axis
- L_G: 该轴仍暗,理由:本任务零代码改动（只重测红文件并改自己的任务体），无新增模块与依赖边，L_D/L_G 图与改前逐字相同，采不到数值读数。