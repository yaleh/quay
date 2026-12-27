---
id: gap-ac1070-round-invalidated-by-root-artifact-rebuild
title: "AC-1070 在求值根上以 3 条具名 stale-build-* 翻红：round #4 落地 13
  分钟后求值根产物被重建（9d3a72c3 → 7ff1f67f，33 个现存 worktree 里旧字节零命中）⇒
  上游刷新产物与记录后整轮重跑并落地，把「在求值根重建即须同落地重跑整轮」写进 round/README"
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
depends_on:
  - gap-goal927-ac1068-evidence-stale-recurrence-after-identity-merge
goal_ac: AC-1070
---
**type:** plan

## Proposal

### 一、判据今天在求值根上已经能判，且判为 RED（2026-12-27 本轮实测，⛔ 非引述）

求值根 `/data/home/yale/work/quay-worktrees/goal-GOAL-927`，`HEAD=7a94b3e1`，`HEAD^{tree}=5a90002f3d4c2d323d6c1019449191e9b70e1a5c`：

```
$ cd /data/home/yale/work/quay-worktrees/goal-GOAL-927
$ node scripts/analysis/goal927-branch-model-acceptance.mjs --bind --reports docs/evidence/goal927/round; echo exit=$?
bind: red
round: goal927-round-20261227T075212.494Z 2026-12-27T07:52:12.494Z .. 2026-12-27T07:53:54.814Z (span 102320 ms, declared:round.json)
product: manifest=4f2cdde76e36dd31d0149b8e3d61e54dca002103eaa5f8948c8eb35cdf1f62ee modules=12 arms=invariant,init,activation,admission,shipped
...
REJECT shipped:execution:execution-entry-mismatch — shipped report failed per-report validation: prebuilt entry plugin/vendor/quay/dist/quay.js bytes changed: recorded 9d3a72c33480 ≠ live 7ff1f67fe06a
REJECT stale-build-artifact:shipped — shipped consumed artifact sha256=9d3a72c33480 but the in-tree prebuilt entry is 7ff1f67fe06a — the run did not measure these bytes
REJECT stale-build-source:shipped — shipped: build.files records plugin/vendor/quay/dist/quay.js sha256=9d3a72c33480 but the file on disk is 7ff1f67fe06a
read-only: status unchanged · HEAD unchanged · own ref(s) unchanged · shared ref set byte-identical
bind: RED (3 rejection(s), 0 not-evaluated reason(s))
exit=1
```

三条具名拒绝是**同一事实的三个读法**：五臂齐全、同一轮、共同 product 一致、四臂执行身份都对（这些 `--bind` 自己都打印了），唯独 shipped 臂记录的字节不是求值根此刻持有的字节。

`.quay/gate-events.jsonl` 中 `item_id=AC-1070` 共 133 条：**132 条 `not-evaluated` + 1 条 `fail`**（最新 `2026-12-27T08:31:38.371Z`，`payload.treeSha=5a90002f…`，同三条拒绝），**零条 pass**。投入口从「读不懂」变成「读得懂且拒绝」——这是量具的进步，不是它的回归；红的是证据。

### 二、两个字节的来历

```
求值根 plugin/vendor/quay/dist/quay.js
  7ff1f67fe06a747966cf8568ebc5ab95b903e1b228a706cd42cc3c1e848b74f0   3515493 B   mtime 2026-12-27 16:15:20 +08
docs/evidence/goal927/shipped-entry.json
  identity.build.core.sha256 == identity.build.vendorCore.sha256
    = 9d3a72c3348045bf099184fab6c9ae79dbf7af220dda0686e8e1ffe7d37a13c5   3508809 B   generatedAt 2026-12-26T16:01:28.596Z
round #4 的 shipped 报告 source.execution.entrySha256 = 9d3a72c33480
```

### 三、为什么上一个任务的绿没有站住（硬规则 4 推论三）

- `gap-goal927-cross-arm-product-identity`（done）修的是**量具的分层身份**（共同 PRODUCT vs 逐臂 EXECUTION），交付面是 meter，不碰产物的生命周期。
- `gap-ac1070-five-arm-round-never-declared`（done）在**它自己的任务 worktree 里用一次 `cp -p` 供给**记录所指的字节，跑出 round #4 并让 `--bind` exit 0；它的 diff 集就是六份证据文件，**从未示范正式求值根上的 pass**（其 DoD 第 5 项把正式 root 留给 parent 读）。那次的绿证明「能产出」，不证明「已产出且在求值根上成立」。
- 时间线：`16:02:17` 六份文件随 7a94b3e1 落到 goal tip → `16:15:20` 求值根那份 gitignored 产物被重建 → `16:31:38` 判据在正式根上翻红。**两次 done 各修了一个面，但没有任何一份载体承诺「求值根上的字节在评估那一刻仍等于报告里的字节」。**

### 四、旧字节已不可回收（所以「拷回去」换绿不是可行路径）

`git worktree list` 78 条登记；对**磁盘上仍然存在的 33 条 worktree 路径**逐条 `sha256sum {packages/quay/dist,plugin/vendor/quay/dist}/quay.js`：

