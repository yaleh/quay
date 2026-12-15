---
id: gap-instrument-decay-suite-incomplete-condition-reads-rotated-segment-only
title: "instrument-decay: suite-incomplete 条件只读 verification-round 活段 —
  retention 轮转把末次触发移进 archive 后 orig=0 ⇒ exit 1 ⇒ 健康写手被报成 rate-stopped"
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

**Finding（2026-12-16 实读，主检出 `/data/home/yale/work/quay`，分支 `author`，HEAD `7d693d6ce`）。**
`node --experimental-strip-types plugin/scripts/instrument-decay-check.ts --carrier fan-in-step-trace.jsonl --no-block --json`：

```
ok:false evaluated:true decayedCount:3 adjudicatedCount:9 idleWindowExplainedCount:0
fan-in-step-trace.jsonl evaluated:true totalRecords=37525 freshest=2026-12-15T22:24:48.415Z groupCount=36
decayed[] = {group:"baseline-red-exempt", kind:"rate-stopped", count:127, lastWrite:"2026-12-13T22:46:48.320Z", detail:"adjudication expired at 2026-11-22T00:00:00.000Z …"}
            {group:"suite-incomplete",    kind:"rate-stopped", count:167, lastWrite:"2026-12-14T09:33:50.739Z",
             detail:"condition command did not hold (exit 1) — the declared cause is gone; the absence is unexplained"}
            {group:"suite-never-started", kind:"rate-stopped", count:2,   lastWrite:"2026-12-14T09:33:50.739Z", detail:null}
```

本任务只认领 **`suite-incomplete`** 这一组。同一次 finding 的另外两组已被打开的 needs-human 任务认领（见文末 `<!-- dedup-ref -->`），⛔ 不在本任务范围。

### 写手没有腐烂；腐烂的是裁定里那条条件命令读错了窗口

- **写手路径在 HEAD 上仍在**：`plugin/scripts/worker-fan-in.ts:5427` `traceSuiteEvent("suite-incomplete", {`（现裁定 reason 里写的 `:4748` 已漂移）。
- **末次触发确实发生过，而且被记录了**：`.quay/archive/verification-round.jsonl/verification-round.2026-12-15.jsonl.gz` 里 task `gap-fanin-suite-two-slot-canary` 的原轮 `startedAt=2026-12-14T09:33:17.149Z`、`durationMs=18711`（end `2026-12-14T09:33:35.860Z`）、`notEvaluated="incomplete (1160/1160 missing)"`；载体在其后 **14.879s**（`2026-12-14T09:33:50.739Z`）写了 `suite-incomplete`（在条件的 120s 窗内），同一毫秒还写了 `suite-never-started`。
- **此后触发确实没再发生**：`readAllRecords` 读全历史（当前段 ∪ 10 个 archive 段，`2026-08-12T03:28:00.289Z → 2026-12-15T22:15:15.732Z`，3915 轮）后统计，末次 `suite-incomplete` 之后跑过 **100 轮**，其中原轮 `notEvaluated` 以 `incomplete `/`oom-killed ` 开头的 **0 条**。静默 2.6 天，远未超出本组自身节奏（全历史 167 条，间隔 p90 18.00h、最大 574.98h）。

### 根因：轮转边界把「没有触发输入」变成「成因已消失」（三段直接量）

