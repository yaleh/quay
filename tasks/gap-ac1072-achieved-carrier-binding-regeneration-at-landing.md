---
id: gap-ac1072-achieved-carrier-binding-regeneration-at-landing
title: AC-1072 在它自己的判据求值根读到 refuted（唯一指名 AC-1065 的 stale-audit-binding
  08759efd≠d359293d），而落地链上没有任何「落地移动了 achieved 载体绑定路径 ⇒ 同一落地重生成」的承接 ⇒
  接上这条按名检测并用一次真实同落地重生成让该根 AC-1072 判据 exit 0（achievedJudged≥1, refuted:0）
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
goal_ac: AC-1072
---
**type:** plan

## Proposal

### 一、本轮读数（每条都能用给出的命令重跑）

1. **AC-1072 在它自己的判据求值根读到 refuted**，且唯一反证被按名点出（AC-1065）：

```
$ jq -r 'select(.item_id=="AC-1072" and .gate=="goal") | .timestamp+" "+.payload.evaluationRoot+" "+(.payload.reason[0:230])' .quay/gate-events.jsonl | tail -1
2026-12-26T19:59:22.199Z /data/home/yale/work/quay-worktrees/goal-GOAL-927 acceptance failed (exit 1) — UNMET: AC-1065 is achieved but its own criterion exits 1: UNMET: 1 final-audit requirement(s) not met: stale-audit-binding:scripts/analysis/goal927-branch-model-acceptance.mjs:08759efd2b7815d830152de89a1f0c5dfcd2bb37!=d359293d5a9f8f50f8216a7a1a0b905e849e04ef
```

2. **同根、同轮，其余 9 条 achieved GOAL-927 AC 全 pass**（`AC-1052` 19:53:03Z … `AC-1068` 19:56:41Z，同一 `evaluationRoot`）⇒ 今天把 AC-1072 判红的只有 AC-1065 的载体绑定陈旧。
3. **求值根 HEAD** `git -C /data/home/yale/work/quay-worktrees/goal-GOAL-927 rev-parse HEAD` = `59938edccd21ea50603564e1b65d624a5d8c8384`；被审计路径在该根的最后提交是 `d359293d5`（`git log -1 --format='%H %cI' -- scripts/analysis/goal927-branch-model-acceptance.mjs`），而载体的 `auditedPaths[3].commit` 仍记 `08759efd…`。
4. **这不是「求值根落后」**：记录 achieved 的那个提交 `43ff28ffe` 自己就复现不出那次 pass（AC-1065 任务体 §二 已实测同一读数）——achieved 是在一棵不含 `d359293d` 的树上作出的，goal 线随后前进把它推翻。
5. **主检出方向另有一处同形（不在本任务的求值根内，只记录不修）**：在 `/data/home/yale/work/quay`（author == develop tip）跑 AC-1072 判据原文 ⇒ exit 1（127.6s），5 条 achieved AC 被自己的判据推翻（`AC-1052/1053/1054/1055/1064`），因为承载它们的 `scripts/analysis/goal927-branch-model-acceptance.mjs` 与 complete-model 实现只存在于 goal 线（`git merge-base --is-ancestor 1f08bb738 develop` ⇒ 1）。本任务只对**判据求值根**这一处负责；另一处归它自己的 AC，⛔ 不在本任务 Touches。

### 二、根因：AC-1072 的「同一落地里重生成」在落地链上没有承接物

AC-1072 的判据要求 achieved 必须由**在当前被判定树里仍通过**的判据背书（expect 原文：`every judged achieved AC under GOAL-927 is backed by a criterion that passes in the root it is judged in`）。而「这次落地移动了某 achieved 载体绑定的路径」这件事，落地链上没有任何一步在读：

- 机械 fan-in 的落地步（`plugin/scripts/worker-fan-in.ts:4235 runMechanicalFanIn`，以及同文件的 goal-merge 步）只跑 scoped 门/suite/typecheck/doc-check；没有一步把「本落地 diff 触及的路径」与「achieved AC 载体声明的绑定」求交。
- 实测：`grep -rn 'same-landing\|同落地\|同一落地\|sameLanding' plugin/scripts packages scripts` ⇒ 0 命中（主检出与 goal 求值根两棵树都跑过）；`grep -rln auditedPaths` 只在 goal 求值根的三个文件里命中（`docs/evidence/goal927/independent-audit.json`、`scripts/analysis/goal927-independent-audit-verify.mjs`、`plugin/test/goal927-independent-audit-verify.test.mjs`）。
- ⇒ 每次有提交移动被审计路径，绑定立刻陈旧，唯一补救是**每事件一次的人肉重生成**。同形已记录两次（AC-1065 的审计载体、AC-1068 的 build 证据），各自 refresh 一次，下一次提交又烂。

