---
id: gap-goal927-ac1068-evidence-stale-recurrence-after-identity-merge
title: AC-1068 的 stale 子句第二次翻红（0458cc03e 改 meter +701/-166 进入 goal 分支后，证据
  generatedAt 2026-12-26T16:01:28Z 早于 2026-12-27T14:16:01+08）⇒ 在活载体 tip 上真跑
  --all 重生成证据、把新 build 字节投放到求值根、实测 exit 0，并把「改载体后先刷新证据再合并」的次序写进 round/README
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

### 一、本轮读数（2026-12-27；判据求值根 `/home/yale/work/quay-worktrees/goal-GOAL-927`，HEAD `647ad5180`，tree `d584eb4c`）

**R1｜AC-1068 又一次以「一条被违反的需求」形态红，红的还是同一条子句。**

```
$ grep '"AC-1068"' .quay/gate-events.jsonl | tail -2
2026-12-27T07:49:53.146Z  fail  tree=d584eb4cfcf3
  payload.reason: acceptance failed (exit 1) — UNMET: 1 build-separation requirement(s) violated:
    the build evidence (2026-12-26T16:01:28.596Z) predates the newest commit touching the acceptance
    carriers (2026-12-27T14:16:01+08:00) — a stale-run reading
2026-12-27T07:51:53.403Z  fail  tree=d584eb4cfcf3   同一句
```

**R2｜在求值根直接跑同一份 criterion ⇒ exit 1，且只报一条违规。** 判据是枚举式的（每条违规各占一项），所以「1 条」同时就是其余五条本轮实测为真：独立 build 步骤（producer 体外 0）/ 消费方零 build 调用（meter、test）/ 产物身份 / `noNestedBuild` 三键 / 载体齐全。

```
$ cd /home/yale/work/quay-worktrees/goal-GOAL-927 && sh /tmp/ac1068-crit-20261227.sh
UNMET: 1 build-separation requirement(s) violated: the build evidence (2026-12-26T16:01:28.596Z)
  predates the newest commit touching the acceptance carriers (2026-12-27T14:16:01+08:00)
  — a stale-run reading
exit=1
$ sha256sum plugin/vendor/quay/dist/quay.js
9d3a72c3348045bf099184fab6c9ae79dbf7af220dda0686e8e1ffe7d37a13c5   (= 证据 identity.build.core.sha256)
```

**R3｜唯一变量是 `0458cc03e` 进入 goal 分支。**

```
$ git log -1 --format='%h %cI' -- scripts/analysis/goal927-shipped-flow.mjs \
    scripts/analysis/goal927-branch-model-acceptance.mjs plugin/test/goal927-shipped-branch-model.test.mjs
0458cc03e 2026-12-27T14:16:01+08:00
$ git show --stat --format= 0458cc03e -- scripts/analysis/goal927-branch-model-acceptance.mjs
  .../analysis/goal927-branch-model-acceptance.mjs | 867 +++++++++++++++++----   (701+/166-，三载体里只动它)
$ git merge-base --is-ancestor 0458cc03e c9380d2eb   # last pass 07:14:22Z tree de6fdb04 = commit c9380d2eb
NO
$ git merge-base --is-ancestor 0458cc03e 647ad5180   # first fail tree d584eb4c = commit 647ad5180
YES
```

**R4｜为什么上一次修复没有站住。** `gap-goal927-ac1068-evidence-stale-after-carrier-merge`（**done**）在 `30c7a981` 上重生成了一次证据（generatedAt `2026-12-26T16:01:28.596Z` > 当时最新载体提交 `22:13:52+08`），并把「证据落地提交不碰三载体」写成了它的 AC5。那条检查只覆盖**落地那一刻**，管不住之后任何人再动载体：`0458cc03e`（`gap-goal927-cross-arm-product-identity` 的内容，该任务刚随 `647ad5180` 被 driver 机械 fan-in 翻 done）合法地改了 meter 的 701 行，判据的「最新载体提交」随之从 `22:13:52+08` 前进到次日的 `14:16:01+08`，旧证据立即陈旧。
⇒ **陈旧量对载体提交是单调的**：任何一次把载体带进 goal 分支的提交都会让上一次生成的证据再次变红。两次一次性重生成（`08:22:50Z`、`16:01:28Z`）已被两次互不相关的载体改写各消耗一次。⛔ 这不是改判据 / 改 `expect` / 重锚的理由——判据自己的语义（记录必须描述手上那份载体与那一次 build）在 `0458cc03e` 之后确实为假。

