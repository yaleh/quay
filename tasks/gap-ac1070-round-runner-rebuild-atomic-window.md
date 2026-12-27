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

- [ ] `cd /home/yale/work/quay-worktrees/goal-GOAL-927 && node scripts/analysis/goal927-branch-model-acceptance.mjs --bind --reports docs/evidence/goal927/round; echo exit=$?` 打印 `bind: PASS (0 rejection(s), 0 not-evaluated reason(s))` 且 `exit=0`；把 `round:` 与 `product: manifest=` 两行原文贴进提交信息与本任务体。
- [ ] 同一输出里五臂各自的 `run=` 窗口都落在打印出的 `round:` 窗口内，且 `evidence: AC-1052<-invariant · AC-1053<-init · AC-1054<-activation · AC-1055<-admission · AC-1056<-shipped` 五个对应齐全（逐字贴出）。
- [ ] 产品一致性可复算：`product: manifest=` 等于提交后在求值根上重算的枚举产品集摘要，且 `docs/evidence/goal927/shipped-entry.json` 的 `build.files` 与被测树逐模块一致（贴重算命令 + 两个值）。
- [ ] 量具未被改动：`git diff <本任务开工前的 goal/GOAL-927 tip>..HEAD -- scripts/analysis/goal927-branch-model-acceptance.mjs` 为空；在该树上 `--self-test` 仍 exit 0 且检查数不减少（基线 132/132），`--matrix --json` 逐字节不变（三项读数都贴）。
- [ ] `goal927-round-runner.mjs` 正控制：临时目录里跑一次，产出可直接被 `--bind` 判为 PASS 的五份报告 + `round.json`，exit 0，并打印 `window.startedAt < 第一臂 run.startedAt` 与 `window.finishedAt > 最后一臂 run.finishedAt` 的实测时间戳。
- [ ] 跑者每条单轴变异被具名拒绝并打印「退出码 + 第一个具名理由」：`uncommitted-product:<path>`(3)、`artifact-moved-during-round`(1)、`product-moved-during-round`(1)、`root-moved-during-round`(1)，并打印控制总数。
- [ ] 跑者在真实树上被真正用过一次：本轮这组报告与 `round.json` 是它产出的，贴完整输出与退出码（证明它不是只在夹具里绿）。
- [ ] `docs/evidence/goal927/round/README.md` 写明次序：产品集任何提交 ⇒ 整轮失效 ⇒ 用 `goal927-round-runner.mjs` 一条命令重跑（产物与记录同一次刷新），并注明求值根是 goal criterion worktree 而非主检出/develop（贴该段落原文）。

## DoD

- `goal/GOAL-927` 上带着一次真实跑出来的轮次（五份报告 + 声明窗口 + 与树一致的产物记录），求值根 `/home/yale/work/quay-worktrees/goal-GOAL-927` 的 HEAD 等于该提交，且**在这台 gate 用来判 AC-1070 的机器上** `--bind` 读 PASS——不是本任务 worktree 里绿就算数。
- 随后一轮 goal gate 对 AC-1070 记下 `verdict: pass` 的 GateEvent，其 `treeSha` 与该提交的 `HEAD^{tree}` 相等（贴 event 行原文；这是复判，不是自证）。
- 跑者治本的那一面被实测：贴出它在求值根上产出本轮的完整输出，以及它至少一次具名拒绝「产品/产物在轮内移动」的负控制输出——下次产品提交后不再只能靠人记得重跑。
- 早前失效的次序被写进载体而不是记忆：`round/README.md` 里的次序与本次提交里的命令一致且可执行。

## Touches

- scripts/analysis/goal927-round-runner.mjs (new)（新增跑者）
- plugin/test/goal927-round-runner.test.mjs (new)（跑者的测试文件：正控制 + 四条单轴变异，与本任务要求的跑者 `--self-test` 是同一组控制的两种载体）
- docs/evidence/goal927/shipped-entry.json (new)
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

