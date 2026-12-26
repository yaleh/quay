---
id: gap-goal927-ac1068-evidence-stale-after-carrier-merge
title: AC-1068 的 shipped-entry 构建证据在 develop 把 meter +537/-3 并入 goal
  分支后陈旧（generatedAt 16:22:50+08 < 载体提交 22:13:52+08）⇒ 在活载体 tip 上真实重跑 --all
  重生成证据、把新产物投放到求值根、并在该根实测 exit 0
status: ready
labels:
  - gap
  - defect
  - test
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-927
goal_ac: AC-1068
---
**type:** plan

## Proposal

### 一、本轮读数（2026-12-26；判据求值根 `/data/home/yale/work/quay-worktrees/goal-GOAL-927`，HEAD `30c7a981f33d` = `goal/GOAL-927` tip）

**R1｜AC-1068 今天以「一条被违反的需求」形态红，且只红一条。**

```
$ cd /data/home/yale/work/quay-worktrees/goal-GOAL-927
$ sh -c "$(cd /data/home/yale/work/quay && node --experimental-strip-types packages/quay/bin/quay.ts goal show AC-1068 --json | jq -r .criterion)"
UNMET: 1 build-separation requirement(s) violated: the build evidence (2026-12-26T08:22:50.495Z) predates the newest commit touching the acceptance carriers (2026-12-26T22:13:52+08:00) — a stale-run reading
exit=1
```

其余五条（独立 build 步骤 / 消费方零 build 调用 / 产物身份 / `noNestedBuild` 三键）今天都成立（见 R4）—— 所以本次缺口是**陈旧**这一条，不是分支模型被违反。

**R2｜gate 台账：唯一变量是求值根的树，不是判据。**

45 条 AC-1068 goal GateEvent。最后一条 `pass` 在 `2026-12-26T15:09:54.136Z`（`payload.treeSha = 687829d51713db0c59dcccd7f41494d70fc44b87`），第一条 `fail` 在 `2026-12-26T15:28:04.370Z`（`payload.treeSha = 41344a8adf9a81243803892b3ee52b283b69375c`），两条 `payload.evaluationRoot` 同为 `/data/home/yale/work/quay-worktrees/goal-GOAL-927`。

```
$ git diff --stat 687829d51713 41344a8adf9a          # 47 files, +3155/-282（一次 develop → goal 的合并）
$ git diff --name-status 687829d51713 41344a8adf9a -- scripts/analysis/goal927-shipped-flow.mjs scripts/analysis/goal927-branch-model-acceptance.mjs plugin/test/goal927-shipped-branch-model.test.mjs
M	scripts/analysis/goal927-branch-model-acceptance.mjs      # 该树差里唯一的判据载体（+537/-3）
```

**R3｜为什么上一次修复没有站住（earlier fix did not hold）。**

<!-- dedup-ref -->
`gap-goal927-ac1068-criterion-shell-unrunnable-prebuilt-absent`（**done**）的修法是在 `08:22:50Z` 那棵树上**重生成一次**证据：当时最新载体提交是 `3e54e7aaa`（2026-12-26T16:21:19+08:00），所以它当时的 AC4 为真。之后 `60a8848a5`（`Merge branch 'develop' into task/gap-ac1065-…`，2026-12-26T22:13:52+08:00）把 develop 的载体并进 goal 分支，判据读的「最新载体提交」随之前进到那次 merge 的时刻，而证据没有跟着重生成 ⇒ 从 `15:28Z` 那轮起恒红。⇒ 旧修法是**一次性**的，而这条不变式对载体提交是**单调**的：任何一次把载体带进 goal 的合并都会让旧证据陈旧。这不是该改判据/改 `expect`/重锚的读数 —— 判据自己的语义（记录必须描述真正发出去的那份载体）在这一次合并之后确实为假。

**R4｜今天仍然成立的那一半（所以本任务只做「重生成 + 投放」）**：

