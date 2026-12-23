---
id: gap-goal923-served-model-provenance-uncovered
title: GOAL-923 两平面 provenance 记录 servedModel（AC-1046）：semantic 由 launcher
  stream 读出、report 顶层汇总且不静默丢弃多值差异，五臂 witness 可打红
status: ready
labels:
  - gap
  - defect
  - goal-sufficiency
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-923
goal_ac: AC-1046
---
**type:** proposal

## Proposal

**状态｜人已于 2026-12-23 裁定采纳 option (a)，`AC-1046` 已由裁定轮写入 canonical goal store 并 `status: active`（`goal gate AC-1046 --dry-run` 现读 `not-evaluated`，原因逐字：witness absent）。本任务因此由「提案」转为 `AC-1046` 的实现任务，`goal_ac: AC-1046`。**

**裁定落地读数（裁定轮当场取，逐字）**

```
$ node packages/quay/bin/quay.js goal gate AC-1046 --dry-run --json
  "verdict": "not-evaluated",
  "reason": "not-evaluated (declared): acceptance failed (exit 3) — NOT-EVALUATED:
             the served-model witness ./plugin/test/semantic-report-served-model.test.mjs is absent
             — declared≠served and the no-silent-drop rule are asserted nowhere"
  "dryRun": true        ← AC 已 active，且今天如实读 not-evaluated（不冒充 pass）
$ git log --oneline -1 -- goals/AC-1046-*
  564bf41ca goals: AC-1046 create by cli:3530930
$ git log --oneline -1 -- docs/references/semantic-report-planes.md
  50504722c docs: semantic-report-planes §1 身份词四→五（补 servedModel，AC-1046 裁定）
```

### 〇、人的裁定（2026-12-23，逐字）

> 裁定 `gap-goal923-served-model-provenance-uncovered`：采纳 Option (a)，批准新增并激活 `AC-1046`。
>
> 1. **核心原则** 以 `GOAL-923` 正文 S2（五个字段：`job` / `role` / `declaredModel` / `servedModel` / `transport`）为准。`declaredModel` 与网关实际返回的 `servedModel` 可能不一致，因此 `servedModel` 必须作为一等 provenance 字段记录，不能只作为 `latest` 晋升前提存在。
> 2. **两个平面的记录要求**
>    - **semantic 平面**：round manifest 必须显式记录 `servedModel`（与 `declaredModel` 并列写入 `provenance` 块），确保语义抽取缓存命名空间与实际服务模型可追溯、不误标。
>    - **report 平面**：保留现有逐 call 记录里的 `servedModel`，同时在顶层 `provenance` 块中汇总暴露 `servedModel`，与 semantic 平面及 `AC-1045` 的 `provenance` 结构保持一致；若单次 run 内出现多个不同的 `servedModel`，按**去重集合**记录（或若当前 schema 约束为单值，明确记录规则并保留完整 per-call 明细，不得静默丢弃差异）。
> 3. **文档与任务更新**
>    - 同步更新 `docs/references/semantic-report-planes.md` §1：将“四个身份词”修正为五个（补入 `servedModel`），消除派生文档与 `GOAL-923` S2 正文之间的不一致。
>    - 将 `gap-goal923-served-model-provenance-uncovered` 从 `needs-human` 推进到可执行状态（或按 `AC-1046` 拆分/关联实现与测试任务），确保验收能直接从 semantic 与 report 两平面的 manifest/provenance 读出 `servedModel`。

### 一、这条 AC 承接的那句话（逐字）

`goals/GOAL-923-….md:43`，`## 退出条件` 第 2 条逐字：

> 2. extraction/report 的 run manifest 能读出 job/role/model/transport；role 不再是 job 的唯一线索。

`goals/GOAL-923-….md:17`，`## 范围` S2 逐字（这句也进判据输入：`goal-sufficiency-judge.ts` 的 `scopeSections()` 原样喂给判官，且进 `sufficiencyCacheKey`）：

> S2：extraction/report 分别使用新 role；run manifest/journal 记录 `job`/`role`/`declaredModel`/`servedModel`/`transport`；job 由调用方声明，不从 role 名推断。

