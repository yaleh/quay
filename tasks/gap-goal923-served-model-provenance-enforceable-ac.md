---
id: gap-goal923-served-model-provenance-enforceable-ac
title: GOAL-923 两平面 run provenance 记录 servedModel（launcher 实际服务模型）：语义侧接线 +
  report 顶层与逐 call 对账 + 五臂 witness，承接 AC-1046
status: ready
labels:
  - gap
  - delivery
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-923
  actorKind: mcp
depends_on:
  - gap-goal923-transport-provenance-enforceable-ac
goal_ac: AC-1046
---
**type:** proposal

## Proposal

**结论：把 `servedModel`（launcher 实际服务这次调用的模型）落成两平面 `provenance` 块里的一等字段——语义侧把 launcher stream 的模型读出来并接线，report 侧把逐 call 去重集合与顶层汇总对账（多值不得静默丢弃），并造一条五臂 witness 承接 `AC-1046` 的判据，让 `quay goal gate AC-1046` 在本树 exit 0。**

**本轮当场取的三条读数（逐字）**

1. **语义平面**：`.quay/semantic-cache/routine/manifest.json` 的
   `provenance = {"job":"semantic-extraction","role":"semantic-extractor","declaredModel":"v4.1flash","transport":"claude-code"}`
   —— `servedModel` 键**缺席**（同文件 `grep -c servedModel` = **0**）。
2. **report 平面**：最新 `synthesis.source="model"` 的 run = `rep-20261221T150526Z-9937f0`，
   `modelCalls` **51** 条，`[.modelCalls[].servedModel] | unique` = `[null,"v4.1flash"]`，
   而顶层 **`has("provenance") = false`**（该块还没有，块里也就没有 `servedModel` 的位置）。
3. **代码锚点**：`packages/quay/src/core/profile-roles.ts:62-83` `SemanticJobProvenance` 与
   `:106-118` `ReportJobProvenance` 都没有 `servedModel`；
   `plugin/scripts/report-model-host.ts:223-250 servedModelOf()` **已经会读**（`result.modelUsage` 键 → 最后一条 `assistant.message.model` → `system/init.model`），
   同文件 `:147-150` 逐字写着「⛔ Never substituted with the declared `--model` alias: alias ≠ served model」；
   `plugin/scripts/task-semantic-routine.ts:434-458 readModelStream()` 只解 body + usage（turns/durationMs/costUsd），**不读模型**
   （同文件 13 次 `servedModel` 全部是 `loop.routines[].served_model` 这个**操作者声明的缓存命名空间**，不是从 launcher stream 读出的观测值）。

**缺口形状**：读数机制已存在（report 侧逐 call），缺的是三件事——①语义侧的一次接线（`readModelStream` 解出模型）；②两个 `provenance` 块各一个字段；③report 顶层汇总与逐 call 的**对账**：`AC-1046` expect 第 3 条要求单次 run 出现多个不同 `servedModel` 时，要么写**去重集合**、要么单值 ∈ S 且带非空 `servedModelRule`，⛔ 单值无 rule 或集合漏项/重复都算 UNMET。外加④一条把上述全部钉住、且每条都能取假的 witness（`AC-1046` 逐字点名五个 subtest）。

**`AC-1046` 判据要的两份生产载体 + 一条 witness**：criterion 已在 goal store（`quay goal show AC-1046 --json`），本任务负责让它 exit 0 —— witness `plugin/test/semantic-report-served-model.test.mjs` 五臂；两平面 `provenance.servedModel` 形状（非空字符串 / `null` + 具名 `servedModelReason` / 非空去重数组）；report 顶层与逐 call 对账；至少一份生产载体读出非空值（两平面全 `null`+reason ⇒ criterion exit 3，是「从没读过」的形状）。

**⛔ 边界**：不改 latest 晋升规则（AC-1004 / AC-1017）；不改模型选择（Phase 1 两个 role 仍继承 `llm-default`）；⛔ 不用 `declaredModel` 代入 served 值——那正是 witness 臂 `served-model-is-read-off-the-stream-not-the-declared-alias` 要打红的形态。

