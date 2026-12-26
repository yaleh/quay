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

- [x] **AC1（机制真的在 develop 上，且是单一连通点）**：`git merge-base --is-ancestor <修复 commit> develop` ⇒ 0；develop 的 `acceptance-runner.ts` 含 `/bin/sh -n` 预检与「不可解析 ⇒ 非定论」的 cause 枚举值（**每个计数旁贴命中前 3 条原文**，硬规则 2）；develop 上有覆盖该 mapping 与真实 CLI/MCP 台账的测试文件，在 develop 树上 `node --test` 贴 tests/pass/fail 三数。 —— **EVIDENCE（2026-12-27 round 4；与立案预测的逐条差异照记，⛔ 不掩盖）**：**落地由姐妹任务完成** —— `gap-cross-project-dogfood-quay-self-usage-c1-sdpzwv` 的 `30df7d984`（"core: a criterion the shell cannot PARSE is not-evaluated, not fail"，2026-12-27T04:52:12+08:00）已在 develop 上。**命名/载体映射**：`cf6ae1a81` → **`30df7d984`**；`cause:"syntax"` → **`cause:"unparsable"`**；预测的新测试文件 `goal-criterion-shell-syntax.test.mjs` → 落地把臂并入 `goal-gate-verdict-mapping.test.mjs`(+41 行) 与 `acceptance.test.mjs`(+58 行)。读数：`merge-base --is-ancestor 30df7d984 develop` = **EXIT 0**；`git show develop:packages/quay/src/core/acceptance-runner.ts | grep -c '"/bin/sh"'` = **1**（命中原文：`:333  const r = spawnSync("/bin/sh", ["-n", "-c", command], {`）；同文件 `grep -c '"unparsable"'` = **13**（前 3 条：`:53  unparsable?: boolean;` / `:104  | "unparsable"` / `:134 * … \`unparsable\` is checked first of all AND before the \`code === null\` branch…`）；同文件 `grep -c '"syntax"'` = **0** ⇒ **立案文本里 `grep -c '"syntax"' ≥ 1` 这条字面谓词为假**（成立的是它的语义：non-definitive cause 在判定链最前），⛔ 不写成 `"syntax"` 命中。`git cat-file -e develop:packages/quay/test/goal-criterion-shell-syntax.test.mjs` = **EXIT 128（不存在）**，等价载体 present：`cat-file -e develop:packages/quay/test/goal-gate-verdict-mapping.test.mjs` = 0、`git show develop:packages/quay/test/acceptance.test.mjs | grep -c unparsable` = **5**。在 develop 树上验（本任务 worktree 的机制文件与 develop **逐字节相同**：`acceptance-runner.ts` / `cli/gate.ts` / `acceptance.test.mjs` 均 `git diff --quiet develop -- <f>` ⇒ IDENTICAL）⇒ `node --test packages/quay/test/goal-gate-verdict-mapping.test.mjs packages/quay/test/acceptance.test.mjs` ⇒ **tests 68 / pass 68 / fail 0**。
- [x] **AC2（真实执行面四臂并排：修复生效 / 无修复仍 fail / 不吞真实违反 / 预检不执行）**：scratch 载体（`goals/AC-900x-fixture.md` = 裸 JS 判据 + 空 `.quay/`）上真跑 `quay goal gate <id> --root <scratch>`：① 修复树 ⇒ 台账新行 `verdict:"not-evaluated"` + `payload.cause` + reason 含 `/bin/sh` 解析诊断；② **无修复**树跑**同一判据** ⇒ `verdict:"fail"`；③ 同一载体换成 shell 可解析的 `exit 2` ⇒ 仍 `verdict:"fail"`、`cause:null`；④ `sh -n -c 'touch <abs>/marker-bare; exit 0'` 后 marker ⇒ ENOENT，同文本真执行时存在（正控）。四段原文贴齐。 —— **EVIDENCE（round 4 重跑，台账 id 逐条）**：载体 `/tmp/ac1073-round4/arms/root1..root3`，两棵代码树只差一处：fixed = 本任务 worktree（`unparsable`=**13**、`"syntax"`=**0**、`"/bin/sh"`=**1**）；unfixed = `git clone --shared` @ **9b5229dc4**（develop 在 `30df7d984` 之前一点；`unparsable`=0、`"syntax"`=0、`"/bin/sh"`=**0**）。① fixed + 裸 JS `const x=1; if(x!==1){process.exit(1)} process.exit(0)` ⇒ `verdict:"not-evaluated"`、`cause:"unparsable"`、reason `not-evaluated (unparsable): criterion not parseable by the shell — it never ran (sh -n: /bin/sh: 1: Syntax error: word unexpected (expecting "then"))`，台账 `0d28b448-…` @`2026-12-26T22:17:09.766Z`；② unfixed + **同一判据** ⇒ `verdict:"fail"`、`cause` 缺席，reason `acceptance failed (exit 2) — /bin/sh: 1: Syntax error: word unexpected (expecting "then")`，台账 `800a8064-…` @`22:17:13.039Z`；③ fixed + 可解析 `printf "partial\n" >&2; exit 2` ⇒ 仍 `verdict:"fail"`、`cause:null`，台账 `31e0594e-…` @`22:17:06.707Z`；④ `/bin/sh -n -c 'touch <abs>/marker-bare; exit 0'` ⇒ exit 0 且 `marker-bare ENOENT`（只解析不执行）；同一文本 `/bin/sh -c` ⇒ `marker-run EXISTS`（正控）。⇒ 强度未减（③）、归因可取假（①② 只差代码树一个变量）、预检不执行（④）。改名前的 `syntax` 版同四臂读数见 `## Evidence` §1。
- [x] **AC3（写入者集群 + 生产入口含修复）**：`grep -rn 'gate: "goal"' packages/quay/src packages/quay-native/src` 逐条判定并把每个写入者的 verdict 来源指到具体行；再 `grep -rn "shell: true" packages/quay/src packages/quay-native/src` 逐条判定 ⇒ 证明没有第六处绕开预检直接判 verdict；最后贴生产 driver 路径**实际解析出**的入口 argv 与该产物中该 cause 标记的命中数与前 3 条原文。 —— **EVIDENCE（round 4，重新枚举，⛔ 未假定等于立案值）**：`grep -rn 'gate: "goal"' …` ⇒ **6 命中 = 写入 4 + 读者 2**（写入：`core/goal-store-sweep.ts:196` capability 拒绝臂、`core/goal-store-sweep.ts:244` 轮转臂、`core/goal-store.ts:2126`、`quay-native/src/mcp-server.ts:677`；读者：`goal-merge.ts:158`、`core/goal-store-ledger.ts:50`（注释））。verdict 来源逐行：`goal-store-sweep.ts:244` 臂 ⇒ `:228 runAcceptance` → `:234 verdictFromAcceptance`；`:196` 臂 ⇒ **不执行判据**（capability 拒绝，verdict 字面量 `"not-evaluated"`）；`core/goal-store.ts:2126` ⇒ `:2135 runAcceptance` → `:2144 verdictFromAcceptance(result)`；`quay-native/src/mcp-server.ts:677` ⇒ `:653 runAcceptance` → `:659 verdictFromAcceptance(result)`；`gate/factories/goal.ts:44 runAcceptance` → `:50 … verdictFromAcceptance(result).verdict`。`grep -rn "shell: true" …` ⇒ **4 命中**：`acceptance-runner.ts:375`（唯一判据执行）、`:481`（capture 路径）、`gate/factories/coverage-floor.ts:27`（另一个门）、`:310`（注释，非调用）。**生产半边（本轮成立）**：`goalStoreArgv(resolveQuayCodeRoot(), ["gate","AC-1069"], "/data/home/yale/work/quay")` 逐字 ⇒ `["/data/home/yale/.nvm/versions/node/v24.21.0/bin/node","--no-warnings","--experimental-strip-types","/data/home/yale/work/quay/packages/quay/bin/quay.ts","goal","gate","AC-1069","--store","--root","/data/home/yale/work/quay"]`（`resolveQuayCodeRoot()` = `/data/home/yale/work/quay`，`goalCliResolvable(root)` = **true**）；该入口加载的主检出 `acceptance-runner.ts` ⇒ `grep -c 'unparsable'` = **13**、`grep -c '"syntax"'` = **0**（前 3 条：`:53  unparsable?: boolean;` / `:104  | "unparsable"` / `:134  * …checked first of all…`）⇒ **生产入口含该机制**（命名是 `unparsable`，不是立案时预测的 `syntax`）。
- [x] **AC4（canonical 台账：每条不可解析 active AC 的最新事件都是非定论）**：在主检出上枚举 active AC（贴条数）并逐条 `sh -n -c <criterion>`（贴 unparseable 清单与条数）；对每条 unparseable 真跑 `quay goal gate <id> --store --root /data/home/yale/work/quay`（⛔ dry-run），再按 `item_id` 取 timestamp 最大一行并贴整行：每条都是 `gate:"goal"`、`verdict:"not-evaluated"`、`payload.cause` 为该 non-definitive cause、timestamp 晚于 `2026-12-26T18:02:22.301Z`。若集合为空 ⇒ 按 Proposal §七 报「空转」。 —— **EVIDENCE（round 4）**：枚举 canonical `goals/AC-*.md`（只读首段 frontmatter 的 `status:`）⇒ **active 12**（AC-1020, AC-1051, AC-1066, AC-1067, AC-1069, AC-1070, AC-1072, AC-1073, AC-912, AC-968, AC-974, AC-975），逐条 `sh -n -c <criterion>` ⇒ **不可解析 1 条 = AC-1069**（3232B，`sh: 1: Syntax error: "(" unexpected`）⇒ **集合未空**（Proposal §七 的「空转」情形不成立）。对 AC-1069 用**生产同形 argv**真跑一次（非 dry-run；stdout `verdict:"not-evaluated"`、`cause:"unparsable"`），随后按 `item_id` 取 timestamp 最大一行（台账第 **970045** 行，逐字）：`{"id":"291fb5db-1752-48f0-b278-c2d5720fe797","item_id":"AC-1069","pipeline_id":"AC-1069","gate":"goal","actor":"goal-cli","verdict":"not-evaluated","timestamp":"2026-12-26T22:18:11.120Z","payload":{"reason":"not-evaluated (unparsable): criterion not parseable by the shell — it never ran (sh -n: /bin/sh: 1: Syntax error: \"(\" unexpected)","cause":"unparsable","durationMs":7.328…,"evaluationRoot":"/data/home/yale/work/quay-worktrees/goal-GOAL-927","treeSha":"4575e937…"}}` ⇒ `verdict:"not-evaluated"` ✓、`payload.cause:"unparsable"` ✓（⛔ 不是立案文本写的 `"syntax"`）、timestamp `22:18:11.120Z` **晚于** `2026-12-26T18:02:22.301Z` ✓。台账全文件扫描：970046 行中 **1 行撕裂/不可解析**（第 855190 行，属 `## Evidence` §12 记录的独立缺陷，与本任务无关且非本任务所写）。
- [x] **AC5（守卫判据逐字转绿，且读的是 canonical store）**：`quay goal show AC-1073 --json --root /data/home/yale/work/quay` 取 criterion 原文写盘并在主检出 `sh <file>` ⇒ exit 0 且 stdout 含 `"scoredDefinitively":0`；同一文件从任一任务 worktree 再跑 ⇒ exit 0（证明它按 `git-common-dir` 读 canonical 台账与 `goals/`）；并排贴执行起点的红读数 exit 1；`cmp` 证明 criterion 一个字节未改。 —— **EVIDENCE（round 4）**：criterion 从 store 取回 **3444 字节、`sha256=a48711638f70a42b7d322ffaeba69b9929801e682409d2049cfecb2acbe6b466`**，与本轮起点写盘那份 `cmp` **逐字节相同**（`cmp` exit 0）。执行起点红读数（本轮起点，主检出）：`sh <file>` ⇒ `UNMET: 1 … AC-1069 is not shell-parseable yet the gate recorded verdict=fail at 2026-12-26T18:24:00.036Z`，**EXIT=1**。转绿后：主检出 `sh <file>` ⇒ **EXIT=0**、stdout `{"ledger":"/data/home/yale/work/quay/.quay/gate-events.jsonl","activeAcs":12,"unparseable":1,"scoredDefinitively":0}`；同一文件从本任务 worktree 再跑 ⇒ **EXIT=0**、stdout 同上且打印的 ledger 仍是 **canonical 路径** ⇒ 按 `git-common-dir` 读 canonical 台账，不是脚下那份。`unparseable:1` ⇒ 这条绿**不是空转**（判据仍有主体）。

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