未被覆盖的字段 = **`servedModel`**：在域 8 条 AC（AC-1014/1015/1016/1017/1018/1019/1024/1045，AC-1013 已 superseded）全文命中 **0**，而 `declaredModel` 命中 4、`transport` 命中 2。负控制（同一谓词打在已知含它的样本上）：目标正文 **1** · `plugin/scripts/report-model-host.ts` **6** · `packages/quay/src/report/report-model-call.ts` **10** · `packages/quay/src/core/profile-roles.ts` **0**（缺口的准确座位）。

### 二、裁定轮之前的活载体读数（证明缺口在生产上成立）

```
.quay/semantic-cache/routine/manifest.json
  provenance = {"job":"semantic-extraction","role":"semantic-extractor","declaredModel":"v4.1flash","transport":"claude-code"}
  grep -c servedModel = 0                    ← 语义平面全文一次也没有
.quay/reports/runs/rep-20261221T150526Z-9937f0/run.json      （最新 synthesis.source="model" 的 run）
  modelCalls[0].servedModel = "v4.1flash"    ← report 平面逐 call 已有（全文 52 次命中）
  top-level provenance = absent              ← 顶层汇总块还没有
```

⇒ 语义侧读不出来源模型；report 侧只有逐 call、没有与 `AC-1045` 结构一致的顶层汇总；一次 run 内多个不同 `servedModel` 时没有任何机制保证差异不被丢弃。

### 三、实现要求（裁定 §2 的可执行形）

- **读法单一**：`servedModel` 从 launcher stream 读出（`result.modelUsage` 键 → 最后一条 `assistant.message.model` → `system/init.model`），读数实现只有一处（今天在 `plugin/scripts/report-model-host.ts` 的 `servedModelOf()`；语义侧 `plugin/scripts/task-semantic-routine.ts` 的 `readModelStream()` 只解 body + usage）。⛔ 不用 `declaredModel` 代入（`declare ≠ served`，alias 可以不同）。
- **形状**：`provenance.servedModel` = 非空字符串 | `null` + 具名 `servedModelReason` | 非空、无重复、成员均非空的**去重集合**（数组）。键必须在场（键缺席 ≠ launcher 未报告）。
- **不得静默丢弃差异**：report 顶层与逐 call 对账——|S|=0（S = 逐 call 去重非空集合）⇒ `null`+reason；|S|=1 ⇒ 该值或 `[该值]`；|S|≥2 ⇒ == S 的去重集合，**或** 单值 ∈ S + 非空 `servedModelRule`（裁定允许的单值 schema + 明确规则）。逐 call 明细一项不能删。
- **语义平面**：round manifest 的 `provenance` 与 `declaredModel` 并列记录它（与 `AC-1045` 的 `job`/`role`/`declaredModel`/`transport` 同一个块）。
- ⛔ 不改 latest 晋升规则（`AC-1004`/`AC-1017`）；⛔ 不改模型选择（Phase 1 两 role 仍继承 `llm-default`）；⛔ 不改 `GOAL-923` 正文/退出条件/其它 AC 的 criterion/expect。

### 四、`AC-1046` 的 criterion 正本

判据全文的**唯一正本**是 goal 记录载体（⛔ 本任务不复制、不改写它——复制就是漂移）：

```sh
node packages/quay/bin/quay.js goal show AC-1046 --json | jq -r '.criterion'
# 裁定轮写入并复核的 sha256：c6214d1ecb949e4bb203a913e925910271a018ab9b705842e25080cc2899d1d0
```

### 五、criterion 干跑（22 臂，裁定轮跑；`AC1046_ROOT` 注入 tmp 世界）

