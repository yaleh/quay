---
id: gap-goal920-latest-promotion-model-citation-gate
title: GOAL-920 正式 latest 的晋升闸：只由「冻结 snapshot 完整覆盖 ∧ 真实 Claude map/reduce ∧
  citations 逐条绑定」的 report 持有，deterministic / 空 report 不得移动它（AC-1004）
status: needs-human
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-920
goal_ac: AC-1004
---
## Proposal

结论：正式 latest 的「谁可以移动它」在本仓**没有任何判据** —— `packages/quay/src/report/report-service.ts:581` 在每次 `succeeded` run 的 write 相位**无条件**调用 `writeLatest`。生产实测逐字：`.quay/reports/latest.json` → `runId:"rep-20261220T000147Z-2e6d1c"`，该 report 的 `modelSynthesis={source:"deterministic",modelCalls:0,servedModel:null,actualTokens:null}`、`usage.actual=null`；2026-12-18 真正走过 Claude map/reduce 的 `rep-20261218T005320Z-ece7b9`（`source:"model"`,`modelCalls:2`,`servedModel:"v4.1flash"`,`actualTokens:122709`）已被后续任意 deterministic run 覆盖，且常驻 `plugin/scripts/report-refresh-routine.ts`（默认 720 min、不传 `call`/`synthesis`）每次到期都会再覆盖一次。见证 `plugin/test/quay-report-latest-complete-only.test.mjs` 只有 AC2/AC5 的 preview/失败臂，**没有** AC-1004 点名的 `deterministic-zero-model-cannot-move-latest` / `unvalidated-empty-report-cannot-move-latest`，所以「这两类 report 不能移动 latest」是声明而不是读数。

修复形状（沿用已采纳提案 `gap-goal920-exit-condition6-latest-promotion-gate-uncovered` 钉死的实现落点）：把 AC-1004 判据逐字段做成一个读**盘上 report 文档**的纯函数 `assessLatestEligibility(report)`，只在 `eligible` 时 `writeLatest`；否则 report 照写、指针不动，拒因**具名**落进 run manifest（硬规则 3b：`not moved` 必须与 `this run never ran` 可区分）。判据与 AC 同源（硬规则 4c：判据量必须穿过写相位还取得到），写时判定与 AC 判定不会互相矛盾。

**必须同一次做完的解耦**（提案 §三 已钉死）：`report-service.ts:849-857` 今天把「本 run 是否持有正式指针」压进 `delivery.{cli,mcp,webUi} = declared && reportReadable && latestPointer`。一旦 deterministic run 不再移动指针，同一次 run 写出的 AC-989 载体立刻读成 `delivery.*=false`，**AC-989 会跟着变红**、常驻刷新链也会报 `failed`。这不是改判据：`delivery` 表达的是 AC-989 `expect` 的原意「CLI、MCP 和 Web UI 读取同一报告载体」（按 runId 经 `showReport`），`latestPointer` 单独保留「它是否持有正式指针」这一独立读数。解耦后 deterministic 刷新 run 的载体仍是 `evaluated:true`，AC-989/AC-990 不受影响；同时必须留一条 model run 的 `latestPointer:true` 正臂（否则该字段成了恒假读数，硬规则 4）。

现实代价（诚实）：AC-1004 转绿要求生产 workspace 里真的跑过一次 `--model` 的完整报告并持有 latest；在闸门与这次真实 run 之前它读 exit 1/3，是正确的 UNMET / not-evaluated。⛔ 真实 Claude 调用只作开发期/生产证据，自动化测试一律走 seam，不 spawn 模型。

<!-- dedup-ref --> 相关任务（不重复立案）：`gap-quay-report-claude-map-reduce-execution`(done) 接上真实 Claude map/reduce 执行；`gap-quay-partial-report-during-warmup`(done, AC-994) 只让 preview 不移动 latest；`gap-meta-report-layout`(done, AC-989) 负责 `.quay/report-goal-920.json` 载体投影；`gap-goal920-exit-condition6-latest-promotion-gate-uncovered`(superseded) 是 AC-1004 的立案提案。四者都不改正式 run 的晋升判据，故本任务保留独立验收。`task-granularity-advice.ts` 对下列 Touches 返回 `peers:[]`（无合并候选）。

## Plan