1. 条件命令 `SUITE_INCOMPLETE_TRIGGER_CMD`（`plugin/scripts/instrument-decay-check.ts:246`）`readFileSync(".quay/verification-round.jsonl")` —— **只读活段**。
2. `.quay/config.yml` `retention: {enabled: true, live_max_bytes: 8388608, gzip: true}`；`carrier-retention.ts` 在 **2026-12-16T00:00** 轮转后，活段首条变成 `2026-12-14T19:20:09.192Z`（`round:75`，69 条，最新 `2026-12-15T22:15:15.732Z`）—— **晚于**末次 `suite-incomplete`（`2026-12-14T09:33:50.739Z`）；那条触发轮被移进 `verification-round.2026-12-15.jsonl.gz`（该段首 `2026-12-13T19:58:06.749Z`、末 `2026-12-14T19:04:22.589Z`、74 条、2 条 incomplete 轮）。轮转前活段首条是 `2026-12-13T19:58:06.749Z`（包含那条触发轮）⇒ 同一份条件当时 exit 0；2026-12-15 的立案面（见 opens 任务）也读到 `state=explained-absent`。
3. 守卫 `:266` `if(orig===0)process.exit(1);` 于是把「活段里一条原轮触发都没有」读成「声明成因已消失」⇒ 裁定从 `explained-absent` 掉回 `decayed[]`。**这是轮转边界的假阳性，且每次轮转越过末次触发都会复发**（活段已 10,096,819 B > 8 MiB，下一次轮转已经在排队）。

### 修复方向（不碰写手、不加永久豁免）

条件改用**单一正源的分段读取器** `plugin/scripts/carrier-retention.ts` 已导出的 `readAllRecords(livePath): {lines, segments, source}`（按 `segments.json` 排序的 archive 段 + 活段，gz 解压；其头注写明「a reader that needs whole history calls this instead of reading the live path」），并把判据收窄到【末次 `suite-incomplete` 之后】的窗口：

- **覆盖**：可得记录的最早时刻必须 ≤ 末次 `suite-incomplete` 的写入时刻；不覆盖（archive 缺失/读不懂）⇒ exit 1，并在 stderr 点名 `window not covered`（fail-closed，⛔ 不是静默放行）。
- **活性**：窗口内必须至少有一轮跑过，否则与 loop 停摆不可区分 ⇒ 无 ⇒ exit 1。
- **腐烂信号**：窗口内每条**原轮**（同 `runId` 的第一条）`notEvaluated` 触发，都必须等到同 task 的 `suite-incomplete`（120s 内）；缺一条 ⇒ exit 1。
- ⛔ **窗口必须从末次 `suite-incomplete` 起算**：全历史扫描会恒红 —— 实测全历史另有 **2 条**历史遗留无记录原轮（`2026-12-06T13:55:10.461Z` task `gap-ac911-loaded-version-third-src-root-shim`；`2026-12-06T14:17:53.387Z` **`taskId=undefined`**），它们在 2026-12-06 15:33 之前、早于本裁定的建立，此后写手为每条触发都写了记录。这两条必须在证据里**打印出来并说明被窗口边界排除**（硬规则 3b：排除本身进读数，⛔ 不静默吞掉）。
- **代价**：`readAllRecords` 读 10 个 archive 段 + 活段（3918 非空行 / 3915 轮）实测 **2.1s**，远低于检测器的 `ADJUDICATION_CONDITION_TIMEOUT_MS=60_000`。可选优化（非 AC）：先读活段，仅当活段首条 > 末次写入时才回退读 archive。

<!-- dedup-ref --> prior-claim: `gap-instrument-decay-suite-incomplete-recovery-adjudications-expired`（done，2026-12-12）建立了本条裁定并把 `reviewAfter` 续到 `2026-12-27`，当时活段包含末次触发、条件 exit 0；done ≠ absent —— 本次是同一条件在**轮转越过末次触发之后**的第一次复发实例（硬规则 5b）。prior-claim: `gap-instrument-decay-fan-in-step-trace-adjudications-expired`（done）的任务体已写下「存档段（`.quay/archive/verification-round.jsonl/*.gz`）是全历史读数的**必需**来源：当前段只有约 1 天」；本次是同一原则在**条件命令**这一兄弟实例上的遗漏（该任务只把存档段用进了另一组的 reason）。prior-claim: `gap-instrument-decay-recovery-ladder-condition-blind-to-never-started`（done，2026-12-15）修的是同文件 `RECOVERY_LADDER_CONDITION_CMD` 的**出口建模**，未触及本条件的**读取窗口**。OPEN 且已认领同 finding 另两组、⛔ 不重叠：`gap-instrument-decay-rate-stopped-baseline-red-exempt-expired-and-suite-never-started-unregistered`（needs-human）——它只改 `baseline-red-exempt` 的裁定续期与 `suite-never-started` 的登记，不碰 `suite-incomplete` 的条件命令。