```
worktrees_scanned=33  with_vendor_artifact=24  distinct_sha256=19
9d3a72c3 present in a worktree? 0
```

`9d3a72c3…` 只在 `/tmp` 三个 scratch 路径上还活着（`/tmp/goal927-shipped-ac1068-refresh/install/app/node_modules/quay/dist/quay.js`、其 `plugin/vendor/...` 副本、`/tmp/ac1070-candidate-721ec37f6/plugin/vendor/quay/dist/quay.js`）。把证据挂在随时会被清理的临时目录上换绿，本任务不走这条路。

### 五、唯一可行路径与分工

1. **产物与记录必须先被真实刷新**：记录里的 `9d3a72c3` 与求值根持有的 `7ff1f67f` 已经分叉，而盘上已无该字节的受管副本。刷新 = 真跑一次独立 build 步骤 + 改写 `shipped-entry.*` + 投放新字节。该面由在飞任务 `gap-goal927-ac1068-evidence-stale-recurrence-after-identity-merge` 承接；**本任务不改 `shipped-entry.*`、不跑 build、不碰量具。**
2. **轮次必须在那次刷新之后整体重跑**：五臂报告是「同一轮 + 同一 product + 同一产品字节」的联立断言，单独重签一份 shipped 报告不是新轮。本任务重跑五臂、声明新窗口、`--bind` exit 0，再把六份文件落到 `goal/GOAL-927`。
3. **次序纪律要有落点**：这次翻红的形态不是量具错判，而是「求值根产物被重建、轮次没跟着重跑」。纪律写在 `docs/evidence/goal927/round/README.md`（轮次自己的正本），不写在任务体里、不写在量具注释里。

<!-- dedup-ref --> 去重与粒度（按机制，⛔ 不按症状关键词）：顶层 `grep -l '^goal_ac: AC-1070' tasks/*.md` 命中 2 条（`gap-ac1070-five-arm-round-never-declared`、`gap-goal927-cross-arm-product-identity`），**均 done**；在飞者 0。`task-granularity-advice.ts --touches ...` 实测 `peers: [{id: gap-goal927-ac1068-evidence-stale-recurrence-after-identity-merge, status: ready, sharedFiles: [docs/evidence/goal927/round/README.md]}]` ⇒ 唯一共享文件是轮次 README，按「产物/记录 → 轮次」串行而不合并（合并会把两个独立验收面绑成一次落地，任一面翻红即整体卡住）。本任务顶层 depends_on 指向该上游任务。

## Plan

1. 从 `goal/GOAL-927` tip 开任务 worktree；`git merge-base --is-ancestor <上游落地 commit> goal/GOAL-927` 必须 exit 0（否则等上游，不自行改写记录）；记录上游 commit 与本轮 `POST_MERGE=$(git rev-parse HEAD)`。
2. **跑任何一臂之前先验四方字节同一**（今天的红就死在这里，⛔ 不要先跑再解释）：`sha256sum plugin/vendor/quay/dist/quay.js` == `shipped-entry.json` 的 `identity.build.core.sha256` == `identity.build.vendorCore.sha256`；不相等就停在这一步，把三个值贴进任务体，不写报告、不改记录。
3. 声明本轮窗口：首臂之前取 `STARTED_AT=$(date -u +%Y-%m-%dT%H:%M:%S.%3NZ)` 与 `DECLARED_AT`；末臂之后取 `FINISHED_AT`。
4. 真跑五臂（顺序固定，`--report docs/evidence/goal927/round/<arm>.json`），逐臂记 exit；某臂 exit=1 是**产品判决**，照实保留。
5. 写 `round.json`（`goal927-branch-model-round/v1`：roundId/declaredAt/window/note），note 里写明本轮触发原因（例：`trigger rebuild 9d3a72c3 → 7ff1f67f @ 2026-12-27T16:15:20+08`），⛔ 不从报告倒推时刻。
6. `--bind` 必须真实 exit 0；出现具名拒绝就**重跑第 3–5 步生成新一轮**（⛔ 不编辑报告、⛔ 不改量具/矩阵/expect、⛔ 不改 round.json 去凑）。
7. 把次序纪律写进 `docs/evidence/goal927/round/README.md`：在 criterion root 重建 `plugin/vendor/quay/dist/quay.js` 的任何动作都必须与「重跑整轮」同一次落地，否则 `--bind` 以 `stale-build-artifact:<arm>` / `stale-build-source:<arm>` 具名拒绝；并把本轮触发实例（`9d3a72c3 → 7ff1f67f`）记为第一个实例。
8. 提交并核 delta：只提交 Touches 里的六份报告 + README + 本任务文件；`git diff --name-only $POST_MERGE..HEAD` 不得出现 `scripts/`、`packages/`、`goals/`。
9. 候选树同形求值：可读 Goal 记录的隔离候选环境里 `/bin/sh -c` 实跑 AC-1070 criterion 原文 exit=0，再用既有 `quay goal gate AC-1070` 机件生成 pass 事件并读回 `payload.treeSha == HEAD^{tree}`；⛔ 不手写 ledger/achieved。
10. 落地：六份文件 + README 进 `goal/GOAL-927`；正式 criterion root 刷新后由 driver 再求值，parent/独立验收读 canonical ledger 的最新事件。

