---
id: gap-develop-baseline-fix-20261225t0228z
title: develop 基线连续 2 次非 clean（1726 分钟，reds）—— 修基线，别让 baseline-red-exempt 继续照常落地
status: ready
labels:
  - gap
  - priority:p1
parent: null
children: []
extra:
  kind: develop-red-priority
  develop: d6708491c7200318a730c2b265f0763896d9d7d8
  nonCleanSince: 2026-12-25T02:28:31.000Z
  consecutiveNonClean: 2
  ageMinutes: 1726
  state: reds
---
## Finding
develop 基线已经连续 **2** 次求值非 clean（起点 `2026-12-25T02:28:31.000Z`，年龄 1726 分钟；state=reds）。
阈值 `consecutiveNonClean >= 3` 或 `ageMinutes >= 60` 已越线（命中：ageMinutes）。
这份记录由 `worker-driver.ts --mechanical-fan-in` 在写入 `.quay/develop-red-set.json` 时机械产生 —— 同一个机制此前会在 develop 自己红着的时候**照常**以 baseline-red-exempt 落地其它任务，而没有任何优先修信号（`gap-develop-red-set-no-priority-signal` 的 4 小时窗口）。

当前记录的 develop 红文件（develop=d6708491c7200318a730c2b265f0763896d9d7d8，evaluatedAt=2026-12-26T07:14:45.508Z）：
- `plugin/test/select-tests-for-touches.test.mjs::AC3 — the REAL repo: declared + exempt = detected, 0 unclassified (--scan-scope-audit)` (files: plugin/test/select-tests-for-touches.test.mjs; firstSeen 2026-12-26T07:14:45.508Z)

## Requested action
修掉 develop 基线：要么让上面列出的红测试在 develop 上变绿（改代码 / 改成正确断言），要么修好基线评估本身（`not-evaluated` 的成因见上方）。修好之后的下一次真实求值会把 `.quay/develop-red-set.json` 写成`state: "clean"` 且 `consecutiveNonClean: 0`，本优先信号随之消失。
⛔ 不要为同一连续段再立第二条任务：载体在 `prioritySignal.taskId` 里记住这一条，重复的轮次只会写 `already-filed`。

## Touches
- tasks/gap-develop-baseline-fix-20261225t0228z.md
- plugin/scripts/scan-scope-declarations.json
- plugin/test/select-tests-for-touches.test.mjs

## AC（draft）
- [x] `node --test <上面列出的红文件>` 在 develop 上全绿（待本任务）
- [ ] `.quay/develop-red-set.json` 的下一次真实求值写出 `state: "clean"` 且 `consecutiveNonClean: 0`（待外部）

## DoD（draft）
- [ ] 真实落地：上面那次真实求值发生在修复提交之后，且本任务的优先信号不再越线（待外部）

## ADR-007 暗轴
该轴仍暗,理由:本任务的改动是往 `plugin/scripts/scan-scope-declarations.json` 的 `plugin/scripts/` 声明里补一条 test 路径（数据表的一行），不新增/删除任何模块、不改任何 import 边，`packages/` 的依赖结构逐字未动，因此没有可测的 L_D/L_G 增量。

## 本轮验证记录（2026-12-26，worker）

**根因**：`plugin/test/text-checker-cli-template.test.mjs` 随 text-checker CLI 抽取（`48b4c4d26`）落地时没有登记进 `plugin/scripts/scan-scope-declarations.json`，于是 `--scan-scope-audit` 把它归为 `unclassified`（声明的 forbidden 第三态），AC3 的完整性断言 `declared + exempt = detected` 在 develop 上恒假。

**该登记为 declared 而不是 exempt**：`exemptions` 的定义是「扫描仓库目录但不棘轮活体清单（fixture 副本 / 冻结数据 / 归档快照）」。这个测试的 RATCHET 用例枚举 `plugin/scripts/*.ts` 全量并断言「没有模块重新长出私有 `--file` 令牌游走」——新增一个 plugin/scripts 模块就会让它变红，正是 declared 这一侧要覆盖的活体清单棘轮。

A/B 在同一 worktree、同一份 develop 代码（`7d48ec260`）上做，唯一变量是「是否带本任务修复」：

- **red 臂**（develop 原始代码）⇒ `select-tests-for-touches.ts --scan-scope-audit` exit 1，读数 `detected: 55 / declared: 50 / exempt: 4 / unclassified: 1`，unclassified 逐字为 `plugin/test/text-checker-cli-template.test.mjs`；AC3 断言签名与载体记录一致（`1 !== 0`，即 `assert.equal(r.status, 0)`）。
- **green 臂**（同一路径 + 本修复）⇒ 同一命令 exit 0，读数 `detected: 55 / declared: 51 / exempt: 4 / unclassified: 0`，末行 `OK: every scan-type test is declared or exempt`；整文件 `node --test plugin/test/select-tests-for-touches.test.mjs` ⇒ `35 pass / 0 fail`。

可重建复现命令（只读，不写仓库；`--root` 指向任意含本修复/不含本修复的检出即可）：
```
node --no-warnings --experimental-strip-types plugin/scripts/select-tests-for-touches.ts --scan-scope-audit --root <检出>
```

待外部两项的可运行只读复现命令（不写任何东西）：
`node --no-warnings --experimental-strip-types plugin/scripts/worker-driver.ts --develop-red-reading --json --root /data/home/yale/work/quay`