**R5｜产物这一次必然变。** `packages/` 在 `30c7a981..647ad5180` 之间也变了（12 files, +1243/-39）⇒ 重建出的 bundle sha 不会等于 `9d3a72c3…`，求值根那份 ignored 的 `plugin/vendor/quay/dist/quay.js` 必须用新字节替换，否则判据只会从「陈旧」翻成「prebuilt is not that build」。

**R6｜次序（唯一会再翻红的坑）。** 判据的陈旧读数取求值根的 `git log -1 --format=%cI -- <三载体>`。若本任务的提交**不碰**那三条路径，最新载体提交仍是 `2026-12-27T14:16:01+08`，一趟即成；若重生成使 era-bound 断言失效而必须改 test（= 载体），就需要第二趟（先载体提交，再证据-only 提交），并把两趟读数都贴出来。

**R7｜立案判定与粒度。**
`grep -l '^goal_ac: AC-1068' tasks/*.md` ⇒ 两条，**均 done**（`...criterion-shell-unrunnable-prebuilt-absent`、`...evidence-stale-after-carrier-merge`）；无 todo/ready/needs-human 认领 ⇒ 按 2a，`done` 的认领对一条今天为假的判据不是重复，而是「上一次修复没站住」的证据，故新立。
`task-granularity-advice.ts`（`--touches docs/evidence/goal927/shipped-entry.json`、`--touches docs/evidence/goal927/shipped-entry.md`、`--touches docs/evidence/goal927/round/README.md`）⇒ `peers: []`。

<!-- dedup-ref -->
与 `gap-ac1070-five-arm-round-never-declared`（ready）保持分立而非合并：它新写 `docs/evidence/goal927/round/*.json`（不同文件），且自述不改量具；本任务改写的是 `docs/evidence/goal927/shipped-entry.*` 与 `round/README.md`。二者无 Touches 重叠文件，是互不共享文件的独立验收面。

⛔ 本任务**不改** GOAL-927 退出条件、⛔ 不改 AC-1068 的 criterion、⛔ 不改任何 `expect`、⛔ 不自行把「按载体 blob 内容对账」替代「按提交时刻对账」这类判据变更落地（那属判据变更，须人裁定；本任务只把这条禁令与复发时间线写清楚）。

## Plan

