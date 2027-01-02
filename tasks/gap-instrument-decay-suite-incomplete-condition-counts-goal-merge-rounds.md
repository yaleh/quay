---
id: gap-instrument-decay-suite-incomplete-condition-counts-goal-merge-rounds
title: "instrument-decay: suite-incomplete 的 rate-stopped 条件把 goal-merge
  原轮算进触发输入 — 5 条 GOAL-927 原轮（static 阶段 abort）使条件结构性恒 exit 1；缺席其实已解释，坏的是读数人群口径"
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

**Finding（2027-01-01T19:09Z 实读，主检出 `/data/home/yale/work/quay`，HEAD `7f91104015`，分支 `author`）。**
常驻仪器衰减检测器在 `fan-in-step-trace.jsonl` 上把 `suite-incomplete` 单条判成腐烂：

```
$ node --experimental-strip-types plugin/scripts/instrument-decay-check.ts --carrier fan-in-step-trace.jsonl --no-block --json
ok:false  evaluated:true  decayedCount:1  adjudicatedCount:9
fan-in-step-trace.jsonl  totalRecords=55478  freshest=2027-01-01T18:48:16.098Z
decayed[]（全文，1 条）:
  { group:"suite-incomplete", kind:"rate-stopped", count:176,
    lastWrite:"2026-12-28T21:24:09.851Z",
    detail:"condition command did not hold (exit 1) — the declared cause is gone; the absence is unexplained" }
```

**结论先行（执行时逐条复核，任一读数取反即推翻本结论）。**
本组的缺席**已经解释**：任务 fan-in 链在窗口内根本没有出现「一轮没得出完整结论」。条件命令之所以 exit 1，是因为它把
**不属于这个写手人群的轮次**（goal-merge 的原轮）算进了触发输入，而载体侧对同一批实体早已按 `kind:"goal-merge"` 排除。
⇒ 这是**读数的口径缺陷**（同一条排除只补了载体一侧、漏了账本一侧，硬规则 5b 的兄弟实例），不是写手腐烂、也不是触发枯竭。

**① 写手路径在场（2027-01-01 HEAD 实读）。** `plugin/scripts/worker-fan-in.ts:5557`
`const incompleteMarker = extractSuiteIncompleteMarker(suiteLogText);` → `:5558` `if (incompleteMarker !== null) {` → `:5567`
`traceSuiteEvent("suite-incomplete", { … })`。（MANIFEST 的 reason 里写的 `:5476` 是 2026-12-27 的行号，此后文件增长已漂移。）

**② 任务链在窗口内确实没有触发（直接量，不是节奏推断）。** 经 `carrier-retention.ts` 的 `readAllRecords()`
读 `.quay/verification-round.jsonl` 全历史，窗口 = `end > 末次 suite-incomplete 写入`（`2026-12-28T21:24:09.851Z`）：
窗口内**原轮**（同 `runId` 的第一条）共 **167** 条，其中**任务链 162 条、带 `incomplete `/`oom-killed ` 标记的 0 条**；
另 **5 条**的 `taskId` 是 **`GOAL-927`**，5 条全是 incomplete。本组自身节奏：176 个写入时刻、175 个间隔，中位 **0.67h**、
p90 **22.21h**、最大 **574.98h**，其中 **16** 个 >24h；本次静默 ≈ **93.8h** < 574.98h。**按检测器自己的判读形态（静默 vs 本组历史最大写入间隔），静默未超出自身节奏。**

**③ 条件命令为什么恒 exit 1（本任务的真正缺陷）。** 从 `MANIFEST[0].adjudicated[]` 逐字取出 `suite-incomplete` 的
`conditionCmd` 在仓库根 `sh -c` 执行 ⇒ **exit 1**，stderr 恰 **5 行**（逐字）：

```
unrecorded window original round: task=GOAL-927 startedAt=2027-01-01T17:11:33.796Z end=2027-01-01T17:11:59.216Z notEvaluated=incomplete (1355/1355 missing)
unrecorded window original round: task=GOAL-927 startedAt=2027-01-01T17:27:31.874Z end=2027-01-01T17:27:55.695Z notEvaluated=incomplete (1355/1355 missing)
unrecorded window original round: task=GOAL-927 startedAt=2027-01-01T18:04:33.953Z end=2027-01-01T18:04:57.800Z notEvaluated=incomplete (1357/1357 missing)
unrecorded window original round: task=GOAL-927 startedAt=2027-01-01T18:09:40.032Z end=2027-01-01T18:10:04.385Z notEvaluated=incomplete (1357/1357 missing)
unrecorded window original round: task=GOAL-927 startedAt=2027-01-01T18:14:07.994Z end=2027-01-01T18:14:32.013Z notEvaluated=incomplete (1357/1357 missing)
```

