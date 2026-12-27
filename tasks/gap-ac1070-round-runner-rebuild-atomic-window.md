---
id: gap-ac1070-round-runner-rebuild-atomic-window
title: "AC-1070 在求值根上 6 条具名拒绝翻红（5×stale-product + 1×stale-build-source：round #5
  之后两次 driver-runtime.ts 提交换了产品清单）⇒ 在 goal 线上真实 build 重生成产物记录、重跑整轮把 bind 拉回
  0，并把「整轮重跑」做成一条机械跑者（独立脚本，不动冻结矩阵/五条 --arm/量具 --self-test）"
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
goal_ac: AC-1070
---
**type:** plan

## Proposal

### 一、判据今天在求值根上判 RED：不是「读不懂」，是五份报告被轮后两次产品提交甩在后面（2026-12-28 本轮实测，⛔ 非引述）

求值根 `/home/yale/work/quay-worktrees/goal-GOAL-927`：`HEAD=ee370a988`（等于 `goal/GOAL-927` tip），`HEAD^{tree}=fe27a746c37e`。

```
$ cd /home/yale/work/quay-worktrees/goal-GOAL-927
$ node scripts/analysis/goal927-branch-model-acceptance.mjs --bind --reports docs/evidence/goal927/round; echo exit=$?
bind: red
round: goal927-round-20261227T111644.401Z 2026-12-27T11:16:44.401Z .. 2026-12-27T11:18:30.733Z (span 106332 ms, declared:round.json)
product: manifest=4f2cdde76e36… modules=12 arms=invariant,init,activation,admission,shipped
REJECT invariant:product:stale-product — the product manifest moved since this report was written: recorded 4f2cdde76e36… ≠ live 7966659f93e5… (first differing module plugin/scripts/driver-runtime.ts: recorded 6e964a4757c6 vs live d8ef2bf49a2f)
REJECT init:product:stale-product — (same pair)
REJECT activation:product:stale-product — (same pair)
REJECT stale-build-source:activation — activation: build.files records plugin/scripts/driver-runtime.ts sha256=6e964a4757c6 but the file on disk is d8ef2bf49a2f
REJECT admission:product:stale-product — (same pair)
REJECT shipped:product:stale-product — (same pair)
bind: RED (6 rejection(s), 0 not-evaluated reason(s))
exit=1
```

同一根上最近一条 goal gate 读数与之一致：`.quay/gate-events.jsonl` 中 `item_id=AC-1070` 的最后一条 `verdict: fail`，`timestamp: 2026-12-27T16:52:39.652Z`，`evaluationRoot: /home/yale/work/quay-worktrees/goal-GOAL-927`，reason 尾段逐字 `bind: RED (6 rejection(s), 0 not-evaluated reason(s))`。

**量具本身没坏**：同一根上 `--self-test` = `PASS (132/132 checks, 45859 ms)`，exit 0。所以本轮不是判据缺失、不是控制缺失，而是**生产证据的方式**。

**成因（可复算）**：round #5 的窗口是 `2026-12-27T11:16:44.401Z..11:18:30.733Z`；此后 `goal/GOAL-927` 上有两次提交改动了枚举产品集里的 `plugin/scripts/driver-runtime.ts`——`f69fa709d`（新增 scriptStale 读数）与 `1bab41bab`（注释与 JSON 键序澄清）。于是报告的 product 清单停在 `4f2cdde76e36…`，被测树是 `7966659f93e5…`；`docs/evidence/goal927/shipped-entry.json` 的 `build.files` 仍记 `6e964a4757c6…`，activation 臂因此另吃一条 `stale-build-source`。⛔ 这不脏树：求值根 `git status --porcelain --untracked-files=no` 只有 ` M .quay/routine-findings.jsonl`，产品集本身没有未提交改动——是 tip 前进了、证据没跟上。

**两个会误导下一轮的旁证，一并钉住**：

