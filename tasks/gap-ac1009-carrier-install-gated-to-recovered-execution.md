---
id: gap-ac1009-carrier-install-gated-to-recovered-execution
title: 生产载体只能由「续跑执行」安装：普通 run 不得覆盖 .quay/report-goal-920.json（AC-1009 载体安装权）
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-920
goal_ac: AC-1009
---
## Proposal

**缺口读数（2026-12-22 本轮实测，仓库根 `/data/home/yale/work/quay`）**

```
$ node -e "<goals/AC-1009-*.md 的 criterion 原文>"
UNMET: run rep-20261221T174022Z-1e449d has no recovery record — a plain succeeded run does not show a run can be recovered
exit=1
```

**载体为什么指向一个普通 run**：`.quay/report-goal-920.json` 的 `runId` 是**最后一个 succeeded run**——`packages/quay/src/report/report-service.ts:770-771` 的写相（`buildGoalCarrier(...)` → `writeGoalCarrier(root, carrier)`）对**任何一次**执行都无条件安装载体；`writeGoalCarrier`（`:1491`）自己的注释写着「ONE writer: the report service's write phase」。于是只要**任何**不是「中断→续跑」形状的执行在同一个 root 上成功，载体就被换成一个无 `recovery` 的 run。

**本 workspace 的两次真实漂移（读数逐字）**

| 时刻 | runId | 形状 | 后果 |
|---|---|---|---|
| 2026-12-21T15:05:26Z | `rep-20261221T150526Z-9937f0` | 手工 model run（`execution=detached`、`recovery=null`、`refreshIntervalMinutes=null`、全 phase `attempt=1`） | 16:31 的 meta-driver divergences 已把它读成 AC-1009 红 |
| 2026-12-21T17:40:22Z | `rep-20261221T174022Z-1e449d` | 某验证轮的 deterministic refresh（`execution=inline`、`recovery=null`、`refreshIntervalMinutes=null`、全 phase `attempt=1`、`executionAttempts=2`＝单一执行的正常值，不是「跑了两次」） | 本轮 AC-1009 读红 |

两次之间，周期例程的续跑轮曾把判据转绿：`rep-20261221T161101Z-dec332`（`recovery={state:"recovered",attempts:3,resumedFromPhase:"map"}`、`refreshIntervalMinutes=720`、`phase=succeeded`、map `attempt=2`）。**即判据在「例程轮绿 → 任一普通 run 红」之间来回 flap。**

**本 workspace run 普查（`.quay/reports/runs/*/run.json` 全量）**：`succeeded=15`，其中带 `recovery` 的 `6`，**普通（无 recovery）`9`**；最新两个普通 succeeded run 就是上表两次漂移。

**为什么早先的修复没有站住**：`gap-ac1009-report-run-recovery-production-carrier`（done）做的是「让**周期例程**变成两段执行 + 执行器在 `phase:"running"` 进入时写 `recovery`」，这条今天仍然成立（dec332 就是证据）。但它**没有、也没有声称**改变载体的**安装权**：写相仍对每一次 succeeded 执行安装载体。于是「续跑成为常态路径」只覆盖了生产者自己那一轮，覆盖不到**同一 root 上的其它真实写入者**（手工 model run、验证轮的 deterministic drill、MCP/Web UI 触发）。判据要求的是**载体所指的那一份 run** 带 recovery，这要求**谁有权安装载体**被约束——这就是缺的那一半。

**为什么不是「再跑一次例程就绿」**：跑一次例程确实能把载体换成续跑 run（AC-1009 立刻绿），但下一次任何普通 run 成功即再红——这就是本任务必须落地**闸门**而不是一次演练的理由。AC-1009 的 `expect` 明确把「普通 succeeded run（无 recovery 记录）」列为 exit 1，因此「载体由普通 run 持有」在判据语义下就是失败态，不是可容忍的抖动。