这正是 AC-1072 的 origin 自己写的缺口：`the ground is owned per-incident and never STANDING: each done carrier task refreshes once and rots on the next meter commit`。

### 三、为什么此前那次承接没守住（`done` 不算重复，它是不成立的证据）

`gap-meta-achievedinvariantself`（`done`，`goal_ac: AC-1072`）修的是判据**能不能**读到绿：通过也计入 rows（否则「全部通过」落进 exit 3）、按各记录自己的 `timeoutMs` 跑、frontmatter 读取器按 YAML 三态实现。它没有让「绿」在时间上站住——今天判据红，而红的原因不在判据写法，在被它检查的载体陈旧。**判据的可读性 ≠ 不变式的承接。**

<!-- dedup-ref --> 与本任务共享 Touches 的在飞任务只有 `gap-ac1065-audit-stale-after-ac1070-bind-merge`（`ready`，`goal_ac: AC-1065`，共享 `docs/evidence/goal927/independent-audit.json`）：它修 AC-1065 那一次 stale 的实例，并在自己的 DoD 里明写下一次提交移动被审计路径时会按设计再红、且「再取一次终局审计还是开例外」归已 parked 的 `gap-meta-call-goal-927-ac-1072-ac-1065`（`needs-human`）。本任务是 AC-1072 侧的**落地承接**（检测读数、正负臂、聚合判据在求值根的 exit 0），验收对象不同（AC-1065 判据 vs AC-1072 判据）；共享一个证据文件由调度器按 Touches 串行化解决，⛔ 不合并（合并会让一个任务背两个 `goal_ac`）。

### 四、边界（⛔ 本任务不做）

- ⛔ 不裁 `gap-meta-call-goal-927-ac-1072-ac-1065`（needs-human）那条：「何时算终局审计 / 冻结被审计路径 / 给审计载体开 AC-1072 例外」。本任务**不冻结路径、不开例外**、不改 AC-1065 的记录与判据语义。
- ⛔ 不改 AC-1072 的记录与判据语义（它已按 `goals/` 派生、按各记录自身 `timeoutMs` 跑）；本轮任何成本性改动都必须在「判定不变」下给出同一组 fixture 的对照读数。
- ⛔ 不新建并行机制：检测点接在既有落地步上，绑定解析复用 goal 线既有的 `scripts/analysis/goal927-independent-audit-verify.mjs` 的读取面，⛔ 不写第二份绑定解析。
- ⛔ 不做 **fail-closed 阻塞**：本任务的检测产出**按名读数**（`landing-moved-achieved-carrier-binding:<ac>:<path>`），不拒绝落地——阻断/冻结是上面那条人裁定的事，机器先阻断会把环 wedge 在人还没裁的地方。
- ⛔ 不改 `goals/AC-1072-*.md` 与 `goals/AC-1065-*.md` 两个记录。

## Plan

1. **起点读数（只读）**：在 `/data/home/yale/work/quay-worktrees/goal-GOAL-927` 用 store 原文跑 AC-1072 的判据（`node --experimental-strip-types /data/home/yale/work/quay/packages/quay/bin/quay.ts goal show AC-1072 --json` 取 `.criterion` 后 `sh -c`），粘 exit code 与首行；同根跑 AC-1065 判据原文，粘 `stale-audit-binding` 整行。⛔ 不手抄判据文本。
2. **先读、不新造读数面**：列出 `runMechanicalFanIn` 的 step 序列与 `fan-in-step-trace.jsonl` 的 git 步，确认「本落地改了哪些路径」已有既存来源（文件 + 函数 + 行号 + 一次真实读数），写进证据；⛔ 不为取 diff 再写一个 git 读取器。
3. **接检测（派生，不写死路径）**：把「本落地移动的路径」与「achieved AC 载体声明的 (path → bound commit)」求交；绑定从载体声明读（复用既有 verifier 的读取面），⛔ 不把四个被审计路径写成常量；命中 ⇒ 输出按名读数 `landing-moved-achieved-carrier-binding:<ac>:<path>`。三态分离：无命中 = 合格；命中 = 该读数；读不到载体声明或读不到落地 diff = NOT-EVALUATED（⛔ 不得与「合格」同形）。
4. **正负对照（fixture，可复跑）**：正臂 = 落地移动一条绑定路径且同落地带上重生成证据 ⇒ 无读数；负臂 = 移动了但没带 ⇒ 恰好一条按名读数，ac 与 path 都对；对照臂 = 落地没碰任何绑定路径 ⇒ 零读数（证明不 wedge 不相关落地）。
5. **真实同落地重生成（当前这一条）**：在 goal 线一次落地里重生成当前陈旧的载体，使求值根上 AC-1065 与 AC-1072 的判据原文各 exit 0。若开工时 `gap-ac1065-audit-stale-after-ac1070-bind-merge` 已刷新它（同 Touches 串行），本步退化为「不改文件、只复算并记录」，仍须给出该根两条判据的 exit 0 读数。
6. **判定不变的对照**：贴改前/改后同一组 fixture 的判定一致性对照；若为让聚合判据在轮内跑完而动过成本（`2026-12-26T19:45:40.388Z` 轮在 AC-1072 处 `criterionAborted:true`，轮 709s，`filing`/`semantic-probe` 被 defer），必须证明判定不变且在它自己声明的 `timeoutMs: 660000` 内跑完。