- 主检出（author）上 `docs/evidence/goal927/round/` 只有 `README.md`，同一条判据在那里 `exit=3`（`no-arm-reports` + `round-window-undeclared`）；`git ls-tree -r --name-only develop -- docs/evidence/goal927/` 同样只有 `round/README.md`。**求值根是 goal criterion worktree，不是主检出/develop**：五份报告 + `round.json` 只在 `goal/GOAL-927` 上。证据必须落在 goal 线上，才对得上 gate 记录的 `treeSha`；本任务必须在 base 为 `goal/GOAL-927` 的 worktree 里执行。
- 预构建产物被 `.gitignore:4 dist/` 忽略，每个 worktree 各一份：主检出是 `85b13524…`（3005308 B，12-16），求值根是 `7ff1f67f…`（3515493 B，12-27）。「重建了产物」与「证据指向哪一份产物、哪一棵树」必须同一次说清。

**为什么之前三次 done 都没 hold 住**（同族前一轮，不是重复）：

<!-- dedup-ref -->
- `gap-ac1070-five-arm-round-never-declared`（done）让轮次可以被声明；
- `gap-goal927-cross-arm-product-identity`（done）把「共同产品」与「每臂自己的执行身份」分成两层；
- `gap-ac1070-round-invalidated-by-root-artifact-rebuild`（done）在产物重建后重跑了 round #5。

三次都只是**又重跑了一次**，没有改**产生轮次的方式**：轮次至今仍是五次 `--arm` 手工串起来 + 手写 `round.json`，于是任何后续产品提交或产物重建都会让整套报告在无人察觉下失效，直到下一次 goal gate 把它读成一条不透明的 `stale-product`。绿轮被无效化的次数已 ≥3（#3→#4 产物重建、#4→#5、#5→本轮）；同形态在 AC-1068 的 stale 子句上也被记过一次复发（`463173d34`「after the stale clause recurred twice」）。

## Plan

**Stage 1 — 在 goal 线上重生成产物记录（真实 build 只作为单独产物步骤）**

在 base 为 `goal/GOAL-927` 的 worktree 里，用 `scripts/analysis/goal927-shipped-flow.mjs`（即产出 `docs/evidence/goal927/shipped-entry.json` 的那条真实 build→install→matrix→chain→acceptance 流程，⛔ 不是测试、不得在测试里 build）从当前源码重生成记录，使 `code.files` / `build.files` 与被测树逐模块一致；把**逐字节同一份**产物放到求值根的 `plugin/vendor/quay/dist/quay.js`。记录前后读数：源文件 sha、产物 sha256/bytes、两处产物逐字节相同。
若该流程在本任务环境内无法完成（构建/安装资源缺失），⛔ 不得用夹具或手写记录替代——把读数写进任务体并把任务停在 needs-human。

**Stage 2 — 在求值根上跑一个真的轮次，把 bind 拉回 exit 0**

开窗前取真实 `startedAt`、跑完最后一臂后取 `finishedAt`（⛔ 不从报告反推），依次跑五臂写 `invariant.json` / `init.json` / `activation.json` / `admission.json` / `shipped.json`，写 `round.json`（schema `goal927-branch-model-round/v1`），再跑同一条 `--bind --reports docs/evidence/goal927/round` 要求 `bind: PASS (0 rejection(s), 0 not-evaluated reason(s))` / exit 0。五份报告 + `round.json` + `shipped-entry.json` 提交到 `goal/GOAL-927`，提交信息写明绑定的 tip sha、`product: manifest=` 值、五臂窗口与产物 sha。⛔ 不得手写或改写任何报告字段来变绿。

**Stage 3 — 让「重跑整轮」成为一条可复算的命令（治本，而不是再重跑一次）**

新增 `scripts/analysis/goal927-round-runner.mjs`（**独立脚本，不新增第六臂**）：import 量具已导出的 `runArm` / `bindCheck` / `ROUND_SCHEMA`，以及 `scripts/analysis/goal927-product-identity.mjs` 的 `buildProductIdentity` / `readArtifactIdentity` / `readGitBinding`，用与五条 `--arm` criterion 相同的代码路径跑臂。要求：