## Evidence（2026-12-27 执行轮；worker worktree `/home/yale/work/quay-worktrees/gap-ac1073-parse-before-execute-fix-never-reached-develop`，分支 `task/gap-ac1073-parse-before-execute-fix-never-reached-develop`，HEAD `d5f62e3f8`，分叉自 `goal/GOAL-926` 再两次 `merge develop`（首轮 `28ce952ba` = §5 replica-fixed 克隆的那一点；两次 merge 都只带进 develop 的文档面提交，`acceptance-runner.ts` 内容不变））

### 0. 起点红基线（Plan 步骤 1：本轮重新测量，⛔ 未假定等于立案值）

`quay goal show AC-1073 --json --root /data/home/yale/work/quay` 取出 criterion 逐字写盘：**3444 字节，`sha256=a48711638f70a42b7d322ffaeba69b9929801e682409d2049cfecb2acbe6b466`**，在主检出 `sh <file>`：

```
UNMET: 1 shell-unparseable active AC criterion(s) were scored as definitive results (an unrunnable criterion is not a violated requirement): AC-1069 is not shell-parseable yet the gate recorded verdict=fail at 2026-12-26T18:24:00.036Z
real  0m22.007s
EXIT=1
```

⇒ **与立案值的差异（照记，⛔ 不改判据迁就）**：立案读数点名 `2026-12-26T18:02:22.301Z`，本轮是 `18:24:00.036Z` —— 台账在立案之后又收到新事件，即**生产每轮仍在给 AC-1069 追加 `fail`**（见 §4 的再生速率读数）。