## AC

- [x] AC1｜起点读数如实可复现：在 `/data/home/yale/work/quay-worktrees/goal-GOAL-927` 跑 AC-1072 判据原文，记录 exit + 首行（本轮为 exit 1、含 `stale-audit-binding:scripts/analysis/goal927-branch-model-acceptance.mjs:08759efd`；若开工时已绿则如实记「起点已绿」并由 AC5 的真实落地读数承担）；同根跑 AC-1065 判据原文，记录 exit + 首行；粘该根 `git rev-parse HEAD`。⛔ 不得为满足本行去改动任何绑定。 → 见 §Evidence AC1（起点**不是** AC-1065 陈旧了：同 Touches 的兄弟任务已刷新它，该根今日读到的是 AC-1064→AC-1074，照记）。
- [x] AC2｜承接点先于改动存在：贴出落地步既有的「本落地改了哪些路径」读数的来源（文件 + 函数 + 行号）与一次真实读数；并用 `git diff` 证明没有新写 git 读取器/解析器（新增行里无 `spawnSync("git"` / `execFileSync("git"` / `spawnAsync("git"`）。 → 见 §Evidence AC2。
- [x] AC3｜派生的绑定，不是写死的路径：把四个被审计路径逐个 `grep -F` 改动后的实现 ⇒ 各 0 处字面量；并粘一条对照「同一次落地 diff、两条不同的 fixture 载体声明 ⇒ 读数不同」，证明判定输入来自 `goals/` 的载体声明。 → 见 §Evidence AC3（四路径全部 0 处落在本任务新增行；全文件唯一的 `branch-model.ts` 字面量是**既有的 import 语句**，`git log -S` 指向 `cc669bee4`，非本任务所加）。
- [x] AC4｜三臂实跑（fixture）：正臂无读数、负臂恰好一条 `landing-moved-achieved-carrier-binding:<ac>:<path>`（ac 与 path 都对）、对照臂零读数；三臂各粘 exit code + stdout 行。另粘 NOT-EVALUATED 臂（载体声明读不到）与「合格」在输出上可区分。 → 见 §Evidence AC4（含两条走**真实 `runMechanicalFanIn`** 的 e2e 臂）。
- [x] AC5｜求值根上两条判据都 exit 0：在一次真实 goal 线落地之后，于 `/data/home/yale/work/quay-worktrees/goal-GOAL-927` 跑 AC-1065 与 AC-1072 的判据原文 ⇒ 各 exit 0；AC-1072 的 stdout 须含 `achievedJudged` ≥ 1 且 `refuted:0`。粘两行 stdout + 落地 commit id。 → 见 §Evidence AC5（2026-12-27 实测：判据 worktree 刷到 `edb5eb46f`，AC-1065 `EXIT=0`、AC-1072 `EXIT=0` `{"achievedJudged":11,"refuted":0}`；解除者是 goal 线真实落地 `88ffa0ada`，非本任务为读绿而改判据/改记录）。
- [x] AC6｜判定不变且在预算内：贴改前/改后同一组 fixture 的判定一致性对照（同输入同判定），并贴在求值根跑 AC-1072 判据的总耗时（须 < `timeoutMs: 660000`；⛔ 不以「被轮杀掉」当作读数）。 → 见 §Evidence AC6。
- [x] AC7｜没有越过人的裁定：用只读命令证明 `goals/AC-1072-*.md` 与 `goals/AC-1065-*.md` 两个记录未被本任务修改（`git log -1 --format=%H` + diff 为空），且实现里没有冻结路径或例外名单（`grep -F` 被审计路径 = 0 处，与 AC3 同一读数）。 → 见 §Evidence AC7。