<!-- dedup-ref --> **兄弟交互（本任务不改任何判据，只登记）**
- AC-991（载体必须声明可用 `refreshIntervalMinutes`）：**同一个漂移**把它红掉（16:31 divergence 原文 `report carrier declares no usable refreshIntervalMinutes (null)`）；本任务落地后由续跑轮安装的载体恒带 720，该红随同一次修复消失。
- AC-989 / AC-1006 / AC-1030：载体仍是「一份真实 succeeded run 的投影」，`runId` 与它的 manifest 仍自洽 ⇒ 不回归（DoD 要求逐一复跑）。
- `gap-goal920-production-model-latest-carrier`（已 done）：AC5 的 model 臂要求该轮载体回读 `delivery.latestPointer:true`：闸门上线后**手工 model run 不能再安装载体**，该臂改由**续跑形状的 model run** 取（`--execute-run` + checkpoint env 后再 `--resume`，两条命令见 AC5），⛔ 不得靠放宽闸门——本任务 AC5 已给出该形状的 seam 见证（`latestPointer:true`）。
- `gap-ac1007-carrier-runid-vs-latest-ruling`（needs-human）记录的 `validate runId == carrier.runId` 恒等冲突方向不同（R1 已在另案退休该句）；本任务不碰 `goals/*.md`。

<!-- dedup-ref --> **去重与粒度**
- 机制去重：`grep -rl '^goal_ac: AC-1009' tasks/*.md` ⇒ 1（`gap-ac1009-report-run-recovery-production-carrier`，**done**）。按规则 done 不构成重复，它正是「早先修复没站住」的证据。
- 机制关键词去重：`writeGoalCarrier` /「载体被普通 run 覆盖」在 todo/ready/needs-human 集合中 ⇒ 0 命中。
- `task-granularity-advice.ts --touches packages/quay/src/report/report-service.ts --touches plugin/test/goal920-carrier-install-gate.test.mjs --json` ⇒ `peers:[gap-routine-architecture-analysis-god-package-report-entity-dense-god-file]`（ready，god-file 结构分析），机制不同，保持独立。

## Plan

**P1 闸门（`packages/quay/src/report/report-service.ts`，唯一写点 `:770-771`）**
- 判据取**盘上 fact**：写相安装载体前读本次执行的 run manifest 的 `recovery`（该字段只由「进入时 `phase==="running"`」的续跑写入，⛔ 不从 options/caller 旗标推导）。
- `recovery` 为 null ⇒ **不写**载体（旧载体原样保留，⛔ 不删、不写 null、不写半份），并在 run manifest 记具名读数 `goalCarrier: {state:"skipped", reason:"…(the production carrier is installed only by an execution that resumed an interrupted run)"}`；write 相 note 里同样带该 reason（硬规则 3b：跳过必须留痕，不能与「写了」同形）。
- `recovery` 非 null ⇒ 照旧安装，并在 manifest 记 `goalCarrier: {state:"installed", reason:null}`（两态 + 缺键=未记录，⛔ 不是 boolean）。
- 三态走 `report-run-store.ts` 的读法（缺键 = 未记录，⛔ 不折成 skipped）。

**P2 见证（新文件 `plugin/test/goal920-carrier-install-gate.test.mjs`，三个具名顶层 test）**
- `plain-run-does-not-install-the-production-carrier`：临时 workspace 预置一份哨兵载体（记 sha256）→ 跑一次**无中断**的 prepare+execute → 断言 (a) 载体 sha256 逐字节不变、(b) run manifest `goalCarrier.state==="skipped"` 且 reason 非空、(c) run 自身 `succeeded` 且 `recovery===null`。
- `recovered-run-installs-the-production-carrier`：prepare 后在**子进程**里以 `QUAY_REPORT_CHECKPOINT_PHASE=map` 执行到检查点并退出 → `resumeReportRun` 跑到 `succeeded` → 断言载体被写、`carrier.runId===runId`、`run.recovery.state==="recovered"`、`Number.isInteger(attempts)&&attempts>=2`、`resumedFromPhase` 非空、`phases.some(p=>p.attempt>=2)`。
- `install-gate-is-not-a-caller-flag`：反复执行**未中断**的 run（可变的是调用参数，如 `refreshIntervalMinutes`）⇒ 载体始终不变，证明闸门不是「调用者说自己是谁」。
- 三臂必须**先对未改代码跑一次并贴红读数**（能取假的证据），改后转绿。

