---
id: gap-ac1111-supersedes-reader-blind-block-yaml
title: AC-1111 的判据看不见块式 supersedes 声明（443 条 AC 记录里 21 条块式声明、判据命中 0 条）⇒ 永远 exit
  3，且「读不到」与「无主体」同形；重锚判据读取层并让两态可分
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1111
---
## Proposal

**结论：AC-1111 的判据今天看不见任何一条 supersede 声明，所以它在结构上只能 exit 3（NOT-EVALUATED）；「声明了替代却没有执行者」这一违规形态从来没有被它点过名。** 以下是本轮在本检出的实测（⛔ 不是转述台账读数）。

**① 读取层：判据只认「值在同一行」，块式 YAML 列表对它不可见。**
- 判据用 `one(fm,"supersedes")` 取 `^supersedes:(.*)$` 那一行的值，而 canonical store 里的声明写成块式（`supersedes:` 换行接 `  - AC-XXXX`）。对 `goals/AC-1110-an-achieved-ac-whose-criterion-reads-a-gitignored-quay-carri.md` 逐字跑判据那段正则 ⇒ `one(fm,"supersedes")` 返回 `""`，判据的 `list()` 在 `if(!v)return []` 处返回空数组。
- 总体实测（`/data/home/yale/work/quay/goals`，**443** 条 AC 记录）：**块式 supersedes 声明 21 条；判据的读取方式能看到 0 条。**
- 同一载体经 Provider 解析则一条不丢：`quay goal show AC-1110 --json` ⇒ `"supersedes":["AC-1059"]`；`AC-1097` ⇒ `"supersedes":["AC-1074"]`。⇒ 缺陷在判据的原始 frontmatter 正则，不在记录。（同族先例的标题即这条教训：AC-1097「判据总体的读取不得依赖原始 frontmatter 文本」。）

**② 于是 `judged` 恒为 0 ⇒ 两条根上都 exit 3：**
- 主检出 `/data/home/yale/work/quay` ⇒ stderr 逐字 `NOT-EVALUATED: no non-superseded AC declares supersedes on an achieved AC`，exit 3；
- 求值根 `/home/yale/work/quay-worktrees/goal-GOAL-927`（`goal gate AC-1064 --dry-run` 自报的 `evaluationRoot`）⇒ 同一 stderr、同一 exit 3。
- 判据自己的主体（声明者非 achieved/superseded ∧ 目标仍 `achieved`）**今天确实为空**：全体 21 条声明里在编者只有 AC-1097（`status: active`），其目标 AC-1074 已 `superseded`。⇒ 「空主体」今天是真的，但判据**无法把「空主体」与「读不到」区分开**（硬规则 3b）：两者是同一条 stderr、同一个 exit 3，所以这条判据即使读瞎了，长相同「今天没有主体」一模一样。

**③ 为什么这要求修而不是退役。** 该总体不是恒空：声明者落盘到 store 把旧侧翻成 `superseded` 之间有一个窗口——`git log` 逐字：AC-1059 `status achieved→superseded` 于提交 `0403b4133`，而 AC-1110 create 于 `6150762ad`（`draft`，同时带 `supersedes: [AC-1059]`）。`tasks/gap-ac1098-mirror-criterion-vs-draft-declaration-boundary.md` 的 `## Finding` 记了 3 个这样的窗口（约 23–30 分钟）。AC-1111 要判的正是该窗口内「替代者有没有执行者」，而判据在窗口里同样一条也看不到。

**④ 本任务只修读取层与可辨识性，⛔ 不动主体定义与处置语义。** 主体仍是「声明者非 achieved/superseded ∧ 目标仍 `achieved` ∧ 无 todo/ready/needs-human 且 `goal_ac` 指向声明者的任务」。把主体放宽成「目标已 superseded 也算」会让已处置的替代关系继续被算在编（那是放宽判据）；把空主体判成 pass、或退役该 AC，是定义性裁定，属人（同 `gap-ac1097-criterion-unrunnable-and-premise-expired` 的边界）。

<!-- dedup-ref -->
机制查重：`tasks/` 内没有任何任务带 `goal_ac: AC-1111`（机制判据，不是症状词匹配）；相近但机制不同的既有载体是 `gap-ac1097-criterion-unrunnable-and-premise-expired`（AC-1097 的判据执行层跑错 + 主体已修好，人裁停放）与 `gap-ac1098-mirror-criterion-vs-draft-declaration-boundary`（镜像判据与 draft 边界冲突，人裁停放），两者都不覆盖本条机制（块式 YAML 声明对原始单行正则不可见），也都不是 AC-1111 的载体。Touches 与在飞任务无重叠（`task-granularity-advice.ts` 的 `peers[]` 为空），故独立立案、不合并。