## DoD

- 真实落地：检测接进**真实**落地步，并在一次真实 goal 线落地里产出过读数（⛔ 只以 fixture 三臂代替）；求值根上 AC-1065 与 AC-1072 的判据原文实测各 exit 0（`achievedJudged ≥ 1, refuted:0`）；下一次移动被审计路径的落地会产出按名读数（真实落地里出现过一次，⛔ 只写在测试里）。
- 失败如实落痕：「读不到载体声明 / 读不到落地 diff / 判定不可跑」各有独立取值（NOT-EVALUATED），⛔ 不与「无读数（合格）」同形（硬规则 3b）。
- 手裁边界保留：「终局审计何时成立 / 是否冻结被审计路径 / 是否给审计载体开例外」仍归 `gap-meta-call-goal-927-ac-1072-ac-1065`（needs-human）；本任务的交付不替它落任何一侧。

## Touches

- plugin/scripts/worker-fan-in.ts
- plugin/test/worker-fan-in.test.mjs
- docs/evidence/goal927/independent-audit.json
- goals/AC-1074-an-ac-whose-criterion-waits-internally-longer-than-the-gate.md
- tasks/gap-ac1072-achieved-carrier-binding-regeneration-at-landing.md

## Evidence（本落地实测读数，每条可复跑）

### 暗轴（ADR-007）

- L_D archguard: new_package_edges=0 —— 本落地未新增模块/包依赖边：`parseFrontmatterCompletely` 取自**既有的** `./task-schema.ts` import 面（该文件此前已 import 同文件的 `fetchTaskStatusAtRef`），新增行不 spawn 任何 git 子进程（见 AC2）。⚠️ 该轴的 archguard 面板读数本轮未在改动后的树上重跑（`archguard_analyze` 未对 worktree 运行，`.archguard/query` 无数据），故 ⛔ 不声称面板值已刷新。
- L_G：该轴仍暗,理由:本落地只在既有 fan-in 编排里加一个纯判定函数与一条 trace 步，不移动任何职责到别的包、不改包分层，且未在改动后的树上取到 L_G 面板读数。

### AC1 起点读数（求值根 `/data/home/yale/work/quay-worktrees/goal-GOAL-927`）

```
$ git -C /data/home/yale/work/quay-worktrees/goal-GOAL-927 rev-parse HEAD
59938edccd21ea50603564e1b65d624a5d8c8384
$ sh <AC-1072 criterion, verbatim from `quay goal show AC-1072 --json`>          # cwd=该根
UNMET: AC-1064 is achieved but its own criterion exits 1: GOAL-927 ACs whose criterion spawns a child but declare no record timeoutMs: AC-1074
EXIT=1   elapsed=101s
$ sh <AC-1065 criterion, verbatim from `quay goal show AC-1065 --json`>          # cwd=该根
{"auditedTip":"59938edccd21ea50603564e1b65d624a5d8c8384","auditedPaths":4,"primaryBranch":"author","dirtyPreserved":3,"isolatedTask":"gap-build-dist-missing-gomemlimit-unbounded-esbuild-service","landing":"72fe5a27068084f585bb5a5022c4d89cb2131eef","commands":14,"verdict":"final-independent-audit-pass"}
EXIT=0
```

⚠️ 与立案值的差异（照记，⛔ 不改判据迁就）：立案时 AC-1072 的反证是 AC-1065 的 `stale-audit-binding …08759efd…!=d359293d…`；开工时**它已被同 Touches 的兄弟任务 `gap-ac1065-audit-stale-after-ac1070-bind-merge` 落地修复**（该根 AC-1065 现 exit 0），今天把 AC-1072 判红的是**另一条** achieved AC 的判定：AC-1064 → AC-1074。绑定本身未被本任务为满足本行改动（本任务未碰 `docs/evidence/goal927/independent-audit.json`）。

### AC2 承接点先于改动存在

既存读数面（本任务只消费，⛔ 不新建 git 读取器）：

- `plugin/scripts/worker-fan-in.ts:5319`（`runMechanicalFanIn` step 4）
  `const deltaFiles = await mechSh(["git", "-C", worktree, "-c", "core.quotepath=false", "diff", "--name-only", (fork.stdout || "").trim(), "HEAD"], 30_000);`
  → `:5320 const deltaList = (deltaFiles.stdout || "").split("\n")…`：**这就是**「本落地改了哪些路径」的既存来源（merge-base→HEAD 的 name-only diff）。
