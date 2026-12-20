---
id: gap-ac1012-report-carrier-producer-binding
title: GOAL-920 的报告载体须绑定生产者源码身份（producerBinding.producerSha = git hash-object
  packages/quay/src/report/report-service.ts），且旧版生产者写出的载体不得被判成 current（AC-1012）
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-920
goal_ac: AC-1012
---
## Proposal

**缺口读数（2026-12-20 本轮实测，逐字）**

```
$ cd /data/home/yale/work/quay && git hash-object packages/quay/src/report/report-service.ts
7adf36d4ca953da3d89e8b836dd41514cf77ba2b
$ node -e "console.log(Object.keys(JSON.parse(require('fs').readFileSync('.quay/report-goal-920.json','utf8'))).join(','))"
schema,goal,generatedAt,runId,reportId,evaluated,reason,refreshIntervalMinutes,maintenance,report,delivery
$ node -e '<goals/AC-1012-*.md 的 criterion 原文>'
UNMET: report carrier declares no producerBinding — a carrier written before packages/quay/src/report/report-service.ts changed is indistinguishable from a current one
exit=1
```

- 载体 `.quay/report-goal-920.json` 现由 `packages/quay/src/report/report-service.ts` 的 write 相位（`writeGoalCarrier`，`report-service.ts:1123`）写出，`buildGoalCarrier`（`:1008`）产出的顶层键**没有 `producerBinding`** ⇒ 任何读者都分不出「这份载体由当前源码写出」与「由 3.8 小时前那版写出」。
- 缺口是**活的**：`.quay/report-goal-920.json` 的 `generatedAt` 为 `2026-12-20T00:01:51.418Z`，而写 `states` 块的 fix 落在 `2026-12-20T03:52:28+0800`（commit 1c45623c8，`report-service.ts`）⇒ AC-1006 读到「states block absent」时，与「真的缺席」同形。
- 同族不变量已在兄弟载体上存在且各自可执行：AC-977/AC-982 把 `.quay/throughput-ab.json` 绑到 `plugin/scripts/throughput-ab.ts`（`throughput-ab.ts:4001` 的 `ProducerBinding` + `buildProducerBinding`，`producerSha` 每次构建现读 `git hash-object`，读不到 ⇒ `null` + 具名 reason，⛔ 从不省略该块）；AC-1002/AC-994 把 `.quay/report-goal-920-coldstart.json` 绑到 `plugin/scripts/coldstart-warmup-carrier.ts`。AC-1012 只是把同一判据落到 GOAL-920 **自己**的载体上。

**为什么不是「加个字段就完」**：`plugin/scripts/report-refresh-routine.ts:453` 的 ④「current」判定只读 `evaluated === true` + `generatedAt` 年龄 + 自声明节奏（`cadenceForces`），**不看生产者身份**。若只给载体加 `producerBinding`，那么源码一改、载体尚未过期时，例程仍判 `current` 并零 run 早退 ⇒ 载体在 ≤720 分钟内继续以旧 sha 被当作当前读数，AC-1012 一直红。⇒ 生产者绑定的**读侧**必须与**写侧**同改：例程的 `current` 判定要包含「载体的 `producerSha` 等于盘上生产者的 sha」，不匹配则当本轮状态变化直接重跑（与 `cadenceForces` 同构）。这正是兄弟判据 AC-1021 对冷启动例程提出的同一要求。

**落地后的收敛路径（不是本任务的 AC，但写在案以免下一轮误判「还是没修好」）**：本分支合入后，生产刷新链在主检出用新代码写载体；新代码的读侧（P2 的 `producerForces`）会把「载体 sha ≠ 盘上 sha」当本轮状态变化，因此**不必等满 720 min** 就会重写载体。若某轮的对比时刻主检出尚未同步到新代码，载体会短暂保持旧 sha（此时 AC-1012 如实为红）——把 `.quay/report-goal-920.json` 的 `generatedAt` 与 `producerBinding.producerSha` 一起读，就能区分「还没刷」与「修了不生效」。

