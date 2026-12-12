---
id: gap-instrument-decay-suite-incomplete-recovery-adjudications-expired
title: "instrument-decay: fan-in-step-trace.jsonl 的 3 个 rate-stopped
  分组（suite-incomplete / suite-recovery / suite-recovery-blocked）裁定于 2026-11-22
  过期 — 复核后刷新 reviewAfter"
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

**Finding（2026-12-12 复核实读，主检出 `/data/home/yale/work/quay`）。**
`node --experimental-strip-types plugin/scripts/instrument-decay-check.ts --carrier fan-in-step-trace.jsonl --no-block --json`

```
decayedCount=3  adjudicatedCount=7  totalRecords=32539  freshest=2026-12-12T13:24:41.124Z  groupCount=32
decayed:
  suite-incomplete        count=153  lastWrite=2026-12-11T09:48:52.378Z
  suite-recovery          count=161  lastWrite=2026-12-11T09:50:53.356Z
  suite-recovery-blocked  count=85   lastWrite=2026-12-11T09:50:53.356Z
每条 detail 均为：adjudication expired at 2026-11-22T00:00:00.000Z — re-review it (an adjudication is not a permanent exemption)
```

三条裁定（MANIFEST `adjudicated[]` 的 `suite-incomplete` / `suite-recovery` / `suite-recovery-blocked` 三项）`kind` 均为 `conditional-on-input`，`reviewAfter` 停在 `2026-11-22T00:00:00.000Z`，已过期约 20 天。

**复核定论：成因仍然成立，应续期；不是写手腐烂，也不是「触发长期不发生」。**

- **写手路径在 HEAD 上仍在**：`plugin/scripts/worker-fan-in.ts:4748` 写 `suite-incomplete`；`:4846` / `:4859` / `:4875` 写 `suite-recovery`；`:4984` 写 `suite-recovery-blocked`。
- **直接重跑两条既有条件命令，均 exit 0**：
  - `SUITE_INCOMPLETE_TRIGGER_CMD`（suite-incomplete 的触发输入读数，读 `.quay/verification-round.jsonl` 的原轮 `notEvaluated`）：窗口内没有「一轮真的没得出完整结论」却未在 120s 内留痕的原轮。
  - `RECOVERY_LADDER_CONDITION_CMD`（suite-recovery / suite-recovery-blocked 共用）：最近一次降档/耗尽之后，每条 `suite-incomplete` 都等到了同 task 的认证。
- **载体侧佐证**：自末次写入 `2026-12-11T09:50:53.356Z` 之后共 47 条 `suite-end`（33 条 ok:true / 14 条 ok:false）；14 条红全部走 rerun 路径（14 条 `rerun`、7 条 `baseline-red-exempt`、2 条 `suite-rerun-green`），**0 条 `suite-incomplete` / `suite-recovery` / `suite-recovery-blocked`** ⇒ 恢复阶梯的触发（incomplete / OOM）确实没有发生，红是普通红。
- **节奏判据**：末次写入距今约 27.5h，而三组自身历史最大写入间隔分别为 575.0h / 616.9h / 616.1h ⇒ 远未超出自身节奏，不满足「触发未发生远超自身节奏」的立案条件（若是 writer rot，缺口不会只比 24h 线多 3.5h 且远端仍有一串同源写入）。

**为何仍要立案，而不是只报告裁定。** 裁定已过期 ⇒ 检测器当前把三组放进 `decayed[]`（读数仍暗）。上一轮同类任务 `gap-instrument-decay-fan-in-step-trace-adjudications-expired`（done）只续期了它当时读数里的 6 组，未覆盖这三组（它们当时尚未越过 Shape B 的 24h 伴生陈旧线）；这是同一机制的兄弟实例遗漏（硬规则 5b）。不续期，`decayedCount=3` 会持续为红；而「不算腐烂」也不得等于「从读数里消失」（硬规则 3b）。

<!-- dedup-ref --> prior-claim: `gap-instrument-decay-fan-in-step-trace-adjudications-expired`（done；同机制：本载体的过期裁定复核 + 续期，但它覆盖的 6 组不含本任务的三组）。相关但不同机制：`gap-instrument-decay-explained-absence-declarations`、`gap-instrument-decay-suite-recovery-groups-unadjudicated`（均 done，建立这些裁定的机制本身）。合并检查：`task-granularity-advice.ts --touches plugin/scripts/instrument-decay-check.ts` 的 `peers=[]` ⇒ 无打开 peer，kept separate（本任务只刷新这三组的 `reviewAfter`，不改判定逻辑）。

