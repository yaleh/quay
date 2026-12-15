---
id: gap-meta-collectsynchealth-2
title: syncHealth 无法区分「消抖后的持续 take-develop 拒绝」与「没有终局事件的不明失败」
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
同一窗口里 semanticBegin=40，而终局只有 semanticResolved=1、semanticTakeDevelopRefused=0、semanticTakeDevelopFailed=0、semanticAlignFailed=0、semanticFfFailed=0 —— 39 次语义同步没有计入任何终局。读者既不能判定这是持续拒绝（refuseTakeDevelop 按同因消抖成零事件、那条拒绝已滚出 200 行窗口）还是失败没落痕，而 lastDocToDevelop="ok" 又让整个读数看起来健康；「读不懂」与「没有阻塞」同形。

本轮读数（syncHealth.semanticConflict）= `39`，采于 2026-12-15T07:34:28Z，由 meta-driver 机械采集。
⚠️ 机制词 `collectSyncHealth` 命中【已完成】任务：gap-meta-call-author-develop-take-develop-30.md[done]、gap-meta-collectsynchealth.md[done]、gap-meta-doc-develop-sync-semantic-take-develop-failed.md[done]、gap-meta-synchealth-doc-to-develop-outcome-invisible.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## Acceptance Criteria
- [x] `node --experimental-strip-types --input-type=module -e "import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import { collectSyncHealth } from './plugin/scripts/meta-driver.ts';const dir=fs.mkdtempSync(path.join(os.tmpdir(),'synch-ongoing-'));fs.mkdirSync(path.join(dir,'.quay'),{recursive:true});const rows=[{ts:'2026-01-01T00:00:00Z',event:'doc-develop-sync-semantic-take-develop-refused',phase:'take-develop',reason:'dirty-working-tree',offendingPaths:['tasks/x.md']},{ts:'2026-01-01T00:01:00Z',event:'doc-develop-sync-semantic',phase:'begin'},{ts:'2026-01-01T00:02:00Z',event:'doc-develop-sync-semantic-conflict',phase:'merge'},{ts:'2026-01-01T00:03:00Z',event:'doc-develop-sync-semantic',phase:'begin'},{ts:'2026-01-01T00:04:00Z',event:'doc-develop-sync-semantic-conflict',phase:'merge'}];fs.writeFileSync(path.join(dir,'.quay','doc-develop-sync.jsonl'),rows.map(r=>JSON.stringify(r)).join(String.fromCharCode(10)));const h=collectSyncHealth(dir,4);fs.rmSync(dir,{recursive:true,force:true});const exposed=(typeof h.semanticTakeDevelopRefused==='number'&&h.semanticTakeDevelopRefused>0)||JSON.stringify(h).includes('dirty-working-tree');if(!exposed){console.error('窗口内两次 semantic-conflict 没有计入的终局，syncHealth 也不暴露仍在持续的 take-develop 拒绝（refused='+h.semanticTakeDevelopRefused+' resolved='+h.semanticResolved+' conflict='+h.semanticConflict+'）');process.exit(1);}console.log(JSON.stringify({exposed:true,refused:h.semanticTakeDevelopRefused,conflict:h.semanticConflict}));"` ⇒ 载体里存在一条仍在持续（其后没有清除事件）的 take-develop 拒绝时，即使该事件落在计数窗口之外，collectSyncHealth 也必须把它暴露出来（refused 计数非零，或以某个字段带出该拒绝的成因）；这样「一直在被拒绝」与「失败了没落痕」在读数上不再同形。

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/scripts/driver-filters.ts`
- `plugin/test/meta-driver.test.mjs`
- `plugin/probes/meta-driver.md`
- `tasks/gap-meta-collectsynchealth-2.md`

## Evidence

工作树 `/home/yale/work/quay-worktrees/gap-meta-collectsynchealth-2`，分支 `task/gap-meta-collectsynchealth-2`，实现提交 `c00fd0e3e`。

**AC 实跑（绿臂）**：上述判据在工作树内原样跑 ⇒ `{"exposed":true,"refused":0,"conflict":2}` / exit 0。注意 `refused=0`：拒绝事件确实在计数窗口之外，暴露它的是新字段 `ongoingTakeDevelopRefusal`（`state:"ongoing"`、`cause.reason:"dirty-working-tree"`），而不是把窗口外的拒绝塞进 `semanticTakeDevelopRefused`（那会让这个量不再是「窗口内拒绝事件数」）。

**AC 可假臂（DoD1）**：在同一判据上、对**改码前的基线** d6cf89227（`git worktree add --detach /tmp/negctl-collectsynchealth-2 d6cf89227`）原样跑 ⇒ 打印「…syncHealth 也不暴露仍在持续的 take-develop 拒绝（refused=0 resolved=0 conflict=2）」/ exit 1。判据在改坏实现时会红，故它是测量而非回声。

**生产载体 replay（按 ts 截断同一份 `.quay/doc-develop-sync.jsonl`，⛔ 非夹具）**：
- `04:30:00Z` → window(refused)=4，`state=ongoing inWindow=true`（拒绝事件还在窗口内）
- `07:25:00Z` → window(refused)=**0**，`state=ongoing inWindow=false`，成因 `dirty-working-tree`（04:22:56 那条）——**这正是本任务要暴露的形态**：窗口内零拒绝事件而阻塞仍在
- `07:34:28Z`（Finding 的采样时刻）→ `state=none`：07:33:21 的 `semantic-resolved` 已把阻塞清除 ⇒ 该字段此时报 none 是**正确**的，不是漏报

**副产品（同一 replay 暴露的第二半）**：那次窗口里 39 轮 semantic 并非「没有落痕」——每一轮的 doc→develop 结局都落在 `doc-develop-sync-bidirectional` 的 `docToDevelop` 上，只是 `lastDocToDevelop` 只留最后一条（07:33:21 那条恰是 `true`）。故新增窗口内计数 `docToDevelopEvents` / `docToDevelopFailed`：现值读数为 `events=42 / failed=38 / resolved=1`，38 轮失败从「没有任何终局」变成可数的量。分母 0 ⇒ 该维未测量（⛔ 不读成「全部成功」）。

**摘要**：新增 token `sync-refusal:<state>:<reason>`（阻塞开始 / 成因变更 / 清除各唤醒语义半一次）；计数与 ts/offendingPaths ⛔ 不进摘要（每轮都可能变 ⇒ 变化检测闸失效，硬规则 4 推论一），已加负臂测试锚住。

**不新建并行机制（DoD2）**：持续态的判据与**写侧消抖共用同一个扫描器**（`driver-filters.scanOngoingTakeDevelopRefusal`，`isSyncClearedEvent` 是同一个「已清除」定义）——读侧说「仍在拒绝」与写侧说「同因不重复落痕」现在是同一件事（硬规则 5b），⛔ 不是又抄一份「末尾往回扫」。`driver-filters` 既有 103 例、`meta-driver` 既有+新增 223 例全绿 ⇒ 消抖行为未变。

- 该轴仍暗,理由: 本任务只在既有 syncHealth 读数上增加字段与计数，并把写侧已有的末尾回溯扫描提成一个共用导出；meta-driver→driver-filters 的 import 边改前已存在，未新增模块间依赖边、未改包结构，无可采的数值读数。
