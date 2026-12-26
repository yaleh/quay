---
id: gap-ac1073-parse-before-execute-fix-never-reached-develop
title: AC-1073：parse-before-execute（不可解析判据 ⇒ not-evaluated(syntax)）只活在
  goal/GOAL-926 的 cf6ae1a81，develop 与主检出从未收到 ⇒ 生产面 goal gate 仍把 AC-1069 记
  verdict=fail（台账 57/57 条 fail）；把机制落到 develop + 主检出同步 + canonical 重跑出非定论事件，使
  AC-1073 判据逐字 exit 0
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-926
goal_ac: AC-1073
---
**type:** execution

## Proposal

**缺陷形态是「修法存在，但从没到过生产面」——不是没写，也不是写错。** 全部读数本轮实测（2026-12-27，主检出 `/data/home/yale/work/quay`，分支 `author`）。

### 一、AC-1073 的判据今天红，且红点只有一个

把 store 里 AC-1073 的 criterion 逐字取出（`quay goal show AC-1073 --json --root /data/home/yale/work/quay`，3444 字节）后 `sh <file>`：

```
UNMET: 1 shell-unparseable active AC criterion(s) were scored as definitive results (an unrunnable criterion is not a violated requirement): AC-1069 is not shell-parseable yet the gate recorded verdict=fail at 2026-12-26T18:02:22.301Z
EXIT=1     （实测 21.8s）
```

同刻枚举 canonical store：active AC **12** 条，`sh -n -c <criterion>` 失败 **1** 条 = **AC-1069**（`sh: 1: Syntax error: "(" unexpected`）。⇒ 这条判据的绿由「AC-1069 的最新 goal 事件不是 pass/fail」唯一决定。

### 二、原因：机制只在 goal 分支上，develop 与主检出都没有它

- 修法 commit = `cf6ae1a81`（"acceptance: parse before execute — an unparseable criterion is not-evaluated (syntax), not fail"）；`git branch -a --contains cf6ae1a81` ⇒ **只有 `goal/GOAL-926`**。
- `git merge-base --is-ancestor cf6ae1a81 develop` ⇒ 非零（**不在 develop**）；对 `author` 同。
- `git rev-list --count develop..author` = 0、`author..develop` = 0 ⇒ 主检出与 develop 同一提交，两者都没有修法。
- `git show develop:packages/quay/src/core/acceptance-runner.ts | grep -c '"syntax"'` = **0**：develop 的 `verdictFromAcceptance` 仍只从 `timedOut / code===null / 126|127 / exit 3` 派生 cause，其余一律 `verdict:"fail"` ⇒ 判据不是 shell 源文本时 `/bin/sh -c` exit 2 被记成「判据为假」。
- 这正是 AC-1071（AC-1073 所 supersede 的那条）判据绿而目标未达的成因：AC-1071 只逐条 `sh -n` 判据文本、从不读 gate 的 verdict（见 AC-1073 记录自己的 `origin`），所以「机制不在生产树上」这一维它结构上看不到。

### 三、canonical 台账：AC-1069 的 goal 事件 57 条，`fail` 57 条

`verdict` 计数 = `{"fail":57}`，actor 全部 `goal-cli`，最新一行（逐字）：

```
{"id":"9caab5aa-5dc8-4910-a851-ddb29bdb0ac3","item_id":"AC-1069","gate":"goal",
 "verdict":"fail","actor":"goal-cli","timestamp":"2026-12-26T18:02:22.301Z",
 "payload":{"reason":"acceptance failed (exit 2) — /bin/sh: 1: Syntax error: \"(\" unexpected",
            "durationMs":4.89,"evaluationRoot":"/data/home/yale/work/quay-worktrees/goal-GOAL-927", ...}}
```

⇒ 一条从未被执行过的量具，在 canonical 台账里是「违反需求」的证据（硬规则 3b）。

### 四、要落地的机制长什么样（落地时逐条对账，⛔ 不重设计）

`cf6ae1a81` 改的 5 个文件：

