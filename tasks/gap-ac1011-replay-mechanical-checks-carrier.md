---
id: gap-ac1011-replay-mechanical-checks-carrier
title: AC-1011 证据载体：四份既有 replay/lock 测试的 13 个具名 subtest 在生产根 exit
  0，并补记缺失/红/文件缺席三臂与依赖前提（criterion 已绿，缺的是带 goal_ac 的任务与可失败证据）
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-920
goal_ac: AC-1011
---
## Proposal

**去重与粒度（先做，不留悬案）**

- 机制词去重：`grep -rl 'AC-1011' tasks/` ⇒ 0；`grep -rlE '^goal_ac: *AC-1011' tasks/` ⇒ 0（含 `needs-human`）⇒ 无任何任务声明同一 AC；本任务顶层 `goal_ac: AC-1011`。
- 同 AC 的旧提案 `gap-goal920-exit-condition4-replay-mechanical-checks-uncovered` 已是 `superseded`：它要求新造 7-clause checker `plugin/scripts/report-replay-check.ts`，被用户 2026-12-20 驳回，AC-1011 改为编排四个既有测试。本任务 ⛔ 不新造 checker、⛔ 不改四份测试、⛔ 不改 `goals/AC-1011-*.md`、⛔ 不翻任何 GOAL/AC 状态。
- 机制近邻（不是重复）：`grep -rlE 'quay-report-incremental|quay-semantic-store-replay|quay-report-claude-map-reduce-replay|task-semantic-routine-locks' tasks/*.md` ⇒ 8 个任务，全部是**产出**这些测试/语义层的实现者（`gap-quay-full-history-report-generation`、`gap-quay-semantic-section-contract-cache`、`gap-quay-partial-report-during-warmup`、`gap-quay-task-semantic-maintenance-routine`、`gap-meta-report-layout`、`gap-ac1009-report-run-recovery-production-carrier`、`gap-goal920-exit-condition2-stale-retention-namespace-mixing-uncovered`、`gap-goal920-exit-condition4-replay-mechanical-checks-uncovered`）。本任务的交付物是**读这四份文件在 HEAD 上「13 个具名 subtest 在场且全绿」的读数**，不产出测试、不改生产者。
- 粒度：本任务 Touches 只有自身任务体（交付物是证据，不是代码），`task-granularity-advice.ts --touches tasks/gap-ac1011-replay-mechanical-checks-carrier.md --json` ⇒ `peers: []`（输入只有 `tasks/` 路径，instrument 按非实质路径排除）。**separate：无 peer 可合。**

**缺口读数（2026-12-20 本轮实测，逐字）**

1. **criterion 在生产根已绿**：从 `goals/AC-1011-…md` 的 `criterion:` 块原样执行 ⇒ `{"files":4,"checks":13}` / exit 0（`real 0m1.571s`）。`.quay/gate-events.jsonl` 里 `item_id:"AC-1011", gate:"goal"` 的 `verdict:"pass"` 至少 5 次（03:22:32 / 03:28:54 / 03:38:09 / 03:48:44 / 03:54:50 UTC，`actor:"goal-cli"`，`evaluationRoot:"/data/home/yale/work/quay"`）。
2. **但 goal 的 `gap` 判据是链接、不是 criterion**：`computeGoalGaps` 的 `state:"gap"` ⇔ `taskFacts.filter(t => t.goalAc === "AC-1011").length === 0` ⇒ `acCarrierGate` 对零链接的 post-rule AC 给 `unlinked-postrule`，`active → achieved` 永不发生、每轮重派 gap-filer。`.quay/goal-filing.jsonl` 里 `{"ac":"AC-1011","state":"not-filed","reason":"no-task"}`（`at:"2026-12-20T04:07:23.956Z"`）就是上一轮 gap-filer 交回的读数。
3. **⇒ 缺口不是「再跑一次判据」也不是改 criterion，而是让一条任务带 `goal_ac: AC-1011`，并把这条已绿的读数变成可复现、可失败的证据。** 今日真正**没有**任何载体记录的是下面 ②③④：失败形态三臂与运行前提（本轮我在一次性目录里干跑取得，见下）。

