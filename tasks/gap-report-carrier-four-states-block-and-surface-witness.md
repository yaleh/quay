---
id: gap-report-carrier-four-states-block-and-surface-witness
title: GOAL-920 退出条件③后半句无载体读数：`.quay/report-goal-920.json` 缺 `states` 块 ⇒
  失败/取消/未评估 usage/deferred 四态被空值伪装成功（AC-1006 判据在生产载体上必 exit 1）
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1006
---
## Proposal

**去重与粒度（先做，不留悬案）**

- 机制词去重：`grep -rl 'AC-1006' tasks/` → **0**；`grep -rl 'report-state-vocabulary' tasks/` → 1，唯一命中是 `tasks/gap-goal920-exit-condition3-four-states-have-no-goal-level-reading.md`（status: superseded）——那是 AC-1006 的 adopted origin（提案任务），无 in-flight 任务声明同一 `goal_ac`。⇒ 本任务是该 AC 的执行面，不重复立案。
- 粒度：`node --experimental-strip-types plugin/scripts/task-granularity-advice.ts --touches packages/quay/src/report/report-service.ts --touches plugin/test/report-state-vocabulary.test.mjs --touches plugin/test/goal920-report-carrier.test.mjs --json` ⇒ `peers: []`、`mentions: []`。单一机制（载体增四态块 + 三面读同一块），不拆。

**缺口｜AC-1006 要读的四态在生产载体上不存在（本轮逐字读数）**

```
$ node -e "const d=require('./.quay/report-goal-920.json');console.log(Object.keys(d).join(','))"
schema,goal,generatedAt,runId,reportId,evaluated,reason,refreshIntervalMinutes,maintenance,report,delivery
$ node -e "const d=require('./.quay/report-goal-920.json');console.log('states=',JSON.stringify(d.states),'deferred=',d.maintenance.deferred)"
states= undefined deferred= 15
$ node -e "const r=require('./.quay/reports/runs/rep-20261220T000147Z-2e6d1c/run.json');console.log(JSON.stringify({phase:r.phase,cancelRequestedAt:r.cancelRequestedAt,usage:r.usage,modelCalls:r.progress.modelCalls}))"
{"phase":"succeeded","cancelRequestedAt":null,"usage":{"actual":null,"estimated":6172534,"unavailable":true,"source":"estimate"},"modelCalls":0}
$ ls plugin/test/report-state-vocabulary.test.mjs
No such file
```

三件原料都已经在盘上，缺的只是**把读数写进载体**：run manifest 已带 `phase` / `cancelRequestedAt` / `usage.unavailable` / `usage.actual` / `progress.modelCalls`（正是 AC-1006 的交叉读对象）；报告的 `tasks[].sections[]` 已逐条带 `state==='deferred'` 与 `slot`（本载体 15 条，与 `maintenance.deferred` 等长）；而载体只写了 `deferred` 一个**计数**——清单、失败态、取消态、usage 形态全都不在。AC-1006 判据首句即命中 `bad.push('states block absent …')`，每轮 exit 1。

**实现点**（唯一构造点 = `buildGoalCarrier`，唯一写入点 = `writeGoalCarrier`；不新增产出者）