**P3 兄弟面适配**：`plugin/test/goal920-report-carrier.test.mjs`、`plugin/test/report-refresh-routine.test.mjs` 中依赖「普通 run 装载体」的构造改为 (a) 直接 `buildGoalCarrier`+`writeGoalCarrier`（导出函数，不属于执行闸门）或 (b) 续跑形状；⛔ 不得为了让它们绿而放宽 P2 的臂。（执行时按硬规则 5b 追加发现的两个同族面：`plugin/test/goal920-report-stale-namespace.test.mjs`、`plugin/test/report-state-vocabulary.test.mjs`，同一改法。）

**P4 生产证据**：见 AC3/AC4/AC5。证据落 `.quay/ac1009-carrier-gate/`（gitignored 运行时目录）。

## AC

- [x] AC1｜闸门两态可证伪（机制臂）：`plugin/test/goal920-carrier-install-gate.test.mjs` 三个具名顶层 test（`plain-run-does-not-install-the-production-carrier` / `recovered-run-installs-the-production-carrier` / `install-gate-is-not-a-caller-flag`）全绿；且把这三臂**在未改代码上跑一次**的 exit 1 读数贴进 Evidence（证明臂能取假，不是恒真断言）。普通 run 臂的断言必须包含**预置载体 sha256 前后相等**（⛔ 不得只断言「文件不存在」）。
- [x] AC2｜判据位置可复核（硬规则 2：按位置）：贴 `file:line` 原文各一行——`report-service.ts` 的 `buildGoalCarrier(` 调用行、`writeGoalCarrier(` 写点行、闸门读取 `run.recovery` 的那一行、以及 skip 写进 manifest 的那一行；并说明该判据为什么**不可能**由调用者参数伪造（引用 `executeReportRun` 里 `resuming = run.phase === "running"` 那一行的位置）。
- [x] AC3｜生产载体由续跑轮安装且 AC-1009 exit 0：在仓库根 `/data/home/yale/work/quay` 用**分支代码**跑一次周期例程（`QUAY_PLUGIN_ROOT=<worktree>/plugin node --experimental-strip-types plugin/scripts/report-refresh-routine.ts --root /data/home/yale/work/quay --json`），exit 0；随后 `.quay/report-goal-920.json` 的 `runId` 指向的 `run.json` 满足 `phase=succeeded` + `recovery.state=recovered` + `attempts>=2` + `resumedFromPhase` 非空 + 某 phase `attempt>=2` + `refreshIntervalMinutes=720`；再**从 `goals/AC-1009-*.md` 的 `criterion` 字段逐字取值**（⛔ 不手抄）执行，exit 0。三者原文贴出。
- [x] AC4｜漂移负控制（本轮真正失败的那条）：在 AC3 之后，对**同一真实 root** 跑一次**普通（无中断）deterministic run**（即 `rep-20261221T174022Z-1e449d` 的形状：inline、不 checkpoint、不带 cadence），断言并贴出：(a) `.quay/report-goal-920.json` 的 `sha256` 与 `runId` 前后**完全相同**；(b) 该判据仍 exit 0；(c) 该普通 run 的 manifest 里 `goalCarrier.state==="skipped"` 且 reason 具名。⛔ 这三条缺一不可——只贴 (b) 不算，因为「没人再覆盖它」才是本任务与上一次修复的差别。
- [x] AC5｜兄弟面不回归 + model 臂仍可取：在同一载体上，AC-989 与 AC-991 的 criterion 逐字取值执行均 exit 0（AC-991 本轮因同一漂移读 exit 1，需贴**改前红、改后绿**两条读数）；并给出「续跑形状 model run」的两条真实命令（`report run --execute-run <id>` 带 `QUAY_REPORT_CHECKPOINT_PHASE=map` → `report run --resume <id>`，含 `--model` 的取法），再贴一条**seam/假模型**见证说明该形状安装的载体在 model 轮上会读 `delivery.latestPointer:true`（⛔ 本条不要求跑真实的千万 token model 轮；那是 `gap-goal920-production-model-latest-carrier` AC5 的取证）。

