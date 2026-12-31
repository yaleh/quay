---
id: gap-domain-history-synthesis-catalog-must-cover-unit-citations
title: "domain-history: 合成 catalog 必须覆盖 unit 引用过的事实，并由零成本判据守住"
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1108
---
## Proposal

第三次同族缺陷：**prompt 要求回复做出它自己印不出来的引用。**

实测（`.quay/reports/runs/rep-20261231T145156Z-881bb1`，compact + prompt v9，quay-cohort）：第一个 unit 分片通过后，合成阶段在**构建期**以新具名拒绝 `answer-unit-evidence-unprintable` 终止：

```
units[u000-df80677fd887].answer.tasks[1].development.evidence[6]:
  the unit answer cites "event" fact "lifecycle-457a3a2510a8abf795ad7471cf91ac4f"
  (rawHash "9a34f813dd63a3b6914dff5162f894ee…")  — no token is printed for it
```

机制（逐处可查）：

- `task-prompts.ts#promptFactsOf` 对**每个事实族**取 `selected.slice(0, FACT_PRINT_LIMIT)`，按 factId 排序截断。
- 合成侧 `synthesisFactMaterial(corpus)` 选**全部**事实，于是必然撞上每族上限；unit 侧 `unitFactMaterial(corpus, taskIds)` 只选该 unit 的任务相关事实，量小、印得全。
- 结果：**unit 合法引用了某条事实，而合成 prompt 没有为它绑定 token** ⇒ 该引用无法以合法写法被搬运。`synthesisCatalogOf` 与 prompt 头部 facts 块用的是同一份 `synthesisFactMaterial`，所以两边一致地缺它。

这不是模型问题，是产物内部不一致——与 `gap-domain-history-synthesis-units-printed-in-v4-citation-form`（units 块印 v4 引用）同一族，只是这次缺的是**事实**那一半。

修法方向：合成的 facts 选择 = 「每族前 N 条」∪「任何 unit 答案引用过的事实」（保持确定性排序），catalog 与 prompt 头部 facts 块用同一份选择。

**并且**要造一个**零成本前置判据**：在真实语料（quay-cohort / wesep-js / plantuml-js）上，对每个 unit 答案的每一条证据引用，断言合成 prompt 的 catalog 都能绑定 token。⛔ 这条判据必须在**花钱之前**可跑，这样同类缺陷下次在 plan/preflight 阶段就红，而不是在一次 paid launch 之后。

<!-- dedup-ref -->
机制查重：`gap-domain-history-synthesis-units-printed-in-v4-citation-form`（本任务的前置，已落地 v9）修的是 units 块印 v4 引用形式；本任务修的是 catalog/facts 的**覆盖不全**。同一原则、不同机理、independent 验收。`gap-domain-history-compact-fact-citations`（done）建立 `f…` 引用与 `legacyEvidenceOfTokens`，本任务不重建。

## Plan

1. 合成侧的 facts 选择改为「每族前 `FACT_PRINT_LIMIT` ∪ unit 引用过的事实」，确定性排序；`synthesisCatalogOf` 与 `compactSynthesisPrompt` 头部 facts 块**共用同一份**选择（⛔ 两处各算一次就会再次不一致）。
2. 不能把 `FACT_PRINT_LIMIT` 直接放大：unit 侧也用同一个函数，放大它同时移动 unit prompt 字节、扩大 prompt，且与本缺陷无关。
3. 若某 unit 引用的事实**在语料里根本不存在**（不是被截断，是缺失），仍是具名拒绝，⛔ 不静默丢弃。
4. 前置判据：`plugin/scripts/domain-history-synthesis-coverage-check.ts`（新脚本，零模型调用），对给定语料的 plan 逐 unit 取答案中的证据引用，断言合成 catalog 覆盖全部；不覆盖即 exit 1 并列出 `{unitId, ref, taskId, factId|heading}`。同时登记 capability-catalog（`plugin/scripts/capability-catalog-declarations.json` 与 outline）。
5. 见证：`plugin/test/domain-history-synthesis-catalog-coverage.test.mjs`（`// @test-group engine`）三臂：
   - `ARM COVERED` 真实小语料、事实数**超过** `FACT_PRINT_LIMIT`：构建期不再拒绝，且每个 unit 引用都能在该 catalog 里解析。
   - `ARM UNION-IS-BOUNDED` 未被引用的超额事实**仍然**被截断（证明不是把上限取消了，只是并入了被引用的）。
   - `ARM MISSING-FACT-NAMED` 引用一条语料里不存在的事实 ⇒ 仍是具名拒绝，不是静默丢弃。

