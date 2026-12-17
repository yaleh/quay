---
id: gap-routine-semantic-dedup-scan-read-verified-commit
title: "semantic-dedup-scan: Same git rev-parse HEAD, same 40-hex check, same
  undefined-on-failure; the only delta (explicit stdio ignore) is unobservable
  because the catch discards stderr"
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
Same git rev-parse HEAD, same 40-hex check, same undefined-on-failure; the only delta (explicit stdio ignore) is unobservable because the catch discards stderr.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797523841905` · ts `2026-12-17T16:10:41.905Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|read-verified-commit`
- 观测符号：`readVerifiedCommit`
- 涉及文件：
- `plugin/scripts/runner-tree-state.ts:30`
- `plugin/scripts/suite-state-trigger.ts:848`
- kind：`same-symbol-multi-file`
- verdict：`real-duplication`

## Requested action
merge - have suite-state-trigger import runner-tree-state (not full-suite-runner, which would create a cycle)

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|read-verified-commit` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-17T16:10:41.905Z

## Disposition
处置 = **修掉**（单一体 + re-export），但 finding 的**前提被实测推翻**，这一点必须留档，因为它决定了合并方向：

- finding 说「唯一的 delta（显式 stdio ignore）不可观测，因为 catch 吞掉 stderr」——**半对半错**。catch 确实吞掉异常，但 `execFileSync` 的**默认** stdio 会把子进程 stderr **放行到本进程**：在非 git 根上，**没有** `stdio: ["ignore","pipe","ignore"]` 的那一版会打印 `fatal: not a git repository (or any of the parent directories): .git`。所以「照 finding 的字面做法（删掉 trigger 的副本、import 家族版）」会让 `suite-state-trigger` 的 Monitor 开始在 stderr 上漏 git fatal。
- 因此正确的合并方向是**反的**：唯一的那份实现保留**显式 stdio ignore**，落在 `plugin/scripts/runner-tree-state.ts`（家族文件）；`suite-state-trigger.ts` 改为 `import { readVerifiedCommit } from "./runner-tree-state.ts"` 并 re-export（公开 API 不变，`plugin/test/suite-state-trigger.test.mjs` 的 60 条 import 面照旧解析）。
- ⛔ 走**家族文件**而不是 `full-suite-runner.ts`：runner 反过来 import 本模块的 `runOnce` / `isRunnerInFlight`，经它转口会闭合成 import cycle（已用 import 图 BFS 核实：从 `runner-tree-state.ts` 出发可达 87 个模块，**不含** `suite-state-trigger.ts`）。

### 证据（每条可复跑）
1. **重复消失**：归一化函数体摘要（去注释 / 空白 / 仅那处 `stdio` 选项）在 develop 上两文件**同为** `8da521a8a462d244`（声明数 2）；HEAD 上声明数 **1**（`grep -rln 'function readVerifiedCommit' plugin/scripts` → 只有 `runner-tree-state.ts`）。
2. **行为等价 + 负控制**：`suite-state-trigger.readVerifiedCommit === runner-tree-state.readVerifiedCommit`（同一函数对象）；真 git 根两条路径返回同一 40-hex；非 git / 不存在根两条路径都返回 `undefined` 且 **stderr 为空**；**负控制**：把 `stdio` 那一行删掉的副本在同样调用下**泄漏** `fatal: not a git repository` ⇒ 第 2 条的「stderr 为空」是**可取假**的判据，不是恒真。
3. **回归**：`plugin/test/suite-state-trigger.test.mjs` + `plugin/test/full-suite-runner-phases.test.mjs` 133/133 绿；scoped gate `scripts/test.sh --for-task … --allow-thin` 绿。
4. **同族排查（硬规则 5b）**：`grep -rn 'function readVerifiedCommit' plugin/ packages/` 全仓仅 1 处声明；其余 `git rev-parse HEAD` 读取点是**不同概念**（如 `driver-filters.ts` 的 `revParseHeadOf` 返回 `null` + 40–64 hex + `-C` 形态，且已由另一条 finding `…-rev-parse-head-identical` 合并过），不是本 concept 的副本。

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `read-verified-commit`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797523841905`）所描述的问题被复核并处置 — 复核（实测）推翻了 finding 的「delta 不可观测」前提（默认 stdio 会放行子进程 stderr），处置为单一体 + re-export 且保留显式 stdio ignore；`grep -rln 'function readVerifiedCommit' plugin/scripts` 现只剩 `plugin/scripts/runner-tree-state.ts`（develop 上为 2 个文件）。
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案 — 结案方式 = **修掉**，四条证据见 `## Disposition`：①声明数 2（develop）→ 1（HEAD）；②两路径同一函数对象、真 git 根同一 40-hex、非 git/不存在根均 `undefined` 且 stderr 为空；③负控制：去掉 stdio ignore 的副本在同样调用下泄漏 `fatal: not a git repository`（⇒ ②的空 stderr 可取假）；④133/133 单测绿 + scoped gate 绿。

## DoD
- [x] 上面的判据实跑通过 — 133/133 单测绿（`plugin/test/suite-state-trigger.test.mjs` + `plugin/test/full-suite-runner-phases.test.mjs`），等价臂 + 负控制四条全 PASS，scoped gate `scripts/test.sh --for-task gap-routine-semantic-dedup-scan-read-verified-commit --allow-thin` 绿。
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑 — 本修复由 worker 派发链执行，probe 只产出 finding 与 filing-round 两条记录，未改任何 tracked 文件。

## Dark axis
- L_G archguard: cycles=0, entitySccCount=0 (six scopes; plugin/scripts entities=5984 relations=14681, PASS "no dependency cycles in any scope")
- L_D: 本次改动是**删掉一份重复实现**（净 −12 行 / 两文件），无新依赖、无新抽象；`plugin/scripts` 的 sourceFiles=376 vs gitSourceFiles=591 的和解差是 archguard 的扫描口径，非本改动引入。

## Touches
- `plugin/scripts/runner-tree-state.ts`
- `plugin/scripts/suite-state-trigger.ts`
- `tasks/gap-routine-semantic-dedup-scan-read-verified-commit.md`