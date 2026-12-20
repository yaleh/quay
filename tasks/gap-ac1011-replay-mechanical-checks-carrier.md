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

- [x] AC1｜生产根的 criterion 原文读数：从 `goals/AC-1011-*.md` 的 `criterion:` 块原样取出（⛔ 不手抄、不改写）在本任务 worktree（有 `node_modules`）执行 ⇒ exit 0 且 stdout 恰为 `{"files":4,"checks":13}`；贴 TAP 末尾 `# tests 30` / `# pass 30` / `# fail 0` / `# skipped 0` 与 `git rev-parse HEAD`（⛔ 不用 `scripts/test.sh` 的输出来代替这一读数）。
- [x] AC2｜13 条具名 subtest 到文件的映射逐条在场：对 criterion 的 `NEED` 13 条各贴 TAP 的 `ok N - <name>` 行，并标明来自四份文件中的哪一份（`quay-report-incremental` A/B/D/E 4 条、`quay-semantic-store-replay` C1/C2/D1 3 条、`quay-report-claude-map-reduce-replay` A/B/C 3 条、`task-semantic-routine-locks` L3/L5/L7 3 条），另贴四份文件各自的 `grep -c '^test('` 计数。
- [x] AC3｜失败形态三臂（在 `git archive HEAD plugin packages | tar -x` 的一次性临时目录里做，⛔ 不改主检出或任务 worktree 里的任何测试文件）：(a) 把 `C2 the tombstone SURVIVES` 的前缀改成 `C2 the tombstone is GONE` ⇒ exit 1 且 stderr 恰含 `UNMET: missing mechanical subtest: C2 the tombstone SURVIVES`；(b) 移走 `plugin/test/quay-report-claude-map-reduce-replay.test.mjs` ⇒ exit 3 且 stderr 含 `NOT-EVALUATED: replay test absent: plugin/test/quay-report-claude-map-reduce-replay.test.mjs`；(c) 在 `task-semantic-routine-locks.test.mjs` 首个断言前插入 `assert.equal(1,2)` ⇒ exit 1 且 stderr 含 `UNMET: replay tests red (exit 1)`；还原后同目录 exit 0 且 stdout `{"files":4,"checks":13}`。四段 exit code 与 stderr 逐字贴。
- [x] AC4｜前缀匹配边界对照：同一临时目录里只改**后缀**（`C2 the tombstone SURVIVES index deletion` → `C2 the tombstone SURVIVES-LATER index deletion`）⇒ criterion 仍 exit 0；与 AC3(a) 并排贴两段 exit code 与输出，说明负臂必须改前缀、以及「在场」只判前缀这一语义边界。
- [x] AC5｜运行前提两读数：同一 `git archive` 临时目录**不链** `node_modules` ⇒ criterion exit 1，且直接 `node --test` 的失败只有 F1/F2 两条 `Cannot find package 'yaml'` / `Cannot find package '@modelcontextprotocol/sdk'`（贴 `not ok 20/21` 与 `# tests 30` / `# pass 28` / `# fail 2`）；再把本任务 worktree 的 `node_modules` 软链进该目录 ⇒ exit 0、`# pass 30` / `# fail 0`。两段逐字贴，并写明判红前必须先排除依赖缺席。
- [x] AC6｜无漂移：`git diff develop...HEAD -- goals/ plugin/test/ packages/` 为空；`grep -c '^goal_ac: AC-1011' tasks/gap-ac1011-replay-mechanical-checks-carrier.md` = 1 且该文件在 HEAD 可见本任务的 Proposal 与证据节（本任务只写任务体）。

## DoD

- [ ] DoD1｜链接真落地：本任务落盘并同步到 develop 之后，用 goal-driver 自己的 `readTaskFacts(root)` 读到该任务 `{goalAc:"AC-1011", status:"ready"|"done"}`，且 `computeGoalGaps(root,"GOAL-920")` 对该 AC 的 `linkCount === 1`（不再零链接）——贴该函数原文调用的输出与 `.quay/goal-filing.jsonl` 里 AC-1011 下一轮不再是 `reason:"no-task"` 的行（待外部）。
- [x] DoD2｜AC1-AC6 的六组读数在**同一个 `git rev-parse HEAD`** 上复现一次（贴命令、exit code、关键 stdout/stderr 行），且 `git diff develop...HEAD -- goals/ plugin/ packages/` 为空 ⇒ 读数来自生产载体，而不是为读数改过的仪器。

