---
id: gap-goal927-ac1068-criterion-shell-unrunnable-prebuilt-absent
title: AC-1068 的判据在 gate 的 sh 载体上根本跑不起来（裸 JS 未包 node -e ⇒ 6/6 轮 exit 2 被记成
  fail），求值根上也没有与证据同身份的 prebuilt ⇒ 让判据可运行、真实独立 build 产物交付到判据
  worktree、证据新于最新载体提交，三态各实测一次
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
goal_ac: AC-1068
---
**type:** plan

## Proposal

### 一、本轮读数（2026-12-26；判据求值根 `/home/yale/work/quay-worktrees/goal-GOAL-927`；主检出 `/data/home/yale/work/quay` 分支 author）

**R1｜AC-1068 今天是以「被违反的需求」形态在跑，不是 not-evaluated。** 它的六条 goal GateEvent 同一根因：

```
$ grep -h '"AC-1068"' .quay/gate-events.jsonl
count=6；verdict 全 = fail；reason 逐字：
  acceptance failed (exit 2) — /bin/sh: 1: Syntax error: "(" unexpected
最近三条 2026-12-26T07:20:44.989Z / 07:39:33.187Z / 07:44:36.755Z，
payload.evaluationRoot 均为 /data/home/yale/work/quay-worktrees/goal-GOAL-927
```

`acceptance-runner.ts:50` 以 `shell: true` 起子进程 ⇒ criterion 必须是一条 **shell 命令**。`/bin/sh` 读到裸的 `const cp=…(` 第一行就语法错 ⇒ exit 2 ⇒ `verdictFromAcceptance` 记成「acceptance failed」。这正是硬规则 3b：**读不懂的输入被折成了与「不合格」同形的取值**，于是没人往「载体不可运行」上查。

**R2｜根因是缺了 `node -e` 壳，且同 GOAL 其它 AC 都不是这个形态。**

```
goals/AC-1052-…md  criterion: node scripts/analysis/goal927-branch-model-acceptance.mjs --arm invariant
goals/AC-1059-…md  criterion: "node -e 'const fs=require(\"fs\"); …'"
goals/AC-1062-…md  criterion: "node -e 'const cp=require(\"child_process\"),fs=…'"
goals/AC-1064-…md  criterion: >-  node -e 'const fs=require(\"fs\"); …'
goals/AC-1068-…md  criterion: 'const cp=require("child_process"),fs=require("fs"),path=…'   ← 没有 node -e
```

而 AC-1068 自己的 `origin` 写的是「新增 AC-1068（**内联 node -e**，三态，今日 exit 3、夹具红绿可辨）」——意图一直是 `node -e`，落库时壳丢了。⇒ 不是判据太严，是判据**根本没被执行过**。

**R3｜同一份 JS 补上壳就能跑，而且当前两根的真实读数都落在 exit 3（三态里正确的那一态）。**

```
# 判据 worktree（gate 实际求值的那棵树），补壳后：
$ sh -c "node -e '<原 criterion body>'"
NOT-EVALUATED: the artifact this clause is about does not exist in this root: plugin/vendor/quay/dist/quay.js (/data/home/yale/work/quay-worktrees/goal-GOAL-927/plugin/vendor/quay/dist/quay.js)
exit=3

# 同一 body 裸跑（= gate 今天干的事）：
$ sh -c "<原 criterion body>"
sh: 1: Syntax error: "(" unexpected
exit=2

# 主检出（另一个候选根，补壳后）：
NOT-EVALUATED: carrier absent from the root it is judged in: scripts/analysis/goal927-shipped-flow.mjs
exit=3
```

⇒ 两根都不满足载体全集：判据 worktree 有三份源码载体 + 证据，缺 `plugin/vendor/quay/dist/quay.js`（`.gitignore:4 dist/` 忽略，该 worktree 从未跑过 build）；主检出有 prebuilt，缺三份源码载体与证据。

**R4｜静态半边在判据 worktree 上今天已经成立**（去注释 / 去字符串后按**调用位置**判，不按关键词）：producer `scripts/analysis/goal927-shipped-flow.mjs` 有 `function stageBuild`，7 条 build 脚本调用行**全部**在其体内、体外 0；meter `goal927-branch-model-acceptance.mjs` 0；test `goal927-shipped-branch-model.test.mjs` 0。⇒ 判据一旦可运行且产物到位，不会被调用位置挡。