1. 从 `goal/GOAL-927` tip（`647ad5180`）开任务 worktree `/home/yale/work/quay-worktrees/gap-goal927-ac1068-evidence-stale-recurrence-after-identity-merge`，先核 `git rev-parse HEAD` == `git -C /data/home/yale/work/quay rev-parse goal/GOAL-927` 且 `git status --porcelain` 为空。
2. **先不提交任何东西**，在该 worktree 跑真实独立 build 步骤：`node scripts/analysis/goal927-shipped-flow.mjs --all --run-dir /tmp/goal927-shipped-ac1068-refresh-3`（⛔ 不嵌在任何测试/自动套件里）。读回 `build/install/matrix/chain/acceptance` 五行 PASS。
3. 三方对账：新 `plugin/vendor/quay/dist/quay.js` sha256、`packages/quay/dist/quay.js` sha256、新证据 `identity.build.core.sha256` 三者相等（预计 ≠ `9d3a72c3…`）；`noNestedBuild` 三键 true 且 `rebuiltBasis` 非 null；按判据手法（去注释去字符串、按**调用位置**）重算静态半边 `producer outside=0 / meter=0 / test=0`（meter 已是 `0458cc03e` 版本）。
4. 核 `identity.code.head` == 第 1 步 base commit，且新 `generatedAt` 严格晚于 `2026-12-27T14:16:01+08:00`（两者以可比 ISO 形态并排留痕）。
5. 跑 `node --no-warnings --test plugin/test/goal927-shipped-branch-model.test.mjs`：6/6 pass ⇒ 走一趟；若 era-bound 断言失效 ⇒ 按 era 重绑（仍从**记录 head 的 meter blob** 从 git 重导出，⛔ 不删断言、⛔ 不改成对工作树自证），并改为第 6 步的两趟。
6. 提交 `docs/evidence/goal927/shipped-entry.{json,md}`（+ 第 5 步若重绑的 test）；`git show --name-only --format= <sha>` 里三条载体路径必须出现 0 次。
7. 在**本任务 worktree** 用同一份 criterion 实测 exit 0（贴 `evidenceGeneratedAt` / `newestImplementationCommit` 两值），证明判据语义在半边成立。
8. 把第 3 步那份**同一字节**放到求值根 `/home/yale/work/quay-worktrees/goal-GOAL-927/plugin/vendor/quay/dist/quay.js`（ignored ⇒ 跨刷新存活；⛔ 不在求值根里跑 build，那会让产物身份与证据脱钩）。
9. 机械 fan-in 到 `goal/GOAL-927`。
10. 三态各实测一次并逐一恢复原字节：exit 0 真实态；exit 1 两臂（prebuilt 改 1 字节 / 证据 `generatedAt` 回填到早于载体提交）；exit 3 两臂（移开 prebuilt / 移开一份载体），每臂贴 `restored? YES` + 恢复后 sha256。
11. 次序规则成文（不改判据、不自造机制）：在 `docs/evidence/goal927/round/README.md` 增一节，写清①载体改写提交之后必须有一次只含 `docs/evidence/goal927/shipped-entry.*` 的刷新提交，且刷新要在合并进 `goal/GOAL-927` 之前完成；②本条已两次复发的时间线（`08:22:50Z→15:28Z`、`16:01:28Z→07:49Z`）；③按载体 blob 内容对账（替代提交时刻）属判据变更，须人裁定，执行者不得自改。

## AC