## AC

- [x] AC1（现状复现，机器面）主检出跑 `node --experimental-strip-types plugin/scripts/instrument-decay-check.ts --carrier fan-in-step-trace.jsonl --no-block --json`，断言 `decayedCount === 3`；`decayed[]` 的分组集合恰为 {suite-incomplete, suite-recovery, suite-recovery-blocked}；每条 `detail` 匹配 `/adjudication expired at 2026-11-22T00:00:00.000Z/`。贴出 `decayed[]` 全文（group/count/lastWrite/detail）、`freshest`、`totalRecords`。判据可假：任一条恢复写入或已续期，读数即改变。
- [x] AC2（conditional-on-input：直接重跑条件）在仓库根逐一执行 `SUITE_INCOMPLETE_TRIGGER_CMD`（suite-incomplete）与 `RECOVERY_LADDER_CONDITION_CMD`（suite-recovery / suite-recovery-blocked 共用），断言 **exit 0**；贴出每条命令与 exit 码/输出。判据可假：任一条件 exit≠0 ⇒ 该组「成因已消失」，改按写手/触发修复收口，**不得续期**。
- [x] AC3（写手路径在 HEAD 上仍在）用 `grep -n` 断言 `plugin/scripts/worker-fan-in.ts` 的 :4748 写 `suite-incomplete`、:4846/:4859/:4875 写 `suite-recovery`、:4984 写 `suite-recovery-blocked`；贴出命中行。判据可假：任一路径消失/改名 ⇒ 该组是写手腐烂，不得续期。
- [x] AC4（机制落点）只改 MANIFEST `adjudicated[]` 中这三组的 `reviewAfter`：新值取本次提交当天起 14–18 天（沿既有先例），不早于提交日、不晚于提交日 + 30 天；`reason` 按本轮复核读数更新（写明两条条件命令 exit 0、末次写入时刻与距今、历史最大间隔）。**不改 Shape B 判定逻辑、不改任何 `conditionCmd`、不加永久豁免开关、不动其它组。** 贴 `git diff`。
- [x] AC5（正负控制：读数不消失 + 过期仍然生效）① 正控制：改动后按墙钟跑同一条 detector 命令，断言这三组从 `decayed[]` 移动到 `adjudicated[]`，并带 **与 AC1 相同的 count/lastWrite**（⛔ 不得因「不算腐烂」从读数消失，硬规则 3b）。② 负控制：`--now <新 reviewAfter + 1 天>` 重放同一份载体，断言这三组回到 `decayed[]`、detail 点名新的过期时刻，且 `adjudicatedCount` 相应减少——证明续期不是永久白名单。贴两次 `--json` 的相关字段。
- [x] AC6（回归）`bash scripts/test.sh --for-task gap-instrument-decay-suite-incomplete-recovery-adjudications-expired` 通过（含 `plugin/test/instrument-decay-check.test.mjs`；其现有的过期负控制用例必须仍绿）；贴 scoped 静态检查与命中文件的 tests/pass/fail。

## DoD

- [x] AC1–AC6 全绿；改动只在 `plugin/scripts/instrument-decay-check.ts`、`plugin/test/instrument-decay-check.test.mjs`（仅当需要补用例时）与 `tasks/<本任务 id>.md`（经 task_write）。
- [x] **真实载体读数（不是 fixture 回显）**：AC5① 的「三组进入 `adjudicated[]` 且 count/lastWrite 与 AC1 相同」由生产 `.quay/fan-in-step-trace.jsonl` 实跑产生，并贴出运行时刻、`freshest` 与三组的 count/lastWrite。
- [x] 三组的复核读数落在任务体内（两条条件命令的 exit 码、末次写入时刻、历史最大间隔、写手行号），不靠会话转述。

## 验证记录（2026-12-12 本轮实跑）

> 执行序：AC1/AC2/AC3 在**改动前**的主检出上复现（这三条判据可假，必须先在未改动的状态取读数）；AC4 落改动；AC5①/② 用**改动后**的代码对**生产载体**重跑（② 用 `--now` 重放）；AC6 是 merge develop 之后 worktree 的 scoped 门。

### AC1 — 现状复现（改动前，主检出 /data/home/yale/work/quay）

命令：`node --experimental-strip-types plugin/scripts/instrument-decay-check.ts --carrier fan-in-step-trace.jsonl --no-block --json` ⇒ exit 0