**R5｜今天手上的 prebuilt 不是那次 build 的产物**：evidence `identity.build.core.sha256 = b5f99b98401e…`（3,498,801 bytes），而主检出 `plugin/vendor/quay/dist/quay.js` 与 `packages/quay/dist/quay.js` 同为 `85b13524c906…`（3,005,308 bytes）⇒「prebuilt is not that build」臂今天是真的。

**R6｜证据同时陈旧**：`generatedAt = 2026-12-24T16:10:40.031Z` < 三份载体的最新提交时刻 `2026-12-24T22:30:18Z`（`08759efd2 goal927 meter: not-evaluated ⇒ exit 3 (the gate's word) …`）⇒ 即使 prebuilt 字节对上，仍是 stale-run。

**R7｜求值根的刷新语义决定交付物怎么放**：`plugin/scripts/goal-driver.ts:3459` 的刷新是 `git checkout --detach --force <tip>` ⇒ 丢弃未提交的**跟踪**文件、**保留** ignored/untracked 文件。于是：①`plugin/vendor/quay/dist/quay.js`（ignored）放进去可跨刷新存活；②`docs/evidence/goal927/shipped-entry.json`（跟踪）**必须提交**到 goal/GOAL-927，否则下一轮刷新把它退回旧值。

**R8｜同族冻结断言会被再生打断，必须一起重绑**：`plugin/test/goal927-shipped-branch-model.test.mjs:151-157` 冻结了生产者时代读数——先断言 meter 在 `identity.code.head` 处的 blob 仍含 `state: "not-evaluated",\n exitCode: 2,`，再断言 `missingPrebuilt.exit === 2`。当前 meter 已按 AC-1062 改成 exit 3 ⇒ 任何在新 head 生成的证据都会让这两条断言假。重绑必须**保留**「era verified against git」那一半（把期望值 2 换成该 head 上实测的 3），⛔ 不是删断言、⛔ 不是改成自证。

**R9｜Touches 解析根的偏置**：三份源码载体与两份证据文件只在 `goal/GOAL-927` 上（`git ls-tree develop` / `author` 皆无；goal 分支领先 develop 117、落后 185）⇒ 按本仓既有做法标 `(new)`，避免 admission 的读根（canonical checkout）把它们记成 majorityMissing。

### 二、与既有任务的边界

<!-- dedup-ref -->
AC-1068 没有任何任务用顶层 `goal_ac:` 认领（`grep -rn "goal_ac" tasks/*.md | grep -i 1068` = 0 命中）。三条相关任务都不是它的执行者：`gap-goal927-branch-model-acceptance-carrier`（ready，实装并运行五臂量具、逐条激活十条 AC——它只**运行**这条判据并报 exit code，不负责让判据可运行、也不负责在求值根上产出 prebuilt；无 `goal_ac`）、`gap-goal927-activation-gate-criterion-root`（ready，`goal_ac: AC-1066`，激活闸的求值根推导）、`gap-goal927-exit-condition4-build-separation-uncovered`（superseded，正是提出 AC-1068 的那次提案）。

⛔ 本任务**不改** GOAL-927 退出条件、⛔ 不改任何 `expect`、⛔ 不改 AC-1068 判据的语义——唯一允许的 criterion 改动是补回 `node -e` 壳，且改后 JS 载荷必须与改前 body **逐字节相同**；⛔ 不用 fixture / 注入冒充绿。

## Plan