1. 开跑前校验枚举产品集每一模块与 `HEAD` 一致，任一不同 ⇒ exit 3，具名 `uncommitted-product:<path>`（脏产品集是「读不懂输入」，不是「跑出红」）；
2. 自己取真实窗口（第一臂前 / 最后一臂后），绝不从报告反推；
3. 要求预构建产物整轮前后逐字节一致，变了 ⇒ exit 1，具名 `artifact-moved-during-round`；
4. 轮内产品清单或 tip 移动 ⇒ exit 1，具名 `product-moved-during-round` / `root-moved-during-round`；
5. 写完五份报告 + `round.json` 之后**调用同一个 `bindCheck`** 并传播其退出码（跑者不是判者的替代品）；
6. 自带 `--self-test`：一条正控制（临时目录里产出一个可直接被 bind 判 PASS 的轮次，exit 0）+ 每条拒绝的单轴变异，各自打印退出码与第一个具名理由，并打印控制条数。

**红线**：跑者不得合成报告、不得声明它没有观测到的窗口、不得放宽 `--bind`。⛔ 量具的冻结矩阵、五条 `--arm` criterion 串、量具既有 `--self-test` 一律不动（跑者的控制写在跑者自己的 `--self-test` 里）。

**留给人的决定（非阻塞，⛔ 不是本任务的前置）**：只要 `goal/GOAL-927` 的产品集还在前进，每一次产品提交都会让本轮的绿失效——本任务把「重跑一条命令化」治住，但「轮次是否应在每次 goal 提交后自动重跑 / goal 线在收尾前是否冻结」属于 AC-1070 之外的机制决定，需人裁定，本任务不擅自绑定自动重跑。

## AC

- [x] `cd /home/yale/work/quay-worktrees/goal-GOAL-927 && node scripts/analysis/goal927-branch-model-acceptance.mjs --bind --reports docs/evidence/goal927/round; echo exit=$?` 打印 `bind: PASS (0 rejection(s), 0 not-evaluated reason(s))` 且 `exit=0`；把 `round:` 与 `product: manifest=` 两行原文贴进提交信息与本任务体。
- [x] 同一输出里五臂各自的 `run=` 窗口都落在打印出的 `round:` 窗口内，且 `evidence: AC-1052<-invariant · AC-1053<-init · AC-1054<-activation · AC-1055<-admission · AC-1056<-shipped` 五个对应齐全（逐字贴出）。
- [x] 产品一致性可复算：`product: manifest=` 等于提交后在求值根上重算的枚举产品集摘要，且 `docs/evidence/goal927/shipped-entry.json` 的 `build.files` 与被测树逐模块一致（贴重算命令 + 两个值）。
- [x] 量具未被改动：`git diff <本任务开工前的 goal/GOAL-927 tip>..HEAD -- scripts/analysis/goal927-branch-model-acceptance.mjs` 为空；在该树上 `--self-test` 仍 exit 0 且检查数不减少（基线 132/132），`--matrix --json` 逐字节不变（三项读数都贴）。
- [x] `goal927-round-runner.mjs` 正控制：临时目录里跑一次，产出可直接被 `--bind` 判为 PASS 的五份报告 + `round.json`，exit 0，并打印 `window.startedAt < 第一臂 run.startedAt` 与 `window.finishedAt > 最后一臂 run.finishedAt` 的实测时间戳。
- [x] 跑者每条单轴变异被具名拒绝并打印「退出码 + 第一个具名理由」：`uncommitted-product:<path>`(3)、`artifact-moved-during-round`(1)、`product-moved-during-round`(1)、`root-moved-during-round`(1)，并打印控制总数。
- [x] 跑者在真实树上被真正用过一次：本轮这组报告与 `round.json` 是它产出的，贴完整输出与退出码（证明它不是只在夹具里绿）。
- [x] `docs/evidence/goal927/round/README.md` 写明次序：产品集任何提交 ⇒ 整轮失效 ⇒ 用 `goal927-round-runner.mjs` 一条命令重跑（产物与记录同一次刷新），并注明求值根是 goal criterion worktree 而非主检出/develop（贴该段落原文）。

