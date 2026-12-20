---
id: gap-ac1008-coldstart-carrier-isolation-and-preview-projection
title: 生产载体没有 isolation/preview 块：在既有 cold-start 生产者里投影「失败隔离」与「warmup preview
  绑定唯一 snapshot + 覆盖率闭合」，并与 coordinator run 文档 + revision 文件逐字段对账（AC-1008）
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1008
---
## Proposal

AC-1008（GOAL-920，active，2026-12-20 激活）要求生产载体 `.quay/report-goal-920-coldstart.json` 声明两块读数：

- `isolation`：≥2 个 workspace，`workspaceScope` / `root` 各自唯一；至少一个 workspace `broken:true` 且 `reason` 非空；健康 workspace `state="completed"` 且 `coverageComplete=true`；`carrierRoots` 不落在另一个 workspace root 下；broken 的 reason 不出现在任何健康 workspace 记录里；`leakedCarriers` 是**整数**且为 0；并与 `isolation.runDoc` 点名的 coordinator run 文档**逐 workspace** 对账 `state`/`reason`。缺块或 run 文档不可读 ⇒ exit 3。
- `preview`：`revisionId` 是 `prev:<64hex>` 内容地址、`warmupSnapshotId` 是 `warmup-snap:<64hex>`、`provisional:true`、`movedLatest:false`、`formalPublication.requiredBeforeLatest` 非空；`coverage` 七键（eligible/covered/pending/deferred/failed/tombstoned/dangling）闭合且 `ratio = covered/eligible`；并**打开**该 workspace 自己的 `.quay/reports/previews/<revisionId>.json` 逐字段对账。

今天它在生产仓根读 **exit 3（not-evaluated）** —— 不是 pass，也不是 red：载体根本没有这两个键。

```
$ node -e '<从 goals/AC-1008-*.md frontmatter 读出 criterion 并用 shell 执行，cwd=仓根>'
STDERR: NOT-EVALUATED: carrier isolation block absent — task/cache/failure isolation has no
        production reading | carrier preview block absent — warmup preview snapshot/coverage
        has no production reading
EXIT:   3
$ node -e 'const d=require("./.quay/report-goal-920-coldstart.json");console.log("isolation" in d,"preview" in d)'
false false
$ node -e 'const d=require("./.quay/report-goal-920-coldstart.json");console.log(Object.keys(d).join(","))'
schema,goal,generatedAt,producerBinding,benchmark,warmup,partialAccess,report,runs,evaluated,reason
```

**缺的大部分不是能力，是投影。** 判据点名的三份原始载体今天都在盘上，且字段已经在：

- coordinator run 文档 `<hostRoot>/.quay/semantic-cache/warmup-projects/<runId>/run.json`（`SEMANTIC_WARMUP_PROJECTS_RUN_SCHEMA`）每行 `workspaces[]` 已带 `name` / `realRoot` / `state` / `reason` / `snapshot.workspaceScope` / `progress.coverageComplete`；实测 `ws-a`、`ws-b` 均 `state:"completed"`、`reason:null`、`coverageComplete:true`。
- preview revision `<ws>/.quay/reports/previews/prev:4de0ae….json` 已是 `quay-report-preview/v1`，带 `warmupSnapshotId:"warmup-snap:434c…"`、`workspaceScope:"ws:ef4d…"`、`provisional:true`、`coverage{eligible:24,covered:20,pending:4,deferred:0,failed:0,tombstoned:0,dangling:0,ratio:0.8333…}`、`formalPublication.requiredBeforeLatest[…]`。
- 生产者 `plugin/scripts/coldstart-warmup-carrier.ts` **已经把这些读进来用了**（`readProjectsRun` :399 / :494，`partialAccess.preview` :221 与 :587），只是没有投影成判据读的那两个顶层键。

**唯一真缺能力的一处：今天的 run 里没有被打断的 workspace**（`ws-a`/`ws-b` 都 `completed`），所以「任务/缓存/失败相互隔离」目前是**假设**而不是读数。要让它成为读数，必须真的跑一条失败臂（Plan P2），⛔ 不是在 JSON 里写一个 `broken:true`。

⛔ 不新建第二个生产者、不新增并行载体；⛔ 不改 AC-1008 判据（它是正本，动手前先读 `goals/AC-1008-*.md`）；⛔ 不写 goal store、不翻任何 GOAL/AC 状态。