1. **补回 shell 载体（纯传输）**：把 AC-1068 的 criterion 重写成 `node -e '<原 body>'`（原 body 内单引号计数 0、`$` 仅 2 处且在单引号内不展开 ⇒ 无需转义），经 `quay goal write AC-1068 --criterion … --origin "<原 origin>"` 落回 goal store（⛔ 不手改 `goals/*.md`；`goal write` 的 `origin` 是必填，带原文一起写）。证明是传输修改：把新 criterion 里的 JS 载荷抽出来做 sha256，与改前 body 的 sha256 相等；并贴「改前 `sh -c` = exit 2 + 语法错 / 改后 = exit 3 + `NOT-EVALUATED:`」两行。
2. **在判据求值根上成立静态半边**：按判据自身的手法（去注释 / 去字符串 + BUILD 正则 + `stageBuild` 体内外）重算三份载体的计数（今天 7 / 7 / 0、meter 0、test 0），贴计数与 `function stageBuild` 的结构计数，⛔ 不按关键词。
3. **真实独立 build 产出 prebuilt 与证据**：在任务 worktree 跑 `node scripts/analysis/goal927-shipped-flow.mjs --all`（⛔ 任何测试 / 自动套件内都不 build），确认 `plugin/vendor/quay/dist/quay.js` = `packages/quay/dist/quay.js` = evidence `identity.build.core.sha256`，且 `noNestedBuild` 三键为 true。
4. **次序（陈旧臂的正解）**：先提交所有触碰三份载体路径的改动（含 R8 的 era 重绑），**再**生成证据，**再**提交证据——证据那次提交本身不触碰那三条路径。落地后若 goal tip 前进到使 `git log -1 --format=%cI -- <三载体>` 晚于 `generatedAt`（fan-in merge 被计入），回到 3 在该 tip 上重生成证据，并作为一次不触碰三载体的提交再落地。
5. **交付到求值根**：把 3 产出的**同一份字节**放到 `/home/yale/work/quay-worktrees/goal-GOAL-927/plugin/vendor/quay/dist/quay.js`（ignored ⇒ 跨刷新存活），贴两处 sha256 相等；⛔ 不在该 worktree 里跑 build（那会让产物身份与 evidence 脱钩）。
6. **三态各实测一次**（每个负臂都要恢复并核对 sha/mtime：`restored? YES`）：exit 0（真实状态）；exit 1（消费者 build 注入 / prebuilt 改 1 字节 / evidence `generatedAt` 早于一条载体提交）；exit 3（prebuilt 移开 / 载体文件缺失）。
7. **落地**：走常规 fan-in 到 `goal/GOAL-927`；最后一步（判据在刷新后的判据 worktree 上 exit 0）只能由落地后的下一轮 goal driver 读到，故 AC8 标（待外部）。

## AC

- [x] AC1｜判据在 gate 的 shell 载体上可运行，且改动是纯传输：`node --experimental-strip-types packages/quay/bin/quay.ts goal show AC-1068 --json | jq -r .criterion` 以 `node -e '` 开头、以 `'` 结尾；抽出载荷的 sha256 与改前 body 的 sha256 相等（两个都贴）；同一 criterion 在判据 worktree 经 `sh -c` ⇒ exit 3、输出含 `NOT-EVALUATED:`、不含 `Syntax error`（贴两行：改前 exit 2 + 报错、改后 exit 3 + 首句）。
- [x] AC2｜静态半边按调用位置重算（不是既有断言）：贴去注释 / 去字符串后的计数 `producer buildCallLines=7 / insideStage=7 / outside=0`、`meter=0`、`test=0`，并贴 `grep -c "function stageBuild"` 的结构计数 = 1。
- [x] AC3｜真实独立 build 的产物身份唯一：`node scripts/analysis/goal927-shipped-flow.mjs --all` exit 0（贴六段 stage 行）；三处 sha256 相等（`sha256sum plugin/vendor/quay/dist/quay.js`、`sha256sum packages/quay/dist/quay.js`、evidence `identity.build.core.sha256`）；`noNestedBuild.rebuiltByBuildStage / unchangedAfterBuild / mtimeUnchangedAfterBuild` 三键皆 true（贴 JSON 片段）。
- [x] AC4｜证据不陈旧：把 evidence `generatedAt` 与同树 `git log -1 --format=%cI -- scripts/analysis/goal927-shipped-flow.mjs scripts/analysis/goal927-branch-model-acceptance.mjs plugin/test/goal927-shipped-branch-model.test.mjs` 并排贴，前者严格晚于后者；且证据那次提交的 `git show --name-only --format=` 里上述三条路径出现 0 次。
- [x] AC5｜三态各有实测（不是推断）：exit 0 一行；exit 1 三条（消费者 build 注入 / prebuilt 改 1 字节 / 证据 `generatedAt` 早于一条载体提交）各贴 exit code 与 `UNMET:` 首句；exit 3 两条（prebuilt 缺失 / 载体文件缺失）各贴 exit code 与 `NOT-EVALUATED:` 首句；每个负臂后 `restored? YES` 并贴恢复后的 sha256（或 `git status --porcelain` 空）。
- [x] AC6｜同族冻结断言重绑后仍 era-bound：`plugin/test/goal927-shipped-branch-model.test.mjs` 里对 `identity.code.head` 处 meter blob 的断言与新 head 上实测值一致（由 2 改 3），`missingPrebuilt.exit` 期望值随之改为该实测值；`node scripts/test.sh --for-task gap-goal927-ac1068-criterion-shell-unrunnable-prebuilt-absent` 贴 0 fail 与退出码。
- [x] AC7｜交付物在对的根上：`sha256sum /home/yale/work/quay-worktrees/goal-GOAL-927/plugin/vendor/quay/dist/quay.js` == AC3 的产物 sha（贴两行）；并贴 `git -C /home/yale/work/quay-worktrees/goal-GOAL-927 check-ignore -v plugin/vendor/quay/dist/quay.js` ⇒ `.gitignore:4:dist/`（证明它靠 ignored 存活，而不是靠未提交的跟踪改动）。
- [ ] AC8｜判据在求值根上 exit 0，且 goal gate 不再记 fail：goal driver 下一轮在 `/home/yale/work/quay-worktrees/goal-GOAL-927` 上新写的 AC-1068 GateEvent `verdict` ≠ fail（贴事件行 + `evaluationRoot`）；若该树 `git log -1 --format=%cI -- <三载体>` 已晚于 `generatedAt`，则在落地 tip 上重跑 `--all` 并把新证据作为一次不触碰三载体的提交再落地，再贴读数。（待外部）