```
decayedCount=3  adjudicatedCount=7  totalRecords=32540  freshest=2026-12-12T13:37:35.418Z  groupCount=32
decayed:
  {"group":"suite-incomplete","kind":"rate-stopped","count":153,"lastWrite":"2026-12-11T09:48:52.378Z","detail":"adjudication expired at 2026-11-22T00:00:00.000Z — re-review it (an adjudication is not a permanent exemption)"}
  {"group":"suite-recovery","kind":"rate-stopped","count":161,"lastWrite":"2026-12-11T09:50:53.356Z","detail":"adjudication expired at 2026-11-22T00:00:00.000Z — re-review it (an adjudication is not a permanent exemption)"}
  {"group":"suite-recovery-blocked","kind":"rate-stopped","count":85,"lastWrite":"2026-12-11T09:50:53.356Z","detail":"adjudication expired at 2026-11-22T00:00:00.000Z — re-review it (an adjudication is not a permanent exemption)"}
```

### AC2 — 两条条件命令直接重跑（仓库根，改动前）

| 命令 | 覆盖组 | exit |
|---|---|---|
| `SUITE_INCOMPLETE_TRIGGER_CMD`（从 `MANIFEST[0].adjudicated[]` 逐字取出；读 `.quay/verification-round.jsonl` 的原轮 `notEvaluated`） | suite-incomplete | **0** |
| `RECOVERY_LADDER_CONDITION_CMD`（两组共用**同一条** `conditionCmd`） | suite-recovery / suite-recovery-blocked | **0** |

两条命令都只以 exit code 表态（无 stdout）。

### AC3 — 写手路径在 HEAD 上仍在（`grep -n` 原文）

```
4748:          traceSuiteEvent("suite-incomplete", {
4846:              traceSuiteEvent("suite-recovery", {
4859:              traceSuiteEvent("suite-recovery", {
4875:              traceSuiteEvent("suite-recovery", {
4984:            traceSuiteEvent("suite-recovery-blocked", {
```

（文件 `plugin/scripts/worker-fan-in.ts`；merge develop 之后复核同一组行号未变。）

### 复核读数（写进 `reason` 的几个量，2026-12-12 实读）

| 组 | count | lastWrite | 距今 | 历史最大写入间隔 | 写手 |
|---|---|---|---|---|---|
| suite-incomplete | 153 | 2026-12-11T09:48:52.378Z | 27.8h | 575.0h（2026-11-17T10:49:54.401Z → 2026-12-11T09:48:52.378Z） | worker-fan-in.ts:4748（进入判定 :4738，判定函数 :849） |
| suite-recovery | 161 | 2026-12-11T09:50:53.356Z | 27.8h | 616.9h（2026-11-15T16:57:53.801Z → 2026-12-11T09:50:53.356Z） | worker-fan-in.ts:4846/:4859/:4875 |
| suite-recovery-blocked | 85 | 2026-12-11T09:50:53.356Z | 27.8h | 616.1h（2026-11-15T17:43:28.873Z → 2026-12-11T09:50:53.356Z） | worker-fan-in.ts:4984 |

三组静默都远未超过各自的历史最大写入间隔 ⇒ 触发确实未发生，不是写手腐烂。

### AC4 — 机制落点（`git diff develop...HEAD`）

只改 `MANIFEST[0].adjudicated[]` 这三组的 `reason` 与 `reviewAfter`：`2026-11-22T00:00:00.000Z` → `2026-12-27T00:00:00.000Z`（提交日 2026-12-12 + 15 天，落在 14–18 天窗口内）。`kind`、`conditionCmd`、Shape B 判定逻辑与其它组**一律未动**：

```
$ git diff develop...HEAD --stat
 plugin/scripts/instrument-decay-check.ts | 43 ++++++++++++++++++--------------
 1 file changed, 24 insertions(+), 19 deletions(-)
```

### AC5 — 正/负控制（改动后的代码 × 生产载体 `.quay/fan-in-step-trace.jsonl`）

运行时刻 `2026-12-12T13:43:47Z`。命令与 AC1 同一条，只是脚本换成 worktree 里改动后的那一份、`--root` 指回主检出（`--root` 是 detector 的既有参数；读的仍是生产载体）。

**① 正控制（墙钟）** ⇒ exit 0，`decayedCount=0`、`adjudicatedCount=10`，三组进入 `adjudicated[]` 且 count/lastWrite 与 AC1 **逐字相同**：