**失败形态三臂（`git archive HEAD plugin packages | tar -x` 到一次性临时目录，链 `node_modules`，同一 criterion 原文）**

```
臂 A 前缀改名：sed 's/test("C2 the tombstone SURVIVES index deletion/test("C2 the tombstone is GONE index deletion/' plugin/test/quay-semantic-store-replay.test.mjs
  ⇒ UNMET: missing mechanical subtest: C2 the tombstone SURVIVES        exit=1
臂 B 文件缺席：mv plugin/test/quay-report-claude-map-reduce-replay.test.mjs /tmp/
  ⇒ NOT-EVALUATED: replay test absent: plugin/test/quay-report-claude-map-reduce-replay.test.mjs   exit=3
臂 C 测试红：在 task-semantic-routine-locks.test.mjs 首个 assert 前插 assert.equal(1,2)
  ⇒ UNMET: replay tests red (exit 1)                                    exit=1
还原后：{"files":4,"checks":13}                                          exit=0
```

**⚠️ 一个必须一起写进证据的语义边界（不是缺陷，是 `out.indexOf('# Subtest: '+name)` 的前缀匹配）**：只改名字**后缀**（`C2 the tombstone SURVIVES index deletion…` → `… SURVIVES-LATER index deletion…`）criterion 仍 exit 0——「在场」只要求前缀在。⇒ 负臂必须改**前缀**才有效；这正是「缺失与通过不同形」需要被证明的那一半（硬规则 3b）。

**运行前提（本轮实测，此前无任何载体记录）**：全新 `git archive` 目录**无** `node_modules` 时该 criterion **exit 1**，唯一原因是 `quay-semantic-store-replay.test.mjs` 的 F1/F2 需要裸模块：

```
not ok 20 - F1 `quay report plan --root <workspace> --json` … Cannot find package 'yaml' imported from …/packages/quay/src/core/config.ts
not ok 21 - F2 the MCP `report_plan` tool answers the SAME document … Cannot find package '@modelcontextprotocol/sdk'
# tests 30 | # pass 28 | # fail 2
```

链上 `node_modules` 后同一目录：`# tests 30 | # pass 30 | # fail 0 | # skipped 0`、criterion exit 0。⇒ 读红之前必须先排除「依赖缺席」，否则会把环境缺件读成 replay 退步。

**修复形状（本任务要产出的东西，刻意很小）**

- 交付物是**证据载体**：把 ①生产根 criterion 的 exit 0 与 TAP 计数、②13 个具名 subtest 到文件的映射、③三臂失败读数 + 后缀对照、④依赖缺席 vs 在场两读数，写进本任务 body 并随任务体落 develop（任务体本身就是载体）。
- ⛔ 不改 `goals/AC-1011-*.md`（criterion / expect / status）；⛔ 不新造 checker / 脚本 / 测试；⛔ 不改四份既有测试（改了就是把判据往仪器上凑）；⛔ 不手跑 `quay report run` / `report-refresh` 充数；⛔ 不写 goal store。
- ⛔ 不把「criterion 已绿」本身当作完成：本任务的可失败判据是 ②③④ 三组读数，其中 ③④ 在今日之前**没有任何记录**。

## AC

