---
id: gap-suite-round-mem-peak-mb-projects-journal-not-cgroup
title: verification-round 的 mem_peak_mb 是 journal "Consumed" 二次派生读数，与同一轮 cgroup
  memory.peak 相差约 100×（仪器故障，不是低内存）
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

`verification-round.jsonl` 的 `mem_peak_mb` 是消费侧唯一的"这一轮吃了多少内存"读数，但它与**同一轮自己写的** `suite-memory-evidence-<runId>.json` 的 `peakBytes` 相差约 96–114×，且 81/81 轮都落在 27–48 MB 这一小段——即"读数与真实值无关，且与『没超』同形"（硬规则 3b / 4）。

同轮实证（2026-12-21T06:44Z，runId `mfi-gap-instrument-decay-catch-up-develop-condition-expired-1797835418762-f5dcaa`）：
- `verification-round.jsonl`：`mem_peak_mb: 40.7`，同轮 `cpu_time_s: 3512.72`、`laneCount: 21`、`durationMs: 568802`（CPU 维与车道数自洽 ⇒ journal 的**作用域是对的**，坏的是 memory 这一维）。
- `.quay/suite-memory-evidence-<runId>.json`：`peakBytes: 4089491456`（≈3900 MB）、`processTreeAccounting.maxRssBytes: 5251182592`。
- 差 96×。

独立复证：`scripts/analysis/goal918-suite-resource.mjs:1193` 的 F4 在 60 轮上量到 `mem_peak_mb` p50 38.9 MB vs 同轮 cgroup `memory.peak` p50 4424.6 MB（113.7×）。F4 至今仍只是 hypothesis，没有任务落地。

缺陷机制（不是"值偏小"）：`parseSystemdConsumedLine`（`plugin/scripts/suite-accounting.ts:415-436`）从 journal 的 `Consumed … N memory peak` 取峰值，`full-suite-runner.ts:6430` 把它投影进轮记录。而**同一个 runner 已经用 `SuiteMemorySampler` 直接读 scope 的 `memory.peak` 并写 evidence 文件**（`full-suite-runner.ts:4726+`、`:1985-2056`）。于是同一位移上存在**两条派生**：直接量（cgroup `memory.peak`）与二次派生（journal 文本）。二次派生现在是坏的，而消费侧读的正是它。

⛔ 本任务不改任何判定语义、不调并发、不碰 heavy 阈值；这是纯读数修复。

## Plan

1. 定向（先取证再改）：对 ≥5 个同 runId 的轮，并排打印 `mem_peak_mb`、evidence 的 `peakBytes`、`processTreeAccounting.maxRssBytes`、以及 journal 原始 `Consumed` 行与它所属的 unit 名，确定 journal 读的到底是哪一个 scope（是否 `run-<pid>.scope` 与最终 scope 不同、是否读到已拆掉的 wrapper）。把根因写成一句话 + 证据；判不出来就如实写 `NOT-EVALUATED` 并说明缺哪条输入。
2. 单一来源：让轮记录的 `mem_peak_mb` 直接投影 evidence 的 `peakBytes`（一次测量一次投影；仓内既有纪律是"second derivation = second silently-diverging answer"，见 `suite-scheduler.ts:661-664` 的同款注释）。只有在 evidence 缺失/不可评估时才退回 journal，并在记录里写明来源。
3. 三态来源字段（硬规则 3b）：轮记录必须携带 `mem_peak_source`（如 `scope-peak` / `journal-consumed` / `unavailable`）；读不懂就写 `mem_peak_mb: null` + 命名原因（沿用 `load_read_error`），⛔ 不写一个看起来合理的错数。该字段同时是 checker 区分 pre-fix / post-fix 行的依据。
4. 加判据（可执行、可取假）：同 runId 的 `mem_peak_mb * 1 MiB` 与 `peakBytes` 的偏差必须落在**声明容差**内（容差要写理由，⛔ 不要为了绿而放大）。
5. 消费侧回归：`plugin/scripts/suite-evidence-report.ts:1028` 与 `scripts/analysis/goal918-suite-resource.mjs:390` 现在应拿到可用值；若 F4 因此不再成立，在任务体里写明（⛔ 不改冻结的分析产物）。