## Touches

- goals/AC-1068-goal-927-的-真实-build-只作为单独产物步骤-测试消费预构建产物-不嵌套-build-必须由一条活在真实载.md
- scripts/analysis/goal927-shipped-flow.mjs (new)
- scripts/analysis/goal927-branch-model-acceptance.mjs (new)
- plugin/test/goal927-shipped-branch-model.test.mjs (new)
- docs/evidence/goal927/shipped-entry.json (new)
- docs/evidence/goal927/shipped-entry.md (new)
- tasks/gap-goal927-ac1068-criterion-shell-unrunnable-prebuilt-absent.md

## DoD

- [x] 判据在 gate 的真实 sh 载体上可运行，且只换传输不换判据：新 criterion 的 JS 载荷与改前 body 逐字节相同（sha 相等），「`/bin/sh` 语法错 ⇒ exit 2 记 fail」这一失败形态不再出现在 goal GateEvent 里。
- [x] 求值根上真的有那次独立 build 的同一份产物：prebuilt / core dist / evidence `identity.build.core` 三者 sha 相等，且 meter 与 test 的 build 调用点计数 0（不是靠「词里没有 build」）。
- [ ] 证据晚于最新载体提交，并且证据已经在 goal/GOAL-927 上（不是只在任务分支或工作树里）；证据提交本身不触碰三载体路径。（待外部）
- [x] 三态（exit 0 / exit 1 具名违规 / exit 3 缺包）逐态实测过，每个负臂都恢复到原字节并留 `restored? YES`；⛔ 无恒绿 stub、⛔ 无 fixture 冒充。
- [ ] goal driver 的下一轮在真实求值根上读出 exit 0（AC8），⛔ 不以手工 node 跑一次代替 gate 读数。（待外部）
- [x] 未降门槛：GOAL-927 退出条件、任何 `expect`、AC-1068 判据语义均未改；`git diff --name-only <merge-base>...HEAD` 只含本次 Touches 的路径。
## Evidence (2026-12-26, task worktree `gap-goal927-ac1068-criterion-shell-unrunnable-prebuilt-absent`)

### AC1 — the criterion is runnable on the gate's real `/bin/sh` carrier, and only the transport moved

```
old body sha256   = 8eecc1109733845e65a7158f3c5420a1e662fa771702f324735b3435386db39f
payload sha256    = 8eecc1109733845e65a7158f3c5420a1e662fa771702f324735b3435386db39f   (identical)
new criterion     = "node -e '<old body>'"   (starts with `node -e '`, ends with `'`; single quotes in the body: 0)
```

Before (the criterion AS STORED, evaluated on the gate's carrier, cwd = the evaluation root
`/home/yale/work/quay-worktrees/goal-GOAL-927`):

```
$ sh -c "$(quay goal show AC-1068 --json | jq -r .criterion)"      # pre-change text
sh: 1: Syntax error: "(" unexpected
exit=2      # acceptance-runner.ts:50 runs with `shell: true` ⇒ exit 2 was recorded as "acceptance failed"
```