## DoD

- `goal/GOAL-927` 上带着一次真实跑出来的轮次（五份报告 + 声明窗口 + 与树一致的产物记录），求值根 `/home/yale/work/quay-worktrees/goal-GOAL-927` 的 HEAD 等于该提交，且**在这台 gate 用来判 AC-1070 的机器上** `--bind` 读 PASS——不是本任务 worktree 里绿就算数。
- 随后一轮 goal gate 对 AC-1070 记下 `verdict: pass` 的 GateEvent，其 `treeSha` 与该提交的 `HEAD^{tree}` 相等（贴 event 行原文；这是复判，不是自证）。
- 跑者治本的那一面被实测：贴出它在求值根上产出本轮的完整输出，以及它至少一次具名拒绝「产品/产物在轮内移动」的负控制输出——下次产品提交后不再只能靠人记得重跑。
- 早前失效的次序被写进载体而不是记忆：`round/README.md` 里的次序与本次提交里的命令一致且可执行。

## Touches

- scripts/analysis/goal927-round-runner.mjs (new)（新增跑者）
- plugin/test/goal927-round-runner.test.mjs (new)（跑者的测试文件：正控制 + 四条单轴变异，与本任务要求的跑者 `--self-test` 是同一组控制的两种载体）
- docs/evidence/goal927/shipped-entry.json (new)
- docs/evidence/goal927/shipped-entry.md (new)（同一份记录的可读渲染，由同一次 `--all` 真跑一并改写）
- docs/evidence/goal927/round/README.md
- docs/evidence/goal927/round/round.json (new)
- docs/evidence/goal927/round/invariant.json (new)
- docs/evidence/goal927/round/init.json (new)
- docs/evidence/goal927/round/activation.json (new)
- docs/evidence/goal927/round/admission.json (new)
- docs/evidence/goal927/round/shipped.json (new)
- tasks/gap-ac1070-round-runner-rebuild-atomic-window.md

<!-- `(new)` 的含义按本 store 的结构标签：**执行者的基上没有、由本任务在树里产出**，⛔ 不是「仓库里从没有过」。
`docs/evidence/goal927/shipped-entry.json` 与 `round/*.json` 只存在于 `goal/GOAL-927`（主检出/develop 上不存在，见 §一 第二颗旁证）；
本任务的执行基是 base 为 `goal/GOAL-927` 的 worktree，在那里这些文件是被本任务重写的既有载体。
同款约定先例：`tasks/gap-ac1065-audit-stale-after-ac1070-bind-merge.md`（同一 goal 线上的证据文件）。 -->

## Evidence — 2026-12-28 实现轮（round #6：记录/产物重生成 + 跑者一条命令）

### E1｜Stage 1：记录与产物由**真实** build→install→matrix→chain→acceptance 流程重生成

```
$ node scripts/analysis/goal927-shipped-flow.mjs --all --run-dir /tmp/goal927-shipped-ac1070-round-runner; echo exit=$?
build: PASS (19s)
install: PASS
matrix: PASS
chain: PASS
acceptance: PASS
SHIPPED_FLOW_EXIT=0
```

逐模块复算 `identity.code.files`（⛔ 不是 mtime 代理量）：`files=12 mismatch=0`；
`plugin/scripts/driver-runtime.ts` 的记录值由陈旧 `6e964a4757c6` 变为树上实值 `d8ef2bf49a2f`（这正是 round #5
`stale-build-source:activation` 的来源）。记录其它读数：`identity.build.core.sha256 = identity.build.vendorCore.sha256 =
b59b3bf19880b6c900527f74322fc4fd7610d996abc0b0e61518caedecdc3bb3`（3 535 078 B）、
`noNestedBuild.rebuiltBasis=created-from-absent`（本 worktree 从未 build 过 ⇒ 产物确实由这次 build 产出）、
`noNestedBuild.unchangedAfterBuild=true` / `mtimeUnchangedAfterBuild=true`（build 之后无嵌套 build）、
`userScope.diff.unchanged=true`、`identity.code.workingTreeCleanExcludingEvidence=true`。