这 5 条轮次的账本读数：`runId` 形如 `mfi-GOAL-927-1798823428391-268e71`、`state:"red"`、`reason:"aborted"`、
`terminalFiles:0`、`plannedFiles:1355/1357`、`single_phase_reason:"static-check-abort"`、`phases[0].phase:"static"`。

**同一实体的载体侧读数**：`.quay/fan-in-step-trace.jsonl` 里 `GOAL-927` 共 278 条，其中 `kind:"goal-merge"` 是
`acquire-goal-lock / acquire-develop-lock / read-develop / worktree-add / merge / quay-snapshot / suite / build-dist`
八种步骤（`suite` 19 条）；它的 suite 失败**是被记录下来的**，只是记在**另一个步骤名**下：

```
{"event":"step-end","step":"suite","task":"GOAL-927","runId":"gm-GOAL-927-1798826916958",
 "ts":"2027-01-01T18:10:46.380Z","kind":"goal-merge","ok":false,"durationMs":69404,
 "reason":"full-suite-runner: FINAL state=red reason=aborted durationMs=24353 exit=3"}
```

而**全历史 176 条 `suite-incomplete` 里带 `kind:"goal-merge"` 的是 0 条**——goal-merge 的写手路径**从不写本组**。
条件命令的载体侧过滤 `if(r.kind==="goal-merge")continue` 正是因此存在；但**账本侧（`V`/`win`）没有任何对应的排除**，
于是它对每个 goal 实体的原轮都去找一条 `r.task === v.taskId` 且 `kind!=="goal-merge"` 的 `suite-incomplete`——
**结构上永远找不到**。检测器头注与 MANIFEST 注释都写着「⛔ 与检测器同口径排除 kind=goal-merge」，那句话只兑现了半边。

**④ 对照（可证伪，硬规则 4 推论四）。** 同一算法两臂实跑：

```
current condition    -> unrecorded = 5  => exit 1
same-key exclusion   -> unrecorded = 0  => exit 0
```

`same-key exclusion` = 跳过「载体自己标了 `kind:"goal-merge"` 的实体」在窗口内的原轮（本载体上该集合 =
`GOAL-030..036, GOAL-912, GOAL-927` 共 9 个）。**若「缺席已解释、坏的是口径」为假，这一臂仍会 exit 1。**

**⑤ 为什么它不会自愈（这是必须立案、而不是留作观察的理由）。** 窗口起点只能靠**一条新的 `suite-incomplete` 写入**向前推进；
而任务链侧窗口内触发数为 **0**（②），所以起点不动 ⇒ 这 5 条 goal 原轮**永远留在窗口里** ⇒ 条件将以 exit 1 常驻，
检测器每轮都会把本组报成腐烂。这不是「等下一轮再看的观察项」。

**⑥ 两问判定（按本家族口径明确回答）。** ① **写手路径消失了吗？没有**——`:5557/:5558/:5567` 在场。② **触发是否远超自身节奏未发生？没有**——静默 93.8h < 历史最大 574.98h，且任务链窗口内直接读数为 0 触发。
⇒ **本组本身既不是写手腐烂、也不是 rare-by-design 触发枯竭**；它是**裁定条件读错了人群**，属于检测器侧机制缺陷，按机制修复。

**⑦ 上一轮修复漏掉的另一半（硬规则 5b）。** `gap-instrument-decay-suite-incomplete-condition-reads-rotated-segment-only`（done）
把本条件改成经 `readAllRecords()` 读 live ∪ archive，并在**载体侧**按 `kind==="goal-merge"` 排除；**账本侧从未加同一条排除**。
同一原则的两处适用点，上一次只修了被报出来的那一处。

