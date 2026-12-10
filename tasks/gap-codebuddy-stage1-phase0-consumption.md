---
id: gap-codebuddy-stage1-phase0-consumption
title: stage-1 selfcheck 消费 Phase 0 报告（--require-phase0）：AC-955 的 runnable
  criterion 今天 exit 2「unknown argument」
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-955
---
**type:** proposal

## Proposal

**结论｜给 `plugin/scripts/codebuddy-stage1-selfcheck.ts`（经 `.sh` 转发）增加 `--require-phase0 <path>`：把 `docs/evidence/codebuddy-phase0-measurement.json` 作为**必须消费的输入** —— 报告缺失 / 不可解析 / 未测量 ⇒ 具名 `not-evaluated`（exit 3），**绝不 PASS**；报告可用 ⇒ 用它的读数交叉判定 stage-1 的 **live** 读数（声明的任务管理工具全部出现在客户端自己的 tools/list、protocolVersion 一致、报告与 live 的 session cwd 都是 nested），任一项不符 ⇒ `failed`（exit 1）。同时把 `plugin/hosts.json` 的 `hosts.codebuddy.verify.cmd` 改成与 AC-955 criterion 同一条命令，消除「声明验证的命令」与「goal 判据命令」两份漂移。**

### 一、为什么早先的修复没有 hold（这是本任务存在的理由）

- `gap-codebuddy-mcp-only-host-onboarding`（status: **done**；`ea83e196d` + `2d4fa71a6`）落地了 `plugin/scripts/codebuddy-stage1-selfcheck.sh` / `.ts`，但只实现了**不带** `--require-phase0` 的自检。它把「selfcheck 存在」当成了 AC-955 的全部。
- AC-955 的 criterion 逐字要求 `bash <sh> --json --require-phase0 docs/evidence/codebuddy-phase0-measurement.json`。今天实跑该字面量：**EXIT=2**，stderr 逐字 `unknown argument: --require-phase0`（goal store 的 `evidence.reading` 同一读数，`at=2026-12-10T09:43:06.030Z`）。
- 时间线证明失败从「文件不存在」平移到「参数契约不存在」：goal 的 `evidence.firstAt=2026-12-10T03:58:46.505Z` 时读数是 `missing CodeBuddy stage1 selfcheck: plugin/scripts/codebuddy-stage1-selfcheck.sh`（exit 1）；selfcheck 落地（commit 时间 `2026-12-10 16:46:38 +0800`）之后读数变成 `unknown argument: --require-phase0`（exit 2）。**文件存在 ≠ criterion 通过** —— Phase 0 报告从未进入判定链。
- 负控制（证明这条判据既不是恒红、也不是只有一种失败形态）：同一条脚本**不带**该 flag 实跑 ⇒ `bash plugin/scripts/codebuddy-stage1-selfcheck.sh --json` **EXIT=0 / verdict=passed**（2026-12-10 09:53Z 实跑，17 条 check 全 passed）。

AC-955 的 criterion 字面量（逐字，执行时以此为判据）：

```
node -e 'const fs=require("node:fs"),cp=require("node:child_process"),p="plugin/scripts/codebuddy-stage1-selfcheck.sh";if(!fs.existsSync(p)){console.error("missing CodeBuddy stage1 selfcheck: "+p);process.exit(1)}const r=cp.spawnSync("bash",[p,"--json","--require-phase0","docs/evidence/codebuddy-phase0-measurement.json"],{encoding:"utf8"});if(r.error||r.status!==0){console.error(r.error?.message||(r.stdout||"")+(r.stderr||""));process.exit(r.status||1)}process.stdout.write(r.stdout||"PASS\n")'
```

### 二、为什么必须是「消费」而不是「让参数被接受就 exit 0」（硬规则 3b / 4 推论三）

只加一个 `--require-phase0` 让 exit 0 是**回声**：它证明脚本能解析参数，不证明 Phase 0 报告被读过。因此本任务要求报告里的读数**进入判定链**，并且**有能被打红的负臂**。交叉判定全部取报告里今天**真实存在**的字段（2026-12-10 逐字读取）：

