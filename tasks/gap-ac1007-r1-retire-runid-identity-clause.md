---
id: gap-ac1007-r1-retire-runid-identity-clause
title: R1 落点：AC-1007 criterion 撤掉 validate runId == carrier.runId，保留
  namespace/intact/stale/witness
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-920
  actorKind: mcp
goal_ac: AC-1007
---
**type:** proposal

## Proposal

R1 裁定已记录在 `gap-ac1007-carrier-runid-vs-latest-ruling` 的 Evidence（人 2026-12-22「按你的建议处理」）。本任务执行落点：从 `goals/AC-1007-*.md` 的 criterion 删除 `if(V.runId!==d.runId)bad.push('validate runId != carrier.runId');` 这一句，保留 namespace 一致、`intact` 哈希、stale 保留与 witness；不新建 AC、不改 AC-1004/AC-1006/AC-991。依据：deterministic 轮 `rep-20261221T161101Z-dec332` `latestPromotion.moved=false` 仍重写载体，而模型轮 `rep-20261221T150526Z-9937f0` `moved=true`，该恒等式在稳态下由设计保证为假；当前 exit 0 是 16:27 晋升造成的偶然重合，`refreshIntervalMinutes=720` 的下一次 deterministic 轮会再红。

## AC

- [x] AC1｜criterion 已改：`grep -c "validate runId != carrier.runId" goals/AC-1007-*.md` = 0；同一 criterion 在当前树执行 ⇒ exit 0，stdout 仍含 namespace/refObjects/validator 三字段。
- [x] AC2｜其余半边未丢：criterion 仍含 `validate intact`、`freshness.state`、namespace/refObjects 断言，以及 witness `plugin/test/goal920-report-stale-namespace.test.mjs`；逐条贴 `grep -c` 读数。
- [x] AC3｜可证伪：把 carrier 的 `namespace.servedModel` 改一处 ⇒ 同 criterion exit 1；恢复后 exit 0。贴两臂 exit code。
- [x] AC4｜记录裁定与读数：任务体写 9937f0（moved:true）/ dec332（moved:false）两条 run.json 字段原文与 AC-1007 statusLog；⛔ 不改 AC-1007 的 status（保持 achieved），⛔ 不改其它 AC。

## DoD

真实落地 = goal store 读回的 AC-1007 criterion 真的不再断言 runId 恒等，且 namespace/intact/stale/witness 仍在、可被改坏打红。任务体里写「已删除」不算。

## Evidence（2026-12-22，worker gap-ac1007-r1）

**落点（store 读回，不是任务体自称）**：`quay goal get AC-1007 --json` → `status: achieved`（未改）、`kind: criterion`、`goal: GOAL-920`；criterion 文本 `hasRunIdIdentity=false`，同时 `hasIntact=true`、`hasFreshness=true`、`hasRefObjects=true`、`hasWitness=true`。`goals/` 目录 `grep` 上句三种写法（`V.runId` / `runId!==d.runId` / `runId != carrier.runId`）计数 = 0。删除已随 develop 历史提交 `8c191ca87`（2026-12-22T01:18:15+0800，`goals: AC-1007 field:criterion,expect`）落地；本任务这一轮的工作是**验证该落点并记录可复现读数**（AC1–AC4），故相对 develop 的提交差异只有本任务体。