**⑧ 该任务的止损条款今天触发，但前提不成立（必须显式裁定，否则执行者会被引向错误的收口）。**
上述 done 任务的 AC2 结尾写着「**止损**：若 `bad > 0`，说明确有原轮触发没被记录 ⇒ 改按写手腐烂收口，⛔ 不得只改条件」。
今天 `bad = 5 > 0`，字面上命中该条款。但该条款的前提是「`bad>0` ⇒ 确有**任务链**原轮触发没被记录」；③④ 的直接量显示这 5 条
全部属于 `kind:"goal-merge"` 实体、且其失败已被 `step:"suite"` 记录 ⇒ **前提不成立，条款不适用，不得按写手腐烂收口**。
本条同时是本任务与「再续期一次」的分界：续期（只动 `reviewAfter`）会是错的处置，因为条件本身是坏的。

**⑨ 修复方向与已否掉的备选。** 修复 = 把载体侧已有的那条排除**镜像到账本侧**：在同一趟载体解析里收集
「被标为 `kind:"goal-merge"` 的实体集合」，对窗口内 `taskId ∈ 该集合` 的原轮**不计入 `bad`**，但**必须在 stderr 逐条点名被排除的轮次**
（硬规则 3b：排除与缺失都进读数，⛔ 不静默吞掉），并对每条不满足出口的原轮逐条点名。其余守卫一律不动
（`readAllRecords`、覆盖守卫、活性守卫、恢复轮排除、120s 窗）。
**被否掉的备选**：① 用 `runId` 连接轮次与载体——实测窗口内 167 条原轮的 `runId` 在载体里命中 **0/167**（账本 `mfi-…` vs 载体 `gm-…`/任务 `mfi-…` 都不同），不可用；
② 用 `taskId` 前缀 `GOAL-` 判断——那是**命名约定**，不是写手写下的量，换一个 goal 命名方案就静默失效（硬规则 4 推论二同族）；③ 让 goal-merge 的 suite 步骤也写 `suite-incomplete`——检测器刻意把 goal-merge 排除出任务步骤链，改写手会把另一条路径并进来，超出本任务范围。
⛔ 本任务不动 `reviewAfter` / `kind` / Shape B 判定逻辑 / `skipKind` / 任何写手代码，不加永久豁免开关、不新增机制。

**⑩ 相关但越界（⛔ 不在本任务里修）。** 那 5 条 GOAL-927 原轮 `terminalFiles:0 / plannedFiles:1355`、
`single_phase_reason:"static-check-abort"` ⇒ goal 并入的 suite 在**静态阶段**就 abort、一个测试文件都没跑（且 2027-01-01T19:02:04.484Z
还有一条 `step-begin` `suite` 无对应 `step-end`）。若这现象成立，它是**另一个载体**（goal-merge 的 `suite` step）上的缺陷，
与「读数人群口径」是两件事。本任务只修读数；该现象如需处置应另行立案，⛔ 不要塞进本任务凑一次绿。

<!-- dedup-ref -->
**⑪ 去重与粒度。** 已按机制（不是症状关键词）查过 task store：`suite-incomplete` 相关的既有认领
`gap-instrument-decay-suite-incomplete-recovery-adjudications-expired`（done）、`gap-instrument-decay-suite-incomplete-condition-reads-rotated-segment-only`（done）、
`gap-instrument-decay-fan-in-step-trace-adjudications-expired` 与 `-20261227`（done）、`gap-instrument-decay-recovery-ladder-condition-blind-to-exhausted-exit`（done）
**全部是 done 且都不是本机制**（分别是「建立裁定」「修读取面轮转」「续期」「条件未建模某条写手出口」）；`task_list --status todo|ready|needs-human`
在本仓库对 `instrument-decay` / `suite-incomplete` / `mfi-GOAL` 三个词**均为 0 条** ⇒ 无在飞认领。`task-granularity-advice.ts`
对 `plugin/scripts/instrument-decay-check.ts` + `plugin/test/instrument-decay-check.test.mjs` 返回 `peers: []`、`mentions: []` ⇒ **无合并候选，单独立案**。

## AC