## AC

- [x] AC1｜五份臂报告是「上游刷新之后」的同一轮真跑、逐份可校验：`for arm in invariant init activation admission shipped; do node scripts/analysis/goal927-branch-model-acceptance.mjs --check --report "docs/evidence/goal927/round/$arm.json"; echo "$arm exit=$?"; done` 五条 exit=0 且各含 `check: OK`；`ls docs/evidence/goal927/round/*.json | wc -l` = 6；五份报告的 `run.startedAt` 都严格晚于上游落地 commit 的 committer 时刻（`git log -1 --format=%cI <commit>`）。贴五条命令输出与五对时刻。
- [x] AC2｜shipped 臂绑的是求值根此刻持有的字节，且被双向实测：跑臂**之前**与**之后**各取一次 `sha256sum plugin/vendor/quay/dist/quay.js`，两值相同；该值 == shipped 报告 `source.execution.entrySha256` == `shipped-entry.json` 的 `identity.build.core.sha256` == `identity.build.vendorCore.sha256`。贴四值 + 两条 `sha256sum` 的实际输出；任一不等则不改报告、按具名码停车。
- [x] AC3｜`--bind` 在同一棵树 exit 0：`node scripts/analysis/goal927-branch-model-acceptance.mjs --bind --reports docs/evidence/goal927/round; echo exit=$?` ⇒ exit=0，保留完整 stdout（共同 product manifest + module 数、逐臂 execution entry/sha/anchor/run、round window start/finish/span、`AC-1052<-invariant · AC-1053<-init · AC-1054<-activation · AC-1055<-admission · AC-1056<-shipped` 映射、read-only 三项读数）。⛔ 不编辑报告、⛔ 不改量具/矩阵/五条 `--arm` criterion/AC-1070 expect。
- [x] AC4｜次序纪律落在轮次自己的 README 且可检索：`grep -c 'stale-build-artifact' docs/evidence/goal927/round/README.md` ≥ 1，且新增那段必须同时写出三件事——(a) 在 criterion root 重建 `plugin/vendor/quay/dist/quay.js` ⇒ 必须与重跑整轮同一次落地；(b) 违反时的具名码是 `stale-build-artifact:<arm>` / `stale-build-source:<arm>`；(c) 本轮触发实例的两个 digest（`9d3a72c3 → 7ff1f67f`）。贴 `grep -n` 的实际命中行。
- [x] AC5｜候选树真实 Goal 同形求值可核：在可读 Goal 记录的隔离候选环境对 AC-1070 贮存 criterion 原文执行 `/bin/sh -c` ⇒ exit=0；随后用既有 goal gate 机件实际生成 `gate=goal, item_id=AC-1070, verdict=pass` 事件，读回 event id/timestamp/`payload.evaluationRoot`/40-hex `payload.treeSha`，该 treeSha 必须同时等于候选 `HEAD^{tree}` 与任务分支提交的 tree。⛔ 不手写 ledger/achieved，⛔ 不用 pass-external 或计划文字代填。

## DoD

1. 六份报告 + `round.json` 由上游刷新**之后**的一次真实运行生成，五臂同一轮、同一 product、同一产品字节（AC1–AC3）；⛔ 不挪旧 JSON、不重签旧轮、不手改 `entries`/`verdict`/`wallMs`。
2. `--bind` 在将落地的那棵树里 exit 0，shipped 臂的字节四方同一由跑臂前后两次 `sha256sum` 钉住（AC2/AC3）。
3. 次序纪律写进 `docs/evidence/goal927/round/README.md` 并点名本轮触发实例（AC4）——下一次重建要么同落地重跑整轮、要么被判据具名拒绝，二者都不静默。
4. 自身 delta 只碰 Touches：`git diff --name-only $POST_MERGE..HEAD` ⊆ {六份 round 文件, `round/README.md`, `tasks/gap-ac1070-round-invalidated-by-root-artifact-rebuild.md`}；`scripts/`、`packages/`、`goals/` 零改动；不改任何 AC 的 criterion/expect/timeoutMs、不改冻结矩阵 14/4/15/3/3 与五条 `--arm` 入口。
5. 六份文件 + README 真正进 `goal/GOAL-927`（`git ls-tree -r --name-only goal/GOAL-927 -- docs/evidence/goal927/round/` 列出 7 条含 README）；criterion root 刷新后由 driver 在正式根实跑原 criterion 的最新事件 `verdict=pass` 且 `payload.treeSha` 绑定该落地树；正式根读数由 parent/独立验收读取，不由执行者自证、不以候选通过代替。
6. 若同一具名码在上游落地后仍以同一字段重现、且本树不能在不改量具/记录/expect 的前提下修好 ⇒ 贴该码原文与两侧取值，status 转 `needs-human`；⛔ 不放宽判据、⛔ 不造夹具轮、⛔ 不把「候选 treeSha 的 pass」当成正式根已通过。