**合并判断（step 2b）**：`task-granularity-advice.ts --touches plugin/scripts/instrument-decay-check.ts --touches plugin/test/instrument-decay-check.test.mjs --json` ⇒ `peers: []`、`mentions: []`（parked 的 needs-human 任务不派发，故不进 peers）⇒ **separate**：独立验收，改的是条件命令与它的测试，⛔ 不改 Shape B 判定逻辑、⛔ 不改写手、⛔ 不动另两组的裁定条目。

## AC

- [x] AC1（现状复现，机器面，**改动前**）主检出执行 `node --experimental-strip-types plugin/scripts/instrument-decay-check.ts --carrier fan-in-step-trace.jsonl --no-block --json`，断言 `decayedCount === 3`；`decayed[]` 中 `suite-incomplete` 项 `kind === "rate-stopped"`、`count === 167`、`lastWrite === "2026-12-14T09:33:50.739Z"`、`detail` 匹配 `/condition command did not hold \(exit 1\)/`；贴 `decayed[]` 全文与 `totalRecords` / `freshest`。判据可假：条件修好后该条即离开 `decayed[]`。⛔ 只断言本组；另两组仍 decayed 是 parked needs-human 任务的覆盖面，不得在本任务里顺手改。
- [x] AC2（根因定位：失败在 `orig===0` 守卫，不是 `bad>0`）从 `MANIFEST[0].adjudicated[]` 逐字取出 `suite-incomplete` 的 `conditionCmd` 用 `sh -c` 执行，断言 **exit 1**；再跑同一算法的插桩副本（同一文件、同 `kind==="goal-merge"` 过滤），打印 (a) 活段 `startedAt` 首/末与条数、(b) `orig` / `bad`、(c) 活性守卫两臂。断言 `orig === 0` ∧ `bad === 0` ∧ 「窗口后有轮次」为真 ⇒ 失败分支是 `:266` 的 `orig===0`。贴命令与全部读数。**止损**：若 `bad > 0`，说明确有原轮触发没被记录 ⇒ 改按写手腐烂收口，⛔ 不得只改条件。
- [x] AC3（轮转是成因，不是写手变化）断言并贴出：① `.quay/config.yml` 的 `retention.enabled: true` / `live_max_bytes: 8388608` / `gzip: true`；② 活段首条（`readAllRecords().segments` 之后的活段，或活文件首行）`startedAt` **晚于**末次 `suite-incomplete`（`2026-12-14T09:33:50.739Z`），两者时刻同贴；③ `verification-round.2026-12-15.jsonl.gz` 内含 `gap-fanin-suite-two-slot-canary` 的 `2026-12-14T09:33:17.149Z` 原轮（`notEvaluated="incomplete (1160/1160 missing)"`、`durationMs=18711`），其 end 与 `suite-incomplete` 写入相隔 14.879s；④ `grep -n 'traceSuiteEvent("suite-incomplete"' plugin/scripts/worker-fan-in.ts` 命中（HEAD 行号）。判据可假：活段首条 ≤ 末次写入 ⇒ 轮转不是成因，本任务的前提不成立。
- [x] AC4（修复：条件改读 live ∪ archive，窗口从末次写入起算）改 `SUITE_INCOMPLETE_TRIGGER_CMD`：① 记录一律经 `readAllRecords()`（`plugin/scripts/carrier-retention.ts` 导出）取得，⛔ 不得在本文件里再写一份段排序 / `segments.json` / gunzip 逻辑（单源纪律）；模块路径按检测器自身所在目录解析，⛔ 不依赖调用方 cwd；② 判据窗口 = `end > 末次 suite-incomplete 写入时刻`；③ 覆盖守卫：可得记录最早时刻 > 末次写入 ⇒ exit 1 且 stderr 含 `window not covered`；④ 活性守卫：窗口内 0 轮 ⇒ exit 1；⑤ 窗口内每条原轮触发都必须有同 task 120s 内的 `suite-incomplete`，否则 exit 1。改后在仓库根把新命令跑一遍，断言 **exit 0** 且耗时 < 60s。贴新命令全文、exit 码、耗时。判据可假：exit ≠ 0 ⇒ 未修好。
- [x] AC5（正 / 负控制，测试文件）在 `plugin/test/instrument-decay-check.test.mjs` 新增：① **正臂**——把带触发的原轮只写进一个 archive 段（`.quay/archive/verification-round.jsonl/` 下的 `.gz` + `segments.json`），活段只放完整轮次 ⇒ `suite-incomplete` 仍 `state:"explained-absent"`、`condition.exitCode === 0`，且 `count` / `lastWrite` 照出；② **负臂 A**——同一轮转夹具再加一条末次写入**之后**未记录的原轮 ⇒ `suite-incomplete` 回到 `decayed[]`，另两组裁定不受影响；③ **负臂 B（覆盖）**——删掉 archive 段、活段首条晚于末次写入 ⇒ exit 1（`window not covered`），⛔ 不得静默判 explained-absent；④ 既有正负控制（负控制 ⑥ 恢复轮排除、⑦ 末次之后未记录原轮、missing-ledger、empty-carrier）保持绿。执行 `node --test --test-reporter=tap plugin/test/instrument-decay-check.test.mjs`，贴 `# tests` / `# pass` / `# fail`（fail 必须为 0）。
- [x] AC6（生产复读 + 不是永久豁免）改后在主检出按墙钟重跑 AC1 命令，断言：① `suite-incomplete` 出现在 `adjudicated[]`，`state === "explained-absent"`、`kind === "conditional-on-input"`、`condition.exitCode === 0`，且 `count` / `lastWrite` 与 AC1 **逐字相同**（167 / `2026-12-14T09:33:50.739Z`；已裁定 ≠ 从读数消失）；② `--now 2026-12-28T00:00:00.000Z`（新 `reviewAfter` 2026-12-27 之后）重放同一份载体 ⇒ 本组回到 `decayed[]` 且 detail 点名过期 ⇒ 不是白名单。贴两次 `--json` 的相关字段与完整 `decayed[]`。⛔ `decayedCount` 可能仍 ≥ 2（parked 任务的两组），不得为凑 0 去改它们的条目；⛔ 不改本组的 `reviewAfter` / `kind` / 写手。
- [x] AC7（回归 / scoped 门）`bash scripts/test.sh --for-task gap-instrument-decay-suite-incomplete-condition-reads-rotated-segment-only` 退出 0（先按脚本头注释处理 prebuilt `dist` 前置）；贴 scoped 静态检查结果（含 `anti-drift-touches-check --merge-target develop` 的 OK）与该次 `plugin/test/instrument-decay-check.test.mjs` 的 tests/pass/fail 计数。