## DoD

**真实落地 = 生产载体由一次真实续跑执行安装，且在**一次真实的普通 run 成功之后**仍未被替换（可复算的两条读数），不是「跑一次例程变绿」。**

- [x] 1. 闸门在唯一写点生效，`goalCarrier` 两态（installed/skipped）写进 run manifest 并可被 `report status --json` 读出；缺键读作「未记录」，不折成 skipped。
- [x] 2. 见证在同一泳道内真实执行：贴 `bash scripts/test.sh --for-task gap-ac1009-carrier-install-gated-to-recovered-execution --allow-thin` 的 exit code 与 `+ plugin/test/goal920-carrier-install-gate.test.mjs` 在选择器清单里的运行行（⛔ 只贴本地 `node --test` 单跑）。
- [x] 3. AC3 的生产载体 + AC4 的漂移负控制读数（sha256 与 runId 前后相同 + 判据仍 exit 0 + skipped 具名）落 `.quay/ac1009-carrier-gate/`，可被下一轮原样复算。
- [x] 4. ⛔ 不改 `goals/*.md` 的任何 criterion/expect，不 tick 任何 goal/AC 状态；兄弟判据（AC-989/AC-991/AC-1006/AC-1030）在同一载体上复跑并贴读数。
- [x] 5. ADR-007 暗轴：写一行 `该轴仍暗,理由:…`，说明本轮是否新增跨包依赖（预期：改动限于 `packages/quay/src/report/*` 与 `plugin/test/*`，无新增 import）。
- 该轴仍暗,理由:改动只在 `packages/quay/src/report/{report-service,report-run-store}.ts` 与 `plugin/test/*`；闸门用到的 `readRun`/`RunRecovery`/`writeRun` 全是 `report-run-store.ts` 既有导出（该模块本就被 service 导入），测试新增的 `buildGoalCarrier`/`writeGoalCarrier`/`verifyClaims` 也是既有导出，无新增跨包 import ⇒ L_D/L_G 无新增边，故未跑 archguard 数值读数。

## Evidence

（立题读数保留；实现与取证由执行者补齐于下方「实现取证」。）

- 判据红读数（2026-12-22，仓库根，criterion 原文）：`UNMET: run rep-20261221T174022Z-1e449d has no recovery record — a plain succeeded run does not show a run can be recovered` / `exit=1`。
- 载体与被指 run：`.quay/report-goal-920.json` `runId=rep-20261221T174022Z-1e449d`、`generatedAt=2026-12-21T17:40:27.930Z`、`refreshIntervalMinutes=null`；其 `run.json` `phase=succeeded`、`execution=inline`、`recovery=null`、`executionAttempts=2`、`executorPid=null`、`phases` 七相 × `attempt=1` 且 `started/completed` 成对。
- run 普查：`succeeded=15`（带 recovery 6 / 普通 9），最新两个普通 succeeded run = `rep-20261221T174022Z-1e449d`（17:40）与 `rep-20261221T150526Z-9937f0`（15:05）。
- 上一次绿：`rep-20261221T161101Z-dec332`（`recovery={state:"recovered",attempts:3,resumedFromPhase:"map"}`、`refreshIntervalMinutes=720`）。
- 写点：`packages/quay/src/report/report-service.ts:770`（`buildGoalCarrier(`）、`:771`（`writeGoalCarrier(root, carrier)`）、`:1491`（`writeGoalCarrier` 定义，注释 `ONE writer: the report service's write phase`）。
- AC-991 同源红：`gap-meta-ac-1004-goal-920` 记录的 2026-12-21T16:31:32Z divergences 原文 `{"id":"AC-991","status":"achieved","verdict":"fail","reason":"… report carrier declares no usable refreshIntervalMinutes (null): a one-shot carrier is indistinguishable from a live one"}`；同一份 divergences 也记录了 AC-1009 对 `9937f0` 的红。
- 漂移来源（位置证据）：`rep-20261221T174022Z-1e449d` 是 `.quay/anchor.log` 里 `gap-goal920-production-model-latest-carrier` 验证轮的 AC4 deterministic refresh（「deterministic refresh `rep-20261221T174022Z-1e449d` left `latest.json` byte-identical」）；`9937f0` 是该任务的 model 生产 run。

