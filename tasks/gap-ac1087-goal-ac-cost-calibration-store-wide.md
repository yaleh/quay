---
id: gap-ac1087-goal-ac-cost-calibration-store-wide
title: AC-1087：goal AC 判据成本标定必须全店可持久读——400 行台账窗口令「被界杀死且未声明 timeoutMs」臂实测恒不可达（4 条
  AC 跨 GOAL-025/912/920 仍读绿），须建持久增量标定载体＋落 4 条声明＋窗口衰减反例
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-920
goal_ac: AC-1087
---
## Proposal

AC-1087（GOAL-920）要求：**任意 goal** 下，凡被闸门界杀死却未声明 `timeoutMs` 的 AC、或实测跑过自己界 60% 的 AC，都必须转红。本任务立案依据是 2026-12-27 在本检出实测的读数，不是转述：

- 台账规模：`.quay/gate-events.jsonl` = 308,931,479 字节；`gate:"goal"` 事件 973,651 条；带 `payload.durationMs` 的 AC **143** 个；有「被界杀死」事件（`verdict:"not-evaluated"` 且 reason 命中 `/timeout|SIGKILL|spawn/i`）的 AC **27** 个。
- AC-1087 记录自带的 criteria 取的是**台账 8MiB 尾 + 最近 400 条 goal 事件**。kill 事件在 goal 事件序列里的下标区间是 **375,530…969,668**，而 400 行窗口起点是 **973,251** ⇒ **落进窗口的 kill 事件 = 0**，该判据的 kill 臂结构上不可达。今天实跑得 `{"measured":138,"calibrated":true}` exit 0。
- 全量台账下臂①（killed ∧ 无 `timeoutMs`）确实有 **4** 条违反，且恰好分属三个**非 GOAL-918/927** 的 goal：AC-307（GOAL-025，1 次 kill，max 1253ms）、AC-927（GOAL-912，52 次，max 2048ms）、AC-930（GOAL-912，1 次，max 23338ms）、AC-1007（GOAL-920，1 次，max 14913ms）——四条 status 均为 `achieved`，均无 `timeoutMs`。臂②（实测 ≥60% 自界）今天 0 条。
- 第二个漂移：判据把默认界写成字面量 `60000`，而真实解析在 `packages/quay/src/domain/gate-run-options.ts`（`resolveAcceptanceTimeout`：record.timeoutMs > `QUAY_ACCEPTANCE_TIMEOUT_MS` > `DEFAULT_ACCEPTANCE_TIMEOUT_MS` = 60000）。两处字面量即硬规则 5b 的同族第二拷贝。
- 结论：AC-1087 今天的 exit 0 只说明「窗口内无违法」，不说明「全店有标定」；任何违法只要再积 400 条事件就退化成 pass —— 正是该 AC expect 明令禁止的「在 pass 与『未测量』之间静默摆动」。`tasks/` 里 `goal_ac: AC-1087` 零命中，无人认领。

<!-- dedup-ref -->
机制去重（步骤 2 / 2b）：同区域的既有任务均已完成且各自只覆盖**单条 AC / 单个 goal** —— `gap-ac1074-record-timeout-budget-never-declared`、`gap-ac1064-spawning-ac-undeclared-deadline` 都是 GOAL-927 域内的 record `timeoutMs` 声明；本任务要建的是**跨 goal 的全店标定读数**（新增持久载体 + 新检查器），机制不同。`task-granularity-advice.ts --touches` 对本文 Touches 返回 `peers: []`、`mentions: []`，无合并候选 ⇒ kept separate。

## Plan

1. **持久标定载体（derived state，gitignored）**：`.quay/goal-ac-cost-calibration.json`，形如
   `{schema, producedBy, ledgerBytesScanned, updatedAt, acs: {<AC-id>: {maxDurationMs, killCount, lastKillReason, declaredTimeoutMsAtKill, updatedAt}}}`。
   由既有写面在追加 gate 事件后**增量**更新：`packages/quay/src/core/goal-store-sweep.ts` 的两处 append 点（capability 拒绝路径写 `durationMs` 的那处、实测 `measuredMs` 那处）。单次成本 O(1)，与 309MB 台账大小无关；冷载体起手按**字节偏移续读**做一次可中断、可重入的全量 rebuild（⛔ 不是每轮重扫）。类型落在 `goal-store-types.ts`，`goal-store-ledger.ts` 作为台账派生读面的同族落点。
