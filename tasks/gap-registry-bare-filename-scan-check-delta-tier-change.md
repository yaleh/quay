---
id: gap-registry-bare-filename-scan-check-delta-tier-change
title: registry-bare-filename-scan 增加 --check-delta 并改 change 档：scoped gate
  自动覆盖，不靠 prompt 文字
status: ready
labels:
  - gap
  - defect
  - static-gate
  - checker
parent: null
children: []
extra: {}
---
## Finding

**scoped gate 结构上覆盖不到该 checker**：`registry-bare-filename-scan` 在 `plugin/scripts/runner-static-gate.ts:688` 标 `# @static-tier full`，理由是 whole-store 扫描；而 `select-static-checks-for-touches.ts` 的 scoped 子集按设计排除 full 档。于是「新增测试按裸文件名 pin 了死集脚本」只会在全量 suite 门暴露，且通常发生在 worker 已退出之后（2026-12-13 的 `canonical-json` 事故：`RED: referenced script(s) still in dead set`，0 tests executed）。

立即版（另一条任务）在 prompt 与 fan-in 里加了必跑步骤，但它仍依赖 prompt 被实际执行；本任务把同一判据做成 change 档 + delta 模式，让每次 scoped gate 自动覆盖。

**成本**：约 2–4 小时。

### 改法

1. `plugin/scripts/registry-bare-filename-scan.ts` 增加 `--check-delta <mergeBase>`：只收集 `git diff --name-only <mergeBase>...HEAD` 涉及文件中的裸文件名引用（沿用现有 `scanBareFilenameRefs` 的判据），再对已提交死集 `docs/analysis/dead-set-recomputed.json` 判定。
   - 需要一条**能取假的正样本**（例如内存中的合成载体过同一谓词），证明 delta 谓词不是恒零；
   - diff 没有触及任何扫描对象 ⇒ 输出 `not-applicable` 独立读数，不得与 `pass` 同形；
   - 既有 `--check`（whole-store + canary + 死集）逐字保留。
2. 把 registry 注释从 `# @static-tier full` 改为 `# @static-tier change`，补 `# @static-object plugin/test/** plugin/scripts/** docs/analysis/dead-set-recomputed.json` 与相应 scoped 模式，使 `select-static-checks-for-touches.ts` 在 Touches 命中这些路径时自动选中它；全量 suite 仍跑 `--check`。
3. 通过既有 registry 机制让 `--for-task` scoped 运行执行 delta 命令，⛔ 不新增手维护清单。

### 负控制

- 干净 diff ⇒ exit 0（delta 读数为 0 且正样本通过）。
- 触及 pin 死集脚本的测试 ⇒ exit 1 且点名。
- diff 未触及扫描对象 ⇒ `not-applicable`，不得 `pass`。
- whole-store `--check` 行为不变（canary/死集/exit 3）。

### 验证读数

- 在事故两个提交上对比：`a219ccf90` 的 worktree 跑 `--check-delta develop` ⇒ exit 1，< 5s，点名 `proposal-convergence.ts`；`04c104e06` ⇒ exit 0（贴墙钟与输出）。
- `select-static-checks-for-touches.ts --task <fixture> --commands` 在 Touches 含测试文件时包含 delta 命令（贴输出）。
- `node --test plugin/test/registry-bare-filename-scan.test.mjs plugin/test/select-static-checks-for-touches.test.mjs` 贴 tests/pass/fail。

## AC

- [ ] AC1 `--check-delta <base>`：delta 收集 + `not-applicable` 独立态 + 可失败正样本。
- [ ] AC2 档位 `full → change` + object globs；scoped 选择实际包含它（贴输出）。
- [ ] AC3 负控制：clean 0；死集 pin 1 且点名；无扫描对象 not-applicable；`--check` 不变。
- [ ] AC4 验证读数：事故两提交的 <5s 对比（贴命令/墙钟/exit）。
- [ ] AC5 `scripts/test.sh --for-task gap-registry-bare-filename-scan-check-delta-tier-change` exit 0。

## DoD

REAL LANDING：在一个 touched 测试文件的 scoped 运行上，delta checker 实际执行并能在事故形态下变红；清掉 pin 后同一 scoped 运行变绿。

- [ ] AC1–AC5 通过并贴读数。
- [ ] 全量 suite 的 whole-store `--check` 保持逐字不变。
- [ ] 新档位不让 scoped 运行付出 whole-store 成本（贴墙钟）。

## Touches

- tasks/gap-registry-bare-filename-scan-check-delta-tier-change.md
- plugin/scripts/registry-bare-filename-scan.ts
- plugin/scripts/runner-static-gate.ts
- plugin/scripts/select-static-checks-for-touches.ts
- plugin/scripts/capability-catalog-declarations.json
- plugin/test/registry-bare-filename-scan.test.mjs
- plugin/test/select-static-checks-for-touches.test.mjs
