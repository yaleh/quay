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

活载体 tail-200 的机械分解（同一口径复算）：`doc-develop-sync-semantic`（begin）=31、`…-take-develop-refused-debounced`=31、`…-semantic-resolved`=1、`…-semantic-conflict`=30 ⇒ **每一轮都落了终局**；红的成因是终局集只认 5 个名字（写侧 `writeDebouncedRefusalRoundTerminal` 落的那条不在其中）。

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

`refused-terminal` 臂是「原有 5 个名字仍被计」的负控制（证明修改不是把旧名字换掉，而是**扩充**）。

**E4 · 写面强制的一处附带声明（如实记，不是自选动作）**

goal store 的写面 gate 拒绝「criterion 拉子进程却没有 record 自声明 deadline」（AC-1064 那一类），故同一次写里声明 `timeoutMs: 120000`；该读数的实测耗时 ~62ms（E2 payload `durationMs`）。

**E5 · 没有新建并行机制（DoD2）**

改动只落在 AC-1115 记录自身的 `criterion` / `expect` / `timeoutMs`：未新增脚本、未新增检查器、未改 `driver-filters.ts`（写侧的终局名仍是唯一正本，判据只消费它）。判据对**未分类的** semantic 事件名返回 exit 3 而不是把它算进任一边 ⇒ 下次写侧再加终局名时，这条 AC 报「词表过期（NOT-EVALUATED）」，而不会静默伪绿或伪红（硬规则 3b）。

**E6 · 代码面零改动**

```
$ git show --stat 867818ee3   ⇒ goals/AC-1115-every-semantic-doc-develop-round-in-the-carrier-must-record.md | 39 ++++++++++++++++-------
```

判据是唯一的执行机制，本轮改的就是它；没有任何产品代码、脚本或测试文件被改动。

## ADR-007 暗轴记录

- L_D import-graph-check: files=876 edges=2910 valueEdges=2648 typeEdges=262 valueSccs=0 typeSccs=0 reverseEdges=0
- 该轴仍暗,理由: L_G 需要 archguard 的包/模块边界分析；本轮只改一条 goal 判据文本及其 expect/deadline，未动任何代码或包边界，故未取该轴读数。

## Touches

- `goals/AC-1115-every-semantic-doc-develop-round-in-the-carrier-must-record.md`
- `tasks/gap-meta-take-develop-refused-debounced-event.md`