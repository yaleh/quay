---
id: gap-capability-ac8-production-face-scans-draft-acs
title: 能力闸 AC8(生产面) 把 draft 提案算进「真判据」分母：AC-969 未交付的载体让 goal-store.test.mjs 转红 ⇒
  AC-355 的七个测试文件转假——扫描面收窄到承诺态，保留 achieved 正臂
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-355
---
## Finding

**AC-355 本轮为假，唯一红点是能力闸 AC8(生产面) 的扫描 population，不是 GOAL-034 的落地回归。**

直接读数（2026-12-11，主检出 `/data/home/yale/work/quay`，`HEAD == develop == 0b71f2a5755f4a3fdf5a86017dd80719db0067c1`，`git merge-base develop HEAD` 逐字等于 develop tip ⇒ AC-355 的 merge-base 臂通过）：

```
$ node --no-warnings --experimental-strip-types --test \
    packages/quay/test/{gate-config-loader,gate,goal-store,acceptance,acceptance-env,gate-diagnostics,gate-ergonomics}.test.mjs
⇒ exit 1；ℹ tests 223；ℹ pass 222；ℹ fail 1
✖ 能力闸 AC8(生产面) — 本仓库真 goals 树零误报  (packages/quay/test/goal-store.test.mjs:2300)
  AssertionError: 1 条现存判据被误判为非只读 —— 这把闸在生产上会开始拒绝真判据
  + AC-969-timeseries-…-硬规则-3b.md: not-evaluated
    [{"rule":"uncertifiable-executed-artifact","detail":"plugin/test/meta-driver-timeseries-cause.test.mjs",
      "proof":"does not resolve under the criterion's cwd, so its capability cannot be established …"}]
```

同一时刻 AC-355 的结构臂全过（实跑）：`packages/quay/src/domain/gate-run-options.ts` 存在；`gate/config/utils.ts`、`gate/factories/loader.ts` 均不存在；六个角色载体（`VALID_GOAL_STATUSES`/`handleGate`/`runAcceptance`/`registerGoalGate`/`discoverWorkspaceRoot`/`makeGoalGate`）各只有一处导出且都 import `domain/gate-run-options.ts`；`gate/config/index.ts` 与 `gate/factories/utils.ts` 两个 barrel 也 import 它。

**触发件与机制。** AC-969（`goal: GOAL-914`，`status: draft`，2026-12-11T06:39:35Z 由 `cli:2002609` 写入，commit `b59651c0c`）的判据是 `node --test plugin/test/meta-driver-timeseries-cause.test.mjs`；按它自己的 `origin` 这是**红今天**的 TDD 判据，载体文件由将来的实现任务创建，此刻 `ls` 不存在。`goal-store.test.mjs:2300` 的生产面测试读**全部** `goals/*.md`，对每条 `criterion:` 跑 `judgeCriterionCapability`，断言「非只读」条数为 0。它已有两条豁免：branch-mode goal 的 worktree 未 provision（环境事实），以及 branch-mode 下原因**仅为** `uncertifiable-executed-artifact`（「那是 goal-driver 的 missingCarriers 报告，不是本 sweep 的过度拒绝」）。**但它没有 `status: draft` 这条豁免**——而 draft 正是「提案、载体尚未交付」的状态：`plugin/scripts/goal-driver.ts` 的 `classifyActivationRefusal`/`ActivationBlockedReading.missingCarriers` 就是为它写的（字段注释逐字：「这就是修的人要造的那个文件」）。所以这次不是闸过度拒绝，而是生产面测试把「载体尚未交付的提案」算进了「真判据」的分母。

**同一判定器的定位读数（本轮实跑，非推断）。** 用测试自己的判定器对真 `goals/` 树复跑（脚本在 `/tmp`，import `criterion-capability.ts` + `goal-store-criterion-address.ts`，与 `goal-store.test.mjs` 同一 `buildCriterionRoots`/`criterionCwdFor`/`judgeCriterionCapability`）：

- 全部状态：flagged = **1**，且仅 AC-969（`status=draft`）；
- 收窄到 `{achieved, active}`（被 gate 的承诺/冻结复验 population）：flagged = **0**。

⇒ 缺陷在测试的扫描 population，不在能力判定本身；修 `/tmp` 之外的判定器或放宽规则都是错的方向。

### 上一次修复为什么没保住（四条 done 任务都带 `goal_ac: AC-355`，故不构成重复）