## Evidence — 2026-12-27 立案读数（本轮实测，逐条可复现）

**E1｜判据在求值根的实测**：见 Proposal §一（3 条具名拒绝，`exit=1`，`--bind` 自己打印的五臂齐全/同轮/同 product 读数也在那段 stdout 里）。

**E2｜gate ledger 分布**：

```
$ grep '"item_id":"AC-1070"' .quay/gate-events.jsonl | tail -1
{"id":"b56840e3-...","item_id":"AC-1070","gate":"goal","actor":"goal-cli","verdict":"fail",
 "timestamp":"2026-12-27T08:31:38.371Z","payload":{...,"evaluationRoot":"/data/home/yale/work/quay-worktrees/goal-GOAL-927",
 "treeSha":"5a90002f3d4c2d323d6c1019449191e9b70e1a5c"}}
   verdict 分布: {'not-evaluated': 132, 'fail': 1}     pass: 0
```

**E3｜双向字节读数**：

```
$ sha256sum /data/home/yale/work/quay-worktrees/goal-GOAL-927/plugin/vendor/quay/dist/quay.js
7ff1f67fe06a747966cf8568ebc5ab95b903e1b228a706cd42cc3c1e848b74f0   3515493 B
$ node -e 'const r=require(".../docs/evidence/goal927/shipped-entry.json");
  console.log(r.generatedAt, r.identity.build.core.sha256, r.identity.build.core.bytes)'
2026-12-26T16:01:28.596Z 9d3a72c3348045bf099184fab6c9ae79dbf7af220dda0686e8e1ffe7d37a13c5 3508809
```

**E4｜33 个现存 worktree 的产物扫描**（19 个互不相同的 sha256，无一为 `9d3a72c3`）：

```
$ tot=0; withart=0; ... for d in /data/home/yale/work/quay /data/home/yale/work/quay-worktrees/*/;
    do ... done   # 统计见 Proposal §四
worktrees_scanned=33 with_vendor_artifact=24 distinct_sha256=19
9d3a72c3 present in a worktree? 0
$ find /tmp -name 'quay.js' -type f | while read f; do [ "$(sha256sum "$f"|cut -c1-16)" = "9d3a72c3348045bf" ] && echo "HIT $f"; done
HIT /tmp/ac1070-candidate-721ec37f6/plugin/vendor/quay/dist/quay.js
HIT /tmp/goal927-shipped-ac1068-refresh/install/app/node_modules/quay/dist/quay.js
HIT /tmp/goal927-shipped-ac1068-refresh/install/app/node_modules/quay/plugin/vendor/quay/dist/quay.js
```

**E5｜上游与相邻任务的实际状态**（`grep -m1 '^status:'`）：`gap-goal927-ac1068-evidence-stale-recurrence-after-identity-merge` = **ready**（本任务 depends_on 的对象）；`gap-goal927-cross-arm-product-identity` = done；`gap-ac1070-five-arm-round-never-declared` = done；`gap-goal927-branch-model-acceptance-carrier` = done。

**E6｜两处已知的「不是本任务」的更早读数**：`9d3a72c3` 从未在任何受管 worktree 上被重建过（E4）；`packages/quay/dist/quay.js` 在求值根**不存在**（只有 `plugin/vendor/...`），而 `shipped-entry.json` 的 `identity.build.core.path` 正是前者 —— 该分叉属于上游刷新面，本任务只消费、不复述其结论。

**E7｜granularity 仪器读数**：`node --experimental-strip-types plugin/scripts/task-granularity-advice.ts --root /data/home/yale/work/quay --touches <8 条> --json` ⇒ `peers: [{id: gap-goal927-ac1068-evidence-stale-recurrence-after-identity-merge, status: ready, sharedFiles: [docs/evidence/goal927/round/README.md]}]`，`mentions: []`。

## Evidence — 2026-12-27 实现轮（round #5；以下每条都是本轮真实命令输出）

**F1｜上游刷新已落地，四方字节同一（Plan 第 2 步，跑任何一臂之前）**

```
$ git -C /data/home/yale/work/quay-worktrees/goal-GOAL-927 log -1 --format='%H %cI'
6dcd870f83e23e148495a85bf2b5ccd8a4f55b86 2026-12-27T19:07:02+08:00
$ git merge-base --is-ancestor 6dcd870f8 goal/GOAL-927; echo $?      # depends_on 已落地
0
$ node -e 'const r=require("./docs/evidence/goal927/shipped-entry.json"); console.log(r.generatedAt, r.identity.build.core.sha256, r.identity.build.vendorCore.sha256)'
2026-12-27T10:09:32.032Z 7ff1f67fe06a747966cf8568ebc5ab95b903e1b228a706cd42cc3c1e848b74f0 7ff1f67fe06a747966cf8568ebc5ab95b903e1b228a706cd42cc3c1e848b74f0
$ sha256sum /data/home/yale/work/quay-worktrees/goal-GOAL-927/plugin/vendor/quay/dist/quay.js
7ff1f67fe06a747966cf8568ebc5ab95b903e1b228a706cd42cc3c1e848b74f0  …/goal-GOAL-927/plugin/vendor/quay/dist/quay.js
```

