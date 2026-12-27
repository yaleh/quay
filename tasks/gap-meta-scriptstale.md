---
id: gap-meta-scriptstale
title: drivers 读数无法表达「driver 在跑旧代码」：meta 轮连续 6 轮被 30min 默认看门狗丢掉
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
常驻 driver 只在启动时加载代码，脚本落地后没有任何机制让它重载、也没有读数能表达这件事：meta 的 6 轮全是非 verified（lastRoundOutcome=stopped-mid-round），而它的看门狗修复（commit 9cb3a067a，21:13 落地）比该进程（19:41 起）新 ⇒ 进程在跑修复前的代码，于是每轮仍被扁平 30min 默认界杀掉，轮产出的 divergence/提案/决策全部丢弃。同族原则在 web server 侧已有 done 任务（gap-webui-server-stale-code-no-restart-detection），driver 侧是硬规则 5b 的兄弟实例、今天无主：`drivers` 读数只有 running / staleSecs，结构上无法把「活着」与「活着但在跑旧代码」分开。

本轮读数（drivers.meta.consecutiveFailedRounds）= `6`，采于 2026-12-27T13:15:11Z，由 meta-driver 机械采集。
涉及机制关键词：`scriptStale`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node --test plugin/test/driver-reading-script-stale.test.mjs` ⇒ 测试跑两个臂：起点早于脚本改动的 driver ⇒ 该 kind 的读数报陈旧加载（scriptStale:true 且指向脚本路径/进程起点），脚本未变的 driver ⇒ 报非陈旧；两臂都从真实读出面取数，改坏实现必红。

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/driver-carrier-readings.ts`
- `plugin/scripts/driver-runtime.ts`
- `plugin/test/driver-reading-script-stale.test.mjs`
- `tasks/gap-meta-scriptstale.md`