- `packages/quay/src/core/acceptance-runner.ts`：`AcceptanceResult.syntaxError` 只在 `/bin/sh -n -c <同一段 shell 文本>` **拒绝**时置位（criterion 从未执行，`code` 保持 null）；`precheckSpawnError` 单独表达「预检自己起不来」⇒ 落既有 `spawn` 臂，⛔ 不冒充 `syntax`；`NotEvaluatedCause` 加 `"syntax"`；`verdictFromAcceptance` 把 `syntaxError` 放在**判定链最前**的一支 ⇒ `not-evaluated (syntax)`，reason 带 shell 自己的诊断（`FAILURE_REASON_MAX_CHARS` 截断不变）。
- `packages/quay/src/core/goal-store.ts`：P6 激活闸的可评估性从 `gateRes.code === null || gateRes.timedOut` 改为读三态 verdict（`verdictFromAcceptance(gateRes).verdict === "not-evaluated"`）。
- 测试：新 `packages/quay/test/goal-criterion-shell-syntax.test.mjs`（10 例）+ `goal-gate-verdict-mapping.test.mjs`（+13 行）；`packages/quay/src/cli/help.ts` 文本对齐。
- ⛔ **不按 exit code 分类**：exit 2 也是 `grep` / `diff` 的正常失败值，按 code 猜会把真实违反洗成 not-evaluated（反方向的同一种混淆）。
- ⛔ **不用 bash**：接受面是 `/bin/sh`（本机 dash）；`-n` 换个 shell 会放行 dash 跑不了的文本。
- ⛔ **不新设数值阈值**：每轮多一次 ~2–5ms spawn，`recordGateCost` 形状不动。

### 五、单一连通点：一处修法覆盖全部 goal 事件写入者（硬规则 5b）

写 `gate: "goal"` 事件的代码点 4 处：`core/goal-store-sweep.ts:196`、`core/goal-store-sweep.ts:244`、`quay-native/src/mcp-server.ts:677`、`core/goal-store.ts:2126`（本轮 `grep -rn 'gate: "goal"'` = 6 命中，另 2 处是读者 `goal-merge.ts:158` / `goal-store-ledger.ts:50` 的注释）。除 capability 拒绝臂（不执行）外，每个写入者的 verdict 都取自 `runAcceptance`：`goal-store-sweep.ts:228`、`mcp-server.ts:653`、`goal-store.ts:2104`，加 `gate/factories/goal.ts` 的 `makeGoalGate` ⇒ 修在 `runAcceptance` / `verdictFromAcceptance` 即全覆盖。AC3 要求执行时把这张表**重新枚举**（⛔ 不假定仍等于立案值）。

### 六、写入者用的是哪棵树（决定「只落 develop」够不够）

- `.quay/goal-driver.pid` = `2009979`；`readlink /proc/2009979/cwd` = `/data/home/yale/work/quay`，cmdline = `node --experimental-strip-types /data/home/yale/work/quay/plugin/scripts/driver-anchor.ts __anchor --root /data/home/yale/work/quay` ⇒ driver 的代码根是**主检出**。
- AC-1069 最新事件的 `payload.evaluationRoot` = `/data/home/yale/work/quay-worktrees/goal-GOAL-927`（criterion 的执行 cwd），与代码根是两件事。
- ⇒ 修法只在 develop 上时，主检出仍跑旧代码（CLAUDE.md：主检出落后 develop 时生产跑的是旧代码）。落地后主检出必须 ff 同步到 develop（`git rev-list --count develop..author` = 0），否则生产整轮照旧记 fail。

<!-- dedup-ref --> 机制去重（⛔ 不按症状关键词）：立案前 `grep -rn '^goal_ac: *AC-1073' tasks/` 与 `grep -rn 'AC-1073' tasks/` 均为空 ⇒ 无在飞声明。相邻但不重复三条：`gap-goal927-activation-gate-criterion-root`（todo，goal_ac AC-1066）处理激活闸**跑在哪棵树**（root 推导）；`gap-goal927-ac1069-closure-criterion-unrunnable-and-root-blind`（needs-human，goal_ac AC-1069）处理 AC-1069 **判据自身**的可执行性与重锚；`gap-ac1071-unparseable-criterion-scored-violated-not-not-evaluated`（done，goal_ac AC-1071）是**修法的撰写与在 goal 线的落地**。本任务处理**机制到生产面这一段**：判据文本与根推导 ⛔ 都不动。

<!-- dedup-ref --> 粒度决定（`plugin/scripts/task-granularity-advice.ts`，本轮实跑）：唯一 peer = `gap-goal927-activation-gate-criterion-root`（todo），共享 `packages/quay/src/core/goal-store.ts` ⇒ **separate**：验收独立（AC-1073 vs AC-1066）、机制不同（判据解析 vs root 推导），共享文件由调度器按 Touches 序列化；合并会把两条 AC 的验收混成一个。

### 七、⛔ 明确的禁用路线（否则判据会「空转绿」）

把 AC-1069 的 criterion 重锚成 shell 可解析，会让「不可解析的 active AC」集合变空 ⇒ AC-1073 的判据**空转绿**，而 gate 对不可解析文本的记录行为仍未被证明（硬规则 3b：把「量具不存在」读成「量具合格」）。AC-1073 要的是**gate 的记录行为**；判据文本归 `gap-goal927-ac1069-closure-criterion-unrunnable-and-root-blind`（needs-human）裁。若执行期间它确被重锚 ⇒ 本任务必须在交付里点名「集合已空、守卫的绿是空转」，并以 AC2 的 scratch 真跑作为机制证据，⛔ 不得把空转绿写成机制已生效。

