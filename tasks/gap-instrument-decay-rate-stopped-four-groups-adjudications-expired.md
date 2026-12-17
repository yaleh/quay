---
id: gap-instrument-decay-rate-stopped-four-groups-adjudications-expired
title: "instrument-decay: fan-in-step-trace.jsonl 的 4 个 rate-stopped 分组（rerun /
  suite-rerun-green / baseline-red / develop-red-set）裁定于 2026-11-22 过期 — 复核后
  dates 已不能解决全部四组：baseline-red / develop-red-set 的 A/B 可达性条件把 rerun-green
  第三出口读成腐烂"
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

**Finding（2026-12-17T18:13Z 实读，主检出 `/data/home/yale/work/quay`，HEAD `0f958c7e7`，分支 `author`）。**
`node --experimental-strip-types plugin/scripts/instrument-decay-check.ts --root /data/home/yale/work/quay --carrier fan-in-step-trace.jsonl --json --no-block`：

```
ok:false evaluated:true decayedCount:4 adjudicatedCount:10 idleWindowExplainedCount:0 healthyCount:0
fan-in-step-trace.jsonl totalRecords=39198 freshest=2026-12-17T18:08:12.805Z groupCount=36
decayed:
  rerun              kind=rate-stopped count=545 lastWrite=2026-12-16T17:37:45.401Z
  suite-rerun-green  kind=rate-stopped count=126 lastWrite=2026-12-16T17:37:45.401Z
  baseline-red       kind=rate-stopped count=363 lastWrite=2026-12-16T16:38:13.189Z
  develop-red-set    kind=rate-stopped count=146 lastWrite=2026-12-16T16:38:13.192Z
  每条 detail 均为 "adjudication expired at 2026-11-22T00:00:00.000Z — re-review it
  (an adjudication is not a permanent exemption)"
```

判定时刻（`date -u` = `2026-12-17T18:13:13Z`）晚于四条 `reviewAfter`（`2026-11-22T00:00:00.000Z`）25.5 天。`evaluateAdjudication`（`instrument-decay-check.ts:1533`）在**读取条件之前**就返回 deny ⇒ 只要日期过期，检测器不再问原因是否成立。只续期日期看似显然修法；本任务存在的理由是**实测它不够**（见「只续期日期不够」一节）。

**直接量一：写手在场，且这四组不是罕见路径，而是主路径高节奏写手。**
写手调用点在 HEAD 全部存在：`plugin/scripts/worker-fan-in.ts:4566`（`traceSuiteEvent("rerun", …)`）、`:5811`（`suite-rerun-green`）、`:4606`（`baseline-red`）、`:4850`（`develop-red-set`）。载体读数（`.quay/fan-in-step-trace.jsonl`，排除 `kind:"goal-merge"`）：

| 分组 | 总条数 | 最近 30 天 | 末次写入 (Z) | 距 freshest | 间隔中位 (60d) | p90 | 最大 |
|---|---|---|---|---|---|---|---|
| rerun | 545 | 151 | 2026-12-16T17:37:45.401 | 24.6h | 0.41h | 5.61h | 606.9h |
| suite-rerun-green | 126 | 25 | 2026-12-16T17:37:45.401 | 24.6h | 3.16h | 30.68h | 737.6h |
| baseline-red | 363 | 126 | 2026-12-16T16:38:13.189 | 25.6h | 0.39h | 6.24h | 606.8h |
| develop-red-set | 146 | 91 | 2026-12-16T16:38:13.192 | 25.6h | 0.43h | 10.11h | 756.8h |

⇒ 四条裁定的 reason 里「结构上不可达 / 触发未发生」这个说法**已为假**：四组在最近 30 天里分别写了 151 / 25 / 126 / 91 次。现在被判 rate-stopped，只是「末次写入与 freshest 之差 24.6–25.6h，刚过 24h 伴生阈值」，而窗口内确实没有它们的输入：`2026-12-16T17:38Z` 之后共 22 条 `suite-end`，其中 `ok:false` 只有 1 条（`2026-12-16T19:32:44.686Z` task `gap-meta-report-refresh-routine`），且该轮有同 task 的 `suite-incomplete` + `suite-never-started`（确定性成因短路）⇒ rerun / A/B 两类输入都没有发生。

**直接量二：四条 `conditionCmd` 的实读不是同一个答案。**

| 分组 | conditionCmd exit | 含义 |
|---|---|---|
| rerun | 0 | 窗口内每条红都等到同 task 的 `suite-incomplete`（声明的原因成立） |
| suite-rerun-green | 0 | 同上（窗口内 rerun=0 支路） |
| baseline-red | **1** | 「声明的成因已消失，缺席无法解释」 |
| develop-red-set | **1** | 同上（两组共用 `suiteRedGoesToRecoveryConditionCmd`） |

