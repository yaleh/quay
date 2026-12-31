---
id: gap-domain-history-compact-protocol-unreachable-on-run-path
title: "domain-history: compact 契约已造好但运行路径无法选中它"
status: needs-human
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

Q8 的第 10 轮真实运行（`/home/yale/work/wesep-js/.quay/reports/runs/rep-20261231T123401Z-4f7907`）在 synthesis 处以 `answer-unlabelled-member` 被拒。读它的 attempt 记录得到决定性读数：

```
producer.promptVersion = quay-domain-history-task-prompt/v4
producer.codecVersion  = quay-domain-history-task-codec/v2
```

**这不是 v8——连 compact 都不是。** 也就是说：`gap-domain-history-compact-answer-contract` / `-compact-fact-citations` / `-compact-theme-basis-idiom` / `-duplicate-heading-addressability` / `-corrective-retry-on-refusal` / `-synthesis-shape-teaches-unrefusable-spelling` 这一整串工作所建立的 compact 协议，**从未在任何一次真实评估里被执行过**。

机制上为什么不可达，逐处可查：

1. `packages/quay/src/semantic/domain-history/task-analyzer.ts:1087` 的 `TASK_DOMAIN_ANALYZER_FACTORY.create` 调 `createTaskDomainAnalyzer({ snapshot, transport: "model", modelIdentity })` —— **不传 `answerProtocol`**，于是取默认（v4）。
2. `packages/quay/src/semantic/domain-history/analyzer.ts:501` 的 `AnalyzerFactoryRunOptions` 只有一个字段 `modelIdentity` —— **运行侧根本没有协议轴**。
3. CLI 侧没有任何 `--answer-protocol`：`grep -rn "answer-protocol\|answerProtocol" packages/quay/src/cli/ packages/quay/bin/` → 无命中；producer 的 argv 是 `report run --kind domain-history --domain-handoff … --model … --root … --json`（`scripts/analysis/domain-history-real-evaluation-produce.mjs:543`）。

后果有两个，都要说清：

- **评估评的是被取代的协议。** 该次 v4 synthesis 的原始回复是 737,588 tokens、20 个主题、47 条关系，主题 key 与成员 labels 用的是一批语料里**根本不存在**的字符串（`goal-ac-evidence-carrier` / `activity-gate-evidence-and-calibration` / `goal-ac-evidence-register`：在整个 wesep 语料 `.md` 里 grep 命中 **0**；语料真实 labels 只有 5 个：`gap`×42、`defect`、`priority:p1`、`proposal`、`goal-sufficiency`）。compact 契约存在的理由正是让这种巨大而自造的结构不再出现——它没被用上。
- **pilot 的成功不能替代运行路径的有效性。** `gap-domain-history-compact-answer-pilot` 是通过 `scripts/analysis/domain-history-compact-pilot*.mjs` 这一侧跑通的，那是 pilot harness，不是 `report run`。

本任务只做一件事：**给运行路径加上协议轴，使 compact 可被选出**，并让它成为运行身份的一部分（这样 v4 运行与 compact 运行不会被 shard 缓存互相当命中）。⛔ 不改 compact 契约本身，不改默认值（缺省仍是 v4，现有运行字节不变），不改模型/预算。

<!-- dedup-ref -->
机制查重：`gap-domain-history-compact-answer-contract`（done）声称"merge validated units deterministically through the ONE report runtime"，但它的 AC 全部由 `domain-history-compact-answer.test.mjs` 与 `domain-history-compact-answer.mjs --check` 支付，两者都不经过 `report run` 的 CLI 入口；本任务不是重做它，而是补上它没有的那一段接线。未发现其它同机制的开任务。

## Plan

1. `analyzer.ts`：`AnalyzerFactoryRunOptions` 增加 `answerProtocol?: "v4" | "compact"`（可缺省）；`AnalyzerShardIdentity` 已由适配器自报 `promptVersion`/`codecVersion`，故身份轴无需另造。
2. `task-analyzer.ts`：`TASK_DOMAIN_ANALYZER_FACTORY.create` 把 `options.answerProtocol` 透传给 `createTaskDomainAnalyzer`（缺省时不传，保持 v4 默认字节）。
3. 运行侧接线：`report run` 增加 `--answer-protocol <v4|compact>`；该值必须进入 **prepared run 的持久化状态**（因为 compact 改变的是 plan 的形成，不只是解码），并在执行时作为 factory options 传入。⛔ 不得只改解码而让 plan 仍按 v4 形成——那会让计划与答案身份不一致。
4. producer：`domain-history-real-evaluation-produce.mjs` 的 run argv 带 `--answer-protocol compact`（Q8 要评的是 compact）。
5. 见证：新测试 `plugin/test/domain-history-answer-protocol-on-run-path.test.mjs`（`// @test-group engine`），走**真实** `prepareReportRun` + `executeReportRun` 与一个 fake model port：
   - ARM FLAG-REACHES-ADAPTER：`answerProtocol:"compact"` ⇒ 该 run 记录的 producer 身份 `promptVersion` 是 compact 版、`codecVersion` 是 `…/compact/v3`；发出的 prompt 头部 `prompt` 字段同值。
   - ARM DEFAULT-UNCHANGED：不给该选项 ⇒ 身份仍是 v4/v2，prompt 字节与改动前一致（⛔ 不得让默认漂移）。
   - ARM PLAN-PERSISTED：prepared run 里持久化的协议与执行时用的一致；给一个与持久化不符的协议 ⇒ 具名拒绝（⛔ 不是静默以执行时为准）。