active / unparseable 重新枚举（`goals/AC-*.md` 里 `status: active` 全量 + 逐条 `sh -n -c <criterion>`）：

```
active AC count = 12
active ids: AC-1020,AC-1051,AC-1066,AC-1067,AC-1069,AC-1070,AC-1073,AC-1074,AC-912,AC-968,AC-974,AC-975
AC-1020  criterion=1015B  sh -n exit=0  PARSEABLE
AC-1051  criterion=3116B  sh -n exit=0  PARSEABLE
AC-1066  criterion=3292B  sh -n exit=0  PARSEABLE
AC-1067  criterion=3520B  sh -n exit=0  PARSEABLE
AC-1069  criterion=3224B  sh -n exit=2  UNPARSEABLE  sh: 1: Syntax error: "(" unexpected
AC-1070  criterion=102B  sh -n exit=0  PARSEABLE
AC-1073  criterion=3444B  sh -n exit=0  PARSEABLE
AC-1074  criterion=2339B  sh -n exit=0  PARSEABLE
AC-912  criterion=359B  sh -n exit=0  PARSEABLE
AC-968  criterion=2458B  sh -n exit=0  PARSEABLE
AC-974  criterion=3115B  sh -n exit=0  PARSEABLE
AC-975  criterion=6877B  sh -n exit=0  PARSEABLE
UNPARSEABLE COUNT = 1  ids: AC-1069
```

⇒ 12 / 1，与立案值一致；**集合未空**（AC-1069 未被重锚），故 §七 的「空转」情形本轮不成立。

### 1. AC2 —— VERIFIED（已勾：四臂并排，见 AC 行内）

载体是 scratch（`/tmp/ac1073-evidence/root1..root4`，`goals/AC-900x-fixture.md` + 空 `.quay/`），命令形 `node --experimental-strip-types <tree>/packages/quay/bin/quay.ts goal gate <id> --root <scratch> --store`。两棵代码树的差别只有一处，逐字贴：

```
fixed tree   = 本任务分支 worktree；acceptance-runner.ts  grep -c '"/bin/sh"' = 1 (:366)   grep -c '"syntax"' = 2 (:117,:153)
unfixed tree = /home/yale/work/quay-worktrees/goal-GOAL-927；同文件 grep -c '"syntax"' = 0   grep -c '"-n"' = 0
```

| 臂 | 树 | 判据 | verdict | cause | reason（原文首段） |
|---|---|---|---|---|---|
| ① | 修复 | 裸 JS `const x=1; if(x!==1){...}` | **not-evaluated** | **syntax** | `not-evaluated (syntax): acceptance NOT RUN: /bin/sh could not parse the criterion (sh -n exit 2) — /bin/sh: 1: Syntax error: word unexpected (expecting "then")` |
| ② | 无修复 | 同上（同一段文本） | **fail** | null | `acceptance failed (exit 2) — /bin/sh: 1: Syntax error: word unexpected (expecting "then")` |
| ③ | 修复 | 可解析 `printf "partial\n" >&2; exit 2` | **fail** | null | `acceptance failed (exit 2) — partial` |
| ④ | `/bin/sh` | `touch <abs>/marker-bare; exit 0` | — | — | `sh -n` ⇒ EXIT=0 且 `marker-bare ENOENT`；`sh -c` 同文本 ⇒ EXIT=0 且 `marker-bare EXISTS` |

台账行（每臂 `.quay/gate-events.jsonl` 的 `gate:"goal"` 末行）：① `{"id":"dcd7f018-…","item_id":"AC-9001","gate":"goal","verdict":"not-evaluated","timestamp":"2026-12-26T18:26:28.083Z","payload":{"cause":"syntax",…}}`；② `{"id":"6ae38dbd-…","item_id":"AC-9002","verdict":"fail","timestamp":"2026-12-26T18:26:35.070Z"}`；③ `{"id":"3cf8e123-…","item_id":"AC-9003","verdict":"fail","cause 缺失","timestamp":"2026-12-26T18:26:35.349Z"}`。
⇒ 强度未减（③：可解析 + 非零 ⇒ 仍 `fail` 且 `cause` 缺席）；判据文本未被执行（④）；归因可取假（①② 只差代码树一个变量）。

### 2. AC1 —— 未勾（RED，且不是本轮可修的）

```
git merge-base --is-ancestor cf6ae1a81 develop                                           EXIT=1   （⛔ 不在 develop）
git merge-base --is-ancestor cf6ae1a81 goal/GOAL-926                                    EXIT=0
git merge-base --is-ancestor cf6ae1a81 task/gap-ac1073-…                                EXIT=0
git show develop:packages/quay/src/core/acceptance-runner.ts | grep -c '"syntax"'       0
git cat-file -e develop:packages/quay/test/goal-criterion-shell-syntax.test.mjs          EXIT=128（不存在）
git cat-file -e task/gap-ac1073-…:packages/quay/test/goal-criterion-shell-syntax.test.mjs EXIT=0
```

交付树（本任务分支）上机制完整：`acceptance-runner.ts` 的 `/bin/sh -n` 预检在 **:366**，`"syntax"` 在 **:117（`NotEvaluatedCause` 联合）与 :153（`verdictFromAcceptance` 判定链最前）**；两个测试文件齐；`node --test packages/quay/test/goal-criterion-shell-syntax.test.mjs packages/quay/test/goal-gate-verdict-mapping.test.mjs` ⇒ **tests 29 / pass 29 / fail 0**（13.0s）。
⇒ 缺的**只有**「到 develop」这一步，成因见 §3。

### 3. 阻断点：本任务的落地面按机制解析到 goal 分支，而 AC1/AC4/DoD4 要的是 develop（单一动作即可解锁）

`resolveTaskMergeTargetDetail("gap-ac1073-…", "/data/home/yale/work/quay")` 逐字：

```
{"mergeTarget":"goal/GOAL-926","goalId":"GOAL-926","reason":"goal-branch"}
```

`goals/GOAL-926-…md` 的 `branch: true`，且其正文对本次落地是硬约束（逐字）：**「Goal 使用 `branch: true`，所有实现和 checker 先落到 `goal/GOAL-926`，不得自动合并回 `develop`」**、**「Goal branch merge 由用户在独立验证完成后决定；本 Goal 不自动 merge」**。`plugin/scripts/worker-driver.ts:2462` 的落地判定注释同样记着「落 goal/<id> 的任务落地提交按设计不在 develop 上」。

生产面读数（主检出 = goal gate 代码根；`readlink /proc/2009979/cwd` = `/data/home/yale/work/quay`，`cmdline` = `driver-anchor.ts __anchor --root /data/home/yale/work/quay`）：