**根因：A/B 可达性条件只数了两条出口，代码有三条。**
`worker-fan-in.ts:5802-5826`：`if (rerun.state === "rerun-green") { traceSuiteEvent("suite-rerun-green", …) } else { baselineEquivalence = await runBaselineEquivalence(…) }` —— 红轮在**本轮内重跑转绿**时直接落进绿块，**结构上不进入 `runBaselineEquivalence`**，因此不写 `baseline-red` / `develop-red-set`。载体里的实例（task `gap-routine-architecture-analysis-god-module-goal-driver-7643-lines`）：

```
2026-12-16T17:36:45.151Z  suite-end    ok:false  reason="suite red"      (无同 task suite-incomplete)
2026-12-16T17:37:45.401Z  rerun        state=rerun-green files=[plugin/test/driver-runtime-control-plane.test.mjs]
2026-12-16T17:37:45.401Z  suite-rerun-green  ok:true
                          ⇒ 无 baseline-red / develop-red-set，本轮按绿落地（后续 anti-drift-land / ff 齐全）
```

对照：同一天 `2026-12-16T16:36:09.949Z` 的另一轮红（task `gap-webui-long-range-timeline-window-24h-7d-30d`）rerun 判 `rerun-red` ⇒ 随即在 `16:38:13.189Z` 写了 `baseline-red` + `develop-red-set`。全载体 914 条红轮里：等到了 `suite-incomplete` 186 条、**无 incomplete 但经 rerun-green 跳过 A/B 156 条**、无 incomplete 而 A/B 照写 284 条。⇒ `suiteRedGoesToRecoveryConditionCmd` 的谓词「出现一条没有 incomplete 的红（本该走到 A/B）」把 156 条合法轮次判成了腐烂，是**仪器缺陷**，不是写手腐烂。

**只续期日期不够（实测）。** 把四组的 `reviewAfter` 在内存里改到 `2027-06-01` 后对**同一份活载体**重跑 `analyzeCarrier`：

```
decayedCount=2
  decayed: baseline-red     condition command did not hold (exit 1) — the declared cause is gone
  decayed: develop-red-set  condition command did not hold (exit 1) — the declared cause is gone
adjudicated: rerun explained-absent exit=0 / suite-rerun-green explained-absent exit=0
```

⇒ 四组里有两组的病不在日期，在条件谓词。续期只对另外两组有效。

**修法方向（只改 `MANIFEST[0].adjudicated[]` 的声明与条件，不改 Shape B 判定逻辑、不加永久豁免开关、不碰写手）**：
1. 四条 `reviewAfter` 改为落地当天起 14–18 天的有限日期（沿既有先例；⛔ 不用哨兵年份、⛔ 不复用已被占用的 2026-12-27 / 2027-01-02 / 2027-01-08 之外的任何一条做「集体延期」）。
2. 四条 reason 里「结构上不可达 / 触发未发生」的句子改写为**节奏型 + 窗口形态**证据（写手行号、30 天条数、末次写入、距 freshest 的差、窗口内红轮形态），每个数字带「截至」时刻或给出可重算的命令——⛔ 不写会随载体增长漂移的冻结计数。
3. `suiteRedGoesToRecoveryConditionCmd`（baseline-red / develop-red-set 共用）扩成**三出口**判据：窗口内每条 `suite-end ok:false` 满足下列之一即解释成立 —— ① 同 task 后续 `suite-incomplete`（进恢复阶梯）；② 同 task 后续 `rerun` 且 `state==="rerun-green"`（本轮按绿落地，不进 A/B）。两者都不满足 ⇒ 仍 exit 1 ⇒ 回到 `decayed[]`（fail-closed 不变）。注意 ② 必须**按 task 关联**，不得只看「窗口内存在过一条 rerun-green」。
4. 同步在 `plugin/test/instrument-decay-check.test.mjs` 加正/负两臂（③ 的出口必须各有可证伪的臂，否则新谓词与旧谓词在测试上不可区分）。

<!-- dedup-ref --> prior-claim: `gap-instrument-decay-suite-red-blocks-landing-steps-unadjudicated`（done；2026-11-06 为 rerun / suite-rerun-green 写了本批 `reviewAfter=2026-11-22` 的裁定）。prior-claim: `gap-instrument-decay-rate-stopped-blind-to-carrier-idle-window`（done；为 baseline-red / develop-red-set 登记了同日期裁定与共用的 `conditionCmd`）。prior-claim: `gap-instrument-decay-fan-in-step-trace-adjudications-expired`（done；同类「裁定过期」任务，但显式只覆盖 6 组 suite-recovery 家族 + verification-round-record，并写明 `suite-rerun-green` 当时不在过期集）。按硬规则 5b 在当前 HEAD 复核：MANIFEST 仍带这四条的 `reviewAfter=2026-11-22`、检测器仍把四组列在 `decayed[]`、其中两组条件今天 exit 1 ⇒ done ≠ absent，本次是**同组遗漏续期 + 条件谓词缺陷**，不是重复。全仓 open 任务（todo/ready/needs-human）逐条扫过，无一条提到本载体或 `rate-stopped` 裁定 ⇒ 无 OPEN claim。合并判断 = separate：`task-granularity-advice.ts --touches plugin/scripts/instrument-decay-check.ts --touches plugin/test/instrument-decay-check.test.mjs --json` 的 `peers=[]`。