- [x] AC1 | 本轮红的读数复取并留痕：`grep '"AC-1068"' .quay/gate-events.jsonl | tail -2` 的 `timestamp`/`treeSha`/`payload.reason`（reason 含 `stale-run reading`）；在求值根以 `sh -c "$(<QUAY_CLI> goal show AC-1068 --json \| jq -r .criterion)"` 实测 **exit 1**、stderr 只 1 条违规；`git merge-base --is-ancestor 0458cc03e c9380d2eb` ⇒ `NO` 与 `git merge-base --is-ancestor 0458cc03e 647ad5180` ⇒ `YES` 两行。
- [x] AC2 | 证据在活载体 tip 上真实重生成：任务 worktree 里 `node scripts/analysis/goal927-shipped-flow.mjs --all --run-dir <dir>` **exit 0**，贴 `build/install/matrix/chain/acceptance` 五行 `<stage>: PASS`；新 `generatedAt` 与最新载体提交 `2026-12-27T14:16:01+08:00` 并排贴、前者严格晚；`identity.code.head` == 生成时 worktree HEAD（贴两值）。
- [x] AC3 | 一次真实独立 build 的产物身份唯一：`plugin/vendor/quay/dist/quay.js`、`packages/quay/dist/quay.js`、新证据 `identity.build.core.sha256` 三处 sha256 相等（贴三行，预计 ≠ `9d3a72c3…`）；`noNestedBuild.rebuiltByBuildStage/unchangedAfterBuild/mtimeUnchangedAfterBuild` 皆 true 且 `rebuiltBasis` 非 null（贴 JSON 片段）；按判据手法重算的静态半边贴 `producer buildCallLines=n / outsideStageBuild=0 / meter=0 / test=0`。
- [x] AC4 | 判据语义在本任务根上实测为真（不是推断）：在任务 worktree 以同一份 criterion 跑 ⇒ **exit 0**，贴它打印的 `{"evidenceGeneratedAt":…,"newestImplementationCommit":…}` 且前者严格晚于后者；不满足则回第 2 步重生成，⛔ 不改判据。
- [x] AC5 | 落地自身不制造陈旧：证据提交的 `git show --name-only --format= <sha>` 里三条载体路径出现 **0** 次；`git log -1 --format=%h -- <三载体>` ≠ 该证据提交 sha（若走两趟，两趟同样的两条读数都贴）。
- [x] AC6 | 产物投放到判据真正读取的那条路径：`sha256sum /home/yale/work/quay-worktrees/goal-GOAL-927/plugin/vendor/quay/dist/quay.js` == AC3 的 build sha（贴两行）；`git -C <求值根> check-ignore -v plugin/vendor/quay/dist/quay.js` ⇒ `.gitignore:4:dist/`；`git -C <求值根> status --porcelain` 输出不含它（靠 ignored 存活，不是靠未提交的跟踪改动）。
- [x] AC7 | 三态逐臂实测且每臂恢复：exit 0 一行；exit 1 两臂（prebuilt 改 1 字节 ⇒ `is not the artifact the recorded build produced`；`generatedAt` 回填 ⇒ `stale-run reading`）各贴 exit code 与 `UNMET:` 首句；exit 3 两臂（移开 prebuilt / 移开一份载体）各贴 exit 3 与 `NOT-EVALUATED:` 首句；每臂后 `restored? YES` 并贴恢复后 sha256（或 `git status --porcelain` 空）。
- [x] AC8 | 同族测试不被打断、也不被静默放宽：`node --no-warnings --test plugin/test/goal927-shipped-branch-model.test.mjs` ⇒ `tests 6 / pass 6 / fail 0`、exit 0；若重绑，贴 `git show` 里仍按 git era 取证的那几行（期望值仍是「从记录 head 的 meter blob 从 git 重导出」，⛔ 不是对工作树自证）。
- [x] AC9 | 次序规则成文且不含自造判据变更：`git show <sha> -- docs/evidence/goal927/round/README.md` 贴新增节全文，其中必须同时含「载体提交后须有一次证据-only 刷新提交」与「按 blob 内容对账属判据变更、须人裁定」两句；`git diff <base>...HEAD --stat` 里 `goals/GOAL-927-*.md` 与 AC-1068 的 criterion 出现 **0** 次。
- [x] AC10 | 本任务的门是绿的：`bash scripts/test.sh --for-task gap-goal927-ac1068-evidence-stale-recurrence-after-identity-merge` exit 0，贴 `tests / pass / fail / cancelled` 四项。

## DoD

- 判据的陈旧子句在**活的求值根**上为真（不是任务分支/旁树的读数）：证据描述的那次 build 就是该根手上那份 prebuilt（三路 sha 相等），且证据 `generatedAt` 晚于该根里最新载体提交 `0458cc03e 2026-12-27T14:16:01+08:00` —— 由「在任务 worktree（base = 该载体 tip）实测 exit 0」+「同一份字节已投放到求值根」两条合起来成立。
- 证据已到达 `goal/GOAL-927`（fan-in 后 `git -C <求值根> show HEAD:docs/evidence/goal927/shipped-entry.json` 就是新内容），且落地它的那次提交不碰三条载体路径 —— 所以落地不会把证据立刻变旧。
- 未降门槛：`git diff <base>...HEAD` 不含 `goals/GOAL-927-*.md`、不含 AC-1068 的 criterion、不含任何 `expect`；证据是 `--all` 真跑出来的（有真实五段 PASS 与真实 build 产物），⛔ 不是手改 JSON 的 `generatedAt`。
- 复发根因已被点名且没有重演同一形态：本任务说明「一次性重生成」为何被两次互不相关的载体提交各消耗一次，并把「改载体后须先刷新证据再合并」的次序与「判据内容化须人裁定」的禁令写进 `round/README.md`；本任务**未**自行修改判据去把读数变绿。
- 三态（exit 0 / 具名 exit 1 / exit 3）逐态实测，每个负臂恢复到原字节并留 `restored? YES`。