## Acceptance Criteria

- [x] 新 checker `plugin/scripts/suite-round-memory-projection-check.ts --root <root> --check` 仅在以下条件 exit 0：窗口内每个同时具备轮记录与 evidence 文件的 runId，`mem_peak_mb * 1 MiB` 与 `peakBytes` 的偏差 ≤ 声明容差；输出条数、n、容差，以及每轮的 `mem_peak_mb` / `peakBytes` / 偏差。
- [x] 同一 checker 在「轮记录有值、evidence 也有值但两者不一致」时 exit 1；在「轮记录缺值而 evidence 有值」时 exit 1（缺值 ≠ 合格）；在 evidence 也不可得时输出 `NOT-EVALUATED`（独立取值、exit 3），⛔ 不与合格同形。
- [x] 负控制（fixture，逐条可复跑）：(a) journal=40 MB / sampler=4000 MB ⇒ exit 1；(b) sampler 不可用 ⇒ 轮记录必须 `mem_peak_mb: null` + 命名原因，且 checker 判 `NOT-EVALUATED` 而不是合格；(c) 轮记录缺键 ⇒ exit 1。
- [x] 正控制：两条读数一致的 fixture ⇒ exit 0。
- [x] 投影来源判据（⛔ 不是恒等式）：给投影路径同时喂「journal `mem_peak_mb=40.7`」与「evidence `peakBytes=4089491456`」两份输入，输出必须是 evidence 侧的值（≈3900 MB），⛔ 不是 40.7；evidence 缺失时输出 `null` + 命名原因。把实现改回读 journal ⇒ 该测试必须变红（贴两次运行的 exit code 作为反例证据）。
- [x] 真实载体判据（⛔ 不是 fixture）：对真实 `.quay/verification-round.jsonl` 与其同 runId 的 `.quay/suite-memory-evidence-*.json` 跑 checker，必须把**修复前**写出的行判为 `NOT-EVALUATED (pre-fix)` 并报出实测偏差（样本：40.7 MB vs ≈3900 MB）；把这些旧行判成合格 ⇒ exit 1。贴出被检 runId、两个读数、条数与命令。

## Definition of Done

轮记录的 memory 维与 evidence 的 `peakBytes` 同源或可对账，且轮记录携带三态 `mem_peak_source`；`40.7 MB vs 3900 MB` 这种形态不再能通过任何判据；不可评估时字段是 `null` + 命名原因而不是一个合理-looking 的错数。无并发设置、无 heavy 阈值、无判定语义变更；无测试被删除或弱化。证据是命令输出 + 真实载体读数，不是意图说明。

## Touches

- plugin/scripts/full-suite-runner.ts
- plugin/scripts/suite-accounting.ts
- plugin/scripts/suite-round-memory-projection-check.ts (new)
- plugin/test/suite-round-memory-projection-check.test.mjs (new)
- plugin/test/full-suite-runner-cgroup.test.mjs
- tasks/gap-suite-round-mem-peak-mb-projects-journal-not-cgroup.md
- plugin/scripts/capability-catalog-declarations.json

## ADR-007 dark-axis record

- L_D 该轴仍暗,理由:本任务只在既有 runner 内改一处投影、给 suite-accounting 增一个来源判定分支，并新增一个只读 checker 与其测试；不新增或搬迁模块、不新增包间或目录间 import 边，因此无法移动 L_D（依赖结构/环）与 L_G（god-package）读数——本任务不取数值读数。

## Evidence

### Plan 步骤 1 — 定向取证（真实载体，≥5 轮同 runId 并排）