### 实现取证（2026-12-22，执行者；读数为逐字粘贴，证据目录 `/data/home/yale/work/quay/.quay/ac1009-carrier-gate/`）

**AC1 — 三臂改前红、改后绿（能取假）**
- 改后（分支代码，`node --test plugin/test/goal920-carrier-install-gate.test.mjs`）：`ℹ tests 3 / ℹ pass 3 / ℹ fail 0`，逐行 `✔ plain-run-does-not-install-the-production-carrier`、`✔ recovered-run-installs-the-production-carrier`、`✔ install-gate-is-not-a-caller-flag`（`ac1-post-change-green.txt`）。
- 改前（同一测试文件拷进独立 worktree 的未改代码 `f7b9e59f9`，provision 后运行）：`ℹ tests 3 / ℹ pass 0 / ℹ fail 3`，`EXIT=1`；三条断言读数逐字：
  - `plain-run`：`actual: '1f135eb39543a4adf83b7f7517ec3e16a424416541ad9bf0bb3bfd74cc01285a'` vs `expected: '7355348fce2db7c3ab449dd20b241d997ad749f877a2daab68d624de983f4c8c'` ⇒ 旧代码把哨兵载体**覆盖**了；
  - `recovered-run`：`AssertionError: the manifest must record the install — got undefined`；
  - `not-a-caller-flag`：`run rep-20260101T000300Z-flag01 (refreshIntervalMinutes=undefined) must NOT install the carrier`，`actual: 'b699151b5939cde407b0905ae16838b36e02edd812d0adc4ea0ebe661dd94227'`（`ac1-pre-change-red.txt`）。
- 普通 run 臂断言的是**预置载体的 sha256 前后相等**（`assert.equal(sha256(carrierFile(root)), sentinel.sha, …)`），不是「文件不存在」；同一臂还把 `goalCarrier` 从 manifest 删掉后断言 `buildRunStatus(...).goalCarrier.state === "not-recorded"`。

**AC2 — 判据位置（`file:line` 原文，`ac2-citations.txt`）**
```
packages/quay/src/report/report-service.ts:807    const carrier = buildGoalCarrier({ root, snapshot, report, coverage: built.coverage, verification, verifiedItems: allItems.length, refreshIntervalMinutes: options.refreshIntervalMinutes ?? run.refreshIntervalMinutes ?? null, now });
packages/quay/src/report/report-service.ts:808    writeGoalCarrier(root, carrier);
packages/quay/src/report/report-service.ts:789    const carrierGateRead = readRun(root, run.runId);
packages/quay/src/report/report-service.ts:790    const recoveryOnDisk: RunRecovery | null = carrierGateRead.state === "ok" ? carrierGateRead.run?.recovery ?? null : null;
packages/quay/src/report/report-service.ts:800      run.goalCarrier = { state: "skipped", reason: carrierGateReason };
packages/quay/src/report/report-service.ts:809        run.goalCarrier = { state: "installed", reason: null };
packages/quay/src/report/report-service.ts:320  export const CARRIER_INSTALL_GATE_REASON =
packages/quay/src/report/report-run-store.ts:267  goalCarrier?: { state: GoalCarrierInstallState; reason: string | null };
packages/quay/src/report/report-run-store.ts:1215    goalCarrier: run.goalCarrier ?? {
packages/quay/src/report/report-run-store.ts:1216      state: "not-recorded",
```
**为什么调用者不可能伪造**：`run.recovery` 只在 `packages/quay/src/report/report-service.ts:384  const resuming = run.phase === "running";` 这一分支（`:381-389`）里被赋值，而 `ExecuteRunOptions` 没有、也不接受任何 `recovery` 字段；闸门读的是 `:789` 从盘上**重读**的 manifest（`:790`），不是本进程的内存意图或 options。`carrierGateRead.state !== "ok"`（读不懂）时同样不安装，且 reason 里点名「this run's manifest could not be re-read」——「没查成」与「查过且未续跑」不同形（硬规则 3b）。`goalCarrier` 第三态 `failed`（写抛异常）也独立于 `skipped`。

