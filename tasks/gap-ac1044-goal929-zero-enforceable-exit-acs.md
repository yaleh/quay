---
id: gap-ac1044-goal929-zero-enforceable-exit-acs
title: AC-1044 判据今天红在 GOAL-929（0 of 5）：GOAL-929 在该轮 records 快照之后 3.8 分钟才落盘，5 条
  `## 退出条件` 声明的 AC 全 draft，且五条判据的执行载体在规范检出里都不存在 ⇒ 能力闸会拒绝激活（同 AC-1061 先例），triage
  自愈不了；修：首个载体落地后经既有激活路径翻 active 并复跑取证 exit 0
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-model-batch-prompt-granularity
goal_ac: AC-1044
---
**type:** proposal

## Proposal

**结论**：AC-1044 今天 `verdict: fail`、`cause: null`（真阳性，不是未评估），红在 **GOAL-929**：它是一个 active goal，而它自己 `## 退出条件` 点名的 5 条 AC（AC-1082..AC-1086）里 **0 条**处于 active/achieved。五条全 draft；立案时刻这五条判据要执行的载体文件在规范检出里都不存在 ⇒ goal-store 的激活能力闸（`criterion-capability.ts`，不可 `--force` 越过）会拒绝把它们翻成 active ⇒ 「等 driver 下一轮 triage 自愈」在当时不成立。上一轮修复没有失效（§5），本次是 population 换了对象的**新**真违规。⚠️ 立案后 90 秒内第一个载体落地，见 **§8**（结论不变，待验的那一环变了）。

granularity / merge-candidate 判定：`task-granularity-advice.ts --touches <本任务五条 goals 记录> --json` 返回 `peers: []`、`mentions: []` ⇒ **separate（none found）**，不存在应合并的同文件在飞任务。

### 1. 判据读数（本回合实跑，逐字）

`node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1044 --json`（2026-12-27T10:36:27.099Z）：

```
verdict: fail   cause: null   capabilityBypass: null
reason: acceptance failed (exit 1) — GOAL-929: 0 of 5 declared exit-condition AC(s) are active/achieved
        (rule: enforcement set = the AC ids named in the goal body `## 退出条件`, ranges expanded)
        store=/data/home/yale/work/quay activeGoals=5 declared per goal:
        GOAL-918=0, GOAL-920=0, GOAL-926=9, GOAL-927=5, GOAL-929=5