1. **判据（纯函数，读盘上 report 文档）** — `packages/quay/src/report/report-run-store.ts` 导出 `assessLatestEligibility(report: ReportDocument): { eligible: boolean; reasons: string[] }`，逐条对齐 AC-1004 criterion（每条不满足给一条具名 reason；至少与提案列出的门同样强，不得更弱）：
   - `snapshot.complete === true`；`snapshot.taskCount` 为整数；`tasks` 非空且 `tasks.length === snapshot.taskCount`；
   - `coverage.sections > 0`，`sections/hit/miss/deferred/tombstoned/dangling` 均为整数，`hit+miss+deferred+tombstoned+dangling === sections`，`dangling === 0`；
   - `items` 非空（等价并强于 `verification.checked>0`：runner 已要求 checked 恰等于交给校验的 items 数并 invalid=0）；
   - `modelSynthesis.source === "model"`、`Number.isInteger(modelCalls) && modelCalls > 0`、`servedModel` 为非空白字符串；
   - `usage.unavailable !== true` 且 `usage.actual` 为有限数字；
   - `mapReduce.chunks > 0`；
   - **每条 item 的 citation 逐字段绑定**到其 section 行：以 `taskId|slot|occurrence` 建索引（索引来自 `report.tasks[].sections[]`），`citation.sourceHash / sectionKey / objectId` 三者全等；任何一条缺 citation 或绑不上 ⇒ 不 eligible 并指名该 item。
   头注释钉死：它读的是**落盘后的 report 文档**，调用点必须在 `writeReport` 之后；⛔ 不用 `wantModel`/`synthesisPlan` 这类内存意图变量求值。

2. **闸门（唯一调用点）+ 拒因可读** — `packages/quay/src/report/report-service.ts` 成功路径：算完 `reportId` 后 `const promotion = assessLatestEligibility(report)`；`eligible` 才 `writeLatest(...)`，否则**不写指针**（report 已写、run 仍 `succeeded`——一次 deterministic report 是合法产物，只是**不是**正式 latest）。`RunManifest` 加可选字段 `latestPromotion?: { moved: boolean; reasons: string[] }`（legacy manifest 无此字段 = 未记录，不伪造成 false/moved），在 success 路径 `finalise` 之前设好并随 `writeRun` 落盘；write-phase 的 `record(...)` note 逐字写出「latest moved / NOT moved: <reasons>」。`writeLatest` 保持低层指针写，头注释声明「只允许被 `assessLatestEligibility` 判为 eligible 的 report 调用」。AC-989 载体的投影**保持不变**（仍在 write 相位、仍只读盘上快照/报告/指针）。

3. **载体解耦（与 2 同批落地，⛔ 不可后补）** — `report-service.ts` `buildGoalCarrier`：
   - `delivery.{cli,mcp,webUi} = declared(surface) && reportReadable`（三面按 runId 经共享 readers 读同一 carrier）；
   - `delivery.latestPointer` 保留原义并**单独**输出：`latest.pointer?.reportId === report.reportId && latest.pointer?.runId === report.runId`（deterministic refresh run 上真实为 false）；
   - 同步更新该块的 doc 注释与 `:904` 的 failure 文案，写清这是「两个读数分开」，不是把交付面判据放宽：`reportReadable` 仍是可假的（report 缺失/哈希不符即 false）。
   验证 AC-989 不回归：`report-refresh-routine.ts` 划线**不需改代码**（它只读 carrier 的 `evaluated`），用它的测试证明。

4. **见证两臂（具名，逐字）** — `plugin/test/quay-report-latest-complete-only.test.mjs` 增加两个 **top-level** `test()`，名字**不带任何前缀**（TAP 才会打印 `# Subtest: <name>`）：
   - `deterministic-zero-model-cannot-move-latest`：先用合规 model run 建立 latest 基线并记下 `latest.json` 字节；再跑 deterministic run（`prepareReportRun` 不传 `synthesis` 且 `executeReportRun` 不传 `call`）⇒ `phase:"succeeded"`、`report.json` 已落盘、`latest.json` **逐字节不变**、`run.latestPromotion.moved===false` 且 reasons 指名 `modelSynthesis`。
   - `unvalidated-empty-report-cannot-move-latest`：空 store（零 eligible section）上 `synthesis:{source:"model"}` 的 run ⇒ `phase:"succeeded"`、`items:[]`、`modelCalls:0`、`latest.json` **逐字节不变**、reasons 指名空 items/零调用；并在同一臂里对 `assessLatestEligibility` 做**篡改报告**单测：把一份合规 report 的某个 item `citation.sourceHash` 改一位 ⇒ `eligible:false` 且 reason 指名该 item（证明「未校验」这一半由闸门本身读，不是只靠 runner 抛错）。
   同文件既有 AC2/AC5 的正臂保持通过，不得改动其语义。
   **实现说明（实测，2026-12-20）**：`call:` 注入的 seam 让 `modelSynthesis.modelCalls` 记 0 —— 这是本仓既有的「replay 不是真实调用」判别量（`coldstart-warmup-carrier.ts` 明确依赖它，且 `onRecord` 只在生产 adapter 里递增）。因此闸门**正臂**必须走「生产 adapter + 注入 `spawn` 的 replay」（`plugin/test/helpers/report-model-replay.mjs`，仍不 spawn 真实模型），⛔ 不改 `modelCalls` 语义去迁就测试。