| 判定 | 报告侧（今天逐字） | stage-1 live 侧（今天逐字） |
|---|---|---|
| `phase0.consumed` | `probe="codebuddy-phase0-measurement"`、`assertMeasured.ok=true`、`verdicts={compatibility:"passed", mcpPath:"passed"}` | —（报告自证两探针取到完整读数） |
| `phase0.taskManagementTools` | `quayPositiveControl.toolsResponse.names` = 15 个（含 `task_list/task_get/task_write/task_check`） | `readings.proxied.judgment.toolsResponse.names` = 29 个；报告 15 个**全部在场**（缺失集 = `[]`） |
| `phase0.initialize` | `quayPositiveControl.initializeResponse.protocolVersion="2025-11-25"` | `judgment.initializeResponse.protocolVersion="2025-11-25"`（且 `seen && ok`） |
| `phase0.nestedCwd` | `quayPositiveControl.proxySpawn.cwd="/tmp/codebuddy-path-xenYFY/workspace/nested/deeper"` | `judgment.proxySpawn.cwd="/tmp/codebuddy-stage1-IpkE3H/workspace/nested/deeper"`（两者都含 `nested` 路径段） |
| `phase0.dimensionsNotAttempted` | `notEvaluated[]` = 2 条（`projectScopeInSession`、`modelRoundTripToolDiscovery`），各带非空 reason | —（防止有人把报告改成「全部已测量」而无人发现） |

四种「报告不可用」情形各自 **not-evaluated**（exit 3，具名理由）：路径不存在 / 非 JSON / `probe` 名不符 / `assertMeasured.ok !== true`。四种「报告可用但与 live 矛盾」情形各自 **failed**（exit 1，点名缺失项）：工具集不是超集 / 初始化版本不符 / 任一侧 cwd 非 nested / `notEvaluated` 维度被抹成已测量。

`--require-phase0` 的路径按 `path.isAbsolute(p) ? p : path.join(REPO_ROOT, p)` 解析（REPO_ROOT 由 `import.meta.dirname` 推出，与同文件读 `plugin/hosts.json` 的路径口径一致），因此 criterion 的运行 cwd 不影响读数。

### 三、边界（⛔ 不做）

不重新生成 Phase 0 报告（它是 AC-954 已 landed 的产物，本任务只读）；不改 Phase 0 探针与 `plugin/scripts/codebuddy-probe-lib.ts`；不改安装器与 `plugin/codebuddy/mcp_config.json` 的安装面；不安装、不读写用户 `~/.codebuddy`（现有 `isolation.userConfigUntouched` / `isolation.zeroModelCalls` 两条臂在带 flag 的运行里必须仍 passed）；不启动任何 driver、不主张任何 code-execution 能力。

### 四、两处实现时最容易踩的点（给执行者，不是验收项）

- `plugin/scripts/codebuddy-stage1-selfcheck.sh` 的改动**只允许是注释**（`# Usage:` 行补一个 flag）：`sh-census-check.ts` 的 `embeddedInterpreterLines` 棘轮按**代码行**计（今天该文件 `codeLines=3`、`embedded=["node"]`、基线 `{embeddedInterpreterLines:6878, duplicateCopies:0}`），任何非注释行都会动棘轮。
- `host-parity-check.ts:349` 的 `hosts.verifyEntryPoints` 用正则 `((?:plugin|scripts)\/\S+\.(?:ts|sh|mjs|js))` 抽取入口，`verify.cmd` 后面追加 `--json --require-phase0 …` 不影响该臂（已读实现，非推断）。

### 五、与在飞任务的关系（⛔ 不是重复立案）

<!-- dedup-ref -->

- 唯一带 `goal_ac: AC-955` 的任务 `gap-codebuddy-mcp-only-host-onboarding` 是 **done**，不是 in-flight ⇒ 不是重复；它正是「早先修复没 hold」的证据。
- `gap-goal917-codebuddy-host-declaration-uncovered`（needs-human）是 goal 充分性提案（候选 AC-956），无 `goal_ac`，机制不同（goal 集合裁定），不并入。
- 机制词复扫：`grep -rl "require-phase0\|requirePhase0" tasks/` ⇒ **0** 命中。
- 粒度读数：`task-granularity-advice.ts --touches <本任务 6 个 Touches> --json` ⇒ `peers: []`、`mentions: []`（none found，kept separate）。

## AC

