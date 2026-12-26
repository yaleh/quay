---
id: gap-meta-record-authority-behind-branch-state
title: "Goal AC record authority: landed text authoritative + distinguishable
  record-behind-branch state (option c)"
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
**type:** proposal

## Proposal

meta-call 冲突的裁定 option (c)：canonical landed 文本仍是权威；当 `goal/<goal>` 上存在更新且未合并的 AC 记录/criterion 时，gate 发一个可区分的 `record-behind-branch` 状态，而不是普通 fail/not-evaluated。⛔ 不把 branch-ahead 文本计入验收（不 gaming），⛔ 不改任何 AC 阈值。落败立场（branch-ahead counted）就地标注。

## AC

- [x] AC1｜fixture：canonical AC 与 goal 分支记录不同 ⇒ 状态 `record-behind-branch`（不是 pass/fail/not-evaluated）；同文本 ⇒ 无该状态；两次读数贴出。
- [x] AC2｜canonical 仍只按 landed 文本判定；branch-ahead 文本不被执行；现有 red 的行为除新状态外不变。
- [x] AC3｜在 `tasks/gap-goal-branch-criteria-evaluated-on-goal-worktree.md` 或裁定落点标注「branch-ahead 不计入（option c）」；贴 diff。
- [x] AC4｜未改退出条件/阈值；`git diff --name-only develop...HEAD` 只含 Touches。

## Evidence

### AC1 —— fixture 两臂 + 方向控制（真 git 仓库夹具；新增测试文件）

```
$ node --no-warnings --experimental-strip-types --test plugin/test/goal-driver-record-behind-branch.test.mjs
✔ AC1+AC2: canonical AC 与 goal 分支记录不同 ⇒ recordState=record-behind-branch；同文本 ⇒ 无该状态；分支文本不被执行（verdict 仍由 landed 判据决定） (2431ms)
✔ AC2: 分支记录更新不影响现有判定——verdict 仍是三态词表、landed 为假的三条仍是 fail（新状态只是附加读数） (2416ms)
ℹ tests 2  ℹ pass 2  ℹ fail 0
```

- 臂 1（分支记录更新）：AC-901 的 criteria 条目实测 `recordState="record-behind-branch"`，`recordBehindBranch = { branch:"goal/GOAL-901", file:"goals/AC-901-fixture.md", landedBlob ≠ branchBlob, branchChangedAtMs > landedChangedAtMs }`。
- 臂 2（两侧同文本）：同一夹具里的 AC-902，`Object.prototype.hasOwnProperty.call(row,"recordState") === false`（**无该状态**），verdict 仍 `fail`。
- 方向控制：AC-903 两侧字节不同、但 **landed 的最后改动更晚** ⇒ 同样无 `recordState`（该状态不是「两边不同」的别名）。

### AC1 / DoD —— 真实读面：本仓 `goal/GOAL-926` / `goal/GOAL-927`

pass 1 给 criteria 条目挂 `recordState` 的就是这条函数（`acRecordAuthority`）。对真实主检出直读：

```
$ node --experimental-strip-types --input-type=module -e 'import {acRecordAuthority} from "./plugin/scripts/goal-driver.ts"; …'
AC-1041 {"state":"record-behind-branch","file":"goals/AC-1041-complete-real-project-multi-checkout-pre-merge-validation.md","branch":"goal/GOAL-926","landedBlob":"25e541090c1cab298c3e838596443182797490db","branchBlob":"2a51fac516d4fe8ae891714246cbed3aee3138e5","landedChangedAtMs":1797827165000,"branchChangedAtMs":1797873556000}
AC-1044 {"state":"record-behind-branch","file":"goals/AC-1044-an-active-goal-s-enforceability-must-be-decided-against-the.md","branch":"goal/GOAL-926","landedBlob":"4bb752fd39b094b2073c34a9c1960cb66e82f753","branchBlob":"2a50c94a19f7aa37ac769b196b49f77192523830","landedChangedAtMs":1797878639000,"branchChangedAtMs":1797882064000}
AC-1047 {"state":"landed-authoritative","file":"goals/AC-1047-an-active-goal-s-unwritten-deliverable-must-have-an-owner-a.md","branch":"goal/GOAL-926"}
AC-1058 {"state":"landed-authoritative","file":"goals/AC-1058-a-supersede-declaration-between-ac-records-must-be-mirrored.md","branch":"goal/GOAL-926"}
AC-1063 {"state":"landed-authoritative","file":"goals/AC-1063-supersede-declarations-between-ac-records-must-be-mirrored-o.md","branch":"goal/GOAL-926"}
AC-1057 {"state":"landed-authoritative","file":"goals/AC-1057-every-goal-927-acceptance-arm-that-shells-out-must-declare-i.md","branch":"goal/GOAL-927"}
```

真实 goal driver 读面 = 每轮写进 `.quay/goal-round.jsonl` 的 `goal-ring` fact 的 `value.criteria[]`（`GoalRoundReadings.criteria`；挂载点 = `runGoalRound` pass 1 的两处 `criteria.push`）。⇒ 该状态在真实工作区的两条 goal 分支上可复现，不依赖 fixture。

### AC2 —— branch-ahead 文本不被执行 / 现有 red 行为不变

夹具的判据对照：landed 记录 criterion = `test -f never-anywhere.txt`（任何树上都没有 ⇒ 必然 fail）；分支记录 criterion = `test -f branch-only-marker.txt`（该文件只在 `goal/<id>` tip 的树上，而判据 cwd 正是那棵树 ⇒ 若实现执行了分支文本会 pass）。实跑 verdict = `fail`，且该 AC 仍为 `status:"active"`（未被 flip）⇒ **执行的是 landed 文本**，分支文本未被计入验收。
verdict 词表仍恒为 `pass|fail|not-evaluated`（第二条用例逐条断言）⇒ 新状态是**附加读数**，未改 I2 flip / 缺口 / 关闭 / 阈值任何一处判定。

