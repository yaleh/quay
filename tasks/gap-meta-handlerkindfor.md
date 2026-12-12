---
id: gap-meta-handlerkindfor
title: meta-driver 的 handler 派生把【body 上带 PARKED 标记的 todo/ready 任务】读成在办的
  worker，使该 AC 的真实偏离被当作瞬态窗口压掉
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-972
---
## Finding
`collectGoalAcTasks` 只读 frontmatter 的 `status`，不读任务体行首的 `**PARKED**` 标记，于是 `handlerKindFor` 把一个已被 `ready-pool-check.isParked` 排除出派发池的载体报成 `worker/healthy`（本轮 AC-972 → `gap-ac972-throughput-routine-witness-anchor` 正是这一形态），probe 侧据此静默一条真实偏离。

本轮读数（divergences.AC-972.handler.taskId）= `{"kind":"worker","state":"healthy","taskId":"gap-ac972-throughput-routine-witness-anchor"}`，采于 2026-12-12T09:28:55Z，由 meta-driver 机械采集。
⚠️ 机制词 `handlerKindFor` 命中【已完成】任务：gap-meta-createautodrivetask.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## Acceptance Criteria
- [x] `node --experimental-strip-types -e "const fs=require('fs'),os=require('os'),path=require('path');const nl=String.fromCharCode(10);const r=fs.mkdtempSync(path.join(os.tmpdir(),'parked-handler-'));const d=path.join(r,'tasks');fs.mkdirSync(d);fs.writeFileSync(path.join(d,'t-parked.md'),['---','id: t-parked','status: todo','goal_ac: AC-PARKED','---','**PARKED** (fixture) waiting on a human ruling',''].join(nl));fs.writeFileSync(path.join(d,'t-live.md'),['---','id: t-live','status: todo','goal_ac: AC-LIVE','---','ordinary body',''].join(nl));import('./plugin/scripts/meta-driver.ts').then(m=>{const rd=m.collectGoalAcTasks(r);if(!rd.evaluated){console.error('store unreadable: '+rd.cause);process.exit(1)}const drv=[{kind:'worker',running:true}];const h=m.attachDivergenceHandlers([{id:'AC-PARKED',kind:'active-but-failing',status:'active',verdict:'fail',reason:'x'},{id:'AC-LIVE',kind:'active-but-failing',status:'active',verdict:'fail',reason:'x'}],drv,rd.links);const park=h[0].handler||{},live=h[1].handler||{};if(park.kind==='worker'&&park.state==='healthy'){console.error('body-PARKED todo carrier still derived as a live healthy worker: '+JSON.stringify(park));process.exit(1)}if(!(live.kind==='worker'&&live.state==='healthy'&&live.taskId==='t-live')){console.error('over-correction: ordinary todo carrier no longer derived worker/healthy: '+JSON.stringify(live));process.exit(1)}console.log('ok parked='+JSON.stringify(park)+' live='+JSON.stringify(live))}).catch(e=>{console.error(e.message);process.exit(1)})"` ⇒ 两臂都成立：body 带行首 `**PARKED**` 的 todo 载体不再被派生为 `worker/healthy`（可派成 none/absent 或任一可区分的非健康态），而普通 todo 载体仍是 `worker/healthy` 且带具名 `taskId`（负控制，防「一律不认 goal_ac 链接」的过度修复）。

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence
**根因（读代码，不猜）**：停放标记只活在**任务体**里，不改 frontmatter 的 `status`——`ready-pool-check.isParked` 靠行首 `**PARKED**`（optional blockquote，且先掩掉 code span/fence：引用标记 ≠ 打上标记）把载体排除出派发池；而 `collectGoalAcTasks` 解析了同一份 `tasks/*.md` 却只吐 frontmatter 的 status，`handlerKindFor` 于是把「永不派发」读成「在办的 worker」。probe 规格把 `handler.state: healthy` 当**瞬态窗口**静默 ⇒ 该 AC 的真实偏离（没人会来落地）被压掉。

**修法（修既有机制，⛔ 未新建并行机制）**：
- `collectGoalAcTasks` 在**同一遍**读文件时多留一份正文（`parseTask` 的同一投影），交给 `ready-pool-check.isParked`——就是派发池用的那个判官 ⇒ 两处对同一载体同源；⛔ 本文件不写第二份 `**PARKED**` 正则。
- `GoalAcTaskLink` 增必填 `parked: boolean`（读数 `evaluated:true` 时它一定被测量过；手工构造链接的旧调用方省略 ⇒ 按未标记处理，行为与改前一致）。
- `handlerKindFor` 的「在办」= `status ∈ {todo,ready}` **∧ `parked !== true`**；停放 ⇒ 保持 `none`/`absent`（与 `needs-human` 链接同一处置：需要人 unpark 或另立）。普通载体照旧 `worker/healthy` + 具名 `taskId`。
- `plugin/probes/meta-driver.md` 的契约同步：`handler.kind=worker` 的证明条件与 `goalAcTasks` 行形状（`{ac, taskId, status, blockingDeps, parked}`）都写明 `parked`，⛔ 不留一份过时口径。

**判据实跑**（worktree `/home/yale/work/quay-worktrees/gap-meta-handlerkindfor`，2026-12-12）：
- AC 判据原样跑 ⇒ exit 0，输出 `ok parked={"kind":"none","state":"absent"} live={"kind":"worker","state":"healthy","taskId":"t-live"}`。
- 取假臂 A（删掉 `&& l.parked !== true`，即回到旧行为）⇒ exit 1：`body-PARKED todo carrier still derived as a live healthy worker: {"kind":"worker","state":"healthy","taskId":"t-parked"}`。
- 取假臂 B（令链接永不成立，模拟过度修复）⇒ exit 1：`over-correction: ordinary todo carrier no longer derived worker/healthy: {"kind":"none","state":"absent"}`。两臂互补 ⇒ 判据在两个方向都能取假；还原后 exit 0。
- 单元回归（新用例含「引用 ≠ 打上」第三臂：code span 里的标记不构成停放）：`node --test plugin/test/meta-driver.test.mjs` ⇒ tests=210 pass=210 fail=0。
- scoped 门（fan-in 的同一条）：`bash scripts/test.sh --for-task gap-meta-handlerkindfor --allow-thin` ⇒ exit 0（tests=210 pass=210 fail=0）。首跑 exit 3 = `PREBUILT_DIST_MISSING`，按契约在工作树内跑三条 build 命令后重跑绿。

## ADR-007 暗轴（L_D / L_G）
- L_D import-graph-check (scoped gate + early gate, worktree, 2026-12-12): files=677 edges=2024 (value 1855 / type 169) valueSccs=0 typeSccs=0 reverseEdges=0 headBaseline {"valueSccs":0,"typeSccs":0,"reverseEdges":0} verdict=PASS
- L_G archguard: 该轴仍暗,理由:本轮修复是单个纯函数层的字段投影与一个既有判官的复用，未改动包/实体依赖结构；L_G 读数不在本任务判据内，故不单独取（L_D 已给出可核对的具体量）

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/test/meta-driver.test.mjs`
- `plugin/probes/meta-driver.md`
- `tasks/gap-meta-handlerkindfor.md`