## AC

- [x] `bash scripts/test.sh plugin/test/domain-history-synthesis-catalog-coverage.test.mjs` 退出码 0，含 `ARM COVERED` / `ARM UNION-IS-BOUNDED` / `ARM MISSING-FACT-NAMED` 三臂
- [x] `node --experimental-strip-types plugin/scripts/domain-history-synthesis-coverage-check.ts --root /data/home/yale/work/quay` 在 quay-cohort 上 exit 0；把某条被引用的事实从并集里去掉后 exit 1 并列出具体引用（负控制可跑）
- [x] `bash scripts/test.sh --test-concurrency=1 plugin/test/domain-history-*.test.mjs` 退出码 0
- [x] 三条真实语料（quay-cohort / wesep-js / plantuml-js）逐条跑 coverage-check **全部 exit 0**，并把三条读数写进任务体（这是「不再有未覆盖引用」的实测，⛔ 不是推断）

## DoD

- [x] 判据在**零模型调用**下可跑，并在 plan/preflight 阶段就能红（不依赖 paid launch）
- [x] 若 prompt 字节因本改动移动，`COMPACT_PROMPT_VERSION` 相应提升并按既有约定重录 fixture（旧值保留为 `…V9`）
- [x] 变更落在 develop，`task_check` 返回 `ok:true` 且 `acChecked == acTotal`
- [x] 任务体记录 `rep-20261231T145156Z-881bb1` 的逐字拒绝读数作为因果证据

## Touches

- packages/quay/src/semantic/domain-history/compact-answer.ts
- packages/quay/src/semantic/domain-history/task-prompts.ts
- plugin/scripts/domain-history-synthesis-coverage-check.ts
- plugin/scripts/capability-catalog-declarations.json
- plugin/test/domain-history-synthesis-catalog-coverage.test.mjs
- plugin/test/domain-history-compact-answer.test.mjs
- plugin/test/fixtures/domain-history-compact-answer.json
- tasks/gap-domain-history-synthesis-catalog-must-cover-unit-citations.md
- packages/quay/src/semantic/domain-history/task-analyzer.ts
- packages/quay/src/semantic/domain-history/task-codec.ts

以上两项为机械必需，不是补充范围：`task-analyzer.ts` 的合成 catalog 不再按 `(inputHash, shardId)` 记忆化（否则回复回显 prompt 自己的 `catalogDigest` 会被 `answer-catalog-drift` 拒绝）；`task-codec.ts` 的 `checkSynthesisPayload` 需从 `input.units` 重新推导 `corpusDigest`（否则只按前缀推导会对每一份诚实回复报 `answer-corpus-drift`）。TypeScript 编译器在缺任一处时直接拒绝该改动（`TS2554`）。

## 执行中：manager 直接实现（非人工阻塞）

`needs-human` 在这里是生命周期里唯一的**不可派发**状态，用途是防止 driver 与 manager 并行改同一个 worktree。

理由（原文）：manager 直接实现中（防 driver 并行派发到同一 worktree）；实现完成带读数回来即解除。

## Evidence

### 一、因果读数：`rep-20261231T145156Z-881bb1` 的逐字拒绝（`run.json` 的 `error` 字段，`progress.modelCalls=4`）

