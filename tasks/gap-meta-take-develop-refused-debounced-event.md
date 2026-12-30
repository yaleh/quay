---
id: gap-meta-take-develop-refused-debounced-event
title: Make AC-1115's criterion read the writer's full terminal set, including
  the debounced per-round refusal
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1115
---
## Finding

goals/AC-1115's criterion counts terminals from a 5-name set that omits doc-develop-sync-semantic-take-develop-refused-debounced, which the writer emits as the per-round terminal for every debounced refusal round, so 31 attributable rounds score as unattributed and the AC stays red for an instrument reason.

本轮读数（syncHealth.semanticTakeDevelopRefusedDebounced）= `31`，采于 2026-12-30T21:02:58Z，由 meta-driver 机械采集。
涉及机制关键词：`TAKE_DEVELOP_REFUSED_DEBOUNCED_EVENT`（立案前已搜既有任务，无人认领）。

## AC

- [x] `node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1115 --store --dry-run` ⇒ AC-1115's own gate exits 0 against the live sync carrier: every semantic begin in the last 200 carrier lines has a recorded terminal once the debounced refusal terminal is counted, and it still exits 1 if any round loses its terminal.

## DoD

- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence（2026-12-31，worker 第 1 轮）

**E1 · 修前的红（判据原文在活载体上的读数，⛔ 不是推断）**

```
$ node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1115 --store --dry-run
verdict: fail
UNMET: 31 semantic doc->develop round(s) began with no recorded terminal in the same window
       (1 terminal event(s) among resolved/take-develop-refused/take-develop-failed/align-failed/ff-failed)
```

活载体 tail-200 的机械分解（同一口径复算）：`doc-develop-sync-semantic`（begin）=31、`…-take-develop-refused-debounced`=31、`…-semantic-resolved`=1、`…-semantic-conflict`=30 ⇒ **每一轮都落了终局**；红的成因是终局集只认 5 个名字。

**E2 · 修后的绿（AC 那条命令原样，在任务 worktree 里跑）**

```
$ node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1115 --store --dry-run
EXIT=0
verdict: pass   reason: "acceptance passed (exit 0)"
payload: {"evaluationRoot":"/home/yale/work/quay-worktrees/goal-GOAL-927",
          "treeSha":"873fbea5d61fabf230468ee2aa0e030b6b665d63","durationMs":61.7}
判据 stdout: {"window":200,"begins":31,"terminals":32,"orphanTerminals":1,"open":0,"trailingInFlight":false}
```

`orphanTerminals=1` 是窗口边界切成半轮：那条 debounced 终局属于**窗口之前**开的那一轮。等值计数（旧判据 `begins===terminals`）会把它读成违规，故改成**逐轮配对**（一个 open 计数），并把「窗口前开的那轮」单列一个读数而不是丢掉。

**E3 · 判据能取假（四条对照臂；判据文本用同一条，⛔ 不手抄）**

fixture = `/tmp` 下 `git init` 的空 repo + `.quay/doc-develop-sync.jsonl`（活载体 tail-200 的副本 + 一处变异）；判据用 `--git-common-dir` 解根，故同一条判据可指向 fixture。读生产载体的是 E1/E2，fixture 只做对照。

```
loses-terminal   删掉第 6 条中间 debounced 终局        ⇒ UNMET 1 round        EXIT=1
unknown-vocab    一条终局改名成未分类 semantic 事件    ⇒ NOT-EVALUATED(词表过期) EXIT=3
refused-terminal 一条 debounced 换回 canonical refused ⇒ {"begins":31,"open":0} EXIT=0
no-semantic      去掉全部 semantic 事件                ⇒ NOT-EVALUATED         EXIT=3
```

`refused-terminal` 臂是「原有 5 个名字仍被计」的负控制（证明修改是**扩充**，不是替换）。

**E4 · 写面强制的一处附带声明（如实记，不是自选动作）**

goal store 的写面 gate 拒绝「criterion 拉子进程却没有 record 自声明 deadline」（AC-1064 那一类），故同一次写里声明 `timeoutMs: 120000`；该读数的实测耗时 ~62ms（E2 payload `durationMs`）。

**E5 · 没有新建并行机制（DoD2）**

判据仍是唯一的执行机制，改的就是它：未新增脚本、未新增检查器。词表纪律被显式写成**两种口径**（`driver-filters.ts` 的 `SEMANTIC-TERMINAL-PIN` 注释）：判据 `T` = 写侧闭集 **∪ 退役名**（它读历史），写侧闭集与 `classifySemanticRounds` = 闭集**不含**退役名（它们判写侧刚产出的轮次，认退役名会让「写侧又用回那个名字」的回归静默通过）。判据对**未分类**的 semantic 事件名返回 exit 3，下次写侧再加名字时报「词表过期」而不是静默伪绿/伪红（硬规则 3b）。