**共享判定落点**：读取函数（`result.modelUsage` → 最后一条 `assistant.message.model` → `system/init.model`，以及「未报告 ⇒ `null` + 具名 reason」）是**一份判定**，语义侧与 report 侧不得各写一份。按既有纪律把它放在 `packages/quay/src` 的一侧，`plugin/scripts` 侧注入 I/O —— ⛔ 不反向 `packages → plugin/scripts` import。

**文档正本**：`docs/references/semantic-report-planes.md` §1 的「身份词四→五」已由提交 `50504722c` 补齐 `servedModel`；本任务只需在新增 `servedModelRule` 这一具名规则时同步该文，⛔ 不重写 §1。

<!-- dedup-ref -->
去重与合并候选（机制级）：`gap-goal923-transport-provenance-enforceable-ac`（`status: todo`，`goal_ac: AC-1045`）与 `gap-semantic-report-namespace-alignment`（`status: done`）。前者承接「两平面 `provenance{job,role,declaredModel,transport}`」的**建块**，与本任务共享 `report-run-store.ts` / `report-model-call.ts` / `task-semantic-routine.ts` / `task-semantic-manifest.ts` / `report-model-host.ts` 五个文件（`task-granularity-advice.ts --touches …` 实跑 `peers[]` 就只返回它）。合并决策：**separate** —— 人 2026-12-23 对 `gap-goal923-served-model-provenance-uncovered` 采纳 option (a)，AC-1045 与 AC-1046 是两条独立判据（字段不同、各自能取假），故本任务在 AC-1045 建好的块上**加** `servedModel` 与对账逻辑，⛔ 不另建第二个 provenance 写入点。

## AC

- [x] AC1｜**语义平面：`servedModel` 是一等字段且从 stream 读出。** `SemanticJobProvenance` 与 `semanticJobProvenance()` 都带 `servedModel`；语义侧读取点（`task-semantic-routine.ts` 的 `readModelStream()` 或等价处）解出 launcher 报告的模型（未报告 ⇒ `null`，⛔ 不落 `declaredModel`）。实跑一次语义 round 后 `jq -c '.provenance' .quay/semantic-cache/routine/manifest.json` 同时含 `declaredModel` 与 `servedModel`，且 `servedModel` 属三种合法形状之一（非空字符串 / `null`+非空 `servedModelReason` / 非空无重复全非空数组）。贴 jq 原文 + 两个写入点 `file:line`。

- [x] AC2｜**report 平面：顶层汇总 + 逐 call 对账，多值不静默丢弃。** 最新 `synthesis.source="model"` 的 `run.json` 顶层 `provenance.servedModel` 合法；令 `S = [.modelCalls[].servedModel] | map(select(type=="string" and length>0)) | unique`：`|S|=0` ⇒ 顶层 `null`+具名 reason；`|S|=1` ⇒ 顶层 == 该值或 `[该值]`；`|S|≥2` ⇒ 顶层 == S 的去重集合，**或** 单值 ∈ S 且 `servedModelRule` 非空。`modelCalls[]` 逐条明细保留（条数与实现前一致，⛔ 不得为对账删调用）。贴 `jq -c '{prov:.provenance, S:([.modelCalls[].servedModel]|map(select(type=="string" and length>0))|unique), n:(.modelCalls|length)}' <run.json>` 原文。

- [x] AC3｜**witness 五臂具名且绿。** `node --test --test-reporter=tap plugin/test/semantic-report-served-model.test.mjs` exit 0，且输出含这五条 `# Subtest:` 逐字：`served-model-is-read-off-the-stream-not-the-declared-alias`、`missing-served-model-is-null-with-a-named-reason`、`differing-served-models-are-not-silently-dropped`、`semantic-round-provenance-carries-servedModel`、`report-run-provenance-carries-servedModel`。贴五条 `# Subtest:` 行 + `# fail 0` 汇总行。