投放求值根（Stage 1 的第二个动作，`git checkout --detach --force` 不会带来 gitignored 字节，故必须投同一份）：

```
$ sha256sum /data/home/yale/work/quay-worktrees/goal-GOAL-927/plugin/vendor/quay/dist/quay.js   # before
7ff1f67fe06a747966cf8568ebc5ab95b903e1b228a706cd42cc3c1e848b74f0
$ cp <wt>/plugin/vendor/quay/dist/quay.js /data/home/yale/work/quay-worktrees/goal-GOAL-927/plugin/vendor/quay/dist/quay.js
$ sha256sum /data/home/yale/work/quay-worktrees/goal-GOAL-927/plugin/vendor/quay/dist/quay.js   # after
b59b3bf19880b6c900527f74322fc4fd7610d996abc0b0e61518caedecdc3bb3  (3 535 078 B)
$ cmp <wt>/plugin/vendor/quay/dist/quay.js <evalroot>/plugin/vendor/quay/dist/quay.js && echo BYTE-IDENTICAL
BYTE-IDENTICAL
```

### E2｜AC1 + AC2：一条命令跑完整轮，`--bind` 读 PASS / exit 0（`round:` 与 `product:` 原文）

```
$ node scripts/analysis/goal927-round-runner.mjs --run --reports docs/evidence/goal927/round --note "round #6, …"; echo exit=$?
round-runner: product-set ok (every enumerated module's working bytes == its committed bytes)
round-runner: artifact ok (plugin/vendor/quay/dist/quay.js present)
round-runner: before head=41ac155ffa86 product=7966659f93e5 artifact=b59b3bf19880 (3535078 B)
round-runner: window startedAt=2026-12-27T17:46:29.636Z (observed before the first arm)
round-runner: arm invariant verdict=pass run=2026-12-27T17:46:29.638Z..17:46:32.289Z wall=2651 ms
round-runner: arm init verdict=pass run=2026-12-27T17:46:32.551Z..17:46:35.222Z wall=2671 ms
round-runner: arm activation verdict=pass run=2026-12-27T17:46:35.475Z..17:48:10.786Z wall=95311 ms
round-runner: arm admission verdict=pass run=2026-12-27T17:48:11.065Z..17:48:16.921Z wall=5856 ms
round-runner: arm shipped verdict=pass run=2026-12-27T17:48:17.213Z..17:48:18.325Z wall=1112 ms
round-runner: window finishedAt=2026-12-27T17:48:18.621Z (observed after the last arm)
round-runner: after  head=41ac155ffa86 product=7966659f93e5 artifact=b59b3bf19880 (3535078 B)
window.startedAt < invariant.run.startedAt: 2026-12-27T17:46:29.636Z < 2026-12-27T17:46:29.638Z — yes
window.finishedAt > shipped.run.finishedAt: 2026-12-27T17:48:18.621Z > 2026-12-27T17:48:18.325Z — yes
bind: pass
bind: PASS (0 rejection(s), 0 not-evaluated reason(s))
round-runner: exit=0
```

判据命令本身（同一棵树，逐字）：