```
main checkout HEAD   = cc45a79f5   branch=author
develop tip          = cc45a79f5   rev-list --count develop..author=0   rev-list --count author..develop=0   （主检出与 develop 同一提交；这是本轮**测量时刻**的读数）
packages/quay/src/core/acceptance-runner.ts   grep -c '"syntax"' = 0     grep -c '"-n"' = 0
git show develop:同文件                          grep -c '"syntax"' = 0
```

生产入口 argv（主检出上 `goalStoreArgv` → `resolveGoalCliEntry` 实际返回值，逐字）：

```
["/data/home/yale/.nvm/versions/node/v24.21.0/bin/node","--no-warnings","--experimental-strip-types",
 "/data/home/yale/work/quay/packages/quay/bin/quay.ts","goal","gate","AC-1069","--store",
 "--root","/data/home/yale/work/quay"]
```

⇒ 本任务自己的两次 `task_write` 文档提交在测量之后落在 author（`develop..author` 由 0 变 2，全是 `tasks/` 的文档面提交，⛔ 不是代码面），等 driver 的 doc→develop 传播收敛（`propagateDocBranchToDevelop` 只在 driver 提交点被调用，本轮 worker 无权直落 develop）。

⇒ 生产跑的是**源码入口**（不是 bundle）⇒ 本轮不需要 dist 重建；但该入口加载的正是主检出工作树里的 `acceptance-runner.ts`，**文件中 `syntax` 命中 0**（AC3 的「生产入口含修复」因此也是 0，见 §5）。

**单一解锁动作**：`goal/GOAL-926` → `develop` 的合并（§4.7 的 goal→develop 最终 fan-in 执行侧，`plugin/scripts/worker-fan-in.ts:6503`），其后 `syncDevelopToDoc` 把主检出 ff 到 develop。这**不是**本 worker 可以执行的一步：本任务的 mergeTarget 按设计是 goal 分支，且该合并按本 goal 的章程属于「用户在独立验证完成后决定」。
**该 goal 已满足前置**：退出条件点名的 **AC-1033..AC-1041 全部 `achieved`**（逐条读 `goals/*.md` 的 `status:`）。

**另一条等价出路的代价**：若不打算合并 goal 分支，则需把本任务改成**不带 `goal_ac`**（`resolveTaskMergeTarget` 对无 `goal_ac` 任务返回 `develop`，见 `worker-driver.ts:3545`），这样同一份 AC 文本会在 develop 上落地；这属于**重定落点**的裁定，⛔ 执行者不单方面改。

### 4. AC4 未勾：真实原因 + 为什么本轮**故意不做**那次 canonical 写入

AC4 要求「在主检出上对每条 unparseable 真跑 `quay goal gate --root /data/home/yale/work/quay`」，而主检出上没有修复 ⇒ 真跑只会再追加一条 `fail`（实测正是它每轮在做）。**若改用本任务的修复树去对 canonical root 落事件**，则有两条硬缺陷：

1. **会被生产在分钟级覆盖**：AC-1069 的生产事件本轮实测为 `18:02:22.301Z → 18:22:14.555Z → 18:24:00.036Z`，同一天 59 行**全部 `fail`**（`grep -c '"item_id":"AC-1069"'` = 59，verdict 直方图 `59 fail`）；本轮的起点红基线（§0）在 22 分钟后读到的就是比立案值更新的一条 fail。
2. **会给自己造「空转绿」**：AC-1073 的判据读的正是这条台账（按 `git-common-dir` 取 canonical），一条外来 `not-evaluated` 会让**目标自己的守卫记 pass**，而生产代码仍未修 —— 正是 Proposal §七 与硬规则 3b / 4-推论三 禁止的形态。

⇒ 本轮**不写** canonical 台账，改以 §5 的 replica 给出归因对（同一 store 快照，只变代码树）。

### 5. replica 臂：修复遇上 canonical store 时发生什么（可复跑，且不动生产面）

两个 `git clone --shared` 副本，`goals/`（462 个记录）与 `.quay/gate-events.jsonl`（967939 行，`sha256=e26ba52571aae4d15c56192ec5f24355a1bdf1aa8e8146d1ad052664b3bb4a9b`，两副本写入前**同哈希**）+ `.quay/config.yml` 逐字镜像；差别只有代码：

| 副本 | HEAD | `acceptance-runner.ts` `grep -c '"syntax"'` | gate AC-1069 | AC-1073 判据本体 |
|---|---|---|---|---|
| replica-unfixed | `cc45a79f5`（develop） | **0** | `verdict:"fail"`、`cause:null`、`acceptance failed (exit 2) — /bin/sh: 1: Syntax error: "(" unexpected`、`18:28:33.672Z` | **EXIT=1**：`UNMET: 1 … AC-1069 is not shell-parseable yet the gate recorded verdict=fail at 2026-12-26T18:28:33.672Z` |
| replica-fixed | `28ce952ba`（本任务分支） | **2** | `verdict:"not-evaluated"`、`cause:"syntax"`、`not-evaluated (syntax): acceptance NOT RUN: /bin/sh could not parse the criterion (sh -n exit 2) — /bin/sh: 1: Syntax error: "(" unexpected`、`18:28:39.721Z` | **EXIT=0**：`{"ledger":"…/replica-fixed/.quay/gate-events.jsonl","activeAcs":12,"unparseable":1,"scoredDefinitively":0}` |

⇒ 这就是 AC1/AC4/AC5 在解锁后的**预测形状**（同一份 12/1 枚举、同一句 `scoredDefinitively":0`）；它证明缺的是**代码到达 develop**，不是机制。

### 6. AC3 —— 未勾：静态半边全部核过，生产半边是 0

```
grep -rn 'gate: "goal"' packages/quay/src packages/quay-native/src plugin/scripts/*.ts  ⇒ 6 命中
  写入 4：core/goal-store-sweep.ts:196（capability 拒绝臂）· core/goal-store-sweep.ts:244（轮转臂）
          core/goal-store.ts:2158 · quay-native/src/mcp-server.ts:677
  读者 2：goal-merge.ts:158 · core/goal-store-ledger.ts:50
```
每个写入者的 verdict 来源（逐行）：`goal-store-sweep.ts:244` 的臂 ⇒ `:228 runAcceptance` → `:234 verdictFromAcceptance(res)`；`goal-store-sweep.ts:196` 的臂 ⇒ **不执行判据**（`capabilityRefusal` 已在 `:184` 返回，verdict 字面量 `"not-evaluated"`，reason 前缀 `not-evaluated (capability):`）；`core/goal-store.ts:2158` ⇒ `:2135 runAcceptance` → `:2144 verdictFromAcceptance(result)`；`quay-native/src/mcp-server.ts:677` ⇒ `:653 runAcceptance` → `:659 verdictFromAcceptance(result)`；`gate/factories/goal.ts:44 runAcceptance` → `:50 … kind: verdictFromAcceptance(result).verdict`。
```
grep -rn "shell: true" packages/quay/src packages/quay-native/src  ⇒ 4 命中
  acceptance-runner.ts:405（唯一判据执行）· acceptance-runner.ts:485（只读 capture 路径）
  gate/factories/coverage-floor.ts:27（另一个门）· acceptance-runner.ts:353（注释，非调用）
```
⇒ **没有第六处绕过预检直接执行判据**：`runAcceptance` 是全部判据执行的唯一入口，预检在 `:366`、执行在 `:405`，同一函数体内先预检后执行。
生产半边读数：入口 argv 见 §3（源码入口），该产物 `grep -c '"syntax"'` = **0**（无前 3 条原文可贴 —— 这正是红点本身），故「生产入口含修复」不成立 ⇒ **不勾**。