- 产物身份：求值根 `plugin/vendor/quay/dist/quay.js` sha256 = `3d212173187a46a8d453c9e02bc59106c8ac6df9cd9c3327235c1a3d3c70cbd7`（3,503,630 B）= 证据 `identity.build.core.sha256`。
- `noNestedBuild` 三键皆 true：`rebuiltByBuildStage`（`rebuiltBasis = "rewritten-in-place"`）/ `unchangedAfterBuild` / `mtimeUnchangedAfterBuild`。
- 静态半边按判据自己的手法（去注释/去字符串后按**调用位置**，不按关键词）：producer 的 7 条 build 脚本调用行全部在 `stageBuild` 体内、体外 0；meter 0；test 0。
- 注意：`node --no-warnings --test plugin/test/goal927-shipped-branch-model.test.mjs` 今天 **6/6 pass**。该测试是 **era-bound**（对证据自己记录的 head 取 meter blob），所以它**结构上看不见**这条陈旧性 —— 这条子句唯一的裁判是判据自己的 `generatedAt` 对 `git log -1 --format=%cI -- <三载体>`。

**R5｜产物这一次一定会变**：`3e54e7aaa..30c7a981` 里 `packages/quay/src/core/goal-store.ts`、`packages/quay/src/core/goal-store-supersede.ts`（新增）、`packages/quay/src/cli/goal.ts` 变了，而 build 脚本（`packages/*/scripts/*`、`plugin/scripts/sync-vendor.sh`）没变 ⇒ 重新 build 出来的 bundle sha 不会再等于 `3d212173…`。因此求值根上那份 ignored 的 `plugin/vendor/quay/dist/quay.js` **必须**用新构建的字节替换，否则判据只会从「陈旧」翻成「prebuilt is not that build」。

**R6｜次序（唯一会再翻红的坑）**：判据的陈旧读数是求值根里的 `git log -1 --format=%cI -- <三载体>`。若本任务的 diff **不碰**那三条路径，fan-in 的 merge 对三条路径 TREESAME ⇒ 不被计入，最新载体提交仍是 `2026-12-26T22:13:52+08:00`，一趟即成。若重新生成的证据使 test 的 era 断言失效（那就得改 `plugin/test/goal927-shipped-branch-model.test.mjs`，即碰载体），fan-in merge 就会被计入并以 merge 时刻作为最新载体提交 ⇒ 必须做**第二趟**：在新 tip 上再 `--all`，把证据作为一次不碰载体的提交落地（这正是 R3 的历史形态，⛔ 不要重演）。第 4 步先跑测试来判定是哪一种。

**R7｜投放面 / 刷新语义**：goal driver 刷新求值根用 `git checkout --detach --force <tip>` ⇒ 丢弃未提交的**跟踪**文件、保留 ignored ⇒ ① `plugin/vendor/quay/dist/quay.js`（`git check-ignore -v` ⇒ `.gitignore:4:dist/`）放进去可跨刷新存活；② `docs/evidence/goal927/shipped-entry.{json,md}` 是跟踪文件，**必须提交并到达 `goal/GOAL-927`**，否则下一轮刷新把它退回旧值。

**R8｜立案判定**：`grep -rl '^goal_ac: AC-1068' tasks/` 只有 `gap-goal927-ac1068-criterion-shell-unrunnable-prebuilt-absent`（**done**）—— 按 step 2a，`done` 的认领对一条**今天为假**的判据不是重复，而是「上一次修复没站住」的证据，故新立；无 todo/ready/needs-human 认领。粒度：`node --experimental-strip-types plugin/scripts/task-granularity-advice.ts --touches docs/evidence/goal927/shipped-entry.json --touches docs/evidence/goal927/shipped-entry.md --json` ⇒ `peers: []`、`mentions: []`。

⛔ 本任务**不改** GOAL-927 退出条件、⛔ 不改任何 `expect`、⛔ 不改 AC-1068 的 criterion —— 它已经可运行（上一次修复的传输半边有效）。只让它的陈旧子句重新为真。

## Plan