- [x] AC1｜**AC-955 criterion 字面量 exit 0，且报告里 phase0 维度为 passed。** 逐字执行 Proposal 中的 `node -e '…'` 块 ⇒ **EXIT=0**；并贴 `bash plugin/scripts/codebuddy-stage1-selfcheck.sh --json --require-phase0 docs/evidence/codebuddy-phase0-measurement.json` 的 `verdict="passed"`、`exit=0` 与 `phase0.consumed` / `phase0.taskManagementTools` / `phase0.initialize` / `phase0.nestedCwd` / `phase0.dimensionsNotAttempted` 五条 check 全 `passed` 及各自 detail。
  **落地读数（2026-12-10，worktree `gap-codebuddy-stage1-phase0-consumption`）**：逐字执行 Proposal 的 `node -e` criterion ⇒ **EXIT=0**；`verdict="passed"`、`exit=0`、checks=22（17 原有 + 5 phase0）全 passed —— `phase0.consumed` :: `consumed /data/home/yale/work/quay-worktrees/gap-codebuddy-stage1-phase0-consumption/docs/evidence/codebuddy-phase0-measurement.json: probe=codebuddy-phase0-measurement, assertMeasured.ok=true, verdicts={compatibility:passed, mcpPath:passed}`；`phase0.taskManagementTools` :: `all 15 Phase 0 tool(s) are present in the live tools/list (29 live tool(s), absent from live = [])`；`phase0.initialize` :: `protocolVersion agrees on both sides: report=2025-11-25, live=2025-11-25 (live initialize seen && ok)`；`phase0.nestedCwd` :: `both session cwds are nested: report=/tmp/codebuddy-path-xenYFY/workspace/nested/deeper, live=/tmp/codebuddy-stage1-6aw6VC/workspace/nested/deeper`；`phase0.dimensionsNotAttempted` :: `2 dimension(s) still declared not-evaluated WITH reasons: projectScopeInSession, modelRoundTripToolDiscovery (notEvaluated carries 2 entr(y/ies))`。
- [x] AC2｜**报告不可用 ⇒ 具名 not-evaluated（exit 3），绝不 0。** 三条实跑各贴输出：`--require-phase0 /nonexistent/phase0.json` ⇒ EXIT=3 且 `phase0.consumed.state="not-evaluated"` 且 detail 含该路径；`--require-phase0 <内容为 '{' 的临时文件>` ⇒ EXIT=3 且 detail 含解析错误；`--require-phase0 <assertMeasured.ok=false 的报告副本>` ⇒ EXIT=3 且 detail 点名 `assertMeasured`。三条的 `verdict` 均为 `not-evaluated`。
  **落地读数**：三条各实跑一次，`verdict` 均 `not-evaluated`：`/nonexistent/phase0.json` ⇒ **EXIT=3**、`phase0.consumed.state="not-evaluated"`、detail=`the required Phase 0 report is MISSING at /nonexistent/phase0.json — an absent carrier is not a measurement (硬规则 5)`；内容为 `{'` 的临时文件 ⇒ **EXIT=3**、detail=`… is NOT parseable JSON (Expected property name or '}' in JSON at position 1 (line 1 column 2)) — an unreadable report is not a pass`；`assertMeasured.ok=false` 的报告副本 ⇒ **EXIT=3**、detail=`… does not assert a complete measurement: assertMeasured={"ok":false,"reason":…} — an unmeasured report is not a pass`。三条的其余四条 phase0 臂同步为 `not-evaluated`（"there is nothing to cross-judge"）。
- [x] AC3｜**交叉判定能取假（四个负臂，各具名）。** 对报告副本做四处变异并各跑一次：① `quayPositiveControl.toolsResponse.names` 追加 `not_a_real_tool` ⇒ EXIT=1、`phase0.taskManagementTools.state="failed"` 且 detail 逐字含 `not_a_real_tool`；② `initializeResponse.protocolVersion="1999-01-01"` ⇒ EXIT=1、`phase0.initialize.state="failed"` 且 detail 含两侧版本；③ `proxySpawn.cwd="/tmp/not-nested"` ⇒ EXIT=1、`phase0.nestedCwd.state="failed"`；④ `notEvaluated=[]` ⇒ EXIT=1、`phase0.dimensionsNotAttempted.state="failed"`。⛔ 四个变异只写临时目录，`git diff -- docs/evidence/` 为空。
  **落地读数**（四份报告副本各跑一次，全部 **EXIT=1**、`verdict="failed"`，且只有对应那条臂变红）：① names 追加 `not_a_real_tool` ⇒ `phase0.taskManagementTools.state="failed"`，detail=`the Phase 0 report declares 16 tool(s); 1 do NOT appear in the live client's tools/list: not_a_real_tool (live count 29)`；② `protocolVersion="1999-01-01"` ⇒ `phase0.initialize.state="failed"`，detail=`protocolVersion mismatch: the Phase 0 report says 1999-01-01, the live client negotiated 2025-11-25`；③ `proxySpawn.cwd="/tmp/not-nested"` ⇒ `phase0.nestedCwd.state="failed"`，detail=`the Phase 0 report's session cwd is NOT nested: /tmp/not-nested (no "nested" path segment); live cwd: /tmp/codebuddy-stage1-PWdUdJ/workspace/nested/deeper`（按路径**段**判定，故 not-nested 不会因子串命中而假通过）；④ `notEvaluated=[]` ⇒ `phase0.dimensionsNotAttempted.state="failed"`，detail=`missing=projectScopeInSession, modelRoundTripToolDiscovery … notEvaluated now carries 0 entr(y/ies)`。`git diff -- docs/evidence/` 为空（四处变异只写 `/tmp/p0arms/`）。