1. `packages/quay/src/report/report-service.ts`
   - `GoalReportCarrier` 增 `states`，由 `buildGoalCarrier` 从**已落盘的 run manifest**（`readRun(root, report.runId)`，本文件 `:304` 已在用）与报告自身的 `tasks[].sections[]` 派生。判据读的字段名固定为 `states.failure.state` / `states.cancellation.state` / `states.usage.state|actual` / `states.deferred.state|sections[]`。

   | 键 | 取值域 | 派生（⛔ 缺读数不得回落成合格值） |
   |---|---|---|
   | `failure` | `none` / `failed` / `not-evaluated` | `run.phase==='failed'` ⇒ `failed`；`'succeeded'`/`'cancelled'` ⇒ `none`；manifest 不可读/缺席，或 phase 为 `queued`/`running` ⇒ `not-evaluated` + 非空 `reason` |
   | `cancellation` | `none` / `requested` / `observed` / `not-evaluated` | `cancelRequestedAt==null` ⇔ `none`；非 null ∧ `phase==='cancelled'` ⇒ `observed`；非 null ∧ phase 其它 ⇒ `requested`；manifest 不可读 ⇒ `not-evaluated` + `reason` |
   | `usage` | `actual` / `estimate-only` / `not-evaluated` | `usage.unavailable===false ∧ Number.isFinite(actual) ∧ actual>0 ∧ progress.modelCalls>0` ⇒ `actual`（携带原 `actual`）；`unavailable===true` ⇒ `estimate-only` 且 **`actual:null`（不是 0）**；其余（含 `actual` 缺失/为 0 而 `unavailable=false`）⇒ `not-evaluated` + `reason` |
   | `deferred` | `none` / `listed` / `not-evaluated` | `maintenance.deferred===0` ⇒ `none` 且 `sections: []`；`>0` ⇒ `listed` 且 `sections` 从 `report.tasks[].sections` 的 `state==='deferred'` 逐条枚举 `{taskId, slot}`（同 `taskId`+`slot` 而 `occurrence` 不同视为不同项）；枚举条数 ≠ `maintenance.deferred` ⇒ `not-evaluated` + `reason`（⛔ 不把计数当清单） |

   - `evaluated` 把任一 `not-evaluated` 视为失败读数（进现有 `failures[]`/`reason`）：⛔ 不让「四态缺席」与「四态合格」同形（硬规则 3b）。
   - `readGoalCarrier` 增 `states` 读出：**缺该块的旧载体必须读成 `not-evaluated` + reason，⛔ 不得读成「四态皆 none」**。⛔ 不要把 `states` 加进 `isGoalCarrierDocument` 的必需键——否则升级窗口内旧载体整体变 `unreadable`，会连带把 AC-989 判红；缺块的事实由 states 读出表达，不靠把文档判死。
   - `ShowDocument` / `LatestDocument` / `ValidateDocument` 各增 `goalStates`：来源是载体 `states`；`carrier.runId !== doc.runId`、载体 absent/unreadable、或缺块时给 `not-evaluated` + reason。三个交付面今天都把共享 reader 的 document **原样序列化**（`packages/quay/src/cli/report.ts:547-553`、`packages/quay/src/mcp-handlers.ts:1531-1536`、`packages/quay/src/serve/report-routes.ts:535-538`），故无需改那三个模块；若实现时发现某面是白名单序列化，同一提交内改它并补进 Touches。

2. 新测试 `plugin/test/report-state-vocabulary.test.mjs`。⚠️ AC-1006 的判据以**裸** `node --test --test-reporter=tap <file>` 直接 spawn 它，因此它必须能在**没有 `QUAY_TEST_SUITE`** 的普通 `node` 下跑通；⛔ 测试内部不得反过来执行 AC-1006 的判据（判据会 spawn 本测试 ⇒ 无限递归）。

**不做什么**（避免把缺口搬成第二个缺陷）

- ⛔ 不改 `goals/AC-1006-*.md` 的 criterion/expect，不改 `goals/AC-989-*.md`，不退休 AC-989。
- ⛔ 不新增载体、不新增第二个产出者/探针/例程：`.quay/report-goal-920.json` 的写入点仍只有 `writeGoalCarrier`。
- ⛔ 不为「让载体带 states」手跑 `quay report run` 或 `--no-model-synthesis` 充数；生产载体由 `report-refresh` 例程下一轮到点刷新自然写出。
- ⛔ 不用计数或占位项给 `states.deferred.sections` 凑长度（每项必须是报告行里真实存在的 `taskId`+`slot`）。

## AC

