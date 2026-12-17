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

- [ ] AC1（现状复现，机器面）主检出跑 `node --experimental-strip-types plugin/scripts/instrument-decay-check.ts --root /data/home/yale/work/quay --carrier fan-in-step-trace.jsonl --json --no-block`，断言 `decayedCount === 4`、`decayed[].map(d=>d.group)` 恰为 `["rerun","suite-rerun-green","baseline-red","develop-red-set"]`（顺序不限）、每条 `kind === "rate-stopped"`、每条 `detail` 匹配 `/adjudication expired at 2026-11-22T00:00:00\.000Z/`；贴 `decayed[]` 全文、`freshest`、`totalRecords`。判据可假：若执行时某组未越过 24h 伴生阈值，`decayedCount` 会小于 4 —— 此时改用同一份载体的快照 + `--now 2026-12-17T18:13:19.000Z` 重放复现，并在 Evidence 写明快照边界。
- [ ] AC2（载体活性直接量）从 `.quay/fan-in-step-trace.jsonl` 按 `step` 统计四组（排除 `kind:"goal-merge"`）：总条数、最近 30 天条数、末次写入时刻、与载体 freshest 的差、60 天窗口内写入间隔的中位/p90/最大值。断言：四组末次写入都晚于 `2026-12-01`；每组最近 30 天 ≥20 条；四组的「距 freshest」都落在 24–27h。同时 `grep -c` 断言 `plugin/scripts/worker-fan-in.ts` 仍有 `traceSuiteEvent("rerun"` / `"suite-rerun-green"` / `"baseline-red"` / `"develop-red-set"` 四处写入点。贴每组末 3 条记录的原始 JSON 行。
- [ ] AC3（四条条件命令的实读，改动前）从 `MANIFEST[0].adjudicated[]` 取出四组的 `conditionCmd`，在主检出根逐条 `sh -c` 执行，断言改动前 exit 码恰为 `rerun=0 / suite-rerun-green=0 / baseline-red=1 / develop-red-set=1`。贴四条命令的 exit 码与 stderr。判据可假：写手真腐烂时前两条也会非 0；条件谓词若已被别人修好，后两条会变成 0 ⇒ 以实跑为准并据此调整 AC5 的范围。
- [ ] AC4（根因取证：第三出口存在且规模可测）① 在载体里定位 `task === "gap-routine-architecture-analysis-god-module-goal-driver-7643-lines"` 在 `2026-12-16T17:36:45Z` 之后的记录链，断言：`suite-end ok:false` 存在、同 task `suite-incomplete` **不存在**、同 task `rerun` 的 `state === "rerun-green"` 存在、同 task `baseline-red` 与 `develop-red-set` 都不存在。② 断言 `plugin/scripts/worker-fan-in.ts` 里存在 `if (rerun.state === "rerun-green")` 分支，且其 `else` 分支内才出现 `runBaselineEquivalence(`（即 A/B 只在 rerun 非绿时可达）。③ 统计全载体的红轮三分类（等到 `suite-incomplete` / 无 incomplete 但同 task 有 rerun-green / 无 incomplete 而 A/B 照写），断言「rerun-green 跳过 A/B」类 ≥100 条。贴 ①②③ 的计数与关键代码片段。
- [ ] AC5（只续期日期不够，反证）在内存里把四组 `reviewAfter` 覆写为 `2027-06-01T00:00:00.000Z`（⛔ 不落盘）后，对同一份活载体调用 `analyzeCarrier(root, spec, DEFAULT_STALE_SECONDS, Date.now())`，断言 `decayed[]` 恰剩 `["baseline-red","develop-red-set"]` 且两条 detail 都匹配 `/condition command did not hold \(exit 1\)/`；`rerun` 与 `suite-rerun-green` 出现在 `adjudicated[]`、`state === "explained-absent"`、`condition.exitCode === 0`。贴该脚本全文与输出。判据可假：若条件谓词已经能解释 rerun-green，这里会得到 `decayedCount === 0` ⇒ 本 AC 的结论被推翻，按实跑记录并收窄 AC6。
- [ ] AC6（机制落点）只改 `MANIFEST[0].adjudicated[]` 与 `suiteRedGoesToRecoveryConditionCmd`：① 四组 `reviewAfter` 改为落地当天起 14–18 天的有限日期（⛔ 不晚于落地日 +30 天、⛔ 不写哨兵年份）；② 四组 reason 改写为节奏型/窗口形态证据（含 `worker-fan-in.ts:<n>`、30 天条数、末次写入、距 freshest 的差；每个计数带「截至」时刻或可重算命令），并删掉「结构上不可达」「触发未发生」这类已为假的断言；③ `suiteRedGoesToRecoveryConditionCmd` 扩成三出口：同 task `suite-incomplete` **或** 同 task `rerun` 且 `state==="rerun-green"` 即解释成立，两者都无 ⇒ 仍 exit 1（按 task 关联，⛔ 不写成「窗口内存在过一条 rerun-green」）。`kind` 与 Shape B 判定逻辑、写手路径、其它 10 条裁定一律不动。贴 `git diff develop...HEAD -- plugin/scripts/instrument-decay-check.ts` 并逐条对照本 AC。
- [ ] AC7（正/负控制）① 正：用改动后的 MANIFEST 对活载体跑检测器，断言四组都出现在 `adjudicated[]`、`state === "explained-absent"`、`condition.exitCode === 0`，且 `count` / `lastWrite` 与 AC1 完全相同（⛔ 不得从读数消失）。② 负臂（新谓词必须能红）：构造夹具——一条 `suite-end ok:false` 之后同 task 只有 `rerun state="rerun-red"`、既无 `suite-incomplete` 也无 `rerun-green` —— 断言 `suiteRedGoesToRecoveryConditionCmd("baseline-red")` 在该夹具上 **exit 1**，且该组回到 `decayed[]`。③ 负臂（续期不是白名单）：`--now <新 reviewAfter + 1 天>` 重放同一份载体，断言四组全部回到 `decayed[]` 且 detail 点名的过期时刻是**新**日期。贴三次输出。
- [ ] AC8（回归）`node --test --test-reporter=tap plugin/test/instrument-decay-check.test.mjs` 全绿；贴 `# tests` / `# pass` / `# fail` 行。若改动触及生产 MANIFEST 的既有断言（例如依赖某组「恰好过期」的用例），必须把该用例改成自给自足（进程内覆写 `reviewAfter`），⛔ 不得靠保留一条过期的生产日期换绿。

