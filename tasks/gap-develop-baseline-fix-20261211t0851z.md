---
id: gap-develop-baseline-fix-20261211t0851z
title: develop 基线连续 3 次非 clean（22 分钟，reds）—— 修基线，别让 baseline-red-exempt 继续照常落地
status: ready
labels:
  - gap
  - priority:p1
parent: null
children: []
extra:
  kind: develop-red-priority
  develop: 87db2229f4615e853e7c576ec2cc74c6ac08fbed
  nonCleanSince: 2026-12-11T08:51:31.655Z
  consecutiveNonClean: 3
  ageMinutes: 22
  state: reds
---
## Finding
develop 基线已经连续 **3** 次求值非 clean（起点 `2026-12-11T08:51:31.655Z`，年龄 22 分钟；state=reds）。
阈值 `consecutiveNonClean >= 3` 或 `ageMinutes >= 60` 已越线（命中：consecutiveNonClean）。
这份记录由 `worker-driver.ts --mechanical-fan-in` 在写入 `.quay/develop-red-set.json` 时机械产生 —— 同一个机制此前会在 develop 自己红着的时候**照常**以 baseline-red-exempt 落地其它任务，而没有任何优先修信号（`gap-develop-red-set-no-priority-signal` 的 4 小时窗口）。

当前记录的 develop 红文件（develop=87db2229f4615e853e7c576ec2cc74c6ac08fbed，evaluatedAt=2026-12-11T09:13:52.787Z）：
- `plugin/test/cap-from-gate-config-budget.test.mjs::AC4 — the suite gate and the dispatch cap AGREE in the old 40-60 dead-zone (avg10=49.56 ⇒ both GO)` (files: plugin/test/cap-from-gate-config-budget.test.mjs; firstSeen 2026-12-11T07:28:03.532Z)
- `plugin/test/full-suite-runner-s02.test.mjs::AC3 — resource gate WAIT ⇒ the runner does NOT start and leaves the state file untouched` (files: plugin/test/full-suite-runner-s02.test.mjs; firstSeen 2026-12-11T07:28:03.532Z)
- `plugin/test/full-suite-runner-s10.test.mjs::AC2 negative control — a WORKTREE-scope caller is NOT let through the WAIT even when the runner passes the flag (worktree full-suite is deferrable)` (files: plugin/test/full-suite-runner-s10.test.mjs; firstSeen 2026-12-11T07:14:33.089Z)
- `plugin/test/full-suite-runner-s12.test.mjs::AC1 — 资源闸 WAIT 同样留标记（第二条「未跑就返回」分支），且标记行有界（⛔ 不是 4KB 单行）` (files: plugin/test/full-suite-runner-s12.test.mjs; firstSeen 2026-12-11T07:14:33.089Z)
- `plugin/test/suite-state-trigger.test.mjs::AC4 — the retrigger reuses the runner's resource gate: WAIT blocks the retrigger (state untouched, suite never spawns)` (files: plugin/test/suite-state-trigger.test.mjs; firstSeen 2026-12-11T07:28:03.532Z)

## Requested action
修掉 develop 基线：要么让上面列出的红测试在 develop 上变绿（改代码 / 改成正确断言），要么修好基线评估本身（`not-evaluated` 的成因见上方）。修好之后的下一次真实求值会把 `.quay/develop-red-set.json` 写成`state: "clean"` 且 `consecutiveNonClean: 0`，本优先信号随之消失。
⛔ 不要为同一连续段再立第二条任务：载体在 `prioritySignal.taskId` 里记住这一条，重复的轮次只会写 `already-filed`。

## 根因与修复（worker 落地记录）
五条红都只是「断言资源闸返回 WAIT」的用例，闸本身行为正确。两个独立的 hermeticity 缺陷叠加，外加一条 poll 预算不足：

