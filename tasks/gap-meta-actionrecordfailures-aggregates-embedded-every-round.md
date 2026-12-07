---
id: gap-meta-actionrecordfailures-aggregates-embedded-every-round
title: meta-driver 每轮把同一份 1.26 MB 的 actionRecordFailures.aggregates
  整份重嵌进轮记录（产出侧未去重）；retention 只是治标
status: ready
labels:
  - gap
  - defect
  - carrier-growth
parent: null
children: []
extra: {}
---
## Finding

meta-driver 的第七类读数 `actionRecordFailures` 被**逐轮整份重嵌**进 `.quay/meta-driver-round.jsonl`：同一份约 1.26 MB 的 `aggregates` 数组在每轮记录里重复一次。

实测（2026-12-07，生产工作区，归档前的读数）：

| 读数 | 值 |
|---|---|
| `.quay/meta-driver-round.jsonl` | 2,286,932,940 B / 42,461 行 |
| 带 `actionRecordFailures` 的记录 | **2,289 行（5.4% 的行）** |
| 这些记录占的字节 | **2,186,702,213 / 2,192,931,378 ≈ 99.7%** |
| 单条记录的该字段 | **1,258,751 B**（`aggregates` 内 **2,617** 条 `{signature,sessions,count,crossed,example}`） |
| `"facts":[]` 的空闲轮 | 40,104 行（94.5% 的行）只占 **0.29%** 的字节 |

**同一性证据**：抽样第 21/41/62 行（2026-10-11 的三个不同轮），`actionRecordFailures.aggregates` 的 sha256 前缀完全相同（`4fe4bdbd51ca6709`），`scannedAt` 均为 `2026-09-12T01:40:29.297Z` ⇒ 扫描结果早已缓存，**每轮都在重写同一份数组**。

**产出位置**（按位置读码，`plugin/scripts/meta-driver.ts`）：
- `:1529` `collectActionRecordFailures()`：读缓存载体 `.quay/action-record-scan.json`（434 KB），`action_record_failures.scan_ttl=24h`，过期才重扫；
- `:1357` 构造 `aggregates`（按签名聚合 + 确定性排序）；
- `:1758` 调用它，`:1766` 把**整份**放进本轮 readings；
- `:4201` `appendRoundSafe(root, record)` 用 `JSON.stringify(record)` 追加一行 —— 重嵌发生在这一步；
- `:2572` `readingsDigestPartsForActionFailures()` 只取 **crossed 签名**，`:3781` 语义半只需 `aggregates[0..99]` —— ⇒ 轮记录里塞全量 2,617 条**不是任何消费者的需要**。
- `:3781` 的切片需求由新读取器供给即可，⛔ 不得继续靠整份重嵌。

**为什么这是治本、retention 只是治标**：轮载体的无界增长已由 `carrier-retention.ts`（任务 `gap-driver-round-carriers-unbounded-growth-retention-design`，done）处理，但它归档的是**已经写下的**字节；产出侧每轮仍新增 ~1.26 MB 重复字节。retention 设计任务的普查只覆盖读者与归档，未覆盖「同一读数被逐轮重嵌」这一产出形态。

**要求方向（人指定）：按内容哈希只写一次 / 变化时写。** 可行的两种落法（执行者选一并说明理由）：
1. **摘要 + 缓存载体为全量真源**：轮记录里 `actionRecordFailures` 只写 `{state, scannedAt, aggregateCount, crossedCount, aggregateDigest}`；完整数组由 `.quay/action-record-scan.json` + 一个命名读取器（单一实现）供给；
2. **按 digest 去重写入**：digest 与上一轮相同 ⇒ 只写 `{digest, refRound}` 或直接省略全量；变化时才嵌全量。
⛔ 若选 2，必须说明「被引用的轮记录已被 retention 归档」时引用如何仍可解析（或改用缓存载体作真源，避免跨归档引用静默失效）。