## Evidence

**测量载体**：任务 worktree `/home/yale/work/quay-worktrees/gap-ac1011-replay-mechanical-checks-carrier`
（已由 `dispatch-worktree-setup.sh` 链接 `node_modules` + 复制 `.quay/config.yml`）。本分支除任务体
`tasks/gap-ac1011-replay-mechanical-checks-carrier.md` 外**不触碰** `goals/`、`plugin/`、`packages/`
任何文件（见 AC6 的 `git diff develop...HEAD -- goals/ plugin/test/ packages/` = 空）。

**第一轮读数 HEAD**：`09fdf978cf41dff0773f59fd2e3e148b2e14ff72`（本分支分叉点 / 上一轮任务晋升提交）。

### AC1｜生产根 criterion 原文读数

criterion 由脚本从 `goals/AC-1011-….md` 的 `criterion: |-` 块**程序化抽取**（未手抄、未改写）到
`/tmp/ac1011-criterion.sh`，在 worktree 根执行：

```
$ cd <worktree> && bash /tmp/ac1011-criterion.sh
{"files":4,"checks":13}
exit=0
```

同一 worktree、同一 HEAD，直接跑判据内部的 `node --test --test-reporter=tap`（不含 `scripts/test.sh`）：

```
$ node --test --test-reporter=tap plugin/test/quay-report-incremental.test.mjs \
    plugin/test/quay-semantic-store-replay.test.mjs \
    plugin/test/quay-report-claude-map-reduce-replay.test.mjs \
    plugin/test/task-semantic-routine-locks.test.mjs
1..30
# tests 30
# suites 0
# pass 30
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 1566.457458
exit=0
$ git rev-parse HEAD
09fdf978cf41dff0773f59fd2e3e148b2e14ff72
```

### AC2｜13 条具名 subtest → 文件映射（criterion 的 `NEED` 逐条，前缀匹配）

判据用的是 `out.indexOf('# Subtest: '+name)`，即**前缀**匹配；下表把每条 NEED 映射到它实际命中的
`ok N - <标题>` 行与来源文件：

| # | NEED 前缀 | TAP 命中行 | 来源文件 |
|---|---|---|---|
| 1 | `A a warm cache answers every section` | `ok 4 - A a warm cache answers every section: 0 misses and the report's claims come from the cache` | `plugin/test/quay-report-incremental.test.mjs` |
| 2 | `B one changed AC character` | `ok 5 - B one changed AC character triggers EXACTLY that section's miss` | `plugin/test/quay-report-incremental.test.mjs` |
| 3 | `D a deletion is a TOMBSTONE` | `ok 7 - D a deletion is a TOMBSTONE: no silent hit, historical citation still readable, old report stale` | `plugin/test/quay-report-incremental.test.mjs` |
| 4 | `E a different served-model namespace` | `ok 8 - E a different served-model namespace is 0 hits: namespaces are never mixed` | `plugin/test/quay-report-incremental.test.mjs` |
| 5 | `C1 a deleted section is tombstoned` | `ok 13 - C1 a deleted section is tombstoned, never a hit — and its object stays readable for an old citation` | `plugin/test/quay-semantic-store-replay.test.mjs` |
| 6 | `C2 the tombstone SURVIVES` | `ok 14 - C2 the tombstone SURVIVES index deletion + rebuild (it is a fact file, not an index entry)` | `plugin/test/quay-semantic-store-replay.test.mjs` |
| 7 | `D1 an index entry whose object vanished` | `ok 15 - D1 an index entry whose object vanished is \`dangling\`, and a rebuild turns it into an honest miss` | `plugin/test/quay-semantic-store-replay.test.mjs` |
| 8 | `A a multi-batch` | `ok 1 - A a multi-batch / recursive-reduce replay answers every planned call and every claim re-derives` | `plugin/test/quay-report-claude-map-reduce-replay.test.mjs` |
| 9 | `B one failing shard` | `ok 2 - B one failing shard publishes no report, leaves \`latest\` alone and preserves the resume inputs` | `plugin/test/quay-report-claude-map-reduce-replay.test.mjs` |
| 10 | `C no real model is called` | `ok 3 - C no real model is called: every seam here is injected, and report/ has ONE gated spawn site` | `plugin/test/quay-report-claude-map-reduce-replay.test.mjs` |
| 11 | `L3` | `ok 24 - L3 — a lock whose holder was KILLED is reclaimed with \`dead-owner\`` | `plugin/test/task-semantic-routine-locks.test.mjs` |
| 12 | `L5` | `ok 26 - L5 — a live owner whose lease expired is reclaimable with \`expired-lease\`` | `plugin/test/task-semantic-routine-locks.test.mjs` |
| 13 | `L7` | `ok 28 - L7 — N concurrent reclaimers of ONE stale lock: exactly one wins` | `plugin/test/task-semantic-routine-locks.test.mjs` |