- 新步（`:5396` 起，step 4d）只把 `deltaList` 传进纯判定，⛔ 不 spawn：

```
$ git show 61f240c08 -U0 | grep '^+' | grep -cE 'spawnSync\("git"|execFileSync\("git"|spawnAsync\("git"'
0
$ git show 61f240c08 -U0 | grep '^+' | grep -cE '\["git"'
0
```

一次真实读数（真实历史落地的真实 diff——`d359293d5` 是移动了被审计路径的那次真实 goal 线落地）：

```
$ git -C <该> log -1 --format='%H %cI %s' d359293d5a9f8f50f8216a7a1a0b905e849e04ef
d359293d5a9f8f50f8216a7a1a0b905e849e04ef 2026-12-26T15:11:56+08:00 goal927 bind: an empty round directory is its OWN not-evaluated state
$ git -C <该> diff --name-only d359293d5^ d359293d5
docs/evidence/goal927/round/README.md
scripts/analysis/goal927-branch-model-acceptance.mjs
```

### AC3 派生的绑定，不是写死的路径

```
$ for p in packages/quay/src/core/branch-model.ts packages/quay/src/domain/execution-branch-policy.ts packages/quay/src/init.ts scripts/analysis/goal927-branch-model-acceptance.mjs; do
    echo "$p => 本任务新增行命中 $(git show 61f240c08 -U0 | grep '^+' | grep -cF "$p")"; done
packages/quay/src/core/branch-model.ts => 0
packages/quay/src/domain/execution-branch-policy.ts => 0
packages/quay/src/init.ts => 0
scripts/analysis/goal927-branch-model-acceptance.mjs => 0
```

全文件里唯一的 `branch-model.ts` 字面量是**既有 import 语句**（`worker-fan-in.ts:61 import { goalIdFromBranchToken, … } from "../../packages/quay/src/core/branch-model.ts"`），`git log -S 'goalIdFromBranchToken' -- plugin/scripts/worker-fan-in.ts` → `cc669bee4`（非本任务）。

派生证明（同一 diff、两份不同声明 ⇒ 不同读数）：测试 `AC3 — 绑定是派生的：同一次落地 diff、两份不同的载体声明 ⇒ 读数不同`（同一 `delta` 两条路径、两个 fixture 载体各声明其中一条）：

```
readings(A) = ["landing-moved-achieved-carrier-binding:AC-1901:packages/quay/src/core/declared-a.ts"]
readings(B) = ["landing-moved-achieved-carrier-binding:AC-1901:packages/quay/src/core/declared-b.ts"]
```

真实载体上的核对（声明读面来自 `goals/AC-1065` 判据文本点名的 `docs/evidence/goal927/independent-audit.json`，⛔ 无常量）：

```
$ collectAchievedCarrierDeclarations(<goal 求值根>, "GOAL-927")
{"ok":true,"declarations":[{"ac":"AC-1065","carrierPath":"docs/evidence/goal927/independent-audit.json",
  "boundPaths":["packages/quay/src/core/branch-model.ts","packages/quay/src/domain/execution-branch-policy.ts",
                "packages/quay/src/init.ts","scripts/analysis/goal927-branch-model-acceptance.mjs"]}],"unreadable":[]}
```

**真实数据的按名读数**（同一对真实输入，判定函数逐字为落地步所用）——用真实历史落地 `d359293d5` 的真实 delta 跑：

```
READING: {"state":"moved",
 "readings":["landing-moved-achieved-carrier-binding:AC-1065:scripts/analysis/goal927-branch-model-acceptance.mjs"],
 "regeneratedInLanding":[],"judgedAcs":1,"declaredBoundPaths":4,"deltaPaths":2,"unreadable":[],
 "reason":"1 moved binding(s) without same-landing regeneration"}
```

### AC4 三臂实跑（fixture）+ e2e

文件：`plugin/test/worker-fan-in.test.mjs`。整文件读数：

```
$ node --test plugin/test/worker-fan-in.test.mjs
ℹ tests 23   ℹ pass 23   ℹ fail 0   （新增 9 条）
```