**ADR-007 轴读数（本 worktree，非散文提及）**：
- L_G archguard: entitySccCount=0, directoryCycleCount=0（`plugin/scripts/archguard-runner.ts` 在 commitSha `594e067e8` 的 worktree 上真实 analyze 六个 scope，archguardVersion=0.1.45，evaluated=true，sourceFiles=650，entityCount=8093，verdict=pass；crossScope=`not-evaluated` —— plugin/scripts ↔ packages/*/src 的跨 scope 边结构上不在任何一次分析里，是未测不是测得 0）

**AC1**——把 goal record 的 criterion 逐字抽出，按 `acceptance-runner.ts` 的同一执行形态（`spawnSync(command,{cwd,shell:true})`）在**主检出**（生产 carrier 所在树，`/data/home/yale/work/quay`）执行：
- `grep -c "validate runId != carrier.runId" goals/AC-1007-*.md` = **0**；同一谓词对已知为真样本 `git show 13479055e:goals/AC-1007-*.md` = **1**（非零控制：0 不是谓词失效造成的）。
- 同 criterion 执行 **exit 0**，stdout = `{"namespace":{"servedModel":"v4.1flash","promptSchema":"quay-task-semantic-extract-prompt/v1","extractionContract":"quay-section-extraction/v1","canonicalizationVersion":"quay-section-canonicalization/v1"},"refObjects":0,"validator":"stale"}` —— namespace / refObjects / validator 三字段都在。
- 活体重跑（17:40:27Z carrier 被生产 routine 重写后，见 AC3 末条）：同一 criterion **exit 0**，stdout = `{"namespace":{"servedModel":"unassigned",...},"refObjects":27513,"validator":"stale"}`。
- 附注（不是通过项）：把同一 criterion 放在任务 worktree 里跑不能作为读数——carrier 被写死为 `.quay/report-goal-920.json`，而 `report validate` 按 `workspaceScopeFor(realpath(root))` 解析 citation；worktree 是另一路径 ⇒ 实测 exit 3 `freshness unknown — live store was not read` / 补齐快照后 exit 1 `12869 citation(s) do not resolve`。这是复制树的地址不匹配，不是判据红。

**AC2**——其余半边未丢（同一 goal 文件，count + 首个命中行）：
- `validate intact` = 1：`44: if(V.intact!==true)bad.push('validate intact='+JSON.stringify(V.intact)+' — the retained report no longer hashes to its reportId');`
- `freshness.state` = 5：`46: if(['current','stale','unknown'].indexOf(f.state)<0)bad.push('freshness.state='+...+' is not explicit');`、`47: if(f.state==='stale'&&!(n>0))...`、`48: if(f.state==='current'&&n>0)...`
- `refObjects` = 3：`23: let refObjects=0,unread=0;`、`30: refObjects++;`、`56: console.log(JSON.stringify({namespace:ns,refObjects:refObjects,...}))`
- `namespace` = 15：`13: const ns=(d.report||{}).namespace;`、`15: ...'carrier report.namespace absent — a report cannot be bound to one extraction namespace'`、`16: ...'carrier report.namespace.'+k+' missing/empty'`
- witness `plugin/test/goal920-report-stale-namespace.test.mjs` = 2（criterion 内 `51: const W='plugin/test/goal920-report-stale-namespace.test.mjs';`、`78:` expect 文本）；文件存在（24204 bytes），且 criterion 内 `node --test` witness 判定通过（否则 criterion 走不到 exit 0）。

**AC3**——可证伪，两臂 + 负控制：
- 负臂：把 carrier 的 `report.namespace.servedModel` 由 `"v4.1flash"` 改为 `"ac1007-r1-negative-arm"`（`diff` 只报 46 行一处）；同一 criterion **exit 1**，stderr = `UNMET: carrier namespace.servedModel="ac1007-r1-negative-arm" != report namespace.servedModel="v4.1flash"`。
- 恢复臂：同一执行路径指向与生产 carrier **字节相同**的副本 ⇒ **exit 0**，stdout 与 AC1 相同（该臂同时是负控制：exit 1 来自 servedModel，不来自重定向手法）。
- 两臂窗口内生产 carrier 未被本任务改：`.quay/report-goal-920.json` sha256 = `a2b20b91e68f49045285e79a27de9fbea76344aaaaba7dac56c0fab1f9399757`（两臂前后同读法，窗口约 17:37–17:39）。
- ⚠️ 窗口之后 2026-12-21T17:40:27Z，生产 routine 的 deterministic 轮 `rep-20261221T174022Z-1e449d` **自己重写了 carrier**（现 sha256 `df846b7320a5192a98fe96fe4688672fca93337cecc54afd8cf03e2f8e77352b`，generatedAt `2026-12-21T17:40:27.930Z`）——**不是本任务写的**，见下条「活体复现」。
- 手法与理由：criterion 写死 carrier 相对路径、validate 又按生产 realpath 解析 citation（见 AC1 附注），所以这一臂只能在生产路径求值，否则「改一个字段」与「换了一棵树」不可区分；实测用 `NODE_OPTIONS=--require=<只把该一个绝对路径的 fs 读重定向到单字段副本的 shim>`，生产字节零改动（窗口内 sha256 不变）。

**活体复现（2026-12-21T17:40:27Z，本任务运行期间的真实生产轮）**：
- `rep-20261221T174022Z-1e449d` 的 `latestPromotion` 原文 = `{ "moved": false, "reasons": [ "modelSynthesis.source=\"deterministic\" — only a real Claude map/reduce may hold the formal latest", "modelSynthesis.modelCalls=0 — zero launcher calls is a deterministic report", "modelSynthesis.servedModel=null — the launcher reported no served model", "usage.unavailable=true — an unmeasured run cannot be the formal latest", "usage.actual=null is not a finite number — no actual token reading exists" ] }`，它**仍然重写了** `.quay/report-goal-920.json` —— 正是 Proposal 预言的那个稳态。
- 此刻 `quay report validate --json` 读回 `runId = rep-20261221T150526Z-9937f0`（正式 latest），carrier `runId = rep-20261221T174022Z-1e449d` ⇒ **`runId_equal=false`**（同时 state=ok、evaluated=true、present=true、intact=true、freshness=stale）。被退休的 `V.runId!==d.runId` 在这份真实 steady-state 上就是假的：留着它，判据会长期红，与报告本身是否合格无关。
- 退休后同一 criterion 在这份**新的** carrier 上仍然 **exit 0**（`refObjects=27513`、`validator=stale`，见 AC1 活体重跑）：namespace 一致、intact、stale、witness 这半边仍在真实载体上被测到。

**AC4**——run.json 字段原文与 statusLog（只读，⛔ 均未改）：
- `rep-20261221T150526Z-9937f0`（`updatedAt: 2026-12-21T16:27:05.779Z`）：`"latestPromotion": { "moved": true, "reasons": [] }`
- `rep-20261221T161101Z-dec332`（`updatedAt: 2026-12-21T16:11:10.276Z`）：`"latestPromotion": { "moved": false, "reasons": [ "modelSynthesis.source=\"deterministic\" — only a real Claude map/reduce may hold the formal latest", "modelSynthesis.modelCalls=0 — zero launcher calls is a deterministic report", "modelSynthesis.servedModel=null — the launcher reported no served model", "usage.unavailable=true — an unmeasured run cannot be the formal latest", "usage.actual=null is not a finite number — no actual token reading exists" ] }`
- AC-1007 `statusLog` 原文：`- at: 2026-12-21T01:12:15.695Z` / `from: active` / `to: achieved` / `actor: goal-driver` / `reason: "I2: criterion pass"`。本任务不改 AC-1007 的 status（保持 achieved），不改 AC-1004/AC-1006/AC-991。

## Touches

- goals/AC-1007-goal-920-冻结后的旧报告必须保留并读为-stale-且一份报告只能使用单一完整-extraction-命名空间.md
- tasks/gap-ac1007-r1-retire-runid-identity-clause.md