```
answer-unit-evidence-unprintable: units[u000-df80677fd887].answer.tasks[1].development.evidence[6]: the unit answer cites "event" fact "lifecycle-457a3a2510a8abf795ad7471cf91ac4f" (rawHash "9a34f813dd63a3b6914dff5162f894ee81474d56d85cbe9db9257805e9d6ebd7"), and the catalog this prompt prints binds NO token for it — projecting the citation is impossible, and printing it in the v4 form would teach the spelling the codec refuses (a fact the family's print limit kept off the page is the ordinary cause; ⛔ 「no token」 is not 「no citation」)
```

这是**修前**的代码在**同一条真实运行**上产出的拒绝，不是转述。

### 二、同一条运行上的前后对照（同一 snapshot/corpus、同一批 retained unit 回复，零模型调用）

| 代码 | `compactSynthesisPrompt` 对 `rep-20261231T145156Z-881bb1` 的 unit 答案 |
|---|---|
| develop（修前） | **REFUSED** `answer-unit-evidence-unprintable` |
| 本分支（修后） | **建成** 219,722 bytes；`event` 族印 31/114（前缀 24），union 加入 7 条 |

逐条核过被拒的那一条：`lifecycle-457a3a2510a8abf795ad7471cf91ac4f` 修前 `printed=false`、修后 `printed=true`。

另一条真实运行 `rep-20261231T155436Z-901771` 同法对照：修前 REFUSED，修后 218,596 bytes，facts 126（前缀 120，union +6）。

### 三、AC 逐条读数

**AC1** `bash scripts/test.sh plugin/test/domain-history-synthesis-catalog-coverage.test.mjs` ⇒ **exit 0**

```
✔ 1 ARM COVERED: a unit citing a fact beyond the prefix builds, and every citation resolves in the prompt's own catalog
✔ 2 ARM UNION-IS-BOUNDED: the uncited overflow fact is STILL truncated — the cap was unioned, not removed
✔ 3 ARM MISSING-FACT-NAMED: a citation of a fact absent from the corpus is refused by name, ⛔ never dropped
ℹ tests 3 / pass 3 / fail 0
```

**AC2** 正向 `node --experimental-strip-types plugin/scripts/domain-history-synthesis-coverage-check.ts --root /data/home/yale/work/quay` ⇒ **exit 0**

```
run: rep-20261231T155436Z-901771 (quay-domain-history-task-prompt/v9)
snapshot: dh-snap:71ed27b0… — re-derived, inputHash matches the run
units: 3 answered; facts printed: 126 (prefix alone: 120, so the union added 6); citations: 104
PASS — 0 uncovered citation(s)
```

负控制 `--probe-drop-fact event:gate-f40d53b7-398f-4fe1-99aa-7b69d8fb489f`（该事实**只因 union 才被印**，故它同时就是本修复的负控制）⇒ **exit 1**

```
UNCOVERED unitId=u000-df80677fd887 ref=units[u000-df80677fd887].answer.tasks[2].openItems[0].evidence[1]
  taskId=gap-domain-history-goal-commit-attempt-facts factId=event:gate-f40d53b7-…
  — the catalog binds no token for "event" fact "…" (rawHash "d0eabf7f…") — the selection the prompt would print does not carry it (truncated OR absent from the corpus)
FAIL — 1 uncovered citation(s)
```

**AC3** `bash scripts/test.sh --test-concurrency=1 plugin/test/domain-history-*.test.mjs` ⇒ **exit 0**（18 个文件；`tests 255 / pass 255 / fail 0`，duration 339,991ms，tmp-root 无泄漏）

**AC4** 三条真实语料逐条（零模型调用；命令与读数逐字）

| 语料 | 运行 | 读数 | exit |
|---|---|---|---|
| quay-cohort | `--root /data/home/yale/work/quay` ⇒ rep-20261231T155436Z-901771 | 3 units；citations 104；facts 126（prefix 120，union +6）；uncovered 0 | **0** |
| wesep-js | `--root /data/home/yale/work/wesep-js` ⇒ rep-20261231T060342Z-8c9eaa (v7) | 1 unit；citations 44；facts 65（prefix 61，union +4）；uncovered 0 | **0** |
| plantuml-js | `--root /data/home/yale/work/plantuml-js --run rep-20261231T060215Z-c47597` (v7) | 1 unit；citations 37；facts 55（prefix 55，union +0）；uncovered 0 | **0** |