## Plan

1. **红基线（⛔ 不假定仍等于立案值）**：重新取 AC-1073 的 criterion 逐字跑（贴 exit 与非空白 stderr）；重算 active / unparseable 清单与条数；重读 AC-1069 最新事件（贴整行与 verdict 计数）。任何一条与本文不同 ⇒ 照记并说明差在哪，⛔ 不改判据去迁就。
2. **落地机制**：在 off `develop` 的任务工作树里 `git cherry-pick cf6ae1a81`（立案读数：`git diff --stat $(git merge-base cf6ae1a81 develop) develop -- <该 commit 的 5 个文件>` 为**空** ⇒ 预期干净应用），或等价重写同一行为；冲突按语义解；⛔ 不动 `goal/GOAL-926`（只读借用）。
3. **在 develop 树上验全臂**：`node --test packages/quay/test/goal-criterion-shell-syntax.test.mjs packages/quay/test/goal-gate-verdict-mapping.test.mjs` 绿；负控三条（shell 可解析的 `exit 2` 仍 `fail`、只差一个引号仍 `not-evaluated (syntax)`、`sh -n` 只解析不执行）并排贴。
4. **机械 fan-in 到 develop**（既有 fan-in 路径，⛔ 手改 develop），随后把主检出 ff 同步到 develop（`syncDevelopToDoc` 路径；非 ff ⇒ 语义兜底，⛔ 不回退 develop），并证明主检出工作树里 `acceptance-runner.ts` 含 `/bin/sh -n` 预检（贴 grep 命中与前 3 条原文）。
5. **canonical 重跑（⛔ 不是 dry-run）**：对第 1 步枚举出的**每一条** shell 不可解析 active AC，在主检出上真跑 `quay goal gate <id> --root /data/home/yale/work/quay`；⛔ 不手写 `.quay/gate-events.jsonl`、⛔ 不 Edit 台账；随后按 `item_id` 取 timestamp 最大一行，逐条确认 `verdict:"not-evaluated"`、`payload.cause:"syntax"`、timestamp 晚于 `2026-12-26T18:02:22.301Z`。
6. **守卫判据逐字跑**：从 store 取 AC-1073 的 criterion 写盘（`cmp` 前后同一字节），在主检出与任一任务 worktree 各 `sh` 一次 ⇒ 两次 exit 0、stdout 含 `"scoredDefinitively":0`；并排贴第 1 步的红读数。
7. **回归与交付形态**：`bash scripts/test.sh --for-task <id>` exit 0；若生产解析出的运行时入口是 bundle ⇒ 由真实 build 步骤重建 + `plugin/scripts/sync-vendor.sh --sync-dist`（⛔ 不在 `scripts/test.sh` / fan-in 里 build）；`git diff --name-only develop -- goals/` 为空；`git diff --name-only` 出 Touches 之外为空。

## AC