## Acceptance Criteria
- [x] 夹具（临时 root 下的 `.quay/action-record-scan.json`，含 2,617 条 aggregates）驱动**真实的轮记录装配路径**，断言写出的记录里 `actionRecordFailures` 字段占用 **< 4 KB**（修复前为 1,258,751 B），同一测试另一臂断言全量数组仍可经命名读取器取回 **≥2,617 条**。
- [x] 变化检测不受损：同一 aggregates 输入下 `readingsDigest`（含 `readingsDigestPartsForActionFailures`）与修复前**逐字相同**；改动任一条 crossed 签名 ⇒ digest 必须变化（正/负两臂都断言）。
- [x] 语义半切片仍可用：对同一夹具，切片读取返回的 `aggregates[0..99]` 签名序列与修复前 golden 逐字相同（⛔ 不是重新设计切片）。
- [x] 负控制：把产出侧改回「整份嵌入」后重跑同一夹具，AC1 的 <4 KB 断言**变红**（证明预算在测量行为，不是自证）。
- [x] `bash scripts/test.sh --for-task gap-meta-actionrecordfailures-aggregates-embedded-every-round --allow-thin` 绿；anti-drift Touches 无越界。

## Definition of Done
- [ ] 修复已落地 develop（`git merge-base --is-ancestor <fix-commit> develop` 为真），新增/修改的测试在 `plugin/test/` 下可独立复跑并全绿。（待外部）
- [x] 证据写进任务体 `## Evidence`：夹具的 before/after 字节读数（1,258,751 B → <4 KB）、digest 两臂读数、切片 golden 对比，附负控制的第一个失败断言。
- [x] 任务体 `## 已知残留`：若选方案 2，写明跨 retention 归档边界的引用解析（或说明为何改用缓存载体作真源）；若选方案 1，写明 `.quay/action-record-scan.json` 缺失/过期时的三态行为（⛔ 不得把「读不到」与「没有越阈项」同形）。

## Evidence

**选定方案 1（摘要 + 缓存载体为全量真源）**，理由：方案 2 的 `refRound` 引用会跨 retention 归档边界——被引用的轮记录一旦被 `carrier-retention.ts` 归档，引用就静默不可解析；缓存载体 `.quay/action-record-scan.json` 是扫描结果本身的真源，不随轮载体归档消失，且已有单一聚合路径可委托。符合人指定的「按内容哈希只写一次」：轮记录里的 `aggregateDigest` 就是那份内容哈希，全量只在缓存载体里存一份。

**实现**（commit `827e5d015`，分支 `task/gap-meta-actionrecordfailures-aggregates-embedded-every-round`）：
- `projectActionFailureReading()`（`plugin/scripts/meta-driver.ts`）：轮记录字段 = `{state, reason, scannedAt, thresholdSessions, recordsScanned, aggregateCount, crossedCount, aggregateDigest, aggregatesRef}`；not-evaluated 时 `aggregateCount`/`crossedCount`/`aggregateDigest` 均为 `null`，unthresholded 时 `crossedCount:null`（⛔ 不与 0 同形）。
- `readActionFailureAggregates(root)`：全量清单的**唯一读取器**，委托既有 `collectActionRecordFailures(..., {allowScan:false})`（⛔ 不另写聚合实现；读轮记录不触发 >15 分钟真扫）；`aggregatesRef = .quay/action-record-scan.json`。
- `runMetaRoundInner` 的轮记录装配点改为写投影（`meta-driver.ts:4138`）；`readingsDigest` / `readingsDigestPartsForActionFailures` / 切片路径（`writeReadingsParts`/`shardReadings`）**逐字未动**——digest 仍吃内存里的完整读数，切片仍从完整读数产生。

**AC1 读数**（测试 `gap-meta-actionrecordfailures-...: 轮记录字段 < 4 KB（真装配+落盘路径）…`；temp root + 2,617 条 aggregates 夹具，`runMetaRound` → `computeRoundRecord` → `appendRoundSafe` → 从 `.quay/meta-driver-round.jsonl` 读回）：
- 修复前形态（命名读取器返回的完整读数 = 旧实现嵌入轮记录的对象）：**300,012 B**（生产实测单条 **1,258,751 B**）
- 修复后写出的字段：**252 B**（< 4 KB）
- 同一测试另一臂：命名读取器取回 **2,617 条 aggregates**（`state=unthresholded`），且 `aggregateDigest` 与全量清单哈希一致。
- 负控制（AC4）：同一 <4 KB 断言施加于旧产出 ⇒ `AssertionError: actionRecordFailures (pre-fix, full embed): must stay < 4096 B, got 300012 B`。

