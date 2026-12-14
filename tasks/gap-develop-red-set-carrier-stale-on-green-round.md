---
id: gap-develop-red-set-carrier-stale-on-green-round
title: develop-red-set 载体在绿轮不刷新：红轮读数跨 3 个成功轮仍报 reds/5，读面继续说谎
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Finding

claudecodeui 的 `.quay/develop-red-set.json` 在 develop 已恢复绿后仍说红：
- 载体逐字（2026-12-15 本地读）：`evaluatedAt: "2026-12-14T15:32:15.743Z"`，`reading: {"state":"reds","consecutiveNonClean":5,"nonCleanSince":"2026-12-14T15:03:46.057Z","ageMinutes":28}`，`reds: [{"key":"server/shared/tests/architecture-ratchet.test.ts::"}]`。
- 之后至少 3 个成功轮（`.quay/worker-outcome.jsonl`）：`15:38:26.707Z gap-agy-edit-replacement-containment completed`、`15:45:20.416Z THSR-005 completed`、`15:52:16.398Z gap-ac172-fixture-workspace-missing-dir-hides-project-row completed`。
- 同期 `.quay/fan-in-step-trace.jsonl`（15:39–15:45）无 `baseline-red` 步，只有 suite 绿 → 15:45:19 `anti-drift-land` / `ac-gate` / `flip-done` / `ff` 全 ok。

机制（代码级已核，⛔ 不是「写了被跳过」）：`developRedObservation` 只在 baseline-red 子流程里构造（`plugin/scripts/worker-fan-in.ts:4473` 附近 `traceSuiteEvent("develop-red-set")`），而 baseline-red 只在 suite 红时进入；绿轮根本没有观测源。写入点唯一（`worker-driver.ts:1988` → `applyDevelopRedSet`，见 `worker-driver.ts:9350+` 的 `--mechanical-fan-in` 分支），且 `--develop-red-reading` 只读载体（`worker-driver.ts:9423+`）⇒ 绿轮之后读面继续输出 `state:"reds"` / `consecutiveNonClean:5`。

为什么这不是「顺手补个 clean 写回」就能结的：
- ⛔ 不能用「任务树 suite 绿」代理「develop 绿」——任务树含该任务自己的改动（本轮正是任务改了 baseline 文件才变绿），硬规则 4b：代理量在停摆时与正常同形。
- 载体里的 `evaluateFiles` 语义是「本轮在基线树上真的跑过的文件」，绿轮没有基线树 ⇒ 没有诚实的 `develop` 读数可写。硬写 `clean` 就是伪造一个未测量值（硬规则 4 推论三）。

候选量（待裁定；成本结构未知，⛔ 不预设阈值/时长）：
1. **现状 + 年龄**：只在红轮观测，读面按 `ageMinutes` 判失效（当前 28）。成本最低，但「读数过期」与「develop 绿」仍共用一个输出词表。
2. **前进即撤销（逐 key）**：绿轮记录 develop sha 前进 + 该红文件不在本任务 delta/Touches ⇒ 逐 key 撤下。成本低，但要防「不在 delta ⇒ 已修好」的误判（文件可被间接影响）。
3. **诚实第三态**：绿轮不评估，但载体写 `state:"not-evaluated"` + `reason:"no-observation-on-green-round"`，读面把「红」与「读数过期」分开（硬规则 3b）。成本最低且不改语义，但需要下游消费者接受第三态。

## Dispatch review

reviewer: human
at: 2026-12-15
changed: 人 2026-12-15 选定本次立案范围（T1/T2/T3/T4，T5 并入 T1）；本条为 finding——「绿轮上诚实可得的观测量」是设计裁定，执行者不得自行选代理量。

## AC

- [ ] AC1（复现，两个载体对照）：贴出载体 `evaluatedAt` 与之后 ≥2 个 completed 轮的时间戳，证明载体未刷新。判据：一条读 `.quay/develop-red-set.json` 的命令 + `tail -5 .quay/worker-outcome.jsonl`，两段输出逐字贴出。
- [ ] AC2（读面说谎）：同一时刻 `quay driver --develop-red-reading --json`（或 `worker-driver.ts` 等价入口）输出仍含 `"state":"reds"` 与 `"consecutiveNonClean":5`。判据：贴出逐字 stdout 单行 JSON。
- [ ] AC3（无观测源，按位置计数）：`grep -n "develop-red-set" plugin/scripts/worker-fan-in.ts` 与 `grep -n "applyDevelopRedSet" plugin/scripts/worker-driver.ts` 的命中数与前 3 条内容，证明观测只在 baseline-red 路径产生、写入点唯一。判据：两段 grep 输出 + 命中计数。
- [ ] AC4（三候选成本表）：对候选 1/2/3 各给出「新增载体字段 / 需要跑的命令 / 每轮是否要跑 develop-only suite」三列，⛔ 不填任何阈值数字。判据：表格就地写入本任务 Evidence。
- [ ] AC5（裁定与后续）：由人选定权威读取语义；若选 2/3，开一条 contract 任务并在本任务互链；本任务只记录不实现（待外部）

## DoD

- AC1–AC4 的读数与表格写入本任务 Evidence 段。
- 若人已裁定：后续 contract 任务 id 已开出并互链；若未裁定：任务停 `needs-human` 并逐字写明缺的是「绿轮观测量语义」这一裁定，⛔ 不停在「继续观察」。

## Touches

- plugin/scripts/worker-fan-in.ts
- plugin/scripts/worker-driver.ts
- tasks/gap-develop-red-set-carrier-stale-on-green-round.md

---
_2026-12-14T16:42:30.537Z_: 人 2026-12-15 裁定：D 取候选 3（诚实第三态）。实现任务已开出并互链：gap-develop-red-set-honest-not-evaluated-on-green-round。另更正一处：C 与 D 不耦合——.quay/develop-red-set.json 不在任何 git ref 里（git ls-files = 0），C 选 develop ref 不会让本 finding 的 stale 读数消失。
