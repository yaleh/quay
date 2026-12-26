---
id: gap-meta-handlerkindfor-3
title: pass-but-unflipped must not route a todo carrier with unmet blockingDeps
  as an unblocked window
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1066
---
## Finding
handlerKindFor's pass-but-unflipped branch treats any unparked todo/ready goal_ac link as a live window and never consults that link's blockingDeps, so AC-1066 (criterion passing 26 consecutive rounds; only carrier `gap-goal927-activation-gate-criterion-root` is todo with blockingDeps `["gap-goal927-init-half-coverage-uncovered"]`, itself needs-human) routes identically to an unblocked carrier — handler goal/healthy — and the probe spec suppresses it as a transient window forever.

本轮读数（divergences.AC-1066.handler）= `{"kind":"goal","state":"healthy"}`，采于 2026-12-26T22:46:56Z，由 meta-driver 机械采集。
⚠️ 机制词 `handlerKindFor` 命中【已完成】任务：gap-ac1071-unparseable-criterion-scored-violated-not-not-evaluated.md[done]、gap-meta-accarrierreading.md[done]、gap-meta-createautodrivetask.md[done]、gap-meta-finalizeorphandispatch.md[done]、gap-meta-goal-ac-human-held-task-status.md[done]、gap-meta-handlerkindfor.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## Acceptance Criteria
- [x] `node --no-warnings --experimental-strip-types --input-type=module -e "import { handlerKindFor } from './plugin/scripts/meta-driver.ts';const ac='AC-9001';const d={id:ac,kind:'pass-but-unflipped',status:'active',verdict:'pass',reason:'pass'};const link=(deps)=>({ac,taskId:'carrier-task',status:'todo',blockingDeps:deps,parked:false});const free=JSON.stringify(handlerKindFor(d,[link([])],[]));const blocked=JSON.stringify(handlerKindFor(d,[link(['needs-human-dep'])],[]));if(blocked.indexOf('needs-human-dep')<0){console.error('UNMET: a todo carrier whose declared blockingDeps are unmet routes exactly like an unblocked one ('+blocked+'), so the probe cannot tell a will-land window from a carrier that cannot be dispatched');process.exit(1)}if(free.indexOf('needs-human-dep')>=0){console.error('UNMET: negative control leaked the prerequisite id');process.exit(1)}console.log(JSON.stringify({free,blocked}))"` ⇒ The routing for a pass-but-unflipped AC whose only carrier is todo/ready with a non-empty blockingDeps names the unmet prerequisite, so it is distinguishable from an unblocked carrier (which keeps routing as the goal-driver window); a paired free-carrier control must not name it.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence
- **判据实跑**（worktree `/data/home/yale/work/quay-worktrees/gap-meta-handlerkindfor-3`，2026-12-27T07:2x+08:00）：exit 0，输出 `{"free":"{\"kind\":\"goal\",\"taskId\":null}","blocked":"{\"kind\":\"none\",\"taskId\":null,\"carrier\":{\"taskId\":\"carrier-task\",\"status\":\"todo\",\"blockingDeps\":[\"needs-human-dep\"]}}"}`。
- **生产载体读数**（不是夹具，2026-12-27T07:2x+08:00）：`collectGoalAcTasks(<worktree>)` 读出 `{ac:AC-1066, taskId:gap-goal927-activation-gate-criterion-root, status:todo, blockingDeps:["gap-goal927-init-half-coverage-uncovered"], parked:false}`（未满足的前置 `gap-goal927-init-half-coverage-uncovered` 自身 status=needs-human）；`attachDivergenceHandlers` 给出 `{"kind":"none","state":"parked","carrier":{"taskId":"gap-goal927-activation-gate-criterion-root","status":"todo","blockingDeps":["gap-goal927-init-half-coverage-uncovered"]}}` —— 同一份读数在修前是 `{"kind":"goal","state":"healthy"}`（= Finding 里那行），修后不再被 probe 规格当瞬态窗口沉默。
- **取假臂**（2026-12-27T07:4x+08:00）：把 `declaredBlockingDeps` 临时改成恒返 `[]`（= 改坏实现）⇒ 同一判据 exit 1（`UNMET: ... ({"kind":"goal","taskId":null})`），`plugin/test/meta-divergence-pending-adjudication-handler.test.mjs` 的 (g)(h) 两条红、既有 (a)–(f) 全绿 ⇒ 红点是本改动引起的，不是全局坏；`git checkout -- plugin/scripts/meta-driver.ts` 复原后判据 exit 0、该文件 8/8 绿。
- **回归**：`node --test plugin/test/meta-driver.test.mjs` ⇒ 235/235 pass；`node --test plugin/test/meta-divergence-pending-adjudication-handler.test.mjs` ⇒ 8/8 pass。
- **scoped 门**（driver fan-in 同一条命令）：`bash scripts/test.sh --for-task gap-meta-handlerkindfor-3 --allow-thin` ⇒ exit 0（22 条 change-relevant 静态检查全 PASS + 243/243 测试通过，含本任务改动的那个测试文件）；`registry-bare-filename-scan.ts --check` ⇒ PASS。
- **修的是既有机制**：只扩 `handlerKindFor` 的 pass-but-unflipped 分支，读同一份 `GoalAcTaskLink.blockingDeps`（gap-meta-goalactasks 已算出的活阻塞集，判据与准入判官 `judgeDeps` 同源），走既有的 `carrier` ⇒ `state:"parked"` 通道；⛔ 未新建读数、未新增 divergence kind、未新建任务通道。可派发载体 / 已有 done 载体仍走原窗口；读数逐轮重算，前置落地后自动回到 `goal`。

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/test/meta-divergence-pending-adjudication-handler.test.mjs`
- `plugin/probes/meta-driver.md`
- `tasks/gap-meta-handlerkindfor-3.md`

## Dark axis (ADR-007)
- 该轴仍暗,理由:本改动只扩 `handlerKindFor` 一个纯函数分支（不新增模块、不新增跨层依赖边，L_D/L_G 结构不因它改变），而 archguard MCP 在本 worker 会话 ToolSearch 取不到 schema（零结果）⇒ 本轮 L_D/L_G 无读数，标仍暗