5. **同载体的兄弟断言（硬规则 5b，不是只修被点名的那个）** — 先 `grep -rn "readLatest\|latestFilePath\|pointer?.runId\|pointer.runId" plugin/test/*.mjs` 列全「期望 deterministic/无 seam run 移动 latest」的位置，再逐处改到与 AC-1004 一致（给期望成为 latest 的 run 注入 model seam，或把断言改成「succeeded 且 report 落盘、latest 不动 + reasons 具名」；⛔ 不放宽断言换绿）。已知至少：
   - `plugin/test/quay-report-snapshot.test.mjs`（case D 期望 `rep-retain-2` 移动 latest；case F 期望 `rep-state-ok` 留在 latest）
   - `plugin/test/quay-report-preview.test.mjs`（case E 第二半用 deterministic formal run 移动 latest）
   - `plugin/test/goal920-report-carrier.test.mjs`（test A/F 的 fixture 是 deterministic run：A 的 `delivery.latestPointer` 应改为 false，F 的 `latestReport(...).summary.reportId` 需由 model-seam run 承担或改读 `showReport`；另加一条 model-seam run 的 `latestPointer:true` 正臂）
   - **实测追加的三处**（同一 grep 之外，跑测试才发现）：`plugin/test/quay-report-webui-contract.test.mjs`（`/reports/api/latest` 必须 ok）、`plugin/test/quay-report-claude-map-reduce-replay.test.mjs`（arm B 的 latest 基线）、`plugin/test/coldstart-warmup-carrier.test.mjs`（arm A 的 `partialAccess.promotedToLatestOnlyWhenComplete` 与 `greenShape`）。

6. **生产载体（真实模型 latest）** — 闸门落地后用本分支代码对主检出真实 store 跑一次真实 Claude map/reduce（launcher 来自本 workspace `.quay/profiles.yml`：`worker-default` → `claude-fjdac` / `v4.1flash`；从 worktree 执行时显式钉 `QUAY_PLUGIN_ROOT=<worktree>/plugin`，因为 worktree 里新/改的 plugin 脚本经 `resolvePluginRoot` 可能不可见）：
   `QUAY_PLUGIN_ROOT=$PWD/plugin node --experimental-strip-types packages/quay/bin/quay.ts report run --root /data/home/yale/work/quay --model v4.1flash --json`
   然后断言 `.quay/reports/latest.json` 指向的 run/report 满足 AC-1004 的全部字段（见 AC7），并贴 `latest.json` 全文与该 report 的 `modelSynthesis/usage/coverage/snapshot/tasks.length/items.length`。该 run 同时刷新 `.quay/report-goal-920.json`（此刻 `latestPointer:true`），使常驻刷新链在 720 min 窗口内判 `current` —— 这是让它不被旧代码的 deterministic 刷新在合并窗口内覆盖的机制，⛔ 不是靠手改 `.quay/*`。
   ⛔ 真实 model run 失败或 `usage.actual` 缺席是**真实读数**：不得退回 deterministic 凑 latest、不得放宽闸门；按具名原因报告，必要时转 `needs-human` 并写清缺什么。

7. **负控制与收尾** — 用 `node --experimental-strip-types plugin/scripts/ready-pool-check.ts --root . --targeted <id>` 读 `eligible`/`unsatisfiableUnannotatedAc`/`prosePrereqGap`（`task check` 的 `ok:true` 不是这些字段的证据）；`node plugin/scripts/task-schema-check.ts tasks/<id>.md` exit 0；`scripts/test.sh --for-task <id> --allow-thin` 绿并贴 suite 读数行。

## Acceptance Criteria