**不在范围内**：`states` 四态块语义（AC-1006，已 done）、载体新鲜度/节奏判据（AC-991，已 done）、`latest` 晋升（AC-1004，在飞）、以及 `.quay/report-goal-920-coldstart.json`（AC-994/AC-1002/AC-1021 的载体，另一份文档）。本任务不写 goal store、不翻任何 GOAL/AC 状态。

<!-- dedup-ref --> **去重与粒度**：`grep -rl 'AC-1012' tasks/` ⇒ 0（含 needs-human）；`grep -rl '^goal_ac:.*AC-1012' tasks/` ⇒ 0。`task-granularity-advice.ts --touches …` 返回 `peers`：`gap-ac1009-report-run-recovery-production-carrier`（ready，共享 `report-service.ts` + `report-refresh-routine.ts`）、`gap-goal920-carrier-namespace-and-stale-reading`（ready）、`gap-goal920-latest-promotion-model-citation-gate`（ready）、`gap-report-promotion-single-rule`（todo）、`gap-report-synthesizer-role`（todo）。**保留独立**：它们分别改 run 恢复的两段执行、载体命名空间/陈旧读数、latest 晋升、单一晋升规则、综合角色，都不写 `producerBinding`，也不改例程的 `current` 判定；合并会丢各自的独立验收与本 AC 的可独立复查性。派发按 worktree 隔离，合并顺序无强依赖。

## Plan

**P1 生产者身份块（`packages/quay/src/report/report-service.ts`）**
- 新增 `export interface ProducerBinding { producerPath: string; producerSha: string | null; reason: string | null; rule: string }`，与 `throughput-ab.ts:3989` 同形（⛔ 不复用其类型：两包无跨层 import 关系，字段语义逐字对齐）。
- 新增 `export function buildGoalCarrierProducerBinding(root: string): ProducerBinding`：从 `<root>/packages/quay/src/report/report-service.ts` **读盘上的字节**，按其 git blob id 纯算 `producerSha = sha1("blob <len>\0" + bytes)`（对未过滤路径与 `git hash-object <file>` 逐字相同，本轮实测相等）；文件读不到 ⇒ `producerSha: null` + `reason: "producer-identity-unavailable"`。**该块永不省略**（省略正是要被命名的「旧版生产者」形态）。
  ⛔ **不走 `execFileSync("git", …)`**：`report/` 是常驻的 spawn-free 层（`plugin/test/quay-report-map-reduce-replay.test.mjs` arm F / `plugin/test/quay-report-claude-map-reduce-replay.test.mjs` arm C 断言 `report-service.ts must not import child_process`、`must not spawn a process`；`report/` 只有 `report-model-call.ts` 一个受控 spawn 点，且它 spawn 的是**模型**不是 git）。上一轮用 `execFileSync` 正是因此被 side suite 判为 task-introduced red；git blob id 不需要进程即可算出，故身份仍是「每次构建现读」而非常量，判据的 oracle 仍是**真 `git hash-object`**。
- `GoalReportCarrier` 增必选键 `producerBinding: ProducerBinding`；`buildGoalCarrier`（`:1008`）返回对象里无条件写入 `producerBinding: buildGoalCarrierProducerBinding(root)`（`root` 即 `GoalCarrierOptions.root`）。
- 读侧：`GoalCarrierRead` 增 `producerSha: string | null` 与 `producerBindingState: "bound" | "unbound" | "absent"`（三值，⛔ 不要布尔——「块缺席」必须与「绑定成功」区分，硬规则 3b）。`readGoalCarrier` 从文档读 `producerBinding` 填入；`isGoalCarrierDocument` **不**把它设成必选键（老载体保持可读，旧文档读出 `absent`），缺席/畸形一律 `absent` + 具名 reason（复述 `readStatesBlock` 的三态手法，⛔ 不抛）。