## AC

- [x] AC1（现状复现，机器面）主检出跑 `node --experimental-strip-types plugin/scripts/instrument-decay-check.ts --root /data/home/yale/work/quay --carrier fan-in-step-trace.jsonl --json --no-block`，断言 `decayedCount === 4`、`decayed[].map(d=>d.group)` 恰为 `["rerun","suite-rerun-green","baseline-red","develop-red-set"]`（顺序不限）、每条 `kind === "rate-stopped"`、每条 `detail` 匹配 `/adjudication expired at 2026-11-22T00:00:00\.000Z/`；贴 `decayed[]` 全文、`freshest`、`totalRecords`。判据可假：若执行时某组未越过 24h 伴生阈值，`decayedCount` 会小于 4 —— 此时改用同一份载体的快照 + `--now 2026-12-17T18:13:19.000Z` 重放复现，并在 Evidence 写明快照边界。
- [x] AC2（载体活性直接量）从 `.quay/fan-in-step-trace.jsonl` 按 `step` 统计四组（排除 `kind:"goal-merge"`）：总条数、最近 30 天条数、末次写入时刻、与载体 freshest 的差、60 天窗口内写入间隔的中位/p90/最大值。断言：四组末次写入都晚于 `2026-12-01`；每组最近 30 天 ≥20 条；四组的「距 freshest」都落在 24–27h。同时 `grep -c` 断言 `plugin/scripts/worker-fan-in.ts` 仍有 `traceSuiteEvent("rerun"` / `"suite-rerun-green"` / `"baseline-red"` / `"develop-red-set"` 四处写入点。贴每组末 3 条记录的原始 JSON 行。
- [x] AC3（四条条件命令的实读，改动前）从 `MANIFEST[0].adjudicated[]` 取出四组的 `conditionCmd`，在主检出根逐条 `sh -c` 执行，断言改动前 exit 码恰为 `rerun=0 / suite-rerun-green=0 / baseline-red=1 / develop-red-set=1`。贴四条命令的 exit 码与 stderr。判据可假：写手真腐烂时前两条也会非 0；条件谓词若已被别人修好，后两条会变成 0 ⇒ 以实跑为准并据此调整 AC5 的范围。
- [x] AC4（根因取证：第三出口存在且规模可测）① 在载体里定位 `task === "gap-routine-architecture-analysis-god-module-goal-driver-7643-lines"` 在 `2026-12-16T17:36:45Z` 之后的记录链，断言：`suite-end ok:false` 存在、同 task `suite-incomplete` **不存在**、同 task `rerun` 的 `state === "rerun-green"` 存在、同 task `baseline-red` 与 `develop-red-set` 都不存在。② 断言 `plugin/scripts/worker-fan-in.ts` 里存在 `if (rerun.state === "rerun-green")` 分支，且其 `else` 分支内才出现 `runBaselineEquivalence(`（即 A/B 只在 rerun 非绿时可达）。③ 统计全载体的红轮三分类（等到 `suite-incomplete` / 无 incomplete 但同 task 有 rerun-green / 无 incomplete 而 A/B 照写），断言「rerun-green 跳过 A/B」类 ≥100 条。贴 ①②③ 的计数与关键代码片段。
- [x] AC5（只续期日期不够，反证）在内存里把四组 `reviewAfter` 覆写为 `2027-06-01T00:00:00.000Z`（⛔ 不落盘）后，对同一份活载体调用 `analyzeCarrier(root, spec, DEFAULT_STALE_SECONDS, Date.now())`，断言 `decayed[]` 恰剩 `["baseline-red","develop-red-set"]` 且两条 detail 都匹配 `/condition command did not hold \(exit 1\)/`；`rerun` 与 `suite-rerun-green` 出现在 `adjudicated[]`、`state === "explained-absent"`、`condition.exitCode === 0`。贴该脚本全文与输出。判据可假：若条件谓词已经能解释 rerun-green，这里会得到 `decayedCount === 0` ⇒ 本 AC 的结论被推翻，按实跑记录并收窄 AC6。
- [x] AC6（机制落点）只改 `MANIFEST[0].adjudicated[]` 与 `suiteRedGoesToRecoveryConditionCmd`：① 四组 `reviewAfter` 改为落地当天起 14–18 天的有限日期（⛔ 不晚于落地日 +30 天、⛔ 不写哨兵年份）；② 四组 reason 改写为节奏型/窗口形态证据（含 `worker-fan-in.ts:<n>`、30 天条数、末次写入、距 freshest 的差；每个计数带「截至」时刻或可重算命令），并删掉「结构上不可达」「触发未发生」这类已为假的断言；③ `suiteRedGoesToRecoveryConditionCmd` 扩成三出口：同 task `suite-incomplete` **或** 同 task `rerun` 且 `state==="rerun-green"` 即解释成立，两者都无 ⇒ 仍 exit 1（按 task 关联，⛔ 不写成「窗口内存在过一条 rerun-green」）。`kind` 与 Shape B 判定逻辑、写手路径、其它 10 条裁定一律不动。贴 `git diff develop...HEAD -- plugin/scripts/instrument-decay-check.ts` 并逐条对照本 AC。
- [x] AC7（正/负控制）① 正：用改动后的 MANIFEST 对活载体跑检测器，断言四组都出现在 `adjudicated[]`、`state === "explained-absent"`、`condition.exitCode === 0`，且 `count` / `lastWrite` 与 AC1 完全相同（⛔ 不得从读数消失）。② 负臂（新谓词必须能红）：构造夹具——一条 `suite-end ok:false` 之后同 task 只有 `rerun state="rerun-red"`、既无 `suite-incomplete` 也无 `rerun-green` —— 断言 `suiteRedGoesToRecoveryConditionCmd("baseline-red")` 在该夹具上 **exit 1**，且该组回到 `decayed[]`。③ 负臂（续期不是白名单）：`--now <新 reviewAfter + 1 天>` 重放同一份载体，断言四组全部回到 `decayed[]` 且 detail 点名的过期时刻是**新**日期。贴三次输出。
- [x] AC8（回归）`node --test --test-reporter=tap plugin/test/instrument-decay-check.test.mjs` 全绿；贴 `# tests` / `# pass` / `# fail` 行。若改动触及生产 MANIFEST 的既有断言（例如依赖某组「恰好过期」的用例），必须把该用例改成自给自足（进程内覆写 `reviewAfter`），⛔ 不得靠保留一条过期的生产日期换绿。

