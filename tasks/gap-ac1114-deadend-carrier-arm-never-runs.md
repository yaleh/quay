---
id: gap-ac1114-deadend-carrier-arm-never-runs
title: AC-1114 的死局载体臂从未在生产轮执行：`planDeadEndCarriers` 只活在 goal/GOAL-927，生产 anchor
  加载的主检出 goal-driver.ts 零命中 ⇒ AC-1064 四条准入全满足却 7 轮无载体
status: ready
labels:
  - gap
  - defect
  - mechanism
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1114
---
## Proposal

（本轮读数 2026-12-31，cwd=主检出 `/data/home/yale/work/quay`）

### 判据此刻为假，且点名的是别人

`AC-1114` 的判据逐字执行 ⇒ **exit 1**：

```
UNMET: 1 AC(s) read active-goal-violated (criterion false, no in-flight task) in 6+ of the last 8 goal
rounds and have neither a todo/ready/needs-human task declaring goal_ac nor an open draft-GOAL
adjudication on their goal: AC-1064(GOAL-927)
```

`AC-1064`（GOAL-927）在 `.quay/goal-round.jsonl` 的最近 8 轮里 **7 轮**读 `{"state":"active-goal-violated","taskCount":0}`；唯一例外是 `2026-12-30T21:02:20Z` 那条 `not-evaluated`（该轮被 `anchor-kind-stop:self-refresh` 截断）。它挂过的四条 `goal_ac: AC-1064` 载体 —— `gap-ac1064-spawn-deadline-refusal-not-in-writing-tree`、`gap-ac1064-spawning-ac-undeclared-deadline`、`gap-ac1064-timeoutms-reading-self-match`、`gap-meta-goal-store-criterion-address` —— **全部 `done`**，`tasks/` 里没有一条在办。

### 死局梯子对它的算术：`exhausted`

`.quay/goal-filing.jsonl` 里 AC-1064 的终态行，倒着数：

- `2026-12-29T21:44:43.925Z` `not-filed / deduped-by-skill`，`deadEnd:true`，`blockedBy` 正是上面那三条 done 任务；
- `2026-12-26T21:08:46.857Z` `not-filed / deduped-by-skill`，`deadEnd:true`；
- `2026-12-25T00:14:46.043Z` `not-filed / no-task`（不是死局 ⇒ 清零）。

连续 2 条 ⇒ `goalFilingDeadEnds` 给 `rung:"exhausted"` / `action:"ask-human"`（`goal-driver.ts:2634`），`goalFilingThrottle` 给 `reason:"dead-end"` / `nextEligibleAt:null`（`goal-driver.ts:2823`）。

### 四条准入条件全满足，载体却没被立

`planDeadEndCarriers`（`goal-driver.ts:2765`）要求 ①`rung==="exhausted"` ②`taskFacts` 可读且无 live `goal_ac` 载体 ③goal 记录可读且无 `draft`+`subjectGoal` ④本轮 `goal-gaps` 里该 AC 在违反臂。今天四条**逐条成立**：①如上；②四条载体全 done、`tasks/` 零条在办；③GOAL-927 无 draft 裁定（否则 AC-1114 的判据会把它 `exempt` 掉）；④最近 8 轮 7 轮 `active-goal-violated`。

确定性 id `deadEndCarrierTaskId("AC-1064","GOAL-927")` = `gap-meta-call-deadend-ac-1064-goal-927`。**该文件不存在**（`ls` ⇒ No such file）。同一条臂对 AC-1072 确实产出过：`tasks/gap-meta-call-deadend-ac-1072-goal-927.md` 在，其 body 自述「goal-driver 机械采集于 2026-12-30T14:58:25.170Z」。

⇒ 这条臂**执行过**，但在 AC-1064 进入违反臂之后**再没执行过**。AC-1064 进入违反臂的时刻是 `2026-12-30T17:49:28.191Z`；从那轮到 `22:33:53.348Z` 共 **7 轮**，一轮都没产出。

### 为什么：生产 anchor 加载的那份代码里没有这条臂

本工作区在跑的是：