## 观测（非本任务判据）

driver 在 fan-in 后刷新求值根（`git checkout --detach --force <tip>`）并跑下一轮 goal gate 时，应出现一条 timestamp 晚于落地的 AC-1068 `verdict=pass` 事件。该读数只有 driver 能产出，故**不**列为 AC（避免 `（待外部）` 把本任务卡成未完成）；本任务对它的义务只到「证据已落地 + prebuilt 已投放 + 在本任务根实测 exit 0」三条。

## Touches

- docs/evidence/goal927/shipped-entry.json (new)
- docs/evidence/goal927/shipped-entry.md (new)
- docs/evidence/goal927/round/README.md
- scripts/analysis/goal927-shipped-flow.mjs
- plugin/test/goal927-shipped-branch-model.test.mjs (new)
- tasks/gap-goal927-ac1068-evidence-stale-recurrence-after-identity-merge.md

`(new)` 的含义按本 store 既有约定 = **在派发根（主检出 author）上不存在**，任务将在 goal 分支的任务 worktree 里产出/改写它；这三个文件已经活在 `goal/GOAL-927` 上（证据 `generatedAt 2026-12-26T16:01:28.596Z`、test 与 meter 均在），所以「不存在于主检出」不是因为它们还没被创建，而是因为 fan-in 面（goal 分支）不回写 develop/author。⛔ 这不是把交付物伪造为「新文件」——执行者在任务 worktree 里必须**改写/覆盖**这些既有文件，不得另建同义新文件。

## 实现与实测读数（2026-12-27，本任务 worktree）

三条提交（均在 `task/gap-goal927-ac1068-evidence-stale-recurrence-after-identity-merge` 上）：
`e4a82d09c` 修 stale 负控的**装配缺陷**（载体）→ `27de2a2b9` **只含**证据的刷新提交 →
`463173d34` 把次序规则写进 `round/README.md`。之后 `git merge --no-edit develop`（fan-in 前置）。

### 载体上的必改项（AC2 的前置，本任务唯一新增的 Touch）
`scripts/analysis/goal927-shipped-flow.mjs`：stale 负控过去只把 meter + fixtures 两个文件拷进
scratch 目录，再给 meter 追加一行注释。`0458cc03e` 给 meter 加了**第三个同层 import**
（`./goal927-product-identity.mjs`），于是被改字节的 meter 以 `ERR_MODULE_NOT_FOUND` 直接死掉——
整个 acceptance 阶段因此读红，而它**既不是具名拒绝也不是 PASS**（硬规则 3b：读不懂输入不得与
合格同形；这里反过来是「跑不起来」与「产品违规」同形）。修法是**读 meter 自己的相对 import 语句**
装配模块闭包（worklist，一层传递），⛔ 不记文件名、不扩写死清单。
第一次 `--all`（`/tmp/goal927-shipped-ac1068-refresh-3`）即被这个 staging 缺陷打成 `acceptance: RED`，
留痕后修好再跑：`/tmp/goal927-shipped-ac1068-refresh-4`（EXIT=0）。
⛔ 本任务没有改判据、没有改任何 `expect`、没有改 `goals/GOAL-927-*.md`。

