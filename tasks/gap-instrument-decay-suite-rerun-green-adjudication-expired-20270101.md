---
id: gap-instrument-decay-suite-rerun-green-adjudication-expired-20270101
title: "instrument-decay: suite-rerun-green 的 rate-stopped 裁定于 2027-01-01 过期 —
  复核后带可重算证据续期（写手活、窗口内 8 次 rerun 全红 ⇒ 触发未转绿，不是写手腐烂）"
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

**Finding（2027-01-01 实读，主检出 `/data/home/yale/work/quay`，HEAD `592b70ad9`，分支 `author`）。**
常驻检测器 `plugin/scripts/instrument-decay-check.ts` 在墙钟 2027-01-01 的 Shape B 读数里，全载体只剩这一条腐烂：

```
$ node --experimental-strip-types plugin/scripts/instrument-decay-check.ts --carrier fan-in-step-trace.jsonl --json
ok:false  evaluated:true  decayedCount:1  adjudicatedCount:10  idleWindowExplainedCount:0
fan-in-step-trace.jsonl  totalRecords=54336  freshest=2026-12-31T20:38:00.202Z  groupCount=36
decayed[]（全文，1 条）:
  suite-rerun-green  kind=rate-stopped  count=142  lastWrite=2026-12-30T18:07:02.604Z
    detail="adjudication expired at 2027-01-01T00:00:00.000Z — re-review it (an adjudication is not a permanent exemption)"
```

其余 10 条裁定的 `reviewAfter` 实读为 `2027-01-11T00:00:00.000Z`（9 条）与 `2027-01-02T00:00:00.000Z`（`suite-never-started`），均晚于判定时刻。**过期 ≠ 腐烂，但也 ≠ 已复核**：本任务要拿今天的读数把这一组重判一次，成立就以新证据续期，不成立就改按写手/触发修复。

**结论先行（执行时须逐条复核，任一读数取反即推翻，见 AC2/AC3）：这是裁定到期，不是写手腐烂。**

1. **写手路径在场**：`plugin/scripts/worker-fan-in.ts:5934` —— `if (rerun.state === "rerun-green") { traceSuiteEvent("suite-rerun-green", { …`（2027-01-01 HEAD 实读；旧 reason 里写的 `:5811` 已随文件增长漂移，续期时必须换掉行号）。
2. **载体仍在这组上写字**：末次写入 `2026-12-30T18:07:02.604Z`（task `gap-meta-semantic-round-terminal-invariant`），距判定时刻 ≈31.7h；最近 30 天 41 条。
3. **静默落在它自己的节奏尾部，不构成停写证据**：141 个历史写入间隔中位 1.49h / p90 24.62h / 最大 737.62h，其中 15 个 >24h ⇒ 跨过 24h 伴生阈值是这组的常规形态（24h 只是 Shape B 的候选触发条件，不是腐烂判据）。
4. **触发输入在窗口内确实跑了，只是没转绿**：末次本组写入之后的窗口里 `step:"rerun"` 记录 **8 条，state 全部 `rerun-red`**（逐条见 AC3 Evidence），配套 `suite-end ok:false` 9 条 ⇒ 绿分支结构上不可达，符合裁定声明的成因。

**rare-by-design 还是节奏型？——明确回答：节奏型，且触发在窗口内发生过 8 次。**
按「写手路径是否消失 / 触发是否远超自身节奏未发生」两问判定：写手路径在场且被行使；触发窗口 31.7h 内发生 8 次，**远未**超出自身节奏。故本组的正确处置是**复核后按新证据续期**——既不改 Shape B 判定逻辑，也不加永久豁免、不改 `kind` / `conditionCmd`。

