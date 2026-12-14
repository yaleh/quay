---
id: gap-meta-effectivecapacity
title: throughput A/B carrier must emit per-arm effectiveCapacity (slot-hours /
  pool width / CPU PSI) so AC-983 is evaluable
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-983
---
## Finding
plugin/scripts/throughput-ab.ts emits no effectiveCapacity block, so AC-983's criterion exits 3 (not-evaluated) every round and GOAL-918's capacity confound can never be separated from the measured regression.

本轮读数（criteria.AC-983.verdict）= `"not-evaluated"`，采于 2026-12-13T22:09:28Z，由 meta-driver 机械采集。
⚠️ 机制词 `effectiveCapacity` 命中【已完成】任务：gap-full-suite-runner-dedupe-memory-envelope-to-probe.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

### 先查已有机制：它们为什么没解决它（2026-12-14）

`effectiveCapacity` 在仓库里只有两处既有落点，两处都是**点时刻的 cgroup 上限探测**：
`plugin/scripts/effective-capacity-probe.ts`（读 `cpu.max` / `memory.max`，回答「容器现在被限到多少核 / 多少内存」）
与它的第一个消费者 `full-suite-runner.ts#readEffectiveTotalMemBytes()`（`gap-full-suite-runner-dedupe-memory-envelope-to-probe`，done）。
两者都没有**按时间窗积分的历史序列**，与 A/B 两臂的窗口结构上无关 ⇒ 它们回答不了 AC-983 要的
「这一臂的窗口里，有几个 worker 槽 × 多少小时 / 主机压力多高」。**缺的不是第三个点探测，而是一条窗口积分**：
把点探测搬进 carrier 只会得到一个「当下的数」冒充「这一臂的数」。所以我不是在那两个任务旁边新造并行机制，
而是把**同一批正本**接到一条新的窗口积分上，⛔ 没有第二套实现：
- `psi-window-join.ts#windowMeanStall` —— 全仓库唯一的窗口 PSI 聚合（psi-failure-correlation-check 也 import 它）；
- `cap-from-gate.ts#computeDesiredBand` —— 生产自己的容量档位判据（60 = WAIT / 85 = EXTREME）；
- `driver-config.ts#driverCap` —— 并发 cap 单一真相源（`drivers.yml`，分派器自己读的那一个）；
- `perfile-failure-rate.ts#resolveCarrierRoot` —— 载体根解析唯一约定（worktree 里 `.quay/` 是 gitignored）。

## AC（draft）
- [x] `node -e "const fs=require('fs'),cp=require('child_process');let d;try{d=JSON.parse(fs.readFileSync('.quay/throughput-ab.json','utf8'))}catch(e){console.error('unreadable carrier: '+e.message);process.exit(3)}const pb=d.producerBinding,decl=pb&&pb.producerSha;let disk=null;try{disk=cp.execFileSync('git',['hash-object','plugin/scripts/throughput-ab.ts'],{encoding:'utf8'}).trim()}catch(e){}if(typeof decl!=='string'||!/^[0-9a-f]{40}$/.test(decl)||disk===null){console.error('producer binding unreadable');process.exit(3)}if(decl!==disk){console.error('carrier written by throughput-ab@'+decl.slice(0,12)+' but on-disk producer is '+disk.slice(0,12)+' -> re-measure');process.exit(3)}const num=v=>typeof v==='number'&&Number.isFinite(v);const e=d.effectiveCapacity;if(!e||e.evaluated!==true){console.error('carrier has no evaluated effectiveCapacity block');process.exit(1)}const a=e.arms||{},bad=[];for(const n of ['baseline','candidate']){const x=a[n];if(!x||typeof x!=='object'){bad.push('arms.'+n+' missing');continue}for(const k of ['slotHours','poolWidthP50','cpuPsiAvg10'])if(!num(x[k]))bad.push('arms.'+n+'.'+k+'='+JSON.stringify(x[k])+' is not numeric')}if(!(num(a.baseline&&a.baseline.slotHours)&&a.baseline.slotHours>0))bad.push('baseline slotHours must be a positive number');else{const r=a.candidate.slotHours/a.baseline.slotHours;if(!num(e.slotHoursRatio)||Math.abs(e.slotHoursRatio-r)>1e-6*Math.max(1,Math.abs(r)))bad.push('effectiveCapacity.slotHoursRatio='+JSON.stringify(e.slotHoursRatio)+' disagrees with the arms ('+r+')')}if(['comparable','not-comparable'].indexOf(e.verdict)<0)bad.push('verdict='+JSON.stringify(e.verdict)+' must be comparable|not-comparable');if(bad.length){console.error(bad.join(' | '));process.exit(1)}console.log(JSON.stringify({verdict:e.verdict,slotHoursRatio:e.slotHoursRatio}))"` ⇒ A carrier re-produced by the on-disk producer declares numeric slotHours / poolWidthP50 / cpuPsiAvg10 for both arms and a slotHoursRatio that reconciles with them, so AC-983's criterion yields pass or fail instead of exit 3 (not-evaluated).