After (same root, same shell):

```
$ sh -c "$(quay goal show AC-1068 --json | jq -r .criterion)"      # post-change text
NOT-EVALUATED: the artifact this clause is about does not exist in this root: plugin/vendor/quay/dist/quay.js (/home/yale/work/quay-worktrees/goal-GOAL-927/plugin/vendor/quay/dist/quay.js)
exit=3      # the gate's not-evaluated word — a missing package is never shaped like a violation
```

Written through the goal ABI (`quay goal write AC-1068 --criterion … --origin <原文>`), commit `d387d9cc9`.

### AC2 — static half recomputed by CALL POSITION (comments stripped first), with a negative control

```
producer buildCallLines=7 / insideStage=7 / outside=0
meter=0
test=0
function stageBuild defs=1        (grep -c "function stageBuild" scripts/analysis/goal927-shipped-flow.mjs)
CONTROL synthetic: callLines=2 inside=1 outside=1 (the comment mention is dropped, the outside-stage call IS caught)
CONTROL string-literal mention: 1 (this predicate keeps string bodies ⇒ it over-counts rather than under-counts)
```

### AC3 — one artifact identity from a real, separate build

```
goal927-shipped-flow: stage build …       build: PASS (18s)
goal927-shipped-flow: stage install …     install: PASS
goal927-shipped-flow: stage matrix …      matrix: pass
goal927-shipped-flow: stage chain …       chain: pass
goal927-shipped-flow: stage acceptance …  acceptance: pass
3d212173187a46a8d453c9e02bc59106c8ac6df9cd9c3327235c1a3d3c70cbd7  plugin/vendor/quay/dist/quay.js
3d212173187a46a8d453c9e02bc59106c8ac6df9cd9c3327235c1a3d3c70cbd7  packages/quay/dist/quay.js
identity.build.core.sha256 = 3d212173187a46a8d453c9e02bc59106c8ac6df9cd9c3327235c1a3d3c70cbd7  (3,503,806 B)
noNestedBuild: rebuiltByBuildStage=true (rebuiltBasis=rewritten-in-place) unchangedAfterBuild=true mtimeUnchangedAfterBuild=true
```

The producer's `rebuiltByBuildStage` had to be repaired first: on a freshly provisioned worktree
`packages/quay/dist/` does not exist (it is gitignored), and the old bare mtime-delta boolean read that
as false — "the build step is vacuous" — on a tree where the build had just created the 3,503,806-byte
artifact. It now enumerates its basis (`rewritten-in-place` | `created-from-absent`) and the boolean is
a projection of that basis. ⛔ No `expect`, no exit vocabulary and no clause of AC-1068 was touched;
`unchangedAfterBuild` / `mtimeUnchangedAfterBuild` still measure the window AFTER the build
(commit `e6788f945`).

### AC4 — the evidence is newer than every carrier commit, and its own commit touches no carrier

```
evidence generatedAt                                = 2026-12-26T08:22:50.495Z
git log -1 --format=%cI -- <producer> <meter> <test> = 2026-12-26T16:21:19+08:00 (= 08:21:19Z, 3e54e7aaa)
$ git show --name-only --format= a483c119a
docs/evidence/goal927/shipped-entry.json
docs/evidence/goal927/shipped-entry.md          (the three carrier paths appear 0 times)
```

### AC5 — three states, each measured (every negative arm restored to its original bytes)

```
ARM[exit0-real-state]                exit=0 :: {… "separateBuildStep":{"producerSites":7,"outsideStageBuild":0}, "evidenceGeneratedAt":"2026-12-26T08:22:50.495Z" …}
ARM[exit1-consumer-build-injection]  exit=1 :: UNMET: 1 build-separation requirement(s) violated: scripts/analysis/goal927-branch-model-acceptance.mjs spawns a build (1 call line(s)): spawnSync("bash", ["packages/quay/scripts/build-dist.sh"]);
ARM[exit1-prebuilt-one-byte]         exit=1 :: UNMET: … the prebuilt this root holds (4d914702ab01) is not the artifact the recorded build produced (3d212173187a)
ARM[exit1-stale-evidence]            exit=1 :: UNMET: … the build evidence (2026-12-26T08:00:00.000Z) predates the newest commit touching the acceptance carriers (2026-12-26T16:21:19+08:00) — a stale-run reading
ARM[exit3-prebuilt-absent]           exit=3 :: NOT-EVALUATED: the artifact this clause is about does not exist in this root: plugin/vendor/quay/dist/quay.js (…)
ARM[exit3-carrier-absent]            exit=3 :: NOT-EVALUATED: carrier absent from the root it is judged in: scripts/analysis/goal927-shipped-flow.mjs
restored? YES  (each of the five negative arms; the post-restore sha256 was re-measured and equals the baseline; tracked tree clean)
```