<!-- dedup-ref --> 本轮 dedup（机制维度）：同族已 done 的 `gap-meta-coldstart-warmup-carrier` / `-2`（造生产者、真跑一次）、`gap-meta-coldstart-carrier-standby-routine-missing`（例程登记）、`gap-ac1002-coldstart-carrier-consumer-freshness-guard`（消费者守卫）都不投影 `isolation`/`preview`；提案 `gap-goal920-exit-condition5-isolation-and-preview-coverage-uncovered`（superseded）给出的实现落点已被 AC-1008 采纳，本任务是那个判据的实现落点。同文件的 `gap-ac1005-coldstart-carrier-scheduling-projection`（ready）投影的是 `scheduling` 块、读各 workspace 自己的 journal；本任务投影 `isolation`/`preview`、读 host 级 coordinator run 文档与 preview revision 文件 —— 机制与验收相互独立，故**分开立案**（`task-granularity-advice` 报 `peers:[gap-ac1005-…]`，两者共享 `plugin/scripts/coldstart-warmup-carrier.ts`，调度器按 Touches 串行；后落地者合并另一块，互不改判据）。

## Plan

**P1 加 `isolation` 投影（`ColdstartCarrier` 增键，在 carrier 组装处 `runColdstartCarrier` :896–937 填）。** 源 = 被隔离臂使用的那次 coordinator run：

```
isolation: {
  runDoc,                      // projectsRunFile(hostRoot, runId)，记为【相对 carrier 根】的路径
  workspaces: [{
    name,                      // row.name
    root,                      // row.realRoot（判据 path.resolve 比较；realRoot 避免 symlink 别名同根）
    workspaceScope,            // row.snapshot.workspaceScope（缺 ⇒ 该行 not-evaluated，不填假值）
    state,                     // row.state 逐字
    reason,                    // row.reason 逐字（健康为 null）
    broken,                    // row.state !== "completed" && isStr(row.reason)
    coverageComplete,          // row.progress.coverageComplete === true
    carrierRoots: [ ... ]      // 该 workspace 自己 root 下【实际存在】的载体路径
  }],
  leakedCarriers               // 同一次扫描中解析后落在【另一个】workspace root 下的条数（整数）
}
```

- `runDoc` 必须**相对 carrier 根**存（`.` 开头可省）。绝对路径在 worktree↔仓根之间会指错仓；判据以 cwd（载体所在根）读它。
- `carrierRoots` 用真实存在的路径派生：`<ws>/.quay/reports/previews/*.json`、`<ws>/.quay/semantic-cache/warmup/<warmupRunId>/{run.json,snapshot.json,journal.jsonl}` 中**落在 `<ws>` root 内**的那些。
- `leakedCarriers` 是**扫描结果**：命中「路径解析后落在另一个 workspace root 下」的条数。⛔ 不得写死 `0`（硬规则 4：结构上不可能取假的量不是测量）。健康仓里它就是 0，但必须由扫描得出。
- broken 行的 `reason` 必须来自协调器**自己写的** `row.reason`；⛔ 不得在生产者里重拼一句话来满足「reason 非空」。

**P2 让「失败隔离」真的被演练（这是本任务唯一需要新机器的部分）。** 用**已有的**协调器失败路径造一条隔离臂，不新写协议：`plugin/scripts/semantic-warmup-coordinator.ts` 已在三种真实失败下把 `state:"failed"` + 具名 `reason` 写进 runDoc —— `:312` `task store unreadable: <reason>`、`:303` launcher error、`:476` `the coordinator produced no outcome for this workspace`。最小实现：隔离臂跑一次**独立的** coordinator run，manifest 含 3 个 fixture workspace —— 2 个健康（与 production 臂同形的 generated fixture）+ 1 个 `.quay/config.yml` 指向**不可读任务库**的 workspace，使协调器落 `state:"failed"`、`reason:"task store unreadable: …"`。

⛔ **不要把这条失败臂塞进 `warmup` / `scheduling` 已在用的那次 run**：AC-994 的 `warmup.complete` 与 AC-1005 的 `scheduling.workspaces` 是各自判据的正本，加一条 failed 行会污染它们（那是「改别人的判据」而不是「投影自己的块」）。隔离臂用**自己的 runId**，只喂 `isolation`。