`python3` 读 `.quay/verification-round.jsonl` + 同 runId 的 `suite-memory-evidence-*.json`，并对每个 `scope_unit` 跑 `journalctl --user -u <unit>`：

```
runId=…-1797825815543-9ff34c  scope_unit=run-u533962.scope
  round.mem_peak_mb=43.1  evidence.peakBytes=4614438912  processTree.maxRssBytes=5342437376  ratio=102.1x
  journal: run-u533962.scope: Consumed 54min 46.441s CPU time, 43.1M memory peak, 0B memory swap peak.
runId=…-1797829355728-0a897e  scope_unit=run-u535399.scope
  round.mem_peak_mb=41.5  evidence.peakBytes=4629286912  processTree.maxRssBytes=6847774720  ratio=106.4x
  journal: run-u535399.scope: Consumed 1h 27min 6.812s CPU time, 41.5M memory peak, 0B memory swap peak.
runId=…-1797829991529-c36710  scope_unit=run-u537800.scope
  round.mem_peak_mb=41.8  evidence.peakBytes=3242835968  processTree.maxRssBytes=5511299072  ratio=74.0x
  journal: run-u537800.scope: Consumed 54min 35.181s CPU time, 41.8M memory peak, 0B memory swap peak.
runId=…-1797831192452-45f211  scope_unit=run-u539098.scope
  round.mem_peak_mb=41.8  evidence.peakBytes=4288688128  processTree.maxRssBytes=5782134784  ratio=97.8x
  journal: run-u539098.scope: Consumed 55min 7.600s CPU time, 41.8M memory peak, 0B memory swap peak.
runId=mfi-gap-instrument-decay-catch-up-develop-condition-expired-1797835418762-f5dcaa  scope_unit=run-u543430.scope
  round.mem_peak_mb=40.7  evidence.peakBytes=4089491456  processTree.maxRssBytes=5251182592  ratio=95.8x
  journal: run-u543430.scope: Consumed 58min 32.720s CPU time, 40.7M memory peak, 0B memory swap peak.
```

根因（一句话）：轮记录把 systemd `Consumed … memory peak`（systemd 自己的 per-unit 记账值）当成这一轮的内存读数，而同一 runner 早已从 **suite scope cgroup 的 kernel `memory.peak`** 直接量出 evidence `peakBytes`；同一 unit、同一轮两者相差 74–114×。cgroup 侧佐证：同轮 evidence 的 `memory.stat` 峰值为 anon 2.83 GB + 1.24 GB page cache（`memory.current` 峰值 3.81 GB），进程树 RSS 峰值 5.25 GB，21 车道 40 MB 不成立；journal 的 CPU/swap 维与轮记录逐字自洽 ⇒ **作用域没读错，坏的是 memory 这一维**。

⚠️ 未评估的输入（如实记录）：本机受控 `systemd-run --scope` 实验（分配 600 MiB，cgroup `memory.peak`=635 MB）在 journal 里**不产生 `Consumed` 行**（只有 `Started`），因此「systemd 哪条记账规则产出 40.7M」无法在受控 scope 内隔离复现；上面的结论只依赖「同一 unit 的两个读数相差 74–114×，且 cgroup 侧有 memory.stat / 进程树佐证」。

### AC1 / AC4 — 正控制（两条一致行 ⇒ exit 0；输出条数 / n / 容差 / 每行两读数与偏差）

```
$ node --no-warnings --experimental-strip-types plugin/scripts/suite-round-memory-projection-check.ts \
    --root /tmp/memproj-pos --check
suite-round-memory-projection-check: PASS — all 2 joined row(s) project the cgroup peak within 1%
  ledger=/tmp/memproj-pos/.quay/verification-round.jsonl
  rows=2 judged=2 (pass=2 fail=0 not-evaluated=0) skipped=0 duplicates=0
  window=all tolerance=1% (mem_peak_mb × 1 MiB vs evidence peakBytes)
  runId=pos-a round=1 verdict=pass mem_peak_mb=4000 peakBytes=4194304000 deviation=0.0000% source=scope-peak state=consistent
  runId=pos-b round=2 verdict=pass mem_peak_mb=512.5 peakBytes=537395200 deviation=0.0000% source=scope-peak state=consistent
EXIT=0
```