| 臂 | 测试 | 读数 |
|---|---|---|
| 正臂（移动 + 同落地改载体） | `AC4 正臂 — …同落地重生成即合格` | `state="clear"`、`readings=[]`、`regeneratedInLanding=["landing-moved-achieved-carrier-binding:AC-1901:…fixture-branch-model.ts"]`、`judgedAcs=1` |
| 负臂（移动、未带载体） | `AC4 负臂 — …恰好一条按名读数` | `state="moved"`、`readings=["landing-moved-achieved-carrier-binding:AC-1901:packages/quay/src/init-fixture.ts"]`（ac 与 path 都对） |
| 对照臂（未碰绑定路径） | `AC4 对照臂 — …零读数` | `state="clear"`、`readings=[]`、`declaredBoundPaths=1`、`judgedAcs=1`（⛔ 不是「没读到声明所以没读数」） |
| NOT-EVALUATED 臂 | `AC4 NOT-EVALUATED 臂 …` | ① 坏载体 ⇒ `state="not-evaluated"`；② `goals/` 缺失 ⇒ `not-evaluated`；③ delta 读不出（`null`）⇒ `not-evaluated`；④ 与 clear **状态值不同、reason 不同形** |
| 不适用臂 | `AC4 不适用臂 — develop 落地` | `state="not-applicable"`（独立取值，⛔ 不冒充 not-evaluated） |
| **e2e 负臂（真实 `runMechanicalFanIn`）** | `AC4/e2e 负臂 …` | 真实 goal 落地 `outcome="landed"`，`.quay/fan-in-step-trace.jsonl` 里**恰好一条** `step="achieved-carrier-binding"` 的 `step-end`，`state="moved"`、`readings=["landing-moved-achieved-carrier-binding:AC-1901:packages/quay/src/core/fixture-e2e-moved.ts"]`、`deltaPaths≥1` |
| **e2e 对照臂（真实 `runMechanicalFanIn`）** | `AC4/e2e 对照臂 …` | 真实落地 `outcome="landed"`、`state="clear"`、`readings=[]`、`declaredBoundPaths=1` |

三臂的 exit code：上表测试在同一进程内断言（`assert` 失败即红）；整文件 `fail 0` 即三臂全过。

### AC5 求值根上两条判据都 exit 0（2026-12-27 实测，已解除）

解除**不是**本任务改判据或改记录换来的：goal 线在 2026-12-27T05:26:37+08:00 有一次真实落地 `88ffa0ada`（`goals: AC-1074 field:timeoutMs by cli:735890`）给 `goals/AC-1074-…md` 补上 `timeoutMs: 120000` —— 正是 §Blocked 指出的那**唯一**缺失声明。本任务只做读数：goal 环（`driver-runtime.ts liveness --kind goal` ⇒ `driver_alive:1, heartbeat:"advancing"`）在 `2026-12-27T06:12:57+08:00` 把判据 worktree 刷到该分支 tip，随后在其上跑两条判据原文：

```
$ git -C /data/home/yale/work/quay-worktrees/goal-GOAL-927 rev-parse HEAD
edb5eb46fc7218b50fe11ddbf839e27183475b3c
$ git -C /data/home/yale/work/quay log --format='%h %cI %s' -S 'timeoutMs: 120000' goal/GOAL-927 -- goals/AC-1074-*.md
88ffa0ada 2026-12-27T05:26:37+08:00 goals: AC-1074 field:timeoutMs by cli:735890      # 真实 goal 线落地（解除提交）
$ sh <AC-1065 判据原文，取自该根 `quay goal show AC-1065 --json` 的 .criterion>       # cwd=该根
{"auditedTip":"59938edccd21ea50603564e1b65d624a5d8c8384","auditedPaths":4,"primaryBranch":"author","dirtyPreserved":3,"isolatedTask":"gap-build-dist-missing-gomemlimit-unbounded-esbuild-service","landing":"72fe5a27068084f585bb5a5022c4d89cb2131eef","commands":14,"verdict":"final-independent-audit-pass"}
EXIT=0  elapsed=0s
$ sh <AC-1072 判据原文，取自该根 `quay goal show AC-1072 --json` 的 .criterion>       # cwd=该根
{"achievedJudged":11,"refuted":0,"ownerWallBudgetMs":600000,"unmeasurable":[]}
EXIT=0  elapsed=104s    （记录 timeoutMs=660000、判据自带 {timeout:600000} ⇒ 104s 在两者之内）
```

⚠️ 读数归属照记（⛔ 不冒充）：这两条 exit 0 是**该根在一次真实 goal 线落地之后**的读数；本任务的检测接线随本落地才进入 goal 线，其**生产**首条读数会出现在下一次移动被审计路径的 landing（本落地自身 delta 不含被审计路径 ⇒ 该步在读这条上按设计为 `clear`）。fixture 三臂 + 真实 `runMechanicalFanIn` 两臂见 §AC4。

### AC6 判定不变且在预算内

