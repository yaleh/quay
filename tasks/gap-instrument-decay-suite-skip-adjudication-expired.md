---
id: gap-instrument-decay-suite-skip-adjudication-expired
title: "instrument-decay: suite-skip 的 rate-stopped 裁定于 2026-11-22 过期且证据句已失效 —
  复核续期并修掉依赖生产日期的墙钟控制"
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

**Finding（2026-12-13T17:28Z 实读，主检出 `/data/home/yale/work/quay`，HEAD `fd77b35a2`，分支 `author`）。**
`node --experimental-strip-types plugin/scripts/instrument-decay-check.ts --carrier fan-in-step-trace.jsonl --no-block --json`：

```
ok:false evaluated:true decayedCount:1 adjudicatedCount:7 idleWindowExplainedCount:0 healthyCount:0 uncoveredCount:0
fan-in-step-trace.jsonl totalRecords=33575 freshest=2026-12-13T17:22:18.492Z groupCount=32
decayed:
  suite-skip  kind=rate-stopped count=137 lastWrite=2026-12-12T17:18:58.736Z
    detail="adjudication expired at 2026-11-22T00:00:00.000Z — re-review it (an adjudication is not a permanent exemption)"
adjudicated (7): verification-round-record / catch-up-develop(2027-01-08) / suite-recovery-certified /
  suite-recovery-accepted / suite-recovery-new-regression / suite-recovery-baseline-exempt /
  suite-recovery-exhausted — reviewAfter 为 2026-12-27 或 2027-01-08（均未过期）
```

**为什么现在才轮到 suite-skip**：Shape B 只对「当前被判定 rate-stopped」的分组评估裁定（`instrument-decay-check.ts:1568-1608`）。`gap-instrument-decay-fan-in-step-trace-adjudications-expired` 在 2026-12-12T05:05Z 复核时 suite-skip 末次写入是 2026-12-11T16:00:36Z、freshest=2026-12-11T21:21Z（间隔 <24h）⇒ 当时它根本没进 `decayed[]`，其早已过期的 `reviewAfter` 也就没被续期。现在一个 24.0555h 的间隔把它推过 24h 阈值（freshest − lastWrite = 24h + 199.756s），旧日期随即暴露。**它不是写手腐烂，但裁定记录确实过期，而且其证据句已经为假。**

**当前载体与写手实读**：

1. 写手路径在场：`plugin/scripts/worker-fan-in.ts:5241` 在 HEAD 仍执行 `traceSuiteEvent("suite-skip", { … reason: reuseSkip ? "develop-advance-doc-only-reuse" : "doc-only-delta" })`。
2. suite-skip 活着且频率不低：全历史 137 条（首条 2026-09-17T05:15:23.598Z），最近 30 天 38 条（2026-12-04T18:57:54.753Z → 2026-12-12T17:18:58.736Z）；写入间隔中位数 2.27h、p90 28.34h、最大 659.32h，136 个间隔中 16 个 >24h ⇒ 它是**节奏型**分组（doc-only 落地突发），不是「输入不再发生」。
3. 现有 `reason` 已为假：它称「末次写入 2026-10-23T08:42:04.648Z …… 此后 23 个含 ff 的落地（2026-10-25 实读）…… 跳过分支的输入没有再发生」。实读：此后又写了 38 条，末条 2026-12-12T17:18:58.736Z。
4. 裁定的条件仍然成立：直接执行 MANIFEST 里 suite-skip 的 `conditionCmd` ⇒ **exit 0**（末次 suite-skip 之后有 17 个任务含 ff；其中 0 个「含 ff 却无 suite-start」，排除末次 suite-skip 自己那次）⇒ 缺席的原因不是腐烂，条件读数没有被推翻。
5. 因此本次判决是「**裁定过期 + reason 证据过期**」，不是「writer-stopped」。修法是重新裁定并续期，**不是**把分组从读数里抹掉（硬规则 3b）。

**修法方向（只改裁定声明与测试控制，不改判定逻辑）**：