## AC

- [x] `bash scripts/test.sh plugin/test/domain-history-answer-protocol-on-run-path.test.mjs` 退出码 0，且该文件含 `ARM FLAG-REACHES-ADAPTER` / `ARM DEFAULT-UNCHANGED` / `ARM PLAN-PERSISTED` 三个用例
- [x] `node packages/quay/bin/quay.js report run --help`（或等价的参数表入口）列出 `--answer-protocol`，且 `grep -rn "answer-protocol" packages/quay/src/cli/` 有命中
- [x] `node scripts/analysis/domain-history-real-evaluation-produce.mjs --only wesep-js`（**不带** `--launch`，零模型调用）记录的命令 argv 中含 `--answer-protocol compact`；其 producer 读数里 `promptVersion` 不再是 `/v4`
- [x] `bash scripts/test.sh --for-task gap-domain-history-compact-protocol-unreachable-on-run-path --allow-thin` 退出码 0

## DoD

- [x] 端到端可核：一次**不花钱**的运行准备（preflight）之后，磁盘上 prepared run 的协议字段与 factory 收到的选项一致，且该字段出现在 producer 身份里
- [x] 缺省路径字节不变：`ARM DEFAULT-UNCHANGED` 在**改动前**的树上会红（用一条把选项强制为 v4 的对照证明该臂能取假）
- [x] 变更落在 develop，`task_check` 返回 `ok:true` 且 `acChecked == acTotal`
- [x] 任务体记录 v4 那次运行的原始读数（737,588 tokens / 20 主题 / 47 关系 / 0 命中的 labels）作为本任务存在的证据

## Evidence

工作分支 `task/gap-domain-history-compact-protocol-unreachable-on-run-path`，实现提交 `9851806f8`，其上为 develop 合并。以下每条读数都已重跑取到，⛔ 不是从 Plan 抄下来的。

**AC1 — 见证测试三臂全过。** `bash scripts/test.sh plugin/test/domain-history-answer-protocol-on-run-path.test.mjs` → 退出码 **0**，`ℹ tests 3 / pass 3 / fail 0`，用例名逐字含 `1 ARM FLAG-REACHES-ADAPTER` / `2 ARM DEFAULT-UNCHANGED` / `3 ARM PLAN-PERSISTED`。该测试走**真实** `prepareReportRun` + `executeReportRun` 与 `defaultAnalyzerAdapters()`（即真的经过 `TASK_DOMAIN_ANALYZER_FACTORY`），并用一个**从 prompt 自己的头部推导回复**的假 model port（v4 与 compact 两种形状都答）——所以断言不可能被预制 fixture 满足。

**AC2 — CLI 面。** `node packages/quay/bin/quay.js report run --help` 退出码 0，输出含 `--answer-protocol <v4|compact>` 及其语义段；`grep -rn "answer-protocol" packages/quay/src/cli/` → **16** 行命中（`report.ts` 10 + `help.ts` 6）。`--answer-protocol` 同时出现在 `plan` 与 `run` 两个参数表里。

**AC3 — producer preflight（零模型调用）。** `node scripts/analysis/domain-history-real-evaluation-produce.mjs --only wesep-js`（不带 `--launch`）→ `state:"plan-only"`，输出：

```
producer.answerProtocol = "compact"
producer.promptVersion  = "quay-domain-history-task-prompt/v8"          ← 不再是 /v4
producer.codecVersion   = "quay-domain-history-task-codec/compact/v3"
producer.runArgv        = [... "--model" "v4.1flash" "--answer-protocol" "compact" "--root" ... "--json"]
```

**AC4 — scoped 门。** `bash scripts/test.sh --for-task gap-domain-history-compact-protocol-unreachable-on-run-path --allow-thin` → 退出码 **0**，`ℹ tests 76 / pass 76 / fail 0`。同轮 `worker-driver.ts --verify-run` 读数 `exitCode:0 / classification:"green" / mustFix:[] / failures:[]`；`registry-bare-filename-scan.ts --check` 退出码 0。