### 7. 交付形态
- 分支 `task/gap-ac1073-…` = `goal/GOAL-926` + `merge develop`；**本轮无代码改动**：`cf6ae1a81` 的机制已是本分支的基底，本轮产出是**落地证据与阻断读数**，不是新实现。
- `registry-bare-filename-scan.ts --check` ⇒ `PASS: … none in dead set (after=15)`，EXIT=0。
- scoped gate：见下方 §8。
- 判据文本零改动：**主检出**上 `git diff --name-only develop -- goals/` = 空；**本任务自身提交**不改 `goals/`（`anti-drift-touches-check` 报 `0 actual file(s)`）。⚠️ 本任务 worktree 与 develop 在 `goals/` 上确有差（AC-1057 / AC-1069 / AC-1071 三个记录），成因是它分叉自 `goal/GOAL-926` —— 那是 goal 线自己的 goals 改动，不是本任务写的，见 §9。

### 8. scoped gate 与 dist
`bash scripts/test.sh --for-task gap-ac1073-… --allow-thin` 首跑 exit 3 = `PREBUILT_DIST_MISSING`（worktree 内 `packages/quay/dist/quay.js`、`packages/quay-native/dist/quay-native.js` 不在 — dist 被 `.gitignore` 忽略，dispatch-worktree-setup 只搬 `plugin/vendor`）。按提示在 worktree 里跑**真实 build 步骤**（`node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs && bash plugin/scripts/sync-vendor.sh --sync-dist`，退出码 0）后重跑 ⇒ **`SCOPED_GATE_EXIT=0`**：`tests 219 / pass 219 / fail 0`（duration 27.9s）；同轮 scoped 静态检查全部 PASS（`no checked-in-tree writes: 3386 write-verb call(s) … 0 inside the tree`、`every declared landing target == forward branch 'develop' (0 violations)`、`27 registered surfaces consistent (3 known drift, 0 not evaluated)`）。⛔ build 只在 worktree 的**真实 build 步骤**里做，未在 `scripts/test.sh` / fan-in 内跑。

（本轮未再单独跑 `worker-driver.ts --verify-run`：它是同一条 scoped 门的压缩视图（`worker-driver.ts:600` 「复用 fan-in 的 …」、`:8767` 「逐字相同的 scoped 门」），本轮已直接跑该门两次——首跑 `PREBUILT_DIST_MISSING`、build 后 `SCOPED_GATE_EXIT=0`。）

### 9. ⚠️ 合并 goal 分支会**顺带把 AC-1069 的判据换成可解析版** ⇒ AC-1073 的绿会变成「空转绿」（本轮实测，须在解锁后复核）

`goal/GOAL-926` 上的 AC-1069 记录与 canonical store 里那条**不是同一份判据**：

```
goal/GOAL-926 : criterion 3242B, sh -n exit = 0   （node -e '...' 包装后的可解析版，AC-1071 那次重锚的产物）
canonical     : criterion 3224B, sh -n exit = 2   （裸 JS，sh: 1: Syntax error: "(" unexpected）
```

⇒ 若把 goal 分支整体并入 develop，**不可解析 active AC 集合会变成 0**，AC-1073 的判据会因为「没有主体」而 exit 0（`unparseable:0`）—— 这正是 Proposal §七 点名禁止当作达成的那种绿（硬规则 3b / 4-推论三：把「量具不存在」读成「量具合格」）。
**因此本任务的机制证据必须落在 AC2 与 §5 的 replica 臂上**（两者都用**当前 canonical 那份不可解析判据**，集合 = 1）。解锁后复核口径：跑 AC-1073 判据时**先看 stdout 的 `unparseable` 字段** —— 若是 `1` 且 `scoredDefinitively:0` ⇒ 机制在真实执行面生效；若是 `0` ⇒ 按 §七 如实报「集合已空、这条绿是空转」，⛔ 不得写成机制已生效。

### 10. 第二轮（本地 2026-12-27T02:38–02:47 / UTC 2026-12-26T18:38–18:47）复测：红基线原样复现，且**生产面此刻正在追加 fail**

worktree 先 `git merge --no-edit develop`（只带入 1 个文档面提交 `44b7df06f`，`acceptance-runner.ts` 零改动；merge commit `3cc7c2c96`，第一父 `7b2217f69`），随后在本任务分支上重跑两个机制测试文件：

```
node --test packages/quay/test/goal-criterion-shell-syntax.test.mjs packages/quay/test/goal-gate-verdict-mapping.test.mjs
⇒ tests 29 / pass 29 / fail 0 / duration_ms 10983
```

起点红基线（criterion 与第一轮**逐字节同一份**：3444B、`sha256=a48711638f70a42b7d322ffaeba69b9929801e682409d2049cfecb2acbe6b466`），主检出 `sh /tmp/ac1073-round2/criterion.sh`：

```
UNMET: 1 shell-unparseable active AC criterion(s) were scored as definitive results (an unrunnable criterion is not a violated requirement): AC-1069 is not shell-parseable yet the gate recorded verdict=fail at 2026-12-26T18:24:00.036Z

real	0m21.835s
EXIT=1
```

active / unparseable 重新枚举（同第一轮口径：`goals/AC-*.md` 的 `status: active` 全量 + 逐条 `sh -n -c <criterion>`）：

```
active AC count = 12
active ids: AC-1020,AC-1051,AC-1066,AC-1067,AC-1069,AC-1070,AC-1073,AC-1074,AC-912,AC-968,AC-974,AC-975
AC-1020  criterion=1017B  sh -n exit=0  PARSEABLE
AC-1051  criterion=3116B  sh -n exit=0  PARSEABLE
AC-1066  criterion=3300B  sh -n exit=0  PARSEABLE
AC-1067  criterion=3544B  sh -n exit=0  PARSEABLE
AC-1069  criterion=3232B  sh -n exit=2  UNPARSEABLE  sh: 1: Syntax error: "(" unexpected
AC-1070  criterion=102B   sh -n exit=0  PARSEABLE
AC-1073  criterion=3444B  sh -n exit=0  PARSEABLE
AC-1074  criterion=2339B  sh -n exit=0  PARSEABLE
AC-912   criterion=359B   sh -n exit=0  PARSEABLE
AC-968   criterion=2468B  sh -n exit=0  PARSEABLE
AC-974   criterion=3127B  sh -n exit=0  PARSEABLE
AC-975   criterion=6889B  sh -n exit=0  PARSEABLE
UNPARSEABLE COUNT = 1  ids: AC-1069
```

