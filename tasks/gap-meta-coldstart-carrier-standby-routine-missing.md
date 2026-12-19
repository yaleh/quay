---
id: gap-meta-coldstart-carrier-standby-routine-missing
title: 把已落地的 cold-start 载体生产者登记进 quality driver 例程表，让 AC-994 在生产根上被刷新
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
AC-994 读 `.quay/report-goal-920-coldstart.json`。它的生产者 `plugin/scripts/coldstart-warmup-carrier.ts` 已落地且**实测可跑**（gap-meta-coldstart-warmup-carrier-2，2026-12-19：`--run --root .` 一次 ~55s 写出 `evaluated:true` 载体，AC-994 自己的判据在其上 exit 0；把生产臂改成「一轮抽干」⇒ 生产者 `evaluated:false` 且判据 exit 1；载体不在 ⇒ exit 3）。**但没有任何机件在生产 workspace 根上跑它**：

- `grep -c coldstart plugin/scripts/quality-gate-driver.ts` = **0** —— 而本工作区每条常驻产出者的既定落点就是该驱动的例程表：`report-refresh` 与 `throughput-ab-refresh` 都采用「某个 `goals/*.md` 判据读该载体 ⇒ default-on demand 装配（段缺席也装配，段只用于调参/kill switch）」的形态。
- 载体是**各 workspace 自己的**运行时态（现已 gitignored），worker 只能在**自己的工作树**里写它 ⇒ 「取测量」永远能在 worktree 里成功，而生产根永远读不到它。这正是 AC-994 divergence 连续 19 轮 not-evaluated 的机制一半。
- ⛔ 缺的不是生产者、不是测量、也不是第二个生产者（已被明确否决），而是把**已存在的**生产者登记进例程表的那一步。in-Touches 之外不要新建并行协议。

## Acceptance Criteria
- [ ] `plugin/scripts/quality-gate-driver.ts` 的 `qualityGateRoutines(root, opts)` 在「某个 `goals/*.md` 判据读 `.quay/report-goal-920-coldstart.json`」的 workspace 上返回一条名为 `coldstart-carrier` 的例程，而在该判据缺席的 workspace 上**不**返回（两条臂都取到读数）；并有一次真实 run：该例程的 Fact 为 `state=verified`、该 workspace 根出现 `.quay/report-goal-920-coldstart.json` 且 `evaluated:true`（由生产者自己的 `readColdstartCarrier` 读回，⛔ 不是例程里重写的 JSON），且 run 后 `git status --porcelain` 为空（写出的路径必须已被 gitignore）⇒ 「生产根上有载体」由机制保证，不再依赖人手跑一次。
- [ ] 生产者失败时例程记 `failed` + 生产者自己的 reason（`evaluated:false` / 非零退出 / 载体不可读），⛔ 不得记 `verified`（硬规则 3b：读不懂 ≠ 合格）。

## Definition of Done
- [ ] 上面的判据实跑通过，且判据本身能取假：把生产者换成 no-op 或让它失败时，第一条判据必须变红，而不是仍然 `verified`。
- [ ] 例程只**消费** `plugin/scripts/coldstart-warmup-carrier.ts`（不重写协议、不新增第二个生产者），并把它自己的实测成本（一次 run ~55s、2 次真模型调用）写进 interval 的推导，⛔ 不设凭空的魔数。

## Touches
- `plugin/scripts/quality-gate-driver.ts`
- `plugin/scripts/coldstart-carrier-routine.ts`
- `plugin/test/coldstart-carrier-routine.test.mjs`
- `plugin/scripts/capability-catalog-declarations.json`
- `tasks/gap-meta-coldstart-carrier-standby-routine-missing.md`