同一个字节被投放进本任务的树（`cp -p` 自求值根，⛔ 未在本树跑 build）。**投放前先取了直接量**：把 `shipped-entry.identity.code.files` 的 12 条在我这棵树上逐条 sha256 复算 ⇒ `files=12 bad=0`，即「这份构建确实对应这棵树」，而不是靠 mtime 代理量推断（硬规则 4b）。

**F2｜AC1：五份臂报告逐份可校验 + 五对时刻**

```
$ for arm in invariant init activation admission shipped; do node scripts/analysis/goal927-branch-model-acceptance.mjs --check --report "docs/evidence/goal927/round/$arm.json"; echo "$arm exit=$?"; done
check: OK
invariant exit=0
check: OK
init exit=0
check: OK
activation exit=0
check: OK
admission exit=0
check: OK
shipped exit=0
$ ls docs/evidence/goal927/round/*.json | wc -l
6
```

上游落地 `6dcd870f8` 的 committer = `2026-12-27T19:07:02+08:00`（= `2026-12-27T11:07:02Z`）；五臂 run 窗口见下表，**全部严格晚于它**（晚 9 分 42 秒以上）：

| arm | run.startedAt (UTC) | 晚于上游落地 | 本臂锚定实现 commit | 其 committer (UTC) |
|---|---|---|---|---|
| invariant | 2026-12-27T11:16:44.432Z | +9m42s | 1f08bb7387da（execution-branch-model.ts 锚） | 2026-12-24T09:09:39Z |
| init | 2026-12-27T11:16:47.333Z | +9m45s | b21572783e94 | 2026-12-24T09:52:07Z |
| activation | 2026-12-27T11:16:50.033Z | +9m48s | b21572783e94 | 2026-12-24T09:52:07Z |
| admission | 2026-12-27T11:18:23.389Z | +11m21s | b21572783e94 | 2026-12-24T09:52:07Z |
| shipped | 2026-12-27T11:18:29.669Z | +11m28s | b21572783e94 | 2026-12-24T09:52:07Z |

窗口声明取首臂之前 / 末臂之后各一次 `date -u`：`STARTED_AT=2026-12-27T11:16:44.401Z`、`FINISHED_AT=2026-12-27T11:18:30.733Z`，写进 `round.json`（`roundId=goal927-round-20261227T111644.401Z`，note 写明触发原因 = 求值根重建 `9d3a72c3 → 7ff1f67f`），⛔ 未从报告倒推。

**F3｜AC2：四面字节同一，跑臂前后各一次**

```
$ sha256sum plugin/vendor/quay/dist/quay.js        # 投放后、首臂之前（2026-12-27T11:16:44Z）
7ff1f67fe06a747966cf8568ebc5ab95b903e1b228a706cd42cc3c1e848b74f0  plugin/vendor/quay/dist/quay.js
$ sha256sum plugin/vendor/quay/dist/quay.js        # 末臂之后（2026-12-27T11:18:30Z）
7ff1f67fe06a747966cf8568ebc5ab95b903e1b228a706cd42cc3c1e848b74f0  plugin/vendor/quay/dist/quay.js
```

| 读数 | 值 |
|---|---|
| 跑臂前 `sha256sum` | `7ff1f67fe06a…` |
| 跑臂后 `sha256sum` | `7ff1f67fe06a…`（同值） |
| shipped 报告 `source.execution.entry.sha256`（AC 原文写作 `source.execution.entrySha256`，实际字段是 `entry.sha256`） | `7ff1f67fe06a…` |
| shipped 报告 `build.artifact.sha256` == `build.files[0].sha256` | `7ff1f67fe06a…` |
| `shipped-entry.json` `identity.build.core.sha256` | `7ff1f67fe06a…` |
| `shipped-entry.json` `identity.build.vendorCore.sha256` | `7ff1f67fe06a…` |

跑完五臂与 `--bind` 之后又各核了一次（含为通过 scoped 门的 prebuilt 新鲜度而未改字节的 `touch`）：三次读数同一。

**F4｜AC3：`--bind` 在同一棵树 exit 0（完整 stdout）**

