---
id: gap-meta-lastroundoutcome
title: drivers 读数必须带轮的终态：被看门狗放弃的轮与完成的轮在读数上同形（running:true 掩盖每轮被杀）
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
`.quay/meta-driver-round.jsonl` 里 meta-review 的最近若干轮都是 `failed` + `routine timed out after 1800000ms (caller-side watchdog)`（其后一轮是 `readings failed: goal-store list failed`），而 `drivers` 读数只有 running/supervisorAlive/driverAlive/carrierRecords/carrierLastTs/staleSecs 七个量：被放弃的轮【自己也会写一条记录】⇒ 载体新鲜度在「轮跑完」与「轮被杀」两种世界里都很好，meta driver 每轮被杀这件事在这条读数上结构上不可见（硬规则 4b 代理量 / 3b 未评估与合格同形）。这也是为什么前几轮的复核结论从未到达任何消费者。

本轮读数（drivers.meta.running）= `true`，采于 2026-12-15T02:09:39Z，由 meta-driver 机械采集。
涉及机制关键词：`lastRoundOutcome`（立案前已搜既有任务，无人认领）。

## Acceptance Criteria
- [x] `node --experimental-strip-types --input-type=module -e "import { collectDriverReadings } from './plugin/scripts/meta-driver.ts'; const rows = collectDriverReadings(process.cwd()); const bad = []; for (const k of ['meta','goal','worker','quality','promotion','outer']) { const r = rows.find((x) => x.kind === k); if (!r) { bad.push(k + ': missing'); continue; } if (!Object.prototype.hasOwnProperty.call(r, 'lastRoundOutcome')) bad.push(k + ': no lastRoundOutcome'); else if (![null, 'verified', 'failed', 'aborted', 'stopped-mid-round'].includes(r.lastRoundOutcome)) bad.push(k + ': unrecognized ' + JSON.stringify(r.lastRoundOutcome)); if (!Number.isInteger(r.consecutiveFailedRounds) && r.consecutiveFailedRounds !== null) bad.push(k + ': consecutiveFailedRounds is neither an integer nor null'); } if (bad.length) { console.error('drivers reading still cannot report a round terminal outcome: ' + bad.join(' | ')); process.exit(1); } console.log(JSON.stringify(rows.map((r) => ({ kind: r.kind, outcome: r.lastRoundOutcome, consecutiveFailed: r.consecutiveFailedRounds }))));"` ⇒ 每条 driver 读数都带一个三态可区分的轮终态（verified / failed / aborted / stopped-mid-round / null=未评估）与连续失败轮数；对生产载体跑出 `meta` 的终态与失败轮数，而不是只有 running:true。

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence
- 判据实跑（worktree cwd）：exit 0，六个 kind 全在，`[{"kind":"promotion","outcome":null,"consecutiveFailed":null},…]` —— 空 `.quay` ⇒ null（未评估），⛔ 不是 verified。
- 生产载体实跑（root=`/data/home/yale/work/quay`，2026-12-15T03:04:28Z）：`outer` outcome=`failed` consecutiveFailed=151（**此前这条真实信号在读数上根本不存在**，只有一个 running:true）；`meta` outcome=`verified` consecutiveFailed=0；`promotion`/`worker`/`quality`/`goal` 均 `verified`/0。独立核：`tail -200 .quay/outer-round.jsonl` 逐条数 facts 状态，最后一个全 verified 轮之后再无 verified 轮，尾段长度 148→151（随轮增长）——与读数一致。
- 立案时点回放（用生产 `.quay/meta-driver-round.jsonl` 的**真实记录**，取 ts ≤ 2026-12-15T02:40:51.637Z，⛔ 不合成记录）：`{"lastRoundOutcome":"stopped-mid-round","consecutiveFailedRounds":4}` —— 被看门狗放弃的轮现在在读数上可见（旧读数同一时点只有 running:true）。
- 判据能取假（两条臂）：①把实现里 `lastRoundOutcome` 的赋值改名 ⇒ 同一判据 exit 1（`meta: no lastRoundOutcome | goal: no lastRoundOutcome | …`，在 /tmp 的隔离副本上跑，⛔ 不碰本 worktree）；②把 `roundTerminalOutcome` 改成恒报 `verified` ⇒ 新增单测（四态映射 / streak）当场变红。
- 复用既有机制（DoD ②）：分类谓词 `failureMarker`/`classifyRound` 与尾部窗口读取 `readTailRecords` 从 `workspace-driver-reconciliation.ts` **逐字搬到** Layer 0 的 `driver-carrier-readings.ts` 并由前者 import（⛔ 无第二份谓词，硬规则 5b）；终态四态映射的是 `driver-runtime` 已有的 `STOPPED_MID_ROUND` 取词与 Fact state 词表，⛔ 不匹配 reason 文本（硬规则 2）；没有新建任何并行读数通道——扩的是 `collectDriverReadings` 本身。
- 测试：`plugin/test/meta-driver.test.mjs` 220/220、`plugin/test/workspace-driver-reconciliation.test.mjs` 5/5、`plugin/test/routine-driver-consistency.test.mjs` 7/7。
- 标题规范化：`## AC（draft）`/`## DoD（draft）` 改为 `## Acceptance Criteria`/`## Definition of Done` —— 原生 done 门此前对 draft 标题读 0/0（`task_check` ⇒ `acTotal:0`），改后同一门读到 1/1；⛔ 判据内容一字未改。

## Dark axes（ADR-007）
- L_D import-graph-check: files=689, edges=2095, valueSccs=0, typeSccs=0, reverseEdges=0, kernelViolations=0, gateLayerViolations=0（`plugin/scripts/import-graph-check.ts --json`，evaluated=true；本任务只把一条边的方向改成 reconciliation→carrier-readings，⛔ 无新增环）

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/scripts/driver-carrier-readings.ts`
- `plugin/scripts/workspace-driver-reconciliation.ts`
- `plugin/test/meta-driver.test.mjs`
- `tasks/gap-meta-lastroundoutcome.md`