<!-- dedup-ref -->
**去重（按机制，不按症状词）。** OPEN 面扫描：`tasks/*.md` 中 `status ∈ {todo, ready, needs-human}` 且提及本载体 / `suite-rerun-green` / instrument-decay 的任务 = **0**（无 open 同案，故不存在 duplicate）。
prior-claim（全为 `done`，仅作追溯，不证明当前读数不暗——硬规则 5b）：
- `gap-instrument-decay-rate-stopped-four-groups-adjudications-expired` —— 2026-12-17 复核时把本组 `reviewAfter` 设为 `2027-01-01T00:00:00.000Z`（+15d），今天到期，正是本次立案对象。
- `gap-instrument-decay-fan-in-step-trace-adjudications-expired-20261227` —— 同载体 7 组的批量复核，本组当时尚未到期故未被重判；其文件里本组 `reviewAfter` 仍为 2027-01-01。
- `gap-instrument-decay-suite-skip-adjudication-expired-20261230` —— 同族兄弟（换 `suite-skip` 分组）的最近一次过期复核，本次沿用其「证据句一律写成落地时刻可重算」的形态要求。
- `gap-instrument-decay-suite-rerun-green-condition-misreads-not-evaluated` / `gap-instrument-decay-suite-rerun-green-file-pin-expired` —— 本组 `conditionCmd` 的两次修法（三态不得压成布尔、条件不得点名具体文件）；今天该条件 exit 0 且不含文件名，说明那两次修复仍成立，本次不动它们。
DONE 不等于腐烂已消失：本次在 HEAD `592b70ad9` 重跑生产检测器，本组仍带 `adjudication expired at 2027-01-01T00:00:00.000Z` 出现在 `decayed[]` ⇒ 按硬规则 5b 立新任务。
合并候选：`node --experimental-strip-types plugin/scripts/task-granularity-advice.ts --touches plugin/scripts/instrument-decay-check.ts --touches plugin/test/instrument-decay-check.test.mjs --json` 的 `peers[] = []` ⇒ 无 Touches 重叠的 open 任务，**separate**（本任务只改一条裁定的日期与证据句，不改判定逻辑）。

## AC

- [x] AC1（现状复现，机器面）主检出跑 `node --experimental-strip-types plugin/scripts/instrument-decay-check.ts --carrier fan-in-step-trace.jsonl --json`，断言：`decayedCount === 1`、`decayed[0].group === "suite-rerun-green"`、`decayed[0].kind === "rate-stopped"`、`decayed[0].count === 142`、`decayed[0].detail` 匹配 `/adjudication expired at 2027-01-01T00:00:00\.000Z/`；且 `adjudicated[]` 里其余 10 条的 `reviewAfter` 全部晚于判定时刻。贴 `decayed[]` 全文、`freshest`、`totalRecords`、`groupCount`。判据可假：若执行时本组恰好因别的成因变化（例如窗口内出现 rerun-green 而被写、或载体整段静默把它推进 `idleWindowExplained[]`），读数即不同 ⇒ 以实跑为准并在 Evidence 写明实际读到的是哪一态，⛔ 不得照抄立案读数充作执行时读数。

- [x] AC2（载体活性直接量：写手没死）从 `.quay/fan-in-step-trace.jsonl` 统计（与检测器同口径排除 `kind === "goal-merge"`）：`step === "suite-rerun-green"` 的总条数 n、首条 / 末条时刻、最近 30 天条数、全部写入间隔的中位 / p90 / 最大 / `>24h` 的间隔数，以及静默时长。断言：末次写入晚于 `2026-12-20`、最近 30 天 ≥ 20 条、**静默 < 本组自身历史最大写入间隔**。贴末 5 条记录（`ts` / `task` / `files`）。判据可假：写手真死或降频时这些量会取到相反值（末次写入停在旧时刻、最近 30 天归零、静默超自身历史最大间隔）。

- [x] AC3（触发缺席而非写手腐烂：直接量，且必须与「触发从未发生」区分开）两段都做，⛔ 不许用「本组多久没写」代替：
  ① 从 `MANIFEST[0].adjudicated[]` 取出 `suite-rerun-green` 的 `conditionCmd` **逐字**（不改写、不重命名）在仓库根 `sh -c` 执行，断言 **exit 0**，并贴出完整命令与 exit 码。
  ② 同一窗口（末次本组写入之后）按谓词打印：窗口内记录数、`step:"rerun"` 条数与**每条记录的 `state`**、`suite-end ok:false` 条数。断言：`rerun` 条数 ≥ 1，且**每条 state 都是 `rerun-red` 或 `rerun-not-evaluated`（⛔ 不得出现 `rerun-green`，⛔ 不得有缺失/未知 state）**。这一条是本任务成立的核心理由：**输入跑了 N 次都没转绿**与「输入一次都没跑」在读数上不同形，前者证明绿分支不可达，后者才需要怀疑写手。
  判据可假：任一 `state === "rerun-green"` 而本组未写 ⇒ 声明的成因已消失（写手真腐烂）⇒ **止损：本任务改按写手修复收口，不得续期**，并在 Evidence 点名是哪一条记录。