- [x] AC1（现状复现，机器面，**改动前**）主检出执行 `node --experimental-strip-types plugin/scripts/instrument-decay-check.ts --carrier fan-in-step-trace.jsonl --no-block --json`，断言 `ok === false`、`decayedCount === 1`、`decayed[0].group === "suite-incomplete"`、`decayed[0].kind === "rate-stopped"`、`count === 176`、`lastWrite === "2026-12-28T21:24:09.851Z"`、`detail` 匹配 `/condition command did not hold \(exit 1\)/`。贴 `decayed[]` 全文与 `totalRecords` / `freshest`。判据可假：条件修好后该条即离开 `decayed[]` 并进入 `adjudicated[]`。
- [x] AC2（失败分支定位：`bad > 0`，且逐条点名的是 goal 实体）从 `MANIFEST[0].adjudicated[]` **逐字**取出 `suite-incomplete.conditionCmd`（⛔ 不重写、不改写）并 `sh -c` 执行，断言 **exit 1**；断言 stderr **恰 5 行**、每行都匹配 `/^unrecorded window original round: task=GOAL-927 /`，并逐行贴出 `startedAt` / `end` / `notEvaluated`。断言 `notEvaluated` 取值集合 = `{"incomplete (1355/1355 missing)", "incomplete (1357/1357 missing)"}`。**这不等于「写手腐烂」**：AC3 是它的对照臂，⛔ 不得只凭本节就按写手收口。
- [x] AC3（人群不匹配的四个直接量，全部可重算）贴出并断言：(a) `.quay/fan-in-step-trace.jsonl` 中 `task === "GOAL-927"` 的记录共 278 条，且其中 `kind === "goal-merge"` 的步骤集合 ⊆ `{acquire-goal-lock, acquire-develop-lock, read-develop, worktree-add, merge, quay-snapshot, suite, build-dist}`；(b) 全历史 `step === "suite-incomplete"` 的 176 条里 `kind === "goal-merge"` 的为 **0** 条；(c) 窗口（`end > 2026-12-28T21:24:09.851Z`）内**原轮** 167 条，其中**任务链**（`taskId` 不以 `GOAL-` 起头）162 条、带 `incomplete `/`oom-killed ` 标记的 **0** 条；(d) 那 5 条未记账原轮的 `taskId`（`GOAL-927`）**全部**在「载体自己标了 `kind:"goal-merge"` 的实体集合」里（实读该集合 = `GOAL-030..036, GOAL-912, GOAL-927`，共 9 个）。⛔ 任一取反 ⇒ 止损：本任务改按写手腐烂重判，不得按口径修复收口。
- [x] AC4（对照臂，证明「缺席已解释」这句可证伪）用同一算法跑两臂并贴读数：① **现行条件** ⇒ `unrecorded = 5`、exit 1；② **same-key 排除**（跳过 `taskId` ∈ 上述 9 个 goal 实体的窗口原轮，其余一字不改）⇒ `unrecorded = 0`、exit 0。⛔ 若 ② 仍 exit 1 ⇒ 本任务的根因判断被推翻，停止修复并回报。判据可假：两臂读数相同即说明根因不在人群口径。
- [x] AC5（机制落点：条件命令 + reason 证据句）只改 `plugin/scripts/instrument-decay-check.ts` 两处：① `SUITE_INCOMPLETE_TRIGGER_CMD` 在同一趟载体解析里收集 goal 实体集合，对 `taskId ∈ 集合` 的窗口原轮**不计入 `bad`**，并**在 stderr 逐条点名**被排除的轮次（硬规则 3b：⛔ 不静默吞掉），其余守卫（`readAllRecords` / 覆盖 / 活性 / 恢复轮排除 / 120s 窗）逐字不动；② 把 `suite-incomplete` 的 `reason` 里已为假的冻结读数（「全历史 172 条」「末次写入 `2026-12-24T21:32:23.374Z`」「2026-12-27 实跑 exit 0」）换成**可重算形态**：点名写手行号、末次写入时刻、以「静默 vs 本组自身历史最大写入间隔」陈述判读，并写明「载体侧与账本侧同口径排除 `kind:"goal-merge"` 是承重的」。⛔ 不改 `reviewAfter` / `kind` / Shape B / `skipKind` / 任何写手代码。改后在仓库根跑新命令断言 **exit 0**，贴新命令全文、exit 码与耗时；并贴 `git diff` 证明改动面。
- [x] AC6（正 / 负控制，测试文件）在 `plugin/test/instrument-decay-check.test.mjs` 的 `suiteChainFixture` 上补三臂：① **正臂**——夹具里加一个 goal 实体（载体有 `kind:"goal-merge"` 记录）的原轮、`notEvaluated=incomplete (N/N missing)` 且载体无对应 `suite-incomplete` ⇒ `suite-incomplete` 仍 `state:"explained-absent"`、`condition.exitCode === 0`，且 stderr 点名该轮已是「排除」而非「缺失」；② **负臂 A**——把同一轮换成**任务链**实体（同 `taskId`、载体无记录）⇒ 本组回到 `decayed[]`、`condition.exitCode === 1`（同一 key 的排除没有把真腐烂弄瞎）；③ **负臂 B**——`kind:"goal-merge"` 记录被删掉后，同一 GOAL 轮次重又计入 `bad` ⇒ exit 1（排除依赖的是载体写下的量，不是命名）。既有正负控制（恢复轮排除、末次后未记录原轮、missing-ledger、empty-carrier、覆盖守卫）保持绿。执行 `node --test --test-reporter=tap plugin/test/instrument-decay-check.test.mjs`，贴 `# tests` / `# pass` / `# fail`（`fail` 必须为 0）。
- [x] AC7（生产复读 + 不是永久豁免）改后在主检出按墙钟重跑 AC1 命令，断言：① `suite-incomplete` 出现在 `adjudicated[]`，`state === "explained-absent"`、`kind === "conditional-on-input"`、`condition.exitCode === 0`；② `count` / `lastWrite` 与 AC1 **逐字相同**（`176` / `2026-12-28T21:24:09.851Z`；已裁定 ≠ 从读数消失）；③ `--now 2027-01-12T00:00:00.000Z`（`reviewAfter` `2027-01-11T00:00:00.000Z` 之后）重放同一份载体 ⇒ 本组回到 `decayed[]` 且 detail 点名该过期时刻 ⇒ 不是白名单。贴两次 `--json` 的相关字段与完整 `decayed[]`。⛔ 不得为凑 `decayedCount === 0` 去改其它分组的条目。
- [x] AC8（回归 / scoped 门）`bash scripts/test.sh --for-task gap-instrument-decay-suite-incomplete-condition-counts-goal-merge-rounds` 退出 0（先按脚本头注释处理 prebuilt `dist` 前置条件），贴 scoped 静态检查结果（含 `anti-drift-touches-check --merge-target develop` 的 OK）与该次 `plugin/test/instrument-decay-check.test.mjs` 的 tests / pass / fail 计数。