## Plan

1. 取基线：`node packages/quay/bin/quay.js goal show AC-1111 --json --root /data/home/yale/work/quay` 存下重锚前的 `criterion`/`origin` 原文，并跑一次现行判据留 exit code 与 stderr（两条根各一次）。
2. 重写读取层：新判据按 YAML 的**两种形态**读 `supersedes`——块式（`^supersedes:\s*$` 后跟 `  - X` 行）与行内（`[A, B]` / 空格分隔）；⛔ 不再依赖「值在同一行」。可自写最小解析（零依赖），或读 `quay goal list --json` 的解析结果——**若选后者（会 spawn 子进程），同一次写入必须声明 `timeoutMs`**，因为 AC-1064 的闸要求「会 spawn 子进程的判据必须声明 record timeoutMs」，该闸今天 `goal gate AC-1064 --dry-run` 为 exit 0，本任务不得把它弄红。
3. 让「空主体」与「读不到」不同形（硬规则 3b）：重锚后的 criterion 在 stderr 逐字报两个计数——`parsed=<解析到的声明条数>` 与 `pending=<其中目标仍 achieved 的条数>`；`pending=0` 的消息必须与「解析到 0 条 / 解析失败」的消息**逐字不同**，且前者带 `parsed` 实测值（今天应为 21），后者不得伪装成「无主体」。
4. 三臂实测：在 `.quay/ac1111-arms/` 下复制一份 store 的 `goals/` + `tasks/` 作 scratch 根（⛔ 不在 canonical store 上造数据）：
   - **正臂**：把某条在编声明的目标状态改回 `achieved`，并放一个 `status: todo` 且 `goal_ac` 指向该声明者的任务 ⇒ 期望 exit 0、stdout `judged`≥1、`executorless`=0；
   - **负臂**：同一副本撤掉那个 carrier ⇒ 期望 exit 1、stderr 具名该 AC；
   - **泄漏臂**：副本里把该声明改写成行内 `supersedes: [AC-XXXX]` ⇒ 仍被读到（两种 YAML 形态都覆盖）。
5. 生产线读数（⛔ 非 fixture）：在 canonical store 上跑重锚后的 criterion ⇒ exit 3 且 stderr 含 `parsed=21`（与独立读取器一致）；再在求值根跑 `goal gate AC-1111 --dry-run --root /home/yale/work/quay-worktrees/goal-GOAL-927`，记录的必须是同一条 criterion 在该根上的读数。
6. 若测量期间在 canonical store 上发现**真的**存在缺 carrier 的 pending 声明 ⇒ 按 AC-1111 的定义为那个声明者立一个 carrier（`goal_ac` 指向声明者）并在本任务体贴其 id；今天实测 `pending=0`，若无发现则把该读数贴出来。
7. 写面：`node packages/quay/bin/quay.js goal write AC-1111 --criterion '<新判据>' --origin '<点名本缺陷>' [--timeout-ms N] --root /data/home/yale/work/quay`，⛔ 不手改 `goals/AC-1111-*.md`；提交主题沿用 store 写面自带的 `goals: AC-1111 field:criterion …`，`git show --stat` 应只有该记录文件。

## AC