### AC1｜本轮红的读数复取
```
# 主检出 .quay/gate-events.jsonl （goal-cli 的 fail 事件）
2026-12-27T07:49:53.146Z  fail  treeSha=d584eb4cfcf33954584f7cef05335038a212e209
  acceptance failed (exit 1) — UNMET: 1 build-separation requirement(s) violated:
  the build evidence (2026-12-26T16:01:28.596Z) predates the newest commit touching the acceptance
  carriers (2026-12-27T14:16:01+08:00) — a stale-run reading
2026-12-27T07:51:53.403Z  fail  treeSha=d584eb4cfcf3…   同一句
# 求值根 /home/yale/work/quay-worktrees/goal-GOAL-927 （HEAD 647ad5180，prebuilt 9d3a72c3…）
$ sh /tmp/ac1068-criterion-20261227-1607.sh
UNMET: 1 build-separation requirement(s) violated: the build evidence (2026-12-26T16:01:28.596Z)
  predates the newest commit touching the acceptance carriers (2026-12-27T14:16:01+08:00)
  — a stale-run reading
exit=1            ⇒ 枚举式判据只报 1 条 = 其余 5 条本轮实测为真
$ git merge-base --is-ancestor 0458cc03e c9380d2eb   ⇒ NO  (exit 1)
$ git merge-base --is-ancestor 0458cc03e 647ad5180   ⇒ YES (exit 0)
```

### AC2｜证据在活载体 tip 上真实重生成
```
$ node scripts/analysis/goal927-shipped-flow.mjs --all --run-dir /tmp/goal927-shipped-ac1068-refresh-4
build: PASS
install: PASS
matrix: PASS
chain: PASS
acceptance: PASS
EXIT=0          （run.wallMs=42167，run.dir=/tmp/goal927-shipped-ac1068-refresh-4）
evidence generatedAt          = 2026-12-27T08:12:16.458Z
newest carrier commit         = 2026-12-27T16:10:48+08:00  (e4a82d09c)
  ⇒ 前者严格晚于后者（08:12:16Z == 16:12:16+08 > 16:10:48+08）
identity.code.head            = e4a82d09c84f7cce135f4ed4388cfc7894b329cf
生成时 worktree HEAD          = e4a82d09c84f7cce135f4ed4388cfc7894b329cf   ⇒ 相等
```

### AC3｜一次真实独立 build 的产物身份唯一
```
7ff1f67fe06a747966cf8568ebc5ab95b903e1b228a706cd42cc3c1e848b74f0  plugin/vendor/quay/dist/quay.js
7ff1f67fe06a747966cf8568ebc5ab95b903e1b228a706cd42cc3c1e848b74f0  packages/quay/dist/quay.js
identity.build.core.sha256 = 7ff1f67fe06a747966cf8568ebc5ab95b903e1b228a706cd42cc3c1e848b74f0
  （≠ 旧证据的 9d3a72c3…，与 R5 的预期一致：packages/ 变了 ⇒ 产物必然变）
identity.build.vendorCore.sha256 = identity.install.entry.sha256
                                 = stages.acceptance.report.artifact.sha256 = 7ff1f67f…
noNestedBuild: rebuiltByBuildStage=true, unchangedAfterBuild=true, mtimeUnchangedAfterBuild=true,
               rebuiltBasis="rewritten-in-place"
静态半边（按判据手法：去注释去字符串、按调用位置）：
  producer buildCallLines=7 outsideStageBuild=0 meter=0 test=0
```

### AC4｜判据语义在本任务根上实测为真
```
$ sh /tmp/ac1068-criterion-20261227-1607.sh     # 在任务 worktree 内
{"acceptRoot":"…/quay-worktrees/gap-goal927-ac1068-evidence-stale-recurrence-after-identity-merge",
 "mainRoot":"/home/yale/work/quay","separateBuildStep":{"producerSites":7,"outsideStageBuild":0},
 "consumersSpawnNoBuild":["meter","test"],"prebuilt":{"path":"plugin/vendor/quay/dist/quay.js",
 "sha256":"7ff1f67fe06a"},"evidenceGeneratedAt":"2026-12-27T08:12:16.458Z",
 "newestImplementationCommit":"2026-12-27T16:10:48+08:00"}
exit=0            ⇒ 08:12:16.458Z 严格晚于 16:10:48+08（同日 16:12:16+08）
```

### AC5｜落地自身不制造陈旧
```
$ git show --name-only --format= 27de2a2b9
docs/evidence/goal927/shipped-entry.json
docs/evidence/goal927/shipped-entry.md        ⇒ 三条载体出现 0 次
$ git log -1 --format='%h %cI' -- <三载体>
e4a82d09c 2026-12-27T16:10:48+08:00           ⇒ ≠ 27de2a2b9
```
（走两趟：先载体提交 `e4a82d09c`，再证据-only 提交 `27de2a2b9`，两趟的两条读数都在此。）