## DoD

- `develop` 的 `plugin/scripts/instrument-decay-check.ts` 中这四组的 `reviewAfter` 都是**有限且晚于落地日**的日期（非永久豁免），且 reason 里不再有「写手结构上不可达」这类已为假的断言；保留的每个计数都能在落地时刻从 `.quay/fan-in-step-trace.jsonl` 用 reason 里给出的命令重新取到。
- `suiteRedGoesToRecoveryConditionCmd` 把「红轮经 rerun-green 按绿落地」判为已解释，同时在没有 `suite-incomplete` 也没有 `rerun-green` 的红轮上**仍然 fail-closed**（AC7 ② 的负臂可证伪）。
- 落地后的真实读数（主检出、墙钟）：该检测器不再把这四组列为 `rate-stopped`；四组若仍满足 Shape B 的陈旧条件，必须以 `state:"explained-absent"`、原 count/lastWrite 出现在 `adjudicated[]` 里；`--now <新 reviewAfter+1d>` 能把它们重新打回 `decayed[]` —— 续期可过期这一性质在落地后仍成立。
- 测试文件全绿，且新增的第三出口正/负两臂不依赖任何一条生产日期恰好过期（在 2026-12-27 之后任一日期运行仍绿）。
- 本任务的 AC 全部有可复现命令输出，任务体文件随分支落地到 `develop`。

## Evidence

**读法说明**：载体 = `.quay/fan-in-step-trace.jsonl`（主检出 `/data/home/yale/work/quay`，判决时刻 `date -u` = `2026-12-17T18:20:32Z`）。所有「改动前」读数在主检出 HEAD `706c89149` 实读；「改动后」读数用本任务分支源码（`fad0e0dec`）跑**同一份活载体**。证据脚本落在工作树 `.quay/ac-instrument-decay/`（未跟踪，不进 Touches）。

### AC1 — 现状复现（改动前）

```
$ node --experimental-strip-types plugin/scripts/instrument-decay-check.ts --root /data/home/yale/work/quay --carrier fan-in-step-trace.jsonl --json --no-block
ok=false evaluated=true decayedCount=4 adjudicatedCount=10 idleWindowExplainedCount=0 healthyCount=0
carriers[0]: totalRecords=39221 freshest=2026-12-17T18:16:19.503Z groupCount=36
decayed[]:
{"group":"rerun","kind":"rate-stopped","count":545,"lastWrite":"2026-12-16T17:37:45.401Z",
 "detail":"adjudication expired at 2026-11-22T00:00:00.000Z — re-review it (an adjudication is not a permanent exemption)"}
{"group":"suite-rerun-green","kind":"rate-stopped","count":126,"lastWrite":"2026-12-16T17:37:45.401Z","detail":"<同上>"}
{"group":"baseline-red","kind":"rate-stopped","count":363,"lastWrite":"2026-12-16T16:38:13.189Z","detail":"<同上>"}
{"group":"develop-red-set","kind":"rate-stopped","count":146,"lastWrite":"2026-12-16T16:38:13.192Z","detail":"<同上>"}
```
四条 group 集合与顺序无关地恰为四组，kind 全为 `rate-stopped`，detail 全匹配 `/adjudication expired at 2026-11-22T00:00:00\.000Z/`。**未启用快照回退**：四条都在活载体上越过 24h 伴生阈值（判据自带的「可假」分支无需触发）。