```
$ node scripts/analysis/goal927-branch-model-acceptance.mjs --bind --reports docs/evidence/goal927/round; echo exit=$?
round: goal927-round-2026-12-27T17:46:29.636Z 2026-12-27T17:46:29.636Z .. 2026-12-27T17:48:18.621Z (span 108985 ms, declared:round.json)
product: manifest=7966659f93e577fb4a328130be8883c728b67c6c413d624b3b431e5ccf30471f modules=12 arms=invariant,init,activation,admission,shipped
arm: invariant — verdict=pass build=source wall=2651 ms   run=2026-12-27T17:46:29.638Z..2026-12-27T17:46:32.289Z
arm: init — verdict=pass build=source wall=2671 ms        run=2026-12-27T17:46:32.551Z..2026-12-27T17:46:35.222Z
arm: activation — verdict=pass build=source wall=95311 ms run=2026-12-27T17:46:35.475Z..2026-12-27T17:48:10.786Z
arm: admission — verdict=pass build=source wall=5856 ms   run=2026-12-27T17:48:11.065Z..2026-12-27T17:48:16.921Z
arm: shipped — verdict=pass build=prebuilt-in-tree wall=1112 ms run=2026-12-27T17:48:17.213Z..2026-12-27T17:48:18.325Z
evidence: AC-1052<-invariant · AC-1053<-init · AC-1054<-activation · AC-1055<-admission · AC-1056<-shipped
read-only: status unchanged · HEAD unchanged · own ref(s) unchanged · shared ref set byte-identical

bind: PASS (0 rejection(s), 0 not-evaluated reason(s))
exit=0
```

五臂 `run=` 全部落在 `round: …17:46:29.636Z..17:48:18.621Z` 内（最早一臂 17:46:29.638Z，最晚一臂 17:48:18.325Z）。

**求值根上的横读（本执行者在落地前能做的那一次）**：meter 取自求值根、`--reports` 指向本任务树也被同一条判据读 PASS ⇒ 求值根的活产品清单（12 模块）与它手上那份产物字节，与本轮记录逐一致；正式根的**逐字命令**随 fan-in 落地后由 goal gate 判（DoD 第 1/2 项，⛔ 不用本任务树的绿代替）。

```
$ cd /data/home/yale/work/quay-worktrees/goal-GOAL-927 && node scripts/analysis/goal927-branch-model-acceptance.mjs --bind --reports <wt>/docs/evidence/goal927/round; echo exit=$?
bind: PASS (0 rejection(s), 0 not-evaluated reason(s))
exit=0
```

### E3｜AC3：产品一致性可复算（贴重算命令 + 两个值）

```
$ node -e 'const {buildProductIdentity}=await import("./scripts/analysis/goal927-product-identity.mjs");
           console.log(buildProductIdentity({repoRoot:"."}).manifestSha256)'   # ⛔ 不读报告，直接重算
7966659f93e577fb4a328130be8883c728b67c6c413d624b3b431e5ccf30471f        # == 报告里的 product: manifest=
$ node -e '… 逐条 sha256(shipped-entry.identity.code.files[i].path) vs 记录值 …'
files=12 mismatch=0                                                      # 记录与树逐模块一致
```

三处字节同一（本轮报告的 shipped 臂）：`source.execution.entry.sha256 = build.artifact.sha256 =
build.files[0].sha256 = b59b3bf19880…3bb3`，且 == 求值根 `plugin/vendor/quay/dist/quay.js` 的现值（E1）。

### E4｜AC4：量具未被改动（三项读数）

```
$ git diff ee370a988..HEAD -- scripts/analysis/goal927-branch-model-acceptance.mjs scripts/analysis/goal927-branch-model-fixtures.mjs scripts/analysis/goal927-product-identity.mjs
（空 —— 0 行输出）
$ node scripts/analysis/goal927-branch-model-acceptance.mjs --self-test; echo exit=$?
self-test: PASS (132/132 checks, 33278 ms)
exit=0
$ node scripts/analysis/goal927-branch-model-acceptance.mjs --matrix --json | sha256sum
9aa7acc6cc110fd196b5493e064fd35070dfc4551e6f4c714f8ef06cd810d48b  -
```

`--matrix --json` 逐字节不变的取证：HEAD 上连跑两次同一 digest；再把 `ee370a988` 那三份文件原样取到临时目录跑，
digest 仍是 `9aa7acc6cc11…`（`base files identical to HEAD: true`）。⇒ 冻结矩阵、五条 `--arm` 串、量具自检均未变。

### E5｜AC5：正控制 —— 临时目录里一次**真跑**，`--bind` 判 PASS