1. **ambient `RESOURCE_GATE_CPU_LIMIT=85` 泄漏**（2026-12-11 临时 mitigation 重启 anchor 时注入）。测试以 `{...process.env}` 派生子进程，闸读到 85 而不是统一默认 60，于是 `cpu=70/84.77` 不再 WAIT。修法：`full-suite-runner-harness.mjs` 的 `runRunner` 在调用方未显式提供时删除该 ambient 覆盖（与既有 `QUAY_TEST_SYSTEMD_RUN_LIMITS` 同族）；`cap-from-gate-config-budget.test.mjs` 删除、`suite-state-trigger.test.mjs` 钉为 60。`resource-gate-harness.mjs` 早已这样处理。
2. **own-cgroup-idle 把 HOST 段 cpu WAIT 转成 GO**（`gap-resource-gate-host-psi-starves-idle-workspace`）：本机测试 cgroup 空闲（own cpu.pressure 0.00 < 1、runq < nproc、not-limited），闸正确地返回 GO。要断言 HOST 段 WAIT 路径的用例必须关掉该决策（文档化 kill-switch `RESOURCE_GATE_OWN_IDLE=0`）。
3. 附带：`full-suite-runner-s10.test.mjs` 的 two-runner race 两个 8s poll 低于本机实测 ~8.5s 的 runner bootstrap，按同文件头注释的 20s 家族约定放宽（否则下一轮基线仍红）。

## Touches
- tasks/gap-develop-baseline-fix-20261211t0851z.md
- plugin/test/cap-from-gate-config-budget.test.mjs
- plugin/test/full-suite-runner-s02.test.mjs
- plugin/test/full-suite-runner-s10.test.mjs
- plugin/test/full-suite-runner-s12.test.mjs
- plugin/test/suite-state-trigger.test.mjs
- plugin/test/helpers/full-suite-runner-harness.mjs

## AC（draft）
- [x] `node --test <上面列出的红文件>` 在 develop 上全绿 `（待本任务）`
- [ ] `.quay/develop-red-set.json` 的下一次真实求值写出 `state: "clean"` 且 `consecutiveNonClean: 0`（待外部）

## DoD（draft）
- [ ] 真实落地：上面那次真实求值发生在修复提交之后，且本任务的优先信号不再越线（待外部）

## ADR-007 暗轴
该轴仍暗,理由:本任务只改测试夹具的 hermeticity 与断言确定性（ambient RESOURCE_GATE_CPU_LIMIT 泄漏、own-cgroup-idle 杀开关、poll 预算），未改变模块依赖结构，无新增 L_D/L_G 读数。

## 本轮验证记录（2026-12-11T17:5xZ，worker）

上一轮 suite 的静态门 `it0-split-or-commit-check(exit=1)` **不是**本任务改动引入的：它在 worktree 的**陈旧任务快照**上判定 `gap-ac8-production-surface-billed-per-task` 为 done 而其 `depends_on` 仍是 ready。develop 上该任务实际是 `ready`、两条依赖均 `done` —— 即 worktree 落后 develop 51 个提交造成的时点假象。修法 = 按要求合并 develop（3 个测试文件冲突，均取 develop 侧已落地的 `gap-resource-gate-test-surface-env-hermeticity` 更强版本：`gateSpawnEnv` 辅助 / `RACE_READY_BOUND_MS` / 五个生产阈值全部 `undefined` 清除），随后重跑该 checker ⇒ `PASS: 3376 task(s) checked — no split-or-commit violations`。

本轮读数（全部在合并 develop 后的 worktree 上）：
- `node --test` 五个红文件 ⇒ **89 pass / 0 fail**（exit 0）
- `scripts/test.sh --for-task … --allow-thin` ⇒ **exit 0**（89 pass / 0 fail）
- `worker-driver.ts --verify-run` ⇒ `classification: "green"`, `exitCode: 0`, `mustFix: []`, `failures: []`
- `anti-drift-touches-check` ⇒ `ANTI-DRIFT OK — 4 actual file(s), all within declared Touches (7 glob(s))`
- `it0-split-or-commit-check --root <worktree>` ⇒ **PASS**

## Blocker

**2026-12-11T11:17:53.441Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=ff: fan-in-ff-merge: suite 证书 — suite_head..tip 恰为本任务的单个 flip-done 提交（身份判定：仅 M tasks/gap-develop-baseline-fix-20261211t0851z.md）⇒ 判惰性，⛔ 未调分类器
fan-in-ff-merge: FF FAILED — ! [rejected]            task/gap-develop-baseline-fix-20261211t0851z -> develop (non-fast-forward); not a fast-forward. Retry record written (attempt 1). Return to 无锁段 step 1 (merge develop again — 必须 merge 不得 rebase, AC75), re-judge the delta (step 2) and re-run.
fan-in-ff-merge: measure ff_only_locked=false
- run_id：wk-prod-anchor
- session_id：f282115d-079f-4f59-84b3-1051ca7b0ee9