- [x] AC4（机制落点）只改 `MANIFEST[0].adjudicated[]` 中 `suite-rerun-green` 这一条：
  ① `reviewAfter` 更新为落地日起 **14–16 天**的有限日期（不早于落地日、不晚于落地日 + 30 天，⛔ 非永久豁免、⛔ 非哨兵远期）。
  ② `reason` 按 AC2/AC3 的实读改写，且写成**落地时刻仍可重算**的形态：点名写手 `worker-fan-in.ts:行号`（按当前 HEAD 实读的新行号，旧文 `:5811` 已漂移）、给末次写入时刻、以「静默 vs 本组自身历史最大写入间隔」陈述判读。⛔ 不冻结任何会随载体增长的条数；若保留绝对条数，每个数必须带它自己的读取时刻。以下四句**已为假**，必须删除或改写（对照 2027-01-01 实读）：
     (a)「截至 2026-12-17T18:20Z 的实读……全历史 126 条、最近 30 天 25 条、末次写入 2026-12-16T17:37:45.401Z，与载体 freshest（2026-12-17T18:16:19.503Z）差 24.64h」——今为 142 条、最近 30 天 41 条、末次写入 2026-12-30T18:07:02.604Z；
     (b)「60 天窗口内 57 个写入间隔：中位 3.16h / p90 30.68h / 最大 737.62h」——今按全历史 141 个间隔中位 1.49h / p90 24.62h / 最大 737.62h；
     (c)「末次写入 2026-12-16T17:38Z 之后载体共 22 条 suite-end，其中 ok:false 仅 1 条……」——今窗口内 43 条 suite-end、9 条 ok:false；
     (d)「2026-12-16T17:37:45Z 的 rerun-green 是本组最近一次写入本身，之后的窗口里没有新的 rerun-green 输入」——旧末次写入已成历史，此句不再描述任何窗口。
  ③ `kind`、`conditionCmd`、其余 10 条裁定、Shape B 判定逻辑、`skipKind:"goal-merge"` 一律不动；⛔ 不加永久豁免开关、⛔ 不新增机制。贴 `git diff` 与 `git diff --stat`，并逐项指明上述四项禁止项无 diff 行。

- [x] AC5（正/负控制）用**改动后**的检测器读同一份生产载体：
  ① 正（墙钟，不带 `--now`）：`suite-rerun-green` **不再**带过期 detail 出现在 `decayed[]`；若此刻它仍被判 rate-stopped，必须出现在 `adjudicated[]` 且 `state === "explained-absent"`、`condition.exitCode === 0`，且 `count` / `lastWrite` 与 AC1 逐字相同（⛔ 不得从读数里消失）。
  ② 负（`--now <新 reviewAfter + 1 天>`）：同一份载体下本组回到 `decayed[]`，detail 点名**新**的过期时刻（证明续期不是白名单，只是把重看日期推后）。贴两次 `--json` 的相关字段。

- [x] AC6（回归）在落地 worktree 跑 `node --test --test-reporter=tap plugin/test/instrument-decay-check.test.mjs`，断言全绿（立案基线 2027-01-01：tests 109 / pass 109 / fail 0）。特别是：墙钟负控制用例必须仍绿；`没有任何用例的绿依赖「生产里恰有一条 reviewAfter 已过期」` 必须仍绿（它断言全部生产 `reviewAfter` 在夹具时刻 `2026-10-23` 未过期——续期只会让这条更成立）；`生产 MANIFEST — 8 个 rate-stopped 分组全部被裁定……` 里对 `suite-rerun-green` 条件命令「不含任何具体文件名」的两条断言必须仍绿。贴 `# tests` / `# pass` / `# fail` 行与这三个用例的 TAP 行。

## DoD