```
quay-anchor-quay-1798664538976.service
  node --experimental-strip-types /data/home/yale/work/quay/plugin/scripts/driver-anchor.ts __anchor --root /data/home/yale/work/quay
```

`driver-kinds.ts:122` 把 goal kind 映射到 `"goal-driver.ts"`，按插件根解析 ⇒ 加载的是**主检出**那份。而：

```
$ grep -c 'planDeadEndCarriers' /data/home/yale/work/quay/plugin/scripts/goal-driver.ts
0
$ grep -c 'planDeadEndCarriers' /data/home/yale/work/quay-worktrees/goal-GOAL-927/plugin/scripts/goal-driver.ts
4
```

⚠️ 上面「按插件根解析 = 主检出」是读码推断，不是本轮实测；执行者必须先打印实际加载路径（见 AC7）再改代码。若生产其实从别处加载，诊断的另一半仍然成立且可独立复核：AC-1064 在 7 轮里全在违反臂，确定性 id 的载体却始终不存在。

### 早先的修复为什么没站住

`gap-ac1114-exhausted-deadend-files-no-carrier` 的实现在 **`ab35e374f`**（4 files, +638/−10：`goal-driver.ts` / `meta-driver.ts` / 两个测试）。而：

```
$ for ref in develop author master; do git merge-base --is-ancestor ab35e374f $ref && echo "in $ref" || echo "NOT in $ref"; done
NOT in develop / NOT in author / NOT in master
$ git show develop:plugin/scripts/goal-driver.ts | grep -c planDeadEndCarriers
0
$ git show develop:plugin/scripts/meta-driver.ts | grep -c 'linkless?: "multi-ac"'
0
$ git show develop:plugin/test/goal-gap-filing-dedup-deadend.test.mjs | grep -c planDeadEndCarriers
0
```

它只活在 `goal/GOAL-927`（以及两条恰好包含该历史的 task 分支）。那次任务是在 **goal worktree** 里实跑取证并据此翻 `done` 的 —— AC-1072 的载体就是那一次产出。**证据为真，取证路径不是生产的代码路径**：那次 `--once` 跑的是 goal worktree 里带该臂的 goal-driver，而持续跑轮的是主检出里不带它的那一份。⇒ 机制对生产从未生效，AC-1072 那条载体是**一次性产物**，不是一个持续机制。

这正是「merge ≠ done」的一个具体形态：产出的**对象**（载体任务、任务体）经 `task_write` 落到了共享检出并提交进 develop，所以任务记录看起来是落地的；而**代码**留在了一条从未被合入权威基线的分支上。

### 修法

把该臂落到**生产实际加载的那份载体**上，并证明它在跑轮里执行：

1. 把 `ab35e374f` 的死局载体臂（`planDeadEndCarriers` / `deadEndCarrierTaskId` / `renderDeadEndCarrierBody` / `runDeadEndCarrierPass` 及其 `filing_deadend_carriers` 轮 fact）落到 `develop`，主检出再经 ff 跟上。若 `ab35e374f` 的父提交与今天的 develop 已分叉，**重放**而不是整分支合并；判据是「develop 上该符号可读」，不是「那次提交仍在新历史里」。
2. 一轮**机械**（`--spawn-cap 0`，零 LLM）的真实生产轮必须产出 AC-1064 的载体。这是本任务的核心测量：臂必须在**无 LLM 的轮**里也能落盘，否则它又会退化成「LLM 一停就无声」的通道。
3. ⛔ 不改 AC-1114 / AC-1064 / GOAL-927 的任何记录，⛔ 不改 AC-1114 的 criterion，⛔ 不把载体写成 `todo`/`ready` 来让判据「看起来满足了」。`todo`/`ready` 虽然也能进判据的 `live` 集合，但它们会把一条**没有可执行 AC** 的裁定对象放进派发池，每轮空烧一个 worker —— 正是 `**PARKED**` 标记要防的。

### 未选的臂

