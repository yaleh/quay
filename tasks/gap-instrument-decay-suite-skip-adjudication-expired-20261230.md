---
id: gap-instrument-decay-suite-skip-adjudication-expired-20261230
title: "instrument-decay: suite-skip 的 rate-stopped 裁定于 2026-12-29 再次过期 —
  复核续期并把证据句换成可重算形态"
status: ready
labels:
  - gap
  - defect
  - meta
parent: null
children: []
extra:
  schema: execution
---
## Proposal

**Finding（2026-12-30 实读，主检出 `/data/home/yale/work/quay`，HEAD `2431284cb`，分支 `author`）。**
`node --experimental-strip-types plugin/scripts/instrument-decay-check.ts --carrier fan-in-step-trace.jsonl --json`：

```
ok:false  evaluated:true  decayedCount:1  adjudicatedCount:9  idleWindowExplainedCount:0  healthyCount:0  uncoveredCount:0
fan-in-step-trace.jsonl  totalRecords=51744  freshest=2026-12-29T19:42:29.513Z  groupCount=36
decayed:
  suite-skip  kind=rate-stopped  count=186  lastWrite=2026-12-28T19:19:54.416Z
    detail="adjudication expired at 2026-12-29T00:00:00.000Z — re-review it (an adjudication is not a permanent exemption)"
adjudicated（其余 9 条）reviewAfter ∈ {2027-01-01, 2027-01-02, 2027-01-04, 2027-01-08, 2027-01-11}，均晚于判定时刻
```

**为什么现在轮到 suite-skip**：MANIFEST 里 suite-skip 的裁定（`kind:"conditional-on-input"`）带 `reviewAfter=2026-12-29T00:00:00.000Z`，那是 2026-12-14 复核续期设的日期；今天墙钟已越过它 ⇒ Shape B 把本组打回 `decayed[]`。把它推进候选集的量本身也只是贴着阈值：`freshest − lastWrite = 24.38h`，只比 24h 伴生阈值多 0.38h，而本组自身写入间隔的 p90 就是 25.00h ⇒ 这段静默落在它自己的正常节奏尾部，不是停写。

**当前载体与写手实读（2026-12-30，全部可重算；与检测器同口径排除 `kind:"goal-merge"`）**：

1. **写手路径在场**：`plugin/scripts/worker-fan-in.ts:6006` 在 `needSuite === false` 分支（doc-only delta / develop-advance-doc-only-reuse）仍执行 `traceSuiteEvent("suite-skip", { exit: 0, wall_ms: 0, ok: true, reason: reuseSkip ? "develop-advance-doc-only-reuse" : "doc-only-delta" })`。
2. **本组活着且频率不低**：n=186（首条 2026-09-17T05:15:23.598Z，末条 2026-12-28T19:19:54.416Z），最近 30 天 87 条、最近 7 天 22 条；最近 30 天的 `reason` 分布 doc-only-delta 78 / develop-advance-doc-only-reuse 9；185 个写入间隔中位 2.41h、p90 25.00h、最大 659.32h，其中 19 个 >24h。
3. **裁定的条件仍成立**：把 MANIFEST 里 suite-skip 的 `conditionCmd` 原样取出在仓库根执行 ⇒ **exit 0**（末次 suite-skip 之后 25 次落地，其中 22 次含 `ff`，**0 次**「含 ff 却无 suite-start」（排除末次 suite-skip 自己那次））。
4. **现有 `reason` 的证据句已为假**：它冻结的是 2026-12-14 的读数——「全历史 138 条」（今 186）、「最近 30 天 39 条」（今 87）、「末次写入 2026-12-13T18:19:04.264Z」（今 2026-12-28T19:19:54.416Z）、「137 个写入间隔里中位 2.27h、p90 28.34h、最大 659.32h，其中 17 个 >24h」（今 185 个间隔 / 2.41h / 25.00h / 659.32h / 19）、「2026-12-14T00:47Z 复核实读：窗口内 6 个含 ff 的任务」（今 22）。这与 `gap-instrument-decay-catch-up-develop-condition-expired` 修过的缺陷同族，也是本文件里 suite-recovery 各段已经改写成「末次写入时刻 + 静默 vs 自身历史最大写入间隔」的**可重算形态**的理由：冻结的条数会随载体增长变成假证据，而假证据句在复核者眼里与过期裁定同形。

⇒ 本次判决是「**裁定过期 + reason 证据句过期**」，不是 writer-stopped。修法是复核后续期，并把证据句换成落地时刻仍可重算的形态；⛔ 不是把本组从读数里抹掉（硬规则 3b），也不是永久豁免（`reviewAfter` 必须仍是有穷日期，过期即回到 `decayed[]`）。

<!-- dedup-ref --> prior-claim: `gap-instrument-decay-suite-skip-adjudication-expired`（done，2026-12-14 落地；正是它把日期设成今天这条 2026-12-29）。prior-claim: `gap-instrument-decay-fan-in-step-trace-adjudications-expired-20261227`（done；续期了 7 组，并明确**未含** suite-skip，因为当时它还没触发 Shape B）。相关但不同机制（均 done）：`gap-instrument-decay-explained-absence-declarations`（本组裁定的最初落地）、`gap-fan-in-step-trace-rate-stopped-adjudication`（最初那批裁定）、`gap-instrument-decay-catch-up-develop-condition-expired`（同一「冻结计数变假」修法的先例）。按硬规则 5b 在当前 HEAD 复核：MANIFEST 仍是 `reviewAfter=2026-12-29`、检测器仍把 suite-skip 列在 `decayed[]` ⇒ done ≠ absent，本次不是重复。合并判断 = **separate**：`task-granularity-advice.ts --touches plugin/scripts/instrument-decay-check.ts --touches plugin/test/instrument-decay-check.test.mjs --json` 的 `peers=[]`（无 open 任务 Touches 重叠），且本次独立验收。

