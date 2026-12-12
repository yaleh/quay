---
id: gap-develop-baseline-fix-20261212t1224z
title: develop 基线连续 3 次非 clean（75 分钟，reds）—— 修基线，别让 baseline-red-exempt 继续照常落地
status: ready
labels:
  - gap
  - priority:p1
parent: null
children: []
extra:
  kind: develop-red-priority
  develop: f66ceeb40db9991a50acac2eb9427482e08bbb46
  nonCleanSince: 2026-12-12T12:24:31.103Z
  consecutiveNonClean: 3
  ageMinutes: 75
  state: reds
---
## Finding
develop 基线已经连续 **3** 次求值非 clean（起点 `2026-12-12T12:24:31.103Z`，年龄 75 分钟；state=reds）。
阈值 `consecutiveNonClean >= 3` 或 `ageMinutes >= 60` 已越线（命中：consecutiveNonClean, ageMinutes）。
这份记录由 `worker-driver.ts --mechanical-fan-in` 在写入 `.quay/develop-red-set.json` 时机械产生 —— 同一个机制此前会在 develop 自己红着的时候**照常**以 baseline-red-exempt 落地其它任务，而没有任何优先修信号（`gap-develop-red-set-no-priority-signal` 的 4 小时窗口）。

当前记录的 develop 红文件（develop=f66ceeb40db9991a50acac2eb9427482e08bbb46，evaluatedAt=2026-12-12T13:39:34.727Z）：
- `plugin/test/select-tests-for-touches.test.mjs::AC3 — the REAL repo: declared + exempt = detected, 0 unclassified (--scan-scope-audit)` (files: plugin/test/select-tests-for-touches.test.mjs; firstSeen 2026-12-12T12:24:31.103Z)

## Requested action
修掉 develop 基线：要么让上面列出的红测试在 develop 上变绿（改代码 / 改成正确断言），要么修好基线评估本身（`not-evaluated` 的成因见上方）。修好之后的下一次真实求值会把 `.quay/develop-red-set.json` 写成`state: "clean"` 且 `consecutiveNonClean: 0`，本优先信号随之消失。
⛔ 不要为同一连续段再立第二条任务：载体在 `prioritySignal.taskId` 里记住这一条，重复的轮次只会写 `already-filed`。

## 根因与修复（worker 落地记录）
develop 红的不是产品代码，而是 scoped gate 的**声明完备性**审计：`--scan-scope-audit` 在 develop 上读到
`detected 46 / declared 40 / exempt 4 / unclassified 2` ⇒ `declared + exempt != detected`，AC3 exit 1。

两个 unclassified 都是**真正的 inventory ratchet**（不是 fixture copy，因此不能记进 `exemptions` —— 该表的定义是「扫仓库目录但不对 live inventory 设卡」），只是被后来两次提交引入而没同步声明：

1. `plugin/test/task-body-by-id.test.mjs`（audit 解析出它扫 `packages`，来自 `productSrcDirs()` 的 `readdirSync(packagesDir)`）：它 walk `plugin/scripts` + 每个 `packages/<pkg>/src`，断言唯一 `{id}→{id,body}` reader 的定义与其 vanished-id 标记**恰好只出现在一个文件**。全仓新增一个 src 文件重新声明该 body 即红 —— 家族式设卡。⇒ 声明进 `plugin/scripts/`（该断言的那一半 surface）**并且**新增 `packages/` 作用域（audit 解析到的那一半；两边都不是摆设，各自对应一个真实可红方向）。
2. `plugin/test/needs-human-parking-recheck.test.mjs`（audit 解析出它扫 `tasks`）：JUDGE2(c) 对**每个真实任务体**重跑 parking judge 并与 flip 闸逐条比对。新增一个任务文件就是给它一份新输入，可红。⇒ 声明进既有的 `tasks/` 作用域。

修法是数据，不是代码：只改 `plugin/scripts/scan-scope-declarations.json`（新增 `packages/` 作用域 + 2 条 tests 条目 + `tasks/` 的 reason 补一句为什么这个 parity 臂属于 live store 家族）。⛔ 没有改任何断言语义、没有放宽判据、没有把红测试改绿。

## Touches
- tasks/gap-develop-baseline-fix-20261212t1224z.md
- plugin/test/select-tests-for-touches.test.mjs
- plugin/scripts/scan-scope-declarations.json

## Acceptance Criteria
- [x] `node --test <上面列出的红文件>` 在 develop 上全绿 `（待本任务）`
- [ ] `.quay/develop-red-set.json` 的下一次真实求值写出 `state: "clean"` 且 `consecutiveNonClean: 0`（待外部）

## Definition of Done
- [ ] 真实落地：上面那次真实求值发生在修复提交之后，且本任务的优先信号不再越线（待外部）

## 本轮验证记录（2026-12-12T14:56Z 前后，worker；worktree = develop 5ba1e8d5c + 本修复）
- 审计（AC3 的那条命令本体，`--root <worktree>`）：`detected scan-type tests: 46` / `declared: 42` / `exempt: 4` / `unclassified: 0`，末行 `OK: every scan-type test is declared or exempt`，**exit 0**。修前同一命令：`declared 40 + exempt 4 != detected 46`，exit 1。
- `node --test plugin/test/select-tests-for-touches.test.mjs` ⇒ **tests 35 / pass 35 / fail 0**。修前该文件 3 红：AC3（真缺陷），外加 AC10/AC11 —— 后两条是 PREBUILT_DIST_MISSING 形态（worktree 里没有预构建 dist，`test.sh` 以内层调用时 exit 3），按仓库纪律在 worktree 里先跑 `build-dist.mjs` ×2 + `sync-vendor.sh --sync-dist` 后消失，⛔ 不是本任务引入、也没有为它们放宽断言。
- `loadScanScopeDeclarations` 探针：`found=true` / `error=null`；JSON 解析通过（本次改动是纯数据 + 一条 reason 文案）。
- 已构建的 dist 仅本 worktree 工作树内、未进 git（`git status --porcelain` 只列 `plugin/scripts/scan-scope-declarations.json`）。
- 两处 `（待外部）` 注解原先被反引号包着（`` `（待外部）` ``），位置判据 `/（待外部）\s*[。.]*\s*$/` 读作「未注解 ⇒ 待本任务」。已去掉反引号，注解语义不变、只是让位置判据读得到（与 done 的同族任务 `gap-develop-baseline-fix-20261211t0851z` 落地形态一致）。

## ADR-007 暗轴
该轴仍暗,理由:本任务只补 `plugin/scripts/scan-scope-declarations.json` 的声明数据（新增 `packages/` 作用域 + `tasks/` 增加一条 tests 条目），不改任何模块的 import/依赖结构，故无新增 L_D/L_G 读数。