- [ ] AC1｜生产根的 criterion 原文读数：从 `goals/AC-1011-*.md` 的 `criterion:` 块原样取出（⛔ 不手抄、不改写）在本任务 worktree（有 `node_modules`）执行 ⇒ exit 0 且 stdout 恰为 `{"files":4,"checks":13}`；贴 TAP 末尾 `# tests 30` / `# pass 30` / `# fail 0` / `# skipped 0` 与 `git rev-parse HEAD`（⛔ 不用 `scripts/test.sh` 的输出来代替这一读数）。
- [ ] AC2｜13 条具名 subtest 到文件的映射逐条在场：对 criterion 的 `NEED` 13 条各贴 TAP 的 `ok N - <name>` 行，并标明来自四份文件中的哪一份（`quay-report-incremental` A/B/D/E 4 条、`quay-semantic-store-replay` C1/C2/D1 3 条、`quay-report-claude-map-reduce-replay` A/B/C 3 条、`task-semantic-routine-locks` L3/L5/L7 3 条），另贴四份文件各自的 `grep -c '^test('` 计数。
- [ ] AC3｜失败形态三臂（在 `git archive HEAD plugin packages | tar -x` 的一次性临时目录里做，⛔ 不改主检出或任务 worktree 里的任何测试文件）：(a) 把 `C2 the tombstone SURVIVES` 的前缀改成 `C2 the tombstone is GONE` ⇒ exit 1 且 stderr 恰含 `UNMET: missing mechanical subtest: C2 the tombstone SURVIVES`；(b) 移走 `plugin/test/quay-report-claude-map-reduce-replay.test.mjs` ⇒ exit 3 且 stderr 含 `NOT-EVALUATED: replay test absent: plugin/test/quay-report-claude-map-reduce-replay.test.mjs`；(c) 在 `task-semantic-routine-locks.test.mjs` 首个断言前插入 `assert.equal(1,2)` ⇒ exit 1 且 stderr 含 `UNMET: replay tests red (exit 1)`；还原后同目录 exit 0 且 stdout `{"files":4,"checks":13}`。四段 exit code 与 stderr 逐字贴。
- [ ] AC4｜前缀匹配边界对照：同一临时目录里只改**后缀**（`C2 the tombstone SURVIVES index deletion` → `C2 the tombstone SURVIVES-LATER index deletion`）⇒ criterion 仍 exit 0；与 AC3(a) 并排贴两段 exit code 与输出，说明负臂必须改前缀、以及「在场」只判前缀这一语义边界。
- [ ] AC5｜运行前提两读数：同一 `git archive` 临时目录**不链** `node_modules` ⇒ criterion exit 1，且直接 `node --test` 的失败只有 F1/F2 两条 `Cannot find package 'yaml'` / `Cannot find package '@modelcontextprotocol/sdk'`（贴 `not ok 20/21` 与 `# tests 30` / `# pass 28` / `# fail 2`）；再把本任务 worktree 的 `node_modules` 软链进该目录 ⇒ exit 0、`# pass 30` / `# fail 0`。两段逐字贴，并写明判红前必须先排除依赖缺席。
- [ ] AC6｜无漂移：`git diff develop...HEAD -- goals/ plugin/test/ packages/` 为空；`grep -c '^goal_ac: AC-1011' tasks/gap-ac1011-replay-mechanical-checks-carrier.md` = 1 且该文件在 HEAD 可见本任务的 Proposal 与证据节（本任务只写任务体）。

## DoD

- [ ] DoD1｜链接真落地：本任务落盘并同步到 develop 之后，用 goal-driver 自己的 `readTaskFacts(root)` 读到该任务 `{goalAc:"AC-1011", status:"ready"|"done"}`，且 `computeGoalGaps(root,"GOAL-920")` 对该 AC 的 `linkCount === 1`（不再零链接）——贴该函数原文调用的输出与 `.quay/goal-filing.jsonl` 里 AC-1011 下一轮不再是 `reason:"no-task"` 的行（待外部）。
- [ ] DoD2｜AC1-AC6 的六组读数在**同一个 `git rev-parse HEAD`** 上复现一次（贴命令、exit code、关键 stdout/stderr 行），且 `git diff develop...HEAD -- goals/ plugin/ packages/` 为空 ⇒ 读数来自生产载体，而不是为读数改过的仪器。

## Touches

- tasks/gap-ac1011-replay-mechanical-checks-carrier.md
