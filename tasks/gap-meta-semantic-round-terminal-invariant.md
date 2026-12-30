---
id: gap-meta-semantic-round-terminal-invariant
title: Every semantic doc→develop round records exactly one terminal outcome —
  guaranteed by structure (debounce + throw paths), carrier window measured not
  truncated
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1115
---
## Proposal

**判据现状（AC-1115 为红，且没有任务承载它）**：`.quay/doc-develop-sync.jsonl` 最后 200 行里
`doc-develop-sync-semantic`（begin）21 条，而五个终局名（`…-semantic-resolved` / `…-semantic-take-develop-refused` /
`…-semantic-take-develop-failed` / `…-semantic-align-failed` / `…-semantic-ff-failed`）合计只有 6 条
（resolved 4 + refused 2）⇒ 15 轮进入了语义兜底却没有结局落痕。读数采于 2026-12-30T16:24:48Z：窗口首行
ts=2026-12-30T06:21:36Z、末行 ts=2026-12-30T16:24:48Z，载体共 22764 行。这正是硬规则 3b 的形态——
`syncHealth.lastDocToDevelop="ok"` 与 `ongoingTakeDevelopRefusal="none"` 让整份读数看起来健康，而「进过、没出来」
的轮次与「仍在飞行」在载体上完全同形，结局无法归属。

**两类成因**。其一（机制已知）：`refuseTakeDevelop`（`plugin/scripts/driver-filters.ts:1246`）按 reason+offendingPaths
消抖，同一成因的拒绝不再落痕 ⇒ 该轮只有 begin、没有终局。其二（机制性的、尚无任务点名）：`semanticSyncDocToDevelop`
（`:1360`）在 begin 之后有多条路径——`collectStatusAlignments` / `applyStatusAlignments` / `ffPushToDevelop` / 归档写入都可能
throw，且每个 `return` 前各自手写一行终局 ⇒ 终局靠「每条 return 前记得写一行」保证，而不是靠结构保证。
另注：`doc-develop-sync-semantic-conflict` 是**中间事件**，不在判据的五终局集合内——一轮若停在 conflict 而没有走到
`takeDevelopDiscardingDoc` 的结局，判据仍算它未终局。

**本任务做什么（AC-1115 的承载者）**：
1. **结构保证**：一个 round 恰好一条终局，由 try/finally + 「终局已写」标志保证（取值必须是五个终局名之一），
   使消抖路径与 throw 路径都不再留下裸 begin；**消抖本身保留**（它压的是同因重复落痕的洪泛，不是这一轮的结局），
   两件事必须同时成立。
2. **判据级回归测试**（`plugin/test/driver-filters.test.mjs`）：用真实导出的 `semanticSyncDocToDevelop` 驱动夹具 git root，
   覆盖三条序列——(a) 连续两次同因 take-develop 拒绝、(b) merge 冲突 → `takeDevelopDiscardingDoc`、(c) begin 之后抛异常；
   断言夹具载体逐轮配对：每条 begin 在其后、下一条 begin 之前有且仅有一条五终局之一，窗口尾部最多一条 in-flight begin。
3. **反臂**：同一条计数谓词对一段含未配对 begin 的窗口必须报红——只有正臂的测试是回声，不是测量（硬规则 4 推论三）。
4. **生产载体读数 + 滚动算术**：记录判据在生产载体上的逐字输出（本轮：exit 1 / begins=21 / terminals=6），并算出转绿
   还差多少新记录——把平衡的 begin+terminal 成对追加到当前 200 行窗口的副本上，**第一个通过的前缀 = 83 对 = 166 条新记录**
   （窗口最尾的未配对 begin 在下标 168，前面 166 条记录都必须滚出窗口）。判据本身何时转绿由上层的 `goal_gate AC-1115`
   独立判定，不由本任务代判。

**⛔ 不可越的线**：⛔ 不得截断、轮转、重写 `.quay/doc-develop-sync.jsonl`，也不得把它挪出判据的读取路径来催绿。判据读的是
历史，历史只能被新记录挤出窗口；载体行数必须单调不减，前后 `wc -l` 读数要留在提交说明里。

<!-- dedup-ref --> 同机制的已立案任务 `gap-meta-refusetakedevelop`（status: ready）只覆盖「消抖吞掉终局」这一处，且不带
`goal_ac`，所以 AC-1115 仍然没有承载者。本任务与它分开立案：它给的是单点单测，本任务要的是判据级不变式（五终局闭集 +
throw 路径 + 反臂 + 生产滚动读数）；若它先落地，本任务只做差额（判据级测试 + 反臂 + 读数），⛔ 不重写它的修复。