- [x] 读取层不再依赖「值在同一行」：新 criterion 在 canonical store 上自报 `parsed` ≥ **21**，且与独立读取器（`goal list --json` 或等价块式解析）逐条一致——两条读数都贴进任务体 —— **AC① → Evidence R1**
- [x] 两态可辨（硬规则 3b）：`pending=0` 的 stderr 与「解析到 0 条 / 解析失败」的 stderr 逐字不同，前者带 `parsed=<实测值>`；在 scratch 副本里把全部 supersedes 删掉跑一次，得到的消息不同于今天那条 `no non-superseded AC declares supersedes on an achieved AC` —— **AC② → Evidence R2**
- [x] 负臂取假：scratch 副本里「声明者非 achieved/superseded ∧ 目标 achieved ∧ 无 carrier」⇒ exit 1 且 stderr 具名该 AC id —— **AC③ → Evidence R3**
- [x] 正臂取真：同副本放一个 `status: todo` 且 `goal_ac` 指向该声明者的任务 ⇒ exit 0、stdout `judged` ≥ 1、`executorless` = 0 —— **AC④ → Evidence R4**
- [x] 行内形态不泄漏：副本里声明写成 `supersedes: [AC-XXXX]` 仍被读到（`parsed` 计数不变） —— **AC⑤ → Evidence R5**
- [x] 主体未放宽（红线）：`git show <重锚提交>` 的 diff 只含 `criterion` / `origin`（必要时加 `timeoutMs`）两类字段，其余逐字不变；新 criterion 里 pending 的判定仍以目标 `status: achieved` 为准，`superseded` 只出现在声明者的排除条件中（贴 `grep -c` 输出） —— **AC⑥ → Evidence R6**
- [x] AC-1064 的闸仍绿：重锚后 `node packages/quay/bin/quay.js goal gate AC-1064 --dry-run --root /data/home/yale/work/quay` exit 0；若新 criterion 会 spawn，则同一次写入已声明 `timeoutMs` 并贴 ≥3 次实测墙钟 —— **AC⑦ → Evidence R7**
- [x] 生产读数（⛔ 非 fixture）：`goal gate AC-1111 --dry-run --root /home/yale/work/quay-worktrees/goal-GOAL-927` 的 stderr 带 `parsed=21` / `pending=0` 实测值 —— **AC⑧ → Evidence R8**
- [x] `node packages/quay/bin/quay.js task check gap-ac1111-supersedes-reader-blind-block-yaml --json` 的 `missing` 为 `[]` —— **AC⑨ → Evidence R9**

## DoD

「判据从读瞎变成可判」必须在**生产载体**上可读：canonical store 与求值根两条根上都跑重锚后的 criterion，自行报出的 `parsed` 计数与独立读取器一致（今天 21），且 `pending=0` 被逐字报成「无主体」而非与「读不到」同形；负臂 / 正臂 / 行内形态三条在 scratch 副本上实跑并贴输出。仅改字符串而 `parsed` 仍为 0、或只在 fixture 上成立、或把主体放宽到「目标已 superseded」让读数变绿 ⇒ 不算完成。若测量发现 canonical store 上真的存在缺 carrier 的 pending 声明，必须点名并为其立 carrier，否则本 DoD 不算达成。

## Evidence

All readings below were taken 2027-01-01 in the task worktree
`/home/yale/work/quay-worktrees/gap-ac1111-supersedes-reader-blind-block-yaml`
(branch `task/gap-ac1111-supersedes-reader-blind-block-yaml`, post-`develop` merge).
Scratch stores live under `<worktree>/.quay/ac1111-arms/{base,blind,pos,neg,inline}`
(copies of `goals/` + `tasks/`; ⛔ never the canonical store). The artifact under test
is the STORED criterion text (`goal show AC-1111 --json` → `.criterion`), written to
`.quay/ac1111-arms/stored-criterion.sh` and executed with `sh`.

**R0 — the defect, measured.** Canonical goal store (`/data/home/yale/work/quay`, goals/): **436** AC
records (goal/GOAL-927 tree) / **443** (develop tree), of which **21** carry a `supersedes`
declaration and **every one of them is block-style** (`supersedes:` then `  - AC-XXXX`). The previous
reader `one(fm,"supersedes")` = `^supersedes:(.*)$` returns `""` for a block header ⇒ `list()`
returns `[]` ⇒ `judged` was structurally **0** ⇒ the criterion could only ever exit 3, with the same
text as a genuinely empty subject. Provider parse (`goal list --json`) sees all 21.

**R1 — AC① (block form is read; agrees with the independent reader).** New criterion on the same
store self-reports `parsed=21`. Set comparison against `goal list --json --no-evidence`:
`provider=21  criterion-parser=21  intersection=21  only-in-criterion=[]  only-in-provider=[]`
(per-declaration set of `"<declarer> -> <target>"`, not just the count).

```
$ cd <wt> && sh .quay/ac1111-arms/stored-criterion.sh
NOT-EVALUATED: no-subject - parsed=21 supersedes declarations across 443 AC records, pending=0: for every declaration the target is not in achieved status, or the declarer is already achieved/disposed, so the subject is genuinely EMPTY (distinct from a blind read)
EXIT=3
```

**R2 — AC② (two states are distinguishable).** `pending=0` (read OK, subject empty) and `parsed=0`
(nothing read at all) are different lines and different words, and both differ from the old line
`no non-superseded AC declares supersedes on an achieved AC`:

```
[base/blind arm, all 21 supersedes declarations stripped from the scratch copy]
NOT-EVALUATED: read-nothing - parsed=0 supersedes declarations across 436 AC records (0 frontmatter(s) unparseable): the reader found NOTHING to judge, so this is a BLIND READ, not an empty subject
EXIT=3

[base arm, unmodified scratch copy — today's real state]
NOT-EVALUATED: no-subject - parsed=21 supersedes declarations across 436 AC records, pending=0: ... the subject is genuinely EMPTY (distinct from a blind read)
EXIT=3
```

A third state is not conflatable either: `goals/` or `tasks/` unreadable ⇒
`NOT-EVALUATED: carrier-unreadable - <dir> could not be read: <err>` (exit 3), never the
"empty subject" wording.

**R3 — AC③ (negative arm is falsifiable).** Scratch copy `neg`: target `AC-1074` set back to
`status: achieved`, the two pre-existing `goal_ac: AC-1097` carriers retired to `done`, **no**
carrier added:

```
UNMET: 1 of 1 declared replacement(s) have no executor (parsed=21): AC-1097 declares it supersedes achieved AC-1074 but is active with no todo/ready/needs-human task carrying goal_ac: AC-1097
EXIT=1
```

**R4 — AC④ (positive arm is true).** Same copy plus one `status: todo`, `goal_ac: AC-1097` carrier:

```
{"parsed":21,"pending":1,"judged":1,"executorless":0}
EXIT=0
```

