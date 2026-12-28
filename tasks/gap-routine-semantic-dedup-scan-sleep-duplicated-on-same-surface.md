---
id: gap-routine-semantic-dedup-scan-sleep-duplicated-on-same-surface
title: "semantic-dedup-scan: start-drivers.ts re-declares sleep byte-identically
  although it already imports parseArgs from the same module; cli/server.ts is
  the identical Core-side copy; "
status: ready
labels:
  - gap
  - routine-filed
  - semantic-dedup-scan
parent: null
children: []
extra: {}
---
## Finding
start-drivers.ts re-declares sleep byte-identically although it already imports parseArgs from the same module; cli/server.ts is the identical Core-side copy; worker-driver.ts:7581 is NOT one (interruptible workerStopRequested poll)

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798458080879` · ts `2026-12-28T11:41:20.879Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|sleep-duplicated-on-same-surface`
- 观测符号：`sleep`
- 涉及文件：
- `plugin/scripts/start-drivers.ts:583`
- `plugin/scripts/gate-script-base.ts:1526`
- `packages/quay/src/cli/server.ts:494`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
merge

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|sleep-duplicated-on-same-surface` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-28T11:41:20.879Z

## 复核（本轮实测，不是转述）
三处行号在 develop `43b35d249` 上实测吻合（`git show develop:<path> | grep -n "function sleep("`）：
`plugin/scripts/start-drivers.ts:583`、`plugin/scripts/gate-script-base.ts:1526`、`packages/quay/src/cli/server.ts:494`。

**本轮复发不是「上一轮修了又坏」**：上一轮 `gap-routine-semantic-dedup-scan-sleep-duplicates-existing-export`
（commit `3a21bbc4b`，2026-11-07）把 4 份折进 `gate-script-base.sleep`，并在同段棘轮注释里把**这两处**
逐条记为 `recorded, NOT folded` 的已知残留（`start-drivers.ts` 记作「different parameter name」，
`cli/server.ts` 记作「Core cannot import plugin/scripts」），结尾写着「If a later round rules those ARE
the same concept, this list is where that sweep starts」。本轮探针正是把那两处残留连同 base 重新聚成
一簇 ⇒ 按那句话收尾：两处都不是「已被机制管住」，而是**当时记账、现在兑现**。

## 处置（逐载体；两处不是同一种情形）
- `plugin/scripts/start-drivers.ts` —— **就是 base 的同一个概念**：上一轮记的「参数名不同（`resolve`
  vs `r`）」是逐字比较的假象，不是契约差异。该文件**本来就**从 `./gate-script-base.ts` import
  `parseArgs`，所以 `sleep` 搭同一条 import 进来，删掉私有函数体；⛔ 零新增文件 ⇒ 该 import 点上
  「gate-script-base 已在 laydown set 里」的论证原封不动。
- `packages/quay/src/cli/server.ts` —— 这是 plugin 侧导出**结构上吃不到**的那一份：依赖方向是
  plugin → Core，Core 反向 import `plugin/scripts` 属倒置分层。所以改在另一端消掉重复——**根本不再
  声明函数体**，直接取那条 one-liner 原本包住的 kernel primitive
  （`import { setTimeout as sleep } from "node:timers/promises"`；本仓已有同款用法：
  `plugin/test/worktree-process-reaper.test.mjs:29`）。

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `sleep-duplicated-on-same-surface`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798458080879`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## 验证记录
- 声明数读数（`function sleep(` —— finding 点名的那个形状）：**develop `43b35d249` = 3 处**
  （start-drivers.ts:583 / cli/server.ts:494 / gate-script-base.ts:1526）→ **本分支 = 1 处**
  （只剩 gate-script-base.ts:1526 这一份唯一实现）。`new Promise(… => setTimeout(…, ms))` 这个 concept
  在 plugin + Core 的「具名 sleep 声明」面上此后 0 份；`opts.sleep ?? …` 一类可注入口是另一个符号。
- ratchet：`node --no-warnings --test --experimental-strip-types plugin/test/gate-script-base.test.mjs`
  → **118/118 pass**。本轮是**加宽 round-1 的同一段棘轮**，不另起一份：`start-drivers.ts` 进 former
  carrier 表（不声明 + 从 base import），`cli/server.ts` 单独一条（不声明 + stdlib import），并把
  former carrier 的 import 断言改为比对**去注释后的代码**（否则一句注释就能满足棘轮，硬规则 2）。
- 负控（谓词能取假）：把两处 pre-fix 函数体从 develop 原样写回工作树后只跑 `sleep:` 那 5 条
  ⇒ **2 红**（`no former carrier declares it…`、`cli/server.ts declares none…`），恢复修复体后全绿。
  同一轮另有一条「注释里写 import 不算」的内置负样本。
- scoped 门（与 fan-in 逐字相同的命令）：`bash scripts/test.sh --for-task <id> --allow-thin`
  → **EXIT=0**（258 tests / 258 pass / 0 fail，scoped static-check tier 全过）。⚠️ 同一日志开头有
  `refresh-worktree-quay: SNAPSHOT OVER BOUND … 4553265164 bytes > 536870912` 的告警（主检出 `.quay`
  体积，与本改动的产品面无关），门仍 PASS —— 如实披露，不计入绿的读数。
- ADR-007 暗轴（本任务改的正是重复/依赖面，所以给读数而不是声明「仍暗」）：
  - L_D import-graph-check: valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0 gateLayerViolations=0 retiredShimHits=0（files=826 edges=2731，PASS）
  - L_G archguard-runner: scopes=6 entitySccCount=0 directoryCycleCount=0（`node --no-warnings --experimental-strip-types plugin/scripts/archguard-runner.ts --root .`，exit 0「PASS — no dependency cycles in any scope」）
- ⛔ 不在本任务内自证的（不冒充证据）：`Effect Prediction` 的 `concept_recurs_after_merge=false`
  要等**下一轮** `semantic-dedup-scan` 在同一 concept_key 上不再出新记录才成立；本任务只交付「同一簇
  已无第二份声明」这一可核读数与它的棘轮/负控。

## Touches
- `plugin/scripts/start-drivers.ts`
- `plugin/scripts/gate-script-base.ts`
- `packages/quay/src/cli/server.ts`
- `plugin/test/gate-script-base.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-sleep-duplicated-on-same-surface.md`