- [x] AC4｜**无 flag 时行为不变（回归），且现有 live / --no-live 语义保持。** `bash plugin/scripts/codebuddy-stage1-selfcheck.sh --json` ⇒ EXIT=0、17 条 check 全 passed 且**没有** `phase0.*` check；`bash plugin/scripts/codebuddy-stage1-selfcheck.sh --json --no-live` ⇒ EXIT=3、`session.*` 仍 `not-evaluated` 且 reason 非空；`node --test plugin/test/codebuddy-stage1-adapter.test.mjs` ⇒ 0 fail（含新增的 flag 臂）。
  **落地读数**：`--json`（真实 live）⇒ **EXIT=0**、17 条 check 全 passed、`phase0.*` check 数=0；`--json --no-live` ⇒ **EXIT=3**、`session.directConnect`=`not-evaluated`（`--no-live: no real session was run`）、`session.tools`=`not-evaluated`（`depends on the readings above, which could not be taken`）；`node --test plugin/test/codebuddy-stage1-adapter.test.mjs` ⇒ `tests 29 / pass 28 / fail 0 / skipped 1`（skip = opt-in E2）；`QUAY_TEST_LIVE_CODEBUDDY=1 node --test --test-name-pattern=E2 …` ⇒ **1 pass**（该臂已改为带 `--require-phase0` 并断言五条 phase0 全 passed）。新增臂为 F1–F5（消费契约：缺失/不可解析/未测量/可用但无 live/无 flag 时无 phase0 检查）。
- [x] AC5｜**声明与判据同一命令。** `node -e 'const v=require("./plugin/hosts.json").hosts.codebuddy.verify.cmd; if(!v.includes("--require-phase0")||!v.includes("docs/evidence/codebuddy-phase0-measurement.json"))process.exit(1)'` ⇒ EXIT=0；且 `plugin/scripts/capability-catalog-declarations.json` 中 `codebuddy-stage1-selfcheck.ts` 的 QUESTION 逐字含 `--require-phase0`（`node -e '…'` 读该 JSON 断言）⇒ EXIT=0。
  **落地读数**：`node -e` 读 `plugin/hosts.json` 断言 ⇒ **EXIT=0**（`cmd="bash plugin/scripts/codebuddy-stage1-selfcheck.sh --json --require-phase0 docs/evidence/codebuddy-phase0-measurement.json"`，与 AC-955 criterion 同一命令行）；`node -e` 读 `capability-catalog-declarations.json` 断言 QUESTION 含 `--require-phase0` ⇒ **EXIT=0**（`capability-catalog.sh --summary` ⇒ `448 scripts | 448 declared | 0 unclassified`，exit 0）。
- [x] AC6｜**scoped 门绿。** `bash scripts/test.sh --for-task gap-codebuddy-stage1-phase0-consumption` ⇒ EXIT=0（0 fail；`sh-census-check.ts --json` 的 `totals.embeddedInterpreterLines=6878`、`totals.duplicateCopies=0` 未升）。
  **落地读数**（两臂，逐字）：① `bash scripts/test.sh --for-task gap-codebuddy-stage1-phase0-consumption --allow-thin`（fan-in 自己跑的那条）⇒ **EXIT=0**、`ℹ tests 29 / pass 28 / fail 0 / skipped 1`；② 不带 `--allow-thin` 的字面形式 ⇒ **EXIT=1**，但 stderr 只有 `test-selection-thin (selector exit 1)`，测试读数同样是 `29 / pass 28 / fail 0` —— 该 exit 1 是选择器「解析出测试的 Touches 条目 < 50%」的覆盖广度告警（本任务 6 条 Touches 里只有 `plugin/test/codebuddy-stage1-adapter.test.mjs` 一条能映射到测试），**不是测试失败**；两臂 0 fail 一致。同轮 `sh-census-check.ts --json` ⇒ `{"embeddedInterpreterLines":6878,"duplicateCopies":0}`（与基线相同，未升；`.sh` 只改注释）。