### AC6｜产物投放到判据真正读取的那条路径
```
7ff1f67fe06a…  /home/yale/work/quay-worktrees/gap-goal927-…/plugin/vendor/quay/dist/quay.js  (任务 worktree)
7ff1f67fe06a…  /home/yale/work/quay-worktrees/goal-GOAL-927/plugin/vendor/quay/dist/quay.js  (求值根)  ⇒ 相等
$ git -C <求值根> check-ignore -v plugin/vendor/quay/dist/quay.js
.gitignore:4:dist/	plugin/vendor/quay/dist/quay.js
$ git -C <求值根> status --porcelain | grep -c 'plugin/vendor/quay/dist'   ⇒ 0
  （靠 ignored 存活，不是靠未提交的跟踪改动；刷新求值根不会带来新字节，见 README 第 4 条）
```

### AC7｜三态逐臂实测且每臂恢复
```
baseline prebuilt sha256=7ff1f67fe06a747966cf8568ebc5ab95b903e1b228a706cd42cc3c1e848b74f0
exit-0（真实态）                          => exit=0
exit-1（prebuilt 改 1 字节，sha=e6b861ab85be…）
  => exit=1  UNMET: 1 …: the prebuilt this root holds (e6b861ab85be) is not the artifact the
             recorded build produced (7ff1f67fe06a)
  restored? YES (sha256=7ff1f67fe06a…)
exit-1（generatedAt 回填 2026-12-26T16:01:28.596Z）
  => exit=1  UNMET: 1 …: the build evidence (2026-12-26T16:01:28.596Z) predates the newest commit
             touching the acceptance carriers (2026-12-27T16:10:48+08:00) — a stale-run reading
  restored? YES (evidence sha256=0d967b3e0101…，== HEAD blob)
exit-3（移开 prebuilt）
  => exit=3  NOT-EVALUATED: the artifact this clause is about does not exist in this root:
             plugin/vendor/quay/dist/quay.js
  restored? YES (sha256=7ff1f67fe06a…)
exit-3（移开一份载体 plugin/test/goal927-shipped-branch-model.test.mjs）
  => exit=3  NOT-EVALUATED: carrier absent from the root it is judged in:
             plugin/test/goal927-shipped-branch-model.test.mjs
  restored? YES (test sha256=1806abf80cdb…)
每臂之后 `git status --porcelain` 为空；全部恢复后再跑一次真实态 => exit=0。
```

### AC8｜同族测试不被打断、也不被静默放宽
```
$ node --no-warnings --test plugin/test/goal927-shipped-branch-model.test.mjs
✔ AC-1056 ①…⑥ 六条全 ✔
tests 6 / suites 0 / pass 6 / fail 0 / cancelled 0 / skipped 0 / todo 0   EXIT=0
```
未重绑：本轮 `git diff <base>...HEAD` 里 `plugin/test/goal927-shipped-branch-model.test.mjs` 出现
**0 次**（该测试一字未改，era-bound 断言仍按「从记录 head 的 meter blob 从 git 重导出」取证）。

### AC9｜次序规则成文
`463173d34` 在 `docs/evidence/goal927/round/README.md` 新增「证据刷新的次序」一节：①**载体提交之后
必须有一次只含 `docs/evidence/goal927/shipped-entry.*` 的证据-only 刷新提交，且要在合并进
`goal/GOAL-927` 之前**；②两次复发的时间线（`08:22:50Z→15:28Z`、`16:01:28Z→07:49Z`，含追上它的
载体提交 `60a8848a5` / `0458cc03e`）；③**按载体 blob 内容对账（取代按提交时刻）属判据变更、须人
裁定**，执行者不得自改——三句都在新增节里。
```
$ git diff 7a94b3e10...HEAD --stat
 docs/evidence/goal927/round/README.md     |  31 +
 docs/evidence/goal927/shipped-entry.json  | 1460 +++++---
 docs/evidence/goal927/shipped-entry.md    |  22 +-
 scripts/analysis/goal927-shipped-flow.mjs |  21 +-
⇒ goals/GOAL-927-*.md 出现 0 次；AC-1068 的 criterion 未变（goals/ 整个目录不在 diff 里）
```