```
$ node scripts/analysis/goal927-round-runner.mjs --self-test; echo exit=$?
  window.startedAt < invariant.run.startedAt: 2026-12-27T18:11:30.652Z < 2026-12-27T18:11:30.653Z — yes
  window.finishedAt > shipped.run.finishedAt: 2026-12-27T18:13:15.446Z > 2026-12-27T18:13:15.205Z — yes
control 1: positive:real-round-accepted — PASS — real round in /tmp/goal927-runner-positive-kEy7L8: runner exit=0,
  meter --bind exit=0 printed-pass=true, window brackets the five arms (start<first=true, finish>last=true)
```

（五臂是真跑，不是夹具：正控制调的就是 `runRound` → `runArm`，随后用 meter 自己的 `--bind` CLI 读那五份报告。）

### E6｜AC6：每条单轴变异 = 「退出码 + 第一个具名理由」+ 控制总数

```
control 2: mutation:uncommitted-product — PASS — axis=product-set.committedness; exit=3 (expected 3);
  first=uncommitted-product:packages/quay/bin/quay.ts; …working sha256=17089f3c85a3 ≠ its committed bytes…@…
control 3: mutation:artifact-moved-during-round — PASS — axis=artifact.bytes; exit=1 (expected 1);
  first=artifact-moved-during-round; before sha256=a1f989cf792f bytes=33 → after sha256=87cbafdaebb2 bytes=58
control 4: mutation:product-moved-during-round — PASS — axis=product.manifestSha256; exit=1 (expected 1);
  first=product-moved-during-round; 8a044e5e2354 -> 6ede25f2fe6f
control 5: mutation:root-moved-during-round — PASS — axis=root.HEAD; exit=1 (expected 1);
  first=root-moved-during-round; 7196d0c33163 -> 5bbde67b27b0
controls: 5 (1 positive + 4 single-axis mutations), passed=5/5
SELFTEST2_EXIT=0
```

每条变异只动**一个轴的真实读数**（真 temp git repo 的 working/committed bytes、真 artifact 文件的前后字节、
真 `buildProductIdentity` 的两个 manifest、真 `git rev-parse HEAD` 的两值），并且走的是运行路径同一个比较器
（`checkProductCommitted` / `compareArtifact` / `compareProduct` / `compareRoot`）。⛔ 不夸大：这三条「轮内移动」
的负控制是在**临时真文件/真 git** 上制造的一次单轴移动，不是把真工作树挪动；正控制则是真跑五臂。

### E7｜AC7：跑者在真实树上被真正用过一次（本轮就是它产出的）

```
$ node -e 'const r=require("./docs/evidence/goal927/round/round.json"); console.log(r.schema, r.roundId, r.runner.schema, r.runner.script)'
goal927-branch-model-round/v1 goal927-round-2026-12-27T17:46:29.636Z goal927-branch-model-round-runner/v1 scripts/analysis/goal927-round-runner.mjs
```

落地提交 `10a3e3037`（本任务分支）就是这六份证据 + 记录；`round.json` 的 `note` 写明触发原因与本轮窗口的取法。

### E8｜AC8：`round/README.md` 的次序（原文摘录）