- **只补 `timeoutMs` 让 AC-1064 自己转绿**：那修的是 AC-1064 的**内容**，不是 AC-1114 的**机制**。而且判据读最近 8 轮历史 ⇒ 即便今天补全，`streak` 仍有 7，要等 3 轮才降到 `need=6` 以下；期间 AC-1114 每轮照旧红。两件事都在理，但本任务只做机制那一件。
- **给 GOAL-927 立 draft 裁定**：能满足判据的另一臂，但 `handlerKindFor` 按 goal 匹配 ⇒ 会把整个 GOAL-927 的全部 AC 一并推进「人手里」，而死的只有一条。载体臂是 per-AC 的。

### 同族的第二处（硬规则 5b）

AC-1064 的判据此刻也为假，逐字读数点名 6 条：

```
GOAL-927 ACs whose criterion spawns a child but declare no record timeoutMs: AC-1097,AC-1110,AC-1111,AC-1112,AC-1114,AC-1115
```

这是 AC-1064 的**内容**红，与上面的**机制**红是两条独立的病：机制修好后 AC-1064 仍会红（只是它会有 live 载体、不再「没人管」）。⛔ 本任务不顺手补这 6 条声明 —— 那属于另一条判据的内容，混进来会让本任务的回退臂（AC5）说不清是机制起了作用还是判据被喂绿了。写在这里是为了让下一轮的立案者拿到现成读数，不必再摸一遍。

〔本条是我的判断，不是人的裁定；若人认为该合并，经 `quay-task-operator` 改本任务体，⛔ 不要另起一条重复任务。〕

### 去重与粒度

<!-- dedup-ref --> 机制关键词 `planDeadEndCarriers` / `filing_deadend_carriers` / `deadEndCarrierTaskId` 全库搜：命中任务只有 `gap-ac1114-exhausted-deadend-files-no-carrier`（**done**，本臂的作者；本条正是「它的实现没落地」—— 按 skill 步骤 2a，done 的认领不算重复）。在办任务里声明 `goal_ac: AC-1114` 的：**0 条**；声明 `goal_ac: AC-1064` 的：**0 条**。`task-granularity-advice.ts` 对本案 Touches 返回 `peers:[gap-meta-rundraft-pass-cherry-pick-to-develop]`（ready，共享 `plugin/scripts/goal-driver.ts`）与 `mentions:[gap-meta-rundraft-flip-ready-after-delivery]`（todo）。决定 **separate**：peer 是 draft-commitment reading pass 的 cherry-pick 交付，属另一机制；合并会把「死局载体臂落地」与「draft pass cherry-pick」塞进一条落不了地的任务。两者共享文件 ⇒ 调度器本就串行，合并不换来并行度。

## Acceptance Criteria

