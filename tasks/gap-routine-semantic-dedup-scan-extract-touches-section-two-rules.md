---
id: gap-routine-semantic-dedup-scan-extract-touches-section-two-rules
title: "semantic-dedup-scan: Same name, same package, two selection rules:
  domain uses exact-Touches-wins/highest-level (measured); blocking latches the
  first /^touches/i heading. Divergen"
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
Same name, same package, two selection rules: domain uses exact-Touches-wins/highest-level (measured); blocking latches the first /^touches/i heading. Divergent result on bodies with multiple Touches-like headings.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797348992009` · ts `2026-12-15T15:36:32.009Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|extract-touches-section-two-rules`
- 观测符号：`extractTouchesSection`
- 涉及文件：
- `packages/quay/src/domain/task-self-touch.ts:97`
- `packages/quay/src/observation/blocking.ts:64`
- kind：`same-symbol-multi-file`
- verdict：`divergent-implementation`

## Requested action
merge

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|extract-touches-section-two-rules` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-15T15:36:32.009Z

## Evidence（处置结论）

处置 = **修掉**（Requested action `merge` 已执行）。`packages/quay/src/observation/blocking.ts` 删除本地
`extractTouchesSection` 选择规则，改为 re-export `packages/quay/src/domain/task-self-touch.ts` 的同一个函数对象
（与 `gap-routine-semantic-dedup-scan-parse-touch-paths` 对 entry pipeline 做的同一种动作：让第二条规则在结构上不可能存在，
而不是靠注释禁止）。

**复核：规则确实不同，且差异在本仓真实发生（不是理论差异）。** 两套规则对 `tasks/*.md` 全部 3518 个 body 逐条跑：

- 解析出的 Touches 条目集不同的 body：**5**；`hasSection` 不同的 body：0。
- 这 5 个 body 在旧 local latch 下的条目数：`0,0,0,0,0`；改后：`9,5,5,5,5`。
- 成因一致：正文里先有一个 `### Touches <prose>` 小标题，其后才是 `## Touches`
  （例：`gap-init-summary-workspace-ready-prints-parent-dir.md` 第 79 行 `### Touches widening (transport, not scope creep)`
  → 第 85 行 `## Touches`）。旧 latch 停在小标题、读到 0 条路径 ⇒ 这 5 个任务在 Web 的 cross-task blocking
  面板上**一条 blocking 行都不显示**。
- 修复后经产品函数 `readTaskBlockingInputs(root)` 实读（非 fixture）：3518 个任务，5 个目标任务分别为
  `9/5/5/5/5` 条声明路径；有 ≥1 条声明路径的任务 3107 个。

原注释「The two agree on every task body in this store today」是**未测量的断言**，实测为假；已用上述读数替换。

**5b 同族扫描**（同一原则的其它适用点，`grep -rn "touches\\b"` over `packages/ plugin/ scripts/`，去 node_modules/vendor/archive）：
命中 8 行，其中 `blocking.ts:74` 是唯一一份**真分叉实现**（本次修掉）；`domain/task-self-touch.ts:104` 是正本；
`plugin/scripts/touches-parser.ts` 的 5 处为 import/re-export 与**显式声明的反事实读数** `sectionWithoutSa5b3`
（注释里标明「a READING of what the rule buys, not a second section parser」，保留）。

**判据（同一对象，不是同形输出）**：`packages/quay/test/kernel-pure-judges.test.mjs`
- ② `coreExtractTouchesSection === domainExtractTouchesSection`（object identity：重新引入本地 body 即红，即使行为相同）；
- ③ 早小标题 body 的**正臂**（读到 `Touches` 标题 + 2 条路径）与**负臂**（同一输入走已退役 latch ⇒ 0 条，证明该测试有主体）；
- `extractTouchesSection` 已进 `JUDGE_HOME`，① 的单一定义扫描覆盖它。

ADR-007 暗轴记录：

- L_D definition-count: extractTouchesSection=1（修复前 2；`grep -rn '\bfunction\s*extractTouchesSection\b' packages/quay/src plugin/scripts scripts | wc -l`）

实跑：`node --no-warnings --experimental-strip-types --test packages/quay/test/kernel-pure-judges.test.mjs` → 13/13 pass；
`domain-layer.test.mjs` → 5/5 pass（P2/P3 未被 domain←observation 新边破坏）；
`observation.test.mjs + observation-live-read-cost.test.mjs + gap-dashboard-parallelize.test.mjs` → 78/78 pass。

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `extract-touches-section-two-rules`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797348992009`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/domain/task-self-touch.ts`
- `packages/quay/src/observation/blocking.ts`
- `packages/quay/test/kernel-pure-judges.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-extract-touches-section-two-rules.md`