---
id: gap-develop-baseline-fix-20261227t2042z
title: develop 基线连续 2 次非 clean（593 分钟，reds）—— 修基线，别让 baseline-red-exempt 继续照常落地
status: ready
labels:
  - gap
  - priority:p1
parent: null
children: []
extra:
  kind: develop-red-priority
  develop: f382cd4835376a84c4c28717655009a1dc000f85
  nonCleanSince: 2026-12-27T20:42:06.000Z
  consecutiveNonClean: 2
  ageMinutes: 593
  state: reds
---
## Finding
develop 基线已经连续 **2** 次求值非 clean（起点 `2026-12-27T20:42:06.000Z`，年龄 593 分钟；state=reds）。
阈值 `consecutiveNonClean >= 3` 或 `ageMinutes >= 60` 已越线（命中：ageMinutes）。
这份记录由 `worker-driver.ts --mechanical-fan-in` 在写入 `.quay/develop-red-set.json` 时机械产生 —— 同一个机制此前会在 develop 自己红着的时候**照常**以 baseline-red-exempt 落地其它任务，而没有任何优先修信号（`gap-develop-red-set-no-priority-signal` 的 4 小时窗口）。

当前记录的 develop 红文件（develop=f382cd4835376a84c4c28717655009a1dc000f85，evaluatedAt=2026-12-28T06:36:03.736Z）：
- `plugin/test/select-static-checks-for-touches.test.mjs::AC2 — a task declaring a new script NOT in the catalog QUESTION table makes the scoped gate red` (files: plugin/test/select-static-checks-for-touches.test.mjs; firstSeen 2026-12-28T06:36:03.736Z)

## Requested action
修掉 develop 基线：要么让上面列出的红测试在 develop 上变绿（改代码 / 改成正确断言），要么修好基线评估本身（`not-evaluated` 的成因见上方）。修好之后的下一次真实求值会把 `.quay/develop-red-set.json` 写成`state: "clean"` 且 `consecutiveNonClean: 0`，本优先信号随之消失。
⛔ 不要为同一连续段再立第二条任务：载体在 `prioritySignal.taskId` 里记住这一条，重复的轮次只会写 `already-filed`。

## Touches
- tasks/gap-develop-baseline-fix-20261227t2042z.md
- plugin/test/select-static-checks-for-touches.test.mjs

## AC（draft）
- [x] `node --test <上面列出的红文件>` 在 develop 上全绿（待本任务）—— 修复后 worktree 内 34 pass / 0 fail（读数见 §Execution）
- [ ] `.quay/develop-red-set.json` 的下一次真实求值写出 `state: "clean"` 且 `consecutiveNonClean: 0`（待外部）

## DoD（draft）
- [ ] 真实落地：上面那次真实求值发生在修复提交之后，且本任务的优先信号不再越线（待外部）

## Execution（2026-12-28，阶段 2 worker）

**先定性，再动手**：AC2 是**夹具坏了**，而且它当时**并没有在测它声称的事** —— 这是 硬规则 3b 的镜像（坏仪器穿上了 pass 的形状），不是产品缺陷。

- AC2 的夹具用本文件的 `copyModuleWithImports` 拷 `capability-catalog.ts` 的闭包，那个 walker 只跟 `"./…"`：`/^[ \t]*import[^;\n]*?"\.\/([^"]+)"/gm`。
- `3924c5edf`（2026-12-28 04:20）把 `gate-script-base.ts` 收敛到 `../../packages/quay/src/kernel/plain-record.ts`（经 `plugin/scripts/plain-record.ts` 再导出 shim）。跨目录 + `../` ⇒ 旧 walker 不跟 ⇒ 内核叶子进不了夹具树。
- 读数：夹具内 `bash capability-catalog.sh --json` ⇒ `exit=1`、**stdout 0 字节**、stderr `ERR_MODULE_NOT_FOUND … packages/quay/src/kernel/plain-record.ts`。
- 于是「未声明的 ghost 必须让 catalog 非零退出」这一条被 `ERR_MODULE_NOT_FOUND` **白送满足**，真正的 ghost 判定一次都没跑；测试实际是炸在 `JSON.parse("")` 上。
- 该文件自己 62-73 行的注释早已写下同一个教训（2026-11-08 的 `./fs-walk.ts`）；`3924c5edf` 一次修了 5 个夹具，**这是同簇最后一个未迁移的站点**（硬规则 5b：一次修复 ≠ 每一处）。