## DoD

- `develop` 的 `plugin/scripts/instrument-decay-check.ts` 中这四组的 `reviewAfter` 都是**有限且晚于落地日**的日期（非永久豁免），且 reason 里不再有「写手结构上不可达」这类已为假的断言；保留的每个计数都能在落地时刻从 `.quay/fan-in-step-trace.jsonl` 用 reason 里给出的命令重新取到。
- `suiteRedGoesToRecoveryConditionCmd` 把「红轮经 rerun-green 按绿落地」判为已解释，同时在没有 `suite-incomplete` 也没有 `rerun-green` 的红轮上**仍然 fail-closed**（AC7 ② 的负臂可证伪）。
- 落地后的真实读数（主检出、墙钟）：该检测器不再把这四组列为 `rate-stopped`；四组若仍满足 Shape B 的陈旧条件，必须以 `state:"explained-absent"`、原 count/lastWrite 出现在 `adjudicated[]` 里；`--now <新 reviewAfter+1d>` 能把它们重新打回 `decayed[]` —— 续期可过期这一性质在落地后仍成立。
- 测试文件全绿，且新增的第三出口正/负两臂不依赖任何一条生产日期恰好过期（在 2026-12-27 之后任一日期运行仍绿）。
- 本任务的 AC 全部有可复现命令输出，任务体文件随分支落地到 `develop`。

## Touches

- plugin/scripts/instrument-decay-check.ts
- plugin/test/instrument-decay-check.test.mjs
- tasks/gap-instrument-decay-rate-stopped-four-groups-adjudications-expired.md

## Dark Axis

- 该轴仍暗，理由：L_S（行为方差/变异体）本轮没有新增读数——本任务只改四条裁定的日期/理由与一条条件谓词的出口集合，不触碰 Shape B 的阈值判定、静默期第三态或写手路径；L_D/L_G 无新增依赖边或模块，读数照记不因「不是我的」略去。