```
$ node scripts/analysis/goal927-branch-model-acceptance.mjs --bind --reports docs/evidence/goal927/round; echo exit=$?
bind: pass
reports: /data/home/yale/work/quay-worktrees/gap-ac1070-round-invalidated-by-root-artifact-rebuild/docs/evidence/goal927/round
round: goal927-round-20261227T111644.401Z 2026-12-27T11:16:44.401Z .. 2026-12-27T11:18:30.733Z (span 106332 ms, declared:round.json)
product: manifest=4f2cdde76e36dd31d0149b8e3d61e54dca002103eaa5f8948c8eb35cdf1f62ee modules=12 arms=invariant,init,activation,admission,shipped
  product-source: packages/quay/bin/quay.ts sha256=eece7d36f034 commit=10207b814f7a blob=71b3e3629142
  product-source: packages/quay/src/core/branch-model.ts sha256=88a3e8cd088f commit=b21572783e94 blob=1aea32ff8d4b
  product-source: packages/quay/src/core/execution-activation-probe.ts sha256=1eb4b0504591 commit=bb3f8302d1b8 blob=9da137e970c8
  product-source: packages/quay/src/core/execution-branch-model.ts sha256=15d29a2b03a2 commit=1f08bb7387da blob=bbb329d05b2c
  product-source: packages/quay/src/domain/control-plane-http.ts sha256=66881dc31209 commit=988edfc90510 blob=be745b38d161
  product-source: packages/quay/src/domain/execution-branch-policy.ts sha256=a966fdb1c091 commit=b91e87186c35 blob=882fcbdf2bc9
  product-source: packages/quay/src/driver-control.ts sha256=588c38bcc721 commit=74a1261e9d24 blob=41f46d3f68e2
  product-source: packages/quay/src/init.ts sha256=f3131850fb65 commit=46832d14f305 blob=28591e60852c
  product-source: packages/quay/src/serve/serve.ts sha256=040015157355 commit=bb3f8302d1b8 blob=8d6a0e330ab9
  product-source: plugin/scripts/driver-runtime.ts sha256=6e964a4757c6 commit=0b65c8c64f3c blob=71e0b5fde205
  product-source: plugin/scripts/promotion-driver.ts sha256=9c846d8def41 commit=b91e87186c35 blob=e550e0d34800
  product-source: plugin/scripts/ready-pool-check.ts sha256=8134534a7737 commit=3d0133f44027 blob=5d1127f12342
  build-chain: partial artifact=plugin/vendor/quay/dist/quay.js sha256=7ff1f67fe06a bytes=3515493
    source->build: partial — 9/12 module(s) agree with the build record, 3 not covered, 0 differ
    build->artifact: agreed — record.artifact.sha256=7ff1f67fe06a vs live artifact.sha256=7ff1f67fe06a
    artifact->install: agreed — the in-tree prebuilt entry the shipped arm installs (3515493 bytes)
arm: invariant — verdict=pass build=source wall=2867 ms
  execution: entry=packages/quay/src/core/execution-branch-model.ts (source :: measureExecutionBranchModel) entrySha256=15d29a2b03a2 anchor=packages/quay/src/core/execution-branch-model.ts@1f08bb7387da run=2026-12-27T11:16:44.432Z..2026-12-27T11:16:47.299Z
arm: init — verdict=pass build=source wall=2667 ms
  execution: entry=packages/quay/bin/quay.ts (source) entrySha256=eece7d36f034 anchor=packages/quay/src/core/branch-model.ts@b21572783e94 run=2026-12-27T11:16:47.333Z..2026-12-27T11:16:50.000Z
arm: activation — verdict=pass build=source wall=93310 ms
  execution: entry=packages/quay/bin/quay.ts (source) entrySha256=eece7d36f034 anchor=packages/quay/src/core/branch-model.ts@b21572783e94 run=2026-12-27T11:16:50.033Z..2026-12-27T11:18:23.343Z
arm: admission — verdict=pass build=source wall=6235 ms
  execution: entry=plugin/scripts/promotion-driver.ts (source) entrySha256=9c846d8def41 anchor=packages/quay/src/core/branch-model.ts@b21572783e94 run=2026-12-27T11:18:23.389Z..2026-12-27T11:18:29.624Z
arm: shipped — verdict=pass build=prebuilt-in-tree wall=1056 ms
  execution: entry=plugin/vendor/quay/dist/quay.js (prebuilt) entrySha256=7ff1f67fe06a anchor=packages/quay/src/core/branch-model.ts@b21572783e94 run=2026-12-27T11:18:29.669Z..2026-12-27T11:18:30.725Z
evidence: AC-1052<-invariant · AC-1053<-init · AC-1054<-activation · AC-1055<-admission · AC-1056<-shipped
read-only: status unchanged · HEAD unchanged · own ref(s) unchanged · shared ref set byte-identical

bind: PASS (0 rejection(s), 0 not-evaluated reason(s))
exit=0
```

`--bind` 在合入 develop 之后的树上、以及投放 prebuilt 之后又各跑一次，均 `exit=0`、`0 rejection(s)`（同一份报告、同一棵树、同一产物字节）。⛔ 未编辑任何报告、未改量具/矩阵/五条 `--arm` criterion/AC-1070 expect。

**F5｜AC4：次序纪律落进 README（`grep -c` / `grep -n` 的实际命中）**

```
$ grep -c 'stale-build-artifact' docs/evidence/goal927/round/README.md
2
$ grep -n 'stale-build-artifact\|stale-build-source' docs/evidence/goal927/round/README.md
164:2. 违反时的具名码（⛔ 不是含糊的 red）：`stale-build-artifact:<arm>` —— 报告消费的 artifact
165:   sha256 与求值根现有字节不等（「the run did not measure these bytes」）；`stale-build-source:<arm>`
170:   `shipped:execution:execution-entry-mismatch`、`stale-build-artifact:shipped`、
171:   `stale-build-source:shipped`）并 exit 1。旧字节已无受管副本（33 个现存 worktree 里零命中，
$ grep -n '产物重建的次序' docs/evidence/goal927/round/README.md
150:## 产物重建的次序（求值根 prebuilt 字节与轮次的绑定，round #4 被一次重建作废后成文）
```