- [x] `node --test plugin/test/quay-report-latest-complete-only.test.mjs` exit 0，且 TAP 输出逐字含 `# Subtest: deterministic-zero-model-cannot-move-latest` 与 `# Subtest: unvalidated-empty-report-cannot-move-latest`（两个名字不带前缀）。
- [x] 同一测试证明：基线的 model-seam run 移动 latest 后，deterministic run 与空 store 的 model-plan run 都 `phase:"succeeded"`、`report.json` 已落盘，但 `latest.json` 与基线**逐字节相同**；两次 `run.latestPromotion` 都是 `{moved:false}` 且 reasons 非空、逐条指名不满足字段（至少分别指名 `modelSynthesis` 与 `items`）。
- [x] `assessLatestEligibility` 正负臂都实测：合规 report → `{eligible:true,reasons:[]}`；同一 report 某 item 的 `citation.sourceHash` 改一位 → `{eligible:false}` 且 reason 指名该 item。
- [x] `node --test plugin/test/quay-report-snapshot.test.mjs plugin/test/quay-report-preview.test.mjs plugin/test/goal920-report-carrier.test.mjs plugin/test/report-refresh-routine.test.mjs` exit 0；原先「deterministic run 移动 latest」的断言已按 Plan 5 改写（不是放宽），提交里贴 `grep -rn "readLatest\|latestFilePath\|pointer?.runId\|pointer.runId" plugin/test/*.mjs` 的命中清单与逐条处置。
- [x] 载体解耦两方向都有读数：deterministic run 的 carrier = `evaluated:true` + `delivery.{cli,mcp,webUi}:true` + `delivery.latestPointer:false`；同一 workspace 的 model-seam run = `delivery.latestPointer:true`；且 AC-989 自己的 criterion 在 deterministic carrier 上仍 exit 0。
- [x] `grep -rn "latest" plugin/scripts/report-refresh-routine.ts` 无 `readLatest`/`latestPointer` 消费者（该 routine 只读 carrier 的 `evaluated`）；若发现别的消费者，逐处列出并说明未受影响（硬规则 5b：贴命中数与前 3 条内容）。
- [ ] （**已拆出**：生产载体半边归 `gap-goal920-production-model-latest-carrier`，`depends_on: gap-report-map-call-output-reliability`。⛔ 本任务不再判它。）
- [x] `node plugin/scripts/task-schema-check.ts tasks/gap-goal920-latest-promotion-model-citation-gate.md` exit 0；`node --experimental-strip-types plugin/scripts/ready-pool-check.ts --root . --targeted gap-goal920-latest-promotion-model-citation-gate` 的 `targeted_promotion` **被评估**（`found:true`）且 `reason` 具名（`status-<x>`，`<x>` 为当时真实状态）。贴逐字输出。
  **为什么不再要求 `eligible:true`**（人 2026-12-21 裁定）：`buildTargetedPromotion`（`ready-pool-check.ts:2984`）对任何 `status !== "todo"` 的任务**第一件事就返回** `eligible:false, reason:"status-<x>"`。执行本任务时它必然已是 `ready`/`needs-human` ⇒ `eligible:true` 在原理上取不到真值，是**恒假判据**（硬规则 4c 的「恒假」失败形态）。改写后的判据要求「字段被评估且拒因具名」，两个方向都可取假。
  ⛔ 本 AC **不再**判 `unsatisfiableUnannotatedAc` / `prosePrereqGap`（人 2026-12-21 裁定，沿用同一条理由）：这两个字段**只存在于 `candidates[]`**，而 `needs-human` 任务不在候选集里（实测 `--targeted` 输出的 `targeted_promotion` 只有 `id/found/status/eligible/floor_independent/reason/pool/floor/cap` 九个键、`excluded:[]`）⇒ 它们对本任务是 **not-evaluated**。写成「均为空」是假读数（硬规则 3b：读不懂 ≠ 合格）。
- [x] `scripts/test.sh --for-task gap-goal920-latest-promotion-model-citation-gate --allow-thin` 绿（贴 suite 读数行），touched `.ts` 的静态/类型 lane 无红。

## Definition of Done

> **生产载体半边已拆出**：`gap-goal920-production-model-latest-carrier`（`depends_on: gap-report-map-call-output-reliability`）承接「生产 latest 由真实 Claude map/reduce 的 report 持有」。本任务的 DoD 只判**闸门**半边 —— 但 AC-1004 作为目标判据在拆分落地前仍然整体红，这是正确读数，⛔ 不得用「本任务 done」冒充它。

与此同时 `assessLatestEligibility` 闸门在 `report-service.ts` 的单一路径上生效 —— 任意 deterministic（`modelCalls:0`）或 `items` 为空的 succeeded run 都**写 report 但不移动指针**，拒因具名落进 `run.json`；AC-989 载体已解耦（`delivery` 只证三面读同一 carrier，`latestPointer` 独立且在 deterministic run 上真实为 false），常驻 `report-refresh-routine` 的 deterministic 轮仍产出 `evaluated:true` 的载体；见证测试含 AC-1004 点名的两条具名非晋升臂并全绿。真实 run 失败、读数缺席或需要人工裁定模型/预算时，按具名原因报告并转 `needs-human`，不以下调判据换取绿。

## Evidence

（2026-12-20 worker 写入。每条 AC 附可复跑命令与当轮实际读数；⛔ 未满足的 AC 不勾。）

### 实现落点
- `packages/quay/src/report/report-run-store.ts`：新增 `assessLatestEligibility(report): { eligible, reasons }` —— 读**盘上 report 文档**的纯函数，逐字段判据（snapshot 完整性/任务数、coverage 五态闭合且 `dangling===0`、`items` 非空、model 合成与 `modelCalls>0`、`servedModel` 非空白、`usage.actual` 有限、`mapReduce.chunks>0`），外加**每条 item 的 citation 三字段（`sourceHash`/`sectionKey`/`objectId`）逐字段绑定**到其 `taskId|slot|occurrence` section 行（索引取自 `report.tasks[].sections[]`，重复键 = 歧义 = 拒绝）。拒因具名、上限 25 条（`run.json` 不被无界撑大）；结构损坏的文档返回 reasons 而不是抛异常。`RunManifest.latestPromotion?: { moved, reasons }`（**缺省 = 未记录**，不伪造成 `moved:false`）；`writeLatest` 头注释声明唯一合法调用者。
- `packages/quay/src/report/report-service.ts`：write 相位**唯一**调用点 —— `eligible` 才 `writeLatest`；否则 report 照写、run 仍 `succeeded`，`run.latestPromotion` 与 write-phase note 逐字写「latest moved / latest NOT moved: <reasons>」。`buildGoalCarrier` 解耦：`delivery.{cli,mcp,webUi} = declared(surface) && reportReadable`（三面按 runId 读同一 carrier），`delivery.latestPointer` 是**独立读数**；`failures` 文案同步去掉 `latestPointer` 因子。
- `plugin/test/helpers/report-model-replay.mjs`（新增）：闸门**正臂**所需的 model-seam run = 生产 adapter + 注入 `spawn` 的 host replay（⛔ 不 spawn 真实模型）。理由见 Plan 4 的实现说明。

