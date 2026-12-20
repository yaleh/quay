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

- [x] AC1｜Witness 在场且在 AC-1006 判据的同款裸调用下绿：仓库根执行 `node --test --test-reporter=tap plugin/test/report-state-vocabulary.test.mjs` ⇒ exit 0，贴 TAP 末尾 `# pass N` / `# fail 0` 与 exit code（⛔ 不带 `QUAY_TEST_SUITE`、⛔ 只贴 `scripts/test.sh` 的输出）。
- [x] AC2｜四态取值表逐条有臂且每条能取假：(a) 成功 run（deterministic：`usage.unavailable=true`、`modelCalls=0`）⇒ `failure='none'`、`cancellation='none'`、`usage.state='estimate-only'` ∧ `usage.actual===null`（⛔ 不是 0）、`deferred.state='listed'` ∧ `sections.length===maintenance.deferred` 且每项 `taskId`/`slot` 非空；(b) `phase='failed'` 的 run ⇒ `failure='failed'`；(c) `cancelRequestedAt` 非 null ∧ phase 非 cancelled ⇒ `cancellation='requested'`，且 phase='cancelled' ⇒ `'observed'`；(d) `unavailable=false ∧ actual>0 ∧ modelCalls>0` ⇒ `usage.state='actual'` ∧ `usage.actual` 等于该读数；(e) `deferred=0` ⇒ `'none'` ∧ `sections:[]`；(f) 任一条读数缺失（manifest 不可读 / `actual` 为 0 而 `unavailable=false` / 枚举数≠计数）⇒ `'not-evaluated'` ∧ `reason` 非空。逐条贴测试断言与实跑 TAP 行。
- [x] AC3｜实现突变臂（证明 AC2 不是空转）：把 `usage` 派生改成常量 `'actual'`、把 `deferred.sections` 改成按计数生成占位项、把缺读数分支改成回落 `'none'`——每种都让对应臂转红；贴改坏后该臂的 TAP 失败原文与还原后绿的原文（至少 2 种突变，每种一条红）。
- [x] AC4｜三面从同一载体读出逐字相同的四态：同一 fixture workspace 内，CLI（`quay report show --json`，`--root <ws>`）、MCP（`report_show`，经 `StdioClientTransport`，参照 `packages/quay/test/mcp-server.test.mjs:160-166`）、Web（`startServer({port:0})` + `GET /reports/api/show?runId=…`，参照 `plugin/test/quay-report-webui-contract.test.mjs:215-249`）三份 `goalStates` 与载体文件的 `.states` **deepEqual**，三份读数逐字贴。负臂：删掉载体里的 `states` 块后，三面都必须读成 `not-evaluated` + 非空 reason，⛔ 不得读成 `'none'`/空对象（贴三面读数）。
- [x] AC5｜AC-1006 判据原文在**生产形状**的 fixture 上 dry-run 三臂：临时根内 `plugin/` 软链到本仓 `plugin/`，`.quay/report-goal-920.json` 与 `.quay/reports/runs/<runId>/run.json` 用生产 run 的副本重建（载体由新 `buildGoalCarrier` 生成）⇒ 判据（`grep` 自 `goals/AC-1006-*.md` 的 criterion 原文，⛔ 不手抄）exit 0；把 `states.usage.state` 改成 `actual`（`run.usage.unavailable` 仍 true）⇒ exit 1 且 stderr 带 `states.usage` 具名句；删掉 `states` 块 ⇒ exit 1 且 stderr 带 `states block absent`。三臂 exit code + stderr 逐字贴。
- [x] AC6｜判据与写入面无漂移：`git diff develop...HEAD -- goals/` 为空；`grep -rn "writeGoalCarrier" packages/quay/src plugin/scripts --include=*.ts` 的写入调用点仍只有 `report-service.ts` 的 write 相位一处（贴命中行）。

## DoD

- [ ] DoD｜真落地面 = **生产载体自己带上四态块**：`report-refresh` 例程的下一轮到点刷新后，`.quay/report-goal-920.json` 含 `states` 四键，且从仓库根原样执行 `goals/AC-1006-*.md` 的 criterion ⇒ exit 0；同时贴「载体 `runId` / `.quay/routine-last-run.json` 的 `report-refresh` 戳推进 / `.quay/quality-round.jsonl` 里 `report-refresh` Fact」三者指向同一次运行（⛔ 不手跑 `quay report run` 充数）（待外部）。
- [ ] DoD｜Witness 在两条泳道都绿且来自同一 HEAD：`node --test --test-reporter=tap plugin/test/report-state-vocabulary.test.mjs`（裸调用）与 `bash scripts/test.sh` 全量各自 exit 0，并贴 `git rev-parse HEAD` 与 `git diff --stat develop...HEAD`（裸调用泳道已绿：HEAD `df7c12fbd`，`git diff --stat develop...HEAD` = `packages/quay/src/report/report-service.ts +305/−15`、`plugin/test/report-state-vocabulary.test.mjs +402`；全量泳道由 fan-in 机械执行，见 `## Evidence`）（待外部）。
- [x] DoD｜交付面真的读到同一块（不是只改了类型）：AC4 的 CLI/MCP/Web 三份 `goalStates` 与载体 `.states` deepEqual 的读数，加上新测试在 `scripts/test.sh` 的命中行（select 到该文件）都在案。

