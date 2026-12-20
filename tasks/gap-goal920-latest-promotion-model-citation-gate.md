---
id: gap-goal920-latest-promotion-model-citation-gate
title: GOAL-920 正式 latest 的晋升闸：只由「冻结 snapshot 完整覆盖 ∧ 真实 Claude map/reduce ∧
  citations 逐条绑定」的 report 持有，deterministic / 空 report 不得移动它（AC-1004）
status: ready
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

- [ ] `node --test plugin/test/quay-report-latest-complete-only.test.mjs` exit 0，且 TAP 输出逐字含 `# Subtest: deterministic-zero-model-cannot-move-latest` 与 `# Subtest: unvalidated-empty-report-cannot-move-latest`（两个名字不带前缀）。
- [ ] 同一测试证明：基线的 model-seam run 移动 latest 后，deterministic run 与空 store 的 model-plan run 都 `phase:"succeeded"`、`report.json` 已落盘，但 `latest.json` 与基线**逐字节相同**；两次 `run.latestPromotion` 都是 `{moved:false}` 且 reasons 非空、逐条指名不满足字段（至少分别指名 `modelSynthesis` 与 `items`）。
- [ ] `assessLatestEligibility` 正负臂都实测：合规 report → `{eligible:true,reasons:[]}`；同一 report 某 item 的 `citation.sourceHash` 改一位 → `{eligible:false}` 且 reason 指名该 item。
- [ ] `node --test plugin/test/quay-report-snapshot.test.mjs plugin/test/quay-report-preview.test.mjs plugin/test/goal920-report-carrier.test.mjs plugin/test/report-refresh-routine.test.mjs` exit 0；原先「deterministic run 移动 latest」的断言已按 Plan 5 改写（不是放宽），提交里贴 `grep -rn "readLatest\|latestFilePath\|pointer?.runId\|pointer.runId" plugin/test/*.mjs` 的命中清单与逐条处置。
- [ ] 载体解耦两方向都有读数：deterministic run 的 carrier = `evaluated:true` + `delivery.{cli,mcp,webUi}:true` + `delivery.latestPointer:false`；同一 workspace 的 model-seam run = `delivery.latestPointer:true`；且 AC-989 自己的 criterion 在 deterministic carrier 上仍 exit 0。
- [ ] `grep -rn "latest" plugin/scripts/report-refresh-routine.ts` 无 `readLatest`/`latestPointer` 消费者（该 routine 只读 carrier 的 `evaluated`）；若发现别的消费者，逐处列出并说明未受影响（硬规则 5b：贴命中数与前 3 条内容）。
- [ ] 生产载体：用本分支代码 `--root /data/home/yale/work/quay` 跑一次真实 `--model` 完整报告后，一个复用 AC-1004 criterion 谓词的 `node -e` 读数脚本 exit 0：latest 指针 schema/runId/reportId/snapshotId 一致；run `phase:"succeeded"`；report `snapshot.complete===true`、`tasks.length===snapshot.taskCount`、coverage 五态整数闭合且 `dangling===0`、`items` 非空且每条 citation 的 `sourceHash/sectionKey/objectId` 与其 section 行逐字段相等、`modelSynthesis.source==="model"` 且 `modelCalls>0`、`servedModel` 非空、`usage.actual` 为有限数、`mapReduce.chunks>0`。贴 `latest.json` 全文与该 report 的上述字段读数。
- [ ] `node plugin/scripts/task-schema-check.ts tasks/gap-goal920-latest-promotion-model-citation-gate.md` exit 0；`ready-pool-check.ts --root . --targeted <id>` 显示 `eligible:true` 且 `unsatisfiableUnannotatedAc.hits`、`prosePrereqGap.refs` 均为空。
- [ ] `scripts/test.sh --for-task gap-goal920-latest-promotion-model-citation-gate --allow-thin` 绿（贴 suite 读数行），touched `.ts` 的静态/类型 lane 无红。

## Definition of Done

主检出的正式 `.quay/reports/latest.json` 由一份**真实** Claude map/reduce 产生的 report 持有：冻结 snapshot `complete:true` 且 tasks 全量、coverage 五态闭合且 `dangling=0`、`items` 非空且每条 citation 的 `sourceHash/sectionKey/objectId` 与其 section 行逐字段相等、`modelSynthesis.source==="model"` 且 `modelCalls>0`、`servedModel` 与 `usage.actual` 均为真实读数。与此同时 `assessLatestEligibility` 闸门在 `report-service.ts` 的单一路径上生效 —— 任意 deterministic（`modelCalls:0`）或 `items` 为空的 succeeded run 都**写 report 但不移动指针**，拒因具名落进 `run.json`；AC-989 载体已解耦（`delivery` 只证三面读同一 carrier，`latestPointer` 独立且在 deterministic run 上真实为 false），常驻 `report-refresh-routine` 的 deterministic 轮仍产出 `evaluated:true` 的载体；见证测试含 AC-1004 点名的两条具名非晋升臂并全绿。真实 run 失败、读数缺席或需要人工裁定模型/预算时，按具名原因报告并转 `needs-human`，不以下调判据换取绿。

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