## DoD

- [x] 真实落地 = **生产载体上的读数翻转，且负控制仍 fail-closed**：主检出 `HEAD` 上跑检测器，`suite-incomplete` 以 `explained-absent` + `condition.exitCode === 0` 出现在 `adjudicated[]`，`count` / `lastWrite` 与立案读数逐字相同（176 / `2026-12-28T21:24:09.851Z`）；同一时刻 AC6 的**负臂 A**（任务链原轮未记账）仍然判 `decayed`。只有夹具绿、而生产载体读数没翻转 ⇒ 未完成（硬规则 4 推论三：夹具证明「能产出」，不证明「已产出」）。
- [x] 排除**可见**：stderr 逐条点名被排除的 goal 原轮，`--json` 里该排不表现为「缺失」；条件命令仍是只读、可证伪、单趟，⛔ 不引入缓存、豁免开关或第二次文件读。
- [x] 改动面收敛：`plugin/scripts/instrument-decay-check.ts` 只动 `SUITE_INCOMPLETE_TRIGGER_CMD` 与 `suite-incomplete` 的 `reason`；`reviewAfter` / `kind` / Shape B 判定逻辑 / `skipKind` / 任何写手代码（`worker-fan-in.ts`、`full-suite-runner.ts`）零 diff 行。贴 `git diff --stat` 与 `git diff`。
- [x] `bash scripts/test.sh --for-task gap-instrument-decay-suite-incomplete-condition-counts-goal-merge-rounds` 退出 0，`plugin/test/instrument-decay-check.test.mjs` 的 `# fail = 0`。
- [x] 本任务**不声称**修好了 goal-merge suite 在静态阶段 abort（`terminalFiles:0 / plannedFiles:1355`）——那是另一件事，若需处置应另行立案；本任务的完成不依赖它，也不得顺手改它。

## Dark Axis

该轴仍暗,理由:本任务只改常驻检测器一条条件命令的人群口径（同趟 Set 命中，不新增模块、不新增跨包依赖边）与其理由文本、测试，未改任何模块/包依赖结构，L_D/L_G 没有可比的数值读数。

## Evidence