- `plugin/scripts/instrument-decay-check.ts` 的 `MANIFEST[0].adjudicated[]` 中 suite-skip 一条：
  - `reviewAfter`：`2026-11-22T00:00:00.000Z` → 落地当天起 14–18 天（沿既有先例；不早于落地日、不晚于落地日+30 天）。
  - `reason`：改写为**节奏型证据**（137 条 / 30 天 38 条 / 末次写入时刻与距今 / 中位 2.27h、p90 28.34h、16-of-136 >24h），并明确两点：① 写手路径在 `worker-fan-in.ts:5241` 且被持续执行；② 旧文的「输入没有再发生」为假，Shape B 触发只说明「本次读取时距上次 doc-only 落地 >24h」，是该组的正常节奏尾部。
  - `kind` 与 `conditionCmd` **不动**（条件今天 exit 0；它才是「真腐烂」的推翻器：任何含 ff 却无 suite-start 的落地 ⇒ 立即回到 `decayed[]`）。
  - ⛔ 不动其它 7 条裁定、不改 Shape B 判定逻辑、不加永久豁免开关、不新增机制。

**必须同批修掉的测试陷阱（否则任务落地即红）**：`plugin/test/instrument-decay-check.test.mjs:1288` 的墙钟负控制从**生产** `reviewAfter` 计算「已过期组」并要求过期臂非空。今天唯一提供该臂的正是 suite-skip（其余 7 条是 2026-12-27 / 2027-01-08，均在未来）⇒ 一旦把 suite-skip 续期，该用例的 `expiredGroups.length > 0` 断言就会失败。修法：把该控制改成**自给自足**——用 `manifestSpecWithGroupOverride("suite-skip", { reviewAfter: PAST })` 在进程内调用 `analyzeCarrier(dir, spec, DEFAULT_STALE_SECONDS)`（不传 `nowMs`，缺省即 `Date.now()` 墙钟），断言它回到 `decayed[]` 且 detail 点名过期；未过期臂用生产日期在同一时刻仍在 `adjudicated[]`。这样「墙钟走过 reviewAfter ⇒ 回到 decayed[]」的可证伪性不再依赖任何一条生产日期恰好过期（2026-12-27 之后任一日期运行仍绿）。

<!-- dedup-ref --> prior-claim: `gap-instrument-decay-fan-in-step-trace-adjudications-expired`（done；续期了 6 组 + catch-up-develop，明确未含 suite-skip，因为当时它未触发 Shape B）。prior-claim: `gap-instrument-decay-suite-incomplete-recovery-adjudications-expired`（done；覆盖 suite-incomplete / suite-recovery / suite-recovery-blocked 三组，不含 suite-skip）。相关但不同机制（均 done）：`gap-fan-in-step-trace-rate-stopped-adjudication`（这批裁定的最初落地）、`gap-instrument-decay-explained-absence-declarations`（suite-skip 裁定最初落地）、`gap-instrument-decay-rate-stopped-blind-to-carrier-idle-window`（第三态）。按硬规则 5b 在当前 HEAD 复核：MANIFEST 仍带 `reviewAfter=2026-11-22`、检测器仍把 suite-skip 列在 `decayed[]` ⇒ done ≠ absent，本次是**同组遗漏续期**，不是重复。合并判断 = separate：`task-granularity-advice.ts --touches plugin/scripts/instrument-decay-check.ts --touches plugin/test/instrument-decay-check.test.mjs --json` 的 `peers=[]`（无 open 任务 Touches 重叠），且本次额外要求改写测试控制，独立验收。

## AC

- [x] AC1（现状复现，机器面）主检出跑 `node --experimental-strip-types plugin/scripts/instrument-decay-check.ts --carrier fan-in-step-trace.jsonl --no-block --json`，断言：`decayedCount === 1`；`decayed[0].group === "suite-skip"`；`decayed[0].kind === "rate-stopped"`；`decayed[0].detail` 匹配 `/adjudication expired at 2026-11-22T00:00:00\.000Z/`；`adjudicated[]` 恰为其余 7 组且每条 `reviewAfter` 晚于判定时刻。贴 `decayed[]` 全文、`freshest`、`totalRecords`。判据可假：若执行时 suite-skip 恰好未越过 24h 阈值，`decayedCount` 会为 0，以实跑为准并在 Evidence 写明（此时改用 `plugin/test/instrument-decay-check.test.mjs` 的同夹具读数证明该裁定的 reviewAfter 仍过期）。

- [x] AC2（载体活性直接量）从 `.quay/fan-in-step-trace.jsonl` 统计（排除 `kind:"goal-merge"`）：suite-skip 总条数、最近 30 天条数、末次写入时刻、写入间隔中位数/p90/最大间隔。断言：末次写入晚于 2026-12-01 且最近 30 天 ≥20 条；贴出末 5 条（ts/task/reason）。判据可假：写手真死时这些读数会取到相反值。