| 形态 | expect | got |
|---|---|---|
| 真仓（无 witness） | 3 | 3 |
| 真载体副本（语义 manifest + `rep-20261221T150526Z-9937f0` 原样复制，witness 就位） | 1 | 1（`semantic-round: provenance has no servedModel key`；CONTEXT: report `carrier predates the provenance block`） |
| 两平面单值 `"v4.1flash"`（正臂） | 0 | 0 |
| 单值改成 `["v4.1flash"]` | 0 | 0 |
| report 多值 \|S\|=2 + 去重集合 `["claude-served-x","v4.1flash"]` | 0 | 0 |
| report 多值 + 单值 + `servedModelRule` | 0 | 0 |
| report 多值 + 单值**无** rule | 1 | 1（具名「no servedModelRule」） |
| report 多值 + 集合漏一项 | 1 | 1 |
| `servedModel` 数组有重复 | 1 | 1（`not a dedup set`） |
| `servedModel: []` | 1 | 1（`empty set says nothing`） |
| 逐 call 全无值 + provenance `null`+reason | 0 | 0 |
| 逐 call 全无值 + provenance 有值 | 1 | 1（`no per-call record does — the reading has no source`） |
| 逐 call 有值 + provenance `null`+reason | 1 | 1 |
| semantic `servedModel: ["v4.1flash"]` | 0 | 0 |
| `servedModel: null` 无 reason | 1 | 1 |
| semantic 无键 | 1 | 1 |
| report 无 provenance 块 | 3 | 3 |
| semantic 无 manifest | 3 | 3 |
| 两平面全 `null`+reason | 3 | 3（`nonEmpty=0` ⇒ 「从没读过」的形状） |
| witness 红 / 缺臂 / 缺 witness | 1 / 1 / 3 | 1 / 1 / 3 |

22/22 与 expect 一致（含 live 真仓 3）。

### 六、落点与顺序

1. 先扩 `SemanticJobProvenance` / `ReportJobProvenance`（`packages/quay/src/core/profile-roles.ts`）＋ 语义侧 stream 读法（`readModelStream` 或共享 `servedModelOf`），让 round manifest 能写出该字段。
2. 再做 report 顶层汇总（`report-run-store.ts` 的 `RunManifest.provenance`；逐 call 明细保持不动），落实 |S| 三形态。
3. 写 witness（五臂；注入 seam，零真实模型调用），按 §五 的负臂形状打红。
4. 生产读数：landed 后由常驻 routine / `report run` 写入；本任务只对「landed 之后可读」那一半标注待外部（见 AC5）。

<!-- dedup-ref -->
关联任务（机制级）：`gap-goal923-transport-provenance-enforceable-ac`（`status: todo`，承接 `AC-1045` 的实现：`provenance{job,role,declaredModel,transport}`）与本任务共享 `packages/quay/src/core/profile-roles.ts` / `plugin/scripts/task-semantic-routine.ts` / `packages/quay/src/report/report-run-store.ts` / `plugin/scripts/task-semantic-manifest.ts`（`task-granularity-advice.ts --touches …` 的 `peers[]` 含它）；`gap-semantic-report-namespace-alignment`（`ready`）也共享语义 routine 落点。两者落在同一批载体上，由调度器按 Touches 串行；⛔ 本任务不重复 `AC-1045` 的 transport/job/role 判据，只补 `servedModel`。合并决策：**separate**（`AC-1046` 已是独立 criterion，人已裁定其结构）。

## AC