- `develop` 的 `plugin/scripts/instrument-decay-check.ts` 中 `suite-rerun-green` 的 `reviewAfter` 晚于落地日且是有穷日期（不是永久豁免），`reason` 里每一条证据都能在落地时刻从 `.quay/fan-in-step-trace.jsonl` 与写手源码重新取到（写手文件与行号、末次写入时刻、静默与自身历史最大间隔的比较）。
- 落地后在主检出具真实读数：AC1 的命令不再把本组判为 `adjudication expired at 2027-01-01`；`--now <新 reviewAfter + 1 天>` 能把它打回 `decayed[]`（续期不是白名单）。
- 检测器测试文件全绿，且两个臂仍自给自足——在落地日之后的任意一天运行仍绿，不依赖任何一条生产日期恰好过期。
- 本任务 AC 全部带可复现的命令输出，任务体文件随分支落地。

## Touches

- plugin/scripts/instrument-decay-check.ts
- plugin/test/instrument-decay-check.test.mjs
- tasks/gap-instrument-decay-suite-rerun-green-adjudication-expired-20270101.md

## Evidence

**结论：立案的四条读法全部复现（无一条取反）⇒ 按新证据续期，不按写手修复收口。**
落地分支 `task/gap-instrument-decay-suite-rerun-green-adjudication-expired-20270101`，实现提交 `61e501740`，merge develop 提交 `5371c178b`；载体快照 sha256 `a0bc1de279c666a898628d9f8536f2723c14d3a07e805ee0fdc102c9a4e286ad`（与主检出逐字节相同）。

### AC1 — 现状复现（2027-01-01T01:53Z，主检出，无 `--now`）

```
$ cd /data/home/yale/work/quay && node --experimental-strip-types plugin/scripts/instrument-decay-check.ts --carrier fan-in-step-trace.jsonl --json
exit=1   ok:false  evaluated:true
decayedCount=1  adjudicatedCount=10  idleWindowExplainedCount=0  healthyCount=0  uncoveredCount=0
carriers[0]: totalRecords=54336  freshest=2026-12-31T20:38:00.202Z  groupCount=36

decayed[]（全文，1 条）:
{"group":"suite-rerun-green","kind":"rate-stopped","count":142,"lastWrite":"2026-12-30T18:07:02.604Z",
 "detail":"adjudication expired at 2027-01-01T00:00:00.000Z — re-review it (an adjudication is not a permanent exemption)"}

adjudicated[]（其余 10 条）reviewAfter:
  verification-round-record      2027-01-11T00:00:00.000Z
  suite-incomplete               2027-01-11T00:00:00.000Z
  suite-recovery                 2027-01-11T00:00:00.000Z
  suite-recovery-blocked         2027-01-11T00:00:00.000Z
  suite-recovery-certified       2027-01-11T00:00:00.000Z
  suite-recovery-accepted        2027-01-11T00:00:00.000Z
  suite-recovery-new-regression  2027-01-11T00:00:00.000Z
  suite-recovery-baseline-exempt 2027-01-11T00:00:00.000Z
  suite-recovery-exhausted       2027-01-11T00:00:00.000Z
  suite-never-started            2027-01-02T00:00:00.000Z
```

六项断言逐条：`decayedCount===1` ✓；`group==="suite-rerun-green"` ✓；`kind==="rate-stopped"` ✓；`count===142` ✓；`detail` 匹配 `/adjudication expired at 2027-01-01T00:00:00\.000Z/` ✓；其余 10 条 `reviewAfter` 全部晚于判定时刻 `2027-01-01T00:00:00.000Z` ✓。**实际读到的是 `decayed[]` 那一态**（不是 `idleWindowExplained[]`，该数组为空）。

### AC2 — 载体活性直接量（口径：排除 `kind==="goal-merge"`）