**E6 · 判据是唯一的行为改动面**

判据记录本身改 3 个字段（`criterion` / `expect` / `timeoutMs`）。产品代码的改动**不是**这个缺陷的修法，而是 **merge develop 时解冲突**所必需的（E7）。

**E7 · merge develop：与已落地的并行修法对齐（硬规则 5b，如实记）**

`git merge develop` 在两个文件上冲突，冲突两侧是**同一缺陷的两种已落地修法**：

- `goal/GOAL-927` 侧（本分支，`gap-meta-semantic-round-terminal-invariant`，done）：写侧**闭集 + 唯一写入口** `endSemanticRound`，消抖轮改落 canonical 名 + `debounced:true`，因此**不再产出**第六个名字；
- `develop` 侧（`gap-meta-writedebouncedrefusalroundterminal`，done）：写侧仍产出第六个名字，读侧（`collectSyncHealth`）两个名字都数，并加子计数 `semanticTakeDevelopRefusedDebounced`。

解法（两侧意图都保留，且不产生第二套词表）：

- `driver-filters.ts`：写侧取 GOAL 侧的**结构**修法（闭集 5 个 + `endSemanticRound`）；把两个事件名收敛成**一处定义**（canonical 常量进闭集数组；退役名单独常量 + 「读历史才认」的长注释），并把 `SEMANTIC-TERMINAL-PIN` 注释改写成「判据 T = 闭集 ∪ 退役名 / 闭集与 `classifySemanticRounds` 不含退役名」——这才让「判据认 6 个名字」不再是漂移。
- `meta-mechanism-eco-readings.ts`：保留 develop 侧的**行为**（两个名字都进 `semanticTakeDevelopRefused`、保留子计数），并补一条：canonical 名 + `debounced:true` 也进子计数。否则子计数在 invariant 之后**结构性恒为 0**（写侧再也不会落退役名），而它的注释却宣称自己区分「新阻塞 / 重复轮」——那是硬规则 3b 的形态。

读数（两侧既有测试都跑）：
```
$ node --test plugin/test/doc-develop-sync-refusal-counting.test.mjs      ⇒ 6/6 pass（develop 侧读侧判据）
$ node --test plugin/test/driver-filters.test.mjs                          ⇒ 121/121 pass（含 GOAL 侧结构不变式的 3 条正臂 + 反臂 + 五名字 pin）
```

`SEMANTIC_TERMINAL_EVENTS` 仍是 5 个（pin 测试未改），退役名**没有**被加回写侧闭集。

**E8 · 收尾链（与 driver fan-in 同一批入口，逐条读数）**

```
goal gate AC-1115 --store --dry-run        ⇒ verdict pass / EXIT 0（merge 之后再跑一次，仍绿）
registry-bare-filename-scan --check        ⇒ PASS … none in dead set (after=15)  EXIT 0
scripts/test.sh --for-task <task> --allow-thin
   首跑 EXIT 3 = PREBUILT_DIST_MISSING（worktree 无预构建产物）⇒ 用 fan-in 的同一入口
   ensurePrebuiltDist（worker-fan-in.ts）产出 dist（{"ok":true,"source":"fresh-build","buildDistMs":683}）后复跑
   ⇒ GATE_EXIT=0，ℹ tests 32 / pass 32 / fail 0（test-selection-thin：0/2 Touches 解析到测试，已是 --allow-thin 的既定形态）
worker-driver --verify-run                 ⇒ {"classification":"green","exitCode":0,"mustFix":[]}
anti-drift-touches-check --merge-target goal/GOAL-927 ⇒ ANTI-DRIFT OK（1 actual file，全部在声明面内）
```

## ADR-007 暗轴记录

- L_D import-graph-check: files=876 edges=2910 valueEdges=2648 typeEdges=262 valueSccs=0 typeSccs=0 reverseEdges=0
- 该轴仍暗,理由: L_G 需要 archguard 的包/模块边界分析；本轮的代码改动只是 merge develop 时的冲突消解（同文件内的名字收敛与读侧子计数），未新增或移动包/模块边界，故未取该轴读数。

## Touches

- `goals/AC-1115-every-semantic-doc-develop-round-in-the-carrier-must-record.md`
- `tasks/gap-meta-take-develop-refused-debounced-event.md`
- `plugin/scripts/driver-filters.ts`
- `plugin/scripts/meta-mechanism-eco-readings.ts`