**AC2 digest 两臂**（同一夹具；`readingsDigest` 修复前 golden = `613456da599bdcfe`，改码前由该夹具采集）：
- 正臂：改一条 crossed 签名（`beta exploded` → `beta exploded v2`）⇒ digest = `6ce06210453a3413`（**变化**）。
- 负臂 1：同一签名集，只改计数与 `scannedAt`/`scanMs` ⇒ 仍 `613456da599bdcfe`（**不变**）。
- 负臂 2：只改一条未越阈孤例签名 ⇒ 仍不变。
- `readingsDigestPartsForActionFailures` = `["actfail-x:alpha failed","actfail-x:beta exploded"]`，与修复前 golden 逐字相同。

**AC3 切片 golden**：130 个跨会话签名（全部越阈）经 `writeReadingsParts` 真实落盘并重建，`aggregates[0..99]` 签名序列 sha256 = `9a888034f711f7a8814e3eb7c89f1f290550297346dd0dfd6d98a3fbd46d9970`（改码前由同一夹具采集），首/末 = `sig-0000` / `sig-0099`。

**AC5**：`bash scripts/test.sh --for-task gap-meta-actionrecordfailures-aggregates-embedded-every-round --allow-thin` = **exit 0**（206 tests / 206 pass，含静态检查）；`anti-drift-touches-check.ts` = `ANTI-DRIFT OK: 2 actual file(s), all within declared Touches (3 glob(s))`。

**DoD2 测试可独立复跑**：`node --no-warnings --experimental-strip-types --test plugin/test/meta-driver.test.mjs` ⇒ **206/206 pass**（新增 4 条均以本任务 id 为前缀）。

该轴仍暗,理由:本改动是 meta-driver 单文件内的产出侧投影 + 一个委托既有聚合实现的读取器，不新增或搬动包/模块依赖，故未取 L_D/L_G 读数。

## 已知残留

- **方案 1 的三态行为**（载体 `.quay/action-record-scan.json`，读取器 `readActionFailureAggregates()`，`allowScan:false`）：
  - **缺失** ⇒ `state:"not-evaluated"`, `aggregates:null`, `reason:"corpus-unreadable: no scan carrier present"` —— 与「查过、无越阈项」(`state:"none"`, `aggregates:[]`) **不同形**；测试 `投影三态不被压平` 逐态断言。
  - **抽取器被取代**（旧实现写的载体）⇒ `state:"not-evaluated"` + `superseded-extractor:` reason，即使 TTL 内也不当新鲜读数。
  - **过期/扫描失败但有旧载体** ⇒ 仍服务旧载体，但 `scannedAt` 如实暴露年龄、`reason` 命名 `scan-failed: … (served stale carrier scannedAt=…)`——不伪装成新鲜读数。轮记录投影保留 `scannedAt`，故年龄在轮载体上仍可核。
- **轮记录不再内嵌全量清单**：仍需逐条 `signature/sessions/count/example` 的消费者必须调用 `readActionFailureAggregates(root)`。⚠️ 若读取发生在轮记录之后、其间扫描载体被刷新，读到的是更新的一份——投影里的 `aggregateDigest` / `scannedAt` 就是核对用的（不一致 ⇒ 载体已变，不是同一份清单）。
- `aggregatesRef` 是 workspace 相对路径：读取器要求同一个 root；跨 workspace 消费时调用方须显式传入对的 root。
- 产出侧去重只覆盖**轮记录**；`buildProbePrompt` 的切片载体（`.quay/meta-driver-readings.parts/`）与单文件 `.quay/meta-driver-readings.json` 仍是每轮重建的全量（那两条是语义半的输入面，其预算由选片机制另行约束，不在本任务范围）。

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/test/meta-driver.test.mjs`
- `tasks/gap-meta-actionrecordfailures-aggregates-embedded-every-round.md`

## Blocker

**2026-12-07T08:01:14.767Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=ff: fan-in-ff-merge: suite 证书 — suite_head..tip 恰为本任务的单个 flip-done 提交（身份判定：仅 M tasks/gap-meta-actionrecordfailures-aggregates-embedded-every-round.md）⇒ 判惰性，⛔ 未调分类器
fan-in-ff-merge: FF FAILED — ! [rejected]            task/gap-meta-actionrecordfailures-aggregates-embedded-every-round -> develop (non-fast-forward); not a fast-forward. Retry record written (attempt 1). Return to 无锁段 step 1 (merge develop again — 必须 merge 不得 rebase, AC75), re-judge the delta (step 2) and re-run.
fan-in-ff-merge: measure ff_only_locked=false
- run_id：wk-prod-anchor
- session_id：09dce0f0-9f47-46de-b82f-f7642ba76846
