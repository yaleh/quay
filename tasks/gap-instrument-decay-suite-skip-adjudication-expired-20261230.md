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

- [x] AC1（现状复现，机器面）主检出跑 `node --experimental-strip-types plugin/scripts/instrument-decay-check.ts --carrier fan-in-step-trace.jsonl --json`，断言 `decayedCount === 1`、`decayed[0].group === "suite-skip"`、`decayed[0].kind === "rate-stopped"`、`decayed[0].detail` 匹配 `/adjudication expired at 2026-12-29T00:00:00\.000Z/`，且其余 9 条裁定的 `reviewAfter` 都晚于判定时刻。贴 `decayed[]` 全文、`freshest`、`totalRecords`。判据可假：若执行时 suite-skip 恰好未越过 24h 阈值，`decayedCount` 会是 0 —— 那时以「MANIFEST 的 `reviewAfter` 早于当前墙钟」这条直接读数作为证据，并在 Evidence 写明这次读到的是哪一态。
  - **Evidence（2026-12-30，主检出 `/data/home/yale/work/quay`，HEAD `ad2e93bf3`，分支 `author`）**：`{"ok":false,"evaluated":true,"decayedCount":1,"adjudicatedCount":9,"idleWindowExplainedCount":0,"healthyCount":0,"uncoveredCount":0}`；`fan-in-step-trace.jsonl` `totalRecords=51744`、`freshest=2026-12-29T19:42:29.513Z`、`groupCount=36`。`decayed[]` 全文（1 条）：
    ```
    suite-skip  kind=rate-stopped  count=186  lastWrite=2026-12-28T19:19:54.416Z
      detail="adjudication expired at 2026-12-29T00:00:00.000Z — re-review it (an adjudication is not a permanent exemption)"
    ```
    其余 9 条裁定的 `reviewAfter` 实读：`verification-round-record` / `suite-recovery` / `suite-recovery-blocked` / `suite-recovery-certified` / `suite-recovery-accepted` / `suite-recovery-new-regression` / `suite-recovery-baseline-exempt` / `suite-recovery-exhausted` = `2027-01-11T00:00:00.000Z`，`baseline-red-exempt` = `2027-01-02T00:00:00.000Z` ⇒ 全部晚于判定时刻（2026-12-30）。读到的是「已过期」态（`decayedCount=1`、detail 点名 2026-12-29），不是 AC1 备选的「24h 阈值未越过」态。

- [x] AC2（载体活性直接量）从 `.quay/fan-in-step-trace.jsonl` 统计（排除 `kind:"goal-merge"`）：suite-skip 的总条数、最近 30 天条数、末次写入时刻、写入间隔中位数 / p90 / 最大间隔 / >24h 的间隔数。断言末次写入晚于 2026-12-20 且最近 30 天 ≥20 条。贴末 5 条记录的 `ts` / `task` / `reason`。判据可假：写手真死时这些量会取到相反值。
  - **Evidence（2026-12-30，载体 `/data/home/yale/work/quay/.quay/fan-in-step-trace.jsonl`，判定时刻 2026-12-30T00:00:00.000Z）**：`n=186`、首条 `2026-09-17T05:15:23.598Z`、末条 `2026-12-28T19:19:54.416Z`（**晚于 2026-12-20**）、最近 30 天 **87** 条（**≥20**）、最近 7 天 22 条；`gapCount=185`、中位 **2.41h**、p90 **25.00h**、最大 **659.32h**、`>24h` 的间隔 **19** 个；最近 30 天 `reason` 分布 `doc-only-delta` 78 / `develop-advance-doc-only-reuse` 9；静默 28.67h < 本组历史最大写入间隔 659.32h。末 5 条记录：
    ```
    {"ts":"2026-12-27T17:16:32.354Z","task":"gap-goal926-in-scope-ac-set-carries-goal-mechanism-acs","reason":"doc-only-delta"}
    {"ts":"2026-12-28T16:28:36.581Z","task":"gap-develop-baseline-fix-20261228t1505z","reason":"doc-only-delta"}
    {"ts":"2026-12-28T18:21:26.011Z","task":"gap-routine-freshness-refresh-freshness-stale-goal-009-ac-238-7391435f-r20261228T163310Z","reason":"doc-only-delta"}
    {"ts":"2026-12-28T19:05:40.921Z","task":"gap-meta-goals-ac-1096","reason":"doc-only-delta"}
    {"ts":"2026-12-28T19:19:54.416Z","task":"gap-ac1087-calibration-red-owned-by-ac1096-undeclared-bound","reason":"doc-only-delta"}
    ```