## DoD

- [x] AC1–AC7 全绿。
- [x] **真实载体读数（不是 fixture 回显）**：AC1 / AC2 / AC3 / AC6 的读数由**生产** `.quay/fan-in-step-trace.jsonl` 与 `.quay/verification-round.jsonl`（含 archive 段）实跑产生，贴运行时刻、`freshest`、本组的 `count` / `lastWrite`；fixture 只用于 AC5 的正负臂。
- [x] 根因写成机制（条件命令只读被轮转的活段），⛔ 不写成「写手停写」；写手路径 `worker-fan-in.ts` 的 diff 为空。
- [x] 在落地后的主检出复读同一条 detector 命令：`suite-incomplete` 带 `count` / `lastWrite` / `condition.exitCode:0` 出现在 `adjudicated[]`；`--now` 越过新 `reviewAfter` 能把它打回 `decayed[]` 并点名新日期 ⇒ 没有引入永久豁免。
- [x] 全历史那 2 条历史遗留无记录原轮（`2026-12-06`）在证据里被打印并说明被窗口边界排除（硬规则 3b：排除本身进读数）。
- [x] 落点只在 `plugin/scripts/instrument-decay-check.ts`（`SUITE_INCOMPLETE_TRIGGER_CMD` 及其 reason 的过期证据句）、`plugin/test/instrument-decay-check.test.mjs`、`tasks/gap-instrument-decay-suite-incomplete-condition-reads-rotated-segment-only.md`。⛔ 不改 Shape B 判定逻辑、⛔ 不改 `worker-fan-in.ts`、⛔ 不动另两组的裁定条目、⛔ 不加永久豁免开关、⛔ 不新增 `plugin/scripts/*.ts`。