- [x] AC3（条件仍成立）从 `MANIFEST[0].adjudicated[]` 取出 suite-skip 的 `conditionCmd`，在仓库根 `sh -c` 执行，断言 **exit 0**；同时打印窗口内「含 ff 的任务数」与「含 ff 却无 suite-start 且非末次 suite-skip 自身的任务数」（后者必须为 0）。贴命令与输出。⛔ 任一数取反 ⇒ 止损：本任务改按写手腐烂处理，不得续期。

- [x] AC4（机制落点）只改 `MANIFEST[0].adjudicated[]` 中 suite-skip 一条：`reviewAfter` 更新为落地当天起 14–18 天；`reason` 按 AC2/AC3 的实读改写（写明写手行号、137/38 条、末次写入、节奏统计，并点明旧「输入没有再发生」为假）。`kind`、`conditionCmd`、其余 7 条裁定与 Shape B 判定逻辑一律不动。贴 `git diff`。

- [x] AC5（测试控制去时间依赖）在 `plugin/test/instrument-decay-check.test.mjs` 把墙钟负控制改成自给自足：用 `manifestSpecWithGroupOverride("suite-skip", { reviewAfter: PAST })` 在进程内以 `Date.now()`（不传 `nowMs`）调用 `analyzeCarrier`，断言 suite-skip 回到 `decayed[]` 且 detail 匹配 `/adjudication expired at 2026-10-01/`；未过期臂（生产 `reviewAfter`）在同一时刻仍在 `adjudicated[]`。断言不再要求「生产里恰有一条过期」。贴 diff 与该用例 TAP 输出（`ok 1`）。

- [x] AC6（正/负控制）① 正：改动后按墙钟跑 AC1 命令，断言 suite-skip **不再**带过期 detail 出现在 `decayed[]`；若此刻它仍 rate-stopped，必须出现在 `adjudicated[]`、`state:"explained-absent"`、count/lastWrite 与 AC1 相同（不得从读数消失）。② 负：`--now <新 reviewAfter + 1 天>` 重放同一份载体，断言 suite-skip 回到 `decayed[]` 且 detail 点名**新**的过期时刻。贴两次 `--json` 的相关字段。

- [x] AC7（回归）`node --test --test-reporter=tap plugin/test/instrument-decay-check.test.mjs` 全绿（尤其 `墙钟走过 reviewAfter` 与 `生产 MANIFEST 负控制 ①`）；贴 `# pass` / `# fail` 行。

## DoD

- `develop` 的 `plugin/scripts/instrument-decay-check.ts` 中 suite-skip 的 `reviewAfter` 晚于落地日（非永久豁免），`reason` 的每一条证据句都能在落地时刻从 `.quay/fan-in-step-trace.jsonl` 重新取到（137/38、末次写入、中位/p90、写手行号）。
- 在落地后的主检出具真实读数：AC1 命令不再把 suite-skip 判为「adjudication expired」；`--now reviewAfter+1d` 能把它打回 `decayed[]`（续期不是白名单）。
- 测试文件全绿，且墙钟控制不再依赖任何一条生产日期恰好过期（在 2026-12-27 之后任一日期运行仍绿）。
- 本任务的 AC 全部有可复现命令输出，任务体文件随分支落地。

## Touches

- plugin/scripts/instrument-decay-check.ts
- plugin/test/instrument-decay-check.test.mjs
- tasks/gap-instrument-decay-suite-skip-adjudication-expired.md

## Dark Axis

- 该轴仍暗，理由：L_S（行为方差/变异体）本轮没有新增读数——本任务只改一条裁定的日期/理由与一个测试控制，不触碰 suite 判定逻辑；L_D/L_G 无新增依赖边或模块，读数照记不因「不是我的」略去。

## Blocker

**2026-12-13T22:34:22.061Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: [green exit] the sibling run's namespace is untouched [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/full-suite-runner-provider-home-isolation.test.mjs,plugin/test/agy-stage1-adapter.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：bc44afd6-c2df-4d79-86f8-a07bd7878648

## Evidence

**2026-12-14T00:50Z 复核（worktree `gap-instrument-decay-suite-skip-adjudication-expired`，分支 `task/gap-instrument-decay-suite-skip-adjudication-expired`，已 merge develop `d50031ce9` 后 HEAD；读数一律来自 `/data/home/yale/work/quay/.quay/fan-in-step-trace.jsonl` 与 worktree 内代码）。**