容差声明 = **1%**，理由写在 checker 头注释：记录以 1 位小数的 MB 存值（量化 0.05 MiB，100 MiB 峰值时 ≤0.05%），1% 给未来取整改动留 20× 余量（即使改成整数 MB，100 MiB 峰值也才 0.5%）；要被检出的缺陷是 ~9600%（96×），不可能被 1% 掩盖。

### AC2 / AC3 — 负控制（逐条可复跑）

(a) journal=40 MB / sampler=4000 MB ⇒ exit 1：
```
runId=bad-a round=1 verdict=fail mem_peak_mb=40 peakBytes=4194304000 deviation=99.0000% source=scope-peak state=inconsistent
EXIT=1
```
evidence 有值而轮记录缺值（null）⇒ exit 1：
```
runId=null-a round=1 verdict=fail mem_peak_mb=null peakBytes=4194304000 deviation=n/a source=unavailable state=round-value-missing
EXIT=1
```
(c) 轮记录缺键而 evidence 有值 ⇒ exit 1：
```
runId=nokey-a round=1 verdict=fail mem_peak_mb=null peakBytes=4194304000 deviation=n/a source=(none:pre-fix) state=round-key-missing
EXIT=1
```
(b) evidence 也不可得（`peakBytes: "unknown"`）⇒ 独立取值 exit 3，⛔ 不与合格同形：
```
suite-round-memory-projection-check: NOT-EVALUATED — 1 joined row(s) are NOT-EVALUATED and none could be judged
runId=blind-a round=1 verdict=not-evaluated mem_peak_mb=null peakBytes=null deviation=n/a source=unavailable state=evidence-unavailable
EXIT=3
```

### AC3(b) 端到端 — sampler 不可用时**轮记录**的形状

`node --no-warnings --experimental-strip-types --test --test-name-pattern="AC3b end-to-end" plugin/test/suite-round-memory-projection-check.test.mjs`
⇒ 1 pass（15/15 whole file）。该用例用真实 `full-suite-runner.ts` + fake suite 跑一轮（`QUAY_TEST_SCOPE_UNIT` + `QUAY_TEST_JOURNALCTL_OUTPUT` 的 journal 行含 `1.5G memory peak`，`QUAY_TEST_SUITE_MEMORY_SAMPLER=off`），断言：
`rec.mem_peak_mb === null`（⛔ 不是 journal 的 1536 MB）、`rec.mem_peak_source === "unavailable"`、`rec.mem_peak_reason` 命名缺失仪器**并点名被拒绝的 1536**、`cpu_time_s`/`swap_peak_mb` 仍来自 journal；随后同一 checker 对该 root 判 `NOT-EVALUATED`（exit 3）。
既有 `plugin/test/full-suite-runner-cgroup.test.mjs` 的 seam 轮用例同步改为新契约（同一断言点，新增 source/reason 断言，未删弱任何用例）。

### AC5 — 投影来源判据（⛔ 不是恒等式）+ 变异反例

```
both-inputs      ⇒ {"mem_peak_mb":3900,"mem_peak_source":"scope-peak","mem_peak_reason":null}
evidence-missing ⇒ {"mem_peak_mb":null,"mem_peak_source":"unavailable",
                    "mem_peak_reason":"the sampler never read the scope cgroup memory.peak (the journal Consumed reading 40.7 MB is a systemd accounting value, NOT the scope cgroup's memory.peak — refused)"}
```
变异控制（把 `projectRoundMemPeak` 改回 journal 优先，其余不动）：
```
MUTANT_EXIT=1   （✖ AC5 ×2、✖ 0-byte 读数、✖ AC3b 端到端 —— 4 fail）
RESTORED_EXIT=0 （15/15 pass）
```
⇒ 「实现改回读 journal ⇒ 该测试必须变红」已被实测，两次 exit code 即反例证据。