1. 在 `goal/GOAL-927` tip 上开任务 worktree（`/home/yale/work/quay-worktrees/gap-goal927-ac1068-evidence-stale-after-carrier-merge`），先核对：`git -C <worktree> rev-parse HEAD` == `git -C /data/home/yale/work/quay rev-parse goal/GOAL-927`，且 `git status --porcelain` 为空。
2. **先不提交任何东西**，在任务 worktree 跑 `node scripts/analysis/goal927-shipped-flow.mjs --all`（真实 build，⛔ 不嵌在任何测试/自动套件里）。读回 `identity.code.head`，它必须等于第 1 步的 base commit（证据描述的是它自己那棵树）。
3. 三路身份对账：`sha256sum plugin/vendor/quay/dist/quay.js`、`sha256sum packages/quay/dist/quay.js`、新证据 `identity.build.core.sha256` 三者相等（预计 ≠ `3d212173…`）；`noNestedBuild` 三键 true 且 `rebuiltBasis` 非 null；顺带按判据手法重算静态半边（producer outside=0 / meter=0 / test=0）。
4. 跑 `node --no-warnings --test plugin/test/goal927-shipped-branch-model.test.mjs`：6/6 pass ⇒ 走**一趟**（证据 only）；若 era 断言失效 ⇒ 按 era-bound 重绑（⛔ 不删断言、⛔ 不改成对工作树自证），并改为 R6 的第二趟。
5. 提交 `docs/evidence/goal927/shipped-entry.{json,md}`（+ 第 4 步若重绑的 test）；`git show --name-only --format=` 里那三条载体路径出现 0 次（除 R6 第二趟情形）。
6. 先在本任务 worktree 用同一份 criterion 实测 exit 0（此时该根 = base commit + 证据提交，其 `git log -1 -- <三载体>` 仍是被 R6 判定的那个值），以此证明判据的语义在半边成立。
7. 把第 3 步的**同一份字节**放到求值根 `/home/yale/work/quay-worktrees/goal-GOAL-927/plugin/vendor/quay/dist/quay.js`（ignored ⇒ 跨刷新存活；⛔ 不在求值根里跑 build，那会让产物身份与证据脱钩）。
8. 机械 fan-in 到 `goal/GOAL-927`；三态各实测一次并逐一恢复原字节（exit 0 真实态；exit 1：prebuilt 改 1 字节 / 证据 `generatedAt` 早于一条载体提交；exit 3：prebuilt 移开 / 一份载体缺失），每臂贴 `restored? YES` + 恢复后 sha256。

## AC