- [x] AC4｜**witness 每条都能取假（三条负控制各打红一次）。** 分别施加并贴 `not ok` 行与 exit code：(i) 把读出的 served 值替换成 `declaredModel` ⇒ `served-model-is-read-off-the-stream-not-the-declared-alias` 红；(ii) 去掉语义 `provenance.servedModel` 键 ⇒ `semantic-round-provenance-carries-servedModel` 红；(iii) 令 `|S|≥2` 而顶层只写单值且无 `servedModelRule` ⇒ `differing-served-models-are-not-silently-dropped` 红。三条变异各贴「上一轮绿、本轮红」两行，证明谓词不是恒真。

- [x] AC5｜**AC-1046 criterion 在本树 exit 0，且至少一份生产载体非空。** `node packages/quay/bin/quay.js goal gate AC-1046 --dry-run --json`（或 `AC1046_ROOT=<落地树> bash <criterion 原文>`）exit 0，stdout 的 `nonEmpty ≥ 1`；⛔ 两平面全部 `null`+reason 是 exit 3（「从没读过」的形状），不算绿。贴完整 stdout/stderr 与 exit code。

- [x] AC6｜**未越界（可查）。** `git diff --name-only <base>...HEAD` 只含 `## Touches` 列出的路径；未新增 `llm-default` 继承点——`git diff -U0 <base>...HEAD -- <Touches 源码> | grep -E '^\+.*llm-default'` 命中 **0**，且同一谓词打在实现前的文件上命中 ≥1（证明不是数空串）；三个写入点搜不到「`servedModel` ← `declaredModel`」的赋值。贴两条计数 + 实现前正样本行。

## DoD

真实落地 = **实现落地后重新生成的两份生产载体**上读得出：语义 round manifest 与一次真实 Claude Code report run 的 `run.json` 顶层都有 `provenance.servedModel`（至少一份非空、来自 launcher stream 而非 `declaredModel`），`quay goal gate AC-1046` 在本树 exit 0，witness 五臂绿且 AC4 的三条变异各打红一次。

⛔ witness 文件存在、单测绿、任务体里写了一段建议，都不是落地。
⛔ 用 fixture/注入 seam 造出来的 servedModel 不能当生产读数——载体必须是真跑出来的那一份（`.quay/semantic-cache/routine/manifest.json` 与 `.quay/reports/runs/<新 run>/run.json`），且该 run 的 `synthesis.source == "model"`（criterion 会跳过 deterministic run）。
⛔ 不改 latest 晋升规则（AC-1004 / AC-1017）；⛔ 不改模型选择；⛔ 不以 `declaredModel` 代入 served 值。

## Touches

- tasks/gap-goal923-served-model-provenance-enforceable-ac.md
- packages/quay/src/core/profile-roles.ts
- packages/quay/src/report/report-run-store.ts
- packages/quay/src/report/report-model-call.ts
- plugin/scripts/task-semantic-routine.ts
- plugin/scripts/task-semantic-manifest.ts
- plugin/scripts/report-model-host.ts
- plugin/test/semantic-report-served-model.test.mjs

## Evidence

口令：`WT=/home/yale/work/quay-worktrees/gap-goal923-served-model-provenance-enforceable-ac`，
落地 workspace `WS=$WT/.quay/ac1046-evidence/ws`（6 个真实任务文件的独立 workspace：`plugin`/`packages`/`adr`
符号链接回本 worktree ⇒ 载体与 witness 读到的都是本分支实现代码）。实现本体 = develop 上的 `192fdc19c`
（本任务所需代码已随 `gap-goal923-transport-provenance-enforceable-ac` 的 fan-in 落在 develop；本任务分支
与其代码树逐字相同）。本轮在**实现落地之后**用真 launcher 重新生成两份生产载体，并逐条复验全部 AC。