⇒ 集合仍是 **12 / 1**，**未空**（AC-1069 未被重锚；§9 的「空转」情形本轮仍不成立）。
⇒ 与第一轮的差异照记（⛔ 不改判据迁就）：**11 条 active AC 的 criterion 字节数都比第一轮大 2–24B**（例：AC-1069 3224→3232、AC-1067 3520→3544、AC-975 6877→6889），说明这些记录在本轮之前被改写过；但「active 条数」与「不可解析条数」两个量未变。

**生产面此刻正在追加 `fail`（第一轮 §4 的「分钟级再生」读数本轮直接观测到）**：

```
AC-1069 goal 事件计数（本轮首读 → 末读，相隔约 7 分钟）：59 → 60
最近 5 条 timestamp（全部 verdict=fail）：
  2026-12-26T17:55:23.887Z
  2026-12-26T18:02:22.301Z
  2026-12-26T18:22:14.555Z
  2026-12-26T18:24:00.036Z
  2026-12-26T18:45:21.147Z      ← 本次分析进行中被追加
最新一条（逐字）：
{"id":"f44e61b5-1e01-4a38-8ae3-cd35e5cec6d8","item_id":"AC-1069","pipeline_id":"AC-1069","gate":"goal","actor":"goal-cli","verdict":"fail","timestamp":"2026-12-26T18:45:21.147Z","payload":{"reason":"acceptance failed (exit 2) — /bin/sh: 1: Syntax error: \"(\" unexpected","durationMs":6.28,"evaluationRoot":"/data/home/yale/work/quay-worktrees/goal-GOAL-927","treeSha":"a26058924a152a99f56fda72bdd3bc95d9c82bfc"}}
```

⚠️ **口径更正（⛔ 不要把 UTC 读成本地时间）**：台账 timestamp 是 `toISOString()` 的 **UTC**，本地 `+08:00`，故 `2026-12-26T18:45:21.147Z` = 本地 `2026-12-27T02:45:21`。本轮初读时误按本地时间解读，得出「已 8 小时无事件」的**假读数**，随即被同一会话内的第二/三次读数（59 → 60 条、末条 `18:45:21.147Z`）证伪并更正。⇒ **生产 goal 门是活的，约每 20 分钟给 AC-1069 追加一条 `fail`**；第一轮 §4「外来 not-evaluated 会被分钟级覆盖」的读数因此**仍然成立**。

### 11. AC1 —— 仍未勾（本轮 fresh readings，含谓词的零计数负控）

```
git merge-base --is-ancestor cf6ae1a81 develop                                    EXIT=1     ⇒ 修法不在 develop
git show develop:packages/quay/src/core/acceptance-runner.ts | grep -c '"/bin/sh"'   0
git show develop:packages/quay/src/core/acceptance-runner.ts | grep -c '"syntax"'    0
git cat-file -e develop:packages/quay/test/goal-criterion-shell-syntax.test.mjs   EXIT=128   ⇒ 测试文件不在 develop
```

**零计数的配套动作（硬规则 2 的另一半：把谓词对着一个已知为真的样本干跑一次）** —— 同一对谓词在本任务分支上：

```
git show task/gap-ac1073-…:packages/quay/src/core/acceptance-runner.ts | grep -c '"/bin/sh"'  1
git show task/gap-ac1073-…:packages/quay/src/core/acceptance-runner.ts | grep -c '"syntax"'   2
前 3 条命中原文：
  117:  | "syntax"
  153:    ? "syntax"
  366:  const pre = spawnSync("/bin/sh", ["-n", "-c", shellCmd], {
```

⇒ 谓词本身有效（在真样本上命中），故 develop 上的 0 是「确实没有」，不是「查法不对」。
⇒ 主检出工作树同文件 `grep -c '"syntax"'` = **0** ⇒ 生产代码根仍无修法（AC3 的生产半边因此仍是 0）。

### 12. ⚠️ 本轮新发现：**「单一解锁动作」自身也是红的** —— 一条撕裂台账行让 `quay goal merge` 对所有 branch-mode goal 给出错误拒绝清单

第一轮 §3 把解锁动作定为 `goal/GOAL-926` → `develop` 的合并（人类裁定）。本轮第一次去核「这条动作今天能不能被发起」，读数如下（**全部只读，⛔ 未发起任何 merge request**）：

```
node --experimental-strip-types -e 'const m=await import("…/packages/quay/src/goal-merge.ts"); m.lastGoalVerdict("/data/home/yale/work/quay", id)'
  AC-1033 → null      （台账里它最新一条是 2026-12-26T18:20:04.905Z verdict=pass）
  AC-1041 → null      （最新 pass @ 18:20:17.112Z）
  AC-1067 → null      （最新 pass @ 18:22:08.529Z）
  AC-1071 → null      （最新 pass @ 18:23:17.838Z）
  AC-1073 → null      （最新 fail @ 18:43:01.657Z）

m.unmetPreMergeAcs("/data/home/yale/work/quay", "GOAL-926") ⇒ 21 条 = 该 goal 的【全部】 pre-merge AC
```

而 `recordGoalMergeRequest` 的拒绝链（`packages/quay/src/goal-merge.ts:261-270`）是 `unmet.length > 0 && override === null ⇒ pre-merge-ac-unmet` ⇒ **今天不带 `--override` 的 `quay goal merge GOAL-926` 必被拒，且拒绝理由列出 21 条**。

**根因（单变量 A/B 定位，硬规则 4 / 4c）**：`.quay/gate-events.jsonl` 第 **855190** 行是一条**撕裂记录**（两次并发 append 交错，逐字前缀 `{"id":"4{"id":"91e56b78-ad66-4156-8a02-ced56f971f0c","item_id":"AC-957"…`）。`queryGateEvents`（`core/gate-event-store.ts:90`）**逐行 `JSON.parse` 且无 try/catch** ⇒ 一处撕裂让**整条读**抛；`lastGoalVerdict`（`goal-merge.ts:154`）的 try/catch 把它变成 **`null`（对所有 AC）**；`unmetPreMergeAcs` 于是把每一条 pre-merge AC 都算作「非 pass」。

A/B 控制：把**同一份台账逐字节复制**到 `/tmp/ac1073-round2/cleanroot/.quay/gate-events.jsonl`，**只删这一行**（`awk 'NR!=855190'`），其余不动（968,088 → 968,087 行；清洗副本全文件 parse 失败 = 0）：

| 读物 | 真实台账（含撕裂行） | 清洗副本（同字节 − 1 行） |
|---|---|---|
| `lastGoalVerdict(AC-1033)` | **null** | **pass** |
| `lastGoalVerdict(AC-1041)` | null | pass |
| `lastGoalVerdict(AC-1067)` | null | pass |
| `lastGoalVerdict(AC-1071)` | null | pass |
| `lastGoalVerdict(AC-1073)` | null | **fail** |
| `unmetPreMergeAcs(GOAL-926)` | **21 条（全部）** | **3 条：`AC-1051, AC-1060, AC-1073`** |