四份文件的 `grep -c '^test('` 计数（13 是四份文件的子集，不是全部）：

```
6   plugin/test/quay-report-incremental.test.mjs
12  plugin/test/quay-semantic-store-replay.test.mjs
3   plugin/test/quay-report-claude-map-reduce-replay.test.mjs
9   plugin/test/task-semantic-routine-locks.test.mjs
```

### AC3｜失败形态三臂（一次性临时目录，不动主检出/任务 worktree 的测试文件）

临时目录由 `git archive HEAD plugin packages | tar -x -C $TMP` 生成，再把 worktree 的 `node_modules`
软链进去（依赖前提见 AC5）：

```
$ TMP=$(mktemp -d /tmp/ac1011-archive-XXXXXXXX)
$ git -C <worktree> archive HEAD plugin packages | tar -x -C "$TMP"
$ ln -s <worktree>/node_modules "$TMP/node_modules"
```

臂 (a) 前缀改名 —— `sed 's/test("C2 the tombstone SURVIVES index deletion/test("C2 the tombstone is GONE index deletion/'`：

```
$ bash /tmp/ac1011-criterion.sh
exit=1
stderr: UNMET: missing mechanical subtest: C2 the tombstone SURVIVES
stdout: (empty)
```

臂 (b) 文件缺席 —— `mv plugin/test/quay-report-claude-map-reduce-replay.test.mjs /tmp/`：

```
$ bash /tmp/ac1011-criterion.sh
exit=3
stderr: NOT-EVALUATED: replay test absent: plugin/test/quay-report-claude-map-reduce-replay.test.mjs
stdout: (empty)
```

臂 (c) 测试红 —— 在 `task-semantic-routine-locks.test.mjs` 首个断言（`assert.equal(first.acquired, true);`）
前插入 `assert.equal(1,2);`：

```
$ bash /tmp/ac1011-criterion.sh
exit=1
stderr: UNMET: replay tests red (exit 1)
stdout: (empty)
```

还原后同目录：

```
$ bash /tmp/ac1011-criterion.sh
{"files":4,"checks":13}
exit=0
```

### AC4｜前缀匹配边界对照（后缀不算改）

同一临时目录，只改**后缀** —— `C2 the tombstone SURVIVES index deletion` →
`C2 the tombstone SURVIVES-LATER index deletion`：

```
$ bash /tmp/ac1011-criterion.sh        # 后缀变更
{"files":4,"checks":13}
exit=0

$ bash /tmp/ac1011-criterion.sh        # 前缀变更（AC3(a)，对照组）
exit=1
stderr: UNMET: missing mechanical subtest: C2 the tombstone SURVIVES
```

⇒ 判据的「在场」只判**前缀**：改后缀仍 exit 0，改前缀才 exit 1。负臂必须改前缀才有效；这也说明
「缺失」与「通过」不同形是靠 `# Subtest:` 前 12 个字符之外的正文**没有**被当作证据——负臂设计的
这一语义边界必须在读这份证据时一并读。

