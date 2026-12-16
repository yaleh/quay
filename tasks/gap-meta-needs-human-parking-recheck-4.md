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

## AC（draft）
- [ ] `node --test plugin/test/needs-human-parking-recheck.test.mjs && node -e "const cp=require('child_process');const r=cp.execFileSync(process.execPath,['--experimental-strip-types','plugin/scripts/needs-human-parking-recheck.ts','--root','.','--json'],{encoding:'utf8'});const d=JSON.parse(r);if(!d.evaluated){console.error('not evaluated: '+d.reason);process.exit(3)}if(!(d.needs_human_total>=1)){console.error('empty population: nothing was judged');process.exit(3)}const unreadable=(d.tasks||[]).filter(t=>t&&t.state==='not-evaluated').map(t=>t.id);if(d.counts['not-evaluated']!==0||unreadable.length>0){console.error('needs-human parking records still unreadable: counts.not-evaluated='+d.counts['not-evaluated']+' ids='+unreadable.join(','));process.exit(1)}console.log(JSON.stringify({needsHuman:d.needs_human_total,unreadable:0}))"` ⇒ 读取器能读懂这两种手写形态后，该人群不再有 not-evaluated 记录（两种形态各自落到 no-registered-judge 这类可读取值），且既有三种已注册形态的单元用例全绿（⛔ 不靠改任务体重写来达标）。

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/needs-human-parking-recheck.ts`
- `plugin/test/needs-human-parking-recheck.test.mjs`
- `tasks/gap-meta-needs-human-parking-recheck-4.md`