### AC2 — 载体活性直接量（脚本 `.quay/ac-instrument-decay/ac2-cadence.mjs`，排除 `kind:"goal-merge"`）

| 分组 | 总条数 | 最近 30 天 | 末次写入 (Z) | 距 freshest | 60d 间隔 n | 中位 | p90 | 最大 |
|---|---|---|---|---|---|---|---|---|
| rerun | 545 | **151** | 2026-12-16T17:37:45.401 | **24.64h** | 344 | 0.41h | 5.61h | 606.85h |
| suite-rerun-green | 126 | **25** | 2026-12-16T17:37:45.401 | **24.64h** | 57 | 3.16h | 30.68h | 737.62h |
| baseline-red | 363 | **126** | 2026-12-16T16:38:13.189 | **25.64h** | 326 | 0.39h | 6.24h | 606.84h |
| develop-red-set | 146 | **91** | 2026-12-16T16:38:13.192 | **25.64h** | 145 | 0.43h | 10.11h | 756.79h |

断言：四组末次写入都 > `2026-12-01` ✓；每组最近 30 天 ≥20 条（151/25/126/91）✓；「距 freshest」都落在 24–27h（24.64/24.64/25.64/25.64）✓。

写手调用点（`grep -cF`，本任务分支 `plugin/scripts/worker-fan-in.ts`）：
```
traceSuiteEvent("rerun"             => 2   (:4542 rerun-not-evaluated, :4566 正常路径)
traceSuiteEvent("suite-rerun-green" => 1   (:5811)
traceSuiteEvent("baseline-red"      => 2   (:4606 及同文件另一处)
traceSuiteEvent("develop-red-set"   => 1   (:4850)
```

每组末 3 条原始记录：
```
rerun:
{"event":"step-end","step":"rerun","task":"gap-quay-report-webui-delivery","runId":"wk-prod-anchor","ts":"2026-12-16T14:59:21.745Z","epoch":1797433161,"exit":1,"ok":false,"state":"rerun-red","namedFiles":1,"files":["packages/quay/test/gap-webui-tests-page-unpaginated-tables.test.mjs"],"durationMs":54224}
{"event":"step-end","step":"rerun","task":"gap-webui-long-range-timeline-window-24h-7d-30d","runId":"wk-prod-anchor","ts":"2026-12-16T16:37:15.212Z","epoch":1797439035,"exit":1,"ok":false,"state":"rerun-red","namedFiles":1,"files":["packages/quay/test/characterization-serve-routes.test.mjs"],"durationMs":65245}
{"event":"step-end","step":"rerun","task":"gap-routine-architecture-analysis-god-module-goal-driver-7643-lines","runId":"wk-prod-anchor","ts":"2026-12-16T17:37:45.401Z","epoch":1797442665,"exit":0,"ok":true,"state":"rerun-green","namedFiles":1,"files":["plugin/test/driver-runtime-control-plane.test.mjs"],"durationMs":60234}
suite-rerun-green:
{"event":"step-end","step":"suite-rerun-green","task":"gap-meta-tail-window-bytes","runId":"wk-prod-anchor","ts":"2026-12-16T11:50:18.697Z","epoch":1797421818,"exit":0,"ok":true,"reason":"in-round rerun green on 1 named file(s) — landing as green","files":["plugin/test/suite-two-slot-canary.test.mjs"],"durationMs":0}
{"event":"step-end","step":"suite-rerun-green","task":"gap-quay-task-semantic-maintenance-routine","runId":"wk-prod-anchor","ts":"2026-12-16T13:08:49.358Z","epoch":1797426529,"exit":0,"ok":true,"reason":"in-round rerun green on 1 named file(s) — landing as green","files":["plugin/test/suite-two-slot-canary.test.mjs"],"durationMs":0}
{"event":"step-end","step":"suite-rerun-green","task":"gap-routine-architecture-analysis-god-module-goal-driver-7643-lines","runId":"wk-prod-anchor","ts":"2026-12-16T17:37:45.401Z","epoch":1797442665,"exit":0,"ok":true,"reason":"in-round rerun green on 1 named file(s) — landing as green","files":["plugin/test/driver-runtime-control-plane.test.mjs"],"durationMs":0}
baseline-red:
{"event":"step-end","step":"baseline-red","task":"gap-quay-semantic-section-contract-cache","runId":"wk-prod-anchor","ts":"2026-12-16T11:04:43.992Z","epoch":1797419083,"exit":0,"ok":false,"verdict":"hard-red","build_dist_ms":612,"prebuiltSource":"fresh-build","treeKeyedReuse":false,"hardReason":"changed-assertion","added":0,"changed":1,"baselineFiles":1,"taskFiles":2,"globalSurfaceRed":0,"globalSurfaceTests":[],"durationMs":52986}
{"event":"step-end","step":"baseline-red","task":"gap-quay-report-webui-delivery","runId":"wk-prod-anchor","ts":"2026-12-16T15:00:19.800Z","epoch":1797433219,"exit":0,"ok":false,"verdict":"hard-red","build_dist_ms":624,"prebuiltSource":"fresh-build","treeKeyedReuse":false,"hardReason":"task-introduced-red","added":2,"changed":0,"baselineFiles":0,"taskFiles":2,"globalSurfaceRed":0,"globalSurfaceTests":[],"durationMs":58054}
{"event":"step-end","step":"baseline-red","task":"gap-webui-long-range-timeline-window-24h-7d-30d","runId":"wk-prod-anchor","ts":"2026-12-16T16:38:13.189Z","epoch":1797439093,"exit":0,"ok":false,"verdict":"hard-red","build_dist_ms":629,"prebuiltSource":"fresh-build","treeKeyedReuse":false,"hardReason":"task-introduced-red","added":2,"changed":0,"baselineFiles":0,"taskFiles":2,"globalSurfaceRed":0,"globalSurfaceTests":[],"durationMs":57977}
develop-red-set:
{"event":"step-end","step":"develop-red-set","task":"gap-quay-semantic-section-contract-cache","runId":"wk-prod-anchor","ts":"2026-12-16T11:04:43.996Z","epoch":1797419083,"exit":0,"ok":true,"develop":"8d68b432edd0","reds":1,"evaluatedFiles":1,"durationMs":0}
{"event":"step-end","step":"develop-red-set","task":"gap-quay-report-webui-delivery","runId":"wk-prod-anchor","ts":"2026-12-16T15:00:19.804Z","epoch":1797433219,"exit":0,"ok":true,"develop":"654fabc169a5","reds":0,"evaluatedFiles":2,"durationMs":0}
{"event":"step-end","step":"develop-red-set","task":"gap-webui-long-range-timeline-window-24h-7d-30d","runId":"wk-prod-anchor","ts":"2026-12-16T16:38:13.192Z","epoch":1797439093,"exit":0,"ok":true,"develop":"fceb7fedb510","reds":0,"evaluatedFiles":1,"durationMs":0}
```