**AC3 — 生产载体由续跑轮安装（`ac3-*.txt/json`）**
- 命令（分支代码，`QUAY_PLUGIN_ROOT=<worktree>/plugin`；先按 `ac3-carrier-backup-before-absent-drill.json` 备份并把载体移开、把 routine 自己的 `report-refresh` interval 戳清零，使本轮**真的执行**而不是读 `current`——⛔ 未改任何判据、未改产物内容）：
  `QUAY_PLUGIN_ROOT=$WT/plugin node --no-warnings --experimental-strip-types $WT/plugin/scripts/report-refresh-routine.ts --root /data/home/yale/work/quay --json` ⇒ `EXIT=0`，Fact 原文 `{"action":"refreshed","outcome":"ran-with-clusters","state":"verified","runId":"rep-20261221T190647Z-4b8405","refreshIntervalMinutes":720,"evaluated":true,"tasksScanned":3712,"sections":12744}`。
- 载体与被指 run（`ac3-carrier-and-run-shape.json`）：`carrier={runId:"rep-20261221T190647Z-4b8405",generatedAt:"2026-12-21T19:06:53.897Z",refreshIntervalMinutes:720,evaluated:true}`；`run={phase:"succeeded",execution:"inline",recovery:{state:"recovered",attempts:3,resumedFromPhase:"map",recoveredAt:"2026-12-21T19:06:48.829Z",interruptedAt:"2026-12-21T19:06:48.787Z"},refreshIntervalMinutes:720,goalCarrier:{state:"installed",reason:null},phaseAttempts2:["map#2","map#2"]}`。
- 判据（从 `goals/AC-1009-*.md` 的 `criterion` 字段逐字取值执行）⇒ `exit=0`，stdout `{"runId":"rep-20261221T190647Z-4b8405","recovery":{"state":"recovered","attempts":3,"resumedFromPhase":"map",…}}`。

**AC4 — 漂移负控制（`ac4-*.txt/json`）**
- 普通 run（同一真实 root，分支代码，inline、不 checkpoint、不带 cadence）：`node --experimental-strip-types $WT/packages/quay/bin/quay.ts report run --root /data/home/yale/work/quay --json` ⇒ `EXIT=0`，run `rep-20261221T190717Z-7ae1b0`、`phase:succeeded`、`execution:inline`、`durationMs:3812`。
- (a) 前后完全相同：`{"runId":"rep-20261221T190647Z-4b8405","generatedAt":"2026-12-21T19:06:53.897Z","sha":"e3896ef3c08ae4da3e895d21159e723debd6e4f2c402f3e62779882832d37511"}` **before === after**（`cmp` 判定 `SAME runId+generatedAt+sha256`）。
- (b) 该判据仍 `exit=0`（AC-1009，改后复跑）。
- (c) 该普通 run 的 manifest：`{"runId":"rep-20261221T190717Z-7ae1b0","phase":"succeeded","execution":"inline","recovery":null,"executionAttempts":2,"refreshIntervalMinutes":null,"goalCarrier":{"state":"skipped","reason":"the production carrier is installed only by an execution that resumed an interrupted run (this run's manifest carries recovery:null)"},"allPhasesAttempt1":true}`——即 `rep-20261221T174022Z-1e449d` 的同一形状，但载体**没被它换掉**。