**运行面**：生产载体 `/data/home/yale/work/quay/.quay/`；代码为分支 `task/gap-instrument-decay-suite-incomplete-condition-counts-goal-merge-rounds`
（已 merge develop `3f0509033b`）。`git diff --stat develop...HEAD` = `plugin/scripts/instrument-decay-check.ts` `+35/-10`、
`plugin/test/instrument-decay-check.test.mjs` `+80/-0` —— **只有这两个文件**；`worker-fan-in.ts` / `full-suite-runner.ts` diff 为空。

### AC1（改动前机器面复现，主检出 HEAD `7f91104015` 一侧即 develop 代码）

`node --experimental-strip-types plugin/scripts/instrument-decay-check.ts --carrier fan-in-step-trace.jsonl --no-block --json --now 2027-01-01T19:09:00.000Z`

```
ok=false evaluated=true totalRecords=55515 freshest=2027-01-02T02:12:44.756Z
decayedCount=1 adjudicatedCount=9
decayed[] = [{ group:"suite-incomplete", kind:"rate-stopped", count:176,
  lastWrite:"2026-12-28T21:24:09.851Z",
  detail:"condition command did not hold (exit 1) — the declared cause is gone; the absence is unexplained" }]
```

⚠️ **逐字差异（不隐瞒）**：`--now` 是**回放到立案时刻**才得到 `decayedCount === 1`。按**真实墙钟**（2027-01-02T10:12Z）
同一份旧代码读到 `decayedCount = 2`，第二条是 **`suite-never-started`**（`count:10`、`lastWrite` 同刻），其 detail 是
`adjudication expired at 2027-01-02T00:00:00.000Z — re-review it` —— 那是**它自己** `reviewAfter` 在今日零点到期，
与本任务无关，且 AC7 ⛔ 明令不得为凑 `decayedCount === 0` 去改其它分组条目。`suite-incomplete` 那一条的
`group/kind/count/lastWrite/detail` 五次运行（两次墙钟、两次回放、一次改后回放）**逐字一致**。
`totalRecords` 已随载体增长从立案的 55478 涨到 55515。

### AC2（`bad > 0`，逐条点名的是 goal 实体）

从 `MANIFEST[0].adjudicated[]` 逐字取出 `suite-incomplete.conditionCmd`（**未重写**，2196 bytes）在仓库根 `sh -c`：

```
exit=1   stdout=0 bytes   stderr=5 lines
unrecorded window original round: task=GOAL-927 startedAt=2027-01-01T17:11:33.796Z end=2027-01-01T17:11:59.216Z notEvaluated=incomplete (1355/1355 missing)
unrecorded window original round: task=GOAL-927 startedAt=2027-01-01T17:27:31.874Z end=2027-01-01T17:27:55.695Z notEvaluated=incomplete (1355/1355 missing)
unrecorded window original round: task=GOAL-927 startedAt=2027-01-01T18:04:33.953Z end=2027-01-01T18:04:57.800Z notEvaluated=incomplete (1357/1357 missing)
unrecorded window original round: task=GOAL-927 startedAt=2027-01-01T18:09:40.032Z end=2027-01-01T18:10:04.385Z notEvaluated=incomplete (1357/1357 missing)
unrecorded window original round: task=GOAL-927 startedAt=2027-01-01T18:14:07.994Z end=2027-01-01T18:14:32.013Z notEvaluated=incomplete (1357/1357 missing)
```

`notEvaluated` 取值集合 = `{"incomplete (1355/1355 missing)","incomplete (1357/1357 missing)"}`；
每行都匹配 `/^unrecorded window original round: task=GOAL-927 /`。**这是口径缺陷的证据，不是写手腐烂的证据**（AC3）。

### AC3（四个直接量）

```
(a) task==="GOAL-927" 记录 = 282（立案 278；载体此后继续增长），kind==="goal-merge" 的 step 集合 =
    ["acquire-develop-lock","acquire-goal-lock","build-dist","merge","quay-snapshot","read-develop","suite","worktree-add"]
    ⊆ 允许的 8 步 ⇒ true（零步落在集合外）
(b) 全历史 step==="suite-incomplete" = 176，其中 kind==="goal-merge" = 0          ✓
(c) 窗口(end > 2026-12-28T21:24:09.851Z) 原轮 = 172（立案 167），任务链 = 162 ✓，任务链带 incomplete/oom 标记 = 0 ✓
    GOAL-* 原轮 = 10（立案 5），其中带标记 = 5，taskId 全为 GOAL-927
(d) 载体自行标 kind==="goal-merge" 的实体集合 = 9 个：
    ["GOAL-030","GOAL-031","GOAL-032","GOAL-033","GOAL-034","GOAL-035","GOAL-036","GOAL-912","GOAL-927"]
    5 条未记账原轮的 taskId（GOAL-927）全部 ∈ 该集合 ⇒ true                    ✓
```