```
$ node ac2-liveness.mjs .quay/fan-in-step-trace.jsonl 2027-01-01T01:53:50.000Z
rawLines=55181  goalMergeExcluded=845  unparseable=0   records(non-goal-merge)=54336
step=suite-rerun-green n=142  first=2026-10-11T14:16:05.892Z  last=2026-12-30T18:07:02.604Z  last30d=41
gaps=141  median=1.49h  p90=24.62h  max=737.62h  over24h=15
silence=31.78h (114407396ms)  maxGap=2655448411ms  silence<maxGap=true
末 5 条（ts / task / files）:
  2026-12-26T10:27:12.791Z  gap-goal-supersede-mirror-and-gate-population                          ["packages/quay/test/ac289-criterion-address-derivation.test.mjs"]
  2026-12-27T19:39:03.759Z  gap-routine-semantic-dedup-scan-tail-truncation-pair                 ["plugin/test/driver-runtime-s10.test.mjs"]
  2026-12-29T11:53:50.050Z  gap-codebuddy-package-assemble-fails-verify-divergent-mcp           ["plugin/test/driver-reading-script-stale.test.mjs"]
  2026-12-30T12:31:04.477Z  gap-routine-semantic-dedup-scan-provider-client-get-write-wrappers  ["plugin/test/driver-runtime-control-plane.test.mjs"]
  2026-12-30T18:07:02.604Z  gap-meta-semantic-round-terminal-invariant                          ["plugin/test/refresh-worktree-quay.test.mjs"]
A1 末次写入晚于 2026-12-20: true    A2 最近 30 天 ≥ 20: true    A3 静默 < 自身历史最大间隔: true
```

三条断言全过 ⇒ 写手活着，静默是它自己的节奏尾部（31.78h ≪ 737.62h）。与立案读数逐字相同（n=142 / 41 / 1.49h / 24.62h / 737.62h / 15）。

### AC3① — `conditionCmd` 逐字执行，exit 0

从 `MANIFEST[0].adjudicated[]` 取出（不改写、不重命名），在仓库根 `sh -c` 执行：

```
node -e 'const fs=require("fs");const R=[];for(const l of fs.readFileSync(".quay/fan-in-step-trace.jsonl","utf8").split("\n")){if(!l.trim())continue;let r;try{r=JSON.parse(l)}catch{continue}if(r.kind==="goal-merge")continue;R.push(r)}let last=null;for(const r of R)if(r.step==="suite-rerun-green"&&r.ts&&(!last||r.ts>last))last=r.ts;if(!last)process.exit(1);const after=R.filter(r=>r.ts&&r.ts>last);const rerun=after.filter(r=>r.step==="rerun");if(rerun.length===0){for(const r of after)if(r.step==="suite-end"&&r.ok===false){if(!after.some(c=>c.step==="suite-incomplete"&&c.task===r.task&&c.ts&&c.ts>r.ts))process.exit(1)}}else{for(const r of rerun)if(r.state!=="rerun-red"&&r.state!=="rerun-not-evaluated")process.exit(1)}process.exit(0)'

exit=0     （cmd-bytes=740，运行前校验非空：`[ "$CMD" = "" ] && exit 9`）
```

### AC3② — 同一窗口的触发输入：跑了 8 次，全未转绿

```
窗口 = 末次 suite-rerun-green 写入之后：last=2026-12-30T18:07:02.604Z
windowRecords=1334
window step:"rerun" count=8
  rerun ts=2026-12-30T19:45:56.961Z task=gap-goal-criterion-carrier-provision-at-judging-root                state="rerun-red"
  rerun ts=2026-12-30T23:19:48.892Z task=gap-ac1116-bound-kill-arm-unparsable-and-cause-inverted           state="rerun-red"
  rerun ts=2026-12-31T01:45:29.468Z task=gap-meta-shellcannotparse                                          state="rerun-red"
  rerun ts=2026-12-31T07:58:34.266Z task=gap-meta-declaresrecordtimeoutms                                   state="rerun-red"
  rerun ts=2026-12-31T13:00:42.217Z task=gap-routine-semantic-dedup-scan-parsecli-nine-divergent            state="rerun-red"
  rerun ts=2026-12-31T13:34:31.373Z task=gap-domain-history-compact-protocol-unreachable-on-run-path        state="rerun-red"
  rerun ts=2026-12-31T16:39:41.809Z task=gap-domain-history-synthesis-catalog-must-cover-unit-citations   state="rerun-red"
  rerun ts=2026-12-31T17:25:14.354Z task=gap-domain-history-synthesis-catalog-must-cover-unit-citations   state="rerun-red"
window suite-end=43   suite-end ok:false=9
distinct rerun states=["rerun-red"]
B1 rerun 条数 ≥ 1: true    B2 无 rerun-green: true    B3 无缺失/未知 state: true
```