**AC5 — 兄弟面 + model 臂（`ac5-*.txt/json`）**
- 同一载体上逐字取值执行：AC-989 `exit=0`（`"allTasks":true,"fullHistory":true,"citationsValidated":true,"citationsChecked":39394,"citationsInvalid":0`）、AC-991 `exit=0`（`{"ageMinutes":1.1,"intervalMinutes":720}`）、AC-1006 `exit=0`（`{"states":{"failure":"none","cancellation":"none","usage":"estimate-only","deferred":"listed"}}`）、AC-1030 `exit=0`（`{"ok":true,…}`）。
- AC-991 **改前红**（同一判据，对「普通 run 的投影」执行——在临时 workspace 用生产投影原语复现旧写相的产物：plain run + `refreshIntervalMinutes:null`，`ac5-ac991-prefix-carrier.json`）：`exit=1`，stderr `report carrier declares no usable refreshIntervalMinutes (null): a one-shot carrier is indistinguishable from a live one`（与 16:31 生产 divergences 同一句）；**改后绿** `exit=0`。
- 续跑形状 model run 的两条真实命令（`ac5-recovered-model-run-commands.txt`）：
  1) `QUAY_REPORT_CHECKPOINT_PHASE=map node --experimental-strip-types packages/quay/bin/quay.ts report run --model <model-namespace> --root <repo root> --json`（prepare + 执行到 map 起点即停，manifest 留 `phase:"running"` + dangling `map#1`，打印 runId）；
  2) `node --experimental-strip-types packages/quay/bin/quay.ts report run --resume <runId> --root <repo root> --refresh-interval-minutes 720 --json`（恢复入口终结该 run，其 write 相是唯一可安装载体的地方）。
- seam/假模型见证（`ac5-recovered-model-witness.json`，`report-model-replay.mjs` 的 replay host，非真实千万 token 轮）：该续跑形状 model run ⇒ `resumeOutcome:"resumed"`、`recovery:{state:"recovered",attempts:3,resumedFromPhase:"map"}`、`goalCarrier:{state:"installed",reason:null}`、`carrier.evaluated:true`、**`latestPointer:true`**、`delivery:{cli:true,mcp:true,webUi:true}`、`modelSynthesisSource:"model"`、`modelCalls:2`。

**DoD 1 — 两态 + 未记录（`goalCarrier` 可被 `report status --json` 读出）**
- `report status <run> --json` 对普通 run 读出 `"goalCarrier":{"state":"skipped","reason":"the production carrier is installed only by an execution that resumed an interrupted run (this run's manifest carries recovery:null)"}`；恢复 run 读出 `{"state":"installed","reason":null}`；删掉该键的 manifest 读出 `{"state":"not-recorded","reason":"this manifest carries no goalCarrier verdict (it was written before the install gate existed)…"}`（测试臂断言，未折成 skipped）。

**DoD 2 — 同一泳道（scoped gate，不是本机单跑）**
- 最终树的读数（= 本任务分支 HEAD，含 develop 合并与上面这份任务体）：`bash <worktree>/scripts/test.sh --for-task gap-ac1009-carrier-install-gated-to-recovered-execution --allow-thin` ⇒ `EXIT=0`；选择器清单第 350 行 `  + plugin/test/goal920-carrier-install-gate.test.mjs`（同一行的运行行见下条）；`ℹ tests 118 / ℹ pass 118 / ℹ fail 0`（日志 `ac2-scoped-gate-final-tree.log`）。
- 合并前的同一条命令（树里还没有合并 develop 的任务体）：`EXIT=0`，`ℹ tests 106 / ℹ pass 106 / ℹ fail 0`，三臂运行行 `✔ plain-run-does-not-install-the-production-carrier (49.99ms)`、`✔ recovered-run-installs-the-production-carrier (190.65ms)`、`✔ install-gate-is-not-a-caller-flag (50.04ms)`。
- `worker-driver.ts --verify-run`：`{"exitCode":0,"classification":"green","mustFix":[],"failures":[]}`（首次 `not-evaluated` 的唯一原因是 worktree 缺 `PREBUILT_DIST_MISSING`；按 test.sh 自己的提示在 worktree 内真实 build + `sync-vendor --sync-dist` 后即 green，未放宽任何判据）。