### AC6 — the sibling frozen assertions are rebound, and stay era-bound

Two era-frozen readings in `plugin/test/goal927-shipped-branch-model.test.mjs` broke when the carrier
is regenerated (the carrier was stale BY DESIGN before; regenerating it removes the staleness). Both
were rebound against git, never deleted:

```
① the missing-prebuilt control: the expected exit code is now RE-DERIVED from the meter blob AT the
   carrier's recorded head (EXIT_CODES map ⇒ "not-evaluated": 3) and the recorded control must equal
   it   (was: a hard-coded 2 + a regex for the pre-AC-1062 literal `exitCode: 2`).
② the "without the era it must be refused" arm of ④: which direction applies is now computed (does the
   report's producer sha equal the meter on disk?), AND the era's load-bearing property gets a
   permanent git-derived control — the same report graded against a head whose meter blob is a
   DIFFERENT source must be refused, naming `producer-era-mismatch`.
```

```
$ node --no-warnings --test plugin/test/goal927-shipped-branch-model.test.mjs   ⇒ exit 0, fail 0
$ bash scripts/test.sh --for-task gap-goal927-ac1068-criterion-shell-unrunnable-prebuilt-absent --allow-thin
  ⇒ tests 38 / pass 38 / fail 0 / cancelled 0 / exit 0   (scoped gate on the FINAL commit a483c119a; the run includes AC-1056 ①–⑥, i.e. the rebound assertions above; --write-scoped-gate-cache recorded developSha=c5d32472352f)
```

(`node scripts/test.sh …` as AC6 literally words it is not runnable — `scripts/test.sh` is a bash
script, so the repo's own entry is `bash scripts/test.sh …`. It is the same gate.)

### AC7 — the artifact sits in the root the criterion is evaluated in

```
3d212173187a46a8d453c9e02bc59106c8ac6df9cd9c3327235c1a3d3c70cbd7  <task worktree>/plugin/vendor/quay/dist/quay.js
3d212173187a46a8d453c9e02bc59106c8ac6df9cd9c3327235c1a3d3c70cbd7  /home/yale/work/quay-worktrees/goal-GOAL-927/plugin/vendor/quay/dist/quay.js
$ git -C /home/yale/work/quay-worktrees/goal-GOAL-927 check-ignore -v plugin/vendor/quay/dist/quay.js
.gitignore:4:dist/	plugin/vendor/quay/dist/quay.js   ⇒ it survives the refresh as an IGNORED file, not as an uncommitted tracked change
```

No build was run inside the evaluation root (that would decouple the artifact from `identity.build.core`).

## Dark axes (ADR-007)

- L_D import-graph-check: files=806 edges=2606 valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0 gateLayerViolations=0 retiredShimHits=0（`node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --root .` ⇒ PASS / exit 0，2026-12-26 本任务 worktree 实测，HEAD `3e54e7aaa`；本 diff 未新增 import 边、未移动模块）
- L_G 该轴仍暗,理由:本 diff 只在既有 producer / 既有 test 文件内部修正一次测量与一个断言的绑定，未新增或移动模块、未复制任何抽象（没有新的 stage/meter/test 载体），L_G 的重复/再造抽象图对本 diff 无增量。

## Blocker

**2026-12-26T09:49:40.053Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: spawn-verify must exit non-zero from a subdirectory under the live config [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the goal/GOAL-927 baseline red set: added=plugin/test/codex-stage1-spawn-verify.test.mjs,plugin/test/codex-stage1-spawn-verify.test.mjs,plugin/test/goal926-multicheckout-validation.test.mjs,plugin/test/goal926-multicheckout-validation.test.mjs,plugin/test/goal926-multicheckout-validation.test.mjs,packages/quay/test/kernel-regex-escape.test.mjs,packages/quay/test/kernel-regex-escape.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：d58e7880-7bb1-455a-ac4e-f1955357d818