## Evidence

### AC1｜Witness 裸调用（无 `QUAY_TEST_SUITE`，仓库根 cwd）

```
$ node --test --test-reporter=tap plugin/test/report-state-vocabulary.test.mjs
ok 1 - A a real report run installs a carrier whose FILE carries the four-state block
ok 2 - B a succeeded deterministic run reads none / none / estimate-only / listed
ok 3 - C failure: a failed run reads 'failed', and a failed run's ABSENT carrier reads not-evaluated
ok 4 - D cancellation: none / requested / observed are three readings of the same fact
ok 5 - E usage: 'actual' carries the reading; a fabricated 0 is not a reading
ok 6 - F deferred: none / listed / not-evaluated — a count is not a list
ok 7 - G an unreadable manifest reads all four as not-evaluated, with reasons
ok 8 - H CLI, MCP and the Web UI publish the SAME block as the carrier — and not-evaluated without it
# pass 8
# fail 0
exit code: 0
```

### AC2｜四态取值表逐条有臂（臂 A–G；断言原文 + 实跑 TAP 行）

- (a) 成功 run（deterministic：`usage.unavailable=true`、`modelCalls=0`）⇒ `failure='none'`、`cancellation='none'`、`usage.state='estimate-only'` ∧ `usage.actual===null`、`deferred.state='listed'` ∧ `sections.length===maintenance.deferred` 且每项 `taskId`/`slot` 非空
  - TAP：`ok 1 - A …`、`ok 2 - B …`
  - 断言：`assert.equal(states.failure.state, "none", "a succeeded run did not fail")`；`assert.equal(states.cancellation.state, "none", ...)`；`assert.equal(states.usage.state, "estimate-only", ...)`；`assert.strictEqual(states.usage.actual, null, "estimate-only must carry actual=null — 0 would be a fabricated measurement")`；`assert.equal(states.deferred.sections.length, carrier.maintenance.deferred, ...)`；`assert.deepEqual(states.deferred.sections.map(...), deferredRows, "every entry must be a section row that really exists in the report")`
- (b) `phase='failed'` 的 run ⇒ `failure='failed'` —— 臂 C，TAP `ok 3 - C …`；断言 `assert.equal(states.failure.state, "failed", "run.phase='failed' must read as failed")`
- (c) `cancelRequestedAt` 非 null ∧ phase 非 cancelled ⇒ `'requested'`；phase='cancelled' ⇒ `'observed'`；null ⇒ `'none'` —— 臂 D，TAP `ok 4 - D …`；断言 `assert.equal(requested.cancellation.state, "requested", ...)`、`assert.equal(observed.cancellation.state, "observed", ...)`、`assert.equal(derive(…nocan…).cancellation.state, "none", ...)`
- (d) `unavailable=false ∧ actual>0 ∧ modelCalls>0` ⇒ `usage.state='actual'` ∧ `usage.actual` 等于该读数 —— 臂 E，TAP `ok 5 - E …`；断言 `assert.equal(actual.state, "actual", ...)`、`assert.equal(actual.actual, 4242, ...)`
- (e) `deferred=0` ⇒ `'none'` ∧ `sections:[]` —— 臂 F，TAP `ok 6 - F …`；断言 `assert.equal(none.deferred.state, "none", ...)`、`assert.deepEqual(none.deferred.sections, [], ...)`
- (f) 任一条读数缺失 ⇒ `'not-evaluated'` ∧ `reason` 非空 —— 臂 F/E/G，TAP `ok 6 - F …`、`ok 5 - E …`、`ok 7 - G …`；断言 `assert.equal(zero.state, "not-evaluated", "actual:0 with unavailable:false is not a measurement")`、`assert.equal(mismatch.deferred.state, "not-evaluated", "a count with no matching list is not a reading")`、`assert.match(String(states[key].reason), /unreadable|unparseable/, ...)`

### AC3｜实现突变臂（3 种，各一条红；还原后整文件重跑 8/8）

- 突变 1：`usage` 派生改成常量 `'actual'` ⇒
  `not ok 1 - E usage: 'actual' carries the reading; a fabricated 0 is not a reading`
  `error: actual:0 with unavailable:false is not a measurement` / `expected: 'not-evaluated'` / `actual: 'actual'`
  还原后 `ok 5 - E …`
- 突变 2：`deferred.sections` 改成按计数生成占位项 ⇒
  `not ok 1 - B … error: every entry must be a section row that really exists in the report`
  `not ok 2 - F … error: the list must enumerate every deferred row, occurrence included`
  还原后 `ok 2 - B …`、`ok 6 - F …`