- [x] AC1｜**语义平面写读打通。** `RoundManifest.provenance` 出现 `servedModel`，值从 launcher stream 读出（`result.modelUsage` 键 → 最后一条 `assistant.message.model` → `system/init.model`），形状 ∈ {非空字符串, 去重数组, `null`+`servedModelReason`}，⛔ 不以 `declaredModel` 代入。贴写入点 `file:line` 与一次注入 seam round 的 `provenance` 原文。
- [x] AC2｜**report 顶层汇总且不丢差异。** `RunManifest.provenance.servedModel` 与 `modelCalls[].servedModel` 对账：|S|=0 ⇒ `null`+reason；|S|=1 ⇒ 该值或 `[该值]`；|S|≥2 ⇒ == S 的去重集合，或单值 ∈ S + 非空 `servedModelRule`。逐 call 明细一项不删。贴 |S|=1 与 |S|=2 两种注入产出的 `provenance` 原文与 `file:line`。
- [x] AC3｜**五臂 witness 可打红。** 新建 `plugin/test/semantic-report-served-model.test.mjs`，具名含 `served-model-is-read-off-the-stream-not-the-declared-alias` / `missing-served-model-is-null-with-a-named-reason` / `differing-served-models-are-not-silently-dropped` / `semantic-round-provenance-carries-servedModel` / `report-run-provenance-carries-servedModel`，`node --test --test-reporter=tap` 全绿；⛔ 自动化测试零真实模型调用（注入 seam；贴 `# pass` / `# fail` 与垫片调用计数 = 0）。
- [x] AC4｜**criterion 三态可判。** `AC1046_ROOT=<worktree> bash <AC-1046 criterion>`：witness 缺 / 红 / 缺臂三形态分别为 3 / 1 / 1；真实载体读数如实贴出（未带 `servedModel` 时就是 1 或 3，⛔ 不得写成通过）。
- [ ] AC5｜**生产读数（landed 并跑过一次之后成立）。** landed 后 `.quay/semantic-cache/routine/manifest.json` 与最新 model `run.json` 顶层 `provenance.servedModel` 可读出，`quay goal gate AC-1046 --dry-run --json` ⇒ `"verdict":"pass"`；贴 runId 与字段原文（待外部）
- [x] AC6｜**文档与越界。** `docs/references/semantic-report-planes.md` §1 为「五个身份词」且含 `servedModel`（`grep -c` 贴读数；worktree 分叉点若未含 `50504722c`，按同文补）；`git diff --name-only develop...HEAD` ⊆ `## Touches`；⛔ 不改 `GOAL-923` 正文/退出条件/其它 AC 的 criterion/expect；`task check --json` 的 `missing` 为 `[]`。

## DoD

真实落地 = **两平面生产载体真的读得出 `servedModel`，且判据能取假**：

- `.quay/semantic-cache/routine/manifest.json` 与最新 model `run.json` 顶层 `provenance.servedModel` 都按裁定 §2 的形状在场（贴 runId + 字段原文）；多值差异不是「静默取一个」；
- `quay goal gate AC-1046 --dry-run --json` 在 landed 树 ⇒ `verdict: "pass"`（不是 not-evaluated，也不是靠 witness 单臂）；
- witness 五臂绿、零真实模型调用；把 `servedModel` 换成 `declaredModel` 别名、把多值折成一个无 rule 的单值、删掉键——每一形态都被 §五 的负臂打红；
- `docs/references/semantic-report-planes.md` §1 五词、与 `GOAL-923` S2 不再两处说法。

⛔ 文件存在、witness 绿、任务体写了建议，都不是落地。

## Evidence

> 本轮 worker 在 worktree `/data/home/yale/work/quay-worktrees/gap-goal923-served-model-provenance-uncovered`（task 分支，fork `f518a9858` + 合入 `develop`）取得。生产读数见 AC5（待外部）。

### AC1 — semantic 平面写读打通

- 写入点：`plugin/scripts/task-semantic-manifest.ts:298`（`openRoundManifest` 把 provenance 规范化为「键在场」）· `:436` `recordServedModel`（每次调用折叠，多值成去重集合）· `plugin/scripts/task-semantic-routine.ts:777`（call 解析后折叠）。
- 读法单一：`plugin/scripts/report-model-host.ts:227` `streamEvents` · `:248` `servedModelOf`（`result.modelUsage` 键 → 最后一条 `assistant.message.model` → `system/init.model`）；routine 的 `readModelStream` 复用同一实现（`task-semantic-routine.ts:478`）。
- 注入 seam round（`launchFn` 注入 ⇒ transport=`replay`；2 次 call 报告两个不同 servedModel；零真实模型调用），持久化 manifest 原文：

```json
{"job":"semantic-extraction","role":"semantic-extractor","declaredModel":"declared-alias-9","transport":"replay","servedModel":["served-model-A","served-model-B"]}
```

（同 round 的 argv `--model` = `declared-alias-9`，⛔ 未被当成 servedModel。）

### AC2 — report 顶层汇总且不丢差异