### AC5｜运行前提两读数（依赖缺席 vs 依赖在场）

同一 `git archive` 目录，**不链** `node_modules`：

```
$ bash /tmp/ac1011-criterion.sh
exit=1
stderr: UNMET: replay tests red (exit 1)

$ node --test --test-reporter=tap <4 files>
not ok 20 - F1 `quay report plan --root <workspace> --json` prints ONE evaluated document and stays READ-ONLY
    report plan must exit 0 on an evaluated reading; stderr: Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'yaml' imported from /tmp/ac1011-archive-Xoz3ClUY/packages/quay/src/core/config.ts
not ok 21 - F2 the MCP `report_plan` tool answers the SAME document (one implementation, two surfaces)
  error: "Cannot find package '@modelcontextprotocol/sdk' imported from /tmp/ac1011-archive-Xoz3ClUY/plugin/test/quay-semantic-store-replay.test.mjs"
# tests 30
# pass 28
# fail 2
# skipped 0
```

再把 worktree 的 `node_modules` 软链进该目录：

```
$ ln -s <worktree>/node_modules "$TMP/node_modules"
$ bash /tmp/ac1011-criterion.sh
{"files":4,"checks":13}
exit=0

$ node --test --test-reporter=tap <4 files>
# tests 30
# pass 30
# fail 0
# skipped 0
exit=0
```

⇒ **读红之前必须先排除「依赖缺席」**：同一份测试、同一份代码，唯一变量是裸模块能否解析；把
`Cannot find package` 读成 replay 退步会把环境缺件当成判据退化。

### AC6｜无漂移

```
$ git diff develop...HEAD -- goals/ plugin/test/ packages/ | wc -l
0
$ grep -c '^goal_ac: AC-1011' tasks/gap-ac1011-replay-mechanical-checks-carrier.md
1
$ git show HEAD:tasks/gap-ac1011-replay-mechanical-checks-carrier.md | grep -c '^## Proposal'
1
```

### DoD1｜链接读（goal-driver 自己的读取器，生产根 `/data/home/yale/work/quay`）

```
$ node --no-warnings --experimental-strip-types /tmp/ac1011-dod1.mjs
readTaskFacts(root) for this task:
[{"id":"gap-ac1011-replay-mechanical-checks-carrier","goalAc":"AC-1011","status":"ready"}]
AC-1011 acBirthMs = 1797736550955 activatedAt = 2026-12-20T03:15:50.955Z
acCarrierGate(facts,'AC-1011',birth) = {"ac":"AC-1011","state":"not-done","tasks":[{"id":"gap-ac1011-replay-mechanical-checks-carrier","status":"ready"}]}
computeGoalGaps(records, taskFacts) entry for AC-1011 = {"goal":"GOAL-920","ac":"AC-1011","state":"in-progress","taskCount":1}
linkCount (gap.taskCount) = 1
```

⇒ 零链接的 `unlinked-postrule` 态已被打破（`linkCount` 由 0 变 1，`state` 由 `unlinked-postrule`
变为 `in-progress`/`not-done`）。剩余一半——`.quay/goal-filing.jsonl` 里 AC-1011 的**下一轮**行不再
是 `reason:"no-task"`——由下一轮 goal-driver 产生，本任务不可自行制造（见 DoD1 尾部注解）。

### DoD2｜同一 HEAD 复现（`4f94d99e08cbe1d0d09782df409bdc4f52a301ac`，任务体首个提交）

`git diff 09fdf978c..4f94d99e0 -- goals/ plugin/test/ packages/` 为空（该区间只含本任务的任务体提交），
故下表与上面 AC1–AC5 的读数是**同一份生产载体**测出来的。六组读数在 `4f94d99e0` 上逐条复跑：