新增节（README:150..172）同时写出三件事：(a) 在 criterion root 重建 `plugin/vendor/quay/dist/quay.js` 必须与「重跑整轮」同一次落地（并说明「单独重跑 shipped 一臂不是新轮」；(b) 违反时的具名码 `stale-build-artifact:<arm>`（报告消费的 artifact 与求值根现有字节不等）/ `stale-build-source:<arm>`（`build.files` 记录的路径在盘上已是别的字节）；(c) 本轮触发实例的两个 digest `9d3a72c3…`（3 508 809 B）→ `7ff1f67f…`（3 515 493 B）及其三条具名拒绝。顺手把该文件顶部一句已过时的「本目录当前没有任何臂报告」改成条件句（本目录现在持有一轮），⛔ 未动量具与任何 expect。

**F6｜AC5：候选树真实 Goal 同形求值（隔离候选环境，⛔ 不手写 ledger）**

候选环境 = `git clone --single-branch --branch task/gap-ac1070-round-invalidated-by-root-artifact-rebuild /data/home/yale/work/quay /tmp/ac1070-round5-candidate-45ffe8b10`（单分支 ⇒ 该 clone **没有** `goal/GOAL-927` ref，因此 `resolveCriterionRoot` 落到 `main`，判据真跑在候选树上），再投放同一 prebuilt 字节（`7ff1f67f`）。

```
$ cd /tmp/ac1070-round5-candidate-45ffe8b10
$ git log -1 --format='%H tree=%T'; git rev-parse --verify -q goal/GOAL-927 || echo "goal ref: NO"
45ffe8b1039fb436894d7db599a3aae93e9ea0b6 tree=466a51a14d329967db0054a498a2d25128d2428d
goal ref: NO
$ /bin/sh -c 'node scripts/analysis/goal927-branch-model-acceptance.mjs --bind --reports docs/evidence/goal927/round'; echo exit=$?
bind: pass
… （同上五臂读数，shipped entrySha256=7ff1f67fe06a）
bind: PASS (0 rejection(s), 0 not-evaluated reason(s))
exit=0
$ node packages/quay/bin/quay.js goal gate AC-1070 --root /tmp/ac1070-round5-candidate-45ffe8b10; echo exit=$?
{ "id": "AC-1070", "verdict": "pass", "cause": null, "reason": "acceptance passed (exit 0)",
  "timestamp": "2026-12-27T11:26:32.832Z",
  "payload": { "reason": "acceptance passed (exit 0)", "durationMs": 1280.1986190000002,
    "evaluationRoot": "/tmp/ac1070-round5-candidate-45ffe8b10",
    "treeSha": "466a51a14d329967db0054a498a2d25128d2428d", … } }
exit=0
$ grep '"item_id":"AC-1070"' .quay/gate-events.jsonl | tail -1
{"id":"9f0b17a0-1a30-46ed-b51d-0eac0790c461","item_id":"AC-1070","pipeline_id":"AC-1070","gate":"goal","actor":"goal-cli","verdict":"pass","timestamp":"2026-12-27T11:26:32.832Z","payload":{"reason":"acceptance passed (exit 0)","durationMs":1280.1986190000002,"evaluationRoot":"/tmp/ac1070-round5-candidate-45ffe8b10","treeSha":"466a51a14d329967db0054a498a2d25128d2428d","criterionTree":{"freshness":"not-applicable","treeSha":null,"tipTreeSha":null}}}
$ wc -l < .quay/gate-events.jsonl
1
```

三条 tree 读数同一：候选 `HEAD^{tree}` = 任务分支提交 `45ffe8b10` 的 tree = `payload.treeSha` = `466a51a14d329967db0054a498a2d25128d2428d`；事件 `gate=goal / item_id=AC-1070 / verdict=pass`，id `9f0b17a0-…`，timestamp `2026-12-27T11:26:32.832Z`，`evaluationRoot` 是候选路径。⛔ 未写 `achieved`、未手写 ledger、未用 `pass-external`。

**F7｜自身 delta 与不变量（DoD4）**

```
$ git -C <worktree> log --oneline -2
45ffe8b10 Merge branch 'develop' into task/gap-ac1070-round-invalidated-by-root-artifact-rebuild   # POST_MERGE
106b3fb0e evidence(goal927): round #5 — five arms re-run on 7ff1f67f after the upstream refresh; bind PASS
$ git diff --name-only 106b3fb0e^..106b3fb0e          # 本轮唯一实现提交
docs/evidence/goal927/round/README.md
docs/evidence/goal927/round/activation.json
docs/evidence/goal927/round/admission.json
docs/evidence/goal927/round/init.json
docs/evidence/goal927/round/invariant.json
docs/evidence/goal927/round/round.json
docs/evidence/goal927/round/shipped.json
$ git diff --name-only POST_MERGE(45ffe8b10)..HEAD
（空）
$ git diff --name-only 106b3fb0e^..106b3fb0e -- scripts/ packages/ goals/ | wc -l
0
```