**核心理由成立**：8 条 rerun 全是 `rerun-red`、0 条 `rerun-green`、0 条缺失/未知 ⇒ 触发在窗口内确实跑了 8 次都没转绿，绿分支没有可达入口；这是「输入跑了 N 次都没转绿」，不是「输入一次都没跑」。**止损条件未触发**（没有一条 `state === "rerun-green"`）。

### AC4 — 机制落点（只改一条裁定）

```
$ git diff --stat
 plugin/scripts/instrument-decay-check.ts    | 44 ++++++++++++++++++-----------
 plugin/test/instrument-decay-check.test.mjs |  8 +++++-
 2 files changed, 34 insertions(+), 18 deletions(-)
```

`reviewAfter`：`"2027-01-01T00:00:00.000Z"` → `"2027-01-16T00:00:00.000Z"`（落地日 2027-01-01 +15 天，落在 14–16 天窗口内；有限日期，⛔ 非永久豁免、⛔ 非哨兵远期）。

`reason` 按 AC2/AC3 实读重写：点名 `worker-fan-in.ts:5934`（旧文 `:5811` 已漂移）、末次写入 `2026-12-30T18:07:02.604Z`、以「静默 31.78h < 本组自身历史最大写入间隔 737.62h」陈述判读、带「最近 30 天 41 条」节奏读数；**每个绝对条数都带自己的读取时刻 `2027-01-01T01:53Z` 并写明复核当日须重取**。旧文四句 (a)(b)(c)(d) 已按 AC4② 全部删除，并在 reason 里保留一句对照说明，便于下次复核确认改写成立。

**AC4③ 逐项禁止项——按解析后字段比对（不是按关键词扫文本，硬规则 2）**：

```
$ node ac4-structural-compare.mjs    # HEAD 快照 vs 工作树，解析 MANIFEST 后逐字段 diff
HEAD groups=22  WT groups=22  sameSet=true
  suite-rerun-green: changed fields = [reason, reviewAfter]      ← 22 条中唯一有变化的，且只有这两个字段
  MANIFEST[0].file:      SAME
  MANIFEST[0].groupBy:   SAME
  MANIFEST[0].expected:  SAME
  MANIFEST[0].shapeB:    SAME
  MANIFEST[0].skipKind:  SAME
  suite-rerun-green: kind=conditional-on-input  reviewAfter=2027-01-16T00:00:00.000Z  conditionCmdSameAsHead=true
```

⇒ `kind` 无 diff ✓、`conditionCmd` 与 HEAD 逐字相同（`conditionCmdSameAsHead=true`）✓、其余 21 条裁定无任何字段 diff（`sameSet=true` 且逐组 changed fields 为空）✓、Shape B 判定逻辑无 diff（文件内只有 3 个 hunk，全部落在本裁定条目内：`@@ -704,14 +704,23 @@` / `@@ -728,2 +737,3 @@` / `@@ -731 +741 @@`）✓、`skipKind:"goal-merge"` 无 diff ✓；⛔ 无永久豁免开关、⛔ 无新增机制 ✓。

**测试夹具的一处必要修改（`plugin/test/instrument-decay-check.test.mjs`，AC6 范围内）**：`AC7③` 的「已过新日期」臂原先把判定时刻**钉死在字面量 `2027-01-05T00:00:00.000Z`**。续期到该日之后，这条**未失效**的臂会把「续期」判红（= 把续期读成白名单，正是该用例自己要防的反面）。改为从这四条的 `reviewAfter` 现推 `max(...) + 86400000`，与具体日期解耦：本臂此后只问「跨过之后还回不回到 `decayed[]`」，任何续期都不再需要改测试。判定强度不变（仍是「全部四条都回到 decayed[]，且 detail 点名各自的新过期时刻」）。

### AC5 — 正/负控制（改动后的检测器，同一份生产载体）

运行方式（`--root` 显式指向生产主检出，因为检测器缺省 `--root` 会从**自身脚本目录**上溯仓库根，指向 worktree 时会读不到 `.quay/verification-round.jsonl` 而让另一组 `suite-incomplete` 假红）：

```
$ node --experimental-strip-types <worktree>/plugin/scripts/instrument-decay-check.ts \
      --root /data/home/yale/work/quay --carrier fan-in-step-trace.jsonl --json        # ① 墙钟，无 --now
exit=0   decayedCount=0

$ ... --now 2027-01-17T00:00:00.000Z --json                                            # ② 新 reviewAfter + 1 天
exit=1
```