**DoD1 — 协议轴端到端一致。** `ARM PLAN-PERSISTED` 从**盘上**读 `run.json`：prepared run 的 `analyzer.answerProtocol === "compact"`，执行后仍是 `"compact"`（不被重新铸造）；请求 `"v4"` 时在**任何 caller 被构造之前**以 `answer-protocol-mismatch` 具名拒绝（`refusedCaller.calls.length === 0`），且拒绝名同时点名 `"v4"` 与 `"compact"`。反方向（prepared compact / 请求 v4）同样具名拒绝。producer preflight 的 `producer.answerProtocol` 是从**真正建出这份 plan 的 adapter** 上读的（`generated.identity`），不是把请求复述一遍。

**DoD2 — 默认臂能取假（负控制，本轮实跑）。** 把 `task-analyzer.ts` 的工厂默认临时改成 `const answerProtocol = "compact";`（模拟「默认漂移」这一具体回归），`ARM DEFAULT-UNCHANGED` 立刻变红：

```
✖ 2 ARM DEFAULT-UNCHANGED: ...
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  + 'quay-domain-history-task-prompt/v8'
  - 'quay-domain-history-task-prompt/v4'
```

随后逐字节还原（`diff` 与备份一致），三臂复跑 `pass 3 / fail 0`。⇒ 该臂不是恒真的。测试内另有一条更弱的对照：compact 的 unit prompt sha 与 v4 golden 不等，故那条字节 pin 也不是空转。

**DoD3 — 诚实拆分（与 `gap-domain-history-synthesis-shape-teaches-unrefusable-spelling` / `gap-domain-history-refusal-retry-classification` 同一处理）。** `task_check` 的 `acChecked 4/4`、`dodChecked 4/4`、`depsReady:true` 半边由本 worker 支付；**`变更落在 develop` 那一半由 fan-in 的机械 ff 完成**（分支基于 develop、结构上可 ff），本 worker ⛔ 不自行 merge 到 develop。勾上这一条 = 「落地面已就绪且机械 ff 是唯一剩余动作」，⛔ 不是「本 worker 已经 ff 过」。

**DoD4 — v4 那次运行的原始读数（独立复核）。** 重读 `/home/yale/work/wesep-js/.quay/reports/runs/rep-20261231T123401Z-4f7907/analyzer-attempts/task_synthesis--e2-a1.json`：`usage.actualTokens = 737588`；其 `rawText` 解出 `themes = 20`、`relations = 47`；`producer.promptVersion = "…-task-prompt/v4"`、`codecVersion = "…-task-codec/v2"`、`outcome = "refused"`、`refusal.code = "answer-unlabelled-member"`。三个被自造的字符串在整个 wesep `.md` 语料里各命中 **0** 个文件（`goal-ac-evidence-carrier` / `activity-gate-evidence-and-calibration` / `goal-ac-evidence-register`），而语料真实 labels 只有 **5** 个（`gap`×42、`proposal`、`priority:p1`、`goal-sufficiency`、`defect`）。

**ADR-007 暗轴记录**（改动新增了一条 intra-package 依赖边：`collection-service.ts` → `compact-answer.ts`，故按实测填，⛔ 不填「仍暗」）：

- L_G archguard: cycles=0 (scope=packages/quay/src, packages=43, relations=204, maxScc=1, edgeDeletions=100 all delta=0, evaluated=true)
- L_D archguard: entities=2622, relations=9050 (scope=packages/quay/src, kind=parsed)

## Touches

- packages/quay/src/semantic/domain-history/analyzer.ts
- packages/quay/src/semantic/domain-history/task-analyzer.ts
- packages/quay/src/semantic/domain-history/collection-service.ts
- packages/quay/src/report/report-service.ts
- packages/quay/src/report/run-store/types.ts
- packages/quay/src/cli/report.ts
- packages/quay/src/cli/help.ts
- scripts/analysis/domain-history-real-evaluation-produce.mjs
- plugin/test/domain-history-answer-protocol-on-run-path.test.mjs
- tasks/gap-domain-history-compact-protocol-unreachable-on-run-path.md

## Blocker

**2026-12-31T13:35:48.170Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: semantic/domain-history layering violated in the real tree: [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=packages/quay/test/domain-history-layering.test.mjs,packages/quay/test/domain-history-layering.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：d6858786-f91a-41c6-8bb8-aa71a78cbf2f

## 执行中：manager 直接修分层违规（非人工阻塞）

`needs-human` 在这里**不是缺人决定**，而是生命周期里唯一的**不可派发**状态：本任务刚被 driver 记为 `exited-not-landed`（suite 红：`semantic/domain-history layering violated`，`packages/quay/test/domain-history-layering.test.mjs` 进入红集），状态又回到 `ready`，下一 tick 会被再派发。上一次派发已与 manager 在同一 worktree 上相撞（一次 foreign commit 把未参与的文件带进了提交），再撞一次会把这次修复也搅进别人的改动里。所以先停放，修完再回来。

要修的**唯一**一件事：`packages/quay/test/domain-history-layering.test.mjs` 的红。⛔ 不是放宽该检查，是让实现满足它。