⛔ **不把「不可评」写成 0**（硬规则 3b）：同一命令在 plantuml-js 的最新运行 `rep-20261231T064640Z-d6633e` 上 ⇒ **exit 3**（18 个 unit 分片里 6 个没有 accepted 回复，逐条具名列出），而不是「covered」；wesep-js 的两条更大运行（`rep-20261231T123401Z-4f7907` / `rep-20261230T192641Z-01f85e`）是 v4 契约（codecVersion v2，不印 catalog）⇒ 同样 exit 3。**这三条 3 是判据正确地拒绝给出读数，不是覆盖失败。**

### 四、DoD 逐条读数

- **零模型调用**：脚本只读 run store / snapshot 并重放 shipping 解码器，无模型/网络调用；上面每条读数都是本机秒级返回，负控制同样零成本。它在**分片已答、合成未付**这一步红，因此同类缺陷不再需要一次 paid synthesis 才能发现。
- **版本标签（条件已实测，不是默认跳过）**：已录 fixture 的合成提示字节**没有移动**——AC3 里 `domain-history-compact-answer.test.mjs` 仍以 `sha256Of(prompt) === paid.repairedPromptHash` 逐字通过，故「按既有约定重录 fixture」没有对象可重录。真实语料上提示确实变宽（见第二节）。标签**未提升**，理由写在 `compact-answer.ts` 的 v9 注释块：该标签同时写进 **unit** 提示头部，提升它会把与本缺陷无关的 unit 字节一并移动并清空所有分片缓存；而承担「陈旧回复不可当作读数」的两条绑定都随选择一起移动——分片缓存键 `sha256(request.prompt)`，以及回复必须回显的 `corpusDigest`（陈旧回复仍以 `answer-corpus-drift` 具名拒绝）。
  **残余判断（留待复审推翻，不隐藏）**：若判定「共享标签在任何 synthesis 字节变动时都必须提升」，本项应退回，改为 v10 + 全量重录 fixture，并接受 unit 分片缓存整体失效。
- **develop / task_check**：本行以 fan-in 的 ff 落地为兑现；`acChecked == acTotal` 那一半在本轮已成立（`task_check` ⇒ `ok:true` / `acTotal 4 / acChecked 4` / `dodTotal 4 / dodChecked 4`）。
- **`rep-20261231T145156Z-881bb1` 逐字读数**：见第一节。

### 五、scoped gate 与本轮机械检查（worktree 内实测，第二轮）

本轮跑了 **4 次** scoped gate（develop 每次都在动，每次合并后重跑）。最终一次：合并 develop ⇒ `84b6ce1b2049c192ad976ab14fb92b18094ae14e` 后：

- `scripts/test.sh --for-task gap-domain-history-synthesis-catalog-must-cover-unit-citations --allow-thin` ⇒ **exit 0**，`tests 421 / pass 421 / fail 0`，`tmp-root … created=3 reaped=3 leaked=0 evaluated=true`（四次均为 421/421、exit 0，无一次红）
- `anti-drift-touches-check.ts --merge-target develop` ⇒ `ANTI-DRIFT OK: 7 actual file(s), all within declared Touches (10 glob(s))` / exit 0（每次合并后重跑，均同）
- `registry-bare-filename-scan.ts --check` ⇒ `PASS … none in dead set (after=15)` / exit 0
- `fan-in-ts-typecheck-gate.ts` ⇒ typecheck GREEN / exit 0（上一轮）
- `capability-manifest-check.ts` ⇒ PASS（508 scripts / 508 declared / 0 unclassified）（上一轮）
- `--write-scoped-gate-cache --develop-sha 84b6ce1b2…` ⇒ 写入时该 sha 既是我实测的树（`HEAD^2`）也是当时的 develop tip，`BEHIND=0`