2. **全店检查器** `plugin/scripts/goal-ac-cost-calibration-check.ts`：扫 `goals/AC-*.md` 全部记录（**不按 `goal:` 过滤**，这是 AC 正文点名的「任意 goal」），界由 `resolveAcceptanceTimeout(record.timeoutMs)` 解析（⛔ 不写字面量 60000）。两条臂：①`killCount>0 ∧ 无 timeoutMs` ⇒ 红；②`maxDurationMs >= 0.6 × resolvedBound` ⇒ 红。载体缺席 / 不可解析 / `producedBy` 缺失 / 实测 AC 数为 0 ⇒ **exit 3 且 stderr 带 `CAUSE=`**，⛔ 绝不 exit 0（硬规则 3b）。输出 JSON：`{acRecords, measured, undeclaredKill, over60, bad:[...]}`。
3. **落 4 条声明**：按臂②的机械规则给 AC-307 / AC-927 / AC-930 / AC-1007 声明 `timeoutMs`（取该 AC 全量台账 `maxDurationMs` 的 ≥2 倍且 ≥60000 的整齐值），把测量基数写进提交。口径说明：这 4 条 kill 的 reason 是 spawn/SIGTERM 形状、不是真实成本超时 —— 本步只是把它们**被判定所依据的界显式声明出来**；kill 的成因不在本任务范围，⛔ 不得顺手改判据正文、改 status 或改 goal 归属。
4. **让 AC-1087 自己的判据读同一载体**：`goals/AC-1087-*.md` 的 criteria 把「8MiB 尾 + `slice(-400)`」换成读上述载体（两条臂的文字与阈值 60% / 无 timeoutMs 逐字保留，只换读数来源），经 goal 写面落地，并核 `git show develop:goals/...` 可取回。
5. **反例与衰减证明**：`plugin/test/goal-ac-cost-calibration-check.test.mjs` 五臂（正 / 衰减 / 负 / 未测量 / 臂②可假），其中衰减臂必须证明「同一条违法 + 500 条无关 pass 事件之后仍红」——这是对「静默摆动」的直接反证。新脚本按插件脚本登记面落地（capability-catalog 声明 + 任何 shipped-set ratchet 重锚）。

## AC