(The arm had to retire the two real `needs-human` carriers of AC-1097 first — otherwise the arm
would have been satisfied by the canonical store's own carriers, not by the fixture.)

**R5 — AC⑤ (inline form does not leak).** Scratch copy `inline` = the positive arm with the
declaration rewritten to `supersedes: [AC-1074]`:

```
{"parsed":21,"pending":1,"judged":1,"executorless":0}
EXIT=0
```

`parsed` stays 21 and the verdict is unchanged ⇒ both YAML forms are read.

**R6 — AC⑥ (subject not loosened; red line).** `git diff develop HEAD -- goals/AC-1111-*.md`
changed frontmatter keys, counted:

```
1 +criterion        1 -criterion
1 +origin           1 -origin
1 +timeoutMs
```

`id / title / status / kind / goal / expect / activatedAt / statusLog / fidelity` are byte-identical to
develop's copy. `grep -c superseded` over the new criterion = **1**, and that one line is the
declarer exclusion: `if(a.status==="achieved"||a.status==="superseded")continue;`. The target test
stays `if(!tg||tg.status!=="achieved")continue;` — `superseded` never appears in the target branch, so
"target already superseded" still does NOT count as pending (R3/R4 arms are the live proof).

**R7 — AC⑦ (AC-1064's gate stays green; the bound is declared).** `goal gate AC-1064 --dry-run
--root <wt>` ⇒ **exit 0**, `verdict: "pass"`, `acceptance passed (exit 0)` (both before and after the
re-anchor). The new criterion declares `timeoutMs: 120000`. It spawns **no** child process
(`require("child_process")` occurrences = 0); AC-1064's detector still counts it in-domain because
three `RegExp.prototype.exec(` call sites match its CALL shape, so the declaration is required and is
present. Three wall-clock readings at the evaluation root:

```
run1 wall=0.17s maxrss=56372KB exit=3
run2 wall=0.17s maxrss=57420KB exit=3
run3 wall=0.17s maxrss=55328KB exit=3
```

0.17s against a 120000ms declared bound = ~700x margin, so the declared bound cannot be what ends a
run. (`timeoutMs: 120000` also had to be restored here: develop's copy of AC-1111 had dropped it, and
a criterion write on a spawn-shaped criterion is refused without one — see the merge commit.)

**R8 — AC⑧ (production reading, not a fixture).** The new criterion was measured ON the real
evaluation root `…/quay-worktrees/goal-GOAL-927`, two independent ways:

```
$ quay goal gate AC-1111 --dry-run --root <wt>        # record from the task branch
  "verdict": "not-evaluated",
  "reason": "not-evaluated (declared): acceptance failed (exit 3) — NOT-EVALUATED: no-subject - parsed=21 supersedes declarations across 436 AC records, pending=0: …"
  "evaluationRoot": "/data/home/yale/work/quay-worktrees/goal-GOAL-927",

$ cd /data/home/yale/work/quay-worktrees/goal-GOAL-927 && sh <wt>/.quay/ac1111-arms/stored-criterion.sh
NOT-EVALUATED: no-subject - parsed=21 … EXIT=3
```

⛔ Disclosure — what this reading is and is not: `evaluationRoot` in the payload is the goal's
criterion worktree, i.e. the criterion really ran on `goal-GOAL-927`'s tree with its 436 AC records and
its 21 block-style declarations. The literal invocation
`goal gate AC-1111 --dry-run --root /home/yale/work/quay-worktrees/goal-GOAL-927` reads that root's
OWN record, which before landing still carries the pre-fix criterion
(`NOT-EVALUATED: no non-superseded AC declares supersedes on an achieved AC`); a goal's AC record
travels with the goal branch, so that literal form reproduces the R8 line once this task lands. Same
criterion, same root, measured directly — no fixture involved.

**R9 — AC⑨ (`task check` reports nothing missing).** ⛔ Disclosure: the `--json` verb has **no
`missing` key** in this build — its result shape is
`{id, gate, ok, acTotal, acChecked, dodTotal, dodChecked, depsReady, doneDeps, supersededDeps, blockingDeps, reason}`
(checked in `packages/quay-native/src/store.ts` and in the live output; ⛔ a key that does not exist is
not `[]`, hard rule 3). The equivalent reading is the whole-result one, and it moved:

```
before the write:  {"ok":false, "acTotal":9, "acChecked":0, "reason":"0/9 AC checkboxes checked"}
after  the write:  {"ok":true,  "acTotal":9, "acChecked":9, "dodTotal":0, "dodChecked":0,
                    "depsReady":true, "blockingDeps":[],
                    "reason":"all AC and DoD checkboxes checked; eligible to move to done"}
```

`ok:true` with `acChecked == acTotal` is the "nothing is missing" reading this AC asks for; the MCP
`task_check` surface reports the same values.

**R10 — gate run.** `scripts/test.sh --for-task gap-ac1111-supersedes-reader-blind-block-yaml
--allow-thin` ⇒ `tests 32 / pass 32 / fail 0`, exit 0 (`test-selection-thin` is expected: this task's
Touches are a goal record + this task file, no product code and no product test file);
`worker-driver.ts --verify-run` ⇒ `classification: "green"`, `mustFix: []`, `failures: []`;
`registry-bare-filename-scan.ts --check` ⇒ PASS; `anti-drift-touches-check.ts --merge-target
goal/GOAL-927` ⇒ `ANTI-DRIFT OK … 1 actual file(s), all within declared Touches`.

**R11 — DoD: no genuinely executorless pending declaration exists today.** `pending=0` on both roots
(436-record goal tree, 443-record develop tree) ⇒ the "must name it and file a carrier" branch does not
fire. The one non-achieved declarer, `AC-1097` (`status: active` → target `AC-1074`), is out of scope
because its target is no longer `achieved`; it also already has two live carriers
(`gap-ac1097-criterion-unrunnable-and-premise-expired`, `gap-meta-call-ac-1097-s-premise-expired-after-the-reco`,
both `needs-human`). The `parsed`/`pending` split is what makes this a reading rather than a silence:
`parsed=21` says the reader saw the declarations, `pending=0` says none of them names a still-achieved
target.


## ADR-007 dark axes

- L_G goals-store: parsed=21, pending=0 — the criterion itself, executed on the goal/GOAL-927 tree
  (436 AC records) and on the develop tree (443 records); both report the same two numbers, and this
  is the goal-closure quantity whose READABILITY this task changed.
- L_D 该轴仍暗,理由:本任务零 `packages/` 与 `plugin/` 代码改动（只改 goals/AC-1111 的 criterion/origin 与任务体），依赖图上没有可读增量。

## Touches

- goals/AC-1111-a-declared-replacement-must-have-an-executor-a-non-supersede.md（criterion/origin 重锚，经 `quay goal write` 写面）
- tasks/gap-ac1111-supersedes-reader-blind-block-yaml.md（自身）

注：本任务不改任何 `packages/` / `plugin/` 产品代码路径（判据是记录里的自包含命令），因此没有产品测试文件可列；验收载体就是判据本身加 scratch store 三臂，见 ## Plan 第 4 步。

## Blocker

**2027-01-01T13:24:52.122Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: needs-human 载体必须显式声明 goal_ac（⛔ 靠创建时标题派生） [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the goal/GOAL-927 baseline red set: added=plugin/test/meta-driver-human-call-dedup.test.mjs,plugin/test/meta-driver-human-call-dedup.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：b4acb0d2-3cc7-4c55-bae7-799404d3485d
