---
id: gap-ac1065-audit-stale-after-ac1070-bind-merge
title: AC-1065 的独立审计载体在 AC-1070 bind 提交 d359293d 进入 goal 线后陈旧（auditedPaths 仍记
  08759efd，判据重算得 d359293d；记录 achieved 的 43ff28ffe 自己就复现不出那次 pass）⇒ 在 goal
  判据求值根当前 tip 重生成审计、四负控按名红、落地后在求值根实测 exit 0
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
goal_ac: AC-1065
---
**type:** plan

## Proposal

### 一、本轮读数（2026-12-27；判据求值根 `/data/home/yale/work/quay-worktrees/goal-GOAL-927`，HEAD `59938edccd21e` = `goal/GOAL-927` tip）

AC-1065 今天以「一条被违反的需求」形态红，只红一条，判据原文直接从 goal store 取（⛔ 不手抄）：

```
$ cd /data/home/yale/work/quay-worktrees/goal-GOAL-927
$ sh -c "$(node --experimental-strip-types /data/home/yale/work/quay/packages/quay/bin/quay.ts goal show AC-1065 --json | jq -r .criterion)"
UNMET: 1 final-audit requirement(s) not met: stale-audit-binding:scripts/analysis/goal927-branch-model-acceptance.mjs:08759efd2b7815d830152de89a1f0c5dfcd2bb37!=d359293d5a9f8f50f8216a7a1a0b905e849e04ef
exit=1
```

### 二、根因（每条都能一条命令复查）

判据对每个 `auditedPaths[*].path` 在**它自己的 cwd**（= 判据求值根）里跑 `git log -1 --format=%H -- <path>`，要求等于载体记录值。载体 `docs/evidence/goal927/independent-audit.json` 的 `auditedPaths[3]` 记的是 `{path: scripts/analysis/goal927-branch-model-acceptance.mjs, commit: 08759efd…, committedAt: 2026-12-25T06:30:18+08:00}`，而该路径在求值根上的最后一次提交是 `d359293d5`：

```
$ git -C /data/home/yale/work/quay-worktrees/goal-GOAL-927 log -1 --format='%H %cI %s' -- scripts/analysis/goal927-branch-model-acceptance.mjs
d359293d5a9f8f50f8216a7a1a0b905e849e04ef 2026-12-26T15:11:56+08:00 goal927 bind: an empty round directory is its OWN not-evaluated state
```

**为什么记的是旧提交**：载体是在 `0257d926b`（2026-12-26T15:56:20+08:00，task 分支）上生成的，而那棵树**不含** `d359293d`：

```
$ git -C /data/home/yale/work/quay-worktrees/goal-GOAL-927 merge-base --is-ancestor d359293d 0257d926b ; echo $?
1
```

`d359293d` 是经 goal 线 `0b3ca3120`（15:16:45+08）→ `d3c0b6c9b`（15:18:04）→ `0ac5c8102`（15:20:08）这一串 goals 提交进入 lineage 的。载体生成时读到 `08759efd`（12-25 06:30:18）本身没错；**错在合并**：载体所在的 task 分支被合进 `goal/GOAL-927` 后两边的最新提交同时存在，判据在 `59938edcc` 上重算就得到 `d359293d`，载体不再绑定当前源码 ⇒ `stale-audit-binding`。这正是 AC-1065 要拒绝的东西（「源码在审计之后被改过」），⛔ 不是判据本身要改。

**另一条实测事实（必须写进审计，⛔ 不许当噪音略过）**：记录 achieved 的那个提交 `43ff28ffe`（2026-12-26T22:26:42+08:00）**自己就复现不出那次 pass**：

```
$ git -C /data/home/yale/work/quay-worktrees/goal-GOAL-927 log -1 --format=%H 43ff28ffe -- scripts/analysis/goal927-branch-model-acceptance.mjs
d359293d5a9f8f50f8216a7a1a0b905e849e04ef
```

⇒ 那次 achieved 是在一个不含 `d359293d` 的读数上作出的（求值根当时落后于 goal tip），**不是**「判据允许旧绑定」。所以本任务的交付必须包含「在**当前**判据求值根、在**该根 HEAD 上**能复现」，而不只是「生成那一刻绿」。

### 三、为什么此前两次修复没守住（`done` 承接不算重复，它是不成立的证据）

`goal_ac: AC-1065` 现无在飞承接，两次承接均 `done`：

- `gap-ac1065-criterion-shell-unrunnable-same-semantics`（done）：修的是判据经 `/bin/sh -c` 跑不起来的形状问题，不涉及绑定新鲜度。
- `gap-ac1065-final-independent-audit-carrier`（done）：产出了本载体与 `scripts/analysis/goal927-independent-audit-verify.mjs`。**它没守住的具体缺口**：其 AC5 只要求 `git merge-base --is-ancestor <auditedTip> HEAD`（自证一次祖先关系），**没有**要求生成树含 `goal/GOAL-927` tip、或含每条被审计路径的最新提交；于是载体在一个缺 `d359293d` 的分支上被判绿，合进 goal 线后立刻陈旧。