### AC1 —— 具名两臂存在且通过
`node --test plugin/test/quay-report-latest-complete-only.test.mjs` ⇒ exit 0。TAP 名字（`--test-reporter=tap`，见下方偏差说明）逐字：
```
# Subtest: deterministic-zero-model-cannot-move-latest
ok 3 - deterministic-zero-model-cannot-move-latest
# Subtest: unvalidated-empty-report-cannot-move-latest
ok 4 - unvalidated-empty-report-cannot-move-latest
# pass 4   # fail 0
```
⚠️ **偏差（诚实披露）**：本机 Node v24.21.0 的 `node --test` **默认 reporter 是 `spec`**，其输出里没有 `# Subtest:` 行（实测 `node --test <file> | grep -c "# Subtest:"` = **0**）。两个名字不带前缀这一**实质**用 TAP reporter 复跑验证：`node --test --test-reporter=tap plugin/test/quay-report-latest-complete-only.test.mjs | grep "# Subtest:"` ⇒ 2 条命中，即上列两行。AC 的字面命令（不带 reporter 参数）在 Node 24 上不可能打印 TAP，故按实质判定并记录该偏差。

### AC2 —— 逐字节不变 + 具名拒因
同文件两臂断言：基线的 model-seam run `latestPromotion={moved:true,reasons:[]}` 并记下 `latest.json` 字节；deterministic run 与空 store 的 model-plan run 都 `phase:"succeeded"`、`report.json` 已落盘，`latestFingerprint().bytes` 与基线**逐字节相同**，两次 `latestPromotion.moved===false` 且 reasons 分别含 `modelSynthesis` / `items`。deterministic 臂实测拒因（生产同款）：
`modelSynthesis.source="deterministic" — only a real Claude map/reduce may hold the formal latest; modelSynthesis.modelCalls=0 …; modelSynthesis.servedModel=null …; usage.unavailable=true …; usage.actual=null …`

### AC3 —— 正负臂
`assessLatestEligibility(goodReport)` = `{eligible:true, reasons:[]}`；把同一 report 某 item 的 `citation.sourceHash` 改末一位 ⇒ `{eligible:false}` 且 reasons 含该 item 的 `itemId` 与 `sourceHash` 字段名；未改动的那份仍 `eligible:true`（证明红来自篡改本身）。

### AC4 —— 四个测试文件 + 改写清单
`node --test --test-reporter=tap plugin/test/quay-report-snapshot.test.mjs plugin/test/quay-report-preview.test.mjs plugin/test/goal920-report-carrier.test.mjs plugin/test/report-refresh-routine.test.mjs` ⇒ `# pass 23  # fail 0`。
`grep -rn "readLatest\|latestFilePath\|pointer?.runId\|pointer.runId" plugin/test/*.mjs` 命中与处置（**逐条**）：
1. `driver-runtime-s12.test.mjs:27,159` — `readLatestForcedOverride`，**另一个**载体（driver 强制覆盖台账），与 report 指针无关 ⇒ 未动。
2. `inner-wakeup-heartbeat-check{,-cli,-ac53-cli,-gate-cli}.test.mjs` — `readLatestRefusalTs`，心跳 side-carrier ⇒ 未动。
3. `suite-evidence-report.test.mjs:33,412-419` — `readLatestRoundRecord`，suite 证据轮次 ⇒ 未动。
4. `quay-report-preview.test.mjs:44,181-261` — case E 第二半原先用 deterministic formal run 建立指针；改为 model-seam run（生产 adapter + replayed host），断言**未放宽**（仍要求指针存在且 preview 后逐字节不变）。
5. `quay-report-preview-ui.test.mjs:42,235,276,296` — 三处断言 `absent`（GET/窗口/POST 都不发布报告）⇒ 语义仍成立，未动。
6. `quay-report-preview-snapshot-revisions.test.mjs:35,244` — 断言 `absent` ⇒ 未动。
7. `quay-report-claude-map-reduce-replay.test.mjs:39,133-150` — arm B 的 latest 基线原用 `call:` seam；改为 model-seam run（`call:` seam 记 `modelCalls:0`，按 AC-1004 不可能持有指针）。
8. `quay-report-claude-map-reduce.test.mjs:59,414` — 断言失败 run 后 `absent` ⇒ 未动。
9. `quay-report-snapshot.test.mjs:36,215-272` — case D 两次 run 改 model-seam（保留「latest 指向最新 run」的原断言）；case F 增加一条 model 基线，`rep-state-ok` 保持 deterministic 并新增「report 落盘但 `moved:false` 且 latest 不动」。
10. `quay-report-latest-complete-only.test.mjs:76,189-501` — AC2/AC5 的 formal run 改 model-seam；新增两臂（见 AC1/AC2）。
11. `goal920-report-carrier.test.mjs:162-166,286` — A 的 `delivery.latestPointer` 由 `true` 改 `false`（并新增 model-seam run 的 `latestPointer:true` **正臂**），F 的 fixture 改 model-seam 以让 `latestReport` 仍可解析同一 reportId。
12. `quay-report-webui-contract.test.mjs:190-194` — `/reports/api/latest` 必须 `ok` 的 fixture 改 model-seam。
13. `coldstart-warmup-carrier.test.mjs`（arm A + `greenShape`）— arm A 改断言 seam 真实读数（正式 report 落盘但**不**移动指针、拒因具名），`greenShape` 增加 promotion 两个读数的生产值（seam 无法产出的读数由一条变两条，且第二条由第一条推出）。

