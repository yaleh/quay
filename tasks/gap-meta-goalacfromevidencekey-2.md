---
id: gap-meta-goalacfromevidencekey-2
title: autoDrive 只引整个 `divergences` 数组时 goal_ac 落空：在办的 AC 再次读成没有 owner
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1001
---
## Finding
goalAcFromEvidenceKey short-circuits on parts.length<2, so an autoDrive whose evidenceKey is the bare AC-keyed array name ("divergences") files with no goal_ac — work queued for AC-994 is invisible to the AC→task ownership reading and its handler reports absent.

本轮读数（divergences.1.reason）= `"acceptance failed (exit 1) — gap-meta-coldstart-warmup-carrier-2.md names active AC-994 but declares no goal_ac"`，采于 2026-12-19T15:39:37Z，由 meta-driver 机械采集。
⚠️ 机制词 `goalAcFromEvidenceKey` 命中【已完成】任务：gap-meta-createautodrivetask.md[done]、gap-meta-goalacfromevidencekey.md[done]、gap-meta-resolveevidence.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## Acceptance Criteria
- [x] `node --test plugin/test/meta-driver-autodrive-goal-ac.test.mjs && node -e "const cp=require('child_process');const c=JSON.parse(cp.execFileSync(process.execPath,['--experimental-strip-types','packages/quay/bin/quay.ts','goal','show','AC-1001','--json','--root','.'],{encoding:'utf8'})).criterion;if(typeof c!=='string'||!c.trim()){console.error('AC-1001 criterion unreadable');process.exit(3)}const r=cp.spawnSync('bash',['-c',c],{encoding:'utf8',stdio:['ignore','pipe','pipe']});process.stdout.write(r.stdout||'');process.stderr.write(r.stderr||'');process.exit(r.status===0?0:1)"` ⇒ The bare-array evidenceKey case lands goal_ac from the unique AC id named in the item title (0 or >=2 distinct ids still yield null, never a guess), the already-queued task gap-meta-coldstart-warmup-carrier-2 is backfilled, and AC-1001's repo-wide invariant reads zero unlinked queued tasks.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence

**实现落点**：`plugin/scripts/meta-driver.ts` 的 `goalAcFromEvidenceKey` 新增**第三种点名方式**——裸数组名（`divergences` / `criteria`）。key 本身不点名 AC，AC id 只能从**条目标题**里取；新增 `distinctAcIdsInText()` 去重后**恰好一条**才写，0 条或 ≥2 条不同 id ⇒ `null`（⛔ 不猜：写错了是把任务挂到别人的 AC 上，比不写更坏）。非 AC-keyed 的裸名（`metaRecords` / `syncHealth`）仍 `null`。`createAutoDriveTask` 把 `item.title` 一并传给投影，⛔ 不在调用方另写一份「标题里找 AC」的解析。

**为什么是修既有机制、不是新造并行机制（DoD 2）**：证据闸 `resolveEvidence` **本来就**承认裸数组名（`evidenceKeySegments('divergences')` ⇒ 一段 ⇒ 返回整个数组），只有 `goal_ac` 投影不认——与 gap-meta-goalacfromevidencekey（位置型 key）**同一条裂缝的下一个形态**。修的是同一个函数，未新增任何协议。

**AC1 · 判据实跑（本 worktree，2026-12-20）**
- `node --test plugin/test/meta-driver-autodrive-goal-ac.test.mjs` ⇒ **9/9 pass**（新增 3 条：派生三态、裸名落地臂、≥2 条取假臂）。
- 新增臂覆盖：`divergences` + 标题 `修复 AC-964 …` ⇒ `AC-964`；`criteria` 裸名同路径；标题重复同一 id 去重后仍唯一 ⇒ 可写；标题不点名 / 无标题 / 标题点名 ≥2 条不同 id ⇒ `null`；`metaRecords` / `syncHealth` / 空 key ⇒ `null`。
- 落地臂走**真实** `quay-native task create`（`QUAY_NATIVE_TASKS_DIR` 指向临时 workspace）⇒ 落盘任务 frontmatter 带 `goal_ac: AC-964`，且下一轮 `collectGoalAcTasks` 读到该链接、`handlerKindFor` 把处理者升级为 `worker`（⛔ 不再 `absent`）。
- 取假臂：标题点名 `AC-964 与 AC-982` ⇒ 落盘任务**不带** `goal_ac`，且不出现在 AC→任务链接读数里。

**DoD1 · 判据能取假（负控制实测）**：把裸名分支改成 `return null;` 后重跑——`AC1(裸数组名)` 与 `AC1(裸数组名 落地臂)` 双双变红（`actual: null, expected: 'AC-964'` / `frontmatter` 无 `goal_ac`），恢复实现后重跑 3/3 绿。

**AC1 · 既有队列任务回填 + 仓库级不变式**
- `tasks/gap-meta-coldstart-warmup-carrier-2.md`：**已带** `goal_ac: AC-994`（本轮之前已回填，且已 done）⇒ 该子句成立，无需再改。
- AC-1001 判据（`quay goal show AC-1001 --json` 取出后 `bash -c` 实跑）⇒ 回填前唯一命中 `gap-meta-coldstart-carrier-standby-routine-missing.md names active AC-994 but declares no goal_ac`（exit 1）；经 ABI 写入 `goal_ac: AC-994` 后 **exit 0**，`{"activeAcs":N,"unlinkedQueued":0}`。

**ADR-007 暗轴读数（改动后在本 worktree 实测，两条都 exit 0）**
- L_D import-graph-check: valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0 gateLayerViolations=0 retiredShimHits=0
- L_G archguard-runner: scopes=6 entitySccCount=0 directoryCycleCount=0

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/test/meta-driver-autodrive-goal-ac.test.mjs`
- `tasks/gap-meta-coldstart-warmup-carrier-2.md`
- `tasks/gap-meta-coldstart-carrier-standby-routine-missing.md`
- `tasks/gap-meta-goalacfromevidencekey-2.md`