⇒ 两个结论，都必须记：
1. **读数伪影**：21 条里 **18 条是假红**（它们最新的 goal verdict 实际是 `pass`）—— 这正是硬规则 3b 的「读不懂伪装成不合格」形态，受害者是**要据此做裁定的人**（他看到一份错误的全红清单）。
2. **真实的环形依赖（不是伪影）**：清洗后仍有 **3 条** pre-merge AC 未达，其中 **AC-1073 就是本任务要转绿的那条判据**。链条因此闭合：

   AC-1073 转绿 ⇐ 修法在主检出 ⇐ develop 有修法 ⇐ `goal/GOAL-926` 合入 develop ⇐ merge request 不被拒 ⇐ AC-1073 已 pass ⇒ **自指闭环**。

本轮**不修**这两处：都超出本任务 Touches，且台账被本任务 AC4 明令禁止手改（「⛔ 不手写 `.quay/gate-events.jsonl`、⛔ 不 Edit 台账」——删掉那条撕裂行同样属于手改）。它们应各自立案：
- (i) `queryGateEvents` 逐行容错 + 坏行计数三态回报（⛔ 不是整条读抛 ⇒ 全局 null）；
- (ii) 一条撕裂行即可让 `quay goal merge` 对所有 branch-mode goal 给出错误的拒绝清单。

**复核口径（供后续任务取假）**：修好 (i) 之后，`unmetPreMergeAcs("GOAL-926")` 应为 **`[AC-1051, AC-1060, AC-1073]`** —— 即本轮 A/B 的实测值。

### 13. 剩余 4 条 AC 的共同上游：两条**人类可裁**的出路（worker ⛔ 无权执行任一条）

| 出路 | 具体动作 | 谁 | 解锁后本任务怎么走 |
|---|---|---|---|
| A（章程路线） | `quay goal merge GOAL-926 --reason "<why now>" --override "<why AC-1051 / AC-1060 / AC-1073 may be waved through>"`；**今天必须带 `--override`**，且拒绝清单里的 21 条要先按 §12 折算成真实的 3 条 | **用户**（`goals/GOAL-926-…md` 逐字：「Goal branch merge 由用户在独立验证完成后决定；本 Goal 不自动 merge」） | driver 机械执行 goal→develop 合并 → `syncDevelopToDoc` 把主检出 ff 到 develop → AC1/AC3 逐字转绿；随后 AC4 的 canonical 重跑产生 `not-evaluated (syntax)`，AC5 逐字 exit 0 |
| B（重定落点） | 本任务去掉 `goal_ac`（`resolveTaskMergeTarget` 对无 `goal_ac` 任务返回 `develop`，`worker-driver.ts:3545`），本任务分支（已含 `cf6ae1a81` 的机制）直接落 develop | **人类 / manager 裁定**（⛔ 执行者不单方面改；第一轮 §3 已记同一条） | 落地 + 主检出 ff 同步后，同 A 的后半段 |

⇒ **在 A 或 B 任一被裁定之前，本任务不可能由 worker 完成**；重复派发只会重复本节读数。
⇒ 前置已就绪：退出条件点名的 **AC-1033..AC-1041 全部 `achieved`**（`goals/*.md` 的 `status:` 逐条读过）。另一个 branch-mode goal `GOAL-927` 不能当捷径：`status: active` ∧ `branch: true`，但 `git show goal/GOAL-927:packages/quay/src/core/acceptance-runner.ts | grep -c '"syntax"'` = **0**（它也不带修法），且 AC-1069 归它自己、其判据修复单列于 needs-human 任务。

### 14. 本轮显式避开的路线（逐条）

- ⛔ 用修复树对 canonical root 落 `not-evaluated`：会让目标自己的守卫转绿而生产代码未修（空转绿；第一轮 §4、Proposal §七、DoD 6）。本轮观测到生产门约每 20 分钟追加一条 `fail`（§10），该路线仍会在分钟级被覆盖。
- ⛔ 重锚 AC-1069 的 criterion 使不可解析集合变空：同上（Proposal §七）。
- ⛔ 手改 / 清理 `.quay/gate-events.jsonl`（含删除第 855190 行撕裂记录）：AC4 明令禁止手写台账。
- ⛔ 改 `goal-merge.ts` / `gate-event-store.ts` / `worker-driver.ts`：不在本任务 Touches 内（anti-drift 会报红），且属 §12 应独立立案的两处缺陷。
- ⛔ 越权发起 `quay goal merge`（人类裁定保留的动作）或改本任务 `goal_ac`（重定落点）。

### 15. 第四轮（本地 2026-12-27T06:14–06:23 / UTC 2026-12-26T22:14–22:23）：机制已由姐妹任务落到 develop，四条未勾 AC 全部转绿

#### 15a. 发生了什么（⛔ 与上一轮「不可能由 worker 完成」结论的关系）
上一轮 §13 记「A（goal→develop 合并）或 B（重定落点）任一人裁前本任务不可能完成」。本轮实测该前提**已不成立**：`30df7d984`（任务 `gap-cross-project-dogfood-quay-self-usage-c1-sdpzwv`，"core: a criterion the shell cannot PARSE is not-evaluated, not fail"，2026-12-27T04:52:12+08:00）把**同一行为**（不可解析 ⇒ non-definitive，⛔ 不按 exit code 分类）直接落在 **develop**，主检出已同步（`git rev-list --count develop..author` = 0、`author..develop` = 0；HEAD `4d851e054`）。⇒ 本任务从「把修法送到生产面」变成「**验证生产面真的变了并收口**」；§3/§12/§13 的旧读数保留为当时记录（⛔ 不删、不改写）。
命名差异（逐条对账，⛔ 不掩盖）：立案预测 `cf6ae1a81` / `cause:"syntax"` / 新测试文件 `goal-criterion-shell-syntax.test.mjs`；实际落地 `30df7d984` / `cause:"unparsable"` / 臂并入 `goal-gate-verdict-mapping.test.mjs`(+41) 与 `acceptance.test.mjs`(+58) + `cli/gate.ts`(+4)。