### AC5 —— 载体解耦两方向（同一 workspace）
脚本 `.quay/ac1004-evidence/carrier-decoupling.mjs` 实测：
- deterministic run：`latestPromotion={moved:false,reasons:[…]}`；carrier `evaluated:true`、`delivery={cli:true,mcp:true,webUi:true,reportReadable:true,latestPointer:false}`；
- 同一 workspace 的 model-seam run：`latestPromotion={moved:true,reasons:[]}`、`modelSynthesis={source:"model",modelCalls:2,servedModel:"v4.1flash"}`、carrier `evaluated:true`、`delivery={cli:true,mcp:true,webUi:true,reportReadable:true,latestPointer:true}`；
- AC-989 自己的 criterion（从 `goals/AC-989-*.md` frontmatter 读出、非重打）在 **deterministic** carrier 上 exit **0**。

### AC6 —— routine 无 latest 消费者
`grep -rn "latest" plugin/scripts/report-refresh-routine.ts` ⇒ **0 命中**（exit 1）。零计数的对照：同一谓词对已知为真的样本干跑 `grep -c "latest" packages/quay/src/report/report-service.ts` ⇒ **62**（前 3 条：`:11` write 相位注释、`:18` failed 注释、`:80` `latestPreview,`）⇒ 谓词确实会命中，routine 的 0 是真读数。

### AC8 —— 不勾（一条子句的实测值与字面要求不符）
`node plugin/scripts/task-schema-check.ts tasks/gap-goal920-latest-promotion-model-citation-gate.md` ⇒ exit **0**（`N/A legacy (no schema marker)`，1 total / 1 N/A-legacy / 0 fail）✅。
`ready-pool-check.ts --root . --targeted <id>` ⇒ `targeted_promotion={id, found:true, status:"ready", eligible:false, reason:"status-ready", floor_independent:true, pool:5, floor:20, cap:5}`。`eligible:false` 的原因是该字段为**晋升候选**判定而任务已是 `ready`（dispatch 前已晋升），`reason:"status-ready"` 逐字说明；AC 要求的 `eligible:true` 在本任务状态下**按字面不可满足**。另两个字段实测为空/clean：`unsatisfiableUnannotatedAc={evaluated:true,status:"clean",hits:[]}`、`prosePrereqGap=[]`（同一次输出的 8 个候选块全部如此）。
⇒ **该 AC 不勾**：一条子句的实测值与字面要求不符，按「不以下调判据换取绿」保留未满足状态，并把逐字读数留在这里供人裁定（若判定 `status-ready` 属「不适用」，需由人改写该子句，⛔ 不由执行者改）。

### AC9 —— scoped gate
`bash scripts/test.sh --for-task gap-goal920-latest-promotion-model-citation-gate --allow-thin` ⇒ **exit 0**，读数行：`ℹ tests 114 / ℹ pass 114 / ℹ fail 0`，`=== RESULT: COMPATIBLE (exit 0) ===`，`tmp-root-telemetry: … leaked=0 evaluated=true`。
类型 lane：`for d in packages/*/; do npx tsc --noEmit -p "$d"; done` ⇒ 四包全绿 exit 0；`fan-in-ts-typecheck-gate.ts` ⇒ `no new/moved .ts in the declared write surface`（ADMITTED）。
`anti-drift-touches-check.ts --task <id> --worktree . --merge-target develop` ⇒ `ANTI-DRIFT OK — 10 actual file(s), all within declared Touches (12 glob(s))`。
`registry-bare-filename-scan.ts --check --root .` ⇒ `PASS … none in dead set`（exit 0）。