### AC3 — 四条条件命令的实读（改动前，cwd = 主检出根）

```
$ node --experimental-strip-types .quay/ac-instrument-decay/ac3-ac5.mjs
=== AC3: conditionCmd readings BEFORE change (cwd=/data/home/yale/work/quay) ===
rerun              reviewAfter=2026-11-22T00:00:00.000Z  exit=0  stderr=""
suite-rerun-green  reviewAfter=2026-11-22T00:00:00.000Z  exit=0  stderr=""
baseline-red       reviewAfter=2026-11-22T00:00:00.000Z  exit=1  stderr=""
develop-red-set    reviewAfter=2026-11-22T00:00:00.000Z  exit=1  stderr=""
```
与 AC3 断言的 `0/0/1/1` 逐条相符（stderr 全空：条件用 `process.exit(1)` 拒答，不打印）。

### AC4 — 根因取证

**① 单轮记录链**（task `gap-routine-architecture-analysis-god-module-goal-driver-7643-lines`，`2026-12-16T17:36Z` 之后）：
```
2026-12-16T17:36:45.151Z  suite-end           {"exit":1,"ok":false,"reason":"suite red","durationMs":592719}
2026-12-16T17:37:45.401Z  rerun               {"exit":0,"ok":true,"state":"rerun-green","namedFiles":1,"files":["plugin/test/driver-runtime-control-plane.test.mjs"],"durationMs":60234}
2026-12-16T17:37:45.401Z  suite-rerun-green   {"exit":0,"ok":true,"reason":"in-round rerun green on 1 named file(s) — landing as green"}
2026-12-16T17:37:47.155Z  suite-mirror / anti-drift-land / ac-gate / dark-axis / slice-readings-post / ff（落地步骤全齐）
ASSERT suite-end ok:false exists                = true (1)
ASSERT same-task suite-incomplete absent        = true (0)
ASSERT same-task rerun.state==="rerun-green"    = true (1)
ASSERT same-task baseline-red AND develop-red-set both absent = true (0)
```
**② 代码结构**（`plugin/scripts/worker-fan-in.ts`）：
```
:5809        if (rerun.state === "rerun-green") {
:5811            traceSuiteEvent("suite-rerun-green", { … })
:5817        } else {
       …
:5826            baselineEquivalence = await runBaselineEquivalence(suiteLogText, failedTestFiles, deltaList);
```
⇒ `runBaselineEquivalence(` 只出现在 `if (rerun.state === "rerun-green")` 的 `else` 分支内：A/B 只在 rerun **非绿**时可达。