⚠️ **逐字差异（不隐瞒）**：(a) 282≠278、(c) 172≠167，都是**加载体是 append-only 且立案后又写了新行**造成的原始条数增长；
**承重的子断言全部逐字成立**：goal-merge 步骤集合仍是同样 8 步（无集合外步骤）、任务链仍 **162**、任务链带标记仍 **0**、
`suite-incomplete` 里 goal-merge 仍 **0/176**、实体集合仍是那 **9** 个且 `GOAL-927` 在集合内。⛔ 无任何一条取反 ⇒ 不触发止损。

### AC4（对照臂）

```
arm① current condition      -> bad/unrecorded = 5  => exit 1
arm② same-key exclusion     -> excluded = 5, bad/unrecorded = 0  => exit 0
    [arm2] goal-merge entity set size=9 excluded=5 bad=0
```

arm② 只加一条 `taskId ∈ 9 个 goal 实体 ⇒ 跳过`，其余一字不改 ⇒ 证明「缺席已解释」不是散文，是可证伪的对照。

### AC5（机制落点与改后实跑）

`git diff develop...HEAD --stat`：`instrument-decay-check.ts +35/-10`、`instrument-decay-check.test.mjs +80/-0`。
脚本内**只**动两处：`SUITE_INCOMPLETE_TRIGGER_CMD`（载体解析同趟收集 `G` 集合并跳过 `taskId ∈ G` 的窗口原轮，
逐条 `console.error("excluded window original round: … (… - excluded, not missing)")`）与 `suite-incomplete` 的 `reason`。
`reviewAfter` / `kind` / `shapeB` / `skipKind` / 写手零 diff（`git diff develop...HEAD -- plugin/scripts/worker-fan-in.ts plugin/scripts/full-suite-runner.ts` 为空）。

改动后的条件命令（生产载体、仓库根）：

```
exit=0   wallMs=3260 (单次)  /  连测 3 次 3086 / 3142 / 3181 ms
stderr（5 条，全部是「排除」判词，不是「缺失」）：
excluded window original round: task=GOAL-927 startedAt=2027-01-01T17:11:33.796Z end=2027-01-01T17:11:59.216Z notEvaluated=incomplete (1355/1355 missing) (the carrier marks this entity kind=goal-merge, which structurally never writes this group - excluded, not missing)
… 其余 4 条同形 …
```

⏱ 与加排除前逐次对照：旧命令 3112 / 3081 / 3118 ms vs 新命令 3086 / 3142 / 3181 ms ⇒ **无可测差异**（成本由 14MB 载体 +
12MB 账本决定）；排除是同趟 `Set` 命中，**无第二次文件读、无缓存、无豁免开关**。旧 DoD 写「亚秒级」已经不准（实测 ≈3.1s，
立案前即如此），本次按实测记录，不为凑措辞去改。

**负控制（证明改动不是空转）**：把正臂夹具（载体有 `kind:"goal-merge"`、账本有一条 GOAL 原轮 incomplete）两臂对跑：

```
OLD command -> exit 1 : unrecorded window original round: task=GOAL-FIX … notEvaluated=incomplete (1355/1355 missing)
NEW command -> exit 0 : excluded window original round: task=GOAL-FIX … - excluded, not missing
```

⇒ 夹具对旧代码**红**、对新代码**绿**，测试不会通过在一个「两种代码都绿」的空判据上。

### AC6（正 / 负臂，测试）

```
$ node --test --test-reporter=tap plugin/test/instrument-decay-check.test.mjs
# tests 112   # pass 112   # fail 0
```

新增三臂：**正臂 ⑩**（`goalRound:"excluded"` ⇒ `rateStoppedGroups=[]`、`state:"explained-absent"`、`condition.exitCode 0`，
stderr 命中 `excluded window original round: task=GOAL-FIX` 且 **不**命中 `unrecorded window original round`）；
**负臂 A ⑪**（`goalRound:"task-chain"`：同一轮换任务链实体、**保留** goal-merge 记录使排除集合非空 ⇒ `["suite-incomplete"]`、
exit 1，证明排除没把真腐烂弄瞎）；**负臂 B ⑫**（`goalRound:"no-kind-record"`：**删掉** `kind:"goal-merge"` 记录、保留 `GOAL-` 起头 taskId
⇒ `["suite-incomplete"]`、exit 1，证明排除读的是载体写下的 `kind` 而非命名）。既有正负控制全绿。