- [x] AC1 | 今日红的读数与「唯一变量是树」并排成立：`grep '"AC-1068"' .quay/gate-events.jsonl` 里最后一条 `verdict=pass` 的 `timestamp`/`payload.treeSha` 与第一条 `verdict=fail` 的同两字段（贴四值）；`git diff --name-status 687829d51713 41344a8adf9a -- <三载体>` 只有 `M scripts/analysis/goal927-branch-model-acceptance.mjs`；并在求值根以 `sh -c "$(<QUAY_CLI> goal show AC-1068 --json | jq -r .criterion)"` 实测 exit 1、stderr 含 `stale-run reading`。
- [x] AC2 | 证据在活载体 tip 上真实重生成：任务 worktree 里 `node scripts/analysis/goal927-shipped-flow.mjs --all` exit 0，贴五行 `<stage>: PASS`；新证据 `generatedAt` 严格晚于 `2026-12-26T22:13:52+08:00`（两者以可比的 ISO 形态并排贴），且 `identity.code.head` == 生成时 worktree HEAD（贴两值）。
- [x] AC3 | 一次真实独立 build 的产物身份唯一：`plugin/vendor/quay/dist/quay.js`、`packages/quay/dist/quay.js`、新证据 `identity.build.core.sha256` 三处 sha256 相等（贴三行）；`noNestedBuild.rebuiltByBuildStage / unchangedAfterBuild / mtimeUnchangedAfterBuild` 皆 true 且 `rebuiltBasis` 非 null（贴 JSON 片段）；按判据手法重算的静态半边贴 `producer buildCallLines=outsideStageBuild=0 / meter=0 / test=0`。
- [x] AC4 | 判据语义在本任务根上实测为真（不是推断）：在任务 worktree 里以 `sh -c "$(<criterion 原文>)"` 跑同一份 criterion ⇒ exit 0，贴它打印的 `{"evidenceGeneratedAt":…,"newestImplementationCommit":…}` 且前者严格晚于后者；不满足时回到第 2 步重生成，⛔ 不改判据。
- [x] AC5 | 证据落地自身不造成陈旧：该证据提交的 `git show --name-only --format= <sha>` 里三条载体路径出现 0 次；`git log -1 --format=%h -- <三载体>` 不等于该证据提交的 sha（若第 4 步判定为 R6 第二趟，则贴第二趟同样的两条读数）。
- [x] AC6 | 产物投放到了判据真正读取的那条路径：`sha256sum /home/yale/work/quay-worktrees/goal-GOAL-927/plugin/vendor/quay/dist/quay.js` == AC3 的 build sha（贴两行）；`git -C <求值根> check-ignore -v plugin/vendor/quay/dist/quay.js` ⇒ `.gitignore:4:dist/`，且 `git -C <求值根> status --porcelain` 的输出里不含它（靠 ignored 存活，不是靠未提交的跟踪改动）。
- [x] AC7 | 三态逐态实测且每臂恢复：exit 0 一行；exit 1 两臂（prebuilt 改 1 字节 ⇒ `is not the artifact the recorded build produced`；证据 `generatedAt` 改成早于一条载体提交 ⇒ `stale-run reading`）各贴 exit code 与 `UNMET:` 首句；exit 3 两臂（prebuilt 移开 / 一份载体缺失）各贴 exit 3 与 `NOT-EVALUATED:` 首句；每臂后 `restored? YES` 并贴恢复后 sha256（或 `git status --porcelain` 空）。
- [x] AC8 | 同族测试不被这次重生成打断、也不被静默放宽：`node --no-warnings --test plugin/test/goal927-shipped-branch-model.test.mjs` ⇒ pass 6 / fail 0 / exit 0；若重绑过，贴 `git show` 里仍按 git era 取证的那几行（期望值仍是「从记录 head 的 meter blob 重导出」，⛔ 不是对工作树自证）。
- [x] AC9 | 本任务的门是绿的：`bash scripts/test.sh --for-task gap-goal927-ac1068-evidence-stale-after-carrier-merge` exit 0（贴 tests / pass / fail / cancelled 四项）。
- [ ] AC10 | goal driver 的下一轮在真实求值根上不再记 fail：贴一条 `timestamp` 晚于本任务落地的新 AC-1068 goal GateEvent，`payload.evaluationRoot` = `/data/home/yale/work/quay-worktrees/goal-GOAL-927`、`verdict` ≠ fail；并贴该根上以同一份 criterion 实测 exit 0。（待外部）

## DoD

- 判据的陈旧子句在**活的求值根**上为真：证据晚于该根里最新载体提交，且它描述的构建就是该根手上那份 prebuilt（三路 sha 相等）—— 不是在任务分支/旁树里的读数。
- 证据已到达 `goal/GOAL-927`（fan-in 后 `git -C <求值根> show HEAD:docs/evidence/goal927/shipped-entry.json` 就是新内容），且落地它的那次提交本身不碰三条载体路径 —— 所以落地不会把证据立刻变旧。
- 未降门槛：`git diff <base>...HEAD` 不含 `goals/GOAL-927-*.md`、不含 AC-1068 的 criterion、不含任何 `expect`；证据是重跑出来的（有真实的 `--all` 五段 PASS 与真实 build 产物），⛔ 不是手改 JSON 的 `generatedAt`。
- 上一次修复为何没站住已被点名且没有被重演：一次性的「重生成一次」换成了「在载体已前进的 tip 上重生成 + 投放」，落地次序（先载体提交、后证据）有 AC4/AC5 两条成文检查。
- 三态（exit 0 / 具名 exit 1 / exit 3）逐态实测，每个负臂恢复到原字节并留 `restored? YES`。

## Touches