```
## 产品集提交之后的次序（AC-1070，2026-12-28 成文）

**判据读哪棵树**：`--bind` 在 **goal criterion worktree**（`<worktree_root>/goal-<GOAL-ID>`，本机
`/home/yale/work/quay-worktrees/goal-GOAL-927`）上求值 —— ⛔ 不是主检出、⛔ 不是 `develop`：
`docs/evidence/goal927/round/` 与 `shipped-entry.json` 只存在于 `goal/<id>` 线上，在主检出/develop
同一条 `--bind` 读成 exit 3 的 `no-arm-reports` + `round-window-undeclared`。证据必须落在 goal 线上，
才对得上 gate 记录里的 `treeSha`。

**次序（由轮次自己的跑者保证，⛔ 不靠人记得重跑）**

1. **产品集任何一次提交 ⇒ 已声明的整轮失效**。五份报告共同签一个 `source.product.manifestSha256`；产品模块一动，
   `--bind` 就在求值根上逐臂具名拒绝 `stale-product`（`stale-build-source:<arm>` 是同一事实在 `build.files` 上的读法）。
2. **失效后只有一条正解：用跑者重跑整轮** `node scripts/analysis/goal927-round-runner.mjs --run --reports
   docs/evidence/goal927/round`。五份报告 + `round.json` + 产物/记录刷新**同一次落地**；⛔ 单独重签一条臂不是新轮。
3. **产物与记录同一次刷新**：真 build（`goal927-shipped-flow.mjs --all`）→ 改写 `shipped-entry.{json,md}` →
   把逐字节同一份产物投放到求值根的 `plugin/vendor/quay/dist/quay.js` → 再重跑整轮。
4. **实例（第二个）**：round #5 在 `f69fa709d` / `1bab41bab` 动了 `plugin/scripts/driver-runtime.ts` 之后翻红
   （5×`stale-product` + 1×`stale-build-source:activation`，exit 1）；round #6 由跑者一条命令重跑，产物
   `b59b3bf19880…`（3 535 078 B）在求值根与报告里逐字节同一，`--bind` 读 `PASS (0 rejection(s), 0 not-evaluated reason(s))`。
```

同时把该文件里「Producing a round (the honest way)」一节改为**跑者一条命令**为首（`--self-test` 的控制说明、
手工五条 `--arm` 退为「跑者内部走的就是这五条路径」的参照）。

### E9｜ADR-007 dark-axis record

- L_G archguard: cycles=0
- L_D archguard: maxScc=1 packages=69 relations=270 entities=8355

（`archguard_detect_cycles`，package 粒度，`evaluated:true`，`cycles:[]`，`scopeInfo.staleness.status=fresh`，
被测 HEAD `10a3e3037135`。本轮只新增一个 `scripts/analysis/` 脚本与一个 `plugin/test/` 文件，结构轴无新增环。）

### E10｜本任务的边界（⛔ 不是缺陷、也不擅自扩大）

产品集只要还在前进，每一次产品提交仍会让已声明的轮次失效。本任务把「重跑」做成一条命令、把次序写进
`round/README.md`、并把陈旧记录与产物一次性刷新；**是否**要在每次 goal 提交后自动重跑、或 goal 线在收尾前冻结，
是 AC-1070 之外的机制决定，留给人裁定（见 Plan 末段）。

### E11｜门与门前的实测读数

```
$ bash scripts/test.sh --for-task gap-ac1070-round-runner-rebuild-atomic-window --allow-thin; echo exit=$?
ℹ tests 114 / ℹ pass 113 / ℹ fail 0 / ℹ skipped 1 / duration_ms 22641.679265
SCOPED_GATE_EXIT=0
$ node --no-warnings --experimental-strip-types plugin/scripts/registry-bare-filename-scan.ts --check --root <wt>
PASS: bare-filename scan found 11 referenced script(s) + 1090 extra-kind ref(s); none in dead set (after=15)
$ node --experimental-strip-types plugin/scripts/worker-driver.ts --verify-run --task <id> --worktree <wt> --root /home/yale/work/quay
{"event":"verify-run","exitCode":null,"wallMs":300121,"classification":"not-evaluated","mustFix":[],"reason":"no-failing-lines-in-suite-log"}
```

`--verify-run` 读数是 `not-evaluated`（它的内部 300 s 等待在排队中到期，⛔ 不是红、⛔ 也不是绿）；真正的门以上面
那条 scoped gate 的自跑 exit 0 与 driver fan-in 的重跑为准。首跑曾因我自己的测试文件报红两条
（`tmp-leak-pairing-check: mkdtemp-no-cleanup`、`test-isolation AC5` 新增违规），已在 `ff0ca92b4` 修好并重测：
`tmp-leak-pairing-check — 0 unpaired mkdtemp result(s). PASS`、`test-isolation — all 16 violation(s) are baselined … (no additions)`。
