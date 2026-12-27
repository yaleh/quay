---
id: gap-routine-semantic-dedup-scan-number-narrower-fifteen-sites
title: "semantic-dedup-scan: Identical body `typeof v === 'number' &&
  Number.isFinite(v) ? v : null` under four different names at 15 sites,
  declared twice inside one file (liveness.ts:687"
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
Identical body `typeof v === 'number' && Number.isFinite(v) ? v : null` under four different names at 15 sites, declared twice inside one file (liveness.ts:687 and :732); neither gate-script-base.ts nor any kernel leaf exports a number-narrower, so no canonical home exists.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798371646316` · ts `2026-12-27T11:40:46.316Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|number-narrower-fifteen-sites`
- 观测符号：`num`、`numeric`、`numOf`、`asNum`、`numOrNull`
- 涉及文件：
- `plugin/scripts/archguard-runner.ts:526`
- `plugin/scripts/dispatch-gap-profile.ts:153`
- `plugin/scripts/duration-report.ts:236`
- `plugin/scripts/fan-in-critical-path.ts:209`
- `plugin/scripts/suite-evidence-report.ts:302`
- `plugin/scripts/throughput-ab.ts:2102`
- `packages/quay/src/observation/liveness.ts:687`
- `packages/quay/src/observation/liveness.ts:732`
- `packages/quay/src/observation/records.ts:148`
- `packages/quay/src/serve/feat/serve-tests.ts:67`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|number-narrower-fifteen-sites` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-27T11:40:46.316Z

## Disposition
**已修掉（requested action: extract；由派发链执行，⛔ 非例程代跑）。** 复核 finding 属实：body 逐字相同，且 **liveness.ts 内确有两份（:687、:732）**。提交 `6ef1ff24d`（worktree `quay-worktrees/gap-routine-semantic-dedup-scan-number-narrower-fifteen-sites`）。

### 先重测计数，不引用 finding 自报的数
用 finding **自己的谓词**（`typeof <id> === "number" && Number.isFinite(<id>) ? <id> : null`，参数名无关）
对 `develop`（修复前）重跑：**25 处 / 21 文件** —— 不是 finding 写的 15 处。差值的来源是明确的：
finding 的「涉及文件」只印了前 10 条 file:line 样本，而 kind=`byte-identical-body` 的判定单元是全仓该 body。
（硬规则 2：一个计数投递前必须重新测量，⛔ 不转抄。）

- 修复前：25 处 / 21 文件（`observation.ts`、`liveness.ts×2`、`records.ts×2`、`report-model-call.ts×2`、
  `serve-tests.ts×2`，加上 `arch-discovery-routine`、`archguard-runner`、`coldstart-carrier-routine`、
  `design-evolution-readings`、`dispatch-gap-profile`、`duration-report`、`experiment-manifest`、
  `fan-in-critical-path`、`inner-wakeup-heartbeat-check`、`meta-parking-readings`、`report-model-host`、
  `resource-anomaly-detector`、`suite-evidence-report`、`task-granularity-advice`、`throughput-ab`、
  `worker-retry-exemption` 各 1）
- 修复后：**恰好 1 个生产文件**（kernel leaf 的实现；其头注释引用了同一段 body）
- 硬规则 5b：finding **印出来的 10 个文件**与它谓词**实际命中的另外 11 个文件**在同一次提交里一并收敛 ——
  修的是整簇，不是被报出来的那一个。

### 单一实现点
`packages/quay/src/kernel/finite-number.ts` —— kernel leaf，**imports NOTHING**（import-graph-check 第四规则 vacuous 满足）。
正好补上 finding 自己点名的缺口：「neither `gate-script-base.ts` nor any kernel leaf exports a number-narrower,
so no canonical home exists」。落点理由与两个同族先例（`json-escape-pair` → `kernel/json-escape.ts`、
`is-start-end-like-cross-surface` → `kernel/start-end-like.ts`）一致：副本横跨 plugin/Core 两侧，
任一侧都不该拥有定义；零 import 的 kernel leaf 两侧都能按合法方向到达，且插件侧→packages 是允许方向，
不会新增 `import-graph-check` 棘轮盯着的 `packages/**` → `plugin/**` 反向边。

导出两个形状（同一个 body，不是两份）：
- `isFiniteNumber(v): v is number` —— 类型守卫；
- `finiteNumberOrNull(v): number | null` —— 「读不懂就是 null，⛔ 不补 0、⛔ 不 coerce」。

调用点处置：**保留本地读数名**（`finiteNumberOrNull as num|numeric|asNum|numOf|numOrNull`）以换取零调用点改写的可审 diff；
3 处原本内联在更大函数体里的就地改为直调（`observation.ts#jsonNum`、`coldstart-carrier-routine.ts#declaredInterval`、
`arch-discovery-routine.ts`、`task-granularity-advice.ts`、`experiment-manifest.ts#num(k)`、`report-model-call.ts`）。
别名是**标签**，不是第二份实现 —— 钉死测试扫描整棵生产树且**参数名无关**，别名救不了重新落地的副本。

### 明确不并入的邻居（不同谓词，并入会改变行为）
- 无 typeof 的 `Number.isFinite(v) ? v : null`（8 处）：body 不同，`Number.isFinite` 不 coerce 但**不窄化类型**；
- 带域限定的 `&& v > 0` / `&& v >= 0` / `&& Number.isInteger(v)` / `driver-config.ts` 的 `isCooldown`·`isPerDay`
  / `suite-params.ts` 的 spec / `goal-driver.ts` 的正整数读取器：那是**另一个问题**（值域），并进来会悄悄放宽或收紧既有调用点；
- `packages/quay/src/observation.ts:2835` 的 `typeof v === "number" ? v : null`：**弱一档**（少了 finite 半边，
  `NaN` 会流出去当读数）。这是**行为缺陷**而不是副本 —— 收敛它会改变返回值，需要独立的一条论证，不在本刀内。

### 结构护栏（退化即红）
`packages/quay/test/kernel-finite-number.test.mjs`（5 条，全绿）：
- ① **单源**：参数名无关的谓词扫 `plugin/` + `packages/`，body 只出现在 kernel leaf 一个文件；
  改成固定 `v` 的 needle 会让重新落地的 `value` 副本变绿，故用反向引用；
- ② **former copy 必须仍能到达实现**：按各文件自身深度**推导** import 说明符（不硬编码层级），
  且不得再携带 body —— ① 单独一条在「直接把调用点删掉」时也会绿，② 排除这种假收敛；
- ③ **行为枚举**：实测 0 存活（`-0` 亦原样透传）、NaN/±Infinity 不过、数字字符串**不 coerce**、
  装箱 Number / BigInt / 对象 / 数组均 null；predicate 与 narrower 在全部臂上一致；`.filter(isFiniteNumber)` 可窄化成 `number[]`；
- ④ **负控制**：(a) needle 在 leaf 里真实存在（否则 ① 在搜一个不存在的字符串，永久绿）；
  (b) 谓词**能**命中改名副本（`value`/`x`/`estimatedTokens`），且**不**命中留在原地的近似形
  （无 typeof 形、`&& v > 0` 形、`? v : 0` 零兜底形、两半变量名不一致形）；
  (c) 去掉 finite 半边 `NaN` 确实逃逸 ⇒ ③ 的 NaN 臂是承重的，不是复述 typeof；
- ⑤ **home 是 leaf**：该文件不含任何 import/export-from、也不含动态 `import()`。

### 续做轮：suite 红在 fixture，不在实现（`plugin/test/git-lens-selfcheck.test.mjs`）

上一轮 fan-in suite 红。**先复现再归因**：worktree 内单跑该文件 ⇒ 第三条用例（「an unreadable moduleGraph
reads NOT-EVALUATED, not PASS-with-0-cycles」）在 ~0.6s 内**稳定复现**同一条断言失败（⛔ 不是环境抖动，
也不是 baseline 里已有的红 —— develop 上该文件是绿的）。

- **真因**：该测试用 `copyWithLocalDeps` **推导** probe 的本地 import 闭包来造 shadow 副本，但正则只认 `./`
  （`/from\s+"(\.\/[^"]+)"/`）。本任务让 `archguard-runner.ts` 新增了一条**跨目录**相对 import
  （`../../packages/quay/src/kernel/finite-number.ts` —— plugin→packages 的合法方向），闭包推导看不见它
  ⇒ shadow 缺文件 ⇒ 报成 `probe-load-failed: Cannot find module`，即**把 fixture 的缺口包装成「checker 坏了」**。
  实现的 import 在真检出里完全可解析（同文件另两条用例恒绿即证）。
- **修法（修 fixture，⛔ 不迁就 fixture 去改实现）**：闭包改为跟随**一切**相对 specifier（`./` 与 `../`），
  在 shadow 里**按 repo 相对路径镜像落盘**，使逃出 `plugin/scripts/` 的 import 仍落在 importer 期望的位置；
  指向仓库外的 specifier 跳过。这与该函数头注释的原意一致（「闭包是推导出来的，⛔ 不是手写文件清单」），
  且是该类缺陷的**第二次**发生（2026-11-09 是 `./fs-path.ts` 那次，当时只补了单层 ⇒ 这次补上通用半边）。
- **硬规则 5b 的簇检查（动作，非提醒）**：在 `plugin/test` + `packages/quay/test` 搜同一谓词（只认 `./` 的 from-正则）
  ⇒ 唯一命中是 `packages/quay/test/architecture-boundaries.test.mjs:43` 的 `ROOT_LEVEL_SPEC_RE = /^\.\.\/[A-Za-z0-9_-]+\.ts$/`
  —— 那是根级 specifier 白名单，不是闭包推导器；`copyWithLocalDeps` 全仓只有本文件一个定义。
  ⇒ 没有第二个同形实例。
- **Touches 补 `plugin/test/git-lens-selfcheck.test.mjs`**：它是本刀的 necessity（新 import 改变了该 fixture 的前提），
  不是顺手改。

### Evidence
- `node --no-warnings --experimental-strip-types --test packages/quay/test/kernel-finite-number.test.mjs` ⇒ tests 5 / pass 5。
- 回归面（按 Touches 及受影响模块实跑）：batch1 `duration-report`·`dist-stats-ssot`·`fan-in-critical-path`·
  `suite-evidence-report`·`dispatch-gap-profile`·`experiment-manifest`·`meta-parking-readings`·
  `resource-anomaly-detector`·`task-granularity-advice`·`arch-discovery-routine`·`coldstart-carrier-routine`·
  `inner-wakeup-heartbeat-check`·`nonempty-string-or-null`(同族钉死测试) ⇒ **226 pass / 0 fail**；
  batch2 `observation`·`observation-live-read-cost`·`observation-worktree-namespace`·`serve-tests-*`·
  `design-evolution-readings`·`worker-driver-retry-classification`·`quay-report-claude-map-reduce`·`arch-cycle-reading`
  + kernel 测试 ⇒ **256 pass / 0 fail / 1 skipped**；batch3 `throughput-ab`·`ac978-throughput-round-immediate-visibility`·
  `throughput-ab-goaloutcome-guardrails`·`throughput-ab-probe-routine`·`archguard-structural-gate-fan-in` ⇒ **101 pass / 0 fail**；
  batch4 `first-json-object-mirror`·`report-synthesizer-role`·`semantic-report-plane-baseline`·
  `sha256-single-home-census`·`worker-driver-fan-in-s04`·`median-ssot` ⇒ **45 pass / 0 fail**。
- 计数复测（同一谓词，逐条 `git show develop:<file>` / 工作树）：修复前 25 处 / 21 文件；修复后工作树（含新 leaf）1 文件。
- 续做轮（2026-12-28）：`git-lens-selfcheck.test.mjs` 改 fixture 前 **2 pass / 1 fail**（同一条断言稳定复现），
  改后 **3 pass / 0 fail**；连带跑引用 `archguard-runner.ts` 的 7 个测试文件（`archguard-structural-gate-fan-in`、
  `arch-cycle-reading`、`slice-readings`、`fs-path`、`probe-fallback-path-check`、`discovery-method-registry`、
  `quality-gate-driver`）+ `kernel-finite-number` ⇒ **226 pass / 0 fail**。
- 续做轮 scoped 门（与 fan-in 逐字同一命令）：`bash scripts/test.sh --for-task gap-routine-semantic-dedup-scan-number-narrower-fifteen-sites --allow-thin`
  ⇒ **tests 480 / pass 479 / fail 0 / skipped 1**，`EXIT=0`；三条 `git-lens-selfcheck` 用例全绿（含原先失败的
  `moduleGraph` 那条），静态检查层 `TOUCHES-ONE-ENTRY-ONE-PATH: 0 multi-path bullet(s)`、`registry-path-literal-check: PASS`。
  `--verify-run`（同一 scoped 门）亦绿：按实现 green 时不写 state 文件、exit 0。
- `anti-drift-touches-check`：24 actual file(s)，all within declared Touches（25 glob(s)）；`registry-bare-filename-scan --check` exit 0。

## ADR-007 dark-axis reading
- L_D import-graph-check: valueSccs=0, typeSccs=0, reverseEdges=0, kernelViolations=0, files=805, edges=2616

（读数取自本 worktree 实跑 `node --experimental-strip-types plugin/scripts/import-graph-check.ts --json`，
`evaluated:true`、`verdict.ok:true`；新 leaf 零 import ⇒ 三个棘轮量都未回升。）

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `number-narrower-fifteen-sites`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798371646316`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/archguard-runner.ts`
- `plugin/scripts/dispatch-gap-profile.ts`
- `plugin/scripts/duration-report.ts`
- `plugin/scripts/fan-in-critical-path.ts`
- `plugin/scripts/suite-evidence-report.ts`
- `plugin/scripts/throughput-ab.ts`
- `plugin/scripts/arch-discovery-routine.ts`
- `plugin/scripts/coldstart-carrier-routine.ts`
- `plugin/scripts/design-evolution-readings.ts`
- `plugin/scripts/experiment-manifest.ts`
- `plugin/scripts/inner-wakeup-heartbeat-check.ts`
- `plugin/scripts/meta-parking-readings.ts`
- `plugin/scripts/report-model-host.ts`
- `plugin/scripts/resource-anomaly-detector.ts`
- `plugin/scripts/task-granularity-advice.ts`
- `plugin/scripts/worker-retry-exemption.ts`
- `plugin/test/git-lens-selfcheck.test.mjs`
- `packages/quay/src/kernel/finite-number.ts`
- `packages/quay/test/kernel-finite-number.test.mjs`
- `packages/quay/src/observation.ts`
- `packages/quay/src/observation/liveness.ts`
- `packages/quay/src/observation/records.ts`
- `packages/quay/src/report/report-model-call.ts`
- `packages/quay/src/serve/feat/serve-tests.ts`
- `tasks/gap-routine-semantic-dedup-scan-number-narrower-fifteen-sites.md`

## Blocker

**2026-12-27T15:37:14.791Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: The input did not match the regular expression /^NOT-EVALUATED\(reading-unavailable: .*moduleGraph.*\) l-g\/cycle-repo/m. Input: [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/git-lens-selfcheck.test.mjs,plugin/test/git-lens-selfcheck.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：51f4e57d-a1d3-4225-a90b-a51cfa210e3c
- **续做轮处置（2026-12-28）**：已复现并定位到 fixture 闭包推导只认 `./`（见 Disposition 末节），修 fixture 后该文件 3 pass / 0 fail，scoped 门 480 tests / 0 fail。