### AC2 取假（cp 备份 → 反转方向判据 → 红 → cp 恢复 → 绿）

```
cp plugin/scripts/goal-driver.ts .quay/ac-record-negative-control/goal-driver.ts.bak
perl -0pi -e 's/if \(branchChanged > landedChanged\)/if (branchChanged < landedChanged)/' plugin/scripts/goal-driver.ts
$ node --test plugin/test/goal-driver-record-behind-branch.test.mjs
✖ AC1+AC2 …
  AssertionError [ERR_ASSERTION]: 实测={"id":"AC-901","goal":"GOAL-901","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — criterion wrote no output to stderr/stdout"}
  + actual undefined - expected 'record-behind-branch'
ℹ tests 2  ℹ pass 1  ℹ fail 1

恢复：cp .quay/ac-record-negative-control/goal-driver.ts.bak plugin/scripts/goal-driver.ts
$ node --test plugin/test/goal-driver-record-behind-branch.test.mjs  ⇒  ℹ tests 2  ℹ pass 2  ℹ fail 0
```

### AC3 —— 落败立场就地标注（task_write 提交 3569042e4，develop）

```
$ git show 3569042e4 -- tasks/gap-goal-branch-criteria-evaluated-on-goal-worktree.md
+### 裁定标注：branch-ahead 不计入（option c，2026-12-26）
+meta-call `gap-meta-call-which-record-of-a-goal-ac-is-in-force-fo` 的人裁定是 **option (c)** … **branch-ahead 的 AC 记录文本不计入验收** … 落败立场（branch-ahead counted）已由该裁定否决。
```

### AC4 —— 未改退出条件/阈值；diff 只含 Touches

```
$ git diff --name-only develop...HEAD
plugin/scripts/goal-driver.ts
plugin/test/goal-driver-record-behind-branch.test.mjs
```

两条都在 `## Touches` 内（`tasks/*.md` 的状态/正文写入经 task_write 落 develop 的 store，故不进入本分支的 `...` 差集；它们同样在 Touches 里）。
`anti-drift-touches-check --task … --merge-target develop` ⇒ `ANTI-DRIFT OK: … 2 actual file(s), all within declared Touches (4 glob(s))`。
`registry-bare-filename-scan.ts --check` ⇒ `PASS: … none in dead set (after=15)`（exit 0）。

### Scoped gate（`scripts/test.sh --for-task … --allow-thin`）

```
$ bash scripts/test.sh --for-task gap-meta-record-authority-behind-branch-state --allow-thin
warning: test-selection-thin: task … resolved tests for 1/4 Touches entries (0.25) < 0.5; pass --allow-thin to run anyway
… 早检/静态检查全 PASS（import-graph / goal-driver-task-boundary / registry-path / concurrency-literal / checked-in-write / task-file-bypass …）
ℹ tests 16  ℹ pass 16  ℹ fail 0        EXIT=0
```

被执行的两个测试文件（`select-tests-for-touches.ts --task … --paths-only`）：

```
plugin/test/goal-driver-criterion-worktree.test.mjs      ← ## Test-Files 声明（round 级 / branch-mode，覆盖 pass 1 新路径）
plugin/test/goal-driver-record-behind-branch.test.mjs   ← 本任务新增
```

⚠️ 如实记账：`plugin/scripts/goal-driver.ts` 在 selector 的 basename-pair 规则下**没有**同名测试（该单测已按 `gap-suite-split-15-over-30s-test-files` 拆成 `goal-driver-sNN` 等），故 Touches 解析比 = 1/4（thin，`--allow-thin` 下放行）；本任务用 `## Test-Files` 声明最近的 round 级测试，两者都真跑（16 条用例）。全量 suite 由 fan-in 的无锁段执行。

该轴仍暗,理由: 本次只在 goal-driver.ts 内加只读记录比较函数并复用既有 fs/path/git-runner 导入（未新增 import 边），未做 archguard L_D/L_G 读数

## DoD

真实落地 = `record-behind-branch` 在真实 goal driver 读面上可复现、测试红绿两臂、落败立场有标注。

## Test-Files

- plugin/test/goal-driver-criterion-worktree.test.mjs

## Touches

- plugin/scripts/goal-driver.ts
- plugin/test/goal-driver-record-behind-branch.test.mjs (new)
- tasks/gap-goal-branch-criteria-evaluated-on-goal-worktree.md
- tasks/gap-meta-record-authority-behind-branch-state.md

## Blocker

**2026-12-26T08:34:05.614Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=ff: fan-in-ff-merge: inert base advance RECOVERED — caadb77b282c0b1a6db0919eae8059c87011345d advanced over f0a194e5560450b4fda9fdb6d2b692a995a57b6d with 5 inert path(s); merged into the verified candidate 18220c4f3a928c6da736ad39a42fecc9ab36f92d inside the lock ⇒ landing 9b13372b61841489c4f500282e2e01904c29931f (code tree unchanged, advance preserved)
fan-in-ff-merge: FF FAILED — ! [rejected]            9b13372b61841489c4f500282e2e01904c29931f -> develop (stale info); not a fast-forward. Retry record written (attempt 1). Return to 无锁段 step 1 (merge develop again — 必须 merge 不得 rebase, AC75), re-judge the delta (step 2) and re-run.
fan-in-ff-merge: measure ff_only_locked=false
- run_id：wk-prod-anchor
- session_id：7c5e6cfc-4278-4343-b1d5-7e158129d1f5