**P3 加 `preview` 投影，从健康 workspace 自己的 revision 文件派生。** 用 `latestPreview(wsRoot, { warmupRunId })`（`packages/quay/src/report/report-run-store.ts:847`）取最新 revision，逐字投影：

```
preview: {
  revisionId,                  // rev.revisionId（prev:<64hex>）
  warmupSnapshotId,            // rev.warmupSnapshotId（warmup-snap:<64hex>）
  workspaceScope,              // rev.workspaceScope —— 必填：判据靠它定位 owner root
  provisional,                 // rev.provisional（true）
  movedLatest,                 // 生产者现有的同一读数（partialAccess.preview.movedLatest），不得另算一套
  formalPublication: { requiredBeforeLatest: rev.formalPublication.requiredBeforeLatest },
  coverage: { eligible, covered, pending, deferred, failed, tombstoned, dangling, ratio }  // 逐字取 rev.coverage
}
```

- ⛔ 不要用 `partialAccess.preview` 的近似值充数：它没有 `warmupSnapshotId`、没有七键 `coverage`、没有 `formalPublication`。
- 判据在 `preview.workspaceScope` 缺失时会**静默跳过**跨文件对账（`if(ne.length===0&&isStr(pv.workspaceScope))`）—— 这段是判据自己的弱点，所以：`workspaceScope` 必须由本任务填；缺失时生产者必须 `evaluated:false` + `reason` 具名，测试直接断言 owner 定位成功（⛔ 不靠判据替我们兜底）。
- revision 文件缺失/字段不全 ⇒ 该 workspace 的 preview 读数为 not-evaluated，载体 `evaluated:false` 且 `reason` 点名缺哪一个，⛔ 不写半份 `preview`。

**P4 测试（`plugin/test/coldstart-warmup-carrier.test.mjs`，复用现有 `controlledDrainCallFn` + `reportCall`，零模型成本）。** 保持 A–G 全绿（尤其 G：真跑后 `git status --porcelain` 为空），新增：

- **H**：真跑后从 `goals/AC-1008-*.md` **读出** criterion（⛔ 本文件不重打判据；手法同现有臂 D）并在载体所在根执行 ⇒ **exit 0**；同时断言载体实读：`isolation.workspaces.length >= 2`、唯一 broken 且 reason 非空、健康行 `completed` + `coverageComplete:true`、`leakedCarriers === 0`、`preview.revisionId`/`warmupSnapshotId` 与 revision 文件逐字段相等。
- **I（派生而非常量）**：同一 harness 用两组不同 `scaleSectionsPerWorkspace`（如 80 与 120）各跑一次 ⇒ `preview.coverage.eligible` / `covered` 分别等于两组各自 revision 文件的实值且不同（证明投影派生），两次判据仍 exit 0。
- **J（取假矩阵）**：每臂都使判据非 0 且 stderr 具名 —— 共享 `workspaceScope` / 无 broken 行 / 健康行 state 改为 `incomplete` / 某行 `carrierRoots` 指向别家 root / 把 broken 的 reason 复制进健康行 / 载体 `state` 与 runDoc 不一致 / `leakedCarriers:1` / `provisional:false` / `movedLatest:true` / coverage 不闭合 / ratio 自洽性被破坏 ⇒ 各 **exit 1**；删 `isolation` / 删 `preview` / 删 revision 文件 ⇒ 各 **exit 3**。

**P5 落地路径。** 代码与测试进任务 worktree；载体是 workspace-local 的 gitignored 运行时态，worktree 里 `--run --root .` 只写 worktree 的 `.quay/report-goal-920-coldstart.json` 与 `.quay/coldstart/**`（`git status` 仍干净）。仓根那份由**已装配**的 `coldstart-carrier-routine`（demand = `goals/*.md` 的 criterion 读该路径）在合入后的下一 due 轮刷新 —— 本任务 ⛔ 不手改仓根 `.quay/*`，也 ⛔ 不声称已刷新。

## AC