- **AC1 — 现状复现（pre-change 声明）**。生产载体今天已不再把 suite-skip 判为 rate-stopped（freshest `2026-12-14T00:39:48.845Z`，末次 doc-only 落在 24h 内），故用**改动前的检查器**（`72ab7b2d0^:plugin/scripts/instrument-decay-check.ts`，其 MANIFEST 仍带 `reviewAfter=2026-11-22`）对 AC1 时刻的载体快照重放（`.quay/fan-in-step-trace.jsonl` 中 `ts ≤ 2026-12-13T17:22:18.492Z` 的 33,575 行）；快照目录 `git init` 成空仓库（catch-up-develop 的 conditionCmd 需要 `git branch --list goal/*` 为空——未 init 时它会因「不是 git 仓库」而 decay，那是快照伪影，非本任务结论）：
  ```
  node --experimental-strip-types instrument-decay-check.ts --root <snapshot> --carrier fan-in-step-trace.jsonl --no-block --now 2026-12-13T17:22:19.000Z --json
  → exit 0, decayedCount=1, adjudicatedCount=7, totalRecords=33575, freshest=2026-12-13T17:22:18.492Z
  decayed[0] = {group:"suite-skip", kind:"rate-stopped",
                detail:"adjudication expired at 2026-11-22T00:00:00.000Z — re-review it (an adjudication is not a permanent exemption)"}
  adjudicated = verification-round-record / catch-up-develop / suite-recovery-{certified,accepted,new-regression,baseline-exempt,exhausted}
  ```
  四条断言（`decayedCount===1`、`group==="suite-skip"`、`kind==="rate-stopped"`、detail 匹配 `/adjudication expired at 2026-11-22T00:00:00\.000Z/`）全部成立，`adjudicated[]` 恰为其余 7 组且 reviewAfter（2026-12-27 / 2027-01-08）均晚于判定时刻。

- **AC2 — 载体活性直接量**（排除 `kind:"goal-merge"`）：总 **138** 条（首条 `2026-09-17T05:15:23.598Z`），末次写入 **`2026-12-13T18:19:04.264Z`**，最近 30 天 **39** 条；137 个写入间隔：中位 **2.27h** / p90 **28.34h** / 最大 **659.32h**，其中 **17** 个 >24h。断言「末次写入晚于 2026-12-01」与「最近 30 天 ≥20」均成立。末 5 条：
  ```
  2026-12-12T12:00:49.523Z  gap-goal918-complexity-matched-main-metric                 doc-only-delta
  2026-12-12T12:26:31.806Z  gap-goal918-maintain-disposition-not-read-by-any-ac        doc-only-delta
  2026-12-12T12:31:39.357Z  gap-goal918-maintain-disposition-not-read-by-any-ac        doc-only-delta
  2026-12-12T17:18:58.736Z  gap-meta-runthroughputabrefreshround                       develop-advance-doc-only-reuse
  2026-12-13T18:19:04.264Z  gap-meta-producerbindingguard                              doc-only-delta
  ```
  写手路径复核：`plugin/scripts/worker-fan-in.ts:5276` 仍执行 `traceSuiteEvent("suite-skip", …)`。

- **AC3 — 条件仍成立**：从 `MANIFEST[0].adjudicated[]` 取 suite-skip 的 `conditionCmd`，仓库根 `sh -c` 执行 ⇒ **exit 0**；窗口（末次 suite-skip `2026-12-13T18:19:04.264Z` 之后）内**含 ff 的任务 6 个**、其中**「含 ff 却无 suite-start 且非末次 suite-skip 自身」0 个**。逐个：`gap-meta-producerbindingguard`（start=false，即末次 suite-skip 自己）、`gap-develop-baseline-fix-20261213t1307z`、`gap-native-cli-task-edit-unknown-flag-silent-success`、`gap-unchecked-item-multiline-annotation`、`gap-suite-refusal-counts-as-retryable-red`、`gap-adopted-orphan-reason-carries-fan-in-attribution`（后 5 个 start=true）。止损条件未触发。

- **AC4 — 机制落点**：`git diff develop...HEAD -- plugin/scripts/instrument-decay-check.ts` 只动 suite-skip 一条：`reviewAfter` `2026-11-22T00:00:00.000Z` → **`2026-12-29T00:00:00.000Z`**（落地日 2026-12-14 + 15 天），`reason` 改写为节奏型证据（138/39 条、末次写入、中位 2.27h/p90 28.34h/17-of-137 >24h、写手行号 `worker-fan-in.ts:5276`）并点明旧「输入没有再发生」为假；`kind:"conditional-on-input"`、`conditionCmd`、其余 7 条裁定与 Shape B 判定逻辑**未动**（`git diff` 只含该条 + 其注释；分支提交 `72ab7b2d0`、`efd08f43f`）。