**P2 例程读侧（`plugin/scripts/report-refresh-routine.ts`）**
- `CarrierReading` 增 `producerSha: string | null`、`producerBindingState`；`readCarrier`（`:356`）从 service 的 `readGoalCarrier` 结果填。
- ④ `current` 判定新增 `producerForces`：`before.producerBindingState !== "bound"` 或 `before.producerSha !== buildGoalCarrierProducerBinding(root).producerSha` ⇒ **不**判 `current`（与 `cadenceForces` 并列的一条件，不是替代它）。
- ⑤ 的「状态变化绕过节流窗口」分支纳入 `producerForces`：生产者不匹配是本轮的状态变化，须在本轮重跑；签名取 `producerSha`（与 `cadenceSignature` 同一手法，`@producer_identity@attempt` 纪律），⛔ 不让它每轮无条件打穿节流窗口。
- Fact 的 `windowFact` 增 `carrierProducerSha`（12 位前缀或 null）与 `onDiskProducerSha`，使「因生产者不匹配而重跑」在读数里可见（⛔ 不折叠进 `current`，⛔ 不塞进 reason 字符串代替字段）。
- 三态语义不变：读不到生产者身份 ⇒ `failed:producer-identity-unavailable`（具名），⛔ 不落成 `not-evaluated`，也⛔ 不落成成功的 `refreshed`。

**P3 见证（测试）**
- `plugin/test/goal920-report-carrier.test.mjs` 增三个顶层 test：`carrier-binds-the-producer-source-identity`（临时 git fixture 里 `buildGoalCarrier` 产出的 `producerBinding.producerSha` 逐字等于该 fixture 内现算的 `git hash-object packages/quay/src/report/report-service.ts`；`producerPath` 逐字等于该相对路径；`reason === null`）、`unreadable-producer-identity-is-named-not-omitted`（非 git 根 ⇒ 键仍在、`producerSha === null`、`reason` 非空字符串，且 `isGoalCarrierDocument` 仍接受该文档）、`legacy-carrier-reads-as-absent-binding`（无该键的旧文档经 `readGoalCarrier` ⇒ `state:"ok"` + `producerBindingState:"absent"` + 具名 reason；`producerSha` 为 40-hex ⇒ `bound`；为非字符串 ⇒ `unbound`）。
- `plugin/test/report-refresh-routine.test.mjs` 增 `stale-producer-carrier-is-not-current`（载体 `evaluated:true`、`generatedAt` 在 interval 之内、`refreshIntervalMinutes` 等于例程节奏，但 `producerBinding.producerSha` ≠ 盘上生产者 ⇒ 本轮**调用了** `runReport` seam，返回 Fact 的 `value.action !== "current"`，读数里两个 sha 都可见）与 `matching-producer-carrier-stays-current`（负控制：sha 匹配 ⇒ 仍 `action === "current"` 且 `runReport` **未**被调用，证明新条件不是「永远重跑」）。
- 既有 `current` 臂的 fixture 补 `producerBinding`，⛔ 不得为了让旧臂继续绿而放宽断言。

**P4 真实生产载体的读数（DIR-026：真实对象被真实操作；⛔ 不手写载体 JSON、⛔ 不复制样例）**
- 在**本任务 worktree 自己的 workspace 根**上跑一次真实 pipeline：`cd <worktree> && node --experimental-strip-types plugin/scripts/report-refresh-routine.ts --root <worktree> --json`。**必须让「跑代码的树」与 `root` 是同一棵**：`resolveQuayCodeRoot()` 从 kernel 自身安装位置反推（`driver-runtime.ts:711`），而 `buildGoalCarrierProducerBinding(root)` 现读 `root` 下的 `report-service.ts` —— 两者不同树时载体写的 sha 指的是**没跑的那份源码**，那正是本判据要禁的「身份与实际不符」。⛔ 不要用 `--root /data/home/yale/work/quay` 配 worktree 代码去凑绿。
- 立即在 worktree 根以 `cwd=<worktree>` 从 `goals/AC-1012-*.md` 的 `criterion` 字段取原文执行（⛔ 不手抄判据），要求 exit 0 且 stdout 为 `{"producerSha":"<12 位>","bound":true}`；把 worktree 的 `.quay/report-goal-920.json` 全文、`git hash-object packages/quay/src/report/report-service.ts` 读数、判据 stdout/exit 落 `.quay/ac1012-producer-binding/`。
- **判据天然时间敏感**：载体必须在 `report-service.ts` 的最终内容上被重写，否则 `producerSha` 立刻过期 ⇒ 收尾前再取一次载体与判据读数（「实测」而非「之前测过」）。
- 负臂：把载体复制到 `.quay/ac1012-producer-binding/negative/` 下，在**副本**里把 `producerBinding.producerSha` 改成另一组合法 40-hex，目录里复刻 `.quay/report-goal-920.json` 的相对位置并执行同一判据 ⇒ 必须 exit 1（stderr 含 `UNMET` 与盘上 sha 的 12 位前缀）。⛔ 只改副本，盘上载体零改动（改前/改后各取一次 `git hash-object` 与载体 sha 读数证明）。