- [ ] **机制在权威基线上可读（红-first，今天两条都是 0）**：`git show develop:plugin/scripts/goal-driver.ts | grep -c 'planDeadEndCarriers'` ⇒ ≥1 **且** `grep -c 'planDeadEndCarriers' plugin/scripts/goal-driver.ts`（主检出）⇒ ≥1。修复前两条读数并排贴出（本轮实测均为 `0`）。
- [ ] **真实生产轮产出 AC-1064 载体（不是夹具；且无 LLM）**：`node --no-warnings --experimental-strip-types plugin/scripts/goal-driver.ts --root /data/home/yale/work/quay --once --spawn-cap 0 --json` ⇒ 该轮记录里 `filing_deadend_carriers.entries` 含 `{"ac":"AC-1064","state":"filed","carrier":"gap-meta-call-deadend-ac-1064-goal-927"}`；`tasks/gap-meta-call-deadend-ac-1064-goal-927.md` 上 `grep -c '^status: needs-human$'`=1、`grep -qE '^goal_ac: AC-1064$'` 命中、首行含 `**PARKED**`；`git show develop:tasks/gap-meta-call-deadend-ac-1064-goal-927.md` 同形（⇒ 在 develop 上也可读）。
- [ ] **AC-1114 判据转绿**：`node packages/quay/bin/quay.js goal gate AC-1114 --json` ⇒ criterion exit 0、`verdict:"pass"`，并自报 `{"rounds":8,"need":6,"starved":0}`；修复前同一命令 exit 1 且逐字点名 `AC-1064(GOAL-927)`。两次读数并排贴 Evidence。⛔ 不许改 `goals/AC-1114-*.md` 的 criterion，⛔ 不许改 AC/GOAL 状态。
- [ ] **幂等（第二轮不重复立案）**：紧接着再跑一轮同一命令 ⇒ `tasks/` 里 `status: needs-human` 且 `goal_ac: AC-1064` 的任务数 = **1**；该轮 `filing_deadend_carriers.entries` 对应条目 `state:"exists"`、`carrier` 是同一条 id。
- [ ] **判据能取假（回退臂）**：把 `planDeadEndCarriers` 的 `d.rung !== "exhausted"` 判据短路成恒 `skip-not-violated` ⇒ ①纯函数 `file` 臂必红 ②AC-1064 载体不再产生 ③`goal gate AC-1114` 回到 exit 1 并再次点名 `AC-1064(GOAL-927)`；复原后三者复绿。**回退前后四次读数全贴**（⛔ 只贴绿的那次）。
- [ ] **纯函数零 I/O（结构上不可有第二份 tasks/ 读取）**：用 `node -e` 截取 `planDeadEndCarriers` 的函数体，统计 `readFileSync|readdirSync|execFileSync|spawnSync` 命中数 ⇒ **0**，exit 0；且 `grep -c 'export async function readTaskFacts' plugin/scripts/goal-driver.ts` ⇒ 1。
- [ ] **落地可复核（不是「分支上有」）**：`git merge-base --is-ancestor <携带该臂的提交 sha> develop` ⇒ exit 0，并把该 sha 贴进 Evidence；同时贴出 `systemctl --user show quay-anchor-quay-1798664538976.service -p ExecStart` 的实际输出，回答「生产到底加载哪一份 goal-driver.ts」—— 这是 Proposal 里标为推断的那一半的取假点。

## Definition of Done

- [ ] **DoD1** 上面 7 条 AC 全部实跑通过，每条贴 command + exit code + 关键 stdout/stderr 摘录（⛔ 不写「测过了」「已实现」）。
- [ ] **DoD2 判据能取假**：AC5 的回退前后四次读数全贴，并指出短路点落在哪一行。
- [ ] **DoD3 载体是人能裁的对象，不是又一个读数**：载体体内可直接读出「谁挡的（`blockedBy`）、试了几次（`attempts`）、哪几条是合法终局、每条怎么关」；⛔ 不改 AC-1064 / GOAL-927 的任何状态，⛔ 不勾任何 AC。
- [ ] **DoD4 写清早先的修复为什么没站住**：贴 `git merge-base --is-ancestor ab35e374f <ref>` 对 develop / author / master 的三条读数（本轮实测均 NOT）＋ `git show develop:plugin/scripts/goal-driver.ts | grep -c planDeadEndCarriers` = 0，并说明「在 goal worktree 取证并翻 done」为何没能让机制对生产生效。
- [ ] **DoD5 无新前置（硬规则 12）**：本任务不新增任何「必须先 X 才能 Y」；若引入了新的门槛，给出它的实际发生率读数，否则降为观察项。
- [ ] **DoD6 ADR-007 暗轴**：写清该 diff 是否进入 `L_D`/`L_G` 边集。若改动全在 `plugin/scripts/goal-driver.ts` 内、`goal-driver.ts:63` 的既有 import 边不变 ⇒ 写「**不进入该图**」，⛔ 不写成 `L_D=0` / `L_G=0`。

## Touches

- `plugin/scripts/goal-driver.ts`
- `plugin/test/goal-gap-filing-dedup-deadend.test.mjs`
- `tasks/gap-ac1114-deadend-carrier-arm-never-runs.md`

（运行期创建的载体 `tasks/gap-meta-call-deadend-ac-1064-goal-927.md` 的 id 在立案时即可确定，但它是**本任务的产物**而非本任务的 diff —— 由机械臂落盘。其路径写进 Evidence 与 `filing_deadend_carriers.entries[].carrier`。）