- [ ] AC1｜**投影是派生量、测试新臂全绿。** `bash scripts/test.sh plugin/test/coldstart-warmup-carrier.test.mjs` ⇒ exit 0，输出含 P4 的 H/I/J 新臂与既有 A–G；把 tests/pass/fail 计数与各臂名逐条贴进 Evidence，并贴出 H 臂从 `goals/AC-1008-*.md` 读出的 criterion 原文长度与 executed 退出码（⛔ 不贴一份本任务重打的判据）。
- [ ] AC2｜**真跑端到端（worktree 根）+ AC-1008 自己的判据 exit 0。** `node --no-warnings --experimental-strip-types plugin/scripts/coldstart-warmup-carrier.ts --run --root .` ⇒ exit 0；随后用从 `goals/AC-1008-*.md` frontmatter 读出的 criterion 在同一 cwd 执行（⛔ 不重打）⇒ exit 0；贴出载体实读的 `isolation.workspaces[]`（≥2、至少一行 `broken:true` 且 reason 非空、健康行 `state="completed"` 且 `coverageComplete:true`、`leakedCarriers:0`）与 `preview`（revisionId / warmupSnapshotId / workspaceScope / provisional / movedLatest / formalPublication.requiredBeforeLatest / coverage 七键 + ratio）的逐字段值，以及对应的 runDoc / revision 文件路径。
- [ ] AC3｜**真载体可证伪（反例矩阵在真跑载体上可复现，不只在测试 seam 里）。** 把 AC2 得到的载体 + `isolation.runDoc` 点名的 run 文档 + `preview` 点名的 revision 文件与其 workspace 载体拷进一个临时根，逐臂只改一处后跑**同一** criterion：共享 `workspaceScope` / 无 broken 行 / 健康行 state 改 incomplete / 某行 carrierRoots 落别家 root / broken reason 出现在健康记录 / 载体与 runDoc state 不一致 / `leakedCarriers:1` / `provisional:false` / `movedLatest:true` / coverage 不闭合 / ratio 不自洽 ⇒ 各 **exit 1**；删 `isolation` / 删 `preview` / 删 revision 文件 ⇒ 各 **exit 3**。贴每臂的实跑 exit 码与 stderr 首句。
- [ ] AC4｜**零第二实现、零越界改动。** `git diff --name-only develop...HEAD` 只含 `plugin/scripts/coldstart-warmup-carrier.ts`、`plugin/test/coldstart-warmup-carrier.test.mjs`、`tasks/gap-ac1008-coldstart-carrier-isolation-and-preview-projection.md`（如确需，再列 `goals/` —— 但本任务 ⛔ 不改 `goals/*.md`）；`git status --porcelain` 为空（真跑产物全被既有 gitignore 覆盖，未改 `.gitignore`）；`ls plugin/scripts/ | wc -l` 与 `git show develop:plugin/scripts/ | wc -l` 相等（未新增脚本）。

## DoD

- 载体这两个键是**派生量**：隔离三侧（carrier 声明 / coordinator run 文档 / 各 workspace 自己的 preview revision 文件）逐字段对账；换一次真跑（不同 `scaleSectionsPerWorkspace`）字段随之改变，只改声明一格而机制不动则判据红 —— 判读不恒真。
- 「失败隔离」是**被演练过**的，不是假设：至少一个 workspace 真的以失败态被**协调器**记录（`state` 非 `completed` + 具名 `reason`），且该 reason 不出现在任何健康 workspace 记录里、该 workspace 的载体不落进别家 root、`leakedCarriers` 由扫描得 0 而不是写死 0。
- 「preview 绑定唯一 snapshot」是**可复核**的：判据打开 `owner.root/.quay/reports/previews/<revisionId>.json` 逐字段核对，而不是信一个自报布尔；`ratio` 等于 `covered/eligible` 且七键闭合。
- **零第二实现**：`plugin/scripts/coldstart-warmup-carrier.ts` 仍是唯一生产者与唯一写入点（未新增脚本、未新增载体路径、未改 `.gitignore`），且没有把失败臂塞进 `warmup`/`scheduling` 已在用的那次 run 去污染 AC-994 / AC-1005 的判据。
- 每条实跑命令、退出码与 stdout/stderr 摘要都进 Evidence，而不是「应该会通过」。
- 本任务 ⛔ 不手工改仓根 `.quay/*`；仓根载体由**已装配**的 `coldstart-carrier-routine` 在合入后的下一 due 轮刷新（本任务不声称已刷新，也不改消费者）。

## Touches

- `plugin/scripts/coldstart-warmup-carrier.ts`
- `plugin/test/coldstart-warmup-carrier.test.mjs`
- `tasks/gap-ac1008-coldstart-carrier-isolation-and-preview-projection.md`
