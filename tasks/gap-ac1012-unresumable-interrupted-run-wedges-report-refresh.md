---
id: gap-ac1012-unresumable-interrupted-run-wedges-report-refresh
title: producer 变更后 GOAL-920 载体永远刷不上：不可 resume 的中断 run 在 runReportPipeline ①
  抛错，report-refresh 每轮在写相之前失败（AC-1012 常红）
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1012
---
## Finding

**结论**：AC-1012 的**读侧已成立、写侧永不收敛**。`packages/quay/src/report/report-service.ts` 在本轮之前变为 `d1eb12e5…` 之后，`report-refresh` 例程每轮都被 `producerForces` **正确**触发（Fact 里 `carrierProducerSha=a269c17344f3` / `onDiskProducerSha=d1eb12e53b57`），但**没有一轮能走到写相**：`runReportPipeline`（`plugin/scripts/report-refresh-routine.ts:404-415`）第 ① 步「先 resume 所有中断 run，再准备新 run」在**第一个** resume 非干净成功的 run 上直接 `throw`，因此该轮永远到不了 `prepareReportRun`。盘上现存两个 `running` 孤儿 run，各自带失败的真实 map 调用 ⇒ ① 每轮必抛 ⇒ 载体永远不被重写 ⇒ AC-1012 常红。

**本轮实测读数（2026-12-21 ~21:45 +0800，主检出 `/data/home/yale/work/quay`，逐字可复跑）**

```
$ git hash-object packages/quay/src/report/report-service.ts
d1eb12e53b570095c141664eb7c64e87ad254b49        # commit ecd3b3044 的 blob
$ node -e "…读 .quay/report-goal-920.json…"
generatedAt=2026-12-21T01:05:41.196Z
producerBinding.producerSha=a269c17344f3f4ec0125c79feead3fd3d937683b   # commit 4e7317292 的 blob
$ node packages/quay/bin/quay.js goal gate AC-1012 --json
verdict=fail  reason=UNMET: carrier was written by report-service.ts@a269c17344f3 but the producer on disk is d1eb12e53b57
```

读侧**仍然成立**：对主检出现算 `readCarrier(root)` 与 `buildGoalCarrierProducerBinding(root)`，按 `runReportRefresh` 内的**同一谓词**求值，得 `producerForces: true`；`.quay/quality-round.jsonl` 的 report-refresh Fact 也逐轮记录 `cp=a269c17344f3 od=d1eb12e53b57`。⇒ 缺口不在「该不该重跑」，而在「重跑**永远跑不完**」。

写侧不收敛（`.quay/quality-round.jsonl`，逐字）：

- `2026-12-21T13:16:35.489Z` **failed** — `report run failed — interrupted run rep-20261221T124557Z-2ba80b could not be resumed (resumed): cancelled (the carrier was not touched; the durable window was advanced, the state-change bypass stays ARMED …)`
- `2026-12-21T13:26:48.203Z` **not-evaluated** — `stopped-mid-round: the routine did not observe the stop within 5000ms — abandoned by the caller-side stop grace`（`STOP_GRACE_MS_DEFAULT = 5000`，`plugin/scripts/quality-gate-driver.ts:3966`）
- `2026-12-21T13:41:14.255Z` **failed** — `report run failed — interrupted run rep-20261221T132505Z-02e95f could not be resumed (resumed): report model call map:3 failed after 3 attempt(s): CITATION_UNKNOWN: unitId "gap-ac165-remove-root-mcp-json-quay-entry|plan#0" is not an id this request named`

当前 `findInterruptedRuns(root)` 恰好返回 2 个（逐字）：

```
rep-20261221T121427Z-957aba | /proc/4004182 no longer exists (the executor process is gone)          # 22 modelCalls / 6 failed
rep-20261221T123443Z-bb3ad2 | pid 2744759 is alive but its cmdline does not name run … (a reused pid)  # 53 modelCalls / 23 failed
```

两个孤儿都带着失败的 map 调用（`CITATION_UNKNOWN` / `PAYLOAD_UNPARSEABLE` / `SCHEMA_INVALID`）⇒ 下一次 resume 极可能再失败 ⇒ ① 再抛 ⇒ **一个永久不可恢复的孤儿 run 无限期挡住常驻生产者的写相**。这不是「偶发」：自 13:16Z 起 3 轮 report-refresh 全部在写相之前结束（13:16 failed / 13:26 abandoned / 13:41 failed），载体的 `generatedAt` 仍是 `01:05:41Z`。