## AC

- [x] AC1 判据级测试三条序列全绿：`node --test --test-reporter=tap plugin/test/driver-filters.test.mjs > /tmp/df-round-invariant.tap 2>&1; s=$?; test $s -eq 0 && test "$(grep -cE '^ok [0-9]+ - every semantic begin records exactly one terminal' /tmp/df-round-invariant.tap)" -eq 3` ⇒ exit 0，且 TAP 里恰好 3 条以 `every semantic begin records exactly one terminal` 开头的 `ok`（对应 debounced refusal / merge conflict take-develop / throw between begin and terminal）。
- [x] AC2 反臂（判据能取假）：`node --test --test-name-pattern="unpaired begin is reported as unterminated" plugin/test/driver-filters.test.mjs` exit 0，该用例断言同一条计数谓词对含未配对 begin 的窗口报 `begins !== terminals`——正臂单独通过不算测量。
- [x] AC3 生产载体读数已落痕：`node -e '<judge verbatim>' > .quay/ac1115-reading.txt 2>&1; grep -qE 'UNMET|"begins"|deficit=' .quay/ac1115-reading.txt`（judge 逐字取 `goal_get AC-1115` 的 `criterion` 字段，⛔ 不在此处复制），且文件里记下 `wc -l .quay/doc-develop-sync.jsonl` 与「本窗口 deficit ≤ 15」的独立核算。
- [x] AC4 载体未被截断/轮转：`test "$(wc -l < .quay/doc-develop-sync.jsonl)" -ge 22764`（22764 = 2026-12-30T16:24:48Z 立案时的行数，只许增不许减）。

## DoD

- [x] 上述 AC 实跑通过；且 AC1 的三个用例在把修复改坏时会红（负控制：去掉结构化的终局落痕后重跑 AC1 命令，`ok` 数 < 3，读数贴进提交说明）——只跑绿不证明能红。
- [x] 真实落地：`semanticSyncDocToDevelop` 的 begin↔终局配对由代码结构保证，同时消抖仍生效（同因重复拒绝不会逐 tick 重发同一条记录）；二者同时成立才算落地，只满足一半不算。
- [x] 载体完整性：`.quay/doc-develop-sync.jsonl` 未被截断/轮转/改写，前后 `wc -l` 读数（基线 22764）写进提交说明。
- [ ] 修复在任务分支上有提交并由 fan-in 推进（该条以 fan-in 的外部事件为准，本任务定义接受它保持未勾）（待外部）。
- [ ] 判据 `goal_gate AC-1115` 在载体窗口滚过 166 条新记录后自行 exit 0；本条由 AC-1115 自己的门判定、不并入本任务的完成条件，滚过之后若仍红 ⇒ 修复不足，重开本任务并贴当时判据输出（待外部）。

## Touches

- `plugin/scripts/driver-filters.ts`
- `plugin/test/driver-filters.test.mjs`
- `plugin/scripts/meta-mechanism-eco-readings.ts`
- `.quay/ac1115-reading.txt`
- `.quay/ac1115-evidence/run-judge.ts`
- `tasks/gap-meta-semantic-round-terminal-invariant.md`

## Landing Notes

- 结构保证：五终局闭集 `SEMANTIC_TERMINAL_EVENTS` + 唯一写入口 `endSemanticRound`（闭集校验 + 每轮恰好一条），
  `semanticSyncDocToDevelop` 的 try/finally 兜底覆盖 throw 路径并按【抛在哪一步】选终局名。
- 消抖保留、结局不吞：首条完整拒绝记录，其后每轮写一条紧凑 `debounced:true` 终局（保留 reason + offendingPaths，
  下一轮消抖判据仍命中）。
- 与 develop 侧先落地的 `gap-meta-refusetakedevelop` 合并：它的第六个事件名 `…-take-develop-refused-debounced`
  对 AC-1115 不可见，已并入闭集里的 `…-take-develop-refused`（`debounced: true` 区分形态）。
- 生产读数（`.quay/ac1115-reading.txt`）：judge_exit=1、window=200、begins=21、terminals=6、deficit=15；
  载体 22770 行（基线 22764，只增不减）。
- 负控制：把消抖路径改成「什么都不写」并关掉 finally 兜底后重跑 AC1，`ok` 数 = 1（< 3）。

该轴仍暗,理由:本次改动是 driver-filters.ts 内部终局闭合（无新增模块边界/包依赖），worktree 无 archguard 索引，读不出 L_D/L_G 数值。