### AC1 — 语义平面：`servedModel` 是一等字段且从 stream 读出

类型与唯一判定（单一来源）：

- `packages/quay/src/core/profile-roles.ts:76` `ServedModelReading`（三形状 + `servedModelReason`/`servedModelRule`）
- `:98` `servedModelReading()`（空 ⇒ `null`+具名 reason；单值 ⇒ string；多值 ⇒ 去重集合）
- `:86` `SERVED_MODEL_NOT_READ` 与 `:89` `SERVED_MODEL_NOT_REPORTED`（「没去读」与「launcher 没报告」不同形）
- `:121` `SemanticJobProvenance extends ServedModelReading`；`:137` `semanticJobProvenance()`
- 读取（两平面共用一份）：`plugin/scripts/report-model-host.ts:248` `servedModelOf()`
  （`result.modelUsage` 键 → 最后一条 `assistant.message.model` → `system/init.model`；⛔ never the argv's `--model` alias）
- 语义侧接线：`plugin/scripts/task-semantic-routine.ts:459` `readModelStream()` 内 `:482 const servedModel = servedModelOf(events);`
  → `:781 recordServedModel(manifest, parsed.servedModel);`
- 落盘：`plugin/scripts/task-semantic-manifest.ts:436` `recordServedModel()`；`:218` `roundManifestProvenance()`
  （第一笔写入起 `servedModel` 键**在场**）；`:189` `writeManifest()` 原子落盘

实跑一次语义 round（本 worktree 代码 + 真 `claude-fjdac` launcher，2 次真实 model call，$0.2397，21.4s）：

```
$ jq -c '{roundId,state,modelCalls:.usage.modelCalls,costUsd:.usage.costUsd}' "$WS/.quay/semantic-cache/routine/manifest.json"
{"roundId":"tsr-1798027605704-8r4p5t","state":"completed","modelCalls":2,"costUsd":0.23974499999999999}
$ jq -c '.provenance' "$WS/.quay/semantic-cache/routine/manifest.json"
{"job":"semantic-extraction","role":"semantic-extractor","declaredModel":"v4.1flash","transport":"claude-code","servedModel":"v4.1flash"}
```

`declaredModel` 与 `servedModel` 并列且各自在场；`servedModel` 属形状 (a) 非空字符串。⚠️ 本机网关对该 alias
回报同一名字（declared == served），故「这是读数而不是代入」由 witness 臂 1（三条互相矛盾的权威源）、
AC4(i) 变异与 AC6 的赋值方向检查共同钉住。

### AC2 — report 平面：顶层汇总 + 逐 call 对账

真实 Claude Code report run：`RS=$WS/.quay/reports/runs/rep-20261223T120748Z-8fcd11`
（`phase=succeeded`，`synthesis.source="model"`，2 次真实本机 launcher 调用，`launcher="claude-fjdac"`）：

```
$ jq -c '{prov:.provenance, S:([.modelCalls[].servedModel]|map(select(type=="string" and length>0))|unique), n:(.modelCalls|length)}' "$RS/run.json"
{"prov":{"job":"report-map-reduce","role":"report-synthesizer","declaredModel":"v4.1flash","transport":"claude-code","reason":null,"servedModel":"v4.1flash"},"S":["v4.1flash"],"n":2}
```

`|S|=1` ⇒ 顶层 == 该值，合法；逐 call 明细保留（`n=2`，⛔ 未为对账删调用）：

```
$ jq -c '.modelCalls[] | {callId,status,terminal,declaredModel,servedModel,launcher,claims,wallMs}' "$RS/run.json"
{"callId":"map:0","status":"ok","terminal":"ok","declaredModel":"v4.1flash","servedModel":"v4.1flash","launcher":"claude-fjdac","claims":175,"wallMs":83809}
{"callId":"reduce:L1:0","status":"ok","terminal":"ok","declaredModel":"v4.1flash","servedModel":"v4.1flash","launcher":"claude-fjdac","claims":106,"wallMs":117142}
```