- **AC5 — 测试控制去时间依赖**：`plugin/test/instrument-decay-check.test.mjs` 的墙钟负控制改为自给自足：① 过期臂用 `manifestSpecWithGroupOverride("suite-skip", { reviewAfter: PAST /* 2026-10-01 */ })` 在进程内以 `Date.now()`（不传 `nowMs`）调用 `analyzeCarrier` ⇒ suite-skip 回到 `decayed[]`，detail 匹配 `/adjudication expired at 2026-10-01/`；② 未过期臂用生产 `reviewAfter` 在同一墙钟时刻仍留在 `adjudicated[]`（`state:"explained-absent"`、`condition.exitCode=0`、`lastWriteMs=OLD`）；③ 另加「生产声明已续期」断言（无时钟依赖）与 ④「CLI 不给 `--now` 时与进程内墙钟读数逐组一致」。TAP：`ok 59 - CLI 负控制 — 不给 --now：墙钟走过 reviewAfter ⇒ 裁定回到 decayed[]、exit 1（夹具钉死不等于关掉过期）`。

- **AC6 — 正/负控制**。
  ① 正（墙钟、生产载体）：`decayedCount=0`，suite-skip **不再**带过期 detail 出现在 `decayed[]`；它此刻并未 rate-stopped（末次写入距 freshest <24h），故不入两组。为了证明「续期后若仍 rate-stopped，它进 `adjudicated[]` 而非从读数消失」，在同一 AC1 快照上以 `--now 2026-12-13T17:22:19.000Z` + **新** MANIFEST 重放：`decayedCount=0, adjudicatedCount=8`，suite-skip = `{state:"explained-absent", count:137, lastWrite:"2026-12-12T17:18:58.736Z", reviewAfter:"2026-12-29T00:00:00.000Z", condition.exitCode:0}` —— count/lastWrite 与 AC1 完全相同。
  ② 负：同一快照 `--now 2026-12-30T00:00:00.000Z`（新 reviewAfter + 1 天）⇒ suite-skip 回到 `decayed[]`，detail 点名**新**的过期时刻 `adjudication expired at 2026-12-29T00:00:00.000Z`（同一次重放里其余 6 组也因 2026-12-27 过期，如实记录，不臆测）。续期不是白名单。

- **AC7 — 回归**：`node --test --test-reporter=tap plugin/test/instrument-decay-check.test.mjs` ⇒ `# tests 82 / # suites 0 / # pass 82 / # fail 0`（在 merge develop 与 reason 改写之后重跑）。

- **上一轮 suite 红的三份文件（delta 无关，复跑核过）**：`plugin/test/full-suite-runner-provider-home-isolation.test.mjs` 单独跑 `# tests 5 / # pass 5`（含失败的 AC5 ⇒ 绿；该文件注册为 @load-sensitive，全量并发下沉降），`plugin/test/agy-stage1-adapter.test.mjs` 单独跑 `# tests 46 / # pass 46`（含失败的 D1 ⇒ 绿）；两者都不在本任务 Touches/diff 内（delta-relatedness = UNRELATED），且本次 merge develop 已带入 develop 对这两份文件的修改。`plugin/test/goal918-carrier-criteria-three-state.test.mjs` 的 8 条红已列在 develop baseline red set（`.quay/develop-red-set.json`）中（baseline-red 豁免）。

- **scoped gate / anti-drift**：`bash scripts/test.sh --for-task gap-instrument-decay-suite-skip-adjudication-expired --allow-thin` ⇒ **EXIT=0**（`instrument-decay-check.test.mjs` 82/82 pass；静态相位 `task-contract-check: no violations` / `violations: 0` / `mirror-pair-drift-check: PASS` / split-or-commit `PASS`；advisory 项非阻断）。首次跑 exit 3 = `PREBUILT_DIST_STALE`（worktree 的 dist 落后于 `packages/quay/src/cli/flags.ts`），按脚本提示在 worktree 内重建三条命令后复跑即绿——非本任务缺陷，如实记录。`anti-drift-touches-check.ts --merge-target develop` ⇒ `ANTI-DRIFT OK — 3 actual file(s), all within declared Touches (3 glob(s))`。