- 突变 3：缺读数分支改成回落 `'none'` ⇒
  `not ok 2 - G … error: states.failure must be not-evaluated when the manifest cannot be read`
  还原后 `ok 7 - G …`
- 还原判据：`git status --short` 只剩 `.quay/report-states-ac/`（未跟踪证据目录），源码文件与提交一致；还原后 AC1 的整文件 8/8 即还原读数。

### AC4｜三面从同一载体读出逐字节相同的四态（deepEqual）+ 负臂

同一 fixture workspace（真实 report run，runId `rep-20261220T000099Z-ac4`），载体 `.states` 与三面 `goalStates`：

```
carrier .states = {"failure":{"state":"none","phase":"succeeded","reason":null},"cancellation":{"state":"none","requestedAt":null,"phase":"succeeded","reason":null},"usage":{"state":"estimate-only","actual":null,"estimated":25406,"modelCalls":0,"reason":"deterministic map/reduce (no model was called); no actual token reading exists"},"deferred":{"state":"listed","count":2,"sections":[{"taskId":"gap-a","slot":"dod","occurrence":0},{"taskId":"gap-b","slot":"dod","occurrence":0}],"reason":null}}
CLI.goalStates = {"failure":{"state":"none",...}}   ← 与上一行逐字节相同
MCP.goalStates = {"failure":{"state":"none",...}}   ← 相同
Web.goalStates = {"failure":{"state":"none",...}}   ← 相同
```

（完整未截断的三行逐字输出在 `.quay/report-states-ac/ac4-readings.txt`；测试断言 `assert.deepEqual(doc.goalStates, carrier.states, ...)` 在臂 H 的 TAP `ok 8 - H …` 中。）

负臂（删掉载体 `states` 块后，三面各得四态 `not-evaluated` + 非空 reason，⛔ 无一处为 `'none'`/空对象）：

```
CLI.goalStates = {"failure":{"state":"not-evaluated","phase":null,"reason":".quay/report-goal-920.json carries no states block — …"},"cancellation":{"state":"not-evaluated",…},"usage":{"state":"not-evaluated",…},"deferred":{"state":"not-evaluated","count":null,"sections":[],"reason":"…"}}
MCP.goalStates = 同上
Web.goalStates = 同上
```

### AC5｜AC-1006 判据原文在生产形状 fixture 上的三臂 dry-run

fixture = 生产载体 + 生产 run manifest（`runId=rep-20261220T000147Z-2e6d1c`、`phase=succeeded`、`cancelRequestedAt=null`、`usage.unavailable=true`、`progress.modelCalls=0`、`maintenance.deferred=15`），`states` 块由新 `buildGoalCarrierStates` 从该 manifest + 报告行重新派生（`failure=none cancellation=none usage=estimate-only(actual=null) deferred=listed(count=15, listed=15)`），临时根内 `plugin/` 软链到本仓 `plugin/`；判据原文从 `goals/AC-1006-*.md` 读出（⛔ 不手抄）。

```
=== ARM 1 pristine ===
exit=0
stdout={"runId":"rep-20261220T000147Z-2e6d1c","states":{"failure":"none","cancellation":"none","usage":"estimate-only","deferred":"listed"}}
stderr=""

=== ARM 2 usage forced to 'actual' ===
exit=1
stderr="UNMET: states.usage.state=actual but run.usage.unavailable=true | states.usage.state=actual but run.progress.modelCalls=0"

=== ARM 3 states block deleted ===
exit=1
stderr="UNMET: states block absent — the carrier cannot express failed/cancelled/not-evaluated usage/deferred dirty sections | states.failure absent | states.cancellation absent | states.usage absent | states.deferred absent"
```

### AC6｜判据与写入面无漂移

```
$ git diff develop...HEAD -- goals/ | wc -l
0
$ grep -rn "writeGoalCarrier" packages/quay/src plugin/scripts --include=*.ts
packages/quay/src/report/report-service.ts:600:      writeGoalCarrier(root, carrier);
packages/quay/src/report/report-service.ts:1129:export function writeGoalCarrier(root: string, carrier: GoalReportCarrier): { path: string; written: boolean } {
```

（写入调用点唯一 = write 相位的 `:600`；`:1129` 是定义本身。）

### 结构轴记录

- 该轴仍暗,理由:L_G 本轮未重测——本改动只在既有 `report-service` 模块内新增一个纯派生函数与三个文档字段，不新增跨目录依赖边；结构门由 suite 的 archguard-runner 承担，本轮未取新读数。

## Touches

- packages/quay/src/report/report-service.ts
- plugin/test/report-state-vocabulary.test.mjs
- plugin/test/goal920-report-carrier.test.mjs
- tasks/gap-report-carrier-four-states-block-and-surface-witness.md