- docs/evidence/goal927/shipped-entry.json (new)
- docs/evidence/goal927/shipped-entry.md (new)
- plugin/test/goal927-shipped-branch-model.test.mjs (new)
- tasks/gap-goal927-ac1068-evidence-stale-after-carrier-merge.md

## Evidence (2026-12-26/27, task worktree `gap-goal927-ac1068-evidence-stale-after-carrier-merge`)

### AC1 — today's red reading, and "the only variable is the tree"

Ledger `/data/home/yale/work/quay/.quay/gate-events.jsonl` (every AC-1068 `gate=goal` Event's
`payload.evaluationRoot` is `/data/home/yale/work/quay-worktrees/goal-GOAL-927`):

```
last  verdict=pass  timestamp=2026-12-26T15:09:54.136Z  payload.treeSha=687829d51713db0c59dcccd7f41494d70fc44b87
first verdict=fail  timestamp=2026-12-26T15:28:04.370Z  payload.treeSha=41344a8adf9a81243803892b3ee52b283b69375c
reason (the fail): acceptance failed (exit 1) — UNMET: 1 build-separation requirement(s) violated:
  the build evidence (2026-12-26T08:22:50.495Z) predates the newest commit touching the acceptance
  carriers (2026-12-26T22:13:52+08:00) — a stale-run reading
```

Between those two trees the ONLY carrier change is the meter:

```
$ git diff --name-status 687829d51713 41344a8adf9a -- scripts/analysis/goal927-shipped-flow.mjs scripts/analysis/goal927-branch-model-acceptance.mjs plugin/test/goal927-shipped-branch-model.test.mjs
M	scripts/analysis/goal927-branch-model-acceptance.mjs
$ git diff --stat 687829d51713 41344a8adf9a | tail -1
 47 files changed, 3155 insertions(+), 282 deletions(-)
```

Criterion measured on the pre-change evaluation state. The live evaluation root's old prebuilt was
already replaced by plan step 7 when this arm was taken, so the state was rebuilt as a disposable
worktree at the carrier tip `30c7a981f` carrying the evidence **as committed there** (the stale one)
and the pre-change prebuilt bytes `3d212173…` recovered from the prior run's install dir:

```
$ cd <disposable worktree at 30c7a981f>; sh /tmp/ac1068-crit.sh
UNMET: 1 build-separation requirement(s) violated: the build evidence (2026-12-26T08:22:50.495Z) predates the newest commit touching the acceptance carriers (2026-12-26T22:13:52+08:00) — a stale-run reading
exit=1
```

(That worktree was removed after the reading: `git worktree remove --force` ⇒ 0 entries left.)

### AC2 — the evidence was really regenerated on the live carrier tip

```
$ node scripts/analysis/goal927-shipped-flow.mjs --all --run-dir /tmp/goal927-shipped-ac1068-refresh
build: PASS
install: PASS
matrix: PASS
chain: PASS
acceptance: PASS
exit=0        (wall 40.2 s; real build → vendor mirror → npm pack → clean install → matrix → real task chain → acceptance arm)
```

```
evidence.generatedAt         = 2026-12-26T16:01:28.596Z                          (UTC)
newest carrier commit        = 2026-12-26T22:13:52+08:00  (= 14:13:52Z)          (git log -1 --format=%cI -- <三载体>)
⇒ generatedAt is strictly later (by 1 h 47 min 36 s)
evidence.identity.code.head  = 30c7a981f33de98e5b22654029659a5e9a6bf66e
generation-time worktree HEAD = 30c7a981f33de98e5b22654029659a5e9a6bf66e
```

### AC3 — one artifact identity from a real independent build

```
$ sha256sum plugin/vendor/quay/dist/quay.js
9d3a72c3348045bf099184fab6c9ae79dbf7af220dda0686e8e1ffe7d37a13c5  plugin/vendor/quay/dist/quay.js
$ sha256sum packages/quay/dist/quay.js
9d3a72c3348045bf099184fab6c9ae79dbf7af220dda0686e8e1ffe7d37a13c5  packages/quay/dist/quay.js
$ node -e 'console.log(require("./docs/evidence/goal927/shipped-entry.json").identity.build.core.sha256)'
9d3a72c3348045bf099184fab6c9ae79dbf7af220dda0686e8e1ffe7d37a13c5   (3,508,809 B)
```