- [ ] 1. `node --experimental-strip-types plugin/scripts/goal-ac-cost-calibration-check.ts --root . --json` 在本检出 exit 0，输出 `measured >= 143`、`undeclaredKill: 0`、`over60: 0`、`acRecords >= 400`（证明扫全店而非子集）；贴命令与完整 JSON。
- [ ] 2. 正臂：fixture 工作区造 1 条无 `timeoutMs` 的 goal AC + 1 条 `gate:"goal" / verdict:"not-evaluated" / reason:"gate spawn error: spawn timeout after 75000ms (SIGKILL)"` 的 goal 事件 ⇒ 检查器 **exit 1** 且点名该 AC id；贴命令、exit code 与输出。
- [ ] 3. 衰减臂：在 AC2 的同一 fixture 上再追加 500 条无关 goal `pass` 事件后重跑 ⇒ **仍 exit 1 且仍点名同一 id**（窗口衰减不得把它读回 pass）；贴前后两次输出。
- [ ] 4. 负臂：AC2 的同一 fixture 给该 AC 声明 `timeoutMs: 100000` ⇒ 检查器 **exit 0**。
- [ ] 5. 未测量臂：删除/移走标定载体后重跑 ⇒ **exit 3** 且 stderr 含 `CAUSE=`（⛔ 不是 exit 0）；贴输出。
- [ ] 6. 臂②可假：fixture 里一条 `durationMs: 40000` 且无 `timeoutMs` 的 AC ⇒ **exit 1**（40000 ≥ 0.6×60000=36000）；同一记录加 `timeoutMs: 100000` ⇒ **exit 0**；两条读数都贴。
- [ ] 7. 默认界单源：`grep -cE '\b60000\b' plugin/scripts/goal-ac-cost-calibration-check.ts` = 0，且该文件确实 `import` 了 `packages/quay/src/domain/gate-run-options.ts` 的 `resolveAcceptanceTimeout`；贴 grep 计数与前 3 条命中。
- [ ] 8. 4 条记录已声明：`grep -H '^timeoutMs:' goals/AC-{307,927,930,1007}-*.md` 各命中 1 行，且每值 ≥ ceil(该 AC 全量台账 `maxDurationMs` / 0.6)；贴 4 行声明 + 4 个测量基数。
- [ ] 9. AC-1087 判据已换源：`grep -c 'slice(-400)' goals/AC-1087-*.md` = 0 且 `grep -c 'goal-ac-cost-calibration' goals/AC-1087-*.md` ≥ 1，两条臂的 60% / 无 timeoutMs 文字仍在；`git show develop:goals/AC-1087-*.md` 同样成立；贴两条 grep 与 `git show` 结果。
- [ ] 10. 载体由真实生产路径产出（⛔ 不是只由 fixture 注入）：（a）冷载体对**真实台账**做一次 rebuild 后 `.quay/goal-ac-cost-calibration.json` 存在、`measured >= 143`、`producedBy` 非空、`ledgerBytesScanned` > 0；（b）跑一轮真实 `node --experimental-strip-types plugin/scripts/goal-driver.ts --root . --once` 之后该载体的 `updatedAt` / `ledgerBytesScanned` 前进（增量生产器确实接在真实 append 路径上）；贴命令、前后两份载体读数。
- [ ] 11. 登记齐全：`bash plugin/scripts/capability-catalog.sh --json` exit 0，且其数组里存在 `{"file":"goal-ac-cost-calibration-check.ts","question":<非 null>}`；新测试文件被 `scripts/test.sh` 收进泳道（贴 `--for-task <本 task id>` 或全量运行里该测试的实际执行行）。

## DoD

- 检查器、载体增量生产路径、五臂测试三者同时存在，且第 10 条的读数来自**真实台账**跑过的 rebuild 与真实 `--once` 轮次（DIR-026 Reading A：载体由真实生产路径写出并被检查器读回；fixture 链必要不充分）。
- AC-1087 的判据在 store 端（`goals/AC-1087-*.md`）与 develop 上都读得到新来源，且两条臂的文字与阈值（60% 余量、无 `timeoutMs`）与原文逐字一致 —— **只换读数来源，不放宽判定**。
- 4 条被点名的 AC 各自 `timeoutMs` 已落盘并可 `git show develop:` 取回；`git diff` 里这 4 个文件只应出现新增的 `timeoutMs` 行（status、判据正文、goal 归属均未动）。
- 衰减臂（第 3 条）作为常驻测试存在：任何人把读数改回 bounded tail（窗口）或让载体停更，这条测试会红。
- 全量 `scripts/test.sh` 不因此变红；新脚本的 catalog 登记与 shipped-set ratchet 均已就位。

## Touches

- packages/quay/src/core/goal-store-sweep.ts
- packages/quay/src/core/goal-store-ledger.ts
- packages/quay/src/core/goal-store-types.ts
- plugin/scripts/goal-ac-cost-calibration-check.ts
- plugin/test/goal-ac-cost-calibration-check.test.mjs
- plugin/scripts/capability-catalog-declarations.json
- plugin/shipped-set-baseline.json
- goals/AC-307-产品层不再反向依赖上层-packages-plugin-或-experiments-的真实-import-边-0-由-i.md
- goals/AC-927-codex-mcp-从任意工作根连上-quay-spawn-initialize-校验.md
- goals/AC-930-codex-operator-契约不含生命周期权限-权限边界.md
- goals/AC-1007-goal-920-冻结后的旧报告必须保留并读为-stale-且一份报告只能使用单一完整-extraction-命名空间.md
- goals/AC-1087-每个-goal-ac-的判据成本都必须对它解析出的验收界标定-任意-goal-不只-goal-918-927-下-被闸门.md
- tasks/gap-ac1087-goal-ac-cost-calibration-store-wide.md