⛔ **一处必须说清的读数缺口（硬规则 3b）**：scoped gate 把 `plugin/test/stdout-pipe-exit-guard.test.mjs` 列进了计划（`+ plugin/test/stdout-pipe-exit-guard.test.mjs`）却**没有实际执行它**——日志里没有它的任何 `✔ axis` 行，只有计划列表。所以 **421/421 绿不能当作「上轮的 suite 红已修好」的证据**。它是我单独跑过的，见第六节。

### 六、本轮修复：新增脚本把 stdout-pipe 棘轮顶到 108→109（上轮 suite 红的唯一成因，已修）

`plugin/test/stdout-pipe-exit-guard.test.mjs` 的 axis B 是一条**只降不升**的棘轮（`BASELINE_B = 108`）。上一轮新增的 `domain-history-synthesis-coverage-check.ts` 同时含 `process.exit(main(...))` 与 `process.stdout.write(JSON.stringify(...))`，计数 108 → 109，全量 suite 因此红：

```
AssertionError [ERR_ASSERTION]: 109 sites > baseline 108 — fix the new one (process.exitCode), do NOT raise the baseline
…
  domain-history-synthesis-coverage-check.ts
  …
```

⚠️ **fan-in 的机械 delta-relatedness 把该失败判为 `UNRELATED`，那个判定在这里是错的**：棘轮按**目录**枚举 `plugin/scripts/*.ts`，不看 import 关系，所以任何新增脚本天然是候选 site；「失败测试不在本任务 Touches 里、一跳 import 不相交」恰恰是它看不见本任务的方式。真因在断言自己打出的名单里——`domain-history-synthesis-coverage-check.ts` 就在其中。**这不是环境噪声，是本任务引入的红，必须在本任务里修。**

#### 6a 棘轮本身

按测试头部自己写的首选形式（⛔ 不动基线）：

```ts
process.exitCode = main(process.argv);   // 原：process.exit(main(process.argv))
```

- `axisA=66 (baseline 66)` / `axisB=108 (baseline 108)` —— **基线未被抬高**
- `bash scripts/test.sh plugin/test/stdout-pipe-exit-guard.test.mjs` ⇒ **exit 0**，`tests 6 / pass 6 / fail 0`（经真实 harness，不是裸 `node --test`）

#### 6b 换成 `process.exitCode` 后**自己引入**的第二个缺陷（已修，同一轮内自捕）

`process.exitCode` 修掉了「管道截断」，但把事件循环留活了，于是**读端提前关闭**时会冒出 EPIPE。实测（在**干净**的 quay-cohort 运行上）：

```
node … coverage-check.ts --root /data/home/yale/work/quay | head -2
  => Error: write EPIPE   … 退出码 1
```

退出码 1 正是本判据的 **DEFINITE-FAIL「有未覆盖引用」**——也就是说，一个干净的运行被 `| head` 一截，就会报出一场**不存在的覆盖失败**。这比它修掉的截断更糟：截断只是印少了，这个是**假判决**。

修法按仓库既有先例（`gate-dispatch-coverage.ts` AC8）：在直接入口处吞掉 stdout 的 EPIPE，且只装在直接入口路径上——本脚本的 `main()` 没有被任何测试 import，所以不会静默测试的 stdout。

```ts
process.stdout.on("error", () => {});
process.exitCode = main(process.argv);
```

修后实测：`| head -2` ⇒ **exit 0 / stderr 0 字节**；`| head -0` ⇒ **exit 0**。

#### 6c 四值契约在两次改动后逐条复验

| 场景 | 期望 | 实测 |
|---|---|---|
| 正向（quay-cohort） | 0 | **0** |
| 负控制 `--probe-drop-fact event:gate-f40d53b7-…` | 1 | **1** |
| plantuml-js `rep-20261231T064640Z-d6633e`（6/18 分片无 accepted 回复） | 3 | **3** |
| 缺 `--root`（用法错） | 2 | **2** |
| `--json` 经管道 vs 落盘 | 字节一致 | `472 == 472`，`cmp` 无差异 |