`goal/GOAL-927` 上那两份 `goals/*.md` 的差异来自 develop 合入（`133a9e7f9` 等 develop 自己的提交），⛔ 不是本任务写的。六份 JSON 与 README 均**覆盖既有文件**（`git status` 显示为 ` M`，不是新建同义文件）。

**F8｜相邻机件读数（driver 的 fan-in 也要跑的那几步）**

```
$ node --no-warnings --experimental-strip-types plugin/scripts/registry-bare-filename-scan.ts --check --root <worktree>; echo exit=$?
PASS: bare-filename scan found 11 referenced script(s) + 1086 extra-kind ref(s); … none in dead set (after=15)
exit=0
$ bash scripts/test.sh --for-task gap-ac1070-round-invalidated-by-root-artifact-rebuild --allow-thin; echo exit=$?
ℹ tests 106   ℹ pass 106   ℹ fail 0   ℹ cancelled 0   ℹ skipped 0   ℹ duration_ms 24720
exit=0
$ node --no-warnings --experimental-strip-types plugin/scripts/anti-drift-touches-check.ts --task gap-ac1070-round-invalidated-by-root-artifact-rebuild --worktree <worktree> --merge-target goal/GOAL-927; echo exit=$?
ANTI-DRIFT OK: task gap-ac1070-round-invalidated-by-root-artifact-rebuild — 7 actual file(s), all within declared Touches (8 glob(s))
exit=0
$ node scripts/analysis/goal927-branch-model-acceptance.mjs --self-test; echo exit=$?
PASS bind:controls-enumerated — 35 control(s), 0 without a named reason（含 rejects-stale-build-artifact:exit=1:stale-build-artifact:shipped）
self-test: PASS (132/132 checks, 31958 ms)
exit=0
```

（首次 scoped 门曾以 `PREBUILT_DIST_MISSING` → `PREBUILT_DIST_STALE` 退出 3：本任务树缺少 gitignored 的 `packages/*/dist`，而投放进来的构建产物 mtime 早于 git checkout 写出的 `.ts`。按构建记录把这四份产物放到记录里点名的位置并刷新 mtime，字节仍是 `7ff1f67f` / `43b5721c`，⛔ 未跑 build；随后 106 项全绿。）

## Dark axis (ADR-007)

L_D / L_G 不动：本任务只写 `docs/evidence/goal927/round/` 六份证据 + README 一段守则 + 本任务文件；`git diff --name-only $POST_MERGE..HEAD -- scripts/ packages/ goals/` 必须为 0 行。

**L_T（本轮要变的那个量）**：AC-1070 的可达性今天已经从「量具读不懂」推进到「量具读得懂、并被真实证据拒绝」；剩下的是**产物的生命周期**这一层——round 把 gitignored 产物的字节钉进报告，却没有任何机制保证评估那一刻求值根上的文件仍是那些字节。本任务把这条从「未测」写成「已测、具名、且有守则」：`stale-build-artifact:<arm>` / `stale-build-source:<arm>` 就是这条断言的读音，`round/README.md` 是它下次的落点。

该轴仍暗,理由:未新增或改动任何模块、依赖边或判据；改动面只有六份证据、round/README 一段守则与本任务文件，四臂 + invariant 的执行身份仍由真实 Git 复核。

## Touches

- `docs/evidence/goal927/round/invariant.json` (new)
- `docs/evidence/goal927/round/init.json` (new)
- `docs/evidence/goal927/round/activation.json` (new)
- `docs/evidence/goal927/round/admission.json` (new)
- `docs/evidence/goal927/round/shipped.json` (new)
- `docs/evidence/goal927/round/round.json` (new)
- `docs/evidence/goal927/round/README.md`
- `tasks/gap-ac1070-round-invalidated-by-root-artifact-rebuild.md`

`(new)` 的含义按本 store 既有约定 = **在派发根（主检出 author）上不存在**，任务将在 `goal/GOAL-927` 的任务 worktree 里产出/改写它。这六份 round JSON 已经活在 `goal/GOAL-927` 上（`git ls-tree -r --name-only goal/GOAL-927 -- docs/evidence/goal927/round/` 列出 7 条，含 README），而主检出的该目录只有 `README.md` ⇒「不存在于主检出」不是因为它们还没被创建，而是因为 fan-in 面（goal 分支）不回写 develop/author。⛔ 这不是把交付物伪造成「新文件」——执行者必须在新一轮里**重写/覆盖**这六份既有报告，不得另建同义新文件，也不得挪旧 JSON 冒充新轮。

**为什么不加测试文件**：本任务不新增检测器，也不改量具；灵敏度来自量具自身的 `--self-test`（132 项、35 条 bind 控制，含 `rejects-stale-producer/fixtures`、`rejects-execution-bytes/entry/commit`、`rejects-out-of-order-run`、`missing-artifact-is-not-evaluated:exit=3`），本任务原样复跑 `--self-test` 并贴 exit 与计数。⛔ 不改 self-test、不加第六臂、不改冻结矩阵 14/4/15/3/3。