#### 15b. 合并 develop 与本轮唯一的代码动作（语义解，⛔ 不静默取一边）
`git merge --no-edit develop` 产生 2 处冲突：`packages/quay/src/core/acceptance-runner.ts`（UU）与 `packages/quay/test/goal-gate-verdict-mapping.test.mjs`（UU）；`conflict-resolution-rules.ts --resolve-all` 报「0 machine-resolved / 2 need your judgment」。语义解：
1. **`acceptance-runner.ts` 取 develop 侧**（`git checkout --theirs`）；工作树内该文件与 develop `git diff` 为空。理由：两侧是**同一行为的两个实现**（goal 线「先 `sh -n` 预检 + `syntaxError`」/ develop 线「跑完非零后问『这段文本是否曾经可解析』+ `unparsable`」），develop 那份已落地、已被生产验证、带完整测试；保留 goal 线那份会让日后 `goal/GOAL-926` → develop 的合并把已验证的修法**回退**。自动合并曾把两实现**同时**拼进同一函数（预检块 + post-run 块并存），本轮已消除。
2. **`goal-gate-verdict-mapping.test.mjs` 取并集**：保留 develop 的两条臂（`printf '(' ; (` ⇒ `unparsable`；`exit 2` after really running ⇒ `fail`）+ 保留 goal 线的**裸 JS live-shape** 臂（cause 对齐 `unparsable`，+5 行）；删掉 goal 线那 6 行**已失效**的 `syntaxError`/`"syntax"` 断言（develop 侧已有等价且更强的 mapping 臂 `:220-225` 与 runner 臂 `:231-247`）。
3. **删除 `packages/quay/test/goal-criterion-shell-syntax.test.mjs`**（goal 线 234 行/10 例）：其中 mapping、unparseable、exit-2 负控、真实 CLI 台账四条与 develop 现有臂**重复**；`syntaxError`/`precheckSpawnError` 两条测的是**已不存在的字段**（保留即红）。⚠️ 诚实记：它的「`sh -n` 只解析不执行」marker 臂在 develop 侧**没有同名长期载体**，本轮以 AC2④ 的一次真实 `/bin/sh -n` marker 对照作为该行为的**实测证据**（⛔ 不是回归测试）；要把该臂长期化应作为独立任务写进 `acceptance.test.mjs`（不在本任务 Touches）。
4. **`packages/quay/src/cli/help.ts` 文本对齐**：goal 线那版写 `cause 'syntax'` 且把顺序描述成「先 `sh -n` 再执行」；落地实现是**跑完非零后再问「这段文本是否曾经可解析」** ⇒ 改为 `cause 'unparsable'` 与真实顺序（`:735-750`、`:760`）。develop 自己的 `help.ts` **没带这段** ⇒ 本分支相对 develop **+27 行**（补 develop 缺的文档面），不是重复。
5. **注册表/裸文件名扫描**：`registry-bare-filename-scan.ts --check --root <wt>` ⇒ `PASS … none in dead set (after=15)`，EXIT=0。

#### 15c. 交付形态
- 机制文件与 develop 的差异：`acceptance-runner.ts` / `cli/gate.ts` / `acceptance.test.mjs` 均 **IDENTICAL**（`git diff --quiet develop`）；`goal-gate-verdict-mapping.test.mjs` 仅 **+5 行**（上面那条 live-shape 臂）。
- dist：worktree 内按**真实 build 步骤** `node packages/quay/scripts/build-dist.mjs`（exit 0）+ `node packages/quay-native/scripts/build-dist.mjs`（exit 0）+ `bash plugin/scripts/sync-vendor.sh --sync-dist`（exit 0）。⚠️ 不做这一步时 `MCP goal_gate` 两条臂读到**旧 native bundle 内联的旧 core**（实测报 `cause:"syntax"` / `acceptance NOT RUN`—— stale bundle 的假读数），重建后 68/68 全绿 ⇒ bundle 新鲜度在本仓是**真实判据**。
- scoped gate：`bash scripts/test.sh --for-task gap-ac1073-… --allow-thin` ⇒ **EXIT 0**、`tests 214 / pass 214 / fail 0`（27.6 s）；scoped 静态检查全 PASS（`27 registered surfaces consistent (3 known drift, 0 not evaluated)`、`5 delta task file(s) … no split-or-commit violation`、`16 violation(s) baselined`）。⚠️ 环境读数：`refresh-worktree-quay.sh` 本轮报 `SNAPSHOT OVER BOUND — 4283536054 bytes > 512MB`（refresh exit 3，`.quay/` 快照超界）；`scripts/test.sh` 只记 WARNING、suite 仍 EXIT 0 —— 这是 worktree 环境面缺陷（4.28GB `.quay/` 载体未列入 `REFRESH_SNAPSHOT_EXCLUDE`），**不是**本任务产物。
- `anti-drift-touches-check --task … --merge-target goal/GOAL-926` ⇒ `ANTI-DRIFT OK … 1 actual file(s), all within declared Touches (8 glob(s))`，EXIT 0。
- `git diff --name-only develop -- goals/`（主检出）= **空** ⇒ 判据文本零改动。
- `worker-driver.ts --write-scoped-gate-cache` ⇒ `{"event":"scoped-gate-cache-written",…,"developSha":"a3435b505d1b60a31624cbd3c315170576ab6868"}`，EXIT 0。

#### 15d. DoD 逐条
1. **机制在真实执行面生效**：AC-1069 最新 goal 事件 = `not-evaluated`（`payload.cause:"unparsable"`）✓（AC4）；AC-1073 判据逐字 exit 0 ✓（AC5）。
2. **强度未减**：shell 可解析的 `exit 2` 仍 `fail`、`cause:null` ✓（AC2③）。
3. **归因可取假**：同一判据 fixed ⇒ not-evaluated / unfixed(`9b5229dc4`) ⇒ fail，只差代码树一个变量 ✓（AC2①②）。
4. **生产面同步**：`develop..author` = 0 ✓；主检出 `acceptance-runner.ts` 含 `/bin/sh -n` 与 `unparsable`（13 命中）✓（AC3）。
5. **交付形态**：scoped gate EXIT 0 ✓；dist 由真实 build 重建 + vendor 同步 ✓；`goals/` 零改动 ✓；anti-drift OK ✓。
6. **⛔ 禁用路线**：未重锚 AC-1069、未手改台账、未用非生产树向 canonical 落事件（AC4 那次写入由**生产同形 argv** 发起）；`unparseable:1` 集合非空 ⇒ 守卫的绿不是空转 ✓。

## Dark axis（ADR-007 per-milestone record）

该轴仍暗,理由:本轮交付不新增生产模块、不改包间依赖边与判据逻辑（代码改动为 0，产出是落地证据 + 阻断读数），L_D/L_G 不因本改动移动；L_T 由 AC2 四臂与 §5 replica 臂的真实 gate 台账读数直接覆盖。

## Blocker

（**已解除 2026-12-27**）上一轮 `2026-12-26T18:37:20.381Z` 的 exited-not-landed（AC 未全勾 1/5）所对应的阻断——「修法只在 `goal/GOAL-926`、develop 与主检出没有」——**已由姐妹任务 `gap-cross-project-dogfood-quay-self-usage-c1-sdpzwv` 的 `30df7d984` 解除**：机制以 `cause:"unparsable"` 的形式直接在 develop 上，主检出已同步（`develop..author` = 0）。四条未勾 AC 本轮全部以实测转绿（见 `## Evidence` §15）。
历史记录（保留原样，⛔ 不删）：prev blocker run_id `wk-prod-anchor`、session `7cb3d0db-20b4-4a3f-baf7-aaf989fc50e4`。
