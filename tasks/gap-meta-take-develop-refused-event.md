---
id: gap-meta-take-develop-refused-event
title: AC-1115's criterion must count the debounced refusal terminal the
  producer writes every round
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
AC-1115's inline terminal set enumerates five doc→develop event names and omits doc-develop-sync-semantic-take-develop-refused-debounced, which driver-filters.ts writes as the terminal for every debounced round, so a sustained block renders as '31 rounds with no recorded terminal' although 31 terminals exist.

本轮读数（syncHealth.semanticTakeDevelopRefusedDebounced）= `30`，采于 2026-12-30T21:56:48Z，由 meta-driver 机械采集。
涉及机制关键词：`TAKE_DEVELOP_REFUSED_EVENT`（立案前已搜既有任务，无人认领）。

## Acceptance Criteria
- [x] `node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1115` ⇒ A passing run means AC-1115's gate exits 0 in the same 200-line window where it currently fails — i.e. its terminal vocabulary recognizes the debounced refusal terminal, so 31 begins close against 1 resolved + 30 debounced refusals instead of against 1.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `goals/AC-1115-every-semantic-doc-develop-round-in-the-carrier-must-record.md`
- `tasks/gap-meta-take-develop-refused-event.md`

## Evidence（2026-12-31，worker 第 1 轮）

### E0 · 缺陷不在判据逻辑，在判据文本所在的面（⛔ 与 gap-meta-take-develop-refused-debounced-event 不是重复）

上一个任务（`gap-meta-take-develop-refused-debounced-event`，done，提交 `867818ee3`）已经把终局集补成六个名字——**但只落在 `goal/GOAL-927`**。gate 读的是 **landed store**（主检出 `author`/`develop` 的 `goals/*.md`），不是 goal 分支：

```
$ git show goal/GOAL-927:goals/AC-1115-….md | grep -c take-develop-refused-debounced   → 3   (修好的文本)
$ git show develop:goals/AC-1115-….md       | grep -c take-develop-refused-debounced   → 0   (gate 当时实际读的文本)
$ quay goal show AC-1115 --json --root /data/home/yale/work/quay  → criterion 1782 B / expect 219 B（5 个名字）
$ quay goal show AC-1115 --json --root <goal 分支侧>              → criterion 2708 B / expect 908 B（6 个名字）
```

机制自己已经把这个形态读出来了：goal-driver 第 3 轮（`2026-12-30T22:33:53Z`）给 AC-1115 的 criteria 读数带 `recordState: "record-behind-branch"` + `recordBehindBranch{landedBlob:b7727a3e…, branchBlob:0e4065fe…, landedChangedAtMs:1798645956000, branchChangedAtMs:1798666839000}`。按 2026-12-26 人裁（`tasks/gap-meta-call-which-record-of-a-goal-ac-is-in-force-fo.md` 的裁定）：**landed 文本仍是权威**，分支上更晚的记录只报状态、⛔ 不计入验收 ⇒ 只要修正只活在分支上，AC 每轮都红。同款先例：`gap-ac1047-criterion-fix-never-reached-store`（done）——「修正的落点不是读取面」。

### E1 · 修法：经 provider ABI 把 goal 分支上**逐字**的 criterion/expect 落进 store（⛔ 不新建机制、⛔ 不手改 `goals/*.md`）

```
$ node … .quay/ac1115-verify/land-criterion.mjs   # spawn: quay goal write AC-1115 --criterion <逐字> --expect <逐字> --root /data/home/yale/work/quay
EXIT= 0
STDOUT: wrote AC-1115
$ git log -1 --format='%h %s' author -- goals/
ae353221b goals: AC-1115 field:criterion,expect by cli:2388242       (1 file, +41/−16)
```

写后读数：store 与 goal 分支的 `criterion`/`expect` **逐字相同**（2708 B / 908 B），`status` 仍 `active`、`goal: GOAL-927`、`kind: criterion` 未变；`git merge-base --is-ancestor ae353221b develop` ⇒ YES，`git rev-list --count develop..author` = **0**（doc→develop 已收敛）。

### E2 · 判据在 gate 读取的 store 上实跑通过（连跑两次）

```
$ node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1115 --root /data/home/yale/work/quay --json
2026-12-30T22:35:35Z → verdict: "pass"  reason: "acceptance passed (exit 0)"   EXIT=0
   payload: {evaluationRoot: /home/yale/work/quay-worktrees/goal-GOAL-927,
             treeSha: f4255f2fe342…, criterionTree: {freshness: "fresh", treeSha == tipTreeSha}}
2026-12-30T22:35:38Z → verdict: "pass", freshness: fresh                        EXIT=0
```

⚠️ 如实记录路径上的一个中间态：22:30Z 的第一次调用是 `not-evaluated (stale-criterion-tree)`（判据 worktree 在 `1982e1566`，`goal/GOAL-927` 已在 `b30a81ea4`）。判据 worktree 由 goal-driver 每轮刷新（裁定㉒），它在 22:35Z 前自己到了 `b30a81ea4`（`freshness: fresh`）——**本任务没有手工 refresh 它**，也不把 refresh 当成修复的一部分。

### E3 · 判据仍可取假（五臂；判据文本一律从 store/分支逐字取，⛔ 不手抄）

```
A live carrier + LANDED (fixed) criterion                  EXIT=0  {"window":200,"begins":30,"terminals":30,"open":0}
B live carrier + PRE-FIX criterion (5 names)               EXIT=1  UNMET: 30 semantic round(s) began with no recorded terminal
                                                                   (1 terminal event(s) among resolved/take-develop-refused/…)
C fixture: tail-200 删掉 1 条 debounced 终局 + 那条窗口外 orphan  EXIT=1  UNMET: 2 … ; 28 terminal(s) …
D fixture: tail-200 原样                                      EXIT=0  同 A 的配对读数
E fixture: tail-200 + 一个未分类的 semantic 事件名             EXIT=3  NOT-EVALUATED: the criterion vocabulary is stale - …
ARMS OK (A=0 B=1 C=1 D=0 E=3)
```

B 是本任务的因果对照：**同一份活载体、同一个 cwd，只换判据文本** ⇒ 旧文本红（30 轮无终局），landed 新文本绿。C/D 是 fixture 对照（证明绿不是「窗口恰好配平」）：删掉一条终局并连带删掉那条属于窗口之前的 orphan 后，open 计数不再被无关 orphan 抵消 ⇒ 红（只删终局、留着 orphan 时判据仍 exit 0——这是 open 计数法的已知边界，如实记在臂里）。E 证明「读不懂的新名字」走 NOT-EVALUATED(3)，⛔ 不被当成开始/结束任一态。

### E4 · 没有改判据逻辑，也没有第二个机制

`867818ee3` 已经把判据写对；本任务只把**同一条文本**搬到 gate 读取的面（store），判断逻辑、cwd 规则、阈值一个字未改；`git diff` 的 store 侧只有 `criterion`/`expect` 两块（+41/−16，同一文件）。

该轴仍暗,理由:本任务只把一条已在 goal 分支上写对的判据文本逐字落到 gate 读取的 landed store 并给出五臂取假读数，不新增生产模块、不改判据逻辑、不动依赖边 ⇒ L_D/L_G 不因本改动移动；L_T 由 E2 的 gate 读数与 E3 的逐字执行输出直接覆盖。