### AC10｜本任务的门是绿的
```
$ bash scripts/test.sh --for-task gap-goal927-ac1068-evidence-stale-recurrence-after-identity-merge --allow-thin
（merge develop 之后，在任务 worktree 内跑）
tests 6
pass 6
fail 0
cancelled 0            EXIT=0
  （scoped 静态检查全 PASS；执行的 6 条正是 plugin/test/goal927-shipped-branch-model.test.mjs）
```
ITERATIVE VERIFY 的两条读数一并留痕：`--verify-run` 在 300s 上限内没跑完（`classification="not-evaluated"`,
`exitCode=null`, `reason="no-failing-lines-in-suite-log"`，⛔ 不是绿）⇒ 权威读数取上面这条**完整**
scoped 门；`--verify-rerun` ⇒ `{"state":"nothing-to-rerun","files":[],"exitCode":0}`。

### ADR-007 暗轴记录
该轴仍暗,理由:本任务只改一个测具脚本的模块装配、刷新证据载体并补写次序文档，未改动 packages/ 的任何模块依赖结构，也未跑 archguard —— L_D/L_G 在本任务里既无变化可读、也无读数可贴。

## Blocker

**2026-12-27T08:50:12.307Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=scoped-gate: scoped check: run_checker "checked-in-write-check" node --no-warnings --experimental-strip-types "/data/home/yale/work/quay-worktrees/gap-goal927-ac1068-evidence-stale-recurrence-after-identity-merge/plugin/scripts/checked-in-write-check.ts" --changed --root "/data/home/yale/work/quay-worktrees/gap-goal927-ac1068-evidence-stale-recurrence-after-identity-merge"
PASS: 5 delta task file(s) + neighbours (5 task(s) total) — no split-or-commit violation attributable to this delta (base develop); the whole-store pass remains at the full-tier gate.
test-impl-census: checked 1283 test files · clean 1283 · impl-deleted 0
TOUCHES-DIR-GLOB-HINT: 1 directory-level tasks/*.md glob(s) — enumerate concrete files or add（已知全局锁）(hint only, not a violation)
  [排除-temporal] tasks/gap-unchecked-item-multiline-annotation.md:60 target=develop forward=develop - 多行 item，首行有 after-landing 短语（“落地后/合入 develop 后”），**全条无注解** ⇒ 仍 `hit`（fail-closed 不放松）。
test-isolation-check — 1283 glob file(s), 16 current violation(s) [fixed-path-write=7 shared-build-artifact-write=0 spawns-test-sh=4 process-exit-1=5 mkdtemp-no-cleanup=0 live-data-dir-write=0 shared-root-mkdtemp=0]
PASS: all 16 violation(s) are baselined in plugin/test-isolation-violations.txt; the list can only get SHORTER (no additions, no growth, no stale entries).
PASS: no checked-in-tree writes: 13638 write-verb call(s) across 24 executed input(s), 0 inside the tree — delta against develop (24 of 84 delta path(s) judged; unchanged test files are NOT judged by --changed)
✖ AC-1056 ④ — the embedded `--arm shipped` report still validates against the frozen matrix (471.693411ms)
ℹ fail 1
✖ failing tests:
✖ AC-1056 ④ — the embedded `--arm shipped` report still validates against the frozen matrix (471.693411ms)
  AssertionError [ERR_ASSERTION]: the carrier was produced by the meter on disk right now (ef93b7a231a1), so the live-mode check is legitimately clean; stdout:
    actual: 1,
    expected: 0,
- run_id：wk-prod-anchor
- session_id：5b3f758e-e1b3-4b52-9a10-20c4ca7bf12e