**为什么上一条任务没挡住这次**：`gap-ac1012-report-carrier-producer-binding`（done）交付了写侧 `producerBinding` 与读侧 `producerForces`，并在当时成功跑过一次真实刷新（其 AC5/AC6 通过）。但它的「真实载体」读数只取在**一次恰好成功**的运行窗口里；它没有把「**producer 变更时盘上存在一个不可 resume 的孤儿 run**」当作持续收敛条件（其 P4 只预告了「若对比时刻尚未同步，载体如实为红」）。而第 ① 步「先 resume 再新跑」的形状来自更早的 `gap-ac1009-report-run-recovery-production-carrier`（done）。两者叠加 = 本缺口：**恢复路径把「一个坏 run」升级成了「生产者永久停摆」**。`done` 只等于已合入，不等于缺陷不在源码里。

<!-- dedup-ref --> **去重与粒度**：`grep -rl '^goal_ac:.*AC-1012' tasks/` ⇒ 0 个 in-flight（`gap-ac1012-…` 与 `gap-meta-producer-attempt-key` 均 `done`，按本 skill 步骤 2a 不构成重复，故新立一条）。按机制的近邻 `gap-report-map-call-output-reliability`（ready）拥有「map 调用输出为何不合格」的根因及其真实成功跑；本任务**不重复**该范围，只拥有「不可 resume 的孤儿不得永久挡住常驻生产者」与 AC-1012 的终态读数。`task-granularity-advice.ts` 给出 peer `gap-routine-architecture-analysis-god-package-report-entity-dense-god-file`（ready，拆 report/ god-file 的 refactor，共享 `plugin/scripts/report-refresh-routine.ts` 与 `packages/quay/src/report/report-run-store.ts`）——**保持独立不合并**：那是模块拆分，机制与验收都不同；两者按 Touches 串行即可。

## AC

- [x] AC1｜**步骤 ① 的恢复是有界的，且失败具名**：在 fixture workspace 里造一个 `phase:"running"`、executor pid 已死的 run，并让它的 resume 返回一个**具名失败**（不是 clean success）；调 `runReportPipeline` 之后，该 run 被**持久化地** terminalise 或 quarantine（盘上有具名记录说明被放弃的来由），且**同一次调用**仍到达 `prepareReportRun` 并执行新 run。负控制：若新 run 也失败，Fact 必须**同时**点名两个失败（被放弃孤儿的具名原因 + 新 run 的失败），⛔ 不得静默丢弃孤儿，⛔ 不得伪造成功。贴两臂的输出。
- [x] AC2｜**不累积**：同一 workspace 连跑 N≥3 轮、每轮都留一个不可 resume 的孤儿，`findInterruptedRuns(root)` 的输出**不随轮次增长**（被 quarantine 的 run 不再被返回），且每个被放弃的 run 记录里有非空具名 `reason`。贴每轮前后的 runId 列表与计数。
- [x] AC3｜**stop-grace 不再制造永久孤儿**：复现 `13:26:48Z` 的条件（例程跑到一半被调用方以 5000ms 宽限中止），下一轮要么把该 run resume 到 `succeeded`，要么 quarantine 它并继续准备新 run；把两次调用的 run manifest `phase` 与 `findInterruptedRuns` 计数逐条贴出，证明「一次 stop 不再换来一个永久挡住生产者的 run」。
- [x] AC4｜**AC-1012 判据真的转绿（终态读数，⛔ 不手写载体、⛔ 不用 fixture 代替生产载体）**：在一棵 `packages/quay/src/report/report-service.ts` 的 blob 与 workspace 根**同一份字节**的树上（先对两棵树各自 `git hash-object` 该文件，断言相等并贴出两个读数），用修复后的 pipeline 产出一轮**成功**的真实 report run（该 run 的 `run.json` 中 `phase === "succeeded"`）；随后 `.quay/report-goal-920.json` 的 `producerBinding.producerSha` **逐字等于** workspace 根上 `git hash-object packages/quay/src/report/report-service.ts`，且把 `goals/AC-1012-*.md` 的 `criterion` 字段**原文取出**、以 workspace 根为 cwd 执行 ⇒ exit 0 且 stdout 为 `{"producerSha":"<12 位>","bound":true}`。证据：载体全文、两个 sha 读数、criterion stdout/exit、`run.json` 关键字段、执行命令原文。若真实 map 调用此刻仍失败，按具名原因如实报出并**停在未勾**（⛔ 退回 deterministic 凑绿）。
- [x] AC5｜**回归**：`bash scripts/test.sh --for-task gap-ac1012-unresumable-interrupted-run-wedges-report-refresh` 全绿；手工再跑 `node --test plugin/test/report-refresh-routine.test.mjs plugin/test/quay-report-run-recovery.test.mjs`，把输出贴进证据。