evaluationRoot: /home/yale/work/quay-worktrees/goal-GOAL-926
```

`store=` 是判据自己经 `git rev-parse --path-format=absolute --git-common-dir` 解析出的权威 store（不是评价根 worktree）⇒ 这条红**不是**「读错树」；`cause=null` ⇒ 也**不是**未评估（硬规则 3b：红 / 未评估 / 合格三态可区分）。同时 GOAL-926 已 `declared=9` 且**不在 bad 行**。

### 2. store 侧读数（枚举，不是抽样）

- `goals/GOAL-929-*.md`：`status: active`、`activatedAt: 2026-12-27T10:14:57.562Z`，**无 `branch:` 字段**（非 branch-mode goal ⇒ 它的判据按主检出/规范检出求值）。
- `goals/AC-1082..AC-1086-*.md`：五条**逐条**核过，全部 `status: draft`、`goal: GOAL-929`。
- `quay goal list --json` 今天读到 `records 472 / goals 66 / active 5`（GOAL-918,920,926,927,929），AC-1082..AC-1086 都在列 ⇒ store 读得到它们，红不是「store 读不到」的伪装。

### 3. 五条判据与其被执行载体（立案时刻读数）

| AC | criterion | 被执行载体 | 立案时刻的规范检出 |
|---|---|---|---|
| AC-1082 | `node --test plugin/test/model-batch-direct-transport.test.mjs` | plugin/test/model-batch-direct-transport.test.mjs | 缺失（只在任务 worktree 里） |
| AC-1083 | `node --test plugin/test/semantic-extraction-prompt-granularity.test.mjs` | plugin/test/semantic-extraction-prompt-granularity.test.mjs | 缺失（只在任务 worktree 里） |
| AC-1084 | `node scripts/analysis/goal929-quality-judge.mjs --check` | scripts/analysis/goal929-quality-judge.mjs | 缺失（哪里都还没有） |
| AC-1085 | `node --test plugin/test/model-batch-token-provenance.test.mjs` | plugin/test/model-batch-token-provenance.test.mjs | 缺失（哪里都还没有） |
| AC-1086 | `node scripts/analysis/goal929-concurrency-pilot.mjs --check` | scripts/analysis/goal929-concurrency-pilot.mjs | 缺失（哪里都还没有） |

⇒ 缺的**不是编写**，是**落地到规范检出**：立案时刻 AC-1082 / AC-1083 的载体已存在于各自在飞任务的 worktree（`/home/yale/work/quay-worktrees/gap-model-batch-direct-transport/…`、`/home/yale/work/quay-worktrees/gap-model-batch-prompt-granularity/…`）。

### 4. 为什么「等 driver 下一轮 triage」不（当时）成立（有同形先例，仍需本任务实测复现）

goal-driver ⑦ 对 active goal 名下每条 draft AC 判 activate，⑧ 用 `writeGoalStatus` 执行；该写入被 Core 能力闸把守。**同一 checkout、同一形状、上一轮记录在案**的拒绝逐字是（`.quay/goal-round.jsonl` 末行）：

```
flips: {"id":"AC-1061","to":"active","ok":false,"reason":"write exit 2: goal-store: write failed:
  cannot activate AC-1061: criterion-capability-unevaluable: criterion refused BEFORE execution —
  it is not a reading. uncertifiable-executed-artifact: plugin/test/goal-criterion-runtime-carrier-root.test.mjs…"}
activationBlocked: {"ac":"AC-1061","cause":"criterion-capability-unevaluated",
  "storeCode":"criterion-capability-unevaluable",
  "missingCarriers":["plugin/test/goal-criterion-runtime-carrier-root.test.mjs"],
  "rules":["uncertifiable-executed-artifact"],"carrierReading":"judged"}
```

AC-1061 的 criterion 是 `node --test plugin/test/goal-criterion-runtime-carrier-root.test.mjs`，该文件今天仍不存在。AC-1082..AC-1086 五条与它**同形**（`node --test <缺失文件>` / `node <缺失脚本>`）⇒ 载体不在规范检出时激活会被判 `criterion-capability-unevaluable`，AC 停在 draft，AC-1044 持续红。
⛔ 这一段是**推断**，不是结论（硬规则 4 推论四）：本任务必须实测一次（AC①）。**§8 之后，这条推断的对照臂已经可跑**：AC-1083 的载体已在树里，它的激活现在应当成功——若仍被拒，那份拒绝才是真缺陷。

### 5. 为什么这是新红，不是上一轮修复失效

上一轮载体 `gap-ac1044-enforceability-criterion-discharged-by-meta-acs`（done）改的是两件事：读**权威 store**、enforcement 取 **GOAL 正文 `## 退出条件` 点名的 AC**（区间展开）。该修复**成立**——同一次运行里 GOAL-926 `declared=9` 且不在 bad 行。今天红的是 population 换成了**新** active goal（GOAL-929，今天 10:14 激活）而它 0 条可执行退出条件。所以本任务是「让同一条判据对新的 GOAL 也取真」，不是重做同一个修。

### 6. 时序读数：为什么五条至今仍是 draft

`.quay/goal-round.jsonl` 末行：`round 1, ts=2026-12-27T10:33:42.271Z`，`goalCount=4`，`criteria` 125 条（**AC-1082..AC-1086 全不在其中**），该行 `phases` 时长合计 1354.6s ⇒ 该轮起点 ≈ **10:11:07Z**；而 AC-1082 落盘 **10:14:22Z**、GOAL-929 落盘 **10:14:58Z** ⇒ 这批记录出现在该轮 `records` 快照之后 3~4 分钟。即：**GOAL 在一轮中途被创建，那一轮结构上看不见它**。下一轮看得见，但看得见之后要过 §4 的能力闸。⇒ 这不是「再等一轮就好」，至少要等到「看得见 + 载体已在树里」两件事同时成立。

### 7. 复发计数与待裁定项（硬规则 12 的读数，不是本任务的前置）

- 第 1 次：GOAL-927（2026-12-26）。人已裁定 **B：规则真实，不 retire、不 re-anchor**，修法是「把它的 exit AC 激活」。
- 第 2 次：GOAL-929（2026-12-27，本任务）。
- ⇒ **待人的裁定**（本任务不实施）：GOAL 激活闸是否应拒绝「零条已提交（active/achieved）退出条件 AC」的 GOAL 激活，或把 GOAL 激活与它 `## 退出条件` 点名 AC 的激活绑成一步。本任务只把这两次读数与 §6 的时序留痕。

### 8. 立案后 90 秒内的状态变化（留痕，不是新结论）

立案（18:39 CST / 10:39Z）后复核发现 §3 的第一条读数**已被本任务自己的依赖改掉**：

- `tasks/gap-model-batch-prompt-granularity.md`：`status: done`（18:38 落地）。
- 其载体 `plugin/test/semantic-extraction-prompt-granularity.test.mjs`（18,140 bytes）现已在规范检出 `/data/home/yale/work/quay`，且 `git cat-file -e develop:plugin/test/semantic-extraction-prompt-granularity.test.mjs` 命中（已在 develop 上）。
- 但 `goals/AC-1083-*.md` 此刻仍是 `status: draft`。

⇒ §4 的推断此刻**既未被证实也未被证伪**，而它已经**可判**：下一个 goal round 的 ⑧ 面对「载体已在树里」的 AC-1083，激活应当成功。本任务 AC① 要读的就是这一条，读数优先于任何推断。若下一轮 ⑧ 仍未把 AC-1083 翻成 active，本任务要查的就是「载体已在树里、判定为何仍拒」——那才是真缺陷（与 §4 的「载体缺失」是两回事，⛔ 不要用同一个词吞掉）。

<!-- dedup-ref -->
相关但**不同机制**（不是重复）：`gap-goal927-activation-gate-criterion-root`（todo，goal_ac AC-1066）说的是 branch-mode goal（GOAL-927，`branch: true`）的判据载体只存在于它的判据 worktree，而激活闸跑到主检出上做 capability 判定——那是**求值树推导**问题；本任务的对象 GOAL-929 **没有 `branch:` 字段**，它的五条载体按设计就应落在规范检出，今天缺的是「还没落地」而不是「推导错了树」。两者不合并：改的是不同文件、由不同 AC 验收。

## Plan

1. **读拒绝/成功两臂**：对 AC-1082..AC-1086 各走一次与 driver ⑧ 完全相同的激活路径（`writeGoalStatus <AC> active`，actor/reason 具名，⛔ **不带** `--force`、⛔ 不手改 `goals/*.md`）。逐条记录：AC id / 判据命令 / 被执行载体路径 / 载体在规范检出是否存在 / 写入 exit / 拒绝码或 status 翻转结果。**先从 AC-1083 起**（§8：它的载体已在树里，是「载体在 ⇒ 激活成功」正臂）与任一「载体仍缺」的 AC 配成对照。
2. **若某条因载体缺失被拒**（预期只发生在 AC-1084/1085/1086 上）：那是等待项，不是缺陷；机械前置已声明为顶层 `depends_on: [gap-model-batch-prompt-granularity]`（已 done）。**任一**载体在规范检出落盘即可推进，⛔ 不要求五条都在。
3. **载体出现后**用**既有**激活路径把对应 AC `draft→active`（driver ⑧ 会自动做；若一轮内没做，本任务用同一条 `writeGoalStatus` 补做，并记录 driver 没做的那一轮里 `flips`/`activationBlocked` 逐字原因）。status 读数一律 `git show <分支>:goals/<AC>.md` 取，⛔ 不从工作树手改读。
4. **复跑判据取证**：`quay goal gate AC-1044 --json` → `verdict: pass`，并贴 `activeGoals=5` / `GOAL-929=5` 且**无 bad 行**。
5. **三条负控制**（缺一不可，防「绿来自放水」）：
   (a) `goals/AC-1044-*.md` 的 `criterion:` / `expect:` 两字段逐字未变（`git diff develop -- goals/AC-1044-*.md` 在这两字段上为空）；
   (b) 激活写入读数里 `capabilityBypass: null`（没走旁路）；
   (c) 一正一反对照：载体已在树里的那条激活成功、载体仍缺的那条**必须仍然失败** ⇒ 证明翻绿来自载体落地，不来自判据放宽。
6. 把 §7 的复发计数与 §6 的时序读数留在 body，作为待人裁定的输入（⛔ 不实施策略改动）。

## Acceptance Criteria

- [x] AC-1082..AC-1086 五条**逐条**的激活尝试读数被枚举记录（AC id / 判据命令 / 被执行载体路径 / 载体在规范检出是否存在 / 写入 exit / 拒绝码或 status 翻转结果）；⛔ 不许只给一个汇总布尔或「五条都试过了」。
- [x] 规范检出（/data/home/yale/work/quay）里**至少一条** AC-1082..AC-1086 的 `status` 为 `active`，且**它自己的**被执行载体文件同时存在；两条读数都从 `git show` 取（⛔ 不是工作树手改、⛔ 不是「文件存在」就推定激活成功）。
- [x] `node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1044 --json` 的 `verdict` 为 `pass`，`reason` 不含任何 bad 行，且读数里 `activeGoals=5` 与 `GOAL-929=5` 逐字可见。
- [x] 三条负控制各给一次读数：(a) AC-1044 的 `criterion`/`expect` 字段未变；(b) 激活写入 `capabilityBypass: null`；(c) 一正一反：载体在树里的激活成功 ∧ 载体仍缺的仍失败（两次读数都要，⛔ 不是同一状态重跑）。

## DoD

- [x] `## Evidence` 里贴 `quay goal gate AC-1044` 的 pass 读数（含时间戳、`store=`、`evaluationRoot`）。
- [x] §6 时序读数（round ts 10:33:42Z / 起点 ≈10:11:07Z / AC-1082 10:14:22Z / GOAL-929 10:14:58Z）与 §7 复发计数（GOAL-927 → GOAL-929）留痕。
- [x] 未改 GOAL 激活闸策略、未改 AC-1044 的 criterion/expect；「是否收紧 GOAL 激活闸」只列为待裁定项。
- [x] 若到期仍无任何 GOAL-929 载体落地（或载体已落地但判定仍拒）：把实测拒绝原文与被阻塞的载体清单写进 body 并转 `needs-human`，说明卡在哪一环；⛔ 不以放宽判据、改 expect 或手改 status 收尾。⇒ **本条条件为假、不触发**：载体已落地且激活判定未拒（见 E2 第一行 / E8）。

## Evidence

**求值环境**：canonical store = `/data/home/yale/work/quay`（branch `author`，写入后同步到 `develop`）；`quay goal gate AC-1044` 的 `evaluationRoot` = `/home/yale/work/quay-worktrees/goal-GOAL-926`（判据自身以 `git rev-parse --path-format=absolute --git-common-dir` 解析 store ⇒ 评测树 ≠ store，这正是上一轮修复的落点）。全部读数取自本任务 worktree `/home/yale/work/quay-worktrees/gap-ac1044-goal929-zero-enforceable-exit-acs` 内、经 ABI（`goal write` / `goal gate` / `goal show`）与 `git show`。

### E1 修复前基线（10:45:44.016Z，同一判据，逐字）

```
verdict: fail   cause: null   capabilityBypass: null   EXIT=1
reason: acceptance failed (exit 1) — GOAL-929: 0 of 5 declared exit-condition AC(s) are active/achieved
        (rule: enforcement set = the AC ids named in the goal body `## 退出条件`, ranges expanded)
        store=/data/home/yale/work/quay activeGoals=5 declared per goal:
        GOAL-918=0, GOAL-920=0, GOAL-926=9, GOAL-927=5, GOAL-929=5
evaluationRoot: /home/yale/work/quay-worktrees/goal-GOAL-926
```

⇒ 立案时的红在本回合**原样复现**（`cause:null` ⇒ 真违规，不是未评估），本任务没有靠改判据让它消失。

### E2 AC-1082..AC-1086 逐条激活读数（AC①）

命令形状 = driver ⑧ 的 `writeGoalStatus(…, "active", …)` 等价的 CLI 面（同一 goal-store 写入路径、同一 `--root`）：
`quay goal write <AC> --status active --actor worker:gap-ac1044-goal929-zero-enforceable-exit-acs --reason … --root /data/home/yale/work/quay`；⛔ 无 `--force`、⛔ 无 `--allow-side-effects`、⛔ 未手改 `goals/*.md`。AC-1083 额外带 `--fidelity-judge-argv <fix-worker launchArgv>`（= driver ⑧ 生产路径同一 seam）；四条负臂未带（能力闸在 P6b 之前就拒绝，P6b 未到达）。

| AC | criterion | 被执行载体 | 载体在规范检出 | 写入 exit | 结果 / 拒绝码 |
|---|---|---|---|---|---|
| AC-1083 | `node --test plugin/test/semantic-extraction-prompt-granularity.test.mjs` | `plugin/test/semantic-extraction-prompt-granularity.test.mjs`（18,140 B） | **存在** | **0** | `goal-store: activated AC-1083 — criterion ran in 146ms (pass)`；`status: draft→active`；`fidelity.verdict: faithful` |
| AC-1082 | `node --test plugin/test/model-batch-direct-transport.test.mjs` | `plugin/test/model-batch-direct-transport.test.mjs` | **缺失**（只在 `/home/yale/work/quay-worktrees/gap-model-batch-direct-transport/`，29,391 B） | **2** | `cannot activate AC-1082: criterion-capability-unevaluable: criterion refused BEFORE execution — it is not a reading. uncertifiable-executed-artifact: plugin/test/model-batch-direct-transport.test.mjs (does not resolve under the criterion's cwd …)`；status 仍 `draft` |
| AC-1084 | `node scripts/analysis/goal929-quality-judge.mjs --check` | `scripts/analysis/goal929-quality-judge.mjs` | **缺失**（任何树都没有） | **2** | 同上码 `criterion-capability-unevaluable` / `uncertifiable-executed-artifact: scripts/analysis/goal929-quality-judge.mjs`；仍 `draft` |
| AC-1085 | `node --test plugin/test/model-batch-token-provenance.test.mjs` | `plugin/test/model-batch-token-provenance.test.mjs` | **缺失** | **2** | 同上码 / `uncertifiable-executed-artifact: plugin/test/model-batch-token-provenance.test.mjs`；仍 `draft` |
| AC-1086 | `node scripts/analysis/goal929-concurrency-pilot.mjs --check` | `scripts/analysis/goal929-concurrency-pilot.mjs` | **缺失** | **2** | 同上码 / `uncertifiable-executed-artifact: scripts/analysis/goal929-concurrency-pilot.mjs`；仍 `draft` |

⇒ §4 的推断被**实测证实**（此前只是推断）：载体缺失 ⇒ 激活前被能力闸拒绝（稳定码 `criterion-capability-unevaluable` / 规则 `uncertifiable-executed-artifact`），AC 停在 draft；载体在树里 ⇒ 同一写入路径成功。

### E3 AC② 两条读数（都从 `git show` 取）

```
$ git log -1 -- "goals/AC-1083-…md"
c15da0069 goals: AC-1083 status draft→active by cli:1909798

$ git show "author:goals/AC-1083-…md"  | grep -m1 '^status:'   →  status: active
$ git show "develop:goals/AC-1083-…md" | grep -m1 '^status:'   →  status: active
$ git show "develop:goals/AC-1083-…md" | grep -E 'activatedAt|verdict:'
  activatedAt: 2026-12-27T10:47:30.741Z
  verdict: faithful

$ git cat-file -e develop:plugin/test/semantic-extraction-prompt-granularity.test.mjs && echo "EXISTS in develop tree"
EXISTS in develop tree
$ git cat-file -e author:plugin/test/semantic-extraction-prompt-granularity.test.mjs && echo "EXISTS in author tree"
EXISTS in author tree
```

⇒ 同一 AC 的 status 与其**自己的**被执行载体都在 git 树里命中（⛔ 不是「文件存在」推定激活成功：status 由 `git show` 直接读出）。

### E4 AC③ 判据复跑取绿（2026-12-27T10:47:48.497Z，EXIT=0）

```
$ node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1044 --json
"verdict": "pass", "cause": null, "capabilityBypass": null, "reason": "acceptance passed (exit 0)"
"payload": { "evaluationRoot": "/home/yale/work/quay-worktrees/goal-GOAL-926", "durationMs": 51.79 }
```

判据自身 stderr 行（同一 criterion 在 `evaluationRoot` = `/home/yale/work/quay-worktrees/goal-GOAL-926` 直跑，`EXIT=0`，**无 bad 行**）：

```
store=/data/home/yale/work/quay activeGoals=5 declared per goal: GOAL-918=0, GOAL-920=0, GOAL-926=9, GOAL-927=5, GOAL-929=5
{"store":"/home/yale/work/quay","activeGoals":5,"declared":["GOAL-918=0","GOAL-920=0","GOAL-926=9","GOAL-927=5","GOAL-929=5"]}
```

### E5 三条负控制（各一次读数）

**(a) AC-1044 的 criterion/expect 逐字未变**：`git show develop:goals/AC-1044-…md` 与工作树 `goals/AC-1044-…md` 各自抽出的 `criterion:`+`expect:` 两行 **sha256 相等** = `af488188eafe0fac3690ef926afa18147f8e1e21001614f3fb4063cd8262e8ab`；`git diff develop -- goals/AC-1044-…md` 输出为空。

**(b) 未走能力旁路**：判据读数 `capabilityBypass: null`；五次激活写入均未带 `--force` / `--allow-side-effects`（`--force` 会在记录上落 `fidelity.verdict: "forced"`，实测落的是 `"faithful"` —— 见 E3）。

**(c) 一正一反对照（同一命令形状、同一时间窗 10:47:30Z 前后）**：AC-1083（载体在树里）**exit 0** → `draft→active`；AC-1082（载体仍缺，同一批任务、同一 `--root`）**exit 2** → `criterion-capability-unevaluable`，status 仍 `draft`。⇒ 翻绿来自**载体落地**，不来自判据放宽。

### E6 driver 没做的那一轮（Plan 步 3 的读数）

- round 1 `ts=2026-12-27T10:33:42.271Z`：`goalCount=4` —— 该轮 records 快照**不含 GOAL-929**（它 10:14:58Z 才落盘，晚于该轮起点 ≈10:11:07Z）⇒ 结构上看不见，⛔ 不是「看见了没做」。该轮 `flips` 逐字：`AC-1075→achieved ok / AC-1061→active **ok:false** criterion-capability-unevaluable(plugin/test/goal-criterion-runtime-carrier-root.test.mjs) / AC-1077→active ok`；`activationBlocked` 只有 AC-1061 一条 —— 与 AC-1082..AC-1086 **同形先例**。
- round 2 `ts=2026-12-27T10:48:52.123Z`：`goalCount=5`（看得见 GOAL-929），但 `stop.phase="criteria"`、`stop.deferred` 含 `"flips"` ⇒ 该轮在 ⑧ 之前中止，**⑧ 根本没跑**。
⇒ 本轮的 `draft→active` 由本任务沿**同一条 goal-store 写入路径**补做；driver ⑧ 在下一轮仍会独立重判（两条路径共用 `goals/AC-1083.lock`，不存在双写）。

### E7 DoD② / DoD③ 留痕

§6 时序：round ts `10:33:42Z` / 起点 ≈`10:11:07Z`（phases 合计 1354.6s）/ AC-1082 落盘 `10:14:22Z` / GOAL-929 落盘 `10:14:58Z` ⇒ 这批记录出现在该轮 `records` 快照之后 3~4 分钟（原文保留在 §6）。
§7 复发计数：第 1 次 GOAL-927（2026-12-26），第 2 次 GOAL-929（2026-12-27，本任务）（原文保留在 §7）。
**待裁定（本任务不实施）**：GOAL 激活闸是否应拒绝「零条 active/achieved 退出条件 AC」的 GOAL 激活，或把 GOAL 激活与它 `## 退出条件` 点名 AC 的激活绑成一步。⛔ 未改任何 GOAL 激活闸策略；⛔ 未改 AC-1044 的 criterion/expect（E5a）。

### E8 DoD④ 不触发

载体已落地（AC-1083 的 `plugin/test/semantic-extraction-prompt-granularity.test.mjs` 在 `develop` 树上命中）且激活判定**未**拒绝（E2 第一行 exit 0）⇒ 该 DoD 项的「仍无载体 / 载体落地但判定仍拒」条件为**假**，因此不转 `needs-human`，也未以放宽判据、改 expect 或手改 status 收尾。

## Touches

- goals/AC-1082-goal-929-的-direct-batch-inference-transport-必须复用现有-prompt-pa.md
- goals/AC-1083-goal-929-的保守抽取粒度必须版本化-短-user-prefix-无长-system-prompt-openq-默.md
- goals/AC-1084-goal-929-的-direct-与保守-prompt-必须通过与-claude-code-的同集质量-judge-未.md
- goals/AC-1085-goal-929-的-warmup-report-必须记录-transport-与精确-token-cache-读数-不.md
- goals/AC-1086-goal-929-的-direct-transport-必须先有-cold-并发证据-并以-opt-in-配置保持-cl.md
- tasks/gap-ac1044-goal929-zero-enforceable-exit-acs.md

## ADR-007 暗轴记录

该轴仍暗,理由:本任务只做 goal-store 激活读数与判据复跑取证，不改产品代码的 import 边或包结构，L_D/L_G 未被测量也不适用。