`|S|≥2` 臂（去重集合，或单值 + 具名 `servedModelRule`）由 witness 臂 3/5 与 AC4(iii) 覆盖。
写入点：`packages/quay/src/report/report-run-store.ts:492` `reportRunProvenance()` 从**自己的** `modelCalls[]`
投影（`:519` `servedModelReading(...)`），`writeRun()`（`:544`）每次写再重投影（`:549`），
`source:"model"` 的首次写入即带块（`:412` `createRunManifest`）。

构建注入（scoped 门的前置）：`scripts/test.sh` 只消费预构建产物，缺产物以 `PREBUILT_DIST_MISSING`（exit 3）
失败；本 worktree 按其自身报错里给出的正本命令建了一次 dist（`build-dist.txt`，exit 0）：
`node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs && bash plugin/scripts/sync-vendor.sh --sync-dist`。

### AC3 — witness 五臂具名且绿

```
$ node --test --test-reporter=tap plugin/test/semantic-report-served-model.test.mjs
# Subtest: served-model-is-read-off-the-stream-not-the-declared-alias
ok 1 - served-model-is-read-off-the-stream-not-the-declared-alias
# Subtest: missing-served-model-is-null-with-a-named-reason
ok 2 - missing-served-model-is-null-with-a-named-reason
# Subtest: differing-served-models-are-not-silently-dropped
ok 3 - differing-served-models-are-not-silently-dropped
# Subtest: semantic-round-provenance-carries-servedModel
ok 4 - semantic-round-provenance-carries-servedModel
# Subtest: report-run-provenance-carries-servedModel
ok 5 - report-run-provenance-carries-servedModel
# pass 5
# fail 0
exit 0
```

（`.quay/ac1046-evidence/witness-green.txt` 原文；五臂全用字符串 fixture / 直接驱动 writer，每臂断言
`launcherInvocations.value === 0`。）

### AC4 — 三条负控制各打红一次（变异均已 `git checkout --` 复原）

基线（变异前）与复原后各跑一次完整 witness：`witness-green.txt` / `witness-green-after-restore.txt` 均 `# pass 5`、`# fail 0`。

(i) `plugin/scripts/report-model-host.ts:255` 把 `result.modelUsage` 分支改成返回声明的 alias
（`return "v4.1flash";`，即「用 `declaredModel` 顶替读出的 served 值」）：

```
上一轮绿：ok 1 - served-model-is-read-off-the-stream-not-the-declared-alias
本轮 红：not ok 1 - served-model-is-read-off-the-stream-not-the-declared-alias
exit 1（# pass 4 / # fail 1，其余 4 臂仍 ok —— 谓词互不代偿）
```

(ii) `plugin/scripts/task-semantic-manifest.ts:193 writeManifest()` 序列化时剥掉 `servedModel` 键
（即语义 `provenance.servedModel` 键缺席）：

```
上一轮绿：ok 4 - semantic-round-provenance-carries-servedModel
本轮 红：not ok 4 - semantic-round-provenance-carries-servedModel
exit 1（# pass 4 / # fail 1）
```

(iii) `packages/quay/src/core/profile-roles.ts:111 servedModelReading()` 令 `|S|≥2` 只返回首值
（单值、无 `servedModelRule`）：

```
上一轮绿：ok 3 - differing-served-models-are-not-silently-dropped
本轮 红：not ok 3 - differing-served-models-are-not-silently-dropped
exit 1（# pass 2 / # fail 3 —— 4/5 也红：两臂同样先经多值合并）
```

复原：三处 `git checkout --`（`plugin/scripts/report-model-host.ts`、`plugin/scripts/task-semantic-manifest.ts`、
`packages/quay/src/core/profile-roles.ts`）后复跑 AC3 那一跑 ⇒ `# pass 5` / `# fail 0` / `exit 0`（原文
`.quay/ac1046-evidence/witness-green-after-restore.txt`）。三条变异的完整 TAP 分别为
`.quay/ac1046-evidence/mut-{i,ii,iii}.txt`；变异前基线绿为 `witness-green.txt`。