- [x] AC3（条件仍成立）从 `MANIFEST[0].adjudicated[]` 取出 suite-skip 的 `conditionCmd`，在仓库根 `sh -c` 执行，断言 **exit 0**；同时打印窗口内「含 ff 的落地数」与「含 ff 却无 suite-start 且非末次 suite-skip 自身的落地数」（后者必须为 0）。贴命令与输出。⛔ 任一数取反 ⇒ 止损：本任务改按写手腐烂处理，不得续期。
  - **Evidence（2026-12-30，仓库根 `/data/home/yale/work/quay`）**：`conditionCmd` 逐字取自 MANIFEST（未改写、未重命名）：
    ```
    node -e 'const fs=require("fs");const R=[];for(const l of fs.readFileSync(".quay/fan-in-step-trace.jsonl","utf8").split("\n")){if(!l.trim())continue;let r;try{r=JSON.parse(l)}catch{continue}if(r.kind==="goal-merge")continue;R.push(r)}let last=null;for(const r of R)if(r.step==="suite-skip"&&r.ts&&(!last||r.ts>last.ts))last=r;if(!last)process.exit(1);const seen=new Map();for(const r of R){if(!r.ts||r.ts<=last.ts||!r.task)continue;const e=seen.get(r.task)||{ff:false,start:false};if(r.step==="ff")e.ff=true;if(r.step==="suite-start")e.start=true;seen.set(r.task,e)}let ff=0,bad=0;for(const [t,e] of seen){if(!e.ff)continue;ff++;if(t!==last.task&&!e.start)bad++}process.exit(ff>0&&bad===0?0:1)'
    ```
    `sh -c "<上面这条>"` ⇒ **exit 0**。同窗口读数量化（同一谓词、打印而非 exit）：末次 suite-skip = `{ts:"2026-12-28T19:19:54.416Z", task:"gap-ac1087-calibration-red-owned-by-ac1096-undeclared-bound"}`、窗口内任务数 25、**含 ff 的落地数 = 22**、**含 ff 却无 suite-start（排除末次 suite-skip 自身）= 0**（badTasks=[]）。