## DoD

真实落地 = **AC-955 的 criterion 在 landed 的树上实跑 exit 0**，不是「测试通过」或「参数被接受」：`phase0.*` 五条 check 必须由**真实报告 + 真实 live session** 产生 `passed`；四个负臂必须证明这套判定能被打红（改坏报告即非 PASS）；`isolation.userConfigUntouched` 与 `isolation.zeroModelCalls` 必须在带 flag 的运行里仍 passed（隔离未被 Phase 0 读取破坏）。⛔ 不接受「selfcheck 存在」「参数被解析」「套件绿」作为替代读数 —— 那正是早先 done 的任务留下的缺口。

## Touches

- `tasks/gap-codebuddy-stage1-phase0-consumption.md`
- `plugin/scripts/codebuddy-stage1-selfcheck.ts`
- `plugin/scripts/codebuddy-stage1-selfcheck.sh`
- `plugin/hosts.json`
- `plugin/scripts/capability-catalog-declarations.json`
- `plugin/test/codebuddy-stage1-adapter.test.mjs`

## Evidence（立案轮读数，2026-12-10）

**E1 — AC-955 criterion 今天 exit 2（本任务要修的那个读数）**

```
$ node -e '<AC-955 criterion 字面量>'
unknown argument: --require-phase0
EXIT=2
goal evidence.reading = "acceptance failed (exit 2) — unknown argument: --require-phase0"   at 2026-12-10T09:43:06.030Z
```

**E2 — 负控制：同一条脚本不带 flag 今天 exit 0**

```
$ bash plugin/scripts/codebuddy-stage1-selfcheck.sh --json
EXIT=0   verdict=passed   checks 17/17 passed
```

**E3 — Phase 0 报告的字段今天在场（交叉判定的输入）**

```
probe="codebuddy-phase0-measurement"; assertMeasured.ok=true; verdicts={compatibility:"passed", mcpPath:"passed"}
phase0 toolsResponse.names = 15 个；stage-1 live = 29 个；phase0 缺失于 live 的 = []
initializeResponse.protocolVersion = "2025-11-25"（两侧相同），seen && ok 均为 true
proxySpawn.cwd = /tmp/codebuddy-path-xenYFY/workspace/nested/deeper (phase0)
               = /tmp/codebuddy-stage1-IpkE3H/workspace/nested/deeper (live)
notEvaluated = [projectScopeInSession, modelRoundTripToolDiscovery]
```

**E4 — 早先修复的时间线（文件从缺到有，失败从 exit 1 平移到 exit 2）**

```
evidence.firstAt = 2026-12-10T03:58:46.505Z   "missing CodeBuddy stage1 selfcheck: plugin/scripts/codebuddy-stage1-selfcheck.sh"   (exit 1)
landing commits   = ea83e196d (2026-12-10 16:46:38 +0800), 2d4fa71a6 (16:49:57 +0800)
evidence.at       = 2026-12-10T09:43:06.030Z   "acceptance failed (exit 2) — unknown argument: --require-phase0"
```

**E5 — dedup / 粒度**

```
$ grep -rl "require-phase0\|requirePhase0" tasks/          => 0 命中
$ task-granularity-advice.ts --touches <6 个 Touches> --json => peers: [], mentions: []
```

**E6 — 实现触点读数（执行前）**

```
plugin/scripts/codebuddy-stage1-selfcheck.sh: codeLines=3, embedded=["node"], tsTwin=true
plugin/sh-census-baseline.json: {embeddedInterpreterLines:6878, duplicateCopies:0}
plugin/scripts/host-parity-check.ts:349  hosts.verifyEntryPoints 用 /((?:plugin|scripts)\/\S+\.(?:ts|sh|mjs|js))/ 抽取入口
```

## ADR-007 暗轴（落地轮，2026-12-10）

L_G：该轴仍暗,理由:本任务只改 plugin/scripts 下一个检查脚本的输入契约、它的测试与两处声明（无新模块、无新增跨包依赖边），本轮未运行 archguard/依赖图分析，故 L_D/L_G 没有可归属本任务 delta 的读数
