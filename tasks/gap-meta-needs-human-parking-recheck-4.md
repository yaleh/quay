---
id: gap-meta-needs-human-parking-recheck-4
title: needs-human 停放原因读取器必须读懂人手写的两种记录形态（**为什么是 needs-human** 与无项目符号的 阻碍原因）
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
两个在办的 needs-human 任务今日全部落在 not-evaluated：`## Needs-Human` 里人写的 `**为什么是 needs-human**：` 未被注册为记录形态，而 `阻碍原因：` 行缺项目符号也不匹配 NEEDS_HUMAN_REASON_RE ⇒ 该人群（含承载 AC-973 的裁定任务）的记录永远无法被复判，'停放原因是否已过期' 对全部 2 条都未测量。修复点在读取器侧（模块头注释自己要求『每个 parking 记录生产者都必须被读取』），⛔ 不改人的停放注记。

本轮读数（parking.needsHuman.counts.not-evaluated）= `2`，采于 2026-12-16T19:20:55Z，由 meta-driver 机械采集。
⚠️ 机制词 `needs-human-parking-recheck` 命中【已完成】任务：gap-ac972-throughput-routine-witness-anchor.md[done]、gap-capability-catalog-model-declaration-states-value.md[done]、gap-ci-red-needs-human-recheck-real-board-zero-pin.md[done]、gap-cross-project-dogfood-quay-self-usage-c1-5ibcgo.md[done]、gap-develop-baseline-fix-20261212t1224z.md[done]、gap-meta-needs-human-parking-recheck.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## Acceptance Criteria
- [x] `node --test plugin/test/needs-human-parking-recheck.test.mjs && node -e "const cp=require('child_process');const r=cp.execFileSync(process.execPath,['--experimental-strip-types','plugin/scripts/needs-human-parking-recheck.ts','--root','.','--json'],{encoding:'utf8'});const d=JSON.parse(r);if(!d.evaluated){console.error('not evaluated: '+d.reason);process.exit(3)}if(!(d.needs_human_total>=1)){console.error('empty population: nothing was judged');process.exit(3)}const unreadable=(d.tasks||[]).filter(t=>t&&t.state==='not-evaluated').map(t=>t.id);if(d.counts['not-evaluated']!==0||unreadable.length>0){console.error('needs-human parking records still unreadable: counts.not-evaluated='+d.counts['not-evaluated']+' ids='+unreadable.join(','));process.exit(1)}console.log(JSON.stringify({needsHuman:d.needs_human_total,unreadable:0}))"` ⇒ 读取器能读懂这两种手写形态后，该人群不再有 not-evaluated 记录（两种形态各自落到 no-registered-judge 这类可读取值），且既有三种已注册形态的单元用例全绿（⛔ 不靠改任务体重写来达标）。

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/needs-human-parking-recheck.ts`
- `plugin/test/needs-human-parking-recheck.test.mjs`
- `tasks/gap-meta-needs-human-parking-recheck-4.md`

## Evidence

**E1 — 修复前后的同一读数（AC 的判据本体；在本任务 worktree 里实跑）**

修复前（develop 原样的读取器，即本 delta 之前的树）：
```
needs-human parking records still unreadable: counts.not-evaluated=2 ids=gap-goal918-guardrail-dilution-needs-window-ruling,gap-goal920-exit-condition4-replay-mechanical-checks-uncovered
```
修复后（AC 命令的第二臂，逐字）：
```
{"needsHuman":2,"unreadable":0}
```
两条各自的落点（`--json` 的 `tasks[]` 读数）：`gap-goal918-…` → `no-registered-judge`，note 写明 `via manual(## Needs-Human / 为什么是 needs-human)`；`gap-goal920-…` → `no-registered-judge`，`via markNeedsHuman(## Needs-Human / 阻碍原因)`（读的是**无项目符号**的那一行）。⛔ 两条都没有落到 `parking-reason-stale`：人的理由不指名任何可复跑的机械判据，落到 `no-registered-judge` 是一次**读数**，不是「读不懂」。

**E2 — 单元用例（AC 的第一臂）**：`node --test plugin/test/needs-human-parking-recheck.test.mjs` ⇒ `tests 33 / pass 32 / fail 0 / skipped 1`；跳过的 `AC2(j)` 是 ARM-2 的真实板臂（当前板上没有声明可跑 unpark 检查的 parked 任务），用例自己 `t.skip` 并写明原因。既有三种已注册形态（`markNeedsHuman(## Needs-Human / 阻碍原因)`、`projectBlockerToTaskRecord(## Blocker / 未落地原因)`、`manual(人工暂停 line)`）的用例全绿。新增 `AC1(i)(a)–(e)` 五臂钉住这两种手写形态 + 三个负控制（行中标签、围栏内标签、无人类标签时机械记录仍被复判）。

**E3 — DoD1：判据本身能取假（负控制，实跑）**：把读取器换回 develop 版本（`git show develop:plugin/scripts/needs-human-parking-recheck.ts > plugin/scripts/…`）后重跑 AC 两臂：第二臂 exit 1，逐字 `needs-human parking records still unreadable: counts.not-evaluated=2 ids=…`（与 E1「修复前」同一读数）；第一臂 exit 1，`pass 29 / fail 3`（三条新臂红）。随后从备份恢复，`git status --porcelain plugin/scripts/needs-human-parking-recheck.ts` 只剩本任务的修改。

**E4 — ADR-007 暗轴（本 delta 的依赖结构读数）**：
- L_D: dependency-edges-added=0, removed=0；import 行 before=12 after=12（`grep -cE '^import ' <file>` = 12 两侧相同；`git diff develop -- <file> | grep -cE '^[-+]import '` = 0）——本 delta 不给插件模块图新增或删除任何边。

**E5 — DoD2：修的是**已有**机制，⛔ 没有新造并行机制**：落点是同一个 `plugin/scripts/needs-human-parking-recheck.ts` 的 `PARKING_RECORD_SOURCES`（模块头注释「每一个 parking 记录生产者都必须被读取」所指的那张注册表）。改动 = ①驱动标签 `阻碍原因：` 的项目符号改为可选；②新增一条**记录形态** `manual(## Needs-Human / 为什么是 needs-human)`。没有新增脚本、没有新增读数文件、没有新增每轮消费者，`PARKING_JUDGES` 一个条目都没动（人的理由不可能复跑机械判据，所以它**不该**有判据）。

⛔ 本任务**没有**改人的停放注记：两个 needs-human 任务体在本 delta 中零改动。
