---
id: gap-goal918-exclusive-arm-window
title: GOAL-918 主指标两臂排他：候选窗起点钳到冻结基线终点（max(锚点,基线终点)）并重跑生产载体，使 AC-970 通过
status: ready
labels:
  - gap
  - optimization
  - throughput
parent: null
children: []
extra:
  schema: execution
  acceptance: "node --test plugin/test/throughput-ab.test.mjs && node -e \"const
    d=JSON.parse(require('fs').readFileSync('.quay/throughput-ab.json','utf8'))\
    ;if(Date.parse(d.candidate.windowStart)<Date.parse(d.baseline.windowEnd))th\
    row new Error('arms overlap: '+d.candidate.windowStart+' <
    '+d.baseline.windowEnd);if(!Number.isInteger(d.candidate.landedTasks)||d.ca\
    ndidate.landedTasks<10)throw new Error('candidate sample below floor:
    '+d.candidate.landedTasks);console.log('disjoint OK
    landed='+d.candidate.landedTasks)\""
goal_ac: AC-970
---
## Proposal

AC-970 的判据读主检出 `.quay/throughput-ab.json`，要求 `candidate.windowStart` 不早于 `baseline.windowEnd`（两臂不重叠）且 `candidate.landedTasks` 为整数 ≥10。2026-12-11T19:35Z 该判据 exit 1：`arms overlap: candidate starts 2026-12-07T02:06:01.000Z before baseline ends 2026-12-10T23:00:00.000Z`（2026-12-12 复跑 `quay goal gate AC-970 --dry-run` 仍为 `verdict: fail`，同一 reason）。

根因是 producer 的取窗规则，不是数据缺失。`plugin/scripts/throughput-ab.ts` 的 `buildCarrier` 把候选臂起点直接取成**变更锚点**（`const anchorMs = Date.parse(changeAnchor.iso); readArmWindow(fullHistory.landed, anchorMs, nowMs)`，约 :819），而机械派生的锚点是 `gap-meta-routinewatchdogms` 的 done-flip `e61f18fe` = 2026-12-07T02:06:01Z —— 它早于冻结基线窗起点 2026-12-07T23:00Z，更早于其终点 2026-12-10T23:00Z，因此候选窗把基线窗整段包含。carrier 自己如实披露了这一点（`method.windowOverlap` 与 `bootstrap.assumption` 都写「NOT disjoint … comparison against a fixed historical baseline」），所以缺口在**臂的取窗设计**，不在 producer 的诚实性；修的时候必须把这条披露也改成机械派生的读数，否则只是把一句写死的话换成另一句写死的话（硬规则 4）。

修法（窗口仍由与结果无关的规则在读数前固定，⛔ 不为凑样本延长或前移）：候选臂起点 = `max(变更锚点, 冻结基线终点)`，即半开区间 `[2026-12-10T23:00:00Z, 读数时刻)`，与基线臂 `[2026-12-07T23:00:00Z, 2026-12-10T23:00:00Z)` 严格排他。该区间今天已具备样本：2026-12-12 实测 `git log develop --since=2026-12-10T23:00:00Z --pretty='%s' | grep -E '^tasks: 翻 '` 按 task id 去重 = **51**，远高于下限 10 ⇒ 本任务不需要停泊等样本，可在一次执行内收口。

必须同时保留诚实披露：变更锚点**早于**基线窗起点，所以钳位后的候选臂虽然与基线排他，却**不是「变更之后才开始」**的证据。carrier 必须把原始锚点、钳位规则、生效起点、`changeAnchorPrecedesBaseline` 逐字写出，让限制可见而不是被钳位动作掩盖。

<!-- dedup-ref -->机制去重：`grep -rl '^goal_ac: AC-970' tasks/` = 0（本任务是首个声明者）；`grep -rniE 'exclusive[- ]arm|windowOverlap|两臂.*重叠' tasks/*.md` 只命中 `gap-ac221-replay-reflog-retention-expiry`（reflog/DAG 双源交叉校验，机制无关）。`task-granularity-advice.ts` 对下列 Touches 返回 `peers: []`、`mentions: []`。相邻但不同机制：`gap-goal918-throughput-ab-production-carrier`（done）是本 producer 的立项任务，它按变更锚点取窗并如实记录重叠；本任务只改取窗规则并重跑，不重推基线口径、不改冻结 artifact。

## Plan

1. `plugin/scripts/throughput-ab.ts` 的 `buildCarrier`：取 `baselineEndMs` = carrier 自己写进 `baseline.windowEnd` 的那个值（若 artifact 声明的窗口终点更晚，取较晚者，使判据读到的两个字段自洽），令 `effectiveStartMs = Math.max(anchorMs, baselineEndMs)`，用它调 `readArmWindow(fullHistory.landed, effectiveStartMs, nowMs)`；`effectiveStartMs >= nowMs` 时沿用既有 `candidate-window-empty` 具名拒绝，⛔ 不得回退到锚点。
2. `method.candidateArm` 增写 `startRule: "max(changeAnchor, baselineWindowEnd)"`、原始 `anchor`、`effectiveStart`、`clampedByBaseline`（布尔）、`changeAnchorPrecedesBaseline`（布尔），保留既有 `anchorRule` / `anchorTaskId` / `anchorSha` / `sampleFloor` / `floorSemantics`。
3. 把 `method.windowOverlap`（当前是一句硬编码的「CONTAINS … NOT disjoint」）替换为由两条窗口边界机械计算的 `armsDisjoint: boolean` + `baselineEnd` / `candidateStart` 读数；`method.bootstrap.assumption` 同理由边界派生，⛔ 不再写死任何重叠结论（硬规则 4：结构上恒真的散文不是读数）。
4. `plugin/test/throughput-ab.test.mjs` 新增两臂，并复核既有 (a)–(e) 不回归：
   (f) 锚点早于基线终点的 fixture ⇒ `candidate.windowStart === baseline.windowEnd`，且落在 `[anchor, baselineEnd)` 内的 done-flip **不计入** `candidate.landedTasks`、落在其后的计入（这是钳位的真可证假控制：去掉钳位它必红）；
   (g) `--now` 早于基线终点 ⇒ `evaluated:false` + `candidate-window-empty`，`landedTasks` 为实数、速率为 `null`，不是 0 形的「成功」（硬规则 3b）。
5. 主检出跑 producer：`node --experimental-strip-types plugin/scripts/throughput-ab.ts --root /data/home/yale/work/quay --out /data/home/yale/work/quay/.quay/throughput-ab.json`（⛔ 默认 cwd 会写进 worktree 副本，goal-driver 读不到）。
6. 逐字复跑 AC-970 判据并记录：`quay goal gate AC-970 --dry-run --json` 的 `event.verdict` 必须是 `pass`（执行前已确认当前为 `fail` 且 reason 就是 arms overlap，故这是可证假的收口门）。

## AC

- [ ] `node --test plugin/test/throughput-ab.test.mjs` exit 0；(f) 断言 `candidate.windowStart === baseline.windowEnd` 且「基线窗内落地不计入候选臂」，(g) 断言 `evaluated:false` + 具名 `candidate-window-empty`，既有 (a)–(e) 与谓词正控仍全部通过。
- [ ] 主检出 carrier 排他且样本达标：`node -e "const d=JSON.parse(require('fs').readFileSync('.quay/throughput-ab.json','utf8'));if(Date.parse(d.candidate.windowStart)<Date.parse(d.baseline.windowEnd))throw new Error('overlap');if(!Number.isInteger(d.candidate.landedTasks)||d.candidate.landedTasks<10)throw new Error('sample '+d.candidate.landedTasks);console.log(d.baseline.windowEnd,d.candidate.windowStart,d.candidate.landedTasks)"` exit 0 并打印两个边界与实数。
- [ ] carrier 的重叠结论已改为派生读数：`grep -c '"armsDisjoint": true' .quay/throughput-ab.json` ≥1，且 `grep -c 'NOT disjoint' .quay/throughput-ab.json` = 0；`method.candidateArm` 同时含 `startRule` / `effectiveStart` / `clampedByBaseline` / `changeAnchorPrecedesBaseline` 四个键（逐项 grep 可查，不是散文）。
- [ ] 负控制可复现：`node --experimental-strip-types plugin/scripts/throughput-ab.ts --root . --out /tmp/ac970-neg.json --now 2026-12-10T00:00:00Z --no-write --json` 输出 `evaluated:false` + `reason:"candidate-window-empty"`，且 `candidate.landedTasks` 为实数、`acceptedLandedTasksPerHour:null`，无任何 0 形成功面。
- [ ] 收口门：`node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-970 --dry-run --json` 的 `event.verdict` = `pass`（对应当前 `fail` + arms overlap）。

## DoD

落地不是「测试变绿」：producer 必须在**主检出** `/data/home/yale/work/quay` 实跑并写出 `.quay/throughput-ab.json`，AC-970 的 `goal gate --dry-run` 读到的 verdict 由 `fail` 变 `pass`；只提交脚本与单测不算落地。`.quay/` 是 gitignore 的运行时载体，执行者须把两臂边界、`landedTasks`、`ciLow`、`generatedAt` 逐字抄进本任务 Evidence，并在记录那一刻当场重跑（读数随时间漂移，旧读数不能当现读数）。

若执行时排他窗内已落地不足 10，carrier 必须写 `evaluated:false` + 实数，执行者不得放宽下限、不得把窗口前移或延长去凑样本；本轮以 not-landed 结束，等落地累积后重跑（unpark = Plan 步骤 5 命令 + `goal gate AC-970 --dry-run`，均在主检出执行）。

## Touches

- plugin/scripts/throughput-ab.ts
- plugin/test/throughput-ab.test.mjs
- tasks/gap-goal918-exclusive-arm-window.md