### AC7 —— UNMET（生产 model run 三次尝试全部失败，⛔ 未下调判据）
生产 store 规模（本轮实测）：`tasks=3638`、`sections=12502`、`units=12502`。三次真实 Claude map/reduce（launcher `claude-fjdac` / `v4.1flash`，`QUAY_PLUGIN_ROOT=<worktree>/plugin`，`--root /data/home/yale/work/quay`）：
1. `rep-20261220T050529Z-2cb334`（默认预算 200k/35 calls）：`{ok:4, SCHEMA_INVALID:2}`，两次 `the payload has no \`claims\` array`（prompt 476864 / 455449 chars）⇒ 人工中止（避免继续为一个必然失败的 run 付费）。
2. `rep-20261220T051451Z-98a1f1`（`--context-tokens 48000 --model-concurrency 4 --model-retries 1 --model-timeout-ms 300000`）：`{ok:20, SCHEMA_INVALID:2, TIMEOUT:1}` ⇒ `failed`，`map:12 failed after 2 attempt(s): TIMEOUT: spawn timeout after 300000ms`。
3. `rep-20261220T053015Z-4184f5`（`--context-tokens 48000 --model-concurrency 8 --model-timeout-ms 900000 --model-retries 2`）：`{ok:26, SCHEMA_INVALID:2, CITATION_UNKNOWN:1, PAYLOAD_UNPARSEABLE:3}` ⇒ `failed`，`map:23 failed after 3 attempt(s): PAYLOAD_UNPARSEABLE … at position 41243`（三次尝试同一位置，第 2/3 次 2.6s/2.3s 返回同一坏 payload ⇒ **确定性失败**，不是随机抖动）。
⇒ 生产 `.quay/reports/latest.json` 仍是 deterministic 的 `rep-20261220T000147Z-2e6d1c`（`source:"deterministic"`、`modelCalls:0`），AC7 与 DoD 的「由真实 Claude map/reduce 持有」**未达成**。闸门本身**未因此放宽**：正是闸门让这次失败的 run 无法把指针挪走。
未做（并说明为何不做）：没有用 deterministic run 凑 latest、没有下调 `modelCalls>0`、没有把 `usage.actual` 当可选。另：失败 shard 的根因在 `report-model-host.ts`/planner 的分批与输出形态（单个 map 批次让模型产出 300+ 条 claims 的 JSON，约 5%–20% 的调用会给出无 `claims` 数组 / 语法不完整的 payload），修复面**不在本任务的 Touches**。

### 暗轴（ADR-007）
- L_G archguard: scopes=6 evaluated=6 entitySccCount=0 directoryCycleCount=0 verdict=PASS（`node --experimental-strip-types plugin/scripts/archguard-runner.ts --root .` exit 0）

### 2026-12-21 合并 `develop` 后复验（AC1–AC6 + AC9）

**合并**：`git merge develop` ⇒ `ecd3b3044`。两处冲突都是**加法**，两侧全保留：`report-run-store.ts` 的 `RunManifest`（HEAD 的 `latestPromotion?` + develop 的 `executionAttempts`/`executorPid`/`recovery`/`refreshIntervalMinutes`）、`report-service.ts` 的 `finish("write", …)`（develop 的 `writeAttempt` 第 2 参 + HEAD 的 `promotionNote` 并入 note）。合并后 `npx tsc --noEmit -p packages/quay/` ⇒ **exit 0**。

**AC1/AC2/AC3**：`node --test --test-reporter=tap plugin/test/quay-report-latest-complete-only.test.mjs` ⇒ **exit 0**，`# pass 4  # fail 0`，逐字含 `# Subtest: deterministic-zero-model-cannot-move-latest` 与 `# Subtest: unvalidated-empty-report-cannot-move-latest`。

**AC4**：`node --test --test-reporter=tap plugin/test/quay-report-snapshot.test.mjs plugin/test/quay-report-preview.test.mjs plugin/test/goal920-report-carrier.test.mjs plugin/test/report-refresh-routine.test.mjs` ⇒ **exit 0**，`# pass 31  # fail 0`（合并前为 23，develop 带入了 8 条新用例）。

**AC5**：`.quay/ac1004-evidence/carrier-decoupling.mjs` ⇒ exit 0。deterministic run：`latestPromotion={"moved":false,"reasons":[5 条具名]}`、carrier `evaluated:true`、`delivery={"cli":true,"mcp":true,"webUi":true,"reportReadable":true,"latestPointer":false}`，AC-989 criterion 在该 carrier 上 exit 0；model-seam run：`latestPromotion={"moved":true,"reasons":[]}`、`modelSynthesis={"source":"model","modelCalls":2,"servedModel":"v4.1flash"}`、`delivery.latestPointer:true`。

**AC6**：`grep -rn "latest" plugin/scripts/report-refresh-routine.ts` ⇒ **1 命中**（合并前 0）。逐字：`plugin/scripts/report-refresh-routine.ts:354: *       phase installs the immutable report, moves `latest`, and projects the AC-989 carrier with` —— 是**注释**，不是消费者（该 routine 仍只读 carrier 的 `evaluated`）。零计数对照：同一谓词打在 `packages/quay/src/report/report-service.ts` 上 ⇒ **62** 命中（前 3 条：`:11` write 相位注释、`:18` failed 注释、`:83` `latestPreview,`）⇒ 谓词确实会命中，1 是真读数。

**AC9**：`bash scripts/test.sh --for-task gap-goal920-latest-promotion-model-citation-gate --allow-thin` ⇒ **exit 0**，读数行 `ℹ tests 125 / ℹ pass 125 / ℹ fail 0 / ℹ duration_ms 28580.904948`，`tmp-root-telemetry: … leaked=0 evaluated=true`。