## AC

- [x] AC1 写侧绑定是现读量而非常量：`node --test --test-name-pattern '^carrier-binds-the-producer-source-identity$' plugin/test/goal920-report-carrier.test.mjs` exit 0，且该 test 断言真实 git fixture 中 `buildGoalCarrier(...).producerBinding.producerSha` 严格等于 fixture 内现算的 `git hash-object packages/quay/src/report/report-service.ts`、`producerPath` 逐字为 `packages/quay/src/report/report-service.ts`、`reason === null`；同一 test 另断言之「换一份内容不同的 `report-service.ts` ⇒ sha 随之变化」（⛔ 不写死任何 40-hex 常量）。
- [x] AC2 身份读不到时仍然留块且可区分：`node --test --test-name-pattern '^unreadable-producer-identity-is-named-not-omitted$' plugin/test/goal920-report-carrier.test.mjs` exit 0；该 test 在非 git 根上调用 `buildGoalCarrier`，断言 `producerBinding` 键存在、`producerSha === null`、`typeof reason === "string" && reason.trim().length > 0`，且 `isGoalCarrierDocument` 仍判该文档有效（⛔ 断言省略该键，⛔ 把 null 变造为 40 个 0）。
- [x] AC3 老载体读出第三态而不是伪装：`node --test --test-name-pattern '^legacy-carrier-reads-as-absent-binding$' plugin/test/goal920-report-carrier.test.mjs` exit 0；该 test 对一份无 `producerBinding` 但其余字段完整的载体断言 `readGoalCarrier(root).state === "ok"`、`producerBindingState === "absent"`、`producerSha === null` 并带具名 reason，对 40-hex 载体断言 `"bound"`、对非字符串 `producerSha` 断言 `"unbound"`（三值互不相同）。
- [x] AC4 读侧不再把旧版生产者写出的载体判成 current：`node --test --test-name-pattern '^(stale-producer-carrier-is-not-current|matching-producer-carrier-stays-current)$' plugin/test/report-refresh-routine.test.mjs` exit 0；前臂断言 sha 不匹配时本轮**调用了** `runReport` seam 且 Fact `value.action !== "current"`，后臂断言 sha 匹配时仍 `action === "current"` 且 `runReport` 未被调用（负控制：新条件不是恒真）。
- [x] AC5 真跑出来的载体绑上了真实生产者身份：worktree 根上跑过 `report-refresh-routine.ts --root <worktree>` 之后，`.quay/report-goal-920.json` 的 `producerBinding.producerSha` 等于当时 `git hash-object packages/quay/src/report/report-service.ts`，且从 `goals/AC-1012-*.md` 的 `criterion` 字段取原文、以 worktree 为 cwd 执行的退出码为 0、stdout 为 `{"producerSha":"<12 位>","bound":true}`；`.quay/ac1012-producer-binding/` 留下载体全文 + sha 读数 + 判据 stdout/exit + 执行命令原文。
- [x] AC6 判据能被证伪（负臂）：对载体副本把 `producerBinding.producerSha` 改成另一合法 40-hex 后执行同一判据，退出码为 1 且 stderr 同时含 `UNMET` 与盘上 sha 的 12 位前缀；盘上载体在该负臂前后的 `producerSha` 与文件 sha 逐字不变（两次读数贴进证据目录）。

## DoD