## Dark Axis

- 该轴仍暗,理由:本任务只改常驻检测器的一条条件命令（复用 carrier-retention.ts 既有的 readAllRecords 导出，不新增模块、不新增跨包依赖边）与其测试，不新增运行期载体、不改 Shape B 判定逻辑，因此两轴没有可比的数值读数。

## Evidence

**运行面**：生产载体 `/data/home/yale/work/quay/.quay/`（`author` 检出，HEAD `d280fb87a`）；代码为本分支
`task/gap-instrument-decay-suite-incomplete-condition-reads-rotated-segment-only`（fan-in 合入后主检出即为此代码，
`git diff develop --stat` 只有 `plugin/scripts/instrument-decay-check.ts` 与 `plugin/test/instrument-decay-check.test.mjs`
两个文件；`worker-fan-in.ts` **diff 为空** ⇒ 根因不是写手停写）。

### AC1（改动前机器面复现，2026-12-15T22:29Z）

`node --no-warnings --experimental-strip-types plugin/scripts/instrument-decay-check.ts --carrier fan-in-step-trace.jsonl --no-block --json`

```
ok:false evaluated:true decayedCount:3 adjudicatedCount:9 idleWindowExplainedCount:0
fan-in-step-trace.jsonl evaluated:true totalRecords=37525 freshest=2026-12-15T22:24:48.415Z
decayed[] = [
 {group:"baseline-red-exempt", kind:"rate-stopped", count:127, lastWrite:"2026-12-13T22:46:48.320Z",
  detail:"adjudication expired at 2026-11-22T00:00:00.000Z — re-review it (an adjudication is not a permanent exemption)"},
 {group:"suite-incomplete",    kind:"rate-stopped", count:167, lastWrite:"2026-12-14T09:33:50.739Z",
  detail:"condition command did not hold (exit 1) — the declared cause is gone; the absence is unexplained"},
 {group:"suite-never-started", kind:"rate-stopped", count:2,   lastWrite:"2026-12-14T09:33:50.739Z", detail:null}]
```

### AC2（失败分支是 `orig===0`，不是 `bad>0`）

从 `MANIFEST[0].adjudicated[]` 逐字取出 `suite-incomplete.conditionCmd` 用 `sh -c` 在仓库根执行 ⇒ **exit 1**。
同一算法（同一文件、同 `kind==="goal-merge"` 过滤）的插桩副本读数：

```
(a) 活段 verification-round.jsonl: count=69  first startedAt=2026-12-14T19:20:09.192Z  last=2026-12-15T22:15:15.732Z
    live-first > last suite-incomplete write (2026-12-14T09:33:50.739Z) ? true
(b) orig=0  bad=0
(c) 活性臂 A（末次写入之后还有轮次 started） = true；活性臂 B（某轮 end 与末次写入相距 <120s） = false
    末次写入之后跑过的轮次 = 69
⇒ 走到 exit 1 的只有 `orig===0` 这一条；`bad>0` 为假 ⇒ 不是写手腐烂（止损分支未触发）。
```