**DoD 3 — 证据目录（可原样复算）**
`/data/home/yale/work/quay/.quay/ac1009-carrier-gate/`：`ac1-pre-change-red.txt`、`ac1-post-change-green.txt`、`ac2-citations.txt`、`ac2-scoped-gate-final-tree.log`、`ac3-before-carrier.txt`、`ac3-before-sha.txt`、`ac3-carrier-backup-before-absent-drill.json`、`ac3-routine-round.json`、`ac3-carrier-and-run-shape.json`、`ac3-after-sha.txt`、`ac3-criteria-verbatim.txt`、`ac4-before.json`、`ac4-after.json`、`ac4-plain-run.json`、`ac4-plain-run-manifest.json`、`ac4-criteria-after-plain-run.txt`、`ac5-ac991-prefix-carrier.json`、`ac5-ac991-before-red-after-green.txt`、`ac5-recovered-model-run-commands.txt`、`ac5-recovered-model-witness.json`。

**DoD 4 — 不碰判据**
- `git diff --name-only HEAD -- goals/` ⇒ 0 行（worktree 内）；本任务未 tick 任何 goal/AC 状态，未改任一 criterion/expect；兄弟判据复跑读数见 AC5。

**补记 — 硬规则 5b 的第四个同族面（2026-12-22，本轮 suite 红→绿）**
- suite 红读数（fan-in 全量日志 `fan-in-suite-gap-ac1009-carrier-install-gated-to-recovered-execution~wk-prod-anchor~1797881063645-3e5f1c.log:11844-11862`）：`plugin/test/task-semantic-demand-assembly.test.mjs:308` 的 arm I —— `AssertionError [ERR_ASSERTION]: carrier must be readable — no report goal carrier at .quay/report-goal-920.json`（`actual: 'absent' !== expected: 'ok'`）。该臂在**普通 inline run** 之后直接读载体，正是本任务收紧的安装权所拒绝的形状（P3 已按同一改法处理的三个兄弟面之外的第四个）。
- 改法（与 P3 完全一致，⛔ 未放宽任何闸门）：arm I 断言的是载体承载的 **serving 读数**（hit/miss/semanticCoverage/sections），不是「谁有权写载体」；改为在报告 run 成功之后用服务导出的**无闸原语** `buildGoalCarrier`+`writeGoalCarrier` 投影本次 run（参数与写相一致，快照按写相的方式从盘上回读），并在文件头与 `installCarrier()` 注释里点名「本臂不是普通 run 可安装载体的证据」——该负臂由 `goal920-carrier-install-gate.test.mjs` arm 1 承担。
- 改后读数：`node --no-warnings --experimental-strip-types --test plugin/test/task-semantic-demand-assembly.test.mjs` ⇒ `ℹ tests 9 / ℹ pass 9 / ℹ fail 0`，含 `✔ I — after one demand-assembled round, a report run serves every section from the extraction cache`。

## Touches

- packages/quay/src/report/report-service.ts
- packages/quay/src/report/report-run-store.ts
- plugin/test/goal920-carrier-install-gate.test.mjs
- plugin/test/goal920-report-carrier.test.mjs
- plugin/test/goal920-report-stale-namespace.test.mjs
- plugin/test/report-refresh-routine.test.mjs
- plugin/test/report-state-vocabulary.test.mjs
- plugin/test/task-semantic-demand-assembly.test.mjs
- tasks/gap-ac1009-carrier-install-gated-to-recovered-execution.md

## Blocker

**2026-12-21T19:33:46.780Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: carrier must be readable — no report goal carrier at .quay/report-goal-920.json [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/task-semantic-demand-assembly.test.mjs,plugin/test/task-semantic-demand-assembly.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：c1ebc63d-c655-46ad-9d96-b2af39285a09