**修法**：删掉本地 walker，改用 `plugin/test/helpers/script-closure-copy.mjs` 的 `copyScriptClosure`（一处定义：保 repo 相对路径、跟 `../`、覆盖 `import` / `export … from` / 动态 `import()`）。顺带删掉已由闭包覆盖的 `repo-root.ts` 显式拷贝，以及重复写了两遍的 `declarations.json` 拷贝。

**读数（正臂 + 负臂，同夹具同命令）**：

- 该文件：`node --test plugin/test/select-static-checks-for-touches.test.mjs` ⇒ **tests 34 / pass 34 / fail 0**。
- 正臂（ghost 未声明）：`capability-catalog.sh --json` ⇒ `exit=1`、stdout **9522 B / 10 行**、`{"file":"ghost-check.sh","question":null,…}`。
- 负臂（把 ghost 写进 `QUESTION` 表，其余不变）：同一夹具 ⇒ `question:"Negative control: a declared ghost (this fixture only)."` ⇒ AC2 的 `assert.equal(ghost.question, null)` **会红**。没有负臂，「AC2 变绿」与「AC2 恒真」同形（硬规则 4 推论三）。
- L_D（ADR-007 暗轴）：`node --experimental-strip-types plugin/scripts/import-graph-check.ts --root .` ⇒ exit 0：
- L_D import-graph-check: files=813 edges=2672 valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0 gateLayerViolations=0 verdict=PASS

**两个「完成」读数不一致，且不是本任务造成的（记下来，别让下一个读者误诊）**：

- fan-in 真正用的翻闸（`fan-in-ac-completion-gate.ts`，即 `--mechanical-fan-in` 的 `ac-precheck`）⇒ `ok:true, status:"pass-external", total:3, checked:1, unchecked:2`：剩余两项都是 `（待外部）`，可翻 done。
- 而 Provider ABI 的 `task_check` ⇒ `ok:false, "0/0 AC checkboxes checked"`：**0/0 是「读不到段」，不是「没勾」**（硬规则 3b）。成因有二，都不是待办：(a) `packages/quay-native/src/store.ts` 的 execute->done 扫描器把标题表写死为 `["AC","Acceptance Criteria"]` / `["DoD","Definition of Done"]`，不认 finding 形任务立案模板的 `## AC（draft）` / `## DoD（draft）`（该变体只登记在 `shape-sections.ts` 的 `FINDING_*_DRAFT_VARIANTS`，供 shape-aware 判据用）；(b) 即便改成规范标题，该扫描器要求 **DoD 全勾**，而本类任务的 DoD 恒为 `（待外部）` ⇒ 它对「develop-red 优先任务」这一类**结构上不可能**返回 ok:true。⇒ `task_check` 不是本类任务的判决点，翻闸是 `ac-precheck`；此分歧属既有缺口且在 Touches 之外，本轮不修。

**遗留（不在本任务范围，本轮不代填）**：AC 第 2 项与 DoD 按任务自己的标注是 `（待外部）` —— 它们只能在修复提交进 develop 之后的**下一次真实求值**里成立，worker 无权代勾（CLAUDE.md：`（待外部）` 不是 done，执行者不得单方面放宽定义）。

## Blocker

**2026-12-28T06:38:18.341Z — worker 未落地（exited-not-landed）**

- 未落地原因：task status=ready (not done)
- run_id：wk-prod-anchor
- session_id：823ad15e-1a7b-44d9-9225-7596d1d55679