```
AC5① decayed[] 含 suite-rerun-green : NO (good)          ← 不再带过期 detail 出现在 decayed[]
AC5① adjudicated[] state            : "explained-absent"
AC5① condition.exitCode             : 0
AC5① count                          : 142                 ← 与 AC1 逐字相同
AC5① lastWrite                      : "2026-12-30T18:07:02.604Z"   ← 与 AC1 逐字相同
AC5② 回到 decayed[]                 : YES
AC5② detail 点名新过期时刻          : "adjudication expired at 2027-01-16T00:00:00.000Z — re-review it (an adjudication is not a permanent exemption)"
```

⇒ ① 本组仍在读数里（`adjudicated[]`，`explained-absent`，`count`/`lastWrite` 不消失）；② 把判定时刻推过新日期，它**回到 `decayed[]`** 且 detail 点名的是**新**的 `2027-01-16` ⇒ 续期不是白名单，只是把重看日期推后 15 天。

### AC6 — 回归

```
$ node --test --test-reporter=tap plugin/test/instrument-decay-check.test.mjs
# tests 109
# pass 109
# fail 0
# skipped 0
# todo 0
（exit=0）
```

三条指名用例的 TAP 行：

```
ok 30 - 生产 MANIFEST — 8 个 rate-stopped 分组全部被裁定（3 rare-by-design + 5 explained-absent），0 腐烂
         └ 内含对 suite-rerun-green 条件命令的两条「不含具体文件名」断言：
           assert.doesNotMatch(…condition.cmd, /\.test\.mjs/)
           assert.doesNotMatch(…condition.cmd, /task-granularity-advice\.test\.mjs/)          ✅ 仍绿
ok 76 - CLI 负控制 — 不给 --now：墙钟走过 reviewAfter ⇒ 裁定回到 decayed[]、exit 1（夹具钉死不等于关掉过期）   ✅ 仍绿
ok 94 - 没有任何用例的绿依赖「生产里恰有一条 reviewAfter 已过期」                                              ✅ 仍绿
```

`ok 94` 的自给自足性在本次续期后**更成立**（它断言全部生产 `reviewAfter` 在夹具时刻 `2026-10-23T00:00:00.000Z` 未过期；把一条日期往后推不会让任何一条变成过期）。

### 落地前的机械闸（驱动侧，供 fan-in 复核）

```
git merge --no-edit develop                  ⇒ Merge made by the 'ort' strategy（无冲突，提交 5371c178b）
registry-bare-filename-scan --check          ⇒ exit 0  PASS: … none in dead set (after=15)
ensurePrebuiltDist（= fan-in 自己的入口）      ⇒ {"ok":true,"source":"fresh-build"}（worktree 无预构建 dist）
scripts/test.sh --for-task <id> --allow-thin ⇒ SCOPED-GATE-EXIT=0（其 instrument-decay 段：tests 109 / pass 109 / fail 0）
anti-drift-touches-check --merge-target develop ⇒ ANTI-DRIFT OK — 2 actual file(s), all within declared Touches
scoped-gate cache                            ⇒ ok:true @ developSha 99d9bcba89be1344cfaa61effd69dff494d818c5
```

⚠️ 记录一处过程实情（硬规则 4c 的撰写侧纪律）：`--for-task` 首次运行返回 **exit 3 = `PREBUILT_DIST_MISSING`**（新建 worktree 里 `packages/*/dist` 不存在），而我一开始把后台任务整体的 `exit code 0`（那是**末尾 `echo` 的**退出码）误读成闸绿，并据此写过一次 cache。发现后补跑 `ensurePrebuiltDist` 并**重跑**该闸，真绿（`SCOPED-GATE-EXIT=0`）之后**重写** cache（同一 key，`ts` 更新为 02:04:52Z）。⇒ 教训：**后台命令的退出码不是其中某一条命令的退出码**，闸的判据必须单独打印。

## Dark Axis

- 该轴仍暗，理由：本轮只改一条裁定的日期与理由文本（外加按需的测试夹具），不新增依赖边或模块（`L_D` / `L_G` 无新读数），不新增行为方差臂（`L_S` 无新读数）；读数照记，不因「不是我的那一维」略去。