**ADR-007 暗轴记录**：`- 该轴仍暗,理由: 本次只改 report-run-store 的 quarantine 事实与 report-refresh-routine ① 的有界边界，未新增跨包依赖边、未移动模块，L_D/L_G 静态读数本轮未重跑，故不作声明。`

## DoD

**真实落地 = 常驻生产者在一个不可 resume 的孤儿 run 存在时仍能前进（有界放弃 + 具名记录），且 `.quay/report-goal-920.json` 由一次 `phase:"succeeded"` 的真实 run 写成、其 `producerBinding.producerSha` 等于盘上 `report-service.ts` 的 blob，AC-1012 的判据原文 exit 0。**

1. 三个行为臂（AC1/AC2/AC3）在把 quarantine 改回 `throw` 时必须变红——贴出至少一次该红读数，恢复后复跑绿。
2. 终态读数来自生产载体：`run.json` 的 `phase` 与 modelCalls 计数、载体全文、两个 `git hash-object` 读数、AC-1012 判据 stdout/exit；⛔ 不手写载体 JSON、⛔ 不把 fixture 结果当生产读数。
3. 孤儿的 quarantine 记录是**具名**的（原因 + 时刻 + 哪一侧的 resume 失败），⛔ 不是布尔，⛔ 不是静默删除。
4. 零未测量阈值：不新引入任何未经测量的超时/重试/宽度字面量；若复用 `STOP_GRACE_MS_DEFAULT`，说明它测的是什么量。
5. 证据落 `.quay/ac1012-producer-convergence/`，可被下一轮独立复算；`tasks/gap-ac1012-unresumable-interrupted-run-wedges-report-refresh.md` 与本轮证据一起提交。

## Evidence

本轮可复跑的探针（全部只读，未改盘上载体）：

```
# 1) 生产者 blob vs 载体声明的 blob
git hash-object packages/quay/src/report/report-service.ts                    # d1eb12e53b570095c141664eb7c64e87ad254b49
node -e "const d=require('./.quay/report-goal-920.json');console.log(d.generatedAt,d.producerBinding.producerSha)"

# 2) 判据当前红（AC-1012 的 criterion 原文由 goal store 执行）
node packages/quay/bin/quay.js goal gate AC-1012 --json                       # verdict=fail, exit 1

# 3) 写侧为何不收敛：例程的逐轮 Fact
grep '"name":"report-refresh"' .quay/quality-round.jsonl | tail -4

# 4) 挡住 ① 的孤儿清单
node --no-warnings --experimental-strip-types --input-type=module -e '
import { findInterruptedRuns } from "./packages/quay/src/report/report-run-store.ts";
for (const r of findInterruptedRuns(process.cwd())) console.log(r.runId, "|", r.reason);'
# ⇒ rep-20261221T121427Z-957aba / rep-20261221T123443Z-bb3ad2（两者都有失败的 map 调用）
```

落点：`.quay/ac1012-producer-convergence/`（`carrier.json`、`sha-readings.txt`、`quality-round-report-refresh-facts.jsonl`、`interrupted-runs.txt`、`criterion-existing.txt`、`commands.txt`）。

## Touches

- plugin/scripts/report-refresh-routine.ts
- packages/quay/src/report/report-run-store.ts
- plugin/test/report-refresh-routine.test.mjs
- plugin/test/quay-report-run-recovery.test.mjs
- tasks/gap-ac1012-unresumable-interrupted-run-wedges-report-refresh.md
- .quay/ac1012-producer-convergence/README.md
- .quay/ac1012-producer-convergence/commands.txt
- .quay/ac1012-producer-convergence/interrupted-runs.txt
- .quay/ac1012-producer-convergence/sha-readings.txt
- .quay/ac1012-producer-convergence/criterion-existing.txt
- .quay/ac1012-producer-convergence/carrier.json
- .quay/ac1012-producer-convergence/quality-round-report-refresh-facts.jsonl
- .quay/ac1012-producer-convergence/mutation-red-reading.txt
- .quay/ac1012-producer-convergence/mutation-green-reading.txt
- .quay/ac1012-producer-convergence/ac5-regression.txt
- .quay/ac1012-producer-convergence/ac5-scoped-gate.txt

## Blocker

**2026-12-21T14:38:19.505Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=dark-axis: dark-axis (ADR-007 per-milestone predicate) refused the flip — MISSING: MISSING — the task body records no L_D/L_G reading (a numeric quantity at an axis-anchored line) and carries no explicit "该轴仍暗,理由:<...>" declaration. ADR-007 requires one or the other before the task may be called done.
- run_id：wk-prod-anchor
- session_id：e22d4eac-cce7-4dfe-8787-a9a9dbf9563d