### AC3（成因是轮转边界）

```
① .quay/config.yml:565-568   retention: { enabled: true, live_max_bytes: 8388608, gzip: true }
② 活段首条 startedAt = 2026-12-14T19:20:09.192Z  >  末次 suite-incomplete 写入 = 2026-12-14T09:33:50.739Z
   （轮转前该条件 exit 0：这条触发轮当时还在活段里）
③ .quay/archive/verification-round.jsonl/verification-round.2026-12-15.jsonl.gz
   （74 轮，首 2026-12-13T19:58:06.749Z、末 2026-12-14T19:04:22.589Z）内含
   taskId=gap-fanin-suite-two-slot-canary  startedAt=2026-12-14T09:33:17.149Z  durationMs=18711
   notEvaluated="incomplete (1160/1160 missing)"（同段另有 gap-worker-premerge-dead-set-check 的一条 incomplete，未记账但在窗口外）
   end = 2026-12-14T09:33:35.860Z；与 suite-incomplete 落盘（09:33:50.739Z）相隔 14.879s
④ grep -n 'traceSuiteEvent("suite-incomplete"' plugin/scripts/worker-fan-in.ts
   ⇒ 5427:          traceSuiteEvent("suite-incomplete", {   （HEAD d280fb87a；reason 里旧的 :4748 已同步改正）
```

**窗口边界排除（硬规则 3b：排除本身进读数）**：全历史 169 条原轮触发中，有 2 条**没有**对应记录，均在窗口之外
（早于本条裁定的建立，2026-12-06）：

```
UNRECORDED 2026-12-06T13:55:10.461Z task=gap-ac911-loaded-version-third-src-root-shim end=2026-12-06T14:00:19.968Z trigger=incomplete (2/1003 missing)
UNRECORDED 2026-12-06T14:17:53.387Z task=undefined                                end=2026-12-06T14:18:45.935Z trigger=incomplete (1080/1080 missing)
```

它们被「窗口 = `end > 末次 suite-incomplete 写入`」排除；窗口内（100 轮）触发 0 条、未记录 0 条。

### AC4（修复后的条件命令全文 + 实跑）

```
node --no-warnings --experimental-strip-types -e 'const fs=require("fs");const R=[];for(const l of fs.readFileSync(".quay/fan-in-step-trace.jsonl","utf8").split("\n")){if(!l.trim())continue;let r;try{r=JSON.parse(l)}catch{continue}if(r.kind==="goal-merge")continue;R.push(r)}const inc=R.filter(r=>r.step==="suite-incomplete"&&r.ts);let last=null;for(const r of inc)if(!last||r.ts>last)last=r.ts;if(!last)process.exit(1);const base=Date.parse(last);const {readAllRecords}=require("/data/home/yale/work/quay-worktrees/gap-instrument-decay-suite-incomplete-condition-reads-rotated-segment-only/plugin/scripts/carrier-retention.ts");const V=[];for(const l of readAllRecords(".quay/verification-round.jsonl").lines){let v;try{v=JSON.parse(l)}catch{continue}if(v&&typeof v.startedAt==="string"&&Number.isFinite(Date.parse(v.startedAt)))V.push(v)}if(V.length===0){console.error("window not covered: no readable round in the live segment or any archive segment");process.exit(1)}const endMs=v=>Date.parse(v.startedAt)+(Number.isFinite(v.durationMs)?v.durationMs:0);const earliest=Math.min(...V.map(v=>Date.parse(v.startedAt)));if(earliest>base){console.error("window not covered: earliest readable round "+new Date(earliest).toISOString()+" is after the last suite-incomplete write "+last+" (archive segment missing or unreadable)");process.exit(1)}const win=V.filter(v=>endMs(v)>base);if(win.length===0){console.error("no round ran after the last suite-incomplete write — a stopped ledger and a rotted writer read the same");process.exit(1)}const first=new Map();for(const v of V){if(!v.runId)continue;const p=first.get(v.runId);if(!p||v.startedAt<p.startedAt)first.set(v.runId,v)}const trig=v=>{const n=typeof v.notEvaluated==="string"?v.notEvaluated:"";return n.indexOf("incomplete ")===0||n.indexOf("oom-killed ")===0};let bad=0;for(const v of win){if(first.get(v.runId)!==v)continue;if(!trig(v))continue;const e=endMs(v);if(!inc.some(r=>r.task===v.taskId&&Math.abs(Date.parse(r.ts)-e)<120000)){bad++;console.error("unrecorded window original round: task="+String(v.taskId)+" startedAt="+v.startedAt+" end="+new Date(e).toISOString()+" notEvaluated="+String(v.notEvaluated))}}process.exit(bad===0?0:1)'
```

