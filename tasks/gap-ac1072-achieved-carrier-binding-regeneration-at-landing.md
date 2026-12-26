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
6. **判定不变的对照**：贴改前/改后同一组 fixture 的判定一致性；若为让聚合判据在轮内跑完而动过成本（`2026-12-26T19:45:40.388Z` 轮在 AC-1072 处 `criterionAborted:true`，轮 709s，`filing`/`semantic-probe` 被 defer），必须证明判定不变且在它自己声明的 `timeoutMs: 660000` 内跑完。

## AC

- [ ] AC1｜起点读数如实可复现：在 `/data/home/yale/work/quay-worktrees/goal-GOAL-927` 跑 AC-1072 判据原文，记录 exit + 首行（本轮为 exit 1、含 `stale-audit-binding:scripts/analysis/goal927-branch-model-acceptance.mjs:08759efd`；若开工时已绿则如实记「起点已绿」并由 AC5 的真实落地读数承担）；同根跑 AC-1065 判据原文，记录 exit + 首行；粘该根 `git rev-parse HEAD`。⛔ 不得为满足本行去改动任何绑定。
- [ ] AC2｜承接点先于改动存在：贴出落地步既有的「本落地改了哪些路径」读数的来源（文件 + 函数 + 行号）与一次真实读数；并用 `git diff` 证明没有新写 git 读取器/解析器（新增行里无 `spawnSync("git"` / `execFileSync("git"` / `spawnAsync("git"`）。
- [ ] AC3｜派生的绑定，不是写死的路径：把四个被审计路径逐个 `grep -F` 改动后的实现 ⇒ 各 0 处字面量；并粘一条对照「同一次落地 diff、两条不同的 fixture 载体声明 ⇒ 读数不同」，证明判定输入来自 `goals/` 的载体声明。
- [ ] AC4｜三臂实跑（fixture）：正臂无读数、负臂恰好一条 `landing-moved-achieved-carrier-binding:<ac>:<path>`（ac 与 path 都对）、对照臂零读数；三臂各粘 exit code + stdout 行。另粘 NOT-EVALUATED 臂（载体声明读不到）与「合格」在输出上可区分。
- [ ] AC5｜求值根上两条判据都 exit 0：在一次真实 goal 线落地之后，于 `/data/home/yale/work/quay-worktrees/goal-GOAL-927` 跑 AC-1065 与 AC-1072 的判据原文 ⇒ 各 exit 0；AC-1072 的 stdout 须含 `achievedJudged` ≥ 1 且 `refuted:0`。粘两行 stdout + 落地 commit id。
- [ ] AC6｜判定不变且在预算内：贴改前/改后同一组 fixture 的判定一致性对照（同输入同判定），并贴在求值根跑 AC-1072 判据的总耗时（须 < `timeoutMs: 660000`；⛔ 不以「被轮杀掉」当作读数）。
- [ ] AC7｜没有越过人的裁定：用只读命令证明 `goals/AC-1072-*.md` 与 `goals/AC-1065-*.md` 两个记录未被本任务修改（`git log -1 --format=%H` + diff 为空），且实现里没有冻结路径或例外名单（`grep -F` 被审计路径 = 0 处，与 AC3 同一读数）。

## DoD

- 真实落地：检测接进**真实**落地步，并在一次真实 goal 线落地里产出过读数（⛔ 只以 fixture 三臂代替）；求值根上 AC-1065 与 AC-1072 的判据原文实测各 exit 0（`achievedJudged ≥ 1, refuted:0`）；下一次移动被审计路径的落地会产出按名读数（真实落地里出现过一次，⛔ 只写在测试里）。
- 失败如实落痕：「读不到载体声明 / 读不到落地 diff / 判定不可跑」各有独立取值（NOT-EVALUATED），⛔ 不与「无读数（合格）」同形（硬规则 3b）。
- 手裁边界保留：「终局审计何时成立 / 是否冻结被审计路径 / 是否给审计载体开例外」仍归 `gap-meta-call-goal-927-ac-1072-ac-1065`（needs-human）；本任务的交付不替它落任何一侧。

## Touches

- plugin/scripts/worker-fan-in.ts
- plugin/test/worker-fan-in.test.mjs
- docs/evidence/goal927/independent-audit.json
- tasks/gap-ac1072-achieved-carrier-binding-regeneration-at-landing.md