```
freshest=2026-12-12T13:43:04.095Z  totalRecords=32570
suite-incomplete        count=153 lastWrite=2026-12-11T09:48:52.378Z state=explained-absent reviewAfter=2026-12-27T00:00:00.000Z conditionExit=0
suite-recovery          count=161 lastWrite=2026-12-11T09:50:53.356Z state=explained-absent reviewAfter=2026-12-27T00:00:00.000Z conditionExit=0
suite-recovery-blocked  count=85  lastWrite=2026-12-11T09:50:53.356Z state=explained-absent reviewAfter=2026-12-27T00:00:00.000Z conditionExit=0
```

**② 负控制（`--now 2026-12-28T00:00:00.000Z` = 新 reviewAfter + 1 天，重放同一份载体）** ⇒ exit 0，`decayedCount=9`、`adjudicatedCount=1`（正控制 10 → 1），三组回到 `decayed[]` 且 detail 点名**新的**过期时刻：

```
suite-incomplete        DECAYED count=153 lastWrite=2026-12-11T09:48:52.378Z detail=adjudication expired at 2026-12-27T00:00:00.000Z — re-review it (an adjudication is not a permanent exemption)
suite-recovery          DECAYED count=161 lastWrite=2026-12-11T09:50:53.356Z detail=adjudication expired at 2026-12-27T00:00:00.000Z — re-review it (an adjudication is not a permanent exemption)
suite-recovery-blocked  DECAYED count=85  lastWrite=2026-12-11T09:50:53.356Z detail=adjudication expired at 2026-12-27T00:00:00.000Z — re-review it (an adjudication is not a permanent exemption)
```

⇒ 续期不是永久白名单：墙钟走过 2026-12-27 之后，同一份声明自己回到 `decayed[]`。

### AC6 — 回归（scoped 门，worktree，merge develop 之后）

`bash scripts/test.sh --for-task gap-instrument-decay-suite-incomplete-recovery-adjudications-expired --allow-thin` ⇒ **exit 0**。`--allow-thin` 不是自选：`.quay/config.yml` 的 `loop.scoped_command` 就把它声明为 fan-in 的 scoped 门，即 fan-in 将跑的**同一条**命令。

```
EARLY_GATE_END: early-import-graph-check verdict=pass
  import-graph-check: files=679 edges=2029 (value 1860 / type 169) valueSccs=0 typeSccs=0 reverseEdges=0
== scoped static checks (change-relevant tier; the complete set still runs in the full-suite gate) ==
  … 全部 PASS（含 task-contract-check / malformed-task-check / touches-one-entry-one-path-check /
    test-impl-census-check / concurrency-literal-check / worktree-namespace-literal-check …）
ℹ tests 82
ℹ pass 82
ℹ fail 0
```

命中的测试文件是 `plugin/test/instrument-decay-check.test.mjs`（82 个用例全过），其中包括
`CLI 负控制 — 不给 --now：墙钟走过 reviewAfter ⇒ 裁定回到 decayed[]、exit 1` —— 它从生产 MANIFEST
**自己算**过期/未过期两组并要求两臂都非空，所以本次续期没有把「过期仍然生效」这条性质弄哑。

### ADR-007 暗轴记录

- L_D import-graph-check: valueSccs=0 typeSccs=0 reverseEdges=0 (files=679 edges=2029, value=1860 type=169) — scoped 门 `early-import-graph-check` 的直接量（本分支 merge develop 之后的树）。
- L_G archguard: cycles=0 god-packages=23 — `archguard_detect_cycles`（package scope，`evaluated:true`、`maxScc:1`）与 `archguard_detect_god_packages` 本轮实读；快照 `generatedAt=2026-12-12T13:28:25Z`，archguard 自报 `staleness.status="stale"`（该快照早于主检出 HEAD）。本任务只改一个常驻检测器的裁定日期与理由文案：不新增模块、不新增依赖边，故 god-packages 的 23 个都是既存项，与本改动无因果关系（读数照记，不因为「不是我的」而略去）。
- 该轴仍暗,理由:L_S（行为方差/变异体）本轮没有新增读数——本任务是裁定续期、不触碰 suite 判定逻辑，L_S 的暗是范围外而非本次引入。

## Touches

- plugin/scripts/instrument-decay-check.ts
- plugin/test/instrument-decay-check.test.mjs
- tasks/gap-instrument-decay-suite-incomplete-recovery-adjudications-expired.md