在仓库根执行 ⇒ **exit 0**，`time` 实测 **WALL 2.49s**（< 60s 上限）。

### AC5（正 / 负控制）

`node --test --test-reporter=tap plugin/test/instrument-decay-check.test.mjs` ⇒ `# tests 91 / # pass 91 / # fail 0`。
新增三臂：轮转 ① 正臂（触发原轮只在 `.gz` 归档段、活段只有完整轮次 ⇒ 仍 `explained-absent`、`exitCode 0`、
`count`/`lastWrite` 照出）、轮转 ② 负臂 A（末次写入之后一条未记录原轮 ⇒ 只有 `suite-incomplete` 回 `decayed[]`，
另两组裁定不受影响）、轮转 ③ 负臂 B（删掉归档段、活段首条晚于末次写入 ⇒ exit 1 且 stderr 含 `window not covered`，
⛔ 不静默判 explained-absent）。既有正负控制（⑥ 恢复轮排除、⑦ 末次之后未记录原轮、missing-ledger、empty-carrier）保持绿。

### AC6（生产复读；不是永久豁免，2026-12-15T22:40Z 墙钟）

```
decayedCount:3 → 2     adjudicatedCount:9 → 10
adjudicated[] suite-incomplete = { state:"explained-absent", kind:"conditional-on-input",
  condition:{ exitCode:0, error:null }, count:167, lastWrite:"2026-12-14T09:33:50.739Z" }   ← 与 AC1 逐字相同
--now 2026-12-28T00:00:00.000Z 重放同一份载体 ⇒ 本组回到 decayed[]：
  {group:"suite-incomplete", kind:"rate-stopped", count:167, lastWrite:"2026-12-14T09:33:50.739Z",
   detail:"adjudication expired at 2026-12-27T00:00:00.000Z — re-review it (an adjudication is not a permanent exemption)"}
⛔ reviewAfter / kind / 写手均未改；另两组（baseline-red-exempt、suite-never-started）仍 decayed
  （parked needs-human 任务的覆盖面，本任务不碰）。
```

### AC7（回归 / scoped 门）

`bash scripts/test.sh --for-task gap-instrument-decay-suite-incomplete-condition-reads-rotated-segment-only --allow-thin`
⇒ **exit 0**（首次 exit 3 = `PREBUILT_DIST_MISSING`，按脚本说明先在 worktree 跑
`build-dist.mjs` ×2 + `sync-vendor.sh --sync-dist` 后重跑）。
`anti-drift-touches-check --task … --worktree <wt> --merge-target develop` ⇒
`ANTI-DRIFT OK: … 2 actual file(s), all within declared Touches (3 glob(s))`；
`registry-bare-filename-scan --check` ⇒ `PASS: … none in dead set (after=15)`；
该次 scoped 静态检查 tier 全绿（strict-subset 任务面为报告项）。

## Touches

- plugin/scripts/instrument-decay-check.ts
- plugin/test/instrument-decay-check.test.mjs
- tasks/gap-instrument-decay-suite-incomplete-condition-reads-rotated-segment-only.md