- `goal-034-merge-and-postmerge-verify`（done）：一次性「触发合并 + 干净 shell 里 dry-run」，从未在 driver 求值环境里跑过。
- `gap-ac355-criterion-false-from-goal-acceptance-active-guard`（done）：修的是**测试臂**的环境污染（`QUAY_GOAL_ACCEPTANCE_ACTIVE=1` 被 bare `node --test` 继承 ⇒ `goal-store.test.mjs` 8 红）；它保护不了**树里新增了别的 AC 文件**这一种转假。
- `gap-ac355-postmerge-reverify-develop-carries-slice`（done）：修 `goal-store.ts` 不再直连 kernel 的那条结构臂（后来被 `411bb34c7` 的合法重构换掉，再由 AC-353 收敛）。
- `gap-ac355-postmerge-reverify-stale-acceptance-runner-pin`（done）：修判据里被合法搬迁的路径 pin（判据随后 re-anchor 到 `domain/`）。

⇒ 四次都只护住「当时那条被报出来的臂」。AC-355 的测试臂包含一条**读全局 `goals/` 树**的 assertion，任何新 AC 文件（含 draft）都会被它读进分母；这一次触发者是 AC-969。本任务修分母的定义，而不是等 AC-969 的载体落地（那个载体属于 GOAL-914 的实现工作，无人认领，且每轮都会再红）。

<!-- dedup-ref -->
关联但分开（traceability，非前置、非合并）：`gap-ac8-production-surface-billed-per-task`（ready）处理的是「这条全局红被按任务红归因」的**归因器**机制（`runner-red-parse` / `worker-fan-in`），它刻意不改本测试的扫描 population；本任务改的正是 population 本身，acceptance 独立，kept separate。历史同族红都靠载体落地自愈（`AC-920/922/924` → `gap-unencapsulated-state-clue-judge-e2e` done；`AC-964` 的载体 `gap-suite-parallel-shard-binding` done），本任务把「提案等待载体」这一合法态从分母里拿掉，使该类红不再每轮落在所有任务的树上。

## AC

- [ ] AC1（正臂，真树）：改后在同一棵树跑 `node --no-warnings --experimental-strip-types --test --test-name-pattern="能力闸 AC8" packages/quay/test/goal-store.test.mjs` ⇒ exit 0（真 `goals/` 树仍含 AC-969 draft）；可证伪：把新加的 draft 豁免改回原样（或删掉该豁免分支）后同一命令 ⇒ exit 1 且失败行仍点名 AC-969，贴两条原始读数。
- [ ] AC2（负臂 + 防无差别放行）：在同一文件里用一个按 goals 目录参数化的扫描 seam（把现有 fold 抽成 helper，或等价做法）新增 fixture 双臂——(a) 一条 **achieved** AC 的 criterion 执行一个不存在的文件 ⇒ 仍被 flagged；(b) 一条 **draft** AC 的同形 criterion ⇒ 不计入 flagged。命令：`node --no-warnings --experimental-strip-types --test --test-name-pattern="AC8(生产面)" packages/quay/test/goal-store.test.mjs` ⇒ exit 0；把 (a) 的期望翻成「不计入」⇒ 该臂红（可证伪）。
- [ ] AC3（AC-355 的七个文件一起绿）：`node --no-warnings --experimental-strip-types --test packages/quay/test/gate-config-loader.test.mjs packages/quay/test/gate.test.mjs packages/quay/test/goal-store.test.mjs packages/quay/test/acceptance.test.mjs packages/quay/test/acceptance-env.test.mjs packages/quay/test/gate-diagnostics.test.mjs packages/quay/test/gate-ergonomics.test.mjs` ⇒ exit 0，`fail 0`（fix 前本轮读数为 `tests 223 / pass 222 / fail 1`）。

## DoD

- 真实落地：改动只落在 `packages/quay/test/goal-store.test.mjs`（+ 本任务文件），经 fan-in 并入 develop；本任务工作树上的 AC1–AC3 原始读数贴进 `## Evidence`。
- 不弱化闸：生产面测试仍在同一文件、同一全局 lane、以同一「零非只读」谓词跑真 `goals/` 树，文件内测试数不减少；豁免只对 `status: draft` 且原因**仅为** `uncertifiable-executed-artifact` 的条目生效，`achieved`/`active` 的同类拒绝照旧报红（AC2(a) 是这一点的机械读数）。
- 无新机制：不新增脚本、不改 `criterion-capability.ts` 的判定规则、不改 `goal-driver.ts`；只收窄一个测试的扫描 population，并在任务体写出改动前后的 flagged 读数（1 → 0）。
- 合并后 AC-355 的台账尾由 driver 复跑翻 pass；这条读数只能合入后取，不由 worker 在本分支上伪造或认领（待外部）。

## Touches

- `packages/quay/test/goal-store.test.mjs`
- `tasks/gap-capability-ac8-production-face-scans-draft-acs.md`
