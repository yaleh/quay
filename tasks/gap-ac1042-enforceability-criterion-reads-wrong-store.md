---
id: gap-ac1042-enforceability-criterion-reads-wrong-store
title: AC-1042 的 enforceable-AC 判据在它自己的评价根上恒真：goal 分支 worktree 的 goals/ 快照不含
  GOAL-926（activeGoals:3 ⇒ exit 0），在权威 store 里则由 AC-1042/AC-1043 两条元 AC 自满足 ⇒
  判据把「目标被测量」与「目标只被仪表自己测量」读成同值。修：显式解析权威 goal store（⛔ 不读 process.cwd()）+
  enforcement 只取 GOAL 正文 `## 退出条件` 点名的 AC（区间 AC-1033..AC-1041 必须展开）
status: done
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1042
---
**type:** proposal

## Proposal

**结论**：AC-1042 的 criterion 现在**两处都取 TRUE，而两处都不是它声称在测的东西** ⇒ 它在这个 goal 上不是测量（硬规则 4）。要修两处：①取证范围（读哪个 store）；②enforcement 身份（哪条 AC 算数）。

### 一、读数 A：在它真实的评价根上，判据看不见它要守的那个 goal

`node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1042 --json`（本回合实跑，逐字）：

```
"verdict": "pass", "reason": "acceptance passed (exit 0)",
"evaluationRoot": "/data/home/yale/work/quay-worktrees/goal-GOAL-926",
"treeSha": "d437c2b05488d739f28cba92d99bb45f2055cde8"
```

criterion 正文是 `fs.readdirSync('goals')` —— **相对 cwd** ⇒ 它读的是 goal 分支 worktree 的 `goals/` 快照。在该目录里逐字跑同一段 criterion：

```
{"activeGoals":3,"unenforceable":0}      EXIT=0
activeGoals = GOAL-918, GOAL-920, GOAL-923
```

**GOAL-926 在该快照里根本不存在**（worktree `goals/AC-*.md` **365** 条 vs 主检出 **368** 条；`ls <worktree>/goals/GOAL-926-*.md` 与 `AC-1042*` 均无命中）。⇒ 判据从未评估它的目标，却以 `exit 0` 报告「没有 active goal 被只有 draft 的 AC 支撑」。这就是硬规则 3b：读不到被测对象与「合格」同形。

同因镜像（硬规则 5b，缺口是成簇的）：AC-1043——标题就是「AC-1042 的规则必须有一条实测红臂」——在同一评价根下

```
"verdict": "not-evaluated",
"reason": "not-evaluated (declared): acceptance failed (exit 3) — NOT-EVALUATED: AC-1042 record unreadable: … quay.ts goal show AC-1042 --json --root /data/home/yale/work/quay-worktrees/goal-GOAL-926"
```

它读不到记录时**正确地** fail closed（exit 3，⛔ 不是 pass）；同一条内层命令在主检出上 `EXIT=0`。也就是说：AC-1042 该有的行为，AC-1043 已经做对了。

### 二、读数 B：在权威 store 上，判据由它自己的元 AC 满足

主检出 `goals/`（权威）：GOAL-926 名下 **12** 条 AC —— `AC-1033..AC-1041` 全 `draft`（9 条），`AC-1042 active`，`AC-1043 active`，`AC-1044 draft`。

- GOAL-926 正文 `## 退出条件` 只认 `AC-1033..AC-1041`（逐字「AC-1033..AC-1041 全部 achieved」），而这 9 条**今天 0 条可激活**：每条 criterion 点名的载体在树中都不解析（实测 9/9 MISSING：`scripts/analysis/goal926-claim-readiness-check.mjs`、`plugin/test/worker-claim-identity.test.mjs`、`worker-claim-admission`、`claim-fenced-landing`、`claim-lease-liveness`、`claim-settlement-recovery`、`claim-shadow-driver-observation`、`goal926-multicheckout-validation`、`scripts/analysis/goal926-multicheckout-evidence-check.mjs`），而 draft→active 的 capability 闸（`packages/quay/src/core/goal-store.ts:1144`，`--force` 不可越）会拒。
- 于是判据数到的 2 条 `active` 都是**测量这个不变式自身的元 AC**：AC-1042（不变式本体）与 AC-1043（它的红臂）。⇒ GOAL-926 唯一的 enforcing AC 就是「有人在检查它」这件事本身。

### 三、负控制：谓词不是恒真，坏只坏在取证范围与 enforcement 身份

同一段 criterion，只把 store 副本里 AC-1042 / AC-1043 两条的 `status` 改成 `draft`（其余不动）：

```
GOAL-926: 0 of 12 AC(s) are active/achieved        EXIT=1
```

同一段 criterion 对现网 4 条 active goal：**3 条**满足（GOAL-918 / GOAL-920 / GOAL-923）⇒ 它能区分、不是恒真。⇒ 缺陷不是「算错了一处」，是它把取证范围与 enforcement 身份都放宽到与目标无关。

### 四、修法（两处，缺一不可）

1. **取证范围（评价根）**：criterion 必须显式解析**权威 goal store**（主 worktree 的 `goals/`，经 `git worktree list --porcelain` 的首条 `worktree` 解析；⛔ 不用 `process.cwd()`，⛔ 不用 goal 分支 worktree 的快照），并在解析不出 / 读到空 store 时 **exit 3（not-evaluated）**——绝不以 `exit 0` 冒充「没有违反」。
2. **enforcement 身份**：当 GOAL 正文 `## 退出条件` 点名了 AC id 时，**只有那些 id** 能成为该 goal 的 enforcement。⚠️ GOAL-926 写的是**区间** `AC-1033..AC-1041`，解析必须**展开区间**（今天展开数应为 9；未展开 = 0，若此时静默回落到「任何 naming AC」则缺口原样重开）。正文无 AC id 时按「任何 naming AC」处理，但 **reason 必须写明用了哪条规则**（⛔ 不许静默放宽，硬规则 3b）。