### AC5 — AC-1046 criterion 在落地树 exit 0，两份载体都非空

criterion **现读** goal store（不拷贝正文；93 行），落地树 = 本 worktree 的 workspace：

```
$ node packages/quay/bin/quay.js goal show AC-1046 --json | jq -r .criterion > .quay/ac1046-evidence/criterion.sh
$ AC1046_ROOT="$WS" bash "$WT/.quay/ac1046-evidence/criterion.sh"
{"carriers":["semantic-round=\"v4.1flash\"","report-run rep-20261223T120748Z-8fcd11=\"v4.1flash\""],"nonEmpty":2}
stderr：（空）
exit 0
```

`nonEmpty = 2 ≥ 1`；两平面都不是「全 `null`+reason」（那是 exit 3 的形状）。
⚠️ `quay goal gate AC-1046` 的 `--dry-run` 属于 store 的 **write** 路径，gate 本身没有该旗标；
故按 AC5 括注的第二条形态（`AC1046_ROOT=<落地树> bash <criterion 原文>`）执行。

### AC6 — 未越界

```
$ git diff --name-only develop...HEAD
tasks/gap-goal923-served-model-provenance-enforceable-ac.md
```

只含本任务 `## Touches` 里的任务文件（实现本体是 develop 上的 `192fdc19c`，本分支代码树与之逐字相同）。

未新增 `llm-default` 继承点——同一次实现 diff 里：

```
$ git diff -U0 192fdc19c^ 192fdc19c -- <Touches 源码> | grep -cE '^\+.*llm-default'
0
$ git diff -U0 192fdc19c^ 192fdc19c -- <Touches 源码> | grep -cE '^\+[^+]'   # 不是数空串：同一次 diff 的净新增行
231
```

同一谓词打在**实现前**的同一批文件上命中 **5**（正样本，证明谓词能命中真实行）：

```
$ git grep -Hc 'llm-default' 192fdc19c^ -- <Touches 源码>
192fdc19c^:packages/quay/src/core/profile-roles.ts:2
192fdc19c^:packages/quay/src/report/report-model-call.ts:1
192fdc19c^:plugin/scripts/report-model-host.ts:1
192fdc19c^:plugin/scripts/task-semantic-routine.ts:1
```

三个写入点搜不到「`servedModel` ← `declaredModel`」的赋值（`servedModelOf` / `recordServedModel` /
`reportRunProvenance`）：

```
$ grep -nE "servedModel\s*[:=]\s*[^,;]*(declaredModel|declared)" <五个源码文件>
（无匹配，exit 1）
# 正控制：declaredModel 自身在这些文件里确有出现，谓词不是死串
packages/quay/src/core/profile-roles.ts:12
packages/quay/src/report/report-run-store.ts:12
plugin/scripts/report-model-host.ts:4
```

### DoD

真实落地（实现落地后**真跑**出来的两份载体，⛔ 非 fixture）：语义 round `tsr-1798027605704-8r4p5t`
的 manifest 与 report run `rep-20261223T120748Z-8fcd11` 的 `run.json`，顶层都带 `provenance.servedModel`，
两份都非空、且都经 `servedModelOf()` 这一条判定从 launcher stream 读出（语义/report 共用一份）；
AC-1046 criterion 在落地树 exit 0（`nonEmpty: 2`）；witness 五臂绿，三条负控制各打红一次且复原后再绿。
⛔ 未改 latest 晋升规则；⛔ 未改模型选择（两个 role 仍 `llm-default`）；⛔ 未以 `declaredModel` 代入 served 值。

该轴仍暗,理由:本任务只在既有 provenance 记录上增加一个字段与一层对账，未改变包间依赖边或包结构，本轮未运行 archguard 的 L_D/L_G 读数。