## AC

- [ ] AC1（现状复现，机器面）主检出跑 `node --experimental-strip-types plugin/scripts/instrument-decay-check.ts --carrier fan-in-step-trace.jsonl --json`，断言 `decayedCount === 1`、`decayed[0].group === "suite-skip"`、`decayed[0].kind === "rate-stopped"`、`decayed[0].detail` 匹配 `/adjudication expired at 2026-12-29T00:00:00\.000Z/`，且其余 9 条裁定的 `reviewAfter` 都晚于判定时刻。贴 `decayed[]` 全文、`freshest`、`totalRecords`。判据可假：若执行时 suite-skip 恰好未越过 24h 阈值，`decayedCount` 会是 0 —— 那时以「MANIFEST 的 `reviewAfter` 早于当前墙钟」这条直接读数作为证据，并在 Evidence 写明这次读到的是哪一态。

- [ ] AC2（载体活性直接量）从 `.quay/fan-in-step-trace.jsonl` 统计（排除 `kind:"goal-merge"`）：suite-skip 的总条数、最近 30 天条数、末次写入时刻、写入间隔中位数 / p90 / 最大间隔 / >24h 的间隔数。断言末次写入晚于 2026-12-20 且最近 30 天 ≥20 条。贴末 5 条记录的 `ts` / `task` / `reason`。判据可假：写手真死时这些量会取到相反值。

- [ ] AC3（条件仍成立）从 `MANIFEST[0].adjudicated[]` 取出 suite-skip 的 `conditionCmd`，在仓库根 `sh -c` 执行，断言 **exit 0**；同时打印窗口内「含 ff 的落地数」与「含 ff 却无 suite-start 且非末次 suite-skip 自身的落地数」（后者必须为 0）。贴命令与输出。⛔ 任一数取反 ⇒ 止损：本任务改按写手腐烂处理，不得续期。

- [ ] AC4（机制落点）只改 `MANIFEST[0].adjudicated[]` 中 suite-skip 一条：`reviewAfter` 更新为落地当天起 14–18 天（不早于落地日、不晚于落地日 + 30 天）；`reason` 按 AC2/AC3 的实读改写，且写成**落地时刻仍可重算**的形态——点名写手 `插件文件:行号`、给末次写入时刻、并以「静默 vs 本组自身历史最大写入间隔」陈述判读；若保留任何绝对条数，每个数必须带它自己的读取时刻；AC1 第 4 点列出的四条已假证据句必须删除或换掉。`kind`、`conditionCmd`、其余 9 条裁定、Shape B 判定逻辑、`skipKind` 一律不动；不加永久豁免开关、不新增机制。贴 `git diff`。

- [ ] AC5（正/负控制）① 正：改动后按墙钟跑 AC1 命令，断言 suite-skip **不再**带过期 detail 出现在 `decayed[]`；若此刻它仍是 rate-stopped，必须出现在 `adjudicated[]` 且 `state:"explained-absent"`、`count`/`lastWrite` 与 AC1 相同（⛔ 不得从读数里消失）。② 负：`--now <新 reviewAfter + 1 天>` 重放同一份载体，断言 suite-skip 回到 `decayed[]` 且 detail 点名**新**的过期时刻。贴两次 `--json` 的相关字段。

- [ ] AC6（回归）`node --test --test-reporter=tap plugin/test/instrument-decay-check.test.mjs` 全绿（2026-12-30 基线：tests 109 / pass 109 / fail 0）。特别是墙钟负控制用例（`CLI 负控制 — 不给 --now …`）必须仍绿，且**不得**依赖任何一条生产日期恰好过期（它用的是 `manifestSpecWithGroupOverride("suite-skip", { reviewAfter: PAST })`）；该用例第 ③ 段的 `prodSkip.reviewAfter > 2026-11-22` 断言在续期后仍成立。贴 `# tests` / `# pass` / `# fail` 行与命中该用例的 TAP 行。

## DoD

- `develop` 的 `plugin/scripts/instrument-decay-check.ts` 中 suite-skip 的 `reviewAfter` 晚于落地日（有穷日期，不是永久豁免），且 `reason` 里每一条证据都能在落地时刻从 `.quay/fan-in-step-trace.jsonl` 重新取到（写手文件行号、末次写入时刻、静默与自身历史最大间隔的比较）。
- 落地后在主检出具真实读数：AC1 的命令不再把 suite-skip 判为「adjudication expired」；`--now <新 reviewAfter + 1 天>` 能把它打回 `decayed[]`（续期不是白名单）。
- 检测器测试文件全绿，且墙钟控制保持自给自足——在落地日之后的任意一天运行仍绿，不靠某条生产日期恰好过期。
- 本任务 AC 全部有可复现的命令输出，任务体文件随分支落地。

## Touches

- plugin/scripts/instrument-decay-check.ts
- plugin/test/instrument-decay-check.test.mjs
- tasks/gap-instrument-decay-suite-skip-adjudication-expired-20261230.md

## Dark Axis

- 该轴仍暗，理由：本轮只改一条裁定的日期与理由文本（外加按需的测试夹具），不新增依赖边或模块（L_D / L_G 无新读数），也不新增行为方差臂（L_S 无新读数）；读数照记，不因「不是我的那一维」略去。