- [x] D1 `packages/quay/src/report/report-service.ts` 的 `buildGoalCarrier` 产出的载体**总是**带 `producerBinding`（`producerPath`/`producerSha`/`reason`/`rule`），`producerSha` 由 `<root>` 下该文件的字节按其 git blob id 现算（与 `git hash-object <file>` 逐字相同，测试以真 git 为 oracle，⛔ 不是常量）；`GoalCarrierRead` 暴露 `producerSha` 与 `producerBindingState`（bound/unbound/absent 三值，⛔ 不用布尔）。
- [x] D2 `plugin/scripts/report-refresh-routine.ts` 的 ④ `current` 判定与 ⑤ 状态变化分支都纳入生产者身份；sha 不匹配 ⇒ 本轮真跑 pipeline，Fact 里 `carrierProducerSha` 与 `onDiskProducerSha` 两个读数都在；sha 匹配 ⇒ 仍走零 run 的 `current`（不自造永远重跑）。
- [x] D3 新臂全绿 + 逐条红控制：`node --test plugin/test/goal920-report-carrier.test.mjs plugin/test/report-refresh-routine.test.mjs` 全绿；再临时把 `producerForces` 的比较改成恒 `false` 跑 `stale-producer-carrier-is-not-current` ⇒ 该臂必须**红**（证明它测的是本改动），恢复后复跑绿；两次输出贴进 `.quay/ac1012-producer-binding/`。
- [x] D4 生产载体落盘：worktree 根上由真实 pipeline 重写的 `.quay/report-goal-920.json` 已存在，`producerBinding.producerSha` == 该树当前 `report-service.ts` 的 sha，AC-1012 criterion 原文 exit 0；证据（载体全文、两次 sha 读数、stdout/exit、负臂读数、执行命令原文）在 `.quay/ac1012-producer-binding/`。
- [x] D5 回归：`scripts/test.sh --for-task gap-ac1012-report-carrier-producer-binding` 全绿（scoped 静态检查 + 相关泳道），并额外手工跑一次 `plugin/test/goal920-report-carrier.test.mjs` 与 `plugin/test/report-refresh-routine.test.mjs`；若某既有臂因载体新键而红，修测试的**判定**而不是放宽它（⛔ 删断言、⛔ 跳过）。

## Dark axes (ADR-007)

- L_D import-graph-check: files=741 edges=2371 valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0 gateLayerViolations=0 retiredShimHits=0（`node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --root .` ⇒ PASS / exit 0，2026-12-20 本任务 worktree 实测）
- L_G 该轴仍暗,理由:本任务只在既有 report service / routine 上新增生产者身份块与一个读侧状态变化判定，未新增或移动模块、依赖边与载体路径，L_G 图对本 diff 无增量。

## Evidence

- `.quay/ac1012-producer-binding/` — 真实生产载体全文（`carrier.json` = 当前盘上载体）、`carrier-readings.txt`（文件 sha256 + producer sha + producerBinding + 盘上 `git hash-object`）、`routine-round.stdout.json` / `.stderr.txt` / `.exit.txt`、`commands.txt`、`run-criterion.mjs`、`criterion-positive-final.txt`（exit 0）、`criterion-negative-final.txt`（exit 1，UNMET）、`ac1-ac4-final.txt`（AC1-AC4 四个具名 test）、`negative-arm-readings-final-before.txt` / `-final-after.txt`、`red-control-producerForces-false.txt` / `red-control-restored-green.txt`、`full-two-test-files-green.txt`。

## Touches

- packages/quay/src/report/report-service.ts
- plugin/scripts/report-refresh-routine.ts
- plugin/test/goal920-report-carrier.test.mjs
- plugin/test/report-refresh-routine.test.mjs
- tasks/gap-ac1012-report-carrier-producer-binding.md

## Blocker

**2026-12-20T08:39:04.373Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: report-service.ts must not import child_process [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/quay-report-claude-map-reduce-replay.test.mjs,plugin/test/quay-report-claude-map-reduce-replay.test.mjs,plugin/test/quay-report-map-reduce-replay.test.mjs,plugin/test/quay-report-map-reduce-replay.test.mjs changed=-]
- run_id：wk-prod-anchor