**③ 全载体红轮三分类**（914 条 `suite-end ok:false`，按 task 关联）：
```
total = 914
① waited for same-task suite-incomplete          = 186
② no incomplete BUT same-task rerun-green (A/B skipped) = 156   ← 断言 ≥100 ✓
③ no incomplete, A/B written anyway              = 284
（余 288 条：该 task 此后再无任何记录，既无 A/B 也无出口，单列不计入三分类）
```
与 Proposal 的 186/156/284 逐条一致（同一判据）。

### AC5 — 只续期日期不够（内存覆写 2027-06-01，⛔ 未落盘）

```
=== AC5: in-memory reviewAfter override -> 2027-06-01T00:00:00.000Z (NOT written to disk) ===
decayedCount=2 adjudicatedCount=12 freshest=2026-12-17T18:16:19.503Z totalRecords=39221
decayed:
  baseline-red kind=rate-stopped count=363 lastWrite=2026-12-16T16:38:13.189Z
    detail=condition command did not hold (exit 1) — the declared cause is gone; the absence is unexplained
  develop-red-set kind=rate-stopped count=146 lastWrite=2026-12-16T16:38:13.192Z
    detail=condition command did not hold (exit 1) — the declared cause is gone; the absence is unexplained
adjudicated (the four):
  rerun             state=explained-absent condition.exitCode=0 count=545 lastWrite=2026-12-16T17:37:45.401Z reviewAfter=2027-06-01T00:00:00.000Z
  suite-rerun-green state=explained-absent condition.exitCode=0 count=126 lastWrite=2026-12-16T17:37:45.401Z reviewAfter=2027-06-01T00:00:00.000Z
```
脚本全文见 `.quay/ac-instrument-decay/ac3-ac5.mjs`（import `MANIFEST` / `analyzeCarrier` / `DEFAULT_STALE_SECONDS`，`spec2 = {...spec, adjudicated: [...others, ...四组覆写]}`，对 `ROOT=/data/home/yale/work/quay` 调用 `analyzeCarrier(ROOT, spec2, DEFAULT_STALE_SECONDS, Date.now())`）。判据未被推翻：实跑正好剩 `["baseline-red","develop-red-set"]` 且 detail 匹配 `/condition command did not hold \(exit 1\)/` ⇒ AC6 的范围不变。

### AC6 — 机制落点

`git diff develop...HEAD -- plugin/scripts/instrument-decay-check.ts`（135 行变更，逐条对照）：

1. **① 四条 `reviewAfter` = 有限日期、落地日（2026-12-17）+15/+18 天，⛔ 未复用 2026-12-27 / 2027-01-02 / 2027-01-08，⛔ 无哨兵年份**：
   - `rerun` → `2027-01-01T00:00:00.000Z`（+15d）
   - `suite-rerun-green` → `2027-01-01T00:00:00.000Z`（+15d，与 rerun 同一段重跑代码）
   - `baseline-red` → `2027-01-04T00:00:00.000Z`（+18d）
   - `develop-red-set` → `2027-01-04T00:00:00.000Z`（+18d，与 baseline-red 同一条件、同一写手）
2. **② 四组 reason 改写为节奏型/窗口形态证据**：每条含 `worker-fan-in.ts:<n>`（4566 / 5811 / 4606 / 4850）、「最近 30 天 N 条」、末次写入时刻、「与 freshest 差 Nh」、60 天窗口间隔中位/p90/最大，且每个数带「截至 2026-12-17T18:20Z」与「可重算：取同一载体上 adjudicated[].count / lastWrite 现读」；「⇒ rerun 结构上不可达」「触发未发生」「结构性缺席」等已为假的断言已删除（`grep -n 结构上不可达` 的剩余命中全部是**引用旧说法**或**否定式**「不是结构上不可达」）。
3. **③ `suiteRedGoesToRecoveryConditionCmd` 三出口**（按 task 关联）：
   ```
   for(const r of after)if(r.step==="suite-end"&&r.ok===false){
     const recovered  =after.some(c=>c.step==="suite-incomplete"&&c.task===r.task&&c.ts&&c.ts>r.ts);
     const landedGreen=after.some(c=>c.step==="rerun"&&c.task===r.task&&c.state==="rerun-green"&&c.ts&&c.ts>r.ts);
     if(!recovered&&!landedGreen)process.exit(1)}
   ```
4. **未动的面**：`kind` 取值、Shape B 判定（`freshestMs - lastWriteMs > gapMs` / 第三态先判）、`worker-fan-in.ts` 写手路径、其它 10 条裁定（含 `suite-skip` / `suite-recovery*` 的日期与条件）——`git diff` 中这些行零变更。
5. 附带：`RERUN_UNREACHABLE_CONDITION_CMD` 的**文档注释**同步更正（旧注释重复了「rerun 结构上不可达」并引用漂移行号 `:2856/:2877`）——只改注释，条件字符串一字未动。