⇒ 本轮交付的判据比上次**更强**：审计须在「含 goal tip 的树」上重读事实，并在**判据求值根本身**exit 0（⛔ 不是在自己的 task 分支上自证）。

### 四、这三个证据文件不在主检出的分叉基上（执行者必须知道）

`docs/evidence/goal927/independent-audit.json` 与它的两个 provenance 日志**只存在于 `goal/GOAL-927`**（实测 `git cat-file -e`：`author`/`develop` 皆 no，`goal/GOAL-927` yes）。任何从 develop 派生的 task worktree 上这三个路径**不存在**，因此 `## Touches` 按该 store 的结构标签把它们标为 `(new)`（含义＝「执行者的基上没有、由本任务在树里产出」），⛔ 不是「仓库里从没有过」。执行者取旧内容的唯一合法途径是 `git -C <主检出> show goal/GOAL-927:<path>`（⛔ 不从 develop 或主检出工作树读，那两份是旧/不存在）。

<!-- dedup-ref --> 去重：现存 `gap-meta-call-goal-927-ac-1072-ac-1065`（needs-human，未带 `goal_ac`）已把「终局审计何时成立 / 要不要冻结被审计路径 / 要不要给审计载体开 AC-1072 例外」交给人类排期裁定；本任务**不裁那条**，只在当前 tip 上让判据重新为真。另外 2026-12-27 实测：60 个 todo/ready 任务逐个扫 `## Touches`，没有任何一个声明这四条被审计路径，所以一次新审计在结构上不是「一生成就注定陈旧」。

## Plan

1. **先复现红**（只读）：在判据求值根跑 §一 那条 `goal show AC-1065 --json | jq -r .criterion` + `sh -c`，粘 exit code 与首行。
2. **在含 goal tip 的树上重读事实**（⛔ 不在自己的 task 分支上读）：四条 `auditedPaths` 各自 `git log -1 --format='%H %cI %s' -- <path>`；`auditedTip` = 该树 `git rev-parse HEAD`；主检出 `path` / live `symbolic-ref --short HEAD` / `--no-optional-locks -c core.quotePath=false status --porcelain` 里的 `dirtyFiles`；`isolatedTask` 的 `worktreePath`、`tasks/<id>.md`、`landingCommit` 及其 `merge-base --is-ancestor`。旧载体从 `git show goal/GOAL-927:docs/evidence/goal927/independent-audit.json` 取（见 §四）。
3. **重写载体** `docs/evidence/goal927/independent-audit.json`：`generatedAt` 晚于四条被审计路径的最新 `%cI`；`auditor.implementerRead=false`；`auditor.dispatchedBy` 不在 `implementer.tasks` 里；`commands` ≥3 且每条 `{cmd, exit:<整数>}`；`discrepancies: []`；`conclusion.verdict` 有值；`auditedTip` 是求值根 HEAD 的祖先。**每个值都要有一条能重跑出同样结果的命令**记进 `audit-commands.log`。
4. **四条负控**（复用既有 `scripts/analysis/goal927-independent-audit-verify.mjs`，⛔ 不新写判据副本）：`--arm stale-binding|pre-implementation|fixture-primary|fixture-isolated` 各一次，要求 exit 1 且首行分别含 `stale-audit-binding` / `pre-implementation-audit` / `primary-not-main-worktree` / `fixture-isolated-task`；四条记进 `negative-controls.log`。
5. **投放并在求值根实跑**：把新载体写进 `/data/home/yale/work/quay-worktrees/goal-GOAL-927/docs/evidence/goal927/`，在**该根**跑判据要求 exit 0（这是本任务自己的验收动作，不依赖他人后续合并）；承载分支提交这三个文件，由既有 fan-in 进 `goal/GOAL-927`。
6. **同一轮内复算**：在求值根对四条路径再跑一次 `git log -1 --format=%H`，必须仍等于载体记录值；若期间又有提交移动了其中任一条，**在同一轮里重生成**，⛔ 不许带着旧绑定交付。
7. 本任务只改三个证据文件，不改源码、不改判据、不改 goal 记录；既有 `plugin/test/goal927-independent-audit-verify.test.mjs` 作为回归必跑，但不改它 ⇒ 不进 Touches。

## AC

