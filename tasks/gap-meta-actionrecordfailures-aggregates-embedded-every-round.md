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
- [ ] 夹具（临时 root 下的 `.quay/action-record-scan.json`，含 2,617 条 aggregates）驱动**真实的轮记录装配路径**，断言写出的记录里 `actionRecordFailures` 字段占用 **< 4 KB**（修复前为 1,258,751 B），同一测试另一臂断言全量数组仍可经命名读取器取回 **≥2,617 条**。
- [ ] 变化检测不受损：同一 aggregates 输入下 `readingsDigest`（含 `readingsDigestPartsForActionFailures`）与修复前**逐字相同**；改动任一条 crossed 签名 ⇒ digest 必须变化（正/负两臂都断言）。
- [ ] 语义半切片仍可用：对同一夹具，切片读取返回的 `aggregates[0..99]` 签名序列与修复前 golden 逐字相同（⛔ 不是重新设计切片）。
- [ ] 负控制：把产出侧改回「整份嵌入」后重跑同一夹具，AC1 的 <4 KB 断言**变红**（证明预算在测量行为，不是自证）。
- [ ] `bash scripts/test.sh --for-task gap-meta-actionrecordfailures-aggregates-embedded-every-round --allow-thin` 绿；anti-drift Touches 无越界。

## Definition of Done
- [ ] 修复已落地 develop（`git merge-base --is-ancestor <fix-commit> develop` 为真），新增/修改的测试在 `plugin/test/` 下可独立复跑并全绿。
- [ ] 证据写进任务体 `## Evidence`：夹具的 before/after 字节读数（1,258,751 B → <4 KB）、digest 两臂读数、切片 golden 对比，附负控制的第一个失败断言。
- [ ] 任务体 `## 已知残留`：若选方案 2，写明跨 retention 归档边界的引用解析（或说明为何改用缓存载体作真源）；若选方案 1，写明 `.quay/action-record-scan.json` 缺失/过期时的三态行为（⛔ 不得把「读不到」与「没有越阈项」同形）。

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/test/meta-driver.test.mjs`
- `tasks/gap-meta-actionrecordfailures-aggregates-embedded-every-round.md`