## DoD（draft）
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence (2026-12-14)

**① 判据实跑（worktree `/data/home/yale/work/quay-worktrees/gap-meta-effectivecapacity`）**
carrier 由本分支的 producer 现场重产：`--root <worktree> --carriers-root /data/home/yale/work/quay`
（`.quay/*.jsonl` 是 gitignored 运行态，worktree 结构上没有 ⇒ 新增的 `--carriers-root` 显式指向拥有 loop 的工作区；
producerBinding 仍按 `--root` 的 blob 计算，所以 criterion 的 `git hash-object` 与它同源）。
criterion 输出 `{"verdict":"comparable","slotHoursRatio":0.5163003295756228}`，exit 0。

**② 判据能取假（两处注入，各跑一次，均在跑完后还原并复跑回绿）**
- 注入 A：`slotHoursRatio` 乘 1.5 ⇒ exit 1，`effectiveCapacity.slotHoursRatio=0.7739… disagrees with the arms (0.5159…)`；
- 注入 B：`arm.poolWidthP50 = null` ⇒ exit 1，`carrier has no evaluated effectiveCapacity block`（block 自身的
  `capacity-slot-hours-not-positive` 守卫先把它判成 evaluated:false，criterion 侧同样红）。
还原后 `grep -c MUTATION` = 0，criterion 复跑 exit 0。

**③ 生产读数（主检出 `.quay/`，2026-12-14T02:0xZ）**
- baseline 臂：`slotHours`=320.70（5 槽 × 64.14h covered）、`poolWidthP50`=5、`cpuPsiAvg10`=35.62（GO）、
  coverage=89.1%（carrier 始于 2026-12-10T00:51Z，早于窗口起点 7.86h ⇒ `uncoveredHours`，⛔ 不算产能损失）；
- candidate 臂：`slotHours`=163.92（5 槽 × 32.78h）、`cpuPsiAvg10`=41.48（GO）、coverage=99.96%、`downtimeHours`=0；
- ⇒ `capacityPerHourRatio`=1.000（两臂都跑满 5 槽 ⇒ 槽供给相同）、`psiBandParity`=true（两臂同档 GO）、
  `verdict`=`"comparable"`；`slotHoursRatio`=0.516 是**窗口长度比**（72h vs 30h），criterion 用两臂现算复核。
  读数结论：candidate 臂的吞吐差 **不是** 由产能造成的（槽供给相同、生产档位相同）。

**④ 暗轴记录（ADR-007）**
- L_G import-graph-check: valueSccs=0 typeSccs=0 reverseEdges=0（files=685 edges=2073 verdict=ok）
  —— archguard 对这个 scope 的 package 级环检查是 `evaluated:false`（plugin/scripts 无目录级模块图），
  所以取本仓 `import-graph-check` 的数值读数：它正是 archguard 报 0 环时那条「0 环」的棘轮本体。

**⑤ 门**
`bash scripts/test.sh --for-task gap-meta-effectivecapacity --allow-thin` → exit 0，`tests 62 / pass 62 / fail 0`；
`plugin/test/throughput-ab.test.mjs` 新增 (c1)-(c12) 十二条（健康臂、缺载体、撕裂载体、真实停产、PSI 换档、
无 PSI 序列、PSI 点太少、载体起得太晚、晚起但在覆盖地板内、真实工作区、carriersRoot、CLI 摘要真值分支）。

## Touches
- `plugin/scripts/throughput-ab.ts`
- `plugin/test/throughput-ab.test.mjs`
- `tasks/gap-meta-effectivecapacity.md`