- [x] AC4（机制落点）只改 `MANIFEST[0].adjudicated[]` 中 suite-skip 一条：`reviewAfter` 更新为落地当天起 14–18 天（不早于落地日、不晚于落地日 + 30 天）；`reason` 按 AC2/AC3 的实读改写，且写成**落地时刻仍可重算**的形态——点名写手 `插件文件:行号`、给末次写入时刻、并以「静默 vs 本组自身历史最大写入间隔」陈述判读；若保留任何绝对条数，每个数必须带它自己的读取时刻；AC1 第 4 点列出的四条已假证据句必须删除或换掉。`kind`、`conditionCmd`、其余 9 条裁定、Shape B 判定逻辑、`skipKind` 一律不动；不加永久豁免开关、不新增机制。贴 `git diff`。
  - **Evidence（分支 `task/gap-instrument-decay-suite-skip-adjudication-expired-20261230`，commit `b61e9ce87`；落地日 2026-12-30）**：`reviewAfter` = `2027-01-13T00:00:00.000Z`（落地日 + 14 天，落在 14–18 天窗口内，有穷日期）。新 `reason` 点名写手 `worker-fan-in.ts:6006`、末次写入 `2026-12-28T19:19:54.416Z`、以「安静期 ≈28.7h < 本组自身历史最大写入间隔 659.32h」陈述判读，并显式声明不再冻结任何会随载体增长的条数（需要时按 `conditionCmd` 现读重算）；旧文的「全历史 138 条」「最近 30 天 39 条」「末次写入 2026-12-13T18:19:04.264Z」「137 个写入间隔中位 2.27h / p90 28.34h / 最大 659.32h / 17 个 >24h」「2026-12-14T00:47Z 窗口内 6 个含 ff」五处已假证据句全部删除。唯一保留的绝对条数是 AC3 的窗口读数，并带上了自己的读取时刻（「2026-12-30 实读」）。`git diff --stat` = `plugin/scripts/instrument-decay-check.ts | 34 ++++++-------`（1 file changed, 18 insertions(+), 16 deletions(-)）。`git diff`：
    ```
    @@ -845,21 +845,23 @@ export const MANIFEST: CarrierSpec[] = [
           {
             group: "suite-skip",
             kind: "conditional-on-input",
    -        // 2026-12-14 复核续期（gap-instrument-decay-suite-skip-adjudication-expired）：旧 reviewAfter
    -        // 2026-11-22 已过期，且旧 reason 的**证据句**已为假（见下）。本次只换日期与理由，kind 与
    +        // 2026-12-30 复核续期（gap-instrument-decay-suite-skip-adjudication-expired-20261230）：旧 reviewAfter
    +        // 2026-12-29 已过期，且旧 reason 的**证据句**已为假（见下）。本次只换日期与理由，kind 与
             // conditionCmd 原样保留——条件今天仍 exit 0，它才是「真腐烂」的推翻器。
             reason:
    -          "写手 worker-fan-in.ts:5276（2026-12-14 HEAD 实读）只在 needSuite === false（codeDelta === \"\" 的 " +
    -          "doc-only 落地，或 reuseSkip 的 develop-advance-doc-only-reuse）时写本组，而且它一直在写：全历史 138 条" +
    -          "（2026-09-17T05:15:23.598Z → 2026-12-13T18:19:04.264Z），最近 30 天 39 条；137 个写入间隔里中位 2.27h、" +
    -          "p90 28.34h、最大 659.32h，其中 17 个 >24h ⇒ 本组是【节奏型】（doc-only 落地突发），静默跨过 24h 是它的" +
    -          "正常节奏尾部，不是输入消失。⛔ 旧文写「末次写入 2026-10-23T08:42:04.648Z……此后 23 个含 ff 的落地" +
    -          "（2026-10-25 实读）……跳过分支的输入没有再发生」——两句都已为假：该时刻之后本组又写了 59 条，末条 " +
    -          "2026-12-13T18:19:04.264Z。Shape B 把本组重新推进候选，只说明「本次读取距上次 doc-only 落地 >24h」。" +
    -          "条件读的是【末次 suite-skip 之后的每一次落地】：窗口内必须至少有一次含 ff 的落地（⛔ 零落地 = loop 死，" +
    -          "不是解释），且任何一个含 ff 却没有 suite-start 的落地（不是末次 suite-skip 自己那次）⇒ 本裁定立即失效、" +
    -          "回到 decayed[]。2026-12-14T00:47Z 复核实读：conditionCmd 在仓库根直接重跑 exit 0（窗口内 6 个含 ff " +
    -          "的任务、0 个「含 ff 却无 suite-start」）。",
    +          "写手 worker-fan-in.ts:6006（2026-12-30 HEAD 实读）只在 needSuite === false（codeDelta === \"\" 的 " +
    +          "doc-only 落地，或 reuseSkip 的 develop-advance-doc-only-reuse）时写本组，而且它一直在写。判读形态一律" +
    +          "【落地时刻可重算】（2026-12-30 复核实读，与检测器同口径排除 kind:\"goal-merge\"）：末次写入 " +
    +          "2026-12-28T19:19:54.416Z（task=gap-ac1087-calibration-red-owned-by-ac1096-undeclared-bound，" +
    +          "reason=doc-only-delta）；截至该次复核，安静期 ≈28.7h < 本组自身历史最大写入间隔 659.32h ⇒ 静默落在它" +
    +          "自己的正常节奏内（24h 伴生阈值只是 Shape B 的候选触发条件，不是腐烂证据）。⛔ 本 reason 不再冻结任何" +
    +          "会随载体增长的条数：旧文的全历史条数、最近 30 天条数、写入间隔中位 / p90 / >24h 间隔数、最近复核" +
    +          "实读的窗口内含 ff 任务数，全部是当次读数，载体一长就成了假证据；需要的量按 conditionCmd 与 " +
    +          ".quay/fan-in-step-trace.jsonl 现读重算。条件读的是【末次 suite-skip 之后的每一次落地】：窗口内必须" +
    +          "至少有一次含 ff 的落地（⛔ 零落地 = loop 死，不是解释），且任何一个含 ff 却没有 suite-start 的落地" +
    +          "（不是末次 suite-skip 自己那次）⇒ 本裁定立即失效、回到 decayed[]。2026-12-30 实读：conditionCmd 在" +
    +          "仓库根执行 exit 0（该次读数窗口内 22 个含 ff 的任务、0 个「含 ff 却无 suite-start」——这两个数属本次" +
    +          "读取时刻，当前值以 conditionCmd 重算为准）。",
             // ⚠️ 只读、亚秒级、可证伪：按 task 关联（runId 在生产载体里恒为 wk-prod-anchor，不能当作 run 键），
             //    并要求窗口内至少一次落地（⛔ 不用「零落地」这种空转真值换绿）。
    @@ -878,9 +880,9 @@ export const MANIFEST: CarrierSpec[] = [
               `let ff=0,bad=0;` +
               `for(const [t,e] of seen){if(!e.ff)continue;ff++;if(t!==last.task&&!e.start)bad++}` +
               `process.exit(ff>0&&bad===0?0:1)'`,
    -        // 2026-12-14 续期：落地日 + 15 天（既有先例：2026-12-12 复核 → 2026-12-27）。⛔ 不是永久豁免：
    -        // 到期后 Shape B 会把它打回 decayed[]（见测试「墙钟走过 reviewAfter」负控制）。
    -        reviewAfter: "2026-12-29T00:00:00.000Z",
    +        // 2026-12-30 续期：落地日 + 14 天（既有先例：2026-12-14 复核 → 2026-12-29；2026-12-28 复核 → 2027-01-11）。
    +        // ⛔ 不是永久豁免：到期后 Shape B 会把它打回 decayed[]（见测试「墙钟走过 reviewAfter」负控制）。
    +        reviewAfter: "2027-01-13T00:00:00.000Z",
           },
    ```
    `kind:"conditional-on-input"`、`conditionCmd`、其余 9 条裁定、Shape B 判定逻辑、`skipKind:"goal-merge"` 均无 diff 行；未加豁免开关、未新增机制。

- [x] AC5（正/负控制）① 正：改动后按墙钟跑 AC1 命令，断言 suite-skip **不再**带过期 detail 出现在 `decayed[]`；若此刻它仍是 rate-stopped，必须出现在 `adjudicated[]` 且 `state:"explained-absent"`、`count`/`lastWrite` 与 AC1 相同（⛔ 不得从读数里消失）。② 负：`--now <新 reviewAfter + 1 天>` 重放同一份载体，断言 suite-skip 回到 `decayed[]` 且 detail 点名**新**的过期时刻。贴两次 `--json` 的相关字段。
  - **Evidence（2026-12-30；用**改动后**的检测器 `plugin/scripts/instrument-decay-check.ts`，`--root /data/home/yale/work/quay` 读同一份生产载体）**：
    ① 正（墙钟，无 `--now`）：`{"ok":true,"decayedCount":0,"adjudicatedCount":10}`，`decayed: []`；`suite-skip` 出现在 `adjudicated[]`：`{state:"explained-absent", count:186, lastWrite:"2026-12-28T19:19:54.416Z", reviewAfter:"2027-01-13T00:00:00.000Z", condition.exitCode:0}` ⇒ `count`/`lastWrite` 与 AC1 逐字相同（未从读数里消失），`totalRecords` 仍 51744、`freshest` 仍 `2026-12-29T19:42:29.513Z`。
    ② 负（`--now 2027-01-14T00:00:00.000Z`，即新 reviewAfter + 1 天）：`{"ok":false,"decayedCount":10}`，`decayed[]` 含 `{group:"suite-skip", kind:"rate-stopped", detail:"adjudication expired at 2027-01-13T00:00:00.000Z — re-review it (an adjudication is not a permanent exemption)"}` ⇒ detail 点名的是**新**的过期时刻 2027-01-13，续期不是白名单。

- [x] AC6（回归）`node --test --test-reporter=tap plugin/test/instrument-decay-check.test.mjs` 全绿（2026-12-30 基线：tests 109 / pass 109 / fail 0）。特别是墙钟负控制用例（`CLI 负控制 — 不给 --now …`）必须仍绿，且**不得**依赖任何一条生产日期恰好过期（它用的是 `manifestSpecWithGroupOverride("suite-skip", { reviewAfter: PAST })`）；该用例第 ③ 段的 `prodSkip.reviewAfter > 2026-11-22` 断言在续期后仍成立。贴 `# tests` / `# pass` / `# fail` 行与命中该用例的 TAP 行。
  - **Evidence（2026-12-30，worktree `/home/yale/work/quay-worktrees/gap-instrument-decay-suite-skip-adjudication-expired-20261230`）**：
    ```
    ok 76 - CLI 负控制 — 不给 --now：墙钟走过 reviewAfter ⇒ 裁定回到 decayed[]、exit 1（夹具钉死不等于关掉过期）
    1..109
    # tests 109
    # pass 109
    # fail 0
    ```
    第 ③ 段 `Date.parse(prodSkip.reviewAfter) > Date.parse("2026-11-22T00:00:00.000Z")` 在 `reviewAfter=2027-01-13` 下成立；两个臂仍自给自足（过期臂 = 覆写 `PAST`、未过期臂 = 哨兵 `2999-12-31`），无一条依赖生产日期恰好过期。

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