- [ ] AC1｜Witness 在场且在 AC-1006 判据的同款裸调用下绿：仓库根执行 `node --test --test-reporter=tap plugin/test/report-state-vocabulary.test.mjs` ⇒ exit 0，贴 TAP 末尾 `# pass N` / `# fail 0` 与 exit code（⛔ 不带 `QUAY_TEST_SUITE`、⛔ 只贴 `scripts/test.sh` 的输出）。
- [ ] AC2｜四态取值表逐条有臂且每条能取假：(a) 成功 run（deterministic：`usage.unavailable=true`、`modelCalls=0`）⇒ `failure='none'`、`cancellation='none'`、`usage.state='estimate-only'` ∧ `usage.actual===null`（⛔ 不是 0）、`deferred.state='listed'` ∧ `sections.length===maintenance.deferred` 且每项 `taskId`/`slot` 非空；(b) `phase='failed'` 的 run ⇒ `failure='failed'`；(c) `cancelRequestedAt` 非 null ∧ phase 非 cancelled ⇒ `cancellation='requested'`，且 phase='cancelled' ⇒ `'observed'`；(d) `unavailable=false ∧ actual>0 ∧ modelCalls>0` ⇒ `usage.state='actual'` ∧ `usage.actual` 等于该读数；(e) `deferred=0` ⇒ `'none'` ∧ `sections:[]`；(f) 任一条读数缺失（manifest 不可读 / `actual` 为 0 而 `unavailable=false` / 枚举数≠计数）⇒ `'not-evaluated'` ∧ `reason` 非空。逐条贴测试断言与实跑 TAP 行。
- [ ] AC3｜实现突变臂（证明 AC2 不是空转）：把 `usage` 派生改成常量 `'actual'`、把 `deferred.sections` 改成按计数生成占位项、把缺读数分支改成回落 `'none'`——每种都让对应臂转红；贴改坏后该臂的 TAP 失败原文与还原后绿的原文（至少 2 种突变，每种一条红）。
- [ ] AC4｜三面从同一载体读出逐字相同的四态：同一 fixture workspace 内，CLI（`quay report show --json`，`--root <ws>`）、MCP（`report_show`，经 `StdioClientTransport`，参照 `packages/quay/test/mcp-server.test.mjs:160-166`）、Web（`startServer({port:0})` + `GET /reports/api/show?runId=…`，参照 `plugin/test/quay-report-webui-contract.test.mjs:215-249`）三份 `goalStates` 与载体文件的 `.states` **deepEqual**，三份读数逐字贴。负臂：删掉载体里的 `states` 块后，三面都必须读成 `not-evaluated` + 非空 reason，⛔ 不得读成 `'none'`/空对象（贴三面读数）。
- [ ] AC5｜AC-1006 判据原文在**生产形状**的 fixture 上 dry-run 三臂：临时根内 `plugin/` 软链到本仓 `plugin/`，`.quay/report-goal-920.json` 与 `.quay/reports/runs/<runId>/run.json` 用生产 run 的副本重建（载体由新 `buildGoalCarrier` 生成）⇒ 判据（`grep` 自 `goals/AC-1006-*.md` 的 criterion 原文，⛔ 不手抄）exit 0；把 `states.usage.state` 改成 `actual`（`run.usage.unavailable` 仍 true）⇒ exit 1 且 stderr 带 `states.usage` 具名句；删掉 `states` 块 ⇒ exit 1 且 stderr 带 `states block absent`。三臂 exit code + stderr 逐字贴。
- [ ] AC6｜判据与写入面无漂移：`git diff develop...HEAD -- goals/` 为空；`grep -rn "writeGoalCarrier" packages/quay/src plugin/scripts --include=*.ts` 的写入调用点仍只有 `report-service.ts` 的 write 相位一处（贴命中行）。

## DoD

- [ ] DoD｜真落地面 = **生产载体自己带上四态块**：`report-refresh` 例程的下一轮到点刷新后，`.quay/report-goal-920.json` 含 `states` 四键，且从仓库根原样执行 `goals/AC-1006-*.md` 的 criterion ⇒ exit 0；同时贴「载体 `runId` / `.quay/routine-last-run.json` 的 `report-refresh` 戳推进 / `.quay/quality-round.jsonl` 里 `report-refresh` Fact」三者指向同一次运行（⛔ 不手跑 `quay report run` 充数）（待外部）。
- [ ] DoD｜Witness 在两条泳道都绿且来自同一 HEAD：`node --test --test-reporter=tap plugin/test/report-state-vocabulary.test.mjs`（裸调用）与 `bash scripts/test.sh` 全量各自 exit 0，并贴 `git rev-parse HEAD` 与 `git diff --stat develop...HEAD`。
- [ ] DoD｜交付面真的读到同一块（不是只改了类型）：AC4 的 CLI/MCP/Web 三份 `goalStates` 与载体 `.states` deepEqual 的读数，加上新测试在 `scripts/test.sh` 的命中行（select 到该文件）都在案。

## Touches

- packages/quay/src/report/report-service.ts
- plugin/test/report-state-vocabulary.test.mjs
- plugin/test/goal920-report-carrier.test.mjs
- tasks/gap-report-carrier-four-states-block-and-surface-witness.md