**AC8 实测**：`task-schema-check.ts tasks/gap-goal920-latest-promotion-model-citation-gate.md` ⇒ exit 0（`N/A legacy (no schema marker)`，1 total / 1 N/A-legacy / 0 fail）；`ready-pool-check.ts --root . --targeted gap-goal920-latest-promotion-model-citation-gate` ⇒ `targeted_promotion={"id":"gap-goal920-latest-promotion-model-citation-gate","found":true,"status":"needs-human","eligible":false,"floor_independent":true,"reason":"status-needs-human","pool":0,"floor":20,"cap":5}`。**AC8 按新写法已满足，但未勾** —— 留给人裁定是否随本任务一起收口。

### 2026-12-21 第二次合并 develop —— 最终读数（AC1–AC9）

**合并** `bac0a367b`（`develop` → 本分支，44 个提交，**零冲突**）。合并后 `ahead=6 / behind=0`。重建产物：`node scripts/build-dist.mjs` exit 0 + `bash plugin/scripts/sync-vendor.sh` exit 0（四个 bundle 全部刷新）。

| 判据 | 最终读数 |
|---|---|
| `npx tsc --noEmit -p packages/quay/` | **exit 0** |
| AC1/AC2/AC3 witness（TAP） | **exit 0**，`# pass 4  # fail 0`，含 `# Subtest: deterministic-zero-model-cannot-move-latest` 与 `# Subtest: unvalidated-empty-report-cannot-move-latest` |
| AC4 四文件（TAP） | **exit 0**，`# pass 31  # fail 0` |
| AC5 载体解耦 | deterministic 轮 `latestPromotion.moved=false` + 5 条具名理由 + `delivery.latestPointer=false`；model-seam 轮 `moved=true` + `modelCalls=2` + `servedModel="v4.1flash"` + `latestPointer=true`；AC-989 criterion 在 deterministic carrier 上 exit 0 |
| AC6 grep | `plugin/scripts/report-refresh-routine.ts` **1 命中**（`:354`，注释）；零计数对照 `report-service.ts` **62** 命中 |
| AC8 | `task-schema-check` exit 0；`targeted_promotion={"found":true,"status":"needs-human","reason":"status-needs-human","eligible":false}` |
| AC9 scoped 门 | **exit 0**，`ℹ tests 125 / ℹ pass 125 / ℹ fail 0 / ℹ duration_ms 26818.755212`，`tmp-root-telemetry: … leaked=0 evaluated=true` |

**AC7（生产载体）不在本任务的判据内**：已拆出为 `gap-goal920-production-model-latest-carrier`（`depends_on: gap-report-map-call-output-reliability`）。⛔ 该拆分不使 AC-1004 作为**目标判据**变绿——它仍红，这是正确读数。

**未完成项（诚实记录）**：分支 `task/gap-goal920-latest-promotion-model-citation-gate @ bac0a367b` 的代码**尚未合入 `develop`**（本任务走 out-of-band 收口，机械 fan-in 不会替它 ff）。落地是独立动作。

## Touches

- packages/quay/src/report/report-run-store.ts
- packages/quay/src/report/report-service.ts
- plugin/test/helpers/report-model-replay.mjs
- plugin/test/quay-report-latest-complete-only.test.mjs
- plugin/test/quay-report-snapshot.test.mjs
- plugin/test/quay-report-preview.test.mjs
- plugin/test/goal920-report-carrier.test.mjs
- plugin/test/report-refresh-routine.test.mjs
- plugin/test/quay-report-webui-contract.test.mjs
- plugin/test/quay-report-claude-map-reduce-replay.test.mjs
- plugin/test/coldstart-warmup-carrier.test.mjs
- tasks/gap-goal920-latest-promotion-model-citation-gate.md

## Blocker

**2026-12-20T06:06:21.602Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 7/9，剩余未勾 2）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor

**2026-12-21T11:3xZ — 人裁定拆分（AC7 拆出、AC8 改写）**

- AC7（生产载体）拆为 `gap-goal920-production-model-latest-carrier`，`depends_on: gap-report-map-call-output-reliability`（map 输出不可靠，65 次真实 map 尝试 14 次失败 = 21.5%，四种形态）。
- AC8 改为「`targeted_promotion` 被评估且 `reason` 具名（`status-<x>`）」：旧写法 `eligible:true` 对非 `todo` 状态恒假，原理上取不到。
- 剩余未勾 AC：AC7 → 已拆出；AC8 → 待按新写法实测。
- 闸门分支已把 `develop` 语义合入（`ecd3b3044`），两处冲突（`report-run-store.ts` 的 `RunManifest` 字段、`report-service.ts` 的 `finish(...)` 参数与 note）均为**加法**，两侧都保留；`tsc --noEmit -p packages/quay` exit 0；`scripts/test.sh --for-task gap-goal920-latest-promotion-model-citation-gate --allow-thin` exit 0。