| 读数 | 命令（cwd = 任务 worktree；AC3/AC4/AC5 在归档目录） | exit | 关键输出 |
|---|---|---|---|
| AC1 | `bash /tmp/ac1011-criterion.sh` | 0 | `{"files":4,"checks":13}` |
| AC1 TAP | `node --test --test-reporter=tap <4 files>` | 0 | `1..30` / `# tests 30` / `# pass 30` / `# fail 0` / `# skipped 0` |
| AC2 | 同一 TAP 的 13 条 `# Subtest:` 前缀全部命中（行与上表同） | 0 | 四份 `grep -c '^test('` = 6/12/3/9 |
| AC3(a) | 前缀改名 ⇒ criterion | 1 | stderr `UNMET: missing mechanical subtest: C2 the tombstone SURVIVES` |
| AC3(b) | 移走 map-reduce 测试 ⇒ criterion | 3 | stderr `NOT-EVALUATED: replay test absent: plugin/test/quay-report-claude-map-reduce-replay.test.mjs` |
| AC3(c) | 插 `assert.equal(1,2)` ⇒ criterion | 1 | stderr `UNMET: replay tests red (exit 1)` |
| AC3 还原 | criterion | 0 | `{"files":4,"checks":13}` |
| AC4 | 后缀 `SURVIVES-LATER` ⇒ criterion | 0 | `{"files":4,"checks":13}` |
| AC5 无依赖 | criterion / 直接 `node --test` | 1 | stderr `UNMET: replay tests red (exit 1)`；`not ok 20` / `not ok 21`；`# tests 30` / `# pass 28` / `# fail 2` / `# skipped 0` |
| AC5 链依赖 | criterion / 直接 `node --test` | 0 | `{"files":4,"checks":13}`；`# tests 30` / `# pass 30` / `# fail 0` / `# skipped 0` |
| AC6 | `git diff develop...HEAD -- goals/ plugin/test/ packages/ \| wc -l` | — | `0` |
| AC6 | `grep -c '^goal_ac: AC-1011' tasks/gap-ac1011-replay-mechanical-checks-carrier.md` | — | `1` |
| AC6 | `git show HEAD:tasks/gap-ac1011-….md \| grep -c '^## Proposal'` / `'^## Evidence'` / `'^## Touches'` | — | `1` / `1` / `1` |

归档目录：`TMP2=$(mktemp -d /tmp/ac1011-final-XXXXXXXX)` = `/tmp/ac1011-final-pHpsvabj`
（`git -C <worktree> archive HEAD plugin packages | tar -x -C "$TMP2"`，再 `ln -s <worktree>/node_modules`）。
两轮复跑（`09fdf978c` 与 `4f94d99e0`）逐字一致；两轮之间 `goals/`、`plugin/`、`packages/` 无任何差异。

**`4f94d99e0` 之后的口径（⛔ 不把 develop 合并误读成「仪器被改」）**：本任务的**自有提交**只改
`tasks/gap-ac1011-replay-mechanical-checks-carrier.md`——`git log --name-only --format='%h %s' 4f94d99e0..HEAD`
里的非合并提交无一触碰 `goals/`、`plugin/`、`packages/`；区间内 `packages/`、`plugin/` 的差异**全部来自 develop 合并**
（本次是 `packages/quay/src/report/report-service.ts` 与 `plugin/test/report-state-vocabulary.test.mjs`，
属于 `gap-report-carrier-four-states-block-and-surface-witness` 的落地，不是本任务为读数改的仪器）。

**合并 develop 之后的复核**（HEAD `d0ef8c43d`，已含上述 develop 变更）：

```
$ git rev-parse HEAD
d0ef8c43d75d66c39616bf947d2cb85d5cca6ded
$ bash /tmp/ac1011-criterion.sh
{"files":4,"checks":13}                      exit=0
$ node --test --test-reporter=tap <4 files>
# tests 30 / # pass 30 / # fail 0 / # skipped 0
```

### ADR-007 dark-axis record

该轴仍暗,理由:本任务交付物是任务体证据，diff 只含 tasks/gap-ac1011-replay-mechanical-checks-carrier.md，零代码/依赖边变更，L_D/L_G 无新增结构可读。

（补充读数，非判据：`git diff develop...HEAD -- packages/ plugin/` 为空，故本分支对依赖图没有任何
增量；轴之所以暗是因为**没有结构变更可测**，不是因为没测。）

## Touches

- tasks/gap-ac1011-replay-mechanical-checks-carrier.md