### AC7（生产复读 + 不是永久豁免）

**① ② 改后墙钟复读**（同一份生产载体，改后代码）：

```
ok=false totalRecords=55515 freshest=2027-01-02T02:12:44.756Z decayedCount=1 adjudicatedCount=9
adjudicated suite-incomplete = { group:"suite-incomplete", kind:"conditional-on-input", state:"explained-absent",
  count:176, lastWrite:"2026-12-28T21:24:09.851Z", reviewAfter:"2027-01-11T00:00:00.000Z",
  condition:{ exitCode:0, error:"excluded window original round: task=GOAL-927 … (the carrier marks this entity kind=goal-merge…" } }
```

`count` / `lastWrite` 与 AC1 **逐字相同**（176 / `2026-12-28T21:24:09.851Z`）⇒ 已裁定 ≠ 从读数消失。
此刻 `decayed[]` 仍剩 1 条 `suite-never-started`（它自己的 `reviewAfter` 2027-01-02T00:00:00Z 今日到期），
⛔ 按 AC7 明令**未**改动它。

**③ 不是白名单**（`--now 2027-01-12T00:00:00.000Z`，越过 `reviewAfter` 2027-01-11T00:00:00.000Z）：

```
decayedCount=10 adjudicatedCount=0
suite-incomplete -> decayed : { kind:"rate-stopped", count:176, lastWrite:"2026-12-28T21:24:09.851Z",
  detail:"adjudication expired at 2027-01-11T00:00:00.000Z — re-review it (an adjudication is not a permanent exemption)" }
```

⇒ 到期即回 `decayed[]` 并点名该日期，没有引入永久豁免。

### AC8（回归 / scoped 门）

```
$ bash scripts/test.sh --for-task gap-instrument-decay-suite-incomplete-condition-counts-goal-merge-rounds --allow-thin
SCOPED GATE EXIT=0
ℹ tests 112   ℹ pass 112   ℹ fail 0
=== RESULT: COMPATIBLE (exit 0) ===
PASS: delta bare-filename scan base=develop@3f050903 changed=3(committed=2 untracked=1) scanned=2 refs=0 extra=2 — no delta reference is in the dead set
PASS: no checked-in-tree writes: 735 write-verb call(s) … 0 inside the tree
PASS: no new task-file bypass — 47 hit(s), all within the allowlist
$ node --no-warnings --experimental-strip-types plugin/scripts/anti-drift-touches-check.ts --task … --worktree … --merge-target develop
ANTI-DRIFT OK: task gap-instrument-decay-suite-incomplete-condition-counts-goal-merge-rounds — 2 actual file(s), all within declared Touches (3 glob(s))
$ node --no-warnings --experimental-strip-types plugin/scripts/registry-bare-filename-scan.ts --check --root <worktree>
PASS: bare-filename scan found 11 referenced script(s) + 1121 extra-kind ref(s); none in dead set (after=15)   exit=0
```

**前置条件说明（exit 3 两次并非测试红）**：本 worktree 首跑 `PREBUILT_DIST_MISSING`（`packages/*/dist` 未构建），
按脚本头注释给的命令建 `packages/quay/dist` + `packages/quay-native/dist` 后又报 `PREBUILT_DIST_STALE`（`plugin/vendor/**`
的 bundle 早于 `.ts` 源），再跑 `bash plugin/scripts/sync-vendor.sh --sync-dist` 后 scoped 门 exit 0。
`dist` 与 vendor bundle 均为 gitignored 产物，不进提交。

## Touches

- `plugin/scripts/instrument-decay-check.ts` — `SUITE_INCOMPLETE_TRIGGER_CMD` 的账本侧 goal-merge 排除 + `suite-incomplete` 的 `reason` 证据句改写（唯一机制落点）
- `plugin/test/instrument-decay-check.test.mjs` — `suiteChainFixture` 补正臂 / 负臂 A / 负臂 B
- `tasks/gap-instrument-decay-suite-incomplete-condition-counts-goal-merge-rounds.md` — 自 touch（本任务自身的状态翻转）