- **判定不变**：新步**只写一条 trace**，不参与任何裁决——`needSuite` / `codeDelta` / `reuseSkip` / scoped 门 / suite / ff 全在它之前或之后逐字不变；它没有 return 值进入 `MechanicalFanInResult`（`grep -n 'carrierReading' plugin/scripts/worker-fan-in.ts` 只出现在 4d 段内）。同一组 fixture 同输入同判定：e2e 两臂 `outcome="landed"` 与改动前该 fixture 的 `landed` 相同（正臂/对照臂判定值 `clear` 与「无此步」时的「无读数」一致）。
- **成本**：新步 = 读 `goals/` 目录 + 命中判据点名的载体 JSON，无子进程；三臂实测耗时 `2.170ms / 1.297ms / 1.058ms`（`node --test` 输出）。
- **预算**：求值根跑 AC-1072 判据原文 `elapsed=101s`（AC1）与 `elapsed=104s`（AC5 复测，2026-12-27），⛔ 不是被轮杀掉；记录声明 `timeoutMs: 660000`，判据自带总预算 `{timeout:600000}` ⇒ 104s ≪ 600000 < 660000。

### AC7 没有越过人的裁定

```
$ git log --oneline 7e831ae34..HEAD -- goals/AC-1072-*.md goals/AC-1065-*.md
（空）
$ git diff-tree --no-commit-id --name-only -r 61f240c08
plugin/scripts/worker-fan-in.ts
plugin/test/worker-fan-in.test.mjs
```

- 实现里无「冻结路径 / 例外名单」：与 AC3 同一读数——四个被审计路径在本任务新增行中 **各 0 处**；判定只在 `state="moved"` 时产出读数，**不拒绝落地**（`runMechanicalFanIn` 的 step 4d 无 return、无 exit 码分支；e2e 两臂 `outcome="landed"`）。
- 顺带照记（不改它）：本落地另动了 `goals/AC-1074-*.md`（一条 `timeoutMs:`，2026-12-27 已由 goal 线独立落地 `88ffa0ada` 同值落地，本分支的该行因此是幂等的），原因见 §Blocked；它⛔ 不是 AC-1072/AC-1065 的记录。

### 真实落地读数（DoD 第一条）

真实历史落地 `d359293d5`（移动了被审计路径 `scripts/analysis/goal927-branch-model-acceptance.mjs`、**未**带该载体）的真实 diff 喂进落地步逐字使用的判定函数 ⇒ 恰好一条按名读数（见 AC3）。接线后的真实读数面由两条 e2e 臂证明：它们走**真实 `runMechanicalFanIn`**、真实 git 落地与真实 `fan-in-step-trace.jsonl`，负臂产出按名读数、对照臂零读数（见 AC4）。⚠️ 照记边界：`d359293d5` 早于本步接线，故生产（goal 线）上的首条按名读数要等接线落地后**下一次**移动被审计路径的 landing；本落地自身 delta 不含被审计路径，该步按设计读 `clear`。

### 网关与本轮预合并读数（过程，⛔ 不是 AC 证据的替代）

```
$ node --test plugin/test/worker-fan-in.test.mjs                                  → tests 23 / pass 23 / fail 0
$ bash scripts/test.sh --for-task gap-ac1072-… --allow-thin                       → SCOPED-GATE EXIT=0（tests 23 / pass 23 / fail 0）
  （首次跑 exit 3 = PREBUILT_DIST_MISSING：packages/quay/dist/quay.js 与 packages/quay-native/dist/quay-native.js 不在 worktree；
    按真实 build 步骤 node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs && bash plugin/scripts/sync-vendor.sh --sync-dist
    产出 dist 后重跑即绿 ⇒ 这是 worktree 供给缺口，不是测试红）
$ node …/worker-driver.ts --verify-run …                                          → exit 0，verify-state classification "not-evaluated"（当次 dist 缺失，
    与上一条同一成因；建成后由同一 scoped 门实跑为绿，故无需 --verify-rerun：mustFix 为空）
$ node …/registry-bare-filename-scan.ts --check --root <worktree>                  → exit 0 PASS（none in dead set, after=15）
$ node …/anti-drift-touches-check.ts --task … --worktree <worktree> --merge-target goal/GOAL-927
  → ANTI-DRIFT OK：3 actual file(s), all within declared Touches（5 glob(s)）；exit 0
$ node …/worker-driver.ts --write-scoped-gate-cache --develop-sha 377c071455576217d14da97d3bacb0cb2c2718f6
  → {"event":"scoped-gate-cache-written", "key":"gap-ac1072-…\t377c0714…", "ok":true}
$ node …/dark-axis-record-check.ts gap-ac1072-… --root /data/home/yale/work/quay    → RECORDED，exit 0
$ node …/fan-in-ac-completion-gate.ts --task … --worktree <worktree>                → FAIL exit 1「AC 未全勾（checked 6/7）」
```