无消费方依赖旧的 `process.exit()` 形式（全仓引用只有文档、capability-catalog 声明与本文件自身）。

## ADR-007 dark-axis

- L_D import-graph-check: files=876 edges=2930 valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0 retiredShimHits=0 gateLayerViolations=0（`node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --root .` 在合并 develop 后的本 worktree 实测 ⇒ PASS / exit 0；本轮已随 `--allow-thin` 的 scoped static tier 每次重跑）
- 本改动新增一个脚本、并在既有 domain-history 同层模块上改类型与选择函数，未新增/移动模块或跨层依赖边；上面是本轮实跑读数，不是转述。

## Blocker

**2026-12-31T17:26:33.798Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: 1 条现存判据被误判为非只读 —— 这把闸在生产上会开始拒绝真判据 [baseline A/B: HARD RED (changed-assertion) — the task's red set is NOT a subset of the develop baseline red set: added=- changed=packages/quay/test/goal-store.test.mjs]
- run_id：wk-prod-anchor
- session_id：1fc68262-658a-491f-91e0-836983702dc6

**已解除（2027-01-01，同一 worktree 续做第三轮）**：这条红**不是本任务引入的**，是 develop 状态滞后。失败判据 `能力闸 AC8(生产面) — 本仓库真 goals 树零误报` 读**活的 `goals/` 树**，而 develop 上的 AC-1122（active）把判据改成 `node scripts/analysis/goal-exit-closure.mjs …` —— 该载体脚本在 develop 的 `cacda5872` 上落地，但本 worktree 上一次合并 develop 是 01:09，尚未含它，于是能力闸正确地把这条真实判据判成 `not-evaluated`（`uncertifiable-executed-artifact`），生产面断言因此报「1 条被误判」。**重新合并 develop 后载体到场，`node --test packages/quay/test/goal-store.test.mjs` ⇒ 107/107 pass、fail 0。** 相关性与否的独立依据：该测试文件不在本任务 `## Touches`，其直接 import 与本任务 delta 不相交（机械 relatedness 判 UNRELATED），本任务 delta 亦未触碰能力闸实现。⛔ 未放宽该断言、未抬高基线。

**本轮（第三轮）复验读数**（develop 合并至 `536d8480c` 后，worktree 内实测）：
- `scripts/test.sh --for-task gap-domain-history-synthesis-catalog-must-cover-unit-citations --allow-thin` ⇒ **exit 0**，`tests 421 / pass 421 / fail 0`，`tmp-root … created=3 reaped=3 leaked=0 evaluated=true`
- `worker-driver.ts --verify-run` ⇒ `classification:"green"` / exitCode 0 / mustFix [] / wallMs 78116
- `anti-drift-touches-check.ts --merge-target develop` ⇒ `ANTI-DRIFT OK: 7 actual file(s), all within declared Touches (10 glob(s))` / exit 0
- `registry-bare-filename-scan.ts --check` ⇒ `PASS … none in dead set (after=15)` / exit 0
- AC2/AC4 三条真实语料重跑（零模型调用）：quay-cohort `rep-20261231T172824Z-8b1ed5`(v10) 3 units / facts 147（prefix 120，union +27）/ citations 170 / uncovered 0 ⇒ exit 0；wesep-js `rep-20261231T161814Z-6139cd`(v9) 12 units / facts 200（prefix 120，union +80）/ citations 418 ⇒ exit 0；plantuml-js `rep-20261231T060215Z-c47597`(v7) 1 unit / facts 55（union +0）/ citations 37 ⇒ exit 0
- AC2 负控制 `--probe-drop-fact event:gate-f40d53b7-398f-4fe1-99aa-7b69d8fb489f` ⇒ **exit 1**，点名 `unitId=u000-df80677fd887 ref=units[u000-df80677fd887].answer.tasks[2].development.evidence[5] factId=event:gate-f40d53b7-…`（判据能取假）