- [ ] **AC1（机制真的在 develop 上，且是单一连通点）**：`git merge-base --is-ancestor <修复 commit> develop` ⇒ 0；`git show develop:packages/quay/src/core/acceptance-runner.ts | grep -c '"/bin/sh"'` ≥ 1 且 `grep -c '"syntax"'` ≥ 1（**每个计数旁贴命中前 3 条原文**，硬规则 2）；`git cat-file -e develop:packages/quay/test/goal-criterion-shell-syntax.test.mjs` ⇒ 0；在 develop 树上 `node --test packages/quay/test/goal-criterion-shell-syntax.test.mjs` 贴 tests/pass/fail 三数。 —— **EVIDENCE**：
- [ ] **AC2（真实执行面四臂并排：修复生效 / 无修复仍 fail / 不吞真实违反 / 预检不执行）**：scratch 载体（`goals/AC-9001.md` = 裸 JS 判据 + 空 `.quay/`）上真跑 `quay goal gate AC-9001 --root <scratch> --store`：① 用修复树 ⇒ 台账新行 `verdict:"not-evaluated"` + `payload.cause:"syntax"` + reason 含 `/bin/sh` 诊断；② 用**无修复**的现成树（`/data/home/yale/work/quay-worktrees/goal-GOAL-927`，立案实测其 `acceptance-runner.ts` 的 `grep -c "syntax"` = **0**，逐字贴）⇒ 同一命令落 `verdict:"fail"`；③ 同一 scratch 换成 shell 可解析的 `exit 2` ⇒ 仍 `verdict:"fail"`、`cause:null`；④ `sh -n -c 'touch <abs>/marker-bare; exit 0'` 后 `ls <abs>/marker-bare` ⇒ ENOENT，而同一文本真执行时 marker 存在（正控）。四段原文贴齐。 —— **EVIDENCE**：
- [ ] **AC3（写入者集群 + 生产入口含修复）**：`grep -rn 'gate: "goal"' packages/quay/src packages/quay-native/src plugin/scripts/*.ts` 逐条判定（立案值 6 命中：写入 4 + 读者 2），并把每个写入者的 verdict 来源指到具体行（`goal-store-sweep.ts:228` / `quay-native/src/mcp-server.ts:653` / `core/goal-store.ts:2104` / `gate/factories/goal.ts`）；再 `grep -rn "shell: true" packages/quay/src packages/quay-native/src` 逐条判定（立案值 3 命中：`acceptance-runner.ts:322` 是唯一判据执行、`:402` 是只读 capture、`gate/factories/coverage-floor.ts:27` 属别的门）⇒ 证明没有第六处绕开预检直接执行判据；最后贴生产 driver 路径**实际解析出**的入口 argv（主检出上 `goalStoreArgv` / `resolveGoalCliEntry` 的返回值）与该产物中 `syntax` 标记的命中数与前 3 条原文。 —— **EVIDENCE**：
- [ ] **AC4（canonical 台账：每条不可解析 active AC 的最新事件都是非定论）**：在主检出上枚举 active AC（贴条数）并逐条 `sh -n -c <criterion>`（贴 unparseable 清单与条数）；对每条 unparseable 真跑 `quay goal gate <id> --root /data/home/yale/work/quay`（⛔ dry-run），再跑「按 item_id 取 timestamp 最大一行」的查询并贴整行：每条都是 `gate:"goal"`、`verdict:"not-evaluated"`、`payload.cause:"syntax"`、timestamp 晚于 `2026-12-26T18:02:22.301Z`。若执行时该集合为空 ⇒ 按 Proposal §七 报「空转」，并仍以 AC2 为机制证据。 —— **EVIDENCE**：
- [ ] **AC5（守卫判据逐字转绿，且读的是 canonical store）**：`quay goal show AC-1073 --json --root /data/home/yale/work/quay` 取 criterion 原文写盘并在主检出 `sh <file>` ⇒ exit 0 且 stdout 含 `"scoredDefinitively":0`；同一文件从任一任务 worktree 再跑 ⇒ exit 0（证明它按 `git-common-dir` 读 canonical 台账与 `goals/`，不是读自己脚下那份）；并排贴执行起点的红读数 exit 1 与逐字 `AC-1069 ... verdict=fail at 2026-12-26T18:02:22.301Z`。`cmp` 证明 criterion 一个字节未改。 —— **EVIDENCE**：

## DoD

**REAL LANDING（DIR-026 Reading A）：不是「单测绿了」，而是生产面的 gate 对不可解析判据的输出真的变了，且守卫自己的判据逐字转绿。**

1. **机制在真实执行面生效**：canonical 台账里**每一条** shell 不可解析 active AC 的最新 goal 事件都是 `not-evaluated (syntax)` 并点名 item_id；AC-1073 的判据逐字 exit 0。⛔ 单测绿、分支合并、dry-run 单独都不算落地。
2. **强度未减**：shell 可解析但非零的判据在同一机制下仍记 `fail`（`cause:null`）——「不可测量」与「为假」在台账里仍是两个词、两个 cause（AC2③ 并排）。
3. **归因可取假**：同一 scratch 载体上「无修复树 ⇒ fail / 有修复树 ⇒ not-evaluated」成对贴出；去掉任一臂结论就塌（⛔ 不留「我修好了所以绿了」的不可检验说法）。
4. **生产面同步**：落地后 `git rev-list --count develop..author` = 0，主检出工作树内 `acceptance-runner.ts` 含 `/bin/sh -n` 预检（贴 grep）；driver 代码根读数（`readlink /proc/$(cat .quay/goal-driver.pid)/cwd`）与主检出同源并贴出。
5. **交付形态**：`bash scripts/test.sh --for-task <id>` exit 0；若生产解析出的入口是 bundle ⇒ 由**真实 build 步骤**重建并 vendor 同步（⛔ 不在 `scripts/test.sh` / fan-in 里 build）；`git diff --name-only develop -- goals/` 为空（判据文本零改动）；`git diff --name-only` 出 Touches 之外为空。
6. **⛔ 禁用路线**：不把「重锚 AC-1069 判据使集合变空」当作达成；若集合已空，按 Proposal §七 如实报空转。

## Touches

- `packages/quay/src/core/acceptance-runner.ts`
- `packages/quay/src/core/goal-store.ts`
- `packages/quay/src/cli/help.ts`
- `packages/quay/test/goal-criterion-shell-syntax.test.mjs`
- `packages/quay/test/goal-gate-verdict-mapping.test.mjs`
- `packages/quay/dist/quay.js`
- `packages/quay-native/dist/quay-native.js`
- `tasks/gap-ac1073-parse-before-execute-fix-never-reached-develop.md`