### AC7 — 正/负控制

**① 正臂（改动后的 MANIFEST × 同一份活载体）**：
```
$ node --experimental-strip-types plugin/scripts/instrument-decay-check.ts --root /data/home/yale/work/quay --carrier fan-in-step-trace.jsonl --json --no-block
ok=true decayedCount=0 adjudicatedCount=14 freshest=2026-12-17T18:16:19.503Z totalRecords=39221
decayed=[]
  rerun             state=explained-absent condExit=0 count=545 lastWrite=2026-12-16T17:37:45.401Z reviewAfter=2027-01-01T00:00:00.000Z
  suite-rerun-green state=explained-absent condExit=0 count=126 lastWrite=2026-12-16T17:37:45.401Z reviewAfter=2027-01-01T00:00:00.000Z
  baseline-red      state=explained-absent condExit=0 count=363 lastWrite=2026-12-16T16:38:13.189Z reviewAfter=2027-01-04T00:00:00.000Z
  develop-red-set   state=explained-absent condExit=0 count=146 lastWrite=2026-12-16T16:38:13.192Z reviewAfter=2027-01-04T00:00:00.000Z
```
四条的 `count` / `lastWrite` 与 AC1 **逐字节相同**，没有从读数里消失；`ok:true`（其余 10 条裁定照旧成立）。

**② 负臂（新谓词必须能红）** —— 单测 `plugin/test/instrument-decay-check.test.mjs`：
- `AC7②负臂 — 同 task 的 rerun 是 rerun-red（既无 incomplete 也无 rerun-green）⇒ exit 1 ⇒ 仍报 rate-stopped`：两种 group 的 `conditionCmd` 都 exit 1，`rateStoppedGroups(res) === ["baseline-red","develop-red-set"]`，detail 匹配 `/condition command did not hold \(exit 1\)/`。
- `AC7②负臂（按 task 关联）`：窗口内的 rerun-green 属于 **task-b** 而红轮是 **task-a** ⇒ 仍 exit 1（⛔ 不弱化成「窗口内存在过一条 rerun-green」）。
- `AC7②正臂`：同 task 的 `rerun-green` ⇒ exit 0 ⇒ 两组都留在 `adjudicated[]`、state `explained-absent`、count 照出。

**③ 续期不是白名单（`--now` = 新 reviewAfter + 2 天，同一份活载体）**：
```
$ node --experimental-strip-types plugin/scripts/instrument-decay-check.ts --root /data/home/yale/work/quay --carrier fan-in-step-trace.jsonl --json --now 2027-01-06T00:00:00.000Z
ok=false decayedCount=13 adjudicatedCount=1
  rerun             count=545 detail=adjudication expired at 2027-01-01T00:00:00.000Z — re-review it …
  suite-rerun-green count=126 detail=adjudication expired at 2027-01-01T00:00:00.000Z — re-review it …
  baseline-red      count=363 detail=adjudication expired at 2027-01-04T00:00:00.000Z — re-review it …
  develop-red-set   count=146 detail=adjudication expired at 2027-01-04T00:00:00.000Z — re-review it …
（同一重放下其它日期更早的裁定也如期过期 ⇒ decayedCount=13，本任务四组都在其中）
```
单测 `AC7③ — 四条续期都是有限日期，且判定时刻跨过新日期后四组全部回到 decayed[]` 用**自给自足**夹具（进程内覆写判定时刻到 2027-01-05）复现同一性质，⛔ 不依赖任何一条生产日期恰好过期。

### AC8 — 回归

```
$ node --test --test-reporter=tap plugin/test/instrument-decay-check.test.mjs
1..101
# tests 101
# suites 0
# pass 101
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 8921.290107
```
新增 4 个用例（第三出口正臂 / rerun-red 负臂 / 跨 task 负臂 / 续期可过期重放臂）。既有用例**未**靠保留一条过期日期换绿：`suite-skip` / `suite-recovery*` 的过期性质仍由「进程内覆写 reviewAfter」的自给自足臂证明（该文件原有的 `CLI 负控制` 段），判定时刻钉在 `NOW_MS = 2026-10-23`，早于所有新日期。

## Touches

- plugin/scripts/instrument-decay-check.ts
- plugin/test/instrument-decay-check.test.mjs
- tasks/gap-instrument-decay-rate-stopped-four-groups-adjudications-expired.md

## Dark Axis

- 该轴仍暗，理由：L_S（行为方差/变异体）本轮没有新增读数——本任务只改四条裁定的日期/理由与一条条件谓词的出口集合，不触碰 Shape B 的阈值判定、静默期第三态或写手路径；L_D/L_G 无新增依赖边或模块，读数照记不因「不是我的」略去。