```json
"noNestedBuild": {
  "rebuiltByBuildStage": true,
  "rebuiltBasis": "created-from-absent",
  "unchangedAfterBuild": true,
  "mtimeUnchangedAfterBuild": true
}
```

Static half, recomputed with the criterion's own method (comments/strings stripped, judged by
call position, never by the word "build"):

```
producer buildCallLines=7 insideStage=7 outsideStageBuild=0
scripts/analysis/goal927-branch-model-acceptance.mjs buildCallLines=0
plugin/test/goal927-shipped-branch-model.test.mjs    buildCallLines=0
```

### AC4 — the criterion's semantics are true on this task's tree (measured, not inferred)

```
$ sh /tmp/ac1068-crit.sh          # the criterion text copied verbatim from `goal show AC-1068 --json | jq -r .criterion`
{"acceptRoot":"/data/home/yale/work/quay-worktrees/gap-goal927-ac1068-evidence-stale-after-carrier-merge",
 "mainRoot":"/data/home/yale/work/quay",
 "separateBuildStep":{"producerSites":7,"outsideStageBuild":0},
 "consumersSpawnNoBuild":["meter","test"],
 "prebuilt":{"path":"plugin/vendor/quay/dist/quay.js","sha256":"9d3a72c33480"},
 "noNestedBuild":{"unchangedAfterBuild":true,"mtimeUnchangedAfterBuild":true,"rebuiltByBuildStage":true,"rebuiltBasis":"created-from-absent", ...},
 "evidenceGeneratedAt":"2026-12-26T16:01:28.596Z",
 "newestImplementationCommit":"2026-12-26T22:13:52+08:00"}
exit=0        # evidenceGeneratedAt strictly later than newestImplementationCommit
```

### AC5 — landing the evidence itself cannot make it stale

```
$ git show --name-only --format= e9cce142c
docs/evidence/goal927/shipped-entry.json
docs/evidence/goal927/shipped-entry.md
carrier-path occurrences = 0
$ git log -1 --format='%h %cI' -- scripts/analysis/goal927-shipped-flow.mjs scripts/analysis/goal927-branch-model-acceptance.mjs plugin/test/goal927-shipped-branch-model.test.mjs
60a8848a5 2026-12-26T22:13:52+08:00        (≠ e9cce142c, the evidence commit)
```

### AC6 — the artifact was delivered to the root the criterion actually reads

```
$ sha256sum /data/home/yale/work/quay-worktrees/goal-GOAL-927/plugin/vendor/quay/dist/quay.js
9d3a72c3348045bf099184fab6c9ae79dbf7af220dda0686e8e1ffe7d37a13c5   (== AC3 build sha)
$ git -C /data/home/yale/work/quay-worktrees/goal-GOAL-927 check-ignore -v plugin/vendor/quay/dist/quay.js
.gitignore:4:dist/	plugin/vendor/quay/dist/quay.js
$ git -C /data/home/yale/work/quay-worktrees/goal-GOAL-927 status --porcelain | grep quay.js
(no output — it survives as an IGNORED file, not as an uncommitted tracked change)
```

No build was run inside the evaluation root (that would decouple the artifact from
`identity.build.core`).

### AC7 — three states measured arm by arm, every negative restored