- 写入点：`packages/quay/src/report/report-run-store.ts:255`（`RunManifest.provenance`）· `:458` `reportRunProvenance`（从 `modelCalls` 派生，逐 call 明细不动）· `packages/quay/src/report/report-service.ts:412`（每次 record flush）· `:705`（finalise）。
- 注入 spawn seam 的两次 `succeeded` report run（`prepareReportRun` + `executeReportRun`，`hostArgv` 注入；零真实模型调用），顶层 provenance 原文：

|S|=1：
```json
{"job":"report-map-reduce","role":"report-synthesizer","declaredModel":null,"servedModel":"served-one"}
```

|S|=2：
```json
{"job":"report-map-reduce","role":"report-synthesizer","declaredModel":null,"servedModel":["served-one","served-two"]}
```

第二次 run 的 `modelCalls` 保留两项（`served-one` / `served-two`），顶层集合 == 逐 call 去重集合。

### AC3 — 五臂 witness

`node --test --test-reporter=tap plugin/test/semantic-report-served-model.test.mjs`：`# tests 5` / `# pass 5` / `# fail 0`，具名臂逐字：`served-model-is-read-off-the-stream-not-the-declared-alias` · `missing-served-model-is-null-with-a-named-reason` · `differing-served-models-are-not-silently-dropped` · `semantic-round-provenance-carries-servedModel` · `report-run-provenance-carries-servedModel`。witness 不 import 任何 launcher，全部输入是字符串 fixture（垫片调用计数 = 0）。

### AC4 — criterion 三态可判

`AC1046_ROOT=<worktree> bash <AC-1046 criterion>` 的读数：

- witness 缺（暂时移走）⇒ `NOT-EVALUATED: the served-model witness ... is absent`，exit 3。
- witness 红（注入失败臂）⇒ `UNMET: the served-model witness is red`，exit 1。
- witness 缺臂（改名一臂）⇒ `UNMET: the witness never exercises the '<arm>' arm`，exit 1。
- 真实载体（本 worktree，witness 恢复）⇒ `NOT-EVALUATED: semantic-round ... / report-run ... / no production carrier ...`，exit 3。
- 正臂（tmp 世界：两平面均带值）⇒ `{"carriers":["semantic-round=\"v4.1flash\"","report-run rep-fixture=[\"served-a\",\"served-b\"]"],"nonEmpty":2}`，exit 0。
- 负臂（多值折成无 rule 单值）⇒ `UNMET: ... (no servedModelRule)`，exit 1。

⛔ 真实载体今天如实读 3（未 landed，生产载体尚无新的 servedModel），不写成通过。

### AC6 — 文档与越界

- `grep -c '五个身份词' docs/references/semantic-report-planes.md` = 1；`grep -c servedModel` = 2；worktree fork 已含 `50504722c`（无需再补）。
- `git diff --name-only develop...HEAD` = 9 个文件，全部在 `## Touches`；anti-drift：`ANTI-DRIFT OK — 9 actual file(s)`。
- 未改 `GOAL-923` 正文/退出条件/其它 AC 的 criterion/expect。

## Touches

- tasks/gap-goal923-served-model-provenance-uncovered.md
- packages/quay/src/core/profile-roles.ts
- plugin/scripts/task-semantic-manifest.ts
- plugin/scripts/task-semantic-routine.ts
- plugin/scripts/report-model-host.ts
- packages/quay/src/report/report-run-store.ts
- packages/quay/src/report/report-model-call.ts
- packages/quay/src/report/report-service.ts
- packages/quay/src/cli/semantic-warmup.ts
- packages/quay/src/cli/report.ts
- plugin/test/semantic-report-served-model.test.mjs
- plugin/test/semantic-extractor-role.test.mjs
- plugin/test/semantic-report-plane-baseline.test.mjs
- docs/references/semantic-report-planes.md

## Dark axis（ADR-007）

- L_G：该轴仍暗,理由:本任务只加一个 provenance 字段的读写与一条 witness（结构读数不变的字段级改动），未重测 L_D（doc:code）与 L_G（cycles/god-modules）；结构性读数归该里程碑的 dark-axis 判据。