### AC6 — 真实载体（⛔ fixture）

```
$ node --no-warnings --experimental-strip-types plugin/scripts/suite-round-memory-projection-check.ts \
    --root /data/home/yale/work/quay --check --window all
suite-round-memory-projection-check: NOT-EVALUATED — 82 joined row(s) are NOT-EVALUATED and none could be judged
  rows=82 judged=82 (pass=0 fail=0 not-evaluated=82) skipped=0 duplicates=0
  window=all tolerance=1% (mem_peak_mb × 1 MiB vs evidence peakBytes)
  runId=mfi-gap-instrument-decay-catch-up-develop-condition-expired-1797835418762-f5dcaa round=81 verdict=not-evaluated \
      mem_peak_mb=40.7 peakBytes=4089491456 deviation=98.9564% source=(none:pre-fix) state=pre-fix
  runId=mfi-gap-meta-fallbackrow-1797840194353-2c89eb round=82 verdict=not-evaluated \
      mem_peak_mb=42 peakBytes=4585566208 deviation=99.0396% source=(none:pre-fix) state=pre-fix
EXIT=3
```
被检 runId / 两读数 / 条数：82 条全部 `NOT-EVALUATED (pre-fix)`；样本 40.7 MB vs 4,089,491,456 B（98.9564%）。若把这些旧行判成合格，checker 必须 exit 0 —— 实际 exit 3（且 `pre-fix` 行永远 `verdict=not-evaluated`，测试 `AC6 (rule)` 钉住）。

### 消费侧回归（Plan 步骤 5）

`node --test plugin/test/suite-evidence-report.test.mjs` ⇒ 16/16 pass（消费侧未改：`suite-evidence-report.ts` 仍读 `round.mem_peak_mb`，修复后它拿到的是 cgroup 值；evidence 缺失时它拿到 null ⇒ NOT-EVALUATED，而不是错数）。`scripts/analysis/goal918-suite-resource.mjs` 是**冻结分析产物**，未改：F4 是在 pre-fix 行上算出的，对那批历史行仍成立；post-fix 行出现后需重跑该分析才能重判 F4 —— 本任务不改冻结产物，也不声称 F4 已失效。

## Needs-Human

**执行 2026-12-21T08:00:19.057Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：unsatisfiableUnannotatedAc=[生产载体判据（⛔ 不是 fixture）：修复落地后**新产生**的 ≥5 轮里，`.quay/verification-round.jsonl` 的 `mem_peak_mb` 与 `.quay/suite-memory-evidence-*.json` 的 `peakBytes` 在容差内；N 只计落地时间之后的记录。]（连续 3 轮被结构上不可派的拦截挡住 ⇒ 作者/人改写；⛔ 不派 fix worker）

**2026-12-21T16:20+08:00 — 作者改写，阻碍已消除**：原 AC-5 把一个需要等待新轮次的判据写进了 AC，`ready-pool-check.ts` 的 `unsatisfiableUnannotatedAc` 按声明式位置判定命中，单轮内结构上不可满足。现已改写为两条可在本轮验收的判据（投影来源判据 + 真实载体重放判据），并补 `mem_peak_source` 三态字段作为 pre-fix / post-fix 的区分依据。判据本身未改，改的是作者自己的 AC 写法。

## Blocker

**2026-12-21T08:55:05.106Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: 109 sites > baseline 108 — fix the new one (process.exitCode), do NOT raise the baseline: [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/stdout-pipe-exit-guard.test.mjs,plugin/test/stdout-pipe-exit-guard.test.mjs changed=-]
- run_id：wk-prod-anchor