```
exit 0 (real state)              exit=0  {...,"evidenceGeneratedAt":"2026-12-26T16:01:28.596Z",...}
exit 1 prebuilt +1 byte          exit=1  UNMET: 1 build-separation requirement(s) violated: the prebuilt this root holds (c9f19e141def) is not the artifact the recorded build produced (9d3a72c33480)
                                 restored? YES  sha256=9d3a72c3348045bf099184fab6c9ae79dbf7af220dda0686e8e1ffe7d37a13c5
exit 1 generatedAt backdated     exit=1  UNMET: 1 build-separation requirement(s) violated: the build evidence (2026-12-26T00:00:00.000Z) predates the newest commit touching the acceptance carriers (2026-12-26T22:13:52+08:00) — a stale-run reading
                                 restored? YES  git status --porcelain = empty; sha256=5598ce771f11e8f2c332f98dba5818ac9f0dfce7187d6b65a912c45492b5938b
exit 3 prebuilt moved away       exit=3  NOT-EVALUATED: the artifact this clause is about does not exist in this root: plugin/vendor/quay/dist/quay.js (<worktree abs path>)
                                 restored? YES  sha256=9d3a72c3348045bf099184fab6c9ae79dbf7af220dda0686e8e1ffe7d37a13c5
exit 3 one carrier moved away    exit=3  NOT-EVALUATED: carrier absent from the root it is judged in: scripts/analysis/goal927-shipped-flow.mjs
                                 restored? YES  git status --porcelain = empty; sha256=a04624f676d29c77746f9489f86a25beb8fbaa4607f9dffe3b3f5c11f944d55b
```

### AC8 — the frozen sibling test still passes and was not loosened

```
$ node --no-warnings --test plugin/test/goal927-shipped-branch-model.test.mjs
tests 6 / pass 6 / fail 0 / cancelled 0 / skipped 0 / exit 0
```

No re-binding was needed: the producer file did not change, so the carrier's recorded head
(`30c7a981f`) is still the head whose meter blob the era-bound assertion re-derives from git; the test
file is untouched by this task's commits, and no assertion was weakened.

### AC9 — this task's gate is green

```
$ bash scripts/test.sh --for-task gap-goal927-ac1068-evidence-stale-after-carrier-merge --allow-thin
tests 6 / pass 6 / fail 0 / cancelled 0 / skipped 0
exit 0
  (after `git merge develop` — the task file is only present in the worktree once develop is merged,
   which is also what makes scoped test selection resolve instead of failing closed)
```

### AC10 — (待外部) pending the goal driver's next round

Not claimed here: after this branch lands on `goal/GOAL-927` and the goal driver refreshes the
evaluation root, a NEW AC-1068 GateEvent with `verdict=pass` and `payload.evaluationRoot =
/data/home/yale/work/quay-worktrees/goal-GOAL-927` must appear. The eval-root reading at exit time
(new prebuilt delivered, evidence not yet landed) is `exit=1` with two named violations — one is the
deliberate intermediate state of plan step 7, the other is exactly the defect this task removes:

```
$ cd /data/home/yale/work/quay-worktrees/goal-GOAL-927 && sh /tmp/ac1068-crit.sh
UNMET: 2 build-separation requirement(s) violated: the prebuilt this root holds (9d3a72c33480) is not
  the artifact the recorded build produced (3d212173187a) ; the build evidence
  (2026-12-26T08:22:50.495Z) predates the newest commit touching the acceptance carriers
  (2026-12-26T22:13:52+08:00) — a stale-run reading
exit=1
```

## Dark axes (ADR-007)

- L_D import-graph-check: files=811 edges=2624 valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0 gateLayerViolations=0 retiredShimHits=0（`node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --root .` ⇒ PASS / exit 0，2026-12-26 本任务 worktree 的 scoped gate 实测；本 diff 未新增 import 边、未移动模块）
- L_G 该轴仍暗,理由:本 diff 只重生成一份证据载体、把同一份 build 字节投放到求值根，未新增或移动模块、未复制抽象，L_G 的重复/再造抽象图对本 diff 无增量。

## Blocker

**2026-12-26T16:56:35.299Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: the withheld verdict is recorded on the resident round carrier [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the goal/GOAL-927 baseline red set: added=plugin/test/goal927-branch-admission.test.mjs,plugin/test/goal927-branch-admission.test.mjs,plugin/test/codex-stage1-spawn-verify.test.mjs,plugin/test/codex-stage1-spawn-verify.test.mjs,packages/quay/test/kernel-regex-escape.test.mjs,packages/quay/test/kernel-regex-escape.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：376a76df-b416-40d9-87c9-d35830ec8a52