- [ ] AC1｜起点红可复现：在 `/data/home/yale/work/quay-worktrees/goal-GOAL-927` 跑 `sh -c "$(node --experimental-strip-types /data/home/yale/work/quay/packages/quay/bin/quay.ts goal show AC-1065 --json | jq -r .criterion)"`，exit 1 且首行含 `stale-audit-binding:scripts/analysis/goal927-branch-model-acceptance.mjs:`（本轮读到 `08759efd… != d359293d…`）。粘 exit code 与首行。
- [ ] AC2｜新载体的四条 `auditedPaths` 与求值根重算逐条相等：对 `packages/quay/src/core/branch-model.ts`、`packages/quay/src/domain/execution-branch-policy.ts`、`packages/quay/src/init.ts`、`scripts/analysis/goal927-branch-model-acceptance.mjs` 各跑 `git -C /data/home/yale/work/quay-worktrees/goal-GOAL-927 log -1 --format='%H %cI' -- <path>`，`%H` == 载体值，且载体 `generatedAt` 不早于每条 `%cI`。粘四条读数 + `generatedAt`。
- [ ] AC3｜主检出身份：`realpath(primaryCheckout.path)` == 求值根里 `git worktree list --porcelain` 首条 worktree 的 realpath；其 live `git --no-optional-locks -C <path> symbolic-ref --short HEAD` == 载体 `primaryCheckout.branch` 且 ≠ `develop`；`dirtyFiles` 非空且每条都仍在 live `git --no-optional-locks -c core.quotePath=false -C <path> status --porcelain` 去前 3 字节后的条目集合里。粘三组读数。
- [ ] AC4｜真实隔离任务：`isolatedTask.worktreePath` 匹配 `quay-worktrees/` 且该目录在盘上；`tasks/<id>.md` 在求值根存在；`landingCommit` 满足 `git cat-file -e <c>^{commit}` 且 `git merge-base --is-ancestor <c> HEAD` exit 0（HEAD = 求值根 HEAD）。粘四条读数。
- [ ] AC5｜结构与 provenance 齐备：`node -e` 读载体打印 `auditor.implementerRead`（须 false）、`auditor.dispatchedBy`、`implementer.tasks.includes(dispatchedBy)`（须 false）、`commands.length`（≥3）与逐条 `typeof exit`（number）、`discrepancies.length`（0）、`conclusion.verdict`；且 `audit-commands.log` 至少有 3 条 `$ <cmd>` + `exit=` 记录能重跑出同样结果。粘该读数与日志条数。
- [ ] AC6｜四条负控按名红：`node scripts/analysis/goal927-independent-audit-verify.mjs --worktree /data/home/yale/work/quay-worktrees/goal-GOAL-927 --arm stale-binding|pre-implementation|fixture-primary|fixture-isolated` 各一次，exit 1 且 stderr 首行含对应码。粘 4 组 exit code + 首行（这才是「夹具链与陈旧审计不得通过」的实测，⛔ 不以判据文本写了这条检查代替）。
- [ ] AC7｜判据在求值根实跑为绿（本轮自己做的验收动作）：把新载体写进 `/data/home/yale/work/quay-worktrees/goal-GOAL-927/docs/evidence/goal927/independent-audit.json` 后，在该根跑 AC1 首句命令 ⇒ exit 0；粘整行 stdout（含 `verdict` 与 `auditedPaths` 条数）与该根 `git rev-parse HEAD`。
- [ ] AC8｜同一轮内复算仍绑定：在该求值根对四条被审计路径各跑 `git log -1 --format=%H -- <path>`，仍等于载体记录值。粘四条读数 —— 证明审计不是生成那一刻新鲜、合并进 goal 线后立刻陈旧（上次正是这样红的）。
- [ ] AC9｜只读与不越界：`--arm pass` 前后各记一次主检出 `git --no-optional-locks status --porcelain | wc -l` 与 `git -C <主检出> rev-parse HEAD`；本任务不得改判据、不得改 goal 记录、不得改 ref/index 之外的东西；`git status --porcelain` 新增条目（主检出与求值根各记一次）只含 `## Touches` 里的路径。粘读数并说明差异归因。

## DoD

真实落地 = 新载体已进 `goal/GOAL-927`（`generatedAt` ⛔ 不是 `2026-12-26T07:51:05.095Z`），四条 `auditedPaths` 绑定求值根当前最后提交，**且**在 `goalCriterionWorktreeDir`（`/data/home/yale/work/quay-worktrees/goal-GOAL-927`，detached at goal tip）上实跑 AC-1065 判据 exit 0，四条负控仍按名红；每个载体值都能由 provenance 里的命令重跑出来。⛔ 不以「任务 done」「分支已合并」「生成时绿」「负控代码写在判据里」冒充。若复算发现任一被审计路径又被移动 ⇒ 在同一轮里重生成，否则不得置 done。⚠️ 下一次有任何提交移动这四条路径之一时，本判据会按设计重新变红（那是 AC-1065 要的「陈旧不得通过」，不是本任务的回归）；届时是「再取一次终局审计」还是「给审计载体开例外」，仍归 `gap-meta-call-goal-927-ac-1072-ac-1065`（needs-human）的人裁决，⛔ 本任务不替人决定。

## Touches

- docs/evidence/goal927/independent-audit.json (new)
- docs/evidence/goal927/independent-audit.provenance/audit-commands.log (new)
- docs/evidence/goal927/independent-audit.provenance/negative-controls.log (new)
- tasks/gap-ac1065-audit-stale-after-ac1070-bind-merge.md