据此 GOAL-926 读作：声明退出条件 9 条、`active/achieved` **0** 条 ⇒ criterion exit **1**，逐字点名 GOAL-926。

**这是真值**：GOAL-926 今天**没有**可执行的退出条件。修后 AC-1042 变红是正确读数；让它变绿只能由 `AC-1033..AC-1041` 各自的载体真实落地（各自任务），⛔ 不得 `--force` 激活、⛔ 不得再新增一条元 AC 来绿它——那正是本任务要消掉的形态。

**预期后果（须如实承认）**：AC-1042 转红后 goal-driver 会按 `AC-1033..AC-1041` 各自缺载体继续立案，那是正确行为；⛔ 不要把 AC-1042 弄绿来止住它。

<!-- dedup-ref -->
与本任务**不同对象**（不合并）：`gap-goal926-draft-ac-set-invisible-to-sufficiency-judge`（needs-human）改的是 **GOAL-926 正文**（退出条件追加可判定性前置、AC-1041 七族机械定义），并明确 ⛔ 不改任何 AC 的 criterion/expect；本任务改的是 **AC-1042 / AC-1043 两条 criterion 的取证范围与 enforcement 身份**。另 `gap-goal-born-draft-zero-ac-escapes-standing-invariant`（done，AC-217）管的是**写面出生路径**的零 AC，本任务管**读面判据的取证范围**。

## AC

- [x] `node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1042 --json` 返回 `verdict: "fail"`，`reason` 含 `GOAL-926` 与「0 of 9」（⛔ 不得是 `pass`；⛔ 不得是 `not-evaluated`）——即判据在它真实的评价根上不再空转
- [x] 取证范围与 cwd 无关：新增 `packages/quay/test/goal-ac-enforceability-criterion.test.mjs`，用例①在 mkdtemp 的**非 git** 目录跑 criterion ⇒ exit 3（⛔ 不是 0）；用例②在含完整 store 的 git 仓库夹具跑 ⇒ 读到该 store 的读数；`node --experimental-strip-types --test packages/quay/test/goal-ac-enforceability-criterion.test.mjs` 退出码 0
- [x] 区间展开有独立断言：同一测试文件把 GOAL-926 正文的 `AC-1033..AC-1041` 解析为 **9 个 id**；负臂把区间写成 `AC-9001..AC-9002` ⇒ 展开数为 2 且判据对这些 id 读作「0 active」（⛔ 不得静默回落到「任何 naming AC」），退出码 0
- [x] 元 AC 不能充当 enforcement：hermetic 夹具中 goal 正文声明 `AC-9001..AC-9002`、store 里只有该 goal 自己的元 AC（`AC-9003`）为 active ⇒ criterion exit 1（红臂）；同夹具把 `AC-9001` 置 active ⇒ exit 0（正臂）；两臂同落该测试文件，退出码 0
- [x] `node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1043 --json` 返回 `verdict` ∈ {`pass`,`fail`}（⛔ 不再是 `not-evaluated`）——它读 AC-1042 记录时走同一套权威根解析

## DoD

- 生产实测（非夹具）：`quay goal gate AC-1042 --json` 在 `evaluationRoot = /data/home/yale/work/quay-worktrees/goal-GOAL-926` 下返回 `fail` 并逐字点名 `GOAL-926`；同一判据从主检出 cwd 跑给出**同一个** verdict（cwd 无关性在生产路径上实测一次）。改动前这两处都是 `pass`，对照已留在 §一/§二。
- `git show develop:goals/AC-1042-an-active-goal-must-carry-at-least-one-enforceable-ac-every.md` 含新的根解析与「声明退出条件优先」规则；`git show develop:goals/AC-1043-ac-1042-s-active-goal-enforceability-rule-must-have-a-measur.md` 含同一根解析。
- `git show develop:packages/quay/test/goal-ac-enforceability-criterion.test.mjs` 存在，且覆盖上面四条机械臂；对应测试泳道绿。
- ⛔ 不得以任何方式把 AC-1042 弄绿：不 `--force` 激活 AC、不新增元 AC、不放宽 `expect`。GOAL-926 转绿只能来自 `AC-1033..AC-1041` 各自载体真实落地（各自任务承接，本任务不代写）。

- 该轴仍暗,理由: 本任务只改两条 goal 记录的 criterion/expect 文本并新增一个测试文件（只 import 既有模块，无新增生产模块或依赖边），因此 L_D/L_G 不因本改动而移动、也无从由它测量。

## Touches

- `goals/AC-1042-an-active-goal-must-carry-at-least-one-enforceable-ac-every.md`
- `goals/AC-1043-ac-1042-s-active-goal-enforceability-rule-must-have-a-measur.md`
- `packages/quay/test/goal-ac-enforceability-criterion.test.mjs`
- `tasks/gap-ac1042-enforceability-criterion-reads-wrong-store.md`

## Blocker

**2026-12-21T16:55:49.185Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=doc-face-done-sync: propagateDocBranchToDevelop failed (doc→develop ff-only ∧ semantic fallback both failed)
- run_id：wk-prod-anchor
- session_id：7ee2ee8d-1596-45c6-bb69-7542a8b43150