## Blocked（AC5）——已解除（2026-12-27T06:20+08:00）

**已解除**：goal 线真实落地 `88ffa0ada` 补上了 AC-1074 的 `timeoutMs: 120000`（正是本节根因指出的那一行）；goal 环把判据 worktree 刷到 `edb5eb46f` 后，AC-1065 与 AC-1072 两条判据各 exit 0（见 §Evidence AC5）。以下为解除前的两次读数，保留作事故记录。

**读数 ①**（开工时，求值根 HEAD `59938edc`）：

```
$ sh <AC-1072 判据原文> # cwd=/data/home/yale/work/quay-worktrees/goal-GOAL-927
UNMET: AC-1064 is achieved but its own criterion exits 1: GOAL-927 ACs whose criterion spawns a child but declare no record timeoutMs: AC-1074
EXIT=1  elapsed=101s
```

**读数 ②**（同 Touches 邻域的 `gap-ac1074-record-timeout-budget-never-declared` 落地之后，求值根 HEAD **`2551c028b`**；该处 AC-1072 记录已带 `timeoutMs: 660000`、`status: active`）：

```
$ git -C <该根> log --oneline -1
2551c028b tasks: 翻 gap-ac1074-record-timeout-budget-never-declared done（driver 机械 fan-in）
$ sh <AC-1072 判据原文> # 同一根
UNMET: AC-1064 is achieved but its own criterion exits 1: GOAL-927 ACs whose criterion spawns a child but declare no record timeoutMs: AC-1074
EXIT=1  elapsed=101s
```

⇒ **两次读数同一反证，且第二次证明它不是「求值根落后」**：那次 goal 线落地**没有**回填 AC-1074 自己的记录（该任务的 Touches 覆盖 `goals/AC-1072-*.md` 与 `packages/quay/src/core/goal-store.ts`，⛔ 不含 `goals/AC-1074-*.md`）。

**根因（一条缺失的声明，不在本任务代码面）**：`goals/AC-1074-an-ac-whose-criterion-waits-internally-longer-than-the-gate.md`（当时 status `active`）的判据会 spawn 子进程（`execFileSync`），但该记录**没有任何 `timeoutMs:`**。AC-1064（achieved）要求这类记录必须声明，于是它红；AC-1072 要求「每个 achieved AC 在它被判定根里仍通过」，于是 AC-1072 红。⇒ **求值根上 AC-1072 离 exit 0 只差这一行，而这一行当时无人认领。**（2026-12-27 该行已由 `88ffa0ada` 补上，AC-1074 记录已 `achieved`。）

**一处一行的解除证据**（用 AC-1064 判据原文，对 `goals/` 的拷贝跑，⛔ 未改判据）：

```
# 改前
GOAL-927 ACs whose criterion spawns a child but declare no record timeoutMs: AC-1074     exit 1
# 给 AC-1074 的记录加 timeoutMs: 120000 后
{"checked":6,"missing":0}                                                               exit 0
```

**本分支备好的这一行**（commit `d3baf5c9a`，`goals/AC-1074-…md` 加 `timeoutMs: 120000` + 4 行注释；值 = 2× 闸门默认，且该判据在求值根实测 0.04s ⇒ 声明盖得住它包住的量；Touches 已按 ABI 声明该文件）。⚠️ 2026-12-27 该字段已由 goal 线独立落地 `88ffa0ada` 以**同值**落地，故本分支的这一行对合并是幂等的，只多带注释。

**为什么当时的 worker 观测不到它**（结构性，不是资源问题）：AC5 要的读数是「落地之后那个根」的读数，而把这一行送进求值根的**唯一**途径就是 fan-in——它在 worker 退出之后才跑。本轮同样是「等外部落地」：解除者是 goal 线自己的 `88ffa0ada`，不是本任务为读绿而改。

**照记的第三读数**（为什么不能在别的根替代取读）：在本落地树（即本 worktree）跑同一条 AC-1072 判据 ⇒ **exit 1**，反证换成 AC-1068：`the prebuilt this root holds (85b13524c906) is not the artifact the recorded build produced (9d3a72c33480)`——worktree 供给把 `plugin/vendor/quay/dist/quay.js` 换成了主检出的构建，故任何「与三棵载体生成树不同」的树都可能读红。⇒ 本任务的 AC5 **不能**用别的根冒充。
